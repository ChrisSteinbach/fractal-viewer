import {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import { createSurfaceMaterial } from "./surface-material";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import { de3, map3, black, COND_SPHERE } from "./surface-material.fixture";
import type * as THREE from "three";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import {
  surfaceFoldRadii,
  CLASSIC_SURFACE_FOLD_RADII,
  SURFACE_FOLD_BEAM_WIDTH,
} from "../bounds/surface-de-state";
import { buildEscapeDE } from "../distance/escape-de";
import { setEscapeSystem } from "./surface-material-escape-system";
import { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";
import { buildSurfaceFragment } from "./surface-material-fragment";
import type { Transform } from "../shape/types";
import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";
import { swirlLensShaderSource } from "../distance/swirl-lens-shader";

describe("SURFACE_POST GLSL block", () => {
  const postSource = (): string =>
    surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      1,
    );

  it("costs zero default-block vectors and fits the WebGL2 minimum UBO size", () => {
    const plain = surfaceFragmentResolvedFor(0, 0);
    const posted = postSource();
    const defaultUniforms = (source: string): string[] =>
      source.match(/^\s*uniform\s+[^;]+;/gm) ?? [];
    const withoutLensRadii = (uniforms: string[]): string[] =>
      uniforms.filter((line) => !line.includes("uLensRadii"));
    expect(withoutLensRadii(defaultUniforms(posted))).toEqual(
      withoutLensRadii(defaultUniforms(plain)),
    );
    // vec3 and vec4 each consume one default-block vector; the live post
    // exposes the already-paid .w lane instead of adding a uniform.
    expect(plain).toContain("uniform vec3 uLensRadii;");
    expect(posted).toContain("uniform vec4 uLensRadii;");
    expect((SURFACE_MAX_MAPS + 1) * 16 * Float32Array.BYTES_PER_ELEMENT).toBe(
      1600,
    );
    expect(1600).toBeLessThanOrEqual(16 * 1024);
    expect(plain).not.toContain("SurfacePosts3");
    expect(plain).not.toContain("applyMapPost");
    expect(plain).not.toContain("SURFACE_POST");
    expect(posted).toContain("layout(std140) uniform SurfacePosts3");
    expect(posted).toContain("mat4 uMapPost[MAX_MAPS]");
    expect(posted).toContain("mat4 uLensPost");
  });

  it("packs inverse IFS posts column-major and detaches back to exact post-free source", () => {
    const material = createSurfaceMaterial();
    const baseline = material.fragmentShader;
    expect(material.uniformsGroups).toHaveLength(0);
    setSurfaceSystem(
      material,
      de3([
        map3({
          postInvM: [2, 3, 5, 7, 11, 13, 17, 19, 23],
          postInvT: [29, 31, 37],
        }),
      ]),
      [black],
    );
    expect(material.defines.SURFACE_POST).toBe(1);
    expect(material.uniformsGroups).toHaveLength(1);
    expect(
      (material.uniformsGroups[0] as THREE.UniformsGroup & { name: string })
        .name,
    ).toBe("SurfacePosts3");
    const packed = (material.uniformsGroups[0].uniforms[0] as THREE.Uniform)
      .value as Float32Array;
    expect(Array.from(packed.slice(0, 16))).toEqual([
      2, 7, 17, 0, 3, 11, 19, 0, 5, 13, 23, 0, 29, 31, 37, 1,
    ]);
    expect(Array.from(packed.slice(16, 32))).toEqual([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);
    expect(material.fragmentShader).toContain("applyMapPost");

    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_POST).toBeUndefined();
    expect(material.uniformsGroups).toHaveLength(0);
    expect(material.fragmentShader).toBe(baseline);
  });

  it("packs fold-map postSigmaMin in the existing radii .w lane and uses it in both value and hit-info floors", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de3([
        map3({
          postInvM: [4, 0, 0, 0, 4, 0, 0, 0, 4],
          postInvT: [0, 0, 0],
          postSigmaMin: 0.25,
          foldKind: 3,
          foldInvW: 2,
          foldSigma: 0.025,
        }),
      ]),
      [black],
    );
    const radii = (material.uniforms.uFoldRadii.value as THREE.Vector4[])[0];
    expect([radii.x, radii.y, radii.z, radii.w]).toEqual([0.5, 1, 1, 0.25]);
    const source = material.fragmentShader;
    expect(source).toContain("float postSigmaMin = uFoldRadii[j].w;");
    expect(source).toContain("pScale * absW * postSigmaMin * (fr.fixedR - ru)");
    expect(
      source.match(/pScale \* absW \* postSigmaMin \* branchRd/g),
    ).toHaveLength(3);
  });

  it("disposes the post UBO with its owning material", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de3([
        map3({
          postInvM: [2, 0, 0, 0, 3, 0, 0, 0, 4],
          postInvT: [5, 6, 7],
        }),
      ]),
      [black],
    );
    const postGroup = material.uniformsGroups[0];
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.uniformsGroups).toHaveLength(0);
    const dispose = vi.spyOn(postGroup, "dispose");

    material.dispose();

    expect(dispose).toHaveBeenCalledOnce();
  });
});

