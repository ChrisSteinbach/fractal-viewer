/**
 * REAL LIGHT: a finished Surface picture lit the way a photograph is.
 *
 * Today's light is one direct lamp or sun, a flat fill and a darkened crevice.
 * Here the light travels: from the sun and the sky (or from the scene's own
 * lamps) to the shape, and on from wall to wall for several bounces. That is
 * what fills shadows with sky color and makes recesses glow.
 *
 * THE METHOD, and why it is affordable. Tracing the exact fractal for every
 * light ray costs 15 times as much on a Mandelbulb and hours on a Menger
 * Sponge. So only what the camera sees is traced against the exact shape. All
 * light travels through a coarse 3D COPY of it, a grid that holds a distance
 * and a color in every cell. Soft light hardly notices the difference: from an
 * exact simulation the finished pictures differ by 0.1 to 5 levels of 255.
 *
 * The copy of a 4D slice is an ordinary 3D grid, so everything after the
 * copy is shared by both dimensions.
 *
 * FOUR HOMES. This module holds the recipe. `real-light-gpu.ts` holds its WGSL
 * and `src/app/real-light-compute.ts` runs it. `real-light-reference.ts` is
 * the plain CPU version the WGSL is held to. The method, the measurements and
 * the refuted ideas are in `docs/surface-real-light.md`.
 */
import type { SurfaceDiskLight, SurfaceLighting } from "./surface-lighting";
import type { Vec3 } from "./types";

/** The document's switch: present means on. */
export interface SurfaceRealLight {
  /** Camera exposure in stops for a scene lit by the sun; absent is 0, the
   * look as designed. A scene with its own lamps keeps its exposure on the
   * rig (`SurfaceLighting.exposure`), where it already was. */
  exposure?: number;
  /** How misty the air is, 0 to 1; absent is clear air. */
  mist?: number;
}

/** The camera exposure a scene is developed under, in stops, or undefined
 * for the classic last step. `real` is whether real light draws it: a scene
 * that asks for it where it cannot run keeps its classic look. */
export function surfaceExposureStops(
  surface: { lighting?: SurfaceLighting; realLight?: SurfaceRealLight },
  real = surface.realLight !== undefined,
): number | undefined {
  const { lighting, realLight } = surface;
  if (!real) return lighting?.exposure;
  return lighting
    ? (lighting.exposure ?? REAL_LIGHT_LAMP_STOPS)
    : (realLight?.exposure ?? 0);
}

/** Cells along the longest side of the copy of a whole shape. */
export const REAL_LIGHT_CELLS = 224;
/** Empty cells kept at each end of every axis, so a ray that skims the shape
 * still reads a true distance. */
export const REAL_LIGHT_MARGIN_CELLS = 4;
/** Side of the scan that finds the shape's own box. The bounding ball is too
 * loose a box: a Menger Sponge fills 59% of its width, and cells that much
 * larger close its small holes. */
export const REAL_LIGHT_SCAN_CELLS = 64;
/** A cell can hold surface if the estimate at its center is under half its
 * diagonal, in cells. These cells seed the flood. */
export const REAL_LIGHT_SEED_CELLS = 0.87;
/** How far the scan looks for the shape, in its own cells: half a diagonal, to
 * the furthest cell a scanned point speaks for, and what that cell has to keep
 * clear to hold no surface. */
export const REAL_LIGHT_SCAN_REACH_CELLS = 0.88 + REAL_LIGHT_SEED_CELLS;
/** The most a cell's own estimate can say, in cells: it is kept in 8 bits. */
export const REAL_LIGHT_OWN_CELLS = 2.55;
/** Under this many cells from the surface, a light ray has hit it. More
 * closes small holes, less lets light through walls a cell thick. */
export const REAL_LIGHT_SOLID_CELLS = 0.3;
/** The same for an escape-time shape, whose estimate leaps near the surface. */
export const REAL_LIGHT_SOLID_CELLS_LEAPING = 0.45;
/** The flood measures to the middle of the nearest cell that holds surface.
 * A cell's own estimate may put the surface this much nearer or further, in
 * cells; beyond that it is the estimate that is wrong. */
export const REAL_LIGHT_UNDER_CELLS = 0.75;
export const REAL_LIGHT_OVER_CELLS = 0.5;
/** Where an estimate leaps, four more points this far out, in cells, tell its
 * slope. */
export const REAL_LIGHT_TAP_CELLS = 0.35;
/** How far off the surface light starts, in cells: at the point the camera
 * sees, and where a path lands on the copy. */
export const REAL_LIGHT_LIFT_CELLS = 0.6;
export const REAL_LIGHT_RELIFT_CELLS = 0.7;
/** An escape-time shape is cheap enough to be asked itself where a ray sets
 * out, which keeps shadows finer than a cell. That goes for the rays from the
 * first points of a path: what the camera sees, and the first bounce. */
