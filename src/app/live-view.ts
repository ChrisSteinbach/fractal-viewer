/** Live orbit and 4D view. A single browser preference controls both kinds
 * of motion. Poses, gesture endpoints and entry support have separate lives. */
import type { SurfaceCalls } from "../surface/surface-scene";
import { toTransform4 } from "../shape/affine4";
import { resolvePalette } from "../look/palette";
import type { Vec4 } from "../shape/vec";
import { AUTO_ORBIT_RATE } from "./block-motion";
import type { CloudResult4D } from "../points/cloud-worker-core";
import type { FlameWorkerCommand } from "../flame/flame-worker-protocol";
import type { FourDView, FourDTween, FourDPose } from "../view/four-d-view";
import type { OrbitCamera } from "../view/orbit";
import { FOUR_D_SLICE_WIDTH } from "../points/points-look";
import { wSupport } from "../view/rotor4";
import type { FractalScene } from "./scene";
import type { AppState } from "./state-model";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import { resolveAutoMotion } from "./viewer-prefs";
type WorkerView = Extract<FlameWorkerCommand, { type: "setFourDView" }>["view"];
type Handlers = Pick<
  UiHandlers,
  | "onFourDSliceToggle"
  | "onFourDSliceInput"
  | "onFourDSliceCommit"
  | "onFourDSliceThicknessInput"
  | "onFourDSliceRelColorToggle"
  | "onFourDTumbleSpeedInput"
  | "onAutoMotionToggle"
  | "onAutoOrbitSpeedInput"
>;
export interface LiveViewDeps {
  state(): AppState;
  scene: Pick<FractalScene, "fourDWSupport" | "setFourDSlice" | "setRot4"> & {
    readonly surface: SurfaceCalls<"setSurface4View">;
  };
  ui: Pick<
    Ui,
    | "setAutoMotionToggle"
    | "resetFourDSlice"
    | "resetFourDTumbleSpeed"
    | "updateLabels"
    | "setFourDSlice"
    | "resetAutoOrbitSpeed"
  >;
  orbit: OrbitCamera;
  fourDView: FourDView;
  fourDTween: FourDTween;
  preference: boolean | undefined;
  prefersReducedMotion(): boolean;
  save(checked: boolean): void;
  showMotion(checked: boolean): void;
  letGo(): void;
  /** A hand moved the 4D view. */
  viewMoved(): void;
  motionHeld(): boolean;
  stopClip(): void;
  releaseFlame(): void;
  releaseSurface(): void;
  clearPose(): void;
  captureHeld(): boolean;
  sliceOutgrewCloud(): boolean;
  slabAvailable(): boolean;
  projected(): CloudResult4D | null;
  commitFlame(view: WorkerView): void;
  commitSolid(view: WorkerView): void;
}

