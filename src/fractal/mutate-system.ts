/**
 * Small perturbations of an existing IFS: the "mutation grid"
 * feature shows a handful of nudged variants of the system on screen next to
 * the original, Apophysis-mutation-window style, so a user can pick a
 * pleasing near neighbor instead of hand-tweaking sliders or rerolling a
 * whole new "Surprise Me" system from scratch. Where {@link randomSystem}
 * ("./random-system") draws a system from nothing, {@link mutateSystem}
 * nudges every numeric field of an EXISTING one by a small random amount —
 * small enough that a mutant reads as "the same system, nudged", not a
 * different attractor.
 *
 * Every jitter range is deliberately narrow (a few percent of the field's own
 * scale, or a few percent of radians) so the family resemblance survives the
 * nudge; every clamp mirrors the editor's own slider span (`ui.ts`'s
 * `CHANNELS`, `constants.ts`'s `MIN`/`MAX_GUIDE_SCALE`, `state.ts`'s
 * `MIN`/`MAX_W_*`), so repeated mutation cannot walk a value out of it. A
 * span is not a domain: presets, typed values and `.flame` imports sit
 * outside it, and `clampFromSource` (`mutate-ranges.ts`) nudges those from
 * where they are.
 * A raw jitter can still land a dud (an unlucky-signed nudge across several
 * maps compounding into a thin or escaping attractor), so candidates are
 * quality-gated exactly like a fresh roll: {@link scoreSystem} — the same
 * probe machinery `randomSystem` uses — judges a mutant against the identical
 * "renders as a real shape" bar ({@link MIN_OCCUPIED_CELLS}), on a few
 * independent probes, before it's handed back.
 *
 * This file is the seeded child (the version, the lockable domains, the
 * attempt gate) and the public surface. The rules it draws with are the
 * `mutate-*.ts` modules: ranges, variation entries and their parameters, map
 * fields, structural selection, domains, streams, subject blocks and the
 * injected-`Rng` profile.
 */
import type { MorphSystem } from "./morph";
import {
  cloneTransformForMutation,
  mutateSpatialGeometry,
  mutatePost,
  mutateNonlinearVariations,
  mutateFourDExtension,
  mutateMapSelectionXaos,
  mutateAppearance,
} from "./mutate-domains";
import {
  WILDCARD_SPREAD,
  MUTATION_MAX_ATTEMPTS,
  MUTATION_STABILITY_PROBES,
} from "./mutate-ranges";
import {
  stableMapKey,
  derivedMutationRng,
  WILDCARD_PLAN_STREAM,
  QUALITY_STREAM,
} from "./mutate-streams";
import type { SeededMutationContext } from "./mutate-streams";
import { wildcardOwner, applyStructuralKick } from "./mutate-structure";
import { mutateSubject } from "./mutate-subject";
import { jitterVariationEntry } from "./mutate-variations";
import { limitGrowth, mutationNeeds } from "./mutation-needs";
import { scoreSystem, MIN_OCCUPIED_CELLS } from "./random-system";
import { subjectOf } from "./subject-variation";

export { mutateSystem } from "./mutate-legacy";
export { mutateSphereInversionBlock } from "./mutate-subject";

/**
 * One "wildcard" cell per mutation grid: every other cell is a
 * gentle nudge, but a grid of only-gentle nudges risks looking like the same
 * system eight times over at a glance. The wildcard cell widens every jitter
 * range ({@link WILDCARD_SPREAD}) AND adds one structural kick (a variation
 * swap, or — for a map with nothing to swap, or one whose formula is the shape
 * itself — a full rotation reroll) so at least one cell in the grid reads as a
 * genuinely different exploration direction, not just noise.
 */
export interface MutationOptions {
  /** One "wildcard" cell per grid: jitter scaled up plus one structural kick. */
  wildcard?: boolean;
}

/**
 * The stable wire/version boundary for {@link mutateSystemSeeded}. Changing
 * a derived-stream name, field assignment, jitter rule, or retry-selection
 * rule requires a new version instead of silently changing existing lineage
 * nodes. The injected-RNG {@link mutateSystem} API above remains the legacy
 * compatibility profile and deliberately does not claim this version.
 *
 * Version 2's cause: the parametric julia family and curl joined the
 * vocabulary, which widened the wildcard swap pool ({@link
 * NON_LINEAR_VARIATION_TYPES} derives from `VARIATION_TYPES`) — a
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
 */
export const SEEDED_MUTATION_ALGORITHM_VERSION = 17 as const;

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

/** Serializable controls stored with a deterministic mutation node. */
export interface SeededMutationProfile {
  /** Widen all jitters and apply one domain-owned structural kick. */
  wildcard?: boolean;
  /** Domains copied structurally unchanged from the parent. */
  lockedDomains?: readonly MutationDomain[];
}

/**
 * Reproduction coordinates for one deterministic mutation child. All
 * derived streams include every field here plus attempt, domain, and stable
 * map key. `algorithmVersion` is required so persisted callers cannot
 * accidentally opt into a future algorithm by omission.
 */
export interface SeededMutationRequest {
  algorithmVersion: SeededMutationAlgorithmVersion;
  nodeSeed: number;
  childOrdinal: number;
  profile?: SeededMutationProfile;
}

