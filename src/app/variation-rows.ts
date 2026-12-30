/** One transform's variation draft, picker and live row handles. A row edit
 * publishes geometry on input. The surrounding form owns trailing commits. */
import {
  VARIATION_TYPES,
  type Variation,
  type VariationType,
} from "../fractal/types";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
import type { FinalSwirlRadiusControlAnalysis } from "./swirl-radius-control";
import { MAX_VARIATION_WEIGHT } from "./persist-variations";
import {
  buildVariationPicker,
  paintVariationThumbnail,
  type VariationPicker,
} from "./variation-picker";
import type { VariationSurfaceOutlook } from "./variation-surface-probe";
import {
  variationFields,
  variationLabel,
  sameVariationRows,
  writeVariationField,
  type VariationField,
} from "./variation-fields";
import {
  syncLinearEditorValue,
  type AxisControl,
  type EditorRangeOptions,
} from "./editor-range";

/**
 * Variation blend-weight slider bounds. Linear (not log like selection
 * weight): a variation's strength reads naturally as a `-2…2` coefficient.
 * Negative weights are real objects, not degenerate ones — the classic
 * Mandelbox is `s = -1.5`, and reflection blends need `w < 0` — so the slider
 * reaches them directly instead of leaving them URL/`.flame`-import-only. `0`
 * contributes nothing but keeps the row; removal is the row's × button.
 */
const VARIATION_WEIGHT_MIN = -2;
const VARIATION_WEIGHT_MAX = 2;
/** How far a typed weight stretches that span: what a saved file keeps. */
const VARIATION_WEIGHT_WIDEN = {
  limit: { min: -MAX_VARIATION_WEIGHT, max: MAX_VARIATION_WEIGHT },
};
const DEFAULT_VARIATION_WEIGHT = 1;

interface VariationHost {
  pair(options: EditorRangeOptions): AxisControl["numeric"];
  explain(container: HTMLElement, summary: string, body: string): void;
  probe(
    types: readonly VariationType[],
    weight: number,
  ): VariationSurfaceOutlook | null;
  input(): void;
  changeList(): void;
  radius(): FinalSwirlRadiusControlAnalysis | null;
  setRadius(value: number): void;
  commitRadius(): void;
}

export class VariationRows {
  private readonly doc: Document;
  private readonly list: HTMLElement;
  private readonly picker: VariationPicker;
  private draft: Variation[];
  private readonly weights: AxisControl[] = [];
  private swirlRadius:
    (AxisControl & { note: HTMLElement; fit: HTMLButtonElement }) | null = null;

  constructor(
    group: HTMLElement,
    private readonly final: boolean,
    values: readonly Variation[],
    private readonly host: VariationHost,
  ) {
    this.doc = group.ownerDocument;
    this.draft = values.map((v) => ({ ...v }));
    this.list = this.doc.createElement("div");
    this.list.className = "variation-list";
    this.picker = buildVariationPicker({
      doc: this.doc,
      label: variationLabel,
      used: () => new Set(this.draft.map((v) => v.type)),
      surfaceOutlook: () =>
        host.probe(VARIATION_TYPES, DEFAULT_VARIATION_WEIGHT),
      pick: (type, weight = DEFAULT_VARIATION_WEIGHT) => {
        this.draft.push({ type, weight });
        this.render();
        host.changeList();
      },
    });
    group.append(this.list, this.picker.root);
    this.render();
  }

  get length(): number {
    return this.draft.length;
  }
  get values(): readonly Readonly<Variation>[] {
    return this.draft;
  }

  /** The probe reads the published scene. Refresh only after publication. */
  refreshPicker(): void {
    this.picker.refresh();
  }

  /** Keep row and draft identities on weight changes. Swirl compensation can
   * refresh the document synchronously during an active radius gesture. */
  sync(values: readonly Variation[]): void {
    if (!sameVariationRows(this.draft, values)) {
      this.draft = values.map((v) => ({ ...v }));
      this.render();
      this.refreshPicker();
      return;
    }
    values.forEach(({ weight }, i) => {
      if (this.draft[i].weight === weight) return;
      this.draft[i].weight = weight;
      const control = this.weights[i];
      syncLinearEditorValue(control, weight, {
        min: VARIATION_WEIGHT_MIN,
        max: VARIATION_WEIGHT_MAX,
        step: 0.05,
      });
      control.readout.textContent = weight.toFixed(2);
    });
  }

