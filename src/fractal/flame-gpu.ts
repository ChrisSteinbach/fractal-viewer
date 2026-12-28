/**
 * The WebGPU flame-accumulation backend's PURE side: the WGSL
 * kernel source, its byte-layout contracts, and (below the kernel) the
 * packing/planning/conversion functions that translate between this
 * codebase's plain-object systems and the kernel's flat GPU buffers.
 *
 * Everything in this module is dependency-free and browser-free — plain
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
import type { Rng } from "./rng";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Variation,
  VariationType,
  Vec3,
} from "./types";
import type { Balloon } from "./balloon-de";
import {
  ADAPTIVE_CELL_BASE_WORK,
  OCCUPANCY_TILE,
  adaptiveClassMap,
  adaptiveGatherWork,
  createFlameHistogram,
} from "./flame";
import type { DensityEstimatorParams, FlameHistogram, Mat4 } from "./flame";
import type { PaletteSpec } from "./palette";
// The packing functions appended below the kernel need these value imports,
// which the byte-layout/kernel section above did not — kept as separate
// statements (rather than merged into the type-only imports above) so the
// authored imports above stay untouched.
import {
  composeAffine,
  composeLinearAffine,
  rotationMatrixXYZ,
} from "./affine";
import {
  CHAOS_SUB_ORBIT_POINTS,
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  WARMUP_ITERATIONS,
  buildChaosSelection,
  buildScheduleTable,
  derivedColorIndex,
  effectiveSymmetryOrder,
  expandedSlotWeights,
  prepareEmitters,
  resolveFinalColor,
  resolvePlotWeight,
  resolveScheduleDepth,
} from "./chaos-game";
import type { ChaosSelection } from "./chaos-game";
import { resolveDepthLift } from "./depth-lift";
import { inflateFinal, inflateTransforms } from "./depth-inflate";
import { transformColors } from "./color";
import {
  BIPOLAR_SAFE_TERM,
  isFoldVariationType,
  isParametricVariationType,
  resolveBipolarShift,
  resolveCurlParams,
  resolveFoldRadii,
  resolveJuliaParams,
  resolvePdjParams,
  resolvePerspectiveParams,
  resolveRadialBlurParams,
  resolveRectanglesParams,
  resolveRings2Val,
  resolveSuperShapeParams,
  resolveDisc2Params,
  resolveParabolaParams,
  resolveWaves2Params,
  resolveBlobParams,
  resolveFan2Params,
  resolveFlowerParams,
  resolveNgonParams,
  resolvePieParams,
  resolveBent2Params,
  resolveConicParams,
  resolveSplitParams,
  resolveWedgeSphParams,
  resolveCellParams,
  resolveEscherParams,
  resolveModulusParams,
  resolveSplitsParams,
  resolveStripesParams,
  resolveWhorlParams,
  resolveFluxParams,
  resolveCpowParams,
  resolveCurveParams,
  resolveLazysusanParams,
  resolveOscilloscopeParams,
  resolvePopcorn2Params,
  resolveSeparationParams,
  resolveWedgeParams,
  resolveWedgeJuliaParams,
  resolveAugerParams,
  resolveMobiusParams,
  fan2Dx,
  preBlurWeight,
  rings2Dx,
} from "./variations";
import { buildPaletteLUT } from "./palette";
import { mulberry32 } from "./rng";
import { meshAsset } from "./mesh-shapes";
import { MAX_SHAPE_PARTS } from "./shapes";
import type { ShapePart, ShapePose, ShapePrimitive, ShapeSpec } from "./shapes";

/** Invocations per workgroup; a dispatch is `numChains / WORKGROUP_SIZE`
 * workgroups. 128 measured well on both integrated and discrete GPUs in
 * the accumulation spike; chain counts must be a multiple of this. */
export const WORKGROUP_SIZE = 128;

/** Fixed-point scale for color channels: palette/LUT entries are
 * pre-scaled to `round(channel * 256)` at pack time, so the kernel adds
 * integers and {@link convertGpuHistogram} removes this color scale plus
 * {@link WEIGHT_FIXED_POINT_SCALE} on readback.
 * Quantization is ≤ 1/512 per channel per hit — invisible under the
 * log-density tonemap (measured: bias ≤ 0.065/255 in that spike). */
export const COLOR_FIXED_POINT_SCALE = 256;

/** Fixed-point scale for histogram hit weights. The 3D path did not need a
 * fractional hit before the balloon echo; sharing the 4D path's x256 scale
 * keeps the common histogram/downsample/readback contract single-sourced.
 * A normal hit is exactly 256, and the scale divides out on readback. */
export const WEIGHT_FIXED_POINT_SCALE = 256;

/** Sparse active-variation lanes per slot. The lanes carry only the
 * entries a transform actually blends, so the bound is a corpus measurement,
 * not the type vocabulary: over 354,443 xforms/finalxforms in 34,548
 * Electric Sheep genomes (generations 242/243/244/247, measured
 * 2026-11-30), active variations per xform were 1 for 57%, at most 5 for
 * all but two (p99 = p99.99 = 5), and 7 at the maximum. 16 holds a morph
 * sample between two worst-case corpus transforms (7 + 7; `morph.ts` folds a
 * TYPE union) with headroom, at 128 bytes of lanes per slot. */
export const MAX_SLOT_LANES = 16;

/** Parameter-pool floats per slot, addressed per lane by its paramOffset.
 * Sized on the same corpus with flam3's declared parameter counts (blob 3,
 * super_shape 6, mobius 8, ...): 72% of xforms need none, p99 = 6,
 * p99.99 = 14, maximum 20. 32 holds a morph between two p99.99 transforms
 * (14 + 14) and the corpus maximum with headroom, at 128 bytes per slot. */
export const MAX_SLOT_PARAM_FLOATS = 32;

/** u32 words per histogram bucket: four emulated-u64 channels —
 * [hitsLo, hitsHi, rLo, rHi, gLo, gHi, bLo, bHi]. */
export const HIST_U32_PER_BUCKET = 8;

/** Bytes per accumulation bucket — deliberately identical to the CPU
 * histogram's (one f64 `hits` + three f64 `sumRGB`), so the worker's
 * device-aware byte budget needs no GPU-specific variant. */
export const BYTES_PER_GPU_BUCKET = HIST_U32_PER_BUCKET * 4;

/**
 * The case indices `applyVariation` switches on — packing maps a
 * transform's `VariationType` strings through this table. Typed as a total
 * Record so adding a variation to `types.ts` without extending the WGSL
 * switch fails to COMPILE here, instead of silently rendering as `linear`.
 */
export const KERNEL_VARIATION_INDEX: Record<VariationType, number> = {
  linear: 0,
  sinusoidal: 1,
  spherical: 2,
  swirl: 3,
  horseshoe: 4,
  polar: 5,
  handkerchief: 6,
  heart: 7,
  disc: 8,
  spiral: 9,
  bubble: 10,
  julia: 11,
  boxfold: 12,
  spherefold: 13,
  mandelbox: 14,
  qsquare: 15,
  bulb: 16,
  // The parametric julia family and curl — appended after the escape-time
  // maps, their parameters riding the dedicated `varParams` lane (see the
  // Slot layout doc).
  julian: 17,
  juliascope: 18,
  curl: 19,
  bipolar: 20,
  diamond: 21,
  ex: 22,
  pdj: 23,
  rings: 24,
  // flam3 batch 1. waves reads the slot's own affine rows (rowX.y, rowY.y,
  // rowX.w, rowY.w); rectangles carries (x, y) in the parameter pool.
  fisheye: 25,
  waves: 26,
  gaussian_blur: 27,
  rectangles: 28,
  blur: 29,
  cylinder: 30,
  // flam3 batch 2. rings2 carries (dx), radial_blur (spin, zoom) and
  // perspective (dist, vsin, vfcos) in the pool — each family's resolver
  // runs flam3's precalc once on the CPU. radial_blur also reads its own
  // lane weight (applyVariation's w).
  hyperbolic: 31,
  rings2: 32,
  eyefish: 33,
  radial_blur: 34,
  perspective: 35,
  exponential: 36,
  // flam3 batch 3. super_shape carries (pm_4, n2, n3, rnd, holes,
  // pneg1_n1) in the pool — six floats, the largest tuple so far; fan reads
  // the slot's own translation (rowX.w/rowY.w; Slot4's trans.xy) like
  // waves; noise draws twice and super_shape once in-lane.
  noise: 37,
  super_shape: 38,
  fan: 39,
  power: 40,
  bent: 41,
  cross: 42,
  // flam3 batch 5. parabola carries (height, width), waves2 (scalex,
  // scaley, freqx, freqy) and disc2 (timespi, sinadd, cosadd) in the pool;
  // popcorn reads the slot's own translation like fan; secant2 and arch
  // read their own lane weight (applyVariation's w).
  cosine: 43,
  popcorn: 44,
  parabola: 45,
  waves2: 46,
  disc2: 47,
  secant2: 48,
  arch: 49,
  // flam3 batch 4. flower (petals, holes), blob (low, high, waves), ngon
  // (sides, power, corners, circle), fan2 (dx, y) and pie (slices,
  // rotation, thickness) ride the pool. pre_blur is NEVER a lane: the
  // packer lifts its weight into the slot's preBlurWeight stage; its index
  // only keeps this table total (case 52 is the unreachable zero term).
  flower: 50,
  blob: 51,
  pre_blur: 52,
  ngon: 53,
  fan2: 54,
  pie: 55,
  // flam3 batch 6. conic (eccentricity, holes), split (xsize, ysize),
  // bent2 (x, y) and wedge_sph (angle, hole, count, swirl) ride the pool;
  // rays, blade and twintrian read their own lane weight (applyVariation's
  // laneWeight); tangent has no parameter.
  rays: 56,
  tangent: 57,
  blade: 58,
  conic: 59,
  split: 60,
  twintrian: 61,
  bent2: 62,
  wedge_sph: 63,
  // flam3 batch 7, the complex-function family: parameterless and
  // draw-free, so no pool tuple and no lane-weight read.
  exp: 64,
  log: 65,
  sin: 66,
  cos: 67,
  tan: 68,
  sec: 69,
  csc: 70,
  cot: 71,
  sinh: 72,
  cosh: 73,
  tanh: 74,
  sech: 75,
  csch: 76,
  coth: 77,
  // flam3 batch 8, the parameterless geometric warps: no pool tuple;
  // square and boarders draw, loonie and scry read the lane weight.
  square: 78,
  boarders: 79,
  butterfly: 80,
  edisc: 81,
  elliptic: 82,
  foci: 83,
  loonie: 84,
  polar2: 85,
  scry: 86,
  // flam3 batch 9, each with its pool tuple (cell (size), escher (beta),
  // modulus/splits (x, y), stripes (space, warp), whorl (inside, outside),
  // flux (spread)); whorl and flux read the lane weight.
  cell: 87,
  escher: 88,
  modulus: 89,
  splits: 90,
  stripes: 91,
  whorl: 92,
  flux: 93,
  // flam3 batch 10, each with its pool tuple (3 to 8 floats); cpow and
  // wedge_julia draw once, lazysusan reads the lane weight.
  cpow: 94,
  curve: 95,
  lazysusan: 96,
  oscilloscope: 97,
  popcorn2: 98,
  separation: 99,
  wedge: 100,
  wedge_julia: 101,
  auger: 102,
  mobius: 103,
};

/**
 * Byte-layout contracts (WGSL struct rules; the pack* functions below
 * write ArrayBuffers to match, and `flame-gpu.test.ts` pins them):
 *
 * Params (uniform, {@link PARAMS_BYTES} = 160):
 *   0 projX vec4f | 16 projY vec4f | 32 projW vec4f
 *   48 width u32 | 52 height u32 | 56 transformCount u32 | 60 baseTransformCount u32
 *   64 itersPerInvocation u32 | 68 colorMode u32 (0 legacy, 1 LUT) | 72 weighted u32 | 76 hasFinal u32
 *   80 totalWeight f32 | 84 numChains u32 | 88 echoWeight f32 (zero = off) |
 *   92 echoRho f32 | 96 echoCenterR2 vec4f (center xyz, R squared) |
 *   112 echoTintStrength vec4f (tint rgb, strength) |
 *   128 echoPaletteEnabled u32 | 132 scheduleCount u32 (zero = no post-word) |
 *   136 scheduleDepth u32 | 140 scheduleWeighted u32 |
 *   144 scheduleTotalWeight f32 | 148 chaosEnabled u32 (zero = no chi
 *   rows — binding 6 is then an unread alias, the echoColors idiom) |
 *   152 emitterOverlapAttempts u32 (the host-packed runtime loop bound,
 *   {@link EMITTER_OVERLAP_ATTEMPTS}) | 156 depthZ f32 (the depth lift's z
 *   amount, `depth-lift.ts`; zero = off, the old pad's default — the kernel
 *   then walks the color coordinate only in LUT mode and plots unlifted)
 *
 * Slot (storage array element, {@link SLOT_STRIDE_BYTES} = 1504 stride);
 * slot count = transformCount + 1 + scheduleCount — the expanded transform
 * slots, then the final-transform lens slot (read only when hasFinal = 1,
 * never drawn by the transform pick), then the scheduled-hybrid post-word's
 * B slots (`chaos-game.ts`'s `PreparedSchedule`, affine-only: only
 * rowX/rowY/rowZ and cumWeight are meaningful, everything else stays at the
 * ArrayBuffer's zero default — `applySlot` on one is exactly the plain
 * affine, no variations, no post-rotation, no RNG). B slots start at index
 * `transformCount + 1` and are drawn only by the plot loop's own schedule
 * pick, never by the transform pick:
 *   0 rowX vec4f (m0 m1 m2 t0) | 16 rowY | 32 rowZ
 *   48 postX vec4f (post stage row 0: m0 m1 m2, t0 in .w) | 64 postY | 80 postZ
 *     — the slot's POST stage: the kaleidoscope copy rotation composed with
 *     the base map's own post-affine (`Rot_k ∘ P`) when it authors one, the
 *     rotation alone otherwise; the translation rides the rows' free `.w`
 *     lanes, so the wire did not move when posts arrived. `hasPost = 0`
 *     (the zero default) means no stage at all.
 *   96 varWeights array<vec4f, 5> | 176 varTypes array<vec4u, 5> (LEGACY; 20 lanes of
 *   FROZEN-PREFIX storage for variation-list entries 0..19; the Mandelbox fold
 *   family added `boxfold`/`spherefold`/`mandelbox`, `qsquare` filled the
 *   16 lanes the arrays had always reserved, `bulb` took the count past the
 *   16 four vec4s held, and the parametric julia family and curl filled the
 *   three lanes that rode spare — landing exactly ON the capacity, so the
 *   struct did not widen again)
 *   256 varCount u32 (LEGACY) | 260 hasPost u32 | 264 cumWeight f32
 *   268 colorIndex f32 | 272 colorSpeed f32 (the flam3 color pair,
 *   resolved per BASE map and written into EVERY kaleidoscope copy of it —
 *   exactly like cumWeight's base-map weight — so the kernel reads
 *   `slots[idx]` with no modulo) | 276 plotHide f32 (`1 − resolvePlotWeight
 *   (opacity)` of the BASE map, replicated across its copies like the color
 *   pair; the complement so the ArrayBuffer's zero default — the lens slot,
 *   the B slots, every pre-opacity slot — is fully visible: the first of the
 *   three trailing pad words, no offset moved) | 280..287 trailing pad (the
 *   two spare words left of the 16-byte struct alignment's three)
 *   288 foldRadii array<vec4f, 3> (LEGACY) — the fold family's AUTHORED
 *   lengths, indexed by variation type MINUS 12, i.e. [boxfold, spherefold,
 *   mandelbox]: (minRadius^2, fixedRadius^2, boxLimit, unused). SQUARED for
 *   the sphere pair because that is the form `foldVariationFn`'s closure
 *   computes once and the shape `fR2 / clamp(r2, mR2, fR2)` wants. Indexed
 *   by TYPE and not by variation LANE because a transform carries at most
 *   one entry per type (`packVariations`' own invariant), so three lanes
 *   cover every fold a slot can hold where twenty would be needed to
 *   cover every lane.
 *   336 emitterFlag u32 | 340 emitterPartCount u32 | 344 emitterTotalWeight
 *   f32 | 348 emitterFallbackPart u32 — the shape-EMITTER (condensation) block
 *   `writeSlotEmitter` appends, an emitter being per-TRANSFORM data unlike
 *   the fold family's per-TYPE lane (`shapes.ts`'s vocabulary is per-part,
 *   not per-variation-type, so there is no "at most one per type" invariant
 *   to fold through). `emitterFlag` gates `applySlot`'s whole branch, the
 *   `weighted`/`chaosEnabled` idiom: 0 (the `ArrayBuffer`'s zero default,
 *   and every pre-emitter slot) is the byte-identical old path at zero
 *   extra cost beyond the one flag read.
 *   352 emitterParts array<EmitterPart, {@link MAX_SHAPE_PARTS}> (8 x 96 B
 *   = 768 B) — one block per `shapes.ts` `ShapePart`, laid out copy for
 *   copy with `emitterPartCount`/`emitterTotalWeight` above: part `i`'s
 *   cumulative pick weight rides its own `rot0.w` (see `EmitterPart`
 *   below), so a `partCount <= 1` slot (every shipped emitter, including
 *   `GEAR_SHAPE`) never runs the multi-part search at all.
 *   `EmitterPart` (96 B, 6 vec4f lanes):
 *     0 kindParams0 vec4f (x = kind: 0 sphere, 1 box, 2 torus, 3 capsule,
 *     4 gear, 5 catalog mesh; yzw = KIND-DEPENDENT,
 *     `emitterSamplePart`'s own table:
 *     sphere y=radius; box yzw=half; torus y=major z=minor; capsule
 *     yzw=a; gear y=triangle-table offset z=triCount w=halfHeight;
 *     mesh y=triangle-table offset z=triCount)
 *     16 params1 vec4f (capsule: xyz=b, w=radius; gear: radius, tooth.x,
 *     tooth.y, hole; unread by every other kind)
 *     32 poseOffsetScale vec4f (xyz = `ShapePose.offset`, w = resolved
 *     `ShapePose.scale`, absent-means-identity resolved host-side exactly
 *     like `shapes.ts`'s own `resolvePoseScale`/`poseOffset`)
 *     48 rot0 | 64 rot1 | 80 rot2 (the baked 3x3 forward pose rotation —
 *     `rotationMatrixXYZ`'s row-major output verbatim, `shapes.ts`'s
 *     `toWorld` convention and NOT `partSdf`'s transpose, since the
 *     emitter POSES a local-frame sample rather than inverting a query;
 *     absent rotation bakes the identity so the kernel applies it
 *     unconditionally, no branch) — rot0.w doubles as this part's
 *     cumulative weight and, for gear only, rot1.w carries the resolved
 *     sector angle used by its containment SDF (rot2.w stays padding).
 *   MIN-INDEX OVERLAP CORRECTION: a multi-part sample gets at most
 *   {@link EMITTER_OVERLAP_ATTEMPTS} weighted proposals. Each is accepted
 *   only when no earlier analytic/gear part contains it; selected mesh
 *   surfaces are accepted directly and never contain or are contained by
 *   another part, exactly as in `prepareShapeSampler`. Exhausting the
 *   bounded device-safe budget draws
 *   once from `emitterFallbackPart`, the first positive-measure part packed
 *   in the header. For at most eight positive-measure supported parts the
 *   fallback mass is bounded by `(7/8)^64` (about 0.0194%); degenerate
 *   authored measures still rely on the standing CPU/GPU agreement gate.
 *   1120 varParams array<vec4f, 3> (LEGACY) — the PARAMETRIC julia family and curl's
 *   AUTHORED parameters, indexed by variation type MINUS 17, i.e.
 *   [julian, juliascope, curl]: (power, dist, unused, unused) for the two
 *   julia types, (c1, c2, unused, unused) for curl. NOT squared — that is
 *   the sphere pair's form, and the julia family's closures consume the
 *   lengths themselves. Indexed by TYPE and not by variation LANE for the
 *   same at-most-one-entry-per-type invariant the fold lane leans on. The
 *   block sits AFTER the emitter block, appended at the struct's end so
 *   every pre-julia offset (the variation lanes, foldRadii, the emitter
 *   block) stays byte-identical. Its spare words now carry bipolar shift and
 *   PDJ a/b/c/d: lane0.z/lane0.w/lane1.z/lane1.w/lane2.z respectively;
 *   lane2.w remains spare.
 *   1168 varWeightsExtra array<vec4f, 2> | 1200 varTypesExtra (LEGACY)
 *   array<vec4u, 2> — variation-list entries 20..24 in the first five of
 *   eight appended lanes. Appending, instead of widening the original
 *   arrays at byte 96/176, preserves the complete old 1168-byte prefix.
 *   1232 SPARSE LANE BLOCK — the live variation wire, appended past the
 *   complete legacy struct so no offset above moved. Every field marked
 *   LEGACY above (the per-type varWeights/varTypes/varCount, foldRadii,
 *   varParams and the two Extra arrays) is now written zero and never read;
 *   their offsets stay frozen. Layout ({@link writeSlotLanes}, shared
 *   verbatim with Slot4):
 *   1232 laneCount u32 | 1236 preBlurWeight f32 (flam3's pre_blur stage;
 *   the first pad word — zero, its old value, means none) | 1240..1247 pad |
 *   1248 laneWeights array<vec4f, {@link MAX_SLOT_LANES}/4> |
 *   1312 laneTypes array<vec4u, {@link MAX_SLOT_LANES}/4> — lane code
 *   `type | (paramOffset << 16)` |
 *   1376 paramPool array<vec4f, {@link MAX_SLOT_PARAM_FLOATS}/4> — each
 *   lane's {@link variationLaneParams} tuple at its paramOffset, per LANE
 *   (a repeated type carries each entry's own tuple). Stride 1232 -> 1504.
 *
 * Chain (storage array element, {@link CHAIN_STRIDE_BYTES} = 32 stride):
 *   0 pos vec4f (xyz orbit point, w color coordinate) | 16 aux vec4u (x rng
 *   state, y the chain's odd PCG stream increment, z the graph-directed
 *   selection state word — low 16 bits `prevBase + 1` (0 = no previous map,
 *   the entry pick), high 16 bits the plotted-point count of the current
 *   chaos sub-orbit (both bounded far inside a half: MAX_TRANSFORMS is 256
 *   and CHAOS_SUB_ORBIT_POINTS 4096) — w unused. The +1/count-up encoding
 *   makes the ArrayBuffer's ZERO default exactly a fresh histogram's chi
 *   state (`orbitPrevBase` -1, a full sub-orbit ahead), so `packGpuChains`
 *   writes nothing for it and a chi-free document's chains buffer is
 *   byte-identical to before chi existed)
 *
 * colors: array<vec4u, 256> — legacy palette (entry per base transform) or
 * 256-entry gradient LUT, channels pre-scaled by
 * {@link COLOR_FIXED_POINT_SCALE}; the w lane is unused padding. A separate
 * echoColors table at binding 5 carries the independent balloon LUT; inherit
 * aliases this binding to colors but never reads it.
 *
 * chaosRows: array<f32> at binding 6 — the graph-directed selection rows
 * ({@link packChaosRowsTable}'s layout: per-BASE-row totals, then one
 * cumulative row per base over the EXPANDED slots), read only when
 * `chaosEnabled` is 1. A chi-free document aliases this binding to `colors`
 * exactly as an echo-less one aliases binding 5 — bound but never read.
 *
 * emitterTriangleTable: array<f32> at binding 7 — the common area-CDF table
 * for every triangulated emitter kind. Gear parts carry their profile's
 * host-built triangles ({@link buildGearTriangleTable}): `triCount`
 * cumulative areas followed by `triCount` flattened `vec2f x 3` records.
 * Mesh parts carry their catalog asset's own triangle measure: the same CDF
 * prefix followed by flattened `vec3f x 3` records. `triCount` and the
 * region start (`kindParams0.y`/`.z`) live on the part, and the part kind
 * decides the 6- versus 9-f32 record stride. A document with neither kind
 * aliases binding 7 to `colors`, as before; the field exposed by
 * {@link PackedGpuSystem} deliberately remains named `gearTable` so this
 * layout extension does not cascade through the backend API.
 *
 * hist: array<atomic<u32>>, `width * height * HIST_U32_PER_BUCKET`,
 * bucket layout as {@link HIST_U32_PER_BUCKET} describes.
 */
