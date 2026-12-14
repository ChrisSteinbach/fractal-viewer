import * as THREE from "three";
import { ROTATE_SPEED } from "./orbit";
import type { OrbitCamera } from "./orbit";
import type { FractalScene, PointsInteractionView } from "./scene";
import type { PointsViewportKind } from "./points-view-layout";
import { cameraKeyAction } from "./keyboard-camera";
import { clamp } from "../fractal/vec";
import { MIN_GUIDE_SCALE, MAX_GUIDE_SCALE } from "./constants";
import type { Vec3 } from "../fractal/types";
import type { RenderMode } from "./state";

/** Transform boxes are a canvas interaction only in the flat Points view.
 * The panel selection is deliberately a different fact: it survives every
 * renderer and the 4D projection so the shared Transforms editor can keep its
 * authored target while the canvas falls back to camera gestures. */
export function canvasTransformGuidesEnabled(
  renderMode: RenderMode,
  fourDView: boolean,
): boolean {
  return renderMode === "points" && !fourDView;
}

/** The numbered transform, if any, that canvas hit-testing may edit. Final
 * transform and camera selections have never owned boxes; renderer/4D gates
 * suppress a numbered box without clearing the panel's selection. */
export function canvasTransformTarget(
  renderMode: RenderMode,
  fourDView: boolean,
  selected: number | "final" | null,
): number | null {
  return canvasTransformGuidesEnabled(renderMode, fourDView) &&
    typeof selected === "number"
    ? selected
    : null;
}

