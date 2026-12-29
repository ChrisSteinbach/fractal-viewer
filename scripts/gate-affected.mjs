#!/usr/bin/env node
/**
 * `npm run gate:affected`: the browser checks to run by hand for what this branch
 * changes. The rule they follow is in docs/gates.md, what each covers in
 * lib/gate-registry.mjs, and the choice in lib/affected-checks.mjs.
 *
 *   npm run gate:affected                      the work tree against origin/main
 *   npm run gate:affected -- --base=<ref> --head=<ref>
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  affectedChecks,
  madeOf,
  NAMED_AT_MOST,
} from "./lib/affected-checks.mjs";
import { gateArgs } from "./lib/gate-args.mjs";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 26 })
    .split("\n")
    .filter(Boolean);

const args = gateArgs(["base", "head"]);
const base = String(args.get("base") ?? "origin/main");
const head = args.get("head");
const changed = head
  ? git("diff", "--name-only", base, String(head))
  : [
      ...git("diff", "--name-only", ...git("merge-base", base, "HEAD")),
      ...git("ls-files", "--others", "--exclude-standard"),
    ];

const sources = git("ls-files", "-co", "--exclude-standard", "src");
const read = (file) =>
  existsSync(file) ? readFileSync(file, "utf8") : undefined;
const scriptsOf = (name) => madeOf(`scripts/${name}.verify.mjs`, read);

const say = (checks, heading, mode) => {
  if (checks.length === 0) return;
  const named = checks.slice(0, NAMED_AT_MOST);
  console.log(`\n${heading}`);
  for (const { name, because } of named)
    console.log(
      `  ${name}: ${because.slice(0, 3).join(", ")}${because.length > 3 ? ` and ${because.length - 3} more` : ""}`,
    );
  if (checks.length > named.length)
    console.log(`  (${checks.length - named.length} broader ones left out)`);
  console.log(
    `  npm run verify -- --mode=${mode} ${named.map(({ name }) => name).join(" ")}`,
  );
};

const card = affectedChecks("card", changed, sources, scriptsOf);
say(card, "Before the merge, on a real graphics card:", "x11::0");
say(
  affectedChecks("merge", changed, sources, scriptsOf),
  "These run by themselves after the merge; by hand only to know sooner:",
  "sw",
);
if (card.length === 0) console.log("\nNo check on a graphics card is needed.");
