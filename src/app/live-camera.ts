/** Camera fit and tracking use the displayed cloud. Saved poses and a hand
 * on the camera take precedence over a late automatic fit. */
import type { SurfaceCalls } from "../surface/surface-scene";
import type { Bounds } from "../shape/types";
import {
  DEFAULT_CAMERA_FOV,
  MAX_DEEP_ZOOM_SURFACE_DEPTH,
  clampCameraFov,
  normalizeRoll,
  type OrbitCamera,
  type CameraPose,
} from "../view/orbit";
import type { CameraTween } from "../view/camera-tween";
import type { RenderMode } from "./state-model";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { FractalScene } from "./scene";
interface CameraDeps {
  orbit: OrbitCamera;
  cameraTween: CameraTween;
  aspect(): number;
  ui: Pick<Ui, "setContinuousZoom" | "flashToast">;
  scene: Pick<FractalScene, "invalidate"> & {
    readonly surface: SurfaceCalls<"setSurfaceZoomMagnification">;
  };
  surfaceActive(): boolean;
  mode(): RenderMode;
  attractorFramingBounds: () => Bounds | null;
  release(): void;
}
interface Arrival {
  held: boolean;
  fit: boolean;
  track: boolean;
  count: number;
  preset: (() => void) | null;
  emptyBounds: Bounds | null;
}
export function createLiveCamera(app: CameraDeps) {
  const { orbit, cameraTween, scene, ui, attractorFramingBounds } = app;
  function frameArrival(arrival: Arrival) {
    if (arrival.held) return;
    if (arrival.preset) arrival.preset();
    else if (arrival.fit && arrival.count > 0) fitCameraToAttractor();
    else if (arrival.fit && arrival.emptyBounds)
      fitCameraTo(arrival.emptyBounds);
    else if (arrival.track) trackCameraToAttractor();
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
      aspect: app.aspect(),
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
      aspect: app.aspect(),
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
    const surfaceDetail =
      scene.surface.setSurfaceZoomMagnification(magnification);
    const zoom = `Zoom ${formatZoomMagnification(magnification)}×`;
    let status = zoom;
    if (app.surfaceActive()) {
      status += ` · detail depth ${String(surfaceDetail.depth)}/${String(MAX_DEEP_ZOOM_SURFACE_DEPTH)}`;
    } else if (app.mode() === "points") {
      status += " · existing point sample";
    } else if (app.mode() === "solid") {
      status += " · existing voxel grid";
    } else if (app.mode() === "glass") {
      status += " · existing Glass skin";
    } else {
      status += " · camera frozen";
    }

    const limit = orbit.deepZoomLimitReached
      ? "numeric"
      : app.surfaceActive() && surfaceDetail.capped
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
    orbit.savedFraming = true;
    orbit.infiniteZoom =
      pose.infiniteZoom === true || orbit.fov < DEFAULT_CAMERA_FOV;
    syncContinuousZoomUi();
  }

  function cancelTween() {
    cameraTween.cancel();
    app.release();
  }
  const handlers: Pick<
    UiHandlers,
    "onContinuousZoomToggle" | "onContinuousZoomReset"
  > = {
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
  };
  return {
    frameArrival,
    handlers,
    cancelTween,
    fitCameraToAttractor,
    syncContinuousZoomUi,
    cameraPose,
    applyCameraPose,
  };
}
