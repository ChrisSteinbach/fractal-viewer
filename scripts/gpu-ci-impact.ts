/** Which renderers' kernels a change can reach, told by the imports. Policy and
 * measurements: docs/gpu-agreement-ci.md. A renderer's 3D and 4D half go together. */
import ts from "typescript";
import { posix } from "node:path";

export interface SourceTree {
  files: Set<string>;
  read: (file: string) => string;
  /** What its files import, as far as they are parsed already. */
  parsed?: Map<string, string[]>;
}

/** What CI compares, and where the imports of each begin: at its page, and at the
 * script that visits the pages, which is everybody's. Surface's own page is not
 * here, because its comparison runs by hand (docs/gpu-bench-surface.md). */
export const COMPARED = {
  flame: ["src/app/gpu-bench/flame-page.ts", "scripts/gpu-flame-bench.mjs"],
  glass: ["src/app/gpu-bench/glass-page.ts", "scripts/gpu-flame-bench.mjs"],
  "real-light": [
    "src/app/gpu-bench/real-light-page.ts",
    "scripts/gpu-flame-bench.mjs",
  ],
} as const;
export type Compared = keyof typeof COMPARED;

/** Where Flame's roster stands. */
export const ROSTER_FILE = "src/app/gpu-bench/flame-scenarios.ts";

/** SELECTION'S OWN MACHINERY, which never takes the independence path.
 * Nothing imports these from the bench, so closure membership would call a
 * change to them independent — and a gate must not narrow itself on its own
 * authority. The sweep does not validate them (its tests do), so this buys
 * attention rather than proof: these files are rare, and a commit that edits
 * what may be skipped should not also be the commit that skips. */
export const SELECTION_MACHINERY = [
  "scripts/gpu-ci-impact.ts",
  "scripts/gpu-ci-plan.mjs",
];

const moduleFile = /\.(?:[cm]?[jt]sx?)$/;
const inert = (file: string): boolean =>
  file.startsWith("docs/") ||
  file.endsWith(".md") ||
  file.startsWith(".beads/");

/** Files the bench can only reach by IMPORTING them, so closure membership
 * alone decides them, new and deleted ones included. The closure is rebuilt
 * over both trees, so a route into it has to pass through an edit to a file
 * already inside. Outside this set: `public/` is served by path, the bench's
 * own directory holds its page, and a `.d.ts` has no importer to follow. */
const reachedOnlyByImport = (file: string): boolean => {
  if (file.endsWith(".d.ts")) return false;
  if (file.startsWith("scripts/")) return moduleFile.test(file);
  if (!file.startsWith("src/") || file.startsWith("src/app/public/"))
    return false;
  if (moduleFile.test(file)) return true;
  return /\.(css|html)$/.test(file) && !file.startsWith("src/app/gpu-bench/");
};

/** Type imports and re-exports count too. A loader that can EXECUTE what it
 * takes — require beyond the literal-import case, import.meta.glob/resolve,
 * direct eval, new Function, Worker, the vm executors — never proves safety
 * and is refused: its specifier names a dependency this walker cannot
 * resolve. The one exemption is a Worker/SharedWorker whose first argument is
 * the two-argument `new URL(spec, base)` form, which is exactly the
 * module-reference shape the URL branch below resolves (a dynamic spec still
 * throws through that branch). readFile/readFileSync/fetch return DATA; they
 * name no module, cannot put one in this graph, and their output can only
 * run through a refused executor, so a file read inside the closure is an
 * ordinary call. (Measured record: the readFile uncertainty,
 * docs/gpu-agreement-ci.md.) */
