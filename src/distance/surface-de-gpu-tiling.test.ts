import {
  resolveTiling,
  type ResolvedFiniteTiling,
  tilingGroupCode,
  tilingFoldSource,
  TILING_GROUP_INFO,
  type ResolvedLatticeTiling,
  LATTICE_TILING_CODE,
  latticeFoldSource,
} from "../shape/tiling";
import { GEAR_SHAPE, PEACE_SIGN_SHAPE } from "../shape/shapes";
import {
  type SurfaceGpuGroundPlane,
  packSurfaceGpuParams,
  packEscapeGpuParams,
  packBulbGpuParams,
} from "./surface-de-gpu-pack";
import { SURFACE_GPU_TILING_BYTES } from "./surface-de-gpu-layout";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import {
  kernelOpts,
  CONDENSATION_SPHERE,
  condensationTransforms,
  foldSystemTransforms,
  withSchedule3,
  fourDSystemTransforms,
  withSchedule4,
  view4,
  canonicalMandelbox,
  rotatedBoxfold,
  canonicalBulb,
  escape4Mandelbox,
  escape4RotatedBoxfold,
  spherefoldFinalTransform,
  fourDBoxfoldFinalTransform,
  MESH_SHAPE,
  fourDSpherefoldSystemTransforms,
} from "./surface-de-gpu.fixture";
import { resolveShapeTrap } from "../shape/shape-trap";
import type { Vec3 } from "../shape/vec";
import { buildSurfaceDE } from "./surface-de-build";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import {
  packSurface4GpuParams,
  packEscape4GpuParams,
} from "./surface-de-gpu-pack4";
import { buildEscapeDE } from "./escape-de";
import { buildBulbDE } from "./bulb-de";
import { buildEscapeDE4 } from "./escape-de-4d";

