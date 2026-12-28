/**
 * The mesh half of the shape vocabulary, as its consumers import it.
 *
 * Persistence carries only a stable {@link MeshAssetId}.  The catalog entry
 * is ingested once into one {@link PreparedMeshAsset}; its area CDF feeds the
 * point/Flame sampler and its triangles feed the conservative SDF bake.  The
 * two consumers therefore cannot accidentally render different revisions of
 * an asset. The work is in the other `mesh-*` modules; this file only names
 * what the rest of the program may use.
 */
export {
  CUSTOM_MESH_ASSET_ID_PATTERN,
  MAX_CUSTOM_MESHES_PER_SCENE,
  MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  MAX_LOCAL_MESH_TRIANGLES,
  MAX_LOCAL_MESH_VERTICES,
  MESH_ASSET_IDS,
  MissingMeshAssetError,
  isCatalogMeshAssetId,
  isCustomMeshAssetId,
  isMeshAssetId,
  type CatalogMeshAssetId,
  type CustomMeshAssetId,
  type MeshAssetId,
  type PreparedMeshAsset,
} from "./mesh-asset";
export {
  MESH_SDF_BAKE_VERSION,
  bakeMeshSdf,
  bakePreparedMeshSdf,
  floorMeshValueToF32,
  hasMeshSdfBake,
  installPreparedMeshSdfBake,
  installSerializedMeshSdfBake,
  meshSdfAtlas,
  prepareSerializedMeshSdfBake,
  sampleMeshSdf,
  serializeMeshSdfBake,
  type MeshSdfAtlas,
  type MeshSdfAtlasEntry,
  type MeshSdfBake,
  type SerializedMeshSdfBake,
} from "./mesh-bake";
export { MESH_VALIDATION_WORK_LIMIT } from "./mesh-intersections";
export { ingestMeshAsset } from "./mesh-prepare";
export {
  meshContainsPoint,
  meshContainsPointExact,
  meshUnsignedDistance,
  meshUnsignedDistanceExact,
  sampleMeshSurface,
} from "./mesh-query";
export {
  hasMeshAsset,
  installCustomMeshAsset,
  installSerializedCustomMeshAsset,
  meshAsset,
  meshAssetCatalogIndex,
  meshAssetIdAtCatalogIndex,
  pinCustomMeshAssets,
  prepareSerializedCustomMeshAsset,
  prepareWorkerValidatedCustomMeshAsset,
  serializeCustomMeshAsset,
  serializePreparedCustomMeshAsset,
  setPinnedCustomMeshAssets,
  touchInstalledCustomMeshAssets,
  uninstallCustomMeshAsset,
  type SerializedPreparedMeshAsset,
} from "./mesh-registry";
