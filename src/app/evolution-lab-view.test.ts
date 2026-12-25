import { emptyTileReason, type EmptyTileRefusal } from "./evolution-lab-view";

describe("what an empty tile says", () => {
  it.each<[EmptyTileRefusal[], RegExp]>([
    [["copy", "quality-below-threshold"], /^Only loose dust/],
    [["quality-below-threshold", "other-kind"], /^The shape was lost/],
    [["surface-incompatible", "copy"], /^Surface can draw none/],
    [["no-morph", "copy", "surface-incompatible", "copy"], /morphs from/],
  ])("after %j: %s", (refusals, said) => {
    expect(emptyTileReason(refusals, false)).toMatch(said);
  });
});
