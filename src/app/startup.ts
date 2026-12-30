/**
 * How the app comes up: {@link openPage} finds what it needs before anything
 * can be built, and {@link runStartup} is the order it comes up in once
 * everything is built and bound — the first picture, the saved framing, the
 * panel, the full cloud and the address's renderer. Each step leans on the
 * ones before it.
 */
import { setPinnedCustomMeshAssets } from "../fractal/mesh-registry";
import type { createPointsGeneration } from "./points-generation";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import type { loadScene } from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";
import type { createSceneAssets } from "./scene-assets";
import { hydrateSceneCustomMeshes } from "./custom-mesh-hydrator";
import { sceneCustomMeshIds, sceneHasCustomMeshes } from "./scene-mesh-assets";
import { initialState } from "./state-initial";

type Generation = ReturnType<typeof createPointsGeneration>;

/**
 * Ceiling for the SYNCHRONOUS boot generation. Boot generates inline so the
 * first paint includes the cloud — but a persisted or shared scene can carry
 * up to MAX_NUM_POINTS (5M), which would block first paint for seconds on weak
 * hardware. Boot therefore runs at most this many points synchronously and
 * immediately requests the full count through the worker; with the SAME seed,
 * the chaos game makes the boot cloud a bit-exact prefix of the upgrade, so
 * the extra points pour in without a reshuffle. 30K is plenty for the boot
 * camera fit: the trimmed-quantile frameBounds (framing-bounds.ts) are
 * statistically stable well below that.
 */
export const BOOT_SYNC_MAX_POINTS = 30_000;

/**
 * Seed for the BOOT generation. Every later request rolls a fresh random seed
 * (rollSeed) — sampling variety where the user is editing — but the boot
 * generation is what a pose-less document auto-frames FROM
 * (fitCameraToAttractor over the boot cloud's frameBounds), and a random boot
 * seed made that framing drift ~0.3% per load: the same shared link opened
 * twice showed measurably different cameras, and run-to-run visual diffs of
 * pose-less scenes carried no signal (the settle-latch harness measured 1-9%
 * of pixels lighting up on identical documents). One pinned seed makes boot a
 * pure function of the document — same link, same cloud, same framing — at no
 * cost anywhere else: a seed only picks WHICH points sample the attractor, and
 * every edit/preset/surprise-me still rolls fresh.
 */
export const BOOT_SEED = 0x5eedb007;

export interface OpenPageDeps<Scene> {
  container: HTMLElement | null;
  webglAvailable: () => boolean;
  createScene: (container: HTMLElement) => Scene;
  showError: (message: string) => void;
  loadScene: typeof loadScene;
  assetStore: ReturnType<typeof createSceneAssets>["assetStore"];
  panelOpen: boolean;
}

/**
 * The renderer, the scene the page was opened with and the first state, or
 * `null` after saying why the app cannot start.
 */
export async function openPage<Scene>(deps: OpenPageDeps<Scene>) {
  const { container, showError } = deps;
  if (!container) {
    showError("Missing #container element.");
    return null;
  }
  if (!deps.webglAvailable()) {
    showError(
      "WebGL is not supported. Please use a modern browser like Chrome or Firefox.",
    );
    return null;
  }
  let scene: Scene;
  try {
    scene = deps.createScene(container);
  } catch (e) {
    showError(`Failed to create WebGL renderer: ${(e as Error).message}`);
    return null;
  }
  const opened = deps.loadScene();
  const saved = opened?.scene ?? null;
  if (saved && sceneHasCustomMeshes(saved)) {
    try {
      await hydrateSceneCustomMeshes(saved, deps.assetStore());
    } catch (error) {
      showError(
        `This local scene could not be opened without all of its mesh assets: ${
          error instanceof Error ? error.message : "asset resolution failed"
        }`,
      );
      return null;
    }
  }
  const state = saved
    ? fromSnapshot(saved, initialState(deps.panelOpen))
    : initialState(deps.panelOpen);
  setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(state)));
  return { scene, opened, saved, state };
}

