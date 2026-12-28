/**
 * The 4D WebGPU flame-accumulation backend's PURE side, and its public door:
 * the 4D WGSL kernel source and its point-tiling specialization live here; its
 * byte-layout contracts (`flame-gpu-4d-wire.ts`), the packing functions that
 * turn a plain-object 4D system into the kernel's flat GPU buffers
 * (`flame-gpu-4d-pack.ts`) and the readback converters
 * (`flame-gpu-histogram.ts`) are their own modules, re-exported here. The 4D
 * twin of `flame-gpu.ts`, in the
 * house per-dimension style (`chaos-game-4d.ts`, `flame-4d.ts`,
 * `variations4.ts`): a dedicated, hand-unrolled 4D path that mirrors the 3D
 * module's SHAPE without generalizing it — the genuinely dimension-free
 * pieces ARE imported from there (`WORKGROUP_SIZE`, the histogram bucket
 * layout, `KERNEL_VARIATION_INDEX`, `packVariations`, `writeColorEntry`,
 * `planGpuDispatches`), so the two kernels can never drift on those.
 *
 * All of them are dependency-free and browser-free — plain data
 * in, plain data out — so the layout rules, weight tables, chain seeding,
 * and histogram conversion are all Vitest-testable (`flame-gpu-4d.test.ts`).
 * The WGSL string itself cannot run under Vitest; it is pinned instead by
 * the statistical agreement harness (`src/app/gpu-bench/`, the same equal-N
 * methodology that pins the 3D kernel) against `accumulateFlame4`
 * (`flame-4d.ts`), this kernel's line-for-line CPU reference.
 *
 * For the blend-less systems that can reach a render worker (see
 * {@link packGpuSystem4}'s weight note), parity with `accumulateFlame4` (see
 * that function and `chaos-game-4d.ts`'s `stepOrbit4`): same
 * uniform/weighted transform pick — and the same graph-directed selection
 * one layer over it (`pickIndex4`'s chi path over `buildChaosSelection`'s
 * transferred tables, the escape/entry re-fuse and the sub-orbit re-fuse,
 * per chain — see the 3D kernel's chi note, whose conventions this module
 * takes verbatim) — same 4x4+t affine →
 * blended-`variations4` → kaleidoscope post-rotation step (the 4D
 * symmetry expansion `prepareChaosGame4` performs, packed here exactly as
 * `flame-gpu.ts` packs the 3D one: copy-major slots `k · baseTransformCount +
 * i`, each carrying its copy's 4x4 rotation and a `hasPost` flag), same
 * escape-reseed
 * limit over all four coordinates (NaN-robust for f32, like the 3D kernel),
 * same final-transform adopt-only-if-finite lens, same 20-coefficient
 * rotor+camera projection rows (`clipX`/`clipY`/`clipW`/`sRaw` — see
 * `project4.ts`'s `composeFlameProjection4`), same soft w-slice Gaussian
 * with the point-cloud ghost floor (0.06), same optional slice-relative
 * w-ramp recolor (an affine remap of `s` packed from
 * `project4.ts`'s `sliceColorRemap`, identity when off), the same structural
 * color walk over a per-slot palette index and blend speed (resolved
 * host-side by {@link packGpuSystem4} through `chaos-game.ts`'s
 * `derivedColorIndex`/`DEFAULT_COLOR_SPEED`, the very definitions
 * `prepareChaosGame4` resolves the CPU oracle's with), and the same four
 * `FourDRenderColor` flavors (`color.ts`). Deliberate differences are the
 * 3D kernel's own, unchanged: f32 arithmetic instead of f64, and many
 * independent PCG32 chains instead of one mulberry32 orbit (each on its own
 * per-chain stream — see the 3D kernel's pcgNext doc) —
 * statistically the same render, not a byte-identical one.
 *
 * The optional balloon follows the 4D Points arm's settled PROJECT THEN
 * INVERT semantic: evaluate the plotted 4D point through the frozen rotor to
 * the visible 3D point, sphere-invert that point, then pass the result through
 * the frozen camera. Projecting a 4D inversion would be a different object.
 * Like the 3D histogram twin, the echo is one extra weighted splat into the
 * SAME buckets, with echo-only tint, no radial fade, and deliberately no
 * conformal-magnification term — histogram density already measures how the
 * inversion spreads samples.
 *
 * **Weighted histogram mechanism.** `accumulateFlame4` adds a FRACTIONAL
 * slice weight per hit
 * (`sliceWeight` ∈ [0.06, 1] when the soft w-slice is on), but the GPU
 * histogram is integer (emulated-u64 atomics — WGSL has no f32 atomics).
 * Both dimensions now carry {@link WEIGHT_FIXED_POINT_SCALE} = 256 because
 * the 3D balloon echo is fractional too; here
 * `hits` buckets accumulate `round(weight * 256)` and color buckets
 * accumulate `rgbFixed * round(weight * 256)` (≤ 256 · 256 = 2^16 per add —
 * far inside u32), and {@link convertGpuHistogram4} divides both back out on
 * readback. Slice off ⇒ `weight = 1` ⇒ the factor is exactly 256 and the
 * quantization error is identically the 3D kernel's (≤ 1/512 per channel per
 * hit); slice on ⇒ the weight itself quantizes to 1/512 too — invisible
 * under the log-density tonemap, and pinned by the agreement harness.
 *
 * The progressive display downsample needs NO 4D variant:
 * `FLAME_GPU_DOWNSAMPLE_WGSL` (`flame-gpu-downsample.ts`) reads the same scaled 8-word
 * histogram layout in both dimensions. The dimension-named converter stays
 * as the public 4D seam even though its scale is now shared.
 */
