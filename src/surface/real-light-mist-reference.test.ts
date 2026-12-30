import {
  realLightMistDensity,
  resolveRealLightRig,
  type RealLightRig,
} from "./real-light";
import {
  lightCell,
  litKey,
  litPlace,
  type LitCell,
  type LitCells,
} from "./real-light-cells-reference";
import {
  airCells,
  airOf,
  airPaths,
  inMist,
  mistCaught,
  mistOver,
  phase,
  placeRank,
  shadedPart,
  through,
  tookBy,
  wayThrough,
  whereTook,
  type MistPicture,
  type MistyAir,
} from "./real-light-mist-reference";
import {
  makeRealLightCopy,
  scanRealLight,
  traceRealLight,
  type RealLightSolid,
} from "./real-light-reference";
import { mulberry32 } from "../shape/rng";
import type { Vec3 } from "../shape/vec";

const EVEN_SKY: RealLightRig = {
  sunDir: [0, 1, 0],
  sun: [0, 0, 0],
  sunCos: 1,
  zenith: [1, 1, 1],
  horizon: [1, 1, 1],
  nadir: [1, 1, 1],
  sky: false,
  lamps: [],
  bounces: 4,
};
const black: Vec3 = [0, 0, 0];
const NIGHT = { ...EVEN_SKY, zenith: black, horizon: black, nadir: black };
const DAY = resolveRealLightRig([0.4, 0.8, 0.5], undefined);

const ball: RealLightSolid = {
  distance: (p) => Math.hypot(...p) - 1,
  look: () => [0.7, 0.7, 0.7, 0],
  leaps: false,
};
const scan = scanRealLight(ball, [0, 0, 0], 1.4, 48);
const copy = makeRealLightCopy(ball, scan, scan.grid!);
/** Mist around the ball. */
const misty = (rig: RealLightRig, density = 0.3): MistyAir => ({
  scene: { levels: [copy], solid: ball, rig, floor: null, radius: 1.4 },
  density,
  wide: 0.16,
});
/** Cells that are lit when they are first asked for. */
function cellsOf({ scene }: MistyAir, paths: number): LitCells {
  const made = new Map<number, LitCell | null>();
  return {
    get: (key) => {
      if (!made.has(key)) made.set(key, lightCell(scene, key, 0, paths));
      return made.get(key);
    },
  };
}
/** 4 x 4 pixels that all look the same way and see nothing. */
function patch(air: MistyAir, eye: Vec3, rd: Vec3): MistPicture {
  const light = airCells(air, cellsOf(air, 256));
  const way = wayThrough(air, eye, rd, null);
  const how = { n: 4, index: 0, views: 1 };
  return {
    width: 4,
    height: 4,
    at: (x, y) => ({ way, caught: mistCaught(air, way, [x, y], how, light) }),
  };
}
const unit = (v: Vec3): Vec3 => v.map((x) => x / Math.hypot(...v)) as Vec3;

describe("mist", () => {
  it("sends on all the light it takes, more of it ahead than back", () => {
    let all = 0;
    for (let i = 0; i < 2000; i++)
      all += (4 * Math.PI * phase(-1 + (i + 0.5) / 1000)) / 2000;
    expect(all).toBeCloseTo(1, 5);
    expect(phase(1)).toBeGreaterThan(5 * phase(-1));
  });

  it("is as thick to the eye in a small shape as in a large one", () => {
    const small = realLightMistDensity(0.4, 0.5) * 0.5;
    expect(small).toBeCloseTo(realLightMistDensity(0.4, 20) * 20, 9);
    expect(small).toBeGreaterThan(realLightMistDensity(0.3, 0.5) * 0.5);
    expect(realLightMistDensity(undefined, 1)).toBe(0);
  });

  it("does not show where everything is equally bright", () => {
    const air = misty(EVEN_SKY, 0.4);
    // Far from the ball, which is not white.
    const picture = patch(air, [0, 9, 9], [0, 0, -1]);
    const { way } = picture.at(0, 0);
    const seen = inMist(air, way, {
      surface: black,
      behind: [1, 1, 1],
      mist: mistOver(air, picture, [1, 1]),
    });
    expect(way.whole).toBeGreaterThan(0.9);
    for (const c of seen) expect(Math.abs(c - 1)).toBeLessThan(0.03);
  });

  it("goes on behind a surface that covers only a part of the pixel", () => {
    const air = misty(EVEN_SKY);
    const rd: Vec3 = [0, 0, -1];
    const way = wayThrough(air, [0, 0, 4], rd, { t: 3, coverage: 0.6 });
    expect(way.whole).toBeGreaterThan(way.first);
    expect(tookBy(air, way, 1e9)).toBeCloseTo(way.whole, 9);
    for (const t of [0.5, 2.9, 3.1, 9])
      expect(whereTook(air, way, tookBy(air, way, t))).toBeCloseTo(t, 6);
  });
});

