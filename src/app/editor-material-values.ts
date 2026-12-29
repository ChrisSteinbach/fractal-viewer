/** Material presets, classic detection, slider grids and list descriptions. */

import {
  CLASSIC_SURFACE_FINISH,
  isClassicSurfaceFinish,
  resolveSurfaceFinish,
} from "../fractal/surface-finish";
import type { ResolvedSurfaceFinish } from "../fractal/surface-finish";
import {
  PATTERN_DEFAULT_SCALE,
  resolveSurfacePattern,
  SURFACE_PATTERN_DEFAULT_AXIS,
  SURFACE_PATTERN_DEFAULT_STRENGTH,
} from "../fractal/surface-pattern";
import type { ResolvedSurfacePattern } from "../fractal/surface-pattern";
import type {
  SurfacePattern,
  SurfacePatternAxis,
  SurfacePatternKind,
} from "../fractal/types";
import type { SurfaceFinish, Transform } from "../fractal/types";

/** The surface finish's six authored fields, in row order. */
export type FinishKey = keyof ResolvedSurfaceFinish;

export const FINISH_FIELDS: readonly FinishKey[] = [
  "specular",
  "shininess",
  "metalness",
  "reflect",
  "transmit",
  "reflectionTint",
];

export const FINISH_LABELS: Record<FinishKey, string> = {
  specular: "Specular",
  shininess: "Shininess",
  metalness: "Metalness",
  reflect: "Reflect",
  transmit: "Transmit",
  reflectionTint: "Metal tint",
};

export const FINISH_TITLES: Record<FinishKey, string> = {
  specular:
    "Highlight brightness — the Blinn-Phong specular strength. Classic 0.4; past it is an overdriven highlight.",
  shininess:
    "Highlight tightness — the Blinn-Phong exponent. Higher is a smaller, sharper highlight. Classic 32.",
  metalness:
    "How much this map's surface reads as metal: its highlight takes on the surface color. Classic 0.",
  reflect:
    "How much of the surroundings the surface mirrors — the environment reflection. Classic 0.",
  transmit:
    "How much light passes through as a thin shell — the transmission. Classic 0.",
  reflectionTint:
    "How much a metal inherits the transform color. Chrome uses 0 for neutral reflections; colored Metal uses 1.",
};

/**
 * Finish slider bounds. Four of the six are the fields' own `[0, 1]`
 * authored span (`surface-finish.ts`'s resolver clamps there too, so the
 * slider never shows a number the tracer is not using). `specular` reaches
 * 2 — five times the classic highlight, already a glare — and `shininess`
 * runs `1..256` in whole steps, a spread wide enough for the broad matte
 * lobe at one end and a pinpoint at the other. STEPS MATTER HERE: every
 * classic value and every bundle value below is exactly representable on
 * its slider's step, which is what lets a drag back to classic REMOVE the
 * field (see `writeFinishField`) rather than leave it authored
 * one quantum off.
 */
export const FINISH_RANGES: Record<
  FinishKey,
  { min: number; max: number; step: number }
> = {
  specular: { min: 0, max: 2, step: 0.01 },
  shininess: { min: 1, max: 256, step: 1 },
  metalness: { min: 0, max: 1, step: 0.01 },
  reflect: { min: 0, max: 1, step: 0.01 },
  transmit: { min: 0, max: 1, step: 0.01 },
  reflectionTint: { min: 0, max: 1, step: 0.01 },
};

/** Readout text for one finish field: whole numbers for the exponent, two
 * decimals for the four unit-ish scalars. */
export function formatFinishValue(key: FinishKey, value: number): string {
  return key === "shininess" ? value.toFixed(0) : value.toFixed(2);
}

