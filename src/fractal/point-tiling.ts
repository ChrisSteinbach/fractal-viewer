/**
 * Pure runtime authority for plot-time space-tiling images. Surface folds
 * queries; forward-sampled renderers instead filter an already plotted source
 * point into canonical content and emit images which never feed back into the
 * orbit. The frozen construction and measured budgets live in
 * `docs/tiling-contract.md` Phase 3.
 *
 * This module deliberately accepts no RNG. Finite selection walks a coprime
 * permutation and lattice selection stratifies a source-independent CPU CDF;
 * both advance an explicit u32 cursor which callers persist across chunks or
 * dispatches. Image callbacks receive scalars, so neither exhaustive nor
 * bounded hot iteration allocates per image.
 *
 * This module is the one import path: it holds canonical membership, the
 * explicit cursors and the image visits, and re-exports the plans and resource
 * limits of `point-tiling-plan.ts`.
 */

import { latticePresentationVisibility } from "./lattice-march";
import {
  POINT_TILING_POINTS_ATTEMPT_FACTOR,
  POINT_TILING_POINTS_FANOUT_CAP,
  cellIndexAt,
  cellIsStabilizedDuplicate,
  type FinitePointTilingPlan,
  type LatticePointTilingCdf,
  type LatticePointTilingPlan,
  type LatticePointTilingProposal,
  type PointTilingDimension,
  type PointTilingPlan,
} from "./point-tiling-plan";
import { shapeSdf, type ShapeSpec } from "./shapes";
import { FOLD_EPS, type TilingGroupInfo } from "./tiling";
export {
  POINT_TILING_POINTS_FANOUT_CAP,
  POINT_TILING_ACCUMULATION_FANOUT_CAP,
  POINT_TILING_POINTS_ATTEMPT_FACTOR,
  POINT_TILING_PLAN_MEMORY_CAP_BYTES,
  POINT_TILING_MAX_LATTICE_CELLS,
  POINT_TILING_MAX_LATTICE_CURSOR_MASS_ERROR,
  createLatticePointTilingProposal,
  resolvePointTilingPlan,
  type PointTilingDimension,
  type FinitePointTilingPlan,
  type LatticePointTilingCdf,
  type LatticePointTilingPlan,
  type LatticePointTilingProposal,
  type PointTilingPlan,
} from "./point-tiling-plan";

/** Coordinate equality for coincident boundary images. This is deliberately
 * much tighter than FOLD_EPS: that constant admits f32 chamber jitter and is
 * not evidence that two set images coincide. */
export const POINT_TILING_STABILIZER_REL_EPS = 0.5e-9;
const GOLDEN_U32 = 0x9e3779b1;
const U32_RANGE = 0x1_0000_0000;

export type PointTilingStatus = "complete" | "underfilled" | "empty";

/** One emitted raw image. In 3D `w` is exactly zero. In 4D these are raw xyzw
 * coordinates whose origin-centred carrier/coverage is already evaluated;
 * consumers rotate, project, and slice afterward with the tiled pivot fixed
 * at the origin. `candidate` is the finite matrix index or lattice cell
 * ordinal, useful for agreement gates but not color attribution: renderers
 * copy canonical-source metadata. */
export type PointTilingImageVisitor = (
  x: number,
  y: number,
  z: number,
  w: number,
  weight: number,
  candidate: number,
) => void;

export interface PointTilingCursorState {
  /** Banked source-attempt credit. Acceptances spend at most the caller cap. */
  credit: number;
  /** Explicit wrapping-u32 selection cursor, suitable for a later WGSL twin. */
  cursor: number;
  attempts: number;
  accepted: number;
  selected: number;
  emitted: number;
}

/** Serializable Points-only equal-density state. `cursor` is a wrapping u32:
 * a finite image ordinal or the last lattice base-2/base-3 proposal ordinal.
 * `candidateTests` counts lattice proposals; finite output is counted directly
 * by `emitted`. */
export interface PointTilingPointsState {
  cursor: number;
  quotaRemainder: number;
  attempts: number;
  accepted: number;
  candidateTests: number;
  emitted: number;
}

function clipContains(
  clip: ShapeSpec | undefined,
  x: number,
  y: number,
  z: number,
): boolean {
  return !clip || shapeSdf(clip, x, y, z) <= 0;
}

