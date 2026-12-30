/**
 * The panel's handlers: what each control, editor, button and section does,
 * built and bound to the panel in one place. Wiring only; each part decides for
 * itself, in its own module.
 */
import type { createLiveView } from "./live-view";
import type { createLiveCamera } from "./live-camera";
import type { createPointsGeneration } from "./points-generation";
import type { createPointsCloud } from "./points-cloud";
import type { createSceneBackdrop } from "./scene-backdrop";
import type { createSceneAssets } from "./scene-assets";
import { createXaosEditor } from "./xaos-editor";
import type { SurfaceFrames } from "./surface-frames";
import type { Guides } from "./guides";
import type { LightGuides } from "./light-guides";
import type { PendingLoadHints } from "./load-hints";
import type { SurfaceSession } from "./surface-session";
import type { RendererLayout } from "./renderer-switch";
import type { WebgpuAccess } from "../browser/webgpu-access";
import { createDescribeSession } from "./describe-session";
import type { createRendererEligibility } from "./renderer-eligibility";
import type { createBalloonInflate } from "./balloon-inflate";
import type { composeShows } from "./compose-shows";
import { createExportHandlers } from "./export-handlers";
import { createSubjectEdits } from "./subject-edits";
import { createViewHandlers } from "./view-handlers";
import { createScalarEdit } from "./scalar-edit";
import { createSurfaceLightingHandlers } from "./surface-lighting-handlers";
import { shortenUrl } from "./shorten-url";
import { createScheduleEditor } from "./schedule-editor";
import type { EvolutionLab } from "./evolution-lab";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import { pinCustomMeshAssets } from "../shape/mesh-registry";
import { hydrateCustomMeshIds } from "./custom-mesh-hydrator";
import type { createExportProgress } from "../browser/export-progress";
import type { OpenedLink } from "./opened-link";
import type { createCanvasRecorder } from "./recorder";
import { downloadBlob } from "./download";
import type { ClipMaker } from "./offline-export";
import type { AppState } from "./state-model";
import { updateViewerPrefs } from "./viewer-prefs";
import type { SceneCollection } from "./collection";
import type { createBuildShowcase } from "./build-showcase";
import type { composeRenderers } from "./compose-renderers";
import type { composeEditing } from "./compose-editing";
import { createControlEffects } from "./control-effects";
import type { createDocumentEdits } from "./document-edits";
import type { createLiveDocument } from "./live-document";
import { copyToClipboard } from "../browser/browser-queries";
import { createColorEditor } from "./color-editor";
import { compositionSources } from "./composition-source";
import type { PointsAxisProjection } from "../points/points-view-layout";

export interface PanelDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  ui: Ui;
  scene: FractalScene;
  webgpu: WebgpuAccess;
  layout: RendererLayout;
  points: ReturnType<typeof createPointsCloud>;
  generation: ReturnType<typeof createPointsGeneration>;
  renderers: ReturnType<typeof composeRenderers>;
  shows: ReturnType<typeof composeShows>;
  editing: ReturnType<typeof composeEditing>;
  documentEdits: ReturnType<typeof createDocumentEdits>;
  liveDocument: ReturnType<typeof createLiveDocument>;
  camera: ReturnType<typeof createLiveCamera>;
  backdrop: ReturnType<typeof createSceneBackdrop>;
  liveView: ReturnType<typeof createLiveView>;
  eligibility: ReturnType<typeof createRendererEligibility>;
  surfaceSession: SurfaceSession;
  surfaceFrames: SurfaceFrames;
  surfaceActive: () => boolean;
  syncSurfaceSettleSamples: () => void;
  guides: Guides;
  lightGuides: LightGuides;
  loadHints: PendingLoadHints;
  openedLink: OpenedLink;
  evolutionLab: EvolutionLab;
  collection: SceneCollection;
  assetStore: ReturnType<typeof createSceneAssets>["assetStore"];
  showcase: ReturnType<typeof createBuildShowcase>;
  balloonInflate: ReturnType<typeof createBalloonInflate>;
  recorder: ReturnType<typeof createCanvasRecorder>;
  clips: ClipMaker;
  exportProgress: ReturnType<typeof createExportProgress>;
  refreshUi: () => void;
  setAxisProjection: (projection: PointsAxisProjection) => void;
}

