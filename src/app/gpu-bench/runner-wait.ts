/**
 * The runner's wait for a page of the comparison to finish, kept outside its `.mjs`
 * entry point so that it can be tested without launching Chrome. How long it may
 * take is `runner-pages.ts`'s.
 *
 * Flame's page publishes one result after each whole scenario. For a whole local
 * list each of them proves that the page is still getting on, and sets the same
 * deadline anew. Everywhere else the deadline is for the page as a whole.
 */

export interface BenchWaitState {
  done: boolean;
  error: string | null;
  completedScenarios: string[];
  active: string | null;
  activity: string | null;
  url?: string;
}

export interface BenchWaitPage {
  waitForFunction(
    predicate: (arg: {
      previousCompleted: number;
      resetOnScenarioCompletion: boolean;
      expectedUrl?: string;
    }) => boolean,
    arg: {
      previousCompleted: number;
      resetOnScenarioCompletion: boolean;
      expectedUrl?: string;
    },
    options: { timeout: number; polling: number },
  ): Promise<unknown>;
  evaluate<T>(pageFunction: () => T): Promise<T>;
}

export interface BenchWaitOptions {
  timeoutMs: number;
  resetOnScenarioCompletion: boolean;
  expectedUrl?: string;
  onScenarioCompleted?: (state: BenchWaitState) => void;
}

async function readBenchWaitState(
  page: BenchWaitPage,
): Promise<BenchWaitState> {
  return page.evaluate(() => ({
    done: window.__BENCH_DONE__ === true,
    error: window.__BENCH_ERROR__ ?? null,
    completedScenarios:
      window.__BENCH_RESULTS__?.scenarios?.map((scenario) => scenario.name) ??
      [],
    active: window.__BENCH_ACTIVE__ ?? null,
    activity:
      document.getElementById("activityLabel")?.textContent?.trim() || null,
    url: location.href,
  }));
}

function timeoutMessage(
  timeoutMs: number,
  resetOnScenarioCompletion: boolean,
  state: BenchWaitState | null,
): string {
  const wait = resetOnScenarioCompletion
    ? `no scenario completed within ${String(timeoutMs)}ms`
    : `benchmark did not finish within ${String(timeoutMs)}ms`;
  if (!state) return wait;

  const active = state.active ? `; active=${state.active}` : "";
  const activity = state.activity ? `; activity=${state.activity}` : "";
  const completed = `; completed=${String(state.completedScenarios.length)}`;
  return `${wait}${active}${activity}${completed}`;
}

/**
 * Wait until the page finishes or reports a fatal error. When requested, a
 * completed flame scenario re-arms `timeoutMs`; total healthy sweep time may
 * therefore exceed the deadline, while one stuck scenario still fails within
 * the same interval and the error names the page's active scenario/phase.
 */
export async function waitForBenchCompletion(
  page: BenchWaitPage,
  options: BenchWaitOptions,
): Promise<BenchWaitState> {
  let previousCompleted = 0;

  for (;;) {
    try {
      await page.waitForFunction(
        ({
          previousCompleted: completedBeforeWait,
          resetOnScenarioCompletion,
          expectedUrl,
        }) =>
          (expectedUrl !== undefined && location.href !== expectedUrl) ||
          window.__BENCH_DONE__ === true ||
          window.__BENCH_ERROR__ !== undefined ||
          (resetOnScenarioCompletion &&
            (window.__BENCH_RESULTS__?.scenarios?.length ?? 0) >
              completedBeforeWait),
        {
          previousCompleted,
          resetOnScenarioCompletion: options.resetOnScenarioCompletion,
          expectedUrl: options.expectedUrl,
        },
        { timeout: options.timeoutMs, polling: 250 },
      );
    } catch (cause) {
      // A closed/crashed browser rejects immediately. Calling that a stall
      // falsely reports that the entire deadline elapsed and hides the useful
      // transport error behind a timeout message.
      if (!(cause instanceof Error) || cause.name !== "TimeoutError") {
        throw cause;
      }
      let state: BenchWaitState | null = null;
      try {
        state = await readBenchWaitState(page);
      } catch {
        // The page/browser may itself have disappeared. Preserve the original
        // wait failure and report the deadline even without page context.
      }
      throw new Error(
        timeoutMessage(
          options.timeoutMs,
          options.resetOnScenarioCompletion,
          state,
        ),
        { cause },
      );
    }

    const state = await readBenchWaitState(page);
    if (
      options.expectedUrl !== undefined &&
      state.url !== options.expectedUrl
    ) {
      throw new Error(
        `benchmark navigated away to ${state.url ?? "unknown URL"}`,
      );
    }
    if (state.done || state.error !== null) return state;

    if (
      !options.resetOnScenarioCompletion ||
      state.completedScenarios.length <= previousCompleted
    ) {
      throw new Error(
        "benchmark wait woke without completion, error, or scenario progress",
      );
    }

    previousCompleted = state.completedScenarios.length;
    options.onScenarioCompleted?.(state);
  }
}
