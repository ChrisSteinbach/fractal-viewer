/**
 * The shows and what they are filmed with: the drift, the timeline's playback,
 * its continuous-motion blocks and clips, the motion clip, the leg forecasts,
 * the thumbnails and the timeline editor, built in the order they depend on
 * one another. Wiring only; each part decides for itself, in its own module.
 */
import type { createLiveView } from "./live-view";
import type { createSceneRestore } from "./scene-restore";
import type { createPointsGeneration } from "./points-generation";
import type { createPointsCloud } from "./points-cloud";
import type { createFlameSession } from "./flame-session";
import type { createSolidSession } from "./solid-session";
import type { createGlassSession } from "./glass-session";
import { createWorkerHost } from "./worker-host";
import { BlockViews } from "./block-views";
import { DriftPlayback } from "./drift-playback";
import { FlameMotionBlock } from "./flame-motion-block";
import type { RenderProgress } from "./render-progress";
import { TimelinePlayback } from "./timeline-playback";
import type { FourDTween, FourDView } from "../view/four-d-view";
import type { SurfaceFrames } from "./surface-frames";
import { SurfaceLegFrames } from "./surface-leg-verdict";
import { SurfaceLegVerdictClient } from "./surface-leg-verdict-client";
import {
  judgeSurfaceLegVerdict,
  type SurfaceLegVerdictRequest,
  type SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";
import { LegForecasts } from "./leg-forecasts";
import type { PendingLoadHints } from "./load-hints";
import type { SurfaceGridRequests } from "./surface-grid-requests";
import { SurfaceMotionBlock } from "./surface-motion-block";
import type { SurfaceSession } from "./surface-session";
import type { WebgpuAccess } from "../browser/webgpu-access";
import type { createFrameLoop } from "./frame-loop";
import type { OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import { type RealLightRefusal } from "./surface-lighting-controls";
import type { Ui } from "./ui";
import { sceneCustomMeshIds, sceneHasCustomMeshes } from "./scene-mesh-assets";
import { setPinnedCustomMeshAssets } from "../shape/mesh-registry";
import { sampledSolidStatusText } from "./solid-render-status";
import type { OpenedLink } from "./opened-link";
import type { createCanvasRecorder } from "./recorder";
import { ClipNotes } from "./clip-notes";
import type { ClipMaker } from "./offline-export";
import { MotionClip } from "./motion-export";
import { fixedClipRate } from "./clip-rate";
import { TimelineClip } from "./timeline-clip";
import { offlineExportSupported } from "./video-encode";
import { setPanelOpen } from "./state-view";
import type { AppState, RenderMode } from "./state-model";
import { decodeScene, encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import type { SceneCollection, SavedSceneMode } from "./collection";
import type { CameraTween } from "../view/camera-tween";
import { TimelineStore } from "./timeline";
import { createTimelineEditor } from "./timeline-editor";
import { TimelinePlayer } from "./timeline-player";
import { createThumbnails } from "./thumbnail-patch";

type LiveView = ReturnType<typeof createLiveView>;
type Restore = ReturnType<typeof createSceneRestore>;

export interface ShowsDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  reducedMotion: () => boolean;
  nowMs: () => number;
  scene: FractalScene;
  ui: Ui;
  orbit: OrbitCamera;
  webgpu: WebgpuAccess;
  computeForced: boolean;
  points: ReturnType<typeof createPointsCloud>;
  collection: SceneCollection;
  renderProgress: RenderProgress;
  recorder: ReturnType<typeof createCanvasRecorder>;
  clips: ClipMaker;
  loadHints: PendingLoadHints;
  openedLink: OpenedLink;
  generation: ReturnType<typeof createPointsGeneration>;
  fourDView: FourDView;
  fourDTween: FourDTween;
  cameraTween: CameraTween;
  surfaceSession: SurfaceSession;
  surfaceFrames: SurfaceFrames;
  surfaceGrid: SurfaceGridRequests;
  surfaceActive: () => boolean;
  roundedGlassActive: () => boolean;
  syncSurfaceSettleSamples: () => void;
  syncContinuousZoomUi: () => void;
  syncFourDSliceUi: LiveView["syncFourDSliceUi"];
  circleCamera: LiveView["circleCamera"];
  pushSurface4View: LiveView["pushSurface4View"];
  placeSurfaceSlice: LiveView["placeSurfaceSlice"];
  advanceFourDPose: LiveView["advanceFourDPose"];
  fourDWorkerView: LiveView["fourDWorkerView"];
  commitFourDWorkerView: LiveView["commitFourDWorkerView"];
  startBackgroundMorph: (ms: number) => void;
  followFlameBackdropFrame: () => Promise<void>;
  realLightRefusal: () => RealLightRefusal | null;
  dropStaleSelection: () => void;
  refreshUi: () => void;
  currentDocument: () => SceneSnapshot;

  // Built after the shows are.
  flame: () => ReturnType<typeof createFlameSession>;
  solid: () => ReturnType<typeof createSolidSession>;
  glassSession: () => ReturnType<typeof createGlassSession>["glassSession"];
  settleGlass: (now: number) => Promise<unknown>;
  switchRenderMode: (mode: RenderMode) => void;
  roll: (morphMs: number) => void;
  beginEdit: (kind: "replace") => void;
  applyDecodedSnapshot: Restore["applyDecodedSnapshot"];
  loadEncodedScene: Restore["loadEncodedScene"];
  preflightEncodedScenes: (
    encoded: readonly string[],
  ) => Promise<(() => void) | null>;
  gestureActive: () => boolean;
  frames: () => ReturnType<typeof createFrameLoop>;
}

export function composeShows(deps: ShowsDeps) {
  const {
    state,
    nowMs,
    scene,
    ui,
    orbit,
    webgpu,
    points,
    collection,
    renderProgress,
    recorder,
    clips,
    loadHints,
    openedLink,
    generation,
    fourDView,
    fourDTween,
    cameraTween,
    surfaceSession,
    surfaceFrames,
    surfaceGrid,
    surfaceActive,
    roundedGlassActive,
    syncSurfaceSettleSamples,
    syncContinuousZoomUi,
    syncFourDSliceUi,
    circleCamera,
    pushSurface4View,
    placeSurfaceSlice,
    advanceFourDPose,
    fourDWorkerView,
    commitFourDWorkerView,
    startBackgroundMorph,
    followFlameBackdropFrame,
    realLightRefusal,
    dropStaleSelection,
    refreshUi,
    currentDocument,
  } = deps;

  const drift = new DriftPlayback({
    reducedMotion: deps.reducedMotion,
    collection,
    holdMeshes: deps.preflightEncodedScenes,
    rendering: () => {
      const mode = state().renderMode;
      return mode !== "points" && !renderProgress.finished(mode);
    },
    roll: deps.roll,
    load: (scene, ms, mode) => {
      deps.beginEdit("replace");
      deps.applyDecodedSnapshot({
        snap: scene,
        refit: true,
        arrival: "morph",
        morphMs: ms,
      });
      // After the load, which clears the one before's.
      if (mode) loadHints.armMode(mode);
    },
    onStart: (source) => {
      timelinePlayback.stop({ notify: true });
      if (source === "random") deps.switchRenderMode("points");
      else ui.closeGallery();
      ui.setDriftActive(true);
      closePanelForShow();
    },
    onStopped: (notify) => {
      ui.setDriftActive(false);
      if (notify) ui.flashToast("Drift stopped");
    },
  });

  /** A show has the stage: the panel makes room, and the picture glides back
   * to the middle. */
  function closePanelForShow(): void {
    deps.replace(setPanelOpen(state(), false));
    ui.updateLabels(state());
  }

  /** The renderer `mode` has drawn `done` of `budget`. */
  function noteRenderProgress(
    mode: SavedSceneMode,
    done: number,
    budget: number,
  ): void {
    renderProgress.report(mode, done, budget);
    if (done >= budget) {
      drift.pictureFinished();
      // One that has just been left can still have its last word on the way.
      if (state().renderMode === mode) timelinePlayback.pictureFinished(mode);
    }
    renderProgress.changed();
  }

  /** The renderer has gone, or cannot be, and a show or an export may wait for
   * its picture: they go on without it. */
  function goOnWithoutPicture(): void {
    timelinePlayer.resume();
    drift.pictureFinished();
    renderProgress.changed();
  }

  // ── The timeline ─────────────────────────────────────────────────────
  const timeline = new TimelineStore();
  const timelinePlayer = new TimelinePlayer(nowMs);

  // Continuous motion: a run of keyframes that morph in their renderer.
  const blockViews = new BlockViews({
    orbit,
    fourDView,
    scene,
    cameraTween,
    fourDTween,
    onZoom: syncContinuousZoomUi,
    onFourDArrived: syncFourDSliceUi,
  });

  /** A leg inside a block begins: the document is the arrival's at once. */
  function adoptBlockArrival(next: AppState, ms: number): void {
    deps.beginEdit("replace");
    deps.replace(next);
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state())));
    dropStaleSelection();
    startBackgroundMorph(ms);
  }

  const flameMotion = new FlameMotionBlock({
    doc: () => state(),
    now: nowMs,
    session: {
      seed: () => deps.flame().seed,
      is4D: () => deps.flame().nonFlat,
      post: (command) => deps.flame().flameSession.post(command),
      view4: fourDWorkerView,
    },
    cloudIs4D: () => points.fourD,
    scene,
    views: blockViews,
    everyFrame: () => timelineClip.drives,
    adopt: adoptBlockArrival,
    refreshUi,
    onEnd: () => timelinePlayback.endMotion(),
  });
  const surfaceMotion: SurfaceMotionBlock = new SurfaceMotionBlock({
    doc: () => state(),
    now: nowMs,
    webgpu,
    session: surfaceSession,
    compute: surfaceFrames.compute,
    grid: surfaceGrid,
    scene,
    player: timelinePlayer,
    everyFrame: () => timelineClip.drives,
    adopt: adoptBlockArrival,
    refreshUi,
    views: blockViews,
    pushSlice: pushSurface4View,
    enter: (keepCamera) => {
      syncSurfaceSettleSamples();
      surfaceSession.enter({ keepCamera });
    },
    onEnd: () => timelinePlayback.endMotion(),
    onRestart: (index) => timelinePlayback.restartMotion(index),
  });

  const timelinePlayback: TimelinePlayback = new TimelinePlayback({
    timeline,
    player: timelinePlayer,
    now: nowMs,
    reducedMotion: deps.reducedMotion,
    doc: () => state(),
    exporting: () => timelineClip.busy,
    holdMeshes: deps.preflightEncodedScenes,
    load: (scene, { fit, ms, seed }) => {
      deps.beginEdit("replace");
      deps.applyDecodedSnapshot({
        snap: scene,
        refit: fit,
        arrival: "morph",
        morphMs: ms,
        morphSeed: seed,
      });
    },
    hints: loadHints,
    surfaceOpening: () => surfaceSession.opening,
    cameraTween,
    fourDTween,
    flame: flameMotion,
    surface: surfaceMotion,
    veil: { holdStill: holdVeilStill, show: (veil) => scene.veil.set(veil) },
    onStart: () => {
      drift.stop({ notify: true });
      ui.setTimelineActive(true);
      closePanelForShow();
    },
    onFinished: () => {
      ui.setTimelineActive(false);
      timelineClip.showFinished();
    },
    onStopped: (notify) => {
      ui.setTimelineActive(false);
      if (notify) ui.flashToast("Timeline stopped");
      timelineClip.showStopped();
    },
  });

  const timelineClip: TimelineClip = new TimelineClip({
    clips,
    playback: timelinePlayback,
    player: timelinePlayer,
    timeline,
    recorder,
    renderProgress,
    flame: flameMotion,
    ui,
    canEncode: offlineExportSupported,
    mode: () => state().renderMode,
    surfaceOpening: () => surfaceSession.opening,
    move: (now) => deps.frames().logic(now),
    cloudLanded: () => generation.settle(),
    applyCamera: () => scene.applyCamera(orbit),
    settle: async (now) => {
      await followFlameBackdropFrame();
      // The grid comes from a worker in real time. With it a frame does not
      // depend on how fast this computer is.
      if (surfaceActive()) await surfaceGrid.settle();
      if (roundedGlassActive()) await deps.settleGlass(now);
    },
    draw: async (now) => {
      // Before Surface's compute frame, which reads what was applied last: the
      // camera that this frame moved, and the turn of a 4D leg. (The frame's
      // render turns it as well, by the same clock, to the same place.)
      scene.applyCamera(orbit);
      if (surfaceActive() && surfaceSession.facts.is4D && fourDTween.active) {
        advanceFourDPose(0);
        pushSurface4View();
      }
      if (surfaceActive() && surfaceFrames.compute.renderer)
        await surfaceFrames.compute.drawClipFrame();
      // The last thing: the canvas holds its picture for this task only.
      deps.frames().render(now, true);
    },
    solidStatus: () => sampledSolidStatusText(deps.solid().status),
  });

  const motionClip: MotionClip = new MotionClip({
    clips,
    renderProgress,
    ui,
    canEncode: offlineExportSupported,
    fixedRate: fixedClipRate(
      new URLSearchParams(window.location.search).get("motionfps"),
    ),
    mode: () => state().renderMode,
    fourD: renderIs4D,
    scale: () => state().exportScale,
    timelineBusy: () => timelineClip.busy || timelinePlayer.active,
    takeView: () => {
      stopShows({ notify: true });
      openedLink.letGo();
    },
    holdSurface: (held) => {
      surfaceFrames.captureHeld = held;
      // The view has moved without a picture on screen of where it is now.
      if (!held) scene.invalidate();
    },
    grabbed: deps.gestureActive,
    circle: circleCamera,
    tumble: (seconds) => fourDView.step(seconds),
    applyCamera: () => scene.applyCamera(orbit),
    view: (kind) =>
      kind === "tumble" ? fourDWorkerView() : scene.flameProjectionMatrix(),
    sendView: (kind) => {
      if (kind === "tumble") commitFourDWorkerView();
      else
        deps.flame().flameSession.post({
          type: "setProjection",
          projection: scene.flameProjectionMatrix(),
        });
    },
    placeSlice: () => placeSurfaceSlice(),
    settle: followFlameBackdropFrame,
    surfaceDrawn: () => surfaceSession.canDraw,
    drawSurface: () => surfaceFrames.drawClipFrame(),
    paint: (now) => deps.frames().render(now, true),
  });

  const clipNotes = new ClipNotes({
    canvas: scene.canvas,
    timeline,
    timelineClip,
    motionClip,
    motion: () => (renderIs4D() ? "tumble" : "orbit"),
    scale: () => state().exportScale,
    realLight: () => {
      const refusal = realLightRefusal();
      return refusal !== "webgpu" && refusal !== "failed";
    },
    show: (motion, timelineNote) => ui.setClipNotes(motion, timelineNote),
  });

  /** Draw the picture on screen once more and keep it, for a leg to fade out.
   * False if there is none yet. */
  function holdVeilStill(): boolean {
    let drawn = false;
    if (surfaceActive()) {
      drawn = scene.surface.presentSurfaceComposite();
    } else if (
      state().renderMode === "flame" &&
      deps.flame().flameSession.hasFirstFrame
    ) {
      scene.renderFlame();
      drawn = true;
    }
    return drawn && scene.veil.captureStill();
  }

  /** The user does something that a show would undo with its next leg. */
  function stopShows(opts?: { notify?: boolean }): void {
    drift.stop(opts);
    timelinePlayback.stop(opts);
  }

  /** Whether what the renderer on screen draws is 4D. */
  function renderIs4D(): boolean {
    if (surfaceActive()) return surfaceSession.facts.is4D;
    if (state().renderMode === "solid") return deps.solid().nonFlat;
    return deps.flame().nonFlat;
  }

  /** For legs that are judged on this page. */
  const inlineLegFrames = new SurfaceLegFrames(32);
  const legForecasts = new LegForecasts({
    verdicts: new SurfaceLegVerdictClient({
      createWorker: (onResult, onError) => {
        if (typeof Worker === "undefined") return null;
        const worker = new Worker(
          new URL("./surface-leg-verdict-worker.ts", import.meta.url),
          { type: "module" },
        );
        return createWorkerHost<
          SurfaceLegVerdictRequest,
          SurfaceLegVerdictResult
        >(worker, onResult, onError, onError);
      },
      judgeInline: (request) =>
        judgeSurfaceLegVerdict(request, inlineLegFrames),
      // An imported mesh's assets live in this page's registry only.
      needsPage: (encoded) => {
        const snap = decodeScene(encoded);
        return snap !== null && sceneHasCustomMeshes(snap);
      },
      onError: (error) => {
        console.warn(
          "Surface leg verdict worker failed; judging legs on the page.",
          error,
        );
      },
    }),
    steps: () => timeline.all(),
    doc: () => state(),
    encoded: () => encodeScene(currentDocument()),
    webgpu,
    computeForced: deps.computeForced,
    busy: () => timelinePlayer.active || timelineClip.busy,
    panel: ui,
  });

  const thumbnails = createThumbnails({
    mode: () => state().renderMode,
    hasFirstFrame: (mode) =>
      (mode === "flame"
        ? deps.flame().flameSession
        : mode === "solid"
          ? deps.solid().solidSession
          : roundedGlassActive()
            ? deps.glassSession()
            : surfaceSession
      ).hasFirstFrame,
    surfaceActive,
    encoded: () => encodeScene(currentDocument()),
    capture: (mode) => scene.captureThumbnail(mode),
    collection,
    timeline,
    refreshGallery: () => ui.renderGallery(collection.all()),
    refreshTimeline: () => timelineEditor.refresh(),
  });
  const timelineEditor = createTimelineEditor({
    timeline,
    timelinePlayback,
    timelineClip,
    motionClip,
    ui,
    clipNotes,
    legForecasts,
    thumbnails,
    encoded: () => encodeScene(currentDocument()),
    mode: () => state().renderMode,
    solidStatus: () => deps.solid().status,
    stopShows,
    loadEncodedScene: deps.loadEncodedScene,
    armMode: (mode) => loadHints.armMode(mode),
  });

  return {
    drift,
    timeline,
    blockViews,
    flameMotion,
    surfaceMotion,
    timelinePlayback,
    timelineClip,
    motionClip,
    clipNotes,
    legForecasts,
    thumbnails,
    timelineEditor,
    noteRenderProgress,
    goOnWithoutPicture,
    stopShows,
  };
}
