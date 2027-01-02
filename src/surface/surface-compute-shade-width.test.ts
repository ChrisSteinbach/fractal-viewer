import { nextShadeWidthTrial } from "./surface-compute-shade-width";

describe("hit shade width trials", () => {
  it("tries a wider batch after a filled batch measures safely under the ceiling", () => {
    expect(nextShadeWidthTrial(undefined, 3584, 3584, 105, 500)).toEqual({
      hits: 3584,
      workMs: 105,
      wanted: 5376,
    });
  });

  it("widens again after measuring better throughput at the trial width", () => {
    const previous = { hits: 3584, workMs: 105, wanted: 5376 };

    expect(nextShadeWidthTrial(previous, 5376, 5376, 130, 500)).toEqual({
      hits: 5376,
      workMs: 130,
      wanted: 8064,
    });
  });

  it("retains the measured width when the wider trial costs as much per hit", () => {
    const previous = { hits: 3584, workMs: 105, wanted: 5376 };

    expect(nextShadeWidthTrial(previous, 5376, 5376, 160, 500)).toEqual({
      hits: 3584,
      workMs: 105,
      wanted: 3584,
    });
  });

  it("waits for the requested width when the queue has run short", () => {
    const previous = { hits: 3584, workMs: 105, wanted: 5376 };

    expect(nextShadeWidthTrial(previous, 1200, 5376, 10, 500)).toEqual(
      previous,
    );
  });

  it("drops the trial after a costly tail even when the queue is short", () => {
    const previous = { hits: 3584, workMs: 105, wanted: 5376 };

    expect(nextShadeWidthTrial(previous, 1200, 5376, 250, 500)).toBeUndefined();
  });

  it("keeps the widened trial under half the ceiling at the measured per-hit cost", () => {
    expect(nextShadeWidthTrial(undefined, 4096, 4096, 220, 500)?.wanted).toBe(
      4608,
    );
  });

  it("lets a weak device finish ramping through small batches before probing", () => {
    expect(nextShadeWidthTrial(undefined, 128, 128, 10, 500)).toBeUndefined();
  });
});
