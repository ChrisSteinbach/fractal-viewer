import { limitGrowth, mutationNeeds } from "./mutation-needs";
import type { GrowingTrait } from "./mutation-needs";
import { hyperkifs, mandelboxKifs } from "../examples/presets-surface";
import { presetTransforms } from "../examples/presets-catalog";
import { analyzeSurfaceSystem } from "../bounds/surface-de-prepare";
import { analyzeSurfaceSystem4 } from "../bounds/surface-de-prepare-4d";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

const NO_SYMMETRY = { order: 1, plane: "xz" } as const;
const TRAITS: GrowingTrait[] = [
  "spatialGeometry",
  "nonlinearVariations",
  "fourDExtension",
];

const map = (over: Partial<Transform>): Transform => ({
  id: 0,
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [0.5, 0.5, 0.5],
  ...over,
});

/** The map with every trait that can grow it grown by `factor`. */
const grown = (base: Transform, factor: number): Transform => ({
  ...base,
  scale: base.scale.map((v) => v * factor) as Vec3,
  variations: base.variations?.map((v) => ({
    ...v,
    weight: v.weight * factor,
  })),
  ...(base.w && {
    w: {
      ...base.w,
      ...(base.w.scale !== undefined && { scale: base.w.scale * factor }),
    },
  }),
});

const limited = (child: Transform, base: Transform): Transform => {
  const result = { ...child };
  for (const trait of TRAITS) limitGrowth(result, base, trait);
  return result;
};

describe("a map that shrinks space", () => {
  it.each([
    ["3D folds", mandelboxKifs(), analyzeSurfaceSystem],
    ["4D folds", hyperkifs(), analyzeSurfaceSystem4],
  ])("goes on shrinking it when all its traits grow: %s", (_, maps, judge) => {
    const child = maps.map((base) => grown(base, 1.3));
    expect(judge(child, null, null, NO_SYMMETRY).status).toBe("ineligible");
    const kept = child.map((one, i) => limited(one, maps[i]));
    expect(judge(kept, null, null, NO_SYMMETRY).status).toBe("eligible");
  });

  it("grows as it likes where there is room, and may always shrink", () => {
    for (const [base, factor] of [
      [map({}), 1.2],
      [map({ scale: [0.93, 0.93, 0.93] }), 0.8],
    ] as const) {
      const child = grown(base, factor);
      expect(limited(child, base)).toEqual(child);
    }
  });

  it("keeps its own proportions when it is taken back", () => {
    const base = map({ scale: [0.9, 0.9, 0.9] });
    const child = { ...base, scale: [1.2, 0.6, -0.3] as Vec3 };
    const { scale } = limited(child, base);
    expect(scale[0]).toBeLessThan(0.94);
    expect(scale[1] / scale[0]).toBeCloseTo(0.5, 12);
    expect(scale[2] / scale[0]).toBeCloseTo(-0.25, 12);
  });

  it("limits a W scale of its own, and the axes beside it", () => {
    const base = map({ scale: [0.9, 0.9, 0.9], w: { scale: 0.9 } });
    const child = grown(base, 1.3);
    const kept = limited(child, base);
    expect(kept.scale[0]).toBeLessThan(0.94);
    expect(kept.w!.scale).toBeLessThan(0.94);
  });

  it("lets no trait depend on what became of another", () => {
    const [base] = mandelboxKifs();
    const child = grown(base, 1.3);
    const alone = { ...base, variations: child.variations };
    limitGrowth(alone, base, "nonlinearVariations");
    expect(limited(child, base).variations).toEqual(alone.variations);
  });
});

it("leaves a map alone that Surface has no such bound for", () => {
  for (const base of [
    // Stretches space, as a Mandelbox has to.
    map({ scale: [1.1, 1.1, 1.1] }),
    // Not a fold.
    map({ variations: [{ type: "swirl", weight: 0.9 }] }),
    // Stamps a shape, and is not repeated.
    map({
      scale: [0.95, 0.95, 0.95],
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.4 }, combine: "union" },
        ],
      },
    }),
  ]) {
    const child = grown(base, 1.3);
    expect(limited(child, base)).toEqual(child);
  }
});

describe("what a scene needs", () => {
  const needsOf = (transforms: Transform[], more = {}) =>
    mutationNeeds({
      transforms,
      finalTransform: null,
      symmetry: NO_SYMMETRY,
      ...more,
    });

  it("is its strength for a Mandelbulb, and for no other formula", () => {
    expect(needsOf(presetTransforms("mandelbulbClassic")).strength).toBe(true);
    expect(needsOf(presetTransforms("mandelboxClassic")).strength).toBe(false);
  });

  it("is an even scale where a shape trap has geometry", () => {
    const shape = {
      parts: [{ primitive: { kind: "sphere", radius: 1 }, combine: "union" }],
    };
    const maps = presetTransforms("foldChainGear");
    expect(needsOf(maps, { shapeTrap: { shape } }).evenScale).toBe(false);
    expect(
      needsOf(maps, { shapeTrap: { shape, geometry: true } }).evenScale,
    ).toBe(true);
  });
});