  private render(): void {
    this.list.replaceChildren();
    this.weights.length = 0;
    this.swirlRadius = null;
    this.draft.forEach((variation, i) => {
      const row = this.doc.createElement("div");
      row.className = "editor-row variation-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      // The picker's thumbnail, small, so applied rows stay recognisable
      // after the picker closes.
      const icon = this.doc.createElement("canvas");
      icon.className = "variation-row-thumb";
      icon.setAttribute("aria-hidden", "true");
      paintVariationThumbnail(icon, variation.type);
      name.append(icon, variationLabel(variation.type));

      const slider = this.doc.createElement("input");
      slider.type = "range";
      // Imported and compensated weights can exceed the convenience span.
      // Keep their actual values editable instead of throwing while opening
      // the editor (the swirl showcases both start above +2).
      slider.min = String(Math.min(VARIATION_WEIGHT_MIN, variation.weight));
      slider.max = String(Math.max(VARIATION_WEIGHT_MAX, variation.weight));
      slider.step = "0.05";
      slider.value = String(variation.weight);
      slider.setAttribute("aria-label", `Variation ${variation.type}`);

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = variation.weight.toFixed(2);

      const remove = this.doc.createElement("button");
      remove.type = "button";
      remove.className = "variation-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${variation.type}`);

      const changeWeight = (weight: number): void => {
        variation.weight = weight;
        readout.textContent = weight.toFixed(2);
        this.host.input();
      };
      slider.addEventListener("input", () =>
        changeWeight(Number(slider.value)),
      );
      remove.addEventListener("click", () => {
        this.draft.splice(i, 1);
        this.render();
        this.host.changeList();
      });
      row.append(name, slider, readout, remove);
      const numeric = this.host.pair({
        slider,
        readout,
        min: Number(slider.min),
        max: Number(slider.max),
        step: 0.05,
        value: variation.weight,
        ariaLabel: `Variation ${variation.type}`,
        widenToDraft: true,
        widenLimit: VARIATION_WEIGHT_WIDEN.limit,

        onNumberInput: changeWeight,
      });
      this.weights.push({ slider, readout, numeric });
      this.list.appendChild(row);
      if (variation.type === "swirl" && this.final)
        this.appendSwirlRadiusControl();
      this.appendFields(variation);
    });
  }

