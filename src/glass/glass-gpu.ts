/**
 * WebGPU mirrors of glass.ts. Only the deposit is dimension-dependent. The
 * shared grid has its own uniform, never a new word in a Flame or Surface
 * buffer. Every pass uses an independent submission in glass-compute.ts.
 */
import { toTransform4 } from "../shape/affine4";
import {
  BACKGROUND_SHAPE_WGSL,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
  backgroundRadialScale,
  backgroundShapeCode,
  backgroundShapeSource,
} from "../look/background-shape";
import { CHAOS_GPU_KERNEL_WGSL } from "../chaos/chaos-gpu";
import { WARMUP_ITERATIONS } from "../chaos/chaos-game-orbit";
import {
  packGpuChains,
  packGpuParams,
  packGpuSystem,
} from "../chaos/chaos-gpu-pack";
import { CHAOS_GPU_KERNEL_4D_WGSL } from "../chaos/chaos-gpu-4d";
import {
  packGpuChains4,
  packGpuParams4,
  packGpuSystem4,
} from "../chaos/chaos-gpu-4d-pack";
import {
  GLASS_LABEL_BITS,
  GLASS_LABEL_MASK,
  GLASS_SEED,
  glassPalette,
  glassProjection,
  GLASS_ORBIT_STEPS_MAX,
} from "./glass";
import type {
  GlassGrid,
  GlassOrbit,
  GlassPose,
  GlassRamp,
  GlassSystem,
} from "./glass";
import {
  GLASS_CORE_OFFER,
  GLASS_CORE_TRACE,
  type GlassCore,
} from "./glass-core";
import {
  packFloorPentagridUniforms,
  pentagridFloorAlbedoSource,
  PENTAGRID_FLOOR_WGSL,
} from "../look/pentagrid-floor";
import type { TraceBackgroundImage } from "../look/background-shape";
import type { GlassCamera, GlassRoom } from "./glass-optics";
import {
  GLASS_FLOOR_ALBEDO,
  glassLighting,
  glassShadowMap,
} from "./glass-optics";
import {
  DIELECTRIC_ABSORPTION,
  DIELECTRIC_IOR,
  dielectricOpticsSource,
} from "../look/surface-dielectric";

export const GLASS_PARAMS_BYTES = 576;
export const GLASS_PARAMS = /* wgsl */ `
struct GlassParams {
  N: u32, W: u32, costScale: u32, warm: u32,
  lo: vec3f, h: f32,
  coat: f32, R0: f32, w0: f32, sigma: f32,
  bC: vec3f, bR: f32,
  fC: vec3f, fR: f32,
  L: vec3f, fY: f32,
  eye: vec3f, tn: f32,
  fw: vec3f, tint: f32,
  rt: vec3f, sigmaC: f32,
  up: vec3f, frame: u32,
  width: u32, height: u32, LM: u32, lmH: f32,
  lmLo: vec2f, offset: vec2u,
  tile: vec2u, dispatchOffset: vec2u,
  bgBottom: vec3f, bgShape: u32,
  bgTop: vec3f, floorPattern: i32,
  bgCenter: vec2f, bgScale: vec2f,
  tileScale: f32, emission: f32, centerW: f32, extent: f32,
  floorAlbedo: vec3f, shiftX: f32,
  backgroundImageOn: u32,
  floorPentagrid: array<vec4f, 8>,
  fineLo: vec3f, fineH: f32,
  fineSize: u32, fineEps: f32, globalSize: u32, plotSkin: u32,
  rampCenter: vec4f,
  rampLo: f32, rampScale: f32, rampMode: u32, rampDecay: f32,
  rampSteps: u32, ambient: f32, lens: f32, focus: f32,
  floorTint: vec3f, environment: f32,
  fogTint: vec3f, fogStrength: f32,
  fogFloor: f32, fogGlass: f32, lmAxis: vec2f,
  lmStretch: f32,
}
`;

/** The three words a renderer rewrites between dispatches. */
export const GLASS_PARAM_WORD = {
  warm: 3,
  frame: 39,
  dispatchOffset: 50,
  plotSkin: 115,
} as const;

export interface GlassFrame {
  camera: GlassCamera;
  room: GlassRoom;
  tint: number;
  backgroundImage?: TraceBackgroundImage;
  width: number;
  height: number;
  /** Output window within the full camera raster. */
  tile?: { x: number; y: number; width: number; height: number };
}

