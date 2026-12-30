/**
 * Redrawing the panel after the document or the renderer changed: the one
 * place that says which parts must be told, and why Real light is off.
 */
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import type { SceneSnapshot } from "./scene-snapshot";
import type { PointsAxisProjection } from "../points/points-view-layout";
import type { RendererLayout } from "./renderer-switch";
import type { FractalScene } from "./scene";
import type { AppState } from "./state-model";
import type { RealLightRefusal } from "./surface-lighting-controls";
import type { SurfaceSession } from "./surface-session";
import type { Ui } from "./ui";

export interface PanelRefreshDeps {
  state: () => AppState;
  ui: Pick<
    Ui,
    | "setPointsViewLayout"
    | "setPointsAxisProjection"
    | "setRealLightRefusal"
    | "updateLabels"
    | "setPortableLinkSharingAvailable"
    | "setSolidBalloonAvailable"
    | "renderTransformList"
    | "renderTransformEditor"
    | "renderXaosSection"
  >;
  scene: Pick<
    FractalScene,
    "setPointsAxisProjection" | "solidBalloonAvailable"
  > & {
    readonly surface: {
      readonly surfaceSessionMaterials?: { optics?: boolean } | null;
    };
  };
  layout: Pick<RendererLayout, "points" | "show">;
  /** Built after this is, so asked for. */
  surfaceSession: () => Pick<SurfaceSession, "pendingMode" | "facts">;
  surfaceActive: () => boolean;
  webgpuAvailable: () => boolean;
  document: () => SceneSnapshot;
  // The parts that redraw themselves.
  followRenderer: () => void;
  refreshClipNotes: () => void;
  refreshLightGuides: () => void;
  syncContinuousZoomUi: () => void;
  refreshEligibility: () => void;
  refreshGuides: () => void;
  reconcileEvolution: () => void;
}

export function createPanelRefresh(deps: PanelRefreshDeps) {
  const { ui, scene, layout } = deps;
  /** How Points is viewed. Editing-workspace chrome, not document state. */
  let pointsAxisProjection: PointsAxisProjection = "perspective";

  /** Why real light cannot draw this scene here, for the panel. */
  function realLightRefusal(): RealLightRefusal | null {
    if (!deps.webgpuAvailable()) return "webgpu";
    if (!deps.surfaceActive()) return null;
    if (deps.surfaceSession().facts.realLightFailed) return "failed";
    return scene.surface.surfaceSessionMaterials?.optics === true
      ? "glass"
      : null;
  }

  function refreshUi(): void {
    const state = deps.state();
    deps.followRenderer();
    ui.setPointsViewLayout(layout.points);
    ui.setPointsAxisProjection(pointsAxisProjection);
    ui.setRealLightRefusal(realLightRefusal());
    deps.refreshClipNotes();
    ui.updateLabels(state);
    deps.refreshLightGuides();
    scene.setPointsAxisProjection(pointsAxisProjection);
    layout.show(deps.surfaceSession().pendingMode ?? state.renderMode);
    deps.syncContinuousZoomUi();
    ui.setPortableLinkSharingAvailable(!sceneHasCustomMeshes(deps.document()));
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
    deps.refreshEligibility();
    // A block edit that reached the document through anything but the panel
    // pipeline (an undo/redo step, a loaded link) still reshapes the subject
    // guides — the pipeline's own hook covers only onScalarControl.
    deps.refreshGuides();
    deps.reconcileEvolution();
  }

  function setAxisProjection(projection: PointsAxisProjection): void {
    pointsAxisProjection = projection;
    scene.setPointsAxisProjection(projection);
  }

  return { refreshUi, realLightRefusal, setAxisProjection };
}
