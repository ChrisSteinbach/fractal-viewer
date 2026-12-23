import { JOB_TARGET_MS, JobPacer } from "./job-pacer";

/** Work through `total` units on a card where a job of n units takes
 * `cost(n, i)` ms, i counting the jobs. */
function drive(
  total: number,
  cost: (n: number, i: number) => number,
  pacer = new JobPacer(),
): { ms: number; times: number[]; sizes: number[] } {
  const times: number[] = [];
  const sizes: number[] = [];
  for (let done = 0; done < total && times.length < 5000;) {
    const size = pacer.size("work");
    const n = Math.min(total - done, size);
    const ms = cost(n, times.length);
    if (n === size || n === total) pacer.took("work", n, ms);
    times.push(ms);
    sizes.push(n);
    done += n;
  }
  return { ms: times.reduce((a, b) => a + b, 0), times, sizes };
}

/** Repeatable numbers between 0 and 1. */
function numbers(seed = 1): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe("JobPacer", () => {
  it("starts with a single unit, whatever that costs", () => {
    expect(new JobPacer().size("anything")).toBe(1);
  });

  it("gives cheap work to the card in a handful of jobs", () => {
    const { times } = drive(12000, (n) => 1.5 + 0.004 * n);
    expect(times.length).toBeLessThan(12);
  });

  it("keeps jobs near the target where their time follows their size", () => {
    const { times } = drive(12000, (n) => 1.5 + 0.12 * n);
    expect(Math.max(...times)).toBeLessThan(1.5 * JOB_TARGET_MS);
    expect(times.length).toBeLessThan((3 * 12000 * 0.12) / JOB_TARGET_MS);
  });

  it("fills a wide card although a single unit is already slow", () => {
    // 96 units run side by side and each takes 60 ms: one at a time would be
    // two minutes, side by side it is a second and a quarter.
    const { ms, times } = drive(2000, (n) => Math.max(60, (60 * n) / 96));
    expect(ms).toBeLessThan(2500);
    expect(times.filter((t) => t > 100).length).toBeLessThan(3);
  });

  it("does not grow jobs that take twice as long at twice the size", () => {
    const { sizes, times } = drive(400, (n) => 50 * n);
    expect(Math.max(...sizes)).toBe(2);
    expect(times.filter((t) => t > 60).length).toBeLessThan(20);
  });

  it("keeps working in fair-sized jobs while other programs use the card", () => {
    const wait = numbers(7);
    const { ms } = drive(2000, (n) => 1 + 0.5 * n + 60 * wait());
    // Alone it takes about a second, and a job a unit would take a minute.
    expect(ms).toBeLessThan(8000);
  });

  it("goes back to full jobs once the card is its own again", () => {
    const { sizes } = drive(
      12000,
      (n, i) => 1 + 0.5 * n + (i > 20 && i < 60 ? 50 : 0),
    );
    expect(sizes.at(-2)).toBeGreaterThanOrEqual(32);
  });

  it("settles for longer jobs only as far as they get more done", () => {
    // Every unit takes 2 to 40 ms, so a job lasts as long as its worst.
    const unit = numbers(3);
    const { times } = drive(6000, (n) => {
      let worst = 0;
      for (let i = 0; i < n; i++) worst = Math.max(worst, 2 + 38 * unit() ** 6);
      return worst + n * 0.02;
    });
    expect(times.length).toBeLessThan(400);
    expect(Math.max(...times)).toBeLessThan(100);
  });

  it("starts small again when told that the work ahead may cost more", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.001 * n, pacer);
    pacer.hold("work", 220);
    expect(pacer.size("work")).toBe(128);
  });

  it("keeps its size when held to more than it uses", () => {
    const pacer = new JobPacer();
    pacer.hold("work", 5000);
    expect(pacer.size("work")).toBe(1);
  });

  it("halves a long job of which nothing else is known", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.01 * n, pacer);
    pacer.goOn("work", 1, 8);
    const size = pacer.size("work");
    pacer.took("work", size, 90);
    expect(pacer.size("work")).toBe(size / 2);
  });

  it("goes on halving until a smaller job has shown that it helps no more", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.01 * n, pacer);
    pacer.goOn("work", 1, 8);
    const size = pacer.size("work");
    pacer.took("work", size, 75);
    pacer.took("work", size / 2, 57);
    expect(pacer.size("work")).toBe(size / 4);
  });

  it("does not shorten round after round what no smaller job shortened", () => {
    const pacer = new JobPacer();
    drive(100000, () => 70, pacer);
    const size = pacer.size("work");
    for (let round = 0; round < 10; round++) {
      pacer.goOn("work", 1, 1);
      pacer.took("work", pacer.size("work"), 70);
    }
    expect(pacer.size("work")).toBeGreaterThanOrEqual(size);
  });

  it("comes down when all there is to do takes long in one job", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.001 * n, pacer);
    pacer.took("work", 3000, 90);
    expect(pacer.size("work")).toBeLessThan(3000);
  });

  it("carries a size over to units that hold more work", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.01 * n, pacer);
    const before = pacer.size("work");
    pacer.goOn("work", 1, 4, "later");
    expect(pacer.size("later")).toBe(before / 4);
    expect(pacer.size("work")).toBe(before);
  });

  it("starts a kind that has not run yet at what one like it allows", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.01 * n, pacer);
    const known = pacer.size("work");
    pacer.like("finer", "work", 16);
    expect(pacer.size("finer")).toBe(known / 16);

    // From here on it goes by its own jobs, whatever the other's do.
    pacer.took("finer", known / 16, 2);
    const own = pacer.size("finer");
    pacer.like("finer", "work", 1);
    expect(pacer.size("finer")).toBe(own);
  });

  it("starts from nothing when what it is said to be like has not run", () => {
    const pacer = new JobPacer();
    pacer.like("finer", "work", 16);
    expect(pacer.size("finer")).toBe(1);
  });

  it("tells what a job will take from the nearest size that ran", () => {
    const pacer = new JobPacer();
    expect(pacer.expects("work", 1)).toBeNull();
    pacer.took("work", 16, 8);
    pacer.took("work", 64, 20);

    expect(pacer.expects("work", 16)).toBe(8);
    // Its slowest part may be in a smaller job as well.
    expect(pacer.expects("work", 2)).toBe(8);
    expect(pacer.expects("work", 128)).toBe(40);
    // Nothing says what far more work takes.
    expect(pacer.expects("work", 1000)).toBeNull();
    expect(pacer.expects("other", 16)).toBeNull();
  });

  it("knows each kind of work by itself", () => {
    const pacer = new JobPacer();
    drive(100000, (n) => 0.001 * n, pacer);
    expect(pacer.size("other")).toBe(1);
  });
});
