import {
  encodeExposedSurface,
  exposeSurfaceLight,
  resolveSurfaceExposure,
  surfaceExposureBlend,
  surfaceLightFloats,
  type SurfaceExposure,
} from "./surface-exposure";
import type { Vec3 } from "../shape/vec";

const at = (stops: number): SurfaceExposure => resolveSurfaceExposure(stops)!;
const show = (light: Vec3, exposure: SurfaceExposure): Vec3 =>
  exposeSurfaceLight(light[0], light[1], light[2], exposure, [0, 0, 0]);
const clip = (light: Vec3): Vec3 =>
  light.map((x) => Math.pow(Math.min(1, Math.max(0, x)), 1 / 2.2)) as Vec3;
const luma = ([r, g, b]: Vec3): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Lamp colors a scene can hold, saturated ones included. */
const HUES: Vec3[] = [
  [1, 1, 1],
  [1, 0.56, 0.22],
  [0.16, 0.46, 1],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [0, 1, 1],
  [1, 0, 1],
];

describe("camera exposure", () => {
  it("resolves an absent exposure to the classic picture", () => {
    expect(resolveSurfaceExposure(undefined)).toBeNull();
  });

  it("doubles the light with every stop", () => {
    expect(at(0).gain).toBe(1);
    expect(at(1).gain).toBe(2);
    expect(at(-2).gain).toBe(0.25);
  });

  it("keeps an absurd or broken stop count finite", () => {
    for (const stops of [1e9, -1e9, NaN, Infinity]) {
      const { gain } = at(stops);
      expect(Number.isFinite(gain) && gain > 0).toBe(true);
    }
  });

  it("keeps black black however far it is opened up", () => {
    for (const stops of [-4, 0, 8, 16]) {
      expect(show([0, 0, 0], at(stops))).toEqual([0, 0, 0]);
    }
  });

  // A warm hue dips by up to 0.093 of a screen level as it bleaches toward
  // white, so the promise is what a screen can show, not exactness.
  it("never gets visibly darker as light of any hue gets brighter", () => {
    const tenthOfALevel = 0.1 / 255;
    for (const hue of HUES) {
      let peak = 0;
      for (let stop = -14; stop <= 14; stop += 0.05) {
        const scale = 2 ** stop;
        const now = luma(
          show([hue[0] * scale, hue[1] * scale, hue[2] * scale], at(0)),
        );
        expect(peak - now).toBeLessThan(tenthOfALevel);
        peak = Math.max(peak, now);
      }
    }
  });

  it("leaves middle grey about as bright as the classic picture", () => {
    const grey: Vec3 = [0.18, 0.18, 0.18];
    expect(Math.abs(show(grey, at(0))[0] - clip(grey)[0]) * 255).toBeLessThan(
      12,
    );
  });

  it("keeps detail in highlights the classic picture burns out", () => {
    const glow: Vec3 = [1.5, 1.2, 1.1];
    const core: Vec3 = [6, 4.8, 4.4];
    expect(clip(glow)).toEqual(clip(core));
    expect(luma(show(core, at(0))) - luma(show(glow, at(0)))).toBeGreaterThan(
      0.05,
    );
  });

  // A document stores only its stops, so a changed look would recolor every
  // saved scene that has an exposure.
  it("keeps the look the owner picked, for grey and for both lamp colors", () => {
    const levels = (light: Vec3, stops: number): number[] =>
      show(light, at(stops)).map((x) => Math.round(255 * x));
    expect(levels([0.18, 0.18, 0.18], 0)).toEqual([120, 120, 120]);
    expect(levels([1, 0.56, 0.22], 0)).toEqual([210, 174, 119]);
    expect(levels([0.1, 0.056, 0.022], 1.8)).toEqual([165, 124, 70]);
    expect(levels([0.016, 0.046, 0.1], 1)).toEqual([44, 92, 142]);
  });

  it("stays on the screen's scale for extreme and broken light", () => {
    for (const light of [
      [1e20, 1e20, 1e20],
      [Infinity, 0, 0],
      [NaN, 0.2, 0.2],
      [-3, 0.2, 0.2],
      [1e-30, 1e-30, 1e-30],
    ] as Vec3[]) {
      for (const stops of [-16, 0, 16]) {
        for (const channel of show(light, at(stops))) {
          expect(channel >= 0 && channel <= 1).toBe(true);
        }
      }
    }
  });
});

describe("camera exposure across a Timeline leg", () => {
  it("fades the curve in over the classic picture", () => {
    const light: Vec3 = [0.4, 0.2, 0.05];
    const target = at(2);
    const start = surfaceExposureBlend(null, target, 1e-6)!;
    expect(show(light, start)[0]).toBeCloseTo(clip(light)[0], 4);
    const half = luma(show(light, surfaceExposureBlend(null, target, 0.5)!));
    expect(half).toBeGreaterThan(luma(clip(light)));
    expect(half).toBeLessThan(luma(show(light, target)));
  });

  it("fades out the way it fades in", () => {
    const target = at(1.5);
    expect(surfaceExposureBlend(target, null, 0.25)).toEqual(
      surfaceExposureBlend(null, target, 0.75),
    );
  });

  it("moves between two exposures in even stops", () => {
    const middle = surfaceExposureBlend(at(-1), at(3), 0.5)!;
    expect(middle.gain).toBeCloseTo(2, 12);
    expect(middle.amount).toBe(1);
  });

  it("returns each end itself, and stays classic between classic ends", () => {
    const a = at(0);
    const b = at(1);
    expect(surfaceExposureBlend(a, b, 0)).toBe(a);
    expect(surfaceExposureBlend(a, b, 1)).toBe(b);
    expect(surfaceExposureBlend(null, null, 0.5)).toBeNull();
  });
});

describe("developing a whole picture", () => {
  it("divides a running sum by its samples and leaves alpha alone", () => {
    const exposure = at(1);
    const out = new Uint8Array([9, 9, 9, 77, 9, 9, 9, 255]);
    // Two pixels, three floats each, summed over four samples.
    const sum = new Float32Array([0.4, 0.8, 1.2, 4, 4, 4]);
    encodeExposedSurface(sum, 3, 1 / 4, exposure, out);
    const first = show([0.1, 0.2, 0.3], exposure).map((x) =>
      Math.round(255 * x),
    );
    const second = show([1, 1, 1], exposure).map((x) => Math.round(255 * x));
    expect([...out]).toEqual([...first, 77, ...second, 255]);
  });
});

describe("light in half floats", () => {
  it("is the same light in floats", () => {
    // 0, 1, -2, the largest there is, 1/3 as near as it gets, and the smallest.
    const halves = [0, 0x3c00, 0xc000, 0x7bff, 0x3555, 1];
    expect([...surfaceLightFloats(new Uint16Array(halves))]).toEqual([
      0,
      1,
      -2,
      65504,
      0.333251953125,
      2 ** -24,
    ]);
  });

  it("is handed on as it is when it is in floats already", () => {
    const light = new Float32Array([0.25, 7]);
    expect(surfaceLightFloats(light)).toBe(light);
  });
});