  private appendFields(variation: Variation): void {
    let minimum: { field: VariationField; control: AxisControl } | undefined;
    const followFixedRadius = (fixed: number): void => {
      if (!minimum) return;
      const { field, control } = minimum;
      control.slider.max = String(fixed);
      control.numeric.setBounds({
        min: field.min,
        max: fixed,
        step: field.step,
      });
      if ((variation.minRadius ?? field.classic) > fixed) {
        writeVariationField(variation, field, fixed);
        control.slider.value = String(fixed);
        control.readout.textContent = fixed.toFixed(3);
        control.numeric.setValue(fixed, { force: true });
      }
    };
    for (const field of variationFields(variation)) {
      const { key, label, min, max, step } = field;
      const value = variation[key] ?? field.classic;
      const row = this.doc.createElement("div");
      row.className = "editor-row variation-row variation-fold-row";
      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = label;
      const slider = this.doc.createElement("input");
      slider.type = "range";
      slider.min = String(min);
      slider.max = String(max);
      slider.step = String(step);
      slider.value = String(value);
      const ariaLabel = `${variationLabel(variation.type)} ${label.toLowerCase()}`;
      slider.setAttribute("aria-label", ariaLabel);
      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = value.toFixed(3);
      const change = (next: number): void => {
        writeVariationField(variation, field, next);
        readout.textContent = next.toFixed(3);
        if (key === "fixedRadius") followFixedRadius(next);
        this.host.input();
      };
      slider.addEventListener("input", () => change(Number(slider.value)));
      row.append(name, slider, readout);
      const numeric = this.host.pair({
        slider,
        readout,
        min,
        max,
        step,
        value,
        ariaLabel,
        onNumberInput: change,
      });
      if (key === "minRadius")
        minimum = { field, control: { slider, readout, numeric } };
      this.list.appendChild(row);
    }
  }
  /** Scene / Look; authored pre-affine and variation weight, with no new
   * document field. Points/Flame/Solid consume it in 3D and 4D; Surface IFS
   * consumes a supported pure swirl final (escape/bulb refuse a final).
   * Editing follows transformTimingHint: Points follows Auto-update; flat
   * Flame/Solid restart on release, their non-flat/Balloon sessions apply on
   * next entry; Surface restarts on release or returns to Points if refused.
   * Placement and disclosure: docs/panel-ia.md. */
  private appendSwirlRadiusControl(): void {
    const row = this.doc.createElement("div");
    row.className =
      "editor-row variation-row variation-fold-row swirl-radius-row";
    const name = this.doc.createElement("label");
    name.className = "axis";
    name.textContent = "Radius";
    name.htmlFor = "finalSwirlRadiusSlider";
    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.id = name.htmlFor;
    slider.min = "0.01";
    slider.max = "2";
    slider.step = "0.001";
    slider.value = String(SWIRL_LENS_MAX_RADIUS);
    slider.setAttribute("aria-label", "Swirl radius");
    slider.setAttribute(
      "aria-describedby",
      "transformTimingHint finalSwirlRadiusNote",
    );
    const readout = this.doc.createElement("span");
    readout.className = "value";
    slider.addEventListener("input", () =>
      this.host.setRadius(Number(slider.value)),
    );
    row.append(name, slider, readout);
    const numeric = this.host.pair({
      slider,
      readout,
      min: 0.01,
      max: 2,
      step: 0.001,
      value: SWIRL_LENS_MAX_RADIUS,
      ariaLabel: "Swirl radius",
      onNumberInput: (radius) => this.host.setRadius(radius),
    });
    const note = this.doc.createElement("p");
    note.id = "finalSwirlRadiusNote";
    note.className = "flame-note-info";
    const fit = this.doc.createElement("button");
    fit.type = "button";
    fit.className = "btn btn-ghost";
    fit.id = "finalSwirlRadiusFit";
    fit.textContent = "Fit for Surface";
    fit.setAttribute(
      "aria-describedby",
      "transformTimingHint finalSwirlRadiusNote",
    );
    fit.addEventListener("click", () => {
      this.host.setRadius(SWIRL_LENS_MAX_RADIUS);
      this.host.commitRadius();
    });
    this.list.append(row, note, fit);
    this.host.explain(
      this.list,
      "How swirl radius works",
      "A larger radius makes a stronger bend. Radius is derived from the " +
        "fractal and the final transform's Scale and Position. This control " +
        "adjusts both together, including W in 4D, and compensates Swirl's " +
        "weight to retain the output size. Weight alone only resizes the output.",
    );
    this.swirlRadius = { slider, readout, numeric, note, fit };
    this.syncRadius(this.host.radius());
  }

  syncRadius(state: FinalSwirlRadiusControlAnalysis | null): void {
    const control = this.swirlRadius;
    if (!control) return;
    control.numeric.setDisabled(!state?.available);
    control.fit.disabled = true;
    if (!state?.available) {
      control.readout.textContent = "—";
      control.note.textContent =
        state?.reason ?? "Select a pure Swirl final to set its radius.";
      return;
    }
    control.slider.min = String(state.min);
    control.slider.max = String(state.max);
    control.numeric.setBounds({ min: state.min, max: state.max, step: 0.001 });
    control.numeric.setValue(state.radius);
    control.readout.textContent = state.radius.toFixed(3);
    const overLimit = state.radius > SWIRL_LENS_MAX_RADIUS;
    const canFit = state.fitAvailable;
    control.fit.disabled = !overLimit || !canFit;
    control.note.textContent =
      `Adjusts twist and compensates output size. Surface limit: ${SWIRL_LENS_MAX_RADIUS.toFixed(3)}.` +
      (overLimit
        ? canFit
          ? " Reduce Radius or choose Fit for Surface."
          : " Reduce the Swirl weight or adjust Scale and Position to fit."
        : "");
  }
}
