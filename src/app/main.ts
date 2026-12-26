import { createSceneBackdrop } from "./scene-backdrop";
import { createFlameSession } from "./flame-session";
import { createSolidSession } from "./solid-session";
import { createGlassSession } from "./glass-session";
import { createWorkerHost } from "./worker-host";
import { flameNotesSuffix } from "./scene-library";
import { createSceneAssets } from "./scene-assets";
import { createSceneLibrary } from "./scene-library";
import { createSceneRestore } from "./scene-restore";
import { createSceneNavigation } from "./scene-navigation";
import { GlassCompute } from "./glass-compute";
import { glassCoreZoom } from "../fractal/glass-core";
import {
  isFlatTransform,
  symmetryIsNonFlat,
  toTransform4,
} from "../fractal/affine4";
import { wSupport } from "./rotor4";
import { installColorPicker } from "./color-picker";
import { installColorPickerAnchor } from "./color-picker-anchor";
import { AUTO_ORBIT_RATE } from "./block-motion";
import { AppClock } from "./app-clock";
import { BlockViews } from "./block-views";
import { DriftPlayback } from "./drift-playback";
import { FlameMotionBlock } from "./flame-motion-block";
import { RenderProgress } from "./render-progress";
import { TimelinePlayback } from "./timeline-playback";
import type { FloorPentagrid } from "../fractal/pentagrid-floor";
import { FourDTween, FourDView, viewTransition } from "./four-d-view";
import type { FourDPose } from "./four-d-view";
import {
  buildColors,
  buildColors4,
  fourDColorNeedsAttribute,
  W_SIDE_PALETTES,
} from "../fractal/color";
import { buildBalloonFromBall } from "../fractal/balloon-de";
import { resolvePointTilingSession } from "../fractal/point-tiling-session";
import { isLatticeTilingSpec } from "../fractal/tiling";
import { type ResolvedLatticePresentation } from "../fractal/lattice-march";
import { emitterOnlySurfaceBandRefusal } from "../fractal/surface-de";
import {
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
  SurfaceComputeRenderer,
} from "./surface-compute";
import { SurfaceFrames } from "./surface-frames";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterTip,
} from "./surface-lighting-starters";
import { setSurfaceLighting, setSurfaceRealLight } from "./state";
import { Guides } from "./guides";
import { LightGuides } from "./light-guides";
import type { SurfaceRayCensus } from "./surface-ray-census";
import { isSoftwareRendererLabel, softwareWarningText } from "./render-backend";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
import {
  analyzeFinalSwirlRadiusControl,
  prepareFinalSwirlRadiusEdit,
} from "./swirl-radius-control";
import { SurfaceLegFrames } from "./surface-leg-verdict";
import { SurfaceLegVerdictClient } from "./surface-leg-verdict-client";
import {
  judgeSurfaceLegVerdict,
  type SurfaceLegVerdictRequest,
  type SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";
import { LegForecasts } from "./leg-forecasts";
import { FocusPicker, type FocusView } from "./focus-picker";
import { glassFocusInView, glassFocusMovedTo } from "./glass-room";
import { FOCUS_HINTS } from "./surface-focus-controls";
import { SurfacePictures } from "./surface-picture";
import { glassUsesExactSpheres } from "./surface-optics-backend";
import { drawsBlocksOf } from "./surface-session-facts";
import { resolveSurfaceExposure } from "../fractal/surface-exposure";
import { surfaceExposureStops } from "../fractal/real-light";
import { surfaceLightingEqual } from "../fractal/surface-lighting";
import { probeVariationSurface } from "./variation-surface-probe";
import {
  surfaceEligibilityOf,
  sphereInversionRenderModeRefusal,
  sphairahedronRenderModeRefusal,
  subjectRenderModeRefusal,
  type SurfaceEligibilityResult,
} from "./surface-eligibility";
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
import { DEFAULT_FLAME_BALLOON_ECHO_WEIGHT } from "../fractal/flame";
import type { FlameBalloonEcho } from "../fractal/flame";
import type { FlameWorkerCommand } from "./flame-worker-core";
import { CloudGenerator } from "./cloud-generator";
import { PendingLoadHints } from "./load-hints";
import { SurfaceGridRequests } from "./surface-grid-requests";
import { parseSurfaceQuery } from "./surface-query";
import { SurfaceMotionBlock } from "./surface-motion-block";
import { SurfaceSession } from "./surface-session";
import type { Opener } from "./surface-door";
import { WebgpuAccess } from "./webgpu-access";
import type {
  SurfaceGridRequest,
  SurfaceGridResult,
} from "./surface-grid-worker-core";
import type { CloudParams } from "./cloud-generator";
import { cloudIsNonFlat, documentCloudParams } from "./cloud-request";
import {
  cloudColorSlots,
  cloudHalfExtents4,
  cloudResultBalloonBall,
  generateCloud,
} from "./cloud-worker-core";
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
  PRESET_NAMES,
  presetTransforms,
} from "../fractal/presets";
import type { Preset } from "../fractal/presets";
import { clearCompositionBlocks } from "./preset-load";
import { chaosRowIsNonTrivial } from "../fractal/chaos-game";
import {
  buildPaletteLUT,
  CUSTOM_PALETTE_ID,
  resolvePalette,
} from "../fractal/palette";
import { mulberry32 } from "../fractal/rng";
import { EvolutionLab } from "./evolution-lab";
import { randomSystem } from "../fractal/random-system";
import {
  BOOT_CAMERA_POSITION,
  DEFAULT_CAMERA_FOV,
  MAX_DEEP_ZOOM_SURFACE_DEPTH,
  OrbitCamera,
  clampCameraFov,
  normalizeRoll,
  type CameraPose,
} from "./orbit";
import { FOUR_D_SLICE_WIDTH } from "./points-look";
import { pointsPicture } from "./points-picture";
import { FractalScene } from "./scene";
import { attachInteractions } from "./interactions";
import { registerServiceWorker } from "./register-sw";
import {
  consumeIsolationHandoff,
  saveIsolationHandoff,
} from "./isolation-handoff";
import type { RealLightRefusal } from "./surface-lighting-controls";
import { Ui } from "./ui";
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
  MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  pinCustomMeshAssets,
  setPinnedCustomMeshAssets,
} from "../fractal/mesh-shapes";
import {
  hydrateCustomMeshIds,
  hydrateSceneCustomMeshes,
} from "./custom-mesh-hydrator";
import { createExportProgress } from "./export-progress";
import { createStillExport, nextPaint } from "./still-export";
import { createExportWait } from "./export-wait";
import { sampledSolidStatusText } from "./solid-render-status";
import { EditSession, SAVE_DEBOUNCE_MS } from "./edit-session";
import type { ViewPose } from "./history";
import { OpenedLink } from "./opened-link";
import { createCanvasRecorder, formatElapsed } from "./recorder";

