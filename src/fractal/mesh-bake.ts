/**
 * The conservative signed-distance bake, its transfer wire, its CPU sampler
 * and the z-slab atlas.
 *
 * A bake stores a LOWER bound on the mesh's signed distance at every lattice
 * node.  For lattice spacing `h`, let `r = sqrt(3) h / 2`, the cell
 * half-diagonal.  A node farther than `r` from the surface stores
 * `floor_f32(sd(node) - r)`.  A nearer node stores `floor_f32(-2r)`, which is
 * below `sd(node) - r` regardless of which side an edge/vertex tie chooses.
 * Manual trilinear interpolation remains conservative: for weights `w_i`,
 *
 *   sum w_i stored_i <= sum w_i sd(v_i) - r
 *                     <= sd(p) + sum w_i |v_i-p| - r
 *                     <= sd(p).
 *
 * The last inequality is the weighted RMS bound inside a cube.  Hardware
 * filtering is deliberately not part of the contract; shader consumers use
 * the atlas metadata below and eight explicit texel loads, exactly as
 * {@link sampleMeshSdf} does on the CPU. Outside the bake cube, sampling
 * returns the max of the clamped interpolation and distance to the cube:
 * both independently lower-bound distance to the contained mesh, while the
 * box term keeps far-away marching from stalling on a small border value.
 */
import {
  MESH_ASSET_IDS,
  isCatalogMeshAssetId,
  isCustomMeshAssetId,
  type CustomMeshAssetId,
  type MeshAssetId,
  type PreparedMeshAsset,
} from "./mesh-asset";
import { meshContainsPoint, meshUnsignedDistance } from "./mesh-query";
import {
  meshAsset,
  meshAssetCatalogIndex,
  residentMeshAsset,
} from "./mesh-registry";
import type { Vec3 } from "./types";

/**
 * Version of the node-lattice encoding consumed by CPU and GPU samplers.
 * Include this in any durable pre-bake/cache key. BVH implementation changes
 * do not require a bump when they reproduce the same exact triangle queries;
 * the version changes when padding, conservative bias, ordering or layout does.
 */
export const MESH_SDF_BAKE_VERSION = 1;

export interface MeshSdfBake {
  readonly version: typeof MESH_SDF_BAKE_VERSION;
  readonly mesh: PreparedMeshAsset;
  readonly resolution: number;
  /** x-fastest node lattice, `x + n * (y + n * z)`. */
  readonly values: Float32Array<ArrayBuffer>;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly cellSize: number;
  readonly cellRadius: number;
}

export interface MeshSdfAtlasEntry {
  readonly meshId: MeshAssetId;
  /** Dense scene-local selector emitted into shape shader source. */
  readonly shaderIndex: number;
  /** Stable bundled-catalog ordinal for diagnostics; -1 for local assets. */
  readonly catalogIndex: number;
  readonly zOffset: number;
  readonly resolution: number;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly cellSize: number;
  readonly cellRadius: number;
}

export interface MeshSdfAtlas {
  readonly version: typeof MESH_SDF_BAKE_VERSION;
  readonly resolution: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly values: Float32Array<ArrayBuffer>;
  readonly entries: readonly MeshSdfAtlasEntry[];
}

/** Structured-clone form of a derived conservative SDF bake. The source
 * geometry remains authoritative; this payload may be discarded and rebuilt
 * whenever its version or integrity checks fail. */
export interface SerializedMeshSdfBake {
  readonly meshId: CustomMeshAssetId;
  readonly version: typeof MESH_SDF_BAKE_VERSION;
  readonly resolution: number;
  readonly values: Float32Array<ArrayBuffer>;
  readonly min: Float64Array<ArrayBuffer>;
  readonly max: Float64Array<ArrayBuffer>;
  readonly cellSize: number;
  readonly cellRadius: number;
}

const F32 = new Float32Array(1);
const U32 = new Uint32Array(F32.buffer);

