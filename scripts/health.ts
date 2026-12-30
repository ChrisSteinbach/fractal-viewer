/**
 * THE NUMBERS OF THE WHOLE PROJECT, beside those of the health checks before
 * (`docs/health-check.md` says how one is done):
 *
 *   npm run test:coverage && npm run health
 *
 * First the table of results with a new column, ready for that document. A "?"
 * is what this cannot know: a number that comes out of the health check itself,
 * or one whose source is missing (no coverage report, no `gh`). After it, the
 * places where a closer look is worth most.
 */
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Coverage, coverageReport } from "./coverage-report.ts";
import {
  lastCommit,
  mergedSince,
  readResults,
  verdict,
} from "./health-due.mjs";
import { type Part, partOf, RENDERERS, SHARED } from "./parts.ts";
import {
  LONG_FUNCTION,
  measureProject,
  type ProjectMeasures,
  readSources,
  type Sources,
} from "./source-measures.ts";

/** A file this long is due for a split, before a small change has to pay for
 * one. `source-size.test.ts` holds the limit itself. */
const NEAR_LIMIT = 900;
/** Being handed more things than this is a lot for one module. */
const MANY = 20;

const percent = (part: number, of: number): string =>
  `${String(Math.round((100 * part) / Math.max(1, of)))}%`;

/** How much of these files the unit tests run. */
function covered(coverage: Coverage, paths: readonly string[]): string {
  const lines = paths.flatMap((path) => [
    ...(coverage.get(path)?.values() ?? []),
  ]);
  if (lines.length === 0) return "?";
  return percent(lines.filter((runs) => runs > 0).length, lines.length);
}

/** What the sources say. */
export function sourceNumbers(
  sources: Sources,
  { files, circles, longShare, repeatedShare, ...rest }: ProjectMeasures,
  coverage: Coverage,
): Map<string, string> {
  const paths = [...files.keys()];
  const run = (own: (part: Part) => boolean) =>
    covered(
      coverage,
      paths.filter((path) => own(partOf(path))),
    );
  const draws = (path: string) => /from "three["/]/.test(sources.get(path)!);
  const lines = [...files.values()].map((file) => file.lines);
  const count = (list: readonly unknown[]) => list.length.toLocaleString("en");
  return new Map([
    [
      "Lines of code in all parts",
      lines.reduce((sum, own) => sum + own, 0).toLocaleString("en"),
    ],
    [
      `Files with ${String(NEAR_LIMIT)} lines of code or more`,
      count(lines.filter((own) => own >= NEAR_LIMIT)),
    ],
    [
      "Files that import each other in a circle",
      count(circles.flatMap((circle) => circle.files)),
    ],
    [
      `Code in functions of more than ${String(LONG_FUNCTION)} lines`,
      `${longShare.toFixed(1)}%`,
    ],
    ["Code that stands in two places", `${repeatedShare.toFixed(1)}%`],
    ["Exports that only tests use", count(rest.onlyTests)],
    [
      "Most things that one module is handed",
      String(rest.handed[0]?.entries ?? 0),
    ],
    [
      `Modules that are handed more than ${String(MANY)} things`,
      count(rest.handed.filter(({ entries }) => entries > MANY)),
    ],
    [
      "Files that take the whole of a big class",
      count([...new Set([...rest.whole.values()].flat())]),
    ],
    [
      "Of the parts that renderers share, the unit tests run",
      run((part) => SHARED.includes(part)),
    ],
    ["Of the renderers", run((part) => RENDERERS.includes(part))],
    [
      "Of the app and its scenes",
      run((part) => ![...SHARED, ...RENDERERS].includes(part)),
    ],
    ["Of the files with Three.js", covered(coverage, paths.filter(draws))],
  ]);
}

/** The table of results with one more column. */
export function withColumn(
  { checks, rows }: { checks: string[]; rows: Map<string, string[]> },
  check: string,
  numbers: ReadonlyMap<string, string>,
): string {
  const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const all = new Set([...rows.keys(), ...numbers.keys()]);
  return [
    row(["What was counted", ...checks, check]),
    row(["---", ...checks.map(() => "---:"), "---:"]),
    ...[...all].map((what) =>
      row([
        what,
        ...(rows.get(what) ?? checks.map(() => "")),
        numbers.get(what) ?? "?",
      ]),
    ),
  ].join("\n");
}

/** The JSON that a program prints, whatever its exit code; none if it cannot. */
const ask = <T>(program: string, ...args: string[]): Promise<T | undefined> =>
  new Promise((resolve) => {
    execFile(program, args, { maxBuffer: 1 << 28 }, (_, stdout) => {
      try {
        resolve(JSON.parse(stdout) as T);
      } catch {
        resolve(undefined);
      }
    });
  });

interface Run {
  event: string;
  headSha: string;
  createdAt: string;
  updatedAt: string;
  conclusion: string;
}

/** The middle one of how many minutes the last pull requests that passed waited
 * for their checks. */
export function minutesWaited(runs: readonly Run[], pulls = 20): number {
  const byCommit = new Map<string, Run[]>();
  for (const run of runs)
    byCommit.set(run.headSha, [...(byCommit.get(run.headSha) ?? []), run]);
  const waited = [...byCommit.values()]
    .filter((all) => all.every(({ conclusion }) => conclusion === "success"))
    .slice(0, pulls)
    .map((all) => {
      const times = (key: "createdAt" | "updatedAt") =>
        all.map((run) => Date.parse(run[key]));
      const [from, to] = [times("createdAt"), times("updatedAt")];
      return (Math.max(...to) - Math.min(...from)) / 60_000;
    })
    .sort((a, b) => a - b);
  return Math.round(waited[Math.floor(waited.length / 2)] ?? NaN);
}

