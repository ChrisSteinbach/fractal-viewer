/**
 * The WGSL of real light, and the packers of its uniforms. `real-light.ts` is
 * the recipe, `real-light-reference.ts` the plain CPU version this is held to,
 * and `src/app/real-light-compute.ts` runs it.
 *
 * WHAT IS COMPILED PER SHAPE. {@link REAL_LIGHT_SHAPE_PASSES_WGSL} goes behind
 * a scene's own distance library (`surfaceDeKernelWgsl` with `realLight`) and
 * holds every pass that asks the exact shape something: the scan, the copy,
 * the camera rays and the color they land on. {@link REAL_LIGHT_FLOOD_WGSL}
 * and {@link REAL_LIGHT_PATHS_WGSL} know nothing about the scene. They flood
 * the copy with honest distances and carry the light, are compiled once, and
 * serve every shape in both dimensions.
 *
 * TWO MORE LIGHTS ask the shape itself. An escape-time shape is cheap enough
 * to be asked where a ray sets out ({@link REAL_LIGHT_CLOSE_PATHS_WGSL}), and
 * {@link REAL_LIGHT_EXACT_PATHS_WGSL} never uses the copy but to cross empty
 * space: the reference the others are judged against.
 *
 * EVERY RESOURCE HERE IS IN GROUP 1. Group 0 stays the distance library's.
 *
 * DISTANCES IN THE COPY ARE IN CELLS, not world units, so a half float holds
 * them equally well at every zoom.
 */
import {
  REAL_LIGHT_AIR_ACROSS,
  REAL_LIGHT_CLOSE_CELLS,
  REAL_LIGHT_CLOSE_POINTS,
  REAL_LIGHT_CLOSE_QUERIES,
  REAL_LIGHT_FAR_METAL,
  REAL_LIGHT_GRAIN,
  REAL_LIGHT_LIFT_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_METAL_BOUNCES,
  REAL_LIGHT_METAL_SHINE,
  REAL_LIGHT_MIST_REACH,
  REAL_LIGHT_OVER_CELLS,
  REAL_LIGHT_OWN_CELLS,
  REAL_LIGHT_RELIFT_CELLS,
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_SCAN_REACH_CELLS,
  REAL_LIGHT_SEED_CELLS,
  REAL_LIGHT_SMOOTHEST,
  REAL_LIGHT_SOLID_CELLS,
  REAL_LIGHT_SOLID_CELLS_LEAPING,
  REAL_LIGHT_TAP_CELLS,
  REAL_LIGHT_TOUCH_CELLS,
  REAL_LIGHT_UNDER_CELLS,
  type RealLightBlur,
  type RealLightGrid,
  type RealLightRig,
} from "./real-light";
import type { Vec3 } from "./types";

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

const LEVEL_WGSL = /* wgsl */ `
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
const MAKE_WGSL = /* wgsl */ `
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

/** Reading the copy, the camera ray, the sky and the floor: shared by the
 * shape's own passes and the light. */
const PICTURE_WGSL = /* wgsl */ `
@group(1) @binding(${REAL_LIGHT_BINDING.frame}) var<uniform> rl: RealLightFrame;
@group(1) @binding(${REAL_LIGHT_BINDING.pixels}) var<storage, read_write> rlPixels: array<vec4u>;
@group(1) @binding(${REAL_LIGHT_BINDING.distance}) var rlDistanceTex: texture_3d<f32>;
@group(1) @binding(${REAL_LIGHT_BINDING.color}) var rlColorTex: texture_3d<f32>;
@group(1) @binding(${REAL_LIGHT_BINDING.sampler}) var rlSampler: sampler;
@group(1) @binding(${REAL_LIGHT_BINDING.light}) var<storage, read_write> rlLight: array<vec4f>;

// The reach of a search that must not stop short.
const RL_FAR = 1.0e30;
const RL_BEHIND_SKY = ${REAL_LIGHT_BEHIND.sky}u;
const RL_BEHIND_IMAGE = ${REAL_LIGHT_BEHIND.image}u;
const RL_OPEN = 0u;
const RL_SHAPE = 1u;
const RL_FLOOR = 2u;

fn rlPixelOf(tile: u32, local: vec2u) -> vec2u {
  let i = rlScattered(tile);
  return vec2u(i % job.across, i / job.across) * ${REAL_LIGHT_TILE}u + local;
}

fn rlHash(x: u32) -> u32 {
  let v = x * 747796405u + 2891336453u;
  let w = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (w >> 22u) ^ w;
}
fn rlSequence(start: u32, i: u32, step: u32) -> f32 {
  return f32((start + i * step) >> 8u) / 16777216.0;
}
// Two directions square to n and to each other, and n.
fn rlBasis(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(
    vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x),
    vec3f(b, s + n.y * n.y * a, -n.y),
    n
  );
}
// The number of a pixel in the whole picture, which its random numbers start
// from: a band of a large picture then draws the numbers the whole would.
fn rlPixelNumber(px: vec2u) -> u32 {
  let whole = vec2u(vec2f(px) + rl.imageOffset);
  return whole.y * u32(rl.imageExtent.x) + whole.x;
}

// Evenly spread points in a square, in a random order that keeps every run of
// 2, 4, 8 and so on of them evenly spread (Sobol points, Owen scrambled).
fn rlScramble(x: u32, seed: u32) -> u32 {
  var v = reverseBits(x) + seed;
  v ^= v * 0x6c50b47cu;
  v ^= v * 0xb82f1e52u;
  v ^= v * 0xc7afe638u;
  v ^= v * 0x8d22f6e6u;
  return reverseBits(v);
}
fn rlSpreadPoint(i: u32, seed: u32) -> vec2f {
  let at = rlScramble(i, seed);
  var y = 0u;
  var column = 0x80000000u;
  for (var rest = at; rest != 0u; rest >>= 1u) {
    y ^= select(0u, column, (rest & 1u) != 0u);
    column ^= column >> 1u;
  }
  let p = vec2u(
    rlScramble(reverseBits(at), rlHash(seed)),
    rlScramble(y, rlHash(seed + 1u))
  );
  return vec2f(p >> vec2u(8u)) / 16777216.0;
}
struct RealLightRay {
  ro: vec3f,
  rd: vec3f,
}
// A pixel's ray at this camera position. With a lens it starts anywhere on the
// lens, and all of them meet where things are sharp.
fn rlCamera(px: vec2u) -> RealLightRay {
  let ndc = (vec2f(px) + rl.imageOffset + rl.jitter) / rl.imageExtent * 2.0 - 1.0;
  let nearP = rl.invProjView * vec4f(ndc, -1.0, 1.0);
  let farP = rl.invProjView * vec4f(ndc, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  if (rl.lens <= 0.0) {
    return RealLightRay(rl.eye, rd);
  }
  let point = rlSpreadPoint(rl.view, rlHash(rlPixelNumber(px) * 3u + 29u));
  let r = rl.lens * sqrt(point.x);
  let turn = 6.2831853 * point.y;
  let on = rlBasis(rl.ahead) * vec3f(r * cos(turn), r * sin(turn), 0.0);
  let sharp = rd * (rl.focus / dot(rd, rl.ahead));
  return RealLightRay(rl.eye + on, normalize(sharp - on));
}

fn rlInverse(rd: vec3f) -> vec3f {
  return 1.0 / select(rd, vec3f(1.0e-7), abs(rd) < vec3f(1.0e-7));
}

// Where a ray enters and leaves a level, half a cell in from its edge.
fn rlSpan(l: u32, ro: vec3f, inv: vec3f) -> vec2f {
  let level = rl.levels[l];
  let a = (level.lo + 0.5 * level.h - ro) * inv;
  let b = (level.lo + (level.dim - 0.5) * level.h - ro) * inv;
  let near = min(a, b);
  let far = max(a, b);
  return vec2f(max(near.x, max(near.y, near.z)), min(far.x, min(far.y, far.z)));
}

// The finest level that holds p, or -1 outside them all.
fn rlLevelAt(p: vec3f) -> i32 {
  for (var l = i32(rl.levelCount) - 1; l >= 0; l--) {
    let level = rl.levels[l];
    let q = (p - level.lo) / level.h;
    if (all(q >= vec3f(0.5)) && all(q <= level.dim - 0.5)) {
      return l;
    }
  }
  return -1;
}

fn rlCopyUv(l: u32, p: vec3f) -> vec3f {
  let level = rl.levels[l];
  let q = clamp((p - level.lo) / level.h, vec3f(0.5), level.dim - 0.5);
  return (q + vec3f(0.0, 0.0, level.z0)) / rl.atlas;
}

// Distance to the shape, in cells of level l.
fn rlDistanceAt(l: u32, p: vec3f) -> f32 {
  return textureSampleLevel(rlDistanceTex, rlSampler, rlCopyUv(l, p), 0.0).x;
}

// How much of the light behind it the mist lets through on so long a way.
fn rlThrough(t: f32) -> f32 {
  return select(1.0, exp(-rl.mist * min(t, rl.mistEnd)), rl.mist > 0.0);
}

fn rlSky(rd: vec3f) -> vec3f {
  return select(
    mix(rl.horizon, rl.nadir, smoothstep(0.0, 0.25, -rd.y)),
    mix(rl.horizon, rl.zenith, pow(clamp(rd.y, 0.0, 1.0), 0.55)),
    rd.y >= 0.0
  );
}

// Distance along a ray to the floor, or -1. The floor has no underside.
fn rlFloorT(ro: vec3f, rd: vec3f) -> f32 {
  if (rl.floorOn < 0.5 || rd.y > -1.0e-5 || ro.y <= rl.floorY) {
    return -1.0;
  }
  return (rl.floorY - ro.y) / rd.y;
}

// The squared roughness of a finish: that of a highlight as wide as its
// exponent makes it, which is tighter on metal than the finish says.
fn rlGloss(shininess: f32, metal: f32) -> f32 {
  let shine = shininess * mix(1.0, ${REAL_LIGHT_METAL_SHINE}.0, metal);
  return max(sqrt(2.0 / (shine + 2.0)), ${REAL_LIGHT_SMOOTHEST});
}
fn rlOctEncode(n: vec3f) -> vec2f {
  let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
  let folded = (1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  return select(folded, p, n.z >= 0.0);
}
fn rlOctDecode(e: vec2f) -> vec3f {
  let z = 1.0 - abs(e.x) - abs(e.y);
  let folded = (1.0 - abs(e.yx)) * select(vec2f(-1.0), vec2f(1.0), e >= vec2f(0.0));
  return normalize(vec3f(select(folded, e, z >= 0.0), z));
}
`;

