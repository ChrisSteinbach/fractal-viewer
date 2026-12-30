/**
 * The WGSL of mist in real light: thin air that shows the light on its way.
 * `real-light.ts` holds its numbers and `real-light-mist-reference.ts` the
 * plain CPU version this is held to.
 *
 * WHAT IT IS. White, the same everywhere, and it keeps no light. What it takes
 * out of the picture behind it it sends elsewhere, and it sends the camera some
 * of all the light that passes. So a room that is evenly bright looks the same
 * with it as without. The light that reaches walls is not weakened either: the
 * mist gives back about as much as it takes.
 *
 * THREE KINDS OF LIGHT show in it. The sun and the lamps make shafts and halos:
 * a shadow ray from a place on the camera ray says whether they get there. What
 * comes from the sky and from lit walls is soft, and is read from LIT CELLS of
 * the air (`real-light-cells.ts`), so mist in a shaded corner is as bright as
 * what is around it.
 *
 * EVENLY SPREAD PLACES. Every pixel looks at a few places on its ray. Each of a
 * block of 4 x 4 takes others, and so does each camera position, and together
 * they are evenly spread. A pixel reads the places of those around it as well:
 * any 4 x 4 of them hold the whole set, so there is no grain.
 */
import {
  REAL_LIGHT_AIR_AWAY,
  REAL_LIGHT_AIR_NEAR,
  REAL_LIGHT_MIST_AHEAD,
  REAL_LIGHT_MIST_LAMP,
} from "./real-light";
import { REAL_LIGHT_EXACT_PATHS_WGSL } from "./real-light-gpu-paths";
import { REAL_LIGHT_TILE } from "./real-light-gpu";

/** Places on the ray of a pixel in a moving view, and for each camera position
 * of a clip's picture. */
export const REAL_LIGHT_MIST_PLACES = 4;
/** The same for a finished picture, which has more camera positions. */
export const REAL_LIGHT_MIST_PLACES_STILL = 2;
/** Rays are about as long where the mist takes shares of the picture that are
 * at most this far apart. */
export const REAL_LIGHT_MIST_LIKE = 0.1;
/** Places that say how bright a lamp makes a way. They are closer together
 * toward its ends, where the light changes most for each degree a lamp sees it
 * under: evenly spread ones made halos up to 15% too dim. */
