import type { Transform } from "../shape/types";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { kernelOpts, canonicalBulb } from "./surface-de-gpu.fixture";
import { buildBulbDE, BULB_STEP_SCALE, BULB_ITERATIONS } from "./bulb-de";
import {
  packBulbGpuParams,
  type SurfaceGpuGroundPlane,
} from "./surface-de-gpu-pack";
import {
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
} from "./surface-de-gpu-layout";
import { surfaceGpuWorkgroupBytes } from "./surface-de-gpu-options";
import {
  type MengerTwistAuthored,
  type MengerTwistConstruction,
  resolveMengerTwist,
} from "../shape/menger-twist";
import { buildMengerDE, MENGER_STEP_SCALE } from "../shape/menger-de";
import {
  packMengerGpuParams,
  packMenger4GpuParams,
} from "./surface-de-gpu-pack-subjects";
import { buildMengerDE4 } from "../shape/menger-de-4d";
import type { SurfaceGpu4View } from "./surface-de-gpu-pack4";

/** `bulbPow8`'s emitted WGSL, FROZEN — character for character the text
 * that lived inside `bulbDescentText` before the power links hoisted it
 * out to be shared with the escape chain's kind-4 link. Frozen here for
 * the reason `escape-de.test.ts` freezes a copy of the single-map loop:
 * the hoist's whole
 * claim is that it moved the text and changed nothing in it, and a claim
 * about bytes needs the bytes written down. `variations.ts`'s
 * `triplexPow8` is the definition both of them mirror; an edit that is
 * genuinely intended lands here too, deliberately. */
const BULB_POW8_WGSL = `// variations.ts's triplexPow8, the White/Nylander 8th power in its
// trig-free form: Chebyshev T8/U7 for the polar angle, three complex
// squarings (de Moivre) for the azimuth. The power is BAKED IN — triplex
// multiplication is not associative, so p^8 is not ((p^2)^2)^2 and every
// power needs its own closed form (bulb-de.ts's BULB_POWER doc). r2 is
// passed in because every caller already has it.
fn bulbPow8(y: vec3f, r2: f32) -> vec3f {
  let a = y.x * y.x + y.y * y.y;
  let z2 = y.z * y.z;
  let r4 = r2 * r2;
  let vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 + 160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
  let s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 + 80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
  let rho = sqrt(a);
  var inv = 0.0;
  if (rho > 0.0) {
    inv = 1.0 / rho;
  }
  let u1 = y.x * inv;
  let v1 = y.y * inv;
  let u2 = u1 * u1 - v1 * v1;
  let v2 = 2.0 * u1 * v1;
  let u4 = u2 * u2 - v2 * v2;
  let v4 = 2.0 * u2 * v2;
  let u8 = u4 * u4 - v4 * v4;
  let v8 = 2.0 * u4 * v4;
  return vec3f(rho * s * u8, rho * s * v8, vz);
}`;

