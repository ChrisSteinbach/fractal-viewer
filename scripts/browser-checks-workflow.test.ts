import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checksThatRun } from "./lib/gate-registry.mjs";
import { runStep } from "./workflow-step.fixture.ts";

describe("the night run", () => {
  it("has a job for every night check", () => {
    const outputs = join(mkdtempSync(join(tmpdir(), "checks-")), "outputs");
    runStep("browser-checks", "List the checks", { GITHUB_OUTPUT: outputs });
    expect(readFileSync(outputs, "utf8")).toBe(
      `checks=${JSON.stringify(checksThatRun("night"))}\n`,
    );
  });
});
