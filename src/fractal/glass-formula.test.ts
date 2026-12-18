import { GLASS_EMPTY, glassGrid } from "./glass";
import {
  glassFormulaCost,
  glassFormulaHit,
  glassFormulaSeeds,
} from "./glass-formula";

const grid = glassGrid(
  { center: [0, 0, 0, 0], radius: 2, extent: 2 },
  null,
  {},
  32,
);
const sphere = {
  family: "menger" as const,
  stepScale: 1,
  distance: ([x, y, z]: [number, number, number]) => Math.hypot(x, y, z) - 0.75,
};

it("preserves the full seed field with empty-block skipping", () => {
  const exhaustive = glassFormulaSeeds(grid, sphere, undefined, false);
  expect(exhaustive.some((key) => key !== GLASS_EMPTY)).toBe(true);
  expect(glassFormulaSeeds(grid, sphere)).toEqual(exhaustive);
});

it("increases seed cost smoothly before fading out of the distance band", () => {
  const at = (cells: number) =>
    glassFormulaCost(grid, "menger", cells * grid.h);
  expect(at(0)).toBe(0);
  expect(at(0.1)).toBeGreaterThan(at(0));
  expect(at(0.2)).toBeGreaterThan(at(0.1));
  expect(at(2)).toBe(GLASS_EMPTY);
});

it("finds the Sealed core up to the next glass interface at any pixel scale", () => {
  const start = [0, 0, -0.9] as const;
  const dir = [0, 0, 1] as const;
  const hit = glassFormulaHit(sphere, [...start], [...dir], 0.2, 1e-6);
  expect(hit?.t).toBeCloseTo(0.15, 6);
  expect(hit?.normal).toEqual([0, 0, -1]);
  expect(glassFormulaHit(sphere, [...start], [...dir], 0.12, 1e-6)).toBeNull();
});
