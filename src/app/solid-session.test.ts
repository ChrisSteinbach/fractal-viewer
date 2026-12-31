import { createRendererModes } from "./renderer-switch";
import { createSolidSession, type SolidSessionDeps } from "./solid-session";
import { initialState } from "./state-initial";
import { toSnapshot } from "./scene-snapshot";
import { FourDView } from "../view/four-d-view";
function setup(nonFlat = true) {
  let state = initialState(false);
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
  } as unknown as Worker;
  const view = {
    rotor: new FourDView().matrix(),
    sliceOn: true,
    sliceCenter: 0,
    sliceWidth: 0.1,
    sliceRelativeColor: false,
  };
  const geometry = {
    ...view,
    center: [0, 0, 0, 0],
    halfExtents: [1, 1, 1, 1],
    invWAmp: 1,
  } as ReturnType<SolidSessionDeps["fourDRenderSnapshot"]>;
  const modes = createRendererModes({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    trackAutoBackground: vi.fn(),
    renderErrorRecovery: () => () => {},
  });
  const app = {
    get state() {
      return state;
    },
    mode: modes.solid,
    createWorker: vi.fn(() => worker),
    coarsePointer: () => false,
    deviceMemory: () => undefined,
    ui: {
      setSampledSolidStatus: vi.fn(),
      setSolidBalloonAvailable: vi.fn(),
      setSolidTilingStatus: vi.fn(),
    },
    scene: {
      setVoxelTiling: vi.fn(),
      setVoxelGrid: vi.fn(),
      solidBalloonAvailable: () => true,
      invalidate: vi.fn(),
    },
    currentDocument: () => toSnapshot(state),
    customMeshWires: () => [],
    fourDRenderSnapshot: () => (nonFlat ? geometry : undefined),
    fourDWorkerView: () => view,
    nextRenderSeed: () => 11,
    showRenderError: vi.fn(),
    guides: { refresh: vi.fn() },
    refreshUi: vi.fn(),
    renderProgress: { changed: vi.fn(), restart: vi.fn() },
    thumbnails: { firstFrame: vi.fn(), dropStale: vi.fn() },
    noteRenderProgress: vi.fn(),
    timelineClip: { solidWorks: vi.fn() },
  } satisfies SolidSessionDeps;
  const solid = createSolidSession(app);
  solid.solidSession.enter();
  const grid = (viewRevision?: number) =>
    void worker.onmessage!(
      new MessageEvent("message", {
        data: {
          type: "grid",
          hierarchy: { status: "absent" },
          size: 64,
          iterationsDone: 10,
          iterationsBudget: 100,
          viewRevision,
        },
      }),
    );
  grid();
  return { app, solid, worker, grid, view };
}
it("a new 4D slice closes capture before the worker replies and ignores the old grid", () => {
  const { app, solid, grid, view } = setup();
  expect(solid.solidSession.hasFirstFrame).toBe(true);
  solid.commitView({ ...view, sliceCenter: 0.3 });
  expect(solid.solidSession.hasFirstFrame).toBe(false);
  grid();
  expect(app.scene.setVoxelGrid).toHaveBeenCalledTimes(1);
  expect(solid.solidSession.hasFirstFrame).toBe(false);
  grid(1);
  expect(solid.solidSession.hasFirstFrame).toBe(true);
  expect(app.scene.setVoxelGrid).toHaveBeenCalledTimes(2);
});
it("the same 4D endpoint keeps the finished frame", () => {
  const { solid, worker, view } = setup();
  solid.commitView(view);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(solid.solidSession.hasFirstFrame).toBe(true);
});
it("a flat tiling edit updates the material and keeps the worker", () => {
  const { app, solid, worker } = setup(false);
  solid.applySolidTilingEdit();
  expect(app.scene.setVoxelTiling).toHaveBeenCalledTimes(2);
  expect(worker.terminate).not.toHaveBeenCalled();
  expect(solid.solidSession.hasFirstFrame).toBe(true);
});

it.each([false, true])(
  "releases a worker whose initial post failed, non-flat %s",
  (nonFlat) => {
    const { app, solid, worker } = setup(nonFlat);
    const terminate = vi.fn();
    const badWorker = {
      postMessage: () => {
        throw new Error("cannot clone");
      },
      terminate,
    } as unknown as Worker;
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      app.createWorker.mockReturnValueOnce(badWorker);
      solid.restart(false);
      expect(worker.terminate).toHaveBeenCalledOnce();
      expect(terminate).toHaveBeenCalledOnce();
      expect(solid.status.phase).toBe("failed");
      expect(badWorker.onmessage).toBeNull();
      expect(solid.solidSession.hasFirstFrame).toBe(false);
      expect(app.state.renderMode).toBe("points");
      expect(app.showRenderError).toHaveBeenCalledOnce();
    } finally {
      report.mockRestore();
    }
  },
);