export function packGlassParams(
  grid: GlassGrid,
  frame: GlassFrame,
  lightSize: number,
  core?: GlassCore,
  color?: GlassRamp | GlassOrbit | null,
): ArrayBuffer {
  const { camera, room, width, height, tint, tile } = frame;
  const buffer = new ArrayBuffer(GLASS_PARAMS_BYTES);
  const u = new Uint32Array(buffer),
    f = new Float32Array(buffer);
  u.set([grid.size, grid.reach, grid.costScale, WARMUP_ITERATIONS]);
  f.set(
    [...grid.lo, grid.h, grid.coat, grid.radius, grid.slice, grid.sigma],
    4,
  );
  f.set([...grid.center, grid.bound, ...room.center, room.radius], 12);
  const shadow = glassShadowMap(grid, room, lightSize);
  const light = glassLighting(room);
  f.set([...light.direction, shadow.y], 20);
  f.set(
    [
      ...camera.eye,
      camera.tanHalfFov,
      ...camera.forward,
      tint,
      ...camera.right,
      grid.colorSigma,
      ...camera.up,
    ],
    24,
  );
  u.set([width, height, lightSize], 40);
  f.set([shadow.h, ...shadow.lo], 43);
  u.set(
    [tile?.x ?? 0, tile?.y ?? 0, tile?.width ?? width, tile?.height ?? height],
    46,
  );
  f.set(room.background.bottom, 52);
  u[55] = backgroundShapeCode(room.shape);
  f.set(room.background.top, 56);
  u[59] = room.pattern;
  f.set(
    [
      ...DEFAULT_BACKGROUND_SHAPE_CENTER,
      ...backgroundRadialScale(width, height),
      room.tileScale,
      room.emission,
      grid.centerW,
      grid.extent,
    ],
    60,
  );
  f.set([...(room.floorAlbedo ?? GLASS_FLOOR_ALBEDO), camera.shiftX ?? 0], 68);
  u[72] = frame.backgroundImage ? 1 : 0;
  if (room.pentagrid) {
    f.set(
      packFloorPentagridUniforms(room.pentagrid.derived, room.pentagrid.block),
      76,
    );
  }
  if (core) {
    f.set([...core.lo, core.h], 108);
    u[112] = core.size;
    f[113] = core.eps;
    u[114] = core.globalSize;
    u[GLASS_PARAM_WORD.plotSkin] = 1;
  }
  if (color) {
    const ramp = "lo" in color;
    f.set([...color.center, ramp ? color.lo : 0, color.scale], 116);
    u[122] = GLASS_COLOR_MODES.indexOf(color.mode);
    if (!ramp) {
      f[123] = color.decay;
      u[124] = color.steps;
    }
  }
  const { lens } = camera;
  const { fog } = room;
  f.set(
    [
      light.ambient,
      lens?.radius ?? 0,
      lens?.focus ?? 0,
      ...light.floorTint,
      light.environment,
      ...(fog?.tint ?? [0, 0, 0]),
      fog?.strength ?? 0,
      // The studio's floor has its haze, and its glass none.
      fog?.density ?? 1,
      fog?.density ?? 0,
      ...shadow.axis,
      shadow.stretch,
    ],
    125,
  );
  return buffer;
}

const UNIFORM =
  GLASS_PARAMS +
  /* wgsl */ `
@group(0) @binding(0) var<uniform> P0: GlassParams;
`;

export const GLASS_OFFER = /* wgsl */ `
fn offerGlass(p: vec4f, label: u32, extraCost: f32) {
  let dw = (p.w - P0.w0) / P0.h;
  let reach = f32(P0.W);
  if (abs(dw) > reach) { return; }
  if (length(p - vec4f(P0.bC, P0.centerW)) > P0.extent) { return; }
  let g = (p.xyz - P0.lo) / P0.h;
  let b = floor(g);
  if (!all(b >= vec3f(1.0)) || !all(b < vec3f(f32(P0.N) - 2.0))) { return; }
  let f = g - b;
  let D = P0.coat / P0.h;
  for (var q = 0u; q < 8u; q++) {
    let corner = vec3u(q & 1u, (q >> 1u) & 1u, q >> 2u);
    let offset = abs(f - vec3f(corner));
    let r2 = dot(offset, offset);
    let far = max(offset.x, max(offset.y, offset.z));
    let cost = r2 + 2.0 * D * mix(far, sqrt(r2), 0.4) + dw * dw + extraCost;
    if (cost >= reach * reach) { continue; }
    let key = (u32(cost * f32(P0.costScale)) << ${GLASS_LABEL_BITS}u) | label;
    let c = vec3u(b) + corner;
    let i = (c.z * P0.N + c.y) * P0.N + c.x;
    if (key < atomicLoad(&cells[i])) { atomicMin(&cells[i], key); }
  }
}
`;

/** `rampMode` codes: 0 keeps the map index. */
const GLASS_COLOR_MODES = [
  "transform",
  "height",
  "radius",
  "palette",
  "rings",
  "sheets",
] as const;

/** glass.ts's glassRampLabel and glassOrbitCoordinates, or the map index
 * when neither is set. The point is the plotted intrinsic one, before any
 * rotor or slice. The orbit window lives in private memory: one entry per
 * step, holding the distance and |y| of the orbit point the step started
 * from and the trap value of its map. */
