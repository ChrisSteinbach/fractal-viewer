import { createSceneRestore, type RestoreDeps } from "./scene-restore";
import { PendingLoadHints } from "./load-hints";
import { initialState } from "./state-initial";
import { morphSystemOf } from "./state-composition";
import type { AppState } from "./state-model";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import type { FourDPose } from "../view/four-d-view";
import type { CameraPose } from "../view/orbit";
const camera: CameraPose = { target: [0, 0, 0], radius: 7, phi: 1, theta: 2 };
const fourD: FourDPose = {
  pair: { p: [1, 0, 0, 0], q: [1, 0, 0, 0] },
  sliceOn: true,
  sliceCenter: 0.2,
  sliceThickness: 0,
  sliceRelColor: false,
};
function setup() {
  let state = initialState(false);
  const release = vi.fn();
  const resume = vi.fn();
  const app = {
    state: () => state,
    replace: (s: AppState) => {
      state = s;
    },
    ui: { flashToast: vi.fn() },
    evolutionLab: {
      sceneForHistory: vi.fn(() => null),
      pauseReconciling: () => resume,
      reconcile: vi.fn(),
    },
    loadHints: new PendingLoadHints(() => 1),
    openedLink: { close: vi.fn() },
    clearPendingTransformEdits: vi.fn(),
    stopShows: vi.fn(),
    switchRenderMode: vi.fn(),
    cancelGlide: vi.fn(),
    stopBalloon: vi.fn(),
    currentMorphSystem: () => morphSystemOf(state),
    dropStaleSelection: vi.fn(),
    regenerateReplaced: vi.fn(),
    startBackgroundMorph: vi.fn(),
    finishMorph: vi.fn(),
    regenerate: vi.fn(),
    applyBackgroundNow: vi.fn(),
    pushDocumentLook: vi.fn(),
    surfaceActive: () => false,
    restartSurface: vi.fn(),
    refreshGuides: vi.fn(),
    refreshUi: vi.fn(),
    flameSeed: () => 13,
    solidSeed: () => 25,
    applyCameraPose: vi.fn(),
    pin: vi.fn(() => release),
    hydrate: vi.fn(async (): Promise<void> => {}),
    checkpoint: vi.fn(),
  } satisfies RestoreDeps;
  const restore = createSceneRestore(app);
  return { app, restore, release, resume };
}
function withMesh() {
  const snap = toSnapshot(initialState(false));
  snap.transforms[0] = {
    ...snap.transforms[0],
    emitter: {
      parts: [
        {
          primitive: { kind: "mesh", meshId: `mesh-sha256-${"a".repeat(64)}` },
          combine: "union",
        },
      ],
    },
  };
  return snap;
}
it("a second scene wins and releases the first scene's meshes before its read returns", async () => {
  const { app, restore, release } = setup();
  let done = () => {};
  app.hydrate.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        done = resolve;
      }),
  );
  const pending = restore.loadSceneSnapshot(withMesh());
  expect(app.checkpoint).not.toHaveBeenCalled();
  const target = toSnapshot(presetLoadState(app.state(), "pentatope"));
  expect(await restore.loadSceneSnapshot({ ...target, camera, fourD })).toBe(
    true,
  );
  expect(release).toHaveBeenCalledTimes(2);
  done();
  expect(await pending).toBe(false);
  expect(app.checkpoint).toHaveBeenCalledOnce();
  expect(app.applyCameraPose).toHaveBeenCalledWith(camera);
  expect(app.loadHints.owed).toMatchObject({
    pose: fourD,
    fit: false,
    landing: "load",
  });
  expect(app.state().transforms).toHaveLength(target.transforms.length);
  expect(release).toHaveBeenCalledTimes(2);
});
it("an edit before a mesh arrives keeps the edited document", async () => {
  const { app, restore, release } = setup();
  const pending = restore.loadSceneSnapshot(withMesh());
  app.state().pointSize += 2;
  expect(await pending).toBe(false);
  expect(app.checkpoint).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledOnce();
  expect(app.ui.flashToast).toHaveBeenCalledWith(
    expect.stringContaining("Scene changed"),
  );
});
it("a cancelled load cannot complain about a superseded mesh failure", async () => {
  const { app, restore, release } = setup();
  app.hydrate.mockRejectedValue(Error("missing"));
  const pending = restore.loadSceneSnapshot(withMesh());
  restore.cancelSceneLoad();
  expect(await pending).toBe(false);
  expect(release).toHaveBeenCalledOnce();
  expect(app.ui.flashToast).not.toHaveBeenCalled();
});
it("an aborted history read gives back its pins even before the read completes", async () => {
  const { app, restore, release } = setup();
  const signal = new AbortController();
  const pending = restore.prepareHistoryRestore(
    encodeScene(withMesh()),
    signal.signal,
  );
  signal.abort();
  expect(release).toHaveBeenCalled();
  expect(await pending).toBe(false);
  expect(app.ui.flashToast).not.toHaveBeenCalled();
});
it.each(["flame", "solid"] as const)(
  "undoing a tweak preserves the %s seed and does not create another checkpoint",
  async (mode) => {
    const { app, restore, release, resume } = setup();
    app.state().renderMode = mode;
    const snapshot = encodeScene(toSnapshot(app.state()));
    expect(
      await restore.prepareHistoryRestore(
        snapshot,
        new AbortController().signal,
      ),
    ).toBe(true);
    expect(release).not.toHaveBeenCalled();
    restore.restoreSnapshot(snapshot, false);
    expect(app.loadHints.owed).toMatchObject({
      landing: "inPlace",
      mode,
      seed: mode === "flame" ? 13 : 25,
    });
    expect(app.checkpoint).not.toHaveBeenCalled();
    expect(app.openedLink.close).not.toHaveBeenCalled();
    expect(resume).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  },
);
it("undoing a replacement restores its camera and 4D view and drops a still arriving mode", () => {
  const { app, restore } = setup();
  app.loadHints.clearAll();
  app.loadHints.willLand("load", true);
  app.loadHints.armMode("solid");
  const target = toSnapshot(presetLoadState(app.state(), "pentatope"));
  restore.restoreSnapshot(encodeScene(target), true, { camera, fourD });
  expect(app.applyCameraPose).toHaveBeenCalledWith(camera);
  expect(app.loadHints.owed).toMatchObject({
    landing: "step",
    pose: fourD,
    fit: false,
    mode: null,
  });
});
it("undoing back to a scene that was left before it had landed frames it", () => {
  const { app, restore } = setup();
  const target = toSnapshot(presetLoadState(app.state(), "pentatope"));
  restore.restoreSnapshot(encodeScene(target), true, {});
  expect(app.applyCameraPose).not.toHaveBeenCalled();
  expect(app.loadHints.owed).toMatchObject({
    landing: "step",
    pose: null,
    fit: true,
  });
});
it("a second undo takes over the first one's unfulfilled view and renderer", () => {
  const { app, restore } = setup();
  app.loadHints.clearAll();
  app.loadHints.willLand("step", false);
  app.loadHints.armMode("surface");
  app.loadHints.armPose(fourD);
  restore.restoreSnapshot(encodeScene(toSnapshot(app.state())), false);
  expect(app.loadHints.owed).toMatchObject({
    landing: "step",
    pose: fourD,
    fit: false,
    mode: "surface",
  });
});
