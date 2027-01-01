import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { crossings, partOf, USES } from "./parts.ts";
import { linksOf, readSources } from "./source-measures.ts";

// Here and not in a test, because it takes seconds and a test has a time limit.
const links = linksOf(readSources());
const found = crossings(links);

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

  it("have the notes on their files in documents of their own name", () => {
    const folder = new Map(
      [...links.keys()].map((path) => [basename(path), path.split("/")[1]]),
    );
    const strays = readdirSync("docs/modules").flatMap((document) => {
      const [part] = document.split(/[-.]/);
      const notes = readFileSync(`docs/modules/${document}`, "utf8");
      return [...notes.matchAll(/^- `([\w-]+\.ts)`/gm)]
        .filter(([, file]) => folder.get(file) !== part)
        .map(([, file]) => `${file} in ${document}`);
    });
    expect(
      strays,
      "The note on a file goes along when the file moves to another part, " +
        "and goes when the file goes.",
    ).toEqual([]);
  });
});

describe("what crosses a border", () => {
  const link = (from: string, to: string) =>
    crossings(
      new Map([[`src/${from}`, new Set([`src/${to}`, "scripts/parts.ts"])]]),
    );

  it("is a renderer that uses another one, or the app", () => {
    expect(link("flame/flame-worker.ts", "surface/surface-compute.ts")).toEqual(
      ["src/flame/flame-worker.ts <- src/surface/surface-compute.ts"],
    );
    expect(link("solid/voxel-material.ts", "app/state-model.ts")).toHaveLength(
      1,
    );
  });

  it("is not a renderer that uses what the renderers share", () => {
    expect(link("flame/flame-worker.ts", "chaos/chaos-game.ts")).toEqual([]);
    expect(link("app/state-model.ts", "surface/surface-compute.ts")).toEqual(
      [],
    );
  });

  it("is a test that needs more than the part it tests", () => {
    expect(link("flame/flame.test.ts", "solid/voxel.ts")).toHaveLength(1);
    expect(link("flame/flame.test.ts", "examples/presets-flakes.ts")).toEqual(
      [],
    );
    expect(link("flame/flame.ts", "examples/presets-flakes.ts")).toHaveLength(
      1,
    );
  });

  it("keeps graphics comparisons within their renderer's dependencies", () => {
    expect(link("app/gpu-bench/flame-runs.ts", "flame/flame.ts")).toEqual([]);
    expect(
      link("app/gpu-bench/flame-runs.ts", "app/state-model.ts"),
    ).toHaveLength(1);
    expect(
      link("app/gpu-bench/real-light-cells.ts", "app/gpu-bench/glass.ts"),
    ).toHaveLength(1);
    expect(
      link("app/gpu-bench/glass.ts", "app/gpu-bench/glass-scenes.ts"),
    ).toHaveLength(1);
    expect(
      link("app/gpu-bench/glass-page.ts", "app/gpu-bench/glass-scenes.ts"),
    ).toEqual([]);
  });

  it("allows fixtures and shared helpers in the graphics comparisons", () => {
    expect(
      link("app/gpu-bench/surface-section.ts", "examples/presets-flakes.ts"),
    ).toEqual([]);
    expect(
      link("app/gpu-bench/surface-section.ts", "app/gpu-bench/page.ts"),
    ).toEqual([]);
    expect(
      link("app/gpu-bench/page.ts", "app/gpu-bench/surface-section.ts"),
    ).toHaveLength(1);
    expect(link("app/gpu-bench/page.ts", "browser/render-backend.ts")).toEqual(
      [],
    );
  });

  it("is not a file in a folder that nobody named a part", () => {
    expect(partOf("src/flame/something-new.ts")).toBe("flame");
    expect(() => partOf("src/something-new/a.ts")).toThrow("something-new");
  });
});
