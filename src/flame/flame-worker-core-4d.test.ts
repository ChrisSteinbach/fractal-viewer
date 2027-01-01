import {
  type FlameAccumBackend,
  type GpuBackendRequest4,
  FLAME_FILTER_RADIUS,
} from "./flame-accum-backend";
import {
  harness,
  defaultFourD,
  startCommand,
  drainAsync,
  gpuUnavailableEvents,
  backendEvents,
  restartedEvents,
  fourDWorkerView,
  XW_QUARTER_TURN,
  ORTHOGRAPHIC,
  progressEvents,
  stepScheduler,
  fakeClock,
  flushMicrotasks,
  BALLOON_ECHO,
} from "./flame-worker-core.fixture";
import { createFlameHistogram } from "./flame-histogram";
import {
  composeFlameProjection4,
  composeRotorProjection4,
  projectedOrigin4,
} from "../shape/project4";
import type {
  FlameWorkerCommand,
  FlameWorkerEvent,
} from "./flame-worker-protocol";
import { FlameWorkerSession } from "./flame-worker-core";
import { buildPaletteLUT } from "../look/palette";
import { W_SIDE_PALETTES, buildColorModeLUT } from "../look/color";

describe("FlameWorkerSession 4D flame render", () => {
  it("renders a 4D document past the GPU slot's parameter pool on CPU, disclosed, never calling the 4D factory", async () => {
    let factoryCalls = 0;
    const createGpuBackend4 = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      throw new Error("must not be attempted");
    };
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    // Nine PDJ lanes fit the lane count but need 36 pool floats; the final
    // lens is the offending list, so the check covers it too.
    const fourD = defaultFourD();
    session.handle(
      startCommand({
        fourD: {
          ...fourD,
          finalTransform4: {
            position: [0, 0, 0, 0],
            scale: [1, 1, 1, 1],
            variations: Array.from({ length: 9 }, () => ({
              type: "pdj" as const,
              weight: 0.1,
            })),
          },
        },
        gpuPreference: "auto",
        iterationsBudget: 40,
      }),
    );
    await drainAsync(scheduler);

    expect(factoryCalls).toBe(0);
    expect(gpuUnavailableEvents(events)).toHaveLength(0);
    expect(backendEvents(events)).toEqual([
      {
        type: "backend",
        backend: "cpu",
        adapter: undefined,
        cpuReason: "variation-lanes",
      },
    ]);
  });

  it("setFourDView rebuilds projection/view around the retained entry pivot and box midpoint and restarts once", async () => {
    const center: [number, number, number, number] = [0.2, -0.1, 0.3, 0.4];
    const boxCenter: [number, number, number, number] = [0.6, 1.2, 0.3, -0.5];
    const halfExtents: [number, number, number, number] = [0.5, 1, 1.5, 2];
    const requests: GpuBackendRequest4[] = [];
    const createGpuBackend4 = async (
      request: GpuBackendRequest4,
    ): Promise<FlameAccumBackend> => {
      requests.push(request);
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () =>
          createFlameHistogram(request.width, request.height),
        destroy: () => {},
      };
    };
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        fourD: {
          ...defaultFourD(),
          center,
          halfExtents,
          boxCenter,
          invWAmp: 0.5,
        },
        gpuPreference: "auto",
        iterationsBudget: 20,
      }),
    );
    await drainAsync(scheduler);
    const restartsBefore = restartedEvents(events).length;

    const view = fourDWorkerView({
      rotor: XW_QUARTER_TURN,
      sliceOn: true,
      sliceCenter: 0.25,
      sliceWidth: 0.2,
      sliceRelativeColor: true,
    });
    session.handle({ type: "setFourDView", view });
    expect(restartedEvents(events)).toHaveLength(restartsBefore + 1);
    await drainAsync(scheduler);

    expect(requests).toHaveLength(2);
    expect(requests[0].projection).toEqual(
      composeFlameProjection4(
        ORTHOGRAPHIC,
        composeRotorProjection4(defaultFourD().rotor, center, boxCenter),
      ),
    );
    const expectedRotorProjection = composeRotorProjection4(
      XW_QUARTER_TURN,
      center,
      boxCenter,
    );
    expect(requests[1].projection).toEqual(
      composeFlameProjection4(ORTHOGRAPHIC, expectedRotorProjection),
    );
    expect(requests[1].view).toEqual({
      // XW_QUARTER_TURN's w row selects x, whose retained half-extent is
      // 0.5: the worker, not this command, derives 1 / 0.5 = 2.
      invWAmp: 2,
      sliceOn: true,
      sliceCenter: 0.25,
      sliceWidth: 0.2,
      sliceRelativeColor: true,
    });
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(20);

    // A structurally cloned repeat is still the exact same endpoint.
    const progressBeforeRepeat = progressEvents(events).length;
    session.handle({
      type: "setFourDView",
      view: { ...view, rotor: [...view.rotor] },
    });
    expect(restartedEvents(events)).toHaveLength(restartsBefore + 1);
    expect(progressEvents(events)).toHaveLength(progressBeforeRepeat);
    expect(requests).toHaveLength(2);
  });

  it.each([
    {
      label: "a Classic attribute mode",
      colorMode: "transform" as const,
      palette: "legacy" as const,
      immediateRestart: false,
      activate: (): FlameWorkerCommand => ({
        type: "setColorInputs",
        inputs: {
          flat: {
            colorMode: "transform",
            colorGamma: 1,
            rampPalette: "legacy",
          },
          fourD: {
            colorMode: "wBlueOrange",
            colorGamma: 1,
            rampPalette: "legacy",
          },
        },
      }),
    },
    {
      label: "a structural palette override",
      colorMode: "wBlueOrange" as const,
      palette: "spectrum" as const,
      immediateRestart: false,
      activate: (): FlameWorkerCommand => ({
        type: "setPalette",
        palette: "legacy",
      }),
    },
    {
      label: "the Classic W-ramp",
      colorMode: "wBlueOrange" as const,
      palette: "legacy" as const,
      immediateRestart: true,
      activate: null,
    },
  ])(
    "applies a slice-relative-only edit under $label with the correct restart cost",
    async ({ colorMode, palette, immediateRestart, activate }) => {
      const requests: GpuBackendRequest4[] = [];
      const createGpuBackend4 = async (
        request: GpuBackendRequest4,
      ): Promise<FlameAccumBackend> => {
        requests.push(request);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      };
      const { session, events, scheduler } = harness({ createGpuBackend4 });
      session.handle(
        startCommand({
          fourD: { ...defaultFourD(), sliceOn: true, colorMode },
          palette,
          gpuPreference: "auto",
          iterationsBudget: 20,
        }),
      );
      await drainAsync(scheduler);
      const restartsBefore = restartedEvents(events).length;

      session.handle({
        type: "setFourDView",
        view: fourDWorkerView({
          sliceOn: true,
          sliceRelativeColor: true,
        }),
      });

      if (immediateRestart) {
        expect(restartedEvents(events)).toHaveLength(restartsBefore + 1);
        await drainAsync(scheduler);
      } else {
        // Inert now: stage the endpoint but keep the completed accumulation.
        expect(restartedEvents(events)).toHaveLength(restartsBefore);
        expect(requests).toHaveLength(1);
        session.handle(activate!());
        expect(restartedEvents(events)).toHaveLength(restartsBefore + 1);
        await drainAsync(scheduler);
      }

      // Whether immediate or activated later, the next real accumulation
      // receives the staged relative-color endpoint.
      expect(requests).toHaveLength(2);
      expect(requests[1].view.sliceRelativeColor).toBe(true);
    },
  );

  it("setFourDView is a no-op for a flat session", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 20 }));
    scheduler.drain();
    const restartsBefore = restartedEvents(events).length;
    const progressBefore = progressEvents(events).length;

    session.handle({
      type: "setFourDView",
      view: fourDWorkerView({ rotor: XW_QUARTER_TURN }),
    });

    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    expect(progressEvents(events)).toHaveLength(progressBefore);
  });

  it("setFourDView supersedes a stale in-flight 4D GPU chunk through the existing generation hand-off", async () => {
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
      createGpuBackend4: async () => backend,
    });
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    scheduler.step();
    await flushMicrotasks();
    expect(accumulateCalls).toBe(1);

    session.handle({
      type: "setFourDView",
      view: fourDWorkerView({ rotor: XW_QUARTER_TURN }),
    });
    // The stale run still owns `running`; the restart cannot double-schedule.
    expect(scheduleCalls).toBe(1);

    resolveFirstAccumulate!(10);
    await flushMicrotasks();
    expect(scheduleCalls).toBe(2);
    await drainAsync(scheduler);

    // The stale ten iterations were discarded, not folded into the new run.
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(500);
  });

  it("never calls the 3D GPU factory for a 4D session, and — with no createGpuBackend4 wired — runs CPU synchronously, even with gpuPreference auto", () => {
    let factoryCalls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factoryCalls++;
      throw new Error("must never be called");
    };
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    // Fully synchronous: with no createGpuBackend4 wired, createBackend()
    // returns a Cpu4DFlameBackend directly (not a Promise), so runChunk's
    // isPromiseLike guard never awaits — same discipline as a CPU-only 3D
    // session.
    scheduler.drain();

    expect(factoryCalls).toBe(0);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
  });

  it("keeps the balloon sphere on the displayed 4D origin as the rotor moves", async () => {
    const center: [number, number, number, number] = [0.3, 0, -0.2, 0.5];
    const echoes: Array<GpuBackendRequest4["echo"]> = [];
    const { session, scheduler } = harness({
      createGpuBackend4: async (request) => {
        echoes.push(request.echo);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    });
    const fourD = { ...defaultFourD(), center };
    session.handle(
      startCommand({
        fourD,
        balloonEcho: BALLOON_ECHO,
        gpuPreference: "auto",
        iterationsBudget: 40,
      }),
    );
    await drainAsync(scheduler);
    session.handle({
      type: "setFourDView",
      view: {
        rotor: XW_QUARTER_TURN,
        sliceOn: false,
        sliceCenter: 0,
        sliceWidth: 1,
        sliceRelativeColor: false,
      },
    });
    await drainAsync(scheduler);

    expect(echoes[0]!.balloon.center).toEqual([0, 0, 0]);
    expect(echoes.at(-1)!.balloon).toEqual({
      ...BALLOON_ECHO.balloon,
      center: projectedOrigin4(XW_QUARTER_TURN, center),
    });
  });

  it("calls the 4D GPU factory and passes geometry/view/color plus the separate project-then-invert maps", async () => {
    const fourD = defaultFourD();
    let factory4Calls = 0;
    let capturedRequest: GpuBackendRequest4 | undefined;
    const createGpuBackend4 = async (
      request: GpuBackendRequest4,
    ): Promise<FlameAccumBackend> => {
      factory4Calls++;
      capturedRequest = request;
      return {
        kind: "gpu",
        adapterLabel: "Fake 4D Adapter",
        accumulate: async (n) => n,
        snapshot: async () =>
          createFlameHistogram(request.width, request.height),
        destroy: () => {},
      };
    };
    let factory3Calls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factory3Calls++;
      throw new Error("must never be called for a 4D session");
    };
    const { session, events, scheduler } = harness({
      createGpuBackend,
      createGpuBackend4,
    });
    session.handle(
      startCommand({
        fourD,
        balloonEcho: BALLOON_ECHO,
        balloonPalette: "aurora",
        gpuPreference: "auto",
        palette: "legacy",
        width: 8,
        height: 8,
        requestedSupersample: 2,
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    expect(factory4Calls).toBe(1);
    expect(factory3Calls).toBe(0);
    const request = capturedRequest!;
    expect(request.transforms4).toBe(fourD.transforms4); // same reference, not a copy.
    expect(request.finalTransform4).toBeNull();
    expect(request.projection).toBeInstanceOf(Float64Array);
    expect(request.projection).toHaveLength(20);
    expect(request.echo).toEqual(BALLOON_ECHO);
    expect(Array.from(request.echoColorLUT!)).toEqual(
      Array.from(buildPaletteLUT("aurora")!),
    );
    expect(request.rotorProjection).toBeInstanceOf(Float64Array);
    expect(request.rotorProjection).toHaveLength(20);
    expect(request.cameraProjection).toBe(ORTHOGRAPHIC);
    expect(request.view).toEqual({
      invWAmp: 1,
      sliceOn: false,
      sliceCenter: 0,
      sliceWidth: 1,
      sliceRelativeColor: false,
    });
    expect(request.color.kind).toBe("wRamp");
    if (request.color.kind === "wRamp") {
      expect(request.color.side).toEqual(W_SIDE_PALETTES.wBlueOrange);
    }
    // Accumulation size (display x supersample) vs. the fixed display size.
    expect(request.width).toBe(16);
    expect(request.height).toBe(16);
    expect(request.displayWidth).toBe(8);
    expect(request.displayHeight).toBe(8);
    expect(request.progressiveFilterRadius).toBe(FLAME_FILTER_RADIUS);

    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu", adapter: "Fake 4D Adapter" },
    ]);
    expect(
      progressEvents(events).at(-1)!.iterationsDone,
    ).toBeGreaterThanOrEqual(500);
  });

  it("threads the fourD block's rampPalette into the radius mode's color LUT", async () => {
    const fourD: NonNullable<
      Extract<FlameWorkerCommand, { type: "start" }>["fourD"]
    > = {
      ...defaultFourD(),
      colorMode: "radius",
      colorGamma: 2,
      radiusMin: 0.25,
      radiusMax: 2.5,
      rampPalette: "ember",
    };
    let capturedRequest: GpuBackendRequest4 | undefined;
    const createGpuBackend4 = async (
      request: GpuBackendRequest4,
    ): Promise<FlameAccumBackend> => {
      capturedRequest = request;
      return {
        kind: "gpu",
        adapterLabel: "Fake 4D Adapter",
        accumulate: async (n) => n,
        snapshot: async () =>
          createFlameHistogram(request.width, request.height),
        destroy: () => {},
      };
    };
    const { session, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        fourD,
        gpuPreference: "auto",
        // The structural palette must stay "legacy" so the "legacy" 4D color
        // dispatch (and so this radius branch) is reachable.
        palette: "legacy",
      }),
    );
    await drainAsync(scheduler);

    const request = capturedRequest!;
    expect(request.color.kind).toBe("radius");
    // color.ts's buildColorModeLUT is the ONE rampPalette-aware radius ramp
    // definition — pinning the GPU request's LUT to it exactly (not just
    // "is non-null") means the flame render can never drift from the
    // explorer's own bake.
    if (request.color.kind === "radius") {
      expect(request.color.lut).toEqual(
        buildColorModeLUT("radius", 2, "ember"),
      );
      expect(request.color.minD).toBe(0.25);
      expect(request.color.maxD).toBe(2.5);
      expect(request.color.center).toEqual(fourD.center);
    }
  });

  it("falls back to Cpu4DFlameBackend and ratchets gpuFailed when the 4D factory rejects", async () => {
    let factory4Calls = 0;
    const createGpuBackend4 = async (): Promise<FlameAccumBackend> => {
      factory4Calls++;
      throw new Error("no suitable GPU adapter");
    };
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    expect(factory4Calls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500); // the real CPU accumulate ran.

    // gpuFailed ratchets for the rest of the session — the new view restart
    // must preserve that recovery state and not retry the 4D factory either.
    session.handle({
      type: "setFourDView",
      view: fourDWorkerView({ rotor: XW_QUARTER_TURN }),
    });
    await drainAsync(scheduler);

    expect(factory4Calls).toBe(1);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
      { type: "backend", backend: "cpu", adapter: undefined }, // the restart re-emits, still cpu.
    ]);
  });

  it("emits gpuUnavailable when the 4D GPU factory rejects", async () => {
    const createGpuBackend4 = async (): Promise<FlameAccumBackend> => {
      throw new Error("no suitable GPU adapter");
    };
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        gpuPreference: "auto",
        iterationsBudget: 500,
      }),
    );
    await drainAsync(scheduler);

    expect(gpuUnavailableEvents(events)).toHaveLength(1);
  });

  it("a 3D session never calls the 4D factory", async () => {
    let factory3Calls = 0;
    const createGpuBackend = async (): Promise<FlameAccumBackend> => {
      factory3Calls++;
      return {
        kind: "gpu",
        accumulate: async (n) => n,
        snapshot: async () => createFlameHistogram(8, 8),
        destroy: () => {},
      };
    };
    let factory4Calls = 0;
    const createGpuBackend4 = async (): Promise<FlameAccumBackend> => {
      factory4Calls++;
      throw new Error("must never be called for a 3D session");
    };
    const { session, events, scheduler } = harness({
      createGpuBackend,
      createGpuBackend4,
    });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 500 }),
    );
    await drainAsync(scheduler);

    expect(factory3Calls).toBe(1);
    expect(factory4Calls).toBe(0);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "gpu", adapter: undefined },
    ]);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(500);
  });

  it("produces progress events with a nonempty image for a simple 4D transform fixture", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        width: 16,
        height: 16,
        iterationsBudget: 2000,
      }),
    );
    scheduler.drain();

    const progress = progressEvents(events);
    expect(progress.length).toBeGreaterThan(0);
    const last = progress.at(-1)!;
    expect(last.iterationsDone).toBe(2000);
    expect(last.width).toBe(16);
    expect(last.height).toBe(16);
    expect(last.image).toHaveLength(16 * 16 * 4);
    expect(Array.from(last.image).some((v) => v !== 0)).toBe(true);
  });

  it("setSymmetry on a 4D session restarts accumulation, exactly like the 3D path", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ fourD: defaultFourD(), iterationsBudget: 40 }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    const framesBefore = progressEvents(events).length;

    // A w-plane with a twist: the genuinely 4D kaleidoscope, which the 3D
    // path cannot even represent.
    session.handle({ type: "setSymmetry", order: 3, plane: "zw", twist: 1 });
    scheduler.step();
    const afterOneStep = progressEvents(events);
    expect(afterOneStep.length).toBe(framesBefore + 1); // a genuinely NEW event landed.
    expect(afterOneStep.at(-1)!.iterationsDone).toBe(10); // one chunk's worth -> iterationsDone was reset to 0.

    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
  });

  it("setSymmetry on a 4D session still no-ops when order, plane and twist are unchanged", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        iterationsBudget: 20,
        order: 3,
        plane: "zw",
        twist: 1,
      }),
    );
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const backendsBefore = backendEvents(events).length;
    expect(backendsBefore).toBeGreaterThan(0);

    session.handle({ type: "setSymmetry", order: 3, plane: "zw", twist: 1 });

    expect(progressEvents(events)).toHaveLength(framesBefore); // no new frame.
    expect(backendEvents(events)).toHaveLength(backendsBefore); // no restart -> no new backend.
  });

  it("setPalette on a 4D session restarts accumulation and still produces progress", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        iterationsBudget: 20,
        palette: "legacy",
      }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    const framesBefore = progressEvents(events).length;
    const backendsBefore = backendEvents(events).length;

    session.handle({ type: "setPalette", palette: "spectrum" });
    scheduler.drain();

    // A finished render produces no more frames on its own; that it climbs
    // back to the budget AND emits new frames (and a new backend) proves it
    // reset to zero and re-ran, exactly like the 3D setPalette restart.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    expect(progressEvents(events).length).toBeGreaterThan(framesBefore);
    expect(backendEvents(events).length).toBeGreaterThan(backendsBefore);
  });

  it("stages atomic color inputs under nonlegacy and activates them on return to legacy", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        fourD: defaultFourD(),
        palette: "spectrum",
        iterationsBudget: 20,
      }),
    );
    scheduler.drain();
    const before = restartedEvents(events).length;
    const inputs = {
      flat: {
        colorMode: "height" as const,
        colorGamma: 2,
        rampPalette: "ember" as const,
      },
      fourD: {
        colorMode: "radius" as const,
        colorGamma: 1,
        rampPalette: "ember" as const,
      },
    };

    session.handle({ type: "setColorInputs", inputs });
    expect(restartedEvents(events)).toHaveLength(before);
    session.handle({ type: "setPalette", palette: "legacy" });
    expect(restartedEvents(events)).toHaveLength(before + 1);
    session.handle({ type: "setColorInputs", inputs });
    expect(restartedEvents(events)).toHaveLength(before + 1);
  });

  it("restarts an active 4D Position mode only for visible contrast/axis changes", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        fourD: {
          ...defaultFourD(),
          colorMode: "position",
          colorGamma: 2,
        },
        palette: "legacy",
        iterationsBudget: 20,
      }),
    );
    scheduler.drain();
    const before = restartedEvents(events).length;
    const legacyAxes = {
      x: [1, 0, 0] as const,
      y: [0, 1, 0] as const,
      z: [0, 0, 1] as const,
    };
    session.handle({
      type: "setColorInputs",
      inputs: {
        flat: { colorMode: "transform", colorGamma: 1, rampPalette: "legacy" },
        fourD: {
          colorMode: "position",
          colorGamma: 2,
          rampPalette: "ember", // dormant in Position
          positionAxisColors: legacyAxes,
        },
      },
    });
    expect(restartedEvents(events)).toHaveLength(before);

    session.handle({
      type: "setColorInputs",
      inputs: {
        flat: { colorMode: "transform", colorGamma: 1, rampPalette: "legacy" },
        fourD: {
          colorMode: "position",
          colorGamma: 3,
          rampPalette: "ember",
          positionAxisColors: legacyAxes,
        },
      },
    });
    expect(restartedEvents(events)).toHaveLength(before + 1);
  });

  it("treats cloned Custom ramps structurally and combines primary/ramp edits into one restart", () => {
    const customA = {
      stops: [[0.1, 0.2, 0.3] as const, [0.8, 0.7, 0.6] as const],
    };
    const customB = {
      stops: [[0.2, 0.3, 0.4] as const, [0.9, 0.8, 0.7] as const],
    };
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        fourD: { ...defaultFourD(), colorMode: "radius", rampPalette: customA },
        palette: customA,
        iterationsBudget: 20,
      }),
    );
    scheduler.drain();
    const before = restartedEvents(events).length;

    session.handle({
      type: "setColorInputs",
      inputs: {
        flat: { colorMode: "transform", colorGamma: 1, rampPalette: customA },
        fourD: {
          colorMode: "radius",
          colorGamma: 1,
          rampPalette: {
            stops: customA.stops.map(
              (stop) => [...stop] as [number, number, number],
            ),
          },
        },
      },
    });
    expect(restartedEvents(events)).toHaveLength(before);

    session.handle({ type: "setPalette", palette: customB });
    session.handle({
      type: "setColorInputs",
      inputs: {
        flat: { colorMode: "transform", colorGamma: 1, rampPalette: customB },
        fourD: { colorMode: "radius", colorGamma: 1, rampPalette: customB },
      },
    });
    expect(restartedEvents(events)).toHaveLength(before + 1);
  });

  it("stages flat inputs without restarting a flat Flame session", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ palette: "legacy", iterationsBudget: 20 }));
    scheduler.drain();
    const before = restartedEvents(events).length;
    session.handle({
      type: "setColorInputs",
      inputs: {
        flat: { colorMode: "radius", colorGamma: 2, rampPalette: "ember" },
        fourD: { colorMode: "radius", colorGamma: 1, rampPalette: "ember" },
      },
    });
    expect(restartedEvents(events)).toHaveLength(before);
  });

  it("a 3D start (no fourD) is unaffected: behaves exactly as every other test in this file", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(500);
    expect(backendEvents(events)).toEqual([
      { type: "backend", backend: "cpu", adapter: undefined },
    ]);
  });
});
