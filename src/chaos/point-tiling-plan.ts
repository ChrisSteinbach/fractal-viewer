/**
 * What a point-image plan is, built once per tiling: the resource limits, the
 * finite groups' matrices and stabilizer cosets, and the lattice cells with their
 * presentation ceilings and proposal CDFs. Nothing here walks a source point;
 * `point-tiling.ts` does.
 */

import {
  LATTICE_PRESENTATION_FADE_START_MULT,
  LATTICE_PRESENTATION_RADIUS_MULT,
  latticePresentationVisibility,
} from "../shape/lattice-march";
import { shapeSdf } from "../shape/shapes";
import type { ShapeSpec } from "../shape/types";
import {
  TILING_GROUP_INFO,
  isCanonicalResolvedLatticeTiling,
  isResolvedLatticeTiling,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
  type TilingGroupInfo,
} from "../shape/tiling";

export const POINT_TILING_POINTS_FANOUT_CAP = 256;
export const POINT_TILING_ACCUMULATION_FANOUT_CAP = 32;
export const POINT_TILING_POINTS_ATTEMPT_FACTOR = 8;
export const POINT_TILING_PLAN_MEMORY_CAP_BYTES = 256 * 1024;
export const POINT_TILING_MAX_LATTICE_CELLS = 739;
/** Worst continuous-CDF proposal mass which a K=1 wrapping-u32 phase grid
 * may not sample. K strata reduce the bound by K. */
export const POINT_TILING_MAX_LATTICE_CURSOR_MASS_ERROR =
  POINT_TILING_MAX_LATTICE_CELLS / 0x1_0000_0000;

const MATRIX_NEAR_EPS = 2e-10;
const MATRIX_KEY_SCALE = 1e8;

export type PointTilingDimension = 3 | 4;

export interface FinitePointTilingPlan {
  kind: "finite";
  dimension: PointTilingDimension;
  tiling: ResolvedFiniteTiling;
  /** Cached deterministic BFS closure, identity first. Treat entries read-only. */
  matrices: readonly Float64Array[];
  /** Right-coset representatives indexed by the active-simple-wall bit mask. */
  representativesByWallMask: readonly Uint16Array[];
  memoryBytes: number;
}

export interface LatticePointTilingCdf {
  /** Ordinals into the plan's flattened `cells` table. */
  cellOrdinals: Uint16Array;
  /** Strictly increasing f64 CPU CDF; the final live entry is exactly 1.
   * A later GPU packer owns and must prove its quantized representation. */
  cumulative: Float64Array;
  /** Sum of the exact CPU ceilings retained in this proposal table. */
  upperTotal: number;
}

export interface LatticePointTilingPlan {
  kind: "lattice";
  dimension: PointTilingDimension;
  tiling: ResolvedLatticeTiling;
  repeatedAxes: 2 | 3;
  /** Signed integer tuples, flattened by cell then repeated axis. */
  cells: Int16Array;
  /** Source-independent exact CPU visibility ceiling. */
  upper: Float64Array;
  /** CDF variants for every x/z[/w] canonical-wall stabilizer mask. */
  cdfByWallMask: readonly LatticePointTilingCdf[];
  memoryBytes: number;
}

/**
 * A consumer-specific lattice proposal over the SAME raw cells as a
 * {@link LatticePointTilingPlan}. The plan's `upper` table remains the
 * source-independent presentation ceiling; this object only changes how a
 * bounded consumer spends its samples. One CDF per canonical-wall mask keeps
 * the plan's exact stabilizer de-duplication on measure-zero seam sources.
 *
 * A proposal may be empty for every mask. That is a real bounded result (for
 * example, a settled 4D slice which cannot see any carrier cell), never a
 * reason to fall back to untiled output.
 */
export interface LatticePointTilingProposal {
  cdfByWallMask: readonly LatticePointTilingCdf[];
}

export type PointTilingPlan = FinitePointTilingPlan | LatticePointTilingPlan;

interface FiniteGroupCache {
  matrices: readonly Float64Array[];
  representativesByWallMask: readonly Uint16Array[];
  memoryBytes: number;
}

const FINITE_GROUP_CACHE = new Map<string, FiniteGroupCache>();

function identity(dimension: number): Float64Array {
  const matrix = new Float64Array(dimension * dimension);
  for (let axis = 0; axis < dimension; axis++) {
    matrix[axis * dimension + axis] = 1;
  }
  return matrix;
}

