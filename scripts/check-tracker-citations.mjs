#!/usr/bin/env node
/**
 * Commit-time tracker-citation check (lint-staged runs it on every staged
 * file). Fails on any tracker id not spelled as open work — the rule and its
 * one definition are in `lib/tracker-citations.mjs`. Where `bd` is reachable
 * it also asks the tracker whether each `open: fr-<id>` is STILL open, since
 * closing an item means deleting its reference; without a tracker that half
 * is skipped with a note, never read as a pass.
 *
 *   node scripts/check-tracker-citations.mjs <file>...   # lint-staged
 *   node scripts/check-tracker-citations.mjs --all       # every tracked file
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  findTrackerCitations,
  formatViolations,
  looksBinary,
  trackerCitationViolations,
} from "./lib/tracker-citations.mjs";

const args = process.argv.slice(2);
const paths = args.includes("--all")
  ? execFileSync("git", ["ls-files", "-z"])
      .toString()
      .split("\0")
      .filter(Boolean)
  : args;

const files = paths.flatMap((path) => {
  try {
    return [{ path, text: readFileSync(path, "utf8") }];
  } catch {
    return [];
  }
});

let failed = false;
const violations = trackerCitationViolations(files);
if (violations.length > 0) {
  console.error(formatViolations(violations));
  failed = true;
}

/** `bd show <id> --json`'s status, or null when the tracker is unreachable. */
function trackerStatus(id) {
  try {
    const raw = JSON.parse(
      execFileSync("bd", ["show", id, "--json"], {
        stdio: ["ignore", "pipe", "ignore"],
      }).toString(),
    );
    const issue = Array.isArray(raw) ? raw[0] : raw;
    return issue?.status ?? "missing";
  } catch (err) {
    return err?.code === "ENOENT" ? null : "missing";
  }
}

for (const { path, text } of files) {
  if (looksBinary(text)) continue;
  for (const c of findTrackerCitations(text)) {
    if (!c.openWork) continue;
    const status = trackerStatus(c.id);
    if (status === null) {
      console.warn(
        `tracker unreachable: ${path}:${c.line} cites ${c.id} as open work, status not checked`,
      );
    } else if (status === "closed" || status === "missing") {
      console.error(
        `${path}:${c.line}  ${c.id} is ${status} — closing an item means deleting its reference`,
      );
      failed = true;
    }
  }
}

process.exit(failed ? 1 : 0);
