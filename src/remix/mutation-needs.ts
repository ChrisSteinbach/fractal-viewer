/**
 * What a child has to keep for Surface to go on drawing its parent's kind of
 * shape. `mutate-system.ts` stays within it; every limit is Surface's own, read
 * from the module that sets it.
 *
 * Each answer is given per trait, and from the parent alone. So a trait never
 * has to know what became of another, and a lock on one leaves the rest of the
 * child as it was.
 */
import { toTransform4 } from "../shape/affine4";
import { analyzeBulbSystem } from "../bounds/bulb-system";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import type { MorphSystem } from "./morph";
import {
  CONTRACTION_LIMIT,
  DEPTH_RESOLUTION,
  MAX_DESCENT_DEPTH,
} from "../bounds/surface-de-state";
import {
  foldLipschitz,
  hasActiveVariations,
  pureFoldVariation,
} from "../bounds/surface-de-transforms";
import {
  transformSeparatedSigmas4,
  transformSigmas4,
} from "../bounds/surface-de-transforms-4d";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

export interface MutationNeeds {
  /** A Mandelbulb is drawn at strength 1 only (`bulb-de.ts`): any other
   * strength is a different set. Its map's scale is what sizes it. */
  readonly strength: boolean;
  /** The geometry of a shape trap rides only on maps that scale every axis
   * alike, without shear (`surface-eligibility.ts`). */
  readonly evenScale: boolean;
}

export function mutationNeeds(base: MorphSystem): MutationNeeds {
  const bulb = analyzeBulbSystem(
    base.transforms,
    base.finalTransform,
    base.symmetry,
  );
  return {
    strength: bulb.status === "eligible",
    evenScale: base.shapeTrap?.geometry === true,
  };
}

/** The traits of a map that can grow it. */
export type GrowingTrait =
  "spatialGeometry" | "nonlinearVariations" | "fourDExtension";

/** Surface follows a map down to its finest detail up to this stretch; of a
 * slower one it leaves a smooth ball. */
const DETAIL_LIMIT = DEPTH_RESOLUTION ** (1 / MAX_DESCENT_DEPTH);

/** How far a map stretches a distance at most, or null where Surface has no
 * such bound: a shape emitter is not repeated, and of all formulas only the
 * folds are bounded. */
function stretchOf(map: Transform): number | null {
  if (transformHasEmitter(map)) return null;
  const lifted = toTransform4(map);
  const fold = pureFoldVariation(map);
  if (fold) return foldLipschitz(fold) * transformSeparatedSigmas4(lifted).max;
  return hasActiveVariations(map) ? null : transformSigmas4(lifted).max;
}

/**
 * Let one new trait of `child` grow it only so far that a map which shrinks
 * space goes on shrinking it, and in as much detail. Without that, the scene is
 * no system of shrinking copies any more: Surface refuses it, or takes a set of
 * folds for a chain of them, which mostly is an empty picture. A shape of 12
 * folds that stretch 0.912 each lost 20 of 21 children so.
 *
 * The room there is gets shared out evenly among the traits the map has.
 */
export function limitGrowth(
  child: Transform,
  base: Transform,
  trait: GrowingTrait,
): void {
  const before = stretchOf(base);
  if (before === null || !(before > 0) || before >= CONTRACTION_LIMIT) return;
  const { scale, shear, post, variations, w } = child;
  const changed: Transform =
    trait === "spatialGeometry"
      ? { ...base, scale, shear, post }
      : trait === "nonlinearVariations"
        ? { ...base, variations }
        : { ...base, w };
  const growth = (stretchOf(changed) ?? before) / before;
  const traits =
    1 +
    (pureFoldVariation(base) ? 1 : 0) +
    (base.w?.scale !== undefined || base.w?.shear !== undefined ? 1 : 0);
  const share = Math.max(1, DETAIL_LIMIT / before) ** (1 / traits);
  if (!(growth > share)) return;
  const back = share / growth;
  switch (trait) {
    case "spatialGeometry":
      child.scale = scale.map((v) => v * back) as Vec3;
      return;
    case "nonlinearVariations":
      child.variations = variations?.map((v) => ({
        ...v,
        weight: v.weight * back,
      }));
      return;
    case "fourDExtension":
      if (w?.scale !== undefined) child.w = { ...w, scale: w.scale * back };
  }
}
