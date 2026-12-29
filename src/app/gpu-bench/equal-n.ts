/**
 * The equal-N budget: how many fixed-size `accumulate` calls each backend
 * runs for a scenario's CPU-vs-GPU agreement comparison.
 *
 * The budget is counted in whole calls so N stays an exact multiple of the
 * GPU backend's chain count (see `EQUAL_N_CALL_ITERATIONS` in flame-runs.ts). The
 * default is {@link DEFAULT_EQUAL_N_CALLS}, the budget every threshold was
 * originally calibrated at. A scenario may run fewer calls only with its
 * noise floor re-measured at that budget: docs/gpu-agreement-ci.md,
 * "Per-scenario equal-N budgets".
 */
export const DEFAULT_EQUAL_N_CALLS = 3;

/** Resolve a scenario's call count. `override` is the page's measurement-
 * only `?equalNCalls=` parameter, which forces one budget on every scenario
 * so a noise floor can be measured at it. A malformed override THROWS
 * rather than silently measuring the wrong budget. */
export function resolveEqualNCalls(
  scenarioCalls: number | undefined,
  override: string | null,
): number {
  if (override !== null) {
    if (!/^[1-9]\d*$/.test(override.trim()))
      throw new Error(
        `bad equalNCalls ${JSON.stringify(override)}: expected a positive integer`,
      );
    return Number(override);
  }
  const calls = scenarioCalls ?? DEFAULT_EQUAL_N_CALLS;
  if (!Number.isInteger(calls) || calls < 1 || calls > DEFAULT_EQUAL_N_CALLS)
    throw new Error(
      `scenario equalNCalls ${String(calls)} must be an integer in 1..${String(DEFAULT_EQUAL_N_CALLS)}`,
    );
  return calls;
}

/** Parse the page's measurement-only `?seed=` parameter: absent keeps the
 * fixed CI seed; anything but a non-negative 32-bit integer throws. */
export function resolveSeed(param: string | null, fallback: number): number {
  if (param === null) return fallback;
  const seed = Number(param.trim());
  if (!/^\d+$/.test(param.trim()) || seed > 0xffffffff)
    throw new Error(
      `bad seed ${JSON.stringify(param)}: expected an unsigned 32-bit integer`,
    );
  return seed;
}