function reflectionMatrix(info: TilingGroupInfo, wall: number): Float64Array {
  const matrix = identity(info.dim);
  const base = wall * info.dim;
  for (let row = 0; row < info.dim; row++) {
    for (let column = 0; column < info.dim; column++) {
      matrix[row * info.dim + column] -=
        2 * info.roots[base + row] * info.roots[base + column];
    }
  }
  return matrix;
}

function multiplyMatrices(
  a: Float64Array,
  b: Float64Array,
  dimension: number,
): Float64Array {
  const product = new Float64Array(dimension * dimension);
  for (let row = 0; row < dimension; row++) {
    for (let column = 0; column < dimension; column++) {
      let value = 0;
      for (let inner = 0; inner < dimension; inner++) {
        value += a[row * dimension + inner] * b[inner * dimension + column];
      }
      product[row * dimension + column] = value;
    }
  }
  return product;
}

function matricesNear(a: Float64Array, b: Float64Array): boolean {
  for (let index = 0; index < a.length; index++) {
    if (Math.abs(a[index] - b[index]) > MATRIX_NEAR_EPS) return false;
  }
  return true;
}

function matrixKey(matrix: Float64Array): string {
  let key = "";
  for (let index = 0; index < matrix.length; index++) {
    if (index !== 0) key += ",";
    key += String(Math.round(matrix[index] * MATRIX_KEY_SCALE));
  }
  return key;
}

function matrixIndex(
  matrix: Float64Array,
  matrices: readonly Float64Array[],
  indexByKey: ReadonlyMap<string, readonly number[]>,
): number {
  const bucket = indexByKey.get(matrixKey(matrix));
  if (bucket) {
    for (const index of bucket) {
      if (matricesNear(matrix, matrices[index])) return index;
    }
  }
  // A rounded key may straddle its last decimal at the closure boundary.
  // This slow fallback runs only while constructing a cached plan.
  for (let index = 0; index < matrices.length; index++) {
    if (matricesNear(matrix, matrices[index])) return index;
  }
  return -1;
}

function buildMatrixIndex(
  matrices: readonly Float64Array[],
): Map<string, number[]> {
  const result = new Map<string, number[]>();
  for (let index = 0; index < matrices.length; index++) {
    const key = matrixKey(matrices[index]);
    const bucket = result.get(key);
    if (bucket) bucket.push(index);
    else result.set(key, [index]);
  }
  return result;
}

function buildGroupMatrices(info: TilingGroupInfo): {
  matrices: Float64Array[];
  generators: Float64Array[];
} {
  const generators = Array.from({ length: info.dim }, (_, wall) =>
    reflectionMatrix(info, wall),
  );
  const matrices = [identity(info.dim)];
  for (let head = 0; head < matrices.length; head++) {
    for (const generator of generators) {
      const next = multiplyMatrices(matrices[head], generator, info.dim);
      if (!matrices.some((matrix) => matricesNear(matrix, next))) {
        matrices.push(next);
        if (matrices.length > info.order) {
          throw new Error(
            `point tiling: ${info.id} matrix closure exceeded order ${info.order}`,
          );
        }
      }
    }
  }
  if (matrices.length !== info.order) {
    throw new Error(
      `point tiling: ${info.id} matrix closure has ${matrices.length} elements, expected ${info.order}`,
    );
  }
  return { matrices, generators };
}

function subgroupIndices(
  info: TilingGroupInfo,
  wallMask: number,
  matrices: readonly Float64Array[],
  generators: readonly Float64Array[],
  indexByKey: ReadonlyMap<string, readonly number[]>,
): number[] {
  const seen = new Uint8Array(matrices.length);
  const subgroup = [0];
  seen[0] = 1;
  for (let head = 0; head < subgroup.length; head++) {
    for (let wall = 0; wall < info.dim; wall++) {
      if ((wallMask & (1 << wall)) === 0) continue;
      const product = multiplyMatrices(
        matrices[subgroup[head]],
        generators[wall],
        info.dim,
      );
      const index = matrixIndex(product, matrices, indexByKey);
      if (index < 0) {
        throw new Error(`point tiling: ${info.id} subgroup escaped closure`);
      }
      if (seen[index] === 0) {
        seen[index] = 1;
        subgroup.push(index);
      }
    }
  }
  return subgroup;
}

