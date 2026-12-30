import { RealLightJobs } from "./real-light-jobs";

/** A device whose jobs are all told of together after 40 ms, and whose own
 * clock says that they took 1 and 3 ms. */
function batching(): GPUDevice {
  const done = (): Promise<undefined> =>
    new Promise((resolve) => setTimeout(() => resolve(undefined), 40));
  const pass = {
    setPipeline: () => undefined,
    setBindGroup: () => undefined,
    dispatchWorkgroups: () => undefined,
    end: () => undefined,
  };
  return {
    features: new Set(["timestamp-query"]),
    createQuerySet: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      finish: () => ({}),
    }),
    queue: { submit: () => undefined, onSubmittedWorkDone: done },
  } as unknown as GPUDevice;
}

/** A device that takes its jobs one after another by a clock of its own, and
 * how many it was given of a kind that takes `ms` for so many units. */
function steady(ms: (units: number) => number): {
  device: GPUDevice;
  run: (first: number, count: number) => void;
  given: () => number;
} {
  let now = 0;
  let free = 0;
  let given = 0;
  let units = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const ends: { at: number; resolve: (value: undefined) => void }[] = [];
  const next = (): void => {
    const end = ends.shift();
    if (!end) return;
    now = Math.max(now, end.at);
    end.resolve(undefined);
    setTimeout(next);
  };
  const done = (): Promise<undefined> =>
    new Promise((resolve) => {
      free = Math.max(free, now) + (units > 0 ? ms(units) : 0);
      units = 0;
      ends.push({ at: free, resolve });
      if (ends.length === 1) setTimeout(next);
    });
  return {
    device: {
      queue: { submit: () => undefined, onSubmittedWorkDone: done },
    } as unknown as GPUDevice,
    run: (_, count) => {
      units = count;
      given++;
    },
    given: () => given,
  };
}

describe("the sizes of a picture's jobs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("grow while one quick job is told of right after another", async () => {
    const { device, run, given } = steady((units) => 0.2 + units / 50_000);
    const jobs = new RealLightJobs(device);
    jobs.begin(() => true);
    await jobs.paced("bake", 1000, run);
    await jobs.finishJobs();
    expect(given()).toBeLessThan(30);
  });
});

describe("the times of a picture's jobs", () => {
  it("are the graphics card's own where the browser tells them", async () => {
    const jobs = new RealLightJobs(batching());
    jobs.begin(() => true);
    const nothing = {} as never;
    for (const kind of ["view", "fill"])
      await jobs.hand(
        { kind, cost: kind, first: 0, count: 1, pacer: null },
        () => jobs.submit(nothing, nothing, nothing, 1),
      );
    await jobs.finishJobs();
    expect(jobs.spent(["view", "fill"])).toBeGreaterThan(30);

    const at = [5, 6, 6, 9].map((ms) => BigInt(ms * 1e6));
    jobs.timed(new BigUint64Array(at));
    expect(jobs.spent(["view"])).toBe(1);
    expect(jobs.spent(["fill"])).toBe(3);
    expect(jobs.timings.worstJob).toBe("fill");
  });

  it("stay as they were when that clock stands still", async () => {
    const jobs = new RealLightJobs(batching());
    jobs.begin(() => true);
    const nothing = {} as never;
    await jobs.hand(
      { kind: "view", cost: "view", first: 0, count: 1, pacer: null },
      () => jobs.submit(nothing, nothing, nothing, 1),
    );
    await jobs.finishJobs();
    const before = jobs.spent(["view"]);

    jobs.timed(new BigUint64Array([7n, 7n]));
    expect(jobs.spent(["view"])).toBe(before);
  });
});
