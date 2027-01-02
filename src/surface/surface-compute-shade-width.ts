import {
  SURFACE_COMPUTE_SHADE_COST_PIVOT,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
  type ShadeWidthTrial,
} from "./surface-compute-batches";

/** Compare filled hit batches on the same frame and grow only while a wider
 * batch takes meaningfully less time per hit. A trial spends at most half
 * the dispatch ceiling assuming work grows linearly from the last batch. */
export function nextShadeWidthTrial(
  previous: ShadeWidthTrial | undefined,
  hits: number,
  wanted: number,
  workMs: number,
  ceilingMs: number,
): ShadeWidthTrial | undefined {
  if (!Number.isFinite(workMs) || workMs <= 0) return previous;
  if (workMs * 2 >= ceilingMs) return undefined;
  if (hits < wanted || hits < SURFACE_COMPUTE_SHADE_COST_PIVOT) return previous;

  if (previous) {
    if (
      hits < previous.wanted - (SURFACE_COMPUTE_WORKGROUP_SIZE - 1) ||
      hits <= previous.hits
    ) {
      return previous;
    }
    if (workMs / hits >= (0.9 * previous.workMs) / previous.hits) {
      return { ...previous, wanted: previous.hits };
    }
  }

  const width = Math.min(1.5 * hits, (hits * ceilingMs) / (2 * workMs));
  const next =
    Math.floor(width / SURFACE_COMPUTE_WORKGROUP_SIZE) *
    SURFACE_COMPUTE_WORKGROUP_SIZE;
  return { hits, workMs, wanted: Math.max(hits, next) };
}
