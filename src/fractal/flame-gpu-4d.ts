/**
 * The 4D WebGPU flame-accumulation backend's PURE side: the 4D WGSL
 * kernel source, its byte-layout contracts, and the packing/conversion
 * functions that translate between this codebase's plain-object 4D systems
 * and the kernel's flat GPU buffers. The 4D twin of `flame-gpu.ts`, in the
 * house per-dimension style (`chaos-game-4d.ts`, `flame-4d.ts`,
 * `variations4.ts`): a dedicated, hand-unrolled 4D path that mirrors the 3D
 * module's SHAPE without generalizing it — the genuinely dimension-free
 * pieces ARE imported from there (`WORKGROUP_SIZE`, the histogram bucket
 * layout, `KERNEL_VARIATION_INDEX`, `packVariations`, `writeColorEntry`,
 * `planGpuDispatches`), so the two kernels can never drift on those.
 *
 * Everything in this module is dependency-free and browser-free — plain data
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
 * `FLAME_GPU_DOWNSAMPLE_WGSL` (flame-gpu.ts) reads the same scaled 8-word
 * histogram layout in both dimensions. The dimension-named converter stays
 * as the public 4D seam even though its scale is now shared.
 */
import type { Rng } from "./rng";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform4,
} from "./types";
import { createFlameHistogram } from "./flame";
import type { FlameHistogram, Mat4 } from "./flame";
import type { FourDRenderColor } from "./color";
import {
  LEGACY_POSITION_AXIS_COLORS,
  POSITION_COLOR_OFFSET,
  POSITION_COLOR_SCALE,
  W_RAMP_BRIGHTNESS_FLOOR,
  W_RAMP_EXPONENT,
  W_RAMP_GRAY,
} from "./color";
import { sliceColorRemap, SLICE_GHOST_FLOOR } from "./project4";
import type { FourDView, RotorProjection4 } from "./project4";
import { pointTilingGpuWgsl } from "./point-tiling-gpu";
import type { PackedGpuPointTiling } from "./point-tiling-gpu";
// Value imports for the packing functions below the kernel — mirrors
// flame-gpu.ts's own split between type-only and value imports.
import {
  composeAffine4,
  composeLinearAffine4,
  symmetryIsNonFlat,
  symmetryRotation4,
  toTransform4,
} from "./affine4";
import {
  CHAOS_SUB_ORBIT_POINTS,
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  WARMUP_ITERATIONS,
  buildChaosSelection,
  buildScheduleTable,
  derivedColorIndex,
  effectiveSymmetryOrder,
  prepareEmitters,
  resolveFinalColor,
  resolvePlotWeight,
  resolveScheduleDepth,
} from "./chaos-game";
import {
  COLOR_FIXED_POINT_SCALE,
  EMITTER_OVERLAP_ATTEMPTS,
  EMITTER_PART_STRIDE_BYTES,
  HIST_U32_PER_BUCKET,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
  buildGearTriangleTable,
  buildMeshTriangleTable,
  createGearTableBuilder,
  emitterPartWeight,
  finishGearTableBuilder,
  packChaosRowsTable,
  writeColorEntry,
  writeEmitterPart,
  writeSlotLanes,
} from "./flame-gpu";
import type {
  GearTableBuilder,
  GearTableRegion,
  GpuFlameBalloonEchoFields,
} from "./flame-gpu";
import { depthLiftPinsW, pinAffine4W, resolveDepthLift } from "./depth-lift";
import { inflateFinal4, inflateTransforms4 } from "./depth-inflate";
import { mulberry32 } from "./rng";
import { BIPOLAR_SAFE_TERM } from "./variations";
import { MAX_SHAPE_PARTS } from "./shapes";
import type { ShapeSpec } from "./shapes";

/**
 * Fixed-point scale for the soft w-slice weight (see the module doc): the
 * kernel adds `round(weight * 256)` to `hits` and `rgbFixed * round(weight *
 * 256)` to each color channel, and {@link convertGpuHistogram4} divides both
 * back out. 256 quantizes the weight to ≤ 1/512 absolute error per hit —
 * the same bound the 3D kernel's color fixed point already carries.
 */
export { WEIGHT_FIXED_POINT_SCALE } from "./flame-gpu";

/**
 * The `colorKind` values the kernel switches on — packing maps a
 * {@link FourDRenderColor}'s `kind` through this table. Typed as a total
 * Record so adding a variant to `FourDRenderColor` without extending the
 * WGSL switch fails to COMPILE here, instead of silently rendering black —
 * the same guard shape as `KERNEL_VARIATION_INDEX` (flame-gpu.ts).
 */
export const KERNEL_COLOR_KIND: Record<FourDRenderColor["kind"], number> = {
  structural: 0,
  wRamp: 1,
  transform: 2,
  radius: 3,
  height: 4,
  position: 5,
  uniform: 6,
};