export const PARAMS_BYTES = 160;
export const SLOT_STRIDE_BYTES = 1504;
export const CHAIN_STRIDE_BYTES = 32;
export const COLORS_BYTES = 256 * 16;
/** One `EmitterPart`'s stride — 6 vec4f lanes (see the Slot layout doc's
 * `EmitterPart` entry). Exported for `flame-gpu-4d.ts`, which shares this
 * exact part encoding (the shape vocabulary is dimension-free — 3D always
 * — so a 4D slot's emitter block is this module's layout verbatim). */
export const EMITTER_PART_STRIDE_BYTES = 96;
/** Maximum weighted proposals used to reproduce the CPU shape sampler's
 * min-index overlap acceptance without an unbounded device loop. Shared by
 * the 3D and 4D kernel source strings so their termination policy cannot
 * drift. */
export const EMITTER_OVERLAP_ATTEMPTS = 64;
/** Byte offset of Params.itersPerInvocation — the one field the driver
 * rewrites mid-session (warmup and final partial dispatches). */
export const PARAMS_ITERS_OFFSET_BYTES = 64;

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

/**
 * Byte-layout element offsets — 4-byte units into each buffer's combined
 * `Float32Array`/`Uint32Array` view, restating the byte-layout doc comment
 * above (divide any byte offset there by 4). Kept unexported: `flame-gpu.
 * test.ts` pins the CONTRACT (the byte-layout comment) with its own literal
 * offsets rather than importing these, so a mistake here could not
 * coincidentally agree with a matching mistake in the test.
 */
const F32_PER_SLOT = SLOT_STRIDE_BYTES / 4; // 376.
const SLOT_ROW_X = 0;
const SLOT_ROW_Y = 4;
const SLOT_ROW_Z = 8;
const SLOT_POST_X = 12;
const SLOT_POST_Y = 16;
const SLOT_POST_Z = 20;
// Elements 24-64 are the LEGACY per-type lanes (varWeights/varTypes/
// varCount): frozen in place, written zero since the sparse lanes
// ({@link SLOT_LANE_BLOCK}) replaced them, never read by the kernel.
const SLOT_HAS_POST = 65;
const SLOT_CUM_WEIGHT = 66;
/** The flam3 color pair, resolved per BASE map and replicated across its
 * kaleidoscope copies (see {@link packGpuSystem}) — the kernel's structural
 * walk reads them straight off the picked slot. */
const SLOT_COLOR_INDEX = 67;
const SLOT_COLOR_SPEED = 68;
/** `1 − plot weight` of the BASE map (`chaos-game.ts`'s resolvePlotWeight),
 * in the first trailing pad word: zero, the default, is fully visible. */
const SLOT_PLOT_HIDE = 69;
// Elements 70-71 are Slot's remaining trailing pad, left at the
// ArrayBuffer's zero default.
// Elements 72-83 are the LEGACY type-indexed foldRadii lane — frozen, zero,
// unread (its values now ride each fold lane's pool slice).
/**
 * Shape-emitter (condensation) block — `writeSlotEmitter`, byte-layout
 * doc's Slot entry. `emitterFlag`/`emitterPartCount`/`emitterTotalWeight`
 * are a header vec4 (element 87 is the positive-measure fallback index);
 * `emitterParts` is
 * `{@link MAX_SHAPE_PARTS}` contiguous {@link EMITTER_PART_STRIDE_BYTES}
 * (96 B = {@link F32_PER_EMITTER_PART} 24-element) blocks — part `i` at
 * `SLOT_EMITTER_PARTS + i * F32_PER_EMITTER_PART`.
 */
const SLOT_EMITTER_FLAG = 84;
const SLOT_EMITTER_PART_COUNT = 85;
const SLOT_EMITTER_TOTAL_WEIGHT = 86;
const SLOT_EMITTER_FALLBACK_PART = 87;
const SLOT_EMITTER_PARTS = 88;
/** One `EmitterPart`'s element offsets within its own 24-element block
 * (see {@link EMITTER_PART_STRIDE_BYTES}'s WGSL `EmitterPart` doc): two
 * kind-tagged param vec4s, the pose offset+scale vec4, then the baked 3x3
 * forward rotation across three vec4 rows — row 0's spare `.w` doubles as
 * this part's cumulative pick weight ({@link EP_ROT0} `+ 3`). */
const F32_PER_EMITTER_PART = EMITTER_PART_STRIDE_BYTES / 4; // 24.
const EP_KIND_PARAMS0 = 0;
const EP_PARAMS1 = 4;
const EP_POSE_OFFSET_SCALE = 8;
const EP_ROT0 = 12;
const EP_ROT1 = 16;
const EP_ROT2 = 20;
// Elements 280-307 are the LEGACY varParams lane and the appended
// varWeightsExtra/varTypesExtra arrays — frozen, zero, unread.
/**
 * The sparse lane block appended at byte 1232 (element 308), the first
 * offset past the complete legacy Slot. Element offsets WITHIN the block
 * are shared with the 4D Slot4 (whose block starts at its own 1296) through
 * {@link writeSlotLanes}: `laneCount` + 3 pad words, then
 * {@link MAX_SLOT_LANES} weights, {@link MAX_SLOT_LANES} type codes, and the
 * {@link MAX_SLOT_PARAM_FLOATS}-float parameter pool — each array of vec4s
 * flattened contiguously, the same lane arithmetic every vec4 array here
 * uses (`a[i >> 2][i & 3]` is element `i`).
 */
const SLOT_LANE_BLOCK = 308;
const LANE_COUNT = 0;
/** The lane block's first pad word, now flam3's pre_blur stage weight
 * (`preBlurWeight: f32`; zero, the pad's old value, means none). */
const LANE_PRE_BLUR = 1;
const LANE_WEIGHTS = 4;
const LANE_TYPES = LANE_WEIGHTS + MAX_SLOT_LANES; // 20.
const LANE_PARAM_POOL = LANE_TYPES + MAX_SLOT_LANES; // 36.
/** A lane code is `type | (paramOffset << 16)`: the kernel's case index in
 * the low half, the lane's first pool float in the high half. */
const LANE_PARAM_OFFSET_SHIFT = 16;

const F32_PER_CHAIN = CHAIN_STRIDE_BYTES / 4; // 8.
const CHAIN_POS = 0; // pos.xyzw: x, y, z, colorCoord.
const CHAIN_AUX_X = 4; // aux.x: rng state.
// aux.y: odd PCG stream increment. aux.z is the chi selection state word
// (see the Chain layout doc), whose zero default IS the fresh entry-pick
// state — so the packer writes nothing for it; aux.w unused, left zeroed.
const CHAIN_AUX_INC = 5;

/** Entries in the `colors` LUT/palette table — always the full 256, however
 * many are actually meaningful (see {@link packGpuSystem}'s `colorMode`). */
const COLOR_LUT_ENTRIES = 256;
/** `colors: array<vec4u, 256>` — 4 u32 lanes per entry (r, g, b, unused pad). */
const U32_PER_COLOR = 4;

const PARAMS_PROJ_X = 0;
const PARAMS_PROJ_Y = 4;
const PARAMS_PROJ_W = 8;
const PARAMS_WIDTH = 12;
const PARAMS_HEIGHT = 13;
const PARAMS_TRANSFORM_COUNT = 14;
const PARAMS_BASE_TRANSFORM_COUNT = 15;
// Reuse the exported byte offset (rather than a fresh literal) so the two
// can never silently drift apart — this is the one field the driver
// rewrites mid-session (see PARAMS_ITERS_OFFSET_BYTES's own doc).
const PARAMS_ITERS_PER_INVOCATION = PARAMS_ITERS_OFFSET_BYTES / 4;
const PARAMS_COLOR_MODE = 17;
const PARAMS_WEIGHTED = 18;
const PARAMS_HAS_FINAL = 19;
const PARAMS_TOTAL_WEIGHT = 20;
const PARAMS_NUM_CHAINS = 21;
const PARAMS_ECHO_WEIGHT = 22;
const PARAMS_ECHO_RHO = 23;
const PARAMS_ECHO_CENTER_R2 = 24;
const PARAMS_ECHO_TINT_STRENGTH = 28;
const PARAMS_ECHO_PALETTE_ENABLED = 32;
const PARAMS_SCHEDULE_COUNT = 33;
const PARAMS_SCHEDULE_DEPTH = 34;
const PARAMS_SCHEDULE_WEIGHTED = 35;
const PARAMS_SCHEDULE_TOTAL_WEIGHT = 36;
const PARAMS_CHAOS_ENABLED = 37;
const PARAMS_EMITTER_OVERLAP_ATTEMPTS = 38;
const PARAMS_DEPTH_Z = 39;

/**
 * `chaos-game.ts`'s `symmetryRotation`, restated here (a deliberate
 * restatement — see the module doc's "restated, not imported" note): one
 * nonzero Euler angle for the requested w-free plane, matching
 * `prepareChaosGame`'s per-copy post-rotation exactly, including the plane →
 * Euler mapping the 4D kaleidoscope's axis migration pins there
 * (`yz`/`xz`/`xy` ← the legacy `x`/`y`/`z`, same matrices, same signs).
 *
 * Throws on a `w`-plane for the same reason the oracle does: this kernel is
 * the 3D flame's, and a 4D symmetry routes to `flame-gpu-4d.ts` instead.
 */
function symmetryPostRotation(
  plane: SymmetryParams["plane"],
  angle: number,
): number[] {
  switch (plane) {
    case "yz":
      return rotationMatrixXYZ(angle, 0, 0);
    case "xz":
      return rotationMatrixXYZ(0, angle, 0);
    case "xy":
      return rotationMatrixXYZ(0, 0, angle);
    default:
      throw new Error(
        `symmetryPostRotation: "${plane}" mixes w and has no 3x3 — a 4D ` +
          `symmetry plane must route to the 4D kernel`,
      );
  }
}

/**
 * Write one slot's affine rows ({@link SLOT_ROW_X} et al.) from a
 * `composeAffine` result: row `r`'s xyz is `m`'s row `r`, its w is `t[r]` —
 * the exact `m · p + t` `applyAffine` computes, restated as three
 * dot-product-ready vec4 rows for the kernel's `applySlot`.
 */
function writeSlotRows(
  f32: Float32Array,
  base: number,
  m: number[],
  t: readonly number[],
): void {
  f32[base + SLOT_ROW_X] = m[0];
  f32[base + SLOT_ROW_X + 1] = m[1];
  f32[base + SLOT_ROW_X + 2] = m[2];
  f32[base + SLOT_ROW_X + 3] = t[0];
  f32[base + SLOT_ROW_Y] = m[3];
  f32[base + SLOT_ROW_Y + 1] = m[4];
  f32[base + SLOT_ROW_Y + 2] = m[5];
  f32[base + SLOT_ROW_Y + 3] = t[1];
  f32[base + SLOT_ROW_Z] = m[6];
  f32[base + SLOT_ROW_Z + 1] = m[7];
  f32[base + SLOT_ROW_Z + 2] = m[8];
  f32[base + SLOT_ROW_Z + 3] = t[2];
}

/**
 * Write one slot's POST stage rows and set `hasPost`. `post === null`
 * (no post stage — copy 0 of a map with no post-affine, or any copy at
 * symmetry order 1 of one) leaves postX/Y/Z and `hasPost` at the
 * `ArrayBuffer`'s zero default — exactly the kernel's "no post" case,
 * mirroring `prepareChaosGame`'s `null` for the same slots.
 *
 * The stage is the COMPOSED post the packer built per copy: the copy
 * rotation (orthogonal, linear-only) applied AFTER the base map's own
 * post-affine — `composeLinearAffine`'s output — so the kernel applies
 * `Rot_k ∘ P` in one block where the CPU oracle applies `P` then `Rot_k`
 * sequentially (the engine ordering). Row `r`'s xyz is the composed
 * matrix's row `r`; its `.w` lane carries the composed translation —
 * the free wire space the Slot layout reserves, which is why the layout
 * did not move when posts arrived. A rotation-only stage packs zero
 * translations, byte-identical to the pre-post wire.
 */
function writeSlotPost(
  f32: Float32Array,
  u32: Uint32Array,
  base: number,
  post: { m: number[]; t: readonly number[] } | null,
): void {
  if (post === null) return;
  const m = post.m;
  const t = post.t;
  f32[base + SLOT_POST_X] = m[0];
  f32[base + SLOT_POST_X + 1] = m[1];
  f32[base + SLOT_POST_X + 2] = m[2];
  f32[base + SLOT_POST_X + 3] = t[0];
  f32[base + SLOT_POST_Y] = m[3];
  f32[base + SLOT_POST_Y + 1] = m[4];
  f32[base + SLOT_POST_Y + 2] = m[5];
  f32[base + SLOT_POST_Y + 3] = t[1];
  f32[base + SLOT_POST_Z] = m[6];
  f32[base + SLOT_POST_Z + 1] = m[7];
  f32[base + SLOT_POST_Z + 2] = m[8];
  f32[base + SLOT_POST_Z + 3] = t[2];
  u32[base + SLOT_HAS_POST] = 1;
}

