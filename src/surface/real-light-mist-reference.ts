/**
 * Mist on the CPU: the plain version of `real-light-mist.ts`, step for step and
 * with the same numbers.
 *
 * NOTHING IN THE APP CALLS IT. The unit tests hold it to physics, and the GPU
 * bench (`src/app/gpu-bench/real-light-mist.ts`) holds the GPU to it. So a
 * change to either side has to be made on both.
 */
import {
  REAL_LIGHT_AIR_AWAY,
  REAL_LIGHT_AIR_NEAR,
  REAL_LIGHT_MIST_AHEAD,
  REAL_LIGHT_MIST_LAMP,
  REAL_LIGHT_MIST_REACH,
} from "./real-light";
import { REAL_LIGHT_LIT_FADE, REAL_LIGHT_LIT_LADDER } from "./real-light-cells";
import {
  COLLECT,
  copyAt,
  harmonics,
  litKey,
  orderOf,
  sideOf,
  type LitCell,
  type LitCells,
} from "./real-light-cells-reference";
import {
  REAL_LIGHT_AIR_LARGEST,
  REAL_LIGHT_MIST_GLOWS,
  REAL_LIGHT_MIST_LIKE,
} from "./real-light-mist";
import {
  along,
  basis,
  Choices,
  clamp,
  dot,
  hash,
  inBasis,
  largest,
  map3,
  realLightArriving,
  scaled,
  sequence,
  smoothstep,
  traceRealLight,
  unit,
  type Mutable3,
  type RealLightScene,
} from "./real-light-reference";
import type { Vec3 } from "../shape/vec";

export interface MistyAir {
  scene: RealLightScene;
  /** What share of the light it takes out of each unit of the way, */
  density: number;
  /** and how wide a cell of it looks from a distance of 1. */
  wide: number;
}
type Lamp = RealLightScene["rig"]["lamps"][number];

const endOf = ({ scene }: MistyAir): number =>
  REAL_LIGHT_MIST_REACH * scene.radius;
/** How much of the light behind it the mist lets through on so long a way. */
export const through = (air: MistyAir, t: number): number =>
  Math.exp(-air.density * Math.min(t, endOf(air)));

/** The share of the light that mist sends on at this cosine from its way, for
 * each unit of solid angle. */
export const phase = (c: number): number => {
  const g = REAL_LIGHT_MIST_AHEAD;
  return (1 - g * g) / (4 * Math.PI * (1 + g * g - 2 * g * c) ** 1.5);
};

// --- the way of a camera ray -----------------------------------------------

/** Up to what the ray sees, and where that is not all there, on behind it. */
export interface MistWay {
  eye: Vec3;
  rd: Vec3;
  near: number;
  /** How much of what is behind shows. */
  open: number;
  /** How much of the picture the mist takes the place of: up to what the ray
   * sees, and altogether. */
  first: number;
  whole: number;
}

export function wayThrough(
  air: MistyAir,
  eye: Vec3,
  rd: Vec3,
  seen: { t: number; coverage: number } | null,
): MistWay {
  const near = Math.min(seen?.t ?? Infinity, endOf(air));
  const open = seen ? 1 - seen.coverage : 0;
  const first = 1 - through(air, near);
  const behind = through(air, near) - through(air, endOf(air));
  return { eye, rd, near, open, first, whole: first + open * behind };
}

/** How much that is up to t. */
export function tookBy(air: MistyAir, w: MistWay, t: number): number {
  const behind = Math.max(through(air, w.near) - through(air, t), 0);
  return 1 - through(air, Math.min(t, w.near)) + w.open * behind;
}

/** Up to where it is this much. */
export function whereTook(air: MistyAir, w: MistWay, took: number): number {
  const behind = (took - w.first) / Math.max(w.open, 1e-6);
  const left = 1 - (took > w.first ? w.first + behind : took);
  return clamp(-Math.log(Math.max(left, 1e-30)) / air.density, 0, endOf(air));
}

const wayEnd = (air: MistyAir, w: MistWay): number =>
  w.open > 0 ? endOf(air) : w.near;
const placeOn = ({ eye, rd }: MistWay, t: number): Vec3 => along(eye, rd, t);

/** The part of a way that the shape can shade from the sun, as what the mist
 * takes up to its start and its end: inside the tube of shadow behind the ball
 * around it. */