function cosetRepresentatives(
  info: TilingGroupInfo,
  wallMask: number,
  matrices: readonly Float64Array[],
  generators: readonly Float64Array[],
  indexByKey: ReadonlyMap<string, readonly number[]>,
): Uint16Array {
  const subgroup = subgroupIndices(
    info,
    wallMask,
    matrices,
    generators,
    indexByKey,
  );
  const claimed = new Uint8Array(matrices.length);
  const representatives: number[] = [];
  for (let group = 0; group < matrices.length; group++) {
    if (claimed[group] !== 0) continue;
    representatives.push(group);
    for (const stabilizer of subgroup) {
      const product = multiplyMatrices(
        matrices[group],
        matrices[stabilizer],
        info.dim,
      );
      const index = matrixIndex(product, matrices, indexByKey);
      if (index < 0) {
        throw new Error(`point tiling: ${info.id} coset escaped closure`);
      }
      claimed[index] = 1;
    }
  }
  if (representatives.length * subgroup.length !== matrices.length) {
    throw new Error(
      `point tiling: ${info.id} stabilizer cosets do not partition G`,
    );
  }
  return Uint16Array.from(representatives);
}

function finiteGroupCache(info: TilingGroupInfo): FiniteGroupCache {
  const cached = FINITE_GROUP_CACHE.get(info.id);
  if (cached) return cached;
  const { matrices, generators } = buildGroupMatrices(info);
  const indexByKey = buildMatrixIndex(matrices);
  const representativesByWallMask = Array.from(
    { length: 1 << info.dim },
    (_, wallMask) =>
      cosetRepresentatives(info, wallMask, matrices, generators, indexByKey),
  );
  const memoryBytes =
    matrices.reduce((bytes, matrix) => bytes + matrix.byteLength, 0) +
    representativesByWallMask.reduce(
      (bytes, representatives) => bytes + representatives.byteLength,
      0,
    );
  if (memoryBytes > POINT_TILING_PLAN_MEMORY_CAP_BYTES) {
    throw new Error(
      `point tiling: ${info.id} plan requires ${memoryBytes} bytes, cap is ${POINT_TILING_PLAN_MEMORY_CAP_BYTES}`,
    );
  }
  const result: FiniteGroupCache = {
    matrices: Object.freeze(matrices),
    representativesByWallMask: Object.freeze(representativesByWallMask),
    memoryBytes,
  };
  FINITE_GROUP_CACHE.set(info.id, result);
  return result;
}

function assertAnalyticClip(clip: ShapeSpec | undefined): void {
  if (!clip) return;
  if (clip.parts.some((part) => part.primitive.kind === "mesh")) {
    throw new Error(
      "point tiling: mesh-backed clips are refused; canonical membership supports analytic clips only",
    );
  }
  // Validate the flat CSG structure now rather than during the first hot query.
  shapeSdf(clip, 0, 0, 0);
}

function validateFiniteTiling(
  tiling: ResolvedFiniteTiling,
  dimension: PointTilingDimension,
): void {
  const canonical = TILING_GROUP_INFO[tiling.group];
  if (tiling.info !== canonical) {
    throw new Error(
      "point tiling: finite tiling must carry its canonical TILING_GROUP_INFO entry",
    );
  }
  if (tiling.info.dim !== dimension) {
    throw new Error(
      `point tiling: ${tiling.group} is ${tiling.info.dim}D, not ${dimension}D`,
    );
  }
  assertAnalyticClip(tiling.clip);
}

function validateLatticeTiling(tiling: ResolvedLatticeTiling): void {
  if (!isCanonicalResolvedLatticeTiling(tiling)) {
    throw new Error(
      "point tiling: lattice plan requires the canonical resolveTiling result",
    );
  }
  if (
    tiling.presentation.fadeStartRadius !==
      tiling.radius * LATTICE_PRESENTATION_FADE_START_MULT ||
    tiling.presentation.outerRadius !==
      tiling.radius * LATTICE_PRESENTATION_RADIUS_MULT
  ) {
    throw new Error(
      "point tiling: point-family lattice presentation is frozen at 8R -> 10R",
    );
  }
  assertAnalyticClip(tiling.clip);
}

function repeatedAxes(dimension: PointTilingDimension): 2 | 3 {
  return dimension === 3 ? 2 : 3;
}

