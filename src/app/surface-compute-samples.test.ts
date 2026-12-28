import {
  encodeSurfaceComputeHdr,
  encodeSurfaceComputeLayerMean,
  foldSurfaceComputeLayerSample,
  mixSurfaceComputeLights,
  resampleSurfacePixels,
  subPixelSample,
  surfaceComputeLightingVisibility,
} from "./surface-compute-samples";
import type { SurfaceComputeFrame } from "./surface-compute-types";

describe("the composite layer sidecar across samples", () => {
  it("averages coefficient lanes but keeps the nearest covered signed CoC", () => {
    const accum = new Float32Array(2 * 3);
    const frontmost = new Uint8Array([255, 255]);
    foldSurfaceComputeLayerSample(
      accum,
      frontmost,
      new Uint8Array([
        0,
        0,
        255,
        255, // uncovered: its sentinel cannot win
        255,
        64,
        32,
        210,
      ]),
    );
    foldSurfaceComputeLayerSample(
      accum,
      frontmost,
      new Uint8Array([
        255,
        128,
        16,
        80, // nearer covered sample wins
        255,
        192,
        64,
        230, // farther covered sample loses
      ]),
    );

    expect(
      Array.from(encodeSurfaceComputeLayerMean(accum, 2, frontmost)),
    ).toEqual([128, 64, 136, 80, 255, 128, 48, 210]);
  });

  it("keeps the far sentinel when every supersample is uncovered", () => {
    const accum = new Float32Array(3);
    const frontmost = new Uint8Array([255]);
    foldSurfaceComputeLayerSample(
      accum,
      frontmost,
      new Uint8Array([0, 0, 255, 12]),
    );
    foldSurfaceComputeLayerSample(
      accum,
      frontmost,
      new Uint8Array([0, 0, 255, 200]),
    );
    expect(
      Array.from(encodeSurfaceComputeLayerMean(accum, 2, frontmost)),
    ).toEqual([0, 0, 255, 255]);
  });
});

