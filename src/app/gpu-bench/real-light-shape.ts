/**
 * The shape and the camera that real light is checked with on the GPU: a ball
 * half sunk into a block, in the few lines of WGSL below, and the same on the
 * CPU. In pieces, as a thick 4D slice is, it is a row of such balls, with a slit
 * through them that the copy is too coarse to show.
 */
import {
  realLightRowWords,
  type RealLightPlacedLevel,
} from "../../surface/real-light-gpu";
import type {
  RealLightCopy,
  RealLightSolid,
} from "../../surface/real-light-reference";
import type { Vec3 } from "../../shape/vec";
import type { RealLightBlurs } from "../../surface/real-light-blur";
import type { RealLightCopies } from "../../surface/real-light-copy";
import type { RealLightShape } from "../../surface/real-light-view";
import type { RealLightJobs } from "../../surface/real-light-jobs";
import type { RealLightLit } from "../../surface/real-light-lit";
import { unpackHalves } from "./glass";

/** The ball's middle and radius, and the block's half sides. */
const BALL: Vec3 = [0.1, 0.35, 0.05];
const BALL_RADIUS = 0.5;
export const BLOCK: Vec3 = [0.8, 0.3, 0.6];
export const REGION = 1.5;
export const FLOOR_COLOR: Vec3 = [0.3, 0.25, 0.2];
/** How far apart the balls of a shape in pieces are, and half the width of the
 * slit across their row, where x is 0. */
const APART = 0.3;
export const SLIT = 0.015;
/** The balls are metal, every second one the other color. No color sits where
 * 8 bits could round either way. */
const METAL: Vec3 = [0.92, 0.52, 0.31];
const OTHER_METAL: Vec3 = [0.33, 0.62, 0.92];
const MATTE: Vec3 = [0.62, 0.71, 0.83];
/** Highlight exponents: of the matt block, of the metal, which real light shows
 * just as rough with these, and of the panel's Chrome. */
export const SHINE = { matt: 32, metal: 3.2, chrome: 96 } as const;
/** Where a normal's four probes are, and how far out. */
const CORNERS: readonly Vec3[] = [
  [1, -1, -1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, 1, 1],
];
const PROBE = 1e-3;

const vec = (v: Vec3): string => `vec3f(${v.map(String).join(", ")})`;
/** The names `surface-de-gpu.ts` emits for real light, for this one shape. */
export const LIBRARY = /* wgsl */ `
struct Params {
  fwd: vec3f,
  pixelEps: f32,
  // How far the estimate falls short of the distance.
  share: f32,
  stepScale: f32,
  hitFloorEps: f32,
  pieces: f32,
  // The exponent of the balls' highlight.
  shine: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
struct RealLightBase { color: vec3f, fa: vec4f, fb: vec4f }
fn surfaceCoc(depth: f32) -> f32 { return 0.5; }
fn realLightBegin(li: u32) {}
fn realLightRegion() -> vec4f { return vec4f(0.0, 0.0, 0.0, ${String(REGION)}); }
fn realLightKnown(p: vec3f) -> bool { return true; }
fn realLightEpsScale() -> f32 { return 1.0; }
fn realLightCoverage(p: vec3f) -> f32 { return 1.0; }
fn realLightFloorColor(p: vec3f, t: f32) -> vec3f { return ${vec(FLOOR_COLOR)}; }
fn realLightBackdrop(x: u32, y: u32, image: bool) -> vec3f { return vec3f(0.0); }
// The ball of the last search that found one, and the one to look at.
var<private> found: u32;
var<private> shown: u32;
fn realLightPieces() -> u32 { return u32(params.pieces); }
fn realLightFound() -> f32 { return f32(found); }
fn realLightLookAt(place: f32) { shown = u32(place); }
fn ballAt(p: vec3f, piece: u32) -> f32 {
  let x = (f32(piece) - 0.5 * (params.pieces - 1.0)) * ${String(APART)};
  let ball = length(p - ${vec(BALL)} - vec3f(x, 0.0, 0.0)) - ${String(BALL_RADIUS)};
  return select(ball, max(ball, ${String(SLIT)} - abs(p.x)), params.pieces > 1.0);
}
fn blockAt(p: vec3f) -> f32 {
  let q = abs(p) - ${vec(BLOCK)};
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}
fn realLightPiece(p: vec3f, cutoff: f32, reach: f32, piece: u32, li: u32) -> f32 {
  found = piece;
  return min(reach, max(min(ballAt(p, piece), blockAt(p)) * params.share, 0.0));
}
fn realLightDistance(p: vec3f, cutoff: f32, reach: f32, li: u32) -> f32 {
  var least = reach;
  for (var piece = 0u; piece < realLightPieces(); piece++) {
    least = min(least, realLightPiece(p, cutoff, least, piece, li));
  }
  return least;
}
fn realLightBase(p: vec3f, t: f32, rd: vec3f, li: u32) -> RealLightBase {
  if (ballAt(p, shown) < blockAt(p)) {
    let color = select(${vec(METAL)}, ${vec(OTHER_METAL)}, shown % 2u == 1u);
    return RealLightBase(color, vec4f(0.4, params.shine, 1.0, 0.0), vec4f(0.0));
  }
  return RealLightBase(${vec(MATTE)}, vec4f(0.4, ${String(SHINE.matt)}.0, 0.0, 0.0), vec4f(0.0));
}
// Unlike the estimate this goes on below zero, as a normal's probes must.
fn depthAt(p: vec3f) -> f32 {
  var least = blockAt(p);
  for (var piece = 0u; piece < realLightPieces(); piece++) {
    least = min(least, ballAt(p, piece));
  }
  return least;
}
const CORNERS = array(${CORNERS.map(vec).join(", ")});
fn realLightProbe(i: u32, p: vec3f, t: f32, rd: vec3f, moving: bool, li: u32) -> f32 {
  return depthAt(p + CORNERS[i] * ${String(PROBE)});
}
fn realLightNormalOf(probes: vec4f, p: vec3f, t: f32, rd: vec3f, li: u32) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0u; i < 4u; i++) {
    sum += CORNERS[i] * probes[i];
  }
  return normalize(sum);
}
`;

