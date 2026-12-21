/**
 * The rounded skin, shared by 3D and 4D. The latter is a three-dimensional
 * distance transform with a fourth, squared distance in its initial costs.
 * Measuring w after projecting, or keeping only one point per cell, makes
 * the object jump as the slice turns. See docs/rounded-glass.md.
 */
import { toTransform4 } from "./affine4";
import {
  preparePlotWeights,
  runChaosGame,
  visiblePointIndices,
} from "./chaos-game";
import { runChaosGame4 } from "./chaos-game-4d";
import { transformColors } from "./color";
import { composeRotorProjection4 } from "./project4";
import { mulberry32 } from "./rng";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Vec3,
  Vec4,
} from "./types";
import { clamp } from "./vec";

export const GLASS_LOOKS = ["clear", "colored", "sealed"] as const;
export type GlassLook = (typeof GLASS_LOOKS)[number];
export const GLASS_SURROUNDINGS = ["studio", "scene"] as const;
/** What a point-backed skin is colored by. Formula subjects use Surface's
 * color source instead, so this setting never reaches them. */
export const GLASS_COLOR_SOURCES = ["transform", "height", "radius"] as const;
export type GlassColorSource = (typeof GLASS_COLOR_SOURCES)[number];
export const GLASS_RANGES = {
  thickness: [2, 20],
  smoothness: [0, 100],
  colorStrength: [0, 100],
} as const;

/** What the skin and its tint are made from, in percent. Thickness is a share
 * of the radius, smoothness 100% is a blur of a tenth of it, and the default
 * color strength is the approved recipe's 2.2. Absent means the default. */
export interface GlassSettings {
  look?: GlassLook;
  thickness?: number;
  smoothness?: number;
  colorStrength?: number;
  surroundings?: (typeof GLASS_SURROUNDINGS)[number];
  /** Point-backed subjects only. Absent is By Transform. */
  colorSource?: GlassColorSource;
}

export function resolveGlass(
  settings?: GlassSettings,
): Required<GlassSettings> {
  return {
    look: settings?.look ?? "clear",
    thickness: settings?.thickness ?? (settings?.look === "sealed" ? 9 : 8),
    smoothness: settings?.smoothness ?? 45,
    colorStrength: settings?.colorStrength ?? 70,
    surroundings: settings?.surroundings ?? "studio",
    colorSource: settings?.colorSource ?? "transform",
  };
}

/** Canonical optional document block, shared by the editor and v1 codec. */
export function compactGlass(input: unknown): GlassSettings | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const raw = input as Record<string, unknown>;
  const settings: GlassSettings = {};
  if (raw.look === "colored" || raw.look === "sealed") settings.look = raw.look;
  if (raw.surroundings === "scene") settings.surroundings = raw.surroundings;
  if (raw.colorSource === "height" || raw.colorSource === "radius")
    settings.colorSource = raw.colorSource;
  const defaults = resolveGlass(settings);
  for (const key of ["thickness", "smoothness", "colorStrength"] as const) {
    const candidate = raw[key];
    if (typeof candidate !== "number" || !Number.isFinite(candidate)) continue;
    const [min, max] = GLASS_RANGES[key];
    const value = clamp(candidate, min, max);
    if (value !== defaults[key]) settings[key] = value;
  }
  return Object.keys(settings).length ? settings : undefined;
}

export const GLASS_SEED = 0x5eed1234;
export const GLASS_SAMPLES = 64;
export const GLASS_EMPTY = 0xffffffff;
export const GLASS_LABEL_BITS = 10;
export const GLASS_LABEL_MASK = (1 << GLASS_LABEL_BITS) - 1;

export interface GlassSystem {
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  schedule?: HybridSchedule | null;
  depthLift?: DepthLift | null;
  fourD: boolean;
}

export interface GlassBall {
  /** Intrinsic coordinates. Rotate the centre with the view, never refit it. */
  center: Vec4;
  /** The scale of every length in the recipe. */
  radius: number;
  /** How far from the centre a point still gets glass. At least the radius,
   * and more for a cloud with a long thin tail. */
  extent: number;
}

