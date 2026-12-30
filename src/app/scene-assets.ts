/** Lazy access to the local asset store and bounded caches of the source and
 * distance grid wires used for the scene's rendering workers. */
import { CustomMeshStore } from "./custom-mesh-store";
import type { SceneSnapshot } from "./scene-snapshot";
import { LruMap } from "../browser/lru-map";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import { CUSTOM_MESH_SDF_RESOLUTION } from "../shape/custom-mesh";
import {
  bakeMeshSdf,
  hasMeshSdfBake,
  installSerializedMeshSdfBake,
  serializeMeshSdfBake,
  type SerializedMeshSdfBake,
} from "../shape/mesh-bake";
import {
  hasMeshAsset,
  installCustomMeshAsset,
  prepareWorkerValidatedCustomMeshAsset,
  serializeCustomMeshAsset,
  type SerializedPreparedMeshAsset,
  touchInstalledCustomMeshAssets,
} from "../shape/mesh-registry";
import { MAX_CUSTOM_MESH_RUNTIME_ASSETS } from "../shape/mesh-asset";

export function createSceneAssets(open = () => new CustomMeshStore()) {
  let customMeshStore: CustomMeshStore | null = null;
  const customMeshWireCache = new LruMap<string, SerializedPreparedMeshAsset>(
    MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  );
  const customMeshBakeWireCache = new LruMap<string, SerializedMeshSdfBake>(
    MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  );
  const assetStore = (): CustomMeshStore => (customMeshStore ??= open());
  const customMeshWires = (
    snapshot: SceneSnapshot,
  ): SerializedPreparedMeshAsset[] => {
    const ids = sceneCustomMeshIds(snapshot);
    touchInstalledCustomMeshAssets(ids);
    return ids.map((id) => {
      let wire = customMeshWireCache.get(id);
      if (!wire) {
        wire = serializeCustomMeshAsset(id);
        customMeshWireCache.set(id, wire);
      } else if (!hasMeshAsset(id)) {
        // Source-wire retention and the prepared-asset registry have
        // independent LRU lifetimes. Reinstall from the already validated
        // local wire when those lifetimes cross instead of treating a cache
        // hit as proof that the live registry still owns the source.
        installCustomMeshAsset(prepareWorkerValidatedCustomMeshAsset(wire));
        const bakeWire = customMeshBakeWireCache.get(id);
        if (bakeWire) installSerializedMeshSdfBake(bakeWire);
      }
      return wire;
    });
  };
  const customMeshBakeWires = (
    snapshot: SceneSnapshot,
  ): SerializedMeshSdfBake[] =>
    sceneCustomMeshIds(snapshot).map((id) => {
      let wire = customMeshBakeWireCache.get(id);
      if (!wire) {
        wire = serializeMeshSdfBake(
          bakeMeshSdf(id, CUSTOM_MESH_SDF_RESOLUTION),
        );
        customMeshBakeWireCache.set(id, wire);
      } else if (!hasMeshSdfBake(id, CUSTOM_MESH_SDF_RESOLUTION)) {
        installSerializedMeshSdfBake(wire);
      }
      return wire;
    });

  return { assetStore, customMeshWires, customMeshBakeWires };
}
