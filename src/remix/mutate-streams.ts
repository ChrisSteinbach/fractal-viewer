import type { MutationNeeds } from "./mutation-needs";
import { mulberry32 } from "../shape/rng";
import type { Rng } from "../shape/rng";
import type { Transform } from "../shape/types";

/**
 * The seeded draw sequence: one stream per node, child, attempt, domain and
 * map. The version, the domains, the hash and the stream names are all part of
 * the versioned algorithm.
 */

/**
 * The stable wire/version boundary for `mutateSystemSeeded`. Changing
 * a derived-stream name, field assignment, jitter rule, or retry-selection
 * rule requires a new version instead of silently changing existing lineage
 * nodes.
 *
 * Version 2's cause: the parametric julia family and curl joined the
 * vocabulary, which widened the wildcard swap pool (`mutate-structure.ts`'s
 * NON_LINEAR_VARIATION_TYPES derives from `VARIATION_TYPES`) — a
 * candidate-selection change to the `nonlinearVariations` domain's output,
 * exactly the class of change this boundary exists to make loud. Version 1
 * nodes re-deriving under version 2 refuse rather than re-derive
 * differently; the jitter rules for every pre-existing field are unchanged
 * (the parametric family's own jitter arm only fires for documents already
 * carrying its parameters, which no version-1 document does).
 *
 * Version 3's cause: the per-transform POST-AFFINE joined the
 * `spatialGeometry` domain (present-only jitter, {@link mutatePost}) — a
 * new field assignment, whose derived stream (`spatialGeometry` over the
 * map key's `:post` suffix) leaves every pre-existing stream untouched, but
 * whose output perturbs any document that carries a post. Version 2 nodes
 * re-deriving under version 3 refuse rather than re-derive differently; a
 * version-2 document carries no post, so its jitter rules are unchanged.
 *
 * Version 4's cause: the exact-flam3 batch widened the wildcard variation
 * vocabulary and assigned bipolar/PDJ's present-only authored parameters to
 * `nonlinearVariations`. Version 3 nodes refuse instead of silently
 * re-deriving under either changed choice set or field assignment.
 *
 * Version 5's cause: flam3 batch 1 (fisheye, waves, gaussian_blur,
 * rectangles, blur, cylinder) widened the wildcard pool again and assigned
 * rectangles' present-only `rectanglesX`/`rectanglesY` to
 * `nonlinearVariations`. Version 4 nodes refuse rather than re-derive.
 *
 * Version 6's cause: flam3 batch 2 (hyperbolic, rings2, eyefish,
 * radial_blur, perspective, exponential) widened the wildcard pool and
 * assigned `rings2Val`, `radialBlurAngle` and `perspectiveAngle`/
 * `perspectiveDist` to `nonlinearVariations` (present-only). Version 5
 * nodes refuse rather than re-derive.
 *
 * Version 7's cause: flam3 batch 3 (noise, super_shape, fan, power, bent,
 * cross) widened the wildcard pool and assigned super_shape's six
 * present-only fields to `nonlinearVariations`. Version 6 nodes refuse
 * rather than re-derive.
 *
 * Version 8's cause: flam3 batch 5 (cosine, popcorn, parabola, waves2,
 * disc2, secant2, arch) widened the wildcard pool (parabola excluded — its
 * default is the zero map) and assigned parabola's, waves2's and disc2's
 * present-only fields to `nonlinearVariations`. Version 7 nodes refuse
 * rather than re-derive.
 *
 * Version 9's cause: flam3 batch 4 (flower, blob, pre_blur, ngon, fan2,
 * pie) widened the wildcard pool (pre_blur excluded — it is a jitter stage,
 * not a warp to swap in) and assigned the flower/blob/ngon/fan2/pie
 * present-only fields to `nonlinearVariations`, each clamped to its editor
 * span (pie thickness to [0, 1]). Version 8 nodes refuse rather than
 * re-derive.
 *
 * Version 10's cause: flam3 batch 6 (rays, tangent, blade, conic, split,
 * twintrian, bent2, wedge_sph) widened the wildcard pool (conic excluded —
 * its default is the zero map) and assigned the conic/split/bent2/
 * wedge_sph present-only fields to `nonlinearVariations`, each clamped to
 * its editor span. Version 9 nodes refuse rather than re-derive.
 *
 * Version 11's cause: flam3 batch 7, the complex-function family (exp,
 * log, sin, cos, tan, sec, csc, cot, sinh, cosh, tanh, sech, csch, coth),
 * widened the wildcard pool by fourteen parameterless names — none is a
 * zero or constant map, so none is excluded. No field was added. Version
 * 10 nodes refuse rather than re-derive.
 *
 * Version 12's cause: flam3 batch 8 (square, boarders, butterfly, edisc,
 * elliptic, foci, loonie, polar2, scry) widened the wildcard pool by nine
 * parameterless names — none is a zero or constant map (square ignores its
 * input but scatters, as pie does), so none is excluded. No field was
 * added. Version 11 nodes refuse rather than re-derive.
 *
 * Version 13's cause: flam3 batch 9 (cell, escher, modulus, splits,
 * stripes, whorl, flux) widened the wildcard pool (modulus excluded — its
 * default is the zero map) and assigned the eleven cell/escher/modulus/
 * splits/stripes/whorl/flux present-only fields to `nonlinearVariations`,
 * each clamped to its editor span. Version 12 nodes refuse rather than
 * re-derive.
 *
 * Version 14's cause: flam3 batch 10 (cpow, curve, lazysusan,
 * oscilloscope, popcorn2, separation, wedge, wedge_julia, auger, mobius)
 * widened the wildcard pool (mobius excluded — its default is the zero
 * map) and assigned the forty-three batch-10 present-only fields to
 * `nonlinearVariations`, each clamped to its editor span. Version 13 nodes
 * refuse rather than re-derive.
 *
 * Version 15's cause: every slider-span clamp widens to include the source
 * value ({@link clampFromSource}), so a value outside its span is nudged
 * instead of snapped to the span's edge, and an exact 0 scale or weight stays
 * 0. The rule is unchanged for a value inside its span. Version 14 nodes
 * refuse rather than re-derive.
 *
 * Version 16 retires per-map refraction jitter. It consumed draws on
 * previously supported optical maps, so a version 15 node must not replay
 * against the new schema. Glass settings belong to the scene.
 *
 * Version 17's cause: a child keeps what its shape is drawn by. The wild kick
 * turns a map that folds space or raises it to a power instead of swapping its
 * formula ({@link carriesShapeFormula}), and `mutation-needs.ts` says how far
 * each trait may go. And a Menger carve or a sphairahedron is varied instead of
 * the maps that it hides ({@link mutateSubject}). Version 16 nodes refuse rather
 * than re-derive.
 *
 * Version 18 uses each asymmetric flam3 slider's lower bound when nudging
 * its parameter, including the 17 spans previously treated as symmetric.
 * A value already outside the span can still move inwards from its source.
 * Version 17 nodes refuse rather than re-derive.
 */