/** What every pass that works on a picture begins with. */
export const REAL_LIGHT_PICTURE_WGSL = LEVEL_WGSL + PICTURE_WGSL;

/** The passes that ask the exact shape. They call the realLight* functions a
 * distance library emits for them (`surface-de-gpu.ts`, `realLight`). */
export const REAL_LIGHT_SHAPE_PASSES_WGSL = /* wgsl */ `${REAL_LIGHT_PICTURE_WGSL}${MAKE_WGSL}
@group(1) @binding(${REAL_LIGHT_BINDING.scan}) var<storage, read_write> rlScan: array<f32>;
@group(1) @binding(${REAL_LIGHT_BINDING.cells}) var<storage, read_write> rlCells: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.seedsOut}) var<storage, read_write> rlSeedsOut: array<u32>;

const RL_SCAN = ${REAL_LIGHT_SCAN_CELLS}u;

// The shape's own box, and a rough distance everywhere around it.
@compute @workgroup_size(64)
fn realLightScan(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let i = rlScattered(wid.x) * 64u + li;
  let region = realLightRegion();
  if (i < 4u) {
    atomicStore(&rlTally[${REAL_LIGHT_TALLY.region}u + i], bitcast<u32>(region[i]));
  }
  let c = vec3u(i % RL_SCAN, (i / RL_SCAN) % RL_SCAN, i / (RL_SCAN * RL_SCAN));
  let h = 2.0 * region.w / f32(RL_SCAN);
  let p = region.xyz - region.w + (vec3f(c) + 0.5) * h;
  let reach = ${REAL_LIGHT_SEED_CELLS} * h;
  var d = 0.0;
  if (realLightKnown(p)) {
    d = select(rlScan[i], ${REAL_LIGHT_SCAN_REACH_CELLS} * h, job.piece == 0u);
    d = min(d, realLightPiece(p, reach / params.stepScale, d / params.stepScale, job.piece, li) * params.stepScale);
    if (d < reach) {
      // The estimate stopped at the first piece this close: how close the
      // shape really is, nobody knows.
      d = 0.0;
      for (var a = 0u; a < 3u; a++) {
        atomicMin(&rlTally[${REAL_LIGHT_TALLY.box}u + a], c[a]);
        atomicMin(&rlTally[${REAL_LIGHT_TALLY.box + 3}u + a], RL_SCAN - 1u - c[a]);
      }
    }
  }
  rlScan[i] = d;
}

// One level of the copy: per cell the estimate's distance and, where the cell
// can hold surface, the surface's color and a seed for the flood.
@compute @workgroup_size(64)
fn realLightBake(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let blocks = (make.dim + ${REAL_LIGHT_BLOCK - 1}u) / ${REAL_LIGHT_BLOCK}u;
  let b = rlScattered(wid.x);
  let block = vec3u(b % blocks.x, (b / blocks.x) % blocks.y, b / (blocks.x * blocks.y));
  let c = block * ${REAL_LIGHT_BLOCK}u + vec3u(li % 4u, (li / 4u) % 4u, li / 16u);
  if (any(c >= make.dim)) {
    return;
  }
  let at = (c.z * make.dim.y + c.y) * make.dim.x + c.x;
  let p = make.lo + (vec3f(c) + 0.5) * make.h;
  let seed = ${REAL_LIGHT_SEED_CELLS} * make.h;
  // Empty for certain: the nearest scanned point is further from the shape
  // than this cell is from that point. (The hair settles which of two equally
  // near points that is.) A leaping estimate falls short, so its scan would
  // only pass cells over with less than their own points can tell.
  let region = realLightRegion();
  let scanLo = region.xyz - region.w;
  let scanH = 2.0 * region.w / f32(RL_SCAN);
  let s = vec3u(clamp(floor((p - scanLo) / scanH + 0.001), vec3f(0.0), vec3f(f32(RL_SCAN) - 1.0)));
  let sp = scanLo + (vec3f(s) + 0.5) * scanH;
  var empty = make.leaps == 0u &&
    rlScan[(s.z * RL_SCAN + s.y) * RL_SCAN + s.x] > distance(p, sp) + seed;
  if (!empty && make.parent >= 0) {
    let l = u32(make.parent);
    empty = (rlDistanceAt(l, p) - 1.0) * rl.levels[l].h > seed;
  }
  var own = ${REAL_LIGHT_SEED_CELLS};
  var color = vec3f(0.0);
  var metal = 0.0;
  if (!empty) {
    // A thick slice takes a job per piece: until the last one, the least
    // distance so far and its place in the slice wait where the cell's color
    // and seed will go.
    var near = 1.02 * RL_CELL_HOLDS * make.h / params.stepScale;
    var place = 0.0;
    if (job.piece > 0u) {
      near = bitcast<f32>(rlSeedsOut[at]);
      place = bitcast<f32>(rlCells[at]);
    }
    // Nothing is nearer than inside.
    if (near > 0.0) {
      let one = realLightPiece(p, make.cutoff * make.h / params.stepScale, near, job.piece, li);
      if (one < near) {
        near = one;
        place = realLightFound();
      }
    }
    if (job.piece + 1u < realLightPieces()) {
      rlSeedsOut[at] = bitcast<u32>(near);
      rlCells[at] = bitcast<u32>(place);
      return;
    }
    var d = near * params.stepScale;
    // An escape-time estimate leaps from one iteration count to the next, and
    // falls short of the distance wherever its slope is under one. Four more
    // points tell the slope, and bound the distance from around.
    if (make.leaps != 0u) {
      let k = vec2f(1.0, -1.0) * 0.57735;
      let e = ${REAL_LIGHT_TAP_CELLS} * make.h;
      let near = vec4f(
        realLightDistance(p + k.xyy * e, 0.0, RL_FAR, li),
        realLightDistance(p + k.yyx * e, 0.0, RL_FAR, li),
        realLightDistance(p + k.yxy * e, 0.0, RL_FAR, li),
        realLightDistance(p + k.xxx * e, 0.0, RL_FAR, li)
      );
      let g = k.xyy * near.x + k.yyx * near.y + k.yxy * near.z + k.xxx * near.w;
      let slope = clamp(length(g) * 0.75 / e, 0.08, 1.0);
      let least = min(min(near.x, near.y), min(near.z, near.w));
      d = min(d / params.stepScale, least + e * slope) / slope;
    }
    own = d / make.h;
    if (own < ${REAL_LIGHT_SEED_CELLS}) {
      realLightLookAt(place);
      let base = realLightBase(p, make.h / max(params.pixelEps, 1.0e-7), vec3f(0.0, 0.0, -1.0), li);
      color = clamp(base.color, vec3f(0.0), vec3f(1.0));
      metal = clamp(base.fa.z, 0.0, 1.0);
    }
  }
  rlCells[at] = pack4x8unorm(vec4f(color, clamp(own / RL_CELL_HOLDS, 0.0, 1.0)));
  rlSeedsOut[at] = select(
    0xffffffffu,
    c.x | (c.y << 10u) | (c.z << 20u) | (u32(metal * 3.0 + 0.5) << 30u),
    own < ${REAL_LIGHT_SEED_CELLS}
  );
}

// --- camera rays ---------------------------------------------------------
// A ray's state between jobs: t, the last t outside the shape, one word for
// its phase, the piece it asks about next and the number of exact distances so
// far, and last the least of the pieces so far or, from its first touch on,
// that point's place in the slice.
const RL_FRESH = 0u;
const RL_MARCH = 1u;
const RL_CLOSE = 2u;
const RL_HIT = 3u;
const RL_MISS = 4u;

fn rlEps(t: f32) -> f32 {
  return max(params.pixelEps * t, params.hitFloorEps) * realLightEpsScale();
}

// Skip empty space with the copy, then finish on the exact shape. Makes at
// most job.steps searches, so no job can run long on a costly shape.
//
// Rays that graze the surface ask many times. They are few, but the longest of
// them sets the time of a whole picture. In a moving view the copy finishes
// them: its surface is half a cell out. Where a cell looks large that would melt
// the shape and close its openings, so a ray asks more often there.
fn rlAdvance(ro: vec3f, rd: vec3f, reach: f32, before: vec4u, li: u32) -> vec4u {
  var phase = select(before.z & 15u, RL_FRESH, (job.flags & ${REAL_LIGHT_JOB_FRESH}u) != 0u);
  if (phase >= RL_HIT) {
    return before;
  }
  let inv = rlInverse(rd);
  let span = rlSpan(0u, ro, inv);
  let whole = vec2f(span.x, min(span.y, reach));
  let pieces = realLightPieces();
  var t = bitcast<f32>(before.x);
  var prev = bitcast<f32>(before.y);
  var piece = (before.z >> 4u) & 15u;
  var asked = before.z >> 8u;
  var kept = bitcast<f32>(before.w);
  if (phase == RL_FRESH) {
    t = max(whole.x, 0.0);
    prev = t;
    piece = 0u;
    asked = 0u;
    phase = select(RL_MARCH, RL_MISS, whole.y <= t);
  }
  var left = job.steps;
  for (var i = 0u; i < 600u * pieces && phase == RL_MARCH; i++) {
    if (t >= whole.y) {
      phase = RL_MISS;
      break;
    }
    let p = ro + rd * t;
    let l = u32(max(rlLevelAt(p), 0));
    let h = rl.levels[l].h;
    let g = rlDistanceAt(l, p);
    if (g > 3.0) {
      // Empty: trust the copy, but not past the edge of a finer level, which
      // knows nothing of the shape outside it.
      prev = t;
      t += min((g - 2.0) * h, max(rlSpan(l, ro, inv).y - t, 0.0) + 0.02 * h);
      continue;
    }
    let small = h <= bitcast<f32>(job.stamp) * t;
    let enough = select(max(job.piece, ${REAL_LIGHT_LARGE_ASKS}u), job.piece, small);
    if (asked >= enough && (job.flags & ${REAL_LIGHT_JOB_MOVING}u) != 0u) {
      if (g < 0.5) {
        kept = 0.0;
        phase = RL_HIT;
        break;
      }
      t += max(0.95 * g, 0.35) * h;
      continue;
    }
    if (left == 0u) {
      break;
    }
    left--;
    let eps = rlEps(t);
    // The copy vouches for no longer a step than this.
    let stride = (max(g, 0.0) + 0.5) * h;
    if (piece == 0u) {
      kept = max(stride / params.stepScale, 2.0 * eps);
    }
    kept = min(kept, realLightPiece(p, eps, kept, piece, li));
    if (kept >= eps && piece + 1u < pieces) {
      piece++;
      continue;
    }
    piece = 0u;
    asked++;
    if (kept < eps) {
      kept = realLightFound();
      // Came in on a long step: go back to the first surface.
      phase = select(RL_CLOSE, RL_HIT, t - prev <= 3.0 * eps);
      break;
    }
    if (asked > ${REAL_LIGHT_VIEW_QUERIES}u) {
      phase = RL_MISS;
      break;
    }
    prev = t;
    t += min(kept * params.stepScale, stride);
  }
  for (var k = 0u; k < 12u * pieces && phase == RL_CLOSE && left > 0u; k++) {
    if (t - prev <= rlEps(t)) {
      phase = RL_HIT;
      break;
    }
    left--;
    let m = 0.5 * (prev + t);
    let eps = rlEps(m);
    if (realLightPiece(ro + rd * m, eps, 2.0 * eps, piece, li) < eps) {
      t = m;
      kept = realLightFound();
      piece = 0u;
    } else if (piece + 1u < pieces) {
      piece++;
    } else {
      prev = m;
      piece = 0u;
    }
  }
  if (phase == RL_CLOSE && left > 0u) {
    phase = RL_HIT;
  }
  return vec4u(
    bitcast<u32>(t),
    bitcast<u32>(prev),
    phase | (piece << 4u) | (asked << 8u),
    bitcast<u32>(kept)
  );
}

@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightMarch(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  let at = px.y * rl.raster.x + px.x;
  let ray = rlCamera(px);
  let after = rlAdvance(ray.ro, ray.rd, 1.0e9, rlPixels[at], li);
  rlPixels[at] = after;
  if ((after.z & 15u) < RL_HIT) {
    atomicAdd(&rlTally[${REAL_LIGHT_TALLY.active}u], 1u);
  }
}

// Rays straight up from under the shape: the shortest one finds the floor.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightFloorRays(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= vec2u(${REAL_LIGHT_FLOOR_RAYS}u))) {
    return;
  }
  let at = px.y * ${REAL_LIGHT_FLOOR_RAYS}u + px.x;
  let level = rl.levels[0];
  let u = (vec2f(px) + 0.5) / f32(${REAL_LIGHT_FLOOR_RAYS}u);
  let size = level.dim * level.h;
  let ro = level.lo + vec3f(u.x * size.x, 0.5 * level.h, u.y * size.z);
  // No higher than the lowest point any ray has found so far.
  let lowest = atomicLoad(&rlTally[${REAL_LIGHT_TALLY.floor}u]);
  let reach = select(bitcast<f32>(lowest), 1.0e9, lowest == 0xffffffffu);
  let after = rlAdvance(ro, vec3f(0.0, 1.0, 0.0), reach, rlPixels[at], li);
  rlPixels[at] = after;
  let phase = after.z & 15u;
  if (phase < RL_HIT) {
    atomicAdd(&rlTally[${REAL_LIGHT_TALLY.active}u], 1u);
  } else if (phase == RL_HIT) {
    atomicMin(&rlTally[${REAL_LIGHT_TALLY.floor}u], after.x);
  }
}

// The floor's color averaged over its patterned part.
@compute @workgroup_size(64)
fn realLightFloorMean(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let i = wid.x * 64u + li;
  let r = rl.fadeStart * sqrt((f32(i) + 0.5) / 4096.0);
  let a = 2.399963 * f32(i);
  let hp = vec3f(rl.floorCenter.x + r * cos(a), rl.floorY, rl.floorCenter.y + r * sin(a));
  let c = realLightFloorColor(hp, 0.0) * 4096.0;
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.floorColor}u], u32(c.x));
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.floorColor + 1}u], u32(c.y));
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.floorColor + 2}u], u32(c.z));
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.floorColor + 3}u], 1u);
}

@group(1) @binding(${REAL_LIGHT_BINDING.side}) var<storage, read_write> rlSide: array<vec2u>;

// The picture's side information, summed over its passes: how much of the
// pixel is covered, how much of it is live backdrop, and the nearest covered
// focus. The first pass starts both sums. With a lens every camera position
// starts a light of its own, which is put away before the next.
fn rlRemember(at: u32, behind: vec3f, coverage: f32, coc: f32) {
  let open = (1.0 - coverage) * rlThrough(RL_FAR);
  let live = select(open, 0.0, rl.behind == RL_BEHIND_SKY);
  var light = rlLight[at];
  var side = rlSide[at];
  if (rl.passIndex == 0u || rl.blur > 0.0) {
    light = vec4f(0.0);
  }
  if (rl.passIndex == 0u) {
    side = vec2u(0u, 255u);
  }
  rlLight[at] = light + vec4f(behind * open, 1.0) * rl.weight;
  side.x += u32(coverage * 255.0 + 0.5) + (u32(live * 255.0 + 0.5) << 16u);
  if (coverage > 0.0) {
    side.y = min(side.y, u32(clamp(coc, 0.0, 1.0) * 255.0 + 0.5));
  }
  rlSide[at] = side;
}

// Four a pixel. As parts of a vector they could overwrite each other: a write to
// one part may touch the whole.
@group(1) @binding(${REAL_LIGHT_BINDING.probes}) var<storage, read_write> rlProbes: array<f32>;

// How far along its ray a pixel sees the floor, and how far the shape: what
// is not there, or hidden by the other, is below zero.
fn rlFloorAndShape(state: vec4u, ro: vec3f, rd: vec3f) -> vec2f {
  let t = select(-1.0, bitcast<f32>(state.x), (state.z & 15u) == RL_HIT);
  let ft = rlFloorT(ro, rd);
  let floorFirst = ft > 0.0 && (t < 0.0 || ft < t);
  return select(vec2f(-1.0, t), vec2f(ft, -1.0), floorFirst);
}

// The four probes of each pixel's normal, wid.y saying which. Each has a
// thread of its own: a picture of a costly shape waits for its slowest thread,
// and one that makes all four takes four times as long.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightProbeNormals(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  let state = rlPixels[px.y * rl.raster.x + px.x];
  let ray = rlCamera(px);
  let rd = ray.rd;
  let t = rlFloorAndShape(state, ray.ro, rd).y;
  if (t < 0.0) {
    return;
  }
  realLightLookAt(bitcast<f32>(state.w));
  let moving = (job.flags & ${REAL_LIGHT_JOB_MOVING}u) != 0u;
  let near = realLightProbe(wid.y, ray.ro + rd * t, t, rd, moving, li);
  rlProbes[(wid.x * ${REAL_LIGHT_TILE ** 2}u + li) * 4u + wid.y] = near;
}

// What each camera ray landed on, with today's color and normal. Whatever
// shows behind it is added to the picture here; the light pass adds the rest.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightResolve(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  realLightBegin(li);
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  let at = px.y * rl.raster.x + px.x;
  let state = rlPixels[at];
  let ray = rlCamera(px);
  let ro = ray.ro;
  let rd = ray.rd;
  let seen = rlFloorAndShape(state, ro, rd);
  let ft = seen.x;
  let t = seen.y;
  let floorFirst = ft > 0.0;
  var behind = rl.horizon;
  if (rl.behind != RL_BEHIND_SKY) {
    behind = realLightBackdrop(px.x, px.y, rl.behind == RL_BEHIND_IMAGE);
  } else if (!floorFirst) {
    behind = rlSky(rd);
  }
  if (floorFirst) {
    let hp = ro + rd * ft;
    let coverage = 1.0 - smoothstep(rl.fadeStart, rl.fadeEnd, distance(hp.xz, rl.floorCenter));
    let color = realLightFloorColor(hp, ft);
    rlPixels[at] = vec4u(
      bitcast<u32>(ft),
      0u,
      pack4x8unorm(vec4f(pow(color, vec3f(1.0 / 2.2)), coverage)),
      select(RL_OPEN, RL_FLOOR, coverage > 0.0) << 30u
    );
    rlRemember(at, behind, coverage, surfaceCoc(dot(hp - ro, params.fwd)));
    return;
  }
  if (t < 0.0) {
    rlPixels[at] = vec4u(0u, 0u, 0u, RL_OPEN << 30u);
    rlRemember(at, behind, 0.0, 1.0);
    return;
  }
  let pos = ro + rd * t;
  realLightLookAt(bitcast<f32>(state.w));
  let base = realLightBase(pos, t, rd, li);
  let first = (wid.x * ${REAL_LIGHT_TILE ** 2}u + li) * 4u;
  let probes = vec4f(rlProbes[first], rlProbes[first + 1u], rlProbes[first + 2u], rlProbes[first + 3u]);
  var n = realLightNormalOf(probes, pos, t, rd, li);
  if (dot(n, rd) > 0.0) {
    n = normalize(n - rd * (dot(n, rd) * 1.02));
  }
  // A see-through finish shows the backdrop, least of all at its edges.
  let head = mix(0.04, 1.0, clamp(base.fa.z, 0.0, 1.0));
  let edge = head + (1.0 - head) * pow(1.0 - clamp(-dot(n, rd), 0.0, 1.0), 5.0);
  let coverage = realLightCoverage(pos) * (1.0 - clamp(base.fb.x, 0.0, 1.0) * (1.0 - edge));
  let metal = clamp(base.fa.z, 0.0, 1.0);
  let finish = vec3u(vec3f(
    sqrt(rlGloss(base.fa.y, metal)),
    metal,
    clamp(max(base.fa.x / 0.8, 0.5 * base.fa.w), 0.0, 1.0)
  ) * 1023.0 + 0.5);
  rlPixels[at] = vec4u(
    bitcast<u32>(t),
    pack2x16snorm(rlOctEncode(n)),
    pack4x8unorm(vec4f(clamp(base.color, vec3f(0.0), vec3f(1.0)), coverage)),
    finish.x | (finish.y << 10u) | (finish.z << 20u) | (RL_SHAPE << 30u)
  );
  rlRemember(at, behind, coverage, surfaceCoc(dot(pos - ro, params.fwd)));
}
`;

