/**
 * The table-driven scalar controls (control-spec.ts): each element's exact
 * numeric companion, its listeners, its sync from state and its availability.
 */
import type { UiHandlers } from "./ui-handlers";
import type { AppState } from "./state-model";
import { SCALAR_CONTROLS } from "./control-spec";
import type { ScalarControlSpec } from "./control-spec-core";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";
import {
  bundledShapeOptionLabel,
  type BundledShapeDefinition,
} from "./bundled-shapes";

/** Insert registry-backed options immediately before an optional sentinel.
 * Static markup owns only classic/custom values, so an obsolete hard-coded
 * bundled option remains visible as a duplicate and fails the exact-option
 * contract tests instead of silently drifting from the registry. */
export function appendBundledShapeOptions(
  doc: Document,
  select: HTMLSelectElement,
  entries: readonly BundledShapeDefinition[],
  beforeValue?: string,
): void {
  const before = beforeValue
    ? Array.from(select.options).find((option) => option.value === beforeValue)
    : undefined;
  for (const entry of entries) {
    const option = doc.createElement("option");
    option.value = entry.kind;
    option.textContent = bundledShapeOptionLabel(entry);
    select.insertBefore(option, before ?? null);
  }
}

export interface ScalarControlsHandlers {
  onScalarControl: UiHandlers["onScalarControl"];
}