const ballAt = (p: Vec3, x: number): number =>
  Math.hypot(p[0] - BALL[0] - x, p[1] - BALL[1], p[2] - BALL[2]) - BALL_RADIUS;
function blockAt(p: Vec3): number {
  const q = p.map((x, a) => Math.abs(x) - BLOCK[a]);
  return (
    Math.hypot(...q.map((x) => Math.max(x, 0))) + Math.min(Math.max(...q), 0)
  );
}
/** The normal where the depth is this, from the same four probes. */
export function normalOf(depth: (p: Vec3) => number, p: Vec3): Vec3 {
  const sum: Vec3 = [0, 0, 0];
  for (const corner of CORNERS) {
    const near = depth(p.map((x, a) => x + corner[a] * PROBE) as Vec3);
    for (const a of [0, 1, 2]) sum[a] += corner[a] * near;
  }
  return sum.map((x) => x / Math.hypot(...sum)) as Vec3;
}

/** The test shape: its estimate, which stops at zero as the scenes' do, and
 * its depth, which goes on below for the probes of a normal. */
export function shapeOf(
  share: number,
  pieces: number,
): { solid: RealLightSolid; depth: (p: Vec3) => number } {
  const balls = (p: Vec3): number[] =>
    Array.from({ length: pieces }, (_, i) => {
      const ball = ballAt(p, (i - (pieces - 1) / 2) * APART);
      return pieces > 1 ? Math.max(ball, SLIT - Math.abs(p[0])) : ball;
    });
  const depth = (p: Vec3): number => Math.min(...balls(p), blockAt(p));
  return {
    depth,
    solid: {
      distance: (p) => Math.max(depth(p), 0) * share,
      look: (p) => {
        // A piece is one ball with the block. Of those at the least distance
        // the first gives the color.
        const at = balls(p);
        const least = at.map((ball) => Math.max(Math.min(ball, blockAt(p)), 0));
        const piece = least.indexOf(Math.min(...least));
        if (at[piece] >= blockAt(p)) return [...MATTE, 0];
        return [...(piece % 2 ? OTHER_METAL : METAL), 1];
      },
      leaps: share < 1,
    },
  };
}

/** The picture's size, and half the height of the view as a tangent. */
export const WIDTH = 48;
export const HEIGHT = 32;
const TAN = 0.4;
export const PIXEL_ANGLE = (2 * TAN) / HEIGHT;
/** How near counts as touching, per unit of distance from the camera. */
export const TOLERANCE = 1e-3;

