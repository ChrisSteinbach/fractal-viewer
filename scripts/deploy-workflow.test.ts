import {
  ghWith,
  programs,
  runStep,
  workflow,
} from "./workflow-step.fixture.ts";

describe("before a deploy", () => {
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
  it("only a failure on the checking side is tried again", () => {
    const { jobs } = workflow("deploy");
    for (const job of ["verify-live", "verify-live-presets"])
      expect(jobs[job].steps!.at(-1)!.run, job).toMatch(/-ne 2/);
  });
});
