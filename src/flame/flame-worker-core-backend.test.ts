import {
  harness,
  startCommand,
  noteEvents,
  progressEvents,
  drainAsync,
  backendEvents,
  BALLOON_ECHO,
  ORTHOGRAPHIC,
  gpuUnavailableEvents,
  stepScheduler,
  fakeClock,
  flushMicrotasks,
} from "./flame-worker-core.fixture";
import { accumulateFlame } from "./flame";
import {
  type FlameAccumBackend,
  type GpuBackendRequest,
  FlameGpuSizeError,
  FlameGpuUnavailableError,
} from "./flame-accum-backend";
import { createFlameHistogram } from "./flame-histogram";
import { buildPaletteLUT } from "../look/palette";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import type { FlameWorkerEvent } from "./flame-worker-protocol";
import { FlameWorkerSession } from "./flame-worker-core";

// ---------------------------------------------------------------------------
// Supersample: proactive budget clamp
// ---------------------------------------------------------------------------

describe("FlameWorkerSession proactive supersample budget", () => {
  it("clamps against the start command's own budget when it carries one", () => {
    // Same 10x10 @ 3x geometry as the deps-budget test below, but the budget
    // rides in the start command — the path flame-session.ts actually uses.
    // Without it, the built-in floor (millions of buckets) would clamp nothing.
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        width: 10,
        height: 10,
        requestedSupersample: 3,
        maxAccumBuckets: 450,
      }),
    );
    scheduler.drain();

    expect(noteEvents(events)[0]).toEqual({
      type: "supersampleNote",
      effective: 2,
      requested: 3,
    });
  });

  it("clamps to the largest supersample that fits a small injected budget", () => {
    // width * height = 100; requested 3x = 900 buckets (too big for a 450
    // budget); 2x = 400 buckets (fits) -> effective 2.
    const { session, events, scheduler } = harness({ maxAccumBuckets: 450 });
    session.handle(
      startCommand({ width: 10, height: 10, requestedSupersample: 3 }),
    );
    scheduler.drain();

    expect(noteEvents(events)[0]).toEqual({
      type: "supersampleNote",
      effective: 2,
      requested: 3,
    });
  });

  it("never clamps below 1x even when the budget is tiny", () => {
    const { session, events, scheduler } = harness({ maxAccumBuckets: 1 });
    session.handle(
      startCommand({ width: 10, height: 10, requestedSupersample: 3 }),
    );
    scheduler.drain();

    expect(noteEvents(events)[0]).toEqual({
      type: "supersampleNote",
      effective: 1,
      requested: 3,
    });
    const last = progressEvents(events).at(-1)!;
    expect(last.width).toBe(10); // display size unaffected by the accumulator clamp.
  });
});

// ---------------------------------------------------------------------------
// OOM guard: reactive ratchet-and-retry
// ---------------------------------------------------------------------------

