import { resolveRealLightRig, type RealLightRig } from "./real-light";
import {
  coatShare,
  lightCell,
  lightHolds,
  litKey,
  litPixel,
  litPlace,
  ownShown,
  rememberLight,
  type LitCell,
  type LitCells,
} from "./real-light-cells-reference";
import {
  makeRealLightCopy,
  realLightAt,
  scanRealLight,
  type RealLightCopy,
  type RealLightMaterial,
  type RealLightScene,
  type RealLightSolid,
} from "./real-light-reference";
import type { Vec3 } from "../shape/vec";

const UP: Vec3 = [0, 1, 0];
const matte = (color: number): RealLightMaterial => ({
  color: [color, color, color],
  f0: [0, 0, 0],
  a: 1,
  metal: 0,
});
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
const DAY = resolveRealLightRig([0.4, 0.8, 0.5], undefined);

const solid = (distance: RealLightSolid["distance"]): RealLightSolid => ({
  distance,
  look: () => [0.7, 0.7, 0.7, 0],
  leaps: false,
});
const ball = solid((p) => Math.hypot(...p) - 1);
/** A round slab with a ball hanging over it. */
const underBall = solid((p) =>
  Math.min(
    Math.hypot(p[0], p[1] - 0.5, p[2]) - 0.4,
    Math.max(Math.abs(p[1] + 0.3) - 0.1, Math.hypot(p[0], p[2]) - 1.2),
  ),
);
/** A round slab, and over its middle a bead that the sun throws a shadow of
 * there. The widest lit cells are 0.09 across, and their middles are 0.06 away
 * from it. */
const BEAD = 0.02;
const underBead = solid((p) =>
  Math.min(
    Math.hypot(
      ...DAY.sunDir.map((x, a) => p[a] - 0.08 * x + (a === 1 ? 0.2 : 0)),
    ) - BEAD,
    Math.max(Math.abs(p[1] + 0.3) - 0.1, Math.hypot(p[0], p[2]) - 1.2),
  ),
);
/** The same slab under a wide roof with a hole where the bead is. */
const underHole = solid((p) => {
  const up = p[1] + 0.2 - 0.3;
  const [x, , z] = DAY.sunDir.map((d, a) => p[a] - (d / DAY.sunDir[1]) * 0.3);
  return Math.min(
    Math.max(
      Math.abs(up) - 0.03,
      Math.hypot(...p) - 1.2,
      0.08 - Math.hypot(x, z),
    ),
    Math.max(Math.abs(p[1] + 0.3) - 0.1, Math.hypot(p[0], p[2]) - 1.2),
  );
});
/** A round plate, thinner than a lit cell. */
const plate = solid((p) =>
  Math.max(Math.abs(p[1] + 0.05) - 0.03, Math.hypot(p[0], p[2]) - 1.2),
);

const copyOf = (shape: RealLightSolid): RealLightCopy => {
  const scan = scanRealLight(shape, [0, 0, 0], 1.4, 48);
  return makeRealLightCopy(shape, scan, scan.grid!);
};
const COPIES = new Map(
  [ball, underBall, underBead, underHole, plate].map((s) => [s, copyOf(s)]),
);
const scene = (shape: RealLightSolid, rig: RealLightRig): RealLightScene => ({
  levels: [COPIES.get(shape)!],
  solid: shape,
  rig,
  floor: null,
  radius: 1.4,
});
/** Cells that are lit when they are first asked for. */
function cellsOf(lit: RealLightScene, paths: number): LitCells {
  const made = new Map<number, LitCell | null>();
  return {
    get: (key) => {
      if (!made.has(key)) made.set(key, lightCell(lit, key, 0, paths));
      return made.get(key);
    },
  };
}
const HOW = { wide: 0.02, shadows: 32, index: 0, weight: 1 };
/** What the camera sees at p, from straight ahead unless told otherwise. */
const seen = (
  p: Vec3,
  n: Vec3,
  { material = matte(0.5), v = n } = {},
): Parameters<typeof litPixel>[2] & Parameters<typeof realLightAt>[1] => ({
  p,
  n,
  v,
  material,
  t: 3,
  onFloor: false,
});
const brightness = (v: readonly number[]): number => v[0] + v[1] + v[2];