export interface GlassPose {
  /** Row-major object to displayed space, with the origin fixed as in Surface. */
  rotor: number[];
  /** Signed world coordinate, including the pose's rotated slice anchor. */
  slice: number;
}

export interface GlassCloud {
  positions: Float32Array;
  w?: Float32Array;
  transformIndices: Uint8Array;
  visible: Uint32Array | null;
}

export function glassPalette(system: GlassSystem): Vec3[] {
  return transformColors(
    system.transforms.length,
    system.transforms.map((t) => t.colorIndex),
  );
}

export function glassCloud(
  system: GlassSystem,
  count: number,
  seed = GLASS_SEED,
): GlassCloud {
  const { transforms, finalTransform, symmetry, schedule, depthLift } = system;
  const rng = mulberry32(seed);
  const cloud = system.fourD
    ? runChaosGame4(
        transforms.map(toTransform4),
        count,
        rng,
        finalTransform && toTransform4(finalTransform),
        symmetry,
        undefined,
        schedule,
        depthLift,
      )
    : runChaosGame(
        transforms,
        count,
        rng,
        finalTransform,
        symmetry,
        undefined,
        schedule,
        depthLift,
      );
  const visible = visiblePointIndices(
    cloud.transformIndices,
    cloud.count,
    preparePlotWeights(transforms, transforms.length),
  );
  return { ...cloud, visible };
}

/** Points that size the object. Every map-made preset settles well within
 * this many, and it is drawn once per edit, never per frame. */
const FIT_POINTS = 65536;
/** Share of the cloud, at each end, that may not set the scale. */
const FIT_TAIL = 0.002;
/** Limits on the radius and the extent, as multiples of the distance that
 * holds 99.8% of the cloud. Most presets end within 1.08 of it; the widest,
 * Dyed Spiral, reaches 1.43. */
const FIT_RADIUS = 1.1;
const FIT_EXTENT = 1.5;

/** The object's bounding ball in its own frame, where a turn cannot change
 * it. A variation can throw single points arbitrarily far. They may neither
 * thicken the glass nor move its middle, so everything follows the settled
 * cloud, and follows it continuously: no slider makes the glass jump. Points
 * beyond the extent get no glass (`depositGlass`), so the skin always closes
 * where a hard clip would cut it open. */
export function glassBall(cloud: GlassCloud): GlassBall {
  const { positions, w, visible } = cloud;
  const count = visible?.length ?? positions.length / 3;
  const center: Vec4 = [0, 0, 0, 0];
  if (!count) return { center, radius: 1, extent: 1 };
  const sorted = new Float32Array(count);
  const tail = Math.floor(count * FIT_TAIL);
  for (let k = 0; k < (w ? 4 : 3); ++k) {
    for (let j = 0; j < count; ++j) {
      const i = visible?.[j] ?? j;
      sorted[j] = k === 3 && w ? w[i] : positions[i * 3 + k];
    }
    sorted.sort();
    center[k] = (sorted[tail] + sorted[count - tail - 1]) / 2;
  }
  for (let j = 0; j < count; ++j) {
    const i = visible?.[j] ?? j;
    sorted[j] = Math.hypot(
      positions[3 * i] - center[0],
      positions[3 * i + 1] - center[1],
      positions[3 * i + 2] - center[2],
      (w?.[i] ?? 0) - center[3],
    );
  }
  sorted.sort();
  const settled = sorted[count - tail - 1];
  const farthest = 1.01 * sorted[count - 1];
  if (!(settled > 1e-6 && Number.isFinite(settled)))
    return { center, radius: 1, extent: 1 };
  return {
    center,
    radius: Math.min(farthest, FIT_RADIUS * settled),
    extent: Math.min(farthest, FIT_EXTENT * settled),
  };
}

/** Size a system once per edit. */
export function glassFit(system: GlassSystem): GlassBall {
  return glassBall(glassCloud(system, FIT_POINTS));
}

