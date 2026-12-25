import { parseSurfaceQuery } from "./surface-query";

describe("the address bar's switches for Surface", () => {
  it("are all off in an ordinary address", () => {
    expect(parseSurfaceQuery("")).toEqual({
      webglOnly: false,
      computeForced: false,
      maxRays: null,
      latticeFade: undefined,
    });
  });

  it("choose the engine", () => {
    expect(parseSurfaceQuery("?surfacegl").webglOnly).toBe(true);
    expect(parseSurfaceQuery("?surfacecompute").computeForced).toBe(true);
  });

  it("limit a frame's rays to a number above zero", () => {
    const limit = (value: string) =>
      parseSurfaceQuery(`?surfacemaxrays=${value}`).maxRays;
    expect(limit("250000")).toBe(250_000);
    expect(["0", "-5", "many", "", "9".repeat(400)].map(limit)).toEqual(
      Array(5).fill(null),
    );
  });

  it("move the lattice's fade only with both of its ends in order", () => {
    const fade = (outer: string, from: string) =>
      parseSurfaceQuery(`?latticewindow=${outer}&latticefade=${from}`)
        .latticeFade;
    expect(fade("40", "25")).toEqual({
      outerRadiusMult: 40,
      fadeStartRadiusMult: 25,
    });
    expect(fade("25", "40")).toBeUndefined();
    expect(fade("0.5", "0")).toBeUndefined();
    expect(fade("Infinity", "3")).toBeUndefined();
    expect(fade("40", "near")).toBeUndefined();
    expect(parseSurfaceQuery("?latticewindow=40").latticeFade).toBeUndefined();
  });
});