export interface TransformGeometry {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface InteractionCallbacks {
  /** Current selection: a transform index, or `null` for camera mode. */
  selectedTransform: () => number | null;
  /** Called whenever a drag edits the selected transform's geometry. */
  onTransformChange: (index: number, geometry: TransformGeometry) => void;
  /** Called once after a transform pointer gesture or wheel burst settles. */
  onTransformCommit: (index: number) => void;
  /** True while a Flame render fixes its camera and transforms. A non-flat
   * session still admits manual rotor/slice actions, which restart its worker
   * after the gesture settles. */
  frozen: () => boolean;
  /** True while the view is showing the 4D projection (a DERIVED property of
   * the system, cached by `main.ts`, not a mode flag): Shift
   * retargets rotate-drags and the wheel from the 3D camera to the three
   * w-plane rotations. */
  fourDView: () => boolean;
  /** A Shift-retargeted gesture turned the 4D view: plane-angle deltas in
   * radians (zero for planes the gesture doesn't touch). */
  onFourDRotate: (delta: { xw: number; yw: number; zw: number }) => void;
  /** A pointer rotor gesture or wheel/keyboard burst settled. */
  onFourDViewCommit: () => void;
  /** Whether the w-slice is currently enabled — gates the [ / ] slice-nudge
   * keys (keyboard-camera.ts) the way {@link fourDView} gates
   * the rotor keys. */
  fourDSliceOn: () => boolean;
  /** The [ / ] keys nudged the w-slice center by a normalized delta —
   * main.ts routes it through the slice slider's own handler logic. */
  onFourDSliceNudge: (delta: number) => void;
  /** Space on the focused canvas toggled the shared auto-motion choice
   * (3D auto-orbit / 4D auto-tumble) — main.ts routes it through
   * the same logic as the panel's one Automatic motion checkbox. */
  onToggleAutoMotion: () => void;
  /** Dolly input changed the radius or deep lens; used for adaptive detail and
   * the live zoom/limit disclosure. */
  onCameraZoom: () => void;
}

/** Radians per normalized wheel px that Shift+scroll turns the ZW plane —
 * one ~100 px notch (after `deltaMode` normalization) reaches roughly
 * 0.15 rad before clamping, matching the drag gesture's feel. */
const FOUR_D_WHEEL_SPEED = 0.0025;
/** Per-event clamp on the Shift+scroll ZW turn: a single coarse notch steps
 * ~8.6°, while a trackpad's stream of small deltas stays smooth. */
const FOUR_D_WHEEL_MAX = 0.15;
/** Quiet period that groups trackpad/wheel notches into one settled edit. */
const WHEEL_COMMIT_DELAY_MS = 150;

type OrbitMode = "none" | "rotate" | "pan" | "dolly-pan";

/**
 * One component of a guide-box resize: multiply the magnitude by `factor` and
 * clamp it to the guide range, preserving the component's sign — a mirrored
 * (negative-scale) axis stays mirrored through a pinch or wheel resize.
 * The floor never RAISES a component already below it (a typed flat axis, a
 * fern stem at 0.001): 0 stays 0, so resizing a flat box keeps it flat.
 * Exported for tests.
 */
export function resizeGuideComponent(value: number, factor: number): number {
  const sign = value < 0 ? -1 : 1;
  const magnitude = Math.abs(value);
  const floor = Math.min(MIN_GUIDE_SCALE, magnitude);
  return sign * clamp(magnitude * factor, floor, MAX_GUIDE_SCALE);
}

/**
 * Resize a guide box per-axis by one shared `factor` — sign-preserving and
 * anisotropy-preserving, unlike the `setScalar` this replaced, which
 * flattened all three axes to a clamped copy of `scale.x` on every pinch or
 * wheel step (destroying any mirror along the way, since the clamp floor is
 * positive).
 */
function resizeGuideBox(cube: THREE.Object3D, factor: number): void {
  cube.scale.set(
    resizeGuideComponent(cube.scale.x, factor),
    resizeGuideComponent(cube.scale.y, factor),
    resizeGuideComponent(cube.scale.z, factor),
  );
}

function touchOf(event: Event): TouchEvent | null {
  return "touches" in event ? (event as TouchEvent) : null;
}

function pointerXY(event: Event): { x: number; y: number } {
  const touch = touchOf(event);
  if (touch && touch.touches.length > 0) {
    return { x: touch.touches[0].clientX, y: touch.touches[0].clientY };
  }
  const mouse = event as MouseEvent;
  return { x: mouse.clientX, y: mouse.clientY };
}

function pinchSpan(event: TouchEvent): { dist: number; angle: number } {
  const dx = event.touches[1].clientX - event.touches[0].clientX;
  const dy = event.touches[1].clientY - event.touches[0].clientY;
  return { dist: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
}

function pinchCenter(event: TouchEvent): { x: number; y: number } {
  return {
    x: (event.touches[0].clientX + event.touches[1].clientX) / 2,
    y: (event.touches[0].clientY + event.touches[1].clientY) / 2,
  };
}

/** Handle returned by {@link attachInteractions} for the state only the
 * listeners themselves know. */
export interface InteractionsHandle {
  /** True while a canvas press/drag is in progress (camera orbit/pan/pinch or
   * a transform-box drag). main.ts's auto-orbit polls this each frame to
   * yield to the user's hand — both write the same camera angle, so unlike
   * the 4D tumble (whose planes no plain gesture touches) the turntable must
   * pause for the duration of the gesture. */
  gestureActive: () => boolean;
}

/**
 * Wire mouse, touch, and wheel input to the scene. In camera mode the gestures
 * orbit/pan/zoom the {@link OrbitCamera}; with a transform selected they move,
 * rotate, and scale its guide box, reporting edits via
 * {@link InteractionCallbacks.onTransformChange}. While
 * {@link InteractionCallbacks.frozen} is true, camera/transform gestures are
 * ignored. A non-flat Flame still accepts its explicit rotor/slice grammar;
 * the app restarts accumulation once that gesture settles.
 *
 * Listeners are attached for the page lifetime — correct for this
 * single-instance SPA; there is no teardown path.
 */
export function attachInteractions(
  scene: FractalScene,
  orbit: OrbitCamera,
  callbacks: InteractionCallbacks,
): InteractionsHandle {
  const canvas = scene.canvas;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const dragPlane = new THREE.Plane();
  const dragOffset = new THREE.Vector3();

  let activeCamera: THREE.Camera = scene.camera;
  let activeKind: PointsViewportKind = "current";
  let activeRect: PointsInteractionView["rect"] =
    canvas.getBoundingClientRect();
  let activeAdjustable = true;

  let orbitMode: OrbitMode = "none";
  let dragging = false;
  /** Transform gestures own the target captured at pointerdown. The panel
   * selection may change while a document-level move/up is still arriving. */
  let dragTransformIndex: number | null = null;
  let dragTransformDirty = false;
  /** Wheel edits are independent of pointer gestures. The timeout captures
   * its target so a later selection change cannot commit the wrong map. */
  let wheelCommitIndex: number | null = null;
  let wheelCommitTimer: ReturnType<typeof setTimeout> | null = null;
  let fourDCommitTimer: ReturnType<typeof setTimeout> | null = null;
  let fourDGestureDirty = false;
  /** A Shift-started Flame rotor drag stays rotor-only until release even if
   * Shift is released; it must never fall through to the frozen camera. */
  let rotorOnly = false;
  /** True while the current orbitMode/dragging latch was begun by a touch —
   * scopes onPointerMove's stale-mouse release to mouse-owned gestures. */
  let latchFromTouch = false;
  let lastX = 0;
  let lastY = 0;
  let dollyStart = 0;
  let panStartX = 0;
  let panStartY = 0;
  let pinchDist = 0;
  let pinchAngle = 0;

  function resolveInteractionView(
    clientX: number,
    clientY: number,
  ): PointsInteractionView | null {
    // The fallback keeps attachInteractions usable with the intentionally
    // tiny scene doubles in its unit tests and with any older embedders: one
    // full-canvas adjustable view is the pre-feature contract.
    if (typeof scene.pointsInteractionView !== "function") {
      const rect = canvas.getBoundingClientRect();
      return {
        kind: "current",
        camera: scene.camera,
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        adjustable: true,
      };
    }
    return scene.pointsInteractionView(clientX, clientY);
  }

  function activateView(view: PointsInteractionView): void {
    activeKind = view.kind;
    activeCamera = view.camera;
    activeRect = view.rect;
    activeAdjustable = view.adjustable;
  }

  function refreshActiveView(): void {
    if (typeof scene.pointsInteractionViewForKind !== "function") return;
    const view = scene.pointsInteractionViewForKind(activeKind);
    if (!view) return;
    // A live panel inset/resize changes the pane rectangle, but the camera is
    // part of the pointerdown latch just like pane identity. Keeping it here
    // also makes a keyboard-triggered Perspective/Parallel toggle mid-drag
    // wait until the next gesture instead of changing the established plane.
    activeRect = view.rect;
    activeAdjustable = view.adjustable;
  }

  function setNdc(clientX: number, clientY: number): void {
    ndc.x = ((clientX - activeRect.left) / activeRect.width) * 2 - 1;
    ndc.y = -((clientY - activeRect.top) / activeRect.height) * 2 + 1;
  }

  // Screen-space pan: shift the orbit target along the camera's right/up axes,
  // scaled so a drag tracks the cursor at the target's depth.
  function panByScreen(dx: number, dy: number): void {
    activeCamera.updateMatrixWorld();
    const target = new THREE.Vector3(
      orbit.target[0],
      orbit.target[1],
      orbit.target[2],
    );
    const dist =
      activeCamera.position.distanceTo(target) *
      Math.tan(((scene.camera.fov / 2) * Math.PI) / 180);
    const right = new THREE.Vector3().setFromMatrixColumn(
      activeCamera.matrixWorld,
      0,
    );
    const up = new THREE.Vector3().setFromMatrixColumn(
      activeCamera.matrixWorld,
      1,
    );
    right.multiplyScalar((-dx * dist) / Math.max(activeRect.height, 1) / 2);
    up.multiplyScalar((dy * dist) / Math.max(activeRect.height, 1) / 2);
    orbit.panBy(right.x + up.x, right.y + up.y, right.z + up.z);
  }

  function dollyCamera(factor: number): void {
    const beforeRadius = orbit.spherical.radius;
    const beforeFov = orbit.fov;
    orbit.dolly(factor);
    if (orbit.spherical.radius !== beforeRadius || orbit.fov !== beforeFov) {
      callbacks.onCameraZoom();
    }
  }

  function emitTransformChange(index: number, cube: THREE.Object3D): void {
    callbacks.onTransformChange(index, {
      position: [cube.position.x, cube.position.y, cube.position.z],
      rotation: [cube.rotation.x, cube.rotation.y, cube.rotation.z],
      scale: [cube.scale.x, cube.scale.y, cube.scale.z],
    });
  }

  function cubeGeometryChanged(
    cube: THREE.Object3D,
    before: readonly [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ],
  ): boolean {
    return (
      cube.position.x !== before[0] ||
      cube.position.y !== before[1] ||
      cube.position.z !== before[2] ||
      cube.rotation.x !== before[3] ||
      cube.rotation.y !== before[4] ||
      cube.rotation.z !== before[5] ||
      cube.scale.x !== before[6] ||
      cube.scale.y !== before[7] ||
      cube.scale.z !== before[8]
    );
  }

  function cubeGeometry(
    cube: THREE.Object3D,
  ): readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ] {
    return [
      cube.position.x,
      cube.position.y,
      cube.position.z,
      cube.rotation.x,
      cube.rotation.y,
      cube.rotation.z,
      cube.scale.x,
      cube.scale.y,
      cube.scale.z,
    ];
  }

  function flushWheelCommit(): void {
    if (wheelCommitTimer !== null) {
      clearTimeout(wheelCommitTimer);
      wheelCommitTimer = null;
    }
    const index = wheelCommitIndex;
    wheelCommitIndex = null;
    if (index !== null) callbacks.onTransformCommit(index);
  }

  function scheduleWheelCommit(index: number): void {
    if (wheelCommitIndex !== null && wheelCommitIndex !== index) {
      flushWheelCommit();
    } else if (wheelCommitTimer !== null) {
      clearTimeout(wheelCommitTimer);
    }
    wheelCommitIndex = index;
    wheelCommitTimer = setTimeout(flushWheelCommit, WHEEL_COMMIT_DELAY_MS);
  }

  function flushFourDCommit(): void {
    if (fourDCommitTimer !== null) {
      clearTimeout(fourDCommitTimer);
      fourDCommitTimer = null;
    }
    if (!fourDGestureDirty) return;
    fourDGestureDirty = false;
    callbacks.onFourDViewCommit();
  }

  function scheduleFourDCommit(): void {
    fourDGestureDirty = true;
    if (fourDCommitTimer !== null) clearTimeout(fourDCommitTimer);
    fourDCommitTimer = setTimeout(flushFourDCommit, WHEEL_COMMIT_DELAY_MS);
  }

  function beginCameraGesture(event: Event): void {
    if (!activeAdjustable) {
      orbitMode = "none";
      return;
    }
    const touch = touchOf(event);
    if (touch && touch.touches.length === 2) {
      dollyStart = pinchSpan(touch).dist;
      const center = pinchCenter(touch);
      panStartX = center.x;
      panStartY = center.y;
      orbitMode = "dolly-pan";
      return;
    }
    const mouse = touch ? null : (event as MouseEvent);
    orbitMode = mouse && mouse.button === 2 ? "pan" : "rotate";
  }

  function beginTransformGesture(event: Event, index: number): void {
    dragging = true;
    dragTransformIndex = index;
    const cube = scene.guideCube(index);
    const touch = touchOf(event);
    if (touch && touch.touches.length === 2) {
      const span = pinchSpan(touch);
      pinchDist = span.dist;
      pinchAngle = span.angle;
      return;
    }
    if (!cube) return;
    const normal = new THREE.Vector3();
    activeCamera.getWorldDirection(normal);
    dragPlane.setFromNormalAndCoplanarPoint(normal, cube.position);
    raycaster.setFromCamera(ndc, activeCamera);
    const hit = new THREE.Vector3();
    raycaster.ray.intersectPlane(dragPlane, hit);
    dragOffset.copy(cube.position).sub(hit);
  }

  function onPointerDown(event: Event): void {
    const touch = touchOf(event);
    const mouse = touch ? null : (event as MouseEvent);
    const frozenRotor =
      callbacks.frozen() &&
      callbacks.selectedTransform() === null &&
      callbacks.fourDView() &&
      mouse?.shiftKey === true &&
      mouse.button === 0;
    if (callbacks.frozen() && !frozenRotor) return;
    const { x, y } = pointerXY(event);
    const continuingTouch =
      touch !== null && latchFromTouch && (dragging || orbitMode !== "none");
    if (!continuingTouch) {
      const view = resolveInteractionView(x, y);
      if (!view) return;
      activateView(view);
    }
    setNdc(x, y);
    lastX = x;
    lastY = y;
    // Clicking the canvas must focus it in EVERY mode (click-or-Tab must
    // reach the camera keys): the transform path's preventDefault below
    // would otherwise cancel the browser's focus-on-mousedown, leaving
    // focus on whatever panel control last had it — and the next arrow key
    // silently editing that control instead of the camera (wave-5 review
    // finding). Idempotent on the camera path, which gets the same focus by
    // default.
    canvas.focus({ preventScroll: true });

    // A second finger produces another touchstart during the same gesture.
    // It changes the gesture shape (move -> pinch), not its target or dirty
    // history, so preserve both latches while refreshing pinch baselines.
    if (continuingTouch) {
      if (dragging && dragTransformIndex !== null) {
        event.preventDefault();
        beginTransformGesture(event, dragTransformIndex);
      } else {
        beginCameraGesture(event);
      }
      return;
    }

    // Heal an older pointer latch before starting a genuinely new gesture;
    // this is the press-time twin of the buttonless-move escape below.
    if (dragging || orbitMode !== "none") onPointerUp();
    latchFromTouch = touch !== null;

    const selected = callbacks.selectedTransform();
    if (selected === null) {
      dragTransformIndex = null;
      dragTransformDirty = false;
      beginCameraGesture(event);
      rotorOnly = frozenRotor;
      return;
    }
    dragTransformDirty = false;
    event.preventDefault();
    beginTransformGesture(event, selected);
  }

  function moveCamera(event: Event, dx: number, dy: number): void {
    const mouse = touchOf(event) ? null : (event as MouseEvent);
    if (orbitMode === "rotate") {
      // Checked per-move (not latched at pointerdown), so pressing/releasing
      // Shift mid-drag switches live between orbiting and w-turning — both
      // are incremental deltas, so there is no jump on the switch. Touch
      // events have no shiftKey, so touch always orbits; touch has no other
      // way to turn the w-planes directly (there is no per-map w editor —
      // "4D" is unified into the ordinary transform editor, which does not
      // yet expose the `w` fields themselves), only the auto-tumble.
      if (callbacks.fourDView() && (rotorOnly || mouse?.shiftKey)) {
        // Dragging toward +screen-x rolls the world +x axis into +w; screen y
        // points down while world y points up, hence the dy negation for yw
        // (a feel default — each sign is trivially negatable).
        callbacks.onFourDRotate({
          xw: dx * ROTATE_SPEED,
          yw: -dy * ROTATE_SPEED,
          zw: 0,
        });
        fourDGestureDirty = true;
        return;
      }
      orbit.rotate(dx, dy);
    } else if (orbitMode === "pan") {
      panByScreen(dx, dy);
    } else if (orbitMode === "dolly-pan") {
      const touch = touchOf(event);
      if (!touch || touch.touches.length !== 2) return;
      const { dist } = pinchSpan(touch);
      if (dist > 0) dollyCamera(dollyStart / dist);
      dollyStart = dist;
      const center = pinchCenter(touch);
      panByScreen(center.x - panStartX, center.y - panStartY);
      panStartX = center.x;
      panStartY = center.y;
    }
  }

  function moveTransform(
    event: Event,
    index: number,
    dx: number,
    dy: number,
  ): boolean {
    const cube = scene.guideCube(index);
    if (!cube) return false;
    const before = cubeGeometry(cube);
    const touch = touchOf(event);
    const mouse = touch ? null : (event as MouseEvent);

    if (touch && touch.touches.length === 2) {
      const span = pinchSpan(touch);
      const factor = pinchDist === 0 ? 1 : span.dist / pinchDist;
      resizeGuideBox(cube, factor);
      cube.rotation.y += span.angle - pinchAngle;
      pinchDist = span.dist;
      pinchAngle = span.angle;
    } else if (mouse && mouse.buttons === 2) {
      cube.rotation.y += dx * ROTATE_SPEED;
      cube.rotation.x += dy * ROTATE_SPEED;
    } else {
      const point = pointerXY(event);
      setNdc(point.x, point.y);
      raycaster.setFromCamera(ndc, activeCamera);
      const hit = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(dragPlane, hit)) return false;
      cube.position.copy(hit.add(dragOffset));
    }
    if (!cubeGeometryChanged(cube, before)) return false;
    emitTransformChange(index, cube);
    return true;
  }

