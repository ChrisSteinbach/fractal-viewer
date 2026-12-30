import { createSceneLibrary, type LibraryDeps } from "./scene-library";
import { SceneCollection } from "./collection";
import { TimelineStore } from "./timeline";
import { initialState } from "./state-initial";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { encodeSceneFile, encodeTimelineFile } from "./scene-file";
import { beginSampledSolidStatus } from "./solid-render-status";
import { decodeFlameFile } from "./flame-file-import";
vi.mock("./flame-file-import", () => ({ decodeFlameFile: vi.fn(() => null) }));
function setup() {
  const state = initialState(false);
  const storage = { getItem: () => null, setItem: vi.fn() };
  const app = {
    state: () => state,
    ui: {
      closeGallery: vi.fn(),
      flashToast: vi.fn(),
      openGallery: vi.fn(),
      renderGallery: vi.fn(),
      setCollectionCount: vi.fn(),
      setScheduleSavedScenes: vi.fn(),
      setXaosAddSourceSavedScenes: vi.fn(),
    },
    assetStore: vi.fn(),
    applyEmitter: vi.fn(),
    editSession: { flush: vi.fn() },
    timeline: new TimelineStore({ storage }),
    timelinePlayback: { stop: vi.fn() },
    timelineEditor: { refresh: vi.fn() },
    loadEncodedScene: vi.fn(async () => true),
    drift: { collectionChanges: vi.fn(), playCollection: vi.fn() },
    collection: new SceneCollection({ storage }),
    currentDocument: () => toSnapshot(state),
    thumbnails: {
      picture: () => ({ thumbnail: "frame", gapMode: null }),
      note: vi.fn(),
    },
    solidStatus: () => beginSampledSolidStatus(64, 1000),
    loadHints: { armMode: vi.fn() },
    downloadBlob: vi.fn(),
  } satisfies LibraryDeps;
  return { app, state, library: createSceneLibrary(app) };
}
it("a file read cannot replace a scene edited while it was waiting", async () => {
  const { app, state, library } = setup();
  const pending = library.importSceneFile(
    new File(
      [encodeSceneFile(encodeScene(app.currentDocument()), 1)],
      "old.json",
    ),
  );
  state.pointSize += 2;
  await pending;
  expect(app.loadEncodedScene).not.toHaveBeenCalled();
  expect(app.ui.flashToast).toHaveBeenCalledWith(
    "Scene changed while the file was loading",
  );
});
it("an older read cannot reach the flame importer after a newer import", async () => {
  const { app, library } = setup();
  vi.mocked(decodeFlameFile).mockClear();
  const slow = new File([], "old.flame");
  let finish = (text: string) => {
    void text;
  };
  slow.text = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const pending = library.importSceneFile(slow);
  await library.importSceneFile(
    new File(
      [encodeSceneFile(encodeScene(app.currentDocument()), 1)],
      "scene.json",
    ),
  );
  finish("<flame/>");
  await pending;
  expect(decodeFlameFile).not.toHaveBeenCalled();
  expect(app.loadEncodedScene).toHaveBeenCalledOnce();
});
it("Undo after importing a timeline restores its old seed and stops playback again", async () => {
  const { app, library } = setup();
  const encoded = encodeScene(app.currentDocument());
  app.timeline.add(encoded, "");
  const previous = app.timeline.seed;
  const replacement = encodeTimelineFile(app.timeline.all(), 123, 1);
  await library.importSceneFile(new File([replacement], "clip.json"));
  expect(app.timeline.seed).toBe(123);
  const action = app.ui.flashToast.mock.calls.at(-1)?.[1] as {
    onAction: () => void;
  };
  action.onAction();
  expect(app.timeline.seed).toBe(previous);
  expect(app.timelinePlayback.stop).toHaveBeenCalledTimes(2);
});
it("deleting and restoring an entry keeps its mode and updates the pickers", () => {
  const { state, app, library } = setup();
  state.renderMode = "solid";
  library.handlers.onSaveToCollection();
  const [item] = app.collection.all();
  expect(item.mode).toBe("solid");
  library.handlers.onDeleteFromCollection(item.id);
  expect(app.collection.size).toBe(0);
  const action = app.ui.flashToast.mock.calls.at(-1)?.[1] as {
    onAction: () => void;
  };
  action.onAction();
  expect(app.collection.all()).toEqual([item]);
  expect(app.ui.setXaosAddSourceSavedScenes).toHaveBeenCalledTimes(3);
});
it("a damaged keyframe refuses a whole sequence before opening the asset store", async () => {
  const { library, app } = setup();
  expect(
    await library.preflightEncodedScenes([
      encodeScene(app.currentDocument()),
      "broken",
    ]),
  ).toBeNull();
  expect(app.assetStore).not.toHaveBeenCalled();
});

it("a single imported flame arms its renderer after the scene loads", async () => {
  const { app, library } = setup();
  const encoded = encodeScene(app.currentDocument());
  vi.mocked(decodeFlameFile).mockReturnValueOnce({
    scenes: [{ name: "first", encoded }],
    warnings: [],
  });
  await library.importSceneFile(new File(["<flame/>"], "first.flame"));
  expect(app.loadEncodedScene).toHaveBeenCalledWith(encoded);
  expect(app.loadHints.armMode).toHaveBeenCalledWith("flame");
});
it("a batch of flames lands in the gallery in file order", async () => {
  const { app, library, state } = setup();
  const first = encodeScene(app.currentDocument());
  state.pointSize += 1;
  const second = encodeScene(app.currentDocument());
  vi.mocked(decodeFlameFile).mockReturnValueOnce({
    scenes: [
      { name: "one", encoded: first },
      { name: "two", encoded: second },
    ],
    warnings: [],
  });
  await library.importSceneFile(new File(["<flames/>"], "batch.flame"));
  expect(app.loadEncodedScene).not.toHaveBeenCalled();
  expect(app.collection.all().map((s) => [s.mode, s.encoded])).toEqual([
    ["flame", first],
    ["flame", second],
  ]);
});
