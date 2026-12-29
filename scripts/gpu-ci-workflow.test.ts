import { programs, runStep, workflow } from "./workflow-step.fixture.ts";

describe("what the graphics comparison compares", () => {
  /** How the planner is called after this event, when `last` passed last. */
  const planned = (event: string, last: string) =>
    runStep("gpu-agreement", "Choose what to compare", {
      GITHUB_EVENT_NAME: event,
      PATH: programs({
        node: `case "$*" in *last-passed.ts*) echo ${last};; *) echo "$*";; esac`,
      }),
    }).text;

  it("after a merge, what is new since the last commit that passed", () => {
    expect(planned("push", "abc123")).toBe(
      "scripts/gpu-ci-plan.mjs --base=abc123\n",
    );
  });

  it.each([
    ["at night", "schedule", "abc123"],
    ["when somebody starts it", "workflow_dispatch", "abc123"],
    ["when no such commit is known", "push", ""],
  ])("everything %s", (_, event, last) => {
    expect(planned(event, last)).toBe("scripts/gpu-ci-plan.mjs\n");
  });
});

describe("the verdict of the graphics comparison", () => {
  it.each([
    ["nothing chosen", "success", "false", "0", "skipped", "skipped", true],
    ["Flame", "success", "true", "63", "success", "success", true],
    ["only Glass", "success", "false", "1", "skipped", "success", true],
    ["no selection", "failure", "", "", "skipped", "skipped", false],
    ["no answer", "success", "", "", "skipped", "skipped", false],
    ["smoke left out", "success", "true", "63", "skipped", "skipped", false],
    ["smoke red", "success", "true", "63", "failure", "skipped", false],
    ["a job red", "success", "true", "63", "success", "failure", false],
    ["called off", "success", "true", "63", "success", "cancelled", false],
    ["Glass left out", "success", "false", "1", "skipped", "skipped", false],
    ["not chosen", "success", "false", "0", "success", "success", false],
  ])("%s", (_, SELECT, FLAME, JOBS, SMOKE, AGREEMENT, green) => {
    const { passed } = runStep(
      "gpu-agreement",
      "Require that everything chosen passed",
      { SELECT, FLAME, JOBS, SMOKE, AGREEMENT },
    );
    expect(passed).toBe(green);
  });

  it("is given whatever becomes of the jobs before it", () => {
    const { if: when, needs } = workflow("gpu-agreement").jobs["gpu-agreement"];
    expect(when).toBe("always()");
    expect(needs).toEqual(["select", "backend-smoke", "agreement"]);
  });
});
