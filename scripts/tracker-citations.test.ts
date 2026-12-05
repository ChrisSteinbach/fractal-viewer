import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  findTrackerCitations,
  formatViolations,
  trackerCitationViolations,
} from "./lib/tracker-citations.mjs";

const ROOT = join(import.meta.dirname, "..");
/** Sample ids are assembled at runtime so this file never cites one. */
const PREFIX = "fr-";

describe("findTrackerCitations", () => {
  it("finds an id and its child suffix with the line it sits on", () => {
    expect(
      findTrackerCitations(`intro\nsee ${PREFIX}ab12.3 for details\n`),
    ).toMatchObject([{ line: 2, id: `${PREFIX}ab12.3`, openWork: false }]);
  });

  it("does not count an x-only placeholder", () => {
    expect(findTrackerCitations("every `see fr-xxxx` dangles")).toEqual([]);
  });

  it("marks an id spelled as open work", () => {
    expect(
      findTrackerCitations(`// waits on the port (open: ${PREFIX}k9q2)`),
    ).toMatchObject([{ id: `${PREFIX}k9q2`, openWork: true }]);
  });

  it("ignores letters glued to either side of the prefix", () => {
    expect(findTrackerCitations(`x${PREFIX}abc and ${PREFIX}abcdefgh`)).toEqual(
      [],
    );
  });
});

describe("the tracked tree", () => {
  it("cites no tracker id except as open work", () => {
    const paths = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT })
      .toString()
      .split("\0")
      .filter(Boolean);
    const files = paths.flatMap((path) => {
      try {
        return [{ path, text: readFileSync(join(ROOT, path), "utf8") }];
      } catch {
        return []; // deleted in the working tree but still in the index
      }
    });
    const violations = trackerCitationViolations(files);
    expect(violations, formatViolations(violations)).toEqual([]);
  });
});
