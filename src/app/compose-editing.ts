/**
 * Editing the document and moving between documents: transform edits, the map
 * editor, scene restore, undo and autosave, address navigation and the scene
 * library, built in the order they depend on one another. Wiring only; each
 * part decides for itself, in its own module.
 */
import type { createLiveView } from "./live-view";
import type { createLiveCamera } from "./live-camera";
import type { createPointsGeneration } from "./points-generation";
import type { createPointsCloud } from "./points-cloud";
import { createTransformEdits } from "./transform-edits";
import { createMapEditor } from "./map-editor";
import type { createSceneBackdrop } from "./scene-backdrop";
import type { createSceneAssets } from "./scene-assets";
import { createSceneLibrary } from "./scene-library";
import { createSceneRestore } from "./scene-restore";
import { createSceneNavigation } from "./scene-navigation";
import type { FourDTween } from "../view/four-d-view";
import type { Guides } from "./guides";
import type { PendingLoadHints } from "./load-hints";
import type { SurfaceSession } from "./surface-session";
import type { createRendererEligibility } from "./renderer-eligibility";
import type { createBalloonInflate } from "./balloon-inflate";
import type { composeShows } from "./compose-shows";
import type { EvolutionLab } from "./evolution-lab";
import { randomSystem } from "../remix/random-system";
import type { OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import { saveIsolationHandoff } from "./isolation-handoff";
import type { Ui } from "./ui";
import { pinCustomMeshAssets } from "../shape/mesh-registry";
import { hydrateSceneCustomMeshes } from "./custom-mesh-hydrator";
import { AddressView } from "./address-view";
import { EditSession, SAVE_DEBOUNCE_MS } from "./edit-session";
import type { OpenedLink } from "./opened-link";
import { downloadBlob } from "./download";
import type { AppState } from "./state-model";
import { encodeScene, saveScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { updateViewerPrefs } from "./viewer-prefs";
import type { SceneCollection } from "./collection";
import type { CameraTween } from "../view/camera-tween";
import type { composeRenderers } from "./compose-renderers";
import {
  acceptDroppedFiles,
  flushOnPageHide,
  followAddressChanges,
} from "./page-events";
import type { createDocumentEdits } from "./document-edits";
import type { createLiveDocument } from "./live-document";
import { copyToClipboard } from "../browser/browser-queries";
import type { ControlEffects } from "./control-spec-core";
import type { ViewerPrefs } from "./viewer-prefs";

export interface EditingDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  ui: Ui;
  scene: FractalScene;
  orbit: OrbitCamera;
  points: ReturnType<typeof createPointsCloud>;
  generation: ReturnType<typeof createPointsGeneration>;
  renderers: ReturnType<typeof composeRenderers>;
  shows: ReturnType<typeof composeShows>;
  documentEdits: ReturnType<typeof createDocumentEdits>;
  liveDocument: ReturnType<typeof createLiveDocument>;
  camera: ReturnType<typeof createLiveCamera>;
  backdrop: ReturnType<typeof createSceneBackdrop>;
  liveView: ReturnType<typeof createLiveView>;
  eligibility: ReturnType<typeof createRendererEligibility>;
  surfaceSession: SurfaceSession;
  surfaceActive: () => boolean;
  guides: Guides;
  loadHints: PendingLoadHints;
  openedLink: OpenedLink;
  evolutionLab: EvolutionLab;
  collection: SceneCollection;
  viewerPrefs: ViewerPrefs;
  assetStore: ReturnType<typeof createSceneAssets>["assetStore"];
  fourDTween: FourDTween;
  cameraTween: CameraTween;
  balloonInflate: ReturnType<typeof createBalloonInflate>;
  refreshUi: () => void;
  // Built after this is, so asked for.
  controlEffects: () => ControlEffects;
}

export function composeEditing(deps: EditingDeps) {
  const {
    state,
    ui,
    scene,
    orbit,
    points,
    generation,
    surfaceSession,
    surfaceActive,
    guides,
    loadHints,
    openedLink,
    evolutionLab,
    collection,
    viewerPrefs,
    assetStore,
    fourDTween,
    cameraTween,
    balloonInflate,
    refreshUi,
  } = deps;
  const { flame, solid, switchRenderMode, rendererShown } = deps.renderers;
  const {
    drift,
    timeline,
    timelinePlayback,
    timelineEditor,
    legForecasts,
    thumbnails,
    goOnWithoutPicture,
    stopShows,
  } = deps.shows;
  const {
    applyEdit,
    pushDocumentLook,
    dropStaleSelection,
    pinCurrentCustomMeshes,
  } = deps.documentEdits;
  const { viewPose, currentDocument } = deps.liveDocument;
  const { cameraPose, applyCameraPose } = deps.camera;
  const { applyBackgroundNow, startBackgroundMorph } = deps.backdrop;
  const { liveView } = deps;
  const { applyFourDPose } = liveView;
  const { markLandedPointCloudStale, recolor, applyFourDColor } = points;
  const { snapMorph, morphTween, regenerateReplaced, currentMorphSystem } =
    generation;
  const {
    refreshSurface: refreshSurfaceEligibility,
    current: currentSurfaceEligibility,
    surfaceWith: surfaceEligibilityWith,
  } = deps.eligibility;

  const edits = createTransformEdits({
    state,
    landed: () => points.support,
    viewIs4D: () => points.fourD,
    flame,
    solid,
    surfaceActive,
    reenterSurface: (keepCamera) => surfaceSession.enter({ keepCamera }),
    currentSurfaceEligibility,
    refreshSurfaceEligibility,
    regenerate() {
      markLandedPointCloudStale();
      generation.schedule();
    },
    recolor,
    applyFourDColor,
    stopShows: () => stopShows({ notify: true }),
    beginEdit: (kind) => editSession.beginEdit(kind),
    finishReplacement() {
      loadHints.clearAll();
      snapMorph();
    },
    pinCurrentCustomMeshes,
    refreshGuides: () => guides.refresh(),
    refreshUi,
    ui,
  });
  const { clearPendingTransformEdits, commitTransformEdit } = edits;
  const documentEditor = {
    state,
    replace: deps.replace,
    ui,
    ...edits,
  };
  const maps = createMapEditor({
    ...documentEditor,
    surfaceEligibilityWith,
    refreshGuides: () => guides.refresh(),
    refreshUi,
    setGuideGeometry: (index, geometry) =>
      scene.setGuideGeometry(index, geometry),
  });

  const {
    cancelSceneLoad,
    applyDecodedSnapshot,
    prepareHistoryRestore,
    restoreSnapshot,
    loadSceneSnapshot,
    loadEncodedScene,
  } = createSceneRestore({
    state,
    replace: deps.replace,
    ui,
    evolutionLab,
    loadHints,
    openedLink,
    clearPendingTransformEdits,
    stopShows,
    switchRenderMode,
    currentMorphSystem,
    dropStaleSelection,
    regenerateReplaced,
    startBackgroundMorph,
    regenerate: generation.restore,
    applyBackgroundNow,
    pushDocumentLook,
    surfaceActive,
    refreshUi,
    applyCameraPose,
    cancelGlide: () => fourDTween.cancel(),
    stopBalloon: () => balloonInflate.cancel(),
    finishMorph: () => morphTween.finish(),
    restartSurface: () => deps.controlEffects().restartSurfaceRender(),
    refreshGuides: () => guides.refresh(),
    flameSeed: () => flame.seed,
    solidSeed: () => solid.seed,
    pin: pinCustomMeshAssets,
    hydrate: (snap) => hydrateSceneCustomMeshes(snap, assetStore()),
    checkpoint: () => editSession.beginEdit("replace"),
  });
  // Session-only undo/redo plus the edit-burst / debounced-save policy layered
  // over it (see edit-session.ts). The injected deps are the app's real
  // capabilities: encode and persist the live scene document, apply a restored
  // snapshot (restoreSnapshot above — which must not checkpoint), read the live
  // view pose (captured out of band per history entry), reflect
  // undo/redo availability in the UI, and the debounced save-timer itself. Edit
  // handlers call editSession.beginEdit() BEFORE mutating the document; Ctrl+Z/
  // Ctrl+Shift+Z call undo()/redo(); the page-hide handlers below call flush().
  const editSession = new EditSession({
    snapshot: () => encodeScene(toSnapshot(state())),
    authority: () => evolutionLab.historyAuthority(),
    persist: () => {
      writeAddress();
      legForecasts.sceneSettled();
    },
    prepareRestore: prepareHistoryRestore,
    restore: restoreSnapshot,
    // The live view pose — orbit camera plus the 4D rotor/slice while
    // non-flat — captured out of band onto each history entry so undo/redo
    // across a replace restores the exact framing — never into the snapshot
    // string, which stays camera-less for the dedup.
    pose: viewPose,
    syncUi: (canUndo, canRedo) => ui.setUndoRedo(canUndo, canRedo),
    schedule: (fn) => {
      const id = setTimeout(fn, SAVE_DEBOUNCE_MS);
      return () => clearTimeout(id);
    },
  });

  // saveScene already handles SecurityError (sandboxed iframes) and
  // private-mode localStorage failures without throwing.
  function writeAddress(): void {
    saveScene({ scene: currentDocument(), renderMode: openedLink.asksFor });
    addressView.written();
  }
  const addressView = new AddressView({
    camera: () => {
      const pose = cameraPose();
      return { ...pose, theta: pose.theta + liveView.circled };
    },
    arriving: () => loadHints.owed !== null || fourDTween.active,
    write: () => {
      if (!navigation.addressIsAhead()) writeAddress();
    },
  });
  flushOnPageHide(() => editSession.flush());

  const navigation = createSceneNavigation({
    random: () => randomSystem(Math.random),
    state,
    replace: deps.replace,
    ui,
    loadHints,
    openedLink,
    surfaceSession,
    currentDocument,
    rendererShown,
    cameraPose,
    applyCameraPose,
    applyFourDPose,
    switchRenderMode,
    goOnWithoutPicture,
    stopShows,
    editSession,
    applyEdit,
    loadSceneSnapshot,
    copyToClipboard,
    bounds4: () =>
      points.fourD && points.projected ? points.projected.bounds : null,
    middle: () => scene.fourDSliceMiddle(),
    finishCamera: () => cameraTween.finish(),
    pushCamera: () => scene.applyCamera(orbit),
    baseUrl: () => location.origin + location.pathname,
    addressKey: () => window.navigation?.currentEntry?.key,
    linkRenderer: viewerPrefs.linkRenderer === true,
    savePreference: (linkRenderer) => updateViewerPrefs({ linkRenderer }),
    wait: () => new Promise((resolve) => setTimeout(resolve, 50)),
    saveHandoff: saveIsolationHandoff,
  });
  const { applyPresetView, enterLoadedRenderMode, linkToScreen } = navigation;
  followAddressChanges((hash) => navigation.follow(hash));
  const {
    handlers: libraryHandlers,
    saveDocumentToCollection,
    refreshScheduleSavedScenes,
    importSceneFile,
    preflightEncodedScenes,
  } = createSceneLibrary({
    state,
    ui,
    assetStore,
    editSession,
    timeline,
    timelinePlayback,
    timelineEditor,

    loadEncodedScene,
    drift,
    collection,
    currentDocument,
    thumbnails,
    loadHints,
    downloadBlob,
    solidStatus: () => solid.status,
    applyEmitter: maps.applyEmitter,
  });

  acceptDroppedFiles(importSceneFile);

  return {
    clearPendingTransformEdits,
    commitTransformEdit,
    documentEditor,
    maps,
    cancelSceneLoad,
    applyDecodedSnapshot,
    loadSceneSnapshot,
    loadEncodedScene,
    editSession,
    addressView,
    navigation,
    applyPresetView,
    enterLoadedRenderMode,
    linkToScreen,
    libraryHandlers,
    saveDocumentToCollection,
    refreshScheduleSavedScenes,
    preflightEncodedScenes,
  };
}
