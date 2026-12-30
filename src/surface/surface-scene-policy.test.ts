import {
  presentBetweenBatches,
  stripJobCoverage,
  settleAction,
} from "./surface-scene-policy";
it("a late tick after a presentation must refill even past another deadline", () => {
  const job = { inFlight: [], presentDue: 200, refillOwed: true };
  expect(presentBetweenBatches(job, 1000)).toBe(false);
});
it("a present waits for the last submitted batch to retire", () => {
  const job = { inFlight: [1], presentDue: 200, refillOwed: false };
  expect(presentBetweenBatches(job, 200)).toBe(false);
  job.inFlight.pop();
  expect(presentBetweenBatches(job, 200)).toBe(true);
});
it("a capture has no presentation gap", () => {
  expect(
    presentBetweenBatches(
      { inFlight: [], presentDue: Infinity, refillOwed: false },
      1e6,
    ),
  ).toBe(false);
});
it("coverage discounts only this job's own unretired submissions", () => {
  expect(
    stripJobCoverage({
      planner: { plannedPx: 60, totalPx: 100 },
      inFlightPx: 80,
      inheritedPx: 70,
    }),
  ).toBe(0.5);
});
it("context loss overrides a nominally complete pass", () => {
  expect(
    settleAction(
      { lost: true, done: true, present: true },
      { surfaceFirstRoundOpen: false },
    ),
  ).toBe("lost");
});
it("a faded scene keeps its preview until the first full round", () => {
  const gap = { lost: false, done: false, present: true };
  expect(settleAction(gap, { surfaceFirstRoundOpen: true })).toBe("wait");
  expect(settleAction(gap, { surfaceFirstRoundOpen: false })).toBe("present");
});
it("a completed pass advances even while the first faded round is open", () => {
  expect(
    settleAction(
      { lost: false, done: true, present: false },
      { surfaceFirstRoundOpen: true },
    ),
  ).toBe("advance");
});
