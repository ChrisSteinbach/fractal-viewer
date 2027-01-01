import { surfaceFragmentFor } from "./surface-material-assembler";
import type { Transform } from "../shape/types";
import { createSurfaceMaterial } from "./surface-material";
import { buildEscapeDE, ESCAPE_TIME_RADIUS } from "../distance/escape-de";
import {
  setEscapeSystem,
  setBulbSystem,
} from "./surface-material-escape-system";
import { black, de3, map3, countOccurrences } from "./surface-material.fixture";
import type * as THREE from "three";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import {
  buildBulbDE,
  BULB_ITERATIONS,
  BULB_STEP_SCALE,
} from "../distance/bulb-de";

describe("SURFACE_ESCAPE orbit trap", () => {
  it("normalizes the escape count by the PASS budget, so a chain reaches the same ramp a single map does", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // uMaxDepth, never uMaxDepth * uMapCount: escapedAt counts single-link
    // steps and an orbit escapes after a handful of them however long the
    // chain is, so a step-budget denominator shrank the reachable slice of
    // the palette with every link added.
    expect(resolved).toContain(
      "trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);",
    );
    expect(resolved).not.toContain("escFrac) / float(steps)");
  });

  it("keeps the step BUDGET as the loop bound and the escaped test, which are per-link quantities", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // Only the trap's denominator moved: the orbit still runs uMaxDepth
    // passes of the whole chain, and "did it escape" still compares
    // against that same step count. (The power links split the growth
    // guard out into the two interpolant arms below it; the escape test
    // itself is unmoved.)
    expect(resolved).toContain("int steps = uMaxDepth * n;");
    expect(resolved).toContain("if (escapedAt < steps) {");
    expect(resolved).toContain("} else if (growth > 1.0) {");
  });

  it("normalizes the same way the bulb arm always has — one convention across both forward-orbit variants", () => {
    const escape = surfaceFragmentFor(1, 0);
    const bulb = surfaceFragmentFor(0, 0, 0, 0, 1);
    const line =
      "trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);";
    expect(escape).toContain(line);
    expect(bulb).toContain(line);
  });
});

