import {
  clampFromSource,
  FOLD_RADIUS_JITTER_HALF_RANGE,
  FOLD_RADIUS_CLAMP_MIN,
  FOLD_RADIUS_CLAMP_MAX,
  BOX_LIMIT_JITTER,
} from "./mutate-ranges";
import {
  jitterParametricVariationEntry,
  jitterVariationWeight,
} from "./mutate-variation-params";
import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import type { Variation } from "../shape/types";
import { isParametricVariationType } from "../shape/variation-families";
import {
  isFoldVariationType,
  CLASSIC_FOLD_RADII,
} from "../shape/variation-folds";

/**
 * One variation entry's mutation: which types have parameters of their own
 * (`mutate-variation-params.ts`), and the fold lengths.
 */

/** Multiplicative jitter for a fold radius (`minRadius`/`fixedRadius`):
 * magnitude only, no sign game like {@link jitterScaleAxis} needs — a fold
 * radius is always positive — clamped into [{@link FOLD_RADIUS_CLAMP_MIN},
 * {@link FOLD_RADIUS_CLAMP_MAX}]. */
function jitterFoldRadius(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FOLD_RADIUS_JITTER_HALF_RANGE * spread,
        1 + FOLD_RADIUS_JITTER_HALF_RANGE * spread,
      ),
    value,
    FOLD_RADIUS_CLAMP_MIN,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/** Additive jitter for `boxLimit`, floored at exactly 0 — never {@link
 * FOLD_RADIUS_CLAMP_MIN}, see {@link BOX_LIMIT_JITTER} — and ceiled at
 * {@link FOLD_RADIUS_CLAMP_MAX} for the same repeated-re-mutation reason
 * every other jittered field has an upper bound. */
function jitterBoxLimit(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value + uniform(rng, -BOX_LIMIT_JITTER * spread, BOX_LIMIT_JITTER * spread),
    value,
    0,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/**
 * Jitter one variation entry: `weight` always moves (unchanged
 * rule), and — for the fold family (`boxfold`/`spherefold`/
 * `mandelbox`, see `variation-folds.ts`'s `isFoldVariationType`) — each of
 * `minRadius`/`fixedRadius`/`boxLimit` that is already PRESENT on `v` is
 * nudged and clamped (see {@link jitterFoldRadius}/{@link jitterBoxLimit}).
 * For parameterized variations the same rule applies to their own fields
 * through {@link jitterParametricVariationEntry}, routed from
 * here so every call site dispatches through one function. An absent length
 * or parameter ALWAYS stays absent — a mutation never materializes one,
 * `wildcard` included.
 *
 * That is narrower than "a mutation nudges what the author has" would
 * otherwise suggest, and deliberately so. The rule first shipped as the
 * mitigation for a CPU/GPU divergence: every shader mirror was still frozen
 * at the classic 0.5 / 1 / 1, so a document carrying non-classic radii
 * rendered one object on the CPU estimators and a DIFFERENT one on every GPU
 * path, and no in-app producer was allowed to create such a document. That
 * divergence is CLOSED — `surface-material-glsl-fold.ts`, `surface-de-gpu.ts` and both
 * flame kernels all read the authored lengths now, and
 * `surface-material-4d.ts` needed nothing, carrying no fold GLSL at all. The
 * rule stays anyway, now by CHOICE: a mutation grid must stay a grid of the
 * system you brought it, so a cell may perturb a length the author already
 * carries but must never invent shape parameters the base system never had.
 * Perturbing a length that is already present is fine: that document is
 * already in that state, and silently resetting an authored field would be
 * worse.
 *
 * `minRadius` is additionally capped at the resolved `fixedRadius` —
 * whether that came from this same call or, when `fixedRadius` is absent
 * (and so stays absent), the classic 1 — mirroring `resolveFoldRadii`'s own
 * domain rule that the mid shell can never invert backwards.
 *
 * The entry is COPIED rather than rebuilt from `type` and `weight`, so a
 * field this function has no rule for rides through untouched instead of
 * vanishing — the same shape `persist.ts` and `morph.ts` carry, and the
 * variation-level reading of mutation's "no key is ever invented or
 * dropped" promise. Today that only matters for a hand-authored fold length
 * on a NON-fold type, where the three fields are inert; it matters more the
 * next time `Variation` grows a field, because an explicit rebuild fails
 * CLOSED and drops it silently.
 */
export function jitterVariationEntry(
  rng: Rng,
  v: Variation,
  spread: number,
): Variation {
  // Parameterized variations have their own parameter rules — same
  // weight jitter, family-specific parameters, absent stays absent. Routed
  // here so every jitter call site dispatches through ONE function.
  if (
    isParametricVariationType(v.type) ||
    v.type === "bipolar" ||
    v.type === "pdj" ||
    v.type === "rectangles" ||
    v.type === "rings2" ||
    v.type === "radial_blur" ||
    v.type === "perspective" ||
    v.type === "super_shape" ||
    v.type === "parabola" ||
    v.type === "waves2" ||
    v.type === "disc2" ||
    v.type === "flower" ||
    v.type === "blob" ||
    v.type === "ngon" ||
    v.type === "fan2" ||
    v.type === "pie" ||
    v.type === "conic" ||
    v.type === "split" ||
    v.type === "bent2" ||
    v.type === "wedge_sph" ||
    v.type === "cell" ||
    v.type === "escher" ||
    v.type === "modulus" ||
    v.type === "splits" ||
    v.type === "stripes" ||
    v.type === "whorl" ||
    v.type === "flux" ||
    v.type === "cpow" ||
    v.type === "curve" ||
    v.type === "lazysusan" ||
    v.type === "oscilloscope" ||
    v.type === "popcorn2" ||
    v.type === "separation" ||
    v.type === "wedge" ||
    v.type === "wedge_julia" ||
    v.type === "auger" ||
    v.type === "mobius"
  ) {
    return jitterParametricVariationEntry(rng, v, spread);
  }
  const result: Variation = {
    ...v,
    weight: jitterVariationWeight(rng, v.weight, spread),
  };
  if (!isFoldVariationType(v.type)) return result;

  let fixedRadius: number | undefined;
  if (v.fixedRadius !== undefined) {
    fixedRadius = jitterFoldRadius(rng, v.fixedRadius, spread);
    result.fixedRadius = fixedRadius;
  }

  if (v.minRadius !== undefined) {
    const ceiling = fixedRadius ?? CLASSIC_FOLD_RADII.fixedRadius;
    result.minRadius = Math.min(
      jitterFoldRadius(rng, v.minRadius, spread),
      ceiling,
    );
  }

  if (v.boxLimit !== undefined) {
    result.boxLimit = jitterBoxLimit(rng, v.boxLimit, spread);
  }

  return result;
}
