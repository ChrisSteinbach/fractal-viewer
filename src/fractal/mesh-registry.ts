/**
 * Which prepared assets this JS realm holds: the lazy bundled catalog, the
 * bounded LRU of local meshes with its pins and leases, and the source wire
 * that carries a local mesh to a worker.
 */
import {
  MAX_CUSTOM_MESHES_PER_SCENE,
  MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  MAX_LOCAL_MESH_TRIANGLES,
  MAX_LOCAL_MESH_VERTICES,
  MESH_ASSET_IDS,
  MissingMeshAssetError,
  isCatalogMeshAssetId,
  isCustomMeshAssetId,
  type CatalogMeshAssetId,
  type CustomMeshAssetId,
  type MeshAssetId,
  type PreparedMeshAsset,
} from "./mesh-asset";
import { CATALOG_GEOMETRY } from "./mesh-catalog";
import { prepareMeshAsset } from "./mesh-prepare";
import type { Vec3 } from "./types";

/** Structured-clone form installed into renderer workers exactly once. */
export interface SerializedPreparedMeshAsset {
  readonly id: CustomMeshAssetId;
  readonly name: string;
  readonly vertices: Float64Array<ArrayBuffer>;
  readonly triangles: Uint32Array<ArrayBuffer>;
}

function prepareCatalogAsset(id: CatalogMeshAssetId): PreparedMeshAsset {
  const raw = CATALOG_GEOMETRY[id]();
  return prepareMeshAsset(id, raw.vertices, raw.triangles, undefined, false);
}

const CATALOG = new Map<CatalogMeshAssetId, PreparedMeshAsset>();
const CUSTOM_ASSETS = new Map<CustomMeshAssetId, PreparedMeshAsset>();
let PINNED_CUSTOM_ASSET_IDS = new Set<CustomMeshAssetId>();
const CUSTOM_ASSET_LEASES = new Map<CustomMeshAssetId, number>();
const MAX_CUSTOM_MESH_PINNED_ASSETS = 2 * MAX_CUSTOM_MESH_RUNTIME_ASSETS;

function customMeshAssetPinned(id: CustomMeshAssetId): boolean {
  return (
    PINNED_CUSTOM_ASSET_IDS.has(id) || (CUSTOM_ASSET_LEASES.get(id) ?? 0) > 0
  );
}

function touchInstalledCustomMeshAsset(
  id: CustomMeshAssetId,
): PreparedMeshAsset | undefined {
  const asset = CUSTOM_ASSETS.get(id);
  if (!asset) return undefined;
  CUSTOM_ASSETS.delete(id);
  CUSTOM_ASSETS.set(id, asset);
  return asset;
}

function trimCustomMeshAssets(): void {
  while (CUSTOM_ASSETS.size > MAX_CUSTOM_MESH_RUNTIME_ASSETS) {
    let victim: CustomMeshAssetId | undefined;
    for (const id of CUSTOM_ASSETS.keys()) {
      if (!customMeshAssetPinned(id)) {
        victim = id;
        break;
      }
    }
    // A temporarily oversized explicitly pinned transition is safer than
    // evicting geometry still needed by its live request.
    if (victim === undefined) break;
    CUSTOM_ASSETS.delete(victim);
  }
}

export function meshAsset(id: MeshAssetId): PreparedMeshAsset {
  if (isCustomMeshAssetId(id)) {
    const custom = CUSTOM_ASSETS.get(id);
    if (!custom) {
      throw new MissingMeshAssetError(id);
    }
    return custom;
  }
  if (!isCatalogMeshAssetId(id)) {
    throw new RangeError(`invalid mesh asset id: ${String(id)}`);
  }
  let asset = CATALOG.get(id);
  if (!asset) {
    asset = prepareCatalogAsset(id);
    CATALOG.set(id, asset);
  }
  return asset;
}

/** The source this runtime already holds, without building a catalog entry or
 * refreshing the custom cache's order. */
export function residentMeshAsset(
  id: MeshAssetId,
): PreparedMeshAsset | undefined {
  return isCustomMeshAssetId(id) ? CUSTOM_ASSETS.get(id) : CATALOG.get(id);
}

