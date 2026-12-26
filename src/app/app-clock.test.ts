import { AppClock } from "./app-clock";

afterEach(() => vi.restoreAllMocks());

describe("AppClock", () => {
  it("runs in real time", () => {
    const real = vi.spyOn(performance, "now").mockReturnValue(1000);
    // On its own, as it is handed around.
    const { now } = new AppClock();
    expect(now()).toBe(1000);
    real.mockReturnValue(1500);
    expect(now()).toBe(1500);
  });

  it("stands still at a clip's frame, however long that takes to draw", () => {
    const real = vi.spyOn(performance, "now").mockReturnValue(1000);
    const clock = new AppClock();

    clock.standAt(1033);
    real.mockReturnValue(9000);
    expect(clock.now()).toBe(1033);
    clock.standAt(1066);
    expect(clock.now()).toBe(1066);
    clock.release();

    expect(clock.now()).toBe(9000);
  });

  it("can stand at the very beginning", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const clock = new AppClock();
    clock.standAt(0);
    expect(clock.now()).toBe(0);
  });
});

describe("the gap between frames", () => {
  it("is a tenth of a second at most, so nothing jumps after a pause", () => {
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const gap = new AppClock().gap();
    expect(gap.next(1020)).toBeCloseTo(0.02);
    expect(gap.next(1050)).toBeCloseTo(0.03);
    expect(gap.next(61050)).toBe(0.1);
    expect(gap.next(61060)).toBeCloseTo(0.01);
  });

  it("does not see the time jump when a clip begins or ends", () => {
    const real = vi.spyOn(performance, "now").mockReturnValue(1000);
    const clock = new AppClock();
    const gap = clock.gap();

    clock.standAt(1060);
    expect(gap.next(1060)).toBe(0);
    clock.standAt(1093);
    expect(gap.next(1093)).toBeCloseTo(0.033);
    // The clip was made faster than it plays: real time is behind it.
    clock.standAt(9000);
    gap.next(9000);
    real.mockReturnValue(4000);
    clock.release();

    expect(gap.next(4016)).toBeCloseTo(0.016);
  });
});
