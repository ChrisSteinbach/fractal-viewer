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
    "select=%s full=%s smoke=%s agreement=%s: %s",
    (SELECT, FULL, SMOKE, AGREEMENT, green) => {
      const { passed } = runStep(
        "gpu-agreement",
        "Require that everything chosen passed",
        { SELECT, FULL, SMOKE, AGREEMENT },
      );
      expect(passed).toBe(green);
    },
  );

  it("is given whatever becomes of the jobs before it", () => {
    const { if: when, needs } = workflow("gpu-agreement").jobs["gpu-agreement"];
    expect(when).toBe("always()");
    expect(needs).toEqual(["select", "backend-smoke", "agreement"]);
  });
});
