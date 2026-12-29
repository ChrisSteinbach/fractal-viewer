import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPARED, ROSTER_FILE } from "./gpu-ci-impact";

describe("GPU planner against real git history", () => {
  const script = fileURLToPath(new URL("./gpu-ci-plan.mjs", import.meta.url));
  let dir: string;
  let base: string;
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const write = (file: string, text: string) =>
    writeFileSync(join(dir, file), text);
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gpu-impact-"));
    mkdirSync(join(dir, "src/app/gpu-bench"), { recursive: true });
    mkdirSync(join(dir, "scripts"));
    write("package.json", "{}");
    for (const root of Object.values(COMPARED).flat()) write(root, "");
    write(COMPARED.flame[0], 'import "./flame-scenarios";');
    write(
      ROSTER_FILE,
      'const SCENARIOS = [{name:"a",kind:"3d"},{name:"b",kind:"4d"}];',
    );
    write("src/app/panel.ts", 'export const title = "First title";');
    git("init", "-q");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "user.name", "Fixture");
    git("config", "core.hooksPath", "/dev/null");
    git("add", ".");
    git("commit", "-qm", "base");
    base = git("rev-parse", "HEAD");
    write("src/app/panel.ts", 'export const title = "Updated title";');
    git("commit", "-qam", "panel edit");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  function plan(...args: string[]) {
    execFileSync(process.execPath, [script, ...args], {
      cwd: dir,
      env: { ...process.env, GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" },
      stdio: "pipe",
    });
    return JSON.parse(
      readFileSync(join(dir, "gpu-ci-plan.json"), "utf8"),
    ) as Record<string, any>;
  }
  it("compares nothing for a UI edit", () => {
    const { compared, matrix } = plan(`--base=${base}`);
    expect(compared).toEqual([]);
    expect(matrix.include).toEqual([]);
  });
  it("does not forget sensitive work when a later commit edits only UI", () => {
    write(
      ROSTER_FILE,
      'const SCENARIOS = [{name:"new-a",kind:"3d"},{name:"b",kind:"4d"}];',
    );
    git("commit", "-qam", "sensitive edit");
    write("src/app/panel.ts", 'export const title = "Third title";');
    git("commit", "-qam", "later UI edit");
    expect(plan(`--base=${base}`).compared).toEqual(["flame"]);
  });
  it("fails closed when an imported symlink could hide a transitive dependency", () => {
    symlinkSync("../panel.ts", join(dir, "src/app/gpu-bench/link.ts"));
    write(
      ROSTER_FILE,
      'import "./link"; const SCENARIOS = [{name:"a",kind:"3d"},{name:"b",kind:"4d"}];',
    );
    git("add", ".");
    git("commit", "-qm", "import symlink");
    const before = git("rev-parse", "HEAD");
    write("src/app/panel.ts", 'export const title = "Linked source changed";');
    git("commit", "-qam", "linked dependency edit");
    expect(plan(`--base=${before}`).compared).toEqual(["flame"]);
  });
  it("compares everything without a base, or with one that is not there", () => {
    // Two scenarios, Glass and Real light.
    expect(plan().matrix.include).toHaveLength(4);
    expect(plan(`--base=${"0".repeat(40)}`).matrix.include).toHaveLength(4);
  });
});

describe("GPU planner against this checkout", () => {
  // It walks everything that the comparison is made of: 4.6s on the development
  // machine, against vitest's 5s.
  it("can tell what an independent change is, and does not give up", () => {
    // One file that the walker refuses, anywhere in there, and every change gets the
    // whole comparison for "analysis uncertainty". That happened twice, and nobody saw
    // it: nothing was wrong, only slow. No difference at all, never the last commit's,
    // so that the answer hangs on the checkout alone.
    const { reasons } = JSON.parse(
      execFileSync(
        process.execPath,
        ["scripts/gpu-ci-plan.mjs", "--base=HEAD", "--head=HEAD"],
        {
          cwd: join(import.meta.dirname, ".."),
          encoding: "utf8",
          env: { ...process.env, GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" },
        },
      ),
    ) as { reasons: Record<string, string[]> };
    expect(reasons).toEqual({ flame: [], glass: [], "real-light": [] });
  }, 60_000);
});