describe("finite reflection tiling WGSL and params ABI", () => {
  const tiled3 = resolveTiling({ group: "b3", clip: GEAR_SHAPE })!;
  const tiled4 = resolveTiling({ group: "f4", clip: GEAR_SHAPE })!;
  const plane: SurfaceGpuGroundPlane = {
    y: -1.25,
    fadeStart: 2,
    fadeEnd: 4,
    ballCenter: [0, 0, 0],
    ballRadius: 4,
    albedo: [0.4, 0.5, 0.6],
  };

  function expectTilingTail(
    plain: ArrayBuffer,
    tiled: ArrayBuffer,
    tiling: ResolvedFiniteTiling,
  ): void {
    expect(SURFACE_GPU_TILING_BYTES).toBe(16);
    expect(tiled.byteLength).toBe(plain.byteLength + 16);
    expect(new Uint8Array(tiled, 0, plain.byteLength)).toEqual(
      new Uint8Array(plain),
    );
    const view = new DataView(tiled);
    expect(view.getUint32(plain.byteLength, true)).toBe(
      tilingGroupCode(tiling.group),
    );
    expect(Array.from(new Uint8Array(tiled, plain.byteLength + 4, 12))).toEqual(
      new Array(12).fill(0),
    );
  }

  function withTilingChaos3(de: SurfaceDE): SurfaceDE {
    return {
      ...de,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: Uint8Array.from(
          de.condensation?.emitters.map(() => 0) ?? [],
        ),
      },
    };
  }

  function withTilingChaos4(de: SurfaceDE4): SurfaceDE4 {
    return {
      ...de,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: Uint8Array.from(
          de.condensation?.emitters.map(() => 0) ?? [],
        ),
      },
    };
  }

  it("keeps omitted, undefined, and null source byte-identical for all seven cores in every mode", () => {
    for (const core of [
      "affine",
      "fold",
      "escape",
      "bulb",
      "affine4",
      "fold4",
      "escape4",
    ] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const classic = surfaceDeKernelWgsl(kernelOpts({ core, mode }));
        expect(
          surfaceDeKernelWgsl(kernelOpts({ core, mode, tiling: undefined })),
        ).toBe(classic);
        expect(
          surfaceDeKernelWgsl(kernelOpts({ core, mode, tiling: null })),
        ).toBe(classic);
        expect(classic).not.toContain("tilingGroup");
        expect(classic).not.toContain("TilingFoldResult");
      }
    }
  });

  it("wraps all seven public cores outside their untouched bodies and emits the shared dimensional fold plus analytic clip", () => {
    for (const core of ["affine", "fold", "escape", "bulb"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: tiled3, pattern: true }),
      );
      expect(wgsl).toContain(tilingFoldSource(tiled3.info, "wgsl"));
      expect(wgsl).toContain("tilingGroup: u32");
      expect(wgsl).toContain(
        `if (params.tilingGroup != ${tilingGroupCode(tiled3.group)}u)`,
      );
      expect(wgsl).toContain("fn tilingClipSdf(p: vec3f) -> f32");
      expect(wgsl).toContain("fn surfaceDETilingCore(");
      expect(wgsl).toContain("fn surfaceDE(pIn: vec3f");
      expect(wgsl).toContain("let folded = tilingFold(pIn);");
      expect(wgsl).toContain("return max(inner, tilingClipSdf(folded.point));");
      expect(wgsl).toContain("info.tilingPoint = vec4f(folded.point, 0.0)");
    }

    for (const core of ["affine4", "fold4", "escape4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: tiled4, pattern: true }),
      );
      // This exact shared-emitter inclusion pins F4's named fourth root,
      // including its non-zero w coefficient, instead of accepting a 3D
      // root table padded with zero.
      expect(wgsl).toContain(tilingFoldSource(TILING_GROUP_INFO.f4, "wgsl"));
      expect(wgsl).toContain("point: vec4f");
      expect(wgsl).toContain("fn surfaceDETilingCore(qIn: vec4f");
      expect(wgsl).toContain("fn surfaceDE(pIn: vec3f");
      expect(wgsl).toContain(
        "return max(inner, tilingClipSdf(folded.point.xyz));",
      );
      expect(wgsl).toContain("info.tilingPoint = folded.point");
      if (core === "escape4") {
        expect(wgsl).toContain("let folded = tilingFold(liftEscape4(pIn));");
        expect(wgsl).toContain("surfaceDETilingCore(folded.point, cutoff, li)");
      } else {
        // The 4D descent cores compile the composed slab wrapper under
        // their default slabExt: the point path keeps the exact point
        // call, and the split's walls/cut enumerator and per-piece loop
        // are present beside it.
        expect(wgsl).toContain(
          "let q0 = rotorInvApply4(vec4f(pIn, params.w0));",
        );
        expect(wgsl).toContain("let folded = tilingFold(q0);");
        expect(wgsl).toContain(
          "surfaceDETilingCore(folded.point, vec4f(0.0), cutoff, li)",
        );
        expect(wgsl).toContain("var<private> tilingWalls: array<vec4f, 24>");
        expect(wgsl).toContain(
          "fn tilingSlabCuts(q0: vec4f, e: vec4f, cuts: ptr<function, array<f32, 26>>) -> u32",
        );
        expect(wgsl).toContain(
          "let inner = surfaceDETilingCore(mid, ext, cutoff, li)",
        );
        expect(wgsl).toContain("return max(bound, 0.0);");
      }
    }
  });

  it("composes outside lens, probe, floor, finish, pattern, condensation, schedule, chaos, and forward trap variants", () => {
    const descent = surfaceDeKernelWgsl(
      kernelOpts({
        core: "fold4",
        mode: "shade",
        tiling: tiled4,
        lens: true,
        groundPlane: true,
        finish: true,
        pattern: true,
        shadeDeWidth: 1,
        schedule: { mapCount: 1, scheduleMapCount: 1 },
        condensation: {
          mapCount: 1,
          emitters: [
            { shape: CONDENSATION_SPHERE, shadeIndex: 1, sigmaMin: 1 },
          ],
        },
        chaos: { activeStateCount: 1, predecessorMasks: [1] },
      }),
    );
    expect(descent).toContain("fn surfaceDEProbeTilingCore(");
    expect(descent).toContain("fn surfaceDEProbe(pIn: vec3f");
    expect(descent).toContain("fn shadeGroundPlane(");
    expect(descent).toContain("fn finishShade(");
    expect(descent).toContain("fn patternShade(");
    expect(descent).toContain("fn condensationTerm(");
    expect(descent).toContain("fn scheduleBound(");
    expect(descent).toContain("fn chaosAllows(");

    const trap = resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: 1,
      mode: "threshold",
      threshold: 0.2,
      fade: 0.05,
    });
    const forward = surfaceDeKernelWgsl(
      kernelOpts({
        core: "escape",
        mode: "shade",
        tiling: tiled3,
        groundPlane: true,
        shapeTrap: trap.spec,
        pattern: true,
      }),
    );
    expect(forward).toContain("shapeTrap: f32");
    expect(forward).toContain("tilingPoint: vec4f");
    expect(forward).toContain("fn surfaceDEHitInfoTilingCore(");
  });

  it("wraps finite tiling in the 3D Balloon union for value, probe, hit attribution and paired march in all four descent cores", () => {
    for (const core of ["affine", "fold", "affine4", "fold4"] as const) {
      const fourD = core.endsWith("4");
      for (const lens of [false, true]) {
        const source = surfaceDeKernelWgsl(
          kernelOpts({
            core,
            mode: "shade",
            lens,
            balloon: true,
            tiling: fourD ? tiled4 : tiled3,
            pattern: true,
            finish: true,
            shadeDeWidth: core.startsWith("fold") ? 1 : undefined,
          }),
        );
        expect(source).toContain("fn surfaceDEFractal(pIn: vec3f, cutoff: f32");
        expect(source).toContain("let dF = surfaceDEFractal(pIn, cutoff, li);");
        expect(source).toContain(
          "let dS = inv.w * surfaceDEFractal(inv.xyz, innerCutoff, li);",
        );
        expect(source).toContain("fn surfaceDEHitInfoFractal(p: vec3f");
        expect(source).toContain(
          "var hi = surfaceDEHitInfoFractal(inv.xyz, li);",
        );
        expect(source).toContain("hi.colorPos = inv.xyz;");
        expect(source).toContain("if (dS < dF)");
        expect(source).toContain("hi.shell = 0.0;");
        expect(source).toContain(
          "length(hi.colorPos - params.balloonCenter) / params.balloonRho",
        );
        expect(source).toContain("info.tilingPoint = ");
        expect(source).toContain("tilingPoint: vec4f");
        expect(source).toContain("vec4f(0.0), vec3f(0.0), 0.0)");
        if (fourD) {
          // The 4D descent cores compile the composed slab wrapper under
          // their default slabExt: the point path keeps the exact point
          // call, and the split's walls/cut enumerator and per-piece loop
          // are present beside it.
          expect(source).toContain(
            "let q0 = rotorInvApply4(vec4f(pIn, params.w0));",
          );
          expect(source).toContain("let folded = tilingFold(q0);");
          expect(source).toContain(
            "surfaceDETilingCore(folded.point, vec4f(0.0), cutoff, li)",
          );
          expect(source).toContain(
            "var<private> tilingWalls: array<vec4f, 24>",
          );
          expect(source).toContain(
            "let inner = surfaceDETilingCore(mid, ext, cutoff, li)",
          );
          expect(source).toMatch(
            /fn surfaceDEHitInfoTilingCore\((?:qIn|pFolded): vec4f/,
          );
        } else {
          expect(source).toContain("let folded = tilingFold(pIn);");
          expect(source).toContain(
            "surfaceDETilingCore(folded.point, cutoff, li)",
          );
          expect(source).toContain("hi.tilingPoint.y / visR");
        }
        if (core.startsWith("fold")) {
          expect(source).toContain("fn surfaceDEProbeFractal(pIn: vec3f");
          expect(source).toContain(
            "surfaceDEProbeFractal(inv.xyz, innerCutoff, li)",
          );
          expect(source).toContain(
            "let dF = surfaceDEProbeFractal(p, 0.0, li);",
          );
        }
        if (lens) {
          const march = surfaceDeKernelWgsl(
            kernelOpts({
              core,
              mode: "march",
              lens,
              balloon: true,
              tiling: fourD ? tiled4 : tiled3,
            }),
          );
          if (fourD) {
            // The composed arm's march-sample twin carries the wall split
            // (the piece loop rides the lens march pair), so the balloon
            // union wraps a split-aware twin.
            expect(march).toContain("fn surfaceDEMarchFractal(pIn: vec3f");
            expect(march).toContain(
              "let inner = surfaceDEMarchFractal(inv.xyz, innerCutoff, li);",
            );
            expect(march).toContain("tilingSlabCuts(q0, e, &cuts)");
            expect(march).toContain(
              "let pair = surfaceDEMarchLens(mid, ext, cutoff, li);",
            );
            expect(march).toContain(
              "bound = vec2f(min(bound.x, stride), min(bound.y, d));",
            );
          } else {
            expect(march).toContain("fn surfaceDEMarchFractal(pIn: vec3f");
            expect(march).toContain(
              "let inner = surfaceDEMarchFractal(inv.xyz, innerCutoff, li);",
            );
            expect(march).toContain("surfaceDEMarchLens(folded.point");
            expect(march).toContain(
              "max(inner, vec2f(tilingClipSdf(folded.point",
            );
          }
        }
      }
    }
  });

  it("preserves the frozen Balloon prefix and appends finite tiling after all authored descent tails in both dimensions", () => {
    const balloon = { center: [0, 0, 0] as Vec3, rho: 3.25, R: 4.5, far: 30 };
    for (const dimension of [3, 4]) {
      for (const condensation of [false, true]) {
        for (const schedule of [false, true]) {
          for (const chaos of [false, true]) {
            let plain: ArrayBuffer;
            let tiled: ArrayBuffer;
            if (dimension === 3) {
              let de = condensation
                ? buildSurfaceDE(condensationTransforms(), null, undefined, {
                    condensationDepthBand: { minDepth: 1, maxDepth: 3 },
                  })
                : buildSurfaceDE(foldSystemTransforms());
              if (schedule) de = withSchedule3(de, 1, 1);
              if (chaos) de = withTilingChaos3(de);
              plain = packSurfaceGpuParams(de, { itemCount: 1 }, balloon);
              tiled = packSurfaceGpuParams(
                de,
                { itemCount: 1 },
                balloon,
                null,
                tiled3,
              );
            } else {
              let de = condensation
                ? buildSurfaceDE4(condensationTransforms(), null, undefined, {
                    condensationDepthBand: { minDepth: 1, maxDepth: 3 },
                  })
                : buildSurfaceDE4(fourDSystemTransforms());
              if (schedule) de = withSchedule4(de, 1, 1);
              if (chaos) de = withTilingChaos4(de);
              plain = packSurface4GpuParams(
                de,
                view4(),
                { itemCount: 1 },
                balloon,
              );
              tiled = packSurface4GpuParams(
                de,
                view4(),
                { itemCount: 1 },
                balloon,
                null,
                tiled4,
              );
            }
            expectTilingTail(plain, tiled, dimension === 3 ? tiled3 : tiled4);
            const view = new DataView(tiled);
            const offset = dimension === 3 ? 288 : 576;
            expect(view.getFloat32(offset + 12, true)).toBe(balloon.rho);
            expect(view.getFloat32(offset + 16, true)).toBe(balloon.R);
          }
        }
      }
    }
  });

  it("appends one live word and twelve zero pad bytes for the packer serving every core", () => {
    const surface3 = buildSurfaceDE(foldSystemTransforms());
    const escape3 = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    const bulb = buildBulbDE([canonicalBulb()]);
    const surface4 = buildSurfaceDE4(fourDSystemTransforms());
    const escape4 = buildEscapeDE4([
      escape4Mandelbox(),
      escape4RotatedBoxfold(),
    ]);
    const run = { itemCount: 3 };

    const packers = [
      {
        name: "affine",
        plain: () => packSurfaceGpuParams(surface3, run),
        tiled: () => packSurfaceGpuParams(surface3, run, null, null, tiled3),
        tiling: tiled3,
      },
      {
        name: "fold",
        plain: () => packSurfaceGpuParams(surface3, run),
        tiled: () => packSurfaceGpuParams(surface3, run, null, null, tiled3),
        tiling: tiled3,
      },
      {
        name: "escape",
        plain: () => packEscapeGpuParams(escape3, run),
        tiled: () => packEscapeGpuParams(escape3, run, null, null, tiled3),
        tiling: tiled3,
      },
      {
        name: "bulb",
        plain: () => packBulbGpuParams(bulb, run),
        tiled: () => packBulbGpuParams(bulb, run, null, null, tiled3),
        tiling: tiled3,
      },
      {
        name: "affine4",
        plain: () => packSurface4GpuParams(surface4, view4(), run),
        tiled: () =>
          packSurface4GpuParams(surface4, view4(), run, null, null, tiled4),
        tiling: tiled4,
      },
      {
        name: "fold4",
        plain: () => packSurface4GpuParams(surface4, view4(), run),
        tiled: () =>
          packSurface4GpuParams(surface4, view4(), run, null, null, tiled4),
        tiling: tiled4,
      },
      {
        name: "escape4",
        plain: () => packEscape4GpuParams(escape4, view4(), run),
        tiled: () =>
          packEscape4GpuParams(escape4, view4(), run, null, null, tiled4),
        tiling: tiled4,
      },
    ];
    for (const entry of packers) {
      expect(entry.name).toBeTruthy();
      expectTilingTail(entry.plain(), entry.tiled(), entry.tiling);
    }
  });

  it("places the tiling word after every 3D and 4D descent-tail combination, including the corrected 560/848 maxima", () => {
    for (const dimension of [3, 4] as const) {
      for (const condensation of [false, true]) {
        for (const schedule of [false, true]) {
          for (const chaos of [false, true]) {
            for (const groundPlane of [false, true]) {
              if (dimension === 3) {
                let de = condensation
                  ? buildSurfaceDE(condensationTransforms(), null, undefined, {
                      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
                    })
                  : buildSurfaceDE(foldSystemTransforms());
                if (schedule) de = withSchedule3(de, 1, 1);
                if (chaos) de = withTilingChaos3(de);
                const gp = groundPlane ? plane : null;
                const plain = packSurfaceGpuParams(
                  de,
                  { itemCount: 1 },
                  null,
                  gp,
                );
                const tiled = packSurfaceGpuParams(
                  de,
                  { itemCount: 1 },
                  null,
                  gp,
                  tiled3,
                );
                expectTilingTail(plain, tiled, tiled3);
                if (condensation && schedule && chaos && groundPlane) {
                  expect(tiled.byteLength).toBe(560);
                }
              } else {
                let de = condensation
                  ? buildSurfaceDE4(condensationTransforms(), null, undefined, {
                      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
                    })
                  : buildSurfaceDE4(fourDSystemTransforms());
                if (schedule) de = withSchedule4(de, 1, 1);
                if (chaos) de = withTilingChaos4(de);
                const gp = groundPlane ? plane : null;
                const plain = packSurface4GpuParams(
                  de,
                  view4(),
                  { itemCount: 1 },
                  null,
                  gp,
                );
                const tiled = packSurface4GpuParams(
                  de,
                  view4(),
                  { itemCount: 1 },
                  null,
                  gp,
                  tiled4,
                );
                expectTilingTail(plain, tiled, tiled4);
                if (condensation && schedule && chaos && groundPlane) {
                  expect(tiled.byteLength).toBe(848);
                }
              }
            }
          }
        }
      }
    }
  });

  it("appends after the lens and every forward trap tail without moving a frozen byte", () => {
    const lens3 = buildSurfaceDE(
      foldSystemTransforms(),
      spherefoldFinalTransform(),
    );
    const lens4 = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    expectTilingTail(
      packSurfaceGpuParams(lens3, { itemCount: 1 }),
      packSurfaceGpuParams(lens3, { itemCount: 1 }, null, null, tiled3),
      tiled3,
    );
    expectTilingTail(
      packSurface4GpuParams(lens4, view4(), { itemCount: 1 }),
      packSurface4GpuParams(
        lens4,
        view4(),
        { itemCount: 1 },
        null,
        null,
        tiled4,
      ),
      tiled4,
    );

    const trap = resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      rotation: [0.2, 0, 0.4],
      scale: 0.7,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.05,
    });
    const escape3 = buildEscapeDE([canonicalMandelbox()]);
    const bulb = buildBulbDE([canonicalBulb()]);
    const escape4 = buildEscapeDE4([escape4Mandelbox()]);
    expectTilingTail(
      packEscapeGpuParams(escape3, { itemCount: 1 }, null, trap),
      packEscapeGpuParams(escape3, { itemCount: 1 }, null, trap, tiled3),
      tiled3,
    );
    expectTilingTail(
      packBulbGpuParams(bulb, { itemCount: 1 }, null, trap),
      packBulbGpuParams(bulb, { itemCount: 1 }, null, trap, tiled3),
      tiled3,
    );
    expectTilingTail(
      packEscape4GpuParams(escape4, view4(), { itemCount: 1 }, null, trap),
      packEscape4GpuParams(
        escape4,
        view4(),
        { itemCount: 1 },
        null,
        trap,
        tiled4,
      ),
      tiled4,
    );
  });

  it("packs finite tiling with symmetry while retaining dimension, canonical, mesh, lattice-balloon, and slab guards", () => {
    const wrong3 = resolveTiling({ group: "a4" })!;
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "fold", tiling: wrong3 })),
    ).toThrow(/a4 is 4D.*3D core/);
    expect(() =>
      packSurface4GpuParams(
        buildSurfaceDE4(fourDSystemTransforms()),
        view4(),
        { itemCount: 1 },
        null,
        null,
        tiled3,
      ),
    ).toThrow(/b3 is 3D.*4D core/);

    const nonCanonical = {
      ...tiled3,
      info: { ...tiled3.info },
    } satisfies ResolvedFiniteTiling;
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ tiling: nonCanonical })),
    ).toThrow(/canonical resolveTiling result/);
    const meshTiling = resolveTiling({ group: "b3", clip: MESH_SHAPE })!;
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ tiling: meshTiling })),
    ).toThrow(/mesh-bearing tiling clips/);
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          tiling: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1),
          balloon: true,
        }),
      ),
    ).toThrow(/tiling\+balloon/);

    const symmetric3: SurfaceDE = {
      ...buildSurfaceDE(foldSystemTransforms()),
      symmetry: {
        ...buildSurfaceDE(foldSystemTransforms()).symmetry,
        order: 3,
      },
    };
    const symmetricParams = packSurfaceGpuParams(
      symmetric3,
      { itemCount: 1 },
      null,
      null,
      tiled3,
    );
    expect(new DataView(symmetricParams).getUint32(40, true)).toBe(3);
    expectTilingTail(
      packSurfaceGpuParams(symmetric3, { itemCount: 1 }),
      symmetricParams,
      tiled3,
    );
    // The finite arm's slab now composes through the wall split for a
    // segment-exact fold set: the affine system packs a real sliceHalfW.
    const tiledSlabParams = packSurface4GpuParams(
      buildSurfaceDE4(fourDSystemTransforms()),
      view4({ sliceHalfW: 0.1 }),
      { itemCount: 1 },
      null,
      null,
      tiled4,
    );
    expect(new DataView(tiledSlabParams).getFloat32(420, true)).toBeCloseTo(
      0.1,
      6,
    );
    // The lattice arm and a swirl final keep their guards; a NONLINEAR
    // fold set now packs through the split-plus-cover composition.
    expect(() =>
      packSurface4GpuParams(
        buildSurfaceDE4(fourDSystemTransforms()),
        view4({ sliceHalfW: 0.1 }),
        { itemCount: 1 },
        null,
        null,
        resolveTiling(
          { kind: "lattice", cellScale: 1.5 },
          buildSurfaceDE4(fourDSystemTransforms()).visibleBoundingRadius,
        ),
      ),
    ).toThrow(/lattice tiling\+4D slab/);
    const coverTiledParams = packSurface4GpuParams(
      buildSurfaceDE4(fourDSpherefoldSystemTransforms()),
      view4({ sliceHalfW: 0.1 }),
      { itemCount: 1 },
      null,
      null,
      tiled4,
    );
    expect(new DataView(coverTiledParams).getFloat32(420, true)).toBeCloseTo(
      0.1,
      6,
    );

    const balloon = {
      center: [0, 0, 0] as [number, number, number],
      rho: 1,
      R: 2,
      far: 4,
    };
    expect(() =>
      packSurfaceGpuParams(
        buildSurfaceDE(foldSystemTransforms()),
        { itemCount: 1 },
        balloon,
        null,
        tiled3,
      ),
    ).not.toThrow();
  });
});

