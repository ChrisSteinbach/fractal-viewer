import {
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
  surfaceComputePins,
  surfaceComputeTraceSink,
} from "./surface-compute-pins";

afterEach(() => {
  setSurfaceComputeSchedulePins({});
  setSurfaceComputeTrace(null);
});

describe("the schedule pins", () => {
  it("floor a width pin to a whole count", () => {
    setSurfaceComputeSchedulePins({ marchChunk: 40.9 });

    expect(surfaceComputePins().marchChunk).toBe(40);
  });

  it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])(
    "read %s as an unpinned dial",
    (value) => {
      setSurfaceComputeSchedulePins({ shadeHits: value });

      expect(surfaceComputePins().shadeHits).toBeNull();
    },
  );

  it("are replaced whole by each call", () => {
    setSurfaceComputeSchedulePins({ fenceGroup: 3, siJointOff: true });

    setSurfaceComputeSchedulePins({ timestamps: false });

    expect(surfaceComputePins()).toMatchObject({
      fenceGroup: null,
      siJointOff: false,
      timestamps: false,
    });
  });
});

describe("the frame trace", () => {
  it("is off until a sink is set, and off again once it is removed", () => {
    const sink = (): void => {};
    expect(surfaceComputeTraceSink()).toBeNull();

    setSurfaceComputeTrace(sink);
    expect(surfaceComputeTraceSink()).toBe(sink);

    setSurfaceComputeTrace(null);
    expect(surfaceComputeTraceSink()).toBeNull();
  });
});
