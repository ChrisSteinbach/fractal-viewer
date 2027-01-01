import {
  type SurfaceGpuGroundPlane,
  packSurfaceGpuParams,
} from "./surface-de-gpu-pack";
import { buildSurfaceDE } from "./surface-de-build";
import {
  condensationTransforms,
  view4,
  spherefoldFinalTransform,
  fourDBoxfoldFinalTransform,
  CONDENSATION_SPHERE,
  CONDENSATION_BOX,
  kernelOpts,
  MESH_SHAPE,
} from "./surface-de-gpu.fixture";
import { packSurfaceGpuMaps, packSurfaceGpuMaps4 } from "./surface-de-gpu-maps";
import {
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS_CONDENSATION_BYTES,
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_PARAMS4_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
} from "./surface-de-gpu-layout";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { packSurface4GpuParams } from "./surface-de-gpu-pack4";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { GEAR_SHAPE } from "../shape/shapes";

describe("condensation GPU packing", () => {
  const symmetry = { order: 3, plane: "xy" as const };
  const depthOptions = {
    condensationDepthBand: { minDepth: 1, maxDepth: 3 },
  };
  const balloon = {
    center: [0.1, -0.2, 0.3] as [number, number, number],
    rho: 1.5,
    R: 2.5,
    far: 3.5,
  };
  const groundPlane: SurfaceGpuGroundPlane = {
    y: -1,
    fadeStart: 2,
    fadeEnd: 3,
    ballCenter: [0, 0, 0],
    ballRadius: 2,
    albedo: [0.2, 0.3, 0.4],
  };

  it("appends expanded 3D emitters while mapCount and shades stay base-sized", () => {
    const de = buildSurfaceDE(
      condensationTransforms(),
      null,
      symmetry,
      depthOptions,
    );
    expect(de.maps).toHaveLength(1);
    expect(de.condensation?.emitters).toHaveLength(6);
    const out = packSurfaceGpuMaps(de);
    expect(out).toHaveLength(7 * SURFACE_GPU_MAP_VEC4 * 4);
    const emitters = de.condensation!.emitters;
    emitters.forEach((emitter, j) => {
      const at = (de.maps.length + j) * SURFACE_GPU_MAP_VEC4 * 4;
      expect(Array.from(out.slice(at, at + 3))).toEqual(
        Array.from(new Float32Array(emitter.invM.slice(0, 3))),
      );
      expect(out[at + 3]).toBeCloseTo(emitter.invT[0], 6);
      expect(out[at + 12]).toBeCloseTo(emitter.sigmaMin, 6);
      expect(out[at + 13]).toBe(emitter.shadeIndex);
      expect(out[at + 14]).toBe(emitter.shadeIndex - de.maps.length);
    });
    expect(emitters.map((e) => e.shadeIndex)).toEqual([1, 2, 1, 2, 1, 2]);

    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS_CONDENSATION_BYTES);
    expect(view.getUint32(48, true)).toBe(1);
    expect(view.getUint32(288, true)).toBe(6);
    expect(view.getUint32(292, true)).toBe(1);
    expect(view.getUint32(296, true)).toBe(3);
    expect(view.getUint32(300, true)).toBe(3);
  });

  it("uses the 4D layout and preserves embedded-solid emitter metadata", () => {
    const de = buildSurfaceDE4(
      condensationTransforms(),
      null,
      symmetry,
      depthOptions,
    );
    const out = packSurfaceGpuMaps4(de);
    expect(out).toHaveLength(7 * SURFACE_GPU_MAP4_VEC4 * 4);
    de.condensation!.emitters.forEach((emitter, j) => {
      const at = (de.maps.length + j) * SURFACE_GPU_MAP4_VEC4 * 4;
      expect(Array.from(out.slice(at, at + 16))).toEqual(
        Array.from(new Float32Array(emitter.invM)),
      );
      expect(Array.from(out.slice(at + 16, at + 20))).toEqual(
        Array.from(new Float32Array(emitter.invT)),
      );
      expect(out[at + 20]).toBeCloseTo(emitter.sigmaMin, 6);
      expect(out[at + 21]).toBe(emitter.shadeIndex);
      expect(out[at + 22]).toBe(emitter.shadeIndex - de.maps.length);
    });
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS4_CONDENSATION_BYTES);
    expect(view.getUint32(48, true)).toBe(1);
    expect(view.getUint32(576, true)).toBe(6);
    expect(view.getUint32(580, true)).toBe(1);
    expect(view.getUint32(584, true)).toBe(3);
    expect(view.getUint32(588, true)).toBe(3);
  });

  it("places controls after every frozen balloon/plane tail", () => {
    const de3 = buildSurfaceDE(
      condensationTransforms(),
      null,
      symmetry,
      depthOptions,
    );
    const base3 = new Uint8Array(packSurfaceGpuParams(de3, { itemCount: 2 }));
    const balloon3 = new Uint8Array(
      packSurfaceGpuParams(de3, { itemCount: 2 }, balloon),
    );
    const plane3 = new Uint8Array(
      packSurfaceGpuParams(de3, { itemCount: 2 }, null, groundPlane),
    );
    expect(balloon3.byteLength).toBe(
      SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES,
    );
    expect(plane3.byteLength).toBe(SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES);
    expect(balloon3.slice(0, 288)).toEqual(base3.slice(0, 288));
    expect(plane3.slice(0, 288)).toEqual(base3.slice(0, 288));
    expect(new DataView(balloon3.buffer).getUint32(320, true)).toBe(6);
    expect(new DataView(plane3.buffer).getUint32(336, true)).toBe(6);

    const de4 = buildSurfaceDE4(
      condensationTransforms(),
      null,
      symmetry,
      depthOptions,
    );
    const base4 = new Uint8Array(
      packSurface4GpuParams(de4, view4(), { itemCount: 2 }),
    );
    const balloon4 = new Uint8Array(
      packSurface4GpuParams(de4, view4(), { itemCount: 2 }, balloon),
    );
    const plane4 = new Uint8Array(
      packSurface4GpuParams(de4, view4(), { itemCount: 2 }, null, groundPlane),
    );
    expect(balloon4.byteLength).toBe(
      SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES,
    );
    expect(plane4.byteLength).toBe(
      SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
    );
    expect(balloon4.slice(0, 576)).toEqual(base4.slice(0, 576));
    expect(plane4.slice(0, 576)).toEqual(base4.slice(0, 576));
    expect(new DataView(balloon4.buffer).getUint32(608, true)).toBe(6);
    expect(new DataView(plane4.buffer).getUint32(624, true)).toBe(6);
  });

  it("places controls after populated 3D and 4D fold-lens prefixes", () => {
    const de3 = buildSurfaceDE(
      condensationTransforms(),
      spherefoldFinalTransform(),
      symmetry,
      depthOptions,
    );
    const view3 = new DataView(packSurfaceGpuParams(de3, { itemCount: 1 }));
    expect(de3.foldFinal).not.toBeNull();
    expect(view3.byteLength).toBe(SURFACE_GPU_PARAMS_CONDENSATION_BYTES);
    expect(view3.getFloat32(256, true)).toBe(de3.foldFinal!.foldKind);
    expect(view3.getUint32(288, true)).toBe(6);

    const de4 = buildSurfaceDE4(
      condensationTransforms(),
      fourDBoxfoldFinalTransform(),
      symmetry,
      depthOptions,
    );
    const view4Params = new DataView(
      packSurface4GpuParams(de4, view4(), { itemCount: 1 }),
    );
    expect(de4.foldFinal).not.toBeNull();
    expect(view4Params.byteLength).toBe(SURFACE_GPU_PARAMS4_CONDENSATION_BYTES);
    expect(view4Params.getFloat32(544, true)).toBe(de4.foldFinal!.foldKind);
    expect(view4Params.getUint32(576, true)).toBe(6);
  });

  it("keeps empty condensation on legacy bytes exactly", () => {
    const plain3 = buildSurfaceDE([condensationTransforms()[0]]);
    const empty3: SurfaceDE = {
      ...plain3,
      condensation: {
        emitters: [],
        depthBand: { minDepth: 0, maxDepth: 3 },
      },
    };
    expect(
      new Uint8Array(packSurfaceGpuParams(empty3, { itemCount: 2 })),
    ).toEqual(new Uint8Array(packSurfaceGpuParams(plain3, { itemCount: 2 })));
    expect(packSurfaceGpuMaps(empty3)).toEqual(packSurfaceGpuMaps(plain3));

    const plain4 = buildSurfaceDE4([condensationTransforms()[0]]);
    const empty4: SurfaceDE4 = {
      ...plain4,
      condensation: {
        emitters: [],
        depthBand: { minDepth: 0, maxDepth: 3 },
      },
    };
    expect(
      new Uint8Array(packSurface4GpuParams(empty4, view4(), { itemCount: 2 })),
    ).toEqual(
      new Uint8Array(packSurface4GpuParams(plain4, view4(), { itemCount: 2 })),
    );
    expect(packSurfaceGpuMaps4(empty4)).toEqual(packSurfaceGpuMaps4(plain4));
  });

  it("enforces the compute record cap and contiguous shade suffix", () => {
    const de = buildSurfaceDE(
      condensationTransforms(),
      null,
      symmetry,
      depthOptions,
    );
    const first = de.condensation!.emitters[0];
    // condensationTransforms() contributes 1 recursive map, so 48 emitters
    // make 49 physical records — past SURFACE_COMPUTE_MAX_MAPS.
    const tooMany: SurfaceDE = {
      ...de,
      condensation: {
        ...de.condensation!,
        emitters: Array.from({ length: 48 }, () => first),
      },
    };
    expect(() => packSurfaceGpuMaps(tooMany)).toThrow(/49.*cap is 48/);
    expect(() => packSurfaceGpuParams(tooMany, { itemCount: 1 })).toThrow(
      /49.*cap is 48/,
    );
    const badShade: SurfaceDE = {
      ...de,
      condensation: {
        ...de.condensation!,
        emitters: [{ ...first, shadeIndex: 7 }],
      },
    };
    expect(() => packSurfaceGpuMaps(badShade)).toThrow(/contiguous suffix/);
  });
});