describe("bulbPow8 emission and declaration order", () => {
  it("declares it before every call site in both FORWARD cores — WGSL has no forward declarations, so a body emitted in the wrong order is a compile error a GPU run would be the first to find", () => {
    // The shipped order is headerText, then bodyBlock (which carries the
    // descent text and therefore the definition), then the shade entry
    // (which carries the hit-info that calls it) — so the definition
    // precedes every use structurally. This pins that rather than trusting
    // the assembly to stay in that order.
    const callSites: Record<string, number> = {
      eval: 1,
      march: 1,
      // Two: the value body's kind-4 branch AND the hit-info's.
      shade: 2,
    };
    for (const core of ["escape", "bulb"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode, core }));
        const declAt = wgsl.indexOf("fn bulbPow8(") + "fn ".length;
        expect(declAt).toBeGreaterThan("fn ".length - 1);
        // Exactly ONE definition, which is what the hoist bought.
        expect(wgsl.split("fn bulbPow8(").length).toBe(2);

        const uses = [...wgsl.matchAll(/bulbPow8\(/g)].map((m) => m.index);
        // The definition's own occurrence is the FIRST one in the source.
        expect(uses[0]).toBe(declAt);
        expect(uses.length - 1).toBe(callSites[mode]);
        for (const at of uses.slice(1)) {
          expect(at).toBeGreaterThan(declAt);
        }
      }
    }
  });

  it("emits neither the definition nor a call in ANY descent core — the catch for an emission that stopped being conditional", () => {
    for (const core of ["affine", "fold", "affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode, core }));
        expect(wgsl.split("fn bulbPow8(").length - 1).toBe(0);
        expect([...wgsl.matchAll(/bulbPow8\(/g)].length).toBe(0);
      }
    }
  });

  it("emits the FROZEN text byte for byte in both cores — the hoist moved it and changed nothing in it", () => {
    for (const core of ["escape", "bulb"] as const) {
      expect(surfaceDeKernelWgsl(kernelOpts({ core }))).toContain(
        BULB_POW8_WGSL,
      );
    }
  });

  it("leaves the bulb descent body's own seam where it was — definition, blank line, descent, exactly as when the text was inline", () => {
    // With the text itself frozen above, this is what makes "core: 'bulb'
    // is byte-identical to the pre-hoist source" a pinned claim rather
    // than a measurement someone took once: the only thing an interpolation
    // could plausibly change is the join, and the join is asserted here.
    expect(surfaceDeKernelWgsl(kernelOpts({ core: "bulb" }))).toContain(
      `${BULB_POW8_WGSL}\n\nfn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {`,
    );
  });
});

/** The same map uniformly SCALED (and rotated, and offset), so
 * `sigmaMax` is 1.3 rather than 1 and the two variant-block scalars are
 * distinguishable from each other and from a dropped term. An
 * identity-or-rotation fixture cannot see either of the estimator's
 * `sigma_max(M)` terms — dropping them there is a bit-exact no-op, the
 * mutation that shipped undetected one object over. */
function scaledBulb(): Transform {
  return {
    id: 0,
    position: [0.12, -0.05, 0.08],
    rotation: [0.3, 0.2, -0.1],
    scale: [1.3, 1.3, 1.3],
    variations: [{ type: "bulb", weight: 1 }],
  };
}

