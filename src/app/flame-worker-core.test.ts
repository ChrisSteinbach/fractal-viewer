import { accumulateFlame } from "../fractal/flame";
import { adaptiveDownsampleFlame } from "../fractal/flame-adaptive";
import {
  clampSupersampleToBudget,
  createFlameHistogram,
  viewFlameHistogram,
} from "../fractal/flame-histogram";
import {
  tonemapFlame,
  DEFAULT_GAMMA_THRESHOLD,
} from "../fractal/flame-tonemap";
import type { FlameBalloonEcho } from "../fractal/flame";
import type { FlameHistogram } from "../fractal/flame-histogram";
import type { Mat4 } from "../fractal/vec";
import { W_SIDE_PALETTES, buildColorModeLUT } from "../fractal/color";
import { buildPaletteLUT } from "../fractal/palette";
import { emitterSamplerCapability } from "../fractal/chaos-game-emitters";
import { pentatope, sierpinskiTetrahedron } from "../fractal/presets-flakes";
import { toTransform4 } from "../fractal/affine4";
import { surfaceBalloonBall } from "../fractal/balloon-ball";
import { BALLOON_RHO_MARGIN, buildBalloonFromBall } from "../fractal/balloon";
import { buildSurfaceDE } from "../fractal/surface-de-build";
import { surfaceOriginVisibleRadius } from "../fractal/surface-de-state";
import { buildSurfaceDE4 } from "../fractal/surface-de-build-4d";
import {
  composeFlameProjection4,
  composeRotorProjection4,
  projectedOrigin4,
} from "../fractal/project4";
import type { Transform, Transform4 } from "../fractal/types";
import {
  hasMeshAsset,
  uninstallCustomMeshAsset,
  type SerializedPreparedMeshAsset,
} from "../fractal/mesh-registry";
import type { CustomMeshAssetId } from "../fractal/mesh-asset";
import {
  FLAME_FILTER_RADIUS,
  FlameGpuAdaptiveAbortError,
  FlameGpuSizeError,
  FlameGpuUnavailableError,
} from "./flame-accum-backend";
import { flameAccumBudgetBuckets } from "./flame-accum-budget";
import { FlameWorkerSession } from "./flame-worker-core";
import type {
  FlameAccumBackend,
  GpuBackendRequest,
  GpuBackendRequest4,
} from "./flame-accum-backend";
import type {
  FlameWorkerCommand,
  FlameWorkerDeps,
  FlameWorkerEvent,
  SharedFrameBuffers,
} from "./flame-worker-protocol";

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------

/** w = 1 always: no perspective divide, matching flame.test.ts's fixture —
 * this module isn't re-testing projection math, just needs a valid Mat4. */
// prettier-ignore
const ORTHOGRAPHIC: Mat4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const BALLOON_ECHO: FlameBalloonEcho = {
  balloon: { center: [0, 0, 0], rho: 2, R: 1.5 },
  tint: [0.2, 0.4, 0.8],
  tintStrength: 0.35,
  weight: 1,
};

const FLAME_MESH_ID: CustomMeshAssetId = `mesh-sha256-${"5".repeat(64)}`;

function meshSource(
  id: CustomMeshAssetId = FLAME_MESH_ID,
): SerializedPreparedMeshAsset {
  return {
    id,
    name: "Worker tetra",
    vertices: new Float64Array([1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
  };
}

function customEmitter(id: CustomMeshAssetId = FLAME_MESH_ID) {
  return {
    parts: [
      {
        combine: "union" as const,
        primitive: { kind: "mesh" as const, meshId: id },
      },
    ],
  };
}

function customMeshTransform(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    emitter: customEmitter(),
  };
}

function startCommand(
  overrides: Partial<Extract<FlameWorkerCommand, { type: "start" }>> = {},
): Extract<FlameWorkerCommand, { type: "start" }> {
  return {
    type: "start",
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    projection: ORTHOGRAPHIC,
    width: 8,
    height: 8,
    seed: 1,
    requestedSupersample: 1,
    iterationsBudget: 500,
    exposure: 1,
    gamma: 1,
    vibrancy: 1,
    estimatorRadius: 4,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
    palette: "legacy",
    order: 1,
    plane: "xz",
    ...overrides,
  };
}

/** Row-major 4x4 identity rotor — an inert 4D tumble (no rotation), for
 * fixtures that don't care about the rotor's own math. */
// prettier-ignore
const IDENTITY_ROTOR4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

/** +90 degrees in XW: x' = w and w' = -x. */
// prettier-ignore
const XW_QUARTER_TURN = [
  0, 0, 0, 1,
  0, 1, 0, 0,
  0, 0, 1, 0,
 -1, 0, 0, 0,
];

/** A simple pentatope-ish 4D system: every map contracts all of 4-space
 * toward the same fixed point, converging to (0.5, 0.5, 0.5, 0.5) — the 4D
 * twin of this file's implicit 3D fixture (`sierpinskiTetrahedron`), just
 * simple enough to reason about by hand for a session-level smoke test. */
function makeTransforms4(count: number): Transform4[] {
  return Array.from({ length: count }, (): Transform4 => ({
    position: [0.25, 0.25, 0.25, 0.25],
    scale: [0.5, 0.5, 0.5, 0.5],
  }));
}

/** A ready-to-use `fourD` block (see `FlameWorkerCommand`'s `start` variant)
 * — an inert rotor/center so the projection is "drop w, keep xyz" verbatim,
 * sliceOn false so every point contributes at full weight. Tests that care
 * about a specific field spread over this. */
function defaultFourD(): NonNullable<
  Extract<FlameWorkerCommand, { type: "start" }>["fourD"]
> {
  return {
    transforms4: makeTransforms4(4),
    finalTransform4: null,
    rotor: IDENTITY_ROTOR4,
    center: [0, 0, 0, 0],
    halfExtents: [1, 1, 1, 1],
    invWAmp: 1,
    sliceOn: false,
    sliceCenter: 0,
    sliceWidth: 1,
    sliceRelativeColor: false,
    colorMode: "wBlueOrange",
    radiusMin: 0,
    radiusMax: 1,
    rampPalette: "legacy",
  };
}

function fourDWorkerView(
  overrides: Partial<
    Extract<FlameWorkerCommand, { type: "setFourDView" }>["view"]
  > = {},
): Extract<FlameWorkerCommand, { type: "setFourDView" }>["view"] {
  const fourD = defaultFourD();
  return {
    rotor: [...fourD.rotor],
    sliceOn: fourD.sliceOn,
    sliceCenter: fourD.sliceCenter,
    sliceWidth: fourD.sliceWidth,
    sliceRelativeColor: fourD.sliceRelativeColor,
    ...overrides,
  };
}

/** A manually-stepped scheduler: `schedule` queues instead of running
 * immediately, so a test can interleave other commands between chunks
 * (`step`) or just drain the whole render (`drain`). */
function stepScheduler(): {
  schedule: (fn: () => void) => void;
  step: () => boolean;
  drain: () => void;
} {
  const queue: (() => void)[] = [];
  return {
    schedule: (fn) => queue.push(fn),
    step: () => {
      const fn = queue.shift();
      if (!fn) return false;
      fn();
      return true;
    },
    drain(): void {
      while (this.step()) {
        /* keep going */
      }
    },
  };
}

/**
 * Resolves after a real macrotask boundary — by the time this settles,
 * every microtask queued so far (however many sequential `await`s a fake
 * GPU backend's promise chain took) has fully drained. Only needed by the
 * GPU-backend tests below, whose fakes return REAL promises: a CPU-only
 * run never actually suspends (`flame-accum-backend.ts`'s `isPromiseLike`
 * guard skips `await` whenever a backend returns a plain value), so every
 * other test in this file keeps using the synchronous `scheduler.drain()`/
 * `step()` unmodified. A single `await Promise.resolve()` would NOT be
 * enough here: it only guarantees one pending continuation has run, and
 * can resume in the wrong order relative to a multi-step chain (each
 * additional internal `await` re-queues behind whatever this already
 * queued) — a macrotask sidesteps that ordering subtlety entirely, since
 * the platform never runs one until the microtask queue is completely
 * empty.
 */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Drives a session whose current chunk may genuinely suspend (a real GPU
 * factory/backend promise) to completion: step the manual scheduler, let
 * that step's async work fully settle, and repeat until nothing is left to
 * schedule. */
async function drainAsync(
  scheduler: ReturnType<typeof stepScheduler>,
): Promise<void> {
  while (scheduler.step()) {
    await flushMicrotasks();
  }
}

/** A clock that advances by `step` (0 by default — i.e. constant, so
 * elapsed-time-driven chunk adaptation and redisplay throttling are both
 * inert unless a test explicitly wants to exercise them) on every read. */
function fakeClock(step = 0): () => number {
  let t = 0;
  return () => {
    const now = t;
    t += step;
    return now;
  };
}

interface Harness {
  session: FlameWorkerSession;
  events: FlameWorkerEvent[];
  scheduler: ReturnType<typeof stepScheduler>;
}

function harness(
  overrides: Partial<
    Omit<FlameWorkerDeps, "emit" | "schedule"> & { now: () => number }
  > = {},
): Harness {
  const events: FlameWorkerEvent[] = [];
  const scheduler = stepScheduler();
  const session = new FlameWorkerSession({
    now: overrides.now ?? fakeClock(0),
    schedule: scheduler.schedule,
    emit: (event) => events.push(event),
    accumulate: overrides.accumulate,
    maxAccumBuckets: overrides.maxAccumBuckets,
    initialChunkSize: overrides.initialChunkSize,
    estimateBandWork: overrides.estimateBandWork,
    createGpuBackend: overrides.createGpuBackend,
    createGpuBackend4: overrides.createGpuBackend4,
    log: overrides.log,
  });
  return { session, events, scheduler };
}

function progressEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "progress" }>[] {
  return events.filter((e) => e.type === "progress");
}

function sharedFrameEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "sharedFrame" }>[] {
  return events.filter((e) => e.type === "sharedFrame");
}

/** Two real SAB-backed frame slots, exactly as flame-session.ts allocates them (Node
 * exposes SharedArrayBuffer unconditionally — no isolation needed here). */
