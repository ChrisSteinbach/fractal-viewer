import {
  composeVariations,
  resolveFoldRadii,
  resolveJuliaParams,
  resolveCurlParams,
  isClassicJuliaParams,
  isClassicCurlParams,
  juliaVariationFn,
  curlVariationFn,
  CLASSIC_FOLD_RADII,
  CLASSIC_JULIA_PARAMS,
  CLASSIC_CURL_PARAMS,
  isParametricVariationType,
  activeParametricVariationTypes,
  activeExactFlam3VariationTypes,
  resolveBipolarShift,
  resolvePdjParams,
  resolveRectanglesParams,
  resolveRings2Val,
  resolveRadialBlurParams,
  resolvePerspectiveParams,
  resolveSuperShapeParams,
  resolveDisc2Params,
  resolveNgonParams,
  resolvePieParams,
  resolveWedgeSphParams,
  flam3IntCast,
  rintHalfEven,
  NO_PRE_AFFINE_COUPLING,
  preAffineCoupling,
} from "./variations";
import { mulberry32 } from "./rng";
import type { Rng } from "./rng";
import { VARIATION_TYPES } from "./types";
import type { Variation } from "./types";

/** Apply a single variation at weight 1 — the common case, straight from the public API. */
function warp(
  type: Variation["type"],
  x: number,
  y: number,
  z: number,
  rng: Rng = Math.random,
): [number, number, number] {
  const blend = composeVariations([{ type, weight: 1 }]);
  if (!blend) throw new Error(`expected a blend for ${type}`);
  return blend(x, y, z, rng);
}

describe("variation functions", () => {
  it("keeps the measured flam3 batch append-only at project ids 20..24", () => {
    expect(VARIATION_TYPES.slice(20, 25)).toEqual([
      "bipolar",
      "diamond",
      "ex",
      "pdj",
      "rings",
    ]);
  });

  it("linear returns the point unchanged", () => {
    expect(warp("linear", 0.3, -0.7, 0.2)).toEqual([0.3, -0.7, 0.2]);
  });

  it("sinusoidal folds each axis through sine", () => {
    const [x, y, z] = warp("sinusoidal", 1, -1, 0.5);
    expect(x).toBeCloseTo(Math.sin(1));
    expect(y).toBeCloseTo(Math.sin(-1));
    expect(z).toBeCloseTo(Math.sin(0.5));
  });

  it("spherical fixes points on the unit sphere and everts the interior", () => {
    // On the unit sphere p / |p|² = p (bar the tiny EPS floor on the divisor).
    const [ux, uy, uz] = warp("spherical", 1, 0, 0);
    expect(ux).toBeCloseTo(1);
    expect(uy).toBeCloseTo(0);
    expect(uz).toBeCloseTo(0);
    // Interior point is pushed outside (inversion): (0.5,0,0) → (2,0,0).
    const [x] = warp("spherical", 0.5, 0, 0);
    expect(x).toBeCloseTo(2);
  });

  it("swirl preserves the planar radius and passes z through", () => {
    const [x, y, z] = warp("swirl", 0.3, 0.4, 0.7);
    expect(Math.hypot(x, y)).toBeCloseTo(0.5); // hypot(0.3,0.4)
    expect(z).toBe(0.7);
  });

  it("bubble maps every point into the unit ball", () => {
    for (const [x, y, z] of [
      [2, 0, 0],
      [10, 10, 10],
      [0.1, -0.2, 0.05],
    ]) {
      const [ox, oy, oz] = warp("bubble", x, y, z);
      expect(Math.hypot(ox, oy, oz)).toBeLessThanOrEqual(1 + 1e-12);
    }
  });

  it("julia picks its branch from the RNG bit", () => {
    // atan2(0,1)=0, so the angle is 0 or π; √(hypot(1,0))=1.
    const low = warp("julia", 1, 0, 0, () => 0.4); // < 0.5 ⇒ +0
    const high = warp("julia", 1, 0, 0, () => 0.6); // ≥ 0.5 ⇒ +π
    expect(low[0]).toBeCloseTo(1);
    expect(high[0]).toBeCloseTo(-1);
  });

  it("boxfold passes the unit-box interior through untouched", () => {
    // 2·clamp(t,−1,1) − t = 2t − t = t exactly inside the box (Sterbenz).
    expect(warp("boxfold", 0.5, -0.9, 0)).toEqual([0.5, -0.9, 0]);
  });

  it("boxfold reflects each axis back off the |t| = 1 planes", () => {
    // fold(1.5) = 2 − 1.5 = 0.5; fold(−1.5) = −2 + 1.5 = −0.5; fold(3) = −1.
    const [x, y, z] = warp("boxfold", 1.5, -1.5, 3);
    expect(x).toBeCloseTo(0.5);
    expect(y).toBeCloseTo(-0.5);
    expect(z).toBeCloseTo(-1);
  });

  it("boxfold is continuous at the fold plane", () => {
    // At the plane itself the fold is the identity: 2·1 − 1 = 1 exactly.
    expect(warp("boxfold", 1, -1, 1)).toEqual([1, -1, 1]);
  });

  it("spherefold inflates the inner ball, inverts the mid shell, and passes the exterior", () => {
    // r² = 0.01 < 0.25 ⇒ ×4 (fR²/mR²): (0.1, 0, 0) → (0.4, 0, 0).
    const [inner] = warp("spherefold", 0.1, 0, 0);
    expect(inner).toBeCloseTo(0.4);
    // 0.25 ≤ r² = 0.64 < 1 ⇒ inversion ÷r²: 0.8 → 0.8/0.64 = 1.25.
    const [mid] = warp("spherefold", 0.8, 0, 0);
    expect(mid).toBeCloseTo(1.25);
    // r² ≥ 1 ⇒ untouched (×1 is exact).
    expect(warp("spherefold", 1.5, -2, 0.5)).toEqual([1.5, -2, 0.5]);
  });

  it("mandelbox is exactly spherefold composed after boxfold", () => {
    // The composite exists because blending is a weighted SUM — no boxfold +
    // spherefold list can express the composition. Pin it against the two
    // primitives chained by hand, bit-exactly.
    for (const [x, y, z] of [
      [1.3, -0.2, 0.4],
      [0.1, 0.05, -0.02],
      [2.5, -2.5, 0],
    ]) {
      const [bx, by, bz] = warp("boxfold", x, y, z);
      expect(warp("mandelbox", x, y, z)).toEqual(
        warp("spherefold", bx, by, bz),
      );
    }
  });

  it("mandelbox at weight 2 is the classic scale-2 Mandelbox step", () => {
    // (1.2, 0, 0): box fold → 0.8; r² = 0.64 ⇒ ÷0.64 = 1.25; ×2 ⇒ 2.5.
    const blend = composeVariations([{ type: "mandelbox", weight: 2 }]);
    const [x, y, z] = blend!(1.2, 0, 0, Math.random);
    expect(x).toBeCloseTo(2.5);
    expect(y).toBe(0);
    expect(z).toBe(0);
  });

  // The load-bearing safety property: a variation must never emit NaN/Inf, or a
  // single bad landing poisons the whole chaos-game orbit. Includes the origin,
  // where several warps would divide by zero without their EPS floor.
  it("every variation is finite at the origin and beyond", () => {
    const probes = [
      [0, 0, 0],
      [1, 2, -3],
      [-0.001, 0.002, 0],
      [1e-9, 0, 1e-9],
    ];
    for (const type of VARIATION_TYPES) {
      for (const [x, y, z] of probes) {
        for (const c of warp(type, x, y, z, () => 0.5)) {
          expect(Number.isFinite(c)).toBe(true);
        }
      }
    }
  });
});

describe("exact flam3 variation batch", () => {
  it("matches flam3 var55 bipolar, including shift wrapping and finite foci", () => {
    const shift = 0.75;
    const blend = composeVariations([
      { type: "bipolar", weight: 1, bipolarShift: shift },
    ])!;
    const x = 0.3;
    const y = -0.7;
    const x2y2 = x * x + y * y;
    const t = x2y2 + 1;
    const x2 = 2 * x;
    let a = 0.5 * Math.atan2(2 * y, x2y2 - 1) - (Math.PI / 2) * shift;
    if (a > Math.PI / 2) {
      a = -Math.PI / 2 + ((a + Math.PI / 2) % Math.PI);
    } else if (a < -Math.PI / 2) {
      a = Math.PI / 2 - ((Math.PI / 2 - a) % Math.PI);
    }
    expect(blend(x, y, 0.4, Math.random)).toEqual([
      0.25 * (2 / Math.PI) * Math.log((t + x2) / (t - x2)),
      (2 / Math.PI) * a,
      0.4,
    ]);
    for (const focus of [-1, 1]) {
      for (const c of blend(focus, 0, 0, Math.random)) {
        expect(Number.isFinite(c)).toBe(true);
      }
    }
    // A nearby nonsingular point must retain flam3's quotient-and-log order,
    // rather than being widened by the exact-focus finite extension.
    const near = 1 - 1e-7;
    const nt = near * near + 1;
    expect(blend(near, 0, 0, Math.random)[0]).toBe(
      0.25 * (2 / Math.PI) * Math.log((nt + 2 * near) / (nt - 2 * near)),
    );
  });

  it("matches flam3 var11 diamond and var12 ex angle conventions", () => {
    const x = 3;
    const y = 4;
    const radius = 5;
    expect(warp("diamond", x, y, 0.25)).toEqual([
      (x / radius) * Math.cos(radius),
      (y / radius) * Math.sin(radius),
      0.25,
    ]);
    const angle = Math.atan2(x, y); // flam3 precalc_atan, intentionally x/y
    const n0 = Math.sin(angle + radius);
    const n1 = Math.cos(angle - radius);
    const m0 = n0 * n0 * n0 * radius;
    const m1 = n1 * n1 * n1 * radius;
    expect(warp("ex", x, y, -0.5)).toEqual([m0 + m1, m0 - m1, -0.5]);
    expect(warp("diamond", 0, 0, 2)).toEqual([0, 0, 2]);
  });

  it("matches flam3 var24 PDJ and resolves absent/non-finite params to zero", () => {
    const params = { pdjA: 1.2, pdjB: -0.7, pdjC: 0.4, pdjD: 2.1 };
    const blend = composeVariations([{ type: "pdj", weight: 1, ...params }])!;
    const x = 0.3;
    const y = -0.8;
    expect(blend(x, y, 0.6, Math.random)).toEqual([
      Math.sin(params.pdjA * y) - Math.cos(params.pdjB * x),
      Math.sin(params.pdjC * x) - Math.cos(params.pdjD * y),
      0.6,
    ]);
    expect(resolvePdjParams({ type: "pdj", weight: 1 })).toEqual({
      a: 0,
      b: 0,
      c: 0,
      d: 0,
    });
    expect(
      resolvePdjParams({ type: "pdj", weight: 1, pdjA: NaN, pdjD: Infinity }),
    ).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(resolveBipolarShift({ type: "bipolar", weight: 1 })).toBe(0);
    expect(
      resolveBipolarShift({ type: "bipolar", weight: 1, bipolarShift: NaN }),
    ).toBe(0);
  });

  it("matches flam3 var21 rings and binds the live pre-affine x translation", () => {
    const preX = 0.4;
    const blend = composeVariations([{ type: "rings", weight: 1 }], {
      ...NO_PRE_AFFINE_COUPLING,
      c20: preX,
    })!;
    const x = 0.3;
    const y = -0.8;
    const radius = Math.hypot(x, y);
    const dx = preX * preX + 1e-10;
    const rr = ((radius + dx) % (2 * dx)) - dx + radius * (1 - dx);
    expect(blend(x, y, 0.6, Math.random)).toEqual([
      (y / radius) * rr,
      (x / radius) * rr,
      0.6,
    ]);
    expect(blend(0, 0, -2, Math.random)).toEqual([0, 0, -2]);
    expect(blend(x, y, 0, Math.random)).not.toEqual(
      composeVariations([{ type: "rings", weight: 1 }])!(x, y, 0, Math.random),
    );
  });

  it("names every active member of the full measured batch", () => {
    expect(
      activeExactFlam3VariationTypes([
        { type: "linear", weight: 1 },
        { type: "diamond", weight: 0.5 },
        { type: "rings", weight: 0 },
        { type: "julian", weight: 1 },
        { type: "pdj", weight: 1 },
        { type: "diamond", weight: 1 },
        { type: "ex", weight: NaN },
      ]),
    ).toEqual(["diamond", "julian", "pdj"]);
  });
});

describe("composeVariations", () => {
  it("returns null when there is nothing to apply", () => {
    expect(composeVariations(undefined)).toBeNull();
    expect(composeVariations([])).toBeNull();
    expect(composeVariations([{ type: "spherical", weight: 0 }])).toBeNull();
  });

  it("drops non-finite weights, treating an all-NaN list as empty", () => {
    expect(composeVariations([{ type: "swirl", weight: NaN }])).toBeNull();
  });

  it("blends variations as a weighted sum", () => {
    // 0.5·linear + 0.5·linear = linear, but proves weights scale the output.
    const blend = composeVariations([
      { type: "linear", weight: 0.25 },
      { type: "linear", weight: 0.75 },
    ]);
    expect(blend!(4, 8, -2, Math.random)).toEqual([4, 8, -2]);
  });

  it("scales a single variation by its weight", () => {
    const blend = composeVariations([{ type: "linear", weight: 3 }]);
    expect(blend!(1, -1, 2, Math.random)).toEqual([3, -3, 6]);
  });

  it("ignores a zero-weight variation inside a blend", () => {
    const withDead = composeVariations([
      { type: "linear", weight: 1 },
      { type: "spherical", weight: 0 },
    ]);
    expect(withDead!(2, 3, 4, Math.random)).toEqual([2, 3, 4]);
  });

  it("a second call reuses the result array with its own values, not the previous call's", () => {
    // The blend's result array is owned by the closure and overwritten in
    // place each call. Fire it once with values discarded (to dirty every
    // component), then compare a second call against an independently built
    // closure fed the SAME second inputs — a missing reset on any one
    // component (ox/oy/oz) would leave that axis at the first call's stale
    // value instead of the fresh one, and this would catch it.
    const build = () =>
      composeVariations([
        { type: "linear", weight: 0.5 },
        { type: "spherical", weight: 1.5 },
      ])!;
    const blend = build();
    blend(1, 2, 3, () => 0.5); // dirties the reused array; result unread
    const second = blend(-4, 0.5, 2, () => 0.5);
    const fresh = build();
    expect(second).toEqual(fresh(-4, 0.5, 2, () => 0.5));
  });
});

