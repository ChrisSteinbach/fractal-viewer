/** The warm runner's rules (scripts/lib/verify-plan.mjs), the table of browser
 * checks (scripts/lib/gate-registry.mjs) and the choice that `gate:affected` makes
 * (scripts/lib/affected-checks.mjs). Nothing here launches a browser. */
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { affectedChecks, madeOf } from "./lib/affected-checks.mjs";
import { checksThatRun, GATES } from "./lib/gate-registry.mjs";
import {
  formatGateResult,
  formatUsageError,
  gateInvocation,
  lineMarksBuildCompletion,
  parseVerifyArgs,
} from "./lib/verify-plan.mjs";
import {
  browserSignature,
  launchSurfaceBrowser,
  SHARED_BROWSER_CDP_ENV,
  SHARED_BROWSER_SIG_ENV,
} from "./lib/surface-browser-runner.mjs";
import { readdirSync } from "node:fs";
import path from "node:path";

vi.mock("./lib/browser.mjs", () => ({
  chromium: {
    executablePath: () => "",
    connectOverCDP: () => Promise.resolve(fakeBrowser("shared")),
    launch: () => Promise.resolve(fakeBrowser("own")),
  },
}));
vi.mock("./lib/machine-quiet.mjs", () => ({
  quietBaseline: () => Promise.resolve(null),
  contendedReason: () => null,
}));

function fakeBrowser(whose: "shared" | "own") {
  const browser = new EventEmitter();
  return Object.assign(browser, {
    whose,
    close: () => browser.emit("disconnected"),
  });
}

const SCRIPTS_DIR = import.meta.dirname;
const URL = "https://localhost:4999";

describe("parseVerifyArgs", () => {
  it("defaults to the x11::0 mode, port 4173, no watch, no fresh", () => {
    const args = parseVerifyArgs(["surface-chaos"]);
    expect(args.mode).toBe("x11::0");
    expect(args.previewPort).toBe(4173);
    expect(args.watch).toBe(false);
    expect(args.fresh).toBe(false);
    expect(args.targets).toEqual(["surface-chaos"]);
  });

  it("accepts flags in any position and keeps targets in order", () => {
    const args = parseVerifyArgs([
      "--watch",
      "surface-chaos",
      "--mode=sw",
      "tiling-symmetry",
    ]);
    expect(args.mode).toBe("sw");
    expect(args.watch).toBe(true);
    expect(args.targets).toEqual(["surface-chaos", "tiling-symmetry"]);
  });

  it("refuses a malformed mode", () => {
    expect(() => parseVerifyArgs(["--mode=x11", "surface-chaos"])).toThrow(
      /--mode/,
    );
    expect(() => parseVerifyArgs(["--mode", "surface-chaos"])).toThrow(
      /--mode/,
    );
  });

  it("refuses a non-port --preview-port", () => {
    expect(() =>
      parseVerifyArgs(["--preview-port=0", "surface-chaos"]),
    ).toThrow(/--preview-port/);
    expect(() =>
      parseVerifyArgs(["--preview-port=big", "surface-chaos"]),
    ).toThrow(/--preview-port/);
  });

  it("refuses unknown orchestrator flags", () => {
    expect(() => parseVerifyArgs(["--tier=fast"])).toThrow(/--tier/);
  });

  it("refuses a flag-looking bare target", () => {
    expect(() => parseVerifyArgs(["--verbose"])).toThrow(/--verbose/);
  });
});

describe("a whole set", () => {
  it("--merge is every check that runs after a merge, on SwiftShader", () => {
    const args = parseVerifyArgs(["--merge"]);
    expect(args.mode).toBe("sw");
    expect(args.targets).toEqual(checksThatRun("merge"));
  });

  it("--card is every check for a real graphics card, on one", () => {
    const args = parseVerifyArgs(["--card"]);
    expect(args.mode).toBe("x11::0");
    expect(args.targets).toEqual(checksThatRun("card"));
  });

  it.each([
    ["merge", "sw"],
    ["card", "x11::0"],
  ] as const)("no %s check is left out of its own run", (runs, mode) => {
    for (const name of checksThatRun(runs))
      expect(gateInvocation(name, mode, URL).skipped, name).toBeNull();
  });
});

describe("gateInvocation", () => {
  it("tells a check its browser and its address", () => {
    expect(gateInvocation("surface-chaos", "x11::0", URL)).toEqual({
      target: "surface-chaos",
      script: "scripts/surface-chaos.verify.mjs",
      args: ["--mode=x11::0", `--url=${URL}`],
      skipped: null,
    });
  });

  it("asks a --display check for a real card only", () => {
    expect(gateInvocation("tiling-symmetry", "x11:1", URL).args).toEqual([
      "--display=1",
      `--url=${URL}`,
    ]);
    expect(gateInvocation("tiling-symmetry", "sw", URL).args).toEqual([
      `--url=${URL}`,
    ]);
  });

  it("leaves a check out of a run on the other kind of device", () => {
    expect(
      gateInvocation("surface-light-guides", "x11::0", URL).skipped,
    ).toMatch(/only on SwiftShader/);
    expect(gateInvocation("surface-light-guides", "sw", URL).args).toEqual([
      URL,
    ]);
    expect(gateInvocation("surface-teardown", "sw", URL).skipped).toMatch(
      /only on a real graphics card/,
    );
  });

  it("starts a check on SwiftShader with what is asked of it there", () => {
    const onSw = gateInvocation("timeline-motion-block", "sw", URL).args;
    const onCard = gateInvocation("timeline-motion-block", "x11::0", URL).args;
    expect(onSw).toContain("--only=flame");
    expect(onCard).not.toContain("--only=flame");
  });

  it("gives no address to a check that serves its own pages", () => {
    expect(gateInvocation("isolation-reload", "x11::0", URL).args).toEqual([
      "--mode=x11::0",
    ]);
  });
});

