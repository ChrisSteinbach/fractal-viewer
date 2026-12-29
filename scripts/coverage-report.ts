/**
 * WHAT THE UNIT TESTS RUN, line by line, as `npm run test:coverage` leaves it in
 * `coverage/lcov.info`. A report from before the last commit speaks of other
 * lines, so it counts as none.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** How often each line of a file runs, by file. */
export type Coverage = ReadonlyMap<string, ReadonlyMap<number, number>>;

export function readCoverage(lcov: string): Coverage {
  const files = new Map<string, Map<number, number>>();
  let lines = new Map<number, number>();
  for (const row of lcov.split("\n")) {
    if (row.startsWith("SF:")) {
      lines = new Map();
      files.set(row.slice(row.lastIndexOf("src/")), lines);
    } else if (row.startsWith("DA:")) {
      const [line, runs] = row.slice(3).split(",").map(Number);
      lines.set(line, runs);
    }
  }
  return files;
}

/** The report in this folder, if it is not older than the last commit. */
export function coverageReport(root: string): Coverage | undefined {
  const report = join(root, "coverage/lcov.info");
  if (!existsSync(report)) return undefined;
  const committed = execFileSync("git", ["log", "-1", "--format=%ct"], {
    cwd: root,
    encoding: "utf8",
  });
  return statSync(report).mtimeMs < 1000 * Number(committed)
    ? undefined
    : readCoverage(readFileSync(report, "utf8"));
}
