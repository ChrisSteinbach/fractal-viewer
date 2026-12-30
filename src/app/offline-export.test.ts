import { SurfaceCaptureCostError } from "../browser/capture-cost";
import {
  ClipMaker,
  runOfflineExport,
  type ClipSource,
  type OfflineExportDeps,
} from "./offline-export";
import type { ClipExportStatus } from "./output-panel";
import type { OfflineEncoderSession } from "./video-encode";

/** Scripted deps: logs every call in order, runs until `stopAfterSteps`
 * stepFrame calls have completed (simulating the player's `done` landing
 * inside that step), and lets individual tests override any dep. */
function makeDeps(
  overrides: Partial<OfflineExportDeps> & { stopAfterSteps?: number } = {},
): { deps: OfflineExportDeps; log: string[] } {
  const log: string[] = [];
  let steps = 0;
  let running = true;
  const stopAfterSteps = overrides.stopAfterSteps ?? Infinity;
  const deps: OfflineExportDeps = {
    startMs: 1000,
    frameMs: 100,
    maxFrames: 1000,
    totalFrames: 1000,
    stepFrame: (nowMs) => {
      steps++;
      log.push(`step@${String(nowMs)}`);
      if (steps >= stopAfterSteps) running = false;
      return Promise.resolve();
    },
    running: () => running,
    renderParked: () => false,
    nextParkSignal: () => {
      log.push("parkSignal");
      return Promise.resolve();
    },
    renderFrame: (nowMs) => {
      log.push(`render@${String(nowMs)}`);
    },
    encodeFrame: (index) => {
      log.push(`encode#${String(index)}`);
      return Promise.resolve();
    },
    onProgress: (done, total) =>
      log.push(`progress:${String(done)}/${String(total)}`),
    yieldToUi: () => {
      log.push("yield");
      return Promise.resolve();
    },
    ...overrides,
  };
  return { deps, log };
}

