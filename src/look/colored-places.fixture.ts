/**
 * A FEW PLACES IN 4D AND THE COLORS THAT POINTS GIVES THEM. Flame and Solid color a
 * place themselves, while they count it, and each does so along several paths: plain,
 * tiled, with the balloon's echo. Whatever path it takes, a place has the color that
 * Points shows there.
 */
import { foldToChamber, TILING_GROUP_INFO } from "../shape/tiling";
import type { FourDAttributeColorMode, Transform4 } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";
import {
  buildColors4,
  fourDRenderColor,
  type FourDRenderColor,
  type PositionAxisColors,
} from "./color";
import type { PaletteSpec } from "./palette";

/** All of them in one chamber of A4, so a tiled picture takes them as they are. */
const PLACES = (
  [
    [0.13, 0.27, 0.39, 0.51],
    [-0.31, 0.12, 0.2, 0.05],
    [0.4, -0.22, 0.1, -0.3],
    [0.05, 0.45, -0.33, 0.2],
  ] as Vec4[]
).map(
  (place) => foldToChamber(TILING_GROUP_INFO.a4, place, [0, 0, 0, 0]) as Vec4,
);

interface Look {
  name: string;
  mode: FourDAttributeColorMode;
  gamma?: number;
  ramp?: PaletteSpec;
  axes?: PositionAxisColors;
}

const LOOKS: Look[] = [
  { name: "by transform", mode: "transform" },
  { name: "by height", mode: "height" },
  { name: "by height, own palette", mode: "height", ramp: "aurora", gamma: 2 },
  { name: "by radius", mode: "radius" },
  { name: "by radius, own palette", mode: "radius", ramp: "aurora", gamma: 2 },
  { name: "by position", mode: "position" },
  { name: "by position, more contrast", mode: "position", gamma: 2 },
  {
    name: "by position, own colors",
    mode: "position",
    axes: { x: [1, 0.2, 0], y: [0, 0.7, 0.3], z: [0.1, 0, 0.9] },
  },
  { name: "in one color", mode: "uniform" },
];

const range = (values: number[]) =>
  [Math.min(...values), Math.max(...values)] as const;

export interface ColoredPlace {
  name: string;
  /** Lands on this place and nowhere else, by one map of several. */
  scene: Transform4[];
  /** What Flame and Solid are told. */
  color: FourDRenderColor;
  /** What Points shows. */
  expected: Vec3;
}

export function coloredPlaces(): ColoredPlace[] {
  const extents = [0, 1, 2, 3].map((axis) => range(PLACES.map((p) => p[axis])));
  const center = extents.map(([lo, hi]) => (lo + hi) / 2) as Vec4;
  const distances = PLACES.map((p) =>
    Math.hypot(...p.map((v, axis) => v - center[axis])),
  );
  const [radiusMin, radiusMax] = range(distances);
  const cloud = {
    positions: Float32Array.from(PLACES.flatMap(([x, y, z]) => [x, y, z])),
    w: Float32Array.from(PLACES.map((p) => p[3])),
    transformIndices: Uint8Array.from(PLACES.keys()),
    count: PLACES.length,
    center,
    bounds: {
      minX: extents[0][0],
      maxX: extents[0][1],
      minY: extents[1][0],
      maxY: extents[1][1],
      minZ: extents[2][0],
      maxZ: extents[2][1],
      minW: extents[3][0],
      maxW: extents[3][1],
    },
  };
  return LOOKS.flatMap(({ name, mode, gamma = 1, ramp = "legacy", axes }) => {
    const colors = buildColors4(
      cloud,
      PLACES.length,
      mode,
      ramp,
      undefined,
      gamma,
      axes,
    );
    const color = fourDRenderColor({
      colorLUT: null,
      colorMode: mode,
      colorGamma: gamma,
      rampPalette: ramp,
      positionAxisColors: axes,
      center,
      halfExtents: extents.map(([lo, hi]) => (hi - lo) / 2) as Vec4,
      radiusMin,
      radiusMax,
      baseTransforms: PLACES.map(() => ({})),
      baseTransformCount: PLACES.length,
    });
    return PLACES.map((_, i) => ({
      name: `${name}, place ${String(i + 1)}`,
      scene: PLACES.map((position, j) => ({
        position,
        scale: [0, 0, 0, 0],
        weight: i === j ? 1 : 0,
      })),
      color,
      expected: Array.from(colors.subarray(i * 3, i * 3 + 3)) as Vec3,
    }));
  });
}
