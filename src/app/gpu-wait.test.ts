import { gpuDone, gpuUnnoticed } from "./gpu-wait";

/** A queue that is done with each job after `job` ms. It notices at once, or
 * like Firefox: every 100 ms, and whenever something is submitted. */
function fakeQueue(job: number, looksByItself: boolean) {
  let free = 0;
  let empty = 0;
  let waiting: { at: number; tell: () => void }[] = [];
  const look = (): void => {
    const done = waiting.filter(({ at }) => at <= performance.now());
    waiting = waiting.filter(({ at }) => at > performance.now());
    for (const { tell } of done) tell();
  };
  const timer = setInterval(look, looksByItself ? 1 : 100);
  const queue = {
    submit: (buffers: unknown[]) => {
      if (buffers.length > 0) free = Math.max(free, performance.now()) + job;
      else empty++;
      look();
    },
    onSubmittedWorkDone: () =>
      new Promise<void>((tell) => waiting.push({ at: free, tell })),
  };
  return {
    queue: queue as unknown as GPUQueue,
    empties: () => empty,
    stop: () => clearInterval(timer),
  };
}

/** How long ten jobs take, each handed over when the last one is done. */
async function tenJobs(queue: GPUQueue): Promise<number> {
  await gpuDone(queue, queue.onSubmittedWorkDone());
  const start = performance.now();
  for (let i = 0; i < 10; i++) {
    queue.submit([{} as GPUCommandBuffer]);
    await gpuDone(queue, queue.onSubmittedWorkDone());
  }
  return performance.now() - start;
}

describe("waiting for the GPU", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not wait for a browser that looks every 100 ms", async () => {
    const { queue, stop } = fakeQueue(20, false);
    const time = tenJobs(queue);
    await vi.advanceTimersByTimeAsync(2000);
    stop();
    expect(await time).toBeLessThan(10 * (20 + 5));
  });

  it("leaves a browser alone that looks by itself", async () => {
    const { queue, empties, stop } = fakeQueue(20, true);
    const time = tenJobs(queue);
    await vi.advanceTimersByTimeAsync(2000);
    stop();
    expect(await time).toBeLessThan(10 * (20 + 2));
    // The one it was asked with.
    expect(empties()).toBe(1);
  });

  it("tells the two browsers apart", async () => {
    const firefox = fakeQueue(20, false);
    const chrome = fakeQueue(20, true);
    const answers = Promise.all(
      [firefox, chrome].map(({ queue }) => gpuUnnoticed(queue)),
    );
    await vi.advanceTimersByTimeAsync(300);
    firefox.stop();
    chrome.stop();
    expect(await answers).toEqual([true, false]);
  });

  it("passes on a failure that comes before the browser has answered", async () => {
    const { queue, stop } = fakeQueue(20, false);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const lost = gpuDone(queue, Promise.reject(new Error("device lost")));
    const told = expect(lost).rejects.toThrow("device lost");
    await vi.advanceTimersByTimeAsync(300);
    await told;
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", unhandled);
    stop();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("passes a failure on and stops", async () => {
    const { queue, empties, stop } = fakeQueue(20, false);
    const first = gpuDone(queue, queue.onSubmittedWorkDone());
    await vi.advanceTimersByTimeAsync(300);
    await first;
    const lost = gpuDone(queue, Promise.reject(new Error("device lost")));
    await expect(lost).rejects.toThrow("device lost");
    const before = empties();
    await vi.advanceTimersByTimeAsync(300);
    stop();
    expect(empties()).toBe(before);
  });
});
