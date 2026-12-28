/**
 * The flame LOOK morph: how a continuous-motion timeline leg (see
 * `src/app/timeline.ts`'s `motionLegKind`) blends the parts of a flame
 * render that are not geometry — the palette and the tonemap / density-
 * estimator settings — alongside `morph.ts`'s `lerpSystem`, which blends
 * the transforms and deliberately leaves colour to the app (a classic leg
 * adopts the target's palette instantly; in a Points morph that snap is
 * barely visible, in a converged flame it would be a cut).
 *
 * One definition for both dimensions: a 4D flame tonemaps and colours
 * exactly like a 3D one, so the 4D twin has nothing to restate.
 *
 * ## The palette blend
 *
 * Every {@link PaletteSpec} except `"legacy"` reaches the renderers as the
 * same 256×3 LUT ({@link buildPaletteLUT}), whatever its authored form —
 * cosine preset, legacy stop list, or full ramp. The blend therefore works
 * on the LUTs: entry-wise lerp, handed on as a 256-entry
 * {@link RampPalette} with the classic (absent) blend, whose LUT is its
 * entries exactly. Both endpoint LUTs are built once per morph, not per
 * sample.
 *
 * `"legacy"` has no gradient to blend — it colours each bucket by the
 * producing TRANSFORM's hue, a different code path, not a coordinate
 * lookup — so a leg with legacy on either side (and different specs)
 * SWITCHES at the midpoint. The same rule covers `highlightPower`, whose
 * absent value (classic per-channel clip) and any present value
 * (flam3's hue-preserving rescale) are different paths, not the ends of a
 * scale: two present values lerp, present vs absent switches at t = 0.5.
 *
 * Endpoints are exact BY REFERENCE (`t <= 0` returns `from`, `t >= 1`
 * returns `to`), the contract `lerpSystem` keeps, so a block's arrival
 * renders the keyframe's own document, not a re-derived copy of it.
 */
import { buildPaletteLUT } from "./palette";
import type { PaletteSpec, RampPalette, RgbStop } from "./palette";

/** The non-geometry half of a flame render that a continuous-motion leg
 * blends. Field names and meanings are the flame worker's `start`
 * command's (see `src/app/flame-worker-protocol.ts`). */
export interface FlameLook {
  palette: PaletteSpec;
  exposure: number;
  gamma: number;
  vibrancy: number;
  highlightPower?: number;
  estimatorRadius: number;
  estimatorMinimumRadius: number;
  estimatorCurve: number;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function samePalette(a: PaletteSpec, b: PaletteSpec): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A per-sample palette blender for one leg: `t` in `[0, 1]` to a
 * {@link PaletteSpec}. Endpoints by reference; an unchanged palette is
 * `from` throughout; legacy on either side switches at the midpoint.
 */
export function paletteBlender(
  from: PaletteSpec,
  to: PaletteSpec,
): (t: number) => PaletteSpec {
  if (samePalette(from, to)) return () => from;
  const a = buildPaletteLUT(from);
  const b = buildPaletteLUT(to);
  return (t) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    if (a === null || b === null) return t < 0.5 ? from : to;
    const entries: RgbStop[] = [];
    for (let i = 0; i < a.length; i += 3) {
      entries.push([
        lerp(a[i], b[i], t),
        lerp(a[i + 1], b[i + 1], t),
        lerp(a[i + 2], b[i + 2], t),
      ]);
    }
    const ramp: RampPalette = { kind: "ramp", entries };
    return ramp;
  };
}

function blendHighlight(
  from: number | undefined,
  to: number | undefined,
  t: number,
): number | undefined {
  if (from !== undefined && to !== undefined) return lerp(from, to, t);
  return t < 0.5 ? from : to;
}

/**
 * A per-sample look blender for one leg. `t` is the same morph parameter
 * the leg's `lerpSystem` sample uses. The result never carries a
 * `highlightPower` key the chosen side lacks (absent stays absent).
 */
export function flameLookMorph(
  from: FlameLook,
  to: FlameLook,
): (t: number) => FlameLook {
  const palette = paletteBlender(from.palette, to.palette);
  return (t) => {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const highlightPower = blendHighlight(
      from.highlightPower,
      to.highlightPower,
      t,
    );
    return {
      palette: palette(t),
      exposure: lerp(from.exposure, to.exposure, t),
      gamma: lerp(from.gamma, to.gamma, t),
      vibrancy: lerp(from.vibrancy, to.vibrancy, t),
      ...(highlightPower !== undefined ? { highlightPower } : {}),
      estimatorRadius: lerp(from.estimatorRadius, to.estimatorRadius, t),
      estimatorMinimumRadius: lerp(
        from.estimatorMinimumRadius,
        to.estimatorMinimumRadius,
        t,
      ),
      estimatorCurve: lerp(from.estimatorCurve, to.estimatorCurve, t),
    };
  };
}