/** Largest finite float32 `<= value`, including negative values and -0. */
export function floorMeshValueToF32(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError("cannot floor non-finite mesh value");
  const rounded = Math.fround(value);
  if (rounded <= value) return rounded;
  F32[0] = rounded;
  // Positive f32 bit patterns increase with value; negative sign-magnitude
  // patterns run the other way.  -0 follows the negative arm.
  if (rounded > 0) U32[0] -= 1;
  else U32[0] += 1;
  return F32[0];
}

const BAKE_CACHE = new WeakMap<PreparedMeshAsset, Map<string, MeshSdfBake>>();

/** Whether the currently installed source identity already owns a bake at
 * `resolution`. Dependency hydration uses this with source residency so an
 * evicted/reinstalled source cannot trigger a synchronous cold bake later. */
export function hasMeshSdfBake(
  id: MeshAssetId,
  resolution: number = 64,
): boolean {
  const asset = residentMeshAsset(id);
  if (!asset) return false;
  return (
    BAKE_CACHE.get(asset)?.has(`${MESH_SDF_BAKE_VERSION}:${resolution}`) ??
    false
  );
}

function meshBakeGeometry(
  mesh: PreparedMeshAsset,
  resolution: number,
): {
  min: Vec3;
  max: Vec3;
  cellSize: number;
  cellRadius: number;
} {
  const sourceSpan = Math.max(
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[1] - mesh.bounds.min[1],
    mesh.bounds.max[2] - mesh.bounds.min[2],
  );
  // Exactly two lattice spacings of padding on each side.
  const span = (sourceSpan * (resolution - 1)) / (resolution - 5);
  const cellSize = span / (resolution - 1);
  const cellRadius = (Math.sqrt(3) * cellSize) / 2;
  const min: Vec3 = [
    mesh.bounds.center[0] - span / 2,
    mesh.bounds.center[1] - span / 2,
    mesh.bounds.center[2] - span / 2,
  ];
  const max: Vec3 = [min[0] + span, min[1] + span, min[2] + span];
  return { min, max, cellSize, cellRadius };
}

/** Bake one prepared object, preserving sampler/SDF geometry identity. */
export function bakePreparedMeshSdf(
  mesh: PreparedMeshAsset,
  resolution: number = 64,
): MeshSdfBake {
  if (!Number.isInteger(resolution) || resolution < 8 || resolution > 128) {
    throw new RangeError("mesh SDF resolution must be an integer in 8..128");
  }
  let meshCache = BAKE_CACHE.get(mesh);
  if (!meshCache) {
    meshCache = new Map<string, MeshSdfBake>();
    BAKE_CACHE.set(mesh, meshCache);
  }
  const key = `${MESH_SDF_BAKE_VERSION}:${resolution}`;
  const cached = meshCache.get(key);
  if (cached) return cached;
  const { min, max, cellSize, cellRadius } = meshBakeGeometry(mesh, resolution);
  Object.freeze(min);
  Object.freeze(max);
  const values = new Float32Array(resolution ** 3);
  const p: Vec3 = [0, 0, 0];
  for (let z = 0; z < resolution; z++) {
    p[2] = min[2] + z * cellSize;
    for (let y = 0; y < resolution; y++) {
      p[1] = min[1] + y * cellSize;
      for (let x = 0; x < resolution; x++) {
        p[0] = min[0] + x * cellSize;
        const unsigned = meshUnsignedDistance(mesh, p);
        let stored: number;
        if (unsigned < cellRadius) {
          // Safe on either side of an edge/vertex sign tie.
          stored = -2 * cellRadius;
        } else {
          const signed = meshContainsPoint(mesh, p) ? -unsigned : unsigned;
          stored = signed - cellRadius;
        }
        values[x + resolution * (y + resolution * z)] =
          floorMeshValueToF32(stored);
      }
    }
  }
  const bake: MeshSdfBake = {
    version: MESH_SDF_BAKE_VERSION,
    mesh,
    resolution,
    values,
    min,
    max,
    cellSize,
    cellRadius,
  };
  Object.freeze(bake);
  meshCache.set(key, bake);
  return bake;
}