/** The fit and both point ramps, measured on one fit cloud. */
export function glassMeasure(system: GlassSystem): {
  ball: GlassBall;
  ramps: Record<GlassRamp["mode"], GlassRamp>;
} {
  const cloud = glassCloud(system, FIT_POINTS);
  return {
    ball: glassBall(cloud),
    ramps: {
      height: glassRamp(cloud, "height"),
      radius: glassRamp(cloud, "radius"),
    },
  };
}

/** A point skin's Height or Radius coordinate, normalized as Points does it
 * (color.ts's buildColors and buildColors4): Height spans the cloud's raw Y,
 * Radius the distance from the origin in 3D and from the cloud's 4D centre
 * in 4D. Both are intrinsic, so a turn or a slice never recolors the skin. */
export interface GlassRamp {
  mode: "height" | "radius";
  center: Vec4;
  lo: number;
  scale: number;
}

/** Measure once per edit on the fixed fit cloud, never per frame. */
export function glassRamp(
  cloud: Pick<GlassCloud, "positions" | "w">,
  mode: GlassRamp["mode"],
): GlassRamp {
  const { positions, w } = cloud;
  const count = positions.length / 3;
  const center: Vec4 = [0, 0, 0, 0];
  if (mode === "radius" && w && count) {
    const lo = [Infinity, Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) {
        const v = k === 3 ? w[i] : positions[i * 3 + k];
        lo[k] = Math.min(lo[k], v);
        hi[k] = Math.max(hi[k], v);
      }
    }
    for (let k = 0; k < 4; k++) center[k] = (lo[k] + hi[k]) / 2;
  }
  const ramp: GlassRamp = { mode, center, lo: 0, scale: 1 };
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < count; i++) {
    const v = glassRampCoordinate(
      ramp,
      positions[i * 3],
      positions[i * 3 + 1],
      positions[i * 3 + 2],
      w?.[i] ?? 0,
    );
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  if (!count) return ramp;
  return { mode, center, lo: min, scale: 1 / (max - min || 1) };
}

function glassRampCoordinate(
  ramp: GlassRamp,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  if (ramp.mode === "height") return y;
  const [cx, cy, cz, cw] = ramp.center;
  return Math.hypot(x - cx, y - cy, z - cz, w - cw);
}

/** The label a point offers under a ramp: one of 256 entries of the ramp's
 * lookup table, the same quantization the formula sources use. */
export function glassRampLabel(
  ramp: GlassRamp,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  const t = (glassRampCoordinate(ramp, x, y, z, w) - ramp.lo) * ramp.scale;
  return Math.min(255, Math.floor(clamp(t, 0, 1) * 256));
}

export function glassProjection(pose: GlassPose): Float64Array {
  return composeRotorProjection4(pose.rotor, [0, 0, 0, 0]);
}

export function projectGlassPoint(
  rows: Float64Array,
  x: number,
  y: number,
  z: number,
  w: number,
): Vec4 {
  const row = (i: number) =>
    rows[i] * x +
    rows[i + 1] * y +
    rows[i + 2] * z +
    rows[i + 3] * w +
    rows[i + 4];
  return [row(0), row(5), row(10), row(15)];
}

/** All lengths are world units except sigma, colorSigma and reach (cells). */
export interface GlassGrid {
  size: number;
  center: Vec3;
  /** The ball's middle along the slice axis. */
  centerW: number;
  radius: number;
  extent: number;
  bound: number;
  lo: Vec3;
  h: number;
  reach: number;
  costScale: number;
  coat: number;
  sigma: number;
  colorSigma: number;
  slice: number;
}

