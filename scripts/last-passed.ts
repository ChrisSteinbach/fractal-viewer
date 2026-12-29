/**
 * THE NEWEST COMMIT OF MAIN ON WHICH A WORKFLOW PASSED. A run after a merge checks
 * what is new since then, and not since the commit before the merge. So the next run
 * makes up for one that was red or called off.
 *
 *   node scripts/last-passed.ts <workflow file>
 *
 * Prints nothing when there is no such commit, or when GitHub does not say.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function lastPassed(workflow: string): string | undefined {
  try {
    const answer = execFileSync(
      "gh",
      [
        "api",
        `repos/{owner}/{repo}/actions/workflows/${workflow}/runs?branch=main&status=success&per_page=1`,
        "--jq",
        ".workflow_runs[].head_sha",
      ],
      { encoding: "utf8", stdio: "pipe", timeout: 10_000 },
    );
    return answer.trim() || undefined;
  } catch {
    return undefined;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(lastPassed(process.argv[2]) ?? "");
