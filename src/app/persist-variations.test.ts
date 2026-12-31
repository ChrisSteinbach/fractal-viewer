import { decodeScene, encodeScene } from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";
import type { Transform } from "../shape/types";
import { VARIATION_TYPES } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { estimateDistanceRefined } from "../distance/surface-de";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { estimateDistance4Refined } from "../distance/surface-de-4d";
import { SWIRL_LENS_MAX_RADIUS } from "../shape/swirl-lens";

import { b64url, baseSnapshot } from "./persist.fixture";

// ---------------------------------------------------------------------------
// Per-transform variations (optional field)
// ---------------------------------------------------------------------------

describe("decodeScene transform variations", () => {
  it("round-trips a variation blend", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            { type: "spherical", weight: 1 },
            { type: "swirl", weight: 0.4 },
          ],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations).toEqual([
      { type: "spherical", weight: 1 },
      { type: "swirl", weight: 0.4 },
    ]);
  });

  it("does not persist a zero-weight variation, dropping it on decode", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            { type: "spherical", weight: 1 },
            { type: "swirl", weight: 0 },
          ],
        },
      ],
    };
    expect(decodeScene(encodeScene(s))!.transforms[0].variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
  });

  it("omits an all-zero blend entirely, decoding back as undefined", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherical", weight: 0 }],
        },
      ],
    };
    expect(
      decodeScene(encodeScene(s))!.transforms[0].variations,
    ).toBeUndefined();
  });

  it("leaves variations undefined when the payload never carried the field", () => {
    expect(
      decodeScene(encodeScene(baseSnapshot()))!.transforms[0].variations,
    ).toBeUndefined();
  });

  it("returns null for an unknown variation type", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "wormhole", weight: 1 }],
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null for a non-finite variation weight", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherical", weight: "lots" }],
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when variations is not an array", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: "spherical",
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("returns null when a variation entry is not an object", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [42],
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });

  it("clamps an out-of-range variation weight into the allowed band", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherical", weight: 100000 }],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    const weight = result!.transforms[0].variations![0].weight;
    expect(weight).toBeGreaterThan(0);
    expect(weight).toBeLessThanOrEqual(100);
  });

  it("keeps a negative variation weight through encode/decode", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "mandelbox", weight: -1.5 }],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations).toEqual([
      { type: "mandelbox", weight: -1.5 },
    ]);
  });

  it("clamps a wildly negative variation weight to the band's negative edge", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherical", weight: -100000 }],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    const weight = result!.transforms[0].variations![0].weight;
    expect(weight).toBe(-100);
  });

  it("accepts a blend as wide as the variation vocabulary — one entry per type", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: VARIATION_TYPES.map((type) => ({ type, weight: 0.5 })),
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result!.transforms[0].variations).toHaveLength(
      VARIATION_TYPES.length,
    );
  });

  it("returns null for a blend longer than the variation vocabulary", () => {
    // No producer can author this — the editor's add-dropdown hides types the
    // transform already carries — and it is one lane more than the flame GPU
    // Slot carries, so the decoder refuses it rather than handing the packer
    // a list it must throw on.
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: Array.from(
            { length: VARIATION_TYPES.length + 1 },
            () => ({ type: "spherical", weight: 1 }),
          ),
        },
      ],
    };
    expect(decodeScene("v1=" + b64url(JSON.stringify(raw)))).toBeNull();
  });
});

