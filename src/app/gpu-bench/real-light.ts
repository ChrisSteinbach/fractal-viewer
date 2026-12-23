/**
 * Real light against its CPU reference (`fractal/real-light-reference.ts`),
 * part by part, so a failure names where it is: the grid, the copy's distances
 * and colors, the camera's hits, and the light on them.
 *
 * The shape is a made-up one, a ball half sunk into a block, in the few lines
 * of WGSL below. In pieces, as a thick 4D slice is, it is a row of such balls.
 * That leaves out the scenes' own distance searches, which
 * `real-light-search.ts` checks, and makes this part cheap enough for a
 * software GPU. Limits and how they were measured: docs/surface-real-light.md.
 */
import {
  resolveRealLightRig,
  type RealLightRig,
} from "../../fractal/real-light";
import {
  REAL_LIGHT_BEHIND,
  realLightRowWords,
  type RealLightPlacedLevel,
} from "../../fractal/real-light-gpu";
import {
  makeRealLightCopy,
  realLightAt,
  realLightFloorCoverage,
  realLightSky,
  scanRealLight,
  type RealLightCopy,
  type RealLightScene,
  type RealLightSolid,
} from "../../fractal/real-light-reference";
import { DEFAULT_SURFACE_LIGHTING } from "../../fractal/surface-lighting";
import type { Vec3 } from "../../fractal/types";
import {
  RealLightCompute,
  type RealLightPicture,
  type RealLightShape,
} from "../real-light-compute";
import { webgpuAdapterStatus } from "../render-backend";
import { unpackHalves } from "./glass";
import { checkRealLightSearches } from "./real-light-search";

/** The ball's middle and radius, and the block's half sides. */
const BALL: Vec3 = [0.1, 0.35, 0.05];
const BALL_RADIUS = 0.5;
const BLOCK: Vec3 = [0.8, 0.3, 0.6];
const REGION = 1.5;
const FLOOR_COLOR: Vec3 = [0.3, 0.25, 0.2];
/** How far apart the balls of a shape in pieces are. */
const APART = 0.3;
/** The balls are metal, every second one the other color. No color sits where
 * 8 bits could round either way. */
const METAL: Vec3 = [0.92, 0.52, 0.31];
const OTHER_METAL: Vec3 = [0.33, 0.62, 0.92];
const MATTE: Vec3 = [0.62, 0.71, 0.83];

