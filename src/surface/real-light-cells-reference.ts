/**
 * Lit cells on the CPU: the plain version of `real-light-cells.ts`, step for
 * step and with the same numbers.
 *
 * NOTHING IN THE APP CALLS IT. The unit tests hold it to the light of
 * `real-light-reference.ts`, and the GPU bench
 * (`src/app/gpu-bench/real-light-cells.ts`) holds the GPU to it. So a change
 * to either side has to be made on both.
 */
import {
  REAL_LIGHT_LIFT_CELLS,
  REAL_LIGHT_SOLID_CELLS,
  REAL_LIGHT_SOLID_CELLS_LEAPING,
} from "./real-light";
import {
  REAL_LIGHT_LIT_ALONE,
  REAL_LIGHT_LIT_CHANGE,
  REAL_LIGHT_LIT_CLEAR,
  REAL_LIGHT_LIT_FADE,
  REAL_LIGHT_LIT_FLOOR,
  REAL_LIGHT_LIT_LADDER,
  REAL_LIGHT_LIT_LARGEST,
  REAL_LIGHT_LIT_LIKE,
  REAL_LIGHT_LIT_PATHS_STEP,
  REAL_LIGHT_LIT_SOFT,
  REAL_LIGHT_LIT_ROOM,
  REAL_LIGHT_LIT_SURE,
} from "./real-light-cells";
import {
  along,
  basis,
  Choices,
  clamp,
  copyNormal,
  dot,
  facet,
  hash,
  inBasis,
  inverse,
  largest,
  levelAt,
  map3,
  mix,
  realLightArriving,
  realLightDistanceAt,
  realLightFloorCoverage,
  realLightFloorPoint,
  realLightFloorT,
  realLightLanding,
  realLightSky,
  rebound,
  reflected,
  scaled,
  sequence,
  smoothstep,
  span,
  times,
  traceRealLight,
  unit,
  type Mutable3,
  type RealLightMaterial,
  type RealLightPoint,
  type RealLightScene,
} from "./real-light-reference";
import type { Vec3 } from "../shape/vec";

/** What one cell keeps. */
export interface LitCell {
  /** Nine harmonics of the light a surface there collects, three colors each,
   * then how much it sees of the sun and of each lamp. */
  kept: ArrayLike<number>;
  /** Light paths in it. */
  paths: number;
  /** From the cell's middle to where its light was gathered, in its sides. */
  moved: Vec3;
}

/** Lit cells by their keys: null for one that the shape fills. */
export interface LitCells {
  get(key: number): LitCell | null | undefined;
}

/** How a picture reads its cells. */
export interface LitReading {
  /** How wide a cell looks from a distance of 1. */
  wide: number;
  /** Rays a point in half shadow sends to a light itself, */
  shadows: number;
  /** which camera position this is, and its share of the picture. */
  index: number;
  weight: number;
}

const HARMONICS = 9;
/** Light arriving from all around, as what a surface collects of it. */
export const COLLECT = [
  Math.PI,
  ...Array<number>(3).fill((2 * Math.PI) / 3),
  ...Array<number>(5).fill(Math.PI / 4),
];
/** Where the sequences start that every cell and every pixel uses. */
const ACROSS = { path: 0x51ed270b, light: 0x3c6ef372 } as const;
const AROUND = { path: 0xb5297a4d, light: 0x9e3779b9 } as const;
const STEPS = [3242174889, 2447445414] as const;

const pair = (use: keyof typeof ACROSS, i: number): [number, number] => [
  sequence(ACROSS[use], i, STEPS[0]),
  2 * Math.PI * sequence(AROUND[use], i, STEPS[1]),
];
const plainChoices = (i: number): Choices =>
  new Choices([], hash((Math.imul(i, 2654435761) + 77) >>> 0));