/** The flood and the packing, the same for every shape. */
export const REAL_LIGHT_FLOOD_WGSL = /* wgsl */ `${LEVEL_WGSL}${MAKE_WGSL}
@group(1) @binding(${REAL_LIGHT_BINDING.cells}) var<storage, read_write> rlCells: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.seedsIn}) var<storage, read> rlSeedsIn: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.seedsOut}) var<storage, read_write> rlSeedsOut: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.packed}) var<storage, read_write> rlPacked: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.colorOut}) var rlColorOut: texture_storage_3d<rgba8unorm, write>;

fn rlCellIndex(c: vec3u) -> u32 {
  return (c.z * make.dim.y + c.y) * make.dim.x + c.x;
}
fn rlSeedCell(s: u32) -> vec3i {
  return vec3i(i32(s & 1023u), i32((s >> 10u) & 1023u), i32((s >> 20u) & 1023u));
}

// Jump flooding, one round: take over the nearest seed any of the 26
// neighbors job.steps cells away knows. All in whole numbers, so every device
// and the CPU agree exactly.
@compute @workgroup_size(${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK})
fn realLightFlood(@builtin(global_invocation_id) gid: vec3u) {
  let c = gid + vec3u(0u, 0u, job.first * ${REAL_LIGHT_BLOCK}u);
  if (any(c >= make.dim)) {
    return;
  }
  let here = vec3i(c);
  var best = rlSeedsIn[rlCellIndex(c)];
  var nearest = 0x7fffffff;
  if (best != 0xffffffffu) {
    let v = rlSeedCell(best) - here;
    nearest = dot(v, v);
  }
  let dim = vec3i(make.dim);
  for (var z = -1; z <= 1; z++) {
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let q = here + vec3i(x, y, z) * i32(job.steps);
        if (any(q < vec3i(0)) || any(q >= dim)) {
          continue;
        }
        let s = rlSeedsIn[rlCellIndex(vec3u(q))];
        if (s == 0xffffffffu) {
          continue;
        }
        let v = rlSeedCell(s) - here;
        let d = dot(v, v);
        if (d < nearest) {
          nearest = d;
          best = s;
        }
      }
    }
  }
  rlSeedsOut[rlCellIndex(c)] = best;
}

// A cell's final distance in cells: its own estimate, which is sharper than a
// cell, as far as the flood's distance bears it out.
fn rlMerged(c: vec3u) -> f32 {
  let s = rlSeedsIn[rlCellIndex(c)];
  let own = unpack4x8unorm(rlCells[rlCellIndex(c)]).w * RL_CELL_HOLDS;
  if (s == 0xffffffffu) {
    return 1000.0;
  }
  let away = length(vec3f(rlSeedCell(s) - vec3i(c)));
  return clamp(own, max(away - ${REAL_LIGHT_UNDER_CELLS}, 0.0), away + ${REAL_LIGHT_OVER_CELLS});
}

// Two cells per invocation, because the copy packs two half floats a word.
@compute @workgroup_size(${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK})
fn realLightPack(@builtin(global_invocation_id) gid: vec3u) {
  let c = vec3u(gid.x * 2u, gid.y, gid.z + job.first * ${REAL_LIGHT_BLOCK}u);
  if (any(c >= make.dim)) {
    return;
  }
  var pair = vec2f(0.0);
  for (var i = 0u; i < 2u; i++) {
    let q = vec3u(c.x + i, c.y, c.z);
    if (q.x >= make.dim.x) {
      break;
    }
    pair[i] = rlMerged(q);
    let s = rlSeedsIn[rlCellIndex(q)];
    var color = vec4f(0.0);
    if (s != 0xffffffffu) {
      let source = vec3u(rlSeedCell(s));
      color = vec4f(unpack4x8unorm(rlCells[rlCellIndex(source)]).xyz, f32(s >> 30u) / 3.0);
    }
    textureStore(rlColorOut, vec3u(q.x, q.y, q.z + make.z0), color);
  }
  rlPacked[(c.z * make.dim.y + c.y) * make.rowWords + gid.x] = pack2x16float(pair);
}

`;