describe("runOfflineExport", () => {
  it("steps, renders, encodes, and reports each frame in order at exact virtual times", async () => {
    const { deps, log } = makeDeps({ stopAfterSteps: 3, totalFrames: 2 });

    const run = await runOfflineExport(deps);

    // Two full frames at t=1000 and t=1100; the third step learns the run
    // ended, so frame 2 is never rendered or encoded.
    expect(log).toEqual([
      "step@1000",
      "render@1000",
      "encode#0",
      "progress:1/2",
      "yield",
      "step@1100",
      "render@1100",
      "encode#1",
      "progress:2/2",
      "yield",
      "step@1200",
    ]);
    expect(run).toEqual({ frames: 2, capped: false });
  });

  it("awaits an async renderFrame before encoding its frame", async () => {
    // The surface compute path traces on the GPU inside renderFrame — the
    // encode must observe the completed paint, never race it.
    const { deps, log } = makeDeps({
      stopAfterSteps: 2,
      renderFrame: async (nowMs) => {
        log.push(`render-start@${String(nowMs)}`);
        await Promise.resolve();
        log.push(`render-done@${String(nowMs)}`);
      },
    });

    const run = await runOfflineExport(deps);

    expect(log.slice(0, 4)).toEqual([
      "step@1000",
      "render-start@1000",
      "render-done@1000",
      "encode#0",
    ]);
    expect(run.frames).toBe(1);
  });

  it("captures nothing when the run is already over before frame 0", async () => {
    const { deps, log } = makeDeps({ running: () => false });

    const run = await runOfflineExport(deps);

    expect(log).toEqual([]);
    expect(run).toEqual({ frames: 0, capped: false });
  });

  it("does not step again after a stop lands between frames", async () => {
    // The stop arrives during the yield after frame 0 — the loop's
    // condition check must catch it without ticking the virtual clock once
    // more.
    let running = true;
    const { deps, log } = makeDeps({
      running: () => running,
      yieldToUi: () => {
        log.push("yield");
        running = false;
        return Promise.resolve();
      },
    });
    const run = await runOfflineExport(deps);

    expect(log).toEqual([
      "step@1000",
      "render@1000",
      "encode#0",
      "progress:1/1000",
      "yield",
    ]);
    expect(run).toEqual({ frames: 1, capped: false });
  });

  it("cuts at maxFrames and reports the cap when the playback outlives it", async () => {
    const { deps, log } = makeDeps({ maxFrames: 2, totalFrames: 2 });

    const run = await runOfflineExport(deps);

    expect(log.filter((e) => e.startsWith("step"))).toEqual([
      "step@1000",
      "step@1100",
    ]);
    expect(run).toEqual({ frames: 2, capped: true });
  });

  it("a natural end on the run's last step is not reported as capped", async () => {
    // The player's done lands inside step 2 with maxFrames 2: the loop
    // exits by the running() check, not the cap — running() is false, so
    // capped must be too.
    const { deps } = makeDeps({ maxFrames: 3, stopAfterSteps: 3 });

    const run = await runOfflineExport(deps);

    expect(run).toEqual({ frames: 2, capped: false });
  });

  it("awaits the encoder before advancing the clock (backpressure)", async () => {
    // encode#0 resolves only when released; no second stepFrame may run
    // before that.
    const log: string[] = [];
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { deps } = makeDeps({ maxFrames: 2 });
    const slowDeps: OfflineExportDeps = {
      ...deps,
      stepFrame: (nowMs) => {
        log.push(`step@${String(nowMs)}`);
        return Promise.resolve();
      },
      encodeFrame: (index) => {
        log.push(`encode#${String(index)}`);
        return index === 0 ? gate : Promise.resolve();
      },
    };

    const runPromise = runOfflineExport(slowDeps);
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(["step@1000", "encode#0"]);

    release?.();
    await runPromise;
    expect(log).toEqual(["step@1000", "encode#0", "step@1100", "encode#1"]);
  });

  it("propagates an encoder failure without capturing further frames", async () => {
    const { deps, log } = makeDeps({
      encodeFrame: (index) => {
        log.push(`encode#${String(index)}`);
        return Promise.reject(new Error("hardware encoder died"));
      },
    });

    await expect(runOfflineExport(deps)).rejects.toThrow(
      "hardware encoder died",
    );
    expect(log.filter((e) => e.startsWith("step"))).toEqual(["step@1000"]);
    expect(log.filter((e) => e.startsWith("progress"))).toEqual([]);
  });

  it("parks on a converging render keyframe, repaints while still parked, and captures the converged still once unparked", async () => {
    // Two convergence progress chunks: wake #1 is still parked (a repaint,
    // not a capture), wake #2 is the budget-met resume that unparks — it
    // must NOT paint inside the park loop, so the only paint at t=1000
    // after that is the normal capture render right after the loop.
    let parkSignals = 0;
    const { deps, log } = makeDeps({
      stopAfterSteps: 2,
      totalFrames: 1,
      renderParked: () => parkSignals < 2,
      nextParkSignal: () => {
        parkSignals++;
        log.push("parkSignal");
        return Promise.resolve();
      },
    });

    const run = await runOfflineExport(deps);

    expect(log).toEqual([
      "step@1000",
      "parkSignal",
      "render@1000",
      "parkSignal",
      "render@1000",
      "encode#0",
      "progress:1/1",
      "yield",
      "step@1100",
    ]);
    expect(run).toEqual({ frames: 1, capped: false });
  });

  it("leaves out a frame that a stop kept from being drawn", async () => {
    let running = true;
    const { deps, log } = makeDeps({
      running: () => running,
      renderFrame: (nowMs) => {
        if (nowMs === 1100) running = false;
      },
    });

    const run = await runOfflineExport(deps);

    expect(log.filter((e) => e.startsWith("encode"))).toEqual(["encode#0"]);
    expect(run).toEqual({ frames: 1, capped: false });
  });

  it("captures nothing when a stop lands while parked", async () => {
    // renderParked never clears on its own — only the stop (flipped by the
    // second park signal) ends the park loop, so nothing downstream of it
    // (the capture render, the encode) may run.
    let running = true;
    let parkSignals = 0;
    const { deps, log } = makeDeps({
      running: () => running,
      renderParked: () => true,
      nextParkSignal: () => {
        parkSignals++;
        log.push("parkSignal");
        if (parkSignals >= 2) running = false;
        return Promise.resolve();
      },
    });

    const run = await runOfflineExport(deps);

    expect(log).toEqual([
      "step@1000",
      "parkSignal",
      "render@1000",
      "parkSignal",
    ]);
    expect(run).toEqual({ frames: 0, capped: false });
  });

  it("never consults the park signal on a run that never parks", async () => {
    const { deps, log } = makeDeps({ stopAfterSteps: 2 });

    await runOfflineExport(deps);

    expect(log).not.toContain("parkSignal");
  });
});