describe("setSurfaceSystem kaleidoscope packing", () => {
  it("passes a symmetry-free system a single sector with no rotation", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(material, de3([map3()]), [black]);
    const u = material.uniforms;
    expect(u.uSymOrder.value).toBe(1);
    expect((u.uSymStep.value as THREE.Vector2).x).toBe(1);
    expect((u.uSymStep.value as THREE.Vector2).y).toBe(0);
  });

  it("passes the bounding ball's center through", () => {
    const material = createSurfaceMaterial();
    const de = de3([map3()]);
    setSurfaceSystem(material, { ...de, boundCenter: [0.5, -1.25, 2] }, [
      black,
    ]);
    const center = material.uniforms.uBoundCenter.value as THREE.Vector3;
    expect(center.x).toBe(0.5);
    expect(center.y).toBe(-1.25);
    expect(center.z).toBe(2);
    // The next system must not inherit it.
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(center.x).toBe(0);
    expect(center.y).toBe(0);
    expect(center.z).toBe(0);
  });

  it("codes the yz plane as 0, xz as 1 and xy as 2 — the frozen pre-4D axis codes", () => {
    const material = createSurfaceMaterial();
    for (const [plane, code] of [
      ["yz", 0],
      ["xz", 1],
      ["xy", 2],
    ] as const) {
      setSurfaceSystem(
        material,
        de3([map3()], { order: 5, plane, stepCos: 1, stepSin: 0 }),
        [black],
      );
      expect(material.uniforms.uSymPlane.value).toBe(code);
    }
  });

  it("hands the shader the sector count and its one step, not an expansion", () => {
    const material = createSurfaceMaterial();
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 6,
      plane: "xy",
    });
    setSurfaceSystem(material, de, [black, black, black, black]);
    const u = material.uniforms;
    // 4 base maps at order 6 would have been 24 expanded slots.
    expect(u.uMapCount.value).toBe(4);
    expect(u.uSymOrder.value).toBe(6);
    expect((u.uSymStep.value as THREE.Vector2).x).toBeCloseTo(
      Math.cos((2 * Math.PI) / 6),
      6,
    );
    expect((u.uSymStep.value as THREE.Vector2).y).toBeCloseTo(
      Math.sin((2 * Math.PI) / 6),
      6,
    );
  });

  it("accepts an order that would have overflowed the expanded slot budget", () => {
    const material = createSurfaceMaterial();
    // 4 base maps x order 9 = 36 copies: refused outright before the
    // sector sweep.
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 9,
      plane: "xz",
    });
    expect(() =>
      setSurfaceSystem(material, de, [black, black, black, black]),
    ).not.toThrow();
    expect(material.uniforms.uSymOrder.value).toBe(9);
  });

  it("still refuses more BASE maps than the uniform arrays carry", () => {
    const material = createSurfaceMaterial();
    const tooMany = Array.from({ length: SURFACE_MAX_MAPS + 1 }, () => map3());
    expect(() =>
      setSurfaceSystem(
        material,
        de3(tooMany),
        tooMany.map(() => black),
      ),
    ).toThrow(RangeError);
  });
});

