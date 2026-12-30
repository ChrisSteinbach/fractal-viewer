/**
 * Paints the color legend. WHICH key it shows is `legend-spec.ts`'s decision.
 */
import { deriveLegend } from "./legend-spec";
import type { LegendPaletteControl, LegendSpec } from "./legend-spec";
import type { AppState } from "./state-model";
import type { PaletteSelection } from "../fractal/palette";

export class LegendView {
  private readonly legend: HTMLElement;
  private readonly legendBar: HTMLElement;
  private readonly legendLabels: HTMLElement;
  private readonly legendLabelLow: HTMLElement;
  private readonly legendLabelMid: HTMLElement;
  private readonly legendLabelHigh: HTMLElement;
  private readonly legendSwatches: HTMLElement;
  /** While true, {@link updateLegend} shows the by-transform swatch strip
   * regardless of the state's color mode — the "Watch it build" showcase's
   * display-only recolor. Set/cleared by main.ts as the showcase
   * arms/disarms, each followed by an updateLabels sync. */
  private replayShowcaseLegend = false;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
  ) {
    this.legend = byId("legend");
    this.legendBar = byId("legendBar");
    this.legendLabels = byId("legendLabels");
    this.legendLabelLow = byId("legendLabelLow");
    this.legendLabelMid = byId("legendLabelMid");
    this.legendLabelHigh = byId("legendLabelHigh");
    this.legendSwatches = byId("legendSwatches");
  }

  /**
   * Reflect the color legend: an unobtrusive key for what
   * the current view's colors mean. WHICH key is `legend-spec.ts`'s
   * {@link deriveLegend} — a pure derivation off state, where the three
   * families and their priority order are documented; this method only
   * gathers the two things state cannot answer and paints the result.
   *
   * Takes the caller's already-computed `nonFlat` (see `updateLabels`) rather
   * than recomputing `systemIsNonFlat` here, so the two never risk reading a
   * different answer within the same refresh.
   */
  update(
    state: AppState,
    nonFlat: boolean,
    paletteName: (
      control: LegendPaletteControl,
      id: PaletteSelection,
    ) => string,
  ): void {
    this.paintLegend(
      deriveLegend({
        state,
        nonFlat,
        replayShowcase: this.replayShowcaseLegend,
        paletteName,
      }),
    );
  }

  /** Arm/disarm the replay showcase's legend presentation — see
   * {@link replayShowcaseLegend}. Recorded only; the caller's
   * updateLabels sync repaints. */
  setReplayShowcaseLegend(on: boolean): void {
    this.replayShowcaseLegend = on;
  }

  /**
   * Paint a {@link LegendSpec} — the whole of the panel's legend behavior
   * that touches the DOM. Every decision (which family, which gradient,
   * which labels) was made by {@link deriveLegend}; nothing here reads state.
   *
   * The hidden and swatch cases deliberately leave the bar's gradient and
   * labels alone — only a bar repaints them, and it always writes all three
   * labels, so no stale "in our 3-space" can outlive the ramp it described.
   */
  private paintLegend(spec: LegendSpec): void {
    if (spec.kind === "hidden") {
      this.legend.classList.add("hidden");
      return;
    }
    const isBar = spec.kind === "bar";
    this.legend.classList.remove("hidden");
    this.legendBar.classList.toggle("hidden", !isBar);
    this.legendLabels.classList.toggle("hidden", !isBar);
    this.legendSwatches.classList.toggle("hidden", isBar);
    if (spec.kind === "bar") {
      this.legendBar.style.backgroundImage = spec.gradient;
      this.legendLabelLow.textContent = spec.low;
      this.legendLabelMid.textContent = spec.mid;
      this.legendLabelHigh.textContent = spec.high;
      return;
    }
    this.legendSwatches.replaceChildren();
    for (const item of spec.items) {
      const span = this.doc.createElement("span");
      if (item.kind === "label") {
        span.className = "legend-more";
        span.textContent = item.text;
      } else {
        span.className = "legend-swatch";
        span.style.backgroundColor = item.color;
      }
      this.legendSwatches.appendChild(span);
    }
  }
}
