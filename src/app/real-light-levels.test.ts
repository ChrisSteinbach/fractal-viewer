import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  type RealLightGrid,
} from "../fractal/real-light";
import type { Vec3 } from "../fractal/types";
import {
  growGrid,
  holdsBox,
  keepLevels,
  planLevels,
  resizeGrid,
  sameGrid,
  stillSeen,
} from "./real-light-levels";

/** A copy of a shape two units across. */
const whole: RealLightGrid = {
  lo: [-1.04, -1.04, -1.04],
  h: 2.08 / 224,
  dim: [224, 224, 224],
};
/** A flat patch of surface as a camera `t` away sees it, `width` across. */
function patch(at: Vec3, width: number, t: number): { at: Vec3; t: number }[] {
  const out: { at: Vec3; t: number }[] = [];
  for (let i = 0; i < 400; i++) {
    const x = ((i % 20) / 19 - 0.5) * width;
    const y = (Math.floor(i / 20) / 19 - 0.5) * width;
    out.push({ at: [at[0] + x, at[1] + y, at[2]], t });
  }
  return out;
}
/** A view 800 pixels high through a usual lens. */
const PIXEL = 1 / 800;

describe("the finer copies a view gets", () => {
  it("has none where a cell is a few pixels wide", () => {
    expect(planLevels(whole, patch([0, 0, 0], 1.8, 3), PIXEL)).toEqual([]);
  });

  it("has none where the camera sees nothing", () => {
    expect(planLevels(whole, [], PIXEL)).toEqual([]);
  });

  it("nests them around what a close camera sees", () => {
    const at: Vec3 = [0.7, 0.2, 0.9];

    const levels = planLevels(whole, patch(at, 0.05, 0.06), PIXEL);

    expect(levels.length).toBeGreaterThan(1);
    expect(levels.length).toBeLessThan(REAL_LIGHT_MAX_LEVELS);
    [whole, ...levels].reduce((parent, level) => {
      expect(parent.h / level.h).toBeGreaterThanOrEqual(2);
      expect(parent.h / level.h).toBeLessThanOrEqual(4);
      level.dim.forEach((cells, a) => {
        const end = level.lo[a] + cells * level.h;
        expect(cells).toBeLessThanOrEqual(REAL_LIGHT_CELLS);
        expect(level.lo[a]).toBeGreaterThan(parent.lo[a]);
        expect(end).toBeLessThan(parent.lo[a] + parent.dim[a] * parent.h);
        expect(level.lo[a]).toBeLessThan(at[a]);
        expect(end).toBeGreaterThan(at[a]);
      });
      return level;
    });
  });

  it("ignores a few close pixels at the edge of a distant view", () => {
    const view = [
      ...patch([0, 0, 0], 1.8, 3),
      ...patch([0.5, 0.5, 0.5], 0.1, 0.1).slice(0, 20),
    ];
    expect(planLevels(whole, view, PIXEL)).toEqual([]);
  });
});

describe("the copies of a view that moves", () => {
  const at: Vec3 = [0.7, 0.2, 0.9];
  const near = (x: number): { at: Vec3; t: number }[] =>
    patch([at[0] + x, at[1], at[2]], 0.05, 0.06);
  const first = keepLevels([whole], near(0), PIXEL);

  it("start out as a view at rest would have them", () => {
    expect(first).toEqual([whole, ...planLevels(whole, near(0), PIXEL)]);
  });

  it("stay while the camera moves a little", () => {
    const next = keepLevels(first, near(0.004), PIXEL);
    expect(next.length).toBe(first.length);
    expect(next.every((grid, i) => grid === first[i])).toBe(true);
  });

  it("make room for others once the camera has left them", () => {
    const next = keepLevels(first, near(-1.2), PIXEL);
    expect(next).toEqual([whole, ...planLevels(whole, near(-1.2), PIXEL)]);
  });

  it("go when the camera draws back", () => {
    expect(keepLevels(first, patch([0, 0, 0], 1.8, 3), PIXEL)).toEqual([whole]);
  });
});

describe("what a camera that has moved still sees", () => {
  /** A camera with a right angle of view from top to bottom and from side to
   * side, that looks along -z. */
  const camera = (eye: Vec3) => {
    const [near, far] = [0.01, 100];
    const a = (near - far) / (2 * near * far);
    const b = (near + far) / (2 * near * far);
    const [x, y, z] = eye;
    return {
      eye,
      // prettier-ignore
      invProjView: [
        1, 0, 0, 0,
        0, 1, 0, 0,
        x * a, y * a, z * a, a,
        x * b, y * b, z * b - 1, b,
      ],
    };
  };
  const wall = patch([0, 0, 0], 0.1, 1);

  it("is as far away as it is from its new place", () => {
    const seen = stillSeen(wall, camera([0, 0, 0.25]));
    expect(seen).toHaveLength(wall.length);
    for (const { t } of seen) expect(t).toBeCloseTo(0.25, 1);
  });

  it("is not what lies behind it now", () => {
    expect(stillSeen(wall, camera([0, 0, -0.01]))).toEqual([]);
  });

  it("is not what has left the picture at the side", () => {
    const seen = stillSeen(wall, camera([1.5, 0, 0.5]));
    expect(seen).toEqual([]);
  });
});

describe("the grid of a shape that turns", () => {
  /** The box of a shape this wide, moved this far to the right. */
  const box = (half: number, x = 0): [Vec3, Vec3] => [
    [x - half, -half, -half],
    [x + half, half, half],
  ];

  it("stays as it is while the shape fits", () => {
    expect(growGrid(whole, box(0.99), 224)).toBe(whole);
  });

  it("grows by whole cells on the side the shape comes near", () => {
    const next = growGrid(whole, box(0.99, 0.04), 224);
    expect(next.h).toBe(whole.h);
    expect(next.lo).toEqual(whole.lo);
    expect(next.dim[0]).toBeGreaterThan(whole.dim[0]);
    expect(next.dim.slice(1)).toEqual(whole.dim.slice(1));
    expect(holdsBox(next, box(0.99, 0.04), 1)).toBe(true);
  });

  it("starts over when the shape has become much smaller", () => {
    const next = growGrid(whole, box(0.3), 224);
    expect(next.h).toBeLessThan(0.5 * whole.h);
    expect(holdsBox(next, box(0.3), 1)).toBe(true);
  });

  it("covers the same place in fewer cells", () => {
    const flat: RealLightGrid = { ...whole, dim: [224, 80, 224] };
    const next = resizeGrid(flat, 96);
    expect(next.dim[0]).toBe(96);
    next.dim.forEach((n, a) => {
      const extra = n * next.h - flat.dim[a] * flat.h;
      expect(extra).toBeGreaterThan(-1e-9);
      expect(extra).toBeLessThanOrEqual(next.h + 1e-9);
      expect(next.lo[a]).toBeCloseTo(flat.lo[a] - extra / 2, 9);
    });
  });

  it("is the same one when resized to the size it has", () => {
    expect(sameGrid(resizeGrid(whole, 224), whole)).toBe(true);
  });
});