describe("the light in mist", () => {
  /** The same light by many steps along the way, for a place's light at p. */
  const summed = (
    air: MistyAir,
    eye: Vec3,
    rd: Vec3,
    at: (p: Vec3) => number,
  ): number => {
    const steps = 4000;
    const end = 12 * air.scene.radius;
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const t = ((i + 0.5) / steps) * end;
      const p = eye.map((x, a) => x + rd[a] * t) as Vec3;
      sum += (air.density * through(air, t) * at(p) * end) / steps;
    }
    return sum;
  };

  it("has the shape's shadow in it", () => {
    const air = misty({ ...NIGHT, sunDir: DAY.sunDir, sun: [3, 3, 3] });
    const { scene } = air;
    const eye: Vec3 = [-2.5, -1.2, 2.5];
    // Through the shadow, and past it on the sunny side.
    const [dark, bright] = (
      [
        [0.6, 0, -1],
        [0.6, 0.9, -1],
      ] as Vec3[]
    ).map((way) => {
      const rd = unit(way);
      const toSun = rd.reduce((sum, x, a) => sum + x * DAY.sunDir[a], 0);
      const steps = summed(air, eye, rd, (p) =>
        traceRealLight(scene, p, DAY.sunDir, 1e9).t < 0 ? 3 * phase(toSun) : 0,
      );
      const [quick] = mistOver(air, patch(air, eye, rd), [1, 1]);
      expect(Math.abs(quick / steps - 1)).toBeLessThan(0.05);
      const all = 3 * phase(toSun) * (1 - through(air, 1e9));
      return steps / all;
    });
    expect(dark).toBeLessThan(0.85);
    expect(bright).toBeCloseTo(1, 5);
  });

  it("asks the shape only where that can be in the way of the sun", () => {
    const air = misty(DAY);
    const rng = mulberry32(5);
    const any = (): Vec3 => [rng() - 0.5, rng() - 0.5, rng() - 0.5];
    let hidden = 0;
    for (let i = 0; i < 400; i++) {
      const eye = any().map((x) => x * 8) as Vec3;
      const way = wayThrough(air, eye, unit(any()), null);
      const [from, to] = shadedPart(air, way);
      for (let k = 0; k < 20; k++) {
        const took = rng() * way.whole;
        const t = whereTook(air, way, took);
        const p = eye.map((x, a) => x + way.rd[a] * t) as Vec3;
        if (traceRealLight(air.scene, p, DAY.sunDir, 1e9).t < 0) continue;
        hidden++;
        expect(took).toBeGreaterThanOrEqual(from);
        expect(took).toBeLessThanOrEqual(to);
      }
    }
    expect(hidden).toBeGreaterThan(100);
  });

  it("is brightest around a lamp, by the distance to it", () => {
    const position: Vec3 = [0.4, 2, 0.3];
    const normal: Vec3 = [0, 0, 1];
    const radius = 0.2;
    const lamp = { position, normal, color: black, radius, intensity: 5 };
    lamp.color = [1, 1, 1];
    const air = misty({ ...NIGHT, lamps: [lamp] });
    const eye: Vec3 = [0, 2, 5];
    const [close, far] = ([0.02, 0.3] as const).map((off) => {
      const rd = unit([0.4 + off, 0, -4.7]);
      const steps = summed(air, eye, rd, (p) => {
        const to = position.map((x, a) => x - p[a]);
        const d2 = Math.hypot(...to) ** 2 + (0.7 * radius) ** 2;
        const shed = Math.max(-to[2] / Math.sqrt(d2), 0);
        const c = to.reduce((sum, x, a) => sum + x * rd[a], 0) / Math.sqrt(d2);
        return (5 * shed * phase(c)) / (Math.PI * d2);
      });
      const [quick] = mistOver(air, patch(air, eye, rd), [1, 1]);
      expect(Math.abs(quick / steps - 1)).toBeLessThan(0.03);
      return quick;
    });
    expect(close).toBeGreaterThan(1.8 * far);
  });

  it("is read from a cell as many light paths from there bring it", () => {
    const air = misty({ ...DAY, sun: [0, 0, 0] });
    const key = litKey(18, [0, 1, 2]);
    const cell = lightCell(air.scene, key, 0, 2048)!;
    const { middle } = litPlace(air.scene, key);
    const paths = airPaths(air, 7);
    for (const rd of [
      [0, 0, -1],
      [0.6, -0.8, 0],
    ] as Vec3[]) {
      let slow = 0;
      for (let i = 0; i < 2048; i++) slow += paths(middle, rd, 1, i)![2] / 2048;
      expect(Math.abs(airOf(cell, rd)[2] / slow - 1)).toBeLessThan(0.05);
    }
  });
});

describe("the places a pixel looks at", () => {
  it("are the whole set together with those of any 4 x 4 pixels around", () => {
    const how = { n: 2, index: 3, views: 8 };
    for (const [x, y] of [
      [0, 0],
      [5, 2],
      [7, 9],
    ]) {
      const ranks = new Set<number>();
      for (let i = 0; i < 32; i++)
        ranks.add(placeRank([x + (i & 3), y + ((i >> 2) & 3)], i >> 4, how));
      expect(ranks.size).toBe(32);
    }
  });

  it("are the whole set for one pixel by itself after 16 camera positions", () => {
    const parts = Array.from({ length: 16 }, (_, index) =>
      Math.floor(placeRank([6, 3], 0, { n: 1, index, views: 16 }) / 16),
    );
    expect(new Set(parts).size).toBe(16);
  });
});
