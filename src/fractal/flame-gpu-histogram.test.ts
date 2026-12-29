import {
  convertGpuDisplayHistogram4,
  convertGpuHistogram4,
} from "./flame-gpu-histogram";
import {
  COLOR_FIXED_POINT_SCALE,
  HIST_U32_PER_BUCKET,
  WEIGHT_FIXED_POINT_SCALE,
} from "./flame-gpu";
import {
  convertGpuDisplayHistogram,
  convertGpuHistogram,
} from "./flame-gpu-histogram";
import { createFlameHistogram } from "./flame";

describe("convertGpuHistogram", () => {
  function makeWords(
    width: number,
    height: number,
    buckets: Record<number, number[]>,
  ): Uint32Array {
    const words = new Uint32Array(width * height * HIST_U32_PER_BUCKET);
    for (const [bucket, values] of Object.entries(buckets)) {
      const w = Number(bucket) * HIST_U32_PER_BUCKET;
      values.forEach((v, i) => {
        words[w + i] = v;
      });
    }
    return words;
  }

  it("carries the lo/hi hit-count pair through the shared hit-weight scale", () => {
    const words = makeWords(2, 1, { 0: [5, 1, 0, 0, 0, 0, 0, 0] });
    const hist = convertGpuHistogram(words, 2, 1);
    expect(hist.hits[0]).toBe(4294967301 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("scales colors by color fixed point times hit-weight fixed point", () => {
    const words = makeWords(1, 1, { 0: [10, 0, 512, 0, 256, 0, 128, 0] });
    const hist = convertGpuHistogram(words, 1, 1);
    const scale = COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE;
    expect(hist.sumRGB[0]).toBeCloseTo(512 / scale, 6);
    expect(hist.sumRGB[1]).toBeCloseTo(256 / scale, 6);
    expect(hist.sumRGB[2]).toBeCloseTo(128 / scale, 6);
  });

  it("recomputes maxHits as the max over every converted bucket", () => {
    const words = makeWords(2, 1, {
      0: [10, 0, 0, 0, 0, 0, 0, 0],
      1: [999, 0, 0, 0, 0, 0, 0, 0],
    });
    const hist = convertGpuHistogram(words, 2, 1);
    expect(hist.maxHits).toBe(999 / WEIGHT_FIXED_POINT_SCALE);
    // The mass is the tone-map's normalizer input: the exact sum of the
    // converted hits, recomputed in the same pass.
    expect(hist.hitMass).toBe(1009 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError naming both the actual and expected word count on a length mismatch", () => {
    const words = new Uint32Array(10);
    const expectedWords = 4 * 4 * HIST_U32_PER_BUCKET;
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(RangeError);
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(/\b10\b/);
    expect(() => convertGpuHistogram(words, 4, 4)).toThrow(
      new RegExp(`\\b${expectedWords}\\b`),
    );
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const words = makeWords(2, 1, { 0: [7, 0, 0, 0, 0, 0, 0, 0] }); // bucket 1 all-zero.
    const hist = convertGpuHistogram(words, 2, 1, out);

    expect(hist).toBe(out); // reused, not reallocated.
    expect(hist.hits[0]).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hits[1]).toBe(0); // stale 6789 must not survive.
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hitMass).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const words = new Uint32Array(2 * 2 * HIST_U32_PER_BUCKET);
    expect(() => convertGpuHistogram(words, 2, 2, out)).toThrow(RangeError);
  });
});

describe("convertGpuDisplayHistogram", () => {
  it("copies and removes the shared hit-weight scale from display data", () => {
    const out = createFlameHistogram(2, 1);
    const data = new Float32Array([5, 1, 2, 3, 9, 4, 5, 6]);
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);
    expect(hist).toBe(out); // reused, not reallocated.
    expect(Array.from(hist.hits)).toEqual([
      5 / WEIGHT_FIXED_POINT_SCALE,
      9 / WEIGHT_FIXED_POINT_SCALE,
    ]);
    expect(Array.from(hist.sumRGB)).toEqual(
      [1, 2, 3, 4, 5, 6].map((x) => x / WEIGHT_FIXED_POINT_SCALE),
    );
  });

  it("recomputes maxHits as the max over every converted bucket", () => {
    const out = createFlameHistogram(2, 1);
    const data = new Float32Array([5, 0, 0, 0, 999, 0, 0, 0]);
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);
    expect(hist.maxHits).toBe(999 / WEIGHT_FIXED_POINT_SCALE);
    // The mass is the tone-map's normalizer input: the exact sum of the
    // converted hits, recomputed in the same pass.
    expect(hist.hitMass).toBe(1004 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const data = new Float32Array([7, 0, 0, 0, 0, 0, 0, 0]); // bucket 1 all-zero.
    const hist = convertGpuDisplayHistogram(data, 2, 1, out);

    expect(hist.hits[0]).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hits[1]).toBe(0); // stale 6789 must not survive.
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hitMass).toBe(7 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError naming both the actual and expected length on a data length mismatch", () => {
    const out = createFlameHistogram(2, 2);
    const data = new Float32Array(10);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(
      RangeError,
    );
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(/\b10\b/);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(/\b16\b/); // 2*2*4.
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const data = new Float32Array(2 * 2 * 4);
    expect(() => convertGpuDisplayHistogram(data, 2, 2, out)).toThrow(
      RangeError,
    );
  });
});