/**
 * Byte-layout contracts (WGSL struct rules; the pack* functions below write
 * ArrayBuffers to match, and `flame-gpu-4d.test.ts` pins them):
 *
 * Params4 (uniform, {@link PARAMS4_BYTES} = 480):
 *   0 projX vec4f | 16 projY vec4f | 32 projW vec4f | 48 projS vec4f
 *   64 projC vec4f (the four row constants: x=clipX, y=clipY, z=clipW, w=sRaw)
 *   80 center4 vec4f (radius mode's 4D center; zero otherwise)
 *   96 negColor vec4f | 112 posColor vec4f (wRamp side colors, xyz; zero otherwise)
 *   128 width u32 | 132 height u32 | 136 transformCount u32 | 140 baseTransformCount u32
 *   144 itersPerInvocation u32 | 148 colorKind u32 ({@link KERNEL_COLOR_KIND}) | 152 weighted u32 | 156 hasFinal u32
 *   160 numChains u32 | 164 totalWeight f32 | 168 invWAmp f32 | 172 sliceOn u32
 *   176 sliceCenter f32 | 180 sliceWidth f32 | 184 minD f32 | 188 invRadiusRange f32
 *   192 sliceColorShift f32 | 196 sliceColorInvScale f32 (the slice-relative
 *   remap — `sliceColorRemap`'s (shift, invScale); identity (0, 1) when
 *   off) |
 *   200 echoWeight f32 (zero = off) | 204 echoRho f32 |
 *   208 echoProjX vec4f | 224 echoProjY | 240 echoProjZ (rotor-projected
 *   visible-3D coefficients over the raw plotted vec4) |
 *   256 echoProjC vec4f (xyz constants, w unused) |
 *   272 echoCameraX vec4f | 288 echoCameraY | 304 echoCameraW |
 *   320 echoCenterR2 vec4f (visible-3D center xyz, R squared) |
 *   336 echoTintStrength vec4f (tint rgb, strength) |
 *   352 echoPaletteEnabled u32 | 356 scheduleCount u32 (zero = no
 *   post-word) | 360 scheduleDepth u32 | 364 scheduleWeighted u32 |
 *   368 scheduleTotalWeight f32 | 372 chaosEnabled u32 (zero = no chi
 *   rows — binding 6 is then an unread alias, the echoColors idiom) |
 *   376 emitterOverlapAttempts u32 (the host-packed runtime loop bound,
 *   `flame-gpu.ts`'s {@link EMITTER_OVERLAP_ATTEMPTS}) | 380 depthZ f32
 *   (the depth lift's z amount, `depth-lift.ts`; zero = off, the old pad's
 *   default)
 *   384 colorMin vec4f (raw authored XYZ minima; w = the depth lift's w
 *   amount, zero = off — the lane was unused) |
 *   400 colorInvRangeGamma vec4f (XYZ reciprocal ranges, gamma) |
 *   416 axisX vec4f | 432 axisY | 448 axisZ (position colors, w unused) |
 *   464 uniformColor vec4f (xyz, w unused)
 *
 * Slot4 (storage array element, {@link SLOT4_STRIDE_BYTES} = 1568 stride);
 * slot count = transformCount + 1 + scheduleCount — the expanded transform
 * slots, then the final-transform lens slot (read only when hasFinal = 1,
 * never drawn by the transform pick), then the scheduled-hybrid post-word's
 * B slots: the 3D kernel's appended-B-slots convention verbatim, affine-only
 * (rows + trans + cumWeight meaningful, everything else zero — `applySlot`
 * on one is the plain 4D affine), the document's flat B maps lifted through
 * `toTransform4` at pack exactly as `prepareSchedule4` lifts the CPU
 * oracle's. B slots start at index `transformCount + 1` and are drawn only
 * by the plot loop's schedule pick. The
 * post-rotation rows sit where the 3D Slot's do — right after the affine
 * block, before the variation lanes — but are FOUR full rows, every lane
 * used (a 4D symmetry copy is a 4x4, where 3D's is a 3x3 in three vec4s
 * with a spare `.w`):
 *   0 rowX vec4f (m0..m3) | 16 rowY (m4..m7) | 32 rowZ (m8..m11) | 48 rowW (m12..m15)
 *   64 trans vec4f (t0..t3)
 *   80 postX vec4f (post stage row 0) | 96 postY | 112 postZ | 128 postW
 *     — the slot's POST stage: the copy rotation composed with the base
 *     map's own post-affine (`Rot_k ∘ P`) when it authors one, the rotation
 *     alone otherwise; `hasPost = 0` (the zero default) means no stage.
 *     The four rows are FULL 4x4 rows (no spare `.w`), so the composed
 *     translation rides the appended `postTrans` vec4 at the struct's end
 *     (byte 1216) rather than the 3D Slot's free row lanes.
 *   144 varWeights array<vec4f, 5> | 224 varTypes array<vec4u, 5> (LEGACY; the frozen
 *   first 20 variation-list lanes; the Mandelbox fold
 *   family and the two power maps filled the arrays in order, and the
 *   parametric julia family and curl filled the three lanes that rode
 *   spare, landing exactly ON the capacity with no struct widening)
 *   304 varCount u32 (LEGACY) | 308 hasPost u32 | 312 cumWeight f32
 *   316 colorIndex f32 | 320 colorSpeed f32 (the flam3 color pair,
 *   resolved per BASE map and written into EVERY kaleidoscope copy of it —
 *   exactly like cumWeight's base-map weight — so the kernel reads
 *   `slots[idx]` with no modulo) | 324 plotHide f32 (the 3D Slot's
 *   276 word verbatim: `1 − resolvePlotWeight(opacity)` of the BASE map,
 *   zero = fully visible; the first trailing pad word, no offset moved) |
 *   328..335 trailing pad
 *   336 foldRadii array<vec4f, 3> (LEGACY) — the 3D Slot's lane verbatim:
 *   the fold family's AUTHORED lengths indexed by variation type MINUS 12
 *   ([boxfold, spherefold, mandelbox]), (minRadius^2, fixedRadius^2,
 *   boxLimit, unused). Shared meaning across the two kernels for the same
 *   reason `variations4.ts` imports `resolveFoldRadii` rather than
 *   restating it: what an absent field means must have ONE answer, or a 3D
 *   system and its 4D lift render different objects.
 *   368 emitterFlag u32 | 372 emitterPartCount u32 | 376
 *   emitterTotalWeight f32 | 380 emitterFallbackPart u32 | 384 emitterParts
 *   array<EmitterPart, {@link MAX_SHAPE_PARTS}> (768 B) — flame-gpu.ts's
 *   Slot entry VERBATIM, `writeSlot4Emitter` calling that module's
 *   dimension-free `writeEmitterPart`/triangle-table builders/
 *   `emitterPartWeight` rather than restating them (the shape vocabulary
 *   is 3D always, and a shared `EmitterPart` layout is what lets this
 *   kernel and the 3D one read `emitterTriangleTable` (binding 7 below) the
 *   same way): the sample is embedded at `w = 0` before this slot's OWN
 *   4x4+t affine poses it, `stepOrbit4`'s emitter branch (module doc's own
 *   dimensional-parity paragraph). Its 64-proposal min-index overlap
 *   correction and positive-measure fallback are the 3D Slot's verbatim.
 *   1168 varParams array<vec4f, 3> (LEGACY) — the parametric julia family and
 *   curl's AUTHORED parameters, the 3D Slot's lane verbatim, indexed by
 *   variation type MINUS 17 ([julian, juliascope, curl]): (power, dist)
 *   for the two julia types, (c1, c2) for curl. Shared meaning across the
 *   two kernels for the same reason `variations4.ts` imports
 *   `resolveJuliaParams`/`resolveCurlParams` rather than restating them —
 *   and appended AFTER the emitter block so every pre-julia offset stays
 *   byte-identical, exactly as the 3D Slot did. The spare words carry the
 *   same bipolar/PDJ tuple as the 3D Slot.
 *   1216 postTrans vec4f — the post stage's translation.
 *   1232 varWeightsExtra array<vec4f, 2> | 1264 varTypesExtra
 *   array<vec4u, 2> (LEGACY) — variation-list entries 20..24 in the first
 *   five of eight lanes, appended so the complete old 1232-byte Slot4 is
 *   unchanged.
 *   1296 SPARSE LANE BLOCK — the 3D Slot's block verbatim in shape and
 *   encoding (flame-gpu.ts's `writeSlotLanes` writes both), appended past
 *   the complete legacy Slot4: 1296 laneCount u32 | 1300 preBlurWeight f32
 *   (the first pad word, zero = none) + pad | 1312 laneWeights
 *   array<vec4f, 4> | 1376 laneTypes array<vec4u, 4> (`type | paramOffset
 *   << 16`) | 1440 paramPool array<vec4f, 8>. Every LEGACY field above is
 *   written zero and never read.
 *
 * The stride arithmetic: the pre-symmetry 224 was exactly 14 x 16
 * with no slack — the flam3 color pair had already taken this struct's last
 * two pad words — so the four `vec4f` rows (+64) and `hasPost` (+4) had
 * nowhere to hide. 224 + 68 = 292 bytes of content, and WGSL rounds a struct
 * up to its own alignment (16, from the `vec4f`s), so 292 -> 304 with three
 * trailing pad words. Repurposing a lane instead was not available: unlike
 * the 3D rows, a 4D post-rotation row has no unused `.w`. A later pass
 * added a 17th `VariationType` (`bulb`), which does not fit 16 lanes: both
 * lane arrays grew by one `vec4` (+32 bytes, the smallest step available),
 * so content runs to 324 and the struct rounds 324 -> 336, keeping the same
 * three trailing pad words. The parametric julia family and curl brought
 * the count to 20 — exactly the lane capacity — and their 48-byte `varParams`
 * block appends after the emitter block. The per-transform POST-AFFINE pass
 * appended one more `vec4f` (`postTrans`, the composed post stage's
 * translation — the four post rows are full, so unlike the 3D Slot there is
 * no free `.w` to hide it in), moving the stride 1216 -> 1232 with every
 * pre-post offset byte-identical (the varParams append's discipline, the
 * one layout rule this struct's history keeps re-earning). The five-family
 * flam3 batch then appended 64 bytes for extra weight/type lanes, moving
 * 1232 -> 1296 without touching that complete prefix. The sparse lanes
 * appended 272 bytes (16 lanes x 8 bytes, a 32-float pool, a 16-byte
 * header), 1296 -> 1568, retiring every per-type lane in place.
 *
 * Chain4 (storage array element, {@link CHAIN4_STRIDE_BYTES} = 32 stride):
 *   0 pos vec4f (the FULL 4D orbit point — unlike the 3D Chain, no lane is
 *   spare for the color coordinate) | 16 aux vec4u (x rng state, y the color
 *   coordinate BITCAST to u32 — an f32 stored bit-exactly in a u32 lane; the
 *   kernel round-trips it with WGSL `bitcast`, and `packGpuChains4` writes it
 *   through the buffer's own Float32Array view at the same element, z the
 *   chain's odd PCG stream increment, w the graph-directed selection state
 *   word — the 3D Chain's aux.z encoding VERBATIM (low 16 bits
 *   `prevBase + 1`, 0 = the entry pick; high 16 bits the current chaos
 *   sub-orbit's plotted-point count), landed in the one lane this struct
 *   has free. Zero — every packed chain — is exactly a fresh histogram's
 *   chi state, so `packGpuChains4` writes nothing for it and a chi-free
 *   document's chains buffer is byte-identical to before chi existed)
 *
 * colors: array<vec4u, 256> — gradient LUT (structural/height/radius) or
 * per-transform palette (transform mode), channels pre-scaled by
 * `COLOR_FIXED_POINT_SCALE` via `writeColorEntry`; zeros for wRamp/Position/
 * Uniform (computed from packed Params instead). The independent
 * balloon LUT is the separate echoColors table at binding 5.
 *
 * chaosRows: array<f32> at binding 6 — the graph-directed selection rows
 * (flame-gpu.ts's `packChaosRowsTable` layout, the SAME helper: per-BASE-row
 * totals, then one cumulative row per base over the EXPANDED slots), read
 * only when `chaosEnabled` is 1; a chi-free document aliases the binding to
 * `colors` exactly as an echo-less one aliases binding 5.
 *
 * emitterTriangleTable: array<f32> at binding 7 — flame-gpu.ts's SAME
 * gear/mesh area-CDF regions (this kernel's `writeSlot4Emitter` calls those
 * builders directly); a document with no triangulated emitter part aliases
 * the binding to `colors`, the same idiom.
 *
 * hist: array<atomic<u32>>, `width * height * HIST_U32_PER_BUCKET`, the SAME
 * scaled 8-word emulated-u64 bucket layout as the 3D kernel. The backend
 * still reads it through the dimension-named {@link convertGpuHistogram4}
 * seam.
 */
