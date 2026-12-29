/** The rules of `npm run gate:affected`, without git or disk: which browser checks
 * to run for a change. */
import { posix } from "node:path";
import { GATES } from "./gate-registry.mjs";

/** A list that nobody runs protects nothing. This tool used to name all 77 checks
 * for five changes in twelve. The run after the merge and the health check miss
 * none. */
export const NAMED_AT_MOST = 5;

export const covers = (check, file) =>
  !file.includes(".test.") &&
  check.covers.some((prefix) => file.startsWith(`src/${prefix}`));

/**
 * A script and the scripts it is made of. CI has a stricter walker, which gives up
 * at any import it cannot resolve, because a gap there would skip a test.
 *
 * @param {string} file
 * @param {(file: string) => string | undefined} read Nothing for a file that is
 *   not there.
 * @param {Set<string>} [found]
 */
export function madeOf(file, read, found = new Set()) {
  const source = found.has(file) ? undefined : read(file);
  if (source === undefined) return found;
  found.add(file);
  for (const [, from] of source.matchAll(/\bfrom "(\.[^"]+)"/g)) {
    const imported = posix.join(posix.dirname(file), from);
    if (imported.startsWith("scripts/")) madeOf(imported, read, found);
  }
  return found;
}

/**
 * The checks of one kind that a change reaches, the narrowest first: the fewer
 * files a check covers, the more it says about each.
 *
 * @param {"merge" | "card"} when
 * @param {readonly string[]} changed Repository paths.
 * @param {readonly string[]} sources Every file under src/.
 * @param {(name: string) => ReadonlySet<string>} scriptsOf What a check's own
 *   script is made of.
 */
export function affectedChecks(when, changed, sources, scriptsOf) {
  return Object.entries(GATES)
    .filter(([, check]) => check.runs.includes(when))
    .map(([name, check]) => {
      const scripts = scriptsOf(name);
      return {
        name,
        because: changed.filter(
          (file) => covers(check, file) || scripts.has(file),
        ),
        breadth: sources.filter((file) => covers(check, file)).length,
      };
    })
    .filter(({ because }) => because.length > 0)
    .sort((a, b) => a.breadth - b.breadth || a.name.localeCompare(b.name));
}
