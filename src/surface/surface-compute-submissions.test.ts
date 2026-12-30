import { SurfaceComputeClock } from "./surface-compute-clock";
import { SurfaceComputeReadback } from "./surface-compute-readback";
import { SurfaceDispatchSchedule } from "./surface-compute-schedule";
import {
  SurfaceComputeStaging,
  SurfaceComputeSubmissions,
} from "./surface-compute-submissions";
import {
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES,
  SURFACE_COMPUTE_FENCE_PROBES,
} from "./surface-compute-timing";

const PROBES =
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES + SURFACE_COMPUTE_FENCE_PROBES;

function frame(options: { cancelled?: () => boolean } = {}) {
  const submits: unknown[][] = [];
  const writes: string[] = [];
  const present = vi.fn(async () => true);
  const queue = {
    submit: (list: unknown[]) => submits.push(list),
    writeBuffer: (buffer: GPUBuffer) =>
      writes.push(buffer as unknown as string),
    onSubmittedWorkDone: async () => {},
  } as unknown as GPUQueue;
  const device = {
    queue,
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        dispatchWorkgroups: () => {},
        end: () => {},
      }),
      finish: () => "commands",
    }),
  } as unknown as GPUDevice;
  const staging = new SurfaceComputeStaging(queue);
  const schedule = new SurfaceDispatchSchedule({
    maxDispatchRays: 65536,
    wallStart: performance.now(),
    budgetMs: Infinity,
    progressive: false,
    initialRayStepUs: 1,
    lighting: false,
    hitCeilingMs: 100,
    shadeHitsPin: null,
    marchStepsPin: null,
    marchChunkPin: null,
    fenceGroupPin: null,
    trace: () => {},
  });
  const submissions = new SurfaceComputeSubmissions({
    device,
    clock: new SurfaceComputeClock(null),
    readback: new SurfaceComputeReadback(device, false),
    staging,
    schedule,
    cancelled: options.cancelled ?? (() => false),
    instrumented: false,
    tsPin: null,
    tracing: false,
    trace: () => {},
    params: () => new ArrayBuffer(16),
    paramsBuf: "params" as unknown as GPUBuffer,
    active: "active" as unknown as GPUBuffer,
    present,
  });
  /** Submissions of actual work: gpu-wait's empty ones are not counted. */
  const worked = () => submits.filter((list) => list.length > 0).length;
  return { submissions, staging, schedule, writes, present, worked };
}

const pipeline = {} as GPUComputePipeline;
const group = {} as GPUBindGroup;
const march = {
  kind: "march",
  offset: 0,
  rays: 64,
  steps: 4,
  predictedUs: 1,
} as const;

it("releases the staged bytes once the calibration's fences have passed", async () => {
  const { submissions, staging } = frame();
  staging.add(500);
  await submissions.queue(pipeline, group, 64, march);
  expect(staging.bytes).toBe(0);
});

it("calibrates ahead of the first dispatch, and counts only the dispatch", async () => {
  const { submissions, worked } = frame();
  await submissions.queue(pipeline, group, 64, march);
  expect(worked()).toBe(PROBES + 1);
  expect(submissions.passes).toBe(1);
});

it("submits no dispatch for a frame cancelled during calibration", async () => {
  const { submissions, worked } = frame({ cancelled: () => true });
  await expect(submissions.queue(pipeline, group, 64, march)).resolves.toBe(
    false,
  );
  expect(worked()).toBe(1);
  expect(submissions.passes).toBe(0);
});

it("measures a group once its fence has passed", async () => {
  const { submissions, schedule } = frame();
  await submissions.queue(pipeline, group, 64, march);
  await expect(submissions.flush()).resolves.toBe(true);
  expect(schedule.fences).toBe(1);
});

it("has nothing to fence before the first dispatch", async () => {
  const { submissions, schedule } = frame();
  await expect(submissions.flush()).resolves.toBe(true);
  expect(schedule.fences).toBe(0);
});

it("fences the open group before a list that would overfill its staging", async () => {
  const { submissions, staging, schedule, present, writes } = frame();
  await submissions.queue(pipeline, group, 64, march);
  staging.add(8);
  await expect(
    submissions.stageDispatch(1, 1, new Uint32Array(1 << 18)),
  ).resolves.toBe(true);
  expect(schedule.fences).toBe(1);
  expect(present).toHaveBeenCalledTimes(1);
  expect(writes.slice(-2)).toEqual(["params", "active"]);
});

it("stages an oversized list alone, without a fence", async () => {
  const { submissions, schedule } = frame();
  await submissions.stageDispatch(1, 1, new Uint32Array(1 << 18));
  expect(schedule.fences).toBe(0);
});

it("stages nothing for a cancelled frame", async () => {
  const { submissions, writes } = frame({ cancelled: () => true });
  await expect(
    submissions.stageDispatch(1, 1, new Uint32Array(1)),
  ).resolves.toBe(false);
  expect(writes).toEqual([]);
});