describe("decodeScene transform variation fold radii", () => {
  it("round-trips a variation with all three fold lengths set", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "mandelbox",
              weight: 2,
              minRadius: 0.3,
              fixedRadius: 1.4,
              boxLimit: 1.2,
            },
          ],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations).toEqual([
      {
        type: "mandelbox",
        weight: 2,
        minRadius: 0.3,
        fixedRadius: 1.4,
        boxLimit: 1.2,
      },
    ]);
  });

  it("round-trips a variation with only one fold length set, leaving the other two absent", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherefold", weight: 1, minRadius: 0.3 }],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.3 },
    ]);
  });

  it("leaves fold lengths undefined when the payload never carried them", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherefold", weight: 1 }],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations![0].minRadius).toBeUndefined();
    expect(result!.transforms[0].variations![0].fixedRadius).toBeUndefined();
    expect(result!.transforms[0].variations![0].boxLimit).toBeUndefined();
  });

  it("encodes byte-identically whether fold lengths are omitted or explicitly undefined", () => {
    const withoutFields: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "spherefold", weight: 1 }],
        },
      ],
    };
    const withUndefinedFields: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "spherefold",
              weight: 1,
              minRadius: undefined,
              fixedRadius: undefined,
              boxLimit: undefined,
            },
          ],
        },
      ],
    };
    expect(encodeScene(withUndefinedFields)).toBe(encodeScene(withoutFields));
  });

  it("round-trips a parametric variation with all its parameters set", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "julian",
              weight: 2,
              julianPower: 3,
              julianDist: 1.5,
            },
            {
              type: "juliascope",
              weight: 1,
              juliascopePower: -2,
              juliascopeDist: 0,
            },
            { type: "curl", weight: 1, curlC1: 0.5, curlC2: -1.25 },
            { type: "bipolar", weight: 0.75, bipolarShift: 7.25 },
            {
              type: "pdj",
              weight: 1.25,
              pdjA: -8.5,
              pdjB: 2,
              pdjC: -3,
              pdjD: 4.5,
            },
            {
              type: "rectangles",
              weight: 0.5,
              rectanglesX: 0.25,
              rectanglesY: 0,
            },
            { type: "rings2", weight: 0.4, rings2Val: 0.6 },
            { type: "radial_blur", weight: 0.3, radialBlurAngle: -0.5 },
            {
              type: "perspective",
              weight: 0.2,
              perspectiveAngle: 0.3,
              perspectiveDist: 2.2,
            },
            {
              type: "super_shape",
              weight: 0.6,
              superShapeRnd: 0.3,
              superShapeM: 5,
              superShapeN1: 2,
              superShapeN2: 0.3,
              superShapeN3: 0.7,
              superShapeHoles: 1,
            },
            {
              type: "waves2",
              weight: 0.99,
              waves2ScaleX: 0.066,
              waves2ScaleY: 0.02,
              waves2FreqX: -2,
              waves2FreqY: 20,
            },
            { type: "parabola", weight: 0.3, parabolaHeight: 1.2 },
            { type: "disc2", weight: 0.2, disc2Rot: 0.9, disc2Twist: 7 },
            { type: "pre_blur", weight: 0.5 },
            {
              type: "ngon",
              weight: 0.3,
              ngonSides: 4,
              ngonPower: 2,
              ngonCorners: 1.5,
              ngonCircle: 0.5,
            },
            { type: "pie", weight: 0.2, pieSlices: 5, pieThickness: 0.3 },
            {
              type: "conic",
              weight: 0.3,
              conicEccentricity: 0.6,
              conicHoles: 0.2,
            },
            { type: "split", weight: 0.2, splitXSize: 0.8, splitYSize: 1.5 },
            { type: "bent2", weight: 0.4, bent2X: 2, bent2Y: -0.5 },
            {
              type: "wedge_sph",
              weight: 0.3,
              wedgeSphAngle: 0.7,
              wedgeSphHole: 0.1,
              wedgeSphCount: 3,
              wedgeSphSwirl: 0.2,
            },
            { type: "cell", weight: 0.3, cellSize: 1.5 },
            { type: "escher", weight: 0.2, escherBeta: 0.8 },
            { type: "modulus", weight: 0.4, modulusX: 0.6, modulusY: -0.3 },
            { type: "splits", weight: 0.2, splitsX: 1, splitsY: -1 },
            { type: "stripes", weight: 0.3, stripesSpace: 0.5, stripesWarp: 2 },
            { type: "whorl", weight: 0.6, whorlInside: 0.5, whorlOutside: 0.7 },
            { type: "flux", weight: 0.25, fluxSpread: 0.75 },
            { type: "cpow", weight: 0.3, cpowR: 1.4, cpowI: 0.3, cpowPower: 3 },
            {
              type: "lazysusan",
              weight: 0.2,
              lazysusanSpin: 0.8,
              lazysusanY: -0.25,
            },
            { type: "oscilloscope", weight: 0.2, oscilloscopeDamping: 0.6 },
            {
              type: "wedge_julia",
              weight: 0.2,
              wedgeJuliaPower: 4,
              wedgeJuliaAngle: 1.6,
            },
            { type: "mobius", weight: 0.1, mobiusReA: 1, mobiusImD: -0.2 },
          ],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    expect(result!.transforms[0].variations).toEqual([
      { type: "julian", weight: 2, julianPower: 3, julianDist: 1.5 },
      {
        type: "juliascope",
        weight: 1,
        juliascopePower: -2,
        juliascopeDist: 0,
      },
      { type: "curl", weight: 1, curlC1: 0.5, curlC2: -1.25 },
      { type: "bipolar", weight: 0.75, bipolarShift: 7.25 },
      {
        type: "pdj",
        weight: 1.25,
        pdjA: -8.5,
        pdjB: 2,
        pdjC: -3,
        pdjD: 4.5,
      },
      { type: "rectangles", weight: 0.5, rectanglesX: 0.25, rectanglesY: 0 },
      { type: "rings2", weight: 0.4, rings2Val: 0.6 },
      { type: "radial_blur", weight: 0.3, radialBlurAngle: -0.5 },
      {
        type: "perspective",
        weight: 0.2,
        perspectiveAngle: 0.3,
        perspectiveDist: 2.2,
      },
      {
        type: "super_shape",
        weight: 0.6,
        superShapeRnd: 0.3,
        superShapeM: 5,
        superShapeN1: 2,
        superShapeN2: 0.3,
        superShapeN3: 0.7,
        superShapeHoles: 1,
      },
      {
        type: "waves2",
        weight: 0.99,
        waves2ScaleX: 0.066,
        waves2ScaleY: 0.02,
        waves2FreqX: -2,
        waves2FreqY: 20,
      },
      { type: "parabola", weight: 0.3, parabolaHeight: 1.2 },
      { type: "disc2", weight: 0.2, disc2Rot: 0.9, disc2Twist: 7 },
      { type: "pre_blur", weight: 0.5 },
      {
        type: "ngon",
        weight: 0.3,
        ngonSides: 4,
        ngonPower: 2,
        ngonCorners: 1.5,
        ngonCircle: 0.5,
      },
      { type: "pie", weight: 0.2, pieSlices: 5, pieThickness: 0.3 },
      {
        type: "conic",
        weight: 0.3,
        conicEccentricity: 0.6,
        conicHoles: 0.2,
      },
      { type: "split", weight: 0.2, splitXSize: 0.8, splitYSize: 1.5 },
      { type: "bent2", weight: 0.4, bent2X: 2, bent2Y: -0.5 },
      {
        type: "wedge_sph",
        weight: 0.3,
        wedgeSphAngle: 0.7,
        wedgeSphHole: 0.1,
        wedgeSphCount: 3,
        wedgeSphSwirl: 0.2,
      },
      { type: "cell", weight: 0.3, cellSize: 1.5 },
      { type: "escher", weight: 0.2, escherBeta: 0.8 },
      { type: "modulus", weight: 0.4, modulusX: 0.6, modulusY: -0.3 },
      { type: "splits", weight: 0.2, splitsX: 1, splitsY: -1 },
      { type: "stripes", weight: 0.3, stripesSpace: 0.5, stripesWarp: 2 },
      { type: "whorl", weight: 0.6, whorlInside: 0.5, whorlOutside: 0.7 },
      { type: "flux", weight: 0.25, fluxSpread: 0.75 },
      { type: "cpow", weight: 0.3, cpowR: 1.4, cpowI: 0.3, cpowPower: 3 },
      { type: "lazysusan", weight: 0.2, lazysusanSpin: 0.8, lazysusanY: -0.25 },
      { type: "oscilloscope", weight: 0.2, oscilloscopeDamping: 0.6 },
      {
        type: "wedge_julia",
        weight: 0.2,
        wedgeJuliaPower: 4,
        wedgeJuliaAngle: 1.6,
      },
      { type: "mobius", weight: 0.1, mobiusReA: 1, mobiusImD: -0.2 },
    ]);
  });

  it("round-trips a parametric variation with only one parameter set, leaving the others absent", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "curl", weight: 1, curlC2: 0.75 }],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    const [curl] = result!.transforms[0].variations!;
    expect(curl.type).toBe("curl");
    expect(curl.curlC2).toBe(0.75);
    expect(curl.curlC1).toBeUndefined();
  });

  it("leaves parametric parameters undefined when the payload never carried them", () => {
    const s: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "julian", weight: 1 }],
        },
      ],
    };
    const result = decodeScene(encodeScene(s));
    const [julian] = result!.transforms[0].variations!;
    expect(julian.julianPower).toBeUndefined();
    expect(julian.julianDist).toBeUndefined();
  });

  it("encodes byte-identically whether a parametric parameter is omitted or explicitly undefined", () => {
    const without: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "julian", weight: 1 }],
        },
      ],
    };
    const withUndefined: SceneSnapshot = {
      ...baseSnapshot(),
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "julian",
              weight: 1,
              julianPower: undefined,
              julianDist: undefined,
            },
          ],
        },
      ],
    };
    expect(encodeScene(withUndefined)).toBe(encodeScene(without));
  });

  it("leaves parametric parameters absent for non-numeric garbage, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "julian",
              weight: 1,
              julianPower: "3",
              julianDist: true,
              bipolarShift: Infinity,
              pdjA: NaN,
            },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    const [julian] = result!.transforms[0].variations!;
    // The fold lengths' no-coercion deviation applies: a numeric string or
    // a boolean DROPS rather than becoming a parameter value.
    expect(julian.julianPower).toBeUndefined();
    expect(julian.julianDist).toBeUndefined();
    expect(julian.bipolarShift).toBeUndefined();
    expect(julian.pdjA).toBeUndefined();
  });

  it("leaves fold lengths absent for non-numeric garbage, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: "big",
              fixedRadius: "big",
              boxLimit: "big",
            },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].variations).toEqual([
      { type: "mandelbox", weight: 1 },
    ]);
  });

  it("leaves fold lengths absent for an explicit null, rather than decoding Number(null)'s 0", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: null,
              fixedRadius: null,
              boxLimit: null,
            },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].variations).toEqual([
      { type: "mandelbox", weight: 1 },
    ]);
  });

  it("leaves fold lengths absent for a boolean, without coercing true to 1", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: true,
              fixedRadius: false,
              boxLimit: true,
            },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].variations).toEqual([
      { type: "mandelbox", weight: 1 },
    ]);
  });

  it("leaves fold lengths absent for an array/object value, without rejecting the scene", () => {
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: [0.3],
              fixedRadius: { value: 1.4 },
              boxLimit: [1.2],
            },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].variations).toEqual([
      { type: "mandelbox", weight: 1 },
    ]);
  });

  it("keeps an out-of-domain but finite fold length through decode untouched, without clamping", () => {
    // resolveFoldRadii (variations.ts) owns the domain, not persist — so a
    // negative fixedRadius survives the decode exactly as authored rather
    // than being clamped or rejected.
    const raw = {
      ...baseSnapshot(),
      transforms: [
        {
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [
            { type: "spherefold", weight: 1, minRadius: -5, fixedRadius: -2 },
          ],
        },
      ],
    };
    const result = decodeScene("v1=" + b64url(JSON.stringify(raw)));
    expect(result).not.toBeNull();
    expect(result!.transforms[0].variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: -5, fixedRadius: -2 },
    ]);
  });
});

