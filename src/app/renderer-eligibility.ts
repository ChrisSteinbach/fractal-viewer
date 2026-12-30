/**
 * Which renderers the document on screen can use, told to the panel on every
 * change: Surface's verdict, the subject blocks' Flame and Solid refusals,
 * and the session changes a new block owes.
 */
import type { Transform } from "../shape/types";
import type { RenderMode, AppState } from "./state-model";
import { surfaceEligibilityOf } from "./surface-eligibility";
import { subjectRenderModeRefusal } from "./surface-eligibility-subjects";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import { glassUsesExactSpheres } from "./surface-optics-backend";
import type { Ui } from "./ui";

export interface RendererEligibilityDeps {
  state: () => AppState;
  computeAvailable: () => boolean;
  ui: Pick<
    Ui,
    "setSurfaceEligibility" | "setSubjectModeRefusal" | "flashToast"
  >;
  switchRenderMode: (mode: RenderMode) => void;
  /** Glass has its own gate, refreshed ahead of Surface's. */
  refreshGlass: () => void;
  refreshFinalSwirlRadius: () => void;
  followLegEngine: () => void;
  syncBackdrop: () => void;
  surfaceActive: () => boolean;
  /** Whether the live Surface session draws the document's subject blocks. */
  surfaceDrawsBlocks: () => boolean;
  restartSurface: () => void;
  roundedGlassActive: () => boolean;
}

export function createRendererEligibility(deps: RendererEligibilityDeps) {
  const { ui } = deps;

  /** {@link current} with the two inputs a variation candidate changes
   * swapped in — the picker's Surface probe asks this so its badge and the
   * button share one derivation call. */
  function surfaceWith(
    transforms: Transform[],
    finalTransform: Transform | null,
  ): SurfaceEligibilityResult {
    return surfaceEligibilityOf(
      { ...deps.state(), transforms, finalTransform },
      { computeAvailable: deps.computeAvailable() },
    );
  }

  /**
   * Keep the Surface mode button's gate tracking the DOCUMENT. The
   * classification itself — five analyzers, the tracers' uniform caps, and
   * every user-facing sentence — is `surface-eligibility.ts`'s pure
   * `deriveSurfaceEligibility`, tested over the shipped presets; this
   * contributes exactly the two live inputs the document cannot answer (the
   * current state and this machine's compute availability). The app asks on
   * refreshUi — the chokepoint every whole-system edit, snapshot load, and
   * undo/redo funnels through — PLUS directly from the drag paths that
   * deliberately skip refreshUi (transform/final geometry sliders, guide-box
   * drags, and the symmetry effects in control-spec.ts), so the button
   * enables/disables live as variations, 4D blocks, scales, weights, or
   * symmetry orders change — mid-drag included, where a stale-enabled button
   * routed a plainly ineligible system into a render-failure toast.
   */
  function current(): SurfaceEligibilityResult {
    const state = deps.state();
    return surfaceWith(state.transforms, state.finalTransform ?? null);
  }

  function refreshSurface(): SurfaceEligibilityResult {
    deps.refreshGlass();
    const eligibility = current();
    // The route kind rides along for the transform editor's Finish group:
    // a forward-orbit route shades the whole object with the head
    // transform's finish, and the panel says so on the rows it would skip.
    ui.setSurfaceEligibility(
      eligibility.status,
      eligibility.note,
      eligibility.kind,
      eligibility.recovery ?? null,
    );
    deps.refreshFinalSwirlRadius();
    deps.followLegEngine();
    return eligibility;
  }

  /** Why a renderer cannot draw the blocks of this scene: the first of them, in
   * their own order, that refuses it. The door and the mode buttons ask the
   * same, so that neither can say another thing. */
  function blockRefusal(mode: RenderMode): string | null {
    const { sphereInversion, sphairahedron } = deps.state();
    return subjectRenderModeRefusal(sphereInversion, sphairahedron, mode);
  }

  /** A block the live Flame or Solid cannot draw arrived (undo, a loaded
   * link): leave for Points once this refresh returns, with the reason as a
   * toast. */
  function leaveIfRefused(): void {
    const note = blockRefusal(deps.state().renderMode);
    if (note === null) return;
    queueMicrotask(() => {
      if (blockRefusal(deps.state().renderMode)) {
        deps.switchRenderMode("points");
        ui.flashToast(note);
      }
    });
  }

  /** A session draws the subject block it was started with (decision 8,
   * docs/sphere-inversion-gpu.md). So a block that was added, edited or
   * removed, by hand, by undo, by a timeline leg or an import, starts the
   * session again and may change its engine, or end it with a reason. Glass
   * has two renderers, one for the exact spheres alone, and may have to change
   * over. */
  function syncSubjectSurfaceSession(): void {
    const glassHasOther = (): boolean =>
      deps.state().renderMode === "glass" &&
      deps.roundedGlassActive() ===
        glassUsesExactSpheres(deps.state().sphereInversion);
    if (glassHasOther()) {
      queueMicrotask(() => {
        if (!glassHasOther()) return;
        deps.switchRenderMode("points");
        deps.switchRenderMode("glass");
      });
    } else if (deps.surfaceActive() && !deps.surfaceDrawsBlocks()) {
      deps.restartSurface();
    }
  }

  /** Everything the subject blocks owe after a whole refresh. */
  function refreshSubjects(): void {
    leaveIfRefused();
    // The generated flame backdrop draws the maps, so it rests on its gradient
    // while a sphere inversion stands in for them.
    deps.syncBackdrop();
    syncSubjectSurfaceSession();
    // One write for both buttons. When each family wrote them, the last one's
    // "no refusal" turned on again what the first had turned off.
    ui.setSubjectModeRefusal(blockRefusal("flame"));
  }

  return { current, surfaceWith, refreshSurface, refreshSubjects };
}