  function onPointerMove(event: Event): void {
    if (callbacks.frozen() && !rotorOnly) return;
    // A latched MOUSE gesture with no button still down behind it is stale —
    // the mouseup landed where no listener here could see it (released over
    // browser chrome, or a focus steal the blur listener below missed).
    // Release BOTH latches rather than track a button-less mouse: the camera
    // latch would orbit under it, and the transform latch would commit a
    // document edit on every hover move. Touch-owned latches are exempt — a
    // stray mousemove during a live pinch/orbit must not end it.
    if (
      (orbitMode !== "none" || dragging) &&
      !latchFromTouch &&
      !touchOf(event) &&
      (event as MouseEvent).buttons === 0
    ) {
      onPointerUp();
      return;
    }
    const { x, y } = pointerXY(event);
    // Preserve pane identity across dividers, but keep its rectangle current
    // while the panel inset animates or the canvas resizes mid-gesture.
    if (orbitMode !== "none" || dragging) refreshActiveView();
    const dx = x - lastX;
    const dy = y - lastY;
    if (orbitMode !== "none") {
      moveCamera(event, dx, dy);
    } else if (dragging && dragTransformIndex !== null) {
      event.preventDefault();
      if (moveTransform(event, dragTransformIndex, dx, dy)) {
        dragTransformDirty = true;
      }
    }
    lastX = x;
    lastY = y;
  }

