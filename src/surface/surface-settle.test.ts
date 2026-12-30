import { SURFACE_BLANK_HIT_FRACTION, SurfaceSettle } from "./surface-settle";

describe("the finished picture of a view at rest", () => {
  it("says so when the first one drew next to nothing", () => {
    const onEmpty = vi.fn();
    new SurfaceSettle(onEmpty).land(SURFACE_BLANK_HIT_FRACTION / 5);
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  it("stays quiet about a thin object", () => {
    const onEmpty = vi.fn();
    new SurfaceSettle(onEmpty).land(0.05);
    expect(onEmpty).not.toHaveBeenCalled();
  });

  it("stays quiet where the picture cannot tell what it drew", () => {
    const onEmpty = vi.fn();
    const settle = new SurfaceSettle(onEmpty);
    settle.land(null);
    expect(settle.done).toBe(true);
    expect(onEmpty).not.toHaveBeenCalled();
  });

  it("does not repeat itself for the same view", () => {
    const onEmpty = vi.fn();
    const settle = new SurfaceSettle(onEmpty);
    settle.land(0);
    settle.land(0);
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  it("forgets the last view's picture and what its rays said", () => {
    const onEmpty = vi.fn();
    const settle = new SurfaceSettle(onEmpty);
    settle.land(0.5);
    settle.due = true;
    settle.lightingVisibility = { exhausted: 3, invalid: 0 };
    settle.clear();
    expect({ ...settle }).toEqual({ ...new SurfaceSettle(onEmpty) });
  });
});