export function createLiveView(app: LiveViewDeps) {
  const { ui, scene, orbit, fourDView, fourDTween } = app;
  let autoMotionUserChoice = app.preference;
  const autoMotionEnabled = () =>
    resolveAutoMotion(autoMotionUserChoice, app.prefersReducedMotion());
  let autoOrbitOn = autoMotionEnabled();
  let autoOrbitSpeed = 1;
  ui.setAutoMotionToggle(autoOrbitOn);
  // A saved first pose can arrive without a fresh-visit reset.
  fourDView.tumbleOn = autoOrbitOn;
  let circled = 0;
  /** The camera goes around a flat scene for so many seconds. */
  function circleCamera(seconds: number): void {
    const angle = seconds * AUTO_ORBIT_RATE * autoOrbitSpeed;
    orbit.spherical.theta -= angle;
    circled += angle;
  }

  /** Push the live 4D view to the Surface slice tracer, unless a capture
   * owns its uniforms (frame-loop.ts's 4D surface branch says why). */
  function pushSurface4View(): void {
    if (!app.captureHeld()) placeSurfaceSlice();
  }

  /** The same for a session that starts, whose tracer no capture has yet. */
  function placeSurfaceSlice(): void {
    scene.surface.setSurface4View(
      fourDView.matrix(),
      // A block's leg can install a system larger than the cloud the slice
      // fraction is read against; the tracer takes the saved plane itself.
      fourDView.effectiveSliceCenter(
        scene.fourDWSupport(),
        !app.sliceOutgrewCloud(),
      ),
      // Sessions whose fold set breaks segment exactness clamp the slab
      // thickness to 0 (the row is hidden too).
      app.slabAvailable() ? fourDView.sliceThickness : 0,
      fourDView.sliceAnchor,
    );
  }

  /**
   * The normalized slice centre every renderer actually draws at: the WORLD
   * hyperplane the view carries, read against THIS session's cloud, or the
   * stored normalized value when the view names no plane (see
   * `FourDPose.sliceW`). The document keeps the sender's own fraction
   * untouched — rewriting it would make a reloaded link copy a different
   * document — so the plane lives here, on the display side of the line.
   */
  function liveSliceCenter(): number {
    return fourDView.effectiveSliceCenter(scene.fourDWSupport());
  }

  // Push the current soft-slice view state to the scene shader. Shared by
  // resetFourDView() and the three slice handlers that have a POINT-CLOUD
  // meaning — on/center/relative-color — each of which mutates a fourDView
  // slice field and then re-uploads the trio. The fourth, slab thickness
  // deliberately does not come here: it is surface-tracer-only, and the
  // cloud's slice has a fixed Gaussian width of its own.
  function pushFourDSlice(): void {
    scene.setFourDSlice(
      fourDView.sliceOn,
      liveSliceCenter(),
      fourDView.sliceRelColor,
    );
  }

  // Reset the 4D VIEW state to a "fresh visit" baseline (rotor to identity,
  // tumble at default speed — running unless reduced motion or the user's
  // sticky toggle choice says paused — slice off; the baseline itself, plus
  // the paused-view rotor seeding, lives in FourDView.reset) and push it to
  // the scene + UI. Now that "4D" is a property of the system rather than a
  // mode, this fires from regenerate() on (a) a flat→non-flat transition and
  // (b) a whole-system replacement (preset load / Surprise Me) that lands on
  // a non-flat system — never on a subsequent edit to an already-4D system,
  // so nudging a slider can't throw away an in-progress tumble/slice.
  function resetFourDView(): void {
    const motionOn = autoMotionEnabled();
    fourDView.reset(motionOn);
    ui.setAutoMotionToggle(motionOn);
    pushFourDSlice();
    ui.resetFourDSlice();
    ui.resetFourDTumbleSpeed(fourDView.tumbleOn);
    // The reset can PARK the tumble (reduced motion, or a sticky "off"
    // choice), and the help box opens by naming the motion. The
    // flatness flip that brings us here painted that box BEFORE the reset ran
    // — against the outgoing view's flag — so it owes a repaint now.
    ui.updateLabels(app.state());
  }

  // Restore a saved 4D view pose — resetFourDView's document-driven
  // sibling, and the 4D mirror of applyCameraPose: rotor + slice snap to
  // the pose, and the same scene/UI pushes the reset does keep the shader
  // uniforms and the panel's slice controls in step. Tumble on/off/speed are
  // deliberately untouched — they're not in the pose (on/off is a browser
  // viewer preference; speed is session-only). The explicit setRot4 matters on the
  // paths where animate()'s own per-4D-frame push hasn't run yet (boot's
  // synchronous first paint).
  function applyFourDPose(pose: FourDPose): void {
    fourDTween.cancel();
    fourDView.applyPose(pose);
    pushFourDSlice();
    scene.setRot4(fourDView.matrix());
    syncFourDSliceUi();
  }

  // Reflect the live slice state in the panel controls — the sync side of
  // ui.setFourDSlice, shared by applyFourDPose and the frame a pose glide
  // lands on (see animate()'s 4D block).
  function syncFourDSliceUi(): void {
    ui.setFourDSlice(
      fourDView.sliceOn,
      // The panel shows the plane being DRAWN, not the sender's fraction.
      liveSliceCenter(),
      fourDView.sliceRelColor,
      fourDView.sliceThickness,
    );
  }

  // The user's hand landing on the 4D view (a Shift-drag/-wheel rotor
  // gesture, a slice control) takes it back from the document: cancel an
  // in-flight pose glide — its per-frame applyPose would overwrite the
  // gesture on the very next frame — AND drop a pose still waiting for its
  // cloud, which would otherwise re-stomp the gesture at arrival. The 4D
  // sibling of cancelTween on a camera grab; deliberately does NOT stop a
  // running show (neither does grabbing the camera).
  function releaseFourDPoseControl(): void {
    // The clip records automatic motion; a hand on the 4D view is a
    // different motion — stop the run (partial clip saved), the same
    // "user reached in" contract every chokepoint gives the exports.
    app.stopClip();
    app.letGo();
    app.viewMoved();
    fourDTween.cancel();
    app.releaseFlame();
    app.releaseSurface();
    app.clearPose();
  }

  // The one auto-motion path: the panel checkbox and canvas Space key both
  // land here, so camera orbit, rotor tumble, help wording, and the persisted
  // preference cannot diverge across dimensions.
  function applyAutoMotionToggle(checked: boolean): void {
    app.letGo();
    autoMotionUserChoice = checked;
    autoOrbitOn = checked;
    fourDView.tumbleOn = checked;
    app.showMotion(checked);
    // The canvas help box opens by naming the motion, so a pause has to reach
    // it; ui.ts has already recorded the contextual flag on either input
    // path, and this repaint updates the canvas wording.
    ui.updateLabels(app.state());
    app.save(checked);
  }

  // The 3D sibling of resetFourDView(): return the auto-orbit to its "fresh
  // visit" baseline — running (paused under reduced motion, still an explicit
  // opt-in there) at default speed, except that a manual toggle is sticky —
  // once the user has chosen, fresh visits keep their choice and only
  // re-center the speed. Fires from regenerate() on the mirrored triggers —
  // (a) a non-flat→flat transition and (b) a whole-system replacement that
  // lands on a flat system — plus once at boot, so a paused or re-sped orbit
  // survives ordinary edits exactly like the tumble does. No orientation to
  // reset: theta IS the live camera, and yanking it would discard the user's
  // framing.
  function resetAutoOrbitView(): void {
    autoOrbitOn = autoMotionEnabled();
    ui.setAutoMotionToggle(autoOrbitOn);
    autoOrbitSpeed = 1;
    ui.resetAutoOrbitSpeed();
  }

  /**
   * The live 4D pose, with the WORLD hyperplane it sits on filled in from
   * the landed cloud's support when the view does not already carry one (a
   * slider edit drops it, since the document may not claim a plane the user
   * has moved off). Recording it does not move the slice — it names the
   * plane the current normalized centre already resolves to — and a view
   * whose plane is still known re-emits it VERBATIM, so a document survives
   * a decode/encode round trip byte for byte rather than through
   * `world / support * support`.
   */
  function fourDPoseForDocument(): FourDPose {
    const support = scene.fourDWSupport();
    if (fourDView.sliceW === undefined && support > 0) {
      fourDView.retainSliceWorld(fourDView.sliceCenter * support);
    }
    return fourDView.pose();
  }

  // Snapshot the entry 4D view for a render worker: the current rotor + the
  // cloud's pivot/support amplitude, the slice window, and the
  // "legacy"-palette color dispatch inputs. The flame and voxel start
  // commands declare structurally identical `fourD` blocks, so the one
  // snapshot feeds both. Undefined while the view is 3D — the workers then
  // take their unchanged 3D paths. The tumble needs no explicit pause here:
  // animate() early-returns past the whole 4D block while either render is
  // active, so fourDView's automatic rotor stops advancing. Settled manual
  // rotor/slice edits later replace only the mutable view half through
  // setFourDView; each worker retains this entry geometry, centre and support.
  function fourDRenderSnapshot():
    | NonNullable<Extract<FlameWorkerCommand, { type: "start" }>["fourD"]>
    | undefined {
    const cloud = app.projected();
    if (!cloud) return undefined;
    const state = app.state();
    const rotor = fourDView.matrix();
    // Tiling moves raw display images, while Height/Radius/Position belong to
    // the canonical source. Keep those frames independent: active render
    // workers replace the geometry frame with their certified carrier, but
    // color normalization must never follow that pivot.
    const colorSource = cloud.canonicalColorSource ?? cloud;
    const b = cloud.bounds;
    const halfExtents: Vec4 = [
      (b.maxX - b.minX) / 2,
      (b.maxY - b.minY) / 2,
      (b.maxZ - b.minZ) / 2,
      (b.maxW - b.minW) / 2,
    ];
    const colorBounds = colorSource.bounds;
    const colorHalfExtents: Vec4 = [
      (colorBounds.maxX - colorBounds.minX) / 2,
      (colorBounds.maxY - colorBounds.minY) / 2,
      (colorBounds.maxZ - colorBounds.minZ) / 2,
      (colorBounds.maxW - colorBounds.minW) / 2,
    ];
    // Mirrors scene.ts's updateWAmp4 exactly (same support function, same
    // 1e-6 degenerate-cloud floor) so the workers' normalized signed-w
    // signal s can't drift from the shader's.
    const invWAmp = 1 / Math.max(wSupport(rotor, halfExtents), 1e-6);
    // The "radius" color mode's normalization: the same min→max 4D-distance
    // range over the explorer's own cloud that buildColors4's radius branch
    // bakes with, so the render's ramp matches the explorer's colors.
    const { positions, w, center: colorCenter } = colorSource;
    const { pivot: center, center: boxCenter, count } = cloud;
    let radiusMin = Infinity;
    let radiusMax = 0;
    for (let i = 0; i < count; i++) {
      const dx = positions[i * 3] - colorCenter[0];
      const dy = positions[i * 3 + 1] - colorCenter[1];
      const dz = positions[i * 3 + 2] - colorCenter[2];
      const dw = w[i] - colorCenter[3];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz + dw * dw);
      if (d < radiusMin) radiusMin = d;
      if (d > radiusMax) radiusMax = d;
    }
    if (!Number.isFinite(radiusMin)) radiusMin = 0; // empty cloud (count 0).
    return {
      transforms4: state.transforms.map(toTransform4),
      finalTransform4: state.finalTransform
        ? toTransform4(state.finalTransform)
        : null,
      rotor,
      center,
      halfExtents,
      boxCenter,
      colorCenter,
      colorHalfExtents,
      invWAmp,
      sliceOn: fourDView.sliceOn,
      sliceCenter: liveSliceCenter(),
      sliceWidth: FOUR_D_SLICE_WIDTH,
      sliceRelativeColor: fourDView.sliceRelColor,
      colorMode: state.fourDColor,
      colorGamma: state.colorGamma,
      positionAxisColors: state.positionAxisColors,
      radiusMin,
      radiusMax,
      // Height/Radius ramp palette, resolved exactly like the explorer's own
      // bake (applyFourDColor) so the render matches Points — snapshotted here
      // like the other color inputs, then kept current by the shared Color
      // editor's atomic worker command.
      rampPalette: resolvePalette(state.rampPaletteId, state.customPalette),
    };
  }

  /** The settled mutable half of the active 4D worker view. Each worker
   * recomputes signed-W normalization from its own retained entry bounds. */
  function fourDWorkerView(): Extract<
    FlameWorkerCommand,
    { type: "setFourDView" }
  >["view"] {
    return {
      rotor: fourDView.matrix(),
      sliceOn: fourDView.sliceOn,
      sliceCenter: liveSliceCenter(),
      sliceWidth: FOUR_D_SLICE_WIDTH,
      sliceRelativeColor: fourDView.sliceRelColor,
    };
  }

  /** Restart the active non-flat converging renderer at one settled manual
   * endpoint. Route by the active session snapshot, not the current document:
   * an authored dimension change must not retarget or orphan an older worker. */
  function commitFourDWorkerView(): void {
    const view = fourDWorkerView();
    app.commitFlame(view);
    app.commitSolid(view);
  }

  /**
   * One step of automatic 4D pose motion. While a timeline leg's pose glide
   * is in flight it owns the rotor — the tumble stands aside instead of
   * composing on top and jittering the approach — and the slice uniforms
   * follow the glide's per-frame center lerp; the tumble resumes on the
   * frame after the glide lands (fourDView.tick is a no-op while paused). It
   * also waits while the view on screen is on its way into a renderer
   * (viewWaits).
   * Shared by the explorer's 4D frame path and the 4D surface render's
   * live-pose push — the two per-frame consumers of the pose, each pushing
   * to its own shader afterwards.
   */
  function advanceFourDPose(dt: number): void {
    if (fourDTween.active) {
      fourDTween.advance();
      pushFourDSlice();
      // The frame the glide lands on: reflect the arrived slice in the
      // panel controls. The per-frame lerp above deliberately skips the
      // UI (the panel is closed during playback), but the LANDING must
      // not leave it stale for when the panel reopens — the arrival-side
      // sync (applyFourDPose via the pending pose hint) only covers legs
      // whose cloud landed after the glide had already finished.
      if (!fourDTween.active) syncFourDSliceUi();
    } else if (!app.motionHeld()) {
      fourDView.tick(dt);
    }
  }

  const handlers: Handlers = {
    // Live slice state is owned by FourDView (like the tumble clock): it
    // never touches AppState or persistence AS STATE — though a snapshot of
    // it rides the saved document as part of the 4D pose (currentDocument) —
    // so these write straight to fourDView and re-upload the slice trio to
    // the scene (see pushFourDSlice). Each first cancels an in-flight pose
    // glide and drops a pending pose (releaseFourDPoseControl): the glide
    // re-applies its slice fields every frame, and the pending pose would
    // re-stomp at arrival — the user's hand wins, same as a camera grab
    // cancelling cameraTween.
    onFourDSliceToggle: (checked) => {
      releaseFourDPoseControl();
      fourDView.sliceOn = checked;
      pushFourDSlice();
      commitFourDWorkerView();
    },
    onFourDSliceInput: (value) => {
      releaseFourDPoseControl();
      fourDView.sliceCenter = value;
      pushFourDSlice();
    },
    onFourDSliceCommit: commitFourDWorkerView,
    // Slab thickness is the one slice field with NO point-cloud meaning — the
    // cloud's own slice is a fixed-width Gaussian — so it deliberately skips
    // pushFourDSlice(). Its only consumer is the 4D surface tracer, which
    // animate()'s per-frame setSurface4View push picks it up from on the very
    // next frame.
    onFourDSliceThicknessInput: (value) => {
      releaseFourDPoseControl();
      fourDView.sliceThickness = value;
    },
    onFourDSliceRelColorToggle: (checked) => {
      releaseFourDPoseControl();
      fourDView.sliceRelColor = checked;
      pushFourDSlice();
      commitFourDWorkerView();
    },
    // One browser-owned automatic-motion switch drives this tumble and the
    // flat camera orbit. The two speed handlers remain contextual session
    // state and neither belongs to the Saved-view FourDPose.
    onFourDTumbleSpeedInput: (value) => {
      fourDView.tumbleSpeed = value;
    },
    onAutoMotionToggle: applyAutoMotionToggle,

    onAutoOrbitSpeedInput: (value) => {
      autoOrbitSpeed = value;
    },
  };
  return {
    handlers,
    liveSliceCenter,
    circleCamera,
    resetFourDView,
    resetAutoOrbitView,
    applyFourDPose,
    syncFourDSliceUi,
    releaseFourDPoseControl,
    applyAutoMotionToggle,
    autoMotionEnabled,
    pushSurface4View,
    placeSurfaceSlice,
    advanceFourDPose,
    fourDPoseForDocument,
    fourDRenderSnapshot,
    fourDWorkerView,
    commitFourDWorkerView,
    /** How far the camera has gone round by itself so far. */
    get circled() {
      return circled;
    },
    get orbitOn() {
      return autoOrbitOn;
    },
    set orbitOn(value: boolean) {
      autoOrbitOn = value;
    },
    nudge(this: void, delta: number) {
      releaseFourDPoseControl();
      fourDView.sliceCenter = Math.max(
        -1,
        Math.min(1, fourDView.sliceCenter + delta),
      );
      pushFourDSlice();
      syncFourDSliceUi();
    },
  };
}
