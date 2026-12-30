/**
 * The wire real light's WGSL and its host share: the binding numbers, the
 * tally, what every pass reads of the frame and the level being made, and the
 * packers of those uniforms. `real-light.ts` is the recipe,
 * `real-light-reference.ts` the plain CPU version this is held to, and
 * `src/surface/real-light-compute.ts` runs it.
 *
 * WHAT IS COMPILED PER SHAPE. `real-light-gpu-shape.ts` goes behind a scene's
 * own distance library and holds every pass that asks the exact shape
 * something. `real-light-gpu-flood.ts` and `real-light-gpu-paths.ts` know
 * nothing about the scene: they flood the copy with honest distances and carry
 * the light, are compiled once, and serve every shape in both dimensions.
 *
 * EVERY RESOURCE HERE IS IN GROUP 1. Group 0 stays the distance library's.
 *
 * DISTANCES IN THE COPY ARE IN CELLS, not world units, so a half float holds
 * them equally well at every zoom.
 */
import {
  REAL_LIGHT_AIR_ACROSS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_MIST_REACH,
  REAL_LIGHT_OWN_CELLS,
  type RealLightBlur,
  type RealLightGrid,
  type RealLightRig,
} from "./real-light";
import type { Vec3 } from "../shape/vec";

/** Binding numbers in group 1, one per resource across every pass. */
export const REAL_LIGHT_BINDING = {
  frame: 0,
  job: 1,
  pixels: 2,
  distance: 3,
  color: 4,
  sampler: 5,
  tally: 6,
  light: 7,
  side: 8,
  make: 9,
  scan: 10,
  cells: 11,
  seedsIn: 12,
  seedsOut: 13,
  colorOut: 14,
  packed: 15,
  probes: 16,
  noise: 17,
} as const;

/** Pixels are worked on in tiles of 8 x 8, one workgroup each. */
export const REAL_LIGHT_TILE = 8;
/** Tiles whose normals are probed at once: there is room for the probes of so
 * many. */
export const REAL_LIGHT_PROBE_TILES = 8192;
/** Cells are worked on in blocks of 4 x 4 x 4, one workgroup each. */
export const REAL_LIGHT_BLOCK = 4;
/** Rays sent up from below to find where the shape touches its floor. */
export const REAL_LIGHT_FLOOR_RAYS = 64;

/** What a camera ray sees where it meets nothing: the light's own sky, or
 * the scene's Backdrop as a gradient or a generated image. */
export const REAL_LIGHT_BEHIND = { sky: 0, gradient: 1, image: 2 } as const;

/** `job.flags`. */
export const REAL_LIGHT_JOB_FRESH = 1;
/** It is for a moving view. */
export const REAL_LIGHT_JOB_MOVING = 2;

/** Slots of the tally buffer, all u32. */
export const REAL_LIGHT_TALLY = {
  /** Rays still under way after a march job. */
  active: 0,
  /** Smallest distance an upward ray went, as float bits. */
  floor: 1,
  /** The scan's box: low x y z, then 63 minus high x y z. */
  box: 2,
  /** The floor's mean color, in 1/4096 steps, then the sample count. */
  floorColor: 8,
  /** The ball the scan covers: center and radius, as float bits. */
  region: 12,
  /** Lit cells in use (`real-light-cells.ts`), and how often there was no
   * room for one. */
  asked: 16,
  full: 17,
  /** Pixels that found no lit cell and had to light themselves. */
  alone: 18,
  /** Cells that had light and got more. */
  more: 19,
  slots: 20,
} as const;

/** A camera ray gives up after this many exact distances. */
export const REAL_LIGHT_VIEW_QUERIES = 260;
/** One of a moving view asks for this many where the copy's cells look large,
 * before the copy decides where it lands. */
export const REAL_LIGHT_LARGE_ASKS = 32;