describe("the fold's authored lengths in the GLSL tracer", () => {
  it("packs each map's own three lengths into uFoldRadii, in resolveFoldRadii's raw (not squared) form", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de3([
        map3({
          foldKind: 3,
          foldRadii: surfaceFoldRadii({
            type: "mandelbox",
            weight: 1,
            minRadius: 0.375,
            fixedRadius: 1.5,
            boxLimit: 0.75,
          }),
        }),
        map3({ baseIndex: 1 }),
      ]),
      [black, black],
    );
    const radii = material.uniforms.uFoldRadii.value as THREE.Vector4[];
    expect([radii[0].x, radii[0].y, radii[0].z]).toEqual([0.375, 1.5, 0.75]);
    // The unparameterized slot beside it keeps the classic set, which is
    // also this uniform's own default — so "absent means classic" holds
    // whether or not the packer reached the slot.
    expect([radii[1].x, radii[1].y, radii[1].z]).toEqual([0.5, 1, 1]);
  });

  it("packs the fold LENS's lengths, and resets them to the CLASSIC set — never zero — when a system arrives without one", () => {
    const material = createSurfaceMaterial();
    const lensed = de3([map3()]);
    lensed.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 0.7,
      foldKind: 2,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: surfaceFoldRadii({
        type: "spherefold",
        weight: 1,
        minRadius: 0.25,
        fixedRadius: 0.5,
        boxLimit: 2,
      }),
    };
    setSurfaceSystem(material, lensed, [black]);
    const lensRadii = material.uniforms.uLensRadii.value as THREE.Vector3;
    expect([lensRadii.x, lensRadii.y, lensRadii.z]).toEqual([0.25, 0.5, 2]);

    // A lens-free system reuses the same material: 0 would be a fold whose
    // arithmetic divides by zero, so the reset is to the classic lengths.
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect([lensRadii.x, lensRadii.y, lensRadii.z]).toEqual([0.5, 1, 1]);
  });

  it("packs each escape LINK's lengths SQUARED, so a chain may carry a different apparatus per link", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          {
            type: "mandelbox",
            weight: 2,
            minRadius: 0.375,
            fixedRadius: 0.5,
            boxLimit: 0.75,
          },
        ],
      },
      {
        id: 1,
        position: [-0.1, 0.2, 0],
        rotation: [0.2, 0, 0.1],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1.5, boxLimit: 3 }],
      },
    ]);
    setEscapeSystem(material, de, black);
    const escRadii = material.uniforms.uEscRadii.value as THREE.Vector4[];
    expect([escRadii[0].x, escRadii[0].y, escRadii[0].z]).toEqual([
      0.140625, 0.25, 0.75,
    ]);
    // The tail link leaves the sphere pair absent: the classic 0.5/1,
    // squared.
    expect([escRadii[1].x, escRadii[1].y, escRadii[1].z]).toEqual([0.25, 1, 3]);
  });

  it("leaves no classic fold length baked into the emitted GLSL — the divergence that used to render one object on the CPU and another on every GPU path", () => {
    for (const src of [surfaceFragmentFor(0, 0), surfaceFragmentFor(0, 1)]) {
      expect(src).toContain("FoldRadii foldRadiiOf(vec3 f)");
      expect(src).not.toContain("pre1 = 2.0 - u;");
      expect(src).not.toContain("v = 0.25 * u;");
      expect(src).not.toContain("sfSigma = 4.0;");
      expect(src).not.toContain("max(ru - 2.0, 0.0)");
    }
    const escape = surfaceFragmentFor(1, 0);
    expect(escape).not.toContain("clamp(dot(y, y), 0.25, 1.0)");
    expect(escape).not.toContain("clamp(y, -1.0, 1.0)");
  });

  it("the strip rule caps what the driver walks below the threshold, which is what puts the Mesa cliff out of reach", () => {
    // The emitted length is bounded BY CONSTRUCTION, not by any property
    // of a particular variant: a resolved source under 65536 B is emitted
    // whole, and one over it is stripped to roughly a third (measured:
    // 83022 B -> 29194 B for the affine/fold base). For an emitted source
    // to reach the 82.2KB that crashed Mesa outright, the resolved source
    // would have to pass ~190KB — and the whole UNRESOLVED template is
    // 142130 B, well short of that. So this assertion can only fail
    // if stripGlslSource stops shrinking; it is NOT a check that any
    // variant has stopped growing (that's surfaceFragmentResolvedFor's
    // job, pinned separately below).
    const variants: [string, string][] = [
      ["affine", surfaceFragmentFor(0, 0)],
      ["fold lens", surfaceFragmentFor(0, 1)],
      ["balloon", surfaceFragmentFor(0, 0, 1)],
      ["ground plane", surfaceFragmentFor(0, 0, 0, 1)],
      ["lens + balloon", surfaceFragmentFor(0, 1, 1)],
      ["lens + plane", surfaceFragmentFor(0, 1, 0, 1)],
      ["escape", surfaceFragmentFor(1, 0)],
      ["escape + balloon", surfaceFragmentFor(1, 0, 1)],
      ["escape + plane", surfaceFragmentFor(1, 0, 0, 1)],
      ["bulb", surfaceFragmentFor(0, 0, 0, 0, 1)],
      ["bulb + balloon", surfaceFragmentFor(0, 0, 1, 0, 1)],
      ["bulb + plane", surfaceFragmentFor(0, 0, 0, 1, 1)],
      // The same twelve with the finish arm on — it composes with all of
      // them, so all of them are programs the driver can be handed.
      ["affine + finish", surfaceFragmentFor(0, 0, 0, 0, 0, 1)],
      ["fold lens + finish", surfaceFragmentFor(0, 1, 0, 0, 0, 1)],
      ["balloon + finish", surfaceFragmentFor(0, 0, 1, 0, 0, 1)],
      ["ground plane + finish", surfaceFragmentFor(0, 0, 0, 1, 0, 1)],
      ["lens + balloon + finish", surfaceFragmentFor(0, 1, 1, 0, 0, 1)],
      ["lens + plane + finish", surfaceFragmentFor(0, 1, 0, 1, 0, 1)],
      ["escape + finish", surfaceFragmentFor(1, 0, 0, 0, 0, 1)],
      ["escape + balloon + finish", surfaceFragmentFor(1, 0, 1, 0, 0, 1)],
      ["escape + plane + finish", surfaceFragmentFor(1, 0, 0, 1, 0, 1)],
      ["bulb + finish", surfaceFragmentFor(0, 0, 0, 0, 1, 1)],
      ["bulb + balloon + finish", surfaceFragmentFor(0, 0, 1, 0, 1, 1)],
      ["bulb + plane + finish", surfaceFragmentFor(0, 0, 0, 1, 1, 1)],
    ];
    for (const [name, src] of variants) {
      expect(src.length, name).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    }
  });

  it("keeps the two shipped forward arms under the strip threshold, so their commentary survives into a driver log", () => {
    // Crossing SURFACE_GLSL_STRIP_BYTES turns stripping ON, which drops
    // the emitted length to roughly a third — so an assertion on the
    // EMITTED length would keep passing at exactly the moment the
    // property it guards (comments surviving into what the driver
    // compiles) breaks. This has to read the RESOLVED length instead.
    // Today's headroom: escape 55845 B (9691 B under), bulb 39357 B
    // (26179 B under).
    //
    // Escape's headroom is worth watching at all because the power links
    // cost that arm two branches (twice, both bodies), the duplicated
    // bulbPow8 and two comment paragraphs — exactly the growth this gate
    // exists to catch. What it protects is READABILITY, not safety: the
    // 82.2KB that crashed Mesa is a long way above the threshold, and
    // stripping is what keeps it out of reach (see the test above).
    //
    // No escape+balloon assertion: at 64681 B it sits only 855 B under
    // the threshold, and crossing is BENIGN — stripped it comes down to
    // ~13KB, far under the cliff — so gating it would fail CI for a
    // non-hazard and teach whoever hits it to bump the number. It is
    // also a measurement-only pairing: balloon is IFS-only and escape is
    // forward, so no shipped session compiles it. With the FINISH arm on
    // it does cross (66714 B), and the SURFACE_FINISH suite below pins
    // that crossing as exactly the benign event this comment predicts.
    // docs/surface-glsl-tracers.md carries both figures.
    expect(surfaceFragmentResolvedFor(1, 0).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
    expect(surfaceFragmentResolvedFor(0, 0, 0, 0, 1).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
    // The menger arm resolves to 39017 B — the smallest arm in the file
    // (a carve chain: no maps arrays, no orbit, no estimator branches),
    // with 25 KB of headroom. Pinned beside the forward arms because it
    // is the same property (commentary survives into a driver log).
    expect(
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        null,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        false,
        1,
      ).length,
    ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    // The sphaira arm resolves to ~41 KB — a face scan (no maps arrays,
    // no orbit, no estimator branches, the carve arm's shape one family
    // over) — with ~24 KB of headroom. Pinned beside the others because
    // it is the same property (commentary survives into a driver log).
    expect(
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        null,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        false,
        0,
        1,
      ).length,
    ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    // The sphaira + finish combination — the per-face finishes' GLSL
    // fallback program, reachable only through the finish gate's flip
    // sites reading the subject defines — resolves to 43836 B (21700 B
    // under the threshold, measured 2026-10-11): the finish arm's ~2.4 KB
    // of shade text rides the size rule like any other paragraph.
    expect(
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        1,
        0,
        undefined,
        null,
        null,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        false,
        0,
        1,
      ).length,
    ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
  });
});

