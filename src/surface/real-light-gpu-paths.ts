/**
 * The light itself: paths through the copy, and reading what the camera saw.
 *
 * TWO MORE LIGHTS ask the shape itself. An escape-time shape is cheap enough
 * to be asked where a ray sets out ({@link REAL_LIGHT_CLOSE_PATHS_WGSL}), and
 * {@link REAL_LIGHT_EXACT_PATHS_WGSL} never uses the copy but to cross empty
 * space: the reference the others are judged against.
 */
import {
  REAL_LIGHT_CLOSE_CELLS,
  REAL_LIGHT_CLOSE_POINTS,
  REAL_LIGHT_CLOSE_QUERIES,
  REAL_LIGHT_FAR_METAL,
  REAL_LIGHT_GRAIN,
  REAL_LIGHT_LIFT_CELLS,
  REAL_LIGHT_METAL_BOUNCES,
  REAL_LIGHT_RELIFT_CELLS,
  REAL_LIGHT_SOLID_CELLS,
  REAL_LIGHT_SOLID_CELLS_LEAPING,
  REAL_LIGHT_TOUCH_CELLS,
} from "./real-light";
import { REAL_LIGHT_BINDING, REAL_LIGHT_TILE } from "./real-light-gpu";
import { REAL_LIGHT_PICTURE_WGSL } from "./real-light-gpu-shape";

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