/** Copy a derived bake into an independently owned transfer/storage wire. */
export function serializeMeshSdfBake(bake: MeshSdfBake): SerializedMeshSdfBake {
  if (!isCustomMeshAssetId(bake.mesh.id)) {
    throw new RangeError("only local mesh bakes are transferable");
  }
  return {
    meshId: bake.mesh.id,
    version: bake.version,
    resolution: bake.resolution,
    values: new Float32Array(bake.values),
    min: Float64Array.from(bake.min),
    max: Float64Array.from(bake.max),
    cellSize: bake.cellSize,
    cellRadius: bake.cellRadius,
  };
}

function sameFiniteNumber(actual: number, expected: number): boolean {
  return Number.isFinite(actual) && Object.is(actual, expected);
}

/** Validate and install a structured-cloned derived bake for an already
 * installed source mesh. No cache entry becomes visible until every field has
 * passed validation, and all mutable arrays are copied before installation. */
export function installSerializedMeshSdfBake(
  serialized: SerializedMeshSdfBake,
): MeshSdfBake {
  const mesh = meshAsset(serialized?.meshId);
  const prepared = prepareSerializedMeshSdfBake(serialized, mesh);
  return installPreparedMeshSdfBake(prepared);
}

/** Validate a bake wire against a staged source without mutating caches. */
export function prepareSerializedMeshSdfBake(
  serialized: SerializedMeshSdfBake,
  mesh: PreparedMeshAsset,
): MeshSdfBake {
  if (!isCustomMeshAssetId(serialized?.meshId)) {
    throw new RangeError("serialized mesh bake has an invalid content id");
  }
  if (serialized.version !== MESH_SDF_BAKE_VERSION) {
    throw new RangeError("serialized mesh bake has an unsupported version");
  }
  const { resolution } = serialized;
  if (!Number.isInteger(resolution) || resolution < 8 || resolution > 128) {
    throw new RangeError("serialized mesh bake has an invalid resolution");
  }
  if (
    !(serialized.values instanceof Float32Array) ||
    serialized.values.length !== resolution ** 3 ||
    !(serialized.min instanceof Float64Array) ||
    serialized.min.length !== 3 ||
    !(serialized.max instanceof Float64Array) ||
    serialized.max.length !== 3
  ) {
    throw new RangeError("serialized mesh bake arrays are malformed");
  }
  for (const value of serialized.values) {
    if (!Number.isFinite(value)) {
      throw new RangeError("serialized mesh bake contains a non-finite value");
    }
  }
  if (mesh.id !== serialized.meshId) {
    throw new RangeError("serialized mesh bake belongs to another source");
  }
  const expected = meshBakeGeometry(mesh, resolution);
  if (
    !sameFiniteNumber(serialized.cellSize, expected.cellSize) ||
    !sameFiniteNumber(serialized.cellRadius, expected.cellRadius) ||
    expected.min.some(
      (value, axis) => !sameFiniteNumber(serialized.min[axis], value),
    ) ||
    expected.max.some(
      (value, axis) => !sameFiniteNumber(serialized.max[axis], value),
    )
  ) {
    throw new RangeError("serialized mesh bake metadata disagrees with source");
  }
  const min = Object.freeze([...expected.min]) as Vec3;
  const max = Object.freeze([...expected.max]) as Vec3;
  const bake: MeshSdfBake = Object.freeze({
    version: MESH_SDF_BAKE_VERSION,
    mesh,
    resolution,
    values: new Float32Array(serialized.values),
    min,
    max,
    cellSize: expected.cellSize,
    cellRadius: expected.cellRadius,
  });
  return bake;
}

/** Install one already validated derived bake for an installed source. */
export function installPreparedMeshSdfBake(bake: MeshSdfBake): MeshSdfBake {
  if (!isCustomMeshAssetId(bake.mesh.id)) {
    throw new RangeError("only local mesh bakes can be installed");
  }
  if (meshAsset(bake.mesh.id) !== bake.mesh) {
    throw new RangeError("mesh bake source is not installed in this runtime");
  }
  const mesh = bake.mesh;
  let meshCache = BAKE_CACHE.get(mesh);
  if (!meshCache) {
    meshCache = new Map<string, MeshSdfBake>();
    BAKE_CACHE.set(mesh, meshCache);
  }
  const key = `${MESH_SDF_BAKE_VERSION}:${bake.resolution}`;
  const existing = meshCache.get(key);
  if (existing) return existing;
  meshCache.set(key, bake);
  return bake;
}

