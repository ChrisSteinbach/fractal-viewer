import {
  REAL_LIGHT_OVER_CELLS,
  REAL_LIGHT_UNDER_CELLS,
  resolveRealLightRig,
  type RealLightRig,
} from "./real-light";
import {
  floodRealLight,
  makeRealLightCopy,
  realLightAt,
  realLightPass,
  realLightPathsOf,
  scanRealLight,
  traceRealLight,
  type RealLightMaterial,
  type RealLightScene,
  type RealLightSolid,
} from "./real-light-reference";
import { mulberry32 } from "../shape/rng";
import type { Vec3 } from "../shape/vec";

const sum = (v: Vec3): number => v[0] + v[1] + v[2];
const matte = (color: number): RealLightMaterial => ({
  color: [color, color, color],
  f0: [0, 0, 0],
  a: 1,
  metal: 0,
});
/** The 8-bit sRGB step nearest a linear reflectance, and what it is. */
const painted = (linear: number): { srgb: number; linear: number } => {
  const srgb = Math.round(linear ** (1 / 2.2) * 255) / 255;
  return { srgb, linear: srgb ** 2.2 };
};

/** A shape from its distance alone, in one color. */
const solid = (
  distance: RealLightSolid["distance"],
  color = painted(0.5).srgb,
): RealLightSolid => ({
  distance,
  look: () => [color, color, color, 0],
  leaps: false,
});
const ball = solid((p) => Math.hypot(...p) - 1);
/** A thick wall around an empty ball of radius 1. */
const hollow = solid((p) => Math.abs(Math.hypot(...p) - 1.15) - 0.15);

const DARK: RealLightRig = {
  sunDir: [0, 1, 0],
  sun: [0, 0, 0],
  sunCos: 1,
  zenith: [0, 0, 0],
  horizon: [0, 0, 0],
  nadir: [0, 0, 0],
  sky: false,
  lamps: [],
  bounces: 5,
};
const GLOW: RealLightRig = {
  ...DARK,
  zenith: [1, 1, 1],
  horizon: [1, 1, 1],
  nadir: [1, 1, 1],
};

function scene(
  shape: RealLightSolid,
  rig: RealLightRig,
  radius: number,
  cells = 48,
): RealLightScene {
  const scan = scanRealLight(shape, [0, 0, 0], radius, cells);
  return {
    levels: [makeRealLightCopy(shape, scan, scan.grid!)],
    solid: shape,
    rig,
    floor: null,
    radius,
  };
}

describe("the copy of a shape", () => {
  it("finds the shape's own box inside a ball that is much too large", () => {
    const { grid, h } = scanRealLight(ball, [0.3, 0, 0], 4, 40);
    for (let a = 0; a < 3; a++) {
      const margin = 4 * grid!.h;
      expect(grid!.lo[a] + margin).toBeLessThanOrEqual(-1);
      expect(grid!.lo[a] + margin).toBeGreaterThan(-1 - 2 * h);
    }
  });

  it("has nothing to copy where there is no shape", () => {
    expect(scanRealLight(ball, [9, 0, 0], 2).grid).toBeNull();
  });

  it("floods every cell with its nearest seed", () => {
    const dim: [number, number, number] = [17, 12, 9];
    const rng = mulberry32(3);
    const seeds = new Uint32Array(17 * 12 * 9).fill(0xffffffff);
    const cells: number[][] = [];
    for (let i = 0; i < 25; i++) {
      const [x, y, z] = dim.map((n) => Math.floor(rng() * n));
      seeds[(z * 12 + y) * 17 + x] = x | (y << 10) | (z << 20);
      cells.push([x, y, z]);
    }

    const nearest = floodRealLight(dim, seeds);

    let wrong = 0;
    nearest.forEach((s, at) => {
      const p = [at % 17, Math.floor(at / 17) % 12, Math.floor(at / 17 / 12)];
      const away = (c: number[]): number =>
        Math.hypot(...c.map((v, a) => v - p[a]));
      const found = away([s & 1023, (s >>> 10) & 1023, (s >>> 20) & 1023]);
      if (found > Math.min(...cells.map(away)) + 1e-9) wrong++;
    });
    // Jump flooding is known to miss a cell now and then.
    expect(wrong / nearest.length).toBeLessThan(0.01);
  });

  it.each([
    ["a true distance", 1, false],
    ["an estimate that falls far short", 0.3, true],
  ])("holds distances good to a cell, from %s", (_, share, leaps) => {
    const shape = {
      ...solid((p) => share * (Math.hypot(...p) - 1)),
      leaps,
    };
    const [{ lo, h, dim, distance }] = scene(shape, DARK, 1.4).levels;
    let low = 0;
    let high = 0;
    distance.forEach((d, at) => {
      const p = [
        at % dim[0],
        Math.floor(at / dim[0]) % dim[1],
        Math.floor(at / dim[0] / dim[1]),
      ].map((c, a) => lo[a] + (c + 0.5) * h);
      const off = d - Math.max(Math.hypot(...p) - 1, 0) / h;
      low = Math.min(low, off);
      high = Math.max(high, off);
    });
    // A seed cell's middle may lie a further 0.87 cells off the surface.
    expect(low).toBeGreaterThan(-REAL_LIGHT_UNDER_CELLS - 0.9);
    expect(high).toBeLessThan(REAL_LIGHT_OVER_CELLS + 0.9);
  });
});