describe("surfaceDeKernelWgsl condensation", () => {
  const shapes = [CONDENSATION_SPHERE, CONDENSATION_BOX] as const;
  const condensation = {
    mapCount: 1,
    emitters: [
      { shape: shapes[0], shadeIndex: 1, sigmaMin: 1 },
      { shape: shapes[1], shadeIndex: 2, sigmaMin: 1 },
      { shape: shapes[0], shadeIndex: 1, sigmaMin: 1 },
      { shape: shapes[1], shadeIndex: 2, sigmaMin: 1 },
    ],
  } as const;

  it("keeps absent, null, and empty options source-byte identical", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { core: "fold", mode: "shade", shadeDeWidth: 1, lens: true },
      { core: "affine", mode: "march", balloon: true },
      { core: "fold4", mode: "shade", groundPlane: true },
      { core: "affine4", mode: "eval", lens: true },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      expect(
        surfaceDeKernelWgsl(kernelOpts({ ...overrides, condensation: null })),
      ).toBe(omitted);
      expect(
        surfaceDeKernelWgsl(
          kernelOpts({
            ...overrides,
            condensation: { mapCount: 1, emitters: [] },
          }),
        ),
      ).toBe(omitted);
    }
  });

  it("declares one binding-11 R32F atlas helper only for mesh-bearing condensation in 3D and 4D", () => {
    const meshCondensation = {
      mapCount: 1,
      emitters: [
        { shape: MESH_SHAPE, shadeIndex: 1, sigmaMin: 1 },
        { shape: MESH_SHAPE, shadeIndex: 1, sigmaMin: 1 },
      ],
    };
    for (const core of ["affine", "affine4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ core, condensation: meshCondensation }),
      );
      expect(
        wgsl.match(
          /@group\(0\) @binding\(11\) var shapeMeshSdfTex: texture_3d<f32>;/g,
        ),
      ).toHaveLength(1);
      expect(wgsl).toContain("fn shapeMeshSdf(meshIndex: u32, p: vec3f)");
      expect(wgsl.match(/textureLoad\(shapeMeshSdfTex/g)).toHaveLength(8);
      expect(wgsl).toContain("return max(interpolated, boxDistance);");
      expect(wgsl).toContain("shapeMeshSdf(0u, vec3f(");
    }
    expect(
      surfaceDeKernelWgsl(kernelOpts({ core: "affine", condensation })),
    ).not.toContain("@binding(11)");
  });

  it("bakes unique shapes and dispatches appended records by selector", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine", condensation }),
    );
    expect(wgsl).toContain("fn condensationShape0(p: vec3f) -> f32");
    expect(wgsl).toContain("fn condensationShape1(p: vec3f) -> f32");
    expect(wgsl).toContain("case 0u:");
    expect(wgsl).toContain("case 1u:");
    expect(wgsl).toContain("let m = maps[params.mapCount + e];");
    expect(wgsl).toContain("shade = i32(m.p0.y)");
    expect(wgsl).toContain("u32(m.p0.z)");
    expect(wgsl).toContain(
      "depth < params.condDepthMin || depth > params.condDepthMax",
    );
    expect(wgsl).toContain(
      "return scale * 0.9 * condensationDistance(q).distance",
    );
  });

  it("uses the 4D embedded-solid formula rather than extrusion", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", condensation }),
    );
    expect(wgsl).toContain("length(vec2f(max(shapeDistance, 0.0), local.w))");
    expect(wgsl).toContain("fn condensationDistance(q: vec4f)");
  });

  it("folds every descent observation point into hit-info, attributing the emitter's shade only to the root C0 term", () => {
    for (const core of ["affine", "affine4"] as const) {
      const dim = core === "affine4" ? "vec4f" : "vec3f";
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, condensation }),
      );
      expect(wgsl).toContain(`fn condensationTermHit(q: ${dim}`);
      expect(wgsl).not.toContain("info.firstChoice = condensationHit.shade");
      expect(wgsl).toContain(
        "depth == 0u &&\n        condensationHit.distance < condRootBest",
      );
      expect(wgsl).toContain("condensationTermHit(aQ, aScale, depth)");
      expect(wgsl).toContain(
        "condensationTermHit(img, childScale, depth + 1u)",
      );
      expect(wgsl).toContain(
        "condensationTermHit(aQ, aScale, params.maxDepth)",
      );
      // The depth-0 A choice owns the material unconditionally; the root
      // emitter takes it back only where its surface is the nearest term.
      expect(wgsl).toContain(
        "if (depth == 0u) {\n      info.firstChoice = i32(c1Map);",
      );
      expect(wgsl).toContain(
        "if (condRootBest <= best) {\n    info.firstChoice = condRootShade;",
      );
      expect(wgsl).toContain("futureCondensation && eR <= R");
      expect(wgsl).toMatch(
        /best = min\(best, refinedCert\(eQ, (?:eExt, )?eR, eScale, depth \+ 1u\)\)/,
      );
    }

    for (const core of ["fold", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, condensation }),
      );
      expect(wgsl).not.toContain("info.firstChoice = condensationHit.shade");
      expect(wgsl).toContain("condensationTermHit(chQ, chScale, depth)");
      expect(wgsl).toContain(
        "condensationTermHit(img, pScale * branchSigma, depth + 1u)",
      );
      expect(wgsl).toContain(
        "condensationTermHit(chQ, chScale, params.maxDepth)",
      );
      expect(wgsl).toContain(
        "if (depth == 0u) {\n      info.firstChoice = i32(lbMap);",
      );
      expect(wgsl).toContain(
        "if (condRootBest <= condensationBest) {\n    info.firstChoice = condRootShade;",
      );
    }
  });

  it("carries emitter attribution through every 3D/4D lens wrapper without changing eval or march helpers", () => {
    for (const core of ["affine", "fold", "affine4", "fold4"] as const) {
      const lensed = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, lens: true, condensation }),
      );
      expect(lensed).toContain("fn surfaceDEHitInfoCore(");
      expect(lensed).toContain("condRootShade = condensationHit.shade");
      expect(lensed).toContain("info.firstChoice = condRootShade");
      expect(lensed).toMatch(/return surfaceDEHitInfoCore\(bestQ,/);

      for (const mode of ["eval", "march"] as const) {
        const valueOnly = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, lens: true, condensation }),
        );
        expect(valueOnly).not.toContain("fn condensationTermHit(");
        expect(valueOnly).toContain(
          "return scale * 0.9 * condensationDistance(q).distance",
        );
      }
    }
  });

  it("moves the evicted c4 key with its tuple before a future-condensation fold", () => {
    for (const core of ["affine", "affine4"] as const) {
      const valueOnly = surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core, condensation }),
      );
      expect(valueOnly.match(/let tKey = c4Key;/g)).toHaveLength(2);
      expect(valueOnly.match(/eKey = tKey;/g)).toHaveLength(2);

      const withHitInfo = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, condensation }),
      );
      expect(withHitInfo.match(/let tKey = c4Key;/g)).toHaveLength(4);
      expect(withHitInfo.match(/eKey = tKey;/g)).toHaveLength(4);
      expect(withHitInfo).toContain("eKey = tKey;\n            eQ = tQ;");
    }
  });

  it("mirrors roots, children, refinement, terminals, and future drops", () => {
    const affine = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine", condensation }),
    );
    expect(affine).toContain(
      "fn refinedCert(img: vec3f, r: f32, childScale: f32, depth: u32)",
    );
    expect(affine).toContain("condensationTerm(img, 1.0, depth)");
    for (const chain of ["aQ", "bQ", "v1Q", "v2Q"]) {
      expect(affine).toContain(`condensationTerm(${chain}`);
    }
    expect(affine).toContain("condensationTerm(img, childScale, depth + 1u)");
    expect(affine).toContain("condensationHasFuture(depth + 1u)");
    expect(affine).toContain("eScale * (eR - R)");
    expect(affine).toContain("condensationTerm(aQ, aScale, maxDepth)");

    const foldShade = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        shadeDeWidth: 1,
        condensation,
      }),
    );
    expect(foldShade).toContain(
      "condensationTerm(rootQ, fcScale[frontierIx(rootC, li)], depth)",
    );
    expect(foldShade).toContain("evScale * (evR - R)");
    expect(foldShade.match(/fn surfaceDE(?:Probe)?\(/g)).toHaveLength(2);
    expect(
      foldShade.match(/condensationHasFuture\(depth \+ 1u\)/g),
    ).toHaveLength(2);
  });

  it("refuses forward cores, shapeTrap combinations, and excess slots", () => {
    for (const core of ["escape", "bulb", "escape4"] as const) {
      expect(() =>
        surfaceDeKernelWgsl(kernelOpts({ core, condensation })),
      ).toThrow(/forward cores refuse/);
    }
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine",
          condensation,
          shapeTrap: CONDENSATION_SPHERE,
        }),
      ),
    ).toThrow(/condensation\+shapeTrap/);
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine",
          condensation: {
            mapCount: 0,
            emitters: Array.from({ length: 49 }, (_, shadeIndex) => ({
              shape: GEAR_SHAPE,
              shadeIndex,
              sigmaMin: 1,
            })),
          },
        }),
      ),
    ).toThrow(/49.*cap is 48/);
  });
});