function rootPairing(
  info: TilingGroupInfo,
  wall: number,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  const base = wall * info.dim;
  return (
    info.roots[base] * x +
    info.roots[base + 1] * y +
    info.roots[base + 2] * z +
    (info.dim === 4 ? info.roots[base + 3] * w : 0)
  );
}

function finiteStabilizerMask(
  info: TilingGroupInfo,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  let mask = 0;
  const tolerance =
    POINT_TILING_STABILIZER_REL_EPS *
    (info.dim === 4 ? Math.hypot(x, y, z, w) : Math.hypot(x, y, z));
  for (let wall = 0; wall < info.dim; wall++) {
    const pairing = rootPairing(info, wall, x, y, z, w);
    if (Math.abs(pairing) <= tolerance) mask |= 1 << wall;
  }
  return mask;
}

function finiteChamberContains(
  info: TilingGroupInfo,
  x: number,
  y: number,
  z: number,
  w: number,
): boolean {
  for (let wall = 0; wall < info.dim; wall++) {
    if (rootPairing(info, wall, x, y, z, w) < -FOLD_EPS) return false;
  }
  return true;
}

function latticeStabilizerMask(
  plan: LatticePointTilingPlan,
  x: number,
  z: number,
  w: number,
): number {
  const { h } = plan.tiling;
  const tolerance = POINT_TILING_STABILIZER_REL_EPS * Math.abs(h);
  let mask = 0;
  if (Math.abs(Math.abs(x) - h) <= tolerance) mask |= 1;
  if (Math.abs(Math.abs(z) - h) <= tolerance) mask |= 2;
  if (plan.dimension === 4 && Math.abs(Math.abs(w) - h) <= tolerance) {
    mask |= 4;
  }
  return mask;
}

/** Canonical-source membership, after the caller's schedule and final lens. */
export function pointTilingContains(
  plan: PointTilingPlan,
  x: number,
  y: number,
  z: number,
  w: number,
): boolean {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z) ||
    (plan.dimension === 4 && !Number.isFinite(w))
  ) {
    return false;
  }
  if (plan.kind === "finite") {
    return (
      finiteChamberContains(plan.tiling.info, x, y, z, w) &&
      clipContains(plan.tiling.clip, x, y, z)
    );
  }
  const radiusSquared =
    x * x + y * y + z * z + (plan.dimension === 4 ? w * w : 0);
  return (
    radiusSquared <= plan.tiling.radius * plan.tiling.radius &&
    clipContains(plan.tiling.clip, x, y, z)
  );
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const remainder = x % y;
    x = y;
    y = remainder;
  }
  return x;
}

/** Coprime walk used by every bounded finite-image consumer. Exported for
 * the GPU tail packer so the CPU visitor and both kernels share the stride
 * instead of independently solving the same permutation. */
export function pointTilingCursorStride(count: number): number {
  if (count <= 1) return 1;
  let stride = Math.max(1, Math.floor(count * 0.6180339887498948));
  while (gcd(stride, count) !== 1) stride++;
  return stride;
}

function visitFiniteMatrix(
  matrix: Float64Array,
  dimension: PointTilingDimension,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  weight: number,
  candidate: number,
  visitor: PointTilingImageVisitor,
): void {
  const x =
    matrix[0] * sourceX +
    matrix[1] * sourceY +
    matrix[2] * sourceZ +
    (dimension === 4 ? matrix[3] * sourceW : 0);
  const row1 = dimension;
  const y =
    matrix[row1] * sourceX +
    matrix[row1 + 1] * sourceY +
    matrix[row1 + 2] * sourceZ +
    (dimension === 4 ? matrix[row1 + 3] * sourceW : 0);
  const row2 = dimension * 2;
  const z =
    matrix[row2] * sourceX +
    matrix[row2 + 1] * sourceY +
    matrix[row2 + 2] * sourceZ +
    (dimension === 4 ? matrix[row2 + 3] * sourceW : 0);
  let w = 0;
  if (dimension === 4) {
    const row3 = 12;
    w =
      matrix[row3] * sourceX +
      matrix[row3 + 1] * sourceY +
      matrix[row3 + 2] * sourceZ +
      matrix[row3 + 3] * sourceW;
  }
  visitor(x, y, z, w, weight, candidate);
}

function latticeCoordinate(source: number, index: number, h: number): number {
  return 2 * h * index + (Math.abs(index) % 2 === 0 ? source : -source);
}

function rawRadius(
  dimension: PointTilingDimension,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  return dimension === 4 ? Math.hypot(x, y, z, w) : Math.hypot(x, y, z);
}

