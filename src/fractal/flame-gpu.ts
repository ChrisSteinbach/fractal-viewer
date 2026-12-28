/**
 * The WebGPU flame-accumulation backend's PURE side, and its public door: the
 * 3D WGSL kernel source and its point-tiling specialization live here. The
 * byte-layout contracts (`flame-gpu-wire.ts`), the packing/planning functions
 * that turn a plain-object system into the kernel's flat GPU buffers
 * (`flame-gpu-pack.ts`, `-lanes.ts`, `-emitters.ts`), the readback converters
 * (`-histogram.ts`) and the two display kernels (`-downsample.ts`,
 * `-adaptive.ts`) are their own modules, re-exported here.
 *
 * All of them are dependency-free and browser-free — plain
 * data in, plain data out — so the layout rules, weight tables, chain
 * seeding, dispatch planning, and histogram conversion are all
 * Vitest-testable (`flame-gpu.test.ts`), exactly like the rest of
 * `src/fractal/`. The one thing that cannot run under Vitest is the WGSL
 * string itself; it is pinned instead by the statistical agreement harness
 * (`src/app/gpu-bench/`, the accumulation spike's equal-N methodology)
 * against `accumulateFlame`, this kernel's line-for-line CPU reference.
 *
 * The kernel is that spike's kernel, productionized. For the blend-less
 * systems that can reach a render worker (see {@link packGpuSystem}'s weight
 * note), parity with `accumulateFlame` (see that function and
 * `chaos-game.ts`'s `stepOrbit`):
 * same uniform/weighted transform pick (lower-bound binary search over
 * cumulative weights) — and, one layer over it, the same graph-directed
 * selection (`pickIndex`'s chi path: the prevBase row draw over
 * `buildChaosSelection`'s own transferred tables, the escape/entry re-fuse,
 * and the `CHAOS_SUB_ORBIT_POINTS` sub-orbit re-fuse, each chain carrying
 * its own selection state exactly as the CPU's histogram carries
 * `orbitPrevBase`/`orbitChaosLeft`) — same affine → blended-variations →
 * symmetry
 * post-rotation step, same escape-reseed limit (written NaN-robustly for
 * f32: WGSL comparisons with NaN are false, so `!(all inside)` catches NaN
 * and ±inf alike), same final-transform adopt-only-if-finite lens, same
 * flam3 color-coordinate walk (its per-map palette slot and blend
 * speed ride the SLOT, resolved host-side by {@link packGpuSystem} through
 * the very same `derivedColorIndex`/`DEFAULT_COLOR_SPEED` `prepareChaosGame`
 * resolves the CPU oracle's with), same NDC → pixel bucketing. Deliberate
 * differences, measured and accepted in the spike's go/no-go
 * (`docs/flame-gpu-accumulation-spike.md`): f32 arithmetic instead of f64,
 * and many independent PCG32 chains instead of one mulberry32 orbit — each
 * chain on its own PCG stream (a per-chain odd increment), so
 * distinct chains walk distinct full-period LCG cycles rather than
 * phase-shifted copies of one shared cycle. The output is a statistically
 * indistinguishable render of the same attractor, not a byte-identical one.
 *
 * **Balloon echo.** When the optional echo block is present, every plotted
 * point is sphere-inverted and deposited once more into this SAME histogram;
 * the normal and echo splats therefore share one density field and one tone
 * map. There is deliberately NO conformal-magnification correction here: a
 * histogram measures density directly, so the changing spacing between
 * inverted samples already is the magnification effect. Nor is there a
 * radial fade: the frozen camera rejects an inversion outside its frustum,
 * and rejected points cannot change that already-frozen frame. Tint is
 * applied only to the echo's color before its second deposit. With no echo
 * block, the uniform weight is zero and the old one-splat path is the exact
 * specialization (the x256 base scale divides out losslessly).
 *
 * Two production changes over the spike kernel:
 *
 * - **64-bit histogram counters.** The spike's single-u32 buckets overflow
 *   a hot bucket's fixed-point color at 2^32/256 ≈ 16.7 M hits — about
 *   three SECONDS of accumulation on a discrete GPU (measured 10 G iter/s
 *   on an RX 7900 XTX). Every channel is now an emulated-u64 lo/hi pair:
 *   `addU64` detects lo-word wraparound via `atomicAdd`'s returned old
 *   value and carries into the hi word (integer atomics commute, so this
 *   is exact regardless of scheduling). A bucket is 8 u32s — 32 bytes,
 *   exactly `flame-accum-budget.ts`'s `BYTES_PER_ACCUM_BUCKET`, so the
 *   device-aware accumulation budget transfers to VRAM unchanged.
 * - **Sparse variation lanes.** The spike's 4 lanes would have forced a
 *   silent CPU fallback for variation-heavy systems. The slot first grew
 *   one (type, weight) lane PER {@link VariationType} (25, with type-indexed
 *   parameter blocks), which could not scale to flam3's 99 variations and
 *   their parameters. Slots now carry {@link MAX_SLOT_LANES} sparse
 *   (type | paramOffset << 16, weight) lanes over the ACTIVE entries plus a
 *   {@link MAX_SLOT_PARAM_FLOATS}-float per-slot parameter pool, both sized
 *   from the measured Electric Sheep corpus and appended past the frozen
 *   legacy struct. A list past either bound is found before backend choice
 *   by {@link findSlotCapacityOverflow} and renders on the CPU, disclosed.
 */