describe("fold radii", () => {
  it("absent fields resolve to the classic lengths", () => {
    expect(resolveFoldRadii({ type: "mandelbox", weight: 2 })).toEqual(
      CLASSIC_FOLD_RADII,
    );
  });

  it("boxfold, spherefold and mandelbox render byte-identically whether the classic radii are absent or spelled out explicitly", () => {
    const points = mulberry32(20260815);
    const blendRng = mulberry32(7);
    const samples: [number, number, number][] = [
      [0, 0, 0],
      [1, 0, 0],
      [0.5, 0, 0],
      [-1, -1, -1],
    ];
    for (let i = 0; i < 200; i++) {
      samples.push([
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
      ]);
    }
    for (const type of ["boxfold", "spherefold", "mandelbox"] as const) {
      const implicit = composeVariations([{ type, weight: 2 }]);
      const explicit = composeVariations([
        { type, weight: 2, minRadius: 0.5, fixedRadius: 1, boxLimit: 1 },
      ]);
      if (!implicit || !explicit) {
        throw new Error(`expected both blends for ${type}`);
      }
      for (const [x, y, z] of samples) {
        const a = implicit(x, y, z, blendRng);
        const b = explicit(x, y, z, blendRng);
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
      }
    }
  });

  it("a non-classic minRadius actually changes mandelbox's output, so the byte-identical test above is not vacuous", () => {
    const classic = composeVariations([{ type: "mandelbox", weight: 2 }]);
    const shrunk = composeVariations([
      { type: "mandelbox", weight: 2, minRadius: 0.25 },
    ]);
    if (!classic || !shrunk) throw new Error("expected both blends");
    // (0.2, 0, 0): the box fold leaves it untouched (inside the unit box), so
    // the whole difference is the magnification fR²/mR²: classic clamps r² =
    // 0.04 to mR² = 0.25 (factor 4 → 0.8, weight 2 → 1.6); minRadius 0.25
    // clamps the same r² to mR² = 0.0625 (factor 16 → 3.2, weight 2 → 6.4).
    expect(classic(0.2, 0, 0, Math.random)[0]).toBeCloseTo(1.6);
    expect(shrunk(0.2, 0, 0, Math.random)[0]).toBeCloseTo(6.4);
  });

  it("minRadius above fixedRadius clamps down to fixedRadius, where the sphere fold becomes the identity", () => {
    const r = resolveFoldRadii({
      type: "spherefold",
      weight: 1,
      minRadius: 5,
      fixedRadius: 1,
    });
    expect(r.minRadius).toBe(1);
    expect(r.fixedRadius).toBe(1);

    const identity = composeVariations([
      { type: "spherefold", weight: 1, minRadius: 5, fixedRadius: 1 },
    ]);
    if (!identity) throw new Error("expected a blend");
    for (const [x, y, z] of [
      [0.3, -0.7, 0.2],
      [2, 0, 0],
      [0, 0, 0],
      [-1.5, 4, -2.25],
    ]) {
      expect(identity(x, y, z, Math.random)).toEqual([x, y, z]);
    }
  });

  it("fixedRadius of 0, negative, NaN or Infinity falls back to the classic 1", () => {
    expect(
      resolveFoldRadii({ type: "spherefold", weight: 1, fixedRadius: 0 })
        .fixedRadius,
    ).toBe(1);
    expect(
      resolveFoldRadii({ type: "spherefold", weight: 1, fixedRadius: -3 })
        .fixedRadius,
    ).toBe(1);
    expect(
      resolveFoldRadii({ type: "spherefold", weight: 1, fixedRadius: NaN })
        .fixedRadius,
    ).toBe(1);
    expect(
      resolveFoldRadii({
        type: "spherefold",
        weight: 1,
        fixedRadius: Infinity,
      }).fixedRadius,
    ).toBe(1);
  });

  it("minRadius is floored above zero so the magnification fR²/mR² stays finite", () => {
    const r = resolveFoldRadii({
      type: "spherefold",
      weight: 1,
      minRadius: 0,
    });
    expect(r.minRadius).toBeGreaterThan(0);
  });

  it("boxLimit 0 is kept, not replaced — boxfold becomes the point reflection t → -t", () => {
    const r = resolveFoldRadii({ type: "boxfold", weight: 1, boxLimit: 0 });
    expect(r.boxLimit).toBe(0);

    const reflect = composeVariations([
      { type: "boxfold", weight: 1, boxLimit: 0 },
    ]);
    if (!reflect) throw new Error("expected a blend");
    expect(reflect(0.3, -0.7, 2, Math.random)).toEqual([-0.3, 0.7, -2]);
  });

  it("boxLimit negative or NaN falls back to the classic 1", () => {
    expect(
      resolveFoldRadii({ type: "boxfold", weight: 1, boxLimit: -2 }).boxLimit,
    ).toBe(1);
    expect(
      resolveFoldRadii({ type: "boxfold", weight: 1, boxLimit: NaN }).boxLimit,
    ).toBe(1);
  });

  it("never produces NaN or Infinity across a grid of fold parameters and points, including the origin and 1e6-scale values", () => {
    const paramSets: Partial<Variation>[] = [
      {},
      { weight: 0 },
      { minRadius: 5, fixedRadius: 1 },
      { minRadius: 0 },
      { fixedRadius: 0 },
      { minRadius: -3, fixedRadius: -2, boxLimit: -1 },
      { minRadius: NaN, fixedRadius: NaN, boxLimit: NaN },
    ];
    const points: [number, number, number][] = [
      [0, 0, 0],
      [1e6, 0, 0],
      [0, 1e6, -1e6],
      [1, 2, -3],
      [-0.5, 0.5, 0.25],
    ];
    for (const type of ["boxfold", "spherefold", "mandelbox"] as const) {
      for (const params of paramSets) {
        const blend = composeVariations([{ type, weight: 1, ...params }]);
        if (blend === null) continue; // weight 0 legitimately yields no blend
        for (const [x, y, z] of points) {
          for (const c of blend(x, y, z, Math.random)) {
            expect(Number.isFinite(c)).toBe(true);
          }
        }
      }
    }
  });
});

describe("parametric julia/curl resolvers", () => {
  it("absent fields resolve to the classic parameters — flam3's own defaults", () => {
    expect(resolveJuliaParams("julian", { type: "julian", weight: 1 })).toEqual(
      CLASSIC_JULIA_PARAMS,
    );
    expect(
      resolveJuliaParams("juliascope", { type: "juliascope", weight: 1 }),
    ).toEqual(CLASSIC_JULIA_PARAMS);
    expect(resolveCurlParams({ type: "curl", weight: 1 })).toEqual(
      CLASSIC_CURL_PARAMS,
    );
    expect(CLASSIC_JULIA_PARAMS).toEqual({ power: 1, dist: 1 });
    expect(CLASSIC_CURL_PARAMS).toEqual({ c1: 1, c2: 0 });
  });

  it("each julia type reads its OWN fields, not the sibling's", () => {
    const v: Variation = {
      type: "julian",
      weight: 1,
      julianPower: 3,
      julianDist: 1.5,
      // A hand-crafted entry could carry both types' fields; the type alone
      // decides which pair is live.
      juliascopePower: 9,
      juliascopeDist: -4,
    };
    expect(resolveJuliaParams("julian", v)).toEqual({ power: 3, dist: 1.5 });
    expect(resolveJuliaParams("juliascope", v)).toEqual({
      power: 9,
      dist: -4,
    });
  });

  it("power below the 1e-6 magnitude floor, 0, NaN and Infinity fall back to the classic 1", () => {
    for (const power of [0, 1e-7, -1e-7, NaN, Infinity]) {
      expect(
        resolveJuliaParams("julian", {
          type: "julian",
          weight: 1,
          julianPower: power,
        }).power,
      ).toBe(1);
    }
    // Exactly at the floor is kept — the domain is inclusive.
    expect(
      resolveJuliaParams("julian", {
        type: "julian",
        weight: 1,
        julianPower: 1e-6,
      }).power,
    ).toBe(1e-6);
    // A negative power above the floor is kept (the spiral runs backwards).
    expect(
      resolveJuliaParams("julian", {
        type: "julian",
        weight: 1,
        julianPower: -2,
      }).power,
    ).toBe(-2);
  });

  it("dist and the curl coefficients accept any finite value, falling back only when non-finite", () => {
    expect(
      resolveJuliaParams("julian", { type: "julian", weight: 1, julianDist: 0 })
        .dist,
    ).toBe(0);
    expect(
      resolveJuliaParams("julian", {
        type: "julian",
        weight: 1,
        julianDist: -2,
      }).dist,
    ).toBe(-2);
    expect(
      resolveJuliaParams("julian", {
        type: "julian",
        weight: 1,
        julianDist: NaN,
      }).dist,
    ).toBe(1);
    expect(
      resolveCurlParams({ type: "curl", weight: 1, curlC1: 0, curlC2: 5 }).c1,
    ).toBe(0);
    expect(
      resolveCurlParams({ type: "curl", weight: 1, curlC1: Infinity }).c1,
    ).toBe(1);
    expect(resolveCurlParams({ type: "curl", weight: 1, curlC2: NaN }).c2).toBe(
      0,
    );
  });

  it("the classic predicates recognize exactly the classic sets", () => {
    expect(isClassicJuliaParams({ power: 1, dist: 1 })).toBe(true);
    expect(isClassicJuliaParams({ power: 2, dist: 1 })).toBe(false);
    expect(isClassicJuliaParams({ power: 1, dist: 0 })).toBe(false);
    expect(isClassicCurlParams({ c1: 1, c2: 0 })).toBe(true);
    expect(isClassicCurlParams({ c1: 0, c2: 0 })).toBe(false);
    expect(isClassicCurlParams({ c1: 1, c2: 1 })).toBe(false);
  });

  it("isParametricVariationType guards exactly the three parametric types", () => {
    expect(isParametricVariationType("julian")).toBe(true);
    expect(isParametricVariationType("juliascope")).toBe(true);
    expect(isParametricVariationType("curl")).toBe(true);
    expect(isParametricVariationType("julia")).toBe(false);
    expect(isParametricVariationType("mandelbox")).toBe(false);
    expect(isParametricVariationType("linear")).toBe(false);
  });

  it("activeParametricVariationTypes returns the active entries' types in order, ignoring zero-weight and non-parametric", () => {
    expect(
      activeParametricVariationTypes([
        { type: "swirl", weight: 1 },
        { type: "julian", weight: 0.5 },
        { type: "curl", weight: 0 },
        { type: "juliascope", weight: 1 },
        { type: "julian", weight: NaN },
      ]),
    ).toEqual(["julian", "juliascope"]);
    expect(activeParametricVariationTypes(undefined)).toEqual([]);
  });
});