/** Light along straight lines and off surfaces: everything about a path but
 * what it runs into, which the two texts below answer. */
const LIGHT_HEAD_WGSL = /* wgsl */ `
const PI = 3.14159265;
var<private> rlRandomState: u32;
// Evenly spread numbers for the choices that matter most, then plain random.
var<private> rlEven: array<f32, 8>;
var<private> rlEvenAt: u32;
var<private> rlEvenCount: u32;

fn rlRandom() -> f32 {
  if (rlEvenAt < rlEvenCount) {
    rlEvenAt++;
    return rlEven[rlEvenAt - 1u];
  }
  rlRandomState = rlHash(rlRandomState);
  return f32(rlRandomState >> 8u) / 16777216.0;
}

struct RealLightMaterial {
  // Linear color, reflectance head on, squared roughness, metal share.
  color: vec3f,
  f0: vec3f,
  a: f32,
  metal: f32,
}
fn rlMatte(color: vec3f) -> RealLightMaterial {
  return RealLightMaterial(color, vec3f(0.0), 1.0, 0.0);
}

fn rlGgx(nh: f32, a: f32) -> f32 {
  let a2 = a * a;
  let d = nh * nh * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}
// What a rough coat gets back by light that bounces more than once inside its
// roughness, as a share of what bounces once. A fit: a white metal then mirrors
// all light, within 2% for each a a finish can have, 4% at the very edge.
fn rlRebound(a: f32, nv: f32) -> f32 {
  let t = nv / (nv + a);
  return t * (0.673 - 0.829 * t + 0.137 * nv) + a * nv * (2.712 * a - 0.76 * nv);
}
// How much of light from l a surface sends toward v, cosine included.
fn rlReflect(m: RealLightMaterial, n: vec3f, v: vec3f, l: vec3f) -> vec3f {
  let nl = dot(n, l);
  if (nl <= 0.0) {
    return vec3f(0.0);
  }
  let nv = max(dot(n, v), 1.0e-4);
  let half = normalize(v + l);
  let nh = max(dot(n, half), 0.0);
  let vh = max(dot(v, half), 0.0);
  let fresnel = m.f0 + (1.0 - m.f0) * pow(1.0 - vh, 5.0) * step(1.0e-6, max(m.f0.x, max(m.f0.y, m.f0.z)));
  let a2 = m.a * m.a;
  let visible = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2) + 1.0e-7);
  let coat = fresnel * rlGgx(nh, m.a) * visible * (1.0 + m.f0 * rlRebound(m.a, nv));
  let body = m.color * (1.0 - m.metal) * (1.0 - max(fresnel.x, max(fresnel.y, fresnel.z))) / PI;
  return (body + coat) * nl;
}
fn rlCoatChance(m: RealLightMaterial, nv: f32) -> f32 {
  let f0 = max(m.f0.x, max(m.f0.y, m.f0.z));
  if (f0 <= 0.0) {
    return 0.0;
  }
  if (m.metal > 0.99) {
    return 1.0;
  }
  return clamp(f0 + (1.0 - f0) * pow(1.0 - nv, 5.0) + m.metal, 0.12, 0.9);
}
fn rlCosine(n: vec3f) -> vec3f {
  let r = sqrt(rlRandom());
  let a = 2.0 * PI * rlRandom();
  return normalize(rlBasis(n) * vec3f(r * cos(a), r * sin(a), sqrt(max(0.0, 1.0 - r * r))));
}
// A facet normal seen from v, chosen as often as it is seen.
fn rlFacet(v: vec3f, n: vec3f, a: f32) -> vec3f {
  let b = rlBasis(n);
  let ve = vec3f(dot(v, b[0]), dot(v, b[1]), dot(v, b[2]));
  let vh = normalize(vec3f(a * ve.x, a * ve.y, ve.z));
  let len2 = vh.x * vh.x + vh.y * vh.y;
  let t1 = select(
    vec3f(1.0, 0.0, 0.0),
    vec3f(-vh.y, vh.x, 0.0) / sqrt(max(len2, 1.0e-12)),
    len2 > 1.0e-10
  );
  let t2 = cross(vh, t1);
  let r = sqrt(rlRandom());
  let phi = 2.0 * PI * rlRandom();
  let p1 = r * cos(phi);
  let s = 0.5 * (1.0 + vh.z);
  let p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * r * sin(phi);
  let nh = p1 * t1 + p2 * t2 + sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2)) * vh;
  return normalize(b * vec3f(a * nh.x, a * nh.y, max(1.0e-6, nh.z)));
}
fn rlChance(m: RealLightMaterial, n: vec3f, v: vec3f, l: vec3f, coat: f32) -> f32 {
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 1.0e-4);
  let nh = max(dot(n, normalize(v + l)), 0.0);
  let a2 = m.a * m.a;
  let seen = 2.0 * nv / (nv + sqrt(a2 + (1.0 - a2) * nv * nv));
  return coat * seen * rlGgx(nh, m.a) / (4.0 * nv) + (1.0 - coat) * nl / PI;
}

// Whether a ray sets out from one of the path's first points.
var<private> rlClose: bool;
// t is -1 when nothing is in the way.
struct RealLightHit {
  t: f32,
  level: u32,
}
// Where a path lands: the surface there, and how far to lift the next ray.
struct RealLightLanding {
  n: vec3f,
  m: RealLightMaterial,
  lift: f32,
}
`;

