/**
 * The visible inclusion in Sealed. Binary voxel faces and hard w cutoffs
 * reveal the grid under magnification and flicker in a turn. A site instead
 * keeps four bits of the strongest compact point footprint. Both the
 * footprint and the slice weight vanish continuously at the edge, so the
 * maximum is independent of point order. A focused grid retains a complete
 * lower-resolution copy for rays refracted out of the field of view.
 */
import {
  glassProjection,
  projectGlassPoint,
  type GlassCloud,
  type GlassGrid,
  type GlassPose,
} from "./glass";
import {
  glassAdvance,
  glassEnvironment,
  glassLighting,
  glassSample,
  glassUnit,
} from "./glass-optics";
import type { GlassCamera, GlassRoom } from "./glass-optics";
import type { Vec3, Vec4 } from "../shape/vec";
import { clamp } from "../shape/vec";

export const GLASS_FOCUS_LIMIT = 8;
export const GLASS_FOCUS_START = 2.4;
const CORE_LEVEL = 0.12;
const CORE_SLICING = 0.012;
const CORE_BLEND_CELLS = 64;

function focusFactor(zoom: number): number {
  // Leave room for rays that bend away from the straight camera frustum.
  return Math.min(zoom, GLASS_FOCUS_LIMIT) / GLASS_FOCUS_START;
}

export function glassCoreZoom(
  extent: number,
  target: Vec3,
  camera: GlassCamera,
): number {
  return (
    (1.025 * extent) /
    Math.max(
      Math.hypot(...glassAdvance(target, camera.eye, -1)) * camera.tanHalfFov,
      1e-8,
    )
  );
}

export interface GlassCore {
  size: number;
  lo: Vec3;
  h: number;
  slice: number;
  eps: number;
  /** A non-zero size enables a second volume in the same packed buffer. */
  globalSize: number;
  words: number;
}

export function glassCore(
  grid: GlassGrid,
  size: number,
  target: Vec3,
  zoom: number,
  preview = false,
): GlassCore {
  const scale = 1.025 * grid.extent;
  const focus = !preview && zoom > GLASS_FOCUS_START ? focusFactor(zoom) : 1;
  const half = scale / focus;
  const lo = grid.center.map(
    (v, k) => clamp(target[k], v - scale + half, v + scale - half) - half,
  ) as Vec3;
  const globalSize = focus > 1 ? Math.floor((size * 2) / 3) : 0;
  const h = (2 * half) / (size - 1);
  return {
    size,
    lo,
    h,
    slice: grid.slice,
    eps: (CORE_SLICING * grid.radius) / Math.sqrt(focus),
    globalSize,
    words: Math.ceil((size ** 3 + globalSize ** 3) / 8),
  };
}

/** Place the fine grid around the visible part of the attractor. The orbit
 * target can be deep inside the object, behind the surface the camera sees. */
export function glassFocusPoint(
  grid: GlassGrid,
  cloud: GlassCloud,
  pose: GlassPose | null,
  camera: GlassCamera,
  zoom: number,
): Vec3 {
  const { eye, forward, right, up, tanHalfFov } = camera;
  const { positions, visible, w } = cloud;
  const rows = pose && glassProjection(pose);
  const depths: number[] = [];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let j = 0; j < (visible?.length ?? positions.length / 3); j++) {
    const i = visible?.[j] ?? j;
    const x = positions[3 * i],
      y = positions[3 * i + 1],
      z = positions[3 * i + 2];
    const p: Vec4 = rows
      ? projectGlassPoint(rows, x, y, z, w?.[i] ?? 0)
      : [x, y, z, 0];
    if (Math.abs(p[3] - grid.slice) >= CORE_SLICING * grid.radius) continue;
    if (
      Math.hypot(
        p[0] - grid.center[0],
        p[1] - grid.center[1],
        p[2] - grid.center[2],
        p[3] - grid.centerW,
      ) > grid.extent
    )
      continue;
    const v: Vec3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    const depth = dot(v, forward);
    if (depth <= 0) continue;
    const half = depth * tanHalfFov;
    if (Math.max(Math.abs(dot(v, right)), Math.abs(dot(v, up))) < half)
      depths.push(depth);
  }
  if (!depths.length) return camera.target ?? grid.center;
  depths.sort((a, b) => a - b);
  const front = depths[Math.floor(depths.length * 0.1)];
  const pad = (0.22 * grid.extent) / focusFactor(zoom);
  return glassAdvance(eye, forward, front + pad);
}