describe("ClipMaker", () => {
  /** A page with a canvas and an encoder, and a clip of three frames for it. The
   * canvas shows the frame that was drawn last. */
  function setUp() {
    const app = {
      size: { height: 400, width: 640 },
      picture: "the live view",
      /** The time that the page stands at, if it does. */
      time: null as number | null,
      button: null as string | null,
      buttons: [] as (string | null)[],
      card: null as ClipExportStatus | null,
      cards: [] as (ClipExportStatus | null)[],
      toasts: [] as string[],
      files: [] as { text: Promise<string>; name: string }[],
      centered: 0,
      opened: null as object | null,
      canOpen: true,
      /** What was done with the encoder. */
      encoder: { aborted: false, error: null as string | null },
      page: new EventTarget(),
    };
    const session = (): OfflineEncoderSession => {
      const pictures: string[] = [];
      return {
        encodeFrame: (_, index) => {
          pictures[index] = app.picture;
          return Promise.resolve();
        },
        finish: () =>
          Promise.resolve(
            app.encoder.error === null && pictures.length > 0
              ? new Blob([pictures.join("|")])
              : null,
          ),
        abort: () => {
          app.encoder.aborted = true;
        },
        get error() {
          return app.encoder.error;
        },
        frames: 0,
      };
    };
    const clips = new ClipMaker({
      canvas: app.size as HTMLCanvasElement,
      clock: {
        standAt: (ms) => (app.time = ms),
        release: () => (app.time = null),
      },
      renderProgress: { next: () => Promise.resolve() },
      openEncoder: (plan) => {
        app.opened = plan;
        return Promise.resolve(app.canOpen ? session() : null);
      },
      holdSize: (scale = 1) => {
        app.size.width = 640 * scale;
      },
      releaseSize: () => {
        app.size.width = 640;
      },
      center: () => app.centered++,
      arrive: () => {
        // By the clip's time it might never.
        expect(app.time).toBeNull();
        app.picture = "the view, arrived";
      },
      page: app.page,
      ui: {
        flashToast: (text) => app.toasts.push(text),
        setClipExportStatus: (status) => app.cards.push((app.card = status)),
      },
      download: (blob, name) => app.files.push({ text: blob.text(), name }),
    });
    const clip = { running: false, ended: false, steps: 0, start: 0 };
    const source = (change: Partial<ClipSource> = {}): ClipSource => ({
      fps: 10,
      seconds: 0.3,
      maxFrames: 1200,
      totalFrames: 3,
      wanted: () => true,
      begin: () => {
        clip.running = true;
        clip.start = app.time ?? NaN;
      },
      stepFrame: () => {
        if (clip.steps++ === 3) clip.running = false;
        return Promise.resolve();
      },
      running: () => clip.running,
      renderParked: () => false,
      renderFrame: (now) => {
        expect(app.time).toBe(now);
        app.picture = `at ${String(Math.round(now - clip.start))}`;
      },
      stop: () => {
        clip.running = false;
      },
      complete: (frames) => frames === 3,
      end: () => {
        clip.ended = true;
      },
      progress: (text) => app.buttons.push((app.button = text)),
      saved: "All of it saved",
      stopped: "It was stopped",
      ...change,
    });
    return { app, clip, clips, source };
  }

  it("makes a file of the frames, each at its own time", async () => {
    const { app, clip, clips, source } = setUp();
    expect(await clips.make(source())).toBe(true);

    expect(app.opened).toEqual({
      width: 640,
      height: 400,
      fps: 10,
      seconds: 0.3,
    });
    expect(app.files).toHaveLength(1);
    expect(await app.files[0].text).toBe("at 0|at 100|at 200");
    expect(app.files[0].name).toMatch(/^fractal-\d+\.mp4$/);
    expect(app.toasts).toEqual(["All of it saved"]);
    expect(app.card).toMatchObject({
      phase: "saved",
      partial: false,
      frames: 3,
      fileName: app.files[0].name,
    });
    expect(clip.ended).toBe(true);
  });

  it("says on the button and the card how far it is", async () => {
    const { app, clips, source } = setUp();
    await clips.make(source({ detail: () => "half drawn" }));
    expect(app.buttons).toEqual([
      "0%",
      "33% · half drawn",
      "67% · half drawn",
      "100% · half drawn",
      null,
    ]);
    const running = app.cards.filter((card) => card?.phase === "running");
    expect(running.map((card) => [card.done, card.total])).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    // Nobody can say how long it takes before there is a frame.
    expect(running[0].leftMs).toBeUndefined();
    expect(running[1].leftMs).toBeGreaterThanOrEqual(0);
    expect(running[3].leftMs).toBe(0);
  });

  it("holds the canvas at the clip's size, and gives everything back", async () => {
    const { app, clips, source } = setUp();
    const during: unknown[] = [];
    await clips.make(
      source({
        scale: 2,
        renderFrame: () => {
          during.push([app.size.width, clips.making, app.centered]);
        },
      }),
    );
    expect(app.opened).toMatchObject({ width: 1280 });
    expect(during[0]).toEqual([1280, true, 1]);
    expect(app.size.width).toBe(640);
    expect(clips.making).toBe(false);
    expect(app.centered).toBe(2);
    expect(app.time).toBeNull();
    expect(app.picture).toBe("the view, arrived");
  });

  it("saves what there is of a clip that is stopped", async () => {
    const { app, clips, source } = setUp();
    await clips.make(
      source({
        renderFrame: (now) => {
          if (app.buttons.length === 3) {
            app.picture = "an empty canvas";
            clips.stop();
          } else app.picture = `drawn ${String(now > 0)}`;
        },
      }),
    );
    expect(await app.files[0].text).toBe("drawn true|drawn true");
    expect(app.toasts).toEqual(["It was stopped — partial clip saved"]);
    expect(app.card).toMatchObject({
      phase: "saved",
      partial: true,
      frames: 2,
    });
  });

  it("is stopped by a new size of the window, which no encoder can take", async () => {
    const { app, clips, source } = setUp();
    await clips.make(
      source({
        renderFrame: () => {
          if (app.buttons.length === 2)
            app.page.dispatchEvent(new Event("resize"));
        },
      }),
    );
    expect(app.card).toMatchObject({
      phase: "saved",
      partial: true,
      frames: 1,
    });
  });

  it("leaves no file, and no card, when it is stopped before its first frame", async () => {
    const { app, clips, source } = setUp();
    await clips.make(source({ renderFrame: () => clips.stop() }));
    expect(app.files).toEqual([]);
    expect(app.encoder.aborted).toBe(true);
    expect(app.toasts).toEqual(["It was stopped — no frame was finished"]);
    expect(app.card).toBeNull();
    expect(app.button).toBeNull();
  });

  it("ends the show that is longer than a clip may be", async () => {
    const { app, clip, clips, source } = setUp();
    await clips.make(source({ maxFrames: 2, totalFrames: 2 }));
    expect(clip.running).toBe(false);
    expect(await app.files[0].text).toBe("at 0|at 100");
    expect(app.card).toMatchObject({
      phase: "saved",
      partial: true,
      frames: 2,
    });
  });

  it("is whole when it has no other end than its length", async () => {
    const { app, clip, clips, source } = setUp();
    await clips.make(
      source({
        maxFrames: 3,
        complete: () => clip.running,
        stepFrame: async () => {},
      }),
    );
    expect(app.toasts).toEqual(["All of it saved"]);
  });

  it("does not care about the window any more when it is over", async () => {
    const { app, clips, source } = setUp();
    const stop = vi.fn();
    await clips.make(source({ stop }));
    app.page.dispatchEvent(new Event("resize"));
    expect(stop).not.toHaveBeenCalled();
  });

  it("does not begin a clip that nobody wants any more", async () => {
    const { app, clip, clips, source } = setUp();
    expect(await clips.make(source({ scale: 2, wanted: () => false }))).toBe(
      true,
    );
    expect(clip.steps).toBe(0);
    expect(app.encoder.aborted).toBe(true);
    expect(app.size.width).toBe(640);
    expect([app.files, app.toasts, app.cards]).toEqual([[], [], []]);
  });

  it("tells its caller that this browser cannot encode it", async () => {
    const { app, clip, clips, source } = setUp();
    app.canOpen = false;
    expect(await clips.make(source({ scale: 2 }))).toBe(false);
    expect(clip.steps).toBe(0);
    expect(app.size.width).toBe(640);
    // What to do instead is for the caller, and so are the words.
    expect(app.toasts).toEqual([]);
  });

  it("keeps the frames before one that would take too long", async () => {
    const { app, clip, clips, source } = setUp();
    await clips.make(
      source({
        renderFrame: () => {
          if (clip.steps === 3)
            throw new SurfaceCaptureCostError("Too slow here.");
          app.picture = "drawn";
        },
      }),
    );
    expect(await app.files[0].text).toBe("drawn|drawn");
    expect(app.toasts).toEqual(["It was stopped — Too slow here."]);
    expect(app.card).toMatchObject({
      phase: "saved",
      partial: true,
      frames: 2,
    });
  });

  it("says why there is no file when that was the first one", async () => {
    const { app, clips, source } = setUp();
    await clips.make(
      source({
        renderFrame: () => {
          throw new SurfaceCaptureCostError("Too slow here.");
        },
      }),
    );
    expect(app.files).toEqual([]);
    expect(app.toasts).toEqual(["Too slow here."]);
    expect(app.card).toEqual({ phase: "failed", message: "Too slow here." });
  });

  it("gives up a clip whose encoder fails, and everything back", async () => {
    const { app, clip, clips, source } = setUp();
    const encodes = vi.fn(() => {
      app.encoder.error = "the encoder died";
      throw new Error(app.encoder.error);
    });
    await clips.make(source({ scale: 2, renderFrame: encodes }));
    expect(app.encoder.aborted).toBe(true);
    expect(app.files).toEqual([]);
    expect(app.toasts).toEqual(["Export failed: the encoder died"]);
    expect(app.card).toEqual({ phase: "failed", message: "the encoder died" });
    expect([clip.running, clip.ended, clips.making]).toEqual([
      false,
      true,
      false,
    ]);
    expect([app.size.width, app.time, app.button]).toEqual([640, null, null]);
  });

  it("says so when the encoder has nothing to give in the end", async () => {
    const { app, clips, source } = setUp();
    await clips.make(
      source({
        renderFrame: () => {
          app.encoder.error = "it was all for nothing";
        },
      }),
    );
    expect(app.files).toEqual([]);
    expect(app.toasts).toEqual(["Export failed: it was all for nothing"]);
    expect(app.card).toEqual({
      phase: "failed",
      message: "it was all for nothing",
    });
  });

  it("makes one clip at a time", async () => {
    const { app, clips, source } = setUp();
    const order: string[] = [];
    const first = clips.make(
      source({ scale: 2, end: () => order.push("the first is over") }),
    );
    const second = clips.make(
      source({
        begin: () => order.push(`the second begins, ${String(app.size.width)}`),
        maxFrames: 1,
      }),
    );
    await Promise.all([first, second]);
    expect(order).toEqual(["the first is over", "the second begins, 640"]);
  });
});
