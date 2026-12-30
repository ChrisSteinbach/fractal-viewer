import {
  surfaceComputeJointJob,
  SurfaceComputeSampleJob,
  SurfaceComputeSampleStore,
} from "./surface-compute-sample-job";
import type {
  SurfaceComputeFrameOptions,
  SurfaceComputeSample,
} from "./surface-compute-types";

const solid = [{ weight: 1, leads: true }] as never;
const faded = [
  { weight: 0.5, leads: true },
  { weight: 0.5, leads: false },
] as never;

function job(
  states: never,
  samples: number,
  opts: SurfaceComputeFrameOptions = {},
  lighting = false,
) {
  return new SurfaceComputeSampleJob({
    states,
    rays: 1,
    samples,
    opts,
    lighting,
    store: new SurfaceComputeSampleStore(),
  });
}

const sample = (
  level: number,
  extra: Partial<SurfaceComputeSample> = {},
): SurfaceComputeSample =>
  ({
    pixels: new Uint8Array([level, level, level, 255]),
    layers: new Uint8Array([255, 0, 255, 255]),
    wallMs: 2,
    gpuMs: 1,
    truncated: false,
    ...extra,
  }) as SurfaceComputeSample;

describe("SurfaceComputeSampleStore", () => {
  it("keeps its arrays between jobs of one raster, cleared", () => {
    const store = new SurfaceComputeSampleStore();
    const first = store.take(2);
    first.accum.fill(3);
    first.frontmostCoc.fill(0);
    const second = store.take(2);
    expect(second.accum).toBe(first.accum);
    expect([...second.accum]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([...second.frontmostCoc]).toEqual([255, 255]);
  });

  it("allocates anew for another raster", () => {
    const store = new SurfaceComputeSampleStore();
    const first = store.take(2);
    expect(store.take(3).accum).not.toBe(first.accum);
  });
});

describe("SurfaceComputeSampleJob", () => {
  it("has no result before a pass completes", () => {
    expect(job(solid, 4).result).toBeNull();
  });

  it("hands the first pass back as it was traced", () => {
    const running = job(solid, 4);
    const first = sample(200);
    expect(running.take(first, 0)).toBe(true);
    expect(running.result?.pixels).toBe(first.pixels);
  });

  it("adds up the time of its passes and presents their mean", () => {
    const onProgress = vi.fn();
    const running = job(solid, 2, { onProgress });
    running.take(sample(0), 0);
    running.take(sample(255), 1);
    expect(running.result).toMatchObject({ wallMs: 4, gpuMs: 2 });
    expect(running.result?.pixels[0]).toBeGreaterThan(0);
    expect(running.result?.pixels[0]).toBeLessThan(255);
    expect(onProgress.mock.calls[0].slice(2, 4)).toEqual([2, 2]);
  });

  it("ends at a truncated pass and keeps the mean without it", () => {
    const onSample = vi.fn();
    const running = job(solid, 4, { onSample });
    running.take(sample(100), 0);
    const kept = running.result;
    expect(running.take(sample(0, { truncated: true }), 1)).toBe(false);
    expect(running.result).toBe(kept);
    expect(onSample).toHaveBeenCalledTimes(1);
  });

  it("adds up the lighting failures of its passes", () => {
    const running = job(solid, 2, {}, true);
    const lit = () =>
      sample(0, { lightingVisibility: { exhausted: 2, invalid: 1 } });
    running.take(lit(), 0);
    running.take(lit(), 1);
    expect(running.result?.lightingVisibility).toEqual({
      exhausted: 4,
      invalid: 2,
    });
  });

  it("has no mean of faded maps until a round is whole", () => {
    const onHeldProgress = vi.fn();
    const running = job(faded, 2, { onHeldProgress });
    expect(running.take(sample(0), 0)).toBe(true);
    expect(running.result).toBeNull();
    expect(onHeldProgress).toHaveBeenCalledWith(1, 2);
    running.take(sample(255), 1);
    expect(running.result?.opacityStates).toBe(2);
  });

  it("runs the first round to its end though a pass of it was cut", () => {
    const running = job(faded, 4);
    running.take(sample(0), 0);
    expect(running.take(sample(0, { truncated: true }), 1)).toBe(false);
    expect(running.result?.truncated).toBe(true);
  });

  it("shares what is left of a wall budget over the first round", () => {
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const running = job(faded, 2, { budgetMs: 100 });
    now = 1020;
    expect(running.passOptions(0).budgetMs).toBe(40);
    expect(running.passOptions(1).budgetMs).toBe(80);
    clock.mockRestore();
  });

  it("stretches the first pass's progress over the whole job", () => {
    const onProgress = vi.fn();
    const running = job(solid, 4, { onProgress });
    running
      .passOptions(0)
      .onProgress?.(new Uint8Array(), new Uint8Array(), 1, 8);
    expect(onProgress.mock.calls[0].slice(2, 4)).toEqual([1, 32]);
  });

  it("presents no partial of a later pass", () => {
    const running = job(solid, 4, { onProgress: () => {} });
    expect(running.passOptions(1).onProgress).toBeUndefined();
  });

  it("reports the coverage alone of a faded job's first round", () => {
    const onProgress = vi.fn();
    const onHeldProgress = vi.fn();
    const running = job(faded, 4, { onProgress, onHeldProgress });
    running
      .passOptions(1)
      .onProgress?.(new Uint8Array(), new Uint8Array(), 3, 8);
    expect(onHeldProgress).toHaveBeenCalledWith(11, 32);
    expect(onProgress).not.toHaveBeenCalled();
  });
});

describe("surfaceComputeJointJob", () => {
  const spec = { width: 4, height: 4 };
  const session = {
    adaptiveSchedule: true,
    lighting: false,
    limits: {
      maxStorageBufferBindingSize: 1 << 27,
      maxBufferSize: 1 << 28,
    },
  };

  it("gives every sample an arena, a jitter and a tally", () => {
    const joint = surfaceComputeJointJob(spec, {}, 4, session);
    expect(joint?.slots).toBe(4);
    expect(joint?.jitters[0]).toEqual([0.5, 0.5]);
    expect(joint?.tallies).toHaveLength(4);
  });

  it.each([
    ["without the adaptive schedule", { adaptiveSchedule: false }, {}],
    ["for a lit session", { lighting: true }, {}],
    ["under a wall budget", {}, { budgetMs: 50 }],
    ["with a tail that may end", {}, { endTail: () => false }],
    ["when the records are read back", {}, { transportReadback: true }],
  ])("takes one pool per sample %s", (_name, gate, opts) => {
    expect(
      surfaceComputeJointJob(spec, opts, 4, { ...session, ...gate }),
    ).toBeUndefined();
  });
});
