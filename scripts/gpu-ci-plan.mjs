#!/usr/bin/env node
/** What the graphics comparison has to compare (docs/gpu-agreement-ci.md).
 *
 *   node scripts/gpu-ci-plan.mjs [--base=<commit>] [--head=<commit>]
 *
 * With a base: every renderer whose kernels something between the two can reach, or
 * of which that cannot be told. Without one: all of them. */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import {
  COMPARED,
  ROSTER_FILE,
  checksFor,
  reasonsToCompare,
  scenarioRoster,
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
    parsed: new Map(),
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
/** Why each renderer is compared: no reason, and it is not. */
const everything = (reason) =>
  Object.fromEntries(Object.keys(COMPARED).map((name) => [name, [reason]]));
function reasonsSince(base) {
  try {
    const [before, after] = [base, headRef].map((ref) =>
      git("rev-parse", "--verify", `${ref}^{commit}`).trim(),
    );
    const changed = git(
      "diff",
      "--no-renames",
      "--name-only",
      "-z",
      before,
      after,
      "--",
    )
      .split("\0")
      .filter(Boolean);
    const afterTree = tree(after);
    const beforeTree = before === after ? afterTree : tree(before);
    return Object.fromEntries(
      Object.entries(COMPARED).map(([name, roots]) => [
        name,
        reasonsToCompare(beforeTree, afterTree, changed, roots),
      ]),
    );
  } catch (error) {
    return everything(`unavailable baseline/diff: ${String(error)}`);
  }
}
const reasons = baseRef
  ? reasonsSince(baseRef)
  : everything("no commit to compare with");
const compared = Object.keys(COMPARED).filter(
  (name) => reasons[name].length > 0,
);
const minutes = shardMinutes(
  readFileSync(new URL("./gpu-ci-shard-minutes.json", import.meta.url), "utf8"),
);
const plan = {
  compared,
  reasons,
  head: headRef,
  base: baseRef ?? null,
  roster,
  // Heaviest first, from the committed measurements (see checksFor).
  matrix: { include: checksFor(compared, roster, minutes) },
};
writeFileSync("gpu-ci-plan.json", JSON.stringify(plan, null, 2) + "\n");
console.log(JSON.stringify(plan, null, 2));
if (process.env.GITHUB_OUTPUT)
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `flame=${compared.includes("flame")}`,
      `jobs=${plan.matrix.include.length}`,
      `matrix=${JSON.stringify(plan.matrix)}\n`,
    ].join("\n"),
  );
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    Object.entries(reasons)
      .map(([name, why]) =>
        why.length > 0
          ? `**${name}** is compared:\n\n${why.map((reason) => `- ${reason}`).join("\n")}\n`
          : `**${name}** is not: the change cannot reach it.\n`,
      )
      .join("\n"),
  );
