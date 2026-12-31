import type { MorphSystem } from "./morph";
import { jitterFinish } from "./mutate-fields";
import { WILDCARD_SPREAD } from "./mutate-ranges";
import { derivedMutationRng } from "./mutate-streams";
import type { SeededMutationContext } from "./mutate-streams";
import type { MutationDomain } from "./mutate-streams";
import type { Rng } from "../shape/rng";
import { varyCarve, sphairahedronVariations } from "../shape/subject-variation";
import type { SubjectDice } from "../shape/subject-variation";

/**
 * Mutation of a scene's subject block: the Menger carve and the sphairahedron
 * (seeded).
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