describe("setSurfaceSystem fold final lens packing", () => {
  it("packs the lens uniforms, flips SURFACE_FOLD_LENS, and keeps the cores' uFinal* at identity", () => {
    const material = createSurfaceMaterial();
    const de = de3([map3()]);
    de.foldFinal = {
      invM: [1, 0, 0, 0, 2, 0, 0, 0, 4],
      invT: [0.1, -0.2, 0.3],
      sigmaMin: 0.7,
      foldKind: 1,
      invW: 1 / 1.4,
      absW: 1.4,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, de, [black]);
    const u = material.uniforms;
    expect(material.defines.SURFACE_FOLD_LENS).toBe(1);
    const params = u.uLensParams.value as THREE.Vector4;
    expect(params.x).toBe(1);
    expect(params.y).toBeCloseTo(1 / 1.4, 12);
    expect(params.z).toBeCloseTo(1.4, 12);
    expect(params.w).toBeCloseTo(0.7, 12);
    const lensT = u.uLensInvT.value as THREE.Vector3;
    expect([lensT.x, lensT.y, lensT.z]).toEqual([0.1, -0.2, 0.3]);
    // The cores must run their no-lens arithmetic: identity / zero / 1.
    const finalM = u.uFinalInvM.value as THREE.Matrix3;
    expect(Array.from(finalM.elements)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(u.uFinalSigmaMin.value).toBe(1);
  });

  it("packs a posted fold-final lens into the dedicated homogeneous matrix", () => {
    const material = createSurfaceMaterial();
    const de = de3([map3()]);
    de.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 0.2,
      foldKind: 1,
      invW: 2,
      absW: 0.5,
      postInvM: [2, 3, 5, 7, 11, 13, 17, 19, 23],
      postInvT: [29, 31, 37],
      postSigmaMin: 0.125,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, de, [black]);
    expect(material.defines.SURFACE_POST).toBe(1);
    expect(material.fragmentShader).toContain("applyLensPost(p)");
    const packed = (material.uniformsGroups[0].uniforms[1] as THREE.Uniform)
      .value as Float32Array;
    expect(Array.from(packed)).toEqual([
      2, 7, 17, 0, 3, 11, 19, 0, 5, 13, 23, 0, 29, 31, 37, 1,
    ]);
    const radii = material.uniforms.uLensRadii.value as THREE.Vector4;
    expect([radii.x, radii.y, radii.z, radii.w]).toEqual([0.5, 1, 1, 0.125]);
    expect(material.fragmentShader).toContain(
      "float postSigmaMin = uLensRadii.w;",
    );
    expect(material.fragmentShader).toContain(
      "float shellCert = absW * postSigmaMin * (fr.fixedR - ru);",
    );
    expect(
      material.fragmentShader.match(
        /float flr = absW \* postSigmaMin \* branchRd;/g,
      ),
    ).toHaveLength(2);
  });

  it("keeps every variant's fragment source free of the other variants' text", () => {
    // The measured Mesa edge (the escape arm's own follow-up): the fold
    // variant's compiler crashed when the source merely GREW past ~80KB
    // with preprocessor-dead lens/escape arms — so the arms are resolved
    // JS-side and each variant's source carries only its own bodies.
    const material = createSurfaceMaterial();
    // Default: no lens wrapper, no escape loop, SURFACE_FOLDS still a
    // driver-side conditional.
    expect(material.fragmentShader).not.toContain("surfaceDECore");
    expect(material.fragmentShader).not.toContain("uEscParams.y * y");
    expect(material.fragmentShader).toContain("#if SURFACE_FOLDS");

    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 1,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.fragmentShader).toContain("surfaceDECore");
    expect(material.fragmentShader).not.toContain("uEscParams.y * y");
  });

  it("resets the lens uniforms and the define when the next system has no fold final", () => {
    const material = createSurfaceMaterial();
    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 3,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.defines.SURFACE_FOLD_LENS).toBe(1);

    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_FOLD_LENS).toBe(0);
    const params = material.uniforms.uLensParams.value as THREE.Vector4;
    expect([params.x, params.y, params.z, params.w]).toEqual([0, 1, 1, 1]);
  });
});

