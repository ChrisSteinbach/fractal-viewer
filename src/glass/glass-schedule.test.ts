import {
  nextGlassPicture,
  nextGlassRung,
  type GlassWork,
} from "./glass-schedule";

const still: GlassWork = {
  current: true,
  finished: false,
  restedMs: 1000,
  previews: true,
  started: true,
};

describe("which picture rounded Glass draws next", () => {
  it("draws a quick one for every new view, and the finished one at rest", () => {
    const moved = { ...still, current: false, restedMs: 0 };
    expect(nextGlassPicture(moved)).toBe("quick");
    expect(nextGlassPicture({ ...still, restedMs: 100 })).toBeNull();
    expect(nextGlassPicture(still)).toBe("finished");
    expect(nextGlassPicture({ ...still, finished: true })).toBeNull();
  });

  it("holds the last picture while the view moves without Quick previews", () => {
    const moved = { ...still, previews: false, current: false, restedMs: 0 };
    expect(nextGlassPicture(moved)).toBeNull();
    expect(nextGlassPicture({ ...moved, restedMs: 200 })).toBe("finished");
  });

  it("opens with a quick picture even without Quick previews", () => {
    expect(
      nextGlassPicture({
        current: false,
        finished: false,
        restedMs: 0,
        previews: false,
        started: false,
      }),
    ).toBe("quick");
  });

  it("makes quick pictures coarser while they lag, and finer while there is time", () => {
    expect(nextGlassRung(1, 60)).toBe(2);
    expect(nextGlassRung(2, 30)).toBe(2);
    expect(nextGlassRung(2, 10)).toBe(1);
    expect(nextGlassRung(4, 500)).toBe(4);
    expect(nextGlassRung(1, 1)).toBe(1);
  });
});