function makeSharedFrames(
  width: number,
  height: number,
): [SharedFrameBuffers, SharedFrameBuffers] {
  const bytes = Float64Array.BYTES_PER_ELEMENT;
  const frame = (): SharedFrameBuffers => ({
    hits: new Float64Array(new SharedArrayBuffer(width * height * bytes)),
    sumRGB: new Float64Array(new SharedArrayBuffer(width * height * 3 * bytes)),
  });
  return [frame(), frame()];
}

function noteEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "supersampleNote" }>[] {
  return events.filter((e) => e.type === "supersampleNote");
}

function estimatingEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "estimating" }>[] {
  return events.filter((e) => e.type === "estimating");
}

function estimateProgressEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "estimateProgress" }>[] {
  return events.filter((e) => e.type === "estimateProgress");
}

function backendEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "backend" }>[] {
  return events.filter((e) => e.type === "backend");
}

function gpuUnavailableEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "gpuUnavailable" }>[] {
  return events.filter((e) => e.type === "gpuUnavailable");
}

function restartedEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "restarted" }>[] {
  return events.filter((e) => e.type === "restarted");
}

function tilingOutcomeEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "tilingOutcome" }>[] {
  return events.filter((e) => e.type === "tilingOutcome");
}

// ---------------------------------------------------------------------------
// Basic session lifecycle
// ---------------------------------------------------------------------------

describe("FlameWorkerSession start", () => {
  it.each(["3D", "4D"] as const)(
    "installs a custom mesh emitter payload for a %s session",
    (dimension) => {
      const transforms =
        dimension === "3D" ? [customMeshTransform()] : sierpinskiTetrahedron();
      const fourD =
        dimension === "4D"
          ? {
              ...defaultFourD(),
              transforms4: [
                { ...makeTransforms4(1)[0], emitter: customEmitter() },
              ],
            }
          : undefined;
      const command = startCommand({
        transforms,
        fourD,
        iterationsBudget: 40,
      });

      const { session, events, scheduler } = harness();
      try {
        session.handle({ ...command, meshAssets: [meshSource()] });
        scheduler.drain();
        expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
        const emitter =
          dimension === "3D"
            ? transforms[0].emitter
            : fourD?.transforms4[0].emitter;
        expect(emitterSamplerCapability(emitter).status).toBe("sampleable");
      } finally {
        uninstallCustomMeshAsset(FLAME_MESH_ID);
      }
    },
  );

  it("rejects a malformed batch without partially installing earlier wires", () => {
    const malformedId: CustomMeshAssetId = `mesh-sha256-${"6".repeat(64)}`;
    const { session, events } = harness();
    expect(() =>
      session.handle(
        startCommand({
          transforms: [customMeshTransform()],
          meshAssets: [
            meshSource(),
            { ...meshSource(malformedId), vertices: new Float64Array([0]) },
          ],
        }),
      ),
    ).toThrow(/malformed/);
    expect(hasMeshAsset(FLAME_MESH_ID)).toBe(false);
    expect(events).toHaveLength(0);
  });

  it("rejects source batches above the scene budget", () => {
    const { session } = harness();
    expect(() =>
      session.handle(
        startCommand({
          meshAssets: Array.from({ length: 5 }, () => meshSource()),
        }),
      ),
    ).toThrow(/too many custom mesh sources/);
  });

  it("runs to completion and reports the final progress at the full budget", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    const progress = progressEvents(events);
    expect(progress.length).toBeGreaterThan(0);
    const last = progress[progress.length - 1];
    expect(last.iterationsDone).toBe(500);
    expect(last.iterationsBudget).toBe(500);
    expect(last.width).toBe(8);
    expect(last.height).toBe(8);
    expect(last.image).toHaveLength(8 * 8 * 4);
  });

  it("emits a supersampleNote with a null effective when no clamp is needed", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ requestedSupersample: 1 }));
    scheduler.drain();

    const notes = noteEvents(events);
    expect(notes[0]).toEqual({
      type: "supersampleNote",
      effective: null,
      requested: 1,
    });
  });

  it("accumulates identically for two sessions given the same seed (determinism)", () => {
    const a = harness();
    a.session.handle(startCommand({ seed: 42, iterationsBudget: 800 }));
    a.scheduler.drain();

    const b = harness();
    b.session.handle(startCommand({ seed: 42, iterationsBudget: 800 }));
    b.scheduler.drain();

    const lastA = progressEvents(a.events).at(-1)!;
    const lastB = progressEvents(b.events).at(-1)!;
    expect(Array.from(lastA.image)).toEqual(Array.from(lastB.image));
  });

  it("forwards the balloon echo and its independently resolved LUT into every CPU chunk", () => {
    const seen: Array<FlameBalloonEcho | undefined> = [];
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: (...args) => {
        seen.push(args[9]);
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        balloonPalette: "aurora",
        iterationsBudget: 35,
      }),
    );
    scheduler.drain();

    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((echo) => echo === BALLOON_ECHO)).toBe(true);
    expect(seenLuts.every((lut) => lut === seenLuts[0])).toBe(true);
    expect(Array.from(seenLuts[0]!)).toEqual(
      Array.from(buildPaletteLUT("aurora")!),
    );
  });

  it("treats an accidental null balloon LUT as exact inherit", () => {
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, scheduler } = harness({
      accumulate: (...args) => {
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        // Only gradient specs are sent by the UI. This intentionally pins
        // the defensive buildPaletteLUT(null) path for malformed/stale data.
        balloonPalette: "legacy",
        iterationsBudget: 35,
      }),
    );
    scheduler.drain();

    expect(seenLuts.length).toBeGreaterThan(0);
    expect(seenLuts.every((lut) => lut === undefined)).toBe(true);
  });
});

