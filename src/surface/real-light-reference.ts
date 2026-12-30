/**
 * Real light on the CPU: the plain version of every part the GPU runs
 * (`real-light-gpu.ts`), step for step and with the same random numbers.
 *
 * NOTHING IN THE APP CALLS IT. The unit tests hold it to physics, and the GPU
 * bench (`src/app/gpu-bench/real-light.ts`) holds the GPU to it. So a change
 * to either side has to be made on both.
 */
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_CLOSE_CELLS,
  REAL_LIGHT_CLOSE_POINTS,
  REAL_LIGHT_CLOSE_QUERIES,
  REAL_LIGHT_FAR_METAL,
  REAL_LIGHT_GRAIN,
  REAL_LIGHT_LIFT_CELLS,
  REAL_LIGHT_METAL_BOUNCES,
  REAL_LIGHT_MORE_PATHS,
  REAL_LIGHT_OVER_CELLS,
  REAL_LIGHT_OWN_CELLS,
  REAL_LIGHT_RELIFT_CELLS,
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_SCAN_REACH_CELLS,
  REAL_LIGHT_SEED_CELLS,
  REAL_LIGHT_SOLID_CELLS,
  REAL_LIGHT_SOLID_CELLS_LEAPING,
  REAL_LIGHT_TAP_CELLS,
  REAL_LIGHT_TOUCH_CELLS,
  REAL_LIGHT_UNDER_CELLS,
  realLightFloodSteps,
  realLightGrid,
  type RealLightGrid,
  type RealLightRig,
} from "./real-light";
import type { Vec3 } from "../shape/vec";

// --- vectors ---------------------------------------------------------------

export type Mutable3 = [number, number, number];
export const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** a + b * t */
export const along = (a: Vec3, b: Vec3, t: number): Mutable3 => [
  a[0] + b[0] * t,
  a[1] + b[1] * t,
  a[2] + b[2] * t,
];
export const times = (a: Vec3, b: Vec3): Mutable3 => [
  a[0] * b[0],
  a[1] * b[1],
  a[2] * b[2],
];
export const scaled = (a: Vec3, t: number): Mutable3 => [
  a[0] * t,
  a[1] * t,
  a[2] * t,
];
export const unit = (a: Vec3): Mutable3 => scaled(a, 1 / Math.hypot(...a));
export const mix = (a: Vec3, b: Vec3, t: number): Mutable3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const largest = (a: Vec3): number => Math.max(a[0], a[1], a[2]);
export const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(Math.max(x, lo), hi);
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const map3 = (f: (axis: 0 | 1 | 2) => number): Mutable3 => [
  f(0),
  f(1),
  f(2),
];

// --- the copy --------------------------------------------------------------

/** A shape, as making its copy asks about it. */
export interface RealLightSolid {
  /** Never more than the distance to the surface. */
  distance: (p: Vec3) => number;
  /** The surface's sRGB color near p, and its metal share. */
  look: (p: Vec3) => readonly [number, number, number, number];
  /** Its estimate leaps, as an escape-time one does. */
  leaps: boolean;
}

/** One level of the copy, x fastest. */
export interface RealLightCopy extends RealLightGrid {
  /** Cells to the surface. */
  distance: Float32Array;
  /** sRGB color and metal share of the nearest cell that holds surface. */
  look: Float32Array;
}

export interface RealLightScan {
  lo: Vec3;
  h: number;
  /** Distance at each point, as far as the scan looks; 0 where the shape is
   * about a cell away. */
  distance: Float32Array;
  /** The grid of the copy, or null where there is no shape. */
  grid: RealLightGrid | null;
}

const NO_SEED = 0xffffffff;

/** Look for the shape everywhere in its bounding ball, and fit a grid. */
export function scanRealLight(
  solid: RealLightSolid,
  center: Vec3,
  radius: number,
  cells = REAL_LIGHT_CELLS,
): RealLightScan {
  const n = REAL_LIGHT_SCAN_CELLS;
  const h = (2 * radius) / n;
  const lo = map3((a) => center[a] - radius);
  const distance = new Float32Array(n ** 3);
  const low = [n, n, n];
  const high = [0, 0, 0];
  for (let i = 0; i < distance.length; i++) {
    const c = [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)];
    const d = solid.distance(map3((a) => lo[a] + (c[a] + 0.5) * h));
    if (d >= REAL_LIGHT_SEED_CELLS * h) {
      distance[i] = Math.min(d, REAL_LIGHT_SCAN_REACH_CELLS * h);
      continue;
    }
    for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a], c[a]);
      high[a] = Math.max(high[a], c[a] + 1);
    }
  }
  return {
    lo,
    h,
    distance,
    grid:
      high[0] === 0
        ? null
        : realLightGrid(
            map3((a) => lo[a] + low[a] * h),
            map3((a) => lo[a] + high[a] * h),
            cells,
          ),
  };
}

