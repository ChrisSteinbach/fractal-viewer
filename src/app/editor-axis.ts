/** Shared affine editor inputs and angular precision. */
import type { EditHintId } from "./edit-hints";

import type { AxisControl, EditorRangeOptions } from "./editor-range";

/** A row whose exact box may take values past its slider span, stretching
 * it (`range-number-control.ts`'s `widenToDraft`), no further than `limit`. */
export interface Widen {
  limit?: { min: number; max: number };
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Fold an angle into [−180°, 180°) so drag-accumulated values still read sanely. */
function wrapDegrees(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

export function displayDegrees(rad: number): number {
  return Math.round(wrapDegrees(radToDeg(rad)));
}

/**
 * Fractional digits the transform editor's exact-value boxes accept. Linear
 * channels and weight match `persist-wire.ts`'s `round4`, so a typed value
 * survives a link exactly. Degrees keep 2, which is COARSER than the
 * document's 4-decimal radians (0.01° against 0.0057°): some stored angles
 * have no typed equivalent, off by at most 0.005°: an accepted limit. flam3
 * coefficients carry about six significant digits, so an imported genome
 * lands on these grids with no visible drift (electricsheep.247.26977:
 * rotation 79.01°, scale 0.3705).
 */
export const EXACT_LINEAR_PRECISION = 4;
export const EXACT_DEGREE_PRECISION = 2;

/** The exact-value box's angle: {@link displayDegrees} at
 * {@link EXACT_DEGREE_PRECISION} instead of whole degrees. */
export function exactDegrees(rad: number): number {
  const degrees = Number(
    wrapDegrees(radToDeg(rad)).toFixed(EXACT_DEGREE_PRECISION),
  );
  return degrees === 0 ? 0 : degrees;
}

/** Show an exact value at its precision without padding: trailing zeros go,
 * down to `minDecimals` (2 for linear rows, so 0.5 still reads "0.50"). */
export function exactFormatter(
  precision: number,
  minDecimals: number,
): (value: number) => string {
  return (value) => {
    const text = value.toFixed(precision);
    if (!text.includes(".")) return text;
    const [whole, fraction] = text.split(".");
    let kept = fraction;
    while (kept.length > minDecimals && kept.endsWith("0")) {
      kept = kept.slice(0, -1);
    }
    return kept.length > 0 ? `${whole}.${kept}` : whole;
  };
}
/** One toggle in a `buildMirrorRow` "Mirror" row. */
interface MirrorToggleSpec {
  /** Button text, e.g. "X" or "W". */
  label: string;
  /** Accessible name, e.g. "Mirror Scale X" / "Mirror Scale W". */
  ariaLabel: string;
  /** Initial pressed state: whether the component is currently negative. */
  pressed: boolean;
  onToggle: () => void;
}

interface AxisHost {
  explain(container: HTMLElement, summary: string, body: string): void;
  hint(id: EditHintId, final?: boolean): HTMLElement;
  group(title: string): HTMLElement;
  pair(options: EditorRangeOptions): AxisControl["numeric"];
  input(): void;
  publishAndCommit(): void;
}

/** Shared row primitives for XYZ, W and the two post groups. */
export class AxisRows {
  readonly doc: Document;
  constructor(
    readonly root: HTMLElement,
    readonly host: AxisHost,
  ) {
    this.doc = root.ownerDocument;
  }
  /** Build a Scale group's "Mirror" row of aria-pressed toggle buttons —
   * pressed means the corresponding scale component is negative (a
   * reflection). Shared by the 3D Scale group's X/Y/Z toggles and the 4D
   * group's single Scale W toggle. The scale sliders carry pure magnitude,
   * so these toggles are the editor's only way to create or clear a
   * mirror. */
  mirror(group: HTMLElement, toggles: MirrorToggleSpec[]): HTMLButtonElement[] {
    const row = this.doc.createElement("div");
    row.className = "editor-row mirror-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = "Mirror";

    const buttons = toggles.map((spec) => {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "mirror-btn";
      button.textContent = spec.label;
      button.setAttribute("aria-label", spec.ariaLabel);
      button.title = "Reflect this axis (negative scale)";
      button.setAttribute("aria-pressed", String(spec.pressed));
      button.addEventListener("click", spec.onToggle);
      return button;
    });

    row.append(name, ...buttons);
    group.appendChild(row);
    return buttons;
  }

  /** Label, slider and exact input share one model conversion. */
  axis(
    container: HTMLElement,
    axisLabel: string,
    ariaLabel: string,
    min: number,
    max: number,
    step: number,
    initialModel: number,
    toSlider: (model: number) => number,
    fromSlider: (slider: number) => number,
    format: (model: number) => string,
    onModelChange: (model: number) => void,
    precision: number = EXACT_LINEAR_PRECISION,
    widen?: Widen,
  ): AxisControl {
    const row = this.doc.createElement("div");
    row.className = "editor-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = axisLabel;

    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.min = String(Math.min(min, toSlider(initialModel)));
    slider.max = String(Math.max(max, toSlider(initialModel)));
    slider.step = String(step);
    slider.value = String(toSlider(initialModel));
    slider.setAttribute("aria-label", ariaLabel);

    const readout = this.doc.createElement("span");
    readout.className = "value";
    readout.textContent = format(initialModel);

    slider.addEventListener("input", () => {
      const model = fromSlider(Number(slider.value));
      readout.textContent = format(model);
      onModelChange(model);
    });

    row.append(name, slider, readout);
    const numeric = this.host.pair({
      slider,
      readout,
      min: Number(slider.min),
      max: Number(slider.max),
      step,
      precision,
      formatValue: exactFormatter(
        precision,
        precision === EXACT_DEGREE_PRECISION ? 0 : 2,
      ),
      value: toSlider(initialModel),
      ariaLabel,
      widenToDraft: widen !== undefined,
      widenLimit: widen?.limit,
      onNumberInput: (value) => {
        const model = fromSlider(value);
        readout.textContent = format(model);
        onModelChange(model);
      },
    });
    container.appendChild(row);
    return { slider, readout, numeric };
  }

  /** Append a titled sub-group (a plain div, NOT collapsible on its own) to
   * `details` — the 4D group's internal structure mirrors the outer editor's
   * own group-title-then-rows pattern, just nested one level inside the
   * `<details>` so Position W/Scale W/Rotation W/Shear W stay visually
   * distinct from one another. */
  subgroup(details: HTMLElement, title: string): HTMLElement {
    const group = this.doc.createElement("div");
    group.className = "editor-group";
    const heading = this.doc.createElement("div");
    heading.className = "editor-group-title";
    heading.textContent = title;
    group.appendChild(heading);
    details.appendChild(group);
    return group;
  }
}