export function glassGrid(
  ball: GlassBall,
  pose: GlassPose | null,
  settings: GlassSettings = {},
  size = 160,
): GlassGrid {
  const { radius, extent } = ball;
  const [x, y, z, w] = pose
    ? projectGlassPoint(glassProjection(pose), ...ball.center)
    : ball.center;
  const slice = pose?.slice ?? 0;
  const { thickness, smoothness } = resolveGlass(settings);
  const coat = thickness * 0.01 * radius;
  const blur = smoothness * 0.001 * radius;
  const outer = Math.sqrt(
    Math.max(0.05 * radius ** 2, (extent + coat) ** 2 - (slice - w) ** 2),
  );
  const h = (2 * (outer + 3 * blur)) / (size - 7);
  const reach = Math.min(size - 1, Math.ceil((coat + 3 * blur) / h) + 1);
  // 22 unsigned cost bits. At the normal 15-cell reach there are 16384
  // steps/cell². A thick coat or a grazing slice may need a wider band.
  const costScale =
    2 ** Math.min(14, Math.floor(Math.log2(0x3ffffe / (reach * reach))));
  const half = (h * (size - 1)) / 2;
  return {
    size,
    center: [x, y, z],
    centerW: w,
    radius,
    extent,
    bound: outer * 1.01 + h,
    lo: [x - half, y - half, z - half],
    h,
    reach,
    costScale,
    coat,
    sigma: blur / h,
    colorSigma: (0.025 * radius) / h,
    slice,
  };
}

export function glassTint(settings: GlassSettings): number {
  const { look, colorStrength } = resolveGlass(settings);
  return look === "colored" ? (colorStrength / 70) * 2.2 : 0;
}

/** One cost offer to each surrounding lattice site. A signless 4D offset
 * matters even at a point exactly coincident with an xyz site. */
export function depositGlass(
  grid: GlassGrid,
  cells: Uint32Array,
  x: number,
  y: number,
  z: number,
  w: number,
  label: number,
  extraCost = 0,
): void {
  const { size, h, lo, slice, coat, costScale, reach, center } = grid;
  const dw = (w - slice) / h;
  if (Math.abs(dw) > reach) return;
  if (
    Math.hypot(x - center[0], y - center[1], z - center[2], w - grid.centerW) >
    grid.extent
  )
    return;
  const gx = (x - lo[0]) / h,
    gy = (y - lo[1]) / h,
    gz = (z - lo[2]) / h;
  const i = Math.floor(gx),
    j = Math.floor(gy),
    k = Math.floor(gz);
  if (!(
    i >= 1 &&
    j >= 1 &&
    k >= 1 &&
    i < size - 2 &&
    j < size - 2 &&
    k < size - 2
  ))
    return;
  for (let corner = 0; corner < 8; ++corner) {
    const a = i + (corner & 1),
      b = j + ((corner >> 1) & 1),
      c = k + (corner >> 2);
    const dx = Math.abs(gx - a),
      dy = Math.abs(gy - b),
      dz = Math.abs(gz - c);
    const r2 = dx * dx + dy * dy + dz * dz;
    const cost =
      r2 +
      ((2 * coat) / h) * (0.6 * Math.max(dx, dy, dz) + 0.4 * Math.sqrt(r2)) +
      dw * dw +
      extraCost;
    if (cost >= reach * reach) continue;
    const key =
      ((Math.floor(cost * costScale) << GLASS_LABEL_BITS) |
        (label & GLASS_LABEL_MASK)) >>>
      0;
    const index = (c * size + b) * size + a;
    cells[index] = Math.min(cells[index], key);
  }
}

/** Without a ramp each point offers its map's index, By Transform. */
export function glassSeeds(
  grid: GlassGrid,
  cloud: GlassCloud,
  pose: GlassPose | null,
  ramp: GlassRamp | null = null,
): Uint32Array {
  const cells = new Uint32Array(grid.size ** 3).fill(GLASS_EMPTY);
  const rows = pose && glassProjection(pose);
  const { positions, w, transformIndices, visible } = cloud;
  const count = visible?.length ?? transformIndices.length;
  for (let j = 0; j < count; ++j) {
    const i = visible?.[j] ?? j;
    const x = positions[i * 3],
      y = positions[i * 3 + 1],
      z = positions[i * 3 + 2],
      pw = w?.[i] ?? 0;
    const label = ramp
      ? glassRampLabel(ramp, x, y, z, pw)
      : transformIndices[i];
    if (rows)
      depositGlass(grid, cells, ...projectGlassPoint(rows, x, y, z, pw), label);
    else depositGlass(grid, cells, x, y, z, 0, label);
  }
  return cells;
}

