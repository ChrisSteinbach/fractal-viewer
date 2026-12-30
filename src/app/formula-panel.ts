/** Chain twist and Shape trap: what a scene may add to an escape-time chain or
 * a Mandelbulb, in Surface and in Glass. Which formulas take which of them is
 * decided in panel-applicability.ts, and what a document says against it by
 * surface-eligibility.ts; this shows both. */
import { resolveGlass } from "../fractal/glass-settings";
import { twistWIsNonTrivial } from "../fractal/twist";
import { shapeTrapGeometryBandMode } from "./control-spec-trap";
import {
  resolvePanelApplicability,
  type PanelApplicabilityId,
  type PanelContext,
} from "./panel-applicability";
import type { AppState } from "./state-model";
import { chainTwistGate } from "./surface-eligibility-twist";
import { surfaceTrapGeometryRestriction } from "./surface-eligibility-forward";

const TWIST_BESIDE_TRAP =
  "A scene has either a chain twist or a shape trap. Choose None as the trap shape to use the twist.";
const TRAP_BESIDE_TWIST =
  "A scene has either a chain twist or a shape trap. Set the twist to zero to use a trap.";

export const CHAIN_TWIST_CONTROL_IDS = [
  "chainTwistRotationXSlider",
  "chainTwistRotationYSlider",
  "chainTwistRotationZSlider",
  "chainTwistOffsetXSlider",
  "chainTwistOffsetYSlider",
  "chainTwistOffsetZSlider",
  "chainTwistXWSlider",
  "chainTwistYWSlider",
  "chainTwistZWSlider",
  "chainTwistWOffsetSlider",
] as const;

/** Why an authored trap shows nowhere, or null when it does. */
function unseenTrap(
  { shapeTrap, surface, glass }: AppState,
  context: PanelContext,
  canBeGeometry: boolean,
): string | null {
  if (!shapeTrap || (shapeTrap.geometry && canBeGeometry)) return null;
  const orGeometry = canBeGeometry ? ", or use it as geometry" : "";
  if (context.glass && resolveGlass(glass).look === "clear")
    return `Clear glass has no color. Choose Colored or Sealed to see this trap${orGeometry}.`;
  return surface.colorSource === "shapeTrap"
    ? null
    : `Nothing shows this trap yet. Choose Shape trap in Scene color${orGeometry}.`;
}

export class FormulaPanel {
  constructor(
    private readonly doc: Document,
    /** Turn a bound control off or on, its exact number with it. */
    private readonly setDisabled: (id: string, disabled: boolean) => void,
  ) {}

  private get(id: string): HTMLElement {
    const element = this.doc.getElementById(id);
    if (!element) throw new Error(`Missing #${id}`);
    return element;
  }

  private show(id: string, shown: boolean): void {
    this.get(id).classList.toggle("hidden", !shown);
  }

  private tell(id: string, reason: string | null): void {
    this.get(id).textContent = reason ?? "";
    this.show(id, reason !== null);
  }

  sync(state: AppState, context: PanelContext): void {
    const applies = (id: PanelApplicabilityId): boolean =>
      resolvePanelApplicability(id, context).kind === "enabled";
    const nonFlat = context.dimension === "nonFlat";
    const { chainTwist, shapeTrap: trap } = state;

    // No estimator has a trap on a twisted chain, and a scene with both would
    // leave the renderer. So each rests while the other is in use.
    const twisted = chainTwistGate(chainTwist).verdict === "live";
    this.show("chainTwistSection", applies("chainTwist"));
    // A flat chain has no fourth axis to turn. A twist that has one anyway
    // keeps its rows on every formula, so that it can be cleared: that is the
    // way out of the Mandelbulb's refusal.
    this.show(
      "chainTwist4DRows",
      nonFlat || twistWIsNonTrivial(chainTwist ?? {}),
    );
    this.tell("chainTwistNote", trap ? TWIST_BESIDE_TRAP : null);
    for (const id of CHAIN_TWIST_CONTROL_IDS)
      this.setDisabled(id, trap !== undefined);

    this.show("surfaceTrapSection", applies("surfaceTrap"));
    this.show("surfaceTrapControls", trap !== undefined);
    this.show("surfaceTrapThresholdRow", trap?.mode === "threshold");
    // A trap colors every orbit. As a shape it needs the derivative that only
    // a chain of conformal folds has.
    const canBeGeometry =
      trap !== undefined &&
      applies("surfaceTrapGeometry") &&
      surfaceTrapGeometryRestriction(state.transforms, nonFlat) === null;
    const geometry = canBeGeometry && trap.geometry === true;
    this.show("surfaceTrapGeometryRow", canBeGeometry);
    this.show("surfaceTrapGeometryLevels", geometry);
    this.show(
      "surfaceTrapGeometryCustom",
      geometry && shapeTrapGeometryBandMode(state) === "custom",
    );
    const blocked = twisted && !trap;
    this.setDisabled("surfaceTrapShape", blocked);
    this.tell(
      "surfaceTrapNote",
      blocked ? TRAP_BESIDE_TWIST : unseenTrap(state, context, canBeGeometry),
    );
  }
}