describe("FlameWorkerSession reactive OOM guard", () => {
  function throwOnceThenRealAccumulate(): {
    accumulate: typeof accumulateFlame;
    calls: { width: number; height: number }[];
  } {
    const calls: { width: number; height: number }[] = [];
    let thrown = false;
    const accumulate: typeof accumulateFlame = (...args) => {
      const [, , width, height] = args;
      calls.push({ width, height });
      if (!thrown) {
        thrown = true;
        throw new Error("simulated allocation failure");
      }
      return accumulateFlame(...args);
    };
    return { accumulate, calls };
  }

  it("ratchets the supersample down by one and retries at the smaller size", () => {
    const { accumulate, calls } = throwOnceThenRealAccumulate();
    const { session, events, scheduler } = harness({ accumulate });
    session.handle(
      startCommand({ width: 10, height: 10, requestedSupersample: 2 }),
    );
    scheduler.drain();

    expect(calls).toEqual([
      { width: 20, height: 20 }, // the failed 2x attempt.
      { width: 10, height: 10 }, // retried at 1x.
    ]);

    const notes = noteEvents(events);
    expect(notes[0]).toEqual({
      type: "supersampleNote",
      effective: null,
      requested: 2,
    }); // first attempt: 2x fit the (default, huge) budget, no clamp noted yet.
    expect(notes[1]).toEqual({
      type: "supersampleNote",
      effective: 1,
      requested: 2,
    }); // learned-from-failure ratchet down to 1x.

    // The retry succeeded and ran to completion.
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(500);
  });

  it("gives up and emits an error when even 1x fails", () => {
    const alwaysThrows: typeof accumulateFlame = () => {
      throw new Error("simulated unrecoverable allocation failure");
    };
    const { session, events, scheduler } = harness({
      accumulate: alwaysThrows,
    });
    session.handle(startCommand({ requestedSupersample: 1 }));
    scheduler.drain();

    expect(progressEvents(events)).toHaveLength(0);
    const errors = events.filter((e) => e.type === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      type: "error",
      message: "simulated unrecoverable allocation failure",
    });
  });

  it("does not retry a failure once already accumulating (not a fresh start)", () => {
    let calls = 0;
    const failAfterFirstChunk: typeof accumulateFlame = (...args) => {
      calls++;
      if (calls === 1) return accumulateFlame(...args); // first chunk succeeds normally.
      throw new Error("simulated failure resuming an existing histogram");
    };
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: failAfterFirstChunk,
    });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 40 }),
    );
    scheduler.drain();

    // Not a fresh-start failure (histogram already existed), so this must
    // surface as an error rather than silently retrying forever.
    const errors = events.filter((e) => e.type === "error");
    expect(errors).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// GPU accumulation backend: the pluggable FlameAccumBackend seam —
