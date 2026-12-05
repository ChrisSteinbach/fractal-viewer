/**
 * THE CODEBASE MUST NOT CITE THE TRACKER (AGENTS.md, "Issue Tracking"): a
 * bead id is not a stable foreign key, so a tracked file that names one
 * dangles the day the item closes or the tracker is replaced. This module is
 * the ONE definition of what counts as a citation; `tracker-citations.test.ts`
 * (every tracked file, in `npm test` and CI) and
 * `check-tracker-citations.mjs` (staged files at commit, via lint-staged)
 * both import it.
 *
 * Two forms are allowed:
 *  - a placeholder made only of x's (`fr-xxxx`), which writes ABOUT the
 *    practice without naming an item;
 *  - OPEN work, spelled `open: fr-<id>` — the one exception AGENTS.md
 *    grants, a comment naming the open item it waits on. Closing the item
 *    means deleting the reference; the commit-time check asks the tracker
 *    whether each one is still open when `bd` is reachable (CI has no
 *    tracker, so there the spelling alone is checked).
 */

/** A tracker id: `fr-` plus 3-6 lowercase alphanumerics, then any `.N`
 * child suffixes. Word-bounded on both sides so `xfr-abc` and
 * `fr-abcdefgh` are not ids. */
export const TRACKER_ID = /\bfr-[a-z0-9]{3,6}(?:\.\d+)*\b/g;

/** `fr-xxx` … `fr-xxxxxx`: a placeholder, never an item. */
const PLACEHOLDER = /^fr-x{3,6}$/;

/** The open-work spelling: the id directly after `open: `. */
const OPEN_WORK_PREFIX = "open: ";

/**
 * Every tracker id in `text`, with its 1-based line and whether it is
 * spelled as open work. Placeholders are not returned.
 * @param {string} text
 * @returns {{ line: number, id: string, openWork: boolean, excerpt: string }[]}
 */
export function findTrackerCitations(text) {
  const found = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const m of line.matchAll(TRACKER_ID)) {
      const id = m[0];
      if (PLACEHOLDER.test(id)) continue;
      const before = line.slice(
        Math.max(0, m.index - OPEN_WORK_PREFIX.length),
        m.index,
      );
      found.push({
        line: i + 1,
        id,
        openWork: before === OPEN_WORK_PREFIX,
        excerpt: line.trim().slice(0, 160),
      });
    }
  }
  return found;
}

/** A NUL in the first 8 KB means binary: skipped, as `git grep -I` does. */
export function looksBinary(text) {
  return text.slice(0, 8192).includes("\u0000");
}

/**
 * The violation report for a set of `{ path, text }` files: every citation
 * that is not spelled as open work.
 * @param {{ path: string, text: string }[]} files
 */
export function trackerCitationViolations(files) {
  const out = [];
  for (const { path, text } of files) {
    if (looksBinary(text)) continue;
    for (const c of findTrackerCitations(text)) {
      if (!c.openWork) out.push({ path, ...c });
    }
  }
  return out;
}

/** The message a violation list prints: where, which id, and the fix. */
export function formatViolations(violations) {
  return [
    `${violations.length} tracker citation(s) — the codebase must not cite the tracker (AGENTS.md, "Issue Tracking"):`,
    ...violations.map((v) => `  ${v.path}:${v.line}  ${v.id}  ${v.excerpt}`),
    "Write what the item decided or measured in the project's own words instead.",
    "Only OPEN work the code waits on may be named, spelled `open: fr-<id>`.",
  ].join("\n");
}