describe("FlameWorkerSession point-space tiling", () => {
  it.each([false, true])(
    "replaces a stale finite Balloon ball with the certified origin ball across restarts (4D=%s)",
    async (fourD) => {
      const captures: Array<GpuBackendRequest | GpuBackendRequest4> = [];
      const factory = async (
        request: GpuBackendRequest | GpuBackendRequest4,
      ): Promise<FlameAccumBackend> => {
        captures.push(request);
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      };
      const { session, events, scheduler } = harness({
        createGpuBackend: factory,
        createGpuBackend4: factory,
      });
      const transforms = fourD ? pentatope() : sierpinskiTetrahedron();
      const entry: FlameBalloonEcho = {
        ...BALLOON_ECHO,
        balloon: { center: [8, -3, 5], rho: 2, R: 1.5 },
      };
      session.handle(
        startCommand({
          transforms,
          tiling: { group: fourD ? "a4" : "a3" },
          balloonEcho: entry,
          balloonEchoEnabled: true,
          balloonPalette: "aurora",
          gpuPreference: "auto",
          iterationsBudget: 40,
          ...(fourD
            ? {
                fourD: {
                  ...defaultFourD(),
                  transforms4: transforms.map(toTransform4),
                  rotor: XW_QUARTER_TURN,
                  center: [4, 2, -1, 3],
                },
              }
            : {}),
        }),
      );
      await drainAsync(scheduler);
      const de = fourD
        ? buildSurfaceDE4(transforms)
        : buildSurfaceDE(transforms);
      const radius = surfaceOriginVisibleRadius(de);
      const initial = captures[0];
      expect(initial.pointTilingPlan).toMatchObject({
        kind: "finite",
        dimension: fourD ? 4 : 3,
      });
      expect(initial.echo).toEqual({
        ...entry,
        balloon: {
          center: [0, 0, 0],
          rho: radius * BALLOON_RHO_MARGIN,
          R:
            radius *
            (entry.balloon.R / (entry.balloon.rho / BALLOON_RHO_MARGIN)),
        },
      });
      expect(initial.echoColorLUT).toEqual(buildPaletteLUT("aurora"));
      if (fourD) {
        const request = initial as GpuBackendRequest4;
        expect(request.rotorProjection).toEqual(
          composeRotorProjection4(XW_QUARTER_TURN, [0, 0, 0, 0]),
        );
        expect(request.view.invWAmp).toBe(1 / radius);
      }
      session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
      await drainAsync(scheduler);
      session.handle({ type: "setSymmetry", order: 1, plane: "xz" });
      await drainAsync(scheduler);
      expect(captures).toHaveLength(3);
      expect(captures[2].echo).toEqual(initial.echo);
      expect(entry.balloon.center).toEqual([8, -3, 5]);
      expect(
        tilingOutcomeEvents(events).every(
          (e) => e.outcome.availability === "active",
        ),
      ).toBe(true);
      expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
    },
  );

  it("keeps the finite tiled generated backdrop's absent echo payload omitted", () => {
    const seen: Array<{ echo: unknown; plan: unknown }> = [];
    const { session, events, scheduler } = harness({
      accumulate: (...args) => {
        seen.push({ echo: args[9], plan: args[11] });
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        tiling: { group: "a3" },
        balloonEchoEnabled: true,
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();
    expect(seen.length).toBeGreaterThan(0);
    expect(
      seen.every(({ echo, plan }) => echo === undefined && plan !== undefined),
    ).toBe(true);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
  });

  it("resolves a 3D plan before accumulation and forwards it to the GPU backend", async () => {
    let captured: GpuBackendRequest | undefined;
    const createGpuBackend = vi.fn(
      async (request: GpuBackendRequest): Promise<FlameAccumBackend> => {
        captured = request;
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    );
    const { session, events, scheduler } = harness({ createGpuBackend });

    session.handle(
      startCommand({
        tiling: { group: "a3" },
        gpuPreference: "auto",
        iterationsBudget: 80,
      }),
    );
    await drainAsync(scheduler);

    expect(createGpuBackend).toHaveBeenCalledOnce();
    expect(captured?.pointTilingPlan).toMatchObject({ dimension: 3 });
    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: { availability: "active", kind: "finite" },
      },
    ]);
    expect(backendEvents(events)).toEqual([
      {
        type: "backend",
        backend: "gpu",
        adapter: undefined,
      },
    ]);
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    await drainAsync(scheduler);
    expect(captured).toMatchObject({ order: 3, plane: "xz" });
    expect(captured?.pointTilingPlan?.dimension).toBe(3);

    // A synthetic dimensionality-changing command retains the entry's 3D
    // source in BOTH the GPU factory and the tiling resolver, just as the
    // CPU preparer does until the user regenerates Points and re-enters.
    session.handle({ type: "setSymmetry", order: 3, plane: "xw", twist: 1 });
    await drainAsync(scheduler);
    expect(captured).toMatchObject({ order: 1, plane: "xw" });
    expect(captured?.pointTilingPlan?.dimension).toBe(3);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);
  });

  it("keeps the absent document path event- and object-shape exact", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();

    expect(tilingOutcomeEvents(events)).toHaveLength(0);
    expect(backendEvents(events)).toHaveLength(1);
    expect(backendEvents(events)[0]).not.toHaveProperty("forcedBy");
  });

  it("refuses authored lattice with Balloon even when no enclosing-ball payload was available", () => {
    const seenPlans: unknown[] = [];
    const { session, events, scheduler } = harness({
      accumulate: (...args) => {
        seenPlans.push(args[11]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        tiling: { kind: "lattice", cellScale: 1.5 },
        balloonEchoEnabled: true,
        balloonEcho: undefined,
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();

    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: {
          availability: "refused",
          note: expect.stringMatching(/unavailable with Balloon/),
        },
      },
    ]);
    expect(seenPlans.every((plan) => plan === undefined)).toBe(true);
    expect(backendEvents(events)[0]).not.toHaveProperty("forcedBy");
  });

  it("resolves and forwards the 4D twin to its GPU backend", async () => {
    let captured: GpuBackendRequest4 | undefined;
    const createGpuBackend4 = vi.fn(
      async (request: GpuBackendRequest4): Promise<FlameAccumBackend> => {
        captured = request;
        return {
          kind: "gpu",
          accumulate: async (n) => n,
          snapshot: async () =>
            createFlameHistogram(request.width, request.height),
          destroy: () => {},
        };
      },
    );
    const { session, events, scheduler } = harness({ createGpuBackend4 });
    session.handle(
      startCommand({
        tiling: { group: "a4" },
        fourD: defaultFourD(),
        order: 3,
        plane: "xw",
        twist: 1,
        gpuPreference: "auto",
        iterationsBudget: 80,
      }),
    );
    await drainAsync(scheduler);

    expect(createGpuBackend4).toHaveBeenCalledOnce();
    expect(captured?.pointTilingPlan).toMatchObject({ dimension: 4 });
    expect(captured).toMatchObject({ order: 3, plane: "xw", twist: 1 });
    expect(tilingOutcomeEvents(events)).toEqual([
      {
        type: "tilingOutcome",
        outcome: { availability: "active", kind: "finite" },
      },
    ]);
    expect(backendEvents(events)[0]).toMatchObject({
      backend: "gpu",
    });
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(80);
  });

  it("keeps tiling active and completes the restarted accumulation after a live symmetry edit", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ tiling: { group: "a3" }, iterationsBudget: 40 }),
    );
    scheduler.drain();

    session.handle({ type: "setSymmetry", order: 2, plane: "xz" });
    scheduler.drain();

    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
    expect(backendEvents(events).at(-1)).not.toHaveProperty("forcedBy");
    expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
  });

  it("finishes an active but empty clipped accumulation with a transparent frame", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        tiling: {
          group: "a3",
          clip: {
            parts: [
              {
                primitive: { kind: "sphere", radius: 1e-9 },
                combine: "union",
                pose: { offset: [100, 100, 100] },
              },
            ],
          },
        },
        iterationsBudget: 80,
      }),
    );
    scheduler.drain();

    expect(tilingOutcomeEvents(events).at(-1)?.outcome.availability).toBe(
      "active",
    );
    const terminal = progressEvents(events).at(-1)!;
    expect(terminal.iterationsDone).toBe(80);
    expect(terminal.image.every((channel) => channel === 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Chunking / multi-chunk progression
// ---------------------------------------------------------------------------

describe("FlameWorkerSession chunking", () => {
  it("spans multiple chunks for a budget larger than the initial chunk size, finishing exactly at the budget", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 35 }));

    let steps = 0;
    while (scheduler.step()) steps++;
    expect(steps).toBeGreaterThan(1); // genuinely spanned more than one chunk (10+10+10+5).

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(35);
  });

  it("throttles redisplay: only the first and last chunks report progress when the clock never crosses the interval", () => {
    // A zero-step clock never crosses FLAME_REDISPLAY_INTERVAL_MS, so only
    // the very first chunk (lastDownsampleAt was undefined) and the final
    // one (finished) are ever "due" for a redisplay.
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();

    expect(progressEvents(events)).toHaveLength(2);
  });

  it("redisplays more than just the first and last chunk when the clock keeps crossing the throttle interval", () => {
    // Note: adaptChunkSize clamps up to FLAME_CHUNK_MIN (100,000) as soon as
    // any nonzero elapsed time is observed, regardless of initialChunkSize —
    // that's real production behavior (a faithful adaptive-chunk-size
    // interaction), not a test artifact, so the budget here is large enough
    // to still need several chunks even after that jump.
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200), // > FLAME_REDISPLAY_INTERVAL_MS (150) between every chunk.
    });
    session.handle(startCommand({ iterationsBudget: 250_000 }));
    scheduler.drain();

    // Contrasts with the zero-step-clock test above (exactly 2 — first and
    // last only): a clock that keeps crossing the throttle interval must
    // make more than just the bookend chunks "due".
    expect(progressEvents(events).length).toBeGreaterThan(2);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(250_000);
  });
});

// ---------------------------------------------------------------------------
// Live tone-map params (exposure/gamma/vibrancy)
// ---------------------------------------------------------------------------

describe("FlameWorkerSession live tone-map params", () => {
  it("does not force an extra redisplay while still accumulating — the next naturally-due one picks it up", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // first chunk: due (lastDownsampleAt was undefined) -> 1 progress event so far.
    expect(progressEvents(events)).toHaveLength(1);

    session.handle({ type: "setExposure", exposure: 2 });
    // A zero-step clock means no chunk before the last is "due" again, so
    // the live param change alone must not have emitted anything extra.
    expect(progressEvents(events)).toHaveLength(1);

    scheduler.drain();
    // The final chunk is always due (finished) — that's the next progress.
    expect(progressEvents(events)).toHaveLength(2);
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40);
  });

  it("re-tone-maps and sends immediately when the param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50, exposure: 1 }));
    scheduler.drain();
    const doneCount = progressEvents(events).length;
    expect(doneCount).toBeGreaterThan(0); // budget (50) < initial chunk size -> finished already.

    session.handle({ type: "setExposure", exposure: 3 });
    expect(progressEvents(events)).toHaveLength(doneCount + 1);

    session.handle({ type: "setGamma", gamma: 2 });
    session.handle({ type: "setVibrancy", vibrancy: 0.5 });
    expect(progressEvents(events)).toHaveLength(doneCount + 3);
  });

  it("does not re-accumulate for a live param change once done", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session } = harness({ accumulate: countingAccumulate });
    session.handle(startCommand({ iterationsBudget: 50 }));
    const callsAfterDone = calls.length;

    session.handle({ type: "setExposure", exposure: 2 });
    expect(calls).toHaveLength(callsAfterDone); // no new accumulate call.
  });
});

// ---------------------------------------------------------------------------
// Iteration budget
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setIterationsBudget", () => {
  it("resumes accumulation when the budget is raised past what had already finished", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 120 });
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(120);
  });

  it("stops cleanly, without an extra accumulate call, when the budget is lowered below what is already scheduled to run", () => {
    // Regression: a chunk already scheduled (via ensureRunning) still fires
    // even after a setIterationsBudget command handled in between — runChunk
    // must re-check done-vs-budget itself, not just trust that
    // iterationsBudget - iterationsDone is still positive (which would go
    // negative here and silently corrupt the progress count instead of just
    // stopping).
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: countingAccumulate,
    });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done), next chunk already scheduled.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);
    expect(calls).toHaveLength(1);

    session.handle({ type: "setIterationsBudget", iterations: 5 }); // below iterationsDone.
    scheduler.drain(); // the already-scheduled chunk fires, but must no-op.

    expect(calls).toHaveLength(1); // no further (and certainly no negative-count) accumulate call.
  });

  it("reports the finish immediately when the budget is lowered below what has already accumulated", () => {
    // Lowering the budget below iterationsDone finishes the render on the
    // spot, but no chunk runs to say so — the session must emit the final
    // progress itself, or the label freezes at its pre-change value.
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done).
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setIterationsBudget", iterations: 5 });

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(10); // what actually accumulated, unchanged.
    expect(last.iterationsBudget).toBe(5); // the new (already-met) target.
  });

  it("emits an estimating event before the resulting frame when a lowered budget ends the render early", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done).

    session.handle({ type: "setIterationsBudget", iterations: 5 });

    const last = events.slice(-2);
    expect(last[0]).toEqual({ type: "estimating" });
    expect(last[1].type).toBe("progress");
  });

  it("applies the finished-frame adaptive estimate when a lowered budget ends the render early", () => {
    // Two sessions identical except for wildly different estimator params,
    // each ended early by lowering the budget below what accumulated: since
    // progressive previews ignore estimator params entirely (pinned by the
    // adaptive-blur suite), differing final images prove the early finish
    // ran the finished-frame adaptive pass, not another cheap preview.
    function earlyFinishImage(estimatorRadius: number): Uint8ClampedArray {
      const { session, events, scheduler } = harness({ initialChunkSize: 10 });
      session.handle(
        startCommand({
          seed: 7,
          iterationsBudget: 40,
          estimatorRadius,
          estimatorMinimumRadius: estimatorRadius,
          estimatorCurve: 1,
        }),
      );
      scheduler.step(); // one chunk in (10 done).
      session.handle({ type: "setIterationsBudget", iterations: 5 });
      return progressEvents(events).at(-1)!.image;
    }
    expect(Array.from(earlyFinishImage(15))).not.toEqual(
      Array.from(earlyFinishImage(1)),
    );
  });

  it("refreshes the label's target when an already-finished render's budget is lowered further", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsBudget).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 20 });

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(50);
    expect(last.iterationsBudget).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Hi-res export iteration-budget scaling