export const PARAMS4_BYTES = 480;
export const SLOT4_STRIDE_BYTES = 1568;
export const CHAIN4_STRIDE_BYTES = 32;
/** Byte offset of Params4.itersPerInvocation — the one field the driver
 * rewrites mid-session, exactly like the 3D layout's
 * `PARAMS_ITERS_OFFSET_BYTES`. */
export const PARAMS4_ITERS_OFFSET_BYTES = 144;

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

// The gear profile's host-triangulated triangle-fan CDF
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

/**
 * Byte-layout element offsets — 4-byte units into each buffer's combined
 * `Float32Array`/`Uint32Array` view, restating the byte-layout doc comment
 * above (divide any byte offset there by 4). Kept unexported for the same
 * reason flame-gpu.ts keeps its own: `flame-gpu-4d.test.ts` pins the
 * CONTRACT with its own literal offsets, so a mistake here cannot
 * coincidentally agree with a matching mistake in the test.
 */
const F32_PER_SLOT4 = SLOT4_STRIDE_BYTES / 4; // 392.
const SLOT4_ROW_X = 0;
const SLOT4_ROW_Y = 4;
const SLOT4_ROW_Z = 8;
const SLOT4_ROW_W = 12;
const SLOT4_TRANS = 16;
/** The four rows of a slot's POST stage — the kaleidoscope copy's 4x4
 * rotation composed with the base map's own post-affine (`Rot_k ∘ P`) when
 * it authors one, the rotation alone otherwise. Every lane of the rows is
 * used (a 4x4 has no spare `.w`), which is why the composed translation
 * rides the `SLOT4_POST_TRANS` vec4 APPENDED at the struct's end — the
 * varParams append's exact discipline, keeping every pre-post offset
 * byte-identical — rather than the 3D Slot's free row `.w` lanes. */
const SLOT4_POST_X = 20;
const SLOT4_POST_Y = 24;
const SLOT4_POST_Z = 28;
const SLOT4_POST_W = 32;
// Elements 36-76 are the LEGACY per-type lanes (varWeights/varTypes/
// varCount): frozen in place, written zero since the sparse lanes
// ({@link SLOT4_LANE_BLOCK}) replaced them, never read by the kernel.
const SLOT4_HAS_POST = 77;
const SLOT4_CUM_WEIGHT = 78;
/** The flam3 color pair, resolved per BASE map and replicated across
 * its kaleidoscope copies (see {@link packGpuSystem4}) — the kernel's
 * structural walk reads them straight off the picked slot. */
const SLOT4_COLOR_INDEX = 79;
const SLOT4_COLOR_SPEED = 80;
/** `1 − plot weight` of the BASE map — the 3D Slot's `SLOT_PLOT_HIDE`
 * verbatim, in the first trailing pad word: zero is fully visible. */
const SLOT4_PLOT_HIDE = 81;
// Elements 82-83 are Slot4's remaining trailing pad, left at the
// ArrayBuffer's zero default.
// Elements 84-95 are the LEGACY type-indexed foldRadii lane — frozen,
// zero, unread.
/** Shape-emitter (condensation) block — the 3D Slot's entry one dimension
 * up (byte-layout doc's Slot4 entry): header vec4 (element 99 the
 * positive-measure fallback index) then `{@link MAX_SHAPE_PARTS}`
 * contiguous `EmitterPart`
 * blocks, part `i` at `SLOT4_EMITTER_PARTS + i * F32_PER_EMITTER_PART` —
 * `F32_PER_EMITTER_PART` and every `EP_*` field offset are flame-gpu.ts's
 * own (imported), since the part layout is dimension-free. */
const SLOT4_EMITTER_FLAG = 96;
const SLOT4_EMITTER_PART_COUNT = 97;
const SLOT4_EMITTER_TOTAL_WEIGHT = 98;
const SLOT4_EMITTER_FALLBACK_PART = 99;
const SLOT4_EMITTER_PARTS = 100;
const F32_PER_EMITTER_PART = EMITTER_PART_STRIDE_BYTES / 4; // 24.
// Elements 292-303 are the LEGACY varParams lane — frozen, zero, unread.
/** The POST stage's translation vec4, APPENDED at the struct's end (element
 * 304, byte 1216 — the first offset this post-affine pass moved; stride
 * 1216 -> 1232). Zero for a rotation-only stage, so every pre-post slot
 * packs byte-identically. */
const SLOT4_POST_TRANS = 304;
// Elements 308-323 are the LEGACY varWeightsExtra/varTypesExtra arrays —
// frozen, zero, unread.
/** The sparse lane block appended at byte 1296 (element 324), past the
 * complete legacy Slot4 — the 3D Slot's block verbatim in shape, written by
 * flame-gpu.ts's shared `writeSlotLanes` (which owns the in-block offsets),
 * so the two kernels cannot disagree about a lane's encoding. */
const SLOT4_LANE_BLOCK = 324;

const F32_PER_CHAIN4 = CHAIN4_STRIDE_BYTES / 4; // 8.
const CHAIN4_POS = 0; // pos.xyzw: the full 4D orbit point.
const CHAIN4_AUX_RNG = 4; // aux.x: rng state.
/** aux.y: the color coordinate — an f32 written through the buffer's
 * Float32Array view into a u32 lane; the kernel bitcasts it back. */
const CHAIN4_AUX_COLOR = 5;
// aux.z: odd PCG stream increment. aux.w is the chi selection state word
// (see the Chain4 layout doc — the 3D Chain's aux.z encoding in this
// struct's one free lane), whose zero default IS the fresh entry-pick
// state — so the packer writes nothing for it.
const CHAIN4_AUX_INC = 6;

const PARAMS4_PROJ_X = 0;
const PARAMS4_PROJ_Y = 4;
const PARAMS4_PROJ_W = 8;
const PARAMS4_PROJ_S = 12;
const PARAMS4_PROJ_C = 16;
const PARAMS4_CENTER = 20;
const PARAMS4_NEG_COLOR = 24;
const PARAMS4_POS_COLOR = 28;
const PARAMS4_WIDTH = 32;
const PARAMS4_HEIGHT = 33;
const PARAMS4_TRANSFORM_COUNT = 34;
const PARAMS4_BASE_TRANSFORM_COUNT = 35;
// Reuse the exported byte offset (rather than a fresh literal) so the two
// can never silently drift apart — the one field the driver rewrites
// mid-session, same discipline as flame-gpu.ts.
const PARAMS4_ITERS_PER_INVOCATION = PARAMS4_ITERS_OFFSET_BYTES / 4;
const PARAMS4_COLOR_KIND = 37;
const PARAMS4_WEIGHTED = 38;
const PARAMS4_HAS_FINAL = 39;
const PARAMS4_NUM_CHAINS = 40;
const PARAMS4_TOTAL_WEIGHT = 41;
const PARAMS4_INV_W_AMP = 42;
const PARAMS4_SLICE_ON = 43;
const PARAMS4_SLICE_CENTER = 44;
const PARAMS4_SLICE_WIDTH = 45;
const PARAMS4_MIN_D = 46;
const PARAMS4_INV_RADIUS_RANGE = 47;
const PARAMS4_SLICE_COLOR_SHIFT = 48;
const PARAMS4_SLICE_COLOR_INV_SCALE = 49;
const PARAMS4_ECHO_WEIGHT = 50;
const PARAMS4_ECHO_RHO = 51;
const PARAMS4_ECHO_PROJ_X = 52;
const PARAMS4_ECHO_PROJ_Y = 56;
const PARAMS4_ECHO_PROJ_Z = 60;
const PARAMS4_ECHO_PROJ_C = 64;
const PARAMS4_ECHO_CAMERA_X = 68;
const PARAMS4_ECHO_CAMERA_Y = 72;
const PARAMS4_ECHO_CAMERA_W = 76;
const PARAMS4_ECHO_CENTER_R2 = 80;
const PARAMS4_ECHO_TINT_STRENGTH = 84;
const PARAMS4_ECHO_PALETTE_ENABLED = 88;
const PARAMS4_SCHEDULE_COUNT = 89;
const PARAMS4_SCHEDULE_DEPTH = 90;
const PARAMS4_SCHEDULE_WEIGHTED = 91;
const PARAMS4_SCHEDULE_TOTAL_WEIGHT = 92;
const PARAMS4_CHAOS_ENABLED = 93;
const PARAMS4_EMITTER_OVERLAP_ATTEMPTS = 94;
const PARAMS4_DEPTH_Z = 95;
const PARAMS4_COLOR_MIN = 96;
const PARAMS4_COLOR_INV_RANGE_GAMMA = 100;
const PARAMS4_AXIS_X = 104;
const PARAMS4_AXIS_Y = 108;
const PARAMS4_AXIS_Z = 112;
const PARAMS4_UNIFORM_COLOR = 116;

