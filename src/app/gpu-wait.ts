/**
 * Waiting for the GPU, without waiting for the browser as well.
 *
 * Firefox notices that a job is done or a buffer is mapped in only two ways:
 * by looking every 100 ms (Mozilla bug 1870699), or on the way when something
 * else is submitted. A program that hands over a job and waits for it always
 * waits for the 100 ms, however short the job. An empty submission every few
 * milliseconds makes Firefox look. Measured on an RX 7900 XTX with jobs that
 * Chrome reports after 3, 6 and 27 ms: 100 ms each before, and 9, 13 and 31
 * with this.
 *
 * Chrome looks by itself, and the empty submissions made a picture of long
 * jobs 4% slower there, so each device is asked once whether it needs them.
 */

/** How often to make the browser look, in ms. */
const LOOK_MS = 4;
/** After this many looks something is wrong, and more of them do not help. */
const LOOKS = 5000;
/** A browser that has not noticed an empty job after this many ms was not
 * looking. One that looks by itself takes 3. */
const NOTICE_MS = 25;

const asked = new WeakMap<GPUQueue, Promise<boolean>>();

async function overlooks(queue: GPUQueue): Promise<boolean> {
  // Until the queue is empty, and Firefox has only just looked.
  await queue.onSubmittedWorkDone();
  queue.submit([]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(true), NOTICE_MS);
  });
  const noticed = queue.onSubmittedWorkDone().then(() => false);
  try {
    return await Promise.race([noticed, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether this browser has to be made to look, so that every wait takes a few
 * milliseconds longer than its job. Asked of each queue once. */
export function gpuUnnoticed(queue: GPUQueue): Promise<boolean> {
  let answer = asked.get(queue);
  if (!answer) {
    // A device lost meanwhile fails whatever is being waited for.
    answer = overlooks(queue).catch(() => false);
    asked.set(queue, answer);
  }
  return answer;
}

/** Wait for `pending`: a buffer being mapped, or `onSubmittedWorkDone()`. */
export async function gpuDone<T>(
  queue: GPUQueue,
  pending: Promise<T>,
): Promise<T> {
  // It may fail while the browser is still being asked.
  pending.catch(() => undefined);
  if (!(await gpuUnnoticed(queue))) return pending;
  let looks = 0;
  const timer = setInterval(() => {
    if (++looks > LOOKS) clearInterval(timer);
    else queue.submit([]);
  }, LOOK_MS);
  try {
    return await pending;
  } finally {
    clearInterval(timer);
  }
}
