import { createStillExport, nextPaint } from "./still-export";
import { beginSampledSolidStatus } from "./solid-render-status";
import type { RenderMode } from "./state-model";
import type { ExportRun } from "../browser/export-progress";
import { SurfaceCaptureCostError } from "../browser/capture-cost";

function setup(mode: RenderMode = "surface") {
  const size = { width: 512, height: 256 };
  const image = { ...size, blob: new Blob() };
  const run: ExportRun = {
    cancelled: false,
    stop: null,
    end: vi.fn(),
    report: vi.fn(),
  };
  const begin = vi.fn(() => run);
  const scene = {
    exportSize: vi.fn(() => size),
    predictSolidCaptureMs: () => null,
    captureSolidFrame: vi.fn(async () => image),
    flameRenderSize: () => size,
    captureFlameFrame: vi.fn(async () => image),
    captureFrame: vi.fn(async () => image),
    surface: {
      predictSurfaceCaptureMs: () => 20,
    },
  };
  const frames = {
    captureHeld: false,
    savePng: vi.fn(async () => image),
    compute: { renderer: null, cancel: vi.fn() },
  };
  const glass = vi.fn(async () => image);
  const wait = vi.fn(async (): Promise<string | null> => null);
  const app = {
    state: () => ({ renderMode: mode, exportScale: 2 as const }),
    scene,
    ui: { flashToast: vi.fn(), setSavePngBusy: vi.fn() },
    surfaceSession: { mode: "surface" as const, canDraw: false },
    surfaceFrames: frames,
    renderProgress: { changed: vi.fn() },
    exportProgress: {
      active: false,
      begin,
      requestCancel: vi.fn(),
      requestDeliverEarly: vi.fn(),
    },
    exportWait: { planRenderWait: vi.fn(() => ({ awaitReady: wait })) },
    solidStatus: () => beginSampledSolidStatus(64, 1000),
    recording: () => false,
    giveWay: vi.fn(async (): Promise<void> => {}),
    roundedGlassActive: () => mode === "glass",
    glassPngPlan: () => ({
      detail: "Glass",
      predictedMs: null,
      cancellable: true,
      holdsSurfaceTracer: false,
      capture: glass,
    }),
    surfaceActive: () => mode === "surface",
    flameRenderDims: () => null,
    settleFlameBackdropView: vi.fn(async (): Promise<void> => {}),
    downloadBlob: vi.fn(),
    nextPaint: vi.fn(async (): Promise<void> => {}),
  };
  return {
    still: createStillExport(app),
    app,
    frames,
    scene,
    glass,
    wait,
    begin,
    run,
  };
}

it("reserves a single save while a stopped clip still owns the canvas", async () => {
  const { app, still, frames, begin } = setup();
  let release = () => {};
  app.giveWay.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const saving = still.save();
  await still.save();
  expect(begin).not.toHaveBeenCalled();
  expect(frames.captureHeld).toBe(false);
  release();
  await saving;
  expect(begin).toHaveBeenCalledTimes(1);
  expect(app.downloadBlob).toHaveBeenCalledTimes(1);
});
it("stands aside for the first Surface frame, then holds both view and tracer through capture", async () => {
  const { still, frames, wait, app } = setup();
  const events: boolean[][] = [];
  const record = () => events.push([frames.captureHeld, still.holdsBackdrop]);
  app.nextPaint.mockImplementation(async () => {
    record();
  });
  wait.mockImplementation(async () => {
    record();
    return null;
  });
  app.settleFlameBackdropView.mockImplementation(async () => {
    record();
  });
  await still.save();
  record();
  expect(events).toEqual([
    [true, false],
    [false, false],
    [true, true],
    [false, false],
  ]);
  expect(frames.savePng).toHaveBeenCalledWith(2, expect.anything());
});
it("a render stopped while waiting never falls back to the cloud", async () => {
  const { still, wait, scene, app, run } = setup("flame");
  wait.mockResolvedValue("Stopped");
  await still.save();
  expect(scene.captureFrame).not.toHaveBeenCalled();
  expect(scene.captureFlameFrame).not.toHaveBeenCalled();
  expect(app.ui.flashToast).toHaveBeenCalledWith("Stopped");
  expect(run.end).toHaveBeenCalledOnce();
});
it("a failed backdrop releases the view and tracer and allows a retry", async () => {
  const { still, app, frames } = setup();
  app.settleFlameBackdropView.mockRejectedValueOnce(Error("lost"));
  await still.save();
  expect([still.holdsBackdrop, frames.captureHeld]).toEqual([false, false]);
  await still.save();
  expect(app.downloadBlob).toHaveBeenCalledOnce();
});
it("pins a recorded cloud at native scale", async () => {
  const { still, app, scene } = setup("points");
  app.recording = () => true;
  await still.save();
  expect(scene.captureFrame).toHaveBeenCalledWith(1);
});
it("keeps the Solid status in the saved file name", async () => {
  const { still, app, scene } = setup("solid");
  await still.save();
  expect(scene.captureSolidFrame).toHaveBeenCalledWith(2);
  expect(app.downloadBlob).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringMatching(/solid/i),
  );
});
it("uses the Glass session's own capture", async () => {
  const { still, glass, wait } = setup("glass");
  await still.save();
  expect(glass).toHaveBeenCalledOnce();
  expect(wait).not.toHaveBeenCalled();
});

it("reports a cancellation whose submitted GPU work did not finish in time", async () => {
  const { still, app, frames, run } = setup();
  const message =
    "Export cancelled. The graphics card did not finish queued work in time.";
  frames.savePng.mockImplementationOnce(async () => {
    Object.defineProperty(run, "cancelled", { value: true });
    throw new SurfaceCaptureCostError(message);
  });

  await still.save();

  expect(app.ui.flashToast).toHaveBeenCalledWith(message);
  expect(app.downloadBlob).not.toHaveBeenCalled();
  expect(run.end).toHaveBeenCalledOnce();
  expect(frames.captureHeld).toBe(false);
});
it("a hidden tab can still start a capture", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  try {
    const paint = nextPaint();
    await vi.runAllTimersAsync();
    await paint;
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