function coreLayer(grid: GlassGrid, core: GlassCore, outer: boolean) {
  const size = outer ? core.globalSize : core.size;
  const half = grid.extent * 1.025;
  return {
    size,
    lo: outer ? (grid.center.map((x) => x - half) as Vec3) : core.lo,
    h: outer ? (2 * half) / (size - 1) : core.h,
    offset: outer ? core.size ** 3 : 0,
  };
}

export function depositCore(
  grid: GlassGrid,
  core: GlassCore,
  cells: Uint32Array,
  p: Vec4,
): void {
  const dw = (p[3] - core.slice) / core.eps;
  if (Math.abs(dw) >= 1) return;
  if (
    Math.hypot(
      p[0] - grid.center[0],
      p[1] - grid.center[1],
      p[2] - grid.center[2],
      p[3] - grid.centerW,
    ) > grid.extent
  )
    return;
  for (let layer = 0; layer <= (core.globalSize ? 1 : 0); ++layer) {
    const { size, lo, h, offset } = coreLayer(grid, core, layer === 1);
    const x = (p[0] - lo[0]) / h,
      y = (p[1] - lo[1]) / h,
      z = (p[2] - lo[2]) / h;
    if (Math.min(x, y, z) < 0 || Math.max(x, y, z) >= size - 1) continue;
    for (let q = 0; q < 8; q++) {
      const i = Math.floor(x) + (q & 1),
        j = Math.floor(y) + ((q >> 1) & 1),
        k = Math.floor(z) + (q >> 2);
      const weight =
        (1 - dw * dw) *
        Math.max(0, 1 - (x - i) ** 2 - (y - j) ** 2 - (z - k) ** 2);
      const value = Math.round(weight * 15);
      const index = offset + (k * size + j) * size + i;
      const shift = (index & 7) * 4,
        word = index >>> 3;
      const old = (cells[word] >>> shift) & 15;
      if (value > old) cells[word] += (value - old) << shift;
    }
  }
}

export function glassDensity(
  grid: GlassGrid,
  core: GlassCore,
  cells: Uint32Array,
  p: Vec3,
): number {
  const sample = (outer: boolean) => {
    const { size, lo, h, offset } = coreLayer(grid, core, outer);
    const x = (p[0] - lo[0]) / h,
      y = (p[1] - lo[1]) / h,
      z = (p[2] - lo[2]) / h;
    if (Math.min(x, y, z) < 0 || Math.max(x, y, z) >= size - 1) return 0;
    let v = 0;
    for (let q = 0; q < 8; q++) {
      const i = Math.floor(x) + (q & 1),
        j = Math.floor(y) + ((q >> 1) & 1),
        k = Math.floor(z) + (q >> 2);
      const index = offset + (k * size + j) * size + i;
      const raw = (cells[index >>> 3] >>> ((index & 7) * 4)) & 15;
      v +=
        raw *
        (1 - Math.abs(x - i)) *
        (1 - Math.abs(y - j)) *
        (1 - Math.abs(z - k));
    }
    return v / 15;
  };
  if (!core.globalSize) return sample(false);
  const g = p.map((v, i) => (v - core.lo[i]) / core.h);
  const edge = Math.min(Math.min(...g), core.size - 1 - Math.max(...g));
  const x = clamp(edge / Math.min(CORE_BLEND_CELLS, core.size / 6), 0, 1);
  const f = x * x * (3 - 2 * x);
  return (1 - f) * sample(true) + f * sample(false);
}

