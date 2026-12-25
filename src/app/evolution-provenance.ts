/** How a retained scene was made: the record each node of the family carries,
 * by which breeding also knows which maps of two relatives belong together. */
import type { EvolutionMutationCandidateResult } from "./evolution-candidate";
import type { EvolutionTopologyV1 } from "./evolution-crossover";
import type { LineageNode, LineageProfile } from "./evolution-lineage";

/** A root's maps get names of their own. `token` has to be new: two roots are
 * no relatives, however alike they are. */
export function rootProvenance(
  token: string,
  transformCount: number,
): LineageProfile {
  return {
    algorithm: "evolution-root-v1",
    topologyToken: token,
    topologySlotKeys: Array.from(
      { length: transformCount },
      (_, index) => `${token}:slot:${String(index)}`,
    ),
  };
}

/** A variation keeps its parent's names, map by map. */
export function mutationProvenance(
  parent: LineageNode,
  { candidate }: EvolutionMutationCandidateResult & { accepted: true },
): LineageProfile {
  const topology = evolutionTopology(parent);
  return {
    algorithm: "seeded-mutation-v1",
    algorithmVersion: candidate.algorithmVersion,
    mutationNodeSeed: candidate.nodeSeed,
    childOrdinal: candidate.childOrdinal,
    wildcard: candidate.profile.wildcard,
    lockedDomains: [...candidate.profile.lockedDomains],
    qualityProbeVersion: candidate.quality.probeVersion,
    qualityScores: [...candidate.quality.scores],
    topologyToken: topology.token,
    topologySlotKeys: topology.slotKeys,
  };
}

/** The names of a retained scene's maps. */
export function evolutionTopology(node: LineageNode): EvolutionTopologyV1 {
  const token = node.profile.topologyToken;
  const keys = node.profile.topologySlotKeys;
  if (
    typeof token !== "string" ||
    !Array.isArray(keys) ||
    keys.some((key) => typeof key !== "string") ||
    keys.length !== node.snapshot.transforms.length ||
    new Set(keys).size !== keys.length
  ) {
    throw new Error("Lineage topology metadata is invalid");
  }
  return { version: 1, token, slotKeys: [...(keys as readonly string[])] };
}