export const LEVEL_WGSL = /* wgsl */ `
struct RealLightLevel {
  // Corner of the level's first cell, and one cell's side.
  lo: vec3f,
  h: f32,
  // Cells per axis, and the level's first slice inside the shared textures.
  dim: vec3f,
  z0: f32,
}
struct RealLightFrame {
  invProjView: mat4x4f,
  eye: vec3f,
  levelCount: u32,
  raster: vec2u,
  paths: u32,
  bounces: u32,
  // A band of a large picture: where it starts, and the whole picture's size.
  imageOffset: vec2f,
  imageExtent: vec2f,
  jitter: vec2f,
  passIndex: u32,
  lampCount: u32,
  sunDir: vec3f,
  sunCos: f32,
  sun: vec3f,
  floorOn: f32,
  zenith: vec3f,
  floorY: f32,
  horizon: vec3f,
  fadeStart: f32,
  nadir: vec3f,
  fadeEnd: f32,
  // The floor's mean color, for light that bounces off it.
  floorColor: vec3f,
  floorGlow: f32,
  floorCenter: vec2f,
  radius: f32,
  // What shows behind the shape: RL_BEHIND_*.
  behind: u32,
  atlas: vec3f,
  weight: f32,
  // Two lamps: position and radius, facing, color times intensity.
  lamps: array<vec4f, 6>,
  levels: array<RealLightLevel, ${REAL_LIGHT_MAX_LEVELS}>,
  // Mist: the share of the light it takes out of each unit of the way, how far
  // from the camera it ends, and how wide a cell of air looks from a distance
  // of 1.
  mist: f32,
  mistEnd: f32,
  airWide: f32,
  // Which of a picture's camera positions this is, from 0 on.
  view: u32,
  // A lens: which way it looks, its radius, or 0 for a single point, and how
  // far off, along that way, things are sharp.
  ahead: vec3f,
  lens: f32,
  focus: f32,
  // How far it blurs what is infinitely far off, in pixels, or 0 for not at
  // all; what share of its blur a point is spread over, and at most how far;
  // and how many pixels a coarse cell has.
  blur: f32,
  spread: f32,
  largest: f32,
  coarse: u32,
}
struct RealLightJob {
  first: u32,
  across: u32,
  steps: u32,
  flags: u32,
  // Work is taken in a scattered order, so that every job is a fair sample
  // of the cheap and the dear parts and the last one predicts the next.
  stride: u32,
  total: u32,
  // Which piece of a thick 4D slice the scan and the bake ask about. For the
  // camera rays of a moving view, after how many exact distances the copy
  // decides where they land. Lit cells have their own use for it.
  piece: u32,
  // Counts the pictures lit from cells, to tell which cells one needs. For the
  // camera rays of a moving view, the bits of the largest cell that may decide
  // so soon, at distance 1.
  stamp: u32,
}
@group(1) @binding(${REAL_LIGHT_BINDING.job}) var<uniform> job: RealLightJob;
@group(1) @binding(${REAL_LIGHT_BINDING.tally}) var<storage, read_write> rlTally: array<atomic<u32>>;

fn rlScattered(i: u32) -> u32 {
  return ((job.first + i) * job.stride) % job.total;
}
`;

/** The level a making pass works on. */
export const MAKE_WGSL = /* wgsl */ `
struct RealLightMake {
  // The level being made.
  lo: vec3f,
  h: f32,
  dim: vec3u,
  z0: u32,
  // The estimate leaps: ask around each cell as well.
  leaps: u32,
  // Words per row of packed distances.
  rowWords: u32,
  // Estimates under this many cells may be rough (a cheaper descent).
  cutoff: f32,
  // Level whose finished copy also rules cells out, or -1.
  parent: i32,
}
@group(1) @binding(${REAL_LIGHT_BINDING.make}) var<uniform> make: RealLightMake;

// The furthest a cell can say the surface is, in cells.
const RL_CELL_HOLDS = ${REAL_LIGHT_OWN_CELLS};
`;

/** Bytes of `RealLightFrame`. */
export const REAL_LIGHT_FRAME_BYTES =
  256 + 6 * 16 + REAL_LIGHT_MAX_LEVELS * 32 + 64;
export const REAL_LIGHT_JOB_BYTES = 32;
const REAL_LIGHT_MAKE_BYTES = 48;

export interface RealLightPlacedLevel extends RealLightGrid {
  /** First slice inside the shared textures. */
  z0: number;
}

export interface RealLightFrameParams {
  invProjView: ArrayLike<number>;
  eye: Vec3;
  levels: readonly RealLightPlacedLevel[];
  atlas: readonly [number, number, number];
  width: number;
  height: number;
  paths: number;
  imageOffset: readonly [number, number];
  imageExtent: readonly [number, number];
  jitter: readonly [number, number];
  pass: number;
  weight: number;
  rig: RealLightRig;
  /** One of {@link REAL_LIGHT_BEHIND}. */
  behind: number;
  floor: {
    y: number;
    fadeStart: number;
    fadeEnd: number;
    center: readonly [number, number];
    color: Vec3;
    glow: number;
  } | null;
  radius: number;
  /** What share of the light mist takes out of each unit of the way, and how
   * high the picture looks from a distance of 1; without it the air is clear. */
  mist?: { density: number; across: number };
  /** Which of the picture's camera positions this is. */
  view?: number;
  /** Without it everything is sharp. */
  blur?: RealLightBlur | null;
}