/** Whether a syntactically valid mesh reference resolves in this runtime. */
export function hasMeshAsset(id: MeshAssetId): boolean {
  return isCatalogMeshAssetId(id) || CUSTOM_ASSETS.has(id);
}

/** Install one fully validated local asset in the current JS realm. Workers
 * have independent module registries and receive the serialized form below. */
export function installCustomMeshAsset(
  asset: PreparedMeshAsset,
): PreparedMeshAsset {
  if (!isCustomMeshAssetId(asset.id)) {
    throw new RangeError(
      "only content-addressed local meshes can be installed",
    );
  }
  const existing = touchInstalledCustomMeshAsset(asset.id);
  if (existing) return existing;
  CUSTOM_ASSETS.set(asset.id, asset);
  trimCustomMeshAssets();
  return asset;
}

/** Refresh every already-installed member of an upcoming scene before new
 * sources are installed. With a two-scene cache this keeps the whole target
 * working set ahead of unrelated LRU victims; missing members are staged and
 * installed by the caller afterward. */
export function touchInstalledCustomMeshAssets(
  ids: readonly CustomMeshAssetId[],
): void {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_CUSTOM_MESH_RUNTIME_ASSETS) {
    throw new RangeError("custom mesh working set exceeds the runtime cache");
  }
  for (const id of unique) {
    if (!isCustomMeshAssetId(id)) {
      throw new RangeError(`invalid custom mesh asset id: ${String(id)}`);
    }
    touchInstalledCustomMeshAsset(id);
  }
}

/** Replace the main realm's non-evictable live working set. Workers do not
 * call this: their message-boundary active-id touch protocol mirrors the
 * client LRU instead. Missing ids are allowed while an atomic hydration is
 * staging them. */
export function setPinnedCustomMeshAssets(
  ids: readonly CustomMeshAssetId[],
): void {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_CUSTOM_MESH_RUNTIME_ASSETS) {
    throw new RangeError("custom mesh pinned set exceeds the runtime cache");
  }
  for (const id of unique) {
    if (!isCustomMeshAssetId(id)) {
      throw new RangeError(`invalid custom mesh asset id: ${String(id)}`);
    }
  }
  if (
    new Set([...CUSTOM_ASSET_LEASES.keys(), ...unique]).size >
    MAX_CUSTOM_MESH_PINNED_ASSETS
  ) {
    throw new RangeError("too many concurrent custom mesh working sets");
  }
  PINNED_CUSTOM_ASSET_IDS = new Set(unique);
  touchInstalledCustomMeshAssets(unique);
  trimCustomMeshAssets();
}

/** Temporarily protect a staged transition/preflight set in addition to the
 * live pinned set. The idempotent release immediately returns the registry to
 * its hard rolling cap. */
export function pinCustomMeshAssets(
  ids: readonly CustomMeshAssetId[],
): () => void {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_CUSTOM_MESH_RUNTIME_ASSETS) {
    throw new RangeError("custom mesh lease exceeds the runtime cache");
  }
  const leaseUnion = new Set([...CUSTOM_ASSET_LEASES.keys(), ...unique]);
  if (leaseUnion.size > MAX_CUSTOM_MESH_RUNTIME_ASSETS) {
    throw new RangeError("too many concurrent custom mesh working sets");
  }
  const pinnedUnion = new Set([
    ...PINNED_CUSTOM_ASSET_IDS,
    ...CUSTOM_ASSET_LEASES.keys(),
    ...unique,
  ]);
  if (pinnedUnion.size > MAX_CUSTOM_MESH_PINNED_ASSETS) {
    throw new RangeError("too many concurrent custom mesh working sets");
  }
  touchInstalledCustomMeshAssets(unique);
  for (const id of unique) {
    CUSTOM_ASSET_LEASES.set(id, (CUSTOM_ASSET_LEASES.get(id) ?? 0) + 1);
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    for (const id of unique) {
      const count = CUSTOM_ASSET_LEASES.get(id);
      if (count === undefined || count <= 1) CUSTOM_ASSET_LEASES.delete(id);
      else CUSTOM_ASSET_LEASES.set(id, count - 1);
    }
    trimCustomMeshAssets();
  };
}