describe("mirrored lattice WGSL and params ABI", () => {
  const lattice3 = resolveTiling(
    { kind: "lattice", cellScale: 1.75, clip: GEAR_SHAPE },
    3.25,
  );
  const lattice4 = resolveTiling(
    { kind: "lattice", cellScale: 1.5, clip: GEAR_SHAPE },
    5.5,
  );
  const plane: SurfaceGpuGroundPlane = {
    y: -1.25,
    fadeStart: 2,
    fadeEnd: 4,
    ballCenter: [0, 0, 0],
    ballRadius: 4,
    albedo: [0.4, 0.5, 0.6],
  };

  function expectLatticeTail(
    plain: ArrayBuffer,
    tiled: ArrayBuffer,
    tiling: ResolvedLatticeTiling,
  ): void {
    expect(SURFACE_GPU_TILING_BYTES).toBe(16);
    expect(tiled.byteLength).toBe(plain.byteLength + 16);
    expect(new Uint8Array(tiled, 0, plain.byteLength)).toEqual(
      new Uint8Array(plain),
    );
    const view = new DataView(tiled);
    expect(view.getUint32(plain.byteLength, true)).toBe(LATTICE_TILING_CODE);
    expect(view.getFloat32(plain.byteLength + 4, true)).toBe(
      Math.fround(tiling.h),
    );
    // The tail's third word is the resolved outer presentation radius,
    // zero for finite tails. Fade onset is source-generated, so the final
    // pad word remains frozen zero for every policy candidate.
    expect(view.getFloat32(plain.byteLength + 8, true)).toBe(
      Math.fround(tiling.presentation.outerRadius),
    );
    expect(Array.from(new Uint8Array(tiled, plain.byteLength + 12, 4))).toEqual(
      new Array(4).fill(0),
    );
  }

  it("emits the floor-modulo x/z lattice and mandatory ball wrapper for every 3D core and mode", () => {
    for (const core of ["affine", "fold", "escape", "bulb"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(
          kernelOpts({ core, mode, tiling: lattice3, pattern: true }),
        );
        expect(wgsl).toContain(latticeFoldSource("wgsl", 3, "tilingFold"));
        expect(wgsl).toContain("tilingGroup: u32");
        expect(wgsl).toContain("tilingH: f32");
        expect(wgsl).toContain(
          `if (params.tilingGroup != ${LATTICE_TILING_CODE}u)`,
        );
        expect(wgsl).toContain("let folded = tilingFold(pIn, params.tilingH);");
        expect(wgsl).toContain(
          `let bounded = max(inner, length(folded) - params.${
            core === "affine" || core === "fold"
              ? "visibleRadius"
              : "boundingRadius"
          });`,
        );
        expect(wgsl).toContain("return max(bounded, tilingClipSdf(folded));");
        expect(wgsl).not.toContain("q.y = tilingFoldCoordinate");
        if (mode === "shade") {
          expect(wgsl).toContain(
            "let folded = tilingFold(rawTilingPoint, params.tilingH);",
          );
          expect(wgsl).toContain("info.tilingPoint = vec4f(folded, 0.0)");
          expect(wgsl).toContain(
            `pos, params.${
              core === "affine" || core === "fold"
                ? "visibleRadius"
                : "boundingRadius"
            } * 8.0, params.tilingPresentationR`,
          );
          expect(wgsl).toContain("col = mix(bg, col, latticeVisibility);");
          expect(wgsl).toContain(
            "let coc = select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), latticeVisibility > 0.0);",
          );
          expect(wgsl).toContain(
            "packSurfaceLayer(latticeVisibility, clamp(fog, 0.0, 1.0), coc)",
          );
        }
      }
    }
  });

  it("lifts before the x/z/w fold and uses the full 4D authority ball for every 4D core and mode", () => {
    for (const core of ["affine4", "fold4", "escape4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(
          kernelOpts({ core, mode, tiling: lattice4, pattern: true }),
        );
        expect(wgsl).toContain(latticeFoldSource("wgsl", 4, "tilingFold"));
        expect(wgsl).toContain("q.w = tilingFoldCoordinate(q.w, h);");
        const lift =
          core === "escape4"
            ? "liftEscape4(pIn)"
            : "rotorInvApply4(vec4f(pIn, params.w0))";
        expect(wgsl).toContain(
          `let folded = tilingFold(${lift}, params.tilingH);`,
        );
        expect(wgsl).toContain(
          `let bounded = max(inner, length(folded) - params.${
            core === "escape4" ? "boundingRadius" : "visRadius4"
          });`,
        );
        expect(wgsl).toContain(
          "return max(bounded, tilingClipSdf(folded.xyz));",
        );
        if (mode === "shade") {
          expect(wgsl).toContain(
            "let folded = tilingFold(rawTilingPoint, params.tilingH);",
          );
          expect(wgsl).toContain("info.tilingPoint = folded");
          expect(wgsl).toContain(
            `pos, params.${
              core === "escape4" ? "boundingRadius" : "visRadius4"
            } * 8.0, params.tilingPresentationR`,
          );
          expect(wgsl).toContain("col = mix(bg, col, latticeVisibility);");
          expect(wgsl).toContain(
            "let coc = select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), latticeVisibility > 0.0);",
          );
        }
      }
    }
  });

  it("packs code, h, and zero padding through all five packers without moving a classic byte", () => {
    const surface3 = buildSurfaceDE(foldSystemTransforms());
    const escape3 = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    const bulb = buildBulbDE([canonicalBulb()]);
    const surface4 = buildSurfaceDE4(fourDSystemTransforms());
    const escape4 = buildEscapeDE4([
      escape4Mandelbox(),
      escape4RotatedBoxfold(),
    ]);
    const run = { itemCount: 3 };
    const tiledSurface3 = resolveTiling(
      { kind: "lattice", cellScale: 1.25 },
      surface3.visibleBoundingRadius,
    );
    const tiledEscape3 = resolveTiling(
      { kind: "lattice", cellScale: 1.5 },
      escape3.boundingRadius,
    );
    const tiledBulb = resolveTiling(
      { kind: "lattice", cellScale: 2 },
      bulb.boundingRadius,
    );
    const tiledSurface4 = resolveTiling(
      { kind: "lattice", cellScale: 1.75 },
      surface4.visibleBoundingRadius,
    );
    const tiledEscape4 = resolveTiling(
      { kind: "lattice", cellScale: 2.25 },
      escape4.boundingRadius,
    );

    expectLatticeTail(
      packSurfaceGpuParams(surface3, run),
      packSurfaceGpuParams(surface3, run, null, null, tiledSurface3),
      tiledSurface3,
    );
    expectLatticeTail(
      packEscapeGpuParams(escape3, run),
      packEscapeGpuParams(escape3, run, null, null, tiledEscape3),
      tiledEscape3,
    );
    expectLatticeTail(
      packBulbGpuParams(bulb, run),
      packBulbGpuParams(bulb, run, null, null, tiledBulb),
      tiledBulb,
    );
    expectLatticeTail(
      packSurface4GpuParams(surface4, view4(), run),
      packSurface4GpuParams(surface4, view4(), run, null, null, tiledSurface4),
      tiledSurface4,
    );
    expectLatticeTail(
      packEscape4GpuParams(escape4, view4(), run),
      packEscape4GpuParams(escape4, view4(), run, null, null, tiledEscape4),
      tiledEscape4,
    );
  });

  it("keeps the lattice tail at the corrected 560/848 maxima", () => {
    let de3 = buildSurfaceDE(condensationTransforms(), null, undefined, {
      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
    });
    de3 = withSchedule3(de3, 1, 1);
    de3 = {
      ...de3,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: Uint8Array.from(
          de3.condensation?.emitters.map(() => 0) ?? [],
        ),
      },
    };
    const tiled3 = resolveTiling(
      { kind: "lattice", cellScale: 1.5 },
      de3.visibleBoundingRadius,
    );
    const plain3 = packSurfaceGpuParams(de3, { itemCount: 1 }, null, plane);
    const packed3 = packSurfaceGpuParams(
      de3,
      { itemCount: 1 },
      null,
      plane,
      tiled3,
    );
    expectLatticeTail(plain3, packed3, tiled3);
    expect(packed3.byteLength).toBe(560);

    let de4 = buildSurfaceDE4(condensationTransforms(), null, undefined, {
      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
    });
    de4 = withSchedule4(de4, 1, 1);
    de4 = {
      ...de4,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: Uint8Array.from(
          de4.condensation?.emitters.map(() => 0) ?? [],
        ),
      },
    };
    const tiled4 = resolveTiling(
      { kind: "lattice", cellScale: 1.25 },
      de4.visibleBoundingRadius,
    );
    const plain4 = packSurface4GpuParams(
      de4,
      view4(),
      { itemCount: 1 },
      null,
      plane,
    );
    const packed4 = packSurface4GpuParams(
      de4,
      view4(),
      { itemCount: 1 },
      null,
      plane,
      tiled4,
    );
    expectLatticeTail(plain4, packed4, tiled4);
    expect(packed4.byteLength).toBe(848);
  });

  it("refuses non-resolver lattice data, authority-radius mismatches, mesh clips, balloon, kaleidoscope, and real slabs", () => {
    const malformed = { ...lattice3, h: lattice3.h + 1 };
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ tiling: malformed })),
    ).toThrow(/canonical resolveTiling result/);

    const surface3 = buildSurfaceDE(foldSystemTransforms());
    expect(() =>
      packSurfaceGpuParams(surface3, { itemCount: 1 }, null, null, lattice3),
    ).toThrow(/does not match the estimator authority/);
    const escape3 = buildEscapeDE([canonicalMandelbox()]);
    expect(() =>
      packEscapeGpuParams(escape3, { itemCount: 1 }, null, null, lattice3),
    ).toThrow(/does not match the estimator authority/);
    const surface4 = buildSurfaceDE4(fourDSystemTransforms());
    expect(() =>
      packSurface4GpuParams(
        surface4,
        view4(),
        { itemCount: 1 },
        null,
        null,
        lattice4,
      ),
    ).toThrow(/does not match the estimator authority/);

    const meshLattice = resolveTiling(
      { kind: "lattice", cellScale: 1.5, clip: MESH_SHAPE },
      3,
    );
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ tiling: meshLattice })),
    ).toThrow(/mesh-bearing tiling clips/);
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ tiling: lattice3, balloon: true })),
    ).toThrow(/tiling\+balloon/);

    const symmetric3: SurfaceDE = {
      ...surface3,
      symmetry: { ...surface3.symmetry, order: 3 },
    };
    const symmetricTiling = resolveTiling(
      { kind: "lattice", cellScale: 1.5 },
      symmetric3.visibleBoundingRadius,
    );
    const symmetricParams = packSurfaceGpuParams(
      symmetric3,
      { itemCount: 1 },
      null,
      null,
      symmetricTiling,
    );
    expect(new DataView(symmetricParams).getUint32(40, true)).toBe(3);
    expect(symmetricParams.byteLength).toBe(
      packSurfaceGpuParams(symmetric3, { itemCount: 1 }).byteLength +
        SURFACE_GPU_TILING_BYTES,
    );

    const surfaceTiling4 = resolveTiling(
      { kind: "lattice", cellScale: 1.5 },
      surface4.visibleBoundingRadius,
    );
    expect(() =>
      packSurface4GpuParams(
        surface4,
        view4({ sliceHalfW: 0.1 }),
        { itemCount: 1 },
        null,
        null,
        surfaceTiling4,
      ),
    ).toThrow(/tiling\+4D slab/);
  });

  it("marches and shades through the presentation carrier in 3D with an out-of-carrier open-space probe guard", () => {
    for (const core of ["affine", "fold", "escape", "bulb"] as const) {
      const march = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "march", tiling: lattice3 }),
      );
      // The shared carrier source is emitted.
      expect(march, core).toContain("fn latticePresentationInterval(");
      expect(march, core).toContain("fn latticePresentationContains(");
      expect(march, core).toContain("struct LatticeCarrierInterval");
      // The march gate is the carrier interval, not the sphere gate.
      expect(march, core).toContain(
        "let carrier = latticePresentationInterval(ro, rd, params.",
      );
      expect(march, core).toContain(
        `if (!carrier.ok || params.tilingGroup != ${LATTICE_TILING_CODE}u)`,
      );
      expect(march, core).toContain("let tFar = carrier.tFar;");
      expect(march, core).toContain("t = carrier.tEnter;");
      expect(march, core).not.toContain(
        "let radius = params.visibleRadius * 1.02;",
      );
      expect(march, core).not.toContain("let disc = bq * bq - cq;");
      // The struct declares the presentation radius in the lattice tail.
      expect(march, core).toContain("tilingPresentationR: f32");

      const shade = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: lattice3 }),
      );
      // The wrapper's probe guard: out-of-carrier taps are open space.
      expect(shade, core).toContain(
        "if (!latticePresentationContains(pIn, params.",
      );
      expect(shade, core).toContain("return 2.0 * params.tilingPresentationR;");
      // The shade entry recomputes the carrier for the fog origin and
      // bounds shadow rays by their own carrier.
      expect(shade, core).toContain(
        "let carrier = latticePresentationInterval(ro, rd, params.",
      );
      expect(shade, core).toContain(
        "let tEnter = select(t, max(carrier.tEnter, 0.0), carrier.ok);",
      );
      expect(shade, core).toContain(
        "let shadowCarrier = latticePresentationInterval(pos + n * h * 2.0, shade.lightDir, params.",
      );
      expect(shade, core).toContain(
        "shadow < 0.02 || !shadowCarrier.ok || ts > shadowCarrier.tFar",
      );
      // The 3D fog keeps the visibleRadius normalizer (it IS the
      // authority for inverse cores; boundingRadius for forward).
      expect(shade, core).toContain("max(visR, 1.0e-6)");
    }
  });

  it("4D cores pass the inverse rotor's y row to the carrier and normalize fog by the full radius", () => {
    for (const core of ["affine4", "fold4", "escape4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: lattice4 }),
      );
      // The packed rotorInv rows ARE the inverse rotor's rows, so the y
      // row is rotorInvR1 itself — never an assembled column. (The height
      // color source's assembled column is a DIFFERENT quantity: the
      // world y of the folded hit, the GLSL transpose lift's twin.)
      expect(wgsl, core).toContain(
        "latticePresentationInterval(ro, rd, params.w0, params.rotorInvR1,",
      );
      expect(wgsl, core).toContain(
        "latticePresentationContains(pIn, params.w0, params.rotorInvR1,",
      );
      // The 4D march gate adds the slab refusal.
      const march = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "march", tiling: lattice4 }),
      );
      expect(march, core).toContain(" || params.sliceHalfW > 0.0)");
      // The 4D hit fog normalizes by the full certified radius, never
      // the slice-adjusted visibleRadius slot.
      expect(wgsl, core).toContain("max(params.visRadius4, 1.0e-6)");
      expect(wgsl, core).not.toContain(`max(visR, 1.0e-6)`);
    }
  });

  it("replaces the ground plane's ball corridor and AO reach with carrier tests under lattice", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        core: "fold",
        mode: "shade",
        tiling: lattice3,
        groundPlane: true,
      }),
    );
    expect(wgsl).toContain(
      "let gShadowCarrier = latticePresentationInterval(hp, shade.lightDir, params.",
    );
    expect(wgsl).toContain("if (gShadowCarrier.ok) {");
    expect(wgsl).toContain("shadow < 0.02 || ts > gShadowCarrier.tFar");
    expect(wgsl).not.toContain("let corridor = gR * 1.05 + 0.3 * along;");
    expect(wgsl).not.toContain(
      "let reach = gR * (1.02 + 0.04 * f32(shade.aoTaps));",
    );
    // Non-lattice ground planes keep the shipped corridor verbatim.
    const plain = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold", mode: "shade", groundPlane: true }),
    );
    expect(plain).toContain("let corridor = gR * 1.05 + 0.3 * along;");
    expect(plain).toContain(
      "let reach = gR * (1.02 + 0.04 * f32(shade.aoTaps));",
    );
    expect(plain).not.toContain("latticePresentationInterval");
  });
});
