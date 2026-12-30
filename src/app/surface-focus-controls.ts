/** Where Depth of Field is sharp: the click that picks a place, the way back to
 * the centre of the shape, and the distance to it. Renderer authoring with
 * document lifetime. Every Surface session kind and Glass read it, in 3D and 4D,
 * and no other renderer does; an edit draws the picture again. The distance is
 * along the camera's view, so it changes with the camera while the place stays
 * where it is. See docs/panel-ia.md. */
import {
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";
import type { AppState } from "./state-model";
import type { FocusInView } from "../view/surface-focus";

/** Whether the next click on the picture picks the place, and whether the last
 * one found only the backdrop. */
export type FocusPicking = "off" | "waiting" | "missed";

export interface SurfaceFocusEdits {
  onDistance: (distance: number) => void;
  /** The slider is let go, or a number is entered. */
  onDistanceSettled: () => void;
  onCentre: () => void;
  /** Start waiting for a click on the picture, or stop. */
  onPick: (on: boolean) => void;
}

/** The slider's ends, in radii of the shape. A place picked beyond them is an
 * end of its own. */
const NEAREST = 0.02;
const FARTHEST = 10;

export const FOCUS_HINTS = {
  centre:
    "The centre of the shape is sharp. Pick another place or set a distance.",
  picked: "The picked place stays sharp while the camera moves.",
  picked4D: "The picked place stays sharp. In 4D the shape turns through it.",
  behind: "The sharp place is behind the camera. Pick another one.",
  waiting: "Click or tap what should be sharp. Esc stops.",
  missed: "Only backdrop there. Click or tap the shape or its floor.",
};
export const FOCUS_TIMING = {
  ordinary: "The blur switches at once. A new focus draws the picture again.",
  real: "Real light sees through a lens, so every change draws the picture again.",
  glass:
    "Glass is seen through a lens, so every change draws the picture again.",
};

export class SurfaceFocusControls {
  private readonly controls: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly pick: HTMLButtonElement;
  private readonly centre: HTMLButtonElement;
  private readonly distance: RangeNumberControl;
  private readonly blurRow: HTMLElement;
  private readonly timing: HTMLElement;
  private bounds = { min: NEAREST, max: FARTHEST };
  private dragged = false;
  private seen: FocusInView | null = null;
  private picking: FocusPicking = "off";
  private picked = false;
  private nonFlat = false;

  constructor(
    private readonly section: HTMLDetailsElement,
    edits: SurfaceFocusEdits,
  ) {
    const get = <T extends HTMLElement>(id: string): T =>
      section.querySelector<T>(`#${id}`)!;
    this.controls = get("surfaceFocusControls");
    this.hint = get("surfaceFocusHint");
    this.pick = get("surfaceFocusPickBtn");
    this.centre = get("surfaceFocusCentreBtn");
    this.blurRow = get("surfaceLensBlurRow");
    this.timing = get("surfaceDepthTiming");
    this.pick.addEventListener("click", () => {
      edits.onPick(this.picking === "off");
    });
    this.centre.addEventListener("click", () => {
      edits.onCentre();
    });
    const slider = get<HTMLInputElement>("surfaceFocusDistanceSlider");
    this.distance = enhanceRangeWithNumber(slider, {
      ...this.bounds,
      step: 0.01,
      precision: 12,
      widenToDraft: true,
      widenLimit: { min: 1e-9, max: 1e9 },
      ariaLabel: "Focus distance exact value",
      formatValue: (value) => String(Number(value.toPrecision(4))),
      adapter: {
        rangeToNumber: (raw) =>
          this.bounds.min * (this.bounds.max / this.bounds.min) ** raw,
        numberToRange: (value) =>
          Math.log(value / this.bounds.min) /
          Math.log(this.bounds.max / this.bounds.min),
      },
      onInput: (value, source) => {
        this.dragged = source === "range";
        edits.onDistance(value);
      },
      onCommit: edits.onDistanceSettled,
    });
    slider.addEventListener("change", () => {
      this.dragged = false;
      edits.onDistanceSettled();
    });
  }

  /** Show the scene's own settings. `real` is whether real light draws it in
   * Surface. */
  sync(
    { surface: { depthOfField, focus, realLight } }: AppState,
    context: PanelContext,
    real: boolean,
  ): void {
    const applies = resolvePanelApplicability("depthOfField", context);
    this.section.classList.toggle("hidden", applies.kind !== "enabled");
    // Exact glass is blurred like Surface's ordinary light: once it is drawn.
    const { glass } = context;
    const rounded = glass !== null && glass.subject !== "exact";
    this.controls.classList.toggle("hidden", !depthOfField);
    // The strength is Real light's. Rounded glass has that same lens, and takes
    // the strength that a scene set for it.
    const strength = rounded ? realLight !== undefined : real && !glass;
    this.blurRow.classList.toggle("hidden", !strength);
    this.timing.textContent =
      FOCUS_TIMING[rounded ? "glass" : strength ? "real" : "ordinary"];
    this.centre.disabled = focus === undefined;
    this.picked = focus !== undefined;
    this.nonFlat = context.dimension === "nonFlat";
    this.tell();
  }

  setPicking(picking: FocusPicking): void {
    this.picking = picking;
    this.pick.setAttribute("aria-pressed", String(picking !== "off"));
    this.tell();
  }

  /** Follow the camera: how far off the sharp place is now. */
  follow(seen: FocusInView | null): void {
    if (seen === null || !this.section.open) return;
    if (
      seen.distance === this.seen?.distance &&
      seen.radius === this.seen.radius
    )
      return;
    this.seen = seen;
    const { radius } = seen;
    const distance = seen.distance > 0 ? seen.distance : NEAREST * radius;
    // The ends stay while the slider is dragged, or it would slip away.
    if (!this.dragged) {
      this.bounds = {
        min: Math.min(NEAREST * radius, distance),
        max: Math.max(FARTHEST * radius, distance),
      };
      // An entered number may have moved them.
      this.distance.range.min = "0";
      this.distance.range.max = "1";
    }
    // A tenth or so of what it is now.
    const step = 10 ** (Math.floor(Math.log10(distance)) - 1);
    this.distance.setBounds({ ...this.bounds, step });
    this.distance.setValue(distance);
    this.tell();
  }

  private tell(): void {
    const text =
      this.picking !== "off"
        ? FOCUS_HINTS[this.picking]
        : this.seen !== null && this.seen.distance <= 0
          ? FOCUS_HINTS.behind
          : !this.picked
            ? FOCUS_HINTS.centre
            : this.nonFlat
              ? FOCUS_HINTS.picked4D
              : FOCUS_HINTS.picked;
    // It is read out when it changes, so not on every frame.
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }
}
