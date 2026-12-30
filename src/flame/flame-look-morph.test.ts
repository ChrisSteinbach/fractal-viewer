import { flameLookMorph, paletteBlender } from "./flame-look-morph";
import type { FlameLook } from "./flame-look-morph";
import { buildPaletteLUT } from "../look/palette";
import type { PaletteSpec } from "../look/palette";

function look(overrides: Partial<FlameLook> = {}): FlameLook {
  return {
    palette: "spectrum",
    exposure: 1,
    gamma: 2,
    vibrancy: 1,
    estimatorRadius: 9,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
    ...overrides,
  };
}

describe("paletteBlender", () => {
  it("returns each endpoint by reference", () => {
    const from: PaletteSpec = {
      stops: [
        [0, 0, 0],
        [1, 1, 1],
      ],
    };
    const to: PaletteSpec = "spectrum";
    const blend = paletteBlender(from, to);

    expect(blend(0)).toBe(from);
    expect(blend(1)).toBe(to);
  });

  it("renders the midpoint as the average of the two gradients", () => {
    const from: PaletteSpec = {
      stops: [
        [0, 0, 0],
        [0, 0, 0],
      ],
    };
    const to: PaletteSpec = {
      stops: [
        [1, 0.5, 0],
        [1, 0.5, 0],
      ],
    };

    const lut = buildPaletteLUT(paletteBlender(from, to)(0.5))!;

    expect(lut[0]).toBeCloseTo(0.5);
    expect(lut[1]).toBeCloseTo(0.25);
    expect(lut[255 * 3 + 2]).toBeCloseTo(0);
  });

  it("matches an entry-wise lerp of the two palettes' LUTs", () => {
    const from: PaletteSpec = "spectrum";
    const to: PaletteSpec = {
      stops: [
        [0.2, 0.9, 0.1],
        [0.8, 0.1, 0.6],
      ],
    };
    const a = buildPaletteLUT(from)!;
    const b = buildPaletteLUT(to)!;

    const lut = buildPaletteLUT(paletteBlender(from, to)(0.3))!;

    lut.forEach((v, i) => expect(v).toBeCloseTo(a[i] + (b[i] - a[i]) * 0.3, 6));
  });

  it("keeps an unchanged palette as the departing spec throughout", () => {
    const from: PaletteSpec = {
      stops: [
        [0, 0, 0],
        [1, 1, 1],
      ],
    };
    const to: PaletteSpec = {
      stops: [
        [0, 0, 0],
        [1, 1, 1],
      ],
    };

    expect(paletteBlender(from, to)(0.5)).toBe(from);
  });

  it("switches at the midpoint when either side is legacy", () => {
    const blend = paletteBlender("legacy", "spectrum");

    expect(blend(0.49)).toBe("legacy");
    expect(blend(0.5)).toBe("spectrum");
  });
});

describe("flameLookMorph", () => {
  it("returns each endpoint by reference", () => {
    const from = look();
    const to = look({ exposure: 3 });
    const morph = flameLookMorph(from, to);

    expect(morph(0)).toBe(from);
    expect(morph(1)).toBe(to);
  });

  it("lerps the tonemap and estimator settings", () => {
    const morph = flameLookMorph(
      look({ exposure: 1, gamma: 2, vibrancy: 0, estimatorRadius: 0 }),
      look({ exposure: 3, gamma: 4, vibrancy: 1, estimatorRadius: 10 }),
    );

    expect(morph(0.25)).toMatchObject({
      exposure: 1.5,
      gamma: 2.5,
      vibrancy: 0.25,
      estimatorRadius: 2.5,
    });
  });

  it("lerps highlightPower when both sides carry one", () => {
    const morph = flameLookMorph(
      look({ highlightPower: 0 }),
      look({ highlightPower: 2 }),
    );

    expect(morph(0.5).highlightPower).toBeCloseTo(1);
  });

  it("switches highlightPower at the midpoint when one side is classic", () => {
    const morph = flameLookMorph(look(), look({ highlightPower: 1 }));

    expect("highlightPower" in morph(0.4)).toBe(false);
    expect(morph(0.6).highlightPower).toBe(1);
  });
});
