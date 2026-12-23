import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  type RealLightGrid,
} from "../fractal/real-light";
import type { Vec3 } from "../fractal/types";
import { planLevels } from "./real-light-levels";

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