export const GLASS_POINT_LABEL = /* wgsl */ `
var<private> glassWindow: array<vec3f, ${GLASS_ORBIT_STEPS_MAX}>;
var<private> glassHead: u32;

fn glassOrbitStep(value: f32, start: vec4f) {
  if (P0.rampMode < 3u) { return; }
  glassWindow[glassHead] = vec3f(length(start - P0.rampCenter), abs(start.y), value);
  glassHead = (glassHead + 1u) % P0.rampSteps;
}

fn glassOrbitCoordinate() -> f32 {
  let n = P0.rampSteps;
  var weight = 1.0;
  var sum = 0.0;
  var norm = 0.0;
  var low = 1e30;
  for (var k = 0u; k < n; k++) {
    let e = glassWindow[(glassHead + n - 1u - k) % n];
    sum += weight * e.z;
    norm += weight;
    weight *= P0.rampDecay;
    low = min(low, select(e.x, e.y, P0.rampMode == 5u));
  }
  if (P0.rampMode == 3u) { return sum / norm; }
  return low * P0.rampScale;
}

fn glassPointLabel(p: vec4f, map: u32) -> u32 {
  if (P0.rampMode == 0u) { return map; }
  var t: f32;
  if (P0.rampMode >= 3u) {
    t = glassOrbitCoordinate();
  } else {
    var v = p.y;
    if (P0.rampMode == 2u) { v = length(p - P0.rampCenter); }
    t = (v - P0.rampLo) * P0.rampScale;
  }
  return min(u32(clamp(t, 0.0, 1.0) * 256.0), 255u);
}
`;

/** Fixed orbit tracks of GLASS_ORBIT_TRACK steps each, for the orbit
 * sources' bench leg: every step offers the orbit point it starts from and
 * its map's trap value, and records the label a point plotted there gets. */
export const GLASS_ORBIT_TRACK = 48;
export const GLASS_FIXED_ORBIT =
  UNIFORM +
  GLASS_POINT_LABEL +
  /* wgsl */ `
struct GlassStep { start: vec4f, value: vec4f }
@group(0) @binding(1) var<storage, read> steps: array<GlassStep>;
@group(0) @binding(2) var<storage, read_write> labels: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let first = id.x * ${GLASS_ORBIT_TRACK}u;
  if (first >= arrayLength(&steps)) { return; }
  for (var s = 0u; s < ${GLASS_ORBIT_TRACK}u; s++) {
    let e = steps[first + s];
    glassOrbitStep(e.value.x, e.start);
    labels[first + s] = glassPointLabel(vec4f(0.0), 0u);
  }
}
`;

/** The same fixed points as labels alone, for the ramp's bench leg. */
export const GLASS_FIXED_LABELS =
  UNIFORM +
  GLASS_POINT_LABEL +
  /* wgsl */ `
struct GlassPoint { p: vec4f, label: vec4u }
@group(0) @binding(1) var<storage, read> points: array<GlassPoint>;
@group(0) @binding(2) var<storage, read_write> labels: array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&points)) {
    labels[id.x] = glassPointLabel(points[id.x].p, points[id.x].label.x);
  }
}
`;

/** Fixed point list for the deterministic bench leg. The label is the
 * low word in the second vec4, allowing the same alignment on all devices. */
export const GLASS_FIXED_SEEDS =
  UNIFORM +
  /* wgsl */ `
struct GlassPoint { p: vec4f, label: vec4u }
@group(0) @binding(1) var<storage, read> points: array<GlassPoint>;
@group(0) @binding(2) var<storage, read_write> cells: array<atomic<u32>>;
${GLASS_OFFER}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&points)) { offerGlass(points[id.x].p, points[id.x].label.x, 0.0); }
}
`;

export const GLASS_FIXED_CORE =
  UNIFORM +
  GLASS_CORE_OFFER +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> points: array<vec4f>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&points)) { offerCore(points[id.x]); }
}
`;

function marker(source: string, match: string): number {
  const at = source.indexOf(match);
  if (at < 0 || source.lastIndexOf(match) !== at)
    throw new Error("Flame deposit marker changed: " + match);
  return at;
}

/** Replace the screen deposit after the plot-time lens and depth lift. The
 * original source, including Flame's own warm-up specialization, stays
 * literal. The four projection rows here contain the bare rotor, with no
 * camera, so projW is the third visible row and projS is true signed w. */
export function glassPointKernel(fourD: boolean, sealed = false): string {
  const source = fourD ? CHAOS_GPU_KERNEL_4D_WGSL : CHAOS_GPU_KERNEL_WGSL;
  const begin = marker(
    source,
    "      let plotVis = 1.0 - slots[idx].plotHide;",
  );
  const end = marker(source, "    }\n  }\n\n  chains[chainIdx]");
  const entry = marker(source, "@compute @workgroup_size(");
  if (!(entry < begin && begin < end))
    throw new Error("Flame deposit markers out of order");
  const pos = fourD
    ? "vec4f(dot(params.projX, pp), dot(params.projY, pp), dot(params.projW, pp), dot(params.projS, pp)) + params.projC"
    : "vec4f(pp, 0.0)";
  // One invocation can do the warmup and the first plot batch together.
  // Additional batches retain all the chains and set warm to zero, or to
  // the orbit window's length when an orbit source must refill it. Each
  // step offers the orbit window the point it starts from and its map.
  const step = "    pos = np;\n\n    if (PLOT) {";
  if (source.split(step).length !== 2)
    throw new Error("Flame orbit step marker changed");
  const orbit = source
    .slice(entry, begin)
    .replace(
      step,
      `    glassOrbitStep(glassTrap[idx % params.baseTransformCount], ${fourD ? "pos" : "vec4f(pos, 0.0)"});\n${step}`,
    )
    .replace(
      "if (PLOT && params.chaosEnabled",
      "if (n >= P0.warm && params.chaosEnabled",
    )
    .replace("if (PLOT) {", "if (n >= P0.warm) {");
  if (orbit.includes("if (PLOT"))
    throw new Error("Flame warmup marker changed");
  return (
    source.slice(0, entry) +
    GLASS_PARAMS +
    /* wgsl */ `
