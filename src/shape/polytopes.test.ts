import { applyAffine4, composeAffine4, toTransform4 } from "./affine4";
import {
  DUOPRISM,
  PENTATOPE,
  polytopeOf,
  SIXTEEN_CELL,
  TESSERACT,
  TWENTY_FOUR_CELL,
  type Polytope,
} from "./polytopes";
import {
  PRESET_NAMES,
  presetTransforms,
  type Preset,
} from "../examples/presets-catalog";
import type { Transform } from "./types";
import type { Vec4 } from "./vec";

const lengthOf = ([a, b]: [Vec4, Vec4]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);

const POLYTOPES: [string, Preset, Polytope, number, number][] = [
  // Unit circumradius: |a − b|² = 2 − 2·(a·b) = 2.5 for every pair.
  ["pentatope", "pentatope", PENTATOPE, 10, Math.sqrt(2.5)],
  ["tesseract", "tesseract", TESSERACT, 32, 1.3],
  // The four opposite pairs, 2.6 apart, are no edges.
  ["16-cell", "sixteenCell", SIXTEEN_CELL, 24, 1.3 * Math.SQRT2],
  // As long as the circumradius, which no other regular 4-polytope's are.
  ["24-cell", "twentyFourCell", TWENTY_FOUR_CELL, 96, 1.4],
  // Each triangle's sides. A step along both triangles is no edge.
  ["duoprism", "duoprism", DUOPRISM, 18, 1.3 * Math.sqrt(1.5)],
];

describe.each(POLYTOPES)("the %s", (_, preset, polytope, count, length) => {
  it(`has ${String(count)} edges of one length`, () => {
    expect(polytope.edges).toHaveLength(count);
    for (const edge of polytope.edges)
      expect(lengthOf(edge)).toBeCloseTo(length, 9);
  });

  it("has a corner for each map of its preset, which holds it in place", () => {
    const maps = presetTransforms(preset);
    expect(maps).toHaveLength(polytope.corners.length);
    maps.forEach((map, i) => {
      const corner = polytope.corners[i];
      const moved = applyAffine4(composeAffine4(toTransform4(map)), ...corner);
      expect(lengthOf([moved, corner])).toBeLessThan(1e-12);
    });
  });
});

describe("the polytope a scene is made of", () => {
  const edited = (
    preset: Preset,
    count: number,
    edit: (map: Transform) => Transform,
  ) => presetTransforms(preset).map((map, i) => (i < count ? edit(map) : map));
  const moved = (map: Transform): Transform => ({
    ...map,
    position: [map.position[0] + 0.1, map.position[1], map.position[2]],
  });

  it("is found for the presets that have one, and for no other", () => {
    const found = PRESET_NAMES.map(
      (name) => [name, polytopeOf(presetTransforms(name))] as const,
    ).filter(([, polytope]) => polytope !== null);
    expect(new Map(found)).toEqual(
      new Map<Preset, Polytope>([
        ["pentatope", PENTATOPE],
        // The pentatope's maps under a lens, or repeated.
        ["swirlPentatope", PENTATOPE],
        ["pentatopePinwheel", PENTATOPE],
        ["tiledPentatope", PENTATOPE],
        ["mirroredLattice4", PENTATOPE],
        ["tesseract", TESSERACT],
        ["sixteenCell", SIXTEEN_CELL],
        ["twentyFourCell", TWENTY_FOUR_CELL],
        ["tiledTwentyFourCell", TWENTY_FOUR_CELL],
        ["duoprism", DUOPRISM],
      ]),
    );
  });

  it("is the same after the scene was saved, which rounds its numbers", () => {
    const rounded = (n: number) => Math.round(n * 10_000) / 10_000;
    for (const [, preset, polytope] of POLYTOPES) {
      const saved = presetTransforms(preset).map((map): Transform => ({
        ...map,
        position: [
          rounded(map.position[0]),
          rounded(map.position[1]),
          rounded(map.position[2]),
        ],
        scale: [
          rounded(map.scale[0]),
          rounded(map.scale[1]),
          rounded(map.scale[2]),
        ],
        w: { position: rounded(map.w?.position ?? 0) },
      }));
      expect(polytopeOf(saved)).toBe(polytope);
    }
  });

  it("does not depend on colours, weights or the order of the maps", () => {
    const maps = edited("tesseract", 16, (map) => ({
      ...map,
      weight: 3,
      colorIndex: 0.2,
      opacity: 0.5,
    }));
    expect(polytopeOf(maps.reverse())).toBe(TESSERACT);
  });

  it.each([
    ["moved", moved],
    ["turned", (map: Transform) => ({ ...map, rotation: [0, 0, 1] as const })],
    ["bent", (map: Transform) => ({ ...map, variations: [SWIRL] })],
  ])("stays while most maps hold their corners: %s", (_, edit) => {
    const change = edit as (map: Transform) => Transform;
    expect(polytopeOf(edited("tesseract", 7, change))).toBe(TESSERACT);
    expect(polytopeOf(edited("tesseract", 8, change))).toBeNull();
  });

  it("stays when a map is taken out or added", () => {
    const maps = presetTransforms("pentatope");
    expect(polytopeOf(maps.slice(1))).toBe(PENTATOPE);
    expect(polytopeOf([...maps, moved(maps[0])])).toBe(PENTATOPE);
    expect(polytopeOf(maps.slice(3))).toBeNull();
  });

  it("is none for maps that all hold the same corner, or every point", () => {
    const [map] = presetTransforms("pentatope");
    expect(polytopeOf([map, map, map, map, map])).toBeNull();
    const still: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    expect(polytopeOf([still, still, still, still, still])).toBeNull();
    expect(polytopeOf([])).toBeNull();
  });
});

const SWIRL = { type: "swirl" as const, weight: 0.5 };
