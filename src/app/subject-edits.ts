/**
 * The panel's edits of the subject blocks: the sphairahedron's inversion
 * sphere and face finishes, and the shape trap's shape.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { authoredPickerInversion } from "./sphairahedron-authoring";
import { withSphairahedronFaceFinish } from "./sphairahedron-controls";
import { setShapeTrap, setSphairahedron } from "./state-subjects";
import type { AppState } from "./state-model";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

export interface SubjectEditsDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  /** An ordinary undoable document edit; "always" generates the cloud again
   * whatever the Auto update preference says. */
  applyEdit: (reducer: () => void, effect: "auto" | "always") => void;
  ui: Pick<Ui, "flashToast" | "updateLabels">;
  stopShows: () => void;
  beginEdit: () => void;
  pinCustomMeshes: () => void;
  scene: { readonly surface: SurfaceCalls<"setSurfaceShapeTrap"> };
  restartSurface: () => void;
}

export function createSubjectEdits(deps: SubjectEditsDeps) {
  const { ui } = deps;
  return {
    // The sphairahedron J picker's authoring action: resolve the block, pick
    // the deterministic inversion sphere, author it. "always": the
    // construction's framing ball moves with J, so the camera should re-fit;
    // the Surface restart rides the block-JSON comparison. A picker refusal is
    // a toast, nothing authored.
    onSphairahedronPick: () => {
      const block = deps.state().sphairahedron;
      if (!block) return;
      const inversion = authoredPickerInversion(block);
      if (!inversion) {
        ui.flashToast(
          "No bounded inversion sphere found for this construction — the sphere stays as authored.",
        );
        return;
      }
      deps.applyEdit(() => {
        deps.replace(
          setSphairahedron(deps.state(), {
            ...deps.state().sphairahedron!,
            inversion,
          }),
        );
      }, "always");
    },
    // The per-face finish select's authoring action: the write rule strips
    // classic-valued fields (Classic clears the entry outright, trailing nulls
    // trimmed, the field dropped when every entry is null). The construction
    // itself never moves, so the deterministic regen "auto" asks for is
    // harmless and keeps the panel path identical to every other block edit.
    onSphairahedronFaceFinish: (face, finish) => {
      if (!deps.state().sphairahedron) return;
      deps.applyEdit(() => {
        deps.replace(
          setSphairahedron(
            deps.state(),
            withSphairahedronFaceFinish(
              deps.state().sphairahedron!,
              face,
              finish,
            ),
          ),
        );
      }, "auto");
    },
    onShapeTrapShape: (shape) => {
      const trap = deps.state().shapeTrap;
      if (!trap) return;
      deps.stopShows();
      deps.beginEdit();
      deps.replace(setShapeTrap(deps.state(), { ...trap, shape }));
      deps.pinCustomMeshes();
      ui.updateLabels(deps.state());
      deps.scene.surface.setSurfaceShapeTrap(deps.state().shapeTrap ?? null);
      deps.restartSurface();
    },
  } satisfies Partial<UiHandlers>;
}
