/** Glass's part of the panel: its own section, its Scene color, what rests in
 * its studio, the mode button's refusal and the status line above the
 * accordion. What each shared control does in Glass is decided in
 * panel-applicability.ts; this reflects the answers that only Glass's own
 * parts show. See docs/panel-ia.md. */
import { isGlassOrbitSource, resolveGlass } from "../fractal/glass-settings";
import { glassShapeTrap } from "./glass-color";
import { glassSubject } from "./glass-source";
import {
  resolvePanelApplicability,
  type GlassContext,
  type PanelApplicabilityId,
  type PanelContext,
} from "./panel-applicability";
import type { AppState } from "./state-model";

const CLEAR_COLOR_REASON =
  "Clear glass has no color. Choose Colored or Sealed in Glass.";
const EXACT_COLOR_REASON =
  "Exact sphere-inversion glass is always clear. Surface still uses these colors.";

/** What Glass draws of a document, and what stands around it. */
export function glassContext(state: AppState): GlassContext | null {
  if (state.renderMode !== "glass") return null;
  const subject = glassSubject(state);
  return {
    subject,
    surroundings:
      subject === "exact" ? "scene" : resolveGlass(state.glass).surroundings,
  };
}

/** What Glass needs of the panel around it. */
export interface GlassPanelParts {
  /** Turn a bound control off or on, its exact number with it. */
  setDisabled: (id: string, disabled: boolean) => void;
  /** The same for the custom gradient editor beside a palette. */
  setRampDisabled: (
    kind: "glassRamp" | "glassOrbit" | "surface" | "background",
    disabled: boolean,
  ) => void;
}

export class GlassPanel {
  private readonly progress: HTMLElement;

  constructor(
    private readonly doc: Document,
    private readonly parts: GlassPanelParts,
  ) {
    this.progress = this.get("glassProgress");
  }

  private get<T extends HTMLElement>(id: string): T {
    const element = this.doc.getElementById(id);
    if (!element) throw new Error(`Missing #${id}`);
    return element as T;
  }

  private show(id: string, shown: boolean): void {
    this.get(id).classList.toggle("hidden", !shown);
  }

  /** A reason beside dormant controls, and no note without one. */
  private tell(id: string, reason: string | null): void {
    this.get(id).textContent = reason ?? "";
    this.show(id, reason !== null);
  }

  /** Reflect the document. It has the last word on Surface's Scene color, which
   * a formula's skin samples, so run it after Surface's own rows. */
  sync(state: AppState, context: PanelContext): void {
    const applies = (id: PanelApplicabilityId): boolean =>
      resolvePanelApplicability(id, context).kind === "enabled";
    const exact = context.glass?.subject === "exact";
    this.show("glassStatus", context.glass !== null);
    this.show("glassSection", applies("glassInspector"));
    this.show(
      "glassTouchTurnRow",
      context.glass !== null && context.dimension === "nonFlat",
    );
    this.show("roundedGlassControls", !exact);
    this.show("glassTimingHint", !exact);
    this.show("glassExactNote", exact);
    this.show("glassColorStrengthRow", state.glass?.look === "colored");
    const look = this.get<HTMLSelectElement>("glassLook");
    for (const option of look.options) {
      option.hidden = exact && option.value !== "clear";
    }
    look.disabled = exact;
    if (exact) {
      // A look that a rounded scene left behind stays in the document.
      look.value = "clear";
      look.setAttribute("aria-describedby", "glassExactNote");
    } else {
      look.removeAttribute("aria-describedby");
    }
    this.syncBackdrop(context);
    this.show("surfaceAntialiasRow", applies("surfaceSamples"));
    this.show("glassSamplesRow", applies("glassSamples"));
    this.show("glassColorSection", applies("glassColor"));
    this.syncPointColor(state, context);
    this.syncFormulaColor(state, context);
  }

  /** The studio brings a sky, so the scene's backdrop rests meanwhile. */
  private syncBackdrop(context: PanelContext): void {
    const applies = resolvePanelApplicability("background", context);
    const reason = applies.kind === "disabled" ? applies.reason : null;
    const rests = reason !== null;
    this.tell("backgroundNote", reason);
    for (const id of [
      "background",
      "backgroundShape",
      "backgroundFlamePalette",
    ]) {
      this.parts.setDisabled(id, rests);
    }
    this.parts.setRampDisabled("background", rests);
    for (const id of ["backgroundTop", "backgroundBottom"]) {
      this.get<HTMLInputElement>(id).disabled = rests;
    }
  }

