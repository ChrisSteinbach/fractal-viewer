/**
 * Per-system packing for the 3D Flame kernel: a plain-object system into the
 * Slot, colors, chaos-row, chain and Params buffers, and the dispatch plan.
 * Byte layouts are `flame-gpu-wire.ts`'s; `flame-gpu.test.ts` pins them. The
 * table writers both dimensions share (colors, chaos rows) are here too.
 */
import type { Rng } from "./rng";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Vec3,
} from "./types";
import type { Balloon } from "./balloon-de";
import type { Mat4 } from "./flame";
import type { PaletteSpec } from "./palette";
import {
  composeAffine,
  composeLinearAffine,
  rotationMatrixXYZ,
} from "./affine";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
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
import { buildPaletteLUT } from "./palette";
import { mulberry32 } from "./rng";
import { MAX_SHAPE_PARTS } from "./shapes";
import type { ShapeSpec } from "./shapes";
import {
  CHAIN_STRIDE_BYTES,
  COLORS_BYTES,
  COLOR_FIXED_POINT_SCALE,
  EMITTER_OVERLAP_ATTEMPTS,
  EMITTER_PART_STRIDE_BYTES,
  PARAMS_BYTES,
  PARAMS_ITERS_OFFSET_BYTES,
  SLOT_STRIDE_BYTES,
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
const F32_PER_EMITTER_PART = EMITTER_PART_STRIDE_BYTES / 4; // 24.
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
 * restatement of that module's private function): one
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
 * see `flame-gpu.ts`'s module doc for what changed and why).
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
