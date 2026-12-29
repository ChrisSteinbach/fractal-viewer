import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { checksThatRun } from "./lib/gate-registry.mjs";

type Step = { name?: string; run?: string };

/** What a workflow's own shell script says and answers. */
function run(workflow: string, step: string, env: Record<string, string> = {}) {
  const { jobs } = parse(
    readFileSync(
      join(import.meta.dirname, `../.github/workflows/${workflow}.yml`),
      "utf8",
    ),
  ) as { jobs: Record<string, { steps?: Step[] }> };
  const script = Object.values(jobs)
    .flatMap(({ steps }) => steps ?? [])
    .find(({ name }) => name === step)!.run!;
  return execFileSync("bash", ["-e", "-c", script], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    stdio: "pipe",
  });
}

describe("the night run", () => {
  it("has a job for every night check", () => {
    const outputs = join(mkdtempSync(join(tmpdir(), "checks-")), "outputs");
    run("browser-checks", "List the checks", { GITHUB_OUTPUT: outputs });
    expect(readFileSync(outputs, "utf8")).toBe(
      `checks=${JSON.stringify(checksThatRun("night"))}\n`,
    );
  });
});

describe("a deploy", () => {
  /** `gh` answers with this last run. */
  const deployAfter = (lastRun: string) => {
    const bin = mkdtempSync(join(tmpdir(), "gh-"));
    writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "${lastRun}"\n`);
    chmodSync(join(bin, "gh"), 0o755);
    return () =>
      run("deploy", "Require a green night of browser checks", {
        PATH: `${bin}:${process.env.PATH}`,
        RUNS: "",
      });
  };
  const ago = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString();

  it("goes ahead after a green night", () => {
    expect(deployAfter(`success ${ago(1)} https://run`)()).toMatch(/passed/);
  });

  it("needs a recent health check", () => {
    const bin = mkdtempSync(join(tmpdir(), "git-"));
    /** `git` answers with so many commits, a minute apart. */
    const afterMerges = (count: number) => {
      const script = `#!/bin/sh\n[ "$1" = log ] && seq 60 60 ${String(60 * count)} || true\n`;
      writeFileSync(join(bin, "git"), script);
      chmodSync(join(bin, "git"), 0o755);
      return () =>
        run("deploy", "Require a recent health check", {
          PATH: `${bin}:${process.env.PATH}`,
        });
    };
    expect(afterMerges(39)()).toMatch(/due/);
    expect(afterMerges(40)).toThrow();
  });

  it.each([
    ["a red night", `failure ${ago(1)} https://run`],
    ["a night that was called off", `cancelled ${ago(1)} https://run`],
    ["no night for four days", `success ${ago(4)} https://run`],
    ["no night at all", ""],
  ])("refuses after %s", (_, lastRun) => {
    expect(deployAfter(lastRun)).toThrow(/Refusing to deploy/);
  });
});