  function onPointerUp(): void {
    const commitIndex = dragTransformDirty ? dragTransformIndex : null;
    dragging = false;
    orbitMode = "none";
    dragTransformIndex = null;
    dragTransformDirty = false;
    latchFromTouch = false;
    rotorOnly = false;
    activeKind = "current";
    activeCamera = scene.camera;
    activeRect = canvas.getBoundingClientRect();
    activeAdjustable = true;
    if (commitIndex !== null) callbacks.onTransformCommit(commitIndex);
    flushFourDCommit();
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    // A wheel can arrive while a pointer gesture is latched. Its scale/dolly
    // action belongs to that gesture, and must not replace the camera used by
    // the next drag move with whichever pane happens to be under the wheel.
    if (dragging || orbitMode !== "none") {
      refreshActiveView();
    } else {
      const view = resolveInteractionView(event.clientX, event.clientY);
      if (!view) return;
      activateView(view);
    }
    const selected = callbacks.selectedTransform();
    const frozenRotor =
      callbacks.frozen() &&
      selected === null &&
      callbacks.fourDView() &&
      event.shiftKey;
    if (callbacks.frozen() && !frozenRotor) return;
    if (selected === null && !activeAdjustable) return;
    if (wheelCommitIndex !== null && wheelCommitIndex !== selected) {
      flushWheelCommit();
    }
    if (selected === null) {
      if (callbacks.fourDView() && event.shiftKey) {
        // Chrome (Win/Linux) remaps Shift+vertical-wheel to deltaX — read
        // whichever axis moved.
        const raw = event.deltaY !== 0 ? event.deltaY : event.deltaX;
        // Normalize deltaMode (Firefox reports lines): 1 = lines (~16 px), 2 =
        // pages (~120 px).
        const px =
          event.deltaMode === 1
            ? raw * 16
            : event.deltaMode === 2
              ? raw * 120
              : raw;
        // Scroll-up rolls +z into +w, the same "push into w" convention as
        // the drag's xw/yw.
        callbacks.onFourDRotate({
          xw: 0,
          yw: 0,
          zw: clamp(
            -px * FOUR_D_WHEEL_SPEED,
            -FOUR_D_WHEEL_MAX,
            FOUR_D_WHEEL_MAX,
          ),
        });
        scheduleFourDCommit();
        return;
      }
      dollyCamera(event.deltaY > 0 ? 1.1 : 0.9);
      return;
    }
    const cube = scene.guideCube(selected);
    if (!cube) return;
    const before = cubeGeometry(cube);
    const factor = event.deltaY > 0 ? 0.95 : 1.05;
    resizeGuideBox(cube, factor);
    if (!cubeGeometryChanged(cube, before)) return;
    emitTransformChange(selected, cube);
    scheduleWheelCommit(selected);
  }