/** What light arrives at q along l, by path i. */
const arriving = (
  scene: RealLightScene,
  q: Vec3,
  l: Vec3,
  i: number,
): Mutable3 =>
  realLightArriving(scene, { q, l, carry: [1, 1, 1] }, plainChoices(i), false);
const solidCells = ({ solid }: RealLightScene): number =>
  solid.leaps ? REAL_LIGHT_SOLID_CELLS_LEAPING : REAL_LIGHT_SOLID_CELLS;

// --- which cells -----------------------------------------------------------

export const sideOf = ({ radius }: RealLightScene, k: number): number =>
  radius * 2 ** (k - REAL_LIGHT_LIT_LADDER);
export const copyAt = (
  { levels }: RealLightScene,
  q: Vec3,
): RealLightScene["levels"][number] => levels[Math.max(levelAt(levels, q), 0)];

/** The size of the cells for something `far` away at q, as a step of the
 * ladder, and how much of the next larger ones' light goes with theirs. */
function stepAt(
  scene: RealLightScene,
  wide: number,
  q: Vec3,
  far: number,
): [number, number] {
  const { radius } = scene;
  const ladder = (size: number): number =>
    Math.log2(size / radius) + REAL_LIGHT_LIT_LADDER;
  const least = Math.ceil(ladder(copyAt(scene, q).h) - 0.01);
  const x = clamp(ladder(wide * far), least, REAL_LIGHT_LIT_LARGEST);
  const k = Math.floor(x);
  return [k, smoothstep(REAL_LIGHT_LIT_FADE, 1, x - k)];
}

/** The key of a cell of the ladder's step k. One of the floor has two
 * coordinates. */
export function litKey(k: number, c: readonly number[]): number {
  const bits =
    c.length === 2
      ? (REAL_LIGHT_LIT_FLOOR << 27) |
        (k << 22) |
        ((c[1] & 2047) << 11) |
        (c[0] & 2047)
      : (k << 27) | ((c[2] & 511) << 18) | ((c[1] & 511) << 9) | (c[0] & 511);
  return (1 + (bits >>> 0)) >>> 0;
}

/** The cell a key stands for: it counts places only up to whole turns, and
 * means the turn nearest the middle of the level such cells lie in. */
export function litPlace(
  scene: RealLightScene,
  key: number,
): { size: number; middle: Mutable3; onFloor: boolean } {
  const { levels, floor, radius } = scene;
  const bits = (key - 1) >>> 0;
  const step = bits >>> 27;
  const onFloor = step === REAL_LIGHT_LIT_FLOOR;
  const size = sideOf(scene, onFloor ? (bits >>> 22) & 31 : step);
  let l = 0;
  while (l + 1 < levels.length && levels[l].h > size * 1.01) l++;
  const { lo, h, dim } = levels[l];
  const [bitsEach, axes] = onFloor ? [11, [0, 2]] : [9, [0, 1, 2]];
  const turn = 2 ** bitsEach;
  const middle: Mutable3 = [
    0,
    (floor?.y ?? 0) + (onFloor ? 1e-3 * radius : 0),
    0,
  ];
  axes.forEach((axis, i) => {
    const c = (bits >>> (i * bitsEach)) & (turn - 1);
    const around = (lo[axis] + 0.5 * dim[axis] * h) / size;
    middle[axis] = (c + turn * Math.round((around - c) / turn) + 0.5) * size;
  });
  return { size, middle, onFloor };
}

// --- lighting a cell -------------------------------------------------------

export function harmonics([x, y, z]: Vec3): number[] {
  return [
    0.282095,
    0.488603 * y,
    0.488603 * z,
    0.488603 * x,
    1.092548 * x * y,
    1.092548 * y * z,
    0.315392 * (3 * z * z - 1),
    1.092548 * x * z,
    0.546274 * (x * x - y * y),
  ];
}

/** Where a cell's light is gathered: its middle, or the nearest place just
 * outside the shape. Null where there is none. */