/**
 * A 4D chaos-game system in exactly the shape {@link packGpuSystem4} needs —
 * the GPU counterpart of the arguments `prepareChaosGame4` takes, plus the
 * session's already-built {@link FourDRenderColor} (the worker constructs it
 * once per accumulation — see `flame-worker-core.ts`'s `buildFourDColor` —
 * so the packer consumes THAT, rather than restating its palette/LUT
 * dispatch and risking drift).
 */
export interface GpuFlameSystemSpec4 {
  transforms4: Transform4[];
  finalTransform4: Transform4 | null;
  /** Kaleidoscope symmetry — see `chaos-game-4d.ts`'s
   * `prepareChaosGame4`, whose expansion this packer restates. Order 1 (any
   * plane, any twist) packs exactly one unrotated copy of each base map, i.e.
   * the pre-symmetry buffers byte for byte. */
  symmetry: SymmetryParams;
  color: FourDRenderColor;
  /** The scheduled-hybrid post-word block, in the DOCUMENT's flat 3D form —
   * the packer lifts B through `toTransform4` exactly as
   * `prepareSchedule4` lifts the CPU oracle's (one wire shape for both
   * dimensions). Absent/`null`/empty is the byte-identical no-post-word
   * path. */
  schedule?: HybridSchedule | null;
  /** The depth lift ({@link DepthLift}): both amounts are read here.
   * Absent/`null`/zero packs {@link PackedGpuSystem4.depthZ}/`depthW` 0,
   * the byte-identical params block. */
  depthLift?: DepthLift | null;
}

/**
 * {@link packGpuSystem4}'s result: the packed GPU buffers plus the scalar
 * fields {@link packGpuParams4} needs to describe them — the 4D counterpart
 * of flame-gpu.ts's `PackedGpuSystem`, minus its `colorMode` (the color
 * dispatch here is {@link KERNEL_COLOR_KIND}, derived from the
 * {@link FourDRenderColor} both packers consume).
 */
export interface PackedGpuSystem4 {
  /** `(transformCount + 1 + scheduleCount) * SLOT4_STRIDE_BYTES` — one slot
   * per expanded (copy, base transform) pair, plus the final-transform lens
   * slot, plus the schedule's B slots (see the byte-layout doc). */
  slots: ArrayBuffer;
  /** flame-gpu.ts's `COLORS_BYTES` — always the full 256-entry table,
   * however many entries are actually meaningful (zeros for wRamp). */
  colors: ArrayBuffer;
  /** Expanded slot count feeding the kernel's pick — `order *
   * baseTransformCount`. */
  transformCount: number;
  /** `transforms4.length`: the number of BASE (un-rotated) maps, which the
   * kernel folds a picked slot back onto for the `"transform"` color mode
   * Equal to `transformCount` at symmetry order 1. */
  baseTransformCount: number;
  weighted: boolean;
  totalWeight: number;
  /** True when at least one sampler accepted by `prepareEmitters` has more
   * than one authored part. The backend uses this to retain the bounded
   * overlap path only in pipelines that can actually reach it. */
  multiPartEmitters: boolean;
  hasFinal: boolean;
  /** The post-word's scalar four — flame-gpu.ts's `PackedGpuSystem` fields
   * of the same names, through the same shared
   * `resolveScheduleDepth`/`buildScheduleTable` definitions. */
  scheduleCount: number;
  scheduleDepth: number;
  scheduleWeighted: boolean;
  scheduleTotalWeight: number;
  /** The depth lift's resolved amounts (`depth-lift.ts`; 0 = off). */
  depthZ: number;
  depthW: number;
  /** The graph-directed selection rows — flame-gpu.ts's
   * `packChaosRowsTable` layout through the SAME helper, or `null` for a
   * system with no non-trivial chi row (the kernel's chi branch never
   * engages and the backend aliases binding 6, the echoColors idiom). */
  chaosRows: ArrayBuffer | null;
  /** Every gear/mesh emitter part's triangulated table — flame-gpu.ts's
   * historically named `gearTable` field and SAME finalizer, or `null`
   * when the system has no triangulated emitter part. */
  gearTable: ArrayBuffer | null;
}

/** Entries in the `colors` table — same 256 x vec4u shape as the 3D
 * kernel's (see flame-gpu.ts's `COLORS_BYTES`, which sizes the buffer). */
const COLOR_LUT_ENTRIES = 256;
const COLORS4_BYTES = COLOR_LUT_ENTRIES * 16;

/** Color for a transform palette entry past `palette.length` — shouldn't
 * happen (the worker builds the palette at exactly `transformCount`
 * entries); mirrors `accumulateFlame4`'s own `FALLBACK_COLOR` so the two
 * paths degrade identically if it ever does. */
const FALLBACK_COLOR: readonly [number, number, number] = [1, 1, 1];

/**
 * Pack a {@link GpuFlameSystemSpec4} into the kernel's Slot4 storage buffer
 * and 256-entry colors buffer — the flat-buffer restatement of
 * `chaos-game-4d.ts`'s `prepareChaosGame4` composition and `flame-4d.ts`'s
 * `accumulateFlame4` weight/color handling.
 *
 * Throws `RangeError` if `transforms4.length` exceeds `MAX_TRANSFORMS` —
 * same check and message shape as `prepareChaosGame4`.
 *
 * **Geometric expansion** mirrors `prepareChaosGame4` exactly: `order =
 * effectiveSymmetryOrder(symmetry.order, baseTransformCount)`, then slot `k *
 * baseTransformCount + i` (copy-major: every copy's base maps together, copy
 * 0 first) holds base map `i`'s affine rows + translation and its OWN
 * variation lanes (flame-gpu.ts's `packVariations` filter — `Variation[]` is
 * dimension-free data), plus copy `k`'s post-rotation: zeroed for `k = 0`,
 * `affine4.ts`'s `symmetryRotation4(symmetry.plane, 2π·k / order,
 * symmetry.twist)` otherwise — the very generator `prepareChaosGame4` rotates
 * its own copies by, imported rather than restated. `hasPost` is set only in
 * the latter case.
 *
 * **Weights**: at the default symmetry blend, this matches
 * `prepareChaosGame4`'s expanded table — slot `s`'s weight is
 * `transforms4[s % baseTransformCount].weight ?? 1` (every copy of a base map
 * shares its weight), `cumWeight` the running sum, and `weighted` true under
 * the identical `some(w !== 1) && total > 0 && finite` condition.
 * `prepareChaosGame4` additionally scales rotated copies by
 * `symmetry.blend` clamped to [0, 1]; this packer deliberately does not. That
 * field exists only on in-flight morph samples, whose legs render as point
 * clouds, and the flame-worker command carries no such field. Before a flame
 * session packs, state is already the endpoint: a manual mode switch snaps
 * the tween first, while a saved-mode hint enters when the terminal request
 * lands. Thus no partial blend reaches this packer through the render path.
 *
 * **Color slots**: each slot also carries the flam3 pair the
 * kernel's structural walk blends with — `colorIndex` (the transform's own, or
 * `chaos-game.ts`'s `derivedColorIndex(i, baseTransformCount)` even spread) and
 * `colorSpeed` (its own, or `DEFAULT_COLOR_SPEED`) — resolved through exactly
 * the definitions `prepareChaosGame4` resolves `PreparedChaosGame4`'s with,
 * from the BASE map and written into EVERY copy of it, which is what lets the
 * kernel read `slots[idx]` with no `% baseTransformCount` fold while still
 * coloring each kaleidoscope copy as the map it copies. The final-lens slot
 * is never picked, so its pair stays at the `ArrayBuffer`'s zero default.
 *
 * **Final transform**: one extra slot at index `transformCount` (never drawn
 * by the pick, which `params.transformCount` bounds) carrying the lens's
 * affine + variations, with `hasPost` left at 0 (a lens never rotates).
 * Absent ⇒ the slot stays zeroed and `hasFinal` is `false`.
 *
 * **Colors** dispatch on `color.kind` ({@link FourDRenderColor}):
 * `"structural"`/`"radius"` pack the 256-entry `color.lut` gradient;
 * `"transform"` packs `color.palette` (one entry per BASE map — the kernel
 * folds a picked slot back with `idx % baseTransformCount` — padded with the
 * white {@link FALLBACK_COLOR} if the palette somehow runs short, mirroring
 * `accumulateFlame4`'s own fallback); `"wRamp"` leaves the table zeroed (its
 * color is computed in-shader from the projected s). Every channel goes
 * through `writeColorEntry`'s fixed-point scale.
 */