/** Light rays through the copy, for shapes whose surface lies `solid` cells
 * out. */
export const realLightCopyRaysWgsl = (solid: number): string => /* wgsl */ `
const RL_SOLID = ${solid};
// From the finest level that holds the start out into coarser ones.
fn rlTraceCopy(ro: vec3f, rd: vec3f, tMin: f32, tMax: f32) -> RealLightHit {
  let none = RealLightHit(-1.0, 0u);
  let inv = rlInverse(rd);
  var l = rlLevelAt(ro + rd * tMin);
  // A ray that starts on the surface may climb out of its own cells first.
  let climbing = l >= 0;
  var t = tMin;
  if (l < 0) {
    let whole = rlSpan(0u, ro, inv);
    t = max(whole.x, tMin);
    if (min(whole.y, tMax) <= t) {
      return none;
    }
    l = 0;
  }
  var left = 160u;
  loop {
    let level = u32(l);
    let h = rl.levels[level].h;
    let end = min(rlSpan(level, ro, inv).y, tMax);
    while (t < end && left > 0u) {
      left--;
      let d = rlDistanceAt(level, ro + rd * t);
      let solid = select(
        RL_SOLID,
        clamp(0.05 + 0.2 * t / h, 0.05, RL_SOLID),
        climbing
      );
      if (d < solid) {
        return RealLightHit(t, level);
      }
      t += max(0.95 * d, 0.35) * h;
    }
    if (l == 0 || end >= tMax || left == 0u) {
      break;
    }
    t = min(t, end);
    l--;
  }
  return none;
}

fn rlCopyNormal(l: u32, p: vec3f, otherwise: vec3f) -> vec3f {
  let h = rl.levels[l].h;
  let e = vec2f(1.0, -1.0);
  let g = e.xyy * rlDistanceAt(l, p + e.xyy * h) +
    e.yyx * rlDistanceAt(l, p + e.yyx * h) +
    e.yxy * rlDistanceAt(l, p + e.yxy * h) +
    e.xxx * rlDistanceAt(l, p + e.xxx * h);
  return select(otherwise, normalize(g), dot(g, g) > 1.0e-12);
}

fn rlLand(hit: RealLightHit, p: vec3f, v: vec3f) -> RealLightLanding {
  var n = rlCopyNormal(hit.level, p, v);
  if (dot(n, v) < 0.0) {
    n = v;
  }
  let texel = textureSampleLevel(rlColorTex, rlSampler, rlCopyUv(hit.level, p), 0.0);
  let color = min(pow(texel.rgb, vec3f(2.2)), vec3f(0.9));
  var m = rlMatte(color);
  if (texel.a > 0.5) {
    m = RealLightMaterial(color, color, ${REAL_LIGHT_FAR_METAL}, 1.0);
  }
  return RealLightLanding(n, m, ${REAL_LIGHT_RELIFT_CELLS} * rl.levels[hit.level].h);
}
`;