  function onContextMenu(event: Event): void {
    event.preventDefault();
  }

  // The keyboard path: scene.ts made the canvas focusable, so
  // this listener fires only while the canvas HAS focus — the scoping that
  // makes camera keys safe at all (bound globally, unmodified arrows would
  // shadow every panel slider's native adjustment and Space every focused
  // button). The key->action vocabulary lives in keyboard-camera.ts, pure
  // and tested; this applies actions through exactly the members the
  // pointer gestures use, so the two input paths cannot drift: orbit keys
  // call the same orbit.rotate/dolly, rotor keys ride the same
  // onFourDRotate wire (inheriting main.ts's session gates and the
  // pose-glide release), and frozen() admits only rotor/slice/motion-choice
  // keys during a non-flat Flame. preventDefault fires only for a produced
  // action, so unhandled keys keep their page semantics. Deliberately
  // camera-only regardless of the transform selection — guide-box nudging
  // stays slider-based (the keyboard work's own scope line).
  function onKeyDown(event: KeyboardEvent): void {
    // AltGr on Windows reports ctrlKey+altKey together, and on many
    // layouts (QWERTZ, AZERTY...) [ and ] are AltGr chords — so ctrl+alt
    // TOGETHER producing a printable character is text input, not a
    // shortcut chord, and must not be refused (wave-5 review finding).
    // Ctrl+Alt with a non-printable key (arrows — OS workspace switches)
    // stays a chord.
    const altGr =
      (event.ctrlKey && event.altKey && event.key.length === 1) ||
      event.getModifierState("AltGraph");
    const action = cameraKeyAction(
      {
        key: event.key,
        shiftKey: event.shiftKey,
        withChordModifier:
          (event.ctrlKey || event.altKey || event.metaKey) && !altGr,
        repeat: event.repeat,
      },
      { fourD: callbacks.fourDView(), sliceOn: callbacks.fourDSliceOn() },
    );
    if (action === null) return;
    const frozenActionAllowed =
      action.kind === "rotor" ||
      action.kind === "slice" ||
      (action.kind === "toggleMotion" && callbacks.fourDView());
    if (callbacks.frozen() && !frozenActionAllowed) {
      return;
    }
    event.preventDefault();
    if (action.kind === "orbit") {
      orbit.rotate(action.dx, action.dy);
    } else if (action.kind === "dolly") {
      dollyCamera(action.factor);
    } else if (action.kind === "rotor") {
      callbacks.onFourDRotate(action);
      scheduleFourDCommit();
    } else if (action.kind === "slice") {
      callbacks.onFourDSliceNudge(action.delta);
      scheduleFourDCommit();
    } else {
      callbacks.onToggleAutoMotion();
    }
  }

