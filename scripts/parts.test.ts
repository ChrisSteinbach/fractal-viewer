import { crossings, partOf, USES } from "./parts.ts";
import { linksOf, readSources } from "./source-measures.ts";

// Here and not in a test, because it takes seconds and a test has a time limit.
const found = crossings(linksOf(readSources()));

describe("the parts of the project", () => {
  it("use only what they may", () => {
    expect(
      found,
      "A part may use only what scripts/parts.ts allows it. A renderer uses no " +
        "other renderer and nothing of the app around it: put what both need into " +
        "the shared part it belongs to, or let the app hand it over. A test that " +
        "needs two parts belongs to the upper one. The reasons are in " +
        'docs/architecture.md, "The parts".',
    ).toEqual([]);
  });

  it("lie on top of each other, so that none needs itself through others", () => {
    const below = (part: keyof typeof USES, path: string[] = []): string[] =>
      path.includes(part)
        ? [[...path, part].join(" > ")]
        : USES[part].flatMap((other) => below(other, [...path, part]));
    expect(below("app")).toEqual([]);
  });
});

describe("what crosses a border", () => {
  const link = (from: string, to: string) =>
    crossings(
      new Map([[`src/${from}`, new Set([`src/${to}`, "scripts/parts.ts"])]]),
    );

  it("is a renderer that uses another one, or the app", () => {
    expect(link("app/flame-worker.ts", "app/surface-compute.ts")).toEqual([
      "flame-worker <- surface-compute",
    ]);
    expect(link("app/voxel-material.ts", "app/state-model.ts")).toHaveLength(1);
  });

  it("is not a renderer that uses what the renderers share", () => {
    expect(link("app/flame-worker.ts", "fractal/chaos-game.ts")).toEqual([]);
    expect(link("app/state-model.ts", "app/surface-compute.ts")).toEqual([]);
  });

  it("is a test that needs more than the part it tests", () => {
    expect(link("fractal/flame.test.ts", "fractal/voxel.ts")).toHaveLength(1);
    expect(link("fractal/flame.test.ts", "fractal/presets-flakes.ts")).toEqual(
      [],
    );
    expect(link("fractal/flame.ts", "fractal/presets-flakes.ts")).toHaveLength(
      1,
    );
  });

  it("knows a new file by its place, unless its name says otherwise", () => {
    expect(partOf("src/fractal/something-new.ts")).toBe("shape");
    expect(partOf("src/app/something-new.ts")).toBe("app");
    expect(partOf("src/app/flame-something-new.ts")).toBe("flame");
  });
});
