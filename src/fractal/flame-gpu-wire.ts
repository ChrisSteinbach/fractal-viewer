/**
 * The 3D Flame kernel's wire vocabulary: the constants, variation case
 * indices, strides and byte layouts that the WGSL kernel, the packers and the
 * readback converters all have to agree on. The 4D kernel takes the
 * dimension-free half of it from here too (workgroup size, fixed-point scales,
 * lane bounds, the histogram bucket, the case indices); its own layouts are
 * `flame-gpu-4d-wire.ts`.
 *
 * Import through `flame-gpu.ts`, the public door, from outside the Flame GPU
 * modules.
 */
import type { VariationType } from "./types";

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