  /** Why the scene's glass has no color, or null when it has. */
  private colorless(state: AppState, glass: GlassContext | null) {
    if (glass === null || glass.subject === null) return null;
    if (glass.subject === "exact") return EXACT_COLOR_REASON;
    return resolveGlass(state.glass).look === "clear"
      ? CLEAR_COLOR_REASON
      : null;
  }

  /** Glass's own Scene color, for a skin grown on points. Height and Radius
   * use the shared ramp and contrast; the orbit sources use Surface's palette,
   * and its orbit trap the Color speed. */
  private syncPointColor(
    state: AppState,
    { glass, dimension }: PanelContext,
  ): void {
    const source = resolveGlass(state.glass).colorSource;
    const ramp = source === "height" || source === "radius";
    this.show("glassRampPaletteRow", ramp);
    this.show("glassColorGammaRow", ramp);
    this.show("glassOrbitPaletteRow", isGlassOrbitSource(source));
    this.show("glassColorSpeedRow", source === "palette");
    const reason =
      glass?.subject === "points" ? this.colorless(state, glass) : null;
    const dormant = reason !== null;
    this.tell("glassColorNote", reason);
    for (const id of [
      "glassColorSource",
      "glassRampPalette",
      "glassColorGammaSlider",
      "glassOrbitPalette",
      "glassColorSpeedSlider",
    ]) {
      this.parts.setDisabled(id, dormant);
    }
    this.parts.setRampDisabled("glassRamp", dormant);
    this.parts.setRampDisabled("glassOrbit", dormant);
    const radius = this.get("glassColorSource").querySelector(
      'option[value="radius"]',
    );
    if (radius) {
      radius.textContent =
        dimension === "nonFlat"
          ? "By 4D Radius (warm→cool)"
          : "By Radius (warm→cool)";
    }
  }

  /** Surface's Scene color, for a skin filled from a formula: it samples the
   * same source and palette. No Glass formula weights its orbit trap, so Color
   * speed hides, and a trap needs a family that evaluates one. */
  private syncFormulaColor(state: AppState, { glass }: PanelContext): void {
    const subject = glass?.subject ?? null;
    const reason = subject === "points" ? null : this.colorless(state, glass);
    this.tell("surfaceColorGlassNote", reason);
    const source = this.get<HTMLSelectElement>("surfaceColorSource");
    for (const id of ["surfaceColorSource", "surfacePalette"]) {
      this.parts.setDisabled(id, reason !== null);
    }
    this.parts.setRampDisabled("surface", reason !== null);
    if (reason === null) {
      source.removeAttribute("aria-describedby");
    } else {
      source.setAttribute("aria-describedby", "surfaceColorGlassNote");
    }
    if (subject !== null) this.show("surfaceColorSpeedRow", false);
    const trap = source.querySelector<HTMLOptionElement>(
      'option[value="shapeTrap"]',
    );
    if (trap) {
      trap.disabled =
        subject !== null &&
        subject !== "exact" &&
        subject !== "points" &&
        !glassShapeTrap(state, subject);
    }
  }

  /** Why Glass cannot draw this scene here, or null when it can. */
  setEligibility(reason: string | null): void {
    const button = this.get("modeGlassBtn");
    // A refused door still exposes its reason to keyboard and touch.
    button.setAttribute("aria-disabled", String(reason !== null));
    const title = reason ?? "Render the fractal in glass";
    if (button.title !== title) button.title = title;
  }

  /** Whether the view is closer than Sealed's detail reaches. */
  setZoomLimited(limited: boolean): void {
    this.show("glassZoomNote", limited);
  }

  setProgress(label: string, fraction = 0): void {
    if (this.progress.textContent !== label) this.progress.textContent = label;
    this.progress.style.setProperty("--progress", `${String(100 * fraction)}%`);
  }

  /** View / Device: whether one finger turns a 4D scene, for this session. */
  touchTurnsFourD(): boolean {
    return this.get<HTMLInputElement>("glassTouchTurn").checked;
  }
}
