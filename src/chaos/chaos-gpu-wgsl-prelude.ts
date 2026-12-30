/**
 * The 3D kernel's declarations and primitives: constants, structs,
 * bindings, pipeline overrides, the deposit and the RNG stream.
 * `chaos-gpu.ts` composes the kernel; this is its first part. The structs
 * mirror `chaos-gpu-wire.ts`'s byte layouts.
 */
import { MAX_SLOT_LANES, MAX_SLOT_PARAM_FLOATS } from "./chaos-gpu-wire";
import { MAX_SHAPE_PARTS } from "../shape/shapes";
import {
  ADD_U64_WGSL,
  EMITTER_PART_STRUCT_WGSL,
  PCG_NEXT_WGSL,
  RAND01_WGSL,
} from "./chaos-gpu-wgsl-shared";

export const CHAOS_GPU_PRELUDE_WGSL = /* wgsl */ `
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
${EMITTER_PART_STRUCT_WGSL}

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
  // 1 - the map's plot weight (chaos-game-prepare.ts's resolvePlotWeight), stored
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
${ADD_U64_WGSL}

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
${PCG_NEXT_WGSL}

// [0, 1): top 24 bits are exact in f32, so the result is strictly below 1
// (f32(u32max) would round UP to 2^32 and return exactly 1.0).
${RAND01_WGSL}

`;