import { ClipNotes } from "./clip-notes";
import { downloadBlob } from "./download";
import { ClipMaker } from "./offline-export";
import { fixedClipRate, MotionClip } from "./motion-export";
import { PanelInset } from "./panel-inset";
import { TimelineClip } from "./timeline-clip";
import { createOfflineEncoder, offlineExportSupported } from "./video-encode";
import { AdaptiveResolution } from "./resolution-governor";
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
} from "./control-spec";
import type { ControlEffects } from "./control-spec";
import {
  decodeScene,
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
import { encodeFlameFile } from "./flame-file";
import { BALLOON_SWEEP_MS, hexToRgb01, MOBILE_BREAKPOINT } from "./constants";
import { MorphBudget } from "./morph-budget";
import type { Bounds, Transform, Vec3, Vec4 } from "../fractal/types";
import {
  ballFramingBounds,
  CameraTween,
  fourDFramingBounds,
} from "./camera-tween";
import { createBuildShowcase } from "./build-showcase";
import { MorphTween, MORPH_TWEEN_MS, type MorphSample } from "./morph-tween";
import { surfaceMotionKeyframe, TimelineStore } from "./timeline";
import { createTimelineEditor } from "./timeline-editor";
import { TimelinePlayer } from "./timeline-player";
import { createThumbnails } from "./thumbnail-patch";
import type { MorphSystem } from "../fractal/morph";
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
  const { assetStore, customMeshWires, customMeshBakeWires } =
    createSceneAssets();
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
  const surfaceQuery = parseSurfaceQuery(window.location.search);
  const webgpu = new WebgpuAccess(
    {
      supported: () => SurfaceComputeRenderer.supported(),
      askCard: () => SurfaceComputeRenderer.probeAdapterFresh(),
      now: () => nowMs(),
      onSurfaceChanged: () => refreshSurfaceEligibility(),
      onGlassChanged: () => refreshGlassEligibility(),
    },
    surfaceQuery.webglOnly,
  );

  function surfaceActive(): boolean {
    return surfaceSession.active;
  }

  function roundedGlassActive(): boolean {
    return state.renderMode === "glass" && surfaceSession.mode !== "glass";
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

  const clock = new AppClock();
  const nowMs = clock.now;
  const renderProgress = new RenderProgress();
  const adaptiveResolution = new AdaptiveResolution({
    on: () => state.adaptiveResolution,
    filmed: canvasFilmed,
    mode: () => state.renderMode,
    setScale: (scale) => scene.setResolutionScale(scale),
  });
  const clips = new ClipMaker({
    canvas: scene.canvas,
    clock,
    renderProgress,
    openEncoder: createOfflineEncoder,
    holdSize: (scale) => {
      adaptiveResolution.rest();
      if (scale !== undefined) scene.beginExportFrames(scale);
    },
    releaseSize: () => scene.endExportFrames(),
    center: () => panelInset.snap(),
    arrive: () => {
      cameraTween.finish();
      fourDTween.finish();
      snapMorph();
    },
    page: window,
    ui,
    download: downloadBlob,
  });
  /** Whether the canvas is being recorded, or made into a clip. */
  function canvasFilmed(): boolean {
    return recorder.recording || timelineClip.busy || motionClip.busy;
  }

  // Surface's pictures: a quick one while the view moves, the finished one once
  // it rests. That sees to what they cost.
  const surfaceFrames: SurfaceFrames = new SurfaceFrames({
    scene,
    ui,
    facts: () => surfaceSession.facts,
    active: surfaceActive,
    inGlass: () => surfaceSession.mode === "glass",
    hasFirstFrame: () => surfaceSession.hasFirstFrame,
    samples: effectiveSurfaceSettleSamples,
    recording: () => recorder.recording,
    fadingIn: () => timelinePlayback.dips,
    viewMovedAside: () => panelInset.px > 0,
    swapDue: () => surfaceMotion.swapDue,
    nextFrame: () => new Promise(requestAnimationFrame),
    onFinished: (picture) => {
      if (surfaceSession.mode === "glass") noteRenderProgress("glass", 1, 1);
      clipNotes.pictureDrawn(picture);
    },
    onBroken: () => surfaceSession.enterWithoutWebgpu("failed"),
    showError: showRenderError,
  });
  const surfaceGrid = new SurfaceGridRequests({
    scene,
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
    meshes: () => {
      const document = currentDocument();
      return {
        assets: customMeshWires(document),
        bakes: customMeshBakeWires(document),
      };
    },
    override: surfaceGridOverride,
  });
  const surfaceSession: SurfaceSession = new SurfaceSession({
    scene,
    ui,
    webgpu,
    frames: surfaceFrames,
    grid: surfaceGrid,
    createRenderer: (...ask) => SurfaceComputeRenderer.create(...ask),
    query: surfaceQuery,
    doc: () => surfaceMotion.entryDocument(),
    renderMode: () => state.renderMode,
    samples: effectiveSurfaceSettleSamples,
    fitCamera: (bounds) => {
      const { fov, aspect } = scene.camera;
      cameraTween.fitToBounds(bounds, { fov, aspect });
    },
    placeSlice: placeSurfaceSlice,
    sliceIsThick: () => fourDView.sliceThickness > 0,
    refreshLightGuides: () => lightGuides.refresh(),
    refreshBalloonPalette: syncBalloonPaletteToScene,
    refuse: refuseRenderer,
    showError: showRenderError,
    refreshUi,
    onEntered: (mode) => {
      renderProgress.restart(mode);
      state = setRenderMode(state, mode);
      trackAutoBackground();
      refreshUi();
    },
    onRendererChanged: () => {
      if (surfaceFrames.compute.renderer === null) clipNotes.sessionChanged();
      updateSoftwareRendererNote();
    },
    onReady: () => {
      guides.refresh();
      refreshUi();
    },
    onFirstPicture: (mode) => {
      thumbnails.firstFrame(mode);
      // Exact spheres have the Glass button's own progress, and are finished
      // with their finished picture.
      if (mode === "surface") noteRenderProgress(mode, 1, 1);
      else renderProgress.changed();
    },
    onLeft: (replaced) => {
      if (!replaced) {
        state = setRenderMode(state, "points");
        trackAutoBackground();
      }
      thumbnails.dropStale();
      guides.refresh();
      refreshUi();
      // A show or an export may have waited for this session.
      renderProgress.changed();
    },
    onWaitOver: () => renderProgress.changed(),
  });
  const recorder = createCanvasRecorder(scene.canvas, {
    onStateChange: (recording) => {
      // Before any frame after captureStream() can paint.
      lightGuides.followClip();
      ui.setRecordingState(recording ? formatElapsed(0) : null);
      if (!recording) timelineClip.recordingEnded();
    },
    onTick: (seconds) => {
      ui.setRecordingState(formatElapsed(seconds));
    },
    onError: (message) => {
      console.error(`Video recording: ${message}`);
      timelineClip.recordingEnded();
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

  // Automatic motion waits while its dialog is open: a root keeps the view it
  // is opened on, and A and B are compared at rest.
  const evolutionLab = new EvolutionLab({
    ui,
    collection,
    currentDocument: () => currentDocument(),
    loadScene: async (scene, arrival, renderer) => {
      const loaded = await loadSceneSnapshot(scene, false, arrival);
      if (loaded && renderer === "surface") loadHints.armMode("surface");
      return loaded;
    },
    cancelSceneLoad: () => cancelSceneLoad(),
    saveToCollection: (encoded) => saveDocumentToCollection(encoded),
    hydrateMeshes: async (ids) => {
      if (ids.length > 0) await hydrateCustomMeshIds(ids, assetStore());
    },
    settleView: () => {
      stopShows({ notify: true });
      cameraTween.finish();
      const fourDGlideLanded = fourDTween.active;
      fourDTween.finish();
      if (fourDGlideLanded) applyFourDPose(fourDView.pose());
      scene.applyCamera(orbit);
    },
    morphKeyframe: () => surfaceMotionKeyframe(timeline.all())?.encoded ?? null,
    morphVerdict: (...leg) => legForecasts.judge(...leg),
    rollSeed,
    nextFrame: (run) => requestAnimationFrame(run),
    surfaceShown: () => rendererShown() === "surface",
    pictureView: () => ({
      width: window.innerHeight * scene.camera.aspect,
      height: window.innerHeight,
    }),
    pointsPicture,
    surfacePictures: new SurfacePictures(() => webgpu.available),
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
  const fourDTween = new FourDTween(fourDView, nowMs, prefersReducedMotion);

  // The camera's glides: onto a freshly generated attractor, and to the saved
  // view of a keyframe. A whole-system load (a preset, Surprise Me) can leave
  // the camera pointed at empty space or buried inside the new cloud, so its
  // request carries `fit`, and applyCloudResult frames the cloud that lands.
  // theta/phi stay: only the distance and the point being orbited move.
  // Regenerate and geometry edits never do this: they would fight the user's
  // own framing.
  const cameraTween = new CameraTween(orbit, nowMs, prefersReducedMotion);

  // A loaded document's 4D pose rides loadHints above — the
  // render-mode-hint pattern applied to the VIEW: loadEncodedScene /
  // restoreSnapshot / a timeline leg arm it right after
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
  // Automatic motion waits the same way for a view a link brought.
  const openedLink = new OpenedLink(() => {
    ui.setMotionHeld(openedLink.holdsView);
    ui.updateLabels(state);
  });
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
  surfaceFrames.previews = viewerPrefs.surfacePreview !== false;
  // Programmatic `checked` writes fire no change event, so this seed cannot
  // re-enter the handler (which would re-save the pref at boot).
  ui.setSurfacePreviewToggle(surfaceFrames.previews);
  // Light markers over Surface and Solid renders: per browser, off until asked.
  const lightMarkers = viewerPrefs.lightMarkers === true;
  ui.setLightMarkersToggle(lightMarkers);

  const guides = new Guides({
    scene,
    doc: () => state,
    fourD: () => viewIs4D,
    buildWatched: () => showcase.active,
  });
  const lightGuides = new LightGuides(
    {
      scene,
      doc: () => state,
      editorOpen: () => ui.surfaceLightingEditorOpen(),
      clipRuns: canvasFilmed,
      escapeRadius: () =>
        surfaceActive() ? surfaceSession.facts.forwardRadius : null,
      cloudBounds: attractorFramingBounds,
      subjectBall: () => guides.subjectBall(),
    },
    lightMarkers,
  );

  ui.setLinkRendererToggle(viewerPrefs.linkRenderer === true);

  // The time between frames for motion that goes on by itself: the 4D tumble,
  // and the camera's circle around a flat scene.
  const motionGap = clock.gap();
  // Measured once: the panel's width is fixed CSS, and asking for it with every
  // frame would force a layout.
  const panelWidthPx = document.getElementById("panel")?.offsetWidth ?? 300;
  const panelInset = new PanelInset({
    covered: () =>
      state.panelOpen && window.innerWidth > MOBILE_BREAKPOINT && !clips.making
        ? panelWidthPx
        : 0,
    gap: clock.gap(),
    reducedMotion: prefersReducedMotion,
    show: (px) => scene.setRightInset(px),
  });

  const showcase = createBuildShowcase({
    now: () => performance.now(),
    state: () => state,
    scene,
    ui,
    fourDView,
    fourD: () => viewIs4D,
    cloud3: () => lastResult,
    cloud4: () => fourDResult,
    tilingMatches: () => landedPointTilingMatchesAuthored,
    orbitOn: () => autoOrbitOn,
    orbit: (on) => {
      autoOrbitOn = on;
    },
    panel: (open) => {
      state = setPanelOpen(state, open);
    },
    wide: () => window.innerWidth > MOBILE_BREAKPOINT,
    points: () => switchRenderMode("points"),
    stopShows,
    snapMorph,
    prefersReducedMotion,
    refreshGuides: () => guides.refresh(),
    applyFourDColor,
    recolor,
  });
  // The replace-load system morph: when a preset load / Surprise Me / gallery
  // load replaces the system, the attractor tweens from the old shape to the
  // new one instead of snapping — see regenerateReplaced. The morph is
  // DISPLAY-ONLY session view state like the replay above: the document
  // becomes the target immediately (one "replace" undo checkpoint, debounced
  // save, URL hash all see only the target); only the stream of generation
  // requests is interpolated, sampled once per frame by animate()
  // (morph-tween.ts holds the timing/chaining; morph.ts the interpolation).
  const morphTween = new MorphTween();
  const workerSnapshot = {
    currentDocument,
    customMeshWires,
    fourDRenderSnapshot,
  };
  const backdrop = createSceneBackdrop({
    scene,
    fourDView,
    morphTween,
    liveSliceCenter,
    prefersReducedMotion,
    nowMs,
    ...workerSnapshot,
    get state() {
      return state;
    },
    get viewIs4D() {
      return viewIs4D;
    },
  });
  const {
    applyBackgroundNow,
    trackAutoBackground,
    requestFlameBackdrop,
    finishBackgroundMorphHold,
    startBackgroundMorph,
    followFlameBackdropFrame,
    settleFlameBackdropView,
  } = backdrop;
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

  // The shows that go on by themselves: Drift, and the collection's.
  const drift = new DriftPlayback({
    reducedMotion: prefersReducedMotion,
    collection,
    holdMeshes: (encoded) => preflightEncodedScenes(encoded),
    rendering: () =>
      state.renderMode !== "points" &&
      !renderProgress.finished(state.renderMode),
    roll: rollSurpriseSystem,
    load: (scene, ms, mode) => {
      editSession.beginEdit("replace");
      applyDecodedSnapshot({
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
      if (source === "random") switchRenderMode("points");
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
    state = setPanelOpen(state, false);
    ui.updateLabels(state);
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
      if (state.renderMode === mode) timelinePlayback.pictureFinished(mode);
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
    editSession.beginEdit("replace");
    state = next;
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
    dropStaleSelection();
    startBackgroundMorph(ms);
  }

  const flameMotion = new FlameMotionBlock({
    doc: () => state,
    now: nowMs,
    session: {
      seed: () => flame.seed,
      is4D: () => flame.nonFlat,
      post: (command) => flameSession.post(command),
      view4: fourDWorkerView,
    },
    cloudIs4D: () => viewIs4D,
    scene,
    views: blockViews,
    everyFrame: () => timelineClip.drives,
    adopt: adoptBlockArrival,
    refreshUi,
    onEnd: () => timelinePlayback.endMotion(),
  });
  const surfaceMotion: SurfaceMotionBlock = new SurfaceMotionBlock({
    doc: () => state,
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
    reducedMotion: prefersReducedMotion,
    doc: () => state,
    exporting: () => timelineClip.busy,
    holdMeshes: (encoded) => preflightEncodedScenes(encoded),
    load: (scene, { fit, ms, seed }) => {
      editSession.beginEdit("replace");
      applyDecodedSnapshot({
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
    veil: { holdStill: holdVeilStill, show: (veil) => scene.setVeil(veil) },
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
    mode: () => state.renderMode,
    surfaceOpening: () => surfaceSession.opening,
    move: tickLogic,
    cloudLanded: () => cloudGenerator.settle(),
    applyCamera: () => scene.applyCamera(orbit),
    settle: async (now) => {
      await followFlameBackdropFrame();
      // The grid comes from a worker in real time. With it a frame does not
      // depend on how fast this computer is.
      if (surfaceActive()) await surfaceGrid.settle();
      if (roundedGlassActive()) await settleGlass(now);
    },
    draw: async (now) => {
      // Before Surface's compute frame, which reads what was applied last: the
      // camera that this frame moved, and the turn of a 4D leg. (tickRender
      // turns it as well, by the same clock, to the same place.)
      scene.applyCamera(orbit);
      if (surfaceActive() && surfaceSession.facts.is4D && fourDTween.active) {
        advanceFourDPose(0);
        pushSurface4View();
      }
      if (surfaceActive() && surfaceFrames.compute.renderer)
        await surfaceFrames.compute.drawClipFrame();
      // The last thing: the canvas holds its picture for this task only.
      tickRender(now, true);
    },
    solidStatus: () => sampledSolidStatusText(solid.status),
  });

  const motionClip: MotionClip = new MotionClip({
    clips,
    renderProgress,
    ui,
    canEncode: offlineExportSupported,
    fixedRate: fixedClipRate(
      new URLSearchParams(window.location.search).get("motionfps"),
    ),
    mode: () => state.renderMode,
    fourD: renderIs4D,
    scale: () => state.exportScale,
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
    grabbed: () => gestures.gestureActive(),
    circle: circleCamera,
    tumble: (seconds) => fourDView.step(seconds),
    applyCamera: () => scene.applyCamera(orbit),
    view: (kind) =>
      kind === "tumble" ? fourDWorkerView() : scene.flameProjectionMatrix(),
    sendView: (kind) => {
      if (kind === "tumble") commitFourDWorkerView();
      else
        flameSession.post({
          type: "setProjection",
          projection: scene.flameProjectionMatrix(),
        });
    },
    placeSlice: placeSurfaceSlice,
    settle: followFlameBackdropFrame,
    surfaceDrawn: () => surfaceSession.hasFirstFrame,
    drawSurface: () => surfaceFrames.drawClipFrame(),
    paint: (now) => tickRender(now, true),
  });

  const clipNotes = new ClipNotes({
    canvas: scene.canvas,
    timeline,
    timelineClip,
    motionClip,
    motion: () => (renderIs4D() ? "tumble" : "orbit"),
    scale: () => state.exportScale,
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
      drawn = scene.presentSurfaceComposite();
    } else if (state.renderMode === "flame" && flameSession.hasFirstFrame) {
      scene.renderFlame();
      drawn = true;
    }
    return drawn && scene.captureVeilStill();
  }

  /** The user does something that a show would undo with its next leg. */
  function stopShows(opts?: { notify?: boolean }): void {
    drift.stop(opts);
    timelinePlayback.stop(opts);
  }

  /** Whether what the renderer on screen draws is 4D. */
  function renderIs4D(): boolean {
    if (surfaceActive()) return surfaceSession.facts.is4D;
    if (state.renderMode === "solid") return solid.nonFlat;
    return flame.nonFlat;
  }

  /** The camera goes around a flat scene for so many seconds. */
  function circleCamera(seconds: number): void {
    orbit.spherical.theta -= seconds * AUTO_ORBIT_RATE * autoOrbitSpeed;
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
    doc: () => state,
    encoded: () => encodeScene(currentDocument()),
    webgpu,
    computeForced: surfaceQuery.computeForced,
    busy: () => timelinePlayer.active || timelineClip.busy,
    panel: ui,
  });

  const thumbnails = createThumbnails({
    mode: () => state.renderMode,
    hasFirstFrame: (mode) =>
      (mode === "flame"
        ? flameSession
        : mode === "solid"
          ? solidSession
          : roundedGlassActive()
            ? glassSession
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
    mode: () => state.renderMode,
    solidStatus: () => solid.status,
    stopShows,
    loadEncodedScene: (encoded) => loadEncodedScene(encoded),
    armMode: (mode) => loadHints.armMode(mode),
  });

  /** Push the live 4D view to the Surface slice tracer, unless a capture
   * owns its uniforms (tickRender's 4D surface branch says why). */
  function pushSurface4View(): void {
    if (!surfaceFrames.captureHeld) placeSurfaceSlice();
  }

  /** The same for a session that starts, whose tracer no capture has yet. */
  function placeSurfaceSlice(): void {
    scene.setSurface4View(
      fourDView.matrix(),
      // A block's leg can install a system larger than the cloud the slice
      // fraction is read against; the tracer takes the saved plane itself.
      fourDView.effectiveSliceCenter(
        scene.fourDWSupport(),
        !blockViews.sliceOutgrewCloud,
      ),
      // Sessions whose fold set breaks segment exactness clamp the slab
      // thickness to 0 (the row is hidden too).
      surfaceSession.facts.slabAvailable ? fourDView.sliceThickness : 0,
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
    motionClip.stop();
    openedLink.letGo();
    fourDTween.cancel();
    flameMotion.releaseFourD();
    surfaceMotion.releaseFourD();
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
    showcase.motionChosen(checked);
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
  // showcase.cancel's checklist: ordinary edits (applyEdit / regenerate),
  // entering a flame/solid render, and starting a build replay — while a NEW
  // replace-load deliberately does NOT snap (regenerateReplaced chain-restarts
  // the tween instead) and undo/redo discards rather than snaps (see
  // applyDecodedSnapshot).
  function snapMorph(): void {
    const sample = morphTween.finish();
    if (sample) requestMorphSample(sample);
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
  // (cloud-request.ts's cloudIsNonFlat).
  function cloudParams(
    replaced: boolean,
    fit: boolean,
    morph?: MorphSample,
  ): CloudParams {
    const meshAssets = customMeshWires(
      morph ? morphSnapshot(morph.system) : toSnapshot(state),
    );
    return {
      ...documentCloudParams(state, morph?.system),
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
              timelineClip.drives ? "full" : state.morphDetail,
            )
          : state.numPoints,
      seed: morph?.seed ?? rollSeed(),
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
    showcase.cancel();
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
      guides.refresh();
    }

    // Decide what this flatness/replacement change resets (four-d-view.ts):
    // a fresh visit to the 4D view, or the mirrored fresh visit to the 3D
    // auto-orbit.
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

    if (result.fourD) {
      // 4D projection path: upload raw xyz + separate w; the shader applies
      // the live rotor/projection. Color likewise lives in the shader (or is
      // rebaked just below), so the result carries no color buffer.
      fourDResult = result;
      blockViews.sliceOutgrewCloud = false;
      // Canonical recolor metadata can add 16 bytes per tiled point. The
      // opposite-dimensional cache is never displayed and a later dimension
      // flip arrives with its own replacement result, so release it here
      // instead of retaining two large provenance buffers at once.
      lastResult = null;
      scene.setPoints4(
        result.positions,
        result.w,
        result.pivot,
        result.radius,
        result.originRadius,
        cloudHalfExtents4(result),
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
    // A slider that shapes a construction moves its guides with every landing,
    // and one that bends or repeats the cloud takes a polytope's wireframe away.
    guides.refreshChanged();
    // The classic light's marker sits outside the cloud that just landed.
    lightGuides.refresh();
    // Whatever this arrival frames, a fit-intent landing leaves the camera on
    // the explorer's cloud (or a preset's view over it): a forward Surface
    // entry owes its own fit of the object (SurfaceSession.fitOwed).
    if (request.fit) surfaceSession.fitOwed = true;
    const presetView = loadHints.takeView(request);
    const subjectBall = guides.subjectBall();
    if (presetView) {
      applyPresetView(presetView);
    } else if (request.fit && result.count > 0) {
      fitCameraToAttractor();
    } else if (request.fit && subjectBall) {
      // An empty cloud (the sphaira families' infinite constructions) has
      // nothing to frame — the fit would park the camera on a degenerate
      // zero box at the origin. The construction's own ball is the truth the
      // guides draw; frame that instead.
      fitCameraTo(ballFramingBounds(subjectBall));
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
    if (backdrop.held && request.replaced) {
      finishBackgroundMorphHold();
    } else if (!backdrop.held && state.background.mode === "flame") {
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
      cloudColorSlots(lastResult, state.transforms),
      // The replay showcase presents by-transform coloring without ever
      // writing the document — folded here, the one place the displayed 3D
      // mode is derived.
      showcase.byTransform ? "transform" : state.colorMode,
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
    const mode = showcase.byTransform ? "transform" : state.fourDColor;
    if (fourDColorNeedsAttribute(mode)) {
      scene.setFourDColorSource({
        // Height/Radius follow the shared ramp palette and contrast;
        // Position follows the shared contrast and Axis Colors. Modes without
        // those inputs ignore them.
        colors: buildColors4(
          fourDResult,
          cloudColorSlots(fourDResult, state.transforms).length,
          mode,
          resolvePalette(state.rampPaletteId, state.customPalette),
          cloudColorSlots(fourDResult, state.transforms).map(
            (t) => t.colorIndex,
          ),
          state.colorGamma,
          state.positionAxisColors,
          fourDResult.canonicalColorSource,
        ),
      });
    } else {
      scene.setFourDColorSource({ sides: W_SIDE_PALETTES[mode] });
    }
  }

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
    if (bounds) fitCameraTo(bounds);
  }

  function fitCameraTo(bounds: Bounds): void {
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
    surfaceMotion.releaseCamera();
  };
  const cancelTweenOptions: AddEventListenerOptions = {
    capture: true,
    passive: true,
  };
  scene.canvas.addEventListener("pointerdown", cancelTween, cancelTweenOptions);
  scene.canvas.addEventListener("wheel", cancelTween, cancelTweenOptions);
  scene.canvas.addEventListener("touchstart", cancelTween, cancelTweenOptions);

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
    if (flame.nonFlat) {
      flameSession.post({ type: "setFourDView", view });
    }
    solid.commitView(view);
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

  const sessionHost = {
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
    trackAutoBackground,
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
    flameBalloonEchoSnapshot,
    flameBalloonPaletteSnapshot,
    flamePerfEnabled,
    ...sampledHost,
    get state() {
      return state;
    },
    set state(next) {
      state = next;
    },
    isolated: () => window.crossOriginIsolated,
    createWorker: () =>
      new Worker(new URL("./flame-worker.ts", import.meta.url), {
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
      return state;
    },
    set state(next) {
      state = next;
    },
    createWorker: () =>
      new Worker(new URL("./voxel-worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const { solidSession, syncSolidTiling } = solid;
  /** Settled once a graphics card has answered, or has not. */
  const bootProbe = webgpu.askAtStart();

  /** Why real light cannot draw this scene here, for the panel. */
  function realLightRefusal(): RealLightRefusal | null {
    if (!webgpu.available) return "webgpu";
    if (!surfaceActive()) return null;
    if (surfaceSession.facts.realLightFailed) return "failed";
    return scene.surfaceSessionMaterials?.optics === true ? "glass" : null;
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
    const compute = surfaceFrames.compute.renderer;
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

  const exportWait = createExportWait({
    flameComplete: () => renderProgress.finished("flame"),
    flameCoverage: () => renderProgress.share("flame"),
    hasFirstFrame: (mode) =>
      mode === "flame"
        ? flameSession.hasFirstFrame
        : mode === "solid"
          ? solidSession.hasFirstFrame
          : surfaceSession.hasFirstFrame,
    renderMode: () => state.renderMode,
    nextRenderSignal: () => renderProgress.next(),
    notifyRenderSignal: () => renderProgress.changed(),
  });

  const still = createStillExport({
    state: () => state,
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
    return (
      loadHints.mode ?? (surfaceSession.opening ? "surface" : state.renderMode)
    );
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
      return state;
    },
    set state(next) {
      state = next;
    },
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

  // The one path between the render modes: exit whichever converging render
  // is active, then enter the target's session. Driving both steps through
  // the sessions' own enter/exit keeps their choreography (worker teardown,
  // note/progress resets, the active flag + UI refresh) authoritative, so a
  // direct flame↔solid switch is exactly an exit followed by an enter — no
  // third path to keep correct. A no-op when the target is already active
  // (clicking the lit segment must not restart a converging render).
  function switchRenderMode(
    target: RenderMode,
    opener: Opener | null = null,
  ): void {
    if (target === state.renderMode) return;
    if (target === "glass") {
      const reason = refreshGlassEligibility();
      if (reason) {
        refuseRenderer(reason, opener);
        // A card that did not answer a moment ago may answer the next press.
        if (webgpu.supported && !webgpu.card) void webgpu.askForGlass();
        return;
      }
    }
    // A Surface session that still waits for the graphics card must not open
    // over the renderer chosen now. Pressing the button that is lit returned
    // above: there the session may be waiting to start again with an edit.
    surfaceSession.supersede();
    // A mode change ends the motion clip: its renderer session is the
    // clip's subject (every chokepoint finalizes the partial clip).
    motionClip.stop();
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
      refuseRenderer(familyRefusal, opener);
      return;
    }
    clearPendingTransformEdits();
    // The replay lives in the points view; leaving it mid-replay must not
    // strand a partial cloud (or the narration pill) behind the flame/solid
    // render.
    if (target !== "points") {
      showcase.cancel();
      drift.rendererOpens();
      timelinePlayback.rendererOpens();
      // The morph ends, too: the flame/solid start commands snapshot the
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
    // Session exit deactivates to Points and refreshes the UI, which can
    // restore a dormant Four layout. Reassert the TARGET layout after that
    // exit and before any new session starts: Flame snapshots its projection
    // inside start(), before activate() changes renderMode, and every
    // non-Points renderer needs the normal full-view projection there.
    scene.setPointsViewLayout(
      target === "points" ? pointsViewLayout : "single",
    );
    if (target === "flame") {
      flame.restart();
    } else if (target === "solid") solidSession.enter();
    else if (target === "surface")
      surfaceSession.enter({ mode: target, opener });
    else if (target === "glass") {
      if (glassUsesExactSpheres(state.sphereInversion))
        surfaceSession.enter({ mode: target, opener });
      else glassSession.enter();
    }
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

  /** The picture that Depth of Field blurs now, if any. */
  function focusView(): FocusView | null {
    if (!state.surface.depthOfField) return null;
    if (surfaceActive())
      return {
        seen: scene.surfaceFocusInView,
        movedTo: (distance) => scene.surfaceFocusMovedTo(distance),
        placeAt: (across, up) => surfaceFrames.placeAt(across, up),
      };
    const frame = roundedGlassActive()
      ? glass.flight?.input?.picture.frame
      : undefined;
    if (!frame) return null;
    return {
      seen: glassFocusInView(state, frame),
      movedTo: (distance) => glassFocusMovedTo(state, frame, distance),
      placeAt: glassPlaceAt,
    };
  }

  const focusPicker = new FocusPicker({
    canvas: scene.canvas,
    view: focusView,
    tell: (picking) => {
      ui.setSurfaceFocusPicking(picking);
      if (picking === "missed" && !state.panelOpen)
        ui.flashToast(FOCUS_HINTS.missed);
    },
    onPicked: (place) => {
      editSurfaceFocus(place);
      editSession.flush();
    },
  });

  function startFocusPick(): void {
    focusPicker.start();
    // On a phone the panel lies over the picture.
    if (state.panelOpen && window.innerWidth <= MOBILE_BREAKPOINT) {
      state = setPanelOpen(state, false);
      refreshUi();
      ui.flashToast(FOCUS_HINTS.waiting);
    }
  }

  function refreshUi(): void {
    legForecasts.followRenderer();
    ui.setPointsViewLayout(pointsViewLayout);
    ui.setPointsAxisProjection(pointsAxisProjection);
    ui.setRealLightRefusal(realLightRefusal());
    clipNotes.refresh();
    ui.updateLabels(state);
    lightGuides.refresh();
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
    syncSphairahedronModes();
    syncSubjectSurfaceSession();
    syncSubjectModeButtons();
    // A block edit that reached the document through anything but the panel
    // pipeline (an undo/redo step, a loaded link) still reshapes the subject
    // guides — the pipeline's own hook covers only onScalarControl.
    guides.refreshChanged();
    evolutionLab.reconcile();
  }

  /** A session draws the subject block it was started with (decision 8,
   * docs/sphere-inversion-gpu.md). So a block that was added, edited or removed,
   * by hand, by undo, by a timeline leg or an import, starts the session again
   * and may change its engine, or end it with a reason. Glass has two renderers,
   * one for the exact spheres alone, and may have to change over. */
  function syncSubjectSurfaceSession(): void {
    const glassHasOther = (): boolean =>
      state.renderMode === "glass" &&
      roundedGlassActive() === glassUsesExactSpheres(state.sphereInversion);
    if (glassHasOther()) {
      queueMicrotask(() => {
        if (!glassHasOther()) return;
        switchRenderMode("points");
        switchRenderMode("glass");
      });
    } else if (surfaceActive() && !drawsBlocksOf(surfaceSession.facts, state)) {
      controlEffects.restartSurfaceRender();
    }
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
    backdrop.syncSphereInversion();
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
    return surfaceEligibilityOf(
      { ...state, transforms, finalTransform },
      { computeAvailable: webgpu.available },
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
    legForecasts.followEngine();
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
          ? flame.nonFlat
          : state.renderMode === "solid"
            ? solid.nonFlat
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
        flame.restart(plan.reuseActiveSeed || reuseGeometrySeed);
        return;
      case "restart-solid":
        if (state.renderMode !== "solid") return;
        solid.restart(plan.reuseActiveSeed || reuseGeometrySeed);
        return;
      case "reenter-surface":
        if (!surfaceActive()) return;
        surfaceSession.enter({ keepCamera: plan.preserveSurfaceView });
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
    guides.refresh();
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

  const {
    cancelSceneLoad,
    applyDecodedSnapshot,
    prepareHistoryRestore,
    restoreSnapshot,
    loadSceneSnapshot,
    loadEncodedScene,
  } = createSceneRestore({
    state: () => state,
    replace: (next) => {
      state = next;
    },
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
    regenerate,
    applyBackgroundNow,
    pushDocumentLook,
    surfaceActive,
    refreshUi,
    applyCameraPose,
    cancelGlide: () => fourDTween.cancel(),
    stopBalloon: () => {
      balloonSweepStartMs = null;
    },
    finishMorph: () => morphTween.finish(),
    restartSurface: () => controlEffects.restartSurfaceRender(),
    refreshGuides: () => guides.refresh(),
    flameSeed: () => flame.seed,
    solidSeed: () => solid.seed,
    pin: pinCustomMeshAssets,
    hydrate: (snap) => hydrateSceneCustomMeshes(snap, assetStore()),
    checkpoint: () => editSession.beginEdit("replace"),
  });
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
      fourD: cloudIsNonFlat(state)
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
    authority: () => evolutionLab.historyAuthority(),
    persist: () => {
      saveScene({ scene: currentDocument(), renderMode: openedLink.asksFor });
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

  // Flush any pending debounced save on page hide so an edit made less than
  // SAVE_DEBOUNCE_MS before the tab is closed or backgrounded is not lost.
  // saveScene (via editSession.persist) already handles SecurityError
  // (sandboxed iframes) and private-mode localStorage failures without throwing.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") editSession.flush();
  });
  window.addEventListener("pagehide", () => editSession.flush());

  const navigation = createSceneNavigation({
    state: () => state,
    replace: (next) => {
      state = next;
    },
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
    bounds4: () => (viewIs4D && fourDResult ? fourDResult.bounds : null),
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
  window.addEventListener("popstate", () =>
    navigation.follow(window.location.hash),
  );
  const {
    handlers: libraryHandlers,
    saveDocumentToCollection,
    refreshScheduleSavedScenes,
    importSceneFile,
    preflightEncodedScenes,
  } = createSceneLibrary({
    state: () => state,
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
    applyEmitter: (target, shape) =>
      applyDiscreteTransformEdit(() => {
        state = setTransformEmitter(state, target, shape);
      }),
  });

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
   * applyCloudResult when the generation completes. The guides.refresh()/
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
   * slower glide (see the own-leg guard in drift-policy.ts).
   */
  function applyEdit(
    applyReducer: () => void,
    effect: "auto" | "always" = "auto",
    morphMs?: number,
  ): void {
    clearPendingTransformEdits();
    // Notify: every ordinary document edit (add/remove transform,
    // preset load, Surprise Me, toggles) flows through here. The show's own
    // roll (drift-playback.ts → rollSurpriseSystem) takes this exact path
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
    guides.refresh();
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
  }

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
        return flame.nonFlat === documentNonFlat;
      }
      if (state.renderMode === "solid") {
        return solid.nonFlat === documentNonFlat;
      }
      return true;
    },
    presentSharedFlameFrame: flame.presentSharedFlameFrame,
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
    applySolidTilingEdit: solid.applySolidTilingEdit,
    syncSolidTiling,
    refreshClipNotes: () => clipNotes.refresh(),
    restartFlameRender: () => flame.restart(),
    restartFlameTilingRender: flame.restartFlameTilingRender,
    setSurfaceLatticeScale: (cellScale) => {
      surfaceFrames.compute.renderer?.setLatticeScale(cellScale);
      scene.setSurfaceLatticeScale(cellScale);
    },
    restartSurfaceRender: () => {
      if (surfaceActive()) {
        syncSurfaceSettleSamples();
        surfaceSession.enter();
      }
    },
    // The refreshUi chokepoint owns every consequence of a block edit: the
    // Flame/Solid refusal and flame-backdrop placeholder
    // (syncSphereInversionModes), the Surface restart keyed on the block's
    // authored JSON (syncSubjectSurfaceSession, a no-op when nothing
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
    if (glass.flight) glassSession.enter();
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
    ...navigation.handlers,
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
    // with a longer morph.
    onSurprise: () => rollSurpriseSystem(),
    ...evolutionLab.handlers,
    onDriftToggle: () => drift.toggle(),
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
      lightGuides.refresh();
      // A construction that came, left or changed its form is drawn by the
      // guides too. (applyEdit, which refreshes them all, is not on this path.)
      guides.refreshChanged();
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
    onWatchBuild: showcase.watch,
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
      // That clip may be of another size, and the recorder films one size only.
      void motionClip.giveWay().then(() => recorder.toggle());
    },
    onRecordMotionToggle: () => void motionClip.toggle(),
    onMotionClipDurationInput: (seconds) => {
      motionClip.seconds = seconds;
      ui.setMotionClipDuration(seconds);
      clipNotes.refresh();
    },
    onMotionClipFpsInput: (rate) => {
      motionClip.rate = rate;
      ui.setMotionClipFps(motionClip.rate);
      clipNotes.refresh();
    },
    ...libraryHandlers,
    ...timelineEditor.handlers,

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
      downloadBlob(
        new Blob([xml], { type: "application/xml" }),
        `fractal-${stamp}.flame`,
      );
      ui.flashToast(`Flame file saved${flameNotesSuffix("export", warnings)}`);
    },

    onSavePng: () => void still.save(),
    onExportCancel: () => {
      exportProgress.requestCancel();
    },
    onClipExportStop: () => clips.stop(),
    onExportDeliverEarly: () => {
      exportProgress.requestDeliverEarly();
    },
    onSelect: (index) => {
      clearPendingTransformEdits();
      state = selectTransform(state, index);
      guides.refresh();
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
      if (!state.panelOpen) showcase.openingPanel();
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
    onSurfaceLightingGuides: () => lightGuides.refresh(),
    onPresetSectionToggle: () => legForecasts.menuToggled(),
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
        if (changedVariant) surfaceSession.enter();
        else if (before && lighting && surfaceLightingEqual(before, lighting)) {
          // The exposure alone: the picture on screen is developed again.
          scene.setSurfaceExposure(
            resolveSurfaceExposure(
              surfaceExposureStops(state.surface, scene.surfaceRealLight),
            ),
          );
        } else surfaceFrames.relight(state.surface);
      }
      if (phase === "commit") editSession.flush();
      ui.updateLabels(state);
      lightGuides.refresh();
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
          ? surfaceFrames.compute.renderer === null && webgpu.available
          : surfaceSession.facts.computeForRealLight;
        if (before && realLight && before.mist !== realLight.mist) {
          // Like the sun's sliders: quick pictures first.
          scene.setSurfaceParams(state.surface);
        } else if (before && realLight) {
          scene.setSurfaceExposure(
            resolveSurfaceExposure(
              surfaceExposureStops(state.surface, scene.surfaceRealLight),
            ),
          );
        } else if (engineMoves) surfaceSession.enter();
        else surfaceFrames.relight(state.surface);
      }
      if (phase === "commit") editSession.flush();
      ui.updateLabels(state);
    },
    onSurfaceFocusDistance: (distance) => {
      const view = focusView();
      if (view) editSurfaceFocus(view.movedTo(distance));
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
      else focusPicker.stop();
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
      updateViewerPrefs({ lightMarkers: checked });
      lightGuides.setOverRenders(checked);
    },

    onSurfacePreviewToggle: (checked) => {
      surfaceFrames.previews = checked;
      updateViewerPrefs({ surfacePreview: checked });
      if (!checked) surfaceFrames.skipPreview();
      else scene.invalidate();
    },
    onSurfaceSkipPreview: () => {
      surfaceFrames.skipPreview();
    },
  });

  const gestures = attachInteractions(scene, orbit, {
    selectedTransform: () => guides.selectedBox(),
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
      flame.nonFlat ||
      solid.nonFlat ||
      surfaceSession.facts.is4D ||
      (roundedGlassActive() && glassIsNonFlat()),
    touchTurnsFourD: () =>
      state.renderMode === "glass" && ui.glass.touchTurnsFourD(),
    onFourDRotate: ({ xw, yw, zw }) => {
      const acceptsRotor =
        state.renderMode === "points" ||
        (state.renderMode === "flame" && flame.nonFlat) ||
        (state.renderMode === "solid" && solid.nonFlat) ||
        (surfaceActive() && surfaceSession.facts.is4D) ||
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
      flame.nonFlat ||
      solid.nonFlat ||
      surfaceSession.facts.is4D ||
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
        !flame.nonFlat &&
        !solid.nonFlat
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
  // scene before the guides.refresh()/resetAutoOrbitView() reads just below,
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
  guides.refresh();
  refreshUi();
  editSession.syncUi();
  // The motion-clip controls' boot state: the length and rate readouts from
  // the (constant) session defaults, and the button's idle title.
  ui.setMotionClipDuration(motionClip.seconds);
  ui.setMotionClipFps(motionClip.rate);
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
  navigation.boot(opened, consumeIsolationHandoff(), bootProbe);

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
  timelineEditor.refresh();

  // While a flame render is active, accumulation/downsample/tone-map all
  // happen in the worker (see flame-worker-core.ts) and arrive as "progress"
  // events (handleFlameEvent) — this loop just keeps redrawing whatever
  // image was most recently uploaded via scene.setFlameImage.
  function animate(): void {
    requestAnimationFrame(animate);
    // A clip of the timeline ticks the page itself, frame by frame, and waits
    // for what each of them needs. The loop goes on when it is done.
    if (timelineClip.drives) return;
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
    // Flame's view stands still, but this is no part of it: it slides the
    // finished picture (scene.renderFlame), so no new one is needed.
    panelInset.tick(now);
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
    backdrop.tick(now);
    // The shows, after the morph: when the tab comes back from the background
    // both can be due at once, and the leg on its way must land before the next
    // one sets out.
    drift.tick();
    timelinePlayback.tick(now);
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
    } else if (!ui.mutationsOpen() && !still.holdsBackdrop && !viewWaits()) {
      fourDView.tick(dt);
    }
  }

  function tickRender(now: number, force: boolean): void {
    if (focusPicker.waiting && focusView() === null) focusPicker.stop();
    tickRenderModes(now, force);
    ui.setSurfaceFocusInView(focusView()?.seen ?? null);
    // Redraw the decorative image for the view just applied, in every mode.
    // Realtime only: a clip export follows the view in its own step, BEFORE
    // this, and must not launch a new asynchronous job after that frame's
    // settle point. A capture holding the tracer has its background already.
    if (!force && !clips.making && !surfaceFrames.captureHeld) {
      backdrop.followView();
    }
    // A dip's opaque veil changes every frame even when nothing traced.
    scene.finishVeilFrame();
  }

  function tickRenderModes(now: number, force: boolean): void {
    lightGuides.followClip();
    if (roundedGlassActive()) {
      motionGap.next(now);
      try {
        tickGlass(now, force);
      } catch (error) {
        glass.failGlass(error);
      }
      return;
    }
    if (state.renderMode === "solid") {
      // Flat Solid is world-space: the camera turntable is independent of
      // voxel accumulation, so it remains live without restarting or
      // preventing convergence. Non-flat Solid bakes the 4D rotor into its
      // worker snapshot and keeps that different mechanism parked.
      if (!viewIs4D) {
        const dt = motionGap.next(now);
        // The camera of a clip that is made frame by frame is the clip's own.
        // The recorder films this motion.
        if (
          autoOrbitOn &&
          !clips.making &&
          !ui.mutationsOpen() &&
          !still.holdsBackdrop &&
          !viewWaits() &&
          !gestures.gestureActive() &&
          !cameraTween.poseGliding
        ) {
          circleCamera(dt);
        }
      }
      // Unlike the flame's frozen view, the volume is world-space: keep
      // applying the live orbit camera so the user can keep looking around
      // while accumulation converges.
      scene.applyCamera(orbit);
      const renderedSolid = scene.needsRender || recorder.recording || force;
      if (solidSession.hasFirstFrame) {
        if (renderedSolid) scene.renderSolid();
      } else {
        // Keep showing the live explorer (fog + point cloud) until the
        // worker's first grid lands, avoiding a flash of an empty volume
        // during the worker startup gap.
        scene.updateFog();
        if (renderedSolid) scene.render();
      }
      if (!force) adaptiveResolution.frame(now, renderedSolid);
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
      // motion dt, exactly like that block's.
      if (surfaceSession.facts.is4D) {
        const dt4 = motionGap.next(now);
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
      if (!surfaceFrames.captureHeld) surfaceGrid.release();
      // A backdrop edit is a compositing-only invalidation once any Surface
      // image exists. Repaint that cached trace before the tier scheduler:
      // renderNeeded remains reserved for camera/DE/material changes, so this
      // cannot arm a preview or throw away a settled frame.
      if (!surfaceFrames.captureHeld && scene.surfaceCompositeNeeded) {
        scene.presentSurfaceComposite();
      }
      if (surfaceSession.hasFirstFrame) {
        surfaceFrames.tick(now, force);
      } else {
        scene.updateFog();
        if (scene.needsRender || recorder.recording || force) scene.render();
      }
      if (!force) adaptiveResolution.frame(now, false);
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
      if (flameSession.hasFirstFrame || flameMotion.active) {
        if (scene.needsRender || recorder.recording || force)
          scene.renderFlame();
      } else {
        if (scene.needsRender || recorder.recording || force) scene.render();
      }
      if (!force) adaptiveResolution.frame(now, false);
      return;
    }
    drift.pointsShown();
    timelinePlayback.pointsShown();
    // One for both kinds of automatic motion (4D tumble / 3D auto-orbit —
    // mutually exclusive by viewIs4D).
    const dt = motionGap.next(now);
    if (
      !viewIs4D &&
      autoOrbitOn &&
      !ui.mutationsOpen() &&
      !still.holdsBackdrop &&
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
      circleCamera(dt);
    }
    scene.applyCamera(orbit);
    scene.updateFog();
    if (viewIs4D) {
      // Advance the pose and push the rotor every 4D frame, paused or not —
      // 16 floats/frame is nothing and it keeps one code path.
      // motionGap (above) still advances while paused, so resuming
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
    showcase.tick();
    // Render on demand: every visual change above marked the scene
    // dirty through its setter (per-frame setters compare first), so a frame
    // where nothing moved skips the GPU entirely — the compositor keeps
    // showing the last painted frame. Recording forces painting: the canvas
    // capture stream emits frames only on paint.
    const rendered = scene.needsRender || recorder.recording || force;
    if (rendered) scene.render();
    if (!force) adaptiveResolution.frame(now, rendered);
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
    onBeforeIsolationReload: navigation.beforeReload,
  });

  if (new URLSearchParams(window.location.search).has("backdropstate")) {
    Object.assign(window, {
      __backdropState: () => ({
        busy: backdrop.busy,
        shown: backdrop.source === "flame",
        fourD: viewIs4D,
        view: backdrop.flameBackdropView(),
        delivered: backdrop.delivered,
        ...scene.flameBackdropPlacement(),
      }),
    });
  }

  if (new URLSearchParams(window.location.search).has("glassstate")) {
    Object.assign(window, {
      __glassState: () => {
        const flight = glass.flight;
        return {
          mode: state.renderMode,
          firstFrame: glassSession.hasFirstFrame,
          settled: !!flight?.settled && flight.settled === flight.input?.goal,
          formula: !!flight?.input?.picture.formula,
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
      const compute = inSurface ? surfaceFrames.compute.renderer : null;
      // A synchronous edit invalidates the current picture before the next
      // animation frame consumes the trace dirty bit.
      const completed = surfaceFrames.settle.done && !scene.needsRender;
      const census =
        !inSurface || !completed
          ? null
          : compute !== null
            ? surfaceFrames.settle.census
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
        opticsBackend: !inSurface
          ? null
          : (surfaceSession.facts.opticsBackend ?? null),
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
                surfaceFrames.settle.lightingVisibility !== null
                  ? { ...surfaceFrames.settle.lightingVisibility }
                  : null,
            }
          : {}),
        firstFrame: surfaceSession.hasFirstFrame,
        // Which session is live (every entry bumps it) and the
        // continuous-motion block running in it: a block leg that morphs in
        // place adds swaps without moving the session.
        session: surfaceSession.serial,
        motionBlock: (() => {
          const block = surfaceMotion.report();
          const { p, q } = fourDView.pose().pair;
          return (
            block && {
              ...block,
              pose: block.fourD ? [...p, ...q] : [orbit.spherical.theta],
              camera: {
                target: [...orbit.target],
                radius: orbit.spherical.radius,
                phi: orbit.spherical.phi,
                fov: orbit.fov,
                roll: orbit.roll,
              },
              sliceW: surfaceSession.facts.is4D ? scene.surfaceSliceW : null,
            }
          );
        })(),
        motionBlockSwaps: surfaceMotion.swaps,
        realLight: inSurface ? scene.surfaceRealLightShown : 0,
        motionBlockEntries: surfaceMotion.entries,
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
        settlePending: surfaceFrames.settle.due,
        // The installed empty-space grid's identity (resolution, halfExtent,
        // live enabled flag) — which grid was actually built is the fact a
        // boot-to-boot determinism investigation reads, and the worker's
        // pilot may deliver a resolution the request only named as a
        // ceiling. Null while none is installed (gridless marching).
        grid: inSurface ? scene.surfaceGridInfo : null,
        previewActive:
          compute !== null
            ? surfaceFrames.compute.previewActive
            : scene.surfacePreviewActive,
        settleActive:
          compute !== null
            ? surfaceFrames.compute.finishInFlight
            : scene.surfaceSettleActive,
        latticePresentation: inSurface
          ? surfaceSession.facts.latticePresentation === null
            ? null
            : { ...surfaceSession.facts.latticePresentation }
          : null,
        ...(stripDiagnostics
          ? {
              strips: strips
                ? {
                    ...strips,
                    scheduler: {
                      offlineExport: timelineClip.drives,
                      captureFlight: surfaceFrames.captureHeld,
                      needsRender: scene.needsRender,
                      previewPending: surfaceFrames.firstPreviewDue,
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