export class ScalarControls {
  /**
   * The table-driven scalar controls (see control-spec.ts's SCALAR_CONTROLS),
   * bound to their live elements once in the constructor — replacing the old
   * per-control element fields. The constructor loop throws on any missing
   * element (via {@link byId}), so ui.test.ts's index.html coverage test
   * still guards every table id.
   */
  private readonly entries = new Map<
    string,
    {
      spec: ScalarControlSpec;
      input: HTMLInputElement | HTMLSelectElement;
      label: HTMLElement | null;
      numeric: RangeNumberControl | null;
    }
  >();

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    handlers: () => ScalarControlsHandlers | null,
  ) {
    for (const spec of SCALAR_CONTROLS) {
      const input = byId<HTMLInputElement | HTMLSelectElement>(spec.id);
      const numeric =
        spec.kind === "range" && input instanceof HTMLInputElement
          ? enhanceRangeWithNumber(input, {
              min: spec.numeric.min,
              max: spec.numeric.max,
              step: spec.numeric.step,
              allowedValues: spec.numeric.allowedValues,
              enforceStep: spec.numeric.enforceStep,
              widenToDraft: spec.numeric.widenToDraft === true,
              precision: spec.numeric.precision,
              adapter: {
                rangeToNumber: spec.numeric.rangeToNumber ?? ((value) => value),
                numberToRange: spec.numeric.numberToRange ?? ((value) => value),
              },
              ariaLabel: `${spec.numeric.accessibleLabel} exact value`,
              onInput: (value, source) => {
                if (source === "number") {
                  handlers()?.onScalarControl(spec, value, "input", "number");
                }
              },
              onCommit: spec.commit
                ? (value) =>
                    handlers()?.onScalarControl(spec, value, "commit", "number")
                : undefined,
            })
          : null;
      this.entries.set(spec.id, {
        spec,
        input,
        label: spec.label ? byId(spec.label.id) : null,
        numeric,
      });
    }
  }

  bind(handlers: ScalarControlsHandlers): void {
    // Every table-driven scalar control (see control-spec.ts) shares one
    // listener shape: read the element's raw value/checked and hand it, with
    // its spec, to the app's single scalar pipeline. Sliders report "input"
    // (live while dragging); selects and checkboxes report "change".
    for (const { spec, input } of this.entries.values()) {
      const event = spec.kind === "range" ? "input" : "change";
      input.addEventListener(event, () =>
        handlers.onScalarControl(
          spec,
          spec.kind === "checkbox" && input instanceof HTMLInputElement
            ? input.checked
            : input.value,
        ),
      );
      // Commit-on-release: a range spec that declares `commit` ALSO gets
      // the trailing "change" event a range input fires once the drag ends
      // — reported as the "commit" phase, on top of (not instead of) the
      // "input" listener above, which already covered every tick during
      // the drag itself.
      if (spec.kind === "range" && spec.commit) {
        input.addEventListener("change", () =>
          handlers.onScalarControl(spec, input.value, "commit"),
        );
      }
    }
  }

  sync(state: AppState): void {
    // One table-driven sync for every scalar control (see control-spec.ts's
    // SCALAR_CONTROLS): the element's value/checked from the spec's `read`,
    // the readout text from its `label` — replacing the old per-control
    // lines. Kind discriminates the spec union; the instanceof narrows the
    // element to match (a checkbox spec is always bound to an <input>).
    for (const { spec, input, label, numeric } of this.entries.values()) {
      if (spec.kind === "checkbox") {
        if (input instanceof HTMLInputElement) input.checked = spec.read(state);
      } else if (spec.kind === "range") {
        const value = spec.numeric.read(state);
        // Most numeric domains are fixed. Imported condensation/trap bands may
        // legitimately exceed the sliders' convenience spans, so expand to
        // the document instead of clamping or throwing during synchronization
        // (the authored-shape editor follows the same rule). Twist is the one
        // genuinely state-dependent bound: a full turn aliases zero, making
        // order - 1 the last distinct value.
        const span = spec.numeric.bounds?.(state) ?? spec.numeric;
        let min = Math.min(span.min, value);
        let max =
          spec.id === "symmetryTwistSlider"
            ? Math.min(spec.numeric.max, state.symmetry.order - 1)
            : Math.max(span.max, value);
        if (spec.numeric.bounds && input instanceof HTMLInputElement) {
          // A state-dependent span also moves the retained range element,
          // BEFORE setValue maps the thumb (a browser sanitizes a range's
          // value into its min/max). While the slider is focused — mid-drag —
          // it only widens, so the track never rescales under the pointer.
          if (this.doc.activeElement === input) {
            min = Math.min(min, Number(input.min));
            max = Math.max(max, Number(input.max));
          }
          input.min = String(min);
          input.max = String(max);
        }
        numeric?.setBounds({ min, max, step: spec.numeric.step });
        numeric?.setAllowedValues(spec.numeric.allowedValues);
        numeric?.setValue(value);
        // setValue also maps the retained thumb. Write the spec's canonical
        // range-domain value last so off-detent/logarithmic controls keep the
        // same nearest-thumb policy as before this feature.
        input.value = spec.read(state);
      } else {
        input.value = spec.read(state);
      }
      if (spec.label && label) label.textContent = spec.label.text(state);
    }
  }

  /** The live input element behind a table-driven control, for the few spots
   * outside the generic sync that need the element itself (e.g. the legend's
   * palette display names). Throws on an unknown id — a table id typo is a
   * programming error, same contract as the panel lookup. */
  input(id: string): HTMLInputElement | HTMLSelectElement {
    const bound = this.entries.get(id);
    if (!bound) throw new Error(`No scalar control spec for #${id}`);
    return bound.input;
  }

  /** Set an app-owned availability gate on a table control and its exact
   * companion together. Keeping this explicit avoids sampling the range
   * touch guard's one-frame suppression as if it were durable UI state. */
  setDisabled(id: string, disabled: boolean): void {
    const bound = this.entries.get(id);
    if (!bound) throw new Error(`No scalar control spec for #${id}`);
    bound.input.disabled = disabled;
    bound.numeric?.setDisabled(disabled);
  }

  /** {@link input} narrowed to a `<select>` (for `.options` access). */
  select(id: string): HTMLSelectElement {
    const input = this.input(id);
    if (!(input instanceof HTMLSelectElement)) {
      throw new Error(`Scalar control #${id} is not a <select>`);
    }
    return input;
  }
}