/** Shared 3D/raw-4D 8R -> 10R coverage evaluation. */
export function pointTilingLatticeVisibility(
  plan: LatticePointTilingPlan,
  radialDistance: number,
): number {
  return latticePresentationVisibility(
    radialDistance,
    plan.tiling.presentation.fadeStartRadius,
    plan.tiling.presentation.outerRadius,
  );
}

/** Exhaustive set oracle. It filters canonical membership and invokes one
 * allocation-free callback per distinct raw image. */
export function visitPointTilingImagesExhaustive(
  plan: PointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  visitor: PointTilingImageVisitor,
): number {
  if (!pointTilingContains(plan, sourceX, sourceY, sourceZ, sourceW)) return 0;
  if (plan.kind === "finite") {
    const mask = finiteStabilizerMask(
      plan.tiling.info,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
    );
    const representatives = plan.representativesByWallMask[mask];
    for (const matrixIndex of representatives) {
      visitFiniteMatrix(
        plan.matrices[matrixIndex],
        plan.dimension,
        sourceX,
        sourceY,
        sourceZ,
        sourceW,
        1,
        matrixIndex,
        visitor,
      );
    }
    return representatives.length;
  }
  const mask = latticeStabilizerMask(plan, sourceX, sourceZ, sourceW);
  let emitted = 0;
  for (let cell = 0; cell < plan.upper.length; cell++) {
    if (cellIsStabilizedDuplicate(plan.cells, plan.repeatedAxes, cell, mask)) {
      continue;
    }
    const x = latticeCoordinate(
      sourceX,
      cellIndexAt(plan.cells, plan.repeatedAxes, cell, 0),
      plan.tiling.h,
    );
    const y = sourceY;
    const z = latticeCoordinate(
      sourceZ,
      cellIndexAt(plan.cells, plan.repeatedAxes, cell, 1),
      plan.tiling.h,
    );
    const w =
      plan.dimension === 4
        ? latticeCoordinate(
            sourceW,
            cellIndexAt(plan.cells, plan.repeatedAxes, cell, 2),
            plan.tiling.h,
          )
        : 0;
    const radial = rawRadius(plan.dimension, x, y, z, w);
    if (radial > plan.tiling.presentation.outerRadius) continue;
    const visibility = pointTilingLatticeVisibility(plan, radial);
    if (visibility <= 0) continue;
    visitor(x, y, z, w, visibility, cell);
    emitted++;
  }
  return emitted;
}

export function createPointTilingCursorState(): PointTilingCursorState {
  return {
    credit: 0,
    cursor: 0,
    attempts: 0,
    accepted: 0,
    selected: 0,
    emitted: 0,
  };
}

export function createPointTilingPointsState(): PointTilingPointsState {
  return {
    cursor: 0,
    quotaRemainder: 0,
    attempts: 0,
    accepted: 0,
    candidateTests: 0,
    emitted: 0,
  };
}