describe("SURFACE_ESCAPE variant packing, one uniform slot per chain link", () => {
  /** A three-link chain whose links genuinely differ — fold kind, weight,
   * matrix and translation all vary — plus one inactive (weight 0) map, so
   * uMapCount can be shown to count LINKS rather than document transforms.
   * The chain mirror's own lesson: identical links make every packing
   * mutation pass vacuously, so no two links here share a fold kind, a
   * weight or a
   * matrix. */
  function chain(): Transform[] {
    return [
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
      {
        id: 1,
        position: [-0.1, 0.5, 0.2],
        rotation: [0.3, 0.7, -0.2],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1.6 }],
      },
      {
        id: 2,
        position: [0, 0.2, -0.3],
        rotation: [0, 0, 0],
        scale: [2, 2, 2],
        variations: [{ type: "spherefold", weight: 1.2 }],
      },
      {
        // Inactive: a document transform that must NOT reach the chain.
        id: 3,
        position: [9, 9, 9],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
        weight: 0,
      },
    ];
  }

  it("setEscapeSystem packs each link's own matrix, translation, fold kind, weight and derivGrowth into its slot, with uMapCount the LINK count", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE(chain());
    expect(de.links).toHaveLength(3); // 4 document transforms, one inactive.
    // The fixture's own guarantee: no two links share a matrix, or the
    // per-slot assertions below would still pass with every link written
    // into slot 0.
    expect(de.links[0].m).not.toEqual(de.links[1].m);
    expect(de.links[1].m).not.toEqual(de.links[2].m);

    setEscapeSystem(material, de, black);

    const u = material.uniforms;
    const escM = u.uEscM.value as THREE.Matrix3[];
    const escT = u.uEscT.value as THREE.Vector3[];
    const escParams = u.uEscParams.value as THREE.Vector4[];
    de.links.forEach((link, i) => {
      const m = link.m;
      // Row-major m packed column-major — the uFinalInvM/uSymStepBack
      // transpose convention (surface-material-4d.test.ts's own pin).
      expect(Array.from(escM[i].elements)).toEqual([
        m[0],
        m[3],
        m[6],
        m[1],
        m[4],
        m[7],
        m[2],
        m[5],
        m[8],
      ]);
      expect([escT[i].x, escT[i].y, escT[i].z]).toEqual(link.t);
      expect(escParams[i].x).toBe(link.kind);
      expect(escParams[i].y).toBe(link.w);
      expect(escParams[i].z).toBe(link.derivGrowth);
    });
    expect(u.uMapCount.value).toBe(3);
  });

  it("packs each escape link's forward post in the same conditional block", () => {
    const transforms = chain();
    transforms[0].post = {
      m: [2, 3, 5, 7, 11, 13, 17, 19, 23],
      t: [29, 31, 37],
    };
    const material = createSurfaceMaterial();
    setEscapeSystem(material, buildEscapeDE(transforms), black);
    expect(material.defines.SURFACE_POST).toBe(1);
    expect(material.fragmentShader).toContain("applyMapPost(li, prm.y * y)");
    const packed = (material.uniformsGroups[0].uniforms[0] as THREE.Uniform)
      .value as Float32Array;
    expect(Array.from(packed.slice(0, 16))).toEqual([
      2, 7, 17, 0, 3, 11, 19, 0, 5, 13, 23, 0, 29, 31, 37, 1,
    ]);
  });

  it("resets the shared pattern-frame bound center when switching from an off-center IFS", () => {
    const material = createSurfaceMaterial();
    const centered = de3([map3()]);
    setSurfaceSystem(material, { ...centered, boundCenter: [0.5, -1.25, 2] }, [
      black,
    ]);
    const center = material.uniforms.uBoundCenter.value as THREE.Vector3;
    expect(center.toArray()).toEqual([0.5, -1.25, 2]);

    setEscapeSystem(material, buildEscapeDE(chain()), black);
    expect(center.toArray()).toEqual([0, 0, 0]);
  });

  it("packs the kaleidoscope's own order and plane, and leaves uSymStep inert — never the descent's precomputed sector step", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE(chain(), null, { order: 5, plane: "xy" });
    setEscapeSystem(material, de, black);
    const u = material.uniforms;
    expect(u.uSymOrder.value).toBe(5);
    // yz=0, xz=1, xy=2 — the frozen SYM_PLANE_CODE convention pinned above
    // for setSurfaceSystem; setEscapeSystem reads the same table.
    expect(u.uSymPlane.value).toBe(2);
    expect((u.uSymStep.value as THREE.Vector2).x).toBe(1);
    expect((u.uSymStep.value as THREE.Vector2).y).toBe(0);
  });

  it("reaches foldQuerySector in the emitted GLSL, applied ONCE before the orbit and never inside the step loop", () => {
    const resolved = surfaceFragmentFor(1, 0);
    expect(resolved).toContain("vec3 foldQuerySector(vec3 p) {");
    expect(resolved).toContain("float a = uSymPlane == 0 ? p.y : p.x;");
    expect(resolved).toContain(
      "float sector = 6.283185307179586 / float(uSymOrder);",
    );

    // Both orbit-running overloads (the cutoff form and the hit-info form)
    // seed from exactly one call ahead of their own loop — the escape set
    // of v <- F(v) + p only inherits a rotation the SEED carries, never
    // one reapplied mid-orbit (the module's own foldQuerySector comment).
    const callSite = "vec3 q = foldQuerySector(p);";
    const loopHead = "for (int i = 0; i < steps; i++) {";
    expect(countOccurrences(resolved, callSite)).toBe(2);
    expect(countOccurrences(resolved, loopHead)).toBe(2);

    let from = 0;
    for (let i = 0; i < 2; i++) {
      const callIdx = resolved.indexOf(callSite, from);
      const loopIdx = resolved.indexOf(loopHead, from);
      // Both bodies end on the estimate-form switch, which is the last
      // statement either one runs.
      const bodyEnd = resolved.indexOf("return uEscLogForm == 0", loopIdx);
      expect(bodyEnd).toBeGreaterThan(loopIdx);
      expect(loopIdx).toBeGreaterThan(callIdx);
      expect(resolved.slice(loopIdx, bodyEnd)).not.toContain("foldQuerySector");
      from = bodyEnd;
    }
  });

  it("strips every escape token from every other variant while the flag is off — the byte-identity mechanism", () => {
    // escape has no default (unlike balloon/plane/bulb), so every caller in
    // this file passes it explicitly — there is no "omitted" form to check,
    // unlike the other three arms' byte-identity tests.
    for (const [lens, balloon, plane, bulb] of [
      [0, 0, 0, 0],
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ] as const) {
      const resolved = surfaceFragmentFor(0, lens, balloon, plane, bulb);
      expect(resolved).not.toContain("uEscM");
      expect(resolved).not.toContain("uEscT");
      expect(resolved).not.toContain("uEscParams");
      expect(resolved).not.toContain("foldQuerySector");
      expect(resolved).not.toContain("#if SURFACE_ESCAPE");
    }
  });

  it("packs slot 0 from the DE's own head-link ballast fields — EscapeDE still extends EscapeLink, and this redundancy is what surface-de-gpu.test.ts's params-block pin checks on the WGSL side", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE(chain());
    setEscapeSystem(material, de, black);
    const u = material.uniforms;
    const m0 = (u.uEscM.value as THREE.Matrix3[])[0];
    expect(Array.from(m0.elements)).toEqual([
      de.m[0],
      de.m[3],
      de.m[6],
      de.m[1],
      de.m[4],
      de.m[7],
      de.m[2],
      de.m[5],
      de.m[8],
    ]);
    const t0 = (u.uEscT.value as THREE.Vector3[])[0];
    expect([t0.x, t0.y, t0.z]).toEqual(de.t);
    const p0 = (u.uEscParams.value as THREE.Vector4[])[0];
    expect(p0.x).toBe(de.kind);
    expect(p0.y).toBe(de.w);
    expect(p0.z).toBe(de.derivGrowth);
  });
});

