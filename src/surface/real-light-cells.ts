/**
 * Real light for a picture that moves: `real-light.ts` in the time of a frame.
 *
 * A finished picture works out the light of every pixel anew, and needs
 * hundreds of light paths a pixel before the grain is gone. A moving one keeps
 * the light in LIT CELLS, and a pixel reads it from the eight around it. While
 * only the view moves, nearly all of them are lit already.
 *
 * A LIT CELL BELONGS TO THE WORLD, not to the copy of the shape or to the
 * view. Its side is a step of a ladder that doubles, chosen by how far away
 * the camera sees it. So the same place keeps the same cell while the camera
 * moves, while finer copies come and go, and while the shape turns.
 *
 * NO GRAIN. Every cell sends its paths out in the same directions. Too few of
 * them still make an error, but neighboring cells make nearly the same one, so
 * it shows as a slightly wrong tone and not as noise.
 *
 * WHAT A CELL KEEPS is the light arriving from all around, as nine harmonics a
 * channel, and how much of the sun and of each lamp it sees. The pixel brings
 * its own exact normal and color, so the surface stays as fine as the camera
 * ray saw it. Where the cells around it see a part of a light, the pixel sends
 * a few shadow rays of its own: the edge of a shadow is finer than a cell. Where
 * they agree one ray checks, for a whole shadow can be smaller than they are.
 * And a polished coat mirrors along a ray of its own, while a rough one shows
 * the harmonics, which are about as blurred as its image would be.
 *
 * A HOLE TOO NARROW FOR THE COPY is solid in it and has no light. A pixel that
 * sees into one takes the light from in front of it, and less the deeper it
 * sees. Its shadow rays start inside, as a finished picture's do.
 *
 * `real-light-cells-reference.ts` is the plain CPU version this is held to,
 * and `src/surface/real-light-lit.ts` runs it.
 */
import {
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_SOLID_CELLS,
  REAL_LIGHT_SOLID_CELLS_LEAPING,
} from "./real-light";
import {
  REAL_LIGHT_BINDING,
  REAL_LIGHT_TALLY,
  REAL_LIGHT_TILE,
} from "./real-light-gpu";
import {
  REAL_LIGHT_FAR_RAYS_WGSL,
  realLightCopyRaysWgsl,
  realLightWgsl,
} from "./real-light-gpu-paths";
import { REAL_LIGHT_MIST_WGSL, realLightAirCellsWgsl } from "./real-light-mist";

/** More binding numbers in group 1, after {@link REAL_LIGHT_BINDING}. */
export const REAL_LIGHT_LIT_BINDING = {
  keys: 16,
  list: 17,
  kept: 18,
  askedAt: 19,
  oldKeys: 20,
  oldKept: 21,
  out: 22,
  points: 23,
  oldLevels: 24,
  haze: 25,
} as const;

/** Room for this many lit cells, a power of two, and the words each takes. */
export const REAL_LIGHT_LIT_SLOTS = 1 << 19;
export const REAL_LIGHT_LIT_WORDS = 16;
/** A cell keeps count of its paths in these, so it is given whole ones. */
export const REAL_LIGHT_LIT_PATHS_STEP = 16;
/** The invocations that share the paths of one cell: at least so many, which
 * is also what it takes to write one down, and with many paths one for every
 * so many. A few cells take as long as one invocation does. */
export const REAL_LIGHT_LIT_LANES = 8;
const PATHS_A_LANE = 4;
/** Cells that one workgroup of 64 lights with so many paths each. */
export const realLightLitGroup = (paths: number): number =>
  64 / Math.min(64, Math.max(REAL_LIGHT_LIT_LANES, paths / PATHS_A_LANE));
/** A cell with this many paths needs no more. */
export const REAL_LIGHT_LIT_ENOUGH = 4096;

/** `job.flags` of a fill, which are 0 for cells that start from nothing. Here
 * they start from what they held in the table before: at most `job.steps`
 * paths of it, and less where the light has changed. */
export const REAL_LIGHT_LIT_REMEMBER = 1;
/** Cells take over what they held in the table before, as it is. Those where
 * the copy of the shape is finer or coarser now only remember it. */
export const REAL_LIGHT_LIT_MOVE = 2;
/** More light for cells that have some: `job.piece` times as many paths as a
 * new one gets. The list is a ring of `job.steps` places here, and a job that
 * comes to its end goes on at its start. */
export const REAL_LIGHT_LIT_MORE = 4;
/** `job.flags` of a gather: the picture's last camera position. */
export const REAL_LIGHT_LIT_LAST = 1;
/** `job.flags` of asking: only for the cells of the air that mist shows. */
export const REAL_LIGHT_LIT_AIR = 1;

/** A picture reports this many of the points it sees, evenly spread. */
export const REAL_LIGHT_LIT_POINTS = [48, 32] as const;

/** Steps of the ladder from the smallest cell there is to one as large as the
 * shape's radius, and the step of the largest. */
export const REAL_LIGHT_LIT_LADDER = 19;
export const REAL_LIGHT_LIT_LARGEST = 15;
/** From here on, in steps, a cell's light fades into the next larger one's. */
export const REAL_LIGHT_LIT_FADE = 0.6;
/** The step that marks a cell of the floor, which has only two coordinates. */
export const REAL_LIGHT_LIT_FLOOR = 31;
/** A cell's middle must be this far off the surface, in cells of the copy, to
 * count as outside. */
export const REAL_LIGHT_LIT_CLEAR = 0.55;
/** Paths of a pixel that no lit cell is near. */
export const REAL_LIGHT_LIT_ALONE = 16;
/** Where the size of the copy's cells is at most this many times another one,
 * a cell's light still holds. */
export const REAL_LIGHT_LIT_LIKE = 1.3;
/** A light that less than this share of a cell's rays reach, or all but this
 * share, is taken to be hidden or seen in full. */
export const REAL_LIGHT_LIT_SURE = 0.01;
/** A pixel in full light by all cells around it believes them if the shape
 * leaves this much of the way to the light's edge free around one ray. */
export const REAL_LIGHT_LIT_ROOM = 0.9;
/** A coat of less than the first squared roughness mirrors along rays, one from
 * each camera position. One of more than the second shows the nine harmonics,
 * and in between it is some of both. */
