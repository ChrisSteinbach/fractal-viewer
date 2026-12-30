/**
 * What the project is measured by as a whole: files that import each other in a
 * circle or pass on each other's names, imports of what is not there, exports that
 * nobody uses, the share of the code that sits in long functions and the share
 * that stands in two places. `project-limits.test.ts` holds these,
 * `source-size.test.ts` the size of each file. How much a
 * module is handed, and what only tests use, have no limit: `npm run health`
 * shows them beside the last health check's (`docs/health-check.md`).
 *
 * A measure takes the sources as a map from path to text, so a test can give it
 * two short files.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";

export type Sources = ReadonlyMap<string, string>;

/** A function is long above this many lines of code. */
export const LONG_FUNCTION = 200;
/** This many lines of code in a row, found in a second place, are a repeat. */
export const REPEATED_BLOCK = 10;

const ROOT = join(import.meta.dirname, "..");

function sourcePaths(root: string, folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = `${folder}/${entry.name}`;
      // Prune harness output before descending. It can contain whole
      // checkouts and directory symlinks back into those checkouts.
      if (path === "scripts/out") return [];
      if (entry.isDirectory()) return sourcePaths(root, path);
      return entry.isFile() && /\.(ts|mts|mjs)$/.test(path) ? [path] : [];
    },
  );
}

/** Every source file under the selected project folders. */
export function readSources({
  root = ROOT,
  folders = ["src", "scripts"],
}: { root?: string; folders?: readonly ("src" | "scripts")[] } = {}): Sources {
  return new Map(
    folders
      .flatMap((folder) => sourcePaths(root, folder))
      .sort()
      .map((path) => [path, readFileSync(join(root, path), "utf8")]),
  );
}

/** What a visitor loads. The bench (`gpu-bench/`) is not: it is a list of
 * checks, and gets longer with each. */
export const isProduction = (path: string): boolean =>
  path.startsWith("src/") &&
  path.endsWith(".ts") &&
  !/\/gpu-bench\/|\.(test|fixture|d)\.ts$/.test(path);

const isTest = (path: string): boolean => /\.(test|fixture)\.ts$/.test(path);

/** The lines with code on them: not blank ones, and not comments. */
export function codeLines(source: ts.SourceFile): Set<number> {
  const lines = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isJSDoc(node)) return;
    const children = node.getChildren(source);
    children.forEach(visit);
    if (children.length > 0 || node.getWidth(source) === 0) return;
    addLines(lines, source, node);
  };
  visit(source);
  return lines;
}

function addLines(
  lines: Set<number>,
  source: ts.SourceFile,
  node: ts.Node,
): void {
  const lineAt = (position: number) =>
    source.getLineAndCharacterOfPosition(position).line;
  const last = lineAt(node.end - 1);
  for (let line = lineAt(node.getStart(source)); line <= last; line++) {
    lines.add(line);
  }
}

export const parse = (path: string, text: string): ts.SourceFile =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

/** One file taking names from another file of the project. */
interface Taking {
  from: string;
  /** As the other file calls them. ALL stands for every one it has. */
  names: string[];
  /** It takes types only, so nothing is loaded. */
  typesOnly: boolean;
  /** It only passes them on (`export { … } from`). */
  passesOn: boolean;
}
const ALL = "*";

interface FileFacts {
  takings: Taking[];
  /** Each name it exports, and where it takes that from if it passes it on. */
  exported: Map<string, { from: string; name: string } | null>;
  /** The files it passes on whole (`export * from`). */
  passedOnWhole: string[];
  /** How often each name stands in its code. Comments do not count. */
  uses: Map<string, number>;
  /** The files it takes from, or replaces in a test, that are not there. */
  missing: string[];
}

/** Imports in the text of a page or a bundle that a script makes. In a test such
 * a text is an example. */
