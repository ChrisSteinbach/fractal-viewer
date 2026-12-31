#!/usr/bin/env node
// Is a health check of the project due (docs/health-check.md)? One line says how
// many pull requests were merged since the commit that the last one looked at. It
// follows `npm test` and stands on every pull request's run, and it never fails.
// Only whoever is at work sees it, so it asks for the owner to be told.
//
// THE COUNT COMES FROM GIT. A rebase merge leaves no number in the commits, but
// GitHub makes all the commits of one merge within three seconds of each other.
// Counted by that, the history from 1 September to 29 December 2026 gives 327
// merged pull requests, and GitHub's own list has the same 327. So it needs no
// network. What is pushed to main without a pull request counts as well.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** From so many merged pull requests on, a health check is due. */
export const DUE = 25;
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

/** What to say about so many, and whether it is a warning.
 * @param {number} merged */
export function verdict(merged) {
  const count = `${String(merged)} pull request${merged === 1 ? "" : "s"} merged since the last health check`;
  return merged < DUE
    ? {
        warning: false,
        text: `${count}. The next one is due at ${String(DUE)}.`,
      }
    : {
        warning: true,
        text: `A health check is due: ${count}. Tell the owner when you finish. docs/health-check.md says who does it and how.`,
      };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let result;
  try {
    const { checks } = readResults(
      readFileSync("docs/health-check.md", "utf8"),
    );
    result = verdict(mergedSince(lastCommit(checks)));
  } catch (error) {
    const reason = String(error?.message ?? error).split("\n")[0];
    result = {
      warning: true,
      text: `Cannot tell whether a health check is due: ${reason}.`,
    };
  }
  // GitHub shows a line like this on the run and on the pull request.
  const loud = process.env.GITHUB_ACTIONS && result.warning;
  console.log(`${loud ? "::warning title=Health check::" : ""}${result.text}`);
}
