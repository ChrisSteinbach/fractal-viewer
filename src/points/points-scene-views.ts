import * as THREE from "three";

import { DEFAULT_CAMERA_FOV } from "../view/orbit";
import {
  fourPointsViewports,
  pointsViewportAt,
  type PointsAxisProjection,
  type PointsViewLayout,
  type PointsViewportKind,
  type PointsViewportRect,
} from "./points-view-layout";

/** One live Points pane resolved for a pointer gesture. The rectangle is in
 * browser-client CSS pixels, matching MouseEvent/Touch coordinates. */
export interface PointsInteractionView {
  kind: PointsViewportKind;
  camera: THREE.Camera;
  rect: Omit<PointsViewportRect, "kind" | "adjustable">;
  adjustable: boolean;
}

export interface ViewHost {
  readonly lastCameraPose: readonly number[] | null;
  readonly camera: THREE.PerspectiveCamera;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly rightInsetPx: number;
  readonly canvas: HTMLCanvasElement;
  readonly fourDActive: boolean;
  set renderNeeded(value: boolean);
  syncProjection(): void;
}
/** Shared axis cameras for the four-pane view and its pointer gestures. */
export class PointsSceneViews {
  /** Fixed positive-axis cameras used only by the optional Points 2×2
   * workspace. Both projection families stay allocated so toggling does not
   * disturb a latched interaction; the existing public camera remains the
   * adjustable perspective pane and is never temporarily re-posed. */
  private readonly perspectiveAxisCameras: Record<
    Exclude<PointsViewportKind, "current">,
    THREE.PerspectiveCamera
  >;
  private readonly parallelAxisCameras: Record<
    Exclude<PointsViewportKind, "current">,
    THREE.OrthographicCamera
  >;
  private pointsAxisProjection: PointsAxisProjection = "perspective";
  private layout: PointsViewLayout = "single";
  get pointsViewLayout() {
    return this.layout;
  }

