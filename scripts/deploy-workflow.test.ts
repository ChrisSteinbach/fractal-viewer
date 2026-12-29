import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  ghWith,
  programs,
  runStep,
  workflow,
} from "./workflow-step.fixture.ts";

// Nothing slow stands before a merge or a deploy (docs/gates.md).
describe("before a merge", () => {
  it("nothing but CI runs on a pull request", () => {
    const workflows = readdirSync(
      join(import.meta.dirname, "../.github/workflows"),
    ).map((file) => file.replace(/\.yml$/, ""));
    expect(
      workflows.filter((name) => "pull_request" in workflow(name).on),
    ).toEqual(["ci"]);
  });

  it("CI has the jobs that main asks for, by name", () => {
    // A rule of the repository on GitHub names build, lint, smoke and test. Under
    // another name, or on some pull requests only, they block every merge.
    const { on, jobs } = workflow("ci");
    expect(Object.keys(jobs)).toEqual(
      expect.arrayContaining(["build", "lint", "smoke", "test"]),
    );
    expect(on.pull_request).toBeNull();
  });
});

describe("before a deploy", () => {
  it("one question is asked, about its own commit", () => {
    const { deploy, preflight } = workflow("deploy").jobs;
    expect(deploy.needs).toBe("preflight");
    expect(preflight.steps!.map(({ name }) => name)).toEqual([
      "Require green CI for this commit",
    ]);
  });

  /** The question about the commit, when GitHub knows of these runs of CI on it. */
  const ask = (...runs: { event: string; [key: string]: unknown }[]) =>
    runStep("deploy", "Require green CI for this commit", {
      GITHUB_SHA: "abc123",
      PATH: programs({
        gh: ghWith(runs.map((run) => ({ html_url: "https://run", ...run }))),
      }),
      RUNS: "",
    });
  const push = { event: "push", status: "completed", conclusion: "success" };
  const night = { event: "schedule", status: "completed" };

  it("CI has to have passed on the commit", () => {
    expect(ask(push)).toEqual({
      passed: true,
      text: "CI passed on abc123: https://run\n",
    });
  });

  it("the night's run of the same commit does not count, red or green", () => {
    expect(ask({ ...night, conclusion: "failure" }, push).passed).toBe(true);
    expect(ask({ ...night, conclusion: "success" }).passed).toBe(false);
  });

  it("a run that somebody started by hand does", () => {
    expect(ask({ ...push, event: "workflow_dispatch" }).passed).toBe(true);
  });

  it.each([
    ["is red", { ...push, conclusion: "failure" }, "failure"],
    ["was called off", { ...push, conclusion: "cancelled" }, "cancelled"],
    [
      "is not through",
      { ...push, status: "in_progress", conclusion: null },
      "in_progress",
    ],
  ])("it is refused while CI %s", (_, run, verdict) => {
    expect(ask(run)).toEqual({
      passed: false,
      text: `::error::Refusing to deploy abc123: CI on it is ${verdict}. https://run\n`,
    });
  });

  it("it is refused when GitHub knows of no run", () => {
    const { passed, text } = ask();
    expect(text).toMatch(/CI on it is missing\./);
    expect(passed).toBe(false);
  });

  it("it is refused when GitHub does not answer", () => {
    const { passed } = runStep("deploy", "Require green CI for this commit", {
      PATH: programs({ gh: "exit 1" }),
      RUNS: "",
    });
    expect(passed).toBe(false);
  });
});

describe("after a deploy", () => {
  it("the 4D presets are tried in software and as far as that is quick", () => {
    // The slowest one would not be through in the time that the job has.
    const { steps } = workflow("deploy").jobs["verify-live-presets"];
    expect(steps!.at(-1)!.run).toMatch(
      /live-4d-presets\.verify\.mjs --mode=sw --tier=fast/,
    );
  });

  it("only a failure on the checking side is tried again", () => {
    const { jobs } = workflow("deploy");
    for (const job of ["verify-live", "verify-live-presets"])
      expect(jobs[job].steps!.at(-1)!.run, job).toMatch(/-ne 2/);
  });
});
