/**
 * WOULD THE UNIT TESTS NOTICE A MISTAKE? Coverage only says that a line runs in
 * some test, not that anything looks at its result. So this changes one small
 * thing at a random place, runs the tests and sees whether one fails, and does
 * that many times over (`docs/health-check.md`):
 *
 *   npm run test:coverage
 *   node scripts/planted-mistakes.ts                 60 places, a new sample
 *   node scripts/planted-mistakes.ts --count=20 --seed=7
 *   node scripts/planted-mistakes.ts --at=src/app/toast.ts:31   one line, to see
 *                                                    whether a new test holds it
 *
 * A mistake exists only in memory: `planted-mistakes.config.ts` changes the text
 * while vitest loads it, and no file is written. One that makes a test run forever
 * was noticed too. One that goes unnoticed may have no effect at all (a bound that
 * only saves time), so read each before counting.
 */
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { coverageReport } from "./coverage-report.ts";
import { isProduction, parse, readSources } from "./source-measures.ts";

export interface Mistake {
  path: string;
  line: number;
  column: number;
  /** What a person would call it. */
  kind: string;
  start: number;
  end: number;
  was: string;
  now: string;
}

const OTHER: Partial<Record<string, string>> = {
  "<": "<=",
  ">": ">=",
  "<=": "<",
  ">=": ">",
  "===": "!==",
  "!==": "===",
  "&&": "||",
  "||": "&&",
  "+": "-",
  "-": "+",
  "*": "/",
};

/** Every small mistake that could be made in a file, inside its functions. */
export function placesIn(path: string, text: string): Mistake[] {
  const source = parse(path, text);
  const places: Mistake[] = [];
  const put = (kind: string, node: ts.Node, now: string): void => {
    const start = node.getStart(source);
    const { line, character } = source.getLineAndCharacterOfPosition(start);
    places.push({
      path,
      line: line + 1,
      column: character + 1,
      kind,
      start,
      end: node.end,
      was: text.slice(start, node.end),
      now,
    });
  };
  const isText = (node: ts.Node) => /["'`]/.test(node.getText(source));
  const visit = (node: ts.Node, inside: boolean): void => {
    if (inside) {
      if (ts.isBinaryExpression(node)) {
        const was = node.operatorToken.getText(source);
        const now = OTHER[was];
        // A plus between texts joins them.
        if (now && !(was === "+" && (isText(node.left) || isText(node.right))))
          put(`${was} became ${now}`, node.operatorToken, now);
      } else if (ts.isIfStatement(node)) {
        const condition = node.expression.getText(source);
        put("the condition reversed", node.expression, `!(${condition})`);
      } else if (
        ts.isExpressionStatement(node) &&
        ts.isCallExpression(node.expression) &&
        node.expression.expression.kind !== ts.SyntaxKind.SuperKeyword
      ) {
        put("the call left out", node, "void 0;");
      } else if (ts.isReturnStatement(node) && node.expression) {
        const { kind } = node.expression;
        if (kind === ts.SyntaxKind.TrueKeyword)
          put("the answer reversed", node.expression, "false");
        if (kind === ts.SyntaxKind.FalseKeyword)
          put("the answer reversed", node.expression, "true");
      }
    }
    const body = ts.isFunctionLike(node) && "body" in node && !!node.body;
    ts.forEachChild(node, (child) => {
      visit(child, inside || body);
    });
  };
  visit(source, false);
  return places;
}

/** The text of a file with these mistakes in it. */
export function plant(text: string, mistakes: readonly Mistake[]): string {
  return [...mistakes]
    .sort((a, b) => b.start - a.start)
    .reduce((changed, { path, line, start, end, was, now }) => {
      if (text.slice(start, end) !== was)
        throw new Error(`${path}:${String(line)} is not what it was`);
      return changed.slice(0, start) + now + changed.slice(end);
    }, text);
}

/** So many of them, half from the app and half from the fractal core. The same
 * seed gives the same ones. */
export function sample(
  places: readonly Mistake[],
  count: number,
  seed: number,
): Mistake[] {
  let state = seed;
  const random = () =>
    (state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32) / 2 ** 32;
  const pick = (from: Mistake[], some: number) =>
    Array.from({ length: Math.min(some, from.length) }, () => {
      const [one] = from.splice(Math.floor(random() * from.length), 1);
      return one;
    });
  const inApp = ({ path }: Mistake) => path.startsWith("src/app/");
  const half = Math.ceil(count / 2);
  return [
    ...pick(places.filter(inApp), half),
    ...pick(
      places.filter((place) => !inApp(place)),
      count - half,
    ),
  ];
}

/** The tests that carry the file's name, or that of its nearest family. */
export function ownTests(path: string, tests: readonly string[]): string[] {
  const parts = basename(path, ".ts").split("-");
  const beside = tests.filter((test) => dirname(test) === dirname(path));
  for (let length = parts.length; length > 0; length--) {
    const name = parts.slice(0, length).join("-");
    const family = beside.filter(
      (test) =>
        /^[-.]/.test(basename(test).slice(name.length)) &&
        basename(test).startsWith(name),
    );
    if (family.length > 0) return family.slice(0, 12);
  }
  return [];
}

/** The test files that did not pass, from what `planted-mistakes.config.ts` says
 * during a run. One that began and never ended hangs, or took its process down
 * with it: the mistake was noticed there as well. Where none is to blame for an
 * error, each of them may be. */
export function notPassed(output: string): string[] {
  const named = (word: string) =>
    output
      .split("\n")
      .filter((line) => line.startsWith(`${word} `))
      .map((line) => line.slice(word.length + 1));
  const passed = new Set(named("passed"));
  const began = named("began");
  const blamed = [
    ...new Set([
      ...began.filter((path) => !passed.has(path)),
      ...named("broke"),
    ]),
  ];
  return blamed.length > 0 ? blamed : began;
}

const ROOT = join(import.meta.dirname, "..");
/** Seconds after which a test run is taken to hang. All tests together take 80. */
const LIMIT = 300;
/** The test runs that are going on, each with its workers a group of processes. */
const running = new Set<number>();

function stop(group: number): void {
  try {
    process.kill(-group, "SIGKILL");
  } catch {
    // It has just ended by itself.
  }
}

/** Which test files fail with these mistakes in the sources. */
function failing(
  mistakes: readonly Mistake[],
  tests: readonly string[],
  { workers, bail }: { workers: number; bail: boolean },
): Promise<string[]> {
  const args = [
    join(ROOT, "node_modules/vitest/vitest.mjs"),
    "run",
    ...tests,
    "--config=scripts/planted-mistakes.config.ts",
    `--maxWorkers=${String(workers)}`,
    ...(bail ? ["--bail=1"] : []),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn("nice", ["-n", "10", process.execPath, ...args], {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PLANTED_MISTAKES: JSON.stringify(mistakes) },
    });
    const group = child.pid!;
    running.add(group);
    let output = "";
    let errors = "";
    child.stdout.on("data", (data: Buffer) => (output += data.toString()));
    child.stderr.on("data", (data: Buffer) => (errors += data.toString()));
    const timer = setTimeout(() => {
      console.log(`  (no end after ${String(LIMIT)} seconds: stopped)`);
      stop(group);
    }, LIMIT * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(group);
      const failed = code === 0 ? [] : notPassed(output);
      if (code !== 0 && failed.length === 0)
        reject(new Error(`vitest did not run:\n${errors.slice(-2000)}`));
      else resolve(failed);
    });
  });
}