// ---------------------------------------------------------------------------

describe("FlameWorkerSession iterationsBudgetScale", () => {
  // A start WITHOUT iterationsBudgetScale behaving exactly as before (events
  // report the raw budget) is already pinned by "FlameWorkerSession start"'s
  // "runs to completion and reports the final progress at the full budget".

  it("scales the start command's iterationsBudget by iterationsBudgetScale", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 4 }),
    );
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(4000);
    expect(last.iterationsDone).toBe(4000);
  });

  it("scales every later setIterationsBudget command by the same factor", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 4 }),
    );
    scheduler.drain();

    session.handle({ type: "setIterationsBudget", iterations: 2000 });
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(8000);
    expect(last.iterationsDone).toBe(8000);
  });

  it("treats a scale below 1 as 1 (no scaling)", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 0.5 }),
    );
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(1000);
    expect(last.iterationsDone).toBe(1000);
  });
});

// ---------------------------------------------------------------------------
// Device-aware accumulation budget policy
// ---------------------------------------------------------------------------

describe("flameAccumBudgetBuckets", () => {
  /** MiB → buckets, restating the contract: one bucket = 32 bytes (one
   * Float64 hit + three Float64 color channels). */
  const buckets = (mib: number) => Math.floor((mib * 1024 * 1024) / 32);

  it("keeps the flat 300 MiB phone floor on coarse-pointer devices, ignoring reported memory", () => {
    // Flagship phones report the capped deviceMemory maximum of 8 — exactly
    // the devices the conservative floor exists for, so the report is ignored.
    expect(flameAccumBudgetBuckets(8, true)).toBe(buckets(300));
  });

  it("scales the desktop budget with reported device memory", () => {
    expect(flameAccumBudgetBuckets(4, false)).toBe(buckets(1280));
  });

  it("assumes a desktop-class budget when deviceMemory is unavailable (Firefox/Safari)", () => {
    expect(flameAccumBudgetBuckets(undefined, false)).toBe(buckets(2560));
  });

  it("never drops below the phone-safe floor on tiny-memory desktops", () => {
    expect(flameAccumBudgetBuckets(0.25, false)).toBe(buckets(300));
  });

  it("caps the budget even if a future UA reports more than 8 GiB", () => {
    expect(flameAccumBudgetBuckets(64, false)).toBe(buckets(2560));
  });

  it("lets a desktop run 3x supersample on a full 4K drawing buffer", () => {
    // The original complaint: under the old flat 300 MiB budget a
    // 64 GB desktop with a big monitor couldn't even get 2x.
    const budget = flameAccumBudgetBuckets(8, false);
    expect(clampSupersampleToBudget(3840, 2160, 3, budget)).toBe(3);
  });

  it("still pins a hi-DPI phone to 1x, unchanged from the flat-budget behavior", () => {
    const budget = flameAccumBudgetBuckets(8, true);
    expect(clampSupersampleToBudget(1080, 2340, 3, budget)).toBe(1);
  });
});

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
// Supersample: live setSupersample command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setSupersample", () => {
  it("restarts accumulation from zero when the effective size actually changes", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through, iterationsDone > 0.
    const progressedSoFar = progressEvents(events).at(-1)!.iterationsDone;
    expect(progressedSoFar).toBeGreaterThan(0);
    expect(progressedSoFar).toBeLessThan(40);

    session.handle({ type: "setSupersample", supersample: 2 });
    // A fresh supersampleNote for the restart, and iterationsDone back at 0
    // (visible once the restarted render's first chunk reports progress).
    expect(noteEvents(events)).toHaveLength(2);

    scheduler.drain();
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40); // still reaches the same budget after restarting.
  });

  it("also restarts correctly when the render had already finished (not mid-flight)", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 20 }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);

    session.handle({ type: "setSupersample", supersample: 2 });
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(20); // reached the same budget again after restarting.
    expect(noteEvents(events)).toHaveLength(2); // start's note, then the restart's.
  });

  it("does not restart when the effective size is unchanged, but still refreshes the note", () => {
    // requested 2x and 3x both clamp to the same 1x under a tiny budget, so
    // switching between them shouldn't restart accumulation.
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]);
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      maxAccumBuckets: 50,
      accumulate: countingAccumulate,
    });
    session.handle(
      startCommand({ width: 10, height: 10, requestedSupersample: 2 }),
    );
    scheduler.drain();
    const callsBefore = calls.length;

    session.handle({ type: "setSupersample", supersample: 3 });
    expect(calls).toHaveLength(callsBefore); // no restart -> no new accumulate call.

    const notes = noteEvents(events);
    expect(notes.at(-1)).toEqual({
      type: "supersampleNote",
      effective: 1,
      requested: 3,
    });
  });
});

// ---------------------------------------------------------------------------
// Palette: live setPalette command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setPalette", () => {
  it("restarts a finished render so it re-accumulates in the new palette", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 20, palette: "legacy" }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    const framesBefore = progressEvents(events).length;

    session.handle({ type: "setPalette", palette: "spectrum" });
    scheduler.drain();

    // A finished render produces no more frames on its own; that it climbs back
    // to the budget AND emits new frames proves it reset to zero and re-ran.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    expect(progressEvents(events).length).toBeGreaterThan(framesBefore);
  });

  it("colors differently under a gradient palette than legacy for the same seed", () => {
    function finalImage(palette: "legacy" | "spectrum"): Uint8ClampedArray {
      const { session, events, scheduler } = harness();
      session.handle(startCommand({ seed: 7, iterationsBudget: 500, palette }));
      scheduler.drain();
      return progressEvents(events).at(-1)!.image;
    }
    // Same seed → identical orbit and hits; only the baked-in colors differ, so
    // the tone-mapped image must differ once a gradient palette is in play.
    expect(Array.from(finalImage("spectrum"))).not.toEqual(
      Array.from(finalImage("legacy")),
    );
  });
});

// ---------------------------------------------------------------------------
// Balloon palette: live setBalloonPalette command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setBalloonPalette", () => {
  it("restarts an active echo for a new independent LUT and for inherit", () => {
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: (...args) => {
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        iterationsBudget: 20,
      }),
    );
    scheduler.drain();
    expect(seenLuts.at(-1)).toBeUndefined();

    const framesBeforeGradient = progressEvents(events).length;
    const restartsBeforeGradient = restartedEvents(events).length;
    session.handle({ type: "setBalloonPalette", palette: "spectrum" });
    expect(restartedEvents(events)).toHaveLength(restartsBeforeGradient + 1);
    expect(progressEvents(events)).toHaveLength(framesBeforeGradient);
    scheduler.drain();
    expect(Array.from(seenLuts.at(-1)!)).toEqual(
      Array.from(buildPaletteLUT("spectrum")!),
    );

    const framesBeforeInherit = progressEvents(events).length;
    const restartsBeforeInherit = restartedEvents(events).length;
    session.handle({ type: "setBalloonPalette" });
    expect(restartedEvents(events)).toHaveLength(restartsBeforeInherit + 1);
    expect(progressEvents(events)).toHaveLength(framesBeforeInherit);
    scheduler.drain();
    expect(seenLuts.at(-1)).toBeUndefined();
  });

  it("does no work when no balloon echo is active", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 20 }));
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;
    const backendsBefore = backendEvents(events).length;

    session.handle({ type: "setBalloonPalette", palette: "aurora" });

    expect(scheduler.step()).toBe(false);
    expect(progressEvents(events)).toHaveLength(framesBefore);
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    expect(backendEvents(events)).toHaveLength(backendsBefore);
  });
});

// ---------------------------------------------------------------------------
// Symmetry: live setSymmetry command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setSymmetry", () => {
  it("runs to completion and reports the final progress when order > 1", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 500 }),
    );
    scheduler.drain();

    const progress = progressEvents(events);
    expect(progress.length).toBeGreaterThan(0);
    const last = progress[progress.length - 1];
    expect(last.iterationsDone).toBe(500);
    expect(last.iterationsBudget).toBe(500);
    expect(last.width).toBe(8);
    expect(last.height).toBe(8);
    expect(last.image).toHaveLength(8 * 8 * 4);
  });

  it("restarts accumulation from zero when the order actually changes", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ order: 1, plane: "xz", iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through; the second chunk isn't "due" (clock is frozen), so only one progress event exists so far.
    const framesBeforeRestart = progressEvents(events).length;
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    scheduler.step(); // the restarted render's first chunk — always "due" (lastDownsampleAt was reset to undefined).
    const afterOneStep = progressEvents(events);
    expect(afterOneStep.length).toBe(framesBeforeRestart + 1); // a genuinely NEW event landed, not just a re-send.
    expect(afterOneStep.at(-1)!.iterationsDone).toBe(10); // exactly one chunk's worth, not 20 -> iterationsDone was reset to 0.

    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40); // still reaches the same budget after restarting.
  });

  it("restarts accumulation when only the axis changes (order held constant)", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through; only the first chunk's event is visible (see the order-change test above).
    const framesBeforeRestart = progressEvents(events).length;
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setSymmetry", order: 3, plane: "xy" });
    scheduler.step();
    const afterOneStep = progressEvents(events);
    expect(afterOneStep.length).toBe(framesBeforeRestart + 1);
    expect(afterOneStep.at(-1)!.iterationsDone).toBe(10); // reset to 0, one chunk back in.
  });

  it("does not restart when order and axis are unchanged (no-op guard)", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, scheduler } = harness({ accumulate: countingAccumulate });
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 20 }),
    );
    scheduler.drain();
    const callsBefore = calls.length;

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    expect(calls).toHaveLength(callsBefore); // no restart -> no new accumulate call.
  });

  it("is a no-op and does not throw when sent before any start", () => {
    const { session, events } = harness();
    expect(() =>
      session.handle({ type: "setSymmetry", order: 3, plane: "xz" }),
    ).not.toThrow();
    expect(events).toHaveLength(0);
  });

  it("retains a tiled 3D orbit when a w-plane symmetry arrives before renderer re-entry", () => {
    // A live symmetry edit can turn a flat system 4D under a render session
    // whose dimension was fixed at start. `symmetryRotation` THROWS on a
    // w-plane, so without the symmetry3D guard this would kill the worker.
    const preparedCounts: number[] = [];
    const plans: Array<Parameters<typeof accumulateFlame>[11]> = [];
    const accumulate: typeof accumulateFlame = (...args) => {
      preparedCounts.push(args[0].transformCount);
      plans.push(args[11]);
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate,
    });
    session.handle(
      startCommand({
        order: 1,
        plane: "xz",
        tiling: { group: "a3" },
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();

    expect(() =>
      session.handle({ type: "setSymmetry", order: 3, plane: "zw", twist: 1 }),
    ).not.toThrow();
    scheduler.drain();

    // Still renders — the restart ran, and to the same budget.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    expect(preparedCounts.at(-1)).toBe(sierpinskiTetrahedron().length);
    expect(plans.at(-1)?.dimension).toBe(3);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
  });
});

