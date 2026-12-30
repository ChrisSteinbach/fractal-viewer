import { createSceneAssets } from "./scene-assets";
import { CustomMeshStore } from "./custom-mesh-store";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";

it("ordinary documents send no local assets and never open the store", () => {
  const open = vi.fn(() => new CustomMeshStore());
  const assets = createSceneAssets(open);
  const doc = toSnapshot(initialState(false));
  expect(assets.customMeshWires(doc)).toEqual([]);
  expect(assets.customMeshBakeWires(doc)).toEqual([]);
  expect(open).not.toHaveBeenCalled();
});
it("the page reuses its first local store", () => {
  const assets = createSceneAssets(
    () => new CustomMeshStore({ indexedDB: {} as IDBFactory }),
  );
  expect(assets.assetStore()).toBe(assets.assetStore());
});
