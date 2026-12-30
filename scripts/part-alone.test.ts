import { takenAlong } from "./part-alone.ts";

describe("what a part takes along when it is split off", () => {
  const links = new Map([
    ["src/flame/flame.ts", new Set(["src/chaos/chaos-game.ts"])],
    ["src/chaos/chaos-game.ts", new Set(["src/shape/affine.ts"])],
    ["src/shape/affine.ts", new Set<string>()],
    ["src/look/color.ts", new Set<string>()],
  ]);

  it("is what it uses, directly or through others, and nothing else", () => {
    expect(takenAlong("flame", links)).toEqual(["flame", "chaos", "shape"]);
  });

  it("is also what only its tests use", () => {
    const withTest = new Map([
      ...links,
      ["src/flame/flame.test.ts", new Set(["src/examples/presets.ts"])],
    ]);
    expect(takenAlong("flame", withTest)).toContain("examples");
  });

  it("is never what it may not use, so that the copy fails without it", () => {
    const withApp = new Map([
      ...links,
      ["src/flame/flame-params.ts", new Set(["src/app/state-params.ts"])],
    ]);
    expect(takenAlong("flame", withApp)).not.toContain("app");
  });
});