/** Do this for each, a few at a time. */
async function each<T>(
  items: readonly T[],
  lanes: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const left = [...items];
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let item = left.shift(); item !== undefined; item = left.shift())
        await work(item);
    }),
  );
}

/** Where it is, as `--at=` takes it: with the column or without. */
const placeOf = ({ path, line, column }: Mistake): string =>
  `${path}:${String(line)}:${String(column)}`;

async function main(): Promise<void> {
  const option = (name: string) =>
    process.argv
      .find((arg) => arg.startsWith(`--${name}=`))
      ?.slice(name.length + 3);
  const coverage = coverageReport(ROOT);
  if (!coverage) throw new Error("First: npm run test:coverage");
  const sources = [...readSources()].filter(([path]) => isProduction(path));
  const places = sources.flatMap(([path, text]) => placesIn(path, text));
  const at = option("at");
  const seed = Number(option("seed") ?? Date.now() % 100_000);
  const mistakes = at
    ? places.filter((place) => `${placeOf(place)}:`.startsWith(`${at}:`))
    : sample(places, Number(option("count") ?? 60), seed);
  if (mistakes.length === 0) throw new Error("No mistake can be made there.");
  const tests = readdirSync(join(ROOT, "src"), {
    recursive: true,
    encoding: "utf8",
  })
    .filter((path) => path.endsWith(".test.ts"))
    .map((path) => `src/${path}`)
    .sort();

  const lineOf = new Map(
    sources.map(([path, text]) => [path, text.split("\n")]),
  );
  const show = (mistake: Mistake) =>
    [
      placeOf(mistake),
      mistake.kind,
      lineOf.get(mistake.path)![mistake.line - 1].trim(),
    ].join("  ");
  const neverRun = mistakes.filter(
    ({ path, line }) => coverage.get(path)?.get(line) === 0,
  );
  const noticed: Mistake[] = [];
  let open: Mistake[] = [];
  const lanes = Math.max(1, Math.floor(availableParallelism() / 4));
  console.log(
    `${String(mistakes.length)} planted${at ? "" : `, seed ${String(seed)}`}. ` +
      "First the tests of each file's own name:",
  );
  await each(
    mistakes.filter((mistake) => !neverRun.includes(mistake)),
    lanes,
    async (mistake) => {
      const own = ownTests(mistake.path, tests);
      const failed =
        own.length > 0
          ? await failing([mistake], own, { workers: 3, bail: true })
          : [];
      const found = failed.length > 0;
      (found ? noticed : open).push(mistake);
      console.log(`  ${found ? "noticed" : "not yet"}  ${show(mistake)}`);
    },
  );

  if (open.length > 0) {
    console.log(`\nAll tests, with the other ${String(open.length)} at once:`);
    const failed = await failing(open, [], {
      workers: lanes * 3,
      bail: false,
    });
    console.log(`  ${String(failed.length)} test files fail. Which mistake?`);
    const suspects = failed.length > 0 ? open : [];
    await each(suspects, lanes, async (mistake) => {
      const alone = await failing([mistake], failed, {
        workers: 3,
        bail: true,
      });
      if (alone.length === 0) return;
      noticed.push(mistake);
      open = open.filter((one) => one !== mistake);
      console.log(`  noticed  ${show(mistake)}`);
    });
  }

  const list = (some: Mistake[]) =>
    some.map((mistake) => `\n  ${show(mistake)}`).join("");
  console.log(
    `\n${String(noticed.length)} of ${String(mistakes.length)} were noticed.` +
      `\n\nNot noticed, ${String(open.length)}. Read each: one without any effect ` +
      `does not count.${list(open)}` +
      `\n\nIn code that no unit test runs, ${String(neverRun.length)}.${list(neverRun)}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // No test run outlives this program, however it ends.
  process.on("exit", () => {
    running.forEach(stop);
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => process.exit(1));
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
