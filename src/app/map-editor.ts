/** Selected map and final lens commands. A slider updates its guide,
 * a guide drag updates the slider. Rebuilding the active input loses capture. */
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { TransformEdits } from "./transform-edits";
import {
  addTransform,
  removeTransform,
  updateTransform,
  setTransformEmitter,
  setFinalTransform,
} from "./state-composition";
import { selectTransform } from "./state-view";
import type { AppState } from "./state-model";
import { defaultFinalTransform } from "../fractal/presets-surface";
import type { ShapeSpec, Transform } from "../fractal/types";
import { bundledEmitterShape } from "./bundled-shapes";
import { defaultAuthoredShape } from "./authored-shape";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
import {
  analyzeFinalSwirlRadiusControl,
  prepareFinalSwirlRadiusEdit,
} from "./swirl-radius-control";
import { probeVariationSurface } from "./variation-surface-probe";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import type { TransformGeometry } from "./interactions";

type MapHandlers = Pick<
  UiHandlers,
  | "onAdd"
  | "onAddEmitter"
  | "onRemove"
  | "onSelect"
  | "onTransformGeometry"
  | "onTransformCommit"
  | "onProbeVariationSurface"
  | "onTransformEmitter"
  | "onTransformEmitterShape"
  | "onToggleFinalTransform"
  | "onFinalTransformGeometry"
  | "onFinalSwirlRadius"
>;

export interface MapEditorDeps extends TransformEdits {
  state(): AppState;
  replace(next: AppState): void;
  ui: Pick<
    Ui,
    | "renderTransformList"
    | "renderTransformEditor"
    | "flashToast"
    | "setFinalSwirlRadius"
  >;
  refreshUi(): void;
  refreshGuides(): void;
  setGuideGeometry(index: number, geometry: TransformGeometry): void;
  surfaceEligibilityWith(
    this: void,
    transforms: Transform[],
    final: Transform | null,
  ): SurfaceEligibilityResult;
}

function emitter(kind: Parameters<MapHandlers["onAddEmitter"]>[0]) {
  return kind === "custom" ? defaultAuthoredShape() : bundledEmitterShape(kind);
}

export function createMapEditor(app: MapEditorDeps) {
  const {
    ui,
    applyTransformInput,
    applyDiscreteTransformEdit,
    clearPendingTransformEdits,
    commitTransformEdit,
    surfaceEligibilityWith,
  } = app;
  function discrete(reduce: (state: AppState) => AppState) {
    applyDiscreteTransformEdit(() => app.replace(reduce(app.state())));
  }
  /** The radius belongs to the authored final, independently of Surface's
   * active session. Recompute at the geometry/eligibility seam so Scale,
   * Position, symmetry, schedule and undo all update the same readout. */
  function refreshFinalSwirlRadius(): void {
    const state = app.state();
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

  function applyEmitter(index: number, shape: ShapeSpec | null) {
    discrete((state) => setTransformEmitter(state, index, shape));
  }

  const handlers: MapHandlers = {
    onAdd: () => discrete(addTransform),
    onRemove: () => discrete(removeTransform),
    onAddEmitter: (kind) =>
      discrete((state) => {
        const added = addTransform(state);
        const index = added.transforms.length - 1;
        return selectTransform(
          setTransformEmitter(added, index, emitter(kind)),
          index,
        );
      }),
    onTransformEmitter: (index, kind) =>
      applyEmitter(index, kind === null ? null : emitter(kind)),
    onTransformEmitterShape: applyEmitter,
    onSelect: (index) => {
      clearPendingTransformEdits();
      app.replace(selectTransform(app.state(), index));
      app.refreshGuides();
      app.refreshUi();
    },
    onTransformGeometry: (index, geometry) => {
      // A panel transform input: the settled planner owns regeneration and
      // renderer work; this path adds only its own guide push.
      applyTransformInput(index, () => {
        app.replace(updateTransform(app.state(), index, geometry));
        app.setGuideGeometry(index, geometry);
      });
    },
    onTransformCommit: commitTransformEdit,
    // The picker's Surface badge: the button's own derivation
    // (surfaceEligibilityWith), per candidate.
    onProbeVariationSurface: (target, candidates, weight) =>
      probeVariationSurface(
        app.state().transforms,
        app.state().finalTransform ?? null,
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
            app.state().symmetry,
            app.state().schedule,
          );
          return edit.ok ? edit.transform : null;
        },
      ),
    onToggleFinalTransform: (checked) => {
      applyDiscreteTransformEdit(() => {
        let state = app.state();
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
        app.replace(state);
      });
    },
    onFinalTransformGeometry: (geometry) => {
      // A panel-slider final-transform edit — the gate tracks lens edits too:
      // a near-zero scale, a non-fold variation or a w block on the final all
      // move the analyzers.
      applyTransformInput("final", () => {
        app.replace(setFinalTransform(app.state(), { id: 0, ...geometry }));
      });
    },
    onFinalSwirlRadius: (radius) => {
      const state = app.state();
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
          app.replace(setFinalTransform(app.state(), edit.transform));
        },
        () => {
          const state = app.state();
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
  };
  return {
    handlers,
    applyEmitter,
    refreshFinalSwirlRadius,
    onTransformChange: (index: number, geometry: TransformGeometry) => {
      // A guide-box drag is a system edit (unlike a camera drag): it ends
      // the drift show like every other undoable edit, through the same
      // planned input path as the panel sliders.
      applyTransformInput(index, () => {
        app.replace(updateTransform(app.state(), index, geometry));
      });
      // This path alone re-renders the panel editor so its numbers track
      // the dragged box — safe here and ONLY here among the drag paths,
      // because this gesture's pointer is on the canvas, not on a panel
      // slider the rebuild would tear out from under it.
      ui.renderTransformEditor(
        app.state().transforms[index],
        index,
        app.state().transforms.length,
      );
    },
  };
}
