/**
 * Per-system packing for the 4D Flame kernel: a plain-object 4D system into
 * the Slot4, colors, chaos-row, chain and Params4 buffers. Byte layouts are
 * `flame-gpu-4d-wire.ts`'s; `flame-gpu-4d.test.ts` pins them. The lane,
 * emitter and table writers are the 3D packer's own.
 */
import type { Rng } from "../shape/rng";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform4,
  ShapeSpec,
} from "../shape/types";
import type { Mat4 } from "../shape/vec";
import type { FourDRenderColor } from "../look/color";
import { LEGACY_POSITION_AXIS_COLORS } from "../look/color";
import { sliceColorRemap } from "../shape/project4";
import type { FourDView, RotorProjection4 } from "../shape/project4";
import {
  composeAffine4,
  composeLinearAffine4,
  symmetryIsNonFlat,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  buildChaosSelection,
  buildScheduleTable,
  derivedColorIndex,
  effectiveSymmetryOrder,
  expandedSlotWeights,
  resolveFinalColor,
  resolvePlotWeight,
  resolveScheduleDepth,
} from "./chaos-game-prepare";
import { prepareEmitters } from "./chaos-game-emitters";
import {
  EMITTER_OVERLAP_ATTEMPTS,
  EMITTER_PART_STRIDE_BYTES,
} from "./flame-gpu-wire";
import { writeSlotLanes } from "./flame-gpu-lanes";
import {
  buildGearTriangleTable,
  buildMeshTriangleTable,
  createGearTableBuilder,
  emitterPartWeight,
  finishGearTableBuilder,
  writeEmitterPart,
} from "./flame-gpu-emitters";
import type { GearTableBuilder, GearTableRegion } from "./flame-gpu-emitters";
import { packChaosRowsTable, writeColorEntry } from "./flame-gpu-pack";
import type { GpuFlameBalloonEchoFields } from "./flame-gpu-pack";
import {
  depthLiftPinsW,
  pinAffine4W,
  resolveDepthLift,
} from "../shape/depth-lift";
import { inflateFinal4, inflateTransforms4 } from "../shape/depth-inflate";
import { mulberry32 } from "../shape/rng";
import { MAX_SHAPE_PARTS } from "../shape/shapes";
import {
  CHAIN4_STRIDE_BYTES,
  KERNEL_COLOR_KIND,
  PARAMS4_BYTES,
  PARAMS4_ITERS_OFFSET_BYTES,
  SLOT4_STRIDE_BYTES,
} from "./flame-gpu-4d-wire";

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
 * flame-gpu-lanes.ts's shared `writeSlotLanes` (which owns the in-block offsets),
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
 * once per accumulation — see `flame-worker-scene.ts`'s `buildFourDColor` —
 * so the packer consumes THAT, rather than restating its palette/LUT
 * dispatch and risking drift).
 */
export interface GpuFlameSystemSpec4 {
  transforms4: Transform4[];
  finalTransform4: Transform4 | null;
  /** Kaleidoscope symmetry — see `chaos-game-prepare-4d.ts`'s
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
 * of flame-gpu-pack.ts's `PackedGpuSystem`, minus its `colorMode` (the color
 * dispatch here is {@link KERNEL_COLOR_KIND}, derived from the
 * {@link FourDRenderColor} both packers consume).
 */
export interface PackedGpuSystem4 {
  /** `(transformCount + 1 + scheduleCount) * SLOT4_STRIDE_BYTES` — one slot
   * per expanded (copy, base transform) pair, plus the final-transform lens
   * slot, plus the schedule's B slots (see the byte-layout doc). */
  slots: ArrayBuffer;
  /** flame-gpu-wire.ts's `COLORS_BYTES` — always the full 256-entry table,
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
  /** The post-word's scalar four — flame-gpu-pack.ts's `PackedGpuSystem` fields
   * of the same names, through the same shared
   * `resolveScheduleDepth`/`buildScheduleTable` definitions. */
  scheduleCount: number;
  scheduleDepth: number;
  scheduleWeighted: boolean;
  scheduleTotalWeight: number;
  /** The depth lift's resolved amounts (`depth-lift.ts`; 0 = off). */
  depthZ: number;
  depthW: number;
  /** The graph-directed selection rows — flame-gpu-pack.ts's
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
 * kernel's (see flame-gpu-wire.ts's `COLORS_BYTES`, which sizes the buffer). */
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
 * `chaos-game-prepare-4d.ts`'s `prepareChaosGame4` composition and `flame-4d.ts`'s
 * `accumulateFlame4` weight/color handling.
 *
 * Throws `RangeError` if `transforms4.length` exceeds `MAX_TRANSFORMS` —
 * same check and message shape as `prepareChaosGame4`.
 *
 * **Geometric expansion** mirrors `prepareChaosGame4` exactly: `order =
 * effectiveSymmetryOrder(symmetry.order, baseTransformCount)`, then slot `k *
 * baseTransformCount + i` (copy-major: every copy's base maps together, copy
 * 0 first) holds base map `i`'s affine rows + translation and its OWN
 * variation lanes (flame-gpu-lanes.ts's `packVariations` filter — `Variation[]` is
 * dimension-free data), plus copy `k`'s post-rotation: zeroed for `k = 0`,
 * `affine4.ts`'s `symmetryRotation4(symmetry.plane, 2π·k / order,
 * symmetry.twist)` otherwise — the very generator `prepareChaosGame4` rotates
 * its own copies by, imported rather than restated. `hasPost` is set only in
 * the latter case.
 *
 * **Weights**: `prepareChaosGame4`'s own expanded table, through the ONE
 * shared `chaos-game.ts` `expandedSlotWeights` — slot `s`'s weight is
 * `transforms4[s % baseTransformCount].weight ?? 1` (every copy of a base map
 * shares its weight), with every ROTATED copy scaled by `symmetry.blend`
 * clamped to [0, 1] — `cumWeight` the running sum, and `weighted` true under
 * the identical `some(w !== 1) && total > 0 && finite` condition. `blend`
 * reaches a flame session only on a continuous-motion leg's interpolated
 * sample (the worker's `setSystem`), where a kaleidoscope change crossfades
 * exactly as the Points morph does; absent, the table is the plain base
 * weights.
 *
 * **Color slots**: each slot also carries the flam3 pair the
 * kernel's structural walk blends with — `colorIndex` (the transform's own, or
 * `chaos-game-prepare.ts`'s `derivedColorIndex(i, baseTransformCount)` even spread) and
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
  // the pick never draws): prepareChaosGame4's own table, blend included.
  const weights = expandedSlotWeights(transforms4, transformCount, symmetry);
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
  // flame-gpu-pack.ts's packChaosRowsTable rather than recomputed.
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

  // Shape emitters (condensation): flame-gpu-pack.ts's writeSlotEmitter doc —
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
 * twin of flame-gpu-pack.ts's `writeSlotPost`, with four FULL rows (no spare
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
 * Write one slot's emitter block one dimension up — `flame-gpu-pack.ts`'s
 * `writeSlotEmitter` verbatim in shape, at this module's `SLOT4_EMITTER_*`
 * offsets, calling `flame-gpu-emitters.ts`'s dimension-free triangle-table
 * builders/`emitterPartWeight`/`writeEmitterPart` directly rather than
 * restating them: the shape vocabulary has no 4D form to restate.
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
 * 4D twin of flame-gpu-pack.ts's `packGpuChains`, one deterministic sequence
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