@group(0) @binding(8) var<uniform> P0: GlassParams;
@group(0) @binding(9) var<storage, read_write> cells: array<atomic<u32>>;
// Each base map's orbit-trap value (Surface's surfaceTrapIndices).
@group(0) @binding(11) var<storage, read> glassTrap: array<f32>;
${GLASS_OFFER}
${GLASS_POINT_LABEL}
${sealed ? GLASS_CORE_OFFER : ""}
// Points' deterministic visibility thinning consumes no orbit draws.
fn glassKeep(index: u32) -> f32 {
  var h = (index ^ (index >> 16u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return f32(h ^ (h >> 16u)) * 2.3283064365386963e-10;
}
${orbit}
      let visible = 1.0 - slots[idx].plotHide;
      if (visible >= 1.0 || glassKeep(n * params.numChains + chainIdx) < visible) {
        let point = ${pos};
        ${sealed ? "offerCore(point); if (P0.plotSkin != 0u) {" : ""}
        offerGlass(point, glassPointLabel(${fourD ? "pp" : "vec4f(pp, 0.0)"}, idx % params.baseTransformCount), 0.0);
        ${sealed ? "}" : ""}
      }
${source.slice(end)}`
  );
}

/** Chain buffers are initialized once, copied back at the start of every
 * rebuild. The camera and the slice never perturb a draw from the orbit. */
export function packGlassGenerator(system: GlassSystem, numChains: number) {
  const color = { kind: "transform" as const, palette: glassPalette(system) };
  const packed = system.fourD
    ? packGpuSystem4({
        ...system,
        transforms4: system.transforms.map(toTransform4),
        finalTransform4:
          system.finalTransform && toTransform4(system.finalTransform),
        color,
      })
    : packGpuSystem({ ...system, palette: "legacy" });
  const common = {
    ...packed,
    width: 1,
    height: 1,
    numChains,
    echoPalette: false,
    chaosEnabled: packed.chaosRows !== null,
  };
  return {
    ...packed,
    chains: (system.fourD ? packGpuChains4 : packGpuChains)(
      numChains,
      GLASS_SEED,
    ),
    params(pose: GlassPose | null, itersPerInvocation: number) {
      if (system.fourD !== !!pose)
        throw new Error("Missing or unexpected 4D glass pose");
      return pose
        ? packGpuParams4({
            ...common,
            itersPerInvocation,
            color,
            projection: glassProjection(pose),
            view: {
              invWAmp: 1,
              sliceOn: false,
              sliceCenter: 0,
              sliceWidth: 1,
              sliceRelativeColor: false,
            },
          })
        : packGpuParams({
            ...common,
            itersPerInvocation,
            colorMode: 0,
            projection: Array<number>(16).fill(0),
          });
    },
  };
}

const GRID_ENTRY = /* wgsl */ `
@compute @workgroup_size(8,8,4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = i32(P0.N);
  let c = vec3i(id);
  if (any(c >= vec3i(N))) { return; }
  let i = (c.z * N + c.y) * N + c.x;
`;
const AXIS_ENTRY = /* wgsl */ `
override AX: u32 = 0u;
${GRID_ENTRY}
  let st = select(select(N*N, N, AX == 1u), 1, AX == 0u);
  let at = c[AX];
`;

export const GLASS_CLEAR =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> cells: array<u32>;
${GRID_ENTRY}
  cells[i] = 0xffffffffu;
}
`;

export const GLASS_NEAREST =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;
${AXIS_ENTRY}
  let W = i32(P0.W);
  var best = 0xffffffffu;
  for (var s = max(-W, -at); s <= min(W, N-1-at); s++) {
    let v = src[i + s * st];
    let add = (u32(s * s) * P0.costScale) << ${GLASS_LABEL_BITS}u;
    if (v < 0xffffffffu - add) { best = min(best, v + add); }
  }
  dst[i] = best;
}
`;

export const GLASS_FIELD =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec2u>;
@group(0) @binding(3) var<storage, read> palette: array<vec4f>;
${GRID_ENTRY}
  let key = src[i];
  var d = f32(P0.W);
  var col = vec3f(0.5);
  if (key != 0xffffffffu) {
    d = min(d, sqrt(f32(key >> ${GLASS_LABEL_BITS}u) / f32(P0.costScale)));
    col = palette[key & ${GLASS_LABEL_MASK}u].xyz;
  }
  let alpha = (d * P0.h - P0.coat) / P0.R0;
  dst[i] = vec2u(pack2x16float(col.xy), pack2x16float(vec2f(col.z, alpha)));
}
`;

export const GLASS_BLUR =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec2u>;
${AXIS_ENTRY}
  let sigma = max(vec2f(P0.sigmaC, P0.sigma), vec2f(1e-5));
  let radius = i32(ceil(2.8 * max(sigma.x, sigma.y)));
  var sum = vec4f(0.0);
  var weight = vec2f(0.0);
  for (var s = -radius; s <= radius; s++) {
    let v = src[i + (clamp(at + s, 0, N-1) - at) * st];
    let w = exp(-0.5 * f32(s*s) / (sigma*sigma));
    sum += vec4f(unpack2x16float(v.x), unpack2x16float(v.y)) * w.xxxy;
    weight += w;
  }
  let avg = sum / weight.xxxy;
  dst[i] = vec2u(pack2x16float(avg.xy), pack2x16float(avg.zw));
}
`;

export const GLASS_TEXTURE =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> src: array<vec2u>;
@group(0) @binding(2) var dst: texture_storage_3d<rgba16float, write>;
${GRID_ENTRY}
  let v = src[i];
  textureStore(dst, id, vec4f(unpack2x16float(v.x), unpack2x16float(v.y)));
}
`;

/** Trilinear sampling away from an interface, cubic near one. Combining
 * each pair of adjacent B-spline weights in the sampler turns 64 taps into
 * eight. Filtering also moves the normal continuously between cells. */
const OPTICS =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var vol: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
${dielectricOpticsSource("wgsl")}
const ABS = vec3f(${DIELECTRIC_ABSORPTION.join(",")});
const IOR: f32 = ${DIELECTRIC_IOR};
fn volumeAt(p: vec3f) -> vec4f {
  let uv = ((p - P0.lo) / P0.h + 0.5) / f32(P0.N);
  return textureSampleLevel(vol, smp, uv, 0.0);
}
fn cubicAt(g: vec3f) -> f32 {
  let i = floor(g);
  let f = g - i;
  let f2 = f * f;
  let f3 = f2 * f;
  let w0 = (1.0 - 3.0*f + 3.0*f2 - f3) / 6.0;
  let w1 = (4.0 - 6.0*f2 + 3.0*f3) / 6.0;
  let w2 = (1.0 + 3.0*f + 3.0*f2 - 3.0*f3) / 6.0;
  let w3 = f3 / 6.0;
  let g0 = w0 + w1;
  let g1 = w2 + w3;
  let h0 = (i - 0.5 + w1/g0) / f32(P0.N);
  let h1 = (i + 1.5 + w3/g1) / f32(P0.N);
  let a = textureSampleLevel(vol,smp,vec3f(h0.x,h0.y,h0.z),0.0).a * g0.x
        + textureSampleLevel(vol,smp,vec3f(h1.x,h0.y,h0.z),0.0).a * g1.x;
  let b = textureSampleLevel(vol,smp,vec3f(h0.x,h1.y,h0.z),0.0).a * g0.x
        + textureSampleLevel(vol,smp,vec3f(h1.x,h1.y,h0.z),0.0).a * g1.x;
  let c = textureSampleLevel(vol,smp,vec3f(h0.x,h0.y,h1.z),0.0).a * g0.x
        + textureSampleLevel(vol,smp,vec3f(h1.x,h0.y,h1.z),0.0).a * g1.x;
  let d = textureSampleLevel(vol,smp,vec3f(h0.x,h1.y,h1.z),0.0).a * g0.x
        + textureSampleLevel(vol,smp,vec3f(h1.x,h1.y,h1.z),0.0).a * g1.x;
  return ((a*g0.y + b*g1.y)*g0.z + (c*g0.y + d*g1.y)*g1.z) * P0.R0;
}
fn normalAt(p: vec3f) -> vec3f {
  let g = (p-P0.lo)/P0.h;
  let e = vec2f(0.5,-0.5);
  let k = e.xyy*cubicAt(g+e.xyy) + e.yyx*cubicAt(g+e.yyx)
        + e.yxy*cubicAt(g+e.yxy) + e.xxx*cubicAt(g+e.xxx);
  return normalize(k + vec3f(1e-12));
}
fn ballHit(o: vec3f, r: vec3f) -> vec2f {
  let q = o - P0.bC;
  let b = dot(q,r);
  let h = b*b - dot(q,q) + P0.bR*P0.bR;
  if (h < 0.0) { return vec2f(1.0,-1.0); }
  return vec2f(-b-sqrt(h), -b+sqrt(h));
}
fn crossing(o: vec3f, r: vec3f, inside: bool, limit: f32) -> f32 {
  var t = P0.h*0.05;
  var previous = t;
  var last = 0.0;
  var have = false;
  for (var i = 0; i < 400; i++) {
    if (t >= limit) { return -1.0; }
    let p = o + r*t;
    var v = volumeAt(p).a * P0.R0;
    if (abs(v) <= 1.5 * P0.h) { v = cubicAt((p-P0.lo)/P0.h); }
    if ((v < 0.0) != inside) {
      if (!have) {
        if (i < 2) { t += P0.h*0.15; continue; }
        return t;
      }
      var a = previous; var b = t;
      var fa = last; var fb = v; var m = t;
      for (var k = 0; k < 6; k++) {
        m = a + (b-a)*clamp(fa/(fa-fb), 0.05, 0.95);
        let q = cubicAt((o + r*m - P0.lo) / P0.h);
        if ((q < 0.0) == inside) { a = m; fa = q; } else { b = m; fb = q; }
        if (abs(q) < P0.h*0.002) { break; }
      }
      return m;
    }
    have = true;
    previous = t;
    last = v;
    t += max(abs(v)*0.93, P0.h*0.12);
  }
  return -1.0;
}
fn beer(o: vec3f, r: vec3f, t: f32) -> vec3f {
  if (P0.tint <= 0.0) { return exp(-ABS*t/P0.R0); }
  let count = clamp(i32(t / (P0.h*2.0)) + 1, 2, 12);
  var od = vec3f(0.0);
  for (var i = 0; i < count; i++) {
    let c = volumeAt(o + r*(t*(f32(i)+0.5)/f32(count))).rgb;
    let m = max(max(c.x,c.y), max(1e-6,c.z));
    od -= log(0.12 + 0.88*c/m);
  }
  return exp(-od * (P0.tint*t/(f32(count)*P0.R0)));
}
fn visibility(origin: vec3f) -> vec3f {
  let L = P0.L;
  var o = origin + L*max(ballHit(origin,L).x, 0.0);
  var T = vec3f(1.0);
  var ins = false;
  for (var k = 0; k < 24; k++) {
    let t = crossing(o,L,ins,ballHit(o,L).y);
    if (t < 0.0) { break; }
    let p = o + L*t;
    if (ins) { T *= beer(o,L,t); }
    let ci = min(1.0,abs(dot(normalAt(p), L)));
    T *= 1.0 - dielectricFresnel(ci,select(1.0,IOR,ins),select(IOR,1.0,ins));
    if (max(T.x,max(T.y,T.z)) < 0.01) { return vec3f(0.0); }
    ins = !ins;
    o = p + L*(P0.h*0.05);
  }
  return T;
}
`;

/** Fixed rays exercise the same marcher and matte shading as the picture. */
export const GLASS_CORE_RAYS =
  UNIFORM +
  GLASS_CORE_TRACE +
  /* wgsl */ `
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<storage, read> rays: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> answers: array<vec4f>;
@compute @workgroup_size(1) fn main(@builtin(global_invocation_id) id: vec3u) {
  let o = rays[2u*id.x];
  let r = rays[2u*id.x+1u];
  answers[id.x] = coreRadiance(o.xyz, r.xyz, o.w);
}
`;

export const GLASS_SHADOW =
  OPTICS +
  /* wgsl */ `
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy + P0.dispatchOffset;
  if (any(pixel >= vec2u(P0.LM))) { return; }
  let at = P0.lmLo + (vec2f(pixel)+0.5)*P0.lmH*vec2f(P0.lmStretch,1.0);
  let xz = at.x*P0.lmAxis + at.y*vec2f(-P0.lmAxis.y,P0.lmAxis.x);
  textureStore(dst, pixel, vec4f(visibility(vec3f(xz.x,P0.fY,xz.y)),1.0));
}
`;

const REAR = /* wgsl */ `
${pentagridFloorAlbedoSource({
  ...PENTAGRID_FLOOR_WGSL,
  pf: (i) => `P0.floorPentagrid[(${i}) / 4][(${i}) % 4]`,
  groundAlbedo: "P0.floorAlbedo",
})}
${backgroundShapeSource({ ...BACKGROUND_SHAPE_WGSL, field: (name) => "P0.bg" + name })}
fn toLin(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(2.2)); }
fn toDisp(c: vec3f) -> vec3f { return pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2)); }
/** How far along a ray the floor is, and how much of it the distance leaves in
 * the picture: nothing for a ray that shows none. */