/** Every BOX-BRANCH DECODE the assembled fragment source carries, in
 * emission order — the GLSL twin of `surface-de-gpu.ts`'s WGSL block and
 * the same correctness core: the lines that turn a fold branch index `b`
 * into its per-axis preimage selectors `selX`/`selY`/`selZ` and from them
 * the `pre` preimage and the `dd` distance fan the branch floor is built
 * out of. GLSL has no way to share a fragment of a loop body either, so
 * each descent in this file carries its own copy.
 *
 * Anchored `int bb = kind == 1 ? b : b % 27;` (the decode's first line)
 * through `float boxRd = length(dd);` (its last) — both appear exactly
 * once per copy and nowhere else — then dedented by the block's own
 * common indent, since the copies sit at three different nesting depths
 * and are otherwise the same text.
 *
 * Read against `buildSurfaceFragment` rather than a `surfaceFragmentFor`
 * variant on purpose: `resolveVariantArms` only ever DELETES arms, so the
 * assembled source is the superset every variant is cut from and a copy
 * cannot hide in an arm this test did not resolve. */
function boxBranchDecodes(glsl: string): string[] {
  const START = "int bb = kind == 1 ? b : b % 27;";
  const END = "float boxRd = length(dd);";
  const out: string[] = [];
  let at = 0;
  for (;;) {
    const hit = glsl.indexOf(START, at);
    if (hit === -1) return out;
    const from = glsl.lastIndexOf("\n", hit) + 1;
    const endHit = glsl.indexOf(END, hit);
    if (endHit === -1) {
      throw new Error(`box-branch decode at ${String(hit)} has no "${END}"`);
    }
    const to = glsl.indexOf("\n", endHit);
    const lines = glsl.slice(from, to).split("\n");
    const indent = Math.min(
      ...lines
        .filter((line) => line.trim().length > 0)
        .map((line) => line.length - line.trimStart().length),
    );
    out.push(lines.map((line) => line.slice(indent)).join("\n"));
    at = to;
  }
}