describe("SURFACE_ESCAPE cross-family links", () => {
  /** A fold-only chain: the shape that predates the power links, which
   * must keep the linear
   * estimate form to the bit. */
  function foldChain(): Transform[] {
    return [
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
      {
        id: 1,
        position: [-0.1, 0.5, 0.2],
        rotation: [0.3, 0.7, -0.2],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1.6 }],
      },
    ];
  }

  /** The same chain with its tail link swapped for the triplex power —
   * the cross-family shape the power link exists for. A LONE power map is
   * refused by the gate (the Mandelbulb render owns it), so the fold link
   * ahead of it is load-bearing, not decoration. */
  function powerChain(): Transform[] {
    const maps = foldChain();
    maps[1].variations = [{ type: "bulb", weight: 1 }];
    return maps;
  }

  it("packs uEscLogForm 0 for a fold-only chain and 1 for one carrying a power link", () => {
    const material = createSurfaceMaterial();

    // The default is the linear form, so a material that never sees an
    // escape system reads the fold-only behaviour.
    expect(material.uniforms.uEscLogForm.value).toBe(0);

    const folds = buildEscapeDE(foldChain());
    expect(folds.logEstimate).toBe(false);
    setEscapeSystem(material, folds, black);
    expect(material.uniforms.uEscLogForm.value).toBe(0);

    const powers = buildEscapeDE(powerChain());
    expect(powers.logEstimate).toBe(true);
    setEscapeSystem(material, powers, black);
    expect(material.uniforms.uEscLogForm.value).toBe(1);

    // And BACK: a later fold-only chain must clear the flag, or it would
    // read the Boettcher form off a linear orbit — the stale-uniform bug
    // this packer's every other field is written to avoid.
    setEscapeSystem(material, buildEscapeDE(foldChain()), black);
    expect(material.uniforms.uEscLogForm.value).toBe(0);
  });

  it("packs the chain twist's rows + offset + flag, and clears them back for an untwisted chain", () => {
    const material = createSurfaceMaterial();
    // Default: flag 0 — the untwisted behaviour a material that never
    // sees a twist reads.
    expect(material.uniforms.uEscTwist.value).toBe(0);

    const twoLinks: Transform[] = [
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0.3, 0],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1.6 }],
      },
    ];
    const twisted = buildEscapeDE(twoLinks, null, undefined, {
      rotation: [0.1, 0.2, 0.3],
      offset: [0.4, 0.5, 0.6],
    });
    setEscapeSystem(material, twisted, black);
    expect(material.uniforms.uEscTwist.value).toBe(1);
    // Rows packed column-major — the escM slots' Matrix3 convention.
    const m = twisted.twistM!;
    expect(
      Array.from(
        (material.uniforms.uEscTwistM.value as THREE.Matrix3).elements,
      ),
    ).toEqual([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
    const b = material.uniforms.uEscTwistB.value as THREE.Vector3;
    expect([b.x, b.y, b.z]).toEqual(twisted.twistB);
    // The marching ball grown by |b|; the per-step bailout stays the
    // constant the set is defined by.
    expect(material.uniforms.uBoundingRadius.value).toBe(
      twisted.boundingRadius,
    );
    expect(material.uniforms.uEscapeRadius.value).toBe(ESCAPE_TIME_RADIUS);

    // And BACK: a later untwisted chain must clear the flag and reset the
    // rows — the stale-uniform bug this packer's every other field is
    // written to avoid.
    setEscapeSystem(material, buildEscapeDE(twoLinks), black);
    expect(material.uniforms.uEscTwist.value).toBe(0);
    expect(
      Array.from(
        (material.uniforms.uEscTwistM.value as THREE.Matrix3).elements,
      ),
    ).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const cleared = material.uniforms.uEscTwistB.value as THREE.Vector3;
    expect([cleared.x, cleared.y, cleared.z]).toEqual([0, 0, 0]);
  });

  it("emits the twist's conditional wrap + anchor hoist in both orbit bodies, and the per-step bailout reads uEscapeRadius", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // Both orbit-running overloads carry the hoist + the conditional.
    const anchor = "vec3 twistAnchor = uEscTwist != 0";
    const wrap = "v = uEscTwistM * fOut + twistAnchor;";
    expect(resolved.split(anchor).length - 1).toBe(2);
    expect(resolved.split(wrap).length - 1).toBe(2);
    // The untwisted else runs the original line verbatim.
    expect(resolved.split("v = fOut + q;").length - 1).toBe(2);
    // The value body's per-step ORBIT BAILOUT, not the twist-grown
    // marching ball; the hit-info body deliberately keeps
    // uBoundingRadius — its rings/sheets/escFrac normalize by the grown
    // ball, which the WGSL hit-info and the CPU carrier sample test too.
    expect(resolved.split("if (r > uEscapeRadius) {").length - 1).toBe(1);
    expect(resolved.split("if (r > uBoundingRadius) {").length - 1).toBe(1);
  });

  it("reads the terminal radius through the flag in BOTH bodies, never through the link that terminated", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // The value form and the hit-info form both end on the same switch:
    // 0.5*r*ln r is continuous in r, so the flag moves no seam across the
    // surface, where a per-link choice would put a step wherever a chain
    // changed which kind escaped.
    expect(countOccurrences(resolved, "return uEscLogForm == 0")).toBe(2);
    expect(
      countOccurrences(resolved, "r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr"),
    ).toBe(2);
    expect(countOccurrences(resolved, "uniform int uEscLogForm;")).toBe(1);
  });

  it("guards the fold dispatch behind kind < 4, so a power kind cannot fall through both negative tests", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // The whole hazard in one assertion: kind 4 satisfies BOTH != 2 and
    // != 1, so without the guard a bulb link would run the box fold and
    // the sphere fold and then the power on top of them.
    expect(countOccurrences(resolved, "if (kind < 4) {")).toBe(2);
    expect(countOccurrences(resolved, "} else if (kind == 4) {")).toBe(2);
    // Both power branches compute their local factor BEFORE overwriting
    // y — the oracle's own order, and the one way to get this wrong that
    // still renders something.
    expect(
      countOccurrences(
        resolved,
        "localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));\n        y = bulbPow8(y, r2y);",
      ),
    ).toBe(2);
    expect(
      countOccurrences(
        resolved,
        "localL = 2.0 * length(y);\n        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);",
      ),
    ).toBe(2);
  });

  it("interpolates a power-terminated orbit's escape count the POWER map's way, off the DEGREE of the link that produced the radius", () => {
    const resolved = surfaceFragmentFor(1, 0);
    // A pre-scaled power link routinely has growth = |w|*sigma_max below
    // 1, so the constant-factor guard fires and escFrac falls to 0 — the
    // raw integer step function, the palette confetti, through the back
    // door. The degree is tracked per step beside growth.
    expect(resolved).toContain(
      "lastPower = kind == 4 ? 8.0 : (kind == 5 ? 2.0 : 0.0);",
    );
    expect(resolved).toContain(
      "escFrac = clamp(log(log(r) / log(uBoundingRadius)) / log(lastPower), 0.0, 1.0);",
    );
    // ...and the fold arm survives underneath it, unchanged.
    expect(resolved).toContain(
      "escFrac = clamp(log(r / uBoundingRadius) / log(growth), 0.0, 1.0);",
    );
    // The power arm is the SURFACE_BULB arm's own expression with the
    // link's degree in place of its literal 8.
    expect(surfaceFragmentFor(0, 0, 0, 0, 1)).toContain(
      "escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);",
    );
  });

  it("emits the bulb arm's bulbPow8 character for character, which is what keeps the duplicate from drifting", () => {
    // The two forward-orbit arms are ALTERNATIVES — surfaceFragmentFor
    // refuses the pair — so a chain link of kind 4 cannot call the bulb
    // arm's definition and the escape arm carries its own copy. Both
    // mirror variations.ts's triplexPow8; this is the pin that makes a
    // one-sided edit to either fail here rather than in a browser.
    const body = (src: string): string => {
      const start = src.indexOf("  vec3 bulbPow8(vec3 y, float r2) {");
      expect(start).toBeGreaterThan(-1);
      const end = src.indexOf("\n  }\n", start);
      expect(end).toBeGreaterThan(start);
      return src.slice(start, end + 4);
    };
    const escape = body(surfaceFragmentFor(1, 0));
    const bulb = body(surfaceFragmentFor(0, 0, 0, 0, 1));
    expect(escape).toBe(bulb);
    // The extracted text is the whole function, not a prefix that would
    // match on any two shaders declaring it.
    expect(escape).toContain("return vec3(rho * s * u8, rho * s * v8, vz);");
    expect(countOccurrences(surfaceFragmentFor(1, 0), "vec3 bulbPow8(")).toBe(
      1,
    );
  });
});