describe("convertGpuHistogram4", () => {
  function makeWords(
    width: number,
    height: number,
    buckets: Record<number, number[]>,
  ): Uint32Array {
    const words = new Uint32Array(width * height * HIST_U32_PER_BUCKET);
    for (const [bucket, values] of Object.entries(buckets)) {
      const w = Number(bucket) * HIST_U32_PER_BUCKET;
      values.forEach((v, i) => {
        words[w + i] = v;
      });
    }
    return words;
  }

  it("divides hits by WEIGHT_FIXED_POINT_SCALE and sumRGB by COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE", () => {
    const words = makeWords(2, 1, {
      0: [512, 0, 131072, 0, 65536, 0, 0, 1],
    });
    const hist = convertGpuHistogram4(words, 2, 1);
    expect(hist.hits[0]).toBe(512 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.sumRGB[0]).toBe(
      131072 / (COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE),
    );
    expect(hist.sumRGB[1]).toBe(1);
    expect(hist.sumRGB[2]).toBe(
      2 ** 32 / (COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE),
    );
    expect(hist.maxHits).toBe(2);
    expect(hist.hitMass).toBe(2); // the single bucket IS the sum.
  });

  it("combines the hi word into the hits count (hitsHi=1 -> 2^32 / WEIGHT_FIXED_POINT_SCALE)", () => {
    const words = makeWords(1, 1, { 0: [0, 1, 0, 0, 0, 0, 0, 0] });
    const hist = convertGpuHistogram4(words, 1, 1);
    expect(hist.hits[0]).toBe(2 ** 32 / WEIGHT_FIXED_POINT_SCALE);
    expect(hist.hitMass).toBe(2 ** 32 / WEIGHT_FIXED_POINT_SCALE);
  });

  it("throws RangeError on a words length mismatch", () => {
    const words = new Uint32Array(10);
    expect(() => convertGpuHistogram4(words, 4, 4)).toThrow(RangeError);
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const words = new Uint32Array(2 * 2 * HIST_U32_PER_BUCKET);
    expect(() => convertGpuHistogram4(words, 2, 2, out)).toThrow(RangeError);
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets with an all-zero conversion, returning the same object", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const words = new Uint32Array(2 * HIST_U32_PER_BUCKET); // all zero.
    const hist = convertGpuHistogram4(words, 2, 1, out);

    expect(hist).toBe(out); // reused, not reallocated.
    expect(Array.from(hist.hits)).toEqual([0, 0]);
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(0);
    expect(hist.hitMass).toBe(0);
  });
});

describe("convertGpuDisplayHistogram4", () => {
  it("divides every channel by WEIGHT_FIXED_POINT_SCALE", () => {
    const out = createFlameHistogram(1, 1);
    const data = new Float32Array([256, 512, 768, 1024]);
    const hist = convertGpuDisplayHistogram4(data, 1, 1, out);
    expect(hist).toBe(out); // reused, not reallocated.
    expect(hist.hits[0]).toBe(1);
    expect(Array.from(hist.sumRGB)).toEqual([2, 3, 4]);
    expect(hist.maxHits).toBe(1);
    expect(hist.hitMass).toBe(1);
  });

  it("throws RangeError on a data length mismatch", () => {
    const out = createFlameHistogram(2, 2);
    const data = new Float32Array(10);
    expect(() => convertGpuDisplayHistogram4(data, 2, 2, out)).toThrow(
      RangeError,
    );
  });

  it("throws RangeError when out has different dimensions than requested", () => {
    const out = createFlameHistogram(3, 3);
    const data = new Float32Array(2 * 2 * 4);
    expect(() => convertGpuDisplayHistogram4(data, 2, 2, out)).toThrow(
      RangeError,
    );
  });

  it("fully overwrites a reused out histogram's stale nonzero buckets", () => {
    const out = createFlameHistogram(2, 1);
    out.hits[0] = 12345;
    out.hits[1] = 6789;
    out.sumRGB.fill(42);
    out.maxHits = 12345;

    const data = new Float32Array([7 * 256, 0, 0, 0, 0, 0, 0, 0]); // bucket 1 all-zero.
    const hist = convertGpuDisplayHistogram4(data, 2, 1, out);

    expect(hist.hits[0]).toBe(7);
    expect(hist.hits[1]).toBe(0); // stale 6789 must not survive.
    expect(Array.from(hist.sumRGB)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(hist.maxHits).toBe(7);
    expect(hist.hitMass).toBe(7);
  });
});
