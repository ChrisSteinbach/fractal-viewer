import { clipRate, fixedClipRate } from "./clip-rate";

describe("clipRate", () => {
  it("is what the slider can have, whatever the page says", () => {
    expect([-1, 0, 1, 24.4, 24.6, 60, 1000].map(clipRate)).toEqual([
      1, 1, 1, 24, 25, 60, 60,
    ]);
  });
});

describe("the rate that the page's address asks for", () => {
  it("is one that the slider could have", () => {
    expect(["1", "2", "60"].map(fixedClipRate)).toEqual([1, 2, 60]);
  });

  it("is none if there is no rate in it", () => {
    for (const raw of [null, "", "abc", "0", "61", "-2"])
      expect(fixedClipRate(raw)).toBeNull();
  });
});