const IMPORTS_IN_TEXT = /import\s*\{[^}]*\}\s*from\s*["']\.\/src\//;
/** A test puts something else in a file's place. */
const REPLACES = /^vi\.(do)?[mM]ock$/;

function fileFacts(
  path: string,
  source: ts.SourceFile,
  has: (path: string) => boolean,
): FileFacts {
  const facts: FileFacts = {
    takings: [],
    exported: new Map(),
    passedOnWhole: [],
    uses: new Map(),
    missing: [],
  };
  /** Where each name it imports is from, by the name it has here. */
  const imported = new Map<string, { from: string; name: string }>();
  /** The project's file that a specifier means; none for a package or a page. */
  const fileOf = (
    specifier: ts.Expression | undefined,
    folder = posix.dirname(path),
  ): string | undefined => {
    if (!specifier || !ts.isStringLiteralLike(specifier)) return undefined;
    if (!specifier.text.startsWith(".")) return undefined;
    const base = posix.join(folder, specifier.text);
    const found = [base, `${base}.ts`, `${base}.mts`].find(has);
    if (!found && /^(src|scripts)\/(?!.*\.html\b)/.test(base))
      facts.missing.push(base);
    return found;
  };
  const take = (
    from: string | undefined,
    names: string[],
    typesOnly: boolean,
    passesOn = false,
  ): void => {
    if (from !== undefined && names.length > 0) {
      facts.takings.push({ from, names, typesOnly, passesOn });
    }
  };
  /** `{ a, type B }`: the types apart, because only the others load the file. */
  const takeEach = (
    from: string | undefined,
    elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
    typesOnly: boolean,
    passesOn: boolean,
  ): void => {
    for (const types of [true, false]) {
      const some = elements.filter(
        (e) => (typesOnly || e.isTypeOnly) === types,
      );
      const names = some.map((e) => (e.propertyName ?? e.name).text);
      take(from, names, types, passesOn);
    }
  };

  /** Such a text starts in the project's folder. */
  const takeFromText = (text: string): void => {
    for (const statement of parse("text.ts", text).statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      const bindings = statement.importClause?.namedBindings;
      const from = fileOf(statement.moduleSpecifier, "");
      if (bindings && ts.isNamedImports(bindings))
        takeEach(from, bindings.elements, false, false);
    }
  };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const from = fileOf(statement.moduleSpecifier);
      const clause = statement.importClause;
      const typesOnly = clause?.isTypeOnly ?? false;
      const bindings = clause?.namedBindings;
      if (
        !clause ||
        clause.name ||
        (bindings && ts.isNamespaceImport(bindings))
      )
        take(from, [ALL], typesOnly);
      if (bindings && ts.isNamedImports(bindings)) {
        takeEach(from, bindings.elements, typesOnly, false);
        for (const { name, propertyName } of bindings.elements) {
          if (from !== undefined)
            imported.set(name.text, {
              from,
              name: (propertyName ?? name).text,
            });
        }
      }
    } else if (ts.isExportDeclaration(statement)) {
      const from = fileOf(statement.moduleSpecifier);
      const clause = statement.exportClause;
      if (clause && ts.isNamedExports(clause)) {
        takeEach(from, clause.elements, statement.isTypeOnly, true);
        for (const { name, propertyName } of clause.elements) {
          const own = (propertyName ?? name).text;
          facts.exported.set(
            name.text,
            from === undefined
              ? (imported.get(own) ?? null)
              : { from, name: own },
          );
        }
      } else if (from !== undefined) {
        take(from, [ALL], statement.isTypeOnly, true);
        facts.passedOnWhole.push(from);
      }
    } else if (
      ts.canHaveModifiers(statement) &&
      ts
        .getModifiers(statement)
        ?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
    ) {
      const declared = ts.isVariableStatement(statement)
        ? statement.declarationList.declarations
        : [statement as ts.DeclarationStatement];
      for (const { name } of declared) {
        if (name && ts.isIdentifier(name)) facts.exported.set(name.text, null);
      }
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      facts.uses.set(node.text, (facts.uses.get(node.text) ?? 0) + 1);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      take(fileOf(node.arguments[0]), [ALL], false);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument)
    ) {
      take(fileOf(node.argument.literal), [ALL], true);
    } else if (
      ts.isCallExpression(node) &&
      REPLACES.test(node.expression.getText(source))
    ) {
      fileOf(node.arguments[0]);
    } else if (
      !isTest(path) &&
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      IMPORTS_IN_TEXT.test(node.getText(source))
    ) {
      takeFromText(node.getText(source).slice(1, -1));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return facts;
}

/** The project's files that each file takes from, types included. */
export function linksOf(sources: Sources): Map<string, Set<string>> {
  return new Map(
    [...sources].map(([path, text]) => [
      path,
      new Set(
        fileFacts(path, parse(path, text), (other) => sources.has(other))
          .takings.map(({ from }) => from)
          .filter((from) => from !== path),
      ),
    ]),
  );
}