// ---------------------------------------------------------------------------
// Restart notification: the "restarted" event
// ---------------------------------------------------------------------------

describe("FlameWorkerSession restarted event", () => {
  it("setPalette posts restarted, carrying the iteration budget, before the next progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40, palette: "legacy" }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    const framesBeforeRestart = progressEvents(events).length;

    session.handle({ type: "setPalette", palette: "spectrum" });
    // Posted synchronously by the restart itself, before the restarted
    // render's first chunk (still just sitting in the scheduler queue) has
    // had any chance to run — proves it lands before whatever progress
    // event eventually reports the reset.
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBeforeRestart);

    scheduler.drain();
    expect(progressEvents(events).length).toBeGreaterThan(framesBeforeRestart);
  });

  it("setSupersample posts restarted, carrying the iteration budget, before the next progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 40 }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    const framesBeforeRestart = progressEvents(events).length;

    session.handle({ type: "setSupersample", supersample: 2 });
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBeforeRestart);

    scheduler.drain();
    expect(progressEvents(events).length).toBeGreaterThan(framesBeforeRestart);
  });

  it("is also posted by the initial start, harmlessly, before its first progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    // The very first event of the session — nothing stale exists yet, but
    // startAccumulation emits unconditionally (see its doc).
    expect(events[0]).toEqual({ type: "restarted", iterationsBudget: 40 });
    expect(restartedEvents(events)).toHaveLength(1);

    scheduler.drain();
    expect(restartedEvents(events)).toHaveLength(1); // no extra restarts along the way.
    expect(progressEvents(events).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// setProjection: the motion-clip export's flat camera commit
// ---------------------------------------------------------------------------

/** A translated orthographic camera: xNDC = x + 0.1 — a real Mat4 that
 * differs from ORTHOGRAPHIC in one entry, so a restart consuming it is
 * observable through the accumulate spy's projection argument. */
// prettier-ignore
const ORTHOGRAPHIC_SHIFTED: Mat4 = [
  1, 0, 0, 0.1,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

describe("FlameWorkerSession setProjection", () => {
  function projectionSpy(): {
    accumulate: typeof accumulateFlame;
    projections: Mat4[];
  } {
    const projections: Mat4[] = [];
    const accumulate: typeof accumulateFlame = (...args) => {
      projections.push(args[1]);
      return accumulateFlame(...args);
    };
    return { accumulate, projections };
  }

  it("restarts a flat session's accumulation with the new camera, emitting restarted first", () => {
    const { accumulate, projections } = projectionSpy();
    const { session, events, scheduler } = harness({ accumulate });
    session.handle(
      startCommand({ projection: ORTHOGRAPHIC, iterationsBudget: 40 }),
    );
    scheduler.drain();
    expect(projections).toHaveLength(1);
    expect(projections[0]).toEqual(ORTHOGRAPHIC);
    const framesBefore = progressEvents(events).length;

    session.handle({ type: "setProjection", projection: ORTHOGRAPHIC_SHIFTED });
    // Synchronously, before the restarted render's first chunk — the
    // restarted-event contract every live command shares.
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBefore);

    scheduler.drain();
    const projectionArgs = projections.slice(1);
    expect(projectionArgs.length).toBeGreaterThan(0);
    for (const projection of projectionArgs) {
      expect(projection).toEqual(ORTHOGRAPHIC_SHIFTED);
    }
  });

  it("no-ops on an unchanged projection instead of discarding a converging frame", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ projection: ORTHOGRAPHIC, iterationsBudget: 40 }),
    );
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;

    session.handle({ type: "setProjection", projection: [...ORTHOGRAPHIC] });
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    scheduler.drain();
    expect(progressEvents(events).length).toBe(framesBefore);
  });

  it("is ignored by a 4D session — its camera is setFourDView's subject", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ fourD: defaultFourD(), iterationsBudget: 40 }),
    );
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;

    session.handle({ type: "setProjection", projection: ORTHOGRAPHIC_SHIFTED });
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    scheduler.drain();
    // The 4D accumulation continues undisturbed: no restart fired, so the
    // completed budget's readout was never reset (already met its 40).
    expect(progressEvents(events)).toHaveLength(framesBefore);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
  });

  it("is ignored before a session has geometry", () => {
    const { session, events } = harness({ initialChunkSize: 10 });
    session.handle({
      type: "setProjection",
      projection: ORTHOGRAPHIC_SHIFTED,
    });
    expect(events).toHaveLength(0);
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
// Adaptive density-estimation blur: fixed-radius previews, adaptive
// only on the finished frame.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession adaptive density-estimation blur", () => {
  it("ignores estimator params for a progressive (not-yet-finished) preview", () => {
    // Two sessions, identical in every way except wildly different estimator
    // params, each stepped through only its FIRST (not final) chunk: since
    // the progressive-preview path never reads estimatorParams at all (see
    // runChunk's `due` branch), the two images must be byte-identical.
    const a = harness({ initialChunkSize: 10 });
    a.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 40,
        estimatorRadius: 1,
        estimatorMinimumRadius: 0,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.step();

    const b = harness({ initialChunkSize: 10 });
    b.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 40,
        estimatorRadius: 15,
        estimatorMinimumRadius: 15,
        estimatorCurve: 3,
      }),
    );
    b.scheduler.step();

    const imgA = progressEvents(a.events)[0].image;
    const imgB = progressEvents(b.events)[0].image;
    expect(imgA).toHaveLength(imgB.length);
    expect(Array.from(imgA)).toEqual(Array.from(imgB));
  });

  it("applies estimator params to the finished frame", () => {
    // Same seed and budget, run to completion, differing only in estimator
    // params — a narrow-everywhere run (radius pinned to 1 throughout) must
    // render differently from a wide-and-curved one once the adaptive pass
    // has actually run.
    const a = harness();
    a.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.drain();

    const b = harness();
    b.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 500,
        estimatorRadius: 8,
        estimatorMinimumRadius: 0,
        estimatorCurve: 0.3,
      }),
    );
    b.scheduler.drain();

    const imgA = progressEvents(a.events).at(-1)!.image;
    const imgB = progressEvents(b.events).at(-1)!.image;
    expect(Array.from(imgA)).not.toEqual(Array.from(imgB));
  });
});

// ---------------------------------------------------------------------------
// Busy indicator for the adaptive pass: an "estimating" event
// queued right before the synchronous adaptive downsample, so the main
// thread can show a busy label while the worker is still crunching it.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession estimating event", () => {
  it("emits an estimating event before the finished frame's progress event", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    const estimatingIndex = events.findIndex((e) => e.type === "estimating");
    const progressIndex = events.findIndex((e) => e.type === "progress");
    expect(estimatingIndex).toBeGreaterThanOrEqual(0);
    expect(progressIndex).toBeGreaterThan(estimatingIndex);
  });

  it("does not emit an estimating event for a progressive (not-yet-finished) redisplay", () => {
    // Same setup as the chunking suite's "redisplays more than just the
    // first and last chunk" test (clock crosses the throttle interval every
    // chunk, so several progressive redisplays happen before the budget is
    // met) but stopped short of the budget: since the adaptive pass only
    // ever runs on the finished frame, none of these progressive redisplays
    // should have emitted "estimating".
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200), // > FLAME_REDISPLAY_INTERVAL_MS (150) between every chunk.
    });
    session.handle(startCommand({ iterationsBudget: 250_000 }));
    scheduler.step();
    scheduler.step();
    scheduler.step(); // several due redisplays, still short of the budget.

    expect(progressEvents(events).length).toBeGreaterThan(1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBeLessThan(250_000);
    expect(estimatingEvents(events)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Determinate progress for the banded adaptive pass: the pulse event is
// followed by estimateProgress events in the pass's own work units,
// monotonic within a pass and ending exactly at its total, with the frame
// event after them. Overridden estimateBandWork forces multi-band passes on
// tiny fixtures; the default band work means every fixture here would finish
// in the inline first band (which is itself pinned below as the quick-pass
// behavior).
// ---------------------------------------------------------------------------

describe("FlameWorkerSession estimate progress", () => {
  it("reports monotonic work ending at the total, between the pulse and the frame", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1, // one cell per band.
      now: fakeClock(200), // every band is outside the throttle window.
    });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    expect(estimatingEvents(events)).toHaveLength(1);
    const progress = estimateProgressEvents(events);
    expect(progress.length).toBeGreaterThan(1);
    const total = progress[0].total;
    expect(total).toBeGreaterThan(0);

    let previous = 0;
    for (const event of progress) {
      expect(event.total).toBe(total);
      expect(event.done).toBeGreaterThan(previous);
      expect(event.done).toBeLessThanOrEqual(total);
      previous = event.done;
    }
    expect(progress.at(-1)!.done).toBe(total);

    const pulseIndex = events.findIndex((e) => e.type === "estimating");
    const firstEstimateIndex = events.findIndex(
      (e) => e.type === "estimateProgress",
    );
    const frameIndex = events.findIndex((e) => e.type === "progress");
    expect(pulseIndex).toBeLessThan(firstEstimateIndex);
    expect(firstEstimateIndex).toBeLessThan(frameIndex);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("throttles intermediate events to the redisplay interval and still ends at the total", () => {
    const { session, events, scheduler } = harness({ estimateBandWork: 1 });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    // The clock never advances: the inline first band reports (no prior
    // stamp), every scheduled band falls inside the window, and completion
    // closes the sequence with exactly one more event.
    const progress = estimateProgressEvents(events);
    expect(progress).toHaveLength(2);
    expect(progress[0].total).toBe(progress[1].total);
    expect(progress[0].done).toBeLessThan(progress[0].total);
    expect(progress[1].done).toBe(progress[1].total);
  });

  it("emits no estimateProgress at all when the pass finishes in its inline first band", () => {
    const { session, events, scheduler } = harness(); // default band work: this fixture is one band.
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    expect(estimateProgressEvents(events)).toHaveLength(0);
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("progress");
  });

  it("reports the same determinate progress for a 4D session", () => {
    // The histogram and the estimate are dimension-agnostic; the session
    // path must not special-case either half.
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(
      startCommand({ fourD: defaultFourD(), iterationsBudget: 50 }),
    );
    scheduler.drain();

    const progress = estimateProgressEvents(events);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)!.done).toBe(progress.at(-1)!.total);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a restart mid-pass leaves no stale estimate progress or frame", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.step(); // whole render + the inline first band of its estimate.
    const staleTotal = estimateProgressEvents(events).at(-1)!.total;
    expect(estimateProgressEvents(events).length).toBeGreaterThan(0);
    expect(estimateProgressEvents(events).at(-1)!.done).toBeLessThan(
      staleTotal,
    );

    const restartAt = events.length;
    session.handle(startCommand({ iterationsBudget: 50, width: 9, height: 9 }));
    scheduler.drain();

    const afterRestart = events.slice(restartAt);
    // No event from the superseded pass can survive: its queued bands abort
    // on the generation check, and only the new (9x9, different total) pass
    // reports.
    expect(
      afterRestart.some(
        (e) => e.type === "estimateProgress" && e.total === staleTotal,
      ),
    ).toBe(false);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a live estimator edit mid-pass supersedes the running pass and completes a fresh one", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(startCommand({ iterationsBudget: 50, estimatorRadius: 4 }));
    for (let i = 0; i < 10; i++) scheduler.step(); // render + several estimate bands.
    const before = estimateProgressEvents(events).at(-1)!;
    expect(before.done).toBeLessThan(before.total);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 9 });
    scheduler.drain();

    // The superseded pass stops where it was; exactly one fresh pass starts
    // (its own pulse), restarts its sequence from the beginning, and ends at
    // its own total.
    expect(estimatingEvents(events)).toHaveLength(2);
    const series = estimateProgressEvents(events).map((e) => e.done);
    let resets = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i] < series[i - 1]) resets++;
    }
    expect(resets).toBe(1);
    const last = estimateProgressEvents(events).at(-1)!;
    expect(last.done).toBe(last.total);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Live estimator params: mirrors "live tone-map params" above, but
