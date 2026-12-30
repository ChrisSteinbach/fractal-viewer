import { shapeMeshIds } from "../shape/shapes";
import {
  isResolvedLatticeTiling,
  isCanonicalResolvedLatticeTiling,
  LATTICE_TILING_CODE,
  TILING_GROUP_INFO,
  tilingGroupCode,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
} from "../shape/tiling";
import type { Vec3 } from "../shape/vec";

import {
  SURFACE_GPU_SCHEDULE_MAX_DEPTH,
  SURFACE_GPU_UNIFORM_MAP_SLOTS,
  SURFACE_COMPUTE_MAX_MAPS,
} from "./surface-de-gpu-layout";

interface CondensationWireEmitter {
  shadeIndex: number;
}

interface CondensationWireDE {
  maps: readonly unknown[];
  schedule?: SurfaceScheduleWire | null;
  chaos?: SurfaceChaosWire | null;
  condensation?: {
    emitters: readonly CondensationWireEmitter[];
    depthBand: { minDepth: number; maxDepth: number };
  };
}

interface SurfaceChaosWire {
  predecessorMasks: ArrayLike<number>;
  activeStateCount: number;
}

interface SurfaceChaosWireInfo {
  predecessorMasks: Uint32Array;
  activeStateCount: number;
}

export function surfaceChaosWireInfo(
  de: {
    chaos?: SurfaceChaosWire | null;
  },
  /** The state-record cap the caller's wire carries — see
   * {@link validateSurfacePhysicalMapCount}'s own parameter for the split. */
  cap: number = SURFACE_GPU_UNIFORM_MAP_SLOTS,
): SurfaceChaosWireInfo | null {
  const chaos = de.chaos;
  if (!chaos || chaos.activeStateCount === 0) return null;
  if (
    !Number.isInteger(chaos.activeStateCount) ||
    chaos.activeStateCount < 1 ||
    chaos.activeStateCount > cap
  ) {
    throw new RangeError(
      `surface-de-gpu: chaos activeStateCount ${chaos.activeStateCount} is outside 1..${cap}`,
    );
  }
  if (chaos.predecessorMasks.length !== chaos.activeStateCount) {
    throw new RangeError(
      `surface-de-gpu: chaos needs exactly ${chaos.activeStateCount} predecessor masks; ` +
        `found ${chaos.predecessorMasks.length}`,
    );
  }
  const validBits =
    chaos.activeStateCount === 32
      ? 0xffffffff
      : (2 ** chaos.activeStateCount - 1) >>> 0;
  const predecessorMasks = new Uint32Array(chaos.activeStateCount);
  for (let i = 0; i < chaos.activeStateCount; i++) {
    const mask = chaos.predecessorMasks[i];
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xffffffff) {
      throw new RangeError(
        `surface-de-gpu: chaos predecessor mask ${i} is not a u32 (${mask})`,
      );
    }
    const u32 = mask >>> 0;
    if ((u32 & ~validBits) !== 0) {
      throw new RangeError(
        `surface-de-gpu: chaos predecessor mask ${i} references a state outside 0..${chaos.activeStateCount - 1}`,
      );
    }
    predecessorMasks[i] = u32;
  }
  return { predecessorMasks, activeStateCount: chaos.activeStateCount };
}

interface SurfaceScheduleWireMap3 {
  invM: ArrayLike<number>;
  invT: ArrayLike<number>;
  sigmaMin: number;
  foldRadii?: { minR: number; fixedR: number; wall: number };
}

interface SurfaceScheduleWireBound3 {
  center: Vec3;
  radius: number;
  escapeRadius: number;
}

interface SurfaceScheduleWireBound4 {
  radius: number;
  escapeRadius: number;
}

interface SurfaceScheduleWire {
  maps: readonly SurfaceScheduleWireMap3[];
  depth: number;
  bounds: readonly (SurfaceScheduleWireBound3 | SurfaceScheduleWireBound4)[];
}

interface SurfaceScheduleWireInfo {
  mapCount: number;
  depth: number;
  bounds: SurfaceScheduleWire["bounds"];
}