// a `start`/restart opts in via `gpuPreference: "auto"` plus an injected
// `createGpuBackend` factory; every fake backend below returns REAL promises
// (unlike the CPU path, which never actually suspends — see
// flame-accum-backend.ts's `isPromiseLike`), so these tests drive the session
// with `drainAsync`/`flushMicrotasks` instead of the synchronous
// `scheduler.drain()` every other test in this file uses.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession GPU accumulation backend", () => {
  it("accumulates through a GPU backend the factory resolves, snapshotting only on due/finished ticks", async () => {
    let snapshotCalls = 0;
    let accumulateCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "Fake Adapter",
      accumulate: async (n) => {
        accumulateCalls++;
        return n;
      },
      snapshot: async () => {
        snapshotCalls++;
        return createFlameHistogram(8, 8);
      },
      destroy: () => {},
    };
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      return backend;
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    // A budget spanning several of the (real, 8,000,000-iteration) GPU
    // chunks — large so the render stays genuinely multi-chunk despite the
    // GPU chunk-size bump (see flame-worker-core.ts's runChunk) overriding
    // any small initialChunkSize on the very first GPU chunk.
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 20_000_000 }),
    );
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(1); // one backend for the whole accumulation.
    expect(accumulateCalls).toBe(3); // 8,000,000 + 8,000,000 + 4,000,000.
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu", adapter: "Fake Adapter" },
    ]);
    const progress = progressEvents(events);
    expect(progress.at(-1)!.iterationsDone).toBe(20_000_000);
    // A zero-step clock never crosses the redisplay throttle, so only the
    // first chunk (lastDownsampleAt was undefined) and the last (finished)
    // are ever "due" — same throttling contract as the CPU path — even
    // though THREE chunks actually accumulated.
    expect(snapshotCalls).toBe(2);
  });

  it("forwards the balloon echo and independent LUT to the 3D GPU factory", async () => {
    let captured: GpuBackendRequest | undefined;
    const createGpuBackend = async (
      request: GpuBackendRequest,
    ): Promise<FlameAccumBackend> => {
      captured = request;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () =>
          createFlameHistogram(request.width, request.height),
        destroy: () => {},
      };
    };
    const { session, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        balloonPalette: "aurora",
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    expect(captured?.echo).toBe(BALLOON_ECHO);
    expect(Array.from(captured?.echoColorLUT ?? [])).toEqual(
      Array.from(buildPaletteLUT("aurora")!),
    );
    expect(captured?.projection).toBe(ORTHOGRAPHIC);
  });

  it("destroys and rebuilds the GPU backend when the balloon palette changes", async () => {
    const requests: GpuBackendRequest[] = [];
    let destroys = 0;
    const createGpuBackend = async (
      request: GpuBackendRequest,
    ): Promise<FlameAccumBackend> => {
      requests.push(request);
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () =>
          createFlameHistogram(request.width, request.height),
        destroy: () => {
          destroys++;
        },
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        balloonPalette: "aurora",
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);
    expect(requests).toHaveLength(1);

    const framesBefore = progressEvents(events).length;
    session.handle({ type: "setBalloonPalette", palette: "spectrum" });
    expect(destroys).toBe(1);
    expect(progressEvents(events)).toHaveLength(framesBefore);
    await drainAsync(scheduler);

    expect(requests).toHaveLength(2);
    expect(Array.from(requests[1].echoColorLUT!)).toEqual(
      Array.from(buildPaletteLUT("spectrum")!),
    );
    expect(progressEvents(events).length).toBeGreaterThan(framesBefore);
  });

  it("falls back to CPU when the GPU factory rejects, and never retries it again this session", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      throw new Error("no suitable GPU adapter");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500); // the real CPU accumulate ran.

    // gpuFailed ratchets for the rest of the session — a later restart must
    // not retry the factory.
    session.handle({ type: "setSupersample", supersample: 2 });
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
      { type: "backend", backend: "cpu", adapter: undefined }, // the restart re-emits, still cpu.
    ]);
  });

  it("emits gpuUnavailable when the 3D GPU factory rejects, before the CPU fallback runs", async () => {
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      throw new Error("no suitable GPU adapter");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    expect(gpuUnavailableEvents(events)).toHaveLength(1);
    // The real CPU accumulate still ran, undeterred by the signal.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);

    // The signal precedes the CPU backend event, so the host has the reason
    // in hand when the backend note arrives (flame-session.ts's CPU-note annotation).
    const firstBackend = events.findIndex((e) => e.type === "backend");
    const firstUnavailable = events.findIndex(
      (e) => e.type === "gpuUnavailable",
    );
    expect(firstUnavailable).toBeGreaterThanOrEqual(0);
    expect(firstUnavailable).toBeLessThan(firstBackend);
  });

  it("renders a document past the GPU slot's variation lanes on CPU, disclosed, without ratcheting the session", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () => createFlameHistogram(8, 8),
        destroy: () => {},
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    const wide = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? {
            ...t,
            variations: Array.from({ length: 17 }, () => ({
              type: "linear" as const,
              weight: 1 / 17,
            })),
          }
        : t,
    );
    session.handle(
      startCommand({
        transforms: wide,
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(0);
    expect(gpuUnavailableEvents(events)).toHaveLength(0);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
    expect(backendEvents(events)).toEqual([
      {
        type: "backend",
        backend: "cpu",
        adapter: undefined,
        cpuReason: "variation-lanes",
      },
    ]);

    // The next document that fits goes straight back to the GPU.
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);
    expect(factoryCalls).toBe(1);
    expect(backendEvents(events).at(-1)).toEqual({
      type: "backend",
      backend: "gpu",
      adapter: undefined,
    });
  });

  it("states no lane reason when the session never offered GPU", async () => {
    const { session, events, scheduler } = harness({});
    const wide = sierpinskiTetrahedron().map((t) => ({
      ...t,
      variations: Array.from({ length: 17 }, () => ({
        type: "linear" as const,
        weight: 1 / 17,
      })),
    }));
    session.handle(startCommand({ transforms: wide, gpuPreference: "auto" }));
    await drainAsync(scheduler);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
  });

  it("emits gpuUnavailable only once even when a later restart re-attempts a session whose GPU already failed", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      throw new Error("no suitable GPU adapter");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    session.handle({ type: "setSupersample", supersample: 2 });
    await drainAsync(scheduler);

    // The gpuFailed ratchet means neither the factory nor the signal repeats
    // on the restart.
    expect(factoryCalls).toBe(1);
    expect(gpuUnavailableEvents(events)).toHaveLength(1);
  });

  it("does not emit gpuUnavailable when the GPU factory resolves a working backend", async () => {
    const backend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "Fake Adapter",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    expect(gpuUnavailableEvents(events)).toHaveLength(0);
  });

  it("retries the GPU factory at supersample 1 when creation size-fails at 2, staying on the GPU (the ladder)", async () => {
    const requestedWidths: number[] = [];
    const workingBackend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "Fake Adapter",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (
      request: GpuBackendRequest,
    ): Promise<FlameAccumBackend> => {
      requestedWidths.push(request.width);
      if (request.width > 8) {
        // The 16x16 (2x-supersampled) histogram is "too big for this
        // device" — the classified size failure flame-gpu-backend.ts throws
        // for a device-limit guard or a scoped create-time OOM.
        throw new FlameGpuSizeError("histogram exceeds device limits");
      }
      return workingBackend;
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        gpuPreference: "auto",
        requestedSupersample: 2,
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    // 2x failed, 1x succeeded — ON the GPU, never touching CPU: the whole
    // point of the ladder — the real fix a refused allocation needs. No
    // gpuUnavailable: the GPU did not become unavailable, it just needed a
    // smaller size.
    expect(requestedWidths).toEqual([16, 8]);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu", adapter: "Fake Adapter" },
    ]);
    expect(gpuUnavailableEvents(events)).toHaveLength(0);
    // The supersample note tells the user the render runs at 1x of the 2x
    // they asked for — same note the memory-budget clamp uses.
    expect(noteEvents(events).at(-1)).toEqual({
      type: "supersampleNote",
      effective: 1,
      requested: 2,
    });
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("does not ladder a FlameGpuUnavailableError: no retry, immediate CPU, reason 'no-webgpu'", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      throw new FlameGpuUnavailableError("navigator.gpu is undefined");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        gpuPreference: "auto",
        requestedSupersample: 2,
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    // Even at supersample 2 (ladder headroom available), a context with no
    // WebGPU at all gets no size retries — no size would help. The reason
    // lets the main thread's CPU note say "WebGPU unavailable" rather than
    // the misleading "GPU failed".
    expect(factoryCalls).toBe(1);
    expect(gpuUnavailableEvents(events)).toEqual([
      { type: "gpuUnavailable", reason: "no-webgpu" },
    ]);
    expect(backendEvents(events).map((e) => e.backend)).toEqual(["cpu"]);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("falls back to CPU at the FULL budgeted supersample after the GPU ladder exhausts (the CPU render regains 2x)", async () => {
    const requestedWidths: number[] = [];
    const createGpuBackend = async (
      request: GpuBackendRequest,
    ): Promise<FlameAccumBackend> => {
      requestedWidths.push(request.width);
      throw new FlameGpuSizeError("histogram exceeds device limits");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        gpuPreference: "auto",
        requestedSupersample: 2,
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    // The ladder tried 2x then 1x on the GPU; even 1x failed, so the session
    // ratchets to CPU — and the CPU accumulation runs at the memory budget's
    // own 2x again (the GPU-learned ceiling must not degrade a render the
    // GPU isn't even doing), which the final supersample note reflects by
    // reporting nothing reduced.
    expect(requestedWidths).toEqual([16, 8]);
    expect(gpuUnavailableEvents(events)).toEqual([
      { type: "gpuUnavailable", reason: "error" },
    ]);
    expect(backendEvents(events).map((e) => e.backend)).toEqual(["cpu"]);
    expect(noteEvents(events).at(-1)).toEqual({
      type: "supersampleNote",
      effective: null,
      requested: 2,
    });
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("retries a mid-render GPU failure at the next supersample down, staying on the GPU", async () => {
    const requestedWidths: number[] = [];
    const failingBackend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => {
        throw new Error("Not enough memory left"); // Firefox's mid-render allocator refusal, verbatim.
      },
      snapshot: async () => createFlameHistogram(16, 16),
      destroy: () => {},
    };
    const workingBackend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (
      request: GpuBackendRequest,
    ): Promise<FlameAccumBackend> => {
      requestedWidths.push(request.width);
      return request.width > 8 ? failingBackend : workingBackend;
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        gpuPreference: "auto",
        requestedSupersample: 2,
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    // A mid-render failure at 2x is very often a size/pressure signal
    // (measured: create-time scopes can't catch everything,
    // e.g. Firefox's mapAsync-time refusals), so the ladder retries smaller
    // ON the GPU rather than writing it off for the session.
    expect(requestedWidths).toEqual([16, 8]);
    expect(backendEvents(events).map((e) => e.backend)).toEqual(["gpu", "gpu"]);
    expect(gpuUnavailableEvents(events)).toHaveLength(0);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("refuses a software (fallback-adapter) backend on the device-loss retry when the session had real hardware", async () => {
    let softwareDestroyed = 0;
    const hardwareBackend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "real hw",
      accumulate: async () => {
        throw new Error("device lost"); // the hardware dies immediately.
      },
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const softwareBackend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "google swiftshader (software)",
      software: true,
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {
        softwareDestroyed++;
      },
    };
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      // Exactly Chrome's post-GPU-process-crash shape, as measured: the
      // first request gets real hardware; after the crash, requestAdapter
      // silently succeeds with SwiftShader.
      return factoryCalls === 1 ? hardwareBackend : softwareBackend;
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    // The device-loss retry got SwiftShader where the session had real
    // hardware — refused (destroyed, never installed) rather than silently
    // rendering 10-100x slower; the session ends on CPU.
    expect(factoryCalls).toBe(2);
    expect(softwareDestroyed).toBe(1);
    expect(backendEvents(events).map((e) => e.backend)).toEqual(["gpu", "cpu"]);
    expect(gpuUnavailableEvents(events)).toEqual([
      { type: "gpuUnavailable", reason: "error" },
    ]);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("accepts a software backend when it is all the context ever offered (SwiftShader-only machines/CI)", async () => {
    const softwareBackend: FlameAccumBackend = {
      kind: "gpu",
      adapterLabel: "google swiftshader (software)",
      software: true,
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> =>
      softwareBackend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    expect(backendEvents(events)).toEqual([
      {
        type: "backend",
        backend: "gpu",
        adapter: "google swiftshader (software)",
        // The software verdict rides the wire so the UI can
        // escalate its note to the warning tier.
        software: true,
      },
    ]);
    expect(gpuUnavailableEvents(events)).toHaveLength(0);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("emits gpuUnavailable with reason 'error' when GPU accumulate keeps failing mid-render, after one fresh-device retry", async () => {
    let accumulateCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => {
        accumulateCalls++;
        if (accumulateCalls === 1) return 10; // first chunk succeeds.
        throw new Error("device lost");
      },
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    await drainAsync(scheduler);

    // The create succeeded (gpu), a mid-render failure at supersample 1 gets
    // ONE fresh-device retry (a lost device usually comes back, as
    // measured), the retry's own first chunk fails too, and only then does the
    // session ratchet to cpu — with reason "error", NOT "no-webgpu": this is
    // the Firefox mid-render OOM shape (a hardware/allocator failure, not a
    // missing API).
    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu",
      "cpu",
    ]);
    expect(gpuUnavailableEvents(events)).toHaveLength(1); // once, before the CPU restart.
    expect(gpuUnavailableEvents(events)[0].reason).toBe("error");
  });

  it("emits gpuUnavailable when a GPU snapshot keeps failing mid-render (the Firefox worker-OOM shape), still ending on CPU", async () => {
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n, // accumulate succeeds...
      snapshot: async () => {
        throw new Error("Mapping WebGPU buffer failed: Invalid buffer"); // ...then the readback OOMs, exactly like the report.
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    await drainAsync(scheduler);

    // gpu, the fresh-device retry's gpu, then the permanent cpu fallback.
    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu",
      "cpu",
    ]);
    expect(gpuUnavailableEvents(events)).toHaveLength(1);
    expect(gpuUnavailableEvents(events)[0].reason).toBe("error");
  });

  it("restarts on CPU from scratch when the GPU backend's accumulate rejects mid-run", async () => {
    let accumulateCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => {
        accumulateCalls++;
        if (accumulateCalls === 1) return 10; // first chunk succeeds.
        throw new Error("device lost");
      },
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    await drainAsync(scheduler);

    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu", // the one fresh-device retry — its first chunk fails too.
      "cpu",
    ]);
    // 10 (the GPU chunk that succeeded before the failure) then 40 (the
    // CPU restart running from iterationsDone = 0, not 10 + 40 = 50) — the
    // only way to land on exactly this sequence is a genuine from-scratch
    // restart, not the GPU failure just being papered over. The retry
    // attempt contributes no progress event of its own: its very first
    // accumulate throws.
    expect(progressEvents(events).map((p) => p.iterationsDone)).toEqual([
      10, 40,
    ]);
  });

  it("restarts on CPU from scratch when the GPU backend's snapshot rejects (accumulate having succeeded)", async () => {
    // Regression: a GPU readback can fail on its own — e.g. a device lost
    // between a successful accumulate and this snapshot — independently of
    // accumulate ever failing. Unlike the accumulate rejection above, this
    // failure has to be reached via a DUE tick whose accumulate already
    // succeeded, so it exercises a different escape hatch (the due-branch
    // snapshot await, which runChunk's try/catch also covers).
    let snapshotCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => 10, // always retires exactly 10, regardless of what's requested.
      snapshot: async () => {
        snapshotCalls++;
        if (snapshotCalls === 1) return createFlameHistogram(8, 8); // the first due tick succeeds.
        throw new Error("device lost during readback");
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    // If the snapshot rejection escaped runChunk unhandled, this would
    // surface as an unhandled promise rejection — Vitest fails the test run
    // on those by default, so this drain completing at all is itself part
    // of the proof that the rejection was caught, not just the assertions
    // below.
    await drainAsync(scheduler);

    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu", // the one fresh-device retry — its first due snapshot fails too.
      "cpu",
    ]);
    // 10 (the one GPU due tick whose snapshot succeeded — chunks 2 and 3
    // aren't due under a zero-step clock) then 40 (the CPU restart running
    // from iterationsDone = 0, not 10 + 40 = 50) — same reset-semantics
    // proof as the accumulate-rejection test above, now for a snapshot
    // failure landing on the FINISHING due tick (accumulate having just
    // succeeded). The retry attempt's own first due tick fails before any
    // progress event.
    expect(progressEvents(events).map((p) => p.iterationsDone)).toEqual([
      10, 40,
    ]);
    expect(events.filter((e) => e.type === "error")).toHaveLength(0); // recovered, not surfaced as a fatal error.
  });

  it("accounts for a backend retiring more than it was asked (overshoot), still finishing", async () => {
    const backend: FlameAccumBackend = {
      kind: "gpu",
      // Always retires 37 MORE than requested — e.g. a dispatch that rounds
      // its chain count up to a workgroup-size multiple.
      accumulate: async (n) => n + 37,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 20_000_000 }),
    );
    await drainAsync(scheduler);

    const progress = progressEvents(events);
    // Requested chunks are 8,000,000 / 8,000,000 / 3,999,926 (the last one
    // sized to exactly close the remaining gap) — retired 37 more each time,
    // so the running totals below are the SUM of actuals, not requests.
    expect(progress.map((p) => p.iterationsDone)).toEqual([
      8_000_037, 20_000_037,
    ]);
    const last = progress.at(-1)!;
    expect(last.iterationsDone).toBeGreaterThanOrEqual(last.iterationsBudget); // finished, above budget.
    expect(last.iterationsDone).not.toBe(last.iterationsBudget); // genuinely overshot, not coincidentally exact.
  });

  it("discards a stale in-flight chunk when a restart supersedes it, without double-scheduling, and the new accumulation completes normally", async () => {
    const events: FlameWorkerEvent[] = [];
    const scheduler = stepScheduler();
    let scheduleCalls = 0;
    let accumulateCalls = 0;
    let resolveFirstAccumulate: ((value: number) => void) | undefined;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: (n) => {
        accumulateCalls++;
        if (accumulateCalls === 1) {
          // Held deliberately — resolved only after the restart below, to
          // prove the stale continuation's eventual result is discarded.
          return new Promise<number>((resolve) => {
            resolveFirstAccumulate = resolve;
          });
        }
        return Promise.resolve(n);
      },
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {},
    };
    const session = new FlameWorkerSession({
      now: fakeClock(0),
      schedule: (fn) => {
        scheduleCalls++;
        scheduler.schedule(fn);
      },
      emit: (event) => events.push(event),
      createGpuBackend: async () => backend,
    });

    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    expect(scheduleCalls).toBe(1); // start's ensureRunning scheduled chunk 1.
    scheduler.step(); // runs chunk 1: backend creation, then the held accumulate call.
    await flushMicrotasks();
    expect(accumulateCalls).toBe(1); // confirms we're genuinely stuck mid-accumulate.

    session.handle({ type: "setSupersample", supersample: 2 }); // supersedes it.
    // The restart's OWN ensureRunning() (inside startAccumulation) no-ops —
    // `running` is still true, since the stale runChunk call above hasn't
    // returned yet — so this must not schedule a second chunk on its own.
    expect(scheduleCalls).toBe(1);

    resolveFirstAccumulate!(10); // let the stale chunk's promise settle.
    await flushMicrotasks();
    // The stale continuation noticed it had been superseded and handed the
    // loop off: exactly one NEW chunk scheduled for the new generation —
    // not zero (dropped forever) and not two (double-scheduled).
    expect(scheduleCalls).toBe(2);

    await drainAsync(scheduler);
    // Reaches exactly 500 (not 510): the discarded stale chunk's "10" never
    // got folded into the new generation's own accumulation.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("never calls the factory when gpuPreference is off or absent, even if one is provided", () => {
    function run(gpuPreference?: "auto" | "off"): {
      factoryCalls: number;
      events: FlameWorkerEvent[];
    } {
      let factoryCalls = 0;
      const createGpuBackend = async (): Promise<FlameAccumBackend> => {
        factoryCalls++;
        throw new Error("must never be called");
      };
      const { session, events, scheduler } = harness({ createGpuBackend });
      session.handle(startCommand({ iterationsBudget: 500, gpuPreference }));
      scheduler.drain(); // fully synchronous — the CPU path never suspends.
      return { factoryCalls, events };
    }

    const absent = run(undefined);
    expect(absent.factoryCalls).toBe(0);
    expect(backendEvents(absent.events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);

    const off = run("off");
    expect(off.factoryCalls).toBe(0);
    expect(backendEvents(off.events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
  });

  it("destroys the previous backend exactly once when a restart replaces it", async () => {
    let destroyCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      destroy: () => {
        destroyCalls++;
      },
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);
    expect(destroyCalls).toBe(0); // finished normally; nothing has replaced it yet.

    session.handle({ type: "setSupersample", supersample: 2 });
    expect(destroyCalls).toBe(1); // destroyed synchronously, inside startAccumulation.

    await drainAsync(scheduler); // let the restarted accumulation run to completion too.
    expect(destroyCalls).toBe(1); // still exactly once.
  });
});

describe("FlameWorkerSession chaos rows take the GPU backend", () => {
  it("attempts the GPU factory for a chi document — the WGSL kernels carry chi now, so nothing forces CPU and nothing is disclosed", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () => createFlameHistogram(8, 8),
        destroy: () => {},
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t,
        ),
        gpuPreference: "auto",
      }),
    );
    await drainAsync(scheduler);

    // The CPU-force era's routing (chi documents never reached the GPU
    // factory) is over: the packers transfer the rows and the kernels run
    // pickIndex's chi path, so a chi document takes whatever backend the
    // machine offers — and the backend event carries no chaosForced.
    expect(factoryCalls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu" },
    ]);
  });

  it("takes the ordinary CPU path, with no chi disclosure, when GPU was never on the table", async () => {
    // No factory wired up: the CPU backend is the natural choice, and the
    // event must NOT carry chaosForced — chi is not a reason for anything
    // any more, on any machine.
    const { session, events, scheduler } = harness({});
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t,
        ),
        gpuPreference: "auto",
      }),
    );
    await drainAsync(scheduler);

    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu" },
    ]);
  });

  it("still renders the chi document on the CPU path — accumulation completes", async () => {
    const { session, events, scheduler } = harness({});
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t,
        ),
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    const progress = progressEvents(events);
    expect(progress.at(-1)!.iterationsDone).toBe(500);
  });
});