import { CHAOS_SUB_ORBIT_POINTS, WARMUP_ITERATIONS } from "./chaos-game";
import {
  POSITION_COLOR_OFFSET,
  POSITION_COLOR_SCALE,
  W_RAMP_BRIGHTNESS_FLOOR,
  W_RAMP_EXPONENT,
  W_RAMP_GRAY,
} from "./color";
import { SLICE_GHOST_FLOOR } from "./project4";
import { pointTilingGpuWgsl } from "./point-tiling-gpu";
import type { PackedGpuPointTiling } from "./point-tiling-gpu";
import { BIPOLAR_SAFE_TERM } from "./variations";
import { MAX_SHAPE_PARTS } from "./shapes";
import {
  COLOR_FIXED_POINT_SCALE,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./flame-gpu-wire";

/**
 * Fixed-point scale for the soft w-slice weight (see the module doc): the
 * kernel adds `round(weight * 256)` to `hits` and `rgbFixed * round(weight *
 * 256)` to each color channel, and {@link convertGpuHistogram4} divides both
 * back out. 256 quantizes the weight to ≤ 1/512 absolute error per hit —
 * the same bound the 3D kernel's color fixed point already carries.
 */
export { WEIGHT_FIXED_POINT_SCALE } from "./flame-gpu";
export {
  CHAIN4_STRIDE_BYTES,
  KERNEL_COLOR_KIND,
  PARAMS4_BYTES,
  PARAMS4_ITERS_OFFSET_BYTES,
  SLOT4_STRIDE_BYTES,
} from "./flame-gpu-4d-wire";
export {
  packGpuChains4,
  packGpuParams4,
  packGpuSystem4,
} from "./flame-gpu-4d-pack";
export type {
  GpuFlameSystemSpec4,
  GpuParams4Fields,
  PackedGpuSystem4,
} from "./flame-gpu-4d-pack";
export {
  convertGpuDisplayHistogram4,
  convertGpuHistogram4,
} from "./flame-gpu-histogram";

export const FLAME_GPU_KERNEL_4D_WGSL = /* wgsl */ `
const ESCAPE_LIMIT: f32 = 50.0;
const PI: f32 = 3.14159265358979;
const EPS: f32 = 1e-12;
const FLAM3_EPS: f32 = 1e-10;
// log10(2): twintrian's log10, which WGSL lacks, as log2(x)·log10(2).
const LOG10_2: f32 = 0.301029995663981;
// The flame's ghost-context slice floor — project4.ts's SLICE_GHOST_FLOOR
// (the point-cloud view's floor, NOT the solid render's 0), interpolated in.
const SLICE_FLOOR: f32 = ${SLICE_GHOST_FLOOR};

struct Params {
  projX: vec4f,
  projY: vec4f,
  projW: vec4f,
  projS: vec4f,
  projC: vec4f,
  center4: vec4f,
  negColor: vec4f,
  posColor: vec4f,
  width: u32,
  height: u32,
  transformCount: u32,
  baseTransformCount: u32,
  itersPerInvocation: u32,
  colorKind: u32,
  weighted: u32,
  hasFinal: u32,
  numChains: u32,
  totalWeight: f32,
  invWAmp: f32,
  sliceOn: u32,
  sliceCenter: f32,
  sliceWidth: f32,
  minD: f32,
  invRadiusRange: f32,
  sliceColorShift: f32,
  sliceColorInvScale: f32,
  echoWeight: f32,
  echoRho: f32,
  echoProjX: vec4f,
  echoProjY: vec4f,
  echoProjZ: vec4f,
  echoProjC: vec4f,
  echoCameraX: vec4f,
  echoCameraY: vec4f,
  echoCameraW: vec4f,
  echoCenterR2: vec4f,
  echoTintStrength: vec4f,
  echoPaletteEnabled: u32,
  scheduleCount: u32,
  scheduleDepth: u32,
  scheduleWeighted: u32,
  scheduleTotalWeight: f32,
  chaosEnabled: u32,
  emitterOverlapAttempts: u32,
  depthZ: f32,
  colorMin: vec4f,
  colorInvRangeGamma: vec4f,
  axisX: vec4f,
  axisY: vec4f,
  axisZ: vec4f,
  uniformColor: vec4f,
}

// flame-gpu.ts's EmitterPart verbatim — the shape vocabulary is 3D always,
// so a slot's condensation-part data needs no dimensional lift.
struct EmitterPart {
  kindParams0: vec4f,
  params1: vec4f,
  poseOffsetScale: vec4f,
  rot0: vec4f,
  rot1: vec4f,
  rot2: vec4f,
}

struct Slot {
  rowX: vec4f,
  rowY: vec4f,
  rowZ: vec4f,
  rowW: vec4f,
  trans: vec4f,
  postX: vec4f,
  postY: vec4f,
  postZ: vec4f,
  postW: vec4f,
  varWeights: array<vec4f, 5>,
  varTypes: array<vec4u, 5>,
  varCount: u32,
  hasPost: u32,
  cumWeight: f32,
  colorIndex: f32,
  colorSpeed: f32,
  // 1 - the map's plot weight — the 3D Slot's plotHide verbatim: the
  // complement, so the zero default reads as fully visible.
  plotHide: f32,
  _pad1: f32,
  _pad2: f32,
  // The 3D Slot's fold lane verbatim — the fold family's authored
  // lengths indexed by type - 12, (minRadius^2, fixedRadius^2, boxLimit).
  foldRadii: array<vec4f, 3>,
  // Shape-emitter (condensation) block — the 3D Slot's entry verbatim
  // (byte-layout doc): emitterFlag gates applySlot's whole branch, 0
  // (every pre-emitter slot) the byte-identical old path.
  emitterFlag: u32,
  emitterPartCount: u32,
  emitterTotalWeight: f32,
  emitterFallbackPart: u32,
  emitterParts: array<EmitterPart, ${MAX_SHAPE_PARTS}>,
  // The parametric julia family and curl's authored parameters — the 3D
  // Slot's lane verbatim, indexed by type - 17, (power, dist) / (c1, c2).
  // Appended AFTER the emitter block so every pre-julia offset stays
  // byte-identical.
  varParams: array<vec4f, 3>,
  // The POST stage's translation — the composed affine's Rot_k · P.t,
  // appended at the struct's end (the varParams append's discipline) because
  // the four post rows are FULL 4x4 rows with no spare lane. Zero for a
  // rotation-only stage, byte-identical to the pre-post wire.
  postTrans: vec4f,
  // Preserve the complete 1232-byte pre-widening Slot4 as a frozen prefix.
  varWeightsExtra: array<vec4f, 2>,
  varTypesExtra: array<vec4u, 2>,
  // SPARSE LANES — appended past the complete legacy struct, which stays a
  // frozen prefix (its per-type lanes, foldRadii and varParams are written
  // zero and never read). laneCount active entries; lane v's weight is
  // laneWeights[v >> 2][v & 3], its code laneTypes[...] = type |
  // (paramOffset << 16), its parameters paramPool floats from paramOffset
  // (writeSlotLanes; MAX_SLOT_LANES and MAX_SLOT_PARAM_FLOATS size them).
  laneCount: u32,
  // flam3's pre_blur stage weight (writeSlotLanes; 0 = none, the pad's
  // old zero) — the lane block's first pad word, so no offset moves.
  preBlurWeight: f32,
  _lanePad1: u32,
  _lanePad2: u32,
  laneWeights: array<vec4f, ${MAX_SLOT_LANES / 4}>,
  laneTypes: array<vec4u, ${MAX_SLOT_LANES / 4}>,
  paramPool: array<vec4f, ${MAX_SLOT_PARAM_FLOATS / 4}>,
}

// "aux", not "meta": meta is a WGSL reserved identifier (3D kernel's note).
struct Chain {
  pos: vec4f,
  aux: vec4u,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> slots: array<Slot>;
@group(0) @binding(2) var<storage, read> colors: array<vec4u, 256>;
@group(0) @binding(3) var<storage, read_write> chains: array<Chain>;
@group(0) @binding(4) var<storage, read_write> hist: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read> echoColors: array<vec4u, 256>;
// Graph-directed selection rows (flame-gpu.ts's packChaosRowsTable layout),
// read only when params.chaosEnabled is 1; a chi-free document aliases this
// binding to colors exactly as an echo-less one aliases binding 5.
@group(0) @binding(6) var<storage, read> chaosRows: array<f32>;
// Shape-emitter triangle tables: the 3D kernel's frozen binding 7 verbatim.
@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;

// Warmup dispatches run a PLOT=false specialization of this same pipeline —
// iterate the orbit without recording, like the CPU's unrecorded warmup.
override PLOT: bool = true;
// The host specializes this false only when every prepared emitter has at
// most one part. That makes the bounded overlap sampler and its containment
// call graph statically unreachable in the common case, so pipeline
// compilation can eliminate their loop/register cost entirely. The true
// default preserves full semantics for direct consumers of this WGSL.
override MULTI_PART_EMITTERS: bool = true;

// Emulated-u64 accumulate — identical to the 3D kernel's addU64 (see that
// kernel's doc for the carry-detection argument).
fn addU64(base: u32, v: u32) {
  let old = atomicAdd(&hist[base], v);
  if (old > 0xFFFFFFFFu - v) {
    atomicAdd(&hist[base + 1u], 1u);
  }
}

fn depositClip(clipX: f32, clipY: f32, clipW: f32, rgb: vec3u, weightFix: u32) {
  if (clipW <= 0.0 || weightFix == 0u) {
    return;
  }
  let ndcX = clipX / clipW;
  let ndcY = clipY / clipW;
  let col = i32(floor((ndcX + 1.0) * 0.5 * f32(params.width)));
  let row = i32(floor((1.0 - ndcY) * 0.5 * f32(params.height)));
  if (col < 0 || col >= i32(params.width) || row < 0 || row >= i32(params.height)) {
    return;
  }
  let bucket = (u32(row) * params.width + u32(col)) * 8u;
  addU64(bucket, weightFix);
  addU64(bucket + 2u, rgb.x * weightFix);
  addU64(bucket + 4u, rgb.y * weightFix);
  addU64(bucket + 6u, rgb.z * weightFix);
}

fn depositPrimary(p: vec4f, rgb: vec3u, weightFix: u32) {
  depositClip(
    dot(params.projX, p) + params.projC.x,
    dot(params.projY, p) + params.projC.y,
    dot(params.projW, p) + params.projC.z,
    rgb,
    weightFix,
  );
}

fn depositEcho(p: vec3f, rgb: vec3u, weightFix: u32) {
  depositClip(
    dot(params.echoCameraX.xyz, p) + params.echoCameraX.w,
    dot(params.echoCameraY.xyz, p) + params.echoCameraY.w,
    dot(params.echoCameraW.xyz, p) + params.echoCameraW.w,
    rgb,
    weightFix,
  );
}

// PCG-RXS-M-XS 32 with per-chain streams — identical to the 3D kernel's
// (see its stream-selector doc); here the odd increment rides in
// aux.z, since aux.y already carries the bitcast color coordinate.
fn pcgNext(rng: ptr<function, vec2u>) -> u32 {
  let s = (*rng).x * 747796405u + (*rng).y;
  (*rng).x = s;
  let word = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (word >> 22u) ^ word;
}

// [0, 1) — identical to the 3D kernel's (top 24 bits, strictly below 1).
fn rand01(rng: ptr<function, vec2u>) -> f32 {
  return f32(pcgNext(rng) >> 8u) * (1.0 / 16777216.0);
}

// --- shape emitter (condensation) sampling ----------------------------
// The 3D kernel's whole emitter section VERBATIM: the shape vocabulary is
// 3D always (shapes.ts's own parity statement), so this dimension's
// sampling is byte-for-byte the 3D kernel's — see that module's copy of
// this comment block for the RNG-parity/no-rejection-loops contract this
// section follows. applySlot below is the one place that differs,
// embedding the vec3f sample at w = 0 before this slot's 4D affine poses
// it (stepOrbit4's own emitter branch).

// chaos-game.ts's createEmitterStream (mulberry32), restated for the
// DERIVED stream — kept separate from the primary PCG stream (pcgNext/
// rand01) above; see this section's own doc for the output-normalization
// note (rand01's top-24-bit convention, not mulberry32's raw division).
fn emitterNext(state: ptr<function, u32>) -> f32 {
  *state = (*state) + 0x6d2b79f5u;
  let seed = *state;
  var t: u32 = (seed ^ (seed >> 15u)) * (1u | seed);
  t = (t + ((t ^ (t >> 7u)) * (61u | t))) ^ t;
  return f32((t ^ (t >> 14u)) >> 8u) * (1.0 / 16777216.0);
}

// shapes.ts's drawBall: cbrt-radius, cosine-uniform direction — exact,
// constant-draw (3), no rejection.
fn emitterDrawBall(state: ptr<function, u32>) -> vec3f {
  let r = pow(emitterNext(state), 1.0 / 3.0);
  let ct = 2.0 * emitterNext(state) - 1.0;
  let st = sqrt(max(0.0, 1.0 - ct * ct));
  let ph = 2.0 * PI * emitterNext(state);
  return vec3f(r * st * cos(ph), r * st * sin(ph), r * ct);
}

fn emitterDrawSphere(state: ptr<function, u32>, radius: f32) -> vec3f {
  return emitterDrawBall(state) * radius;
}

fn emitterDrawBox(state: ptr<function, u32>, half: vec3f) -> vec3f {
  return vec3f(
    (2.0 * emitterNext(state) - 1.0) * half.x,
    (2.0 * emitterNext(state) - 1.0) * half.y,
    (2.0 * emitterNext(state) - 1.0) * half.z,
  );
}

// shapes.ts's torus sampler's rho/theta exactly, phi's conditional density
// (1 + e*cos(phi)) / (2*PI) inverted by a fixed six-step Newton iteration
// on its Kepler-shaped CDF instead of the CPU's accept-reject on phi — see
// the 3D kernel's own emitterDrawTorus doc for the full derivation.
fn emitterDrawTorus(state: ptr<function, u32>, major: f32, minor: f32) -> vec3f {
  let th = 2.0 * PI * emitterNext(state);
  let rho = minor * sqrt(emitterNext(state));
  let e = clamp(rho / max(major, 1e-9), 0.0, 1.0);
  let m = 2.0 * PI * emitterNext(state);
  var phi = m;
  for (var i = 0u; i < 6u; i++) {
    let f = phi + e * sin(phi) - m;
    let fp = 1.0 + e * cos(phi);
    phi = phi - f / max(fp, 1e-6);
  }
  let rad = major + rho * cos(phi);
  return vec3f(rad * cos(th), rad * sin(th), rho * sin(phi));
}

// shapes.ts's capsule sampler: cylinder-vs-cap pick, then each branch's
// own constant-draw closed form; the orthonormal basis (wz, u, v)
// re-derived on device from (a, b).
fn emitterDrawCapsule(state: ptr<function, u32>, a: vec3f, b: vec3f, r: f32) -> vec3f {
  let ba = b - a;
  let len = length(ba);
  var wz = vec3f(0.0, 0.0, 1.0);
  if (len > 0.0) {
    wz = ba / len;
  }
  var pick = vec3f(1.0, 0.0, 0.0);
  if (abs(wz.x) >= 0.9) {
    pick = vec3f(0.0, 1.0, 0.0);
  }
  var u = cross(wz, pick);
  u = u / length(u);
  let v = cross(wz, u);
  let vCyl = PI * r * r * len;
  let vCaps = (4.0 / 3.0) * PI * r * r * r;
  if (emitterNext(state) * (vCyl + vCaps) < vCyl) {
    let t = emitterNext(state) * len;
    let rho = r * sqrt(emitterNext(state));
    let phi = 2.0 * PI * emitterNext(state);
    return a + wz * t + u * (rho * cos(phi)) + v * (rho * sin(phi));
  }
  let bp = emitterDrawBall(state) * r;
  var end = a;
  if (dot(bp, wz) >= 0.0) {
    end = b;
  }
  return end + bp;
}

// The gear profile's host-built triangle-area CDF
// (flame-gpu.ts's buildGearTriangleTable, this module's binding-7 entry).
fn emitterDrawGear(state: ptr<function, u32>, tableOffset: u32, triCount: u32, halfHeight: f32) -> vec3f {
  let total = emitterTriangleTable[tableOffset + triCount - 1u];
  let needle = emitterNext(state) * total;
  var lo = 0u;
  var hi = triCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < emitterTriangleTable[tableOffset + mid]) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  let vBase = tableOffset + triCount + lo * 6u;
  let v0 = vec2f(emitterTriangleTable[vBase], emitterTriangleTable[vBase + 1u]);
  let v1 = vec2f(emitterTriangleTable[vBase + 2u], emitterTriangleTable[vBase + 3u]);
  let v2 = vec2f(emitterTriangleTable[vBase + 4u], emitterTriangleTable[vBase + 5u]);
  let su = sqrt(emitterNext(state));
  let u2 = emitterNext(state);
  let aw = 1.0 - su;
  let bw = (1.0 - u2) * su;
  let cw = u2 * su;
  let xy = v0 * aw + v1 * bw + v2 * cw;
  let z = (2.0 * emitterNext(state) - 1.0) * halfHeight;
  return vec3f(xy.x, xy.y, z);
}

fn emitterDrawMesh(state: ptr<function, u32>, tableOffset: u32, triCount: u32) -> vec3f {
  let total = emitterTriangleTable[tableOffset + triCount - 1u];
  let needle = emitterNext(state) * total;
  var lo = 0u;
  var hi = triCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < emitterTriangleTable[tableOffset + mid]) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  let vBase = tableOffset + triCount + lo * 9u;
  let v0 = vec3f(
    emitterTriangleTable[vBase],
    emitterTriangleTable[vBase + 1u],
    emitterTriangleTable[vBase + 2u],
  );
  let v1 = vec3f(
    emitterTriangleTable[vBase + 3u],
    emitterTriangleTable[vBase + 4u],
    emitterTriangleTable[vBase + 5u],
  );
  let v2 = vec3f(
    emitterTriangleTable[vBase + 6u],
    emitterTriangleTable[vBase + 7u],
    emitterTriangleTable[vBase + 8u],
  );
  let su = sqrt(emitterNext(state));
  let u2 = emitterNext(state);
  return v0 * (1.0 - su) + v1 * ((1.0 - u2) * su) + v2 * (u2 * su);
}

// Dispatch one EmitterPart's own primitive sampler, then pose it exactly
// as shapes.ts's toWorld: scale, rotate (row-major forward 3x3), offset.
fn emitterSamplePart(state: ptr<function, u32>, part: EmitterPart) -> vec3f {
  let kind = u32(part.kindParams0.x);
  var local: vec3f;
  switch kind {
    case 0u: { // sphere: kindParams0.y = radius.
      local = emitterDrawSphere(state, part.kindParams0.y);
    }
    case 1u: { // box: kindParams0.yzw = half extents.
      local = emitterDrawBox(state, part.kindParams0.yzw);
    }
    case 2u: { // torus: kindParams0.y = major, .z = minor.
      local = emitterDrawTorus(state, part.kindParams0.y, part.kindParams0.z);
    }
    case 3u: { // capsule: kindParams0.yzw = a, params1.xyz = b, .w = radius.
      local = emitterDrawCapsule(state, part.kindParams0.yzw, part.params1.xyz, part.params1.w);
    }
    case 4u: { // gear: kindParams0.y = tableOffset, .z = triCount, .w = halfHeight.
      local = emitterDrawGear(state, u32(part.kindParams0.y), u32(part.kindParams0.z), part.kindParams0.w);
    }
    case 5u: { // mesh: kindParams0.y = tableOffset, .z = triCount.
      local = emitterDrawMesh(state, u32(part.kindParams0.y), u32(part.kindParams0.z));
    }
    default: {
      local = vec3f(0.0);
    }
  }
  let scaled = local * part.poseOffsetScale.w;
  let rotated = vec3f(
    dot(part.rot0.xyz, scaled),
    dot(part.rot1.xyz, scaled),
    dot(part.rot2.xyz, scaled),
  );
  return rotated + part.poseOffsetScale.xyz;
}

fn emitterSdBox2(p: vec2f, b: vec2f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}

fn emitterSdBox3(p: vec3f, b: vec3f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec3f(0.0))) + min(max(d.x, max(d.y, d.z)), 0.0);
}

// shapes.ts's partSdf containment predicate over the generic packed part.
// Sampling uses the FORWARD rotation rows above; containment deliberately
// multiplies by their TRANSPOSE, the inverse of the orthonormal pose.
fn emitterPartContains(part: EmitterPart, world: vec3f) -> bool {
  let kind = u32(part.kindParams0.x);
  if (kind == 5u) { // Meshes carry surface measure and contain no candidate.
    return false;
  }
  let shifted = world - part.poseOffsetScale.xyz;
  let local = vec3f(
    part.rot0.x * shifted.x + part.rot1.x * shifted.y + part.rot2.x * shifted.z,
    part.rot0.y * shifted.x + part.rot1.y * shifted.y + part.rot2.y * shifted.z,
    part.rot0.z * shifted.x + part.rot1.z * shifted.y + part.rot2.z * shifted.z,
  ) / part.poseOffsetScale.w;
  var d = 1.0;
  switch kind {
    case 0u: { // sphere
      d = length(local) - part.kindParams0.y;
    }
    case 1u: { // box
      d = emitterSdBox3(local, part.kindParams0.yzw);
    }
    case 2u: { // torus
      let q = vec2f(length(local.xy) - part.kindParams0.y, local.z);
      d = length(q) - part.kindParams0.z;
    }
    case 3u: { // capsule
      let pa = local - part.kindParams0.yzw;
      let ba = part.params1.xyz - part.kindParams0.yzw;
      let h = clamp(dot(pa, ba) / max(dot(ba, ba), EPS), 0.0, 1.0);
      d = length(pa - ba * h) - part.params1.w;
    }
    case 4u: { // gear: params1 = radius, tooth.xy, hole; rot1.w = sector.
      let lp = length(local.xy);
      let seg = part.rot1.w;
      let a0 = atan2(local.y, local.x) + seg * 0.5;
      let a1 = a0 - seg * floor(a0 / seg) - seg * 0.5;
      let gp = vec2f(cos(a1) * lp - part.params1.x, sin(a1) * lp);
      var g = min(lp - part.params1.x, emitterSdBox2(gp, part.params1.yz));
      if (part.params1.w > 0.0) {
        g = max(g, part.params1.w - lp);
      }
      let wz = abs(local.z) - part.kindParams0.w;
      let outside = max(vec2f(g, wz), vec2f(0.0));
      d = min(max(g, wz), 0.0) + length(outside);
    }
    default: {
      d = 1.0;
    }
  }
  return d <= 0.0;
}

fn emitterPickPart(state: ptr<function, u32>, slotIdx: u32, partCount: u32) -> u32 {
  let needle = emitterNext(state) * slots[slotIdx].emitterTotalWeight;
  var lo = 0u;
  var hi = partCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < slots[slotIdx].emitterParts[mid].rot0.w) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  return lo;
}

// The 3D kernel's bounded min-index acceptance verbatim. The single-part
// path preserves the old derived-stream sequence; a multi-part slot gets at
// most 64 weighted proposals and then one fresh positive-measure fallback.
fn emitterSampleSlot(state: ptr<function, u32>, slotIdx: u32) -> vec3f {
  let partCount = slots[slotIdx].emitterPartCount;
  if (!MULTI_PART_EMITTERS || partCount <= 1u) {
    return emitterSamplePart(state, slots[slotIdx].emitterParts[0]);
  }
  // Hoist the host-packed 64 into a function-local countdown. Unlike a WGSL
  // const loop bound, this runtime uniform cannot invite a compiler to unroll
  // the large sampler/containment body 64 times.
  var attemptsLeft = params.emitterOverlapAttempts;
  loop {
    if (attemptsLeft == 0u) {
      break;
    }
    attemptsLeft -= 1u;
    let pick = emitterPickPart(state, slotIdx, partCount);
    let candidate = emitterSamplePart(state, slots[slotIdx].emitterParts[pick]);
    // Surface-measure meshes neither shadow nor are shadowed. Their selected
    // candidate is accepted directly, matching prepareShapeSampler.
    if (u32(slots[slotIdx].emitterParts[pick].kindParams0.x) == 5u) {
      return candidate;
    }
    var shadowed = false;
    for (var earlier = 0u; earlier < pick; earlier++) {
      if (emitterPartContains(slots[slotIdx].emitterParts[earlier], candidate)) {
        shadowed = true;
        break;
      }
    }
    if (!shadowed) {
      return candidate;
    }
  }
  return emitterSamplePart(
    state,
    slots[slotIdx].emitterParts[slots[slotIdx].emitterFallbackPart],
  );
}

// One float of a slot's parameter pool — lane-relative index po + k,
// through the storage reference (applySlot's portability note), the
// flattened vec4 arithmetic every lane array here uses.
fn slotParam(slotIdx: u32, i: u32) -> f32 {
  return slots[slotIdx].paramPool[i >> 2u][i & 3u];
}

// C's pow for x >= 0 (the |cos|/|sin| and radius bases of super_shape and
// power). WGSL leaves pow(0, y <= 0) undefined and computes pow as
// exp2(y·log2 x), so pow(1, ±inf) would be NaN; C's answers are spelled out.
// C's pow(0, y < 0) is +inf, which WGSL cannot write (an inf constant is a
// compile error and a runtime non-finite is indeterminate), so it is the
// largest finite f32 — every consumer escapes or divides it away the same.
fn flam3Pow(x: f32, y: f32) -> f32 {
  if (x == 1.0 || y == 0.0) {
    return 1.0;
  }
  if (x > 0.0) {
    return pow(x, y);
  }
  if (y > 0.0) {
    return 0.0;
  }
  return 0x1.fffffep+127f;
}

// The 4D variation registry (variations4.ts's VARIATIONS4), case-indexed by
// flame-gpu.ts's KERNEL_VARIATION_INDEX — the same table as the 3D kernel,
// lifted per variations4.ts's own convention: radial warps (spherical,
// bubble) and swirl use the FULL 4D radius, angular warps act in the
// xy-plane and carry z AND w through, sinusoidal folds all four axes.
// Parameters come off the lane's pool slice at po, the 3D kernel's reads.
fn applyVariation(
  t: u32,
  p: vec4f,
  rng: ptr<function, vec2u>,
  slotIdx: u32,
  po: u32,
  ringsDx: f32,
  laneWeight: f32,
) -> vec4f {
  switch t {
    case 0u: { // linear
      return p;
    }
    case 1u: { // sinusoidal
      return sin(p);
    }
    case 2u: { // spherical — full 4D radius.
      let c = 1.0 / (dot(p, p) + EPS);
      return p * c;
    }
    case 3u: { // swirl — angle from the FULL 4D squared radius; z, w carried.
      let r2 = dot(p, p);
      let s = sin(r2);
      let c = cos(r2);
      return vec4f(p.x * s - p.y * c, p.x * c + p.y * s, p.z, p.w);
    }
    case 4u: { // horseshoe
      let c = 1.0 / (length(p.xy) + EPS);
      return vec4f(c * (p.x - p.y) * (p.x + p.y), c * 2.0 * p.x * p.y, p.z, p.w);
    }
    case 5u: { // polar
      let rp = length(p.xy);
      return vec4f(atan2(p.y, p.x) / PI, rp - 1.0, p.z, p.w);
    }
    case 6u: { // handkerchief
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec4f(rp * sin(th + rp), rp * cos(th - rp), p.z, p.w);
    }
    case 7u: { // heart
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec4f(rp * sin(th * rp), -rp * cos(th * rp), p.z, p.w);
    }
    case 8u: { // disc
      let rp = length(p.xy);
      let th = atan2(p.y, p.x) / PI;
      let pr = PI * rp;
      return vec4f(th * sin(pr), th * cos(pr), p.z, p.w);
    }
    case 9u: { // spiral
      let rp = length(p.xy);
      let c = 1.0 / (rp + EPS);
      let th = atan2(p.y, p.x);
      return vec4f(c * (cos(th) + sin(rp)), c * (sin(th) - cos(rp)), p.z, p.w);
    }
    case 10u: { // bubble — full 4D radius.
      let c = 4.0 / (dot(p, p) + 4.0);
      return p * c;
    }
    case 11u: { // julia — draws one bit, like the CPU's rng() < 0.5.
      let rq = sqrt(length(p.xy));
      var th = atan2(p.y, p.x) / 2.0;
      if (rand01(rng) >= 0.5) {
        th += PI;
      }
      return vec4f(rq * cos(th), rq * sin(th), p.z, p.w);
    }
    case 12u: { // boxfold — per-axis reflection off the |t| = fr.z planes.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return 2.0 * clamp(p, vec4f(-fr.z), vec4f(fr.z)) - p;
    }
    case 13u: { // spherefold — ball fold, fr = (mR2, fR2, wall).
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return p * (fr.y / clamp(dot(p, p), fr.x, fr.y));
    }
    case 14u: { // mandelbox — spherefold after boxfold, one variation.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      let b = 2.0 * clamp(p, vec4f(-fr.z), vec4f(fr.z)) - p;
      return b * (fr.y / clamp(dot(b, b), fr.x, fr.y));
    }
    case 15u: { // qsquare — quaternion square; p.x is the real part, p.yzw = (i, j, k).
      return vec4f(p.x * p.x - dot(p.yzw, p.yzw), 2.0 * p.x * p.yzw);
    }
    case 16u: { // bulb — triplex 8th power on x/y/z, w carried through.
      // variations4.ts's bulb term for term: triplex numbers have no 4D
      // structure, so the fourth coordinate rides along untouched, exactly
      // as it does for the angular warps.
      let a = p.x * p.x + p.y * p.y;
      let r2 = a + p.z * p.z;
      let z2 = p.z * p.z;
      let r4 = r2 * r2;
      let zOut = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 + 160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
      let s = 128.0 * z2 * z2 * z2 * p.z - 192.0 * z2 * z2 * p.z * r2 + 80.0 * z2 * p.z * r4 - 8.0 * p.z * r4 * r2;
      let rho = sqrt(a);
      let inv = select(0.0, 1.0 / rho, rho > 0.0);
      let u1 = p.x * inv;
      let v1 = p.y * inv;
      let u2 = u1 * u1 - v1 * v1;
      let v2 = 2.0 * u1 * v1;
      let u4 = u2 * u2 - v2 * v2;
      let v4 = 2.0 * u2 * v2;
      let u8 = u4 * u4 - v4 * v4;
      let v8 = 2.0 * u4 * v4;
      return vec4f(rho * s * u8, rho * s * v8, zOut, p.w);
    }
    case 17u: { // julian — the 3D kernel's log-spiral sector sweep, one
      // dimension up: an xy-plane warp, so z AND w carry through untouched
      // (the angular warps' lift) and the x/y arithmetic is the 3D case's
      // term for term. vp = (power, dist). Exactly ONE rand01 draw, matching
      // the CPU closure's single rng() call.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = trunc(abs(vp.x) * rand01(rng));
      let theta = (atan2(p.y, p.x) + 2.0 * PI * t) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec4f(r * cos(theta), r * sin(theta), p.z, p.w);
    }
    case 18u: { // juliascope — julian's machinery, angle sign flipped by
      // branch parity (flam3 var33): even branches keep +atan2, odd ones
      // flip to −atan2, both divided by power. One rand01 draw, like julian.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = u32(trunc(abs(vp.x) * rand01(rng)));
      let a = atan2(p.y, p.x);
      let theta = (2.0 * PI * f32(t) + select(a, -a, (t & 1u) == 1u)) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec4f(r * cos(theta), r * sin(theta), p.z, p.w);
    }
    case 19u: { // curl — the complex reciprocal over the xy-plane; z AND w
      // carried through. flam3 var46 term for term, the divisor's EPS floor
      // the 3D kernel's own.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let re = 1.0 + vp.x * p.x + vp.y * (p.x * p.x - p.y * p.y);
      let im = vp.x * p.y + 2.0 * vp.y * p.x * p.y;
      let r = 1.0 / (re * re + im * im + EPS);
      return vec4f((p.x * re + p.y * im) * r, (p.y * re - p.x * im) * r, p.z, p.w);
    }
    case 20u: { // bipolar — flam3 var55 over xy; z and w carried.
      let shift = slotParam(slotIdx, po);
      let r2 = dot(p.xy, p.xy);
      let t = r2 + 1.0;
      var y = 0.5 * atan2(2.0 * p.y, r2 - 1.0) - 0.5 * PI * shift;
      if (y > 0.5 * PI) {
        let d = y + 0.5 * PI;
        y = -0.5 * PI + d - trunc(d / PI) * PI;
      } else if (y < -0.5 * PI) {
        let d = 0.5 * PI - y;
        y = 0.5 * PI - (d - trunc(d / PI) * PI);
      }
      let numerator = t + 2.0 * p.x;
      let denominator = t - 2.0 * p.x;
      var logRatio: f32;
      if (numerator > 0.0 && denominator > 0.0) {
        logRatio = log(numerator / denominator);
      } else {
        // Shared CPU/GPU exact-focus extension. 1e-30 stays normal on f32
        // devices, avoiding implementation-dependent subnormal flushing.
        logRatio = log(max(numerator, ${BIPOLAR_SAFE_TERM})) - log(max(denominator, ${BIPOLAR_SAFE_TERM}));
      }
      return vec4f(
        (0.5 / PI) * logRatio,
        (2.0 / PI) * y,
        p.z,
        p.w,
      );
    }
    case 21u: { // diamond — flam3 var11 over xy; z and w carried.
      let r = length(p.xy);
      let invR = select(0.0, 1.0 / r, r > 0.0);
      return vec4f(p.x * invR * cos(r), p.y * invR * sin(r), p.z, p.w);
    }
    case 22u: { // ex — flam3 var12 over xy; z and w carried.
      let r = length(p.xy);
      let a = atan2(p.x, p.y);
      let n0 = sin(a + r);
      let n1 = cos(a - r);
      let m0 = n0 * n0 * n0 * r;
      let m1 = n1 * n1 * n1 * r;
      return vec4f(m0 + m1, m0 - m1, p.z, p.w);
    }
    case 23u: { // pdj — flam3 var24; z and w carried.
      let pdj = vec4f(
        slotParam(slotIdx, po),
        slotParam(slotIdx, po + 1u),
        slotParam(slotIdx, po + 2u),
        slotParam(slotIdx, po + 3u),
      );
      return vec4f(
        sin(pdj.x * p.y) - cos(pdj.y * p.x),
        sin(pdj.z * p.x) - cos(pdj.w * p.y),
        p.z,
        p.w,
      );
    }
    case 24u: { // rings — flam3 var21; ringsDx = trans.x² + EPS.
      let radius = length(p.xy);
      let d = radius + ringsDx;
      let ringRadius = d - trunc(d / (2.0 * ringsDx)) * (2.0 * ringsDx) - ringsDx + radius * (1.0 - ringsDx);
      let invR = select(0.0, 1.0 / radius, radius > 0.0);
      return vec4f(p.y * invR * ringRadius, p.x * invR * ringRadius, p.z, p.w);
    }
    case 25u: { // fisheye — flam3 var16, written (y, x); z and w carried.
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec4f(r * p.y, r * p.x, p.z, p.w);
    }
    case 26u: { // waves — flam3 var15 on the slot's own pre-affine: c10 =
      // rowX.y, c11 = rowY.y, c20 = trans.x, c21 = trans.y.
      let c10 = slots[slotIdx].rowX.y;
      let c11 = slots[slotIdx].rowY.y;
      let c20 = slots[slotIdx].trans.x;
      let c21 = slots[slotIdx].trans.y;
      let dx2 = 1.0 / (c20 * c20 + FLAM3_EPS);
      let dy2 = 1.0 / (c21 * c21 + FLAM3_EPS);
      return vec4f(p.x + c10 * sin(p.y * dx2), p.y + c11 * sin(p.x * dy2), p.z, p.w);
    }
    case 27u: { // gaussian_blur — flam3 var35: FIVE draws, angle first.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0;
      return vec4f(r * cos(ang), r * sin(ang), p.z, p.w);
    }
    case 28u: { // rectangles — flam3 var40; pool (x, y), 0 passes an axis.
      let rx = slotParam(slotIdx, po);
      let ry = slotParam(slotIdx, po + 1u);
      var ox = p.x;
      var oy = p.y;
      if (rx != 0.0) {
        ox = (2.0 * floor(p.x / rx) + 1.0) * rx - p.x;
      }
      if (ry != 0.0) {
        oy = (2.0 * floor(p.y / ry) + 1.0) * ry - p.y;
      }
      return vec4f(ox, oy, p.z, p.w);
    }
    case 29u: { // blur — flam3 var34: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec4f(r * cos(ang), r * sin(ang), p.z, p.w);
    }
    case 30u: { // cylinder — flam3 var29; z and w carried.
      return vec4f(sin(p.x), p.y, p.z, p.w);
    }
    case 31u: { // hyperbolic — flam3 var10; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let d = r + FLAM3_EPS;
      return vec4f(p.x / r / d, p.y / r * d, p.z, p.w);
    }
    case 32u: { // rings2 — flam3 var26; pool (dx = val² + EPS). flam3's
      // (int) cast is x86's: out of range (or NaN) is INT_MIN, which WGSL's
      // saturating f32→i32 would not give, so it is spelled out.
      let dx = slotParam(slotIdx, po);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let q = (r + dx) / (2.0 * dx);
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let R = r - 2.0 * dx * n + r * (1.0 - dx);
      return vec4f(p.x / r * R, p.y / r * R, p.z, p.w);
    }
    case 33u: { // eyefish — flam3 var27, unswapped (x, y).
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec4f(r * p.x, r * p.y, p.z, p.w);
    }
    case 34u: { // radial_blur — flam3 var36; pool (spin, zoom). FOUR draws.
      // flam3 scales the pseudo-gaussian by the weight and never the output,
      // so the lane returns its contribution over laneWeight (the loop
      // multiplies it back).
      let spin = slotParam(slotIdx, po);
      let zoom = slotParam(slotIdx, po + 1u);
      let rndG = laneWeight * (rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0);
      let ra = length(p.xy);
      let a = select(atan2(p.y, p.x), 0.0, ra == 0.0) + spin * rndG;
      let rz = zoom * rndG - 1.0;
      return vec4f((ra * cos(a) + rz * p.x) / laneWeight, (ra * sin(a) + rz * p.y) / laneWeight, p.z, p.w);
    }
    case 35u: { // perspective — flam3 var30; pool (dist, vsin, vfcos); the
      // pole dist = y·vsin takes planar zero.
      let dist = slotParam(slotIdx, po);
      let vsin = slotParam(slotIdx, po + 1u);
      let vfcos = slotParam(slotIdx, po + 2u);
      let d = dist - p.y * vsin;
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(dist * p.x * t, vfcos * p.y * t, p.z, p.w);
    }
    case 36u: { // exponential — flam3 var18.
      let ex = exp(p.x - 1.0);
      let ey = PI * p.y;
      return vec4f(ex * cos(ey), ex * sin(ey), p.z, p.w);
    }
    case 37u: { // noise — flam3 var31: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec4f(p.x * r * cos(ang), p.y * r * sin(ang), p.z, p.w);
    }
    case 38u: { // super_shape — flam3 var50; pool (pm_4, n2, n3, rnd, holes,
      // pneg1_n1), flam3's precalc run once on the CPU. ONE draw, taken even
      // at rnd 0 and at the origin; the / r pole takes planar zero.
      let pm4 = slotParam(slotIdx, po);
      let n2 = slotParam(slotIdx, po + 1u);
      let n3 = slotParam(slotIdx, po + 2u);
      let rnd = slotParam(slotIdx, po + 3u);
      let holes = slotParam(slotIdx, po + 4u);
      let pneg1N1 = slotParam(slotIdx, po + 5u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let theta = pm4 * atan2(p.y, p.x) + 0.25 * PI;
      let t1 = flam3Pow(abs(cos(theta)), n2);
      let t2 = flam3Pow(abs(sin(theta)), n3);
      let k = (rnd * u + (1.0 - rnd) * r - holes) * flam3Pow(t1 + t2, pneg1N1) / r;
      return vec4f(k * p.x, k * p.y, p.z, p.w);
    }
    case 39u: { // fan — flam3 var22 on the slot's own pre-affine translation:
      // c20 = trans.x, c21 = trans.y. a = atan2(x, y), flam3's
      // swapped precalc_atan; C's fmod (sign of the dividend) spelled out.
      let c20 = slots[slotIdx].trans.x;
      let dy = slots[slotIdx].trans.y;
      let dx = PI * (c20 * c20 + FLAM3_EPS);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      var a = atan2(p.x, p.y);
      let q = a + dy;
      let m = q - trunc(q / dx) * dx;
      a += select(dx2, -dx2, m > dx2);
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 40u: { // power — flam3 var19: r^sina·(cosa, sina), sina = x/r,
      // cosa = y/r; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let sina = p.x / r;
      let rr = flam3Pow(r, sina);
      return vec4f(rr * (p.y / r), rr * sina, p.z, p.w);
    }
    case 41u: { // bent — flam3 var14: negative x doubles, negative y halves.
      return vec4f(select(p.x, p.x * 2.0, p.x < 0.0), select(p.y, p.y / 2.0, p.y < 0.0), p.z, p.w);
    }
    case 42u: { // cross — flam3 var48; flam3's EPS keeps the diagonals finite.
      let s = p.x * p.x - p.y * p.y;
      let r = sqrt(1.0 / (s * s + FLAM3_EPS));
      return vec4f(p.x * r, p.y * r, p.z, p.w);
    }
    case 43u: { // cosine — flam3 var20.
      let a = p.x * PI;
      return vec4f(cos(a) * cosh(p.y), -sin(a) * sinh(p.y), p.z, p.w);
    }
    case 44u: { // popcorn — flam3 var17 on the slot's own pre-affine translation:
      // c20 = trans.x, c21 = trans.y.
      let c20 = slots[slotIdx].trans.x;
      let c21 = slots[slotIdx].trans.y;
      return vec4f(p.x + c20 * sin(tan(3.0 * p.y)), p.y + c21 * sin(tan(3.0 * p.x)), p.z, p.w);
    }
    case 45u: { // parabola — flam3 var53; pool (height, width). TWO draws,
      // height's first.
      let h = slotParam(slotIdx, po);
      let wd = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let sr = sin(r);
      let ox = h * sr * sr * rand01(rng);
      let oy = wd * cos(r) * rand01(rng);
      return vec4f(ox, oy, p.z, p.w);
    }
    case 46u: { // waves2 — flam3 var81; pool (scalex, scaley, freqx, freqy).
      let sx = slotParam(slotIdx, po);
      let sy = slotParam(slotIdx, po + 1u);
      let fx = slotParam(slotIdx, po + 2u);
      let fy = slotParam(slotIdx, po + 3u);
      return vec4f(p.x + sx * sin(p.y * fx), p.y + sy * sin(p.x * fy), p.z, p.w);
    }
    case 47u: { // disc2 — flam3 var49; pool (timespi, sinadd, cosadd), the
      // resolver's precalc. a = atan2(x, y), flam3's swapped precalc_atan;
      // C's atan2(0, 0) = 0 is spelled out (WGSL leaves it undefined).
      let timespi = slotParam(slotIdx, po);
      let sinadd = slotParam(slotIdx, po + 1u);
      let cosadd = slotParam(slotIdx, po + 2u);
      let t = timespi * (p.x + p.y);
      let r = select(atan2(p.x, p.y), 0.0, p.x == 0.0 && p.y == 0.0) / PI;
      return vec4f((sin(t) + cosadd) * r, (cos(t) + sinadd) * r, p.z, p.w);
    }
    case 48u: { // secant2 — flam3 var46; the lane weight sits INSIDE the
      // cosine, and the loop multiplies the returned (x, 1/cos ± 1) back.
      let cr = cos(laneWeight * length(p.xy));
      let icr = 1.0 / cr;
      return vec4f(p.x, select(icr - 1.0, icr + 1.0, cr < 0.0), p.z, p.w);
    }
    case 49u: { // arch — flam3 var41; ONE draw scaled by the lane weight,
      // which the loop multiplies back onto (sin a, sin²a / cos a).
      let a = rand01(rng) * laneWeight * PI;
      let s = sin(a);
      return vec4f(s, s * s / cos(a), p.z, p.w);
    }
    case 50u: { // flower — flam3 var51; pool (petals, holes). ONE draw, taken
      // at the pole too; the / r pole takes planar zero.
      let petals = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let k = (u - holes) * cos(petals * atan2(p.y, p.x)) / r;
      return vec4f(k * p.x, k * p.y, p.z, p.w);
    }
    case 51u: { // blob — flam3 var23; pool (low, high, waves). a = atan2(x, y),
      // flam3's swapped precalc_atan; planar zero at the origin.
      let low = slotParam(slotIdx, po);
      let high = slotParam(slotIdx, po + 1u);
      let waves = slotParam(slotIdx, po + 2u);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let R = r * (low + (high - low) * (0.5 + 0.5 * sin(waves * atan2(p.x, p.y))));
      return vec4f(p.x / r * R, p.y / r * R, p.z, p.w);
    }
    case 52u: { // pre_blur — never a lane: the packer lifts it into the slot's
      // preBlurWeight stage (applySlot). Unreachable; the zero sum term.
      return vec4f(0.0, 0.0, p.z, p.w);
    }
    case 53u: { // ngon — flam3 var38; pool (sides, power, corners, circle).
      // C's atan2(0, 0) = 0 spelled out; flam3Pow for r² = 0.
      let sides = slotParam(slotIdx, po);
      let power = slotParam(slotIdx, po + 1u);
      let corners = slotParam(slotIdx, po + 2u);
      let circle = slotParam(slotIdx, po + 3u);
      let rf = flam3Pow(dot(p.xy, p.xy), power / 2.0);
      let theta = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0);
      let b = 2.0 * PI / sides;
      var phi = theta - b * floor(theta / b);
      if (phi > b / 2.0) {
        phi -= b;
      }
      let amp = (corners * (1.0 / (cos(phi) + FLAM3_EPS) - 1.0) + circle) / (rf + FLAM3_EPS);
      return vec4f(p.x * amp, p.y * amp, p.z, p.w);
    }
    case 54u: { // fan2 — flam3 var25; pool (dx = π(x² + EPS), y). a =
      // atan2(x, y) (swapped); flam3's x86 (int) cast spelled out (it
      // overflows at the default x = 0); output sine first, unlike fan.
      let dx = slotParam(slotIdx, po);
      let dy = slotParam(slotIdx, po + 1u);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      var a = atan2(p.x, p.y);
      let q = (a + dy) / dx;
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let t = a + dy - dx * n;
      a += select(dx2, -dx2, t > dx2);
      return vec4f(r * sin(a), r * cos(a), p.z, p.w);
    }
    case 55u: { // pie — flam3 var37; pool (slices, rotation, thickness).
      // THREE draws (slice, thickness, radius); flam3's (int) cast spelled
      // out; the input point is not read.
      let slices = slotParam(slotIdx, po);
      let rotation = slotParam(slotIdx, po + 1u);
      let thickness = slotParam(slotIdx, po + 2u);
      let q = rand01(rng) * slices + 0.5;
      let sl = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let a = rotation + 2.0 * PI * (sl + rand01(rng) * thickness) / slices;
      let r = rand01(rng);
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 56u: { // rays — flam3 var44; ONE draw, the lane weight sits inside
      // the angle AND the radius, and the loop multiplies one more back.
      let ang = laneWeight * rand01(rng) * PI;
      let r = laneWeight / (dot(p.xy, p.xy) + FLAM3_EPS);
      let tanr = tan(ang) * r;
      return vec4f(tanr * cos(p.x), tanr * sin(p.y), p.z, p.w);
    }
    case 57u: { // tangent — flam3 var42.
      return vec4f(sin(p.x) / cos(p.y), tan(p.y), p.z, p.w);
    }
    case 58u: { // blade — flam3 var45; ONE draw scaled by the lane weight;
      // both outputs read x, flam3's quirk.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let c = cos(r);
      return vec4f(p.x * (c + s), p.x * (c - s), p.z, p.w);
    }
    case 59u: { // conic — flam3 var52; pool (eccentricity, holes). ONE draw,
      // taken even at the pole, which is planar zero.
      let e = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let k = (u - holes) * e / (1.0 + e * p.x / r) / r;
      return vec4f(k * p.x, k * p.y, p.z, p.w);
    }
    case 60u: { // split — flam3 var74; pool (xsize, ysize).
      let xs = slotParam(slotIdx, po);
      let ys = slotParam(slotIdx, po + 1u);
      let ox = select(-p.x, p.x, cos(p.y * ys * PI) >= 0.0);
      let oy = select(-p.y, p.y, cos(p.x * xs * PI) >= 0.0);
      return vec4f(ox, oy, p.z, p.w);
    }
    case 61u: { // twintrian — flam3 var47; ONE draw scaled by the lane
      // weight. log10(sin²r) + cos r, flam3's badvalue (the -inf of
      // sin r = 0, or a NaN) replaced by -30 — spelled out on sin² > 0,
      // since WGSL's log of 0 is not guaranteed -inf.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let s2 = s * s;
      let diff = select(-30.0, log2(s2) * LOG10_2 + cos(r), s2 > 0.0);
      return vec4f(p.x * diff, p.x * (diff - s * PI), p.z, p.w);
    }
    case 62u: { // bent2 — flam3 var54; pool (x, y), the negative-half factors.
      let bx = slotParam(slotIdx, po);
      let by = slotParam(slotIdx, po + 1u);
      return vec4f(select(p.x, p.x * bx, p.x < 0.0), select(p.y, p.y * by, p.y < 0.0), p.z, p.w);
    }
    case 63u: { // wedge_sph — flam3 var79; pool (angle, hole, count, swirl).
      // C's atan2(0, 0) = 0 spelled out; flam3's EPS keeps r finite.
      let angle = slotParam(slotIdx, po);
      let hole = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let swirl = slotParam(slotIdx, po + 3u);
      let r = 1.0 / (length(p.xy) + FLAM3_EPS);
      var a = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0) + swirl * r;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      let rr = r + hole;
      return vec4f(rr * cos(a), rr * sin(a), p.z, p.w);
    }
    // flam3 batch 7, the complex-function family (var82..var95), spelled
    // as flam3 spells it. A denominator of exactly 0 (the isolated poles,
    // log's origin) takes the CPU's planar zero; WGSL's 1/0 and log(0) are
    // indeterminate, so the guard is required, not just matched.
    case 64u: { // exp — flam3 var82.
      let e = exp(p.x);
      return vec4f(e * cos(p.y), e * sin(p.y), p.z, p.w);
    }
    case 65u: { // log — flam3 var83; flam3's atan2(y, x).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      return vec4f(0.5 * log(r2), atan2(p.y, p.x), p.z, p.w);
    }
    case 66u: { // sin — flam3 var84.
      return vec4f(sin(p.x) * cosh(p.y), cos(p.x) * sinh(p.y), p.z, p.w);
    }
    case 67u: { // cos — flam3 var85.
      return vec4f(cos(p.x) * cosh(p.y), -(sin(p.x) * sinh(p.y)), p.z, p.w);
    }
    case 68u: { // tan — flam3 var86.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sin(2.0 * p.x), t * sinh(2.0 * p.y), p.z, p.w);
    }
    case 69u: { // sec — flam3 var87.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * cos(p.x) * cosh(p.y), t * sin(p.x) * sinh(p.y), p.z, p.w);
    }
    case 70u: { // csc — flam3 var88.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * sin(p.x) * cosh(p.y), -(t * cos(p.x) * sinh(p.y)), p.z, p.w);
    }
    case 71u: { // cot — flam3 var89.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sin(2.0 * p.x), -(t * sinh(2.0 * p.y)), p.z, p.w);
    }
    case 72u: { // sinh — flam3 var90.
      return vec4f(sinh(p.x) * cos(p.y), cosh(p.x) * sin(p.y), p.z, p.w);
    }
    case 73u: { // cosh — flam3 var91.
      return vec4f(cosh(p.x) * cos(p.y), sinh(p.x) * sin(p.y), p.z, p.w);
    }
    case 74u: { // tanh — flam3 var92.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z, p.w);
    }
    case 75u: { // sech — flam3 var93.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * cos(p.y) * cosh(p.x), -(t * sin(p.y) * sinh(p.x)), p.z, p.w);
    }
    case 76u: { // csch — flam3 var94.
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 2.0 / d;
      return vec4f(t * sinh(p.x) * cos(p.y), -(t * cosh(p.x) * sin(p.y)), p.z, p.w);
    }
    case 77u: { // coth — flam3 var95; +sin 2y, flam3's quirk: coth(x − iy).
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z, p.w);
    }
    // flam3 batch 8, the parameterless geometric warps (var43, 56, 57, 61,
    // 62, 64, 66, 70, 72). Every exactly-zero divisor and log(0) takes the
    // CPU's planar zero, guarded because WGSL's 1/0 and log(0) are
    // indeterminate.
    case 78u: { // square — flam3 var43; TWO draws, the input unread.
      let u = rand01(rng) - 0.5;
      return vec4f(u, rand01(rng) - 0.5, p.z, p.w);
    }
    case 79u: { // boarders — flam3 var56; ONE draw, taken first. WGSL's
      // round() is C's rint (ties to even). A lattice point on the shear
      // branch (flam3's 0/0) is planar zero.
      let rnd = round(p.xy);
      let o = p.xy - rnd;
      let u = rand01(rng);
      if (u >= 0.75) {
        return vec4f(o * 0.5 + rnd, p.z, p.w);
      }
      if (abs(o.x) >= abs(o.y)) {
        if (o.x == 0.0) {
          return vec4f(0.0, 0.0, p.z, p.w);
        }
        let sx = select(-0.25, 0.25, o.x >= 0.0);
        return vec4f(o.x * 0.5 + rnd.x + sx, o.y * 0.5 + rnd.y + sx * o.y / o.x, p.z, p.w);
      }
      let sy = select(-0.25, 0.25, o.y >= 0.0);
      return vec4f(o.x * 0.5 + rnd.x + o.x / o.y * sy, o.y * 0.5 + rnd.y + sy, p.z, p.w);
    }
    case 80u: { // butterfly — flam3 var57; flam3's EPS keeps the origin finite.
      let y2 = p.y * 2.0;
      let r = 1.3029400317411197 * sqrt(abs(p.x * p.y) / (FLAM3_EPS + p.x * p.x + y2 * y2));
      return vec4f(r * p.x, r * y2, p.z, p.w);
    }
    case 81u: { // edisc — flam3 var61; the CPU's rounding clamps (sqrt and
      // acos are undefined outside their domains here, not merely NaN).
      let tmp = dot(p.xy, p.xy) + 1.0;
      let tmp2 = 2.0 * p.x;
      let xmax = (sqrt(max(0.0, tmp + tmp2)) + sqrt(max(0.0, tmp - tmp2))) * 0.5;
      let a1 = log(xmax + sqrt(max(0.0, xmax - 1.0)));
      let a2 = -acos(clamp(p.x / xmax, -1.0, 1.0));
      let snv = select(sin(a1), -sin(a1), p.y > 0.0);
      return vec4f(cosh(a2) * cos(a1) / 11.57034632, sinh(a2) * snv / 11.57034632, p.z, p.w);
    }
    case 82u: { // elliptic — flam3 var62; flam3's own radicand clamps, plus
      // the CPU's rounding clamps on the focal radicands.
      let tmp = dot(p.xy, p.xy) + 1.0;
      let x2 = 2.0 * p.x;
      let xmax = 0.5 * (sqrt(max(0.0, tmp + x2)) + sqrt(max(0.0, tmp - x2)));
      let a = p.x / xmax;
      let sb = sqrt(max(0.0, 1.0 - a * a));
      let sx = sqrt(max(0.0, xmax - 1.0));
      let l = log(xmax + sx) / (PI * 0.5);
      return vec4f(atan2(a, sb) / (PI * 0.5), select(-l, l, p.y > 0.0), p.z, p.w);
    }
    case 83u: { // foci — flam3 var64; poles (0, 2kπ) are planar zero.
      // flam3's denominator e^x/2 + e^-x/2 - cos y IS cosh x - cos y,
      // computed here as 2·sinh²(x/2) + 2·sin²(y/2): the same value with
      // no cancellation. Spelled flam3's way, near the pole it subtracts
      // two numbers within f32 rounding of 1, and SwiftShader's cos
      // (absolute error up to 2^-11, as Vulkan allows) moved bench density
      // TV from 0.007 to 0.029 by itself. The numerators flam3's way,
      // e^x/2 - e^-x/2 = sinh x. Past |x| = 40 the CPU's double value is
      // (sign x, 0) to far below f32's precision, written so directly
      // rather than through f32's sinh overflow near 89.
      if (abs(p.x) > 40.0) {
        return vec4f(sign(p.x), 0.0, p.z, p.w);
      }
      let sh = sinh(0.5 * p.x);
      let sn = sin(0.5 * p.y);
      let d = 2.0 * (sh * sh + sn * sn);
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let t = 1.0 / d;
      return vec4f(t * sinh(p.x), t * sin(p.y), p.z, p.w);
    }
    case 84u: { // loonie — flam3 var66; the lane weight sets the circle,
      // and the contribution comes back over it.
      let r2 = dot(p.xy, p.xy);
      let w2 = laneWeight * laneWeight;
      if (r2 >= w2) {
        return p;
      }
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = sqrt(w2 / r2 - 1.0);
      return vec4f(r * p.x, r * p.y, p.z, p.w);
    }
    case 85u: { // polar2 — flam3 var70; flam3's swapped atan2(x, y).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      return vec4f(atan2(p.x, p.y) / PI, log(r2) / (2.0 * PI), p.z, p.w);
    }
    case 86u: { // scry — flam3 var72; flam3 never multiplies by the weight,
      // so the lane returns its value over laneWeight.
      let t = dot(p.xy, p.xy);
      let d = sqrt(t) * (t + 1.0 / (laneWeight + FLAM3_EPS));
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = 1.0 / d / laneWeight;
      return vec4f(p.x * r, p.y * r, p.z, p.w);
    }
    // flam3 batch 9, the light-parameter warps (var58, 63, 68, 75, 76, 80,
    // 97), each reading its own pool tuple; whorl and flux also read the
    // lane weight. Every exact-zero divisor and log(0) takes the CPU's
    // planar zero, and atan2(0, 0) (undefined in WGSL) is C's 0 spelled out.
    case 87u: { // cell — flam3 var58; pool (size). The cell index stays
      // f32 (flam3's int cast only differs past 2^31 cells); y negated, as
      // flam3 writes it.
      let size = slotParam(slotIdx, po);
      if (size == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      var c = floor(p.xy / size);
      let dxy = p.xy - c * size;
      c = select(-(2.0 * c + 1.0), c * 2.0, c >= vec2f(0.0));
      return vec4f(dxy.x + c.x * size, -(dxy.y + c.y * size), p.z, p.w);
    }
    case 88u: { // escher — flam3 var63; pool (beta). z^(vc + i·vd).
      let beta = slotParam(slotIdx, po);
      let vc = 0.5 * (1.0 + cos(beta));
      let vd = 0.5 * sin(beta);
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(r2);
      let m = exp(vc * lnr - vd * a);
      let n = vc * a + vd * lnr;
      return vec4f(m * cos(n), m * sin(n), p.z, p.w);
    }
    case 89u: { // modulus — flam3 var68; pool (x, y). WGSL's f32 % is C's
      // truncated fmod; a zero half-width is the CPU's 0.
      let m = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let r = 2.0 * m;
      let hi = select(-m + (p.xy + m) % r, vec2f(0.0), r == vec2f(0.0));
      let lo = select(m - (m - p.xy) % r, vec2f(0.0), r == vec2f(0.0));
      let q = select(select(p.xy, lo, p.xy < -m), hi, p.xy > m);
      return vec4f(q, p.z, p.w);
    }
    case 90u: { // splits — flam3 var75; pool (x, y).
      let s = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      return vec4f(select(p.xy - s, p.xy + s, p.xy >= vec2f(0.0)), p.z, p.w);
    }
    case 91u: { // stripes — flam3 var76; pool (space, warp).
      let space = slotParam(slotIdx, po);
      let warp = slotParam(slotIdx, po + 1u);
      let roundx = floor(p.x + 0.5);
      let offsetx = p.x - roundx;
      return vec4f(offsetx * (1.0 - space) + roundx, p.y + offsetx * offsetx * warp, p.z, p.w);
    }
    case 92u: { // whorl — flam3 var80; pool (inside, outside); the lane
      // weight sets the circle and the contribution comes back over it.
      let inside = slotParam(slotIdx, po);
      let outside = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let d = laneWeight - r;
      if (d == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let a = select(atan2(p.y, p.x), 0.0, r == 0.0) + select(outside, inside, r < laneWeight) / d;
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 93u: { // flux — flam3 var97; pool (spread); bipolar about
      // (±laneWeight, 0), the contribution back over the lane weight.
      let k = 2.0 + slotParam(slotIdx, po);
      let xpw = p.x + laneWeight;
      let xmw = p.x - laneWeight;
      let den = sqrt(p.y * p.y + xmw * xmw);
      if (den == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let avgr = k * sqrt(sqrt(p.y * p.y + xpw * xpw) / den);
      let ap = select(atan2(p.y, xpw), 0.0, p.y == 0.0 && xpw == 0.0);
      let avga = (atan2(p.y, xmw) - ap) * 0.5;
      return vec4f(avgr * cos(avga), avgr * sin(avga), p.z, p.w);
    }
    // flam3 batch 10, the heavy-parameter warps (var59, 60, 65, 69, 71, 73,
    // 77, 78, 96, 98), each reading its own pool tuple; cpow and
    // wedge_julia take ONE rand01 draw before any pole (the CPU closure's
    // single rng() call), lazysusan reads the lane weight. A zero
    // denominator or log(0) takes the CPU's planar zero.
    case 94u: { // cpow — flam3 var59; pool (r, i, power).
      let cr = slotParam(slotIdx, po);
      let ci = slotParam(slotIdx, po + 1u);
      let power = slotParam(slotIdx, po + 2u);
      let u = rand01(rng);
      let sumsq = dot(p.xy, p.xy);
      if (power == 0.0 || sumsq == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let vc = cr / power;
      let vd = ci / power;
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(sumsq);
      let ang = vc * a + vd * lnr + (2.0 * PI / power) * floor(power * u);
      let m = exp(vc * lnr - vd * a);
      return vec4f(m * cos(ang), m * sin(ang), p.z, p.w);
    }
    case 95u: { // curve — flam3 var60; pool (xamp, yamp, xlength, ylength).
      let xamp = slotParam(slotIdx, po);
      let yamp = slotParam(slotIdx, po + 1u);
      let xl = max(slotParam(slotIdx, po + 2u) * slotParam(slotIdx, po + 2u), 1e-20);
      let yl = max(slotParam(slotIdx, po + 3u) * slotParam(slotIdx, po + 3u), 1e-20);
      return vec4f(p.x + xamp * exp(-p.y * p.y / xl), p.y + yamp * exp(-p.x * p.x / yl), p.z, p.w);
    }
    case 96u: { // lazysusan — flam3 var65; pool (space, twist, spin, x, y);
      // the lane weight sets the disc, the value comes back over it.
      let space = slotParam(slotIdx, po);
      let twist = slotParam(slotIdx, po + 1u);
      let spin = slotParam(slotIdx, po + 2u);
      let lx = slotParam(slotIdx, po + 3u);
      let ly = slotParam(slotIdx, po + 4u);
      let px = p.x - lx;
      let py = p.y + ly;
      let r = sqrt(px * px + py * py);
      if (r < laneWeight) {
        let a = select(atan2(py, px), 0.0, r == 0.0) + spin + twist * (laneWeight - r);
        return vec4f(r * cos(a) + lx / laneWeight, r * sin(a) - ly / laneWeight, p.z, p.w);
      }
      if (r == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let k = 1.0 + space / r;
      return vec4f(k * px + lx / laneWeight, k * py - ly / laneWeight, p.z, p.w);
    }
    case 97u: { // oscilloscope — flam3 var69; pool (separation, frequency,
      // amplitude, damping); flam3 branches on damping == 0.
      let sep = slotParam(slotIdx, po);
      let tpf = 2.0 * PI * slotParam(slotIdx, po + 1u);
      let amp = slotParam(slotIdx, po + 2u);
      let damp = slotParam(slotIdx, po + 3u);
      let env = select(exp(-abs(p.x) * damp), 1.0, damp == 0.0);
      let t = amp * env * cos(tpf * p.x) + sep;
      return vec4f(p.x, select(p.y, -p.y, abs(p.y) <= t), p.z, p.w);
    }
    case 98u: { // popcorn2 — flam3 var71; pool (x, y, c).
      let px = slotParam(slotIdx, po);
      let py = slotParam(slotIdx, po + 1u);
      let c = slotParam(slotIdx, po + 2u);
      return vec4f(p.x + px * sin(tan(p.y * c)), p.y + py * sin(tan(p.x * c)), p.z, p.w);
    }
    case 99u: { // separation — flam3 var73; pool (x, xinside, y, yinside).
      let sx = slotParam(slotIdx, po);
      let xin = slotParam(slotIdx, po + 1u);
      let sy = slotParam(slotIdx, po + 2u);
      let yin = slotParam(slotIdx, po + 3u);
      let hx = sqrt(p.x * p.x + sx * sx);
      let hy = sqrt(p.y * p.y + sy * sy);
      return vec4f(
        select(-(hx + p.x * xin), hx - p.x * xin, p.x > 0.0),
        select(-(hy + p.y * yin), hy - p.y * yin, p.y > 0.0),
        p.z, p.w,
      );
    }
    case 100u: { // wedge — flam3 var77; pool (angle, hole, count, swirl);
      // C's atan2(0, 0) = 0 spelled out.
      let angle = slotParam(slotIdx, po);
      let hole = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let swirl = slotParam(slotIdx, po + 3u);
      let r = length(p.xy);
      var a = select(atan2(p.y, p.x), 0.0, p.x == 0.0 && p.y == 0.0) + swirl * r;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      let rr = r + hole;
      return vec4f(rr * cos(a), rr * sin(a), p.z, p.w);
    }
    case 101u: { // wedge_julia — flam3 var78; pool (power, dist, count,
      // angle), flam3's precalcs derived here. pow(0, y) is spelled out:
      // WGSL leaves it undefined for y <= 0.
      let power = slotParam(slotIdx, po);
      let dist = slotParam(slotIdx, po + 1u);
      let count = slotParam(slotIdx, po + 2u);
      let angle = slotParam(slotIdx, po + 3u);
      let u = rand01(rng);
      if (power == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let cn = dist / power / 2.0;
      let sumsq = dot(p.xy, p.xy);
      if (sumsq == 0.0 && cn < 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let r = select(pow(sumsq, cn), select(0.0, 1.0, cn == 0.0), sumsq == 0.0);
      let t = trunc(abs(power) * u);
      var a = (select(atan2(p.y, p.x), 0.0, sumsq == 0.0) + 2.0 * PI * t) / power;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      return vec4f(r * cos(a), r * sin(a), p.z, p.w);
    }
    case 102u: { // auger — flam3 var96; pool (freq, weight, sym, scale).
      let freq = slotParam(slotIdx, po);
      let aw = slotParam(slotIdx, po + 1u);
      let sym = slotParam(slotIdx, po + 2u);
      let scale = slotParam(slotIdx, po + 3u);
      let s = sin(freq * p.x);
      let t = sin(freq * p.y);
      let dy = p.y + aw * (scale * s / 2.0 + abs(p.y) * s);
      let dx = p.x + aw * (scale * t / 2.0 + abs(p.x) * t);
      return vec4f(p.x + sym * (dx - p.x), dy, p.z, p.w);
    }
    case 103u: { // mobius — flam3 var98; pool (re_a, im_a, re_b, im_b,
      // re_c, im_c, re_d, im_d).
      let a = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let b = vec2f(slotParam(slotIdx, po + 2u), slotParam(slotIdx, po + 3u));
      let c = vec2f(slotParam(slotIdx, po + 4u), slotParam(slotIdx, po + 5u));
      let d = vec2f(slotParam(slotIdx, po + 6u), slotParam(slotIdx, po + 7u));
      let reU = a.x * p.x - a.y * p.y + b.x;
      let imU = a.x * p.y + a.y * p.x + b.y;
      let reV = c.x * p.x - c.y * p.y + d.x;
      let imV = c.x * p.y + c.y * p.x + d.y;
      let den = reV * reV + imV * imV;
      if (den == 0.0) {
        return vec4f(0.0, 0.0, p.z, p.w);
      }
      let radV = 1.0 / den;
      return vec4f(radV * (reU * reV + imU * imV), radV * (imU * reV - reU * imV), p.z, p.w);
    }
    default: {
      return p;
    }
  }
}

// One slot's full map: 4x4 affine + translation, then the weighted variation
// blend (left to right, so stochastic variations consume the RNG in list
// order), then the kaleidoscope post-rotation. Mirrors accumulateFlame4's
// inlined stepOrbit4 body — including its emitter (condensation) branch: a
// fresh 3D shape sample embeds AT w = 0 (stepOrbit4's own dimensional
// decision — the shape vocabulary is 3D, so the w column of this slot's
// affine drops out of the emitted point's algebra) and this slot's OWN
// 4x4+t affine poses THAT instead of p, with the incoming point and the
// variation blend ignored; post-rotation is unconditional either way.
fn applySlot(slotIdx: u32, p: vec4f, rng: ptr<function, vec2u>) -> vec4f {
  let s = slots[slotIdx];
  var q: vec4f;
  if (s.emitterFlag == 1u) {
    // pcgNext, not rand01 — the 3D kernel's own note: the seed wants the
    // primary stream's full 32-bit spread, not rand01's top-24-bit slice.
    var derived = pcgNext(rng);
    let sample = vec4f(emitterSampleSlot(&derived, slotIdx), 0.0);
    q = vec4f(
      dot(s.rowX, sample),
      dot(s.rowY, sample),
      dot(s.rowZ, sample),
      dot(s.rowW, sample),
    ) + s.trans;
  } else {
    let a0 = vec4f(
      dot(s.rowX, p),
      dot(s.rowY, p),
      dot(s.rowZ, p),
      dot(s.rowW, p),
    ) + s.trans;
    q = a0;
    // The sparse lanes (the appended lane block): laneCount active
    // entries in list order, each a (type | paramOffset << 16) code and a
    // weight, its parameters in the slot's pool at that offset. Lane reads
    // go through the STORAGE REFERENCE (slots[slotIdx]), not the value copy
    // in "s": dynamically indexing an array inside a let-bound composite
    // VALUE is a spot where WGSL implementations disagree (Tint accepts it;
    // Naga/Firefox is stricter) — indexing through a reference is
    // unambiguously valid everywhere.
    let laneCount = s.laneCount;
    let preBlur = s.preBlurWeight;
    if (laneCount > 0u || preBlur != 0.0) {
      // flam3's pre_blur stage: five draws jitter the affine output before
      // any lane reads it; with no lanes the sum is empty (the origin).
      var a = a0;
      if (preBlur != 0.0) {
        let g = preBlur * (rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0);
        let ang = rand01(rng) * 2.0 * PI;
        a = vec4f(a.x + g * cos(ang), a.y + g * sin(ang), a.z, a.w);
      }
      // rings' coefficient is the slot's own affine x-translation, read once.
      let ringsDx = slots[slotIdx].trans.x * slots[slotIdx].trans.x + FLAM3_EPS;
      var acc = vec4f(0.0);
      for (var v = 0u; v < laneCount; v++) {
        let w = slots[slotIdx].laneWeights[v >> 2u][v & 3u];
        let code = slots[slotIdx].laneTypes[v >> 2u][v & 3u];
        acc += w * applyVariation(code & 0xFFFFu, a, rng, slotIdx, code >> 16u, ringsDx, w);
      }
      q = acc;
    }
  }
  if (s.hasPost == 1u) {
    // The slot's POST stage — the copy rotation composed with the base
    // map's own post-affine when it authors one (the 3D kernel's note),
    // applied in one block where the CPU applies P then Rot_k. The
    // translation rides the appended postTrans lane; zero for a
    // rotation-only stage.
    q = vec4f(
      dot(s.postX, q),
      dot(s.postY, q),
      dot(s.postZ, q),
      dot(s.postW, q),
    ) + s.postTrans;
  }
  return q;
}

// --- pickIndex4 (chaos-game-4d.ts) — the 3D kernel's pickSlot VERBATIM
// (the pick has no dimension): the chi row draw when rows are present and
// the chain has a previous base, else uniform draw or weighted lower bound.
// EXACTLY ONE rand01 draw on every path, the same lower-bound search
// convention over each cumulative table, and pickIndex4's degenerate-row
// tolerance (a stored total of 0 — the oracle's own chaosFallbackRows
// decision, transferred — falls through to the global table, one draw
// either way). prevBasePlus1 is the +1 encoding: 0 = no previous map, the
// entry pick. Row i's total sits at chaosRows[i]; its cumulative row over
// the EXPANDED slots starts at baseTransformCount + i * transformCount.
fn pickSlot(rng: ptr<function, vec2u>, prevBasePlus1: u32) -> u32 {
  if (params.chaosEnabled == 1u && prevBasePlus1 != 0u) {
    let rowIdx = prevBasePlus1 - 1u;
    let rowTotal = chaosRows[rowIdx];
    if (rowTotal > 0.0) {
      let needle = rand01(rng) * rowTotal;
      let rowBase = params.baseTransformCount + rowIdx * params.transformCount;
      var lo = 0u;
      var hi = params.transformCount - 1u;
      loop {
        if (lo >= hi) {
          break;
        }
        let mid = (lo + hi) >> 1u;
        if (needle < chaosRows[rowBase + mid]) {
          hi = mid;
        } else {
          lo = mid + 1u;
        }
      }
      return lo;
    }
  }
  let r = rand01(rng);
  if (params.weighted == 1u) {
    let needle = r * params.totalWeight;
    var lo = 0u;
    var hi = params.transformCount - 1u;
    loop {
      if (lo >= hi) {
        break;
      }
      let mid = (lo + hi) >> 1u;
      if (needle < slots[mid].cumWeight) {
        hi = mid;
      } else {
        lo = mid + 1u;
      }
    }
    return lo;
  }
  return min(u32(r * f32(params.transformCount)), params.transformCount - 1u);
}

// The diverging rotated-w ramp — color.ts's wRampColor, with the shape
// constants (exponent, gray notch, brightness floor) interpolated from its
// W_RAMP_* exports so this kernel's copy can't drift from the CPU
// twin. "s" arrives already clamped to [-1, 1].
fn wRampColor(s: f32) -> vec3f {
  let m = pow(abs(s), ${W_RAMP_EXPONENT});
  let side = select(params.posColor.xyz, params.negColor.xyz, s < 0.0);
  let brightness = ${W_RAMP_BRIGHTNESS_FLOOR} + ${1 - W_RAMP_BRIGHTNESS_FLOOR} * m;
  return (vec3f(${W_RAMP_GRAY} * (1.0 - m)) + side * m) * brightness;
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  let chainIdx = gid.x;
  if (chainIdx >= params.numChains) {
    return;
  }
  var pos = chains[chainIdx].pos;
  var rng = chains[chainIdx].aux.xz;
  var colorCoord = bitcast<f32>(chains[chainIdx].aux.y);
  // Graph-directed selection state (aux.w — see the Chain4 layout doc, the
  // 3D kernel's aux.z encoding verbatim): low half prevBase + 1 (0 = the
  // entry pick), high half the current chaos sub-orbit's plotted-point
  // count. A packed chain's zeroed word is exactly a fresh histogram's
  // state. Dead registers without chi rows.
  var chiPrev = chains[chainIdx].aux.w & 0xFFFFu;
  var chiSub = chains[chainIdx].aux.w >> 16u;

  for (var n = 0u; n < params.itersPerInvocation; n++) {
    // Sub-orbit re-fuse (chaos-game.ts's CHAOS_SUB_ORBIT_POINTS) —
    // accumulateFlame4's chi block, per chain, four coordinates: every K
    // PLOTTED points, reseed the orbit from the one stream, reset to the
    // entry pick, and warm the fresh orbit up unrecorded, or a
    // block-diagonal chi would render only each chain's first block. The
    // count-up twin of the CPU's countdown, gated on PLOT exactly as the
    // CPU counts recorded iterations only — the backend's warmup dispatches
    // never advance it. The warm-up steps are EXTRA work beyond
    // itersPerInvocation, mirroring the CPU's own unrecorded loop; the
    // color walk stays untouched during them (stepOrbit4 never blends c)
    // and resets to 0.5 after, exactly the CPU order.
    if (PLOT && params.chaosEnabled == 1u) {
      if (chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u) {
        pos = vec4f(
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
        );
        chiPrev = 0u;
        for (var k = 0u; k < ${WARMUP_ITERATIONS}u; k++) {
          let wIdx = pickSlot(&rng, chiPrev);
          var wp = applySlot(wIdx, pos, &rng);
          if (!(all(abs(wp) <= vec4f(ESCAPE_LIMIT)))) {
            wp = vec4f(
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
            );
            chiPrev = 0u;
          } else {
            chiPrev = wIdx % params.baseTransformCount + 1u;
          }
          pos = wp;
        }
        if (params.colorKind == 0u || params.depthZ != 0.0) {
          colorCoord = 0.5;
        }
        chiSub = 0u;
      }
      chiSub = chiSub + 1u;
    }

    // --- pickIndex4 (chaos-game-4d.ts): uniform draw, or weighted lower
    // bound over cumulative weights — and, since the chi lift, the prevBase
    // row draw ahead of both; see pickSlot above (identical to the 3D
    // kernel's — the pick has no dimension), over the symmetry-EXPANDED
    // slots.
    let idx = pickSlot(&rng, chiPrev);

    // Structural coloring: blend the color coordinate toward this transform's
    // palette slot, at this transform's own speed, BEFORE stepping — exactly
    // accumulateFlame4's c = c * (1 - speed) + slot * speed, term for
    // term, and consuming no RNG so the orbit stays identical either way.
    // The pair is read straight off the picked slot with no base-map fold —
    // packGpuSystem4 writes each BASE map's pair into every kaleidoscope copy
    // of it, exactly as the 3D packer does.
    if (params.colorKind == 0u || params.depthZ != 0.0) {
      let speed = slots[idx].colorSpeed;
      colorCoord = colorCoord * (1.0 - speed) + slots[idx].colorIndex * speed;
    }

    var np = applySlot(idx, pos, &rng);

    // Escape-reseed over all four coordinates, NaN-robust: any NaN lane
    // makes its <= comparison false, so all() fails and the ! reseeds —
    // the vec4 restatement of the 3D kernel's chained-&& form. An escape
    // re-fuses the chi selection state to the entry pick; otherwise the
    // BASE map that produced this step becomes the next pick's prevBase —
    // stepOrbit4's escaped/index contract exactly. chiPrev is dead state
    // without chi rows (pickSlot never reads it).
    if (!(all(abs(np) <= vec4f(ESCAPE_LIMIT)))) {
      np = vec4f(
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
      );
      if (params.colorKind == 0u || params.depthZ != 0.0) {
        colorCoord = 0.5;
      }
      chiPrev = 0u;
    } else {
      chiPrev = idx % params.baseTransformCount + 1u;
    }
    pos = np;

    if (PLOT) {
      var pp = pos;
      // Scheduled-hybrid post-word — the 3D kernel's plot-time schedule
      // stage verbatim, one dimension up (chaos-game-4d.ts's plotPoint4:
      // post-word THEN lens, one rand01 draw per level, applySlot on a B
      // slot is the plain 4D affine, adopt-only-if-finite with fallback to
      // the pre-word point). Zero draws and byte-identical at depth 0.
      if (params.scheduleDepth > 0u) {
        let schedBase = params.transformCount + 1u;
        var sp = pp;
        for (var d = 0u; d < params.scheduleDepth; d++) {
          let sr = rand01(&rng);
          var si: u32;
          if (params.scheduleWeighted == 1u) {
            let sNeedle = sr * params.scheduleTotalWeight;
            var sLo = 0u;
            var sHi = params.scheduleCount - 1u;
            loop {
              if (sLo >= sHi) {
                break;
              }
              let sMid = (sLo + sHi) >> 1u;
              if (sNeedle < slots[schedBase + sMid].cumWeight) {
                sHi = sMid;
              } else {
                sLo = sMid + 1u;
              }
            }
            si = sLo;
          } else {
            si = min(u32(sr * f32(params.scheduleCount)), params.scheduleCount - 1u);
          }
          sp = applySlot(schedBase + si, sp, &rng);
        }
        if (all(abs(sp) < vec4f(1e30))) {
          pp = sp;
        }
      }
      // The palette coordinate this point PLOTS with: the orbit's own
      // colorCoord unless the lens recolors it below (never fed back).
      var plotColor = colorCoord;
      if (params.hasFinal == 1u) {
        // The lens bends the (possibly post-word-bent) plotted point — pp,
        // which IS pos when no schedule is present.
        let f = applySlot(params.transformCount, pp, &rng);
        // CPU adopts the lensed point only when all four coordinates are
        // finite; < 1e30 is the f32 stand-in (inf and NaN both fail it).
        if (all(abs(f) < vec4f(1e30))) {
          pp = f;
          // The lens's own color pair (packed into its slot's colorIndex/
          // colorSpeed): accumulateFlame's plot-time pc blend, term for
          // term. Speed 0 — every lens that authors none — skips it.
          let finalSpeed = slots[params.transformCount].colorSpeed;
          if (finalSpeed != 0.0) {
            plotColor = colorCoord * (1.0 - finalSpeed)
              + slots[params.transformCount].colorIndex * finalSpeed;
          }
        }
      }
      // Depth lift (depth-lift.ts): the PLOTTED point, after post-word and
      // lens, rises (c - 1/2) * depthZ in z and moves to its producing BASE
      // map's sheet in w — depthOffsetsW's amount * (spread - 1/2), the
      // spread chaos-game.ts's derivedColorIndex (i / (n - 1), 1/2 alone).
      if (params.depthZ != 0.0) {
        pp.z = pp.z + params.depthZ * (colorCoord - 0.5);
      }
      if (params.colorMin.w != 0.0) {
        let liftBase = idx % params.baseTransformCount;
        var spread = 0.5;
        if (params.baseTransformCount > 1u) {
          spread = f32(liftBase) / f32(params.baseTransformCount - 1u);
        }
        pp.w = pp.w + params.colorMin.w * (spread - 0.5);
      }
      // The map's plot opacity (accumulateFlame4's vis): 1 - plotHide,
      // exactly 1.0 for every slot that authors none, so each weight it
      // multiplies below is unchanged there.
      let plotVis = 1.0 - slots[idx].plotHide;
      // Color and slice weight belong to the PLOTTED source point, not to
      // whichever of its two projected splats happens to be in-frame. Compute
      // them once, then feed primary and echo into the same histogram.
      let sRaw = dot(params.projS, pp) + params.projC.w;
      let s = clamp(sRaw * params.invWAmp, -1.0, 1.0);
      var weight = plotVis;
      if (params.sliceOn == 1u) {
        let d = (s - params.sliceCenter) / params.sliceWidth;
        weight = (SLICE_FLOOR + (1.0 - SLICE_FLOOR) * exp(-0.5 * d * d)) * plotVis;
      }

      var rgb: vec3u;
      switch params.colorKind {
        case 0u: { // structural: the flam3 color-coordinate LUT walk.
          let ci = min(u32(plotColor * 256.0), 255u);
          rgb = colors[ci].xyz;
        }
        case 1u: { // wRamp: in-shader diverging ramp on s.
          let sc = clamp(
            (s - params.sliceColorShift) * params.sliceColorInvScale,
            -1.0,
            1.0,
          );
          rgb = vec3u(round(wRampColor(sc) * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        case 2u: { // transform: picked slot's BASE-map palette entry.
          rgb = colors[idx % params.baseTransformCount].xyz;
        }
        case 3u: { // radius: source point's raw 4D distance.
          let d4 = distance(pp, params.center4);
          let t = clamp((d4 - params.minD) * params.invRadiusRange, 0.0, 1.0);
          let li = u32(t * 255.0 + 0.5);
          rgb = colors[li].xyz;
        }
        case 4u: { // height: raw authored Y, independent of the view rotor.
          let t = clamp(
            (pp.y - params.colorMin.y) * params.colorInvRangeGamma.y,
            0.0,
            1.0,
          );
          rgb = colors[u32(t * 255.0 + 0.5)].xyz;
        }
        case 5u: { // position: raw authored XYZ and shared axis-color blend.
          var t = clamp(
            (pp.xyz - params.colorMin.xyz) * params.colorInvRangeGamma.xyz,
            vec3f(0.0),
            vec3f(1.0),
          );
          if (params.colorInvRangeGamma.w != 1.0) {
            t = pow(t, vec3f(params.colorInvRangeGamma.w));
          }
          let c = min(
            vec3f(1.0),
            vec3f(${POSITION_COLOR_OFFSET}) + ${POSITION_COLOR_SCALE} *
              (t.x * params.axisX.xyz + t.y * params.axisY.xyz + t.z * params.axisZ.xyz),
          );
          rgb = vec3u(round(c * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        default: { // 6u, uniform cyan.
          rgb = vec3u(round(params.uniformColor.xyz * ${COLOR_FIXED_POINT_SCALE}.0));
        }
      }

      let wFix = u32(round(weight * ${WEIGHT_FIXED_POINT_SCALE}.0));
      depositPrimary(pp, rgb, wFix);

      if (params.echoWeight > 0.0) {
        // PROJECT THEN INVERT: these three rows produce the exact visible-3D
        // point the main 4D view draws before its camera is applied.
        let source = vec3f(
          dot(params.echoProjX, pp) + params.echoProjC.x,
          dot(params.echoProjY, pp) + params.echoProjC.y,
          dot(params.echoProjZ, pp) + params.echoProjC.z,
        );
        let d = source - params.echoCenterR2.xyz;
        let centerFloor = 1e-6 * params.echoRho;
        let r2 = max(dot(d, d), centerFloor * centerFloor);
        let inv = params.echoCenterR2.xyz + (params.echoCenterR2.w / r2) * d;
        var echoBase = rgb;
        if (params.echoPaletteEnabled == 1u) {
          let u = clamp(length(d) / params.echoRho, 0.0, 1.0);
          let li = min(u32(u * 256.0), 255u);
          echoBase = echoColors[li].xyz;
        }
        let echoRgb = vec3u(round(mix(
          vec3f(echoBase),
          params.echoTintStrength.xyz * ${COLOR_FIXED_POINT_SCALE}.0,
          params.echoTintStrength.w,
        )));
        let echoWeightFix = u32(round(
          weight * params.echoWeight * ${WEIGHT_FIXED_POINT_SCALE}.0,
        ));
        depositEcho(inv, echoRgb, echoWeightFix);
      }
    }
  }

  chains[chainIdx].pos = pos;
  chains[chainIdx].aux.x = rng.x;
  chains[chainIdx].aux.y = bitcast<u32>(colorCoord);
  // Chi selection state rides the chain across dispatches exactly as the
  // CPU's rides the histogram (orbitPrevBase/orbitChaosLeft), so the
  // re-fuse cadence is independent of dispatch boundaries. Guarded so a
  // chi-free document's chains buffer stays byte-identical in VRAM too.
  if (params.chaosEnabled == 1u) {
    chains[chainIdx].aux.w = (chiSub << 16u) | chiPrev;
  }
}
`;

function uniqueKernelMarker(
  source: string,
  marker: string,
  label: string,
): number {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + marker.length) >= 0) {
    throw new Error(`4D Flame point-tiling ${label} marker drifted`);
  }
  return first;
}