describe("packBulbGpuParams", () => {
  it("packs focusDepth at offset 92 without growing the base ABI", () => {
    const de = buildBulbDE([canonicalBulb()]);
    const view = new DataView(
      packBulbGpuParams(de, { itemCount: 1, focusDepth: 7.25 }),
    );
    expect(view.getFloat32(92, true)).toBe(Math.fround(7.25));
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
  });

  it("returns an ArrayBuffer of exactly SURFACE_GPU_PARAMS_BYTES, the same struct size every other 3D packer uses", () => {
    const de = buildBulbDE([canonicalBulb()]);
    const buf = packBulbGpuParams(de, { itemCount: 1 });
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
  });

  it("packs the frozen scalar offsets: zero boundCenter, the QUERY-space marching ball as bounding/visible radius, the dead 2R escapeRadius, BULB_STEP_SCALE, and symmetry pinned off", () => {
    const de = buildBulbDE([canonicalBulb()]);
    const view = new DataView(packBulbGpuParams(de, { itemCount: 1 }));

    expect(view.getFloat32(0, true)).toBe(0);
    expect(view.getFloat32(4, true)).toBe(0);
    expect(view.getFloat32(8, true)).toBe(0);
    expect(view.getFloat32(12, true)).toBe(Math.fround(de.boundingRadius));
    expect(view.getFloat32(16, true)).toBe(Math.fround(de.boundingRadius * 2));
    expect(view.getFloat32(20, true)).toBe(Math.fround(BULB_STEP_SCALE));
    expect(view.getFloat32(24, true)).toBe(Math.fround(de.boundingRadius));
    expect(view.getFloat32(28, true)).toBe(1); // slowestSigma
    expect(view.getFloat32(32, true)).toBe(1); // stepCos
    expect(view.getFloat32(36, true)).toBe(0); // stepSin
    expect(view.getUint32(40, true)).toBe(1); // symOrder
    expect(view.getUint32(44, true)).toBe(1); // symPlane
    expect(view.getUint32(48, true)).toBe(1); // mapCount

    // The ONE place this wire differs from the escape packer's: there the
    // orbit's bailout ball WAS the marching ball, here the two are
    // different numbers and only the marching one may reach offset 12.
    expect(de.bailout).toBeGreaterThan(de.boundingRadius * 2);
    expect(view.getFloat32(12, true)).not.toBe(Math.fround(de.bailout));
  });

  it("packs maxDepth at offset 52 as BULB_ITERATIONS by default, overridden by run.maxDepth (the preview clamp door)", () => {
    const de = buildBulbDE([canonicalBulb()]);
    const def = new DataView(packBulbGpuParams(de, { itemCount: 1 }));
    expect(def.getUint32(52, true)).toBe(BULB_ITERATIONS);

    const clamped = new DataView(
      packBulbGpuParams(de, { itemCount: 1, maxDepth: 8 }),
    );
    expect(clamped.getUint32(52, true)).toBe(8);
  });

  it("defaults offset 204 (fogDensity) to 1 and round-trips a non-default", () => {
    const de = buildBulbDE([canonicalBulb()]);
    expect(
      new DataView(packBulbGpuParams(de, { itemCount: 1 })).getFloat32(
        204,
        true,
      ),
    ).toBe(1);
    expect(
      new DataView(
        packBulbGpuParams(de, { itemCount: 1, fogDensity: 0.35 }),
      ).getFloat32(204, true),
    ).toBe(Math.fround(0.35));
  });

  it("packs footprint at offset 68 as 0 even when run.footprint is passed — a forward loop has no cone-footprint depth cap", () => {
    const de = buildBulbDE([canonicalBulb()]);
    expect(
      new DataView(
        packBulbGpuParams(de, { itemCount: 1, footprint: 0.5 }),
      ).getFloat32(68, true),
    ).toBe(0);
  });

  it("packs hitFloorEps at offset 80 off the marching radius, default and overridden", () => {
    const de = buildBulbDE([canonicalBulb()]);
    expect(
      new DataView(packBulbGpuParams(de, { itemCount: 1 })).getFloat32(
        80,
        true,
      ),
    ).toBe(Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR));
    expect(
      new DataView(
        packBulbGpuParams(de, { itemCount: 1, hitFloor: 0.03 }),
      ).getFloat32(80, true),
    ).toBe(Math.fround(de.boundingRadius * 0.03));
  });

  it("packs the final transform as identity/1 at 96..156 — the bulb gate refuses final transforms, so nothing is ever eligible to fill it", () => {
    const de = buildBulbDE([canonicalBulb()]);
    const view = new DataView(packBulbGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(96, true)).toBe(1);
    expect(view.getFloat32(100, true)).toBe(0);
    expect(view.getFloat32(104, true)).toBe(0);
    expect(view.getFloat32(108, true)).toBe(0);
    expect(view.getFloat32(112, true)).toBe(0);
    expect(view.getFloat32(116, true)).toBe(1);
    expect(view.getFloat32(120, true)).toBe(0);
    expect(view.getFloat32(124, true)).toBe(0);
    expect(view.getFloat32(128, true)).toBe(0);
    expect(view.getFloat32(132, true)).toBe(0);
    expect(view.getFloat32(136, true)).toBe(1);
    expect(view.getFloat32(140, true)).toBe(0);
    expect(view.getFloat32(156, true)).toBe(1);
  });

  it("packs the forward map's m rows / t / bulbParams at the documented 208..271 offsets, a SCALED map keeping sigmaMax distinguishable from 1", () => {
    const de = buildBulbDE([scaledBulb()]);
    // Sanity pin on the fixture (bulb-de.test.ts owns buildBulbDE's own
    // correctness): sigmaMax must differ from 1 AND from the bailout, or
    // this test could not catch a dropped term or a 256/260 swap.
    expect(de.sigmaMax).toBeCloseTo(1.3, 12);
    expect(de.bailout).not.toBeCloseTo(de.sigmaMax, 6);

    const view = new DataView(packBulbGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(208, true)).toBe(Math.fround(de.m[0]));
    expect(view.getFloat32(212, true)).toBe(Math.fround(de.m[1]));
    expect(view.getFloat32(216, true)).toBe(Math.fround(de.m[2]));
    expect(view.getFloat32(220, true)).toBe(Math.fround(de.t[0]));
    expect(view.getFloat32(224, true)).toBe(Math.fround(de.m[3]));
    expect(view.getFloat32(228, true)).toBe(Math.fround(de.m[4]));
    expect(view.getFloat32(232, true)).toBe(Math.fround(de.m[5]));
    expect(view.getFloat32(236, true)).toBe(Math.fround(de.t[1]));
    expect(view.getFloat32(240, true)).toBe(Math.fround(de.m[6]));
    expect(view.getFloat32(244, true)).toBe(Math.fround(de.m[7]));
    expect(view.getFloat32(248, true)).toBe(Math.fround(de.m[8]));
    expect(view.getFloat32(252, true)).toBe(Math.fround(de.t[2]));
    expect(view.getFloat32(256, true)).toBe(Math.fround(de.sigmaMax));
    expect(view.getFloat32(260, true)).toBe(Math.fround(de.bailout));
    expect(view.getFloat32(264, true)).toBe(0); // packed-zero spare
    expect(view.getFloat32(268, true)).toBe(0); // packed-zero spare
  });

  it("appends the ground-plane block past the bulb variant block, and omitting it returns the base-size buffer byte for byte", () => {
    const de = buildBulbDE([scaledBulb()]);
    const gp: SurfaceGpuGroundPlane = {
      y: 0.125,
      fadeStart: 1.5,
      fadeEnd: 4.5,
      ballCenter: [0.25, -0.5, 0.75],
      ballRadius: 1.25,
      albedo: [0.375, 0.625, 0.875],
    };
    const plain = new Uint8Array(packBulbGpuParams(de, { itemCount: 2 }));
    const buf = packBulbGpuParams(de, { itemCount: 2 }, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_PLANE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS_BYTES)).toEqual(plain);
    const view = new DataView(buf);
    expect(view.getFloat32(256, true)).toBe(Math.fround(de.sigmaMax));
    expect(view.getFloat32(260, true)).toBe(Math.fround(de.bailout));
    expect(view.getFloat32(288, true)).toBe(Math.fround(gp.y));
    expect(view.getFloat32(300, true)).toBe(Math.fround(gp.ballRadius));
    expect(view.getFloat32(320, true)).toBe(Math.fround(gp.albedo[0]));

    expect(
      new Uint8Array(packBulbGpuParams(de, { itemCount: 2 }, null)),
    ).toEqual(plain);
  });
});

