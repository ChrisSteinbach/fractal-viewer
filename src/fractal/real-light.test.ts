import {
  REAL_LIGHT_BOUNCES_LAMPS,
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_SUN,
  realLightFloodSteps,
  realLightGloss,
  realLightGrid,
  resolveRealLightRig,
  surfaceExposureStops,
} from "./real-light";
import { DEFAULT_SURFACE_LIGHTING } from "./surface-lighting";

describe("what lights a scene", () => {
  it("gives a scene without lamps the sun from its own light direction, and a sky", () => {
    const rig = resolveRealLightRig([0, 3, 4], undefined);

    expect(rig.sunDir).toEqual([0, 0.6, 0.8]);
    expect(rig.sun).toEqual(REAL_LIGHT_SUN);
    expect(rig.sky).toBe(true);
    expect(rig.lamps).toEqual([]);
  });

  it("lights a scene that has lamps with those alone", () => {
    const rig = resolveRealLightRig([0, 1, 0], DEFAULT_SURFACE_LIGHTING);

    expect(rig.lamps).toBe(DEFAULT_SURFACE_LIGHTING.lights);
    expect([rig.sun, rig.zenith, rig.horizon, rig.nadir].flat()).toEqual(
      Array(12).fill(0),
    );
    expect(rig.sky).toBe(false);
    expect(rig.bounces).toBe(REAL_LIGHT_BOUNCES_LAMPS);
  });

  it("reads a rig without lamps as an overcast sky, not as darkness", () => {
    const rig = resolveRealLightRig([0, 1, 0], {
      ...DEFAULT_SURFACE_LIGHTING,
      lights: [],
    });

    expect(rig.sun).toEqual([0, 0, 0]);
    expect(Math.min(...rig.zenith, ...rig.horizon)).toBeGreaterThan(0);
    expect(rig.sky).toBe(true);
  });
});

describe("how rough a finish is under real light", () => {
  const roughness = (shininess: number, metalness: number): number =>
    Math.sqrt(realLightGloss(shininess, metalness));

  it("is nearly polished for the Metal finish, and soft for a plain one", () => {
    expect(roughness(24, 1)).toBeCloseTo(0.3, 2);
    expect(roughness(32, 0)).toBeCloseTo(0.49, 2);
  });

  it("falls as a metal's highlight gets tighter, down to nearly polished", () => {
    const row = [1, 4, 12, 24, 96, 256].map((shine) => roughness(shine, 1));

    expect(row).toEqual([...row].sort((a, b) => b - a));
    expect(new Set(row.slice(0, 4)).size).toBe(4);
    expect(row.slice(4)).toEqual([0.3, 0.3]);
  });
});

describe("the camera exposure under real light", () => {
  const lighting = DEFAULT_SURFACE_LIGHTING;

  it.each([
    ["the sun at its designed strength", { realLight: {} }, 0],
    ["the sun, as set", { realLight: { exposure: -0.5 } }, -0.5],
    ["lamps that never set one", { realLight: {}, lighting }, 1],
    [
      "lamps, by their own setting",
      {
        realLight: { exposure: 4 },
        lighting: { ...lighting, exposure: 1.8 },
      },
      1.8,
    ],
  ])("develops %s", (_, surface, stops) => {
    expect(surfaceExposureStops(surface)).toBe(stops);
  });

  it("leaves a scene its classic look where real light cannot run", () => {
    expect(surfaceExposureStops({ realLight: {} }, false)).toBeUndefined();
    expect(
      surfaceExposureStops(
        { realLight: {}, lighting: { ...lighting, exposure: 1.8 } },
        false,
      ),
    ).toBe(1.8);
  });
});

describe("the grid of the copy", () => {
  it("spends its cells on the longest side and keeps every margin", () => {
    const grid = realLightGrid([-1, -2, 0], [1, 2, 0.5]);
    const margin = 2 * REAL_LIGHT_MARGIN_CELLS;

    expect(Math.max(...grid.dim)).toBe(REAL_LIGHT_CELLS);
    expect(grid.h).toBeCloseTo(4 / (REAL_LIGHT_CELLS - margin), 12);
    [2, 4, 0.5].forEach((side, a) => {
      expect(grid.dim[a] * grid.h).toBeGreaterThanOrEqual(
        side + margin * grid.h - 1e-9,
      );
    });
  });

  it("puts the box in its middle", () => {
    const grid = realLightGrid([3, 0, 0], [4, 0.3, 0.1], 32);
    [3.5, 0.15, 0.05].forEach((middle, a) => {
      expect(grid.lo[a] + (grid.dim[a] * grid.h) / 2).toBeCloseTo(middle, 12);
    });
  });

  it("floods from half the grid down to neighbors", () => {
    expect(realLightFloodSteps([224, 40, 8])).toEqual([
      128, 64, 32, 16, 8, 4, 2, 1,
    ]);
    expect(realLightFloodSteps([8, 8, 8])).toEqual([4, 2, 1]);
  });
});