fn floorHit(o: vec3f, r: vec3f) -> vec2f {
  if (P0.floorPattern < 0 || r.y >= -1e-6 || o.y <= P0.fY) { return vec2f(0.0); }
  let t = (P0.fY - o.y) / r.y;
  let d = (o + r*t).xz - P0.fC.xz;
  return vec2f(t,1.0 - smoothstep(4.0*P0.fR,10.0*P0.fR,length(d)));
}
fn rear(o: vec3f, r: vec3f, bg: vec3f) -> vec3f {
  let under = floorHit(o,r);
  let t = under.x;
  let fade = under.y;
  if (fade <= 0.0) { return toLin(bg); }
  let h = o + r*t;
  let d = h.xz - P0.fC.xz;
  let c = floor(d / max(P0.tileScale*P0.fR,1e-4));
  let even = ((i32(c.x) + i32(c.y)) & 1) == 0;
  var alb = P0.floorAlbedo * select(1.0, 0.035, P0.floorPattern == 1 && even);
  if (P0.floorPattern == 2) {
    alb = floorPentagridAlbedo(d, 2.0 * P0.tn * t / f32(P0.height));
  }
  let at = vec2f(dot(h.xz,P0.lmAxis),dot(h.xz,vec2f(-P0.lmAxis.y,P0.lmAxis.x)));
  let uv = (at - P0.lmLo) / (P0.lmH * f32(P0.LM) * vec2f(P0.lmStretch,1.0));
  var sh = vec3f(1.0);
  if (all(uv > vec2f(0.0)) && all(uv < vec2f(1.0))) {
    sh = textureSampleLevel(lightMap,smp,uv,0.0).rgb;
  }
  let lit = (P0.ambient + sh*((1.0-P0.ambient)*P0.L.y))*P0.floorTint;
  let k = toDisp(lit + P0.emission)*alb;
  let di = t - clamp(dot(P0.fC-o,r),0.0,t);
  let clear = exp(-0.12*pow(di*P0.fogFloor/P0.fR,2.0));
  let far = (fade*(1.0-clear)*P0.fogStrength)*(P0.fogTint-bg);
  return toLin(mix(bg,k,fade*clear) + far);
}
/** The scene's fog over the glass, so far behind where the ray enters the
 * ball around it. The studio has none. */