export const REAL_LIGHT_CLOSE_POINTS = 2;
/** After this many cells, or this many questions, such a ray goes on through
 * the copy. The questions keep a ray that creeps along the surface short: a
 * job takes as long as its slowest pixel. */
export const REAL_LIGHT_CLOSE_CELLS = 3;
export const REAL_LIGHT_CLOSE_QUERIES = 16;
/** The surface as those rays meet it, in cells. */
export const REAL_LIGHT_TOUCH_CELLS = 0.03;
/** The most nested copies one picture uses. The first holds the whole shape,
 * each further one a smaller part of the view in finer cells. */
export const REAL_LIGHT_MAX_LEVELS = 5;

/** Light paths per pixel in a finished picture, over all its passes. */
export const REAL_LIGHT_PATHS = 512;
/** Passes of a finished picture, each shifted inside the pixel. */
export const REAL_LIGHT_PASSES = 16;
/** Where light is grainy a pass sends up to so many times the paths, until
 * random ones would leave this much grain on the screen, of 1. Ours are spread
 * evenly and leave a good deal less. */
export const REAL_LIGHT_MORE_PATHS = 4;
export const REAL_LIGHT_GRAIN = 3 / 255;

/** How many times as tight as its finish says a metal's highlight is here. The
 * Metal finish then looks nearly polished, the owner's pick of four glosses on
 * steel, gold and 4D copper. The ordinary light keeps to the finish. */
export const REAL_LIGHT_METAL_SHINE = 10;
/** Squared roughness of the smoothest finish. What a smoother one mirrors would
 * need the exact shape. */
export const REAL_LIGHT_SMOOTHEST = 0.09;
/** The squared roughness of a finish: that of a highlight as wide as its
 * exponent makes it. */
export function realLightGloss(shininess: number, metalness: number): number {
  const tighter = 1 + (REAL_LIGHT_METAL_SHINE - 1) * metalness;
  const a = Math.sqrt(2 / (shininess * tighter + 2));
  return Math.max(a, REAL_LIGHT_SMOOTHEST);
}
/** What a metal without a color of its own reflects, head on: chrome's share of
 * red, green and blue. As a perfect mirror it would look like frosted glass. */
export const REAL_LIGHT_CHROME: Vec3 = [0.549, 0.556, 0.554];
/** Squared roughness of a metal wall that light meets on its way. The copy does
 * not hold its small holes and edges, and those spread light widely. */
export const REAL_LIGHT_FAR_METAL = 0.5;

/** Bounces after the first hit: outdoors most light has left by the fifth;
 * a closed room lit by lamps still gains from the sixth. */
const REAL_LIGHT_BOUNCES_SUN = 5;
export const REAL_LIGHT_BOUNCES_LAMPS = 6;
/** Metal walls send light on so many times as often. They can keep nine tenths
 * of it each time, and the last bounces are what makes their holes glow. */
export const REAL_LIGHT_METAL_BOUNCES = 2;

/** Strength the owner approved the sun-lit pictures at. It is folded into the
 * light below, so that 0 stops is the approved look. */
const APPROVED_EXPOSURE = 0.88;
const lit = (r: number, g: number, b: number): Vec3 => [
  r * APPROVED_EXPOSURE,
  g * APPROVED_EXPOSURE,
  b * APPROVED_EXPOSURE,
];

/** One warm sun and one soft sky for every scene, in linear light. */
export const REAL_LIGHT_SUN: Readonly<Vec3> = lit(8.6, 6.6, 4.5);
/** The sun's angular radius. The real one is 0.27 degrees; a wider one gives
 * the soft shadow edges of light haze. */
const REAL_LIGHT_SUN_DEGREES = 1.6;
const REAL_LIGHT_SKY = {
  zenith: lit(0.17, 0.265, 0.46),
  horizon: lit(0.61, 0.6, 0.59),
  nadir: lit(0.2, 0.19, 0.18),
} as const;

/** Exposure of a lamp-lit scene that never set one. The rig's own light is
 * dim, and the classic encode would clip what the bounces add. */
export const REAL_LIGHT_LAMP_STOPS = 1;

/** On one radius of the shape the thickest mist there is takes the light down to
 * 1/e this many times over, */
const REAL_LIGHT_MIST_THICKEST = 8;
/** and thinner ones are spaced as the eye tells them apart. */
const REAL_LIGHT_MIST_POWER = 3;
/** How much more light mist sends on ahead than back, from 0 for as much to 1
 * for all of it (Henyey-Greenstein). */
