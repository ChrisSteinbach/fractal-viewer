import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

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
const LIMITS: Record<string, number> = {
  "src/app/control-spec.ts": 3_350,
  "src/app/evolution-lab.ts": 1_150,
  "src/app/evolution-snapshot-validation.ts": 1_850,
  "src/app/flame-file.ts": 1_950,
  "src/app/flame-gpu-backend.ts": 1_300,
  "src/app/flame-worker-core.ts": 2_100,
  "src/app/glass-compute.ts": 1_100,
  "src/app/main.ts": 2_950,
  "src/app/persist.ts": 3_250,
  "src/app/real-light-copy.ts": 1_300,
  "src/app/scene.ts": 1_350,
  "src/app/state.ts": 2_100,
  "src/app/surface-compute.ts": 4_750,
  "src/app/surface-eligibility.ts": 1_450,
  "src/app/surface-material-4d.ts": 4_050,
  "src/app/surface-material.ts": 9_800,
  "src/app/ui.ts": 8_800,
  "src/app/voxel-material.ts": 2_000,
  "src/fractal/chaos-game-4d.ts": 1_250,
  "src/fractal/chaos-game.ts": 1_400,
  "src/fractal/flame-gpu-4d.ts": 2_900,
  "src/fractal/flame-gpu.ts": 4_150,
  "src/fractal/flame.ts": 1_150,
  "src/fractal/mesh-shapes.ts": 2_350,
  "src/fractal/morph.ts": 2_250,
  "src/fractal/mutate-system.ts": 2_050,
  "src/fractal/point-tiling.ts": 1_400,
  "src/fractal/presets.ts": 1_900,
  "src/fractal/real-light-gpu.ts": 1_700,
  "src/fractal/sphairahedron.ts": 1_550,
  "src/fractal/surface-de-4d.ts": 5_800,
  "src/fractal/surface-de.ts": 4_650,
  "src/fractal/variations.ts": 2_250,
  "src/fractal/variations4.ts": 1_500,
};
/** How far a file may fall below its limit before the limit has to follow. */
const ROOM = 300;
/** The variables that all of `main()` can reassign: what makes a part of it
 * impossible to move or test on its own. */
const MAIN_SHARED_LETS = 9;

const ROOT = join(import.meta.dirname, "..");
/** What a visitor loads. The bench (`gpu-bench/`) is not: it is a list of
 * checks, and gets longer with each. */
const FILES = ["src/app", "src/fractal"]
  .flatMap((folder) =>
    readdirSync(join(ROOT, folder), { encoding: "utf8", recursive: true }).map(
      (path) => `${folder}/${path.replaceAll("\\", "/")}`,
    ),
  )
  .filter((path) => path.endsWith(".ts"))
  .filter((path) => !/\/gpu-bench\/|\.(test|fixture|d)\.ts$/.test(path));

const parse = (text: string) =>
  ts.createSourceFile("source.ts", text, ts.ScriptTarget.Latest, true);
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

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

describe("the size of the source files", () => {
  it.each(Object.entries(LIMITS))(
    "%s stays within its limit",
    (path, limit) => {
      const size = codeLines(read(path));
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
      .map((path) => ({ path, size: codeLines(read(path)) }))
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
  const declaration = parse(read("src/app/surface-scene.ts")).statements.find(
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
    visit(parse(read(path)));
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
