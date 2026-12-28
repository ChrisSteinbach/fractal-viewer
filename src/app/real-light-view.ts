/**
 * What a picture in real light is of and what looks at it: the words the copy,
 * its camera rays and its floor share.
 */
import { realLightBlur } from "../fractal/real-light";
import type {
  RealLightBlur,
  RealLightGrid,
  RealLightLens,
  RealLightRig,
} from "../fractal/real-light";
import type { RealLightPlacedLevel } from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";

/** One scene's shape, as the session that owns the device describes it. */
export interface RealLightShape {
  /** The distance library, `surfaceDeKernelWgsl` with `realLight`. */
  code: string;
  /** Group 0 beside the two uniforms this module keeps itself. */
  maps: GPUBuffer;
  /** The shape as a tree of boxes (`packBlocks`), all zero if it is none. */
  blocks: ArrayBuffer;
  shadeMaps: GPUBuffer;
  lut: GPUTexture;
  sampler: GPUSampler;
  balloonLut: GPUTexture | null;
  mesh: GPUTexture | null;
  /** The scene's generated Backdrop image, or null. */
  backdrop: GPUTexture | null;
  /** `Params` for the picture, and for a copy whose cells have this side:
   * the same shape, descended no deeper than such cells can show. */
  params: ArrayBuffer;
  copyParams: (cell: number) => ArrayBuffer;
  /** `ShadeParams`. */
  shade: ArrayBuffer;
  /** Radius of the shape itself. */
  radius: number;
  /** The estimate leaps near the surface, as every escape-time one does. It
   * is also cheap enough to be asked where light rays set out. */
  leaps: boolean;
  /** Searches that make up one distance: many for a thick 4D slice through
   * folds, one for every other shape. A job asks for as few as one. */
  pieces: number;
  /** Names everything the copy depends on: the shape, its slice and its
   * colors. A picture whose key repeats keeps the copy. */
  key: string;
  /** The same for a shape that is only turned, cut or colored another way, or
   * a step on in a morph. Pictures of such shapes cost about the same. */
  kin: string;
  /** Cells along a copy's longest side; a check makes do with fewer. */
  cells?: number;
}

/** What the camera looks at, and what lights it. */
export interface RealLightView {
  width: number;
  height: number;
  /** A band of a large picture: where it starts, and the whole one's size. */
  imageOffset: readonly [number, number];
  imageExtent: readonly [number, number];
  invProjView: ArrayLike<number>;
  eye: Vec3;
  /** World size of a pixel at distance 1. */
  pixelAngle: number;
  rig: RealLightRig;
  /** One of {@link REAL_LIGHT_BEHIND}. */
  behind: number;
  floor: RealLightFloor | null;
  radius: number;
  /** What share of the light mist takes out of each unit of the way; without it
   * the air is clear. */
  mist?: number;
  /** Without one everything is sharp. */
  lens?: RealLightLens | null;
}
/** What the lens does to a picture from so many camera positions. */
export function blurOf(
  { lens, pixelAngle, imageExtent }: RealLightView,
  views: number,
): RealLightBlur | null {
  const picture = { height: imageExtent[1], pixelAngle };
  return lens ? realLightBlur(lens, picture, views) : null;
}
export interface RealLightFloor {
  fadeStart: number;
  fadeEnd: number;
  center: readonly [number, number];
  glow: number;
  /** Changes whenever the floor's look does. */
  key: string;
  /** With faded maps a picture is the mean of several shapes, and they share a
   * floor ({@link sharedFloor}). The first has everything the others have. */
  shapes?: {
    /** Changes whenever its height may. */
    key: string;
    /** How much each counts, and the call that makes it the one to trace. */
    of: readonly { weight: number; choose: () => void }[];
  };
  /** Ordinary light has its floor lower. On the way from there to real light
   * it lies at this height and has come up by this share. */
  rising?: { from: number; share: number };
}

/** One camera position of a picture. */
export interface RealLightPass {
  index: number;
  /** The number of the camera position, if it has several passes. */
  view?: number;
  /** Where in the pixel it aims, and how much it counts. */
  jitter: readonly [number, number];
  weight: number;
  paths: number;
  blur?: RealLightBlur | null;
}

export interface ShapePipelines {
  scan: GPUComputePipeline;
  bake: GPUComputePipeline;
  march: GPUComputePipeline;
  probes: GPUComputePipeline;
  resolve: GPUComputePipeline;
  floorRays: GPUComputePipeline;
  floorMean: GPUComputePipeline;
}
export interface FloodPipelines {
  flood: GPUComputePipeline;
  pack: GPUComputePipeline;
}
export type RealLightCopyPipelines = ShapePipelines & FloodPipelines;

/** The copies of one shape, coarsest first, and the floor it stands on. */
export interface ShapeCopy {
  key: string;
  /** Made for a moving view, too coarse for a finished picture. */
  rough: boolean;
  /** What the first level took to make, in ms. */
  madeMs: number;
  levels: RealLightPlacedLevel[];
  floorY: number | null;
  floorKey: string | null;
  floorColor: Vec3;
}

/** A copy to be: where, and on which floor. */
export interface CopyPlan {
  grids: readonly RealLightGrid[];
  floorY: number | null;
}

/** Rays that look around and draw nothing. */
export const SURVEY_PASS: RealLightPass = {
  index: 0,
  jitter: [0.5, 0.5],
  weight: 1,
  paths: 0,
};

/** Where a view has its floor under this copy's shape. */
export function floorHeight(
  floor: RealLightFloor | null,
  { floorY }: Pick<ShapeCopy, "floorY">,
): number | null {
  if (!floor || floorY === null) return null;
  const { from, share } = floor.rising ?? { from: 0, share: 1 };
  return from * (1 - share) + floorY * share;
}
