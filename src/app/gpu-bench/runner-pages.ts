/**
 * What one run of `scripts/gpu-flame-bench.mjs` visits, how long it waits there,
 * and what it makes of the results: apart from the script, so that it can be tested
 * without a browser.
 */

/** The pages of the comparison, `<name>.html` each. */
export type BenchPageName = "flame" | "glass" | "real-light" | "surface";

/** What the script was asked for, as far as it matters here. */
export interface BenchAsk {
  /** `--flame-only`, `--glass-only` and so on. */
  only: BenchPageName[];
  /** `--surface`: Surface too, which is otherwise left out. */
  surface: boolean;
  /** `--backend-smoke`, `--shard=` and `--scenarios=` are Flame's alone. */
  backendSmoke: boolean;
  shard?: string;
  scenarios?: string;
  /** One of the options with which Surface's section takes up to an hour. */
  surfaceHeavyLeg: boolean;
}

export function pagesToVisit(ask: BenchAsk): BenchPageName[] {
  const flameAlone = Boolean(ask.backendSmoke || ask.shard || ask.scenarios);
  const chosen = flameAlone ? [...ask.only, "flame" as const] : ask.only;
  if (new Set(chosen).size > 1 || (chosen.length > 0 && ask.surface))
    throw new Error(
      "--shard, --scenarios and --backend-smoke belong to Flame, and of the --…-only options a run takes one",
    );
  if (ask.backendSmoke && (ask.shard || ask.scenarios))
    throw new Error("--backend-smoke runs no scenarios");
  if (chosen.length > 0) return [chosen[0]];
  return [
    "flame",
    "glass",
    "real-light",
    ...(ask.surface ? ["surface" as const] : []),
  ];
}

/**
 * A HANG detector, not an agreement budget: for one scenario of a whole local
 * list, and for the checks of Glass and of Real light, which take about six and
 * two minutes on GitHub's software renderer.
 */
export const BENCH_TIMEOUT_MS = 20 * 60_000;

/**
 * The sharded (CI) flame run's whole-shard cap. Since the roster went to one
 * scenario per shard, this caps ONE scenario (plus, in shard 1 only, the
 * standalone ss=1 and adaptive-display checks), so it is still a hang
 * detector and not an agreement budget. Split off {@link BENCH_TIMEOUT_MS}
 * at 30 minutes because the 20 it inherited was being tripped by a HEALTHY
 * shard:
 * `tiling-multisystem-3d` runs its 50,331,648-iteration GPU equal-N pass at
 * about 54.5K iterations/s on SwiftShader (923 s on its own), and three of
 * its last five CI runs hit 20 minutes with the scenario already complete
 * and the standalone checks active; the passing ones measured 17m50s of page
 * work. Raised again from 30 to 45 when the same shard's page work drifted to
 * 12-29 minutes across five passing runs (2026-12-01/02) and three runs in a
 * row then tripped 30 seconds short of finishing, the GPU equal-N pass alone
 * taking 23 minutes (`docs/gpu-agreement-ci.md`). 45 carries the worst
 * measured page work (about 31 minutes) with about 14 minutes of margin and
 * stays under the workflow's 55-minute job guard with setup, so the script
 * still trips first and names the active phase.
 */
export const SHARD_BENCH_TIMEOUT_MS = 45 * 60_000;

/** Wait cap when a surface flag is present: the surface timing matrix (many
 * kernel configs, multi-pass marches, a per-config wall cap of its own) can
 * legitimately run far past the flame sweep's own wait. */
export const SURFACE_BENCH_TIMEOUT_MS = 30 * 60_000;

/** Wait cap when the shade A/B leg (or the 4D kernel-cost sweep) is requested
 * on top: its full-width BASELINE arms are the whole point of the comparison
 * and measured up to ~10-15 minutes EACH on Iris (two poses), on top of leg
 * B's own budget; a 30-minute ceiling measured a timeout mid-leg. */
export const SURFACE_SHADE_AB_TIMEOUT_MS = 60 * 60_000;

/** The cap for the backend smoke, which is small: anything longer is a hang. */
export const BACKEND_SMOKE_TIMEOUT_MS = 5 * 60_000;

/** How long a page may take. `perScenario` when that is the limit for each system
 * of Flame's list: a whole list has no other end than its last system. */
export function pageWait(
  page: BenchPageName,
  ask: BenchAsk,
): { timeoutMs: number; perScenario: boolean } {
  if (page === "surface")
    return {
      timeoutMs: ask.surfaceHeavyLeg
        ? SURFACE_SHADE_AB_TIMEOUT_MS
        : SURFACE_BENCH_TIMEOUT_MS,
      perScenario: false,
    };
  if (page !== "flame")
    return { timeoutMs: BENCH_TIMEOUT_MS, perScenario: false };
  if (ask.backendSmoke)
    return { timeoutMs: BACKEND_SMOKE_TIMEOUT_MS, perScenario: false };
  return ask.shard === undefined
    ? { timeoutMs: BENCH_TIMEOUT_MS, perScenario: true }
    : { timeoutMs: SHARD_BENCH_TIMEOUT_MS, perScenario: false };
}

/** `failed`: GPU and CPU disagree. `nothing`: they were not compared, or the device
 * was not to be trusted; that proves no fault, and it is no success either. */
export type Judgement = "passed" | "failed" | "nothing";

type Verdict = "pass" | "fail" | "skipped" | "device-unreliable";

/** What the pages publish, together. */
export interface BenchRunResults {
  agreement?: Verdict;
  backendSmoke?: { pass: boolean; scenarios: string[] };
  glass?: { pass: boolean } | { skipped: string };
  realLight?: { pass: boolean } | { skipped: string };
  surfaceDe?: { verdict: Verdict };
}

export function judgePage(
  page: BenchPageName,
  results: BenchRunResults,
  ask: BenchAsk,
): Judgement {
  if (page === "flame" && ask.backendSmoke) {
    const smoke = results.backendSmoke;
    return smoke?.pass && smoke.scenarios.length === 4 ? "passed" : "failed";
  }
  if (page === "flame") return judgeVerdict(results.agreement);
  if (page === "surface") return judgeVerdict(results.surfaceDe?.verdict);
  const check = page === "glass" ? results.glass : results.realLight;
  if (!check || "skipped" in check) return "nothing";
  return check.pass ? "passed" : "failed";
}

function judgeVerdict(verdict: Verdict | undefined): Judgement {
  if (verdict === "pass") return "passed";
  return verdict === "fail" ? "failed" : "nothing";
}

/** 1 when anything failed, else 2 when anything was not compared. */
export function exitCodeOf(judgements: readonly Judgement[]): 0 | 1 | 2 {
  if (judgements.includes("failed")) return 1;
  return judgements.every((judgement) => judgement === "passed") ? 0 : 2;
}