/** Jump flooding: for each cell the nearest one that holds surface, found by
 * asking neighbors at ever shorter range. Seeds are packed as on the GPU. */
export function floodRealLight(
  dim: readonly [number, number, number],
  seeds: Uint32Array,
): Uint32Array {
  let from = seeds;
  const away = (s: number, x: number, y: number, z: number): number =>
    ((s & 1023) - x) ** 2 +
    (((s >>> 10) & 1023) - y) ** 2 +
    (((s >>> 20) & 1023) - z) ** 2;
  for (const step of realLightFloodSteps(dim)) {
    const to = new Uint32Array(from.length);
    let at = 0;
    for (let z = 0; z < dim[2]; z++)
      for (let y = 0; y < dim[1]; y++)
        for (let x = 0; x < dim[0]; x++, at++) {
          let best = from[at];
          let nearest = best === NO_SEED ? Infinity : away(best, x, y, z);
          for (let k = 0; k < 27; k++) {
            const qx = x + ((k % 3) - 1) * step;
            const qy = y + ((Math.floor(k / 3) % 3) - 1) * step;
            const qz = z + (Math.floor(k / 9) - 1) * step;
            if (
              qx < 0 ||
              qy < 0 ||
              qz < 0 ||
              qx >= dim[0] ||
              qy >= dim[1] ||
              qz >= dim[2]
            )
              continue;
            const s = from[(qz * dim[1] + qy) * dim[0] + qx];
            if (s === NO_SEED) continue;
            const d = away(s, x, y, z);
            if (d < nearest) {
              nearest = d;
              best = s;
            }
          }
          to[at] = best;
        }
    from = to;
  }
  return from;
}

/** Make one level: ask every cell, flood, and settle on one distance. A finer
 * level rests on the one it is a part of. */
export function makeRealLightCopy(
  solid: RealLightSolid,
  scan: Pick<RealLightScan, "lo" | "h" | "distance">,
  grid: RealLightGrid,
  parent?: RealLightCopy,
): RealLightCopy {
  const { lo, h, dim } = grid;
  const n = REAL_LIGHT_SCAN_CELLS;
  const cells = dim[0] * dim[1] * dim[2];
  const own = new Float32Array(cells);
  const color = new Float32Array(cells * 3);
  const seeds = new Uint32Array(cells);
  for (let at = 0; at < cells; at++) {
    const c = [
      at % dim[0],
      Math.floor(at / dim[0]) % dim[1],
      Math.floor(at / dim[0] / dim[1]),
    ];
    const p = map3((a) => lo[a] + (c[a] + 0.5) * h);
    let d = REAL_LIGHT_SEED_CELLS * h;
    let look: readonly number[] | null = null;
    const empty =
      (!solid.leaps && scannedEmpty(scan, n, p, d)) ||
      (parent && (realLightDistanceAt(parent, p) - 1) * parent.h > d);
    if (!empty) {
      d = solid.leaps ? settledDistance(solid, p, h) : solid.distance(p);
      if (d < REAL_LIGHT_SEED_CELLS * h) look = solid.look(p);
    }
    own[at] = eighth(d / h / REAL_LIGHT_OWN_CELLS) * REAL_LIGHT_OWN_CELLS;
    seeds[at] = NO_SEED;
    if (look) {
      for (let i = 0; i < 3; i++) color[at * 3 + i] = eighth(look[i]);
      const metal = Math.floor(clamp(look[3], 0, 1) * 3 + 0.5);
      seeds[at] = (c[0] | (c[1] << 10) | (c[2] << 20) | (metal << 30)) >>> 0;
    }
  }
  const nearest = floodRealLight(dim, seeds);
  const distance = new Float32Array(cells);
  const look = new Float32Array(cells * 4);
  for (let at = 0; at < cells; at++) {
    const s = nearest[at];
    if (s === NO_SEED) {
      distance[at] = 1000;
      continue;
    }
    const q = [s & 1023, (s >>> 10) & 1023, (s >>> 20) & 1023];
    const away = Math.hypot(
      q[0] - (at % dim[0]),
      q[1] - (Math.floor(at / dim[0]) % dim[1]),
      q[2] - Math.floor(at / dim[0] / dim[1]),
    );
    distance[at] = clamp(
      own[at],
      Math.max(away - REAL_LIGHT_UNDER_CELLS, 0),
      away + REAL_LIGHT_OVER_CELLS,
    );
    const source = (q[2] * dim[1] + q[1]) * dim[0] + q[0];
    look.set(color.subarray(source * 3, source * 3 + 3), at * 4);
    look[at * 4 + 3] = (s >>> 30) / 3;
  }
  return { ...grid, distance, look };
}

