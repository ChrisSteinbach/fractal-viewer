/**
 * The 4D Flame kernel's wire vocabulary: its color-kind case indices, strides
 * and byte layouts. What both dimensions share is `flame-gpu-wire.ts`'s.
 */
import type { FourDRenderColor } from "../look/color";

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
 *   `flame-gpu-wire.ts`'s {@link EMITTER_OVERLAP_ATTEMPTS}) | 380 depthZ f32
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
 *   array<EmitterPart, {@link MAX_SHAPE_PARTS}> (768 B) — flame-gpu-wire.ts's
 *   Slot entry VERBATIM, `writeSlot4Emitter` calling `flame-gpu-emitters.ts`'s
 *   dimension-free `writeEmitterPart`/triangle-table builders/
 *   `emitterPartWeight` rather than restating them (the shape vocabulary
 *   is 3D always, and a shared `EmitterPart` layout is what lets this
 *   kernel and the 3D one read `emitterTriangleTable` (binding 7) the
 *   same way): the sample is embedded at `w = 0` before this slot's OWN
 *   4x4+t affine poses it, `stepOrbit4`'s emitter branch. Its 64-proposal min-index overlap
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
 *   encoding (flame-gpu-lanes.ts's `writeSlotLanes` writes both), appended past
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
 * (flame-gpu-pack.ts's `packChaosRowsTable` layout, the SAME helper: per-BASE-row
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
