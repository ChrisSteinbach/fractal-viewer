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