fn fogged(c: vec3f, depth: f32, bg: vec3f) -> vec3f {
  if (P0.fogGlass <= 0.0 || depth < 0.0) { return c; }
  let lost = 1.0 - exp(-0.12*pow(depth*P0.fogGlass/P0.fR,2.0));
  return toLin(mix(toDisp(c),mix(bg,P0.fogTint,P0.fogStrength),lost));
}
`;

const RANDOM = /* wgsl */ `
fn pcg(v: u32) -> u32 {
  let s = v*747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s)*277803737u;
  return (w >> 22u) ^ w;
}
var<private> seed: u32;
fn rnd() -> f32 {
  seed = pcg(seed);
  return f32(seed >> 8u)*(1.0/16777216.0);
}
`;

/** Not a pass of the picture: the middle of every pixel leaves its place in the
 * sums instead of light (`placeMet`). */
export const GLASS_PLACE = 0xffffffff;

export function glassTraceKernel(core = "", secondaryFootprint = 0): string {
  return (
    OPTICS +
    RANDOM +
    /* wgsl */ `
@group(0) @binding(3) var lightMap: texture_2d<f32>;
@group(0) @binding(4) var<storage, read_write> acc: array<vec4f>;
@group(0) @binding(5) var backdrop: texture_2d<f32>;
${REAR}
${core}
struct GlassRay { o: vec3f, inside: u32, r: vec3f, depth: u32, thr: vec3f }
/** How far behind the front of the ball the camera's own ray met something. */
var<private> met: f32;
/** A point of the lens for this pass. The passes cover it evenly, from
 * another start in every pixel. */
