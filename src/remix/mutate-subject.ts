import type { MorphSystem } from "./morph";
import { jitterFinish } from "./mutate-fields";
import { WILDCARD_SPREAD, MUTATION_MAX_ATTEMPTS } from "./mutate-ranges";
import { derivedMutationRng } from "./mutate-streams";
import type { SeededMutationContext } from "./mutate-streams";
import type { MutationDomain } from "./mutate-streams";
import type { Rng } from "../shape/rng";
import { resolveSphereInversion } from "../shape/sphere-inversion";
import type {
  SphereInversionAuthored,
  SphereInversionAuthoredSeed,
} from "../shape/sphere-inversion";
import { varyCarve, sphairahedronVariations } from "../shape/subject-variation";
import type { SubjectDice } from "../shape/subject-variation";

/**
 * Mutation of a scene's subject block: the Menger carve and the sphairahedron
 * (seeded), and the sphere-inversion block.
 */

/** How often a sphairahedron is drawn again when its shape was lost. */
const SUBJECT_MAX_ATTEMPTS = 24;

/** A scene whose shape is a block and not its maps: the block is varied, and
 * the maps, which are not seen, stay. As above, what is locked has no say in
 * which draw is taken. */
export function mutateSubject(
  base: MorphSystem,
  context: SeededMutationContext,
  lockedDomains: ReadonlySet<MutationDomain>,
): MorphSystem {
  const { wildcard } = context;
  const dice = (
    attempt: number,
    locked: ReadonlySet<MutationDomain>,
  ): SubjectDice => {
    const rng = (domain: MutationDomain): Rng | null =>
      locked.has(domain)
        ? null
        : derivedMutationRng(context, attempt, domain, "subject");
    return {
      wild: wildcard,
      geometry: rng("spatialGeometry"),
      fourD: rng("fourDExtension"),
    };
  };
  if (base.mengerTwist) {
    const mengerTwist = varyCarve(base.mengerTwist, dice(0, lockedDomains));
    return { ...base, mengerTwist };
  }
  const block = base.sphairahedron!;
  const variation = sphairahedronVariations(block);
  const unlocked = new Set<MutationDomain>();
  let attempt = 0;
  while (
    attempt < SUBJECT_MAX_ATTEMPTS &&
    variation(dice(attempt, unlocked)) === null
  )
    attempt++;
  const sphairahedron = {
    ...(variation(dice(attempt, lockedDomains)) ?? block),
  };
  if (block.finishes && !lockedDomains.has("appearance")) {
    const rng = derivedMutationRng(context, attempt, "appearance", "subject");
    const spread = wildcard ? WILDCARD_SPREAD : 1;
    sphairahedron.finishes = block.finishes.map(
      (finish) => finish && jitterFinish(rng, finish, spread),
    );
  }
  return { ...base, sphairahedron };
}

/**
 * Nudge a scene's sphere-inversion block (`sphere-inversion.ts`'s authored
 * form) — the mutation policy for the family, for the full-scene mutation
 * layer (`mutateSystemSeeded` reads a {@link MorphSystem}, which never
 * carries the block, so a mutation grid can never MATERIALIZE one).
 *
 * - Only PRESENT continuous lengths move: `radiusFraction` (±0.01 absolute,
 *   capped at kissing), and the seed's `size`, `thickness` and `cutRadius`
 *   (±3% relative) and `cutOffset` (±0.02 absolute), each scaled by
 *   `spread`. An absent field stays absent — its default is the resolver's,
 *   and writing it would turn a default into authored state.
 * - Discrete and structural fields never move: the arrangement, the seed
 *   kind, the depth (an integer whose cost scales with the generator count)
 *   and the cut direction (the subject's orientation, not a nudge). The
 *   generator CENTRES are structural too, on measured evidence rather than
 *   by omission: the authored-sets look study's jitter sweep found that
 *   perturbing a regular set only ever DECAYS it (dust by 35–50% of an
 *   edge, draw-dependently), never a look lever.
 * - Every candidate must RESOLVE: a nudge that lands out of domain is
 *   rejected and redrawn, up to {@link MUTATION_MAX_ATTEMPTS} times, after
 *   which the block itself is returned. A block the resolver already refuses
 *   is returned by reference, untouched — it is preserved verbatim, never
 *   repaired or perturbed.
 *
 * Draws only from the injected {@link Rng}; never mutates its input.
 */
export function mutateSphereInversionBlock(
  block: SphereInversionAuthored,
  rng: Rng,
  spread = 1,
): SphereInversionAuthored {
  if (!resolveSphereInversion(block).ok) return block;
  const nudge = (value: number | undefined, absolute: number) =>
    value === undefined || !Number.isFinite(value)
      ? value
      : value + (rng() * 2 - 1) * absolute * spread;
  const relative = (value: number | undefined, fraction: number) =>
    value === undefined || !Number.isFinite(value)
      ? value
      : value * (1 + (rng() * 2 - 1) * fraction * spread);
  for (let attempt = 0; attempt < MUTATION_MAX_ATTEMPTS; attempt++) {
    const candidate: SphereInversionAuthored = { ...block };
    if (block.radiusFraction !== undefined) {
      const fraction = nudge(block.radiusFraction, 0.01);
      candidate.radiusFraction =
        fraction === undefined ? fraction : Math.min(1, fraction);
    }
    if (block.seed !== undefined) {
      const seed: SphereInversionAuthoredSeed = { ...block.seed };
      if (seed.size !== undefined) seed.size = relative(seed.size, 0.03);
      if (seed.thickness !== undefined) {
        seed.thickness = relative(seed.thickness, 0.03);
      }
      if (seed.cutRadius !== undefined) {
        seed.cutRadius = relative(seed.cutRadius, 0.03);
      }
      if (seed.cutOffset !== undefined) {
        seed.cutOffset = nudge(seed.cutOffset, 0.02);
      }
      candidate.seed = seed;
    }
    if (resolveSphereInversion(candidate).ok) return candidate;
  }
  return block;
}