export function packGpuSystem4(spec: GpuFlameSystemSpec4): PackedGpuSystem4 {
  const { symmetry, color } = spec;
  const finalTransform4 = inflateFinal4(spec.finalTransform4, spec.depthLift);
  // The depth lift's inflate tilts — the CPU preparer's own definition.
  const transforms4 = inflateTransforms4(spec.transforms4, spec.depthLift);
  if (transforms4.length > MAX_TRANSFORMS) {
    throw new RangeError(
      `IFS supports at most ${MAX_TRANSFORMS} transforms, got ${transforms4.length}`,
    );
  }
  const baseTransformCount = transforms4.length;
  const order = effectiveSymmetryOrder(symmetry.order, baseTransformCount);
  const transformCount = order * baseTransformCount;
  const hasFinal = finalTransform4 !== null;

  // The scheduled-hybrid post-word, through the ONE shared consumption
  // domain — the 3D packer's own resolution, so neither dimension can
  // disagree with the CPU oracles on when a block is live.
  const schedule = spec.schedule ?? null;
  const scheduleDepth = resolveScheduleDepth(schedule);
  const scheduleTransforms =
    scheduleDepth > 0 && schedule ? schedule.transforms : [];
  const scheduleCount = scheduleTransforms.length;

  const slots = new ArrayBuffer(
    (transformCount + 1 + scheduleCount) * SLOT4_STRIDE_BYTES,
  );
  const slotF32 = new Float32Array(slots);
  const slotU32 = new Uint32Array(slots);

  // Selection weights over the EXPANDED slots (never the final slot, which
  // the pick never draws): each slot inherits its base map's weight,
  // defaulting to 1. Unlike prepareChaosGame4, this deliberately does not
  // scale rotated copies by symmetry.blend; the function doc above records
  // the render-path boundary that makes that safe.
  const weights = new Array<number>(transformCount);
  for (let s = 0; s < transformCount; s++) {
    weights[s] = transforms4[s % baseTransformCount].weight ?? 1;
  }
  let totalWeight = 0;
  const cumWeights = new Float64Array(transformCount);
  for (let s = 0; s < transformCount; s++) {
    totalWeight += weights[s];
    cumWeights[s] = totalWeight;
  }
  const weighted =
    weights.some((w) => w !== 1) &&
    totalWeight > 0 &&
    Number.isFinite(totalWeight);

  // Graph-directed selection (chi): the CPU oracle's OWN prepared tables —
  // the ONE shared buildChaosSelection over the same expanded `weights`
  // this packer just summed, exactly as prepareChaosGame4 builds them (a
  // Transform4's chi rows ride the 3D → 4D lift verbatim, so the builder
  // is the same one; null for an all-trivial system) — transferred through
  // flame-gpu.ts's packChaosRowsTable rather than recomputed.
  const chaos = buildChaosSelection(transforms4, weights, baseTransformCount);

  // Flame structural-coloring pair per BASE map, resolved through
  // the SAME two definitions prepareChaosGame4 resolves the CPU oracle's
  // with. The expansion below writes each base map's pair into every copy of
  // it (see this function's doc).
  const colorIndices = transforms4.map(
    (t, i) => t.colorIndex ?? derivedColorIndex(i, baseTransformCount),
  );
  const colorSpeeds = transforms4.map(
    (t) => t.colorSpeed ?? DEFAULT_COLOR_SPEED,
  );
  // Plot opacity per BASE map, through the CPU oracle's one definition.
  const plotWeights = transforms4.map((t) => resolvePlotWeight(t.opacity));

  // Shape emitters (condensation): flame-gpu.ts's writeSlotEmitter doc —
  // prepareEmitters is the ONE definition of which BASE transforms are
  // (samplable) emitters (a Transform4's emitter rides the 3D -> 4D lift
  // verbatim, so it takes the same transforms4 list directly), and
  // gearBuilder accumulates every gear-shaped part's table for this WHOLE
  // system into ONE buffer (binding 7).
  const emitters = prepareEmitters(transforms4);
  const multiPartEmitters =
    emitters !== null &&
    emitters.some(
      (emitter, i) =>
        emitter !== null && (transforms4[i].emitter?.parts.length ?? 0) > 1,
    );
  // One builder spans every base map and symmetry copy. Its shared mesh
  // content-id cache therefore gives 4D the same aggregate budget and
  // repeated-occurrence deduplication as the 3D packer.
  const gearBuilder = createGearTableBuilder();

  // Copy-major expansion: copy 0 (unrotated) first, then copy 1, etc. — see
  // prepareChaosGame4's identical loop shape. Each slot's POST stage composes
  // the copy rotation with the base map's own post-affine (`Rot_k ∘ P`) —
  // the 3D packer's rule one dimension up, EMITTER slots skipping the user
  // post (a condensation set is fixed) so their stage is the rotation alone.
  const twist = symmetry.twist ?? 0;
  const pinW = depthLiftPinsW(
    resolveDepthLift(spec.depthLift).w,
    transforms4.map(composeAffine4),
    finalTransform4 === null ? null : composeAffine4(finalTransform4),
    transforms4.map((t) => t.post4 ?? null),
    symmetryIsNonFlat(symmetry),
  );
  for (let k = 0; k < order; k++) {
    const rot =
      k === 0
        ? null
        : symmetryRotation4(symmetry.plane, (2 * Math.PI * k) / order, twist);
    for (let i = 0; i < baseTransformCount; i++) {
      const s = k * baseTransformCount + i;
      const base = s * F32_PER_SLOT4;
      writeSlot4Affine(slotF32, base, transforms4[i], pinW);
      const userPost =
        emitters !== null && emitters[i] !== null ? null : transforms4[i].post4;
      const stage =
        rot === null
          ? (userPost ?? null)
          : userPost
            ? composeLinearAffine4(rot, userPost)
            : { m: [...rot], t: [0, 0, 0, 0] as const };
      writeSlot4Post(slotF32, slotU32, base, stage);
      writeSlotLanes(
        slotF32,
        slotU32,
        base + SLOT4_LANE_BLOCK,
        transforms4[i].variations,
      );
      slotF32[base + SLOT4_CUM_WEIGHT] = cumWeights[s];
      slotF32[base + SLOT4_COLOR_INDEX] = colorIndices[i];
      slotF32[base + SLOT4_COLOR_SPEED] = colorSpeeds[i];
      // Written only below 1, so an opacity-free slot keeps its zero word.
      if (plotWeights[i] !== 1) {
        slotF32[base + SLOT4_PLOT_HIDE] = 1 - plotWeights[i];
      }
      writeSlot4Emitter(
        slotF32,
        slotU32,
        base,
        emitters !== null && emitters[i] !== null
          ? transforms4[i].emitter
          : undefined,
        gearBuilder,
      );
    }
  }

  // The final-transform lens: one extra slot, never chosen by the pick
  // (params.transformCount bounds that search), read only when hasFinal = 1.
  // The lens's own post-affine rides the same post block — the lens's map is
  // affine -> variations -> post exactly like a base map's.
  if (finalTransform4 !== null) {
    const finalBase = transformCount * F32_PER_SLOT4;
    writeSlot4Affine(slotF32, finalBase, finalTransform4);
    writeSlotLanes(
      slotF32,
      slotU32,
      finalBase + SLOT4_LANE_BLOCK,
      finalTransform4.variations,
    );
    writeSlot4Post(slotF32, slotU32, finalBase, finalTransform4.post4 ?? null);
    // The lens's color pair rides the slot's own colorIndex/colorSpeed words
    // (no new offset): resolveFinalColor, so absent stays speed 0, no recolor.
    const finalColor = resolveFinalColor(finalTransform4);
    slotF32[finalBase + SLOT4_COLOR_INDEX] = finalColor.index;
    slotF32[finalBase + SLOT4_COLOR_SPEED] = finalColor.speed;
  }

  // The schedule's B slots, appended after the lens slot — the 3D packer's
  // convention verbatim: affine rows + trans + cumWeight only (B is
  // affine-only by the document rule), the flat B maps lifted through
  // toTransform4 exactly as prepareSchedule4 lifts the CPU oracle's, and
  // the weight table through the ONE shared buildScheduleTable.
  const scheduleTable = buildScheduleTable(scheduleTransforms);
  for (let i = 0; i < scheduleCount; i++) {
    const base = (transformCount + 1 + i) * F32_PER_SLOT4;
    writeSlot4Affine(slotF32, base, toTransform4(scheduleTransforms[i]));
    slotF32[base + SLOT4_CUM_WEIGHT] = scheduleTable.cumulative[i];
  }

  const colors = new ArrayBuffer(COLORS4_BYTES);
  const colorsU32 = new Uint32Array(colors);
  switch (color.kind) {
    case "structural":
    case "radius":
    case "height": {
      for (let i = 0; i < COLOR_LUT_ENTRIES; i++) {
        writeColorEntry(
          colorsU32,
          i,
          color.lut[i * 3],
          color.lut[i * 3 + 1],
          color.lut[i * 3 + 2],
        );
      }
      break;
    }
    case "transform": {
      // One entry per BASE map — accumulateFlame4 indexes its own palette by
      // `idx % baseTransformCount`, and the kernel folds identically.
      for (let i = 0; i < baseTransformCount; i++) {
        const [r, g, b] = color.palette[i] ?? FALLBACK_COLOR;
        writeColorEntry(colorsU32, i, r, g, b);
      }
      break;
    }
    case "wRamp":
    case "position":
    case "uniform":
      // Computed in-shader from Params — the table stays zeroed.
      break;
  }

  return {
    slots,
    colors,
    transformCount,
    baseTransformCount,
    weighted,
    totalWeight,
    multiPartEmitters,
    hasFinal,
    scheduleCount,
    scheduleDepth,
    scheduleWeighted: scheduleTable.weighted,
    scheduleTotalWeight: scheduleTable.totalWeight,
    depthZ: resolveDepthLift(spec.depthLift).z,
    depthW: resolveDepthLift(spec.depthLift).w,
    chaosRows: chaos
      ? packChaosRowsTable(chaos, transformCount, baseTransformCount)
      : null,
    gearTable: finishGearTableBuilder(gearBuilder),
  };
}

