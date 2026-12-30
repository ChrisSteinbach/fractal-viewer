import { mulberry32 } from "../shape/rng";
import { resolveTiling } from "../shape/tiling";
import type { Vec4 } from "../shape/vec";
import { runChaosGame } from "./chaos-game";
import { runChaosGame4 } from "./chaos-game-4d";
import { runChaosGameTiledPoints } from "./chaos-game-tiled";
import { runChaosGame4TiledPoints } from "./chaos-game-tiled-4d";
import {
  everyStage,
  everyStage4,
  firstDifference,
  inEach,
  plottedPoints,
  plottedPoints4,
  TILINGS,
  TILINGS4,
  type PlottedPoint,
} from "./every-stage.fixture";
import {
  createPointTilingPointsState,
  visitPointTilingPointsAttemptBounded,
} from "./point-tiling";
import {
  resolvePointTilingPlan,
  type PointTilingPlan,
} from "./point-tiling-plan";

/** Enough for the walk to begin anew under chaos rows. */
const POINTS = 5000;
const SEED = 3;

/** One point has many images by the mirrors, and in the lattice one at most: there
 * the walk begins anew before there are enough images. */
const lattice = (dimension: 3 | 4): PointTilingPlan =>
  resolvePointTilingPlan(
    resolveTiling({ kind: "lattice", cellScale: 2 }, dimension),
    dimension,
  )!;
const PLANS = [
  { by: "a lattice", plan: lattice(3) },
  { by: "mirrors", plan: TILINGS[1].plan! },
];
const PLANS4 = [
  { by: "a lattice", plan: lattice(4) },
  { by: "mirrors", plan: TILINGS4[1].plan! },
];

interface Image extends PlottedPoint<Vec4> {
  source: Vec4;
}

/** The images of the points, one point after the other, until there are enough. */
function tiled(plan: PointTilingPlan, points: PlottedPoint<Vec4>[]): Image[] {
  const state = createPointTilingPointsState();
  const images: Image[] = [];
  for (const point of points) {
    const [x, y, z, w] = point.place;
    visitPointTilingPointsAttemptBounded(
      plan,
      x,
      y,
      z,
      w,
      POINTS - images.length,
      state,
      (ix, iy, iz, iw) => {
        const place: Vec4 = [ix, iy, iz, iw];
        images.push({ ...point, place, source: point.place });
      },
    );
  }
  return images;
}

/** The coordinates of all places one after the other: x, y and z, or w alone. */
const xyz = (places: number[][]): number[] =>
  places.flatMap(([x, y, z]) => [x, y, z].map(Math.fround));
const wOf = (places: Vec4[]): number[] =>
  places.map(([, , , w]) => Math.fround(w));

describe("Points where every stage of a step is in use", () => {
  it.each(everyStage())(
    "plots what the single steps lead to, $scene",
    ({ transforms, final, symmetry, schedule, depthLift, prepared }) => {
      const { positions, transformIndices } = runChaosGame(
        transforms,
        POINTS,
        mulberry32(SEED),
        final,
        symmetry,
        undefined,
        schedule,
        depthLift,
      );

      const points = plottedPoints(prepared, POINTS, mulberry32(SEED));
      const places = points.map((point) => point.place);
      const maps = points.map((point) => point.map);
      expect(firstDifference(positions, xyz(places))).toBeNull();
      expect(firstDifference(transformIndices, maps)).toBeNull();
    },
  );

  it.each(everyStage4())(
    "plots what the single steps lead to in 4D, $scene",
    ({ transforms, final, symmetry, schedule, depthLift, prepared }) => {
      const { positions, w, transformIndices } = runChaosGame4(
        transforms,
        POINTS,
        mulberry32(SEED),
        final,
        symmetry,
        undefined,
        schedule,
        depthLift,
      );

      const points = plottedPoints4(prepared, POINTS, mulberry32(SEED));
      const places = points.map((point) => point.place);
      const maps = points.map((point) => point.map);
      expect(firstDifference(positions, xyz(places))).toBeNull();
      expect(firstDifference(w, wOf(places))).toBeNull();
      expect(firstDifference(transformIndices, maps)).toBeNull();
    },
  );

  it.each(inEach(everyStage(), PLANS))(
    "tiles what the single steps lead to by $by, $scene",
    ({ transforms, final, symmetry, schedule, depthLift, prepared, plan }) => {
      const result = runChaosGameTiledPoints(
        transforms,
        POINTS,
        plan,
        mulberry32(SEED),
        final,
        symmetry,
        undefined,
        schedule,
        depthLift,
      );

      const images = tiled(
        plan,
        plottedPoints(prepared, 2 * POINTS, mulberry32(SEED)).map((point) => ({
          ...point,
          place: [...point.place, 0],
        })),
      );
      const places = images.map((image) => image.place);
      const sources = images.map((image) => image.source);
      const maps = images.map((image) => image.map);
      expect(maps).toHaveLength(POINTS);
      expect(firstDifference(result.positions, xyz(places))).toBeNull();
      expect(
        firstDifference(result.canonicalPositions, xyz(sources)),
      ).toBeNull();
      expect(firstDifference(result.transformIndices, maps)).toBeNull();
    },
  );

  it.each(inEach(everyStage4(), PLANS4))(
    "tiles what the single steps lead to in 4D by $by, $scene",
    ({ transforms, final, symmetry, schedule, depthLift, prepared, plan }) => {
      const result = runChaosGame4TiledPoints(
        transforms,
        POINTS,
        plan,
        mulberry32(SEED),
        final,
        symmetry,
        undefined,
        schedule,
        depthLift,
      );

      const images = tiled(
        plan,
        plottedPoints4(prepared, 2 * POINTS, mulberry32(SEED)),
      );
      const places = images.map((image) => image.place);
      const sources = images.map((image) => image.source);
      const maps = images.map((image) => image.map);
      expect(maps).toHaveLength(POINTS);
      expect(firstDifference(result.positions, xyz(places))).toBeNull();
      expect(firstDifference(result.w, wOf(places))).toBeNull();
      expect(
        firstDifference(result.canonicalPositions, xyz(sources)),
      ).toBeNull();
      expect(firstDifference(result.canonicalW, wOf(sources))).toBeNull();
      expect(firstDifference(result.transformIndices, maps)).toBeNull();
    },
  );
});