function spotOf(scene: RealLightScene, middle: Vec3): Vec3 | null {
  let p = middle;
  for (let i = 0; i < 4; i++) {
    const copy = copyAt(scene, p);
    const d = realLightDistanceAt(copy, p);
    if (d >= REAL_LIGHT_LIT_CLEAR) return p;
    const n = copyNormal(copy, p, [0, 0, 0]);
    if (dot(n, n) < 0.5) return null;
    p = along(p, n, (REAL_LIGHT_LIT_CLEAR + 0.05 - d) * copy.h);
  }
  const d = realLightDistanceAt(copyAt(scene, p), p);
  return d > solidCells(scene) + 0.05 ? p : null;
}

/** How much of the sun and of each lamp one ray to each finds uncovered. */
function shownBy(scene: RealLightScene, q: Vec3, i: number): Mutable3 {
  const { rig } = scene;
  const [across, around] = pair("light", i);
  const open = (l: Vec3, far: number): number =>
    traceRealLight(scene, q, l, far).t < 0 ? 1 : 0;
  const shown: Mutable3 = [0, 0, 0];
  if (largest(rig.sun) > 0) {
    const c = rig.sunCos + (1 - rig.sunCos) * across;
    const r = Math.sqrt(Math.max(0, 1 - c * c));
    const l: Vec3 = [r * Math.cos(around), r * Math.sin(around), c];
    shown[0] = open(unit(inBasis(basis(rig.sunDir), l)), 1e9);
  }
  rig.lamps.slice(0, 2).forEach((lamp, j) => {
    const r = Math.sqrt(across) * lamp.radius;
    const on: Vec3 = [r * Math.cos(around), r * Math.sin(around), 0];
    const to = along(
      along(lamp.position, inBasis(basis(unit(lamp.normal)), on), 1),
      q,
      -1,
    );
    const far = Math.max(Math.hypot(...to), 1e-6);
    shown[j + 1] = open(scaled(to, 1 / far), far * 0.985);
  });
  return shown;
}

/** The light of a cell from `paths` light paths, from path `first` on, or null
 * where the shape fills it. */
export function lightCell(
  scene: RealLightScene,
  key: number,
  first: number,
  paths: number,
): LitCell | null {
  const { size, middle, onFloor } = litPlace(scene, key);
  const q = onFloor ? middle : spotOf(scene, middle);
  if (!q) return null;
  const kept = new Array<number>(HARMONICS * 3 + 3).fill(0);
  for (let i = first; i < first + paths; i++) {
    shownBy(scene, q, i).forEach((share, light) => {
      kept[HARMONICS * 3 + light] += share / paths;
    });
    const [u, phi] = pair("path", i);
    const z = onFloor ? 0 : 1 - 2 * u;
    const r = Math.sqrt(onFloor ? u : Math.max(0, 1 - z * z));
    const [a, b] = [r * Math.cos(phi), r * Math.sin(phi)];
    const l: Vec3 = onFloor ? [a, Math.sqrt(Math.max(0, 1 - u)), b] : [a, b, z];
    const one = arriving(scene, q, l, i);
    const parts = onFloor
      ? [Math.PI]
      : harmonics(l).map((y, h) => 4 * Math.PI * COLLECT[h] * y);
    parts.forEach((part, h) => {
      for (let c = 0; c < 3; c++) kept[h * 3 + c] += (part * one[c]) / paths;
    });
  }
  return { kept, paths, moved: map3((a) => (q[a] - middle[a]) / size) };
}

/** A cell's first light, when it held some before the shape or the light
 * changed: at most `memory` paths of that, and less where it is another now. */