export function surfaceScheduleWireInfo(de: {
  maps: readonly unknown[];
  schedule?: SurfaceScheduleWire | null;
  condensation?: { emitters: readonly unknown[] };
}): SurfaceScheduleWireInfo | null {
  const schedule = de.schedule;
  // Prepared zero-depth/empty schedules are the identity representation.
  // Treating them as absent is what preserves the old buffers byte for byte.
  if (!schedule || schedule.depth === 0 || schedule.maps.length === 0) {
    return null;
  }
  if (de.maps.length < 1 && !de.condensation?.emitters.length) {
    throw new RangeError(
      "surface-de-gpu: a hybrid schedule requires recursive A maps or condensation emitters",
    );
  }
  if (
    !Number.isInteger(schedule.depth) ||
    schedule.depth < 1 ||
    schedule.depth > SURFACE_GPU_SCHEDULE_MAX_DEPTH
  ) {
    throw new RangeError(
      `surface-de-gpu: schedule depth ${schedule.depth} is outside 1..${SURFACE_GPU_SCHEDULE_MAX_DEPTH}`,
    );
  }
  if (schedule.bounds.length < schedule.depth + 1) {
    throw new RangeError(
      `surface-de-gpu: schedule depth ${schedule.depth} needs bounds[0..${schedule.depth}]; ` +
        `found ${schedule.bounds.length}`,
    );
  }
  return {
    mapCount: schedule.maps.length,
    depth: schedule.depth,
    bounds: schedule.bounds,
  };
}

export function validateSurfacePhysicalMapCount(
  de: {
    maps: readonly unknown[];
    schedule?: SurfaceScheduleWire | null;
    condensation?: { emitters: readonly unknown[] };
  },
  emitterCount = 0,
  /** The record cap the caller's wire carries: {@link
   * SURFACE_COMPUTE_MAX_MAPS} for the production storage packers (both
   * dimensions — the capacity surface-eligibility's records/links gates
   * admit), the fixed-24 uniform probe (SURFACE_GPU_UNIFORM_MAP_SLOTS)
   * only for a mapsUniform pipeline's pack. */
  cap: number = SURFACE_COMPUTE_MAX_MAPS,
): void {
  const scheduleCount = surfaceScheduleWireInfo(de)?.mapCount ?? 0;
  const recordCount = de.maps.length + scheduleCount + emitterCount;
  if (recordCount > cap) {
    throw new RangeError(
      `surface-de-gpu: surface needs ${recordCount} physical map/emitter records; ` +
        `the low-level cap is ${cap}`,
    );
  }
}

interface CondensationWireInfo {
  emitterCount: number;
  shadeCount: number;
  depthMin: number;
  depthMax: number;
}

/** Validate the compact low-level wire shared by params and map packing.
 * Emitters themselves are symmetry-expanded records, while shade slots are
 * unique by base emitter and must be the contiguous suffix after maps. */
export function condensationWireInfo(
  de: CondensationWireDE,
  cap: number = SURFACE_GPU_UNIFORM_MAP_SLOTS,
): CondensationWireInfo | null {
  const condensation = de.condensation;
  if (!condensation || condensation.emitters.length === 0) return null;
  validateSurfacePhysicalMapCount(de, condensation.emitters.length, cap);
  const shadeIndices = new Set<number>();
  for (const emitter of condensation.emitters) {
    if (!Number.isInteger(emitter.shadeIndex)) {
      throw new RangeError(
        `surface-de-gpu: condensation shade index ${emitter.shadeIndex} is not an integer`,
      );
    }
    shadeIndices.add(emitter.shadeIndex);
  }
  const sortedShades = [...shadeIndices].sort((a, b) => a - b);
  for (let i = 0; i < sortedShades.length; i++) {
    const expected = de.maps.length + i;
    if (sortedShades[i] !== expected) {
      throw new RangeError(
        `surface-de-gpu: condensation shade slots must be the contiguous ` +
          `suffix [${de.maps.length}, ${de.maps.length + sortedShades.length}); ` +
          `found ${sortedShades.join(", ")}`,
      );
    }
  }
  const shadeCount = de.maps.length + sortedShades.length;
  if (shadeCount > cap) {
    throw new RangeError(
      `surface-de-gpu: condensation needs ${shadeCount} unique shade slots; ` +
        `the low-level cap is ${cap}`,
    );
  }
  return {
    emitterCount: condensation.emitters.length,
    shadeCount,
    depthMin: Math.min(
      0xffffffff,
      Math.max(0, condensation.depthBand.minDepth),
    ),
    depthMax: Math.min(
      0xffffffff,
      Math.max(0, condensation.depthBand.maxDepth),
    ),
  };
}

export function writeSurfaceScheduleBlock(
  view: DataView,
  offset: number,
  schedule: SurfaceScheduleWireInfo,
  dimension: 3 | 4,
): void {
  view.setUint32(offset, schedule.mapCount, true);
  view.setUint32(offset + 4, schedule.depth, true);
  for (let level = 1; level <= SURFACE_GPU_SCHEDULE_MAX_DEPTH; level++) {
    const bound = schedule.bounds[Math.min(level, schedule.depth)];
    const at = offset + 16 + (level - 1) * 16;
    if (dimension === 3) {
      const bound3 = bound as SurfaceScheduleWireBound3;
      writeVec3(view, at, bound3.center);
      view.setFloat32(at + 12, bound3.radius, true);
    } else {
      // 4D scheduled bounds remain origin-centred, like the classic 4D
      // certificate. Use the same xyz+radius representation as 3D so the
      // WGSL helper is dimension-agnostic.
      view.setFloat32(at + 12, bound.radius, true);
    }
  }
}