export function glassCoreHit(
  grid: GlassGrid,
  core: GlassCore,
  cells: Uint32Array,
  raw: Float32Array,
  o: Vec3,
  r: Vec3,
  limit: number,
): { t: number; normal: Vec3 } | null {
  const density = (p: Vec3) => glassDensity(grid, core, cells, p);
  let t = 0,
    prev = 0;
  for (let i = 0; i < 4096 && t < limit; i++) {
    const p = glassAdvance(o, r, t);
    const d =
      glassSample(grid, raw, p) +
      grid.coat -
      Math.sqrt(grid.h * (grid.h + 2 * grid.coat));
    if (d > grid.h) {
      prev = t;
      t += d * 0.75;
      continue;
    }
    if (density(p) >= CORE_LEVEL) {
      let a = prev,
        b = t;
      for (let j = 0; j < 5; j++) {
        const m = (a + b) / 2;
        if (density(glassAdvance(o, r, m)) >= CORE_LEVEL) b = m;
        else a = m;
      }
      const hit = glassAdvance(o, r, b);
      const n: Vec3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const u: Vec3 = [0, 0, 0];
        u[k] = core.h;
        for (const s of [0.65, 1.35, 2.1])
          n[k] +=
            density(glassAdvance(hit, u, -s)) -
            density(glassAdvance(hit, u, s));
      }
      return {
        t: b,
        normal: Math.hypot(...n) < 0.001 ? [-r[0], -r[1], -r[2]] : glassUnit(n),
      };
    }
    prev = t;
    const coarse = core.globalSize && coreLayer(grid, core, true).h;
    let step = core.h;
    if (coarse) {
      const gap = Math.max(
        ...p.map((v, k) =>
          Math.max(core.lo[k] - v, v - core.lo[k] - core.h * (core.size - 1)),
        ),
      );
      step = clamp(gap, core.h, coarse);
    }
    t += 0.55 * step;
  }
  return null;
}

export function glassCoreColor(
  grid: GlassGrid,
  raw: Float32Array,
  p: Vec3,
  n: Vec3,
  room: Pick<GlassRoom, "light" | "background">,
): Vec3 {
  const { direction, ambient, environment } = glassLighting(room);
  const distance = (v: Vec3) => glassSample(grid, raw, v) + grid.coat;
  let occ = 0,
    weight = 1,
    total = 0;
  for (let i = 1; i <= 4; i++) {
    const h = 0.035 * grid.radius * i;
    occ += weight * clamp((h - distance(glassAdvance(p, n, h))) / h, 0, 1);
    total += weight;
    weight *= 0.6;
  }
  const ao = clamp(1 - (0.85 * occ) / total, 0, 1);
  let shadow = 1,
    t = 0.02 * grid.radius;
  for (let i = 0; i < 24; i++) {
    const q = glassAdvance(p, direction, t);
    const d = distance(glassAdvance(q, n, 0.012 * grid.radius));
    shadow = Math.min(shadow, (10 * Math.max(d - 0.3 * grid.h, 0)) / t);
    if (
      shadow < 0.03 ||
      Math.hypot(...glassAdvance(q, grid.center, -1)) > grid.bound
    )
      break;
    t += Math.max(d, 0.01 * grid.radius);
  }
  const sun =
    Math.max(
      0,
      n.reduce((d, x, k) => d + x * direction[k], 0),
    ) * shadow;
  const { bottom, top } = room.background;
  const up = n[1] * 0.5 + 0.5;
  const hue = glassEnvironment(
    bottom.map((b, k) => b + (top[k] - b) * up),
    environment,
  );
  // The studio's two lights, in the scene's proportion.
  const from = [ambient / 0.25, (1 - ambient) / 0.75];
  return [0, 1, 2].map(
    (k) =>
      glassSample(grid, raw, p, k) ** 2.2 *
      ([0.3, 0.32, 0.36][k] * from[0] * ao +
        [1.15, 1.12, 1.05][k] * from[1] * sun) *
      hue[k],
  ) as Vec3;
}