describe("swirl final radius persistence", () => {
  const post: NonNullable<Transform["post"]> = {
    m: [
      0.923456789, 0.012345678, 0, -0.012345678, 0.923456789, 0, 0, 0,
      0.934567891,
    ],
    t: [0.123456789, -0.234567891, 0.345678912],
  };

  function scene(
    fourD: boolean,
    kind: "affine" | "fold" | "emitter",
  ): SceneSnapshot {
    const transforms: Transform[] = [0, 1].map((id) => ({
      id,
      position:
        id === 0
          ? [0.431234567, -0.148765432, 0.039876543]
          : [-0.378912345, 0.248765432, -0.198765432],
      rotation: [0.138765432, -0.234567891, 0.045678912],
      scale: [0.331234567, 0.331234567, 0.331234567],
      shear: [0.001234567, -0.002345678, 0.003456789],
      weight: id === 0 ? 1.234567891 : 0.876543219,
      post,
      ...(kind === "fold"
        ? {
            variations: [
              {
                type: "boxfold" as const,
                weight: 0.987654321,
                boxLimit: 0.312345678,
              },
            ],
          }
        : {}),
      ...(fourD
        ? {
            w: {
              position: id === 0 ? 0.187654321 : -0.112345678,
              scale: 0.331234567,
              rotation: { xw: 0.234567891 },
              shear: { yw: 0.001234567 },
            },
          }
        : {}),
    }));
    if (kind === "emitter")
      transforms.push({
        id: 2,
        position: [0.178912345, -0.234567891, 0.045678912],
        rotation: [0.056789123, 0.078912345, -0.091234567],
        scale: [0.812345678, 0.812345678, 0.812345678],
        emitter: {
          parts: [
            {
              combine: "union",
              primitive: { kind: "sphere", radius: 0.234567891 },
              pose: {
                offset: [0.034567891, -0.045678912, 0.056789123],
                rotate: [0.123456789, -0.234567891, 0.345678912],
                scale: 0.987654321,
              },
            },
          ],
        },
        ...(fourD
          ? {
              w: {
                position: 0.123456789,
                scale: 0.812345678,
                rotation: { zw: 0.123456789 },
              },
            }
          : {}),
      });
    return {
      ...baseSnapshot(),
      transforms,
      symmetry: fourD
        ? { order: 3, plane: "xz", twist: 1 }
        : { order: 3, plane: "xz" },
      schedule: {
        depth: 2,
        transforms: [
          {
            id: 0,
            position: [0.112345678, -0.223456789, 0.134567891],
            rotation: [0.234567891, -0.345678912, 0.456789123],
            scale: [1.012345678, 1.012345678, 1.012345678],
            shear: [0.001234567, -0.002345678, 0.003456789],
            weight: 1.234567891,
          },
        ],
      },
      finalTransform: {
        id: 0,
        position: [0.023456789, -0.012345678, 0.031234567],
        rotation: [0.234567891, -0.345678912, 0.456789123],
        scale: [0.1, 0.102, 0.098],
        shear: [0.001234567, -0.002345678, 0.003456789],
        variations: [
          { type: "swirl", weight: fourD ? -1.765432198 : 2.234567891 },
        ],
        post,
        ...(fourD
          ? {
              w: {
                position: 0.012345678,
                scale: -0.101234567,
                rotation: {
                  xw: 0.234567891,
                  yw: -0.145678912,
                  zw: 0.067891234,
                },
                shear: { yw: 0.001234567 },
              },
            }
          : {}),
      },
    };
  }

  for (const fourD of [false, true]) {
    for (const kind of ["affine", "fold", "emitter"] as const) {
      it(`keeps the ${fourD ? "4D" : "3D"} ${kind} endpoint eligible with exact base, schedule, post and signed lens geometry`, () => {
        const source = scene(fourD, kind);
        const build = (snapshot: SceneSnapshot) =>
          fourD
            ? buildSurfaceDE4(
                snapshot.transforms,
                snapshot.finalTransform,
                snapshot.symmetry,
                { schedule: snapshot.schedule },
              )
            : buildSurfaceDE(
                snapshot.transforms,
                snapshot.finalTransform,
                snapshot.symmetry,
                { schedule: snapshot.schedule },
              );
        const seed = build(source);
        const factor =
          (SWIRL_LENS_MAX_RADIUS * (1 - 8 * Number.EPSILON)) /
          seed.foldFinal!.swirlRadius!;
        const final = source.finalTransform!;
        final.position = final.position.map((value) => value * factor) as Vec3;
        final.scale = final.scale.map((value) => value * factor) as Vec3;
        final.variations![0].weight /= factor;
        if (final.w) {
          final.w.position! *= factor;
          final.w.scale! *= factor;
        }
        const before = build(source);
        expect(before.foldFinal!.swirlRadius).toBeLessThanOrEqual(
          SWIRL_LENS_MAX_RADIUS,
        );
        expect(before.foldFinal!.swirlRadius).toBeCloseTo(
          SWIRL_LENS_MAX_RADIUS,
          14,
        );
        const encoded = encodeScene(source);
        const decoded = decodeScene(encoded)!;
        expect(decoded).not.toBeNull();
        expect(decoded.transforms).toEqual(source.transforms);
        expect(decoded.schedule).toEqual(source.schedule);
        expect(decoded.symmetry).toEqual(source.symmetry);
        expect(decoded.finalTransform).toEqual(source.finalTransform);
        expect(encodeScene(decoded)).toBe(encoded);
        const after = build(decoded);
        expect(after.foldFinal).toEqual(before.foldFinal);
        expect(after.boundingRadius).toBe(before.boundingRadius);
        expect(after.visibleBoundingRadius).toBe(before.visibleBoundingRadius);
        if (fourD) {
          const a = buildSurfaceDE4(source.transforms, final, source.symmetry, {
            schedule: source.schedule,
          });
          const b = buildSurfaceDE4(
            decoded.transforms,
            decoded.finalTransform,
            decoded.symmetry,
            { schedule: decoded.schedule },
          );
          expect(
            estimateDistance4Refined(
              b,
              [0.712345678, -0.834567891, 0.956789123, 0.178912345],
            ),
          ).toBe(
            estimateDistance4Refined(
              a,
              [0.712345678, -0.834567891, 0.956789123, 0.178912345],
            ),
          );
        } else {
          const a = buildSurfaceDE(source.transforms, final, source.symmetry, {
            schedule: source.schedule,
          });
          const b = buildSurfaceDE(
            decoded.transforms,
            decoded.finalTransform,
            decoded.symmetry,
            { schedule: decoded.schedule },
          );
          expect(
            estimateDistanceRefined(
              b,
              [0.712345678, -0.834567891, 0.956789123],
            ),
          ).toBe(
            estimateDistanceRefined(
              a,
              [0.712345678, -0.834567891, 0.956789123],
            ),
          );
        }
      });
    }
  }

  it("keeps the compact geometry codec for recursive swirl and blended or dormant finals", () => {
    for (const variations of [
      undefined,
      [{ type: "swirl" as const, weight: 0 }],
      [
        { type: "swirl" as const, weight: 0.712345678 },
        { type: "linear" as const, weight: 0.312345678 },
      ],
    ]) {
      const source = scene(true, "affine");
      source.transforms[0].variations = [
        { type: "swirl", weight: 0.712345678 },
      ];
      source.finalTransform!.variations = variations;
      const decoded = decodeScene(encodeScene(source))!;
      expect(decoded.transforms[0].position[0]).toBe(0.4312);
      expect(decoded.transforms[0].variations![0].weight).toBe(0.7123);
      expect(decoded.schedule!.transforms[0].scale[0]).toBe(1.0123);
      expect(decoded.finalTransform!.position[0]).toBe(0.0235);
      expect(decoded.finalTransform!.post!.m[0]).toBe(0.9235);
      expect(decoded.finalTransform!.w!.position).toBe(0.0123);
    }
  });

  it("keeps cosmetic rounding and transient symmetry blend outside the precision exception", () => {
    const source = scene(false, "affine");
    source.transforms[0].colorIndex = 0.123456789;
    source.transforms[0].finish = { reflect: 0.234567891 };
    source.transforms[0].surfacePattern = {
      kind: "wood",
      axis: "z",
      scale: 2.345678912,
    };
    source.symmetry.blend = 0.345678912;
    source.pointSize = 1.234567891;
    const decoded = decodeScene(encodeScene(source))!;
    expect(decoded.transforms[0].colorIndex).toBe(0.1235);
    expect(decoded.transforms[0].finish!.reflect).toBe(0.2346);
    expect(decoded.transforms[0].surfacePattern!.scale).toBe(2.3457);
    expect(decoded.pointSize).toBe(1.2346);
    expect(decoded.symmetry.blend).toBeUndefined();
  });
});
