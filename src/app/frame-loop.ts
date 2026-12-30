/**
 * One animation frame, in two phases: the LOGIC that decides what this frame
 * shows, and the RENDER that paints it with whichever renderer is up. The
 * realtime loop runs both back to back; a timeline clip and the offline
 * export call them at virtual times of their own.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import type { SceneVeil } from "./picture-scene-veil";
import type { CameraTween } from "../view/camera-tween";
import { glowExposure } from "./exposure";
import type { FourDTween, FourDView } from "../view/four-d-view";
import type { createPointsCloud } from "./points-cloud";
import type { CameraPose, OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import type { AppState } from "./state-model";
import type { Ui } from "./ui";

/** Something polled once a frame with the frame's time. */
interface Ticked {
  tick(now: number): void;
}

/** A show that also needs to hear that Points painted it. */
interface Show {
  pointsShown(): void;
}

export interface FrameLoopDeps {
  requestFrame: (frame: () => void) => void;
  now: () => number;
  state: () => AppState;
  scene: Pick<
    FractalScene,
    | "applyCamera"
    | "updateFog"
    | "render"
    | "renderSolid"
    | "renderFlame"
    | "needsRender"
    | "setRot4"
    | "setGlowExposure"
    | "camera"
    | "renderer"
  > & {
    readonly surface: SurfaceCalls<
      "surfaceCompositeNeeded" | "presentSurfaceComposite"
    >;
  } & { veil: Pick<SceneVeil, "finishFrame"> };
  ui: Pick<Ui, "setSurfaceFocusInView" | "mutationsOpen">;
  orbit: OrbitCamera;
  points: Pick<
    ReturnType<typeof createPointsCloud>,
    "fourD" | "projected" | "flat"
  >;

  // What the logic phase advances, in this order.
  cameraTween: Pick<CameraTween, "advance" | "poseGliding">;
  syncContinuousZoomUi: () => void;
  openedLink: { holdsView: boolean; look(pose: CameraPose): void };
  cameraPose: () => CameraPose;
  panelInset: Ticked;
  generation: { advance(now: number): void };
  backdrop: Ticked & { followView(): void };
  drift: Show & { tick(): void };
  timelinePlayback: Show & Ticked;
  balloonInflate: Ticked;

  /** Looks at the view that the frame has shown. */
  addressView: Ticked;

  // What the render phase paints, and what decides how.
  timelineClip: { drives: boolean };
  focusPicker: { waiting: boolean; stop(): void };
  focusView: () => { seen: Parameters<Ui["setSurfaceFocusInView"]>[0] } | null;
  clips: { making: boolean };
  surfaceFrames: {
    captureHeld: boolean;
    tick(now: number, force: boolean): void;
  };
  lightGuides: { followClip(): void };
  motionGap: { next(now: number): number };
  roundedGlassActive: () => boolean;
  tickGlass: (now: number, force: boolean) => void;
  failGlass: (error: unknown) => void;
  liveView: { orbitOn: boolean };
  still: { holdsBackdrop: boolean };
  viewWaits: () => boolean;
  gestures: { gestureActive(): boolean };
  circleCamera: (dt: number) => void;
  recorder: { recording: boolean };
  solidSession: { hasFirstFrame: boolean };
  flameSession: { hasFirstFrame: boolean };
  flameMotion: { active: boolean };
  surfaceActive: () => boolean;
  surfaceSession: { facts: { is4D: boolean }; canDraw: boolean };
  surfaceGrid: { release(): void };
  fourDTween: Pick<FourDTween, "active">;
  fourDView: Pick<FourDView, "matrix">;
  advanceFourDPose: (dt: number) => void;
  pushSurface4View: () => void;
  showcase: { tick(): void };
  adaptiveResolution: { frame(now: number, rendered: boolean): void };
}

