import { LegDip } from "./leg-dip";

describe("LegDip", () => {
  it("shows the departure's still, opaque, at the leg's launch", () => {
    const dip = new LegDip(1000, 2000);

    expect(dip.veil(1000)).toEqual({ still: 1, alpha: 1 });
  });

  it("fades the still to the backdrop over the first half of the leg", () => {
    const dip = new LegDip(1000, 2000);

    expect(dip.veil(1500)).toEqual({ still: 0.5, alpha: 1 });
    expect(dip.veil(2000)).toEqual({ still: 0, alpha: 1 });
  });

  it("eases the fade out rather than running it linearly", () => {
    const dip = new LegDip(0, 2000);

    expect(dip.veil(250).still).toBeCloseTo(1 - 0.15625, 12);
  });

  it("holds the backdrop while the arrival is not ready, however long", () => {
    const dip = new LegDip(0, 2000);

    expect(dip.veil(60_000)).toEqual({ still: 0, alpha: 1 });
    expect(dip.done(60_000)).toBe(false);
    expect(dip.endMs()).toBeNull();
  });

  it("fades in right after the fade out when the arrival was ready early", () => {
    const dip = new LegDip(0, 2000);
    dip.markReady(100);

    expect(dip.fadeInMs()).toBe(1000);
    expect(dip.veil(1500)).toEqual({ still: 0, alpha: 0.5 });
    expect(dip.endMs()).toBe(2000);
  });

  it("starts the fade in when a late arrival becomes ready", () => {
    const dip = new LegDip(0, 2000);
    dip.markReady(4000);

    expect(dip.veil(3999)).toEqual({ still: 0, alpha: 1 });
    expect(dip.veil(4500)).toEqual({ still: 0, alpha: 0.5 });
    expect(dip.endMs()).toBe(5000);
  });

  it("keeps the first ready signal", () => {
    const dip = new LegDip(0, 2000);
    dip.markReady(1200);
    dip.markReady(3000);

    expect(dip.fadeInMs()).toBe(1200);
  });

  it("is done, with the veil gone, once the fade in ends", () => {
    const dip = new LegDip(0, 2000);
    dip.markReady(0);

    expect(dip.done(1999)).toBe(false);
    expect(dip.done(2000)).toBe(true);
    expect(dip.veil(2000)).toEqual({ still: 0, alpha: 0 });
  });

  it("cuts through the backdrop when the leg has no morph time", () => {
    const dip = new LegDip(500, 0);

    expect(dip.veil(500)).toEqual({ still: 0, alpha: 1 });
    dip.markReady(800);
    expect(dip.veil(800)).toEqual({ still: 0, alpha: 0 });
    expect(dip.done(800)).toBe(true);
  });
});