export const REAL_LIGHT_MIST_GLOWS = 12;
/** The step of the ladder of the largest cells of the air. */
export const REAL_LIGHT_AIR_LARGEST = 24;

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The light of the mist. It asks `rlAirLight` what comes from all around. */
export const REAL_LIGHT_MIST_WGSL = /* wgsl */ `
const RL_AHEAD = ${f(REAL_LIGHT_MIST_AHEAD)};
// The share of the light along l that mist sends toward the camera, for each
// unit of solid angle, c being the cosine between l and the camera ray.
fn rlPhase(c: f32) -> f32 {
  let s = 1.0 + RL_AHEAD * RL_AHEAD - 2.0 * RL_AHEAD * c;
  return (1.0 - RL_AHEAD * RL_AHEAD) / (4.0 * PI * s * sqrt(s));
}

// The way of a camera ray through the mist: up to what it sees, and where that
// is not all there, on behind it.
struct RealLightWay {
  ro: vec3f,
  rd: vec3f,
  near: f32,
  // How much of what is behind shows.
  open: f32,
  // How much of the picture the mist takes the place of: up to what the ray
  // sees, and altogether.
  first: f32,
  whole: f32,
}
fn rlWayOf(px: vec2u) -> RealLightWay {
  let g = rlPixels[px.y * rl.raster.x + px.x];
  var near = rl.mistEnd;
  var open = 0.0;
  if (g.w >> 30u != RL_OPEN) {
    near = min(bitcast<f32>(g.x), rl.mistEnd);
    open = 1.0 - unpack4x8unorm(g.z).w;
  }
  let first = 1.0 - rlThrough(near);
  let whole = first + open * (rlThrough(near) - rlThrough(rl.mistEnd));
  let ray = rlCamera(px);
  return RealLightWay(ray.ro, ray.rd, near, open, first, whole);
}
// How much that is up to t.
fn rlTook(w: RealLightWay, t: f32) -> f32 {
  let behind = w.open * max(rlThrough(w.near) - rlThrough(t), 0.0);
  return 1.0 - rlThrough(min(t, w.near)) + behind;
}
// Up to where it is this much.
fn rlWhere(w: RealLightWay, took: f32) -> f32 {
  let behind = (took - w.first) / max(w.open, 1.0e-6);
  let left = 1.0 - select(took, w.first + behind, took > w.first);
  return clamp(-log(max(left, 1.0e-30)) / rl.mist, 0.0, rl.mistEnd);
}
fn rlWayEnd(w: RealLightWay) -> f32 {
  return select(w.near, rl.mistEnd, w.open > 0.0);
}

// The part of a way that the shape can shade from the sun, as what the mist
// takes up to its start and its end: inside the tube of shadow behind the ball
// around it.
fn rlShaded(w: RealLightWay) -> vec2f {
  let level = rl.levels[0];
  let size = level.dim * level.h;
  let r = 0.5 * length(size);
  let eye = w.ro - level.lo - 0.5 * size;
  let up = dot(w.rd, rl.sunDir);
  let high = dot(eye, rl.sunDir);
  let a = w.rd - rl.sunDir * up;
  let b = eye - rl.sunDir * high;
  let aa = dot(a, a);
  let ab = dot(a, b);
  let room = r * r - dot(b, b);
  var span = vec2f(0.0, rlWayEnd(w));
  if (aa > 1.0e-8) {
    let half = ab * ab + aa * room;
    if (half <= 0.0) {
      return vec2f(0.0);
    }
    span.x = max(span.x, (-ab - sqrt(half)) / aa);
    span.y = min(span.y, (-ab + sqrt(half)) / aa);
  } else if (room <= 0.0) {
    return vec2f(0.0);
  }
  // Nothing shades what is on its sunny side.
  if (abs(up) > 1.0e-6) {
    let leaves = (r - high) / up;
    span = select(vec2f(max(span.x, leaves), span.y), vec2f(span.x, min(span.y, leaves)), up > 0.0);
  } else if (high > r) {
    return vec2f(0.0);
  }
  if (span.y <= span.x) {
    return vec2f(0.0);
  }
  return vec2f(rlTook(w, span.x), rlTook(w, span.y));
}

// How a lamp lies to a way: where the way comes closest to it and how close,
// and the angles between which the lamp sees it. Places evenly spread over
// those are close together where the lamp is bright.
fn rlPassing(i: u32, w: RealLightWay) -> vec4f {
  let lamp = rl.lamps[i * 3u];
  let to = lamp.xyz - w.ro;
  let at = dot(to, w.rd);
  let off = to - w.rd * at;
  let soft = ${f(REAL_LIGHT_MIST_LAMP)} * lamp.w;
  let gap = sqrt(dot(off, off) + soft * soft);
  return vec4f(at, gap, atan(-at / gap), atan((rlWayEnd(w) - at) / gap));
}
fn rlPassingAt(lamp: vec4f, w: RealLightWay, u: f32) -> f32 {
  return clamp(lamp.x + lamp.y * tan(mix(lamp.z, lamp.w, u)), 0.0, rlWayEnd(w));
}
// What a lamp makes of the mist at t, for each unit of its angle and its gap.
fn rlGlow(i: u32, w: RealLightWay, t: f32) -> f32 {
  let lamp = rl.lamps[i * 3u];
  let to = lamp.xyz - w.ro - w.rd * t;
  let soft = ${f(REAL_LIGHT_MIST_LAMP)} * lamp.w;
  let l = to / sqrt(dot(to, to) + soft * soft);
  let shed = max(-dot(l, rl.lamps[i * 3u + 1u].xyz), 0.0);
  let left = rlThrough(t) * select(1.0, w.open, t > w.near);
  return left * shed / PI * rlPhase(dot(l, w.rd));
}

// What the mist on a way catches.
struct RealLightCaught {
  // The mean light from all around, over its places that have any.
  around: vec3f,
  places: f32,
  // Of the sun or of each lamp, as no scene has both: what gets there, and what
  // would if nothing were in between.
  came: vec2f,
  could: vec2f,
}
fn rlViews() -> u32 {
  return max(u32(round(1.0 / rl.weight)), 1u);
}
// The number of a pixel's place in the order of all those of a block of 4 x 4
// pixels from all camera positions. Each camera position hands the 16 parts of
// a stretch to other pixels, so in the end every pixel has had them all.
fn rlRank(px: vec2u, s: u32) -> u32 {
  let at = px + vec2u(rl.imageOffset);
  let x = at.x ^ at.y;
  let turn = ((x & 1u) << 3u) | ((at.y & 1u) << 2u) | (x & 2u) | ((at.y >> 1u) & 1u);
  let other = turn ^ (reverseBits(rl.passIndex & 15u) >> 28u);
  return (s * 16u + other) * rlViews() + rl.passIndex;
}
fn rlSpread(rank: u32, n: u32) -> f32 {
  return (f32(rank) + 0.5) / f32(16u * n * rlViews());
}
// n places on the way of this pixel.
fn rlCatch(px: vec2u, w: RealLightWay, n: u32) -> RealLightCaught {
  var out = RealLightCaught(vec3f(0.0), 0.0, vec2f(0.0), vec2f(0.0));
  let sunny = rl.sun.x + rl.sun.y + rl.sun.z > 0.0;
  var shaded = vec2f(0.0);
  if (sunny) {
    shaded = rlShaded(w);
  }
  let part = shaded.y - shaded.x;
  for (var s = 0u; s < n; s++) {
    let rank = rlRank(px, s);
    let u = rlSpread(rank, n);
    let t = rlWhere(w, u * w.whole);
    let air = rlAirLight(w.ro + w.rd * t, w.rd, t, rank);
    out.around += air.xyz * air.w;
    out.places += air.w;
    let across = rlSequence(0x3c6ef372u, rank, 3242174889u);
    let around = 2.0 * PI * rlSequence(0x9e3779b9u, rank, 2447445414u);
    if (part > 0.0) {
      let p = w.ro + w.rd * rlWhere(w, mix(shaded.x, shaded.y, u));
      let c = mix(rl.sunCos, 1.0, across);
      let r = sqrt(max(0.0, 1.0 - c * c));
      let l = normalize(rlBasis(rl.sunDir) * vec3f(r * cos(around), r * sin(around), c));
      out.could.x += part;
      out.came.x += select(0.0, part, rlTrace(p, l, 1.0e9).t < 0.0);
    }
    for (var i = 0u; i < rl.lampCount; i++) {
      let place = rlPassingAt(rlPassing(i, w), w, u);
      let glow = rlGlow(i, w, place);
      if (glow > 0.0) {
        let lamp = rl.lamps[i * 3u];
        let b = rlBasis(rl.lamps[i * 3u + 1u].xyz);
        let r = sqrt(across) * lamp.w;
        let p = w.ro + w.rd * place;
        let to = lamp.xyz + b[0] * (r * cos(around)) + b[1] * (r * sin(around)) - p;
        let far = max(length(to), 1.0e-6);
        out.could[i] += glow;
        out.came[i] += select(0.0, glow, rlTrace(p, to / far, far * 0.985).t < 0.0);
      }
    }
  }
  out.around /= max(out.places, 1.0);
  out.came /= f32(n);
  out.could /= f32(n);
  return out;
}

// The light a camera gets from the mist on a way.
fn rlMistLight(w: RealLightWay, around: vec3f, came: vec2f) -> vec3f {
  var sum = around * w.whole;
  if (rl.sun.x + rl.sun.y + rl.sun.z > 0.0) {
    let shaded = rlShaded(w);
    let lit = w.whole - (shaded.y - shaded.x) + came.x;
    sum += rl.sun * (rlPhase(dot(w.rd, rl.sunDir)) * lit);
  }
  for (var i = 0u; i < rl.lampCount; i++) {
    let lamp = rlPassing(i, w);
    sum += rl.lamps[i * 3u + 2u].xyz * (came[i] * rl.mist * (lamp.w - lamp.z) / lamp.y);
  }
  return sum;
}
`;