/** Row-major pinhole basis: right, up, forward. */
export function cameraAt(eye: Vec3): { right: Vec3; up: Vec3; forward: Vec3 } {
  const far = Math.hypot(...eye);
  const forward = eye.map((x) => -x / far) as Vec3;
  const across = Math.hypot(forward[0], forward[2]);
  const right: Vec3 = [-forward[2] / across, 0, forward[0] / across];
  const up: Vec3 = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0],
  ];
  return { right, up, forward };
}

/** Clip space back to the world, near plane 1 and far plane 100 away. */
export function unprojected(eye: Vec3): number[] {
  const { right, up, forward } = cameraAt(eye);
  const near = 1;
  const far = 100;
  return [
    ...right.map((x) => x * TAN * (WIDTH / HEIGHT)),
    0,
    ...up.map((x) => x * TAN),
    0,
    ...eye.map((x) => (x * (near - far)) / (2 * near * far)),
    (near - far) / (2 * near * far),
    ...eye.map((x, a) => forward[a] + (x * (near + far)) / (2 * near * far)),
    (near + far) / (2 * near * far),
  ];
}

/** The way back to the eye from what pixel i sees, through this place in it. */
export function towardEye(
  eye: Vec3,
  i: number,
  [jx, jy]: readonly [number, number] = [0.5, 0.5],
): Vec3 {
  const { right, up, forward } = cameraAt(eye);
  const x = (((i % WIDTH) + jx) / WIDTH) * 2 - 1;
  const y = ((Math.floor(i / WIDTH) + jy) / HEIGHT) * 2 - 1;
  const ray = [0, 1, 2].map(
    (a) => forward[a] + right[a] * x * TAN * (WIDTH / HEIGHT) + up[a] * y * TAN,
  );
  const length = Math.hypot(...ray);
  return ray.map((r) => -r / length) as Vec3;
}

/** The uniform the shape's code reads. */
export const paramsOf = (
  eye: Vec3,
  share: number,
  pieces: number,
  shine: number = SHINE.metal,
): ArrayBuffer =>
  new Float32Array([
    ...cameraAt(eye).forward,
    TOLERANCE,
    share,
    1,
    1e-4,
    pieces,
    shine,
    0,
    0,
    0,
  ]).buffer;

/** The value, or a failure that names the part when it is over its limit. */
export function within(value: number, limit: number, part: string): number {
  if (!(value <= limit))
    throw new Error(
      `Real light agreement failed at ${part}: ${String(value)} exceeds ${String(limit)}`,
    );
  return value;
}

/** What a check needs to see inside the engine. */
export interface Inside {
  copies: RealLightCopies;
  jobs: RealLightJobs;
  lit: RealLightLit;
  blurs: RealLightBlurs;
  begin: (shape: RealLightShape, alive: () => boolean, goesOn: boolean) => void;
}

/** What a copy command puts into a buffer of so many bytes. */
export async function readBuffer(
  device: GPUDevice,
  size: number,
  copy: (encoder: GPUCommandEncoder, to: GPUBuffer) => void,
): Promise<ArrayBuffer> {
  const to = device.createBuffer({
    size,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  copy(encoder, to);
  device.queue.submit([encoder.finish()]);
  await to.mapAsync(GPUMapMode.READ);
  const out = to.getMappedRange().slice(0);
  to.destroy();
  return out;
}

/** One level as the GPU made it. */
export async function readLevel(
  device: GPUDevice,
  { atlas }: RealLightCopies,
  level: RealLightPlacedLevel,
): Promise<RealLightCopy> {
  const [w, h, d] = level.dim;
  const read = async (
    texture: GPUTexture,
    bytesPerRow: number,
  ): Promise<ArrayBuffer> =>
    readBuffer(device, bytesPerRow * h * d, (encoder, to) => {
      encoder.copyTextureToBuffer(
        { texture, origin: [0, 0, level.z0] },
        { buffer: to, bytesPerRow, rowsPerImage: h },
        level.dim,
      );
    });
  const distanceRow = realLightRowWords(w) * 4;
  const colorRow = Math.ceil((w * 4) / 256) * 256;
  const halves = unpackHalves(await read(atlas!.distance, distanceRow));
  const bytes = new Uint8Array(await read(atlas!.color, colorRow));
  const distance = new Float32Array(w * h * d);
  const look = new Float32Array(w * h * d * 4);
  for (let row = 0; row < h * d; row++) {
    const from = (row * distanceRow) / 2;
    distance.set(halves.subarray(from, from + w), row * w);
    for (let i = 0; i < w * 4; i++)
      look[row * w * 4 + i] = bytes[row * colorRow + i] / 255;
  }
  return { ...level, distance, look };
}
