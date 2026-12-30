import {
  REAL_LIGHT_BOUNCES_LAMPS,
  REAL_LIGHT_CELLS,
  REAL_LIGHT_LENS_BLUR,
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_SUN,
  realLightBlur,
  realLightFloodSteps,
  realLightGloss,
  realLightGrid,
  realLightLensBlur,
  realLightLensOpen,
  resolveRealLightRig,
  surfaceExposureStops,
} from "./real-light";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import type { Vec3 } from "../shape/vec";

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

describe("the lens", () => {
  const ahead: Vec3 = [0, 0, -1];
  /** A picture so many pixels high, always of the same view. */
  const picture = (height: number) => ({ height, pixelAngle: 0.8 / height });

  it("is there with Depth of Field, and as strong as the scene has it", () => {
    const depthOfField = true;

    expect(realLightLensBlur({ depthOfField: false })).toBe(0);
    expect(realLightLensBlur({ depthOfField })).toBe(REAL_LIGHT_LENS_BLUR);
    expect(realLightLensBlur({ depthOfField, realLight: {} })).toBe(
      REAL_LIGHT_LENS_BLUR,
    );
    expect(realLightLensBlur({ depthOfField, realLight: { blur: 0 } })).toBe(0);
  });

  it("closes bit by bit as the camera flies past the sharp place", () => {
    const way = Array.from({ length: 101 }, (_, i) =>
      realLightLensOpen(Math.cos((Math.PI * i) / 100)),
    );

    expect(way[0]).toBe(1);
    expect(way[50]).toBeCloseTo(0, 12);
    expect(way.slice(51)).toEqual(Array(50).fill(0));
    way.slice(1).forEach((open, i) => {
      expect(way[i] - open).toBeGreaterThanOrEqual(0);
      expect(way[i] - open).toBeLessThan(0.17);
    });
    // Wide open for all that a picture 120 degrees across can show.
    expect(realLightLensOpen(Math.cos(Math.PI / 3))).toBe(1);
  });

  it("is as wide in the scene for a small picture as for a large one", () => {
    const of = { ahead, focus: 3, blur: 0.02 };
    const small = realLightBlur(of, picture(400), 32)!;
    const large = realLightBlur(of, picture(4000), 32)!;

    expect(large.radius).toBeCloseTo(small.radius, 12);
    expect(large.far).toBeCloseTo(10 * small.far, 12);
    expect(large.largest).toBeCloseTo(10 * small.largest, 12);
  });

  it("leaves less to each camera position the more there are", () => {
    const blurs = [1, 8, 32].map((views) =>
      realLightBlur({ ahead, focus: 3, blur: 0.02 }, picture(1000), views)!,
    );

    expect(blurs.map(({ spread }) => spread)).toEqual([
      1,
      1.6 / Math.sqrt(8),
      1.6 / Math.sqrt(32),
    ]);
    // A single one looks through its middle and has all of the blur to do.
    expect(blurs[0].radius).toBe(0);
    expect(blurs[1].radius).toBeGreaterThan(0);
    expect(blurs[2].radius).toBe(blurs[1].radius);
  });

  it("is none without blur, or where the sharp plane is behind the camera", () => {
    const lens = { ahead, focus: 3, blur: 0.02 };

    expect(realLightBlur({ ...lens, blur: 0 }, picture(400), 8)).toBeNull();
    expect(realLightBlur({ ...lens, focus: 0 }, picture(400), 8)).toBeNull();
    expect(realLightBlur({ ...lens, focus: -2 }, picture(400), 8)).toBeNull();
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
