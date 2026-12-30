import {
  everyStage,
  everyStage4,
  firstDifference,
  inEach,
  imagesBy,
  plottedPoints,
  plottedPoints4,
  TILINGS4,
} from "../chaos/every-stage.fixture";
import {
  transformColors,
  W_SIDE_PALETTES,
  wRampColor,
  type FourDRenderColor,
} from "../look/color";
import { buildPaletteLUT } from "../look/palette";
import { rotationMatrix4 } from "../shape/affine4";
import {
  composeRotorProjection4,
  sliceColorRemap,
  sliceWeight,
  type FourDView,
} from "../shape/project4";
import { mulberry32 } from "../shape/rng";
import type { Vec3, Vec4 } from "../shape/vec";
import {
  accumulateVoxels,
  BOUNDS_QUANTILE,
  computeVoxelBounds,
  createVoxelGrid,
  type VoxelBounds,
  type VoxelGrid,
} from "./voxel";
import {
  accumulateVoxels4,
  computeVoxelBounds4,
  prepareVoxelPointTiling4,
  VOXEL4_SKIP_WEIGHT,
} from "./voxel-4d";

/** Enough for the walk to begin anew under chaos rows. */
const POINTS = 5000;
const SEED = 3;
const SIZE = 12;

/** Some of the points lie outside of it, on each side. */
const BOUNDS: VoxelBounds = {
  min: [-0.2, -0.4, 0.1],
  max: [0.7, 0.9, 1.1],
  color: {
    minX: -0.2,
    maxX: 0.7,
    minY: -0.4,
    maxY: 0.9,
    minZ: 0.1,
    maxZ: 1.1,
    minR: 0,
    maxR: 1.5,
  },
};

/** A view that turns in all six planes, with a slice of w. */
const TURN = composeRotorProjection4(
  rotationMatrix4({
    xy: 0.3,
    xz: -0.5,
    yz: 0.4,
    xw: 0.6,
    yw: -0.35,
    zw: 0.25,
  }),
  [0.05, -0.03, 0.02, 0.1],
);
const VIEW: FourDView = {
  invWAmp: 0.8,
  sliceOn: true,
  sliceCenter: 0.1,
  sliceWidth: 0.25,
  sliceRelativeColor: true,
};

/** What a slice shows fainter than this is left out of the grid's size. */
const FAINT = 0.05;

/** A place as this view shows it: x, y, z, and how far off in w. */
const seen = (place: Vec4): Vec4 =>
  [0, 5, 10, 15].map((row) =>
    [...place, 1].reduce((sum, v, i) => sum + TURN[row + i] * v, 0),
  ) as Vec4;

/** How far off that is from the middle of the range, and how clearly the slice
 * shows it. */
const inSlice = (off: number): { s: number; weight: number } => {
  const s = Math.max(-1, Math.min(1, off * VIEW.invWAmp));
  return { s, weight: sliceWeight(s, VIEW.sliceCenter, VIEW.sliceWidth, 0) };
};

const PALETTE = transformColors(11);
const RAMP = buildPaletteLUT("spectrum")!;
const onRamp = (color: number): Vec3 => {
  const at = Math.min(255, Math.floor(color * 256)) * 3;
  return [RAMP[at], RAMP[at + 1], RAMP[at + 2]];
};
const COLORINGS = [
  {
    coloring: "along a palette",
    ramp: RAMP,
    colorOf: ({ color }: { color: number }): Vec3 => onRamp(color),
  },
  {
    coloring: "by map",
    ramp: undefined,
    colorOf: ({ map }: { map: number }): Vec3 => PALETTE[map],
  },
];
const W_SIDES = W_SIDE_PALETTES.wBlueOrange;
const { shift, invScale } = sliceColorRemap(VIEW);
const COLORINGS4: {
  coloring: string;
  color: FourDRenderColor;
  colorOf: (point: { map: number; color: number }, s: number) => Vec3;
}[] = [
  {
    coloring: "along a palette",
    color: { kind: "structural", lut: RAMP },
    colorOf: ({ color }) => onRamp(color),
  },
  {
    coloring: "by map",
    color: { kind: "transform", palette: PALETTE },
    colorOf: ({ map }) => PALETTE[map],
  },
  {
    coloring: "by w within the slice",
    color: { kind: "wRamp", side: W_SIDES },
    colorOf: (_, s) => wRampColor((s - shift) * invScale, W_SIDES),
  },
];

const WAYS4 = COLORINGS4.flatMap((colored) =>
  TILINGS4.map((tiling) => ({ ...colored, ...tiling })),
);