describe("SURFACE_BULB variant", () => {
  /** The classic Mandelbulb shape `analyzeBulbSystem` admits, with a
   * NON-UNIT uniform scale so `sigmaMax` is a value distinguishable from
   * 1 — dropping either of the estimator's two `sigma_max(M)` terms is a
   * bit-exact no-op on an identity or rotation map. */
  function scaledBulb(): Transform {
    return {
      id: 0,
      position: [0.05, -0.1, 0.02],
      rotation: [0, 0, 0],
      scale: [1.3, 1.3, 1.3],
      variations: [{ type: "bulb", weight: 1 }],
    };
  }

  it("strips every bulb token from every other variant while the flag is off — the byte-identity mechanism", () => {
    for (const [escape, lens, balloon] of [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
      [1, 0, 1],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, balloon, 0, 0);
      expect(resolved).not.toContain("uBulb");
      // bulbPow8 is the ONE exception, and only for the escape arm: a
      // chain link of kind 4 applies the triplex power, and the two
      // forward-orbit arms are alternatives, so the escape arm carries
      // its own copy of the function rather than reading this one. The
      // descent variants still see neither.
      if (escape === 0) {
        expect(resolved).not.toContain("bulbPow8");
      }
      // The arm is resolved away entirely — only the shipped shader's own
      // "closes SURFACE_BULB's #else arm" commentary names it.
      expect(resolved).not.toContain("#if SURFACE_BULB");
      // The bulb arg omitted must resolve to the same explicit-0 source.
      expect(surfaceFragmentFor(escape, lens, balloon, 0)).toBe(resolved);
    }
  });

  it("replaces the descent bodies wholesale with the forward power orbit, leaving no unresolved variant conditional and a source far under the Mesa cliff", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 0, 1);
    expect(resolved).toContain("vec3 bulbPow8(vec3 y, float r2)");
    expect(resolved).toContain("uniform vec4 uBulbParams;");
    // Three overloads (cutoff form, no-arg form, hit form) and none of
    // the inverse-descent machinery.
    expect(countOccurrences(resolved, "float surfaceDE(")).toBe(3);
    expect(resolved).not.toContain("fcQ");
    expect(resolved).not.toContain("surfaceDECore");
    // The escape variant's own forward loop is gone too — the uEsc*
    // uniforms are declared unconditionally, its BODY is not.
    expect(resolved).not.toContain("uEscParams.z * localL * dr");
    expect(resolved).not.toContain("#if SURFACE_BULB");
    expect(resolved).not.toContain("#if SURFACE_ESCAPE");
    expect(resolved).not.toContain("#if SURFACE_FOLD_LENS");
    // The affine/folds split stays a driver-side conditional.
    expect(resolved).toContain("#if SURFACE_FOLDS");
    // The per-map POST-AFFINE stage added ~250 resolved bytes (one
    // un-post line per descent site + the two uniforms), and the chain
    // twist's pair added ~700 more (two uniforms + the step-affine
    // branch in both orbit bodies) — still roughly half the ~80KB Mesa
    // cliff the margin guards.
    expect(resolved.length).toBeLessThan(43 * 1024);
  });

  it("carries the three terms an identity-map fixture cannot see: the sigma seed, the sigma floor, and the ln|y| clamp", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 0, 1);
    // dr seeds at sigma_max(M), not 1 — dy0/dp IS M.
    expect(resolved).toContain("float dr = sigma;");
    // ...and the recurrence's trailing + sigma is escape-de.ts's + 1
    // carried through M, which also floors dr.
    expect(resolved).toContain(
      "dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;",
    );
    // A converging orbit reaches |y| < 1, where ln|y| is negative and a
    // negative estimate marches the tracer backwards.
    expect(
      countOccurrences(resolved, "r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr"),
    ).toBe(2);
  });

  it("interpolates the escape count the POWER map's way, never the fold arm's constant-factor way", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 0, 1);
    // r -> r^n each step, so the smooth iteration count's fraction is
    // log(log r / log R)/log n — the fold arm's log(r/R)/log(growth)
    // models a constant expansion factor and is wrong here.
    expect(resolved).toContain(
      "escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);",
    );
    expect(resolved).not.toContain("log(r / uBoundingRadius)");
    expect(resolved).toContain(
      "trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);",
    );
  });

  it("refuses to compile alongside the escape variant — each replaces the descent bodies wholesale", () => {
    expect(() => surfaceFragmentFor(1, 0, 0, 0, 1)).toThrow(RangeError);
  });

  it("composes with the ground plane, the classic floor an escape-family object sits on", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 1, 1);
    expect(resolved).toContain("shadeGroundPlane");
    expect(resolved).toContain("uBulbParams");
    // The per-map POST-AFFINE stage added ~250 resolved bytes (one
    // un-post line per descent site + the two uniforms) — still half
    // the ~80KB Mesa cliff the margin guards.
    expect(resolved.length).toBeLessThan(41 * 1024);
  });

  it("setBulbSystem packs the DE onto the bulb uniforms and flips the variant, with the ORBIT bailout kept off the marching radius", () => {
    const material = createSurfaceMaterial();
    const de = buildBulbDE([scaledBulb()]);
    setBulbSystem(material, de, [0.2, 0.4, 0.6]);

    expect(material.defines.SURFACE_BULB).toBe(1);
    expect(material.defines.SURFACE_ESCAPE).toBe(0);
    expect(material.defines.SURFACE_FOLDS).toBe(0);
    expect(material.fragmentShader).toContain("bulbPow8");

    const u = material.uniforms;
    const params = u.uBulbParams.value as THREE.Vector4;
    expect(params.x).toBeCloseTo(de.sigmaMax, 12);
    expect(params.y).toBeCloseTo(de.bailout, 12);
    // A uniformly scaled map has sigmaMax = the scale, so the fixture
    // actually exercises the terms the identity map hides.
    expect(de.sigmaMax).toBeCloseTo(1.3, 12);
    // The marching ball is the QUERY-space radius, NOT the orbit's
    // bailout — the one place this wire differs from the escape mode's,
    // where the two were the same number.
    expect(u.uBoundingRadius.value).toBeCloseTo(de.boundingRadius, 12);
    expect(u.uVisibleRadius.value).toBeCloseTo(de.boundingRadius, 12);
    expect(de.bailout).toBeGreaterThan(de.boundingRadius * 2);
    expect(u.uMaxDepth.value).toBe(BULB_ITERATIONS);
    expect(u.uStepScale.value).toBe(BULB_STEP_SCALE);
    expect(u.uMapCount.value).toBe(1);
    expect(u.uSymOrder.value).toBe(1);
  });

  it("resets the shared pattern-frame bound center when switching from an off-center IFS", () => {
    const material = createSurfaceMaterial();
    const centered = de3([map3()]);
    setSurfaceSystem(material, { ...centered, boundCenter: [0.5, -1.25, 2] }, [
      black,
    ]);
    const center = material.uniforms.uBoundCenter.value as THREE.Vector3;

    setBulbSystem(material, buildBulbDE([scaledBulb()]), black);
    expect(center.toArray()).toEqual([0, 0, 0]);
  });

  it("hands the descent bodies back when a later system installs over it", () => {
    const material = createSurfaceMaterial();
    setBulbSystem(material, buildBulbDE([scaledBulb()]), [0, 0, 0]);
    expect(material.defines.SURFACE_BULB).toBe(1);

    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_BULB).toBe(0);
    expect(material.fragmentShader).not.toContain("bulbPow8");
  });
});