/** The grid descriptor is owned here so the two layers cannot drift
 * between the splat and the tracer. */
const LAYER = /* wgsl */ `
struct CoreLayer { lo: vec3f, h: f32, size: u32, offset: u32 }
fn coreLayer(outer: bool) -> CoreLayer {
  if (outer) {
    let halfSpan = 1.025 * P0.extent;
    return CoreLayer(P0.bC - halfSpan, 2.0*halfSpan/f32(P0.globalSize-1u),
                     P0.globalSize, P0.fineSize*P0.fineSize*P0.fineSize);
  }
  return CoreLayer(P0.fineLo, P0.fineH, P0.fineSize, 0u);
}
fn coreIndex(layer: CoreLayer, c: vec3u) -> u32 {
  return layer.offset + (c.z * layer.size + c.y)*layer.size + c.x;
}
`;

export const GLASS_CORE_OFFER =
  LAYER +
  /* wgsl */ `
@group(0) @binding(10) var<storage, read_write> bits: array<atomic<u32>>;
fn offerCore(p: vec4f) {
  let dw = (p.w - P0.w0)/P0.fineEps;
  if (abs(dw) >= 1.0) { return; }
  if (length(p - vec4f(P0.bC, P0.centerW)) > P0.extent) { return; }
  for (var k = 0; k <= select(0,1,P0.globalSize > 0u); k++) {
    let layer = coreLayer(k == 1);
    let g = (p.xyz-layer.lo)/layer.h;
    if (!all(g >= vec3f(0.0)) || !all(g < vec3f(f32(layer.size-1u)))) { continue; }
    let b = floor(g);
    for (var q = 0u; q < 8u; q++) {
      let c = vec3u(b) + vec3u(q & 1u,(q >> 1u) & 1u,q >> 2u);
      let offset = g - vec3f(c);
      let weight = (1.0-dw*dw)*max(0.0,1.0-dot(offset,offset));
      let v = u32(weight*15.0 + 0.5);
      if (v == 0u) { continue; }
      let i = coreIndex(layer,c);
      let shift = (i & 7u)*4u;
      let word = i >> 3u;
      var old = atomicLoad(&bits[word]);
      loop {
        if (((old >> shift) & 15u) >= v) { break; }
        let next = (old & ~(15u << shift)) | (v << shift);
        let result = atomicCompareExchangeWeak(&bits[word],old,next);
        if (result.exchanged) { break; }
        old = result.old_value;
      }
    }
  }
}
`;

export const GLASS_CORE_SHADE = /* wgsl */ `
@group(0) @binding(6) var raw: texture_3d<f32>;
fn rawAt(p: vec3f) -> vec4f {
  return textureSampleLevel(raw,smp,((p-P0.lo)/P0.h+0.5)/f32(P0.N),0.0);
}
fn rawDist(p: vec3f) -> f32 { return rawAt(p).a*P0.R0 + P0.coat; }
fn coreShade(p: vec3f, n: vec3f) -> vec3f {
  var occ = 0.0; var w = 1.0; var total = 0.0;
  for (var i = 1; i <= 4; i++) {
    let h = 0.035*P0.R0*f32(i);
    occ += w*clamp((h - rawDist(p + n*h))/h,0.0,1.0);
    total += w;
    w *= 0.6;
  }
  let ao = clamp(1.0 - 0.85*occ/total,0.0,1.0);
  var sh = 1.0; var t = 0.02*P0.R0;
  for (var i = 0; i < 24; i++) {
    let q = p + P0.L*t;
    let d = rawDist(q + n*0.012*P0.R0);
    sh = min(sh, 10.0*max(d-0.3*P0.h,0.0)/t);
    if (sh < 0.03 || length(q-P0.bC) > P0.bR) { break; }
    t += max(d,0.01*P0.R0);
  }
  let sun = max(0.0,dot(n,P0.L))*sh;
  // The studio's two lights, in the scene's proportion and its sky's hue.
  let lit = vec3f(0.30,0.32,0.36)*(P0.ambient/0.25*ao)
          + vec3f(1.15,1.12,1.05)*((1.0-P0.ambient)/0.75*sun);
  let sky = mix(P0.bgBottom,P0.bgTop,n.y*0.5+0.5);
  let hue = mix(vec3f(1.0),sky/max(max(sky.r,max(sky.g,sky.b)),1e-4),P0.environment);
  return pow(rawAt(p).rgb,vec3f(2.2)) * lit * hue;
}
`;