// a change re-runs the adaptive downsample itself (not just a re-tonemap of
// the existing displayHistogram), since estimatorParams feed that pass, not
// tonemapFlame. A live change defers that re-estimate through the scheduler
// instead of running it inline, so a burst of these commands from a slider
// drag coalesces into a single adaptive pass rather than one per command
// — see setEstimatorParam's doc.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession live estimator params", () => {
  it("does not force an extra redisplay while still accumulating — the next naturally-due one picks it up", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // first chunk: due (lastDownsampleAt was undefined) -> 1 progress event so far.
    expect(progressEvents(events)).toHaveLength(1);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    // A zero-step clock means no chunk before the last is "due" again, so
    // the live param change alone must not have emitted anything extra.
    expect(progressEvents(events)).toHaveLength(1);

    scheduler.drain();
    // The final chunk is always due (finished) — that's the next progress,
    // and it runs the adaptive pass with the just-set radius.
    expect(progressEvents(events)).toHaveLength(2);
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40);
  });

  it("defers the re-estimate to the next scheduler tick when a param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const doneCount = progressEvents(events).length;
    expect(doneCount).toBeGreaterThan(0); // budget (50) < initial chunk size -> finished already.

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    // Deferred through the scheduler, not run inline — handle()
    // itself must not have produced anything synchronously.
    expect(progressEvents(events)).toHaveLength(doneCount);

    scheduler.drain();
    expect(progressEvents(events)).toHaveLength(doneCount + 1);
  });

  it("coalesces a burst of estimator commands into a single adaptive pass", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const doneProgress = progressEvents(events).length;
    const doneEstimating = estimatingEvents(events).length;

    // All three commands fire before anything is drained — exactly what a
    // fast slider drag looks like from the worker's side.
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    scheduler.drain();

    // One coalesced pass, not three — a fixed cost regardless of burst size.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events)).toHaveLength(doneProgress + 1);
  });

  it("the coalesced pass uses the newest value of every param, not just whichever command triggered it", () => {
    // Mirrors "applies estimator params to the finished frame" above: same
    // seed and budget, differing only in HOW the final estimator params are
    // reached — a burst of live commands (session A) vs. starting with them
    // already in place (session B). If the coalesced pass reads the newest
    // value of every field (not just the field named by whichever command
    // happened to trigger the deferred pass), the two must render
    // byte-identical.
    const a = harness();
    a.session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.drain();
    a.session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    a.session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    a.session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    a.scheduler.drain();
    const imgA = Array.from(progressEvents(a.events).at(-1)!.image);

    const b = harness();
    b.session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 8,
        estimatorMinimumRadius: 0,
        estimatorCurve: 0.3,
      }),
    );
    b.scheduler.drain();
    const imgB = Array.from(progressEvents(b.events).at(-1)!.image);

    expect(imgA).toEqual(imgB);
  });

  it("emits an estimating event immediately before the resulting progress event when a param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    scheduler.drain(); // runs the deferred re-estimate.

    const last = events.slice(-2);
    expect(last[0]).toEqual({ type: "estimating" });
    expect(last[1].type).toBe("progress");
  });

  it("does not re-accumulate for a live estimator param change once done", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, scheduler } = harness({ accumulate: countingAccumulate });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain(); // reach "done" for real before the param change.
    const callsAfterDone = calls.length;

    session.handle({ type: "setEstimatorCurve", estimatorCurve: 2 });
    scheduler.drain(); // runs the deferred re-estimate — still no accumulate call.
    expect(calls).toHaveLength(callsAfterDone); // no new accumulate call.
  });

  it("actually changes the rendered image, not just re-sends the same one (proving the downsample itself re-ran)", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    scheduler.drain();
    const finishedImage = Array.from(progressEvents(events).at(-1)!.image);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    scheduler.drain(); // runs the deferred (coalesced) re-estimate.
    const afterChange = Array.from(progressEvents(events).at(-1)!.image);

    expect(afterChange).not.toEqual(finishedImage);
  });

  it("drops a pending re-estimate when a new render supersedes it", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();
    const doneEstimating = estimatingEvents(events).length;

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 }); // defers a re-estimate.
    session.handle(startCommand({ iterationsBudget: 50 })); // a fresh start — bumps generation.
    scheduler.drain();

    // Only the new render's own finished-frame pass ran — the stale
    // deferred task (still carrying the OLD generation) bailed on the
    // `gen !== this.generation` check instead of wastefully re-running.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a budget raise racing the deferred re-estimate still yields the resumed render's finished frame", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();
    const doneEstimating = estimatingEvents(events).length;

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 }); // defers a re-estimate.
    // Resumes accumulation WITHOUT bumping generation (see that command's
    // own case comment) — the deferred task above must not mistake this for
    // "still the same finished render" and fire early.
    session.handle({ type: "setIterationsBudget", iterations: 80 });
    scheduler.drain();

    // The deferred task bailed on `this.running` (true again mid-resume)
    // rather than running early and prematurely latching `finalFrameDisplayed`
    // — only the resumed render's OWN finished-frame pass produced a
    // new estimating event, and the render actually reached the raised budget.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(80);
  });
});