/** What a channel of an 8-bit texture keeps. */
const eighth = (x: number): number => Math.round(clamp(x, 0, 1) * 255) / 255;

/** Empty for certain: the nearest scanned point is further from the shape
 * than this one is from that point. */
function scannedEmpty(
  scan: Pick<RealLightScan, "lo" | "h" | "distance">,
  n: number,
  p: Vec3,
  seed: number,
): boolean {
  const s = map3((a) =>
    clamp(Math.floor((p[a] - scan.lo[a]) / scan.h + 0.001), 0, n - 1),
  );
  const away = Math.hypot(
    ...map3((a) => p[a] - scan.lo[a] - (s[a] + 0.5) * scan.h),
  );
  return scan.distance[(s[2] * n + s[1]) * n + s[0]] > away + seed;
}

/** The distance a leaping estimate means, from its slope and four more
 * points around the cell. */
function settledDistance(solid: RealLightSolid, p: Vec3, h: number): number {
  const e = REAL_LIGHT_TAP_CELLS * h;
  const corners = [
    [1, -1, -1],
    [-1, -1, 1],
    [-1, 1, -1],
    [1, 1, 1],
  ].map((k) => scaled(k as Vec3, 0.57735));
  const near = corners.map((k) => solid.distance(along(p, k, e)));
  const g = corners.reduce<Vec3>(
    (sum, k, i) => along(sum, k, near[i]),
    [0, 0, 0],
  );
  const slope = clamp((Math.hypot(...g) * 0.75) / e, 0.08, 1);
  return Math.min(solid.distance(p), Math.min(...near) + e * slope) / slope;
}

// --- reading the copy ------------------------------------------------------

/** What light travels through. */
export interface RealLightScene {
  /** The whole shape first, then finer parts of it. */
  levels: readonly RealLightCopy[];
  /** The shape itself, which a leaping one is asked at the start of a ray. */
  solid: RealLightSolid;
  rig: RealLightRig;
  floor: {
    y: number;
    fadeStart: number;
    fadeEnd: number;
    center: readonly [number, number];
    color: Vec3;
    glow: number;
  } | null;
  radius: number;
}

/** Linear filtering between cell centers, as a texture does it. */
function sampled(
  copy: RealLightGrid,
  data: Float32Array,
  stride: number,
  channel: number,
  p: Vec3,
): number {
  const { lo, h, dim } = copy;
  const q = map3((a) => clamp((p[a] - lo[a]) / h, 0.5, dim[a] - 0.5) - 0.5);
  const i = q.map(Math.floor);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    let weight = 1;
    const c = [0, 1, 2].map((a) => {
      const up = (k >> a) & 1;
      weight *= up ? q[a] - i[a] : 1 - q[a] + i[a];
      return Math.min(i[a] + up, dim[a] - 1);
    });
    sum +=
      weight *
      data[((c[2] * dim[1] + c[1]) * dim[0] + c[0]) * stride + channel];
  }
  return sum;
}

export function realLightDistanceAt(copy: RealLightCopy, p: Vec3): number {
  return sampled(copy, copy.distance, 1, 0, p);
}

export function levelAt(levels: readonly RealLightCopy[], p: Vec3): number {
  for (let l = levels.length - 1; l >= 0; l--) {
    const { lo, h, dim } = levels[l];
    const inside = [0, 1, 2].every((a) => {
      const q = (p[a] - lo[a]) / h;
      return q >= 0.5 && q <= dim[a] - 0.5;
    });
    if (inside) return l;
  }
  return -1;
}

export const inverse = (rd: Vec3): Mutable3 =>
  map3((a) => 1 / (Math.abs(rd[a]) < 1e-7 ? 1e-7 : rd[a]));