export interface StartupDeps {
  /** The document the page opened with, if it had one. */
  saved: Pick<SceneSnapshot, "camera" | "fourD"> | null | undefined;
  generation: () => Pick<Generation, "bootParams" | "generateSync" | "request">;
  cloudIs4D: () => boolean;
  backdropIsFlame: () => boolean;
  hideLoading: () => void;
  pushDocumentLook: () => void;
  applyBackgroundNow: () => void;
  applyCameraPose: (camera: NonNullable<SceneSnapshot["camera"]>) => void;
  /** Frame the attractor at once: a boot is a cut, not a glide. */
  fitCameraNow: () => void;
  applyFourDPose: (pose: NonNullable<SceneSnapshot["fourD"]>) => void;
  requestFlameBackdrop: () => void;
  resetAutoOrbitView: () => void;
  /** Draw the guides, the panel and the undo buttons for the first time. */
  showDocument: () => void;
  showSessionDefaults: () => void;
  bootRenderer: () => void;
  followMotionPreference: () => void;
  refreshTimeline: () => void;
}

export function runStartup(deps: StartupDeps): void {
  const { saved } = deps;
  deps.hideLoading();
  // The scene constructs on its own defaults, so whatever the restored
  // document says otherwise has to be handed over before the first paint.
  deps.pushDocumentLook();
  deps.applyBackgroundNow();
  // Boot generation runs SYNCHRONOUSLY (generateSync) even though every later
  // regeneration goes through the worker: the first paint should include the
  // cloud, not an empty backdrop for a worker round-trip — and the inline
  // delivery sets `points.fourD` for a possibly-restored non-flat scene before
  // the reads just below, which need it current, not defaulted to `false`.
  // Capped: the sync path exists for first paint, not for the full density —
  // see BOOT_SYNC_MAX_POINTS. bootParams is built ONCE so the async upgrade
  // below reuses the same seed — the PINNED boot seed, so a pose-less
  // document's auto-frame lands on the same camera every load.
  const generation = deps.generation();
  const bootParams = generation.bootParams(BOOT_SEED);
  const bootCount = Math.min(bootParams.numPoints, BOOT_SYNC_MAX_POINTS);
  generation.generateSync({ ...bootParams, numPoints: bootCount });
  // Restore the framing the restored scene was last seen with: a reopened PWA
  // / reloaded tab with a saved camera pose reapplies it, so the cloud stays
  // centred and the orbit pivots around it. Any pose-less boot — an older save
  // with no stored pose, or a genuinely fresh visit — auto-frames the
  // attractor instead. The fit keeps the default boot camera's viewing ANGLE
  // (theta/phi) and only dollies in to frame.
  if (saved?.camera) deps.applyCameraPose(saved.camera);
  else deps.fitCameraNow();
  // The 4D sibling: a restored non-flat scene reapplies the tumble orientation
  // + w-slice it was saved with. AFTER the synchronous boot generation above —
  // its inline arrival runs the fresh-visit reset this apply must land on top
  // of, not under. Applied directly rather than via the pose hint: the async
  // density upgrade below is replaced:false, so arming the pending pose here
  // would leave it dangling for whatever UNRELATED replaced request comes
  // first (a preset click minutes later). A pose paired with a flat scene
  // (hand-crafted document) is ignored, matching currentDocument never writing
  // one for a flat system.
  if (saved?.fourD && deps.cloudIs4D()) deps.applyFourDPose(saved.fourD);
  // The capped boot cloud landed before the restored/auto-fit camera pose was
  // applied above. Replace its parked backdrop request with one from the
  // actual first-frame projection.
  if (deps.backdropIsFlame()) deps.requestFlameBackdrop();
  // A flat boot never routes through regenerate()'s flip/replacement branches,
  // so seed the auto-orbit baseline (incl. the reduced-motion pause and the
  // checkbox sync) explicitly. A non-flat boot leaves it to the first
  // non-flat→flat transition, exactly like the tumble in the other direction.
  if (!deps.cloudIs4D()) deps.resetAutoOrbitView();
  deps.showDocument();
  deps.showSessionDefaults();
  // The async upgrade to the document's real density: same request (same
  // seed) at the full count, through the worker, now that the capped boot
  // cloud has painted and the camera is framed. The boot cloud is this
  // request's exact prefix, so the arrival only adds points; fit stays false —
  // the framing above already stands. Superseded harmlessly by any immediate
  // user edit (latest-wins), whose own request carries the full count anyway.
  if (bootCount < bootParams.numPoints) generation.request(bootParams);
  // Applied HERE, after the boot cloud and the camera framing above, for the
  // same reason the preset hint waits for its cloud: flame freezes the camera
  // into its projection at enter and needs the framing settled first.
  deps.bootRenderer();
  deps.followMotionPreference();
  deps.refreshTimeline();
}