export function rememberLight(
  now: LitCell,
  before: LitCell | null | undefined,
  memory: number,
): LitCell {
  if (!before) return now;
  const [is, was] = [now, before].map(
    ({ kept }) => kept[0] + kept[1] + kept[2],
  );
  const change = Math.abs(is - was) / Math.max(is, was, 1e-6);
  const [small, large] = REAL_LIGHT_LIT_CHANGE;
  const had =
    Math.min(before.paths, memory) * (1 - smoothstep(small, large, change));
  const paths = had + now.paths;
  return {
    kept: Array.from(
      now.kept,
      (x, i) => x + ((before.kept[i] - x) * had) / paths,
    ),
    // They are counted in whole steps.
    paths: paths - (paths % REAL_LIGHT_LIT_PATHS_STEP),
    moved: now.moved,
  };
}

/** Whether a cell's light holds in other levels of the same copy: where they
 * are about as fine as those it was lit in. */
export function lightHolds(
  scene: RealLightScene,
  before: RealLightScene["levels"],
  key: number,
): boolean {
  const { middle } = litPlace(scene, key);
  const [a, b] = [scene.levels, before].map(
    (levels) => levels[Math.max(levelAt(levels, middle), 0)].h,
  );
  return Math.max(a, b) < REAL_LIGHT_LIT_LIKE * Math.min(a, b);
}

// --- reading the cells -----------------------------------------------------

/** Where a surface gets its light from. */
interface Above {
  /** Just above it, where its shadow rays start. */
  near: Vec3;
  /** The nearest place in the open, where its cells are, */
  q: Vec3;
  /** and how much of their light gets in when that is out in front of a hole
   * too narrow for the copy. */
  share: number;
}
function above(
  scene: RealLightScene,
  { p, n, v, lift }: RealLightPoint,
): Above {
  const near = along(p, n, lift);
  let q: Vec3 = near;
  for (let i = 0; i < 6; i++) {
    const copy = copyAt(scene, q);
    const d = realLightDistanceAt(copy, q);
    if (d > 0.35) return { near, q, share: 1 };
    q = along(q, n, (0.7 - d) * copy.h);
  }
  let deep = -1.5;
  q = near;
  for (let i = 0; i < 12; i++) {
    const copy = copyAt(scene, q);
    const d = realLightDistanceAt(copy, q);
    if (d > 0.35) break;
    q = along(q, v, (0.7 - d) * copy.h);
    deep += 0.7 - d;
  }
  return { near, q, share: 1 / (1 + Math.max(deep, 0) ** 2) };
}

/** What a surface gets. */
interface Arrived {
  /** What a matte surface collects from all around, */
  even: Vec3;
  /** how much it sees of the sun and of each lamp, */
  shown: Mutable3;
  /** and what a rough coat mirrors. */
  soft: Vec3;
  weight: number;
}

class Gathering {
  even: Mutable3 = [0, 0, 0];
  shown: Mutable3 = [0, 0, 0];
  soft: Mutable3 = [0, 0, 0];
  weight = 0;

  add({ kept }: LitCell, w: number, even: Vec3, soft: Vec3): void {
    const up = (v: Vec3): Vec3 => map3((c) => Math.max(v[c], 0));
    const shown = map3((c) => kept[HARMONICS * 3 + c]);
    this.even = along(this.even, up(even), w);
    this.shown = along(this.shown, shown, w);
    this.soft = along(this.soft, up(soft), w);
    this.weight += w;
  }

  mean(): Arrived {
    const s = 1 / Math.max(this.weight, 1e-6);
    return {
      even: scaled(this.even, s),
      shown: scaled(this.shown, s),
      soft: scaled(this.soft, s),
      weight: this.weight,
    };
  }
}

/** Which of the harmonics turn how fast: 0 for the first, then 1 and 2. */
export const orderOf = (harmonic: number): number =>
  Math.ceil(Math.sqrt(harmonic + 1)) - 1;

/** What the harmonics count for in the image of a coat of roughness a,
 * mirrored from around r. */
function softMirror(n: Vec3, r: Vec3, a: number): number[] {
  const lean = (1 - a) * (Math.sqrt(1 - a) + a);
  const y = harmonics(unit(mix(n, r, lean)));
  return y.map((x, h) => {
    const order = orderOf(h);
    return (x * Math.exp(-order * order * a * a)) / COLLECT[h];
  });
}

