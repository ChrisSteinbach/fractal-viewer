import { mulberry32 } from "./rng";
import {
  inverseSwirlInto,
  pureSwirlFinal,
  SWIRL_LENS_MAX_RADIUS,
  swirlInverseLipschitz,
  swirlGlobalInverseLipschitz,
  validatedSwirlLensLipschitz,
  validatedSwirlLensRadius,
} from "./swirl-lens";
import type { Transform } from "./types";
import type { Vec4 } from "./vec";
import { composeVariations } from "./variations";
import { composeVariations4 } from "./variations4";

function swirlFinal(weight = 1): Transform {
  return {
    id: 99,
    position: [0.02, -0.01, 0.01],
    rotation: [0.2, -0.3, 0.1],
    scale: [-0.05, 0.05, 0.05],
    variations: [{ type: "swirl", weight }],
  };
}

describe("the shared swirl lens certificate", () => {
  it("inverts independent production variations and agrees exactly on the flat 3D/4D lift", () => {
    const forward3 = composeVariations([{ type: "swirl", weight: 1 }])!;
    const forward4 = composeVariations4([{ type: "swirl", weight: 1 }])!;
    const rng = mulberry32(0x541a1);
    for (let i = 0; i < 256; i++) {
      const p: Vec4 = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5];
      const f3 = [...forward3(p[0], p[1], p[2], rng)];
      expect([...forward4(p[0], p[1], p[2], 0, rng)]).toEqual([...f3, 0]);
      inverseSwirlInto(f3, f3);
      const f4 = [...forward4(...p, rng)];
      inverseSwirlInto(f4, f4);
      for (let axis = 0; axis < 4; axis++) {
        expect(f4[axis]).toBeCloseTo(p[axis], 13);
        if (axis < 3) expect(f3[axis]).toBeCloseTo(p[axis], 13);
      }
    }
  });

  it("lower-bounds exact singleton distances, including nearby off-plane 4D queries", () => {
    const forward = composeVariations4([{ type: "swirl", weight: 1 }])!;
    const rng = mulberry32(0x61ca);
    for (const dimension of [3, 4]) {
      for (let i = 0; i < 512; i++) {
        const p: Vec4 = [
          rng() - 0.5,
          rng() - 0.5,
          rng() - 0.5,
          dimension === 4 ? rng() - 0.5 : 0,
        ];
        const image = [...forward(...p, rng)];
        const step = i % 2 === 0 ? 1e-5 : 1;
        const query = image.map(
          (x, axis) => x + (axis < dimension ? (rng() - 0.5) * step : 0),
        );
        const trueDistance = Math.hypot(
          ...query.map((x, axis) => x - image[axis]),
        );
        const inverse: number[] = [];
        inverseSwirlInto(query, inverse);
        const lower =
          Math.hypot(...inverse.map((x, axis) => x - p[axis])) /
          swirlInverseLipschitz(Math.hypot(...query), Math.hypot(...p));
        expect(lower).toBeLessThanOrEqual(trueDistance + 1e-12);
      }
    }
  });

  it("stores an upward-rounded global certificate valid for near and arbitrarily far queries", () => {
    const forward = composeVariations4([{ type: "swirl", weight: 1 }])!;
    const rng = mulberry32(0x610ba1);
    for (const rho of [0.05, 0.15, 0.3, SWIRL_LENS_MAX_RADIUS]) {
      const bound = swirlGlobalInverseLipschitz(rho);
      const exactExpression = 1 + rho * rho + rho * Math.sqrt(rho * rho + 2);
      expect(bound).toBe(Math.fround(bound));
      expect(bound).toBeGreaterThanOrEqual(exactExpression);
      expect(bound).toBeLessThan(exactExpression * (1 + 2e-7));
      expect(validatedSwirlLensLipschitz(rho, bound)).toBe(bound);
      for (const dimension of [3, 4]) {
        for (let i = 0; i < 128; i++) {
          const point: Vec4 = [
            rng() - 0.5,
            rng() - 0.5,
            rng() - 0.5,
            dimension === 4 ? rng() - 0.5 : 0,
          ];
          const radialScale = (rho * rng()) / Math.hypot(...point);
          for (let axis = 0; axis < 4; axis++) point[axis] *= radialScale;
          const image = [...forward(...point, rng)];
          // Near-pair derivative limit, the crossover sphere, and queries
          // far beyond the source ball all use the SAME stored coefficient.
          const span = [1e-6, Math.sqrt(rho * rho + 2) * 2, 1e4][i % 3];
          const query = image.map(
            (value, axis) =>
              value + (axis < dimension ? (rng() - 0.5) * span : 0),
          );
          const inverse: number[] = [];
          inverseSwirlInto(query, inverse);
          const lower =
            Math.hypot(...inverse.map((value, axis) => value - point[axis])) /
            bound;
          const actual = Math.hypot(
            ...query.map((value, axis) => value - image[axis]),
          );
          expect(lower).toBeLessThanOrEqual(actual + 1e-11);
        }
      }
    }
    expect(swirlGlobalInverseLipschitz(0)).toBe(1);
    const rho = SWIRL_LENS_MAX_RADIUS;
    for (const invalid of [
      undefined,
      NaN,
      Infinity,
      1,
      swirlGlobalInverseLipschitz(rho) + 1e-10,
    ]) {
      expect(() => validatedSwirlLensLipschitz(rho, invalid)).toThrow(
        /f32 Lipschitz/,
      );
    }
  });

  it("recognizes only a single active swirl and validates its supported certificate", () => {
    const final = swirlFinal();
    expect(pureSwirlFinal(final)?.type).toBe("swirl");
    expect(
      pureSwirlFinal({
        ...final,
        variations: [
          ...final.variations!,
          { type: "linear", weight: 0 },
          { type: "boxfold", weight: NaN },
        ],
      })?.type,
    ).toBe("swirl");
    expect(
      pureSwirlFinal({
        ...final,
        variations: [...final.variations!, { type: "linear", weight: 0.1 }],
      }),
    ).toBeNull();
    expect(validatedSwirlLensRadius(SWIRL_LENS_MAX_RADIUS)).toBe(
      SWIRL_LENS_MAX_RADIUS,
    );
    for (const invalid of [
      undefined,
      NaN,
      Infinity,
      -1,
      SWIRL_LENS_MAX_RADIUS + 1e-4,
    ]) {
      expect(() => validatedSwirlLensRadius(invalid)).toThrow(/swirl/);
    }
  });
});
