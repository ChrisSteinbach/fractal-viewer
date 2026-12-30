import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  codeLines,
  LONG_FUNCTION,
  measureProject,
  parse,
  readSources,
  REPEATED_BLOCK,
} from "./source-measures.ts";

const measure = (sources: Record<string, string>) =>
  measureProject(new Map(Object.entries(sources)));

/** So many lines of code that are all different. */
const lines = (count: number, name: string) =>
  Array.from({ length: count }, (_, i) => `${name}(${String(i)});`).join("\n");

it("reads the checkout's sources with generated output and directory links present", () => {
  const root = mkdtempSync(join(tmpdir(), "source-measures-"));
  try {
    mkdirSync(join(root, "src", "app"), { recursive: true });
    mkdirSync(join(root, "scripts", "out"), { recursive: true });
    writeFileSync(join(root, "src", "app", "app.ts"), "export const app = 1;");
    writeFileSync(
      join(root, "scripts", "verify.mjs"),
      "export const gate = 2;",
    );
    writeFileSync(
      join(root, "scripts", "out", "generated.ts"),
      "export const generated = 3;",
    );
    symlinkSync(root, join(root, "scripts", "out", "checkout"), "junction");
    symlinkSync(root, join(root, "scripts", "linked"), "junction");

    expect([...readSources({ root })]).toEqual([
      ["scripts/verify.mjs", "export const gate = 2;"],
      ["src/app/app.ts", "export const app = 1;"],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("codeLines", () => {
  it("counts lines with code and passes over comments and blank lines", () => {
    const text = [
      "/** What it is.",
      " * And why. */",
      "const a = 1; // the first",
      "",
      "// A remark.",
      "const text = `one",
      "two`;",
    ].join("\n");
    expect(codeLines(parse("a.ts", text)).size).toBe(3);
  });
});

describe("circles", () => {
  const files = (circles: { files: string[] }[]) =>
    circles.map((circle) => circle.files);

  it("finds the files that load each other, over a third one too", () => {
    const { circles, loadedCircles } = measure({
      "src/app/a.ts": 'import { b } from "./b";\nexport const a = () => b;',
      "src/app/b.ts": 'export { c as b } from "./c";',
      "src/app/c.ts": 'import { a } from "./a";\nexport const c = () => a;',
      "src/app/d.ts": 'import { a } from "./a";\na();',
    });
    expect(files(circles)).toEqual([
      ["src/app/a.ts", "src/app/b.ts", "src/app/c.ts"],
    ]);
    expect(files(loadedCircles)).toEqual(files(circles));
  });

  it("tells a circle of types from one that loads", () => {
    const { circles, loadedCircles } = measure({
      "src/app/a.ts": 'import { b } from "./b";\nexport type A = typeof b;',
      "src/app/b.ts": 'import type { A } from "./a";\nexport const b = 1 as A;',
    });
    expect(files(circles)).toEqual([["src/app/a.ts", "src/app/b.ts"]]);
    expect(loadedCircles).toEqual([]);
  });

  it("names the imports that make the circle", () => {
    const { circles } = measure({
      "src/app/a.ts": 'import { b } from "./b";\nexport const a = () => b;',
      "src/app/b.ts": 'import { a } from "./a";\nexport const b = () => a;',
    });
    expect(circles[0].imports).toEqual([
      "src/app/a.ts <- src/app/b.ts: b",
      "src/app/b.ts <- src/app/a.ts: a",
    ]);
  });

  it("finds none where all imports lead down", () => {
    const { circles } = measure({
      "src/app/a.ts":
        'import { b } from "./b";\nimport { c } from "./c";\nb(c);',
      "src/app/b.ts": 'import { c } from "./c";\nexport const b = () => c;',
      "src/app/c.ts": "export const c = 1;",
    });
    expect(circles).toEqual([]);
  });
});

describe("names that a file passes on", () => {
  it("finds them in a list from another file, and whole files", () => {
    const { passedOn } = measure({
      "src/app/a.ts": "export const a = 1;\nexport type A = number;",
      "src/app/b.ts": 'export { a as b, type A } from "./a";',
      "src/app/c.ts": 'export * from "./a";',
    });
    expect(passedOn).toEqual([
      "src/app/b.ts: b of src/app/a.ts",
      "src/app/b.ts: A of src/app/a.ts",
      "src/app/c.ts: all of src/app/a.ts",
    ]);
  });

  it("finds one that is imported first, and not the file's own", () => {
    const { passedOn } = measure({
      "src/app/a.ts": "export const a = 1;",
      "src/app/b.ts":
        'import { a } from "./a";\nconst own = a;\nexport { a, own };',
    });
    expect(passedOn).toEqual(["src/app/b.ts: a of src/app/a.ts"]);
  });
});

describe("what is not there", () => {
  const home = { "src/app/a.ts": "export const a = 1;" };

  it("finds a file and a name that a script asks for", () => {
    const { notThere } = measure({
      ...home,
      "scripts/x.mjs":
        'import { a, b } from "../src/app/a.ts";\n' +
        'import { c } from "../src/app/c.ts";\na(b, c);',
    });
    expect(notThere).toEqual([
      "scripts/x.mjs: src/app/c.ts",
      "scripts/x.mjs: b of src/app/a.ts",
    ]);
  });

  it("finds them in the text of a page that a script makes", () => {
    const { notThere, unused } = measure({
      ...home,
      "scripts/x.mjs":
        'const page = `import { a, b } from "./src/app/a.ts";\n' +
        'import { c } from "./src/app/c";\na(b, c, ${1});`;',
    });
    expect(notThere).toEqual([
      "scripts/x.mjs: src/app/c",
      "scripts/x.mjs: b of src/app/a.ts",
    ]);
    expect(unused).toEqual([]);
  });

  it("finds a file that a test replaces", () => {
    const { notThere } = measure({
      ...home,
      "src/app/x.test.ts":
        'vi.mock("./a", () => ({}));\nvi.mock("./gone", () => ({}));',
    });
    expect(notThere).toEqual(["src/app/x.test.ts: src/app/gone"]);
  });

  it("passes over packages, pages, styles and the examples in a test", () => {
    const { notThere } = measure({
      "src/app/x.test.ts":
        'import "three";\nimport "./index.html?raw";\n' +
        'const text = `import { a } from "./src/app/a.ts";`;',
    });
    expect(notThere).toEqual([]);
  });
});

describe("unused exports", () => {
  it("reports what nobody takes, and does not count a comment", () => {
    const { unused } = measure({
      "src/app/a.ts": "/** See {@link old}. */\nexport const old = 1;",
    });
    expect(unused).toEqual(["src/app/a.ts: old"]);
  });

  it("counts a test, a script and the file itself as users", () => {
    const { unused } = measure({
      "src/app/a.ts":
        "export const forTest = 1;\nexport const forScript = 2;\n" +
        "export const own = 3;\nconsole.log(own);",
      "src/app/a.test.ts": 'import { forTest } from "./a";\nforTest;',
      "scripts/b.mjs":
        'import { forScript } from "../src/app/a.ts";\nforScript;',
    });
    expect(unused).toEqual([]);
  });

  it("follows a name through the file that passes it on", () => {
    const { unused } = measure({
      "src/app/part.ts": "export const used = 1;\nexport const extra = 2;",
      "src/app/door.ts": 'export { used, extra } from "./part";',
      "src/app/user.ts": 'import { used } from "./door";\nused;',
    });
    expect(unused).toEqual([
      "src/app/part.ts: extra",
      "src/app/door.ts: extra",
    ]);
  });

  it("takes everything for used where a whole file is taken", () => {
    const { unused } = measure({
      "src/app/part.ts": "export const a = 1;",
      "src/app/door.ts": 'export * from "./part";',
      "src/app/user.ts": 'import * as door from "./door";\ndoor;',
      "src/app/late.ts": "export const b = 1;",
      "src/app/main.ts": 'void import("./late");',
    });
    expect(unused).toEqual([]);
  });
});

describe("exports that only tests use", () => {
  it("names them, and not what the app or a script takes too", () => {
    const { onlyTests } = measure({
      "src/app/a.ts":
        "export const kept = 1;\nexport const taken = 2;\n" +
        "export const measured = 3;",
      "src/app/a.test.ts":
        'import { kept, measured, taken } from "./a";\nkept(measured, taken);',
      "src/app/b.ts": 'import { taken } from "./a";\ntaken;',
      "scripts/c.mjs": 'import { measured } from "../src/app/a.ts";\nmeasured;',
    });
    expect(onlyTests).toEqual(["src/app/a.ts: kept"]);
  });

  it("passes over a name that a family's main file only hands on", () => {
    const { onlyTests } = measure({
      "src/app/part.ts": "export const a = 1;",
      "src/app/door.ts": 'export { a } from "./part";',
      "src/app/door.test.ts": 'import { a } from "./door";\na;',
      "src/app/user.ts": 'import { a } from "./part";\na;',
    });
    expect(onlyTests).toEqual([]);
  });
});

describe("how the files hang together", () => {
  it("counts the files that one takes from, and those it is taken by", () => {
    const { files } = measure({
      "src/app/a.ts":
        'import { b } from "./b";\nimport type { B } from "./b";\nb as B;',
      "src/app/b.ts": "export const b = 1;\nexport type B = number;",
      "src/app/b.test.ts": 'import { b } from "./b";\nb;',
    });
    expect([...files]).toEqual([
      ["src/app/a.ts", { lines: 3, takes: 1, takenBy: 0 }],
      ["src/app/b.ts", { lines: 2, takes: 0, takenBy: 1 }],
    ]);
  });

  it("counts what a module is handed, the longest list first", () => {
    const { handed } = measure({
      "src/app/a.ts": "interface ToastDeps { show: () => void }",
      "src/app/b.ts":
        "type ClipOptions = { fps: number } & { from: number; to: number };\n" +
        "interface Point { x: number; y: number; z: number; w: number }",
    });
    expect(handed).toEqual([
      { path: "src/app/b.ts", name: "ClipOptions", entries: 3 },
      { path: "src/app/a.ts", name: "ToastDeps", entries: 1 },
    ]);
  });

  it("finds who takes the whole of a big class, and not a part of it", () => {
    const { whole } = measure({
      "src/app/ui.ts": `export class Ui {\n${lines(120, "row").replace(/\((\d+)\);/g, "$1 = 1;")}\n}`,
      "src/app/small.ts": "export class Small { a = 1; }",
      "src/app/a.ts": "interface Deps { ui: Ui; small: Small }",
      "src/app/b.ts": 'interface Deps { ui: Pick<Ui, "row1"> }',
      "src/app/c.ts": "const show = (ui: Ui) => ui.row1;",
    });
    expect([...whole]).toEqual([["Ui", ["src/app/a.ts", "src/app/c.ts"]]]);
  });
});

describe("the share of the code in long functions", () => {
  const holding = (count: number) =>
    `function work() {\n${lines(count - 2, "step")}\n}`;

  it("counts all the lines of a function that is over the length", () => {
    const { long, longShare } = measure({
      "src/app/a.ts": holding(LONG_FUNCTION + 1),
      "src/app/b.ts": lines(LONG_FUNCTION + 1, "other"),
    });
    expect(long).toEqual([
      { path: "src/app/a.ts", name: "work", lines: LONG_FUNCTION + 1 },
    ]);
    expect(longShare).toBe(50);
  });

  it("counts a line once where a long function is inside another", () => {
    const inner = holding(LONG_FUNCTION + 1);
    const { long, longShare } = measure({
      "src/app/a.ts": `function outer() {\n${inner}\n}`,
    });
    expect(long.map(({ name }) => name)).toEqual(["outer", "work"]);
    expect(longShare).toBe(100);
  });

  it("leaves out a function of just that length, and tests", () => {
    const { longShare } = measure({
      "src/app/a.ts": holding(LONG_FUNCTION),
      "src/app/a.test.ts": holding(LONG_FUNCTION * 2),
    });
    expect(longShare).toBe(0);
  });
});

describe("the share of the code that stands in two places", () => {
  const block = lines(REPEATED_BLOCK, "step");

  it("counts both places, however they are indented", () => {
    const { repeated, repeatedShare } = measure({
      "src/app/a.ts": `${block}\n${lines(REPEATED_BLOCK, "only")}`,
      "src/app/b.ts": block.replaceAll("step", "    step"),
    });
    expect(repeated).toEqual([
      { files: "src/app/a.ts + src/app/b.ts", lines: 2 * REPEATED_BLOCK },
    ]);
    expect(repeatedShare).toBeCloseTo(200 / 3);
  });

  it("passes over shorter blocks, imports and comments", () => {
    const names = lines(REPEATED_BLOCK, "x").replace(/\((\d+)\);/g, "$1,");
    const { repeatedShare } = measure({
      "src/app/a.ts": `import {\n${names}\n} from "./c";\n${lines(9, "step")}`,
      "src/app/b.ts": `import {\n${names}\n} from "./c";\n${lines(9, "step")}`,
      "src/app/c.ts": `/*\n${block}\n*/\nlast();`,
      "src/app/d.ts": `/*\n${block}\n*/\nother();`,
    });
    expect(repeatedShare).toBe(0);
  });

  it("lets a 3D file and its 4D twin repeat each other, and no third one", () => {
    const twins = {
      "src/flame/flame.ts": block,
      "src/flame/flame-4d.ts": block,
      "src/shape/folds.ts": lines(REPEATED_BLOCK, "fold"),
      "src/shape/folds4.ts": lines(REPEATED_BLOCK, "fold"),
    };
    expect(measure(twins).repeatedShare).toBe(0);
    expect(
      measure({ ...twins, "src/solid/voxel.ts": block }).repeatedShare,
    ).toBeCloseTo(60);
  });
});
