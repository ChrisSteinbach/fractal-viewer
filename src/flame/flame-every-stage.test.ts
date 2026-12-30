import {
  everyStage,
  everyStage4,
  firstDifference,
  inEach,
  imagesBy,
  plottedPoints,
  plottedPoints4,
  TILINGS,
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
  balloonPaletteCoordinate,
  buildBalloonFromBall,
  invertBalloon,
} from "../shape/balloon";
import {
  composeFlameProjection4,
  composeRotorProjection4,
  SLICE_GHOST_FLOOR,
  sliceColorRemap,
  sliceWeight,
  type FourDView,
} from "../shape/project4";
import { mulberry32 } from "../shape/rng";
import type { Mat4, Vec3 } from "../shape/vec";
import { accumulateFlame } from "./flame";
import { accumulateFlame4 } from "./flame-4d";
import { createFlameHistogram, type FlameHistogram } from "./flame-histogram";

/** Enough for the walk to begin anew under chaos rows. */
const POINTS = 5000;
const SEED = 3;
const WIDTH = 48;
const HEIGHT = 32;

/** A camera so close that some of the points are behind it. */
// prettier-ignore
const CAMERA: Mat4 = [
  1.3, 0.2, -0.3, 0.1,
  -0.15, 1.2, 0.25, -0.1,
  0.1, 0.2, 1, 0.3,
  0.5, -0.9, 0.6, 0.4,
];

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
const TURNED_CAMERA = composeFlameProjection4(CAMERA, TURN);
const VIEW: FourDView = {
  invWAmp: 0.8,
  sliceOn: true,
  sliceCenter: 0.1,
  sliceWidth: 0.25,
  sliceRelativeColor: true,
};

/** A place put through the rows of a projection that begin there. */
const through = (
  projection: ArrayLike<number>,
  rows: number[],
  place: readonly number[],
): number[] =>
  rows.map((row) =>
    [...place, 1].reduce((sum, v, i) => sum + projection[row + i] * v, 0),
  );
/** Those of a camera for across, up and how far away. */
const CAMERA_ROWS = [0, 4, 12];