/** The light that comes to the air from all around, by one path, and the pass
 * that goes with it: every pixel keeps to its own places. The cells are judged
 * against this. */
export const REAL_LIGHT_AIR_PATHS_WGSL = /* wgsl */ `
var<private> rlMistPixel: u32;
fn rlAirLight(p: vec3f, rd: vec3f, t: f32, rank: u32) -> vec4f {
  rlRandomState = rlHash(rlMistPixel ^ rlHash(rank * 2654435761u + 77u));
  rlEvenCount = 0u;
  rlEvenAt = 0u;
  // As often each way as the mist sends light on from there.
  let g = RL_AHEAD;
  let q = (1.0 - g * g) / (1.0 - g + 2.0 * g * rlRandom());
  let c = clamp((1.0 + g * g - q * q) / (2.0 * g), -1.0, 1.0);
  let s = sqrt(1.0 - c * c);
  let a = 2.0 * PI * rlRandom();
  let l = normalize(rlBasis(rd) * vec3f(s * cos(a), s * sin(a), c));
  return vec4f(rlArriving(p, l, vec3f(1.0), 0u), 1.0);
}

// Adds the mist of one camera position to the picture, from job.steps places a
// pixel.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightMist(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  rlBegin(li);
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  rlClose = false;
  let whole = vec2u(vec2f(px) + rl.imageOffset);
  rlMistPixel = whole.y * u32(rl.imageExtent.x) + whole.x;
  let w = rlWayOf(px);
  let caught = rlCatch(px, w, job.steps);
  let light = rlMistLight(w, caught.around, caught.came);
  rlLight[px.y * rl.raster.x + px.x] += vec4f(light, 0.0) * rl.weight;
}
`;