/** Some files that can each be reached from each other by their imports. */
export interface Circle {
  files: string[];
  /** The imports that make it one. */
  imports: string[];
}

function circles(
  facts: ReadonlyMap<string, FileFacts>,
  counts: (taking: Taking) => boolean,
): Circle[] {
  const next = (path: string) =>
    (facts.get(path)?.takings ?? []).filter(
      (taking) => counts(taking) && taking.from !== path,
    );
  const order = new Map<string, number>();
  const lowest = new Map<string, number>();
  const open: string[] = [];
  const found: Circle[] = [];
  // Tarjan's strongly connected components.
  const visit = (path: string): number => {
    const own = order.size;
    order.set(path, own);
    lowest.set(path, own);
    open.push(path);
    for (const { from } of next(path)) {
      if (!facts.has(from)) continue;
      const seen = order.get(from);
      const reached =
        seen === undefined ? visit(from) : open.includes(from) ? seen : own;
      lowest.set(path, Math.min(lowest.get(path)!, reached));
    }
    if (lowest.get(path) === own) {
      const files = open.splice(open.indexOf(path)).sort();
      if (files.length > 1) {
        found.push({
          files,
          imports: files.flatMap((file) =>
            next(file)
              .filter(({ from }) => files.includes(from))
              .map(({ from, names }) => `${file} <- ${from}: ${names.join()}`),
          ),
        });
      }
    }
    return lowest.get(path)!;
  };
  for (const path of facts.keys()) if (!order.has(path)) visit(path);
  return found.sort((a, b) => b.files.length - a.files.length);
}

/** Exports of production files that no file takes, and that their own file does
 * not use either. A name that is only passed on counts where nobody takes it. */
function unusedExports(
  facts: ReadonlyMap<string, FileFacts>,
): { path: string; name: string; passedOn: boolean }[] {
  const taken = new Map<string, Set<string>>();
  const mark = (path: string, name: string): void => {
    const names = taken.get(path) ?? new Set<string>();
    if (names.has(name)) return;
    taken.set(path, names.add(name));
    // Whoever takes it here takes it from where this file has it.
    const file = facts.get(path);
    if (!file) return;
    for (const [exported, origin] of file.exported) {
      if (origin && (name === ALL || name === exported))
        mark(origin.from, origin.name);
    }
    if (!file.exported.has(name)) {
      for (const from of file.passedOnWhole) mark(from, name);
    }
  };
  for (const { takings } of facts.values()) {
    for (const { from, names, passesOn } of takings) {
      if (!passesOn) for (const name of names) mark(from, name);
    }
  }
  return [...facts]
    .filter(([path]) => isProduction(path))
    .flatMap(([path, { exported, uses }]) =>
      [...exported]
        .filter(([name, origin]) => {
          const names = taken.get(path);
          if (names?.has(name) || names?.has(ALL)) return false;
          return origin !== null || (uses.get(name) ?? 0) < 2;
        })
        .map(([name, origin]) => ({ path, name, passedOn: origin !== null })),
    );
}

/** What a file takes from the project, or replaces in a test, and is not there.
 * The type checker looks at neither a plain script, nor the text of a page that
 * a script makes, nor what a test replaces. */
const notThere = (facts: ReadonlyMap<string, FileFacts>): string[] =>
  [...facts].flatMap(([path, { missing, takings }]) => [
    ...missing.map((file) => `${path}: ${file}`),
    ...takings.flatMap(({ from, names }) => {
      const file = facts.get(from);
      if (!file || file.passedOnWhole.length > 0) return [];
      return names
        .filter((name) => name !== ALL && !file.exported.has(name))
        .map((name) => `${path}: ${name} of ${from}`);
    }),
  ]);

/** Each name that a file passes on, and the file that defines it. */
const passedOn = (facts: ReadonlyMap<string, FileFacts>): string[] =>
  [...facts].flatMap(([path, { exported, passedOnWhole }]) => [
    ...[...exported].flatMap(([name, origin]) =>
      origin ? [`${path}: ${name} of ${origin.from}`] : [],
    ),
    ...passedOnWhole.map((from) => `${path}: all of ${from}`),
  ]);

/** What a module needs from outside stands in one interface or type, and that
 * has a name like these. */