/** The cells around a place, each with its share of the light there: on a
 * grid of as many axes as `at` has. */
function* around(
  scene: RealLightScene,
  [first, larger]: readonly [number, number],
  at: readonly number[],
): Generator<{
  key: number;
  corner: number[];
  size: number;
  share: number;
  part: number;
}> {
  for (const k of larger > 0 ? [first, first + 1] : [first]) {
    const size = sideOf(scene, k);
    const share = k === first ? 1 - larger : larger;
    const g = at.map((x) => x / size - 0.5);
    for (let i = 0; i < 2 ** at.length; i++) {
      const ups = g.map((_, a) => (i >> a) & 1);
      const corner = g.map((x, a) => Math.floor(x) + ups[a]);
      const part = g.reduce((product, x, a) => {
        const f = x - Math.floor(x);
        return product * (ups[a] ? f : 1 - f);
      }, 1);
      yield { key: litKey(k, corner), corner, size, share, part };
    }
  }
}

/** The light on a surface at p facing n, from the cells around q above it, and
 * what its coat of roughness a, or none if that is 0, mirrors from around r. */
function arrived(
  scene: RealLightScene,
  cells: LitCells,
  step: readonly [number, number],
  q: Vec3,
  p: Vec3,
  n: Vec3,
  r: Vec3,
  a: number,
): Arrived {
  const out = new Gathering();
  const { h } = copyAt(scene, q);
  const y = harmonics(n);
  const coat = a > 0 ? softMirror(n, r, a) : y.map(() => 0);
  for (const { key, corner, size, share, part } of around(scene, step, q)) {
    const cell = cells.get(key);
    if (!cell || cell.paths === 0) continue;
    // Light gathered behind the surface's own plane is another side's.
    const x = map3((c) => (corner[c] + 0.5 + cell.moved[c]) * size - p[c]);
    const ahead = smoothstep(-0.3, 0.3, dot(x, n) / h);
    const of = (weights: readonly number[]): Vec3 =>
      map3((c) =>
        weights.reduce((sum, w, i) => sum + w * cell.kept[i * 3 + c], 0),
      );
    out.add(cell, share * part * Math.max(ahead, 1e-3), of(y), of(coat));
  }
  return out.mean();
}

function arrivedFloor(
  scene: RealLightScene,
  cells: LitCells,
  step: readonly [number, number],
  p: Vec3,
): Arrived {
  const out = new Gathering();
  for (const { key, share, part } of around(scene, step, [p[0], p[2]])) {
    const cell = cells.get(key);
    if (!cell || cell.paths === 0) continue;
    const even = map3((c) => cell.kept[c]);
    out.add(cell, share * (part + 1e-5), even, [0, 0, 0]);
  }
  return out.mean();
}

/** How much of the way to the edge of a round light, seen from q along l and
 * tan(half angle) wide, the shape leaves free around one ray: 0 where it just
 * touches the ray, below that where it is in the way. */
export function roomAlong(
  scene: RealLightScene,
  q: Vec3,
  l: Vec3,
  tMax: number,
  wide: number,
): number {
  const { levels } = scene;
  const limit = solidCells(scene);
  const inv = inverse(l);
  let level = levelAt(levels, q);
  const climbing = level >= 0;
  let t = 0;
  if (level < 0) {
    const whole = span(levels[0], q, inv);
    t = Math.max(whole[0], 0);
    if (Math.min(whole[1], tMax) <= t) return 1;
    level = 0;
  }
  let clear = 1;
  let left = 160;
  for (; level >= 0; level--) {
    const { h } = levels[level];
    const end = Math.min(span(levels[level], q, inv)[1], tMax);
    while (t < end && left > 0) {
      left--;
      const d = realLightDistanceAt(levels[level], along(q, l, t));
      const solid = climbing ? clamp(0.05 + (0.2 * t) / h, 0.05, limit) : limit;
      if (d < solid) return -1;
      if (t > 2 * h)
        clear = Math.min(clear, ((d - solid) * h) / Math.max(wide * t, 1e-6));
      t += Math.max(0.95 * d, 0.35) * h;
    }
    if (end >= tMax || left === 0) break;
    t = Math.min(t, end);
  }
  return clear;
}

