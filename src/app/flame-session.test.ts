import { createRendererModes } from "./renderer-switch";
import { createFlameSession, type FlameSessionDeps } from "./flame-session";
import { initialState } from "./state-initial";
import { toSnapshot } from "./scene-snapshot";

function setup({ isolated = false, motionActive = false } = {}) {
  let state = initialState(false);
  const workers: Worker[] = [];
  let seed = 5;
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
    mode: modes.flame,
    createWorker: vi.fn(() => {
      const worker = {
        postMessage: vi.fn(),
        terminate: vi.fn(),
      } as unknown as Worker;
      workers.push(worker);
      return worker;
    }),
    isolated: () => isolated,
    coarsePointer: () => false,
    deviceMemory: () => undefined,
    flamePerfEnabled: () => false,
    flameMotion: { look: null, active: motionActive },
    flameBalloonEchoSnapshot: () => undefined,
    flameBalloonPaletteSnapshot: () => undefined,
    ui: {
      setFlameBackendNote: vi.fn(),
      setFlameEstimateProgress: vi.fn(),
      setFlameEstimating: vi.fn(),
      setFlameProgress: vi.fn(),
      setFlameSupersampleNote: vi.fn(),
      setFlameTilingOutcome: vi.fn(),
      updateLabels: vi.fn(),
    },
    scene: {
      flameProjectionMatrix: vi.fn(),
      flameRenderSize: () => ({ width: 8, height: 4 }),
      exitFlameSession: vi.fn(),
      invalidate: vi.fn(),
      setFlameImage: vi.fn(),
    },
    currentDocument: () => toSnapshot(state),
    customMeshWires: () => [],
    fourDRenderSnapshot: () => undefined,
    nextRenderSeed: () => ++seed,
    showRenderError: vi.fn(),
    guides: { refresh: vi.fn() },
    refreshUi: vi.fn(),
    renderProgress: { changed: vi.fn(), restart: vi.fn() },
    thumbnails: { firstFrame: vi.fn(), dropStale: vi.fn() },
    noteRenderProgress: vi.fn(),
  } satisfies FlameSessionDeps;
  const flame = createFlameSession(app);
  flame.flameSession.enter();
  return { app, flame, workers };
}
it("a palette restart reuses the active seed once and leaves the canvas warm", () => {
  const { app, flame, workers } = setup();
  flame.restart(true);
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  expect(workers[1].postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ type: "start", seed: 6 }),
  );
  expect(app.scene.exitFlameSession).not.toHaveBeenCalled();
  flame.restart();
  expect(flame.seed).toBe(7);
  flame.flameSession.exit();
  expect(flame.dimensions).toBeNull();
  expect(app.state.renderMode).toBe("points");
  expect(app.scene.exitFlameSession).toHaveBeenCalledOnce();
});
it("keeps the previous Flame image visible during a motion restart while capture waits", () => {
  const { flame, workers, app } = setup({ motionActive: true });
  expect(flame.canDisplay).toBe(false);
  workers[0].onmessage!(
    new MessageEvent("message", {
      data: {
        type: "progress",
        image: new Uint8Array(128),
        width: 8,
        height: 4,
        iterationsDone: 20,
        iterationsBudget: 40,
      },
    }),
  );
  expect(flame.flameSession.hasFirstFrame).toBe(true);
  expect(app.thumbnails.firstFrame).toHaveBeenCalledWith("flame");
  expect(flame.presentSharedFlameFrame()).toBe(false);
  workers[0].onmessage!(
    new MessageEvent("message", {
      data: { type: "restarted", iterationsBudget: 40 },
    }),
  );
  expect(flame.flameSession.hasFirstFrame).toBe(false);
  expect(flame.canDisplay).toBe(true);
  flame.flameSession.exit();
  expect(flame.canDisplay).toBe(false);
});
it("a shared frame can be tone mapped again until its session ends", () => {
  const { app, flame, workers } = setup({ isolated: true });
  workers[0].onmessage!(
    new MessageEvent("message", {
      data: {
        type: "sharedFrame",
        slot: 0,
        maxHits: 1,
        hitMass: 1,
        iterationsDone: 1,
        iterationsBudget: 10,
      },
    }),
  );
  expect(flame.presentSharedFlameFrame()).toBe(true);
  expect(app.scene.setFlameImage).toHaveBeenCalledTimes(2);
  flame.flameSession.exit();
  expect(flame.presentSharedFlameFrame()).toBe(false);
});

it("a failed worker allocation during restart releases the old flame and restores Points", () => {
  const { app, flame, workers } = setup();
  const failure = new Error("no worker");
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    app.createWorker.mockImplementationOnce(() => {
      throw failure;
    });
    flame.restart();
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(app.state.renderMode).toBe("points");
    expect(flame.dimensions).toBeNull();
    expect(app.showRenderError).toHaveBeenCalledOnce();
  } finally {
    report.mockRestore();
  }
});

it("a lost picture without a shared frame is asked for again", () => {
  const { flame, workers } = setup();
  vi.mocked(workers[0].postMessage).mockClear();
  flame.restorePicture();
  expect(workers[0].postMessage).toHaveBeenCalledWith({
    type: "setExposure",
    exposure: initialState(false).flame.exposure,
  });
});

it("a lost picture with a shared frame is redrawn without asking", () => {
  const { app, flame, workers } = setup({ isolated: true });
  workers[0].onmessage!(
    new MessageEvent("message", {
      data: {
        type: "sharedFrame",
        slot: 0,
        maxHits: 1,
        hitMass: 1,
        iterationsDone: 1,
        iterationsBudget: 10,
      },
    }),
  );
  vi.mocked(workers[0].postMessage).mockClear();
  flame.restorePicture();
  expect(app.scene.setFlameImage).toHaveBeenCalledTimes(2);
  expect(workers[0].postMessage).not.toHaveBeenCalled();
});
