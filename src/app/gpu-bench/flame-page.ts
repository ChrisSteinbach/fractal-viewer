/**
 * Flame's page: every system of the roster, GPU against CPU, then the ss=1
 * downsample and the adaptive density estimate, which need no system of their own.
 *
 * It may be asked for some scenarios (`?scenarios=a,b`), for one share of them
 * (`?shard=3/63`), or only whether the four programs work at all
 * (`?backendSmoke=1`).
 */
import {
  runAdaptiveDisplayCheck,
  runSs1DisplayDownsampleCheck,
} from "./flame-display";
import { BACKEND_SMOKE, SEED } from "./flame-engines";
import { computeAgreement } from "./flame-results";
import type { FlameResults } from "./flame-results";
import { buildScenarioDom, runBackendSmoke, runScenario } from "./flame-runs";
import type { ScenarioDom } from "./flame-runs";
import { SCENARIOS } from "./flame-scenarios";
import type { ScenarioDef } from "./flame-scenarios";
import { openPage, requireElement, runPage } from "./page";
import { applyScenarioShard, shardOwnsStandaloneChecks } from "./shard";

/** An unknown name is an error: the run would look as if it had compared it. The
 * shard is taken of what the names leave, so that one share of a hand-picked list
 * can be repeated here. */
function chosenScenarios(params: URLSearchParams): ScenarioDef[] {
  if (BACKEND_SMOKE) return [];
  const asked = params.get("scenarios");
  if (!asked) return applyScenarioShard(SCENARIOS, params.get("shard"));
  const names = asked
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  if (names.some((name) => !SCENARIOS.some((def) => def.name === name)))
    throw new Error("Unknown scenario name; refusing partial coverage");
  return applyScenarioShard(
    SCENARIOS.filter((def) => names.includes(def.name)),
    params.get("shard"),
  );
}

await runPage(async (params) => {
  const duration = requireElement<HTMLInputElement>("durationInput");
  duration.value = params.get("duration") || duration.value;
  const container = requireElement<HTMLElement>("scenarios");
  const rows = chosenScenarios(params).map((def) => ({
    def,
    dom: buildScenarioDom(def, container),
  }));

  const { results, show, activity, addRun } = await openPage<FlameResults>({
    seed: SEED,
    scenarios: [],
    ss1DisplayDownsample: { skipped: "not yet run" },
    adaptiveDisplay: {
      d3: { skipped: "not yet run" },
      d4: { skipped: "not yet run" },
    },
    agreement: "skipped",
  });
  const update = (): void => {
    results.agreement = computeAgreement(
      results.scenarios,
      results.ss1DisplayDownsample,
      results.adaptiveDisplay,
    );
    show();
  };

  const compare = async (def: ScenarioDef, dom: ScenarioDom): Promise<void> => {
    window.__BENCH_ACTIVE__ = def.name;
    const seconds = Number(duration.value);
    const result = await runScenario(
      def,
      dom,
      seconds > 0 ? seconds : 4,
      activity,
    );
    const earlier = results.scenarios.findIndex((r) => r.name === def.name);
    if (earlier >= 0) results.scenarios[earlier] = result;
    else results.scenarios.push(result);
    update();
  };

  if (BACKEND_SMOKE)
    return addRun("Run the four programs", async () => {
      results.backendSmoke = await runBackendSmoke();
      show();
    });

  const runAll = addRun("Run all", async () => {
    for (const { def, dom } of rows) await compare(def, dom);
    // Once in a whole comparison, whichever scenarios it is cut into: in every
    // shard they would cost minutes each and certify nothing new.
    if (shardOwnsStandaloneChecks(params.get("shard"))) {
      window.__BENCH_ACTIVE__ = "ss1-display-downsample";
      activity.setState("gpu", "GPU ss=1 check…");
      results.ss1DisplayDownsample = await runSs1DisplayDownsampleCheck();
      window.__BENCH_ACTIVE__ = "adaptive-display";
      activity.setState("gpu", "GPU adaptive check…");
      results.adaptiveDisplay = await runAdaptiveDisplayCheck();
    } else {
      const delegated = { delegated: "run by shard 1" };
      results.ss1DisplayDownsample = delegated;
      results.adaptiveDisplay = { d3: delegated, d4: delegated };
    }
    activity.setState("idle", "Done");
    update();
  });
  for (const { def, dom } of rows)
    addRun(`Run ${def.name}`, () => compare(def, dom));
  return runAll;
});
