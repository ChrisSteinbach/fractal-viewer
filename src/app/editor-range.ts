/** Numeric rows shared by the transform editor and its nested groups. */
import type {
  RangeNumberAdapter,
  RangeNumberControl,
} from "./range-number-control";

export interface EditorRangeOptions {
  slider: HTMLInputElement;
  readout: HTMLElement;
  min: number;
  max: number;
  step: number;
  value: number;
  ariaLabel: string;
  adapter?: RangeNumberAdapter;
  /** Exact-entry precision; defaults to the step's decimals. */
  precision?: number;
  formatValue?: (value: number) => string;
  /** See `range-number-control.ts`: typed values beyond a convenience
   * span widen it instead of being refused. */
  widenToDraft?: boolean;
  widenLimit?: { min: number; max: number };
  onNumberInput(value: number): void;
  onNumberCommit?: (value: number) => void;
}
export interface AxisControl {
  slider: HTMLInputElement;
  readout: HTMLElement;
  numeric: RangeNumberControl;
}

/** Convenience spans may widen to an authored value. Coupled radius edits
 * can shrink Scale below the guide-box span or grow a variation above it. */
export function syncLinearEditorValue(
  control: AxisControl,
  value: number,
  bounds: { min: number; max: number; step: number },
): void {
  const min = Math.min(bounds.min, value);
  const max = Math.max(bounds.max, value);
  control.slider.min = String(min);
  control.slider.max = String(max);
  control.numeric.setBounds({ min, max, step: bounds.step });
  control.numeric.setValue(value);
}
