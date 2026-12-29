#!/usr/bin/env node
/** What the graphics comparison has to compare (docs/gpu-agreement-ci.md).
 *
 *   node scripts/gpu-ci-plan.mjs [--base=<commit>] [--head=<commit>]
 *
 * With a base: everything if something between the two can reach the kernels, or if
 * that cannot be told, and nothing otherwise. Without one: everything. */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import {
  ROSTER_FILE,
  fullMatrix,
  scenarioRoster,
  selectImpact,
  shardMinutes,
} from "./gpu-ci-impact.ts";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
function tree(ref) {
  // Resolve first: refs are data, never shell text or git options.
  const sha = git("rev-parse", "--verify", `${ref}^{commit}`).trim();
  const entries = git("ls-tree", "-r", "-z", sha).split("\0").filter(Boolean);
  const modes = new Map(
    entries.map((entry) => [
      entry.slice(entry.indexOf("\t") + 1),
      entry.split(" ")[0],
    ]),
  );
  const files = new Set(modes.keys());
  const cache = new Map();
  return {
    files,
    read(file) {
      if (!["100644", "100755"].includes(modes.get(file)))
        throw new Error(`unsupported symlink/submodule: ${file}`);
      if (!cache.has(file)) cache.set(file, git("show", `${sha}:${file}`));
      return cache.get(file);
    },
  };
}

const args = process.argv.slice(2);
const value = (name) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
for (const arg of args)
  if (!/^--(base|head)=.+$/.test(arg))
    throw new Error(`Unknown argument: ${arg}`);
const headRef = value("head") ?? "HEAD";
const baseRef = value("base");

const roster = scenarioRoster(readFileSync(ROSTER_FILE, "utf8"));
let impact = {
  full: true,
  groups: ["flame-3d", "flame-4d"],
  reasons: ["no commit to compare with"],
};
if (baseRef) {
  try {
    const headSha = git("rev-parse", "--verify", `${headRef}^{commit}`).trim();
    const baseSha = git("rev-parse", "--verify", `${baseRef}^{commit}`).trim();
    const changed = git(
      "diff",
      "--no-renames",
      "--name-only",
      "-z",
      baseSha,
      headSha,
      "--",
    )
      .split("\0")
      .filter(Boolean);
    impact = selectImpact(tree(baseSha), tree(headSha), changed);
  } catch (error) {
    impact.reasons = [`unavailable baseline/diff: ${String(error)}`];
  }
}
const plan = {
  ...impact,
  head: headRef,
  base: baseRef ?? null,
  roster,
  // Heaviest first, from the committed measurements (see fullMatrix).
  matrix: {
    include: impact.full
      ? fullMatrix(
          roster,
          shardMinutes(
            readFileSync(
              new URL("./gpu-ci-shard-minutes.json", import.meta.url),
              "utf8",
            ),
          ),
        )
      : [],
  },
};
writeFileSync("gpu-ci-plan.json", JSON.stringify(plan, null, 2) + "\n");
console.log(JSON.stringify(plan, null, 2));
if (process.env.GITHUB_OUTPUT)
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `full=${impact.full}\nmatrix=${JSON.stringify(plan.matrix)}\n`,
  );
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `Graphics comparison: **${impact.full ? "everything, 3D and 4D" : "nothing, the change cannot reach it"}**\n\n${impact.reasons.map((reason) => `- ${reason}`).join("\n")}\n\n${plan.matrix.include.length} jobs, for ${roster.length} scenarios of Flame, Glass and Real light.\n`,
  );
