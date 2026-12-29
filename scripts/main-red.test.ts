import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ghWith, programs } from "./workflow-step.fixture.ts";

/** What it says when GitHub knows of these runs on main, the newest first. */
function say(runs: object[], env: Record<string, string> = {}): string {
  return execFileSync(
    process.execPath,
    [join(import.meta.dirname, "main-red.ts")],
    {
      encoding: "utf8",
      env: { PATH: programs({ gh: ghWith(runs) }), ...env },
    },
  );
}

const run = (file: string, event: string, conclusion: string | null) => ({
  name: file,
  path: `.github/workflows/${file}.yml`,
  event,
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  head_sha: "0123456789abcdef",
  html_url: `https://${file}/${event}`,
});
const GREEN = /^Main is green/;

describe("main", () => {
  it("is red when the last run of a workflow failed", () => {
    expect(
      say([
        run("ci", "push", "success"),
        run("browser-checks", "push", "failure"),
        run("browser-checks", "push", "success"),
      ]),
    ).toBe(
      "Main is red: browser-checks, failure on 01234567, https://browser-checks/push. Mend or revert that before other work goes on.\n",
    );
  });

  it("is green again once a later run passed", () => {
    expect(
      say([
        run("browser-checks", "push", "success"),
        run("browser-checks", "push", "failure"),
      ]),
    ).toMatch(GREEN);
  });

  it("stays red while the run that may take it back is not through", () => {
    expect(
      say([
        run("browser-checks", "push", null),
        run("browser-checks", "push", "failure"),
      ]),
    ).toMatch(/^Main is red/);
  });

  it.each(["ci", "gpu-agreement"])(
    "stays red after a night that %s failed, whatever a merge checked since",
    (file) => {
      const night = run(file, "schedule", "failure");
      expect(say([run(file, "push", "success"), night])).toMatch(
        /^Main is red/,
      );
      expect(say([run(file, "workflow_dispatch", "success"), night])).toMatch(
        GREEN,
      );
    },
  );

  it("is green again once everything passed, after a merge that did not", () => {
    const merge = run("ci", "push", "failure");
    expect(say([run("ci", "schedule", "success"), merge])).toMatch(GREEN);
    expect(say([merge, run("ci", "schedule", "success")])).toMatch(
      /^Main is red/,
    );
  });

  it("is red when the last run did not get to its end", () => {
    expect(say([run("browser-checks", "push", "cancelled")])).toMatch(
      /cancelled on/,
    );
  });

  it("is green when a newer run took the place of one that was called off", () => {
    expect(
      say([
        run("gpu-agreement", "push", null),
        run("gpu-agreement", "push", "cancelled"),
        run("gpu-agreement", "push", "success"),
      ]),
    ).toMatch(GREEN);
  });

  it("does not answer for a deploy or a robot", () => {
    expect(
      say([
        run("deploy", "workflow_dispatch", "failure"),
        run("dependabot-updates", "dynamic", "failure"),
      ]),
    ).toMatch(GREEN);
  });
});

describe("the line about main", () => {
  it("is a warning on GitHub's page of the pull request, when main is red", () => {
    const env = { GITHUB_ACTIONS: "true" };
    const failure = run("ci", "schedule", "failure");
    expect(say([failure], env)).toMatch(
      /^::warning title=Main is red::Main is/,
    );
    expect(say([], env)).not.toMatch(/::/);
  });

  it("does not call main green when GitHub gives no answer", () => {
    const text = execFileSync(
      process.execPath,
      [join(import.meta.dirname, "main-red.ts")],
      { encoding: "utf8", env: { PATH: programs({ gh: "exit 1" }) } },
    );
    expect(text).toBe("GitHub does not say whether main is red.\n");
  });
});