  /** Captures use only the authored camera. Restore the workspace before
   * the host reapplies its projection, including on a failed readback. */
  withSingleView<T>(read: () => T): T {
    const previous = this.layout;
    this.layout = "single";
    try {
      return read();
    } finally {
      this.layout = previous;
    }
  }
  constructor(private readonly host: ViewHost) {
    this.perspectiveAxisCameras = {
      x: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
      y: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
      z: new THREE.PerspectiveCamera(DEFAULT_CAMERA_FOV, 1, 0.1, 1000),
    };
    this.parallelAxisCameras = {
      x: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
      y: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
      z: new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000),
    };
    // Looking down +Y needs an up vector that is not parallel to the view
    // direction. The sign makes the fixed Y pane read as a conventional top
    // view, with -Z toward the top of the screen.
    this.perspectiveAxisCameras.y.up.set(0, 0, -1);
    this.parallelAxisCameras.y.up.set(0, 0, -1);
  }
  /**
   * Switch the live Points workspace between its original single camera and
   * the synchronized 2×2 placement workspace. This is display state only:
   * no orbit, selection, guide, or point buffer is replaced.
   */
  setPointsViewLayout(layout: PointsViewLayout): void {
    if (layout === this.pointsViewLayout) return;
    this.layout = layout;
    this.host.renderNeeded = true;
    this.host.syncProjection();
    this.syncPointsCanvasLabel();
  }

  /** Switch only the three fixed panes between perspective and parallel
   * projection. Current remains the authored perspective camera. */
  setPointsAxisProjection(projection: PointsAxisProjection): void {
    if (projection === this.pointsAxisProjection) return;
    this.pointsAxisProjection = projection;
    this.host.renderNeeded = true;
    this.syncAxisCameras();
    this.syncPointsCanvasLabel();
  }

  /** Keep the focusable canvas's interaction contract dimensionally honest. */
  syncPointsCanvasLabel(): void {
    this.host.canvas.setAttribute(
      "aria-label",
      this.pointsViewLayout === "four"
        ? this.host.fourDActive
          ? `Four-view 4D fractal workspace. Fixed X, Y, and Z axis views use ${this.pointsAxisProjection} projection and are followed by the adjustable perspective Current view. Edit transforms in the controls panel; only Current accepts view gestures. Camera keys control Current. Shift with arrows or Page Up and Page Down turns the fourth-dimension view, and the bracket keys move the w slice.`
          : `Four-view fractal placement workspace. Fixed X, Y, and Z axis views use ${this.pointsAxisProjection} projection and are followed by the adjustable perspective Current view. Drag a selected transform in any view; camera keys and camera gestures control Current. Arrow keys orbit, plus and minus zoom, and Space pauses or resumes automatic motion.`
        : "Fractal viewpoint. Arrow keys orbit, plus and minus zoom, Space pauses or resumes the automatic motion. In a 4D scene, Shift with arrows or Page Up and Page Down turns the fourth-dimension view, and the bracket keys move the w slice.",
    );
  }

  /**
   * Resolve a browser pointer to the camera and local rectangle that own the
   * gesture. Axis cameras are synchronized here as well as at render time so
   * a press can never race the first repaint after a layout/zoom change.
   */
  pointsInteractionView(
    clientX: number,
    clientY: number,
  ): PointsInteractionView | null {
    const bounds = this.host.canvas.getBoundingClientRect();
    if (this.pointsViewLayout === "single") {
      return {
        kind: "current",
        camera: this.host.camera,
        rect: {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        },
        adjustable: true,
      };
    }

    const scaleX =
      bounds.width > 0 ? this.host.viewportWidth / bounds.width : 1;
    const scaleY =
      bounds.height > 0 ? this.host.viewportHeight / bounds.height : 1;
    const localX = (clientX - bounds.left) * scaleX;
    const localY = (clientY - bounds.top) * scaleY;
    const viewports = this.livePointsViewports();
    const view = pointsViewportAt(viewports, localX, localY);
    if (!view) return null;
    return this.pointsInteractionViewForKind(view.kind, bounds, viewports);
  }

  /** Re-resolve a latched pane after resize or the panel inset changes. */
  pointsInteractionViewForKind(
    kind: PointsViewportKind,
    bounds = this.host.canvas.getBoundingClientRect(),
    viewports = this.livePointsViewports(),
  ): PointsInteractionView | null {
    if (this.pointsViewLayout === "single") {
      if (kind !== "current") return null;
      return {
        kind,
        camera: this.host.camera,
        rect: {
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
        },
        adjustable: true,
      };
    }
    const view = viewports.find((candidate) => candidate.kind === kind);
    if (!view) return null;
    this.syncAxisCameras(viewports);
    const scaleX =
      bounds.width > 0 ? this.host.viewportWidth / bounds.width : 1;
    const scaleY =
      bounds.height > 0 ? this.host.viewportHeight / bounds.height : 1;
    const camera =
      view.kind === "current" ? this.host.camera : this.axisCamera(view.kind);
    return {
      kind: view.kind,
      camera,
      rect: {
        left: bounds.left + view.left / scaleX,
        top: bounds.top + view.top / scaleY,
        width: view.width / scaleX,
        height: view.height / scaleY,
      },
      adjustable: view.adjustable,
    };
  }

  livePointsViewports(): readonly PointsViewportRect[] {
    return fourPointsViewports(
      this.host.viewportWidth,
      this.host.viewportHeight,
      this.host.rightInsetPx,
    );
  }

  axisCamera(
    kind: Exclude<PointsViewportKind, "current">,
  ): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.pointsAxisProjection === "parallel"
      ? this.parallelAxisCameras[kind]
      : this.perspectiveAxisCameras[kind];
  }

  pointsCameraDistanceToTarget(camera: THREE.Camera): number {
    const pose = this.host.lastCameraPose;
    return Math.max(
      Math.hypot(
        camera.position.x - (pose?.[3] ?? 0),
        camera.position.y - (pose?.[4] ?? 0),
        camera.position.z - (pose?.[5] ?? 0),
      ),
      1e-6,
    );
  }

  /** Keep fixed directions while sharing the live target, radius and target-
   * plane framing. Parallel uses the Current lens at the target plane, so
   * toggling projection changes convergence without a scale jump. */
  syncAxisCameras(viewports = this.livePointsViewports()): void {
    const pose = this.host.lastCameraPose;
    const target = new THREE.Vector3(
      pose?.[3] ?? 0,
      pose?.[4] ?? 0,
      pose?.[5] ?? 0,
    );
    const radius = Math.max(this.host.camera.position.distanceTo(target), 1e-6);
    const zoom = Math.max(this.host.camera.zoom, 1e-6);
    const halfHeight =
      (radius *
        Math.tan(THREE.MathUtils.degToRad(this.host.camera.fov * 0.5))) /
      zoom;
    for (const kind of ["x", "y", "z"] as const) {
      const viewport = viewports.find((view) => view.kind === kind);
      const aspect = viewport
        ? viewport.width / Math.max(viewport.height, 1)
        : 1;
      const perspective = this.perspectiveAxisCameras[kind];
      perspective.fov = this.host.camera.fov;
      perspective.near = this.host.camera.near;
      perspective.far = this.host.camera.far;
      perspective.aspect = aspect;
      perspective.zoom = this.host.camera.zoom;
      perspective.clearViewOffset();

      const parallel = this.parallelAxisCameras[kind];
      parallel.left = -halfHeight * aspect;
      parallel.right = halfHeight * aspect;
      parallel.top = halfHeight;
      parallel.bottom = -halfHeight;
      parallel.near = this.host.camera.near;
      parallel.far = this.host.camera.far;
      parallel.zoom = 1;

      for (const camera of [perspective, parallel]) {
        camera.position.copy(target);
        if (kind === "x") camera.position.x += radius;
        else if (kind === "y") camera.position.y += radius;
        else camera.position.z += radius;
        camera.lookAt(target);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      }
    }
  }
}
