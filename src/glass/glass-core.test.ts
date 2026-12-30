import { glassGrid } from "./glass";
import {
  depositCore,
  glassCore,
  glassCoreHit,
  glassDensity,
} from "./glass-core";
import type { Vec4 } from "../shape/vec";

describe("Sealed's inclusion", () => {
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    { look: "sealed" },
    32,
  );
  it("uses the strongest point at each packed site regardless of the order", () => {
    const core = glassCore(grid, 32, [0, 0, 0], 1);
    const points: Vec4[] = [
      [0, 0, 0, 0.008],
      [0, 0, 0, 0],
      [0.051, 0.01, 0, 0],
      [0.2, 0.1, 0, 0],
    ];
    const deposit = (list: Vec4[]) => {
      const cells = new Uint32Array(core.words);
      for (const p of list) depositCore(grid, core, cells, p);
      return cells;
    };
    expect(deposit(points)).toEqual(deposit([...points].reverse()));
    expect(
      glassDensity(grid, core, deposit(points), [0, 0, 0]),
    ).toBeGreaterThan(0.2);
  });

  it("fades near the 4D slice edge and accepts no point outside it", () => {
    const core = glassCore(grid, 32, [0, 0, 0], 1);
    const measure = (w: number) => {
      const cells = new Uint32Array(core.words);
      depositCore(grid, core, cells, [0, 0, 0, w]);
      return glassDensity(grid, core, cells, [0, 0, 0]);
    };
    expect(measure(core.eps)).toBe(0);
    expect(measure(core.eps * 0.8)).toBeLessThan(measure(0));
    expect(measure(core.eps * 0.8)).toBeGreaterThan(0);
  });

  it("preserves refracted detail outside the zoomed region", () => {
    const core = glassCore(grid, 32, [0.5, 0, 0], 8);
    expect(core.h).toBeLessThan(glassCore(grid, 32, [0, 0, 0], 1).h / 3);
    const cells = new Uint32Array(core.words);
    depositCore(grid, core, cells, [-0.5, 0, 0, 0]);
    depositCore(grid, core, cells, [0.5, 0, 0, 0]);
    expect(glassDensity(grid, core, cells, [-0.5, 0, 0])).toBeGreaterThan(0.1);
    expect(glassDensity(grid, core, cells, [0.5, 0, 0])).toBeGreaterThan(0.1);
  });

  it("finds the near face before the exit, with an outward normal", () => {
    const core = glassCore(grid, 32, [0, 0, 0], 1);
    const raw = new Float32Array(4 * grid.size ** 3);
    const cells = new Uint32Array(core.words);
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++)
        depositCore(grid, core, cells, [i * 0.03, j * 0.03, 0, 0]);
    const hit = glassCoreHit(
      grid,
      core,
      cells,
      raw,
      [0, 0, -0.5],
      [0, 0, 1],
      1,
    );
    expect(hit?.t).toBeLessThan(0.5);
    expect(hit?.normal[2]).toBeLessThan(-0.9);
    expect(
      glassCoreHit(grid, core, cells, raw, [0, 0, -0.5], [0, 0, 1], 0.2),
    ).toBeNull();
  });
});
