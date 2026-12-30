/**
 * The 4D Flame kernel's declarations and primitives: constants, structs,
 * bindings, pipeline overrides, the two deposits and the RNG stream.
 * `flame-gpu-4d.ts` composes the kernel; this is its first part. The structs
 * mirror `flame-gpu-4d-wire.ts`'s byte layouts.
 */
import { SLICE_GHOST_FLOOR } from "../shape/project4";
import { MAX_SLOT_LANES, MAX_SLOT_PARAM_FLOATS } from "./flame-gpu-wire";
import { MAX_SHAPE_PARTS } from "../shape/shapes";
import {
  ADD_U64_WGSL,
  EMITTER_PART_STRUCT_WGSL,
  PCG_NEXT_WGSL,
  RAND01_WGSL,
} from "./flame-gpu-wgsl-shared";

export const FLAME_GPU_PRELUDE_4D_WGSL = /* wgsl */ `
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
${EMITTER_PART_STRUCT_WGSL}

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
${ADD_U64_WGSL}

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
${PCG_NEXT_WGSL}

// [0, 1) — identical to the 3D kernel's (top 24 bits, strictly below 1).
${RAND01_WGSL}

`;