// ---------------------------------------------------------------------------
// Shared-frame transport: `start` carrying SAB-backed slots flips
// the session to downsampling into shared memory and emitting scalars-only
// sharedFrame notifications; the main thread tone-maps the named slot itself.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession shared-frame transport", () => {
  it("emits sharedFrame notifications instead of progress transfers, with the frame in the named slot", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ sharedFrames: frames }));
    scheduler.drain();

    expect(progressEvents(events)).toHaveLength(0); // nothing tone-mapped worker-side.
    const shared = sharedFrameEvents(events);
    expect(shared).toHaveLength(1); // budget (500) < one chunk -> a single, finished frame.
    const frame = shared[0];
    expect(frame.iterationsDone).toBe(500);
    expect(frame.iterationsBudget).toBe(500);
    expect(frame.slot).toBe(0); // the double buffer starts at slot 0.

    // The named slot really holds the downsampled frame, and the event's
    // maxHits is that slot's own peak and its hitMass the slot's exact
    // deposited mass — together the inputs the main thread's tone-map needs
    // (the mass is the curve's normalizer, the max an instrument scalar).
    const slotHits = frames[frame.slot].hits;
    expect(Math.max(...slotHits)).toBeGreaterThan(0);
    expect(frame.maxHits).toBe(Math.max(...slotHits));
    const slotMass = Array.from(slotHits).reduce((a, b) => a + b, 0);
    expect(frame.hitMass).toBeCloseTo(slotMass, 9);
  });

  it("produces the byte-identical image the transfer transport would, for the same seed (oracle)", () => {
    const transfer = harness();
    transfer.session.handle(startCommand({ seed: 42 }));
    transfer.scheduler.drain();
    const transferImage = progressEvents(transfer.events).at(-1)!.image;

    const frames = makeSharedFrames(8, 8);
    const shared = harness();
    shared.session.handle(startCommand({ seed: 42, sharedFrames: frames }));
    shared.scheduler.drain();
    const note = sharedFrameEvents(shared.events).at(-1)!;

    // Reconstruct exactly what flame-session.ts's presentSharedFrame does: a view
    // over the shared buckets plus the notified maxHits and hitMass,
    // tone-mapped with the same (start-command) params the transfer-mode
    // worker used.
    const image = tonemapFlame(
      viewFlameHistogram(
        8,
        8,
        frames[note.slot].hits,
        frames[note.slot].sumRGB,
        note.maxHits,
        note.hitMass,
      ),
      {
        exposure: 1,
        gamma: 1,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: 1,
      },
    );
    expect(Array.from(image)).toEqual(Array.from(transferImage));
  });

  it("alternates between the two slots across redisplays, never overwriting the slot it just notified", () => {
    // A clock stepping past the redisplay throttle makes every chunk due, so
    // a multi-chunk render produces a run of sharedFrames; consecutive ones
    // must name different slots (the double buffer's whole guarantee: the
    // main thread can still be reading slot N while N+1 is being written).
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200),
    });
    session.handle(
      startCommand({ iterationsBudget: 250_000, sharedFrames: frames }),
    );
    scheduler.drain();

    const slots = sharedFrameEvents(events).map((e) => e.slot);
    expect(slots.length).toBeGreaterThan(2);
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i]).toBe(1 - slots[i - 1]);
    }
  });

  it("rebuilds an estimator change into the OTHER slot, leaving the previous frame intact", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        seed: 3,
        sharedFrames: frames,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    scheduler.drain();
    const first = sharedFrameEvents(events).at(-1)!;
    expect(first.slot).toBe(0);
    const firstSlotSnapshot = Array.from(frames[0].hits);

    // ONE command -> exactly one adaptive rebuild, which must land in the
    // other slot (each command cycles the buffer, so a second one would wrap
    // back around to slot 0 — deliberately not sent here).
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    scheduler.drain(); // runs the deferred re-estimate.

    const after = sharedFrameEvents(events).at(-1)!;
    expect(after.slot).toBe(1);
    expect(Array.from(frames[0].hits)).not.toEqual(Array.from(frames[1].hits)); // genuinely different estimates.
    expect(Array.from(frames[0].hits)).toEqual(firstSlotSnapshot); // the previously notified slot was never touched.
  });

  it("re-notifies the same already-built slot when a finished render's budget target changes (label parity)", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ sharedFrames: frames }));
    scheduler.drain();
    const finished = sharedFrameEvents(events).at(-1)!;
    expect(finished.iterationsBudget).toBe(500);

    session.handle({ type: "setIterationsBudget", iterations: 20 });

    const relabeled = sharedFrameEvents(events).at(-1)!;
    expect(relabeled.slot).toBe(finished.slot); // nothing re-downsampled — same frame, fresh scalars.
    expect(relabeled.maxHits).toBe(finished.maxHits);
    expect(relabeled.hitMass).toBe(finished.hitMass);
    expect(relabeled.iterationsDone).toBe(500);
    expect(relabeled.iterationsBudget).toBe(20);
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

// ---------------------------------------------------------------------------
// GPU progressive display downsample: the optional
// FlameAccumBackend.snapshotDisplay seam — a GPU backend's progressive
// (not-yet-finished) due ticks prefer it over a full snapshot(), and the
// finalFrameDisplayed latch that keeps the finished-frame adaptive display
// correct even though those progressive ticks never refresh this.histogram.
// Every fake backend below returns REAL promises, like the "GPU accumulation
// backend" suite above, so these tests drive the session with
// drainAsync/flushMicrotasks rather than the synchronous scheduler.drain().
// ---------------------------------------------------------------------------

describe("FlameWorkerSession GPU progressive display", () => {
  it("takes the snapshotDisplay path (not snapshot) on a not-yet-finished due tick, landing in the expected shared slot; the finished tick still uses the full snapshot + adaptive estimate", async () => {
    const frames = makeSharedFrames(8, 8);
    let snapshotCalls = 0;
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => {
        snapshotCalls++;
        return createFlameHistogram(8, 8);
      },
      snapshotDisplay: async (out) => {
        snapshotDisplayCalls++;
        out.hits.fill(42);
        out.maxHits = 42;
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    // Same 20,000,000-budget/8,000,000-GPU-chunk shape as the "GPU
    // accumulation backend" suite's own equivalent test: three accumulate
    // calls (8M/8M/4M), but only the FIRST (not finished, due — lastDownsampleAt
    // was undefined) and the LAST (finished) chunks are ever "due" under a
    // zero-step clock.
    session.handle(
      startCommand({
        gpuPreference: "auto",
        iterationsBudget: 20_000_000,
        sharedFrames: frames,
      }),
    );
    await drainAsync(scheduler);

    expect(snapshotDisplayCalls).toBe(1); // the one progressive due tick.
    expect(snapshotCalls).toBe(1); // the one finished due tick — never more.

    const shared = sharedFrameEvents(events);
    expect(shared).toHaveLength(2);
    const progressiveEvent = shared[0];
    expect(progressiveEvent.maxHits).toBe(42);
    expect(Array.from(frames[progressiveEvent.slot].hits)).toEqual(
      new Array(64).fill(42),
    ); // the snapshotDisplay mock's own fill really landed in the named slot.

    // The finished frame still runs the (synchronous, unchunked) adaptive
    // density-estimation pass — the "estimating" busy event,
    // queued right before it — even though the progressive tick above never
    // touched that codepath at all (it used snapshotDisplay, not
    // rebuildDisplay).
    expect(estimatingEvents(events)).toHaveLength(1);
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("sharedFrame");
  });

  it("restarts on CPU from scratch when the GPU backend's snapshotDisplay rejects on a progressive due tick", async () => {
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => 10, // always retires exactly 10, regardless of what's requested.
      snapshot: async () => createFlameHistogram(8, 8),
      snapshotDisplay: async () => {
        snapshotDisplayCalls++;
        throw new Error("device lost during display downsample");
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    await drainAsync(scheduler);

    expect(snapshotDisplayCalls).toBe(2); // the first attempt's due tick + the fresh-device retry's.
    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu",
      "cpu",
    ]);
    // Neither GPU attempt's due tick ever reported progress (snapshotDisplay
    // rejected both times, unlike the mirrored snapshot-rejection test,
    // whose accumulate succeeds and reports once before its failing due
    // tick) — so the only progress event at all is the CPU restart's own
    // finish, from scratch.
    expect(progressEvents(events).map((p) => p.iterationsDone)).toEqual([40]);
    expect(events.filter((e) => e.type === "error")).toHaveLength(0); // recovered, not surfaced as a fatal error.
  });

  it("produces the finished adaptive frame via the pending chunk when the budget is lowered below done mid-GPU-render, with FRESH (not stale/missing) data", async () => {
    // Regression test for the stale-histogram hole: a GPU backend's
    // progressive due ticks never refresh this.histogram (they use
    // snapshotDisplay instead), so setIterationsBudget's lowered-mid-render
    // branch must NOT try to redisplay from it itself — it would either
    // no-op (histogram still null) or, worse, silently show a stale frame
    // from a PREVIOUS finish. The pending (already-scheduled) chunk's own
    // budget-met entry bail is what has to fetch a fresh snapshot instead.
    let snapshotCalls = 0;
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => 10, // always retires exactly 10 -> forces a second (pending) chunk.
      snapshot: async () => {
        snapshotCalls++;
        // Uniform hits alone would tonemap identically regardless of the
        // absolute count (density normalizes by the histogram's own max) —
        // a distinct COLOR (green, via sumRGB) is what actually makes this
        // call's tone-mapped image distinguishable from snapshotDisplay's
        // (red) fill below.
        const hist = createFlameHistogram(8, 8);
        hist.hits.fill(10);
        for (let i = 0; i < hist.sumRGB.length; i += 3) {
          hist.sumRGB[i + 1] = 10; // pure green.
        }
        hist.maxHits = 10;
        return hist;
      },
      snapshotDisplay: async (out) => {
        snapshotDisplayCalls++;
        out.hits.fill(10);
        for (let i = 0; i < out.sumRGB.length; i += 3) {
          out.sumRGB[i] = 10; // pure red — must never leak into the finished frame.
        }
        out.maxHits = 10;
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    scheduler.step(); // chunk 1: 10 done, not finished, due (first chunk) -> snapshotDisplay path.
    await flushMicrotasks();

    expect(snapshotDisplayCalls).toBe(1);
    expect(snapshotCalls).toBe(0); // this.histogram is untouched by the progressive tick.
    expect(progressEvents(events)).toHaveLength(1); // the progressive tick's own send.

    session.handle({ type: "setIterationsBudget", iterations: 5 }); // below iterationsDone(10).
    // GPU (not CPU), so the lowered branch does nothing itself — no new
    // event yet; the already-scheduled chunk 2 is what will finish this.
    expect(progressEvents(events)).toHaveLength(1);
    expect(snapshotCalls).toBe(0);

    scheduler.step(); // the already-scheduled chunk 2 -> the new budget-met entry bail.
    await flushMicrotasks();

    expect(snapshotCalls).toBe(1); // backend.snapshot() called exactly once, by the finish bail.
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("progress");
    const finalProgress = progressEvents(events).at(-1)!;
    expect(finalProgress.iterationsDone).toBe(10); // what actually accumulated, unchanged.
    expect(finalProgress.iterationsBudget).toBe(5); // the new (already-met) target.

    // Fresh, not stale/missing: the finished image (from backend.snapshot's
    // green fill) must differ from the progressive tick's own image (from
    // snapshotDisplay's red fill) — proving the finish bail genuinely fetched
    // a NEW snapshot rather than reusing/leaking the progressive one.
    const progressiveImage = Array.from(progressEvents(events)[0].image);
    expect(Array.from(finalProgress.image)).not.toEqual(progressiveImage);
  });

  it("discards a stale in-flight snapshotDisplay when a restart supersedes it, without double-scheduling, and the new accumulation completes normally", async () => {
    const events: FlameWorkerEvent[] = [];
    const scheduler = stepScheduler();
    let scheduleCalls = 0;
    let snapshotDisplayCalls = 0;
    let resolveFirstSnapshotDisplay:
      ((value: FlameHistogram) => void) | undefined;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      snapshotDisplay: (out) => {
        snapshotDisplayCalls++;
        if (snapshotDisplayCalls === 1) {
          // Held deliberately — resolved only after the restart below, to
          // prove the stale continuation's eventual result is discarded.
          return new Promise<FlameHistogram>((resolve) => {
            resolveFirstSnapshotDisplay = resolve;
          });
        }
        return Promise.resolve(out);
      },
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
      startCommand({ gpuPreference: "auto", iterationsBudget: 20_000_000 }),
    );
    expect(scheduleCalls).toBe(1); // start's ensureRunning scheduled chunk 1.
    scheduler.step(); // runs chunk 1: backend creation, accumulate (not finished, due) -> the held snapshotDisplay call.
    await flushMicrotasks();
    expect(snapshotDisplayCalls).toBe(1); // confirms we're genuinely stuck mid-snapshotDisplay.

    session.handle({ type: "setSupersample", supersample: 2 }); // supersedes it.
    // The restart's OWN ensureRunning() (inside startAccumulation) no-ops —
    // `running` is still true, since the stale runChunk call above hasn't
    // returned yet — so this must not schedule a second chunk on its own.
    expect(scheduleCalls).toBe(1);

    resolveFirstSnapshotDisplay!(createFlameHistogram(8, 8)); // let the stale chunk's promise settle.
    await flushMicrotasks();
    // The stale continuation noticed it had been superseded and handed the
    // loop off: exactly one NEW chunk scheduled for the new generation.
    expect(scheduleCalls).toBe(2);

    await drainAsync(scheduler);
    // Reaches exactly 20,000,000 via the NEW generation's own accumulation —
    // the discarded stale call never fed anything into it.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20_000_000);
  });

  it("produces a fresh finished adaptive frame each time: finish, raise budget, finish again (finalFrameDisplayed resets)", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const estimatingAfterFirstFinish = estimatingEvents(events).length;
    expect(estimatingAfterFirstFinish).toBeGreaterThan(0);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 120 });
    scheduler.drain();

    // A second "estimating" event proves the adaptive pass genuinely re-ran
    // for this second finish too — not just silently reusing whatever
    // finalFrameDisplayed's latch left over from the first finish.
    expect(estimatingEvents(events).length).toBeGreaterThan(
      estimatingAfterFirstFinish,
    );
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(120);
  });
});

