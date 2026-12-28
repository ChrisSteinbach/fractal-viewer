import type { SurfaceComputeReadback } from "./surface-compute-readback";
import {
  decodeSurfaceComputeReadback,
  surfaceComputeActiveRays,
  surfaceComputeDeferredSample,
  surfaceComputeFinishedSample,
  surfaceComputeJointSample,
  surfaceComputePresenter,
} from "./surface-compute-results";
import { NO_PIXELS } from "./surface-compute-samples";
import type { SurfaceDispatchSchedule } from "./surface-compute-schedule";
import { newTransportTally } from "./surface-compute-transport";

const counts = { hit: 1, miss: 2, exhausted: 3, plane: 4, active: 0 };

const tally = {
  width: 4,
  height: 4,
  wallStart: performance.now(),
  gpuMs: 7,
  marchGpuMs: 4,
  shadeGpuMs: 3,
  passes: 2,
  truncated: false,
  counts,
  exhaustedIndices: [5],
};

const bytes = (n: number) => new ArrayBuffer(n);

describe("decodeSurfaceComputeReadback", () => {
  it("hands an unlit readback over as its bytes", () => {
    const picture = decodeSurfaceComputeReadback(
      bytes(4),
      bytes(4),
      false,
      undefined,
    );
    expect(picture.light).toBeUndefined();
    expect(picture.pixels).toHaveLength(4);
  });

  it("encodes a lit readback and keeps its light", () => {
    const light = new Float32Array([1, 1, 1, 1]);
    const picture = decodeSurfaceComputeReadback(
      light.buffer,
      bytes(4),
      true,
      false,
    );
    expect(picture.light).toEqual(light);
    expect(picture.pixels).toHaveLength(4);
  });

  it("skips the bytes of a caller that wants light alone", () => {
    const picture = decodeSurfaceComputeReadback(
      bytes(16),
      bytes(4),
      true,
      true,
    );
    expect(picture.pixels).toBe(NO_PIXELS);
  });
});

it("counts as active the rays no terminal count claims", () => {
  expect(surfaceComputeActiveRays(counts, 16)).toBe(6);
});

describe("surfaceComputePresenter", () => {
  function presenter(
    options: { due?: boolean; cancelled?: () => boolean } = {},
  ) {
    const sink = vi.fn();
    const read = vi.fn(async () => [bytes(16), bytes(16)]);
    const presented = vi.fn();
    const present = surfaceComputePresenter({
      readback: { frame: read } as unknown as SurfaceComputeReadback,
      buffers: {} as Parameters<typeof surfaceComputePresenter>[0]["buffers"],
      rays: 4,
      colorBytes: 16,
      lighting: false,
      lightOnly: undefined,
      sink,
      schedule: {
        presentDue: () => options.due ?? true,
        presented,
      } as unknown as SurfaceDispatchSchedule,
      progress: () => 3,
      cancelled: options.cancelled ?? (() => false),
      trace: () => {},
    });
    return { present, sink, read, presented };
  }

  it("presents the sweep's progress over the frame's rays", async () => {
    const { present, sink, presented } = presenter();
    await expect(present()).resolves.toBe(true);
    expect(sink.mock.calls[0].slice(2, 4)).toEqual([3, 4]);
    expect(presented).toHaveBeenCalledTimes(1);
  });

  it("presents a lane's own tally to the lane's own sink", async () => {
    const { present, sink } = presenter();
    const lane = vi.fn();
    await present(9, lane, 12);
    expect(lane.mock.calls[0].slice(2, 4)).toEqual([9, 12]);
    expect(sink).not.toHaveBeenCalled();
  });

  it("reads nothing back before a present is due", async () => {
    const { present, read } = presenter({ due: false });
    await expect(present()).resolves.toBe(true);
    expect(read).not.toHaveBeenCalled();
  });

  it("shows nothing for a frame cancelled during its readback", async () => {
    const { present, sink } = presenter({ cancelled: () => true });
    await expect(present()).resolves.toBe(false);
    expect(sink).not.toHaveBeenCalled();
  });
});

describe("the samples a frame reports", () => {
  it("defers a joint sample with no picture and an empty transport", () => {
    const sample = surfaceComputeDeferredSample(tally);
    expect(sample.deferred).toBe(true);
    expect(sample.pixels).toHaveLength(0);
    expect(sample.transport?.resolved).toBe(0);
    expect(sample.gpuMs).toBe(7);
  });

  it("reports an unlit frame without light, records or transport", () => {
    const sample = surfaceComputeFinishedSample(
      tally,
      decodeSurfaceComputeReadback(bytes(4), bytes(4), false, undefined),
      { continuation: false },
    );
    expect(sample).not.toHaveProperty("light");
    expect(sample).not.toHaveProperty("transport");
    expect(sample).not.toHaveProperty("transportState");
    expect([sample.marchMs, sample.shadeMs]).toEqual([4, 3]);
  });

  it.each([true, false])(
    "counts continuation chunks only where traces continue: %s",
    (continuation) => {
      const sample = surfaceComputeFinishedSample(
        tally,
        decodeSurfaceComputeReadback(bytes(4), bytes(4), false, undefined),
        { continuation, transport: newTransportTally() },
      );
      expect("continuationChunks" in sample.transport!).toBe(continuation);
    },
  );

  it("completes a deferred sample from its arena and its tally", () => {
    const sample = surfaceComputeJointSample(
      surfaceComputeDeferredSample(tally),
      bytes(8),
      bytes(8),
      {
        resolved: 3,
        unresolved: 1,
        invalid: 0,
        passes: 2,
        failures: new Map(),
      },
    );
    expect(sample.deferred).toBeUndefined();
    expect(sample.pixels).toHaveLength(8);
    expect(sample.transport).toMatchObject({ resolved: 3, passes: 2 });
  });
});