describe("box-branch decode duplication", () => {
  it("emits the box-branch decode character for character in all four descents that carry one, so a branch fix landing in the beam descent and not the lens wrappers cannot ship", () => {
    // At the beam width the probe instance is not emitted (foldDescentGlsl's
    // own contract), which leaves the four hand-written copies: the fold
    // beam descent, the fold hit-info descent, and the SURFACE_FOLD_LENS
    // wrapper's value and hit-info sweeps.
    const copies = boxBranchDecodes(
      buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH),
    );
    expect(copies).toHaveLength(4);
    for (const [i, copy] of copies.entries()) {
      expect(copy, `copy ${String(i)}`).toBe(copies[0]);
    }
    // The extracted text is the whole decode, not a prefix any two blocks
    // opening with the same `int bb` line would match.
    expect(copies[0]).toContain("int selZ = bb / 9;");
    expect(copies[0]).toContain(
      "selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),",
    );
    expect(copies[0]).toContain(
      "selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)",
    );
    expect(copies[0].split("\n")).toHaveLength(15);
  });

  it("gives the shipped build's narrow shading probe the same decode, token for token — its indentation is gone because foldProbeGlsl strips the instance, its code is not", () => {
    // The shipped width is the system's define, so the shipped source carries a FIFTH
    // copy: foldDescentGlsl instantiated as surfaceDEProbe. That one goes
    // out through stripGlslComments, which trims every line, so the shared
    // dedent above cannot line it up with the others — comparing per-line
    // TRIMMED text is what is left, and it still catches any token drift.
    const trimmed = (block: string): string =>
      block
        .split("\n")
        .map((line) => line.trim())
        .join("\n");
    const copies = boxBranchDecodes(buildSurfaceFragment(null)).map(trimmed);
    expect(copies).toHaveLength(5);
    for (const [i, copy] of copies.entries()) {
      expect(copy, `copy ${String(i)}`).toBe(copies[0]);
    }
  });

  it("leaves the decode out of every arm that has no fold branch enumeration, so a copy appearing in one would move a count here", () => {
    // The census the identity tests are read against. The escape and bulb
    // arms replace the descent bodies wholesale with a forward orbit,
    // which enumerates nothing; the affine ladder folds nothing either, so
    // its copies come from the lens wrapper alone.
    expect(boxBranchDecodes(surfaceFragmentFor(1, 0))).toHaveLength(0);
    expect(boxBranchDecodes(surfaceFragmentFor(0, 0, 0, 0, 1))).toHaveLength(0);
    // Both fold arms of the resolved variants, at the shipped probe width:
    // three without the lens (beam descent, its probe, hit-info) and four
    // with it (no probe under the lens, plus the two lens sweeps).
    expect(boxBranchDecodes(surfaceFragmentFor(0, 0))).toHaveLength(3);
    expect(boxBranchDecodes(surfaceFragmentFor(0, 1))).toHaveLength(4);
  });
});