describe("parametric julia/curl variation functions", () => {
  it("renders byte-identically whether the classic parameters are absent or spelled out explicitly", () => {
    const points = mulberry32(20260904);
    const samples: [number, number, number][] = [
      [0, 0, 0],
      [1, 0, 0],
      [-1, 1, 0.5],
      [0.5, -0.5, -0.25],
    ];
    for (let i = 0; i < 200; i++) {
      samples.push([
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
      ]);
    }
    for (const type of ["julian", "juliascope", "curl"] as const) {
      const implicit = composeVariations([{ type, weight: 2 }]);
      const explicit = composeVariations([
        {
          type,
          weight: 2,
          ...(type === "curl"
            ? { curlC1: 1, curlC2: 0 }
            : type === "julian"
              ? { julianPower: 1, julianDist: 1 }
              : { juliascopePower: 1, juliascopeDist: 1 }),
        },
      ]);
      if (!implicit || !explicit) {
        throw new Error(`expected both blends for ${type}`);
      }
      for (const [x, y, z] of samples) {
        // Identically-seeded RNGs: the julia types each consume one draw.
        const a = implicit(x, y, z, mulberry32(99));
        const b = explicit(x, y, z, mulberry32(99));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
      }
    }
  });

  it("returns the SHARED classic function object at classic parameters — the fold early-return pattern reproduced", () => {
    const classic = juliaVariationFn("julian", CLASSIC_JULIA_PARAMS);
    const blend = composeVariations([{ type: "julian", weight: 1 }]);
    if (!blend) throw new Error("expected a blend");
    // Both go through the registry's shared entry at classic params; the
    // document runs the same function, not merely the same numbers. Pinned
    // behaviorally (the object is internal): same branch choice, same
    // values, same rng consumption.
    const a = classic(1.5, -0.5, 0.25, mulberry32(7));
    const b = blend(1.5, -0.5, 0.25, mulberry32(7));
    expect(b).toEqual(a);
    // Classic curl is the complex reciprocal (x+iy)/(1+z) — at (1, -2):
    // re = 2, im = -2, r = 1/8 → (0.75, -0.25), z carried.
    const curlClassic = curlVariationFn(CLASSIC_CURL_PARAMS);
    const [cx, cy, cz] = curlClassic(1, -2, 0.5, Math.random);
    expect(cx).toBeCloseTo(0.75, 10);
    expect(cy).toBeCloseTo(-0.25, 10);
    expect(cz).toBe(0.5);
  });

  it("julian at power 2 dist 1 is the two-valued julia map: half angle plus a branch per sector", () => {
    const blend = composeVariations([
      { type: "julian", weight: 1, julianPower: 2 },
    ]);
    if (!blend) throw new Error("expected a blend");
    // t = trunc(2 * rand01): rand < 0.5 picks sector 0, rand >= 0.5 sector 1.
    // At (1, 0), sector 0: theta = atan2/2 = 0, r = 1^(1/4) = 1.
    const [x0, y0] = blend(1, 0, 0, () => 0.4);
    expect(x0).toBeCloseTo(1, 12);
    expect(y0).toBeCloseTo(0, 12);
    // Sector 1: theta = (0 + 2pi)/2 = pi → (-1, 0).
    const [x1, y1] = blend(1, 0, 0, () => 0.6);
    expect(x1).toBeCloseTo(-1, 12);
    expect(y1).toBeCloseTo(0, 12);
  });

  it("juliascope flips the input angle's sign on odd branches (flam3 var33's parity)", () => {
    const blend = composeVariations([
      { type: "juliascope", weight: 1, juliascopePower: 2 },
    ]);
    if (!blend) throw new Error("expected a blend");
    // (0.5, 0.5): planar radius √0.5, atan2 = π/4. Even t keeps +atan2:
    // theta = (0 + π/4)/2 = π/8. Odd t flips: theta = (2π − π/4)/2 = 7π/8.
    const r = Math.pow(0.5, 0.25); // (x²+y²)^(dist/(2·power)) = 0.5^(1/4)
    const [x0, y0] = blend(0.5, 0.5, 0, () => 0.4);
    expect(x0).toBeCloseTo(r * Math.cos(Math.PI / 8), 12);
    expect(y0).toBeCloseTo(r * Math.sin(Math.PI / 8), 12);
    const [x1, y1] = blend(0.5, 0.5, 0, () => 0.6);
    expect(x1).toBeCloseTo(r * Math.cos((7 * Math.PI) / 8), 12);
    expect(y1).toBeCloseTo(r * Math.sin((7 * Math.PI) / 8), 12);
  });

  it("julian's radius is (x²+y²)^(dist/(2·power)): dist 2, power 2 keeps the planar radius", () => {
    // dist/(2*power) = 2/4 = 0.5, applied to x²+y² = 16: r = 4 — the
    // planar radius itself (r¹), since the exponent addresses the SQUARED
    // radius. At (4, 0), sector 0: theta = 0.
    const blend = composeVariations([
      { type: "julian", weight: 1, julianPower: 2, julianDist: 2 },
    ]);
    if (!blend) throw new Error("expected a blend");
    const [x] = blend(4, 0, 0, () => 0.4);
    expect(x).toBeCloseTo(4, 12);
    // dist 4, power 2 doubles the radius exponent: r = 16^1 = 16.
    const wide = composeVariations([
      { type: "julian", weight: 1, julianPower: 2, julianDist: 4 },
    ]);
    if (!wide) throw new Error("expected a blend");
    const [wx] = wide(4, 0, 0, () => 0.4);
    expect(wx).toBeCloseTo(16, 10);
  });

  it("curl at classic params is the complex reciprocal (x+iy)/(1+z), and carries z through", () => {
    // (0,0): re = 1, im = 0 → (0, 0).
    expect(warp("curl", 0, 0, 0.75)).toEqual([0, 0, 0.75]);
    // (0,1): re = 1, im = 1 → (1+i)/(1) rotated... compute directly:
    // r = 1/(1+1) = 0.5; x' = (0*1 + 1*1)*0.5 = 0.5; y' = (1*1 - 0*1)*0.5 = 0.5.
    const [x, y, z] = warp("curl", 0, 1, 0.75);
    expect(x).toBeCloseTo(0.5, 12);
    expect(y).toBeCloseTo(0.5, 12);
    expect(z).toBe(0.75);
  });

  it("curl with authored coefficients matches the complex reciprocal expanded term for term", () => {
    const c1 = 0.5;
    const c2 = -1;
    const blend = composeVariations([
      { type: "curl", weight: 1, curlC1: c1, curlC2: c2 },
    ]);
    if (!blend) throw new Error("expected a blend");
    for (const [x, y] of [
      [0.3, -0.7],
      [2, 1],
      [-0.5, 0.25],
    ]) {
      const re = 1 + c1 * x + c2 * (x * x - y * y);
      const im = c1 * y + 2 * c2 * x * y;
      // The implementation's divisor carries the module's EPS floor
      // (totality at the one exactly-singular input); the expectation
      // includes it so the pin is exact, not approximate.
      const r = 1 / (re * re + im * im + 1e-12);
      const [ox, oy] = blend(x, y, 0, Math.random);
      expect(ox).toBeCloseTo((x * re + y * im) * r, 12);
      expect(oy).toBeCloseTo((y * re - x * im) * r, 12);
    }
  });

  it("never produces NaN or Infinity across a grid of julia/curl parameters and points, including the origin", () => {
    const paramSets: Partial<Variation>[] = [
      {},
      { julianPower: 0 },
      { julianPower: -2, julianDist: -1 },
      { julianPower: 1e6, julianDist: 1e6 },
      { juliascopePower: 0.5, juliascopeDist: 0 },
      { curlC1: -5, curlC2: 5 },
      { curlC1: NaN, curlC2: Infinity },
      { julianPower: NaN, julianDist: Infinity },
    ];
    const points: [number, number, number][] = [
      [0, 0, 0],
      [1e6, 0, 0],
      [0, 1e6, -1e6],
      [1, 2, -3],
      [-0.5, 0.5, 0.25],
      [-1, 0, 0], // curl classic's exact zero-divisor point in flam3
    ];
    for (const type of ["julian", "juliascope", "curl"] as const) {
      for (const params of paramSets) {
        const blend = composeVariations([{ type, weight: 1, ...params }]);
        if (blend === null) continue;
        for (const [x, y, z] of points) {
          for (const c of blend(x, y, z, () => 0.5)) {
            expect(Number.isFinite(c)).toBe(true);
          }
        }
      }
    }
  });
});

describe("flam3 batch 1", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  it("keeps batch 1 append-only at project ids 25..30", () => {
    expect(VARIATION_TYPES.slice(25, 31)).toEqual([
      "fisheye",
      "waves",
      "gaussian_blur",
      "rectangles",
      "blur",
      "cylinder",
    ]);
  });

  it("writes fisheye's output swapped (y, x) exactly as flam3 var16 does", () => {
    const r = 2 / (5 + 1);
    expect(warp("fisheye", 3, 4, 0.7)).toEqual([r * 4, r * 3, 0.7]);
    expect(warp("fisheye", 0, 0, -1)).toEqual([0, 0, -1]);
  });

  it("matches flam3 var29 cylinder", () => {
    expect(warp("cylinder", 0.9, -0.4, 0.3)).toEqual([
      Math.sin(0.9),
      -0.4,
      0.3,
    ]);
  });

  it("binds waves to the live pre-affine coupling with flam3's EPS", () => {
    const c = { c10: 0.4, c11: -0.3, c20: 0.6, c21: -0.2 };
    const blend = composeVariations([{ type: "waves", weight: 1 }], c)!;
    const x = 0.3;
    const y = -0.8;
    expect(blend(x, y, 0.5, Math.random)).toEqual([
      x + c.c10 * Math.sin(y * (1 / (c.c20 * c.c20 + 1e-10))),
      y + c.c11 * Math.sin(x * (1 / (c.c21 * c.c21 + 1e-10))),
      0.5,
    ]);
  });

  it("reads waves' coupling off a composed affine's y column and translation", () => {
    const affine = {
      m: [1, 0.4, 0, 0.2, -0.3, 0, 0, 0, 1],
      t: [0.6, -0.2, 0.9],
    };
    expect(preAffineCoupling(affine)).toEqual({
      c10: 0.4,
      c11: -0.3,
      c20: 0.6,
      c21: -0.2,
    });
  });

  it("is the xy identity for waves at a zero coupling", () => {
    expect(warp("waves", 0.3, -0.8, 0.2)).toEqual([0.3, -0.8, 0.2]);
  });

  it("matches flam3 var40 rectangles and passes a zero-size axis through", () => {
    const blend = composeVariations([
      { type: "rectangles", weight: 1, rectanglesX: 0.5, rectanglesY: 0 },
    ])!;
    expect(blend(1.3, -0.7, 0.2, Math.random)).toEqual([
      (2 * Math.floor(1.3 / 0.5) + 1) * 0.5 - 1.3,
      -0.7,
      0.2,
    ]);
  });

  it("defaults rectangles to flam3's unit cells", () => {
    expect(resolveRectanglesParams({ type: "rectangles", weight: 1 })).toEqual({
      x: 1,
      y: 1,
    });
    expect(
      resolveRectanglesParams({
        type: "rectangles",
        weight: 1,
        rectanglesX: NaN,
        rectanglesY: 0,
      }),
    ).toEqual({ x: 1, y: 0 });
    expect(warp("rectangles", 1.3, -0.7, 0)).toEqual([
      2 * Math.floor(1.3) + 1 - 1.3,
      2 * Math.floor(-0.7) + 1 - -0.7,
      0,
    ]);
  });

  it("draws blur's angle then radius — two draws, input ignored", () => {
    const rng = scripted([0.25, 0.6]);
    const [x, y, z] = warp("blur", 9, 9, 0.4, rng);
    expect(rng.draws()).toBe(2);
    expect(x).toBeCloseTo(0.6 * Math.cos(Math.PI / 2), 15);
    expect(y).toBeCloseTo(0.6, 15);
    expect(z).toBe(0.4);
  });

  it("draws gaussian_blur's angle then four radius terms — five draws", () => {
    const rng = scripted([0.5, 0.9, 0.8, 0.7, 0.9]);
    const [x, y, z] = warp("gaussian_blur", 9, 9, -0.3, rng);
    expect(rng.draws()).toBe(5);
    const r = 0.9 + 0.8 + 0.7 + 0.9 - 2;
    expect(x).toBeCloseTo(-r, 12);
    expect(y).toBeCloseTo(0, 12);
    expect(z).toBe(-0.3);
  });

  it("names every batch-1 type as an exact flam3 warp", () => {
    expect(
      activeExactFlam3VariationTypes([
        { type: "fisheye", weight: 1 },
        { type: "waves", weight: 1 },
        { type: "gaussian_blur", weight: 1 },
        { type: "rectangles", weight: 1 },
        { type: "blur", weight: 1 },
        { type: "cylinder", weight: 1 },
      ]),
    ).toEqual([
      "fisheye",
      "waves",
      "gaussian_blur",
      "rectangles",
      "blur",
      "cylinder",
    ]);
  });

  it("keeps the shared registry entry when nothing couples or is authored", () => {
    const a = composeVariations([{ type: "waves", weight: 1 }])!;
    const b = composeVariations(
      [{ type: "waves", weight: 1 }],
      NO_PRE_AFFINE_COUPLING,
    )!;
    expect(a(0.2, 0.3, 0, Math.random)).toEqual(b(0.2, 0.3, 0, Math.random));
  });
});