// ---------------------------------------------------------------------------
// GPU adaptive density-estimate pass: the optional
// FlameAccumBackend.adaptiveDisplay seam. The session prefers it whenever
// the backend implements it, reports whole-number band progress on the
// existing estimateProgress cadence, falls back to the CPU job in the SAME
// slot on any non-abort failure, and drops an aborted pass silently.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession GPU adaptive display", () => {
  const ESTIMATOR = {
    estimatorRadius: 4,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
  };

  /** A snapshot histogram whose CPU adaptive pass carries RED color, so a
   * GPU pass filling GREEN is distinguishable in the final image. */
  function snapshotHistogram(width = 8, height = 8): FlameHistogram {
    const hist = createFlameHistogram(width, height);
    hist.hits.fill(4);
    for (let i = 0; i < hist.sumRGB.length; i += 3) hist.sumRGB[i] = 4;
    hist.maxHits = 4;
    hist.hitMass = 4 * width * height;
    return hist;
  }

  /** Fill the display slot with a uniform GREEN image distinct from the
   * snapshot's red. */
  function fillGreen(out: FlameHistogram): void {
    out.hits.fill(9);
    for (let i = 0; i < out.sumRGB.length; i += 3) out.sumRGB[i + 1] = 9;
    out.maxHits = 9;
    out.hitMass = 9 * out.width * out.height;
  }

  it("prefers the backend's adaptiveDisplay over the CPU job and adopts its frame", async () => {
    let adaptiveCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: async (_hist, _params, out, onBand) => {
        adaptiveCalls++;
        // One yield, like the real backend's first fence: a pass that ran
        // entirely inside the starting chunk would see `running` still true
        // (the chunk has not unwound) — the exempt-first-band rule covers
        // only the real inline first band.
        await Promise.resolve();
        expect(onBand?.(30, 100)).toBe(true);
        expect(onBand?.(100, 100)).toBe(true);
        fillGreen(out);
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);

    expect(adaptiveCalls).toBe(1);
    const estimate = estimateProgressEvents(events);
    expect(estimate.length).toBeGreaterThan(0);
    expect(estimate.at(-1)).toEqual({
      type: "estimateProgress",
      done: 100,
      total: 100,
    });
    // The final image is the GPU pass's green, not the snapshot's red — the
    // adaptive-display result was adopted, and the CPU job never ran.
    const image = progressEvents(events).at(-1)!.image;
    expect(image[0]).toBe(0);
    expect(image[1]).toBeGreaterThan(0);
  });

  it("falls back to the CPU job in the same slot when adaptiveDisplay rejects, re-announcing nothing", async () => {
    let adaptiveCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: async () => {
        adaptiveCalls++;
        throw new Error("device lost during adaptive display");
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);

    expect(adaptiveCalls).toBe(1);
    // One pulse for the one pass attempt, even though two engines ran it.
    expect(estimatingEvents(events)).toHaveLength(1);
    expect(events.filter((e) => e.type === "error")).toHaveLength(0);
    // The frame is the ORACLE's own output, pixel for pixel.
    const expected = tonemapFlame(
      adaptiveDownsampleFlame(snapshotHistogram(), 8, 8, ESTIMATOR),
      {
        exposure: 1,
        gamma: 1,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: 1,
      },
    );
    expect(Array.from(progressEvents(events).at(-1)!.image)).toEqual(
      Array.from(expected),
    );
  });

  it("reports the aborted pass's supersession to the backend and drops it without falling back", async () => {
    let calls = 0;
    let firstOnBand: ((done: number, total: number) => boolean) | undefined;
    let rejectFirst: ((e: unknown) => void) | undefined;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: (_hist, _params, out, onBand) => {
        calls++;
        if (calls === 1) {
          firstOnBand = onBand;
          return new Promise<FlameHistogram>((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        expect(onBand?.(1, 1)).toBe(true);
        fillGreen(out);
        return Promise.resolve(out);
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);
    expect(calls).toBe(1);
    expect(firstOnBand).toBeDefined();

    // A live estimator edit queues its deferred re-estimate; stepping the
    // scheduler starts pass #2 while pass #1 is still parked mid-pass.
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 5 });
    scheduler.drain();
    await flushMicrotasks();
    expect(calls).toBe(2);

    // Pass #1's next band now reports superseded; the backend turns that
    // into an abort, which the session must drop without a CPU fallback.
    expect(firstOnBand!(1, 1)).toBe(false);
    rejectFirst!(new FlameGpuAdaptiveAbortError("superseded"));
    await flushMicrotasks();
    expect(events.filter((e) => e.type === "error")).toHaveLength(0);
    // Pass #2's own frame is what landed (green, one band).
    const image = progressEvents(events).at(-1)!.image;
    expect(image[0]).toBe(0);
    expect(image[1]).toBeGreaterThan(0);
  });
});
// ---------------------------------------------------------------------------
// 4D flame render: the `fourD` start-command block drives a
// 4D session through the SAME unified runChunk/FlameAccumBackend seam as a 3D
// one — there is no separate synchronous runChunk4 loop anymore.
// `gpuPreference: "auto"` tries the `createGpuBackend4` factory
// (`flame-gpu-4d.ts`'s WGSL kernel), falling back to Cpu4DFlameBackend on any
// failure and ratcheting `gpuFailed` exactly like the 3D path's
// `createGpuBackend`/`CpuFlameBackend` does; a 4D session never calls the 3D
// factory, and a 3D session never calls the 4D one (see `createBackend`'s
// dimension-aware dispatch). Every other command handler must still behave
// sanely — same-dimension setSymmetry and setPalette both restart. A plain 3D
// start (no fourD) must keep behaving exactly as every other describe block in
// this file already proves.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession balloon sphere", () => {
  it("re-derives the sphere when a live symmetry edit changes the system", () => {
    const echoes: FlameBalloonEcho[] = [];
    const { session, scheduler } = harness({
      accumulate: (...args) => {
        echoes.push(args[9]!);
        return accumulateFlame(...args);
      },
    });
    // Off-centre, so a kaleidoscope moves the enclosing sphere.
    const transforms = sierpinskiTetrahedron().map((t) => ({
      ...t,
      position: [t.position[0] + 1, t.position[1], t.position[2]] as [
        number,
        number,
        number,
      ],
    }));
    const system = (order: number) =>
      surfaceBalloonBall({
        transforms,
        finalTransform: null,
        symmetry: { order, plane: "xz" },
        schedule: null,
        fourD: false,
      })!;
    session.handle(
      startCommand({
        transforms,
        balloonEcho: {
          ...BALLOON_ECHO,
          balloon: buildBalloonFromBall(system(1), 1.6),
        },
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();
    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    scheduler.drain();

    const expected = buildBalloonFromBall(system(3), 1.6);
    const actual = echoes.at(-1)!.balloon;
    expect(actual.center).toEqual(expected.center);
    expect(actual.rho).toBe(expected.rho);
    expect(actual.R).toBeCloseTo(expected.R, 10);
    expect(actual.center).not.toEqual(system(1).center);
  });
});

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

// ---------------------------------------------------------------------------
// Throughput instrumentation wiring (the meter's own math is covered by
// flame-perf.test.ts — these pin that the session actually drives it, and only
// when opted in). A large fixed clock step makes a single chunk's summed
// wall+gap cross the meter's window, so one render is enough to emit.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession instrumentation", () => {
  it("logs a throughput summary when the start command opts into instrument", () => {
    const logs: string[] = [];
    const { session, scheduler } = harness({
      now: fakeClock(2000),
      log: (message) => logs.push(message),
    });
    session.handle(startCommand({ instrument: true, iterationsBudget: 500 }));
    scheduler.drain();

    // A CPU render (no GPU factory) still reports its accumulate/readback/gap
    // split — the meter is backend-agnostic.
    expect(logs.some((m) => m.includes("flame perf"))).toBe(true);
    expect(logs.some((m) => m.includes("[cpu]"))).toBe(true);
  });

  it("logs nothing extra when instrument is absent (the production default)", () => {
    const logs: string[] = [];
    const { session, scheduler } = harness({
      now: fakeClock(2000),
      log: (message) => logs.push(message),
    });
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    // No instrument flag: the meter is never constructed, so the loop's guarded
    // clock reads and the summary log never happen.
    expect(logs.some((m) => m.includes("flame perf"))).toBe(false);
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