/**
 * Write one slot's affine rows + translation from a `composeAffine4` result:
 * row `r` is `m`'s row `r` (4 coefficients), `trans` is `t` — the exact
 * `m · p + t` `applyAffine4` computes, restated as four dot-product-ready
 * vec4 rows plus a translation vec4 for the kernel's `applySlot`.
 */
function writeSlot4Affine(
  f32: Float32Array,
  base: number,
  transform: Transform4,
  pinW = false,
): void {
  const composed = composeAffine4(transform);
  // The depth lift's w pin (depth-lift.ts's depthLiftPinsW) —
  // prepareChaosGame4's own substitution, so the kernel steps at w = 0.
  const { m, t } = pinW ? pinAffine4W(composed) : composed;
  for (let c = 0; c < 4; c++) {
    f32[base + SLOT4_ROW_X + c] = m[c];
    f32[base + SLOT4_ROW_Y + c] = m[4 + c];
    f32[base + SLOT4_ROW_Z + c] = m[8 + c];
    f32[base + SLOT4_ROW_W + c] = m[12 + c];
    f32[base + SLOT4_TRANS + c] = t[c];
  }
}

/**
 * Write a slot's POST stage rows + translation and set `hasPost` — the 4D
 * twin of flame-gpu.ts's `writeSlotPost`, with four FULL rows (no spare
 * lane) and the composed translation riding the APPENDED `SLOT4_POST_TRANS`
 * vec4. `post === null` (no post stage) leaves postX/Y/Z/W, the translation
 * and `hasPost` at the `ArrayBuffer`'s zero default — exactly the kernel's
 * "no post" case, mirroring `prepareChaosGame4`'s `null` for the same
 * slots. The stage is the COMPOSED post the packer built per copy
 * (`composeLinearAffine4`'s `Rot_k ∘ P`), the rotation-only stage packing
 * zero translations.
 */
function writeSlot4Post(
  f32: Float32Array,
  u32: Uint32Array,
  base: number,
  post: { m: number[]; t: readonly number[] } | null,
): void {
  if (post === null) return;
  const m = post.m;
  for (let c = 0; c < 4; c++) {
    f32[base + SLOT4_POST_X + c] = m[c];
    f32[base + SLOT4_POST_Y + c] = m[4 + c];
    f32[base + SLOT4_POST_Z + c] = m[8 + c];
    f32[base + SLOT4_POST_W + c] = m[12 + c];
    f32[base + SLOT4_POST_TRANS + c] = post.t[c];
  }
  u32[base + SLOT4_HAS_POST] = 1;
}

/**
 * Write one slot's emitter block one dimension up — flame-gpu.ts's
 * `writeSlotEmitter` verbatim in shape, at this module's `SLOT4_EMITTER_*`
 * offsets, calling that module's dimension-free triangle-table builders/
 * `emitterPartWeight`/`writeEmitterPart` directly rather than restating
 * them (see this file's module doc's "restated, not imported" note for
 * what IS duplicated one dimension up, and why this is deliberately not
 * one of those cases: the shape vocabulary has no 4D form to restate).
 * `spec` is `undefined` for every transform `prepareEmitters` did not
 * return a sampler for — `packGpuSystem4`'s own call resolves that,
 * exactly like the 3D packer's.
 */
function writeSlot4Emitter(
  f32: Float32Array,
  u32: Uint32Array,
  base: number,
  spec: ShapeSpec | undefined,
  gearBuilder: GearTableBuilder,
): void {
  if (spec === undefined) return;
  const n = Math.min(spec.parts.length, MAX_SHAPE_PARTS);
  if (n <= 0) return;
  u32[base + SLOT4_EMITTER_FLAG] = 1;
  u32[base + SLOT4_EMITTER_PART_COUNT] = n;
  const triangleRegions: (GearTableRegion | null)[] =
    new Array<GearTableRegion | null>(n);
  const weights = new Array<number>(n);
  let totalWeight = 0;
  for (let i = 0; i < n; i++) {
    const part = spec.parts[i];
    if (part.primitive.kind === "gear") {
      const region = buildGearTriangleTable(part.primitive, gearBuilder);
      triangleRegions[i] = region;
      weights[i] = emitterPartWeight(part, region.totalArea);
    } else if (part.primitive.kind === "mesh") {
      const region = buildMeshTriangleTable(part.primitive, gearBuilder);
      triangleRegions[i] = region;
      weights[i] = emitterPartWeight(part, region.totalArea);
    } else {
      triangleRegions[i] = null;
      weights[i] = emitterPartWeight(part, 0);
    }
    totalWeight += weights[i];
  }
  const fallbackPart = weights.findIndex((weight) => weight > 0);
  if (fallbackPart < 0) {
    throw new Error(
      "packGpuSystem4: prepared shape emitter has no positive-measure part",
    );
  }
  u32[base + SLOT4_EMITTER_FALLBACK_PART] = fallbackPart;
  f32[base + SLOT4_EMITTER_TOTAL_WEIGHT] = totalWeight;
  let cum = 0;
  for (let i = 0; i < n; i++) {
    cum += weights[i];
    writeEmitterPart(
      f32,
      base + SLOT4_EMITTER_PARTS + i * F32_PER_EMITTER_PART,
      spec.parts[i],
      cum,
      triangleRegions[i],
    );
  }
}

/**
 * Seed `numChains` independent 4D GPU orbits from `mulberry32(seed)` — the
 * 4D twin of flame-gpu.ts's `packGpuChains`, one deterministic sequence
 * across the whole buffer. Per chain, in order: `pos.xyzw` from `rng() -
 * 0.5` each (`accumulateFlame4`'s fresh-orbit convention — four draws, one
 * more than 3D), the color coordinate set to `0.5` directly (flam3's
 * initial midpoint, no draw) into the aux.y lane via the buffer's OWN
 * Float32Array view (the kernel bitcasts it back — see the byte-layout doc),
 * then one uniform 32-bit draw for the chain's PCG32 seed, then one more
 * forced odd (`(draw << 1) | 1`) for its PCG stream increment into aux.z —
 * the 3D packer's exact convention (see `writeChainSeed`'s doc).
 */