/** `RealLightFrame`, field for field. */
export function packRealLightFrame(p: RealLightFrameParams): ArrayBuffer {
  const out = new ArrayBuffer(REAL_LIGHT_FRAME_BYTES);
  const f = new Float32Array(out);
  const u = new Uint32Array(out);
  for (let i = 0; i < 16; i++) f[i] = p.invProjView[i];
  f.set(p.eye, 16);
  u[19] = p.levels.length;
  u.set([p.width, p.height, p.paths, p.rig.bounces], 20);
  f.set([...p.imageOffset, ...p.imageExtent], 24);
  f.set(p.jitter, 28);
  u[30] = p.pass;
  u[31] = p.rig.lamps.length;
  f.set([...p.rig.sunDir, p.rig.sunCos], 32);
  f.set([...p.rig.sun, p.floor ? 1 : 0], 36);
  f.set([...p.rig.zenith, p.floor?.y ?? 0], 40);
  f.set([...p.rig.horizon, p.floor?.fadeStart ?? 1], 44);
  f.set([...p.rig.nadir, p.floor?.fadeEnd ?? 2], 48);
  f.set([...(p.floor?.color ?? [0, 0, 0]), p.floor?.glow ?? 0], 52);
  f.set([...(p.floor?.center ?? [0, 0]), p.radius], 56);
  u[59] = p.behind;
  f.set([...p.atlas, p.weight], 60);
  p.rig.lamps.slice(0, 2).forEach((lamp, i) => {
    const n = Math.hypot(...lamp.normal) || 1;
    f.set([...lamp.position, lamp.radius], 64 + i * 12);
    f.set(
      lamp.normal.map((x) => x / n),
      68 + i * 12,
    );
    f.set(
      lamp.color.map((c) => c * lamp.intensity),
      72 + i * 12,
    );
  });
  f.set(packRealLightLevels(p.levels), 88);
  if (p.mist)
    f.set(
      [
        p.mist.density,
        REAL_LIGHT_MIST_REACH * p.radius,
        p.mist.across / REAL_LIGHT_AIR_ACROSS,
      ],
      88 + REAL_LIGHT_MAX_LEVELS * 8,
    );
  u[91 + REAL_LIGHT_MAX_LEVELS * 8] = p.view ?? 0;
  if (p.blur) {
    const { ahead, radius, focus, far, spread, largest, cell } = p.blur;
    f.set(
      [...ahead, radius, focus, far, spread, largest],
      92 + REAL_LIGHT_MAX_LEVELS * 8,
    );
    u[100 + REAL_LIGHT_MAX_LEVELS * 8] = cell;
  }
  return out;
}

/** `RealLightLevel`s, field for field. One that is not there has no size. */
export function packRealLightLevels(
  levels: readonly (RealLightGrid & { z0?: number })[],
): Float32Array {
  const out = new Float32Array(REAL_LIGHT_MAX_LEVELS * 8);
  levels.forEach(({ lo, h, dim, z0 = 0 }, i) => {
    out.set([...lo, h, ...dim, z0], i * 8);
  });
  return out;
}

export interface RealLightMakeParams {
  level: RealLightPlacedLevel;
  leaps: boolean;
  rowWords: number;
  cutoff: number;
  parent: number;
}

/** `RealLightMake`, field for field. */
export function packRealLightMake(p: RealLightMakeParams): ArrayBuffer {
  const out = new ArrayBuffer(REAL_LIGHT_MAKE_BYTES);
  const f = new Float32Array(out);
  const u = new Uint32Array(out);
  const i = new Int32Array(out);
  f.set([...p.level.lo, p.level.h], 0);
  u.set([...p.level.dim, p.level.z0], 4);
  u[8] = p.leaps ? 1 : 0;
  u[9] = p.rowWords;
  f[10] = p.cutoff;
  i[11] = p.parent;
  return out;
}

/** The step that visits `total` things in a scattered order: near the golden
 * ratio of them, sharing no factor with them, and small enough that the
 * shader's 32-bit product cannot overflow. */
export function realLightStride(total: number): number {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  let stride = Math.max(
    1,
    Math.min(Math.round(total * 0.618034), Math.floor(2 ** 32 / total) - 1),
  );
  while (stride > 1 && gcd(stride, total) !== 1) stride--;
  return stride;
}

/** Words per row of a level's packed distances: two half floats a word, rows
 * padded to the 256 bytes a buffer-to-texture copy wants. */
export function realLightRowWords(dimX: number): number {
  return (Math.ceil((dimX * 2) / 256) * 256) / 4;
}