/**
 * The parameter floats one variation entry carries into its lane's slice of
 * the slot's {@link MAX_SLOT_PARAM_FLOATS}-float pool, in the order the
 * kernel's `applyVariation` case reads them (`slotParam(slotIdx, po + k)`).
 * THE ONE DEFINITION of a variation's GPU parameter tuple: the packer writes
 * exactly these, the capacity check counts exactly these, and the 4D packer
 * imports both rather than restating them. Every value goes through the
 * resolver `composeVariations` itself uses, so an absent field is the CPU
 * oracle's classic value by construction.
 *
 * - fold family: (minRadius², fixedRadius², boxLimit) — SQUARED for the
 *   sphere pair, the form `foldVariationFn` computes once;
 * - julian/juliascope: (power, dist); curl: (c1, c2) — not squared;
 * - bipolar: (shift); pdj: (a, b, c, d); rectangles: (x, y);
 * - rings2: (dx = val² + EPS); radial_blur: (spin, zoom); perspective:
 *   (dist, vsin, vfcos) — flam3's precalcs, run once by the resolvers;
 * - super_shape: (pm_4, n2, n3, rnd, holes, pneg1_n1) — the resolver's
 *   clamp and precalc, six floats;
 * - parabola: (height, width); waves2: (scalex, scaley, freqx, freqy);
 *   disc2: (timespi, sinadd, cosadd) — flam3's precalc, run by the resolver;
 * - flower: (petals, holes); blob: (low, high, waves); ngon: (sides, power,
 *   corners, circle); fan2: (dx = π(x² + EPS), y); pie: (slices, rotation,
 *   thickness);
 * - conic: (eccentricity, holes); split: (xsize, ysize); bent2: (x, y);
 *   wedge_sph: (angle, hole, count, swirl) — raw, the kernel derives
 *   comp_fac;
 * - cell: (size); escher: (beta); modulus: (x, y); splits: (x, y);
 *   stripes: (space, warp); whorl: (inside, outside); flux: (spread) — raw;
 * - cpow: (r, i, power); curve: (xamp, yamp, xlength, ylength); lazysusan:
 *   (space, twist, spin, x, y); oscilloscope: (separation, frequency,
 *   amplitude, damping); popcorn2: (x, y, c); separation: (x, xinside, y,
 *   yinside); wedge: (angle, hole, count, swirl); wedge_julia: (power,
 *   dist, count, angle); auger: (freq, weight, sym, scale); mobius: (re_a,
 *   im_a, re_b, im_b, re_c, im_c, re_d, im_d) — raw, flam3's precalcs
 *   derived in the kernel;
 * - every other type: none (rings', waves', fan's and popcorn's coefficients are the slot's
 *   own affine rows, read live, never a parameter).
 */
export function variationLaneParams(v: Variation): number[] {
  if (isFoldVariationType(v.type)) {
    const r = resolveFoldRadii(v);
    return [
      r.minRadius * r.minRadius,
      r.fixedRadius * r.fixedRadius,
      r.boxLimit,
    ];
  }
  if (v.type === "curl") {
    const c = resolveCurlParams(v);
    return [c.c1, c.c2];
  }
  if (isParametricVariationType(v.type)) {
    const p = resolveJuliaParams(v.type, v);
    return [p.power, p.dist];
  }
  if (v.type === "bipolar") return [resolveBipolarShift(v)];
  if (v.type === "pdj") {
    const p = resolvePdjParams(v);
    return [p.a, p.b, p.c, p.d];
  }
  if (v.type === "rectangles") {
    const p = resolveRectanglesParams(v);
    return [p.x, p.y];
  }
  if (v.type === "rings2") return [rings2Dx(resolveRings2Val(v))];
  if (v.type === "radial_blur") {
    const p = resolveRadialBlurParams(v);
    return [p.spin, p.zoom];
  }
  if (v.type === "perspective") {
    const p = resolvePerspectiveParams(v);
    return [p.dist, p.vsin, p.vfcos];
  }
  if (v.type === "super_shape") {
    const p = resolveSuperShapeParams(v);
    return [p.pm4, p.n2, p.n3, p.rnd, p.holes, p.pneg1N1];
  }
  if (v.type === "parabola") {
    const p = resolveParabolaParams(v);
    return [p.height, p.width];
  }
  if (v.type === "waves2") {
    const p = resolveWaves2Params(v);
    return [p.scaleX, p.scaleY, p.freqX, p.freqY];
  }
  if (v.type === "disc2") {
    const p = resolveDisc2Params(v);
    return [p.timespi, p.sinadd, p.cosadd];
  }
  if (v.type === "flower") {
    const p = resolveFlowerParams(v);
    return [p.petals, p.holes];
  }
  if (v.type === "blob") {
    const p = resolveBlobParams(v);
    return [p.low, p.high, p.waves];
  }
  if (v.type === "ngon") {
    const p = resolveNgonParams(v);
    return [p.sides, p.power, p.corners, p.circle];
  }
  if (v.type === "fan2") {
    const p = resolveFan2Params(v);
    return [fan2Dx(p.x), p.y];
  }
  if (v.type === "pie") {
    const p = resolvePieParams(v);
    return [p.slices, p.rotation, p.thickness];
  }
  if (v.type === "conic") {
    const p = resolveConicParams(v);
    return [p.eccentricity, p.holes];
  }
  if (v.type === "split") {
    const p = resolveSplitParams(v);
    return [p.xSize, p.ySize];
  }
  if (v.type === "bent2") {
    const p = resolveBent2Params(v);
    return [p.x, p.y];
  }
  if (v.type === "wedge_sph") {
    const p = resolveWedgeSphParams(v);
    return [p.angle, p.hole, p.count, p.swirl];
  }
  if (v.type === "cell") return [resolveCellParams(v).size];
  if (v.type === "escher") return [resolveEscherParams(v).beta];
  if (v.type === "modulus") {
    const p = resolveModulusParams(v);
    return [p.x, p.y];
  }
  if (v.type === "splits") {
    const p = resolveSplitsParams(v);
    return [p.x, p.y];
  }
  if (v.type === "stripes") {
    const p = resolveStripesParams(v);
    return [p.space, p.warp];
  }
  if (v.type === "whorl") {
    const p = resolveWhorlParams(v);
    return [p.inside, p.outside];
  }
  if (v.type === "flux") return [resolveFluxParams(v).spread];
  if (v.type === "cpow") {
    const p = resolveCpowParams(v);
    return [p.r, p.i, p.power];
  }
  if (v.type === "curve") {
    const p = resolveCurveParams(v);
    return [p.xAmp, p.yAmp, p.xLength, p.yLength];
  }
  if (v.type === "lazysusan") {
    const p = resolveLazysusanParams(v);
    return [p.space, p.twist, p.spin, p.x, p.y];
  }
  if (v.type === "oscilloscope") {
    const p = resolveOscilloscopeParams(v);
    return [p.separation, p.frequency, p.amplitude, p.damping];
  }
  if (v.type === "popcorn2") {
    const p = resolvePopcorn2Params(v);
    return [p.x, p.y, p.c];
  }
  if (v.type === "separation") {
    const p = resolveSeparationParams(v);
    return [p.x, p.xInside, p.y, p.yInside];
  }
  if (v.type === "wedge") {
    const p = resolveWedgeParams(v);
    return [p.angle, p.hole, p.count, p.swirl];
  }
  if (v.type === "wedge_julia") {
    const p = resolveWedgeJuliaParams(v);
    return [p.power, p.dist, p.count, p.angle];
  }
  if (v.type === "auger") {
    const p = resolveAugerParams(v);
    return [p.freq, p.weight, p.sym, p.scale];
  }
  if (v.type === "mobius") {
    const p = resolveMobiusParams(v);
    return [p.reA, p.imA, p.reB, p.imB, p.reC, p.imC, p.reD, p.imD];
  }
  return [];
}

/** `composeVariations`' filter (drop non-finite or zero weight), order
 * preserved — the kernel's lane loop consumes the RNG left to right exactly
 * as the CPU blend does, and dropped entries are compacted out. pre_blur is
 * dropped too: it is the slot's preBlurWeight stage, never a summed lane. */
function activeVariations(variations: Transform["variations"]): Variation[] {
  return (variations ?? []).filter(
    (v) => Number.isFinite(v.weight) && v.weight !== 0 && v.type !== "pre_blur",
  );
}

/** What one transform's variation list asks of a slot: its active lane
 * count and the parameter floats those lanes carry. */
export interface SlotLaneDemand {
  lanes: number;
  paramFloats: number;
}

/** {@link SlotLaneDemand} for one variation list — the counts
 * {@link packVariations} would pack, without packing. */
export function slotLaneDemand(
  variations: Transform["variations"],
): SlotLaneDemand {
  const active = activeVariations(variations);
  let paramFloats = 0;
  for (const v of active) paramFloats += variationLaneParams(v).length;
  return { lanes: active.length, paramFloats };
}

/** Whether a demand fits one slot's sparse lanes and parameter pool. */
export function slotLaneDemandFits(d: SlotLaneDemand): boolean {
  return d.lanes <= MAX_SLOT_LANES && d.paramFloats <= MAX_SLOT_PARAM_FLOATS;
}

/**
 * A system whose GPU slots cannot hold one of its variation lists — the
 * first offending list's index in the caller's order and its demand. The
 * flame worker checks this BEFORE choosing a backend and routes that
 * document (and only that document — no session ratchet) to the CPU
 * accumulator, disclosing why; the packer's own throw is the backstop.
 */
export interface SlotCapacityOverflow extends SlotLaneDemand {
  index: number;
}

/** The first list in `lists` that does not fit a slot, or `null` when all
 * do. Dimension-free (`Variation[]` is shared by `Transform` and
 * `Transform4`), so both flame kernels' callers use this one check. */
export function findSlotCapacityOverflow(
  lists: readonly Transform["variations"][],
): SlotCapacityOverflow | null {
  for (let index = 0; index < lists.length; index++) {
    const demand = slotLaneDemand(lists[index]);
    if (!slotLaneDemandFits(demand)) return { index, ...demand };
  }
  return null;
}

/** Thrown by {@link packVariations} for a list past the slot's capacity —
 * a `RangeError`, so callers that predate the sparse lanes still classify it
 * as an input-range failure. */
export class FlameGpuSlotCapacityError extends RangeError {
  constructor(readonly demand: SlotLaneDemand) {
    super(
      `packGpuSystem: transform needs ${demand.lanes} variation lanes and ` +
        `${demand.paramFloats} parameter floats, but a Slot carries at most ` +
        `MAX_SLOT_LANES (${MAX_SLOT_LANES}) and MAX_SLOT_PARAM_FLOATS ` +
        `(${MAX_SLOT_PARAM_FLOATS})`,
    );
    this.name = "FlameGpuSlotCapacityError";
  }
}

/** One slot's packed sparse lanes: per lane its `(type | paramOffset << 16)`
 * code and weight, plus the flat parameter pool the offsets address. */
export interface PackedSlotLanes {
  codes: number[];
  weights: number[];
  pool: number[];
}

/**
 * Pack a transform's raw variation list into sparse lanes — the active
 * entries ({@link activeVariations}) in order, each lane's parameters
 * ({@link variationLaneParams}) appended to the pool at the lane's own
 * offset. Per LANE, not per type: a list that repeats a type with different
 * parameters packs both tuples, exactly as `composeVariations` resolves
 * each entry on its own.
 *
 * Throws {@link FlameGpuSlotCapacityError} past {@link MAX_SLOT_LANES} lanes
 * or {@link MAX_SLOT_PARAM_FLOATS} pool floats. Callers gate on
 * {@link findSlotCapacityOverflow} first; the throw is the backstop.
 *
 * Exported for `flame-gpu-4d.ts`, which writes the same packing at Slot4's
 * own offsets.
 */
export function packVariations(
  variations: Transform["variations"],
): PackedSlotLanes {
  const codes: number[] = [];
  const weights: number[] = [];
  const pool: number[] = [];
  for (const v of activeVariations(variations)) {
    codes.push(
      KERNEL_VARIATION_INDEX[v.type] | (pool.length << LANE_PARAM_OFFSET_SHIFT),
    );
    weights.push(v.weight);
    pool.push(...variationLaneParams(v));
  }
  const demand = { lanes: codes.length, paramFloats: pool.length };
  if (!slotLaneDemandFits(demand)) throw new FlameGpuSlotCapacityError(demand);
  return { codes, weights, pool };
}

/**
 * Write packed sparse lanes at a slot's lane block — shared by both
 * kernels' packers, which differ only in where the block starts
 * (`laneBase` = the element index of `laneCount`). Layout from `laneBase`:
 * `laneCount`, `preBlurWeight` (flam3's pre_blur stage, 0 = none; +2 pad),
 * `laneWeights` ({@link MAX_SLOT_LANES} f32),
 * `laneTypes` ({@link MAX_SLOT_LANES} u32 codes), `paramPool`
 * ({@link MAX_SLOT_PARAM_FLOATS} f32). An empty list leaves everything at
 * the `ArrayBuffer`'s zero default — `laneCount` 0, the kernel's "keep the
 * affine result" case.
 */
export function writeSlotLanes(
  f32: Float32Array,
  u32: Uint32Array,
  laneBase: number,
  variations: Transform["variations"],
): void {
  const { codes, weights, pool } = packVariations(variations);
  u32[laneBase + LANE_COUNT] = codes.length;
  f32[laneBase + LANE_PRE_BLUR] = preBlurWeight(variations);
  for (let i = 0; i < codes.length; i++) {
    f32[laneBase + LANE_WEIGHTS + i] = weights[i];
    u32[laneBase + LANE_TYPES + i] = codes[i];
  }
  for (let i = 0; i < pool.length; i++) {
    f32[laneBase + LANE_PARAM_POOL + i] = pool[i];
  }
}

// ------------------------------------------------------- shape emitters
//
// Everything below is DIMENSION-FREE (the shape vocabulary is 3D always —
// shapes.ts's own parity statement): flame-gpu-4d.ts's writeSlot4Emitter
// calls these directly rather than restating them, exactly like
// packChaosRowsTable/packVariations/writeColorEntry above.

/** One triangulated `EmitterPart`'s region within the shared binding-7
 * buffer: `offset`
 * is where its `triCount` cumulative areas start (its `triCount` vertex
 * triples follow immediately after — `emitterDrawGear`'s own layout).
 * `totalArea` is the region's own measured total — `buildGearTriangleTable`'s
 * last cumulative entry, carried out so {@link emitterPartWeight} and the
 * device table's own total can never disagree about what this part's area
 * is. */
export interface GearTableRegion {
  offset: number;
  triCount: number;
  totalArea: number;
}

/** Accumulates every triangulated `EmitterPart` region (gear or mesh) into
 * ONE flat buffer for a whole packed system — {@link packGpuSystem}/
 * `packGpuSystem4` each own one instance for their own kernel's binding 7.
 * The historical public name stays for backend/API compatibility. */
export interface GearTableBuilder {
  floats: number[];
  /** One binding-7 region per resolved mesh content id. Repeated authored
   * parts and symmetry-expanded slots reuse it instead of multiplying the
   * device upload by occurrence count. */
  meshRegionsByContentId: Map<string, GearTableRegion>;
  /** The same sharing for gears, keyed by the 2D profile's five numbers. */
  gearRegionsByProfile: Map<string, GearTableRegion>;
}

export function createGearTableBuilder(): GearTableBuilder {
  return {
    floats: [],
    meshRegionsByContentId: new Map(),
    gearRegionsByProfile: new Map(),
  };
}

/** Aggregate binding-7 budget for one packed system. Eight MiB admits all
 * four maximum-size custom meshes with bounded headroom for other regions;
 * occurrence copies are content-deduplicated and consume it only once. */
export const MAX_EMITTER_TRIANGLE_TABLE_BYTES = 8 * 1024 * 1024;
export const MAX_EMITTER_TRIANGLE_TABLE_FLOATS =
  MAX_EMITTER_TRIANGLE_TABLE_BYTES / Float32Array.BYTES_PER_ELEMENT;

function reserveEmitterTriangleTableFloats(
  builder: GearTableBuilder,
  appendCount: number,
): void {
  const nextLength = builder.floats.length + appendCount;
  if (
    !Number.isSafeInteger(appendCount) ||
    appendCount < 0 ||
    !Number.isSafeInteger(nextLength) ||
    nextLength > MAX_EMITTER_TRIANGLE_TABLE_FLOATS
  ) {
    throw new RangeError(
      `shape-emitter triangle table exceeds the aggregate ${MAX_EMITTER_TRIANGLE_TABLE_FLOATS}-float (${MAX_EMITTER_TRIANGLE_TABLE_BYTES}-byte) limit`,
    );
  }
}

/** `null` when nothing was accumulated (no gear or mesh emitter part
 * anywhere in the system) — {@link PackedGpuSystem.gearTable}'s value, the
 * `chaosRows`/echo-colors null-means-alias-an-existing-binding idiom one
 * binding further (binding 7's own doc). */
export function finishGearTableBuilder(
  builder: GearTableBuilder,
): ArrayBuffer | null {
  if (builder.floats.length === 0) return null;
  reserveEmitterTriangleTableFloats(builder, 0);
  return new Float32Array(builder.floats).buffer;
}

function emitterTriangleArea(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
): number {
  return (
    Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
  );
}

/** How finely {@link buildGearTriangleTable} cuts a gear's circles into
 * chords — scales with tooth count inside a floor/ceiling. The ceiling also
 * bounds the table: a gear with more teeth than this (no editor makes one,
 * but a document can ask for it) gets evenly spaced rays instead of a ray
 * at every corner. */
const GEAR_TABLE_MIN_STEPS = 64;
const GEAR_TABLE_MAX_STEPS = 512;
const GEAR_TABLE_STEPS_PER_TOOTH = 16;

/** Where the ray from the axis at `angle` (0 is the tooth's own centre line)
 * enters and leaves the tooth box, as radii. `near > far` means it misses. */
function gearToothSpan(
  radius: number,
  tooth: readonly [number, number],
  angle: number,
): [number, number] {
  const alongX = Math.cos(angle);
  const alongY = Math.sin(angle);
  const x0 = (radius - tooth[0]) / alongX;
  const x1 = (radius + tooth[0]) / alongX;
  const y0 = -tooth[1] / alongY;
  const y1 = tooth[1] / alongY;
  return [
    Math.max(0, Math.min(x0, x1), Math.min(y0, y1)),
    Math.min(Math.max(x0, x1), Math.max(y0, y1)),
  ];
}

/** Every angle in `[0, halfSector]` at which one half of a tooth's outline
 * changes edge: the box corners, and the points where the box sides cross
 * the circle of radius `rim`. Between two neighbours each side of the
 * profile is a single straight line or a single arc. */
function gearToothBreaks(
  radius: number,
  tooth: readonly [number, number],
  rim: number,
  halfSector: number,
): number[] {
  const sideCrossing = Math.asin(tooth[1] / rim);
  return [
    0,
    halfSector,
    Math.atan2(tooth[1], radius + tooth[0]),
    Math.atan2(tooth[1], radius - tooth[0]),
    Math.acos((radius + tooth[0]) / rim),
    Math.acos((radius - tooth[0]) / rim),
    sideCrossing,
    Math.PI - sideCrossing,
  ]
    .filter((angle) => angle >= 0 && angle <= halfSector) // also drops NaN.
    .sort((p, q) => p - q);
}