export function packGpuChains4(numChains: number, seed: number): ArrayBuffer {
  const rng: Rng = mulberry32(seed);
  const buf = new ArrayBuffer(numChains * CHAIN4_STRIDE_BYTES);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  for (let c = 0; c < numChains; c++) {
    const base = c * F32_PER_CHAIN4;
    f32[base + CHAIN4_POS] = rng() - 0.5;
    f32[base + CHAIN4_POS + 1] = rng() - 0.5;
    f32[base + CHAIN4_POS + 2] = rng() - 0.5;
    f32[base + CHAIN4_POS + 3] = rng() - 0.5;
    f32[base + CHAIN4_AUX_COLOR] = 0.5;
    u32[base + CHAIN4_AUX_RNG] = Math.floor(rng() * 0x100000000) >>> 0;
    u32[base + CHAIN4_AUX_INC] =
      ((Math.floor(rng() * 0x100000000) << 1) | 1) >>> 0;
  }
  return buf;
}

/**
 * {@link packGpuParams4}'s input: plain scalar fields for every Params4
 * uniform the kernel reads once per dispatch. `projection` is the
 * 20-coefficient composed rotor+camera affine `accumulateFlame4` takes
 * (`composeFlameProjection4`'s output); `view` and `color` are the SAME
 * frozen-view/color objects the CPU oracle takes, so the two paths cannot
 * disagree on what was rendered. The scalar system fields come straight out
 * of a {@link PackedGpuSystem4} plus the caller's chain-count choice.
 */
export interface GpuParams4Fields {
  /** Row-major 4x5 (20 entries): clipX, clipY, clipW, sRaw rows over
   * `(x, y, z, w, 1)` — see `project4.ts`'s `composeFlameProjection4`. */
  projection: Float64Array;
  width: number;
  height: number;
  /** The EXPANDED slot count the pick searches — `PackedGpuSystem4`'s own. */
  transformCount: number;
  /** The BASE map count the kernel folds a picked slot onto for the
   * `"transform"` color mode — `PackedGpuSystem4`'s own. */
  baseTransformCount: number;
  itersPerInvocation: number;
  weighted: boolean;
  hasFinal: boolean;
  totalWeight: number;
  numChains: number;
  view: FourDView;
  color: FourDRenderColor;
  /** Optional second splat into the same histogram. When present, the two
   * uncomposed projection stages below are required because inversion sits
   * between them (project 4D to visible 3D, invert, then camera-project). */
  echo?: GpuFlameBalloonEchoFields;
  rotorProjection?: RotorProjection4;
  cameraProjection?: Mat4;
  /** Whether binding 5 carries an independent echo-only LUT. */
  echoPalette: boolean;
  /** The scheduled-hybrid post-word's scalar four, straight off
   * {@link PackedGpuSystem4} — count/depth 0 (the packed default for a
   * schedule-less spec) is the byte-identical no-post-word path. */
  scheduleCount: number;
  scheduleDepth: number;
  scheduleWeighted: boolean;
  scheduleTotalWeight: number;
  /** Whether the packed system carries chi rows
   * (`PackedGpuSystem4.chaosRows !== null`) — gates the kernel's whole chi
   * path. False is the byte-identical pre-chi params block (the flag's
   * word sits in what was trailing pad). */
  chaosEnabled: boolean;
  /** The depth lift's amounts ({@link PackedGpuSystem4.depthZ}/`depthW`).
   * Omitted or 0 is the byte-identical params block: z rides the old pad
   * word at 380, w the unused `colorMin.w` lane at 396. */
  depthZ?: number;
  depthW?: number;
}

/**
 * Pack the Params4 uniform buffer ({@link PARAMS4_BYTES} long) — every field
 * at the byte offset the layout doc comment above documents. Throws
 * `RangeError` unless `projection` has exactly 20 entries, mirroring
 * `accumulateFlame4`'s own projection-length guard.
 *
 * Projection rows: row `i`'s four coefficients land in `projX`/`projY`/
 * `projW`/`projS` and its constant in `projC`'s lane `i` — ALL four rows are
 * read (unlike the 3D kernel, which skips camera row 2): the 4D composition
 * never carried a clip-Z row in the first place (see
 * `composeFlameProjection4`'s doc), so its four rows are clipX, clipY,
 * clipW, and the rotor's sRaw signal.
 *
 * Color-mode scalars dispatch on `color.kind` ({@link KERNEL_COLOR_KIND}):
 * `"radius"` packs `center4`/`minD` and `invRadiusRange = 1 / (maxD - minD
 * || 1)` — the reciprocal of `accumulateFlame4`'s own degenerate-range-
 * guarded divisor, so the kernel multiplies where the CPU divides;
 * `"wRamp"` packs the side pair into `negColor`/`posColor` (w lanes unused);
 * the other modes leave those fields zeroed (the kernel never reads them).
 *
 * `sliceColorShift`/`sliceColorInvScale` come from `sliceColorRemap(view)`
 * — the identity (0, 1) unless the slice is on with the
 * slice-relative color option chosen, so they are packed unconditionally
 * (only the wRamp color kind reads them).
 *
 * There is deliberately no `colorDenom` here any more, for the same
 * reason its 3D sibling lost one: the structural mode's gradient slot is a
 * per-slot value {@link packGpuSystem4} resolves, not a uniform-wide `i /
 * (n - 1)` division the kernel redoes per iteration.
 */
