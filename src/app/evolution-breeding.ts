/**
 * Breeding from the two scenes pinned as A and B: whether they can, which
 * child of theirs comes next, and how it is kept in the family.
 *
 * What a child inherits is decided in evolution-crossover.ts and its quality
 * in evolution-crossover-candidate.ts; this module is the way from a pin to
 * those two and back.
 */
import type { CustomMeshAssetId } from "../fractal/mesh-shapes";
import type {
  EvolutionComparisonEndpoint,
  EvolutionComparisonSession,
  EvolutionComparisonSlot,
} from "./evolution-comparison";
import {
  CROSSOVER_ALGORITHM_VERSION,
  prepareEvolutionCrossover,
  type EvolutionCrossoverParentInput,
} from "./evolution-crossover";
import type { SceneContentDigest } from "./evolution-identity";
import {
  createEvolutionCrossoverCandidate,
  type EvolutionCrossoverCandidateResult,
} from "./evolution-crossover-candidate";
import { reserveEvolutionCrossoverOrdinal } from "./evolution-generation";
import type {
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
    : `These endpoints cannot breed: ${preflight.refusal.detail}.`;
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

export function breedChild(
  { primary, secondary, nodeSeed, childOrdinal }: EvolutionBreeding,
  surfaceRequired: boolean,
): EvolutionCrossoverCandidateResult {
  return createEvolutionCrossoverCandidate(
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

/** What stood in the way of a child, in the dialog's words. */
export function breedingFailure(
  result: Exclude<
    EvolutionCrossoverCandidateResult,
    { readonly accepted: true }
  >,
): string {
  if (result.rejection.reason === "preflight-refusal") {
    return result.rejection.refusal.detail;
  }
  const last = result.rejection.attempts.at(-1);
  if (!last) return "no child came out";
  switch (last.reason) {
    case "kernel-refusal":
      return last.refusal.detail;
    case "quality-below-threshold":
      return "only loose dust came out";
    case "other-kind":
      return "the shape was lost every time";
    case "copy":
      return "A and B are so alike that every child was a copy of one of them";
    case "quality-error":
      return last.detail;
    case "surface-incompatible":
      return "Surface could draw none of the children";
  }
}