/**
 * Triangulate a gear primitive's solid 2D profile (byte-layout doc's
 * binding-7 entry) into an area CDF, APPENDED to `builder` as [cumulative
 * areas ascending, then that many vertex triples] — `emitterDrawGear`'s own
 * layout. Two parts with the same profile share one region.
 *
 * The profile is `shapes.ts`'s `gearProfileSdf <= 0`, built here from its
 * closed form: a ray from the axis is inside from the hole to the body
 * circle, and inside the tooth box along one more stretch. THE TWO
 * STRETCHES NEED NOT TOUCH. A shallow, wide tooth's corners stand clear of
 * the body, with an empty sliver under them, so the table must not assume
 * one boundary point per ray. Cutting the turn at every angle where the
 * outline changes edge ({@link gearToothBreaks}) makes each slice's tooth
 * stretch an exact quad; only the body circle and the hole are approximated,
 * by chords. The tests pin the result to `shapeSdf`.
 *
 * Deterministic (no RNG, unlike `shapes.ts`'s seeded-Monte-Carlo area
 * measure, which is private to it): two calls on the same primitive always
 * agree bit for bit.
 */
export function buildGearTriangleTable(
  prim: Extract<ShapePrimitive, { kind: "gear" }>,
  builder: GearTableBuilder,
): GearTableRegion {
  const teeth = Number.isFinite(prim.teeth)
    ? Math.max(1, Math.round(prim.teeth))
    : 1;
  const { radius, tooth } = prim;
  const hole = prim.hole > 0 ? prim.hole : 0;
  const profileKey = [teeth, radius, tooth[0], tooth[1], hole].join("|");
  const cached = builder.gearRegionsByProfile.get(profileKey);
  if (cached !== undefined) return cached;

  const steps = Math.max(
    GEAR_TABLE_MIN_STEPS,
    Math.min(GEAR_TABLE_MAX_STEPS, teeth * GEAR_TABLE_STEPS_PER_TOOTH),
  );
  const step = (2 * Math.PI) / steps;
  const sector = (2 * Math.PI) / teeth;
  const hasBody = radius > hole;
  const hasTeeth = tooth[0] > 0 && tooth[1] > 0;
  // Teeth add area only beyond this circle: the body owns everything inside
  // it, or the hole has removed it.
  const rim = Math.max(radius, hole);

  // One turn of rays, from one gap between teeth round to the same gap.
  const rays: number[] = [];
  if (teeth > GEAR_TABLE_MAX_STEPS) {
    for (let i = 0; i <= steps; i++) rays.push(i * step - sector / 2);
  } else {
    const half: number[] = [0];
    const breaks = gearToothBreaks(radius, tooth, rim, sector / 2);
    for (let i = 1; i < breaks.length; i++) {
      const from = breaks[i - 1];
      const width = breaks[i] - from;
      if (width < 1e-12) continue;
      const cuts = Math.ceil(width / step - 1e-9);
      for (let cut = 1; cut <= cuts; cut++) {
        half.push(from + (width * cut) / cuts);
      }
    }
    for (let k = 0; k < teeth; k++) {
      // Neighbouring teeth share the ray in the gap between them.
      for (let i = half.length - 1; i > 0; i--) {
        if (k === 0 || i < half.length - 1) rays.push(k * sector - half[i]);
      }
      for (const angle of half) rays.push(k * sector + angle);
    }
  }

  const cumAreas: number[] = [];
  const verts: number[] = [];
  let running = 0;
  type Point = [number, number];
  const at = (r: number, theta: number): Point => [
    r * Math.cos(theta),
    r * Math.sin(theta),
  ];
  const triangle = (a: Point, b: Point, c: Point): void => {
    const area = emitterTriangleArea(a, b, c);
    if (!(area > 0)) return;
    running += area;
    cumAreas.push(running);
    verts.push(...a, ...b, ...c);
  };
  for (let i = 1; i < rays.length; i++) {
    const from = rays[i - 1];
    const to = rays[i];
    const slice = (
      innerFrom: number,
      innerTo: number,
      outerFrom: number,
      outerTo: number,
    ): void => {
      const a = at(innerFrom, from);
      const d = at(outerFrom, from);
      const b = at(innerTo, to);
      triangle(a, b, d);
      triangle(b, at(outerTo, to), d);
    };
    const span = (theta: number): [number, number] =>
      gearToothSpan(radius, tooth, theta - sector * Math.round(theta / sector));
    const [midNear, midFar] = span((from + to) / 2);
    if (!hasTeeth || midNear >= midFar || midFar <= rim) {
      if (hasBody) slice(hole, hole, radius, radius);
      continue;
    }
    // The end rays can pass exactly through a corner, where rounding may
    // order the two radii either way: meet in the middle.
    const beyondRim = (theta: number): [number, number] => {
      const [near, far] = span(theta);
      const meet = near > far ? (near + far) / 2 : null;
      const inner = Math.max(rim, meet ?? near);
      return [
        inner <= rim * (1 + 1e-12) ? rim : inner,
        Math.max(rim, meet ?? far),
      ];
    };
    const [nearFrom, farFrom] = beyondRim(from);
    const [nearTo, farTo] = beyondRim(to);
    if (nearFrom === rim && nearTo === rim) {
      // The tooth rises straight off the body: one slice covers both.
      slice(hole, hole, farFrom, farTo);
    } else {
      if (hasBody) slice(hole, hole, radius, radius);
      slice(nearFrom, nearTo, farFrom, farTo);
    }
  }
  if (cumAreas.length === 0) {
    // A gear with no area is never picked, but its part still needs an
    // addressable region.
    cumAreas.push(0);
    verts.push(0, 0, 0, 0, 0, 0);
  }

  const triCount = cumAreas.length;
  const offset = builder.floats.length;
  assertEmitterTableAddressable(offset, triCount);
  reserveEmitterTriangleTableFloats(builder, triCount * 7);
  for (const area of cumAreas) builder.floats.push(area);
  for (const coordinate of verts) builder.floats.push(coordinate);
  const region = { offset, triCount, totalArea: running };
  builder.gearRegionsByProfile.set(profileKey, region);
  return region;
}

/** Binding-7 offsets/counts ride f32 lanes in `EmitterPart`. Integers are
 * exact only through 2^24, so fail loudly before a rounded address could
 * make the shader read a neighbouring region. Curated assets sit many
 * orders of magnitude below this ceiling. */
const MAX_EXACT_F32_TABLE_INDEX = 2 ** 24;

function assertEmitterTableAddressable(offset: number, triCount: number): void {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(triCount) ||
    offset < 0 ||
    triCount < 1 ||
    offset >= MAX_EXACT_F32_TABLE_INDEX ||
    triCount >= MAX_EXACT_F32_TABLE_INDEX
  ) {
    throw new RangeError(
      `shape-emitter triangle table is not exactly f32-addressable (offset ${offset}, triangles ${triCount})`,
    );
  }
}

/** Resolve one catalog or custom mesh through `meshAsset`, then append its
 * prepared area CDF plus indexed 3D triangle vertices to binding 7. The
 * resolved content id owns both products and keys the builder cache, so the
 * point sampler cannot ingest different geometry and repeated occurrences
 * reuse the same table region. The table intentionally expands indexed
 * vertices: the kernel needs one bounded lookup after its CDF search, and a
 * second index buffer would grow the frozen binding layout. */
export function buildMeshTriangleTable(
  prim: Extract<ShapePrimitive, { kind: "mesh" }>,
  builder: GearTableBuilder,
): GearTableRegion {
  const asset = meshAsset(prim.meshId);
  const cached = builder.meshRegionsByContentId.get(asset.id);
  if (cached !== undefined) return cached;
  const triCount = asset.triangles.length;
  if (
    asset.triangleCumulativeAreas.length !== triCount ||
    !(asset.totalArea > 0)
  ) {
    throw new RangeError(
      `mesh ${String(prim.meshId)} has an invalid prepared triangle measure`,
    );
  }
  const offset = builder.floats.length;
  assertEmitterTableAddressable(offset, triCount);
  reserveEmitterTriangleTableFloats(builder, triCount * 10);
  for (const area of asset.triangleCumulativeAreas) builder.floats.push(area);
  for (const triangle of asset.triangles) {
    for (const vertexIndex of triangle) {
      const vertex = asset.vertices[vertexIndex];
      if (!vertex) {
        throw new RangeError(
          `mesh ${String(prim.meshId)} triangle references missing vertex ${vertexIndex}`,
        );
      }
      builder.floats.push(vertex[0], vertex[1], vertex[2]);
    }
  }
  const region = { offset, triCount, totalArea: asset.totalArea };
  builder.meshRegionsByContentId.set(asset.id, region);
  return region;
}

/** Restates `shapes.ts`'s private `resolvePoseScale`: non-finite or
 * non-positive resolves to the identity (that module's pose-domain rule). */
function resolveEmitterPoseScale(pose: ShapePose | undefined): number {
  const s = pose?.scale;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : 1;
}

/** Restates `shapes.ts`'s private `poseOffset`'s VALUE (not its skip
 * optimization, which only matters for codegen): absent is the identity
 * offset. */
function resolveEmitterOffset(pose: ShapePose | undefined): Vec3 {
  return pose?.offset ?? [0, 0, 0];
}

/** Restates `shapes.ts`'s private `poseRotation`, baked as an explicit
 * row-major 3x3 (the identity when absent/zero, `rotationMatrixXYZ`'s own
 * output otherwise) rather than returning `null`: the device applies this
 * matrix unconditionally (byte-layout doc's `EmitterPart` entry), so an
 * identity must be a real matrix, not a skipped step. */
function resolveEmitterRotation(pose: ShapePose | undefined): number[] {
  const r = pose?.rotate;
  if (!r || (r[0] === 0 && r[1] === 0 && r[2] === 0)) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  return rotationMatrixXYZ(r[0], r[1], r[2]);
}

/**
 * Restates `shapes.ts`'s private `primitiveVolume(prim) * scale ** 3` —
 * the SAME weight `prepareShapeSampler` gives each part in its
 * volume-proportional pick, so this packer's multi-part search agrees
 * with the CPU oracle's about which part is "big". `triangleArea` is a
 * triangulated kind's OWN measured total (for gear, not `shapes.ts`'s
 * private seeded-Monte-Carlo `gearProfileMeasures`, which this module
 * cannot reach), so a gear part's weight here and its device table's own
 * total can never disagree about what "this part's area" means; ignored
 * for every other kind.
 */
export function emitterPartWeight(
  part: ShapePart,
  triangleArea: number,
): number {
  const prim = part.primitive;
  const scale = resolveEmitterPoseScale(part.pose);
  let volume: number;
  switch (prim.kind) {
    case "sphere":
      volume = Math.max(0, (4 / 3) * Math.PI * prim.radius ** 3);
      break;
    case "box":
      volume = Math.max(0, 8 * prim.half[0] * prim.half[1] * prim.half[2]);
      break;
    case "torus":
      volume = Math.max(
        0,
        2 * Math.PI * Math.PI * prim.major * prim.minor ** 2,
      );
      break;
    case "capsule": {
      const len = Math.hypot(
        prim.b[0] - prim.a[0],
        prim.b[1] - prim.a[1],
        prim.b[2] - prim.a[2],
      );
      const r = Math.max(0, prim.radius);
      volume = Math.PI * r * r * len + (4 / 3) * Math.PI * r ** 3;
      break;
    }
    case "gear":
      volume = Math.max(0, triangleArea * 2 * prim.halfHeight);
      break;
    case "mesh":
      // A mesh emitter samples its authored triangle SURFACE, not a solid
      // volume. Area scales quadratically under the part's uniform pose.
      return Math.max(0, triangleArea) * scale ** 2;
  }
  return volume * scale ** 3;
}

/**
 * Write one `EmitterPart` block (byte-layout doc's `EmitterPart` entry) at
 * `base`: the kind tag plus kind-dependent fields (gear's are a
 * {@link buildGearTriangleTable} region's `offset`/`triCount` plus
 * `halfHeight`, while params1 carries radius/tooth/hole and rot1.w the
 * resolved sector angle for the overlap-containment SDF; the device sampler
 * never re-triangulates, `triangleRegion` non-null exactly for gear/mesh),
 * the baked similarity
 * pose (scale, `rotationMatrixXYZ`'s
 * row-major 3x3 applied FORWARD — `shapes.ts`'s `toWorld` convention, not
 * `partSdf`'s transpose — then offset), and this part's cumulative pick
 * weight in `rot0`'s spare `.w` lane.
 */
export function writeEmitterPart(
  f32: Float32Array,
  base: number,
  part: ShapePart,
  cumWeight: number,
  triangleRegion: GearTableRegion | null,
): void {
  const prim = part.primitive;
  const kp = base + EP_KIND_PARAMS0;
  const p1 = base + EP_PARAMS1;
  let gearSegment = 0;
  switch (prim.kind) {
    case "sphere":
      f32[kp] = 0;
      f32[kp + 1] = prim.radius;
      break;
    case "box":
      f32[kp] = 1;
      f32[kp + 1] = prim.half[0];
      f32[kp + 2] = prim.half[1];
      f32[kp + 3] = prim.half[2];
      break;
    case "torus":
      f32[kp] = 2;
      f32[kp + 1] = prim.major;
      f32[kp + 2] = prim.minor;
      break;
    case "capsule":
      f32[kp] = 3;
      f32[kp + 1] = prim.a[0];
      f32[kp + 2] = prim.a[1];
      f32[kp + 3] = prim.a[2];
      f32[p1] = prim.b[0];
      f32[p1 + 1] = prim.b[1];
      f32[p1 + 2] = prim.b[2];
      f32[p1 + 3] = prim.radius;
      break;
    case "gear": {
      // The region is built once by the caller's own first pass over
      // parts (writeSlotEmitter/writeSlot4Emitter) — never rebuilt here,
      // since buildGearTriangleTable is not free and its weight is needed
      // ahead of any part's write (cumWeight, above).
      const region = triangleRegion as GearTableRegion;
      f32[kp] = 4;
      f32[kp + 1] = region.offset;
      f32[kp + 2] = region.triCount;
      f32[kp + 3] = prim.halfHeight;
      f32[p1] = prim.radius;
      f32[p1 + 1] = prim.tooth[0];
      f32[p1 + 2] = prim.tooth[1];
      f32[p1 + 3] = prim.hole;
      const teeth = Number.isFinite(prim.teeth)
        ? Math.max(1, Math.round(prim.teeth))
        : 1;
      gearSegment = (2 * Math.PI) / teeth;
      break;
    }
    case "mesh": {
      const region = triangleRegion as GearTableRegion;
      f32[kp] = 5;
      f32[kp + 1] = region.offset;
      f32[kp + 2] = region.triCount;
      break;
    }
  }
  const offset = resolveEmitterOffset(part.pose);
  const scale = resolveEmitterPoseScale(part.pose);
  const po = base + EP_POSE_OFFSET_SCALE;
  f32[po] = offset[0];
  f32[po + 1] = offset[1];
  f32[po + 2] = offset[2];
  f32[po + 3] = scale;
  const rot = resolveEmitterRotation(part.pose);
  const r0 = base + EP_ROT0;
  f32[r0] = rot[0];
  f32[r0 + 1] = rot[1];
  f32[r0 + 2] = rot[2];
  f32[r0 + 3] = cumWeight;
  const r1 = base + EP_ROT1;
  f32[r1] = rot[3];
  f32[r1 + 1] = rot[4];
  f32[r1 + 2] = rot[5];
  if (prim.kind === "gear") f32[r1 + 3] = gearSegment;
  const r2 = base + EP_ROT2;
  f32[r2] = rot[6];
  f32[r2 + 1] = rot[7];
  f32[r2 + 2] = rot[8];
}

/**
 * Write one slot's emitter block (byte-layout doc's Slot entry) from the
 * BASE map's raw `ShapeSpec`, or leave it at the `ArrayBuffer`'s zero
 * default when `spec` is `undefined` — the caller (`packGpuSystem`) passes
 * `undefined` for every transform `prepareEmitters` didn't return a
 * sampler for (absent field OR the unsamplable-spec fallback), which is
 * how this packer and the CPU oracle can never disagree about WHICH
 * transforms are emitters, even though they don't share the sampling code
 * itself (see the Slot layout doc's min-index-overlap note). Every gear
 * part triangulates exactly once (a first pass computes every part's
 * weight — gear's from its own fresh table — before any part is written,
 * since `cumWeight` needs every earlier part's weight already summed).
 */
function writeSlotEmitter(
  f32: Float32Array,
  u32: Uint32Array,
  base: number,
  spec: ShapeSpec | undefined,
  gearBuilder: GearTableBuilder,
): void {
  if (spec === undefined) return;
  const n = Math.min(spec.parts.length, MAX_SHAPE_PARTS);
  if (n <= 0) return;
  u32[base + SLOT_EMITTER_FLAG] = 1;
  u32[base + SLOT_EMITTER_PART_COUNT] = n;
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
      "packGpuSystem: prepared shape emitter has no positive-measure part",
    );
  }
  u32[base + SLOT_EMITTER_FALLBACK_PART] = fallbackPart;
  f32[base + SLOT_EMITTER_TOTAL_WEIGHT] = totalWeight;
  let cum = 0;
  for (let i = 0; i < n; i++) {
    cum += weights[i];
    writeEmitterPart(
      f32,
      base + SLOT_EMITTER_PARTS + i * F32_PER_EMITTER_PART,
      spec.parts[i],
      cum,
      triangleRegions[i],
    );
  }
}

/**
 * Write one `colors` entry: channels pre-scaled by
 * {@link COLOR_FIXED_POINT_SCALE} and rounded to the nearest integer, so the
 * kernel's `addU64` only ever adds integers (see {@link convertGpuHistogram}
 * for the inverse on readback). The w lane is left at the `ArrayBuffer`'s
 * zero default (unused padding).
 *
 * Exported for `flame-gpu-4d.ts`: the `colors` table's entry layout
 * (and its fixed-point scale) is identical one dimension up, so the 4D
 * packer writes its LUT/palette entries through this same helper.
 */
export function writeColorEntry(
  colorsU32: Uint32Array,
  index: number,
  r: number,
  g: number,
  b: number,
): void {
  const o = index * U32_PER_COLOR;
  colorsU32[o] = Math.round(r * COLOR_FIXED_POINT_SCALE);
  colorsU32[o + 1] = Math.round(g * COLOR_FIXED_POINT_SCALE);
  colorsU32[o + 2] = Math.round(b * COLOR_FIXED_POINT_SCALE);
}

/** Pack one already-resolved 256-entry RGB LUT into the GPU colors-table
 * layout without involving the primary flame palette. */
export function packGpuColorLUT(lut: Float32Array): ArrayBuffer {
  if (lut.length !== COLOR_LUT_ENTRIES * 3) {
    throw new RangeError(
      `packGpuColorLUT: expected ${COLOR_LUT_ENTRIES * 3} values, got ${lut.length}`,
    );
  }
  const colors = new ArrayBuffer(COLORS_BYTES);
  const colorsU32 = new Uint32Array(colors);
  for (let i = 0; i < COLOR_LUT_ENTRIES; i++) {
    writeColorEntry(colorsU32, i, lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]);
  }
  return colors;
}

