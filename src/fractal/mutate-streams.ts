import type {
  SeededMutationAlgorithmVersion,
  MutationDomain,
} from "./mutate-system";
import type { MutationNeeds } from "./mutation-needs";
import { mulberry32 } from "./rng";
import type { Rng } from "./rng";
import type { Transform } from "./types";

/**
 * The seeded draw sequence: one stream per node, child, attempt, domain and
 * map. The hash and the stream names are part of the versioned algorithm.
 */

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
