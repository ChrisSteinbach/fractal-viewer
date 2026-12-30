import {
  framePreview,
  previewPattern,
  previewSourceColor,
  rasterizeVariationPreview,
  sampleVariationPreview,
} from "./variation-preview";
import {
  VARIATION_CATALOG,
  VARIATION_DESCRIPTION_MAX_WORDS,
  VARIATION_GROUPS,
  previewCoupling,
  previewFrameQuantile,
  previewPlane,
  previewUsesExample,
  previewVariations,
} from "./variation-catalog";
import { VARIATION_TYPES } from "./types";

describe("variation preview", () => {
  it("leaves the pattern in place under linear", () => {
    const samples = sampleVariationPreview([{ type: "linear", weight: 1 }]);
    const pattern = previewPattern();
    expect(samples.count).toBe(pattern.length / 2);
    expect(Array.from(samples.points)).toEqual(Array.from(pattern));
  });

  it("records each point's source position in the unit square", () => {
    const samples = sampleVariationPreview([{ type: "swirl", weight: 1 }]);
    for (const s of samples.sources) {
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
    }
  });

  it("draws a stochastic warp identically on every call", () => {
    const a = sampleVariationPreview([{ type: "blur", weight: 1 }]);
    const b = sampleVariationPreview([{ type: "blur", weight: 1 }]);
    expect(Array.from(a.points)).toEqual(Array.from(b.points));
  });

  it("frames an inversion on its bulk, not on the points thrown to infinity", () => {
    const samples = sampleVariationPreview([{ type: "spherical", weight: 1 }]);
    const frame = framePreview(samples);
    // The grid through the origin sends a few samples to ~1/EPS; the window
    // stays near the unit scale where most of the pattern lands.
    expect(frame.half).toBeLessThan(10);
    expect(frame.half).toBeGreaterThan(0.5);
  });

  it("gives a collapsed pattern a small non-zero window", () => {
    const samples = sampleVariationPreview([{ type: "parabola", weight: 1 }]);
    expect(framePreview(samples).half).toBeGreaterThan(0);
  });

  it("paints a legible thumbnail for every catalogued variation", () => {
    for (const type of VARIATION_TYPES) {
      const samples = sampleVariationPreview(
        previewVariations(type),
        previewCoupling(type),
        previewPlane(type),
      );
      const pixels = rasterizeVariationPreview(
        samples,
        framePreview(samples, previewFrameQuantile(type)),
        128,
      );
      let lit = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) lit++;
      // A blank, one-dot or hairline tile is a thumbnail that tells the
      // user nothing (the triplex power's xy slice was exactly that, and
      // arch/secant2 were hairlines before their tighter framing).
      expect(lit, type).toBeGreaterThan(400);
    }
  });

  it("shows the triplex power's xz slice, since it flattens z = 0 onto an axis", () => {
    const xy = sampleVariationPreview([{ type: "bulb", weight: 1 }]);
    expect(framePreview(xy).half).toBe(0.25); // the degenerate window
    const xz = sampleVariationPreview(
      [{ type: "bulb", weight: 1 }],
      undefined,
      "xz",
    );
    expect(framePreview(xz).half).toBeGreaterThan(0.25);
  });
});

describe("variation catalog", () => {
  it("keeps every description within the picker's hint budget", () => {
    for (const type of VARIATION_TYPES) {
      const words = VARIATION_CATALOG[type].description.trim().split(/\s+/);
      expect(words.length, type).toBeLessThanOrEqual(
        VARIATION_DESCRIPTION_MAX_WORDS,
      );
    }
  });

  it("files every variation under a known group", () => {
    for (const type of VARIATION_TYPES) {
      expect(VARIATION_GROUPS, type).toContain(VARIATION_CATALOG[type].group);
    }
  });

  it("adds a preview companion without marking the tile as example parameters", () => {
    expect(previewVariations("pre_blur").map((v) => v.type)).toEqual([
      "pre_blur",
      "linear",
    ]);
    expect(previewUsesExample("pre_blur")).toBe(false);
  });

  it("marks a tile drawn with example parameters", () => {
    expect(previewUsesExample("parabola")).toBe(true);
    expect(previewUsesExample("swirl")).toBe(false);
  });
});

describe("variation preview raster", () => {
  it("paints the identity pattern's corners and leaves its cell centres empty", () => {
    const samples = sampleVariationPreview([{ type: "linear", weight: 1 }]);
    const size = 64;
    const pixels = rasterizeVariationPreview(
      samples,
      framePreview(samples),
      size,
    );
    const alpha = (x: number, y: number) => pixels[(y * size + x) * 4 + 3];
    // The centre pixel lies on the middle grid lines.
    expect(alpha(size / 2, size / 2)).toBe(255);
    // A point midway between two grid lines (and off the circle) stays empty.
    let empty = 0;
    for (let i = 0; i < size * size; i++) if (pixels[i * 4 + 3] === 0) empty++;
    expect(empty).toBeGreaterThan(size * size * 0.3);
  });

  it("colors the two source axes differently", () => {
    expect(previewSourceColor(0, 0.5)).not.toEqual(previewSourceColor(1, 0.5));
    expect(previewSourceColor(0.5, 0)).not.toEqual(previewSourceColor(0.5, 1));
  });
});
