import ts from "typescript";
import {
  codeLines,
  isProduction,
  parse,
  readSources,
} from "./source-measures.ts";

/**
 * NO FILE OF THE APP OR OF THE FRACTAL CORE MAY OUTGROW ITS LIMIT. Each new
 * feature used to put its state and its rules straight into the biggest files,
 * where no test can reach: from 1 September to 25 December 2026 `main.ts` went
 * from 7,443 lines of code to 11,595, `ui.ts` from 7,074 to 10,308 and
 * `scene.ts` from 5,087 to 7,350.
 *
 * Any file may have ORDINARY lines of code. The ones that had more when this
 * began have a limit of their own: what they hold now and a little ROOM for
 * wiring. New behaviour goes into a module of its own, which gets what it needs
 * from the app as arguments and is tested without a browser (the end of
 * `docs/architecture.md` says how, and how it came to this). When something
 * moves out of a big file, its limit comes down with it.
 *
 * Only lines that hold code count, so nobody has to delete a comment to fit.
 */
const ORDINARY = 1_000;
const LIMITS: Record<string, number> = {};
/** How far a file may fall below its limit before the limit has to follow. */
const ROOM = 300;
/** The variables that all of `main()` can reassign: what makes a part of it
 * impossible to move or test on its own. */
const MAIN_SHARED_LETS = 1;

const SOURCES = readSources();
const FILES = [...SOURCES.keys()].filter(isProduction);
const read = (path: string) => SOURCES.get(path)!;
const sizeOf = (path: string) => codeLines(parse(path, read(path))).size;

/** How many variables `let` declares directly in the function's own body. */
function sharedLets(text: string, name: string): number {
  const body = parse("source.ts", text).statements.find(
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

describe("the size of the source files", () => {
  it.each(Object.entries(LIMITS))(
    "%s stays within its limit",
    (path, limit) => {
      const size = sizeOf(path);
      expect(
        size,
        `${path} has ${String(size)} lines of code and may have ${String(limit)}. ` +
          "Put the new behaviour in a module of its own, with tests, and leave " +
          "only its wiring here (the end of docs/architecture.md says how). " +
          "Raising the limit is for the owner to decide.",
      ).toBeLessThanOrEqual(limit);
      const next = Math.ceil((size + 50) / 50) * 50;
      expect(
        size,
        `${path} has shrunk to ${String(size)} lines of code. ` +
          (next > ORDINARY
            ? `Lower its limit in this test to ${String(next)}, so that it stays small.`
            : "It needs no limit of its own any more: take it out of this test."),
      ).toBeGreaterThanOrEqual(limit - ROOM);
    },
  );

  it("no other file gets big", () => {
    const big = FILES.filter((path) => !(path in LIMITS))
      // Parsing takes time, and a short file cannot be too long.
      .filter((path) => read(path).split("\n").length > ORDINARY)
      .map((path) => ({ path, size: sizeOf(path) }))
      .filter(({ size }) => size > ORDINARY);
    expect(
      big,
      `A source file may have ${String(ORDINARY)} lines of code. Take a part ` +
        "out into a module of its own, with tests.",
    ).toEqual([]);
  });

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

/** Count direct assignments to mutable SurfaceScene fields by helper file.
 * Both installation paths set the placement of the active system. Live
 * jobs, previews, samples and retained pictures each have their own writer. */
it("limits shared SurfaceScene writes to installation and real-light fallback", () => {
  const surfaceScene = "src/app/surface-scene.ts";
  const declaration = parse(surfaceScene, read(surfaceScene)).statements.find(
    (node): node is ts.ClassDeclaration =>
      ts.isClassDeclaration(node) && node.name?.text === "SurfaceScene",
  );
  expect(declaration).toBeDefined();
  const writers = new Map<string, Set<string>>();
  for (const field of declaration!.members) {
    if (
      ts.isPropertyDeclaration(field) &&
      !field.modifiers?.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword)
    )
      writers.set(field.name.getText(), new Set());
  }
  for (const path of FILES.filter((path) =>
    path.startsWith("src/app/surface-scene-"),
  )) {
    const visit = (node: ts.Node): void => {
      const target =
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          ? node.left
          : (ts.isPrefixUnaryExpression(node) ||
                ts.isPostfixUnaryExpression(node)) &&
              (node.operator === ts.SyntaxKind.PlusPlusToken ||
                node.operator === ts.SyntaxKind.MinusMinusToken)
            ? node.operand
            : undefined;
      if (
        target &&
        ts.isPropertyAccessExpression(target) &&
        target.expression.kind === ts.SyntaxKind.ThisKeyword
      )
        writers.get(target.name.text)?.add(path);
      ts.forEachChild(node, visit);
    };
    visit(parse(path, read(path)));
  }
  const shared = new Set([
    "surfaceBalloonBall",
    "surfaceFocusBall",
    "surfaceGroundBall",
    "surfaceLightingBoundRadius",
    "surfaceShapeTrap",
    "surfaceShapeTrapLive",
    "surfaceRealLightFailed",
  ]);
  for (const [name, paths] of writers) {
    if (paths.size < 2) continue;
    expect(
      shared.has(name),
      name + " written in " + [...paths].join(", "),
    ).toBe(true);
    expect([...paths].sort(), name).toEqual([
      "src/app/surface-scene-compute.ts",
      "src/app/surface-scene-systems.ts",
    ]);
  }
});
