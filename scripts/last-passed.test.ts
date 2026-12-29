import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ghWith, programs } from "./workflow-step.fixture.ts";

describe("the last commit that passed", () => {
  const ask = (gh: string) =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, "last-passed.ts"), "ci.yml"],
      { encoding: "utf8", env: { PATH: programs({ gh }) } },
    );

  it("is that of the newest green run", () => {
    expect(ask(ghWith([{ head_sha: "abc123" }]))).toBe("abc123\n");
  });

  it("is nothing when there is none, or when GitHub gives no answer", () => {
    expect(ask(ghWith([]))).toBe("\n");
    expect(ask("echo '{}'; exit 1")).toBe("\n");
  });
});
