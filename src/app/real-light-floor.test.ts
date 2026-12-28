import { sharedFloor } from "./real-light-floor";
import { floorHeight, type RealLightFloor } from "./real-light-view";

describe("the floor of a faded shape", () => {
  // A foot at -1 that is faded, and a body at 0.
  const under = (opacity: number): number =>
    sharedFloor([
      { weight: opacity, y: -1 },
      { weight: 1 - opacity, y: 0 },
    ]);

  it("lies under a piece that is only a third there", () => {
    expect(under(1)).toBe(-1);
    expect(under(0.33)).toBe(-1);
  });

  it("comes up without a jump as the piece fades away", () => {
    expect(under(0)).toBe(0);
    for (let opacity = 0; opacity < 1; opacity += 0.01) {
      const step = under(opacity) - under(opacity + 0.01);
      expect(step).toBeGreaterThanOrEqual(-1e-9);
      expect(step).toBeLessThan(0.05);
    }
  });

  it("does not depend on which shape is named first", () => {
    const floors = [
      { weight: 0.1, y: -2 },
      { weight: 0.2, y: -1 },
      { weight: 0.7, y: 0 },
    ];
    expect(sharedFloor([...floors].reverse())).toBe(sharedFloor(floors));
    expect(sharedFloor(floors)).toBeCloseTo((0.1 * -2 + 0.15 * -1) / 0.25, 9);
  });
});

describe("the floor between ordinary and real light", () => {
  const floor: RealLightFloor = {
    fadeStart: 1,
    fadeEnd: 2,
    center: [0, 0],
    glow: 0,
    key: "",
  };
  const at = (share: number): number | null =>
    floorHeight({ ...floor, rising: { from: -1.4, share } }, { floorY: -1 });

  it("starts where ordinary light has it and ends under the shape", () => {
    expect(at(0)).toBeCloseTo(-1.4, 9);
    expect(at(0.5)).toBeCloseTo(-1.2, 9);
    expect(at(1)).toBeCloseTo(-1, 9);
    expect(floorHeight(floor, { floorY: -1 })).toBe(-1);
  });
});