/** How much of the light that ray finds uncovered: about half where the shape
 * just touches it. */
function clearAlong(...ray: Parameters<typeof roomAlong>): number {
  const near = 1 - roomAlong(...ray);
  return near > 1 ? 0 : 1 + near * near * (1.5 - 2 * near);
}

/** How much a point sees of a light, 0 being the sun, by rays of its own. */
export function ownShown(
  scene: RealLightScene,
  light: number,
  q: Vec3,
  n: Vec3,
  { shadows, index, weight }: Omit<LitReading, "wide">,
): number {
  const { rig } = scene;
  if (light === 0 && dot(n, rig.sunDir) <= -0.05) return 0;
  const lamp = light === 0 ? null : rig.lamps[light - 1];
  const middle = lamp ? along(lamp.position, q, -1) : rig.sunDir;
  const wide = lamp
    ? lamp.radius
    : Math.sqrt(Math.max(0, 1 - rig.sunCos ** 2)) / rig.sunCos;
  const b = basis(lamp ? unit(lamp.normal) : rig.sunDir);
  const face = wide * Math.sqrt(weight / shadows);
  let sum = 0;
  for (let i = 0; i < shadows; i++) {
    const [u, a] = pair("light", index * shadows + i);
    const r = Math.sqrt(u) * wide;
    const on = inBasis(b, [r * Math.cos(a), r * Math.sin(a), 0]);
    const to = along(middle, on, 1);
    const far = Math.max(Math.hypot(...to), 1e-6);
    const reach = lamp ? far * 0.985 : 1e9;
    sum += clearAlong(scene, q, scaled(to, 1 / far), reach, face / far);
  }
  return sum / shadows;
}

/** Whether one ray to the middle of a light finds what the cells around say of
 * it. A shadow, or a spot of sun, can be smaller than they are. */
function bearsOut(
  scene: RealLightScene,
  light: number,
  q: Vec3,
  n: Vec3,
  shown: number,
): boolean {
  const { rig } = scene;
  const lamp = light === 0 ? null : rig.lamps[light - 1];
  if (!lamp && dot(n, rig.sunDir) <= 0) return true;
  const to = lamp ? along(lamp.position, q, -1) : rig.sunDir;
  const far = Math.max(Math.hypot(...to), 1e-6);
  const wide = lamp
    ? lamp.radius / far
    : Math.sqrt(Math.max(0, 1 - rig.sunCos ** 2)) / rig.sunCos;
  const reach = lamp ? far * 0.985 : 1e9;
  const room = roomAlong(scene, q, scaled(to, 1 / far), reach, wide);
  return shown > 0.5 ? room > REAL_LIGHT_LIT_ROOM : room < 0;
}

/** What a point collects that no lit cell is near. */
function alone(scene: RealLightScene, q: Vec3, n: Vec3): Vec3 {
  const b = basis(n);
  let even: Mutable3 = [0, 0, 0];
  for (let i = 0; i < REAL_LIGHT_LIT_ALONE; i++) {
    const [u, phi] = pair("path", i);
    const r = Math.sqrt(u);
    const l = inBasis(b, [
      r * Math.cos(phi),
      r * Math.sin(phi),
      Math.sqrt(Math.max(0, 1 - u)),
    ]);
    const one = arriving(scene, q, l, i);
    even = along(even, one, Math.PI / REAL_LIGHT_LIT_ALONE);
  }
  return even;
}

