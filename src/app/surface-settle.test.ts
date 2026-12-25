import { SURFACE_BLANK_HIT_FRACTION, SurfaceSettle } from "./surface-settle";

describe("the finished picture of a view at rest", () => {
  it("says so when the first one drew next to nothing", () => {
    const settle = new SurfaceSettle();
    const notice = vi.fn();
    settle.land(SURFACE_BLANK_HIT_FRACTION / 5, notice);
    expect(notice).toHaveBeenCalledTimes(1);
  });

  it("stays quiet about a thin object", () => {
    const settle = new SurfaceSettle();
    const notice = vi.fn();
    settle.land(0.05, notice);
    expect(notice).not.toHaveBeenCalled();
  });

  it("stays quiet where the picture cannot tell what it drew", () => {
    const settle = new SurfaceSettle();
    const notice = vi.fn();
    settle.land(null, notice);
    expect(settle.done).toBe(true);
    expect(notice).not.toHaveBeenCalled();
  });

  it("does not repeat itself for the same view", () => {
    const settle = new SurfaceSettle();
    const notice = vi.fn();
    settle.land(0, notice);
    settle.land(0, notice);
    expect(notice).toHaveBeenCalledTimes(1);
  });

  it("forgets the last view's picture and what its rays said", () => {
    const settle = new SurfaceSettle();
    settle.land(0.5, null);
    settle.due = true;
    settle.lightingVisibility = { exhausted: 3, invalid: 0 };
    settle.clear();
    expect({ ...settle }).toEqual({ ...new SurfaceSettle() });
  });
});