describe("FlameWorkerSession shape emitters take the GPU backend", () => {
  const EMITTER = {
    parts: [
      {
        primitive: { kind: "sphere" as const, radius: 0.5 },
        combine: "union" as const,
      },
    ],
  };

  it("attempts the GPU factory for an emitter document — the WGSL kernels carry emitters now, so nothing forces CPU and nothing is disclosed", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () => createFlameHistogram(8, 8),
        destroy: () => {},
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, emitter: EMITTER } : t,
        ),
        gpuPreference: "auto",
      }),
    );
    await drainAsync(scheduler);

    // The CPU-force era's routing (emitter documents never reached the GPU
    // factory) is over: the packers transfer the condensation-shape block
    // and the kernels run applySlot's emitter branch, so an emitter
    // document takes whatever backend the machine offers — and the backend
    // event carries no emitterForced.
    expect(factoryCalls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu" },
    ]);
  });

  it("takes the ordinary CPU path, with no emitter disclosure, when GPU was never on the table", async () => {
    // No factory wired up: the CPU backend is the natural choice, and the
    // event must NOT carry emitterForced — emitters are not a reason for
    // anything any more, on any machine.
    const { session, events, scheduler } = harness({});
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, emitter: EMITTER } : t,
        ),
        gpuPreference: "auto",
      }),
    );
    await drainAsync(scheduler);

    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu" },
    ]);
  });

  it("attempts the GPU factory for a chi+emitter document — both selection layers are known to the kernels now", async () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () => createFlameHistogram(8, 8),
        destroy: () => {},
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, chaos: [1, 0, 1, 1], emitter: EMITTER } : t,
        ),
        gpuPreference: "auto",
      }),
    );
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu" },
    ]);
  });

  it("still renders the emitter document — accumulation completes, GPU or CPU", async () => {
    const { session, events, scheduler } = harness({});
    session.handle(
      startCommand({
        transforms: sierpinskiTetrahedron().map((t, i) =>
          i === 0 ? { ...t, emitter: EMITTER } : t,
        ),
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    const progress = progressEvents(events);
    expect(progress.at(-1)!.iterationsDone).toBe(500);
  });
});
