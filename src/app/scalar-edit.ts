/**
 * The generic scalar pipeline every slider, select and checkbox on the panel
 * goes through: view guard, then the undo checkpoint and debounced save for a
 * document edit, the spec's own parse and reducer, label sync, and the spec's
 * declared side effects. What one control does (worker forwards, restarts,
 * live tone maps) lives on its SCALAR_CONTROLS entry in control-spec.ts.
 */
import { emitterOnlySurfaceBandRefusal } from "../fractal/surface-de-transforms";
import { applyScalarControl, type ControlEffects } from "./control-spec-core";
import type { Guides } from "./guides";
import type { LightGuides } from "./light-guides";
import type { FractalScene } from "./scene";
import type { AppState } from "./state-model";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

export interface ScalarEditDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  viewIs4D: () => boolean;
  surfaceActive: () => boolean;
  effects: ControlEffects;
  ui: Pick<Ui, "updateLabels" | "flashToast" | "setSolidBalloonAvailable">;
  stopShows: () => void;
  beginEdit: () => void;
  lightGuides: Pick<LightGuides, "refresh">;
  guides: Pick<Guides, "refreshChanged">;
  scene: Pick<FractalScene, "solidBalloonAvailable">;
}

export function createScalarEdit(
  deps: ScalarEditDeps,
): UiHandlers["onScalarControl"] {
  const { ui, effects } = deps;
  return (spec, raw, phase = "input", source = "range") => {
    if (spec.view === "flat" && deps.viewIs4D()) return;
    if (spec.view === "nonFlat" && !deps.viewIs4D()) return;
    // Commit-on-release: the drag's own "input" events already ran the branch
    // below for every intermediate value — each its own undo-coalesced edit —
    // so by the time the trailing "change" reports this commit, the settled
    // value is already live. Route it straight to the spec's `commit` effect
    // and stop: re-applying the reducer here would be a no-op on the same
    // value, and re-running beginEdit would risk cutting a second undo
    // checkpoint for an edit that already happened.
    if (phase === "commit") {
      if (spec.kind === "range") {
        spec.commit?.(deps.state(), effects, deps.state());
      }
      return;
    }
    const previous = deps.state();
    const candidate = applyScalarControl(previous, spec, raw, source);
    if (
      deps.surfaceActive() &&
      candidate.condensationDepthBand !== previous.condensationDepthBand
    ) {
      const refusal = emitterOnlySurfaceBandRefusal(
        candidate.transforms,
        candidate.condensationDepthBand,
      );
      if (refusal !== null) {
        // Reject before the undo checkpoint or renderer restart: an empty
        // band would otherwise exit Surface and hide its recovery control.
        ui.updateLabels(previous);
        ui.flashToast(`Levels unchanged: ${refusal}.`);
        return;
      }
    }
    // Undoable document edits end the drift show; the session-only specs
    // (persisted: false — e.g. autoUpdate) are view preferences and leave it
    // running, like camera input. Notify: a slider/select/checkbox edit is
    // exactly the "the user was doing something else" case.
    if (spec.persisted !== false) {
      deps.stopShows();
      deps.beginEdit();
    }
    deps.replace(candidate);
    ui.updateLabels(deps.state());
    spec.effect?.(deps.state(), effects, previous);
    // The light angle rows move the classic light's marker.
    deps.lightGuides.refresh();
    // A construction that came, left or changed its form is drawn by the
    // guides too. (applyEdit, which refreshes them all, is not on this path.)
    deps.guides.refreshChanged();
    // Threshold and the shared balloon toggle/radius can change the live
    // centre-density refusal without a new worker event.
    ui.setSolidBalloonAvailable(deps.scene.solidBalloonAvailable());
  };
}
