/**
 * Small perturbations of an existing IFS: the "mutation grid"
 * feature shows a handful of nudged variants of the system on screen next to
 * the original, Apophysis-mutation-window style, so a user can pick a
 * pleasing near neighbor instead of hand-tweaking sliders or rerolling a
 * whole new "Surprise Me" system from scratch. Where {@link randomSystem}
 * ("./random-system") draws a system from nothing, {@link mutateSystemSeeded}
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
 * This file is the seeded child (its attempt gate) and the public surface. The
 * rules it draws with are the `mutate-*.ts` modules: ranges, variation entries
 * and their parameters, map fields, structural selection, domains, streams (with
 * the algorithm's version and the lockable domains) and subject blocks.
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
  SEEDED_MUTATION_ALGORITHM_VERSION,
  stableMapKey,
  derivedMutationRng,
  WILDCARD_PLAN_STREAM,
  QUALITY_STREAM,
} from "./mutate-streams";
import type {
  MutationDomain,
  SeededMutationAlgorithmVersion,
  SeededMutationContext,
} from "./mutate-streams";
import { wildcardOwner, applyStructuralKick } from "./mutate-structure";
import { mutateSubject } from "./mutate-subject";
import { jitterVariationEntry } from "./mutate-variations";
import { limitGrowth, mutationNeeds } from "./mutation-needs";
import { scoreSystem, MIN_OCCUPIED_CELLS } from "./random-system";
import { subjectOf } from "./subject-variation";

export { mutateSphereInversionBlock } from "./mutate-subject";
export {
  MUTATION_DOMAINS,
  SEEDED_MUTATION_ALGORITHM_VERSION,
  type MutationDomain,
  type SeededMutationAlgorithmVersion,
} from "./mutate-streams";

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