/** Remove one local runtime asset. Durable deletion belongs to the asset
 * store; this is also the explicit test/session cleanup seam. */
export function uninstallCustomMeshAsset(id: CustomMeshAssetId): void {
  CUSTOM_ASSETS.delete(id);
}

export function serializeCustomMeshAsset(
  id: CustomMeshAssetId,
): SerializedPreparedMeshAsset {
  const asset = meshAsset(id);
  return serializePreparedCustomMeshAsset(asset);
}

/** Copy one prepared custom mesh into an independently owned transfer wire. */
export function serializePreparedCustomMeshAsset(
  asset: PreparedMeshAsset,
): SerializedPreparedMeshAsset {
  if (!isCustomMeshAssetId(asset.id)) {
    throw new RangeError("only local meshes have transferable source wires");
  }
  const vertices = new Float64Array(asset.vertices.length * 3);
  asset.vertices.forEach((vertex, index) => {
    vertices.set(vertex, index * 3);
  });
  const triangles = new Uint32Array(asset.triangles.length * 3);
  asset.triangles.forEach((triangle, index) => {
    triangles.set(triangle, index * 3);
  });
  return {
    id: asset.id,
    name: asset.name ?? "Imported mesh",
    vertices,
    triangles,
  };
}

/** Revalidate structured-cloned source geometry before installing it in a
 * worker. This refuses partial/corrupt messages atomically. */
export function installSerializedCustomMeshAsset(
  serialized: SerializedPreparedMeshAsset,
): PreparedMeshAsset {
  const existing = isCustomMeshAssetId(serialized?.id)
    ? CUSTOM_ASSETS.get(serialized.id)
    : undefined;
  if (existing) {
    if (
      !(serialized.vertices instanceof Float64Array) ||
      serialized.vertices.length !== existing.vertices.length * 3 ||
      !(serialized.triangles instanceof Uint32Array) ||
      serialized.triangles.length !== existing.triangles.length * 3
    ) {
      throw new RangeError("serialized mesh arrays are malformed");
    }
    for (let index = 0; index < existing.vertices.length; index += 1) {
      const vertex = existing.vertices[index];
      if (
        !Object.is(serialized.vertices[index * 3], vertex[0]) ||
        !Object.is(serialized.vertices[index * 3 + 1], vertex[1]) ||
        !Object.is(serialized.vertices[index * 3 + 2], vertex[2])
      ) {
        throw new RangeError("serialized mesh conflicts with installed source");
      }
    }
    for (let index = 0; index < existing.triangles.length; index += 1) {
      const triangle = existing.triangles[index];
      if (
        serialized.triangles[index * 3] !== triangle[0] ||
        serialized.triangles[index * 3 + 1] !== triangle[1] ||
        serialized.triangles[index * 3 + 2] !== triangle[2]
      ) {
        throw new RangeError("serialized mesh conflicts with installed source");
      }
    }
    return installCustomMeshAsset(existing);
  }
  return installCustomMeshAsset(prepareSerializedCustomMeshAsset(serialized));
}

/** Revalidate a source wire without mutating the runtime registry. Scene
 * hydration uses this to stage every dependency before an atomic install. */
export function prepareSerializedCustomMeshAsset(
  serialized: SerializedPreparedMeshAsset,
): PreparedMeshAsset {
  return prepareSerializedCustomMeshAssetWithMode(serialized, true);
}

function sameMeshSource(
  left: SerializedPreparedMeshAsset,
  right: SerializedPreparedMeshAsset,
): boolean {
  return (
    left.vertices instanceof Float64Array &&
    right.vertices instanceof Float64Array &&
    left.triangles instanceof Uint32Array &&
    right.triangles instanceof Uint32Array &&
    left.vertices.length === right.vertices.length &&
    left.triangles.length === right.triangles.length &&
    left.vertices.every((value, index) =>
      Object.is(value, right.vertices[index]),
    ) &&
    left.triangles.every((value, index) => value === right.triangles[index])
  );
}

/** Refuse a message that carries two different meshes under one id. `carrier`
 * names the message in the error. */
