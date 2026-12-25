import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * THE THREE BIG FILES MAY NOT GROW. Each new feature used to put its state
 * and its rules straight into them, where no test can reach: from 1 September
 * to 25 December 2026 `main.ts` went from 7,443 lines of code to 11,595,
 * `ui.ts` from 7,074 to 10,308 and `scene.ts` from 5,087 to 7,350.
 *
 * A limit is what the file holds now and a little ROOM for wiring. New
 * behaviour goes into a module of its own, which gets what it needs from the
 * app as arguments and is tested without a browser: `src/app/evolution-lab.ts`
 * and `src/app/surface-frames.ts`, which came out of `main.ts`, are the
 * pattern. When something moves out, its limit comes down with it.
 *
 * Only lines that hold code count, so nobody has to delete a comment to fit.
 */
const LIMITS: Record<string, number> = {
  "src/app/main.ts": 9_650,
  "src/app/ui.ts": 10_050,
  "src/app/scene.ts": 7_400,
};
/** How far a file may fall below its limit before the limit has to follow. */
const ROOM = 300;
/** The variables that all of `main()` can reassign: what makes a part of it
 * impossible to move or test on its own. */
const MAIN_SHARED_LETS = 131;

const parse = (text: string) =>
  ts.createSourceFile("source.ts", text, ts.ScriptTarget.Latest, true);
const read = (path: string) =>
  readFileSync(join(import.meta.dirname, "..", path), "utf8");

/** The lines with code on them: not blank ones, and not comments. */
function codeLines(text: string): number {
  const source = parse(text);
  const lineAt = (position: number) =>
    source.getLineAndCharacterOfPosition(position).line;
  const lines = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isJSDoc(node)) return;
    const children = node.getChildren(source);
    children.forEach(visit);
    if (children.length > 0 || node.getWidth(source) === 0) return;
    const last = lineAt(node.end - 1);
    for (let line = lineAt(node.getStart(source)); line <= last; line++) {
      lines.add(line);
    }
  };
  visit(source);
  return lines.size;
}

/** How many variables `let` declares directly in the function's own body. */
function sharedLets(text: string, name: string): number {
  const body = parse(text).statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  )?.body;
  if (!body) throw new Error(`No function ${name}() found`);
  return body.statements
    .filter((statement) => ts.isVariableStatement(statement))
    .map(({ declarationList }) => declarationList)
    .filter(({ flags }) => (flags & ts.NodeFlags.Let) !== 0)
    .reduce((sum, { declarations }) => sum + declarations.length, 0);
}

describe("codeLines", () => {
  it("counts lines with code and passes over comments and blank lines", () => {
    expect(
      codeLines(
        [
          "/** What it is.",
          " * And why. */",
          "const a = 1; // the first",
          "",
          "// A remark.",
          "const text = `one",
          "two`;",
        ].join("\n"),
      ),
    ).toBe(3);
  });
});

describe("sharedLets", () => {
  it("counts the function's own lets and not those of its inner functions", () => {
    expect(
      sharedLets(
        "function main() { let a = 1, b; const c = 2; function f() { let d; } }",
        "main",
      ),
    ).toBe(2);
  });
});

describe("the size of the big files", () => {
  it.each(Object.entries(LIMITS))(
    "%s stays within its limit",
    (path, limit) => {
      const size = codeLines(read(path));
      expect(
        size,
        `${path} has ${String(size)} lines of code and may have ${String(limit)}. ` +
          "Put the new behaviour in a module of its own, with tests, and leave " +
          "only its wiring here (this test's header names the pattern). " +
          "Raising the limit is for the owner to decide.",
      ).toBeLessThanOrEqual(limit);
      expect(
        size,
        `${path} has shrunk to ${String(size)} lines of code. Lower its limit ` +
          `in this test to ${String(Math.ceil((size + 50) / 50) * 50)}, so that it stays small.`,
      ).toBeGreaterThanOrEqual(limit - ROOM);
    },
  );

  it("main() gets no further variable that all of it can change", () => {
    const lets = sharedLets(read("src/app/main.ts"), "main");
    expect(
      lets,
      `main() shares ${String(lets)} variables and may share ` +
        `${String(MAIN_SHARED_LETS)}. Keep the state in the module that owns it.`,
    ).toBeLessThanOrEqual(MAIN_SHARED_LETS);
    expect(
      lets,
      `main() is down to ${String(lets)} shared variables. Lower ` +
        "MAIN_SHARED_LETS in this test to that.",
    ).toBeGreaterThan(MAIN_SHARED_LETS - 10);
  });
});