describe("the refinedCert head's resolved integrity", () => {
  // The 2026-09-26 regression: refinedCert's head was JS-resolved to the
  // condensation/schedule/chaos arms only, leaving every other descent-
  // carrying build a bare body and dangling brace under the driver's
  // SURFACE_FOLDS=0 — the resolved source failed to compile ('vec3 sImg
  // = img' undeclared) and every affine GLSL session bounced at entry,
  // silently. The body and the descent's refined fold sites are
  // unconditional, so the head must be too, in every arm that carries
  // the region.
  const arms: [string, () => string][] = [
    ["plain", () => surfaceFragmentResolvedFor(0, 0)],
    ["fold lens", () => surfaceFragmentResolvedFor(0, 1)],
    ["balloon", () => surfaceFragmentResolvedFor(0, 0, 1)],
    ["ground plane", () => surfaceFragmentResolvedFor(0, 0, 0, 1)],
    ["escape", () => surfaceFragmentResolvedFor(1, 0)],
    ["bulb", () => surfaceFragmentResolvedFor(0, 0, 0, 0, 1)],
    [
      "condensation",
      () =>
        surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0, undefined, null, [
          COND_SPHERE,
        ]),
    ],
    [
      "schedule",
      () =>
        surfaceFragmentResolvedFor(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          undefined,
          null,
          null,
          false,
          0,
          1,
        ),
    ],
    [
      "chaos",
      () =>
        surfaceFragmentResolvedFor(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          undefined,
          null,
          null,
          false,
          0,
          0,
          1,
        ),
    ],
    [
      "sphere inversion",
      () =>
        surfaceFragmentResolvedFor(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          undefined,
          null,
          null,
          false,
          0,
          0,
          0,
          null,
          0,
          0,
          1,
        ),
    ],
  ];
  it("emits the head ahead of the body in every arm that carries the region", () => {
    for (const [name, source] of arms) {
      const src = source();
      const head = src.indexOf("float refinedCert(");
      const body = src.indexOf("vec3 sImg = img;");
      expect(body, `${name} carries the body`).toBeGreaterThanOrEqual(0);
      expect(head, `${name} carries the head`).toBeGreaterThanOrEqual(0);
      expect(head, `${name} head precedes body`).toBeLessThan(body);
    }
  });
  it("leaves no compound arm guard for the driver to misread", () => {
    // Comments may name the arms; an unresolved '#if' DIRECTIVE may not —
    // it reaches the driver, where the undefined macros evaluate FALSE
    // even for the builds the arm belongs to.
    const resolved = surfaceFragmentResolvedFor(0, 0);
    for (const arm of [
      "SURFACE_CONDENSATION",
      "SURFACE_SCHEDULE",
      "SURFACE_CHAOS",
    ]) {
      expect(resolved).not.toMatch(new RegExp(`^#if ${arm}`, "m"));
    }
  });
});

