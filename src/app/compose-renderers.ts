/**
 * The renderers that draw beside the point cloud and the ways between them:
 * the Flame, Solid and Glass sessions, still export, the renderer switch and
 * Surface focus, built in the order they depend on one another. Wiring only;
 * each part decides for itself, in its own module.
 */
import type { createSceneBackdrop } from "./scene-backdrop";
import { createFlameSession } from "./flame-session";
import { createSolidSession } from "./solid-session";
import { createGlassSession } from "./glass-session";
import { GlassCompute } from "../glass/glass-compute";
import type { RenderProgress } from "./render-progress";
import type { FourDTween, FourDView } from "../view/four-d-view";
import type { SurfaceFrames } from "./surface-frames";
import type { Guides } from "./guides";
import type { PendingLoadHints } from "./load-hints";
import type { SurfaceSession } from "./surface-session";
import type { createRendererModes, RendererLayout } from "./renderer-switch";
import { createRendererSwitch } from "./renderer-switch";
import { type Opener } from "./surface-door";
import type { WebgpuAccess } from "../browser/webgpu-access";
import type { createBalloonSnapshots } from "./flame-balloon-snapshot";
import type { composeShows } from "./compose-shows";
import { createSurfaceFocusControl } from "./surface-focus-control";
import type { OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import type { createExportProgress } from "../browser/export-progress";
import { createStillExport, nextPaint } from "./still-export";
import { createExportWait } from "./export-wait";
import type { EditSession } from "./edit-session";
import type { OpenedLink } from "./opened-link";
import type { createCanvasRecorder } from "./recorder";
import { downloadBlob } from "./download";
import type { PanelInset } from "./panel-inset";
import type { AdaptiveResolution } from "./resolution-governor";
import { RENDERER_NAMES } from "./state-model";
import type { AppState, RenderMode } from "./state-model";
import type { CameraTween } from "../view/camera-tween";
import type { createBuildShowcase } from "./build-showcase";
import { showRenderError } from "./page-notices";
import { flamePerfEnabled } from "../browser/browser-queries";

import type { FlameSessionDeps } from "./flame-session";
import type { SolidSessionDeps } from "./solid-session";

type Shows = ReturnType<typeof composeShows>;

export interface RendererDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  refreshUi: () => void;
  guides: Guides;
  thumbnails: Shows["thumbnails"];
  renderProgress: RenderProgress;
  noteRenderProgress: Shows["noteRenderProgress"];
  /** What a render worker is handed of the document and the view. */
  workerSnapshot: Pick<
    FlameSessionDeps,
    "currentDocument" | "customMeshWires" | "fourDRenderSnapshot"
  >;
  nextRenderSeed: () => number;
  ui: Ui;
  scene: FractalScene;
  flameMotion: Shows["flameMotion"];
  balloonSnapshots: ReturnType<typeof createBalloonSnapshots>;
  rendererModes: ReturnType<typeof createRendererModes>;
  fourDWorkerView: SolidSessionDeps["fourDWorkerView"];
  timelineClip: Shows["timelineClip"];
  webgpu: WebgpuAccess;
  surfaceSession: SurfaceSession;
  surfaceFrames: SurfaceFrames;
  exportProgress: ReturnType<typeof createExportProgress>;
  recorder: ReturnType<typeof createCanvasRecorder>;
  motionClip: Shows["motionClip"];
  roundedGlassActive: () => boolean;
  surfaceActive: () => boolean;
  settleFlameBackdropView: () => Promise<void>;
  openedLink: OpenedLink;
  loadHints: PendingLoadHints;
  fourDView: FourDView;
  orbit: OrbitCamera;
  blockViews: Shows["blockViews"];
  cameraTween: CameraTween;
  adaptiveResolution: AdaptiveResolution;
  fourDTween: FourDTween;
  panelInset: PanelInset;
  advanceFourDPose: (dt: number) => void;
  goOnWithoutPicture: () => void;
  trackAutoBackground: () => void;
  backdrop: ReturnType<typeof createSceneBackdrop>;
  showcase: ReturnType<typeof createBuildShowcase>;
  drift: Shows["drift"];
  timelinePlayback: Shows["timelinePlayback"];
  snapMorph: () => void;
  layout: RendererLayout;
  stopShows: Shows["stopShows"];
  // Built after these are, so asked for.
  clearPendingTransformEdits: () => void;
  editSession: () => Pick<EditSession, "beginEdit" | "flush">;
}

