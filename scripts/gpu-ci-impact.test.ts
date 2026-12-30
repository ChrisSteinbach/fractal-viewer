import { readFileSync } from "node:fs";
import {
  ROSTER_FILE,
  SELECTION_MACHINERY,
  checksFor,
  dependencyClosure,
  imports,
  reasonsToCompare,
  scenarioRoster,
  shardMinutes,
} from "./gpu-ci-impact";
import type { Check, Compared, SourceTree } from "./gpu-ci-impact";
import { applyScenarioShard } from "../src/app/gpu-bench/shard";

const roots = ["src/bench.ts"];
function tree(changes: Record<string, string | null> = {}): SourceTree {
  const files: Record<string, string> = {
    "package.json": '{"dependencies":{"three":"1"}}',
    "src/bench.ts": 'import "./gpu"; import "./gpu4";',
    "src/gpu.ts": 'export * from "./math";',
    "src/gpu4.ts": 'import type { Params } from "./wire";',
    "src/math.ts": 'import "./wire";',
    "src/wire.ts": "export interface Params { x: number }",
    "src/panel.ts": "export const label = 'hello';",
    "scripts/driver.mjs": 'import "../src/gpu.ts";',
    "scripts/gate.verify.mjs": "eval('shot.png'); export const x = 1;",
    "scripts/sheet.harness.ts": 'import "../src/panel.ts";',
    "scripts/tsconfig.json": "{}",
    "scripts/gpu-ci-impact.ts": "export const selector = 1;",
    "scripts/gpu-ci-plan.mjs": "export const plan = 1;",
    "docs/guide.md": "Guide",
    "src/texture.json": "[]",
  };
  for (const [file, source] of Object.entries(changes)) {
    if (source === null) delete files[file];
    else files[file] = source;
  }
  return {
    files: new Set(Object.keys(files)),
    read: (file) => {
      if (!(file in files)) throw new Error(`Missing ${file}`);
      return files[file];
    },
  };
}

/** Whether something that begins at these files is compared after this change. */
const compared = (
  base: SourceTree,
  head: SourceTree,
  changed: string[],
  from: string[],
) => reasonsToCompare(base, head, changed, from).length > 0;