describe("surfaceDeKernelWgsl bulb core (core)", () => {
  it("throws when combined with a fold-final lens or the balloon — the bulb gate refuses finals, and the solid's interior reaches the ball center", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "bulb", lens: true })),
    ).toThrow(/bulb core cannot take a fold-final lens/);
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "bulb", balloon: true })),
    ).toThrow(/balloon\+bulb/);
  });

  it("still validates width and workgroupSize, even though the forward loop ignores both", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "bulb", width: 0 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "bulb", workgroupSize: 0 })),
    ).toThrow();
  });

  it("mode 'eval' emits the forward power loop once, declares the bulb* uniform fields, and carries none of the descent or escape-fold markers", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "bulb" }),
    );
    expect(wgsl).toContain("fn evalQueries");
    expect(
      wgsl.split("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)").length,
    ).toBe(2);
    expect(wgsl.split("fn bulbPow8(").length).toBe(2);
    expect(wgsl).toContain("bulbM0: vec3f");
    expect(wgsl).toContain("bulbT0: f32");
    expect(wgsl).toContain("bulbParams: vec4f");
    for (const marker of [
      "@binding(1)",
      "struct GpuMap",
      "mapApply",
      "stepSector",
      "frontierIx",
      "fcX",
      "refinedCert",
      "surfaceDECore",
      "escParams",
    ]) {
      expect(wgsl).not.toContain(marker);
    }
  });

  it("carries the three terms an identity-map fixture cannot see: the sigma seed, the sigma floor, and the ln|y| clamp", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "bulb" }),
    );
    // dr seeds at sigma_max(M), not 1 — dy0/dp IS M.
    expect(wgsl).toContain("var dr = sigma;");
    // ...and the trailing + sigma is escape-de.ts's + 1 through M, which
    // also floors dr (8|y|^7 shrinks wherever |y| < 1).
    expect(wgsl).toContain(
      "dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;",
    );
    // The estimate reads |y| — the PRE-power vector — through the Boettcher
    // log form, clamped below 1 so a converging orbit never marches the
    // tracer backwards.
    expect(wgsl).toContain("return 0.5 * r * log(r) / dr;");
    expect(wgsl).toContain("if (r <= 1.0) {");
  });

  it("mode 'march' keeps the same absence set, and rays 'unproject' composes normally with ShadeParams at binding 4", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "bulb" }),
    );
    expect(wgsl).toContain("fn marchRays");
    for (const marker of [
      "@binding(1)",
      "struct GpuMap",
      "mapApply",
      "frontierIx",
      "refinedCert",
      "surfaceDECore",
    ]) {
      expect(wgsl).not.toContain(marker);
    }

    const unprojected = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "bulb", rays: "unproject" }),
    );
    expect(unprojected).toContain("shade.invProjView");
    expect(unprojected).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
  });

  it("mode 'shade' emits the bulb hit-info once, with the POWER map's continuous escape count as trap, over the full shading interface", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "bulb" }),
    );
    expect(wgsl).toContain("fn shadeRays");
    expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
    // The power map's smooth iteration count, NOT the fold arm's
    // constant-factor log(r/R)/log(growth): r is raised to the power each
    // step, so the fraction is log(log r / log R)/log n.
    expect(wgsl).toContain(
      "escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);",
    );
    expect(wgsl).toContain("(f32(escapedAt) - escFrac) / f32(params.maxDepth)");
    // One bulbPow8, shared by the value body and the hit-info body.
    expect(wgsl.split("fn bulbPow8(").length).toBe(2);
    expect(wgsl).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<u32>;",
    );
    expect(wgsl).not.toContain("fn surfaceDEProbe");
  });

  it("ignores width, sharedFrontier, bnbStage2 and shadeDeWidth — all producing identical source", () => {
    const base = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "bulb", width: 4 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "bulb", width: 12 }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "bulb", sharedFrontier: true }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "bulb", bnbStage2: true }),
      ),
    ).toBe(base);

    const shadeBase = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "bulb" }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core: "bulb", shadeDeWidth: 1 }),
      ),
    ).toBe(shadeBase);
    expect(surfaceGpuWorkgroupBytes({ ...kernelOpts({ core: "bulb" }) })).toBe(
      0,
    );
  });

  it("composes with the ground plane, appending the plane block after the bulb variant block", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "bulb", groundPlane: true }),
    );
    expect(wgsl).toContain("bulbParams: vec4f,");
    expect(wgsl).toContain("groundY: f32,");
    expect(wgsl).toContain("fn shadeGroundPlane(");
  });
});

