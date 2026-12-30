import {
  SURFACE_GPU_RAY_ACTIVE as ACTIVE,
  SURFACE_GPU_RAY_MISS as MISS,
  SURFACE_GPU_RAY_PLANE as PLANE,
  SURFACE_GPU_RAY_EXHAUSTED as EXHAUSTED,
  SURFACE_GPU_RAY_HIT as HIT,
} from "../distance/surface-de-gpu-layout";
import {
  SurfaceDispatchSchedule,
  type SurfaceScheduleOptions,
  type PendingDispatch,
} from "./surface-compute-schedule";
import { SurfaceRaySweep } from "./surface-compute-sweep";
import { SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES } from "./surface-compute-batches";

function schedule(options: Partial<SurfaceScheduleOptions> = {}) {
  return new SurfaceDispatchSchedule({
    wallStart: 0,
    budgetMs: 1000,
    progressive: true,
    progressIntervalMs: 100,
    initialRayStepUs: 10,
    maxDispatchRays: 128,
    lighting: false,
    hitCeilingMs: 500,
    trace: () => {},
    shadeHitsPin: null,
    marchStepsPin: null,
    marchChunkPin: null,
    fenceGroupPin: null,
    ...options,
  });
}
function sample(
  statuses: number[][],
  options: Partial<SurfaceScheduleOptions> = {},
) {
  const seed = Uint32Array.from(statuses[0].keys());
  const sweep = new SurfaceRaySweep({
    seed,
    optics: true,
    marchSteps: 8,
    schedule: schedule(options),
  });
  const lists: number[][] = [];
  const progress: number[] = [];
  const io: Parameters<SurfaceRaySweep["run"]>[0] = {
    now: () => 0,
    cancelled: () => false,
    groupClosed: () => false,
    stageDispatch: async (_, __, list) => {
      lists.push([...list]);
      return true;
    },
    submit: async () => true,
    flushGroup: async () => true,
    maybePresent: async () => {
      progress.push(sweep.progress);
      return true;
    },
    readStatus: async (count) => {
      const words = statuses.shift()!;
      expect(words).toHaveLength(count);
      return Uint32Array.from(words);
    },
  };
  return { sweep, io, lists, progress };
}

it("drains free rays first, holds hits for the next sweep and sends only true hits to transport", async () => {
  const { sweep, io, lists, progress } = sample([
    [HIT, ACTIVE, PLANE, MISS, EXHAUSTED],
    [HIT],
  ]);
  expect(await sweep.run(io)).toBe("complete");
  expect(lists).toEqual([[0, 1, 2, 3, 4], [3, 4], [1], [0, 2, 1]]);
  expect(sweep.transportQueue).toEqual([0, 1]);
  expect(sweep.exhaustedIndices).toEqual([4]);
  expect(sweep.counts).toEqual({
    hit: 2,
    plane: 1,
    miss: 1,
    exhausted: 1,
    active: 0,
  });
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  expect(progress.at(-1)).toBe(5);
});
it("a budget cut fences the submitted slice and leaves the rest at the seed", async () => {
  const { sweep, io, lists } = sample([[HIT, HIT]], { marchChunkPin: 1 });
  let now = 0;
  io.now = () => now;
  io.submit = async () => {
    now = 1001;
    return true;
  };
  const fence = vi.fn(async () => true);
  io.flushGroup = fence;
  expect(await sweep.run(io)).toBe("truncated");
  expect(lists).toEqual([[0]]);
  expect(fence).toHaveBeenCalledOnce();
  expect(sweep.progress).toBeGreaterThan(0);
  expect(sweep.progress).toBeLessThan(1);
  expect(sweep.transportQueue).toEqual([]);
});
it("a superseded status readback cannot stage a shade list", async () => {
  const { sweep, io, lists } = sample([[HIT]]);
  io.readStatus = async () => {
    io.cancelled = () => true;
    return Uint32Array.of(HIT);
  };
  expect(await sweep.run(io)).toBe("cancelled");
  expect(lists).toEqual([[0]]);
  expect(sweep.transportQueue).toEqual([]);
});
it("a loss during staging leaves the next dispatch unsubmitted", async () => {
  const { sweep, io } = sample([[MISS]]);
  io.stageDispatch = async () => {
    io.cancelled = () => true;
    return true;
  };
  io.submit = vi.fn(async () => true);
  expect(await sweep.run(io)).toBe("cancelled");
  expect(io.submit).not.toHaveBeenCalled();
});
it("charges wall time once but paces the sweep by the slowest GPU dispatch", () => {
  const plan = schedule();
  const group: PendingDispatch[] = [0, 1].map((offset) => ({
    kind: "march",
    rays: 1,
    steps: 1,
    offset,
    ts: offset * 2,
    predictedUs: 5,
  }));
  plan.measure({ group, wallMs: 100, fenceMs: 80, memberGpuMs: [1, 19] });
  expect(plan.gpuMs).toBe(100);
  expect(plan.marchGpuMs).toBe(100);
  expect(plan.sweepPeakWorkMs).toBe(19);
  expect(plan.rayStepEmaUs).toBe(10);
});
it("staged volume still closes a group that has a larger count pin", () => {
  const plan = schedule({ fenceGroupPin: 8 });
  const group: PendingDispatch[] = [
    { kind: "march", rays: 1, steps: 1, offset: 0, ts: -1, predictedUs: 5 },
  ];
  expect(plan.groupClosed(group, 1, 0)).toBe(false);
  expect(
    plan.groupClosed(group, SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES, 0),
  ).toBe(true);
});
it("the next progressive presentation waits for both readback and the sink to finish", () => {
  const plan = schedule();
  expect(plan.presentDue(100)).toBe(true);
  plan.presented(100, 300);
  expect(plan.presentDue(400)).toBe(false);
  expect(plan.presentDue(300 + plan.progressMs)).toBe(true);
});