const HANDED = /(Deps|Host|Env|Context|Options|Parts|Needs|App|Init)$/;
/** A class with this many methods and fields is a big one. */
const BIG_CLASS = 100;

/** What one module is handed when it is made. */
export interface HandedList {
  path: string;
  name: string;
  entries: number;
}

interface Handovers {
  lists: HandedList[];
  bigClasses: string[];
  /** The types that a parameter, a field or an entry of a list has as a whole. */
  whole: Set<string>;
}

function handovers(path: string, source: ts.SourceFile): Handovers {
  const found: Handovers = { lists: [], bigClasses: [], whole: new Set() };
  const entriesOf = (type: ts.Node): number =>
    ts.isTypeLiteralNode(type)
      ? type.members.length
      : ts.isIntersectionTypeNode(type)
        ? type.types.reduce((sum, part) => sum + entriesOf(part), 0)
        : 0;
  const visit = (node: ts.Node): void => {
    const entries = ts.isInterfaceDeclaration(node)
      ? node.members.length
      : ts.isTypeAliasDeclaration(node)
        ? entriesOf(node.type)
        : 0;
    if (entries > 0) {
      const { text } = (node as ts.InterfaceDeclaration).name;
      if (HANDED.test(text)) found.lists.push({ path, name: text, entries });
    }
    if (ts.isClassDeclaration(node) && node.members.length >= BIG_CLASS)
      found.bigClasses.push(node.name?.text ?? "(no name)");
    if (
      (ts.isParameter(node) ||
        ts.isPropertySignature(node) ||
        ts.isPropertyDeclaration(node)) &&
      node.type &&
      ts.isTypeReferenceNode(node.type) &&
      ts.isIdentifier(node.type.typeName)
    )
      found.whole.add(node.type.typeName.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export interface LongFunction {
  path: string;
  name: string;
  /** Lines of code, those of the functions inside it included. */
  lines: number;
}

/** The file's long functions, and the lines that are inside one. */
function longFunctions(
  path: string,
  source: ts.SourceFile,
  code: ReadonlySet<number>,
): { functions: LongFunction[]; inside: Set<number> } {
  const functions: LongFunction[] = [];
  const inside = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      const span = new Set<number>();
      addLines(span, source, node);
      const own = [...span].filter((line) => code.has(line));
      if (own.length > LONG_FUNCTION) {
        const name = node.name?.getText(source) ?? "(no name)";
        functions.push({ path, name, lines: own.length });
        for (const line of own) inside.add(line);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { functions, inside };
}

/** The name that a 4D file shares with its 3D twin. */
const twinName = (path: string): string =>
  path.replace(/-?4d/g, "").replace(/(?<!\d)4(?=[-.])/g, "");
const areTwins = (a: string, b: string): boolean =>
  a !== b && twinName(a) === twinName(b);

/** Two places with the same code. */
export interface Repeat {
  files: string;
  lines: number;
}

/** How many lines stand in a block that is somewhere else too, and which files
 * share the most. A 3D file and its 4D twin may repeat each other: that the
 * arithmetic is written out twice there is this project's rule. */
function repeats(rows: ReadonlyMap<string, string[]>): {
  lines: number;
  repeated: Repeat[];
} {
  const numbers = new Map<string, number>();
  const places = new Map<string, { path: string; row: number }[]>();
  for (const [path, texts] of rows) {
    const ids = texts.map((text) => {
      const id = numbers.get(text) ?? numbers.size;
      numbers.set(text, id);
      return id;
    });
    for (let row = 0; row + REPEATED_BLOCK <= ids.length; row++) {
      const block = ids.slice(row, row + REPEATED_BLOCK).join();
      const same = places.get(block);
      if (same) same.push({ path, row });
      else places.set(block, [{ path, row }]);
    }
  }
  const pairOf = new Map<string, string>();
  for (const same of places.values()) {
    for (const place of same) {
      const other = same.find(
        (one) => one !== place && !areTwins(one.path, place.path),
      );
      if (!other) continue;
      const pair = [...new Set([place.path, other.path])].sort().join(" + ");
      for (let row = place.row; row < place.row + REPEATED_BLOCK; row++) {
        pairOf.set(`${place.path}:${String(row)}`, pair);
      }
    }
  }
  const lines = new Map<string, number>();
  for (const pair of pairOf.values())
    lines.set(pair, (lines.get(pair) ?? 0) + 1);
  return {
    lines: pairOf.size,
    repeated: [...lines]
      .map(([files, count]) => ({ files, lines: count }))
      .sort((a, b) => b.lines - a.lines),
  };
}

const nameOf = ({ path, name }: { path: string; name: string }): string =>
  `${path}: ${name}`;

export interface ProjectMeasures {
  /** Circles of files, imports of types included. */
  circles: Circle[];
  /** The circles in which loading one file loads all of them. */
  loadedCircles: Circle[];
  /** Names that a file takes from another one and passes on. */
  passedOn: string[];
  /** What a file takes, or replaces in a test, and is not there. */
  notThere: string[];
  unused: string[];
  /** Exports that production code defines and only tests take. */
  onlyTests: string[];
  /** Per cent of the code that is inside a long function, longest first. */
  longShare: number;
  long: LongFunction[];
  /** Per cent of the code that stands in two places, imports left out. */
  repeatedShare: number;
  repeated: Repeat[];
  /** Each production file: its lines of code, and how many others it takes from
   * and is taken by. */
  files: Map<string, { lines: number; takes: number; takenBy: number }>;
  /** What modules are handed, longest list first. */
  handed: HandedList[];
  /** The files that take the whole of a big class, by class. */
  whole: Map<string, string[]>;
}

/** Measure the production files. The others only count as users of them. */
export function measureProject(sources: Sources): ProjectMeasures {
  const facts = new Map<string, FileFacts>();
  const rows = new Map<string, string[]>();
  const long: LongFunction[] = [];
  const lines = new Map<string, number>();
  const handed = new Map<string, Handovers>();
  let allCode = 0;
  let longCode = 0;
  // One file at a time, so that no more than one syntax tree is in memory.
  for (const [path, text] of sources) {
    const source = parse(path, text);
    facts.set(
      path,
      fileFacts(path, source, (other) => sources.has(other)),
    );
    if (!isProduction(path)) continue;
    const code = codeLines(source);
    lines.set(path, code.size);
    handed.set(path, handovers(path, source));
    const { functions, inside } = longFunctions(path, source, code);
    long.push(...functions);
    allCode += code.size;
    longCode += inside.size;
    const imports = new Set<number>();
    for (const statement of source.statements) {
      if (
        ts.isImportDeclaration(statement) ||
        (ts.isExportDeclaration(statement) && statement.moduleSpecifier)
      )
        addLines(imports, source, statement);
    }
    rows.set(
      path,
      text
        .split("\n")
        .filter((_, line) => code.has(line) && !imports.has(line))
        .map((line) => line.trim()),
    );
  }
  const compared = [...rows.values()].reduce((sum, r) => sum + r.length, 0);
  const { lines: repeatedLines, repeated } = repeats(rows);
  const only = (counts: (path: string) => boolean) =>
    new Map([...facts].filter(([path]) => counts(path)));
  const production = only(isProduction);
  const unused = unusedExports(facts).map(nameOf);
  const takes = new Map(
    [...production].map(([path, { takings }]) => [
      path,
      new Set(takings.map(({ from }) => from).filter((from) => from !== path)),
    ]),
  );
  return {
    circles: circles(production, () => true),
    loadedCircles: circles(production, ({ typesOnly }) => !typesOnly),
    passedOn: passedOn(facts),
    notThere: notThere(facts),
    unused,
    onlyTests: unusedExports(only((path) => !isTest(path)))
      .filter(({ passedOn }) => !passedOn)
      .map(nameOf)
      .filter((name) => !unused.includes(name)),
    longShare: (100 * longCode) / Math.max(1, allCode),
    long: long.sort((a, b) => b.lines - a.lines),
    repeatedShare: (100 * repeatedLines) / Math.max(1, compared),
    repeated,
    files: new Map(
      [...lines].map(([path, count]) => [
        path,
        {
          lines: count,
          takes: takes.get(path)!.size,
          takenBy: [...takes.values()].filter((from) => from.has(path)).length,
        },
      ]),
    ),
    handed: [...handed.values()]
      .flatMap(({ lists }) => lists)
      .sort((a, b) => b.entries - a.entries),
    whole: new Map(
      [...handed].flatMap(([home, { bigClasses }]) =>
        bigClasses.map((name): [string, string[]] => [
          name,
          [...handed]
            .filter(([path, { whole }]) => path !== home && whole.has(name))
            .map(([path]) => path),
        ]),
      ),
    ),
  };
}
