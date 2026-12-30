import { SurfaceComputeClock } from "./surface-compute-clock";
import {
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES,
  SURFACE_COMPUTE_FENCE_PROBES,
} from "./surface-compute-timing";

const PROBES =
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES + SURFACE_COMPUTE_FENCE_PROBES;
const queue = { onSubmittedWorkDone: async () => {} } as unknown as GPUQueue;
const instrument = {
  querySet: {} as GPUQuerySet,
  resolveBuf: {} as GPUBuffer,
  readBuf: {} as GPUBuffer,
};

it("times the session's fence once, from its own probes", async () => {
  const clock = new SurfaceComputeClock(null);
  const probe = vi.fn(() => performance.now());
  const trace = vi.fn();
  await expect(clock.calibrate(queue, probe, () => false, trace)).resolves.toBe(
    "measured",
  );
  await expect(clock.calibrate(queue, probe, () => false, trace)).resolves.toBe(
    "held",
  );
  expect(probe).toHaveBeenCalledTimes(PROBES);
  expect(clock.fenceMs).toBeGreaterThanOrEqual(0);
});

it("stops probing and keeps no figure when the frame is cancelled", async () => {
  const clock = new SurfaceComputeClock(null);
  const probe = vi.fn(() => performance.now());
  await expect(
    clock.calibrate(
      queue,
      probe,
      () => true,
      () => {},
    ),
  ).resolves.toBe("cancelled");
  expect(probe).toHaveBeenCalledTimes(1);
  expect(clock.fenceMs).toBeNull();
});

it("keeps the wall currency where a fence is expensive", async () => {
  const clock = new SurfaceComputeClock(instrument);
  await clock.calibrate(
    queue,
    () => performance.now() - 1000,
    () => false,
    () => {},
  );
  expect(clock.readsClock).toBe(false);
});

it("stops answering with an instrument that failed", () => {
  const clock = new SurfaceComputeClock(instrument);
  expect(clock.instrument).toBe(instrument);
  clock.breakInstrument();
  expect(clock.instrument).toBeNull();
});
