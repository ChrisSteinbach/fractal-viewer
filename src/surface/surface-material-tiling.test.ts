import {
  resolveTiling,
  type ResolvedFiniteTiling,
  TILING_GROUPS,
  TILING_GROUP_INFO,
  type ResolvedLatticeTiling,
} from "../shape/tiling";
import {
  COND_SPHERE,
  sha256,
  MESH_SHAPE,
  de3,
  map3,
  black,
  countOccurrences,
} from "./surface-material.fixture";
import type { ShapeSpec } from "../shape/types";
import {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
import { buildSurfaceFragment } from "./surface-material-fragment";
import { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";
import { createSurfaceMaterial } from "./surface-material";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import { materialSurfaceTiling } from "./surface-material-tiling-install";
import {
  setSurfaceGroundPlane,
  setSurfaceBalloon,
} from "./surface-material-scene";
import { buildEscapeDE } from "../distance/escape-de";
import {
  setEscapeSystem,
  setBulbSystem,
} from "./surface-material-escape-system";
import { buildBulbDE } from "../distance/bulb-de";

describe("compile-gated finite tiling in the 3D GLSL tracer", () => {
  const a3 = resolveTiling({ group: "a3" })!;
  const clippedA3 = resolveTiling({ group: "a3", clip: COND_SPHERE })!;

  const sourceFor = (
    tiling: ResolvedFiniteTiling,
    {
      escape = 0,
      lens = 0,
      plane = 0,
      bulb = 0,
      finish = 0,
      pattern = 0,
      trap = null,
      condensation = null,
      trapGeometry = 0,
      schedule = 0,
      chaos = 0,
      source,
    }: {
      escape?: number;
      lens?: number;
      plane?: number;
      bulb?: number;
      finish?: number;
      pattern?: number;
      trap?: ShapeSpec | null;
      condensation?: readonly ShapeSpec[] | null;
      trapGeometry?: number;
      schedule?: number;
      chaos?: number;
      source?: string;
    } = {},
  ): string =>
    surfaceFragmentResolvedFor(
      escape,
      lens,
      0,
      plane,
      bulb,
      finish,
      pattern,
      source,
      trap,
      condensation,
      false,
      trapGeometry,
      schedule,
      chaos,
      tiling,
    );

  it("keeps an absent block byte-identical across every pre-existing legal arm", () => {
    const variants: Parameters<typeof surfaceFragmentResolvedFor>[] = [
      [0, 0],
      [0, 1],
      [0, 0, 0, 1],
      [1, 0],
      [0, 0, 0, 0, 1],
      [0, 0, 0, 0, 0, 1, 1],
      [0, 1, 0, 1, 0, 1, 1, undefined, null, [COND_SPHERE]],
    ];
    for (const args of variants) {
      const [
        escape,
        lens,
        balloon,
        plane,
        bulb,
        finish,
        pattern,
        source,
        trap,
        condensation,
        condensation4,
        trapGeometry,
        schedule,
        chaos,
      ] = args;
      expect(surfaceFragmentResolvedFor(...args)).toBe(
        surfaceFragmentResolvedFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
          pattern,
          source,
          trap,
          condensation,
          condensation4,
          trapGeometry,
          schedule,
          chaos,
          null,
        ),
      );
    }
  });

  it("keeps the pre-lattice finite source bytes frozen", () => {
    // The width-1 build, whose bytes these are; the shipped one differs
    // only in the shading width token.
    const source = buildSurfaceFragment(1);
    expect(sha256(sourceFor(a3, { source }))).toBe(
      // Re-recorded for the alternatives chain's closing comment naming
      // the sphairahedron fold — one comment paragraph, no code motion
      // (the resolver's byte-identity discipline: the sha pins the
      // emitted GLSL, and the comment rides it).
      "b02accd0cb82985586d5bf72400a722acff8636e7bc118d1efc80e28bbc2d7d3",
    );
    expect(
      sha256(
        surfaceFragmentFor(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          source,
          null,
          null,
          false,
          0,
          0,
          0,
          a3,
        ),
      ),
    ).toBe("267e1091ffe0f790052b4858e46ef0cc19f91578f48d486bbe6f428e0aab0a23");
    expect(sha256(sourceFor(a3, { escape: 1 }))).toBe(
      "d268465cfef750252bf3d3d2e3949b23c553da6f4ae47f10cff244a49ffd6fb4",
    );
  });

  it("wraps the untouched core in CPU order and bakes the analytic clip under the fixed name", () => {
    const source = sourceFor(clippedA3, { pattern: 1 });
    expect(source).toContain("float surfaceDETilingCore(vec3 p, float cutoff)");
    expect(source).toContain("TilingFoldResult tilingFold(vec3 pIn)");
    expect(source).toContain("uniform int uTilingGroup;");
    expect(source).toContain("uTilingGroup != 1");
    expect(source).toContain("float tilingClipSdf(vec3 p)");
    expect(source).toContain("float inner = surfaceDETilingCore(q, cutoff);");
    expect(source).toContain("return max(inner, tilingClipSdf(q));");
    expect(sourceFor(a3)).not.toContain("tilingClipSdf");
  });

  it("attributes copied height, radius and object pattern to the folded hit while retaining world-space finish", () => {
    const source = sourceFor(a3, { finish: 1, pattern: 1 });
    expect(source).toContain("surfaceTilingHitPoint.y / uVisibleRadius");
    expect(source).toContain("length(surfaceTilingHitPoint) / uVisibleRadius");
    expect(source).toContain("patternSource = surfaceTilingHitPoint;");
    expect(source).toContain("finishShade(base, pos, n, rd");
  });

  it("puts finite tiling below Balloon for values, probes, inherited material and the lens march pair", () => {
    for (const lens of [0, 1]) {
      const source = surfaceFragmentResolvedFor(
        0,
        lens,
        1,
        0,
        0,
        1,
        1,
        undefined,
        null,
        null,
        false,
        0,
        0,
        0,
        clippedA3,
      );
      expect(source).toContain("float surfaceDEFractal(vec3 p, float cutoff)");
      expect(source).toContain("float inner = surfaceDETilingCore(q, cutoff);");
      expect(
        source.indexOf("float surfaceDEFractal(vec3 p, float cutoff)"),
      ).toBeLessThan(source.indexOf("vec3 balloonInvert("));
      expect(source).not.toContain(
        "#define surfaceDETilingCore surfaceDEFractal",
      );
      expect(source).toContain("return surfaceDEFractal(p, cutoff);");
      expect(source).toContain(
        "scale * balloonInnerDE(q, cutoff > 0.0 ? cutoff / scale : 0.0)",
      );
      expect(source).toContain("if (dS < dF)");
      expect(source).toContain(
        "surfaceDEFractal(q, firstChoice, trap, rings, sheets)",
      );
      expect(source).toContain("surfaceTilingHitPoint.y / uVisibleRadius");
      expect(source).toContain("length(cpos - uBalloonCenter) / uBalloonRho");
      expect(source).toContain(
        "base = mix(base, uBalloonTint, uBalloonTintStrength * shell)",
      );
      if (lens) {
        expect(source).toContain(
          "vec2 surfaceDEMarchFractal(vec3 p, float cutoff)",
        );
        expect(source).toContain(
          "vec2 inner = surfaceDEMarchTilingCore(q, cutoff)",
        );
        expect(source).toContain("return max(inner, vec2(tilingClipSdf(q)))");
        expect(source).toContain(
          "vec2 inner = surfaceDEMarchFractal(q, innerCutoff)",
        );
      }
    }
  });

  it("emits all 128 finite Balloon 3D combinations below the unchanged source ceiling", () => {
    for (const tiling of [a3, clippedA3])
      for (const lens of [0, 1])
        for (const finish of [0, 1])
          for (const pattern of [0, 1])
            for (const condensation of [0, 1])
              for (const schedule of [0, 1])
                for (const chaos of [0, 1]) {
                  const source = surfaceFragmentFor(
                    0,
                    lens,
                    1,
                    0,
                    0,
                    finish,
                    pattern,
                    undefined,
                    null,
                    condensation ? [COND_SPHERE] : null,
                    false,
                    0,
                    schedule,
                    chaos,
                    tiling,
                  );
                  expect(source.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
                }
  });

  it("source-generates every legal group and orthogonal 3D variant", () => {
    for (const group of TILING_GROUPS.slice(0, 3)) {
      expect(() => sourceFor(resolveTiling({ group })!)).not.toThrow();
    }
    const variants = [
      sourceFor(a3, { lens: 1 }),
      sourceFor(a3, { plane: 1 }),
      sourceFor(a3, { finish: 1, pattern: 1 }),
      sourceFor(a3, { condensation: [COND_SPHERE], schedule: 1, chaos: 1 }),
      sourceFor(a3, {
        escape: 1,
        trap: COND_SPHERE,
        trapGeometry: 1,
      }),
      sourceFor(a3, { bulb: 1, trap: COND_SPHERE }),
    ];
    for (const source of variants) {
      expect(source).toContain("surfaceDETilingCore");
      expect(source).toContain("surfaceTilingHitPoint");
    }
  });

  it("emits all 336 legal 3D option combinations below the source ceiling", () => {
    // The descents' own ceiling. Mesa dies near 80 KB; posts and cinematic
    // lighting add about 8 KB to the largest of these, and the root-visibility
    // suite holds that program under 76,000.
    let count = 0;
    for (const clip of [null, COND_SPHERE] as const) {
      const tiling = resolveTiling({
        group: "h3",
        ...(clip ? { clip } : {}),
      })!;
      for (const lens of [0, 1])
        for (const plane of [0, 1])
          for (const finish of [0, 1])
            for (const pattern of [0, 1])
              for (const condensation of [0, 1])
                for (const schedule of [0, 1])
                  for (const chaos of [0, 1]) {
                    const source = surfaceFragmentFor(
                      0,
                      lens,
                      0,
                      plane,
                      0,
                      finish,
                      pattern,
                      undefined,
                      null,
                      condensation ? [COND_SPHERE] : null,
                      false,
                      0,
                      schedule,
                      chaos,
                      tiling,
                    );
                    expect(source.length).toBeLessThan(67_000);
                    count++;
                  }
      for (const family of ["escape", "bulb"] as const)
        for (const plane of [0, 1])
          for (const finish of [0, 1])
            for (const pattern of [0, 1])
              for (const trap of [0, 1])
                for (const trapGeometry of trap && family === "escape"
                  ? [0, 1]
                  : [0]) {
                  const source = surfaceFragmentFor(
                    family === "escape" ? 1 : 0,
                    0,
                    0,
                    plane,
                    family === "bulb" ? 1 : 0,
                    finish,
                    pattern,
                    undefined,
                    trap ? COND_SPHERE : null,
                    null,
                    false,
                    trapGeometry,
                    0,
                    0,
                    tiling,
                  );
                  expect(source.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
                  count++;
                }
    }
    expect(count).toBe(336);
  });

  it("defensively rejects wrong-dimensional, forged, mesh, and lattice-balloon pairings", () => {
    for (const group of TILING_GROUPS.slice(3)) {
      expect(() => sourceFor(resolveTiling({ group })!)).toThrow(/4D.*3D/);
    }
    const forged = {
      ...a3,
      info: { ...TILING_GROUP_INFO.a3 },
    };
    expect(() => sourceFor(forged)).toThrow(/canonical frozen group info/);
    expect(() =>
      sourceFor(resolveTiling({ group: "a3", clip: MESH_SHAPE })!),
    ).toThrow(/mesh clips are refused/);
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        0,
        1,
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
        resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1),
      ),
    ).toThrow(/cannot compile into the balloon variant/);
  });

  it("installs the group beside the kaleidoscope without recompiling and allows finite Balloon", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(material, de3([map3()]), [black], undefined, a3);
    expect(materialSurfaceTiling(material)).toBe(a3);
    expect(material.uniforms.uTilingGroup.value).toBe(1);
    expect(material.defines.SURFACE_TILING).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTilingFold");

    setSurfaceGroundPlane(material, {
      y: -1.5,
      fadeStart: 3,
      fadeEnd: 9,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.4, 0.5, 0.6],
      pattern: 1,
      tileScale: 0.64,
      emission: 0,
    });
    expect(materialSurfaceTiling(material)).toBe(a3);
    expect(material.fragmentShader).toContain("surfaceTilingFold");
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    setSurfaceGroundPlane(material, null);

    const version = material.version;
    setSurfaceSystem(material, de3([map3()]), [black], undefined, a3);
    expect(material.version).toBe(version);
    expect(() =>
      setSurfaceSystem(
        material,
        de3([map3()], {
          order: 3,
          plane: "xz",
          stepCos: -0.5,
          stepSin: Math.sqrt(3) / 2,
        }),
        [black],
        undefined,
        a3,
      ),
    ).not.toThrow();
    expect(material.uniforms.uSymOrder.value).toBe(3);
    expect(material.uniforms.uTilingGroup.value).toBe(1);
    expect(material.version).toBe(version);
    expect(() =>
      setSurfaceBalloon(material, {
        center: [0, 0, 0],
        R: 1,
        rho: 1,
        far: 2,
      }),
    ).not.toThrow();
    expect(material.fragmentShader).toContain("surfaceDEFractal");
    expect(material.fragmentShader).toContain("surfaceTilingFold");

    setSurfaceSystem(material, de3([map3()]), [black], undefined, null);
    expect(materialSurfaceTiling(material)).toBeNull();
    expect(material.uniforms.uTilingGroup.value).toBe(0);
    expect(material.defines.SURFACE_TILING).toBeUndefined();
    expect(material.fragmentShader).not.toContain("surfaceTilingFold");
  });

  it("keeps the tiling gate installed while the two forward-family packers replace each other", () => {
    const material = createSurfaceMaterial();
    const escape = buildEscapeDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 1 }],
      },
    ]);
    setEscapeSystem(material, escape, black, null, a3);
    expect(material.defines.SURFACE_ESCAPE).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTilingFold");
    expect(material.fragmentShader).toContain("surfaceDETilingCore");

    const bulb = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    setBulbSystem(material, bulb, black, null, a3);
    expect(material.defines.SURFACE_BULB).toBe(1);
    expect(material.defines.SURFACE_ESCAPE).toBe(0);
    expect(materialSurfaceTiling(material)).toBe(a3);
    expect(material.fragmentShader).toContain("surfaceTilingFold");
    expect(material.fragmentShader).toContain("bulbPow8");
  });
});

