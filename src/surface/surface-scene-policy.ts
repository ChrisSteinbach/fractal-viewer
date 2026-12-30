/** Decisions at the boundary between submitting a strip and showing a frame.
 * No driver calls here. A drained queue can owe a refill even when the next
 * frame callback has missed another presentation deadline. */
export function presentBetweenBatches(
  job: {
    inFlight: readonly unknown[];
    presentDue: number;
    refillOwed: boolean;
  },
  now: number,
): boolean {
  return job.inFlight.length === 0 && now >= job.presentDue && !job.refillOwed;
}

/** Planned pixels include submissions that have no result yet. An inherited
 * fence belongs to the previous picture and must not reduce this one's work. */
export function stripJobCoverage(job: {
  planner: { plannedPx: number; totalPx: number };
  inFlightPx: number;
  inheritedPx: number;
}): number {
  return (
    (job.planner.plannedPx - (job.inFlightPx - job.inheritedPx)) /
    Math.max(1, job.planner.totalPx)
  );
}

export function settleAction(
  result: { lost: boolean; done: boolean; present: boolean },
  frame: { readonly surfaceFirstRoundOpen: boolean },
): "lost" | "advance" | "present" | "wait" {
  if (result.lost) return "lost";
  if (result.done) return "advance";
  return result.present && !frame.surfaceFirstRoundOpen ? "present" : "wait";
}
