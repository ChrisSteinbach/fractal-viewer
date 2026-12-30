/** Map, schedule, Depth lift and Xaos gestures share a single baseline per
 * target. Live changes feed Points. Only settlement touches an accumulator. */
import type { AppState } from "./state-model";
import type { Ui } from "./ui";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import {
  classifyTransformEdit,
  planTransformEdit,
  type PointsTransformEditEffect,
  type TransformEditPlan,
  type TransformEditSnapshot,
} from "./transform-edit-effects";

interface Accumulator {
  readonly nonFlat: boolean;
  restart(reuseSeed: boolean): void;
}
export interface TransformEditDeps {
  state(): AppState;
  landed(): TransformEditSnapshot | null;
  viewIs4D(): boolean;
  flame: Accumulator;
  solid: Accumulator;
  surfaceActive: () => boolean;
  reenterSurface(keepCamera: boolean): void;
  currentSurfaceEligibility: () => SurfaceEligibilityResult;
  refreshSurfaceEligibility: () => SurfaceEligibilityResult;
  regenerate(): void;
  recolor: () => void;
  applyFourDColor: () => void;
  stopShows(): void;
  beginEdit(kind?: "tweak"): void;
  finishReplacement(): void;
  pinCurrentCustomMeshes: () => void;
  refreshGuides(): void;
  refreshUi: () => void;
  ui: Pick<Ui, "renderTransformList">;
}
export function createTransformEdits(app: TransformEditDeps) {
  const {
    ui,
    flame,
    solid,
    surfaceActive,
    currentSurfaceEligibility,
    refreshSurfaceEligibility,
    recolor,
    applyFourDColor,
    pinCurrentCustomMeshes,
    refreshUi,
  } = app;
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
    const state = app.state();
    return {
      transforms: state.transforms,
      finalTransform: state.finalTransform ?? null,
      symmetry: state.symmetry,
      schedule: state.schedule ?? null,
      depthLift: state.depthLift ?? null,
    };
  }

  function pointSupportMatches(document: TransformEditSnapshot): boolean {
    const landedPointSupport = app.landed();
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
    const state = app.state();
    return planTransformEdit(classifyTransformEdit(previous, document), {
      document,
      displayedNonFlat: app.viewIs4D(),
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
      app.regenerate();
    } else if (effect === "recolor-flat") recolor();
    else if (effect === "recolor-4d") applyFourDColor();
  }

  function applyActiveTransformEffect(
    plan: TransformEditPlan,
    reuseGeometrySeed = false,
  ): void {
    const state = app.state();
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
        app.reenterSurface(plan.preserveSurfaceView);
        return;
      case "none":
      case "next-entry":
        return;
    }
  }

  function clearPendingTransformEdits(): void {
    pendingTransformEdits.clear();
  }

  function applyTransformInput(
    target: TransformEditTarget,
    applyChange: () => void,
    synchronize: () => void = () => {
      const state = app.state();
      ui.renderTransformList(
        state.transforms,
        state.selectedTransform,
        state.finalTransform ?? null,
      );
    },
  ): void {
    const previous = transformEditSnapshot();
    if (!pendingTransformEdits.has(target)) {
      pendingTransformEdits.set(target, previous);
    }
    app.stopShows();
    app.beginEdit();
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
    app.stopShows();
    app.finishReplacement();
    const previous = transformEditSnapshot();
    app.beginEdit("tweak");
    applyReducer();
    pinCurrentCustomMeshes();
    const document = transformEditSnapshot();
    const plan = transformEditPlan(previous, document);
    applyPointsTransformEffect(plan.points);
    app.refreshGuides();
    refreshUi();
    applyActiveTransformEffect(plan, reuseGeometrySeed);
  }

  return {
    clearPendingTransformEdits,
    applyDiscreteTransformEdit,
    applyTransformInput,
    commitTransformEdit,
  };
}
export type TransformEdits = ReturnType<typeof createTransformEdits>;