describe("compile-gated mirrored lattice in the 3D GLSL tracer", () => {
  const lattice = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 2);
  const clippedLattice = resolveTiling(
    { kind: "lattice", cellScale: 1.5, clip: COND_SPHERE },
    2,
  );

  const sourceFor = (
    tiling: ResolvedLatticeTiling,
    {
      escape = 0,
      lens = 0,
      plane = 0,
      bulb = 0,
      finish = 0,
      pattern = 0,
      trap = null,
      condensation = null,
      trapGeometry = 0,
      schedule = 0,
      chaos = 0,
    }: {
      escape?: number;
      lens?: number;
      plane?: number;
      bulb?: number;
      finish?: number;
      pattern?: number;
      trap?: ShapeSpec | null;
      condensation?: readonly ShapeSpec[] | null;
      trapGeometry?: number;
      schedule?: number;
      chaos?: number;
    } = {},
  ): string =>
    surfaceFragmentResolvedFor(
      escape,
      lens,
      0,
      plane,
      bulb,
      finish,
      pattern,
      undefined,
      trap,
      condensation,
      false,
      trapGeometry,
      schedule,
      chaos,
      tiling,
    );

  it("folds x/z once, evaluates each public core once, and intersects the mandatory ball before the optional clip", () => {
    const source = sourceFor(clippedLattice, { pattern: 1 });
    expect(source).toContain("uniform int uTilingGroup;");
    expect(source).toContain("uniform float uTilingH;");
    expect(source).toContain("float tilingFoldCoordinate(float x, float h)");
    expect(source).toContain("x + h - period * floor((x + h) / period)");
    expect(source).toContain("q.x = tilingFoldCoordinate(q.x, h);");
    expect(source).toContain("q.z = tilingFoldCoordinate(q.z, h);");
    expect(source).not.toContain("q.y = tilingFoldCoordinate(q.y, h);");
    expect(source).toContain("uTilingGroup != 7");
    expect(countOccurrences(source, "q = tilingFold(p, uTilingH);")).toBe(1);
    expect(countOccurrences(source, "if (!surfaceTilingFold(p, q))")).toBe(3);
    expect(
      countOccurrences(source, "float inner = surfaceDETilingCore(q, cutoff);"),
    ).toBe(1);
    expect(
      countOccurrences(source, "float inner = surfaceDETilingCore(q);"),
    ).toBe(1);
    expect(
      countOccurrences(
        source,
        "float inner = surfaceDETilingCore(q, firstChoice, trap, rings, sheets);",
      ),
    ).toBe(1);
    expect(countOccurrences(source, "length(q) - uVisibleRadius")).toBe(3);
    expect(
      countOccurrences(source, "return max(bounded, tilingClipSdf(q));"),
    ).toBe(3);
    expect(sourceFor(lattice)).not.toContain("tilingClipSdf");
  });

  it("attributes copied material channels to the folded hit and leaves world lighting alone", () => {
    const source = sourceFor(lattice, { finish: 1, pattern: 1 });
    expect(source).toContain("surfaceTilingHitPoint.y / uVisibleRadius");
    expect(source).toContain("length(surfaceTilingHitPoint) / uVisibleRadius");
    expect(source).toContain("patternSource = surfaceTilingHitPoint;");
    expect(source).toContain("finishShade(base, pos, n, rd");
  });

  it("source-generates and size-gates inverse, lens, floor, condensation, escape, and bulb programs", () => {
    const cases: readonly {
      name: string;
      options: NonNullable<Parameters<typeof sourceFor>[1]>;
    }[] = [
      { name: "inverse", options: {} },
      { name: "lens", options: { lens: 1 } },
      { name: "floor", options: { plane: 1 } },
      { name: "finish/pattern", options: { finish: 1, pattern: 1 } },
      {
        name: "condensation/schedule/chaos",
        options: {
          condensation: [COND_SPHERE],
          schedule: 1,
          chaos: 1,
        },
      },
      { name: "escape", options: { escape: 1 } },
      {
        name: "escape trap geometry",
        options: { escape: 1, trap: COND_SPHERE, trapGeometry: 1 },
      },
      { name: "bulb trap", options: { bulb: 1, trap: COND_SPHERE } },
    ];
    for (const { name, options } of cases) {
      const resolved = sourceFor(lattice, options);
      const emitted = surfaceFragmentFor(
        options.escape ?? 0,
        options.lens ?? 0,
        0,
        options.plane ?? 0,
        options.bulb ?? 0,
        options.finish ?? 0,
        options.pattern ?? 0,
        undefined,
        options.trap ?? null,
        options.condensation ?? null,
        false,
        options.trapGeometry ?? 0,
        options.schedule ?? 0,
        options.chaos ?? 0,
        lattice,
      );
      expect(emitted.length, name).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      const mustStrip =
        (options.plane ?? 0) !== 0 ||
        resolved.length > SURFACE_GLSL_STRIP_BYTES;
      expect(emitted === resolved, name).toBe(!mustStrip);
      if (mustStrip) expect(emitted, name).not.toContain("//");
      expect(resolved, name).toContain("surfaceDETilingCore");
      expect(resolved, name).toContain("length(q) - uVisibleRadius");
    }
  });

  it("keeps scale and authority-radius changes live while kind and clip changes recompile", () => {
    const material = createSurfaceMaterial();
    const first = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1);
    setSurfaceSystem(material, de3([map3()]), [black], undefined, first);
    const firstSource = material.fragmentShader;
    const firstVersion = material.version;
    expect(materialSurfaceTiling(material)).toBe(first);
    expect(material.uniforms.uTilingGroup.value).toBe(7);
    expect(material.uniforms.uTilingH.value).toBe(1.5);
    expect(material.defines.SURFACE_TILING).toBe(1);

    const scaleOnly = resolveTiling({ kind: "lattice", cellScale: 2 }, 1);
    setSurfaceSystem(material, de3([map3()]), [black], undefined, scaleOnly);
    expect(material.version).toBe(firstVersion);
    expect(material.fragmentShader).toBe(firstSource);
    expect(materialSurfaceTiling(material)).toBe(scaleOnly);
    expect(material.uniforms.uTilingH.value).toBe(2);

    const radiusThreeDe = { ...de3([map3()]), visibleBoundingRadius: 3 };
    const radiusOnly = resolveTiling({ kind: "lattice", cellScale: 1 }, 3);
    setSurfaceSystem(material, radiusThreeDe, [black], undefined, radiusOnly);
    expect(material.version).toBe(firstVersion);
    expect(material.fragmentShader).toBe(firstSource);
    expect(materialSurfaceTiling(material)).toBe(radiusOnly);
    expect(material.uniforms.uTilingH.value).toBe(3);

    const clipped = resolveTiling(
      { kind: "lattice", cellScale: 1, clip: COND_SPHERE },
      3,
    );
    setSurfaceSystem(material, radiusThreeDe, [black], undefined, clipped);
    expect(material.version).toBeGreaterThan(firstVersion);
    expect(material.fragmentShader).toContain("tilingClipSdf");

    const clippedVersion = material.version;
    const finite = resolveTiling({ group: "a3" })!;
    setSurfaceSystem(material, de3([map3()]), [black], undefined, finite);
    expect(material.version).toBeGreaterThan(clippedVersion);
    expect(material.uniforms.uTilingGroup.value).toBe(1);
    expect(material.uniforms.uTilingH.value).toBe(1);

    setSurfaceSystem(material, de3([map3()]), [black], undefined, null);
    expect(material.uniforms.uTilingGroup.value).toBe(0);
    expect(material.uniforms.uTilingH.value).toBe(1);
  });

  it("retains the finite clip and composition refusals", () => {
    expect(() => sourceFor({ ...lattice, h: lattice.h + 1 })).toThrow(
      /canonical resolved geometry/,
    );
    expect(() =>
      sourceFor(
        resolveTiling({ kind: "lattice", cellScale: 1.5, clip: MESH_SHAPE }, 1),
      ),
    ).toThrow(/mesh clips are refused/);
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        0,
        1,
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
        lattice,
      ),
    ).toThrow(/cannot compile into the balloon variant/);
    const material = createSurfaceMaterial();
    expect(() =>
      setSurfaceSystem(material, de3([map3()]), [black], undefined, lattice),
    ).toThrow(/does not match the estimator authority/);
    expect(() =>
      setSurfaceSystem(
        material,
        {
          ...de3([map3()], {
            order: 3,
            plane: "xz",
            stepCos: -0.5,
            stepSin: Math.sqrt(3) / 2,
          }),
          visibleBoundingRadius: lattice.radius,
        },
        [black],
        undefined,
        lattice,
      ),
    ).not.toThrow();
    expect(material.uniforms.uSymOrder.value).toBe(3);
    expect(material.uniforms.uTilingGroup.value).toBe(7);
  });

  it("marches the presentation carrier instead of the visible sphere", () => {
    const source = sourceFor(lattice);
    // The shared carrier source is emitted once.
    expect(source).toContain("struct LatticeCarrierInterval {");
    expect(source).toContain(
      "LatticeCarrierInterval latticePresentationInterval(",
    );
    expect(source).toContain("bool latticePresentationContains(");
    expect(source).toContain("float latticePresentationVisibility(");
    expect(source).toContain("latticePresentationFogCoordinate");
    // The march entry gate became the carrier interval: no sphere gate.
    expect(source).toContain(
      "LatticeCarrierInterval latticeCarrier = latticePresentationInterval(",
    );
    expect(source).toContain("if (!latticeCarrier.ok || uTilingGroup != 7) {");
    expect(source).toContain("float t = latticeCarrier.tEnter;");
    expect(source).toContain("float tFar = latticeCarrier.tFar;");
    expect(source).not.toContain("float disc = b * b - c;");
    expect(source).not.toContain("float sq = sqrt(disc);");
    expect(source).toContain("pos, uVisibleRadius * 8.0, uTilingPresentationR");
    expect(source).toContain("col = mix(background, col, latticeVisibility);");
    expect(source).toContain(
      "outTraceLayer = traceLayer(\n      latticeVisibility,",
    );
  });

  it("makes out-of-carrier probe taps open space and bounds shadow and ground rays by their own carriers", () => {
    const source = sourceFor(lattice, { plane: 1 });
    // The plain probe overload guards with the contains predicate.
    expect(source).toContain(
      "if (!latticePresentationContains(p, uVisibleRadius, uTilingPresentationR)) {",
    );
    expect(source).toContain("return 2.0 * uTilingPresentationR;");
    // Shadow rays compute their own carrier and exit at its tFar.
    expect(source).toContain(
      "LatticeCarrierInterval shadowCarrier = latticePresentationInterval(",
    );
    expect(source).toContain("ts > shadowCarrier.tFar");
    // Ground plane: the ball corridor and the AO reach certificate are
    // replaced by carrier tests for the infinite lattice.
    expect(source).not.toContain("float corridor = uGroundBallR * 1.05");
    expect(source).not.toContain(
      "length(sp - uGroundBallC) > uGroundBallR * 1.05",
    );
    expect(source).not.toContain("float reach = uGroundBallR * (1.02");
    expect(source).toContain(
      "LatticeCarrierInterval groundShadowCarrier = latticePresentationInterval(",
    );
    // The old single-ball exits are gone from the hit path too.
    expect(source).not.toContain("length(sp) > uVisibleRadius * 1.05");
  });

  it("derives the live presentation radius uniform from the authority radius", () => {
    const material = createSurfaceMaterial();
    const radiusThreeDe = { ...de3([map3()]), visibleBoundingRadius: 3 };
    const radiusThree = resolveTiling({ kind: "lattice", cellScale: 1 }, 3);
    setSurfaceSystem(material, radiusThreeDe, [black], undefined, radiusThree);
    expect(material.uniforms.uTilingPresentationR.value).toBe(30);
    setSurfaceSystem(material, de3([map3()]), [black], undefined, null);
    expect(material.uniforms.uTilingPresentationR.value).toBe(10);
  });

  it("recompiles only the source-generated fade onset, never an outer-radius-only candidate", () => {
    const material = createSurfaceMaterial();
    const base = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1);
    setSurfaceSystem(material, de3([map3()]), [black], undefined, base);
    const baseVersion = material.version;
    const baseSource = material.fragmentShader;

    const widerOuter = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1, {
      fadeStartRadiusMult: 8,
      outerRadiusMult: 12,
    });
    setSurfaceSystem(material, de3([map3()]), [black], undefined, widerOuter);
    expect(material.version).toBe(baseVersion);
    expect(material.fragmentShader).toBe(baseSource);
    expect(material.uniforms.uTilingPresentationR.value).toBe(12);

    const laterFade = resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1, {
      fadeStartRadiusMult: 9,
      outerRadiusMult: 12,
    });
    setSurfaceSystem(material, de3([map3()]), [black], undefined, laterFade);
    expect(material.version).toBeGreaterThan(baseVersion);
    expect(material.fragmentShader).toContain(
      "pos, uVisibleRadius * 9.0, uTilingPresentationR",
    );
  });
});