/**
 * A chaos-game system in exactly the shape {@link packGpuSystem} needs — the
 * GPU counterpart of the arguments `prepareChaosGame` (`transforms`,
 * `finalTransform`, `symmetry`) and `accumulateFlame` (`palette`/`colorLUT`,
 * folded here into one `palette`) take.
 */
export interface GpuFlameSystemSpec {
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  /** `"legacy"` selects the kernel's per-(base)transform color mode
   * (`colorMode` 0); anything else selects the 256-entry gradient LUT mode
   * (`colorMode` 1) — see `palette.ts`'s `buildPaletteLUT`. */
  palette: PaletteSpec;
  /** The scheduled-hybrid post-word block ({@link HybridSchedule}) — B's
   * affine-only maps appended as extra slots after the lens slot, drawn by
   * the kernel's plot-time schedule pick. Absent/`null`/empty is the
   * byte-identical no-post-word path (zero extra slots, `scheduleDepth`
   * 0). */
  schedule?: HybridSchedule | null;
  /** The depth lift ({@link DepthLift}); only its z amount is read here —
   * a nonzero w makes the system 4D. Absent/`null`/zero packs
   * {@link PackedGpuSystem.depthZ} 0, the byte-identical params block. */
  depthLift?: DepthLift | null;
}

/**
 * {@link packGpuSystem}'s result: the packed GPU buffers plus the scalar
 * fields {@link packGpuParams} needs to describe them — split out rather
 * than forcing the caller to re-derive `transformCount`/`weighted`/etc. from
 * raw bytes.
 */
export interface PackedGpuSystem {
  /** `(transformCount + 1 + scheduleCount) * SLOT_STRIDE_BYTES` — one slot
   * per expanded (copy, base transform) pair, plus the final-transform lens
   * slot, plus the schedule's B slots (see the byte-layout doc). */
  slots: ArrayBuffer;
  /** {@link COLORS_BYTES} — always the full 256-entry table, however many
   * entries are actually meaningful (see `colorMode`). */
  colors: ArrayBuffer;
  /** Expanded slot count feeding the kernel's `pickIndex` — `order *
   * baseTransformCount`. */
  transformCount: number;
  baseTransformCount: number;
  weighted: boolean;
  totalWeight: number;
  /** True when at least one sampler accepted by `prepareEmitters` has more
   * than one authored part. The backend uses this to retain the bounded
   * overlap path only in pipelines that can actually reach it. */
  multiPartEmitters: boolean;
  colorMode: 0 | 1;
  hasFinal: boolean;
  /** B slot count — 0 exactly when the spec carries no live schedule. */
  scheduleCount: number;
  /** The post-word's depth k (0 = no post-word), through the ONE shared
   * `resolveScheduleDepth` domain. */
  scheduleDepth: number;
  /** B's own weighted-draw flag/total — `buildScheduleTable`'s, the same
   * table the CPU's `prepareSchedule` builds. */
  scheduleWeighted: boolean;
  scheduleTotalWeight: number;
  /** The depth lift's resolved z amount (`depth-lift.ts`; 0 = off). */
  depthZ: number;
  /** The graph-directed selection rows ({@link packChaosRowsTable}'s
   * layout — `buildChaosSelection`'s own numbers, transferred), or `null`
   * for a system with no non-trivial chi row — in which case the kernel's
   * chi branch never engages (`chaosEnabled` 0) and the backend aliases
   * binding 6 exactly as an echo-less one aliases binding 5. */
  chaosRows: ArrayBuffer | null;
  /** Every gear/mesh emitter part's triangulated table (binding 7's
   * layout; historical field name retained for backend compatibility),
   * concatenated by {@link finishGearTableBuilder}, or `null` when the
   * system has no triangulated emitter part anywhere — the `chaosRows`
   * `null`-means-alias-an-existing-binding idiom one binding further. */
  gearTable: ArrayBuffer | null;
}

/**
 * Pack a {@link GpuFlameSystemSpec} into the kernel's Slot storage buffer and
 * 256-entry colors buffer — the flat-buffer restatement of `chaos-game.ts`'s
 * `prepareChaosGame` expansion and `flame.ts`'s `accumulateFlame` weight/
 * color handling (the spike's packing, ported to this module's
 * sparse-variation-lane, 64-bit-histogram Slot layout —
 * see the module doc for what changed and why).
 *
 * Throws `RangeError` if `transforms.length` exceeds `MAX_TRANSFORMS` — same
 * check and message shape as `prepareChaosGame`.
 *
 * **Geometric expansion** mirrors `prepareChaosGame` exactly: `order =
 * effectiveSymmetryOrder(symmetry.order, baseTransformCount)`, then slot `k *
 * baseTransformCount + i` (copy-major: every copy's base maps together, copy
 * 0 first) holds base map `i`'s affine and its OWN variation list (each copy
 * re-derives the same base transform independently, rather than sharing one
 * packed instance — a deliberate, harmless redundancy that mirrors
 * `prepareChaosGame` sharing one composed affine/variation BY REFERENCE
 * across copies), plus copy `k`'s post-rotation: `null`/zeroed for `k = 0`,
 * `rotationMatrixXYZ` in `symmetry.plane` by `2π·k / order` otherwise (see
 * {@link symmetryPostRotation}) — `hasPost` is set only in the latter case.
 *
 * **Weights**: slot `s`'s weight is `transforms[s % baseTransformCount]
 * .weight ?? 1` (every copy of a base map shares its weight), `cumWeight` is
 * the running sum, and `weighted` uses the same
 * `some(weight !== 1) && totalWeight > 0 && Number.isFinite(totalWeight)`
 * test as `prepareChaosGame`. Every ROTATED copy is further scaled by
 * `symmetry.blend` clamped to [0, 1], through the ONE shared
 * `expandedSlotWeights` the CPU oracle builds its table with. `blend`
 * reaches a flame session only on a continuous-motion leg's interpolated
 * sample (the worker's `setSystem`), where a kaleidoscope change crossfades
 * exactly as the Points morph does; absent, the table is the plain base
 * weights.
 *
 * **Color slots**: every slot also carries the flam3 pair the
 * kernel's structural walk blends with — `colorIndex` (the transform's own, or
 * `derivedColorIndex(i, baseTransformCount)`'s even spread) and `colorSpeed`
 * (its own, or `DEFAULT_COLOR_SPEED`). Both are resolved from the BASE map and
 * written into EVERY copy of it, exactly as the weights are, which is what
 * lets the kernel read `slots[idx]` with no `% baseTransformCount` fold —
 * while still coloring each kaleidoscope copy as the map it is a copy of, the
 * property `accumulateFlame` gets from indexing its own tables by `baseIdx`.
 * The final-lens slot is never picked, so its pair stays at the
 * `ArrayBuffer`'s zero default.
 *
 * **Final transform**: one extra slot at index `transformCount` (never drawn
 * by `pickIndex`, since `params.transformCount` bounds that search) carrying
 * the final transform's affine + variations, with `hasPost` left at 0 (a
 * lens never rotates). Absent ⇒ the slot stays at the `ArrayBuffer`'s zero
 * default and `hasFinal` is `false`.
 *
 * **Colors**: `palette === "legacy"` packs `transformColors(baseTransformCount,
 * colorIndexes)` (one entry per BASE map, `colorMode = 0`) — each map's
 * authored `colorIndex` picks its hue exactly like the CPU legacy
 * path, since the shader only ever indexes this precomputed table, never
 * computes a hue itself; anything else packs the 256-entry
 * `buildPaletteLUT(palette)` gradient (`colorMode = 1`). Either way each
 * channel goes through {@link writeColorEntry}'s fixed-point scale.
 */
export function packGpuSystem(spec: GpuFlameSystemSpec): PackedGpuSystem {
  const { symmetry, palette } = spec;
  const finalTransform = inflateFinal(spec.finalTransform, spec.depthLift);
  // The depth lift's inflate tilt — the CPU preparer's own definition.
  const transforms = inflateTransforms(spec.transforms, spec.depthLift);
  if (transforms.length > MAX_TRANSFORMS) {
    throw new RangeError(
      `IFS supports at most ${MAX_TRANSFORMS} transforms, got ${transforms.length}`,
    );
  }
  // The scheduled-hybrid post-word, through the ONE shared consumption
  // domain (`resolveScheduleDepth`) so the CPU oracle and this packer can
  // never disagree on when a block is live.
  const schedule = spec.schedule ?? null;
  const scheduleDepth = resolveScheduleDepth(schedule);
  const scheduleTransforms =
    scheduleDepth > 0 && schedule ? schedule.transforms : [];
  const scheduleCount = scheduleTransforms.length;

  const baseTransformCount = transforms.length;
  const baseAffines = transforms.map(composeAffine);
  const order = effectiveSymmetryOrder(symmetry.order, baseTransformCount);
  const transformCount = order * baseTransformCount;
  const hasFinal = finalTransform !== null;

  const slots = new ArrayBuffer(
    (transformCount + 1 + scheduleCount) * SLOT_STRIDE_BYTES,
  );
  const slotF32 = new Float32Array(slots);
  const slotU32 = new Uint32Array(slots);

  // Selection weights over the EXPANDED slots (never the final slot, which
  // pickIndex never draws): prepareChaosGame's own table, through the shared
  // expandedSlotWeights — every slot inherits its base map's weight
  // (default 1) and every rotated copy is scaled by symmetry.blend.
  const weights = expandedSlotWeights(transforms, transformCount, symmetry);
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
  // buildChaosSelection over the same expanded `weights` this packer just
  // summed, exactly as prepareChaosGame builds them (null for an
  // all-trivial system, flam3's flam3_check_unity_chaos disabling) —
  // transferred into the kernel's flat storage array rather than
  // recomputed, the escape lane's precedent: the packer ships its oracle's
  // numbers so the two sides cannot disagree.
  const chaos = buildChaosSelection(transforms, weights, baseTransformCount);

  // Flame structural-coloring pair per BASE map, resolved through
  // the SAME two definitions prepareChaosGame resolves the CPU oracle's with,
  // so an absent field cannot mean one thing here and another there. The
  // expansion below writes each base map's pair into every copy of it (see
  // this function's doc).
  const colorIndices = transforms.map(
    (t, i) => t.colorIndex ?? derivedColorIndex(i, baseTransformCount),
  );
  const colorSpeeds = transforms.map(
    (t) => t.colorSpeed ?? DEFAULT_COLOR_SPEED,
  );
  // Plot opacity per BASE map, through the CPU oracle's one definition.
  const plotWeights = transforms.map((t) => resolvePlotWeight(t.opacity));

  // Shape emitters (condensation): chaos-game.ts's prepareEmitters is the
  // ONE definition of which BASE transforms are (samplable) emitters — the
  // unsamplable-spec fallback lives there, so calling it here rather than
  // re-deriving "is this spec samplable" is what keeps this packer and the
  // CPU oracle from ever disagreeing about which slots are one (see
  // writeSlotEmitter's doc). gearBuilder accumulates every gear-shaped
  // part's table for the WHOLE system into ONE buffer (binding 7).
  const emitters = prepareEmitters(transforms);
  const multiPartEmitters =
    emitters !== null &&
    emitters.some(
      (emitter, i) =>
        emitter !== null && (transforms[i].emitter?.parts.length ?? 0) > 1,
    );
  const gearBuilder = createGearTableBuilder();

  // Copy-major expansion: copy 0 (unrotated) first, then copy 1, etc. — see
  // prepareChaosGame's identical loop shape. Each slot's POST stage composes
  // the copy rotation with the base map's own post-affine (`Rot_k ∘ P`, the
  // engine ordering — the kernel applies the block once where the CPU
  // applies `P` then `Rot_k`); a rotation-only slot packs zero translations.
  // EMITTER slots deliberately skip the user post (chaos-game's emitter rule:
  // a condensation set is fixed, the post is part of the warp pipeline the
  // emitter branch replaces — but the copy rotation still bends an emitted
  // point), so their stage is the rotation alone.
  for (let k = 0; k < order; k++) {
    const rot =
      k === 0
        ? null
        : symmetryPostRotation(symmetry.plane, (2 * Math.PI * k) / order);
    for (let i = 0; i < baseTransformCount; i++) {
      const s = k * baseTransformCount + i;
      const base = s * F32_PER_SLOT;
      const affine = baseAffines[i];
      writeSlotRows(slotF32, base, affine.m, affine.t);
      const userPost =
        emitters !== null && emitters[i] !== null ? null : transforms[i].post;
      const stage =
        rot === null
          ? (userPost ?? null)
          : userPost
            ? composeLinearAffine(rot, userPost)
            : { m: rot, t: [0, 0, 0] as const };
      writeSlotPost(slotF32, slotU32, base, stage);
      writeSlotLanes(
        slotF32,
        slotU32,
        base + SLOT_LANE_BLOCK,
        transforms[i].variations,
      );
      slotF32[base + SLOT_CUM_WEIGHT] = cumWeights[s];
      slotF32[base + SLOT_COLOR_INDEX] = colorIndices[i];
      slotF32[base + SLOT_COLOR_SPEED] = colorSpeeds[i];
      // Written only below 1, so an opacity-free slot keeps its zero word.
      if (plotWeights[i] !== 1) {
        slotF32[base + SLOT_PLOT_HIDE] = 1 - plotWeights[i];
      }
      writeSlotEmitter(
        slotF32,
        slotU32,
        base,
        emitters !== null && emitters[i] !== null
          ? transforms[i].emitter
          : undefined,
        gearBuilder,
      );
    }
  }

  // The final-transform lens: one extra slot, never chosen by pickIndex
  // (params.transformCount bounds that search), read only when hasFinal = 1.
  // The lens's own post-affine rides the same post block (hasPost = 1) — the
  // lens's map is affine -> variations -> post exactly like a base map's, so
  // the kernel's applySlot realizes the CPU lens order unchanged. Absent ⇒
  // the slot stays at the `ArrayBuffer`'s zero default — a lens never
  // rotates and (predating posts) never translates either.
  if (finalTransform !== null) {
    const finalBase = transformCount * F32_PER_SLOT;
    const finalAffine = composeAffine(finalTransform);
    writeSlotRows(slotF32, finalBase, finalAffine.m, finalAffine.t);
    writeSlotLanes(
      slotF32,
      slotU32,
      finalBase + SLOT_LANE_BLOCK,
      finalTransform.variations,
    );
    writeSlotPost(slotF32, slotU32, finalBase, finalTransform.post ?? null);
    // The lens's color pair rides the slot's own colorIndex/colorSpeed words
    // (no new offset): resolveFinalColor, so absent stays speed 0, no recolor.
    const finalColor = resolveFinalColor(finalTransform);
    slotF32[finalBase + SLOT_COLOR_INDEX] = finalColor.index;
    slotF32[finalBase + SLOT_COLOR_SPEED] = finalColor.speed;
  }

  // The schedule's B slots, appended after the lens slot: affine rows +
  // cumWeight only (B is affine-only by the document rule — see
  // `HybridSchedule` — so no variation lanes, no post-rotation, no color
  // pair; the zero defaults make `applySlot` on one exactly the plain
  // affine). The weight table is the ONE shared `buildScheduleTable`, so
  // the kernel's weighted schedule draw and the CPU's `pickScheduleIndex`
  // read the same numbers.
  const scheduleTable = buildScheduleTable(scheduleTransforms);
  for (let i = 0; i < scheduleCount; i++) {
    const base = (transformCount + 1 + i) * F32_PER_SLOT;
    const affine = composeAffine(scheduleTransforms[i]);
    writeSlotRows(slotF32, base, affine.m, affine.t);
    slotF32[base + SLOT_CUM_WEIGHT] = scheduleTable.cumulative[i];
  }

  const colors = new ArrayBuffer(COLORS_BYTES);
  const colorsU32 = new Uint32Array(colors);
  const colorMode: 0 | 1 = palette === "legacy" ? 0 : 1;
  if (colorMode === 0) {
    // Named `transformPalette`, not `palette` — the spec's own `palette` is
    // in scope here, and a same-named inner local would be easy to misread
    // even though this legacy branch never touches the outer one. Authored
    // colorIndexes ride the same `transforms` already in scope for
    // the affine/variation packing above — the shader itself never computes
    // a hue; it only indexes this precomputed table, so this one call site
    // is the whole GPU-side fix.
    const transformPalette = transformColors(
      baseTransformCount,
      transforms.map((t) => t.colorIndex),
    );
    for (let i = 0; i < transformPalette.length; i++) {
      const [r, g, b] = transformPalette[i];
      writeColorEntry(colorsU32, i, r, g, b);
    }
  } else {
    const lut = buildPaletteLUT(palette);
    // Only "legacy" (handled above) ever returns null — see palette.ts.
    if (!lut) {
      throw new Error(
        "packGpuSystem: buildPaletteLUT returned null for a non-legacy palette",
      );
    }
    for (let i = 0; i < COLOR_LUT_ENTRIES; i++) {
      writeColorEntry(colorsU32, i, lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]);
    }
  }

  return {
    slots,
    colors,
    transformCount,
    baseTransformCount,
    weighted,
    totalWeight,
    multiPartEmitters,
    colorMode,
    hasFinal,
    scheduleCount,
    scheduleDepth,
    scheduleWeighted: scheduleTable.weighted,
    scheduleTotalWeight: scheduleTable.totalWeight,
    depthZ: resolveDepthLift(spec.depthLift).z,
    chaosRows: chaos
      ? packChaosRowsTable(chaos, transformCount, baseTransformCount)
      : null,
    gearTable: finishGearTableBuilder(gearBuilder),
  };
}

/**
 * Pack `buildChaosSelection`'s prepared tables into the kernel's flat
 * `chaosRows` storage array — TRANSFERRED, never recomputed (the escape
 * lane's precedent: the packer ships its oracle's own numbers so the two
 * sides cannot disagree). Layout, in f32 elements:
 *
 *   [0 .. baseTransformCount)                    per-row totals, by BASE map
 *   [baseTransformCount + i * transformCount + s]  row i's cumulative entry s
 *
 * Rows are `buildChaosSelection`'s own cumulative `Float64Array`s over the
 * EXPANDED slot list, narrowed to f32 by the store (narrowing is monotone,
 * so the kernel's lower-bound search convention stays valid on the narrowed
 * row). A row the oracle recorded in `chaosFallbackRows` stores total 0 —
 * the kernel's `rowTotal > 0.0` test is then exactly `pickIndex`'s
 * degenerate-row decision, transferred rather than re-derived in f32 — with
 * ONE narrowing guard on top: a total whose f32 form is non-finite (an
 * authored-weight overflow past f32 range that the oracle's f64 test cannot
 * see) also stores 0, falling back to the global table — the conservative
 * direction `pickIndex` already takes for a row it cannot trust.
 *
 * Exported for `flame-gpu-4d.ts`: selection has no dimension
 * (`buildChaosSelection`'s own reasoning), so the 4D packer writes its
 * table through this same helper — and for the packing tests, which pin
 * the transfer against the oracle's arrays on a fixture.
 */