export function shadedPart(air: MistyAir, w: MistWay): [number, number] {
  const { levels, rig } = air.scene;
  const [{ lo, h, dim }] = levels;
  const r = 0.5 * h * Math.hypot(...dim);
  const eye = map3((a) => w.eye[a] - lo[a] - 0.5 * dim[a] * h);
  const up = dot(w.rd, rig.sunDir);
  const high = dot(eye, rig.sunDir);
  const across = along(w.rd, rig.sunDir, -up);
  const off = along(eye, rig.sunDir, -high);
  const aa = dot(across, across);
  const ab = dot(across, off);
  const room = r * r - dot(off, off);
  let [from, to] = [0, wayEnd(air, w)];
  if (aa > 1e-8) {
    const half = ab * ab + aa * room;
    if (half <= 0) return [0, 0];
    from = Math.max(from, (-ab - Math.sqrt(half)) / aa);
    to = Math.min(to, (-ab + Math.sqrt(half)) / aa);
  } else if (room <= 0) return [0, 0];
  // Nothing shades what is on its sunny side.
  if (Math.abs(up) > 1e-6) {
    const leaves = (r - high) / up;
    if (up > 0) to = Math.min(to, leaves);
    else from = Math.max(from, leaves);
  } else if (high > r) return [0, 0];
  return to > from ? [tookBy(air, w, from), tookBy(air, w, to)] : [0, 0];
}

/** How a lamp lies to a way: where the way comes closest to it and how close,
 * and the angles between which the lamp sees it. */
export interface MistLamp {
  at: number;
  gap: number;
  from: number;
  to: number;
}
export function passing(air: MistyAir, lamp: Lamp, w: MistWay): MistLamp {
  const to = along(lamp.position, w.eye, -1);
  const at = dot(to, w.rd);
  const off = along(to, w.rd, -at);
  const gap = Math.hypot(...off, REAL_LIGHT_MIST_LAMP * lamp.radius);
  return {
    at,
    gap,
    from: Math.atan(-at / gap),
    to: Math.atan((wayEnd(air, w) - at) / gap),
  };
}
const passingAt = (
  air: MistyAir,
  { at, gap, from, to }: MistLamp,
  w: MistWay,
  u: number,
): number =>
  clamp(at + gap * Math.tan(from + (to - from) * u), 0, wayEnd(air, w));

/** What a lamp makes of the mist at t, for each unit of its angle and its
 * gap. */
function glow(air: MistyAir, lamp: Lamp, w: MistWay, t: number): number {
  const to = along(lamp.position, placeOn(w, t), -1);
  const l = scaled(
    to,
    1 / Math.hypot(...to, REAL_LIGHT_MIST_LAMP * lamp.radius),
  );
  const shed = Math.max(-dot(l, unit(lamp.normal)), 0);
  const left = through(air, t) * (t > w.near ? w.open : 1);
  return ((left * shed) / Math.PI) * phase(dot(l, w.rd));
}

// --- what the mist on a way catches ----------------------------------------

export interface MistCaught {
  /** The mean light from all around, over its places that have any. */
  around: Vec3;
  places: number;
  /** Of the sun or of each lamp: what gets there, and what would if nothing
   * were in between. */
  came: [number, number];
  could: [number, number];
}
/** Places a pixel, and which camera position of how many this is. */
export interface MistPlaces {
  n: number;
  index: number;
  views: number;
}

/** The number of a pixel's place in the order of all those of a block of 4 x 4
 * pixels from all camera positions. */
export function placeRank(
  [x, y]: readonly [number, number],
  s: number,
  { index, views }: MistPlaces,
): number {
  const across = x ^ y;
  const turn =
    ((across & 1) << 3) | ((y & 1) << 2) | (across & 2) | ((y >> 1) & 1);
  const back = [1, 2, 4, 8].reduce(
    (sum, bit) => sum | (index & bit ? 8 / bit : 0),
    0,
  );
  return (s * 16 + (turn ^ back)) * views + index;
}
const spread = (rank: number, { n, views }: MistPlaces): number =>
  (rank + 0.5) / (16 * n * views);

/** The light that comes to a place of the air from all around, as the mist
 * sends it on toward the camera, or null where nobody knows. */
export type AirLight = (
  p: Vec3,
  rd: Vec3,
  t: number,
  rank: number,
) => Vec3 | null;

