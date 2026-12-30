import { buildSurfaceDE } from "./surface-de-build";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { estimateDistance4, estimateDistance4Refined } from "./surface-de-4d";
import { pentatope, sierpinskiTetrahedron } from "../examples/presets-flakes";
import { applyAffine, composeAffine } from "../shape/affine";
import { applyAffine4, composeAffine4, toTransform4 } from "../shape/affine4";
import { mulberry32 } from "../shape/rng";
import type { Transform } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";

/**
 * A final transform that moves, turns and scales evenly makes every distance so
 * many times itself, and nothing else. Each descent takes the query back through it
 * in lines of its own, so each is asked.
 */
const SCALE = 0.6;
const LENS: Transform = {
  id: 99,
  position: [0.3, -0.2, 0.1],
  rotation: [0.4, 0.2, -0.3],
  scale: [SCALE, SCALE, SCALE],
};
const LENS4: Transform = {
  ...LENS,
  w: {
    position: 0.25,
    scale: SCALE,
    rotation: { xw: 0.5, yw: -0.4, zw: 0.3 },
  },
};

const FOLDS: Transform[] = [
  {
    id: 0,
    position: [0.4, 0.1, -0.2],
    rotation: [0.3, 0, 0.2],
    scale: [0.4, 0.4, 0.4],
    variations: [{ type: "boxfold", weight: 1 }],
    w: { position: 0.3, scale: 0.4 },
  },
  {
    id: 1,
    position: [-0.5, -0.2, 0.3],
    rotation: [0, 0.4, 0],
    scale: [0.45, 0.45, 0.45],
    variations: [{ type: "boxfold", weight: 1 }],
    w: { position: -0.2, scale: 0.45 },
  },
];
const FLAT_FOLDS = FOLDS.map(({ w: _w, ...flat }): Transform => flat);

/** Places in and around the set. */
function places<T extends number[]>(axes: number, far: number): T[] {
  const rng = mulberry32(8);
  return Array.from({ length: 40 }, () =>
    Array.from({ length: axes }, () => (rng() - 0.5) * 2 * far),
  ) as T[];
}

describe("a final transform that moves, turns and scales evenly", () => {
  it.each([
    ["an affine system", sierpinskiTetrahedron()],
    ["a folding system", FLAT_FOLDS],
  ])("carries the distances to %s along in 3D", (_what, transforms) => {
    const raw = buildSurfaceDE(transforms);
    const seen = buildSurfaceDE(transforms, LENS);
    const lens = composeAffine(LENS);

    for (const p of places<Vec3>(3, 1.5 * raw.boundingRadius)) {
      const at = applyAffine(lens, ...p);
      for (const distance of [estimateDistance, estimateDistanceRefined]) {
        expect(distance(seen, at)).toBeCloseTo(SCALE * distance(raw, p), 10);
      }
    }
  });

  it.each([
    ["a point to an affine system", pentatope(), null],
    ["a slab to an affine system", pentatope(), [0.05, -0.02, 0.04, 0.1]],
    ["a point to a folding system", FOLDS, null],
    ["a slab to a folding system", FOLDS, [0.05, -0.02, 0.04, 0.1]],
  ] satisfies [string, Transform[], Vec4 | null][])(
    "carries the distances from %s along in 4D",
    (_what, transforms, half) => {
      const raw = buildSurfaceDE4(transforms);
      const seen = buildSurfaceDE4(transforms, LENS4);
      const lens = composeAffine4(toTransform4(LENS4));
      const turned: Vec4 | null =
        half && applyAffine4({ m: lens.m, t: [0, 0, 0, 0] }, ...half);

      for (const p of places<Vec4>(4, 1.5 * raw.boundingRadius)) {
        const at = applyAffine4(lens, ...p);
        expect(estimateDistance4(seen, at, turned)).toBeCloseTo(
          SCALE * estimateDistance4(raw, p, half),
          10,
        );
        expect(estimateDistance4Refined(seen, at, 0, turned)).toBeCloseTo(
          SCALE * estimateDistance4Refined(raw, p, 0, half),
          10,
        );
      }
    },
  );
});
