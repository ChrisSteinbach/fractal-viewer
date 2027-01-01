import type { Mat4 } from "../shape/vec";
import type { FlameBalloonEcho } from "./flame";
import type {
  FlameWorkerCommand,
  FlameWorkerEvent,
  FlameWorkerDeps,
} from "./flame-worker-protocol";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import type { Transform4 } from "../shape/types";
import { FlameWorkerSession } from "./flame-worker-core";

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------

/** w = 1 always: no perspective divide, matching flame.test.ts's fixture —
 * this module isn't re-testing projection math, just needs a valid Mat4. */
// prettier-ignore
export const ORTHOGRAPHIC: Mat4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

export const BALLOON_ECHO: FlameBalloonEcho = {
  balloon: { center: [0, 0, 0], rho: 2, R: 1.5 },
  tint: [0.2, 0.4, 0.8],
  tintStrength: 0.35,
  weight: 1,
};

export function startCommand(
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
export const IDENTITY_ROTOR4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

/** +90 degrees in XW: x' = w and w' = -x. */
// prettier-ignore
export const XW_QUARTER_TURN = [
  0, 0, 0, 1,
  0, 1, 0, 0,
  0, 0, 1, 0,
 -1, 0, 0, 0,
];

/** A simple pentatope-ish 4D system: every map contracts all of 4-space
 * toward the same fixed point, converging to (0.5, 0.5, 0.5, 0.5) — the 4D
 * twin of this file's implicit 3D fixture (`sierpinskiTetrahedron`), just
 * simple enough to reason about by hand for a session-level smoke test. */
export function makeTransforms4(count: number): Transform4[] {
  return Array.from({ length: count }, (): Transform4 => ({
    position: [0.25, 0.25, 0.25, 0.25],
    scale: [0.5, 0.5, 0.5, 0.5],
  }));
}

/** A ready-to-use `fourD` block (see `FlameWorkerCommand`'s `start` variant)
 * — an inert rotor/center so the projection is "drop w, keep xyz" verbatim,
 * sliceOn false so every point contributes at full weight. Tests that care
 * about a specific field spread over this. */
export function defaultFourD(): NonNullable<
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

export function fourDWorkerView(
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
export function stepScheduler(): {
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
export function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

/** Drives a session whose current chunk may genuinely suspend (a real GPU
 * factory/backend promise) to completion: step the manual scheduler, let
 * that step's async work fully settle, and repeat until nothing is left to
 * schedule. */
export async function drainAsync(
  scheduler: ReturnType<typeof stepScheduler>,
): Promise<void> {
  while (scheduler.step()) {
    await flushMicrotasks();
  }
}

/** A clock that advances by `step` (0 by default — i.e. constant, so
 * elapsed-time-driven chunk adaptation and redisplay throttling are both
 * inert unless a test explicitly wants to exercise them) on every read. */
export function fakeClock(step = 0): () => number {
  let t = 0;
  return () => {
    const now = t;
    t += step;
    return now;
  };
}

export interface Harness {
  session: FlameWorkerSession;
  events: FlameWorkerEvent[];
  scheduler: ReturnType<typeof stepScheduler>;
}

export function harness(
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

export function progressEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "progress" }>[] {
  return events.filter((e) => e.type === "progress");
}

export function noteEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "supersampleNote" }>[] {
  return events.filter((e) => e.type === "supersampleNote");
}

export function backendEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "backend" }>[] {
  return events.filter((e) => e.type === "backend");
}

export function gpuUnavailableEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "gpuUnavailable" }>[] {
  return events.filter((e) => e.type === "gpuUnavailable");
}

export function restartedEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "restarted" }>[] {
  return events.filter((e) => e.type === "restarted");
}

export function tilingOutcomeEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "tilingOutcome" }>[] {
  return events.filter((e) => e.type === "tilingOutcome");
}