/** With rays of its own a point's shadows are as sharp as the copy. */
function sharpened(
  scene: RealLightScene,
  found: Arrived,
  { q, near }: Omit<Above, "share">,
  n: Vec3,
  how: LitReading,
): Arrived {
  const { rig } = scene;
  const lost = found.weight <= 1e-6;
  const even = lost ? alone(scene, q, n) : found.even;
  const soft = lost ? scaled(even, 1 / Math.PI) : found.soft;
  const shown = map3((light) => {
    const there =
      light === 0 ? largest(rig.sun) > 0 : light <= rig.lamps.length;
    const sure =
      Math.abs(found.shown[light] - 0.5) >= 0.5 - REAL_LIGHT_LIT_SURE;
    const claim = found.shown[light];
    if (!there) return claim;
    if (!lost && sure && bearsOut(scene, light, near, n, claim)) return claim;
    return ownShown(scene, light, near, n, how);
  });
  return { ...found, even, soft, shown };
}

/** Straight from the sun and the lamps, as far as they show. */
function straightFrom(
  { rig }: RealLightScene,
  shown: Vec3,
  { p, n, v, material: m }: RealLightPoint,
): Mutable3 {
  let sum: Mutable3 = [0, 0, 0];
  if (shown[0] > 0)
    sum = along(sum, times(reflected(m, n, v, rig.sunDir), rig.sun), shown[0]);
  rig.lamps.slice(0, 2).forEach((lamp, i) => {
    const facing = unit(lamp.normal);
    const b = basis(facing);
    for (let k = 0; k < 4; k++) {
      const side: Vec3 = [
        ((k & 1) * 2 - 1) * 0.5 * lamp.radius,
        ((k & 2) - 1) * 0.5 * lamp.radius,
        0,
      ];
      const to = along(along(lamp.position, inBasis(b, side), 1), p, -1);
      const d2 = Math.max(dot(to, to), 1e-9);
      const l = scaled(to, 1 / Math.sqrt(d2));
      const shed = -dot(l, facing);
      if (shed <= 0 || dot(n, l) <= 0) continue;
      sum = along(
        sum,
        times(reflected(m, n, v, l), scaled(lamp.color, lamp.intensity)),
        (0.25 * shown[i + 1] * shed) / (Math.PI * d2),
      );
    }
  });
  return sum;
}

/** How much of an even surrounding a coat mirrors, `nv` being the cosine it is
 * seen at. */
export function coatShare({ f0, a }: RealLightMaterial, nv: number): Vec3 {
  const y = Math.min(nv, 1);
  const again = rebound(a, y);
  const gain =
    (0.876 * (1 - y) ** 4) / (1 + a * (9.31 + 17.85 * a - 16.44 * y));
  return map3(
    (c) => (f0[c] * (1 / (1 + again) - gain) + gain) * (1 + f0[c] * again),
  );
}

/** The way a coat sends light on toward the camera: a sharp mirror from one
 * camera position alone, else another facet of a rough one from each. */
function mirroredWay(
  { n, v, material }: RealLightPoint,
  { index, weight }: LitReading,
): Vec3 {
  const over = (facing: Vec3): Mutable3 =>
    along(scaled(v, -1), facing, 2 * dot(v, facing));
  const sharp = over(n);
  if (weight > 0.75) return sharp;
  const choices = new Choices(
    [
      sequence(ACROSS.path, index, STEPS[0]),
      sequence(AROUND.path, index, STEPS[1]),
    ],
    0,
  );
  const l = over(facet(v, n, material.a, choices));
  return dot(l, n) > 1e-3 ? l : sharp;
}

