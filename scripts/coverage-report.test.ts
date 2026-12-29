import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coverageReport, readCoverage } from "./coverage-report.ts";

const REPORT =
  "SF:/home/me/src/viewer/src/app/a.ts\nDA:3,12\nDA:4,0\nLF:2\n" +
  "end_of_record\nSF:src/app/b.ts\nDA:1,1\nend_of_record\n";

describe("readCoverage", () => {
  it("tells how often each line of a file runs", () => {
    const coverage = readCoverage(REPORT);
    expect([...coverage.keys()]).toEqual(["src/app/a.ts", "src/app/b.ts"]);
    expect([...coverage.get("src/app/a.ts")!]).toEqual([
      [3, 12],
      [4, 0],
    ]);
  });
});

describe("coverageReport", () => {
  /** A project whose last commit is from the second 1,000,000,000. */
  function project(reportFrom?: number): string {
    const root = mkdtempSync(join(tmpdir(), "coverage-"));
    const who = {
      NAME: "a",
      EMAIL: "a@example.com",
      DATE: "@1000000000 +0000",
    };
    const env = Object.fromEntries(
      Object.entries(who).flatMap(([key, value]) => [
        [`GIT_AUTHOR_${key}`, value],
        [`GIT_COMMITTER_${key}`, value],
      ]),
    );
    for (const args of [
      ["init", "-q"],
      ["commit", "-q", "--allow-empty", "--no-verify", "-m", "x"],
    ])
      execFileSync("git", args, { cwd: root, env: { ...process.env, ...env } });
    if (reportFrom !== undefined) {
      const file = join(root, "coverage/lcov.info");
      mkdirSync(join(root, "coverage"));
      writeFileSync(file, REPORT);
      utimesSync(file, reportFrom, reportFrom);
    }
    return root;
  }

  it("reads one that was made after the last commit", () => {
    expect(coverageReport(project(1_000_000_060))?.size).toBe(2);
  });

  it("takes an older one for none, as a missing one", () => {
    expect(coverageReport(project(999_999_940))).toBeUndefined();
    expect(coverageReport(project())).toBeUndefined();
  });
});