export function packGpuParams4(fields: GpuParams4Fields): ArrayBuffer {
  const { projection, view, color } = fields;
  if (projection.length !== 20) {
    throw new RangeError(
      `packGpuParams4: projection must have 20 entries (row-major 4x5 rotor+camera), got ${projection.length}`,
    );
  }
  if (fields.echo && fields.rotorProjection?.length !== 20) {
    throw new RangeError(
      `packGpuParams4: balloon echo requires rotorProjection with 20 entries, got ${fields.rotorProjection?.length ?? 0}`,
    );
  }
  if (fields.echo && fields.cameraProjection?.length !== 16) {
    throw new RangeError(
      `packGpuParams4: balloon echo requires cameraProjection with 16 entries, got ${fields.cameraProjection?.length ?? 0}`,
    );
  }
  const buf = new ArrayBuffer(PARAMS4_BYTES);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  for (let i = 0; i < 4; i++) {
    f32[PARAMS4_PROJ_X + i] = projection[i];
    f32[PARAMS4_PROJ_Y + i] = projection[5 + i];
    f32[PARAMS4_PROJ_W + i] = projection[10 + i];
    f32[PARAMS4_PROJ_S + i] = projection[15 + i];
  }
  f32[PARAMS4_PROJ_C] = projection[4];
  f32[PARAMS4_PROJ_C + 1] = projection[9];
  f32[PARAMS4_PROJ_C + 2] = projection[14];
  f32[PARAMS4_PROJ_C + 3] = projection[19];

  if (color.kind === "radius") {
    for (let i = 0; i < 4; i++) {
      f32[PARAMS4_CENTER + i] = color.center[i];
    }
    f32[PARAMS4_MIN_D] = color.minD;
    f32[PARAMS4_INV_RADIUS_RANGE] = 1 / (color.maxD - color.minD || 1);
  }
  if (color.kind === "height") {
    f32[PARAMS4_COLOR_MIN + 1] = color.minY;
    f32[PARAMS4_COLOR_INV_RANGE_GAMMA + 1] = 1 / (color.maxY - color.minY || 1);
  }
  if (color.kind === "position") {
    for (let i = 0; i < 3; i++) {
      f32[PARAMS4_COLOR_MIN + i] = color.min[i];
      f32[PARAMS4_COLOR_INV_RANGE_GAMMA + i] =
        1 / (color.max[i] - color.min[i] || 1);
    }
    f32[PARAMS4_COLOR_INV_RANGE_GAMMA + 3] = color.colorGamma;
    const axes = color.axisColors ?? LEGACY_POSITION_AXIS_COLORS;
    for (let i = 0; i < 3; i++) {
      f32[PARAMS4_AXIS_X + i] = axes.x[i];
      f32[PARAMS4_AXIS_Y + i] = axes.y[i];
      f32[PARAMS4_AXIS_Z + i] = axes.z[i];
    }
  }
  if (color.kind === "uniform") {
    for (let i = 0; i < 3; i++) {
      f32[PARAMS4_UNIFORM_COLOR + i] = color.color[i];
    }
  }
  if (color.kind === "wRamp") {
    for (let i = 0; i < 3; i++) {
      f32[PARAMS4_NEG_COLOR + i] = color.side.neg[i];
      f32[PARAMS4_POS_COLOR + i] = color.side.pos[i];
    }
  }

  u32[PARAMS4_WIDTH] = fields.width;
  u32[PARAMS4_HEIGHT] = fields.height;
  u32[PARAMS4_TRANSFORM_COUNT] = fields.transformCount;
  u32[PARAMS4_BASE_TRANSFORM_COUNT] = fields.baseTransformCount;
  u32[PARAMS4_ITERS_PER_INVOCATION] = fields.itersPerInvocation;
  u32[PARAMS4_COLOR_KIND] = KERNEL_COLOR_KIND[color.kind];
  u32[PARAMS4_WEIGHTED] = fields.weighted ? 1 : 0;
  u32[PARAMS4_HAS_FINAL] = fields.hasFinal ? 1 : 0;
  u32[PARAMS4_NUM_CHAINS] = fields.numChains;
  f32[PARAMS4_TOTAL_WEIGHT] = fields.totalWeight;
  f32[PARAMS4_INV_W_AMP] = view.invWAmp;
  u32[PARAMS4_SLICE_ON] = view.sliceOn ? 1 : 0;
  f32[PARAMS4_SLICE_CENTER] = view.sliceCenter;
  f32[PARAMS4_SLICE_WIDTH] = view.sliceWidth;
  const remap = sliceColorRemap(view);
  f32[PARAMS4_SLICE_COLOR_SHIFT] = remap.shift;
  f32[PARAMS4_SLICE_COLOR_INV_SCALE] = remap.invScale;
  u32[PARAMS4_ECHO_PALETTE_ENABLED] = fields.echoPalette ? 1 : 0;
  u32[PARAMS4_SCHEDULE_COUNT] = fields.scheduleCount;
  u32[PARAMS4_SCHEDULE_DEPTH] = fields.scheduleDepth;
  u32[PARAMS4_SCHEDULE_WEIGHTED] = fields.scheduleWeighted ? 1 : 0;
  f32[PARAMS4_SCHEDULE_TOTAL_WEIGHT] = fields.scheduleTotalWeight;
  u32[PARAMS4_CHAOS_ENABLED] = fields.chaosEnabled ? 1 : 0;
  // Runtime rather than WGSL-const so software compilers keep the bounded
  // multipart overlap correction as one loop body instead of unrolling 64.
  u32[PARAMS4_EMITTER_OVERLAP_ATTEMPTS] = EMITTER_OVERLAP_ATTEMPTS;
  f32[PARAMS4_DEPTH_Z] = fields.depthZ ?? 0;
  f32[PARAMS4_COLOR_MIN + 3] = fields.depthW ?? 0;

  const echo = fields.echo;
  if (echo) {
    const rotorProjection = fields.rotorProjection!;
    const cameraProjection = fields.cameraProjection!;
    f32[PARAMS4_ECHO_WEIGHT] = echo.weight;
    f32[PARAMS4_ECHO_RHO] = echo.balloon.rho;
    for (let i = 0; i < 4; i++) {
      f32[PARAMS4_ECHO_PROJ_X + i] = rotorProjection[i];
      f32[PARAMS4_ECHO_PROJ_Y + i] = rotorProjection[5 + i];
      f32[PARAMS4_ECHO_PROJ_Z + i] = rotorProjection[10 + i];
      f32[PARAMS4_ECHO_CAMERA_X + i] = cameraProjection[i];
      f32[PARAMS4_ECHO_CAMERA_Y + i] = cameraProjection[4 + i];
      f32[PARAMS4_ECHO_CAMERA_W + i] = cameraProjection[12 + i];
    }
    f32[PARAMS4_ECHO_PROJ_C] = rotorProjection[4];
    f32[PARAMS4_ECHO_PROJ_C + 1] = rotorProjection[9];
    f32[PARAMS4_ECHO_PROJ_C + 2] = rotorProjection[14];
    f32[PARAMS4_ECHO_CENTER_R2] = echo.balloon.center[0];
    f32[PARAMS4_ECHO_CENTER_R2 + 1] = echo.balloon.center[1];
    f32[PARAMS4_ECHO_CENTER_R2 + 2] = echo.balloon.center[2];
    f32[PARAMS4_ECHO_CENTER_R2 + 3] = echo.balloon.R * echo.balloon.R;
    f32[PARAMS4_ECHO_TINT_STRENGTH] = echo.tint[0];
    f32[PARAMS4_ECHO_TINT_STRENGTH + 1] = echo.tint[1];
    f32[PARAMS4_ECHO_TINT_STRENGTH + 2] = echo.tint[2];
    f32[PARAMS4_ECHO_TINT_STRENGTH + 3] = echo.tintStrength;
  }
  return buf;
}

/** Combine an emulated-u64 (lo, hi) word pair into a JS number — restates
 * flame-gpu.ts's private `combineU64` (one multiply-add; not worth an export
 * — see that module's "restated, not imported" pattern for privates). */
function combineU64(lo: number, hi: number): number {
  return lo + hi * 2 ** 32;
}

/**
 * Convert a 4D-kernel `hist` readback into a {@link FlameHistogram} — the
 * inverse of the kernel's fixed-point/emulated-u64 accumulation. Identical
 * contract to flame-gpu.ts's `convertGpuHistogram` (length/dimension
 * `RangeError`s, unconditional-overwrite `out` reuse, recomputed
 * `maxHits`/`hitMass`, meaningless `orbit`/`orbitColor` filler), with the 4D
 * scales: `hits` divides by {@link WEIGHT_FIXED_POINT_SCALE} and each
 * `sumRGB` channel by
 * `COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE` (see the module doc's
 * fixed-point-weight scheme). Both divisors are powers of two, so the
 * division is exact in f64 for any value the emulated-u64 pair can carry.
 */
export function convertGpuHistogram4(
  words: Uint32Array,
  width: number,
  height: number,
  out?: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * HIST_U32_PER_BUCKET;
  if (words.length !== expectedLength) {
    throw new RangeError(
      `convertGpuHistogram4: expected ${expectedLength} words for ${width}x${height} at ${HIST_U32_PER_BUCKET} words/bucket, got ${words.length}`,
    );
  }
  if (out && (out.width !== width || out.height !== height)) {
    throw new RangeError(
      `convertGpuHistogram4: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const hist = out ?? createFlameHistogram(width, height);
  const { hits, sumRGB } = hist;
  const colorScale = COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * HIST_U32_PER_BUCKET;
    const hitCount =
      combineU64(words[w], words[w + 1]) / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitCount;
    if (hitCount > maxHits) maxHits = hitCount;
    hitMass += hitCount;
    const o = i * 3;
    sumRGB[o] = combineU64(words[w + 2], words[w + 3]) / colorScale;
    sumRGB[o + 1] = combineU64(words[w + 4], words[w + 5]) / colorScale;
    sumRGB[o + 2] = combineU64(words[w + 6], words[w + 7]) / colorScale;
  }
  hist.maxHits = maxHits;
  hist.hitMass = hitMass;
  return hist;
}

/**
 * Convert a `FLAME_GPU_DOWNSAMPLE_WGSL` `displayHist` readback taken over a
 * 4D-kernel histogram into an existing {@link FlameHistogram} — the 4D
 * counterpart of flame-gpu.ts's `convertGpuDisplayHistogram`, with the same
 * mandatory-`out`/overwrite/`RangeError` contract. The shared downsample
 * kernel is a LINEAR filter over the resident buckets, so the 4D buckets'
 * extra {@link WEIGHT_FIXED_POINT_SCALE} factor rides through it untouched
 * (the kernel's own 1/256 color scale removes only the
 * `COLOR_FIXED_POINT_SCALE` half); this conversion divides that remaining
 * factor out of all four channels — which is the whole reason the downsample
 * WGSL needs no 4D variant (see the module doc).
 */
export function convertGpuDisplayHistogram4(
  data: Float32Array,
  width: number,
  height: number,
  out: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * 4;
  if (data.length !== expectedLength) {
    throw new RangeError(
      `convertGpuDisplayHistogram4: expected ${expectedLength} floats for ${width}x${height} at 4 floats/bucket, got ${data.length}`,
    );
  }
  if (out.width !== width || out.height !== height) {
    throw new RangeError(
      `convertGpuDisplayHistogram4: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const { hits, sumRGB } = out;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * 4;
    const hitVal = data[w] / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitVal;
    if (hitVal > maxHits) maxHits = hitVal;
    hitMass += hitVal;
    const o = i * 3;
    sumRGB[o] = data[w + 1] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 1] = data[w + 2] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 2] = data[w + 3] / WEIGHT_FIXED_POINT_SCALE;
  }
  out.maxHits = maxHits;
  out.hitMass = hitMass;
  return out;
}