/** Mist in exact light; goes behind a shape library. */
export const REAL_LIGHT_EXACT_MIST_WGSL =
  REAL_LIGHT_EXACT_PATHS_WGSL +
  REAL_LIGHT_MIST_WGSL +
  REAL_LIGHT_AIR_PATHS_WGSL;

/** The same from lit cells of the air, behind the text of those: which ones,
 * asking for them, and reading them. And the passes that go with them, where a
 * pixel reads what those around it have caught as well. */
export const realLightAirCellsWgsl = (haze: number): string => /* wgsl */ `
@group(1) @binding(${haze}) var<storage, read_write> rlHaze: array<vec4u>;

// The step of the ladder for a cell of the air at p, t from the camera, and how
// many of its neighbors take the next larger one. Behind little mist they need
// not be small, nor far from the shape.
fn rlAirStep(p: vec3f, t: f32) -> vec2f {
  let level = rl.levels[0];
  let half = 0.5 * level.dim * level.h;
  let away = length(max(abs(p - level.lo - half) - half, vec3f(0.0)));
  let size = max(
    rl.airWide * max(t, ${f(REAL_LIGHT_AIR_NEAR)} / rl.mist),
    ${f(REAL_LIGHT_AIR_AWAY)} * away
  );
  let least = ceil(log2(max(rl.levels[rlLevelFor(p)].h / rl.radius, 1.0e-9)) + RL_LADDER - 0.01);
  let x = clamp(log2(size / rl.radius) + RL_LADDER, max(least, 0.0), ${f(REAL_LIGHT_AIR_LARGEST)});
  return vec2f(floor(x), smoothstep(RL_FADE, 1.0, fract(x)));
}
// The key of the cell that this place reads: each of the eight around p as
// often as it counts there.
fn rlAirKey(p: vec3f, t: f32, rank: u32) -> u32 {
  let step = rlAirStep(p, t);
  let larger = rlSequence(0x7f4a7c15u, rank, 2360945575u) < step.y;
  let k = u32(step.x) + select(0u, 1u, larger);
  let pick = vec3f(
    rlSequence(0x51ed270bu, rank, 3518319155u),
    rlSequence(0xb5297a4du, rank, 2882110345u),
    rlSequence(0x68e31da4u, rank, 2654435769u)
  );
  return rlLitKey(k, vec3i(floor(p / rlLitSide(k) - 0.5 + pick)));
}
// What the light a cell keeps makes of the mist, seen along rd.
fn rlAirOf(at: u32, rd: vec3f) -> vec3f {
  let y = rlHarmonics(rd);
  let one = RL_AHEAD / 2.0943951;
  let two = RL_AHEAD * RL_AHEAD / 0.7853982;
  let fold = array<f32, 9>(1.0 / PI, one, one, one, two, two, two, two, two);
  var sum = vec3f(0.0);
  for (var h = 0u; h < 9u; h++) {
    let part = vec3f(rlHalf(at, h * 3u), rlHalf(at, h * 3u + 1u), rlHalf(at, h * 3u + 2u));
    sum += part * (fold[h] * y[h]);
  }
  return max(sum, vec3f(0.0));
}
fn rlAirLight(p: vec3f, rd: vec3f, t: f32, rank: u32) -> vec4f {
  let slot = rlSlotOf(rlAirKey(p, t, rank));
  if (slot < 0) {
    return vec4f(0.0);
  }
  let at = u32(slot) * RL_WORDS;
  if (rlPathsIn(rlKept[at + 15u]) == 0u) {
    return vec4f(0.0);
  }
  return vec4f(rlAirOf(at, rd), 1.0);
}
// The cells of the air that n places on this pixel's ray read.
fn rlAskAir(px: vec2u, n: u32) {
  let w = rlWayOf(px);
  for (var s = 0u; s < n; s++) {
    let rank = rlRank(px, s);
    let t = rlWhere(w, rlSpread(rank, n) * w.whole);
    rlClaim(rlAirKey(w.ro + w.rd * t, t, rank));
  }
}

// What the mist on each pixel's ray catches, from job.steps places, for the
// pixels around to read as well.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightHaze(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  rlClose = false;
  let w = rlWayOf(px);
  let caught = rlCatch(px, w, job.steps);
  let around = min(caught.around, vec3f(6.0e4));
  rlHaze[px.y * rl.raster.x + px.x] = vec4u(
    pack2x16float(around.xy),
    pack2x16float(vec2f(around.z, select(-max(w.whole, 1.0e-6), w.whole, caught.places > 0.0))),
    pack2x16float(vec2f(caught.came.x, caught.could.x)),
    pack2x16float(vec2f(caught.came.y, caught.could.y))
  );
}

// The light of the mist in front of a pixel, from the 4 x 4 around it. Only the
// share of the light that gets there is theirs, and only that of rays about as
// long. How much mist there is and how bright each lamp makes it is worked out
// for the pixel itself, so its edges stay sharp.
fn rlMistOver(px: vec2u) -> vec3f {
  let w = rlWayOf(px);
  let most = vec2i(rl.raster) - 1;
  let low = clamp(vec2i(px) - 1, vec2i(0), max(most - 3, vec2i(0)));
  var around = vec4f(0.0);
  var came = vec2f(0.0);
  var could = vec2f(0.0);
  for (var i = 0; i < 16; i++) {
    let q = min(low + vec2i(i & 3, i >> 2u), most);
    let haze = rlHaze[u32(q.y) * rl.raster.x + u32(q.x)];
    // Below zero it says that no cell was there to read.
    let rest = unpack2x16float(haze.y);
    let near = max(1.0 - abs(abs(rest.y) - w.whole) / ${f(REAL_LIGHT_MIST_LIKE)}, 0.0);
    if (rest.y >= 0.0) {
      around += vec4f(unpack2x16float(haze.x), rest.x, 1.0) * near;
    }
    let one = unpack2x16float(haze.z);
    let two = unpack2x16float(haze.w);
    came += vec2f(one.x, two.x) * near;
    could += vec2f(one.y, two.y) * near;
  }
  let shown = select(vec2f(1.0), came / max(could, vec2f(1.0e-9)), could > vec2f(1.0e-9));
  var own = vec2f(0.0);
  if (rl.sun.x + rl.sun.y + rl.sun.z > 0.0) {
    let shaded = rlShaded(w);
    own.x = shaded.y - shaded.x;
  }
  let glows = ${f(REAL_LIGHT_MIST_GLOWS)};
  for (var i = 0u; i < rl.lampCount; i++) {
    let lamp = rlPassing(i, w);
    for (var s = 0.5; s < glows; s += 1.0) {
      let a = 2.0 * PI * s / glows;
      let place = rlPassingAt(lamp, w, (a - sin(a)) / (2.0 * PI));
      own[i] += rlGlow(i, w, place) * (1.0 - cos(a)) / glows;
    }
  }
  return rlMistLight(w, around.xyz / max(around.w, 1.0e-6), own * shown);
}
// Adds the mist of one camera position to a finished picture.
@compute @workgroup_size(${REAL_LIGHT_TILE}, ${REAL_LIGHT_TILE})
fn realLightMistOver(
  @builtin(workgroup_id) wid: vec3u,
  @builtin(local_invocation_id) lid: vec3u,
) {
  let px = rlPixelOf(wid.x, lid.xy);
  if (any(px >= rl.raster)) {
    return;
  }
  rlLight[px.y * rl.raster.x + px.x] += vec4f(rlMistOver(px), 0.0) * rl.weight;
}
`;