export function span(
  copy: RealLightGrid,
  ro: Vec3,
  inv: Vec3,
): [number, number] {
  let near = -Infinity;
  let far = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = (copy.lo[i] + 0.5 * copy.h - ro[i]) * inv[i];
    const b = (copy.lo[i] + (copy.dim[i] - 0.5) * copy.h - ro[i]) * inv[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return [near, far];
}

export interface RealLightHit {
  /** -1 when nothing is in the way. */
  t: number;
  level: number;
}

/** A light ray, from the finest level that holds its start into coarser
 * ones. */
export function traceRealLight(
  scene: Pick<RealLightScene, "levels" | "solid">,
  ro: Vec3,
  rd: Vec3,
  tMax: number,
  tMin = 0,
): RealLightHit {
  const { levels } = scene;
  const none: RealLightHit = { t: -1, level: 0 };
  const limit = scene.solid.leaps
    ? REAL_LIGHT_SOLID_CELLS_LEAPING
    : REAL_LIGHT_SOLID_CELLS;
  const inv = inverse(rd);
  let l = levelAt(levels, along(ro, rd, tMin));
  // A ray that starts on the surface may climb out of its own cells first.
  const climbing = l >= 0;
  let t = tMin;
  if (l < 0) {
    const whole = span(levels[0], ro, inv);
    t = Math.max(whole[0], tMin);
    if (Math.min(whole[1], tMax) <= t) return none;
    l = 0;
  }
  let left = 160;
  for (; l >= 0; l--) {
    const { h } = levels[l];
    const end = Math.min(span(levels[l], ro, inv)[1], tMax);
    while (t < end && left > 0) {
      left--;
      const d = realLightDistanceAt(levels[l], along(ro, rd, t));
      const solid = climbing ? clamp(0.05 + (0.2 * t) / h, 0.05, limit) : limit;
      if (d < solid) return { t, level: l };
      t += Math.max(0.95 * d, 0.35) * h;
    }
    if (end >= tMax || left === 0) return none;
    t = Math.min(t, end);
  }
  return none;
}

/** A ray from one of a path's first points. A leaping shape is cheap enough to
 * be asked itself for the first few cells, which keeps shadows fine. */
function traceClose(
  scene: RealLightScene,
  ro: Vec3,
  rd: Vec3,
  tMax: number,
): RealLightHit {
  const { levels, solid } = scene;
  if (!solid.leaps) return traceRealLight(scene, ro, rd, tMax);
  const level = Math.max(levelAt(levels, ro), 0);
  const { h } = levels[level];
  const near = REAL_LIGHT_TOUCH_CELLS * h;
  let t = 0;
  let before = 0;
  for (let i = 0; i < REAL_LIGHT_CLOSE_QUERIES; i++) {
    if (t >= tMax) return { t: -1, level: 0 };
    const p = along(ro, rd, t);
    const g = realLightDistanceAt(levels[level], p);
    if (
      t >= REAL_LIGHT_CLOSE_CELLS * h &&
      g > REAL_LIGHT_SOLID_CELLS_LEAPING + 0.2
    )
      break;
    const d = solid.distance(p);
    if (d < near) return { t: before, level };
    before = t;
    t += Math.max(Math.min(d, (Math.max(g, 0) + 0.5) * h), near);
  }
  return traceRealLight(scene, ro, rd, tMax, t);
}

/** How far off the surface light starts at a point the camera sees. */
function liftOff(scene: RealLightScene, p: Vec3, n: Vec3): number {
  const { levels, solid } = scene;
  const { h } = levels[Math.max(levelAt(levels, p), 0)];
  if (!solid.leaps) return REAL_LIGHT_LIFT_CELLS * h;
  // The point may lie a little inside: go out until the shape lets go.
  const near = REAL_LIGHT_TOUCH_CELLS * h;
  let lift = 1.5 * near;
  for (let i = 0; i < 6 && solid.distance(along(p, n, lift)) < near; i++)
    lift *= 1.8;
  return lift;
}

// --- the light -------------------------------------------------------------

/** What a surface does to light: linear color, reflectance head on, squared
 * roughness, metal share. */
export interface RealLightMaterial {
  color: Vec3;
  f0: Vec3;
  a: number;
  metal: number;
}

/** A point light is wanted at: where, facing where, seen from where. */
export interface RealLightPoint {
  p: Vec3;
  n: Vec3;
  /** Unit vector toward the viewer. */
  v: Vec3;
  material: RealLightMaterial;
  /** How far off the surface its light starts. */
  lift: number;
}

export function hash(x: number): number {
  const v = (Math.imul(x, 747796405) + 2891336453) >>> 0;
  const w = Math.imul(((v >>> ((v >>> 28) + 4)) ^ v) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}
export const sequence = (start: number, i: number, step: number): number =>
  (((start + Math.imul(i, step)) >>> 0) >>> 8) / 16777216;

/** The choices one light path makes: evenly spread numbers first, then plain
 * random ones. */
export class Choices {
  private at = 0;
  constructor(
    private readonly even: readonly number[],
    private state: number,
  ) {}
  next(): number {
    if (this.at < this.even.length) return this.even[this.at++];
    this.state = hash(this.state);
    return (this.state >>> 8) / 16777216;
  }
  plain(): void {
    this.at = this.even.length;
  }
}

/** The choices of path `i` of a pixel: where on the sun and the lamps the
 * light straight from them starts, and which way the path itself goes on. */
function choicesOf(
  pixel: number,
  i: number,
  { sun, lamps }: RealLightRig,
): { lights: Choices; onward: Choices } {
  const start = hash(pixel * 3 + 11);
  const spread = (seed: number, steps: readonly number[]): number[] => {
    const seeds = [seed, hash(seed), hash((seed + 1) >>> 0)];
    return steps.map((step, k) => sequence(seeds[k], i, step));
  };
  const place = [3242174889, 2447445414];
  const plain = hash(
    (pixel ^ hash((Math.imul(i, 2654435761) + 77) >>> 0)) >>> 0,
  );
  return {
    lights: new Choices(
      [
        ...(largest(sun) > 0 ? spread(start, place) : []),
        ...lamps
          .slice(0, 2)
          .flatMap((_, lamp) =>
            spread(hash((start + 5 + lamp * 4) >>> 0), place),
          ),
      ],
      plain,
    ),
    onward: new Choices(
      spread(hash((start + 17) >>> 0), [2654435769, ...place]),
      plain,
    ),
  };
}

export function basis(n: Vec3): [Vec3, Vec3, Vec3] {
  const s = n[2] >= 0 ? 1 : -1;
  const a = -1 / (s + n[2]);
  const b = n[0] * n[1] * a;
  return [
    [1 + s * n[0] * n[0] * a, s * b, -s * n[0]],
    [b, s + n[1] * n[1] * a, -n[1]],
    n,
  ];
}
export const inBasis = (b: readonly [Vec3, Vec3, Vec3], v: Vec3): Mutable3 =>
  map3((a) => b[0][a] * v[0] + b[1][a] * v[1] + b[2][a] * v[2]);

const ggx = (nh: number, a: number): number =>
  (a * a) / (Math.PI * (nh * nh * (a * a - 1) + 1) ** 2);

/** What a rough coat gets back by light that bounces more than once inside its
 * roughness, as a share of what bounces once: a fit, see the shader's. */
export function rebound(a: number, nv: number): number {
  const t = nv / (nv + a);
  return (
    t * (0.673 - 0.829 * t + 0.137 * nv) + a * nv * (2.712 * a - 0.76 * nv)
  );
}

/** How much of light from l a surface sends toward v, cosine included. */
export function reflected(
  m: RealLightMaterial,
  n: Vec3,
  v: Vec3,
  l: Vec3,
): Mutable3 {
  const nl = dot(n, l);
  if (nl <= 0) return [0, 0, 0];
  const nv = Math.max(dot(n, v), 1e-4);
  const half = unit(along(v, l, 1));
  const nh = Math.max(dot(n, half), 0);
  const grazing = (1 - Math.max(dot(v, half), 0)) ** 5;
  const coated = largest(m.f0) >= 1e-6 ? 1 : 0;
  const fresnel = map3((c) => m.f0[c] + (1 - m.f0[c]) * grazing * coated);
  const a2 = m.a * m.a;
  const visible =
    0.5 /
    (nl * Math.sqrt(nv * nv * (1 - a2) + a2) +
      nv * Math.sqrt(nl * nl * (1 - a2) + a2) +
      1e-7);
  const coat = ggx(nh, m.a) * visible;
  const again = rebound(m.a, nv);
  const body = ((1 - m.metal) * (1 - largest(fresnel))) / Math.PI;
  return map3(
    (c) => (m.color[c] * body + fresnel[c] * coat * (1 + m.f0[c] * again)) * nl,
  );
}

function coatChance(m: RealLightMaterial, nv: number): number {
  const f0 = largest(m.f0);
  if (f0 <= 0) return 0;
  if (m.metal > 0.99) return 1;
  return clamp(f0 + (1 - f0) * (1 - nv) ** 5 + m.metal, 0.12, 0.9);
}

function cosineRay(n: Vec3, choices: Choices): Mutable3 {
  const r = Math.sqrt(choices.next());
  const a = 2 * Math.PI * choices.next();
  return unit(
    inBasis(basis(n), [
      r * Math.cos(a),
      r * Math.sin(a),
      Math.sqrt(Math.max(0, 1 - r * r)),
    ]),
  );
}

/** A facet normal seen from v, chosen as often as it is seen. */
export function facet(v: Vec3, n: Vec3, a: number, choices: Choices): Mutable3 {
  const b = basis(n);
  const vh = unit([a * dot(v, b[0]), a * dot(v, b[1]), dot(v, b[2])]);
  const len2 = vh[0] * vh[0] + vh[1] * vh[1];
  const s1 = 1 / Math.sqrt(Math.max(len2, 1e-12));
  const t1: Vec3 = len2 > 1e-10 ? [-vh[1] * s1, vh[0] * s1, 0] : [1, 0, 0];
  const t2: Vec3 = [
    vh[1] * t1[2] - vh[2] * t1[1],
    vh[2] * t1[0] - vh[0] * t1[2],
    vh[0] * t1[1] - vh[1] * t1[0],
  ];
  const r = Math.sqrt(choices.next());
  const phi = 2 * Math.PI * choices.next();
  const p1 = r * Math.cos(phi);
  const s = 0.5 * (1 + vh[2]);
  const p2 =
    (1 - s) * Math.sqrt(Math.max(0, 1 - p1 * p1)) + s * r * Math.sin(phi);
  const up = Math.sqrt(Math.max(0, 1 - p1 * p1 - p2 * p2));
  const nh = map3((i) => p1 * t1[i] + p2 * t2[i] + up * vh[i]);
  return unit(inBasis(b, [a * nh[0], a * nh[1], Math.max(1e-6, nh[2])]));
}

function chance(
  m: RealLightMaterial,
  n: Vec3,
  v: Vec3,
  l: Vec3,
  coat: number,
): number {
  const nl = Math.max(dot(n, l), 0);
  const nv = Math.max(dot(n, v), 1e-4);
  const nh = Math.max(dot(n, unit(along(v, l, 1))), 0);
  const a2 = m.a * m.a;
  const seen = (2 * nv) / (nv + Math.sqrt(a2 + (1 - a2) * nv * nv));
  return (coat * seen * ggx(nh, m.a)) / (4 * nv) + ((1 - coat) * nl) / Math.PI;
}

export function realLightSky(rig: RealLightRig, rd: Vec3): Mutable3 {
  return rd[1] >= 0
    ? mix(rig.horizon, rig.zenith, clamp(rd[1], 0, 1) ** 0.55)
    : mix(rig.horizon, rig.nadir, smoothstep(0, 0.25, -rd[1]));
}

/** How far along a ray the floor is, or -1. */
export function realLightFloorT(
  scene: Pick<RealLightScene, "floor">,
  ro: Vec3,
  rd: Vec3,
): number {
  const { floor } = scene;
  if (!floor || rd[1] > -1e-5 || ro[1] <= floor.y) return -1;
  return (floor.y - ro[1]) / rd[1];
}

/** How much of the floor is there: it fades out far away. */
export function realLightFloorCoverage(
  floor: NonNullable<RealLightScene["floor"]>,
  p: Vec3,
): number {
  return (
    1 -
    smoothstep(
      floor.fadeStart,
      floor.fadeEnd,
      Math.hypot(p[0] - floor.center[0], p[2] - floor.center[1]),
    )
  );
}

/** Light straight from the sun and from each lamp. */
function direct(
  scene: RealLightScene,
  m: RealLightMaterial,
  p: Vec3,
  n: Vec3,
  v: Vec3,
  choices: Choices,
  trace: typeof traceClose,
): Mutable3 {
  const { rig } = scene;
  let sum: Mutable3 = [0, 0, 0];
  if (largest(rig.sun) > 0) {
    const c = rig.sunCos + (1 - rig.sunCos) * choices.next();
    const s = Math.sqrt(Math.max(0, 1 - c * c));
    const a = 2 * Math.PI * choices.next();
    const l = unit(
      inBasis(basis(rig.sunDir), [s * Math.cos(a), s * Math.sin(a), c]),
    );
    if (dot(n, l) > 0 && trace(scene, p, l, 1e9).t < 0)
      sum = along(sum, times(reflected(m, n, v, l), rig.sun), 1);
  }
  for (const lamp of rig.lamps.slice(0, 2)) {
    const facing = unit(lamp.normal);
    const b = basis(facing);
    const r = Math.sqrt(choices.next()) * lamp.radius;
    const a = 2 * Math.PI * choices.next();
    const to = map3(
      (i) =>
        lamp.position[i] +
        b[0][i] * r * Math.cos(a) +
        b[1][i] * r * Math.sin(a) -
        p[i],
    );
    const d2 = Math.max(dot(to, to), 1e-9);
    const far = Math.sqrt(d2);
    const l = scaled(to, 1 / far);
    const shed = -dot(l, facing);
    if (shed > 0 && dot(n, l) > 0 && trace(scene, p, l, far * 0.985).t < 0)
      sum = along(
        sum,
        times(reflected(m, n, v, l), scaled(lamp.color, lamp.intensity)),
        shed / (Math.PI * d2),
      );
  }
  return sum;
}

export const matte = (color: Vec3): RealLightMaterial => ({
  color,
  f0: [0, 0, 0],
  a: 1,
  metal: 0,
});

/** The floor where a path lands. */
export const realLightFloorPoint = (
  { floor, radius }: Pick<RealLightScene, "floor" | "radius">,
  p: Vec3,
  v: Vec3,
): RealLightPoint => ({
  p,
  n: [0, 1, 0],
  v,
  material: matte(floor!.color),
  lift: 1e-3 * radius,
});

/** Which way the copy's surface faces near p, where it has a slope there. */
export function copyNormal(
  copy: RealLightCopy,
  p: Vec3,
  otherwise: Vec3,
): Vec3 {
  let g: Mutable3 = [0, 0, 0];
  for (const k of [
    [1, -1, -1],
    [-1, -1, 1],
    [-1, 1, -1],
    [1, 1, 1],
  ] as Vec3[])
    g = along(g, k, realLightDistanceAt(copy, along(p, k, copy.h)));
  return dot(g, g) > 1e-12 ? unit(g) : otherwise;
}

/** The surface of the copy where a path lands. */
export function realLightLanding(
  copy: RealLightCopy,
  p: Vec3,
  v: Vec3,
): RealLightPoint {
  const n = copyNormal(copy, p, v);
  const texel = [0, 1, 2, 3].map((c) => sampled(copy, copy.look, 4, c, p));
  const color = map3((c) => Math.min(texel[c] ** 2.2, 0.9));
  return {
    p,
    n: dot(n, v) < 0 ? v : n,
    v,
    material:
      texel[3] > 0.5
        ? { color, f0: color, a: REAL_LIGHT_FAR_METAL, metal: 1 }
        : matte(color),
    lift: REAL_LIGHT_RELIFT_CELLS * copy.h,
  };
}

/** Where a path goes on to from its point b, and what is left of it there, or
 * null where it ends. */
function onward(
  m: RealLightMaterial,
  n: Vec3,
  v: Vec3,
  before: Vec3,
  b: number,
  choices: Choices,
): { l: Mutable3; carry: Mutable3 } | null {
  const coat = coatChance(m, Math.max(dot(n, v), 0));
  let l: Mutable3;
  if (choices.next() < coat) {
    const h = facet(v, n, m.a, choices);
    l = along(scaled(v, -1), h, 2 * dot(v, h));
  } else {
    l = cosineRay(n, choices);
  }
  choices.plain();
  if (dot(n, l) <= 1e-4) return null;
  const carry = scaled(
    times(before, reflected(m, n, v, l)),
    1 / Math.max(chance(m, n, v, l, coat), 1e-6),
  );
  const brightest = largest(carry);
  if (brightest <= 1e-3) return null;
  if (b <= 1) return { l, carry };
  const keep = Math.min(brightest, 0.95);
  if (choices.next() > keep) return null;
  return { l, carry: scaled(carry, 1 / keep) };
}

/** What light arrives at q along l, times `carry`, when q is a path's first
 * point. The rays of its first points look closely, or none do. */
export function realLightArriving(
  scene: RealLightScene,
  first: { q: Vec3; l: Vec3; carry: Vec3 },
  choices: Choices,
  close: boolean,
): Mutable3 {
  const { rig, floor } = scene;
  let { q, l, carry } = first;
  const traceAt = (b: number): typeof traceClose =>
    close && b < REAL_LIGHT_CLOSE_POINTS ? traceClose : traceRealLight;
  let sum: Mutable3 = [0, 0, 0];
  for (let b = 0; b < rig.bounces * REAL_LIGHT_METAL_BOUNCES; b++) {
    const hit = traceAt(b)(scene, q, l, 1e9);
    const ft = realLightFloorT(scene, q, l);
    const v = scaled(l, -1);
    let at: RealLightPoint;
    if (floor && ft > 0 && (hit.t < 0 || ft < hit.t)) {
      const p = along(q, l, ft);
      const there = realLightFloorCoverage(floor, p);
      sum = along(sum, times(carry, rig.horizon), 1 - there);
      sum = along(sum, times(carry, floor.color), there * floor.glow);
      carry = scaled(carry, there);
      if (there <= 0) break;
      at = realLightFloorPoint(scene, p, v);
    } else if (hit.t < 0) {
      return along(sum, times(carry, realLightSky(rig, l)), 1);
    } else {
      at = realLightLanding(scene.levels[hit.level], along(q, l, hit.t), v);
    }
    const { n, material: m } = at;
    q = along(at.p, n, at.lift);
    const straight = times(
      carry,
      direct(scene, m, q, n, v, choices, traceAt(b + 1)),
    );
    // A bounce that happens to land beside a lamp would leave a bright dot.
    sum = along(
      sum,
      straight,
      Math.min(1, 12 / Math.max(largest(straight), 1e-6)),
    );
    const often = m.metal > 0.5 ? REAL_LIGHT_METAL_BOUNCES : 1;
    if (b + 1 >= rig.bounces * often) break;
    const next = onward(m, n, v, carry, b + 1, choices);
    if (!next) break;
    ({ l, carry } = next);
  }
  return sum;
}

/** A point the camera sees. Its lift is the shape's own if it has none. */
type RealLightSeen = Omit<RealLightPoint, "lift"> & { lift?: number };

/** One pass's light on a point the camera sees, from path number `had` on.
 * `pixel` is the pixel's index in the whole picture. Light straight from the
 * sun and the lamps takes `straight` paths, all other light `paths`. Also how
 * much one of these differs from the next as seen on the screen, squared. */
export function realLightPass(
  scene: RealLightScene,
  point: RealLightSeen,
  pixel: number,
  { had, straight, paths }: { had: number; straight: number; paths: number },
): { light: Vec3; grain: number } {
  const { rig } = scene;
  const { p, n, v, material: m } = point;
  const q = along(p, n, point.lift ?? liftOff(scene, p, n));
  let light: Mutable3 = [0, 0, 0];
  let bounced: Mutable3 = [0, 0, 0];
  let square = 0;
  for (let s = 0; s < paths; s++) {
    const { lights, onward: way } = choicesOf(pixel, had + s, rig);
    if (s < straight)
      light = along(
        light,
        direct(scene, m, q, n, v, lights, traceClose),
        1 / straight,
      );
    const next = rig.bounces > 0 && onward(m, n, v, [1, 1, 1], 0, way);
    if (!next) continue;
    const one = realLightArriving(scene, { q, ...next }, way, true);
    bounced = along(bounced, one, 1 / paths);
    square += largest(one) ** 2 / paths;
  }
  light = along(light, bounced, 1);
  const bright = Math.max(largest(light), 1e-6);
  const shown = Math.min(bright, 1) ** 0.909 / bright ** 2;
  return {
    light,
    grain: Math.max(square - largest(bounced) ** 2, 0) * shown,
  };
}

/** The mean of `paths` light paths from a point the camera sees, from path
 * `first` on. */
export const realLightAt = (
  scene: RealLightScene,
  point: RealLightSeen,
  pixel: number,
  first: number,
  paths: number,
): Vec3 =>
  realLightPass(scene, point, pixel, { had: first, straight: paths, paths })
    .light;

/** How many paths each pixel of a tile gets in its pass number `pass` of
 * `passes`: at least `least`, more where its light was grainy so far. `grain`
 * is that of its pixels, added up over the passes before. */
export function realLightPathsOf(
  grain: number,
  { pass, passes, least }: { pass: number; passes: number; least: number },
): number {
  const wanted = grain / Math.max(pass, 1) / (2.2 * REAL_LIGHT_GRAIN) ** 2;
  return clamp(
    Math.floor(wanted / passes),
    least,
    least * REAL_LIGHT_MORE_PATHS,
  );
}
