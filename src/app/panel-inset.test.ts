import { FrameGap } from "./app-clock";
import { PanelInset } from "./panel-inset";

function setUp({ open = true, reducedMotion = false } = {}) {
  const app = { covered: open ? 300 : 0, px: NaN };
  const inset = new PanelInset({
    covered: () => app.covered,
    gap: new FrameGap(0),
    reducedMotion: () => reducedMotion,
    show: (px) => {
      app.px = px;
    },
  });
  return { app, inset };
}

describe("the panel's inset", () => {
  it("is there from the first picture on", () => {
    expect(setUp().app.px).toBe(300);
    expect(setUp({ open: false }).app.px).toBe(0);
  });

  it("glides to the middle when the panel closes, and rests there", () => {
    const { app, inset } = setUp();
    app.covered = 0;
    inset.tick(16);
    expect(app.px).toBeGreaterThan(200);
    expect(app.px).toBeLessThan(300);
    expect(inset.px).toBe(app.px);

    for (let now = 32; now <= 1600; now += 16) inset.tick(now);

    expect(app.px).toBe(0);
    expect(inset.px).toBe(0);
  });

  it("glides as far in a second, however many frames that has", () => {
    const at = (gap: number) => {
      const { app, inset } = setUp();
      app.covered = 0;
      for (let now = gap; now <= 200; now += gap) inset.tick(now);
      return app.px;
    };
    expect(at(10)).toBeCloseTo(at(50), 6);
  });

  it("does not glide faster after a pause", () => {
    const { app, inset } = setUp();
    inset.tick(60_000);
    app.covered = 0;
    inset.tick(60_016);
    expect(app.px).toBeGreaterThan(200);
  });

  it("is there at once with less motion, and when asked", () => {
    const less = setUp({ reducedMotion: true });
    less.app.covered = 0;
    less.inset.tick(16);
    expect(less.app.px).toBe(0);

    const { app, inset } = setUp();
    app.covered = 0;
    inset.snap();
    expect(app.px).toBe(0);
  });
});