export function bakeMeshSdf(
  id: MeshAssetId,
  resolution: number = 64,
): MeshSdfBake {
  return bakePreparedMeshSdf(meshAsset(id), resolution);
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(Math.max(value, lo), hi);
}

/** Manual trilinear sample of the conservative node lattice. */
export function sampleMeshSdf(
  bake: MeshSdfBake,
  x: number,
  y: number,
  z: number,
): number {
  const n = bake.resolution;
  const coords = [x, y, z] as Vec3;
  const i0 = [0, 0, 0] as Vec3;
  const i1 = [0, 0, 0] as Vec3;
  const f = [0, 0, 0] as Vec3;
  for (let axis = 0; axis < 3; axis++) {
    const g =
      (clamp(coords[axis], bake.min[axis], bake.max[axis]) - bake.min[axis]) /
      bake.cellSize;
    const base = Math.min(Math.floor(g), n - 1);
    i0[axis] = base;
    i1[axis] = Math.min(base + 1, n - 1);
    f[axis] = base === n - 1 ? 0 : g - base;
  }
  const at = (ix: number, iy: number, iz: number): number =>
    bake.values[ix + n * (iy + n * iz)];
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const x00 = lerp(at(i0[0], i0[1], i0[2]), at(i1[0], i0[1], i0[2]), f[0]);
  const x10 = lerp(at(i0[0], i1[1], i0[2]), at(i1[0], i1[1], i0[2]), f[0]);
  const x01 = lerp(at(i0[0], i0[1], i1[2]), at(i1[0], i0[1], i1[2]), f[0]);
  const x11 = lerp(at(i0[0], i1[1], i1[2]), at(i1[0], i1[1], i1[2]), f[0]);
  const interpolated = lerp(lerp(x00, x10, f[1]), lerp(x01, x11, f[1]), f[2]);
  // The bake cube contains the whole mesh. Outside it, distance to that
  // containing box is itself a lower bound on distance to the mesh. The
  // clamped interpolation is also a lower bound (coordinate projection
  // toward any point in the box can only shorten distance), so their max is
  // conservative and prevents a far query from inheriting one tiny border
  // texel forever.
  const ox = Math.max(bake.min[0] - x, 0, x - bake.max[0]);
  const oy = Math.max(bake.min[1] - y, 0, y - bake.max[1]);
  const oz = Math.max(bake.min[2] - z, 0, z - bake.max[2]);
  const boxDistance = Math.hypot(ox, oy, oz);
  return boxDistance > 0 ? Math.max(interpolated, boxDistance) : interpolated;
}

/** Build one z-slab atlas; callers use entry metadata for manual loads. */
export function meshSdfAtlas(
  ids: readonly MeshAssetId[] = MESH_ASSET_IDS,
  resolution: number = 64,
): MeshSdfAtlas {
  const unique = [...new Set(ids)];
  const bakes = unique.map((id) => bakeMeshSdf(id, resolution));
  const values = new Float32Array(Math.max(1, unique.length) * resolution ** 3);
  const entries = bakes.map((bake, slabIndex): MeshSdfAtlasEntry => {
    values.set(bake.values, slabIndex * resolution ** 3);
    return Object.freeze({
      meshId: bake.mesh.id,
      shaderIndex: slabIndex,
      catalogIndex: isCatalogMeshAssetId(bake.mesh.id)
        ? meshAssetCatalogIndex(bake.mesh.id)
        : -1,
      zOffset: slabIndex * resolution,
      resolution,
      min: bake.min,
      max: bake.max,
      cellSize: bake.cellSize,
      cellRadius: bake.cellRadius,
    });
  });
  return Object.freeze({
    version: MESH_SDF_BAKE_VERSION,
    resolution,
    width: resolution,
    height: resolution,
    depth: Math.max(1, unique.length) * resolution,
    values,
    entries: Object.freeze(entries),
  });
}
