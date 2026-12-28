import { isClassicFoldRadii } from "./variation-folds";
import type { FoldRadii } from "./variation-folds";
import type { VariationFn4 } from "./variations4";
import { clamp } from "./vec";

/**
 * `variation-folds.ts` one dimension up: the fold arithmetic over all four
 * axes. The lengths, their resolution and the classic test are imported.
 */

/**
 * One axis of the Mandelbox box fold — identical arithmetic to
 * `variation-folds.ts`'s `foldAxis` (duplicated under the twin-file
 * convention), so the anchor property stays exact: `foldAxis(0) = 0` bit-exactly.
 */
const foldAxis = (t: number) => 2 * clamp(t, -1, 1) - t;

/**
 * The Mandelbox sphere-fold scale factor — identical arithmetic to
 * `variation-folds.ts`'s `sphereFoldFactor` (classic `mR² = 0.25`, `fR² = 1`; the
 * clamp floor doubles as the EPS guard). Fed the 4-D squared radius written
 * left-associated ending in `+ w*w`, so at `w = 0` the factor is bit-identical
 * to the 3D one.
 */
const sphereFoldFactor = (r2: number) => 1 / clamp(r2, 0.25, 1);

/** The three fold warps at their classic lengths, one dimension up: the
 * SHARED objects `VARIATIONS4` lists and {@link foldVariationFn4} hands back. */
export const CLASSIC_FOLD_VARIATIONS4: Record<
  "boxfold" | "spherefold" | "mandelbox",
  VariationFn4
> = {
  // The Mandelbox box fold with `w` folded like every spatial axis; at w = 0
  // the fourth output is foldAxis(0) = 0 exactly.
  boxfold: (x, y, z, w) => [foldAxis(x), foldAxis(y), foldAxis(z), foldAxis(w)],

  // The Mandelbox sphere fold through the full 4-D radius (`… + w*w` so the
  // w = 0 factor is bit-identical to 3D).
  spherefold: (x, y, z, w) => {
    const c = sphereFoldFactor(x * x + y * y + z * z + w * w);
    return [x * c, y * c, z * c, w * c];
  },

  // The full Mandelbox step `sphereFold(boxFold(p))` — see `variation-folds.ts` for
  // why the composite must be its own variation (blending is a weighted sum).
  mandelbox: (x, y, z, w) => {
    const bx = foldAxis(x);
    const by = foldAxis(y);
    const bz = foldAxis(z);
    const bw = foldAxis(w);
    const c = sphereFoldFactor(bx * bx + by * by + bz * bz + bw * bw);
    return [bx * c, by * c, bz * c, bw * c];
  },
};

/**
 * The three fold warps at arbitrary lengths — `variation-folds.ts`'s
 * {@link foldVariationFn} one dimension up, and the twin-file convention's
 * one exception: the ARITHMETIC is duplicated as always, but the domain rule
 * ({@link resolveFoldRadii}) and the classic constants are IMPORTED, because
 * "what does an absent field mean" must have exactly one answer across both
 * dimensions or a 3D system and its 4D lift would render different objects.
 * Returns the shared classic entry at classic lengths, so a document that
 * predates the fields runs the same function it always did.
 */
export function foldVariationFn4(
  type: "boxfold" | "spherefold" | "mandelbox",
  r: FoldRadii,
): VariationFn4 {
  if (isClassicFoldRadii(r)) return CLASSIC_FOLD_VARIATIONS4[type];
  const { boxLimit: wall } = r;
  const mR2 = r.minRadius * r.minRadius;
  const fR2 = r.fixedRadius * r.fixedRadius;
  const axis = (t: number) => 2 * clamp(t, -wall, wall) - t;
  const factor = (r2: number) => fR2 / clamp(r2, mR2, fR2);
  if (type === "boxfold") {
    return (x, y, z, w) => [axis(x), axis(y), axis(z), axis(w)];
  }
  if (type === "spherefold") {
    return (x, y, z, w) => {
      const c = factor(x * x + y * y + z * z + w * w);
      return [x * c, y * c, z * c, w * c];
    };
  }
  return (x, y, z, w) => {
    const bx = axis(x);
    const by = axis(y);
    const bz = axis(z);
    const bw = axis(w);
    const c = factor(bx * bx + by * by + bz * bz + bw * bw);
    return [bx * c, by * c, bz * c, bw * c];
  };
}