describe("qualified swirl final lens fragment mirror", () => {
  it("packs the radius and negative weight, retains inverse posts, and resets on replacement", () => {
    const material = createSurfaceMaterial();
    const final: Transform = {
      id: 99,
      position: [0.02, -0.01, 0.03],
      rotation: [0.1, -0.2, 0.3],
      scale: [0.1, 0.1, 0.1],
      variations: [{ type: "swirl", weight: -2 }],
      post: { m: [0, -1, 0, 1, 0, 0, 0, 0, 0.5], t: [0.1, -0.2, 0.3] },
    };
    const de = buildSurfaceDE(sierpinskiTetrahedron(), final);
    setSurfaceSystem(
      material,
      de,
      de.maps.map(() => black),
    );
    expect(material.defines.SURFACE_FOLD_LENS).toBe(1);
    expect(material.defines.SURFACE_POST).toBe(1);
    expect(
      (material.uniforms.uLensParams.value as THREE.Vector4).toArray(),
    ).toEqual([SURFACE_LENS_SWIRL, -0.5, 2, de.foldFinal!.sigmaMin]);
    expect(
      (material.uniforms.uLensRadii.value as THREE.Vector4).toArray(),
    ).toEqual([
      de.foldFinal!.swirlRadius,
      de.foldFinal!.swirlLipschitz,
      0,
      0.5,
    ]);
    const src = surfaceFragmentResolvedFor(
      0,
      1,
      0,
      0,
      0,
      0,
      1,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      1,
    );
    expect(src).toContain(swirlLensShaderSource("glsl", 3));
    expect(src.match(/vec3 pre = swirlLensInverse\(u\);/g)).toHaveLength(3);
    expect(src).toContain("patternFoldLensSource = q;");
    expect(src.match(/eps \*= lensEpsScale;/g)).toHaveLength(2);
    expect(src).toContain("int(uLensParams.x) == 4 ? 1.0 / uLensRadii.y : 1.0");
    expect(src).toContain(
      "max(factor * surfaceDECore(q, cutoff / factor), visBound)",
    );
    const start = src.indexOf(
      "float surfaceDE(vec3 p, float cutoff)",
      src.indexOf("vec3 swirlLensInverse"),
    );
    const body = src.slice(start, src.indexOf("FoldRadii fr =", start));
    expect(body.indexOf("applyLensPost(p)")).toBeLessThan(
      body.indexOf("swirlLensInverse(u)"),
    );
    expect(body.indexOf("swirlLensInverse(u)")).toBeLessThan(
      body.indexOf("uLensInvM * pre"),
    );
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_FOLD_LENS).toBe(0);
    expect(
      (material.uniforms.uLensRadii.value as THREE.Vector4).toArray(),
    ).toEqual([0.5, 1, 1, 1]);
    expect(material.fragmentShader).not.toContain("swirlLensInverse");
    material.dispose();
  });

  it("uses one raw descent for distinct stride and acceptance through both balloon terms", () => {
    const source = surfaceFragmentResolvedFor(0, 1, 1);
    const start = source.indexOf("vec2 surfaceDEMarch(vec3 p, float cutoff)");
    const sample = source.slice(
      start,
      source.indexOf("float surfaceDE(vec3 p)", start),
    );
    expect(sample.match(/surfaceDECore\(q, innerCutoff\)/g)).toHaveLength(1);
    expect(sample).toContain(
      "cutoff > 0.0 && visBound < cutoff ? cutoff / factor : 0.0",
    );
    expect(sample).toContain(
      "if (acceptance < cutoff) return vec2(acceptance);",
    );
    expect(sample).toContain(
      "swirlMarchInverseLipschitz(length(u), uLensRadii.x, uLensRadii.y)",
    );
    expect(source).toContain(
      "vec2 fractal = surfaceDEMarchFractal(p, cutoff);",
    );
    expect(source).toContain(
      "vec2 inner = surfaceDEMarchFractal(q, innerCutoff);",
    );
    expect(source).toContain("return min(shell, vec2(fractal.y));");
    expect(source).toContain("float d = marchSample.y;");
    expect(source).toContain("t += marchSample.x * uStepScale;");
  });
});