export function mistCaught(
  air: MistyAir,
  w: MistWay,
  px: readonly [number, number],
  how: MistPlaces,
  airLight: AirLight,
): MistCaught {
  const { scene } = air;
  const { rig } = scene;
  const open = (p: Vec3, l: Vec3, far: number): boolean =>
    traceRealLight(scene, p, l, far).t < 0;
  let around: Mutable3 = [0, 0, 0];
  let places = 0;
  const came: [number, number] = [0, 0];
  const could: [number, number] = [0, 0];
  const [from, to] = largest(rig.sun) > 0 ? shadedPart(air, w) : [0, 0];
  for (let s = 0; s < how.n; s++) {
    const rank = placeRank(px, s, how);
    const u = spread(rank, how);
    const t = whereTook(air, w, u * w.whole);
    const light = airLight(placeOn(w, t), w.rd, t, rank);
    if (light) {
      around = along(around, light, 1);
      places++;
    }
    const across = sequence(0x3c6ef372, rank, 3242174889);
    const turn = 2 * Math.PI * sequence(0x9e3779b9, rank, 2447445414);
    if (to > from) {
      const p = placeOn(w, whereTook(air, w, from + (to - from) * u));
      const c = rig.sunCos + (1 - rig.sunCos) * across;
      const r = Math.sqrt(Math.max(0, 1 - c * c));
      const l: Vec3 = [r * Math.cos(turn), r * Math.sin(turn), c];
      could[0] += to - from;
      if (open(p, unit(inBasis(basis(rig.sunDir), l)), 1e9))
        came[0] += to - from;
    }
    rig.lamps.slice(0, 2).forEach((lamp, i) => {
      const place = passingAt(air, passing(air, lamp, w), w, u);
      const bright = glow(air, lamp, w, place);
      if (bright <= 0) return;
      const r = Math.sqrt(across) * lamp.radius;
      const on: Vec3 = [r * Math.cos(turn), r * Math.sin(turn), 0];
      const p = placeOn(w, place);
      const way = along(
        along(lamp.position, inBasis(basis(unit(lamp.normal)), on), 1),
        p,
        -1,
      );
      const far = Math.max(Math.hypot(...way), 1e-6);
      could[i] += bright;
      if (open(p, scaled(way, 1 / far), far * 0.985)) came[i] += bright;
    });
  }
  const share = (sum: [number, number]): [number, number] => [
    sum[0] / how.n,
    sum[1] / how.n,
  ];
  return {
    around: scaled(around, 1 / Math.max(places, 1)),
    places,
    came: share(came),
    could: share(could),
  };
}

/** The light a camera gets from the mist on a way. */
export function mistLight(
  air: MistyAir,
  w: MistWay,
  around: Vec3,
  came: readonly [number, number],
): Mutable3 {
  const { rig } = air.scene;
  let sum = scaled(around, w.whole);
  if (largest(rig.sun) > 0) {
    const [from, to] = shadedPart(air, w);
    const lit = w.whole - (to - from) + came[0];
    sum = along(sum, rig.sun, phase(dot(w.rd, rig.sunDir)) * lit);
  }
  rig.lamps.slice(0, 2).forEach((lamp, i) => {
    const { gap, from, to } = passing(air, lamp, w);
    sum = along(
      sum,
      scaled(lamp.color, lamp.intensity),
      (came[i] * air.density * (to - from)) / gap,
    );
  });
  return sum;
}

// --- light from all around -------------------------------------------------

/** By one path from each place: what the cells are judged against. */
export const airPaths =
  ({ scene }: MistyAir, pixel: number): AirLight =>
  (p, rd, _t, rank) => {
    const choices = new Choices(
      [],
      hash((pixel ^ hash((Math.imul(rank, 2654435761) + 77) >>> 0)) >>> 0),
    );
    // As often each way as the mist sends light on from there.
    const g = REAL_LIGHT_MIST_AHEAD;
    const q = (1 - g * g) / (1 - g + 2 * g * choices.next());
    const c = clamp((1 + g * g - q * q) / (2 * g), -1, 1);
    const s = Math.sqrt(1 - c * c);
    const a = 2 * Math.PI * choices.next();
    const way: Vec3 = [s * Math.cos(a), s * Math.sin(a), c];
    const l = unit(inBasis(basis(rd), way));
    return realLightArriving(
      scene,
      { q: p, l, carry: [1, 1, 1] },
      choices,
      false,
    );
  };

/** The step of the ladder for a cell of the air at p, t from the camera, and
 * how many of its neighbors take the next larger one. */
function airStep(
  { scene, density, wide }: MistyAir,
  p: Vec3,
  t: number,
): [number, number] {
  const { lo, h, dim } = scene.levels[0];
  const away = Math.hypot(
    ...map3((a) => {
      const half = 0.5 * dim[a] * h;
      return Math.max(Math.abs(p[a] - lo[a] - half) - half, 0);
    }),
  );
  const size = Math.max(
    wide * Math.max(t, REAL_LIGHT_AIR_NEAR / density),
    REAL_LIGHT_AIR_AWAY * away,
  );
  const ladder = (side: number): number =>
    Math.log2(side / scene.radius) + REAL_LIGHT_LIT_LADDER;
  const least = Math.ceil(ladder(copyAt(scene, p).h) - 0.01);
  const x = clamp(ladder(size), Math.max(least, 0), REAL_LIGHT_AIR_LARGEST);
  const k = Math.floor(x);
  return [k, smoothstep(REAL_LIGHT_LIT_FADE, 1, x - k)];
}