export function imports(file: string, source: string): string[] {
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  // The parse-validity guard. This used to be a transpileModule diagnostics
  // pass on top of the parse — an exact equivalent on this tree (verified
  // across all 689 module-shaped files: zero verdict differences) at ~3x
  // the parse's own cost, and one that CRASHES outright on declaration
  // inputs (.d.mts; Debug Failure, not a diagnostic). The parse's own
  // diagnostics are the same guard for less, and they make the declaration
  // files walkable instead of fatal. The property is populated by
  // createSourceFile at runtime but untyped in the public API — a named
  // cast, not an any.
  const parseDiagnostics = (
    parsed as ts.SourceFile & { parseDiagnostics?: ts.Diagnostic[] }
  ).parseDiagnostics;
  if (
    parseDiagnostics?.some((d) => d.category === ts.DiagnosticCategory.Error)
  ) {
    throw new Error(`cannot parse ${file}`);
  }
  const found = new Set<string>();
  const add = (node: ts.Node | undefined): void => {
    if (!node || !ts.isStringLiteralLike(node))
      throw new Error(`unknown import in ${file}`);
    found.add(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) add(node.moduleSpecifier);
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument)
    ) {
      add(node.argument.literal);
    } else if (ts.isImportEqualsDeclaration(node)) {
      throw new Error(`unsupported import assignment in ${file}`);
    } else if (ts.isCallExpression(node)) {
      const expression = node.expression.getText(parsed);
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        expression === "require"
      ) {
        add(node.arguments[0]);
      } else if (
        // Module-executing loaders only — readFile/readFileSync/fetch are
        // data readers, per imports()'s header comment. eval stays anchored:
        // a looser word match would hit the WORD eval anywhere in an
        // expression's source text, and Surface's section is full of IIFEs
        // whose bodies legitimately contain mode:"eval" strings.
        /import\.meta\.(glob|resolve)|\brequire\b|^eval$|(?:^|\.)runIn(?:New)?Context$|(?:^|\.)compileFunction$/.test(
          expression,
        )
      ) {
        throw new Error(`unknown loader in ${file}`);
      }
    } else if (
      ts.isNewExpression(node) &&
      node.expression.getText(parsed) === "URL" &&
      (node.arguments?.length ?? 0) > 1
    ) {
      // TWO arguments or it is not a module reference. The form this branch
      // exists for is the bundler idiom `new URL("./worker.js",
      // import.meta.url)`, where the second argument is the base. A
      // ONE-argument `new URL(x)` cannot be a module reference at all: a
      // relative specifier with no base is a runtime TypeError, so x is
      // always an absolute runtime address -- and treating one as an import
      // made a single runtime URL in scripts/gpu-flame-bench.mjs (a template
      // literal, so not isStringLiteralLike) throw "unknown import" and fall
      // the WHOLE selector back to a full sweep on every run, for every
      // change, however independent. A dynamic first argument beside a base
      // still throws: that one genuinely cannot be resolved.
      add(node.arguments?.[0]);
    } else if (
      ts.isNewExpression(node) &&
      (["Worker", "SharedWorker", "Function"].includes(
        node.expression.getText(parsed),
      ) ||
        /(?:^|\.)SourceTextModule$/.test(node.expression.getText(parsed)))
    ) {
      // The bundler idiom `new Worker(new URL("./x.ts", import.meta.url),
      // { type: "module" })` IS a literal module reference: the URL branch
      // above resolves its spec (or throws for a dynamic one), so throwing
      // here — before the visitor can descend into the URL node — refused a
      // resolvable edge. Every file carrying the idiom (src/app/main.ts,
      // src/app/custom-mesh-importer.ts) then fell the WHOLE selection back
      // to "analysis uncertainty" whenever the diff touched it: a full sweep
      // forced by the refused form, not by analysis. Exempt ONLY the
      // two-argument URL form and let the visitor descend; anything else —
      // a string specifier, a variable, a one-argument URL — stays a
      // refused loader it cannot resolve to a file in this tree.
      const first = node.arguments?.[0];
      if (!(
        first !== undefined &&
        ts.isNewExpression(first) &&
        first.expression.getText(parsed) === "URL" &&
        (first.arguments?.length ?? 0) > 1
      ))
        throw new Error(`unsupported runtime loader in ${file}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return [...found].sort();
}

function resolveLocal(tree: SourceTree, from: string, spec: string): string {
  const base = posix.normalize(
    posix.join(posix.dirname(from), spec.split(/[?#]/)[0]),
  );
  const candidates = [
    base,
    ...[".ts", ".tsx", ".js", ".mjs", ".json", "/index.ts", "/index.js"].map(
      (s) => base + s,
    ),
  ];
  // TypeScript's extension substitution for source imports written as .js.
  if (base.endsWith(".js")) candidates.unshift(base.slice(0, -3) + ".ts");
  const resolved = [...new Set(candidates)].filter((candidate) =>
    tree.files.has(candidate),
  );
  if (resolved.length !== 1)
    throw new Error(`unresolved/ambiguous ${from} -> ${spec}`);
  return resolved[0];
}

/** One root's import closure over `tree`, memoizing the per-file edge lists
 * in `cache` across CALLS — `test-select.ts` walks every test file, whose
 * closures overlap heavily, and the TS parse dominates, so one parse per file
 * is the difference between seconds and tens of seconds. Pass one shared Map
 * across calls; omit it (or pass nothing) and the walk behaves exactly as
 * before. */
export function importClosure(
  tree: SourceTree,
  root: string,
  cache?: Map<string, string[]>,
): Set<string> {
  const importsOf = (file: string): string[] => {
    if (!cache) return imports(file, tree.read(file));
    const hit = cache.get(file);
    if (hit) return hit;
    const fresh = imports(file, tree.read(file));
    cache.set(file, fresh);
    return fresh;
  };
  const closure = new Set<string>();
  const pending = [root];
  while (pending.length) {
    const file = pending.pop()!;
    if (closure.has(file)) continue;
    if (!tree.files.has(file))
      throw new Error(`missing root/dependency ${file}`);
    closure.add(file);
    if (!moduleFile.test(file)) continue;
    for (const spec of importsOf(file)) {
      if (spec.startsWith(".")) pending.push(resolveLocal(tree, file, spec));
    }
  }
  return closure;
}

/** Everything that these files import, checked: a package has to stand in
 * `package.json`. `parsed` is {@link importClosure}'s cache. */
export function dependencyClosure(
  tree: SourceTree,
  roots: readonly string[],
  parsed = new Map<string, string[]>(),
): Set<string> {
  const { dependencies, devDependencies } = JSON.parse(
    tree.read("package.json"),
  ) as Record<string, Record<string, string> | undefined>;
  const packages = new Set(
    Object.keys({ ...dependencies, ...devDependencies }),
  );
  const closure = new Set(
    roots.flatMap((root) => [...importClosure(tree, root, parsed)]),
  );
  for (const file of closure)
    for (const spec of parsed.get(file) ?? []) {
      if (spec.startsWith(".") || spec.startsWith("node:")) continue;
      const name = spec
        .split("/")
        .slice(0, spec.startsWith("@") ? 2 : 1)
        .join("/");
      if (!packages.has(name))
        throw new Error(`unknown package/alias ${file} -> ${spec}`);
    }
  return closure;
}

/** Why what begins at these files has to be compared after this change. No reason:
 * the change cannot reach it. */
export function reasonsToCompare(
  base: SourceTree,
  head: SourceTree,
  changed: readonly string[],
  roots: readonly string[],
): string[] {
  const reasons: string[] = [];
  try {
    const closure = new Set([
      ...dependencyClosure(base, roots, base.parsed),
      ...dependencyClosure(head, roots, head.parsed),
    ]);
    for (const file of changed) {
      if (closure.has(file)) reasons.push(`it is made of ${file}`);
      else if (inert(file)) continue;
      else if (SELECTION_MACHINERY.includes(file))
        reasons.push(`the selection itself changed: ${file}`);
      // Never parsed: one refused loader in a file outside the closure,
      // however unreachable, would fall the whole selection back to
      // "analysis uncertainty" (the measured record: one readFile inside the
      // closure did that while file readers were refused). The bench's only
      // runtime spawn is `npm run dev`; it loads no scripts/ file by path.
      else if (!reachedOnlyByImport(file))
        reasons.push(`not only reached by imports: ${file}`);
    }
  } catch (error) {
    reasons.push(`analysis uncertainty: ${String(error)}`);
  }
  return reasons;
}

/** Read the actual roster, without running the page or duplicating names.
 * A computed/spread roster requires an explicit new extraction contract. */
export function scenarioRoster(
  source: string,
): { name: string; kind: string }[] {
  const file = ts.createSourceFile(
    ROSTER_FILE,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  let list: ts.ArrayLiteralExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(file) === "SCENARIOS" &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    )
      list = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!list) throw new Error("Cannot find literal SCENARIOS roster");
  const roster = list.elements.map((element) => {
    if (
      !ts.isObjectLiteralExpression(element) ||
      element.properties.some(
        (p) => p.name && ts.isComputedPropertyName(p.name),
      )
    )
      throw new Error("Nonliteral scenario");
    const field = (name: string): string => {
      const index = element.properties
        .map((p) => p.name?.getText(file))
        .lastIndexOf(name);
      const prop = element.properties[index];
      if (
        !prop ||
        element.properties.slice(index + 1).some(ts.isSpreadAssignment) ||
        !ts.isPropertyAssignment(prop) ||
        !ts.isStringLiteral(prop.initializer)
      )
        throw new Error(`Nonliteral scenario ${name}`);
      return prop.initializer.text;
    };
    return { name: field("name"), kind: field("kind") };
  });
  if (
    !roster.length ||
    new Set(roster.map((s) => s.name)).size !== roster.length ||
    !roster.some((s) => s.kind === "3d") ||
    !roster.some((s) => s.kind === "4d") ||
    roster.some((s) => !["3d", "4d"].includes(s.kind))
  )
    throw new Error("Invalid scenario roster or dimensional gap");
  return roster;
}

/** One job: `args` is what it asks `gpu-flame-bench.mjs` for. */
export interface Check {
  check: string;
  args: string;
}

// The jobs for these renderers. Each of Flame's scenarios has its own. A fixed shard count silently re-pairs
// heavy scenarios when the roster grows or changes order, risking the whole-shard
// cap (45 minutes since a single healthy scenario outgrew 20, then 30). The
// browser's round-robin partition at this count selects exactly the scenario
// whose place in the roster is the shard's number.
//
// HEAVIEST FIRST. The sweep runs more jobs than the account's runner pool
// holds at once, and Actions starts queued matrix jobs roughly in row order,
// so a heavy one in a late row starts after the first wave and sets the
// sweep's end. Rows are therefore ordered by measured minutes, descending
// (`gpu-ci-shard-minutes.json`, refreshed by `gpu-ci-metrics.mjs --minutes`).
// One with no measurement goes FIRST: its cost is unknown, and a light
// job started early costs nothing while a heavy one started late costs the
// whole tail. Ties keep roster order. Only the order moves: each row keeps
// its roster index as its shard number, so the partition is unchanged.
export function checksFor(
  compared: readonly Compared[],
  roster: { name: string }[],
  minutes: Readonly<Record<string, number>> = {},
): Check[] {
  const cost = (name: string): number =>
    Object.hasOwn(minutes, name) ? minutes[name] : Infinity;
  return compared
    .flatMap((renderer) =>
      renderer === "flame"
        ? roster.map(({ name }, i) => ({
            check: `shard ${String(i + 1)}`,
            args: `--shard=${String(i + 1)}/${String(roster.length)}`,
            minutes: cost(name),
          }))
        : {
            check: renderer,
            args: `--${renderer}-only`,
            minutes: cost(renderer),
          },
    )
    .sort((a, b) => (a.minutes === b.minutes ? 0 : b.minutes - a.minutes))
    .map(({ check, args }) => ({ check, args }));
}

/** Parse the committed `gpu-ci-shard-minutes.json`. Malformed content throws
 * (a red selector, never a silently unordered sweep). */
export function shardMinutes(json: string): Record<string, number> {
  const parsed: unknown = JSON.parse(json);
  const minutes =
    parsed && typeof parsed === "object" && "minutes" in parsed
      ? parsed.minutes
      : undefined;
  if (!minutes || typeof minutes !== "object" || Array.isArray(minutes))
    throw new Error("shard minutes: expected { minutes: { name: number } }");
  for (const [name, value] of Object.entries(minutes))
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      throw new Error(`shard minutes: bad value for ${name}`);
  return minutes as Record<string, number>;
}
