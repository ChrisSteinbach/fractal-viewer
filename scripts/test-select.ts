/** Which tests a change can reach. Policy and measurements:
 * docs/ci-test-selection.md.
 *
 * A test file runs when its import closure holds a changed file, when anything
 * in that closure reads the disk or spawns a process (its inputs are then not
 * imports), or when the closure cannot be walked. A change to configuration or
 * to this selector runs everything. Nothing here is a hand-kept list of tests.
 *
 *   node scripts/test-select.ts                 run what the diff reaches
 *   node scripts/test-select.ts --list          print it instead
 *   node scripts/test-select.ts --app           can the diff reach the built app?
 *   --base=REF   compare against REF (default: see startOfChange below);
 *                --all runs everything.
 *   Arguments after `--` go to vitest.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { importClosure, imports } from "./gpu-ci-impact.ts";
import type { SourceTree } from "./gpu-ci-impact.ts";
import { lastPassed } from "./last-passed.ts";

/** Vitest's `include`, as a predicate. */
const isTest = (file: string): boolean =>
  /^src\/.*\.test\.ts$/.test(file) || /^scripts\/[^/]+\.test\.ts$/.test(file);

/** Changes whose reach no import graph shows. */
const RUNS_EVERYTHING = [
  /^package(-lock)?\.json$/,
  /^\.nvmrc$/,
  /^(vite|vitest)(\.[\w-]+)?\.config\.ts$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^\.github\/workflows\/ci\.yml$/,
  // Selection's own machinery: a commit that edits what may be skipped does
  // not also get to skip.
  /^scripts\/(test-select|gpu-ci-impact|last-passed)\.ts$/,
];

const DISK_OR_PROCESS = /^(node:)?(fs|fs\/promises|child_process)$/;
const moduleFile = /\.[cm]?[jt]sx?$/;

export interface Selection {
  /** True when the whole suite runs, with `reason` saying why. */
  all: boolean;
  tests: string[];
  total: number;
  reason: string;
}

export function selectTests(tree: SourceTree, changed: string[]): Selection {
  const every = [...tree.files].filter(isTest).sort();
  const total = every.length;
  const global = changed.find((file) =>
    RUNS_EVERYTHING.some((pattern) => pattern.test(file)),
  );
  if (global)
    return {
      all: true,
      tests: every,
      total,
      reason: `${global} can affect any test`,
    };

  const dirty = new Set(changed);
  const edges = new Map<string, string[]>();
  const edgesOf = (file: string): string[] => {
    let found = edges.get(file);
    if (!found) {
      found = imports(file, tree.read(file));
      edges.set(file, found);
    }
    return found;
  };
  const tests = every.filter((test) => {
    try {
      const closure = [...importClosure(tree, test, edges)];
      return (
        closure.some((file) => dirty.has(file)) ||
        closure.some(
          (file) =>
            moduleFile.test(file) &&
            edgesOf(file).some((spec) => DISK_OR_PROCESS.test(spec)),
        )
      );
    } catch {
      // Unresolvable or unanalysable: unknown always runs. A deleted module
      // that something still imports lands here, and fails where it should.
      return true;
    }
  });
  return {
    all: false,
    tests,
    total,
    reason: `${changed.length} changed file(s)`,
  };
}

/** Whether a change can alter the built app or the panel gate's verdict on it.
 * Stated as what CANNOT, so a new kind of file runs the gate. */
export function reachesApp(changed: string[]): boolean {
  const cannot = (file: string): boolean =>
    file.startsWith("docs/") ||
    file.endsWith(".md") ||
    file.startsWith(".beads/") ||
    file.endsWith(".test.ts") ||
    (file.startsWith("scripts/") &&
      !file.startsWith("scripts/lib/") &&
      file !== "scripts/panel-contrast.verify.mjs" &&
      file !== "scripts/webgl-under-xvfb.probe.mjs") ||
    (file.startsWith(".github/") && file !== ".github/workflows/ci.yml");
  return !changed.every(cannot);
}

const git = (...args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const nulList = (...args: string[]): string[] =>
  git(...args)
    .split("\0")
    .filter(Boolean);

/** The working tree, so a local run sees uncommitted and untracked work; in CI
 * that is simply the checkout. */
function workingTree(): SourceTree {
  const files = new Set(
    nulList(
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
    ).filter((file) => existsSync(file)),
  );
  return { files, read: (file) => readFileSync(file, "utf8") };
}

/** The commit that a change starts from: where the branch left main, a pull
 * request's base, or after a merge the last commit of main that passed. */
export function startOfChange(): string | undefined {
  const path = process.env.GITHUB_EVENT_PATH;
  if (!path) return git("merge-base", "origin/main", "HEAD").trim();
  const event = JSON.parse(readFileSync(path, "utf8")) as {
    pull_request?: { base: { sha: string } };
  };
  return event.pull_request?.base.sha ?? lastPassed("ci.yml");
}

/** Changed paths, or undefined when there is no usable baseline (nothing passed
 * yet, a rewritten branch, a shallow clone) — which runs everything. */
function changedSince(base: string | undefined): string[] | undefined {
  try {
    const ref = base ?? startOfChange();
    if (!ref) throw new Error("GitHub names no commit of main that passed");
    const sha = git("rev-parse", "--verify", `${ref}^{commit}`).trim();
    return [
      ...nulList("diff", "--no-renames", "--name-only", "-z", sha, "--"),
      ...nulList("ls-files", "-z", "--others", "--exclude-standard"),
    ];
  } catch (error) {
    console.error(`no usable baseline: ${String(error).split("\n")[0]}`);
    return undefined;
  }
}

function main(argv: string[]): number {
  const split = argv.indexOf("--");
  const own = split < 0 ? argv : argv.slice(0, split);
  const passThrough = split < 0 ? [] : argv.slice(split + 1);
  for (const arg of own)
    if (!/^--(list|app|all|base=.+)$/.test(arg))
      throw new Error(`Unknown argument: ${arg}`);
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));
  const base = own.find((arg) => arg.startsWith("--base="))?.slice(7);
  const changed = own.includes("--all") ? undefined : changedSince(base);

  if (own.includes("--app")) {
    const reached = changed === undefined || reachesApp(changed);
    console.log(`the change ${reached ? "can" : "cannot"} reach the built app`);
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `reached=${reached}\n`);
    return 0;
  }

  const tree = workingTree();
  let selection: Selection;
  if (changed === undefined) {
    const every = [...tree.files].filter(isTest).sort();
    selection = {
      all: true,
      tests: every,
      total: every.length,
      reason: own.includes("--all") ? "--all" : "no usable baseline",
    };
  } else selection = selectTests(tree, changed);

  const headline = `Tests: ${selection.tests.length} of ${selection.total} files (${selection.reason})`;
  console.log(headline);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${headline}\n\n${selection.all ? "" : selection.tests.map((test) => `- ${test}`).join("\n")}\n`,
    );
  if (own.includes("--list")) {
    console.log(selection.tests.join("\n"));
    return 0;
  }
  // An empty filter list would mean "everything" to vitest.
  if (selection.tests.length === 0) return 0;
  const result = spawnSync(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      ...(selection.all ? [] : selection.tests),
      ...passThrough,
    ],
    { stdio: "inherit" },
  );
  return result.status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
