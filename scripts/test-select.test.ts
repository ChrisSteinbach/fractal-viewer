import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { reachesApp, selectTests, startOfChange } from "./test-select";
import type { SourceTree } from "./gpu-ci-impact";
import { ghWith, programs } from "./workflow-step.fixture.ts";

function tree(changes: Record<string, string | null> = {}): SourceTree {
  const files: Record<string, string> = {
    "src/math.ts": "export const x = 1;",
    "src/mid.ts": 'export * from "./math";',
    "src/panel.ts": "export const label = 'hello';",
    "src/math.test.ts": 'import "./mid";',
    "src/panel.test.ts": 'import "./panel";',
    "scripts/css.test.ts": 'import { readFileSync } from "node:fs";',
    "scripts/helper.ts": 'import "node:child_process";',
    "scripts/plan.test.ts": 'import "./helper";',
    "src/loader.test.ts": 'import.meta.glob("./*.ts");',
    "docs/guide.md": "Guide",
  };
  for (const [file, source] of Object.entries(changes)) {
    if (source === null) delete files[file];
    else files[file] = source;
  }
  return {
    files: new Set(Object.keys(files)),
    read: (file) => files[file],
  };
}

/** What runs whatever changed: two disk readers and an unwalkable file. */
const ALWAYS = [
  "scripts/css.test.ts",
  "scripts/plan.test.ts",
  "src/loader.test.ts",
];

describe("what a change starts from", () => {
  /** In a run of CI after this event, when GitHub knows of these green runs. */
  const start = (event: object, ...green: object[]) => {
    const path = join(mkdtempSync(join(tmpdir(), "event-")), "event.json");
    writeFileSync(path, JSON.stringify(event));
    vi.stubEnv("GITHUB_EVENT_PATH", path);
    vi.stubEnv("PATH", programs({ gh: ghWith(green) }));
    return startOfChange();
  };
  afterEach(() => vi.unstubAllEnvs());

  it("is the base of the pull request", () => {
    expect(start({ pull_request: { base: { sha: "base" } } })).toBe("base");
  });

  it("is, after a merge, the last commit that passed and not the one before", () => {
    expect(start({ before: "red" }, { head_sha: "green" })).toBe("green");
    expect(start({ before: "red" })).toBeUndefined();
  });
});

describe("unit test selection", () => {
  it("runs only the unconditional tests for a documentation change", () => {
    expect(selectTests(tree(), ["docs/guide.md"]).tests).toEqual(ALWAYS);
  });

  it("adds the test whose imports reach a changed module, transitively", () => {
    expect(selectTests(tree(), ["src/math.ts"]).tests).toEqual(
      [...ALWAYS, "src/math.test.ts"].sort(),
    );
  });

  it("adds a changed or new test file", () => {
    const head = tree({ "src/new.test.ts": "export {};" });

    expect(selectTests(head, ["src/new.test.ts"]).tests).toContain(
      "src/new.test.ts",
    );
  });

  it("runs the importer of a module that was deleted from under it", () => {
    const head = tree({ "src/math.ts": null });

    expect(selectTests(head, ["src/math.ts"]).tests).toContain(
      "src/math.test.ts",
    );
  });

  it.each([
    "package.json",
    "package-lock.json",
    ".nvmrc",
    "vite.config.ts",
    "vitest.config.ts",
    "tsconfig.json",
    "scripts/tsconfig.json",
    ".github/workflows/ci.yml",
    "scripts/test-select.ts",
    "scripts/gpu-ci-impact.ts",
  ])("runs everything when %s changes", (file) => {
    const selection = selectTests(tree(), [file]);

    expect(selection.all).toBe(true);
    expect(selection.tests).toHaveLength(selection.total);
  });

  it(
    "leaves the panel's tests out of an unrelated change to this checkout",
    // The walk parses the panel tests' whole import closure (140 files), which
    // is the point of the case. It takes 1.5 to 3.5 s alone and overran
    // vitest's 5 s default inside a full npm test (5.2 s measured).
    { timeout: 30_000 },
    () => {
      // Together these take over a minute. They stay selectable only while
      // they read nothing off disk; a file reader added to one of them puts it
      // on every run, and one added to their fixture puts them all there.
      const root = new URL("..", import.meta.url);
      const read = (file: string) => readFileSync(new URL(file, root), "utf8");
      const checkout = execFileSync(
        "git",
        ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        { cwd: root, encoding: "utf8" },
      )
        .split("\0")
        .filter((file) => file && existsSync(new URL(file, root)));
      const panel = checkout.filter(
        (file) =>
          /^src\/app\/ui[\w-]*\.test\.ts$/.test(file) &&
          read(file).includes('from "./ui-panel.fixture"'),
      );
      expect(panel).toContain("src/app/ui.test.ts");
      expect(panel.length).toBeGreaterThan(10);
      const kept = ["src/app/style.test.ts", ...panel];

      const selection = selectTests(
        {
          files: new Set(
            checkout.filter(
              (file) => !file.endsWith(".test.ts") || kept.includes(file),
            ),
          ),
          read,
        },
        ["src/app/style.css"],
      );

      expect(selection.tests).toEqual(["src/app/style.test.ts"]);
    },
  );
});

describe("app reach", () => {
  it.each([
    "src/app/style.css",
    "src/app/index.html",
    "src/fractal/affine.ts",
    "scripts/panel-contrast.verify.mjs",
    "scripts/lib/dist-freshness.mjs",
    ".github/workflows/ci.yml",
    "package-lock.json",
    "something-new.toml",
  ])("counts %s as able to reach the built app", (file) => {
    expect(reachesApp(["docs/a.md", file])).toBe(true);
  });

  it("does not count documentation, tests, other gates or other workflows", () => {
    expect(
      reachesApp([
        "docs/a.md",
        "AGENTS.md",
        "src/app/ui.test.ts",
        "scripts/surface-camera-keep.verify.mjs",
        ".github/workflows/deploy.yml",
      ]),
    ).toBe(false);
  });
});

describe("CI wiring", () => {
  const ci = parse(
    readFileSync(
      new URL("../.github/workflows/ci.yml", import.meta.url),
      "utf8",
    ),
  ) as Record<string, any>;
  type Step = { run?: string; if?: string };
  const testSteps = ci.jobs.test.steps as Step[];

  it("runs the selection on a PR or push and everything, covered, otherwise", () => {
    const selected = testSteps.find(
      (step) => step.run === "node scripts/test-select.ts",
    );
    const full = testSteps.find((step) =>
      step.run?.startsWith("npm run test:coverage"),
    );

    expect(selected?.if).toBe(
      "github.event_name == 'pull_request' || github.event_name == 'push'",
    );
    expect(full?.if).toBe(
      "github.event_name != 'pull_request' && github.event_name != 'push'",
    );
    expect(ci.on.schedule).toHaveLength(1);
  });

  it("gives each main push its own run, so none is cancelled untested", () => {
    expect(ci.concurrency.group).toBe(
      "ci-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    );
  });
});
