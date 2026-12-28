/**
 * Breeding from the two scenes pinned as A and B: whether they can, which
 * child of theirs comes next, and how it is kept in the family.
 *
 * What a child inherits is decided in evolution-crossover.ts and its quality
 * in evolution-crossover-candidate.ts; this module is the way from a pin to
 * those two and back.
 */
import type { CustomMeshAssetId } from "../fractal/mesh-shapes";
import type { ImmutableSceneSnapshot } from "./evolution-candidate";
import type {
  EvolutionComparisonSession,
  EvolutionComparisonSlot,
} from "./evolution-comparison";
import {
  sameEvolutionEndpoint,
  type EvolutionComparisonEndpoint,
} from "./evolution-comparison";
import {
  CROSSOVER_ALGORITHM_VERSION,
  prepareEvolutionCrossover,
  type EvolutionCrossoverParentInput,
} from "./evolution-crossover";
import type { SceneContentDigest } from "./evolution-identity";
import {
  evolutionCrossoverCandidates,
  type EvolutionCrossoverCandidateRejection,
  type EvolutionCrossoverCandidateResult,
} from "./evolution-crossover-candidate";
import { reserveEvolutionCrossoverOrdinal } from "./evolution-generation";
import type {
  AddLineageNodeResult,
  EvolutionLineage,
  LineageCrossoverParentInput,
} from "./evolution-lineage";
import { evolutionTopology } from "./evolution-provenance";
import { deriveEvolutionSeed } from "./evolution-seed";
import type { SceneSnapshot } from "./persist";
import { sceneCustomMeshIds } from "./scene-mesh-assets";

/** The pair in the order they breed, and which child of theirs this is. */
export interface EvolutionBreeding {
  readonly primarySlot: EvolutionComparisonSlot;
  readonly primary: EvolutionComparisonEndpoint;
  readonly secondary: EvolutionComparisonEndpoint;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
}

/** The scenes pinned as A and B, once both are there. */
export function pinnedParents(
  comparison: EvolutionComparisonSession,
): readonly [EvolutionComparisonEndpoint, EvolutionComparisonEndpoint] | null {
  const a = comparison.resolve("A");
  const b = comparison.resolve("B");
  return a.state === "available" && b.state === "available"
    ? [a.endpoint, b.endpoint]
    : null;
}

function contentDigest(
  endpoint: EvolutionComparisonEndpoint,
): SceneContentDigest {
  return endpoint.kind === "lineage"
    ? endpoint.node.contentDigest
    : endpoint.contentDigest;
}

function meshIds(
  endpoint: EvolutionComparisonEndpoint,
): readonly CustomMeshAssetId[] {
  return endpoint.kind === "lineage"
    ? sceneCustomMeshIds(endpoint.node.snapshot as unknown as SceneSnapshot)
    : endpoint.resourceIds;
}

function crossoverParent(
  endpoint: EvolutionComparisonEndpoint,
): EvolutionCrossoverParentInput {
  return endpoint.kind === "lineage"
    ? {
        snapshot: endpoint.node.snapshot,
        topology: evolutionTopology(endpoint.node),
      }
    : { snapshot: endpoint.snapshot };
}

/** Why A and B cannot breed now, or null when they can. */
export function breedingObstacle(
  lineage: EvolutionLineage,
  comparison: EvolutionComparisonSession,
): string | null {
  if (lineage.size >= lineage.nodeCap) {
    return "Lineage cap reached. Prune a branch or start a new root before breeding.";
  }
  const parents = pinnedParents(comparison);
  if (!parents) return "Pin two available endpoints before breeding.";
  const [a, b] = parents;
  if (a.kind === "lineage" && b.kind === "lineage" && a.nodeId === b.nodeId) {
    return "A and B must name different retained nodes.";
  }
  const preflight = prepareEvolutionCrossover(
    crossoverParent(a),
    crossoverParent(b),
    { availableResourceIds: new Set([...meshIds(a), ...meshIds(b)]) },
  );
  return preflight.accepted
    ? null
    : `A and B cannot breed: ${preflight.refusal.detail}.`;
}

/** Which child of this pair is still free, by the ones that were kept: the
 * recent pairs are remembered, but an older one may have been forgotten. */
function nextRetainedOrdinal(
  lineage: EvolutionLineage,
  primary: SceneContentDigest,
  secondary: SceneContentDigest,
): number {
  let next = 0;
  for (const node of lineage.all()) {
    if (node.kind !== "crossover") continue;
    const [first, second] = node.geneticParents;
    const ordinal = node.profile.childOrdinal;
    if (
      first?.contentDigest === primary &&
      second?.contentDigest === secondary &&
      typeof ordinal === "number" &&
      Number.isSafeInteger(ordinal) &&
      ordinal >= 0
    ) {
      next = Math.max(next, ordinal + 1);
    }
  }
  return next;
}

/** Fix the pair and reserve its next child. */
export function planBreeding(
  lineage: EvolutionLineage,
  comparison: EvolutionComparisonSession,
  primarySlot: EvolutionComparisonSlot,
  ordinals: Map<string, number>,
): EvolutionBreeding | null {
  const parents = pinnedParents(comparison);
  const root = lineage.rootId === null ? null : lineage.node(lineage.rootId);
  if (!parents || !root) return null;
  const [primary, secondary] =
    primarySlot === "A" ? parents : [parents[1], parents[0]];
  const primaryDigest = contentDigest(primary);
  const secondaryDigest = contentDigest(secondary);
  const childOrdinal = reserveEvolutionCrossoverOrdinal(
    ordinals,
    primaryDigest,
    secondaryDigest,
    lineage.nodeCap,
    nextRetainedOrdinal(lineage, primaryDigest, secondaryDigest),
  );
  return {
    primarySlot,
    primary,
    secondary,
    childOrdinal,
    nodeSeed: deriveEvolutionSeed([
      "evolution-breed-session-v1",
      root.seed,
      primaryDigest,
      secondaryDigest,
      childOrdinal,
    ]),
  };
}

