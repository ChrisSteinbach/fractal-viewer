/**
 * A PART BUILT AND TESTED BY ITSELF:
 *
 *   npm run part:alone flame
 *
 * It copies the part's folder and those that it takes something from to an empty
 * place, with their tests and nothing else of the project, checks the types there
 * and runs the tests. This is what the part would take along if it were split off
 * ("The parts" in `docs/architecture.md`). Several parts take their turns, and
 * `--keep` leaves the copies and says where they are.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mayUse, type Part, partOf, USES } from "./parts.ts";
import { linksOf, readSources } from "./source-measures.ts";

const ROOT = join(import.meta.dirname, "..");

/** This part and those that its files and tests take something from, directly or
 * through others. What they may not take is left behind, and is then missed. */
export function takenAlong(
  part: Part,
  links: ReadonlyMap<string, ReadonlySet<string>>,
): Part[] {
  const along = new Set<Part>([part]);
  // A set also goes through what is added to it on the way.
  for (const next of along)
    for (const [path, others] of links)
      if (path.startsWith(`src/${next}/`))
        for (const other of others)
          if (other.startsWith("src/") && mayUse(path, other))
            along.add(partOf(other));
  return [...along];
}

/** An empty place with these parts in it, and what a project needs around them. */
function copyOf(parts: readonly Part[]): string {
  const place = mkdtempSync(join(tmpdir(), `part-${parts[0]}-`));
  for (const part of parts)
    cpSync(join(ROOT, "src", part), join(place, "src", part), {
      recursive: true,
    });
  for (const file of ["package.json", "tsconfig.json", "vitest.config.ts"])
    cpSync(join(ROOT, file), join(place, file));
  symlinkSync(join(ROOT, "node_modules"), join(place, "node_modules"));
  return place;
}

/** Runs one of the project's programs there, and gives what it printed. */
function run(place: string, program: string, ...args: string[]) {
  const child = spawn(join(ROOT, "node_modules/.bin", program), args, {
    cwd: place,
    env: { ...process.env, NO_COLOR: "1" },
  });
  let printed = "";
  child.stdout.on("data", (text) => (printed += String(text)));
  child.stderr.on("data", (text) => (printed += String(text)));
  return new Promise<{ passed: boolean; printed: string }>((done) =>
    child.on("close", (code) => done({ passed: code === 0, printed })),
  );
}

/** Checks one part by itself, says how that went, and whether it stands. */
async function alone(
  part: Part,
  along: readonly Part[],
  keep: boolean,
): Promise<boolean> {
  const place = copyOf(along);
  const started = Date.now();
  const [types, tests] = await Promise.all([
    run(place, "tsc", "--noEmit"),
    // The cache would go into the project's own node_modules.
    run(place, "vitest", "run", "--reporter=dot", "--no-cache"),
  ]);
  const passed = types.passed && tests.passed;
  const files = readdirSync(join(place, "src"), { recursive: true }).filter(
    (file) => String(file).endsWith(".ts"),
  );
  const count = /^ +Tests +(.*)/m.exec(tests.printed)?.[1] ?? "none ran";
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    `${part} ${passed ? "stands" : "DOES NOT STAND"} by itself, in ` +
      `${files.length} files with ${along.slice(1).join(", ") || "no other part"}.\n` +
      `Tests: ${count}, ${seconds} s${keep ? `, in ${place}` : ""}`,
  );
  if (!types.passed) console.log(types.printed);
  if (!tests.passed) console.log(tests.printed);
  if (!keep) rmSync(place, { recursive: true });
  return passed;
}

async function main(args: string[]): Promise<void> {
  const parts = args.filter((arg) => arg !== "--keep") as Part[];
  if (parts.length === 0 || parts.some((part) => !(part in USES))) {
    console.error(`Which part? ${Object.keys(USES).join(", ")}`);
    process.exit(2);
  }
  const links = linksOf(readSources());
  for (const part of parts)
    if (!(await alone(part, takenAlong(part, links), args.includes("--keep"))))
      process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