describe("GPU impact policy", () => {
  it("allows an existing independent panel edit without GPU work", () => {
    expect(
      compared(
        tree(),
        tree({ "src/panel.ts": "export const label = 'world';" }),
        ["src/panel.ts"],
        roots,
      ),
    ).toBe(false);
  });
  it.each(["src/gpu.ts", "src/gpu4.ts", "src/math.ts", "src/wire.ts"])(
    "covers %s, including transitive type dependencies",
    (file) => {
      expect(compared(tree(), tree(), [file], roots)).toBe(true);
    },
  );
  it("asks of each renderer only what its own page is made of", () => {
    const graph = tree({ "src/glass-page.ts": 'import "./wire";' });
    const reached = (file: string) =>
      [roots, ["src/glass-page.ts"]].map((from) =>
        compared(graph, graph, [file], from),
      );
    expect(reached("src/math.ts")).toEqual([true, false]);
    expect(reached("src/wire.ts")).toEqual([true, true]);
  });
  it("retains dependencies removed in the head graph", () => {
    expect(
      compared(
        tree(),
        tree({ "src/math.ts": "", "src/gpu4.ts": "" }),
        ["src/wire.ts"],
        roots,
      ),
    ).toBe(true);
  });
  it("refuses ambiguous JavaScript/TypeScript resolution instead of dropping a possible dependency", () => {
    const graph = tree({ "src/gpu.js": 'export * from "./wire";' });
    expect(compared(graph, graph, ["src/panel.ts"], roots)).toBe(true);
  });
  it("follows literal dynamic imports, re-exports and URL assets", () => {
    const graph = tree({
      "src/bench.ts":
        'export * from "./gpu"; void import("./gpu4"); new URL("./texture.json", import.meta.url);',
    });
    expect(dependencyClosure(graph, roots)).toContain("src/texture.json");
    expect(dependencyClosure(graph, roots)).toContain("src/wire.ts");
  });
  it("resolves the bundler Worker idiom's URL argument as the module it loads", () => {
    // The idiom every app entry carries: `new Worker(new URL("./x.ts",
    // import.meta.url), { type: "module" })`. The Worker branch used to
    // throw before the visitor could descend into the URL node, so a
    // resolvable literal module edge was refused and the whole selection
    // fell back to "analysis uncertainty" whenever the diff touched any
    // file carrying one.
    const graph = tree({
      "src/gpu.ts":
        'const worker = new Worker(new URL("./wire.ts", import.meta.url), { type: "module" });',
    });
    expect(imports("src/gpu.ts", graph.read("src/gpu.ts"))).toEqual([
      "./wire.ts",
    ]);
    expect(dependencyClosure(graph, roots)).toContain("src/wire.ts");
  });
  it("keeps an independent edit to a file carrying the Worker idiom independent", () => {
    const worker =
      'const worker = new Worker(new URL("./wire.ts", import.meta.url), { type: "module" });';
    expect(
      compared(
        tree({ "src/panel.ts": worker }),
        tree({ "src/panel.ts": `${worker} void (0);` }),
        ["src/panel.ts"],
        roots,
      ),
    ).toBe(false);
  });
  it("analyses the app's real worker idiom instead of refusing the file", () => {
    // Pinned against the shipped files the way the scenario-roster test is
    // pinned against the shipped roster: the selector must never again be one
    // refused idiom away from a forced full sweep on files most PRs touch.
    // Each spec resolves to a real worker module.
    for (const [path, workers] of [
      ["src/app/main.ts", ["../points/cloud-worker.ts"]],
      [
        "src/app/compose-renderers.ts",
        ["../flame/flame-worker.ts", "../solid/voxel-worker.ts"],
      ],
    ] as const) {
      const source = readFileSync(
        new URL(`../${path}`, import.meta.url),
        "utf8",
      );
      const specs = imports(path, source);
      for (const worker of workers) {
        expect(specs).toContain(worker);
      }
    }
  });
  it("does not read a one-argument runtime URL as a module reference", () => {
    // The branch above exists for the bundler idiom `new URL(spec,
    // import.meta.url)`. A ONE-argument `new URL(x)` is an absolute runtime
    // address -- a relative specifier with no base is a runtime TypeError --
    // so it names no module. Reading one as an import is what made a single
    // runtime URL in scripts/gpu-flame-bench.mjs throw "unknown import" and
    // fall the WHOLE selector back to a full sweep on every run, for every
    // change, however independent.
    const graph = tree({
      "src/bench.ts":
        'export * from "./gpu"; const base = "https://h"; ' +
        "new URL(`${base}/bench/index.html?x=1`); " +
        'new URL("https://example.test/asset.json");',
    });
    expect(dependencyClosure(graph, roots)).toContain("src/wire.ts");
    expect(compared(graph, graph, ["src/panel.ts"], roots)).toBe(false);
  });
  it("still refuses a dynamic specifier that DOES sit beside a base", () => {
    // Two arguments, so it is the module-reference form, and the first is not
    // resolvable: that one genuinely cannot be analysed and must fail closed.
    const graph = tree({
      "src/bench.ts":
        'export * from "./gpu"; const n = "a"; ' +
        "new URL(`./${n}.json`, import.meta.url);",
    });
    expect(compared(graph, graph, ["src/panel.ts"], roots)).toBe(true);
  });
  it("lets a gate outside the bench's closure skip the sweep", () => {
    // A browser gate cannot reach the kernels: nothing the bench imports
    // imports it. Before this, every scripts/ file read as "unclassified
    // configuration/asset" and one gate edit cost the whole 36-shard sweep.
    const graph = tree();
    const changed = ["scripts/gate.verify.mjs", "scripts/sheet.harness.ts"];
    expect(compared(graph, graph, changed, roots)).toBe(false);
  });

  it("decides a scripts/ file on CLOSURE MEMBERSHIP, never on parsing it", () => {
    // gate.verify.mjs calls eval, which `imports` refuses as a loader it
    // cannot resolve. The point survives whatever the file's loaders are: a
    // file OUTSIDE the bench's closure is never parsed, so nothing in it —
    // refused loader or not — can fall the selection back to uncertainty.
    expect(() =>
      imports(
        "scripts/gate.verify.mjs",
        tree().read("scripts/gate.verify.mjs"),
      ),
    ).toThrow(/unknown loader/);
    const graph = tree();
    expect(compared(graph, graph, ["scripts/gate.verify.mjs"], roots)).toBe(
      false,
    );
  });

  it("still sweeps for a scripts/ file the bench DOES reach", () => {
    const graph = tree();
    expect(
      compared(
        graph,
        graph,
        ["scripts/driver.mjs"],
        [...roots, "scripts/driver.mjs"],
      ),
    ).toBe(true);
  });

  it("sweeps when a script BECOMES reachable, caught by the head closure", () => {
    // The head tree is what the closure is recomputed over, which is why no
    // import-edge check of the script itself is needed.
    const head = tree({ "src/bench.ts": 'import "./gpu"; import "./gpu4";' });
    expect(
      compared(
        tree(),
        head,
        ["scripts/sheet.harness.ts"],
        [...roots, "scripts/sheet.harness.ts"],
      ),
    ).toBe(true);
  });

  it("never lets selection's own machinery take the independence path", () => {
    // Nothing imports these from the bench, so closure membership alone would
    // call them independent. A gate must not narrow itself on its own
    // authority.
    for (const file of SELECTION_MACHINERY) {
      const graph = tree();
      expect(reasonsToCompare(graph, graph, [file], roots)).toEqual([
        `the selection itself changed: ${file}`,
      ]);
    }
  });

  it("keeps a non-module scripts/ file conservative", () => {
    const graph = tree();
    expect(
      reasonsToCompare(graph, graph, ["scripts/tsconfig.json"], roots),
    ).toEqual(["not only reached by imports: scripts/tsconfig.json"]);
  });

  it.each<Record<string, string | null>>([
    { "package.json": '{"dependencies":{"three":"2"}}' },
    { "vite.config.ts": "export default {};" },
    { "src/texture.json": "[1]" },
    { "src/app/public/probe.js": "export {};" },
    { "src/app/gpu-bench/index.html": "<canvas>" },
    { "src/vite-env.d.ts": "declare const x: number;" },
  ])("fails closed for a file imports cannot account for: %j", (changes) => {
    expect(compared(tree(), tree(changes), Object.keys(changes), roots)).toBe(
      true,
    );
  });
  it.each<[string, Record<string, string | null>]>([
    ["a new module", { "src/new.ts": "export const x = 1;" }],
    ["a deleted module", { "src/panel.ts": null }],
    ["new import edges", { "src/panel.ts": 'import "./wire";' }],
    ["a stylesheet", { "src/app/style.css": "body {}" }],
    ["the app page", { "src/app/index.html": "<main></main>" }],
  ])("skips %s outside the bench's closure", (_label, changes) => {
    expect(compared(tree(), tree(changes), Object.keys(changes), roots)).toBe(
      false,
    );
  });
  it("sweeps for a new module the bench has started importing", () => {
    const head = tree({
      "src/new.ts": "export const x = 1;",
      "src/gpu.ts": 'export * from "./math"; export * from "./new";',
    });

    expect(compared(tree(), head, ["src/new.ts", "src/gpu.ts"], roots)).toBe(
      true,
    );
  });
  it("sweeps for a dependency the bench has stopped importing and deleted", () => {
    const head = tree({ "src/math.ts": null, "src/gpu.ts": "export {};" });

    expect(compared(tree(), head, ["src/math.ts"], roots)).toBe(true);
  });
  it("reads a file read inside the closure as data, never as an edge or an unknown loader", () => {
    // machine-quiet.mjs reads /proc fdinfo from inside the bench's closure;
    // while `imports` refused file readers, that single readFile fell the
    // WHOLE selection back to "analysis uncertainty" and every diff planned a
    // full sweep — including diffs with nothing changed at all. A readFile /
    // readFileSync / fetch returns bytes: it cannot put a module in this
    // graph (the closure must not grow), and its result can only execute
    // through a refused loader, which stays refused wherever it appears.
    const graph = tree({
      "src/gpu.ts":
        'import "./math"; readFileSync("./panel.ts", "utf8");' +
        ' void fs.readFile("./panel.ts", "utf8"); void fetch("./panel.ts");',
    });
    expect(imports("src/gpu.ts", graph.read("src/gpu.ts"))).toEqual(["./math"]);
    expect(dependencyClosure(graph, roots)).not.toContain("src/panel.ts");
    expect(compared(graph, graph, ["src/panel.ts"], roots)).toBe(false);
  });
  it.each([
    "import(name)",
    'import.meta.glob("./*.ts")',
    "eval(source)",
    "require.resolve('./wire.ts')",
    "vm.runInContext(source, ctx)",
    "vm.compileFunction(source)",
    "new vm.SourceTextModule(source)",
    'new Worker("./wire.ts")',
    "new Worker(new URL(`./${n}.ts`, import.meta.url))",
    'new Worker(new URL("./wire.ts"))',
    'new Function("return import(path)")',
    'import "./missing"',
    'import "unregistered-package"',
    "export const = ;",
  ])("fails closed when a dependency cannot be established: %s", (source) => {
    expect(
      compared(tree(), tree({ "src/gpu.ts": source }), ["src/panel.ts"], roots),
    ).toBe(true);
  });
  it("skips ordinary documentation but follows imported documentation", () => {
    expect(compared(tree(), tree(), ["docs/guide.md"], roots)).toBe(false);
    const imported = tree({ "src/bench.ts": 'import "../docs/guide.md?raw";' });
    expect(compared(imported, imported, ["docs/guide.md"], roots)).toBe(true);
  });
  it("rejects a missing root even for an otherwise inert change", () => {
    expect(
      compared(
        tree(),
        tree({ "src/bench.ts": null }),
        ["docs/guide.md"],
        roots,
      ),
    ).toBe(true);
  });
});