export function createFrameLoop(deps: FrameLoopDeps) {
  const {
    scene,
    ui,
    orbit,
    points,
    cameraTween,
    clips,
    surfaceFrames,
    motionGap,
    liveView,
    still,
    viewWaits,
    gestures,
    circleCamera,
    adaptiveResolution,
  } = deps;

  // While a flame render is active, accumulation/downsample/tone-map all
  // happen in the worker (see flame-worker-core.ts) and arrive as "progress"
  // events (handleFlameEvent) — this loop just keeps redrawing whatever
  // image was most recently uploaded via scene.setFlameImage.
  function run(): void {
    deps.requestFrame(run);
    // A clip of the timeline ticks the page itself, frame by frame, and waits
    // for what each of them needs. The loop goes on when it is done.
    if (deps.timelineClip.drives) return;
    const now = deps.now();
    logic(now);
    render(now, false);
    deps.addressView.tick(now);
  }

  /**
   * The animate loop's LOGIC phase (split out for the offline export):
   * everything that decides WHAT this frame shows — camera/pose tween
   * advance, the panel inset ease, the morph sample (which issues this
   * frame's generation request), the drift/timeline show polls (which may
   * launch a leg or finish a run), and the balloon "Inflate" sweep
   * (absolute-time motion like the tweens above, mode-independent so it
   * reaches both the explorer and a live surface session). The realtime
   * loop runs it back-to-back with {@link render}; the offline export
   * driver runs it at each frame's virtual time and AWAITS the generator
   * settling in between, so the frame's own sample — not the previous
   * frame's — is what gets rendered and encoded.
   */
  function logic(now: number): void {
    const cameraFovBeforeTween = orbit.fov;
    cameraTween.advance();
    if (orbit.fov !== cameraFovBeforeTween) deps.syncContinuousZoomUi();
    if (deps.openedLink.holdsView) deps.openedLink.look(deps.cameraPose());
    // Flame's view stands still, but this is no part of it: it slides the
    // finished picture (scene.renderFlame), so no new one is needed.
    deps.panelInset.tick(now);
    // The replace-load morph: while one is in flight, send this frame's
    // interpolated system as a generation request — the same once-per-frame
    // poll pattern as cameraTween/buildReplay. Deliberately NOT routed
    // through regenScheduler (this loop is already once per frame);
    // cloudGenerator's at-most-one-in-flight latest-wins slot absorbs frames
    // that outrun the worker. The terminal sample sends the real replaced/fit
    // request and deactivates the tween (see requestMorphSample). Polled
    // ABOVE the render modes' early returns — harmlessly: switchRenderMode
    // snaps the tween on the way INTO a flame/solid render, so it is always
    // idle there.
    deps.generation.advance(now);
    deps.backdrop.tick(now);
    // The shows, after the morph: when the tab comes back from the background
    // both can be due at once, and the leg on its way must land before the next
    // one sets out.
    deps.drift.tick();
    deps.timelinePlayback.tick(now);
    deps.balloonInflate.tick(now);
  }

  /**
   * The animate loop's RENDER phase (split out for the offline export): the
   * per-mode scene painting plus everything display-side that rides it —
   * the motion dt tick (auto-orbit / 4D tumble), glow exposure, the build
   * replay's reveal, and the adaptive-resolution governor. `force` is the
   * offline export driver's flag: render-on-demand would skip a
   * visually-identical dwell frame, but the encoder needs a painted canvas
   * for every timestamp — and the governor is skipped on those forced
   * frames (the export pinned the scale to 1, and "frame time" between
   * virtual steps measures nothing the ladder should react to).
   */
  function render(now: number, force: boolean): void {
    if (deps.focusPicker.waiting && deps.focusView() === null) {
      deps.focusPicker.stop();
    }
    tickRenderModes(now, force);
    ui.setSurfaceFocusInView(deps.focusView()?.seen ?? null);
    // Redraw the decorative image for the view just applied, in every mode.
    // Realtime only: a clip export follows the view in its own step, BEFORE
    // this, and must not launch a new asynchronous job after that frame's
    // settle point. A capture holding the tracer has its background already.
    if (!force && !clips.making && !surfaceFrames.captureHeld) {
      deps.backdrop.followView();
    }
    // A dip's opaque veil changes every frame even when nothing traced.
    scene.veil.finishFrame();
  }

  function tickRenderModes(now: number, force: boolean): void {
    deps.lightGuides.followClip();
    if (deps.roundedGlassActive()) {
      motionGap.next(now);
      try {
        deps.tickGlass(now, force);
      } catch (error) {
        deps.failGlass(error);
      }
    } else if (deps.state().renderMode === "solid") {
      paintSolid(now, force);
    } else if (deps.surfaceActive()) {
      paintSurface(now, force);
    } else if (deps.state().renderMode === "flame") {
      paintFlame(now, force);
    } else {
      paintPoints(now, force);
    }
  }

  /** Whether the camera turntable may turn this frame. */
  function mayOrbit(): boolean {
    return (
      liveView.orbitOn &&
      !ui.mutationsOpen() &&
      !still.holdsBackdrop &&
      !viewWaits() &&
      !gestures.gestureActive() &&
      !cameraTween.poseGliding
    );
  }

  /** The density-adaptive exposure the additive glow cloud is drawn with. */
  function exposeGlow(count: number, radius: number): void {
    scene.setGlowExposure(
      glowExposure(
        count,
        radius,
        orbit.spherical.radius,
        (scene.camera.fov * Math.PI) / 180,
        scene.renderer.domElement.clientHeight,
      ) * deps.state().glowBrightness,
    );
  }

  function paintSolid(now: number, force: boolean): void {
    // Flat Solid is world-space: the camera turntable is independent of
    // voxel accumulation, so it remains live without restarting or
    // preventing convergence. Non-flat Solid bakes the 4D rotor into its
    // worker snapshot and keeps that different mechanism parked.
    if (!points.fourD) {
      const dt = motionGap.next(now);
      // The camera of a clip that is made frame by frame is the clip's own.
      // The recorder films this motion.
      if (!clips.making && mayOrbit()) circleCamera(dt);
    }
    // Unlike the flame's frozen view, the volume is world-space: keep
    // applying the live orbit camera so the user can keep looking around
    // while accumulation converges.
    scene.applyCamera(orbit);
    const renderedSolid = scene.needsRender || deps.recorder.recording || force;
    if (deps.solidSession.hasFirstFrame) {
      if (renderedSolid) scene.renderSolid();
    } else {
      // Keep showing the live explorer (fog + point cloud) until the
      // worker's first grid lands, avoiding a flash of an empty volume
      // during the worker startup gap.
      scene.updateFog();
      if (renderedSolid) scene.render();
    }
    if (!force) adaptiveResolution.frame(now, renderedSolid);
  }

  function paintSurface(now: number, force: boolean): void {
    // The DE is world-space like the solid volume: live orbit camera. The
    // first-frame gate only matters for the (unreachable-in-practice)
    // failed-build window — the uniforms are uploaded synchronously in
    // enter() — but keeping it preserves the sessions' shared contract.
    scene.applyCamera(orbit);
    // A 4D session's rotor + w-slice stay LIVE too: advance the
    // tumble/glide and push the pose every frame — the one funnel that
    // keeps slice-slider drags, rotor gestures, and timeline pose glides
    // live in-mode with zero per-control wiring (setSurface4View's
    // equality guard keeps render-on-demand honest). The early return
    // below skips the shared points.fourD block, so this branch owns its own
    // motion dt, exactly like that block's.
    if (deps.surfaceSession.facts.is4D) {
      const dt4 = motionGap.next(now);
      // The ambient tumble PARKS in surface mode: every tick would
      // invalidate the frame, pinning the tier scheduler in preview so the
      // settle never arms — on non-trivial systems not even the preview
      // completes between ticks. Directed pose glides (timeline legs) stay
      // live — they are finite, and the settle arms the moment one lands —
      // and user motion (Shift-drag rotor, slice slider) still flows
      // through setSurface4View below. The user's tumble preference is
      // untouched; the projection view resumes it on exit. The panel hides
      // the tumble speed in-mode (view-rows.ts) and explains the
      // parked shared preference beside it.
      if (deps.fourDTween.active) deps.advanceFourDPose(dt4);
      // A capture owns the tracer's uniforms: pushing a live
      // rotor/w-slice between two pump calls of a drain would trace the
      // frame's remaining rows at a DIFFERENT hyperplane from the ones
      // already written, and the export would be a PNG split across two
      // poses. The pose itself keeps advancing — a timeline leg runs on
      // an absolute schedule, so pausing it here would desync every leg
      // after it — and only the PUSH waits; the first tick past the
      // export sends whatever pose the glide actually reached.
      deps.pushSurface4View();
    }
    if (!surfaceFrames.captureHeld) deps.surfaceGrid.release();
    // A backdrop edit is a compositing-only invalidation once any Surface
    // image exists. Repaint that cached trace before the tier scheduler:
    // renderNeeded remains reserved for camera/DE/material changes, so this
    // cannot arm a preview or throw away a settled frame.
    if (!surfaceFrames.captureHeld && scene.surface.surfaceCompositeNeeded) {
      scene.surface.presentSurfaceComposite();
    }
    if (deps.surfaceSession.canDraw) {
      surfaceFrames.tick(now, force);
    } else {
      scene.updateFog();
      if (scene.needsRender || deps.recorder.recording || force) scene.render();
    }
    if (!force) adaptiveResolution.frame(now, false);
  }

  function paintFlame(now: number, force: boolean): void {
    // Keep drawing the frozen explorer view (already-applied camera, no
    // further orbit input while the flame render is active) until the
    // worker's first image lands, then switch over — avoids a flash of the
    // flame canvas's stale contents during the worker startup gap.
    // A continuous-motion block restarts the accumulation every frame;
    // keep showing the last flame image rather than flashing the
    // explorer between a restart and its first chunk.
    if (deps.flameSession.hasFirstFrame || deps.flameMotion.active) {
      if (scene.needsRender || deps.recorder.recording || force)
        scene.renderFlame();
    } else {
      if (scene.needsRender || deps.recorder.recording || force) scene.render();
    }
    if (!force) adaptiveResolution.frame(now, false);
  }

  function paintPoints(now: number, force: boolean): void {
    deps.drift.pointsShown();
    deps.timelinePlayback.pointsShown();
    // One for both kinds of automatic motion (4D tumble / 3D auto-orbit —
    // mutually exclusive by points.fourD).
    const dt = motionGap.next(now);
    // Turntable: a slow rightward-drag-signed theta advance, before
    // applyCamera so it lands on this frame. Pure camera motion — no RNG,
    // no regenerate and no per-frame save. A CameraPose snapshot is still
    // captured whenever the current document is explicitly saved/shared
    // (or another edit persists it). Paused while the user's hand is on the
    // canvas (same theta a drag writes); composes
    // freely with the auto-fit tween (radius/target) — but NOT with a
    // timeline leg's pose glide, the one camera motion that owns theta
    // itself, so it pauses for that too.
    if (!points.fourD && mayOrbit()) circleCamera(dt);
    scene.applyCamera(orbit);
    scene.updateFog();
    if (points.fourD) {
      // Advance the pose and push the rotor every 4D frame, paused or not —
      // 16 floats/frame is nothing and it keeps one code path.
      // motionGap (above) still advances while paused, so resuming
      // doesn't replay the gap as a jump. The point color re-derives
      // in-shader from the new rotation, so nothing else needs updating per
      // frame.
      deps.advanceFourDPose(dt);
      scene.setRot4(deps.fourDView.matrix());
      if (deps.state().renderStyle === "glow" && points.projected) {
        // The 4D composer blooms the dedicated additive projection material,
        // so feed it the same density-adaptive exposure as flat Glow. Its
        // outlier-trimmed frameRadius is rotation-invariant under the view
        // rotor and is the 4D twin of the flat frameBounds radius below.
        exposeGlow(points.projected.count, points.projected.frameRadius);
      }
    } else if (deps.state().renderStyle === "glow" && points.flat) {
      // Density-adaptive glow brightness: dim dense clouds, brighten sparse
      // ones. deps.state().glowBrightness then layers the user's manual override on
      // top — auto-exposure only sees the *average* screen density, so local
      // density swings still need a hand-tuned correction. The density
      // estimate reads the outlier-trimmed frameBounds, not the raw min/max
      // bounds: it wants the box where the mass actually is, and on an
      // outlier-heavy system the raw box's flung stragglers inflate the
      // projected area, under-estimating density and blowing the glow out
      // toward white.
      const b = points.flat.frameBounds;
      const dx = b.maxX - b.minX;
      const dy = b.maxY - b.minY;
      const dz = b.maxZ - b.minZ;
      const boundsRadius = Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.5;
      exposeGlow(points.flat.count, boundsRadius);
    }
    deps.showcase.tick();
    // Render on demand: every visual change above marked the scene
    // dirty through its setter (per-frame setters compare first), so a frame
    // where nothing moved skips the GPU entirely — the compositor keeps
    // showing the last painted frame. Recording forces painting: the canvas
    // capture stream emits frames only on paint.
    const rendered = scene.needsRender || deps.recorder.recording || force;
    if (rendered) scene.render();
    if (!force) adaptiveResolution.frame(now, rendered);
  }

  return { run, logic, render };
}