/** All the way through the copy. */
export const REAL_LIGHT_FAR_RAYS_WGSL = /* wgsl */ `
fn rlTrace(ro: vec3f, rd: vec3f, tMax: f32) -> RealLightHit {
  return rlTraceCopy(ro, rd, 0.0, tMax);
}
// How far off the exact surface a camera ray's light starts.
fn rlLift(p: vec3f, n: vec3f) -> f32 {
  return ${REAL_LIGHT_LIFT_CELLS} * rl.levels[u32(max(rlLevelAt(p), 0))].h;
}
fn rlBegin(li: u32) {
}
`;

/** Away from a path's first points by the shape itself, then on through the
 * copy: the shadows finer than a cell. Goes behind the shape library. */
const CLOSE_RAYS_WGSL = /* wgsl */ `
var<private> rlInvocation: u32;
fn rlBegin(li: u32) {
  rlInvocation = li;
  realLightBegin(li);
}
fn rlTrace(ro: vec3f, rd: vec3f, tMax: f32) -> RealLightHit {
  var t = 0.0;
  if (rlClose) {
    let l = u32(max(rlLevelAt(ro), 0));
    let h = rl.levels[l].h;
    let near = ${REAL_LIGHT_TOUCH_CELLS} * h;
    var prev = 0.0;
    for (var i = 0u; i < ${REAL_LIGHT_CLOSE_QUERIES}u; i++) {
      if (t >= tMax) {
        return RealLightHit(-1.0, 0u);
      }
      let p = ro + rd * t;
      let g = rlDistanceAt(l, p);
      if (t >= ${REAL_LIGHT_CLOSE_CELLS} * h && g > RL_SOLID + 0.2) {
        break;
      }
      let d = realLightDistance(p, near, RL_FAR, rlInvocation);
      if (d < near) {
        return RealLightHit(prev, l);
      }
      prev = t;
      t += max(min(d * params.stepScale, (max(g, 0.0) + 0.5) * h), near);
    }
  }
  return rlTraceCopy(ro, rd, t, tMax);
}
// The point seen may lie a little inside: go out until the shape lets go.
fn rlLift(p: vec3f, n: vec3f) -> f32 {
  let near = ${REAL_LIGHT_TOUCH_CELLS} * rl.levels[u32(max(rlLevelAt(p), 0))].h;
  var lift = 1.5 * near;
  for (var i = 0u; i < 6u && realLightDistance(p + n * lift, near, RL_FAR, rlInvocation) < near; i++) {
    lift *= 1.8;
  }
  return lift;
}
`;

/** Light rays through the exact shape: many times slower, and what the copy
 * is judged against. Goes behind the shape library. */
