import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import { resolveTiling } from "../shape/tiling";
import type { ShapeSpec } from "../shape/types";

/** The distance library real light compiles behind its own passes. */
function library(options: Partial<SurfaceGpuKernelOptions>): string {
  return surfaceDeKernelWgsl({
    mode: "shade",
    width: 12,
    shadeDeWidth: 6,
    workgroupSize: 64,
    sharedFrontier: false,
    bnbStage2: false,
    realLight: true,
    ...options,
  }).replace(/\/\/.*/g, "");
}

/** Every function of a WGSL module, by name. */
function functionsOf(wgsl: string): Map<string, string> {
  return new Map(
    [...wgsl.matchAll(/^fn (\w+)\([\s\S]*?^}/gm)].map((m) => [m[1], m[0]]),
  );
}

/**
 * The searches that were not told how far to look, among all that real light
 * can reach. A search reads `realLightReach` as if it were an argument, and
 * may change it. So every call needs its own assignment first; only a search
 * that hands its own call on whole may leave out the first one.
 */
function searchesWithoutReach(wgsl: string): string[] {
  const functions = functionsOf(wgsl);
  const isSearch = (name: string): boolean =>
    /^surfaceDE(?!HitInfo)/.test(name) && functions.has(name);
  const callsOf = (name: string): string[] =>
    [...functions.get(name)!.matchAll(/\b(\w+)\(/g)]
      .map((m) => m[1])
      .filter((callee) => callee !== name && functions.has(callee));
  const reached = new Set<string>();
  const visit = (name: string): void => {
    if (reached.has(name)) return;
    reached.add(name);
    callsOf(name).forEach(visit);
  };
  [...functions.keys()].filter((n) => n.startsWith("realLight")).forEach(visit);
  const searches = (name: string, seen = new Set<string>()): boolean =>
    !seen.has(name) &&
    (isSearch(name) ||
      callsOf(name).some((callee) => searches(callee, seen.add(name))));

  const missing: string[] = [];
  for (const name of reached) {
    const text = functions.get(name)!;
    const body = text.slice(text.indexOf("{") + 1);
    const tokens = [
      ...body.matchAll(
        /realLightReach = |\b(?:for|while|loop|return)\b|\b(\w+)\(|[{};]/g,
      ),
    ];
    let told = isSearch(name);
    /** Runs from one token to the end of its block, loops twice around. */
    const run = (from: number): number => {
      let returning = false;
      let looping = false;
      for (let i = from; i < tokens.length; i++) {
        const [token, callee] = tokens[i];
        if (token === "}") return i;
        if (token === "{") {
          const end = run(i + 1);
          if (looping) run(i + 1);
          looping = false;
          i = end;
        } else if (token === ";") returning = false;
        else if (token === "return") returning = true;
        else if (/^(for|while|loop)$/.test(token)) looping = true;
        else if (token.startsWith("realLightReach")) told = true;
        else if (functions.has(callee) && searches(callee)) {
          if (isSearch(callee) && !told) missing.push(`${name}: ${callee}`);
          // What a returned call leaves behind concerns nobody after it.
          if (!returning) told = false;
        }
      }
      return tokens.length;
    };
    run(0);
  }
  return [...new Set(missing)];
}

describe("real light's distance library", () => {
  const box: ShapeSpec = {
    parts: [
      {
        primitive: { kind: "box", half: [0.5, 0.5, 0.5] },
        combine: "union",
      },
    ],
  };
  const condensation = {
    mapCount: 2,
    emitters: [{ shape: box, shadeIndex: 2, sigmaMin: 1 }],
  };
  const shapes: [string, Partial<SurfaceGpuKernelOptions>][] = [
    ["3D maps", { core: "affine" }],
    ["3D folds", { core: "fold" }],
    ["3D folds of condensed shapes", { core: "fold", condensation }],
    [
      "3D folds on a schedule",
      { core: "fold", schedule: { mapCount: 2, scheduleMapCount: 2 } },
    ],
    ["an escape-time shape", { core: "escape" }],
    ["a Mandelbulb", { core: "bulb" }],
    ["a sphere inversion", { core: "sphereInv" }],
    ["a twisted sponge", { core: "menger" }],
    ["a sphairahedron", { core: "sphaira" }],
    ["4D maps", { core: "affine4" }],
    ["a 4D slice with exact thickness", { core: "affine4", slabExt: true }],
    ["4D folds", { core: "fold4" }],
    [
      "a thick 4D slice through folds",
      { core: "fold4", slabExt: true, slabCover: true },
    ],
    [
      "a thick 4D slice through maps, in pieces",
      { core: "affine4", slabExt: true, slabCover: true },
    ],
  ];
  const lattice = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 3);
  const around: [string, Partial<SurfaceGpuKernelOptions>][] = [
    ["alone", {}],
    ["on a floor", { groundPlane: true, floorPattern: true }],
    ["through a final fold", { lens: true }],
    ["through a moved final fold", { lens: true, lensPost: true }],
    ["in a balloon", { balloon: true }],
    ["through a final fold, in a balloon", { lens: true, balloon: true }],
    ["mirrored without end", { tiling: lattice }],
    ["with a pattern", { pattern: true, finish: true }],
  ];
  const finite = {
    three: resolveTiling({ group: "b3" })!,
    four: resolveTiling({ group: "f4" })!,
  };

  it.each(shapes)("tells every search of %s how far to look", (_, shape) => {
    const tiling = shape.core!.endsWith("4") ? finite.four : finite.three;
    let compiled = 0;
    for (const [name, extra] of [
      ...around,
      ["mirrored", { tiling }] as (typeof around)[number],
      ["mirrored, final fold", { tiling, lens: true }] as const,
    ]) {
      let wgsl: string;
      try {
        wgsl = library({ ...shape, ...extra });
      } catch {
        // Not every shape takes every surrounding.
        continue;
      }
      compiled++;
      expect({ [name]: searchesWithoutReach(wgsl) }).toEqual({ [name]: [] });
    }
    expect(compiled).toBeGreaterThan(1);
  });

  it("would notice a search that was told nothing", () => {
    const wgsl = library({ core: "fold", lens: true });
    const told = /realLightReach = [^;]+;\s*(var term = )/;
    expect(wgsl).toMatch(told);
    expect(searchesWithoutReach(wgsl.replace(told, "$1"))).toEqual([
      "surfaceDE: surfaceDECore",
    ]);
  });
});
