import { lerpVariations } from "../remix/morph-variations";
import { jitterVariationEntry } from "../remix/mutate-variations";
import { mulberry32 } from "../shape/rng";
import { VARIATION_TYPES } from "../shape/types";
import type { Variation } from "../shape/types";
import { decodeVariations, encodeVariations } from "./persist-variations";
import { variationFields } from "./variation-fields";

/** Every setting of every variation that the panel offers. A new one is in these tests
 * from its first day, and fails them until a morph, a saved scene and a mutation each
 * carry it. */
const SETTINGS = VARIATION_TYPES.flatMap((type) =>
  variationFields({ type, weight: 1 }).map(({ key, classic, min, max }) => ({
    type,
    key,
    classic,
    min,
    max,
  })),
);

describe("a setting of a variation in a morph", () => {
  it.each(SETTINGS)(
    "$type $key goes evenly from one value to the other",
    ({ type, key, classic }) => {
      const at = (value: number): Variation[] => [
        { type, weight: 1, [key]: value },
      ];

      const halfway = lerpVariations(
        at(classic + 0.25),
        at(classic + 0.75),
        0.5,
      );

      expect(halfway).toEqual([
        { type, weight: 1, [key]: expect.closeTo(classic + 0.5, 10) },
      ]);
    },
  );

  it.each(SETTINGS)(
    "$type $key goes to its classic value where the other side has none",
    ({ type, key, classic }) => {
      const set: Variation[] = [{ type, weight: 1, [key]: classic + 0.5 }];
      const unset: Variation[] = [{ type, weight: 1 }];

      const expected = [
        { type, weight: 1, [key]: expect.closeTo(classic + 0.25, 10) },
      ];
      expect(lerpVariations(set, unset, 0.5)).toEqual(expected);
      expect(lerpVariations(unset, set, 0.5)).toEqual(expected);
    },
  );

  it.each(SETTINGS)(
    "$type $key comes from the last of two entries of its type",
    ({ type, key, classic }) => {
      const twice: Variation[] = [
        { type, weight: 1, [key]: classic + 0.25 },
        { type, weight: 1, [key]: classic + 0.5 },
        { type, weight: 1 },
      ];

      expect(lerpVariations(twice, twice, 0.5)).toEqual([
        { type, weight: 3, [key]: expect.closeTo(classic + 0.5, 10) },
      ]);
    },
  );
});

describe("a setting of a variation in a saved scene", () => {
  it.each(SETTINGS)(
    "$type $key comes back as it was",
    ({ type, key, classic }) => {
      const set: Variation[] = [{ type, weight: 1, [key]: classic + 0.5 }];

      const saved = JSON.stringify(encodeVariations(set, (value) => value));

      expect(decodeVariations(JSON.parse(saved))).toStrictEqual(set);
    },
  );
});

describe("a setting of a variation in a mutation", () => {
  const SEEDS = Array.from({ length: 20 }, (_, seed) => seed);

  it.each(SETTINGS)(
    "$type $key moves a little, and nothing appears beside it",
    ({ type, key, classic }) => {
      const value = classic + 0.5;
      const set: Variation = { type, weight: 1, [key]: value };

      const mutants = SEEDS.map((seed) =>
        jitterVariationEntry(mulberry32(seed), set, 1),
      );

      const moved = mutants.map((mutant) => Math.abs(mutant[key]! - value));
      expect(Math.max(...moved)).toBeGreaterThan(0.04);
      expect(Math.max(...moved)).toBeLessThanOrEqual(
        0.08 * Math.max(1, Math.abs(value)),
      );
      for (const mutant of mutants) {
        expect({ ...mutant, weight: 1, [key]: value }).toStrictEqual(set);
      }
    },
  );

  it.each(SETTINGS)(
    "$type $key goes no higher than the panel does",
    ({ type, key, max }) => {
      const highest: Variation = { type, weight: 1, [key]: max };

      const mutants = SEEDS.map(
        (seed) => jitterVariationEntry(mulberry32(seed), highest, 1)[key],
      );

      expect(Math.max(...(mutants as number[]))).toBe(max);
    },
  );

  it.each(SETTINGS)(
    "$type $key goes no lower than the panel does",
    ({ type, key, min }) => {
      const lowest: Variation = { type, weight: 1, [key]: min };

      const mutants = SEEDS.map(
        (seed) => jitterVariationEntry(mulberry32(seed), lowest, 1)[key],
      );

      expect(Math.min(...(mutants as number[]))).toBe(min);
    },
  );

  it("nudges imported negative flower petals towards the slider span from their authored value", () => {
    const flower: Variation = { type: "flower", weight: 1, flowerPetals: -0.5 };
    const petals = SEEDS.map(
      (seed) => jitterVariationEntry(mulberry32(seed), flower, 1).flowerPetals!,
    );

    expect(Math.min(...petals)).toBe(-0.5);
    expect(Math.max(...petals)).toBeGreaterThan(-0.5);
    expect(Math.max(...petals)).toBeLessThan(0);
  });

  it.each(SETTINGS)(
    "$type $key stays where it is at a spread of nothing",
    ({ type, key, classic }) => {
      const set: Variation = { type, weight: 1, [key]: classic + 0.5 };

      expect(jitterVariationEntry(mulberry32(1), set, 0)).toStrictEqual(set);
    },
  );
});