describe("resampleSurfacePixels", () => {
  it("nearest-samples pixel centers with row 0 staying the bottom row", () => {
    // 1x2 source: bottom row red, top row green. Upscaled to 1x4, the
    // bottom two rows must stay red and the top two green — no flip.
    const src = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    const out = resampleSurfacePixels(src, 1, 2, 1, 4);
    expect(Array.from(out.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([255, 0, 0, 255]);
    expect(Array.from(out.slice(8, 12))).toEqual([0, 255, 0, 255]);
    expect(Array.from(out.slice(12, 16))).toEqual([0, 255, 0, 255]);
  });

  it("downsamples by picking the covering source texel", () => {
    // 4x1 source, distinct reds; 2x1 output samples centers at x=1 and 3.
    const src = new Uint8Array([10, 20, 30, 40].flatMap((r) => [r, 0, 0, 255]));
    const out = resampleSurfacePixels(src, 4, 1, 2, 1);
    expect(out[0]).toBe(20);
    expect(out[4]).toBe(40);
  });
});

describe("subPixelSample", () => {
  it("puts pass 0 at the pixel CENTRE exactly — the claim that a supersampled frame's first pass is the pre-supersampling one", () => {
    // Not "close to" 0.5: every ray derivation used to spell the centre as a
    // literal 0.5, so anything else here makes pass 0 a different image and
    // the whole bit-identity argument false.
    expect(subPixelSample(0)).toEqual([0.5, 0.5]);
  });

  it("treats a negative index as pass 0 rather than walking off the sequence", () => {
    expect(subPixelSample(-1)).toEqual([0.5, 0.5]);
  });

  it("keeps every later pass strictly inside the pixel", () => {
    for (let s = 1; s < 64; s++) {
      const [x, y] = subPixelSample(s);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(1);
    }
  });

  it("is the same eight offsets on every device — the shipped sequence, by value", () => {
    // "Seedless and device-independent" is a claim about WHICH numbers come
    // out, so the numbers are written down: pass 0 the exact pixel centre,
    // passes 1-7 the R2 low-discrepancy sequence `(0.5 + phi2^-1 * s) % 1`,
    // `(0.5 + phi2^-2 * s) % 1`. Every step is an IEEE
    // multiply/add/remainder on doubles, so these are exact on any engine —
    // and the WebGL strip arm imports this same function, which is what
    // makes "8 samples" one picture across the two engines. Comparing the
    // call to itself asserted none of that.
    expect(Array.from({ length: 8 }, (_, s) => subPixelSample(s))).toEqual([
      [0.5, 0.5],
      [0.2548776662466927, 0.06984029099805289],
      [0.009755332493385449, 0.639680581996106],
      [0.764632998740078, 0.2095208729941591],
      [0.5195106649867709, 0.779361163992212],
      [0.27438833123346384, 0.3492014549902649],
      [0.029265997480155903, 0.9190417459883182],
      [0.7841436637268488, 0.48888203698637156],
    ]);
  });

  it("stratifies the eight passes the settle actually traces: eight distinct 4x4 cells, all four quadrants", () => {
    // The point of a low-discrepancy sequence over a jittered grid is that
    // stopping after ANY number of passes leaves an evenly covered pixel, and
    // the shipped count is where that has to hold. Measured: the first eight
    // offsets occupy eight distinct sixteenths AND all four quarters. (Not
    // asserted at sixteen, where the sequence does collide once — 15 cells,
    // not 16. Pinning the shipped count is the honest claim.)
    const cell = (n: number, s: number): string => {
      const [x, y] = subPixelSample(s);
      return `${Math.floor(x * n)},${Math.floor(y * n)}`;
    };
    const sixteenths = new Set(Array.from({ length: 8 }, (_, s) => cell(4, s)));
    const quarters = new Set(Array.from({ length: 8 }, (_, s) => cell(2, s)));
    expect(sixteenths.size).toBe(8);
    expect(quarters.size).toBe(4);
  });
});

describe("encodeSurfaceComputeHdr", () => {
  it("clips and gamma-encodes the color, leaving a caller's alpha alone", () => {
    const out = new Uint8Array([9, 9, 9, 77]);
    encodeSurfaceComputeHdr(new Float32Array([2, 0, -1, 1234]), out);
    expect(Array.from(out)).toEqual([255, 0, 0, 77]);
  });

  it("answers an opaque picture when the caller gives no bytes", () => {
    const out = encodeSurfaceComputeHdr(new Float32Array([0, 1, 0, 0]));
    expect(Array.from(out)).toEqual([0, 255, 0, 255]);
  });
});

describe("surfaceComputeLightingVisibility", () => {
  it("adds up the counts packed in each pixel's fourth lane", () => {
    const linear = new Float32Array([0, 0, 0, 3, 0, 0, 0, 2 * 65536 + 5]);
    expect(surfaceComputeLightingVisibility(linear)).toEqual({
      exhausted: 8,
      invalid: 2,
    });
  });

  it("counts a lane that is not a number as one invalid pixel", () => {
    expect(
      surfaceComputeLightingVisibility(new Float32Array([0, 0, 0, NaN])),
    ).toEqual({ exhausted: 0, invalid: 1 });
  });
});

describe("mixSurfaceComputeLights", () => {
  const picture = (level: number, truncated: boolean) =>
    ({
      width: 1,
      height: 1,
      pixels: new Uint8Array([level, level, level, 255]),
      light: new Float32Array([level / 255, level / 255, level / 255, 1]),
      layers: new Uint8Array([255, 0, 255, 255]),
      wallMs: 1,
      gpuMs: 2,
      marchMs: 3,
      shadeMs: 4,
      passes: 5,
      truncated,
    }) as SurfaceComputeFrame & { light: Float32Array };

  it("mixes the two as light, by the real one's share", () => {
    const mixed = mixSurfaceComputeLights(
      picture(0, false),
      picture(255, true),
      0.25,
      false,
    );
    expect(mixed.light?.[0]).toBeCloseTo(0.25);
    expect(mixed.pixels[0]).toBeGreaterThan(0);
  });

  it("counts both pictures' work and is complete as the ordinary one is", () => {
    const mixed = mixSurfaceComputeLights(
      picture(0, false),
      picture(255, true),
      0.5,
      false,
    );
    expect(mixed).toMatchObject({
      wallMs: 2,
      gpuMs: 4,
      marchMs: 6,
      shadeMs: 8,
      passes: 10,
      truncated: false,
    });
  });

  it("makes no bytes for a caller that wants light alone", () => {
    const mixed = mixSurfaceComputeLights(
      picture(0, false),
      picture(255, false),
      0.5,
      true,
    );
    expect(mixed.pixels).toHaveLength(0);
  });
});
