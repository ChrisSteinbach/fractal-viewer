#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import {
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
  if (
    !/^--(full|base=.+|head=.+|swept=[0-9a-f]{7,40}|since=[0-9a-f]{7,40})$/.test(
      arg,
    )
  )
    throw new Error(`Unknown argument: ${arg}`);
const headRef = value("head") ?? "HEAD";
// The commit whose green FULL sweep this run is reusing, if any. Supplied by
// gpu-agreement.yml's select job from scripts/gpu-ci-swept.mjs --tree, and
// only on a push event; a local `--base/--head` invocation never sets it and
// so never makes a network call from here.
const sweptSha = value("swept");
// The newest commit carrying a full sweep, for deploy's call: that call runs
// under workflow_dispatch, which otherwise forces a full sweep.
const sinceSha = value("since");
let baseRef = sinceSha ?? value("base");
let full = args.includes("--full");
const event = process.env.GITHUB_EVENT_PATH
  ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))
  : {};
if (process.env.GITHUB_EVENT_NAME === "pull_request")
  baseRef ??= event.pull_request?.base?.sha;
if (process.env.GITHUB_EVENT_NAME === "push") baseRef ??= event.before;
if (
  !sinceSha &&
  ["schedule", "workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME)
)
  full = true;

const roster = scenarioRoster(
  readFileSync("src/app/gpu-bench/main.ts", "utf8"),
);
let impact = {
  full: true,
  groups: ["flame-3d", "flame-4d"],
  reasons: ["explicit full sweep or no usable baseline"],
};
if (!full && baseRef) {
  try {
    // PR checks execute the merge tree. Comparing the base tip to that tree
    // covers the complete PR, including changes from earlier pushes.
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
if (sinceSha && !full)
  impact.reasons.unshift(
    `compared with ${sinceSha}, the newest commit carrying a full sweep`,
  );
// A TREE ALREADY SWEPT GREEN NEEDS NO SECOND SWEEP, whatever the import-graph
// analysis concluded: the tree IS the content, so the kernels in it are the
// ones that passed. Explicit `--full` (and therefore the nightly and manual
// dispatches, where environment liveness actually lives) still wins. The
// impact analysis's own reasons are kept beneath the reuse line so the
// gpu-ci-plan.json artifact still explains what the selection would have been.
if (sweptSha && !full)
  impact = {
    full: false,
    groups: [],
    reasons: [
      `reusing the full sweep already green on ${sweptSha}, whose tree is identical to this commit's`,
      ...impact.reasons,
    ],
  };

const plan = {
  ...impact,
  // Recorded structurally, not only in the prose reasons: a reader asking the
  // artifact "was this a reuse?" must not have to parse a sentence.
  swept: sweptSha && !full ? sweptSha : null,
  since: sinceSha ?? null,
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
    // THREE outcomes, not two. A reuse is NOT an independence proof — that
    // distinction is the whole point of the gate — so it must not borrow
    // independence's headline just because both end in no GPU jobs.
    `GPU selection: **${impact.full ? "full 3D + 4D agreement" : plan.swept ? `full sweep reused from ${plan.swept}; no GPU jobs` : "independent change; no GPU jobs"}**\n\n${impact.reasons.map((reason) => `- ${reason}`).join("\n")}\n\nRoster: ${roster.length} scenarios; ${plan.matrix.include.length} shards.\n`,
  );
