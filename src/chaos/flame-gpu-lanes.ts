/**
 * A Slot's sparse variation lanes: each variation's parameter tuple, the
 * capacity check, and the one writer both Flame packers use. Dimension-free:
 * `Variation[]` is shared by `Transform` and `Transform4`, and Slot and Slot4
 * differ only in where the lane block starts.
 */
import type { Transform, Variation } from "../shape/types";
import {
  isFoldVariationType,
  resolveFoldRadii,
} from "../shape/variation-folds";
import {
  isParametricVariationType,
  isActiveVariation,
} from "../shape/variation-families";
import {
  resolveBipolarShift,
  resolveCurlParams,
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
} from "../shape/variation-params";
import {
  KERNEL_VARIATION_INDEX,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
} from "./flame-gpu-wire";

/**
 * Element offsets within the sparse lane block, shared by Slot and Slot4: each
 * packer knows where its own block starts and hands that to
 * {@link writeSlotLanes}. The layout itself is `flame-gpu-wire.ts`'s Slot doc:
 * `laneCount` + 3 pad words, then {@link MAX_SLOT_LANES} weights,
 * {@link MAX_SLOT_LANES} type codes, and the {@link MAX_SLOT_PARAM_FLOATS}-float
 * parameter pool.
 */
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
    (v) => isActiveVariation(v) && v.type !== "pre_blur",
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