export const REAL_LIGHT_MIST_AHEAD = 0.4;
/** Mist ends this many radii of the shape away from the camera. */
export const REAL_LIGHT_MIST_REACH = 12;
/** A lamp glows in it like a ball, this many times as wide as the lamp. */
export const REAL_LIGHT_MIST_LAMP = 0.7;
/** Cells of air from a picture's top to its bottom. */
export const REAL_LIGHT_AIR_ACROSS = 5;
/** Up to where the mist has taken this share of the light, they get no smaller
 * toward the camera. */
export const REAL_LIGHT_AIR_NEAR = 0.05;
/** Away from the shape they are at least this large, as a share of the way
 * to it. */
export const REAL_LIGHT_AIR_AWAY = 0.25;

/** What share of the light mist takes out of each unit of its way. */
export function realLightMistDensity(
  mist: number | undefined,
  radius: number,
): number {
  if (!mist || !(radius > 0)) return 0;
  const some = Math.min(Math.max(mist, 0), 1);
  return (REAL_LIGHT_MIST_THICKEST * some ** REAL_LIGHT_MIST_POWER) / radius;
}

/** What lights one picture. */
export interface RealLightRig {
  /** Unit vector toward the sun; ignored when the sun is black. */
  sunDir: Vec3;
  sun: Vec3;
  sunCos: number;
  zenith: Vec3;
  horizon: Vec3;
  nadir: Vec3;
  /** True when the sky is also what the camera sees behind the shape. With
   * lamps the scene's own Backdrop shows instead. */
  sky: boolean;
  lamps: readonly SurfaceDiskLight[];
  bounces: number;
}

const BLACK: Readonly<Vec3> = [0, 0, 0];

/** Whether lamps are what lights the scene. A rig without any ("Ambient
 * only") is not in the dark: it gets the sky, as on an overcast day. */
export function realLightHasLamps(
  lighting: SurfaceLighting | undefined,
): lighting is SurfaceLighting {
  return lighting !== undefined && lighting.lights.length > 0;
}

/** A scene with its own lamps is lit by them alone. Any other scene gets the
 * sky, and unless its rig is empty the sun, from its own Light direction. */
export function resolveRealLightRig(
  lightDir: Vec3,
  lighting: SurfaceLighting | undefined,
): RealLightRig {
  if (realLightHasLamps(lighting)) {
    return {
      sunDir: [0, 1, 0],
      sun: [...BLACK],
      sunCos: 1,
      zenith: [...BLACK],
      horizon: [...BLACK],
      nadir: [...BLACK],
      sky: false,
      lamps: lighting.lights,
      bounces: REAL_LIGHT_BOUNCES_LAMPS,
    };
  }
  const len = Math.hypot(...lightDir) || 1;
  return {
    sunDir: [lightDir[0] / len, lightDir[1] / len, lightDir[2] / len],
    sun: lighting ? [...BLACK] : [...REAL_LIGHT_SUN],
    sunCos: Math.cos((REAL_LIGHT_SUN_DEGREES * Math.PI) / 180),
    zenith: [...REAL_LIGHT_SKY.zenith],
    horizon: [...REAL_LIGHT_SKY.horizon],
    nadir: [...REAL_LIGHT_SKY.nadir],
    sky: true,
    lamps: [],
    bounces: REAL_LIGHT_BOUNCES_SUN,
  };
}

/** One copy's grid: `lo` is the corner of its first cell. */
export interface RealLightGrid {
  lo: Vec3;
  /** One cell's side in world units. */
  h: number;
  dim: [number, number, number];
}

/** The grid around a box: the longest side gets `cells` less the margins, and
 * the box sits in the middle of whole cells. */
export function realLightGrid(
  lo: Vec3,
  hi: Vec3,
  cells = REAL_LIGHT_CELLS,
): RealLightGrid {
  const span = [0, 1, 2].map((a) => Math.max(hi[a] - lo[a], 0));
  const margin = 2 * REAL_LIGHT_MARGIN_CELLS;
  const h = Math.max(...span, 1e-9) / (cells - margin);
  const dim = span.map((s) =>
    Math.min(cells, Math.max(margin, Math.ceil(s / h - 1e-6) + margin)),
  ) as [number, number, number];
  return {
    lo: [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2 - (dim[a] * h) / 2) as Vec3,
    h,
    dim,
  };
}

/** How far apart the cells a flood compares are, round by round: from half
 * the grid down to neighbors. */
export function realLightFloodSteps(dim: readonly number[]): number[] {
  const out: number[] = [];
  for (
    let step = 2 ** Math.ceil(Math.log2(Math.max(...dim)) - 1);
    step >= 1;
    step /= 2
  )
    out.push(step);
  return out;
}