  canvas.addEventListener("mousedown", onPointerDown);
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("touchstart", onPointerDown, { passive: false });
  document.addEventListener("mousemove", onPointerMove);
  document.addEventListener("touchmove", onPointerMove, { passive: false });
  document.addEventListener("mouseup", onPointerUp);
  document.addEventListener("touchend", onPointerUp);
  // Android fires touchcancel — NOT touchend — when the system claims a
  // gesture mid-touch (navigation swipe, app switch, notification shade).
  // Without this the orbitMode/dragging latch sticks, so gestureActive()
  // reports a phantom gesture forever (pausing the auto-orbit) and the next
  // touch resumes a stale mode.
  document.addEventListener("touchcancel", onPointerUp);
  // The mouse twin of that reset: a focus steal mid-button-hold (OS dialog,
  // Alt-Tab, screen lock) swallows the mouseup the same way. onPointerMove's
  // stale-latch release heals it at the first button-less move, so this
  // exists for the mouse that never moves again — without it gestureActive()
  // pauses the auto-orbit indefinitely.
  window.addEventListener("blur", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);

  // Reads the same flags the document-level mouseup/touchend reset, so this
  // can never report a gesture the listeners themselves consider over.
  return { gestureActive: () => dragging || orbitMode !== "none" };
}
