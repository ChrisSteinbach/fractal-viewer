/**
 * THE PARTS OF THE PROJECT. Each is a folder of `src/`, and its tests are in there
 * with it. This says which other parts each may use, and `parts.test.ts` holds it.
 * What each of them is, and why they are cut this way: `docs/architecture.md`
 * ("The parts").
 *
 * A renderer never uses another renderer, nor the app around it. What two of them
 * need belongs to neither: it is a part of its own, named for what it is. So a
 * part can be split off with its tests, without copying code.
 */

export type Part =
  | "shape"
  | "look"
  | "view"
  | "chaos"
  | "bounds"
  | "distance"
  | "browser"
  | "examples"
  | "remix"
  | "points"
  | "flame"
  | "solid"
  | "glass"
  | "surface"
  | "app";

/** What every renderer may use. */
export const SHARED: Part[] = [
  "shape",
  "look",
  "view",
  "chaos",
  "bounds",
  "distance",
  "browser",
];
export const RENDERERS: Part[] = [
  "points",
  "flame",
  "solid",
  "glass",
  "surface",
];

/** What each part may use besides itself. */
export const USES: Record<Part, readonly Part[]> = {
  shape: [],
  look: ["shape"],
  view: ["shape"],
  chaos: ["shape", "look"],
  bounds: ["shape", "look", "chaos"],
  distance: ["shape", "look", "chaos", "bounds"],
  browser: [],
  examples: ["shape", "look"],
  remix: ["shape", "look", "chaos", "bounds", "examples"],
  points: SHARED,
  flame: SHARED,
  solid: SHARED,
  glass: SHARED,
  surface: SHARED,
  app: [...SHARED, ...RENDERERS, "examples", "remix"],
};

/** The part that a source file belongs to: the folder it is in. */
export function partOf(path: string): Part {
  const folder = path.split("/")[1];
  if (!(folder in USES))
    throw new Error(`${path}: scripts/parts.ts knows no part "${folder}"`);
  return folder as Part;
}

/** Benchmark pages stay in Vite's app root. Their comparisons belong to the
 * renderer they exercise. Shared runner support serves every comparison. */
function comparisonPart(path: string): Part | "shared" | undefined {
  const prefix = "src/app/gpu-bench/";
  if (!path.startsWith(prefix)) return undefined;
  if (/\.(css|html)$/.test(path)) return "app";
  const name = path.slice(prefix.length).replace(/(?:\.test)?\.ts$/, "");
  if (
    /-page(?:-scenes)?$/.test(name) ||
    name.startsWith("scratch-") ||
    name === "glass-scenes"
  )
    return "app";
  if (name.startsWith("flame-")) return "flame";
  if (name === "glass") return "glass";
  if (
    /^(real-light|surface-|sphere-inversion|condensation)/.test(name) ||
    ["chaos", "schedule", "root-hidden", "tiling-symmetry"].includes(name)
  )
    return "surface";
  if (["page", "equal-n", "shard"].includes(name) || name.startsWith("runner-"))
    return "shared";
  throw new Error(`${path}: scripts/parts.ts knows no comparison owner`);
}

/** Whether this file may use that one. A test belongs to the part of the file it
 * tests, and may use the ready-made scenes as examples. */
export function mayUse(path: string, other: string): boolean {
  const fromComparison = comparisonPart(path);
  const toComparison = comparisonPart(other);
  if (!fromComparison && toComparison) return false;
  if (toComparison === "shared") return true;
  const needed = toComparison ?? partOf(other);
  if (fromComparison === "shared") return needed === "browser";
  const part = fromComparison ?? partOf(path);
  const isTest =
    fromComparison !== undefined || /\.(test|fixture)\.ts$/.test(path);
  return (
    needed === part ||
    USES[part].includes(needed) ||
    (isTest && needed === "examples")
  );
}

/** What each file uses that it may not, as `file <- file, file`. */
export function crossings(
  links: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const inside = (path: string) =>
    path.startsWith("src/") && !/\/sw\/|\.d\.ts$/.test(path);
  return [...links]
    .filter(([path]) => inside(path))
    .flatMap(([path, from]) => {
      const others = [...from]
        .filter((other) => inside(other) && !mayUse(path, other))
        .sort();
      return others.length > 0 ? [`${path} <- ${others.join(", ")}`] : [];
    })
    .sort();
}