describe("formatGateResult", () => {
  it("leads with the verdict word", () => {
    expect(
      formatGateResult({ target: "g", exit: 0, wallMs: 1234, skipped: null }),
    ).toMatch(/^PASS/);
    expect(
      formatGateResult({ target: "g", exit: 1, wallMs: 1234, skipped: null }),
    ).toMatch(/^FAIL \(exit 1\)/);
    expect(
      formatGateResult({ target: "g", skipped: "pins its own mode" }),
    ).toMatch(/^SKIP/);
  });
});

describe("lineMarksBuildCompletion", () => {
  it("matches a finished vite build line", () => {
    expect(lineMarksBuildCompletion("✓ built in 12.34s")).toBe(true);
    expect(lineMarksBuildCompletion("built in 3.2s")).toBe(true);
  });
  it("does not match an in-progress line or ordinary output", () => {
    expect(lineMarksBuildCompletion("building for production...")).toBe(false);
    expect(lineMarksBuildCompletion("watching for file changes...")).toBe(
      false,
    );
    expect(lineMarksBuildCompletion("transforming (412) index.html")).toBe(
      false,
    );
  });
});

describe("browserSignature", () => {
  it("separates the modes from each other", () => {
    const sw = browserSignature("sw");
    const x11 = browserSignature("x11::0");
    const x11other = browserSignature("x11:1");
    expect(new Set([sw, x11, x11other]).size).toBe(3);
  });

  it("is stable across calls for the same mode", () => {
    expect(browserSignature("sw")).toBe(browserSignature("sw"));
  });
});

describe("the browser that the runner shares", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes one client at a time, so that a check's second browser is its own", async () => {
    vi.stubEnv(SHARED_BROWSER_CDP_ENV, "http://127.0.0.1:1");
    vi.stubEnv(SHARED_BROWSER_SIG_ENV, browserSignature("sw"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const [first, second] = await Promise.all([
      launchSurfaceBrowser("sw"),
      launchSurfaceBrowser("sw"),
    ]);
    expect(first).toMatchObject({ whose: "shared" });
    expect(second).toMatchObject({ whose: "own" });

    await first.close();
    expect(await launchSurfaceBrowser("sw")).toMatchObject({ whose: "shared" });
  });
});

describe("the table of checks", () => {
  const sources = readdirSync(path.join(SCRIPTS_DIR, "../src"), {
    encoding: "utf8",
    recursive: true,
  }).filter((file) => !file.endsWith(".test.ts"));

  it("has an entry for every script that checks, and no other", () => {
    const scripts = readdirSync(SCRIPTS_DIR)
      .filter((file) => file.endsWith(".verify.mjs"))
      .map((file) => file.slice(0, -".verify.mjs".length));
    expect(
      Object.keys(GATES).sort(),
      "A check needs an entry in scripts/lib/gate-registry.mjs that says when " +
        "it runs. A script that only measures is named <name>.probe.mjs.",
    ).toEqual(scripts.sort());
  });

  it("covers only files that exist", () => {
    const gone = Object.entries(GATES).flatMap(([name, check]) =>
      check.covers
        .filter((prefix) => !sources.some((file) => file.startsWith(prefix)))
        .map((prefix) => `${name}: ${prefix}`),
    );
    expect(gone).toEqual([]);
  });
});

describe("the checks that a change reaches", () => {
  const sources = ["src/app/glass-view.ts", "src/app/glass-room.ts"];
  const none = () => new Set<string>();

  it("come with their reason, the narrowest first", () => {
    const named = affectedChecks(
      "card",
      ["src/app/glass-room.ts"],
      sources,
      none,
    );
    expect(named.map(({ name }) => name)).toEqual([
      "scene-floor",
      "glass",
      "glass-controls",
    ]);
    expect(named[0].because).toEqual(["src/app/glass-room.ts"]);
  });

  it("follow a script to the helpers it is made of", () => {
    const files: Record<string, string> = {
      "scripts/a.verify.mjs": `import { b } from "./lib/b.mjs";\nimport fs from "node:fs";`,
      "scripts/lib/b.mjs": `import { a } from "../a.verify.mjs";\nimport { c } from "../../src/c.ts";`,
    };
    expect([...madeOf("scripts/a.verify.mjs", (file) => files[file])]).toEqual(
      Object.keys(files),
    );
  });

  it("include a check whose own script changed", () => {
    const helper = "scripts/lib/picture-shift.mjs";
    const named = affectedChecks(
      "merge",
      [helper],
      sources,
      (name) => new Set(name === "guides" ? [helper] : []),
    );
    expect(named.map(({ name }) => name)).toEqual(["guides"]);
  });

  it("are none for a change to the docs or the unit tests", () => {
    const changed = ["docs/gates.md", "src/app/glass-room.test.ts"];
    expect(affectedChecks("card", changed, sources, none)).toEqual([]);
  });
});

describe("formatUsageError", () => {
  it("carries the message and the usage text", () => {
    const text = formatUsageError("bad thing");
    expect(text).toMatch(/^bad thing\n\nusage:/);
  });
});