fn lensPoint(pixel: u32) -> vec2f {
  let a = pcg(pixel);
  let start = vec2f(vec2u(a, pcg(a)) >> vec2u(8u))*(1.0/16777216.0);
  let q = fract(start + f32(P0.frame)*vec2f(0.7548776662,0.5698402910));
  let turn = 6.283185307*q.y;
  return sqrt(q.x)*vec2f(cos(turn),sin(turn));
}
fn trace(eye: vec3f, dir: vec3f, bg: vec3f) -> vec3f {
  // At most two siblings await us. After that depth, sample one branch.
  var stack: array<GlassRay, 2>;
  var sp = 0;
  var sum = vec3f(0.0);
  var o = eye; var r = dir;
  var ins = length(eye-P0.bC) < P0.bR && cubicAt((eye-P0.lo)/P0.h) < 0.0;
  var depth = 0u; var thr = vec3f(1.0);
  met = -1.0;
  for (var guard = 0; guard < 260; guard++) {
    let startOrigin = o;
    let b = ballHit(o,r);
    let travel = select(max(b.x,0.0),0.0,ins);
    o += r*travel;
    let t = crossing(o,r,ins,b.y-travel);
    var done = false;
    ${
      core
        ? `
    if (ins) {
      let hit = coreRadiance(o, r, select(t, b.y-travel, t < 0.0));
      if (hit.a >= 0.0) {
        if (guard == 0) { met = hit.a; }
        sum += thr * beer(o,r,hit.a) * hit.rgb;
        done = true;
      }
    }`
        : ""
    }
    if (!done && t < 0.0) {
      sum += thr * rear(startOrigin,r,bg);
      done = true;
    }
    if (!done) {
      if (guard == 0) { met = t; }
      if (ins) { thr *= beer(o,r,t); }
      depth++;
      if (depth > 200u || max(thr.x,max(thr.y,thr.z)) < 0.004) {
        done = true;
      } else {
        let p = o + r*t;
        ${
          secondaryFootprint > 0
            ? `var at = p;
        if (depth > 1u) {
          at += (vec3f(rnd(), rnd(), rnd()) - 0.5) * ${secondaryFootprint} * P0.h;
        }
        let n = normalAt(at);`
            : "let n = normalAt(p);"
        }
        let ei = select(1.0, IOR, ins);
        let et = select(IOR, 1.0, ins);
        let f = dielectricFresnel(min(1.0,abs(dot(n,r))),ei,et);
        let rr = normalize(reflect(r,n));
        let shift = n * select(0.02,-0.02,ins) * P0.h;
        if (f >= 1.0 || (depth > 2u && rnd() < f)) {
          o = p + shift;
          r = rr;
        } else {
          if (depth <= 2u) {
            stack[sp] = GlassRay(p + shift,select(0u,1u,ins),rr,depth,thr*f);
            sp++;
            thr *= 1.0 - f;
          }
          r = dielectricRefract(r.x,r.y,r.z,n.x,n.y,n.z,ei,et).xyz;
          o = p - shift;
          ins = !ins;
        }
      }
    }
    if (done) {
      if (sp == 0) { break; }
      sp--;
      let q = stack[sp];
      o = q.o; r = q.r; ins = q.inside == 1u; depth = q.depth; thr = q.thr;
    }
  }
  return sum;
}
/** The place the camera's ray shows, once trace() has followed it: on the glass
 * or in it, or on the floor. Nothing in w for the sky. */