const vec = (v: Vec3): string => `vec3f(${v.map(String).join(", ")})`;
/** The names `surface-de-gpu.ts` emits for real light, for this one shape. */
const LIBRARY = /* wgsl */ `
struct Params {
  fwd: vec3f,
  pixelEps: f32,
  // How far the estimate falls short of the distance.
  share: f32,
  stepScale: f32,
  hitFloorEps: f32,
  pieces: f32,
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
  return length(p - ${vec(BALL)} - vec3f(x, 0.0, 0.0)) - ${String(BALL_RADIUS)};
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
    return RealLightBase(color, vec4f(0.4, 32.0, 1.0, 0.0), vec4f(0.0));
  }
  return RealLightBase(${vec(MATTE)}, vec4f(0.4, 32.0, 0.0, 0.0), vec4f(0.0));
}
// Unlike the estimate this goes on below zero, as a normal's probes must.
fn depthAt(p: vec3f) -> f32 {
  var least = blockAt(p);
  for (var piece = 0u; piece < realLightPieces(); piece++) {
    least = min(least, ballAt(p, piece));
  }
  return least;
}
fn realLightNormal(p: vec3f, t: f32, rd: vec3f, li: u32) -> vec3f {
  let e = vec2f(1.0e-3, 0.0);
  return normalize(vec3f(
    depthAt(p + e.xyy) - depthAt(p - e.xyy),
    depthAt(p + e.yxy) - depthAt(p - e.yxy),
    depthAt(p + e.yyx) - depthAt(p - e.yyx)
  ));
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
/** The test shape: its estimate, which stops at zero as the scenes' do, and
 * its depth, which goes on below for the probes of a normal. */
function shapeOf(
  share: number,
  pieces: number,
): { solid: RealLightSolid; depth: (p: Vec3) => number } {
  const balls = (p: Vec3): number[] =>
    Array.from({ length: pieces }, (_, i) =>
      ballAt(p, (i - (pieces - 1) / 2) * APART),
    );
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

const WIDTH = 48;
const HEIGHT = 32;
const PATHS = 32;
const PASSES = 2;
/** Every so many pixels the reference draws one as well. */
const STRIDE = 5;
/** Half the height of the view, as a tangent. */
const TAN = 0.4;
/** How near counts as touching, per unit of distance from the camera. */
const TOLERANCE = 1e-3;

/** Limits per part. Each is at least three times the worst seen on an RX 7900
 * XTX and on SwiftShader; the figures are in docs/surface-real-light.md. */
const LIMIT = {
  /** World units, on a grid about 2 across. */
  grid: 1e-5,
  /** Cells whose distance is off by a twentieth of a cell. */
  cells: 1e-3,
  /** Less than one 8-bit step. */
  color: 2e-3,
  /** The floor's height in cells, and its color in linear light. */
  floor: 0.04,
  floorColor: 1e-3,
  /** World units along a camera ray, and the share of pixels that see
   * something else or further off than that: grazing rays. */
  hit: 0.02,
  apart: 0.02,
  /** The picture's mean light, as a share of it, and a pixel's. */
  mean: 6e-4,
  pixel: 1.2e-3,
  /** A search's distance, as a share of it. Through a swirl it is only as
   * good as the device's sine, which WebGPU lets be off by 2^-11. */
  search: 1e-4,
  swirl: 0.02,
} as const;

function within(value: number, limit: number, part: string): number {
  if (!(value <= limit))
    throw new Error(
      `Real light agreement failed at ${part}: ${String(value)} exceeds ${String(limit)}`,
    );
  return value;
}

/** What a check needs to see inside the engine. */
interface Inside {
  copy: {
    scan: { lo: Vec3; h: number };
    levels: RealLightPlacedLevel[];
    floorY: number | null;
    floorColor: Vec3;
  };
  atlas: { distance: GPUTexture; color: GPUTexture };
  buffers: Map<string, GPUBuffer>;
}

async function readBuffer(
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
async function readLevel(
  device: GPUDevice,
  inside: Inside,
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
  const halves = unpackHalves(await read(inside.atlas.distance, distanceRow));
  const bytes = new Uint8Array(await read(inside.atlas.color, colorRow));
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

interface Case {
  name: string;
  rig: RealLightRig;
  /** The estimate's share of the true distance. */
  share: number;
  /** Searches that make up one distance. */
  pieces: number;
  eye: Vec3;
  cells: number;
}

/** Row-major pinhole basis: right, up, forward. */
function cameraAt(eye: Vec3): { right: Vec3; up: Vec3; forward: Vec3 } {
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

const KIND = { open: 0, shape: 1, floor: 2 } as const;
interface Seen {
  kind: number;
  t: number;
}

/** The first thing a camera ray meets, by the exact shape alone. */
function firstSeen(solid: RealLightSolid, eye: Vec3, v: Vec3): Seen {
  const floor = v[1] > 0 ? (eye[1] + BLOCK[1]) / v[1] : Infinity;
  for (let t = 0; t < Math.min(floor, 20);) {
    const d = solid.distance(eye.map((e, a) => e - v[a] * t) as Vec3);
    if (d < TOLERANCE * t) return { kind: KIND.shape, t };
    t += d;
  }
  return floor < Infinity
    ? { kind: KIND.floor, t: floor }
    : { kind: KIND.open, t: 0 };
}

/** What the reference makes of a pixel, with colors kept in 8 bits a channel
 * as the GPU keeps them. */
function lightSeen(
  scene: RealLightScene,
  depth: (p: Vec3) => number,
  seen: Seen,
  eye: Vec3,
  v: Vec3,
  pixel: number,
): Vec3 {
  const { solid, floor, rig } = scene;
  if (seen.kind === KIND.open)
    return realLightSky(rig, v.map((x) => -x) as Vec3);
  const p = eye.map((e, a) => e - v[a] * seen.t) as Vec3;
  const kept = (c: number): number => (Math.round(c * 255) / 255) ** 2.2;
  if (seen.kind === KIND.floor) {
    const color = FLOOR_COLOR.map((c) => kept(c ** (1 / 2.2))) as Vec3;
    const coverage = realLightFloorCoverage(floor!, p);
    const light = realLightAt(
      scene,
      {
        p,
        n: [0, 1, 0],
        v,
        material: { color, f0: [0, 0, 0], a: 1, metal: 0 },
        lift: 1e-3 * scene.radius,
      },
      pixel,
      0,
      PATHS * PASSES,
    );
    return light.map(
      (l, a) =>
        rig.horizon[a] * (1 - coverage) +
        (l + color[a] * floor!.glow) * coverage,
    ) as Vec3;
  }
  const e = 1e-3;
  const slope = [0, 1, 2].map((a) => {
    const side = (sign: number): number =>
      depth(p.map((x, b) => x + (a === b ? sign * e : 0)) as Vec3);
    return side(1) - side(-1);
  });
  const look = solid.look(p);
  const color = [0, 1, 2].map((c) => Math.min(kept(look[c]), 0.9)) as Vec3;
  const metal = look[3];
  return realLightAt(
    scene,
    {
      p,
      n: slope.map((x) => x / Math.hypot(...slope)) as Vec3,
      v,
      material: {
        color,
        f0: color.map((c) => 0.04 * (1 - metal) + c * metal) as Vec3,
        // The squared roughness of the library's highlight exponent.
        a: Math.sqrt(2 / (32 + 2)),
        metal,
      },
    },
    pixel,
    0,
    PATHS * PASSES,
  );
}

async function checkCase(
  device: GPUDevice,
  shared: Pick<RealLightShape, "maps" | "shadeMaps" | "lut" | "sampler">,
  test: Case,
): Promise<Record<string, number>> {
  const { eye, rig, cells } = test;
  const { solid, depth } = shapeOf(test.share, test.pieces);
  const { right, up, forward } = cameraAt(eye);
  const pixelAngle = (2 * TAN) / HEIGHT;
  const aspect = WIDTH / HEIGHT;
  // Clip space back to the world, near plane 1 and far plane 100 away.
  const near = 1;
  const far = 100;
  const invProjView = [
    ...right.map((x) => x * TAN * aspect),
    0,
    ...up.map((x) => x * TAN),
    0,
    ...eye.map((x) => (x * (near - far)) / (2 * near * far)),
    (near - far) / (2 * near * far),
    ...eye.map((x, a) => forward[a] + (x * (near + far)) / (2 * near * far)),
    (near + far) / (2 * near * far),
  ];
  const params = new Float32Array([
    ...forward,
    TOLERANCE,
    test.share,
    1,
    1e-4,
    test.pieces,
  ]).buffer;
  const shape: RealLightShape = {
    ...shared,
    code: LIBRARY,
    balloonLut: null,
    mesh: null,
    backdrop: null,
    params,
    copyParams: () => params,
    shade: new ArrayBuffer(16),
    radius: REGION,
    leaps: solid.leaps,
    pieces: test.pieces,
    key: test.name,
    cells,
  };
  const picture: RealLightPicture = {
    width: WIDTH,
    height: HEIGHT,
    imageOffset: [0, 0],
    imageExtent: [WIDTH, HEIGHT],
    invProjView,
    eye,
    pixelAngle,
    rig,
    behind: REAL_LIGHT_BEHIND.sky,
    floor: {
      fadeStart: 6,
      fadeEnd: 9,
      center: [0, 0],
      glow: 0.1,
      key: "floor",
    },
    radius: REGION,
    views: 1,
    jitter: () => [0.5, 0.5],
    passesPerView: PASSES,
    paths: PATHS,
  };
  const engine = new RealLightCompute(device, { balloon: false, mesh: false });
  try {
    const frame = await engine.render(shape, picture, { alive: () => true });
    if (!frame) throw new Error("Real light drew no picture");
    const inside = engine as unknown as Inside;
    const at = (part: string): string => `${test.name}, ${part}`;

    const scan = scanRealLight(solid, [0, 0, 0], REGION, cells);
    if (!scan.grid) throw new Error("The reference found no shape");
    const [first] = inside.copy.levels;
    const gridOff = Math.max(
      ...[0, 1, 2].map((a) => Math.abs(first.lo[a] - scan.grid!.lo[a])),
      ...[0, 1, 2].map((a) => Math.abs(first.dim[a] - scan.grid!.dim[a])),
      Math.abs(first.h - scan.grid.h),
    );
    within(gridOff, LIMIT.grid, at("the grid"));

    const levels: RealLightCopy[] = [];
    let cellsOff = 0;
    let colorOff = 0;
    for (const level of inside.copy.levels) {
      const mine = makeRealLightCopy(solid, scan, level, levels.at(-1));
      const theirs = await readLevel(device, inside, level);
      let off = 0;
      mine.distance.forEach((d, i) => {
        if (Math.abs(d - theirs.distance[i]) > 0.05) off++;
        else
          for (let c = 0; c < 4; c++)
            colorOff = Math.max(
              colorOff,
              Math.abs(mine.look[i * 4 + c] - theirs.look[i * 4 + c]),
            );
      });
      cellsOff = Math.max(cellsOff, off / mine.distance.length);
      levels.push(mine);
    }
    within(cellsOff, LIMIT.cells, at("the copy's distances"));
    within(colorOff, LIMIT.color, at("the copy's colors"));

    const { floorY, floorColor } = inside.copy;
    const floorOff = Math.abs((floorY ?? Infinity) + BLOCK[1]) / first.h;
    within(floorOff, LIMIT.floor, at("the floor's height"));
    const floorColorOff = Math.max(
      ...FLOOR_COLOR.map((c, a) => Math.abs(floorColor[a] - c)),
    );
    within(floorColorOff, LIMIT.floorColor, at("the floor's color"));

    const pixels = new Uint32Array(
      await readBuffer(device, WIDTH * HEIGHT * 16, (encoder, to) => {
        encoder.copyBufferToBuffer(
          inside.buffers.get("pixels")!,
          0,
          to,
          0,
          WIDTH * HEIGHT * 16,
        );
      }),
    );
    const ts = new Float32Array(pixels.buffer);
    const scene: RealLightScene = {
      levels,
      solid,
      rig,
      floor: { ...picture.floor!, y: -BLOCK[1], color: FLOOR_COLOR },
      radius: REGION,
    };
    let gpuSum = 0;
    let cpuSum = 0;
    let pixelOff = 0;
    let shapes = 0;
    let drawn = 0;
    let apart = 0;
    for (let i = 0; i < WIDTH * HEIGHT; i += STRIDE) {
      const x = (((i % WIDTH) + 0.5) / WIDTH) * 2 - 1;
      const y = ((Math.floor(i / WIDTH) + 0.5) / HEIGHT) * 2 - 1;
      const ray = [0, 1, 2].map(
        (a) => forward[a] + right[a] * x * TAN * aspect + up[a] * y * TAN,
      );
      const length = Math.hypot(...ray);
      const v = ray.map((r) => -r / length) as Vec3;
      const seen = firstSeen(solid, eye, v);
      const kind = pixels[i * 4 + 3] >>> 30;
      // Past its fade the floor is there no more, but still hides the sky.
      const gone =
        seen.kind === KIND.floor &&
        realLightFloorCoverage(
          scene.floor!,
          eye.map((e, a) => e - v[a] * seen.t) as Vec3,
        ) === 0;
      drawn++;
      if (
        kind !== (gone ? KIND.open : seen.kind) ||
        Math.abs(seen.t - ts[i * 4]) > LIMIT.hit
      ) {
        apart++;
        continue;
      }
      if (kind === KIND.shape) shapes++;
      // The light of the GPU's own point. The two marches stop up to a
      // hundredth of a unit apart on a leaping estimate, and light that sets
      // out from the surface itself would show that instead of its own faults.
      const t = kind === KIND.open ? seen.t : ts[i * 4];
      const mine = lightSeen(scene, depth, { kind: seen.kind, t }, eye, v, i);
      let off = 0;
      for (let c = 0; c < 3; c++) {
        cpuSum += mine[c];
        gpuSum += frame.light[i * 4 + c];
        off += Math.abs(mine[c] - frame.light[i * 4 + c]);
      }
      pixelOff += off;
    }
    if (shapes < 50) throw new Error(`${test.name} shows too little shape`);
    return {
      levels: levels.length,
      cellsOff,
      colorOff,
      floorOff,
      floorColorOff,
      apart: within(apart / drawn, LIMIT.apart, at("what the camera sees")),
      meanOff: within(
        Math.abs(gpuSum / cpuSum - 1),
        LIMIT.mean,
        at("the picture's light"),
      ),
      pixelOff: within(
        pixelOff / cpuSum,
        LIMIT.pixel,
        at("the light of single pixels"),
      ),
      light: cpuSum / drawn / 3,
      worstMs: engine.timings.worstMs,
    };
  } finally {
    engine.destroy();
  }
}

/** Every part of real light against the CPU, on this browser's GPU. */
export async function checkRealLight(): Promise<{
  pass: true;
  software: boolean;
  wallMs: number;
  cases: Record<string, Record<string, number>>;
  searches: Record<string, Record<string, number>>;
}> {
  const start = performance.now();
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("no WebGPU adapter");
  const device = await adapter.requestDevice();
  const failures: string[] = [];
  device.onuncapturederror = (event) => {
    failures.push(event.error.message);
  };
  const buffer = (): GPUBuffer =>
    device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE });
  const lut = device.createTexture({
    size: [1, 1],
    format: "rgba8unorm",
    usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const shared = {
    maps: buffer(),
    shadeMaps: buffer(),
    lut,
    sampler: device.createSampler({ magFilter: "linear", minFilter: "linear" }),
  };
  const sun = resolveRealLightRig([0.5, 0.8, 0.6], undefined);
  const cases: Case[] = [
    {
      name: "sun",
      rig: sun,
      share: 1,
      pieces: 1,
      eye: [2.2, 1.6, 2.4],
      cells: 40,
    },
    // A coarse copy, so that what its light asks of the shape itself shows.
    {
      name: "lamps on a leaping estimate",
      rig: resolveRealLightRig([0, 1, 0], {
        ...DEFAULT_SURFACE_LIGHTING,
        lights: [
          {
            position: [1.6, 1.5, 1],
            normal: [-1, -0.8, -0.6],
            color: [1, 0.8, 0.6],
            radius: 0.2,
            intensity: 40,
          },
          {
            position: [-1.8, 1, 0.5],
            normal: [1, -0.4, -0.2],
            color: [0.4, 0.6, 1],
            radius: 0.3,
            intensity: 30,
          },
        ],
      }),
      share: 0.4,
      pieces: 1,
      eye: [2.2, 1.6, 2.4],
      cells: 16,
    },
    // One bounce, so that one more or less shows.
    {
      name: "close-up in pieces",
      rig: { ...sun, bounces: 1 },
      share: 1,
      pieces: 3,
      eye: [0.5, 0.65, 0.75],
      cells: 24,
    },
  ];
  try {
    const out: Record<string, Record<string, number>> = {};
    for (const test of cases)
      out[test.name] = await checkCase(device, shared, test);
    if (out["close-up in pieces"].levels < 2)
      throw new Error("The close-up asked for no finer copy");
    const searches = await checkRealLightSearches(device);
    if (failures.length > 0) throw new Error(failures[0]);
    for (const [name, row] of Object.entries(searches)) {
      const { worst, placeOff, colorsOff } = row;
      const limit = name === "final swirl" ? LIMIT.swirl : LIMIT.search;
      within(worst, limit, `${name}, the searches`);
      within(placeOff, LIMIT.search, `${name}, the place in the slice`);
      within(colorsOff, 0, `${name}, the colors looked up`);
    }
    return {
      pass: true,
      software: webgpuAdapterStatus(
        adapter.info,
        (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
      ).software,
      wallMs: performance.now() - start,
      cases: out,
      searches,
    };
  } finally {
    device.destroy();
  }
}