describe("flam3 batch 2", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  it("keeps batch 2 append-only at project ids 31..36", () => {
    expect(VARIATION_TYPES.slice(31, 37)).toEqual([
      "hyperbolic",
      "rings2",
      "eyefish",
      "radial_blur",
      "perspective",
      "exponential",
    ]);
  });

  it("matches flam3 var10 hyperbolic with flam3's EPS on the radius", () => {
    const r = 5;
    expect(warp("hyperbolic", 3, 4, 0.6)).toEqual([
      3 / r / (r + 1e-10),
      (4 / r) * (r + 1e-10),
      0.6,
    ]);
  });

  it("extends hyperbolic to planar zero at the origin, where flam3 is NaN", () => {
    expect(warp("hyperbolic", 0, 0, 0.6)).toEqual([0, 0, 0.6]);
  });

  it("writes eyefish unswapped (x, y), unlike fisheye", () => {
    const r = 2 / (5 + 1);
    expect(warp("eyefish", 3, 4, 0.7)).toEqual([r * 3, r * 4, 0.7]);
  });

  it("matches flam3 var18 exponential", () => {
    expect(warp("exponential", 0.4, -0.3, 0.2)).toEqual([
      Math.exp(0.4 - 1) * Math.cos(Math.PI * -0.3),
      Math.exp(0.4 - 1) * Math.sin(Math.PI * -0.3),
      0.2,
    ]);
  });

  it("matches flam3 var26 rings2 at an authored value", () => {
    const blend = composeVariations([
      { type: "rings2", weight: 1, rings2Val: 0.6 },
    ])!;
    const r = 5;
    const dx = 0.36 + 1e-10;
    const R = r - 2 * dx * Math.trunc((r + dx) / (2 * dx)) + r * (1 - dx);
    expect(blend(3, 4, 0.1, Math.random)).toEqual([
      (3 / r) * R,
      (4 / r) * R,
      0.1,
    ]);
  });

  it("keeps rings2's x86 int-cast overflow at the default value 0", () => {
    // dx = 1e-10, so (r + dx)/(2dx) ≈ 5e9 overflows int32: flam3 on x86
    // reads INT_MIN, which adds 2·1e-10·2^31 ≈ 0.43 to the radius.
    const [x, y] = warp("rings2", 1, 0, 0);
    const dx = 1e-10;
    expect(x).toBe(1 + 2 * dx * 2147483648 + (1 - dx));
    expect(y).toBe(0);
  });

  it("casts like x86's cvttsd2si: in range truncates, out of range is INT_MIN", () => {
    expect(flam3IntCast(-3.7)).toBe(-3);
    expect(flam3IntCast(2147483647.9)).toBe(2147483647);
    expect(flam3IntCast(2147483648)).toBe(-2147483648);
    expect(flam3IntCast(NaN)).toBe(-2147483648);
  });

  it("extends rings2 to planar zero at the origin", () => {
    expect(warp("rings2", 0, 0, -0.5)).toEqual([0, 0, -0.5]);
  });

  it("defaults rings2, radial_blur and perspective parameters to flam3's 0", () => {
    expect(resolveRings2Val({ type: "rings2", weight: 1 })).toBe(0);
    expect(resolveRadialBlurParams({ type: "radial_blur", weight: 1 })).toEqual(
      { angle: 0, spin: 0, zoom: 1 },
    );
    expect(
      resolvePerspectiveParams({
        type: "perspective",
        weight: 1,
        perspectiveDist: NaN,
      }),
    ).toEqual({ angle: 0, dist: 0, vsin: 0, vfcos: 0 });
  });

  it("runs flam3's perspective precalc in the resolver", () => {
    const p = resolvePerspectiveParams({
      type: "perspective",
      weight: 1,
      perspectiveAngle: 0.3,
      perspectiveDist: 2.2,
    });
    const ang = (0.3 * Math.PI) / 2;
    expect(p).toEqual({
      angle: 0.3,
      dist: 2.2,
      vsin: Math.sin(ang),
      vfcos: 2.2 * Math.cos(ang),
    });
  });

  it("matches flam3 var30 perspective at authored parameters", () => {
    const v: Variation = {
      type: "perspective",
      weight: 1,
      perspectiveAngle: 0.3,
      perspectiveDist: 2.2,
    };
    const p = resolvePerspectiveParams(v);
    const t = 1 / (p.dist - -0.4 * p.vsin);
    expect(composeVariations([v])!(0.7, -0.4, 0.3, Math.random)).toEqual([
      p.dist * 0.7 * t,
      p.vfcos * -0.4 * t,
      0.3,
    ]);
  });

  it("extends perspective to planar zero on its pole, the whole plane at default", () => {
    expect(warp("perspective", 0.7, -0.4, 0.3)).toEqual([0, 0, 0.3]);
  });

  it("runs flam3's radial_blur precalc in the resolver", () => {
    const p = resolveRadialBlurParams({
      type: "radial_blur",
      weight: 1,
      radialBlurAngle: 0.5,
    });
    expect(p.spin).toBe(Math.sin(Math.PI / 4));
    expect(p.zoom).toBe(Math.cos(Math.PI / 4));
  });

  it("scales radial_blur's gaussian by its weight, never its output — four draws", () => {
    const weight = 0.25;
    const rng = scripted([0.9, 0.8, 0.7, 0.9]);
    const blend = composeVariations([
      { type: "radial_blur", weight, radialBlurAngle: 0.5 },
    ])!;
    const x = 0.6;
    const y = -0.2;
    const [ox, oy, oz] = blend(x, y, 0.4, rng);
    expect(rng.draws()).toBe(4);
    const rndG = weight * (0.9 + 0.8 + 0.7 + 0.9 - 2);
    const a = Math.atan2(y, x) + Math.sin(Math.PI / 4) * rndG;
    const rz = Math.cos(Math.PI / 4) * rndG - 1;
    expect(ox).toBeCloseTo(Math.hypot(x, y) * Math.cos(a) + rz * x, 14);
    expect(oy).toBeCloseTo(Math.hypot(x, y) * Math.sin(a) + rz * y, 14);
    expect(oz).toBe(weight * 0.4);
  });

  it("is the zero map for radial_blur when its gaussian draws cancel", () => {
    // rndG = 0 leaves ra·(cos, sin)(atan2) - (x, y): flam3's own zero.
    const blend = composeVariations([{ type: "radial_blur", weight: 3 }])!;
    const [ox, oy] = blend(0.6, -0.2, 0, scripted([0.5]));
    expect(ox).toBeCloseTo(0, 15);
    expect(oy).toBeCloseTo(0, 15);
  });

  it("names every batch-2 type as an exact flam3 warp", () => {
    const types = [
      "hyperbolic",
      "rings2",
      "eyefish",
      "radial_blur",
      "perspective",
      "exponential",
    ] as const;
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 3", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  it("keeps batch 3 append-only at project ids 37..42", () => {
    expect(VARIATION_TYPES.slice(37, 43)).toEqual([
      "noise",
      "super_shape",
      "fan",
      "power",
      "bent",
      "cross",
    ]);
  });

  it("matches flam3 var31 noise: angle drawn first, radius second, two draws", () => {
    const rng = scripted([0.3, 0.6]);
    const [x, y, z] = warp("noise", 0.8, -0.5, 0.2, rng);
    const a = 0.3 * 2 * Math.PI;
    expect(rng.draws()).toBe(2);
    expect(x).toBe(0.8 * 0.6 * Math.cos(a));
    expect(y).toBe(-0.5 * 0.6 * Math.sin(a));
    expect(z).toBe(0.2);
  });

  it("matches flam3 var14 bent on the non-negative branch (pass-through)", () => {
    expect(warp("bent", 0.7, 0.4, 0.1)).toEqual([0.7, 0.4, 0.1]);
  });

  it("matches flam3 var14 bent on the negative branches: x doubles, y halves", () => {
    expect(warp("bent", -0.7, -0.4, 0.1)).toEqual([-1.4, -0.2, 0.1]);
  });

  it("matches flam3 var19 power for positive x (sina > 0)", () => {
    const r = 0.5;
    const sina = 0.3 / r;
    const rr = Math.pow(r, sina);
    expect(warp("power", 0.3, 0.4, 0.2)).toEqual([
      rr * (0.4 / r),
      rr * sina,
      0.2,
    ]);
  });

  it("matches flam3 var19 power for negative x (sina < 0, r^sina grows)", () => {
    const r = 0.5;
    const sina = -0.3 / r;
    const rr = Math.pow(r, sina);
    expect(rr).toBeGreaterThan(1);
    expect(warp("power", -0.3, 0.4, 0.2)).toEqual([
      rr * (0.4 / r),
      rr * sina,
      0.2,
    ]);
  });

  it("extends power to planar zero at the origin, where flam3 is NaN", () => {
    expect(warp("power", 0, 0, -0.3)).toEqual([0, 0, -0.3]);
  });

  it("matches flam3 var48 cross, finite on the diagonal by flam3's EPS", () => {
    const s = 0.3 * 0.3 - 0.4 * 0.4;
    const r = Math.sqrt(1 / (s * s + 1e-10));
    expect(warp("cross", 0.3, 0.4, 0.5)).toEqual([0.3 * r, 0.4 * r, 0.5]);
    expect(warp("cross", 0.5, 0.5, 0)).toEqual([0.5 * 1e5, 0.5 * 1e5, 0]);
  });

  it("binds fan to the live pre-affine translation, flam3's swapped atan2(x, y)", () => {
    const c20 = 0.5;
    const c21 = 0.3;
    const blend = composeVariations([{ type: "fan", weight: 1 }], {
      ...NO_PRE_AFFINE_COUPLING,
      c20,
      c21,
    })!;
    const dx = Math.PI * (c20 * c20 + 1e-10);
    // atan2(x, y) = 0.2 ⇒ fmod(0.5, dx) > dx/2 ⇒ the angle steps back.
    const x = Math.sin(0.2);
    const y = Math.cos(0.2);
    const a = Math.atan2(x, y) - dx / 2;
    const [ox, oy, oz] = blend(x, y, 0.4, Math.random);
    expect(ox).toBe(Math.hypot(x, y) * Math.cos(a));
    expect(oy).toBe(Math.hypot(x, y) * Math.sin(a));
    expect(oz).toBe(0.4);
  });

  it("keeps C's fmod sign in fan: a negative dividend never wraps positive", () => {
    const c20 = 0.5;
    const c21 = 0.3;
    const blend = composeVariations([{ type: "fan", weight: 1 }], {
      ...NO_PRE_AFFINE_COUPLING,
      c20,
      c21,
    })!;
    const dx = Math.PI * (c20 * c20 + 1e-10);
    // a + dy ≈ -1.07: C's fmod is ≈ -0.29 (≤ dx/2, step forward); a
    // floored modulo would read ≈ 0.50 (> dx/2) and step back.
    const a = Math.atan2(-1, 0.2) + dx / 2;
    const [ox, oy] = blend(-1, 0.2, 0, Math.random);
    expect(ox).toBe(Math.hypot(-1, 0.2) * Math.cos(a));
    expect(oy).toBe(Math.hypot(-1, 0.2) * Math.sin(a));
  });

  it("reads fan's coupling off a composed affine's translation", () => {
    const affine = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0.5, 0.3, 0.9] };
    const viaAffine = composeVariations(
      [{ type: "fan", weight: 1 }],
      preAffineCoupling(affine),
    )!;
    const viaCoupling = composeVariations([{ type: "fan", weight: 1 }], {
      ...NO_PRE_AFFINE_COUPLING,
      c20: 0.5,
      c21: 0.3,
    })!;
    expect(viaAffine(-1, 0.2, 0, Math.random)).toEqual(
      viaCoupling(-1, 0.2, 0, Math.random),
    );
  });

  it("defaults super_shape to flam3's initializer and runs its precalc", () => {
    expect(resolveSuperShapeParams({ type: "super_shape", weight: 1 })).toEqual(
      { rnd: 0, m: 0, n1: 1, n2: 1, n3: 1, holes: 0, pm4: 0, pneg1N1: -1 },
    );
    const p = resolveSuperShapeParams({
      type: "super_shape",
      weight: 1,
      superShapeM: 5,
      superShapeN1: 2,
      superShapeN2: NaN,
    });
    expect(p.pm4).toBe(1.25);
    expect(p.pneg1N1).toBe(-0.5);
    expect(p.n2).toBe(1);
  });

  it("clamps super_shape's rnd to [0, 1] as flam3's parser does", () => {
    const at = (superShapeRnd: number) =>
      resolveSuperShapeParams({ type: "super_shape", weight: 1, superShapeRnd })
        .rnd;
    expect(at(-0.4)).toBe(0);
    expect(at(1.7)).toBe(1);
    expect(at(0.25)).toBe(0.25);
  });

  it("matches flam3 var50 super_shape at authored parameters, one draw", () => {
    const v: Variation = {
      type: "super_shape",
      weight: 1,
      superShapeRnd: 0.3,
      superShapeM: 5,
      superShapeN1: 2,
      superShapeN2: 0.3,
      superShapeN3: 0.7,
      superShapeHoles: 0.1,
    };
    const rng = scripted([0.65]);
    const [ox, oy, oz] = composeVariations([v])!(0.3, -0.4, 0.2, rng);
    expect(rng.draws()).toBe(1);
    const r = 0.5;
    const theta = 1.25 * Math.atan2(-0.4, 0.3) + Math.PI / 4;
    const t1 = Math.pow(Math.abs(Math.cos(theta)), 0.3);
    const t2 = Math.pow(Math.abs(Math.sin(theta)), 0.7);
    const k = ((0.3 * 0.65 + 0.7 * r - 0.1) * Math.pow(t1 + t2, -0.5)) / r;
    expect(ox).toBe(k * 0.3);
    expect(oy).toBe(k * -0.4);
    expect(oz).toBe(0.2);
  });

  it("draws once for super_shape even at rnd 0 and at the origin, which is planar zero", () => {
    const rng = scripted([0.5]);
    expect(warp("super_shape", 0, 0, 0.7, rng)).toEqual([0, 0, 0.7]);
    warp("super_shape", 0.3, 0.4, 0, rng);
    expect(rng.draws()).toBe(2);
  });

  it("scales by (2·cos² π/4)^-1 at super_shape's defaults", () => {
    const [x, y] = warp("super_shape", 0.3, 0.4, 0);
    const k = 1 / (2 * Math.cos(Math.PI / 4));
    expect(x).toBeCloseTo(0.3 * k, 14);
    expect(y).toBeCloseTo(0.4 * k, 14);
  });

  it("names every batch-3 type as an exact flam3 warp", () => {
    const types = [
      "noise",
      "super_shape",
      "fan",
      "power",
      "bent",
      "cross",
    ] as const;
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 5", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  it("keeps batch 5 append-only at project ids 43..49", () => {
    expect(VARIATION_TYPES.slice(43, 50)).toEqual([
      "cosine",
      "popcorn",
      "parabola",
      "waves2",
      "disc2",
      "secant2",
      "arch",
    ]);
  });

  it("matches flam3 var20 cosine", () => {
    const a = 0.3 * Math.PI;
    expect(warp("cosine", 0.3, -0.7, 0.2)).toEqual([
      Math.cos(a) * Math.cosh(-0.7),
      -Math.sin(a) * Math.sinh(-0.7),
      0.2,
    ]);
  });

  it("binds popcorn to the live pre-affine translation", () => {
    const blend = composeVariations([{ type: "popcorn", weight: 1 }], {
      ...NO_PRE_AFFINE_COUPLING,
      c20: 0.4,
      c21: -0.25,
    })!;
    expect(blend(0.3, -0.2, 0.5, Math.random)).toEqual([
      0.3 + 0.4 * Math.sin(Math.tan(3 * -0.2)),
      -0.2 + -0.25 * Math.sin(Math.tan(3 * 0.3)),
      0.5,
    ]);
  });

  it("is the identity for popcorn at a zero translation", () => {
    expect(warp("popcorn", 0.3, -0.2, 0.5)).toEqual([0.3, -0.2, 0.5]);
  });

  it("matches flam3 var53 parabola: height's draw first, two draws", () => {
    const rng = scripted([0.25, 0.75]);
    const blend = composeVariations([
      { type: "parabola", weight: 1, parabolaHeight: 1.2, parabolaWidth: 0.7 },
    ])!;
    const [ox, oy, oz] = blend(0.3, 0.4, 0.1, rng);
    const r = 0.5;
    expect(rng.draws()).toBe(2);
    expect(ox).toBe(1.2 * Math.sin(r) * Math.sin(r) * 0.25);
    expect(oy).toBe(0.7 * Math.cos(r) * 0.75);
    expect(oz).toBe(0.1);
  });

  it("is the zero map for parabola at flam3's default amplitudes", () => {
    const [x, y] = warp("parabola", 0.3, 0.4, 0);
    expect(Math.abs(x)).toBe(0);
    expect(Math.abs(y)).toBe(0);
  });

  it("matches flam3 var81 waves2 at the brood genome's parameters", () => {
    const blend = composeVariations([
      {
        type: "waves2",
        weight: 1,
        waves2ScaleX: 0.066,
        waves2ScaleY: 0.02,
        waves2FreqX: -2,
        waves2FreqY: 20,
      },
    ])!;
    expect(blend(0.3, -0.4, 0.2, Math.random)).toEqual([
      0.3 + 0.066 * Math.sin(-0.4 * -2),
      -0.4 + 0.02 * Math.sin(0.3 * 20),
      0.2,
    ]);
  });

  it("is the identity for waves2 at flam3's all-zero defaults", () => {
    expect(warp("waves2", 0.3, -0.4, 0.2)).toEqual([0.3, -0.4, 0.2]);
  });

  it("runs flam3's disc2 precalc inside ±2π", () => {
    const p = resolveDisc2Params({
      type: "disc2",
      weight: 1,
      disc2Rot: 0.9,
      disc2Twist: 0.4,
    });
    expect(p).toEqual({
      rot: 0.9,
      twist: 0.4,
      timespi: 0.9 * Math.PI,
      sinadd: Math.sin(0.4),
      cosadd: Math.cos(0.4) - 1,
    });
  });

  it("scales disc2's precalc by 1 + twist ∓ 2π past ±2π", () => {
    const up = resolveDisc2Params({ type: "disc2", weight: 1, disc2Twist: 7 });
    const ku = 1 + 7 - 2 * Math.PI;
    expect(up.sinadd).toBe(Math.sin(7) * ku);
    expect(up.cosadd).toBe((Math.cos(7) - 1) * ku);
    const down = resolveDisc2Params({
      type: "disc2",
      weight: 1,
      disc2Twist: -7,
    });
    const kd = 1 - 7 + 2 * Math.PI;
    expect(down.sinadd).toBe(Math.sin(-7) * kd);
    expect(down.cosadd).toBe((Math.cos(-7) - 1) * kd);
  });

  it("matches flam3 var49 disc2 with flam3's swapped atan2(x, y)", () => {
    const v: Variation = {
      type: "disc2",
      weight: 1,
      disc2Rot: 0.9,
      disc2Twist: 0.4,
    };
    const p = resolveDisc2Params(v);
    const t = p.timespi * (0.3 + -0.4);
    const r = Math.atan2(0.3, -0.4) / Math.PI;
    expect(composeVariations([v])!(0.3, -0.4, 0.6, Math.random)).toEqual([
      (Math.sin(t) + p.cosadd) * r,
      (Math.cos(t) + p.sinadd) * r,
      0.6,
    ]);
  });

  it("puts secant2's weight inside the cosine (cos > 0 branch: 1/cos - 1)", () => {
    const weight = 0.5;
    const r = 0.5;
    const cr = Math.cos(weight * r);
    expect(cr).toBeGreaterThan(0);
    const blend = composeVariations([{ type: "secant2", weight }])!;
    expect(blend(0.3, 0.4, 0.2, Math.random)).toEqual([
      weight * 0.3,
      weight * (1 / cr - 1),
      weight * 0.2,
    ]);
  });

  it("takes secant2's cos < 0 branch as 1/cos + 1", () => {
    const weight = 2;
    const r = 1;
    const cr = Math.cos(weight * r);
    expect(cr).toBeLessThan(0);
    const blend = composeVariations([{ type: "secant2", weight }])!;
    const [ox, oy] = blend(0.6, 0.8, 0, Math.random);
    expect(ox).toBe(weight * 0.6);
    expect(oy).toBe(weight * (1 / cr + 1));
  });

  it("scales arch's one draw by its weight and ignores the input point", () => {
    const weight = 0.4;
    const rng = scripted([0.3]);
    const blend = composeVariations([{ type: "arch", weight }])!;
    const [ox, oy, oz] = blend(5, -7, 0.5, rng);
    const a = 0.3 * weight * Math.PI;
    expect(rng.draws()).toBe(1);
    expect(ox).toBe(weight * Math.sin(a));
    expect(oy).toBe(weight * ((Math.sin(a) * Math.sin(a)) / Math.cos(a)));
    expect(oz).toBe(weight * 0.5);
  });

  it("names every batch-5 type as an exact flam3 warp", () => {
    const types = [
      "cosine",
      "popcorn",
      "parabola",
      "waves2",
      "disc2",
      "secant2",
      "arch",
    ] as const;
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 4", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  it("keeps batch 4 append-only at project ids 50..55, after batch 5", () => {
    expect(VARIATION_TYPES.slice(50, 56)).toEqual([
      "flower",
      "blob",
      "pre_blur",
      "ngon",
      "fan2",
      "pie",
    ]);
  });

  it("jitters the point every summed term reads by pre_blur's five draws", () => {
    const rng = scripted([0.9, 0.8, 0.7, 0.9, 0.25]);
    const blend = composeVariations([
      { type: "pre_blur", weight: 0.5 },
      { type: "linear", weight: 1 },
    ])!;
    const [ox, oy, oz] = blend(0.3, -0.2, 0.4, rng);
    const g = 0.5 * (0.9 + 0.8 + 0.7 + 0.9 - 2);
    const a = 0.25 * 2 * Math.PI;
    expect(rng.draws()).toBe(5);
    expect(ox).toBe(0.3 + g * Math.cos(a));
    expect(oy).toBe(-0.2 + g * Math.sin(a));
    expect(oz).toBe(0.4);
  });

  it("applies pre_blur before the other variations wherever it is listed", () => {
    const values = [0.9, 0.8, 0.7, 0.9, 0.25, 0.6, 0.3];
    const first = composeVariations([
      { type: "pre_blur", weight: 0.5 },
      { type: "blur", weight: 1 },
    ])!(0.3, -0.2, 0, scripted(values));
    const last = composeVariations([
      { type: "blur", weight: 1 },
      { type: "pre_blur", weight: 0.5 },
    ])!(0.3, -0.2, 0, scripted(values));
    expect([...last]).toEqual([...first]);
  });

  it("maps an xform carrying only pre_blur to the origin, as flam3's empty sum does", () => {
    const blend = composeVariations([{ type: "pre_blur", weight: 2 }])!;
    expect([...blend(0.3, -0.2, 0.4, Math.random)]).toEqual([0, 0, 0]);
  });

  it("adds repeated pre_blur entries into one stage weight", () => {
    const values = [0.9, 0.8, 0.7, 0.9, 0.25];
    const split = composeVariations([
      { type: "pre_blur", weight: 0.2 },
      { type: "pre_blur", weight: 0.3 },
      { type: "linear", weight: 1 },
    ])!(0.3, -0.2, 0, scripted(values));
    const whole = composeVariations([
      { type: "pre_blur", weight: 0.5 },
      { type: "linear", weight: 1 },
    ])!(0.3, -0.2, 0, scripted(values));
    expect([...split]).toEqual([...whole]);
  });

  it("matches flam3 var51 flower at authored parameters, one draw", () => {
    const rng = scripted([0.7]);
    const blend = composeVariations([
      { type: "flower", weight: 1, flowerPetals: 3, flowerHoles: 0.2 },
    ])!;
    const [ox, oy] = blend(0.3, 0.4, 0, rng);
    const k = ((0.7 - 0.2) * Math.cos(3 * Math.atan2(0.4, 0.3))) / 0.5;
    expect(rng.draws()).toBe(1);
    expect(ox).toBe(k * 0.3);
    expect(oy).toBe(k * 0.4);
  });

  it("extends flower to planar zero at the origin, still drawing once", () => {
    const rng = scripted([0.7]);
    expect(warp("flower", 0, 0, 0.3, rng)).toEqual([0, 0, 0.3]);
    expect(rng.draws()).toBe(1);
  });

  it("matches flam3 var23 blob with flam3's swapped atan2(x, y)", () => {
    // An odd wave count: at an even one the swap is invisible
    // (sin(n·(π/2 - a)) = ±sin(n·a)), so it would not pin the swap.
    const blend = composeVariations([
      { type: "blob", weight: 1, blobLow: 0.3, blobHigh: 1.1, blobWaves: 5 },
    ])!;
    const r = 0.5;
    const swapped = 0.5 + 0.5 * Math.sin(5 * Math.atan2(0.4, 0.3));
    const R =
      r * (0.3 + 0.8 * (0.5 + 0.5 * Math.sin(5 * Math.atan2(0.3, 0.4))));
    expect(R).not.toBeCloseTo(r * (0.3 + 0.8 * swapped), 3);
    expect(blend(0.3, 0.4, 0.2, Math.random)).toEqual([
      (0.3 / r) * R,
      (0.4 / r) * R,
      0.2,
    ]);
  });

  it("extends blob to planar zero at the origin", () => {
    expect(warp("blob", 0, 0, 0.2)).toEqual([0, 0, 0.2]);
  });

  it("defaults ngon and pie to flam3's initializer", () => {
    expect(resolveNgonParams({ type: "ngon", weight: 1 })).toEqual({
      sides: 5,
      power: 3,
      corners: 2,
      circle: 1,
    });
    expect(resolvePieParams({ type: "pie", weight: 1 })).toEqual({
      slices: 6,
      rotation: 0,
      thickness: 0.5,
    });
  });

  /** flam3 var38 restated for the two fold branches below. */
  function ngonOracle(x: number, y: number) {
    const b = (2 * Math.PI) / 5;
    const theta = Math.atan2(y, x);
    let phi = theta - b * Math.floor(theta / b);
    if (phi > b / 2) phi -= b;
    const amp =
      (2 * (1 / (Math.cos(phi) + 1e-10) - 1) + 1) /
      (Math.pow(x * x + y * y, 1.5) + 1e-10);
    return { phi, out: [x * amp, y * amp] };
  }

  it("matches flam3 var38 ngon where φ stays in [0, b/2]", () => {
    const o = ngonOracle(0.5, 0.1);
    expect(o.phi).toBeGreaterThanOrEqual(0);
    const [x, y] = warp("ngon", 0.5, 0.1, 0);
    expect([x, y]).toEqual(o.out);
  });

  it("matches flam3 var38 ngon where φ folds below zero (φ > b/2)", () => {
    // θ = 60° with b = 72°: φ = 60° > 36° folds to -12°.
    const o = ngonOracle(0.25, 0.433);
    expect(o.phi).toBeLessThan(0);
    const [x, y] = warp("ngon", 0.25, 0.433, 0);
    expect([x, y]).toEqual(o.out);
  });

  it("matches flam3 var25 fan2 at authored parameters, sine first", () => {
    const blend = composeVariations([
      { type: "fan2", weight: 1, fan2X: 0.5, fan2Y: 0.3 },
    ])!;
    const dx = Math.PI * (0.25 + 1e-10);
    let a = Math.atan2(0.3, 0.4);
    const t = a + 0.3 - dx * Math.trunc((a + 0.3) / dx);
    a = t > dx / 2 ? a - dx / 2 : a + dx / 2;
    expect(blend(0.3, 0.4, 0.1, Math.random)).toEqual([
      0.5 * Math.sin(a),
      0.5 * Math.cos(a),
      0.1,
    ]);
  });

  it("keeps fan2's x86 int-cast overflow at the default x = 0", () => {
    // dx = π·1e-10: (a + 0)/dx overflows int32 once |a| > ~0.67, so t =
    // a - dx·INT_MIN = a + 0.67… > dx/2 and the angle steps back.
    const dx = Math.PI * 1e-10;
    const a0 = Math.atan2(0.6, 0.3);
    expect(Math.abs(a0 / dx)).toBeGreaterThan(2147483648);
    const a = a0 - dx / 2;
    const r = Math.hypot(0.6, 0.3);
    expect(warp("fan2", 0.6, 0.3, 0)).toEqual([
      r * Math.sin(a),
      r * Math.cos(a),
      0,
    ]);
  });

  it("matches flam3 var37 pie: slice, thickness, radius — three draws", () => {
    const rng = scripted([0.95, 0.4, 0.6]);
    const blend = composeVariations([
      { type: "pie", weight: 1, pieRotation: 0.3 },
    ])!;
    const [ox, oy, oz] = blend(5, -7, 0.2, rng);
    const sl = Math.trunc(0.95 * 6 + 0.5);
    const a = 0.3 + (2 * Math.PI * (sl + 0.4 * 0.5)) / 6;
    expect(rng.draws()).toBe(3);
    expect(ox).toBe(0.6 * Math.cos(a));
    expect(oy).toBe(0.6 * Math.sin(a));
    expect(oz).toBe(0.2);
  });

  it("names every batch-4 type as an exact flam3 warp", () => {
    const types = [
      "flower",
      "blob",
      "pre_blur",
      "ngon",
      "fan2",
      "pie",
    ] as const;
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 6", () => {
  /** An Rng that replays `values` in order and counts its draws. */
  function scripted(values: number[]): Rng & { draws: () => number } {
    let i = 0;
    const rng = (() => values[i++ % values.length]) as Rng & {
      draws: () => number;
    };
    rng.draws = () => i;
    return rng;
  }

  /** flam3's own accumulation for one variation of weight `w`: the blend
   * result of a one-entry list. */
  function one(v: Variation, x: number, y: number, rng: Rng = Math.random) {
    const [ox, oy, oz] = composeVariations([v])!(x, y, 0.25, rng);
    return [ox, oy, oz];
  }

  it("keeps batch 6 append-only at project ids 56..63, after batch 4", () => {
    expect(VARIATION_TYPES.slice(56, 64)).toEqual([
      "rays",
      "tangent",
      "blade",
      "conic",
      "split",
      "twintrian",
      "bent2",
      "wedge_sph",
    ]);
  });

  it("matches flam3 var44 rays with its weight inside the angle and the radius, one draw", () => {
    const w = 0.7;
    const rng = scripted([0.3]);
    const [ox, oy, oz] = one({ type: "rays", weight: w }, 0.4, -0.6, rng);
    const ang = w * 0.3 * Math.PI;
    const r = w / (0.16 + 0.36 + 1e-10);
    const tanr = w * Math.tan(ang) * r;
    expect(rng.draws()).toBe(1);
    expect(ox).toBeCloseTo(tanr * Math.cos(0.4), 12);
    expect(oy).toBeCloseTo(tanr * Math.sin(-0.6), 12);
    expect(oz).toBe(0.25 * w);
  });

  it("matches flam3 var42 tangent", () => {
    const [ox, oy] = one({ type: "tangent", weight: 0.5 }, 0.4, -0.6);
    expect(ox).toBe(0.5 * (Math.sin(0.4) / Math.cos(-0.6)));
    expect(oy).toBe(0.5 * Math.tan(-0.6));
  });

  it("matches flam3 var45 blade, both outputs reading x, one draw", () => {
    const w = 0.8;
    const rng = scripted([0.6]);
    const [ox, oy] = one({ type: "blade", weight: w }, 0.4, -0.6, rng);
    const r = 0.6 * w * Math.hypot(0.4, -0.6);
    expect(rng.draws()).toBe(1);
    expect(ox).toBe(w * (0.4 * (Math.cos(r) + Math.sin(r))));
    expect(oy).toBe(w * (0.4 * (Math.cos(r) - Math.sin(r))));
  });

  it("matches flam3 var47 twintrian, one draw", () => {
    const w = 0.9;
    const rng = scripted([0.45]);
    const [ox, oy] = one({ type: "twintrian", weight: w }, 0.4, -0.6, rng);
    const r = 0.45 * w * Math.hypot(0.4, -0.6);
    const diff = Math.log10(Math.sin(r) ** 2) + Math.cos(r);
    expect(rng.draws()).toBe(1);
    expect(ox).toBe(w * (0.4 * diff));
    expect(oy).toBe(w * (0.4 * (diff - Math.sin(r) * Math.PI)));
  });

  it("keeps flam3's twintrian badvalue: a zero sine reads diff = -30", () => {
    // U = 0 makes r = 0 and log10(0) = -∞, which flam3 replaces by -30.
    const [ox, oy] = one({ type: "twintrian", weight: 1 }, 0.4, -0.6, () => 0);
    expect(ox).toBe(0.4 * -30);
    expect(oy).toBe(0.4 * -30);
  });

  it("matches flam3 var52 conic at authored parameters, one draw", () => {
    const rng = scripted([0.7]);
    const [ox, oy] = one(
      { type: "conic", weight: 0.5, conicEccentricity: 0.6, conicHoles: 0.2 },
      0.3,
      0.4,
      rng,
    );
    const ct = 0.3 / 0.5;
    const r = (0.5 * (0.7 - 0.2) * 0.6) / (1 + 0.6 * ct) / 0.5;
    expect(rng.draws()).toBe(1);
    expect(ox).toBeCloseTo(r * 0.3, 14);
    expect(oy).toBeCloseTo(r * 0.4, 14);
  });

  it("extends conic to planar zero at the origin, still drawing once", () => {
    const rng = scripted([0.7]);
    expect(
      one({ type: "conic", weight: 1, conicEccentricity: 0.6 }, 0, 0, rng),
    ).toEqual([0, 0, 0.25]);
    expect(rng.draws()).toBe(1);
  });

  it("keeps conic's flam3 default as the zero map", () => {
    expect(warp("conic", 0.3, 0.4, 0.2)).toEqual([0, 0, 0.2]);
  });

  it("matches flam3 var74 split: x's sign off y's band, y's off x's", () => {
    const v: Variation = {
      type: "split",
      weight: 1,
      splitXSize: 0.8,
      splitYSize: 1.5,
    };
    // cos(0.9·0.8·π) < 0 flips y; cos(0.2·1.5·π) > 0 keeps x.
    expect(Math.cos(0.9 * 0.8 * Math.PI)).toBeLessThan(0);
    expect(Math.cos(0.2 * 1.5 * Math.PI)).toBeGreaterThan(0);
    expect(one(v, 0.9, 0.2)).toEqual([0.9, -0.2, 0.25]);
    // cos(0.4·1.5·π) < 0 flips x; cos(0.1·0.8·π) > 0 keeps y.
    expect(one(v, 0.1, 0.4)).toEqual([-0.1, 0.4, 0.25]);
  });

  it("keeps split's and bent2's flam3 defaults as the identity", () => {
    expect(warp("split", -0.7, 0.3, 0.2)).toEqual([-0.7, 0.3, 0.2]);
    expect(warp("bent2", -0.7, -0.3, 0.2)).toEqual([-0.7, -0.3, 0.2]);
  });

  it("matches flam3 var54 bent2: only the negative halves scale", () => {
    const v: Variation = { type: "bent2", weight: 1, bent2X: 2, bent2Y: -0.5 };
    expect(one(v, -0.4, 0.6)).toEqual([-0.8, 0.6, 0.25]);
    expect(one(v, 0.4, -0.6)).toEqual([0.4, 0.3, 0.25]);
  });

  it("defaults wedge_sph to flam3's initializer", () => {
    expect(resolveWedgeSphParams({ type: "wedge_sph", weight: 1 })).toEqual({
      angle: 0,
      hole: 0,
      count: 1,
      swirl: 0,
    });
  });

  it("matches flam3 var79 wedge_sph at authored parameters", () => {
    const [ox, oy] = one(
      {
        type: "wedge_sph",
        weight: 0.5,
        wedgeSphAngle: 0.7,
        wedgeSphHole: 0.1,
        wedgeSphCount: 3,
        wedgeSphSwirl: 0.2,
      },
      -0.3,
      0.4,
    );
    let r = 1 / (0.5 + 1e-10);
    let a = Math.atan2(0.4, -0.3) + 0.2 * r;
    const c = Math.floor((3 * a + Math.PI) * (1 / Math.PI) * 0.5);
    const comp = 1 - 0.7 * 3 * (1 / Math.PI) * 0.5;
    a = a * comp + c * 0.7;
    r = 0.5 * (r + 0.1);
    expect(c).not.toBe(0);
    expect(ox).toBeCloseTo(r * Math.cos(a), 12);
    expect(oy).toBeCloseTo(r * Math.sin(a), 12);
  });

  it("keeps wedge_sph finite at the origin through flam3's EPS", () => {
    const [x, y] = warp("wedge_sph", 0, 0, 0);
    expect(x).toBe(1e10);
    expect(y).toBe(0);
  });

  it("names every batch-6 type as an exact flam3 warp", () => {
    const types = [
      "rays",
      "tangent",
      "blade",
      "conic",
      "split",
      "twintrian",
      "bent2",
      "wedge_sph",
    ] as const;
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 7, the complex-function family", () => {
  /** An independent complex oracle: every function built from exp and log
   * of a complex number, never from flam3's real/imaginary expansions. */
  type C = [number, number];
  const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
  const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
  const mul = (a: C, b: C): C => [
    a[0] * b[0] - a[1] * b[1],
    a[0] * b[1] + a[1] * b[0],
  ];
  const div = (a: C, b: C): C => {
    const d = b[0] * b[0] + b[1] * b[1];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  };
  const cexp = (a: C): C => [
    Math.exp(a[0]) * Math.cos(a[1]),
    Math.exp(a[0]) * Math.sin(a[1]),
  ];
  const I: C = [0, 1];
  const ONE: C = [1, 0];
  const half = (a: C): C => [a[0] / 2, a[1] / 2];
  const neg = (a: C): C => [-a[0], -a[1]];
  const csinh = (a: C) => half(sub(cexp(a), cexp(neg(a))));
  const ccosh = (a: C) => half(add(cexp(a), cexp(neg(a))));
  const csin = (a: C) =>
    div(sub(cexp(mul(I, a)), cexp(neg(mul(I, a)))), [0, 2]);
  const ccos = (a: C) => half(add(cexp(mul(I, a)), cexp(neg(mul(I, a)))));
  const ORACLE: Record<string, (a: C) => C> = {
    exp: cexp,
    log: (a) => [Math.log(Math.hypot(a[0], a[1])), Math.atan2(a[1], a[0])],
    sin: csin,
    cos: ccos,
    tan: (a) => div(csin(a), ccos(a)),
    sec: (a) => div(ONE, ccos(a)),
    csc: (a) => div(ONE, csin(a)),
    cot: (a) => div(ccos(a), csin(a)),
    sinh: csinh,
    cosh: ccosh,
    tanh: (a) => div(csinh(a), ccosh(a)),
    sech: (a) => div(ONE, ccosh(a)),
    csch: (a) => div(ONE, csinh(a)),
    // flam3's quirk, kept: var95 writes +sin 2y where coth has −sin 2y, so
    // it computes coth of the CONJUGATE, coth(x − iy).
    coth: (a) => div(ccosh([a[0], -a[1]]), csinh([a[0], -a[1]])),
  };

  it("keeps batch 7 append-only at project ids 64..77 in flam3's own order", () => {
    expect(VARIATION_TYPES.slice(64, 78)).toEqual([
      "exp",
      "log",
      "sin",
      "cos",
      "tan",
      "sec",
      "csc",
      "cot",
      "sinh",
      "cosh",
      "tanh",
      "sech",
      "csch",
      "coth",
    ]);
  });

  it("maps x + iy through each named complex function, weighted, z carried", () => {
    const w = 0.7;
    for (const type of VARIATION_TYPES.slice(64, 78)) {
      for (const [x, y] of [
        [0.4, -0.6],
        [-1.3, 0.9],
        [2.1, 0.35],
      ] as const) {
        const [ox, oy, oz] = composeVariations([{ type, weight: w }])!(
          x,
          y,
          0.25,
          Math.random,
        );
        const [ex, ey] = ORACLE[type]([x, y]);
        expect(ox, `${type} re at ${x},${y}`).toBeCloseTo(w * ex, 10);
        expect(oy, `${type} im at ${x},${y}`).toBeCloseTo(w * ey, 10);
        expect(oz).toBe(w * 0.25);
      }
    }
  });

  it("draws nothing from the rng", () => {
    let draws = 0;
    const rng: Rng = () => {
      draws++;
      return 0.5;
    };
    for (const type of VARIATION_TYPES.slice(64, 78))
      warp(type, 0.3, 0.2, 0, rng);
    expect(draws).toBe(0);
  });

  it("takes planar zero at every exact pole flam3 renders non-finite", () => {
    const poles: [Variation["type"], number, number][] = [
      ["log", 0, 0],
      ["tan", Math.PI / 2, 0],
      ["sec", Math.PI / 2, 0],
      ["csc", 0, 0],
      ["cot", 0, 0],
      ["tanh", 0, Math.PI / 2],
      ["sech", 0, Math.PI / 2],
      ["csch", 0, 0],
      ["coth", 0, 0],
    ];
    for (const [type, x, y] of poles) {
      expect(warp(type, x, y, 0.5), type).toEqual([0, 0, 0.5]);
    }
  });

  it("stays finite just beside a pole, where the escape check owns the orbit", () => {
    const [x, y] = warp("cot", 1e-3, 0, 0);
    expect(x).toBeCloseTo(1000, 3);
    expect(y).toBeCloseTo(0, 12);
  });

  it("names every batch-7 type as an exact flam3 warp", () => {
    const types = VARIATION_TYPES.slice(64, 78);
    expect(
      activeExactFlam3VariationTypes(
        types.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual(types);
  });
});

describe("flam3 batch 8, the parameterless geometric warps", () => {
  const BATCH8 = [
    "square",
    "boarders",
    "butterfly",
    "edisc",
    "elliptic",
    "foci",
    "loonie",
    "polar2",
    "scry",
  ] as const;

  /** C's rint, restated independently of rintHalfEven: floor, then the
   * tie to the even neighbour. */
  const cRint = (t: number) => {
    const f = Math.floor(t);
    const d = t - f;
    if (d < 0.5) return f;
    if (d > 0.5) return f + 1;
    return f % 2 === 0 ? f : f + 1;
  };

  /** flam3 3.1.1 variations.c transcribed literally: each returns what the
   * C adds to (p0, p1) at weight w, the weight where flam3 puts it. */
  const FLAM3: Record<
    (typeof BATCH8)[number],
    (x: number, y: number, w: number, rng: Rng) => [number, number]
  > = {
    square: (_x, _y, w, rng) => {
      const p0 = w * (rng() - 0.5);
      return [p0, w * (rng() - 0.5)];
    },
    boarders: (tx, ty, w, rng) => {
      const roundX = cRint(tx);
      const roundY = cRint(ty);
      const offsetX = tx - roundX;
      const offsetY = ty - roundY;
      if (rng() >= 0.75) {
        return [w * (offsetX * 0.5 + roundX), w * (offsetY * 0.5 + roundY)];
      }
      if (Math.abs(offsetX) >= Math.abs(offsetY)) {
        if (offsetX >= 0.0) {
          return [
            w * (offsetX * 0.5 + roundX + 0.25),
            w * (offsetY * 0.5 + roundY + (0.25 * offsetY) / offsetX),
          ];
        }
        return [
          w * (offsetX * 0.5 + roundX - 0.25),
          w * (offsetY * 0.5 + roundY - (0.25 * offsetY) / offsetX),
        ];
      }
      if (offsetY >= 0.0) {
        return [
          w * (offsetX * 0.5 + roundX + (offsetX / offsetY) * 0.25),
          w * (offsetY * 0.5 + roundY + 0.25),
        ];
      }
      return [
        w * (offsetX * 0.5 + roundX - (offsetX / offsetY) * 0.25),
        w * (offsetY * 0.5 + roundY - 0.25),
      ];
    },
    butterfly: (tx, ty, w) => {
      // flam3's 1.3029400317411197908970256609023, the same double.
      const wx = w * 1.3029400317411197;
      const y2 = ty * 2.0;
      const r = wx * Math.sqrt(Math.abs(ty * tx) / (1e-10 + tx * tx + y2 * y2));
      return [r * tx, r * y2];
    },
    edisc: (tx, ty, weight) => {
      const tmp = tx * tx + ty * ty + 1.0;
      const tmp2 = 2.0 * tx;
      const r1 = Math.sqrt(tmp + tmp2);
      const r2 = Math.sqrt(tmp - tmp2);
      const xmax = (r1 + r2) * 0.5;
      const a1 = Math.log(xmax + Math.sqrt(xmax - 1.0));
      const a2 = -Math.acos(tx / xmax);
      const w = weight / 11.57034632;
      let snv = Math.sin(a1);
      const csv = Math.cos(a1);
      if (ty > 0.0) snv = -snv;
      return [w * Math.cosh(a2) * csv, w * Math.sinh(a2) * snv];
    },
    elliptic: (tx, ty, weight) => {
      const tmp = tx * tx + ty * ty + 1.0;
      const x2 = 2.0 * tx;
      const xmax = 0.5 * (Math.sqrt(tmp + x2) + Math.sqrt(tmp - x2));
      const a = tx / xmax;
      let b = 1.0 - a * a;
      let ssx = xmax - 1.0;
      const w = weight / (Math.PI / 2);
      b = b < 0 ? 0 : Math.sqrt(b);
      ssx = ssx < 0 ? 0 : Math.sqrt(ssx);
      const p1 = w * Math.log(xmax + ssx);
      return [w * Math.atan2(a, b), ty > 0 ? p1 : -p1];
    },
    foci: (tx, ty, weight) => {
      const expx = Math.exp(tx) * 0.5;
      const expnx = 0.25 / expx;
      const tmp = weight / (expx + expnx - Math.cos(ty));
      return [tmp * (expx - expnx), tmp * Math.sin(ty)];
    },
    loonie: (tx, ty, weight) => {
      const r2 = tx * tx + ty * ty;
      const w2 = weight * weight;
      if (r2 < w2) {
        const r = weight * Math.sqrt(w2 / r2 - 1.0);
        return [r * tx, r * ty];
      }
      return [weight * tx, weight * ty];
    },
    polar2: (tx, ty, weight) => {
      const p2v = weight / Math.PI;
      return [
        p2v * Math.atan2(tx, ty),
        (p2v / 2.0) * Math.log(tx * tx + ty * ty),
      ];
    },
    scry: (tx, ty, weight) => {
      const t = tx * tx + ty * ty;
      const r = 1.0 / (Math.sqrt(t) * (t + 1.0 / (weight + 1e-10)));
      return [tx * r, ty * r];
    },
  };

  it("keeps batch 8 append-only at project ids 78..86 in flam3's own order", () => {
    expect(VARIATION_TYPES.slice(78, 87)).toEqual([...BATCH8]);
  });

  it("matches flam3's own arithmetic at each weight, z scaled by the weight", () => {
    for (const type of BATCH8) {
      for (const weight of [0.7, 1.3, -0.45]) {
        for (const [x, y] of [
          [0.3, -0.2],
          [-1.3, 0.9],
          [2.1, 0.35],
          [0.05, 0.6],
          [-0.62, -1.7],
        ] as const) {
          const got = composeVariations([{ type, weight }])!(
            x,
            y,
            0.25,
            mulberry32(5),
          );
          const want = FLAM3[type](x, y, weight, mulberry32(5));
          const at = `${type} w=${weight} at ${x},${y}`;
          expect(got[0], at).toBeCloseTo(want[0], 12);
          expect(got[1], at).toBeCloseTo(want[1], 12);
          expect(got[2], at).toBe(weight * 0.25);
        }
      }
    }
  });

  it("rounds C's way: rint sends ties to the even neighbour", () => {
    for (const t of [2.5, 3.5, -2.5, -3.5, 0.5, -0.5, 1.4999, 7.2, -7.7]) {
      // + 0 folds C's -0 (rint(-0.5)) onto the restatement's +0.
      expect(rintHalfEven(t) + 0, String(t)).toBe(cRint(t) + 0);
    }
  });

  it("snaps boarders' half-integer points the way flam3's rint does", () => {
    // rint(2.5) = 2, so the offset is +0.5 and the edge push is +0.25;
    // Math.round would give 3, offset -0.5 and the opposite push.
    const rng: Rng = () => 0;
    expect(warp("boarders", 2.5, 0.1, 0, rng)).toEqual(
      FLAM3.boarders(2.5, 0.1, 1, () => 0).concat(0),
    );
  });

  it("draws twice for square and once for boarders, even off the ¾ branch", () => {
    const counts: Record<string, number> = {};
    for (const type of BATCH8) {
      let draws = 0;
      const rng: Rng = () => {
        draws++;
        return 0.9;
      };
      warp(type, 0.3, 0.2, 0, rng);
      counts[type] = draws;
    }
    expect(counts).toEqual({
      square: 2,
      boarders: 1,
      butterfly: 0,
      edisc: 0,
      elliptic: 0,
      foci: 0,
      loonie: 0,
      polar2: 0,
      scry: 0,
    });
  });

  it("takes planar zero at every exact pole flam3 renders non-finite", () => {
    const poles: [Variation["type"], number, number][] = [
      ["boarders", 0, 0],
      ["boarders", 3, -2],
      ["foci", 0, 0],
      ["foci", 0, 2 * Math.PI],
      ["loonie", 0, 0],
      ["polar2", 0, 0],
      ["scry", 0, 0],
    ];
    for (const [type, x, y] of poles) {
      expect(
        warp(type, x, y, 0.5, () => 0),
        `${type} ${x},${y}`,
      ).toEqual([0, 0, 0.5]);
    }
  });

  it("puts scry's negative-weight pole circle t = -1/w at planar zero", () => {
    // weight -0.25 → the circle x² + y² = 4 (up to flam3's EPS).
    const blend = composeVariations([{ type: "scry", weight: -0.25 }])!;
    const r = Math.sqrt(-1 / (-0.25 + 1e-10));
    expect(blend(r, 0, 1, Math.random)).toEqual([0, 0, -0.25]);
  });

  it("keeps edisc and elliptic finite on the focal segment, where rounding crosses xmax ≥ 1", () => {
    for (let i = -100; i <= 100; i++) {
      const x = i / 100;
      for (const type of ["edisc", "elliptic"] as const) {
        const [ox, oy] = warp(type, x, 0, 0);
        expect(Number.isFinite(ox) && Number.isFinite(oy), `${type} ${x}`).toBe(
          true,
        );
      }
    }
  });

  it("draws foci as the conjugate of coth(z/2), an independent identity", () => {
    for (const [x, y] of [
      [0.4, 1.1],
      [-0.9, -2.3],
      [1.7, 0.2],
    ] as const) {
      // coth(z/2) = (sinh x - i sin y)/(cosh x - cos y).
      const d = Math.cosh(x) - Math.cos(y);
      const [ox, oy] = warp("foci", x, y, 0);
      expect(ox).toBeCloseTo(Math.sinh(x) / d, 12);
      expect(oy).toBeCloseTo(Math.sin(y) / d, 12);
    }
  });

  it("names every batch-8 type as an exact flam3 warp", () => {
    expect(
      activeExactFlam3VariationTypes(
        BATCH8.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual([...BATCH8]);
  });
});

describe("flam3 batch 9, the light-parameter warps", () => {
  const BATCH9 = [
    "cell",
    "escher",
    "modulus",
    "splits",
    "stripes",
    "whorl",
    "flux",
  ] as const;
  type B9 = (typeof BATCH9)[number];
  type P = Record<string, number>;

  /** C's (int) on an x86 double, restated: truncation, INT_MIN outside. */
  const cInt = (q: number) =>
    q < 2147483648 && q >= -2147483648 ? Math.trunc(q) : -2147483648;
  /** C's fmod, restated without JS %: x - trunc(x/y)·y. */
  const cFmod = (x: number, y: number) => x - Math.trunc(x / y) * y;

  /** flam3 3.1.1 variations.c transcribed literally, the weight where
   * flam3 puts it, parameters by flam3's own names. */
  const FLAM3: Record<B9, (x: number, y: number, w: number, p: P) => number[]> =
    {
      cell: (tx, ty, weight, p) => {
        const invCellSize = 1.0 / p.cell_size;
        let x = cInt(Math.floor(tx * invCellSize));
        let y = cInt(Math.floor(ty * invCellSize));
        const dx = tx - x * p.cell_size;
        const dy = ty - y * p.cell_size;
        if (y >= 0) {
          if (x >= 0) {
            y *= 2;
            x *= 2;
          } else {
            y *= 2;
            x = -(2 * x + 1);
          }
        } else {
          if (x >= 0) {
            y = -(2 * y + 1);
            x *= 2;
          } else {
            y = -(2 * y + 1);
            x = -(2 * x + 1);
          }
        }
        return [
          weight * (dx + x * p.cell_size),
          -(weight * (dy + y * p.cell_size)),
        ];
      },
      escher: (tx, ty, weight, p) => {
        const a = Math.atan2(ty, tx);
        const lnr = 0.5 * Math.log(tx * tx + ty * ty);
        const seb = Math.sin(p.escher_beta);
        const ceb = Math.cos(p.escher_beta);
        const vc = 0.5 * (1.0 + ceb);
        const vd = 0.5 * seb;
        const m = weight * Math.exp(vc * lnr - vd * a);
        const n = vc * a + vd * lnr;
        return [m * Math.cos(n), m * Math.sin(n)];
      },
      modulus: (tx, ty, weight, p) => {
        const xr = 2 * p.modulus_x;
        const yr = 2 * p.modulus_y;
        let p0: number;
        let p1: number;
        if (tx > p.modulus_x)
          p0 = weight * (-p.modulus_x + cFmod(tx + p.modulus_x, xr));
        else if (tx < -p.modulus_x)
          p0 = weight * (p.modulus_x - cFmod(p.modulus_x - tx, xr));
        else p0 = weight * tx;
        if (ty > p.modulus_y)
          p1 = weight * (-p.modulus_y + cFmod(ty + p.modulus_y, yr));
        else if (ty < -p.modulus_y)
          p1 = weight * (p.modulus_y - cFmod(p.modulus_y - ty, yr));
        else p1 = weight * ty;
        return [p0, p1];
      },
      splits: (tx, ty, weight, p) => [
        tx >= 0 ? weight * (tx + p.splits_x) : weight * (tx - p.splits_x),
        ty >= 0 ? weight * (ty + p.splits_y) : weight * (ty - p.splits_y),
      ],
      stripes: (tx, ty, weight, p) => {
        const roundx = Math.floor(tx + 0.5);
        const offsetx = tx - roundx;
        return [
          weight * (offsetx * (1.0 - p.stripes_space) + roundx),
          weight * (ty + offsetx * offsetx * p.stripes_warp),
        ];
      },
      whorl: (tx, ty, weight, p) => {
        const r = Math.sqrt(tx * tx + ty * ty);
        const a =
          r < weight
            ? Math.atan2(ty, tx) + p.whorl_inside / (weight - r)
            : Math.atan2(ty, tx) + p.whorl_outside / (weight - r);
        return [weight * r * Math.cos(a), weight * r * Math.sin(a)];
      },
      flux: (tx, ty, weight, p) => {
        const xpw = tx + weight;
        const xmw = tx - weight;
        const avgr =
          weight *
          (2 + p.flux_spread) *
          Math.sqrt(
            Math.sqrt(ty * ty + xpw * xpw) / Math.sqrt(ty * ty + xmw * xmw),
          );
        const avga = (Math.atan2(ty, xmw) - Math.atan2(ty, xpw)) * 0.5;
        return [avgr * Math.cos(avga), avgr * Math.sin(avga)];
      },
    };

  /** Each type at a non-default parameter set: [our fields, flam3's]. */
  const PARAMS: Record<B9, [Partial<Variation>, P]> = {
    cell: [{ cellSize: 0.7 }, { cell_size: 0.7 }],
    escher: [{ escherBeta: 0.9 }, { escher_beta: 0.9 }],
    modulus: [
      { modulusX: 0.6, modulusY: -0.35 },
      { modulus_x: 0.6, modulus_y: -0.35 },
    ],
    splits: [
      { splitsX: 0.4, splitsY: -0.7 },
      { splits_x: 0.4, splits_y: -0.7 },
    ],
    stripes: [
      { stripesSpace: 0.3, stripesWarp: 2.5 },
      { stripes_space: 0.3, stripes_warp: 2.5 },
    ],
    whorl: [
      { whorlInside: 0.4, whorlOutside: 0.8 },
      { whorl_inside: 0.4, whorl_outside: 0.8 },
    ],
    flux: [{ fluxSpread: 0.6 }, { flux_spread: 0.6 }],
  };

  /** flam3's initialize_xforms defaults, by flam3's names. */
  const DEFAULTS: Record<B9, P> = {
    cell: { cell_size: 1 },
    escher: { escher_beta: 0 },
    modulus: { modulus_x: 0, modulus_y: 0 },
    splits: { splits_x: 0, splits_y: 0 },
    stripes: { stripes_space: 0, stripes_warp: 0 },
    whorl: { whorl_inside: 0, whorl_outside: 0 },
    flux: { flux_spread: 0 },
  };

  const POINTS = [
    [0.3, -0.2],
    [-1.3, 0.9],
    [2.1, 0.35],
    [0.05, 0.6],
    [-0.62, -1.7],
  ] as const;

  it("keeps batch 9 append-only at project ids 87..93 in flam3's own order", () => {
    expect(VARIATION_TYPES.slice(87, 94)).toEqual([...BATCH9]);
  });

  it("matches flam3's own arithmetic at authored parameters and each weight", () => {
    for (const type of BATCH9) {
      const [ours, theirs] = PARAMS[type];
      for (const weight of [0.7, 1.3, -0.45]) {
        for (const [x, y] of POINTS) {
          const got = composeVariations([{ type, weight, ...ours }])!(
            x,
            y,
            0.25,
            Math.random,
          );
          const want = FLAM3[type](x, y, weight, theirs);
          const at = `${type} w=${weight} at ${x},${y}`;
          expect(got[0], at).toBeCloseTo(want[0], 12);
          expect(got[1], at).toBeCloseTo(want[1], 12);
          expect(got[2], at).toBe(weight * 0.25);
        }
      }
    }
  });

  it("reads absent parameters as flam3's initializer defaults", () => {
    for (const type of BATCH9) {
      if (type === "modulus") continue; // flam3's default is NaN: below
      for (const [x, y] of POINTS) {
        const got = warp(type, x, y, 0);
        const want = FLAM3[type](x, y, 1, DEFAULTS[type]);
        expect(got[0], `${type} ${x},${y}`).toBeCloseTo(want[0], 12);
        expect(got[1], `${type} ${x},${y}`).toBeCloseTo(want[1], 12);
      }
    }
  });

  it("takes modulus's zero half-width (flam3's fmod(t, 0) NaN) as its closing limit, 0", () => {
    expect(warp("modulus", 0.7, -0.4, 0.5)).toEqual([0, 0, 0.5]);
    const blend = composeVariations([
      { type: "modulus", weight: 1, modulusX: 1e-9, modulusY: 1e-9 },
    ])!;
    const [x, y] = blend(0.7, -0.4, 0, Math.random);
    expect(Math.abs(x)).toBeLessThanOrEqual(1e-9);
    expect(Math.abs(y)).toBeLessThanOrEqual(1e-9);
  });

  it("takes planar zero at every exact pole flam3 renders non-finite", () => {
    const poles: [Variation, number, number][] = [
      [{ type: "cell", weight: 1, cellSize: 0 }, 0.3, 0.4],
      [{ type: "escher", weight: 1, escherBeta: 0.5 }, 0, 0],
      [{ type: "whorl", weight: 0.5, whorlOutside: 0.3 }, 0.3, 0.4],
      [{ type: "flux", weight: 0.5 }, 0.5, 0],
    ];
    for (const [v, x, y] of poles) {
      expect(composeVariations([v])!(x, y, 0.5, Math.random), v.type).toEqual([
        0,
        0,
        0.5 * v.weight,
      ]);
    }
  });

  it("keeps cell's y negation, flam3's p1 -= quirk", () => {
    // In cell (0, 0) at size 1 the point keeps its offset; y comes back negated.
    expect(warp("cell", 0.25, 0.5, 0)).toEqual([0.25, -0.5, 0]);
  });

  it("draws nothing from the rng", () => {
    let draws = 0;
    const rng: Rng = () => {
      draws++;
      return 0.5;
    };
    for (const type of BATCH9) warp(type, 0.3, 0.2, 0, rng);
    expect(draws).toBe(0);
  });

  it("names every batch-9 type as an exact flam3 warp", () => {
    expect(
      activeExactFlam3VariationTypes(
        BATCH9.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual([...BATCH9]);
  });
});

describe("flam3 batch 10, the heavy-parameter warps", () => {
  const BATCH10 = [
    "cpow",
    "curve",
    "lazysusan",
    "oscilloscope",
    "popcorn2",
    "separation",
    "wedge",
    "wedge_julia",
    "auger",
    "mobius",
  ] as const;
  type B10 = (typeof BATCH10)[number];
  type P = Record<string, number>;

  /** C's (int) on an x86 double, restated: truncation, INT_MIN outside. */
  const cInt = (q: number) =>
    q < 2147483648 && q >= -2147483648 ? Math.trunc(q) : -2147483648;
  const M_1_PI = 0.3183098861837907;

  /** flam3 3.1.1 variations.c transcribed literally — the weight where
   * flam3 puts it, `u` the one isaac draw for the two drawing warps,
   * parameters by flam3's own names (wedge_julia's precalcs as
   * wedgeJulia_precalc writes them). */
  const FLAM3: Record<
    B10,
    (x: number, y: number, w: number, p: P, u: number) => number[]
  > = {
    cpow: (tx, ty, weight, p, u) => {
      const a = Math.atan2(ty, tx);
      const lnr = 0.5 * Math.log(tx * tx + ty * ty);
      const va = (2.0 * Math.PI) / p.cpow_power;
      const vc = p.cpow_r / p.cpow_power;
      const vd = p.cpow_i / p.cpow_power;
      const ang = vc * a + vd * lnr + va * Math.floor(p.cpow_power * u);
      const m = weight * Math.exp(vc * lnr - vd * a);
      return [m * Math.cos(ang), m * Math.sin(ang)];
    },
    curve: (tx, ty, weight, p) => {
      let pcXlen = p.curve_xlength * p.curve_xlength;
      let pcYlen = p.curve_ylength * p.curve_ylength;
      if (pcXlen < 1e-20) pcXlen = 1e-20;
      if (pcYlen < 1e-20) pcYlen = 1e-20;
      return [
        weight * (tx + p.curve_xamp * Math.exp((-ty * ty) / pcXlen)),
        weight * (ty + p.curve_yamp * Math.exp((-tx * tx) / pcYlen)),
      ];
    },
    lazysusan: (tx, ty, weight, p) => {
      const x = tx - p.lazysusan_x;
      const y = ty + p.lazysusan_y;
      let r = Math.sqrt(x * x + y * y);
      if (r < weight) {
        const a =
          Math.atan2(y, x) +
          p.lazysusan_spin +
          p.lazysusan_twist * (weight - r);
        r = weight * r;
        return [
          r * Math.cos(a) + p.lazysusan_x,
          r * Math.sin(a) - p.lazysusan_y,
        ];
      }
      r = weight * (1.0 + p.lazysusan_space / r);
      return [r * x + p.lazysusan_x, r * y - p.lazysusan_y];
    },
    oscilloscope: (tx, ty, weight, p) => {
      const tpf = 2 * Math.PI * p.oscope_frequency;
      const t =
        p.oscope_damping === 0.0
          ? p.oscope_amplitude * Math.cos(tpf * tx) + p.oscope_separation
          : p.oscope_amplitude *
              Math.exp(-Math.abs(tx) * p.oscope_damping) *
              Math.cos(tpf * tx) +
            p.oscope_separation;
      return Math.abs(ty) <= t
        ? [weight * tx, -(weight * ty)]
        : [weight * tx, weight * ty];
    },
    popcorn2: (tx, ty, weight, p) => [
      weight * (tx + p.popcorn2_x * Math.sin(Math.tan(ty * p.popcorn2_c))),
      weight * (ty + p.popcorn2_y * Math.sin(Math.tan(tx * p.popcorn2_c))),
    ],
    separation: (tx, ty, weight, p) => {
      const sx2 = p.separation_x * p.separation_x;
      const sy2 = p.separation_y * p.separation_y;
      return [
        tx > 0.0
          ? weight * (Math.sqrt(tx * tx + sx2) - tx * p.separation_xinside)
          : -(weight * (Math.sqrt(tx * tx + sx2) + tx * p.separation_xinside)),
        ty > 0.0
          ? weight * (Math.sqrt(ty * ty + sy2) - ty * p.separation_yinside)
          : -(weight * (Math.sqrt(ty * ty + sy2) + ty * p.separation_yinside)),
      ];
    },
    wedge: (tx, ty, weight, p) => {
      let r = Math.sqrt(tx * tx + ty * ty);
      let a = Math.atan2(ty, tx) + p.wedge_swirl * r;
      const c = Math.floor((p.wedge_count * a + Math.PI) * M_1_PI * 0.5);
      const compFac = 1 - p.wedge_angle * p.wedge_count * M_1_PI * 0.5;
      a = a * compFac + c * p.wedge_angle;
      r = weight * (r + p.wedge_hole);
      return [r * Math.cos(a), r * Math.sin(a)];
    },
    wedge_julia: (tx, ty, weight, p, u) => {
      const cf = 1.0 - p.wedge_julia_angle * p.wedge_julia_count * M_1_PI * 0.5;
      const rN = Math.abs(p.wedge_julia_power);
      const cn = p.wedge_julia_dist / p.wedge_julia_power / 2.0;
      const r = weight * Math.pow(tx * tx + ty * ty, cn);
      const tRnd = cInt(rN * u);
      let a = (Math.atan2(ty, tx) + 2 * Math.PI * tRnd) / p.wedge_julia_power;
      const c = Math.floor((p.wedge_julia_count * a + Math.PI) * M_1_PI * 0.5);
      a = a * cf + c * p.wedge_julia_angle;
      return [r * Math.cos(a), r * Math.sin(a)];
    },
    auger: (tx, ty, weight, p) => {
      const s = Math.sin(p.auger_freq * tx);
      const t = Math.sin(p.auger_freq * ty);
      const dy =
        ty + p.auger_weight * ((p.auger_scale * s) / 2.0 + Math.abs(ty) * s);
      const dx =
        tx + p.auger_weight * ((p.auger_scale * t) / 2.0 + Math.abs(tx) * t);
      return [weight * (tx + p.auger_sym * (dx - tx)), weight * dy];
    },
    mobius: (tx, ty, weight, p) => {
      const reU = p.mobius_re_a * tx - p.mobius_im_a * ty + p.mobius_re_b;
      const imU = p.mobius_re_a * ty + p.mobius_im_a * tx + p.mobius_im_b;
      const reV = p.mobius_re_c * tx - p.mobius_im_c * ty + p.mobius_re_d;
      const imV = p.mobius_re_c * ty + p.mobius_im_c * tx + p.mobius_im_d;
      const radV = weight / (reV * reV + imV * imV);
      return [radV * (reU * reV + imU * imV), radV * (imU * reV - reU * imV)];
    },
  };

  /** Each type at a non-default parameter set: [our fields, flam3's]. */
  const PARAMS: Record<B10, [Partial<Variation>, P]> = {
    cpow: [
      { cpowR: 1.4, cpowI: 0.3, cpowPower: 3 },
      { cpow_r: 1.4, cpow_i: 0.3, cpow_power: 3 },
    ],
    curve: [
      { curveXAmp: 1.5, curveYAmp: -0.9, curveXLength: 2.2, curveYLength: 1.1 },
      {
        curve_xamp: 1.5,
        curve_yamp: -0.9,
        curve_xlength: 2.2,
        curve_ylength: 1.1,
      },
    ],
    lazysusan: [
      {
        lazysusanSpace: 0.6,
        lazysusanTwist: -1.2,
        lazysusanSpin: 0.8,
        lazysusanX: 0.3,
        lazysusanY: -0.25,
      },
      {
        lazysusan_space: 0.6,
        lazysusan_twist: -1.2,
        lazysusan_spin: 0.8,
        lazysusan_x: 0.3,
        lazysusan_y: -0.25,
      },
    ],
    oscilloscope: [
      {
        oscilloscopeSeparation: 0.7,
        oscilloscopeFrequency: -1.6,
        oscilloscopeAmplitude: 2,
        oscilloscopeDamping: 0.6,
      },
      {
        oscope_separation: 0.7,
        oscope_frequency: -1.6,
        oscope_amplitude: 2,
        oscope_damping: 0.6,
      },
    ],
    popcorn2: [
      { popcorn2X: 0.15, popcorn2Y: -0.1, popcorn2C: 2.5 },
      { popcorn2_x: 0.15, popcorn2_y: -0.1, popcorn2_c: 2.5 },
    ],
    separation: [
      {
        separationX: 0.5,
        separationXInside: 0.2,
        separationY: -0.4,
        separationYInside: 0.7,
      },
      {
        separation_x: 0.5,
        separation_xinside: 0.2,
        separation_y: -0.4,
        separation_yinside: 0.7,
      },
    ],
    wedge: [
      { wedgeAngle: 1.8, wedgeHole: -0.2, wedgeCount: 3, wedgeSwirl: 0.55 },
      { wedge_angle: 1.8, wedge_hole: -0.2, wedge_count: 3, wedge_swirl: 0.55 },
    ],
    wedge_julia: [
      {
        wedgeJuliaPower: 4,
        wedgeJuliaDist: 1,
        wedgeJuliaCount: 2,
        wedgeJuliaAngle: 1.6,
      },
      {
        wedge_julia_power: 4,
        wedge_julia_dist: 1,
        wedge_julia_count: 2,
        wedge_julia_angle: 1.6,
      },
    ],
    auger: [
      { augerFreq: 3, augerWeight: 0.8, augerSym: 0.4, augerScale: 0.5 },
      { auger_freq: 3, auger_weight: 0.8, auger_sym: 0.4, auger_scale: 0.5 },
    ],
    mobius: [
      {
        mobiusReA: -0.6,
        mobiusImA: 0.45,
        mobiusReB: 0.06,
        mobiusImB: -0.27,
        mobiusReC: -0.8,
        mobiusImC: 0.77,
        mobiusReD: 0.71,
        mobiusImD: 0.13,
      },
      {
        mobius_re_a: -0.6,
        mobius_im_a: 0.45,
        mobius_re_b: 0.06,
        mobius_im_b: -0.27,
        mobius_re_c: -0.8,
        mobius_im_c: 0.77,
        mobius_re_d: 0.71,
        mobius_im_d: 0.13,
      },
    ],
  };

  /** flam3's initialize_xforms defaults, by flam3's names. */
  const DEFAULTS: Record<Exclude<B10, "mobius">, P> = {
    cpow: { cpow_r: 1, cpow_i: 0, cpow_power: 1 },
    curve: { curve_xamp: 0, curve_yamp: 0, curve_xlength: 1, curve_ylength: 1 },
    lazysusan: {
      lazysusan_space: 0,
      lazysusan_twist: 0,
      lazysusan_spin: 0,
      lazysusan_x: 0,
      lazysusan_y: 0,
    },
    oscilloscope: {
      oscope_separation: 1,
      oscope_frequency: Math.PI,
      oscope_amplitude: 1,
      oscope_damping: 0,
    },
    popcorn2: { popcorn2_x: 0, popcorn2_y: 0, popcorn2_c: 0 },
    separation: {
      separation_x: 0,
      separation_xinside: 0,
      separation_y: 0,
      separation_yinside: 0,
    },
    wedge: { wedge_angle: 0, wedge_hole: 0, wedge_count: 1, wedge_swirl: 0 },
    wedge_julia: {
      wedge_julia_power: 1,
      wedge_julia_dist: 0,
      wedge_julia_count: 1,
      wedge_julia_angle: 0,
    },
    auger: { auger_freq: 1, auger_weight: 0.5, auger_sym: 0, auger_scale: 1 },
  };

  const POINTS = [
    [0.3, -0.2],
    [-1.3, 0.9],
    [2.1, 0.35],
    [0.05, 0.6],
    [-0.62, -1.7],
  ] as const;

  it("keeps batch 10 append-only at project ids 94..103 in flam3's own order", () => {
    expect(VARIATION_TYPES.slice(94)).toEqual([...BATCH10]);
  });

  it("matches flam3's own arithmetic at authored parameters, each weight and each draw", () => {
    for (const type of BATCH10) {
      const [ours, theirs] = PARAMS[type];
      for (const weight of [0.7, 1.3, -0.45]) {
        for (const u of [0.13, 0.62, 0.97]) {
          for (const [x, y] of POINTS) {
            const got = composeVariations([{ type, weight, ...ours }])!(
              x,
              y,
              0.25,
              () => u,
            );
            const want = FLAM3[type](x, y, weight, theirs, u);
            const at = `${type} w=${weight} u=${u} at ${x},${y}`;
            expect(got[0], at).toBeCloseTo(want[0], 11);
            expect(got[1], at).toBeCloseTo(want[1], 11);
            expect(got[2], at).toBe(weight * 0.25);
          }
        }
      }
    }
  });

  it("reads absent parameters as flam3's initializer defaults", () => {
    for (const type of BATCH10) {
      if (type === "mobius") continue; // the zero map: below
      for (const [x, y] of POINTS) {
        const got = warp(type, x, y, 0, () => 0.4);
        const want = FLAM3[type](x, y, 1, DEFAULTS[type], 0.4);
        expect(got[0], `${type} ${x},${y}`).toBeCloseTo(want[0], 12);
        expect(got[1], `${type} ${x},${y}`).toBeCloseTo(want[1], 12);
      }
    }
  });

  it("takes mobius' all-zero default (flam3's 0/0 everywhere) as the zero map", () => {
    for (const [x, y] of POINTS) {
      expect(warp("mobius", x, y, 0.5)).toEqual([0, 0, 0.5]);
    }
  });

  it("takes planar zero at every exact pole flam3 renders non-finite", () => {
    const poles: [Variation, number, number][] = [
      [{ type: "cpow", weight: 1 }, 0, 0],
      [{ type: "cpow", weight: 1, cpowPower: 0 }, 0.3, 0.4],
      [{ type: "wedge_julia", weight: 1, wedgeJuliaPower: 0 }, 0.3, 0.4],
      [
        {
          type: "wedge_julia",
          weight: 1,
          wedgeJuliaPower: 2,
          wedgeJuliaDist: -1,
        },
        0,
        0,
      ],
      [{ type: "lazysusan", weight: -0.5, lazysusanSpace: 0.3 }, 0, 0],
      [
        {
          type: "mobius",
          weight: 1,
          mobiusReA: 1,
          mobiusReC: 1,
          mobiusReD: -0.5,
        },
        0.5,
        0,
      ],
    ];
    for (const [v, x, y] of poles) {
      expect(
        composeVariations([v])!(x, y, 0.5, () => 0.3),
        v.type,
      ).toEqual([0, 0, 0.5 * v.weight]);
    }
  });

  it("draws exactly once per application for cpow and wedge_julia, poles included, and never otherwise", () => {
    for (const type of BATCH10) {
      for (const [x, y] of [
        [0.3, 0.2],
        [0, 0],
      ] as const) {
        let draws = 0;
        const rng: Rng = () => {
          draws++;
          return 0.5;
        };
        composeVariations([{ type, weight: 1, wedgeJuliaDist: -1 }])!(
          x,
          y,
          0,
          rng,
        );
        const expected = type === "cpow" || type === "wedge_julia" ? 1 : 0;
        expect(draws, `${type} at ${x},${y}`).toBe(expected);
      }
    }
  });

  it("names every batch-10 type as an exact flam3 warp", () => {
    expect(
      activeExactFlam3VariationTypes(
        BATCH10.map((type) => ({ type, weight: 1 })),
      ),
    ).toEqual([...BATCH10]);
  });
});