export function cellIndexAt(
  cells: Int16Array,
  repeated: number,
  cell: number,
  axis: number,
): number {
  return cells[cell * repeated + axis];
}

export function cellIsStabilizedDuplicate(
  cells: Int16Array,
  repeated: number,
  cell: number,
  wallMask: number,
): boolean {
  for (let axis = 0; axis < repeated; axis++) {
    if (
      (wallMask & (1 << axis)) !== 0 &&
      Math.abs(cellIndexAt(cells, repeated, cell, axis)) % 2 === 1
    ) {
      return true;
    }
  }
  return false;
}

function buildLatticeCdf(
  cells: Int16Array,
  proposalWeight: Float64Array,
  repeated: number,
  wallMask: number,
  allowEmpty = false,
): LatticePointTilingCdf {
  const ordinals: number[] = [];
  for (let cell = 0; cell < proposalWeight.length; cell++) {
    if (cellIsStabilizedDuplicate(cells, repeated, cell, wallMask)) continue;
    if (proposalWeight[cell] <= 0) continue;
    ordinals.push(cell);
  }
  if (ordinals.length === 0) {
    if (!allowEmpty) {
      throw new Error("point tiling: lattice proposal CDF has no finite mass");
    }
    return {
      cellOrdinals: new Uint16Array(0),
      cumulative: new Float64Array(0),
      upperTotal: 0,
    };
  }
  // Add ceilings from smallest to largest. With at most 739 terms, every
  // positive addend remains representable relative to the partial f64 sum;
  // this retains tiny carrier-edge mass without a zero-width CPU interval.
  // The u32 phase-grid discrepancy is separately bounded by the exported
  // POINT_TILING_MAX_LATTICE_CURSOR_MASS_ERROR. Cell ordinal breaks equal-
  // weight ties deterministically.
  ordinals.sort((a, b) => proposalWeight[a] - proposalWeight[b] || a - b);
  let upperTotal = 0;
  for (const cell of ordinals) upperTotal += proposalWeight[cell];
  if (!(upperTotal > 0) || !Number.isFinite(upperTotal)) {
    throw new Error("point tiling: lattice proposal CDF has no finite mass");
  }
  const cumulative = new Float64Array(ordinals.length);
  let running = 0;
  let previous = 0;
  for (let index = 0; index < ordinals.length; index++) {
    running += proposalWeight[ordinals[index]];
    const normalized = running / upperTotal;
    if (!(normalized > previous)) {
      throw new Error("point tiling: lattice proposal CDF lost positive mass");
    }
    cumulative[index] = normalized;
    previous = normalized;
  }
  return {
    cellOrdinals: Uint16Array.from(ordinals),
    cumulative,
    upperTotal,
  };
}

/**
 * Build a bounded lattice proposal by multiplying the plan's exact
 * presentation ceilings by one non-negative consumer ceiling per cell.
 * Products below `minimumProduct` are omitted; equality stays live. The
 * caller proves those omitted products cannot pass its own contribution
 * gate. Empty per-mask tables are deliberately valid.
 */
export function createLatticePointTilingProposal(
  plan: LatticePointTilingPlan,
  multipliers: Float64Array,
  minimumProduct = 0,
): LatticePointTilingProposal {
  if (multipliers.length !== plan.upper.length) {
    throw new RangeError(
      `point tiling: lattice proposal has ${multipliers.length} multipliers for ${plan.upper.length} cells`,
    );
  }
  if (!Number.isFinite(minimumProduct) || minimumProduct < 0) {
    throw new RangeError(
      "point tiling: lattice proposal minimum product must be finite and non-negative",
    );
  }
  const products = new Float64Array(plan.upper.length);
  for (let cell = 0; cell < products.length; cell++) {
    const multiplier = multipliers[cell];
    if (!Number.isFinite(multiplier) || multiplier < 0) {
      throw new RangeError(
        "point tiling: lattice proposal multipliers must be finite and non-negative",
      );
    }
    const product = plan.upper[cell] * multiplier;
    products[cell] = product < minimumProduct ? 0 : product;
  }
  return {
    cdfByWallMask: Object.freeze(
      Array.from({ length: 1 << plan.repeatedAxes }, (_, mask) =>
        buildLatticeCdf(plan.cells, products, plan.repeatedAxes, mask, true),
      ),
    ),
  };
}