/** What GitHub and the package registry say. */
async function outsideNumbers(since: string): Promise<Map<string, string>> {
  const fields = "--json=event,headSha,createdAt,updatedAt,conclusion";
  const runs = (...which: string[]) =>
    ask<Run[]>("gh", "run", "list", fields, ...which);
  type Audit = { metadata: { vulnerabilities: { total: number } } };
  const [pulls, onMain, all, shipped] = await Promise.all([
    runs("--limit=200", "--event=pull_request"),
    runs("--limit=1000", "--branch=main", `--created=>=${since}`),
    ask<Audit>("npm", "audit", "--json"),
    ask<Audit>("npm", "audit", "--omit=dev", "--json"),
  ]);
  // After a merge or at night, and through: a newer one can take a run's place.
  const last = onMain?.filter(
    ({ event, conclusion }) =>
      ["push", "schedule"].includes(event) &&
      !["", "cancelled"].includes(conclusion),
  );
  const green = last?.filter(({ conclusion }) => conclusion === "success");
  const updates = (audit?: Audit) =>
    String(audit?.metadata.vulnerabilities.total ?? "?");
  return new Map([
    [
      "Runs on main that were green",
      last && green ? `${String(green.length)} of ${String(last.length)}` : "?",
    ],
    [
      "Minutes that a pull request waits for its checks",
      pulls ? String(minutesWaited(pulls)) : "?",
    ],
    [
      "Security updates that wait, and in what visitors get",
      `${updates(all)} and ${updates(shipped)}`,
    ],
  ]);
}

/** How often each file changed since a commit. */
function changesSince(commit: string): Map<string, number> {
  const log = [
    "log",
    "--format=",
    "--name-only",
    `${commit}..HEAD`,
    "--",
    "src",
  ];
  const changes = new Map<string, number>();
  for (const path of execFileSync("git", log, { encoding: "utf8" }).split("\n"))
    if (path) changes.set(path, (changes.get(path) ?? 0) + 1);
  return changes;
}

/** Where a closer look is worth most: each list with its worst first. */
function placesToLook(
  { files, handed, whole, onlyTests }: ProjectMeasures,
  coverage: Coverage,
  changes: ReadonlyMap<string, number>,
): string {
  const list = (title: string, rows: string[][]) =>
    [
      title,
      ...(rows.length > 0 ? rows : [["none"]]).map((r) => `  ${r.join("  ")}`),
    ].join("\n");
  const facts = (path: string) => {
    const { lines, takes, takenBy } = files.get(path)!;
    return [
      `${String(lines).padStart(4)} lines`,
      `tests run ${covered(coverage, [path]).padStart(4)}`,
      `takes from ${String(takes).padStart(2)}`,
      `taken by ${String(takenBy).padStart(3)}`,
      path,
    ];
  };
  return [
    list(
      "Changed most often since the last health check",
      [...changes]
        .filter(([path]) => files.has(path))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([path, times]) => [
          `${String(times).padStart(3)} times`,
          ...facts(path),
        ]),
    ),
    list(
      `Files with ${String(NEAR_LIMIT)} lines of code or more`,
      [...files]
        .filter(([, { lines }]) => lines >= NEAR_LIMIT)
        .sort((a, b) => b[1].lines - a[1].lines)
        .map(([path]) => facts(path)),
    ),
    list(
      `Modules that are handed more than ${String(MANY)} things`,
      handed
        .filter(({ entries }) => entries > MANY)
        .map(({ entries, name, path }) => [String(entries), name, path]),
    ),
    list(
      "Files that take the whole of a big class",
      [...whole].map(([name, paths]) => [`${name}:`, ...paths]),
    ),
    list(
      "Files that no other source file takes: entry points, or only for tests and tools",
      [...files]
        .filter(([, { takenBy }]) => takenBy === 0)
        .map(([path]) => facts(path)),
    ),
    list(
      "Exports that only tests use",
      onlyTests.map((name) => [name]),
    ),
  ].join("\n\n");
}

async function main(): Promise<void> {
  const results = readResults(readFileSync("docs/health-check.md", "utf8"));
  const commit = lastCommit(results.checks);
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const since = new Date(
    1000 * Number(git("show", "-s", "--format=%ct", commit)),
  ).toISOString();
  const outside = outsideNumbers(since);
  const coverage = coverageReport(".");
  const sources = readSources();
  const project = measureProject(sources);
  const today = new Date().toLocaleDateString("en-GB", { dateStyle: "medium" });
  const merged = mergedSince(commit);
  const numbers = new Map([
    ["Pull requests merged since the one before", String(merged)],
    ...sourceNumbers(sources, project, coverage ?? new Map()),
    ...(await outside),
  ]);
  // A health check works on a branch of its own. What it looks at is on main.
  const main = git("merge-base", "HEAD", "origin/main");
  const now = `${today} \`${git("rev-parse", "--short=8", main)}\``;
  console.log(withColumn(results, now, numbers));
  if (!coverage)
    console.log("\nNo coverage report of this commit: npm run test:coverage");
  console.log(`\n${verdict(merged).text}\n`);
  console.log(
    placesToLook(project, coverage ?? new Map(), changesSince(commit)),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
