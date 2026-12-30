import { settleAction } from "./surface-scene-policy";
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
