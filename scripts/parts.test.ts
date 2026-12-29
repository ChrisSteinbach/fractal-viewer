import { crossings, partOf, USES } from "./parts.ts";
import { linksOf, readSources } from "./source-measures.ts";

/** What still crosses a border, on the way to none: `file <- what it uses`. The
 * list only gets shorter. */
const LEFT = `
  background <- constants
  balloon-ball <- surface-de, surface-de-4d
  balloon-de <- surface-de, surface-de-4d
  camera-tween <- surface-de
  color <- chaos-game, chaos-game-4d
  flame-gpu <- flame-gpu-adaptive, flame-gpu-downsample, flame-gpu-histogram
  flame-gpu-4d <- flame-gpu-histogram
  flame-gpu-4d-pack <- flame
  flame-gpu-pack <- balloon-de, flame
  flame-look-morph <- morph-lerp
  glass-compute <- glass-source, surface-compute
  glass-device <- surface-background-layer, surface-compute
  glass-gpu <- surface-background-layer
  morph-budget <- constants, state
  morph-tween <- orbit
  mutation-needs <- bulb-de, surface-de, surface-de-4d
  point-tiling-session <- surface-de, surface-de-4d
  points-scene <- guide-scene, picture-scene, solid-scene, state
  presets-tables <- glass
  project4 <- flame
  solid-scene <- state
  solid-tiling-session <- surface-de, surface-de-4d
  subject-variation <- morph
  surface-compute-frames <- scene, surface-session-facts
  surface-de-gpu-entry <- real-light
  surface-focus <- real-light-levels
  surface-material-4d-create <- constants, voxel-material
  surface-material-create <- constants, voxel-material
  surface-scene <- state
  surface-scene-compute <- voxel-material
  surface-scene-systems <- state, surface-optics-backend, voxel-material
  swirl-lens-edit <- chaos-game, surface-de, surface-de-4d
  types <- surface-pattern
  voxel-material <- constants
  webgpu-access <- surface-compute-reprobe
`;

/** The same for tests, which are to move with the part they test. */
const LEFT_IN_TESTS = `
  affine4.test <- chaos-game, chaos-game-4d
  background.test <- constants
  balloon-ball.test <- surface-de, surface-de-4d
  balloon-de.test <- surface-de, surface-de-4d
  cloud-worker-core.test <- state
  color.test <- chaos-game, chaos-game-4d
  depth-inflate.test <- chaos-game, chaos-game-4d
  depth-lift.test <- chaos-game, chaos-game-4d, flame, flame-4d, voxel
  flame-gpu-4d.test <- flame
  flame-gpu.test <- flame, morph, surface-de-gpu
  morph-budget.test <- constants
  mutate-system.test <- bulb-de, surface-de, surface-de-4d
  mutation-needs.test <- surface-de, surface-de-4d
  presets.test <- chaos-game, chaos-game-4d, escape-de, escape-de-4d, surface-de, surface-de-4d
  project4.test <- flame
  sphairahedron-sample.test <- sphairahedron-de, sphairahedron-de-4d
  sphairahedron.test <- sphairahedron-sample
  sphere-inversion-sample.test <- sphere-inversion-de, sphere-inversion-de-4d, sphere-inversion-oracle
  surface-compute-frames.test <- scene, surface-session-facts
  surface-lighting.test <- surface-de-gpu
  surface-scene-pictures.test <- scene-surface.fixture
  surface-slots.test <- surface-system-program-4d
  swirl-lens-edit.test <- surface-de, surface-de-4d
  swirl-lens.test <- balloon-de, chaos-game, chaos-game-4d, point-tiling-session, solid-tiling-session, surface-de, surface-de-4d
  webgpu-access.test <- surface-compute-reprobe
`;

const rows = (list: string): string[] =>
  list
    .trim()
    .split("\n")
    .map((row) => row.trim())
    .sort();

// Here and not in a test, because it takes seconds and a test has a time limit.
const found = crossings(linksOf(readSources()));

describe("the parts of the project", () => {
  it("use only what they may", () => {
    expect(
      found,
      "A part may use only what scripts/parts.ts allows it. A renderer uses no " +
        "other renderer and nothing of the app around it: put what both need into " +
        "the shared part it belongs to, or let the app hand it over. Where a link " +
        "is gone, take it out of the list in this test, so that it stays gone. " +
        'The reasons are in docs/architecture.md, "The parts".',
    ).toEqual([...rows(LEFT), ...rows(LEFT_IN_TESTS)].sort());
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
    expect(link("app/voxel-material.ts", "app/state.ts")).toHaveLength(1);
  });

  it("is not a renderer that uses what the renderers share", () => {
    expect(link("app/flame-worker.ts", "fractal/chaos-game.ts")).toEqual([]);
    expect(link("app/state.ts", "app/surface-compute.ts")).toEqual([]);
  });

  it("is a test that needs more than the part it tests", () => {
    expect(link("fractal/flame.test.ts", "fractal/voxel.ts")).toHaveLength(1);
    expect(link("fractal/flame.test.ts", "fractal/presets.ts")).toEqual([]);
    expect(link("fractal/flame.ts", "fractal/presets.ts")).toHaveLength(1);
  });

  it("knows a new file by its place, unless its name says otherwise", () => {
    expect(partOf("src/fractal/something-new.ts")).toBe("shape");
    expect(partOf("src/app/something-new.ts")).toBe("app");
    expect(partOf("src/app/flame-something-new.ts")).toBe("flame");
  });
});