function buildSeededMutant(
  base: MorphSystem,
  context: SeededMutationContext,
  attempt: number,
  lockedDomains: ReadonlySet<MutationDomain>,
): MorphSystem {
  const spread = context.wildcard ? WILDCARD_SPREAD : 1;
  const transforms = base.transforms.map((baseMap, index) => {
    const result = cloneTransformForMutation(baseMap);
    const key = stableMapKey(baseMap, index);
    if (!lockedDomains.has("spatialGeometry")) {
      mutateSpatialGeometry(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "spatialGeometry", key),
        spread,
        context.needs,
      );
      // The post-affine rides the same lockable domain (it is affine
      // geometry), but derives its own stream — the map key's `:post`
      // suffix keeps it from disturbing the geometry stream's consumption —
      // and only fires for a document already carrying a post.
      if (!context.needs.evenScale) {
        mutatePost(
          result,
          baseMap,
          derivedMutationRng(
            context,
            attempt,
            "spatialGeometry",
            `${key}:post`,
          ),
          spread,
        );
      }
      limitGrowth(result, baseMap, "spatialGeometry");
    }
    if (!lockedDomains.has("nonlinearVariations")) {
      mutateNonlinearVariations(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "nonlinearVariations", key),
        spread,
        context.needs,
      );
      limitGrowth(result, baseMap, "nonlinearVariations");
    }
    if (!lockedDomains.has("fourDExtension")) {
      mutateFourDExtension(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "fourDExtension", key),
        spread,
        context.needs,
      );
      limitGrowth(result, baseMap, "fourDExtension");
    }
    if (!lockedDomains.has("mapSelectionXaos")) {
      mutateMapSelectionXaos(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "mapSelectionXaos", key),
        spread,
      );
    }
    if (!lockedDomains.has("appearance")) {
      mutateAppearance(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "appearance", key),
        spread,
      );
    }
    return result;
  });

  if (context.wildcard && transforms.length > 0) {
    const targetRng = derivedMutationRng(
      context,
      attempt,
      WILDCARD_PLAN_STREAM,
      "target-map",
    );
    const index = Math.floor(targetRng() * transforms.length);
    const owner = wildcardOwner(base.transforms[index]);
    if (!lockedDomains.has(owner)) {
      transforms[index] = applyStructuralKick(
        derivedMutationRng(
          context,
          attempt,
          owner,
          `${stableMapKey(base.transforms[index], index)}:wildcard`,
        ),
        base.transforms[index],
        transforms[index],
      );
    }
  }

  const finalTransform = base.finalTransform
    ? cloneTransformForMutation(base.finalTransform)
    : null;
  if (
    finalTransform !== null &&
    base.finalTransform !== null &&
    !lockedDomains.has("finalLens") &&
    base.finalTransform.variations !== undefined
  ) {
    const finalLensRng = derivedMutationRng(
      context,
      attempt,
      "finalLens",
      "final-lens",
    );
    finalTransform.variations = base.finalTransform.variations.map(
      (variation) => jitterVariationEntry(finalLensRng, variation, spread),
    );
  }

  // Spread preserves MorphSystem's optional context blocks (including their
  // exact absence). Full SceneSnapshot mutation/schedules are a later layer.
  return {
    ...base,
    transforms,
    finalTransform,
    symmetry: { ...base.symmetry },
  };
}

/**
 * Choose a retry using the all-unlocked profile. This is intentionally
 * independent of the requested locks: otherwise a locked field could change
 * a quality score, select a different attempt, and indirectly reroll every
 * unrelated unlocked domain. The chosen attempt is then materialized with
 * the requested locks below. Strict exhaustion/constraint handling belongs
 * to the full-scene generation layer, not this v1 compatibility gate.
 */
function selectSeededAttempt(
  base: MorphSystem,
  context: SeededMutationContext,
): number {
  const unlocked = new Set<MutationDomain>();
  let bestAttempt = 0;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < MUTATION_MAX_ATTEMPTS; attempt++) {
    const candidate = buildSeededMutant(base, context, attempt, unlocked);
    let score = Infinity;
    for (let probe = 0; probe < MUTATION_STABILITY_PROBES; probe++) {
      score = Math.min(
        score,
        scoreSystem(
          candidate,
          derivedMutationRng(
            context,
            attempt,
            QUALITY_STREAM,
            `probe:${probe}`,
          ),
        ),
      );
      if (score < MIN_OCCUPIED_CELLS) break;
    }
    if (score >= MIN_OCCUPIED_CELLS) return attempt;
    if (score > bestScore) {
      bestScore = score;
      bestAttempt = attempt;
    }
  }
  return bestAttempt;
}

/**
 * Deterministically mutate one lineage child using versioned, independently
 * derived RNG streams. Within a chosen attempt, a map/domain pair never
 * consumes another map or domain's stream; quality probes use their own
 * streams; and lock-neutral attempt selection prevents rejection from
 * perturbing unrelated domains. Locked domains are cloned structurally
 * unchanged, including absent optional fields.
 *
 * This API intentionally accepts a {@link MorphSystem}. Exact full-scene
 * snapshots, schedules, external eligibility constraints, and strict retry
 * exhaustion are owned by the higher-level evolution generation layer.
 */
export function mutateSystemSeeded(
  base: MorphSystem,
  request: SeededMutationRequest,
): MorphSystem {
  if (request.algorithmVersion !== SEEDED_MUTATION_ALGORITHM_VERSION) {
    throw new Error(
      `Unsupported seeded mutation algorithm version: ${String(request.algorithmVersion)}`,
    );
  }
  const context: SeededMutationContext = {
    algorithmVersion: request.algorithmVersion,
    nodeSeed: request.nodeSeed,
    childOrdinal: request.childOrdinal,
    wildcard: request.profile?.wildcard ?? false,
    needs: mutationNeeds(base),
  };
  const lockedDomains = new Set(request.profile?.lockedDomains ?? []);
  if (subjectOf(base)) return mutateSubject(base, context, lockedDomains);
  const selectedAttempt = selectSeededAttempt(base, context);
  return buildSeededMutant(base, context, selectedAttempt, lockedDomains);
}