function buildLatticePlan(
  tiling: ResolvedLatticeTiling,
  dimension: PointTilingDimension,
): LatticePointTilingPlan {
  validateLatticeTiling(tiling);
  const repeated = repeatedAxes(dimension);
  const { radius, h, presentation } = tiling;
  const indexRadius = (presentation.outerRadius + radius) / (2 * h);
  const maxIndex = Math.floor(indexRadius);
  const tuples: number[] = [];
  const prefix = new Int16Array(repeated);
  const walk = (axis: number): void => {
    if (axis === repeated) {
      let radiusSquared = 0;
      for (let i = 0; i < repeated; i++) {
        radiusSquared += prefix[i] * prefix[i];
      }
      if (radiusSquared <= indexRadius * indexRadius) {
        for (let i = 0; i < repeated; i++) tuples.push(prefix[i]);
      }
      return;
    }
    for (let index = -maxIndex; index <= maxIndex; index++) {
      prefix[axis] = index;
      walk(axis + 1);
    }
  };
  walk(0);
  if (tuples.length / repeated > POINT_TILING_MAX_LATTICE_CELLS) {
    throw new Error(
      `point tiling: lattice plan has ${tuples.length / repeated} cells, cap is ${POINT_TILING_MAX_LATTICE_CELLS}`,
    );
  }
  const allCells = Int16Array.from(tuples);
  const allUpper = new Float64Array(tuples.length / repeated);
  const liveOrdinals: number[] = [];
  for (let cell = 0; cell < allUpper.length; cell++) {
    let indexRadiusSquared = 0;
    for (let axis = 0; axis < repeated; axis++) {
      const index = cellIndexAt(allCells, repeated, cell, axis);
      indexRadiusSquared += index * index;
    }
    const centerRadius = 2 * h * Math.sqrt(indexRadiusSquared);
    const lowerRadius = Math.max(0, centerRadius - radius);
    const upper = latticePresentationVisibility(
      lowerRadius,
      presentation.fadeStartRadius,
      presentation.outerRadius,
    );
    if (upper > 0) {
      liveOrdinals.push(cell);
      allUpper[cell] = upper;
    }
  }
  const cells = new Int16Array(liveOrdinals.length * repeated);
  const upper = new Float64Array(liveOrdinals.length);
  for (let target = 0; target < liveOrdinals.length; target++) {
    const source = liveOrdinals[target];
    for (let axis = 0; axis < repeated; axis++) {
      cells[target * repeated + axis] = cellIndexAt(
        allCells,
        repeated,
        source,
        axis,
      );
    }
    upper[target] = allUpper[source];
  }
  if (upper.length > POINT_TILING_MAX_LATTICE_CELLS) {
    throw new Error(
      "point tiling: live lattice CDF exceeds the frozen cell cap",
    );
  }
  const cdfByWallMask = Array.from({ length: 1 << repeated }, (_, mask) =>
    buildLatticeCdf(cells, upper, repeated, mask),
  );
  const memoryBytes =
    cells.byteLength +
    upper.byteLength +
    cdfByWallMask.reduce(
      (bytes, cdf) =>
        bytes + cdf.cellOrdinals.byteLength + cdf.cumulative.byteLength,
      0,
    );
  if (memoryBytes > POINT_TILING_PLAN_MEMORY_CAP_BYTES) {
    throw new Error(
      `point tiling: lattice plan requires ${memoryBytes} bytes, cap is ${POINT_TILING_PLAN_MEMORY_CAP_BYTES}`,
    );
  }
  return {
    kind: "lattice",
    dimension,
    tiling,
    repeatedAxes: repeated,
    cells,
    upper,
    cdfByWallMask: Object.freeze(cdfByWallMask),
    memoryBytes,
  };
}

/** Resolve the one pure point-image plan. Absent tiling returns before any
 * cache lookup or allocation, preserving the classic caller path. */
export function resolvePointTilingPlan(
  tiling: ResolvedTiling | null | undefined,
  dimension: PointTilingDimension,
): PointTilingPlan | null {
  if (!tiling) return null;
  if (isResolvedLatticeTiling(tiling)) {
    return buildLatticePlan(tiling, dimension);
  }
  validateFiniteTiling(tiling, dimension);
  const cached = finiteGroupCache(tiling.info);
  return {
    kind: "finite",
    dimension,
    tiling,
    matrices: cached.matrices,
    representativesByWallMask: cached.representativesByWallMask,
    memoryBytes: cached.memoryBytes,
  };
}
