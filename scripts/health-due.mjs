#!/usr/bin/env node
// Is a health check of the project due (docs/health-check.md)? One line says how
// many pull requests were merged since the commit that the last one looked at.
//
//   node scripts/health-due.mjs            after `npm test`, and in every pull
//                                          request's run: it never fails
//   node scripts/health-due.mjs --refuse   before a deploy: it fails from 40 on,
//                                          and when it cannot count
//
// THE COUNT COMES FROM GIT. A rebase merge leaves no number in the commits, but
// GitHub makes all the commits of one merge within three seconds of each other.
// Counted by that, the history from 1 September to 29 December 2026 gives 327
// merged pull requests, and GitHub's own list has the same 327. So it needs no
// network. What is pushed to main without a pull request counts as well.
//
// Plain JavaScript without packages, because the deploy's first job installs none.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** From so many merged pull requests on, a health check is due. */
export const DUE = 25;
/** From so many on, a deploy waits for it. */
export const REFUSED = 40;
/** Seconds between two commits that one merge can have made. */
const ONE_MERGE = 3;

/** The table of results in docs/health-check.md. Its first column says what was
 * counted, and every health check has a column of its own after that.
 * @param {string} markdown */
export function readResults(markdown) {
  const lines = markdown.split("\n");
  const cells = (/** @type {string} */ line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
  const head = lines.findIndex((line) => cells(line)[0] === "What was counted");
  if (head < 0) throw new Error("docs/health-check.md has no table of results");
  const end = lines.findIndex((line, i) => i > head && !line.startsWith("|"));
  return {
    checks: cells(lines[head]).slice(1),
    /** @type {Map<string, string[]>} What was counted, and the numbers. */
    rows: new Map(
      lines
        .slice(head + 2, end < 0 ? undefined : end)
        .map(cells)
        .map(([what, ...numbers]) => [what, numbers]),
    ),
  };
}

/** The commit that the last health check looked at.
 * @param {string[]} checks */
export function lastCommit(checks) {
  const commit = /`([0-9a-f]{7,40})`/.exec(checks.at(-1) ?? "")?.[1];
  if (!commit) throw new Error("the last health check names no commit");
  return commit;
}

/** How many merges made these commits.
 * @param {number[]} seconds when each was made, the oldest first */
export const countMerges = (seconds) =>
  seconds.filter((at, i) => i === 0 || at - seconds[i - 1] > ONE_MERGE).length;

const git = (/** @type {string[]} */ ...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: "pipe" }).trim();

/** How many pull requests were merged into main after this commit.
 * @param {string} commit */
export function mergedSince(commit) {
  let main = "origin/main";
  try {
    git("rev-parse", "--verify", "--quiet", main);
  } catch {
    main = "HEAD";
  }
  try {
    git("merge-base", "--is-ancestor", commit, main);
  } catch {
    throw new Error(`the last one's commit ${commit} is not on ${main}`);
  }
  const times = git("log", "--reverse", "--format=%ct", `${commit}..${main}`);
  return countMerges(times.split("\n").filter(Boolean).map(Number));
}

/** What to say about so many, and how loud.
 * @param {number} merged
 * @returns {{ level: "notice" | "warning" | "error", text: string }} */
export function verdict(merged) {
  const count = `${String(merged)} pull request${merged === 1 ? "" : "s"} merged since the last health check`;
  if (merged < DUE)
    return {
      level: "notice",
      text: `${count}. The next one is due at ${String(DUE)}.`,
    };
  const how = "docs/health-check.md says how to do one.";
  return merged < REFUSED
    ? {
        level: "warning",
        text: `A health check is due: ${count}. ${how} At ${String(REFUSED)} a deploy refuses.`,
      }
    : {
        level: "error",
        text: `A health check is overdue: ${count}. ${how} Until it is done, a deploy refuses.`,
      };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const refuse = process.argv.includes("--refuse");
  /** @type {{ level: string, text: string }} */
  let result;
  try {
    const { checks } = readResults(
      readFileSync("docs/health-check.md", "utf8"),
    );
    result = verdict(mergedSince(lastCommit(checks)));
  } catch (error) {
    const reason = String(error?.message ?? error).split("\n")[0];
    result = {
      level: "error",
      text: `Cannot tell whether a health check is due: ${reason}.`,
    };
  }
  const { level, text } = result;
  // GitHub shows a line like this on the run and on the pull request.
  const loud = process.env.GITHUB_ACTIONS && level !== "notice";
  const shown = level === "error" && !refuse ? "warning" : level;
  console.log(loud ? `::${shown} title=Health check::${text}` : text);
  if (refuse && level === "error") process.exitCode = 1;
}