describe("packMengerGpuParams", () => {
  const constructionOf = (
    authored: MengerTwistAuthored,
  ): MengerTwistConstruction => {
    const resolution = resolveMengerTwist(authored);
    if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
    return resolution.construction;
  };
  const de = buildMengerDE(
    constructionOf({ levels: 4, rotation: [0, -0.9272952180016122, 0] }),
  );

  it("packs the construction's own box ball as bounding/visible radius — twist-independent, the isometry argument", () => {
    const view = new DataView(packMengerGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(12, true)).toBe(Math.fround(Math.sqrt(3)));
    expect(view.getFloat32(16, true)).toBe(Math.fround(Math.sqrt(3) * 2));
    expect(view.getFloat32(24, true)).toBe(Math.fround(Math.sqrt(3)));
  });

  it("packs MENGER_STEP_SCALE at 20 and the LEVEL BUDGET at maxDepth, preview-clamped by run.maxDepth", () => {
    const def = new DataView(packMengerGpuParams(de, { itemCount: 1 }));
    expect(def.getFloat32(20, true)).toBe(Math.fround(MENGER_STEP_SCALE));
    expect(def.getUint32(52, true)).toBe(4);
    const clamped = new DataView(
      packMengerGpuParams(de, { itemCount: 1, maxDepth: 2 }),
    );
    expect(clamped.getUint32(52, true)).toBe(2);
  });

  it("packs the twist rows in the escape interleave at 208..255 and the (levels, flag, 0, 0) word at 256", () => {
    const view = new DataView(packMengerGpuParams(de, { itemCount: 1 }));
    const m = de.twistM;
    expect(view.getFloat32(208, true)).toBe(Math.fround(m[0]));
    expect(view.getFloat32(212, true)).toBe(Math.fround(m[1]));
    expect(view.getFloat32(216, true)).toBe(Math.fround(m[2]));
    // The twistB lanes: b = R·off (offset 0 here → zero lanes).
    expect(view.getFloat32(220, true)).toBe(0);
    expect(view.getFloat32(236, true)).toBe(0);
    expect(view.getFloat32(252, true)).toBe(0);
    expect(view.getFloat32(256, true)).toBe(Math.fround(4));
    expect(view.getFloat32(260, true)).toBe(1);
    expect(view.getFloat32(264, true)).toBe(0);
    expect(view.getFloat32(268, true)).toBe(0);
    // The 272..287 padF slot stays zero — the shared plane block's parity.
    expect(view.getFloat32(272, true)).toBe(0);
  });

  it("flags a trivial twist 0 — the classic sponge skips the identity mat-vec value-exactly", () => {
    const classic = buildMengerDE(
      constructionOf({ levels: 4, rotation: [0, 0, 0] }),
    );
    const view = new DataView(packMengerGpuParams(classic, { itemCount: 1 }));
    expect(view.getFloat32(260, true)).toBe(0);
    // The rows still pack the identity — the construction, always live.
    expect(view.getFloat32(208, true)).toBe(1);
    expect(view.getFloat32(228, true)).toBe(1);
    expect(view.getFloat32(248, true)).toBe(1);
  });

  it("packs the ground plane at the frozen 288 and refuses a shape trap and tiling", () => {
    const gp: SurfaceGpuGroundPlane = {
      y: -1.5,
      fadeStart: 2,
      fadeEnd: 6,
      ballRadius: 2,
      ballCenter: [0, 0, 0],
      albedo: [0.5, 0.5, 0.5],
    };
    const buf = packMengerGpuParams(de, { itemCount: 1 }, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_PLANE_BYTES);
    const plain = new Uint8Array(packMengerGpuParams(de, { itemCount: 1 }));
    const withPlane = new Uint8Array(buf);
    let identical = true;
    for (let i = 0; i < plain.length; i++) {
      if (plain[i] !== withPlane[i]) {
        identical = false;
        break;
      }
    }
    expect(identical).toBe(true);
    expect(() =>
      packMengerGpuParams(de, { itemCount: 1 }, null, {
        geometry: false,
        geometryLevelMin: 0,
        geometryLevelMax: 0,
        inverseNorm: 1,
        normalized: true,
        enabled: true,
        band: [0, 1],
        mode: "color",
        shape: { kind: "sphere", radius: 1 },
        pose: [0, 0, 0],
      } as never),
    ).toThrow(/shape trap/);
    expect(() =>
      packMengerGpuParams(de, { itemCount: 1 }, null, null, {
        kind: "unknown",
      } as never),
    ).toThrow(/tiling/);
  });

  it("throws on a nonzero footprint — the carve chain is bounded work", () => {
    expect(() =>
      packMengerGpuParams(de, { itemCount: 1, footprint: 0.5 }),
    ).toThrow(/footprint/);
  });
});