fn placeMet(eye: vec3f, dir: vec3f) -> vec4f {
  if (met >= 0.0) {
    return vec4f(eye + dir*(max(ballHit(eye,dir).x,0.0) + met),1.0);
  }
  let under = floorHit(eye,dir);
  return vec4f(eye + dir*under.x,select(0.0,1.0,under.y > 0.0));
}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let local = id.xy + P0.dispatchOffset;
  if (any(local >= P0.tile)) { return; }
  let pixel = local + P0.offset;
  let asked = P0.frame == ${GLASS_PLACE}u;
  let extent = vec2f(f32(P0.width),f32(P0.height));
  seed = pcg(pixel.x + pixel.y * P0.width + P0.frame * 26699u);
  let uv = (vec2f(pixel)+0.5)/extent;
  var bg = mix(P0.bgBottom,P0.bgTop,backgroundShapeT(vec2f(uv.x,1.0-uv.y)));
  if (P0.backgroundImageOn != 0u) {
    bg = textureSampleLevel(backdrop, smp, uv, 0.0).rgb;
  }
  let jitter = select(vec2f(rnd(), rnd()), vec2f(0.5), asked);
  let ndc = ((vec2f(pixel) + jitter) / extent * 2.0 - 1.0 - vec2f(2.0 * P0.shiftX, 0.0))*P0.tn;
  var eye = P0.eye;
  var dir = normalize(P0.fw + P0.rt*ndc.x*(extent.x/extent.y) - P0.up*ndc.y);
  if (P0.lens > 0.0 && !asked) {
    let at = P0.lens*lensPoint(pixel.x + pixel.y*P0.width);
    let shift = P0.rt*at.x + P0.up*at.y;
    eye += shift;
    dir = normalize(dir*(P0.focus/dot(dir,P0.fw)) - shift);
  }
  let seen = min(trace(eye,dir,bg),vec3f(4.0));
  let c = fogged(seen,met,bg);
  let i = local.y*P0.tile.x + local.x;
  if (asked) { acc[i] = placeMet(eye,dir); return; }
  if (P0.frame == 0u) { acc[i] = vec4f(c,1.0); }
  else { acc[i] += vec4f(c,1.0); }
}
`
  );
}

export const GLASS_TRACE = glassTraceKernel();
export const GLASS_TRACE_SEALED = glassTraceKernel(GLASS_CORE_TRACE);

/** Read four bytes a pixel, keep linear accumulation resident. */
export const GLASS_RESOLVE =
  UNIFORM +
  /* wgsl */ `
@group(0) @binding(1) var<storage, read> acc: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> pixels: array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= P0.tile)) { return; }
  let i = id.y*P0.tile.x + id.x;
  let v = acc[i];
  let c = pow(max(v.rgb / max(v.a,1.0), vec3f(0.0)), vec3f(1.0/2.2));
  pixels[i] = pack4x8unorm(vec4f(c,1.0));
}
`;