export const GLASS_CORE_TRACE =
  LAYER +
  GLASS_CORE_SHADE +
  /* wgsl */ `
@group(0) @binding(7) var<storage, read> bits: array<u32>;
fn densityAt(layer: CoreLayer, g: vec3f) -> f32 {
  if (any(g < vec3f(0.0)) || any(g >= vec3f(f32(layer.size-1u)))) { return 0.0; }
  let b = vec3u(floor(g));
  var d = 0.0;
  for (var q = 0u; q < 8u; q++) {
    let c = b + vec3u(q & 1u,(q >> 1u) & 1u,q >> 2u);
    let w = 1.0-abs(g-vec3f(c));
    let i = coreIndex(layer,c);
    d += f32((bits[i >> 3u] >> ((i & 7u)*4u)) & 15u)*w.x*w.y*w.z;
  }
  return d/15.0;
}
fn density(p: vec3f) -> f32 {
  let g = (p-P0.fineLo)/P0.fineH;
  let local = densityAt(coreLayer(false),g);
  if (P0.globalSize == 0u) { return local; }
  let e = min(g,f32(P0.fineSize-1u)-g);
  let edge = min(e.x,min(e.y,e.z));
  let blend = min(${CORE_BLEND_CELLS}.0, f32(P0.fineSize)/6.0);
  if (edge >= blend) { return local; }
  let layer = coreLayer(true);
  return mix(densityAt(layer,(p-layer.lo)/layer.h),local,smoothstep(0.0,blend,edge));
}
fn coreNormal(p: vec3f, r: vec3f) -> vec3f {
  var n = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    var u = vec3f(0.0);
    u[k] = P0.fineH;
    n[k] = density(p-u*0.65) - density(p+u*0.65)
         + density(p-u*1.35) - density(p+u*1.35)
         + density(p-u*2.1) - density(p+u*2.1);
  }
  if (length(n) < 0.001) { return -r; }
  return normalize(n);
}
fn coreRadiance(o: vec3f, r: vec3f, limit: f32) -> vec4f {
  var t = 0.0; var prev = 0.0;
  let margin = sqrt(P0.h*(P0.h+2.0*P0.coat));
  for (var i = 0; i < 4096; i++) {
    if (t >= limit) { break; }
    let p = o + r*t;
    let d = rawDist(p) - margin;
    if (d > P0.h) { prev = t; t += 0.75*d; continue; }
    if (density(p) >= ${CORE_LEVEL}) {
      var a = prev; var b = t;
      for (var j = 0; j < 5; j++) {
        let m = (a+b)*0.5;
        if (density(o+r*m) >= ${CORE_LEVEL}) { b = m; } else { a = m; }
      }
      let hit = o + r*b;
      return vec4f(coreShade(hit,coreNormal(hit,r)),b);
    }
    prev = t;
    var step = P0.fineH;
    if (P0.globalSize > 0u) {
      let g = p-P0.fineLo;
      let d = max(-g, g-P0.fineH*f32(P0.fineSize-1u));
      step = clamp(max(d.x,max(d.y,d.z)), P0.fineH, coreLayer(true).h);
    }
    t += 0.55*step;
  }
  return vec4f(-1.0);
}
`;