export const SEEDED_MUTATION_ALGORITHM_VERSION = 18 as const;

export type SeededMutationAlgorithmVersion =
  typeof SEEDED_MUTATION_ALGORITHM_VERSION;

/**
 * Lockable mutation domains. Every field currently mutated by the legacy
 * kernel has exactly one owner:
 *
 * - `spatialGeometry`: position, rotation, scale, shear, the affine
 *   wildcard rotation reroll, and a PRESENT per-transform post-affine
 *   (import-only authoring; never materialized — the folds' rule);
 * - `nonlinearVariations`: base-map variation weights, fold lengths, and
 *   authored variation parameters (present-only jitter), plus a
 *   wildcard variation-type swap;
 * - `finalLens`: final-transform variation weights/fold parameters;
 * - `fourDExtension`: authored leaves of a base map's `w` block;
 * - `mapSelectionXaos`: authored map weight and authored chaos-row entries;
 * - `appearance`: authored color index/speed, finish, and surface pattern.
 *
 * Symmetry and emitters are pass-through structure, not mutation knobs in
 * any version. Absent optional fields remain absent. The wildcard may replace
 * the type of an existing nonlinear entry, but never creates an entry or an
 * optional block.
 *
 * Of a Menger carve or a sphairahedron, how it is laid out in space belongs to
 * `spatialGeometry`, its fourth dimension to `fourDExtension`, and the finishes
 * of its faces to `appearance` (`subject-variation.ts`).
 */
export const MUTATION_DOMAINS = [
  "spatialGeometry",
  "nonlinearVariations",
  "finalLens",
  "fourDExtension",
  "mapSelectionXaos",
  "appearance",
] as const;

export type MutationDomain = (typeof MUTATION_DOMAINS)[number];

/** Internal stream name used only to choose which map receives a wildcard.
 * It owns no document field; the chosen action is subsequently performed by
 * either `spatialGeometry` or `nonlinearVariations` and obeys that lock. */
export const WILDCARD_PLAN_STREAM = "wildcardPlan";

/** Quality never consumes a mutation-domain stream. */
export const QUALITY_STREAM = "quality";

export interface SeededMutationContext {
  algorithmVersion: SeededMutationAlgorithmVersion;
  nodeSeed: number;
  childOrdinal: number;
  wildcard: boolean;
  needs: MutationNeeds;
}

/** FNV-1a followed by a small integer avalanche. Length-prefixed parts avoid
 * delimiter ambiguity while keeping the derivation portable and dependency
 * free. This hash is part of seeded mutation algorithm v1. */
function deriveMutationSeed(parts: readonly (number | string)[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    const value = String(part);
    const framed = `${value.length}:${value}`;
    for (let i = 0; i < framed.length; i++) {
      hash ^= framed.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function derivedMutationRng(
  context: SeededMutationContext,
  attempt: number,
  stream: MutationDomain | typeof WILDCARD_PLAN_STREAM | typeof QUALITY_STREAM,
  stableKey: string,
): Rng {
  return mulberry32(
    deriveMutationSeed([
      context.algorithmVersion,
      context.nodeSeed >>> 0,
      context.childOrdinal,
      attempt,
      stream,
      stableKey,
    ]),
  );
}

/** The document-order coordinate disambiguates duplicate/session-local ids;
 * the id makes accidental reordering visible in the seed coordinate. */
export function stableMapKey(map: Transform, index: number): string {
  return `map:${index}:id:${map.id}`;
}
