import { compactGlass, glassTint, resolveGlass } from "./glass-settings";

describe("glass settings", () => {
  it("tints Colored by its strength and leaves Clear alone", () => {
    expect(glassTint({ look: "colored" })).toBeCloseTo(2.2);
    expect(glassTint({ look: "colored", colorStrength: 35 })).toBeCloseTo(1.1);
    expect(glassTint({ look: "clear", colorStrength: 100 })).toBe(0);
  });

  it("stores only a non-default color source", () => {
    expect(compactGlass({ colorSource: "height" })).toEqual({
      colorSource: "height",
    });
    expect(compactGlass({ colorSource: "radius" })).toEqual({
      colorSource: "radius",
    });
    expect(compactGlass({ colorSource: "transform" })).toBeUndefined();
    expect(compactGlass({ colorSource: "position" })).toBeUndefined();
  });

  it("stores only a number of samples that is offered, and not the usual one", () => {
    expect(compactGlass({ samples: 128 })).toEqual({ samples: 128 });
    expect(compactGlass({ samples: 64 })).toBeUndefined();
    // Halfway between two by how many times more: 90 is 1.41 × 64.
    expect(compactGlass({ samples: 92 })).toEqual({ samples: 128 });
    expect(compactGlass({ samples: 89 })).toBeUndefined();
    expect(compactGlass({ samples: 1e9 })).toEqual({ samples: 256 });
    expect(compactGlass({ samples: -5 })).toEqual({ samples: 16 });
    for (const samples of ["128", NaN, Infinity, null])
      expect(compactGlass({ samples })).toBeUndefined();
    expect(resolveGlass({}).samples).toBe(64);
  });

  it("stores an orbit source under Surface's name", () => {
    for (const colorSource of ["palette", "rings", "sheets"] as const)
      expect(compactGlass({ colorSource })).toEqual({ colorSource });
  });
});
