import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksThatRun } from "./lib/gate-registry.mjs";
import { runStep } from "./workflow-step.fixture.ts";

describe("the run after a merge", () => {
  it("has a job for every check that belongs to it", () => {
    const outputs = join(mkdtempSync(join(tmpdir(), "checks-")), "outputs");
    runStep("browser-checks", "List the checks", { GITHUB_OUTPUT: outputs });
    expect(readFileSync(outputs, "utf8")).toBe(
      `checks=${JSON.stringify(checksThatRun("merge"))}\n`,
    );
  });
});