describe("a lit cell's key", () => {
  it("finds the place again, however far from the origin that is", () => {
    const lit = scene(ball, EVEN_SKY);
    const [level] = lit.levels;
    const far = { ...level, lo: level.lo.map((x) => x + 40) as Vec3 };
    const step = 13;
    const size = lit.radius * 2 ** (step - 19);
    const place = [40.3, 39.2, 40.9].map((x) => Math.floor(x / size));
    // More than one turn of the key's nine bits.
    expect(Math.min(...place)).toBeGreaterThan(512);

    const { middle } = litPlace({ ...lit, levels: [far] }, litKey(step, place));
    middle.forEach((x, a) => {
      expect(x).toBeCloseTo((place[a] + 0.5) * size, 9);
    });
  });

  it("does not take a cell of the floor for one of space", () => {
    const lit = scene(ball, EVEN_SKY);
    lit.floor = {
      y: -1,
      fadeStart: 8,
      fadeEnd: 9,
      center: [0, 0],
      color: [0.3, 0.3, 0.3],
      glow: 0,
    };
    const { onFloor, middle, size } = litPlace(lit, litKey(14, [-3, 5]));
    expect(onFloor).toBe(true);
    expect(middle[0]).toBeCloseTo(-2.5 * size, 9);
    expect(middle[1]).toBeCloseTo(-1, 2);
    expect(middle[2]).toBeCloseTo(5.5 * size, 9);
  });
});

describe("light read from cells", () => {
  it("is a surface's reflectance times a sky that is the same all around", () => {
    const lit = scene(ball, EVEN_SKY);
    const cells = cellsOf(lit, 256);
    for (const p of [UP, [0.6, 0, 0.8], [0, -1, 0]] as Vec3[])
      expect(litPixel(lit, cells, seen(p, p), HOW)[0]).toBeCloseTo(0.5, 1);
  });

  it("is that of many light paths, in the sun and out of it", () => {
    const lit = scene(underBall, DAY);
    const cells = cellsOf(lit, 512);
    for (const p of [
      [0.8, -0.2, 0.1],
      [-0.9, -0.2, -0.3],
      [0, -0.2, 0],
      [-0.35, -0.2, -0.45],
    ] as Vec3[]) {
      const [slow] = realLightAt(lit, seen(p, UP), 7, 0, 2048);
      const [quick] = litPixel(lit, cells, seen(p, UP), HOW);
      expect(Math.abs(quick / slow - 1)).toBeLessThan(0.06);
    }
  });

  it("has the shadow of a thing smaller than a cell", () => {
    const lit = scene(underBead, DAY);
    const cells = cellsOf(lit, 512);
    const how = { ...HOW, wide: 1 };
    const at = (x: number): ReturnType<typeof seen> => seen([x, -0.2, 0], UP);
    const [slow] = realLightAt(lit, at(0), 7, 0, 2048);
    expect(slow).toBeLessThan(0.5 * realLightAt(lit, at(0.4), 7, 0, 2048)[0]);
    const [quick] = litPixel(lit, cells, at(0), how);
    expect(Math.abs(quick / slow - 1)).toBeLessThan(0.2);
  });

  it("has the spot of sun from a hole smaller than a cell", () => {
    // The widest cells are 0.18 across in a scene this large.
    const lit = {
      ...scene(underHole, { ...DAY, sunCos: 0.9999 }),
      radius: 2.8,
    };
    const cells = cellsOf(lit, 512);
    const how = { ...HOW, wide: 1 };
    const at = (x: number): ReturnType<typeof seen> => seen([x, -0.2, 0], UP);
    const [slow] = realLightAt(lit, at(0), 7, 0, 2048);
    expect(slow).toBeGreaterThan(5 * realLightAt(lit, at(0.3), 7, 0, 2048)[0]);
    const [quick] = litPixel(lit, cells, at(0), how);
    expect(Math.abs(quick / slow - 1)).toBeLessThan(0.1);
  });

  it("makes rough metal as bright as light paths over its facets do", () => {
    const lit = scene(underBall, { ...DAY, sun: [0, 0, 0] });
    const cells = cellsOf(lit, 512);
    const material: RealLightMaterial = {
      color: [0.9, 0.6, 0.3],
      f0: [0.9, 0.6, 0.3],
      a: 0.3,
      metal: 1,
    };
    let quick = 0;
    let slow = 0;
    for (const p of [
      [0.7, -0.2, 0.3],
      [-0.8, -0.2, 0],
    ] as Vec3[])
      for (const v of [UP, [0.6, 0.8, 0], [-0.6, 0.8, 0]] as Vec3[]) {
        const at = seen(p, UP, { material, v });
        slow += brightness(realLightAt(lit, at, 7, 0, 1024));
        quick += brightness(litPixel(lit, cells, at, HOW));
      }
    expect(Math.abs(quick / slow - 1)).toBeLessThan(0.08);
  });

  it("is not that on the other side of a thin plate", () => {
    const black: Vec3 = [0, 0, 0];
    const noon: RealLightRig = {
      ...EVEN_SKY,
      ...{ zenith: black, horizon: black, nadir: black },
      sun: [3, 3, 3],
      sunCos: 0.999,
    };
    const lit = scene(plate, noon);
    const cells = cellsOf(lit, 64);
    // The middle of the cell above this place lies in the plate, nearer to its
    // sunny side, and takes its light from there.
    const below = seen([0.1, -0.08, 0.2], [0, -1, 0]);
    expect(litPixel(lit, cells, below, HOW)[0]).toBeLessThan(0.002);
  });

  it("shows in a polished floor what hangs above it", () => {
    const lit = scene(underBall, EVEN_SKY);
    const cells = cellsOf(lit, 256);
    const material = { ...matte(0), f0: [1, 1, 1] as Vec3, a: 0.05 };
    const at = (x: number): number =>
      litPixel(lit, cells, seen([x, -0.2, 0], UP, { material }), HOW)[0];
    // The dark underside of the ball, then the open sky.
    expect(at(0)).toBeLessThan(0.6);
    expect(at(1)).toBeGreaterThan(0.9);
  });
});