/** Counts a point in the voxel it falls in, whose color is the mean of its points. */
function count(grid: VoxelGrid, place: Vec3, rgb: Vec3, weight: number): void {
  const { min, max } = grid.bounds;
  const [x, y, z] = place.map((v, axis) =>
    Math.floor((v - min[axis]) * (SIZE / (max[axis] - min[axis]))),
  );
  if ([x, y, z].some((cell) => cell < 0 || cell >= SIZE)) return;
  const at = (z * SIZE + y) * SIZE + x;
  const mass = grid.density[at] + weight;
  grid.density[at] = mass;
  grid.maxDensity = Math.max(grid.maxDensity, mass);
  rgb.forEach((v, channel) => {
    const mean = grid.avgRGB[at * 3 + channel];
    grid.avgRGB[at * 3 + channel] = mean + (v - mean) * (weight / mass);
  });
}

/** Between where and where all but the outermost of the places lie. */
function extents(places: Vec3[]): VoxelBounds["color"] {
  const between = (values: number[]): [number, number] => {
    const sorted = values.sort((a, b) => a - b);
    const cut = Math.floor(BOUNDS_QUANTILE * sorted.length);
    return [sorted[cut], sorted[sorted.length - 1 - cut]];
  };
  const [minX, maxX] = between(places.map(([x]) => x));
  const [minY, maxY] = between(places.map(([, y]) => y));
  const [minZ, maxZ] = between(places.map(([, , z]) => z));
  const [minR, maxR] = between(
    places.map(([x, y, z]) => Math.sqrt(x * x + y * y + z * z)),
  );
  return { minX, maxX, minY, maxY, minZ, maxZ, minR, maxR };
}

describe("Solid where every stage of a step is in use", () => {
  it.each(inEach(everyStage(), COLORINGS))(
    "counts the points that the single steps lead to, colored $coloring, $scene",
    ({ prepared, ramp, colorOf }) => {
      const grid = accumulateVoxels(
        prepared,
        createVoxelGrid(SIZE, BOUNDS),
        POINTS,
        mulberry32(SEED),
        PALETTE,
        "transform",
        ramp,
      );

      const expected = createVoxelGrid(SIZE, BOUNDS);
      for (const point of plottedPoints(prepared, POINTS, mulberry32(SEED)))
        count(
          expected,
          point.place,
          colorOf(point),
          prepared.plotWeight![point.map],
        );
      expect(expected.maxDensity).toBeGreaterThan(1);
      expect(firstDifference(grid.density, expected.density)).toBeNull();
      expect(firstDifference(grid.avgRGB, expected.avgRGB)).toBeNull();
      expect(grid.maxDensity).toBe(expected.maxDensity);
    },
  );

  it.each(everyStage())(
    "fits its grid to the points that the single steps lead to, $scene",
    ({ prepared }) => {
      const bounds = computeVoxelBounds(prepared, mulberry32(SEED), POINTS);

      expect(bounds.color).toEqual(
        extents(
          plottedPoints(prepared, POINTS, mulberry32(SEED)).map(
            ({ place }) => place,
          ),
        ),
      );
    },
  );

  it.each(inEach(everyStage4(), WAYS4))(
    "counts the points that the single steps lead to in 4D, $space, colored $coloring, $scene",
    ({ prepared, color, colorOf, plan }) => {
      const grid = accumulateVoxels4(
        prepared,
        createVoxelGrid(SIZE, BOUNDS),
        POINTS,
        mulberry32(SEED),
        TURN,
        VIEW,
        color,
        plan && prepareVoxelPointTiling4(plan, 1, TURN, VIEW),
      );

      const expected = createVoxelGrid(SIZE, BOUNDS);
      const images = imagesBy(plan);
      for (const point of plottedPoints4(prepared, POINTS, mulberry32(SEED)))
        for (const image of images(point.place)) {
          const [x, y, z, off] = seen(image.place);
          const { s, weight: clear } = inSlice(off);
          const weight = image.weight * clear * prepared.plotWeight![point.map];
          if (weight >= VOXEL4_SKIP_WEIGHT)
            count(expected, [x, y, z], colorOf(point, s), weight);
        }
      expect(expected.maxDensity).toBeGreaterThan(1);
      expect(firstDifference(grid.density, expected.density)).toBeNull();
      expect(firstDifference(grid.avgRGB, expected.avgRGB)).toBeNull();
      expect(grid.maxDensity).toBe(expected.maxDensity);
    },
  );

  it.each(
    inEach(everyStage4(), [
      { shown: "a slice of w", sliceOn: true },
      { shown: "all of w", sliceOn: false },
    ]),
  )(
    "fits its grid to the points that the single steps lead to in 4D, $shown, $scene",
    ({ prepared, sliceOn }) => {
      const bounds = computeVoxelBounds4(
        prepared,
        TURN,
        { ...VIEW, sliceOn },
        mulberry32(SEED),
        POINTS,
      );

      const places = plottedPoints4(prepared, POINTS, mulberry32(SEED))
        .map(({ place }) => seen(place))
        .filter(([, , , off]) => !sliceOn || inSlice(off).weight >= FAINT)
        .map(([x, y, z]): Vec3 => [x, y, z]);
      expect(bounds.color).toEqual(extents(places));
    },
  );
});
