import {
  GlassCompute,
  glassQuality,
  glassShapeKey,
  type GlassPicture,
  type GlassResult,
} from "./glass-compute";
import { GLASS_SAMPLES, glassGrid, type GlassPose } from "../fractal/glass";
import { glassCamera, type GlassCamera } from "../fractal/glass-optics";
import { glassCoreZoom, GLASS_FOCUS_LIMIT } from "../fractal/glass-core";
import {
  GLASS_WEBGPU_REASON,
  GlassView,
  glassDocumentRefusal,
  glassRaster,
} from "./glass-view";
import {
  isFlatTransform,
  symmetryIsNonFlat,
  toTransform4,
} from "../fractal/affine4";
import { scenePartsAreNonFlat } from "../fractal/scene-dimension";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
  type SphereInversionConstruction,
} from "../fractal/sphere-inversion";
import { buildSphereInversionDE } from "../fractal/sphere-inversion-de";
import { buildSphereInversionDE4 } from "../fractal/sphere-inversion-de-4d";
import { rotatedW, rotorMatrix, wSupport } from "./rotor4";
import { installColorPicker } from "./color-picker";
import { installColorPickerAnchor } from "./color-picker-anchor";
import { AUTO_ORBIT_RATE, blockSegments, motionDistance } from "./block-motion";
import type { MotionSegment } from "./block-motion";
import { BlockView } from "./block-view";
import type { SavedBlockView } from "./block-view";
import { flameLookMorph } from "../fractal/flame-look-morph";
import type { FlameLook } from "../fractal/flame-look-morph";
import type { FloorPentagrid } from "../fractal/pentagrid-floor";
import { canonicalJson, lerpSystem } from "../fractal/morph";
import { FourDTween, FourDView, viewTransition } from "./four-d-view";
import type { FourDPose } from "./four-d-view";
import {
  fourDWorkerViewNeedsRebuild,
  sameFourDWorkerView,
  type FourDWorkerView,
} from "./four-d-worker-view";
import {
  buildColors,
  buildColors4,
  dimColorsExcept,
  fourDColorNeedsAttribute,
  W_SIDE_PALETTES,
} from "../fractal/color";
import { twistWIsNonTrivial } from "../fractal/twist";
import { analyzeEscapeSystem, buildEscapeDE } from "../fractal/escape-de";
import { buildEscapeDE4 } from "../fractal/escape-de-4d";
import { buildBulbDE } from "../fractal/bulb-de";
import { buildBalloon, buildBalloonFromBall } from "../fractal/balloon-de";
import { resolvePointTilingSession } from "../fractal/point-tiling-session";
import {
  isResolvedLatticeTiling,
  isLatticeTilingSpec,
  resolveTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import {
  latticeCameraFitBounds,
  type LatticePresentationPolicy,
  type ResolvedLatticePresentation,
} from "../fractal/lattice-march";
import {
  chamberContentFit,
  poseTilingForContent,
} from "../fractal/chamber-content";
import {
  analyzeSurfaceSystem,
  emitterOnlySurfaceBandRefusal,
  buildSurfaceDE,
  deHasFolds,
  surfaceOriginVisibleRadius,
  type SurfaceBall,
  type SurfaceDE,
} from "../fractal/surface-de";
import {
  resolveSolidTilingSession,
  type SolidTilingSessionResolution,
} from "../fractal/solid-tiling-session";
import {
  isForwardTarget,
  isSphereInversionTarget,
  isMengerTarget,
  isSphairahedronTarget,
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
  SurfaceComputeRenderer,
  SurfaceComputeUnavailableError,
  type SurfaceComputeAnyTarget,
} from "./surface-compute";
import { surfaceComputeForceFrameKey } from "./surface-force-frame-key";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterTip,
} from "./surface-lighting-starters";
import { setSurfaceLighting, setSurfaceRealLight } from "./state";
import {
  deriveSphairaGuides,
  specToScaffold,
  type SubjectGuideSpec,
} from "./subject-guides";
import {
  exactSurfaceRayCensus,
  type SurfaceRayCensus,
} from "./surface-ray-census";
import {
  isSoftwareRendererLabel,
  softwareWarningText,
  surfaceWebglDetail,
  type SurfaceComputeBlock,
} from "./render-backend";
import {
  probeAdapterWithRetries,
  surfaceComputeReprobeDue,
} from "./surface-compute-reprobe";
import {
  analyzeSurfaceSystem4,
  buildSurfaceDE4,
  deHasFolds4,
  slabSupported4,
} from "../fractal/surface-de-4d";
import {
  SURFACE_LENS_SWIRL,
  SWIRL_LENS_MAX_RADIUS,
} from "../fractal/swirl-lens";
import {
  analyzeFinalSwirlRadiusControl,
  prepareFinalSwirlRadiusEdit,
} from "./swirl-radius-control";
import {
  sphereInversionShadeSlots,
  sphairahedronShadeSlots,
  ifsShadeSlots,
  surfaceSlotColors,
  surfaceForwardSlot,
  surfaceSlotMaterials,
  surfaceTrapIndices,
} from "./surface-slots";
import {
  buildSurfaceBlockFrame,
  surfaceBlockComputeSystem,
  surfaceBlockEntryBall,
  surfaceBlockMaterialsRefusal,
  surfaceBlockSessionOf,
  surfaceComputeSwapTarget,
  type SurfaceBlockFrame,
  type SurfaceBlockKind,
  type SurfaceBlockSession,
} from "./surface-block-frame";
import {
  surfaceBlockLegEntryEnd,
  surfaceBlockLegSystem,
  surfaceLegPlacementBall,
  surfaceLegPlacementCenter,
} from "./surface-block-leg";
import {
  SurfaceLegFrames,
  surfaceLegEndOf,
  surfaceLegLaunch,
  type SurfaceLegPathProgram,
} from "./surface-leg-verdict";
import {
  SURFACE_LEG_VERDICT_PRIORITY,
  SurfaceLegVerdictClient,
  type SurfaceLegVerdictAsk,
} from "./surface-leg-verdict-client";
import {
  judgeSurfaceLegVerdict,
  type SurfaceLegVerdictRequest,
  type SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";
import { presetMenuArrival, presetMorphHintCopy } from "./preset-morph-marks";
import { FOCUS_HINTS } from "./surface-focus-controls";
import {
  surfaceLookMorph,
  surfaceLookOf,
  type SurfaceLook,
} from "./surface-look-morph";
import {
  glassUsesExactSpheres,
  sphereInversionGlassMaterials,
} from "./surface-optics-backend";
import { resolveSurfaceExposure } from "../fractal/surface-exposure";
import { surfaceExposureStops } from "../fractal/real-light";
import { surfaceLightingEqual } from "../fractal/surface-lighting";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import type { SurfaceNativeCalibration } from "../fractal/surface-pattern";
import { probeVariationSurface } from "./variation-surface-probe";
import {
  MENGER_BALLOON_REFUSAL,
  chainTwistGate,
  deriveSurfaceDocumentEligibility,
  deriveSurfaceEligibility,
  sphereInversionComputeOnlySubject,
  sphereInversionRenderModeRefusal,
  sphereInversionSessionRefusal,
  sphairahedronRenderModeRefusal,
  sphairahedronSessionRefusal,
  subjectRenderModeRefusal,
  surfaceComputePreferred,
  surfaceEligibilityHasRoute,
  surfaceTakesMinutesOnWebgl,
  type SurfaceEligibilityResult,
} from "./surface-eligibility";
import { resolveMengerTwist } from "../fractal/menger-twist";
import { buildMengerDE } from "../fractal/menger-de";
import { buildMengerDE4 } from "../fractal/menger-de-4d";
import {
  resolveSphairahedron,
  type SphairahedronConstruction,
} from "../fractal/sphairahedron";
import { buildSphairahedronDE } from "../fractal/sphairahedron-de";
import { buildSphairahedronDE4 } from "../fractal/sphairahedron-de-4d";
import { sphairahedronFragmentArmLimit } from "./surface-material";
import {
  classifyTransformEdit,
  cloudShapeEdited,
  planTransformEdit,
  type PointsTransformEditEffect,
  type TransformEditPlan,
  type TransformEditSnapshot,
} from "./transform-edit-effects";
import { authoredPickerInversion } from "./sphairahedron-authoring";
import { withSphairahedronFaceFinish } from "./sphairahedron-controls";
import {
  DEFAULT_FLAME_BALLOON_ECHO_WEIGHT,
  DEFAULT_GAMMA_THRESHOLD,
  tonemapFlame,
  viewFlameHistogram,
} from "../fractal/flame";
import type { FlameBalloonEcho } from "../fractal/flame";
import { flameAccumBudgetBuckets } from "./flame-worker-core";
import type { FlameWorkerCommand, FlameWorkerEvent } from "./flame-worker-core";
import type { SharedFrameBuffers } from "./flame-worker-core";
import {
  FlameBackdropGenerator,
  FlameBackdropViewRefresh,
  type FlameBackdropImage,
} from "./flame-backdrop-generator";
import type { RenderSessionDeps, RenderSessionHandle } from "./render-session";
import type { FlameTilingOutcome } from "./point-tiling-outcome";
import { voxelAccumBudgetBytes } from "./voxel-worker-core";
import type { VoxelWorkerCommand, VoxelWorkerEvent } from "./voxel-worker-core";
import { CloudGenerator } from "./cloud-generator";
import { AddressScenes } from "./address-scenes";
import { PendingLoadHints, type HistoryStep } from "./load-hints";
import { SurfaceGridClient } from "./surface-grid-client";
import { balloonClearsGridBox, surfaceGridSpec } from "../fractal/surface-grid";
import type { SurfaceGrid } from "../fractal/surface-grid";
import type {
  SurfaceGridRequest,
  SurfaceGridResult,
} from "./surface-grid-worker-core";
import type { CloudParams } from "./cloud-generator";
import {
  cloudResultBalloonBall,
  generateCloud,
  sphereInversionColorSlots,
} from "./cloud-worker-core";
import { presetCameraPose, presetFourDPose } from "./preset-view";
import type {
  CloudRequest,
  CloudResult,
  CloudResult3D,
  CloudResult4D,
} from "./cloud-worker-core";
import { glowExposure } from "./exposure";
import { describeScene } from "./describe";
import { shortenUrl } from "./shorten-url";
import {
  defaultFinalTransform,
  PRESET_RENDER_HINTS,
  PRESET_SCAFFOLDS,
  PRESET_NAMES,
  PRESET_VIEWS,
  type PresetView,
  presetTransforms,
} from "../fractal/presets";
import type { Preset } from "../fractal/presets";
import { waitForPick } from "./canvas-pick";
import { clearCompositionBlocks, presetLoadState } from "./preset-load";
import { chaosRowIsNonTrivial } from "../fractal/chaos-game";
import {
  buildPaletteLUT,
  CUSTOM_PALETTE_ID,
  resolvePalette,
} from "../fractal/palette";
import {
  MUTATION_DOMAINS,
  SEEDED_MUTATION_ALGORITHM_VERSION,
  type MutationDomain,
} from "../fractal/mutate-system";
import { mulberry32 } from "../fractal/rng";
import { renderSystemThumb } from "./mutation-thumbs";
import {
  createEvolutionMutationCandidate,
  type ImmutableSceneSnapshot,
} from "./evolution-candidate";
import {
  EvolutionLineage,
  type LineageNode,
  type LineageProfile,
} from "./evolution-lineage";
import {
  EvolutionWorkspaceSelection,
  promoteEvolutionSelection,
} from "./evolution-workspace";
import {
  evolutionHistoryAuthority,
  evolutionSnapshotForHistoryAuthority,
} from "./evolution-history";
import {
  EvolutionComparisonSession,
  evolutionComparisonEndpointMatchesSnapshot,
  type EvolutionComparisonEndpoint,
  type EvolutionComparisonSlot,
} from "./evolution-comparison";
import { acquireEvolutionCollectionParent } from "./evolution-collection-parent";
import {
  CROSSOVER_ALGORITHM_VERSION,
  deriveCrossoverSeed32,
  evolutionSceneContentDigest,
  prepareEvolutionCrossover,
  type EvolutionCrossoverParentInput,
  type EvolutionTopologyV1,
  type SceneContentDigest,
} from "./evolution-crossover";
import { createEvolutionCrossoverCandidate } from "./evolution-crossover-candidate";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";
import {
  decideEvolutionMutationAttempt,
  evolutionChildOrdinal,
  evolutionNextPassOrdinal,
  pruneEvolutionNodeBookkeeping,
  reserveEvolutionCrossoverOrdinal,
} from "./evolution-generation";
import { randomSystem } from "../fractal/random-system";
import {
  BOOT_CAMERA_POSITION,
  boundsCenter,
  DEFAULT_CAMERA_FOV,
  MAX_DEEP_ZOOM_SURFACE_DEPTH,
  OrbitCamera,
  clampCameraFov,
  normalizeRoll,
  smoothstep,
  type CameraPose,
} from "./orbit";
import {
  type ExportImage,
  FOUR_D_SLICE_WIDTH,
  FractalScene,
  SurfaceCaptureCostError,
} from "./scene";
import {
  attachInteractions,
  canvasTransformGuidesEnabled,
  canvasTransformTarget,
} from "./interactions";
import { registerServiceWorker } from "./register-sw";
import {
  consumeIsolationHandoff,
  saveIsolationHandoff,
} from "./isolation-handoff";
import type { RealLightRefusal } from "./surface-lighting-controls";
import { Ui } from "./ui";
import type { TimelineLegVerdict } from "./ui";
import type {
  PointsAxisProjection,
  PointsViewLayout,
} from "./points-view-layout";
import {
  effectiveSurfaceSamples,
  parseSurfaceSamplesOverride,
} from "./surface-sampling";
import { parseSurfaceGridOverride } from "./surface-grid-pin";
import { bundledEmitterShape } from "./bundled-shapes";
import { defaultAuthoredShape } from "./authored-shape";
import {
  assertSceneCustomMeshBudget,
  sceneCustomMeshIds,
  sceneHasCustomMeshes,
} from "./scene-mesh-assets";
import {
  CUSTOM_MESH_SDF_RESOLUTION,
  MAX_CUSTOM_MESH_OBJ_BYTES,
} from "../fractal/custom-mesh";
import {
  bakeMeshSdf,
  hasMeshAsset,
  hasMeshSdfBake,
  installCustomMeshAsset,
  installSerializedCustomMeshAsset,
  installSerializedMeshSdfBake,
  MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  pinCustomMeshAssets,
  prepareWorkerValidatedCustomMeshAsset,
  setPinnedCustomMeshAssets,
  serializeCustomMeshAsset,
  serializeMeshSdfBake,
  type CustomMeshAssetId,
  type SerializedMeshSdfBake,
  type SerializedPreparedMeshAsset,
  touchInstalledCustomMeshAssets,
} from "../fractal/mesh-shapes";
import {
  CustomMeshImportCancelledError,
  importCustomMeshObj,
  type CustomMeshImportJob,
} from "./custom-mesh-importer";
import { CustomMeshStore } from "./custom-mesh-store";
import {
  hydrateCustomMeshIds,
  hydrateSceneCustomMeshes,
} from "./custom-mesh-hydrator";
import {
  EXPORT_MODAL_SLOW_PREDICTION_MS,
  createExportProgress,
  formatRenderPercent,
} from "./export-progress";
import type { ExportRun } from "./export-progress";
import { createExportWait } from "./export-wait";
import {
  beginSampledSolidStatus,
  endSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
  restartSampledSolidStatus,
  sampledSolidFileTag,
  sampledSolidSnapshotText,
  sampledSolidStatusText,
  type SampledSolidStatus,
} from "./solid-render-status";
import { EditSession, SAVE_DEBOUNCE_MS } from "./edit-session";
import type { ViewPose } from "./history";
import { OpenedLink } from "./opened-link";
import { LruMap } from "./lru-map";
import { RenderSession } from "./render-session";
import {
  createCanvasRecorder,
  formatElapsed,
  MAX_RECORDING_SECONDS,
  recordingFileName,
} from "./recorder";
import { runOfflineExport } from "./offline-export";
import {
  MOTION_CLIP_DEFAULT_SECONDS,
  MOTION_CLIP_MAX_FPS,
  MOTION_CLIP_MIN_FPS,
  MOTION_EXPORT_FPS,
  motionClipFrameCount,
  REAL_LIGHT_CLIP_SHARE,
  realLightClipNote,
  realLightTimelineFrames,
  resolveMotionClip,
  resolveMotionExportFps,
  waitForFrameRestart,
  type MotionKind,
} from "./motion-export";
import { sameProjection } from "./four-d-worker-view";
import {
  createOfflineEncoder,
  offlineExportSupported,
  type OfflineEncoderSession,
} from "./video-encode";
import { createResolutionGovernor } from "./resolution-governor";
import { createRenderTierScheduler } from "./render-tier";
import {
  addTransform,
  appendXaosBlock,
  computeXaosBlockOffset,
  DEFAULT_BALLOON_RADIUS,
  DEFAULT_SYMMETRY_TWIST,
  initialState,
  MIN_BALLOON_RADIUS,
  removeTransform,
  resolveBalloonPalette,
  resolveFloorPaletteAlbedo,
  resolveFlameBackdropPalette,
  resolveSceneBackground,
  selectTransform,
  setBalloonEcho,
  setBalloonRadius,
  setBalloonTint,
  setBalloonCustomPalette,
  setChaosCell,
  setChaosLeak,
  setCustomPalette,
  setFinalTransform,
  setPanelOpen,
  setSurfaceFocus,
  setBackgroundCustom,
  setFogTint,
  setPositionAxisColors,
  setRenderMode,
  setSchedule,
  setScheduleDepth,
  setDepthLift,
  setShapeTrap,
  setSymmetryPlane,
  setSymmetryOrder,
  setSymmetryTwist,
  setSphairahedron,
  setTransforms,
  setTransformEmitter,
  systemIsNonFlat,
  displayedIsNonFlat,
  morphSystemOf,
  RENDERER_NAMES,
  updateTransform,
} from "./state";
import type { AppState, RenderMode } from "./state";
import {
  applyPrimaryCustomPaletteEffects,
  applyRenderColorInputEffects,
  applyScalarControl,
  surfaceColorLUT,
} from "./control-spec";
import type { ControlEffects } from "./control-spec";
import {
  decodeScene,
  encodeLink,
  encodeScene,
  fromSnapshot,
  loadScene,
  saveScene,
  toSnapshot,
} from "./persist";
import type { SceneSnapshot } from "./persist";
import {
  loadViewerPrefs,
  resolveAutoMotion,
  updateViewerPrefs,
} from "./viewer-prefs";
import { SceneCollection, type SavedSceneMode } from "./collection";
import {
  decodeImportFile,
  encodeCollectionFile,
  encodeSceneFile,
  encodeTimelineFile,
  MAX_IMPORT_FILE_BYTES,
} from "./scene-file";
import {
  encodePortableMeshManifest,
  validatePortableMeshManifest,
  type PortableMeshManifestWire,
} from "./portable-mesh-manifest";
import {
  importPortableCustomMeshSources,
  readPortableCustomMeshSources,
} from "./portable-mesh-transfer";
import { decodeFlameFile, encodeFlameFile } from "./flame-file";
import { BALLOON_SWEEP_MS, hexToRgb01, MOBILE_BREAKPOINT } from "./constants";
import { MorphBudget } from "./morph-budget";
import type { Bounds, Transform, Vec3, Vec4 } from "../fractal/types";
import { CameraTween, fourDFramingBounds } from "./camera-tween";
import { BuildReplay, SPOTLIGHT_DIM } from "./build-replay";
import { MorphTween, MORPH_TWEEN_MS, type MorphSample } from "./morph-tween";
import {
  BackgroundTween,
  backgroundGradientsEqual,
  resolveBackground,
} from "./background";
import type { BackgroundGradient } from "./background";
import {
  DriftShow,
  DRIFT_DWELL_MS,
  DRIFT_MORPH_MS,
  DRIFT_RENDER_LINGER_MS,
} from "./drift";
import { DriftPolicy } from "./drift-policy";
import {
  inheritedMotionSpeed,
  legSeed,
  motionLegKind,
  playbackTimings,
  replacedKeyframeCopy,
  TIMELINE_CAP,
  timelineDurationMs,
  TimelineStore,
  type TimelineStepContent,
} from "./timeline";
import { TimelinePlayer } from "./timeline-player";
import { LegDip } from "./leg-dip";
import {
  dropStaleThumbnailPatches,
  recordThumbnailPatch,
  resolveThumbnailPatches,
} from "./thumbnail-patch";
import type {
  PendingThumbnailPatch,
  ThumbnailPatchStore,
} from "./thumbnail-patch";
import type { MorphSystem, SetAdmissibleEnds } from "../fractal/morph";
import { createFrameCoalescer } from "./regen-scheduler";

function showError(message: string): void {
  const loading = document.getElementById("loading");
  const error = document.getElementById("error");
  if (loading) loading.style.display = "none";
  if (error) {
    error.textContent = message;
    error.style.display = "block";
  }
  console.error("Fractal Explorer:", message);
}

/**
 * Shown when register-sw.ts reports an update. Usually that means the new
 * worker is still WAITING for this page to say go — so the banner now
 * appears before anything breaks, not after — but it also still covers the
 * rarer took-over-without-asking case (another tab already accepted).
 * Reload hands off to register-sw.ts's accept dance: message the waiting
 * worker and reload once it takes over, or, in the already-took-over case,
 * just reload. Dismissible either way; never forces the reload.
 */
function showUpdateBanner(acceptUpdate: () => void): void {
  const banner = document.getElementById("updateBanner");
  const reload = document.getElementById("updateReloadBtn");
  const dismiss = document.getElementById("updateDismissBtn");
  if (!banner || !reload || !dismiss) return;
  // onclick assignment (not addEventListener) so repeated controllerchange
  // events — one per deploy landing while this tab stays open — rewire
  // idempotently instead of stacking duplicate listeners.
  reload.onclick = () => acceptUpdate();
  dismiss.onclick = () => banner.classList.add("hidden");
  banner.classList.remove("hidden");
}

// User-facing note for a runtime accumulate failure, shared by the
// flame and solid worker "error" handlers. Distinct from showRenderError's
// default "try reloading" hint: a reload won't reliably fix a compute fault,
// so this just states what happened rather than over-promising.
const RENDER_ACCUMULATE_ERROR = "Render failed — returning to the explorer.";

/**
 * Small dismissible notice (top-center, so it never overlaps the bottom-
 * center update banner) shown when a flame/solid render fails and we fall
 * back to the explorer — otherwise the fallback just looks like "nothing
 * happens" on Render. Two triggers, two messages:
 *
 *  - Default ("try reloading"): a worker that fails to LOAD or
 *    crashes (`worker.onerror`). A reload often clears this (a stale-deploy
 *    404 — which the update banner also covers proactively — or a
 *    transient load fault). The bare load-failure Event carries nothing
 *    worker-specific to show, so the fixed hint is all we can offer.
 *  - Custom: a loaded worker posts an "error" event because an
 *    accumulate step failed at runtime. A reload won't reliably fix a compute
 *    fault, so callers pass a message that states what happened. (The
 *    technical detail stays in the console.error alongside the call.)
 *
 * The span text is set on every call so a custom message can never stick and
 * mislabel a later default (load-failure) notice.
 */
function showRenderError(message = "Render failed — try reloading."): void {
  const notice = document.getElementById("renderError");
  const dismiss = document.getElementById("renderErrorDismissBtn");
  if (!notice || !dismiss) return;
  const text = notice.querySelector("span");
  if (text) text.textContent = message;
  // onclick (not addEventListener) so repeated worker failures rewire the
  // dismiss handler idempotently instead of stacking duplicate listeners.
  dismiss.onclick = () => notice.classList.add("hidden");
  notice.classList.remove("hidden");
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl") ?? canvas.getContext("experimental-webgl");
    return Boolean(window.WebGLRenderingContext && gl);
  } catch {
    return false;
  }
}

/**
 * Copy `text` to the clipboard, resolving `true` on success (the collection
 * gallery's "Copy link"). Uses the async Clipboard API — available in the
 * app's HTTPS/secure contexts under the button's user gesture — and
 * resolves `false` when it's unavailable or rejects, so the caller can
 * flash a fallback message instead of throwing.
 */
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Hand a Blob to the browser as a named download: a temporary object URL
 * clicked through a detached `<a download>`. Shared by the PNG export and
 * the JSON scene/collection file exports. Revocation is delayed because
 * the download latches onto the blob URL asynchronously, and revoking
 * synchronously aborts it in some engines — 10s is comfortably past that
 * latch on any of them.
 */
function triggerDownload(blob: Blob, filename: string): void {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when the user asked the OS to minimize non-essential motion. Reused by
 * the camera auto-fit and the 4D auto-tumble, both of which fall back to a
 * static view when it holds. */
function prefersReducedMotion(): boolean {
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true
  );
}

/**
 * `?flameperf` (present with or without a value) opts the flame render
 * into per-chunk throughput instrumentation — see the flame `start` command's
 * `instrument` field. Diagnostics only, off unless the URL asks, so a phone
 * soak can log the accumulate / readback / scheduling-gap split that
 * pins the real-app mobile-GPU throughput deficit without shipping the timing
 * overhead to every render.
 */
function flamePerfEnabled(): boolean {
  return new URLSearchParams(window.location.search).has("flameperf");
}

/**
 * The shape `?surfacestate` publishes as `window.__surfaceState()` — a
 * read-only snapshot of the surface render's settle machinery, so a
 * verification script can wait for the TRUE settled state instead of
 * inferring it from the canvas.
 *
 * "Pixels stopped changing" is NOT that state: strip pacing (the
 * strip-planner evidence chain) and the compute path's pass sizing are both
 * MEASURED, so a poll cadence can freeze a timing-dependent MIX of preview
 * and settle pixels — the reason a naive run-to-run A/B of this renderer
 * measured 2.9% differing pixels and carried no signal. Nor is the
 * `#surfaceProgress` row: it hides both BEFORE a job arms and after one
 * finishes. `settled` below is the latch main.ts already keeps for the
 * recorder's parked repaints — the settle target holds a COMPLETED
 * full-quality frame for the CURRENT, uninvalidated view — so a script that
 * polls it cannot miss the edge, whichever engine owns the session.
 *
 * Diagnostics only, absent unless the URL asks (the `?flameperf` /
 * `?surfperf` convention), and it only READS live state: nothing here can
 * change what gets drawn.
 */
/** One floor as a renderer receives it, for the state probes. A field
 * the renderer's payload leaves out reads null. */
interface FloorProbe {
  pattern: number | null;
  tileScale: number | null;
  emission: number | null;
  albedo: number[] | null;
  pentagrid: FloorPentagrid | null;
}

function floorProbe(
  floor: {
    pattern?: number;
    tileScale?: number;
    emission?: number;
    albedo?: readonly number[];
    pentagrid?: FloorPentagrid;
  } | null,
): FloorProbe | null {
  return floor
    ? {
        pattern: floor.pattern ?? null,
        tileScale: floor.tileScale ?? null,
        emission: floor.emission ?? null,
        albedo: floor.albedo ? [...floor.albedo] : null,
        pentagrid: floor.pentagrid ?? null,
      }
    : null;
}

interface SurfaceStateProbe {
  /** The live render mode; "surface" exactly while a session runs. */
  mode: RenderMode;
  /** Which engine owns the session — null outside surface mode. */
  engine: "compute" | "webgl" | null;
  /** Only exact sphere inversion uses an optical boundary query. */
  opticsBackend: "sphereInversion" | null;
  /** The renderer actually executing this surface session. */
  backend: { label: string | null; software: boolean } | null;
  /** Exact terminal statuses for the current completed settle pass. */
  census: SurfaceRayCensus | null;
  lightingVisibility?: { exhausted: number; invalid: number } | null;
  /** The session has traced its first frame (past the compile/pipeline
   * gate). Until then the canvas still shows the explorer. */
  firstFrame: boolean;
  /** The live session's identity: every session entry bumps it. */
  session: number;
  /** The continuous-motion block running in the session, or null:
   * `session` is the one it swaps into, `swappable` whether its kind swaps
   * in place, `leg` whether an inside leg is in flight. `pose` is what the
   * block clock turns: the 3D orbit's theta, or the 4D rotor pair's eight
   * components (p then q). `camera` is the rest of the orbit camera, which
   * only a leg's glide moves, and `sliceW` the world plane the 4D tracer
   * draws (null in 3D). `blend` is the last accepted swap's leg
   * parameter, `onDocument` whether that swap installed the document's
   * own system, and `maps` how many active maps it installed (each null
   * before the block's first swap). */
  motionBlock: {
    session: number;
    swappable: boolean;
    leg: boolean;
    pose: number[];
    camera: {
      target: number[];
      radius: number;
      phi: number;
      fov: number;
      roll: number;
    };
    sliceW: number | null;
    blend: number | null;
    onDocument: boolean | null;
    maps: number | null;
  } | null;
  /** Block swaps accepted over the page's life. */
  motionBlockSwaps: number;
  /** How much of the session's picture is in real light, 0 to 1. */
  realLight: number;
  /** The floors Solid and Surface are handed right now (scene.ts's
   * `presentationFloors`), in any mode: null where that renderer draws
   * none. Pattern is the numeric code (0 plain, 1 checker, 2 Penrose). */
  floors: {
    solid: FloorProbe | null;
    surface: FloorProbe | null;
  };
  /** A COMPLETED full-quality frame is on screen for the current view.
   * Any invalidation clears it. */
  settled: boolean;
  /** A settle verdict the tier clock fired while a preview was still in
   * flight, waiting for that preview to finish. */
  settlePending: boolean;
  /** A preview frame (compute) or preview strip job (WebGL) is in flight. */
  previewActive: boolean;
  /** The full-quality frame (compute) or settle strip job (WebGL) is in
   * flight. */
  settleActive: boolean;
  /** Renderer-only lattice presentation resolved for this session. Null for
   * untiled/finite sessions; never persisted in the scene hash. */
  latticePresentation: ResolvedLatticePresentation | null;
  /** `?stripdiag` adds host-only pump/cap/fence observations, including the
   * outer scheduler gates that can leave rAF live without pumping a job. */
  strips?:
    | (NonNullable<ReturnType<FractalScene["surfaceStripDiagnostics"]>> & {
        scheduler: {
          offlineExport: boolean;
          captureFlight: boolean;
          needsRender: boolean;
          previewPending: boolean;
        };
      })
    | null;
}

declare global {
  interface Window {
    /** The Navigation API, where the browser has it. lib.dom does not yet. */
    navigation?: { currentEntry: NavigationHistoryEntry | null };
    __surfaceState?: () => SurfaceStateProbe;
    /** `?surfacetrace`'s ring buffer of frame-loop trace lines —
     * see setSurfaceComputeTrace. Diagnostics only, absent unless the URL
     * asks. */
    __surfaceTraceLog?: string[];
  }
}

/**
 * Ceiling for the SYNCHRONOUS boot generation. Boot generates inline so the
 * first paint includes the cloud — but a persisted or shared scene can
 * carry up to MAX_NUM_POINTS (5M), which would block first paint for
 * seconds on weak hardware. Boot therefore runs at most this many points
 * synchronously and immediately requests the full count through the worker;
 * with the SAME seed, the chaos game makes the boot cloud a bit-exact
 * prefix of the upgrade, so the extra points pour in without a reshuffle.
 * 30K is plenty for the boot camera fit: the trimmed-quantile frameBounds
 * (framing-bounds.ts) are statistically stable well below that.
 */
const BOOT_SYNC_MAX_POINTS = 30_000;

/**
 * Seed for the BOOT generation. Every later request rolls a fresh random
 * seed (rollSeed) — sampling variety where the user is editing — but the
 * boot generation is what a pose-less document auto-frames FROM
 * (fitCameraToAttractor over the boot cloud's frameBounds), and a random
 * boot seed made that framing drift ~0.3% per load: the same shared link
 * opened twice showed measurably different cameras, and run-to-run visual
 * diffs of pose-less scenes carried no signal (the settle-latch harness
 * measured 1-9% of pixels lighting up on identical documents). One pinned
 * seed makes boot a pure function of the document — same link, same cloud,
 * same framing — at no cost anywhere else: a seed only picks WHICH points
 * sample the attractor, and every edit/preset/surprise-me still rolls
 * fresh.
 */
const BOOT_SEED = 0x5eedb007;

async function main(): Promise<void> {
  // Field-diagnosability breadcrumb: the ONE line that says which build this
  // page actually runs. The service worker keeps serving a deploy's precache
  // for as long as any tab stays open (the wait-for-consent update flow), so
  // two browsers can honestly run builds days apart — every "works in browser
  // A, not in browser B" report starts by comparing these two stamps.
  console.info(`Fractal Explorer build ${__BUILD_ID__}`);
  const container = document.getElementById("container");
  if (!container) {
    showError("Missing #container element.");
    return;
  }
  if (!webglAvailable()) {
    showError(
      "WebGL is not supported. Please use a modern browser like Chrome or Firefox.",
    );
    return;
  }

  let scene: FractalScene;
  try {
    scene = new FractalScene(container);
  } catch (e) {
    showError(`Failed to create WebGL renderer: ${(e as Error).message}`);
    return;
  }

  const panelOpen = window.innerWidth > MOBILE_BREAKPOINT;
  const opened = loadScene();
  const saved = opened?.scene ?? null;
  let customMeshStore: CustomMeshStore | null = null;
  const customMeshWireCache = new LruMap<string, SerializedPreparedMeshAsset>(
    MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  );
  const customMeshBakeWireCache = new LruMap<string, SerializedMeshSdfBake>(
    MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  );
  const assetStore = (): CustomMeshStore =>
    (customMeshStore ??= new CustomMeshStore());
  const customMeshWires = (
    snapshot: SceneSnapshot,
  ): SerializedPreparedMeshAsset[] => {
    const ids = sceneCustomMeshIds(snapshot);
    touchInstalledCustomMeshAssets(ids);
    return ids.map((id) => {
      let wire = customMeshWireCache.get(id);
      if (!wire) {
        wire = serializeCustomMeshAsset(id);
        customMeshWireCache.set(id, wire);
      } else if (!hasMeshAsset(id)) {
        // Source-wire retention and the prepared-asset registry have
        // independent LRU lifetimes. Reinstall from the already validated
        // local wire when those lifetimes cross instead of treating a cache
        // hit as proof that the live registry still owns the source.
        installCustomMeshAsset(prepareWorkerValidatedCustomMeshAsset(wire));
        const bakeWire = customMeshBakeWireCache.get(id);
        if (bakeWire) installSerializedMeshSdfBake(bakeWire);
      }
      return wire;
    });
  };
  const customMeshBakeWires = (
    snapshot: SceneSnapshot,
  ): SerializedMeshSdfBake[] =>
    sceneCustomMeshIds(snapshot).map((id) => {
      let wire = customMeshBakeWireCache.get(id);
      if (!wire) {
        wire = serializeMeshSdfBake(
          bakeMeshSdf(id, CUSTOM_MESH_SDF_RESOLUTION),
        );
        customMeshBakeWireCache.set(id, wire);
      } else if (!hasMeshSdfBake(id, CUSTOM_MESH_SDF_RESOLUTION)) {
        installSerializedMeshSdfBake(wire);
      }
      return wire;
    });
  if (saved && sceneHasCustomMeshes(saved)) {
    try {
      await hydrateSceneCustomMeshes(saved, assetStore());
    } catch (error) {
      showError(
        `This local scene could not be opened without all of its mesh assets: ${
          error instanceof Error ? error.message : "asset resolution failed"
        }`,
      );
      return;
    }
  }
  let state: AppState = saved
    ? fromSnapshot(saved, initialState(panelOpen))
    : initialState(panelOpen);
  setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
  const orbit = new OrbitCamera(BOOT_CAMERA_POSITION);
  const ui = new Ui(document);
  let surfacePresentationMode: "surface" | "glass" = "surface";

  function surfaceActive(): boolean {
    return state.renderMode === surfacePresentationMode;
  }

  function roundedGlassActive(): boolean {
    return state.renderMode === "glass" && surfacePresentationMode !== "glass";
  }

  let glassAdapterAvailable = SurfaceComputeRenderer.supported();
  let glassDoorState: AppState | undefined;
  let glassDoorReason: string | null = null;

  function refreshGlassEligibility(): string | null {
    if (glassDoorState !== state) {
      glassDoorState = state;
      glassDoorReason = glassDocumentRefusal(state);
    }
    const exact = glassUsesExactSpheres(state.sphereInversion);
    const available =
      glassAdapterAvailable && (!exact || surfaceComputeAvailable());
    const reason = available ? glassDoorReason : GLASS_WEBGPU_REASON;
    ui.setGlassEligibility(reason);
    return reason;
  }

  async function probeGlassAdapter(): Promise<void> {
    glassAdapterAvailable = await probeAdapterWithRetries({
      probe: () => SurfaceComputeRenderer.probeAdapterFresh(),
    });
    refreshGlassEligibility();
  }
  installColorPickerAnchor(document);
  installColorPicker(document);
  // Editing-workspace chrome, not document state: switching it never enters
  // undo, share links, scene files, or point generation. The preference stays
  // dormant through other renderers and resumes on return to Points.
  let pointsViewLayout: PointsViewLayout = "single";
  let pointsAxisProjection: PointsAxisProjection = "perspective";
  const surfaceSamplesOverride = parseSurfaceSamplesOverride(
    window.location.search,
  );
  // The empty-space grid's diagnostics levers (?surfacegrid=0 refuses the
  // grid; ?surfacegridres=N pins the build's resolution explicit), consumed
  // at the one request site below.
  const surfaceGridOverride = parseSurfaceGridOverride(window.location.search);
  const effectiveSurfaceSettleSamples = (): number =>
    effectiveSurfaceSamples(
      state.surface.antialiasSamples,
      surfaceSamplesOverride,
    );
  const syncSurfaceSettleSamples = (): void => {
    scene.setSurfaceSettleSamples(effectiveSurfaceSettleSamples());
  };
  syncSurfaceSettleSamples();
  ui.setSurfaceSamplesOverride(surfaceSamplesOverride);
  // The still-export disclosure driver. A Save-PNG on a surface render can be
  // minutes of GPU work; it used to be indistinguishable from a mis-click
  // until the download toast landed. One grace-deferred modal now covers
  // every engine — the grace period is what keeps the instant cases
  // (explorer, flame) from flashing one.
  const exportProgress = createExportProgress({
    now: () => performance.now(),
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => {
      window.clearTimeout(id);
    },
    view: ui,
  });

  // The device-level software-rasterizer disclosure. Read ONCE at boot — the
  // renderer string is stable for the context's life — and shown immediately:
  // the incident behind it was a browser that silently blocklisted the GPU,
  // so every mode ran on SwiftShader for a day with nothing on screen saying
  // so. The surface compute session's own verdict recomposes the same note
  // via updateSoftwareRendererNote (declared with the compute state below,
  // which it reads — not callable this early).
  const webglRendererLabel = scene.unmaskedRendererLabel();
  const webglSoftware =
    webglRendererLabel !== null && isSoftwareRendererLabel(webglRendererLabel);
  if (webglSoftware) {
    console.warn(
      `WebGL renderer is a software rasterizer: ${webglRendererLabel}`,
    );
    ui.setSoftwareRendererNote(
      softwareWarningText("webgl", webglRendererLabel),
    );
  }

  // Whether a video capture is running: canvas capture streams only
  // emit frames when the canvas actually paints, so the render-on-demand gate
  // in animate() must keep rendering every frame while this is true — a
  // static scene must still record as a video of that scene, not a stall.
  let recorderActive = false;

  // Whether the current timeline playback is an EXPORT run:
  // onTimelineExport started the recorder alongside the playback, and
  // whatever ends the playback — its natural finish, a stop-on-edit, the
  // toggle — hands the recorder its stop so the clip finalizes and
  // downloads. Cleared by the recorder's own lifecycle too (onStateChange
  // false / onError below): a recording that ended on its own — the 120s
  // cap, a hidden tab, a manual stop on the Record button, a failed start —
  // degrades the run to a plain playback instead of later "stopping" a
  // recorder that isn't running and toasting a clip that never saved.
  let timelineExporting = false;

  // ── Offline frame-exact export ──────────────────────────────────────
  // While an offline export runs, the whole playback pipeline ticks on a
  // VIRTUAL clock stepped by the export driver (offline-export.ts) instead
  // of performance.now(): every clock consumer on the playback path — the
  // timeline player, the camera/4D pose glides, the morph tween, the
  // animate loop's dt bookkeeping — reads nowMs() so a hitch, a slow
  // device, or a backgrounded tab can never change WHICH sample lands on
  // which exported frame. Outside an export, nowMs() IS performance.now().
  let virtualNowMs: number | null = null;
  const nowMs = (): number => virtualNowMs ?? performance.now();
  // Non-null while the offline export's driver owns the ticking (animate()
  // stands aside). `completed` distinguishes a natural finish from a stop
  // when the driver finalizes the clip — finishTimelinePlayback marks it,
  // the driver reads it for the toast copy.
  let offlineExport: { completed: boolean } | null = null;
  // Guards onTimelineExport re-entry across startOfflineExport's async
  // encoder probe (before the player is active) and doubles as the "the
  // Export button is currently a cancel affordance" flag.
  let offlineExportPending = false;
  // Wakes the offline export driver's render-keyframe park: non-null only
  // while the driver awaits nextParkSignal with the virtual clock parked on a
  // converging flame/solid still. Resolved on every signal that could end the
  // park — render progress (noteRenderProgress, whose budget-met resume is
  // what actually unparks), a render session exiting early (the deactivate
  // deps), the playback stopping (the policy's onStopped) — and the driver
  // re-checks its park condition and re-arms after each, so spurious wakes
  // are harmless.
  let offlineParkWaiter: (() => void) | null = null;
  // The same signal's second consumer: a Save-PNG parked until the
  // renderer it was pressed in IS the picture it will export. A list drained
  // on every fire rather than the park's single slot, because these are
  // ordinary awaits inside savePng rather than one driver's loop — and, like
  // the park, each re-checks its own condition and re-arms, so a spurious
  // wake costs one predicate evaluation.
  let renderSignalWaiters: (() => void)[] = [];
  /** Announce that some render's answer may have moved: progress landed, a
   * session exited, a playback stopped, an export was cancelled. */
  function notifyRenderSignal(): void {
    offlineParkWaiter?.();
    const waiters = renderSignalWaiters;
    renderSignalWaiters = [];
    for (const wake of waiters) wake();
  }
  /** Resolve on the next {@link notifyRenderSignal}. */
  function nextRenderSignal(): Promise<void> {
    return new Promise<void>((resolve) => {
      renderSignalWaiters.push(resolve);
    });
  }

  // The motion-clip export's live run (driveMotionExport below) — the
  // offline-export machinery pointed at the session's automatic view motion
  // (the 4D tumble or the 3D auto-orbit) instead of a timeline player.
  // `pending` spans the encoder probe and the run, so a second Record click
  // can't double-start; `stop` is the ONE channel every "user reached in"
  // chokepoint calls — the run finalizes its partial clip and unwinds, the
  // same contract the timeline export's stop policy gives every chokepoint.
  let motionExportPending = false;
  let motionExportStop: (() => void) | null = null;
  /** Stop a running motion clip if one is live; a no-op otherwise. */
  function stopMotionExportIfRunning(): void {
    motionExportStop?.();
  }

  // Adaptive resolution: a pure frame-time governor decides when
  // sustained slow frames should trade pixels for frame rate (and when the
  // device has earned them back); animate() feeds it the dt between
  // consecutively rendered frames via governResolution below.
  const resolutionGovernor = createResolutionGovernor();
  // Timestamp of the last frame the governor sampled; null whenever the
  // chain of consecutively rendered frames breaks (a skipped frame, a mode
  // where sampling is off), so a gap never reads as one huge dt.
  let lastGovernedFrameMs: number | null = null;
  // Timestamp of the last RENDERED frame, independent of the sample chain
  // above: render-on-demand means a parked still produces no more
  // frames to sample at all, so this is what governResolution measures quiet
  // time against for the idle-restore path below. Unlike lastGovernedFrameMs
  // it survives across the idle frames in between — reset only when a
  // restore actually fires or governing stops.
  let lastRenderedFrameAtMs: number | null = null;
  // Surface-mode interaction tier: cheap preview traces while the view is
  // moving, one full-quality settle frame once it parks. Owns the surface
  // render's cost outright — the resolution governor takes its flame-style
  // restore path there (see governResolution).
  const surfaceRenderTier = createRenderTierScheduler();
  // Whether the settle target holds a COMPLETED full-quality frame for the
  // CURRENT (uninvalidated) view — the recorder's parked repaints re-present
  // it instead of re-tracing seconds of identical pixels. Any
  // invalidation clears it.
  let surfaceSettled = false;
  // Exact status tally belonging to surfaceSettled on the compute arm. The
  // WebGL arm retains its equivalent in FractalScene beside its readback.
  let surfaceComputeSettledRayCensus: SurfaceRayCensus | null = null;
  let surfaceLightingVisibility: { exhausted: number; invalid: number } | null =
    null;
  // A settle verdict the tier scheduler fired while a preview strip job was
  // still mid-flight: held here until the preview completes, then
  // begun. A fresh invalidation supersedes it.
  let surfaceSettlePending = false;
  // The WebGL compile gate owes the session its first traced frame: the
  // gate's one-shot scene.invalidate() can be consumed by another draw
  // before the tier clock reads it — 2ca508b's race, on the fallback arm
  // — and on a re-enter after a failed compute create() the entry glide
  // has already spent itself, so no camera motion follows to mask the
  // loss. OR'd into the tier read until the preview actually traces; the
  // tier answers "preview" to any invalidated frame, so one surviving
  // read is a guaranteed first frame.
  let surfaceWebglPreviewPending = false;
  const recorder = createCanvasRecorder(scene.canvas, {
    onStateChange: (recording) => {
      recorderActive = recording;
      // Before any frame after captureStream() can paint.
      syncLightGuideCapture();
      ui.setRecordingState(recording ? formatElapsed(0) : null);
      // A finalized clip ends an export run's recording half however it
      // stopped — see timelineExporting's doc.
      if (!recording) timelineExporting = false;
    },
    onTick: (seconds) => {
      ui.setRecordingState(formatElapsed(seconds));
    },
    onError: (message) => {
      console.error(`Video recording: ${message}`);
      // An export run whose recording failed (or never started) keeps
      // playing as a plain run — the flag clears so its finish doesn't
      // claim a clip was saved.
      timelineExporting = false;
    },
  });

  // The saved-scene collection: a persistent multi-slot library the user
  // explicitly saves into, layered over the SAME encodeScene codec the
  // single-scene autosave and undo history use — so a saved entry is just an
  // immutable encoded string plus a thumbnail, and loading one is a
  // whole-system replacement like a preset (see loadEncodedScene). Distinct
  // localStorage key, so it never disturbs the live scene or its history.
  // onEvicted is the quota disclosure: a save that only fit by evicting the
  // oldest entries must not hide behind the unconditional "Saved to
  // collection" toast — data loss reported as success.
  const collection = new SceneCollection({
    onEvicted: (count) =>
      ui.flashToast(
        count === 1
          ? "Gallery full — dropped the oldest saved scene to make room"
          : `Gallery full — dropped the ${count} oldest saved scenes to make room`,
      ),
  });

  // The most recently ARRIVED generation (cached by applyCloudResult), so
  // a color-mode change can recolor the existing cloud (see `recolor`) instead
  // of re-rolling the RNG and drawing a brand-new random sample of the
  // attractor. While a generation is in flight this still holds the
  // cloud actually on screen — exactly what its readers want. Typed as the
  // WORKER result (not the bare chaos-game run) because the camera fit reads
  // the worker-baked `frameBounds` off it.
  let lastResult: CloudResult3D | null = null;

  // Whether the DISPLAYED cloud is the 4D projection view — a DERIVED
  // property of the system that produced it (see state.ts's systemIsNonFlat),
  // not a mode the user enters/exits. Written only by applyCloudResult when a
  // generation lands, so it always matches what is on screen — during the
  // brief in-flight window after an edit flips flatness, the view (material,
  // guides, gestures) deliberately stays with the old cloud until the new one
  // arrives. animate()'s tumble tick, the interactions predicate, and
  // guide-box suppression all read it.
  let viewIs4D = false;

  // The most recent 4D generation — mirrors `lastResult` for the 3D path,
  // so a whole-system replacement (preset load / Surprise Me) can auto-frame
  // the camera on it right after regenerate() lands a fresh run (see
  // fitCameraToAttractor; the fit reads the worker-baked `frameRadius`).
  // Null whenever the view isn't showing 4D.
  let fourDResult: CloudResult4D | null = null;
  // Whether the landed request still matches the authored tiling/refusal
  // inputs. Auto-update-off edits deliberately leave the previous cloud on
  // screen; the panel must then say that regeneration is pending rather than
  // relabeling the old result as the newly authored one.
  let landedPointTilingMatchesAuthored = true;

  /** Mark the displayed cloud as older than the authored Points request.
   * This happens at EDIT time, not only when a stale worker reply arrives:
   * with Auto-update off there may be no newer request yet, and the panel
   * still owes an immediate "use Regenerate" disclosure. Equality-guarded
   * because morph frames and slider bursts can call it many times before
   * one replacement lands. */
  function markLandedPointCloudStale(): void {
    if (!landedPointTilingMatchesAuthored) return;
    landedPointTilingMatchesAuthored = false;
    const result = viewIs4D ? fourDResult : lastResult;
    if (result) {
      ui.setPointCount(result.count, result.pointTiling, false);
    }
    ui.updateLabels(state);
  }

  /** Does this result describe the current authored point-generation
   * request? Reference comparisons are intentional: AppState's document
   * fields are immutable, and morph terminal samples return the target by
   * reference. This catches an older in-flight result after transforms,
   * final lens, schedule, symmetry, tiling, Balloon, or output budget moved
   * ahead — not just the tiling block itself. */
  function pointRequestMatchesAuthored(request: CloudRequest): boolean {
    return (
      request.transforms === state.transforms &&
      request.finalTransform === (state.finalTransform ?? null) &&
      request.schedule === (state.schedule ?? null) &&
      request.symmetry === state.symmetry &&
      (request.tiling ?? null) === (state.tiling ?? null) &&
      (!(state.tiling && isLatticeTilingSpec(state.tiling)) ||
        (request.balloonEcho ?? false) === state.balloonEcho) &&
      request.numPoints === state.numPoints
    );
  }

  // The exact transform support that produced the cloud currently on screen.
  // A newer document may already be authored while its latest-wins request is
  // queued or in flight; transform restart planning must compare against this
  // landed snapshot, never against generator idleness or the live document.
  let landedPointSupport: TransformEditSnapshot | null = null;
  /** The request behind the cloud on screen. */
  let landedRequest: CloudRequest | null = null;

  // The pending load hints (load-hints.ts, where the policy and its history
  // live): a preset/gallery/timeline load's render-mode hint, a timeline
  // render keyframe's deterministic accumulator seed, and a loaded
  // document's persisted 4D pose — each armed right after the load's
  // applyDecodedSnapshot/applyEdit (which clears all three on every load's
  // behalf) and consumed when the load's OWN cloud lands
  // (applyCloudResult), keyed to the request id the load awaits so an
  // in-flight arrival from a superseded load can neither fire them early
  // nor discard them. The id read is deferred — cloudGenerator is
  // constructed below, and no arm can run before boot reaches it.
  const loadHints = new PendingLoadHints(() => cloudGenerator.peekNextId());

  // The one seed roll both render-session starts share: a worker needs an
  // explicit numeric seed — a live Rng (like Math.random) can't cross
  // postMessage — which as a side effect makes a render a reproducible pure
  // function of its inputs. A pending timeline seed (armed by its leg,
  // load-hints.ts) pins the roll; consuming it HERE, at start time, covers
  // the realtime and offline export paths alike without either knowing
  // about the pinning.
  function nextRenderSeed(): number {
    return loadHints.takeSeed() ?? Math.floor(Math.random() * 0xffffffff);
  }

  // Transform Color edits re-enter Flame/Solid to rebuild only the consumed
  // palette lanes. These one-shot overrides keep the stochastic orbit fixed,
  // so a color comparison does not silently become a new sampled object.
  let flameSeedOverride: number | null = null;
  let solidSeedOverride: number | null = null;
  let activeFlameSeed: number | null = null;
  let activeSolidSeed: number | null = null;
  let activeFlameNonFlat = false;
  let activeSolidNonFlat = false;
  /** The last settled 4D endpoint posted to the active Solid worker. Main
   * keeps this tiny mirror so it can close the capture/display gate BEFORE a
   * changed endpoint crosses the asynchronous worker boundary, while an
   * unchanged commit remains a true no-op and cannot strand that gate shut. */
  let activeSolidWorkerView: FourDWorkerView | null = null;
  /** Geometry frame actually seeded into the active 4D Solid worker. A
   * tiling-only replacement retains it when the new block is off/refused, so
   * the visible rotor/slice cannot jump back to a stale canonical subset. */
  let activeSolidGeometryFrame: {
    center: Vec4;
    halfExtents: Vec4;
    boxCenter: Vec4;
    invWAmp: number;
    carrierRadius: number | null;
  } | null = null;
  let retainSolidGeometryFrameOnNextEntry = false;
  /** Revision expected on generation-bearing events from the active Solid
   * worker. Undefined is the entry view; settled endpoint posts increment it. */
  let activeSolidViewRevision: number | undefined;
  // Runtime-only sampled Solid identity/resolution/convergence. Every UI,
  // capture, collection and timeline disclosure reads snapshots of this one
  // model rather than rebuilding labels from worker events independently.
  let sampledSolidStatus: SampledSolidStatus = beginSampledSolidStatus(
    state.solid.resolution,
    state.solid.iterations,
  );

  function publishSampledSolidStatus(next: SampledSolidStatus): void {
    sampledSolidStatus = next;
    ui.setSampledSolidStatus(next);
    if (offlineExportPending && state.renderMode === "solid") {
      ui.setTimelineExportProgress(`waiting · ${sampledSolidStatusText(next)}`);
    }
  }

  // The session-owned live 4D VIEW state: the accumulated rotor (tumble ticks and
  // Shift-drag/Shift-wheel deltas all compose into it), the tumble
  // pause/speed, and the soft w-slice. Reset to a fresh-visit baseline by
  // resetFourDView() whenever the view starts showing a genuinely new 4D
  // system; the live instance is never persisted, though a pose() snapshot of
  // it rides the saved document (see currentDocument). The state machine +
  // its math live in four-d-view.ts; this file just pushes matrix()/slice
  // fields to the scene.
  const fourDView = new FourDView();

  // The directed rotor/slice glide a timeline playback leg drives: the 4D
  // sibling of cameraTween.glideToPose, easing the view from wherever the
  // tumble left it onto the arriving keyframe's saved FourDPose over the
  // leg's own morph duration. While it is active, animate() suspends the
  // auto-tumble tick — the glide owns the rotor — and applyCloudResult's
  // fresh-visit reset stands aside (see the transition block there); the
  // tumble resumes for the hold once the glide lands, which keeps playback
  // alive between keyframes exactly the way the 3D auto-orbit keeps spinning
  // after a camera pose glide. Arrival ORIENTATIONS stay pinned to the saved
  // poses either way — that is the deterministic half a persisted 4D pose
  // needs.
  const fourDTween = new FourDTween(
    fourDView,
    // nowMs, not performance.now(): a timeline leg's rotor glide must step
    // on the offline export's virtual clock.
    nowMs,
    prefersReducedMotion,
  );

  // A loaded document's 4D pose rides loadHints above — the
  // render-mode-hint pattern applied to the VIEW: loadEncodedScene /
  // restoreSnapshot / launchTimelineLeg arm it right after
  // applyDecodedSnapshot, and applyCloudResult applies it wherever the
  // fresh-visit 4D reset would otherwise fire (the first non-flat arrival of
  // a morphing load, and the terminal replaced arrival, which would
  // otherwise stomp a just-restored pose back to the identity baseline),
  // releasing it once the awaited replaced request lands.

  // The 3D auto-orbit: the camera-side sibling of the 4D tumble above — a
  // slow turntable on the orbit camera's theta, so a flat system's cloud
  // reads as 3D at a glance the way the tumble sells 4D. The running flag and
  // speed are live state outside AppState/undo; the user's on/off choice is
  // also written to the browser-owned autoMotion preference, while a
  // CameraPose snapshot of the resulting framing rides a Saved view. Reset by
  // resetAutoOrbitView() on a fresh visit to the 3D view. Unlike the tumble it
  // shares its degree of freedom with the plain drag gesture, so animate()
  // additionally pauses it while interactions reports a gesture in progress.
  let autoOrbitOn = true;
  let autoOrbitSpeed = 1;
  // While Evolution Lab compares exact saved views, ambient orbit/tumble
  // pauses without touching the user's browser preference. Closing the modal
  // resumes it; reopening reconciles any resulting view drift visibly.
  let evolutionModalOpen = false;
  // Automatic motion waits the same way for a view a link brought.
  const openedLink = new OpenedLink(() => {
    ui.setMotionHeld(openedLink.holdsView);
    ui.updateLabels(state);
  });
  let evolutionReconciliationPaused = false;
  let reconcileEvolutionDocument = (): void => {};
  // The ONE explicit automatic-view-motion choice. undefined = untouched, so both
  // the flat camera turntable and non-flat rotor tumble follow the reduced-
  // motion default; once chosen, the browser-owned preference survives every
  // dimension switch and reload. FourDView owns only the current mechanism,
  // not a second copy of this preference.
  let autoMotionUserChoice: boolean | undefined;
  const autoMotionEnabled = (): boolean =>
    resolveAutoMotion(autoMotionUserChoice, prefersReducedMotion());

  // The balloon echo's "Inflate" replay: non-null while the radius sweep is
  // animating, holding the ms timestamp it started at (nowMs() — see
  // onBalloonInflate and the push in tickRender). Cleared on completion (t >=
  // 1) or by a genuine user edit to the checkbox/slider (control-spec.ts's
  // cancelBalloonSweep effect) — never by the sweep's own per-frame reducer
  // calls, which bypass that effect entirely.
  let balloonSweepStartMs: number | null = null;

  // Restore the COMBINED auto-motion preference: a viewer who turned
  // auto-orbit or 4D-tumble off keeps it off across RELOADS, not merely
  // within the session (where the choice is already sticky). The one shared
  // choice drives BOTH the 3D orbit and the 4D tumble here — before the boot
  // cloud generation and boot resetAutoOrbitView() below read it. Stored
  // SEPARATELY from the scene
  // (viewer-prefs.ts, its own localStorage key), never in the share URL — a
  // shared link must not carry the author's motion preference. Absent = never
  // chosen = follow the reduced-motion default, exactly like the session-only
  // undefined choice does. There is one live checkbox and one choice, while the two
  // mechanism speeds remain independent session state.
  const viewerPrefs = loadViewerPrefs();
  if (viewerPrefs.autoMotion !== undefined) {
    autoMotionUserChoice = viewerPrefs.autoMotion;
  }
  ui.setAutoMotionToggle(autoMotionEnabled());
  // The first 4D scene of a flat visit may bring its own view (a link, a saved
  // scene). It lands without the fresh-visit reset, which would tell the tumble
  // of the choice, and used to turn by itself with motion switched off.
  fourDView.tumbleOn = autoMotionEnabled();

  // The surface preview tier under user control: `false` means invalidations
  // never trace the cheap preview — the pane freezes on its last frame while
  // the view moves, and the full-detail render starts the moment it parks.
  // The no-automatic-give-up principle (the mode never guesses willingness to
  // wait) applied to the preview itself, which the governor's rung ladder
  // still guessed at. A patience preference, so per-BROWSER (viewer-prefs.ts)
  // like autoMotion above, never the share URL; absent = never chosen =
  // previews on. Both engines honor it — the compute and strip paths share
  // the same two-tier choreography.
  let surfacePreviewsEnabled = viewerPrefs.surfacePreview !== false;
  // Programmatic `checked` writes fire no change event, so this seed cannot
  // re-enter the handler (which would re-save the pref at boot).
  ui.setSurfacePreviewToggle(surfacePreviewsEnabled);
  // Light guides over Surface and Solid renders: per browser, off until asked.
  let lightMarkers = viewerPrefs.lightMarkers === true;
  ui.setLightMarkersToggle(lightMarkers);

  // Whether a copied link asks for the renderer on screen: per browser too.
  let linkRenderer = viewerPrefs.linkRenderer === true;
  ui.setLinkRendererToggle(linkRenderer);

  // Shared frame clock for automatic motion (4D tumble and 3D auto-orbit).
  // Points advances either mechanism; flat Solid advances its live camera
  // orbit too. Frozen/parked render branches skip it, and the clamp absorbs
  // their gap on exit so nothing jumps.
  let lastMotionTickMs = performance.now();

  // On desktop the 300px control panel overlays the canvas's right
  // edge, so the projection is aimed at the UNCOVERED region instead
  // (scene.setRightInset) — every auto-fit (preset glide, Surprise Me, morph
  // chase) then frames the attractor clear of the panel rather than half
  // under it. The target is re-derived each frame in animate() (panel state,
  // breakpoint, and resizes all fold into one comparison) and eased so a
  // panel toggle glides rather than snaps; reduced motion snaps. Measured
  // once: the panel's width is fixed CSS; remeasuring per frame would force
  // layout. Lifted while a frame-exact clip is made: it is a saved picture, so
  // it is centered in the whole frame like every other, whatever the panel
  // does meanwhile.
  const panelWidthPx = document.getElementById("panel")?.offsetWidth ?? 300;
  const panelInsetTarget = (): number =>
    state.panelOpen &&
    window.innerWidth > MOBILE_BREAKPOINT &&
    motionExportStop === null &&
    offlineExport === null
      ? panelWidthPx
      : 0;
  let sceneRightInset = panelInsetTarget();
  let lastInsetTickMs = performance.now();
  scene.setRightInset(sceneRightInset);

  // The "Watch it build" replay: reveals the displayed cloud in
  // chaos-game generation order — the buffers arrive in exactly the order
  // the orbit plotted them — so the app can SHOW what the About dialog
  // explains: one point hopping between random transforms, its landings
  // accreting into the attractor. Session-only view state (never in
  // AppState/undo, like the tumble); animate()'s explorer branch polls it
  // once per frame. Deliberately not gated on prefers-reduced-motion: it
  // only ever plays as the direct result of a "▶ Watch it build" click, and
  // an explicitly requested animation is exactly the motion that setting
  // preserves.
  const buildReplay = new BuildReplay(() => performance.now());
  // The narration line the replay pill currently shows, so the per-frame
  // poll touches the DOM only when the phase actually flips — and doubles as
  // the "display is still dirty" flag after the replay goes idle on its own.
  let replayCaption: string | null = null;
  // The map index whose spotlight colors are currently painted over the point
  // buffer, or null while the cloud wears its ordinary colors. Compared
  // against the frame's `spotlight` each poll so the color re-bake runs once
  // per step, not once per frame; endReplayDisplay reads it to know a repaint
  // is owed even when the showcase's own color override never armed (the
  // user's mode already was "transform").
  let replaySpotlight: number | null = null;
  // Whether the panel was open the moment "Watch it build" closed it, so
  // endReplayDisplay can restore it once the replay ends — null while no
  // replay's close is pending restoration. Set once, in onWatchBuild, right
  // before the panel is forced shut; consumed (and reset to null) the first
  // time endReplayDisplay runs afterward, whichever of natural completion or
  // cancellation gets there first.
  let panelOpenBeforeReplay: boolean | null = null;
  // The replay's showcase overrides: while a replay plays, the display
  // presents its most didactic view regardless of the user's current settings
  // — by-transform coloring (each landing's parent map is legible), guide
  // boxes visible (the point visibly hops BETWEEN the transforms), and the
  // view's automatic motion running (auto-orbit in 3D, tumble in 4D; not
  // forced under reduced motion — unlike the replay itself, ambient spin is
  // not what the click asked for). Armed by onWatchBuild, disarmed exactly
  // once in endReplayDisplay, panelOpenBeforeReplay's lifecycle exactly.
  //
  // DISPLAY-LAYER ONLY, like the replay: AppState.colorMode/fourDColor/
  // showGuides are never touched — recolor()/applyFourDColor()/
  // refreshGuides() fold this flag into what they derive instead — so undo
  // snapshots, the debounced save, share links, and the pagehide flush can
  // never capture the temporary values, by construction. The motion flags
  // (autoOrbitOn / fourDView.tumbleOn) ARE session state, so their priors are
  // remembered here; the sticky user choice stays untouched — a showcase is a
  // programmatic write, not a user toggle.
  let replayShowcase: {
    /** Bake by-transform colors while set (skipped — and no re-bake owed —
     * when the user's own mode already was "transform"). */
    color: boolean;
    /** Prior motion flag to restore: autoOrbitOn (3D) or fourDView.tumbleOn
     * (4D); null = motion left untouched (reduced motion). */
    motionWasOn: boolean | null;
    /** Which view armed the showcase. Frozen: a flatness flip only ever
     * arrives with a landing generation, which cancels the replay first. */
    fourD: boolean;
  } | null = null;

  // Restore the normal display after a replay: full cloud, no cursor, no
  // caption, true point count. Reads lastResult/fourDResult for the count —
  // a replay can only have started over an arrived cloud, so one exists.
  function endReplayDisplay(): void {
    scene.setDrawCount(null);
    scene.setReplayCursor(null);
    scene.setGuideHighlight(null);
    ui.setReplayCaption(null);
    replayCaption = null;
    // The spotlight phase paints dimmed colors straight over the point
    // buffer; if one was showing, a repaint is owed below even when the
    // showcase's color override never armed (the user's own mode already was
    // "transform", so `showcase.color` alone wouldn't re-bake).
    const spotlightWasShowing = replaySpotlight !== null;
    replaySpotlight = null;
    const result = viewIs4D ? fourDResult : lastResult;
    if (result) {
      ui.setPointCount(
        result.count,
        result.pointTiling,
        landedPointTilingMatchesAuthored,
      );
    }
    // Disarm the showcase overrides: put the motion flag back and
    // re-derive guides/colors from the (never-touched) document. Cleared
    // BEFORE the refreshers run so they fold the user's own settings again.
    if (replayShowcase !== null) {
      const showcase = replayShowcase;
      replayShowcase = null;
      if (showcase.motionWasOn !== null) {
        if (showcase.fourD) {
          fourDView.tumbleOn = showcase.motionWasOn;
          // Put the help box's motion wording back with it — the
          // showcase forced it on without the user's checkbox knowing.
          ui.setFourDTumbleActive(showcase.motionWasOn);
        } else autoOrbitOn = showcase.motionWasOn;
      }
      refreshGuides();
      if (showcase.color || spotlightWasShowing) {
        if (showcase.fourD) applyFourDColor();
        else recolor();
      }
      ui.setReplayShowcaseLegend(false);
      ui.updateLabels(state);
    }
    // Reopen the panel "Watch it build" closed to clear the stage — but only
    // above the mobile breakpoint, where the panel is the primary always-open
    // surface; a phone genuinely wants it gone over the small canvas, so it
    // stays closed there even once the replay ends. Covers BOTH exits:
    // natural completion (this runs from animate()'s own idle transition) and
    // cancellation (a regeneration landing, or a render-mode switch, both via
    // cancelReplay) — endReplayDisplay is the one chokepoint all three
    // already share.
    if (panelOpenBeforeReplay !== null) {
      if (window.innerWidth > MOBILE_BREAKPOINT) {
        state = setPanelOpen(state, panelOpenBeforeReplay);
        ui.updateLabels(state);
      }
      panelOpenBeforeReplay = null;
    }
  }

  // Stop any replay and clean the display. Safe to call when idle; the
  // caption check covers the one-frame window where the replay has already
  // gone idle by itself but animate() hasn't cleaned up yet (e.g. a render-
  // mode switch landing in that same frame).
  function cancelReplay(): void {
    if (!buildReplay.active && replayCaption === null) return;
    buildReplay.cancel();
    endReplayDisplay();
  }

  // The replace-load system morph: when a preset load / Surprise Me / gallery
  // load replaces the system, the attractor tweens from the old shape to the
  // new one instead of snapping — see regenerateReplaced. The morph is
  // DISPLAY-ONLY session view state like the replay above: the document
  // becomes the target immediately (one "replace" undo checkpoint, debounced
  // save, URL hash all see only the target); only the stream of generation
  // requests is interpolated, sampled once per frame by animate()
  // (morph-tween.ts holds the timing/chaining; morph.ts the interpolation).
  const morphTween = new MorphTween();
  // The backdrop's own replace-load crossfade — the fourth motion
  // beside the system morph, camera glide and 4D rotor glide, armed by
  // applyDecodedSnapshot's morph path and polled in tickLogic. Display-only,
  // like the morph above: the document becomes the target immediately; only
  // the scene's live backdrop interpolates.
  const backgroundTween = new BackgroundTween();
  // The backdrop currently ON SCREEN — the crossfade's `from` endpoint, so
  // every push must go through pushBackground (the one owner) or the next
  // leg's fade would start from a stale pair. Starts at the scene's own
  // construction default (dark); boot syncs it to the restored document.
  let liveBackground: BackgroundGradient = resolveBackground({ mode: "dark" });
  let liveBackgroundSource: "gradient" | "flame" = "gradient";
  // Whether the last refresh saw a sphere-inversion block, so a block's
  // arrival or removal re-applies a flame backdrop exactly once
  // (syncSphereInversionModes).
  let backdropSphereInversionPresent = false;
  // A replace-load involving the generated source holds whatever is already
  // visible until the terminal cloud lands. The decorative worker is
  // suspended for that whole interval, so morph intermediates never spend a
  // million-iteration render or flash a source belonging to neither endpoint.
  let backgroundMorphHeld = false;
  function pushBackground(stops: BackgroundGradient): void {
    liveBackground = stops;
    liveBackgroundSource = "gradient";
    // The shape always reads the CURRENT document's — a crossfade
    // interpolates only the colors (background.ts's BackgroundTween doc), so
    // the shape pops to the target's at the leg's first pushBackground call,
    // exactly like every other caller.
    scene.setBackground(stops, state.background.shape ?? "linear");
    syncFloorPaletteTie();
  }
  /** The presentation floors' palette tie: push each floor's albedo — the
   * CURRENT backdrop's palette derives it for that floor's neutral grey,
   * and only while the floor's own `floorPaletteTie` intent is authored
   * (resolveFloorPaletteAlbedo reads liveBackgroundSource, so a delivered
   * Flame echo image ties to its own palette, an "auto" gradient to the
   * active render's, everything else unties). Value-guarded in the scene,
   * so calling it beside every push and re-derive costs nothing. */
  function syncFloorPaletteTie(): void {
    scene.setFloorPaletteAlbedo(
      "solid",
      resolveFloorPaletteAlbedo(state, liveBackgroundSource, "solid"),
    );
    scene.setFloorPaletteAlbedo(
      "surface",
      resolveFloorPaletteAlbedo(state, liveBackgroundSource, "surface"),
    );
  }
  /** Snap the scene to the CURRENT document's backdrop, discarding any
   * in-flight crossfade — control edits and non-morph loads land instantly.
   * Resolves through resolveSceneBackground so `"auto"` derives from the
   * active render's palette. */
  function applyBackgroundNow(): void {
    backgroundTween.cancel();
    backgroundMorphHeld = false;
    if (state.background.mode === "flame" && !state.sphereInversion) {
      flameBackdropGenerator.resume();
      // Keep a previously delivered flame image in place while its refresh is
      // off-thread. The first entry has no image, so it shows the explicit dark
      // placeholder until the worker lands.
      if (liveBackgroundSource !== "flame") {
        pushBackground(resolveSceneBackground(state));
      }
      requestFlameBackdrop();
      return;
    }
    flameBackdropGenerator.suspend();
    pushBackground(resolveSceneBackground(state));
  }
  /**
   * The `"auto"` backdrop's live tracking: re-derive and push when
   * the palette it follows may have moved — palette select edits, gradient
   * editor drags, render-mode switches. A no-op for the static modes, and
   * value-guarded so an edit to an INACTIVE render's palette (or one that
   * resolves to the same stops) touches nothing. While a replace-load
   * crossfade is in flight the tween owns the display — its final sample
   * re-enters here (tickLogic), so a render-mode switch landing mid-fade
   * still settles on the right derivation.
   */
  function trackAutoBackground(): void {
    // The floor tie rides every re-derive BEFORE the mode early-returns —
    // a palette edit under a delivered Flame image (the mode's own palette
    // select, a custom-gradient drag), a render-mode switch under "auto",
    // and the auto→static clears all move it, though none of them may reach
    // a pushBackground below.
    syncFloorPaletteTie();
    if (state.background.mode === "flame") {
      if (!backgroundTween.active() && !backgroundMorphHeld) {
        requestFlameBackdrop();
      }
      return;
    }
    if (state.background.mode !== "auto") return;
    if (backgroundTween.active()) return;
    const target = resolveSceneBackground(state);
    if (!backgroundGradientsEqual(liveBackground, target)) {
      pushBackground(target);
    }
  }
  // The camera-fit flag the suppressed replace-load regenerate would have
  // carried, remembered for the morph's terminal sample (whose request is the
  // real replaced one). Overwritten — not OR-merged — by a chained restart:
  // the flag describes the CURRENT target's landing.
  let morphFinalFit = false;
  // The morph's adaptive intermediate point budget: every delivered
  // generation's measured latency feeds it (see the cloudGenerator wiring),
  // and cloudParams sizes morph intermediates from it, so the morph updates
  // at ~frame rate on whatever device this is instead of stuttering behind a
  // fixed cap.
  const morphBudget = new MorphBudget();

  // The ambient drift show: dwell on the current attractor, glide to a fresh
  // Surprise-Me roll over DRIFT_MORPH_MS, dwell, repeat — the
  // Electric-Sheep-on-a-TV use case. Drift itself is session-only and never
  // persisted; unlike the browser-owned auto-motion choice, it is a show
  // controller rather than a viewer preference. drift.ts owns the timing loop;
  // drift-policy.ts the stop/advance conduct (driftPolicy below); this file
  // the wiring: what a leg does (launchDriftLeg), the hold/resume
  // choreography around renders, and the reduced-motion gate
  // (syncMotionAvailability).
  const driftShow = new DriftShow(() => performance.now());
  // What a leg departs TOWARD: a fresh Surprise-Me roll ("random", the
  // original show), or the next saved scene in the gallery's own order,
  // looping ("collection" — see advanceCollectionLeg). Set by whichever
  // affordance starts the show; meaningless (and untouched) while idle.
  let driftSource: "random" | "collection" = "random";
  let collectionPlaybackMeshRelease: (() => void) | null = null;
  // The id of the collection entry the show most recently departed toward —
  // SceneCollection.after's loop cursor. Null'd when a collection show
  // starts, so every show plays from the gallery's front.
  let driftLastPlayedId: string | null = null;
  // The show's stop/advance conductor (drift-policy.ts): the own-leg guard
  // that exempts a leg's own replace-load from the stop-on-edit rule, and the
  // leg-boundary exits (reduced motion, a dried-up collection). Every "the
  // user reached in" moment stops the show — applyEdit and the bespoke
  // beginEdit handlers (any undoable edit), time travel and MANUAL gallery
  // loads (applyDecodedSnapshot), starting a build replay, and the toggle
  // itself; the shared chokepoints call stopShows, which routes the stop to
  // this policy AND the timeline playback's (at most one show is ever
  // active). Leaving the points view (switchRenderMode) stops a RANDOM show
  // too, while a collection show survives it as a held slideshow (see
  // switchRenderMode). Camera input deliberately never calls it — the camera
  // is independent of the show, exactly like the auto-orbit's
  // pause-while-dragging policy.
  //
  // `notify` flashes "Drift stopped" for an IMPLICIT stop — one caused by
  // something else entirely (an edit, undo/redo, a manual gallery load,
  // starting a build replay) where the drift toggle is usually buried inside
  // a collapsed accordion section, so the show would otherwise die silently.
  // Left off at the explicit drift-button toggle (the user is looking right
  // at it), the reduced-motion sync, and a render-mode switch — see each call
  // site for its own reasoning. The policy's guards mean it can never fire
  // for a stop that didn't happen.
  const driftPolicy = new DriftPolicy({
    show: driftShow,
    reducedMotion: prefersReducedMotion,
    onStopped: (notify) => {
      collectionPlaybackMeshRelease?.();
      collectionPlaybackMeshRelease = null;
      ui.setDriftActive(false);
      if (notify) ui.flashToast("Drift stopped");
    },
  });

  /** A collection show resolves the live gallery at every leg. Any semantic
   * collection mutation must therefore stop it first, releasing the exact
   * source set preflighted for that run before a new entry can join the
   * sequence. Thumbnail-only patches are deliberately exempt. */
  function stopCollectionPlaybackForMutation(): void {
    if (driftSource === "collection") driftPolicy.stop({ notify: true });
  }

  // One drift leg, passed to driftPolicy.advance at the poll site: press
  // Surprise Me — or, for a collection show, load the next saved scene — on
  // the show's behalf: the same "replace" undo checkpoint a manual press/load
  // cuts (undo walks back through the show; history.ts's cap bounds it), the
  // same camera auto-fit, but gliding the display morph over DRIFT_MORPH_MS
  // instead of the snappier click-feedback default. A surprise roll always
  // launches; a collection leg reports whether anything was left to play —
  // false ends the show once the leg unwinds.
  function launchDriftLeg(): boolean {
    if (driftSource === "collection") return advanceCollectionLeg();
    rollSurpriseSystem(DRIFT_MORPH_MS);
    return true;
  }

  /**
   * The next playable stop on the collection show's loop: walk
   * `SceneCollection.after` from the last-departed id through gallery order
   * (newest-first, wrapping), skipping entries that fail to decode — the
   * collection is untrusted localStorage, and an ambient show should step
   * past a corrupt save, not die on it. At most `size` hops, so a
   * fully-corrupt collection terminates as null (like an empty one).
   */
  function nextCollectionScene(): {
    id: string;
    snap: SceneSnapshot;
    mode?: SavedSceneMode;
  } | null {
    let cursor = driftLastPlayedId;
    for (let hops = 0; hops < collection.size; hops++) {
      const entry = collection.after(cursor);
      if (!entry) return null;
      const snap = decodeScene(entry.encoded);
      if (snap) return { id: entry.id, snap, mode: entry.mode };
      cursor = entry.id;
    }
    return null;
  }

  // One COLLECTION-sourced drift leg: a gallery load on the show's behalf —
  // the same "replace" checkpoint + morphing applyDecodedSnapshot as
  // loadEncodedScene, stretched over the drift glide. One deliberate
  // difference from a manual load: the camera always auto-fits and CHASES the
  // morph rather than snapping to the entry's saved pose — a hard pose cut
  // every leg would break the ambience the show exists for. Returns whether a
  // leg actually launched: an emptied-out (or fully corrupt) collection
  // reports false, and DriftPolicy.advance ends the show at the leg boundary
  // — like reduced motion does.
  //
  // Every entry plays in the mode it was SAVED from: a tagged entry re-enters
  // its renderer when the terminal cloud lands (the preset-hint path,
  // applyCloudResult) with the scene's own saved flame/solid settings; an
  // untagged entry is a points save and plays as the classic morphing cloud —
  // applyDecodedSnapshot already dropped the view to points, and no hint is
  // armed. A manual mode switch mid-show is a look-around: it survives
  // (switchRenderMode holds the show for the entering render), but the next
  // leg reasserts its own entry's mode.
  function advanceCollectionLeg(): boolean {
    const next = nextCollectionScene();
    // Nothing left to play: just report it. The stop belongs to
    // DriftPolicy.advance, AFTER this leg unwinds — issued from in here it
    // would be swallowed by the policy's own-leg guard, letting an emptied
    // collection's show keep running forever.
    if (!next) return false;
    editSession.beginEdit("replace");
    applyDecodedSnapshot(next.snap, true, "morph", DRIFT_MORPH_MS);
    // Re-arm AFTER applyDecodedSnapshot, which clears the mode hint on
    // every load (a restored document must not trigger a stale preset hint —
    // this is not that: it's the show arming the entry's own display mode).
    if (next.mode) loadHints.armMode(next.mode);
    driftLastPlayedId = next.id;
    return true;
  }

  // Whether each renderer's CURRENT session has met its iteration budget —
  // maintained by noteRenderProgress below and reset by the sessions' own
  // resetProgress deps (which run on every enter), so it can never describe a
  // previous session. Read by onDriftCollection: a show started from INSIDE a
  // converging render (the Collection section is reachable there from the
  // render modes) must hold for that render's completion rather than
  // dwell-and-yank it — and by the flame Save-PNG, which waits for the
  // accumulation it is going to save.
  const renderComplete = {
    flame: false,
    solid: false,
    surface: false,
    glass: false,
  };
  // The same (done, budget) pair as a 0..1 fraction, for the export modal's
  // readout while a Save-PNG waits. Written and cleared in exactly the places
  // renderComplete is, so the two can never describe different sessions.
  const renderCoverage = { flame: 0, solid: 0, surface: 0, glass: 0 };

  // A converging flame/solid render reported progress: record whether its
  // budget is met (a budget raised on a finished render genuinely
  // un-completes it — the worker resumes accumulating), and, when the
  // collection show is HOLDING for this render (switchRenderMode held it on
  // the way in), re-arm the next departure a beat out — "wait for the render
  // to complete, then a second longer". resumeAfter acts only while holding,
  // so ordinary renders, a stopped show, and an already-resumed one are all
  // untouched by stray progress.
  //
  // A timeline playback holding on a render keyframe departs on the same
  // signal — resume() re-arms the schedule with the step's own holdMs as the
  // post-convergence dwell (timeline-player.ts's "Held legs"), and like
  // resumeAfter it no-ops unless holding. The extra renderMode gate is
  // because a timeline hold spans the leg's whole points-mode morph, not just
  // the render (launchTimelineLeg holds at launch): a terminated session's
  // trailing completion event arriving in that window — the exited render's
  // worker posts from a task queue terminate() can't unsend — must not start
  // the departure clock while the step's own render is still converging or
  // yet to enter.
  function noteRenderProgress(
    mode: SavedSceneMode,
    done: number,
    budget: number,
  ): void {
    renderComplete[mode] = done >= budget;
    renderCoverage[mode] = budget > 0 ? Math.min(1, done / budget) : 0;
    if (done >= budget) {
      driftShow.resumeAfter(DRIFT_RENDER_LINGER_MS);
      if (state.renderMode === mode) {
        // A Surface block leg entering its path's program resumes the
        // schedule itself, after its morph; no other signal may.
        if (mode === "surface" && !startEnteredSurfaceLeg(nowMs())) {
          notifyRenderSignal();
          return;
        }
        const wasHolding = timelinePlayer.holding;
        // A dipping leg's arrival is ready: its fade in plays first, and
        // the hold starts when the dip ends (leg-dip.ts).
        const dip = legDip !== null && legDip.mode === mode ? legDip : null;
        if (dip !== null && wasHolding) {
          const now = nowMs();
          dip.clock.markReady(now);
          timelinePlayer.resume(Math.max(0, (dip.clock.endMs() ?? now) - now));
        } else {
          timelinePlayer.resume();
        }
        // A continuous-motion block's entry keyframe just converged (a
        // Surface session's: drew its first frame): its motion starts at the
        // resume instant (the virtual clock's parked reading in an offline
        // export), the hold's first moment. A dipped leg's hold starts at
        // the dip's end, and its motion with it (tickLegDip).
        if (
          pendingMotionBlock !== null &&
          wasHolding &&
          !timelinePlayer.holding
        ) {
          if (dip !== null) dip.activate = true;
          else if (mode === "flame") activateMotionBlock(nowMs());
          else if (mode === "surface") activateSurfaceMotionBlock(nowMs());
        }
      }
    }
    // An offline export parked on this render re-checks on every
    // progress event: a budget-met resume above unparks it (the schedule is
    // re-armed against the parked virtual clock), and a still-converging
    // chunk repaints the canvas so the park is visible.
    notifyRenderSignal();
  }

  // ── Animation timeline ───────────────────────────────────────────────
  // The drift show's DIRECTED counterpart: an authored, persistent sequence of
  // keyframe steps — each a frozen scene document + thumbnail + its own
  // morph/hold timing, and optionally the flame/solid mode it was captured
  // from (timeline.ts) — played back as a chain of the same replace-load
  // morphs a drift leg uses, and optionally recorded to a video clip
  // (onTimelineExport). timeline-player.ts owns WHEN each leg fires (an
  // absolute schedule, so a recorded clip keeps its authored length — with
  // render keyframes excepted: their legs hold the schedule until the render
  // converges, so a clip's length becomes content-dependent, the
  // render-keyframe trade); launchTimelineLeg below owns what a leg does; and
  // a second DriftPolicy instance conducts it with the exact same
  // stop-on-edit / own-leg-guard semantics as the drift show. The two shows
  // are mutually exclusive: each start stops the other, and stopShows() is
  // the one helper every shared "user reached in" chokepoint calls.
  const timeline = new TimelineStore();
  const timelinePlaybackSignature = (): string =>
    JSON.stringify([
      timeline.seed,
      timeline.all().map(({ id, encoded, morphMs, holdMs, mode }) => ({
        id,
        encoded,
        morphMs,
        holdMs,
        mode,
      })),
    ]);
  // nowMs, not performance.now(): an offline export drives the same player
  // on the virtual clock.
  const timelinePlayer = new TimelinePlayer(nowMs);
  let timelinePlaybackMeshRelease: (() => void) | null = null;
  const timelinePolicy = new DriftPolicy({
    show: timelinePlayer,
    reducedMotion: prefersReducedMotion,
    onStopped: (notify) => {
      endLegDip();
      landMotionBlock();
      landSurfaceMotionBlock();
      endMotionBlock();
      timelinePlaybackMeshRelease?.();
      timelinePlaybackMeshRelease = null;
      ui.setTimelineActive(false);
      if (notify) ui.flashToast("Timeline stopped");
      // An OFFLINE export run needs nothing here beyond a park wake: its
      // driver notices the player went inactive, finalizes the partial clip
      // itself, and owns the toast. The wake matters when the stop lands
      // mid-park — a driver awaiting a render signal that will never resume
      // must still learn the run ended.
      if (offlineExport !== null) {
        notifyRenderSignal();
        return;
      }
      // A stopped export run still finalizes its clip: everything recorded
      // up to the stop downloads (an honest partial clip), rather than
      // vanishing with the show.
      if (timelineExporting) {
        timelineExporting = false;
        recorder.stop();
      }
    },
  });

  // Every chokepoint where the user reaches in — applyEdit, time travel and
  // manual gallery loads (applyDecodedSnapshot), the bespoke beginEdit
  // handlers, starting a build replay — must end WHICHEVER show is running;
  // at most one ever is, and each policy no-ops when its own show is idle
  // (or mid-own-leg), so calling both is always safe. The drift/timeline
  // toggles themselves deliberately do NOT use this: each stops its own
  // show silently and the OTHER show with a toast (see the handlers).
  function stopShows(opts?: { notify?: boolean }): void {
    driftPolicy.stop(opts);
    timelinePolicy.stop(opts);
  }

  /**
   * One timeline playback leg: load step `index`'s frozen scene as a
   * replace-load morphing over the step's own `morphMs` — the same
   * "replace" undo checkpoint + morphing applyDecodedSnapshot path as a
   * collection drift leg (advanceCollectionLeg), with two directed
   * differences. The morph seed is pinned from the timeline's stored seed
   * (timeline.ts's legSeed), so every playback run of the same timeline
   * generates the same content stream — the deterministic half of the
   * export. And the camera GLIDES to the step's saved pose over the same
   * duration (CameraTween.glideToPose — the fit flag stays off so the
   * arrival can't fight it): the author's framing IS the shot, where a
   * drift leg deliberately auto-fits instead. A step saved without a pose
   * falls back to exactly the drift leg's fit-and-chase. A step saved from
   * a non-flat system additionally carries its persisted 4D view pose — the
   * rotor orientation and w-slice the author framed — and the 4D view
   * glides onto it the same way (FourDTween, rotor slerp + slice-center
   * lerp over the leg's own duration); the pose is ALSO armed as the
   * pending pose hint so the arrival that lands the replaced request
   * re-applies it exactly, covering both a glide that finished a beat
   * before the cloud landed and one a user gesture cancelled out from under
   * the show. Steps resolve by index at leg time, which is why every
   * timeline EDIT stops a running playback first (see the onTimeline*
   * handlers). Returns false on a vanished or undecodable step (untrusted
   * localStorage), ending the show at the leg boundary like a dried-up
   * collection.
   *
   * A RENDER keyframe — a step tagged with the flame/solid mode it was
   * captured from — additionally re-enters that renderer when the morph's
   * terminal cloud lands (the mode hint, exactly advanceCollectionLeg's
   * re-arm) and self-holds the player's schedule right here at launch: the
   * next departure has no clock until this step's render meets its
   * iteration budget (noteRenderProgress resumes it), with the step's own
   * holdMs serving as the post-convergence dwell (timeline-player.ts's
   * "Held legs"). Holding from launch rather than from the render's entry
   * means no schedule deadline can slip through during the morph or the
   * terminal request's in-flight gap — even a holdMs: 0 render step
   * converges before departing. The render's accumulator seed is pinned
   * too: the pending seed hint carries the leg's own legSeed draw into that
   * session start, so the converged still — not just the morph into it — is
   * identical run to run, residual noise included.
   */
  // ── Continuous-motion blocks ──────────────────────────────────────────
  // A contiguous run of flagged Flame keyframes (timeline.ts's
  // motionLegKind) plays with the automatic view motion running and the
  // legs between them morphing IN FLAME: every frame commits the block's
  // view (block-view.ts: the motion clock's orbit or tumble over a glide
  // between the saved views) and the leg's interpolated system + look
  // to the live flame session in place (the worker's setSystem), reseeded
  // to the block's one seed so residual noise holds still. The offline
  // export awaits each frame's convergence (motion-export's two-phase
  // wait); live playback commits on a throttle and shows whatever has
  // accumulated — the honest cheap preview.

  /** The block's entry leg has launched; the block's motion starts once
   * that keyframe's flame has converged and the schedule resumes. */
  let pendingMotionBlock: { first: number } | null = null;
  interface ActiveMotionBlock {
    segments: MotionSegment[];
    startMs: number;
    nonFlat: boolean;
    view: BlockView;
    seed: number;
    /** The in-flight inside leg, or null during a hold. */
    leg: {
      from: MorphSystem;
      to: MorphSystem;
      look: (t: number) => FlameLook;
      fromSchedule: AppState["schedule"];
      fromDepthLift: AppState["depthLift"];
      startMs: number;
      ms: number;
    } | null;
  }
  let motionBlock: ActiveMotionBlock | null = null;
  /** Set by a block frame's commit; the offline export awaits that frame's
   * convergence before it renders and encodes. */
  let motionBlockFrameAwait = false;
  let motionBlockLastLiveCommitMs = -Infinity;
  /** Live playback commits a block frame at most this often: each commit
   * restarts the accumulation, so a per-rAF commit would never show
   * anything but the first chunk. */
  const MOTION_BLOCK_LIVE_COMMIT_MS = 150;
  /** The look a block leg is blending through, read by the shared-mode
   * tonemap (presentSharedFrame) in place of the document's own settings;
   * null outside a blending leg. */
  let flameLookOverride: FlameLook | null = null;

  /** The flame look a document renders with — the worker `start`'s own
   * palette/tonemap/estimator fields. */
  function flameLookOf(s: AppState): FlameLook {
    return {
      palette: resolvePalette(s.flame.paletteId, s.customPalette),
      exposure: s.flame.exposure,
      gamma: s.flame.gamma,
      vibrancy: s.flame.vibrancy,
      ...(s.flame.highlightPower !== undefined
        ? { highlightPower: s.flame.highlightPower }
        : {}),
      estimatorRadius: s.flame.estimatorRadius,
      estimatorMinimumRadius: s.flame.estimatorMinimumRadius,
      estimatorCurve: s.flame.estimatorCurve,
    };
  }

  /** True from a 4D block's first glide until the next 4D cloud lands: the
   * view may sit on a slice plane the landed cloud does not reach, its
   * system being the block's entry keyframe's (see pushSurface4View). */
  let sliceOutgrewCloud = false;

  /** A starting block's view, at rest where its entry leg left it. */
  function createBlockView(fourD: boolean): BlockView {
    return new BlockView(
      orbit,
      fourD
        ? {
            view: fourDView,
            support: (pair) => scene.fourDWSupport(rotorMatrix(pair)),
          }
        : null,
    );
  }

  /** An inside leg starts: ease the block's view to the arriving
   * keyframe's saved one. Any classic glide still running gives way. */
  function glideBlockView(view: BlockView, saved: SavedBlockView): void {
    cameraTween.cancel();
    fourDTween.cancel();
    view.glideTo(saved);
    if (view.baseRotor !== null) sliceOutgrewCloud = true;
  }

  /** Place the block's view (BlockView.advance) and push what follows it
   * to the scene: the camera, the zoom readout and its Surface detail
   * depth when the lens moved, and in 4D the rotor the slice fraction is
   * read against, which is the one WITHOUT the tumble, so a saved plane
   * keeps meaning the same fraction while the tumble runs. */
  function advanceBlockView(
    view: BlockView,
    distance: number,
    t: number,
  ): void {
    const { fov, infiniteZoom } = orbit;
    const landedFourD = view.advance(distance, t);
    if (orbit.fov !== fov || orbit.infiniteZoom !== infiniteZoom) {
      syncContinuousZoomUi();
    }
    if (view.baseRotor !== null) scene.setRot4(rotorMatrix(view.baseRotor));
    scene.applyCamera(orbit);
    if (landedFourD) syncFourDSliceUi();
  }

  function endMotionBlock(): void {
    pendingMotionBlock = null;
    motionBlock = null;
    motionBlockFrameAwait = false;
    motionBlockLastLiveCommitMs = -Infinity;
    flameLookOverride = null;
    surfaceMotionBlock = null;
    surfaceMotionBlockLastSwapMs = -Infinity;
    surfaceMotionBlockLastSwap = null;
    surfaceMotionBlockWebglDe = null;
    surfaceEntrySystem = null;
  }

  /** Playback ended (stopped, or ran out) with a Flame leg in flight:
   * commit its arrival, system, look and saved view, so the flame left
   * converging is the document's. The caller ends the block next. */
  function landMotionBlock(): void {
    const block = motionBlock;
    if (block === null || block.leg === null) return;
    const now = nowMs();
    if (state.renderMode === "flame" && activeFlameNonFlat === block.nonFlat) {
      commitMotionBlockFrame(block, now, 1);
    } else {
      advanceBlockView(
        block.view,
        motionDistance(block.segments, now - block.startMs),
        1,
      );
    }
  }

  /** Playback ended (stopped, or ran out): land the Surface block's leg on
   * its arrival and restore the grid its retargets dropped. The caller
   * ends the block next. */
  function landSurfaceMotionBlock(): void {
    finishSurfaceMotionLeg();
    restoreSurfaceGridAfterBlock();
  }

  /**
   * Playback stopped with a Surface block's session still live: if its last
   * swap retargeted the WebGL 3D tracer, request the grid that retarget
   * dropped, for the system now installed, so the settle and every later
   * frame march gridded again. Compute has no grid, and 4D and the forward
   * kinds carry none. Called after the stopped leg has landed
   * (finishSurfaceMotionLeg) and before the block's state is cleared.
   */
  function restoreSurfaceGridAfterBlock(): void {
    const block = surfaceMotionBlock;
    const de = surfaceMotionBlockWebglDe;
    if (block === null || de === null) return;
    if (
      state.renderMode !== "surface" ||
      surfaceCompileToken !== block.sessionToken ||
      surfaceComputeRenderer !== null
    ) {
      return;
    }
    // A block admits no tiling (surfaceLegLaunch), so the session is
    // untiled.
    requestSurfaceGridFor(de, false);
  }

  /** The block's entry keyframe converged and the schedule resumed: start
   * the motion clock from the pose that keyframe glided to, reseeding every
   * later frame to the seed its converged still was drawn with. */
  function activateMotionBlock(now: number): void {
    const pending = pendingMotionBlock;
    pendingMotionBlock = null;
    if (pending === null || activeFlameSeed === null) return;
    motionBlock = {
      segments: blockSegments(timeline.all(), pending.first),
      startMs: now,
      nonFlat: activeFlameNonFlat,
      view: createBlockView(activeFlameNonFlat),
      seed: activeFlameSeed,
      leg: null,
    };
    motionBlockLastLiveCommitMs = -Infinity;
  }

  /**
   * Whether the arriving document can morph inside the live flame session
   * by setSystem alone: same dimension, tiling, mesh assets and balloon as
   * the session was started with. Anything else re-enters the render — the
   * leg plays classically and the block restarts its motion from there.
   */
  function canMorphInBlock(next: AppState): boolean {
    // No first-frame check: every block commit restarts the accumulation
    // and so clears it; the worker itself ignores setSystem without a
    // session.
    if (motionBlock === null || state.renderMode !== "flame") return false;
    if (systemIsNonFlat(next) !== activeFlameNonFlat) return false;
    if (viewIs4D !== activeFlameNonFlat) return false;
    if (
      JSON.stringify(next.tiling ?? null) !==
      JSON.stringify(state.tiling ?? null)
    ) {
      return false;
    }
    if (next.balloonEcho !== state.balloonEcho) return false;
    const ids = (s: AppState): string =>
      JSON.stringify([...sceneCustomMeshIds(toSnapshot(s))].sort());
    return ids(next) === ids(state);
  }

  /** An inside leg: adopt the arriving document now (a classic leg's own
   * stance — the document jumps, the display morphs) and let the block's
   * per-frame commit blend system, look and view across `morphMs`. No
   * Points morph, no render exit, no hold. */
  function launchMotionBlockLeg(
    next: AppState,
    saved: SavedBlockView,
    morphMs: number,
  ): void {
    const block = motionBlock;
    if (block === null) return;
    editSession.beginEdit("replace");
    const from = currentMorphSystem();
    const fromLook = flameLookOf(state);
    const fromSchedule = state.schedule;
    const fromDepthLift = state.depthLift;
    state = next;
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
    dropStaleSelection();
    startBackgroundMorph(morphMs);
    block.leg = {
      from,
      to: currentMorphSystem(),
      look: flameLookMorph(fromLook, flameLookOf(state)),
      fromSchedule,
      fromDepthLift,
      startMs: nowMs(),
      ms: morphMs,
    };
    glideBlockView(block.view, saved);
    refreshUi();
  }

  /** One Flame block frame, polled from tickLogic: live playback throttles
   * commits, the offline export commits every frame and awaits its
   * convergence. */
  function tickMotionBlock(now: number): void {
    const block = motionBlock;
    if (block === null) return;
    if (
      !timelinePlayer.active ||
      state.renderMode !== "flame" ||
      activeFlameNonFlat !== block.nonFlat
    ) {
      landMotionBlock();
      endMotionBlock();
      return;
    }
    const leg = block.leg;
    const t = leg === null ? 0 : leg.ms > 0 ? (now - leg.startMs) / leg.ms : 1;
    if (
      offlineExport === null &&
      t < 1 &&
      now - motionBlockLastLiveCommitMs < MOTION_BLOCK_LIVE_COMMIT_MS
    ) {
      return;
    }
    motionBlockLastLiveCommitMs = now;
    commitMotionBlockFrame(block, now, t);
  }

  /**
   * One block frame: the block's view and, with a leg in flight at
   * progress `t`, its interpolated system/look (1 lands it), committed to
   * the flame session as an in-place restart.
   */
  function commitMotionBlockFrame(
    block: ActiveMotionBlock,
    now: number,
    t: number,
  ): void {
    let system = currentMorphSystem();
    let look = flameLookOf(state);
    let schedule = state.schedule ?? null;
    let depthLift = state.depthLift ?? null;
    const eased = smoothstep(t);
    const leg = block.leg;
    if (leg !== null) {
      system = lerpSystem(leg.from, leg.to, eased);
      look = leg.look(eased);
      if (eased < 0.5) {
        schedule = leg.fromSchedule ?? null;
        depthLift = leg.fromDepthLift ?? null;
      }
      if (t >= 1) block.leg = null;
    }
    flameLookOverride = block.leg !== null ? look : null;
    // The view rides the SAME setSystem restart (one restart per frame, so
    // no stale budget-met chunk from a separate view restart can satisfy
    // the export's frame wait). A 4D frame moves both halves of it: the
    // rotor and slice, and the orbit camera that looks at them.
    advanceBlockView(
      block.view,
      motionDistance(block.segments, now - block.startMs),
      eased,
    );
    flameSession.post({
      type: "setSystem",
      projection: scene.flameProjectionMatrix(),
      ...(block.nonFlat ? { fourDView: fourDWorkerView() } : {}),
      transforms: system.transforms,
      finalTransform: system.finalTransform,
      order: system.symmetry.order,
      plane: system.symmetry.plane,
      ...(system.symmetry.twist !== undefined
        ? { twist: system.symmetry.twist }
        : {}),
      // A kaleidoscope change crossfades through the leg's blend (morph.ts's
      // symmetry rule), exactly as the Points morph shows it.
      ...(system.symmetry.blend !== undefined
        ? { blend: system.symmetry.blend }
        : {}),
      schedule,
      depthLift,
      ...(block.nonFlat
        ? {
            fourD: {
              transforms4: system.transforms.map(toTransform4),
              finalTransform4: system.finalTransform
                ? toTransform4(system.finalTransform)
                : null,
            },
          }
        : {}),
      look,
      seed: block.seed,
    });
    motionBlockFrameAwait = true;
  }

  // ── Continuous-motion Surface blocks ──────────────────────────────────
  // The Flame blocks' Surface twin. The entry leg plays classically and
  // holds until the Surface session's first frame; the motion clock then
  // starts (the 3D orbit, or the 4D tumble pushed to the slice tracer) and
  // runs through every hold, over the view easing from keyframe to keyframe
  // (block-view.ts). Each inside leg morphs IN the live session:
  // a swap builds the eased lerpSystem sample's frame the way the session's
  // entry builds its own (surface-block-frame.ts), installs it in place
  // (the compute renderer's setSystem beside the scene's placement-only
  // retarget, or the WebGL tracers' retarget), glides the floor, balloon and
  // focus ball between the endpoints' balls (surface-block-leg.ts) and
  // blends the look (surface-look-morph.ts). Live playback swaps on the
  // Flame blocks' throttle and lets the preview tier trace in between; the
  // offline export swaps every frame, and its renderFrame forces the
  // full-quality trace (the force-frame memo keys the swap's revision). A
  // leg the admission refuses plays classically and restarts the motion at
  // its arrival, and so does a frame an engine refuses mid-leg, by
  // re-entering the session on the arrival.

  interface ActiveSurfaceMotionBlock {
    segments: MotionSegment[];
    startMs: number;
    /** The session the block swaps into: surfaceCompileToken at activation.
     * Any re-entry ends the block. */
    sessionToken: number;
    view: BlockView;
    /** What the session's entry fixed, or null when its kind cannot swap
     * in place (the baked subject blocks): the motion still plays. */
    session: SurfaceBlockSession | null;
    /** The ball the session sits under between legs: the entry keyframe's,
     * priced by the first leg, then each leg's arrival's. */
    ball: SurfaceBall | null;
    /** The in-flight inside leg, or null during a hold. */
    leg: SurfaceMotionLeg | null;
  }
  interface SurfaceMotionLeg {
    from: MorphSystem;
    to: MorphSystem;
    /** The set-admissible path the leg draws between the keyframes, or
     * null for the classic one (surface-block-leg.ts). */
    path: SetAdmissibleEnds | null;
    /** What the leg draws at its start: `from` on a leg swapped into the
     * live session, the path's entry end (surfaceBlockLegEntryEnd) on one
     * that re-entered its session there. */
    departure: MorphSystem;
    /** Set while the leg waits for the session it entered to draw its
     * first frame (the clock reading the entry began at); the leg's clock
     * and the block's motion start there. Null on a swapped leg. */
    entering: { sinceMs: number } | null;
    fromBall: SurfaceBall;
    toBall: SurfaceBall;
    look: (t: number) => SurfaceLook;
    /** The arriving keyframe's timeline index. */
    arrival: number;
    startMs: number;
    ms: number;
  }
  /** An admitted inside leg: the balls it glides between, the path it
   * draws, and, when the live session's program cannot draw that path, why
   * (the leg then enters its session on the path's program). */
  interface SurfaceMotionLegAdmission {
    fromBall: SurfaceBall;
    toBall: SurfaceBall;
    path: SetAdmissibleEnds | null;
    enter: string | null;
  }
  let surfaceMotionBlock: ActiveSurfaceMotionBlock | null = null;
  /** The legs' keyframe frames: a leg's arrival is the next one's
   * departure, so each keyframe of a block is built once. */
  const surfaceLegEndFrames = new SurfaceLegFrames(4);
  let surfaceMotionBlockLastSwapMs = -Infinity;
  /** Accepted swaps over the page's life: the ?surfacestate probe's
   * evidence that a leg morphed in place. */
  let surfaceMotionBlockSwaps = 0;
  /** The running block's last accepted swap: the blend it sampled and the
   * system it installed, for the ?surfacestate probe's landing row (a leg's
   * last swap samples blend 1 on the arrival document's own system). Reset
   * when a block starts or ends. */
  let surfaceMotionBlockLastSwap: {
    blend: number;
    system: MorphSystem;
  } | null = null;
  /** The 3D system the running block's last swap retargeted the WebGL
   * tracer to, or null when that swap went elsewhere (compute, 4D, a
   * forward kind) or none has happened: what
   * {@link restoreSurfaceGridAfterBlock} builds the grid for. */
  let surfaceMotionBlockWebglDe: SurfaceDE | null = null;
  /** The ramps a leg last pushed, by identity: a look sample keeps an
   * unchanged ramp's array, so only a blending ramp uploads per swap.
   * Reset per leg (undefined = nothing pushed yet). */
  let surfaceMotionBlockLUT: Float32Array | null | undefined;
  let surfaceMotionBlockBalloonLUT: Float32Array | null | undefined;
  /** Legs over the page's life that re-entered their session on the set
   * path's program and then morphed in place: the ?surfacestate probe's
   * evidence for a fold-appearing leg. */
  let surfaceMotionBlockEntries = 0;
  /** The system a Surface session entry draws in place of the document's,
   * or null: an entering leg's departure (SurfaceMotionLeg.departure),
   * while the document already holds the leg's arrival. Read by every
   * entry until that leg's session draws its first frame, so a compute
   * fallback re-entry still draws the departure; cleared there and
   * whenever the block ends. */
  let surfaceEntrySystem: MorphSystem | null = null;

  /** The block's entry keyframe drew its first Surface frame and the
   * schedule resumed: start the motion clock from the view that keyframe
   * glided to. */
  function activateSurfaceMotionBlock(now: number): void {
    const pending = pendingMotionBlock;
    pendingMotionBlock = null;
    if (pending === null) return;
    const kind = surfaceSessionBlockKind;
    surfaceMotionBlock = {
      segments: blockSegments(timeline.all(), pending.first),
      startMs: now,
      sessionToken: surfaceCompileToken,
      view: createBlockView(surfaceSessionIs4D),
      session: kind === null ? null : surfaceBlockSessionOf(kind, state),
      ball: null,
      leg: null,
    };
    surfaceMotionBlockLastSwapMs = -Infinity;
    surfaceMotionBlockLastSwap = null;
    surfaceMotionBlockWebglDe = null;
  }

  // ── The dip: a block leg that cannot morph in place ─────────────────
  // leg-dip.ts owns the look and its clock: the departure's held frame
  // fades to the backdrop, the arrival enters its render out of sight, and
  // the backdrop fades away over it. scene.ts lays the veil over every
  // canvas paint. The leg itself is a cut behind it (launchTimelineLeg);
  // the arrival's readiness is its render's completion signal
  // (noteRenderProgress), and the block's motion and hold start at the
  // dip's end.

  /** The dipping leg, or null: its clock, the render mode its arrival
   * enters, and whether the arrival's block motion waits on its end. */
  let legDip: {
    clock: LegDip;
    mode: "surface" | "flame";
    activate: boolean;
  } | null = null;

  /** Present the departure's frame again and hold it as the dip's still,
   * in this one task (scene.captureVeilStill). False when nothing of it
   * has drawn yet: the dip then starts on the bare backdrop. */
  function holdLegDipStill(): boolean {
    let presented = false;
    if (surfaceActive()) presented = scene.presentSurfaceComposite();
    else if (state.renderMode === "flame" && flameSession.hasFirstFrame) {
      scene.renderFlame();
      presented = true;
    }
    return presented && scene.captureVeilStill();
  }

  function beginLegDip(mode: "surface" | "flame", ms: number): void {
    endLegDip();
    const held = holdLegDipStill();
    const clock = new LegDip(nowMs(), ms);
    legDip = { clock, mode, activate: false };
    scene.setVeil(held ? clock.veil(clock.startMs) : { still: 0, alpha: 1 });
  }

  function endLegDip(): void {
    if (legDip === null) return;
    legDip = null;
    scene.setVeil(null);
  }

  /** One frame of a dip, polled from tickLogic before the timeline. */
  function tickLegDip(now: number): void {
    const dip = legDip;
    if (dip === null) return;
    if (!timelinePlayer.active) {
      endLegDip();
      return;
    }
    // The arrival's render went away before it was ready (Back, a session
    // error): no signal is coming, so fade in over what is there. The
    // hold-in-points resume in tickRender restarts the schedule.
    if (
      !dip.clock.ready &&
      state.renderMode !== dip.mode &&
      loadHints.mode === null &&
      !surfaceEntryPending()
    ) {
      dip.clock.markReady(now);
    }
    const end = dip.clock.endMs();
    if (end !== null && now >= end) {
      endLegDip();
      // The hold's first moment, exactly: the export's motion clock must
      // not depend on which frame noticed the end.
      if (dip.activate && pendingMotionBlock !== null) {
        if (dip.mode === "flame") activateMotionBlock(end);
        else activateSurfaceMotionBlock(end);
      }
      return;
    }
    scene.setVeil(dip.clock.veil(now));
  }

  /** Why the live session's program cannot draw `path`'s between-samples,
   * or null: `surface-leg-verdict.ts`'s injected path check. They all share
   * one map structure, so one frame answers for the leg: the WebGL tracer's
   * variant predicate, or the compute renderer's `systemMismatch`, neither
   * touching the session. A `program` refusal is one a session entered on
   * the path's own program answers; an `estimator` one no session does. */
  function surfaceBlockPathProgramRefusal(
    session: SurfaceBlockSession,
    from: MorphSystem,
    to: MorphSystem,
    path: SetAdmissibleEnds,
  ): SurfaceLegPathProgram {
    let frame: SurfaceBlockFrame;
    try {
      frame = buildSurfaceBlockFrame(
        session,
        surfaceBlockLegSystem(from, to, path, 0.5),
      );
    } catch (error) {
      return {
        estimator: error instanceof Error ? error.message : String(error),
      };
    }
    const renderer = surfaceComputeRenderer;
    const built = frame.built;
    const mismatch =
      renderer !== null
        ? renderer.systemMismatch(surfaceBlockComputeSystem(session, frame))
        : built.kind === "ifs" || built.kind === "ifs4"
          ? scene.surfaceRetargetMismatch(built)
          : null;
    return mismatch === null ? null : { program: mismatch };
  }

  /** The balls an inside leg into `next` glides between and the path it
   * draws, or why the leg cannot morph in the live session: the launch
   * admission `surface-leg-verdict.ts` owns, which the Timeline panel's
   * verdict runs too, given this session, its installed wire and its
   * engine. The engines' compiled-program check runs once, and only on a
   * set path: a neutral fold added to a fold-free end changes the descent's
   * program, which no retarget makes, so that leg ENTERS: it re-enters the
   * session once on the path's departure end, which draws the departure's
   * set by the path's program, and morphs in place from there. Otherwise it
   * is not run here: it costs a frame build per sample, and an engine that
   * refuses a frame mid-leg leaves its session untouched for the re-entry
   * fallback. */
  function admitSurfaceMotionLeg(
    next: AppState,
  ): SurfaceMotionLegAdmission | { refusal: string } {
    const block = surfaceMotionBlock;
    if (block === null || state.renderMode !== "surface") {
      return { refusal: "no Surface block is running" };
    }
    if (surfaceCompileToken !== block.sessionToken) {
      return { refusal: "the Surface session was re-entered" };
    }
    const from = state;
    const launch = surfaceLegLaunch(from, next, {
      computeAvailable: surfaceComputeAvailable(),
      engine: () => (surfaceComputeRenderer === null ? "webgl" : "compute"),
      session: block.session,
      // The last leg's arrival is this one's departure: one build.
      endFrame: (session, end) =>
        surfaceLegEndFrames.end(
          session,
          morphSystemOf(end === "departure" ? from : next),
        ),
      liveMaterials: () => scene.surfaceSessionMaterials,
      pathProgram: (session, _departure, path) =>
        surfaceBlockPathProgramRefusal(
          session,
          surfaceLegEndOf(from),
          surfaceLegEndOf(next),
          path,
        ),
    });
    if (!launch.admitted) return { refusal: launch.refusal.reason };
    // The departure: the ball the session sits under now. The first leg
    // prices the entry keyframe's; later legs inherit the previous
    // arrival's, in flight or landed.
    const fromBall =
      block.leg?.toBall ??
      block.ball ??
      surfaceBlockEntryBall(launch.departure.built);
    return {
      fromBall,
      toBall: surfaceBlockEntryBall(launch.arrival.built),
      path: launch.path,
      enter: launch.enter,
    };
  }

  /** An inside leg: adopt the arriving document now (the Flame blocks'
   * stance) and let the block's swaps morph the session across `morphMs`,
   * its view easing to the `saved` one. No Points morph. A swapped leg has
   * no session entry and no hold; an entering one re-enters the session
   * once on its departure end and holds the schedule until that session's
   * first frame (startEnteredSurfaceLeg), the motion paused with it. */
  function launchSurfaceBlockLeg(
    next: AppState,
    admitted: SurfaceMotionLegAdmission,
    saved: SavedBlockView,
    morphMs: number,
    arrival: number,
  ): void {
    const block = surfaceMotionBlock;
    if (block === null) return;
    editSession.beginEdit("replace");
    const from = currentMorphSystem();
    const fromLook = surfaceLookOf(state, surfaceComputeAvailable());
    state = next;
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
    dropStaleSelection();
    startBackgroundMorph(morphMs);
    // A retarget drops the grid and refuses every build until the next
    // install, so an entry build still in flight would only make the
    // export's grid settle wait for a result that is thrown away.
    surfaceGrid.cancel();
    block.ball = admitted.fromBall;
    const path = admitted.path;
    const entering = admitted.enter !== null;
    const now = nowMs();
    const leg: SurfaceMotionLeg = {
      from,
      to: currentMorphSystem(),
      path,
      departure:
        entering && path !== null ? surfaceBlockLegEntryEnd(from, path) : from,
      entering: entering ? { sinceMs: now } : null,
      fromBall: admitted.fromBall,
      toBall: admitted.toBall,
      look: surfaceLookMorph(
        fromLook,
        surfaceLookOf(state, surfaceComputeAvailable()),
        [admitted.fromBall.center, admitted.toBall.center],
      ),
      arrival,
      startMs: now,
      ms: morphMs,
    };
    block.leg = leg;
    glideBlockView(block.view, saved);
    surfaceMotionBlockLUT = undefined;
    surfaceMotionBlockBalloonLUT = undefined;
    refreshUi();
    if (!entering) return;
    console.info(
      `Timeline: continuous-motion Surface leg enters ${path === null ? "WebGPU" : "its path's program"}, then morphs in place (${admitted.enter ?? ""}).`,
    );
    surfaceEntrySystem = leg.departure;
    timelinePlayer.hold();
    // The block's motion owns the view; the entry keeps the camera.
    preserveSurfaceCameraOnNextEntry = true;
    syncSurfaceSettleSamples();
    enterSurfaceSession();
  }

  /**
   * The session an entering leg re-entered drew its first frame: move the
   * block onto that session, re-anchor the block's motion over the entry's
   * hold, start the leg's clock, and resume the schedule after the leg's
   * morph. The leg's first swap lands here, before the frame presents:
   * the entry drew the document's look, which is the arrival's, and the
   * slot palette of the path's own map count. That frame is the leg's
   * first (an export encodes it without another tick), so its swap is the
   * leg's t = 0 one. Returns false when the signal is not that session's
   * (the replaced session's late completion), or when that swap refused
   * and re-entered on the arrival: the caller must not resume then.
   */
  function startEnteredSurfaceLeg(now: number): boolean {
    const block = surfaceMotionBlock;
    const leg = block?.leg ?? null;
    if (block === null || leg === null || leg.entering === null) return true;
    if (
      surfaceCompileToken === block.sessionToken ||
      !surfaceSession.hasFirstFrame
    ) {
      return false;
    }
    block.startMs += now - leg.entering.sinceMs;
    leg.entering = null;
    leg.startMs = now;
    surfaceEntrySystem = null;
    block.sessionToken = surfaceCompileToken;
    const kind = surfaceSessionBlockKind;
    block.session = kind === null ? null : surfaceBlockSessionOf(kind, state);
    timelinePlayer.resume(leg.ms);
    surfaceMotionBlockLastSwapMs = now;
    const refused = swapSurfaceBlockFrame(block, leg, 0);
    if (refused !== null) {
      reenterSurfaceMotionLeg(leg, refused);
      return false;
    }
    surfaceMotionBlockEntries++;
    return true;
  }

  /** Push one look sample through the setters the session's entry and the
   * panel's effects use. A ramp uploads only when its array changed. */
  function applySurfaceBlockLook(look: SurfaceLook): void {
    scene.setSurfaceParams(look.surface);
    // After the rig, whose own field cannot say a curve is half faded in.
    scene.setSurfaceExposure(look.exposure);
    scene.setSurfaceRealLightShare(look.realLight, look.ordinaryBlur);
    if (look.colorLUT !== null && look.colorLUT !== surfaceMotionBlockLUT) {
      surfaceMotionBlockLUT = look.colorLUT;
      scene.setSurfaceColorLUT(look.colorLUT);
    }
    scene.setFogDensity(look.fogDensity);
    scene.setFogTint(look.fogTint, look.fogTintStrength);
    scene.setSurfaceBalloonRadius(look.balloonRadius);
    scene.setBalloonTint(look.balloonTint, look.balloonTintStrength);
    // The balloon's own ramp, pushed only where the balloon is on: the
    // restore's rule (syncBalloonPaletteToScene).
    if (state.balloonEcho && look.balloonLUT !== surfaceMotionBlockBalloonLUT) {
      surfaceMotionBlockBalloonLUT = look.balloonLUT;
      scene.setBalloonPalette(look.balloonLUT);
    }
  }

  /** The WebGL tracers' in-place retarget for a frame. */
  function retargetSurfaceBlockWebgl(
    session: SurfaceBlockSession,
    frame: SurfaceBlockFrame,
  ): string | null {
    const built = frame.built;
    switch (built.kind) {
      case "ifs":
        return scene.retargetSurfaceSystem(
          built.de,
          frame.colors,
          frame.trapIndices,
        );
      case "ifs4":
        return scene.retargetSurfaceSystem4(
          built.de,
          frame.colors,
          frame.trapIndices,
        );
      case "escape":
        return scene.retargetEscapeSystem(
          built.de,
          frame.colors[0],
          session.shapeTrap,
        );
      case "bulb":
        return scene.retargetBulbSystem(
          built.de,
          frame.colors[0],
          session.shapeTrap,
        );
      case "menger":
        return scene.retargetMengerSystem(built.de, frame.colors[0]);
      case "escape4":
        return "the 4D escape chain has no WebGL tracer";
      case "menger4":
        return "the 4D Menger carve has no WebGL tracer";
    }
  }

  /**
   * Swap the leg's frame at eased `t` into the live session: the blended
   * system, its slot wire, the leg's placement and the look. Returns why an
   * engine refused it, or null. A refusal leaves the session on the
   * previous frame (both engines refuse before they write).
   */
  function swapSurfaceBlockFrame(
    block: ActiveSurfaceMotionBlock,
    leg: SurfaceMotionLeg,
    t: number,
  ): string | null {
    const session = block.session;
    if (session === null) {
      return "the live session cannot swap its system in place";
    }
    let system: MorphSystem;
    let frame: SurfaceBlockFrame;
    try {
      const path = leg.path;
      system = surfaceBlockLegSystem(leg.departure, leg.to, path, t);
      // The ends are the keyframes' own systems, shaded as their own; a
      // set path's between-samples blend the two palettes per slot, and so
      // does an entered leg's start, the path's own system wearing the
      // departure's palette.
      const shadeBlend =
        path !== null && t < 1 && (t > 0 || leg.departure !== leg.from);
      frame = buildSurfaceBlockFrame(
        session,
        system,
        session.kind === "ifs"
          ? surfaceLegPlacementCenter(leg.fromBall, leg.toBall, t)
          : null,
        shadeBlend && path !== null
          ? { from: leg.from, to: leg.to, path, t: Math.max(0, t) }
          : null,
      );
    } catch (error) {
      return `the estimator refused a frame (${error instanceof Error ? error.message : String(error)})`;
    }
    const gates = surfaceBlockMaterialsRefusal(
      scene.surfaceSessionMaterials,
      frame.materials,
    );
    if (gates !== null) return gates;
    const renderer = surfaceComputeRenderer;
    const refused =
      renderer !== null
        ? (renderer.setSystem(surfaceBlockComputeSystem(session, frame)) ??
          scene.retargetSurfaceComputeSystem(frame.built))
        : retargetSurfaceBlockWebgl(session, frame);
    if (refused !== null) return refused;
    scene.setSurfaceMaterials(frame.materials);
    scene.setSurfaceLegPlacement(
      surfaceLegPlacementBall(leg.fromBall, leg.toBall, frame.ball, t),
    );
    applySurfaceBlockLook(leg.look(t));
    surfaceMotionBlockSwaps++;
    surfaceMotionBlockLastSwap = { blend: t, system };
    surfaceMotionBlockWebglDe =
      renderer === null && frame.built.kind === "ifs" ? frame.built.de : null;
    return null;
  }

  /** Place the block's view at `now`, its leg's glide at eased `t`. A leg
   * still entering its session holds the block's motion at the instant the
   * entry began. */
  function advanceSurfaceBlockView(
    block: ActiveSurfaceMotionBlock,
    now: number,
    t: number,
  ): void {
    advanceBlockView(
      block.view,
      motionDistance(
        block.segments,
        (block.leg?.entering?.sinceMs ?? now) - block.startMs,
      ),
      t,
    );
    // Pushed here, not left to tickRender: the export's compute force
    // frame assembles its spec before tickRender runs.
    if (surfaceSessionIs4D) pushSurface4View();
  }

  /** An engine refused a frame mid-leg: land the arrival's look and saved
   * view, re-enter the session on the arrival the document already holds,
   * and restart the block's motion from there once its first frame draws. */
  function reenterSurfaceMotionLeg(leg: SurfaceMotionLeg, why: string): void {
    console.info(
      `Timeline: continuous-motion Surface leg re-enters the render mid-leg (${why}).`,
    );
    applySurfaceBlockLook(leg.look(1));
    if (surfaceMotionBlock !== null) {
      advanceSurfaceBlockView(surfaceMotionBlock, nowMs(), 1);
    }
    endMotionBlock();
    pendingMotionBlock = { first: leg.arrival };
    timelinePlayer.hold();
    syncSurfaceSettleSamples();
    enterSurfaceSession();
  }

  /** The block is ending with a leg in flight (a stop, or the run's end
   * landing before the leg's last swap): install the arrival the document
   * already holds and land on its saved view, so the frame left on screen
   * is the document's. */
  function finishSurfaceMotionLeg(): void {
    const block = surfaceMotionBlock;
    const leg = block?.leg ?? null;
    if (block === null || leg === null) return;
    advanceSurfaceBlockView(block, nowMs(), 1);
    block.leg = null;
    if (leg.entering !== null) {
      // Every re-entry below installs afresh and requests its own grid.
      surfaceMotionBlockWebglDe = null;
      // Its session is entering on the departure: enter the arrival the
      // document holds instead.
      surfaceEntrySystem = null;
      if (state.renderMode !== "surface") return;
      console.info(
        "Timeline: the stopped Surface leg re-enters the render on its arrival (its entry had not drawn).",
      );
      syncSurfaceSettleSamples();
      enterSurfaceSession();
      return;
    }
    if (
      state.renderMode !== "surface" ||
      surfaceCompileToken !== block.sessionToken
    ) {
      return;
    }
    const refused = swapSurfaceBlockFrame(block, leg, 1);
    if (refused === null) return;
    surfaceMotionBlockWebglDe = null;
    console.info(
      `Timeline: the stopped Surface leg re-enters the render on its arrival (${refused}).`,
    );
    applySurfaceBlockLook(leg.look(1));
    syncSurfaceSettleSamples();
    enterSurfaceSession();
  }

  /** Whether the system the block last swapped in is still to be shown. A
   * swap cancels the frame in flight, so on a device whose previews outlast
   * the live throttle (faded maps take several passes each) swapping on the
   * clock alone drew nothing for a whole leg. A compute preview of it ends the
   * wait early, as quick as real light's are. */
  function surfaceBlockSwapUndrawn(now: number): boolean {
    const renderer = surfaceComputeRenderer;
    if (surfaceComputeShowsTarget(renderer)) return false;
    return (
      now - surfaceMotionBlockLastSwapMs < MOTION_BLOCK_LIVE_COMMIT_MS ||
      (renderer !== null && surfaceComputePreviewFlight)
    );
  }

  /** Whether a compute preview has shown the system the session has now. */
  function surfaceComputeShowsTarget(
    renderer: SurfaceComputeRenderer | null,
  ): boolean {
    return (
      renderer !== null &&
      surfaceComputePreviewRevision === renderer.targetRevision
    );
  }

  /** Whether the next tick swaps in another step of a live leg. A preview
   * begun now would be thrown away, and in real light the kept light with it. */
  function surfaceBlockSwapDue(): boolean {
    return (
      surfaceMotionBlock?.leg?.entering === null &&
      offlineExport === null &&
      surfaceComputeShowsTarget(surfaceComputeRenderer)
    );
  }

  /**
   * One Surface block frame, polled from tickLogic: the motion clock's view
   * every frame, and the leg's swap once the last is shown (every frame in
   * the offline export, whose renderFrame then forces the full trace).
   */
  function tickSurfaceMotionBlock(now: number): void {
    const block = surfaceMotionBlock;
    if (block === null) return;
    if (!timelinePlayer.active) {
      landSurfaceMotionBlock();
      endMotionBlock();
      return;
    }
    // An entering leg's session token moves under it by design; its motion
    // holds at the entry's instant until the entered session's first frame
    // (startEnteredSurfaceLeg), which re-anchors the clock past the hold.
    const entering = block.leg?.entering ?? null;
    if (
      state.renderMode !== "surface" ||
      (entering === null && surfaceCompileToken !== block.sessionToken)
    ) {
      // The session went away under the block. A leg in flight had already
      // adopted its arrival's document: leave that keyframe's view on it.
      if (block.leg !== null) advanceSurfaceBlockView(block, now, 1);
      endMotionBlock();
      return;
    }
    const leg = block.leg;
    const t =
      leg === null || entering !== null
        ? 0
        : leg.ms > 0
          ? (now - leg.startMs) / leg.ms
          : 1;
    advanceSurfaceBlockView(block, now, smoothstep(t));
    if (leg === null || entering !== null) return;
    const legDone = t >= 1;
    if (offlineExport === null && !legDone && surfaceBlockSwapUndrawn(now))
      return;
    surfaceMotionBlockLastSwapMs = now;
    const refused = swapSurfaceBlockFrame(block, leg, smoothstep(t));
    if (refused !== null) {
      reenterSurfaceMotionLeg(leg, refused);
      return;
    }
    if (legDone) {
      block.ball = leg.toBall;
      block.leg = null;
    }
  }

  function launchTimelineLeg(index: number): boolean {
    const steps = timeline.all();
    const step = steps[index];
    if (!step) return false;
    const snap = decodeScene(step.encoded);
    if (!snap) return false;
    const motion = motionLegKind(steps, index);
    // The playback's own timing for this leg, not the stored one: the first
    // step is a CUT (zero here), so the clip opens on the keyframe itself
    // instead of morphing in from whatever the editor held (timeline.ts's
    // playbackTimings).
    const legMs = playbackTimings(steps)[index].morphMs;
    let dip = false;
    if (motion === "inside") {
      const next = fromSnapshot(snap, state);
      const saved: SavedBlockView = { camera: snap.camera, fourD: snap.fourD };
      // A block is one render mode's run, so the arriving step's mode says
      // which player the leg belongs to.
      if (step.mode === "surface") {
        const admitted = admitSurfaceMotionLeg(next);
        if (!("refusal" in admitted)) {
          launchSurfaceBlockLeg(next, admitted, saved, step.morphMs, index);
          return true;
        }
        // Not drawable in place (see admitSurfaceMotionLeg): dip through
        // the backdrop and restart the block's motion from its arrival.
        console.info(
          `Timeline: continuous-motion Surface leg dips through the backdrop and re-enters the render (${admitted.refusal}).`,
        );
      } else if (canMorphInBlock(next)) {
        launchMotionBlockLeg(next, saved, step.morphMs);
        return true;
      } else {
        // Not swappable in place (see canMorphInBlock): dip through the
        // backdrop and restart the block's motion from its arrival.
        console.info(
          "Timeline: continuous-motion leg dips through the backdrop and re-enters the render (dimension, tiling, balloon or mesh assets changed).",
        );
      }
      // The block's arrival re-enters its render behind the dip's veil, so
      // the leg itself is a cut: the veil spends the leg's time instead.
      dip = true;
      beginLegDip(step.mode === "surface" ? "surface" : "flame", legMs);
    }
    endMotionBlock();
    if (motion === "enter" || motion === "inside") {
      pendingMotionBlock = { first: index };
    }
    editSession.beginEdit("replace");
    const pose = snap.camera;
    const seed = legSeed(timeline.seed, index);
    // Zero (the first step's cut, or a dip's) lands the document, the
    // background and both pose glides at once, under this leg's own seed.
    const morphMs = dip ? 0 : legMs;
    applyDecodedSnapshot(snap, pose === undefined, "morph", morphMs, seed);
    if (pose) cameraTween.glideToPose(pose, morphMs);
    // Armed AFTER applyDecodedSnapshot, which clears the pose hint on
    // every load's behalf (the render-mode-hint pattern).
    loadHints.armPose(snap.fourD ?? null);
    if (snap.fourD) {
      fourDTween.glideToPose(snap.fourD, morphMs);
    }
    if (step.mode) {
      loadHints.armMode(step.mode);
      // The render's accumulator seed is pinned to the same per-leg draw
      // as the morph: distinct consumers (cloud-worker point
      // correspondence vs flame/solid accumulation), so sharing the value
      // is harmless, and one draw per leg keeps the determinism story
      // simple. Consumed by the session start the arrival's mode-hint
      // switch triggers (see nextRenderSeed).
      loadHints.armSeed(seed);
      timelinePlayer.hold();
    }
    return true;
  }

  /**
   * A timeline run reached its natural end: the player has already
   * deactivated itself (its `done` event is what got us here), so the
   * policy's stop would no-op — un-light the toggle directly, and for an
   * export run hand the recorder its stop so the clip finalizes and
   * downloads. The toast tells the user WHY the motion just stopped: the
   * panel closed when playback started, so nothing else on screen says so.
   */
  function finishTimelinePlayback(): void {
    endLegDip();
    landMotionBlock();
    landSurfaceMotionBlock();
    endMotionBlock();
    timelinePlaybackMeshRelease?.();
    timelinePlaybackMeshRelease = null;
    ui.setTimelineActive(false);
    if (offlineExport !== null) {
      // The offline export's natural end: the driver sees the player inactive
      // after this step, finalizes the clip, and toasts — just record that
      // the run COMPLETED (vs. was stopped) for its copy.
      offlineExport.completed = true;
    } else if (timelineExporting) {
      timelineExporting = false;
      recorder.stop();
      ui.flashToast("Timeline finished — saving clip");
    } else {
      ui.flashToast("Timeline finished");
    }
  }

  /**
   * Arm a playback run over the timeline's current steps — shared by ▶ Play
   * and ⏺ Export (which additionally starts the recorder; `exporting` tags
   * the run so whatever ends it also stops the recorder). Starting the
   * directed show ends the ambient one — with the toast, since the user is
   * looking at the Timeline buttons, not the Drift toggle. Closes the panel
   * like the drift toggle does: the show owns the stage — which also glides
   * the desktop projection inset back to center clear of the panel, exactly
   * what an exported clip should record. Callers guard emptiness/reduced
   * motion; leg 0 fires on the next animate frame.
   */
  function startTimelinePlayback(exporting: boolean): void {
    driftPolicy.stop({ notify: true });
    timelineExporting = exporting;
    timelinePlayer.start(playbackTimings(timeline.all()));
    ui.setTimelineActive(true);
    state = setPanelOpen(state, false);
    ui.updateLabels(state);
  }

  /**
   * The offline frame-exact export's entry: probe for a WebCodecs
   * H.264 encoder sized to the canvas, then hand the run to
   * {@link driveOfflineExport}. When no encodable config exists (Firefox
   * without H.264 encode, an exotic canvas size), fall back to the realtime
   * MediaRecorder capture — the offline path is an upgrade, never a
   * gatekeeper. `offlineExportPending` spans the whole thing, including the
   * async probe, so a second Export click can't double-start (the handler
   * turns those clicks into the cancel affordance instead).
   */
  /** The ONE wording for an export-failure toast: the setup
   * catch and the run catch both speak through it, so a rewording cannot
   * make the same failure class report differently depending on where the
   * encoder died — the session-error report keeps its own inline wording on
   * purpose, carrying the session's message. */
  function exportFailedToast(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    ui.flashToast(`Export failed: ${message}`);
    ui.setClipExportStatus({ phase: "failed", message });
  }

  /** Download a finished frame-exact clip and leave the status card saying
   * so — the bookend that outlasts the toast (index.html's comment). */
  function saveExportedClip(
    clip: Blob,
    frames: number,
    partial: boolean,
  ): void {
    const fileName = recordingFileName("video/mp4", Date.now());
    triggerDownload(clip, fileName);
    ui.setClipExportStatus({ phase: "saved", partial, frames, fileName });
  }

  /** The status card's "no clip" outcome: the encoder's reason, or none. */
  function noClipStatus(error: string | null): void {
    ui.setClipExportStatus({
      phase: "failed",
      message: error ?? "the export produced no data",
    });
  }

  async function startOfflineExport(signature: string): Promise<void> {
    offlineExportPending = true;
    try {
      // Pin the render resolution BEFORE reading the canvas size — the
      // encoder's dimensions are fixed for the whole clip, and the adaptive
      // governor must not resize the buffer under it (its own sampling is
      // skipped for the run's forced renders; see tickRender).
      resolutionGovernor.reset();
      scene.setResolutionScale(1);
      const fps = timelineExportFps;
      const session = await createOfflineEncoder({
        width: scene.canvas.width,
        height: scene.canvas.height,
        fps,
        // The planned length sizes the rate's file budget; the driver's
        // frame cap (driveOfflineExport) holds the clip to the same bound.
        seconds: Math.min(
          timelineDurationMs(timeline.all()) / 1000,
          MAX_RECORDING_SECONDS,
        ),
      });
      // The probe awaited: a raced show start (or a timeline emptied by
      // edits) wins — abandon the export rather than double-starting a run,
      // and SAY so — the silent abort read as a dead Export button. Above
      // BOTH branches on purpose: the no-H.264 fallback below used to
      // restart the raced run from leg 0 as a recorded export.
      const timelineChanged = timelinePlaybackSignature() !== signature;
      if (timelinePlayer.active || timeline.size === 0 || timelineChanged) {
        session?.abort();
        ui.flashToast(
          timelinePlayer.active
            ? "Export abandoned — playback already started"
            : timeline.size === 0
              ? "Export abandoned — the timeline is empty"
              : "Export abandoned — the timeline changed",
        );
        return;
      }
      if (session === null) {
        ui.flashToast("Frame-exact export unavailable — recording live");
        startTimelinePlayback(true);
        if (!recorderActive) recorder.toggle();
        return;
      }
      await driveOfflineExport(session, fps);
    } catch (err) {
      // A rejecting encoder probe must land in a toast, not an unhandled
      // rejection — onTimelineExport fire-and-forgets this promise.
      // driveOfflineExport's own catch covers the run; this covers the
      // setup.
      exportFailedToast(err);
    } finally {
      offlineExportPending = false;
      if (!timelinePlayer.active) {
        timelinePlaybackMeshRelease?.();
        timelinePlaybackMeshRelease = null;
      }
    }
  }

  /**
   * One offline export run: flip the app onto the virtual clock, start the
   * ordinary timeline playback, and let `offline-export.ts`'s driver loop
   * step it one exported frame at a time — each frame's logic ticked at its
   * exact virtual time, its generation settled, its render forced, its
   * pixels encoded — until the player finishes, a stop reaches it (every
   * existing chokepoint works unchanged: the driver just notices the player
   * went inactive and finalizes the partial clip), or the recorder-parity
   * frame cap cuts it. A render keyframe's leg parks the driver instead of
   * holding the clip open: the leg's morph captures as points, the
   * flame/solid session converges to its budget in real time with the
   * virtual clock (and the frame counter) standing still, and the step's
   * holdMs then dwells on the CONVERGED still — so the clip comes out the
   * authored length, unlike the realtime capture, which honestly records
   * however long convergence took. The `finally` unwinds the virtual clock:
   * real time may be BEHIND it (a hold-heavy run exports faster than
   * realtime), so anything still timed against it — pose glides, a
   * mid-flight morph, the dt baselines — is snapped/reset rather than left
   * to freeze until the wall clock catches up.
   */
  async function driveOfflineExport(
    session: OfflineEncoderSession,
    fps: number,
  ): Promise<void> {
    const frameMs = 1000 / fps;
    const capFrames = MAX_RECORDING_SECONDS * fps;
    const totalFrames = Math.max(
      1,
      Math.min(
        Math.ceil(timelineDurationMs(timeline.all()) / frameMs),
        capFrames,
      ),
    );
    // t0 = real now, so tweens already in flight continue seamlessly onto
    // the virtual clock; from here it advances by frame arithmetic only.
    const t0 = performance.now();
    virtualNowMs = t0;
    lastMotionTickMs = t0;
    lastInsetTickMs = t0;
    startTimelinePlayback(false);
    offlineExport = { completed: false };
    // The run holds the panel inset lifted from here on (panelInsetTarget).
    // Snapped rather than eased across the clip's opening frames:
    // deterministic framing from frame 0 (the realtime path glides instead —
    // its clip honestly records whatever the screen did).
    sceneRightInset = panelInsetTarget();
    scene.setRightInset(sceneRightInset);
    ui.setTimelineExportProgress("0%");
    ui.setClipExportStatus({ phase: "running", done: 0, total: totalFrames });
    // The panel just closed over the progress readout, so say the run is
    // rolling — the finish/stop toast is the other bookend.
    ui.flashToast("Exporting frame-exact clip…");
    // The canvas size is the encoder's contract — a resize mid-run stops
    // the show (recorder.ts parity) and the partial clip still saves.
    const onResize = (): void => {
      timelinePolicy.stop();
    };
    window.addEventListener("resize", onResize);
    // MessageChannel, not setTimeout: timers are throttled in background
    // tabs, and exporting from one is exactly this path's advantage over
    // the realtime capture (which must stop when rAF stalls).
    const yieldChannel = new MessageChannel();
    try {
      const run = await runOfflineExport({
        startMs: t0,
        frameMs,
        maxFrames: capFrames,
        totalFrames,
        stepFrame: async (frameNowMs) => {
          virtualNowMs = frameNowMs;
          tickLogic(frameNowMs);
          await cloudGenerator.settle();
          // A Flame still keeps the camera it was entered with.
          if (state.renderMode !== "flame") scene.applyCamera(orbit);
          await followFlameBackdropFrame();
          // Frame-exactness for surface keyframes: the empty-space grid
          // arrives on a REAL-time worker against this VIRTUAL clock, so
          // whether a frame traces with or without it would otherwise depend
          // on machine speed. Waiting out the build pins every exported
          // surface frame to the same (grid-assisted, deterministically
          // built) march.
          if (surfaceActive()) await surfaceGrid.settle();
          if (roundedGlassActive()) {
            const flight = glassFlight;
            if (flight) {
              await flight.ready.catch(() => undefined);
              await flight.drawing;
              if (flight === glassFlight) {
                tickGlass(frameNowMs, false, true);
                await flight.drawing;
              }
            }
          }
          // A continuous-motion block frame: this step committed a new pose
          // + system to the flame session; capture it converged.
          if (motionBlockFrameAwait) {
            motionBlockFrameAwait = false;
            await waitForFrameRestart(
              () => renderComplete.flame,
              nextRenderSignal,
              () => !timelinePlayer.active || state.renderMode !== "flame",
            );
          }
        },
        running: () => timelinePlayer.active,
        // Parked while a render keyframe converges: the player is
        // holding (launchTimelineLeg held at launch) AND the leg's terminal
        // cloud has entered its flame/solid session. During the leg's
        // points-mode morph the hold is already on but the mode is still
        // "points", so morph frames capture normally; the park engages on
        // the frame whose settle landed the terminal cloud (its
        // applyCloudResult consumed the mode hint into the session) and
        // disengages when noteRenderProgress's budget-met resume drops
        // `holding` — or, for a render that exits early, when its
        // deactivate drops the mode back to "points".
        //
        // A Surface entry deferred behind the session door's adapter
        // re-probe parks too: the hint is consumed and the entry is coming,
        // but the mode still reads "points" until the probe lands. Without
        // this, every frame the probe took was encoded as a Points frame
        // against a held player clock, so the clip grew by however long
        // the probe took in real time. Measured on SwiftShader, which has
        // no adapter, so every stale door re-probes: two or three Points
        // frames per Surface entry.
        renderParked: () =>
          timelinePlayer.holding &&
          (state.renderMode !== "points" || surfaceEntryPending()),
        nextParkSignal: () =>
          new Promise<void>((resolve) => {
            offlineParkWaiter = resolve;
          }),
        renderFrame: async (frameNowMs) => {
          // The camera the step just advanced (a pose glide's per-frame
          // position) is applied BEFORE the compute force frame assembles
          // its spec — the spec reads the applied camera, so without this
          // the trace would render the PREVIOUS frame's pose and the
          // force-frame memo would then pin it for the whole dwell.
          scene.applyCamera(orbit);
          // The 4D pose likewise: tickRender's 4D Surface branch advances a
          // timeline leg's pose glide and pushes the view, but it runs AFTER
          // the compute force frame below, whose spec reads the pushed view,
          // so a gliding leg exported each frame at the previous frame's
          // rotor and slice. The glide samples by absolute time, so
          // tickRender's own advance later this frame lands on the same pose.
          if (surfaceActive() && surfaceSessionIs4D && fourDTween.active) {
            advanceFourDPose(0);
            pushSurface4View();
          }
          // The compute surface path traces its full-quality frame on the
          // GPU FIRST (memoized per view, so dwell frames skip it) — all
          // task-crossing awaits happen here, and tickRender's force paint
          // stays the final synchronous act before the encode (the
          // drawing-buffer/composite rule in OfflineExportDeps).
          if (surfaceActive() && surfaceComputeRenderer) {
            await ensureSurfaceComputeForceFrame();
          }
          tickRender(frameNowMs, true);
        },
        encodeFrame: (index) => session.encodeFrame(scene.canvas, index),
        onProgress: (done, total) => {
          ui.setTimelineExportProgress(
            `${String(Math.min(100, Math.round((done / total) * 100)))}%${state.renderMode === "solid" ? ` · ${sampledSolidStatusText(sampledSolidStatus)}` : ""}`,
          );
          ui.setClipExportStatus({
            phase: "running",
            done,
            total,
            leftMs: ((performance.now() - t0) / done) * (total - done),
            ...(state.renderMode === "solid"
              ? { detail: sampledSolidStatusText(sampledSolidStatus) }
              : {}),
          });
        },
        yieldToUi: () =>
          new Promise((resolve) => {
            yieldChannel.port1.onmessage = (): void => {
              resolve();
            };
            yieldChannel.port2.postMessage(undefined);
          }),
      });
      // Cut at the cap with the playback still going: end the show — the
      // pre-start toast already warned the end would be missing.
      if (run.capped) timelinePolicy.stop();
      const completed = offlineExport.completed;
      const clip = await session.finish();
      if (clip !== null) {
        saveExportedClip(clip, run.frames, !completed);
        ui.flashToast(
          completed
            ? "Timeline finished — clip saved"
            : "Export stopped — partial clip saved",
        );
      } else {
        noClipStatus(session.error);
        ui.flashToast(
          session.error !== null
            ? `Export failed: ${session.error}`
            : "Export produced no data",
        );
      }
    } catch (err) {
      // An encodeFrame rejection (encoder death mid-run) — discard the
      // clip, recorder.ts's error stance.
      session.abort();
      timelinePolicy.stop();
      exportFailedToast(err);
    } finally {
      window.removeEventListener("resize", onResize);
      offlineExport = null;
      virtualNowMs = null;
      // Hygiene: the run is over, so no park can be pending — drop the last
      // (already-resolved) waiter rather than letting an ordinary render's
      // progress keep poking it.
      offlineParkWaiter = null;
      // Unwind the virtual clock (see the doc comment): snap anything still
      // timed against it and restart the dt chains from real time.
      cameraTween.finish();
      fourDTween.finish();
      snapMorph();
      const realNow = performance.now();
      lastMotionTickMs = realNow;
      lastInsetTickMs = realNow;
      lastGovernedFrameMs = null;
      ui.setTimelineExportProgress(null);
    }
  }

  // ── Motion-clip export ────────────────────────────────────────────────
  // The offline-export machinery pointed at the session's automatic view
  // motion instead of a timeline player: each exported frame advances the
  // 4D rotor tumble (a non-flat session) or the 3D auto-orbit turntable (a
  // flat one) by one frame's dt, commits the pose to the active renderer,
  // and encodes it only once that frame is FULLY converged — a complete
  // flame accumulation at the new rotor/camera, a full-quality surface
  // trace at the new pose. Not the realtime capture: its timing is whatever
  // the event loop delivered, and a motion clip's whole point is that every
  // frame is converged at its own pose, however slowly the machine needs to
  // get there. The live views stay frozen exactly as the render modes'
  // contracts keep them — the driver is the one writer of the pose while
  // the clip runs, and every "user reached in" chokepoint stops the run
  // (partial clip saved) rather than fighting it.

  /** The one non-finite-safe handler input: the panel slider's own domain
   * is [MIN, MAX], this re-resolves it against the bounds so a stale
   * element value can't author an out-of-domain clip. Session-only state,
   * like tumbleSpeed — never in the document. */
  let motionClipDurationS = MOTION_CLIP_DEFAULT_SECONDS;
  /** The motion clip's session frame rate — the rate slider's value, the
   * same session-only pattern. A `?motionfps` override wins over it at
   * clip time; the knob is what a user without the override records at. */
  let motionClipFps = MOTION_EXPORT_FPS;
  /** The frame-exact TIMELINE export's session frame rate — the Timeline
   * section's own Clip rate slider, in the motion clip's bounds and units
   * (motion-export.ts) but a separate value: the two exports' buttons sit
   * in different sections of an exclusive-open accordion. Read ONCE per
   * export (startOfflineExport), so the encoder and the frame clock agree
   * even if the slider moves mid-run. Clip timing stays authored: a leg's
   * morphMs/holdMs and the block motion clock are milliseconds, so the rate
   * changes only how many frames sample the same clip. */
  let timelineExportFps = MOTION_EXPORT_FPS;
  // The camera projection the running orbit clip last posted — the
  // setProjection commit's unchanged-pose guard (the tumble branch's
  // commitKey guard, one family over). Plain number[] so
  // four-d-worker-view.ts's exact comparison reads it directly.
  let lastProjectionSnapshot: number[] | null = null;

  /** The rate a motion clip started now is recorded at. */
  function motionClipRate(): number {
    return motionFpsOverride ?? motionClipFps;
  }

  function nonFlatOfActiveRenderSession(): boolean {
    if (surfaceActive()) return surfaceSessionIs4D;
    if (state.renderMode === "solid") return activeSolidNonFlat;
    return activeFlameNonFlat;
  }

  /** The Capture section's "Record motion" button: start a frame-exact clip
   * of the active render session's automatic motion, or stop the running
   * one (the partial clip still saves) — the recorder's own button
   * toggles the same way. */
  async function startMotionExport(): Promise<void> {
    // The running clip owns the button: the click is its stop affordance.
    if (motionExportStop !== null) {
      stopMotionExportIfRunning();
      return;
    }
    if (motionExportPending) return; // probe in flight; the click can't double-start
    // One offline export at a time — the timeline Export button refuses
    // symmetrically while a motion clip runs (its handler checks the
    // pending flag below).
    if (offlineExportPending || timelinePlayer.active) {
      ui.flashToast("Another export or playback is running");
      return;
    }
    const plan = resolveMotionClip(
      state.renderMode,
      nonFlatOfActiveRenderSession(),
    );
    if (!plan.ok) {
      ui.flashToast(plan.reason);
      return;
    }
    if (!offlineExportSupported()) {
      ui.flashToast("Frame-exact export unavailable in this browser");
      return;
    }
    motionExportPending = true;
    // The clip's rate is fixed for the whole run — the override wins over
    // the session slider, and a drag mid-run cannot retune a running
    // clip's clock (the encoder, the frame clock and the budget all read
    // this one snapshot).
    const fps = motionClipRate();
    try {
      // Pin the render resolution BEFORE reading the canvas size — the
      // encoder's dimensions are fixed for the whole clip (the timeline
      // export's own discipline; the adaptive governor must not resize the
      // buffer under it). The Capture-size select raises the buffer to a
      // still export's ratio for the whole run (scene.beginExportFrames),
      // so the clip records at the same size Save PNG would capture — the
      // canvas dims the encoder pins to are read AFTER that raise.
      resolutionGovernor.reset();
      scene.setResolutionScale(1);
      scene.beginExportFrames(state.exportScale);
      const session = await createOfflineEncoder({
        width: scene.canvas.width,
        height: scene.canvas.height,
        fps,
        // The authored length, as driveMotionExport caps it.
        seconds: Math.min(motionClipDurationS, MAX_RECORDING_SECONDS),
      });
      if (motionExportStop !== null) {
        // A stop raced the probe (a chokepoint or a second click) — don't
        // start.
        session?.abort();
        return;
      }
      if (session === null) {
        // No honest fallback exists: the realtime capture would record
        // frames that are NOT converged (its timing is whatever the event
        // loop delivered), which is exactly what a motion clip exists not
        // to be. Refuse, never degrade.
        ui.flashToast("No frame-exact encoder for this canvas size");
        return;
      }
      await driveMotionExport(session, plan.kind, fps);
    } catch (err) {
      // The setup catch and the run catch both speak through the shared
      // wording (driveOfflineExport's pattern).
      exportFailedToast(err);
    } finally {
      motionExportPending = false;
      // Restore the live buffer whether the clip ran, refused, or its
      // encoder probe failed — the elevated ratio must not outlive the run.
      scene.endExportFrames();
    }
  }

  /**
   * One motion-clip run: `offline-export.ts`'s driver loop with a different
   * motion source. There is no park machinery — every frame's convergence is
   * awaited inside `renderFrame` (flame and solid: the two-phase
   * restart-then-budget wait; surface compute: the force-frame trace;
   * surface WebGL: the synchronous full-tier strip drain inside the forced
   * tick) — so `renderParked` is constant false and the virtual clock never
   * holds. `stepFrame` advances the ONE automatic motion and commits it; the
   * convergence await and the paint both happen in `renderFrame`, keeping
   * the OfflineExportDeps contract's "paint is the final synchronous act"
   * shape. The `finally` unwinds exactly what `driveOfflineExport`'s does:
   * anything still timed against the virtual clock is snapped, and the dt
   * chains restart from real time.
   */
  async function driveMotionExport(
    session: OfflineEncoderSession,
    kind: MotionKind,
    fps: number,
  ): Promise<void> {
    const frameMs = 1000 / fps;
    const capFrames = MAX_RECORDING_SECONDS * fps;
    // The authored clip IS the loop's end: unlike the timeline export (whose
    // natural finish comes from the player going inactive, so its maxFrames
    // stays the recorder-parity cap), a motion clip's running() never goes
    // false on its own — so the frame budget passed to the loop is the
    // authored total (already capped), not the recorder cap, or the clip
    // would run to the cap and the duration slider would only lie in the
    // progress percentage.
    const totalFrames = motionClipFrameCount(
      motionClipDurationS,
      fps,
      capFrames,
    );
    const maxFrames = Math.max(1, totalFrames);
    const clipMode = state.renderMode;
    const flameMode = state.renderMode === "flame";
    const solidMode = state.renderMode === "solid";
    const surfaceMode = surfaceActive();
    // The committed-pose guard: skip a frame whose motion advanced to
    // exactly the last committed pose (a zero-advance edge — a paused
    // tumble at a degenerate dt). Committing an identical pose would make
    // the worker's own equality guard swallow the restart, and the
    // completion wait would then hang on a `restarted` that never comes;
    // the frame simply re-encodes the previous one's pixels. `frameAwait`
    // is the renderFrame half of the same guard: only a frame that
    // actually committed owes the completion wait.
    let lastCommitted: string | null = null;
    let frameAwait = false;
    // t0 = real now, so any tween in flight continues seamlessly onto the
    // virtual clock; from here it advances by frame arithmetic only.
    const t0 = performance.now();
    lastMotionTickMs = t0;
    lastInsetTickMs = t0;
    // The shows launch replace-loads mid-clip — a user reaching in of the
    // same class as every chokepoint below.
    stopShows({ notify: true });
    // The clip turns the view itself, a link's too.
    openedLink.letGo();
    // The run owns the surface tracer's uniforms while it lives — the
    // Save-PNG capture's own claim. The live tier loop stands aside (no
    // preview races the driver's force frames), the pose push and the
    // grid/composite handoffs are suppressed (the driver pushed the pose
    // itself), and the flag self-heals at the unwind exactly as the
    // capture's does.
    const holdsSurfaceTracer = surfaceMode;
    if (holdsSurfaceTracer) surfaceCaptureFlight = true;
    lastProjectionSnapshot = null;
    let running = true;
    let stopWaiter: (() => void) | null = null;
    const stopRun = (): void => {
      running = false;
      stopWaiter?.();
      stopWaiter = null;
    };
    motionExportStop = stopRun;
    // The run holds the panel inset lifted from here on (panelInsetTarget).
    // Snapped rather than eased across the clip's opening frames
    // (driveOfflineExport's framing-determinism rule).
    sceneRightInset = panelInsetTarget();
    scene.setRightInset(sceneRightInset);
    // The wait's stop predicate doubles as the session-death guard: a
    // worker error exits its session and drops the app back to Points
    // WITHOUT passing a chokepoint (nothing stops the run), so the wait
    // would otherwise park forever on a flag nothing will ever move again —
    // the export-wait policy's own `renderMode() !== mode` check, applied
    // here.
    const stillOwned = () => !running || state.renderMode !== clipMode;
    // A resize changes the canvas the encoder is pinned to — the realtime
    // capture's own stop rule, kept for parity.
    const onResize = (): void => stopRun();
    window.addEventListener("resize", onResize);
    ui.setRecordMotionState("0%");
    ui.setClipExportStatus({ phase: "running", done: 0, total: totalFrames });
    const yieldChannel = new MessageChannel();
    try {
      const run = await runOfflineExport({
        startMs: t0,
        frameMs,
        maxFrames,
        totalFrames,
        stepFrame: async (frameNowMs) => {
          virtualNowMs = frameNowMs;
          const dt = frameMs / 1000;
          frameAwait = false;
          // A hand on the scene wins: a pointer drag (camera or rotor)
          // reaching in mid-clip stops the run — the clip records
          // automatic motion, and the user's gesture is a different
          // motion.
          if (gestures.gestureActive()) {
            stopRun();
            return;
          }
          if (kind === "tumble") {
            fourDView.step(dt);
            if (flameMode) {
              const view = fourDWorkerView();
              const commitKey = JSON.stringify(view);
              if (commitKey !== lastCommitted) {
                lastCommitted = commitKey;
                frameAwait = true;
                flameSession.post({ type: "setFourDView", view });
              }
            } else if (solidMode) {
              // The solid worker bakes the pose into its density volume, so
              // the commit is the settled-edit path itself — its own dedup,
              // revision bump, first-frame gate closure, status restart and
              // post, exactly what a manual rotor edit does. One FULL VOXEL
              // REBUILD per frame is the honest per-frame cost this clip
              // signs up for (the flame tumble clip's own cost class); the
              // completion wait below holds each frame until its rebuild's
              // budget is met.
              const view = fourDWorkerView();
              const commitKey = JSON.stringify(view);
              if (commitKey !== lastCommitted) {
                lastCommitted = commitKey;
                frameAwait = true;
                commitFourDWorkerView();
              }
            } else {
              const commitKey = JSON.stringify([
                fourDView.matrix(),
                liveSliceCenter(),
                surface4SlabAvailable ? fourDView.sliceThickness : 0,
              ]);
              if (commitKey !== lastCommitted) {
                lastCommitted = commitKey;
                scene.setSurface4View(
                  fourDView.matrix(),
                  liveSliceCenter(),
                  surface4SlabAvailable ? fourDView.sliceThickness : 0,
                  fourDView.sliceAnchor,
                );
              }
            }
          } else {
            // The 3D auto-orbit turntable: the explorer's own rates — the
            // speed slider stays the motion's knob; the ambient on/off
            // flags don't gate an explicitly requested clip.
            orbit.spherical.theta -= dt * AUTO_ORBIT_RATE * autoOrbitSpeed;
            scene.applyCamera(orbit);
            if (flameMode) {
              const projection = scene.flameProjectionMatrix();
              if (
                lastProjectionSnapshot === null ||
                !sameProjection(lastProjectionSnapshot, projection)
              ) {
                lastProjectionSnapshot = projection;
                frameAwait = true;
                flameSession.post({ type: "setProjection", projection });
              }
            }
            // Surface 3D and flat Solid: nothing to commit here — the
            // surface camera lives in the force-frame spec, and the solid
            // volume is world-space (its camera is a raymarcher uniform),
            // both assembled per frame in renderFrame below.
          }
          await followFlameBackdropFrame();
        },
        running: () => running,
        renderParked: () => false,
        nextParkSignal: () => new Promise<void>(() => {}),
        renderFrame: async (frameNowMs) => {
          // The pose the step advanced is already committed; the camera is
          // applied here so the surface spec assembles from THIS frame's
          // projection (the same ordering fix the timeline export gets).
          scene.applyCamera(orbit);
          if (flameMode || solidMode) {
            // The restart's accumulation must be complete before this
            // frame paints: the two-phase wait (restart landed, then
            // budget met) consumes the signal stream the progress events
            // already feed — flame's own and solid's revision-filtered
            // restarted/grid stream alike. A stopped run (or a session
            // that died out from under the clip) resolves false, stops the
            // run, and paints nothing more. A frame whose commit was
            // skipped (the zero-advance edge) re-encodes the previous
            // frame's pixels — no wait, or it would hang on a `restarted`
            // that never comes.
            if (frameAwait) {
              const stopSignal = () =>
                new Promise<void>((resolve) => {
                  stopWaiter = resolve;
                });
              const done = await waitForFrameRestart(
                flameMode
                  ? () => renderComplete.flame
                  : () => renderComplete.solid,
                () => Promise.race([nextRenderSignal(), stopSignal()]),
                stillOwned,
              );
              if (!done) {
                stopRun();
                return;
              }
            }
            tickRender(frameNowMs, true);
            return;
          }
          // Surface: the tracer claim this run holds suppresses
          // tickRender's own tier/force branches, so the driver paints
          // directly.
          if (surfaceSession.hasFirstFrame) {
            if (surfaceComputeRenderer) {
              // The compute force frame traces and presents (the canvas
              // blit is inside ensureSurfaceComputeForceFrame's present).
              await ensureSurfaceComputeForceFrame();
            } else {
              // The WebGL tracer's full-tier frame, synchronously — the
              // tier gate's force arm, run directly (the claim would
              // otherwise suppress this branch in tickRender). The live
              // picture is NOT abandoned first: the frame does that itself,
              // once it has priced itself from what the last full one cost.
              // Without that cost the price came from the last preview, and
              // one of 57x38 pixels, nearly all waiting, had a 0.1 s frame
              // refused as "~3 min of GPU time".
              surfaceSettled = false;
              surfaceSettlePending = false;
              scene.renderSurface("full");
            }
          } else {
            // The first-frame gap: the explorer view shows (the flag
            // doesn't gate this branch in tickRender).
            tickRender(frameNowMs, true);
          }
        },
        encodeFrame: (index) => session.encodeFrame(scene.canvas, index),
        onProgress: (done, total) => {
          ui.setRecordMotionState(
            `${String(Math.min(100, Math.round((done / total) * 100)))}%`,
          );
          ui.setClipExportStatus({
            phase: "running",
            done,
            total,
            leftMs: ((performance.now() - t0) / done) * (total - done),
          });
        },
        yieldToUi: () =>
          new Promise((resolve) => {
            yieldChannel.port1.onmessage = (): void => {
              resolve();
            };
            yieldChannel.port2.postMessage(undefined);
          }),
      });
      const completed = running && run.frames >= totalFrames;
      const clip = await session.finish();
      if (clip !== null) {
        saveExportedClip(clip, run.frames, !completed);
        ui.flashToast(
          completed
            ? "Motion clip saved"
            : "Recording stopped — partial clip saved",
        );
      } else {
        noClipStatus(session.error);
        ui.flashToast(
          session.error !== null
            ? `Export failed: ${session.error}`
            : "Export produced no data",
        );
      }
    } catch (err) {
      // A WebGL surface force frame that priced past the export ceilings
      // throws SurfaceCaptureCostError out of the loop: the frames so far
      // are valid — finalize the partial clip instead of discarding it
      // (the timeline export aborts here only because an encoder death
      // corrupts the stream; a refused trace does not).
      if (err instanceof SurfaceCaptureCostError) {
        try {
          const clip = await session.finish();
          if (clip !== null) {
            saveExportedClip(clip, session.frames, true);
            ui.flashToast(`Recording stopped — ${err.message}`);
          } else {
            noClipStatus(err.message);
            ui.flashToast(err.message);
          }
        } catch {
          session.abort();
          exportFailedToast(err);
        }
      } else {
        // An encodeFrame rejection (encoder death mid-run) — discard the
        // clip, the timeline export's error stance.
        session.abort();
        exportFailedToast(err);
      }
    } finally {
      window.removeEventListener("resize", onResize);
      motionExportStop = null;
      running = false;
      // Clear of the panel again, in one step: an eased return would be a
      // dozen Surface previews of a view nobody asked to see move.
      sceneRightInset = panelInsetTarget();
      scene.setRightInset(sceneRightInset);
      if (holdsSurfaceTracer) {
        surfaceCaptureFlight = false;
        // The clip's frames were forced renders at advancing poses, and
        // the tracer claim suppressed the tier branches that would have
        // recorded each invalidation — so after the unwind the tier clock
        // has nothing to quiet from (the last forced render consumed
        // needsRender; lastInvalidatedMs has been null since the
        // pre-clip settle fired "full") and the pane never re-settles:
        // measured on the real driver, the settled latch stuck false
        // until the next user gesture. Mark the view dirty; the next
        // tick re-arms preview/settle at the clip's final pose — the
        // same recovery a gesture gets.
        scene.invalidate();
      }
      lastProjectionSnapshot = null;
      virtualNowMs = null;
      // Unwind the virtual clock (driveOfflineExport's own discipline):
      // snap anything still timed against it and restart the dt chains
      // from real time.
      cameraTween.finish();
      fourDTween.finish();
      snapMorph();
      const realNow = performance.now();
      lastMotionTickMs = realNow;
      lastInsetTickMs = realNow;
      lastGovernedFrameMs = null;
      ui.setRecordMotionState(null);
    }
  }

  // Reflect the timeline document in its panel section — rows, count, and
  // the total-duration label (the recorder's own m:ss formatter, so the
  // status line and the recording button speak the same dialect). A render
  // keyframe holds playback for however long its render takes to
  // converge, so once any step carries a mode the authored total is only a
  // floor — the "+" says so.
  function refreshTimelineUi(): void {
    const steps = timeline.all();
    const label = formatElapsed(Math.round(timelineDurationMs(steps) / 1000));
    ui.renderTimeline(
      steps,
      steps.some((step) => step.mode !== undefined) ? `${label}+` : label,
    );
    refreshTimelineLegVerdicts();
    timelineLit = steps.map(
      ({ mode, encoded }) =>
        mode === "surface" &&
        decodeScene(encoded)?.surface.realLight !== undefined,
    );
    syncClipNotes();
  }

  /** Which keyframes have real light. */
  let timelineLit: boolean[] = [];
  /** What a finished picture in real light took per pixel, in ms: the last one
   * of this Surface session. */
  let realLightPixelMs: number | null = null;

  /** Say how long a clip in real light will take, before anyone asks for one.
   * Other clips are drawn faster, or show their pace from the start. */
  function syncClipNotes(): void {
    const { width, height } = scene.canvas;
    const pictureMs =
      realLightPixelMs === null ? null : realLightPixelMs * width * height;
    let motion: string | null = null;
    if (pictureMs !== null) {
      const kind = nonFlatOfActiveRenderSession() ? "tumble" : "orbit";
      const frames = motionClipFrameCount(
        motionClipDurationS,
        motionClipRate(),
        MAX_RECORDING_SECONDS * motionClipRate(),
      );
      motion = realLightClipNote(
        frames,
        pictureMs * REAL_LIGHT_CLIP_SHARE[kind] * state.exportScale ** 2,
      );
    }
    // Where real light cannot be drawn its keyframes are in the ordinary one.
    const refusal = realLightRefusal();
    const frames =
      refusal === "webgpu" || refusal === "failed"
        ? 0
        : realLightTimelineFrames(
            timeline.all(),
            timelineLit,
            timelineExportFps,
          );
    ui.setClipNotes(
      motion,
      frames === 0
        ? null
        : realLightClipNote(
            frames,
            pictureMs && pictureMs * REAL_LIGHT_CLIP_SHARE.tumble,
          ),
    );
  }

  /** The frames an inline leg verdict builds: the client's fallback. */
  const inlineLegFrames = new SurfaceLegFrames(32);
  /** The Timeline panel's leg verdicts (its rows and the live line) and the
   * preset menu's morph marks: what the block player will do with a leg
   * (`surface-leg-verdict.ts`, the player's own launch admission), judged
   * on the documents it will decode, a session entered on the departure
   * and the engine the session door picks for it. Judged OFF the main
   * thread (`surface-leg-verdict-client.ts`, whose doc has the measurement
   * that put it there) and kept by line, machine facts and the two encoded
   * keyframes, so an unedited leg is judged once. */
  const surfaceLegVerdicts = new SurfaceLegVerdictClient({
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
    judgeInline: (request) => judgeSurfaceLegVerdict(request, inlineLegFrames),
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
  });
  let timelineLegVerdictRun = 0;
  let timelineNextLegRun = 0;
  let timelineNextLegTimer: ReturnType<typeof setTimeout> | null = null;
  /** The render mode the live line last saw ({@link refreshUi}). */
  let timelineNextLegMode: RenderMode | null = null;
  /** The compute availability the rows were last judged under, null
   * before the first judgment ({@link syncTimelineLegVerdictsCompute}). */
  let timelineLegVerdictsCompute: boolean | null = null;

  /** The leg between two encoded keyframes, for a row or for the leg this
   * scene would add, as the verdict client asks it. */
  function surfaceLegAsk(
    from: string,
    to: string,
    where: "row" | "next",
    computeAvailable: boolean,
  ): SurfaceLegVerdictAsk {
    return {
      from,
      to,
      where,
      computeAvailable,
      computeForced: surfaceComputeForced,
    };
  }

  /** Whether a show owns the machine: verdicts wait for it. */
  function timelineLegVerdictsWait(): boolean {
    return timelinePlayer.active || offlineExportPending;
  }

  /**
   * Judge every inside Surface leg for its arriving row: kept verdicts at
   * once, the rest one leg at a time on the verdict worker. A newer
   * refresh supersedes the run, and a playing show postpones it.
   */
  function refreshTimelineLegVerdicts(): void {
    const run = ++timelineLegVerdictRun;
    const current = (): boolean => run === timelineLegVerdictRun;
    const steps = timeline.all();
    const computeAvailable = surfaceComputeAvailable();
    timelineLegVerdictsCompute = computeAvailable;
    const shown = new Map<string, TimelineLegVerdict>();
    const pending: { id: string; ask: SurfaceLegVerdictAsk }[] = [];
    steps.forEach((step, i) => {
      if (step.mode !== "surface" || motionLegKind(steps, i) !== "inside") {
        return;
      }
      const ask = surfaceLegAsk(
        steps[i - 1].encoded,
        step.encoded,
        "row",
        computeAvailable,
      );
      const kept = surfaceLegVerdicts.kept(ask);
      if (kept === undefined) pending.push({ id: step.id, ask });
      else if (kept !== null) shown.set(step.id, kept);
    });
    ui.setTimelineLegVerdicts(shown);
    const next = (): void => {
      if (!current()) return;
      if (timelineLegVerdictsWait()) {
        setTimeout(next, 1000);
        return;
      }
      const job = pending.shift();
      if (job === undefined) return;
      void surfaceLegVerdicts
        .judge(job.ask, SURFACE_LEG_VERDICT_PRIORITY.row, current)
        .then((verdict) => {
          if (!current()) return;
          if (verdict !== null) {
            shown.set(job.id, verdict);
            ui.setTimelineLegVerdicts(shown);
          }
          next();
        });
    };
    next();
    scheduleTimelineNextLegVerdict();
    schedulePresetMorphMarks();
  }

  /** Re-judge the timeline and the preset marks once compute availability
   * has changed since they were judged: the engine a leg plays on can
   * decide its verdict (a fold appearing enters on compute and plays as
   * Points on WebGL), and the boot probe ladder can latch it after the
   * boot's own judgment, a failed session later. Every latch reaches
   * refreshSurfaceEligibility, which calls this. */
  function syncTimelineLegVerdictsCompute(): void {
    const computeAvailable = surfaceComputeAvailable();
    if (
      timelineLegVerdictsCompute !== null &&
      timelineLegVerdictsCompute !== computeAvailable
    ) {
      refreshTimelineLegVerdicts();
    } else if (
      presetMorphMarksCompute !== null &&
      presetMorphMarksCompute !== computeAvailable
    ) {
      schedulePresetMorphMarks(0);
    }
  }

  /** Re-judge the live line shortly after a document edit settles (the
   * edit session's persist), a render-mode change or a timeline change. */
  function scheduleTimelineNextLegVerdict(delayMs = 50): void {
    if (timelineNextLegTimer !== null) clearTimeout(timelineNextLegTimer);
    timelineNextLegTimer = setTimeout(() => {
      timelineNextLegTimer = null;
      refreshTimelineNextLegVerdict();
    }, delayMs);
  }

  /** The live line: the leg a keyframe of this scene would add after the
   * last keyframe, when that is a flagged Surface one and the scene shows
   * in Surface; cleared otherwise. While a new verdict is judged the line
   * keeps the last one, so a settled edit never blanks it. */
  function refreshTimelineNextLegVerdict(): void {
    const run = ++timelineNextLegRun;
    const last = timeline.all().at(-1);
    if (
      last === undefined ||
      last.mode !== "surface" ||
      last.motionSpeed === undefined ||
      state.renderMode !== "surface"
    ) {
      ui.setTimelineNextLegVerdict(null);
      return;
    }
    if (timelineLegVerdictsWait()) {
      scheduleTimelineNextLegVerdict(1000);
      return;
    }
    const ask = surfaceLegAsk(
      last.encoded,
      encodeScene(currentDocument()),
      "next",
      surfaceComputeAvailable(),
    );
    const current = (): boolean => run === timelineNextLegRun;
    void surfaceLegVerdicts
      .judge(ask, SURFACE_LEG_VERDICT_PRIORITY.live, current)
      .then((verdict) => {
        if (current()) ui.setTimelineNextLegVerdict(verdict);
      });
  }

  /** The preset menu's morph marks (`preset-morph-marks.ts`): which entries
   * would morph in Surface from the timeline's last keyframe, a flagged
   * Surface one, if loaded and added as the next flagged keyframe, each
   * judged by the live line's verdict on the document its load would
   * author. LAZY: judged only while the Systems section is open, so a
   * closed menu costs nothing and never shows a stale mark. */
  let presetMorphMarksRun = 0;
  let presetMorphMarksTimer: ReturnType<typeof setTimeout> | null = null;
  /** The compute availability the shown marks were judged under, null
   * while none show ({@link syncTimelineLegVerdictsCompute}). */
  let presetMorphMarksCompute: boolean | null = null;

  /** Re-judge the marks after a timeline change, a settled document edit
   * (a preset load keeps the scene's balloon, floor and rig), the Systems
   * section opening or closing, or a compute availability change. */
  function schedulePresetMorphMarks(delayMs = 50): void {
    if (presetMorphMarksTimer !== null) clearTimeout(presetMorphMarksTimer);
    presetMorphMarksTimer = setTimeout(() => {
      presetMorphMarksTimer = null;
      refreshPresetMorphMarks();
    }, delayMs);
  }

  /**
   * One pass over the menu, in menu order. First every entry's arrival is
   * authored and encoded (8 ms slices) and a kept verdict marks it at
   * once; then the rest are judged one at a time on the verdict worker,
   * after the live line and the rows. The hint says the marks are being
   * checked until the last one lands. A newer pass supersedes this one,
   * and a playing show or an offline export postpones both phases.
   */
  function refreshPresetMorphMarks(): void {
    const run = ++presetMorphMarksRun;
    const current = (): boolean => run === presetMorphMarksRun;
    const last = timeline.all().at(-1);
    if (
      last === undefined ||
      last.mode !== "surface" ||
      last.motionSpeed === undefined ||
      !ui.presetSectionOpen()
    ) {
      presetMorphMarksCompute = null;
      ui.setPresetMorphMarks(null, null);
      return;
    }
    const from = last.encoded;
    // The arrivals are authored over the scene as the pass began: an edit
    // since starts a newer pass anyway.
    const base = state;
    const computeAvailable = surfaceComputeAvailable();
    presetMorphMarksCompute = computeAvailable;
    const values = ui.presetMenuValues();
    const marks = new Map<string, boolean>();
    const pending: { value: string; ask: SurfaceLegVerdictAsk }[] = [];
    let authored = 0;
    const show = (): void => {
      let morphs = 0;
      for (const morph of marks.values()) if (morph) morphs++;
      ui.setPresetMorphMarks(
        marks,
        presetMorphHintCopy(pending.length > 0 ? null : morphs),
      );
    };
    const judgeNext = (): void => {
      if (!current()) return;
      if (timelineLegVerdictsWait()) {
        setTimeout(judgeNext, 1000);
        return;
      }
      const job = pending.shift();
      if (job === undefined) return;
      void surfaceLegVerdicts
        .judge(job.ask, SURFACE_LEG_VERDICT_PRIORITY.mark, current)
        .then((verdict) => {
          if (!current()) return;
          marks.set(job.value, verdict?.tone === "ok");
          show();
          judgeNext();
        });
    };
    const author = (): void => {
      if (!current()) return;
      if (timelineLegVerdictsWait()) {
        setTimeout(author, 1000);
        return;
      }
      const until = performance.now() + 8;
      while (authored < values.length && performance.now() < until) {
        const value = values[authored++];
        const arrival = presetMenuArrival(value, base);
        if (arrival === null) continue;
        const ask = surfaceLegAsk(
          from,
          encodeScene(arrival),
          "next",
          computeAvailable,
        );
        const kept = surfaceLegVerdicts.kept(ask);
        if (kept === undefined) pending.push({ value, ask });
        else marks.set(value, kept?.tone === "ok");
      }
      if (authored < values.length) {
        setTimeout(author, 0);
        return;
      }
      show();
      judgeNext();
    };
    author();
  }

  // The render mode a save made RIGHT NOW would be tagged with while its
  // session is still inside its first-frame gap — i.e. exactly when
  // captureCurrentThumbnail falls through to the explorer capture. null
  // whenever the capture already matches the tag (the points explorer, or a
  // render that has produced its picture), so there is nothing to correct
  // later. The two are one predicate deliberately: the late thumbnail
  // correction must arm exactly when the fall-through happens and never
  // otherwise.
  function thumbnailGapMode(): SavedSceneMode | null {
    if (state.renderMode === "points") return null;
    const session =
      state.renderMode === "flame"
        ? flameSession
        : state.renderMode === "solid"
          ? solidSession
          : roundedGlassActive()
            ? glassSession
            : surfaceSession;
    return session.hasFirstFrame ? null : state.renderMode;
  }

  // The displayed frame as a small gallery/timeline thumbnail: mode-aware
  // — a capture from a flame/solid render reads the rendered frame, except
  // during the render's first-frame gap, when the screen honestly still
  // shows the explorer. Shared by "★ Save to collection" and "📍 Add
  // keyframe".
  //
  // The gap capture is CORRECT and stays the immediate answer — a thumbnail
  // must be instant, so a save is never blocked on a convergence the way
  // Save-PNG waits behind its export modal. Beside it sits a later
  // correction: a save made in the gap records a pending patch
  // (notePendingThumbnailPatch) that re-photographs the entry once the
  // render's own first frame lands, if the document has not moved on
  // meanwhile. See thumbnail-patch.ts.
  function captureCurrentThumbnail(): string {
    const mode =
      state.renderMode !== "points" && thumbnailGapMode() === null
        ? state.renderMode
        : "points";
    return snapshotThumbnail(mode);
  }

  function snapshotThumbnail(mode: RenderMode): string {
    return scene.captureThumbnail(
      mode === "glass" && surfaceActive() ? "surface" : mode,
    );
  }

  // What "📍 Add keyframe" and a loaded row's Replace capture — ONE capture,
  // so a replaced keyframe holds exactly what adding this scene would have
  // filed: the document (system, camera, and the 4D pose — a pose still
  // waiting to land counts, loadHints.poseForDocument), a picture of what
  // is showing, the renderer showing it, and in Solid the sampled session's
  // status. Same tagging rule as onSaveToCollection: the renderer on screen,
  // so a Replace clicked before a load re-entered its renderer files Points
  // (the toast says so; replacedKeyframeCopy). `gapMode` is the render whose
  // first frame a gap picture waits for, armed by the caller once it knows
  // the step's id.
  function captureKeyframe(): {
    content: TimelineStepContent;
    gapMode: SavedSceneMode | null;
  } {
    const encoded = encodeScene(currentDocument());
    const gapMode = thumbnailGapMode();
    return {
      content: {
        encoded,
        thumbnail: captureCurrentThumbnail(),
        mode: state.renderMode === "points" ? undefined : state.renderMode,
        ...(state.renderMode === "solid"
          ? { solidStatus: sampledSolidStatus }
          : {}),
      },
      gapMode,
    };
  }

  // The late thumbnail corrections in flight: entries saved during a render's
  // first-frame gap, each waiting for its own render mode's first frame.
  // Session state by decision — never persisted, since a reload legitimately
  // abandons them (the live document it comes back to may not be the one they
  // froze at all).
  let pendingThumbnailPatches: PendingThumbnailPatch[] = [];

  // Arm a correction for an entry just saved in `mode`'s first-frame gap.
  // `encoded` is the document the entry FROZE — the invalidation key the
  // correction is checked against later (thumbnail-patch.ts).
  function notePendingThumbnailPatch(
    store: ThumbnailPatchStore,
    id: string,
    mode: SavedSceneMode,
    encoded: string,
  ): void {
    pendingThumbnailPatches = recordThumbnailPatch(pendingThumbnailPatches, {
      store,
      id,
      mode,
      encoded,
    });
  }

  // Drop the corrections that can never land now — called from each session's
  // deactivate, where a mode exit (Back, a worker error, an undo that
  // time-travels the document, a session that died without ever rendering)
  // has just returned the app to the explorer.
  function dropStalePendingThumbnails(): void {
    pendingThumbnailPatches = dropStaleThumbnailPatches(
      pendingThumbnailPatches,
      state.renderMode === "points" ? null : state.renderMode,
    );
  }

  // `mode`'s session just produced its first frame (RenderSession's
  // onFirstFrame): re-photograph every entry saved during its startup gap
  // that is still a picture of the live document, and drop the rest.
  //
  // The invalidation rule lives in resolveThumbnailPatches and is the
  // non-obvious half: a saved entry froze a DOCUMENT, so a correction is only
  // the same picture while the live one still encodes to the same string AND
  // the live render mode is still the tag. An edit, a preset load, an undo, a
  // camera move (the pose rides the document) or leaving the mode all
  // drop the patch and leave the point-cloud thumbnail alone — stale but
  // honest beats sharp and wrong.
  //
  // One capture serves the whole surviving list: every one of them matched
  // the same document and the same mode.
  function applyPendingThumbnailPatches(mode: SavedSceneMode): void {
    if (pendingThumbnailPatches.length === 0) return;
    const { apply, keep } = resolveThumbnailPatches(pendingThumbnailPatches, {
      frameMode: mode,
      mode: state.renderMode === "points" ? null : state.renderMode,
      encoded: encodeScene(currentDocument()),
    });
    pendingThumbnailPatches = keep;
    if (apply.length === 0) return;
    const thumbnail = snapshotThumbnail(mode);
    let patchedCollection = false;
    let patchedTimeline = false;
    for (const patch of apply) {
      // A false return is an entry that went away under us — deleted, or (in
      // the collection) bumped by a later save of the same document, which
      // mints a fresh id — or a keyframe that no longer holds the document
      // the picture is of (a Replace, or its Undo, since the save). Nothing
      // to do: the correction dies with it. Every setter runs: a `||=` here
      // would skip it for each entry after the first one patched in the same
      // store, so the second of two keyframes saved in one gap kept its
      // point-cloud picture.
      if (patch.store === "collection") {
        if (collection.setThumbnail(patch.id, thumbnail)) {
          patchedCollection = true;
        }
      } else if (timeline.setThumbnail(patch.id, thumbnail, patch.encoded)) {
        patchedTimeline = true;
      }
    }
    // Refresh whichever surface shows the picture. renderGallery on a closed
    // modal is a harmless rebuild of hidden DOM — the delete handler's own
    // idiom (it refreshes the still-open modal in place the same way).
    if (patchedCollection) ui.renderGallery(collection.all());
    if (patchedTimeline) refreshTimelineUi();
  }

  // Push the current soft-slice view state to the scene shader. Shared by
  // resetFourDView() and the three slice handlers that have a POINT-CLOUD
  // meaning — on/center/relative-color — each of which mutates a fourDView
  // slice field and then re-uploads the trio. The fourth, slab thickness
  // deliberately does not come here: it is surface-tracer-only, and the
  // cloud's slice has a fixed Gaussian width of its own.
  /**
   * The normalized slice centre every renderer actually draws at: the WORLD
   * hyperplane the view carries, read against THIS session's cloud, or the
   * stored normalized value when the view names no plane (see
   * `FourDPose.sliceW`). The document keeps the sender's own fraction
   * untouched — rewriting it would make a reloaded link copy a different
   * document — so the plane lives here, on the display side of the line.
   */
  /** Push the live 4D view to the Surface slice tracer, unless a capture
   * owns its uniforms (tickRender's 4D surface branch says why). */
  function pushSurface4View(): void {
    if (surfaceCaptureFlight) return;
    scene.setSurface4View(
      fourDView.matrix(),
      // A block's leg can install a system larger than the cloud the slice
      // fraction is read against; the tracer takes the saved plane itself.
      fourDView.effectiveSliceCenter(scene.fourDWSupport(), !sliceOutgrewCloud),
      // Sessions whose fold set breaks segment exactness clamp the slab
      // thickness to 0 (the row is hidden too).
      surface4SlabAvailable ? fourDView.sliceThickness : 0,
      fourDView.sliceAnchor,
    );
  }

  function liveSliceCenter(): number {
    return fourDView.effectiveSliceCenter(scene.fourDWSupport());
  }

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
    ui.updateLabels(state);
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
    stopMotionExportIfRunning();
    openedLink.letGo();
    fourDTween.cancel();
    motionBlock?.view.releaseFourD();
    surfaceMotionBlock?.view.releaseFourD();
    loadHints.clearPose();
  }

  // The one auto-motion path: the panel checkbox and canvas Space key both
  // land here, so camera orbit, rotor tumble, help wording, and the persisted
  // preference cannot diverge across dimensions.
  function applyAutoMotionToggle(checked: boolean): void {
    openedLink.letGo();
    autoMotionUserChoice = checked;
    autoOrbitOn = checked;
    fourDView.tumbleOn = checked;
    // A build replay may be temporarily forcing the active mechanism on. A
    // user choice made during that override becomes the value restored at the
    // end, while the finite showcase remains explicit and uninterrupted.
    if (replayShowcase !== null && replayShowcase.motionWasOn !== null) {
      replayShowcase.motionWasOn = checked;
      if (replayShowcase.fourD) {
        fourDView.tumbleOn = true;
        ui.setFourDTumbleActive(true);
      } else {
        autoOrbitOn = true;
      }
    }
    // The canvas help box opens by naming the motion, so a pause has to reach
    // it; ui.ts has already recorded the contextual flag on either input
    // path, and this repaint updates the canvas wording.
    ui.updateLabels(state);
    updateViewerPrefs({ autoMotion: checked });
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

  // Re-run the chaos game: the only path that changes point positions. Use
  // this for geometry edits, add/remove, presets, and explicit regenerate —
  // never for a mere palette change.
  //
  // Generation runs OFF the main thread: this snapshots the current state
  // into a request and hands it to cloudGenerator (at most one in flight,
  // latest wins — see cloud-generator.ts); everything that used to happen
  // synchronously after the chaos game — the 4D/3D view flip, the "fresh
  // visit" resets, the scene upload, the camera auto-fit — happens in
  // applyCloudResult when the result lands. During a drag the UI/camera stay
  // at full frame rate and the cloud is merely one generation behind, instead
  // of the whole app stalling for a synchronous O(numPoints) run per frame
  // (the residual problem at high point counts before the worker landed).
  //
  // Routes on the system's FLATNESS (see affine4.ts's systemIsFlat/
  // isFlatTransform via state.ts's systemIsNonFlat): a flat system — no
  // transform's `w` block in play, final transform included per its own
  // enabled semantics — takes the untouched 3D path, bit-identical to before
  // this system ever had a `w` extension; a non-flat one lifts every
  // transform (and the final lens, if enabled) through toTransform4 — worker-
  // side — and runs the 4D chaos game instead. `replaced` marks a WHOLE-SYSTEM
  // replacement (preset load / Surprise Me / snapshot restore) as opposed to
  // a mere geometry edit or an explicit Regenerate click, so a freshly loaded
  // non-flat system always gets resetFourDView()'s "fresh visit" treatment
  // even when the PREVIOUS system was already non-flat too (e.g. switching
  // from the double-rotation spiral straight to the pentatope). `fit` asks
  // the arrival handler to auto-frame the camera on the fresh result.
  let subjectFitPending = false;

  function regenerate(replaced = false, fit = false): void {
    // A document-true generation declares any in-flight morph over:
    // snap it — its terminal request goes out first, then this request
    // supersedes it (parking in the generator's latest-wins slot, whose
    // OR-merge keeps the terminal request's replaced/fit if they collapse).
    // Covers the explicit Regenerate click, a slider/drag's coalesced run,
    // and every other edit path that regenerates. No-op when no morph runs.
    snapMorph();
    // This request supersedes any coalesced run a drag/slider burst left
    // queued for the next frame — drop it so it can't fire a redundant second
    // request; the generator's own latest-wins slot handles anything already
    // in flight. Harmlessly a no-op when nothing is pending, including when
    // this call IS the coalesced run (the coalescer clears its handle before
    // invoking us).
    regenScheduler.cancel();
    // A pending subject fit arms this request: a discrete subject-block edit
    // replaced the cloud's subject wholesale, and the object the camera
    // should frame is somewhere else — the fit rides whichever regenerate
    // actually runs, so a superseding slider tick keeps the intent. Consumed
    // here so it can never surprise a later, unrelated regeneration.
    const fitIntent = fit || subjectFitPending;
    subjectFitPending = false;
    markLandedPointCloudStale();
    cloudGenerator.request(cloudParams(replaced, fitIntent));
  }

  /**
   * The whole-system-replacement regeneration: where a plain
   * `regenerate(true, fit)` would snap the display to the freshly loaded
   * system, this tweens it there — start (or chain-restart, see
   * MorphTween.start) a morph from the pre-load system toward the
   * document's new one, and let animate()'s per-frame poll stream the
   * interpolated generation requests. `from` must be captured BEFORE the
   * load mutated the document; `state` already IS the target here.
   * `durationMs` is the morph's length — the click-feedback default unless
   * a drift leg asks for its slower glide. Reduced motion opts out
   * entirely: the current snap behavior IS the reduced-motion path (the
   * `finish()` discard covers a morph left in flight when the OS preference
   * flipped mid-tween — the plain replaced request supersedes it whole).
   *
   * `seed` pins the morph's generation seed: a timeline playback leg passes
   * its deterministic per-leg seed (timeline.ts's legSeed) so every run of
   * the same timeline generates the same content stream; omitted, a fresh
   * random seed is rolled as ever. (A chained restart keeps the in-flight
   * morph's seed regardless — see MorphTween.start — which is itself the
   * timeline's own earlier leg seed during playback.)
   */
  function regenerateReplaced(
    from: MorphSystem,
    fit: boolean,
    durationMs = MORPH_TWEEN_MS,
    seed?: number,
  ): void {
    if (prefersReducedMotion()) {
      morphTween.finish();
      regenerate(true, fit);
      return;
    }
    // Supersede any coalesced pending run, exactly like regenerate() does —
    // the morph's own per-frame requests take over from here.
    regenScheduler.cancel();
    const target = currentMorphSystem();
    if (durationMs <= 0) {
      // A zero-length morph is a CUT (a timeline's first keyframe): send the
      // terminal request the morph would have ended on, now, under the same
      // pinned seed — not a tween whose first sample, taken on the very
      // millisecond it started, divides zero by zero. Any morph already in
      // flight is superseded whole: the document it was heading to is gone.
      morphTween.finish();
      morphFinalFit = fit;
      requestMorphSample({
        system: target,
        seed: seed ?? rollSeed(),
        final: true,
      });
      return;
    }
    const snapped = morphTween.start(
      from,
      target,
      seed ?? rollSeed(),
      // nowMs, not performance.now(): a timeline leg's morph must start on
      // the offline export's virtual clock, and animate() samples it with the
      // same clock.
      nowMs(),
      durationMs,
      (live, next) => {
        const ids = new Set([
          ...sceneCustomMeshIds(morphSnapshot(live)),
          ...sceneCustomMeshIds(morphSnapshot(next)),
        ]);
        return ids.size <= MAX_CUSTOM_MESH_RUNTIME_ASSETS;
      },
    );
    // A rapidly chained A -> B -> C morph can otherwise retain the union of
    // the live A/B intermediate and C, exceeding the explicit two-scene
    // working set. Snap to B first, then continue B -> C under the same seed.
    if (snapped) requestMorphSample(snapped);
    morphFinalFit = fit;
  }

  /** Project a morph system through the same scene dependency collector used
   * by cloudParams. The live target schedule remains in force during a
   * morph, while the interpolated transforms/final/trap replace its authored
   * endpoints. */
  function morphSnapshot(system: MorphSystem): SceneSnapshot {
    return {
      ...toSnapshot(state),
      transforms: system.transforms,
      finalTransform: system.finalTransform ?? undefined,
      shapeTrap: system.shapeTrap ?? undefined,
      tiling: system.tiling ?? undefined,
      sphairahedron: system.sphairahedron ?? undefined,
    };
  }

  /** The attractor-shaping subset of the live document (morph.ts's
   * MorphSystem) — a morph endpoint, and equally the system fields a plain
   * generation request snapshots. */
  function currentMorphSystem(): MorphSystem {
    return morphSystemOf(state);
  }

  /** Roll a fresh 32-bit generation seed — a live Math.random can't cross
   * postMessage, so every request carries an explicit one (see cloudParams). */
  function rollSeed(): number {
    return Math.floor(Math.random() * 0xffffffff);
  }

  // Send one morph sample as a generation request. Intermediates go out
  // replaced:false / fit:false at a capped point count, so the fresh-visit
  // view resets, the camera fit, and a preset's render-mode hint all fire
  // exactly once — on the terminal sample's request, which is the REAL
  // replaced request the suppressed load regenerate would have sent: full
  // point count, `fit` as remembered from the load, and the SAME pinned seed
  // as every intermediate, so the settled cloud is the flow's own endpoint
  // rather than a fresh re-roll.
  function requestMorphSample(sample: MorphSample): void {
    markLandedPointCloudStale();
    cloudGenerator.request(
      cloudParams(sample.final, sample.final && morphFinalFit, sample),
    );
  }

  // Snap any in-flight morph straight to its target by sending its terminal
  // request immediately — the ONLY cancellation shape MorphTween supports
  // (see morph-tween.ts's "No cancel()"). No-op when idle. Call sites mirror
  // cancelReplay's checklist: ordinary edits (applyEdit / regenerate),
  // entering a flame/solid render, and starting a build replay — while a NEW
  // replace-load deliberately does NOT snap (regenerateReplaced chain-restarts
  // the tween instead) and undo/redo discards rather than snaps (see
  // applyDecodedSnapshot).
  function snapMorph(): void {
    const sample = morphTween.finish();
    if (sample) requestMorphSample(sample);
  }

  /** Whether the live document's cloud, or a morph sample's, is 4D: what the
   * next landing will be, where `viewIs4D` is what the last one was. */
  function cloudIs4D(system = currentMorphSystem()): boolean {
    return scenePartsAreNonFlat(
      system.transforms,
      system.finalTransform,
      system.symmetry,
      state.depthLift,
      state.sphereInversion,
      state.mengerTwist,
      system.sphairahedron ?? state.sphairahedron,
    );
  }

  // Snapshot the current document into a generation request (see
  // cloud-worker-core.ts's CloudRequest). The seed is rolled here — a live
  // Math.random can't cross postMessage — which as a side effect makes each
  // generation a reproducible pure function of its request, exactly like the
  // flame/voxel renders' start commands.
  //
  // A morph sample overrides only the attractor-shaping fields and pins the
  // seed; everything else — point count, color-bake inputs — derives from
  // live state as usual. The 4D routing flag follows the SAMPLED system's own
  // flatness, not the document's: mid-morph a flat↔4D pair takes the 4D path
  // exactly while the interpolated maps carry live w blocks
  // (scenePartsAreNonFlat is sceneIsNonFlat's formula over bare parts: a
  // sphere-inversion block's own dimension wins, and without one it is
  // systemIsNonFlat's, so plain requests route identically to before).
  function cloudParams(
    replaced: boolean,
    fit: boolean,
    morph?: MorphSample,
  ): CloudParams {
    const { transforms, finalTransform, symmetry, tiling } =
      morph?.system ?? currentMorphSystem();
    const meshAssets = customMeshWires(
      morph ? morphSnapshot(morph.system) : toSnapshot(state),
    );
    return {
      transforms,
      finalTransform,
      // The scheduled-hybrid post-word reads the LIVE DOCUMENT even
      // mid-morph — deliberately not part of the morph sample, because the
      // schedule does not interpolate (lerpSystem never sees it): on a
      // replace-load the document already IS the target, so the TARGET's
      // block applies from the leg's first intermediate request — exactly
      // where the background SHAPE pops (pushBackground reads the current
      // document's shape the same way).
      schedule: state.schedule ?? null,
      // Raw authored state only. The worker resolves the estimator authority
      // radius, session clip pose and point-image plan in its own realm; a
      // resolved finite plan contains singleton metadata which structured
      // clone must not duplicate.
      tiling: tiling ?? null,
      // Balloon wins the presentation conflict. Keeping it in the same
      // request snapshot lets a delayed result disclose the policy it
      // actually generated under instead of consulting the live checkbox.
      balloonEcho: state.balloonEcho,
      // Intermediates run at the adaptive budget — sized from measured
      // generation latency so each frame's request fits in roughly one
      // animation frame on this device (morph-budget.ts), scaled by the
      // user's Morph Detail preference; the terminal sample and every
      // non-morph request use the full count.
      numPoints:
        morph && !morph.final
          ? morphBudget.budget(
              state.numPoints,
              // An offline export runs every intermediate at the scene's own
              // count: the adaptive budget is sized from MEASURED
              // device speed — exactly the nondeterminism the frame-exact
              // path exists to remove — and the driver awaits each
              // generation anyway, so there is no frame rate to protect.
              offlineExport !== null ? "full" : state.morphDetail,
            )
          : state.numPoints,
      seed: morph?.seed ?? rollSeed(),
      symmetry,
      // A sphere-inversion block replaces the transform system as the
      // cloud's subject (the worker samples its seed orbit), so it reads the
      // LIVE document like the schedule — never interpolated, the target's
      // block pops at a replace-load's first push — and decides `fourD`.
      // The Menger-carve block is the second subject block, after it (the
      // derivation's own order): Points draws menger-sample.ts's rejection
      // boundary sample of the carved surface. The sphairahedron block is
      // the third, and it INTERPOLATES (the family's decided morph stance —
      // the moduli lerp through buildSphairahedron): the request carries
      // the SAMPLE's block when a morph is in flight, whose cross-family/
      // one-sided pairs pop the target's block (lerpSphairahedron returns
      // it by reference), so both stances read one path.
      sphereInversion: state.sphereInversion ?? null,
      mengerTwist: state.mengerTwist ?? null,
      sphairahedron: morph?.system.sphairahedron ?? state.sphairahedron ?? null,
      // The depth lift reads the LIVE document like the schedule (it does
      // not interpolate): a nonzero w amount is 4D content.
      depthLift: state.depthLift ?? null,
      fourD: cloudIs4D(morph?.system),
      colorMode: state.colorMode,
      colorGamma: state.colorGamma,
      // Resolved here (not the bare selection) — the "custom" sentinel has
      // no payload to cross the wire with; see palette.ts's PaletteSpec.
      rampPalette: resolvePalette(state.rampPaletteId, state.customPalette),
      // Absent = legacy identity; a plain data payload, nothing to resolve.
      positionAxisColors: state.positionAxisColors,
      replaced,
      fit,
      ...(meshAssets.length > 0 ? { meshAssets } : {}),
    };
  }

  // Land a finished generation on the scene — everything that happens once
  // the chaos game result is in hand. Runs on the worker's reply, or inline
  // for the boot/fallback synchronous paths, so every step keys off the
  // RESULT (and the request that produced it), never off "whatever the
  // document looks like now" — except where reading live state is the point:
  // the stale-color guard and applyFourDColor's mode dispatch, which
  // deliberately let an edit that landed mid-flight win.
  function applyCloudResult(result: CloudResult, request: CloudRequest): void {
    const pointTilingDisclosureWasStale = !landedPointTilingMatchesAuthored;
    // A landing generation replaces the buffers a replay was revealing —
    // stop it and show the fresh cloud whole. (scene.setPoints* also clears
    // the prefix defensively, but the caption/cursor/count are app state.)
    cancelReplay();
    const reshaped =
      landedRequest !== null && cloudShapeEdited(landedRequest, request);
    landedRequest = request;
    landedPointSupport = {
      transforms: request.transforms,
      finalTransform: request.finalTransform,
      symmetry: request.symmetry,
      schedule: request.schedule,
    };
    const nonFlat = result.fourD;
    const wasNonFlat = viewIs4D;
    viewIs4D = nonFlat;
    if (nonFlat !== wasNonFlat) {
      scene.setFourDActive(nonFlat);
      // Re-gate the panel and the guide boxes on the flip. The edit that
      // requested this generation refreshed both at REQUEST time — against
      // the then-displayed (old) dimensionality, correctly matching the old
      // cloud still on screen — so the arrival that actually swaps the cloud
      // must refresh them again. Harmlessly idempotent for the paths that
      // refresh anyway (applyEdit); essential for the per-slider geometry
      // path (onTransformGeometry / onFinalTransformGeometry), where a
      // w-slider drag is a geometry edit that CAN flip flatness.
      ui.updateLabels(state);
      refreshGuides();
    }

    // Decide what this flatness/replacement change resets (four-d-view.ts):
    // a fresh visit to the 4D view, the mirrored fresh visit to the 3D
    // auto-orbit, and/or clearing a leftover 4D scaffold. The three
    // outcomes are mutually exclusive-ish (resetFourD needs nonFlat, the other
    // two need !nonFlat), so they read as independent guards here.
    const transition = viewTransition(nonFlat, wasNonFlat, request.replaced);
    // The awaited load's pending pose, or null — null too for an arrival
    // still in flight from a PREVIOUS load, which must not apply (nor, via
    // releasePose below, discard) a pose the NEXT load is waiting to land
    // (load-hints.ts).
    const pendingPose = loadHints.poseFor(request);
    let poseLanded = false;
    if (transition.resetFourD) {
      if (fourDTween.active) {
        // A timeline leg's rotor glide owns the view: the fresh-visit reset
        // would stomp it mid-flight (and the glide's next advance would
        // overwrite the reset anyway — a pointless flicker). The glide lands
        // the saved pose itself; nothing to do here.
      } else if (pendingPose) {
        // The loaded document carries its own 4D framing: apply it where the
        // fresh-visit baseline would otherwise land — the first non-flat
        // arrival of a morphing load shows the destination orientation
        // immediately, and the terminal replaced arrival re-applies it rather
        // than resetting a pose the load (or a just-finished timeline glide)
        // put there. Not consumed here: the release below keys off the
        // replaced request itself, so a morph's in-between arrivals can't
        // strand the terminal one pose-less.
        applyFourDPose(pendingPose);
        poseLanded = true;
      } else {
        resetFourDView();
      }
    }
    // The pending pose is armed for exactly one load; that load's own
    // replaced request IS its landing (even when it lands flat — a corrupt
    // document could pair a 4D pose with flat transforms), so release it
    // here rather than inside the nonFlat-gated branch above.
    loadHints.releasePose(request);
    if (transition.resetAutoOrbit) resetAutoOrbitView();
    if (transition.clearScaffold) {
      // scene.setFourDActive(false) (just above) restores the 3D material/
      // fog/background, but does NOT touch the scaffold — a separate scene
      // object that otherwise keeps tumbling over the 3D cloud forever.
      scene.setFourDScaffold(null);
      // The fall to flat also ends the preset scaffold's association (the
      // document that carried it is gone) — refreshSubjectGuides below
      // re-derives the subject arm for the new dimension.
      presetScaffoldEdges = null;
      scaffoldContent = "empty";
    }

    if (result.fourD) {
      // 4D projection path: upload raw xyz + separate w; the shader applies
      // the live rotor/projection. Color likewise lives in the shader (or is
      // rebaked just below), so the result carries no color buffer.
      fourDResult = result;
      sliceOutgrewCloud = false;
      // Canonical recolor metadata can add 16 bytes per tiled point. The
      // opposite-dimensional cache is never displayed and a later dimension
      // flip arrives with its own replacement result, so release it here
      // instead of retaining two large provenance buffers at once.
      lastResult = null;
      const b4 = result.bounds;
      const tiled = result.pointTiling?.availability === "active";
      scene.setPoints4(
        result.positions,
        result.w,
        result.pivot,
        result.radius,
        result.originRadius,
        tiled
          ? [
              Math.max(Math.abs(b4.minX), Math.abs(b4.maxX)),
              Math.max(Math.abs(b4.minY), Math.abs(b4.maxY)),
              Math.max(Math.abs(b4.minZ), Math.abs(b4.maxZ)),
              Math.max(Math.abs(b4.minW), Math.abs(b4.maxW)),
            ]
          : [
              (b4.maxX - b4.minX) / 2,
              (b4.maxY - b4.minY) / 2,
              (b4.maxZ - b4.minZ) / 2,
              (b4.maxW - b4.minW) / 2,
            ],
        result.center,
        result.tilingOriginRadius,
        result.pointTiling?.availability === "active"
          ? result.pointTiling.kind
          : undefined,
        () => cloudResultBalloonBall(request, result),
      );
      // A replaced landing brought (or will land) its own pose, or the
      // fresh-visit reset: only an edit in place, or a step over one, can
      // outdate a saved anchor.
      fourDView.landMiddle(
        scene.fourDSliceMiddle(
          request.replaced ? undefined : fourDView.sliceAnchor,
        ),
        reshaped && !request.replaced && !poseLanded,
      );
      // setPoints4 dropped the previous cloud's color attribute; re-point the
      // shader at the CURRENT mode's source (re-baking for the baked modes).
      applyFourDColor();
      landedPointTilingMatchesAuthored = pointRequestMatchesAuthored(request);
      ui.setPointCount(
        result.count,
        result.pointTiling,
        landedPointTilingMatchesAuthored,
      );
    } else {
      lastResult = result;
      fourDResult = null;
      scene.setPoints(
        result.positions,
        result.colors,
        result.tilingOriginRadius,
        result.pointTiling?.availability === "active"
          ? result.pointTiling.kind
          : undefined,
        () => cloudResultBalloonBall(request, result),
      );
      // The colors were baked worker-side at REQUEST-time mode/contrast/ramp
      // palette; if any changed while this generation was in flight, recolor
      // the fresh cloud from live state (recolor() reads the just-cached
      // lastResult) rather than flashing the stale palette. The rampPalette
      // and positionAxisColors compares are by reference — faithful, because
      // state updates are immutable (an edited gradient or axis-color triple
      // is always a fresh object, and legacy is `undefined` on both sides
      // when unset); a same-content re-resolution could only cause a
      // redundant recolor, never a missed one.
      if (
        request.colorMode !== state.colorMode ||
        request.colorGamma !== state.colorGamma ||
        request.rampPalette !==
          resolvePalette(state.rampPaletteId, state.customPalette) ||
        request.positionAxisColors !== state.positionAxisColors
      ) {
        recolor();
      }
      landedPointTilingMatchesAuthored = pointRequestMatchesAuthored(request);
      ui.setPointCount(
        result.count,
        result.pointTiling,
        landedPointTilingMatchesAuthored,
      );
    }

    // The scene gates lattice echoes against LANDED geometry, and the upload
    // above installs the finite origin ball before making its echo visible.
    // A sphere-inversion sample refuses the echo the same way.
    scene.setLandedSphereInversionCloud(result.generationCount !== undefined);
    scene.setBalloonEchoEnabled(state.balloonEcho);
    // The subject guides ride every Points arrival: a slider drag (or a
    // morph's intermediates) deforms the block's construction live — the
    // transform boxes' own per-tick rule, one subject over. The spec is
    // derived ONCE here and shared with the fit branch below (an empty
    // cloud frames the construction's own bound).
    if (result.pointTiling || state.tiling || pointTilingDisclosureWasStale) {
      ui.updateLabels(state);
    }

    // Auto-frame the camera on a whole-system load's fresh attractor —
    // deferred to arrival with everything else, so it frames the cloud
    // actually going on screen. While a fit-intent morph is still in
    // flight, its intermediates instead TRACK the camera onto the
    // morphing attractor's live bounds — the terminal sample's fit then
    // settles from an already-following pose instead of yanking across
    // however far the shape wandered during the tween. Deliberately reads
    // live state (morphTween/morphFinalFit/gestures): tracking is a
    // display-follow concern — "is a fit-morph showing RIGHT NOW, and is the
    // user's hand off the camera" — not a property of the request. The
    // gesture guard keeps an arrival from re-arming the chase the user's
    // grab just cancelled (cancelTween); once the hand lifts, the next
    // arrival resumes the follow, which is the same fit intent the terminal
    // sample lands anyway.
    // A preset's authored view (PRESET_VIEWS) takes the fit's place on its
    // own replaced landing, and the chase stands down while one waits: the
    // morph would otherwise follow the attractor toward a framing the
    // landing is about to replace.
    // The subject guides ride every Points arrival: a slider drag (or a
    // morph's intermediates) deforms the block's construction live — the
    // transform boxes' own per-tick rule, one subject over. Derived ONCE
    // here and shared with the fit branch below: an EMPTY cloud (the
    // infinite families draw no points) frames the construction's own
    // bound instead of a degenerate zero box at the origin.
    const subjectSpec = state.sphairahedron
      ? deriveSphairaGuides(state.sphairahedron)
      : null;
    refreshSubjectGuides(subjectSpec);
    // The classic light's marker sits outside the cloud that just landed.
    refreshSurfaceLightGuides();
    // Whatever this arrival frames, a fit-intent landing leaves the camera on
    // the explorer's cloud (or a preset's view over it): a forward Surface
    // entry owes its own fit of the object (surfaceFitOwed).
    if (request.fit) surfaceFitOwed = true;
    const presetView = loadHints.takeView(request);
    if (presetView) {
      applyPresetView(presetView);
    } else if (request.fit && result.count > 0) {
      fitCameraToAttractor();
    } else if (request.fit && subjectSpec) {
      // An empty cloud (the sphaira families' infinite constructions) has
      // nothing to frame — the fit would park the camera on a degenerate
      // zero box at the origin. The construction's own framing ball is the
      // truth the guides draw; frame that instead.
      fitCameraToGuideFrame(subjectSpec);
    } else if (
      morphTween.active &&
      morphFinalFit &&
      loadHints.view === null &&
      !gestures.gestureActive()
    ) {
      trackCameraToAttractor();
    }

    // A preset that declares a render-mode hint enters its renderer
    // HERE, when its whole-system replacement actually lands — not at click
    // time, when the camera still framed the previous attractor.
    // enterLoadedRenderMode carries the camera discipline that entry needs.
    // takeMode only yields for the awaited load's own replaced landing — a
    // stale replaced arrival leaves the hint armed.
    // A landing that did NOT fit the camera carries its own: a timeline
    // keyframe's saved pose, a gallery entry's or a restored document's
    // camera. That framing was authored in the renderer the hint re-enters,
    // so the entry keeps it rather than refitting over the top (a Surface
    // entry's bailout-ball fit used to cancel the pose glide this load
    // armed, on every playback).
    const target = loadHints.takeMode(request);
    const readyMade = loadHints.takeReadyMade(request);
    if (target !== null) {
      enterLoadedRenderMode(target, !request.fit, readyMade);
    }
    if (backgroundMorphHeld && request.replaced) {
      finishBackgroundMorphHold();
    } else if (!backgroundMorphHeld && state.background.mode === "flame") {
      // Ordinary geometry regeneration: the image follows the cloud only
      // after that cloud actually lands, never at slider-request time.
      requestFlameBackdrop();
    }
  }

  // The off-main-thread generation pipeline: a dedicated Worker runs
  // the chaos game (cloud-worker.ts around cloud-worker-core.ts's pure
  // generateCloud) and posts back transferable buffers — zero-copy, no SAB
  // needed since each result is consumed once (contrast the flame's live
  // tone-map, which re-reads its shared frames). CloudGenerator holds the
  // at-most-one-in-flight / latest-wins policy plus a permanent main-thread
  // fallback through the same generateCloud if the worker can't load (e.g. a
  // stale-deploy 404) or crashes — unlike the optional flame/solid overlays,
  // the live cloud IS the app, so it must outlive its worker. Constructed
  // eagerly so the worker script loads during boot and is warm by the first
  // drag; boot itself generates synchronously (generateSync below) so the
  // first paint still includes the cloud.
  const cloudGenerator = new CloudGenerator({
    createWorker: (onResult, onError) => {
      if (typeof Worker === "undefined") return null;
      const worker = new Worker(new URL("./cloud-worker.ts", import.meta.url), {
        type: "module",
      });
      return createWorkerHost<CloudRequest, CloudResult>(
        worker,
        onResult,
        (e) => {
          console.error(
            "Point-cloud worker failed; falling back to main-thread generation.",
            e,
          );
          onError();
        },
        // A reply that fails to deserialize (shouldn't happen for our own
        // structured-clonable results) would otherwise strand the in-flight
        // request forever — treat it like a crash.
        () => {
          console.error(
            "Point-cloud worker reply failed to deserialize; falling back to main-thread generation.",
          );
          onError();
        },
      );
    },
    computeSync: generateCloud,
    onResult: (result, request, elapsedMs) => {
      // Every generation calibrates the morph budget's per-point cost —
      // ordinary edits and boot included, so the FIRST morph intermediate
      // is already sized for this device (morph-budget.ts).
      morphBudget.note(elapsedMs, request.numPoints);
      applyCloudResult(result, request);
    },
  });

  // The surface render's empty-space-skipping grid builder: a worker-side
  // buildSurfaceGrid whose result the sphere tracer samples to skip provably
  // empty space. One request per 3D surface-session enter (the session
  // freezes its DE at start, so nothing invalidates a grid mid-session);
  // every session boundary re-stamps or cancels the outstanding id, so a late
  // build can never land on the wrong system. Unlike the cloud there is NO
  // sync fallback — a lost worker just means gridless (correct, slower)
  // marching, and the client stays quiet.
  //
  // A build that lands while a capture owns the tracer waits here first:
  // the grid is a live uniform write, and a capture's frame is traced
  // across many task turns.
  let pendingSurfaceGrid: { grid: SurfaceGrid; ticket: number } | null = null;
  // The scene's grid ticket at the outstanding request: the client only
  // delivers its latest request's build, so this is that build's ticket.
  let surfaceGridRequestTicket = -1;
  const applySurfaceGrid = (grid: SurfaceGrid, ticket: number): void => {
    // A build for a system the scene has since retargeted in place is
    // refused there (its floors bound the old DE), and changes nothing.
    if (!scene.setSurfaceGrid(grid, ticket)) return;
    // The tier loop treats this like any other invalidation: re-preview,
    // then re-settle — now with the faster march. An in-flight settle
    // job is superseded the same frame, so its gridless strips never mix
    // with grid-assisted ones on screen.
    scene.invalidate();
  };
  /**
   * Request the empty-space grid for `de`, the 3D system the WebGL tracer
   * has installed or retargeted to, under the scene's current grid ticket;
   * or cancel the outstanding request where the grid would be invalid (a
   * lattice session, a balloon shell inside the grid box, or the
   * `?surfacegrid` refusal). The session entry's request, and a
   * continuous-motion block's when it ends on the WebGL 3D arm.
   */
  function requestSurfaceGridFor(de: SurfaceDE, tiled: boolean): void {
    const valid =
      !tiled &&
      (!state.balloonEcho ||
        balloonClearsGridBox(
          buildBalloon(de, state.balloonRadius),
          surfaceGridSpec(de).halfExtent,
        ));
    if (!valid || surfaceGridOverride.refuse) {
      surfaceGrid.cancel();
      return;
    }
    const document = currentDocument();
    const meshAssets = customMeshWires(document);
    const meshBakes = customMeshBakeWires(document);
    surfaceGridRequestTicket = scene.surfaceGridTicket;
    surfaceGrid.request(
      de,
      surfaceGridOverride.resolution ?? undefined,
      meshAssets.length > 0 ? meshAssets : undefined,
      meshBakes.length > 0 ? meshBakes : undefined,
      // A pinned resolution is explicit: the worker skips its measured
      // pilot slab and builds exactly this grid, so the pin holds across
      // boots instead of being re-downshifted from wall-clock jitter.
      surfaceGridOverride.resolution !== null ? { explicit: true } : undefined,
    );
  }

  const surfaceGrid = new SurfaceGridClient({
    createWorker: (onResult, onError) => {
      if (typeof Worker === "undefined") return null;
      const worker = new Worker(
        new URL("./surface-grid-worker.ts", import.meta.url),
        { type: "module" },
      );
      return createWorkerHost<SurfaceGridRequest, SurfaceGridResult>(
        worker,
        onResult,
        onError,
        onError,
      );
    },
    onGrid: (grid) => {
      // A capture owns the tracer's uniforms for the whole of its drain.
      // Uploading a grid mid-drain keeps the SURFACE identical — the
      // floors are conservative either way — but changes the
      // march-step/skip-cap regime (the eroded-detail class) partway down
      // the frame, so rows traced before the upload sample it differently
      // from rows traced after. Hold it for the tick that owns the
      // uniforms again; the export is the only thing waiting on them.
      if (scene.surfaceCaptureBusy) {
        pendingSurfaceGrid = { grid, ticket: surfaceGridRequestTicket };
        return;
      }
      applySurfaceGrid(grid, surfaceGridRequestTicket);
    },
    onError: (error) => {
      console.warn(
        "Surface-grid worker failed; marching without empty-space skipping.",
        error,
      );
    },
  });

  // Coalesce the high-frequency regenerate() triggers — a guide-box drag's
  // pointermove and a panel slider's input both fire many times per frame —
  // to at most ONE generation request per animation frame. With the worker
  // pipeline this bounds request-building and postMessage traffic to frame
  // rate — and, in the generator's main-thread fallback mode, it is again all
  // that stops a single drag from running a whole chaos game on every input
  // event. Only the drag/slider sites schedule() through here; every one-shot
  // path still calls regenerate() directly (which cancels any pending frame
  // it has just superseded).
  const regenScheduler = createFrameCoalescer(
    () => regenerate(),
    (cb) => requestAnimationFrame(cb),
    (handle) => cancelAnimationFrame(handle),
  );

  // The "By Transform" slots a landed cloud's per-point indices address: the
  // document's transforms, or a sphere-inversion sample's generations
  // (cloud-worker-core.ts's generationCount), so one generation wears one hue
  // in Points as in Surface.
  function pointColorSlots(
    result: CloudResult,
  ): readonly Pick<Transform, "colorIndex">[] {
    return result.generationCount === undefined
      ? state.transforms
      : sphereInversionColorSlots(result.generationCount);
  }

  // Rebuild only the color buffer over the cached cloud and push it to the
  // scene. Leaves positions (and thus the RNG) untouched, so switching color
  // mode recolors the same shape instantly. No-op before the first generation.
  function recolor(): void {
    // In 4D the point color is owned by the 4D shader path (see
    // applyFourDColor below), not colorMode's CPU buffer.
    if (viewIs4D) return;
    if (!lastResult) return;
    const colors = buildColors(
      lastResult,
      pointColorSlots(lastResult),
      // The replay showcase presents by-transform coloring without ever
      // writing the document — folded here, the one place the displayed 3D
      // mode is derived.
      replayShowcase?.color ? "transform" : state.colorMode,
      state.colorGamma,
      resolvePalette(state.rampPaletteId, state.customPalette),
      state.positionAxisColors,
      lastResult.canonicalColorSource,
    );
    scene.setColors(colors);
  }

  // Point the 4D shader's color at the current fourDColor mode's source — the
  // w-depth modes are pure shader work (a side-color uniform pair from
  // W_SIDE_PALETTES), while the baked modes build a view-rotation-independent
  // per-point attribute from the cached 4D result — the 4D sibling of
  // recolor(), and like it never re-runs the chaos game. No-op before the
  // first 4D generation.
  function applyFourDColor(): void {
    if (!viewIs4D || !fourDResult) return;
    // The replay showcase's by-transform override — the 4D sibling of
    // recolor()'s fold, same display-only rationale.
    const mode = replayShowcase?.color ? "transform" : state.fourDColor;
    if (fourDColorNeedsAttribute(mode)) {
      scene.setFourDColorSource({
        // Height/Radius follow the shared ramp palette and contrast;
        // Position follows the shared contrast and Axis Colors. Modes without
        // those inputs ignore them.
        colors: buildColors4(
          fourDResult,
          pointColorSlots(fourDResult).length,
          mode,
          resolvePalette(state.rampPaletteId, state.customPalette),
          pointColorSlots(fourDResult).map((t) => t.colorIndex),
          state.colorGamma,
          state.positionAxisColors,
          fourDResult.canonicalColorSource,
        ),
      });
    } else {
      scene.setFourDColorSource({ sides: W_SIDE_PALETTES[mode] });
    }
  }

  // Paint the replay's spotlight step: by-transform colors with every map
  // EXCEPT `spotlight` dimmed to a ghost, so that one map's landings — a
  // shrunken copy of the whole attractor — read alone. Bakes "transform" mode
  // explicitly rather than through recolor()'s showcase fold: the fold is a
  // no-op override when the user's own mode already is "transform", but the
  // spotlight's dim must apply either way. `null` restores the showcase's
  // ordinary colors (the showcase refreshers, which are what the natural
  // spotlight→done transition wears into the finale). Display-layer only,
  // like everything else the replay touches: the baked buffer goes straight
  // to the scene, never through AppState.
  function applyReplaySpotlight(spotlight: number | null): void {
    replaySpotlight = spotlight;
    if (spotlight === null) {
      if (viewIs4D) applyFourDColor();
      else recolor();
      return;
    }
    if (viewIs4D) {
      if (!fourDResult) return;
      scene.setFourDColorSource({
        colors: dimColorsExcept(
          buildColors4(
            fourDResult,
            pointColorSlots(fourDResult).length,
            "transform",
            resolvePalette(state.rampPaletteId, state.customPalette),
            pointColorSlots(fourDResult).map((t) => t.colorIndex),
            1,
            undefined,
            fourDResult.canonicalColorSource,
          ),
          fourDResult.transformIndices,
          fourDResult.count,
          spotlight,
          SPOTLIGHT_DIM,
        ),
      });
    } else {
      if (!lastResult) return;
      scene.setColors(
        dimColorsExcept(
          buildColors(
            lastResult,
            pointColorSlots(lastResult),
            "transform",
            state.colorGamma,
            resolvePalette(state.rampPaletteId, state.customPalette),
            state.positionAxisColors,
            lastResult.canonicalColorSource,
          ),
          lastResult.transformIndices,
          lastResult.count,
          spotlight,
          SPOTLIGHT_DIM,
        ),
      );
    }
  }

  // The base map whose landing the replay's hop cursor is sitting on, read
  // off the displayed result's per-point transformIndices — base-map indexed
  // on both paths (each folds its kaleidoscope copies back to their base
  // map), exactly like by-transform coloring, so the index lines up with the
  // guide boxes. Null when the buffer isn't there to ask (a replay can only
  // have started over an arrived cloud, but the poll shares frames with
  // landings — stay defensive, not clever).
  function replayLandingMap(cursor: number | null): number | null {
    if (cursor === null) return null;
    const indices = viewIs4D
      ? fourDResult?.transformIndices
      : lastResult?.transformIndices;
    return indices?.[cursor] ?? null;
  }

  // Auto-fit the camera to a freshly-generated attractor: a whole-system
  // replacement (preset load / Surprise Me) can leave the previous camera
  // pointed at empty space or buried inside the new cloud, so glide
  // target/radius to frame it instead of leaving first impressions to luck.
  // theta/phi are left untouched — only the distance and the point being
  // orbited move, so the fractal swaps in place and the camera glides to meet
  // it. Never triggered by Regenerate or a geometry edit (those would fight
  // the user's own framing) — the whole-system-load paths set the generation
  // request's `fit` flag, and applyCloudResult calls fitCameraToAttractor
  // when that result lands, so the glide frames the cloud actually going on
  // screen. The glide itself — interpolation, reduced-motion snap, and the 4D
  // framing box (fourDFramingBounds) — lives in camera-tween.ts; this file
  // only decides WHICH bounds to frame and hands it the live camera
  // fov/aspect.
  const cameraTween = new CameraTween(
    orbit,
    // nowMs, not performance.now(): a timeline leg's pose glide must step
    // on the offline export's virtual clock.
    nowMs,
    prefersReducedMotion,
  );

  // The bounds a camera fit of the current view should frame: the 4D branch
  // synthesizes a rotation-invariant box (fourDFramingBounds — the framing
  // radius is a distance-from-pivot quantile, so one framing holds at every
  // tumble angle); the 3D branch is the latest run's trimmed-quantile box.
  // Both are the result's outlier-robust frame fields, NOT the raw
  // min/max bounds — a nonlinear variation's sparse flung points used to
  // inflate those until the attractor fit several times too small. Null
  // until a run exists.
  function attractorFramingBounds(): Bounds | null {
    if (viewIs4D) {
      return fourDResult
        ? fourDFramingBounds(fourDResult.pivot, fourDResult.frameRadius)
        : null;
    }
    return lastResult ? lastResult.frameBounds : null;
  }

  // Glide the camera to frame the current view's bounds. A no-op until a run
  // exists.
  function fitCameraToAttractor(): void {
    const bounds = attractorFramingBounds();
    if (!bounds) return;
    // A new whole-system frame starts from the ordinary lens even when the
    // Saved-view Continuous zoom mode remains armed. Fitting against a tiny
    // deep FOV would clamp at MAX_RADIUS and still crop the new attractor.
    orbit.resetLens();
    cameraTween.fitToBounds(bounds, {
      fov: orbit.fov,
      aspect: scene.camera.aspect,
    });
    syncContinuousZoomUi();
  }

  /**
   * The empty-cloud landing's frame: the subject construction's own
   * enclosing ball — the geometry the guides draw IS the object there
   * (a REFUSED block still draws nothing, and the guides show the
   * machinery instead; resolving infinite constructions now draw their
   * limit sets by the sweep). The same fit the attractor's frame gets,
   * aimed at the construction's bound; the 4D bound's projection sits
   * inside its xyz sphere, so a 3D fit is sound there too.
   */
  function fitCameraToGuideFrame(spec: SubjectGuideSpec): void {
    const { center, radius } = spec.frame;
    const r = Math.max(radius, 1e-6);
    const bounds = {
      minX: center[0] - r,
      maxX: center[0] + r,
      minY: center[1] - r,
      maxY: center[1] + r,
      minZ: center[2] - r,
      maxZ: center[2] + r,
      // The radial pair is unused by the fit's own math (boundsCenter +
      // fitRadius read the box), but an honest ball reads |p| from the
      // origin, not a zero floor.
      minR: Math.max(0, Math.hypot(center[0], center[1], center[2]) - r),
      maxR: Math.hypot(center[0], center[1], center[2]) + r,
    };
    orbit.resetLens();
    cameraTween.fitToBounds(bounds, {
      fov: orbit.fov,
      aspect: scene.camera.aspect,
    });
    syncContinuousZoomUi();
  }

  // The fit's morph-time sibling: retarget the tracking chase at the current
  // view's bounds, so the camera follows the morphing attractor frame by
  // frame instead of letting it wander off-screen until the terminal fit
  // yanks it back. Called per intermediate arrival — see applyCloudResult.
  function trackCameraToAttractor(): void {
    const bounds = attractorFramingBounds();
    if (!bounds) return;
    orbit.resetLens();
    cameraTween.track(bounds, {
      fov: orbit.fov,
      aspect: scene.camera.aspect,
    });
    syncContinuousZoomUi();
  }

  function formatZoomMagnification(magnification: number): string {
    if (magnification < 10) return magnification.toFixed(1);
    return Math.round(magnification).toLocaleString();
  }

  let lastContinuousZoomLimit: "numeric" | "work" | null = null;

  /** Keep the View disclosure and both Surface backends on the same zoom
   * plan. Sampled renderers name their fixed-data limit rather than implying
   * that optical magnification created new geometry. */
  function syncContinuousZoomUi(announceLimit = false): void {
    const magnification = orbit.infiniteZoom ? orbit.deepMagnification : 1;
    const surfaceDetail = scene.setSurfaceZoomMagnification(magnification);
    const zoom = `Zoom ${formatZoomMagnification(magnification)}×`;
    let status = zoom;
    if (surfaceActive()) {
      status += ` · detail depth ${String(surfaceDetail.depth)}/${String(MAX_DEEP_ZOOM_SURFACE_DEPTH)}`;
    } else if (state.renderMode === "points") {
      status += " · existing point sample";
    } else if (state.renderMode === "solid") {
      status += " · existing voxel grid";
    } else if (state.renderMode === "glass") {
      status += " · existing Glass skin";
    } else {
      status += " · camera frozen";
    }

    const limit = orbit.deepZoomLimitReached
      ? "numeric"
      : surfaceActive() && surfaceDetail.capped
        ? "work"
        : null;
    if (limit === "numeric") status += " · numeric limit";
    else if (limit === "work") status += " · detail-work limit";
    ui.setContinuousZoom(orbit.infiniteZoom, status);

    if (announceLimit && limit !== null && limit !== lastContinuousZoomLimit) {
      ui.flashToast(
        limit === "numeric"
          ? "Continuous zoom reached this renderer's numeric precision limit."
          : "Surface detail reached its bounded depth limit; Reset view is available.",
      );
    }
    lastContinuousZoomLimit = limit;
  }

  /**
   * The live orbit pose as a persistable document field. Attached by {@link
   * currentDocument} to every saved / shared / collection document — never
   * to undo-history snapshots (see SceneSnapshot.camera's doc).
   */
  function cameraPose(): CameraPose {
    return {
      target: [orbit.target[0], orbit.target[1], orbit.target[2]],
      radius: orbit.spherical.radius,
      theta: orbit.spherical.theta,
      phi: orbit.spherical.phi,
      ...(orbit.fov !== DEFAULT_CAMERA_FOV ? { fov: orbit.fov } : {}),
      ...(orbit.infiniteZoom ? { infiniteZoom: true } : {}),
      ...(orbit.roll !== 0 ? { roll: orbit.roll } : {}),
    };
  }

  /**
   * Restore a persisted orbit pose — the mirror of {@link cameraPose}.
   * Cancels any in-flight fit glide first: a restored pose IS the framing,
   * so nothing should keep gliding somewhere else.
   */
  function applyCameraPose(pose: CameraPose): void {
    cameraTween.cancel();
    orbit.target[0] = pose.target[0];
    orbit.target[1] = pose.target[1];
    orbit.target[2] = pose.target[2];
    orbit.spherical.radius = pose.radius;
    orbit.spherical.theta = pose.theta;
    orbit.spherical.phi = pose.phi;
    orbit.roll = normalizeRoll(pose.roll ?? 0);
    orbit.fov = clampCameraFov(pose.fov ?? DEFAULT_CAMERA_FOV);
    orbit.infiniteZoom =
      pose.infiniteZoom === true || orbit.fov < DEFAULT_CAMERA_FOV;
    syncContinuousZoomUi();
  }

  /**
   * Land a preset's authored view (PRESET_VIEWS) on its cloud's arrival:
   * the camera, and for a 4D scene the rotor and slice, normalized against
   * the landed cloud's own bounds (preset-view.ts) — the bounds the Surface
   * tracer multiplies the slice back out by. A view whose scene landed flat
   * keeps only its camera.
   */
  function applyPresetView(view: PresetView): void {
    applyCameraPose(presetCameraPose(view));
    if (view.fourD && viewIs4D && fourDResult) {
      applyFourDPose(
        presetFourDPose(
          view.fourD,
          fourDResult.bounds,
          scene.fourDSliceMiddle(),
        ),
      );
    }
    // The replace edit's debounce may have saved before its cloud arrived.
    // Persist the landed framing now so reload and Copy Link carry the same
    // camera and world slice; flushing adds no second undo checkpoint.
    editSession.flush();
  }

  // Grabbing the camera mid-glide should feel like a normal orbit, not a
  // fight with the animation — cancel outright on the next user gesture.
  // Capture phase so this runs before interactions.ts's own (bubble-phase)
  // listeners on the same canvas. (The auto-orbit needs no listener of its
  // own here: it polls interactions' gestureActive() each frame instead, and
  // composes with the tween anyway — theta vs. radius/target, disjoint
  // fields.)
  // A continuous-motion Surface leg's glide gives way the same way; a Flame
  // block's does not, since Flame's canvas takes no camera input to give way
  // to.
  const cancelTween = (): void => {
    cameraTween.cancel();
    surfaceMotionBlock?.view.releaseCamera();
  };
  const cancelTweenOptions: AddEventListenerOptions = {
    capture: true,
    passive: true,
  };
  scene.canvas.addEventListener("pointerdown", cancelTween, cancelTweenOptions);
  scene.canvas.addEventListener("wheel", cancelTween, cancelTweenOptions);
  scene.canvas.addEventListener("touchstart", cancelTween, cancelTweenOptions);

  // Flame render session: a dedicated Worker owns the supersampled
  // accumulation, the OOM guard, the throttled downsample, and (in transfer
  // mode) the tone-map (see flame-worker-core.ts) — this is thin glue that
  // spins one up per render and forwards UI events as messages. When the page
  // is cross-origin isolated (natively in dev via vite's server headers; in
  // production via the COOP/COEP-injecting service worker in sw/sw.ts, since
  // GitHub Pages cannot send those headers itself), the render upgrades to a
  // SharedArrayBuffer transport: the worker downsamples into shared
  // display-resolution buckets and THIS thread tone-maps a live view of them
  // (see presentSharedFrame), so exposure/gamma/vibrancy changes land
  // instantly with no worker round trip and nothing per-tick crosses but a
  // few scalars. Without isolation it falls back to the postMessage transfer
  // of a tone-mapped image. Either way the big oversampled accumulator never
  // leaves the worker. The shared-transport session: the two SAB-backed frame
  // slots this side allocated for the current render, plus which slot the
  // worker most recently told us to read (and its two scalars — maxHits, an
  // instrument, and hitMass, the sum of the slot's hits, which is the one
  // tonemapFlame input that isn't in the shared arrays: the tone-map's mean
  // deposited density normalizer). null whenever the
  // current render runs in transfer mode (not isolated, or the slots failed
  // to allocate).
  interface FlameSharedSession {
    frames: [SharedFrameBuffers, SharedFrameBuffers];
    width: number;
    height: number;
    last: { slot: number; maxHits: number; hitMass: number } | null;
  }
  let flameShared: FlameSharedSession | null = null;
  // What the CURRENT flame session actually accumulates at, i.e. what a
  // Save-PNG from it will actually be. Not the same number as
  // `scene.flameRenderSize(state.exportScale)`: `start` below shrinks that
  // target until the histogram fits the accumulator memory budget, and it is
  // the shrunken canvas the export composites. null between sessions.
  let flameRenderDims: { width: number; height: number } | null = null;

  // Why the CURRENT render's worker gave up on GPU (null while it hasn't):
  // remembered from the `gpuUnavailable` event so the subsequent `backend`
  // event's CPU note can say WHY it reads "CPU accumulation" — the absence of
  // that why is what made field reports of this flakiness undiagnosable.
  // Cleared by `clearNotes` on every fresh session start.
  let flameGpuUnavailableReason: "no-webgpu" | "error" | null = null;
  // A tiling edit replaces the worker, but it must not turn a device already
  // proven unavailable into another expensive GPU probe. Generic Flame entry
  // and non-tiling restarts retain the historical fresh-attempt behavior.
  let flameGpuFallbackHeldReason: "no-webgpu" | "error" | null = null;
  let activeFlameTilingOutcome: FlameTilingOutcome | undefined;
  let flameTilingPending = false;
  let retainFlameTilingDisclosureOnNextEntry = false;

  // Allocate the two shared display-resolution frame slots, or null to fall
  // back to transfer mode: when the page isn't cross-origin isolated the
  // SharedArrayBuffer constructor isn't even exposed, and when it is, the
  // slots (32 bytes per display pixel across both) can still lose to a
  // memory-constrained device — a fallback, not a failure, either way.
  function tryCreateFlameSharedSession(
    width: number,
    height: number,
  ): FlameSharedSession | null {
    if (!window.crossOriginIsolated || typeof SharedArrayBuffer === "undefined")
      return null;
    const bytes = Float64Array.BYTES_PER_ELEMENT;
    try {
      const frame = (): SharedFrameBuffers => ({
        hits: new Float64Array(new SharedArrayBuffer(width * height * bytes)),
        sumRGB: new Float64Array(
          new SharedArrayBuffer(width * height * 3 * bytes),
        ),
      });
      return { frames: [frame(), frame()], width, height, last: null };
    } catch {
      return null;
    }
  }

  // Tone-map the worker's most recent shared frame straight out of the live
  // shared buckets and put it on screen. Runs on a "sharedFrame"
  // notification AND directly from the exposure/gamma/vibrancy handlers —
  // the shared transport's whole payoff: a tone-map slider re-renders
  // immediately, even while the worker is deep inside an accumulate chunk.
  // Reading the last-notified slot is safe mid-accumulation: the worker
  // writes the OTHER slot next (double buffer), and the notification that
  // flips slots is what re-points `last` here first.
  function presentSharedFrame(): void {
    if (!flameShared?.last) return;
    const { frames, width, height, last } = flameShared;
    const frame = frames[last.slot];
    // A continuous-motion leg blends the tonemap with the system; the
    // document already holds the arrival's settings.
    const tonemapLook = flameLookOverride ?? state.flame;
    const image = tonemapFlame(
      viewFlameHistogram(
        width,
        height,
        frame.hits,
        frame.sumRGB,
        last.maxHits,
        last.hitMass,
      ),
      {
        exposure: tonemapLook.exposure,
        gamma: tonemapLook.gamma,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: tonemapLook.vibrancy,
        highlightPower: tonemapLook.highlightPower,
      },
    );
    scene.setFlameImage(image, width, height);
  }

  function settleFlameTilingOutcome(): void {
    if (!flameTilingPending) return;
    flameTilingPending = false;
    ui.setFlameTilingOutcome(activeFlameTilingOutcome, false);
    ui.updateLabels(state);
  }

  function handleFlameEvent(event: FlameWorkerEvent): void {
    switch (event.type) {
      case "progress":
        scene.setFlameImage(event.image, event.width, event.height);
        ui.setFlameProgress(event.iterationsDone, event.iterationsBudget);
        noteRenderProgress(
          "flame",
          event.iterationsDone,
          event.iterationsBudget,
        );
        flameSession.markFirstFrame();
        settleFlameTilingOutcome();
        break;
      case "sharedFrame":
        // Shared-mode counterpart to "progress": the frame is already in
        // the named shared slot; remember which one (plus its maxHits and
        // hitMass) and tone-map it here. The guard is defensive — a
        // sharedFrame can only arrive from a session this side started WITH
        // shared frames.
        if (flameShared) {
          flameShared.last = {
            slot: event.slot,
            maxHits: event.maxHits,
            hitMass: event.hitMass,
          };
          presentSharedFrame();
          ui.setFlameProgress(event.iterationsDone, event.iterationsBudget);
          noteRenderProgress(
            "flame",
            event.iterationsDone,
            event.iterationsBudget,
          );
          flameSession.markFirstFrame();
          settleFlameTilingOutcome();
        }
        break;
      case "restarted":
        // The worker just discarded its accumulation (a live palette/
        // supersample/symmetry restart, or the OOM fallback) — zero the
        // readout NOW instead of showing the stale pre-restart count until
        // the first post-restart chunk reports, seconds away on CPU. No
        // markFirstFrame: there is no frame yet.
        ui.setFlameProgress(0, event.iterationsBudget);
        noteRenderProgress("flame", 0, event.iterationsBudget);
        flameSession.invalidateFirstFrame();
        if (activeFlameTilingOutcome?.availability === "active") {
          flameTilingPending = true;
          ui.setFlameTilingOutcome(activeFlameTilingOutcome, true);
          ui.updateLabels(state);
        }
        break;
      case "supersampleNote":
        ui.setFlameSupersampleNote(event.effective, event.requested);
        break;
      case "backend":
        {
          const fallbackReason =
            flameGpuUnavailableReason ?? flameGpuFallbackHeldReason;
          ui.setFlameBackendNote(
            event.backend,
            event.adapter,
            // A CPU backend AFTER a gpuUnavailable is a fallback — say why,
            // briefly. A CPU backend with no preceding gpuUnavailable is just
            // a CPU render (GPU never attempted): no reason to show.
            // Wording per the render-backend disclosure's legibility lesson:
            // no API names inside negations — "WebGPU unavailable" was
            // field-misread as a positive WebGPU indicator (the eye catches
            // the API name, not the negation).
            event.backend === "cpu" && fallbackReason !== null
              ? fallbackReason === "no-webgpu"
                ? "no GPU API in this browser"
                : "GPU failed"
              : event.cpuReason === "variation-lanes"
                ? // This document only: a transform blends more variations
                  // (or their parameters) than the GPU slot holds.
                  "too many variations on one transform for GPU"
                : undefined,
            // Software adapters escalate the note to the warning tier
            // — SwiftShader accumulation must not pass as the GPU.
            event.software === true,
          );
        }
        break;
      case "gpuUnavailable":
        // The worker's GPU recovery ladder is exhausted — it will fall back
        // to CPU accumulation. Record the reason so the subsequent "backend"
        // event's CPU note can say WHY. No escalation: the worker's CPU path
        // is the correct, universal fallback.
        flameGpuUnavailableReason = event.reason;
        flameGpuFallbackHeldReason = event.reason;
        break;
      case "tilingOutcome":
        activeFlameTilingOutcome = event.outcome;
        flameTilingPending = event.outcome.availability === "active";
        ui.setFlameTilingOutcome(event.outcome, flameTilingPending);
        ui.updateLabels(state);
        break;
      case "estimating":
        ui.setFlameEstimating();
        break;
      case "estimateProgress":
        // Determinate work through the same readout/bar the iterations use;
        // the following progress/sharedFrame event restores the iteration
        // text (now at 100%) — see ui.setFlameEstimateProgress.
        ui.setFlameEstimateProgress(event.done, event.total);
        break;
      case "error":
        console.error(
          "Flame render failed to accumulate; returning to explorer.",
          event.message,
        );
        showRenderError(RENDER_ACCUMULATE_ERROR);
        flameSession.exit();
        break;
    }
  }

  // The one worker-host lifecycle every worker this file constructs shares,
  // so the detach-before-terminate discipline can't drift per site: attach
  // the message/error handlers behind a live gate (onmessageerror only when
  // the caller handles one), and a terminate that detaches them BEFORE
  // worker.terminate().
  function createWorkerHost<Command, Event>(
    worker: Worker,
    onEvent: (event: Event) => void,
    onError: (event: ErrorEvent) => void,
    onMessageError?: (event: MessageEvent) => void,
  ): { post: (command: Command) => void; terminate: () => void } {
    let live = true;
    worker.onmessage = (event: MessageEvent<Event>) => {
      if (live) onEvent(event.data);
    };
    worker.onerror = (event) => {
      if (live) onError(event);
    };
    if (onMessageError) {
      worker.onmessageerror = (event) => {
        if (live) onMessageError(event);
      };
    }
    return {
      post: (command) => worker.postMessage(command),
      terminate: () => {
        // Detach the handlers BEFORE terminating so a message the worker
        // already queued to this thread can't still reach a handler acting
        // for a host that has been torn down (a stale "error" exiting a
        // render session after re-entry; an already-queued reply reaching a
        // generator that has moved on). A terminated worker posts nothing
        // new; this closes the already-queued gap. The live gate is the
        // second half: a handler reference captured by an event already
        // dispatching stays inert.
        live = false;
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      },
    };
  }

  // Wraps the real flame Worker in a RenderSessionHandle so RenderSession's
  // start/post/exit can drive it uniformly (same shape the solid worker uses).
  function createFlameWorkerHost(): RenderSessionHandle<FlameWorkerCommand> {
    const worker = new Worker(new URL("./flame-worker.ts", import.meta.url), {
      type: "module",
    });
    return createWorkerHost<FlameWorkerCommand, FlameWorkerEvent>(
      worker,
      handleFlameEvent,
      (e) => {
        console.error("Flame worker crashed; returning to explorer.", e);
        showRenderError();
        flameSession.exit();
      },
    );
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
    if (!viewIs4D || !fourDResult) return undefined;
    const rotor = fourDView.matrix();
    // Tiling moves raw display images, while Height/Radius/Position belong to
    // the canonical source. Keep those frames independent: active render
    // workers replace the geometry frame with their certified carrier, but
    // color normalization must never follow that pivot.
    const colorSource = fourDResult.canonicalColorSource ?? fourDResult;
    const b = fourDResult.bounds;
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
    const { pivot: center, center: boxCenter, count } = fourDResult;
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
    if (activeFlameNonFlat) {
      flameSession.post({ type: "setFourDView", view });
    }
    if (
      activeSolidNonFlat &&
      (activeSolidWorkerView === null ||
        !sameFourDWorkerView(activeSolidWorkerView, view))
    ) {
      const needsRebuild =
        activeSolidWorkerView === null ||
        fourDWorkerViewNeedsRebuild(
          activeSolidWorkerView,
          view,
          state.solid.paletteId === "legacy" &&
            !fourDColorNeedsAttribute(state.fourDColor),
        );
      activeSolidWorkerView = { ...view, rotor: [...view.rotor] };
      if (needsRebuild) {
        activeSolidViewRevision = (activeSolidViewRevision ?? 0) + 1;
        // Close synchronously, not only when the worker's `restarted` reply
        // returns: Save PNG can be pressed in that round-trip gap and must
        // wait for this endpoint's atomic density/hierarchy pair. Color-only
        // endpoints whose active path does not consume W-ramp remapping keep
        // the current frame valid and deliberately do not close this gate.
        solidSession.invalidateFirstFrame();
        publishSampledSolidStatus(
          restartSampledSolidStatus(sampledSolidStatus, state.solid.iterations),
        );
      }
      solidSession.post({
        type: "setFourDView",
        view,
        // An inert color-only endpoint stages over the current valid frame,
        // so it deliberately retains that frame's revision. Advancing here
        // would make an in-flight valid grid look stale without promising a
        // replacement.
        viewRevision: activeSolidViewRevision,
      });
    }
  }

  /**
   * Snapshot the one shared balloon's Flame payload. The sphere is the one
   * the Points echo inverts through, while the shared document supplies
   * radius and tint. Returning `undefined` for off/missing geometry preserves the
   * accumulator's original one-splat path.
   */
  function flameBalloonEchoSnapshot(): FlameBalloonEcho | undefined {
    if (!state.balloonEcho) return undefined;
    let balloon = scene.flameBalloon(state.balloonRadius);
    if (!balloon && state.tiling && !isLatticeTilingSpec(state.tiling)) {
      // A held empty Points result has no sampled ball, but a current finite
      // Flame source can still be nonempty. Resolve its certified ball using
      // the same retained entry dimension/symmetry as the worker, so the echo
      // payload keeps the authored radius/tint across that empty-cloud gap.
      const symmetry =
        !viewIs4D && symmetryIsNonFlat(state.symmetry)
          ? { order: 1, plane: state.symmetry.plane }
          : state.symmetry;
      const resolution = resolvePointTilingSession(
        state.transforms,
        state.finalTransform ?? null,
        symmetry,
        state.schedule ?? null,
        state.tiling,
        true,
        viewIs4D,
      );
      if (resolution.status === "active") {
        balloon = buildBalloonFromBall(
          { center: [0, 0, 0], radius: resolution.originVisibleRadius },
          state.balloonRadius,
        );
      }
    }
    if (!balloon) return undefined;
    return {
      balloon,
      tint: hexToRgb01(state.balloonTint),
      tintStrength: state.balloonTintStrength,
      weight: DEFAULT_FLAME_BALLOON_ECHO_WEIGHT,
    };
  }

  function flameBalloonPaletteSnapshot() {
    return state.balloonEcho
      ? (resolveBalloonPalette(state) ?? undefined)
      : undefined;
  }

  /** Resolve and push Balloon's independent gradient to the Points, Solid,
   * and Surface scene renderers. Null is explicit inherit. Kept beside the
   * Flame snapshot because all four render arms read one state decision. */
  function syncBalloonPaletteToScene(): void {
    const palette = resolveBalloonPalette(state);
    scene.setBalloonPalette(palette ? buildPaletteLUT(palette) : null);
  }

  /** The decorative backdrop's own persistent worker. It uses the existing
   * flame protocol in transfer mode, but failures stay local: a backdrop is
   * optional and never falls back to synchronous work on the UI thread. */
  function createFlameBackdropWorker(
    onEvent: (event: FlameWorkerEvent) => void,
    onError: (error: unknown) => void,
  ) {
    if (typeof Worker === "undefined") return null;
    const worker = new Worker(new URL("./flame-worker.ts", import.meta.url), {
      type: "module",
    });
    return createWorkerHost<FlameWorkerCommand, FlameWorkerEvent>(
      worker,
      onEvent,
      onError,
      () =>
        onError(new Error("Flame backdrop worker reply failed to deserialize")),
    );
  }

  function applyFlameBackdropImage(image: FlameBackdropImage): void {
    if (
      state.background.mode !== "flame" ||
      state.sphereInversion ||
      state.sphairahedron ||
      backgroundMorphHeld
    ) {
      return;
    }
    scene.setFlameBackdropImage(image);
    // Only the newest request's image is ever delivered.
    flameBackdropDeliveredView = flameBackdropViewRefresh.requestedView;
    liveBackgroundSource = "flame";
    // The tie follows the delivered image's own palette (the source flips
    // gradient → flame exactly here; the placeholder push before it tied
    // nothing).
    syncFloorPaletteTie();
  }

  const flameBackdropGenerator = new FlameBackdropGenerator({
    createWorker: createFlameBackdropWorker,
    onImage: applyFlameBackdropImage,
    onError: (error) => {
      // Hold the last successful image (or the dark placeholder) and retry
      // lazily on the next authored change. Decorative failure is not a mode
      // failure and must not eject a full flame/solid/surface session.
      console.warn(
        "Flame backdrop generation failed; keeping prior source.",
        error,
      );
    },
  });

  /** The view the delivered image was drawn for (`?backdropstate`). */
  let flameBackdropDeliveredView: readonly number[] | null = null;
  /** Held while a Save PNG waits for its background, so the automatic
   * orbit/tumble cannot turn the cloud past the picture being drawn. */
  let backdropCaptureHold = false;

  /** Everything about the VIEW the backdrop is drawn from: the camera, the
   * canvas size and the 4D pose. Null while no backdrop should be drawn. The
   * panel inset is deliberately absent: the scene places the one centered
   * image for it. */
  function flameBackdropView(): readonly number[] | null {
    if (
      state.background.mode !== "flame" ||
      state.sphereInversion ||
      state.sphairahedron ||
      backgroundMorphHeld ||
      morphTween.active
    ) {
      return null;
    }
    const { width, height } = scene.flameBackdropRenderSize();
    const view = [...scene.flameProjectionMatrix(), width, height];
    if (viewIs4D) {
      view.push(...fourDView.matrix());
      if (fourDView.sliceOn) view.push(liveSliceCenter());
    }
    return view;
  }

  /** Snapshot only authored/current scene inputs. All quality and transport
   * knobs are fixed inside FlameBackdropGenerator's cheap CPU-only policy. */
  function requestFlameBackdrop(): void {
    const view = flameBackdropView();
    if (view === null) return;
    flameBackdropViewRefresh.noteRequested(view);
    const { width, height } = scene.flameBackdropRenderSize();
    const meshAssets = customMeshWires(currentDocument());
    flameBackdropGenerator.request({
      ...(meshAssets.length > 0 ? { meshAssets } : {}),
      transforms: state.transforms,
      finalTransform: state.finalTransform ?? null,
      projection: scene.flameProjectionMatrix(),
      width,
      height,
      // Fixed across refreshes: authored system/palette changes, not random
      // noise, decide how the echo changes.
      seed: 0x5f3759df,
      palette: resolveFlameBackdropPalette(state),
      order: state.symmetry.order,
      plane: state.symmetry.plane,
      twist: state.symmetry.twist ?? 0,
      // The scheduled-hybrid post-word, snapshotted like the full flame
      // session's start so the backdrop follows the same frozen plot order.
      schedule: state.schedule ?? null,
      // The depth lift, for the schedule's reason: the backdrop draws the
      // same plotted object the full flame session does.
      depthLift: state.depthLift ?? null,
      // Raw authored block: the worker resolves its typed-array plan in its
      // own realm before constructing the seeded stream. Absent preserves
      // the historical backdrop command and lifecycle shape.
      ...(state.tiling ? { tiling: state.tiling } : {}),
      // Only the legality bit: the backdrop deliberately omits the echo
      // payload itself while retaining finite tiling's ordinary image path.
      ...(state.balloonEcho ? { balloonEchoEnabled: true } : {}),
      fourD: fourDRenderSnapshot(),
    });
  }

  /** Keeps the backdrop drawn for the live view, whatever moved it. Motion
   * cannot call requestFlameBackdrop every frame: its trailing-edge debounce
   * would never elapse. */
  const flameBackdropViewRefresh = new FlameBackdropViewRefresh({
    busy: () => flameBackdropGenerator.busy,
    request: () => {
      requestFlameBackdrop();
      return flameBackdropGenerator.settle();
    },
    now: nowMs,
  });

  /** Whether a new backdrop waits for the view to hold still. Solid's and
   * plain Surface's compositors repaint one for free, so they follow a move
   * as Points does. Glass and a lit Surface trace the image itself, so each
   * one restarts their render; Flame and a 4D Solid bake their pose and take
   * a new one only where a turn ends. */
  function flameBackdropRestOnly(): boolean {
    return (
      state.renderMode === "glass" ||
      state.renderMode === "flame" ||
      (state.renderMode === "surface" &&
        (state.surface.lighting !== undefined || scene.surfaceRealLight)) ||
      (state.renderMode === "solid" && viewIs4D)
    );
  }

  /** One clip-export step of the live loop's follower, on the virtual clock:
   * a moving clip redraws its background at the same bounded cadence, and
   * the frame waits for it. */
  async function followFlameBackdropFrame(): Promise<void> {
    if (state.background.mode !== "flame") return;
    flameBackdropViewRefresh.tick(flameBackdropView());
    await flameBackdropGenerator.settle();
  }

  /** Wait until the backdrop is drawn for the view on screen. */
  async function settleFlameBackdropView(): Promise<void> {
    const view = flameBackdropView();
    if (view === null) return;
    if (flameBackdropViewRefresh.isStale(view)) requestFlameBackdrop();
    await flameBackdropGenerator.settle();
  }

  /** Release a replace-load hold only when its terminal cloud is actually on
   * screen. A gradient target snaps then; a flame target starts one debounced
   * render from the terminal system and keeps the held source until it lands. */
  function finishBackgroundMorphHold(): void {
    backgroundMorphHeld = false;
    backgroundTween.cancel();
    if (state.background.mode === "flame") {
      flameBackdropGenerator.resume();
      requestFlameBackdrop();
    } else {
      flameBackdropGenerator.suspend();
      pushBackground(resolveSceneBackground(state));
    }
  }

  // The flame render session: freeze the current camera and converge a flame
  // render of it in a fresh dedicated Worker. Entered only from the Render
  // button — never automatically — so the explorer stays the default,
  // always-interactive experience; exited on Back, on a render error, or on
  // an undo/redo. The enter/exit/terminate + first-frame-gate choreography is
  // shared with the solid session below through RenderSession
  // (render-session.ts); only the genuine flame specifics — the
  // SharedArrayBuffer transport and the `start` payload — live in these
  // injected deps. The defensive double-entry terminate lives in
  // RenderSession.enter, so `start` only builds and kicks off.
  const flameSession = new RenderSession<FlameWorkerCommand>({
    start: () => {
      // Phone/tablet-class devices: shared with the memory-budget computation
      // below, so only read matchMedia once.
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      // Device-aware memory budget for the supersampled accumulator.
      // Computed here because its inputs — deviceMemory (Chromium-only,
      // hence the cast; absent from TS's DOM lib) and pointer coarseness —
      // are main-thread/window facilities a worker can't reliably read.
      const maxAccumBuckets = flameAccumBudgetBuckets(
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        coarse,
      );

      // The render target: the screen buffer × the Export-size multiple
      // (scene clamps to its texture ceilings), then shrunk until the
      // histogram fits the accumulation budget even at supersample 1 — the
      // worker's own clampSupersampleToBudget can't go below 1×, and on a
      // phone overshooting the budget kills the tab rather than throwing (see
      // FLAME_ACCUM_FLOOR_BYTES). At 1× this is exactly the screen.
      const base = scene.flameRenderSize();
      let { width, height } = scene.flameRenderSize(state.exportScale);
      const over = Math.sqrt((width * height) / maxAccumBuckets);
      if (over > 1) {
        width = Math.floor(width / over);
        height = Math.floor(height / over);
      }
      // Scale the iteration budget with the export area so per-OUTPUT-PIXEL
      // sample density — brightness and noise — matches the 1× render the
      // budget slider was tuned against (see the worker command's
      // iterationsBudgetScale doc). 1 exactly at 1×.
      const iterationsBudgetScale = Math.max(
        1,
        (width * height) / (base.width * base.height),
      );
      const projection = scene.flameProjectionMatrix();
      const fourD = fourDRenderSnapshot();
      const seed = flameSeedOverride ?? nextRenderSeed();
      flameSeedOverride = null;
      activeFlameSeed = seed;
      activeFlameNonFlat = fourD !== undefined;

      // Post-clamp, so the export modal quotes the size that will actually
      // save rather than the size that was asked for.
      flameRenderDims = { width, height };
      flameShared = tryCreateFlameSharedSession(width, height);
      console.info(
        flameShared
          ? "Flame render: SharedArrayBuffer transport (cross-origin isolated)."
          : "Flame render: postMessage-transfer transport.",
      );
      const host = createFlameWorkerHost();
      const balloonPalette = flameBalloonPaletteSnapshot();
      const meshAssets = customMeshWires(currentDocument());

      // Post the `start` via the freshly-created host, NOT flameSession.post:
      // RenderSession.enter only stores this returned handle afterwards, so
      // flameSession.post can't reach the new session yet.
      host.post({
        type: "start",
        ...(meshAssets.length > 0 ? { meshAssets } : {}),
        transforms: state.transforms,
        finalTransform: state.finalTransform ?? null,
        projection,
        width,
        height,
        // Rolled through the shared helper so a timeline render keyframe
        // can pin it — see nextRenderSeed's doc.
        seed,
        requestedSupersample: state.flame.supersample,
        maxAccumBuckets,
        iterationsBudget: state.flame.iterations,
        iterationsBudgetScale,
        exposure: state.flame.exposure,
        gamma: state.flame.gamma,
        vibrancy: state.flame.vibrancy,
        ...(state.flame.highlightPower !== undefined
          ? { highlightPower: state.flame.highlightPower }
          : {}),
        estimatorRadius: state.flame.estimatorRadius,
        estimatorMinimumRadius: state.flame.estimatorMinimumRadius,
        estimatorCurve: state.flame.estimatorCurve,
        palette: resolvePalette(state.flame.paletteId, state.customPalette),
        balloonEcho: flameBalloonEchoSnapshot(),
        ...(state.balloonEcho ? { balloonEchoEnabled: true } : {}),
        // Optional by construction: omitted is the worker's exact inherit
        // path. Only send a resolved independent gradient while the balloon
        // is enabled, avoiding even a LUT build in an echo-off session.
        ...(balloonPalette ? { balloonPalette } : {}),
        order: state.symmetry.order,
        plane: state.symmetry.plane,
        twist: state.symmetry.twist ?? 0,
        // The scheduled-hybrid post-word, snapshotted at entry like the
        // transform set (document form for both dimensions — the worker's
        // 4D prepare lifts it).
        schedule: state.schedule ?? null,
        // The depth lift, snapshotted at entry like the schedule; a nonzero
        // w already routed this session 4D through systemIsNonFlat.
        depthLift: state.depthLift ?? null,
        // Raw document block: the worker resolves its typed-array plan in
        // its own realm before constructing the seeded Flame stream. Absent
        // preserves the historical worker command and lifecycle shape.
        ...(state.tiling ? { tiling: state.tiling } : {}),
        // SAB-backed views structured-clone by SHARING their buffers — the
        // worker sees the same memory these frames wrap, nothing is copied.
        sharedFrames: flameShared?.frames,
        // Try GPU unless a tiling-only replacement worker is carrying a
        // failure already learned by this live session. Both dimensions
        // consume an active tiling plan through the ordinary GPU path.
        gpuPreference: flameGpuFallbackHeldReason === null ? "auto" : "off",
        // Per-chunk throughput instrumentation, off unless `?flameperf`
        // asks.
        instrument: flamePerfEnabled(),
        // The entry 4D view, or undefined for the unchanged 3D path. Settled
        // manual edits later arrive through setFourDView.
        fourD,
      });
      return host;
    },
    clearNotes: () => {
      ui.setFlameSupersampleNote(null); // clear any note from a previous render before the fresh session reports its own.
      ui.setFlameBackendNote(null); // clear any note from a previous render before the fresh session reports its own.
      flameGpuUnavailableReason = null; // a fresh session gets a fresh GPU verdict.
      if (retainFlameTilingDisclosureOnNextEntry) {
        flameTilingPending = true;
        ui.setFlameTilingOutcome(undefined, true);
        retainFlameTilingDisclosureOnNextEntry = false;
      } else {
        activeFlameTilingOutcome = undefined;
        flameTilingPending = false;
        ui.setFlameTilingOutcome(undefined, false);
      }
    },
    resetProgress: () => {
      ui.setFlameProgress(0, state.flame.iterations); // reset from a previous render's "100%" rather than leaving it stale until the first progress event.
      renderComplete.flame = false; // ...and the completion flag with it: this fresh session hasn't met any budget yet.
      renderCoverage.flame = 0; // ...and its fraction form, so a waiting export reads 0% rather than the previous session's coverage.
    },
    activate: () => {
      state = setRenderMode(state, "flame");
      // The "auto" backdrop follows the active render's palette, so every
      // render-mode landing re-derives it — here and in the other sessions'
      // activate/deactivate.
      trackAutoBackground();
      refreshGuides();
      refreshUi();
    },
    deactivate: () => {
      activeFlameSeed = null;
      activeFlameNonFlat = false;
      flameSeedOverride = null;
      flameShared = null; // drop our half of the shared buffers; with the worker's half gone too, the SABs are collectable.
      flameRenderDims = null; // no session, no accumulation size.
      flameGpuFallbackHeldReason = null;
      retainFlameTilingDisclosureOnNextEntry = false;
      // Reset only the mode this session owns — the exact semantics the old
      // per-mode boolean had (clearing flameActive could never touch
      // solidActive), so an idempotent exit() while some OTHER mode is
      // showing can't yank the app out of it via a blind write.
      if (state.renderMode === "flame") {
        state = setRenderMode(state, "points");
        trackAutoBackground(); // the explorer's palette owns the backdrop again
        // Force the explorer to repaint over the frozen flame image: flame
        // and points share the one canvas, and returning to points is a
        // visible change that goes through no scene mutator — so with
        // auto-orbit off nothing else marks the frame dirty and
        // render-on-demand would leave the stale flame frame on screen until
        // the next camera move.
        scene.invalidate();
        // Release the export-scale accumulator canvas + GPU texture — the
        // flame sibling of exitSurfaceComputeSession's release-on-exit, and
        // the one chokepoint every LEAVE-THE-MODE exit passes through: a
        // manual mode switch and the worker error paths both call exit(). An
        // Export-size RESTART deliberately never gets here —
        // restartFlameRender calls enter(), whose re-entry path terminates
        // the old handle without running deactivate — so a restart keeps the
        // warm canvas and repaints seamlessly, and only a genuine departure
        // from flame mode pays the release.
        scene.exitFlameSession();
      }
      // Whatever late thumbnail correction this render still owed is owed
      // nothing now — the mode is over.
      dropStalePendingThumbnails();
      refreshGuides();
      refreshUi();
      // An offline export parked on this render: an early exit — worker
      // error, Back — terminated the worker, so no further progress event
      // will ever wake the driver; this is its signal to re-check (renderMode
      // left flame) and fall back to capturing points.
      notifyRenderSignal();
    },
    // The flame's first image lands: any entry saved during the startup gap
    // can now be re-photographed as the flame it was tagged with.
    onFirstFrame: () => applyPendingThumbnailPatches("flame"),
  });

  // The solid voxel render's worker-event handler: "grid" is this session's
  // first-frame signal (see RenderSession.hasFirstFrame), "error" falls back to
  // the explorer. The session itself — its start payload + enter/exit — is the
  // const solidSession below.
  function handleSolidEvent(event: VoxelWorkerEvent): void {
    switch (event.type) {
      case "grid":
        // A worker may finish an old chunk before it dequeues a newly posted
        // 4D endpoint. Its queued payload remains atomically self-consistent,
        // but it is not the endpoint main is waiting to display/capture.
        if (event.viewRevision !== activeSolidViewRevision) break;
        scene.setVoxelGrid(
          event.texture,
          event.size,
          event.boundsMin,
          event.boundsMax,
          event.hierarchy.status === "present" ? event.hierarchy : null,
          event.origin4 ?? null,
        );
        ui.setSolidBalloonAvailable(scene.solidBalloonAvailable());
        publishSampledSolidStatus(
          progressSampledSolidStatus(
            sampledSolidStatus,
            event.iterationsDone,
            event.iterationsBudget,
            event.size,
          ),
        );
        noteRenderProgress(
          "solid",
          event.iterationsDone,
          event.iterationsBudget,
        );
        solidSession.markFirstFrame();
        break;
      case "progress":
        if (event.viewRevision !== activeSolidViewRevision) break;
        // Counters-only label refresh (the displayed texture is already
        // final) — e.g. the budget slider moved on a finished render.
        publishSampledSolidStatus(
          progressSampledSolidStatus(
            sampledSolidStatus,
            event.iterationsDone,
            event.iterationsBudget,
          ),
        );
        noteRenderProgress(
          "solid",
          event.iterationsDone,
          event.iterationsBudget,
        );
        break;
      case "restarted":
        if (event.viewRevision !== activeSolidViewRevision) break;
        // Same contract as the flame's "restarted" case: zero the readout
        // the moment the worker discards its accumulation. Close the
        // first-frame gate too: the scene may still HOLD the preceding
        // density/hierarchy pair while this generation builds, but a capture
        // (and the Solid display branch) must not mistake that stale pair for
        // the settled rotor/slice/color/symmetry endpoint just requested.
        // The next atomic grid event installs matching density + hierarchy
        // and opens the gate again.
        solidSession.invalidateFirstFrame();
        publishSampledSolidStatus(
          restartSampledSolidStatus(sampledSolidStatus, event.iterationsBudget),
        );
        noteRenderProgress("solid", 0, event.iterationsBudget);
        break;
      case "resolutionNote":
        publishSampledSolidStatus(
          resolveSampledSolidResolution(
            sampledSolidStatus,
            event.effective,
            event.requested,
          ),
        );
        break;
      case "error":
        publishSampledSolidStatus(
          endSampledSolidStatus(sampledSolidStatus, "failed"),
        );
        console.error(
          "Solid render failed to accumulate; returning to explorer.",
          event.message,
        );
        showRenderError(
          `${sampledSolidStatusText(sampledSolidStatus)} — returning to the explorer.`,
        );
        solidSession.exit();
        break;
    }
  }

  // Resolve Solid's dimension-specific application arm. Flat sessions install
  // the live query fold over the canonical volume. 4D sessions ALWAYS clear
  // material tiling: their raw images are baked before projection in the
  // worker, and leaving a material block here would both draw the rejected
  // post-projection object and suspend the valid max-density hierarchy.
  function syncSolidTiling(): SolidTilingSessionResolution {
    const resolution = resolveSolidTilingSession(
      state.transforms,
      state.finalTransform ?? null,
      state.symmetry,
      state.schedule ?? null,
      state.tiling ?? null,
      state.balloonEcho,
      systemIsNonFlat(state),
    );
    scene.setVoxelTiling(
      resolution.status === "active" &&
        resolution.application === "material-live"
        ? resolution.resolved
        : null,
      resolution.status === "active" &&
        !isResolvedLatticeTiling(resolution.resolved)
        ? resolution.originVisibleRadius
        : null,
    );
    ui.setSolidTilingStatus(resolution);
    return resolution;
  }

  // The solid voxel render session: accumulate a world-space density
  // volume of the current system in a fresh worker. Its enter/exit/terminate +
  // first-frame-gate choreography is shared with the flame session above
  // through RenderSession (render-session.ts); its genuine difference is that
  // the volume is world-space — so, unlike the frozen flame view, the camera
  // stays LIVE while it converges (see animate()). Canvas guide targeting is
  // gated independently of the panel's preserved transform selection. The
  // defensive double-entry terminate lives in RenderSession.enter, so `start`
  // only builds and kicks off.
  const solidSession = new RenderSession<VoxelWorkerCommand>({
    start: () => {
      const tilingResolution = syncSolidTiling();
      let fourD = fourDRenderSnapshot();
      if (fourD) {
        let geometry = {
          center: [...fourD.center] as Vec4,
          halfExtents: [...fourD.halfExtents] as Vec4,
          boxCenter: [...(fourD.boxCenter ?? fourD.center)] as Vec4,
          invWAmp: fourD.invWAmp,
          carrierRadius: null as number | null,
        };
        if (
          tilingResolution.status === "active" &&
          tilingResolution.application === "worker-baked"
        ) {
          const radius = isResolvedLatticeTiling(tilingResolution.resolved)
            ? tilingResolution.resolved.presentation.outerRadius
            : tilingResolution.originVisibleRadius;
          geometry = {
            center: [0, 0, 0, 0],
            halfExtents: [radius, radius, radius, radius],
            boxCenter: [0, 0, 0, 0],
            invWAmp: 1 / Math.max(radius, 1e-6),
            carrierRadius: radius,
          };
        } else if (
          retainSolidGeometryFrameOnNextEntry &&
          activeSolidGeometryFrame !== null
        ) {
          geometry = {
            center: [...activeSolidGeometryFrame.center],
            halfExtents: [...activeSolidGeometryFrame.halfExtents],
            boxCenter: [...activeSolidGeometryFrame.boxCenter],
            invWAmp: activeSolidGeometryFrame.invWAmp,
            carrierRadius: activeSolidGeometryFrame.carrierRadius,
          };
        }
        fourD = {
          ...fourD,
          center: geometry.center,
          halfExtents: geometry.halfExtents,
          boxCenter: geometry.boxCenter,
          invWAmp: geometry.invWAmp,
          ...(geometry.carrierRadius === null
            ? {}
            : { entryCarrierRadius: geometry.carrierRadius }),
        };
        activeSolidGeometryFrame = geometry;
      }
      retainSolidGeometryFrameOnNextEntry = false;
      const seed = solidSeedOverride ?? nextRenderSeed();
      solidSeedOverride = null;
      activeSolidSeed = seed;
      activeSolidNonFlat = fourD !== undefined;
      activeSolidWorkerView = fourD ? fourDWorkerView() : null;
      activeSolidViewRevision = undefined;
      const worker = new Worker(new URL("./voxel-worker.ts", import.meta.url), {
        type: "module",
      });
      const handle = createWorkerHost<VoxelWorkerCommand, VoxelWorkerEvent>(
        worker,
        handleSolidEvent,
        (e) => {
          publishSampledSolidStatus(
            endSampledSolidStatus(sampledSolidStatus, "failed"),
          );
          console.error("Solid worker crashed; returning to explorer.", e);
          showRenderError(
            `${sampledSolidStatusText(sampledSolidStatus)} — returning to the explorer; try reloading.`,
          );
          solidSession.exit();
        },
      );

      // Post the `start` via the fresh handle — typed, so the payload is
      // checked — NOT solidSession.post: RenderSession.enter only stores this
      // returned handle afterwards, so solidSession.post can't reach it yet.
      const meshAssets = customMeshWires(currentDocument());
      handle.post({
        type: "start",
        ...(meshAssets.length > 0 ? { meshAssets } : {}),
        transforms: state.transforms,
        finalTransform: state.finalTransform ?? null,
        resolution: state.solid.resolution,
        // The authored Color Mode selected through Points or Solid carries
        // into the voxel colors; entry seeds it and atomic commands keep it live.
        colorMode: state.colorMode,
        // Seeded alongside colorMode so the solid render's baked-in
        // LUT/position coloring matches the explorer's contrast.
        colorGamma: state.colorGamma,
        palette: resolvePalette(state.solid.paletteId, state.customPalette),
        // The height/radius ramps' gradient palette, snapshotted at
        // entry exactly like colorMode/colorGamma above — it only matters
        // while `palette` is "legacy" (the colorMode-driven path), and the
        // shared Color editor's atomic command keeps it current in-session.
        rampPalette: resolvePalette(state.rampPaletteId, state.customPalette),
        // Seeded at entry, then kept live by the atomic Color command.
        positionAxisColors: state.positionAxisColors,
        iterationsBudget: state.solid.iterations,
        // Rolled through the shared helper so a timeline render keyframe
        // can pin it — see nextRenderSeed's doc.
        seed,
        // Device-aware exact peak budget for the retained grid, packed
        // texture, and matching hierarchy — the same two main-thread-only
        // signals, for the same reasons, as flame's maxAccumBuckets above.
        maxBytes: voxelAccumBudgetBytes(
          (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
          window.matchMedia("(pointer: coarse)").matches,
        ),
        order: state.symmetry.order,
        plane: state.symmetry.plane,
        twist: state.symmetry.twist ?? 0,
        // The scheduled-hybrid post-word, snapshotted at entry like the
        // transform set — the flame start's field, verbatim.
        schedule: state.schedule ?? null,
        // The depth lift, snapshotted at entry like the schedule; a nonzero
        // w already routed this session 4D through systemIsNonFlat.
        depthLift: state.depthLift ?? null,
        // Raw document block: only a 4D worker consumes it, resolving its
        // typed-array plan in-realm before constructing the seeded orbit.
        // Flat Solid keeps today's material-only fold.
        ...(state.tiling ? { tiling: state.tiling } : {}),
        ...(state.balloonEcho ? { balloonEchoEnabled: true } : {}),
        // The entry 4D view, or undefined for the unchanged 3D path. Settled
        // manual edits later arrive through setFourDView.
        fourD,
      });
      return handle;
    },
    clearNotes: () => {
      // The fresh status model clears the previous memory fallback before the
      // worker reports its effective grid.
      // The arriving grid will replace this optimistic placeholder with its
      // measured centre-density verdict. Do not carry a previous system's
      // refusal through the first-frame gap.
      ui.setSolidBalloonAvailable(true);
    },
    resetProgress: () => {
      publishSampledSolidStatus(
        beginSampledSolidStatus(state.solid.resolution, state.solid.iterations),
      );
      renderComplete.solid = false; // ...and the completion flag with it, like the flame session's resetProgress.
      renderCoverage.solid = 0; // ...and its fraction form, likewise.
    },
    activate: () => {
      state = setRenderMode(state, "solid");
      if (offlineExportPending) {
        ui.setTimelineExportProgress(
          `waiting · ${sampledSolidStatusText(sampledSolidStatus)}`,
        );
      }
      trackAutoBackground(); // see the flame session's activate
      refreshGuides();
      refreshUi();
    },
    deactivate: () => {
      if (sampledSolidStatus.phase === "active") {
        publishSampledSolidStatus(
          endSampledSolidStatus(sampledSolidStatus, "cancelled"),
        );
      }
      activeSolidSeed = null;
      activeSolidNonFlat = false;
      activeSolidWorkerView = null;
      activeSolidGeometryFrame = null;
      retainSolidGeometryFrameOnNextEntry = false;
      activeSolidViewRevision = undefined;
      solidSeedOverride = null;
      // Reset only the mode this session owns — see the flame session's
      // deactivate for why this is not a blind write.
      if (state.renderMode === "solid") {
        state = setRenderMode(state, "points");
        trackAutoBackground(); // see the flame session's deactivate
        // Repaint the explorer over the last raymarched frame — see the flame
        // session's deactivate; the solid volume shares the same one canvas
        // and the same render-on-demand gate.
        scene.invalidate();
      }
      dropStalePendingThumbnails(); // see the flame session's deactivate
      refreshGuides();
      refreshUi();
      // A parked offline export's early-exit wake — see the flame
      // session's deactivate.
      notifyRenderSignal();
    },
    // The first accumulated grid: the solid twin of the flame session's own
    // late-thumbnail correction.
    onFirstFrame: () => applyPendingThumbnailPatches("solid"),
  });

  // The surface render session: sphere-trace the attractor as an implicit
  // surface against the analytic distance estimator. No worker and no
  // accumulation — buildSurfaceDE is pure math (analytic inverses + a small
  // seeded bounding probe, a few ms) and the whole "session" is GPU uniforms,
  // so the render is ready the moment start() returns. The RenderSession
  // skeleton still buys the choreography every render shares:
  // exit-on-undo/redo (via applyDecodedSnapshot's switchRenderMode), error →
  // exit, and the repaint-on-leaving discipline. Like the solid render the DE
  // is world-space, so the camera stays LIVE.

  // Whether the ACTIVE surface session traces the 4D DE — frozen at start()
  // together with the DE itself (the session snapshots geometry at enter;
  // the live document's flatness may drift until the next enter). Gates
  // tickRender's per-frame rotor/slice push.
  let surfaceSessionIs4D = false;
  let surfaceLatticePresentation: ResolvedLatticePresentation | null = null;
  // False while the live 4D surface session cannot take a slab at all
  // (a swirl final or condensation — `slabSupported4` — or the lattice
  // Space tiling arm), where the view pushes clamp the slice thickness to
  // 0 and the panel disables the row with its reason. Spherefold/mandelbox
  // fold sets ARE supported through the bounded midpoint cover, tiled or
  // not (the finite wall split composes with it); only the lattice walls
  // have no crossing enumeration. Session-scoped like the flag above.
  let surface4SlabAvailable = true;

  // Monotonic token guarding the async shader-compile gate: each
  // start() takes a fresh one, and a compile promise resolving for a
  // superseded session (exited, or re-entered with a different system) must
  // not mark the CURRENT session's first frame or report its progress.
  let surfaceCompileToken = 0;

  // --- The WebGPU compute path for FOLD 3D surface sessions ---
  //
  // The spike's measured verdict on real Iris Xe: the WGSL image kernel
  // traces mandelboxKifs at ~49µs/ray where the WebGL fragment tracer is
  // unbounded (>1300µs/ray), compiles in ~0.1-0.3s where the fold GLSL links
  // in ~25s on Mesa, and its bounded multi-pass dispatch respects the i915
  // watchdog by construction — so fold sessions PREFER compute when a WebGPU
  // adapter exists, and the WebGL fragment tracer stays THE fallback
  // (affine/escape/lens/4D sessions never route here at all). `?surfacegl`
  // forces the WebGL path (the ?flameperf-style escape hatch); a device
  // loss sets the one-way "failed" memo and re-enters, which routes the
  // same system through the WebGL branch — grid build included, since the
  // compute path skips the grid request on purpose (49µs/ray was measured
  // gridless; the multi-second fold grid build buys nothing this path
  // needs — measure before wiring). The block carries its REASON so the
  // WebGL session's detail token can say why compute passed — "flag" is
  // the user's own ?surfacegl escape hatch (a deliberate choice needs no
  // caveat), "unavailable" is a missing adapter, "failed" a create failure
  // or device loss. Only "failed" is one-way for the page's life (a dead
  // device never returns — the onLost/settle latches); "unavailable" is
  // the recoverable class — the GPU process comes up — so the boot ladder
  // retries before latching it and the session door re-probes a stale
  // verdict (surface-compute-reprobe.ts, wired below); "flag" is one-way
  // by choice.
  const surfaceQuery = new URLSearchParams(window.location.search);
  // Renderer-only lattice presentation diagnostics. The executable edge
  // gate sweeps candidate fade/window pairs through these query values; they
  // never enter AppState, persistence, copied links, undo, or authoring UI.
  // Invalid/partial pairs fall back to the frozen module policy.
  const latticePresentationPolicy = (():
    LatticePresentationPolicy | undefined => {
    const outerRaw = surfaceQuery.get("latticewindow");
    const fadeRaw = surfaceQuery.get("latticefade");
    if (outerRaw === null && fadeRaw === null) return undefined;
    const outerRadiusMult = outerRaw === null ? NaN : Number(outerRaw);
    const fadeStartRadiusMult = fadeRaw === null ? NaN : Number(fadeRaw);
    return Number.isFinite(outerRadiusMult) &&
      outerRadiusMult >= 1 &&
      Number.isFinite(fadeStartRadiusMult) &&
      fadeStartRadiusMult >= 0 &&
      fadeStartRadiusMult <= outerRadiusMult
      ? { outerRadiusMult, fadeStartRadiusMult }
      : undefined;
  })();
  let surfaceComputeBlock: SurfaceComputeBlock | null = surfaceQuery.has(
    "surfacegl",
  )
    ? "flag"
    : null;
  // When the "unavailable" class was last latched or re-failed (nowMs()),
  // the session door's re-probe stale gate reads it. 0 never reads as
  // fresh: a page that never latched has no door probe to make.
  let surfaceComputeUnavailableAt = 0;
  // `?surfacecompute` is `?surfacegl`'s mirror: it makes a session PREFER the
  // compute tracer on the shapes whose routing rule sends them to WebGL. That
  // is plain affine 3D alone — 4D above symmetry order 1 used to be the other
  // one, and this flag is how it stopped being: the rule sending it to WebGL
  // could not be re-measured until the flag existed, and once it could, it
  // was 12x wrong. The remaining rule is a performance verdict, not a
  // capability one (`core:"affine"` serves that shape in production already),
  // so this selects a supported path and never a new one.
  //
  // It exists because a routing verdict that cannot be re-measured cannot be
  // maintained. Without it the two arms are comparable only on the shapes
  // where they already overlap, so a rule that was right when it was written
  // can only be confirmed, never overturned. `?surfacegl` WINS if both are
  // given: a block refuses `surfaceComputeAvailable()` first and this flag
  // never sees the branch (and the "flag" verdict, unlike "unavailable", is
  // one-way by choice — the re-probe never overrules the user's own hatch).
  const surfaceComputeForced = new URLSearchParams(window.location.search).has(
    "surfacecompute",
  );
  // `?motionfps=N` — the motion-clip rate override the verification gate
  // uses to record a 2-3 frame clip (see resolveMotionExportFps). The
  // encoder probe and the driver's frame clock read the SAME value, so a
  // gated clip's timing stays authored. GATE-ONLY and invisible: a clip's
  // rate is otherwise the user's own session slider (motionClipFps below),
  // and the override WINS over it — a gate must not depend on session
  // state it cannot see. A garbage value behaves as absent (the knob):
  // the NaN fallback marks the invalid branch, which Number.isFinite
  // folds to null.
  const motionFpsParam = new URLSearchParams(window.location.search).get(
    "motionfps",
  );
  const motionFpsOverride = ((): number | null => {
    if (motionFpsParam === null) return null;
    const fps = resolveMotionExportFps(motionFpsParam, Number.NaN);
    return Number.isFinite(fps) ? fps : null;
  })();
  // `?surfacemaxrays=N` stands in for the device's own per-frame ray ceiling
  // — the ?surfshadewidth-style escape hatch for the sizing that ceiling
  // drives. A real device only bands an export at 2-4x (~8-32M rays), which
  // is minutes of tracing to look at; pretending the ceiling is small bands a
  // CHEAP export the same way, which is what
  // scripts/surface-export-tile.verify.mjs measures against the untiled arm —
  // and what turns a field report into an answer.
  const surfaceComputeMaxRaysFlag = ((): number | null => {
    const raw = new URLSearchParams(window.location.search).get(
      "surfacemaxrays",
    );
    const n = raw === null ? NaN : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  // Modern Firefox EXPOSES navigator.gpu while requestAdapter() can still
  // return null (WebGPU ships progressively per platform), so the sync
  // supported() gate admits fold-4D entry on the OBJECT alone and the
  // failure then surfaces as a mid-entry toast + mode exit — a user who
  // misses the toast just sees no preview ever appear. Probe a real
  // adapter at boot and latch the same block a failed create() would have
  // set: the eligibility gate then refuses fold-4D up front with the
  // honest note, and every compute-preferring shape routes its WebGL
  // fallback directly instead of through a doomed create(). A session
  // already mid-entry when the probe lands keeps its own create() verdict
  // — same end state, narrower window.
  //
  // The verdict is the RECOVERABLE class, so the boot probe is a LADDER
  // (surface-compute-reprobe.ts), not a one-shot: it re-asks a fresh
  // requestAdapter() on a short doubling backoff before the latch, because
  // the probe races Chrome's GPU-process initialization and losing the
  // race was the DEFAULT outcome of a fresh page (measured 6/6 on the AMD
  // RX 7900 XTX, 2026-10-10 — a silently-WebGL page on a compute-capable
  // machine). A mid-latch from a create() failure recovers here too: a
  // ladder success clears an "unavailable" block whatever set it. The
  // session door's re-probe below covers the stragglers a ladder this
  // short cannot.
  //
  // A probe verdict lands through one of two noters — recovery clears and
  // re-derives the panel gate, a fresh failure stamps the verdict time the
  // door's stale gate reads — so the ladder and the door share one answer
  // instead of duplicating the latch.
  function noteSurfaceComputeRecovery(): void {
    if (surfaceComputeBlock === "unavailable") {
      surfaceComputeBlock = null;
      refreshSurfaceEligibility();
    }
  }

  function noteSurfaceComputeUnavailable(): void {
    if (surfaceComputeBlock === null) {
      surfaceComputeBlock = "unavailable";
      refreshSurfaceEligibility();
    }
    if (surfaceComputeBlock === "unavailable") {
      surfaceComputeUnavailableAt = nowMs();
    }
  }

  let bootProbe: Promise<void> = Promise.resolve();
  if (surfaceComputeBlock === null && SurfaceComputeRenderer.supported()) {
    bootProbe = probeAdapterWithRetries({
      probe: () => SurfaceComputeRenderer.probeAdapterFresh(),
    }).then((ok) => {
      if (ok) noteSurfaceComputeRecovery();
      else noteSurfaceComputeUnavailable();
      glassAdapterAvailable = ok;
      refreshGlassEligibility();
    });
  } else if (glassAdapterAvailable) {
    bootProbe = probeGlassAdapter();
  }
  let surfaceComputeRenderer: SurfaceComputeRenderer | null = null;
  // Latest-wins preview coalescing: `pending` latches every invalidation,
  // the single driver loop re-checks it after each completed frame — a
  // drag presents previews at whatever rate frames finish, each with the
  // freshest camera, instead of restarting (and never finishing) per rAF.
  let surfaceComputePreviewFlight = false;
  /** The {@link SurfaceComputeRenderer.targetRevision} the last presented
   * preview drew. */
  let surfaceComputePreviewRevision = -1;
  let surfaceComputePreviewPending = false;
  // The preview in flight is the unbudgeted COMPLETION pass — the one preview
  // frame that can outlive an invalidation, so the kick path cancels it
  // explicitly instead of waiting out a wall budget.
  let surfaceComputePreviewCompleting = false;
  let surfaceComputeSettleFlight = false;
  // Memo key of the last completed offline-export force frame: dwell
  // frames re-present it instead of re-tracing seconds of identical
  // pixels (the strip path re-traces per frame — affordable there only
  // because affine systems are cheap; a fold settle is not).
  let surfaceComputeForceKey: string | null = null;
  // Fraction of the in-flight compute SETTLE's rays fully resolved (the
  // progress row's compute-path feed — null outside a settle, so the row
  // hides exactly like the strip path's idle state).
  let surfaceComputeSettleProgress: number | null = null;
  /** What to say if this session's first settle renders NOTHING —
   * armed by the routing that knows which object is being marched, fired by
   * the settle that knows whether any ray hit it. Null for the IFS arms,
   * whose attractors are non-empty by the gate's own contraction test, and
   * outside a surface session. */
  let surfaceBlankNotice: (() => void) | null = null;
  /**
   * Samples per pixel the compute SETTLE traces. Previews stay at 1 — a
   * preview exists to be cheap, and its whole job is to be replaced.
   *
   * WHY IT IS ON BY DEFAULT, with no setting to turn it off. Pass 0 is the
   * pre-supersampling settle exactly — same rays, same wall, same image,
   * and it presents its partials the way it always did — so nothing a
   * user had before arrives later or looks different. Every pass after it only
   * refines, presents when it lands, and dies the instant the camera moves
   * (the renderer's own token). So the cost is paid only by a parked view,
   * which is the one case where the extra quality is what the user is
   * waiting for, and the progress row discloses the passes as they run
   * rather than guessing at anyone's patience (the no-automatic-give-up
   * line).
   *
   * EIGHT, not sixteen: 16 spp was measured removing 67-73% of the
   * impulse rate, but its own coverage curve is steepest early — the
   * distribution's tail is what the last doublings buy — and eight keeps a
   * settle's total wall inside the same order of magnitude as the frame the
   * user already waited for.
   */
  /**
   * Below this fraction of a settle's rays hitting anything, the session
   * says so. NOT zero, which was the second cut's mistake and would
   * essentially never fire: the marcher accepts a hit at `uAcceptPixelEps`
   * — the settle frame's pixel footprint, far coarser than any analytic
   * epsilon — so a few rays catch even a system scaled so hard that every
   * orbit escapes on its first pass.
   *
   * MEASURED at the entry pose, 1024x640 = 655360 rays. The nine shipped
   * Escape-time presets hit 32752-67313 rays (5.0-10.3%), the thinnest of
   * them being `mandelboxRings`, which is a DUST of filaments with no
   * measurable volume at all. A Mandelbox pre-scaled by 8, whose set is
   * degenerate, hits 126 (0.019%). That is a ~260x gap, and this sits in
   * it: 50x below the thinnest real object, 5x above the degenerate one.
   * At 655360 rays it means "fewer than 655 pixels", which is dust on a
   * backdrop rather than a picture.
   */
  const SURFACE_BLANK_HIT_FRACTION = 0.001;
  // Which of those passes is in flight (1-based), for the row's trailing
  // detail token — null outside a settle, and left null through pass 1, so
  // an ordinary settle's row reads exactly as it did before supersampling.
  let surfaceComputeSettleSample: number | null = null;
  let surfaceComputeSettleSamples = effectiveSurfaceSettleSamples();
  // The same for the preview loop's COMPLETION pass. Separate field rather
  // than a phase-tagged one, because the two loops overlap for exactly as
  // long as a superseded settle takes to notice its cancel(): a shared field
  // would let that settle's teardown null the fresh preview's coverage. The
  // preview wins that tie in the row — it is the trace still running.
  let surfaceComputePreviewProgress: number | null = null;
  // The surface progress row's trailing WebGL detail token: why THIS session
  // runs the WebGL tracer when compute would have been its home ("compute
  // unavailable" / "compute failed"), null when WebGL is the natural engine
  // (affine/4D, or the ?surfacegl flag — escape sessions belong to the
  // compute-homed set). Session-scoped: set by start()'s routing, cleared
  // with the session.
  let surfaceWebglDetailToken: string | null = null;
  // A Save-PNG capture owns the surface tracer. Both engines yield
  // mid-capture now, so the rAF loop runs DURING an export — and every path
  // below would fight it: the compute arms all open with renderer.cancel(),
  // and the strip arms would re-size the target being drained and overwrite
  // the frozen full-tier uniforms. Everything that touches the tracer stands
  // aside on this flag, which is what lets a multi-minute export survive its
  // own responsiveness.
  let surfaceCaptureFlight = false;
  // So does the lookup of the place that a click asks for, for a moment
  // (pickSurfaceFocus).
  let surfaceFocusLookup = false;

  // Preview frames carry a wall budget so a rung too heavy for this
  // device still completes (truncated — untraced rays show backdrop),
  // presents, and SAMPLES: the governor's panic path then drops the rung.
  // Without it, continuous motion could cancel every over-heavy preview
  // before a single measurement existed and the ladder would never learn.
  //
  // It is a MEASUREMENT device and nothing more. A truncated frame is a
  // verdict about the rung, never a verdict about the pose: when the ladder
  // has no cheaper rung left and no invalidation is waiting, the loop re-runs
  // the frame UNBUDGETED and lets it finish — see
  // runSurfaceComputePreviewLoop's completion pass. Budgeting the last
  // preview of a parked session is the automatic give-up that was removed
  // from the WebGL tier, and on a Firefox-class adapter (~10-20x slower
  // WebGPU) it was every preview of every fold session.
  const SURFACE_COMPUTE_PREVIEW_BUDGET_MS = 2000;
  /** A preview in real light has no wall budget: it is never cut short, and
   * says how far it is once it has taken this long, in ms. */
  const SURFACE_PREVIEW_TELL_MS = 1000;

  // Progress cadence for an EXPORT-scale compute frame: twice the renderer's
  // live default, because each tick pays a full-frame readback and an export
  // is 1-16x the live frame's pixels. The modal discloses coverage, not the
  // instantaneous rate — a second between updates reads the same.
  const SURFACE_COMPUTE_EXPORT_PROGRESS_MS = 1000;

  // How long nextPaint() waits on rAF before starting the work anyway Long
  // enough for a real compositor frame at 60Hz, short enough that a hidden
  // tab's paused rAF costs the export nothing worth noticing.
  const NEXT_PAINT_FALLBACK_MS = 120;

  // Compute is on the table at all — no block latched, an API present. The
  // escape branch consults this alone (a pure-fold map is always
  // compute-shaped, and so is a CHAIN of them — the kernel cycles the
  // list); the 3D IFS branch adds its shape test below. The 4D branch
  // consults this alone too — EVERY 4D system is compute-shaped,
  // kaleidoscope included, and the measurement that moved that line is at
  // the branch itself.
  function surfaceComputeAvailable(): boolean {
    return surfaceComputeBlock === null && SurfaceComputeRenderer.supported();
  }

  // The 3D IFS branch's routing rule (folds, a fold lens, a rig, capacity)
  // is surfaceComputePreferred's (surface-eligibility.ts): one definition
  // with the Timeline's leg verdicts, which judge sessions not yet entered.
  // A live OPTICS wire prefers compute too, checked at the call site where
  // the session's derived materials exist.
  function surfaceComputeEligible(de: SurfaceDE, doc = state): boolean {
    return surfaceComputePreferred(
      de,
      doc,
      surfaceComputeAvailable(),
      surfaceComputeForced,
    );
  }

  /** A FORWARD-ORBIT session's one shade slot: the first active map's
   * explorer color — the exact pick `setEscapeSystem`'s (and
   * `setBulbSystem`'s) GLSL packing takes. The bulb gate is single-map, and
   * an escape CHAIN still shades from one slot: a forward orbit applies
   * every link in turn and CHOOSES none, so its hit-info reports
   * `firstChoice = 0` at any chain length and the head link's color is the
   * one the "By Transform" source can honestly use. */
  function escapeSlotColor(): Vec3 {
    return surfaceSlotColors(state.transforms, [
      surfaceForwardSlot(state.transforms),
    ])[0];
  }

  /** Why real light cannot draw this scene here, for the panel. */
  function realLightRefusal(): RealLightRefusal | null {
    if (!surfaceComputeAvailable()) return "webgpu";
    if (!surfaceActive()) return null;
    if (surfaceRealLightFailed) return "failed";
    return scene.surfaceSessionMaterials?.optics === true ? "glass" : null;
  }

  function escapeSlotMaterials(
    patternCalibration: SurfaceNativeCalibration,
  ): SurfaceMaterialSlots | null {
    return surfaceSlotMaterials(
      state.transforms,
      [surfaceForwardSlot(state.transforms)],
      patternCalibration,
    );
  }

  /** Draw the parked view again under the document's new light. */
  function restartSurfaceLight(): void {
    surfaceComputeRenderer?.cancel();
    surfaceComputeForceKey = null;
    surfaceSettled = false;
    surfaceComputeSettledRayCensus = null;
    surfaceLightingVisibility = null;
    surfaceSettlePending = false;
    scene.abandonSurfaceSettle();
    scene.abandonSurfacePreview();
    scene.setSurfaceParams(state.surface);
    scene.invalidate();
  }

  function teardownSurfaceCompute(): void {
    surfaceComputeRenderer?.destroy();
    surfaceComputeRenderer = null;
    surfaceComputePreviewPending = false;
    surfaceComputePreviewCompleting = false;
    surfaceComputeSettleFlight = false;
    surfaceComputeForceKey = null;
    surfaceComputeSettleProgress = null;
    surfaceComputePreviewProgress = null;
    surfaceComputeSettledRayCensus = null;
    surfaceLightingVisibility = null;
    surfaceRealLightFailed = false;
    realLightPixelMs = null;
    syncClipNotes();
    scene.exitSurfaceComputeSession();
    updateSoftwareRendererNote();
  }

  // ONE warning element, two possible facts — the boot-time WebGL
  // renderer string (device-level and permanent, so it wins) and the live
  // surface compute session's software adapter (session-scoped; its row
  // token also carries "(software)"). Recomposed at every compute
  // create/teardown; the boot path sets the WebGL fact directly because
  // this function reads compute state that doesn't exist yet up there.
  function updateSoftwareRendererNote(): void {
    if (webglSoftware) {
      ui.setSoftwareRendererNote(
        softwareWarningText("webgl", webglRendererLabel ?? "unknown renderer"),
      );
      return;
    }
    const compute = surfaceComputeRenderer;
    if (compute !== null && compute.software) {
      ui.setSoftwareRendererNote(
        softwareWarningText(
          "webgpu",
          compute.adapterLabel ?? "fallback adapter",
        ),
      );
      return;
    }
    ui.setSoftwareRendererNote(null);
  }

  let sessionOpticsBackend: "sphereInversion" | undefined;
  /** Real light broke down on this session's device. */
  let surfaceRealLightFailed = false;
  /** Without real light this session would run on WebGL. */
  let surfaceComputeForRealLight = false;

  // The compute path's first-frame gate — the compile gate's twin, one
  // async resource over: device + pipeline instead of a GLSL link. Same
  // token discipline, same deferred canvas-guide retirement
  // rationale (see the GLSL gate below), same failure contract — except
  // failure here FALLS BACK (memo + re-enter routes the WebGL path)
  // rather than exiting the mode: the WebGL tracer is the fallback, not
  // the error state.
  function beginSurfaceComputeGate(
    token: number,
    target: SurfaceComputeAnyTarget,
    materials: SurfaceMaterialSlots | null,
  ): void {
    // Per-slot shading inputs by kind: the IFS sessions (3D and 4D alike)
    // shade de.maps[j] (the shared slot derivation); the two FORWARD
    // sessions (escape and bulb) have ONE slot — the active map's color,
    // trap index 0, the GLSL setEscapeSystem/setBulbSystem shape; a
    // sphere-inversion session has one slot per GENERATION (its hit-info
    // reports the word length as firstChoice).
    let slotColors: Vec3[];
    let slotTraps: number[];
    if (isSphereInversionTarget(target)) {
      const slots = sphereInversionShadeSlots(
        sphereInversionGenerationSlots(target.de.depth),
      );
      slotColors = slots.colors;
      slotTraps = slots.trapIndices;
    } else if (isForwardTarget(target)) {
      slotColors = [escapeSlotColor()];
      slotTraps = [0];
    } else if (isMengerTarget(target)) {
      // The carve family: one slot — the hit-info pins firstChoice 0 (the
      // carve chooses no map), the forward families' exact shape. The
      // winning-level trap feeds the palette coordinate like the escape
      // fraction does.
      slotColors = [escapeSlotColor()];
      slotTraps = [0];
    } else if (isSphairahedronTarget(target)) {
      // The sphairahedron fold: one slot per FACE — the hit-info's
      // firstChoice is the fold's last-move face, so "By Transform" wears
      // one hue per face exactly as the sphere-inversion route wears one
      // per generation (the same transformColors spread, no authored
      // colorIndex to honour — the block has no transforms). Each slot's
      // trap coordinate is its face index over faceCount − 1, the kernel
      // trap ramp's own normalization shape. Colors and traps do not
      // depend on the authored finishes, so the derivation runs without
      // the block — the session arm passes it where materials matter.
      const shade = sphairahedronShadeSlots(target.de.faceCount);
      slotColors = shade.colors;
      slotTraps = shade.trapIndices;
    } else {
      slotColors = surfaceSlotColors(
        state.transforms,
        ifsShadeSlots(target.de),
      );
      slotTraps = surfaceTrapIndices(
        state.transforms,
        ifsShadeSlots(target.de),
      );
    }
    SurfaceComputeRenderer.create(
      target,
      slotColors,
      slotTraps,
      // Material lanes and codegen flags share one session definition.
      {
        materials,
        lighting: state.surface.lighting !== undefined,
        opticsBackend: sessionOpticsBackend,
      },
    )
      .then((renderer) => {
        if (token !== surfaceCompileToken || !surfaceActive()) {
          renderer.destroy();
          return;
        }
        surfaceComputeRenderer = renderer;
        // What this device can allocate for ONE frame: the scene sizes every
        // frame it asks for against it — the live pane fits under it, a
        // capture tiles under it. Only knowable now, since the enters above
        // all ran while create() was in flight.
        scene.setSurfaceComputeRayCap(
          surfaceComputeMaxRaysFlag ?? renderer.maxFrameRays,
        );
        // Field-debuggability breadcrumb (the ?surfacegl escape hatch's
        // counterpart): one line saying which tracer owns this session.
        console.info(
          `Surface render: WebGPU compute tracer active${
            renderer.adapterLabel ? ` (${renderer.adapterLabel})` : ""
          }.`,
        );
        updateSoftwareRendererNote();
        renderer.onRealLightFailed = () => {
          if (surfaceComputeRenderer !== renderer) return;
          surfaceRealLightFailed = true;
          scene.failSurfaceRealLight();
          refreshUi();
        };
        if (scene.surfaceRealLight)
          renderer.prepareRealLight(fourDView.sliceThickness > 0);
        renderer.onLost = () => {
          if (surfaceComputeRenderer !== renderer) return;
          console.warn(
            "Surface compute device lost; re-entering via the WebGL tracer.",
          );
          reenterWithoutSurfaceCompute("failed");
        };
        refreshGuides();
        refreshUi();
        surfaceSession.markFirstFrame();
        if (surfacePresentationMode === "surface")
          noteRenderProgress("surface", 1, 1);
        else notifyRenderSignal();
        scene.invalidate();
        // First frame without waiting for a camera nudge: entry invalidations
        // (the escape branch's framing glide included) fire while create() is
        // still in flight, where the preview kick no-ops for want of a
        // renderer, and the one-shot invalidate above can be consumed by the
        // scene's own draw before the tier clock reads it — so a session
        // could sit blank until the next camera motion. Kick directly now
        // that the renderer exists; the preview loop's latest-wins coalescing
        // makes a redundant kick free, and the tier clock's settle follows as
        // usual. Previews off: arm the settle directly instead — an entry IS
        // a parked view, and the pending latch is exactly as un-losable as
        // the kick (surfaceComputeTick consumes it, and a glide's
        // invalidations supersede it through the same latch).
        if (surfacePreviewsEnabled) kickSurfaceComputePreview();
        else surfaceSettlePending = true;
      })
      .catch((error: unknown) => {
        if (token !== surfaceCompileToken || !surfaceActive()) {
          return;
        }
        console.warn(
          "Surface compute unavailable; falling back to the WebGL tracer.",
          error,
        );
        // "unavailable" (no adapter for this context) vs "failed" (device/
        // pipeline creation died) — the progress row's detail token tells
        // them apart. An "unavailable" verdict is the recoverable class:
        // stamp the verdict time the session door's re-probe stale gate
        // reads (a fresh stamp means the NEXT entry enters directly — the
        // page just answered this question — and one older than the gate
        // re-asks before routing). "failed" stays one-way by measurement.
        reenterWithoutSurfaceCompute(
          error instanceof SurfaceComputeUnavailableError
            ? "unavailable"
            : "failed",
        );
      });
  }

  function kickSurfaceComputePreview(): void {
    surfaceComputePreviewPending = true;
    if (surfaceComputePreviewFlight) {
      // The completion pass is the one preview frame with no wall budget, so
      // a fresh invalidation cannot simply wait it out — supersede it here
      // and let the loop pick the new pose up on its next turn. Budgeted
      // frames are deliberately left alone: they resolve within
      // SURFACE_COMPUTE_PREVIEW_BUDGET_MS anyway, and cancelling one would
      // throw away the governor sample the ladder needs most while the view
      // is moving.
      if (surfaceComputePreviewCompleting) surfaceComputeRenderer?.cancel();
      return;
    }
    void runSurfaceComputePreviewLoop();
  }

  /**
   * The compute path's preview driver: one frame per invalidation,
   * latest-wins — plus the COMPLETION pass, the frame that runs with NO
   * wall budget when the ladder has nothing cheaper left and the view has
   * parked.
   *
   * Why the pass exists: {@link SURFACE_COMPUTE_PREVIEW_BUDGET_MS} cuts a
   * preview the device cannot afford so the governor gets a sample and
   * drops a rung. At the FLOOR rung there is no drop to make, so a
   * truncated floor frame used to be the preview's last word — the loop
   * drained, the settle fired, and the user was handed a mostly-backdrop
   * pane and a multi-minute full render nobody asked for. That is the
   * automatic give-up that was removed from the WebGL tier and replaced by
   * a Skip button, and on a Firefox-class adapter (~10-20x slower WebGPU)
   * it was EVERY preview of every fold session. So the truncated frame
   * stays an intermediate paint, and the pass re-runs the same rung to
   * completion: progressive presents as rays resolve, honest coverage in
   * the progress row, and the Skip button live throughout for the user who
   * would rather have the settle now.
   *
   * Dropping the budget costs no safety: every submission the renderer
   * makes is bounded by its own measured pass sizing (the i915 watchdog
   * discipline in surface-compute.ts), which is what keeps the equally
   * unbudgeted SETTLE safe — the wall budget only ever decided when to
   * stop, never how big a piece of work to send. And the pass is nearly
   * free against what follows it: the floor rung traces ~200x fewer rays
   * than the full frame, at a shallower depth clamp. MEASURED on the
   * reporter's case (Firefox 151 WebGPU, 1920x1057, 20-map Menger + fold
   * lens + balloon): two 2.1s truncated floor previews resolving 5% of
   * their rays, then a completion pass that resolved all 9916 in 13.8s
   * and disclosed 3.9% -> 97% while it did — where the settle behind it
   * was still at 48% after 179s. ~4% of the wall, for the only whole
   * image the user sees in the first several minutes.
   */
  async function runSurfaceComputePreviewLoop(): Promise<void> {
    const renderer = surfaceComputeRenderer;
    if (!renderer) {
      surfaceComputePreviewPending = false;
      return;
    }
    surfaceComputePreviewFlight = true;
    // Latched by a truncated frame the governor could not answer with a
    // cheaper rung: the loop's one reason to render again with no fresh
    // invalidation behind it.
    let completionDue = false;
    try {
      // A loop already in flight when a capture starts would resume from its
      // await and cancel the export; leave `pending` latched — a >1x
      // capture's ratio restore raises an invalidation that re-kicks it, a
      // mid-capture pose change stays latched in scene.needsRender (the
      // capture tick never clears it), and a 1x capture raises nothing by
      // design but presents its own full-detail frame of the same pose in
      // place of the interrupted preview.
      while (
        (surfaceComputePreviewPending || completionDue) &&
        !surfaceCaptureFlight &&
        !surfaceFocusLookup
      ) {
        if (surfaceBlockSwapDue()) {
          await new Promise(requestAnimationFrame);
          continue;
        }
        // An invalidation outranks a due completion: the pose that frame
        // would have completed is stale, and the fresh one gets the
        // budgeted (measuring) treatment like any other.
        const completing = !surfaceComputePreviewPending;
        surfaceComputePreviewPending = false;
        completionDue = false;
        if (surfaceComputeRenderer !== renderer) return;
        // Supersede whatever is in flight — a stale settle or an older
        // preview; latest wins, exactly the cloud generator's slot rule.
        renderer.cancel();
        const spec = scene.surfaceComputeFrameSpec("preview");
        const revision = renderer.targetRevision;
        const t0 = performance.now();
        surfaceComputePreviewCompleting = completing;
        const frame = await renderer.renderFrame(spec, {
          motion: "live",
          ...(completing
            ? {
                // Unbudgeted, so it discloses and paints like the settle:
                // each present replaces the pane with this pass's partial
                // (unresolved rays read as their seeded backdrop), and the
                // ray tallies feed "Preview · WebGPU N%" + the Skip
                // button through syncSurfaceProgress.
                onHeldProgress: (done, total) => {
                  surfaceComputePreviewProgress =
                    total > 0 ? done / total : null;
                },
                lightOnly: scene.surfaceExposed,
                onProgress: (pixels, layers, done, total, light) => {
                  if (surfaceComputeRenderer !== renderer || !surfaceActive()) {
                    return;
                  }
                  scene.presentSurfaceComputeFrame(
                    pixels,
                    spec.width,
                    spec.height,
                    layers,
                    spec,
                    { light },
                  );
                  surfaceComputePreviewProgress =
                    total > 0 ? done / total : null;
                },
              }
            : {
                lightOnly: scene.surfaceExposed,
                budgetMs: SURFACE_COMPUTE_PREVIEW_BUDGET_MS,
                ...(spec.realLight
                  ? {
                      onHeldProgress: (done, total) => {
                        if (performance.now() - t0 > SURFACE_PREVIEW_TELL_MS)
                          surfaceComputePreviewProgress = done / total;
                      },
                    }
                  : {}),
                // A glass frame whose every ray has had its slot is down to
                // its serial tail; a waiting pose gains nothing from it.
                endTail: () => surfaceComputePreviewPending,
              }),
        });
        surfaceComputePreviewCompleting = false;
        surfaceComputePreviewProgress = null;
        if (surfaceComputeRenderer !== renderer || !surfaceActive()) {
          return;
        }
        if (frame) {
          scene.presentSurfaceComputeFrame(
            frame.pixels,
            frame.width,
            frame.height,
            frame.layers,
            spec,
            { light: frame.light },
          );
          surfaceComputePreviewRevision = revision;
          // The completion pass feeds the governor NOTHING: it is by
          // construction the frame that did not fit, measured under a
          // regime (no budget, parked view) the interactive ladder never
          // renders in. Its seconds-to-minutes cost would only pin the EMA
          // high and hold the rung down long after the pose it belonged to
          // is gone.
          // A glass preview cut in its transport's SERIAL TAIL (every ray
          // already had its slot) is not a verdict on the rung: that tail
          // is the frame's longest traces, the same length at any raster,
          // and a smaller rung only starts cold again (measured: the 3D
          // glass starter's 480x270 first preview cut at 2s, the drop to
          // 112x63 still took 0.86s). A YIELDED frame ended for a waiting
          // pose, and its wall up to the tail is the rung's own work, so it
          // samples as a whole frame. A BUDGET cut feeds the governor
          // nothing and, parked, takes the completion pass at its own rung,
          // where the pool's pending prediction makes it warm.
          const tailCut = frame.truncated
            ? frame.transport?.tailCut
            : undefined;
          const tailBound = !completing && tailCut !== undefined;
          // A faded preview is several frames. The rung is judged on one of
          // them: most of a small frame is round trips no smaller raster
          // buys back, so charging it for all of them only made the drag
          // coarse (MEASURED, RX 7900 XTX, dragging the Menger sponge with one
          // faded map: 250 ms a preview at 77x49, 300 ms at 242x154).
          // Real light's control looks for that by itself, and is told of the
          // picture's own time alone: the first one of a move also waits for
          // the last job of the finished picture it interrupts.
          const rungMs = spec.realLight
            ? frame.wallMs
            : (performance.now() - t0) / (frame.opacityStates ?? 1);
          if (tailBound && tailCut === "yielded")
            scene.sampleSurfaceComputeCost(rungMs, false);
          if (
            tailBound &&
            tailCut === "budget" &&
            !surfaceComputePreviewPending
          )
            completionDue = true;
          if (!completing && !tailBound) {
            const dropped = scene.sampleSurfaceComputeCost(
              rungMs,
              frame.truncated,
              frame.realLight?.fixedMs,
            );
            if (frame.truncated) {
              // A truncated preview that just dropped the rung must be
              // RE-RUN: a parked entry has no further invalidations coming,
              // so without this re-kick the panic verdict would fire after
              // the session's last preview and the pane would hold the
              // truncated frame's backdrop until the full settle lands
              // (measured 45s of black on Firefox's ~10-20x slower WebGPU
              // where Chrome's preview completes in 0.4s). At the dropped
              // rung the re-run usually completes inside the same wall budget
              // and paints real content, which the pane holds until the
              // settle presents over it.
              //
              // No drop means the floor rung (any truncation panics, and
              // panic saturates there), so the ladder has answered as far
              // as it can — the completion pass takes it from here, which
              // is also why this cannot loop: `completing` frames are
              // never truncated and never sampled.
              if (dropped !== null) surfaceComputePreviewPending = true;
              else completionDue = true;
            }
          }
          console.debug(
            `Surface compute preview ${String(frame.width)}x${String(frame.height)}: ` +
              `${frame.wallMs.toFixed(0)}ms wall, ${String(frame.passes)} passes` +
              `${frame.truncated ? (tailBound ? ` (transport tail ${tailCut})` : " (truncated)") : completing ? " (completion)" : ""}, ` +
              `hit ${String(frame.counts.hit)} / miss ${String(frame.counts.miss)} / ` +
              `exhausted ${String(frame.counts.exhausted)} / active ${String(frame.counts.active)}`,
          );
        }
      }
    } catch (error: unknown) {
      // renderFrame never rejects — the renderer catches every internal
      // failure itself (a latched device loss and a deliberate destroy
      // included: those resolve null as cancellations, and the session's
      // onLost owns the recovery) — so what reaches this catch is the loop
      // body's own arithmetic throwing: spec assembly, the present, the
      // console line. That used to escape the `void` call at the kick site
      // as an unhandled rejection, its frame silently dropped. Log it, and
      // only while this renderer still owns the session — a replaced
      // renderer means a superseded frame, which the body's own staleness
      // checks also return silently on. No re-entry here: the settle that
      // follows the same persistent failure owns the block-and-reenter
      // recovery, and a transient one self-heals on the next kick (the
      // finally below clears the flight flags either way).
      if (surfaceComputeRenderer !== renderer) return;
      console.warn("Surface compute preview failed unexpectedly.", error);
    } finally {
      surfaceComputePreviewFlight = false;
      surfaceComputePreviewCompleting = false;
      surfaceComputePreviewProgress = null;
    }
  }

  async function runSurfaceComputeSettle(): Promise<void> {
    const renderer = surfaceComputeRenderer;
    if (
      !renderer ||
      surfaceComputeSettleFlight ||
      surfaceCaptureFlight ||
      surfaceFocusLookup
    )
      return;
    surfaceComputeSettleFlight = true;
    surfaceComputeSettledRayCensus = null;
    surfaceLightingVisibility = null;
    surfaceComputeSettleSamples = effectiveSurfaceSettleSamples();
    try {
      renderer.cancel();
      const spec = scene.surfaceComputeFrameSpec("full");
      const frame = await renderer.renderFrame(spec, {
        // The settle is the one frame worth supersampling — it is what a
        // parked view finally shows, and the escape-time objects' speckle
        // is sub-pixel structure no march budget or viewport reaches.
        // Pass 0 is the pre-supersampling settle exactly.
        samples: surfaceComputeSettleSamples,
        lightOnly: scene.surfaceExposed,
        // Progressive presents: a full-resolution fold settle is tens of
        // seconds of bounded passes — the image develops on screen
        // (resolved rays shade in, unresolved ones keep backdrop) instead
        // of parking on the last preview. An invalidation cancels via the
        // preview loop's cancel() and this resolves null.
        onHeldProgress: (done, total) => {
          if (surfaceComputeRenderer === renderer)
            surfaceComputeSettleProgress = total > 0 ? done / total : null;
        },
        onProgress: (pixels, layers, done, total, light) => {
          if (surfaceComputeRenderer === renderer && surfaceActive()) {
            scene.presentSurfaceComputeFrame(
              pixels,
              spec.width,
              spec.height,
              layers,
              spec,
              { light },
            );
            surfaceComputeSettleProgress = total > 0 ? done / total : null;
            // Which supersampling pass this coverage belongs to. `done`
            // spans the whole job, so the pass is just which N-th of it we
            // are in — floored, 1-based, and clamped because the final
            // present lands exactly on the end.
            surfaceComputeSettleSample =
              total > 0
                ? Math.min(
                    surfaceComputeSettleSamples,
                    Math.floor((done / total) * surfaceComputeSettleSamples) +
                      1,
                  )
                : null;
          }
        },
      });
      if (surfaceComputeRenderer !== renderer || !surfaceActive()) {
        return;
      }
      if (frame) {
        scene.presentSurfaceComputeFrame(
          frame.pixels,
          frame.width,
          frame.height,
          frame.layers,
          spec,
          { light: frame.light },
        );
        // The empty-set notice, second cut. The FIRST completed settle of a
        // session is the honest place to say "there is nothing here", and
        // its own hit count is the honest evidence: a frame that drew
        // essentially nothing at the entry pose IS blank, by the renderer's
        // own arithmetic, so this cannot disagree with what the user is
        // looking at.
        //
        // The first cut asked `probeEscapeFill` instead, before rendering,
        // and that was the wrong instrument: it samples the bailout ball's
        // VOLUME, and an escape-time set is often a thin fractal with
        // essentially none. The shipped `mandelboxRings` preset reads
        // 0.0000% fill at 65536 samples and renders ~38k surface hits —
        // a dust of filaments. The probe was right; the question was wrong.
        //
        // FIRST settle only, because after that the camera has moved and a
        // blank frame means "you navigated into a void", which is a
        // different sentence. At entry the session has just glided to frame
        // the bounding ball (see fitToBounds above), so the whole object is
        // in view and zero hits means there is no object.
        //
        // BOTH ENGINES ANSWER THIS. This arm counts ray STATUSES the
        // kernel already reports; the WebGL strip arm decodes the terminal
        // status its tracer writes into alpha, in the readback the strip
        // arm's supersampling accumulator already pays for (`scene.ts`'s
        // `surfaceRayCensus`, fired from tickRender). Same fraction
        // of the same settle frame, and `plane` counts as drawn on both —
        // a fallback session used to render an empty set in silence, which
        // was the notice's original complaint surviving inside its own fix.
        const firstSettle = !surfaceSettled;
        surfaceSettled = true;
        if (surfacePresentationMode === "glass")
          noteRenderProgress("glass", 1, 1);
        const drawn = frame.counts.hit + frame.counts.plane;
        const rays = frame.width * frame.height;
        surfaceLightingVisibility = frame.lightingVisibility ?? null;
        surfaceComputeSettledRayCensus = exactSurfaceRayCensus(
          rays,
          drawn,
          frame.counts.miss,
          frame.counts.exhausted,
          frame.exhaustedIndices,
        );
        if (
          firstSettle &&
          surfaceBlankNotice &&
          !frame.truncated &&
          rays > 0 &&
          drawn / rays < SURFACE_BLANK_HIT_FRACTION
        ) {
          surfaceBlankNotice();
        }
        const { realLight } = frame;
        realLightPixelMs = realLight ? frame.wallMs / rays : null;
        syncClipNotes();
        console.debug(
          `Surface compute settle ${String(frame.width)}x${String(frame.height)}: ` +
            `${frame.wallMs.toFixed(0)}ms wall, ${String(frame.passes)} passes, ` +
            `hit ${String(frame.counts.hit)} / miss ${String(frame.counts.miss)} / ` +
            `exhausted ${String(frame.counts.exhausted)}` +
            (realLight
              ? `; real light: copy ${realLight.copyMs.toFixed(0)}ms, ` +
                `view ${realLight.viewMs.toFixed(0)}ms, ` +
                `light ${realLight.lightMs.toFixed(0)}ms, ` +
                `longest job ${realLight.worstMs.toFixed(0)}ms (${realLight.worstJob})`
              : ""),
        );
      }
    } catch (error: unknown) {
      // renderFrame never rejects — the renderer catches every internal
      // failure itself (a latched device loss and a deliberate destroy
      // included: those resolve null as cancellations, and the session's
      // onLost owns the recovery) — so what reaches this catch is the loop
      // body's own arithmetic throwing: spec assembly, the present, the
      // ray census, the blank notice. That used to escape the `void` call
      // in surfaceComputeTick as an unhandled rejection, the settle
      // silently dropped — inconsistent with the create-failure contract,
      // which falls back. Mirror the device-loss contract instead: latch
      // the same one-way block ("failed") and re-enter, so the routing's
      // fallback ladder runs — the WebGL tracer, or the toast-and-exit for
      // compute-only shapes. The guards are onLost's own plus one:
      // renderer identity means a replaced renderer already re-entered,
      // and `renderer.lost` keeps a loss-driven failure from re-running
      // the ladder onLost owns (a loss resolves frames null and fires the
      // callback exactly once — a second block-and-reenter from here would
      // be a duplicate). The finally below still clears the flight flags,
      // so the flight latch self-heals as before.
      if (surfaceComputeRenderer !== renderer || renderer.lost) return;
      console.warn(
        "Surface compute settle failed unexpectedly; re-entering via the WebGL tracer.",
        error,
      );
      reenterWithoutSurfaceCompute("failed");
    } finally {
      surfaceComputeSettleFlight = false;
      surfaceComputeSettleProgress = null;
      surfaceComputeSettleSample = null;
    }
  }

  // Offline-export force frames: trace the full-quality frame on the compute
  // path's own async clock BEFORE tickRender(force) paints — the awaitable
  // renderFrame dep — and memoize by view/params so the step's dwell frames
  // re-present instead of re-tracing an identical settle per exported frame.
  async function ensureSurfaceComputeForceFrame(): Promise<void> {
    const renderer = surfaceComputeRenderer;
    if (!renderer) return;
    const spec = scene.surfaceComputeFrameSpec("full");
    const key = surfaceComputeForceFrameKey(
      spec,
      surfaceSessionSphereInversion,
      surfaceSessionSphairahedron,
      renderer.targetRevision,
    );
    if (key === surfaceComputeForceKey) return;
    renderer.cancel();
    // Single-sampled on purpose: this is the OFFLINE VIDEO path, and its cost
    // multiplies by the frame count — a clip is hundreds of these, where the
    // live settle and the Save-PNG are one apiece. Motion also hides
    // per-frame aliasing that a still cannot. Revisit if the exporter ever
    // grows a quality tier to hang it on. In real light a camera position more
    // costs little, and such a frame takes several.
    const frame = await renderer.renderFrame(spec, {
      motion: "clip",
      lightOnly: scene.surfaceExposed,
    });
    if (!frame || surfaceComputeRenderer !== renderer) return;
    scene.presentSurfaceComputeFrame(
      frame.pixels,
      frame.width,
      frame.height,
      frame.layers,
      spec,
      { light: frame.light },
    );
    surfaceComputeForceKey = key;
  }

  // Save-PNG while a compute surface session is live: trace at export size
  // off-canvas — in device-sized bands — then present + read in one
  // synchronous span (scene.captureSurfaceComputeFrame).
  function captureSurfaceComputePng(
    renderer: SurfaceComputeRenderer,
    scale: number,
    run: ExportRun,
  ): Promise<ExportImage | null> {
    return scene.captureSurfaceComputeFrame(scale, async (spec, tile) => {
      // Cancel lands BETWEEN tiles as readily as inside one: the modal's
      // onCancel supersedes the frame in flight, but the next tile would open
      // a fresh one — an export that kept tracing after its own cancellation.
      if (run.cancelled) return null;
      renderer.cancel();
      const t0 = performance.now();
      const frame = await renderer.renderFrame(spec, {
        // The engine-disclosure hook the live settle already uses,
        // pointed at the export modal instead of the progress row. The
        // partial pixels are deliberately ignored: the capture presents
        // exactly once, at export pixel ratio, inside
        // captureSurfaceComputeFrame's own present-and-read span, and a
        // progressive present would fight that.
        onProgress: (_pixels, _layers, done, total) => {
          run.report(
            total > 0 ? (tile.index + done / total) / tile.count : null,
          );
        },
        onHeldProgress: (done, total) => {
          run.report(
            total > 0 ? (tile.index + done / total) / tile.count : null,
          );
        },
        // Every tick costs a width*height*4 readback and an export traces
        // 1-16x the live frame's rays, so halve the live cadence: the
        // modal reads coverage, it doesn't need the live rate.
        progressIntervalMs: SURFACE_COMPUTE_EXPORT_PROGRESS_MS,
        // Neither seeded by the live pane nor the seed for it.
        capture: true,
        lightOnly: tile.lightOnly,
        // A saved PNG gets the same supersampling the pane it was saved from
        // does — the aliasing is scale-invariant (measured exponent
        // -0.21..-0.36 against output resolution, where a sphere's perimeter
        // law is -0.98), so exporting larger does not fix it and an unsampled
        // export would be visibly worse than the screen it came from. The
        // modal's coverage report already spans the passes (`done`/`total`
        // are the whole job's), and Cancel still lands between them.
        samples: effectiveSurfaceSettleSamples(),
      });
      if (frame) {
        console.debug(
          `Surface compute export tile ${String(tile.index + 1)}/${String(tile.count)} ` +
            `${String(frame.width)}x${String(frame.height)}: ` +
            `${(performance.now() - t0).toFixed(0)}ms wall, ` +
            `${String(frame.passes)} passes, hit ${String(frame.counts.hit)}`,
        );
      }
      return frame
        ? {
            pixels: frame.pixels,
            ...(frame.layers ? { layers: frame.layers } : {}),
            ...(frame.light ? { light: frame.light } : {}),
          }
        : null;
    });
  }

  /** What a Save-PNG is about to do, resolved once so the modal and the
   * capture cannot disagree about which engine is tracing. */
  interface PngExportPlan {
    /** The modal's subtitle: what actually saves, and on which engine. */
    detail: string;
    /** Measured evidence, feeding ONE decision — whether to skip the
     * modal's grace period. Never displayed: the surface predictor
     * over-predicts ~4x off preview evidence, and a wrong "~90s" is the
     * patience-guessing that was reverted. Null = let the grace period
     * decide, which is right whenever the capture yields. */
    predictedMs: number | null;
    /** False states honestly that the work cannot be interrupted, and
     * hides Cancel rather than offering a dead button. */
    cancellable: boolean;
    /** True while this capture owns the surface tracer, so the surface
     * tick and the compute loops stand aside for it. */
    holdsSurfaceTracer: boolean;
    /** Stops the work early. The WebGL drain polls `run.cancelled`
     * instead, so its plan leaves this out. */
    onCancel?: () => void;
    /** Block until the mode's own render IS the picture this plan will
     * capture. Resolves null when it is, or a user-presentable note when it
     * never will be. `savePng` stands `holdsSurfaceTracer` down for its
     * duration — a surface export that held the tracer here would be
     * waiting for a first frame it had itself prevented. */
    awaitReady?: (run: ExportRun) => Promise<string | null>;
    /** The export modal's second action, present only for a wait
     * with a partial to hand over — see export-wait.ts's
     * `renderExportOffersEarlySave`. `taken()` is read back AFTER the
     * capture: it answers what actually happened rather than what was
     * pressed, so a press the finished render beat to the line does not get
     * labelled rough. */
    deliverEarly?: {
      label: string;
      onDeliver: () => void;
      taken: () => boolean;
    };
    capture: (run: ExportRun) => Promise<ExportImage | null>;
  }

  // The wait policy itself — the readiness rule (flame waits for its BUDGET,
  // solid/surface for a first frame), the early-save affordance with its
  // restart-gap latch, and the ties-go-to-budget awaitReady loop — is
  // `export-wait.ts`, extracted on the export-progress.ts precedent so those
  // order-sensitive rules are unit-tested instead of resting on the browser
  // gate alone. This wiring contributes exactly the live signals the module
  // cannot own; every dep is read at wait time, never captured here, so this
  // sits safely above the surfaceSession const it names.
  const exportWait = createExportWait({
    flameComplete: () => renderComplete.flame,
    flameCoverage: () => renderCoverage.flame,
    hasFirstFrame: (mode) =>
      mode === "flame"
        ? flameSession.hasFirstFrame
        : mode === "solid"
          ? solidSession.hasFirstFrame
          : surfaceSession.hasFirstFrame,
    renderMode: () => state.renderMode,
    nextRenderSignal,
    notifyRenderSignal,
  });

  /**
   * Pick the capture arm for the current mode. The arm is the MODE's, full
   * stop: a render that has not produced its picture yet is waited
   * for through `awaitReady`, never silently swapped for the explorer's. The
   * explorer arm is reached by being in points mode, and by nothing else.
   */
  function planPngExport(scale: number): PngExportPlan {
    if (roundedGlassActive()) return glassPngPlan(scale);
    if (surfaceActive()) {
      const size = scene.exportSize(scale);
      const dims = `${String(size.width)} × ${String(size.height)}`;
      // WHICH tracer owns the session is settled at the same instant as its
      // first frame — the compute gate's resolution marks both — so before
      // then there is no engine to name, and the detail line says only the
      // size rather than guessing one (the disclosure rule: a label must
      // not assert an engine).
      const engine = !surfaceSession.hasFirstFrame
        ? ""
        : surfaceComputeRenderer
          ? " · WebGPU"
          : " · WebGL";
      return {
        detail: `${dims}${engine}`,
        // Used for ONE thing: whether the modal skips its grace period and
        // shows at once. Nothing is refused on it. Bounded compute
        // passes yield by construction, so for those the grace period alone
        // decides — a cheap frame never flashes a modal and an expensive one
        // shows without having to be predicted; the WebGL drain has a
        // measured prediction and uses it.
        predictedMs: surfaceComputeRenderer
          ? null
          : scene.predictSurfaceCaptureMs(scale),
        cancellable: true,
        holdsSurfaceTracer: true,
        onCancel: () => {
          // The WebGL drain polls `run.cancelled` instead, so this is a
          // no-op on that arm — which is also what it was before, as a
          // missing hook.
          surfaceComputeRenderer?.cancel();
        },
        ...exportWait.planRenderWait(surfacePresentationMode),
        capture: async (run) => {
          // Read at capture time, not plan time: awaitReady may have waited
          // out the compute gate, and that gate is what decides this.
          const renderer = surfaceComputeRenderer;
          const image = await (renderer
            ? captureSurfaceComputePng(renderer, scale, run)
            : scene.captureSurfaceFrame(scale, {
                onProgress: (fraction) => {
                  run.report(fraction);
                },
                cancelled: () => run.cancelled,
              }));
          // The save stopped whatever the pane was still drawing. Its own
          // picture stands in for that only when it exists and shows the same
          // view, which beside an open panel it does not.
          if (!surfaceSettled && (image === null || sceneRightInset > 0)) {
            scene.invalidate();
          }
          return image;
        },
      };
    }
    if (state.renderMode === "solid") {
      const size = scene.exportSize(scale);
      return {
        detail: `${String(size.width)} × ${String(size.height)} · ${sampledSolidStatusText(sampledSolidStatus)}`,
        // One synchronous raymarch at export scale: it can report no coverage
        // mid-draw, so this decides the ONE thing left — whether the modal
        // skips its grace period. That decision is MEASURED: the previous
        // export's own ms/px at this volume, pose and threshold, times this
        // export's pixels. `scale > 1` alone had opened a modal on a 320×240
        // scale-2 export that finished in 274ms, flashing it for ~270ms —
        // precisely the noise the grace period exists to absorb — while being
        // right about the 1920×1080 case it was written for.
        //
        // The fallback is TODAY'S HEURISTIC verbatim rather than a
        // pessimistic class prior, and deliberately: a solid march has no
        // cost class to be pessimistic about. Its per-pixel work spans
        // "every ray misses the box" to "every ray runs the full
        // marchStepsForGrid loop", so a prior pitched high enough to cover
        // the second end would show a modal on every FIRST export in the
        // app — the same flash, moved rather than removed. (The surface
        // arm declines its own fold prior for the mirror-image reason: it
        // is calibrated ~100x past typical pixels.) Export scale remains
        // the one knob known to make an unmeasured export slow, so it goes
        // on deciding the unmeasured case, and one export teaches it.
        predictedMs:
          scene.predictSolidCaptureMs(scale) ??
          (scale > 1 ? EXPORT_MODAL_SLOW_PREDICTION_MS + 1 : null),
        // Cancellable for the WAIT, not the raymarch. This arm read `false`
        // while it could only ever BE that one uninterruptible submission,
        // and hiding a dead button was right. Now the long pole is a fresh
        // session's voxel grid, which a Cancel genuinely ends — and a Cancel
        // landing in the raymarch that follows still has an effect, since the
        // finished frame is then discarded rather than downloaded.
        cancellable: true,
        holdsSurfaceTracer: false,
        ...exportWait.planRenderWait("solid"),
        capture: () => scene.captureSolidFrame(scale),
      };
    }
    if (state.renderMode === "flame") {
      // A flame session ACCUMULATES at the export size, so the capture is a
      // 2D composite of the canvas the worker has been filling plus the PNG
      // encode — nothing is rendered here. What this arm waits for instead is
      // that accumulation meeting its budget; see export-wait.ts's
      // renderExportReady for why a mid-accumulation frame is the wrong
      // picture rather than merely an early one.
      const size = flameRenderDims ?? scene.flameRenderSize(state.exportScale);
      return {
        detail: `${String(size.width)} × ${String(size.height)}`,
        // The wait yields on the worker's own progress events, so the grace
        // period alone decides whether it earns a modal: a flame that has
        // already converged still saves instantly and silently, exactly as
        // it did before.
        predictedMs: null,
        cancellable: true,
        holdsSurfaceTracer: false,
        // The one wait that offers the early save: this canvas is
        // already the export, at the export size, so stopping the wait
        // delivers what is on screen at the resolution asked for — and the
        // budget it is waiting out scales with the export AREA, so 4x is
        // 16x the wait and exactly where the escape is worth having.
        ...exportWait.planRenderWait("flame"),
        capture: () => scene.captureFlameFrame(),
      };
    }
    // Points: the explorer IS the picture, and it is already on screen.
    const size = scene.exportSize(scale);
    return {
      detail: `${String(size.width)} × ${String(size.height)}`,
      predictedMs: null,
      cancellable: false,
      holdsSurfaceTracer: false,
      capture: () => scene.captureFrame(scale),
    };
  }

  /** Hand a captured still to the browser as a timestamped download.
   * `rough` says the user cut a render's wait short and this file is the
   * unfinished picture they asked for — the toast is the only record of
   * that once the modal is gone, and a file that looks noisier than the
   * screen it came from should not have to be explained by memory. */
  function deliverPng(
    image: ExportImage | null,
    rough = false,
    solidStatus?: SampledSolidStatus,
  ): void {
    if (!image) {
      ui.flashToast(
        solidStatus
          ? `PNG export failed · ${sampledSolidStatusText(endSampledSolidStatus(solidStatus, "failed"))} · no file saved`
          : "Couldn't encode the PNG",
      );
      return;
    }
    triggerDownload(
      image.blob,
      solidStatus
        ? `fractal-${sampledSolidFileTag(solidStatus)}-${Date.now()}.png`
        : `fractal-${Date.now()}.png`,
    );
    // The device ceilings may have clamped the export below the chosen
    // multiple (scene.exportPixelRatio / the flame memory clamp), so
    // report the size that actually saved.
    ui.flashToast(
      `Saved ${image.width}×${image.height} PNG${rough ? " · rough" : ""}${solidStatus ? ` · ${sampledSolidSnapshotText(solidStatus)}` : ""}`,
    );
  }

  /**
   * Capture a still behind the export modal: the modal discloses measured
   * coverage, Cancel stops the work, and nothing else decides when an
   * export has gone on long enough — the surface arms carry no cost
   * ceiling, so there is no refusal to escalate past and no consented retry
   * to disclose.
   */
  async function savePng(scale: number): Promise<void> {
    // A Save-PNG capture would fight the motion clip for the tracer
    // (compute: the capture's cancel() kills the driver's in-flight force
    // frame) — the clip yields, partial clip saved, before the modal opens.
    stopMotionExportIfRunning();
    const captureMode = state.renderMode;
    const plan = planPngExport(scale);
    const run = exportProgress.begin({
      title: "Saving PNG",
      detail: plan.detail,
      predictedMs: plan.predictedMs,
      cancellable: plan.cancellable,
      // Absent on every arm but flame's, which is what keeps the modal a
      // one-button dialog everywhere else.
      deliverEarly: plan.deliverEarly,
      onCancel: () => {
        plan.onCancel?.();
        // Wake a wait parked in export-wait.ts's awaitRenderExportable — its
        // only other wake-ups are the render's own signals, and a solid grid
        // or a flame chunk can be seconds away — a Cancel must not have to
        // wait one out before it takes effect.
        notifyRenderSignal();
      },
    });
    ui.setSavePngBusy(true);
    surfaceCaptureFlight = plan.holdsSurfaceTracer;
    try {
      // Let the modal reach the screen before anything blocking starts.
      // The surface drains yield on their own, but the solid raymarch is
      // one synchronous submission — without this its modal would only
      // paint after the render it exists to disclose.
      await nextPaint();
      // Wait for the mode's own render to BE the picture this export will
      // save, with the surface-tracer claim STOOD DOWN for the
      // duration: a surface session's first frame arrives on the very tick
      // that claim tells to stand aside, so holding it across the wait would
      // be waiting for a frame we had just prevented. Nothing but a
      // microtask passes here when the render is already exportable, which
      // is every export that could reach this code before the wait existed.
      if (plan.awaitReady) {
        surfaceCaptureFlight = false;
        const blocked = await plan.awaitReady(run);
        surfaceCaptureFlight = plan.holdsSurfaceTracer;
        if (run.cancelled) {
          ui.flashToast(
            captureMode === "solid"
              ? `PNG export cancelled · ${sampledSolidStatusText(endSampledSolidStatus(sampledSolidStatus, "cancelled"))} · no file saved`
              : "Export cancelled",
          );
          return;
        }
        if (blocked !== null) {
          ui.flashToast(blocked);
          return;
        }
      }
      // Then for the background to be drawn for this view. A recorder is
      // filming the motion, so it is never paused for one.
      backdropCaptureHold = !recorderActive;
      await settleFlameBackdropView();
      const image = await plan.capture(run);
      // A cancelled capture resolves null on every arm, which is also how
      // a refused encode resolves — the caller is the only one who knows
      // which happened.
      if (run.cancelled) {
        ui.flashToast(
          captureMode === "solid"
            ? `PNG export cancelled · ${sampledSolidStatusText(endSampledSolidStatus(sampledSolidStatus, "cancelled"))} · no file saved`
            : "Export cancelled",
        );
        return;
      }
      deliverPng(
        image,
        plan.deliverEarly?.taken() ?? false,
        captureMode === "solid" ? sampledSolidStatus : undefined,
      );
    } catch (err: unknown) {
      if (run.cancelled) {
        ui.flashToast(
          captureMode === "solid"
            ? `PNG export cancelled · ${sampledSolidStatusText(endSampledSolidStatus(sampledSolidStatus, "cancelled"))} · no file saved`
            : "Export cancelled",
        );
        return;
      }
      // No surface arm refuses on cost any more, so anything reaching here is
      // a genuine failure. A SurfaceCaptureCostError still carries a
      // user-presentable message — only the synchronous drain raises one now,
      // which this path cannot reach, but honouring the message costs nothing
      // and beats swallowing it.
      ui.flashToast(
        captureMode === "solid"
          ? `PNG export failed · ${sampledSolidStatusText(endSampledSolidStatus(sampledSolidStatus, "failed"))} · no file saved`
          : err instanceof SurfaceCaptureCostError
            ? err.message
            : "Couldn't encode the PNG",
      );
    } finally {
      surfaceCaptureFlight = false;
      backdropCaptureHold = false;
      // Re-enable BEFORE the modal closes: hideExportProgress restores
      // focus to whatever held it when the modal opened — usually this
      // very button — and focusing a disabled button silently drops focus
      // to <body>, stranding a keyboard user after every export.
      ui.setSavePngBusy(false);
      run.end();
    }
  }

  /** Resolve once the browser has had a chance to PAINT. rAF alone fires
   * before the frame is composited, so the trailing macrotask is what
   * makes "the modal is on screen now" true rather than merely scheduled.
   * Raced against a timeout because rAF is PAUSED in a hidden tab: an
   * export started just before a tab switch must still begin, rather than
   * waiting for the user to come back to it. */
  function nextPaint(): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(() => setTimeout(done, 0));
      setTimeout(done, NEXT_PAINT_FALLBACK_MS);
    });
  }

  // The compute path's per-frame choreography — the strip choreography's
  // twin with async frames: invalidations preview (latest-wins), the tier
  // clock's settle verdict waits out the preview flight, the recorder
  // re-presents parked frames so captureStream keeps receiving paints.
  function surfaceComputeTick(now: number, force: boolean): void {
    if (force) {
      // ensureSurfaceComputeForceFrame already traced and presented on
      // this task's await chain — this paint just re-presents so the
      // paint and the encode that follows share one task.
      scene.representSurfaceComputeFrame();
      return;
    }
    const tier = surfaceRenderTier.frame(now, scene.needsRender);
    if (tier === "preview") {
      scene.clearRenderNeeded();
      surfaceSettled = false;
      surfaceComputeSettledRayCensus = null;
      surfaceLightingVisibility = null;
      surfaceSettlePending = false;
      surfaceComputeForceKey = null;
      if (surfacePreviewsEnabled) {
        kickSurfaceComputePreview();
      } else {
        // Previews off: the pane freezes on its last presented frame while
        // the view moves. Cancel the in-flight settle directly — the preview
        // loop's supersede cancel() is the one that normally does this — so a
        // stale-pose settle stops burning GPU and stops presenting over the
        // frozen frame; the tier clock re-arms the full render once the view
        // parks.
        surfaceComputeRenderer?.cancel();
      }
    } else if (tier === "full") {
      surfaceSettlePending = true;
    }
    if (surfaceSettlePending && !surfaceComputePreviewFlight) {
      surfaceSettlePending = false;
      void runSurfaceComputeSettle();
    }
    if (
      recorderActive &&
      !surfaceComputePreviewFlight &&
      !surfaceComputeSettleFlight
    ) {
      scene.representSurfaceComputeFrame();
    }
  }

  /**
   * Abandon the in-flight preview and start the full-detail render of the
   * current view NOW — the one-shot escape from a grinding preview (the
   * progress row's Skip button), and the immediate effect of flipping the
   * Quick previews pref off mid-grind. One-shot by construction: nothing
   * here touches the pref, so the next invalidation previews as usual.
   * No-op outside a live surface session or when no preview is actually in
   * flight (skipping a running settle would only restart it).
   */
  function skipSurfacePreviewNow(): void {
    if (!surfaceActive() || !surfaceSession.hasFirstFrame) {
      return;
    }
    if (surfaceComputeRenderer) {
      if (!surfaceComputePreviewFlight && !surfaceComputePreviewPending) {
        return;
      }
      // Latest-wins in reverse: drop the pending latch so the loop drains,
      // cancel the frame it is awaiting, and arm the settle — which
      // surfaceComputeTick fires the moment the flight clears. A budgeted
      // frame is seconds at most, but the completion pass is exactly as
      // unbounded as a WebGL preview job — this is the arm the Skip button
      // drives there, not just the pref flip.
      surfaceComputePreviewPending = false;
      surfaceComputeRenderer.cancel();
      surfaceSettlePending = true;
      return;
    }
    if (!scene.surfacePreviewActive) return;
    // The strip path: the settle verdict is usually ALREADY latched behind
    // the grinding preview (tickRender holds it off while the job runs) —
    // abandoning the job is the whole skip; the latch below covers the
    // sub-TIER_SETTLE_MS window where the clock hasn't fired yet.
    scene.abandonSurfacePreview();
    surfaceSettlePending = true;
  }

  // Transform-driven re-entry rebuilds the Surface renderer but remains one
  // continuous inspection gesture. The start consumes this one-shot before
  // any routing arm can auto-fit an escape-family bailout ball.
  let preserveSurfaceCameraOnNextEntry = false;
  // Whether the camera still frames the explorer's CLOUD rather than the
  // Surface object, so the next Surface entry whose object is not that
  // cloud (the escape/bulb/Menger bailout balls, the lattice cell) owes a
  // fit of its own. A whole-system load's auto-fit frames the cloud — for
  // a forward map escape-reset debris inside the solid — and sets this; the
  // entry's fit settles it. Every LATER entry (a Points round trip, a
  // device-loss fallback, a lighting variant change, Restart) keeps the
  // camera the user composed: the fit used to run on all of them, so a
  // zoom or a scaled system was reset on the next switch, and a timeline
  // keyframe's saved pose lost to it on every playback.
  let surfaceFitOwed = true;
  // The forward session's object radius about the origin, null otherwise.
  let forwardObjectRadius: number | null = null;
  // The sphere-inversion construction the live Surface session froze at
  // create (null for every other kind), and the authored block JSON the
  // session was entered with — the construction-edit restart's comparison
  // (syncSphereInversionSurfaceSession) and the force-frame key's input.
  let surfaceSessionSphereInversion: SphereInversionConstruction | null = null;
  /** The live session's route kind when a continuous-motion block can swap
   * its system in place (surface-block-frame.ts), else null: set by the
   * swap kinds' entry arms, cleared at every session door. */
  let surfaceSessionBlockKind: SurfaceBlockKind | null = null;
  let surfaceSessionSphereInversionBlock = "null";
  // The sphairahedron construction the live Surface session froze at create
  // (null for every other kind), and the authored block JSON the session
  // was entered with — the construction-edit restart's comparison
  // (syncSphairahedronSurfaceSession) and the force-frame key's input.
  let surfaceSessionSphairahedron: SphairahedronConstruction | null = null;
  let surfaceSessionSphairahedronBlock = "null";

  /**
   * Run a Surface session entry with {@link surfaceEntrySystem} in place of
   * the document's system, when one is set: the entry builds from the
   * document at every arm, so the override rides the document for exactly
   * the entry's synchronous span and the document is restored after.
   * Nothing the entry does later reads the system from the document (the
   * compile and create continuations check only the token and the mode).
   */
  function withSurfaceEntrySystem<T>(enter: () => T): T {
    const system = surfaceEntrySystem;
    if (system === null) return enter();
    const document = state;
    const entered: AppState = {
      ...document,
      transforms: system.transforms,
      finalTransform: system.finalTransform ?? undefined,
      symmetry: system.symmetry,
      shapeTrap: system.shapeTrap ?? undefined,
      condensationDepthBand: system.condensationDepthBand ?? undefined,
    };
    state = entered;
    try {
      return enter();
    } finally {
      state =
        state === entered
          ? document
          : {
              ...state,
              transforms: document.transforms,
              finalTransform: document.finalTransform,
              symmetry: document.symmetry,
              shapeTrap: document.shapeTrap,
              condensationDepthBand: document.condensationDepthBand,
            };
    }
  }

  const surfaceSessionDeps: RenderSessionDeps<never> = {
    start: () => {
      surfaceOpenedBy = openedBy;
      const exactGlass = surfacePresentationMode === "glass";
      const preserveCamera =
        exactGlass || preserveSurfaceCameraOnNextEntry || !surfaceFitOwed;
      if (exactGlass && !surfaceComputeAvailable()) {
        refuseRenderer(GLASS_WEBGPU_REASON);
        queueMicrotask(() => surfaceSession.exit());
        return { post: () => {}, terminate: () => teardownSurfaceCompute() };
      }
      preserveSurfaceCameraOnNextEntry = false;
      surfaceLatticePresentation = null;
      // A forward arm names its object's radius at its camera fit, below.
      forwardObjectRadius = null;
      surfaceSessionBlockKind = null;
      surfaceSessionSphereInversion = null;
      surfaceSessionSphereInversionBlock = JSON.stringify(
        state.sphereInversion ?? null,
      );
      surfaceSessionSphairahedron = null;
      surfaceSessionSphairahedronBlock = JSON.stringify(
        state.sphairahedron ?? null,
      );
      // Re-run the shared document gate at the session door. The button has
      // already used this answer, but timeline/isolation restores and
      // mid-session document changes can bypass the button. In particular a
      // scheduled document whose inverse analysis fails must never fall
      // through to an escape renderer that ignores B.
      const sessionEligibility = deriveSurfaceEligibility(
        state.transforms,
        state.finalTransform ?? null,
        state.symmetry,
        { computeAvailable: surfaceComputeAvailable() },
        state.schedule ?? null,
        exactGlass ? null : (state.shapeTrap ?? null),
        exactGlass ? null : (state.tiling ?? null),
        state.condensationDepthBand,
        state.sphereInversion ?? null,
        state.chainTwist ?? null,
        state.mengerTwist ?? null,
        state.sphairahedron ?? null,
      );
      if (sessionEligibility.status === "ineligible") {
        refuseRenderer(
          `Surface is unavailable: ${sessionEligibility.note ?? "this document has no supported surface estimator"}.`,
        );
        queueMicrotask(() => surfaceSession.exit());
        return { post: () => {}, terminate: () => teardownSurfaceCompute() };
      }
      // Nobody asked for the wait: a scene that opens by itself does not begin
      // many minutes of WebGL. Whoever presses Surface does.
      if (
        openedBy !== null &&
        !surfaceComputeAvailable() &&
        surfaceTakesMinutesOnWebgl(state, sessionEligibility.kind)
      ) {
        refuseRenderer(
          "Without WebGPU this scene takes many minutes to draw. Press Surface to start.",
        );
        queueMicrotask(() => surfaceSession.exit());
        return { post: () => {}, terminate: () => teardownSurfaceCompute() };
      }
      // The chain twist, resolved once at the session door — the escape
      // arms read its verdict (skip tiling/trap the eligibility refused,
      // pass the block into the builders); the IFS arms ignore it (the
      // dormant disclosure rode the eligibility note). A w-bearing twist
      // lifts the SESSION to the 4D arm even on a flat document — the
      // twist's w extension makes the SET 4D — so the dimension split
      // below reads `twistIs4D` beside the scene's own flatness.
      const twistGate = chainTwistGate(state.chainTwist);
      const twistLive = twistGate.verdict === "live";
      const twistIs4D =
        twistLive &&
        state.chainTwist !== undefined &&
        twistWIsNonTrivial(state.chainTwist);
      // Resolve the finite reflection group exactly once at the session
      // door. Both engines receive this same canonical record; neither
      // renderer is allowed to re-derive roots or interpret the authored
      // group independently. Finite tiling feeds the outer Balloon wrapper;
      // only the infinite lattice lacks the enclosing ball it needs.
      // The lattice arm resolves ONLY after the relevant DE exists: h =
      // cellScale * R derives from the estimator's certified radius, and
      // which radius is the authority depends on the arm (visible for the
      // inverse descents, bounding for the forward orbits). resolveTiling
      // THROWS for a lattice block without that radius, so each arm below
      // resolves against its own DE — never here, where no DE exists yet.
      const surfaceTilingSpec = exactGlass ? undefined : state.tiling;
      if (
        surfaceTilingSpec &&
        isLatticeTilingSpec(surfaceTilingSpec) &&
        state.balloonEcho
      ) {
        refuseRenderer(
          "Lattice tiling is unavailable with Balloon: the infinite set has no finite enclosing ball. Choose finite reflections or turn Balloon off.",
        );
        queueMicrotask(() => surfaceSession.exit());
        return { post: () => {}, terminate: () => teardownSurfaceCompute() };
      }
      // Session replacement can arrive from a previously ballooned scene.
      // Clear that stored/material arm before either tiled system installer
      // runs; otherwise its deliberate simultaneous-composition guard would
      // mistake stale renderer state for this (already validated) document.
      if (surfaceTilingSpec) {
        scene.setSurfaceBalloon(false, state.balloonRadius);
      }
      // Set when this session routes to the WebGPU compute path — fold 3D,
      // escape, ifs4 and bulb kinds alike — the gate below then awaits
      // device + pipeline instead of the GLSL link.
      let computeTarget: SurfaceComputeAnyTarget | null = null;
      // Resolve the authored tiling block against ONE arm's estimator
      // authority radius — the exact rule the shader wrappers and packers
      // enforce (a lattice block resolved against a different radius
      // throws at pack). Each arm calls this with its own authority after
      // its DE exists; finite blocks ignore the radius.
      const resolveSurfaceTiling = (radius: number): ResolvedTiling | null => {
        const resolved = resolveTiling(
          surfaceTilingSpec,
          radius,
          latticePresentationPolicy,
        );
        surfaceLatticePresentation =
          resolved && isResolvedLatticeTiling(resolved)
            ? resolved.presentation
            : null;
        return resolved;
      };
      // The session-level clip pose: an authored clip WITHOUT a pose is
      // placed on the measured chamber content (chamber-content.ts) so the
      // trim is actually visible — the canned catalog shapes are unit-sized
      // at the origin, while the chamber content of every shipped system
      // sits 0.4-1.6 units out, so an unposed clip overlaps nothing and the
      // frame renders empty. FORWARD systems get the bailout ball's
      // {origin, boundingRadius} fit instead: their chaos game samples
      // escape-reset debris, not the set, and the set fills the ball. The
      // authored document keeps the unposed clip; an authored pose wins.
      const poseTilingForSession = (
        raw: ResolvedTiling | null,
        forward: boolean,
        radius: number,
        fourD: boolean,
      ): ResolvedTiling | null => {
        if (!raw) return null;
        const fit = forward
          ? { center: [0, 0, 0] as Vec3, radius }
          : chamberContentFit(
              state.transforms,
              state.finalTransform ?? null,
              raw,
              fourD,
              state.symmetry,
              state.schedule ?? null,
            );
        return poseTilingForContent(raw, fit);
      };
      // The lattice camera fit: target the CANONICAL CELL around the
      // origin, never the global lattice (docs/tiling-contract.md's
      // camera paragraph) — the explorer's cloud fit frames the untiled
      // attractor, which sits far inside the window and opens the session
      // staring at the middle of the floor.
      const fitLatticeCamera = (
        tiling: ResolvedLatticeTiling,
        fourD: boolean,
      ): void => {
        if (preserveCamera) return;
        surfaceFitOwed = false;
        cameraTween.fitToBounds(
          latticeCameraFitBounds(tiling.h, tiling.radius, fourD),
          { fov: scene.camera.fov, aspect: scene.camera.aspect },
        );
      };
      // The forward arms' camera fit: glide out to frame the session's
      // bounding ball of radius `r` about the origin (the escape, bulb,
      // 4D-chain and Menger arms, whose explorer cloud is escape-reset
      // debris inside the solid). ONE definition for all four — they each
      // restated this box, and each gated it on the same preserve flag.
      const fitBallCamera = (r: number): void => {
        forwardObjectRadius = r;
        refreshSurfaceLightGuides();
        if (preserveCamera) return;
        surfaceFitOwed = false;
        cameraTween.fitToBounds(
          {
            minX: -r,
            maxX: r,
            minY: -r,
            maxY: r,
            minZ: -r,
            maxZ: r,
            minR: 0,
            maxR: r,
          },
          { fov: scene.camera.fov, aspect: scene.camera.aspect },
        );
      };
      // The session's authored materials, gated (null = classic+none) —
      // assigned by the same routing arms that build the DE (every arm,
      // the 4D chain's included — it shipped one review round without its
      // assignment, an authored head finish rendering classic there
      // alone), then applied once at the common tail below
      // (scene.setSurfaceMaterials) and handed to the compute gate. ONE
      // derivation per enter, three readers. No initializer: every path
      // to a read assigns first, and tsc's definite-assignment analysis
      // is what PROVES a future arm cannot fall through to the tail
      // classic-by-omission — the exact shape of the bug the initializer
      // would hide.
      let sessionMaterials: SurfaceMaterialSlots | null;
      // Recomputed by the routing below; only the plain-affine 3D branch
      // keeps null unconditionally — WebGL is its natural engine, nothing to
      // explain.
      surfaceWebglDetailToken = null;
      // A grid the PREVIOUS session parked behind a capture must not greet
      // this one either: a surface→surface restart
      // (restartSurfaceRender — the balloon toggle's path) re-enters
      // without ever running deactivate, so its boundary clear can't
      // cover this door.
      pendingSurfaceGrid = null;
      try {
        if (
          sessionEligibility.kind === "sphereInversion" ||
          sessionEligibility.kind === "sphereInversion4"
        ) {
          // A SPHERE-INVERSION block: the scene's subject, replacing the
          // transform system (whose kaleidoscope, final lens and finishes
          // stay dormant — the gate's note says so). The door above has
          // already refused a refused block, tiling, a shape trap and, with
          // no fragment arm, a missing compute adapter, so this arm reads the
          // gate's kind rather than re-classifying. Balloon is the session
          // half of the refusal.
          const balloonRefusal = sphereInversionSessionRefusal({
            balloonEcho: !exactGlass && state.balloonEcho,
          });
          if (balloonRefusal) {
            ui.flashToast(balloonRefusal);
            queueMicrotask(() => surfaceSession.exit());
            return {
              post: () => {},
              terminate: () => teardownSurfaceCompute(),
            };
          }
          const resolution = resolveSphereInversion(state.sphereInversion!);
          if (!resolution.ok) {
            throw new Error(resolution.reasons.join("; "));
          }
          const construction = resolution.construction;
          const fourD = construction.dim === 4;
          // null exactly when the WebGL arm can draw this construction: 4D
          // and any block past the arm's caps are compute-only, and the
          // phrase is the gate's own so the toast below cannot restate it.
          const computeOnlySubject =
            sphereInversionComputeOnlySubject(construction);
          // CONSTRUCTION FIXED AT CREATE: the kernel tables pack from this
          // DE once, and a block edit restarts the session
          // (syncSphereInversionSurfaceSession).
          const de = fourD
            ? buildSphereInversionDE4(construction)
            : buildSphereInversionDE(construction);
          surfaceSessionSphereInversion = construction;
          surfaceSessionIs4D = fourD;
          // The block's materials, keyed on GENERATION (the hit
          // attribution), and the glass backend — decided ONCE here, never
          // re-routed mid-session (a block edit restarts the session). The
          // admission is the panel note's own answer; refused glass shades
          // opaque and the gate note says why. The optical radius is the
          // estimator's origin-centred bounding radius, the ball the look
          // gate's transport measured against.
          const authored = state.sphereInversion!;
          sessionMaterials = sphereInversionShadeSlots(
            sphereInversionGenerationSlots(de.depth),
            exactGlass ? sphereInversionGlassMaterials(authored) : authored,
            de.boundingRadius,
            exactGlass,
          ).materials;
          sessionOpticsBackend =
            sessionMaterials?.optics === true ? "sphereInversion" : undefined;
          ui.setSurfaceSessionKind("sphereInversion");
          surfaceBlankNotice = () => {
            ui.flashToast(
              "This sphere-inversion scene rendered almost nothing — fewer than one ray in a thousand hit it. Try a larger seed, or a camera closer to the generators.",
            );
          };
          const R = de.boundingRadius;
          if (fourD) {
            // Thickness is held at zero (SPHERE_INVERSION_SLAB_REFUSAL,
            // disclosed on the row); the packer throws on any other value.
            surface4SlabAvailable = false;
            ui.setFourDSlabAvailable(false, "sphereInversion");
          }
          if (surfaceComputeAvailable()) {
            computeTarget = {
              kind: fourD ? "sphereInversion4" : "sphereInversion",
              de,
              groundPlane: state.groundPlane,
            };
            scene.enterSurfaceComputeSphereInversionSession(
              fourD,
              state.groundPlane,
              R,
              de.depth,
            );
            if (fourD) {
              scene.setSurface4View(
                fourDView.matrix(),
                liveSliceCenter(),
                0,
                fourDView.sliceAnchor,
              );
            }
          } else if (computeOnlySubject) {
            // Reachable only through mid-session compute loss: the gate
            // refuses ENTRY without compute while this construction has no
            // fragment arm. Never hand the session to a WebGL tracer — it
            // would draw the transform system instead of the block.
            ui.flashToast(
              `Surface render stopped: ${computeOnlySubject} need WebGPU compute, which just became unavailable.`,
            );
            queueMicrotask(() => surfaceSession.exit());
          } else {
            // ?surfacegl, no adapter or a device loss in 3D: the
            // SURFACE_SPHERE_INVERSION fragment arm, the WGSL core's GLSL
            // twin over the same table wire and generation slots. The branch
            // above already sent every construction the arm cannot hold, so
            // what arrives here fits its block by that one decision; the
            // guard states the half of it a reader checks first.
            if (fourD) {
              throw new Error(
                "sphere-inversion fragment arm is 3D only; 4D is compute-only",
              );
            }
            surfaceWebglDetailToken = surfaceWebglDetail({
              computeShaped: true,
              supported: SurfaceComputeRenderer.supported(),
              block: surfaceComputeBlock,
            });
            const slots = sphereInversionShadeSlots(
              sphereInversionGenerationSlots(de.depth),
            );
            // One material for every generation: the arm reads slot 0 for
            // the shared lanes, so one slot carries it under the 24-slot
            // material cap at any depth.
            if (sessionMaterials) {
              sessionMaterials = {
                ...sessionMaterials,
                slots: sessionMaterials.slots.slice(0, 1),
              };
            }
            scene.setSphereInversionSystem(de, slots.colors);
          }
          // No camera refit: the forward families glide out to their
          // bailout ball because their explorer cloud is escape-reset
          // debris inside the solid, but a sphere-inversion Points cloud is
          // an exact boundary sample of this same set, so the explorer's
          // framing already fits the object. Fitting the enclosing ball
          // instead opened the oct6 pearls at a quarter of the pane.
          surfaceGrid.cancel();
        } else if (
          sessionEligibility.kind === "menger" ||
          sessionEligibility.kind === "menger4"
        ) {
          // A MENGER-CARVE block: the scene's subject, replacing the
          // transform system (whose kaleidoscope, final lens, finishes and
          // any chain twist stay dormant — the gate's note says so). The
          // door above has already refused a refused block, tiling and a
          // shape trap, so this arm reads the gate's kind rather than
          // re-classifying. Balloon is the session half of the refusal; the
          // 4D slab is held at zero (the packer throws on any other value).
          const balloonRefusal = state.balloonEcho
            ? MENGER_BALLOON_REFUSAL
            : null;
          if (balloonRefusal) {
            ui.flashToast(balloonRefusal);
            queueMicrotask(() => surfaceSession.exit());
            return {
              post: () => {},
              terminate: () => teardownSurfaceCompute(),
            };
          }
          const mengerBlock = state.mengerTwist!;
          const mengerResolution = resolveMengerTwist(mengerBlock);
          if (!mengerResolution.ok) {
            throw new Error(mengerResolution.reasons.join("; "));
          }
          const mengerConstruction = mengerResolution.construction;
          const menger4D = mengerConstruction.dim === 4;
          // A block edit restarts the session (the panel's edit-timing
          // contract); a continuous-motion block swaps the carve in place,
          // since nothing of it compiles in. Built per dimension so the
          // compute target's kind/DE pairing narrows.
          const mengerDe3 = menger4D ? null : buildMengerDE(mengerConstruction);
          const mengerDe4 = menger4D
            ? buildMengerDE4(mengerConstruction)
            : null;
          const mengerDe = (mengerDe3 ?? mengerDe4)!;
          surfaceSessionIs4D = menger4D;
          surfaceSessionBlockKind = menger4D ? "menger4" : "menger";
          // The transforms are dormant (the gate's note), so the session is
          // classic: null — no finish/pattern/optics slot is derived from a
          // system the render does not draw.
          sessionMaterials = null;
          ui.setSurfaceSessionKind("menger");
          // No empty-set notice: the enclosing box contributes its own
          // surface at every setting (menger-de.ts's NO MEMBERSHIP HOLE
          // paragraph), so the family has no blank-frame signal to fire.
          if (menger4D) {
            // Thickness is held at zero (MENGER_SLAB_REFUSAL, disclosed on
            // the row); the packer throws on any other value.
            surface4SlabAvailable = false;
            ui.setFourDSlabAvailable(false, "menger");
          }
          const mengerR = mengerDe.boundingRadius;
          if (surfaceComputeAvailable()) {
            computeTarget = surfaceComputeSwapTarget(
              mengerDe3 !== null
                ? { kind: "menger", de: mengerDe3 }
                : { kind: "menger4", de: mengerDe4! },
              {
                balloon: false,
                groundPlane: state.groundPlane,
                shapeTrap: null,
              },
            );
            scene.enterSurfaceComputeMengerSession(
              menger4D,
              state.groundPlane,
              mengerR,
              mengerDe.maxDepth,
            );
            if (menger4D) {
              scene.setSurface4View(
                fourDView.matrix(),
                liveSliceCenter(),
                0,
                fourDView.sliceAnchor,
              );
            }
          } else if (menger4D) {
            // Reachable only through mid-session compute loss: the gate
            // refuses ENTRY without compute while no 4D fragment arm
            // exists (the escape4 verdict one family over).
            ui.flashToast(
              "Surface render stopped: the 4D hyper-Menger needs WebGPU compute, which just became unavailable.",
            );
            queueMicrotask(() => surfaceSession.exit());
          } else {
            // ?surfacegl, no adapter or a device loss in 3D: the
            // SURFACE_MENGER fragment arm, the WGSL core's GLSL twin.
            surfaceWebglDetailToken = surfaceWebglDetail({
              computeShaped: true,
              supported: SurfaceComputeRenderer.supported(),
              block: surfaceComputeBlock,
            });
            scene.setMengerSystem(
              mengerDe3 ?? buildMengerDE(mengerConstruction),
              escapeSlotColor(),
            );
          }
          // The explorer camera was framed on the placeholder transforms'
          // cloud — for this family the session frames the construction's
          // own box ball instead (the forward arms' glide, whose cloud is
          // escape-reset debris inside the solid for the same reason).
          fitBallCamera(mengerR);
          surfaceGrid.cancel();
        } else if (
          sessionEligibility.kind === "sphairahedron" ||
          sessionEligibility.kind === "sphairahedron4"
        ) {
          // A SPHAIRAHEDRON block: the scene's subject, replacing the
          // transform system (whose kaleidoscope, final lens and finishes
          // stay dormant — the gate's note says so). The door above has
          // already refused a refused block, tiling and a shape trap, so
          // this arm reads the gate's kind rather than re-classifying.
          // Balloon is the session half of the refusal; the 4D slab is
          // held at zero (the packer throws on any other value).
          const balloonRefusal = sphairahedronSessionRefusal({
            balloonEcho: state.balloonEcho,
          });
          if (balloonRefusal) {
            ui.flashToast(balloonRefusal);
            queueMicrotask(() => surfaceSession.exit());
            return {
              post: () => {},
              terminate: () => teardownSurfaceCompute(),
            };
          }
          const resolution = resolveSphairahedron(state.sphairahedron!);
          if (!resolution.ok) {
            throw new Error(resolution.reasons.join("; "));
          }
          const construction = resolution.construction;
          const fourD = construction.dim === 4;
          // CONSTRUCTION FIXED AT CREATE: the face/term/piece tables pack
          // from this DE once, and a block edit restarts the session
          // (syncSphairahedronSurfaceSession). Built per dimension so the
          // compute target's kind/DE pairing narrows.
          const de3 = fourD ? null : buildSphairahedronDE(construction);
          const de4 = fourD ? buildSphairahedronDE4(construction) : null;
          const de = (de3 ?? de4)!;
          surfaceSessionSphairahedron = construction;
          surfaceSessionIs4D = fourD;
          // The transforms are dormant (the gate's note), so nothing is
          // derived from them — the session's materials ride the block's OWN
          // per-face finishes (sphairahedronShadeSlots), null when the field
          // is absent or every face is classic: the classic kernels,
          // byte-identically.
          const shade = sphairahedronShadeSlots(
            de.faceCount,
            state.sphairahedron,
          );
          sessionMaterials = shade.materials;
          ui.setSurfaceSessionKind("sphairahedron");
          if (fourD) {
            // Thickness is held at zero (SPHAIRAHEDRON_SLAB_REFUSAL,
            // disclosed on the row); the packer throws on any other value.
            surface4SlabAvailable = false;
            ui.setFourDSlabAvailable(false, "sphairahedron");
          }
          const R = de.boundingRadius;
          const faceColors = shade.colors;
          if (surfaceComputeAvailable()) {
            computeTarget =
              de3 !== null
                ? {
                    kind: "sphairahedron",
                    de: de3,
                    groundPlane: state.groundPlane,
                  }
                : {
                    kind: "sphairahedron4",
                    de: de4!,
                    groundPlane: state.groundPlane,
                  };
            scene.enterSurfaceComputeSphairahedronSession(
              fourD,
              state.groundPlane,
              de.boundCenter,
              R,
              de.foldCap,
            );
            if (fourD) {
              scene.setSurface4View(
                fourDView.matrix(),
                liveSliceCenter(),
                0,
                fourDView.sliceAnchor,
              );
            }
          } else {
            // ?surfacegl, no adapter or a device loss in 3D: the
            // SURFACE_SPHAIRA fragment arm, the WGSL core's GLSL twin over
            // the same table wire and per-face slots. The arm's caps cover
            // every shipped construction (the per-construction limit asked,
            // never assumed) — past them the construction is compute-only,
            // and mid-session loss exits with the gate's toast.
            if (fourD) {
              throw new Error(
                "sphairahedron fragment arm is 3D only; 4D is compute-only",
              );
            }
            const armLimit = sphairahedronFragmentArmLimit({
              faceCount: de.faceCount,
              termCount: de.termCount,
              pieceCount: de.pieceCount,
            });
            if (armLimit !== null) {
              ui.flashToast(
                `Surface render stopped: this sphairahedron (past the ${armLimit} cap) needs WebGPU compute, which just became unavailable.`,
              );
              queueMicrotask(() => surfaceSession.exit());
            } else {
              surfaceWebglDetailToken = surfaceWebglDetail({
                computeShaped: true,
                supported: SurfaceComputeRenderer.supported(),
                block: surfaceComputeBlock,
              });
              scene.setSphairahedronSystem(
                de3 ?? buildSphairahedronDE(construction),
                faceColors,
              );
            }
          }
          // No camera refit: the explorer's Points cloud is an exact
          // boundary sample of this same set (the inverse-iteration walk),
          // so the explorer's framing already fits the object — the
          // sphere-inversion arm's rationale, one family over.
          surfaceGrid.cancel();
        } else if (
          // The SCENE's dimension (scene-dimension.ts), which a
          // sphere-inversion block decides — the arm above takes every
          // routable block, so this reads the transforms' flatness here.
          scenePartsAreNonFlat(
            state.transforms,
            state.finalTransform ?? null,
            state.symmetry,
            // Surface never draws the plotted-point lift (scene-dimension.ts).
            null,
            state.sphereInversion,
            state.mengerTwist,
            state.sphairahedron,
          ) ||
          // The chain twist's w extension makes the SET 4D even on a
          // flat document — the 4D chain's SO(4) rows are the only
          // estimator that can apply it, so a flat escape document
          // carrying one lifts to this arm (the eligibility derivation
          // made the same call and routed kind escape4; a refused or
          // dormant twist never reaches here live).
          (twistIs4D &&
            analyzeEscapeSystem(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
            ).status === "eligible")
        ) {
          // A 4D system: the w = sliceCenter cross-section (or slab) of the
          // rotor-posed attractor. Rotor + slice are LIVE per frame
          // (tickRender pushes them every tick): unlike flame/solid-4D's
          // frozen pose snapshot — frozen there because a pose change
          // invalidates their whole accumulation — the surface recomputes
          // every pixel every frame, so the 4D pose stays exactly as live as
          // the camera. The document's kaleidoscope rides into the DE: the 4D
          // descent sweeps its sectors — w-planes and twists included — so
          // the surfaced set is the plotted set. The 4D kind PREFERS the
          // compute renderer (the affine4 kernel core; rotor/slice ride every
          // frame spec); the fragment tracer is the fallback arm (?surfacegl
          // / no adapter / device loss).
          surfaceSessionIs4D = true;
          if (
            analyzeSurfaceSystem4(
              state.transforms,
              state.finalTransform ?? null,
              state.schedule ?? null,
              state.symmetry,
              state.condensationDepthBand,
            ).status === "ineligible"
          ) {
            // The 4D IFS gate refused, so the FORWARD-ORBIT complement one
            // dimension up — `analyzeEscapeSystem4`'s chain of
            // non-contracting folds and quaternion squares. The 3D branch
            // below reads the two gates in exactly this order for exactly
            // this reason; there is no 4D Mandelbulb arm beside it, because a
            // triplex power has no fourth component (bulb-de.ts's model
            // refusal, which the 4D escape gate inherits by refusing a bulb
            // LINK).
            //
            // COMPUTE-ONLY, and by the shipped precedent rather than a
            // shortcut: the fragment 4D tracer carries no fold GLSL and an
            // escape chain is fold-shaped by nature — so, exactly like a
            // fold-shaped 4D session, entry is refused when compute is
            // unavailable rather than handed to a tracer that cannot render
            // it.
            const de = buildEscapeDE4(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
              // The chain twist rides the document: the eligibility gate
              // already refused a refused block, a dormant one is absent
              // here, and a live one's SO(4) rows compose into the 4D
              // wire. The session skips tiling/trap when it is live (the
              // refusals below), mirroring the 3D arm.
              twistLive ? (state.chainTwist ?? null) : null,
            );
            // Lattice: the forward chain's marching ball is the
            // estimator authority (escape4's packer pins the same radius);
            // the clip pose is the bailout ball's. A live twist refuses
            // tiling — the eligibility's combination policy, which the
            // session honors by not posing a clip at all.
            const surfaceTiling = twistLive
              ? null
              : poseTilingForSession(
                  resolveSurfaceTiling(de.boundingRadius),
                  true,
                  de.boundingRadius,
                  true,
                );
            if (surfaceTiling && isResolvedLatticeTiling(surfaceTiling)) {
              fitLatticeCamera(surfaceTiling, true);
            }
            // The head link's finish, exactly as the 3D escape/bulb arms
            // take it: the 4D chain's kernels leave firstChoice at 0 too,
            // so slot 0 is the whole wire one dimension up. This arm
            // shipped without the assignment for one review round — an
            // authored head finish rendered classic on a 4D chain alone.
            sessionMaterials = escapeSlotMaterials(de.patternCalibration);
            ui.setSurfaceSessionKind("escape");
            surfaceSessionBlockKind = "escape4";
            // A forward orbit cannot thread a segment, so there is no
            // slab at any thickness (escape-de-4d.ts's NO SLAB
            // paragraph) — the panel row disables with its own reason on
            // the tooltip (the session kind routes it): the cover that
            // answers the IFS descent's nonlinear folds cannot reach
            // here, because a forward orbit has no branch enumeration to
            // sample the segment through.
            surface4SlabAvailable = false;
            ui.setFourDSlabAvailable(false);
            surfaceBlankNotice = () => {
              ui.flashToast(
                "This 4D chain rendered almost nothing — fewer than one ray in a thousand hit it. Its escape-time set may be empty, too thin to see, or missed by this w-slice; try another slice, or a smaller weight or scale on one of the links.",
              );
            };
            if (surfaceComputeAvailable()) {
              // The 3D escape arm's trap wiring, one dimension up — the
              // channel's 4D half is this ONE core (no fragment mirror
              // exists by design). A live twist refuses the trap (the
              // eligibility's combination policy), so the target
              // carries none.
              computeTarget = surfaceComputeSwapTarget(
                { kind: "escape4", de },
                {
                  balloon: false,
                  groundPlane: state.groundPlane,
                  shapeTrap: twistLive ? null : (state.shapeTrap ?? null),
                  tiling: surfaceTiling ?? undefined,
                },
              );
              scene.enterSurfaceComputeEscape4Session(
                state.groundPlane,
                de.boundingRadius,
                twistLive ? null : (state.shapeTrap ?? null),
              );
              scene.setSurface4View(
                fourDView.matrix(),
                liveSliceCenter(),
                0,
                fourDView.sliceAnchor,
              );
              surfaceGrid.cancel();
              // The explorer cloud of a non-contracting 4D system is the
              // same escape-reset debris the 3D branch frames away from,
              // and it sits inside the solid for the same reason.
              fitBallCamera(de.boundingRadius);
            } else {
              // The fold-4D refusal's wording, one family over — reachable
              // only through mid-session compute loss, since the
              // eligibility gate refuses ENTRY without compute.
              ui.flashToast(
                "Surface render stopped: 4D escape-time chains need WebGPU compute, which just became unavailable.",
              );
              queueMicrotask(() => surfaceSession.exit());
            }
          } else {
            const de = buildSurfaceDE4(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
              {
                condensationDepthBand: state.condensationDepthBand,
                schedule: state.schedule ?? null,
              },
            );
            // Lattice: the shared origin-visible authority remains the 4D
            // descent's FULL visible radius
            // estimator authority (never the slice-adjusted one), the
            // camera frames the canonical cell, not the lattice, and the
            // clip pose is measured from the folded 4D content.
            const originVisibleRadius = surfaceOriginVisibleRadius(de);
            const surfaceTiling = poseTilingForSession(
              resolveSurfaceTiling(originVisibleRadius),
              false,
              originVisibleRadius,
              true,
            );
            if (surfaceTiling && isResolvedLatticeTiling(surfaceTiling)) {
              fitLatticeCamera(surfaceTiling, true);
            }
            sessionMaterials = surfaceSlotMaterials(
              state.transforms,
              ifsShadeSlots(de),
              de.patternCalibration,
            );
            // An IFS-shaped 4D session — the balloon's live shape one
            // dimension up, so its rows stay reachable.
            ui.setSurfaceSessionKind("ifs");
            surfaceSessionBlockKind = "ifs4";
            // The slice-thickness slider is live wherever the slab is
            // SOUND: boxfold/affine systems take the exact segment path,
            // and nonlinear fold sets (spherefold/mandelbox, recursive or
            // in the final lens) are answered by the bounded midpoint
            // cover the compute kernels and the CPU oracle share. Under a
            // FINITE reflection group the slab composes: the wall split
            // for segment-exact fold sets, and the split-plus-cover
            // composition (each folded piece covered at its own midpoints)
            // for the nonlinear ones. The lattice arm, a swirl final, and
            // condensation each refuse, and each names itself in the
            // panel's reason.
            surface4SlabAvailable =
              slabSupported4(de) &&
              (surfaceTiling === null ||
                !isResolvedLatticeTiling(surfaceTiling));
            ui.setFourDSlabAvailable(
              surface4SlabAvailable,
              surfaceTiling
                ? isResolvedLatticeTiling(surfaceTiling)
                  ? "tiling"
                  : surface4SlabAvailable
                    ? null
                    : de.foldFinal?.foldKind === SURFACE_LENS_SWIRL
                      ? "swirl"
                      : "condensation"
                : de.foldFinal?.foldKind === SURFACE_LENS_SWIRL
                  ? "swirl"
                  : de.condensation !== undefined
                    ? "condensation"
                    : null,
            );
            // Routing by MEASURED verdict: PLAIN 4D prefers compute, EVERY 4D
            // SESSION PREFERS COMPUTE, kaleidoscope included. The fragment 4D
            // tracer is the fallback arm (`?surfacegl` / no adapter / device
            // loss), which is the 3D fold/escape arrangement one dimension
            // up.
            //
            // MEASURED 2026-08-17 on real Iris Xe (TGL GT2) through
            // ANGLE/Mesa, 1024x640, identity rotor, centred slice,
            // production build, one FRESH session per cell, both arms
            // FORCED so neither is the routing rule measuring itself:
            //
            //   node scripts/slice-cliff.probe.mjs <url> --display=:0 \
            //     --arm=both --scenes=<plain4|kaleido4> --slices=0 --settle=1
            //
            //   plain4   (3 maps, order 1)          WebGL  11.5s  compute 3.0s
            //   kaleido4 (2 maps, order 6, twist 1) WebGL 637.5s  compute 53.1s
            //
            // THE ORDER-6 ROW IS WHY THIS LINE MOVED. It used to read WebGL
            // 147s against compute 179s — a 1.2x for the fragment arm that
            // sat inside its own run-to-run spread (147/444/604/637s at
            // nominally identical conditions, because the strip pump's cost
            // evidence starts class-pessimistic and ratchets off the job's
            // own measurements, so an expensive scene's total is
            // path-dependent), so the rule stood on a null result. A
            // later pass found the compute arm's hit-shade sizer asking for a
            // batch width that was its own cost model's attribution pivot
            // rather than anything about the scene, and fixing that took the
            // compute row to 53.1s. That is 2.8x faster than the FASTEST run
            // the fragment arm has ever recorded here and 12x this cell's,
            // with a ~5% run-to-run spread against a 4x one — no longer a
            // null result in either magnitude or repeatability. First frame
            // moves the same way: 0.21s against 4.86s.
            //
            // Both arms settle the SAME picture: 8 supersampling passes at
            // `subPixelSample`'s offsets, which `scene.ts`'s strip pump and
            // `surface-compute.ts` share by import, and
            // `scripts/surface-4d.verify.mjs` step (e) holds them to an
            // object-mask IoU on BOTH scenes.
            //
            // FOLD-shaped 4D systems remain compute-ONLY rather than
            // compute-PREFERRING: the fragment 4D tracer carries no fold GLSL
            // (deliberately — the 3D fold GLSL already sits at Mesa's link
            // cliff, and a 243-branch 4D body there would be unshippable), so
            // there is no fragment arm to fall back to. That is the one thing
            // `foldShaped4` still decides here. At order > 1 the DE's own
            // superlinear order cost (x13.5 per query at order 6 on the CPU
            // oracle, matched on the GPU, and paid identically by BOTH arms)
            // is disclosed by the honest progress row, never a refusal —
            // which is why the kaleido4 row is still tens of seconds after a
            // 12x.
            //
            // `?surfacegl` is the escape hatch that keeps this
            // re-measurable: rerun the two commands before changing this
            // line.
            const foldShaped4 =
              deHasFolds4(de) ||
              (de.foldFinal !== null &&
                de.foldFinal.foldKind !== SURFACE_LENS_SWIRL);
            if (surfaceComputeAvailable()) {
              // No GLSL system upload — the enter twin owns the session
              // resets, and the live view flows through setSurface4View into
              // the scene state every frame spec re-reads. The balloon and
              // the floor lift with the session, and their precedence is the
              // 3D compute arm's — the two never compile together, and the
              // balloon wins.
              const groundPlane4 = state.groundPlane && !state.balloonEcho;
              computeTarget = surfaceComputeSwapTarget(
                { kind: "ifs4", de },
                {
                  balloon: state.balloonEcho,
                  groundPlane: groundPlane4,
                  shapeTrap: null,
                  tiling: surfaceTiling ?? undefined,
                },
              );
              scene.enterSurfaceCompute4Session(
                de,
                state.balloonEcho,
                groundPlane4,
              );
              // The GLSL 4D tracer is not this session's renderer: clear
              // any previous GLSL session's closed-solid stamp, so the
              // tail's materials install cannot compile a signed query
              // over a material that carries no condensation shapes.
            } else if (foldShaped4) {
              // Reachable only through mid-session compute loss (device
              // loss / create failure re-enter this routing with the block
              // latched) — the eligibility gate refuses fold-4D ENTRY when
              // compute is unavailable. There is no tracer that can render
              // this session: exit the mode with the reason rather than
              // hand a fold-blind tracer the wrong object. Deferred a tick
              // exactly like the build-failure fallback below — enter()
              // stores the handle only after start() returns, and exit()
              // has to see it.
              ui.flashToast(
                "Surface render stopped: 4D folds need WebGPU compute, which just became unavailable.",
              );
              queueMicrotask(() => surfaceSession.exit());
            } else {
              // The WebGL session says why compute passed. Every 4D system is
              // compute-shaped, so this arm is always an explanation owed —
              // except for the deliberate `?surfacegl` flag, which
              // `surfaceWebglDetail` returns null for on its own.
              surfaceWebglDetailToken = surfaceWebglDetail({
                computeShaped: true,
                supported: SurfaceComputeRenderer.supported(),
                block: surfaceComputeBlock,
              });
              scene.setSurfaceSystem4(
                de,
                surfaceSlotColors(state.transforms, ifsShadeSlots(de)),
                surfaceTrapIndices(state.transforms, ifsShadeSlots(de)),
                surfaceTiling,
              );
            }
            scene.setSurface4View(
              fourDView.matrix(),
              liveSliceCenter(),
              surface4SlabAvailable ? fourDView.sliceThickness : 0,
              fourDView.sliceAnchor,
            );
            // No grid for the 4D surface (the live rotor/slice would
            // invalidate one per frame) — and a still-building 3D grid from
            // a previous session must not land mid-4D-session.
            surfaceGrid.cancel();
          }
        } else if (
          analyzeSurfaceSystem(
            state.transforms,
            state.finalTransform ?? null,
            state.schedule ?? null,
            state.symmetry,
            state.condensationDepthBand,
          ).status === "ineligible"
        ) {
          // The IFS gate refused — so one of the two FORWARD-ORBIT
          // complements (the escape-time folds, or the Mandelbulb). Neither
          // map has an attractor to descend onto; each has an escape-time
          // set whose boundary Surface marches by iterating the map FORWARD
          // from every query, and that is what the mode renders for them.
          // Both kinds PREFER the compute renderer like every fold-shaped
          // session (the kernels' forward-orbit cores); the
          // SURFACE_ESCAPE/SURFACE_BULB GLSL variants are the fallback arms
          // (?surfacegl / no adapter / device loss). No grid for either —
          // the empty-space chain's validity argument is IFS-specific. The
          // order of the two tests below MATTERS only in the sense that the
          // gates are disjoint by construction (a pure fold is not a pure
          // triplex power), so it reads as the eligibility function's own
          // order and nothing more.
          surfaceSessionIs4D = false;
          // Both shapes are compute-shaped — compute is their home, so a
          // WebGL session says why it passed (null for the deliberate
          // ?surfacegl flag).
          const forwardWebglDetail = (): void => {
            surfaceWebglDetailToken = surfaceWebglDetail({
              computeShaped: true,
              supported: SurfaceComputeRenderer.supported(),
              block: surfaceComputeBlock,
            });
          };
          // Neither forward session ever takes the balloon (measured for
          // the folds and for the bulb alike: a filled solid's interior
          // reaches the ball center, so its echo swallows the camera —
          // scene.ts nulls the ball and renders plain), so their compute
          // preference stands regardless of the shared toggle, and the
          // panel hides the rows outright rather than leaving them
          // visible-but-inert (ui.setSurfaceSessionKind).
          //
          // The GROUND PLANE survives where the balloon degenerates, for
          // both — and since neither balloons there is no precedence to
          // resolve here, unlike the IFS compute arm below.
          let R: number;
          if (
            analyzeEscapeSystem(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
            ).status === "eligible"
          ) {
            ui.setSurfaceSessionKind("escape");
            surfaceSessionBlockKind = "escape";
            const de = buildEscapeDE(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
              // The chain twist rides the document (the eligibility gate
              // already refused a refused block and routed a w-bearing
              // one to the 4D arm, so a live twist here is w-free).
              twistLive ? (state.chainTwist ?? null) : null,
            );
            // Lattice: the forward chain's bailout marching ball is the
            // estimator authority; the clip pose is the bailout ball's.
            // A live twist refuses tiling — the eligibility's combination
            // policy, which the session honors by not posing a clip.
            const surfaceTiling = twistLive
              ? null
              : poseTilingForSession(
                  resolveSurfaceTiling(de.boundingRadius),
                  true,
                  de.boundingRadius,
                  false,
                );
            if (surfaceTiling && isResolvedLatticeTiling(surfaceTiling)) {
              fitLatticeCamera(surfaceTiling, false);
            }
            R = de.boundingRadius;
            sessionMaterials = escapeSlotMaterials(de.patternCalibration);
            // The gate admits shapes whose non-escaping set is EMPTY, and
            // this mode then draws a background gradient with a live
            // progress row and nothing anywhere saying why — the same
            // silent-failure class as a blanked lens settle. A chain whose
            // composite expands too hard escapes on its first pass
            // everywhere: `mbox2 pre-scale 4`, `boxfold6 x3`, and a lone
            // spherefold at any weight (which this covers too). Armed here,
            // where the chain length is known; FIRED by the settle, on the
            // evidence below.
            surfaceBlankNotice = () => {
              ui.flashToast(
                de.links.length > 1
                  ? // The chain admits POWER links, and the wording
                    // follows ("weight or scale", not "fold weight"): a
                    // triplex power carries no fold weight, and its SCALE is
                    // the knob that matters. Deliberately no cross-family
                    // special case beyond that — the closed-form stiffness
                    // bound that would have named the offending link fires
                    // across a whole range that measurably renders
                    // (escape-de.ts's POWER LINKS paragraph), which is the
                    // blank notice's own second-cut lesson.
                    "This chain rendered almost nothing — fewer than one ray in a thousand hit it. Its escape-time set may be empty or too thin to see; try a smaller weight or scale on one of the links."
                  : "This fold rendered almost nothing — fewer than one ray in a thousand hit it. Its escape-time set may be empty or too thin to see; try a smaller fold weight or scale.",
              );
            };
            if (surfaceComputeAvailable()) {
              // The shape-trap channel — create-time geometry on the
              // target (the kernels bake the SDF), the live pose block
              // riding every frame spec off the scene's stored
              // document block. A live twist refuses the trap (the
              // eligibility's combination policy), so the target
              // carries none.
              computeTarget = surfaceComputeSwapTarget(
                { kind: "escape", de },
                {
                  balloon: false,
                  groundPlane: state.groundPlane,
                  shapeTrap: twistLive ? null : (state.shapeTrap ?? null),
                  tiling: surfaceTiling ?? undefined,
                },
              );
              scene.enterSurfaceComputeEscapeSession(
                state.groundPlane,
                de.boundingRadius,
                twistLive ? null : (state.shapeTrap ?? null),
              );
            } else {
              forwardWebglDetail();
              scene.setEscapeSystem(
                de,
                escapeSlotColor(),
                twistLive ? null : (state.shapeTrap ?? null),
                surfaceTiling,
              );
            }
          } else {
            // The Mandelbulb — the escape arm one formula over.
            // buildBulbDE throws on a system analyzeBulbSystem refuses,
            // which the eligibility gate has already excluded; the outer
            // catch is the backstop either way.
            ui.setSurfaceSessionKind("bulb");
            surfaceSessionBlockKind = "bulb";
            surfaceBlankNotice = () => {
              ui.flashToast(
                "This power rendered almost nothing — fewer than one ray in a thousand hit it. Try a smaller scale on the map.",
              );
            };
            const de = buildBulbDE(
              state.transforms,
              state.finalTransform ?? null,
              state.symmetry,
              twistLive ? (state.chainTwist ?? null) : null,
            );
            // Lattice: the bulb's query-space marching ball is the
            // estimator authority; the clip pose is the bailout ball's.
            const surfaceTiling = poseTilingForSession(
              resolveSurfaceTiling(de.boundingRadius),
              true,
              de.boundingRadius,
              false,
            );
            if (surfaceTiling && isResolvedLatticeTiling(surfaceTiling)) {
              fitLatticeCamera(surfaceTiling, false);
            }
            sessionMaterials = escapeSlotMaterials(de.patternCalibration);
            // NOT the orbit bailout: the bulb's marching ball is its own
            // query-space bound, the one number every radius here wants.
            R = de.boundingRadius;
            if (surfaceComputeAvailable()) {
              // The escape arm's trap wiring, one formula over.
              computeTarget = surfaceComputeSwapTarget(
                { kind: "bulb", de },
                {
                  balloon: false,
                  groundPlane: state.groundPlane,
                  shapeTrap: state.shapeTrap ?? null,
                  tiling: surfaceTiling ?? undefined,
                },
              );
              scene.enterSurfaceComputeBulbSession(
                state.groundPlane,
                de.boundingRadius,
                state.shapeTrap ?? null,
              );
            } else {
              forwardWebglDetail();
              scene.setBulbSystem(
                de,
                escapeSlotColor(),
                state.shapeTrap ?? null,
                surfaceTiling,
              );
            }
          }
          surfaceGrid.cancel();
          // The explorer camera was framed on the chaos game's cloud —
          // for a non-contracting map that is escape-reset debris near
          // the origin, which sits INSIDE the escape-time solid: the
          // session would open on a featureless interior wall. Glide out
          // to frame the bailout ball instead; the user dives back in
          // from a view that shows the object. (Exactly as true of the
          // Mandelbulb, whose chaos-game cloud is the same debris and
          // whose solid likewise contains the origin — measured 100% of a
          // 0.1R neighbourhood of the centre interior.)
          fitBallCamera(R);
        } else {
          surfaceSessionIs4D = false;
          // An ordinary IFS session — the balloon's live shape, so its
          // controls stay reachable (subject to the 4D/off gates elsewhere).
          ui.setSurfaceSessionKind("ifs");
          surfaceSessionBlockKind = "ifs";
          const de = buildSurfaceDE(
            state.transforms,
            state.finalTransform ?? null,
            state.symmetry,
            {
              condensationDepthBand: state.condensationDepthBand,
              schedule: state.schedule ?? null,
            },
          );
          // Lattice: the 3D descent's certified origin-visible radius restores
          // a plain tight ball's bound-centre offset; final lenses already
          // carry that offset in visibleBoundingRadius. The camera frames the
          // canonical cell, and the clip pose is measured from the folded 3D
          // content.
          const originVisibleRadius = surfaceOriginVisibleRadius(de);
          const surfaceTiling = poseTilingForSession(
            resolveSurfaceTiling(originVisibleRadius),
            false,
            originVisibleRadius,
            false,
          );
          if (surfaceTiling && isResolvedLatticeTiling(surfaceTiling)) {
            fitLatticeCamera(surfaceTiling, false);
          }
          // The 3D FOLD core's transport is a MEASURED refusal on real
          // hardware: a fold transport invocation exceeds the kernel
          // driver's GPU-job timeout at every budget that exercises the
          // work-list (the width-12 frontier's dynamic indexing spills to
          // scratch inside the transport's deep call nesting — the
          // kernel-confirmed GPU-job reset, every attempt, `ring gfx
          // timeout`), so a fold session renders classic, disclosed,
          // until the spill is fixed or a per-invocation time bound
          // exists. The affine ladder carries no frontier and is
          // measured OK, as is the 4D pair (fold4 included — its
          // frontier does not spill under the transport's nesting).
          sessionMaterials = surfaceSlotMaterials(
            state.transforms,
            ifsShadeSlots(de),
            de.patternCalibration,
          );
          const compute =
            surfaceComputeAvailable() && surfaceComputeEligible(de);
          surfaceComputeForRealLight =
            compute &&
            !surfaceComputeEligible(de, setSurfaceRealLight(state, undefined));
          if (compute) {
            // The WebGPU compute path: no GLSL system upload — the fold
            // variant must never compile here (its ~25s Mesa link and the
            // kernel-confirmed i915 preemption hang at entry are what this
            // path removes) — and no grid request: the kernel marches
            // gridless by decision (49µs/ray was measured without it; the
            // fallback re-enter requests one when it routes the WebGL
            // branch). Balloon sessions PREFER compute (the kernels carry
            // the inverted-union wrapper; the GLSL arm remains the
            // ?surfacegl/no-adapter fallback): the flag on the target
            // compiles the wrapper, and the scene stores the same value at
            // enterSurfaceComputeSession so every frame spec attaches the
            // live balloon block — state.balloonEcho is the one source both
            // reads come from, at the same moment. The balloon's
            // grid-validity rule therefore has NOTHING to gate on this
            // route: no core in surface-de-gpu.ts reads a grid in either
            // dimension, so a compute balloon session is gridless for the
            // reason every compute session is, not for the balloon's. The
            // rule reaches these systems only through the fallback re-enter
            // below (?surfacegl / no adapter / device loss).
            //
            // The ground plane yields to an active balloon: the two never
            // compile together (surface-de-gpu.ts's groundPlane+balloon
            // codegen throw), so this is the one place both reads resolve
            // down to a single flag, at the same moment — fed to both the
            // compute target and the scene's stored intent below.
            const groundPlane = state.groundPlane && !state.balloonEcho;
            computeTarget = surfaceComputeSwapTarget(
              { kind: "ifs", de },
              {
                balloon: state.balloonEcho,
                groundPlane,
                shapeTrap: null,
                tiling: surfaceTiling ?? undefined,
              },
            );
            scene.enterSurfaceComputeSession(
              de,
              state.balloonEcho,
              groundPlane,
              surfaceTiling,
            );
          } else {
            // This session runs the WebGL tracer — the progress row says why
            // compute passed, when it did (null for affine systems and the
            // ?surfacegl flag: deliberate choices).
            surfaceWebglDetailToken = surfaceWebglDetail({
              computeShaped: deHasFolds(de) || de.foldFinal !== null,
              supported: SurfaceComputeRenderer.supported(),
              block: surfaceComputeBlock,
            });
            scene.setSurfaceSystem(
              de,
              surfaceSlotColors(state.transforms, ifsShadeSlots(de)),
              surfaceTrapIndices(state.transforms, ifsShadeSlots(de)),
              surfaceTiling,
            );
            // Kick the empty-space grid build. Async and optional: the
            // session renders gridless until it lands, and a superseding
            // session boundary drops it by id.
            //
            // In balloon mode it is CONDITIONAL (re-opening the balloon's
            // earlier blanket refusal): the grid's floors bound the FRACTAL
            // alone, not the union, and the shell can be nearer than any
            // floor admits — but exactly while the shell CLEARS the grid box
            // those floors are valid again, which the rest state satisfies on
            // every measured system and both inflation regimes fail. This is
            // the REQUEST half of that decision and it is asked ONCE, at the
            // entry radius: a built grid stays valid at every radius the
            // predicate admits, so a radius sweep re-answers only the
            // per-frame enable (scene.setSurfaceBalloonRadius -> the
            // uGridEnabled write), never this. `surfaceGridSpec`'s halfExtent
            // is resolution-independent (visibleBoundingRadius * 1.03), so a
            // worker downshift cannot move the predicate under the decision
            // made here. The cancel keeps the session-boundary invariant
            // (re-stamp or cancel the outstanding id) so an earlier enter's
            // in-flight build can't land in a session that refused one.
            //
            // The disclosed cost of asking once: a session ENTERED
            // mid-inflation marches gridless for its whole life, even
            // once the radius settles back to rest. That is the cheap
            // direction (gridless is correct, only slower) and it is
            // barely reachable — the shipped radius is the rest one, the
            // balloon checkbox re-enters the session, and the Inflate
            // sweep starts from rest rather than being entered from.
            // A lattice session never requests a grid: the empty-space
            // chain's floors bound the ATTRACTOR inside the cube, but the
            // rendered content is the infinite mirrored lattice, which
            // repeats beyond any box — the floors would bound nothing.
            requestSurfaceGridFor(de, Boolean(surfaceTiling));
          }
        }
        // The surface balloon — lifted to 4D as well, so no dimension gate
        // here any more. This stores the live on/rMult pair (the compute
        // frame specs and both fragment tracers' uniforms derive from it);
        // the scene's own gate is what keeps it off where there is no ball to
        // certify against — a forward-orbit session in either dimension nulls
        // that ball, because a filled solid's echo swallows the camera. On
        // the compute route the fragment materials stay untouched by the
        // session, so the uniform write is inert until a fallback re-enter
        // compiles one.
        if (!exactGlass && state.balloonEcho) syncBalloonPaletteToScene();
        scene.setSurfaceBalloon(
          !exactGlass && state.balloonEcho,
          state.balloonRadius,
        );
        // The session's authored materials — the arms' gated derivation
        // applied once for both engines: the fragment materials' lanes +
        // defines (inert until a WebGL session draws them) and the compute
        // frame specs' disclosure both read the scene's stored value; the
        // compute renderer's own copy rides create() below. null (a classic
        // document) keeps every program literally today's text.
        scene.setSurfaceMaterials(sessionMaterials);
        // The ground plane — lifted to 4D likewise. This stores the live
        // intent; the scene's own gate keeps it off under the balloon variant
        // (the pack layer force-drops the plane define when the balloon
        // lands) and re-asserts it per install, so this needs no `&&
        // !state.balloonEcho`.
        scene.setSurfaceGroundPlane(state.groundPlane);
        // Lighting/color settings + (when the colorSource needs one) the
        // ramp LUT: pushed at entry so a fresh session reflects the
        // persisted SurfaceParams; the control-spec effects keep them live
        // from there.
        syncSurfaceSettleSamples();
        scene.setSurfaceParams(state.surface);
        const lut = surfaceColorLUT(state);
        if (lut) scene.setSurfaceColorLUT(lut);
        // Gate the first frame on the tracer's program compile: the
        // fold-frontier variant links in ~25s on desktop Mesa (worse on
        // mobile drivers), and drawing before it is ready would spend that
        // stall INSIDE a frame with the main thread blocked. compileAsync
        // uses KHR_parallel_shader_compile where available; meanwhile
        // animate() keeps showing the live explorer — the same startup-gap
        // choreography as the flame/solid workers' first frame. Both the
        // completion and the render-complete signal (which holding shows /
        // timeline render keyframes depart on) wait for it.
        const token = ++surfaceCompileToken;
        if (computeTarget) {
          beginSurfaceComputeGate(token, computeTarget, sessionMaterials);
          return {
            post: () => {},
            terminate: () => {
              // Session boundary (exit or re-enter): the renderer, its
              // in-flight frames, and the presentation flags die with the
              // handle — RenderSession calls this before any new start().
              teardownSurfaceCompute();
            },
          };
        }
        scene
          .compileSurfaceMaterial()
          .then(() => {
            if (token !== surfaceCompileToken) return;
            if (!surfaceActive()) return;
            // compileAsync resolves on compile COMPLETION, not success —
            // prove the program draws before declaring the session live
            // (a crashed driver compiler reports only at first use).
            if (!scene.probeSurfaceProgram()) {
              throw new Error("surface tracer program failed to link");
            }
            // Now that the tracer is about to take over the canvas, retire
            // its guide presentation. The panel selection remains authored
            // UI state; selectedBox() independently gates hit-testing outside
            // flat Points. Deferred to HERE because rebuilding guides
            // re-links their programs, and on drivers that serialize compiles
            // (Mesa) the gated explorer's next frame would join the queue
            // BEHIND the multi-second fold compile.
            refreshGuides();
            refreshUi();
            surfaceSession.markFirstFrame();
            noteRenderProgress("surface", 1, 1);
            scene.invalidate();
            // First frame without waiting for a camera nudge: the invalidate
            // above is one-shot, and any other draw can consume it before the
            // tier clock reads it — 2ca508b's race on this arm. On the
            // fallback re-enter (compute create() failed, or no WebGPU at
            // all) the entry glide already spent itself during the first
            // entry, so no camera motion follows to mask the loss and the
            // session sits on the live explorer frame until a nudge. The
            // pending flag rides the tier read until the preview actually
            // traces — un-losable by construction, and a redundant preview is
            // free.
            surfaceWebglPreviewPending = true;
          })
          .catch((error: unknown) => {
            if (token !== surfaceCompileToken) return;
            if (!surfaceActive()) return;
            console.error(
              "Surface tracer failed to compile; returning to explorer.",
              error,
            );
            showRenderError("Surface could not start in this browser.");
            surfaceSession.exit();
          });
      } catch (error) {
        // Unreachable while the segmented control's gate tracks
        // analyzeSurfaceSystem, but a build failure must fall back to the
        // explorer rather than strand the mode (the flame/solid
        // worker-error contract). Deferred a tick: enter() only stores the
        // handle after start() returns, and exit() has to see it.
        console.error(
          "Surface render failed to build; returning to explorer.",
          error,
        );
        showRenderError();
        queueMicrotask(() => surfaceSession.exit());
      }
      // GLSL sessions have nothing compute-scoped, but a compute route
      // that THREW after enterSurfaceComputeSession lands here too — the
      // teardown (idempotent, a no-op for pure-GLSL sessions) clears the
      // scene's compute flag either way.
      return { post: () => {}, terminate: () => teardownSurfaceCompute() };
    },
    clearNotes: () => {
      // The adjacent Surface eligibility note is DOCUMENT-derived, not
      // session-scoped — refreshSurfaceEligibility owns it, so there is
      // nothing here to clear on exit.
    },
    resetProgress: () => {
      // Instant render, but the flag must never carry stale-true across
      // sessions, like the flame/solid resets.
      renderComplete[surfacePresentationMode] = false;
      renderCoverage[surfacePresentationMode] = 0; // ...and its fraction form, like the flame/solid resets.
    },
    activate: () => {
      // The compile gate keeps the explorer image up until the tracer is
      // ready, but Surface already owns canvas input. Hide guide presentation
      // immediately without rebuilding it: updateGuides disposes/re-links
      // materials, whose compilation would queue behind the fold program on
      // serializing drivers. The gate's resolution performs that retirement;
      // the panel selection itself survives throughout.
      surfaceRenderTier.reset();
      surfaceWebglPreviewPending = false;
      surfaceSettled = false;
      surfaceComputeSettledRayCensus = null;
      surfaceLightingVisibility = null;
      surfaceSettlePending = false;
      state = setRenderMode(state, surfacePresentationMode);
      scene.setSurfaceDisplayActive(true);
      scene.setGuidesVisible(false);
      trackAutoBackground(); // see the flame session's activate
      refreshUi();
      // The render-complete signal — the budget-met event a holding
      // collection show or timeline render keyframe departs on — fires
      // when the compile gate in start() resolves and marks the first
      // frame, not here: the DE upload is instant, but the tracer program
      // may still be linking.
      if (surfaceSession.hasFirstFrame && surfacePresentationMode === "surface")
        noteRenderProgress("surface", 1, 1);
    },
    deactivate: () => {
      scene.setSurfaceDisplayActive(false);
      // The 4D flag dies with the session (tickRender's surface branch is
      // unreachable once the mode resets, but stale-true costs nothing to
      // preclude). So do in-flight settle/preview strip jobs — nothing steps
      // them outside this mode, and a stale planner must not greet the next
      // session.
      scene.abandonSurfaceSettle();
      scene.abandonSurfacePreview();
      // Progress is pose state, not document state — a dead session's
      // percent must not greet the next one. Neither must its backend
      // detail token.
      ui.setSurfaceProgress(null);
      if (surfacePresentationMode === "glass") ui.setGlassProgress("");
      surfaceWebglDetailToken = null;
      // A grid still building for this session is nobody's business once the
      // session ends — drop it so its late arrival can't touch the next
      // mode's frame. The next 3D session's request supersedes by id anyway;
      // this just keeps settle() honest for the offline exporter.
      surfaceGrid.cancel();
      // ...and one that already LANDED but parked behind a capture dies
      // with the session too: tickRender applies whatever is parked in ANY
      // later surface session — AFTER that session's own grid clear — so a
      // stale park would hand e.g. a balloon session the fold grid the
      // balloon's own gridless rule exists to keep away from the shell.
      pendingSurfaceGrid = null;
      surfaceSessionIs4D = false;
      surface4SlabAvailable = true;
      ui.setFourDSlabAvailable(true);
      // A dead session's shape must not greet the next one — the same
      // "session-scoped progress/detail, not document state" reset every
      // other routing flag on this line gets.
      ui.setSurfaceSessionKind(null);
      surfaceBlankNotice = null;
      // Reset only the mode this session owns — see the flame session's
      // deactivate for why this is not a blind write.
      if (surfaceActive()) {
        state = setRenderMode(state, "points");
        surfacePresentationMode = "surface";
        trackAutoBackground(); // see the flame session's deactivate
        // Repaint the explorer over the last traced frame: the tracer shares
        // the one canvas and the same render-on-demand gate.
        scene.invalidate();
      }
      dropStalePendingThumbnails(); // see the flame session's deactivate
      refreshGuides();
      refreshUi();
      // A parked offline export's early-exit wake — see the flame
      // session's deactivate.
      notifyRenderSignal();
    },
    // The surface twin of the flame session's late-thumbnail
    // correction. This session's first frame is its TRACER coming up — the
    // compile gate resolving, or the compute renderer's create — so a
    // re-capture reads whatever has presented by then, which is exactly the
    // rule captureThumbnail("surface") already follows for a save made here:
    // the last traced frame if there is one, the honest explorer render if
    // there is not.
    onFirstFrame: () => {
      applyPendingThumbnailPatches(surfacePresentationMode);
      if (!surfaceOpenedBy?.tip) return;
      ui.flashReason(surfaceOpenedBy.tip);
      surfaceOpenedBy.tip = null;
    },
  };
  // Every entry runs under an entering leg's departure system, when one is
  // set (withSurfaceEntrySystem).
  const surfaceSession = new RenderSession<never>({
    ...surfaceSessionDeps,
    start: () => withSurfaceEntrySystem(surfaceSessionDeps.start),
  });

  // The one path into a Surface session, and the "unavailable" class's
  // second recovery lever: when the block still reads "unavailable" and
  // the verdict is stale (surfaceComputeReprobeDue), the entry awaits ONE
  // fresh probe before the routing decision — a page that lost the boot
  // probe's race against Chrome's GPU-process init recovers on its first
  // Surface click instead of needing a reload. A failed re-probe re-stamps
  // the verdict time (throttling the next door), a success clears the
  // block through the boot ladder's noter. The verdict-gate exclusions are
  // the policy's own: "flag" is the user's explicit ?surfacegl, "failed"
  // is a dead device that never returns, and a verdict stamped moments ago
  // is fresh evidence (the create-failure and settle/device-loss re-enters
  // below ride this and enter directly, exactly as they did).
  //
  // A pending re-probe is SUPERSEDED, not queued: any newer
  // enterSurfaceSession call or any switchRenderMode bumps the token, and
  // the continuation also re-checks the render mode it was kicked from —
  // so a user who clicks Flame mid-probe never gets yanked into Surface
  // when the probe lands, and an exit back to Points (renderMode changed)
  // cancels the pending entry the same way. The probe itself is one fast
  // requestAdapter round-trip: imperceptible when the GPU process is up,
  // and fast-failing when the adapter genuinely does not exist.
  let surfaceReprobeToken = 0;
  /** The re-probe token a deferred Surface entry waits on, or null. While it
   * is still the live token, the entry is coming: the session door has
   * already consumed a timeline leg's mode hint, but the mode stays Points
   * until the probe lands, so tickRender's points-mode release must leave a
   * timeline hold on that entry standing, and an offline export parks on it
   * (the timeline export's renderParked). */
  let surfaceEntryProbe: number | null = null;

  /** Whether a Surface entry waits on such a probe right now. */
  function surfaceEntryPending(): boolean {
    return surfaceEntryProbe === surfaceReprobeToken;
  }

  /** Whether automatic motion leaves the view on screen alone: a renderer is
   * about to open with it, or a link brought it and nobody has moved it. */
  function viewWaits(): boolean {
    return openedLink.holdsView || loadHints.viewWaits || surfaceEntryPending();
  }

  /** The renderer on screen, or the one on its way there. */
  function rendererShown(): RenderMode {
    return (
      loadHints.mode ?? (surfaceEntryPending() ? "surface" : state.renderMode)
    );
  }

  function enterSurfaceSession(): void {
    const token = ++surfaceReprobeToken;
    if (
      surfaceComputeReprobeDue({
        block: surfaceComputeBlock,
        supported: SurfaceComputeRenderer.supported(),
        unavailableAt: surfaceComputeUnavailableAt,
        now: nowMs(),
      })
    ) {
      const kickMode = state.renderMode;
      const kickedBy = openedBy;
      surfaceEntryProbe = token;
      void SurfaceComputeRenderer.probeAdapterFresh().then((ok) => {
        try {
          if (surfaceEntryProbe === token) surfaceEntryProbe = null;
          if (token !== surfaceReprobeToken) return;
          if (state.renderMode !== kickMode) return;
          if (ok) noteSurfaceComputeRecovery();
          else surfaceComputeUnavailableAt = nowMs();
          openedBy = kickedBy;
          surfaceSession.enter();
        } finally {
          openedBy = null;
          // An offline export parked on this deferred entry re-checks its
          // park: the entry has happened, or it was superseded and nothing
          // else may signal.
          notifyRenderSignal();
        }
      });
      return;
    }
    surfaceSession.enter();
  }

  /** The session's WebGPU renderer failed: enter again without one. A scene
   * that opened by itself still does, so the start may refuse the wait. */
  function reenterWithoutSurfaceCompute(block: SurfaceComputeBlock): void {
    surfaceComputeBlock = block;
    if (block === "unavailable") surfaceComputeUnavailableAt = nowMs();
    openedBy = surfaceOpenedBy;
    enterSurfaceSession();
    openedBy = null;
  }

  // Glass shares the staged first-frame gate, with one owner of its GPU
  // queue. Preview work finishes so a continuous drag always gets pictures.
  // A stale full-detail render yields at the engine's next submission.
  const glassView = new GlassView();
  interface GlassFlight {
    ready: Promise<GlassCompute>;
    device?: GlassCompute;
    drawing?: Promise<void>;
    capture: boolean;
    input?: {
      state: AppState;
      view: string;
      key: string;
      picture: GlassPicture;
    };
    shown: string;
    settled: string;
    changedAt: number;
    rung: number;
    revision: number;
    previewCount: number;
    timing?: Omit<GlassResult, "pixels">;
  }
  let glassFlight: GlassFlight | undefined;

  function failGlass(error: unknown): void {
    console.error(error);
    ui.flashToast(
      error instanceof Error ? error.message : "Glass render failed.",
    );
    glassSession.exit();
  }

  const glassSession = new RenderSession<never>({
    start: () => {
      const flight: GlassFlight = {
        ready: GlassCompute.create(),
        capture: false,
        shown: "",
        settled: "",
        changedAt: 0,
        rung: 1,
        revision: 0,
        previewCount: 0,
      };
      glassFlight = flight;
      void flight.ready.then(
        (device) => {
          if (glassFlight !== flight) {
            device.destroy();
            return;
          }
          flight.device = device;
          scene.invalidate();
        },
        (error: unknown) => {
          if (glassFlight !== flight) return;
          failGlass(error);
          void probeGlassAdapter();
        },
      );
      return {
        post: () => {},
        terminate: () => {
          glassFlight = undefined;
          flight.device?.destroy();
          scene.exitFlameSession();
        },
      };
    },
    activate: () => {
      state = setRenderMode(state, "glass");
      if (surfaceFitOwed) {
        const formula = glassView.formulaFor(state);
        if (formula) {
          const fit = glassGrid(formula.ball, glassPose(), state.glass);
          const [x, y, z] = fit.center;
          const radius = fit.bound;
          surfaceFitOwed = false;
          cameraTween.fitToBounds(
            {
              minX: x - radius,
              maxX: x + radius,
              minY: y - radius,
              maxY: y + radius,
              minZ: z - radius,
              maxZ: z + radius,
              minR: 0,
              maxR: radius,
            },
            { fov: scene.camera.fov, aspect: scene.camera.aspect },
          );
        }
      }

      // Finish the preview from an ungoverned raster before Glass starts
      // applying its own moving resolution.
      governResolution(nowMs(), false);
      trackAutoBackground();
      refreshGuides();
      refreshUi();
      scene.invalidate();
    },
    deactivate: () => {
      if (state.renderMode !== "glass") return;
      state = setRenderMode(state, "points");
      trackAutoBackground();
      refreshGuides();
      refreshUi();
      scene.invalidate();
      timelinePlayer.resume();
      driftShow.resumeAfter(DRIFT_RENDER_LINGER_MS);
      notifyRenderSignal();
    },
    clearNotes: () => {
      ui.setGlassProgress("");
      ui.setGlassZoomLimited(false);
    },
    resetProgress: () => {
      renderComplete.glass = false;
      renderCoverage.glass = 0;
      ui.setGlassProgress("Preparing Glass…");
    },
    onFirstFrame: () => applyPendingThumbnailPatches("glass"),
  });

  function glassIsNonFlat(): boolean {
    return glassView.formulaFor(state)?.fourD ?? systemIsNonFlat(state);
  }

  function glassPose(): GlassPose | null {
    if (!glassIsNonFlat()) return null;
    const rotor = fourDView.matrix();
    const support = scene.fourDWSupport(rotor);
    return {
      rotor,
      slice:
        rotatedW(rotor, fourDView.sliceAnchor) +
        fourDView.effectiveSliceCenter(support, !sliceOutgrewCloud) * support,
    };
  }

  function glassCameraForView(centered: boolean) {
    const camera = glassCamera(
      orbit.position(),
      orbit.target,
      orbit.up(),
      orbit.fov,
    );
    if (!centered) {
      camera.shiftX =
        -Math.min(0.5, sceneRightInset / Math.max(1, window.innerWidth)) / 2;
    }
    return camera;
  }

  function glassPictureForView(
    pose: GlassPose | null,
    camera: GlassCamera,
    width: number,
    height: number,
    software: boolean,
    backgroundImage = scene.glassBackdropImage(),
  ): GlassPicture {
    const picture = glassView.picture(
      state,
      pose,
      camera,
      width,
      height,
      software,
    );
    if (picture.settings.surroundings === "scene") {
      picture.frame.backgroundImage = backgroundImage;
      const albedo = resolveFloorPaletteAlbedo(
        state,
        liveBackgroundSource,
        "surface",
      );
      if (albedo) picture.frame.room.floorAlbedo = albedo;
    }
    return picture;
  }

  function tickGlass(
    now: number,
    force: boolean,
    settleImmediately = false,
  ): void {
    const flight = glassFlight;
    if (!flight) return;
    if (glassDoorState !== state) {
      const reason = refreshGlassEligibility();
      if (reason) {
        ui.flashToast(reason);
        glassSession.exit();
        return;
      }
    }
    if (glassIsNonFlat()) {
      if (fourDTween.active) advanceFourDPose(0);
      scene.setRot4(fourDView.matrix());
    }
    // Glass traces its own camera, but the backdrop is drawn from the
    // scene's, so the two must stay the same view.
    scene.applyCamera(orbit);
    if (force || scene.needsRender || recorderActive) {
      if (glassSession.hasFirstFrame) scene.renderGlass();
      else scene.render();
    }

    const device = flight.device;
    if (!device || flight.capture) return;
    const { width, height } = scene.canvas;
    if (width === 0 || height === 0) return;
    const pose = glassPose();
    const camera = glassCameraForView(false);
    const backgroundImage = scene.glassBackdropImage();
    const view = JSON.stringify([
      pose,
      camera,
      width,
      height,
      backgroundImage?.revision,
    ]);
    if (flight.input?.state !== state || flight.input.view !== view) {
      const picture = glassPictureForView(
        pose,
        camera,
        width,
        height,
        device.gpu.software,
        backgroundImage,
      );
      const { backgroundImage: image, ...frameSettings } = picture.frame;
      ui.setGlassZoomLimited(
        !picture.formula &&
          picture.settings.look === "sealed" &&
          glassCoreZoom(picture.ball.extent, orbit.target, camera) >
            GLASS_FOCUS_LIMIT,
      );
      const key = JSON.stringify([
        glassShapeKey(picture),
        frameSettings,
        image?.revision,
      ]);
      if (flight.input?.key !== key) {
        flight.changedAt = now;
        flight.revision++;
        renderComplete.glass = false;
        renderCoverage.glass = 0;
        if (flight.settled === key) noteRenderProgress("glass", 1, 1);
      }
      flight.input = { state, view, picture, key };
    }
    if (flight.drawing) return;
    const { picture, key } = flight.input;
    if (flight.settled === key) return;
    const moving = !settleImmediately && flight.shown !== key;
    if (!settleImmediately && !moving && now - flight.changedAt < 160) return;

    const rung = moving ? flight.rung : 0;
    const size = glassRaster(
      width,
      height,
      device.gpu.maxPixels,
      device.gpu.software,
      rung,
    );
    const render = {
      ...picture,
      frame: { ...picture.frame, ...size },
      quality: glassQuality(
        picture.formula?.fourD ?? picture.system.fourD,
        device.gpu.software,
        rung,
        moving,
      ),
      preview: moving,
    };
    if (moving && picture.formula?.fourD) {
      // A 4D turn fills the entire field. Keep that work at the moving
      // rung while the stationary frame returns to the full 160³ grid.
      render.quality.size = Math.min(96, render.quality.size);
    }
    const cancelled = () =>
      glassFlight !== flight ||
      flight.capture ||
      (!moving && flight.input?.key !== key);
    const start = performance.now();
    const label = device.gpu.software
      ? "Glass · WebGPU (software)"
      : "Glass · WebGPU";
    if (moving) ui.setGlassProgress(`${label} · preview`);
    flight.drawing = device
      .render(render, {
        samples: moving ? 1 : GLASS_SAMPLES,
        cancelled,
        progress: (done, total) => {
          if (!moving && !cancelled())
            ui.setGlassProgress(
              `${label} · ${String(done)}/${String(total)} samples`,
              done / total,
            );
        },
      })
      .then(({ pixels, ...timing }) => {
        if (cancelled()) return;
        scene.setFlameImage(pixels, timing.width, timing.height);
        scene.renderGlass();
        flight.timing = { ...timing, totalMs: performance.now() - start };
        flight.shown = key;
        flight.settled = moving ? "" : key;
        glassSession.markFirstFrame();
        if (moving) {
          flight.previewCount++;
          if (flight.previewCount === 1) return;
          flight.rung = Math.min(
            4,
            Math.max(
              1,
              rung +
                (flight.timing.totalMs > 38
                  ? 1
                  : flight.timing.totalMs < 22
                    ? -1
                    : 0),
            ),
          );
        } else {
          noteRenderProgress("glass", 1, 1);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled()) failGlass(error);
      })
      .finally(() => {
        flight.drawing = undefined;
      });
  }

  function glassPngPlan(scale: number): PngExportPlan {
    const flight = glassFlight;
    const { width, height } = scene.exportSize(scale);
    // Freeze the scene, camera, slice and backdrop before the export modal
    // starts yielding. Band coordinates remain in the full centered frame.
    const picture = glassPictureForView(
      glassPose(),
      glassCameraForView(true),
      width,
      height,
      false,
    );
    return {
      detail: `${String(width)} × ${String(height)} · Glass`,
      predictedMs: null,
      cancellable: true,
      holdsSurfaceTracer: false,
      capture: async (run) => {
        if (
          !flight ||
          glassFlight !== flight ||
          flight.capture ||
          run.cancelled
        )
          return null;
        flight.capture = true;
        try {
          const device = await flight.ready;
          await flight.drawing;
          if (glassFlight !== flight || run.cancelled) return null;
          // savePng has just waited for the background drawn for this view.
          if (picture.settings.surroundings === "scene") {
            picture.frame.backgroundImage = scene.centeredGlassBackdropImage();
          }
          picture.quality = glassQuality(
            picture.formula?.fourD ?? picture.system.fourD,
            device.gpu.software,
          );
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Glass export canvas unavailable");
          await device.capture(
            picture,
            (band, y) => {
              ctx.putImageData(
                new ImageData(band.pixels, band.width, band.height),
                0,
                y,
              );
            },
            {
              cancelled: () => run.cancelled || glassFlight !== flight,
              progress: (done, total) => run.report(done / total),
            },
          );
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve),
          );
          return blob ? { width, height, blob } : null;
        } catch (error) {
          if (run.cancelled || glassFlight !== flight) return null;
          throw error;
        } finally {
          flight.capture = false;
        }
      },
    };
  }

  /** What opens the renderer being entered when nobody pressed its button: the
   * link that asks for it, or a ready-made scene, whose tip is said with the
   * first picture. */
  interface Opener {
    by: "link" | "readyMade";
    tip: string | null;
  }
  let openedBy: Opener | null = null;
  /** The same for the Surface session on screen. */
  let surfaceOpenedBy: Opener | null = null;

  /** Say why a renderer does not open. Whoever opened a link pressed nothing,
   * so they are also told what asked. */
  function refuseRenderer(reason: string): void {
    ui.flashReason(
      openedBy?.by === "link"
        ? `This link asks for ${RENDERER_NAMES[openedLink.asksFor]}. ${reason}`
        : reason,
    );
  }

  // The one path between the render modes: exit whichever converging render
  // is active, then enter the target's session. Driving both steps through
  // the sessions' own enter/exit keeps their choreography (worker teardown,
  // note/progress resets, the active flag + UI refresh) authoritative, so a
  // direct flame↔solid switch is exactly an exit followed by an enter — no
  // third path to keep correct. A no-op when the target is already active
  // (clicking the lit segment must not restart a converging render).
  function switchRenderMode(target: RenderMode): void {
    if (target === state.renderMode) return;
    if (target === "glass") {
      const reason = refreshGlassEligibility();
      if (reason) {
        refuseRenderer(reason);
        if (!glassAdapterAvailable && SurfaceComputeRenderer.supported())
          void probeGlassAdapter();
        return;
      }
    }
    // A real mode switch supersedes a pending session-door re-probe: its
    // continuation must not enter Surface behind a mode the user just
    // chose instead. The early return above deliberately does NOT bump —
    // a no-op click on the lit Surface segment during a pending MID-SESSION
    // re-enter (the kick mode is "surface") would orphan that re-enter and
    // strand a stale document in the live session; leaving the pending
    // probe alive lets it complete the re-enter it was kicked for. A
    // pending points-door kick is self-guarding: its continuation only
    // enters while the render mode still reads the kick mode, so a real
    // switch away cancels it either way (token here, mode check there).
    surfaceReprobeToken++;
    // A mode change ends the motion clip: its renderer session is the
    // clip's subject (every chokepoint finalizes the partial clip).
    stopMotionExportIfRunning();
    // Every door into a renderer funnels through here (the mode control,
    // load hints, shows), so the subject blocks' Flame/Solid refusals live
    // here once — the composite (the sphere-inversion family's, then the
    // sphairahedron one's; the same door, one subject over).
    const familyRefusal = subjectRenderModeRefusal(
      state.sphereInversion,
      state.sphairahedron,
      target,
    );
    if (familyRefusal !== null) {
      refuseRenderer(familyRefusal);
      return;
    }
    clearPendingTransformEdits();
    // The replay lives in the points view; leaving it mid-replay must not
    // strand a partial cloud (or the narration pill) behind the flame/solid
    // render.
    if (target !== "points") {
      cancelReplay();
      // The RANDOM drift show still ends here: its legs are rolled for the
      // live explorer, so a flame/solid render stops it cleanly (a STOP, not
      // a pause). A COLLECTION show instead survives as a slideshow — the
      // render mode is how the show displays, not a reach into it — but HELD:
      // the clock deadline is void while the entering render converges; the
      // render's own completed-progress signal re-arms the departure
      // (noteRenderProgress), so a leg can never yank a still that is
      // mid-convergence. This runs for a manual switch AND for the show's own
      // per-leg re-entry (the mode-hint consumption in applyCloudResult) —
      // both want exactly this hold.
      if (driftShow.active && driftSource === "collection") {
        driftShow.hold();
      } else {
        // Silent: an explicit render-mode switch, not an edit reaching in
        // from elsewhere — the user is looking right at the segmented control
        // they just clicked.
        driftPolicy.stop();
      }
      // Timeline playback survives this switch only while HELD: holding means
      // a render keyframe owns the display — the entry arriving here is the
      // show's own (the leg armed the mode hint and held the schedule at
      // launch), or a manual mid-hold look-around, which survives for the
      // same reason a collection show's does — the render mode is how the
      // keyframe displays, not a reach into the show, and whichever render
      // converges resumes the schedule (noteRenderProgress). During a points
      // phase (a plain keyframe's morph or dwell — not holding), a manual
      // switch away from the explorer still ends playback: there is no
      // deterministic duration for the absolute schedule to hold across an
      // uninvited render. A STOP like the random drift show's, and silent for
      // the same reason as above. A leg's own applyDecodedSnapshot never
      // reaches here: playback keeps renderMode at "points" between render
      // keyframes, so its switch is the no-op early return.
      if (!timelinePlayer.holding) timelinePolicy.stop();
      // So does the morph: the flame/solid start commands snapshot the
      // DOCUMENT's system, so snap the display to it — and animate() stops
      // polling the tween during a render, so an unsnapped morph would
      // otherwise resume, stale, on exit.
      snapMorph();
      // And a 4D pose glide, for the same freeze: the render's worker
      // snapshot reads fourDView.matrix() at enter (see fourDRenderSnapshot),
      // so an in-flight glide must LAND first — the exact mirror of
      // cameraTween.finish() on the flame path in applyCloudResult.
      fourDTween.finish();
    }
    if (state.renderMode === "flame") flameSession.exit();
    else if (state.renderMode === "solid") solidSession.exit();
    else if (surfaceActive()) surfaceSession.exit();
    else if (roundedGlassActive()) glassSession.exit();
    surfacePresentationMode =
      target === "glass" && glassUsesExactSpheres(state.sphereInversion)
        ? "glass"
        : "surface";
    // Session exit deactivates to Points and refreshes the UI, which can
    // restore a dormant Four layout. Reassert the TARGET layout after that
    // exit and before any new session starts: Flame snapshots its projection
    // inside start(), before activate() changes renderMode, and every
    // non-Points renderer needs the normal full-view projection there.
    scene.setPointsViewLayout(
      target === "points" ? pointsViewLayout : "single",
    );
    if (target === "flame") {
      flameGpuFallbackHeldReason = null;
      flameSession.enter();
    } else if (target === "solid") solidSession.enter();
    else if (target === "surface" || surfacePresentationMode === "glass")
      enterSurfaceSession();
    else if (target === "glass") glassSession.enter();
  }

  /**
   * Enter `target` on behalf of a LOAD rather than the mode control: the
   * flame render freezes the camera into its projection snapshot at enter, so
   * complete any just-started fit glide instantly and push it to the scene
   * camera first; the solid and surface renders keep their camera live and
   * can keep gliding. Its callers are loads that already know which renderer
   * they want — a render-mode hint landing with its cloud (applyCloudResult),
   * and at boot the isolation-reload handoff restoring the pre-reload mode or
   * a link asking for one — which is why the camera discipline lives here
   * once instead of at each site.
   */
  function enterLoadedRenderMode(
    target: RenderMode,
    authoredCamera = false,
    readyMade: { tip: string | null } | null = null,
  ): void {
    if (target === "flame") {
      cameraTween.finish();
      scene.applyCamera(orbit);
    }
    if ((target === "surface" || target === "glass") && authoredCamera) {
      // The load's own camera is the framing: this entry keeps it, and so
      // does every later one until another whole-system load re-frames the
      // cloud. Only a Surface hint settles the debt — a load that lands in
      // Points leaves it alone, so a manual entry afterwards still gets
      // the fit over a camera nothing authored for the object.
      surfaceFitOwed = false;
    }
    if (readyMade) openedBy = { by: "readyMade", tip: readyMade.tip };
    else if (target === openedLink.asksFor && !loadHints.isStep)
      openedBy = { by: "link", tip: null };
    switchRenderMode(target);
    openedBy = null;
    if (target === "glass" && state.renderMode !== "glass") {
      timelinePlayer.resume();
      driftShow.resumeAfter(DRIFT_RENDER_LINGER_MS);
      notifyRenderSignal();
    }
  }

  /** A subject block — a sphere inversion, the Menger carve, a
   * sphairahedron — replaces the transform system as the Points subject:
   * under one, the transform boxes draw nothing meaningful and hit-test
   * nothing. The ONE presence definition shared by the guides' visibility
   * gate, the box hit-test, and the panel pipeline's refresh trigger (a
   * discrete edit whose apply flips this must refresh the guides — the
   * panel path runs no other call site that would). */
  function subjectBlockPresent(s: AppState): boolean {
    return !!(s.sphereInversion || s.mengerTwist || s.sphairahedron);
  }

  // Panel selection and canvas manipulation are separate: the shared editor
  // keeps its target through every renderer, while only flat Points exposes a
  // numbered guide box to highlight, hit-test, or drag. Final/camera selections
  // still map to no box, as before.
  function selectedBox(): number | null {
    // A subject block replaces the transform system in Points, so no
    // transform box is drawn to hit-test.
    if (subjectBlockPresent(state)) return null;
    return canvasTransformTarget(
      state.renderMode,
      viewIs4D,
      state.selectedTransform,
    );
  }

  // The guides' DISPLAYED visibility: the document's showGuides, or forced on
  // while the replay showcase is armed — display-only, so the
  // document's showGuides (and its checkbox) stays the user's own. The ONE
  // formula refreshGuides pushes to every guide visual.
  function guidesShown(): boolean {
    return state.showGuides || replayShowcase !== null;
  }

  function refreshGuides(): void {
    // The guides draw the transform system, which a subject block replaces
    // as the Points subject (each family's cloud is its own sampler's
    // output; the transforms render nothing under them).
    const available =
      canvasTransformGuidesEnabled(state.renderMode, viewIs4D) &&
      !subjectBlockPresent(state);
    // An empty list removes stale box geometry outside flat Points. Selection
    // remains in AppState and the editor; only its canvas presentation rests.
    scene.updateGuides(
      available ? state.transforms : [],
      selectedBox(),
      guidesShown(),
    );
    // The grid, axes, the 4D scaffold and the subject guides follow the
    // user's Show-guides control in the POINTS view — both the flat and the
    // 4D projection. A repair, not a new behavior: the mode-gating work
    // folded their visibility into the transform BOXES' flat-only gate,
    // which silently hid the tumbling scaffold — and the grid — in the very
    // 4D view the scaffold was built for (the original 4D mode followed the
    // checkbox directly). The other render modes keep them off; their
    // canvases are their own presentation.
    scene.setGuidesVisible(
      state.renderMode === "points" ? guidesShown() : false,
    );
    refreshSubjectGuides();
  }

  // The subject guides' block cache: the JSON the last derivation read —
  // the guard that keeps a document edit from rebuilding unchanged geometry
  // (refreshUi runs on every edit of ANY kind; the boxes rebuild
  // unconditionally, but the subject spec costs a resolver run).
  let subjectGuidesBlockJson: string | null = null;
  // What the scaffold slot currently carries — the guard that keeps a
  // per-arrival refresh from rebuilding unchanged geometry (the 4D Points
  // view's arrivals can be per-drag-tick), and what the leave path reads to
  // restore the loaded preset's own wireframe instead of leaving a hole.
  let scaffoldContent: "subject" | "preset" | "empty" = "empty";
  // The loaded preset's own tumbling wireframe (PRESET_SCAFFOLDS), kept
  // here so the subject scaffold can yield the slot back to it.
  let presetScaffoldEdges: [Vec4, Vec4][] | null = null;

  /**
   * Push the subject guides, both arms: the 3D spec (`updateSubjectGuides`
   * — flat Points) and the 4D scaffold (`specToScaffold` →
   * `setFourDScaffold`, whose per-tick re-pose rides the rotor). A view of
   * the DOCUMENT's block, like the transform boxes are a view of the
   * document's transforms — it updates on block edits (the compare-gated
   * callers), mode and dimension changes (`refreshGuides`), and every
   * Points arrival (a slider drag deforms the construction live, the
   * boxes' own per-tick rule). `spec` may be pre-derived by the caller
   * (the arrival shares its derivation with the fit branch); it is derived
   * here when not handed one.
   */
  function refreshSubjectGuides(
    spec: SubjectGuideSpec | null = state.sphairahedron
      ? deriveSphairaGuides(state.sphairahedron)
      : null,
  ): void {
    scene.updateSubjectGuides(
      state.renderMode === "points" && !viewIs4D ? spec : null,
      guidesShown(),
    );
    if (state.renderMode !== "points") return;
    if (!viewIs4D) {
      // The scaffold is a non-flat object; falling back to flat empties the
      // slot (the arrival path's clear shares this branch).
      if (scaffoldContent !== "empty") {
        scene.setFourDScaffold(null);
        scaffoldContent = "empty";
      }
      return;
    }
    if (spec && spec.dim === 4) {
      // The subject's edges rebuild on every push — a J or modulus drag
      // deforms the construction live, and this is the per-tick path (the
      // boxes' own rule). The scaffold's per-tick rotor re-pose then takes
      // over until the next push.
      const scaffold = specToScaffold(spec);
      scene.setFourDScaffold(scaffold.edges, scaffold.colors);
      scaffoldContent = "subject";
    } else if (scaffoldContent !== "empty") {
      // The subject let go of the slot (block disabled, refused, or
      // dimension-changed): the loaded preset's own wireframe shows again,
      // or the slot empties when no preset carried one.
      scene.setFourDScaffold(presetScaffoldEdges ?? [], undefined);
      scaffoldContent = presetScaffoldEdges ? "preset" : "empty";
    }
  }

  /** The block-JSON guard behind the edit-path callers: true when the
   * sphaira block's content changed since the last derivation. */
  function subjectGuidesStale(): boolean {
    const json = JSON.stringify(state.sphairahedron ?? null);
    if (json === subjectGuidesBlockJson) return false;
    subjectGuidesBlockJson = json;
    return true;
  }

  /** The ball the classic light's marker sits outside: the framing box of
   * the cloud on screen, or the subject construction's own ball where that
   * cloud is empty (the sphaira families' infinite constructions). */
  function lightMarkerBall(): { center: Vec3; radius: number } {
    // A forward Surface session's cloud is escape debris inside the object,
    // so its own ball is the subject's bound.
    if (surfaceActive() && forwardObjectRadius !== null) {
      return { center: [0, 0, 0], radius: forwardObjectRadius };
    }
    const b = attractorFramingBounds();
    const radius = b
      ? 0.5 * Math.hypot(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ)
      : 0;
    if (b && radius > 1e-6) return { center: boundsCenter(b), radius };
    const spec = state.sphairahedron
      ? deriveSphairaGuides(state.sphairahedron)
      : null;
    if (!spec) return { center: [0, 0, 0], radius: 1 };
    const { center, radius: frameRadius } = spec.frame;
    return { center: [center[0], center[1], center[2]], radius: frameRadius };
  }

  /** Make this place sharp, or the centre of the shape. */
  function editSurfaceFocus(focus: Vec3 | undefined): void {
    stopShows({ notify: true });
    editSession.beginEdit("tweak");
    state = setSurfaceFocus(state, focus);
    // Like the sun's sliders: quick pictures first.
    if (surfaceActive()) scene.setSurfaceParams(state.surface);
    ui.updateLabels(state);
  }

  /** Ends the wait for a click that picks what is sharp, or null. */
  let stopFocusPick: (() => void) | null = null;

  function startFocusPick(): void {
    endFocusPick();
    stopFocusPick = waitForPick(scene.canvas, {
      onPick: (across, up) => void pickSurfaceFocus(across, up),
      onCancel: endFocusPick,
    });
    ui.setSurfaceFocusPicking("waiting");
    // On a phone the panel lies over the picture.
    if (state.panelOpen && window.innerWidth <= MOBILE_BREAKPOINT) {
      state = setPanelOpen(state, false);
      refreshUi();
      ui.flashToast(FOCUS_HINTS.waiting);
    }
  }

  function endFocusPick(): void {
    stopFocusPick?.();
    stopFocusPick = null;
    ui.setSurfaceFocusPicking("off");
  }

  /** Make sharp what the picture shows at this place, from 0 to 1 across and
   * up. A click on the backdrop leaves the wait on. */
  async function pickSurfaceFocus(across: number, up: number): Promise<void> {
    if (
      surfaceFocusLookup ||
      surfaceCaptureFlight ||
      !surfaceActive() ||
      !surfaceSession.hasFirstFrame
    )
      return;
    const session = surfaceCompileToken;
    let place: Vec3 | null;
    surfaceFocusLookup = true;
    try {
      if (surfaceComputeRenderer) {
        const spec = scene.surfaceComputeFrameSpec("full");
        place = await surfaceComputeRenderer.placeAt(spec, [
          Math.min(Math.floor(across * spec.width), spec.width - 1),
          Math.min(Math.floor(up * spec.height), spec.height - 1),
        ]);
      } else {
        place = await scene.surfacePlaceAt([2 * across - 1, 2 * up - 1]);
      }
    } finally {
      surfaceFocusLookup = false;
    }
    if (session !== surfaceCompileToken || !surfaceActive()) return;
    if (place !== null) {
      endFocusPick();
      editSurfaceFocus(place);
      editSession.flush();
      return;
    }
    ui.setSurfaceFocusPicking("missed");
    if (!state.panelOpen) ui.flashToast(FOCUS_HINTS.missed);
    // The lookup stopped whatever the pane was still drawing.
    if (!surfaceSettled) scene.invalidate();
  }

  function refreshSurfaceLightGuides(): void {
    const mode = state.renderMode;
    // Solid ignores placed lights: it always shades with its own angles.
    const angles = mode === "solid" ? state.solid : state.surface;
    scene.setSurfaceLightGuides(
      mode === "solid" ? undefined : state.surface.lighting,
      mode === "points"
        ? ui.surfaceLightingEditorOpen()
        : lightMarkers && (mode === "surface" || mode === "solid"),
      {
        azimuth: angles.lightAzimuth,
        elevation: angles.lightElevation,
        ...lightMarkerBall(),
      },
    );
  }

  /** Keep the guides out of any clip read from the canvas. */
  function syncLightGuideCapture(): void {
    scene.setLightGuidesSuppressed(
      recorderActive ||
        offlineExportPending ||
        motionExportPending ||
        motionExportStop !== null,
    );
  }

  function refreshUi(): void {
    if (state.renderMode !== timelineNextLegMode) {
      timelineNextLegMode = state.renderMode;
      scheduleTimelineNextLegVerdict();
    }
    ui.setPointsViewLayout(pointsViewLayout);
    ui.setPointsAxisProjection(pointsAxisProjection);
    ui.setRealLightRefusal(realLightRefusal());
    syncClipNotes();
    ui.updateLabels(state);
    refreshSurfaceLightGuides();
    scene.setPointsAxisProjection(pointsAxisProjection);
    scene.setPointsViewLayout(
      state.renderMode === "points" ? pointsViewLayout : "single",
    );
    syncContinuousZoomUi();
    ui.setPortableLinkSharingAvailable(
      !sceneHasCustomMeshes(currentDocument()),
    );
    ui.setSolidBalloonAvailable(scene.solidBalloonAvailable());
    ui.renderTransformList(
      state.transforms,
      state.selectedTransform,
      state.finalTransform ?? null,
    );
    const sel = state.selectedTransform;
    const editing =
      sel === null
        ? null
        : sel === "final"
          ? (state.finalTransform ?? null)
          : state.transforms[sel];
    // The map count rides along because the editor's derived palette slot is
    // a property of the map's position among ALL the base maps, not of the
    // map itself.
    ui.renderTransformEditor(editing, sel, state.transforms.length);
    // The Xaos leak rows + matrix are DOCUMENT-driven (chi rows), like the
    // transform list above — rebuilt here, on the discrete-edit chokepoint,
    // never from updateLabels() alone (see renderXaosSection's own doc).
    ui.renderXaosSection(state.transforms);
    refreshSurfaceEligibility();
    syncSphereInversionModes();
    syncSphereInversionSurfaceSession();
    syncSphairahedronModes();
    syncSphairahedronSurfaceSession();
    syncSubjectModeButtons();
    // A block edit that reached the document through anything but the panel
    // pipeline (an undo/redo step, a loaded link) still reshapes the subject
    // guides — the pipeline's own hook covers only onScalarControl.
    if (subjectGuidesStale()) refreshSubjectGuides();
    if (!evolutionReconciliationPaused) reconcileEvolutionDocument();
  }

  // Decision 8 (docs/sphere-inversion-gpu.md): the construction is fixed at
  // session create, so a live Surface session whose block changed — added,
  // edited, removed, by undo, a timeline leg or an import alike — RESTARTS,
  // and the door re-derives the route from the new document (a refused
  // block exits with its reason). Compared on the authored JSON, the form
  // the document persists; the session records it at start, so the restart
  // itself cannot re-trigger.
  function syncSphereInversionSurfaceSession(): void {
    if (
      state.renderMode === "glass" &&
      (surfacePresentationMode === "glass") !==
        glassUsesExactSpheres(state.sphereInversion)
    ) {
      queueMicrotask(() => {
        if (
          state.renderMode !== "glass" ||
          (surfacePresentationMode === "glass") ===
            glassUsesExactSpheres(state.sphereInversion)
        )
          return;
        switchRenderMode("points");
        switchRenderMode("glass");
      });
      return;
    }
    if (!surfaceActive()) return;
    if (
      JSON.stringify(state.sphereInversion ?? null) ===
      surfaceSessionSphereInversionBlock
    ) {
      return;
    }
    controlEffects.restartSurfaceRender();
  }

  // The sphairahedron restart, one subject over — the same construction-
  // fixed-at-create rule (the kernel tables pack from the DE once), keyed
  // on the authored JSON the session entered with.
  function syncSphairahedronSurfaceSession(): void {
    if (!surfaceActive()) return;
    if (
      JSON.stringify(state.sphairahedron ?? null) ===
      surfaceSessionSphairahedronBlock
    ) {
      return;
    }
    controlEffects.restartSurfaceRender();
  }

  // A sphere-inversion block has no Flame or Sampled Solid representation
  // (surface-eligibility.ts's sphereInversionRenderModeRefusal): disable both
  // with the reason on their tooltips, and when a block ARRIVES under a live
  // Flame/Solid session (undo, a loaded link) leave for Points once this
  // refresh returns, with the reason as a toast. The generated flame backdrop
  // draws the preserved transforms, so it rests on its gradient placeholder
  // while a block is present.
  function syncSphereInversionModes(): void {
    // The scene's PRESENCE only — the mode buttons' refusal state is the
    // composite's (syncSubjectModeButtons), never a per-family write.
    ui.setSphereInversionScenePresent(state.sphereInversion !== undefined);
    const refusal = sphereInversionRenderModeRefusal(
      state.sphereInversion,
      state.renderMode,
    );
    if (refusal !== null) {
      queueMicrotask(() => {
        const mode = state.renderMode;
        if (sphereInversionRenderModeRefusal(state.sphereInversion, mode)) {
          switchRenderMode("points");
          ui.flashToast(refusal);
        }
      });
    }
    const present = state.sphereInversion !== undefined;
    if (present !== backdropSphereInversionPresent) {
      backdropSphereInversionPresent = present;
      if (state.background.mode === "flame") applyBackgroundNow();
    }
  }

  // The sphairahedron mode refusal, one subject over — the sphere-inversion
  // sync's shape: the scene's presence rides refresh (the balloon dormancy
  // note's input; the mode buttons are the composite's), and when a block
  // ARRIVES under a live Flame/Solid session (undo, a loaded link) leave
  // for Points once this refresh returns, with the reason as a toast. The
  // generated flame backdrop draws the preserved transforms, so it rests on
  // its gradient placeholder while a block is present.
  function syncSphairahedronModes(): void {
    ui.setSphairahedronScenePresent(state.sphairahedron !== undefined);
    const refusal = sphairahedronRenderModeRefusal(
      state.sphairahedron,
      state.renderMode,
    );
    if (refusal !== null) {
      queueMicrotask(() => {
        const mode = state.renderMode;
        if (sphairahedronRenderModeRefusal(state.sphairahedron, mode)) {
          switchRenderMode("points");
          ui.flashToast(refusal);
        }
      });
    }
  }

  // The shared Flame/Solid buttons' refusal state: the subject families'
  // COMPOSITE (the door's own chain, so the affordance cannot disagree
  // with the door), written by ONE setter. Before this, the two families'
  // setters each wrote the buttons and the last sync won — the sphaira
  // family's null note re-enabled the buttons an SI refusal had just
  // disabled (the si gate's toast phase caught it; the sphaira gate
  // doesn't run that phase, which is how the regression shipped).
  function syncSubjectModeButtons(): void {
    ui.setSubjectModeRefusal(
      subjectRenderModeRefusal(
        state.sphereInversion,
        state.sphairahedron,
        "flame",
      ),
    );
  }

  /**
   * Keep the Surface mode button's gate tracking the DOCUMENT. The
   * classification itself — five analyzers, the tracers' uniform caps, and
   * every user-facing sentence — is `surface-eligibility.ts`'s pure
   * `deriveSurfaceEligibility`, tested over the shipped presets; this
   * wrapper contributes exactly the two live inputs the document cannot
   * answer (the current state and this machine's compute availability) and
   * the ui call. Rides refreshUi — the chokepoint every whole-system edit,
   * snapshot load, and undo/redo funnels through — PLUS direct calls from
   * the drag paths that deliberately skip refreshUi (transform/final
   * geometry sliders, guide-box drags, and the symmetry effects in
   * control-spec.ts), so the button enables/disables live as variations, 4D
   * blocks, scales, weights, or symmetry orders change — mid-drag included,
   * where a stale-enabled button routed a plainly ineligible system into a
   * render-failure toast.
   */
  function currentSurfaceEligibility(): SurfaceEligibilityResult {
    return surfaceEligibilityWith(
      state.transforms,
      state.finalTransform ?? null,
    );
  }

  /** {@link currentSurfaceEligibility} with the two inputs a variation
   * candidate changes swapped in — the picker's Surface probe asks this so
   * its badge and the button share one derivation call. */
  function surfaceEligibilityWith(
    transforms: Transform[],
    finalTransform: Transform | null,
  ): SurfaceEligibilityResult {
    return deriveSurfaceEligibility(
      transforms,
      finalTransform,
      state.symmetry,
      { computeAvailable: surfaceComputeAvailable() },
      state.schedule ?? null,
      state.shapeTrap ?? null,
      state.tiling ?? null,
      state.condensationDepthBand,
      state.sphereInversion ?? null,
      state.chainTwist ?? null,
      state.mengerTwist ?? null,
      state.sphairahedron ?? null,
    );
  }

  function refreshSurfaceEligibility(): SurfaceEligibilityResult {
    refreshGlassEligibility();
    const eligibility = currentSurfaceEligibility();
    // The route kind rides along for the transform editor's Finish group:
    // a forward-orbit route shades the whole object with the head
    // transform's finish, and the panel says so on the rows it would skip.
    ui.setSurfaceEligibility(
      eligibility.status,
      eligibility.note,
      eligibility.kind,
      eligibility.recovery ?? null,
    );
    refreshFinalSwirlRadius();
    syncTimelineLegVerdictsCompute();
    return eligibility;
  }

  /** The radius belongs to the authored final, independently of Surface's
   * active session. Recompute at the geometry/eligibility seam so Scale,
   * Position, symmetry, schedule and undo all update the same readout. */
  function refreshFinalSwirlRadius(): void {
    const final = state.finalTransform;
    if (
      state.selectedTransform !== "final" ||
      !final?.variations?.some((variation) => variation.type === "swirl")
    ) {
      ui.setFinalSwirlRadius(null);
      return;
    }
    ui.setFinalSwirlRadius(
      analyzeFinalSwirlRadiusControl(
        state.transforms,
        final,
        state.symmetry,
        state.schedule,
      ),
    );
  }

  type TransformEditTarget =
    number | "final" | "schedule" | "xaos" | "depthLift";

  // Range/canvas input is live document authoring, but an accumulating
  // renderer only restarts once at the gesture boundary. Retain the first
  // whole-system snapshot per target so edit->revert and 3D->4D->3D bursts
  // truthfully collapse to no active-session work.
  const pendingTransformEdits = new Map<
    TransformEditTarget,
    TransformEditSnapshot
  >();

  function transformEditSnapshot(): TransformEditSnapshot {
    return {
      transforms: state.transforms,
      finalTransform: state.finalTransform ?? null,
      symmetry: state.symmetry,
      schedule: state.schedule ?? null,
      depthLift: state.depthLift ?? null,
    };
  }

  function pointSupportMatches(document: TransformEditSnapshot): boolean {
    return (
      landedPointSupport !== null &&
      !classifyTransformEdit(landedPointSupport, document).geometry
    );
  }

  function transformEditPlan(
    previous: TransformEditSnapshot,
    document: TransformEditSnapshot,
    eligibility = currentSurfaceEligibility(),
  ): TransformEditPlan {
    return planTransformEdit(classifyTransformEdit(previous, document), {
      document,
      displayedNonFlat: viewIs4D,
      activeRenderNonFlat:
        state.renderMode === "flame"
          ? activeFlameNonFlat
          : state.renderMode === "solid"
            ? activeSolidNonFlat
            : false,
      pointSupportCurrent: pointSupportMatches(document),
      renderMode: state.renderMode,
      autoUpdate: state.autoUpdate,
      balloonEcho: state.balloonEcho,
      colorMode: state.colorMode,
      fourDColor: state.fourDColor,
      flamePaletteId: state.flame.paletteId,
      solidPaletteId: state.solid.paletteId,
      surface: {
        eligibility,
        colorSource: state.surface.colorSource,
        shapeTrapActive: state.shapeTrap !== undefined,
      },
      sphereInversionSubject: state.sphereInversion !== undefined,
    });
  }

  function applyPointsTransformEffect(effect: PointsTransformEditEffect): void {
    if (effect === "regenerate") {
      markLandedPointCloudStale();
      regenScheduler.schedule();
    } else if (effect === "recolor-flat") recolor();
    else if (effect === "recolor-4d") applyFourDColor();
  }

  function applyActiveTransformEffect(
    plan: TransformEditPlan,
    reuseGeometrySeed = false,
  ): void {
    switch (plan.active) {
      case "restart-flame":
        if (state.renderMode !== "flame") return;
        if (
          (plan.reuseActiveSeed || reuseGeometrySeed) &&
          activeFlameSeed !== null
        ) {
          flameSeedOverride = activeFlameSeed;
        }
        flameGpuFallbackHeldReason = null;
        flameSession.enter();
        return;
      case "restart-solid":
        if (state.renderMode !== "solid") return;
        if (
          (plan.reuseActiveSeed || reuseGeometrySeed) &&
          activeSolidSeed !== null
        ) {
          solidSeedOverride = activeSolidSeed;
        }
        solidSession.enter();
        return;
      case "reenter-surface":
        if (!surfaceActive()) return;
        preserveSurfaceCameraOnNextEntry = plan.preserveSurfaceView;
        enterSurfaceSession();
        return;
      case "none":
      case "next-entry":
        return;
    }
  }

  function clearPendingTransformEdits(): void {
    pendingTransformEdits.clear();
  }

  function pinCurrentCustomMeshes(): void {
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
  }

  function applyTransformInput(
    target: TransformEditTarget,
    applyChange: () => void,
    synchronize: () => void = () =>
      ui.renderTransformList(
        state.transforms,
        state.selectedTransform,
        state.finalTransform ?? null,
      ),
  ): void {
    const previous = transformEditSnapshot();
    if (!pendingTransformEdits.has(target)) {
      pendingTransformEdits.set(target, previous);
    }
    stopShows({ notify: true });
    editSession.beginEdit();
    applyChange();
    pinCurrentCustomMeshes();
    synchronize();
    const document = transformEditSnapshot();
    const eligibility = refreshSurfaceEligibility();
    applyPointsTransformEffect(
      transformEditPlan(previous, document, eligibility).points,
    );
  }

  function commitTransformEdit(target: TransformEditTarget): void {
    const previous = pendingTransformEdits.get(target);
    if (!previous) return;
    // Delete before enter(): session activation refreshes the UI reentrantly.
    pendingTransformEdits.delete(target);
    const document = transformEditSnapshot();
    applyActiveTransformEffect(
      transformEditPlan(previous, document),
      target === "schedule" || target === "xaos" || target === "depthLift",
    );
  }

  function applyDiscreteTransformEdit(
    applyReducer: () => void,
    reuseGeometrySeed = false,
  ): void {
    clearPendingTransformEdits();
    stopShows({ notify: true });
    loadHints.clearAll();
    snapMorph();
    const previous = transformEditSnapshot();
    editSession.beginEdit("tweak");
    applyReducer();
    pinCurrentCustomMeshes();
    const document = transformEditSnapshot();
    const plan = transformEditPlan(previous, document);
    applyPointsTransformEffect(plan.points);
    refreshGuides();
    refreshUi();
    applyActiveTransformEffect(plan, reuseGeometrySeed);
  }

  /** A just-replaced document may have fewer maps (or no final lens) than
   * the selection points at: clear a selection that no longer exists. */
  function dropStaleSelection(): void {
    if (
      typeof state.selectedTransform === "number" &&
      state.selectedTransform >= state.transforms.length
    ) {
      state = selectTransform(state, null);
    }
    if (state.selectedTransform === "final" && !state.finalTransform) {
      state = selectTransform(state, null);
    }
  }

  /** Move the backdrop to the just-replaced document's over a morph's
   * duration: shared by a replace-load morph and a continuous-motion leg. */
  function startBackgroundMorph(morphMs: number | undefined): void {
    const target = resolveSceneBackground(state);
    if (
      backgroundMorphHeld ||
      liveBackgroundSource === "flame" ||
      state.background.mode === "flame"
    ) {
      backgroundTween.cancel();
      backgroundMorphHeld = true;
      flameBackdropGenerator.suspend();
    } else if (
      prefersReducedMotion() ||
      (morphMs !== undefined && morphMs <= 0) ||
      backgroundGradientsEqual(liveBackground, target)
    ) {
      applyBackgroundNow();
    } else {
      backgroundTween.start(
        liveBackground,
        target,
        morphMs ?? MORPH_TWEEN_MS,
        nowMs(),
      );
    }
  }

  /**
   * Hand the document's whole look to the scene, whose materials keep the last
   * value pushed until its own control moves: the start-up, a loaded scene and
   * a replaced system all owe it. Uniform writes only, inert for a renderer
   * that is not on screen. Two parts are left to the caller: the backdrop,
   * which a load may fade (applyBackgroundNow / startBackgroundMorph), and the
   * floor and balloon of a live Surface session, which need a re-enter.
   */
  function pushDocumentLook(): void {
    scene.setRenderStyle(state.renderStyle);
    // Mirror onRenderStyle: never leave a stale glow exposure on a non-glow style.
    if (state.renderStyle !== "glow") scene.setGlowExposure(1);
    scene.setPointSize(state.pointSize);
    scene.setFourDDepthFade(state.fourDDepthFade);
    scene.setSolidParams(state.solid);
    scene.setBalloonEchoEnabled(state.balloonEcho);
    scene.setBalloonEchoRadius(state.balloonRadius);
    scene.setSurfaceBalloonRadius(state.balloonRadius);
    if (state.balloonEcho) syncBalloonPaletteToScene();
    scene.setBalloonTint(
      hexToRgb01(state.balloonTint),
      state.balloonTintStrength,
    );
    scene.setFogDensity(state.fogDensity);
    scene.setFogTint(hexToRgb01(state.fogTint), state.fogTintStrength);
  }

  /** How a decoded document arrives: tweened into the picture on screen, at
   * once, or as a step back or forward, at once too. */
  type DocumentArrival = "morph" | "snap" | HistoryStep;

  /**
   * Apply an already-decoded snapshot to the live app with
   * whole-system-replacement semantics, the same path a boot-time
   * hash/localStorage load takes. Any active flame/solid render is exited
   * first (they are session-only overlays OF the document; the app "boots
   * into the explorer" and so does a gallery load). Time travel exits too,
   * but {@link restoreSnapshot} re-arms the mode it left so undo/redo lands
   * back in the same renderer once the restored cloud arrives. View
   * state stays live except where the restored document invalidates it: the
   * selection is clamped/cleared exactly like removeTransform does, and the
   * preset scaffold is cleared (preset-load decoration, not document
   * state). `refit` re-frames the camera when the load is a whole-system
   * replacement — symmetric with how the camera moved when that replacement
   * was first applied; it rides the generation request so the fit happens
   * when the restored cloud actually arrives.
   *
   * Cutting (or not) an undo checkpoint is the CALLER's business, not this
   * function's: {@link restoreSnapshot} (EditSession's `restore`) must not
   * checkpoint, while {@link loadEncodedScene} (a gallery load, a genuine
   * user edit) checkpoints via `beginEdit("replace")` before calling in.
   *
   * So is the arrival: a gallery load tweens the display to the
   * restored system like a preset load does (regenerateReplaced), while
   * time travel deliberately snaps — undo/redo should feel mechanical, and
   * it avoids edit-session re-entrancy. The snap DISCARDS any in-flight
   * morph rather than sending its terminal request: the request
   * below already covers the display with the restored document, and the
   * terminal request's remembered `fit` could otherwise glide the camera
   * away from a pose the caller is about to restore. `morphMs` stretches
   * that tween for a collection drift leg, exactly like applyEdit's own
   * `morphMs`; omitted, the click-feedback default governs. `morphSeed`
   * pins the morph's generation seed for a timeline playback leg (see
   * regenerateReplaced).
   */
  function applyDecodedSnapshot(
    snap: SceneSnapshot,
    refit: boolean,
    arrival: DocumentArrival,
    morphMs?: number,
    morphSeed?: number,
  ): void {
    clearPendingTransformEdits();
    // Undo/redo and a gallery load are the user reaching in: both end the
    // drift show — this is the one chokepoint on their shared path. Notify:
    // the show's own collection legs also pass through here, but under the
    // policy's own-leg guard the stop no-ops before ever reaching the toast —
    // only a genuine undo/redo or manual load actually stops (and announces)
    // anything.
    stopShows({ notify: true });
    switchRenderMode("points");
    // A restored document must not trigger a preset hint armed just before
    // the time travel / gallery load — nor inherit a 4D pose armed for a load
    // it just superseded (callers that WANT a pose re-arm it right after this
    // returns, mirroring the mode hint). The pose GLIDE is superseded the
    // same way: left alive, a leg's still-flying glide would freeze when this
    // load lands flat (animate()'s 4D block stops advancing it) and then snap
    // its stale pose onto the NEXT non-flat visit. A timeline leg re-arms its
    // own glide right after.
    loadHints.clearAll();
    loadHints.willLand(
      arrival === "morph" || arrival === "snap" ? "load" : arrival,
      refit,
    );
    if (arrival !== "inPlace") openedLink.close();
    fourDTween.cancel();
    // The balloon "Inflate" sweep is session-only replay motion over a
    // now-superseded document — the user just jumped states, so any in-flight
    // sweep is cancelled exactly like a genuine control edit would
    // (control-spec.ts's cancelBalloonSweep effect), rather than continuing
    // to animate a radius the restored document didn't author.
    balloonSweepStartMs = null;
    // The pre-load display target — the morph's `from` endpoint (a chained
    // restart ignores it and resumes from the live sample; see
    // MorphTween.start). Captured before fromSnapshot replaces the document.
    const morphFrom = currentMorphSystem();
    // Captured for the balloon re-entry check below — fromSnapshot is about
    // to overwrite state.balloonEcho with the restored document's value.
    const previousBalloonEcho = state.balloonEcho;
    // Captured for the ground plane re-entry check below, the balloon's own
    // precedent — fromSnapshot is about to overwrite state.groundPlane with
    // the restored document's value.
    const previousGroundPlane = state.groundPlane;
    state = fromSnapshot(snap, state);
    // Publish the authored target's residency at the same moment as its state.
    // The display morph may not post its first request until the next rAF; the
    // target must still survive that gap after a load/undo lease is released.
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
    dropStaleSelection();
    if (arrival === "morph") {
      regenerateReplaced(morphFrom, refit, morphMs, morphSeed);
      // The backdrop crossfade: fade from the on-screen backdrop to the
      // restored document's over the same duration as the system morph — a
      // timeline/drift leg or gallery load moves the background like
      // everything else. Reduced motion snaps, exactly as regenerateReplaced
      // itself does for the system. An `"auto"` target resolves from the
      // restored document's palette — the morph adopts the target's palette
      // instantly, so the crossfade IS the smooth re-derivation between the
      // two scenes' derived backdrops; a leg that also switches render mode
      // re-derives when that mode lands (trackAutoBackground via the
      // session's activate).
      startBackgroundMorph(morphMs);
    } else {
      morphTween.finish();
      // A step over an edit in place is no fresh visit: unmarked, its landing
      // leaves the turn, the slice and the speed of motion as they are.
      regenerate(arrival !== "inPlace", refit);
      // Time travel snaps the backdrop with everything else (mechanical,
      // like the system snap just above).
      applyBackgroundNow();
    }
    scene.setFourDScaffold(null);
    // A decoded document replaces everything the previous scaffold described
    // — the preset association dies with it; the arrival below re-derives
    // the subject arm for the decoded document's own block, if any.
    presetScaffoldEdges = null;
    scaffoldContent = "empty";
    pushDocumentLook();
    // No unconditional scene push for the restored ground plane here,
    // unlike the balloon/fog pairs in pushDocumentLook: it has no explorer-mode
    // presence to keep in sync while renderMode is "points" (switchRenderMode
    // above already left it there) — a live surface session's flip is
    // instead covered by the restart condition right below, and a session
    // entered afterward re-derives the floor fresh from state regardless
    // (surfaceSession's own start()), the same balloon precedent noted above.
    if (
      surfaceActive() &&
      (state.balloonEcho !== previousBalloonEcho ||
        state.groundPlane !== previousGroundPlane)
    ) {
      controlEffects.restartSurfaceRender();
    }
    // Covers the grid/axes/scaffold too — refreshGuides pushes the whole
    // guide-visibility derivation, not just the boxes.
    refreshGuides();
    refreshUi();
  }

  /**
   * Apply a history snapshot — {@link EditSession}'s injected `restore`. Decodes
   * the entry and hands it to {@link applyDecodedSnapshot}. It must NOT cut an
   * undo checkpoint (an undo/redo is not itself an edit) — the session arms the
   * restored document's checkpoint-free debounced save on its own once this
   * returns (see edit-session.ts).
   *
   * The view follows what the step's edit did to it when it was first applied.
   * An ordinary edit (`replaced` false) left it alone, and so does the step:
   * camera, 4D turn, slice and the speed of automatic motion stay as they are.
   * Only an edit that made a 4D scene flat has no 4D view left to keep, so
   * undoing it brings back the one that scene was last seen with. A step that
   * crosses a whole-system replacement restores
   * the exact pre-replace `pose` the checkpoint captured out of band — the
   * same applyDecodedSnapshot-then-applyCameraPose shape as {@link
   * loadEncodedScene}. When that captured pose carries a 4D half (the
   * checkpointed system was non-flat), the rotor/slice come back the same
   * way the gallery load's saved 4D pose does: armed as the pending pose
   * hint, so applyCloudResult lands it with the restored cloud where the
   * fresh-visit reset would otherwise fire — an immediate applyFourDPose
   * here would just be stomped at arrival. A `replaced` step with no
   * captured pose (defensive — the app always supplies one via the
   * EditSession `pose` dep) falls back to auto-fitting the restored
   * attractor.
   */
  let preparedHistoryRestore:
    { snapshot: string; authority?: string; release: () => void } | undefined;

  async function prepareHistoryRestore(
    snapshot: string,
    signal: AbortSignal,
    authority?: string,
  ): Promise<boolean> {
    const snap = (evolutionSnapshotForHistoryAuthority(
      evolutionLineage,
      evolutionComparisonHistoryEndpoints(),
      authority,
    ) ?? decodeScene(snapshot)) as SceneSnapshot | null;
    if (!snap) return false; // can't happen: entries are encodeScene output
    let release = (): void => {};
    try {
      release = pinCustomMeshAssets(sceneCustomMeshIds(snap));
      signal.addEventListener(
        "abort",
        () => {
          release();
          if (preparedHistoryRestore?.release === release) {
            preparedHistoryRestore = undefined;
          }
        },
        { once: true },
      );
      assertSceneCustomMeshBudget(snap);
      if (sceneHasCustomMeshes(snap)) {
        await hydrateSceneCustomMeshes(snap, assetStore());
      }
      if (signal.aborted) {
        release();
        return false;
      }
      preparedHistoryRestore?.release();
      preparedHistoryRestore = { snapshot, authority, release };
      return true;
    } catch (error) {
      release();
      if (!signal.aborted) {
        ui.flashToast(
          `Undo/redo not applied: ${
            error instanceof Error ? error.message : "local mesh asset failed"
          }`,
        );
      }
      return false;
    }
  }

  function restoreSnapshot(
    snapshot: string,
    replaced: boolean,
    pose?: ViewPose,
    authority?: string,
  ): void {
    const pendingPrepared = preparedHistoryRestore;
    const prepared =
      pendingPrepared?.snapshot === snapshot &&
      pendingPrepared.authority === authority
        ? pendingPrepared
        : undefined;
    preparedHistoryRestore = undefined;
    if (pendingPrepared && !prepared) pendingPrepared.release();
    const snap = (evolutionSnapshotForHistoryAuthority(
      evolutionLineage,
      evolutionComparisonHistoryEndpoints(),
      authority,
    ) ?? decodeScene(snapshot)) as SceneSnapshot | null;
    evolutionReconciliationPaused = true;
    // Undo/redo is an edit to the document, not a change of where the user
    // is: come back to the renderer they were in. applyDecodedSnapshot drops
    // to Points (every load's opening), so the mode is captured first and
    // re-entered when the restored cloud lands, through the same hint a
    // preset or .flame import uses. A Flame/Solid resume also reuses the
    // active seed, so stepping back to a document re-renders exactly the
    // image it had rather than a resampled one. A load that has not landed yet
    // (a held Ctrl+Z, a scene still morphing in) left Points on screen and owes
    // all of this still; the step supersedes its landing and takes the debt
    // over. Not when it takes the user back out of that very load, though: they
    // have never been in the renderer it asked for.
    const owed = loadHints.owed;
    const resume = replaced && owed?.landing === "load" ? null : owed;
    const resumeMode = resume?.mode ?? state.renderMode;
    const resumeSeed =
      resume?.seed ??
      (resumeMode === "flame"
        ? activeFlameSeed
        : resumeMode === "solid"
          ? activeSolidSeed
          : null);
    try {
      if (!snap) return; // can't happen: entries are encodeScene output
      // Poses are armed AFTER applyDecodedSnapshot, which clears the hint on
      // every load's behalf (the render-mode-hint pattern).
      if (replaced) {
        applyDecodedSnapshot(snap, pose === undefined, "step");
        if (pose) applyCameraPose(pose.camera);
        loadHints.armPose(pose?.fourD ?? null);
      } else if (owed && owed.landing !== "inPlace") {
        // The scene this edit was made in has not landed itself: the step
        // brings it, with all it was to bring.
        applyDecodedSnapshot(
          snap,
          owed.fit,
          owed.landing === "load" ? "snap" : "step",
        );
        if (owed.pose !== undefined) {
          loadHints.armPose(owed.pose ?? pose?.fourD ?? null);
        }
        loadHints.armView(owed.view);
      } else if (pose?.fourD && !cloudIs4D()) {
        // The edit made the scene flat and ended its 4D view, whatever cloud
        // is still on screen.
        applyDecodedSnapshot(snap, false, "step");
        loadHints.armPose(pose.fourD);
      } else {
        applyDecodedSnapshot(snap, false, "inPlace");
      }
      // Armed after the apply for the same reason as the pose above.
      if (resumeMode !== "points") {
        loadHints.armMode(resumeMode);
        if (resumeSeed !== null) loadHints.armSeed(resumeSeed);
      }
    } finally {
      evolutionReconciliationPaused = false;
      prepared?.release();
    }
    reconcileEvolutionDocument();
  }

  /**
   * The live view framing — the orbit camera plus, while the displayed
   * system is non-flat, the 4D rotor/slice pose. The ONE definition of "how
   * this scene is being looked at right now", shared by the persisted
   * document ({@link currentDocument}, whose `camera`/`fourD` fields this
   * deliberately mirrors) and the out-of-band capture onto each
   * undo-history entry (the EditSession `pose` dep below). While the
   * document's cloud is on its way, the 4D half is the document's, not the
   * outgoing picture's: a flat one has none.
   */
  function viewPose(): ViewPose {
    return {
      camera: cameraPose(),
      fourD: cloudIs4D()
        ? loadHints.poseForDocument(
            viewIs4D ? fourDPoseForDocument() : undefined,
          )
        : undefined,
    };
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

  /**
   * The full persistable document: the scene ({@link toSnapshot}) plus the
   * live view framing ({@link viewPose}: the camera pose and the 4D view
   * pose), so a saved/shared scene (and, crucially, a timeline keyframe,
   * which freezes this exact document) reproduces its tumble orientation
   * and w-slice, not just its 3D framing. Used for the autosave/hash, the
   * collection, share links, and timeline keyframes. Undo-history snapshots
   * deliberately stay camera-less AND pose-less (see
   * SceneSnapshot.camera's/ fourD's docs) — that's why `snapshot` below
   * does NOT use this; history carries the same framing OUT OF BAND
   * instead.
   */
  function currentDocument(): SceneSnapshot {
    return { ...toSnapshot(state), ...viewPose() };
  }

  function evolutionComparisonHistoryEndpoints(): EvolutionComparisonEndpoint[] {
    const comparison = evolutionComparison;
    if (!comparison) return [];
    return (["A", "B"] as const).flatMap((slot) => {
      const pin = comparison.resolve(slot);
      return pin.state === "available" ? [pin.endpoint] : [];
    });
  }

  function displayedEvolutionComparisonEndpoint(): EvolutionComparisonEndpoint | null {
    const active = evolutionComparison?.active();
    return active?.pin.state === "available" ? active.pin.endpoint : null;
  }

  // Session-only undo/redo plus the edit-burst / debounced-save policy layered
  // over it (see edit-session.ts). The injected deps are the app's real
  // capabilities: encode and persist the live scene document, apply a restored
  // snapshot (restoreSnapshot above — which must not checkpoint), read the live
  // view pose (captured out of band per history entry), reflect
  // undo/redo availability in the UI, and the debounced save-timer itself. Edit
  // handlers call editSession.beginEdit() BEFORE mutating the document; Ctrl+Z/
  // Ctrl+Shift+Z call undo()/redo(); the page-hide handlers below call flush().
  const editSession = new EditSession({
    snapshot: () => encodeScene(toSnapshot(state)),
    authority: () =>
      evolutionHistoryAuthority(
        evolutionLineage,
        evolutionWorkspace,
        currentDocument(),
        displayedEvolutionComparisonEndpoint(),
      ),
    persist: () => {
      saveScene({ scene: currentDocument(), renderMode: openedLink.asksFor });
      scheduleTimelineNextLegVerdict();
      schedulePresetMorphMarks();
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

  // Flush any pending debounced save on page hide so an edit made less than
  // SAVE_DEBOUNCE_MS before the tab is closed or backgrounded is not lost.
  // saveScene (via editSession.persist) already handles SecurityError
  // (sandboxed iframes) and private-mode localStorage failures without throwing.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") editSession.flush();
  });
  window.addEventListener("pagehide", () => editSession.flush());

  /**
   * Load a saved (encoded) scene from the collection gallery as a
   * whole-system replacement — the same treatment a preset load / Surprise
   * Me gets. Unlike {@link restoreSnapshot} (EditSession's checkpoint-free
   * `restore`), a gallery load IS a genuine user edit, so it cuts its own
   * "replace" undo checkpoint (making the load undoable and arming the
   * debounced save) via `beginEdit("replace")` before applying, and
   * restores the framing: the pose saved with the scene when there is one,
   * an auto-fit for entries with no stored pose — and the saved 4D view
   * pose when the document carries one, armed as the pose hint so it lands
   * with the restored cloud (the fresh-visit reset at arrival would stomp
   * an immediate apply; see applyCloudResult). A corrupt entry (decode
   * returns null — can't happen for our own encodeScene output, but the
   * collection is untrusted localStorage) is ignored rather than blanking
   * the current scene; the boolean return says whether the load actually
   * applied, so onLoadFromCollection never arms a render-mode hint for a
   * load that never happened.
   */
  let sceneLoadTicket = 0;
  let pendingSceneLoadRelease: (() => void) | null = null;

  async function loadSceneSnapshot(
    snap: SceneSnapshot,
    reconcileAfter = true,
    arrival: DocumentArrival = "morph",
  ): Promise<boolean> {
    const ticket = ++sceneLoadTicket;
    const baseline = encodeScene(toSnapshot(state));
    pendingSceneLoadRelease?.();
    let releasePinnedTarget: () => void;
    try {
      releasePinnedTarget = pinCustomMeshAssets(sceneCustomMeshIds(snap));
    } catch (error) {
      ui.flashToast(
        `Scene not loaded: ${
          error instanceof Error ? error.message : "asset cache is busy"
        }`,
      );
      return false;
    }
    let targetPinned = true;
    const releaseTarget = (): void => {
      if (!targetPinned) return;
      targetPinned = false;
      releasePinnedTarget();
      if (pendingSceneLoadRelease === releaseTarget) {
        pendingSceneLoadRelease = null;
      }
    };
    pendingSceneLoadRelease = releaseTarget;
    try {
      assertSceneCustomMeshBudget(snap);
      if (sceneHasCustomMeshes(snap)) {
        await hydrateSceneCustomMeshes(snap, assetStore());
      }
    } catch (error) {
      releaseTarget();
      if (ticket === sceneLoadTicket) {
        ui.flashToast(
          `Scene not loaded: ${
            error instanceof Error ? error.message : "local mesh asset failed"
          }`,
        );
      }
      return false;
    }
    if (ticket !== sceneLoadTicket) {
      releaseTarget();
      return false;
    }
    if (encodeScene(toSnapshot(state)) !== baseline) {
      releaseTarget();
      ui.flashToast("Scene changed while local assets were loading");
      return false;
    }
    editSession.beginEdit("replace");
    evolutionReconciliationPaused = true;
    try {
      applyDecodedSnapshot(snap, snap.camera === undefined, arrival);
      if (snap.camera) applyCameraPose(snap.camera);
      // Armed AFTER applyDecodedSnapshot, which clears the pose hint on
      // every load's behalf (the render-mode-hint pattern).
      loadHints.armPose(snap.fourD ?? null);
    } finally {
      evolutionReconciliationPaused = false;
      releaseTarget();
    }
    if (reconcileAfter) reconcileEvolutionDocument();
    return true;
  }

  async function loadEncodedScene(encoded: string): Promise<boolean> {
    const snap = decodeScene(encoded);
    return snap ? loadSceneSnapshot(snap) : false;
  }

  // A link pasted into this tab, Back and Forward: the same undoable load as a
  // scene from the collection, the view with it. See address-scenes.ts.
  const addressScenes = new AddressScenes(
    () => window.navigation?.currentEntry?.key,
  );
  window.addEventListener("popstate", () => {
    const { hash } = window.location;
    const link = addressScenes.follow(hash, {
      scene: currentDocument(),
      renderMode: rendererShown(),
    });
    if (link) {
      // Before any local mesh is read: a running show would change the scene
      // under the load, which then refuses.
      stopShows({ notify: true });
      void loadSceneSnapshot(link.scene).then((loaded) => {
        if (!loaded) return;
        addressScenes.arrived();
        if (link.renderMode !== "points") loadHints.armMode(link.renderMode);
        openedLink.open(
          link.renderMode,
          link.scene.camera ? cameraPose() : null,
        );
      });
    } else if (hash.startsWith("#v1=")) {
      ui.flashToast("That link is damaged. The scene stays as it was.");
    }
  });

  function customMeshIdsForEncodedScenes(
    encodedScenes: readonly string[],
  ): ReturnType<typeof sceneCustomMeshIds> {
    const ids = [] as ReturnType<typeof sceneCustomMeshIds>;
    for (const encoded of encodedScenes) {
      const snapshot = decodeScene(encoded);
      if (!snapshot) throw new Error("a saved scene is corrupt");
      assertSceneCustomMeshBudget(snapshot);
      ids.push(...sceneCustomMeshIds(snapshot));
    }
    return ids;
  }

  async function portableManifestForEncodedScenes(
    encodedScenes: readonly string[],
  ): Promise<PortableMeshManifestWire | undefined> {
    const ids = customMeshIdsForEncodedScenes(encodedScenes);
    if (ids.length === 0) return undefined;
    const sources = await readPortableCustomMeshSources(ids, assetStore());
    return encodePortableMeshManifest(sources, ids);
  }

  function assertPortableExportSize(text: string): void {
    if (new TextEncoder().encode(text).byteLength > MAX_IMPORT_FILE_BYTES) {
      throw new RangeError(
        `portable file exceeds the ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MiB limit`,
      );
    }
  }

  async function preflightEncodedScenes(
    encodedScenes: readonly string[],
  ): Promise<(() => void) | null> {
    const ids = [] as ReturnType<typeof sceneCustomMeshIds>;
    try {
      for (const encoded of encodedScenes) {
        const snapshot = decodeScene(encoded);
        if (!snapshot) throw new Error("a saved scene is corrupt");
        assertSceneCustomMeshBudget(snapshot);
        ids.push(...sceneCustomMeshIds(snapshot));
      }
      const release = pinCustomMeshAssets([...new Set(ids)]);
      try {
        if (ids.length > 0) await hydrateCustomMeshIds(ids, assetStore());
        return release;
      } catch (error) {
        release();
        throw error;
      }
    } catch (error) {
      ui.flashToast(
        `Saved sequence not started: ${
          error instanceof Error ? error.message : "local mesh asset failed"
        }`,
      );
      return null;
    }
  }

  let activeCustomMeshImport: CustomMeshImportJob | null = null;
  let customMeshImportTicket = 0;

  async function importCustomMeshFile(file: File): Promise<void> {
    const ticket = ++customMeshImportTicket;
    activeCustomMeshImport?.cancel();
    activeCustomMeshImport = null;
    if (file.size > MAX_CUSTOM_MESH_OBJ_BYTES) {
      ui.flashToast("That OBJ exceeds the local mesh import limit");
      return;
    }
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
    } catch {
      if (ticket === customMeshImportTicket) {
        ui.flashToast("Couldn't read that OBJ as valid UTF-8");
      }
      return;
    }
    if (ticket !== customMeshImportTicket) return;
    const target = state.selectedTransform;
    if (typeof target !== "number" || state.transforms[target] === undefined) {
      ui.flashToast("Select a transform before importing an OBJ emitter");
      return;
    }
    const baseline = encodeScene(toSnapshot(state));
    const job = importCustomMeshObj(text, file.name);
    activeCustomMeshImport = job;
    ui.flashToast("Validating and baking local mesh…", {
      label: "Cancel",
      onAction: () => {
        if (activeCustomMeshImport === job) job.cancel();
      },
    });
    try {
      const result = await job.promise;
      if (
        ticket !== customMeshImportTicket ||
        activeCustomMeshImport !== job ||
        state.selectedTransform !== target ||
        encodeScene(toSnapshot(state)) !== baseline
      ) {
        ui.flashToast(
          "Mesh import finished after the scene changed; nothing applied",
        );
        return;
      }
      const shape = {
        parts: [
          {
            primitive: { kind: "mesh" as const, meshId: result.source.id },
            combine: "union" as const,
          },
        ],
      };
      const candidate = setTransformEmitter(state, target, shape);
      assertSceneCustomMeshBudget(toSnapshot(candidate));
      await assetStore().putSourceAndInitialBake(result.source, result.bake);
      if (
        ticket !== customMeshImportTicket ||
        activeCustomMeshImport !== job ||
        state.selectedTransform !== target ||
        encodeScene(toSnapshot(state)) !== baseline
      ) {
        ui.flashToast(
          "Mesh was stored locally, but the changed scene was left untouched",
        );
        return;
      }
      installSerializedCustomMeshAsset(result.source);
      installSerializedMeshSdfBake(result.bake);
      applyDiscreteTransformEdit(() => {
        state = setTransformEmitter(state, target, shape);
      });
      // A local mesh must clear any old portable hash immediately; do not
      // leave the address bar misleading during the ordinary save debounce.
      editSession.flush();
      ui.flashToast(`Imported local mesh “${result.source.name}”`);
    } catch (error) {
      if (activeCustomMeshImport !== job) return;
      if (error instanceof CustomMeshImportCancelledError) {
        ui.flashToast("Mesh import cancelled");
        return;
      }
      ui.flashToast(
        `Mesh import failed: ${
          error instanceof Error ? error.message : "validation failed"
        }`,
      );
    } finally {
      if (activeCustomMeshImport === job) activeCustomMeshImport = null;
    }
  }

  /**
   * Import a picked or dropped JSON export file — the shared sink behind
   * the panel's "⬆ Import file" and the window drop listeners. A `"scene"`
   * file loads through the exact gallery-load path above ({@link
   * loadEncodedScene}: an undoable replace, morphing in, framed by its
   * saved camera pose); a `"collection"` backup merges into the saved-scene
   * library (`SceneCollection.importScenes` — deduped against what's
   * already saved) and opens the gallery so the merge is visible, not just
   * claimed by a toast; a `"timeline"` backup REPLACES the authored
   * timeline wholesale (`TimelineStore.replaceAll` — a sequence isn't
   * mergeable the way a grab-bag collection is), with an Undo toast handing
   * the outgoing sequence back when there was one. The bytes are untrusted
   * (`scene-file.ts`'s `decodeImportFile` is the validation boundary), so
   * every failure lands as a toast, never a throw — including a file too
   * large to be a plausible export, rejected before it is read into memory.
   */
  let sceneFileImportTicket = 0;

  async function importSceneFile(file: File): Promise<void> {
    const ticket = ++sceneFileImportTicket;
    const sceneBaseline = encodeScene(toSnapshot(state));
    const timelineBaseline = JSON.stringify([timeline.seed, timeline.all()]);
    if (/\.obj$/i.test(file.name)) {
      await importCustomMeshFile(file);
      return;
    }
    // The shared picker is last-selection-wins across formats. Invalidate an
    // older OBJ worker before reading JSON/XML; a later OBJ already invalidates
    // this import through sceneFileImportTicket above.
    customMeshImportTicket += 1;
    activeCustomMeshImport?.cancel();
    activeCustomMeshImport = null;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      ui.flashToast("That file is too large to import");
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      ui.flashToast("Couldn't read that file");
      return;
    }
    const imported = decodeImportFile(text);
    if (imported === null) {
      // Not our JSON envelope — maybe a flam3/Apophysis .flame file
      // Its decoder is the same kind of never-throwing trust boundary, so
      // trying it on arbitrary text is safe and cheap.
      if (await importFlameText(text)) return;
      ui.flashToast("Not a scene, collection, timeline, or .flame file");
      return;
    }
    if (ticket !== sceneFileImportTicket) return;
    if (
      imported.kind === "scene" &&
      encodeScene(toSnapshot(state)) !== sceneBaseline
    ) {
      ui.flashToast("Scene changed while the file was loading");
      return;
    }
    if (imported.assets !== undefined) {
      ui.flashToast("Validating bundled mesh assets…");
      try {
        const validated = await validatePortableMeshManifest(imported.assets);
        if (validated === null) {
          throw new Error("a bundled mesh does not match its content digest");
        }
        await importPortableCustomMeshSources(
          validated.sources,
          assetStore(),
          undefined,
          () => ticket === sceneFileImportTicket,
        );
      } catch (error) {
        if (ticket === sceneFileImportTicket) {
          ui.flashToast(
            `File not imported: ${
              error instanceof Error
                ? error.message
                : "bundled mesh validation failed"
            }`,
          );
        }
        return;
      }
      if (ticket !== sceneFileImportTicket) return;
      if (
        imported.kind === "scene" &&
        encodeScene(toSnapshot(state)) !== sceneBaseline
      ) {
        ui.flashToast(
          "Bundled meshes were stored, but the changed scene was left untouched",
        );
        return;
      }
    }
    if (imported.kind === "scene") {
      // decodeImportFile pre-validated the payload, so this load can't
      // actually miss — the guard just keeps loadEncodedScene's contract
      // local instead of trusting it at a distance.
      if (await loadEncodedScene(imported.encoded))
        ui.flashToast("Scene loaded");
      return;
    }
    if (imported.kind === "timeline") {
      if (imported.steps.length === 0) {
        ui.flashToast("No usable keyframes in that file");
        return;
      }
      if (
        imported.assets !== undefined &&
        JSON.stringify([timeline.seed, timeline.all()]) !== timelineBaseline
      ) {
        ui.flashToast(
          "Bundled meshes were stored, but the changed timeline was left untouched",
        );
        return;
      }
      // An import is an authoring edit: like every onTimeline* handler it
      // stops a running playback FIRST (a run resolves steps by index at
      // leg time — swapping the sequence under it would desynchronize the
      // show from what it's playing).
      timelinePolicy.stop({ notify: true });
      // Snapshot the outgoing timeline for the Undo toast below (the
      // gallery delete-toast pattern): replaceAll is a wholesale swap, and
      // the replaced sequence may hold the only copy of its scenes
      // anywhere.
      const prevSteps = timeline.all();
      const prevSeed = timeline.seed;
      timeline.replaceAll(imported.steps, imported.seed);
      refreshTimelineUi();
      const n = timeline.size;
      const count = `${n} keyframe${n === 1 ? "" : "s"}`;
      if (prevSteps.length === 0) {
        ui.flashToast(`Timeline imported — ${count}`);
        return;
      }
      ui.flashToast(`Timeline replaced — ${count}`, {
        label: "Undo",
        onAction: () => {
          // The undo is itself a timeline edit — same stop-first rule as
          // the import above (a replay of the imported sequence may
          // already be running by the time the toast is clicked).
          timelinePolicy.stop({ notify: true });
          timeline.replaceAll(prevSteps, prevSeed);
          refreshTimelineUi();
        },
      });
      return;
    }
    if (imported.scenes.length === 0) {
      ui.flashToast("No usable scenes in that file");
      return;
    }
    stopCollectionPlaybackForMutation();
    const added = collection.importScenes(imported.scenes);
    if (added === 0) {
      // Every entry was either already saved or (rarely) too old to survive
      // a full collection's cap eviction — either way, nothing changed.
      ui.flashToast("Nothing new to add from that file");
      return;
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.openGallery(collection.all());
    ui.flashToast(
      added === 1 ? "Imported 1 scene" : `Imported ${added} scenes`,
    );
  }

  /**
   * Try `text` as a flam3/Apophysis `.flame` file — the fallback
   * branch of {@link importSceneFile} once the JSON envelope has been ruled
   * out. Returns whether the text WAS a flame file, even an unusable one
   * (the toast then says why nothing loaded and the caller must not fall
   * through to the "not a recognized file" message).
   *
   * One flame loads exactly like an imported scene file ({@link
   * loadEncodedScene}) and then arms the flame render for the arriving
   * cloud — the mode the artifact was authored for, same as a collection
   * entry tagged "flame" — re-armed AFTER the load, which clears any stale
   * hint (advanceCollectionLeg orders it the same way). A multi-flame file
   * (an Apophysis batch) merges into the collection tagged mode "flame"
   * instead, so nothing is silently dropped; thumbnails start blank exactly
   * like a JSON backup entry whose thumbnail was stripped. Mapping
   * compromises (dropped posts, unknown variations, …) surface as a toast
   * suffix + the full list on the console — fidelity notes, not errors.
   */
  async function importFlameText(text: string): Promise<boolean> {
    const flame = decodeFlameFile(text);
    if (flame === null) return false;
    if (flame.scenes.length === 0) {
      ui.flashToast("No usable flames in that file");
      return true;
    }
    const suffix = flameNotesSuffix("import", flame.warnings);
    if (flame.scenes.length === 1) {
      const { name, encoded } = flame.scenes[0];
      // decodeFlameFile pre-validated the payload (same guard-not-trust
      // shape as the JSON scene branch above).
      if (await loadEncodedScene(encoded)) {
        loadHints.armMode("flame");
        ui.flashToast(`Imported "${name}"${suffix}`);
      }
      return true;
    }
    const now = Date.now();
    stopCollectionPlaybackForMutation();
    const added = collection.importScenes(
      flame.scenes.map((scene, i) => ({
        encoded: scene.encoded,
        // Descending stamps keep the FILE's order in the newest-first
        // gallery: the batch's first flame shows first.
        createdAt: now - i,
        mode: "flame",
        thumbnail: "",
      })),
    );
    if (added === 0) {
      ui.flashToast("Nothing new to add from that file");
      return true;
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.openGallery(collection.all());
    ui.flashToast(
      (added === 1 ? "Imported 1 flame" : `Imported ${added} flames`) + suffix,
    );
    return true;
  }

  /** One terse toast suffix for the flame codec's fidelity warnings, with
   * the full list on the console for the curious. */
  function flameNotesSuffix(
    direction: "import" | "export",
    warnings: string[],
  ): string {
    if (warnings.length === 0) return "";
    console.info(`[.flame ${direction}]`, warnings);
    return warnings.length === 1
      ? " (1 note — see console)"
      : ` (${warnings.length} notes — see console)`;
  }

  // Drag-and-drop import: dropping an exported .json anywhere on the page
  // feeds the same sink as "⬆ Import file". preventDefault runs for EVERY
  // file drag, not just ones that turn out to be scene files — the browser's
  // default drop action is navigating to the file, which would discard the
  // whole session over a stray drop. Non-file drags (text selections onto
  // inputs) are left alone.
  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) void importSceneFile(file);
  });

  /**
   * Shared choreography for edits that replace or modify the transform set.
   *
   * Centralises the autoUpdate policy in one place:
   *   "auto"   — regenerate only when autoUpdate is on (add/remove/drag edits)
   *   "always" — always regenerate regardless of autoUpdate (preset loads must
   *               rebuild because the entire transform set is replaced)
   *
   * "always" also marks the regenerate() call as a whole-system replacement
   * (its `replaced` flag — see regenerate()'s doc), so a freshly loaded
   * non-flat preset always gets resetFourDView()'s "fresh visit" treatment,
   * even switching directly between two non-flat presets — and asks the
   * arrival handler to auto-frame the camera on the fresh cloud,
   * which is why onPreset/onSurprise no longer call fitCameraToAttractor
   * themselves.
   *
   * regenerate() is asynchronous: the new cloud — and with it the
   * `viewIs4D` flip, the fresh-visit resets, and the camera fit — lands in
   * applyCloudResult when the generation completes. The refreshGuides()/
   * refreshUi() here therefore render the CURRENT (pre-arrival) view, which
   * is correct — the old cloud is still on screen — and applyCloudResult
   * re-refreshes both when an arriving result flips flatness.
   *
   * "always" is also the system-morph trigger: instead of the plain
   * `regenerate(true, true)` snap, the display tweens from the pre-load
   * system (captured before the reducer runs) to the freshly loaded one —
   * see regenerateReplaced. An ordinary ("auto") edit instead snaps any
   * in-flight morph to its target first: the document the edit applies to IS
   * that target, so the display must stop tweening somewhere the edit never
   * happened.
   *
   * Before applying the reducer, checkpoints an undo step and, after it, every
   * geometry edit refreshes the guide boxes and the UI, then schedules a
   * debounced save (see `editSession.beginEdit`).
   *
   * Every edit through here also ends the ambient drift show — except the
   * show's own leg, which is this exact path with `morphMs` set to its
   * slower glide (see driftPolicy's launchLeg and the own-leg guard in
   * drift-policy.ts).
   */
  function applyEdit(
    applyReducer: () => void,
    effect: "auto" | "always" = "auto",
    morphMs?: number,
  ): void {
    clearPendingTransformEdits();
    // Notify: every ordinary document edit (add/remove transform,
    // preset load, Surprise Me, toggles) flows through here. The show's own
    // roll (driftPolicy.advance → rollSurpriseSystem) takes this exact path
    // too, but under the policy's own-leg guard the stop no-ops before the
    // toast — only a genuine user edit actually stops (and announces)
    // anything.
    stopShows({ notify: true });
    // Any fresh edit supersedes a preset hint still waiting for its cloud —
    // onPreset re-arms it right after this returns — and a 4D pose still
    // waiting for its load's cloud, same staleness.
    loadHints.clearAll();
    if (effect === "auto") snapMorph();
    else {
      loadHints.willLand("load", true);
      openedLink.close();
    }
    const morphFrom = currentMorphSystem();
    editSession.beginEdit(effect === "always" ? "replace" : "tweak");
    const previousBackground = state.background;
    applyReducer();
    if (effect === "always") {
      // A new system may bring a backdrop of its own, and one that replaces a
      // ready-made scene arrives in a fresh look (preset-load.ts).
      pushDocumentLook();
      if (state.background !== previousBackground) applyBackgroundNow();
    }
    pinCurrentCustomMeshes();
    markLandedPointCloudStale();
    if (effect === "always") {
      regenerateReplaced(morphFrom, true, morphMs);
    } else if (state.autoUpdate) {
      regenerate();
    }
    refreshGuides();
    refreshUi();
  }

  /**
   * Roll a fresh random system into the document — the shared body of the
   * Surprise Me button and a drift leg: the same quality-gated roll
   * (random-system.ts), the same "replace" undo checkpoint and camera
   * auto-fit (via applyEdit "always"), differing only in `morphMs` — a
   * drift leg glides at DRIFT_MORPH_MS where a button press keeps the
   * snappier click-feedback default.
   */
  function rollSurpriseSystem(morphMs?: number): void {
    switchRenderMode("points");
    applyEdit(
      () => {
        const sys = randomSystem(Math.random);
        // The roll's quality gate probed the bare system, so nothing left
        // over from the previous one may ride into it. random-system rolls
        // only a lens and a kaleidoscope, both installed below.
        state = clearCompositionBlocks(setTransforms(state, sys.transforms));
        state = setFinalTransform(state, sys.finalTransform);
        // regenerate() (via applyEdit "always") reads state.symmetry for
        // both the point cloud and the flame worker's restart payload, and
        // refreshUi() syncs the slider/plane controls.
        if (sys.symmetry) {
          state = setSymmetryOrder(state, sys.symmetry.order);
          state = setSymmetryPlane(state, sys.symmetry.plane);
          state = setSymmetryTwist(
            state,
            sys.symmetry.twist ?? DEFAULT_SYMMETRY_TWIST,
          );
        }
      },
      "always",
      morphMs,
    );
    // A rolled system never carries a preset's tumbling scaffold (only the
    // polytope presets do), but one from an earlier visit could still be
    // showing — clear it unconditionally. (The camera auto-fit rides the
    // generation request — see applyEdit.)
    scene.setFourDScaffold(null);
    // The rolled document ends the preset scaffold's association; the
    // arrival below re-derives the subject arm (a rolled system carries no
    // block, so the slot stays empty).
    presetScaffoldEdges = null;
    scaffoldContent = "empty";
  }

  // ── Evolution Lab ──────────────────────────────────────────────────────
  // Session-local retained exploration around an exact full document. The
  // 3×3 grid remains the progressively filled neighborhood, but candidates
  // become bounded lineage nodes on admission, so navigating away never
  // discards siblings. The graph owns exact unrounded snapshots; encoded
  // strings are reconciliation/Collection keys only.
  const MUTATION_CELLS = 8;
  const MUTATION_ATTEMPTS_PER_CELL = 8;
  /** Canvas pixels per thumbnail — ~2× the dialog's ~85-160px CSS cells so
   * they stay crisp on hidpi screens. */
  const MUTATION_THUMB_SIZE = 220;
  let evolutionLineage: EvolutionLineage | null = null;
  let evolutionWorkspace: EvolutionWorkspaceSelection | null = null;
  let evolutionComparison: EvolutionComparisonSession | null = null;
  const evolutionNodeReleases = new Map<string, () => void>();
  const evolutionExternalReleases = new Map<string, () => void>();
  const evolutionNextOrdinal = new Map<string, number>();
  const evolutionNextCrossoverOrdinal = new Map<string, number>();
  const evolutionChosenBranches = new Map<string, string>();
  const evolutionLockedDomains = new Set<MutationDomain>();
  let evolutionSurfaceConstraintEnabled = false;
  let evolutionRootSurfaceEligibility: SurfaceEligibilityResult | null = null;
  let evolutionBuildToken = 0;
  let evolutionTopologyCounter = 0;
  let evolutionExternalAuthorityCounter = 0;
  let evolutionCollectionPinTicket = 0;
  let mutationVisibleNodeIds: (string | undefined)[] = [];
  let evolutionBusy = false;
  let evolutionGenerating = false;
  let evolutionBreeding = false;
  let evolutionSelectionTicket = 0;
  let evolutionComparisonAnimate = true;
  let evolutionComparisonPending = false;
  let evolutionComparisonStatus =
    "Pin the selected node as A or B to compare it full-canvas.";
  let evolutionBreedStatus =
    "Pin two compatible endpoints, choose their order, then breed a quality-gated child.";

  function deriveEvolutionSeed(parts: readonly (number | string)[]): number {
    let hash = 0x811c9dc5;
    for (const part of parts) {
      const value = String(part);
      const framed = `${String(value.length)}:${value}`;
      for (let index = 0; index < framed.length; index++) {
        hash ^= framed.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
      }
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x7feb352d);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x846ca68b);
    return (hash ^ (hash >>> 16)) >>> 0;
  }

  function morphFromEvolutionSnapshot(
    snapshot: SceneSnapshot | ImmutableSceneSnapshot,
  ): MorphSystem {
    return {
      transforms: snapshot.transforms as Transform[],
      finalTransform:
        (snapshot.finalTransform as Transform | undefined) ?? null,
      symmetry: snapshot.symmetry,
      shapeTrap: snapshot.shapeTrap as MorphSystem["shapeTrap"],
      condensationDepthBand: snapshot.condensationDepthBand,
      tiling: snapshot.tiling as MorphSystem["tiling"],
    };
  }

  function evolutionThumbnail(
    snapshot: SceneSnapshot | ImmutableSceneSnapshot,
    seed: number,
    ordinal: number | string,
  ): Uint8ClampedArray<ArrayBuffer> {
    // A lineage node carrying a sphere-inversion block would otherwise show
    // its preserved transforms' attractor, a different object: leave it
    // blank instead.
    if (snapshot.sphereInversion !== undefined) {
      return new Uint8ClampedArray(
        MUTATION_THUMB_SIZE * MUTATION_THUMB_SIZE * 4,
      );
    }
    return renderSystemThumb(
      morphFromEvolutionSnapshot(snapshot),
      MUTATION_THUMB_SIZE,
      mulberry32(
        deriveEvolutionSeed([
          "evolution-thumbnail-v1",
          seed,
          ordinal,
          MUTATION_THUMB_SIZE,
        ]),
      ),
      (snapshot.schedule as SceneSnapshot["schedule"]) ?? null,
    );
  }

  function mintEvolutionTopology(transformCount: number): {
    token: string;
    slotKeys: string[];
  } {
    const token = `topology-${String(evolutionTopologyCounter++)}-${rollSeed().toString(16).padStart(8, "0")}`;
    return {
      token,
      slotKeys: Array.from(
        { length: transformCount },
        (_, index) => `${token}:slot:${String(index)}`,
      ),
    };
  }

  function topologyProfile(node: LineageNode): EvolutionTopologyV1 {
    const token = node.profile.topologyToken;
    const keys = node.profile.topologySlotKeys;
    if (
      typeof token !== "string" ||
      !Array.isArray(keys) ||
      keys.some((key) => typeof key !== "string") ||
      keys.length !== node.snapshot.transforms.length ||
      new Set(keys).size !== keys.length
    ) {
      throw new Error("Lineage topology metadata is invalid");
    }
    return { version: 1, token, slotKeys: [...(keys as readonly string[])] };
  }

  function rootEvolutionProfile(snapshot: SceneSnapshot): LineageProfile {
    const topology = mintEvolutionTopology(snapshot.transforms.length);
    return {
      algorithm: "evolution-root-v1",
      topologyToken: topology.token,
      topologySlotKeys: topology.slotKeys,
    };
  }

  function mutationEvolutionProfile(
    parent: LineageNode,
    candidate: ReturnType<typeof createEvolutionMutationCandidate> & {
      accepted: true;
    },
  ): LineageProfile {
    const topology = topologyProfile(parent);
    return {
      algorithm: "seeded-mutation-v1",
      algorithmVersion: candidate.candidate.algorithmVersion,
      mutationNodeSeed: candidate.candidate.nodeSeed,
      childOrdinal: candidate.candidate.childOrdinal,
      wildcard: candidate.candidate.profile.wildcard,
      lockedDomains: [...candidate.candidate.profile.lockedDomains],
      qualityProbeVersion: candidate.candidate.quality.probeVersion,
      qualityScores: [...candidate.candidate.quality.scores],
      topologyToken: topology.token,
      topologySlotKeys: topology.slotKeys,
    };
  }

  function releaseEvolutionNode(id: string): void {
    const release = evolutionNodeReleases.get(id);
    if (!release) return;
    evolutionNodeReleases.delete(id);
    release();
  }

  function releaseEvolutionExternalAuthority(authorityId: string): void {
    const release = evolutionExternalReleases.get(authorityId);
    if (!release) return;
    evolutionExternalReleases.delete(authorityId);
    release();
  }

  function createOrResetEvolutionRoot(): boolean {
    const replacesExistingLineage = evolutionLineage !== null;
    const snapshot = currentDocument();
    const rootSurfaceEligibility = deriveSurfaceDocumentEligibility(snapshot);
    const seed = rollSeed();
    const resourceIds = sceneCustomMeshIds(snapshot);
    let release: () => void;
    try {
      release = pinCustomMeshAssets(resourceIds);
    } catch (error) {
      ui.flashToast(
        `Evolution root not created: ${
          error instanceof Error ? error.message : "asset cache is busy"
        }`,
      );
      return false;
    }
    const input = {
      encodedScene: encodeScene(snapshot),
      snapshot,
      thumbnail: evolutionThumbnail(snapshot, seed, "root"),
      seed,
      profile: rootEvolutionProfile(snapshot),
      resourceIds,
    };
    try {
      if (evolutionLineage === null) {
        evolutionLineage = new EvolutionLineage(input, {
          onRelease: (node) => releaseEvolutionNode(node.id),
        });
        evolutionWorkspace = new EvolutionWorkspaceSelection(evolutionLineage);
        evolutionComparison = new EvolutionComparisonSession(evolutionLineage, {
          onExternalRelease: (endpoint) =>
            releaseEvolutionExternalAuthority(endpoint.authorityId),
        });
      } else {
        evolutionWorkspace?.cancelPending();
        evolutionComparison?.invalidateDisplay();
        evolutionLineage.reset(input);
        evolutionWorkspace?.noteReset();
      }
      evolutionNodeReleases.set(evolutionLineage.currentId!, release);
      evolutionNextOrdinal.clear();
      evolutionNextCrossoverOrdinal.clear();
      evolutionChosenBranches.clear();
      evolutionRootSurfaceEligibility = rootSurfaceEligibility;
      // The policy belongs to this root, not to the browser or the previous
      // lineage. Every successful reset starts with an explicit opt-in.
      evolutionSurfaceConstraintEnabled = false;
      const externalPins = (["A", "B"] as const).filter((slot) => {
        const pin = evolutionComparison?.resolve(slot);
        return pin?.state === "available" && pin.endpoint.kind === "external";
      });
      evolutionComparisonStatus = replacesExistingLineage
        ? externalPins.length > 0
          ? "Collection pins remain available; retained pins from the previous root now resolve as missing."
          : "Retained pins from the previous root now resolve as missing; pin this selected root to replace them."
        : "Pin the selected node as A or B to compare it full-canvas.";
      evolutionBreedStatus =
        "Pin two compatible endpoints, choose their order, then breed a quality-gated child.";
      evolutionBuildToken += 1;
      return true;
    } catch (error) {
      release();
      ui.flashToast(
        `Evolution root not created: ${
          error instanceof Error ? error.message : "lineage cap rejected it"
        }`,
      );
      return false;
    }
  }

  function mutationNodeLabel(node: LineageNode, index: number): string {
    const ordinal = node.profile.childOrdinal;
    const wild = node.profile.wildcard === true;
    return `${wild ? "Wildcard child" : "Child"} ${
      typeof ordinal === "number" ? String(ordinal + 1) : String(index + 1)
    }`;
  }

  function chosenEvolutionBranch(current: LineageNode): string | null {
    const chosen = evolutionChosenBranches.get(current.id);
    if (chosen && current.childIds.includes(chosen)) return chosen;
    const preferred = evolutionLineage?.preferredChildId(current.id);
    if (preferred && current.childIds.includes(preferred)) return preferred;
    return current.childIds[0] ?? null;
  }

  function evolutionEndpointLabel(
    slot: EvolutionComparisonSlot,
    endpoint: EvolutionComparisonEndpoint,
  ): string {
    if (endpoint.kind === "external") {
      return `${slot} · ${endpoint.label} · Collection`;
    }
    return `${slot} · ${endpoint.node.id} · ${
      endpoint.node.kind === "root"
        ? "Root"
        : mutationNodeLabel(endpoint.node, 0)
    }`;
  }

  function availableEvolutionParents():
    readonly [EvolutionComparisonEndpoint, EvolutionComparisonEndpoint] | null {
    const comparison = evolutionComparison;
    if (!comparison) return null;
    const primary = comparison.resolve("A");
    const secondary = comparison.resolve("B");
    if (primary.state !== "available" || secondary.state !== "available") {
      return null;
    }
    return [primary.endpoint, secondary.endpoint];
  }

  function evolutionEndpointDigest(
    endpoint: EvolutionComparisonEndpoint,
  ): SceneContentDigest {
    return endpoint.kind === "lineage"
      ? endpoint.node.contentDigest
      : endpoint.contentDigest;
  }

  function evolutionEndpointResources(
    endpoint: EvolutionComparisonEndpoint,
  ): readonly CustomMeshAssetId[] {
    return endpoint.kind === "lineage"
      ? sceneCustomMeshIds(endpoint.node.snapshot as unknown as SceneSnapshot)
      : endpoint.resourceIds;
  }

  function evolutionCrossoverParent(
    endpoint: EvolutionComparisonEndpoint,
  ): EvolutionCrossoverParentInput {
    return endpoint.kind === "lineage"
      ? {
          snapshot: endpoint.node.snapshot,
          topology: topologyProfile(endpoint.node),
        }
      : { snapshot: endpoint.snapshot };
  }

  function sameEvolutionEndpoint(
    first: EvolutionComparisonEndpoint,
    second: EvolutionComparisonEndpoint,
  ): boolean {
    return first.kind === "lineage" && second.kind === "lineage"
      ? first.nodeId === second.nodeId
      : first.kind === "external" && second.kind === "external"
        ? first.authorityId === second.authorityId
        : false;
  }

  function evolutionBreedAvailability(): {
    ready: boolean;
    note: string;
  } {
    if (evolutionLineage && evolutionLineage.size >= evolutionLineage.nodeCap) {
      return {
        ready: false,
        note: "Lineage cap reached. Prune a branch or start a new root before breeding.",
      };
    }
    const parents = availableEvolutionParents();
    if (!parents) {
      return {
        ready: false,
        note: "Pin two available endpoints before breeding.",
      };
    }
    if (
      parents[0].kind === "lineage" &&
      parents[1].kind === "lineage" &&
      parents[0].nodeId === parents[1].nodeId
    ) {
      return {
        ready: false,
        note: "A and B must name different retained nodes.",
      };
    }
    const availableResourceIds = new Set(
      parents.flatMap((endpoint) => [...evolutionEndpointResources(endpoint)]),
    );
    const preflight = prepareEvolutionCrossover(
      evolutionCrossoverParent(parents[0]),
      evolutionCrossoverParent(parents[1]),
      { availableResourceIds },
    );
    if (!preflight.accepted) {
      return {
        ready: false,
        note: `These endpoints cannot breed: ${preflight.refusal.detail}.`,
      };
    }
    return { ready: true, note: evolutionBreedStatus };
  }

  function syncEvolutionWorkspace(status?: string): void {
    const lineage = evolutionLineage;
    const workspace = evolutionWorkspace;
    const current = lineage?.current() ?? null;
    if (!lineage || !workspace || !current) return;
    const branches = current.childIds.flatMap((id, index) => {
      const node = lineage.node(id);
      return node ? [{ id, label: mutationNodeLabel(node, index) }] : [];
    });
    const branch = chosenEvolutionBranch(current);
    const surfaceConstraintAvailable =
      evolutionRootSurfaceEligibility !== null &&
      surfaceEligibilityHasRoute(evolutionRootSurfaceEligibility);
    const comparison = evolutionComparison;
    const comparisonPins = (["A", "B"] as const).map((slot) => {
      const pin = comparison?.resolve(slot) ?? { state: "empty" as const };
      if (pin.state === "empty") {
        return { slot, state: pin.state, label: `${slot} · empty` };
      }
      if (pin.state === "missing") {
        return {
          slot,
          state: pin.state,
          label: `${slot} · ${pin.nodeId} · missing/pruned`,
        };
      }
      return {
        slot,
        state: pin.state,
        label: evolutionEndpointLabel(slot, pin.endpoint),
      };
    });
    const comparisonActive = comparison?.activeSlot ?? null;
    const activeComparison = comparison?.active();
    const comparisonStatus = evolutionComparisonPending
      ? evolutionComparisonStatus
      : activeComparison
        ? activeComparison.pin.state === "available"
          ? `Full canvas displays ${evolutionEndpointLabel(activeComparison.slot, activeComparison.pin.endpoint)}; lineage selection remains ${current.id}. Comparison only.`
          : `Full canvas displays former ${activeComparison.slot}, but that pin is missing/pruned. Exit comparison to restore selected ${current.id}.`
        : evolutionComparisonStatus;
    const breedAvailability = evolutionBreedAvailability();
    ui.setEvolutionWorkspace({
      detached: workspace.detached,
      busy: evolutionBusy,
      nodeCount: lineage.size,
      nodeCap: lineage.nodeCap,
      currentLabel:
        current.kind === "root" ? "current root" : `current ${current.id}`,
      backLabel:
        current.kind === "crossover" &&
        current.geneticParents.every((parent) => parent.kind === "external")
          ? "← Workspace anchor"
          : current.kind === "crossover"
            ? "← Retained parent"
            : "← Parent",
      canBack: current.parentIds.length > 0,
      canForward: branch !== null,
      branches,
      selectedBranchId: branch,
      lockedDomains: MUTATION_DOMAINS.filter((domain) =>
        evolutionLockedDomains.has(domain),
      ),
      surfaceConstraintChecked: evolutionSurfaceConstraintEnabled,
      surfaceConstraintAvailable,
      surfaceConstraintNote: surfaceConstraintAvailable
        ? "Future children must have a supported Surface route; degraded routes are allowed."
        : (evolutionRootSurfaceEligibility?.note ??
          "This root has no supported Surface route."),
      comparisonPins,
      comparisonActive,
      comparisonPending: evolutionComparisonPending,
      comparisonAnimate: evolutionComparisonAnimate,
      comparisonStatus,
      collectionScenes: collection.all().map((entry) => ({
        id: entry.id,
        label: collectionEvolutionLabel(entry.createdAt),
      })),
      breedReady: breedAvailability.ready,
      breedStatus: breedAvailability.note,
      status:
        status ??
        (workspace.detached
          ? "Displayed scene is outside this lineage. Start a new root to continue."
          : `Selected ${current.kind === "root" ? "root" : current.id}. Automatic view motion is paused while this dialog is open.`),
    });
  }

  function renderEvolutionNeighborhood(): void {
    const lineage = evolutionLineage;
    const workspace = evolutionWorkspace;
    const current = lineage?.current() ?? null;
    evolutionBuildToken += 1;
    if (evolutionGenerating) {
      evolutionGenerating = false;
      evolutionBusy = false;
    }
    if (evolutionBreeding) {
      evolutionBreeding = false;
      evolutionBusy = false;
    }
    mutationVisibleNodeIds = [];
    ui.resetMutationCells();
    if (!lineage || !workspace || !current) return;
    if (workspace.detached) {
      const snapshot = currentDocument();
      ui.setMutationCurrent(
        evolutionThumbnail(snapshot, rollSeed(), "detached"),
        MUTATION_THUMB_SIZE,
        "displayed",
      );
      syncEvolutionWorkspace();
      return;
    }
    ui.setMutationCurrent(current.thumbnail, MUTATION_THUMB_SIZE, "current");
    const shown = current.childIds.slice(-MUTATION_CELLS);
    shown.forEach((id, index) => {
      const node = lineage.node(id);
      if (!node) return;
      mutationVisibleNodeIds[index] = id;
      ui.setMutationCell(
        index,
        node.thumbnail,
        MUTATION_THUMB_SIZE,
        node.profile.wildcard === true,
        `Load retained ${mutationNodeLabel(node, index).toLowerCase()}`,
      );
    });
    syncEvolutionWorkspace();
  }

  function buildMutationGrid(): void {
    const lineage = evolutionLineage;
    const workspace = evolutionWorkspace;
    const parent = lineage?.current() ?? null;
    if (!lineage || !workspace || !parent || workspace.detached) return;
    if (lineage.size >= lineage.nodeCap) {
      syncEvolutionWorkspace(
        "Lineage cap reached. Prune a branch or start a new root.",
      );
      return;
    }
    const token = ++evolutionBuildToken;
    evolutionBreeding = false;
    const parentId = parent.id;
    const baseOrdinal = evolutionNextOrdinal.get(parentId) ?? 0;
    evolutionNextOrdinal.set(
      parentId,
      evolutionNextPassOrdinal(
        baseOrdinal,
        MUTATION_CELLS,
        MUTATION_ATTEMPTS_PER_CELL,
      ),
    );
    const lockedDomains = MUTATION_DOMAINS.filter((domain) =>
      evolutionLockedDomains.has(domain),
    );
    mutationVisibleNodeIds = [];
    ui.resetMutationCells();
    ui.setMutationCurrent(parent.thumbnail, MUTATION_THUMB_SIZE, "current");
    evolutionBusy = true;
    evolutionGenerating = true;
    syncEvolutionWorkspace("Generating retained children…");
    let cell = 0;
    let attempt = 0;
    let lastSurfaceRefusalNote: string | null = null;
    const step = (): void => {
      if (token !== evolutionBuildToken) {
        return;
      }
      if (
        !ui.mutationsOpen() ||
        lineage.currentId !== parentId ||
        workspace.detached
      ) {
        evolutionGenerating = false;
        evolutionBusy = false;
        syncEvolutionWorkspace();
        return;
      }
      if (lineage.size >= lineage.nodeCap) {
        evolutionGenerating = false;
        evolutionBusy = false;
        syncEvolutionWorkspace(
          "Lineage cap reached. Prune a branch or start a new root.",
        );
        return;
      }
      const childOrdinal = evolutionChildOrdinal(
        baseOrdinal,
        cell,
        attempt,
        MUTATION_ATTEMPTS_PER_CELL,
      );
      const result = createEvolutionMutationCandidate(
        parent.snapshot as SceneSnapshot,
        {
          algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
          nodeSeed: parent.seed,
          childOrdinal,
          profile: {
            wildcard: cell === MUTATION_CELLS - 1,
            lockedDomains,
          },
        },
      );
      if (!result.accepted) {
        const decision = decideEvolutionMutationAttempt(
          attempt,
          MUTATION_ATTEMPTS_PER_CELL,
          null,
          false,
        );
        if (decision.kind === "retry") {
          attempt = decision.nextAttempt;
          requestAnimationFrame(step);
          return;
        }
        ui.setMutationCellUnavailable(
          cell,
          `No quality-gated child found for slot ${String(cell + 1)}`,
        );
      } else {
        const candidate = result.candidate;
        const snapshot = candidate.snapshot as unknown as SceneSnapshot;
        const surfaceAdmission = evaluateEvolutionSurfaceAdmission(
          snapshot,
          evolutionSurfaceConstraintEnabled,
        );
        if (!surfaceAdmission.admitted) {
          lastSurfaceRefusalNote = surfaceAdmission.eligibility.note;
          const decision = decideEvolutionMutationAttempt(
            attempt,
            MUTATION_ATTEMPTS_PER_CELL,
            candidate,
            false,
          );
          if (decision.kind === "retry") {
            attempt = decision.nextAttempt;
            requestAnimationFrame(step);
            return;
          }
          ui.setMutationCellUnavailable(
            cell,
            lastSurfaceRefusalNote ??
              `No Surface-compatible child found for slot ${String(cell + 1)}`,
          );
          cell += 1;
          attempt = 0;
          lastSurfaceRefusalNote = null;
          if (cell < MUTATION_CELLS) {
            requestAnimationFrame(step);
          } else {
            evolutionGenerating = false;
            evolutionBusy = false;
            syncEvolutionWorkspace("Eight-child generation pass complete.");
          }
          return;
        }
        const admitted = decideEvolutionMutationAttempt(
          attempt,
          MUTATION_ATTEMPTS_PER_CELL,
          candidate,
          true,
        );
        if (admitted.kind !== "admit") {
          throw new Error("Admitted Evolution candidate lost its gate result");
        }
        const thumbnail = evolutionThumbnail(
          admitted.candidate.snapshot,
          admitted.candidate.nodeSeed,
          admitted.candidate.childOrdinal,
        );
        let release: () => void;
        try {
          release = pinCustomMeshAssets(admitted.candidate.resourceIds);
        } catch (error) {
          evolutionGenerating = false;
          evolutionBusy = false;
          ui.setMutationCellUnavailable(
            cell,
            error instanceof Error ? error.message : "Asset cache is busy",
          );
          syncEvolutionWorkspace("Generation paused by the custom-mesh cap.");
          return;
        }
        const added = lineage.addMutation(parentId, {
          encodedScene: encodeScene(snapshot),
          snapshot,
          thumbnail,
          seed: admitted.candidate.nodeSeed,
          profile: mutationEvolutionProfile(parent, result),
          resourceIds: admitted.candidate.resourceIds,
        });
        if (!added.added) {
          release();
          evolutionGenerating = false;
          evolutionBusy = false;
          ui.setMutationCellUnavailable(
            cell,
            `Lineage ${added.reason.replaceAll("-", " ")} reached`,
          );
          syncEvolutionWorkspace(
            "Lineage cap reached. Prune a branch or start a new root.",
          );
          return;
        }
        evolutionNodeReleases.set(added.node.id, release);
        mutationVisibleNodeIds[cell] = added.node.id;
        ui.setMutationCell(
          cell,
          added.node.thumbnail,
          MUTATION_THUMB_SIZE,
          admitted.candidate.profile.wildcard,
          `Load retained ${mutationNodeLabel(added.node, cell).toLowerCase()}`,
        );
      }
      cell += 1;
      attempt = 0;
      lastSurfaceRefusalNote = null;
      if (cell < MUTATION_CELLS) {
        requestAnimationFrame(step);
      } else {
        evolutionGenerating = false;
        evolutionBusy = false;
        syncEvolutionWorkspace("Eight-child generation pass complete.");
      }
    };
    requestAnimationFrame(step);
  }

  function requestEvolutionNode(nodeId: string): void {
    const workspace = evolutionWorkspace;
    if (
      !workspace ||
      evolutionComparison?.activeSlot !== null ||
      evolutionComparisonPending
    ) {
      return;
    }
    const sourceId = evolutionLineage?.currentId ?? null;
    const selectionTicket = ++evolutionSelectionTicket;
    evolutionBuildToken += 1;
    evolutionGenerating = false;
    evolutionBreeding = false;
    evolutionBusy = true;
    syncEvolutionWorkspace("Loading exact retained scene…");
    void workspace
      .select(nodeId, (node) =>
        loadSceneSnapshot(node.snapshot as SceneSnapshot, false),
      )
      .then((result) => {
        if (selectionTicket !== evolutionSelectionTicket) return;
        evolutionBusy = false;
        if (!result.selected) {
          if (result.reason === "superseded") {
            reconcileEvolutionDocument();
          }
          syncEvolutionWorkspace(
            result.reason === "superseded"
              ? "A newer lineage selection replaced that request."
              : "Retained scene was not loaded; selection stayed unchanged.",
          );
          return;
        }
        if (sourceId !== null) {
          const source = evolutionLineage?.node(sourceId);
          if (source?.childIds.includes(nodeId)) {
            evolutionChosenBranches.set(sourceId, nodeId);
          }
        }
        renderEvolutionNeighborhood();
        if (result.node.childIds.length === 0) buildMutationGrid();
      })
      .catch((error: unknown) => {
        if (selectionTicket !== evolutionSelectionTicket) return;
        console.warn("Evolution selection failed unexpectedly.", error);
        evolutionBusy = false;
        syncEvolutionWorkspace(
          "Retained scene was not loaded; selection stayed unchanged.",
        );
      });
  }

  function pickMutation(index: number): void {
    const nodeId = mutationVisibleNodeIds.at(index);
    if (nodeId) requestEvolutionNode(nodeId);
  }

  function comparisonFailureStatus(
    slot: EvolutionComparisonSlot,
    reason: "empty" | "missing" | "load-failed" | "superseded",
  ): string {
    switch (reason) {
      case "empty":
        return `${slot} is empty. Pin the selected node first.`;
      case "missing":
        return `${slot} is missing or was pruned. Pin the selected node to replace it.`;
      case "load-failed":
        return `${slot} was not displayed; the previous canvas and lineage selection are unchanged.`;
      case "superseded":
        return "A newer comparison request replaced that switch.";
    }
  }

  function requestEvolutionComparison(slot: EvolutionComparisonSlot): void {
    const comparison = evolutionComparison;
    const workspace = evolutionWorkspace;
    if (!comparison || !workspace || workspace.detached) return;
    evolutionCollectionPinTicket += 1;
    evolutionBuildToken += 1;
    evolutionGenerating = false;
    evolutionBreeding = false;
    evolutionBusy = true;
    evolutionComparisonPending = true;
    evolutionComparisonStatus = comparison.activeSlot
      ? `Full canvas remains ${comparison.activeSlot} while pinned ${slot} loads; lineage selection is unchanged.`
      : `The selected node remains on canvas while pinned ${slot} loads through the exact scene path.`;
    syncEvolutionWorkspace();
    void comparison
      .show(slot, (endpoint) =>
        loadSceneSnapshot(
          (endpoint.kind === "lineage"
            ? endpoint.node.snapshot
            : endpoint.snapshot) as SceneSnapshot,
          false,
          evolutionComparisonAnimate ? "morph" : "snap",
        ),
      )
      .then((result) => {
        if (!result.displayed && result.reason === "superseded") return;
        evolutionBusy = false;
        evolutionComparisonPending = false;
        if (!result.displayed) {
          if (result.reason === "pruned-after-load") {
            comparison.invalidateDisplay();
            workspace.noteOutsideEdit();
            evolutionComparisonStatus = `${slot} changed or was pruned while loading. The displayed scene is detached; start a new root or exit recovery.`;
            renderEvolutionNeighborhood();
            return;
          }
          evolutionComparisonStatus = comparisonFailureStatus(
            slot,
            result.reason,
          );
          syncEvolutionWorkspace();
          return;
        }
        evolutionComparisonStatus = `Displaying ${slot} for comparison only.`;
        renderEvolutionNeighborhood();
      })
      .catch((error: unknown) => {
        console.warn("Evolution comparison load failed unexpectedly.", error);
        evolutionBusy = false;
        evolutionComparisonPending = false;
        evolutionComparisonStatus = comparisonFailureStatus(
          slot,
          "load-failed",
        );
        syncEvolutionWorkspace();
      });
  }

  function restoreEvolutionSelection(
    clearAfter?: EvolutionComparisonSlot,
  ): void {
    const comparison = evolutionComparison;
    const workspace = evolutionWorkspace;
    const selected = evolutionLineage?.current() ?? null;
    if (!comparison || !workspace || !selected) return;
    if (comparison.activeSlot === null && !evolutionComparisonPending) {
      if (clearAfter) {
        comparison.clear(clearAfter);
        evolutionComparisonStatus = `${clearAfter} cleared.`;
        syncEvolutionWorkspace();
      }
      return;
    }
    evolutionBuildToken += 1;
    evolutionGenerating = false;
    evolutionBreeding = false;
    evolutionBusy = true;
    evolutionComparisonPending = true;
    evolutionComparisonStatus = `Full canvas remains ${comparison.activeSlot ?? "on its current scene"} while selected ${selected.id} is restored.`;
    syncEvolutionWorkspace();
    void comparison
      .restore(selected, (node) =>
        loadSceneSnapshot(
          node.snapshot as SceneSnapshot,
          false,
          evolutionComparisonAnimate ? "morph" : "snap",
        ),
      )
      .then((result) => {
        if (!result.restored && result.reason === "superseded") return;
        evolutionBusy = false;
        evolutionComparisonPending = false;
        if (clearAfter) comparison.clear(clearAfter);
        if (result.restored) {
          workspace.noteSelectionDisplayed();
          evolutionComparisonStatus = clearAfter
            ? `${clearAfter} cleared; selected ${selected.id} restored.`
            : `Comparison ended; selected ${selected.id} restored.`;
        } else {
          workspace.noteOutsideEdit();
          evolutionComparisonStatus =
            "Selected node could not be restored. The displayed scene is detached; start a new root to continue.";
        }
        renderEvolutionNeighborhood();
      })
      .catch((error: unknown) => {
        console.warn("Evolution restore failed unexpectedly.", error);
        evolutionBusy = false;
        evolutionComparisonPending = false;
        if (clearAfter) comparison.clear(clearAfter);
        workspace.noteOutsideEdit();
        evolutionComparisonStatus =
          "Selected node could not be restored. The displayed scene is detached; start a new root to continue.";
        renderEvolutionNeighborhood();
      });
  }

  function collectionEvolutionLabel(createdAt: number): string {
    return `Saved ${new Date(createdAt).toLocaleString()}`;
  }

  async function pinEvolutionCollectionScene(
    slot: EvolutionComparisonSlot,
    collectionId: string,
  ): Promise<void> {
    const comparison = evolutionComparison;
    const workspace = evolutionWorkspace;
    const entry = collection
      .all()
      .find((candidate) => candidate.id === collectionId);
    if (
      !comparison ||
      !workspace ||
      workspace.detached ||
      comparison.activeSlot !== null ||
      evolutionComparisonPending ||
      evolutionBusy ||
      !entry
    ) {
      return;
    }
    const ticket = ++evolutionCollectionPinTicket;
    const authorityId = `collection-authority-${String(evolutionExternalAuthorityCounter++)}`;
    const label = collectionEvolutionLabel(entry.createdAt);
    evolutionBusy = true;
    evolutionComparisonStatus = `Acquiring ${label} as exact endpoint ${slot}…`;
    syncEvolutionWorkspace();
    const result = await acquireEvolutionCollectionParent(
      { encoded: entry.encoded },
      { authorityId, label },
      {
        pin: (resourceIds) => pinCustomMeshAssets(resourceIds),
        hydrate: async (resourceIds) => {
          if (resourceIds.length > 0) {
            await hydrateCustomMeshIds(resourceIds, assetStore());
          }
        },
      },
    );
    if (
      ticket !== evolutionCollectionPinTicket ||
      comparison !== evolutionComparison ||
      workspace !== evolutionWorkspace
    ) {
      if (result.acquired) result.parent.release();
      return;
    }
    evolutionBusy = false;
    if (!result.acquired) {
      evolutionComparisonStatus = `Collection endpoint ${slot} was not acquired: ${result.detail}.`;
      syncEvolutionWorkspace();
      return;
    }
    evolutionExternalReleases.set(authorityId, result.parent.release);
    try {
      comparison.pinExternal(slot, result.parent.endpoint);
    } catch (error) {
      releaseEvolutionExternalAuthority(authorityId);
      evolutionComparisonStatus = `Collection endpoint ${slot} was not pinned: ${
        error instanceof Error ? error.message : "invalid authority"
      }.`;
      syncEvolutionWorkspace();
      return;
    }
    evolutionComparisonStatus = `${slot} pinned to ${label}; the Collection entry may now change without altering this exact authority.`;
    evolutionBreedStatus =
      "Choose which pinned endpoint is primary, then breed a quality-gated child.";
    syncEvolutionWorkspace();
  }

  function crossoverRejectionNote(
    result: Exclude<
      ReturnType<typeof createEvolutionCrossoverCandidate>,
      { readonly accepted: true }
    >,
  ): string {
    if (result.rejection.reason === "preflight-refusal") {
      return result.rejection.refusal.detail;
    }
    const last = result.rejection.attempts.at(-1);
    if (!last) return "all deterministic attempts were rejected";
    switch (last.reason) {
      case "kernel-refusal":
        return last.refusal.detail;
      case "quality-below-threshold":
        return "all deterministic attempts fell below the strict quality threshold";
      case "quality-error":
        return last.detail;
      case "surface-incompatible":
        return (
          last.eligibility.note ??
          "all deterministic attempts lacked a supported Surface route"
        );
    }
  }

  /** Reconstruct the next admitted ordinal from bounded graph provenance when
   * an inactive pair has fallen out of the recent-pair cache. Failed attempts
   * remain cached for the most recent graph-cap pairs. */
  function retainedEvolutionCrossoverOrdinalFloor(
    lineage: EvolutionLineage,
    primaryDigest: SceneContentDigest,
    secondaryDigest: SceneContentDigest,
  ): number {
    let floor = 0;
    for (const node of lineage.all()) {
      if (node.kind !== "crossover") continue;
      const [primary, secondary] = node.geneticParents;
      const ordinal = node.profile.childOrdinal;
      if (
        primary?.contentDigest === primaryDigest &&
        secondary?.contentDigest === secondaryDigest &&
        typeof ordinal === "number" &&
        Number.isSafeInteger(ordinal) &&
        ordinal >= 0
      ) {
        floor = Math.max(floor, ordinal + 1);
      }
    }
    return floor;
  }

  function requestEvolutionBreed(primarySlot: EvolutionComparisonSlot): void {
    const comparison = evolutionComparison;
    const lineage = evolutionLineage;
    const workspace = evolutionWorkspace;
    const selected = lineage?.current() ?? null;
    const parentsBySlot = availableEvolutionParents();
    if (
      !comparison ||
      !lineage ||
      !workspace ||
      !selected ||
      !parentsBySlot ||
      workspace.detached ||
      comparison.activeSlot !== null ||
      evolutionComparisonPending ||
      evolutionBusy ||
      !evolutionBreedAvailability().ready
    ) {
      return;
    }
    const primary = primarySlot === "A" ? parentsBySlot[0] : parentsBySlot[1];
    const secondary = primarySlot === "A" ? parentsBySlot[1] : parentsBySlot[0];
    const primaryDigest = evolutionEndpointDigest(primary);
    const secondaryDigest = evolutionEndpointDigest(secondary);
    const childOrdinal = reserveEvolutionCrossoverOrdinal(
      evolutionNextCrossoverOrdinal,
      primaryDigest,
      secondaryDigest,
      lineage.nodeCap,
      retainedEvolutionCrossoverOrdinalFloor(
        lineage,
        primaryDigest,
        secondaryDigest,
      ),
    );
    const root = lineage.rootId ? lineage.node(lineage.rootId) : null;
    if (!root) return;
    const nodeSeed = deriveCrossoverSeed32([
      "evolution-breed-session-v1",
      root.seed,
      primaryDigest,
      secondaryDigest,
      childOrdinal,
    ]);
    const token = ++evolutionBuildToken;
    evolutionBreeding = true;
    evolutionBusy = true;
    evolutionBreedStatus = `Breeding ${primarySlot} primary with ${primarySlot === "A" ? "B" : "A"} secondary through deterministic quality gates…`;
    syncEvolutionWorkspace();
    requestAnimationFrame(() => {
      const currentParents = availableEvolutionParents();
      if (
        token !== evolutionBuildToken ||
        !evolutionBreeding ||
        !currentParents ||
        !sameEvolutionEndpoint(
          primary,
          primarySlot === "A" ? currentParents[0] : currentParents[1],
        ) ||
        !sameEvolutionEndpoint(
          secondary,
          primarySlot === "A" ? currentParents[1] : currentParents[0],
        )
      ) {
        return;
      }
      const availableResourceIds = new Set([
        ...evolutionEndpointResources(primary),
        ...evolutionEndpointResources(secondary),
      ]);
      const result = createEvolutionCrossoverCandidate(
        evolutionCrossoverParent(primary),
        evolutionCrossoverParent(secondary),
        {
          algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
          nodeSeed,
          childOrdinal,
          surfaceRequired: evolutionSurfaceConstraintEnabled,
        },
        { availableResourceIds },
      );
      if (token !== evolutionBuildToken) return;
      if (!result.accepted) {
        evolutionBreeding = false;
        evolutionBusy = false;
        evolutionBreedStatus = `Breed refused: ${crossoverRejectionNote(result)}.`;
        syncEvolutionWorkspace();
        return;
      }
      const candidate = result.candidate;
      const snapshot = candidate.snapshot as unknown as SceneSnapshot;
      let release: () => void;
      try {
        release = pinCustomMeshAssets(candidate.resourceIds);
      } catch (error) {
        evolutionBreeding = false;
        evolutionBusy = false;
        evolutionBreedStatus = `Breed paused by the custom-mesh cap: ${
          error instanceof Error ? error.message : "asset cache is busy"
        }.`;
        syncEvolutionWorkspace();
        return;
      }
      let added: ReturnType<EvolutionLineage["addCrossover"]>;
      try {
        const graphParent = (
          endpoint: EvolutionComparisonEndpoint,
        ): Parameters<EvolutionLineage["addCrossover"]>[0][number] =>
          endpoint.kind === "lineage"
            ? { kind: "lineage", nodeId: endpoint.nodeId }
            : {
                kind: "external",
                contentDigest: endpoint.contentDigest,
              };
        const graphParents: Parameters<EvolutionLineage["addCrossover"]>[0] = [
          graphParent(primary),
          graphParent(secondary),
        ];
        added = lineage.addCrossover(
          graphParents,
          {
            encodedScene: encodeScene(snapshot),
            snapshot,
            thumbnail: evolutionThumbnail(
              candidate.snapshot,
              nodeSeed,
              `breed:${String(childOrdinal)}`,
            ),
            seed: nodeSeed,
            profile: {
              algorithm: CROSSOVER_ALGORITHM_VERSION,
              ...candidate.profile,
            },
            resourceIds: candidate.resourceIds,
          },
          primary.kind === "external" && secondary.kind === "external"
            ? { navigationAnchorId: selected.id }
            : {},
        );
      } catch (error) {
        release();
        evolutionBreeding = false;
        evolutionBusy = false;
        evolutionBreedStatus = `Breed was not retained: ${
          error instanceof Error ? error.message : "invalid lineage state"
        }.`;
        syncEvolutionWorkspace();
        return;
      }
      if (!added.added) {
        release();
        evolutionBreeding = false;
        evolutionBusy = false;
        evolutionBreedStatus = `Breed was not retained: lineage ${added.reason.replaceAll("-", " ")} reached.`;
        syncEvolutionWorkspace();
        return;
      }
      evolutionNodeReleases.set(added.node.id, release);
      evolutionBreeding = false;
      evolutionBusy = false;
      evolutionBreedStatus = `Created ${added.node.id} from ordered ${primarySlot}/${primarySlot === "A" ? "B" : "A"} parents.`;
      requestEvolutionNode(added.node.id);
    });
  }

  reconcileEvolutionDocument = (): void => {
    const workspace = evolutionWorkspace;
    if (!workspace) return;
    evolutionCollectionPinTicket += 1;
    evolutionBuildToken += 1;
    evolutionGenerating = false;
    evolutionBreeding = false;
    evolutionBusy = false;
    if (evolutionComparisonPending) {
      // An outside document edit wins over a comparison load that is still
      // hydrating. Cancel both independent tickets so a late target cannot
      // land after this reconciliation and become an undisclosed override.
      sceneLoadTicket += 1;
      pendingSceneLoadRelease?.();
      evolutionComparison?.cancelPending();
      evolutionComparisonPending = false;
    }
    const activeComparison = evolutionComparison?.active();
    if (activeComparison) {
      if (
        activeComparison.pin.state === "available" &&
        evolutionComparisonEndpointMatchesSnapshot(
          activeComparison.pin.endpoint,
          currentDocument(),
        )
      ) {
        if (ui.mutationsOpen()) renderEvolutionNeighborhood();
        return;
      }
      evolutionComparison?.invalidateDisplay();
      workspace.noteOutsideEdit();
      evolutionComparisonStatus =
        "Comparison ended because the displayed scene changed outside A/B. The lineage selection stayed unchanged and is now detached.";
      if (ui.mutationsOpen()) renderEvolutionNeighborhood();
      return;
    }
    try {
      workspace.reconcile(evolutionSceneContentDigest(currentDocument()));
    } catch {
      workspace.noteOutsideEdit();
    }
    if (ui.mutationsOpen()) renderEvolutionNeighborhood();
  };

  // The one place control-spec.ts's declared effects meet the app's real
  // capabilities: scene pushes, render-session forwards, and the refreshers.
  // The arrows only fire at input time — well after boot — so forwarding to
  // the flame/solid RenderSessions (declared above) is safe.
  const controlEffects: ControlEffects = {
    scene,
    postFlame: (command) => flameSession.post(command),
    postVoxel: (command) => solidSession.post(command),
    activeRendererAcceptsSymmetryEdit: () => {
      const documentNonFlat = systemIsNonFlat(state);
      if (state.renderMode === "flame") {
        return activeFlameNonFlat === documentNonFlat;
      }
      if (state.renderMode === "solid") {
        return activeSolidNonFlat === documentNonFlat;
      }
      return true;
    },
    presentSharedFlameFrame: () => {
      if (!flameShared) return false;
      presentSharedFrame();
      return true;
    },
    regenerateIfAutoUpdate: () => {
      markLandedPointCloudStale();
      if (state.autoUpdate) regenScheduler.schedule();
    },
    regenerateSubjectFitIfAutoUpdate: () => {
      markLandedPointCloudStale();
      if (state.autoUpdate) {
        // The discrete subject edits (enable, family, finite stance) replace
        // the cloud's subject wholesale — the object is somewhere else, so
        // the landing fit frames it (the preset-load rule, one edit class
        // over). A J/moduli slider tick deliberately does NOT: the object
        // deforms in place and the fit would fight the authoring hand.
        subjectFitPending = true;
        regenScheduler.schedule();
      }
    },
    resumePointAutoUpdate: () => {
      if (state.autoUpdate && !landedPointTilingMatchesAuthored) {
        regenScheduler.schedule();
      }
    },
    syncPointBalloonEcho: (enabled) => {
      scene.setBalloonEchoEnabled(enabled);
    },
    refreshSurfaceEligibility,
    recolor,
    applyFourDColor,
    restartSolidRender: () => solidSession.enter(),
    applySolidTilingEdit: () => {
      if (state.renderMode !== "solid") return;
      // Symmetry may have authored a dimensional transition while the active
      // session deliberately keeps its entry worker/frame. A later tiling or
      // Balloon edit cannot retarget that worker; keep the same adjacent
      // re-entry contract until regenerated Points establishes the new view.
      if (activeSolidNonFlat !== systemIsNonFlat(state)) return;
      if (activeSolidNonFlat) {
        if (activeSolidSeed !== null) solidSeedOverride = activeSolidSeed;
        retainSolidGeometryFrameOnNextEntry = true;
        solidSession.enter();
      } else {
        syncSolidTiling();
      }
    },
    syncSolidTiling,
    refreshClipNotes: syncClipNotes,
    restartFlameRender: () => {
      flameGpuFallbackHeldReason = null;
      flameSession.enter();
    },
    restartFlameTilingRender: () => {
      if (state.renderMode !== "flame") return;
      if (activeFlameSeed !== null) flameSeedOverride = activeFlameSeed;
      retainFlameTilingDisclosureOnNextEntry = true;
      flameSession.enter();
    },
    setSurfaceLatticeScale: (cellScale) => {
      surfaceComputeRenderer?.setLatticeScale(cellScale);
      scene.setSurfaceLatticeScale(cellScale);
    },
    restartSurfaceRender: () => {
      if (surfaceActive()) {
        syncSurfaceSettleSamples();
        enterSurfaceSession();
      }
    },
    // The refreshUi chokepoint owns every consequence of a block edit: the
    // Flame/Solid refusal and flame-backdrop placeholder
    // (syncSphereInversionModes), the Surface restart keyed on the block's
    // authored JSON (syncSphereInversionSurfaceSession, a no-op when nothing
    // changed), and the transform editor's dormant-material notes.
    syncSphereInversion: () => refreshUi(),
    syncMengerTwist: () => refreshUi(),
    syncSphairahedron: () => refreshUi(),
    applyBackground: applyBackgroundNow,
    trackAutoBackground,
    cancelBalloonSweep: () => {
      balloonSweepStartMs = null;
    },
  };
  scene.onFlameImageLost = () => {
    // Glass lost its WebGPU device too and has to trace the picture again.
    if (glassFlight) glassSession.enter();
    // Flame's session still has it, as after a move of the exposure slider.
    else if (!controlEffects.presentSharedFlameFrame())
      flameSession.post({
        type: "setExposure",
        exposure: state.flame.exposure,
      });
  };

  /**
   * Resolve the Hybrid schedule picker's source value to the transform list
   * system B will be stripped from: `"preset:<key>"` through the preset
   * factories (validated against PRESET_NAMES — the picker's options are
   * cloned from the preset menu, but the value is still a DOM string), or
   * `"saved:<id>"` through the collection entry's encoded document. `null`
   * for anything unresolvable (a deleted entry, a corrupt encoded string)
   * — the caller discloses and snaps the picker back.
   */
  function resolveScheduleSourceTransforms(source: string): Transform[] | null {
    if (source.startsWith("preset:")) {
      const key = source.slice("preset:".length);
      if (!(PRESET_NAMES as string[]).includes(key)) return null;
      return presetTransforms(key as Preset);
    }
    if (source.startsWith("saved:")) {
      const id = source.slice("saved:".length);
      const entry = collection.all().find((e) => e.id === id);
      if (!entry) return null;
      return decodeScene(entry.encoded)?.transforms ?? null;
    }
    return null;
  }

  /**
   * The Xaos "Add system as isolated block" picker's own resolver:
   * `"__duplicate"` (the CURRENT system — `appendXaosBlock` conjugates its
   * own copy apart, so handing back the live array is safe) on top of
   * {@link resolveScheduleSourceTransforms}'s `preset:`/`saved:` cases,
   * which this picker's Presets/Saved-scenes groups share verbatim
   * (ui.ts's own clone of the same option list).
   */
  function resolveXaosSourceTransforms(source: string): Transform[] | null {
    if (source === "__duplicate") return state.transforms;
    return resolveScheduleSourceTransforms(source);
  }

  let xaosAddTicket = 0;
  let pendingXaosSourceRelease: (() => void) | null = null;

  async function addXaosBlockFromSource(
    source: string,
    balanceWeights: boolean,
  ): Promise<void> {
    const ticket = ++xaosAddTicket;
    pendingXaosSourceRelease?.();
    pendingXaosSourceRelease = null;
    const baseline = encodeScene(toSnapshot(state));
    let releaseSource = (): void => undefined;
    let incoming: Transform[] | null;
    if (source.startsWith("saved:")) {
      const id = source.slice("saved:".length);
      const entry = collection.all().find((candidate) => candidate.id === id);
      const snapshot = entry ? decodeScene(entry.encoded) : null;
      if (!snapshot) {
        ui.flashToast(
          "That source could not be read as a system to add — nothing appended.",
        );
        ui.resetXaosAddSource();
        return;
      }
      const ids = sceneCustomMeshIds({
        ...snapshot,
        finalTransform: undefined,
        schedule: undefined,
        shapeTrap: undefined,
        tiling: undefined,
      });
      try {
        const releasePinnedSource = pinCustomMeshAssets(ids);
        let sourcePinned = true;
        releaseSource = () => {
          if (!sourcePinned) return;
          sourcePinned = false;
          releasePinnedSource();
          if (pendingXaosSourceRelease === releaseSource) {
            pendingXaosSourceRelease = null;
          }
        };
        pendingXaosSourceRelease = releaseSource;
      } catch (error) {
        ui.flashToast(
          `System not appended: ${
            error instanceof Error ? error.message : "asset cache is busy"
          }`,
        );
        return;
      }
      try {
        if (ids.length > 0) await hydrateCustomMeshIds(ids, assetStore());
      } catch (error) {
        ui.flashToast(
          `System not appended: ${
            error instanceof Error ? error.message : "local mesh asset failed"
          }`,
        );
        releaseSource();
        return;
      }
      if (ticket !== xaosAddTicket) {
        releaseSource();
        return;
      }
      if (encodeScene(toSnapshot(state)) !== baseline) {
        releaseSource();
        ui.flashToast("Scene changed while the saved system was loading");
        return;
      }
      incoming = snapshot.transforms;
    } else {
      incoming = resolveXaosSourceTransforms(source);
    }
    try {
      if (!incoming || incoming.length === 0) {
        ui.flashToast(
          "That source could not be read as a system to add — nothing appended.",
        );
        ui.resetXaosAddSource();
        return;
      }
      const offsetX = computeXaosBlockOffset(state.transforms, incoming);
      const result = appendXaosBlock(
        state.transforms,
        incoming,
        offsetX,
        balanceWeights,
      );
      if ("refused" in result) {
        ui.flashToast(result.refused);
        ui.resetXaosAddSource();
        return;
      }
      const candidate = setTransforms(state, result.transforms);
      try {
        assertSceneCustomMeshBudget(toSnapshot(candidate));
      } catch (error) {
        ui.flashToast(
          error instanceof Error
            ? error.message
            : "The combined system exceeds the local mesh limit",
        );
        return;
      }
      switchRenderMode("points");
      applyEdit(() => {
        state = candidate;
      }, "always");
      ui.resetXaosAddSource();
    } finally {
      releaseSource();
    }
  }

  /**
   * Install `transforms` as system B — the one edit both the picker and the
   * snapshot button funnel through: keep the current block's depth (a
   * source swap should not also move the depth slider) or start at 1 for a
   * fresh block, strip through setSchedule, and DISCLOSE the strip when it
   * actually dropped shape (the schedule's document rule is affine-only;
   * variations, live 4D blocks and chaos rows do not ride it — cosmetic
   * fields are dropped silently, they never shaped geometry).
   */
  function installSchedule(transforms: Transform[]): void {
    const losesShape = transforms.some(
      (t) =>
        (t.variations?.some((v) => v.weight !== 0) ?? false) ||
        !isFlatTransform(t) ||
        chaosRowIsNonTrivial(t.chaos, transforms.length),
    );
    const depth = state.schedule?.depth ?? 1;
    applyDiscreteTransformEdit(() => {
      state = setSchedule(state, { transforms, depth });
    }, true);
    // A schedule edit is a plot-stage change the generated Flame backdrop
    // must follow even when Points' Auto-update is off (the pane keeps the
    // stale cloud while the replacement backdrop renders).
    trackAutoBackground();
    if (losesShape) {
      ui.flashToast(
        "System B keeps only the source's affine part — its variations, 4D parts or chaos rows don't ride the schedule.",
      );
    }
  }

  /** Keep the Hybrid schedule picker's AND the Xaos "Add system as
   * isolated block" picker's Saved scenes groups tracking the collection
   * — called at boot and after every collection mutation (save, delete,
   * import), never per updateLabels tick (see ui.setScheduleSavedScenes /
   * ui.setXaosAddSourceSavedScenes). One entries list, two independent
   * pickers. */
  function refreshScheduleSavedScenes(): void {
    const entries = collection
      .all()
      .map((e) => ({ id: e.id, createdAt: e.createdAt }));
    ui.setScheduleSavedScenes(entries);
    ui.setXaosAddSourceSavedScenes(entries);
  }

  /** The one explicit Collection-promotion path, shared by the panel action
   * and Evolution Lab's selected-node action. Lineage navigation/generation
   * never calls it implicitly. */
  function saveDocumentToCollection(
    encoded = encodeScene(currentDocument()),
  ): void {
    const gapMode = thumbnailGapMode();
    stopCollectionPlaybackForMutation();
    const entry = collection.add(
      encoded,
      captureCurrentThumbnail(),
      state.renderMode === "points" ? undefined : state.renderMode,
      state.renderMode === "solid" ? sampledSolidStatus : undefined,
    );
    if (gapMode) {
      notePendingThumbnailPatch("collection", entry.id, gapMode, encoded);
    }
    ui.setCollectionCount(collection.size);
    refreshScheduleSavedScenes();
    ui.flashToast("Saved to collection");
  }

  // Every simple scalar control (slider/select/checkbox bound to one state
  // field) shares the one pipeline in onScalarControl below, driven by
  // control-spec.ts's SCALAR_CONTROLS table. Its `view` guard replaces the
  // old per-handler viewIs4D checks — belt-and-braces for controls whose row
  // is hidden in the other view (color mode/contrast, depth style, the 4D
  // color/fade — symmetry left the guarded set once 4D gained its own
  // kaleidoscope, live in both views), so a stray event can't mutate a
  // concern that isn't even on screen. Everything that edits the system,
  // loads a preset/ Surprise-Me system, or selects a transform stays a
  // bespoke handler and is UNGUARDED: the single editor and transform list
  // are live for a non-flat system exactly like a flat one.
  // The scene description's share text: composed fresh on open and per
  // reroll from the LIVE state (describe.ts's pure derivation), then
  // optionally extended with the scene link. The seed is a fresh random
  // draw per open/reroll — the reroll's whole point is a new phrasing, and
  // describeScene is deterministic in its seed, so the same seed always
  // re-yields the same text within a session.
  let describeSeed = 0;
  let describeIncludeLink = false;

  /**
   * A link to what is on screen. Built from CURRENT state rather than read off
   * location.hash, which the autosave only writes on its 300ms debounce (so it
   * can lag a just-made edit). origin + pathname drops any existing hash/query.
   * currentDocument() includes camera + non-flat FourDPose: the link opens
   * framed exactly as the sender sees it. It asks for the renderer on screen
   * when the user wants that, and otherwise opens in Points.
   */
  const linkToScreen = (): { url: string; renderMode: RenderMode } => {
    const renderMode = linkRenderer ? rendererShown() : "points";
    const link = encodeLink({ scene: currentDocument(), renderMode });
    return {
      url: `${location.origin}${location.pathname}#${link}`,
      renderMode,
    };
  };
  // The optional link is the SAME one Copy link makes, but a
  // multi-kilobyte #v1= hash is far past what a microblog post can carry,
  // so it SHORTENS through da.gd (shorten-url.ts; is.gd and v.gd refuse
  // this domain outright — one shared backend, one blocklist, measured).
  // The link is HELD
  // ONCE per dialog session: the describe modal blocks every scene edit,
  // so the pose at hold time is the scene being posted, and the only thing
  // that moves behind the modal is automatic motion — a moving destination
  // must not churn the link (or re-ask the shortener) under the user's
  // composing. The hold carries its own short link once the service
  // answers (rerolls then recompose instantly, same URL), a pending flag
  // so overlapping recomposes never double-ask, and the swap lands only
  // when the user has not edited the textarea meanwhile — their edits beat
  // our refinement, the stale-but-honest rule thumbnail-patch.ts carries.
  let describeLinkHold: {
    long: string;
    renderMode: RenderMode;
    short: string | null;
    pending: boolean;
  } | null = null;
  let describeLastDescription = "";
  let describeLastWritten = "";
  const refreshDescribeText = () => {
    const description = describeScene({
      state,
      nonFlat: displayedIsNonFlat(state),
      renderMode: state.renderMode,
      paletteName: (control, id) => ui.paletteNameFor(control, id),
      rng: mulberry32(describeSeed),
    });
    describeLastDescription = description;
    // The link is refused for mesh scenes exactly as Copy link refuses
    // them (the checkbox is disabled there; this guard keeps a stale
    // checked state from shipping one anyway).
    const withLink =
      describeIncludeLink && !sceneHasCustomMeshes(currentDocument());
    if (!withLink) {
      describeLinkHold = null;
      describeLastWritten = description;
      ui.setDescribeText(description);
      return;
    }
    if (describeLinkHold === null) {
      const { url, renderMode } = linkToScreen();
      describeLinkHold = { long: url, renderMode, short: null, pending: false };
    }
    const hold = describeLinkHold;
    const note = (): string | undefined => {
      const facts = [
        hold.renderMode === "points"
          ? null
          : `opens in ${RENDERER_NAMES[hold.renderMode]}`,
        hold.short ? "shortened via da.gd" : null,
      ].filter((fact) => fact !== null);
      return facts.length > 0 ? `link ${facts.join(", ")}` : undefined;
    };
    const text = `${description}\n\n${hold.short ?? hold.long}`;
    describeLastWritten = text;
    ui.setDescribeText(text, note());
    if (hold.short === null && !hold.pending) {
      hold.pending = true;
      void shortenUrl(hold.long).then((outcome) => {
        hold.pending = false;
        if (!outcome.ok) return; // keep the full link for this hold
        hold.short = outcome.shortUrl;
        // The swap lands only if the box is still on, this hold is still
        // the dialog's, and the user has not edited the textarea.
        if (
          !describeIncludeLink ||
          describeLinkHold !== hold ||
          ui.describeTextValue() !== describeLastWritten
        ) {
          return;
        }
        const swapped = `${describeLastDescription}\n\n${hold.short}`;
        describeLastWritten = swapped;
        ui.setDescribeText(swapped, note());
      });
    }
  };

  ui.bind({
    onAdd: () => {
      applyDiscreteTransformEdit(() => {
        state = addTransform(state);
      });
    },
    onAddEmitter: (kind) => {
      applyDiscreteTransformEdit(() => {
        state = addTransform(state);
        const index = state.transforms.length - 1;
        state = setTransformEmitter(
          state,
          index,
          kind === "custom"
            ? defaultAuthoredShape()
            : bundledEmitterShape(kind),
        );
        state = selectTransform(state, index);
      });
    },
    onRemove: () => {
      applyDiscreteTransformEdit(() => {
        state = removeTransform(state);
      });
    },
    onUndo: () => editSession.undo(),
    onRedo: () => editSession.redo(),
    onPreset: (preset) => {
      switchRenderMode("points");
      applyEdit(() => {
        // The whole document edit is presetLoadState's (preset-load.ts):
        // the one definition the preset menu's morph marks judge too.
        state = presetLoadState(state, preset);
      }, "always");
      // The tumbling scaffold (Show guides toggles it with the grid/axes) —
      // the polytope presets carry one (see PRESET_SCAFFOLDS); every other
      // preset (flat or non-flat) clears whatever the previous one left.
      // (The camera auto-fit rides the generation request — see applyEdit.)
      // The tumbling scaffold (Show guides toggles it with the grid/axes) —
      // the polytope presets carry one (see PRESET_SCAFFOLDS); every other
      // preset (flat or non-flat) clears whatever the previous one left.
      // (The camera auto-fit rides the generation request — see applyEdit.)
      // The slot's authority lives in refreshSubjectGuides: a subject
      // block's own construction edges replace the preset's wireframe (the
      // block IS the subject that wireframe illustrated), and the preset's
      // shows again when the block leaves — so the preset's edges are
      // remembered here and the sync decides.
      presetScaffoldEdges = PRESET_SCAFFOLDS[preset]?.() ?? null;
      refreshSubjectGuides();
      // A preset authored for a specific renderer (the Flame optgroup)
      // arms its render-mode hint AFTER applyEdit (which clears it); the
      // arriving cloud consumes it — see applyCloudResult — so the showcase
      // preset actually shows up in the renderer its menu group promises.
      loadHints.armMode(PRESET_RENDER_HINTS[preset] ?? null);
      // The saved view a preset is composed at (PRESET_VIEWS) replaces the
      // arrival's auto-fit, and lands with the cloud for the same reason the
      // mode hint does: its 4D slice normalizes against that cloud's bounds.
      loadHints.armView(PRESET_VIEWS[preset] ?? null);
    },
    // The Hybrid schedule trio. Installs go through setSchedule (which
    // strips to the affine part and clamps depth), as ordinary undoable
    // document edits; the picker's own display re-syncs from the document
    // in refreshUi/updateLabels, so a failed resolve just snaps back.
    onScheduleSource: (source) => {
      if (source === "__installed") return; // re-picking the sentinel: no-op.
      if (source === "") {
        applyDiscreteTransformEdit(() => {
          state = setSchedule(state, null);
        }, true);
        // Clearing the post-word changes the plot order the generated Flame
        // backdrop follows; track it like the install path.
        trackAutoBackground();
        return;
      }
      const transforms = resolveScheduleSourceTransforms(source);
      if (!transforms || transforms.length === 0) {
        ui.flashToast(
          "That source could not be read as a system B — nothing installed.",
        );
        refreshUi();
        return;
      }
      installSchedule(transforms);
    },
    onScheduleSnapshot: () => {
      installSchedule(state.transforms);
    },
    // The sphairahedron J picker's authoring action: resolve the block,
    // pick the deterministic inversion sphere, author it — an ordinary
    // undoable document edit ("always": the construction's framing ball
    // moves with J, so the camera should re-fit; the Surface restart rides
    // the block-JSON comparison). A picker refusal is a toast, nothing
    // authored.
    onSphairahedronPick: () => {
      if (!state.sphairahedron) return;
      const inversion = authoredPickerInversion(state.sphairahedron);
      if (!inversion) {
        ui.flashToast(
          "No bounded inversion sphere found for this construction — the sphere stays as authored.",
        );
        return;
      }
      applyEdit(() => {
        state = setSphairahedron(state, {
          ...state.sphairahedron!,
          inversion,
        });
      }, "always");
    },
    // The per-face finish select's authoring action: the write rule strips
    // classic-valued fields (Classic clears the entry outright, trailing
    // nulls trimmed, the field dropped when every entry is null) — an
    // ordinary undoable document edit. The Surface restart rides the
    // block-JSON comparison; the construction itself never moves, so the
    // deterministic regen "auto" asks for is harmless and keeps the panel
    // path identical to every other block edit.
    onSphairahedronFaceFinish: (face, finish) => {
      if (!state.sphairahedron) return;
      applyEdit(() => {
        state = setSphairahedron(
          state,
          withSphairahedronFaceFinish(state.sphairahedron!, face, finish),
        );
      }, "auto");
    },
    onScheduleDepth: (depth, phase) => {
      if (phase === "commit") {
        commitTransformEdit("schedule");
        return;
      }
      if (!state.schedule) {
        // Depth is a property OF the post-word; without a B there is
        // nothing for it to mean — snap the slider back to 0.
        refreshUi();
        return;
      }
      applyTransformInput(
        "schedule",
        () => {
          state = setScheduleDepth(state, depth);
        },
        () => ui.updateLabels(state),
      );
      // The depth slider is live like the tiling controls: the debounce
      // collapses the per-input requests into one backdrop render.
      trackAutoBackground();
    },
    // The depth lift (depth-lift.ts): a geometry edit on the scheduled
    // hybrid's discipline — live document authoring per input, one active-
    // renderer settle at commit. A nonzero w is 4D content, so the
    // classifier's flatness comparison routes a 3D<->4D crossing.
    onDepthLift: (amounts, phase) => {
      if (phase === "commit") {
        commitTransformEdit("depthLift");
        return;
      }
      applyTransformInput(
        "depthLift",
        () => {
          state = setDepthLift(state, amounts);
        },
        () => ui.updateLabels(state),
      );
      trackAutoBackground();
    },
    // The Xaos construction gesture: resolve the picked source, measure
    // both systems' extent to seat the new block apart
    // (computeXaosBlockOffset), then append with block-structured chaos
    // rows (appendXaosBlock) — "always" like a preset load, since a
    // successful add changes the visible extent enough that the camera
    // should re-frame, and undo should restore the pre-gesture pose.
    onXaosAddBlock: (source, balanceWeights) => {
      if (source === "") {
        ui.flashToast("Choose a system to add first.");
        return;
      }
      void addXaosBlockFromSource(source, balanceWeights);
    },
    onXaosCell: (fromIndex, toIndex, value) => {
      applyDiscreteTransformEdit(() => {
        state = setChaosCell(state, fromIndex, toIndex, value);
      }, true);
    },
    onXaosLeak: (blockA, blockB, leak, phase) => {
      if (phase === "commit") {
        commitTransformEdit("xaos");
        ui.renderXaosSection(state.transforms);
        return;
      }
      applyTransformInput(
        "xaos",
        () => {
          state = setChaosLeak(state, blockA, blockB, leak);
        },
        () => {},
      );
    },
    // A manual press is a manual replace-load, so applyEdit (inside) also
    // ends a running drift show — the show's own legs take the same path
    // with a longer morph (see driftPolicy's launchLeg).
    onSurprise: () => rollSurpriseSystem(),
    // Evolution Lab: the old mutation entry point now opens a retained,
    // bounded neighborhood. Exact-node navigation still funnels through the
    // normal async replace-load transaction above.
    onOpenMutations: () => {
      // The Lab mutates the transform system, which a sphere-inversion block
      // replaces as the subject: every cell would show the same sample.
      if (state.sphereInversion) {
        ui.flashToast(
          "Evolution Lab is not available for a sphere-inversion scene: it mutates the transform system the scene replaces",
        );
        return;
      }
      stopShows({ notify: true });
      // The workspace root owns one exact saved view. Land any directed view
      // glide before capturing it; merely pausing ambient orbit/tumble would
      // otherwise let these already-active tweens keep moving underneath the
      // selected root after the Lab opened.
      cameraTween.finish();
      const fourDGlideLanded = fourDTween.active;
      fourDTween.finish();
      if (fourDGlideLanded) applyFourDPose(fourDView.pose());
      scene.applyCamera(orbit);
      evolutionModalOpen = true;
      ui.openMutations();
      if (!evolutionLineage) {
        if (!createOrResetEvolutionRoot()) {
          ui.closeMutations();
          return;
        }
      } else {
        reconcileEvolutionDocument();
      }
      renderEvolutionNeighborhood();
      const current = evolutionLineage?.current();
      if (
        current &&
        current.childIds.length === 0 &&
        evolutionWorkspace?.detached === false
      ) {
        buildMutationGrid();
      }
    },
    onMutationPick: (index) => pickMutation(index),
    onMutateAgain: () => buildMutationGrid(),
    onEvolutionBack: () => {
      if (evolutionComparison?.activeSlot !== null) return;
      const target = evolutionLineage?.current()?.parentIds[0];
      if (target) requestEvolutionNode(target);
    },
    onEvolutionForward: () => {
      if (evolutionComparison?.activeSlot !== null) return;
      const current = evolutionLineage?.current();
      if (!current) return;
      const target = chosenEvolutionBranch(current);
      if (target) requestEvolutionNode(target);
    },
    onEvolutionBranch: (nodeId) => {
      if (evolutionComparison?.activeSlot !== null) return;
      const current = evolutionLineage?.current();
      if (!current?.childIds.includes(nodeId)) return;
      evolutionChosenBranches.set(current.id, nodeId);
      syncEvolutionWorkspace();
    },
    onEvolutionPrune: (nodeId) => {
      if (evolutionComparison?.activeSlot !== null) return;
      const lineage = evolutionLineage;
      const current = lineage?.current();
      if (!lineage || !current?.childIds.includes(nodeId)) return;
      evolutionBuildToken += 1;
      evolutionGenerating = false;
      evolutionBreeding = false;
      evolutionBusy = false;
      const result = lineage.prune(nodeId, current.id);
      if (!result.pruned) return;
      pruneEvolutionNodeBookkeeping(
        result.removedIds,
        evolutionNextOrdinal,
        evolutionChosenBranches,
      );
      evolutionChosenBranches.delete(current.id);
      renderEvolutionNeighborhood();
      ui.flashToast(
        result.removedIds.length === 1
          ? "Branch pruned"
          : `${String(result.removedIds.length)} lineage nodes pruned`,
      );
    },
    onEvolutionReset: () => {
      if (
        evolutionComparison?.activeSlot !== null ||
        evolutionComparisonPending
      ) {
        return;
      }
      evolutionGenerating = false;
      evolutionBusy = false;
      if (!createOrResetEvolutionRoot()) return;
      renderEvolutionNeighborhood();
      buildMutationGrid();
      ui.flashToast("Displayed scene is the new Evolution root");
    },
    onEvolutionSave: () => {
      if (
        evolutionComparison?.activeSlot !== null ||
        evolutionComparisonPending
      ) {
        return;
      }
      if (
        !evolutionLineage ||
        !evolutionWorkspace ||
        !promoteEvolutionSelection(
          evolutionLineage,
          evolutionWorkspace,
          saveDocumentToCollection,
        )
      ) {
        return;
      }
      syncEvolutionWorkspace(
        "Saved the selected scene to Collection without lineage or ancestry.",
      );
    },
    onEvolutionComparePin: (slot) => {
      const current = evolutionLineage?.current();
      const comparison = evolutionComparison;
      if (
        !current ||
        !comparison ||
        evolutionWorkspace?.detached !== false ||
        evolutionBusy ||
        comparison.activeSlot !== null
      ) {
        return;
      }
      if (!comparison.pin(slot, current.id)) return;
      evolutionComparisonStatus = `${slot} pinned to selected ${current.id}.`;
      evolutionBreedStatus =
        "Choose which pinned endpoint is primary, then breed a quality-gated child.";
      syncEvolutionWorkspace();
    },
    onEvolutionCompareCollectionPin: (slot, collectionId) => {
      void pinEvolutionCollectionScene(slot, collectionId);
    },
    onEvolutionCompareShow: (slot) => requestEvolutionComparison(slot),
    onEvolutionCompareClear: (slot) => restoreEvolutionSelection(slot),
    onEvolutionCompareExit: () => restoreEvolutionSelection(),
    onEvolutionCompareAnimate: (enabled) => {
      evolutionComparisonAnimate = enabled;
      evolutionComparisonStatus = enabled
        ? "Comparison switches will use the existing reduced-motion-aware morph feedback."
        : "Comparison switches will snap to exact endpoints.";
      syncEvolutionWorkspace();
    },
    onEvolutionBreed: (primarySlot) => requestEvolutionBreed(primarySlot),
    onEvolutionSurfaceConstraint: (enabled) => {
      if (evolutionComparison?.activeSlot !== null) return;
      const available =
        evolutionRootSurfaceEligibility !== null &&
        surfaceEligibilityHasRoute(evolutionRootSurfaceEligibility);
      evolutionSurfaceConstraintEnabled = enabled && available;
      if (evolutionBreeding) {
        evolutionBuildToken += 1;
        evolutionBreeding = false;
        evolutionBusy = false;
        evolutionBreedStatus =
          "Breed cancelled because the Surface-compatible policy changed.";
      }
      if (evolutionGenerating) {
        renderEvolutionNeighborhood();
      }
      // An async retained-node load also owns `evolutionBusy`. Policy changes
      // are safe during it, but must not make the load look completed.
      if (evolutionBusy) return;
      syncEvolutionWorkspace(
        available
          ? `Surface-compatible generation ${evolutionSurfaceConstraintEnabled ? "enabled" : "disabled"}. Generate variations to use the new policy.`
          : (evolutionRootSurfaceEligibility?.note ??
              "This root has no supported Surface route."),
      );
    },
    onEvolutionLock: (domain, locked) => {
      if (evolutionComparison?.activeSlot !== null) return;
      if (!MUTATION_DOMAINS.includes(domain)) return;
      if (locked) evolutionLockedDomains.add(domain);
      else evolutionLockedDomains.delete(domain);
      if (evolutionGenerating) {
        renderEvolutionNeighborhood();
        syncEvolutionWorkspace(
          "Trait locks changed. Generate variations to use the new profile.",
        );
      } else if (evolutionBusy) {
        // Preserve the in-flight load status. Its completion refreshes the
        // workspace from these newly updated locks.
        return;
      } else {
        syncEvolutionWorkspace(
          "Trait locks updated for the next generated children.",
        );
      }
    },
    onEvolutionClose: () => {
      evolutionModalOpen = false;
      evolutionBuildToken += 1;
      evolutionCollectionPinTicket += 1;
      evolutionGenerating = false;
      evolutionBreeding = false;
      evolutionBusy = false;
    },
    // The ambient drift show's toggle. Session-only, never persisted; the
    // button is disabled under reduced motion (syncMotionAvailability), and
    // the guard here covers a preference flip that raced the disable.
    // Starting the show closes the panel like "Watch it build" does — it's a
    // lean-back display; the current attractor gets a full dwell before the
    // first departure (drift.ts). Stopping keeps the display exactly where it
    // is: a mid-glide morph finishes on its own (MorphTween has no cancel, by
    // design).
    onDriftToggle: () => {
      if (driftShow.active) {
        // Silent: the explicit drift-button toggle itself — the user is
        // looking right at the button reverting, so no toast needed.
        driftPolicy.stop();
        return;
      }
      if (prefersReducedMotion()) return;
      // Starting the ambient show ends a running timeline playback — with
      // the toast: the user is looking at the Drift toggle, not the
      // timeline's lit Play button.
      timelinePolicy.stop({ notify: true });
      switchRenderMode("points");
      driftSource = "random";
      driftShow.start();
      ui.setDriftActive(true);
      state = setPanelOpen(state, false);
      ui.updateLabels(state);
    },
    // The generic scalar pipeline: view guard → undo checkpoint +
    // debounced save for document edits → the spec's own parse + reducer →
    // label sync → the spec's declared side effects. Per-control semantics
    // (worker forwards, restarts, live tone-maps) live on the SCALAR_CONTROLS
    // entries in control-spec.ts, next to the control they belong to.
    onScalarControl: (spec, raw, phase = "input", source = "range") => {
      if (spec.view === "flat" && viewIs4D) return;
      if (spec.view === "nonFlat" && !viewIs4D) return;
      // Commit-on-release: the drag's own "input" events already ran the
      // branch below for every intermediate value — each its own
      // undo-coalesced edit — so by the time the trailing "change" reports
      // this commit, the settled value is already live. Route it straight to
      // the spec's `commit` effect and stop: re-applying the reducer here
      // would be a no-op on the same value, and re-running beginEdit would
      // risk cutting a second undo checkpoint for an edit that already
      // happened.
      if (phase === "commit") {
        if (spec.kind === "range") spec.commit?.(state, controlEffects, state);
        return;
      }
      const previous = state;
      const candidate = applyScalarControl(state, spec, raw, source);
      if (
        surfaceActive() &&
        candidate.condensationDepthBand !== state.condensationDepthBand
      ) {
        const refusal = emitterOnlySurfaceBandRefusal(
          candidate.transforms,
          candidate.condensationDepthBand,
        );
        if (refusal !== null) {
          // Reject before the undo checkpoint or renderer restart: an empty
          // band would otherwise exit Surface and hide its recovery control.
          ui.updateLabels(state);
          ui.flashToast(`Levels unchanged: ${refusal}.`);
          return;
        }
      }
      // Undoable document edits end the drift show; the session-only specs
      // (persisted: false — e.g. autoUpdate) are view preferences and leave
      // it running, like camera input. Notify: a slider/select/ checkbox edit
      // is exactly the "the user was doing something else" case.
      if (spec.persisted !== false) {
        stopShows({ notify: true });
        editSession.beginEdit();
      }
      state = candidate;
      ui.updateLabels(state);
      spec.effect?.(state, controlEffects, previous);
      // The light angle rows move the classic light's marker.
      refreshSurfaceLightGuides();
      // A discrete edit whose apply flipped the subject-block presence
      // (a sphere-inversion / Menger / sphairahedron block arriving or
      // leaving) changes what the guides draw — the transform boxes are
      // meaningless under a subject — so refresh them here. The panel
      // pipeline runs no other refreshGuides call site (applyEdit's is the
      // whole-system path), and presence flips only on the checkbox/select
      // edits, never a slider tick, so this is cheap on the drag paths.
      if (subjectBlockPresent(previous) !== subjectBlockPresent(state)) {
        refreshGuides();
      } else if (subjectGuidesStale()) {
        // A same-presence sphaira edit (family, finite stance, a J or
        // modulus commit) reshapes the subject guides' construction —
        // refresh just them, not the boxes.
        refreshSubjectGuides();
      }
      // Threshold and the shared balloon toggle/radius can change the live
      // centre-density refusal without a new worker event.
      ui.setSolidBalloonAvailable(scene.solidBalloonAvailable());
    },
    // The gradient editor is a bespoke widget like the transform
    // sliders, not a table-driven scalar: its value is a whole ramp. Same
    // pipeline shape as onScalarControl — undo checkpoint + debounced save,
    // reducer, label sync, then the render-worker forward — except the
    // forward goes to whichever render(s) currently select the custom
    // palette (each post is a no-op while that worker is inactive). A drag
    // on an Adjust slider or inside a color picker fires a burst of input
    // events; beginEdit
    // coalesces them into one undo step exactly like a slider drag, and the
    // worker's setPalette restart re-accumulates the preview live. The live
    // point cloud's height/radius ramps can select the custom gradient too
    // — a recolor over the cached run, never a regenerate.
    onCustomPalette: (ramp) => {
      // Notify: a gradient-editor edit, same bucket as any other
      // document edit.
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setCustomPalette(state, ramp);
      ui.updateLabels(state);
      applyPrimaryCustomPaletteEffects(state, controlEffects);
    },
    // Balloon Custom is an entirely separate authored slot. Its rendering
    // effects mirror the shared selection: Points/Solid/Surface receive the
    // balloon-only scene LUT, Flame restarts because echo RGB is baked into
    // accumulation. Editing a dormant ramp or editing while Balloon is off
    // changes only the document, doing no renderer work.
    onBalloonCustomPalette: (ramp) => {
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setBalloonCustomPalette(state, ramp);
      ui.updateLabels(state);
      if (!state.balloonEcho || state.balloonPaletteId !== CUSTOM_PALETTE_ID) {
        return;
      }
      syncBalloonPaletteToScene();
      const palette = resolveBalloonPalette(state);
      if (state.renderMode === "flame") {
        flameSession.post({
          type: "setBalloonPalette",
          ...(palette ? { palette } : {}),
        });
      } else if (surfaceActive()) {
        controlEffects.restartSurfaceRender();
      }
    },
    // The axis-color pickers are a bespoke widget like the gradient
    // editor: undo checkpoint + debounced save, reducer, label sync, then a
    // recolor over the cached run — never a regenerate — plus the same atomic
    // worker staging as every scalar Color control. Solid legacy coloring
    // re-accumulates in place; Flame/4D and nonlegacy primary palettes retain
    // the value dormantly without discarding work.
    onPositionAxisColors: (colors) => {
      // Notify: an axis-color-picker edit, same bucket as any other document
      // edit.
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setPositionAxisColors(state, colors);
      ui.updateLabels(state);
      applyRenderColorInputEffects(state, controlEffects, {
        points:
          state.colorMode === "position" && state.fourDColor === "position"
            ? "both"
            : state.colorMode === "position"
              ? "flat"
              : state.fourDColor === "position"
                ? "fourD"
                : "none",
      });
    },
    // Custom backdrop pickers: the same shape as the axis colors above — one
    // undo checkpoint per drag burst (beginEdit coalesces), then an instant
    // push to every renderer. No worker forward: the backdrop is composited
    // scene-side in every mode.
    onBackgroundCustom: (custom) => {
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setBackgroundCustom(state, custom);
      ui.updateLabels(state);
      applyBackgroundNow();
    },
    // Fog tint color: the color half of the atmosphere pair, the same shape
    // as the backdrop pickers above — one undo checkpoint per drag burst,
    // then an instant push to every renderer fog reaches. The strength half
    // rides the table-driven onScalarControl pipeline instead
    // (control-spec.ts's fogTintStrength entry).
    onFogTint: (hex) => {
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setFogTint(state, hex);
      ui.updateLabels(state);
      scene.setFogTint(hexToRgb01(state.fogTint), state.fogTintStrength);
    },
    // Balloon tint color: the color half of the balloon tint pair, mirroring
    // onFogTint just above exactly — one undo checkpoint per drag burst, then
    // an instant push to every renderer Balloon reaches. The strength half
    // rides the table-driven onScalarControl pipeline instead (control-spec's
    // one shared balloon-tint entry).
    onBalloonTint: (hex) => {
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setBalloonTint(state, hex);
      ui.updateLabels(state);
      scene.setBalloonTint(
        hexToRgb01(state.balloonTint),
        state.balloonTintStrength,
      );
      // Flame bakes the echo color into sumRGB, so the shared color picker
      // must restart an active accumulation just like the Flame section's
      // tint-strength slider. Points/Solid/Surface remain cheap live pushes.
      if (state.renderMode === "flame") controlEffects.restartFlameRender();
    },
    onRegenerate: () => regenerate(),
    // "▶ Watch it build": replay the DISPLAYED cloud's own generation order —
    // no regeneration, no RNG roll, so the shape the user has been looking at
    // is exactly the one that re-accretes. Leaves any flame/solid render (the
    // replay lives in the points view) and closes the About dialog + panel so
    // the stage is actually watchable.
    onWatchBuild: () => {
      // The replay reveals the chaos game's generation order. A
      // sphere-inversion cloud is an independent boundary sample with no
      // order to reveal, so the replay is refused rather than faked.
      if (state.sphereInversion) {
        ui.flashToast(
          "Watch it build replays the chaos game; a sphere-inversion scene is sampled, not iterated",
        );
        return;
      }
      switchRenderMode("points");
      // A replay and the drift show can't share the stage: a drift leg's
      // regeneration would kill the replay a few seconds in. Notify:
      // "Watch it build" is its own action, not the drift control — the
      // drift show ending is a side effect the user didn't ask for, same
      // bucket as an edit reaching in from elsewhere (see the driftPolicy
      // wiring's doc, which groups "starting a build replay" with
      // applyEdit/time-travel/gallery-loads as "the user reached in").
      stopShows({ notify: true });
      // Snap any in-flight morph before replaying: the replay reveals the
      // displayed buffer, which should be the settled target, not a mid-morph
      // intermediate. (Morph landings cancel a replay naturally via
      // applyCloudResult, so an unsnapped morph would kill the replay a frame
      // in anyway.)
      snapMorph();
      ui.closeAbout();
      // Remember whether the panel was open so endReplayDisplay can restore
      // it once the replay ends — closed here unconditionally so the stage is
      // watchable, same as ever. ??= so a restart mid-replay (the About
      // dialog's button is still reachable) keeps the FIRST start's memory
      // instead of overwriting it with the forced-closed state (the showcase
      // guard below is its twin).
      panelOpenBeforeReplay ??= state.panelOpen;
      state = setPanelOpen(state, false);
      ui.updateLabels(state);
      const count = viewIs4D ? fourDResult?.count : lastResult?.count;
      // The map count sizes the spotlight tour: one step per base
      // transform, skipped entirely by BuildReplay for single-map systems.
      buildReplay.start(count ?? 0, state.transforms.length);
      // Arm the showcase overrides (see replayShowcase's doc): by-
      // transform colors, guides on, and the view's auto-motion running for
      // the duration of the replay, restored by endReplayDisplay. Only when
      // the replay actually started (a 0-point cloud leaves it idle, and an
      // armed showcase would then never be disarmed), and only when not
      // already armed (a restart must keep the FIRST start's priors — the
      // current motion flag is the showcase's own forced value by then).
      if (buildReplay.active && replayShowcase === null) {
        const fourD = viewIs4D;
        const color =
          (fourD ? state.fourDColor : state.colorMode) !== "transform";
        // Motion is a showcase EXTRA, not what the click asked for, so unlike
        // the replay itself it stays off under reduced motion. The sticky
        // auto-motion choice is deliberately not consulted or written: this
        // is a programmatic write, not a user toggle, and the prior flag
        // comes back verbatim on disarm.
        let motionWasOn: boolean | null = null;
        if (!prefersReducedMotion()) {
          if (fourD) {
            motionWasOn = fourDView.tumbleOn;
            fourDView.tumbleOn = true;
            // A showcase write never touches the user's checkbox, so the help
            // box's motion wording is told separately — the
            // updateLabels below repaints it.
            ui.setFourDTumbleActive(true);
          } else {
            motionWasOn = autoOrbitOn;
            autoOrbitOn = true;
          }
        }
        replayShowcase = { color, motionWasOn, fourD };
        refreshGuides();
        if (color) {
          if (fourD) applyFourDColor();
          else recolor();
        }
        // The legend must narrate the showcase's by-transform colors, not
        // the document's mode (ui.ts folds the flag into updateLegend); the
        // extra sync repaints it now.
        ui.setReplayShowcaseLegend(true);
        ui.updateLabels(state);
      }
    },
    // "Inflate": animate the balloon's radius from a crumpled near-center
    // ball out to its rest size — tickLogic's absolute-time poll pushes the
    // sweep every frame while balloonSweepStartMs is set, in Points, Solid,
    // and Surface. Flame lands at rest and starts one new exposure instead.
    // Turns the balloon on first if it wasn't already,
    // mirroring the checkbox effects' own enabled(+radius) push
    // (control-spec.ts), so a click from off plays the whole sweep instead of
    // silently jumping straight to rest — the shared control uses the
    // mode-appropriate path below.
    // Session-only replay motion, like an auto-orbit tick: no undo checkpoint, no
    // stopShows (the balloon pair's OWN persistence still applies at whatever
    // the sweep is left resting on, via the next ordinary edit's debounced
    // save — this handler itself just never cuts one).
    onBalloonInflate: () => {
      // A histogram cannot animate the radius in place: every radius is a
      // different set of deposited buckets, and restarting once per display
      // frame would prevent convergence entirely. In Flame, the shared
      // Inflate affordance therefore lands directly at the rest pose and
      // starts one fresh accumulation. Points, Solid, and Surface retain the
      // live sweep below.
      if (state.renderMode === "flame") {
        balloonSweepStartMs = null;
        state = setBalloonEcho(state, true);
        state = setBalloonRadius(state, DEFAULT_BALLOON_RADIUS);
        syncBalloonPaletteToScene();
        scene.setBalloonEchoEnabled(true);
        scene.setBalloonEchoRadius(state.balloonRadius);
        scene.setSurfaceBalloonRadius(state.balloonRadius);
        ui.updateLabels(state);
        controlEffects.restartFlameRender();
        return;
      }
      if (!state.balloonEcho) {
        state = setBalloonEcho(state, true);
        if (surfaceActive()) {
          // Variant-level change, exactly like the shared Balloon checkbox
          // effect (control-spec.ts): re-enter the session so it
          // recompiles/reroutes with the balloon on, rather than writing a
          // uniform the active variant doesn't carry.
          controlEffects.restartSurfaceRender();
        } else {
          syncBalloonPaletteToScene();
          scene.setBalloonEchoEnabled(true);
          scene.setBalloonEchoRadius(state.balloonRadius);
        }
        ui.updateLabels(state);
      }
      if (prefersReducedMotion()) {
        balloonSweepStartMs = null;
        state = setBalloonRadius(state, DEFAULT_BALLOON_RADIUS);
        scene.setBalloonEchoRadius(state.balloonRadius);
        scene.setSurfaceBalloonRadius(state.balloonRadius);
        ui.updateLabels(state);
        return;
      }
      balloonSweepStartMs = nowMs();
    },
    onRecordVideoToggle: () => {
      // Two writers of the canvas can't overlap: the realtime capture
      // would record the motion clip's mid-convergence frames — the exact
      // frames the clip exists not to deliver — so the clip yields first.
      stopMotionExportIfRunning();
      recorder.toggle();
    },
    onRecordMotionToggle: () => {
      void startMotionExport();
    },
    onMotionClipDurationInput: (seconds) => {
      motionClipDurationS = seconds;
      ui.setMotionClipDuration(seconds);
      syncClipNotes();
    },
    onMotionClipFpsInput: (rawFps) => {
      // Clamp to the resolver's band: the slider's own domain is [1, 60],
      // this re-resolves against it so a stale element value can't author
      // an out-of-band clip (motionClipDurationS's pattern).
      motionClipFps = Math.min(
        MOTION_CLIP_MAX_FPS,
        Math.max(MOTION_CLIP_MIN_FPS, Math.round(rawFps)),
      );
      ui.setMotionClipFps(motionClipFps);
      syncClipNotes();
    },
    onTimelineExportFpsInput: (rawFps) => {
      // The same band clamp as the motion clip's knob, one section over.
      timelineExportFps = Math.min(
        MOTION_CLIP_MAX_FPS,
        Math.max(MOTION_CLIP_MIN_FPS, Math.round(rawFps)),
      );
      ui.setTimelineExportFps(timelineExportFps);
      syncClipNotes();
    },
    // Saved-scene collection. Save/copy act on the CURRENT document (the same
    // encodeScene(currentDocument()) the autosave uses — camera and non-flat
    // FourDPose included, so a loaded entry restores its framing); the thumbnail is a
    // downsampled snapshot of what is actually showing — reachable in every
    // render mode, so a save made from a flame/solid render captures the
    // rendered frame and tags the entry with the mode it came from (loading
    // it re-enters that renderer, and a drift-collection leg plays it there).
    // During a render's first-frame gap the screen still shows the explorer
    // (the sessions' first-frame gate), so the thumbnail honestly captures
    // that instead — the tag stays the render's, which is what the save meant
    // — and the late correction comes back once that render's first frame
    // lands and re-photographs the entry, so the gap costs a briefly-wrong
    // picture rather than a permanent one.
    onSaveToCollection: () => saveDocumentToCollection(),
    onOpenGallery: () => {
      ui.openGallery(collection.all());
    },
    // The gallery modal's "▶ Drift collection": the same ambient show as
    // onDriftToggle — same lean-back panel close, same full dwell on the
    // current attractor before the first departure, same Stop-drifting toggle
    // to end it — but its legs walk the saved collection in gallery order,
    // looping (advanceCollectionLeg), instead of rolling surprises. Restarted
    // shows play from the front again (the cursor resets). The button is
    // disabled while the collection is empty or motion is reduced; the guard
    // covers a click racing either change.
    onDriftCollection: () => {
      if (prefersReducedMotion() || collection.size === 0) return;
      const entries = collection.all();
      const signature = JSON.stringify(
        entries.map((entry) => [entry.id, entry.encoded]),
      );
      void preflightEncodedScenes(entries.map((entry) => entry.encoded)).then(
        (release) => {
          if (
            !release ||
            prefersReducedMotion() ||
            collection.size === 0 ||
            JSON.stringify(
              collection.all().map((entry) => [entry.id, entry.encoded]),
            ) !== signature
          ) {
            release?.();
            return;
          }
          // Same mutual exclusion as onDriftToggle: the slideshow ends a
          // running timeline playback, with the toast.
          timelinePolicy.stop({ notify: true });
          collectionPlaybackMeshRelease?.();
          collectionPlaybackMeshRelease = release;
          driftSource = "collection";
          driftLastPlayedId = null;
          driftShow.start();
          // Started from inside a CONVERGING flame/solid render (the gallery is
          // reachable there in every render mode): hold the first departure for
          // that render's completion — start()'s plain dwell would yank a still
          // mid-convergence. A render that already met its budget sends no
          // further progress, so it keeps the dwell instead (renderComplete).
          if (
            state.renderMode !== "points" &&
            !renderComplete[state.renderMode]
          ) {
            driftShow.hold();
          }
          ui.setDriftActive(true);
          ui.closeGallery();
          state = setPanelOpen(state, false);
          ui.updateLabels(state);
        },
      );
    },
    // Animation timeline. Authoring edits (add/remove/move/ retime) act on
    // the persistent TimelineStore and re-render the section — and each one
    // stops a running playback FIRST: the run captured its schedule at start
    // and launchTimelineLeg resolves steps by index at leg time, so editing
    // under it would desynchronize the show from the sequence it's playing.
    // Those stops notify: mid-playback the panel is the user reaching in from
    // a control that isn't the lit Play toggle. While nothing is playing they
    // no-op, like every policy stop.
    onTimelineAddKeyframe: () => {
      timelinePolicy.stop({ notify: true });
      // A keyframe added from a flame/solid render is tagged with that mode
      // — the same capture rule as onSaveToCollection's: playback
      // re-enters the renderer and holds until it converges. And the same
      // first-frame-gap correction.
      const { content, gapMode } = captureKeyframe();
      const step = timeline.add(
        content.encoded,
        content.thumbnail,
        content.mode,
        content.solidStatus,
      );
      // The store refuses at cap rather than evicting part of an authored
      // sequence (timeline.ts) — say so instead of silently doing nothing.
      if (!step) {
        ui.flashToast(`Timeline is full (${TIMELINE_CAP} keyframes)`);
        return;
      }
      if (gapMode) {
        notePendingThumbnailPatch(
          "timeline",
          step.id,
          gapMode,
          content.encoded,
        );
      }
      refreshTimelineUi();
      ui.flashToast("Keyframe added");
    },
    // ▶ Play / ■ Stop. The stop branch is silent: the explicit toggle itself,
    // the user is looking right at it — mirroring onDriftToggle. The
    // reduced-motion/empty guards cover a click racing the disabled-state
    // sync, like the drift toggle's own guard.
    onTimelinePlayToggle: () => {
      if (timelinePlayer.active) {
        timelinePolicy.stop();
        return;
      }
      // An offline export owns the player for its whole pending span. Pre-run
      // (the encoder-probe gap) a plain run started here would make
      // startOfflineExport's raced-show guard abandon the export the user
      // just asked for; post-run (the encode flush) it would start against a
      // virtual clock nothing advances until the export's finally unwinds it.
      // Either way the click loses to the export in flight — swallow it.
      if (offlineExportPending) return;
      if (prefersReducedMotion() || timeline.size === 0) return;
      const signature = timelinePlaybackSignature();
      void preflightEncodedScenes(
        timeline.all().map((step) => step.encoded),
      ).then((release) => {
        if (
          release &&
          !offlineExportPending &&
          !timelinePlayer.active &&
          !prefersReducedMotion() &&
          timeline.size > 0 &&
          timelinePlaybackSignature() === signature
        ) {
          timelinePlaybackMeshRelease?.();
          timelinePlaybackMeshRelease = release;
          startTimelinePlayback(false);
        } else {
          release?.();
        }
      });
    },
    // ⏺ Export clip: the same playback run with the recorder rolling —
    // whatever ends the run also stops the recorder, so the clip downloads
    // (see timelineExporting). If a manual recording is already running,
    // adopt it rather than toggling it off — the run's end will finalize it
    // exactly the same way. On the REALTIME path, render keyframes in the
    // sequence make the clip run longer than the authored total — each one
    // records its render converging for however long that takes on this
    // device — so the cap warning below fires on what is then only a floor;
    // the recorder's own cap still cuts an overlong run honestly. The offline
    // path instead parks its clock through convergence, so there the authored
    // total is exact.
    onTimelineExport: () => {
      // A motion clip is the same offline-export machinery on a different
      // motion source — one run at a time; the clip yields (partial clip
      // saved) before the timeline one probes.
      stopMotionExportIfRunning();
      // While an offline export runs, the button is the cancel
      // affordance: stop the show and the driver saves the partial clip.
      // During the pre-playback probe gap the stop no-ops — the click just
      // can't double-start (offlineExportPending gates below).
      if (offlineExportPending) {
        timelinePolicy.stop();
        return;
      }
      if (
        timelinePlayer.active ||
        prefersReducedMotion() ||
        timeline.size === 0
      ) {
        return;
      }
      const requestedSteps = timeline.all();
      const signature = timelinePlaybackSignature();
      void preflightEncodedScenes(
        requestedSteps.map((step) => step.encoded),
      ).then((release) => {
        if (
          !release ||
          offlineExportPending ||
          timelinePlayer.active ||
          prefersReducedMotion() ||
          timeline.size === 0 ||
          timelinePlaybackSignature() !== signature
        ) {
          release?.();
          return;
        }
        timelinePlaybackMeshRelease?.();
        timelinePlaybackMeshRelease = release;
        const steps = timeline.all();
        if (timelineDurationMs(steps) > MAX_RECORDING_SECONDS * 1000) {
          ui.flashToast(
            `Clips cap at ${formatElapsed(MAX_RECORDING_SECONDS)} — the end will be cut off`,
          );
        }
        // Frame-exact offline export whenever WebCodecs can encode it — render
        // keyframes included: their legs park the driver's virtual clock while
        // the flame/solid render converges and capture only the converged still
        // for the step's holdMs. A run started with a manual recording already
        // rolling keeps the realtime MediaRecorder capture (it owns the canvas
        // stream — adopt it, as before); so does a browser without an encodable
        // H.264 config.
        if (offlineExportSupported() && !recorderActive) {
          void startOfflineExport(signature);
          return;
        }
        startTimelinePlayback(true);
        if (!recorderActive) recorder.toggle();
      });
    },
    // A row's picture: load that keyframe into the editor to change it — the
    // gallery load's exact path (onLoadFromCollection), so the scene being
    // edited is one Undo away, the keyframe's camera and 4D pose frame the
    // load, and its renderer is re-entered when the cloud lands. A show is
    // stopped first, before any mesh hydration: the load would stop it on
    // applying anyway, and a show still running across the hydration would
    // change the scene under it and refuse the load. Only a load that applied
    // marks the row (ui.setTimelineLoaded), which then offers Replace. The
    // mark is session state and moves only with the next keyframe load: an
    // edit, another load, undo or a show leaves it, so a preset loaded over
    // the keyframe can still be written into it — Replace writes whatever
    // the editor holds, and its toast offers Undo.
    onTimelineLoadStep: (id) => {
      const step = timeline.all().find((s) => s.id === id);
      if (!step) return; // removed between render and click.
      stopShows({ notify: true });
      void loadEncodedScene(step.encoded).then((loaded) => {
        if (!loaded) return;
        if (step.mode) loadHints.armMode(step.mode);
        ui.setTimelineLoaded(id);
      });
    },
    // The loaded row's Replace: the current scene, captured exactly as Add
    // would capture it, written into that keyframe in place — same id,
    // place, timings and ↻ flag (dropped, and said so, when the renderer
    // now on screen cannot carry one). A timeline edit like the others, so
    // it stops a running playback first; refreshTimelineUi then re-judges
    // the legs either side of it, whose verdicts are keyed by the two
    // keyframes' documents, along with the live line and the preset marks.
    // The scene document is untouched, so there is no Undo step for it:
    // the toast's Undo hands the keyframe's old scene back instead.
    onTimelineReplaceStep: (id) => {
      timelinePolicy.stop({ notify: true });
      const at = timeline.all().findIndex((s) => s.id === id);
      if (at === -1) return; // removed between render and click.
      const { content, gapMode } = captureKeyframe();
      const before = timeline.replace(id, content);
      if (!before) return;
      if (gapMode) {
        notePendingThumbnailPatch("timeline", id, gapMode, content.encoded);
      }
      refreshTimelineUi();
      ui.flashToast(replacedKeyframeCopy(at + 1, before, content.mode), {
        label: "Undo",
        onAction: () => {
          timelinePolicy.stop({ notify: true });
          if (timeline.revertReplace(before)) refreshTimelineUi();
        },
      });
    },
    onTimelineRemoveStep: (id) => {
      timelinePolicy.stop({ notify: true });
      const steps = timeline.all();
      const at = steps.findIndex((s) => s.id === id);
      if (at === -1) return; // raced double-click — nothing to remove.
      const step = steps[at];
      timeline.remove(id);
      refreshTimelineUi();
      // Undo (the collection delete's own pattern): a removed keyframe
      // may be the only copy of its scene anywhere — the live document has
      // long since moved on — so the toast hands the exact step back to
      // TimelineStore.restore at its old index.
      ui.flashToast("Keyframe removed", {
        label: "Undo",
        onAction: () => {
          timeline.restore(step, at);
          refreshTimelineUi();
        },
      });
    },
    onTimelineMoveStep: (id, delta) => {
      timelinePolicy.stop({ notify: true });
      timeline.move(id, delta);
      refreshTimelineUi();
    },
    onTimelineStepTiming: (id, timing) => {
      timelinePolicy.stop({ notify: true });
      timeline.setTiming(id, timing);
      refreshTimelineUi();
    },
    onTimelineStepMotion: (id, enabled, speed) => {
      timelinePolicy.stop({ notify: true });
      const steps = timeline.all();
      const index = steps.findIndex((s) => s.id === id);
      if (index === -1) return;
      timeline.setMotion(
        id,
        enabled ? (speed ?? inheritedMotionSpeed(steps, index)) : undefined,
      );
      refreshTimelineUi();
    },
    onLoadFromCollection: (id) => {
      const entry = collection.all().find((s) => s.id === id);
      if (!entry) return; // deleted between render and click — nothing to load.
      ui.closeGallery();
      // A tagged entry re-enters the renderer it was saved from when its
      // restored cloud lands — the preset-hint path. Armed only when the load
      // actually applied (a corrupt entry must not leave a stale hint), and
      // AFTER it: applyDecodedSnapshot clears the hint.
      void loadEncodedScene(entry.encoded).then((loaded) => {
        if (loaded && entry.mode) loadHints.armMode(entry.mode);
      });
    },
    onDeleteFromCollection: (id) => {
      // Snapshot the entry before removing it: the Undo toast's
      // collection.restore(entry) needs the exact object back — id, encoded,
      // thumbnail, createdAt, mode — and once it's gone from the collection
      // there's nothing left to re-derive that from. A stale id (already
      // gone — a double click, or a raced second delete) finds nothing and
      // skips the whole thing; remove() would no-op too, but there's no
      // point flashing an Undo for a delete that didn't actually happen.
      const entry = collection.all().find((s) => s.id === id);
      if (!entry) return;
      stopCollectionPlaybackForMutation();
      collection.remove(id);
      ui.setCollectionCount(collection.size);
      refreshScheduleSavedScenes();
      ui.renderGallery(collection.all()); // refresh the still-open modal in place.
      ui.flashToast("Deleted from collection", {
        label: "Undo",
        onAction: () => {
          stopCollectionPlaybackForMutation();
          collection.restore(entry);
          ui.setCollectionCount(collection.size);
          refreshScheduleSavedScenes();
          // Same refresh as the delete above — consistent whether the
          // gallery modal is currently open or closed.
          ui.renderGallery(collection.all());
        },
      });
    },
    onCopyLink: () => {
      if (sceneHasCustomMeshes(currentDocument())) {
        ui.flashToast("Local mesh scenes cannot be copied as links yet");
        return;
      }
      const { url, renderMode } = linkToScreen();
      const copied =
        renderMode === "points"
          ? "Link copied"
          : `Link copied. It opens in ${RENDERER_NAMES[renderMode]}.`;
      void copyToClipboard(url).then((ok) =>
        ui.flashToast(ok ? copied : "Couldn't copy the link"),
      );
    },
    onDescribeOpen: () => {
      describeSeed = Math.floor(Math.random() * 0x7fffffff);
      describeIncludeLink = false;
      describeLinkHold = null; // a fresh dialog session re-holds the link
      ui.setDescribeLinkAvailability(!sceneHasCustomMeshes(currentDocument()));
      ui.openDescribe();
      refreshDescribeText();
    },
    onDescribeReroll: () => {
      describeSeed = Math.floor(Math.random() * 0x7fffffff);
      refreshDescribeText(); // the hold survives: a reroll re-words, not re-links
    },
    onDescribeCopy: () => {
      void copyToClipboard(ui.describeTextValue()).then((ok) =>
        ui.flashToast(
          ok ? "Description copied" : "Couldn't copy the description",
        ),
      );
    },
    onDescribeLinkChange: (includeLink) => {
      describeIncludeLink = includeLink;
      // Turning the link off (and therefore back on) re-holds at the
      // CURRENT pose — the checkbox is the user's "link to what I see
      // now" gesture, same as Copy link's.
      if (!includeLink) describeLinkHold = null;
      refreshDescribeText();
    },
    // The file counterpart of Copy link: the SAME document bytes — camera +
    // non-flat FourDPose included — wrapped in the JSON file envelope instead
    // of a URL, for keeping scenes where a link doesn't fit (archives, email
    // attachments, version control). Asset-free documents retain the exact v1
    // envelope; local meshes select v2 and carry each canonical source once.
    onSaveSceneFile: () => {
      const document = currentDocument();
      const encoded = encodeScene(document);
      const stamp = Date.now();
      void portableManifestForEncodedScenes([encoded])
        .then((assets) => {
          const text = encodeSceneFile(encoded, stamp, assets);
          assertPortableExportSize(text);
          triggerDownload(
            new Blob([text], { type: "application/json" }),
            `fractal-scene-${stamp}.json`,
          );
          ui.flashToast("Scene file saved");
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Scene file not saved: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    // flam3/Apophysis interop: the system's XY shadow as a .flame file
    // (flame-file.ts; docs/flame-interop.md). Projection compromises — 3D/4D
    // structure, x/y-axis kaleidoscopes — surface exactly like the import
    // path's notes: a toast suffix + the console list.
    onSaveFlameFile: () => {
      if (sceneHasCustomMeshes(currentDocument())) {
        ui.flashToast(
          "Local mesh scenes cannot be exported as portable .flame files",
        );
        return;
      }
      const stamp = Date.now();
      // The canvas aspect sizes the header's frame, so the flam3 crop is
      // the one on screen (the camera itself rides currentDocument()).
      const { xml, warnings } = encodeFlameFile(
        currentDocument(),
        `fractal-${stamp}`,
        scene.camera.aspect,
      );
      triggerDownload(
        new Blob([xml], { type: "application/xml" }),
        `fractal-${stamp}.flame`,
      );
      ui.flashToast(`Flame file saved${flameNotesSuffix("export", warnings)}`);
    },
    // The collection's escape hatch from this browser profile:
    // everything the gallery holds — encoded scenes, mode tags, thumbnails —
    // as one JSON backup file importSceneFile can merge back anywhere.
    onExportCollection: () => {
      // The button disables at zero, but guard the race anyway (a delete
      // landing between the last count sync and this click).
      if (collection.size === 0) return;
      const scenes = collection.all();
      const stamp = Date.now();
      void portableManifestForEncodedScenes(
        scenes.map((entry) => entry.encoded),
      )
        .then((assets) => {
          const text = encodeCollectionFile(scenes, stamp, assets);
          assertPortableExportSize(text);
          triggerDownload(
            new Blob([text], { type: "application/json" }),
            `fractal-collection-${stamp}.json`,
          );
          const n = scenes.length;
          ui.flashToast(n === 1 ? "Exported 1 scene" : `Exported ${n} scenes`);
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Collection not exported: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    // The timeline's own escape hatch — the collection backup's exact pattern
    // one section over: the authored sequence (steps, timings, render-mode
    // tags) PLUS its determinism seed, as one JSON file the shared import
    // sink restores anywhere. Carrying the seed means the restored timeline
    // replays — and video-exports — the same morphs, not just the same
    // scenes.
    onExportTimeline: () => {
      // The button disables at zero, but guard the race anyway (an edit
      // landing between the last renderTimeline sync and this click).
      if (timeline.size === 0) return;
      const steps = timeline.all();
      const seed = timeline.seed;
      const stamp = Date.now();
      void portableManifestForEncodedScenes(steps.map((step) => step.encoded))
        .then((assets) => {
          const text = encodeTimelineFile(steps, seed, stamp, assets);
          assertPortableExportSize(text);
          triggerDownload(
            new Blob([text], { type: "application/json" }),
            `fractal-timeline-${stamp}.json`,
          );
          const n = steps.length;
          ui.flashToast(
            n === 1 ? "Exported 1 keyframe" : `Exported ${n} keyframes`,
          );
        })
        .catch((error: unknown) =>
          ui.flashToast(
            `Timeline not exported: ${
              error instanceof Error ? error.message : "mesh export failed"
            }`,
          ),
        );
    },
    onImportFile: (file) => {
      void importSceneFile(file);
    },
    onSavePng: () => {
      // One capture at a time: the modal's scrim blocks the button once it is
      // up, but the grace period leaves a window where a second press would
      // start a second export over the first.
      if (exportProgress.active) return;
      // Recording pins 1x: a hi-res capture resizes the shared canvas
      // mid-stream, which MediaRecorder capture doesn't survive (the flame
      // branch never resizes, so it's exempt).
      void savePng(recorderActive ? 1 : state.exportScale);
    },
    onExportCancel: () => {
      exportProgress.requestCancel();
    },
    onClipExportStop: () => {
      // Whichever frame-exact export is running ends; its partial clip saves.
      if (offlineExport !== null) timelinePolicy.stop();
      else stopMotionExportIfRunning();
    },
    onExportDeliverEarly: () => {
      exportProgress.requestDeliverEarly();
    },
    onSelect: (index) => {
      clearPendingTransformEdits();
      state = selectTransform(state, index);
      refreshGuides();
      refreshUi();
    },
    onTransformGeometry: (index, geometry) => {
      // A panel transform input: the settled planner owns regeneration and
      // renderer work; this path adds only its own guide push.
      applyTransformInput(index, () => {
        state = updateTransform(state, index, geometry);
        scene.setGuideGeometry(index, geometry);
      });
    },
    onTransformCommit: commitTransformEdit,
    // The picker's Surface badge: the button's own derivation
    // (surfaceEligibilityWith), per candidate.
    onProbeVariationSurface: (target, candidates, weight) =>
      probeVariationSurface(
        state.transforms,
        state.finalTransform ?? null,
        target,
        candidates,
        weight,
        surfaceEligibilityWith,
        // The one structured repair the picker may advertise: a swirl
        // final's Radius fitted to the lens cap — the same edit the
        // Radius row's Fit makes.
        (transforms, trialFinal) => {
          const edit = prepareFinalSwirlRadiusEdit(
            transforms,
            trialFinal,
            SWIRL_LENS_MAX_RADIUS,
            state.symmetry,
            state.schedule,
          );
          return edit.ok ? edit.transform : null;
        },
      ),
    onTransformEmitter: (index, kind) => {
      applyDiscreteTransformEdit(() => {
        state = setTransformEmitter(
          state,
          index,
          kind === null
            ? null
            : kind === "custom"
              ? defaultAuthoredShape()
              : bundledEmitterShape(kind),
        );
      });
    },
    onTransformEmitterShape: (index, shape) => {
      applyDiscreteTransformEdit(() => {
        state = setTransformEmitter(state, index, shape);
      });
    },
    onShapeTrapShape: (shape) => {
      if (!state.shapeTrap) return;
      stopShows({ notify: true });
      editSession.beginEdit();
      state = setShapeTrap(state, { ...state.shapeTrap, shape });
      pinCurrentCustomMeshes();
      ui.updateLabels(state);
      scene.setSurfaceShapeTrap(state.shapeTrap ?? null);
      controlEffects.restartSurfaceRender();
    },
    onToggleFinalTransform: (checked) => {
      applyDiscreteTransformEdit(() => {
        if (checked) {
          // Enable a default (identity, no-op) lens and jump straight to its
          // editor so the next click can start shaping it.
          state = setFinalTransform(
            state,
            state.finalTransform ?? defaultFinalTransform(),
          );
          state = selectTransform(state, "final");
        } else {
          state = setFinalTransform(state, null);
          // Drop the selection if it was pointing at the now-removed lens.
          if (state.selectedTransform === "final")
            state = selectTransform(state, null);
        }
      });
    },
    onFinalTransformGeometry: (geometry) => {
      // A panel-slider final-transform edit — the gate tracks lens edits too:
      // a near-zero scale, a non-fold variation or a w block on the final all
      // move the analyzers.
      applyTransformInput("final", () => {
        state = setFinalTransform(state, { id: 0, ...geometry });
      });
    },
    onFinalSwirlRadius: (radius) => {
      const final = state.finalTransform;
      if (!final) return;
      const edit = prepareFinalSwirlRadiusEdit(
        state.transforms,
        final,
        radius,
        state.symmetry,
        state.schedule,
      );
      if (!edit.ok) {
        ui.flashToast(edit.reason);
        refreshFinalSwirlRadius();
        return;
      }
      applyTransformInput(
        "final",
        () => {
          state = setFinalTransform(state, edit.transform);
        },
        () => {
          ui.renderTransformList(
            state.transforms,
            state.selectedTransform,
            edit.transform,
          );
          ui.renderTransformEditor(
            edit.transform,
            "final",
            state.transforms.length,
          );
        },
      );
    },
    onTogglePanel: () => {
      // Opening the panel mid-replay is reaching back in: end the
      // replay first — same philosophy as the drift show's stop-on-edit —
      // so the controls the panel reveals always show settings that are
      // actually in effect (the showcase overrides disarm with the replay).
      // The replay's own panel memory is consumed un-applied: the user just
      // took manual control of the panel, so their toggle wins over both
      // the replay's own restore and this handler's flip-from-closed below.
      if (!state.panelOpen && (buildReplay.active || replayCaption !== null)) {
        panelOpenBeforeReplay = null;
        cancelReplay();
      }
      state = setPanelOpen(state, !state.panelOpen);
      ui.updateLabels(state);
    },
    onClosePanel: () => {
      state = setPanelOpen(state, false);
      ui.updateLabels(state);
    },
    onRenderMode: (mode) => {
      // A manual switch outranks a preset hint still waiting for its cloud —
      // and drops a 4D pose waiting for one: whatever load armed it, the user
      // just reached in over it.
      loadHints.clearAll();
      if (openedLink.rendererChosen(mode)) editSession.flush();
      switchRenderMode(mode);
    },
    onPointsViewLayout: (layout) => {
      pointsViewLayout = layout;
      ui.setPointsViewLayout(layout);
      if (state.renderMode === "points") scene.setPointsViewLayout(layout);
      // Layout-specific help distinguishes the three fixed panes from
      // Current, and 4D copy discloses its panel-only transform editing.
      ui.updateLabels(state);
    },
    onPointsAxisProjection: (projection) => {
      pointsAxisProjection = projection;
      ui.setPointsAxisProjection(projection);
      scene.setPointsAxisProjection(projection);
      ui.updateLabels(state);
    },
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
    onContinuousZoomToggle: (checked) => {
      cancelTween();
      orbit.setInfiniteZoom(checked);
      syncContinuousZoomUi();
      scene.invalidate();
    },
    onContinuousZoomReset: () => {
      cancelTween();
      orbit.resetLens();
      fitCameraToAttractor();
      syncContinuousZoomUi();
      scene.invalidate();
    },
    onAutoOrbitSpeedInput: (value) => {
      autoOrbitSpeed = value;
    },
    onSurfaceLightingGuides: refreshSurfaceLightGuides,
    onPresetSectionToggle: () => schedulePresetMorphMarks(0),
    // Points authors the next Surface entry and updates its placement guides.
    // An active Surface rig edit owns a fresh convergence; presence also
    // changes the compiled program and its HDR output resources.
    onSurfaceLighting: (lighting, phase) => {
      stopShows({ notify: true });
      editSession.beginEdit("tweak");
      const before = state.surface.lighting;
      const changedVariant =
        (before !== undefined) !== (lighting !== undefined);
      state = setSurfaceLighting(state, lighting);
      if (surfaceActive()) {
        if (changedVariant) enterSurfaceSession();
        else if (before && lighting && surfaceLightingEqual(before, lighting)) {
          // The exposure alone: the picture on screen is developed again.
          scene.setSurfaceExposure(
            resolveSurfaceExposure(
              surfaceExposureStops(state.surface, scene.surfaceRealLight),
            ),
          );
        } else restartSurfaceLight();
      }
      if (phase === "commit") editSession.flush();
      ui.updateLabels(state);
      refreshSurfaceLightGuides();
    },
    // Real light is what the finished picture is drawn with; the previews and
    // everything compiled for them stay. A session it moves to the other
    // engine starts over there.
    onSurfaceRealLight: (realLight, phase) => {
      stopShows({ notify: true });
      editSession.beginEdit("tweak");
      const before = state.surface.realLight;
      state = setSurfaceRealLight(state, realLight);
      if (surfaceActive()) {
        const engineMoves = realLight
          ? surfaceComputeRenderer === null && surfaceComputeAvailable()
          : surfaceComputeForRealLight;
        if (before && realLight && before.mist !== realLight.mist) {
          // Like the sun's sliders: quick pictures first.
          scene.setSurfaceParams(state.surface);
        } else if (before && realLight) {
          scene.setSurfaceExposure(
            resolveSurfaceExposure(
              surfaceExposureStops(state.surface, scene.surfaceRealLight),
            ),
          );
        } else if (engineMoves) enterSurfaceSession();
        else restartSurfaceLight();
      }
      if (phase === "commit") editSession.flush();
      ui.updateLabels(state);
    },
    onSurfaceFocusDistance: (distance) => {
      editSurfaceFocus(scene.surfaceFocusMovedTo(distance));
    },
    onSurfaceFocusSettled: () => {
      editSession.flush();
    },
    onSurfaceFocusCentre: () => {
      editSurfaceFocus(undefined);
      editSession.flush();
    },
    onSurfaceFocusPick: (on) => {
      if (on) startFocusPick();
      else endFocusPick();
    },
    onSurfaceLightingStarter: (id) => {
      // The aspect of the part of the canvas the panel leaves free.
      const portrait = scene.camera.aspect < 1;
      void loadSceneSnapshot(
        createSurfaceLightingStarter(id, portrait),
        true,
        "snap",
      ).then((loaded) => {
        if (!loaded) return;
        loadHints.armMode("surface");
        loadHints.armReadyMade(surfaceLightingStarterTip(id));
      });
    },
    // The surface preview tier under user control. Off abandons an active
    // preview and starts the full render; On invalidates the parked view.
    onLightMarkersToggle: (checked) => {
      lightMarkers = checked;
      updateViewerPrefs({ lightMarkers: checked });
      refreshSurfaceLightGuides();
    },
    onLinkRendererToggle: (checked) => {
      linkRenderer = checked;
      updateViewerPrefs({ linkRenderer: checked });
    },
    onSurfacePreviewToggle: (checked) => {
      surfacePreviewsEnabled = checked;
      updateViewerPrefs({ surfacePreview: checked });
      if (!checked) skipSurfacePreviewNow();
      else scene.invalidate();
    },
    onSurfaceSkipPreview: () => {
      skipSurfacePreviewNow();
    },
  });

  const gestures = attachInteractions(scene, orbit, {
    selectedTransform: selectedBox,
    frozen: () => state.renderMode === "flame",
    onTransformChange: (index, geometry) => {
      // A guide-box drag is a system edit (unlike a camera drag): it ends
      // the drift show like every other undoable edit, through the same
      // planned input path as the panel sliders.
      applyTransformInput(index, () => {
        state = updateTransform(state, index, geometry);
      });
      // This path alone re-renders the panel editor so its numbers track
      // the dragged box — safe here and ONLY here among the drag paths,
      // because this gesture's pointer is on the canvas, not on a panel
      // slider the rebuild would tear out from under it.
      ui.renderTransformEditor(
        state.transforms[index],
        index,
        state.transforms.length,
      );
    },
    onTransformCommit: commitTransformEdit,
    fourDView: () =>
      viewIs4D ||
      activeFlameNonFlat ||
      activeSolidNonFlat ||
      surfaceSessionIs4D ||
      (roundedGlassActive() && glassIsNonFlat()),
    touchTurnsFourD: () =>
      state.renderMode === "glass" && ui.glassTouchTurnsFourD(),
    onFourDRotate: ({ xw, yw, zw }) => {
      const acceptsRotor =
        state.renderMode === "points" ||
        (state.renderMode === "flame" && activeFlameNonFlat) ||
        (state.renderMode === "solid" && activeSolidNonFlat) ||
        (surfaceActive() && surfaceSessionIs4D) ||
        (roundedGlassActive() && glassIsNonFlat());
      if (!acceptsRotor) return;
      // Grabbing the rotor cancels a pose glide / pending pose — the user's
      // hand wins, same as a camera grab cancelling cameraTween.
      releaseFourDPoseControl();
      fourDView.rotate(xw, yw, zw);
      // Points/Surface push next frame; Flame/Solid commit once on settle.
    },
    onFourDViewCommit: commitFourDWorkerView,
    // The [ / ] keys' gate: the points-mode cross-section checkbox OR a
    // live 4D surface session, where the slice is intrinsic — the tracer
    // renders the w = w0 slice/slab regardless of the checkbox, the panel
    // shows the slider unconditionally there, and gating on the checkbox
    // alone left the keys dead in the one mode where the slice always
    // means something (wave-5 review finding).
    fourDSliceOn: () =>
      fourDView.sliceOn ||
      activeFlameNonFlat ||
      activeSolidNonFlat ||
      surfaceSessionIs4D ||
      (roundedGlassActive() && glassIsNonFlat()),
    // The [ / ] keys: the slice slider's own handler logic —
    // pose-control release, center write, push — plus the panel sync the
    // slider never needs (it IS the panel; a key nudge must reflect back
    // into it or the slider goes stale until the next reopen).
    onFourDSliceNudge: (delta) => {
      releaseFourDPoseControl();
      fourDView.sliceCenter = Math.max(
        -1,
        Math.min(1, fourDView.sliceCenter + delta),
      );
      pushFourDSlice();
      syncFourDSliceUi();
    },
    // Space: the same toggle logic as the panel checkbox — never a bare
    // flag flip — with ui.setAutoMotionToggle standing in for the DOM-side
    // recording the checkbox change listener does before its handler fires
    // (checkbox, row visibility, help-box flag; deliberately NOT the
    // fresh-visit reset methods, which would stomp a chosen speed).
    onToggleAutoMotion: () => {
      // Parked renderers keep the visible browser preference editable even
      // though continuous motion cannot run during their accumulation.
      if (
        state.renderMode !== "points" &&
        !surfaceActive() &&
        state.renderMode !== "glass" &&
        !(state.renderMode === "solid" && !viewIs4D) &&
        !activeFlameNonFlat &&
        !activeSolidNonFlat
      )
        return;
      if (openedLink.holdsView && autoMotionEnabled()) {
        // Motion is on and only waits: this starts it, the choice stands.
        openedLink.letGo();
        return;
      }
      const on = !autoMotionEnabled();
      ui.setAutoMotionToggle(on);
      applyAutoMotionToggle(on);
    },
    onCameraZoom: () => syncContinuousZoomUi(true),
  });

  window.addEventListener("resize", () => {
    scene.resize(window.innerWidth, window.innerHeight);
    trackAutoBackground();
    // Backdrop visibility depends on the viewport width (mobile scrim), so
    // crossing MOBILE_BREAKPOINT — e.g. rotating a phone to landscape with
    // the panel open — must re-sync it or the scrim sticks around.
    ui.updateLabels(state);
  });

  // Undo/redo keyboard shortcuts. Guarded so a text-editing target keeps its
  // native undo. The app's number inputs — the panel sliders' numeric
  // companions (range-number-control.ts) — rely on that fall-through: a
  // "number" input is not one of the excluded types below, so a focused
  // companion keeps the browser's native undo/redo for its edits. Sliders/
  // selects/checkboxes have no native undo, so a focused slider still lets
  // Ctrl+Z time-travel the scene. Cmd+Y is deliberately NOT bound: it is the
  // browser's history shortcut on macOS.
  window.addEventListener("keydown", (e) => {
    const t = e.target;
    if (t instanceof HTMLElement) {
      if (t.isContentEditable || t instanceof HTMLTextAreaElement) return;
      if (
        t instanceof HTMLInputElement &&
        !["range", "checkbox", "radio", "button"].includes(t.type)
      )
        return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "z") {
      e.preventDefault();
      if (e.shiftKey) editSession.redo();
      else editSession.undo();
    } else if (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      editSession.redo();
    }
  });

  const loading = document.getElementById("loading");
  if (loading) loading.style.display = "none";
  // The scene constructs on its own defaults, so whatever the restored
  // document says otherwise has to be handed over before the first paint.
  pushDocumentLook();
  applyBackgroundNow();
  // Boot generation runs SYNCHRONOUSLY (generateSync) even though every later
  // regeneration goes through the worker: the first paint should
  // include the cloud, not an empty backdrop for a worker round-trip — and
  // the inline delivery sets `viewIs4D` for a possibly-restored non-flat
  // scene before the refreshGuides()/resetAutoOrbitView() reads just below,
  // which need it current, not defaulted to `false`.
  // Capped: the sync path exists for first paint, not for the full
  // density — see BOOT_SYNC_MAX_POINTS. bootParams is built ONCE so the
  // async upgrade below reuses the same seed — the PINNED boot seed, so a
  // pose-less document's auto-frame lands on the same camera every load.
  const bootParams = { ...cloudParams(false, false), seed: BOOT_SEED };
  const bootCount = Math.min(bootParams.numPoints, BOOT_SYNC_MAX_POINTS);
  cloudGenerator.generateSync({ ...bootParams, numPoints: bootCount });
  // Restore the framing the restored scene was last seen with: a
  // reopened PWA / reloaded tab with a saved camera pose reapplies it
  // instead, so the cloud stays centred and the orbit pivots around it. Any
  // pose-less boot — an older save with no stored pose, or a genuinely fresh
  // visit — auto-frames the attractor instead, instantly, not the
  // preset-load glide: a boot is a cut, not a transition. The fit keeps the
  // default boot camera's viewing ANGLE (theta/phi) and only dollies in to
  // frame.
  if (saved?.camera) {
    applyCameraPose(saved.camera);
  } else {
    fitCameraToAttractor();
    cameraTween.finish();
  }
  // The 4D sibling: a restored non-flat scene reapplies the tumble
  // orientation + w-slice it was saved with. AFTER the synchronous boot
  // generation above — its inline arrival runs the fresh-visit reset this
  // apply must land on top of, not under. Applied directly rather than via
  // the pose hint: the async density upgrade below is replaced:false, so
  // arming the pending pose here would leave it dangling for whatever
  // UNRELATED replaced request comes first (a preset click minutes later).
  // A pose paired with a flat scene (hand-crafted document) is ignored,
  // matching currentDocument never writing one for a flat system.
  if (saved?.fourD && viewIs4D) {
    applyFourDPose(saved.fourD);
  }
  // The capped boot cloud landed before the restored/auto-fit camera pose was
  // applied above. Replace its parked backdrop request with one from the
  // actual first-frame projection.
  if (state.background.mode === "flame") requestFlameBackdrop();
  // A flat boot never routes through regenerate()'s flip/replacement branches,
  // so seed the auto-orbit baseline (incl. the reduced-motion pause and the
  // checkbox sync) explicitly. A non-flat boot leaves it to the first
  // non-flat→flat transition, exactly like the tumble in the other direction.
  if (!viewIs4D) resetAutoOrbitView();
  refreshGuides();
  refreshUi();
  editSession.syncUi();
  // The motion-clip controls' boot state: the length and rate readouts from
  // the (constant) session defaults, and the button's idle title.
  ui.setMotionClipDuration(motionClipDurationS);
  ui.setMotionClipFps(motionClipFps);
  ui.setRecordMotionState(null);
  ui.setCollectionCount(collection.size);
  refreshScheduleSavedScenes();
  // The async upgrade to the document's real density: same request
  // (same seed) at the full count, through the worker, now that the capped
  // boot cloud has painted and the camera is framed. The boot cloud is this
  // request's exact prefix, so the arrival only adds points; fit stays
  // false — the framing above already stands. Superseded harmlessly by any
  // immediate user edit (latest-wins), whose own request carries the full
  // count anyway.
  if (bootCount < bootParams.numPoints) {
    cloudGenerator.request(bootParams);
  }
  // The cross-origin-isolation reload's handoff. On GitHub Pages a
  // first-ever visit necessarily loads non-isolated, and register-sw.ts
  // reloads it once as soon as the service worker takes control. Whatever the
  // user authored inside that window comes back through the document above —
  // but `renderMode` is session-only (state.ts) and would not, so a preset's
  // render-mode hint or a manual mode switch chosen in there used to vanish
  // with nothing to blame: the restore is a plain scene load, so the hint
  // never re-fires. The page wrote its mode out on the way into the reload,
  // whether its camera still has to be fitted to the Surface object and
  // whether its view was still the opened one (see onBeforeIsolationReload at
  // the end of main), and this reads it back, exactly once — a consume CLEARS,
  // so no later load can re-arm it and no ordinary boot is affected. Applied
  // HERE, after the boot cloud and the camera framing above, for the same
  // reason the preset hint waits for its cloud: flame freezes the camera into
  // its projection at enter and needs the framing settled first.
  //
  // Without a handoff, or with one that says Points, the address decides: it
  // asks for a renderer while a link's is still the one to open in. That entry
  // waits for the boot probe. Chrome's graphics process is often not up yet on
  // a fresh page, and an entry that does not know opens Surface on the slower
  // engine and refuses Glass.
  const isolationHandoff = consumeIsolationHandoff();
  if (opened?.fromAddress) {
    openedLink.open(
      opened.renderMode,
      opened.scene.camera && isolationHandoff?.viewHeld !== false
        ? cameraPose()
        : null,
    );
  }
  const asksFor = openedLink.asksFor;
  if (isolationHandoff) ({ surfaceFitOwed } = isolationHandoff);
  if (isolationHandoff && isolationHandoff.renderMode !== "points") {
    enterLoadedRenderMode(isolationHandoff.renderMode);
  } else if (asksFor !== "points") {
    void bootProbe.then(() => {
      if (openedLink.asksFor === asksFor) {
        enterLoadedRenderMode(asksFor, saved?.camera !== undefined);
      }
    });
  }

  // Drift and timeline playback are unavailable under reduced motion — no
  // motion means no show: both toggles disable themselves with an explanation
  // rather than silently doing nothing (timeline AUTHORING stays available —
  // adding keyframes isn't motion). Tracked live, so flipping the OS
  // preference mid-session both disables the toggles and ends a running show
  // immediately (DriftPolicy.advance's leg-boundary check is the
  // belt-and-braces for engines that never fire the change event).
  const reducedMotionQuery = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  );
  function syncMotionAvailability(): void {
    const available = !prefersReducedMotion();
    ui.setDriftAvailable(available);
    ui.setTimelineAvailable(available);
    // Silent: the reduced-motion availability sync itself.
    if (!available) stopShows();
  }
  syncMotionAvailability();
  reducedMotionQuery?.addEventListener("change", syncMotionAvailability);

  // Boot-time render of the timeline section: the store loaded whatever the
  // last session authored; every later edit re-renders through the same
  // helper.
  refreshTimelineUi();

  // While a flame render is active, accumulation/downsample/tone-map all
  // happen in the worker (see flame-worker-core.ts) and arrive as "progress"
  // events (handleFlameEvent) — this loop just keeps redrawing whatever
  // image was most recently uploaded via scene.setFlameImage.
  /**
   * Per-frame adaptive-resolution bookkeeping. Feeds the governor the dt
   * between consecutively RENDERED frames — a skipped frame breaks the
   * chain instead of reading as one huge dt. Sampling pauses (and
   * resolution snaps back to full) whenever the checkbox is off, a video
   * capture is running (recordings are keepsakes — capture at full quality
   * and let the frame rate be whatever it is), a flame render is showing (a
   * frozen still exerts no per-frame GPU pressure worth reacting to, and
   * SHOULD display at full resolution), or the surface render is active
   * (the preview/settle tier owns its cost, and the settled still must
   * display at full resolution; the ladder would fight the tier, and
   * render-on-demand starves it of the step-up samples it needs to recover,
   * parking stills blurry). The governed points/solid modes have their own
   * version of that same starvation: interaction can stop with the scale
   * stepped down, and render-on-demand then produces no more frames to
   * sample at all — so the `!rendered` branch below tracks quiet time since
   * the last rendered frame and calls resolutionGovernor.idleRestore to
   * snap a parked still back to full once that quiet stretch runs long
   * enough.
   */
  function governResolution(now: number, rendered: boolean): void {
    if (
      !state.adaptiveResolution ||
      recorderActive ||
      state.renderMode === "flame" ||
      surfaceActive() ||
      state.renderMode === "glass"
    ) {
      if (resolutionGovernor.scale !== 1) {
        resolutionGovernor.reset();
        scene.setResolutionScale(1);
      }
      lastGovernedFrameMs = null;
      lastRenderedFrameAtMs = null;
      return;
    }
    if (!rendered) {
      lastGovernedFrameMs = null;
      if (lastRenderedFrameAtMs !== null) {
        const restored = resolutionGovernor.idleRestore(
          now - lastRenderedFrameAtMs,
        );
        if (restored !== null) {
          scene.setResolutionScale(1);
          // Same quiet trace as the ladder step below, so a parked still
          // snapping back to full is just as visible in a bug report.
          console.info(
            `Adaptive resolution: render scale ×${restored} (idle restore)`,
          );
          lastRenderedFrameAtMs = null;
        }
      }
      return;
    }
    if (lastGovernedFrameMs !== null) {
      const next = resolutionGovernor.sample(now - lastGovernedFrameMs);
      if (next !== null) {
        scene.setResolutionScale(next);
        // A quiet trace for bug reports: a user describing "it went blurry"
        // (or a dev wondering why it didn't) can read the ladder from the
        // console without any UI surface existing for it.
        console.info(`Adaptive resolution: render scale ×${next}`);
      }
    }
    lastGovernedFrameMs = now;
    lastRenderedFrameAtMs = now;
  }

  function animate(): void {
    requestAnimationFrame(animate);
    // While an offline export runs, its driver owns the ticking —
    // stepping tickLogic/tickRender below on the VIRTUAL clock, one exported
    // frame at a time, awaiting each frame's generation between the two.
    // This loop running as well would double-tick every state machine
    // against a second clock, so it stands aside entirely; it keeps
    // scheduling itself, which is also how it resumes the moment the export
    // ends.
    if (offlineExport !== null) return;
    const now = nowMs();
    tickLogic(now);
    tickRender(now, false);
  }

  /**
   * The animate loop's LOGIC phase (split out for the offline export):
   * everything that decides WHAT this frame shows — camera/pose tween
   * advance, the panel inset ease, the morph sample (which issues this
   * frame's generation request), the drift/timeline show polls (which may
   * launch a leg or finish a run), and the balloon "Inflate" sweep
   * (absolute-time motion like the tweens above, mode-independent so it
   * reaches both the explorer and a live surface session). The realtime
   * loop runs it back-to-back with {@link tickRender}; the offline export
   * driver runs it at each frame's virtual time and AWAITS the generator
   * settling in between, so the frame's own sample — not the previous
   * frame's — is what gets rendered and encoded.
   */
  function tickLogic(now: number): void {
    const cameraFovBeforeTween = orbit.fov;
    cameraTween.advance();
    if (orbit.fov !== cameraFovBeforeTween) syncContinuousZoomUi();
    if (openedLink.holdsView) openedLink.look(cameraPose());
    // Ease the projection toward the panel-aware inset. A flame render's view
    // is frozen, but the inset is no part of that view: it slides the finished
    // picture (scene.renderFlame), so a panel toggle needs no new render.
    // dt-aware like the motion tick below, so a background-tab catch-up frame
    // can't snap it.
    const insetTarget = panelInsetTarget();
    if (sceneRightInset !== insetTarget) {
      const dtInset = Math.min((now - lastInsetTickMs) / 1000, 0.1);
      sceneRightInset =
        prefersReducedMotion() || Math.abs(insetTarget - sceneRightInset) < 0.5
          ? insetTarget
          : sceneRightInset +
            (insetTarget - sceneRightInset) * (1 - Math.exp(-10 * dtInset));
      scene.setRightInset(sceneRightInset);
    }
    lastInsetTickMs = now;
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
    const morphSample = morphTween.sample(now);
    if (morphSample) requestMorphSample(morphSample);
    // The backdrop crossfade: same once-per-frame poll as the morph sample
    // above, same clock (nowMs — so the offline export's virtual steps drive
    // it deterministically). The terminal sample lands exactly on the target
    // document's backdrop.
    const backgroundSample = backgroundTween.sample(now);
    if (backgroundSample) {
      pushBackground(backgroundSample.gradient);
      // An `"auto"` derivation can move while the crossfade flies — a
      // render-mode switch landing mid-fade re-points the palette it tracks
      // it tracks. trackAutoBackground skips while the tween is active, so
      // the landing sample re-checks here and settles any drift.
      if (backgroundSample.final) trackAutoBackground();
    }
    // The ambient drift show: when a departure comes due, launch the next
    // leg — a Surprise-Me roll or the next saved scene (driftPolicy.advance).
    // Polled AFTER the morph sample above on purpose: on a backgrounded
    // tab's catch-up frame both come due at once, and the in-flight leg
    // must land first (its terminal replaced/fit request just went out) —
    // firing the new leg first would chain off the stale tween and swallow
    // that landing. Between legs this is a single comparison (drift.ts), so
    // a dwelling show costs no per-frame work. Polled above the render
    // modes' early returns: a collection show runs THROUGH a
    // flame/solid still — held while it converges, due again a beat after
    // it completes — while a random show is stopped by switchRenderMode
    // before those modes can even show.
    if (driftShow.frame()) driftPolicy.advance(launchDriftLeg);
    // The timeline playback: same conductor pattern as the drift show above
    // (and the same after-the-morph-poll ordering rationale) — when a leg
    // comes due, load that keyframe under the own-leg guard; when the run's
    // schedule completes, finish the playback (un-light the toggle, stop an
    // export run's recorder so the clip downloads). Also polled above the
    // render modes' early returns on purpose: a run holding on a render
    // keyframe lives THROUGH the flame/solid still, and its resumed departure
    // must fire from inside that mode — the leg's own applyDecodedSnapshot is
    // what exits back to points. At most one of the two shows is ever active,
    // and between events this poll is one comparison (timeline-player.ts).
    // A dipping leg first: its end starts the arrival's block motion, which
    // must be running before a leg due at that same instant launches.
    tickLegDip(now);
    const timelineEvent = timelinePlayer.frame();
    if (timelineEvent) {
      if (timelineEvent.kind === "leg") {
        timelinePolicy.advance(() => launchTimelineLeg(timelineEvent.index));
      } else {
        finishTimelinePlayback();
      }
    }
    tickMotionBlock(now);
    tickSurfaceMotionBlock(now);
    // The balloon's "Inflate" replay: while a sweep is running, ease its
    // radius from MIN_BALLOON_RADIUS up to the rest target over
    // BALLOON_SWEEP_MS. Lives HERE rather than in tickRender because it keys
    // off ABSOLUTE time (now - balloonSweepStartMs) exactly like the tween
    // samples above, not a per-mode render dt — and tickLogic runs
    // unconditionally every frame where tickRender's per-mode branches
    // early-return, so one poll here covers Points, Solid, and Surface. Flame
    // never arms the sweep (its handler lands once at rest). Direct reducer +
    // scene calls, not the onScalarControl
    // pipeline (this is session-only replay motion, not a user edit — no undo
    // checkpoint, no save, and critically it can never reach the
    // control-spec.ts effects that call cancelBalloonSweep, or the sweep
    // would cancel itself every tick). Both scene channels are pushed every
    // tick — setBalloonEchoRadius for the explorer echo,
    // setSurfaceBalloonRadius for the surface balloon — each equality-guarded
    // and inert for whichever renderer isn't active, exactly the same "push
    // both, let the setters no-op" idiom as applyDecodedSnapshot's load-time
    // push; the surface compute path reads the scene's stored rMult from its
    // own per-frame spec, so this is the complete set with nothing extra to
    // wire for that path. No tier changes needed for the surface march during
    // a sweep (the balloon spike's analysis): a sweeping frame is a PREVIEW
    // under the budget-capped rungs the interaction tier already uses, and
    // settle only ever arms once the view (and now the radius) is parked —
    // the sweep's own motion keeps invalidating the frame exactly like a
    // camera drag does. The rest pose fits the full-tier budget (measured
    // mandelbox-lens p95 131 steps < the 160-step full-tier cap), so an
    // unattended Inflate click always settles cleanly; only a user who
    // manually PARKS the slider mid-sweep on a lens monster (the
    // early-inflation transient, p95 215 steps at R=0.35rho) can reach a
    // settle whose deepest creases exhaust the budget — disclosed as softer
    // detail there, never a watchdog exposure (the bounded strip pump owns
    // that safety regardless of how expensive the frame gets).
    if (balloonSweepStartMs !== null) {
      const t = (now - balloonSweepStartMs) / BALLOON_SWEEP_MS;
      if (t >= 1) {
        balloonSweepStartMs = null;
        state = setBalloonRadius(state, DEFAULT_BALLOON_RADIUS);
      } else {
        const u = t * t * (3 - 2 * t); // smoothstep easing
        state = setBalloonRadius(
          state,
          MIN_BALLOON_RADIUS +
            (DEFAULT_BALLOON_RADIUS - MIN_BALLOON_RADIUS) * u,
        );
      }
      scene.setBalloonEchoRadius(state.balloonRadius);
      scene.setSurfaceBalloonRadius(state.balloonRadius);
      ui.updateLabels(state);
    }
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
    } else if (!evolutionModalOpen && !backdropCaptureHold && !viewWaits()) {
      fourDView.tick(dt);
    }
  }

  /**
   * The no-automatic-give-up verdict's legibility affordance: honest
   * coverage of the in-flight preview/settle, so the user — not a
   * prediction — decides whether a heavy pose is worth the wait. Called
   * every surface tick on both paths; null hides the row (instant renders
   * and settled frames, the common case). Compute settles — and compute
   * previews that outrun their wall budget at the floor rung — feed it from
   * onProgress ray tallies; the label's backend token says which engine
   * owns the session — WebGPU compute vs the WebGL tracer.
   */
  function syncSurfaceProgress(): void {
    // The label's backend token is the disclosure's minimal cut: after a day
    // of silently software-rendered sessions, "which engine is this?" must
    // not require the console breadcrumb.
    if (surfaceComputeRenderer !== null) {
      // Compute sessions: onProgress ray tallies feed the row, from the
      // settle and from the preview loop's unbudgeted completion pass alike.
      // Budgeted previews still never reach it — bounded work needs no
      // disclosure, and at 2s the first onProgress would barely fire before
      // the frame did, flickering the row through every drag. The preview
      // wins the tie: while a superseded settle is still noticing its
      // cancel(), the preview is the trace actually running.
      const preview = surfaceComputePreviewProgress;
      const fraction = preview ?? surfaceComputeSettleProgress;
      if (surfacePresentationMode === "glass") {
        ui.setGlassProgress(
          fraction === null
            ? surfaceSettled
              ? ""
              : "Preparing Glass…"
            : `${preview !== null ? "Preview" : "Full detail"} · WebGPU ${formatRenderPercent(fraction)}%`,
          fraction ?? 0,
        );
        return;
      }
      if (fraction === null) {
        ui.setSurfaceProgress(null);
        return;
      }
      // "(software)" rides the engine token: a SwiftShader-class
      // adapter must not read as the real GPU; the warning note carries
      // the full story.
      const engine = surfaceComputeRenderer.software
        ? "WebGPU (software)"
        : "WebGPU";
      ui.setSurfaceProgress({
        label: `${preview !== null ? "Preview" : "Full detail"} · ${engine}`,
        // The supersampling passes, disclosed the way the engine reason is —
        // TRAILING, so the coverage percentage stays the prominent read.
        // Silent through pass 1, which is the frame this row has always
        // described; from pass 2 it says why the percentage is still climbing
        // under an image that already looks finished.
        // Real light counts its own steps, so there it names itself instead.
        detail:
          preview !== null
            ? undefined
            : scene.surfaceRealLight
              ? "real light"
              : surfaceComputeSettleSample !== null &&
                  surfaceComputeSettleSample > 1
                ? `antialiasing pass ${String(surfaceComputeSettleSample)}/${String(surfaceComputeSettleSamples)}`
                : undefined,
        pct: formatRenderPercent(fraction),
        // The Skip button, on the engine it was originally reasoned would
        // never show one: a completion pass is a preview with a full render
        // to skip TO, which is the whole rule.
        skippable: preview !== null,
      });
      return;
    }
    const progress = scene.surfaceRenderProgress();
    if (progress === null) {
      ui.setSurfaceProgress(null);
      return;
    }
    const pct = formatRenderPercent(progress.fraction);
    // The trailing detail token says why compute passed on a fold system —
    // "compute unavailable" / "compute failed" — and stays absent when WebGL
    // is the natural engine. Trailing, so the engine token and percentage
    // keep the prominent read. A grinding preview is skippable: the Skip
    // button rides the row exactly while there is a full render to skip TO —
    // never during settles. The strip arm's supersampling passes are
    // disclosed exactly as the compute arm's are — trailing, silent through
    // pass 1, and BEHIND the engine-reason token when both apply, since why
    // this session is on WebGL at all outranks which pass it is on.
    // `fraction` already spans the whole sequence, so the percentage stays
    // monotone instead of resetting eight times.
    const detail = [
      surfaceWebglDetailToken,
      progress.phase === "settle" && progress.sample > 1
        ? `antialiasing pass ${String(progress.sample)}/${String(progress.samples)}`
        : null,
    ]
      .filter((token): token is string => token !== null)
      .join(" · ");
    ui.setSurfaceProgress({
      label:
        progress.phase === "preview"
          ? "Preview · WebGL"
          : "Full detail · WebGL",
      pct,
      detail: detail === "" ? undefined : detail,
      skippable: progress.phase === "preview",
    });
  }

  function tickRender(now: number, force: boolean): void {
    if (stopFocusPick && !(surfaceActive() && state.surface.depthOfField))
      endFocusPick();
    tickRenderModes(now, force);
    // Redraw the decorative image for the view just applied, in every mode.
    // Realtime only: a clip export follows the view in its own step, BEFORE
    // this, and must not launch a new asynchronous job after that frame's
    // settle point. A capture holding the tracer has its background already.
    if (
      !force &&
      offlineExport === null &&
      motionExportStop === null &&
      !surfaceCaptureFlight
    ) {
      flameBackdropViewRefresh.tick(
        flameBackdropView(),
        flameBackdropRestOnly(),
      );
    }
    // A dip's opaque veil changes every frame even when nothing traced.
    scene.finishVeilFrame();
  }

  function tickRenderModes(now: number, force: boolean): void {
    syncLightGuideCapture();
    if (roundedGlassActive()) {
      lastMotionTickMs = now;
      try {
        tickGlass(now, force);
      } catch (error) {
        failGlass(error);
      }
      return;
    }
    if (state.renderMode === "solid") {
      // Flat Solid is world-space: the camera turntable is independent of
      // voxel accumulation, so it remains live without restarting or
      // preventing convergence. Non-flat Solid bakes the 4D rotor into its
      // worker snapshot and keeps that different mechanism parked.
      if (!viewIs4D) {
        const dt = Math.min((now - lastMotionTickMs) / 1000, 0.1);
        lastMotionTickMs = now;
        // An offline driver's frames own the camera: the motion clip
        // advances this same turntable itself in stepFrame (a live-loop tick
        // interleaving its own advance would double the authored rate), and
        // the timeline export parks on authored poses. The realtime
        // recorder is NOT one of these — it exists to record this motion.
        if (
          autoOrbitOn &&
          motionExportStop === null &&
          offlineExport === null &&
          !evolutionModalOpen &&
          !backdropCaptureHold &&
          !viewWaits() &&
          !gestures.gestureActive() &&
          !cameraTween.poseGliding
        ) {
          orbit.spherical.theta -= dt * AUTO_ORBIT_RATE * autoOrbitSpeed;
        }
      }
      // Unlike the flame's frozen view, the volume is world-space: keep
      // applying the live orbit camera so the user can keep looking around
      // while accumulation converges.
      scene.applyCamera(orbit);
      const renderedSolid = scene.needsRender || recorderActive || force;
      if (solidSession.hasFirstFrame) {
        if (renderedSolid) scene.renderSolid();
      } else {
        // Keep showing the live explorer (fog + point cloud) until the
        // worker's first grid lands, avoiding a flash of an empty volume
        // during the worker startup gap.
        scene.updateFog();
        if (renderedSolid) scene.render();
      }
      if (!force) governResolution(now, renderedSolid);
      return;
    }
    if (surfaceActive()) {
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
      // below skips the shared viewIs4D block, so this branch owns its own
      // motion dt, exactly like that block's (clamped for the same
      // backgrounded-tab reason).
      if (surfaceSessionIs4D) {
        const dt4 = Math.min((now - lastMotionTickMs) / 1000, 0.1);
        lastMotionTickMs = now;
        // The ambient tumble PARKS in surface mode: every tick would
        // invalidate the frame, pinning the tier scheduler in preview so the
        // settle never arms — on non-trivial systems not even the preview
        // completes between ticks. Directed pose glides (timeline legs) stay
        // live — they are finite, and the settle arms the moment one lands —
        // and user motion (Shift-drag rotor, slice slider) still flows
        // through setSurface4View below. The user's tumble preference is
        // untouched; the projection view resumes it on exit. The panel hides
        // the tumble speed in-mode (ui.ts's syncViewRows) and explains the
        // parked shared preference beside it.
        if (fourDTween.active) advanceFourDPose(dt4);
        // A capture owns the tracer's uniforms: pushing a live
        // rotor/w-slice between two pump calls of a drain would trace the
        // frame's remaining rows at a DIFFERENT hyperplane from the ones
        // already written, and the export would be a PNG split across two
        // poses. The pose itself keeps advancing — a timeline leg runs on
        // an absolute schedule, so pausing it here would desync every leg
        // after it — and only the PUSH waits; the first tick past the
        // export sends whatever pose the glide actually reached.
        pushSurface4View();
      }
      // A grid the worker delivered while a capture held the tracer lands on
      // the first tick that owns the uniforms again — before this frame's
      // arms, so nothing traces half-gridded.
      if (!surfaceCaptureFlight && pendingSurfaceGrid !== null) {
        const parked = pendingSurfaceGrid;
        pendingSurfaceGrid = null;
        applySurfaceGrid(parked.grid, parked.ticket);
      }
      // A backdrop edit is a compositing-only invalidation once any Surface
      // image exists. Repaint that cached trace before the tier scheduler:
      // renderNeeded remains reserved for camera/DE/material changes, so this
      // cannot arm a preview or throw away a settled frame.
      if (!surfaceCaptureFlight && scene.surfaceCompositeNeeded) {
        scene.presentSurfaceComposite();
      }
      ui.setSurfaceFocusInView(scene.surfaceFocusInView);
      if (surfaceSession.hasFirstFrame) {
        // The interaction tier split (strips and all): an invalidated frame
        // traces the cheap preview immediately — a drag's first tick can
        // never hitch on a full trace — and once the view has been quiet for
        // TIER_SETTLE_MS the full-quality frame renders as an INTERRUPTIBLE
        // strip job spread across animation frames, sharpening the parked
        // preview progressively; any fresh invalidation abandons it and
        // previews instead. Offline-export frames (force) bypass the
        // scheduler — they run on the virtual clock and are keepsakes, always
        // full (renderSurface's full tier strips synchronously, so even those
        // submissions stay bounded). A recorder repaint of a PARKED view
        // re-presents the settled image when one exists (a re-trace would
        // spend seconds of GPU on an identical frame) and repaints the
        // preview otherwise; a recorded drag captures the preview frames the
        // user actually saw.
        if (surfaceCaptureFlight || surfaceFocusLookup) {
          // A Save-PNG capture owns the tracer. It yields so its modal can
          // paint and its Cancel can be clicked, which means this tick runs
          // DURING the export — and every arm below would fight it (the
          // compute arms open with renderer.cancel(); the strip arms re-size
          // the target being drained and overwrite the frozen full-tier
          // uniforms). The progress sync still runs so the in-panel row
          // clears: while the modal is up, IT owns the disclosure, and a
          // stale "Full detail 43%" behind the scrim would outlive the job it
          // described.
          syncSurfaceProgress();
        } else if (surfaceComputeRenderer) {
          // The WebGPU compute path: async bounded-pass frames instead of
          // scissor strips — same tier clock, same preview/settle
          // choreography, presented through the shared blit. The strip
          // machinery below never arms in this mode.
          surfaceComputeTick(now, force);
          syncSurfaceProgress();
        } else if (
          force &&
          legDip !== null &&
          !scene.needsRender &&
          scene.presentSurfaceComposite()
        ) {
          // A dip's arrival holds still until the dip ends, so an export
          // re-presents its last full trace under the fading veil rather
          // than tracing the same frame again (MEASURED on SwiftShader's 4D
          // tracer: about 36 s a frame).
        } else if (force) {
          scene.abandonSurfaceSettle();
          surfaceSettled = false;
          surfaceSettlePending = false;
          // A dip's opaque veil hides the whole frame, so an export spends
          // no full trace under it (finishVeilFrame lays the veil alone).
          if (!scene.veilOpaque) scene.renderSurface("full");
        } else {
          const tier = surfaceRenderTier.frame(
            now,
            scene.needsRender || surfaceWebglPreviewPending,
          );
          if (tier === "preview") {
            scene.abandonSurfaceSettle();
            surfaceSettled = false;
            surfaceSettlePending = false;
            if (!surfacePreviewsEnabled) {
              // Previews off: the pane freezes on its last frame while the
              // view moves — consume the invalidation so the tier clock can
              // quiet, and let the settle below develop the new pose over the
              // held image once it fires.
              surfaceWebglPreviewPending = false;
              scene.clearRenderNeeded();
            } else if (scene.surfacePreviewActive) {
              // Latest-wins COALESCING — kickSurfaceComputePreview's
              // rule, which the strip path never got. renderSurface("preview")
              // ARMS a fresh job, discarding the in-flight one's partial, so
              // on a renderer where a preview spans frames every invalidation
              // killed the job before it could present: a continuous drag
              // painted NOTHING for its whole duration, while the row read
              // "Preview · WebGL 0%" and previewActive stayed true (measured
              // under SwiftShader at 100ms move cadence: 6s of drag, the
              // canvas byte-identical at every 300ms sample — the tier's
              // "every move traces a quick preview" promise delivering the
              // opposite of a preview).
              //
              // Step the job instead and leave the invalidation LATCHED —
              // nothing but the arm below consumes scene.needsRender — so the
              // next job arms at the freshest camera, exactly as the compute
              // loop re-reads its `pending` after each completed frame. Pose
              // coherence is free here: armSurfacePreview snapshots the
              // camera into uniforms (setSurfaceFrameUniforms), so a job that
              // spans frames traces ONE pose rather than tearing across the
              // gesture. A device that finishes a preview inside its arming
              // call — every healthy GPU on a fold-free system — never
              // reaches this branch, and behaves exactly as before.
              scene.stepSurfacePreview();
            } else {
              surfaceWebglPreviewPending = false;
              scene.renderSurface("preview");
            }
          } else {
            // The settle verdict fires on the tier clock, but on systems
            // whose previews span frames (the bounded strip jobs) the
            // preview may still be mid-flight — let it finish first: it
            // is the cheapest route to a COMPLETE image of the parked
            // view, and beginning the full-resolution job now would both
            // abandon that progress and seed itself from a partial.
            if (tier === "full") surfaceSettlePending = true;
            if (scene.surfacePreviewActive) scene.stepSurfacePreview();
          }
          // The !surfaceSettleActive guard exists for the skip path — a skip
          // inside the TIER_SETTLE_MS window begins the settle at once, and
          // the clock's own late "full" verdict must not restart the running
          // job it was a duplicate of.
          if (
            !scene.surfacePreviewActive &&
            surfaceSettlePending &&
            !scene.surfaceSettleActive
          ) {
            surfaceSettlePending = false;
            // With previews off there is no preview of this pose to seed
            // from — hold the target's own last settled frame instead.
            scene.beginSurfaceSettle(
              surfacePreviewsEnabled ? "preview" : "hold",
            );
          }
          syncSurfaceProgress();
          if (scene.surfaceSettleActive) {
            if (scene.stepSurfaceSettle()) {
              // A settle that ran against a dead context publishes nothing
              // (no census, no present — the pump aborted at its first
              // queueful), and the honest user-facing outcome is the render
              // error banner, not a silent dark pane that reads as "the
              // system rendered nothing".
              if (scene.takeSurfaceSettleContextLost()) {
                console.warn(
                  "Surface render: the WebGL context was lost mid-frame.",
                );
                showRenderError(
                  "WebGL context lost — the frame did not render. Try reloading.",
                );
              }
              // The WebGL arm's half of the blank-frame notice. Same
              // question, same units and the same five conditions as the
              // compute arm's (see runSurfaceComputeSettle): the first settle
              // only, and only a frame that FINISHED — which here is what a
              // true return means, the strip settle having no cost ceiling to
              // truncate against. The coverage fraction comes off the alpha
              // flag the tracer writes, counted in the readback the
              // supersampling accumulator already pays for.
              const firstSettle = !surfaceSettled;
              surfaceSettled = true;
              const drawn = scene.surfaceCoveredFraction;
              if (
                firstSettle &&
                surfaceBlankNotice &&
                drawn !== null &&
                drawn < SURFACE_BLANK_HIT_FRACTION
              ) {
                surfaceBlankNotice();
              }
            }
          } else if (recorderActive && !scene.surfacePreviewActive) {
            // Previews off: no re-trace — captureStream freezes on the
            // last painted frame, which is exactly what the pane shows.
            if (surfaceSettled) scene.presentSettledSurface();
            else if (surfacePreviewsEnabled) scene.renderSurface("preview");
          }
        }
      } else {
        scene.updateFog();
        if (scene.needsRender || recorderActive || force) scene.render();
      }
      // The preview/settle tier owns surface-mode cost, so the resolution
      // ladder takes its flame-style restore path here (see
      // governResolution) — the settled still displays at full resolution.
      if (!force) governResolution(now, false);
      return;
    }
    if (state.renderMode === "flame") {
      // Keep drawing the frozen explorer view (already-applied camera, no
      // further orbit input while the flame render is active) until the
      // worker's first image lands, then switch over — avoids a flash of the
      // flame canvas's stale contents during the worker startup gap.
      // A continuous-motion block restarts the accumulation every frame;
      // keep showing the last flame image rather than flashing the
      // explorer between a restart and its first chunk.
      if (flameSession.hasFirstFrame || motionBlock !== null) {
        if (scene.needsRender || recorderActive || force) scene.renderFlame();
      } else {
        if (scene.needsRender || recorderActive || force) scene.render();
      }
      // Flame mode takes governResolution's restore path (frozen stills
      // display at full resolution); rendered is moot there.
      if (!force) governResolution(now, false);
      return;
    }
    // A collection show left HOLDING in the points view means the render it
    // was waiting on went away without completing — the user pressed Back, or
    // the render errored out (both land here via the sessions' exits,
    // whichever path they took). Resume it as the points show it now is, with
    // a fresh dwell on whatever is on screen. One comparison per frame, and
    // unreachable while the show is genuinely waiting — a hold is only ever
    // taken together with a flame/solid mode, whose early returns sit above.
    if (driftShow.holding) driftShow.resumeAfter(DRIFT_DWELL_MS);
    // The timeline's twin, with one more condition: a timeline hold starts at
    // the render keyframe's LAUNCH (launchTimelineLeg), so holding-in-points
    // is also the leg's ordinary morph and the terminal request's in-flight
    // gap — phases where the mode hint is still armed for the render this
    // hold awaits. Only once it has been consumed (the render entered, then
    // exited early: Back, or a worker error) does a points-mode hold mean the
    // completion signal is never coming — resume, so the schedule dwells the
    // step's own holdMs on the points cloud now showing and the show goes on
    // (the drift stance above). A Surface entry deferred behind the
    // session door's adapter re-probe has consumed the hint without
    // entering yet; its completion signal IS coming, so the hold stands
    // until the probe lands (surfaceEntryProbe).
    if (
      timelinePlayer.holding &&
      loadHints.mode === null &&
      !surfaceEntryPending()
    ) {
      timelinePlayer.resume();
    }
    // One clamped dt for both kinds of automatic motion (4D tumble / 3D
    // auto-orbit — mutually exclusive by viewIs4D). Clamp it: a backgrounded
    // tab suspends RAF (and a render's early returns skip this path
    // entirely), and an unclamped catch-up delta would violently snap the
    // orientation on refocus/exit.
    const dt = Math.min((now - lastMotionTickMs) / 1000, 0.1);
    lastMotionTickMs = now;
    if (
      !viewIs4D &&
      autoOrbitOn &&
      !evolutionModalOpen &&
      !backdropCaptureHold &&
      !viewWaits() &&
      !gestures.gestureActive() &&
      !cameraTween.poseGliding
    ) {
      // Turntable: a slow rightward-drag-signed theta advance, before
      // applyCamera so it lands on this frame. Pure camera motion — no RNG,
      // no regenerate and no per-frame save. A CameraPose snapshot is still
      // captured whenever the current document is explicitly saved/shared
      // (or another edit persists it). Paused while the user's hand is on the
      // canvas (same theta a drag writes); composes
      // freely with the auto-fit tween (radius/target) — but NOT with a
      // timeline leg's pose glide, the one camera motion that owns theta
      // itself, so it pauses for that too.
      orbit.spherical.theta -= dt * AUTO_ORBIT_RATE * autoOrbitSpeed;
    }
    scene.applyCamera(orbit);
    scene.updateFog();
    if (viewIs4D) {
      // Advance the pose and push the rotor every 4D frame, paused or not —
      // 16 floats/frame is nothing and it keeps one code path.
      // lastMotionTickMs (above) still advances while paused, so resuming
      // doesn't replay the gap as a jump. The point color re-derives
      // in-shader from the new rotation, so nothing else needs updating per
      // frame.
      advanceFourDPose(dt);
      scene.setRot4(fourDView.matrix());
      if (state.renderStyle === "glow" && fourDResult) {
        // The 4D composer blooms the dedicated additive projection material,
        // so feed it the same density-adaptive exposure as flat Glow. Its
        // outlier-trimmed frameRadius is rotation-invariant under the view
        // rotor and is the 4D twin of the flat frameBounds radius below.
        scene.setGlowExposure(
          glowExposure(
            fourDResult.count,
            fourDResult.frameRadius,
            orbit.spherical.radius,
            (scene.camera.fov * Math.PI) / 180,
            scene.renderer.domElement.clientHeight,
          ) * state.glowBrightness,
        );
      }
    } else if (state.renderStyle === "glow" && lastResult) {
      // Density-adaptive glow brightness: dim dense clouds, brighten sparse
      // ones. state.glowBrightness then layers the user's manual override on
      // top — auto-exposure only sees the *average* screen density, so local
      // density swings still need a hand-tuned correction. The density
      // estimate reads the outlier-trimmed frameBounds, not the raw min/max
      // bounds: it wants the box where the mass actually is, and on an
      // outlier-heavy system the raw box's flung stragglers inflate the
      // projected area, under-estimating density and blowing the glow out
      // toward white.
      const b = lastResult.frameBounds;
      const dx = b.maxX - b.minX;
      const dy = b.maxY - b.minY;
      const dz = b.maxZ - b.minZ;
      const boundsRadius = Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.5;
      scene.setGlowExposure(
        glowExposure(
          lastResult.count,
          boundsRadius,
          orbit.spherical.radius,
          (scene.camera.fov * Math.PI) / 180,
          scene.renderer.domElement.clientHeight,
        ) * state.glowBrightness,
      );
    }
    // The "Watch it build" replay: while one is active, draw only the
    // buffer's first `revealed` points (generation order — see
    // scene.setDrawCount), ride the cursor on the newest landing (re-posed
    // every frame, so in 4D it follows the tumble), tick the visible point
    // count, and narrate the current phase. Once the replay's done-linger
    // expires it goes idle by itself; the still-set caption marks the display
    // as needing that one final cleanup.
    const replayFrame = buildReplay.frame();
    if (replayFrame !== null) {
      scene.setDrawCount(
        replayFrame.phase === "done" ? null : replayFrame.revealed,
      );
      scene.setReplayCursor(replayFrame.cursor);
      ui.setReplayPointCount(replayFrame.revealed);
      // The spotlight tour: re-bake the dimmed colors only when the
      // spotlighted map changes (once per step, and once more for the null
      // that restores the finale's full colors — never per frame).
      if (replayFrame.spotlight !== replaySpotlight) {
        applyReplaySpotlight(replayFrame.spotlight);
      }
      // Guide-box emphasis rides the story: the hop phase flashes the box of
      // the map the cursor point just landed in, the spotlight phase pins it
      // on the spotlighted map; every other phase clears it.
      // setGuideHighlight compares first, so the per-frame repeats are free.
      scene.setGuideHighlight(
        replayFrame.phase === "hop"
          ? replayLandingMap(replayFrame.cursor)
          : replayFrame.spotlight,
      );
      if (replayFrame.caption !== replayCaption) {
        ui.setReplayCaption(replayFrame.caption);
        replayCaption = replayFrame.caption;
      }
    } else if (replayCaption !== null) {
      endReplayDisplay();
    }
    // Render on demand: every visual change above marked the scene
    // dirty through its setter (per-frame setters compare first), so a frame
    // where nothing moved skips the GPU entirely — the compositor keeps
    // showing the last painted frame. Recording forces painting: the canvas
    // capture stream emits frames only on paint.
    const rendered = scene.needsRender || recorderActive || force;
    if (rendered) scene.render();
    if (!force) governResolution(now, rendered);
  }
  // Service-worker registration closes the boot, inside main rather than
  // at module scope: the isolation reload discards this page, so it is handed a
  // callback that captures what the reloaded one cannot recover on its own —
  // a flush so the document in the hash is the CURRENT one rather than
  // whatever survived the save debounce, and the session-only state this
  // boot's consumeIsolationHandoff reads back. A scene still on its way has
  // yet to bring its camera, its 4D turn and its renderer, so the reload
  // waits for it, and for a Surface entry not decided yet; a camera still
  // gliding arrives at once. Wiring it here rather than at module scope is
  // what puts `state`/`editSession` in reach; the registration itself is
  // unaffected by the later call, since register-sw schedules its own work off
  // `load` (or immediately, when it already knows this page is about to reload
  // for isolation).
  registerServiceWorker({
    onUpdateAvailable: showUpdateBanner,
    onBeforeIsolationReload: async () => {
      while (loadHints.owed || surfaceEntryPending()) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      cameraTween.finish();
      editSession.flush();
      saveIsolationHandoff({
        renderMode: state.renderMode,
        surfaceFitOwed,
        viewHeld: openedLink.holdsView,
      });
    },
  });

  if (new URLSearchParams(window.location.search).has("backdropstate")) {
    Object.assign(window, {
      __backdropState: () => ({
        busy: flameBackdropGenerator.busy,
        shown: liveBackgroundSource === "flame",
        fourD: viewIs4D,
        view: flameBackdropView(),
        delivered: flameBackdropDeliveredView,
        ...scene.flameBackdropPlacement(),
      }),
    });
  }

  if (new URLSearchParams(window.location.search).has("glassstate")) {
    Object.assign(window, {
      __glassState: () => {
        const flight = glassFlight;
        return {
          mode: state.renderMode,
          firstFrame: glassSession.hasFirstFrame,
          settled: !!flight?.settled && flight.settled === flight.input?.key,
          dimension: flight?.input?.picture.pose ? 4 : 3,
          pose: flight?.input?.picture.pose ?? null,
          camera: flight?.input?.picture.frame.camera ?? null,
          zoom:
            flight?.input &&
            glassCoreZoom(
              flight.input.picture.ball.extent,
              orbit.target,
              flight.input.picture.frame.camera,
            ),
          revision: flight?.revision ?? 0,
          // The look, surroundings and room the current picture was built
          // with: the room's pattern is -1 for no floor.
          look: flight?.input?.picture.settings.look ?? null,
          surroundings: flight?.input?.picture.settings.surroundings ?? null,
          room: (() => {
            const room = flight?.input?.picture.frame.room;
            return room
              ? floorProbe({
                  pattern: room.pattern,
                  tileScale: room.tileScale,
                  emission: room.emission,
                  albedo: room.floorAlbedo,
                  pentagrid: room.pentagrid?.block,
                })
              : null;
          })(),
          previewCount: flight?.previewCount ?? 0,
          timing: flight?.timing,
          software: flight?.device?.gpu.software,
          adapter: flight?.device?.gpu.label,
        };
      },
    });
  }

  // `?surfacestate`'s read-only settle disclosure — see
  // SurfaceStateProbe. Installed last so every piece of state it closes
  // over exists; the query survives the isolation reload with the rest of
  // the URL, so a script that asked for it keeps it.
  if (new URLSearchParams(window.location.search).has("surfacestate")) {
    const stripDiagnostics = new URLSearchParams(window.location.search).has(
      "stripdiag",
    );
    window.__surfaceState = () => {
      const inSurface = surfaceActive();
      const compute = inSurface ? surfaceComputeRenderer : null;
      // A synchronous edit invalidates the current picture before the next
      // animation frame consumes the trace dirty bit.
      const completed = surfaceSettled && !scene.needsRender;
      const census =
        !inSurface || !completed
          ? null
          : compute !== null
            ? surfaceComputeSettledRayCensus
            : scene.surfaceRayCensus;
      const strips =
        stripDiagnostics && inSurface && compute === null
          ? scene.surfaceStripDiagnostics()
          : null;
      return {
        mode: state.renderMode,
        engine: !inSurface ? null : compute !== null ? "compute" : "webgl",
        // The session's decided boundary backend (the stamp the GLSL
        // fallback's material carries and the compute spec packs) — the
        // lane-live signal the transport gates read: a transmission
        // fixture is live only where the routing ADMITTED the session.
        opticsBackend: !inSurface ? null : (sessionOpticsBackend ?? null),
        backend: !inSurface
          ? null
          : compute !== null
            ? {
                label: compute.adapterLabel ?? null,
                software: compute.software,
              }
            : { label: webglRendererLabel, software: webglSoftware },
        // Return a fresh object so a diagnostics consumer cannot mutate the
        // retained evidence for the live session.
        census: census === null ? null : { ...census },
        ...(state.surface.lighting
          ? {
              lightingVisibility:
                compute !== null &&
                completed &&
                surfaceLightingVisibility !== null
                  ? { ...surfaceLightingVisibility }
                  : null,
            }
          : {}),
        firstFrame: surfaceSession.hasFirstFrame,
        // Which session is live (every entry bumps it) and the
        // continuous-motion block running in it: a block leg that morphs in
        // place adds swaps without moving the session.
        session: surfaceCompileToken,
        motionBlock:
          surfaceMotionBlock === null
            ? null
            : {
                session: surfaceMotionBlock.sessionToken,
                swappable: surfaceMotionBlock.session !== null,
                leg: surfaceMotionBlock.leg !== null,
                pose:
                  surfaceMotionBlock.view.baseRotor !== null
                    ? [...fourDView.pose().pair.p, ...fourDView.pose().pair.q]
                    : [orbit.spherical.theta],
                camera: {
                  target: [...orbit.target],
                  radius: orbit.spherical.radius,
                  phi: orbit.spherical.phi,
                  fov: orbit.fov,
                  roll: orbit.roll,
                },
                sliceW: surfaceSessionIs4D ? scene.surfaceSliceW : null,
                blend: surfaceMotionBlockLastSwap?.blend ?? null,
                onDocument:
                  surfaceMotionBlockLastSwap === null
                    ? null
                    : canonicalJson(surfaceMotionBlockLastSwap.system) ===
                      canonicalJson(morphSystemOf(state)),
                maps:
                  surfaceMotionBlockLastSwap?.system.transforms.filter(
                    (t) => (t.weight ?? 1) > 0,
                  ).length ?? null,
                carve: surfaceMotionBlockLastSwap?.system.mengerTwist ?? null,
              },
        motionBlockSwaps: surfaceMotionBlockSwaps,
        realLight: inSurface ? scene.surfaceRealLightShown : 0,
        motionBlockEntries: surfaceMotionBlockEntries,
        // The veil a dipping leg lays over the canvas (leg-dip.ts), as the
        // next paint draws it, or null.
        veil: scene.veilShown,
        floors: (() => {
          const floors = scene.presentationFloors();
          return {
            solid: floorProbe(floors.solid),
            surface: floorProbe(floors.surface),
          };
        })(),
        settled: completed,
        settlePending: surfaceSettlePending,
        // The installed empty-space grid's identity (resolution, halfExtent,
        // live enabled flag) — which grid was actually built is the fact a
        // boot-to-boot determinism investigation reads, and the worker's
        // pilot may deliver a resolution the request only named as a
        // ceiling. Null while none is installed (gridless marching).
        grid: inSurface ? scene.surfaceGridInfo : null,
        previewActive:
          compute !== null
            ? surfaceComputePreviewFlight || surfaceComputePreviewPending
            : scene.surfacePreviewActive,
        settleActive:
          compute !== null
            ? surfaceComputeSettleFlight
            : scene.surfaceSettleActive,
        latticePresentation: inSurface
          ? surfaceLatticePresentation === null
            ? null
            : { ...surfaceLatticePresentation }
          : null,
        ...(stripDiagnostics
          ? {
              strips: strips
                ? {
                    ...strips,
                    scheduler: {
                      offlineExport: offlineExport !== null,
                      captureFlight: surfaceCaptureFlight,
                      needsRender: scene.needsRender,
                      previewPending: surfaceWebglPreviewPending,
                    },
                  }
                : null,
            }
          : {}),
      };
    };
  }

  // `?surfacetrace` opts the compute renderer's frame loop into
  // per-frame tracing (setSurfaceComputeTrace) — a capped ring buffer plus
  // a live console.debug feed, so a wedged frame's stuck await shows up
  // without shipping the instrumentation to every render. Diagnostics
  // only, off unless the URL asks, same convention as ?surfacestate above.
  if (new URLSearchParams(window.location.search).has("surfacetrace")) {
    const traceLog: string[] = [];
    setSurfaceComputeTrace((line) => {
      traceLog.push(line);
      if (traceLog.length > 6000) traceLog.splice(0, traceLog.length - 6000);
      console.debug(`[surfacetrace] ${line}`);
    });
    window.__surfaceTraceLog = traceLog;
  }

  // `?surfacemarchchunk=N` / `?surfacemarchsteps=S` / `?surfaceshadehits=H`
  // pin the compute frame loop's three sizing dials so each one's cost can be
  // priced against the width it runs at, independently of the estimate that
  // normally picks that width — the discriminating experiment the two-term
  // shade cost model's own record demands of any per-unit cost claim.
  // `?surfacefencegroup=N` pins the fourth dial, how many dispatches one
  // fence stands behind, where N=1 is the pre-grouping loop exactly.
  // `?surfacesichunk=N` pins a FIXED sphere-inversion glass continuation
  // quantum at session create, switching the per-submission ladder off.
  // `?surfacets=0` pins the measurement currency itself to the
  // fence-subtracted wall share, which is the GPU-side timestamp
  // instrument's A/B arm on a device that carries it. Diagnostics only,
  // same URL convention as ?surfacetrace above; see
  // setSurfaceComputeSchedulePins.
  {
    const params = new URLSearchParams(window.location.search);
    const pin = (name: string): number | null => {
      const raw = params.get(name);
      const n = raw === null ? NaN : Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= 1 ? n : null;
    };
    setSurfaceComputeSchedulePins({
      marchChunk: pin("surfacemarchchunk"),
      marchSteps: pin("surfacemarchsteps"),
      shadeHits: pin("surfaceshadehits"),
      fenceGroup: pin("surfacefencegroup"),
      siTransportChunk: pin("surfacesichunk"),
      siExactNormal: params.get("surfacesinormal") === "exact",
      siJointOff: params.get("surfacesijoint") === "0",
      siShapeOff: params.get("surfacesishape") === "0",
      siSpecOff: params.get("surfacesispec") === "0",
      siTransportLogOff: params.get("surfacesilog") === "0",
      timestamps:
        params.get("surfacets") === null
          ? null
          : params.get("surfacets") !== "0",
    });
  }

  animate();
}

// Window crash surface: boot failures are covered by the catch on main()
// below, but an uncaught exception or unhandled rejection during a session
// otherwise reaches only the console. The FIRST one latches the fatal-looking
// #error box; later ones stay console-only, so a mid-session storm cannot
// spam it (and a healthy boot must never show it — the live-site gate asserts
// #error empty). Neither handler calls preventDefault, so the browser's own
// console reporting is untouched, and both must never throw themselves.
let windowErrorLatched = false;
const describeCrash = (value: unknown): string => {
  try {
    if (value instanceof Error) return value.message;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    if (typeof value === "object" && value !== null) {
      // JSON.stringify returns undefined for exotic objects (a toJSON that
      // yields one), and an unbounded reason would flood the box.
      const text = JSON.stringify(value) ?? "";
      if (!text) return "unknown error";
      return text.length > 200 ? `${text.slice(0, 200)}…` : text;
    }
    return "unknown error";
  } catch {
    return "unknown error";
  }
};
window.addEventListener("error", (event) => {
  if (windowErrorLatched) return;
  windowErrorLatched = true;
  showError(
    `Something went wrong: ${describeCrash(event.message || event.error)}`,
  );
});
window.addEventListener("unhandledrejection", (event) => {
  if (windowErrorLatched) return;
  windowErrorLatched = true;
  showError(`Something went wrong: ${describeCrash(event.reason)}`);
});

void main().catch((error: unknown) => {
  showError(
    `Fractal Explorer could not start: ${
      error instanceof Error ? error.message : "unknown startup error"
    }`,
  );
});