export function composePanel(deps: PanelDeps) {
  const {
    state,
    ui,
    scene,
    webgpu,
    layout,
    points,
    generation,
    camera,
    liveView,
    surfaceSession,
    surfaceFrames,
    surfaceActive,
    syncSurfaceSettleSamples,
    guides,
    lightGuides,
    loadHints,
    openedLink,
    evolutionLab,
    collection,
    assetStore,
    showcase,
    balloonInflate,
    recorder,
    clips,
    exportProgress,
    refreshUi,
    setAxisProjection,
  } = deps;
  const {
    flame,
    solid,
    syncSolidTiling,
    glass,
    glassSession,
    still,
    switchRenderMode,
    surfaceFocus,
  } = deps.renderers;
  const {
    drift,
    motionClip,
    clipNotes,
    legForecasts,
    timelineEditor,
    stopShows,
  } = deps.shows;
  const {
    documentEditor,
    maps,
    loadSceneSnapshot,
    editSession,
    navigation,
    linkToScreen,
    libraryHandlers,
  } = deps.editing;
  const { applyEdit, pinCurrentCustomMeshes } = deps.documentEdits;
  const { currentDocument } = deps.liveDocument;
  const { applyBackgroundNow, trackAutoBackground } = deps.backdrop;
  const { markLandedPointCloudStale, recolor, applyFourDColor } = points;
  const { regenerate } = generation;
  const { refreshSurface: refreshSurfaceEligibility } = deps.eligibility;

  // What the panel's simple controls do to whatever is drawing.
  const controlEffects = createControlEffects({
    state,
    scene,
    flame,
    solid,
    schedulePoints: (fit) => generation.schedule(fit),
    pointsMatchAuthored: () => points.matchesAuthored,
    markStale: markLandedPointCloudStale,
    setPointBalloonEcho: (enabled) => scene.setBalloonEchoEnabled(enabled),
    refreshSurfaceEligibility,
    recolor,
    applyFourDColor,
    syncSolidTiling,
    refreshClipNotes: () => clipNotes.refresh(),
    surfaceScene: scene.surface,
    surfaceFrames,
    surfaceSession,
    surfaceActive,
    syncSurfaceSettleSamples,
    refreshUi,
    applyBackground: applyBackgroundNow,
    trackAutoBackground,
    cancelBalloonSweep: () => balloonInflate.cancel(),
  });
  scene.onFlameImageLost = () => {
    // Glass lost its WebGPU device too and has to trace the picture again.
    if (glass.flight) glassSession.enter();
    else flame.restorePicture();
  };

  const composition = {
    ...compositionSources(() => collection.all()),
    ...documentEditor,
  };
  const xaos = createXaosEditor({
    ...composition,
    pin: pinCustomMeshAssets,
    hydrate: (ids) => hydrateCustomMeshIds(ids, assetStore()),
    points: () => switchRenderMode("points"),
    applyEdit,
  });
  const schedule = createScheduleEditor({
    ...composition,
    trackAutoBackground,
    refreshUi,
  });

  const describe = createDescribeSession({
    state,
    meshScene: () => sceneHasCustomMeshes(currentDocument()),
    linkToScreen,
    shorten: shortenUrl,
    copy: copyToClipboard,
    ui,
  });

  const lightingHandlers = createSurfaceLightingHandlers({
    state,
    replace: deps.replace,
    scene,
    ui,
    surfaceActive,
    surfaceSession,
    surfaceFrames,
    webgpuAvailable: () => webgpu.available,
    lightGuides,
    loadHints,
    loadSceneSnapshot,
    updateViewerPrefs,
    stopShows: () => stopShows({ notify: true }),
    beginEdit: () => editSession.beginEdit("tweak"),
    flush: () => editSession.flush(),
  });
  const subjectEdits = createSubjectEdits({
    state,
    replace: deps.replace,
    applyEdit,
    ui,
    stopShows: () => stopShows({ notify: true }),
    beginEdit: () => editSession.beginEdit(),
    pinCustomMeshes: pinCurrentCustomMeshes,
    scene,
    restartSurface: () => controlEffects.restartSurfaceRender(),
  });
  const exportHandlers = createExportHandlers({
    document: currentDocument,
    aspect: () => scene.camera.aspect,
    ui,
    download: downloadBlob,
    now: () => Date.now(),
    still,
    recorder,
    motionClip,
    clipNotes,
    clips,
    exportProgress,
  });
  const viewHandlers = createViewHandlers({
    state,
    replace: deps.replace,
    ui,
    openingPanel: () => showcase.openingPanel(),
    loadHints,
    openedLink,
    flush: () => editSession.flush(),
    switchRenderMode,
    layout,
    pendingMode: () => surfaceSession.pendingMode,
    setAxisProjection,
  });
  ui.bind({
    ...maps.handlers,
    ...navigation.handlers,
    ...schedule,
    ...subjectEdits,
    ...xaos.handlers,
    ...evolutionLab.handlers,
    onDriftToggle: () => drift.toggle(),
    // Every simple scalar control (slider/select/checkbox bound to one state
    // field) shares the one pipeline below, driven by
    // control-spec.ts's SCALAR_CONTROLS table. Its `view` guard replaces the
    // old per-handler points.fourD checks — belt-and-braces for controls whose row
    // is hidden in the other view (color mode/contrast, depth style, the 4D
    // color/fade — symmetry left the guarded set once 4D gained its own
    // kaleidoscope, live in both views), so a stray event can't mutate a
    // concern that isn't even on screen. Everything that edits the system,
    // loads a preset/ Surprise-Me system, or selects a transform stays a
    // bespoke handler and is UNGUARDED: the single editor and transform list
    // are live for a non-flat system exactly like a flat one.
    onScalarControl: createScalarEdit({
      state,
      replace: deps.replace,
      viewIs4D: () => points.fourD,
      surfaceActive,
      effects: controlEffects,
      ui,
      stopShows: () => stopShows({ notify: true }),
      beginEdit: () => editSession.beginEdit(),
      lightGuides,
      guides,
      scene,
    }),
    ...createColorEditor({
      ...documentEditor,
      effects: controlEffects,
      surfaceActive,
      stopShows: () => stopShows({ notify: true }),
      beginEdit: () => editSession.beginEdit(),
    }),
    onRegenerate: () => regenerate(),
    onWatchBuild: showcase.watch,
    onBalloonInflate: () => balloonInflate.start(),
    ...exportHandlers,
    ...libraryHandlers,
    ...timelineEditor.handlers,

    ...describe.handlers,

    ...viewHandlers,
    ...liveView.handlers,
    ...camera.handlers,
    onPresetSectionToggle: () => legForecasts.menuToggled(),
    ...lightingHandlers,
    ...surfaceFocus.handlers,
  });

  return { controlEffects };
}