describe("the jobs", () => {
  const source = readFileSync(
    new URL(`../${ROSTER_FILE}`, import.meta.url),
    "utf8",
  );
  /** Whose scenarios the browser runs when it is asked for this. */
  const ran = (roster: { name: string }[], { args }: Check) =>
    applyScenarioShard(roster, args.slice("--shard=".length)).map(
      (s) => s.name,
    );
  const shards = (matrix: Check[]) =>
    matrix.filter(({ check }) => check.startsWith("shard"));

  const all: Compared[] = ["flame", "glass", "real-light"];

  it("gives each scenario of the actual roster a job of its own", () => {
    const roster = scenarioRoster(source);
    const rows = shards(checksFor(all, roster)).map((row) => ran(roster, row));
    expect(rows.every((names) => names.length === 1)).toBe(true);
    expect(rows.flat().sort()).toEqual(roster.map((s) => s.name).sort());
  });
  it("gives Glass and Real light a job each", () => {
    expect(checksFor(all, [{ name: "a" }])).toEqual([
      { check: "shard 1", args: "--shard=1/1" },
      { check: "glass", args: "--glass-only" },
      { check: "real-light", args: "--real-light-only" },
    ]);
  });
  it("has jobs only for what is compared", () => {
    const names = (of: Compared[]) =>
      checksFor(of, [{ name: "a" }]).map((row) => row.check);
    expect(names(["glass"])).toEqual(["glass"]);
    expect(names([])).toEqual([]);
  });
  it("starts the heaviest measured one first", () => {
    const roster = [{ name: "light" }, { name: "heavy" }];

    const order = checksFor(all, roster, {
      light: 9,
      heavy: 23,
      glass: 15,
      "real-light": 3,
    });

    expect(order.map((row) => row.check)).toEqual([
      "shard 2",
      "glass",
      "shard 1",
      "real-light",
    ]);
  });
  it("starts an unmeasured one before every measured one", () => {
    const roster = [{ name: "heavy" }, { name: "new-scenario" }];

    const order = checksFor(all, roster, {
      heavy: 23,
      glass: 1,
      "real-light": 1,
    });

    expect(ran(roster, order[0])).toEqual(["new-scenario"]);
  });
  it("keeps roster order between equal costs", () => {
    const roster = [{ name: "a" }, { name: "b" }, { name: "c" }];

    const order = checksFor(all, roster, { a: 10, b: 10, c: 10 });

    expect(shards(order).map((row) => row.check)).toEqual([
      "shard 1",
      "shard 2",
      "shard 3",
    ]);
  });
  it("parses the committed shard-minutes table", () => {
    const json = readFileSync(
      new URL("./gpu-ci-shard-minutes.json", import.meta.url),
      "utf8",
    );

    expect(Object.keys(shardMinutes(json)).length).toBeGreaterThan(0);
  });
  it.each([
    "[]",
    '{"minutes": []}',
    '{"minutes": {"a": "fast"}}',
    '{"minutes": {"a": -1}}',
    "{}",
  ])("refuses a malformed shard-minutes table: %s", (json) => {
    expect(() => shardMinutes(json)).toThrow();
  });
  it.each([
    "const SCENARIOS = makeScenarios();",
    'const SCENARIOS = [{name:"only",kind:"3d"}];',
    'const SCENARIOS = [{name:"same",kind:"3d"},{name:"same",kind:"4d"}];',
    "const SCENARIOS = [...additionalScenarios];",
    'const SCENARIOS = [{name:"a",kind:"3d",[key]: value},{name:"b",kind:"4d"}];',
  ])("refuses an uncheckable roster: %s", (roster) => {
    expect(() => scenarioRoster(roster)).toThrow();
  });
});