/** What a mirror of roughness a at q, itself t away, shows along l. */
function mirrorLight(
  scene: RealLightScene,
  cells: LitCells,
  q: Vec3,
  l: Vec3,
  { t, a }: { t: number; a: number },
  how: LitReading,
): Vec3 {
  // It blurs what it shows over about a times the way to it, and cells half as
  // fine as elsewhere do for all of it.
  const farOff = (way: number): number =>
    Math.max(2 * (t + way), (a * way) / how.wide);
  const { rig, floor } = scene;
  const hit = traceRealLight(scene, q, l, 1e9);
  const ft = realLightFloorT(scene, q, l);
  const v = scaled(l, -1);
  if (floor && ft > 0 && (hit.t < 0 || ft < hit.t)) {
    const p = along(q, l, ft);
    const there = realLightFloorCoverage(floor, p);
    if (there <= 0) return realLightSky(rig, l);
    const at = realLightFloorPoint(scene, p, v);
    return mix(
      rig.horizon,
      floorLight(scene, cells, at, farOff(ft), how),
      there,
    );
  }
  if (hit.t < 0) return realLightSky(rig, l);
  const at = realLightLanding(scene.levels[hit.level], along(q, l, hit.t), v);
  const { p, n, material: m } = at;
  const from = above(scene, at);
  const step = stepAt(scene, how.wide, from.q, farOff(hit.t));
  const found = arrived(scene, cells, step, from.q, p, n, n, 0);
  const light = sharpened(scene, found, from, n, how);
  const body = times(m.color, light.even);
  const straight = straightFrom(scene, light.shown, at);
  return along(straight, body, from.share / Math.PI);
}

function floorLight(
  scene: RealLightScene,
  cells: LitCells,
  at: RealLightPoint,
  t: number,
  how: LitReading,
): Mutable3 {
  const { p, n, lift, material: m } = at;
  const near = along(p, n, lift);
  const a = sharpened(
    scene,
    arrivedFloor(scene, cells, stepAt(scene, how.wide, p, t), p),
    { q: near, near },
    n,
    how,
  );
  const { glow } = scene.floor!;
  const gets = map3((c) => a.even[c] / Math.PI + glow);
  return along(times(m.color, gets), straightFrom(scene, a.shown, at), 1);
}

/** What a pixel shows of a point it sees, t away: of the floor, or of the
 * shape. */
export function litPixel(
  scene: RealLightScene,
  cells: LitCells,
  seen: Omit<RealLightPoint, "lift"> & { t: number; onFloor: boolean },
  how: LitReading,
): Mutable3 {
  const { p, n, v, t, onFloor, material: m } = seen;
  if (onFloor)
    return floorLight(
      scene,
      cells,
      { ...realLightFloorPoint(scene, p, v), material: m },
      t,
      how,
    );
  const at = { p, n, v, material: m, lift: 0 };
  at.lift = REAL_LIGHT_LIFT_CELLS * copyAt(scene, p).h;
  const from = above(scene, at);
  const { q, share } = from;
  const shiny = largest(m.f0) > 0;
  const [sharp, blurred] = REAL_LIGHT_LIT_SOFT;
  const soft = shiny ? smoothstep(sharp, blurred, m.a) : 0;
  const mirror = along(scaled(v, -1), n, 2 * dot(v, n));
  const step = stepAt(scene, how.wide, q, t);
  const rough = soft > 0 ? m.a : 0;
  const a = sharpened(
    scene,
    arrived(scene, cells, step, q, p, n, mirror, rough),
    from,
    n,
    how,
  );
  const straight = straightFrom(scene, a.shown, at);
  const body = scaled(times(m.color, a.even), (1 - m.metal) / Math.PI);
  if (!shiny) return along(straight, body, share);
  const coat = coatShare(m, Math.max(dot(n, v), 1e-3));
  const shows =
    soft < 1
      ? mix(
          mirrorLight(
            scene,
            cells,
            q,
            mirroredWay(at, how),
            { t, a: m.a },
            how,
          ),
          a.soft,
          soft,
        )
      : a.soft;
  const coated = along(scaled(body, 1 - largest(coat)), times(shows, coat), 1);
  return along(straight, coated, share);
}
