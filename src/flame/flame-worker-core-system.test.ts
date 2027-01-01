import type { Transform, Transform4 } from "../shape/types";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import {
  harness,
  startCommand,
  progressEvents,
  makeTransforms4,
  defaultFourD,
  restartedEvents,
  drainAsync,
  fourDWorkerView,
  XW_QUARTER_TURN,
} from "./flame-worker-core.fixture";
import type {
  GpuBackendRequest,
  FlameAccumBackend,
  GpuBackendRequest4,
} from "./flame-accum-backend";
import { createFlameHistogram } from "./flame-histogram";
import type { Mat4 } from "../shape/vec";

// ---------------------------------------------------------------------------
// setSystem: the continuous-motion leg's in-place system swap
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setSystem", () => {
  function shiftedTetrahedron(): Transform[] {
    return sierpinskiTetrahedron().map((t, i) =>
      i === 0 ? { ...t, scale: [0.6, 0.4, 0.5] } : t,
    );
  }

  const LOOK = {
    palette: "spectrum" as const,
    exposure: 1.5,
    gamma: 2,
    vibrancy: 0.5,
    estimatorRadius: 2,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
  };

  it("converges to exactly the image a fresh start of the new system gives", () => {
    const swapped = harness();
    swapped.session.handle(startCommand({ seed: 1, iterationsBudget: 300 }));
    swapped.scheduler.drain();
    swapped.session.handle({
      type: "setSystem",
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz",
      look: LOOK,
      seed: 9,
    });
    swapped.scheduler.drain();

    const fresh = harness();
    fresh.session.handle(
      startCommand({
        seed: 9,
        iterationsBudget: 300,
        transforms: shiftedTetrahedron(),
        ...LOOK,
      }),
    );
    fresh.scheduler.drain();

    expect(Array.from(progressEvents(swapped.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(fresh.events).at(-1)!.image),
    );
  });

  it("does the same for a 4D session's lifted maps", () => {
    const next = makeTransforms4(4).map((t, i) =>
      i === 1
        ? { ...t, position: [0.1, 0.3, 0.2, 0.4] as Transform4["position"] }
        : t,
    );
    const swapped = harness();
    swapped.session.handle(
      startCommand({ seed: 1, iterationsBudget: 300, fourD: defaultFourD() }),
    );
    swapped.scheduler.drain();
    swapped.session.handle({
      type: "setSystem",
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz",
      fourD: { transforms4: next, finalTransform4: null },
      seed: 9,
    });
    swapped.scheduler.drain();

    const fresh = harness();
    fresh.session.handle(
      startCommand({
        seed: 9,
        iterationsBudget: 300,
        fourD: { ...defaultFourD(), transforms4: next },
      }),
    );
    fresh.scheduler.drain();

    expect(Array.from(progressEvents(swapped.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(fresh.events).at(-1)!.image),
    );
  });

  it("announces the restart so a frame waiter sees the old frame discarded", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const before = restartedEvents(events).length;

    session.handle({
      type: "setSystem",
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz",
    });

    expect(restartedEvents(events)).toHaveLength(before + 1);
  });

  it("hands the GPU backend the swapped maps, palette and the reseeded draw", async () => {
    const requests: GpuBackendRequest[] = [];
    const createGpuBackend = vi.fn(
      async (request: GpuBackendRequest): Promise<FlameAccumBackend> => {
        requests.push(request);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    );
    const { session, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 80 }),
    );
    await drainAsync(scheduler);
    const command = {
      type: "setSystem" as const,
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz" as const,
      look: LOOK,
      seed: 9,
    };

    session.handle(command);
    await drainAsync(scheduler);
    session.handle(command);
    await drainAsync(scheduler);

    const [, first, second] = requests;
    expect(first.transforms).toEqual(shiftedTetrahedron());
    expect(first.palette).toBe("spectrum");
    expect(second.seed).toBe(first.seed);
  });

  it("stages a 3D camera into its one restart like a separate setProjection", () => {
    // prettier-ignore
    const moved: Mat4 = [
      0.8, 0, 0.6, 0,
      0, 1, 0, 0,
      -0.6, 0, 0.8, 0,
      0, 0, 0, 1,
    ];
    const system = {
      type: "setSystem" as const,
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz" as const,
      seed: 9,
    };
    const staged = harness();
    staged.session.handle(startCommand({ iterationsBudget: 300 }));
    staged.scheduler.drain();
    const before = restartedEvents(staged.events).length;
    staged.session.handle({ ...system, projection: moved });
    staged.scheduler.drain();

    const separate = harness();
    separate.session.handle(startCommand({ iterationsBudget: 300 }));
    separate.scheduler.drain();
    separate.session.handle({ type: "setProjection", projection: moved });
    separate.session.handle(system);
    separate.scheduler.drain();

    expect(restartedEvents(staged.events)).toHaveLength(before + 1);
    expect(Array.from(progressEvents(staged.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(separate.events).at(-1)!.image),
    );
  });

  it("stages a 4D view into its one restart like a separate setFourDView", () => {
    const view = fourDWorkerView({ rotor: XW_QUARTER_TURN });
    const system = {
      type: "setSystem" as const,
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz" as const,
      fourD: { transforms4: makeTransforms4(4), finalTransform4: null },
      seed: 9,
    };
    const staged = harness();
    staged.session.handle(
      startCommand({ iterationsBudget: 300, fourD: defaultFourD() }),
    );
    staged.scheduler.drain();
    staged.session.handle({ ...system, fourDView: view });
    staged.scheduler.drain();

    const separate = harness();
    separate.session.handle(
      startCommand({ iterationsBudget: 300, fourD: defaultFourD() }),
    );
    separate.scheduler.drain();
    separate.session.handle({ type: "setFourDView", view });
    separate.session.handle(system);
    separate.scheduler.drain();

    expect(Array.from(progressEvents(staged.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(separate.events).at(-1)!.image),
    );
  });

  it("moves a 4D session's camera and rotor together in one restart", () => {
    // prettier-ignore
    const moved: Mat4 = [
      0.8, 0, 0.6, 0,
      0, 1, 0, 0,
      -0.6, 0, 0.8, 0,
      0, 0, 0, 1,
    ];
    const swapped = harness();
    swapped.session.handle(
      startCommand({ seed: 1, iterationsBudget: 300, fourD: defaultFourD() }),
    );
    swapped.scheduler.drain();
    const before = restartedEvents(swapped.events).length;
    swapped.session.handle({
      type: "setSystem",
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz",
      fourD: { transforms4: makeTransforms4(4), finalTransform4: null },
      projection: moved,
      fourDView: fourDWorkerView({ rotor: XW_QUARTER_TURN }),
      seed: 9,
    });
    swapped.scheduler.drain();

    const fresh = harness();
    fresh.session.handle(
      startCommand({
        seed: 9,
        iterationsBudget: 300,
        projection: moved,
        fourD: { ...defaultFourD(), rotor: XW_QUARTER_TURN },
      }),
    );
    fresh.scheduler.drain();

    expect(restartedEvents(swapped.events)).toHaveLength(before + 1);
    expect(Array.from(progressEvents(swapped.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(fresh.events).at(-1)!.image),
    );
  });

  it("renders a blend-0 kaleidoscope sample exactly like order 1 (the crossfade's midpoint)", () => {
    const sample = harness();
    sample.session.handle(startCommand({ seed: 1, iterationsBudget: 300 }));
    sample.scheduler.drain();
    sample.session.handle({
      type: "setSystem",
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 3,
      plane: "xz",
      blend: 0,
      seed: 9,
    });
    sample.scheduler.drain();

    const plain = harness();
    plain.session.handle(
      startCommand({
        seed: 9,
        iterationsBudget: 300,
        transforms: shiftedTetrahedron(),
      }),
    );
    plain.scheduler.drain();

    expect(Array.from(progressEvents(sample.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(plain.events).at(-1)!.image),
    );
  });

  it("renders a 4D session's blend-0 kaleidoscope sample exactly like order 1", () => {
    const sample = harness();
    sample.session.handle(
      startCommand({ seed: 1, iterationsBudget: 300, fourD: defaultFourD() }),
    );
    sample.scheduler.drain();
    sample.session.handle({
      type: "setSystem",
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 3,
      plane: "xw",
      blend: 0,
      fourD: { transforms4: makeTransforms4(4), finalTransform4: null },
      seed: 9,
    });
    sample.scheduler.drain();

    const plain = harness();
    plain.session.handle(
      startCommand({ seed: 9, iterationsBudget: 300, fourD: defaultFourD() }),
    );
    plain.scheduler.drain();

    expect(Array.from(progressEvents(sample.events).at(-1)!.image)).toEqual(
      Array.from(progressEvents(plain.events).at(-1)!.image),
    );
  });

  it("hands the GPU backends a sample's crossfade blend, 3D and 4D", async () => {
    const requests3: GpuBackendRequest[] = [];
    const requests4: GpuBackendRequest4[] = [];
    const fake = (width: number, height: number): FlameAccumBackend => ({
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(width, height),
      destroy: () => {},
    });
    const three = harness({
      createGpuBackend: async (request) => {
        requests3.push(request);
        return fake(request.width, request.height);
      },
    });
    three.session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 80 }),
    );
    await drainAsync(three.scheduler);
    three.session.handle({
      type: "setSystem",
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 3,
      plane: "xz",
      blend: 0.25,
    });
    await drainAsync(three.scheduler);

    const four = harness({
      createGpuBackend4: async (request) => {
        requests4.push(request);
        return fake(request.width, request.height);
      },
    });
    four.session.handle(
      startCommand({
        gpuPreference: "auto",
        iterationsBudget: 80,
        fourD: defaultFourD(),
      }),
    );
    await drainAsync(four.scheduler);
    four.session.handle({
      type: "setSystem",
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 3,
      plane: "xw",
      blend: 0.25,
      fourD: { transforms4: makeTransforms4(4), finalTransform4: null },
    });
    await drainAsync(four.scheduler);

    expect(requests3[0]).not.toHaveProperty("blend");
    expect(requests3.at(-1)).toMatchObject({ order: 3, blend: 0.25 });
    expect(requests4[0]).not.toHaveProperty("blend");
    expect(requests4.at(-1)).toMatchObject({ order: 3, blend: 0.25 });
  });

  it("clears a sample's blend on a live setSymmetry, even to the same kaleidoscope", async () => {
    const requests: GpuBackendRequest[] = [];
    const { session, scheduler } = harness({
      createGpuBackend: async (request) => {
        requests.push(request);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 80 }),
    );
    await drainAsync(scheduler);
    session.handle({
      type: "setSystem",
      transforms: shiftedTetrahedron(),
      finalTransform: null,
      order: 3,
      plane: "xz",
      blend: 0.5,
    });
    await drainAsync(scheduler);
    const beforeEdit = requests.length;

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    await drainAsync(scheduler);

    expect(requests).toHaveLength(beforeEdit + 1);
    expect(requests.at(-1)).toMatchObject({ order: 3 });
    expect(requests.at(-1)).not.toHaveProperty("blend");
  });

  it("refuses a system whose dimension differs from the session's", () => {
    const logs: string[] = [];
    const { session, events, scheduler } = harness({
      log: (m) => logs.push(m),
    });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const before = restartedEvents(events).length;

    session.handle({
      type: "setSystem",
      transforms: sierpinskiTetrahedron(),
      finalTransform: null,
      order: 1,
      plane: "xz",
      fourD: { transforms4: makeTransforms4(4), finalTransform4: null },
    });

    expect(restartedEvents(events)).toHaveLength(before);
    expect(logs.some((m) => m.includes("setSystem refused"))).toBe(true);
  });
});