export function refuseConflictingMeshSources(
  wires: readonly SerializedPreparedMeshAsset[],
  carrier: string,
): void {
  for (let index = 0; index < wires.length; index += 1) {
    for (let earlier = 0; earlier < index; earlier += 1) {
      if (
        wires[earlier].id === wires[index].id &&
        !sameMeshSource(wires[earlier], wires[index])
      ) {
        throw new RangeError(`serialized mesh conflicts within ${carrier}`);
      }
    }
  }
}

/** Install every source wire of one message, or none of the new ones: all are
 * prepared, which is what can refuse, before the first is installed. */
export function installSerializedCustomMeshAssets(
  wires: readonly SerializedPreparedMeshAsset[],
): void {
  for (const wire of wires) {
    if (hasMeshAsset(wire.id)) installSerializedCustomMeshAsset(wire);
  }
  const stagedIds = new Set<string>();
  const staged: PreparedMeshAsset[] = [];
  for (const wire of wires) {
    if (hasMeshAsset(wire.id) || stagedIds.has(wire.id)) continue;
    staged.push(prepareSerializedCustomMeshAsset(wire));
    stagedIds.add(wire.id);
  }
  for (const asset of staged) installCustomMeshAsset(asset);
}

/** Install the sources of a worker's `start` command, which carries the meshes
 * of one scene. */
export function installStartMeshAssets(
  wires: readonly SerializedPreparedMeshAsset[] = [],
): void {
  if (wires.length > MAX_CUSTOM_MESHES_PER_SCENE) {
    throw new RangeError("too many custom mesh sources in start command");
  }
  refuseConflictingMeshSources(wires, "start command");
  installSerializedCustomMeshAssets(wires);
}

/** Reconstruct a source already fully validated in the dedicated mesh worker.
 * Topology/measure preparation still runs, but the expensive BVH pair proof
 * does not block the main thread a second time. */
export function prepareWorkerValidatedCustomMeshAsset(
  serialized: SerializedPreparedMeshAsset,
): PreparedMeshAsset {
  return prepareSerializedCustomMeshAssetWithMode(serialized, false);
}

function prepareSerializedCustomMeshAssetWithMode(
  serialized: SerializedPreparedMeshAsset,
  validateIntersections: boolean,
): PreparedMeshAsset {
  if (!isCustomMeshAssetId(serialized?.id)) {
    throw new RangeError("serialized mesh has an invalid content id");
  }
  if (
    !(serialized.vertices instanceof Float64Array) ||
    serialized.vertices.length % 3 !== 0 ||
    serialized.vertices.length / 3 > MAX_LOCAL_MESH_VERTICES ||
    !(serialized.triangles instanceof Uint32Array) ||
    serialized.triangles.length % 3 !== 0 ||
    serialized.triangles.length / 3 > MAX_LOCAL_MESH_TRIANGLES
  ) {
    throw new RangeError("serialized mesh arrays are malformed");
  }
  const vertices: Vec3[] = [];
  for (let index = 0; index < serialized.vertices.length; index += 3) {
    vertices.push([
      serialized.vertices[index],
      serialized.vertices[index + 1],
      serialized.vertices[index + 2],
    ]);
  }
  const triangles: [number, number, number][] = [];
  for (let index = 0; index < serialized.triangles.length; index += 3) {
    triangles.push([
      serialized.triangles[index],
      serialized.triangles[index + 1],
      serialized.triangles[index + 2],
    ]);
  }
  return prepareMeshAsset(
    serialized.id,
    vertices,
    triangles,
    serialized.name,
    validateIntersections,
  );
}

export function meshAssetCatalogIndex(id: CatalogMeshAssetId): number {
  if (!isCatalogMeshAssetId(id))
    throw new RangeError(`unknown mesh asset id: ${String(id)}`);
  return MESH_ASSET_IDS.indexOf(id);
}

export function meshAssetIdAtCatalogIndex(index: number): CatalogMeshAssetId {
  const id = MESH_ASSET_IDS[index];
  if (id === undefined)
    throw new RangeError(`unknown mesh catalog index: ${index}`);
  return id;
}