/** The key of the cell that this place reads: each of the eight around p as
 * often as it counts there. */
export function airKey(
  air: MistyAir,
  p: Vec3,
  t: number,
  rank: number,
): number {
  const [first, larger] = airStep(air, p, t);
  const k = first + (sequence(0x7f4a7c15, rank, 2360945575) < larger ? 1 : 0);
  const pick = [
    sequence(0x51ed270b, rank, 3518319155),
    sequence(0xb5297a4d, rank, 2882110345),
    sequence(0x68e31da4, rank, 2654435769),
  ];
  const side = sideOf(air.scene, k);
  return litKey(
    k,
    map3((a) => Math.floor(p[a] / side - 0.5 + pick[a])),
  );
}

/** What the light a cell keeps makes of the mist, seen along rd. */
export function airOf({ kept }: Pick<LitCell, "kept">, rd: Vec3): Vec3 {
  const parts = harmonics(rd).map(
    (y, h) => (y * REAL_LIGHT_MIST_AHEAD ** orderOf(h)) / COLLECT[h],
  );
  return map3((c) =>
    Math.max(
      parts.reduce((sum, part, h) => sum + part * kept[h * 3 + c], 0),
      0,
    ),
  );
}

/** From lit cells of the air. */
export const airCells =
  (air: MistyAir, cells: LitCells): AirLight =>
  (p, rd, t, rank) => {
    const cell = cells.get(airKey(air, p, t, rank));
    return cell && cell.paths > 0 ? airOf(cell, rd) : null;
  };

// --- the mist of a picture -------------------------------------------------

/** What each pixel's ray has caught. */
export interface MistPicture {
  width: number;
  height: number;
  at: (x: number, y: number) => { way: MistWay; caught: MistCaught };
}

/** The light of the mist in front of a pixel, from the 4 x 4 around it. */
export function mistOver(
  air: MistyAir,
  { width, height, at }: MistPicture,
  [x, y]: readonly [number, number],
): Mutable3 {
  const { way: w } = at(x, y);
  const low = (i: number, size: number): number =>
    clamp(i - 1, 0, Math.max(size - 4, 0));
  let around: Mutable3 = [0, 0, 0];
  let weight = 0;
  const came = [0, 0];
  const could = [0, 0];
  for (let i = 0; i < 16; i++) {
    const { way, caught } = at(
      Math.min(low(x, width) + (i & 3), width - 1),
      Math.min(low(y, height) + (i >> 2), height - 1),
    );
    const apart = Math.abs(way.whole - w.whole) / REAL_LIGHT_MIST_LIKE;
    const near = Math.max(1 - apart, 0);
    if (caught.places > 0) {
      around = along(around, caught.around, near);
      weight += near;
    }
    for (const j of [0, 1]) {
      came[j] += caught.came[j] * near;
      could[j] += caught.could[j] * near;
    }
  }
  const { rig } = air.scene;
  const own = [0, 0];
  if (largest(rig.sun) > 0) {
    const [from, to] = shadedPart(air, w);
    own[0] = to - from;
  }
  rig.lamps.slice(0, 2).forEach((lamp, i) => {
    const lies = passing(air, lamp, w);
    for (let s = 0; s < REAL_LIGHT_MIST_GLOWS; s++) {
      const a = (2 * Math.PI * (s + 0.5)) / REAL_LIGHT_MIST_GLOWS;
      const u = (a - Math.sin(a)) / (2 * Math.PI);
      const bright = glow(air, lamp, w, passingAt(air, lies, w, u));
      own[i] += (bright * (1 - Math.cos(a))) / REAL_LIGHT_MIST_GLOWS;
    }
  });
  const shown = (j: 0 | 1): number =>
    own[j] * (could[j] > 1e-9 ? came[j] / could[j] : 1);
  return mistLight(air, w, scaled(around, 1 / Math.max(weight, 1e-6)), [
    shown(0),
    shown(1),
  ]);
}

/** What a pixel shows through the mist: the surface it sees, what is behind
 * that, and the light of the mist itself. */
export const inMist = (
  air: MistyAir,
  { near, open }: Pick<MistWay, "near" | "open">,
  { surface, behind, mist }: { surface: Vec3; behind: Vec3; mist: Vec3 },
): Mutable3 =>
  along(
    along(mist, surface, (1 - open) * through(air, near)),
    behind,
    open * through(air, endOf(air)),
  );
