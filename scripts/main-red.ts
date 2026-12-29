/**
 * IS MAIN RED? What takes longer than a merge should wait for runs on main after
 * it, and a part of it at night (docs/gates.md). Nobody waits for those runs, so
 * this says when one has failed. It follows `npm test` and stands on every pull
 * request's run. It never fails itself: a red main is no fault of the change at
 * hand, and holds up nothing.
 */
import { execFileSync } from "node:child_process";

interface Run {
  name: string;
  path: string;
  event: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  html_url: string;
}

/** The workflows that are asked, and whether a merge has them check only what is new
 * since the last commit that passed. Such a run makes up for the red one of an
 * earlier merge, but not for a red one that checked everything. */
const ONLY_WHAT_IS_NEW = new Map([
  ["ci.yml", true],
  ["gpu-agreement.yml", true],
  ["browser-checks.yml", false],
]);

/** The last run that says something. One that was called off does not, once a newer
 * one took its place. With none after it, somebody stopped it or it ran out of time. */
const verdict = (runs: readonly Run[]): Run | undefined =>
  runs.find(
    ({ status, conclusion }, i) =>
      status === "completed" && (conclusion !== "cancelled" || i === 0),
  );

/** What has to be mended.
 * @param runs of main, the newest first */
function failed(runs: readonly Run[]): Run[] {
  return [...ONLY_WHAT_IS_NEW].flatMap(([file, some]) => {
    const own = runs.filter(({ path }) => path.endsWith(`/${file}`));
    const isPart = ({ event }: Run) => some && event === "push";
    const whole = verdict(own.filter((run) => !isPart(run)));
    // A green run of everything makes up for whatever was merged before it.
    const newer =
      whole?.conclusion === "success" ? own.slice(0, own.indexOf(whole)) : own;
    return [verdict(newer.filter(isPart)), whole].filter(
      (run) => run !== undefined && run.conclusion !== "success",
    ) as Run[];
  });
}

function state(): { red: boolean; text: string } {
  let runs: Run[];
  try {
    const answer = execFileSync(
      "gh",
      [
        "api",
        "repos/{owner}/{repo}/actions/runs?branch=main&per_page=100&exclude_pull_requests=true",
        "--jq",
        ".workflow_runs | map({name, path, event, status, conclusion, head_sha, html_url})",
      ],
      { encoding: "utf8", stdio: "pipe", timeout: 10_000 },
    );
    runs = JSON.parse(answer) as Run[];
  } catch {
    return { red: false, text: "GitHub does not say whether main is red." };
  }
  const red = failed(runs);
  if (red.length === 0)
    return {
      red: false,
      text: "Main is green, as far as its runs are through.",
    };
  const which = red.map(
    ({ name, conclusion, head_sha, html_url }) =>
      `${name}, ${conclusion ?? "unknown"} on ${head_sha.slice(0, 8)}, ${html_url}`,
  );
  return {
    red: true,
    text: `Main is red: ${which.join("; ")}. Mend or revert that before other work goes on.`,
  };
}

const { red, text } = state();
// GitHub shows a line like this on the run and on the pull request.
const loud = red && process.env.GITHUB_ACTIONS;
console.log(`${loud ? "::warning title=Main is red::" : ""}${text}`);