export function composeRenderers(deps: RendererDeps) {
  const {
    state,
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
    workerSnapshot,
    nextRenderSeed,
    ui,
    scene,
    flameMotion,
    balloonSnapshots,
    rendererModes,
    fourDWorkerView,
    timelineClip,
    webgpu,
    surfaceSession,
    surfaceFrames,
    exportProgress,
    recorder,
    motionClip,
    roundedGlassActive,
    surfaceActive,
    settleFlameBackdropView,
    openedLink,
    loadHints,
    fourDView,
    orbit,
    blockViews,
    cameraTween,
    adaptiveResolution,
    fourDTween,
    panelInset,
    advanceFourDPose,
    goOnWithoutPicture,
    trackAutoBackground,
    backdrop,
    showcase,
    drift,
    timelinePlayback,
    snapMorph,
    layout,
    stopShows,
  } = deps;

  const sessionHost = {
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
  };
  const sampledHost = {
    ...sessionHost,
    ...workerSnapshot,
    nextRenderSeed,
    showRenderError,
    coarsePointer: () => window.matchMedia("(pointer: coarse)").matches,
    deviceMemory: () =>
      (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  };

  const flame = createFlameSession({
    ui,
    scene,
    flameMotion,
    flameBalloonEchoSnapshot: balloonSnapshots.echo,
    flameBalloonPaletteSnapshot: balloonSnapshots.palette,
    flamePerfEnabled,
    ...sampledHost,
    get state() {
      return state();
    },
    mode: rendererModes.flame,
    isolated: () => window.crossOriginIsolated,
    createWorker: () =>
      new Worker(new URL("../flame/flame-worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const { flameSession } = flame;

  const solid = createSolidSession({
    ui,
    scene,
    fourDWorkerView,
    timelineClip,
    ...sampledHost,
    get state() {
      return state();
    },
    mode: rendererModes.solid,
    createWorker: () =>
      new Worker(new URL("../solid/voxel-worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const { solidSession, syncSolidTiling } = solid;
  /** Settled once a graphics card has answered, or has not. */
  const bootProbe = webgpu.askAtStart();

  const exportWait = createExportWait({
    flameComplete: () => renderProgress.finished("flame"),
    flameCoverage: () => renderProgress.share("flame"),
    hasFirstFrame: (mode) =>
      mode === "flame"
        ? flameSession.hasFirstFrame
        : mode === "solid"
          ? solidSession.hasFirstFrame
          : surfaceSession.canDraw,
    renderMode: () => state().renderMode,
    nextRenderSignal: () => renderProgress.next(),
    notifyRenderSignal: () => renderProgress.changed(),
  });

  const still = createStillExport({
    state,
    scene,
    ui,
    surfaceSession,
    surfaceFrames,
    renderProgress,
    exportProgress,
    exportWait,
    solidStatus: () => solid.status,
    recording: () => recorder.recording,
    giveWay: () => motionClip.giveWay(),
    roundedGlassActive,
    glassPngPlan: (scale) => glass.glassPngPlan(scale),
    surfaceActive,
    flameRenderDims: () => flame.dimensions,
    settleFlameBackdropView,
    downloadBlob,
    nextPaint,
  });
  /** Whether automatic motion leaves the view on screen alone: a renderer is
   * about to open with it, or a link brought it and nobody has moved it. */
  function viewWaits(): boolean {
    return (
      openedLink.holdsView || loadHints.viewWaits || surfaceSession.opening
    );
  }

  /** The renderer on screen, or the one on its way there. */
  function rendererShown(): RenderMode {
    return loadHints.mode ?? surfaceSession.pendingMode ?? state().renderMode;
  }

  const glass = createGlassSession({
    ui,
    scene,
    webgpu,
    fourDView,
    orbit,
    recorder,
    surfaceFrames,
    surfaceSession,
    blockViews,
    cameraTween,
    adaptiveResolution,
    fourDTween,
    panelInset,
    advanceFourDPose,
    goOnWithoutPicture,
    ...sessionHost,
    get state() {
      return state();
    },
    mode: rendererModes.glass,
    trackAutoBackground,
    get liveBackgroundSource() {
      return backdrop.source;
    },
    createDevice: () => GlassCompute.create(),
    innerWidth: () => window.innerWidth,
  });
  const {
    glassSession,
    refreshGlassEligibility,
    glassIsNonFlat,
    glassPlaceAt,
    tickGlass,
    settleGlass,
  } = glass;

  /** Say why a renderer does not open. Whoever opened a link pressed nothing,
   * so they are also told what asked. */
  function refuseRenderer(reason: string, opener: Opener | null = null): void {
    ui.flashReason(
      opener?.by === "link"
        ? `This link asks for ${RENDERER_NAMES[openedLink.asksFor]}. ${reason}`
        : reason,
    );
  }

  const switchRenderMode = createRendererSwitch({
    state,
    glassRefusal: refreshGlassEligibility,
    retryGlass: () => {
      if (webgpu.supported && !webgpu.card) void webgpu.askForGlass();
    },
    refuse: refuseRenderer,
    stopClip: () => motionClip.stop(),
    clearEdits: () => deps.clearPendingTransformEdits(),
    finishView: () => {
      showcase.cancel();
      drift.rendererOpens();
      timelinePlayback.rendererOpens();
      snapMorph();
      fourDTween.finish();
    },
    layout,
    flame: { restart: flame.restart, exit: () => flameSession.exit() },
    solid: solidSession,
    glass: glassSession,
    surface: surfaceSession,
  });

  const surfaceFocus = createSurfaceFocusControl({
    state,
    replace: deps.replace,
    scene,
    ui,
    surfaceFrames,
    surfaceActive,
    roundedGlassActive,
    glassFrame: () => glass.flight?.input?.picture.frame,
    glassPlaceAt: (across, up) => glassPlaceAt(across, up),
    viewportWidth: () => window.innerWidth,
    stopShows: () => stopShows({ notify: true }),
    beginEdit: () => deps.editSession().beginEdit("tweak"),
    flush: () => deps.editSession().flush(),
    refreshUi: () => refreshUi(),
  });

  return {
    flame,
    flameSession,
    solid,
    solidSession,
    syncSolidTiling,
    bootProbe,
    still,
    viewWaits,
    rendererShown,
    glass,
    glassSession,
    refreshGlassEligibility,
    glassIsNonFlat,
    tickGlass,
    settleGlass,
    refuseRenderer,
    switchRenderMode,
    surfaceFocus,
  };
}