describe("a light ray", () => {
  const lit = scene(ball, DARK, 1.4);

  it("stops at the shape and passes beside it", () => {
    const hit = traceRealLight(lit, [3, 0, 0], [-1, 0, 0], 1e9);
    expect(hit.t).toBeCloseTo(2, 1);
    expect(traceRealLight(lit, [3, 0, 1.2], [-1, 0, 0], 1e9).t).toBe(-1);
    expect(traceRealLight(lit, [3, 0, 0], [-1, 0, 0], 1.5).t).toBe(-1);
  });

  it("leaves the surface it starts on", () => {
    const { h } = lit.levels[0];
    const start: Vec3 = [1 + 0.6 * h, 0, 0];
    expect(traceRealLight(lit, start, [1, 0, 0], 1e9).t).toBe(-1);
    expect(traceRealLight(lit, start, [0.2, 0.98, 0], 1e9).t).toBe(-1);
  });

  it("goes on through the whole shape's copy past the end of a finer one", () => {
    const pair = solid((p) =>
      Math.min(Math.hypot(...p) - 1, Math.hypot(p[0] - 1.6, p[1], p[2]) - 0.05),
    );
    const scan = scanRealLight(pair, [0, 0, 0], 2, 48);
    const whole = makeRealLightCopy(pair, scan, scan.grid!);
    const fine = makeRealLightCopy(pair, scan, {
      lo: [1.4, -0.2, -0.2],
      h: 0.02,
      dim: [20, 20, 20],
    });
    const levels = { levels: [whole, fine], solid: pair };

    const across = traceRealLight(levels, [1.7, 0.1, 0], [-1, 0, 0], 1e9);
    expect(across.level).toBe(0);
    expect(across.t).toBeCloseTo(1.7 - Math.sqrt(0.99), 1);
    const near = traceRealLight(levels, [1.7, 0, 0], [-1, 0, 0], 1e9);
    expect(near.level).toBe(1);
    expect(near.t).toBeCloseTo(0.05, 1);
  });
});