const EXACT_RAYS_WGSL = /* wgsl */ `
var<private> rlInvocation: u32;
fn rlBegin(li: u32) {
  rlInvocation = li;
  realLightBegin(li);
}
const RL_NEAR = 2.0e-4;
fn rlNear() -> f32 {
  return RL_NEAR * rl.radius;
}
fn rlTouches(p: vec3f) -> bool {
  return realLightDistance(p, rlNear(), 2.0 * rlNear(), rlInvocation) < rlNear();
}
// As camera rays go: over empty space by the copy, then by the estimate but
// never further than the copy vouches for, and from a hit back to the first
// surface. The estimate alone steps over thin walls of some fold systems.
fn rlTrace(ro: vec3f, rd: vec3f, tMax: f32) -> RealLightHit {
  let inv = rlInverse(rd);
  let span = rlSpan(0u, ro, inv);
  let end = min(span.y, tMax);
  let near = rlNear();
  var t = max(span.x, 0.0);
  var prev = t;
  for (var i = 0u; i < 2048u && t < end; i++) {
    let p = ro + rd * t;
    let l = u32(max(rlLevelAt(p), 0));
    let h = rl.levels[l].h;
    let g = rlDistanceAt(l, p);
    if (g > 3.0) {
      prev = t;
      t += min((g - 2.0) * h, max(rlSpan(l, ro, inv).y - t, 0.0) + 0.02 * h);
      continue;
    }
    let stride = (max(g, 0.0) + 0.5) * h;
    let d = realLightDistance(p, near, max(stride / params.stepScale, 2.0 * near), rlInvocation);
    if (d < near) {
      for (var k = 0u; k < 16u && t - prev > near; k++) {
        let m = 0.5 * (prev + t);
        if (rlTouches(ro + rd * m)) {
          t = m;
        } else {
          prev = m;
        }
      }
      return RealLightHit(prev, 0u);
    }
    prev = t;
    t += min(d * params.stepScale, stride);
  }
  return RealLightHit(-1.0, 0u);
}
fn rlLand(hit: RealLightHit, p: vec3f, v: vec3f) -> RealLightLanding {
  // As a pixel would see it whose width is the hit distance.
  let t = rlNear() / max(params.pixelEps, 1.0e-7);
  _ = realLightDistance(p, rlNear(), RL_FAR, rlInvocation);
  realLightLookAt(realLightFound());
  let base = realLightBase(p, t, -v, rlInvocation);
  var n = realLightNormal(p, t, -v, rlInvocation);
  if (dot(n, v) < 0.0) {
    n = normalize(n + v * (-dot(n, v) * 1.02));
  }
  let color = min(pow(clamp(base.color, vec3f(0.0), vec3f(1.0)), vec3f(2.2)), vec3f(0.9));
  var m = rlMatte(color);
  if (base.fa.z > 0.5) {
    m = RealLightMaterial(color, color, rlGloss(base.fa.y, 1.0), 1.0);
  }
  return RealLightLanding(n, m, rlLift(p, n));
}
// The point seen may lie a little inside: go out until the shape lets go.
fn rlLift(p: vec3f, n: vec3f) -> f32 {
  var lift = 2.0 * rlNear();
  for (var i = 0u; i < 8u && rlTouches(p + n * lift); i++) {
    lift *= 1.6;
  }
  return lift;
}
`;