export const REAL_LIGHT_LIT_SOFT = [0.06, 0.14] as const;
/** How much a cell's light may change, as a share of it, before what it held
 * counts for less, and before it counts for nothing. */
export const REAL_LIGHT_LIT_CHANGE = [0.15, 0.5] as const;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x));
const B = REAL_LIGHT_LIT_BINDING;

const LIT_WGSL = /* wgsl */ `
@group(1) @binding(${B.keys}) var<storage, read_write> rlKeys: array<atomic<u32>>;
// The slots in use, in the order they were asked for.
@group(1) @binding(${B.list}) var<storage, read_write> rlList: array<u32>;
@group(1) @binding(${B.kept}) var<storage, read_write> rlKept: array<u32>;
// The picture a slot was last asked for in.
@group(1) @binding(${B.askedAt}) var<storage, read_write> rlAskedAt: array<u32>;
// The table before this one.
@group(1) @binding(${B.oldKeys}) var<storage, read> rlOldKeys: array<u32>;
@group(1) @binding(${B.oldKept}) var<storage, read> rlOldKept: array<u32>;
@group(1) @binding(${B.oldLevels}) var<uniform> rlOldLevels: array<RealLightLevel, ${REAL_LIGHT_MAX_LEVELS}>;
@group(1) @binding(${B.out}) var<storage, read_write> rlOut: array<u32>;
@group(1) @binding(${B.points}) var<storage, read_write> rlPoints: array<vec4f>;
@group(1) @binding(${REAL_LIGHT_BINDING.side}) var<storage, read_write> rlSide: array<vec2u>;

const RL_SLOTS = ${REAL_LIGHT_LIT_SLOTS}u;
const RL_WORDS = ${REAL_LIGHT_LIT_WORDS}u;
const RL_TRIES = 40u;
const RL_LADDER = ${f(REAL_LIGHT_LIT_LADDER)};
const RL_LARGEST = ${f(REAL_LIGHT_LIT_LARGEST)};
const RL_FLOOR_STEP = ${REAL_LIGHT_LIT_FLOOR}u;
const RL_FADE = ${REAL_LIGHT_LIT_FADE};

// --- which cells ----------------------------------------------------------

fn rlLitSide(k: u32) -> f32 {
  return rl.radius * exp2(f32(k) - RL_LADDER);
}
// The finest level around q, or outside them all the first.
fn rlLevelFor(q: vec3f) -> u32 {
  return u32(max(rlLevelAt(q), 0));
}
// The step for something this far away in level l, and how much of the next
// larger one's light goes with it. No cell is smaller than those of the copy.
// job.steps holds, as float bits, how wide a cell looks from a distance of 1.
fn rlStepAt(l: u32, far: f32) -> vec2f {
  let least = ceil(log2(rl.levels[l].h / rl.radius) + RL_LADDER - 0.01);
  let x = clamp(log2(bitcast<f32>(job.steps) * far / rl.radius) + RL_LADDER, least, RL_LARGEST);
  let k = floor(x);
  return vec2f(k, smoothstep(RL_FADE, 1.0, x - k));
}
fn rlLitKey(k: u32, c: vec3i) -> u32 {
  let at = vec3u(c & vec3i(511));
  return 1u + ((k << 27u) | (at.z << 18u) | (at.y << 9u) | at.x);
}
fn rlFloorKey(k: u32, c: vec2i) -> u32 {
  let at = vec2u(c & vec2i(2047));
  return 1u + ((RL_FLOOR_STEP << 27u) | (k << 22u) | (at.y << 11u) | at.x);
}
// A key counts a cell's place only up to whole turns. Cells of one size all lie
// in the widest level that is fine enough for them, so theirs is the turn
// nearest its middle.
fn rlUnturned(c: vec3f, size: f32, turn: f32) -> vec3f {
  var l = 0u;
  while (l + 1u < rl.levelCount && rl.levels[l].h > size * 1.01) {
    l++;
  }
  let level = rl.levels[l];
  let middle = (level.lo + 0.5 * level.dim * level.h) / size;
  return c + turn * round((middle - c) / turn);
}

fn rlSlotOf(key: u32) -> i32 {
  var at = rlHash(key) & (RL_SLOTS - 1u);
  for (var i = 0u; i < RL_TRIES; i++) {
    let there = atomicLoad(&rlKeys[at]);
    if (there == key) {
      return i32(at);
    }
    if (there == 0u) {
      return -1;
    }
    at = (at + 1u) & (RL_SLOTS - 1u);
  }
  return -1;
}
fn rlOldSlotOf(key: u32) -> i32 {
  var at = rlHash(key) & (RL_SLOTS - 1u);
  for (var i = 0u; i < RL_TRIES; i++) {
    let there = rlOldKeys[at];
    if (there == key) {
      return i32(at);
    }
    if (there == 0u) {
      return -1;
    }
    at = (at + 1u) & (RL_SLOTS - 1u);
  }
  return -1;
}

// --- what a cell keeps ----------------------------------------------------

// 27 harmonics, the sun and two lamps, as half floats. The last word holds the
// number of paths, how far from the cell's middle its light was gathered in
// 32nds of its side, and in the top bit whether the cell lies in the shape.
fn rlHead(paths: u32, moved: vec3f) -> u32 {
  let o = vec3u(clamp(moved * 32.0 + 63.5, vec3f(0.0), vec3f(127.0)));
  return min(paths / ${REAL_LIGHT_LIT_PATHS_STEP}u, 1023u) | (o.x << 10u) | (o.y << 17u) | (o.z << 24u);
}
fn rlPathsIn(head: u32) -> u32 {
  return select((head & 1023u) * ${REAL_LIGHT_LIT_PATHS_STEP}u, 0u, head >> 31u != 0u);
}
fn rlMovedIn(head: u32) -> vec3f {
  return (vec3f(vec3u(head >> 10u, head >> 17u, head >> 24u) & vec3u(127u)) - 63.0) / 32.0;
}
fn rlHarmonics(n: vec3f) -> array<f32, 9> {
  return array<f32, 9>(
    0.282095,
    0.488603 * n.y, 0.488603 * n.z, 0.488603 * n.x,
    1.092548 * n.x * n.y, 1.092548 * n.y * n.z,
    0.315392 * (3.0 * n.z * n.z - 1.0),
    1.092548 * n.x * n.z, 0.546274 * (n.x * n.x - n.y * n.y)
  );
}

// --- asking ---------------------------------------------------------------

fn rlClaim(key: u32) {
  var at = rlHash(key) & (RL_SLOTS - 1u);
  for (var i = 0u; i < RL_TRIES; i++) {
    let there = atomicLoad(&rlKeys[at]);
    if (there == key) {
      rlAskedAt[at] = job.stamp;
      return;
    }
    if (there == 0u) {
      let was = atomicCompareExchangeWeak(&rlKeys[at], 0u, key);
      if (was.exchanged) {
        rlAskedAt[at] = job.stamp;
        rlKept[at * RL_WORDS + 15u] = 0u;
        rlList[atomicAdd(&rlTally[${REAL_LIGHT_TALLY.asked}u], 1u)] = at;
        return;
      }
      if (was.old_value == key) {
        return;
      }
      if (was.old_value == 0u) {
        continue;
      }
    }
    at = (at + 1u) & (RL_SLOTS - 1u);
  }
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.full}u], 1u);
}
fn rlAskAt(q: vec3f, far: f32) {
  let step = rlStepAt(rlLevelFor(q), far);
  for (var j = 0u; j < select(1u, 2u, step.y > 0.0); j++) {
    let k = u32(step.x) + j;
    let base = vec3i(floor(q / rlLitSide(k) - 0.5));
    for (var i = 0; i < 8; i++) {
      rlClaim(rlLitKey(k, base + vec3i(i & 1, (i >> 1u) & 1, i >> 2u)));
    }
  }
}
fn rlAskFloor(p: vec3f, far: f32) {
  let step = rlStepAt(rlLevelFor(p), far);
  for (var j = 0u; j < select(1u, 2u, step.y > 0.0); j++) {
    let k = u32(step.x) + j;
    let base = vec2i(floor(p.xz / rlLitSide(k) - 0.5));
    for (var i = 0; i < 4; i++) {
      rlClaim(rlFloorKey(k, base + vec2i(i & 1, i >> 1u)));
    }
  }
}

// Where a surface facing n gets its light: just above it, or where the copy
// is solid there, further out. The copy fills narrow holes. But a hole is open
// toward v, from where it is seen, so its light comes from out there, and w is
// how much of it gets in: less, the more cells of the copy it has to pass.
fn rlAbove(p: vec3f, n: vec3f, lift: f32, v: vec3f) -> vec4f {
  let near = p + n * lift;
  var q = near;
  for (var i = 0; i < 6; i++) {
    let l = rlLevelFor(q);
    let d = rlDistanceAt(l, q);
    if (d > 0.35) {
      return vec4f(q, 1.0);
    }
    q += n * ((0.7 - d) * rl.levels[l].h);
  }
  var deep = -1.5;
  q = near;
  for (var i = 0; i < 12; i++) {
    let l = rlLevelFor(q);
    let d = rlDistanceAt(l, q);
    if (d > 0.35) {
      break;
    }
    q += v * ((0.7 - d) * rl.levels[l].h);
    deep += 0.7 - d;
  }
  deep = max(deep, 0.0);
  return vec4f(q, 1.0 / (1.0 + deep * deep));
}

// What a mirror at q shows along l.
struct RealLightMirror {
  kind: u32,
  p: vec3f,
  land: RealLightLanding,
  // How much of the floor is there.
  there: f32,
}
fn rlMirror(q: vec3f, l: vec3f) -> RealLightMirror {
  let hit = rlTrace(q, l, 1.0e9);
  let ft = rlFloorT(q, l);
  let floor = RealLightLanding(vec3f(0.0, 1.0, 0.0), rlMatte(rl.floorColor), 1.0e-3 * rl.radius);
  if (ft > 0.0 && (hit.t < 0.0 || ft < hit.t)) {
    let p = q + l * ft;
    let there = 1.0 - smoothstep(rl.fadeStart, rl.fadeEnd, distance(p.xz, rl.floorCenter));
    return RealLightMirror(select(RL_OPEN, RL_FLOOR, there > 0.0), p, floor, there);
  }
  if (hit.t < 0.0) {
    return RealLightMirror(RL_OPEN, q, floor, 1.0);
  }
  let p = q + l * hit.t;
  return RealLightMirror(RL_SHAPE, p, rlLand(hit, p, -l), 1.0);
}
// The way a coat sends light on toward the camera. One camera position alone
// gets a sharp mirror, several take another facet of a rough one each.
fn rlMirrored(m: RealLightMaterial, n: vec3f, rd: vec3f) -> vec3f {
  let sharp = reflect(rd, n);
  if (rl.weight > 0.75) {
    return sharp;
  }
  rlEven[0] = rlSequence(0x51ed270bu, rl.passIndex, 3242174889u);
  rlEven[1] = rlSequence(0xb5297a4du, rl.passIndex, 2447445414u);
  rlEvenAt = 0u;
  rlEvenCount = 2u;
  let l = reflect(rd, rlFacet(-rd, n, m.a));
  return select(sharp, l, dot(l, n) > 1.0e-3);
}
// How far away something counts as, for the size of its cells, that a coat of
// roughness a shows at the end of this way, itself t away. It blurs it over
// about a times the way, so finer cells would not show there. And cells half as
// fine as elsewhere do for all of it: a clip's camera positions each need
// others, and there is not room for them all.
fn rlFarOff(a: f32, t: f32, way: f32) -> f32 {
  return max(2.0 * (t + way), a * way / bitcast<f32>(job.steps));
}
fn rlShiny(m: RealLightMaterial) -> bool {
  return max(m.f0.x, max(m.f0.y, m.f0.z)) > 0.0;
}
// Which share of what a coat mirrors is too blurred for a single ray.
fn rlSoft(m: RealLightMaterial) -> f32 {
  return smoothstep(${REAL_LIGHT_LIT_SOFT[0]}, ${REAL_LIGHT_LIT_SOFT[1]}, m.a);
}

// The cells a pixel's light will be read from. In mist, job.piece places on its
// ray read cells of the air.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightAsk(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  if (job.piece > 0u) {
    rlAskAir(px, job.piece);
  }
  let g = rlPixels[px.y * rl.raster.x + px.x];
  let kind = g.w >> 30u;
  if (kind == RL_OPEN || job.flags == ${REAL_LIGHT_LIT_AIR}u) {
    return;
  }
  let ray = rlCamera(px);
  let rd = ray.rd;
  let seen = rlSeen(g, ray);
  let t = bitcast<f32>(g.x);
  if (kind == RL_FLOOR) {
    rlAskFloor(seen.p, t);
    return;
  }
  let points = vec2u(${REAL_LIGHT_LIT_POINTS[0]}u, ${REAL_LIGHT_LIT_POINTS[1]}u);
  let point = px * points / rl.raster;
  if (all(px == (point * 2u + 1u) * rl.raster / (points * 2u))) {
    rlPoints[point.y * points.x + point.x] = vec4f(seen.p, t);
  }
  let q = rlAbove(seen.p, seen.n, seen.lift, -rd).xyz;
  rlAskAt(q, t);
  if (rlShiny(seen.m) && rlSoft(seen.m) < 1.0) {
    let l = rlMirrored(seen.m, seen.n, rd);
    let far = rlMirror(q, l);
    let on = rlFarOff(seen.m.a, t, distance(far.p, q));
    if (far.kind == RL_SHAPE) {
      rlAskAt(rlAbove(far.p, far.land.n, far.land.lift, -l).xyz, on);
    } else if (far.kind == RL_FLOOR) {
      rlAskFloor(far.p, on);
    }
  }
}

// --- lighting the cells ---------------------------------------------------

// Where a cell's light is gathered: its middle, or if that is inside the
// shape the nearest place just outside. w is 0 where there is none.
fn rlSpot(middle: vec3f) -> vec4f {
  var p = middle;
  for (var i = 0; i < 4; i++) {
    let l = rlLevelFor(p);
    let d = rlDistanceAt(l, p);
    if (d >= ${REAL_LIGHT_LIT_CLEAR}) {
      return vec4f(p, 1.0);
    }
    let n = rlCopyNormal(l, p, vec3f(0.0));
    if (dot(n, n) < 0.5) {
      return vec4f(p, 0.0);
    }
    p += n * ((${REAL_LIGHT_LIT_CLEAR} + 0.05 - d) * rl.levels[l].h);
  }
  return vec4f(p, select(0.0, 1.0, rlDistanceAt(rlLevelFor(p), p) > RL_SOLID + 0.05));
}

// Whether the copy around q is as fine as it was for the table before.
fn rlAsFine(q: vec3f) -> bool {
  var h = rlOldLevels[0].h;
  for (var l = 1u; l < ${REAL_LIGHT_MAX_LEVELS}u; l++) {
    let level = rlOldLevels[l];
    let g = (q - level.lo) / max(level.h, 1.0e-20);
    if (level.h > 0.0 && all(g >= vec3f(0.5)) && all(g <= level.dim - 0.5)) {
      h = level.h;
    }
  }
  let now = rl.levels[rlLevelFor(q)].h;
  return max(h, now) < ${REAL_LIGHT_LIT_LIKE} * min(h, now);
}

// What a cell needs.
const RL_NOTHING = 0u;
const RL_MOVES = 1u;
const RL_BURIED = 2u;
const RL_LIGHT = 3u;
struct RealLightTask {
  todo: u32,
  // Where its words are, and those it had in the table before.
  at: u32,
  old: u32,
  // Paths it has already, and whether those are from the table before.
  had: u32,
  remembers: bool,
  // Its first direction.
  first: u32,
  onFloor: bool,
  q: vec3f,
  moved: vec3f,
}
// The task of the i-th cell of this job: those that the picture asked for and
// that have too little light.
fn rlTaskOf(i: u32) -> RealLightTask {
  var task: RealLightTask;
  var place = job.across + i;
  let more = job.flags == ${REAL_LIGHT_LIT_MORE}u;
  if (more && place >= job.steps) {
    place -= job.steps;
  }
  if (i >= job.total || place >= atomicLoad(&rlTally[${REAL_LIGHT_TALLY.asked}u])) {
    return task;
  }
  let slot = rlList[place];
  task.at = slot * RL_WORDS;
  let head = rlKept[task.at + 15u];
  task.had = rlPathsIn(head);
  let done = task.had >= select(1u, ${REAL_LIGHT_LIT_ENOUGH}u, more);
  if (head >> 31u != 0u || rlAskedAt[slot] != job.stamp || done) {
    return task;
  }
  let key = atomicLoad(&rlKeys[slot]) - 1u;
  task.first = task.had;
  task.onFloor = key >> 27u == RL_FLOOR_STEP;
  let size = rlLitSide(select(key >> 27u, (key >> 22u) & 31u, task.onFloor));
  var middle: vec3f;
  if (task.onFloor) {
    let c = rlUnturned(vec3f(f32(key & 2047u), 0.0, f32((key >> 11u) & 2047u)), size, 2048.0);
    middle = vec3f((c.x + 0.5) * size, rl.floorY + 1.0e-3 * rl.radius, (c.z + 0.5) * size);
  } else {
    let c = vec3f(vec3u(key, key >> 9u, key >> 18u) & vec3u(511u));
    middle = (rlUnturned(c, size, 512.0) + 0.5) * size;
  }
  if (job.flags != 0u && !more) {
    let old = rlOldSlotOf(key + 1u);
    task.old = u32(max(old, 0)) * RL_WORDS;
    let was = select(0u, rlPathsIn(rlOldKept[task.old + 15u]), old >= 0);
    if (was > 0u && job.flags == ${REAL_LIGHT_LIT_MOVE}u && rlAsFine(middle)) {
      task.todo = RL_MOVES;
      return task;
    }
    task.had = min(was, job.steps);
    task.remembers = task.had > 0u;
  }

  task.todo = RL_LIGHT;
  task.q = middle;
  if (task.onFloor) {
    return task;
  }
  let spot = rlSpot(middle);
  if (spot.w == 0.0) {
    task.todo = RL_BURIED;
  }
  task.q = spot.xyz;
  task.moved = (spot.xyz - middle) / size;
  return task;
}

// How much of the sun and the lamps one ray to each finds uncovered.
fn rlShownBy(q: vec3f, i: u32) -> vec3f {
  var shown = vec3f(0.0);
  let across = rlSequence(0x3c6ef372u, i, 3242174889u);
  let around = 2.0 * PI * rlSequence(0x9e3779b9u, i, 2447445414u);
  if (rl.sun.x + rl.sun.y + rl.sun.z > 0.0) {
    let c = mix(rl.sunCos, 1.0, across);
    let r = sqrt(max(0.0, 1.0 - c * c));
    let l = normalize(rlBasis(rl.sunDir) * vec3f(r * cos(around), r * sin(around), c));
    shown.x = select(0.0, 1.0, rlTrace(q, l, 1.0e9).t < 0.0);
  }
  for (var j = 0u; j < rl.lampCount; j++) {
    let lamp = rl.lamps[j * 3u];
    let b = rlBasis(rl.lamps[j * 3u + 1u].xyz);
    let r = sqrt(across) * lamp.w;
    let to = lamp.xyz + b[0] * (r * cos(around)) + b[1] * (r * sin(around)) - q;
    let far = max(length(to), 1.0e-6);
    shown[j + 1u] = select(0.0, 1.0, rlTrace(q, to / far, far * 0.985).t < 0.0);
  }
  return shown;
}

// How many invocations share a cell.
fn rlLanes() -> u32 {
  return clamp(rl.paths / ${PATHS_A_LANE}u, ${REAL_LIGHT_LIT_LANES}u, 64u);
}
var<workgroup> rlSums: array<array<f32, 30>, 64>;

// Light for up to job.total cells, from the list's place job.across on.
@compute @workgroup_size(64)
fn realLightFill(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let lanes = rlLanes();
  let lane = li % lanes;
  let task = rlTaskOf((job.first + wid.x) * (64u / lanes) + li / lanes);
  var light: array<vec3f, 9>;
  var shown = vec3f(0.0);
  rlClose = false;
  let each = rl.paths * select(1u, job.piece, job.flags == ${REAL_LIGHT_LIT_MORE}u);
  let paths = select(0u, each, task.todo == RL_LIGHT);
  for (var s = lane; s < paths; s += lanes) {
    // The next directions of one sequence, the same for every cell.
    let i = task.first + s;
    shown += rlShownBy(task.q, i);
    rlRandomState = rlHash(i * 2654435761u + 77u);
    rlEvenCount = 0u;
    rlEvenAt = 0u;
    let u = rlSequence(0x51ed270bu, i, 3242174889u);
    let phi = 2.0 * PI * rlSequence(0xb5297a4du, i, 2447445414u);
    if (task.onFloor) {
      let r = sqrt(u);
      let l = vec3f(r * cos(phi), sqrt(max(0.0, 1.0 - u)), r * sin(phi));
      light[0] += PI * rlArriving(task.q, l, vec3f(1.0), 0u);
    } else {
      let z = 1.0 - 2.0 * u;
      let r = sqrt(max(0.0, 1.0 - z * z));
      let l = vec3f(r * cos(phi), r * sin(phi), z);
      let one = 4.0 * PI * rlArriving(task.q, l, vec3f(1.0), 0u);
      let y = rlHarmonics(l);
      for (var h = 0; h < 9; h++) {
        light[h] += one * y[h];
      }
    }
  }
  for (var h = 0u; h < 9u; h++) {
    for (var c = 0u; c < 3u; c++) {
      rlSums[li][h * 3u + c] = light[h][c];
    }
  }
  for (var c = 0u; c < 3u; c++) {
    rlSums[li][27u + c] = shown[c];
  }
  workgroupBarrier();

  // Each of the first lanes writes two of the cell's words.
  let at = task.at + lane * 2u;
  let old = task.old + lane * 2u;
  if (task.todo == RL_NOTHING || lane >= ${REAL_LIGHT_LIT_LANES}u) {
    return;
  }
  if (task.todo == RL_MOVES) {
    rlKept[at] = rlOldKept[old];
    rlKept[at + 1u] = rlOldKept[old + 1u];
    return;
  }
  let last = lane == ${REAL_LIGHT_LIT_LANES - 1}u;
  if (task.todo == RL_BURIED) {
    if (last) {
      rlKept[at + 1u] = 0x80000000u;
    }
    return;
  }
  if (last && task.had > 0u && !task.remembers) {
    atomicAdd(&rlTally[${REAL_LIGHT_TALLY.more}u], 1u);
  }
  // Light arriving from all around, as what a surface facing n collects.
  let collect = array<f32, 10>(
    PI, 2.0943951, 2.0943951, 2.0943951,
    0.7853982, 0.7853982, 0.7853982, 0.7853982, 0.7853982,
    1.0
  );
  var mean = vec4f(0.0);
  var bright = 0.0;
  for (var other = li - lane; other < li - lane + lanes; other++) {
    for (var c = 0u; c < select(4u, 2u, last); c++) {
      let v = lane * 4u + c;
      mean[c] += rlSums[other][v] / f32(each) * select(collect[v / 3u], 1.0, task.onFloor);
    }
    bright += rlSums[other][0] + rlSums[other][1] + rlSums[other][2];
  }
  var had = f32(task.had);
  if (task.remembers) {
    // Light that has changed is not worth keeping: it would trail behind.
    let rg = unpack2x16float(rlOldKept[task.old]);
    let was = rg.x + rg.y + unpack2x16float(rlOldKept[task.old + 1u]).x;
    let now = bright / f32(each) * select(PI, 1.0, task.onFloor);
    let change = abs(now - was) / max(max(now, was), 1.0e-6);
    had *= 1.0 - smoothstep(${REAL_LIGHT_LIT_CHANGE[0]}, ${REAL_LIGHT_LIT_CHANGE[1]}, change);
  }
  let has = had + f32(each);
  let before = vec2u(
    select(rlKept[at], rlOldKept[old], task.remembers),
    select(rlKept[at + 1u], rlOldKept[old + 1u], task.remembers)
  );
  let share = had / has;
  rlKept[at] = rlBlend(mean.xy, before.x, share);
  rlKept[at + 1u] = select(rlBlend(mean.zw, before.y, share), rlHead(u32(has), task.moved), last);
}
fn rlBlend(now: vec2f, before: u32, share: f32) -> u32 {
  // What a cell holds that has no light yet is anybody's guess.
  let old = select(vec2f(0.0), unpack2x16float(before), share > 0.0);
  return pack2x16float(clamp(mix(now, old, share), vec2f(-6.0e4), vec2f(6.0e4)));
}

// --- reading the cells ----------------------------------------------------

// What a surface gets: light from all around, and how much of the sun and of
// each lamp it sees.
struct RealLightArrived {
  even: vec3f,
  shown: vec3f,
  // What a rough coat mirrors.
  soft: vec3f,
  weight: f32,
}
const RL_DARK = RealLightArrived(vec3f(0.0), vec3f(0.0), vec3f(0.0), 0.0);
fn rlHalf(at: u32, i: u32) -> f32 {
  return unpack2x16float(rlKept[at + (i >> 1u)])[i & 1u];
}
fn rlAdd(sum: ptr<function, RealLightArrived>, at: u32, w: f32, even: vec3f) {
  (*sum).even += max(even, vec3f(0.0)) * w;
  (*sum).shown += vec3f(rlHalf(at, 27u), unpack2x16float(rlKept[at + 14u])) * w;
  (*sum).weight += w;
}
fn rlMean(a: RealLightArrived) -> RealLightArrived {
  let s = 1.0 / max(a.weight, 1.0e-6);
  return RealLightArrived(a.even * s, a.shown * s, a.soft * s, a.weight);
}
// What the harmonics count for in the image of a coat this rough, mirrored
// from around r. They hold what a matte surface collects, and the coat blurs
// the finer ones more. It also leans from r toward its normal.
fn rlSoftMirror(n: vec3f, r: vec3f, a: f32) -> array<f32, 9> {
  let y = rlHarmonics(normalize(mix(n, r, (1.0 - a) * (sqrt(1.0 - a) + a))));
  let one = exp(-a * a) / 2.0943951;
  let two = exp(-4.0 * a * a) / 0.7853982;
  return array<f32, 9>(
    y[0] / PI, y[1] * one, y[2] * one, y[3] * one,
    y[4] * two, y[5] * two, y[6] * two, y[7] * two, y[8] * two
  );
}
// The light on a surface at p facing n, from the cells around q above it, and
// what its coat of roughness a, or none if that is 0, mirrors from around r.
fn rlArrived(q: vec3f, p: vec3f, n: vec3f, far: f32, r: vec3f, a: f32) -> RealLightArrived {
  var out = RL_DARK;
  let coat = rlSoftMirror(n, r, a);
  let l = rlLevelFor(q);
  let h = rl.levels[l].h;
  let step = rlStepAt(l, far);
  let y = rlHarmonics(n);
  for (var j = 0u; j < select(1u, 2u, step.y > 0.0); j++) {
    let k = u32(step.x) + j;
    let size = rlLitSide(k);
    let share = select(1.0 - step.y, step.y, j == 1u);
    let g = q / size - 0.5;
    let low = floor(g);
    let f = g - low;
    for (var i = 0; i < 8; i++) {
      let corner = vec3i(i & 1, (i >> 1u) & 1, i >> 2u);
      let c = vec3i(low) + corner;
      let slot = rlSlotOf(rlLitKey(k, c));
      if (slot < 0) {
        continue;
      }
      let at = u32(slot) * RL_WORDS;
      let head = rlKept[at + 15u];
      if (rlPathsIn(head) == 0u) {
        continue;
      }
      // Light gathered behind the surface's own plane is another side's.
      let x = (vec3f(c) + 0.5 + rlMovedIn(head)) * size;
      let ahead = smoothstep(-0.3, 0.3, dot(x - p, n) / h);
      let part = mix(1.0 - f, f, vec3f(corner));
      let w = share * part.x * part.y * part.z * max(ahead, 1.0e-3);
      var even = vec3f(0.0);
      var soft = vec3f(0.0);
      for (var h = 0u; h < 9u; h++) {
        let one = vec3f(rlHalf(at, h * 3u), rlHalf(at, h * 3u + 1u), rlHalf(at, h * 3u + 2u));
        even += one * y[h];
        soft += one * coat[h];
      }
      rlAdd(&out, at, w, even);
      out.soft += max(soft, vec3f(0.0)) * select(0.0, w, a > 0.0);
    }
  }
  return rlMean(out);
}
fn rlArrivedFloor(p: vec3f, far: f32) -> RealLightArrived {
  var out = RL_DARK;
  let step = rlStepAt(rlLevelFor(p), far);
  for (var j = 0u; j < select(1u, 2u, step.y > 0.0); j++) {
    let k = u32(step.x) + j;
    let share = select(1.0 - step.y, step.y, j == 1u);
    let g = p.xz / rlLitSide(k) - 0.5;
    let low = floor(g);
    let f = g - low;
    for (var i = 0; i < 4; i++) {
      let corner = vec2i(i & 1, i >> 1u);
      let slot = rlSlotOf(rlFloorKey(k, vec2i(low) + corner));
      if (slot < 0) {
        continue;
      }
      let at = u32(slot) * RL_WORDS;
      if (rlPathsIn(rlKept[at + 15u]) == 0u) {
        continue;
      }
      let part = mix(1.0 - f, f, vec2f(corner));
      rlAdd(
        &out, at, share * (part.x * part.y + 1.0e-5),
        vec3f(unpack2x16float(rlKept[at]), rlHalf(at, 2u))
      );
    }
  }
  return rlMean(out);
}

// How much of the way to the edge of a round light, seen from q along l and
// tan(half angle) wide, the shape leaves free around this ray: 0 where it just
// touches the ray, below that where it is in the way.
fn rlRoom(q: vec3f, l: vec3f, tMax: f32, wide: f32) -> f32 {
  let inv = rlInverse(l);
  var level = rlLevelAt(q);
  let climbing = level >= 0;
  var t = 0.0;
  if (level < 0) {
    let whole = rlSpan(0u, q, inv);
    t = max(whole.x, 0.0);
    if (min(whole.y, tMax) <= t) {
      return 1.0;
    }
    level = 0;
  }
  var clear = 1.0;
  var left = 160u;
  loop {
    let h = rl.levels[level].h;
    let end = min(rlSpan(u32(level), q, inv).y, tMax);
    while (t < end && left > 0u) {
      left--;
      let d = rlDistanceAt(u32(level), q + l * t);
      let solid = select(RL_SOLID, clamp(0.05 + 0.2 * t / h, 0.05, RL_SOLID), climbing);
      if (d < solid) {
        return -1.0;
      }
      // The first cells of a ray along a wall are close to it without being
      // in its shadow.
      if (t > 2.0 * h) {
        clear = min(clear, (d - solid) * h / max(wide * t, 1.0e-6));
      }
      t += max(0.95 * d, 0.35) * h;
    }
    if (level == 0 || end >= tMax || left == 0u) {
      break;
    }
    t = min(t, end);
    level--;
  }
  return clear;
}
// How much of the light that ray finds uncovered. Where the shape comes close
// to it that goes down to half, by way of a little over all of it: the edge
// one ray leaves in a soft shadow is a faint one, and no shadow grows by it.
fn rlClear(q: vec3f, l: vec3f, tMax: f32, wide: f32) -> f32 {
  let near = 1.0 - rlRoom(q, l, tMax, wide);
  return select(1.0 + near * near * (1.5 - 2.0 * near), 0.0, near > 1.0);
}
// How much of light i a point sees, by at most job.piece rays of its own: 0 is
// the sun, then come the lamps. Every pixel sends the same ones, and each
// camera position the next ones.
fn rlOwnShown(light: u32, q: vec3f, n: vec3f) -> f32 {
  var middle = rl.sunDir;
  var wide = sqrt(max(0.0, 1.0 - rl.sunCos * rl.sunCos)) / rl.sunCos;
  var b = rlBasis(rl.sunDir);
  if (light == 0u) {
    if (dot(n, rl.sunDir) <= -0.05) {
      return 0.0;
    }
  } else {
    let lamp = rl.lamps[(light - 1u) * 3u];
    middle = lamp.xyz - q;
    wide = lamp.w;
    b = rlBasis(rl.lamps[(light - 1u) * 3u + 1u].xyz);
  }
  // Each stands for its share of the light's face.
  let face = wide * sqrt(rl.weight / f32(job.piece));
  var sum = 0.0;
  for (var i = 0u; i < job.piece; i++) {
    let at = rl.passIndex * job.piece + i;
    let r = sqrt(rlSequence(0x3c6ef372u, at, 3242174889u)) * wide;
    let a = 2.0 * PI * rlSequence(0x9e3779b9u, at, 2447445414u);
    let to = middle + b[0] * (r * cos(a)) + b[1] * (r * sin(a));
    let far = max(length(to), 1.0e-6);
    sum += rlClear(q, to / far, select(far * 0.985, 1.0e9, light == 0u), face / far);
  }
  return sum / f32(job.piece);
}
// Whether one ray to the middle of light i finds what the cells around say of
// it. A shadow, or a spot of sun, can be smaller than they are.
fn rlBearsOut(light: u32, q: vec3f, n: vec3f, shown: f32) -> bool {
  var to = rl.sunDir;
  var wide = sqrt(max(0.0, 1.0 - rl.sunCos * rl.sunCos)) / rl.sunCos;
  if (light == 0u) {
    if (dot(n, rl.sunDir) <= 0.0) {
      return true;
    }
  } else {
    to = rl.lamps[(light - 1u) * 3u].xyz - q;
    wide = rl.lamps[(light - 1u) * 3u].w;
  }
  let far = max(length(to), 1.0e-6);
  let room = rlRoom(q, to / far, select(far * 0.985, 1.0e9, light == 0u), wide / far);
  return select((room < 0.0), (room > ${REAL_LIGHT_LIT_ROOM}), shown > 0.5);
}
// What a point gets that no lit cell is near: a few paths of its own.
fn rlAlone(q: vec3f, n: vec3f) -> vec3f {
  atomicAdd(&rlTally[${REAL_LIGHT_TALLY.alone}u], 1u);
  let b = rlBasis(n);
  var even = vec3f(0.0);
  for (var i = 0u; i < ${REAL_LIGHT_LIT_ALONE}u; i++) {
    rlRandomState = rlHash(i * 2654435761u + 77u);
    rlEvenCount = 0u;
    rlEvenAt = 0u;
    let u = rlSequence(0x51ed270bu, i, 3242174889u);
    let phi = 2.0 * PI * rlSequence(0xb5297a4du, i, 2447445414u);
    let l = b * vec3f(sqrt(u) * cos(phi), sqrt(u) * sin(phi), sqrt(max(0.0, 1.0 - u)));
    even += rlArriving(q, l, vec3f(1.0), 0u);
  }
  return even * (PI / f32(${REAL_LIGHT_LIT_ALONE}));
}
// With rays of its own, from just above it, a point's shadows are as sharp as
// the copy. Where all the cells around are in full light or in full shadow, one
// tells that so is the point.
fn rlSharpened(found: RealLightArrived, q: vec3f, near: vec3f, n: vec3f) -> RealLightArrived {
  var out = found;
  let alone = found.weight <= 1.0e-6;
  if (alone) {
    out.even = rlAlone(q, n);
    out.soft = out.even / PI;
  }
  let sunny = rl.sun.x + rl.sun.y + rl.sun.z > 0.0;
  for (var i = select(1u, 0u, sunny); i <= rl.lampCount; i++) {
    let shown = found.shown[i];
    let sure = !alone && abs(shown - 0.5) >= ${0.5 - REAL_LIGHT_LIT_SURE};
    if (!sure || !rlBearsOut(i, near, n, shown)) {
      out.shown[i] = rlOwnShown(i, near, n);
    }
  }
  return out;
}

// Straight from the sun and the lamps, as far as they show.
fn rlStraight(shown: vec3f, m: RealLightMaterial, p: vec3f, n: vec3f, v: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  if (shown.x > 0.0) {
    sum += rlReflect(m, n, v, rl.sunDir) * rl.sun * shown.x;
  }
  for (var i = 0u; i < rl.lampCount; i++) {
    let lamp = rl.lamps[i * 3u];
    let facing = rl.lamps[i * 3u + 1u].xyz;
    let b = rlBasis(facing);
    var one = vec3f(0.0);
    for (var k = 0; k < 4; k++) {
      let side = vec2f(vec2i((k & 1) * 2 - 1, (k & 2) - 1)) * 0.5 * lamp.w;
      let to = lamp.xyz + b[0] * side.x + b[1] * side.y - p;
      let d2 = max(dot(to, to), 1.0e-9);
      let l = to / sqrt(d2);
      let shed = dot(-l, facing);
      if (shed > 0.0 && dot(n, l) > 0.0) {
        one += rlReflect(m, n, v, l) * (shed / (PI * d2));
      }
    }
    sum += one * 0.25 * rl.lamps[i * 3u + 2u].xyz * shown[i + 1u];
  }
  return sum;
}
// How much of an even surrounding a coat mirrors: what rlReflect adds up to over
// all directions. A perfect mirror's facets send on what they do not send to and
// fro first; gain is a fit to what others gain at the edge.
fn rlCoatShare(m: RealLightMaterial, nv: f32) -> vec3f {
  let a = m.a;
  let y = min(nv, 1.0);
  let again = rlRebound(a, y);
  let edge = (1.0 - y) * (1.0 - y);
  let gain = 0.876 * edge * edge / (1.0 + a * (9.31 + 17.85 * a - 16.44 * y));
  return (m.f0 * (1.0 / (1.0 + again) - gain) + gain) * (1.0 + m.f0 * again);
}

// What a mirror of roughness a at q, itself t away, shows along l.
fn rlMirrorLight(q: vec3f, l: vec3f, t: f32, a: f32) -> vec3f {
  let far = rlMirror(q, l);
  if (far.kind == RL_OPEN) {
    return rlSky(l);
  }
  let n = far.land.n;
  let near = far.p + n * far.land.lift;
  let on = rlFarOff(a, t, distance(far.p, q));
  if (far.kind == RL_FLOOR) {
    let b = rlSharpened(rlArrivedFloor(far.p, on), near, near, n);
    let lit = far.land.m.color * (b.even / PI + rl.floorGlow);
    return mix(rl.horizon, lit + rlStraight(b.shown, far.land.m, far.p, n, -l), far.there);
  }
  let above = rlAbove(far.p, n, far.land.lift, -l);
  let b = rlSharpened(rlArrived(above.xyz, far.p, n, on, n, 0.0), above.xyz, near, n);
  let body = far.land.m.color * b.even / PI;
  return body * above.w + rlStraight(b.shown, far.land.m, far.p, n, -l);
}
// What a pixel shows of the surface it sees.
fn rlPixelLight(kind: u32, seen: RealLightSeen, rd: vec3f, t: f32) -> vec3f {
  let m = seen.m;
  let near = seen.p + seen.n * seen.lift;
  if (kind == RL_FLOOR) {
    let a = rlSharpened(rlArrivedFloor(seen.p, t), near, near, seen.n);
    return m.color * (a.even / PI + rl.floorGlow) + rlStraight(a.shown, m, seen.p, seen.n, -rd);
  }
  let above = rlAbove(seen.p, seen.n, seen.lift, -rd);
  let q = above.xyz;
  let soft = select(0.0, rlSoft(m), rlShiny(m));
  let a = rlSharpened(
    rlArrived(q, seen.p, seen.n, t, reflect(rd, seen.n), select(0.0, m.a, soft > 0.0)),
    q, near, seen.n
  );
  let straight = rlStraight(a.shown, m, seen.p, seen.n, -rd);
  let body = m.color * (1.0 - m.metal) * a.even / PI;
  if (!rlShiny(m)) {
    return straight + body * above.w;
  }
  let share = rlCoatShare(m, max(dot(seen.n, -rd), 1.0e-3));
  var light = a.soft;
  if (soft < 1.0) {
    light = mix(rlMirrorLight(q, rlMirrored(m, seen.n, rd), t, m.a), light, soft);
  }
  let coated = body * (1.0 - max(share.x, max(share.y, share.z))) + light * share;
  return straight + coated * above.w;
}

// Adds a camera position's light to what there is, at first whatever shows
// behind the shape. The last one leaves that alone and writes the picture out:
// half floats, then the side information.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightGather(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  let at = px.y * rl.raster.x + px.x;
  let g = rlPixels[at];
  let kind = g.w >> 30u;
  var light = rlLight[at].xyz;
  if (kind != RL_OPEN) {
    rlClose = false;
    let ray = rlCamera(px);
    let rd = ray.rd;
    let seen = rlSeen(g, ray);
    let t = bitcast<f32>(g.x);
    let shows = seen.coverage * rlThrough(t);
    light += rlPixelLight(kind, seen, rd, t) * shows * rl.weight;
  }
  if (rl.mist > 0.0) {
    light += rlMistOver(px) * rl.weight;
  }
  if ((job.flags & ${REAL_LIGHT_LIT_LAST}u) == 0u) {
    rlLight[at] = vec4f(light, 1.0);
  } else {
    let shows = clamp(light, vec3f(0.0), vec3f(6.0e4));
    rlOut[at * 2u] = pack2x16float(shows.xy);
    rlOut[at * 2u + 1u] = pack2x16float(vec2f(shows.z, 0.0));
    let side = rlSide[at];
    let sums = vec2f(vec2u(side.x & 0xffffu, side.x >> 16u)) * rl.weight;
    let mean = vec2u(sums + 0.5);
    rlOut[rl.raster.x * rl.raster.y * 2u + at] = mean.x | (mean.y << 16u) | (side.y << 24u);
  }
}
`;

/** The light in cells, the same for every shape but for how far out its copy
 * is solid. */
export const realLightLitWgsl = (leaps: boolean): string =>
  realLightWgsl(
    realLightCopyRaysWgsl(
      leaps ? REAL_LIGHT_SOLID_CELLS_LEAPING : REAL_LIGHT_SOLID_CELLS,
    ) + REAL_LIGHT_FAR_RAYS_WGSL,
  ) +
  LIT_WGSL +
  REAL_LIGHT_MIST_WGSL +
  realLightAirCellsWgsl(B.haze);
