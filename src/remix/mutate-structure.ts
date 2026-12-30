import type { MutationDomain } from "./mutate-streams";
import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import { VARIATION_TYPES } from "../shape/types";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { isFoldVariationType } from "../shape/variation-folds";

/**
 * The wildcard's structural selection: which warps it may swap in, which maps
 * it turns instead, and the domain that owns the kick.
 */

/** Non-`linear` variation types the wildcard structural kick can swap into
 * (see {@link applyStructuralKick}) — the same "real warp, not the affine
 * identity" set `random-system.ts`'s own `NON_LINEAR_VARIATION_TYPES` rolls
 * from, duplicated here for the same reason {@link uniform} is: this module
 * only reaches into `random-system.ts` through its public exports. */
const NON_LINEAR_VARIATION_TYPES = VARIATION_TYPES.filter(
  // PDJ's flam3 default is four zero coefficients, hence a constant map,
  // and perspective's default distance 0 and parabola's zero amplitudes
  // are too. Wildcard swaps do not invent parameters, so none is an honest
  // target.
  (type) =>
    type !== "linear" &&
    type !== "pdj" &&
    type !== "perspective" &&
    type !== "parabola" &&
    type !== "pre_blur" &&
    // conic's flam3 default (eccentricity 0) is the zero map.
    type !== "conic" &&
    // so is modulus's (half-widths 0, 0).
    type !== "modulus" &&
    // so is mobius' (all eight coefficients 0).
    type !== "mobius",
);

/** Whether the map carries a formula that is a shape of its own, as folding
 * space and raising it to a power are. The wildcard turns such a map: with any
 * other warp in the formula's place the shape is gone. Of 14 scenes that only
 * Surface can draw, 12 then showed a speck, loose dust or nothing; turned, all
 * of them stay whole and look new, 3D and 4D. */
function carriesShapeFormula(map: Transform): boolean {
  return (map.variations ?? []).some(
    ({ type, weight }) =>
      weight !== 0 &&
      (isFoldVariationType(type) || type === "bulb" || type === "qsquare"),
  );
}

/**
 * The wildcard cell's structural kick (see `SeededMutationProfile.wildcard`
 * and {@link WILDCARD_SPREAD}), applied to one uniformly-chosen map ON TOP
 * OF its already-widened field jitter:
 *
 * - if `baseMap` carries at least one non-`linear` variation, and none that is
 *   a shape of its own ({@link carriesShapeFormula}), one
 *   uniformly-chosen non-linear entry's `type` is replaced by a type drawn
 *   uniformly from {@link NON_LINEAR_VARIATION_TYPES} minus every type the
 *   map ALREADY carries — its (already-jittered) weight is left alone, so
 *   only the warp changes, not its strength. The exclusion covers the
 *   entry's own current type and its siblings' alike: a blend is a
 *   type -> weight map (see `types.ts`'s `Variation`), so landing on a
 *   sibling's type would merge the two into one warp at the summed weight —
 *   a structural kick that changed nothing structural. The swapped entry
 *   also starts with none of the fold family's `minRadius`/`fixedRadius`/
 *   `boxLimit`, even if the old type had one jittered — a
 *   genuinely different warp carries none of the old one's shape
 *   parameters, exactly as picking a fresh type in the editor would (and
 *   {@link jitterVariationEntry} never materializes one here either, so a
 *   swap can't introduce a fold length the old type lacked);
 * - otherwise (a map with a formula of that kind, a purely affine map, one
 *   with only a `linear` entry, or the degenerate map already carrying every
 *   non-linear warp — no unused type to swap TO) the map's rotation is rerolled
 *   ENTIRELY, uniform `±π` per axis — a bolder structural change than any
 *   additive jitter could read as, standing in for the variation swap.
 *
 * Decided from `baseMap` (not the already-jittered `jitteredMap`) so the
 * branch taken reflects the base system's own structure, not an artifact of
 * this same kick.
 */
export function applyStructuralKick(
  rng: Rng,
  baseMap: Transform,
  jitteredMap: Transform,
): Transform {
  const nonLinearIndices = (baseMap.variations ?? []).flatMap((v, i) =>
    v.type !== "linear" ? [i] : [],
  );
  if (nonLinearIndices.length > 0 && !carriesShapeFormula(baseMap)) {
    const pick = nonLinearIndices[Math.floor(rng() * nonLinearIndices.length)];
    const carried = new Set(baseMap.variations!.map((v) => v.type));
    const candidates = NON_LINEAR_VARIATION_TYPES.filter(
      (type) => !carried.has(type),
    );
    if (candidates.length > 0) {
      const newType = candidates[Math.floor(rng() * candidates.length)];
      const variations = jitteredMap.variations!.map((v, i) =>
        i === pick ? { type: newType, weight: v.weight } : v,
      );
      return { ...jitteredMap, variations };
    }
  }
  const rotation: Vec3 = [
    uniform(rng, -Math.PI, Math.PI),
    uniform(rng, -Math.PI, Math.PI),
    uniform(rng, -Math.PI, Math.PI),
  ];
  return { ...jitteredMap, rotation };
}

export function wildcardOwner(baseMap: Transform): MutationDomain {
  const hasNonlinearEntry = (baseMap.variations ?? []).some(
    (variation) => variation.type !== "linear",
  );
  const carried = new Set((baseMap.variations ?? []).map((v) => v.type));
  const hasUnusedNonlinearType = NON_LINEAR_VARIATION_TYPES.some(
    (type) => !carried.has(type),
  );
  return hasNonlinearEntry &&
    hasUnusedNonlinearType &&
    !carriesShapeFormula(baseMap)
    ? "nonlinearVariations"
    : "spatialGeometry";
}
