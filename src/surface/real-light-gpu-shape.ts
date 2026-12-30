/**
 * Real light's passes that ask the exact shape: the scan, the copy, the camera
 * rays and the color they land on. They go behind a scene's own distance
 * library (`surfaceDeKernelWgsl` with `realLight`), and begin with what every
 * pass that works on a picture begins with.
 */
import {
  REAL_LIGHT_METAL_SHINE,
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_SCAN_REACH_CELLS,
  REAL_LIGHT_SEED_CELLS,
  REAL_LIGHT_SMOOTHEST,
  REAL_LIGHT_TAP_CELLS,
} from "./real-light";
import {
  REAL_LIGHT_BINDING,
  REAL_LIGHT_TILE,
  REAL_LIGHT_BLOCK,
  REAL_LIGHT_FLOOR_RAYS,
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_JOB_MOVING,
  REAL_LIGHT_TALLY,
  REAL_LIGHT_VIEW_QUERIES,
  REAL_LIGHT_LARGE_ASKS,
  LEVEL_WGSL,
  MAKE_WGSL,
} from "./real-light-gpu";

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