/** The first good child of the pair. `refuse` has the last word on each: a
 * sentence for the dialog that says why the child will not do, or null when it
 * will. */
export async function breedChild(
  { primary, secondary, nodeSeed, childOrdinal }: EvolutionBreeding,
  surfaceRequired: boolean,
  refuse?: (child: ImmutableSceneSnapshot) => Promise<string | null>,
): Promise<EvolutionCrossoverCandidateResult> {
  const children = evolutionCrossoverCandidates(
    crossoverParent(primary),
    crossoverParent(secondary),
    {
      algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
      nodeSeed,
      childOrdinal,
      surfaceRequired,
    },
    {
      availableResourceIds: new Set([
        ...meshIds(primary),
        ...meshIds(secondary),
      ]),
    },
  );
  let next = children.next();
  while (refuse && !next.done) {
    const why = await refuse(next.value.snapshot);
    if (why === null) break;
    next = children.next(why);
  }
  return next.done
    ? { accepted: false, rejection: next.value }
    : { accepted: true, candidate: next.value };
}

/** The parents as the family records them. */
export function lineageParents({
  primary,
  secondary,
}: EvolutionBreeding): readonly [
  LineageCrossoverParentInput,
  LineageCrossoverParentInput,
] {
  const parent = (
    endpoint: EvolutionComparisonEndpoint,
  ): LineageCrossoverParentInput =>
    endpoint.kind === "lineage"
      ? { kind: "lineage", nodeId: endpoint.nodeId }
      : { kind: "external", contentDigest: endpoint.contentDigest };
  return [parent(primary), parent(secondary)];
}

/** Why no child came of it, as the dialog says it. */
export function breedingFailure({
  rejection,
}: Exclude<
  EvolutionCrossoverCandidateResult,
  { readonly accepted: true }
>): string {
  if (rejection.reason === "attempts-exhausted") {
    // A good child that was turned down says more than one that came to
    // nothing: what turned it down can be switched off.
    for (const attempt of rejection.attempts) {
      if (attempt.reason === "refused-by-caller") return attempt.detail;
    }
  }
  return `Breed refused: ${obstacleOf(rejection)}.`;
}

function obstacleOf(rejection: EvolutionCrossoverCandidateRejection): string {
  if (rejection.reason === "preflight-refusal") return rejection.refusal.detail;
  const last = rejection.attempts.at(-1);
  switch (last?.reason) {
    case undefined:
      return "no child came out";
    case "kernel-refusal":
      return last.refusal.detail;
    case "quality-below-threshold":
      return "only loose dust came out";
    case "other-kind":
      return "the shape was lost every time";
    case "copy":
      return "A and B are so alike that every child was a copy of one of them";
    case "quality-error":
    case "refused-by-caller":
      return last.detail;
    case "surface-incompatible":
      return "Surface could draw none of the children";
  }
}

/** Whether the pair the breeding was planned for is still pinned. */
export function stillPinned(
  comparison: Parameters<typeof pinnedParents>[0],
  { primarySlot, primary, secondary }: EvolutionBreeding,
): boolean {
  const parents = pinnedParents(comparison);
  if (!parents) return false;
  const [a, b] =
    primarySlot === "A" ? [primary, secondary] : [secondary, primary];
  return (
    sameEvolutionEndpoint(parents[0], a) && sameEvolutionEndpoint(parents[1], b)
  );
}

/** Keep the child of the pair. Says what became of it, and gives its id when
 * it was kept. `keep` adds it to the family and holds its custom shapes. */
export function keepBred(
  lineage: EvolutionLineage,
  plan: EvolutionBreeding,
  bred: EvolutionCrossoverCandidateResult,
  keep: (
    child: Extract<
      EvolutionCrossoverCandidateResult,
      { accepted: true }
    >["candidate"],
    add: (input: {
      encodedScene: string;
      snapshot: SceneSnapshot;
      resourceIds: readonly CustomMeshAssetId[];
    }) => AddLineageNodeResult,
  ) => AddLineageNodeResult,
): { status: string; childId: string | null } {
  const { primarySlot, primary, secondary, nodeSeed } = plan;
  if (!bred.accepted) {
    return { status: breedingFailure(bred), childId: null };
  }
  const { candidate } = bred;
  let added: AddLineageNodeResult;
  try {
    added = keep(candidate, (input) =>
      lineage.addCrossover(
        lineageParents(plan),
        {
          ...input,
          seed: nodeSeed,
          profile: {
            algorithm: CROSSOVER_ALGORITHM_VERSION,
            ...candidate.profile,
          },
        },
        primary.kind === "external" && secondary.kind === "external"
          ? { navigationAnchorId: lineage.currentId! }
          : {},
      ),
    );
  } catch (error) {
    const why =
      error instanceof Error ? error.message : "invalid lineage state";
    return { status: `Breed was not retained: ${why}.`, childId: null };
  }
  if (!added.added) {
    return {
      status: `Breed was not retained: lineage ${added.reason.replaceAll("-", " ")} reached.`,
      childId: null,
    };
  }
  const other = primarySlot === "A" ? "B" : "A";
  return {
    status: `Created ${added.node.id} from ordered ${primarySlot}/${other} parents.`,
    childId: added.node.id,
  };
}