describe("the light on a surface", () => {
  const up: Vec3 = [0, 1, 0];

  it("is its reflectance times a sky that is the same all around", () => {
    const lit = scene(ball, GLOW, 1.4);
    for (const p of [up, [0.6, 0, 0.8], [0, -1, 0]] as Vec3[]) {
      const point = { p, n: p, v: p, material: matte(0.4) };
      expect(realLightAt(lit, point, 5, 0, 64)[0]).toBeCloseTo(0.4, 6);
    }
  });

  it("never adds energy at a polished surface", () => {
    const lit = scene(ball, GLOW, 1.4);
    const v: Vec3 = [0.6, 0.8, 0];
    const material: RealLightMaterial = {
      color: [1, 1, 1],
      f0: [0.04, 0.04, 0.04],
      a: 0.1,
      metal: 0,
    };
    const point = { p: up, n: up, v, material };
    const [seen] = realLightAt(lit, point, 5, 0, 4000);
    expect(seen).toBeLessThan(1.02);
    // The model drops what a coat turns back at grazing angles.
    expect(seen).toBeGreaterThan(0.85);
  }, 20_000);

  it("is all of it at a white metal, however rough and from any side", () => {
    const lit = scene(ball, GLOW, 1.4);
    for (const a of [0.1, 0.25, 0.5, 0.8])
      for (const slant of [0.2, 0.6, 1]) {
        const v: Vec3 = [Math.sqrt(1 - slant * slant), slant, 0];
        const white: Vec3 = [1, 1, 1];
        const material = { color: white, f0: white, a, metal: 1 };
        const point = { p: up, n: up, v, material };
        const [seen] = realLightAt(lit, point, 5, 0, 1500);
        expect(Math.abs(seen - 1), `${a} at ${slant}`).toBeLessThan(0.03);
      }
  }, 20_000);

  it("is the sun's, by its height, on a sunlit side only", () => {
    const rig = {
      ...resolveRealLightRig([0, 1, 1], undefined),
      zenith: [0, 0, 0] as Vec3,
      horizon: [0, 0, 0] as Vec3,
      nadir: [0, 0, 0] as Vec3,
      bounces: 0,
    };
    const lit = scene(ball, rig, 1.4);
    const at = (p: Vec3): number =>
      realLightAt(lit, { p, n: p, v: p, material: matte(0.5) }, 5, 0, 200)[0];

    expect(at(up)).toBeCloseTo((0.5 / Math.PI) * Math.SQRT1_2 * rig.sun[0], 2);
    expect(at([0, -1, 0])).toBe(0);
    expect(at([0, 0, -1])).toBe(0);
  });

  it("falls off with the square of a lamp's distance", () => {
    const lamp = {
      position: [0, 3, 0] as Vec3,
      normal: [0, -2, 0] as Vec3,
      color: [1, 1, 1] as Vec3,
      radius: 0.01,
      intensity: 10,
    };
    const lit = scene(ball, { ...DARK, lamps: [lamp], bounces: 0 }, 1.4);
    const point = { p: up, n: up, v: up, material: matte(0.5), lift: 0 };
    expect(realLightAt(lit, point, 5, 0, 50)[0]).toBeCloseTo(
      (0.5 / Math.PI) * (10 / (Math.PI * 2 ** 2)),
      3,
    );
  });

  it("adds up over the bounces as inside a hollow white ball", () => {
    // Whatever a ball's inside sends out lands evenly all over it, so the
    // light behind the lamp has a formula.
    const wall = painted(0.6);
    const lamp = {
      position: [0, 0, 0] as Vec3,
      normal: [1, 0, 0] as Vec3,
      color: [1, 1, 1] as Vec3,
      radius: 0.05,
      intensity: 10,
    };
    const bounces = 6;
    const lit = scene(
      { ...hollow, look: () => [wall.srgb, wall.srgb, wall.srgb, 0] },
      { ...DARK, lamps: [lamp], bounces },
      1.4,
      72,
    );
    const inward: Vec3 = [1, 0, 0];
    const got = realLightAt(
      lit,
      { p: [-1, 0, 0], n: inward, v: inward, material: matte(wall.linear) },
      5,
      0,
      6000,
    );
    let series = 0;
    for (let k = 0; k < bounces; k++) series += wall.linear ** k;
    const evenly = (wall.linear * lamp.intensity * series) / (4 * Math.PI);
    expect(sum(got) / 3 / ((wall.linear / Math.PI) * evenly)).toBeCloseTo(1, 1);
  }, 20_000);

  it("differs from path to path only where it comes from uneven places", () => {
    const pass = { had: 0, straight: 16, paths: 64 };
    const point = { p: up, n: up, v: up, material: matte(0.4) };
    const grain = (rig: RealLightRig): number =>
      realLightPass(scene(ball, rig, 1.4), point, 5, pass).grain;
    expect(grain(GLOW)).toBeCloseTo(0, 6);
    expect(grain({ ...GLOW, zenith: [4, 4, 4] })).toBeGreaterThan(0.02);
  });

  it("takes more paths in a tile the grainier that was so far", () => {
    const paths = (grain: number, pass: number): number =>
      realLightPathsOf(grain, { pass, passes: 16, least: 32 });
    expect(paths(0, 0)).toBe(32);
    expect(paths(0.1, 1)).toBe(32);
    // Twice the grain in twice the passes is the same grain.
    expect(paths(0.8, 1)).toBeGreaterThan(50);
    expect(paths(1.6, 2)).toBe(paths(0.8, 1));
    expect(paths(100, 1)).toBe(128);
  });

  it("comes back up from a floor", () => {
    const lit: RealLightScene = {
      ...scene(ball, GLOW, 1.4),
      floor: {
        y: -1.5,
        fadeStart: 40,
        fadeEnd: 50,
        center: [0, 0],
        color: [0, 0, 0],
        glow: 0,
      },
    };
    const under = { p: [0, -1, 0] as Vec3, n: [0, -1, 0] as Vec3 };
    const at = (color: Vec3): number =>
      realLightAt(
        { ...lit, floor: { ...lit.floor!, color } },
        { ...under, v: under.n, material: matte(0.5) },
        5,
        0,
        400,
      )[0];
    // Everything the underside sees is floor, but for the fade far out.
    expect(at([0, 0, 0])).toBeLessThan(0.02);
    expect(at([0.8, 0.8, 0.8])).toBeGreaterThan(0.12);
  });
});