export function packChaosRowsTable(
  selection: ChaosSelection,
  transformCount: number,
  baseTransformCount: number,
): ArrayBuffer {
  const buf = new ArrayBuffer(
    (baseTransformCount + baseTransformCount * transformCount) * 4,
  );
  const f32 = new Float32Array(buf);
  const fallback = new Set(selection.chaosFallbackRows);
  for (let i = 0; i < baseTransformCount; i++) {
    const total = selection.chaosRowTotals[i];
    f32[i] =
      !fallback.has(i) && Number.isFinite(Math.fround(total)) ? total : 0;
    const row = selection.chaosRows[i];
    const rowBase = baseTransformCount + i * transformCount;
    for (let s = 0; s < transformCount; s++) {
      f32[rowBase + s] = row[s];
    }
  }
  return buf;
}

/**
 * One chain's seed draw, in the EXACT order {@link packGpuChains} documents
 * — factored out so that order is stated exactly once: `pos.xyz` from
 * `rng() - 0.5` each (`accumulateFlame`'s fresh-orbit convention), the color
 * coordinate set to `0.5` directly (flam3's initial midpoint —
 * `FlameHistogram`'s own default — with no draw), then one uniform 32-bit
 * draw for the kernel's own per-chain PCG32 seed, then one more forced odd
 * (`(draw << 1) | 1`, PCG's stream-selector convention) for the chain's
 * private LCG increment — distinct streams, not phase shifts of one shared
 * cycle.
 */
function writeChainSeed(
  f32: Float32Array,
  u32: Uint32Array,
  base: number,
  rng: Rng,
): void {
  f32[base + CHAIN_POS] = rng() - 0.5;
  f32[base + CHAIN_POS + 1] = rng() - 0.5;
  f32[base + CHAIN_POS + 2] = rng() - 0.5;
  f32[base + CHAIN_POS + 3] = 0.5;
  u32[base + CHAIN_AUX_X] = Math.floor(rng() * 0x100000000) >>> 0;
  u32[base + CHAIN_AUX_INC] =
    ((Math.floor(rng() * 0x100000000) << 1) | 1) >>> 0;
}

/**
 * Seed `numChains` independent GPU orbits from `mulberry32(seed)` — the
 * multi-chain counterpart to `accumulateFlame`'s single fresh-start orbit.
 * Every chain continues the SAME `rng` instance in sequence (see
 * {@link writeChainSeed} for the exact per-chain draw order), so the whole
 * buffer is one deterministic sequence — reproducible in tests with no GPU
 * involved — rather than `numChains` independently-seeded (and therefore
 * correlated) streams.
 * On the GPU side each chain also carries its own odd PCG increment, so
 * distinct chains advance distinct full-period streams.
 */
export function packGpuChains(numChains: number, seed: number): ArrayBuffer {
  const rng = mulberry32(seed);
  const buf = new ArrayBuffer(numChains * CHAIN_STRIDE_BYTES);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  for (let c = 0; c < numChains; c++) {
    writeChainSeed(f32, u32, c * F32_PER_CHAIN, rng);
  }
  return buf;
}

/** The GPU packer's structural view of `flame.ts`'s balloon-echo option.
 * Kept as a plain data interface so the browser driver can pass the CPU
 * option through without adapting it or duplicating any semantics. */
export interface GpuFlameBalloonEchoFields {
  balloon: Balloon;
  tint: Vec3;
  tintStrength: number;
  weight: number;
}

/**
 * {@link packGpuParams}'s input: plain scalar fields for every Params
 * uniform the kernel reads once per dispatch (see the byte-layout doc
 * comment above). `projection`/`width`/`height` are the same camera/target
 * arguments `accumulateFlame` takes; the rest come straight out of a
 * {@link PackedGpuSystem} plus the caller's chain-count/dispatch choices.
 */
export interface GpuParamsFields {
  projection: Mat4;
  width: number;
  height: number;
  transformCount: number;
  baseTransformCount: number;
  itersPerInvocation: number;
  colorMode: 0 | 1;
  weighted: boolean;
  hasFinal: boolean;
  totalWeight: number;
  numChains: number;
  /** Omitted is the byte-identical one-splat path. Tint affects only the
   * optional second splat; the primary color table is never rewritten. */
  echo?: GpuFlameBalloonEchoFields;
  /** Whether binding 5 carries an independent echo-only LUT. */
  echoPalette: boolean;
  /** The scheduled-hybrid post-word's scalar four, straight off
   * {@link PackedGpuSystem} — count/depth 0 (the packed default for a
   * schedule-less spec) is the byte-identical no-post-word path. */
  scheduleCount: number;
  scheduleDepth: number;
  scheduleWeighted: boolean;
  scheduleTotalWeight: number;
  /** Whether the packed system carries chi rows
   * (`PackedGpuSystem.chaosRows !== null`) — gates the kernel's whole chi
   * path. False is the byte-identical pre-chi params block (the flag's
   * word sits in what was trailing pad). */
  chaosEnabled: boolean;
  /** The depth lift's z amount ({@link PackedGpuSystem.depthZ}). Omitted or
   * 0 is the byte-identical params block: the word was trailing pad. */
  depthZ?: number;
}

/**
 * Pack the Params uniform buffer ({@link PARAMS_BYTES} long) — every field at
 * the byte offset the layout doc comment above documents. `projX`/`projY`
 * come from `projection[0..7]` and `projW` from `projection[12..15]`; row 2
 * (clip Z, `projection[8..11]`) is never read — exactly like
 * `accumulateFlame` (the histogram accumulates density, it doesn't
 * depth-sort).
 *
 * There is deliberately no `colorDenom` here any more: the gradient
 * slot a base map maps to is no longer a uniform-wide `i / (n - 1)` division
 * the kernel redoes per iteration, but a per-slot value {@link packGpuSystem}
 * resolves — so the uniform lost the field rather than carrying a value with
 * no reader. `baseTransformCount` stays: the legacy per-transform palette path
 * still folds the picked slot back onto its base map with it.
 */
export function packGpuParams(fields: GpuParamsFields): ArrayBuffer {
  const buf = new ArrayBuffer(PARAMS_BYTES);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const { projection } = fields;
  for (let i = 0; i < 4; i++) {
    f32[PARAMS_PROJ_X + i] = projection[i];
    f32[PARAMS_PROJ_Y + i] = projection[4 + i];
    f32[PARAMS_PROJ_W + i] = projection[12 + i];
  }
  u32[PARAMS_WIDTH] = fields.width;
  u32[PARAMS_HEIGHT] = fields.height;
  u32[PARAMS_TRANSFORM_COUNT] = fields.transformCount;
  u32[PARAMS_BASE_TRANSFORM_COUNT] = fields.baseTransformCount;
  u32[PARAMS_ITERS_PER_INVOCATION] = fields.itersPerInvocation;
  u32[PARAMS_COLOR_MODE] = fields.colorMode;
  u32[PARAMS_WEIGHTED] = fields.weighted ? 1 : 0;
  u32[PARAMS_HAS_FINAL] = fields.hasFinal ? 1 : 0;
  f32[PARAMS_TOTAL_WEIGHT] = fields.totalWeight;
  u32[PARAMS_NUM_CHAINS] = fields.numChains;
  u32[PARAMS_ECHO_PALETTE_ENABLED] = fields.echoPalette ? 1 : 0;
  u32[PARAMS_SCHEDULE_COUNT] = fields.scheduleCount;
  u32[PARAMS_SCHEDULE_DEPTH] = fields.scheduleDepth;
  u32[PARAMS_SCHEDULE_WEIGHTED] = fields.scheduleWeighted ? 1 : 0;
  f32[PARAMS_SCHEDULE_TOTAL_WEIGHT] = fields.scheduleTotalWeight;
  u32[PARAMS_CHAOS_ENABLED] = fields.chaosEnabled ? 1 : 0;
  // Runtime rather than WGSL-const so software compilers keep the bounded
  // multipart overlap correction as one loop body instead of unrolling 64.
  u32[PARAMS_EMITTER_OVERLAP_ATTEMPTS] = EMITTER_OVERLAP_ATTEMPTS;
  f32[PARAMS_DEPTH_Z] = fields.depthZ ?? 0;
  const echo = fields.echo;
  if (echo) {
    f32[PARAMS_ECHO_WEIGHT] = echo.weight;
    f32[PARAMS_ECHO_RHO] = echo.balloon.rho;
    f32[PARAMS_ECHO_CENTER_R2] = echo.balloon.center[0];
    f32[PARAMS_ECHO_CENTER_R2 + 1] = echo.balloon.center[1];
    f32[PARAMS_ECHO_CENTER_R2 + 2] = echo.balloon.center[2];
    f32[PARAMS_ECHO_CENTER_R2 + 3] = echo.balloon.R * echo.balloon.R;
    f32[PARAMS_ECHO_TINT_STRENGTH] = echo.tint[0];
    f32[PARAMS_ECHO_TINT_STRENGTH + 1] = echo.tint[1];
    f32[PARAMS_ECHO_TINT_STRENGTH + 2] = echo.tint[2];
    f32[PARAMS_ECHO_TINT_STRENGTH + 3] = echo.tintStrength;
  }
  return buf;
}

/**
 * {@link planGpuDispatches}'s result: the dispatch geometry plus the total
 * iteration count it actually retires (see that function's doc for why this
 * can exceed the request).
 */
export interface GpuDispatchPlan {
  itersPerInvocation: number;
  dispatches: number;
  iterations: number;
}

/**
 * Turn "advance about `requestedIterations` more iterations" into concrete
 * dispatch geometry: every invocation runs `itersPerInvocation` steps of
 * EVERY chain, so one `dispatchWorkgroups` call retires `numChains *
 * itersPerInvocation` iterations, and `dispatches` such calls retire
 * `iterations = numChains * itersPerInvocation * dispatches` in total.
 *
 * Contract:
 * - `iterations >= requestedIterations` always — a budget is a MINIMUM, so
 *   this never under-runs it.
 * - `itersPerInvocation` is always in `[1, maxItersPerInvocation]`.
 * - When the request fits in a single dispatch at the driver's own per-
 *   invocation cap (`requestedIterations <= numChains *
 *   maxItersPerInvocation`), this uses exactly one dispatch, with
 *   `itersPerInvocation = ceil(requestedIterations / numChains)` — the
 *   smallest per-invocation count that still covers the request in one
 *   dispatch. The overshoot (`iterations - requestedIterations`) is then
 *   strictly less than `numChains` (the standard `ceil` bound) — at most a
 *   fraction of one extra iteration per chain.
 * - Otherwise (the request needs more than one dispatch even at
 *   `maxItersPerInvocation`), `itersPerInvocation = maxItersPerInvocation`
 *   and `dispatches = ceil(requestedIterations / (numChains *
 *   maxItersPerInvocation))` — the fewest dispatches that cover the request
 *   at the widest per-invocation stride.
 * - `requestedIterations <= 0` degrades to the smallest possible unit of
 *   work — `itersPerInvocation = 1`, `dispatches = 1` — rather than a zero-
 *   or negative-sized dispatch.
 */
export function planGpuDispatches(
  requestedIterations: number,
  numChains: number,
  maxItersPerInvocation: number,
): GpuDispatchPlan {
  if (requestedIterations <= 0) {
    return { itersPerInvocation: 1, dispatches: 1, iterations: numChains };
  }
  const singleDispatchCapacity = numChains * maxItersPerInvocation;
  if (requestedIterations <= singleDispatchCapacity) {
    const itersPerInvocation = Math.ceil(requestedIterations / numChains);
    return {
      itersPerInvocation,
      dispatches: 1,
      iterations: numChains * itersPerInvocation,
    };
  }
  const dispatches = Math.ceil(requestedIterations / singleDispatchCapacity);
  return {
    itersPerInvocation: maxItersPerInvocation,
    dispatches,
    iterations: numChains * maxItersPerInvocation * dispatches,
  };
}

/**
 * Combine an emulated-u64 (lo, hi) word pair into a JS number — the inverse
 * of the kernel's `addU64`. Values through 2^53 are exact; a deliberately
 * adversarial maximum-export tiled render can exceed that while remaining
 * finite with negligible Float64 relative error at that scale.
 */
function combineU64(lo: number, hi: number): number {
  return lo + hi * 2 ** 32;
}

/**
 * Convert a GPU readback of the `hist` storage buffer into a
 * {@link FlameHistogram} — the inverse of the kernel's fixed-point/
 * emulated-u64 accumulation (see the byte-layout doc comment's `hist` entry
 * and the kernel's `addU64`). `words` must be exactly `width * height *
 * HIST_U32_PER_BUCKET` long; throws `RangeError` (naming both the actual and
 * expected length) otherwise.
 *
 * Per bucket: `hits` divides by {@link WEIGHT_FIXED_POINT_SCALE}, and each
 * `sumRGB` channel divides by that scale times
 * {@link COLOR_FIXED_POINT_SCALE}. This is the exact inverse of the kernel's
 * weighted deposit; a normal one-splat hit carries exactly 256 and therefore
 * converts to the same integer hit/color values as before the echo existed.
 * `maxHits` and {@link FlameHistogram.hitMass} are both recomputed as the
 * max/sum over every converted bucket in this one pass, exactly like a fresh
 * CPU histogram's own bookkeeping — the mass especially, since
 * `tonemapFlame`'s normalizer is the MEAN deposited density and must be the
 * exact sum of the converted `hits` array.
 *
 * Pass `out` to convert into an existing histogram instead of allocating —
 * the same contract as `downsampleFlame`'s `out`: dimensions must match (or
 * `RangeError`), and every bucket is unconditionally overwritten, so a dirty
 * reuse reads identically to a fresh allocation. Omit it to allocate a fresh
 * one via `createFlameHistogram`.
 *
 * Like `viewFlameHistogram`'s wrapped histograms, the result's `orbit` /
 * `orbitColor` are meaningless filler — a GPU accumulation has no single CPU
 * orbit to resume (many independent chains, not one orbit; see the module
 * doc), so nothing should ever read them. They are left at whatever
 * `createFlameHistogram` defaults to, or a reused `out`'s stale value.
 */