const LIGHT_TAIL_WGSL = /* wgsl */ `
fn rlDisk(n: vec3f) -> vec3f {
  let b = rlBasis(n);
  let r = sqrt(rlRandom());
  let a = 2.0 * PI * rlRandom();
  return b[0] * (r * cos(a)) + b[1] * (r * sin(a));
}

// Light straight from the sun and from each lamp: one shadow ray to a random
// point on each.
fn rlDirect(m: RealLightMaterial, p: vec3f, n: vec3f, v: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  if (rl.sun.x + rl.sun.y + rl.sun.z > 0.0) {
    let c = mix(rl.sunCos, 1.0, rlRandom());
    let s = sqrt(max(0.0, 1.0 - c * c));
    let a = 2.0 * PI * rlRandom();
    let l = normalize(rlBasis(rl.sunDir) * vec3f(s * cos(a), s * sin(a), c));
    if (dot(n, l) > 0.0 && rlTrace(p, l, 1.0e9).t < 0.0) {
      sum += rlReflect(m, n, v, l) * rl.sun;
    }
  }
  for (var i = 0u; i < rl.lampCount; i++) {
    let at = rl.lamps[i * 3u];
    let facing = rl.lamps[i * 3u + 1u].xyz;
    let to = at.xyz + rlDisk(facing) * at.w - p;
    let d2 = max(dot(to, to), 1.0e-9);
    let far = sqrt(d2);
    let l = to / far;
    let shed = dot(-l, facing);
    if (shed > 0.0 && dot(n, l) > 0.0 && rlTrace(p, l, far * 0.985).t < 0.0) {
      sum += rlReflect(m, n, v, l) * rl.lamps[i * 3u + 2u].xyz * (shed / (PI * d2));
    }
  }
  return sum;
}

// What light arrives at q along l, times carry, when q is a path's point b.
fn rlArriving(q0: vec3f, l0: vec3f, carry0: vec3f, b0: u32) -> vec3f {
  var sum = vec3f(0.0);
  var carry = carry0;
  var q = q0;
  var l = l0;
  for (var b = b0; b < rl.bounces * ${REAL_LIGHT_METAL_BOUNCES}u; b++) {
    var n = vec3f(0.0, 1.0, 0.0);
    var m = rlMatte(rl.floorColor);
    let v = -l;
    let hit = rlTrace(q, l, 1.0e9);
    let ft = rlFloorT(q, l);
    if (ft > 0.0 && (hit.t < 0.0 || ft < hit.t)) {
      let p = q + l * ft;
      // Past its fade the floor is horizon.
      let there = 1.0 - smoothstep(rl.fadeStart, rl.fadeEnd, distance(p.xz, rl.floorCenter));
      sum += carry * ((1.0 - there) * rl.horizon + there * rl.floorGlow * rl.floorColor);
      carry *= there;
      if (there <= 0.0) {
        break;
      }
      q = p + n * (1.0e-3 * rl.radius);
    } else if (hit.t < 0.0) {
      sum += carry * rlSky(l);
      break;
    } else {
      let p = q + l * hit.t;
      let land = rlLand(hit, p, v);
      n = land.n;
      m = land.m;
      q = p + n * land.lift;
    }
    rlClose = b + 1u < ${REAL_LIGHT_CLOSE_POINTS}u;
    let direct = carry * rlDirect(m, q, n, v);
    // A bounce that happens to land beside a lamp would leave a bright dot.
    sum += direct * min(1.0, 12.0 / max(max(direct.x, max(direct.y, direct.z)), 1.0e-6));
    if (b + 1u >= rl.bounces * select(1u, ${REAL_LIGHT_METAL_BOUNCES}u, m.metal > 0.5)) {
      break;
    }
    let next = rlOnward(m, n, v, carry, b + 1u);
    if (next.carry.x < 0.0) {
      break;
    }
    carry = next.carry;
    l = next.l;
  }
  return sum;
}

// Where a path goes on to from its point b, and what is left of it there. A
// negative carry ends it.
struct RealLightOnward {
  l: vec3f,
  carry: vec3f,
}
fn rlOnward(m: RealLightMaterial, n: vec3f, v: vec3f, before: vec3f, b: u32) -> RealLightOnward {
  let done = RealLightOnward(n, vec3f(-1.0));
  let coat = rlCoatChance(m, max(dot(n, v), 0.0));
  var l: vec3f;
  if (rlRandom() < coat) {
    l = reflect(-v, rlFacet(v, n, m.a));
  } else {
    l = rlCosine(n);
  }
  rlEvenAt = rlEvenCount;
  if (dot(n, l) <= 1.0e-4) {
    return done;
  }
  let carry = before * rlReflect(m, n, v, l) / max(rlChance(m, n, v, l, coat), 1.0e-6);
  let brightest = max(carry.x, max(carry.y, carry.z));
  if (brightest <= 1.0e-3) {
    return done;
  }
  if (b > 1u) {
    let keep = min(brightest, 0.95);
    if (rlRandom() > keep) {
      return done;
    }
    return RealLightOnward(l, carry / keep);
  }
  return RealLightOnward(l, carry);
}

// One light path backward from a visible point q: the light that comes to it by
// way of something else than straight from the sun and the lamps.
fn rlPath(q: vec3f, n: vec3f, v: vec3f, m: RealLightMaterial) -> vec3f {
  if (rl.bounces == 0u) {
    return vec3f(0.0);
  }
  let next = rlOnward(m, n, v, vec3f(1.0), 0u);
  if (next.carry.x < 0.0) {
    return vec3f(0.0);
  }
  return rlArriving(q, next.l, next.carry, 0u);
}

// What a pixel shows, from the camera pass's record of it.
struct RealLightSeen {
  p: vec3f,
  n: vec3f,
  m: RealLightMaterial,
  coverage: f32,
  // How far off the surface its light starts.
  lift: f32,
}
fn rlSeen(g: vec4u, ray: RealLightRay) -> RealLightSeen {
  let rd = ray.rd;
  let p = ray.ro + rd * bitcast<f32>(g.x);
  let texel = unpack4x8unorm(g.z);
  let base = min(pow(texel.xyz, vec3f(2.2)), vec3f(0.9));
  if (g.w >> 30u != RL_SHAPE) {
    return RealLightSeen(
      p, vec3f(0.0, 1.0, 0.0), rlMatte(base), texel.w, 1.0e-3 * rl.radius
    );
  }
  var n = rlOctDecode(unpack2x16snorm(g.y));
  if (dot(n, rd) > 0.0) {
    n = normalize(n - rd * (dot(n, rd) * 1.02));
  }
  let rough = f32(g.w & 1023u) / 1023.0;
  let metal = f32((g.w >> 10u) & 1023u) / 1023.0;
  let coat = f32((g.w >> 20u) & 1023u) / 1023.0 * 2.0;
  let m = RealLightMaterial(
    base,
    mix(vec3f(0.04 * coat), base, metal),
    rough * rough,
    metal
  );
  return RealLightSeen(p, n, m, texel.w, rlLift(p, n));
}

// How grainy a tile's light was so far, as a sum over its passes, and how many
// paths each of its pixels has had.
@group(1) @binding(${REAL_LIGHT_BINDING.noise}) var<storage, read_write> rlNoise: array<vec2u>;
var<workgroup> rlGrain: array<vec2f, ${REAL_LIGHT_TILE ** 2}>;

// One pixel's light in this pass: so many paths, from path number had on.
// Returns how much one differs from the next, as seen on the screen.
fn rlLightOf(px: vec2u, paths: u32, had: u32) -> vec2f {
  if (any(px >= rl.raster)) {
    return vec2f(0.0);
  }
  let at = px.y * rl.raster.x + px.x;
  let g = rlPixels[at];
  let kind = g.w >> 30u;
  if (kind == RL_OPEN) {
    return vec2f(0.0);
  }
  let ray = rlCamera(px);
  let rd = ray.rd;
  let seen = rlSeen(g, ray);
  let m = seen.m;
  let q = seen.p + seen.n * seen.lift;
  let pixel = rlPixelNumber(px);
  let start = rlHash(pixel * 3u + 11u);
  var straight = vec3f(0.0);
  var bounced = vec3f(0.0);
  var square = 0.0;
  for (var s = 0u; s < paths; s++) {
    let i = had + s;
    rlRandomState = rlHash(pixel ^ rlHash(i * 2654435761u + 77u));
    rlClose = true;
    // Light straight from the sun and the lamps is smooth long before the rest.
    if (s < rl.paths) {
      var count = 0u;
      if (rl.sun.x + rl.sun.y + rl.sun.z > 0.0) {
        rlEven[0] = rlSequence(start, i, 3242174889u);
        rlEven[1] = rlSequence(rlHash(start), i, 2447445414u);
        count = 2u;
      }
      for (var lamp = 0u; lamp < rl.lampCount; lamp++) {
        let seed = rlHash(start + 5u + lamp * 4u);
        rlEven[count] = rlSequence(seed, i, 3242174889u);
        rlEven[count + 1u] = rlSequence(rlHash(seed), i, 2447445414u);
        count += 2u;
      }
      rlEvenAt = 0u;
      rlEvenCount = count;
      straight += rlDirect(m, q, seen.n, -rd);
    }
    // Whether the coat or the body sends the path on, and then where to.
    let seed = rlHash(start + 17u);
    rlEven[0] = rlSequence(seed, i, 2654435769u);
    rlEven[1] = rlSequence(rlHash(seed), i, 3242174889u);
    rlEven[2] = rlSequence(rlHash(seed + 1u), i, 2447445414u);
    rlEvenAt = 0u;
    rlEvenCount = 3u;
    let one = rlPath(q, seen.n, -rd, m);
    if (all(one >= vec3f(0.0)) && all(one < vec3f(1.0e6))) {
      bounced += one;
      let bright = max(one.x, max(one.y, one.z));
      square += bright * bright;
    }
  }
  bounced /= f32(paths);
  let color = straight / f32(rl.paths) + bounced;
  let glow = m.color * select(0.0, rl.floorGlow, kind == RL_FLOOR);
  let shows = seen.coverage * rlThrough(bitcast<f32>(g.x));
  rlLight[at] += vec4f((color + glow) * shows, 0.0) * rl.weight;
  let mean = max(bounced.x, max(bounced.y, bounced.z));
  let bright = max(max(color.x, max(color.y, color.z)), 1.0e-6);
  // The camera's curve takes about the 2.2nd root.
  let shown = pow(min(bright, 1.0), 0.909) / (bright * bright);
  return vec2f(max(square / f32(paths) - mean * mean, 0.0) * shown, 1.0);
}

// A tile whose light is grainy gets more paths in the passes that follow, up to
// job.steps in one. Only passes before this one decide, so the mean stays true.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightPaths(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  rlBegin(li);
  let tile = rlScattered(wid.x);
  var before = vec2u(0u);
  if (rl.passIndex > 0u) {
    before = rlNoise[tile];
  }
  let noise = bitcast<f32>(before.x) / f32(max(rl.passIndex, 1u));
  let wanted = noise * rl.weight * ${(1 / (2.2 * REAL_LIGHT_GRAIN) ** 2).toFixed(1)};
  let paths = clamp(u32(min(wanted, 1.0e6)), rl.paths, max(job.steps, rl.paths));
  rlGrain[li] = rlLightOf(rlPixelOf(wid.x, lid.xy), paths, before.y);
  storageBarrier();
  workgroupBarrier();
  if (li == 0u) {
    var grain = vec2f(0.0);
    for (var i = 0u; i < ${REAL_LIGHT_TILE ** 2}u; i++) {
      grain += rlGrain[i];
    }
    rlNoise[tile] = vec2u(
      bitcast<u32>(bitcast<f32>(before.x) + grain.x / max(grain.y, 1.0)),
      before.y + paths
    );
  }
}
`;

/** Light paths, and reading what the camera saw, behind the text that says
 * what a ray runs into. */
export const realLightWgsl = (rays: string): string =>
  REAL_LIGHT_PICTURE_WGSL + LIGHT_HEAD_WGSL + rays + LIGHT_TAIL_WGSL;

/** The light, the same for every shape. */
export const REAL_LIGHT_PATHS_WGSL = realLightWgsl(
  realLightCopyRaysWgsl(REAL_LIGHT_SOLID_CELLS) + REAL_LIGHT_FAR_RAYS_WGSL,
);
/** The light of an escape-time shape, cheap enough to be asked itself at the
 * start of every ray; goes behind its library. */
export const REAL_LIGHT_CLOSE_PATHS_WGSL = realLightWgsl(
  realLightCopyRaysWgsl(REAL_LIGHT_SOLID_CELLS_LEAPING) + CLOSE_RAYS_WGSL,
);
/** The reference light; goes behind a shape library. */
export const REAL_LIGHT_EXACT_PATHS_WGSL = realLightWgsl(EXACT_RAYS_WGSL);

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