export function writeCondensationBlock(
  view: DataView,
  offset: number,
  info: CondensationWireInfo,
): void {
  view.setUint32(offset, info.emitterCount, true);
  view.setUint32(offset + 4, info.depthMin, true);
  view.setUint32(offset + 8, info.depthMax, true);
  view.setUint32(offset + 12, info.shadeCount, true);
}

export function writeSurfaceChaosBlock(
  view: DataView,
  offset: number,
  chaos: SurfaceChaosWireInfo,
): void {
  for (let i = 0; i < chaos.predecessorMasks.length; i++) {
    view.setUint32(offset + i * 4, chaos.predecessorMasks[i], true);
  }
}

type SurfaceTilingWireInfo =
  | {
      kind: "finite";
      code: number;
      tiling: ResolvedFiniteTiling;
    }
  | {
      kind: "lattice";
      code: typeof LATTICE_TILING_CODE;
      h: number;
      tiling: ResolvedLatticeTiling;
    };

/** Validate and transfer the resolver's tiling answer. The packer and source
 * generator both call this ONE defensive seam. The finite branch retains its
 * canonical-table and dimension checks; the lattice branch instead pins the
 * resolver-owned `h = cellScale * radius` invariant. Both reject mesh clips
 * because this compile-gated source path has no mesh-atlas binding. Codes come
 * from `tiling.ts`; no GPU mirror re-derives the document mapping. */
export function surfaceTilingWireInfo(
  tiling: ResolvedTiling | null | undefined,
  dimension: 3 | 4,
): SurfaceTilingWireInfo | null {
  if (!tiling) return null;
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new Error(
      "surface-de-gpu: mesh-bearing tiling clips are unsupported; tiling " +
        "accepts analytic ShapeSpecs only",
    );
  }
  if (isResolvedLatticeTiling(tiling)) {
    if (!isCanonicalResolvedLatticeTiling(tiling)) {
      throw new Error(
        "surface-de-gpu: lattice tiling must be the canonical resolveTiling result",
      );
    }
    return {
      kind: "lattice",
      code: LATTICE_TILING_CODE,
      h: tiling.h,
      tiling,
    };
  }
  if (
    tiling.info !== TILING_GROUP_INFO[tiling.group] ||
    tiling.info.id !== tiling.group
  ) {
    throw new Error(
      "surface-de-gpu: tiling must be the canonical resolveTiling result",
    );
  }
  if (tiling.info.dim !== dimension) {
    throw new Error(
      `surface-de-gpu: tiling group ${tiling.group} is ${tiling.info.dim}D, ` +
        `but this is a ${dimension}D core`,
    );
  }
  return {
    kind: "finite",
    code: tilingGroupCode(tiling.group),
    tiling,
  };
}

/** The lattice resolver's radius must be the exact estimator authority whose
 * corresponding params field the generated wrapper reads. Otherwise `h` and
 * the mandatory ball term would describe different canonical cells. */
export function validateSurfaceLatticeRadius(
  info: SurfaceTilingWireInfo | null,
  authorityRadius: number,
): void {
  if (info?.kind === "lattice" && info.tiling.radius !== authorityRadius) {
    throw new Error(
      `surface-de-gpu: lattice radius ${info.tiling.radius} does not match ` +
        `the estimator authority ${authorityRadius}`,
    );
  }
}

export function writeSurfaceTilingBlock(
  view: DataView,
  offset: number,
  tiling: SurfaceTilingWireInfo,
): void {
  view.setUint32(offset, tiling.code, true);
  if (tiling.kind === "lattice") {
    view.setFloat32(offset + 4, tiling.h, true);
    // Renderer-only outer radius in world units. The tail's third word was
    // zero pad before the lattice arm existed; finite tails still leave it
    // zero. The fourth word remains frozen zero pad — fade onset is a
    // source-generation policy derived from the authority radius, so merely
    // choosing a presentation constant cannot alter the params ABI.
    view.setFloat32(offset + 8, tiling.tiling.presentation.outerRadius, true);
  }
}

export function writeVec3(view: DataView, offset: number, v: Vec3): void {
  view.setFloat32(offset, v[0], true);
  view.setFloat32(offset + 4, v[1], true);
  view.setFloat32(offset + 8, v[2], true);
}
