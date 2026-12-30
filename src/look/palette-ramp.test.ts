import { buildPaletteLUT, quantizeByte } from "./palette";
import type { RampPalette, RgbStop } from "./palette";
import {
  adjustRamp,
  editableRamp,
  fillRampRange,
  hsvToRgb,
  NO_RAMP_ADJUST,
  parsePaletteText,
  rampEntriesFromHex,
  reverseRamp,
  rgbToHsv,
  rotateRamp,
  sampleRampFromPixels,
  seedRamp,
  setRampBlend,
} from "./palette-ramp";

function ramp(entries: RgbStop[], blend?: "linear"): RampPalette {
  return blend ? { kind: "ramp", entries, blend } : { kind: "ramp", entries };
}

const R: RgbStop = [1, 0, 0];
const G: RgbStop = [0, 1, 0];
const B: RgbStop = [0, 0, 1];

describe("seedRamp", () => {
  it("samples the named palette's LUT entry for entry, byte-quantized", () => {
    const seeded = seedRamp("ember");
    const lut = buildPaletteLUT("ember")!;
    expect(seeded.entries).toHaveLength(256);
    expect(seeded.entries[37]).toEqual([
      quantizeByte(lut[111]),
      quantizeByte(lut[112]),
      quantizeByte(lut[113]),
    ]);
    expect(seeded).not.toHaveProperty("blend");
  });

  it("seeds Classic and the Custom sentinel from Spectrum", () => {
    expect(seedRamp("legacy")).toEqual(seedRamp("spectrum"));
    expect(seedRamp("custom")).toEqual(seedRamp("spectrum"));
  });
});

describe("editableRamp", () => {
  it("passes a ramp through untouched", () => {
    const r = ramp([R, G, B], "linear");
    expect(editableRamp(r)).toBe(r);
  });

  it("converts legacy stops to the 256-entry ramp of their own LUT", () => {
    const converted = editableRamp({ stops: [R, B] });
    expect(converted.entries).toHaveLength(256);
    expect(converted.entries[0]).toEqual(R);
    expect(converted.entries[255]).toEqual(B);
  });
});

describe("ramp operations", () => {
  it("reverses the entry order and keeps the blend", () => {
    expect(reverseRamp(ramp([R, G, B], "linear"))).toEqual(
      ramp([B, G, R], "linear"),
    );
  });

  it("rotates toward higher t with wrap-around", () => {
    expect(rotateRamp(ramp([R, G, B]), 1)).toEqual(ramp([B, R, G]));
    expect(rotateRamp(ramp([R, G, B]), -1)).toEqual(ramp([G, B, R]));
  });

  it("leaves the blend field absent when it was absent", () => {
    expect(reverseRamp(ramp([R, G]))).not.toHaveProperty("blend");
  });

  it("sets and clears the linear blend", () => {
    const linear = setRampBlend(ramp([R, G]), "linear");
    expect(linear.blend).toBe("linear");
    expect(setRampBlend(linear, null)).not.toHaveProperty("blend");
  });

  it("fills a range with a blend from one color to another", () => {
    const base = ramp([R, R, R, R, R]);
    const out = fillRampRange(base, 3, 1, [0, 0, 0], [1, 1, 1]);
    expect(out.entries).toEqual([
      R,
      [0, 0, 0],
      [quantizeByte(0.5), quantizeByte(0.5), quantizeByte(0.5)],
      [1, 1, 1],
      R,
    ]);
  });

  it("fills a single entry with the first color", () => {
    const out = fillRampRange(ramp([R, R, R]), 1, 1, G, B);
    expect(out.entries).toEqual([R, G, R]);
  });
});

describe("adjustRamp", () => {
  it("returns the base itself for the identity adjust", () => {
    const base = ramp([R, G]);
    expect(adjustRamp(base, NO_RAMP_ADJUST)).toBe(base);
  });

  it("turns the hue by degrees", () => {
    const out = adjustRamp(ramp([R]), { ...NO_RAMP_ADJUST, hue: 120 });
    expect(out.entries[0]).toEqual(G);
  });

  it("offsets brightness with a clamp, so black lifts to gray", () => {
    const out = adjustRamp(ramp([[0, 0, 0]]), {
      ...NO_RAMP_ADJUST,
      brightness: 0.5,
    });
    const v = quantizeByte(0.5);
    expect(out.entries[0]).toEqual([v, v, v]);
  });

  it("desaturates fully at saturation -1", () => {
    const out = adjustRamp(ramp([R]), { ...NO_RAMP_ADJUST, saturation: -1 });
    expect(out.entries[0]).toEqual([1, 1, 1]);
  });

  it("round-trips HSV", () => {
    const c: RgbStop = [0.2, 0.6, 0.9];
    const [h, s, v] = rgbToHsv(c);
    hsvToRgb(h, s, v).forEach((ch, i) => expect(ch).toBeCloseTo(c[i], 12));
  });
});

describe("parsePaletteText", () => {
  it("parses an Apophysis hex block with or without its wrapper", () => {
    const bare = parsePaletteText("ff0000 00FF00\n 0000ff");
    const wrapped = parsePaletteText(
      '<palette count="3" format="RGB">\nff000000ff000000ff\n</palette>',
    );
    expect(bare).toEqual(ramp([R, G, B]));
    expect(wrapped).toEqual(ramp([R, G, B]));
  });

  it("parses a flam3 <color> list in index order", () => {
    const text =
      '<color index="1" rgb="0 255 0"/>\n<color index="0" rgb="255 0 0"/>';
    expect(parsePaletteText(text)).toEqual(ramp([R, G]));
  });

  it("returns null for text that is not a palette", () => {
    expect(parsePaletteText("hello")).toBeNull();
    expect(parsePaletteText("ff0000")).toBeNull();
  });

  it("shares the hex parser with import: non-hex is refused, a partial tail ignored", () => {
    expect(rampEntriesFromHex("zz0000")).toBeNull();
    expect(rampEntriesFromHex("ff0000ff")).toEqual([R]);
  });
});

describe("sampleRampFromPixels", () => {
  /** A 3×1 image: red, green, blue. */
  const image = {
    width: 3,
    height: 1,
    data: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255],
  };

  it("samples a left-to-right strip by arc length", () => {
    const out = sampleRampFromPixels(
      image,
      [
        [0, 0.5],
        [1, 0.5],
      ],
      5,
    )!;
    const half = quantizeByte(0.5);
    expect(out.entries).toEqual([R, [half, half, 0], G, [0, half, half], B]);
  });

  it("follows a polyline that doubles back", () => {
    const out = sampleRampFromPixels(
      image,
      [
        [0, 0],
        [1, 0],
        [0, 0],
      ],
      3,
    )!;
    expect(out.entries).toEqual([R, B, R]);
  });

  it("samples one spot throughout for a single-point path", () => {
    const out = sampleRampFromPixels(image, [[0.5, 0.5]], 4)!;
    expect(out.entries).toEqual([G, G, G, G]);
  });

  it("returns null for an empty path", () => {
    expect(sampleRampFromPixels(image, [])).toBeNull();
  });
});