function validatePointsState(state: PointTilingPointsState): void {
  if (!Number.isSafeInteger(state.cursor) || state.cursor < 0) {
    throw new RangeError(
      "point tiling: Points cursor must be a non-negative integer",
    );
  }
  if (state.cursor > 0xffff_ffff) {
    throw new RangeError("point tiling: Points cursor must be a u32");
  }
  if (!Number.isSafeInteger(state.quotaRemainder) || state.quotaRemainder < 0) {
    throw new RangeError(
      "point tiling: Points quota remainder must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.attempts) || state.attempts < 0) {
    throw new RangeError(
      "point tiling: Points attempts must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.accepted) || state.accepted < 0) {
    throw new RangeError(
      "point tiling: Points accepted must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.candidateTests) || state.candidateTests < 0) {
    throw new RangeError(
      "point tiling: Points candidate tests must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.emitted) || state.emitted < 0) {
    throw new RangeError(
      "point tiling: Points emitted must be a non-negative safe integer",
    );
  }
}

function validateCursorState(state: PointTilingCursorState): void {
  if (!Number.isSafeInteger(state.credit) || state.credit < 0) {
    throw new RangeError(
      "point tiling: credit must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.cursor) || state.cursor < 0) {
    throw new RangeError("point tiling: cursor must be a non-negative integer");
  }
  if (!Number.isSafeInteger(state.attempts) || state.attempts < 0) {
    throw new RangeError(
      "point tiling: attempts must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.accepted) || state.accepted < 0) {
    throw new RangeError(
      "point tiling: accepted must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.selected) || state.selected < 0) {
    throw new RangeError(
      "point tiling: selected must be a non-negative safe integer",
    );
  }
  if (!Number.isSafeInteger(state.emitted) || state.emitted < 0) {
    throw new RangeError(
      "point tiling: emitted must be a non-negative safe integer",
    );
  }
  if (state.cursor > 0xffff_ffff) {
    throw new RangeError("point tiling: cursor must be a u32");
  }
}

function locateCdf(cumulative: Float64Array, target: number): number {
  let low = 0;
  let high = cumulative.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (target < cumulative[middle]) high = middle;
    else low = middle + 1;
  }
  return low;
}

function visitFiniteBounded(
  plan: FinitePointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  selected: number,
  cursor: number,
  visitor: PointTilingImageVisitor,
): number {
  const mask = finiteStabilizerMask(
    plan.tiling.info,
    sourceX,
    sourceY,
    sourceZ,
    sourceW,
  );
  const representatives = plan.representativesByWallMask[mask];
  const stride = pointTilingCursorStride(representatives.length);
  const weight = representatives.length / selected;
  for (let sample = 0; sample < selected; sample++) {
    const ordinal =
      (((cursor % representatives.length) + sample) * stride) %
      representatives.length;
    const matrixIndex = representatives[ordinal];
    visitFiniteMatrix(
      plan.matrices[matrixIndex],
      plan.dimension,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
      weight,
      matrixIndex,
      visitor,
    );
  }
  return selected;
}

function u32Phase(cursor: number): number {
  return Math.imul(cursor, GOLDEN_U32) >>> 0;
}

function radicalInverseU32(value: number, base: 2 | 3): number {
  let remaining = value >>> 0;
  let place = 1 / base;
  let result = 0;
  while (remaining > 0) {
    result += (remaining % base) * place;
    remaining = Math.floor(remaining / base);
    place /= base;
  }
  return result;
}

function visitLatticeBounded(
  plan: LatticePointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  selected: number,
  cursor: number,
  visitor: PointTilingImageVisitor,
  cdf: LatticePointTilingCdf,
): number {
  const phase = u32Phase(cursor) / U32_RANGE;
  let emitted = 0;
  for (let sample = 0; sample < selected; sample++) {
    const unit = (sample + phase) / selected;
    const proposal = locateCdf(cdf.cumulative, unit);
    const cell = cdf.cellOrdinals[proposal];
    const x = latticeCoordinate(
      sourceX,
      cellIndexAt(plan.cells, plan.repeatedAxes, cell, 0),
      plan.tiling.h,
    );
    const y = sourceY;
    const z = latticeCoordinate(
      sourceZ,
      cellIndexAt(plan.cells, plan.repeatedAxes, cell, 1),
      plan.tiling.h,
    );
    const w =
      plan.dimension === 4
        ? latticeCoordinate(
            sourceW,
            cellIndexAt(plan.cells, plan.repeatedAxes, cell, 2),
            plan.tiling.h,
          )
        : 0;
    const radial = rawRadius(plan.dimension, x, y, z, w);
    if (radial > plan.tiling.presentation.outerRadius) continue;
    const visibility = pointTilingLatticeVisibility(plan, radial);
    if (visibility <= 0) continue;
    const previous = proposal === 0 ? 0 : cdf.cumulative[proposal - 1];
    const probability = cdf.cumulative[proposal] - previous;
    const weight = visibility / (probability * selected);
    visitor(x, y, z, w, weight, cell);
    emitted++;
  }
  return emitted;
}

function visitFinitePoints(
  plan: FinitePointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  quota: number,
  state: PointTilingPointsState,
  visitor: PointTilingImageVisitor,
): number {
  const mask = finiteStabilizerMask(
    plan.tiling.info,
    sourceX,
    sourceY,
    sourceZ,
    sourceW,
  );
  const representatives = plan.representativesByWallMask[mask];
  const stride = pointTilingCursorStride(representatives.length);
  for (let sample = 0; sample < quota; sample++) {
    const ordinal =
      (((state.cursor % representatives.length) + sample) * stride) %
      representatives.length;
    const matrixIndex = representatives[ordinal];
    visitFiniteMatrix(
      plan.matrices[matrixIndex],
      plan.dimension,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
      1,
      matrixIndex,
      visitor,
    );
  }
  state.cursor = (state.cursor + quota) >>> 0;
  return quota;
}

function visitLatticePoints(
  plan: LatticePointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  state: PointTilingPointsState,
  visitor: PointTilingImageVisitor,
): number {
  const mask = latticeStabilizerMask(plan, sourceX, sourceZ, sourceW);
  const cdf = plan.cdfByWallMask[mask];
  const ordinal = (state.cursor + 1) >>> 0;
  state.cursor = ordinal;
  state.candidateTests++;
  const proposal = locateCdf(cdf.cumulative, radicalInverseU32(ordinal, 2));
  const cell = cdf.cellOrdinals[proposal];
  const x = latticeCoordinate(
    sourceX,
    cellIndexAt(plan.cells, plan.repeatedAxes, cell, 0),
    plan.tiling.h,
  );
  const y = sourceY;
  const z = latticeCoordinate(
    sourceZ,
    cellIndexAt(plan.cells, plan.repeatedAxes, cell, 1),
    plan.tiling.h,
  );
  const w =
    plan.dimension === 4
      ? latticeCoordinate(
          sourceW,
          cellIndexAt(plan.cells, plan.repeatedAxes, cell, 2),
          plan.tiling.h,
        )
      : 0;
  const radial = rawRadius(plan.dimension, x, y, z, w);
  if (radial > plan.tiling.presentation.outerRadius) return 0;
  const visibility = pointTilingLatticeVisibility(plan, radial);
  if (visibility <= 0) return 0;
  if (radicalInverseU32(ordinal, 3) >= visibility / plan.upper[cell]) return 0;
  visitor(x, y, z, w, 1, cell);
  return 1;
}

/** Points-only equal-density attempt. The caller owns the total output,
 * source-attempt, and lattice-proposal caps and passes its remaining output
 * capacity. A zero capacity is a no-op. Finite groups emit an exact integer
 * stabilizer-proportional quota; lattices test one base-2 proposal and thin it
 * with the paired base-3 coordinate. Every callback weight is literally one,
 * and no chaos RNG is accepted or consumed. */
export function visitPointTilingPointsAttemptBounded(
  plan: PointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  outputRemaining: number,
  state: PointTilingPointsState,
  visitor: PointTilingImageVisitor,
): number {
  if (!Number.isSafeInteger(outputRemaining) || outputRemaining < 0) {
    throw new RangeError(
      "point tiling: Points output capacity must be a non-negative safe integer",
    );
  }
  validatePointsState(state);
  if (plan.kind === "finite") {
    if (
      (plan.tiling.info.order <= POINT_TILING_POINTS_FANOUT_CAP &&
        state.quotaRemainder !== 0) ||
      state.quotaRemainder >= plan.tiling.info.order
    ) {
      throw new RangeError(
        "point tiling: Points quota remainder is invalid for the finite group",
      );
    }
  } else if (state.quotaRemainder !== 0) {
    throw new RangeError(
      "point tiling: lattice Points state cannot carry a finite quota remainder",
    );
  }
  if (outputRemaining === 0) return 0;
  if (
    state.attempts === Number.MAX_SAFE_INTEGER ||
    state.accepted === Number.MAX_SAFE_INTEGER ||
    state.emitted === Number.MAX_SAFE_INTEGER ||
    (plan.kind === "lattice" &&
      state.candidateTests === Number.MAX_SAFE_INTEGER)
  ) {
    throw new RangeError("point tiling: Points counters exceed safe integers");
  }
  state.attempts++;
  if (!pointTilingContains(plan, sourceX, sourceY, sourceZ, sourceW)) return 0;
  state.accepted++;
  let emitted: number;
  if (plan.kind === "finite") {
    const mask = finiteStabilizerMask(
      plan.tiling.info,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
    );
    const candidates = plan.representativesByWallMask[mask].length;
    let quota: number;
    if (plan.tiling.info.order <= POINT_TILING_POINTS_FANOUT_CAP) {
      quota = candidates;
    } else {
      const numerator =
        state.quotaRemainder + POINT_TILING_POINTS_FANOUT_CAP * candidates;
      quota = Math.floor(numerator / plan.tiling.info.order);
      state.quotaRemainder = numerator - quota * plan.tiling.info.order;
    }
    quota = Math.min(quota, candidates, outputRemaining);
    if (state.emitted > Number.MAX_SAFE_INTEGER - quota) {
      throw new RangeError(
        "point tiling: Points emitted counter exceeds safe integer",
      );
    }
    emitted = visitFinitePoints(
      plan,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
      quota,
      state,
      visitor,
    );
  } else {
    emitted = visitLatticePoints(
      plan,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
      state,
      visitor,
    );
  }
  state.emitted += emitted;
  return emitted;
}

/** One production-shaped, allocation-free source attempt. Every attempt banks
 * one credit; an accepted source spends at most `fanoutCap`, leaving any
 * remainder for later acceptances. The return value is emitted callbacks;
 * membership and selection deltas remain in caller-owned `state`. */
export function visitPointTilingAttemptBounded(
  plan: PointTilingPlan,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
  sourceW: number,
  fanoutCap: number,
  state: PointTilingCursorState,
  visitor: PointTilingImageVisitor,
  latticeProposal?: LatticePointTilingProposal,
): number {
  if (!Number.isSafeInteger(fanoutCap) || fanoutCap <= 0) {
    throw new RangeError("point tiling: fanoutCap must be a positive integer");
  }
  validateCursorState(state);
  if (plan.kind === "finite" && latticeProposal !== undefined) {
    throw new RangeError(
      "point tiling: a lattice proposal cannot select finite-group images",
    );
  }
  if (
    state.credit === Number.MAX_SAFE_INTEGER ||
    state.attempts === Number.MAX_SAFE_INTEGER
  ) {
    throw new RangeError("point tiling: attempt counters exceed safe integers");
  }
  state.attempts++;
  state.credit++;
  if (!pointTilingContains(plan, sourceX, sourceY, sourceZ, sourceW)) {
    return 0;
  }
  if (state.accepted === Number.MAX_SAFE_INTEGER) {
    throw new RangeError("point tiling: accepted counter exceeds safe integer");
  }
  let candidates: number;
  let latticeCdf: LatticePointTilingCdf | undefined;
  if (plan.kind === "finite") {
    const mask = finiteStabilizerMask(
      plan.tiling.info,
      sourceX,
      sourceY,
      sourceZ,
      sourceW,
    );
    candidates = plan.representativesByWallMask[mask].length;
  } else {
    const mask = latticeStabilizerMask(plan, sourceX, sourceZ, sourceW);
    latticeCdf = (latticeProposal ?? plan).cdfByWallMask[mask];
    if (!latticeCdf) {
      throw new RangeError(
        "point tiling: lattice proposal is missing a stabilizer-mask CDF",
      );
    }
    candidates = latticeCdf.cellOrdinals.length;
  }
  const selected = Math.min(state.credit, candidates, fanoutCap);
  if (
    state.selected > Number.MAX_SAFE_INTEGER - selected ||
    state.emitted > Number.MAX_SAFE_INTEGER - selected
  ) {
    throw new RangeError(
      "point tiling: cumulative counters exceed safe integers",
    );
  }
  state.accepted++;
  state.credit -= selected;
  const emitted =
    plan.kind === "finite"
      ? visitFiniteBounded(
          plan,
          sourceX,
          sourceY,
          sourceZ,
          sourceW,
          selected,
          state.cursor,
          visitor,
        )
      : visitLatticeBounded(
          plan,
          sourceX,
          sourceY,
          sourceZ,
          sourceW,
          selected,
          latticeProposal === undefined
            ? state.cursor
            : (state.cursor + selected) >>> 0,
          visitor,
          latticeCdf!,
        );
  state.cursor = (state.cursor + selected) >>> 0;
  state.selected += selected;
  state.emitted += emitted;
  return emitted;
}

export function pointTilingPointsAttemptLimit(requested: number): number {
  if (!Number.isSafeInteger(requested) || requested < 0) {
    throw new RangeError(
      "point tiling: requested point count must be a non-negative safe integer",
    );
  }
  const limit = requested * POINT_TILING_POINTS_ATTEMPT_FACTOR;
  if (!Number.isSafeInteger(limit)) {
    throw new RangeError(
      "point tiling: point attempt limit exceeds safe integer",
    );
  }
  return limit;
}

export function pointTilingStatus(
  requested: number,
  produced: number,
): PointTilingStatus {
  if (
    !Number.isSafeInteger(requested) ||
    requested < 0 ||
    !Number.isSafeInteger(produced) ||
    produced < 0
  ) {
    throw new RangeError(
      "point tiling: requested and produced counts must be non-negative safe integers",
    );
  }
  if (produced >= requested) return "complete";
  if (produced === 0) return "empty";
  return "underfilled";
}