describe("a lit cell", () => {
  const key = litKey(14, [0, 33, 0]);
  const near = (x: LitCell, y: LitCell): void => {
    Array.from(x.kept).forEach((value, i) => {
      expect(value).toBeCloseTo(y.kept[i], 9);
    });
  };

  it("gets the same light in one go as in two", () => {
    const lit = scene(ball, EVEN_SKY);
    const [first, second] = [0, 64].map((i) => lightCell(lit, key, i, 64)!);
    const kept = Array.from(first.kept, (x, i) => (x + second.kept[i]) / 2);
    near({ ...first, kept }, lightCell(lit, key, 0, 128)!);
  });

  it("has none in the middle of the shape", () => {
    const lit = scene(ball, EVEN_SKY);
    expect(lightCell(lit, litKey(14, [0, 0, 0]), 0, 16)).toBeNull();
  });

  it("remembers old light only while the new is much the same", () => {
    const lit = scene(ball, EVEN_SKY);
    const now = lightCell(lit, key, 0, 64)!;
    const old = { ...lightCell(lit, key, 64, 64)!, paths: 4096 };
    const dimmed = { ...old, kept: Array.from(old.kept, (x) => x * 0.4) };

    expect(rememberLight(now, old, 192).paths).toBe(256);
    near(rememberLight(now, dimmed, 192), now);
    near(rememberLight(now, null, 192), now);
  });

  it("holds its light until the copy around it is much finer", () => {
    const lit = scene(ball, EVEN_SKY);
    const [level] = lit.levels;
    const as = (h: number): boolean =>
      lightHolds(lit, [{ ...level, h }], litKey(14, [0, 33, 0]));
    expect(as(level.h * 1.2)).toBe(true);
    expect(as(level.h * 2)).toBe(false);
  });
});

describe("a coat's share of the light", () => {
  it("is what its facets send on from all around", () => {
    // An even sky and nothing in the way: what comes back is the share.
    const lit = scene(ball, EVEN_SKY);
    for (const a of [0.1, 0.3, 0.6])
      for (const slant of [0.3, 0.7, 1]) {
        const v: Vec3 = [Math.sqrt(1 - slant * slant), slant, 0];
        // White metal, dark metal and a clear coat, one a channel.
        const f0: Vec3 = [1, 0.5, 0.04];
        const material = { ...matte(0), f0, a, metal: 1 };
        const at = seen(UP, UP, { material, v });
        const facets = realLightAt(lit, at, 7, 0, 2048);
        coatShare(material, slant).forEach((share, c) => {
          expect(Math.abs(share - facets[c]), `${a}, ${slant}`).toBeLessThan(
            0.05,
          );
        });
      }
  });
});

describe("a pixel's own shadow rays", () => {
  it("make the edge of a shadow as dark with a few as with many", () => {
    const lit = scene(underBall, DAY);
    let few = 0;
    let many = 0;
    let edge = 0;
    for (let i = 0; i < 40; i++) {
      const q: Vec3 = [-0.86 + i * 0.004, -0.17, -0.45];
      const shown = (shadows: number): number =>
        ownShown(lit, 0, q, UP, { shadows, index: 0, weight: 1 });
      const share = shown(256);
      if (share > 0.05 && share < 0.95) edge++;
      few += shown(16);
      many += share;
    }
    expect(edge).toBeGreaterThan(6);
    expect(Math.abs(few / many - 1)).toBeLessThan(0.02);
  });
});
