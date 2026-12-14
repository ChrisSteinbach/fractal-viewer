import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import { DEFAULT_WAIT_BUDGET_MS } from "./gpu-ci-swept.mjs";

type Step = {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
};

// These spawn the REAL planner against this checkout, which walks the whole
// dependency closure: ~4.6s locally, against vitest's 5s default. It is the
// analysis actually happening that costs it -- the run it replaced bailed in
// 0.5s on an unresolvable import and selected a full sweep every time.
const PLANNER_TIMEOUT_MS = 60_000;

function workflow(name: string) {
  return parse(
    readFileSync(
      new URL(`../.github/workflows/${name}.yml`, import.meta.url),
      "utf8",
    ),
  ) as Record<string, any>;
}

describe("GPU workflow gates", () => {
  const gpu = workflow("gpu-agreement");
  const gate = gpu.jobs["gpu-agreement"].steps[0].run;
  it.each([
    ["success", "false", "skipped", "skipped", true],
    ["success", "true", "success", "success", true],
    ["failure", "false", "skipped", "skipped", false],
    ["cancelled", "true", "success", "success", false],
    ["success", "true", "skipped", "skipped", false],
    ["success", "true", "failure", "skipped", false],
    ["success", "true", "success", "failure", false],
    ["success", "true", "success", "cancelled", false],
    ["success", "", "skipped", "skipped", false],
    ["success", "false", "success", "success", false],
  ])(
    "aggregate select=%s full=%s smoke=%s agreement=%s passes=%s",
    (SELECT, FULL, SMOKE, AGREEMENT, pass) => {
      const run = () =>
        execFileSync("bash", ["-e", "-c", gate], {
          env: {
            SELECT: String(SELECT),
            FULL: String(FULL),
            SMOKE: String(SMOKE),
            AGREEMENT: String(AGREEMENT),
          },
          stdio: "pipe",
        });
      if (pass) expect(run).not.toThrow();
      else expect(run).toThrow();
    },
  );
  it("always reports the aggregate, including failed or skipped dependencies", () => {
    expect(gpu.jobs["gpu-agreement"].if).toBe("always()");
    expect(gpu.jobs["gpu-agreement"].needs).toEqual([
      "select",
      "backend-smoke",
      "agreement",
    ]);
    expect(gpu.on.pull_request).toBeNull();
    expect(gpu.on.push["paths-ignore"]).toBeUndefined();
  });
  it("retains manual, nightly and reusable full sweeps", () => {
    expect(gpu.on).toHaveProperty("workflow_dispatch");
    expect(gpu.on).toHaveProperty("workflow_call");
    expect(gpu.on.schedule).toEqual([{ cron: "17 3 * * *" }]);
  });
  it("makes deployment depend on the same full agreement workflow", () => {
    const deploy = workflow("deploy");
    expect(deploy.on).toEqual({ workflow_dispatch: null });
    expect(deploy.jobs.deploy.needs).toEqual(["preflight", "gpu-full"]);
    expect(deploy.jobs["gpu-full"].uses).toBe(
      "./.github/workflows/gpu-agreement.yml",
    );
    expect(deploy.jobs["gpu-full"].needs).toBe("preflight");
    const steps = deploy.jobs.preflight.steps as Step[];
    expect(steps.map((step) => step.name)).toContain(
      "Require green CI for this commit",
    );
    expect(deploy.jobs.preflight.if).toBeUndefined();
    // The one thing deploy tells the sweep: what may make it skip is the
    // distance from the last full sweep, never one push's own diff.
    expect(deploy.jobs["gpu-full"].with).toEqual({ "since-swept": true });
    expect(deploy.jobs["verify-live"].needs).toBe("deploy");
  });
  it("asks the TREE question in the deploy preflight, not the exact-SHA one", () => {
    // The chain that collapses three sweeps into one: the PR head sweeps, the
    // push-to-main run skips because the rebased tip shares its tree, and
    // deploy skips for the same reason. The exact-SHA question would break the
    // last link — main's tip then carries a green aggregate with a SKIPPED
    // backend-smoke, which reads (correctly) as "not swept".
    const swept = (workflow("deploy").jobs.preflight.steps as Step[]).find(
      (step) => step.id === "swept",
    );
    expect(swept?.run).toContain("--tree");
    // The lint/build/test/smoke gate stays exact-commit: cheap, and its
    // early post-rebase refusal is deliberate.
    const ci = (workflow("deploy").jobs.preflight.steps as Step[]).find(
      (step) => step.name === "Require green CI for this commit",
    );
    expect(ci?.run).not.toContain("--tree");
  });

  it("lets a push to main reuse a sweep already green on the same tree", () => {
    const select = gpu.jobs.select;
    const steps = select.steps as Step[];
    const swept = steps.find((step) => step.id === "swept");
    expect(swept?.run).toContain("scripts/gpu-ci-swept.mjs");
    expect(swept?.run).toContain("--tree");
    // Push only. A PR's own sweep is the result being established; schedule
    // and workflow_dispatch force full on purpose and carry the environment
    // liveness signal; a workflow_call reports the CALLER's event name, so
    // deploy's reusable call is excluded by the same condition.
    expect((swept as Record<string, unknown>).if).toBe(
      "github.event_name == 'push'",
    );
    expect(swept?.env?.GH_TOKEN).toBe("${{ github.token }}");
    // Ordering: the plan step must be able to read the swept step's outputs.
    expect(steps.indexOf(swept!)).toBeLessThan(
      steps.findIndex((step) => step.id === "plan"),
    );
  });

  it("waits for a twin's in-flight sweep instead of duplicating it", () => {
    // Reuse otherwise depends on a human merging AFTER a ~33-minute sweep
    // that no rule makes them wait for — gpu-agreement is not a required
    // check — which is why the first real merge after tree keying reused
    // nothing. The push run now waits for an eligible in-flight twin: one
    // idle runner against 36 shard jobs of ~8 minutes each.
    const swept = (gpu.jobs.select.steps as Step[]).find(
      (step) => step.id === "swept",
    );
    expect(swept?.run).toContain("--wait");
    // The job must outlive the wait budget, or expiry becomes a killed job
    // reddening the aggregate rather than the script's own reported sweep.
    expect(gpu.jobs.select["timeout-minutes"] * 60_000).toBeGreaterThan(
      DEFAULT_WAIT_BUDGET_MS,
    );
  });

  it("refuses the wait in deploy's preflight, which holds the pages group", () => {
    // A dispatch is manual and re-dispatchable, its preflight is
    // timeout-minutes: 2, and a deploy parked for half an hour holds the
    // `pages` concurrency group that cancel-in-progress: false already makes
    // precious — the rollback flow would queue behind it.
    const preflight = workflow("deploy").jobs.preflight;
    const swept = (preflight.steps as Step[]).find(
      (step) => step.id === "swept",
    );
    expect(swept?.run).toContain("--tree");
    expect(swept?.run).not.toContain("--wait");
    expect(preflight["timeout-minutes"]).toBe(2);
  });

  it("routes the reuse through the plan so full=false stays the one signal", () => {
    // The GPU jobs and the stable aggregate both key off `full`; a second
    // skip condition beside it would let them disagree. The plan also records
    // the reuse in gpu-ci-plan.json's reasons, which is still uploaded.
    const plan = (gpu.jobs.select.steps as Step[]).find(
      (step) => step.id === "plan",
    );
    expect(plan?.run).toContain("--swept=$SWEPT_SHA");
    expect(plan?.env?.SWEPT).toBe("${{ steps.swept.outputs.swept }}");
    expect(plan?.env?.SWEPT_SHA).toBe("${{ steps.swept.outputs.swept_sha }}");
    // Built in shell from env, never interpolated into the command line.
    expect(plan?.run).not.toContain("${{ steps.swept.outputs.swept_sha }}\n");
    expect(gpu.jobs["backend-smoke"].if).toBe(
      "needs.select.outputs.full == 'true'",
    );
    expect(gpu.jobs.agreement.if).toBe("needs.select.outputs.full == 'true'");
    const artifact = (gpu.jobs.select.steps as Step[]).at(-1);
    expect(artifact?.uses).toContain("actions/upload-artifact@");
  });

  it(
    "records the reuse in the plan's reasons and skips both GPU jobs",
    () => {
      // Run the real planner with the real flag against this checkout, so the
      // artifact's shape is asserted rather than described.
      const twin = "d721cc766028735ab7cd28f85646327d755b5ba3";
      const out = execFileSync(
        "node",
        [
          "scripts/gpu-ci-plan.mjs",
          "--base=HEAD~1",
          "--head=HEAD",
          `--swept=${twin}`,
        ],
        { cwd: new URL("..", import.meta.url), encoding: "utf8" },
      );
      const plan = JSON.parse(out);
      expect(plan.full).toBe(false);
      expect(plan.matrix.include).toEqual([]);
      expect(plan.reasons[0]).toContain(twin);
      expect(plan.reasons[0]).toMatch(/tree is identical/);
      // Structural too, so a reader need not parse a sentence to ask "reuse?".
      expect(plan.swept).toBe(twin);
    },
    PLANNER_TIMEOUT_MS,
  );

  it(
    "headlines a reuse as a reuse, never as proved independence",
    () => {
      // Both outcomes end in no GPU jobs, and they are NOT the same claim: a
      // reuse says this content already passed, independence says it was never
      // touched. Borrowing independence's headline would misreport the one
      // distinction this whole gate turns on.
      const summary = new URL(
        "../gpu-ci-plan-summary.test.md",
        import.meta.url,
      );
      const headline = (args: string[]) => {
        rmSync(summary, { force: true });
        execFileSync("node", ["scripts/gpu-ci-plan.mjs", ...args], {
          cwd: new URL("..", import.meta.url),
          encoding: "utf8",
          env: { ...process.env, GITHUB_STEP_SUMMARY: fileURLToPath(summary) },
        });
        const first = readFileSync(summary, "utf8").split("\n")[0];
        rmSync(summary, { force: true });
        return first;
      };
      expect(
        headline(["--base=HEAD~1", "--head=HEAD", "--swept=" + "a".repeat(40)]),
      ).toMatch(/full sweep reused from a{40}; no GPU jobs/);
      expect(headline(["--full"])).toMatch(/full 3D \+ 4D agreement/);
    },
    PLANNER_TIMEOUT_MS,
  );

  it(
    "keeps the planner offline and unchanged for a local base/head run",
    () => {
      const out = execFileSync(
        "node",
        ["scripts/gpu-ci-plan.mjs", "--base=HEAD~1", "--head=HEAD"],
        { cwd: new URL("..", import.meta.url), encoding: "utf8" },
      );
      const plan = JSON.parse(out);
      expect(plan.reasons.join(" ")).not.toMatch(/tree is identical/);
      expect(plan.base).toBe("HEAD~1");
    },
    PLANNER_TIMEOUT_MS,
  );

  it(
    "proves independence against the real checkout, never falls back to uncertainty",
    () => {
      // machine-quiet.mjs — a fs.readFile caller — sits inside the bench's
      // closure, and while `imports` refused file readers that ONE readFile
      // fell every selection back to "analysis uncertainty": the planner
      // planned a full 36-shard sweep for every diff, including one with
      // zero changed files. Whatever this diff selects on its own merits,
      // uncertainty must not be the reason — a selector that cannot prove
      // independence for anything is the failure mode this gate exists
      // against, so the fallback failing here fails loudly rather than
      // quietly costing 36 shards per PR forever.
      //
      // ZERO DIFF, never HEAD~1..HEAD. The closure is parsed whatever the
      // diff, so an empty range isolates exactly that. A range over HEAD's
      // own commit also parsed whatever that commit touched: any tip editing
      // src/app/main.ts, whose `new Worker` is a loader the walker refuses by
      // documented fail-closed policy, made this pin fail. The pin would
      // then have depended on the latest commit, not the checkout.
      const out = execFileSync(
        "node",
        ["scripts/gpu-ci-plan.mjs", "--base=HEAD", "--head=HEAD"],
        { cwd: new URL("..", import.meta.url), encoding: "utf8" },
      );
      const plan = JSON.parse(out);
      expect(plan.reasons.join(" ")).not.toMatch(/analysis uncertainty/);
    },
    PLANNER_TIMEOUT_MS,
  );

  it("looks up the last full sweep for a deploy call and for nothing else", () => {
    expect(gpu.on.workflow_call.inputs["since-swept"].default).toBe(false);
    const steps = gpu.jobs.select.steps as Step[];
    const baseline = steps.find((step) => step.id === "baseline");
    expect((baseline as Record<string, unknown>).if).toBe("inputs.since-swept");
    expect(baseline?.run).toContain("scripts/gpu-ci-swept.mjs --baseline");
    const plan = steps.find((step) => step.id === "plan");
    expect(plan?.run).toContain("--since=$BASELINE");
    expect(plan?.env?.BASELINE).toBe("${{ steps.baseline.outputs.baseline }}");
  });

  it(
    "lets a sweep baseline override a dispatch's forced full sweep",
    () => {
      const planUnder = (args: string[]): { full: boolean } =>
        JSON.parse(
          execFileSync("node", ["scripts/gpu-ci-plan.mjs", ...args], {
            cwd: new URL("..", import.meta.url),
            encoding: "utf8",
            env: {
              ...process.env,
              GITHUB_EVENT_NAME: "workflow_dispatch",
              GITHUB_EVENT_PATH: "",
              GITHUB_OUTPUT: "",
              GITHUB_STEP_SUMMARY: "",
            },
          }),
        ) as { full: boolean };
      const head = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: new URL("..", import.meta.url),
        encoding: "utf8",
      }).trim();

      expect(planUnder([]).full).toBe(true);
      // Nothing changed since HEAD, so nothing can reach the kernels.
      expect(planUnder([`--since=${head}`]).full).toBe(false);
    },
    PLANNER_TIMEOUT_MS,
  );

  it("skips the deploy sweep only when this commit is already fully swept", () => {
    const deploy = workflow("deploy");
    // != 'true' and never == 'false': a missing/empty output must sweep.
    expect(deploy.jobs["gpu-full"].if).toBe(
      "needs.preflight.outputs.swept != 'true'",
    );
    expect(deploy.jobs.preflight.outputs).toEqual({
      swept: "${{ steps.swept.outputs.swept }}",
    });
    const steps = deploy.jobs.preflight.steps as Step[];
    const swept = steps.find((step) => step.id === "swept");
    expect(swept?.run).toContain("scripts/gpu-ci-swept.mjs");
    expect(swept?.env?.GH_TOKEN).toBe("${{ github.token }}");
    // The script needs to be on disk, and this job has no npm install: the
    // checkout must come first and the step must stay dependency-free.
    expect(steps[0].uses).toContain("actions/checkout@");
    expect(
      steps.some((step) =>
        /setup-node|npm ci/.test(`${step.uses ?? ""}${step.run ?? ""}`),
      ),
    ).toBe(false);
  });
  it("lets a skipped sweep through to deploy without admitting a failed one", () => {
    // The condition's admitted-result set is data, so read it back rather than
    // re-implementing GitHub's expression evaluator: `skipped` must be in it
    // (a bare `needs: gpu-full` would skip deploy the moment the sweep is
    // reused), and nothing weaker than success may join it.
    const condition = String(workflow("deploy").jobs.deploy.if);
    const admitted = condition.match(
      /contains\(fromJSON\('(\[[^']*\])'\),\s*needs\.gpu-full\.result\)/,
    );
    expect(admitted).not.toBeNull();
    expect(JSON.parse(admitted![1])).toEqual(["success", "skipped"]);
    // ...and the rest of the guard: never on cancellation, never past a
    // failed preflight, and no alternative branch around either.
    expect(condition).toContain("!cancelled()");
    expect(condition).toContain("needs.preflight.result == 'success'");
    expect(condition).not.toContain("||");
    expect(condition.split("&&")).toHaveLength(3);
  });
  it("admits verify-live explicitly, so a reused sweep cannot skip the gate", () => {
    // MEASURED (2026-09-11/12, runs 34591897711 and 34693402711): when the
    // sweep-reuse gate skips gpu-full, deploy runs on its explicit admission
    // but verify-live — then with no `if` of its own — was SKIPPED with zero
    // steps anyway, GitHub's transitive skip propagation reaching through
    // the succeeded deploy. The reuse path is the common deploy path under
    // the rebase-merge rule, so an implicit condition here hides the
    // post-deploy live-site gate exactly on it. An explicit admission opts
    // out (proven by deploy in the same runs), so pin it the way deploy's
    // own admission is pinned above: deploy's success required, never on
    // cancellation, and no alternative branch around either.
    const condition = String(workflow("deploy").jobs["verify-live"].if);
    expect(condition).toContain("!cancelled()");
    expect(condition).toContain("needs.deploy.result == 'success'");
    expect(condition).not.toContain("||");
    expect(condition.split("&&")).toHaveLength(2);
  });
  it("admits the live 4D preset sweep the same way", () => {
    // verify-live-presets is the same class of job one level over — a
    // post-deploy gate behind deploy — so it carries the same explicit
    // admission with the same shape, or the transitive-skip defect above
    // reintroduces itself here the first time a sweep-reuse deploy runs.
    const job = workflow("deploy").jobs["verify-live-presets"];
    expect(job).toBeDefined();
    const condition = String(job.if);
    expect(condition).toContain("!cancelled()");
    expect(condition).toContain("needs.deploy.result == 'success'");
    expect(condition).not.toContain("||");
    expect(condition.split("&&")).toHaveLength(2);
    // The SwiftShader arm is the CI arm and the fast tier its window's
    // basis — a run without them re-measures the full pane's hyperkifs
    // settle against a CI budget and times out the job.
    const step = job.steps.find((s: Step) =>
      String(s.run ?? "").includes("live-4d-presets.verify.mjs"),
    );
    expect(step).toBeDefined();
    expect(String(step.run)).toContain("--mode=sw");
    expect(String(step.run)).toContain("--tier=fast");
    // Only the checking-side exit is rerunnable — a preset leg's verdict
    // (exit 3) is a site verdict, not an environment flake to retry away.
    expect(String(step.run)).toMatch(/-ne 2/);
  });
  it("preserves the ci.yml required checks on every PR and main push", () => {
    const ci = workflow("ci");
    // build/lint/smoke/test are the four names main's ruleset requires;
    // panel-contrast is the panel-cleanup epic's browser gate and runs
    // beside them (folding it into the ruleset is a repo-settings change,
    // not a workflow one).
    expect(Object.keys(ci.jobs).sort()).toEqual([
      "build",
      "lint",
      "panel-contrast",
      "smoke",
      "test",
    ]);
    expect(ci.on.pull_request).toBeNull();
    expect(ci.on.push).toEqual({ branches: ["main"] });
  });
  it("keeps the required aggregate's NAME and its always-reports triggers", () => {
    // main's ruleset requires this job by the literal name `gpu-agreement`
    // (GitHub Actions, integration 15368). Renaming the job, or narrowing the
    // triggers so it stops reporting on some PR, does not fail anything here
    // — it blocks EVERY merge, waiting forever for a check that never
    // arrives. Shard names must never be required: they carry the matrix
    // index and move whenever the roster does.
    const gpu = workflow("gpu-agreement");
    expect(Object.keys(gpu.jobs)).toContain("gpu-agreement");
    expect(gpu.jobs["gpu-agreement"].if).toBe("always()");
    // Reports on EVERY pull request: no path filter, no branch filter.
    expect(gpu.on).toHaveProperty("pull_request");
    expect(gpu.on.pull_request).toBeNull();
    // The 45-minute twin wait is push-only, so a PR can never stall on it.
    const wait = (gpu.jobs.select.steps as Step[]).find(
      (step) => step.id === "swept",
    );
    expect((wait as Record<string, unknown>).if).toBe(
      "github.event_name == 'push'",
    );
  });
});