describe("packMenger4GpuParams", () => {
  const constructionOf = (
    authored: MengerTwistAuthored,
  ): MengerTwistConstruction => {
    const resolution = resolveMengerTwist(authored);
    if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
    return resolution.construction;
  };
  const de = buildMengerDE4(
    constructionOf({
      levels: 4,
      rotation: [0, -0.9272952180016122, 0],
      w: { rotation: { xw: 0.3 } },
    }),
  );
  const view4: SurfaceGpu4View = {
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    w0: 0,
    sliceHalfW: 0,
  };

  it("packs the box ball radius 2 as bounding/visible radius and the slice-adjusted march gate", () => {
    const view = new DataView(
      packMenger4GpuParams(de, view4, { itemCount: 1 }),
    );
    expect(view.getFloat32(12, true)).toBe(Math.fround(2));
    expect(view.getFloat32(16, true)).toBe(Math.fround(4));
    expect(view.getFloat32(24, true)).toBe(Math.fround(2));
  });

  it("packs the twist's SO(4) rows at 480..543, the offset at 544..559, and the (levels, flag, 0, 0) word at 464", () => {
    const view = new DataView(
      packMenger4GpuParams(de, view4, { itemCount: 1 }),
    );
    const m = de.twistM;
    for (let i = 0; i < 4; i++) {
      expect(view.getFloat32(480 + i * 16, true)).toBe(Math.fround(m[i * 4]));
      expect(view.getFloat32(484 + i * 16, true)).toBe(
        Math.fround(m[i * 4 + 1]),
      );
      expect(view.getFloat32(488 + i * 16, true)).toBe(
        Math.fround(m[i * 4 + 2]),
      );
      expect(view.getFloat32(492 + i * 16, true)).toBe(
        Math.fround(m[i * 4 + 3]),
      );
    }
    expect(view.getFloat32(544, true)).toBe(0);
    expect(view.getFloat32(560, true)).toBe(0);
    expect(view.getFloat32(464, true)).toBe(Math.fround(4));
    expect(view.getFloat32(468, true)).toBe(1);
    // Sized to the lens4 block, so the shared plane block keeps 576.
    expect(SURFACE_GPU_PARAMS4_ESCAPE_BYTES).toBe(576);
  });

  it("throws on a nonzero sliceHalfW — the carve estimator has no segment cover", () => {
    expect(() =>
      packMenger4GpuParams(de, { ...view4, sliceHalfW: 0.1 }, { itemCount: 1 }),
    ).toThrow(/slab/);
  });

  it("packs the ground plane at the frozen 576", () => {
    const gp: SurfaceGpuGroundPlane = {
      y: -2.5,
      fadeStart: 2,
      fadeEnd: 6,
      ballRadius: 3,
      ballCenter: [0, 0, 0],
      albedo: [0.5, 0.5, 0.5],
    };
    const buf = packMenger4GpuParams(de, view4, { itemCount: 1 }, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_PLANE_BYTES);
  });
});