/** Build the active point-tiling specialization without changing the
 * historical exported kernel. The backend calls this only when it also
 * installs the binding-7 plan tail and binding-8 chain-state buffer; absent
 * tiling continues to compile {@link FLAME_GPU_KERNEL_4D_WGSL} literally. */
export function buildFlameGpuPointTilingKernel4(
  packed: PackedGpuPointTiling,
): string {
  if (packed.dimension !== 4) {
    throw new Error("4D Flame point-tiling kernel requires a 4D packed plan");
  }
  const bindingMarker =
    "@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;";
  const plotStartMarker =
    "      // Color and slice weight belong to the PLOTTED source point";
  const plotEndMarker = "    }\n  }\n\n  chains[chainIdx]";
  const bindingAt = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    bindingMarker,
    "binding",
  );
  const plotStart = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    plotStartMarker,
    "plot start",
  );
  const plotEnd = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    plotEndMarker,
    "plot end",
  );
  const echoStart = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    "      if (params.echoWeight > 0.0) {",
    "echo start",
  );
  if (!(
    bindingAt < plotStart &&
    plotStart < echoStart &&
    echoStart < plotEnd
  )) {
    throw new Error("4D Flame point-tiling kernel markers are out of order");
  }
  // The same PROJECT THEN INVERT body now receives the selected raw image.
  // Reuse its LUT/tint/floor and floating weight product before rounding;
  // passing rounded primary weight would change the slice/echo contract.
  const tiledEcho = FLAME_GPU_KERNEL_4D_WGSL.slice(echoStart, plotEnd)
    .replace(/\bpp\b/g, "pointTilingImage.point")
    .replace(/\brgb\b/g, "pointTilingRgb")
    .replace(
      /\bweight\b/g,
      "pointTilingImage.weight * pointTilingSliceWeight * plotVis",
    )
    .replace(/^ {6}/gm, "          ");

  const activePlot = /* wgsl */ `      let pointTilingState = &pointTilingStates[chainIdx];
      let pointTilingAttempt = pointTilingBegin(pp, pointTilingState, chainIdx);

      // Every color except wRamp belongs to the canonical raw point. Image
      // selection may move that point in w, so wRamp is deliberately deferred
      // to the image loop beside the soft-slice weight.
      var pointTilingSourceRgb: vec3u;
      switch params.colorKind {
        case 0u: { // structural: the source orbit's flam3 color coordinate.
          let ci = min(u32(plotColor * 256.0), 255u);
          pointTilingSourceRgb = colors[ci].xyz;
        }
        case 1u: { // wRamp: recomputed from each raw 4D image below.
          pointTilingSourceRgb = vec3u(0u);
        }
        case 2u: { // transform: the source orbit's picked BASE map.
          pointTilingSourceRgb = colors[idx % params.baseTransformCount].xyz;
        }
        case 3u: { // radius: the canonical source point's raw 4D distance.
          let d4 = distance(pp, params.center4);
          let t = clamp((d4 - params.minD) * params.invRadiusRange, 0.0, 1.0);
          let li = u32(t * 255.0 + 0.5);
          pointTilingSourceRgb = colors[li].xyz;
        }
        case 4u: { // height: canonical raw authored Y.
          let t = clamp(
            (pp.y - params.colorMin.y) * params.colorInvRangeGamma.y,
            0.0,
            1.0,
          );
          pointTilingSourceRgb = colors[u32(t * 255.0 + 0.5)].xyz;
        }
        case 5u: { // position: canonical raw authored XYZ.
          var t = clamp(
            (pp.xyz - params.colorMin.xyz) * params.colorInvRangeGamma.xyz,
            vec3f(0.0),
            vec3f(1.0),
          );
          if (params.colorInvRangeGamma.w != 1.0) {
            t = pow(t, vec3f(params.colorInvRangeGamma.w));
          }
          let c = min(
            vec3f(1.0),
            vec3f(${POSITION_COLOR_OFFSET}) + ${POSITION_COLOR_SCALE} *
              (t.x * params.axisX.xyz + t.y * params.axisY.xyz + t.z * params.axisZ.xyz),
          );
          pointTilingSourceRgb = vec3u(round(c * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        default: { // 6u, source-owned uniform cyan.
          pointTilingSourceRgb = vec3u(round(
            params.uniformColor.xyz * ${COLOR_FIXED_POINT_SCALE}.0,
          ));
        }
      }

      for (var pointTilingSample = 0u;
        pointTilingSample < pointTilingAttempt.selected;
        pointTilingSample++) {
        let pointTilingImage = pointTilingImageAt(
          pp, pointTilingAttempt, pointTilingSample,
        );
        if (pointTilingImage.emitted == 1u) {
          let pointTilingSRaw = dot(params.projS, pointTilingImage.point)
            + params.projC.w;
          let pointTilingS = clamp(
            pointTilingSRaw * params.invWAmp,
            -1.0,
            1.0,
          );
          var pointTilingSliceWeight = 1.0;
          if (params.sliceOn == 1u) {
            let pointTilingD =
              (pointTilingS - params.sliceCenter) / params.sliceWidth;
            pointTilingSliceWeight = SLICE_FLOOR
              + (1.0 - SLICE_FLOOR) * exp(-0.5 * pointTilingD * pointTilingD);
          }

          var pointTilingRgb = pointTilingSourceRgb;
          if (params.colorKind == 1u) {
            let pointTilingSc = clamp(
              (pointTilingS - params.sliceColorShift) * params.sliceColorInvScale,
              -1.0,
              1.0,
            );
            pointTilingRgb = vec3u(round(
              wRampColor(pointTilingSc) * ${COLOR_FIXED_POINT_SCALE}.0,
            ));
          }

          let pointTilingWeightFix = u32(round(
            pointTilingImage.weight * pointTilingSliceWeight * plotVis
              * ${WEIGHT_FIXED_POINT_SCALE}.0,
          ));
          depositPrimary(
            pointTilingImage.point,
            pointTilingRgb,
            pointTilingWeightFix,
          );
${tiledEcho}
          pointTilingRecordEmitted(pointTilingState);
        }
      }
`;
  const withPlot =
    FLAME_GPU_KERNEL_4D_WGSL.slice(0, plotStart) +
    activePlot +
    FLAME_GPU_KERNEL_4D_WGSL.slice(plotEnd);
  const pointTilingWgsl = pointTilingGpuWgsl(packed);
  const bindingEnd = bindingAt + bindingMarker.length;
  return (
    withPlot.slice(0, bindingEnd) +
    "\n" +
    pointTilingWgsl +
    withPlot.slice(bindingEnd)
  );
}