import { CHAOS_SUB_ORBIT_POINTS, WARMUP_ITERATIONS } from "./chaos-game";
import { MAX_SHAPE_PARTS } from "./shapes";
import { BIPOLAR_SAFE_TERM } from "./variations";
import {
  COLOR_FIXED_POINT_SCALE,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./flame-gpu-wire";

export {
  BYTES_PER_GPU_BUCKET,
  CHAIN_STRIDE_BYTES,
  COLORS_BYTES,
  COLOR_FIXED_POINT_SCALE,
  EMITTER_OVERLAP_ATTEMPTS,
  EMITTER_PART_STRIDE_BYTES,
  HIST_U32_PER_BUCKET,
  KERNEL_VARIATION_INDEX,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  PARAMS_BYTES,
  PARAMS_ITERS_OFFSET_BYTES,
  SLOT_STRIDE_BYTES,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./flame-gpu-wire";
export {
  FlameGpuSlotCapacityError,
  findSlotCapacityOverflow,
  packVariations,
  slotLaneDemand,
  slotLaneDemandFits,
  variationLaneParams,
  writeSlotLanes,
} from "./flame-gpu-lanes";
export type {
  PackedSlotLanes,
  SlotCapacityOverflow,
  SlotLaneDemand,
} from "./flame-gpu-lanes";
export {
  MAX_EMITTER_TRIANGLE_TABLE_BYTES,
  MAX_EMITTER_TRIANGLE_TABLE_FLOATS,
  buildGearTriangleTable,
  buildMeshTriangleTable,
  createGearTableBuilder,
  emitterPartWeight,
  finishGearTableBuilder,
  writeEmitterPart,
} from "./flame-gpu-emitters";
export type { GearTableBuilder, GearTableRegion } from "./flame-gpu-emitters";
export {
  packChaosRowsTable,
  packGpuChains,
  packGpuColorLUT,
  packGpuParams,
  packGpuSystem,
  planGpuDispatches,
  writeColorEntry,
} from "./flame-gpu-pack";
export type {
  GpuDispatchPlan,
  GpuFlameBalloonEchoFields,
  GpuFlameSystemSpec,
  GpuParamsFields,
  PackedGpuSystem,
} from "./flame-gpu-pack";
export {
  convertGpuDisplayHistogram,
  convertGpuHistogram,
} from "./flame-gpu-histogram";
export {
  DOWNSAMPLE_PARAMS_BYTES,
  DOWNSAMPLE_WORKGROUP_SIZE,
  FLAME_GPU_DOWNSAMPLE_WGSL,
  packGpuDownsample,
} from "./flame-gpu-downsample";
export type { PackedGpuDownsample } from "./flame-gpu-downsample";
export {
  ADAPTIVE_CLASS_U32S,
  ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
  ADAPTIVE_PARAMS_BYTES,
  ADAPTIVE_SCAN_WORKGROUP_SIZE,
  ADAPTIVE_WORKGROUP_SIZE,
  FLAME_GPU_ADAPTIVE_WGSL,
  packGpuAdaptive,
} from "./flame-gpu-adaptive";
export type { PackedGpuAdaptive } from "./flame-gpu-adaptive";

/** The GPU counterpart of `chaos-game.ts`'s WARMUP_ITERATIONS semantics:
 * every chain runs this many unrecorded steps (the PLOT=false pipeline)
 * once per accumulation, so recording starts on the attractor — and, since
 * the chi lift, the same constant is the per-chain re-fuse warm-up length
 * interpolated into the kernel below. Same constant, per chain instead of
 * per orbit. */
export { WARMUP_ITERATIONS };

export const FLAME_GPU_KERNEL_WGSL = /* wgsl */ `
const ESCAPE_LIMIT: f32 = 50.0;
const PI: f32 = 3.14159265358979;
const EPS: f32 = 1e-12;
const FLAM3_EPS: f32 = 1e-10;
// log10(2): twintrian's log10, which WGSL lacks, as log2(x)·log10(2).
const LOG10_2: f32 = 0.301029995663981;

struct Params {
  projX: vec4f,
  projY: vec4f,
  projW: vec4f,
  width: u32,
  height: u32,
  transformCount: u32,
  baseTransformCount: u32,
  itersPerInvocation: u32,
  colorMode: u32,
  weighted: u32,
  hasFinal: u32,
  totalWeight: f32,
  numChains: u32,
  echoWeight: f32,
  echoRho: f32,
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
}

// One condensation-shape part's device data (shapes.ts's ShapePart, module
// doc's Slot entry): a kind-tagged primitive plus its similarity pose,
// baked host-side so the kernel applies rather than resolves it.
// kindParams0.x is the kind tag; the remaining param/padding lanes are
// KIND-/ROLE-DEPENDENT (see emitterSamplePart/emitterPartContains).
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
  postX: vec4f,
  postY: vec4f,
  postZ: vec4f,
  varWeights: array<vec4f, 5>,
  varTypes: array<vec4u, 5>,
  varCount: u32,
  hasPost: u32,
  cumWeight: f32,
  colorIndex: f32,
  colorSpeed: f32,
  // 1 - the map's plot weight (chaos-game.ts's resolvePlotWeight), stored
  // as its complement so the zero default (the lens slot, the B slots, and
  // every slot before the field) reads as fully visible.
  plotHide: f32,
  _pad1: f32,
  _pad2: f32,
  // The fold family's authored lengths, indexed by type - 12
  // ([boxfold, spherefold, mandelbox]) — (minRadius^2, fixedRadius^2,
  // boxLimit, unused). A transform carries at most one entry per type, so
  // three lanes cover every fold a slot can hold.
  foldRadii: array<vec4f, 3>,
  // Shape-emitter (condensation) block — writeSlotEmitter, module doc's
  // Slot entry. emitterFlag gates applySlot's whole branch (the
  // weighted/chaosEnabled idiom): 0, the ArrayBuffer's zero default and
  // every pre-emitter slot, is the byte-identical old path.
  emitterFlag: u32,
  emitterPartCount: u32,
  emitterTotalWeight: f32,
  emitterFallbackPart: u32,
  emitterParts: array<EmitterPart, ${MAX_SHAPE_PARTS}>,
  // The parametric julia family and curl's authored parameters, indexed by
  // type - 17 ([julian, juliascope, curl]) — (power, dist) for the two
  // julia types, (c1, c2) for curl. Appended AFTER the emitter block so
  // every pre-julia offset stays byte-identical.
  varParams: array<vec4f, 3>,
  // The complete pre-widening Slot is a frozen prefix. Five new variation
  // types therefore use two appended vec4 blocks rather than widening the
  // original arrays in place (which would move every following field).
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

// "aux", not "meta": meta is a WGSL reserved identifier.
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
// Graph-directed selection rows (packChaosRowsTable's layout: per-BASE-row
// totals, then one cumulative row per base over the EXPANDED slots), read
// only when params.chaosEnabled is 1; a chi-free document aliases this
// binding to colors exactly as an echo-less one aliases binding 5.
@group(0) @binding(6) var<storage, read> chaosRows: array<f32>;
// Shape-emitter triangle tables (module doc's binding-7 entry): gear fans
// and catalog-mesh triangles share this one buffer and frozen binding.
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

// Emulated-u64 accumulate: add v to the lo word and carry into the hi word
// when lo wrapped. atomicAdd returns the PRE-add value, so "old > max - v"
// is exactly "old + v overflowed u32". Both adds commute with every other
// chain's, so the (lo, hi) pair is exact regardless of scheduling — the
// production fix for the spike kernel's 16.7M-hit fixed-point ceiling.
fn addU64(base: u32, v: u32) {
  let old = atomicAdd(&hist[base], v);
  if (old > 0xFFFFFFFFu - v) {
    atomicAdd(&hist[base + 1u], 1u);
  }
}

// One weighted splat into the shared histogram. Both the ordinary point and
// its optional balloon echo pass through this function, which mechanically
// prevents a second accumulation/tone-map path from creeping in.
fn depositPoint(p: vec3f, rgb: vec3u, weightFix: u32) {
  let cw = dot(params.projW.xyz, p) + params.projW.w;
  if (cw <= 0.0) {
    return;
  }
  let ndcX = (dot(params.projX.xyz, p) + params.projX.w) / cw;
  let ndcY = (dot(params.projY.xyz, p) + params.projY.w) / cw;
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

// PCG-RXS-M-XS 32 with per-chain streams: rng.x the mutable state, rng.y the
// chain's odd LCG increment — PCG's stream selector. A shared
// increment would put every chain on the SAME full-period 2^32 cycle
// (Hull–Dobell: c odd, a = 1 mod 4), making chains phase-shifted copies of
// one sequence that replay each other's draws wherever their states drift
// near; distinct odd increments select distinct cycles, so chains are
// genuinely independent. Only .x advances — .y is read-only here.
fn pcgNext(rng: ptr<function, vec2u>) -> u32 {
  let s = (*rng).x * 747796405u + (*rng).y;
  (*rng).x = s;
  let word = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (word >> 22u) ^ word;
}

// [0, 1): top 24 bits are exact in f32, so the result is strictly below 1
// (f32(u32max) would round UP to 2^32 and return exactly 1.0).
fn rand01(rng: ptr<function, vec2u>) -> f32 {
  return f32(pcgNext(rng) >> 8u) * (1.0 / 16777216.0);
}

// --- shape emitter (condensation) sampling ----------------------------
//
// chaos-game.ts's contract: an emitter step draws EXACTLY ONE value from
// the PRIMARY stream (emitterSeed) to seed a DERIVED stream, and the
// sampler spends UNBOUNDEDLY from that derived stream alone — so the
// primary stream's cost per emitter step stays constant regardless of what
// the sampler does. Below that seed draw, this kernel does NOT mirror the
// CPU's own draw pattern (which includes unbounded rejection loops for the
// torus and gear primitives, and for multi-part overlap correction — see the
// Slot layout doc's EmitterPart entry): UNBOUNDED REJECTION LOOPS ARE
// FORBIDDEN ON DEVICE (a device-hang hazard this codebase treats as a hard
// failure class elsewhere — see strip-planner.ts's i915 preemption notes).
// Primitive sampling below is rejection-free; the union-overlap correction
// uses a hard 64-proposal cap plus one known-positive-measure fallback draw.
// Thus every sampler spends a bounded number of derived draws while matching
// the CPU's target measure up to the documented fallback bias. The device
// sampler's individual POINTS therefore do not match the CPU's draw for
// draw — exactly the module doc's standing "statistically indistinguishable
// render, not a byte-identical one" contract one layer further in.

// chaos-game.ts's createEmitterStream (mulberry32), restated for a single
// u32 state — the DERIVED stream, kept separate from the primary PCG
// stream (pcgNext/rand01) above. Output normalization mirrors rand01's own
// top-24-bit convention (guaranteeing strictly < 1) rather than
// mulberry32's raw /2^32 division — not required to be bit-exact with the
// CPU's derived stream (see this section's own doc).
fn emitterNext(state: ptr<function, u32>) -> f32 {
  *state = (*state) + 0x6d2b79f5u;
  let seed = *state;
  var t: u32 = (seed ^ (seed >> 15u)) * (1u | seed);
  t = (t + ((t ^ (t >> 7u)) * (61u | t))) ^ t;
  return f32((t ^ (t >> 14u)) >> 8u) * (1.0 / 16777216.0);
}

// shapes.ts's drawBall: cbrt-radius, cosine-uniform direction — exact,
// constant-draw (3), no rejection; WGSL has no cbrt, but the argument is
// always >= 0 (emitterNext's range), so pow(x, 1/3) is exact for it.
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

// shapes.ts's torus sampler draws (theta, rho-quantile) exactly as below,
// then ACCEPT-REJECTS phi against the (major + rho*cos(phi)) volume
// weight — forbidden on device (this section's doc). The conditional
// density of phi given rho is (1 + e*cos(phi)) / (2*PI), e = rho/major;
// its CDF phi + e*sin(phi) = 2*PI*u is Kepler's equation, inverted here
// by a FIXED six-step Newton iteration from the mean-anomaly guess
// (standard practice for this exact equation, and reliable over this
// domain's e in [0, 1]) instead of rho's rejection loop — constant draws
// (3), zero rejection, matching the sampler's MEASURE rather than its
// algorithm.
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

// shapes.ts's capsule sampler: one draw picks the cylinder body vs. the
// two end caps (weighted by volume — the caps are one full ball split by
// the axial plane, exactly like the CPU closure), each branch constant-draw
// and rejection-free already, so this needs no restatement beyond the
// orthonormal basis (wz, u, v) — cheap to re-derive on device from (a, b)
// rather than a third host-precomputed field.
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
// (buildGearTriangleTable, module doc's binding-7 entry): draw picks a
// triangle by cumulative area (bounded binary search, pickSlot's own
// idiom), then an exact uniform point within it via the standard
// sqrt-barycentric construction — constant draws (4), zero rejection.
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

// A catalog mesh's area-CDF followed by three 3D vertices per triangle.
// The sqrt-barycentric draw is uniform on the selected triangle; selecting
// through cumulative area therefore samples the whole mesh by surface area.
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

// Dispatch one EmitterPart's own primitive sampler (its LOCAL-frame draw),
// then pose it exactly as shapes.ts's toWorld: scale, then rotate
// (part.rot0..2's baked row-major 3x3 — toWorld's FORWARD application, not
// partSdf's transpose), then offset.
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

// One slot's whole emitter sample. The single-part fast path preserves its
// old derived-stream draw sequence exactly. A multi-part slot mirrors the CPU
// sampler's min-index acceptance for at most EMITTER_OVERLAP_ATTEMPTS weighted
// proposals, then terminates with one fresh sample from the host-packed first
// positive-measure part rather than risking an unbounded device loop.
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

// The variation registry (variations.ts's VARIATIONS), case-indexed by
// KERNEL_VARIATION_INDEX. Same 3-D generalization: radial warps use the
// full 3-D radius, angular warps act in the xy-plane and carry z through.
// A parameterized case reads its own lane's tuple from the slot's pool at
// po (variationLaneParams' order — fr for the fold family, vp for the
// julia/curl family); every other case reads nothing.
fn applyVariation(
  t: u32,
  p: vec3f,
  rng: ptr<function, vec2u>,
  slotIdx: u32,
  po: u32,
  ringsDx: f32,
  laneWeight: f32,
) -> vec3f {
  switch t {
    case 0u: { // linear
      return p;
    }
    case 1u: { // sinusoidal
      return sin(p);
    }
    case 2u: { // spherical
      let c = 1.0 / (dot(p, p) + EPS);
      return p * c;
    }
    case 3u: { // swirl
      let r2 = dot(p, p);
      let s = sin(r2);
      let c = cos(r2);
      return vec3f(p.x * s - p.y * c, p.x * c + p.y * s, p.z);
    }
    case 4u: { // horseshoe
      let c = 1.0 / (length(p.xy) + EPS);
      return vec3f(c * (p.x - p.y) * (p.x + p.y), c * 2.0 * p.x * p.y, p.z);
    }
    case 5u: { // polar
      let rp = length(p.xy);
      return vec3f(atan2(p.y, p.x) / PI, rp - 1.0, p.z);
    }
    case 6u: { // handkerchief
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec3f(rp * sin(th + rp), rp * cos(th - rp), p.z);
    }
    case 7u: { // heart
      let rp = length(p.xy);
      let th = atan2(p.y, p.x);
      return vec3f(rp * sin(th * rp), -rp * cos(th * rp), p.z);
    }
    case 8u: { // disc
      let rp = length(p.xy);
      let th = atan2(p.y, p.x) / PI;
      let pr = PI * rp;
      return vec3f(th * sin(pr), th * cos(pr), p.z);
    }
    case 9u: { // spiral
      let rp = length(p.xy);
      let c = 1.0 / (rp + EPS);
      let th = atan2(p.y, p.x);
      return vec3f(c * (cos(th) + sin(rp)), c * (sin(th) - cos(rp)), p.z);
    }
    case 10u: { // bubble
      let c = 4.0 / (dot(p, p) + 4.0);
      return p * c;
    }
    case 11u: { // julia — draws one bit, like the CPU's rng() < 0.5.
      let rq = sqrt(length(p.xy));
      var th = atan2(p.y, p.x) / 2.0;
      if (rand01(rng) >= 0.5) {
        th += PI;
      }
      return vec3f(rq * cos(th), rq * sin(th), p.z);
    }
    case 12u: { // boxfold — per-axis reflection off the |t| = fr.z planes.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return 2.0 * clamp(p, vec3f(-fr.z), vec3f(fr.z)) - p;
    }
    case 13u: { // spherefold — ball fold, fr = (mR2, fR2, wall).
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      return p * (fr.y / clamp(dot(p, p), fr.x, fr.y));
    }
    case 14u: { // mandelbox — spherefold after boxfold, one variation.
      let fr = vec3f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u), slotParam(slotIdx, po + 2u));
      let b = 2.0 * clamp(p, vec3f(-fr.z), vec3f(fr.z)) - p;
      return b * (fr.y / clamp(dot(b, b), fr.x, fr.y));
    }
    case 15u: { // qsquare — quaternion square on w = 0; p.x is the real part.
      return vec3f(p.x * p.x - p.y * p.y - p.z * p.z, 2.0 * p.x * p.y, 2.0 * p.x * p.z);
    }
    case 16u: { // bulb — White/Nylander triplex 8th power, z the polar axis.
      // variations.ts's triplexPow8 term for term: Chebyshev T8/U7 in z/r
      // (homogenised) for the polar angle, three complex squarings for the
      // azimuth. No trig, so no acos/atan2 in the inner loop.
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
      return vec3f(rho * s * u8, rho * s * v8, zOut);
    }
    case 17u: { // julian — flam3 var31: a log-spiral sector sweep.
      // vp = (power, dist). Exactly ONE rand01 draw per application — the
      // branch pick, matching the CPU closure's single rng() call, so the
      // two stay draw-compatible (the bench pins statistical agreement over
      // the same stream shape, not the same draws). The angle divides by
      // the signed power and the radius exponent by twice it; both are
      // guarded by the resolver's |power| >= 1e-6 floor, so there is no
      // zero divisor to floor here — no EPS, flam3-verbatim.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = trunc(abs(vp.x) * rand01(rng));
      let theta = (atan2(p.y, p.x) + 2.0 * PI * t) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec3f(r * cos(theta), r * sin(theta), p.z);
    }
    case 18u: { // juliascope — julian's machinery, angle sign flipped by
      // branch parity (flam3 var33): even branches keep +atan2, odd ones
      // flip to −atan2, both divided by power. One rand01 draw, like julian.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let t = u32(trunc(abs(vp.x) * rand01(rng)));
      let a = atan2(p.y, p.x);
      let theta = (2.0 * PI * f32(t) + select(a, -a, (t & 1u) == 1u)) / vp.x;
      let r = pow(p.x * p.x + p.y * p.y, vp.y / (2.0 * vp.x));
      return vec3f(r * cos(theta), r * sin(theta), p.z);
    }
    case 19u: { // curl — the complex reciprocal (x+iy) / (1 + c1·z + c2·z²).
      // flam3 var46 term for term; the divisor carries the kernel's own EPS
      // floor (the spherical/horseshoe convention), taking over from flam3's
      // own 1/0 at the exact (−1, 0) the classic c1 = 1, c2 = 0 map sends
      // the divisor to zero at. No RNG.
      let vp = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let re = 1.0 + vp.x * p.x + vp.y * (p.x * p.x - p.y * p.y);
      let im = vp.x * p.y + 2.0 * vp.y * p.x * p.y;
      let r = 1.0 / (re * re + im * im + EPS);
      return vec3f((p.x * re + p.y * im) * r, (p.y * re - p.x * im) * r, p.z);
    }
    case 20u: { // bipolar — flam3 var55; shift is the lane's bipolar_shift.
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
      return vec3f(
        (0.5 / PI) * logRatio,
        (2.0 / PI) * y,
        p.z,
      );
    }
    case 21u: { // diamond — flam3 var11, xy-plane with z carried.
      let r = length(p.xy);
      let invR = select(0.0, 1.0 / r, r > 0.0);
      return vec3f(p.x * invR * cos(r), p.y * invR * sin(r), p.z);
    }
    case 22u: { // ex — flam3 var12, xy-plane with z carried.
      let r = length(p.xy);
      let a = atan2(p.x, p.y);
      let n0 = sin(a + r);
      let n1 = cos(a - r);
      let m0 = n0 * n0 * n0 * r;
      let m1 = n1 * n1 * n1 * r;
      return vec3f(m0 + m1, m0 - m1, p.z);
    }
    case 23u: { // pdj — flam3 var24; pdj.xzw = a/b/c, pdj.w = d.
      let pdj = vec4f(
        slotParam(slotIdx, po),
        slotParam(slotIdx, po + 1u),
        slotParam(slotIdx, po + 2u),
        slotParam(slotIdx, po + 3u),
      );
      return vec3f(
        sin(pdj.x * p.y) - cos(pdj.y * p.x),
        sin(pdj.z * p.x) - cos(pdj.w * p.y),
        p.z,
      );
    }
    case 24u: { // rings — flam3 var21; ringsDx = rowX.w² + EPS.
      let radius = length(p.xy);
      let d = radius + ringsDx;
      let ringRadius = d - trunc(d / (2.0 * ringsDx)) * (2.0 * ringsDx) - ringsDx + radius * (1.0 - ringsDx);
      let invR = select(0.0, 1.0 / radius, radius > 0.0);
      return vec3f(p.y * invR * ringRadius, p.x * invR * ringRadius, p.z);
    }
    case 25u: { // fisheye — flam3 var16, written (y, x) exactly as flam3 does.
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec3f(r * p.y, r * p.x, p.z);
    }
    case 26u: { // waves — flam3 var15 on the slot's own pre-affine: c10 =
      // rowX.y, c11 = rowY.y, c20 = rowX.w, c21 = rowY.w (rings' live-read
      // coupling, widened to the y column and both translations).
      let c10 = slots[slotIdx].rowX.y;
      let c11 = slots[slotIdx].rowY.y;
      let c20 = slots[slotIdx].rowX.w;
      let c21 = slots[slotIdx].rowY.w;
      let dx2 = 1.0 / (c20 * c20 + FLAM3_EPS);
      let dy2 = 1.0 / (c21 * c21 + FLAM3_EPS);
      return vec3f(p.x + c10 * sin(p.y * dx2), p.y + c11 * sin(p.x * dy2), p.z);
    }
    case 27u: { // gaussian_blur — flam3 var35: FIVE draws, angle first.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0;
      return vec3f(r * cos(ang), r * sin(ang), p.z);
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
      return vec3f(ox, oy, p.z);
    }
    case 29u: { // blur — flam3 var34: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec3f(r * cos(ang), r * sin(ang), p.z);
    }
    case 30u: { // cylinder — flam3 var29.
      return vec3f(sin(p.x), p.y, p.z);
    }
    case 31u: { // hyperbolic — flam3 var10; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let d = r + FLAM3_EPS;
      return vec3f(p.x / r / d, p.y / r * d, p.z);
    }
    case 32u: { // rings2 — flam3 var26; pool (dx = val² + EPS). flam3's
      // (int) cast is x86's: out of range (or NaN) is INT_MIN, which WGSL's
      // saturating f32→i32 would not give, so it is spelled out.
      let dx = slotParam(slotIdx, po);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let q = (r + dx) / (2.0 * dx);
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let R = r - 2.0 * dx * n + r * (1.0 - dx);
      return vec3f(p.x / r * R, p.y / r * R, p.z);
    }
    case 33u: { // eyefish — flam3 var27, unswapped (x, y).
      let r = 2.0 / (length(p.xy) + 1.0);
      return vec3f(r * p.x, r * p.y, p.z);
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
      return vec3f((ra * cos(a) + rz * p.x) / laneWeight, (ra * sin(a) + rz * p.y) / laneWeight, p.z);
    }
    case 35u: { // perspective — flam3 var30; pool (dist, vsin, vfcos); the
      // pole dist = y·vsin takes planar zero.
      let dist = slotParam(slotIdx, po);
      let vsin = slotParam(slotIdx, po + 1u);
      let vfcos = slotParam(slotIdx, po + 2u);
      let d = dist - p.y * vsin;
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(dist * p.x * t, vfcos * p.y * t, p.z);
    }
    case 36u: { // exponential — flam3 var18.
      let ex = exp(p.x - 1.0);
      let ey = PI * p.y;
      return vec3f(ex * cos(ey), ex * sin(ey), p.z);
    }
    case 37u: { // noise — flam3 var31: TWO draws, angle then radius.
      let ang = rand01(rng) * 2.0 * PI;
      let r = rand01(rng);
      return vec3f(p.x * r * cos(ang), p.y * r * sin(ang), p.z);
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
        return vec3f(0.0, 0.0, p.z);
      }
      let theta = pm4 * atan2(p.y, p.x) + 0.25 * PI;
      let t1 = flam3Pow(abs(cos(theta)), n2);
      let t2 = flam3Pow(abs(sin(theta)), n3);
      let k = (rnd * u + (1.0 - rnd) * r - holes) * flam3Pow(t1 + t2, pneg1N1) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 39u: { // fan — flam3 var22 on the slot's own pre-affine translation:
      // c20 = rowX.w, c21 = rowY.w. a = atan2(x, y), flam3's
      // swapped precalc_atan; C's fmod (sign of the dividend) spelled out.
      let c20 = slots[slotIdx].rowX.w;
      let dy = slots[slotIdx].rowY.w;
      let dx = PI * (c20 * c20 + FLAM3_EPS);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      var a = atan2(p.x, p.y);
      let q = a + dy;
      let m = q - trunc(q / dx) * dx;
      a += select(dx2, -dx2, m > dx2);
      return vec3f(r * cos(a), r * sin(a), p.z);
    }
    case 40u: { // power — flam3 var19: r^sina·(cosa, sina), sina = x/r,
      // cosa = y/r; planar zero at the origin.
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let sina = p.x / r;
      let rr = flam3Pow(r, sina);
      return vec3f(rr * (p.y / r), rr * sina, p.z);
    }
    case 41u: { // bent — flam3 var14: negative x doubles, negative y halves.
      return vec3f(select(p.x, p.x * 2.0, p.x < 0.0), select(p.y, p.y / 2.0, p.y < 0.0), p.z);
    }
    case 42u: { // cross — flam3 var48; flam3's EPS keeps the diagonals finite.
      let s = p.x * p.x - p.y * p.y;
      let r = sqrt(1.0 / (s * s + FLAM3_EPS));
      return vec3f(p.x * r, p.y * r, p.z);
    }
    case 43u: { // cosine — flam3 var20.
      let a = p.x * PI;
      return vec3f(cos(a) * cosh(p.y), -sin(a) * sinh(p.y), p.z);
    }
    case 44u: { // popcorn — flam3 var17 on the slot's own pre-affine translation:
      // c20 = rowX.w, c21 = rowY.w.
      let c20 = slots[slotIdx].rowX.w;
      let c21 = slots[slotIdx].rowY.w;
      return vec3f(p.x + c20 * sin(tan(3.0 * p.y)), p.y + c21 * sin(tan(3.0 * p.x)), p.z);
    }
    case 45u: { // parabola — flam3 var53; pool (height, width). TWO draws,
      // height's first.
      let h = slotParam(slotIdx, po);
      let wd = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let sr = sin(r);
      let ox = h * sr * sr * rand01(rng);
      let oy = wd * cos(r) * rand01(rng);
      return vec3f(ox, oy, p.z);
    }
    case 46u: { // waves2 — flam3 var81; pool (scalex, scaley, freqx, freqy).
      let sx = slotParam(slotIdx, po);
      let sy = slotParam(slotIdx, po + 1u);
      let fx = slotParam(slotIdx, po + 2u);
      let fy = slotParam(slotIdx, po + 3u);
      return vec3f(p.x + sx * sin(p.y * fx), p.y + sy * sin(p.x * fy), p.z);
    }
    case 47u: { // disc2 — flam3 var49; pool (timespi, sinadd, cosadd), the
      // resolver's precalc. a = atan2(x, y), flam3's swapped precalc_atan;
      // C's atan2(0, 0) = 0 is spelled out (WGSL leaves it undefined).
      let timespi = slotParam(slotIdx, po);
      let sinadd = slotParam(slotIdx, po + 1u);
      let cosadd = slotParam(slotIdx, po + 2u);
      let t = timespi * (p.x + p.y);
      let r = select(atan2(p.x, p.y), 0.0, p.x == 0.0 && p.y == 0.0) / PI;
      return vec3f((sin(t) + cosadd) * r, (cos(t) + sinadd) * r, p.z);
    }
    case 48u: { // secant2 — flam3 var46; the lane weight sits INSIDE the
      // cosine, and the loop multiplies the returned (x, 1/cos ± 1) back.
      let cr = cos(laneWeight * length(p.xy));
      let icr = 1.0 / cr;
      return vec3f(p.x, select(icr - 1.0, icr + 1.0, cr < 0.0), p.z);
    }
    case 49u: { // arch — flam3 var41; ONE draw scaled by the lane weight,
      // which the loop multiplies back onto (sin a, sin²a / cos a).
      let a = rand01(rng) * laneWeight * PI;
      let s = sin(a);
      return vec3f(s, s * s / cos(a), p.z);
    }
    case 50u: { // flower — flam3 var51; pool (petals, holes). ONE draw, taken
      // at the pole too; the / r pole takes planar zero.
      let petals = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let k = (u - holes) * cos(petals * atan2(p.y, p.x)) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 51u: { // blob — flam3 var23; pool (low, high, waves). a = atan2(x, y),
      // flam3's swapped precalc_atan; planar zero at the origin.
      let low = slotParam(slotIdx, po);
      let high = slotParam(slotIdx, po + 1u);
      let waves = slotParam(slotIdx, po + 2u);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let R = r * (low + (high - low) * (0.5 + 0.5 * sin(waves * atan2(p.x, p.y))));
      return vec3f(p.x / r * R, p.y / r * R, p.z);
    }
    case 52u: { // pre_blur — never a lane: the packer lifts it into the slot's
      // preBlurWeight stage (applySlot). Unreachable; the zero sum term.
      return vec3f(0.0, 0.0, p.z);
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
      return vec3f(p.x * amp, p.y * amp, p.z);
    }
    case 54u: { // fan2 — flam3 var25; pool (dx = π(x² + EPS), y). a =
      // atan2(x, y) (swapped); flam3's x86 (int) cast spelled out (it
      // overflows at the default x = 0); output sine first, unlike fan.
      let dx = slotParam(slotIdx, po);
      let dy = slotParam(slotIdx, po + 1u);
      let dx2 = 0.5 * dx;
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      var a = atan2(p.x, p.y);
      let q = (a + dy) / dx;
      let n = select(-2147483648.0, trunc(q), q < 2147483648.0 && q >= -2147483648.0);
      let t = a + dy - dx * n;
      a += select(dx2, -dx2, t > dx2);
      return vec3f(r * sin(a), r * cos(a), p.z);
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
      return vec3f(r * cos(a), r * sin(a), p.z);
    }
    case 56u: { // rays — flam3 var44; ONE draw, the lane weight sits inside
      // the angle AND the radius, and the loop multiplies one more back.
      let ang = laneWeight * rand01(rng) * PI;
      let r = laneWeight / (dot(p.xy, p.xy) + FLAM3_EPS);
      let tanr = tan(ang) * r;
      return vec3f(tanr * cos(p.x), tanr * sin(p.y), p.z);
    }
    case 57u: { // tangent — flam3 var42.
      return vec3f(sin(p.x) / cos(p.y), tan(p.y), p.z);
    }
    case 58u: { // blade — flam3 var45; ONE draw scaled by the lane weight;
      // both outputs read x, flam3's quirk.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let c = cos(r);
      return vec3f(p.x * (c + s), p.x * (c - s), p.z);
    }
    case 59u: { // conic — flam3 var52; pool (eccentricity, holes). ONE draw,
      // taken even at the pole, which is planar zero.
      let e = slotParam(slotIdx, po);
      let holes = slotParam(slotIdx, po + 1u);
      let u = rand01(rng);
      let r = length(p.xy);
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let k = (u - holes) * e / (1.0 + e * p.x / r) / r;
      return vec3f(k * p.x, k * p.y, p.z);
    }
    case 60u: { // split — flam3 var74; pool (xsize, ysize).
      let xs = slotParam(slotIdx, po);
      let ys = slotParam(slotIdx, po + 1u);
      let ox = select(-p.x, p.x, cos(p.y * ys * PI) >= 0.0);
      let oy = select(-p.y, p.y, cos(p.x * xs * PI) >= 0.0);
      return vec3f(ox, oy, p.z);
    }
    case 61u: { // twintrian — flam3 var47; ONE draw scaled by the lane
      // weight. log10(sin²r) + cos r, flam3's badvalue (the -inf of
      // sin r = 0, or a NaN) replaced by -30 — spelled out on sin² > 0,
      // since WGSL's log of 0 is not guaranteed -inf.
      let r = rand01(rng) * laneWeight * length(p.xy);
      let s = sin(r);
      let s2 = s * s;
      let diff = select(-30.0, log2(s2) * LOG10_2 + cos(r), s2 > 0.0);
      return vec3f(p.x * diff, p.x * (diff - s * PI), p.z);
    }
    case 62u: { // bent2 — flam3 var54; pool (x, y), the negative-half factors.
      let bx = slotParam(slotIdx, po);
      let by = slotParam(slotIdx, po + 1u);
      return vec3f(select(p.x, p.x * bx, p.x < 0.0), select(p.y, p.y * by, p.y < 0.0), p.z);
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
      return vec3f(rr * cos(a), rr * sin(a), p.z);
    }
    // flam3 batch 7, the complex-function family (var82..var95), spelled
    // as flam3 spells it. A denominator of exactly 0 (the isolated poles,
    // log's origin) takes the CPU's planar zero; WGSL's 1/0 and log(0) are
    // indeterminate, so the guard is required, not just matched.
    case 64u: { // exp — flam3 var82.
      let e = exp(p.x);
      return vec3f(e * cos(p.y), e * sin(p.y), p.z);
    }
    case 65u: { // log — flam3 var83; flam3's atan2(y, x).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      return vec3f(0.5 * log(r2), atan2(p.y, p.x), p.z);
    }
    case 66u: { // sin — flam3 var84.
      return vec3f(sin(p.x) * cosh(p.y), cos(p.x) * sinh(p.y), p.z);
    }
    case 67u: { // cos — flam3 var85.
      return vec3f(cos(p.x) * cosh(p.y), -(sin(p.x) * sinh(p.y)), p.z);
    }
    case 68u: { // tan — flam3 var86.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(t * sin(2.0 * p.x), t * sinh(2.0 * p.y), p.z);
    }
    case 69u: { // sec — flam3 var87.
      let d = cos(2.0 * p.x) + cosh(2.0 * p.y);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 2.0 / d;
      return vec3f(t * cos(p.x) * cosh(p.y), t * sin(p.x) * sinh(p.y), p.z);
    }
    case 70u: { // csc — flam3 var88.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 2.0 / d;
      return vec3f(t * sin(p.x) * cosh(p.y), -(t * cos(p.x) * sinh(p.y)), p.z);
    }
    case 71u: { // cot — flam3 var89.
      let d = cosh(2.0 * p.y) - cos(2.0 * p.x);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(t * sin(2.0 * p.x), -(t * sinh(2.0 * p.y)), p.z);
    }
    case 72u: { // sinh — flam3 var90.
      return vec3f(sinh(p.x) * cos(p.y), cosh(p.x) * sin(p.y), p.z);
    }
    case 73u: { // cosh — flam3 var91.
      return vec3f(cosh(p.x) * cos(p.y), sinh(p.x) * sin(p.y), p.z);
    }
    case 74u: { // tanh — flam3 var92.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z);
    }
    case 75u: { // sech — flam3 var93.
      let d = cos(2.0 * p.y) + cosh(2.0 * p.x);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 2.0 / d;
      return vec3f(t * cos(p.y) * cosh(p.x), -(t * sin(p.y) * sinh(p.x)), p.z);
    }
    case 76u: { // csch — flam3 var94.
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 2.0 / d;
      return vec3f(t * sinh(p.x) * cos(p.y), -(t * cosh(p.x) * sin(p.y)), p.z);
    }
    case 77u: { // coth — flam3 var95; +sin 2y, flam3's quirk: coth(x − iy).
      let d = cosh(2.0 * p.x) - cos(2.0 * p.y);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(t * sinh(2.0 * p.x), t * sin(2.0 * p.y), p.z);
    }
    // flam3 batch 8, the parameterless geometric warps (var43, 56, 57, 61,
    // 62, 64, 66, 70, 72). Every exactly-zero divisor and log(0) takes the
    // CPU's planar zero, guarded because WGSL's 1/0 and log(0) are
    // indeterminate.
    case 78u: { // square — flam3 var43; TWO draws, the input unread.
      let u = rand01(rng) - 0.5;
      return vec3f(u, rand01(rng) - 0.5, p.z);
    }
    case 79u: { // boarders — flam3 var56; ONE draw, taken first. WGSL's
      // round() is C's rint (ties to even). A lattice point on the shear
      // branch (flam3's 0/0) is planar zero.
      let rnd = round(p.xy);
      let o = p.xy - rnd;
      let u = rand01(rng);
      if (u >= 0.75) {
        return vec3f(o * 0.5 + rnd, p.z);
      }
      if (abs(o.x) >= abs(o.y)) {
        if (o.x == 0.0) {
          return vec3f(0.0, 0.0, p.z);
        }
        let sx = select(-0.25, 0.25, o.x >= 0.0);
        return vec3f(o.x * 0.5 + rnd.x + sx, o.y * 0.5 + rnd.y + sx * o.y / o.x, p.z);
      }
      let sy = select(-0.25, 0.25, o.y >= 0.0);
      return vec3f(o.x * 0.5 + rnd.x + o.x / o.y * sy, o.y * 0.5 + rnd.y + sy, p.z);
    }
    case 80u: { // butterfly — flam3 var57; flam3's EPS keeps the origin finite.
      let y2 = p.y * 2.0;
      let r = 1.3029400317411197 * sqrt(abs(p.x * p.y) / (FLAM3_EPS + p.x * p.x + y2 * y2));
      return vec3f(r * p.x, r * y2, p.z);
    }
    case 81u: { // edisc — flam3 var61; the CPU's rounding clamps (sqrt and
      // acos are undefined outside their domains here, not merely NaN).
      let tmp = dot(p.xy, p.xy) + 1.0;
      let tmp2 = 2.0 * p.x;
      let xmax = (sqrt(max(0.0, tmp + tmp2)) + sqrt(max(0.0, tmp - tmp2))) * 0.5;
      let a1 = log(xmax + sqrt(max(0.0, xmax - 1.0)));
      let a2 = -acos(clamp(p.x / xmax, -1.0, 1.0));
      let snv = select(sin(a1), -sin(a1), p.y > 0.0);
      return vec3f(cosh(a2) * cos(a1) / 11.57034632, sinh(a2) * snv / 11.57034632, p.z);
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
      return vec3f(atan2(a, sb) / (PI * 0.5), select(-l, l, p.y > 0.0), p.z);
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
        return vec3f(sign(p.x), 0.0, p.z);
      }
      let sh = sinh(0.5 * p.x);
      let sn = sin(0.5 * p.y);
      let d = 2.0 * (sh * sh + sn * sn);
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let t = 1.0 / d;
      return vec3f(t * sinh(p.x), t * sin(p.y), p.z);
    }
    case 84u: { // loonie — flam3 var66; the lane weight sets the circle,
      // and the contribution comes back over it.
      let r2 = dot(p.xy, p.xy);
      let w2 = laneWeight * laneWeight;
      if (r2 >= w2) {
        return p;
      }
      if (r2 == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let r = sqrt(w2 / r2 - 1.0);
      return vec3f(r * p.x, r * p.y, p.z);
    }
    case 85u: { // polar2 — flam3 var70; flam3's swapped atan2(x, y).
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      return vec3f(atan2(p.x, p.y) / PI, log(r2) / (2.0 * PI), p.z);
    }
    case 86u: { // scry — flam3 var72; flam3 never multiplies by the weight,
      // so the lane returns its value over laneWeight.
      let t = dot(p.xy, p.xy);
      let d = sqrt(t) * (t + 1.0 / (laneWeight + FLAM3_EPS));
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let r = 1.0 / d / laneWeight;
      return vec3f(p.x * r, p.y * r, p.z);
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
        return vec3f(0.0, 0.0, p.z);
      }
      var c = floor(p.xy / size);
      let dxy = p.xy - c * size;
      c = select(-(2.0 * c + 1.0), c * 2.0, c >= vec2f(0.0));
      return vec3f(dxy.x + c.x * size, -(dxy.y + c.y * size), p.z);
    }
    case 88u: { // escher — flam3 var63; pool (beta). z^(vc + i·vd).
      let beta = slotParam(slotIdx, po);
      let vc = 0.5 * (1.0 + cos(beta));
      let vd = 0.5 * sin(beta);
      let r2 = dot(p.xy, p.xy);
      if (r2 == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(r2);
      let m = exp(vc * lnr - vd * a);
      let n = vc * a + vd * lnr;
      return vec3f(m * cos(n), m * sin(n), p.z);
    }
    case 89u: { // modulus — flam3 var68; pool (x, y). WGSL's f32 % is C's
      // truncated fmod; a zero half-width is the CPU's 0.
      let m = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      let r = 2.0 * m;
      let hi = select(-m + (p.xy + m) % r, vec2f(0.0), r == vec2f(0.0));
      let lo = select(m - (m - p.xy) % r, vec2f(0.0), r == vec2f(0.0));
      let q = select(select(p.xy, lo, p.xy < -m), hi, p.xy > m);
      return vec3f(q, p.z);
    }
    case 90u: { // splits — flam3 var75; pool (x, y).
      let s = vec2f(slotParam(slotIdx, po), slotParam(slotIdx, po + 1u));
      return vec3f(select(p.xy - s, p.xy + s, p.xy >= vec2f(0.0)), p.z);
    }
    case 91u: { // stripes — flam3 var76; pool (space, warp).
      let space = slotParam(slotIdx, po);
      let warp = slotParam(slotIdx, po + 1u);
      let roundx = floor(p.x + 0.5);
      let offsetx = p.x - roundx;
      return vec3f(offsetx * (1.0 - space) + roundx, p.y + offsetx * offsetx * warp, p.z);
    }
    case 92u: { // whorl — flam3 var80; pool (inside, outside); the lane
      // weight sets the circle and the contribution comes back over it.
      let inside = slotParam(slotIdx, po);
      let outside = slotParam(slotIdx, po + 1u);
      let r = length(p.xy);
      let d = laneWeight - r;
      if (d == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let a = select(atan2(p.y, p.x), 0.0, r == 0.0) + select(outside, inside, r < laneWeight) / d;
      return vec3f(r * cos(a), r * sin(a), p.z);
    }
    case 93u: { // flux — flam3 var97; pool (spread); bipolar about
      // (±laneWeight, 0), the contribution back over the lane weight.
      let k = 2.0 + slotParam(slotIdx, po);
      let xpw = p.x + laneWeight;
      let xmw = p.x - laneWeight;
      let den = sqrt(p.y * p.y + xmw * xmw);
      if (den == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let avgr = k * sqrt(sqrt(p.y * p.y + xpw * xpw) / den);
      let ap = select(atan2(p.y, xpw), 0.0, p.y == 0.0 && xpw == 0.0);
      let avga = (atan2(p.y, xmw) - ap) * 0.5;
      return vec3f(avgr * cos(avga), avgr * sin(avga), p.z);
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
        return vec3f(0.0, 0.0, p.z);
      }
      let vc = cr / power;
      let vd = ci / power;
      let a = atan2(p.y, p.x);
      let lnr = 0.5 * log(sumsq);
      let ang = vc * a + vd * lnr + (2.0 * PI / power) * floor(power * u);
      let m = exp(vc * lnr - vd * a);
      return vec3f(m * cos(ang), m * sin(ang), p.z);
    }
    case 95u: { // curve — flam3 var60; pool (xamp, yamp, xlength, ylength).
      let xamp = slotParam(slotIdx, po);
      let yamp = slotParam(slotIdx, po + 1u);
      let xl = max(slotParam(slotIdx, po + 2u) * slotParam(slotIdx, po + 2u), 1e-20);
      let yl = max(slotParam(slotIdx, po + 3u) * slotParam(slotIdx, po + 3u), 1e-20);
      return vec3f(p.x + xamp * exp(-p.y * p.y / xl), p.y + yamp * exp(-p.x * p.x / yl), p.z);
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
        return vec3f(r * cos(a) + lx / laneWeight, r * sin(a) - ly / laneWeight, p.z);
      }
      if (r == 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let k = 1.0 + space / r;
      return vec3f(k * px + lx / laneWeight, k * py - ly / laneWeight, p.z);
    }
    case 97u: { // oscilloscope — flam3 var69; pool (separation, frequency,
      // amplitude, damping); flam3 branches on damping == 0.
      let sep = slotParam(slotIdx, po);
      let tpf = 2.0 * PI * slotParam(slotIdx, po + 1u);
      let amp = slotParam(slotIdx, po + 2u);
      let damp = slotParam(slotIdx, po + 3u);
      let env = select(exp(-abs(p.x) * damp), 1.0, damp == 0.0);
      let t = amp * env * cos(tpf * p.x) + sep;
      return vec3f(p.x, select(p.y, -p.y, abs(p.y) <= t), p.z);
    }
    case 98u: { // popcorn2 — flam3 var71; pool (x, y, c).
      let px = slotParam(slotIdx, po);
      let py = slotParam(slotIdx, po + 1u);
      let c = slotParam(slotIdx, po + 2u);
      return vec3f(p.x + px * sin(tan(p.y * c)), p.y + py * sin(tan(p.x * c)), p.z);
    }
    case 99u: { // separation — flam3 var73; pool (x, xinside, y, yinside).
      let sx = slotParam(slotIdx, po);
      let xin = slotParam(slotIdx, po + 1u);
      let sy = slotParam(slotIdx, po + 2u);
      let yin = slotParam(slotIdx, po + 3u);
      let hx = sqrt(p.x * p.x + sx * sx);
      let hy = sqrt(p.y * p.y + sy * sy);
      return vec3f(
        select(-(hx + p.x * xin), hx - p.x * xin, p.x > 0.0),
        select(-(hy + p.y * yin), hy - p.y * yin, p.y > 0.0),
        p.z,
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
      return vec3f(rr * cos(a), rr * sin(a), p.z);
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
        return vec3f(0.0, 0.0, p.z);
      }
      let cn = dist / power / 2.0;
      let sumsq = dot(p.xy, p.xy);
      if (sumsq == 0.0 && cn < 0.0) {
        return vec3f(0.0, 0.0, p.z);
      }
      let r = select(pow(sumsq, cn), select(0.0, 1.0, cn == 0.0), sumsq == 0.0);
      let t = trunc(abs(power) * u);
      var a = (select(atan2(p.y, p.x), 0.0, sumsq == 0.0) + 2.0 * PI * t) / power;
      let c = floor((count * a + PI) / PI * 0.5);
      a = a * (1.0 - angle * count / PI * 0.5) + c * angle;
      return vec3f(r * cos(a), r * sin(a), p.z);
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
      return vec3f(p.x + sym * (dx - p.x), dy, p.z);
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
        return vec3f(0.0, 0.0, p.z);
      }
      let radV = 1.0 / den;
      return vec3f(radV * (reU * reV + imU * imV), radV * (imU * reV - reU * imV), p.z);
    }
    default: {
      return p;
    }
  }
}

// One slot's full map: affine, then the weighted variation blend (left to
// right, so stochastic variations consume the RNG in list order), then the
// symmetry post-rotation. Mirrors accumulateFlame's inlined stepOrbit body —
// including its emitter (condensation) branch: when this slot's BASE
// transform carries a prepared emitter, the incoming point p and the
// variation blend are IGNORED and the new point is a fresh shape sample
// posed by this slot's OWN affine rows (stepOrbit's applyAffine(prepared.
// affines[idx], sample)), consuming exactly one primary rng draw beyond
// the transform pick regardless of what the sampler spends (emitterNext's
// own doc). Post-rotation is unconditional either way — a kaleidoscope
// copy's post-rotation bends an emitted point exactly as it bends a
// warped one.
fn applySlot(slotIdx: u32, p: vec3f, rng: ptr<function, vec2u>) -> vec3f {
  let s = slots[slotIdx];
  var q: vec3f;
  if (s.emitterFlag == 1u) {
    // pcgNext, not rand01: the seed wants the PRIMARY stream's full 32-bit
    // spread (emitterSeed's own CPU-side draw is full-width), where rand01's
    // f32 conversion only carries the top 24 bits.
    var derived = pcgNext(rng);
    let sample = emitterSampleSlot(&derived, slotIdx);
    q = vec3f(
      dot(s.rowX.xyz, sample) + s.rowX.w,
      dot(s.rowY.xyz, sample) + s.rowY.w,
      dot(s.rowZ.xyz, sample) + s.rowZ.w,
    );
  } else {
    let a0 = vec3f(
      dot(s.rowX.xyz, p) + s.rowX.w,
      dot(s.rowY.xyz, p) + s.rowY.w,
      dot(s.rowZ.xyz, p) + s.rowZ.w,
    );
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
        a = vec3f(a.x + g * cos(ang), a.y + g * sin(ang), a.z);
      }
      // rings' coefficient is the slot's own affine x-translation, read once.
      let ringsDx = slots[slotIdx].rowX.w * slots[slotIdx].rowX.w + FLAM3_EPS;
      var acc = vec3f(0.0);
      for (var v = 0u; v < laneCount; v++) {
        let w = slots[slotIdx].laneWeights[v >> 2u][v & 3u];
        let code = slots[slotIdx].laneTypes[v >> 2u][v & 3u];
        acc += w * applyVariation(code & 0xFFFFu, a, rng, slotIdx, code >> 16u, ringsDx, w);
      }
      q = acc;
    }
  }
  if (s.hasPost == 1u) {
    // The slot's POST stage — the kaleidoscope copy rotation composed with
    // the base map's own post-affine (flam3's post=) when it authors one,
    // the rotation alone otherwise. The translation rides the rows' free
    // .w lanes (the wire's one post block — see the Slot layout doc); for
    // a rotation-only stage those lanes are zero and the added term is
    // exactly the linear-only apply this block was before posts existed.
    q = vec3f(
      dot(s.postX.xyz, q) + s.postX.w,
      dot(s.postY.xyz, q) + s.postY.w,
      dot(s.postZ.xyz, q) + s.postZ.w,
    );
  }
  return q;
}

// --- pickIndex (chaos-game.ts): the chi row draw when rows are present and
// the chain has a previous base, else uniform draw or weighted lower bound —
// the whole selection in ONE function so the main loop and the re-fuse
// warm-up cannot drift. EXACTLY ONE rand01 draw on every path (pickIndex's
// stream discipline), the same lower-bound search convention over each
// cumulative table, and pickIndex's degenerate-row tolerance: a row whose
// stored total is 0 — the packer transfers the oracle's own
// chaosFallbackRows decision as exactly that — falls through to the global
// table, one draw either way. prevBasePlus1 is the chi selection state's +1
// encoding (0 = no previous map, the entry pick, which uses the global
// table exactly as before chi existed). Row i's total sits at chaosRows[i];
// its cumulative row over the EXPANDED slots starts at
// baseTransformCount + i * transformCount (see the chaosRows layout doc).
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
    // "needle", not "target": target is a WGSL reserved identifier.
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

@compute @workgroup_size(${WORKGROUP_SIZE})
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  let chainIdx = gid.x;
  if (chainIdx >= params.numChains) {
    return;
  }
  var pos = chains[chainIdx].pos.xyz;
  var colorCoord = chains[chainIdx].pos.w;
  var rng = chains[chainIdx].aux.xy;
  // Graph-directed selection state (aux.z — see the Chain layout doc): low
  // half prevBase + 1 (0 = the entry pick), high half the current chaos
  // sub-orbit's plotted-point count. A packed chain's zeroed word is
  // exactly a fresh histogram's state. Dead registers without chi rows.
  var chiPrev = chains[chainIdx].aux.z & 0xFFFFu;
  var chiSub = chains[chainIdx].aux.z >> 16u;

  for (var n = 0u; n < params.itersPerInvocation; n++) {
    // Sub-orbit re-fuse (chaos-game.ts's CHAOS_SUB_ORBIT_POINTS) —
    // accumulateFlame's chi block, per chain: every K PLOTTED points,
    // reseed the orbit from the one stream, reset to the entry pick, and
    // warm the fresh orbit up unrecorded, or a block-diagonal chi would
    // render only each chain's first block. The count-up twin of the CPU's
    // countdown, gated on PLOT exactly as the CPU counts recorded
    // iterations only — the backend's warmup dispatches never advance it.
    // The warm-up steps are EXTRA work beyond itersPerInvocation, mirroring
    // the CPU's own unrecorded loop; the color walk stays untouched during
    // them (stepOrbit never blends c) and resets to 0.5 after, exactly the
    // CPU order.
    if (PLOT && params.chaosEnabled == 1u) {
      if (chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u) {
        pos = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
        chiPrev = 0u;
        for (var k = 0u; k < ${WARMUP_ITERATIONS}u; k++) {
          let wIdx = pickSlot(&rng, chiPrev);
          var wp = applySlot(wIdx, pos, &rng);
          if (!(abs(wp.x) <= ESCAPE_LIMIT && abs(wp.y) <= ESCAPE_LIMIT && abs(wp.z) <= ESCAPE_LIMIT)) {
            wp = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
            chiPrev = 0u;
          } else {
            chiPrev = wIdx % params.baseTransformCount + 1u;
          }
          pos = wp;
        }
        if (params.colorMode == 1u || params.depthZ != 0.0) {
          colorCoord = 0.5;
        }
        chiSub = 0u;
      }
      chiSub = chiSub + 1u;
    }

    // --- pickIndex (chaos-game.ts): uniform draw, or weighted lower bound —
    // and, since the chi lift, the prevBase row draw ahead of both; see
    // pickSlot above.
    let idx = pickSlot(&rng, chiPrev);
    // The BASE map this slot is a (possibly rotated) copy of — accumulateFlame's
    // own idx % baseTransformCount, kept here as the legacy per-transform
    // palette's lookup key at the bottom of the loop. The structural walk just
    // below needs no such fold: packGpuSystem already wrote base map i's color
    // pair into EVERY copy's slot (see the byte-layout doc).
    let baseIdx = idx % params.baseTransformCount;

    // Structural coloring: blend the color coordinate toward this transform's
    // palette slot, at this transform's own speed, BEFORE stepping — exactly
    // accumulateFlame's c = c * (1 - speed) + slot * speed, term for
    // term, and consuming no RNG so the orbit stays identical either way. At
    // the default speed 0.5 this is bit-identical to the halfway blend it
    // replaces: halving is exact in binary FP, so both forms round exactly
    // once, on the same sum.
    if (params.colorMode == 1u || params.depthZ != 0.0) {
      let speed = slots[idx].colorSpeed;
      colorCoord = colorCoord * (1.0 - speed) + slots[idx].colorIndex * speed;
    }

    var np = applySlot(idx, pos, &rng);

    // Escape-reseed, NaN-robust (see the module doc). An escape re-fuses
    // the chi selection state to the entry pick; otherwise the map that
    // produced this step becomes the next pick's prevBase — stepOrbit's
    // escaped/index contract exactly. chiPrev is dead state without chi
    // rows (pickSlot never reads it), so the unguarded update costs a
    // register write and changes nothing.
    if (!(abs(np.x) <= ESCAPE_LIMIT && abs(np.y) <= ESCAPE_LIMIT && abs(np.z) <= ESCAPE_LIMIT)) {
      np = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
      if (params.colorMode == 1u || params.depthZ != 0.0) {
        colorCoord = 0.5;
      }
      chiPrev = 0u;
    } else {
      chiPrev = baseIdx + 1u;
    }
    pos = np;

    if (PLOT) {
      var pp = pos;
      // Scheduled-hybrid post-word (chaos-game.ts's plotPoint, post-word
      // THEN lens): scheduleDepth B-picks — each ONE rand01 draw, exactly
      // the CPU's primary-stream rigidity — bending the plotted point
      // through the B slots appended after the lens slot. applySlot on a B
      // slot is the plain affine (varCount 0, hasPost 0 — see the Slot
      // layout doc), so no extra RNG is consumed beyond the picks. Adopted
      // only while finite (the lens's own < 1e30 f32 stand-in); on
      // overflow the word falls back to the pre-word point, exactly the
      // CPU rule. Zero draws and byte-identical behavior at depth 0.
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
        if (abs(sp.x) < 1e30 && abs(sp.y) < 1e30 && abs(sp.z) < 1e30) {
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
        // CPU adopts the lensed point only when all coordinates are finite;
        // < 1e30 is the f32 stand-in (inf and NaN both fail it).
        if (abs(f.x) < 1e30 && abs(f.y) < 1e30 && abs(f.z) < 1e30) {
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
      // Depth lift (depth-lift.ts's depthOffsetZ): the PLOTTED point, after
      // post-word and lens, rises (c - 1/2) * depthZ — never fed back.
      if (params.depthZ != 0.0) {
        pp.z = pp.z + params.depthZ * (colorCoord - 0.5);
      }
      // The map's plot opacity (accumulateFlame's vis): 1 - plotHide,
      // which is exactly 1.0 for every slot that authors none, so the
      // fixed-point weight below is the old constant there.
      let plotVis = 1.0 - slots[idx].plotHide;
      var ci = baseIdx;
      if (params.colorMode == 1u) {
        ci = min(u32(plotColor * 256.0), 255u);
      }
      let rgb = colors[ci].xyz;
      depositPoint(pp, rgb, u32(round(plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0)));

      if (params.echoWeight > 0.0) {
        let d = pp - params.echoCenterR2.xyz;
        // The explorer shader's f32 centre floor, deliberately NOT the CPU
        // oracle's 1e-12*rho: f32 rounding around c is much larger.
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
        let echoWeightFix = u32(round(params.echoWeight * plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0));
        depositPoint(inv, echoRgb, echoWeightFix);
      }
    }
  }

  chains[chainIdx].pos = vec4f(pos, colorCoord);
  chains[chainIdx].aux.x = rng.x;
  // Chi selection state rides the chain across dispatches exactly as the
  // CPU's rides the histogram (orbitPrevBase/orbitChaosLeft), so the
  // re-fuse cadence is independent of dispatch boundaries. Guarded so a
  // chi-free document's chains buffer stays byte-identical in VRAM too.
  if (params.chaosEnabled == 1u) {
    chains[chainIdx].aux.z = (chiSub << 16u) | chiPrev;
  }
}
`;

/** Build the active point-tiling specialization without changing the
 * historical exported kernel. The backend calls this only when it also
 * installs the binding-7 plan tail and binding-8 chain-state buffer; absent
 * tiling continues to compile {@link FLAME_GPU_KERNEL_WGSL} literally. */
export function buildFlameGpuPointTilingKernel(
  pointTilingWgsl: string,
): string {
  const bindingMarker =
    "@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;";
  const plotStartMarker = "      var ci = baseIdx;";
  const echoStartMarker = "      if (params.echoWeight > 0.0) {";
  const plotEndMarker = "    }\n  }\n\n  chains[chainIdx]";
  const bindingAt = FLAME_GPU_KERNEL_WGSL.indexOf(bindingMarker);
  const plotStart = FLAME_GPU_KERNEL_WGSL.indexOf(plotStartMarker);
  const plotEnd = FLAME_GPU_KERNEL_WGSL.indexOf(plotEndMarker, plotStart);
  const echoStart = FLAME_GPU_KERNEL_WGSL.indexOf(echoStartMarker, plotStart);
  if (
    bindingAt < 0 ||
    plotStart < 0 ||
    echoStart < plotStart ||
    plotEnd < echoStart ||
    FLAME_GPU_KERNEL_WGSL.indexOf(echoStartMarker, echoStart + 1) >= 0
  ) {
    throw new Error("3D Flame point-tiling kernel markers drifted");
  }
  // Reuse the historical echo body verbatim apart from its source and
  // multiplicity. The absent-tiling export and its frozen wire stay exact,
  // while both paths keep one definition of inversion, LUT and tint.
  const tiledEcho = FLAME_GPU_KERNEL_WGSL.slice(echoStart, plotEnd)
    .replace(/\bpp\b/g, "pointTilingImage.point.xyz")
    .replace(
      "params.echoWeight *",
      "pointTilingImage.weight * params.echoWeight *",
    )
    .replace(/^ {6}/gm, "          ");
  const withBinding =
    FLAME_GPU_KERNEL_WGSL.slice(0, bindingAt + bindingMarker.length) +
    "\n" +
    pointTilingWgsl +
    FLAME_GPU_KERNEL_WGSL.slice(bindingAt + bindingMarker.length);
  const inserted = withBinding.length - FLAME_GPU_KERNEL_WGSL.length;
  const activePlot = /* wgsl */ `      var ci = baseIdx;
      if (params.colorMode == 1u) {
        ci = min(u32(plotColor * 256.0), 255u);
      }
      let rgb = colors[ci].xyz;
      let pointTilingState = &pointTilingStates[chainIdx];
      let pointTilingAttempt = pointTilingBegin(
        vec4f(pp, 0.0), pointTilingState, chainIdx,
      );
      for (var pointTilingSample = 0u;
        pointTilingSample < pointTilingAttempt.selected;
        pointTilingSample++) {
        let pointTilingImage = pointTilingImageAt(
          vec4f(pp, 0.0), pointTilingAttempt, pointTilingSample,
        );
        if (pointTilingImage.emitted == 1u) {
          let pointTilingWeightFix = u32(round(
            pointTilingImage.weight * plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0,
          ));
          depositPoint(pointTilingImage.point.xyz, rgb, pointTilingWeightFix);
${tiledEcho}
          pointTilingRecordEmitted(pointTilingState);
        }
      }
`;
  return (
    withBinding.slice(0, plotStart + inserted) +
    activePlot +
    withBinding.slice(plotEnd + inserted)
  );
}
