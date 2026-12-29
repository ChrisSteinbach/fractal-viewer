import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

export interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
}

export interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<
    string,
    { if?: string; needs?: string | string[]; steps?: Step[] }
  >;
}

/** A workflow as GitHub reads it. */
export function workflow(name: string): Workflow {
  const file = join(import.meta.dirname, `../.github/workflows/${name}.yml`);
  return parse(readFileSync(file, "utf8")) as Workflow;
}

/** Does a step's own shell script pass, and what does it print? */
export function runStep(
  name: string,
  step: string,
  env: Record<string, string> = {},
): { passed: boolean; text: string } {
  const script = Object.values(workflow(name).jobs)
    .flatMap(({ steps }) => steps ?? [])
    .find((own) => own.name === step)!.run!;
  const { status, stdout } = spawnSync("bash", ["-e", "-c", script], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { passed: status === 0, text: stdout };
}

/** A `PATH` where these programs come first, each a shell script. */
export function programs(scripts: Record<string, string>): string {
  const bin = mkdtempSync(join(tmpdir(), "bin-"));
  for (const [name, script] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return `${bin}:${process.env.PATH ?? ""}`;
}

/** `gh api <path> --jq <filter>`, for a GitHub that knows of these runs of a
 * workflow, the newest first. */
export const ghWith = (runs: readonly object[]): string =>
  `echo '${JSON.stringify({ workflow_runs: runs })}' | jq -r "$4"`;