/** Separable lower envelope. The label is the deterministic tie-breaker.
 * JS comparisons are unsigned here and the empty sentinel cannot wrap. */
export function glassNearest(
  grid: GlassGrid,
  input: Uint32Array,
  axis: number,
): Uint32Array {
  const { size, reach, costScale } = grid;
  const out = new Uint32Array(input.length);
  const stride = size ** axis;
  const unit = costScale * (1 << GLASS_LABEL_BITS);
  for (let i = 0; i < input.length; ++i) {
    const at = Math.floor(i / stride) % size;
    let best = GLASS_EMPTY;
    for (
      let s = Math.max(-reach, -at);
      s <= Math.min(reach, size - 1 - at);
      ++s
    ) {
      best = Math.min(best, input[i + s * stride] + s * s * unit);
    }
    out[i] = best;
  }
  return out;
}

/** RGBA in the same units as the filtered volume. Alpha is the signed
 * distance divided by the intrinsic radius, independent of the slice. */
export function glassField(
  grid: GlassGrid,
  nearest: Uint32Array,
  colors: Vec3[],
): Float32Array {
  const out = new Float32Array(nearest.length * 4);
  const missing: Vec3 = [0.5, 0.5, 0.5];
  for (let i = 0; i < nearest.length; ++i) {
    const key = nearest[i];
    const distance =
      key === GLASS_EMPTY
        ? grid.reach
        : Math.min(
            grid.reach,
            Math.sqrt((key >>> GLASS_LABEL_BITS) / grid.costScale),
          );
    out.set(
      key === GLASS_EMPTY ? missing : colors[key & GLASS_LABEL_MASK],
      i * 4,
    );
    out[4 * i + 3] = (distance * grid.h - grid.coat) / grid.radius;
  }
  return out;
}

export function glassBlur(
  grid: GlassGrid,
  input: Float32Array,
  axis: number,
): Float32Array {
  const { size, sigma, colorSigma } = grid;
  const out = new Float32Array(input.length);
  const stride = size ** axis;
  const radius = Math.ceil(2.8 * Math.max(sigma, colorSigma));
  const weights = (s: number) => {
    const w = Array.from({ length: radius + 1 }, (_, i) =>
      i === 0 ? 1 : s === 0 ? 0 : Math.exp((-0.5 * i * i) / (s * s)),
    );
    const sum = w.reduce((a, b) => a + 2 * b, -1);
    return w.map((v) => v / sum);
  };
  const distance = weights(sigma),
    color = weights(colorSigma);
  for (let i = 0; i < input.length / 4; ++i) {
    const at = Math.floor(i / stride) % size;
    let r = 0,
      g = 0,
      b = 0,
      d = 0;
    for (let s = -radius; s <= radius; ++s) {
      const index = (i + (clamp(at + s, 0, size - 1) - at) * stride) * 4;
      const weight = color[Math.abs(s)];
      r += input[index] * weight;
      g += input[index + 1] * weight;
      b += input[index + 2] * weight;
      d += input[index + 3] * distance[Math.abs(s)];
    }
    out.set([r, g, b, d], i * 4);
  }
  return out;
}

export function glassVolume(
  grid: GlassGrid,
  seeds: Uint32Array,
  colors: Vec3[],
) {
  let nearest = seeds;
  for (let axis = 0; axis < 3; ++axis)
    nearest = glassNearest(grid, nearest, axis);
  const raw = glassField(grid, nearest, colors);
  let volume = raw;
  for (let axis = 0; axis < 3; ++axis) volume = glassBlur(grid, volume, axis);
  return { raw, volume };
}