const PALETTE = transformColors(11);
const RAMP = buildPaletteLUT("spectrum")!;
const ECHO_RAMP = buildPaletteLUT("sunset")!;
const onRamp = (color: number, ramp = RAMP): Vec3 => {
  const at = Math.min(255, Math.floor(color * 256)) * 3;
  return [ramp[at], ramp[at + 1], ramp[at + 2]];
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

const ECHO = {
  balloon: buildBalloonFromBall({ center: [0.1, -0.1, 0.2], radius: 0.9 }, 0.5),
  tint: [0.2, 0.9, 0.4] as Vec3,
  tintStrength: 0.3,
  weight: 0.6,
};
const BALLOONS = [
  { balloon: "no balloon", echo: undefined, echoRamp: undefined },
  { balloon: "a balloon", echo: ECHO, echoRamp: undefined },
  {
    balloon: "a balloon with a palette of its own",
    echo: ECHO,
    echoRamp: ECHO_RAMP,
  },
];

const ways = <C, T>(colorings: C[], tilings: T[]) =>
  colorings.flatMap((colored) =>
    tilings.flatMap((tiling) =>
      BALLOONS.map((echoed) => ({ ...colored, ...tiling, ...echoed })),
    ),
  );

/** Counts a point in the pixel it falls in, whose color is the sum of its points. */
function count(
  histogram: FlameHistogram,
  [cx, cy, cw]: number[],
  rgb: Vec3,
  weight: number,
): void {
  const column = Math.floor((cx / cw + 1) * 0.5 * WIDTH);
  const row = Math.floor((1 - cy / cw) * 0.5 * HEIGHT);
  if (cw <= 0 || column < 0 || column >= WIDTH || row < 0 || row >= HEIGHT)
    return;
  const at = row * WIDTH + column;
  histogram.hits[at] += weight;
  histogram.maxHits = Math.max(histogram.maxHits, histogram.hits[at]);
  histogram.hitMass += weight;
  rgb.forEach((v, channel) => {
    histogram.sumRGB[at * 3 + channel] += v * weight;
  });
}

/** Counts the echo of a point that is seen there. */
function countEcho(
  histogram: FlameHistogram,
  seen: Vec3,
  rgb: Vec3,
  weight: number,
  echoRamp: Float32Array | undefined,
): void {
  const { balloon, tint, tintStrength } = ECHO;
  const own = echoRamp
    ? onRamp(balloonPaletteCoordinate(balloon, seen), echoRamp)
    : rgb;
  count(
    histogram,
    through(CAMERA, CAMERA_ROWS, invertBalloon(balloon, seen)),
    own.map((v, i) => v + (tint[i] - v) * tintStrength) as Vec3,
    weight * ECHO.weight,
  );
}

describe("Flame where every stage of a step is in use", () => {
  it.each(inEach(everyStage(), ways(COLORINGS, TILINGS)))(
    "counts the points that the single steps lead to, $space, $balloon, colored $coloring, $scene",
    ({ prepared, ramp, colorOf, plan, echo, echoRamp }) => {
      const histogram = accumulateFlame(
        prepared,
        CAMERA,
        WIDTH,
        HEIGHT,
        POINTS,
        mulberry32(SEED),
        PALETTE,
        undefined,
        ramp,
        echo,
        echoRamp,
        plan,
      );

      const expected = createFlameHistogram(WIDTH, HEIGHT);
      const images = imagesBy(plan);
      for (const point of plottedPoints(prepared, POINTS, mulberry32(SEED)))
        for (const image of images([...point.place, 0])) {
          const seen = image.place.slice(0, 3) as Vec3;
          const weight = image.weight * prepared.plotWeight![point.map];
          const rgb = colorOf(point);
          count(expected, through(CAMERA, CAMERA_ROWS, seen), rgb, weight);
          if (echo) countEcho(expected, seen, rgb, weight, echoRamp);
        }
      expect(expected.hitMass).toBeGreaterThan(100);
      expect(firstDifference(histogram.hits, expected.hits)).toBeNull();
      expect(firstDifference(histogram.sumRGB, expected.sumRGB)).toBeNull();
      expect(histogram.maxHits).toBe(expected.maxHits);
      expect(histogram.hitMass).toBe(expected.hitMass);
    },
  );

  it.each(inEach(everyStage4(), ways(COLORINGS4, TILINGS4)))(
    "counts the points that the single steps lead to in 4D, $space, $balloon, colored $coloring, $scene",
    ({ prepared, color, colorOf, plan, echo, echoRamp }) => {
      const histogram = accumulateFlame4(
        prepared,
        TURNED_CAMERA,
        VIEW,
        WIDTH,
        HEIGHT,
        POINTS,
        mulberry32(SEED),
        color,
        undefined,
        echo,
        TURN,
        CAMERA,
        echoRamp,
        plan,
      );

      const expected = createFlameHistogram(WIDTH, HEIGHT);
      const images = imagesBy(plan);
      for (const point of plottedPoints4(prepared, POINTS, mulberry32(SEED)))
        for (const { place, weight: share } of images(point.place)) {
          const [cx, cy, cw, off] = through(
            TURNED_CAMERA,
            [0, 5, 10, 15],
            place,
          );
          const s = Math.max(-1, Math.min(1, off * VIEW.invWAmp));
          const weight =
            share *
            sliceWeight(
              s,
              VIEW.sliceCenter,
              VIEW.sliceWidth,
              SLICE_GHOST_FLOOR,
            ) *
            prepared.plotWeight![point.map];
          const rgb = colorOf(point, s);
          count(expected, [cx, cy, cw], rgb, weight);
          if (echo)
            countEcho(
              expected,
              through(TURN, [0, 5, 10], place) as Vec3,
              rgb,
              weight,
              echoRamp,
            );
        }
      expect(expected.hitMass).toBeGreaterThan(100);
      expect(firstDifference(histogram.hits, expected.hits)).toBeNull();
      expect(firstDifference(histogram.sumRGB, expected.sumRGB)).toBeNull();
      expect(histogram.maxHits).toBe(expected.maxHits);
      expect(histogram.hitMass).toBe(expected.hitMass);
    },
  );
});
