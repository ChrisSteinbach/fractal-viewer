/** Exact crossover checks for the look blocks and their vocabulary: palettes,
 * axis colors, the background, tints and the kaleidoscope symmetry. */
import { SYMMETRY_PLANES, type SymmetryParams } from "../fractal/types";
import {
  CUSTOM_PALETTE_ID,
  FLAME_PALETTE_IDS,
  MAX_CUSTOM_PALETTE_STOPS,
  MAX_RAMP_ENTRIES,
  MIN_CUSTOM_PALETTE_STOPS,
  hexToRgb,
  type CustomPalette,
  type PaletteSelection,
  type RampPalette,
} from "../fractal/palette";
import type { PositionAxisColors } from "../fractal/color";
import { BACKGROUND_SHAPES } from "../fractal/background-shape";
import {
  BACKGROUND_MODES,
  type BackgroundGradient,
  type BackgroundParams,
} from "./background";
import { PARAM } from "./state-params";
import {
  array,
  enumeration,
  finite,
  object,
  param,
  required,
  tuple,
  type Fields,
} from "./evolution-exact-wire";

const SYMMETRY_FIELDS = {
  order: true,
  plane: true,
  twist: true,
  blend: true,
} satisfies Fields<SymmetryParams>;

const CUSTOM_PALETTE_FIELDS = { stops: true } satisfies Fields<CustomPalette>;
const RAMP_PALETTE_FIELDS = {
  kind: true,
  entries: true,
  blend: true,
} satisfies Fields<RampPalette>;
const AXIS_COLOR_FIELDS = {
  x: true,
  y: true,
  z: true,
} satisfies Fields<PositionAxisColors>;
const BACKGROUND_GRADIENT_FIELDS = {
  top: true,
  bottom: true,
} satisfies Fields<BackgroundGradient>;
const BACKGROUND_FIELDS = {
  mode: true,
  custom: true,
  shape: true,
  flamePaletteId: true,
} satisfies Fields<BackgroundParams>;

export function palette(
  value: unknown,
  path: string,
  hasCustom: boolean,
): asserts value is PaletteSelection {
  const selected = enumeration(
    value,
    [...FLAME_PALETTE_IDS, CUSTOM_PALETTE_ID],
    path,
  );
  if (selected === CUSTOM_PALETTE_ID && !hasCustom) {
    throw new TypeError(`${path} requires its Custom palette payload`);
  }
}

function rgb(value: unknown, path: string): void {
  tuple(value, 3, path, [0, 1]);
}

export function symmetry(value: unknown, path: string): void {
  const entry = object(value, path, SYMMETRY_FIELDS);
  const order = param(
    required(entry, "order", path),
    PARAM.symmetryOrder,
    `${path}.order`,
  );
  enumeration(required(entry, "plane", path), SYMMETRY_PLANES, `${path}.plane`);
  if (Object.hasOwn(entry, "blend"))
    throw new TypeError(`${path}.blend is morph-only`);
  if (entry.twist !== undefined) {
    const twist = finite(entry.twist, `${path}.twist`);
    if (!Number.isInteger(twist) || twist < 0 || twist >= order) {
      throw new RangeError(`${path}.twist must be an integer below order`);
    }
  }
}

/**
 * A custom-palette payload — an authored 2–8-stop {@link CustomPalette} or
 * a full-resolution imported {@link RampPalette}, discriminated on the
 * payload's own `kind` field (the one the codec and app state both use).
 * The two are validated as the different objects they are — a ramp is never
 * coerced into (or truncated toward) the 8-stop editor vocabulary, and a
 * stops payload never grows into a ramp — with the ramp's own
 * [2, {@link MAX_RAMP_ENTRIES}] domain mirroring the parser cap
 * (`flame-file-import.ts`) and the portable codec's validator (`persist.ts`).
 */
export function customPalette(value: unknown, path: string): void {
  if (isRampPaletteShape(value)) {
    rampPalette(value, path);
    return;
  }
  const entry = object(value, path, CUSTOM_PALETTE_FIELDS);
  const stops = array(required(entry, "stops", path), `${path}.stops`);
  if (
    stops.length < MIN_CUSTOM_PALETTE_STOPS ||
    stops.length > MAX_CUSTOM_PALETTE_STOPS
  ) {
    throw new RangeError(`${path}.stops exceeds the palette cap`);
  }
  stops.forEach((stop, index) => rgb(stop, `${path}.stops[${index}]`));
}

/** Shape predicate for the ramp half of the custom-palette union: the
 * discriminator is the payload's own `kind` field, exactly as the codec and
 * `buildPaletteLUT` read it. */
function isRampPaletteShape(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).kind === "ramp"
  );
}

/** The {@link RampPalette} half of {@link customPalette}. */
function rampPalette(value: unknown, path: string): void {
  const entry = object(value, path, RAMP_PALETTE_FIELDS);
  enumeration(required(entry, "kind", path), ["ramp"], `${path}.kind`);
  const entries = array(required(entry, "entries", path), `${path}.entries`);
  if (
    entries.length < MIN_CUSTOM_PALETTE_STOPS ||
    entries.length > MAX_RAMP_ENTRIES
  ) {
    throw new RangeError(`${path}.entries exceeds the palette cap`);
  }
  entries.forEach((stop, index) => rgb(stop, `${path}.entries[${index}]`));
  if (entry.blend !== undefined)
    enumeration(entry.blend, ["linear"], `${path}.blend`);
}

export function axisColors(value: unknown, path: string): void {
  const entry = object(value, path, AXIS_COLOR_FIELDS);
  for (const key of Object.keys(AXIS_COLOR_FIELDS)) {
    rgb(required(entry, key, path), `${path}.${key}`);
  }
}

export function background(
  value: unknown,
  path: string,
  hasCustomPalette: boolean,
): void {
  const entry = object(value, path, BACKGROUND_FIELDS);
  const mode = enumeration(
    required(entry, "mode", path),
    BACKGROUND_MODES,
    `${path}.mode`,
  );
  if (entry.custom !== undefined) {
    const gradient = object(
      entry.custom,
      `${path}.custom`,
      BACKGROUND_GRADIENT_FIELDS,
    );
    rgb(required(gradient, "top", `${path}.custom`), `${path}.custom.top`);
    rgb(
      required(gradient, "bottom", `${path}.custom`),
      `${path}.custom.bottom`,
    );
  }
  if (mode === "custom" && entry.custom === undefined) {
    throw new TypeError(`${path}.mode custom requires its gradient`);
  }
  if (entry.shape !== undefined)
    enumeration(entry.shape, BACKGROUND_SHAPES, `${path}.shape`);
  if (entry.flamePaletteId !== undefined) {
    palette(entry.flamePaletteId, `${path}.flamePaletteId`, hasCustomPalette);
  }
}

export function hex(value: unknown, path: string): void {
  if (typeof value !== "string" || hexToRgb(value) === null) {
    throw new TypeError(`${path} must be a #rrggbb color`);
  }
}