/**
 * Does `value` sit on this field's CLASSIC value, to within half a slider
 * step? Half a step is the widest tolerance that cannot confuse two
 * adjacent slider positions — and the comparison has to tolerate SOMETHING,
 * because a slider's `value` string round-trips through `Number()` and a
 * bundle's value through the persist layer's rounding, and an exact `===`
 * against `0.4` would leave a field authored at the classic value one ULP
 * off, which is not "absent" on the wire.
 */
export function finishFieldIsClassic(key: FinishKey, value: number): boolean {
  return (
    Math.abs(value - CLASSIC_SURFACE_FINISH[key]) < FINISH_RANGES[key].step / 2
  );
}

/**
 * A named finish bundle — UI VOCABULARY ONLY. Picking one SETS the six
 * sliders; the document stores the six numbers and never the name, so a
 * bundle can be retuned later without repainting any saved scene (a scene
 * authored under the old tuning keeps the old numbers and simply reads as
 * Custom afterwards). "Classic" is the bundle whose values are the absent
 * state's — applying it through the per-field write rule removes every
 * field, which is how the select returns a document to byte-identity with
 * one that never authored a finish, without a special case.
 */
interface FinishBundle {
  id: string;
  label: string;
  finish: ResolvedSurfaceFinish;
}

export const FINISH_BUNDLES: readonly FinishBundle[] = [
  { id: "classic", label: "Classic", finish: CLASSIC_SURFACE_FINISH },
  {
    id: "matte",
    label: "Matte",
    finish: {
      specular: 0,
      shininess: 32,
      metalness: 0,
      reflect: 0,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "satin",
    label: "Satin",
    finish: {
      specular: 0.25,
      shininess: 8,
      metalness: 0,
      reflect: 0.08,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "plastic",
    label: "Plastic",
    finish: {
      specular: 0.6,
      shininess: 48,
      metalness: 0,
      reflect: 0.12,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "metal",
    label: "Metal",
    finish: {
      specular: 0.8,
      shininess: 24,
      metalness: 1,
      reflect: 0.45,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "chrome",
    label: "Chrome",
    finish: {
      specular: 1,
      shininess: 96,
      metalness: 1,
      reflect: 0.9,
      transmit: 0,
      reflectionTint: 0,
    },
  },
  {
    id: "translucent",
    label: "Translucent",
    finish: {
      specular: 1,
      shininess: 128,
      metalness: 0,
      reflect: 0.5,
      transmit: 0.35,
      reflectionTint: 1,
    },
  },
];

/** The select's value while the six sliders match no bundle. */
export const FINISH_CUSTOM_ID = "custom";

/**
 * Which bundle, if any, these six RESOLVED values are — every field within
 * half its slider step of the bundle's (the same tolerance as
 * {@link finishFieldIsClassic}, for the same round-trip reason). Resolved
 * rather than raw on purpose: a document carrying `{specular: 0}` alone
 * resolves to Matte's six numbers exactly, and must read "Matte", not
 * "Custom", because storing classic-valued fields as ABSENCE is how the
 * write rule keeps documents minimal.
 */
/** Match the resolved finish so sparse authoring reads as its named bundle. */
export function finishBundleOf(
  finish: SurfaceFinish | undefined,
): FinishBundle | null {
  const resolved = resolveSurfaceFinish(finish);
  return (
    FINISH_BUNDLES.find((bundle) =>
      FINISH_FIELDS.every(
        (key) =>
          Math.abs(resolved[key] - bundle.finish[key]) <
          FINISH_RANGES[key].step / 2,
      ),
    ) ?? null
  );
}

/**
 * The list row's finish line — present only for a finish that RESOLVES away
 * from classic (the same predicate the tracers' compile gate reads), named
 * by bundle where the six numbers are one, "custom" otherwise. A finish
 * authored at the classic values by hand is real data but renders nothing
 * different, so the row says nothing — it is the frame, not the key, the
 * line describes.
 */
export function finishSummary(t: Transform): string[] {
  const lines: string[] = [];
  if (isClassicSurfaceFinish(t.finish)) return lines;
  const bundle = finishBundleOf(t.finish);
  lines.push(`Finish: ${bundle?.label ?? "custom"}`);
  return lines;
}

// ------------------------------------------------------------- the pattern

/** The family select's value while the transform authors no pattern. */
export const PATTERN_FAMILY_NONE = "none";

export const PATTERN_KIND_LABELS: Record<SurfacePatternKind, string> = {
  wood: "Wood",
  marble: "Marble",
  strata: "Strata",
};

export const PATTERN_AXIS_LABELS: Record<SurfacePatternAxis, string> = {
  x: "X",
  y: "Y",
  z: "Z",
};

/** Strength slider bounds — the resolver's own `[0, 1]` authored span
 * (surface-pattern.ts clamps there too, so the slider never shows a number
 * the tracer is not using). The 0.01 step sits on the wire's 0.0001
 * strength grid (surface-material-wire.ts's
 * SURFACE_PATTERN_WIRE_STRENGTH_STEPS) and makes the default 1 exactly
 * representable — the same "STEPS MATTER" rule FINISH_RANGES documents. */
export const PATTERN_STRENGTH_MIN = 0;
export const PATTERN_STRENGTH_MAX = 1;
export const PATTERN_STRENGTH_STEP = 0.01;
/** Half a strength slider step — the finish's {@link finishFieldIsClassic}
 * tolerance, for the same round-trip reason. */
export const PATTERN_STRENGTH_TOLERANCE = PATTERN_STRENGTH_STEP / 2;

/**
 * The scale slider's position grid, in scale units. A logarithmic slider
 * CANNOT be uniform and still land on the accepted prototype defaults — 3,
 * 1.35 and 2.6 (surface-pattern.ts's {@link PATTERN_DEFAULT_SCALE}, the exact
 * values the verifiers author) are not commensurable on any uniform log
 * grid — so the grid is the uniform log2 sequence `0.5 · 2^(k/16)` over the
 * resolver's whole `[0.5, 32]` span (surface-pattern.ts's
 * SURFACE_PATTERN_SCALE_MIN/MAX) with each default REPLACING the grid point
 * nearest it (all three sit within 0.4% of one, so the replacement is
 * imperceptible and the grid stays monotonically sorted). Every position is
 * therefore exactly representable, and a value's returned-to default is an
 * EXACT grid point — the fold radii' own "back to the classic value removes
 * the field" discipline, at log resolution.
 */
export const PATTERN_SCALE_GRID: readonly number[] = (() => {
  const grid = Array.from({ length: 97 }, (_, k) => 0.5 * 2 ** (k / 16));
  const oct = (scale: number): number => Math.log2(scale / 0.5);
  for (const defaultScale of Object.values(PATTERN_DEFAULT_SCALE)) {
    let nearest = 0;
    for (let i = 1; i < grid.length; i++) {
      if (
        Math.abs(oct(grid[i]) - oct(defaultScale)) <
        Math.abs(oct(grid[nearest]) - oct(defaultScale))
      ) {
        nearest = i;
      }
    }
    grid[nearest] = defaultScale;
  }
  return grid;
})();

/** The scale slider's position for a scale value — the nearest grid
 * position, in octaves (log2), since the grid is log-spaced. Hostile
 * out-of-domain input clamps into the grid's own span first. */
export function patternScaleToSlider(scale: number): number {
  if (!Number.isFinite(scale)) return 0;
  const clamped = Math.max(
    PATTERN_SCALE_GRID[0],
    Math.min(PATTERN_SCALE_GRID[PATTERN_SCALE_GRID.length - 1], scale),
  );
  const oct = (s: number): number => Math.log2(s / 0.5);
  const target = oct(clamped);
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < PATTERN_SCALE_GRID.length; i++) {
    const distance = Math.abs(oct(PATTERN_SCALE_GRID[i]) - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** The scale value at a slider position — the grid itself. */
export function patternScaleFromSlider(position: number): number {
  const index = Math.max(
    0,
    Math.min(PATTERN_SCALE_GRID.length - 1, Math.round(position)),
  );
  return PATTERN_SCALE_GRID[index];
}

/** Half a slider step, in octaves, around a family's default scale — the
 * scale analogue of {@link finishFieldIsClassic}'s half-step tolerance
 * (the grid's octave spacing varies because the defaults displaced their
 * nearest grid points, so the tolerance is read off the grid rather than
 * assumed constant). */
function patternScaleToleranceOctaves(kind: SurfacePatternKind): number {
  const oct = (s: number): number => Math.log2(s / 0.5);
  const index = PATTERN_SCALE_GRID.indexOf(PATTERN_DEFAULT_SCALE[kind]);
  if (index < 0) return 0;
  const left =
    index > 0
      ? oct(PATTERN_SCALE_GRID[index]) - oct(PATTERN_SCALE_GRID[index - 1])
      : Infinity;
  const right =
    index < PATTERN_SCALE_GRID.length - 1
      ? oct(PATTERN_SCALE_GRID[index + 1]) - oct(PATTERN_SCALE_GRID[index])
      : Infinity;
  return Math.min(left, right) / 2;
}

/** Is `scale` this family's default, within half a slider step? */
export function patternScaleIsDefault(
  scale: number,
  kind: SurfacePatternKind,
): boolean {
  if (!Number.isFinite(scale)) return false;
  return (
    Math.abs(Math.log2(scale / PATTERN_DEFAULT_SCALE[kind])) <=
    patternScaleToleranceOctaves(kind)
  );
}

/** The material menu's value while the current finish+pattern is the
 * all-clear state (classic finish, no pattern) — and what picking it
 * restores. */
export const MATERIAL_NONE_ID = "none";

/** The material menu's value while the current finish+pattern matches no
 * starting point — a disabled option, so it can be shown but never picked. */
export const MATERIAL_CUSTOM_ID = "custom";

/**
 * A material starting point — UI VOCABULARY ONLY, the pattern sibling of a
 * finish bundle. Picking one SETS the finish fields and the pattern
 * (family + axis + scale + strength); the document stores the numbers and
 * never the name, so a starting point can be retuned later without
 * repainting any saved scene (a scene authored under the old tuning keeps
 * the old numbers and simply reads as Custom afterwards). DISTINCT FROM THE
 * PATTERN FAMILY: "Strata the material" pairs the strata family with a
 * matte finish, and a preset is the only place the two are tied — once
 * picked, any family can pair with any finish, and a pair that is nobody's
 * preset reads Custom in this menu while the family menu still names it.
 */
interface MaterialPreset {
  id: string;
  label: string;
  /** The lighting finish this material starts from — each is one of the
   * Finish group's own named bundles (the lookup keeps the two tables from
   * drifting), so picking a material also reads that bundle in the bundle
   * menu. */
  finish: ResolvedSurfaceFinish;
  /** The pattern this material starts from — each family at its own
   * defaults (axis y, the family's default scale, strength 1), so the
   * stored surfacePattern is exactly `{kind, axis}`. */
  pattern: ResolvedSurfacePattern;
}

/** Look a finish bundle up by id, for the material presets below. */
function finishBundleValue(id: string): ResolvedSurfaceFinish {
  const bundle = FINISH_BUNDLES.find((entry) => entry.id === id);
  if (!bundle) throw new Error(`Unknown finish bundle ${id}`);
  return bundle.finish;
}

/** The three material starting points, in menu order. */
export const MATERIAL_PRESETS: readonly MaterialPreset[] = [
  {
    id: "wood",
    label: "Wood",
    finish: finishBundleValue("satin"),
    pattern: {
      kind: "wood",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.wood,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
  {
    id: "marble",
    label: "Marble",
    finish: finishBundleValue("plastic"),
    pattern: {
      kind: "marble",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.marble,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
  {
    id: "strata",
    label: "Strata",
    finish: finishBundleValue("matte"),
    pattern: {
      kind: "strata",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.strata,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
];

/** The all-clear pseudo-preset: classic finish and no pattern. A material
 * preset match returns it rather than `null`, so a caller cannot confuse
 * "nothing is authored" (the menu reads its pickable "None") with
 * "something is authored but it is nobody's preset" (the disabled
 * "Custom"). */
const MATERIAL_NONE: MaterialPreset = {
  id: MATERIAL_NONE_ID,
  label: "None",
  finish: CLASSIC_SURFACE_FINISH,
  pattern: {
    kind: "none",
    axis: SURFACE_PATTERN_DEFAULT_AXIS,
    scale: 1,
    strength: 0,
  },
};

/**
 * Which material starting point, if any, these RESOLVED finish+pattern
 * values are — the finish's {@link finishBundleOf} tolerance on both sides:
 * every finish field within half its slider step of the preset's, the
 * family and axis exact, and the scale/strength within half their slider
 * step of the family defaults (the presets are the families at their own
 * defaults). The all-clear state (classic finish, no pattern) returns the
 * "None" pseudo-preset — the menu's pickable clear option — and `null` is
 * the disabled "Custom" everywhere else. Resolved rather than raw on
 * purpose, exactly like {@link finishBundleOf}: a sparse
 * `{kind: "wood", axis: "y"}` IS the wood preset's pattern, and must read
 * "Wood", not "Custom".
 */
export function materialPresetOf(
  finish: SurfaceFinish | undefined,
  pattern: SurfacePattern | undefined,
): MaterialPreset | null {
  const resolvedFinish = resolveSurfaceFinish(finish);
  const resolvedPattern = resolveSurfacePattern(pattern);
  if (
    isClassicSurfaceFinish(resolvedFinish) &&
    resolvedPattern.kind === "none"
  ) {
    return MATERIAL_NONE;
  }
  return (
    MATERIAL_PRESETS.find(
      (preset) =>
        FINISH_FIELDS.every(
          (key) =>
            Math.abs(resolvedFinish[key] - preset.finish[key]) <
            FINISH_RANGES[key].step / 2,
        ) &&
        preset.pattern.kind === resolvedPattern.kind &&
        preset.pattern.axis === resolvedPattern.axis &&
        // The equality above guarantees a real family by the time this
        // runs (no preset is kind none), so the cast only satisfies TS.
        patternScaleIsDefault(
          resolvedPattern.scale,
          preset.pattern.kind as SurfacePatternKind,
        ) &&
        Math.abs(resolvedPattern.strength - preset.pattern.strength) <=
          PATTERN_STRENGTH_TOLERANCE,
    ) ?? null
  );
}

/**
 * The list row's pattern line — present only for a pattern that RESOLVES to
 * a family (the predicate the tracers' compile gate reads), named by the
 * family where the pattern sits at the family's OWN defaults (axis y, the
 * family's default scale, strength 1 — the exact state a material starting
 * point or a fresh family pick produces) and "custom" once any of them is
 * tuned away — the finish row's named-vs-custom shape one feature over. A
 * pattern whose family is tuned is still the family on screen; the row
 * says "custom" because it is no longer any starting point's numbers.
 */
export function patternSummary(t: Transform): string[] {
  const resolved = resolveSurfacePattern(t.surfacePattern);
  if (resolved.kind === "none") return [];
  const atDefaults =
    resolved.axis === SURFACE_PATTERN_DEFAULT_AXIS &&
    patternScaleIsDefault(resolved.scale, resolved.kind) &&
    Math.abs(resolved.strength - SURFACE_PATTERN_DEFAULT_STRENGTH) <=
      PATTERN_STRENGTH_TOLERANCE;
  return atDefaults
    ? [`Pattern: ${PATTERN_KIND_LABELS[resolved.kind]}`]
    : ["Pattern: custom"];
}