export function convertGpuHistogram(
  words: Uint32Array,
  width: number,
  height: number,
  out?: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * HIST_U32_PER_BUCKET;
  if (words.length !== expectedLength) {
    throw new RangeError(
      `convertGpuHistogram: expected ${expectedLength} words for ${width}x${height} at ${HIST_U32_PER_BUCKET} words/bucket, got ${words.length}`,
    );
  }
  if (out && (out.width !== width || out.height !== height)) {
    throw new RangeError(
      `convertGpuHistogram: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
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

// ---------------------------------------------------------------------------
// Progressive display downsample: a two-pass separable Gaussian
// compute filter that mirrors `flame-downsample.ts`'s `downsampleFlame` in structure,
// not just in spirit — see that function's doc for the CPU algorithm this
// restates. Moves the PROGRESSIVE (not-yet-finished) redisplay's downsample
// onto the GPU, over the RESIDENT histogram buffer, so a redisplay tick
// reads back only a display-resolution f32 histogram (ss^2 * 2x smaller than
// today's full-histogram-then-CPU-downsample readback) instead of the whole
// accumulation buffer. The finished frame keeps the full readback + CPU
// `adaptiveDownsampleFlame` path untouched (a per-cell-adaptive radius has no
// separable two-pass equivalent — see that function's own doc for why).
//
// SEPARABILITY: `downsampleFlame`'s 2-D Gaussian gather looks inseparable at
// first glance (a fixed radius PER AXIS, summed over a rectangular footprint
// with edge clipping) — but the edge clipping is itself rectangular (an
// output cell's surviving source taps are exactly "sx in bounds" AND "sy in
// bounds", independently per axis), so the 2-D weight sum factors EXACTLY as
// (sum of in-bounds kernelY values) * (sum of in-bounds kernelX values). That
// means the two-pass version below (an X pass, pooling each row's columns
// into an `intermediate` buffer, then a Y pass, pooling `intermediate`'s rows
// into the final `display` buffer, dividing by the precomputed column/row
// weight sums) computes the exact same normalized result as the one-pass CPU
// gather, not an approximation of it (modulo f32 vs f64 rounding — see the
// precision note below).
//
// f32 vs the CPU oracle's f64: taps, kernel weights, and weight-sum
// reciprocals are all f32 here (the CPU accumulation histogram stays
// emulated-u64 exact; only the DOWNSAMPLE arithmetic narrows to f32). This
// gives ~1e-6 relative error against `downsampleFlame` — invisible under the
// log-density tonemap, and pinned within tolerance by the agreement harness
// (`src/app/gpu-bench/`, whose display-downsample leg compares
// `snapshotDisplay` against `downsampleFlame` fed the SAME resident
// histogram, so tight tolerances are valid there).

/**
 * Restates `flame-downsample.ts`'s private (unexported) `MIN_FILTER_SIGMA` — the
 * downsample kernel's sigma floor, in output pixels, for a `filterRadius` of
 * 0 or smaller. Not imported because that module must not change to add an
 * export just for this (see this module's own doc for the broader "restated,
 * not imported" pattern — `symmetryPostRotation` does the same for
 * `chaos-game.ts`'s private `symmetryRotation`); kept in sync by hand, and by
 * the agreement harness's downsample part, which would show a kernel-shape
 * mismatch against `downsampleFlame` if the two ever drifted.
 */
const MIN_FILTER_SIGMA = 1e-3;

/** Workgroup size (both dimensions) for {@link FLAME_GPU_DOWNSAMPLE_WGSL}'s
 * two entry points — 2D, not 1D, because a 1D dispatch's single-dimension
 * workgroup count can overflow `maxComputeWorkgroupsPerDimension` at 4K *
 * 3x-supersample accumulation sizes; 16x16 keeps both dispatch dimensions an
 * order of magnitude under that ceiling at every accumulation size this app
 * permits. */
export const DOWNSAMPLE_WORKGROUP_SIZE = 16;

/**
 * Byte layout of the downsample uniform (DownsampleParams, {@link
 * DOWNSAMPLE_PARAMS_BYTES} = 40) — every field a plain u32 (no vec4s, so no
 * 16-byte-alignment padding is needed; see {@link packGpuDownsample}):
 *   0 srcW | 4 srcH | 8 outW | 12 outH | 16 scaleX | 20 scaleY
 *   24 radiusX | 28 radiusY | 32 kernelYOffset | 36 colWeightSumOffset
 *
 * `kernelYOffset`/`colWeightSumOffset` index into the packed `weights` array
 * {@link packGpuDownsample} returns (element offsets, not bytes) —
 * `rowWeightSumOffset` is not itself stored; the kernel derives it as
 * `colWeightSumOffset + outW` (both already in hand), one add instead of a
 * fourth stored offset.
 */
export const DOWNSAMPLE_PARAMS_BYTES = 40;

const DP_SRC_W = 0;
const DP_SRC_H = 1;
const DP_OUT_W = 2;
const DP_OUT_H = 3;
const DP_SCALE_X = 4;
const DP_SCALE_Y = 5;
const DP_RADIUS_X = 6;
const DP_RADIUS_Y = 7;
const DP_KERNEL_Y_OFFSET = 8;
const DP_COL_WEIGHT_SUM_OFFSET = 9;

export const FLAME_GPU_DOWNSAMPLE_WGSL = /* wgsl */ `
struct DownsampleParams {
  srcW: u32,
  srcH: u32,
  outW: u32,
  outH: u32,
  scaleX: u32,
  scaleY: u32,
  radiusX: u32,
  radiusY: u32,
  kernelYOffset: u32,
  colWeightSumOffset: u32,
}

@group(0) @binding(0) var<uniform> dparams: DownsampleParams;
@group(0) @binding(1) var<storage, read> srcHist: array<u32>;
@group(0) @binding(2) var<storage, read> dweights: array<f32>;
@group(0) @binding(3) var<storage, read_write> intermediate: array<f32>;
@group(0) @binding(4) var<storage, read_write> displayHist: array<f32>;

// u64 (lo, hi) -> f32 — the same combination convertGpuHistogram does in JS
// (combineU64), narrowed to f32 for the downsample's own arithmetic (see the
// module doc's precision note). Color channels additionally scale by
// COLOR_FIXED_POINT_SCALE's reciprocal at the SAME point convertGpuHistogram
// divides, so the two pipelines (readback-then-CPU-downsample vs this
// resident-buffer path) agree modulo f32 rounding.
fn u64ToF32(lo: u32, hi: u32) -> f32 {
  return f32(hi) * 4294967296.0 + f32(lo);
}

// Pass 1: pool each output COLUMN's contributing source columns, for every
// SOURCE row — one invocation per (ox, sy). Unnormalized (see the module
// doc's separability paragraph): the column weight sum is divided out in
// pass 2, once per output cell instead of once per source tap here.
@compute @workgroup_size(${DOWNSAMPLE_WORKGROUP_SIZE}, ${DOWNSAMPLE_WORKGROUP_SIZE})
fn downsampleX(@builtin(global_invocation_id) gid: vec3u) {
  let ox = gid.x;
  let sy = gid.y;
  if (ox >= dparams.outW || sy >= dparams.srcH) {
    return;
  }
  let baseX = i32(ox * dparams.scaleX);
  let radiusX = i32(dparams.radiusX);
  var hits: f32 = 0.0;
  var r: f32 = 0.0;
  var g: f32 = 0.0;
  var b: f32 = 0.0;
  let rowBase = sy * dparams.srcW;
  for (var i = -radiusX; i <= radiusX; i++) {
    let sx = baseX + i;
    if (sx < 0 || sx >= i32(dparams.srcW)) {
      continue;
    }
    let weight = dweights[u32(i + radiusX)];
    let bucket = (rowBase + u32(sx)) * 8u;
    hits += weight * u64ToF32(srcHist[bucket], srcHist[bucket + 1u]);
    r += weight * u64ToF32(srcHist[bucket + 2u], srcHist[bucket + 3u]) * (1.0 / 256.0);
    g += weight * u64ToF32(srcHist[bucket + 4u], srcHist[bucket + 5u]) * (1.0 / 256.0);
    b += weight * u64ToF32(srcHist[bucket + 6u], srcHist[bucket + 7u]) * (1.0 / 256.0);
  }
  let o = (sy * dparams.outW + ox) * 4u;
  intermediate[o] = hits;
  intermediate[o + 1u] = r;
  intermediate[o + 2u] = g;
  intermediate[o + 3u] = b;
}

// Pass 2: pool each output ROW's contributing intermediate rows, for every
// OUTPUT column — one invocation per (ox, oy) — and normalize by the
// precomputed column/row weight-sum reciprocals (see packGpuDownsample's
// doc). The CPU oracle's weightSum === 0 defensive branch has no
// counterpart here: it is unreachable (the center tap, i = j = 0, is always
// in-bounds, since baseX/baseY are themselves in-bounds source coordinates),
// so colWeightSum[ox] and rowWeightSum[oy] are always strictly positive —
// see downsampleFlame's own comment making the same argument.
@compute @workgroup_size(${DOWNSAMPLE_WORKGROUP_SIZE}, ${DOWNSAMPLE_WORKGROUP_SIZE})
fn downsampleY(@builtin(global_invocation_id) gid: vec3u) {
  let ox = gid.x;
  let oy = gid.y;
  if (ox >= dparams.outW || oy >= dparams.outH) {
    return;
  }
  let baseY = i32(oy * dparams.scaleY);
  let radiusY = i32(dparams.radiusY);
  var hits: f32 = 0.0;
  var r: f32 = 0.0;
  var g: f32 = 0.0;
  var b: f32 = 0.0;
  for (var j = -radiusY; j <= radiusY; j++) {
    let sy = baseY + j;
    if (sy < 0 || sy >= i32(dparams.srcH)) {
      continue;
    }
    let weight = dweights[dparams.kernelYOffset + u32(j + radiusY)];
    let o = (u32(sy) * dparams.outW + ox) * 4u;
    hits += weight * intermediate[o];
    r += weight * intermediate[o + 1u];
    g += weight * intermediate[o + 2u];
    b += weight * intermediate[o + 3u];
  }
  let norm = dweights[dparams.colWeightSumOffset + ox] *
    dweights[dparams.colWeightSumOffset + dparams.outW + oy];
  let o = (oy * dparams.outW + ox) * 4u;
  displayHist[o] = hits * norm;
  displayHist[o + 1u] = r * norm;
  displayHist[o + 2u] = g * norm;
  displayHist[o + 3u] = b * norm;
}
`;

/**
 * {@link packGpuDownsample}'s result: the uniform bytes plus the packed
 * kernel/weight-sum-reciprocal table {@link FLAME_GPU_DOWNSAMPLE_WGSL}'s two
 * passes read.
 */
export interface PackedGpuDownsample {
  /** {@link DOWNSAMPLE_PARAMS_BYTES}-byte uniform buffer contents. */
  params: ArrayBuffer;
  /**
   * kernelX, kernelY, colWeightSum⁻¹[outW], rowWeightSum⁻¹[outH], packed
   * back to back in that order (offsets: kernelX at 0; the rest at the
   * `params` buffer's `kernelYOffset`/`colWeightSumOffset` fields, with
   * rowWeightSum⁻¹ immediately following colWeightSum⁻¹ at
   * `colWeightSumOffset + outW`).
   */
  weights: Float32Array<ArrayBuffer>;
}

/**
 * Pack the uniform + weight table for the two-pass separable GPU downsample
 * — the exact kernel `downsampleFlame` (`flame-downsample.ts`)
 * computes, restated as two 1-D passes (see {@link FLAME_GPU_DOWNSAMPLE_WGSL}'s
 * doc for why that restatement is exact, not approximate). `srcW`/`srcH` are
 * the ACCUMULATION resolution (display size x effective supersample);
 * `outW`/`outH` the DISPLAY resolution; both ratios (`scaleX`/`scaleY`) must
 * be exact positive integers — `downsampleFlame`'s own contract (see its
 * `RangeError` guard) — unchecked here since every caller already satisfies
 * it via the accumulator's own `width * supersample` sizing.
 *
 * Kernel derivation mirrors the CPU oracle field for field: `phase = 0.5 *
 * (scale - 1)`, `sigma = max(filterRadius, MIN_FILTER_SIGMA) * scale`,
 * `radius = max(1, ceil(3 * sigma))`, `kernel[k + radius] = exp(-(k - phase)^2
 * / (2 * sigma^2))` for `k` in `[-radius, radius]` — computed with the same
 * `Math.exp` calls the oracle uses, so the only divergence from
 * `downsampleFlame` is the f32 narrowing this table (and the WGSL side
 * reading it) both apply (see the module doc's precision note).
 *
 * `colWeightSum[ox]`/`rowWeightSum[oy]` are the per-column/per-row sums of
 * in-bounds kernel weights (the separability factorization — see the module
 * doc) — accumulated in a plain (f64) JS number, then stored as the
 * RECIPROCAL in f32, so `downsampleY` multiplies instead of dividing per
 * output cell. Every output column/row has at least one in-bounds tap (the
 * center, `i = j = 0`, since `ox * scaleX`/`oy * scaleY` are themselves
 * in-bounds source coordinates), so both sums are always strictly positive —
 * no divide-by-zero guard needed, unlike `downsampleFlame`'s own (defensive,
 * practically unreachable) `weightSum > 0` branch.
 */
export function packGpuDownsample(
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  filterRadius: number,
): PackedGpuDownsample {
  const scaleX = srcW / outW;
  const scaleY = srcH / outH;
  const phaseX = 0.5 * (scaleX - 1);
  const phaseY = 0.5 * (scaleY - 1);
  const sigmaX = Math.max(filterRadius, MIN_FILTER_SIGMA) * scaleX;
  const sigmaY = Math.max(filterRadius, MIN_FILTER_SIGMA) * scaleY;
  const radiusX = Math.max(1, Math.ceil(sigmaX * 3));
  const radiusY = Math.max(1, Math.ceil(sigmaY * 3));

  const kernelXLength = 2 * radiusX + 1;
  const kernelYLength = 2 * radiusY + 1;
  const kernelYOffset = kernelXLength;
  const colWeightSumOffset = kernelYOffset + kernelYLength;
  const rowWeightSumOffset = colWeightSumOffset + outW;
  const weights = new Float32Array(rowWeightSumOffset + outH);

  for (let k = -radiusX; k <= radiusX; k++) {
    const d = k - phaseX;
    weights[k + radiusX] = Math.exp(-(d * d) / (2 * sigmaX * sigmaX));
  }
  for (let k = -radiusY; k <= radiusY; k++) {
    const d = k - phaseY;
    weights[kernelYOffset + k + radiusY] = Math.exp(
      -(d * d) / (2 * sigmaY * sigmaY),
    );
  }

  for (let ox = 0; ox < outW; ox++) {
    const baseX = ox * scaleX;
    let sum = 0;
    for (let i = -radiusX; i <= radiusX; i++) {
      const sx = baseX + i;
      if (sx < 0 || sx >= srcW) continue;
      sum += weights[i + radiusX];
    }
    weights[colWeightSumOffset + ox] = 1 / sum;
  }
  for (let oy = 0; oy < outH; oy++) {
    const baseY = oy * scaleY;
    let sum = 0;
    for (let j = -radiusY; j <= radiusY; j++) {
      const sy = baseY + j;
      if (sy < 0 || sy >= srcH) continue;
      sum += weights[kernelYOffset + j + radiusY];
    }
    weights[rowWeightSumOffset + oy] = 1 / sum;
  }

  const params = new ArrayBuffer(DOWNSAMPLE_PARAMS_BYTES);
  const u32 = new Uint32Array(params);
  u32[DP_SRC_W] = srcW;
  u32[DP_SRC_H] = srcH;
  u32[DP_OUT_W] = outW;
  u32[DP_OUT_H] = outH;
  u32[DP_SCALE_X] = scaleX;
  u32[DP_SCALE_Y] = scaleY;
  u32[DP_RADIUS_X] = radiusX;
  u32[DP_RADIUS_Y] = radiusY;
  u32[DP_KERNEL_Y_OFFSET] = kernelYOffset;
  u32[DP_COL_WEIGHT_SUM_OFFSET] = colWeightSumOffset;

  return { params, weights };
}

/**
 * Convert a {@link FLAME_GPU_DOWNSAMPLE_WGSL} `displayHist` readback —
 * interleaved f32 `[hits, r, g, b]` per bucket, ALREADY normalized (unlike
 * {@link convertGpuHistogram}'s emulated-u64 accumulation buckets) — into an
 * existing {@link FlameHistogram}. `out` is mandatory (not optional): unlike
 * `convertGpuHistogram`, every caller already owns a specific display-slot
 * histogram to reuse (the GPU downsample's whole point is never allocating
 * a fresh one per redisplay tick) — see `flame-accum-backend.ts`'s
 * `FlameAccumBackend.snapshotDisplay` doc. Every bucket is unconditionally
 * overwritten (the same dirty-reuse contract as `convertGpuHistogram`'s
 * `out`), and `maxHits`/`hitMass` are recomputed as the max/sum over every
 * converted bucket in this pass — the mass being the tone-map's normalizer,
 * summed from the output exactly like `downsampleFlame`'s.
 *
 * Throws `RangeError` (naming both the actual and expected length/dims) on a
 * `data` length mismatch or an `out` dimension mismatch — same shape as
 * `convertGpuHistogram`'s own checks.
 */
export function convertGpuDisplayHistogram(
  data: Float32Array,
  width: number,
  height: number,
  out: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * 4;
  if (data.length !== expectedLength) {
    throw new RangeError(
      `convertGpuDisplayHistogram: expected ${expectedLength} floats for ${width}x${height} at 4 floats/bucket, got ${data.length}`,
    );
  }
  if (out.width !== width || out.height !== height) {
    throw new RangeError(
      `convertGpuDisplayHistogram: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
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

// ---------------------------------------------------------------------------
// Finished-frame adaptive density-estimate gather
// ---------------------------------------------------------------------------
//
// The GPU port of `flame-adaptive.ts`'s `adaptiveDownsampleFlame` /
// `createAdaptiveDownsampleJob`, run over the resident emulated-u64
// histogram exactly as the progressive display downsample above is. The CPU
// job remains the oracle and the fallback (see `flame-accum-backend.ts`'s
// `FlameAccumBackend.adaptiveDisplay`); this kernel computes the same sum in
// f32.
//
// The division of labor is deliberate and is the whole port's shape:
//
// - The CPU job SCATTERS (each source spreads with its own class's kernel);
//   this kernel GATHERS the identical sum, because WGSL has no f32 atomics:
//   each output cell visits every source within the WIDEST class's reach
//   (`maxRadiusX`/`maxRadiusY`) and weights each by THAT SOURCE's class —
//   box-summed kernel at the source-minus-block offset, times the source's
//   edge renormalization. A source whose own kernel does not reach the cell
//   contributes zero. There is no per-destination normalization: mass is
//   conserved per source, as in flam3.
// - The per-cell CLASS MAPPING is `flame-adaptive.ts`'s `adaptiveClassMap`, run on the
//   CPU and uploaded (`classOf`). A quantized width-class boundary is a
//   DISCONTINUITY, so it must never be picked from f32 GPU counts. With the
//   map uploaded, only the per-tap arithmetic below is f32.
// - The OCCUPIED-FOOTPRINT CLIP is NOT optional: the gather walks the
//   cell-resolution occupied bitmap inside the occupied-tile bounding box of
//   its footprint, reduced on the device from the uploaded bitmap by
//   {@link FLAME_GPU_ADAPTIVE_WGSL}'s occupancy prepass (the first three
//   entry points). Empty sources add exactly zero, so the clip changes cost,
//   never the sum.
//
// The resident source is the same `array<u32>` emulated-u64 x256 histogram
// the display downsample reads, and the output is the same interleaved f32
// `[hits, r, g, b]` display bucket the display staging readback converts —
// so ONE kernel and ONE packer pair serve 3D and 4D, whose dimension-named
// converters (`convertGpuDisplayHistogram` / `convertGpuDisplayHistogram4`)
// already divide the weight factor out of that layout.

/** Workgroup size (both dimensions) for the adaptive gather and the tile
 * occupancy mark pass — the display downsample's 16x16 rationale verbatim:
 * a 1-D dispatch's workgroup count can overflow
 * `maxComputeWorkgroupsPerDimension` at 4K accumulation sizes. */
export const ADAPTIVE_WORKGROUP_SIZE = 16;

/** Workgroup size for the two serial tile-SAT scan passes (1-D, one
 * invocation per tile row/column) — wide enough to cover the tallest tile
 * grid in one dispatch. */
export const ADAPTIVE_SCAN_WORKGROUP_SIZE = 256;

/**
 * Byte layout of the adaptive uniform (AdaptiveParams, {@link
 * ADAPTIVE_PARAMS_BYTES} = 64) — all plain u32s, so no vec4 alignment
 * padding:
 *   0 srcW | 4 srcH | 8 outW | 12 outH | 16 scaleX | 20 scaleY
 *   24 srcWords | 28 tileStride | 32 tilesX | 36 tilesY | 40 classCount
 *   44 bandRowStart | 48 bandRows | 52 maxRadiusX | 56 maxRadiusY | 60 pad
 *
 * `bandRowStart`/`bandRows` are the ONLY live words: the driver rewrites
 * them per band (they are adjacent, so one 8-byte `writeBuffer` covers
 * both) while everything else stays as packed. `srcWords` is the occupancy
 * bitmap's u32s per source row, `tileStride` the SAT's u32s per tile row
 * (tilesX + 1, the zero-border convention).
 */
export const ADAPTIVE_PARAMS_BYTES = 64;

const AP_SRC_W = 0;
const AP_SRC_H = 1;
const AP_OUT_W = 2;
const AP_OUT_H = 3;
const AP_SCALE_X = 4;
const AP_SCALE_Y = 5;
const AP_SRC_WORDS = 6;
const AP_TILE_STRIDE = 7;
const AP_TILES_X = 8;
const AP_TILES_Y = 9;
const AP_CLASS_COUNT = 10;
const AP_BAND_ROW_START = 11;
const AP_BAND_ROWS = 12;
const AP_MAX_RADIUS_X = 13;
const AP_MAX_RADIUS_Y = 14;

/** Byte offset of the adjacent `bandRowStart`/`bandRows` pair — one
 * `writeBuffer(new Uint32Array([start, rows]), offset)` per band. */
export const ADAPTIVE_PARAMS_BAND_OFFSET_BYTES = AP_BAND_ROW_START * 4;

/** u32 words per class-table entry (radiusX, radiusY, kernelX/kernelY/
 * normX/normY element offsets). */
export const ADAPTIVE_CLASS_U32S = 6;

/**
 * The adaptive kernel source — THREE entry points over one bind group:
 * `adaptiveMarkTiles` marks tile occupancy from the uploaded bitmap,
 * `adaptiveScanTilesX`/`adaptiveScanTilesY` turn that into the inclusive
 * summed-area table the per-cell bounding-box search reads (issue order
 * within one compute pass makes each dispatch observe the previous one's
 * writes — the display downsample's X/Y pair relies on the same
 * guarantee), and `adaptiveGather` runs the banded row gather.
 *
 * `TILE` is `flame-adaptive.ts`'s {@link OCCUPANCY_TILE} interpolated. The per-tap
 * weight is `flame-adaptive.ts`'s `runAdaptiveScatter` weight read from the other
 * end: `kernelX[sx - baseX + radiusX] * kernelY[...] * normX[sx] *
 * normY[sy]` of the SOURCE's class.
 */
export const FLAME_GPU_ADAPTIVE_WGSL = /* wgsl */ `
const TILE: u32 = ${OCCUPANCY_TILE};

struct AdaptiveParams {
  srcW: u32,
  srcH: u32,
  outW: u32,
  outH: u32,
  scaleX: u32,
  scaleY: u32,
  srcWords: u32,
  tileStride: u32,
  tilesX: u32,
  tilesY: u32,
  classCount: u32,
  bandRowStart: u32,
  bandRows: u32,
  maxRadiusX: u32,
  maxRadiusY: u32,
}

struct AdaptiveClass {
  radiusX: u32,
  radiusY: u32,
  kernelXOffset: u32,
  kernelYOffset: u32,
  normXOffset: u32,
  normYOffset: u32,
}

struct TileBox {
  x0: i32,
  y0: i32,
  x1: i32,
  y1: i32,
}

@group(0) @binding(0) var<uniform> aparams: AdaptiveParams;
@group(0) @binding(1) var<storage, read> srcHist: array<u32>;
@group(0) @binding(2) var<storage, read> classOf: array<u32>;
@group(0) @binding(3) var<storage, read> aclasses: array<AdaptiveClass>;
@group(0) @binding(4) var<storage, read> kernels: array<f32>;
@group(0) @binding(5) var<storage, read> occBits: array<u32>;
@group(0) @binding(6) var<storage, read_write> tileOcc: array<u32>;
@group(0) @binding(7) var<storage, read_write> displayHist: array<f32>;

// Same u64 (lo, hi) -> f32 combination the display downsample does; color
// channels additionally scale by COLOR_FIXED_POINT_SCALE's reciprocal (see
// that kernel's note), and the readback converter removes the remaining
// weight factor from all four channels.
fn u64ToF32(lo: u32, hi: u32) -> f32 {
  return f32(hi) * 4294967296.0 + f32(lo);
}

// Tile occupancy mark: OR the cell bitmap's bits covering each 4x4 tile
// into the SAT's interior region (one offset for the zero border). A tile
// never spans more than two bitmap words per row.
@compute @workgroup_size(${ADAPTIVE_WORKGROUP_SIZE}, ${ADAPTIVE_WORKGROUP_SIZE})
fn adaptiveMarkTiles(@builtin(global_invocation_id) gid: vec3u) {
  let tx = gid.x;
  let ty = gid.y;
  if (tx >= aparams.tilesX || ty >= aparams.tilesY) {
    return;
  }
  var occupied = 0u;
  for (var j = 0u; j < TILE; j++) {
    let sy = ty * TILE + j;
    if (sy >= aparams.srcH) {
      break;
    }
    let rowBase = sy * aparams.srcWords;
    for (var i = 0u; i < TILE; i++) {
      let sx = tx * TILE + i;
      if (sx >= aparams.srcW) {
        break;
      }
      if ((occBits[rowBase + (sx >> 5u)] & (1u << (sx & 31u))) != 0u) {
        occupied = 1u;
      }
    }
  }
  tileOcc[(ty + 1u) * aparams.tileStride + (tx + 1u)] = occupied;
}

// Horizontal scan of the tile occupancy into row-local prefix sums — one
// invocation per tile row, each thread walking its own row serially (no
// cross-thread races, no workgroup scan machinery for a table this small).
@compute @workgroup_size(${ADAPTIVE_SCAN_WORKGROUP_SIZE})
fn adaptiveScanTilesX(@builtin(global_invocation_id) gid: vec3u) {
  let ty = gid.x + 1u;
  if (ty > aparams.tilesY) {
    return;
  }
  let row = ty * aparams.tileStride;
  var acc = 0u;
  for (var tx = 1u; tx <= aparams.tilesX; tx++) {
    acc += tileOcc[row + tx];
    tileOcc[row + tx] = acc;
  }
}

// Vertical scan: add the row-local prefixes above into the full inclusive
// SAT. One invocation per tile column, same serial discipline.
@compute @workgroup_size(${ADAPTIVE_SCAN_WORKGROUP_SIZE})
fn adaptiveScanTilesY(@builtin(global_invocation_id) gid: vec3u) {
  let tx = gid.x + 1u;
  if (tx > aparams.tilesX) {
    return;
  }
  var acc = 0u;
  for (var ty = 1u; ty <= aparams.tilesY; ty++) {
    let i = ty * aparams.tileStride + tx;
    acc += tileOcc[i];
    tileOcc[i] = acc;
  }
}

// O(1) inclusive count over the zero-bordered tile SAT — the CPU's satCount.
fn satCount(tx0: i32, ty0: i32, tx1: i32, ty1: i32) -> i32 {
  let stride = i32(aparams.tileStride);
  return i32(tileOcc[(ty1 + 1) * stride + (tx1 + 1)]) -
    i32(tileOcc[ty0 * stride + (tx1 + 1)]) -
    i32(tileOcc[(ty1 + 1) * stride + tx0]) +
    i32(tileOcc[ty0 * stride + tx0]);
}

// The CPU's occupiedTileBounds: four binary searches over the monotone
// prefix/suffix predicates, bounded to the already-known non-empty tile
// rectangle.
fn occupiedTileBounds(txLo: i32, tyLo: i32, txHi: i32, tyHi: i32) -> TileBox {
  var box: TileBox;
  var lo = txLo;
  var hi = txHi;
  while (lo < hi) {
    let mid = (lo + hi) >> 1;
    if (satCount(txLo, tyLo, mid, tyHi) > 0) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  box.x0 = lo;
  lo = txLo;
  hi = txHi;
  while (lo < hi) {
    let mid = (lo + hi + 1) >> 1;
    if (satCount(mid, tyLo, txHi, tyHi) > 0) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  box.x1 = lo;
  lo = tyLo;
  hi = tyHi;
  while (lo < hi) {
    let mid = (lo + hi) >> 1;
    if (satCount(txLo, tyLo, txHi, mid) > 0) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  box.y0 = lo;
  lo = tyLo;
  hi = tyHi;
  while (lo < hi) {
    let mid = (lo + hi + 1) >> 1;
    if (satCount(txLo, mid, txHi, tyHi) > 0) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  box.y1 = lo;
  return box;
}

// One source tap of one output cell: the SOURCE's class decides whether its
// kernel reaches the cell and with what weight (flame.ts's scatter weight,
// read from the receiving end). Zero when the source's own reach falls
// short of this cell's home block.
fn tapWeight(sx: i32, sy: i32, baseX: i32, baseY: i32) -> f32 {
  let k = aclasses[classOf[u32(sy) / aparams.scaleY * aparams.outW + u32(sx) / aparams.scaleX]];
  let u = sx - baseX;
  let v = sy - baseY;
  let rx = i32(k.radiusX);
  let ry = i32(k.radiusY);
  if (u < -rx || u > rx || v < -ry || v > ry) {
    return 0.0;
  }
  return kernels[k.kernelXOffset + u32(u + rx)] *
    kernels[k.kernelYOffset + u32(v + ry)] *
    kernels[k.normXOffset + u32(sx)] *
    kernels[k.normYOffset + u32(sy)];
}

// One output cell of one row band: the widest class's footprint ->
// occupied-tile bbox -> row-major walk of the cell bitmap inside that box
// (the direct loop for fully occupied words) -> f32 sums of each source
// weighted by its own class.
@compute @workgroup_size(${ADAPTIVE_WORKGROUP_SIZE}, ${ADAPTIVE_WORKGROUP_SIZE})
fn adaptiveGather(@builtin(global_invocation_id) gid: vec3u) {
  let ox = gid.x;
  if (ox >= aparams.outW || gid.y >= aparams.bandRows) {
    return;
  }
  let oy = aparams.bandRowStart + gid.y;
  let cell = oy * aparams.outW + ox;
  let radiusX = i32(aparams.maxRadiusX);
  let radiusY = i32(aparams.maxRadiusY);
  let baseX = i32(ox * aparams.scaleX);
  let baseY = i32(oy * aparams.scaleY);

  let iLo = max(-radiusX, -baseX);
  let iHi = min(radiusX, i32(aparams.srcW) - 1 - baseX);
  let jLo = max(-radiusY, -baseY);
  let jHi = min(radiusY, i32(aparams.srcH) - 1 - baseY);
  let x0 = baseX + iLo;
  let x1 = baseX + iHi;
  let y0 = baseY + jLo;
  let y1 = baseY + jHi;

  let txLo = x0 / i32(TILE);
  let tyLo = y0 / i32(TILE);
  let txHi = x1 / i32(TILE);
  let tyHi = y1 / i32(TILE);
  let occupied = satCount(txLo, tyLo, txHi, tyHi);
  if (occupied == 0) {
    let zero = cell * 4u;
    displayHist[zero] = 0.0;
    displayHist[zero + 1u] = 0.0;
    displayHist[zero + 2u] = 0.0;
    displayHist[zero + 3u] = 0.0;
    return;
  }
  var cx0 = x0;
  var cy0 = y0;
  var cx1 = x1;
  var cy1 = y1;
  if (occupied < (txHi - txLo + 1) * (tyHi - tyLo + 1)) {
    let box = occupiedTileBounds(txLo, tyLo, txHi, tyHi);
    cx0 = max(x0, box.x0 * i32(TILE));
    cy0 = max(y0, box.y0 * i32(TILE));
    cx1 = min(x1, (box.x1 + 1) * i32(TILE) - 1);
    cy1 = min(y1, (box.y1 + 1) * i32(TILE) - 1);
  }

  var hitSum = 0.0;
  var rSum = 0.0;
  var gSum = 0.0;
  var bSum = 0.0;
  let wx0 = u32(cx0) >> 5u;
  let wx1 = u32(cx1) >> 5u;
  let loMask = 0xffffffffu << (u32(cx0) & 31u);
  let hiMask = (2u << (u32(cx1) & 31u)) - 1u;
  for (var sy = cy0; sy <= cy1; sy++) {
    let bitRow = u32(sy) * aparams.srcWords;
    let histRow = u32(sy) * aparams.srcW;
    for (var wx = wx0; wx <= wx1; wx++) {
      var bits = occBits[bitRow + wx];
      if (wx == wx0) {
        bits &= loMask;
      }
      if (wx == wx1) {
        bits &= hiMask;
      }
      if (bits == 0u) {
        continue;
      }
      let segLo = select(0u, u32(cx0) & 31u, wx == wx0);
      let segHi = select(31u, u32(cx1) & 31u, wx == wx1);
      let segMask = ((2u << segHi) - 1u) & (0xffffffffu << segLo);
      if (bits == segMask) {
        for (var sx = (wx << 5u) + segLo; sx <= (wx << 5u) + segHi; sx++) {
          let weight = tapWeight(i32(sx), sy, baseX, baseY);
          if (weight == 0.0) {
            continue;
          }
          let bucket = (histRow + sx) * 8u;
          hitSum += weight * u64ToF32(srcHist[bucket], srcHist[bucket + 1u]);
          rSum += weight * u64ToF32(srcHist[bucket + 2u], srcHist[bucket + 3u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
          gSum += weight * u64ToF32(srcHist[bucket + 4u], srcHist[bucket + 5u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
          bSum += weight * u64ToF32(srcHist[bucket + 6u], srcHist[bucket + 7u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
        }
        continue;
      }
      var rest = bits;
      while (rest != 0u) {
        let bit = rest & (0u - rest);
        let sx = (wx << 5u) + firstLeadingBit(bit);
        rest ^= bit;
        let weight = tapWeight(i32(sx), sy, baseX, baseY);
        if (weight == 0.0) {
          continue;
        }
        let bucket = (histRow + sx) * 8u;
        hitSum += weight * u64ToF32(srcHist[bucket], srcHist[bucket + 1u]);
        rSum += weight * u64ToF32(srcHist[bucket + 2u], srcHist[bucket + 3u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
        gSum += weight * u64ToF32(srcHist[bucket + 4u], srcHist[bucket + 5u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
        bSum += weight * u64ToF32(srcHist[bucket + 6u], srcHist[bucket + 7u]) * (1.0 / ${COLOR_FIXED_POINT_SCALE}.0);
      }
    }
  }

  let out = cell * 4u;
  displayHist[out] = hitSum;
  displayHist[out + 1u] = rSum;
  displayHist[out + 2u] = gSum;
  displayHist[out + 3u] = bSum;
}
`;

/**
 * {@link packGpuAdaptive}'s result: every buffer/byte-layout piece the
 * adaptive compute pass binds, plus the CPU-side per-cell work the driver
 * charges progress against.
 */
export interface PackedGpuAdaptive {
  /** {@link ADAPTIVE_PARAMS_BYTES}-byte uniform contents (band fields
   * zeroed; the driver rewrites them per band — see
   * {@link ADAPTIVE_PARAMS_BAND_OFFSET_BYTES}). */
  params: ArrayBuffer;
  /** Kernel class per output cell, row-major — `adaptiveClassMap`'s own
   * `classOf`, uploaded verbatim. */
  classOf: Int32Array<ArrayBuffer>;
  /** {@link ADAPTIVE_CLASS_U32S} words per class: radiusX, radiusY, then
   * element offsets into {@link kernels}. */
  classTable: Uint32Array<ArrayBuffer>;
  /** Per class, back to back: kernelX, kernelY, normX[srcW], normY[srcH]
   * — f32, narrowed from `adaptiveClassMap`'s f64 tables. */
  kernels: Float32Array<ArrayBuffer>;
  /** Cell-resolution occupied bitmap, `srcWords` u32s per source row. */
  occBits: Uint32Array<ArrayBuffer>;
  /** Number of distinct classes. */
  classCount: number;
  /** Tiles per axis (the SAT's interior size; stride is `tilesX + 1`). */
  tilesX: number;
  tilesY: number;
  /** Work charged for one output cell, in {@link adaptiveGatherWork} units
   * over the cell's FULL in-bounds footprint (the widest class's reach,
   * which every cell gathers over), row-major. The port's
   * progress denominator: the CLIPPED footprint would need the occupancy
   * search the gather itself runs, and a determinate bar needs a total
   * before the first band — so the harness-value denominator is the
   * unclipped one, charged through the same whole-number unit the CPU job
   * uses. */
  cellWork: Uint32Array<ArrayBuffer>;
  /** Sum of {@link cellWork} — the pass's progress total. */
  totalWork: number;
}

/**
 * Pack everything the adaptive gather binds from the SAME resident
 * histogram and params the CPU oracle consumes. The class mapping, kernels
 * and per-source edge renormalization are `flame-adaptive.ts`'s `adaptiveClassMap`
 * (CPU, f64 — see the section doc for why); this function only narrows them
 * to f32 and scans the bitmap and work units, so the GPU's weights are the
 * CPU scatter's modulo f32 rounding — the measured tolerance the agreement
 * harness pins.
 *
 * `hist`'s dimensions must be an exact positive-integer multiple of
 * `outWidth`/`outHeight` (the CPU job's own contract; throws `RangeError`
 * otherwise, naming the sizes).
 */
export function packGpuAdaptive(
  hist: FlameHistogram,
  outWidth: number,
  outHeight: number,
  params: DensityEstimatorParams,
): PackedGpuAdaptive {
  const srcWidth = hist.width;
  const srcHeight = hist.height;
  if (
    outWidth <= 0 ||
    outHeight <= 0 ||
    srcWidth % outWidth !== 0 ||
    srcHeight % outHeight !== 0
  ) {
    throw new RangeError(
      `packGpuAdaptive: source ${srcWidth}x${srcHeight} is not a positive-integer multiple of target ${outWidth}x${outHeight}`,
    );
  }
  const scaleX = srcWidth / outWidth;
  const scaleY = srcHeight / outHeight;
  const classMap = adaptiveClassMap(hist, outWidth, outHeight, params);
  const classCount = classMap.classes.length;

  // Occupancy bitmap: one bit per source cell (the CPU planner's own
  // `rowBits` scan).
  const srcWords = (srcWidth + 31) >>> 5;
  const occBits = new Uint32Array(srcHeight * srcWords);
  for (let sy = 0; sy < srcHeight; sy++) {
    const rowBase = sy * srcWidth;
    const wordBase = sy * srcWords;
    for (let sx = 0; sx < srcWidth; sx++) {
      if (hist.hits[rowBase + sx] > 0) {
        occBits[wordBase + (sx >>> 5)] |= 1 << (sx & 31);
      }
    }
  }

  // Per-class table + flat kernels/norms, and the per-cell progress work.
  const classTable = new Uint32Array(classCount * ADAPTIVE_CLASS_U32S);
  let kernelFloats = 0;
  for (const klass of classMap.classes) {
    kernelFloats +=
      klass.kernelX.length + klass.kernelY.length + srcWidth + srcHeight;
  }
  const kernels = new Float32Array(kernelFloats);
  let cursor = 0;
  for (let c = 0; c < classCount; c++) {
    const { radiusX, radiusY, kernelX, kernelY, normX, normY } =
      classMap.classes[c];
    const entry = c * ADAPTIVE_CLASS_U32S;
    classTable[entry] = radiusX;
    classTable[entry + 1] = radiusY;
    classTable[entry + 2] = cursor;
    kernels.set(kernelX, cursor);
    cursor += kernelX.length;
    classTable[entry + 3] = cursor;
    kernels.set(kernelY, cursor);
    cursor += kernelY.length;
    classTable[entry + 4] = cursor;
    kernels.set(normX, cursor);
    cursor += normX.length;
    classTable[entry + 5] = cursor;
    kernels.set(normY, cursor);
    cursor += normY.length;
  }

  // The progress charge: `adaptiveGatherWork` over each cell's full
  // in-bounds footprint — the widest class's reach, the box every cell
  // gathers over — through the same whole-number unit the CPU job uses.
  const { maxRadiusX, maxRadiusY } = classMap;
  const outCells = outWidth * outHeight;
  const cellWork = new Uint32Array(outCells);
  let totalWork = 0;
  for (let oy = 0; oy < outHeight; oy++) {
    const baseY = oy * scaleY;
    for (let ox = 0; ox < outWidth; ox++) {
      const baseX = ox * scaleX;
      const work =
        ADAPTIVE_CELL_BASE_WORK +
        adaptiveGatherWork(
          baseX,
          baseY,
          maxRadiusX,
          maxRadiusY,
          srcWidth,
          srcHeight,
          0,
          0,
          srcWidth - 1,
          srcHeight - 1,
        );
      cellWork[oy * outWidth + ox] = work;
      totalWork += work;
    }
  }

  const tilesX = Math.ceil(srcWidth / OCCUPANCY_TILE);
  const tilesY = Math.ceil(srcHeight / OCCUPANCY_TILE);
  const paramsBuffer = new ArrayBuffer(ADAPTIVE_PARAMS_BYTES);
  const u32 = new Uint32Array(paramsBuffer);
  u32[AP_SRC_W] = srcWidth;
  u32[AP_SRC_H] = srcHeight;
  u32[AP_OUT_W] = outWidth;
  u32[AP_OUT_H] = outHeight;
  u32[AP_SCALE_X] = scaleX;
  u32[AP_SCALE_Y] = scaleY;
  u32[AP_SRC_WORDS] = srcWords;
  u32[AP_TILE_STRIDE] = tilesX + 1;
  u32[AP_TILES_X] = tilesX;
  u32[AP_TILES_Y] = tilesY;
  u32[AP_CLASS_COUNT] = classCount;
  u32[AP_BAND_ROW_START] = 0;
  u32[AP_BAND_ROWS] = outHeight;
  u32[AP_MAX_RADIUS_X] = maxRadiusX;
  u32[AP_MAX_RADIUS_Y] = maxRadiusY;

  return {
    params: paramsBuffer,
    classOf: classMap.classOf,
    classTable,
    kernels,
    occBits,
    classCount,
    tilesX,
    tilesY,
    cellWork,
    totalWork,
  };
}
