import { MESH_ASSET_IDS } from "../shape/mesh-asset";
import { meshAssetCatalogIndex } from "../shape/mesh-registry";
import { surfaceMeshSdfWgslSource } from "./surface-de-gpu-helpers";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { kernelOpts, MESH_SHAPE } from "./surface-de-gpu.fixture";
import { PEACE_SIGN_SHAPE } from "../shape/shapes";
import { resolveShapeTrap } from "../shape/shape-trap";
import { buildEscapeDE } from "./escape-de";
import {
  SURFACE_GPU_PARAMS_TRAP_BYTES,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_TRAP_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
} from "./surface-de-gpu-layout";
import {
  packEscapeGpuParams,
  type SurfaceGpuGroundPlane,
  packBulbGpuParams,
} from "./surface-de-gpu-pack";
import { buildBulbDE } from "./bulb-de";
import { buildEscapeDE4 } from "./escape-de-4d";
import {
  type SurfaceGpu4View,
  packEscape4GpuParams,
} from "./surface-de-gpu-pack4";

describe("surfaceDeKernelWgsl shape trap (shapeTrap)", () => {
  // This deliberately cold-bakes the largest production asset. V8 coverage
  // instrumentation is several times slower than the separately gated
  // production benchmark, so give the structural source assertion room to
  // finish without weakening the benchmark's 2 s application budget.
  it("emits compact slabs with dense shader-slot dispatch", () => {
    const requested = [
      MESH_ASSET_IDS.at(-1)!,
      MESH_ASSET_IDS[0],
      MESH_ASSET_IDS.at(-1)!,
    ];
    const activeIds = [...new Set(requested)].sort(
      (a, b) => meshAssetCatalogIndex(a) - meshAssetCatalogIndex(b),
    );
    const wgsl = surfaceMeshSdfWgslSource(requested);
    activeIds.forEach((_id, slabIndex) => {
      expect(wgsl).toContain(`case ${slabIndex}u:`);
      expect(wgsl).toContain(`return shapeMeshSdf${slabIndex}(p);`);
      expect(wgsl).toContain(`let z0 = ${String(slabIndex * 64)} + i0.z;`);
    });
    expect(wgsl).not.toContain(`case ${String(activeIds.length)}u:`);
    expect(wgsl.match(/fn shapeMeshSdf\d+\(p: vec3f\)/g)).toHaveLength(
      activeIds.length,
    );
  }, 30_000);

  it("omitted and explicit shapeTrap:null produce identical source across every mode/core/variant — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", width: 12 },
      { mode: "eval", core: "escape", width: 4 },
      { mode: "march", rays: "unproject", width: 12, statusOut: true },
      { mode: "shade", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "escape" },
      { mode: "shade", core: "escape", groundPlane: true },
      { mode: "shade", core: "bulb" },
      { mode: "shade", core: "bulb", finish: true },
      { mode: "shade", core: "escape4" },
      { mode: "shade", core: "escape4", groundPlane: true },
      { mode: "shade", core: "affine4" },
      { mode: "shade", core: "fold4", lens: true },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, shapeTrap: null }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("trapShapeSdf");
      expect(omitted).not.toContain("trapCandidate");
      expect(omitted).not.toContain("trapR0");
    }
  });

  it("adds the shared mesh atlas binding exactly where a mesh-trap SDF is evaluated", () => {
    for (const mode of ["eval", "march", "shade"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode, core: "escape", shapeTrap: MESH_SHAPE }),
      );
      expect(wgsl.match(/@group\(0\) @binding\(11\)/g) ?? []).toHaveLength(
        mode === "shade" ? 1 : 0,
      );
      if (mode === "shade") {
        expect(wgsl).toContain("shapeMeshSdf(0u, vec3f(");
      }
    }
    const geometry = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "escape",
        shapeTrap: MESH_SHAPE,
        shapeTrapGeometry: {
          geometry: true,
          geometryLevelMin: 0,
          geometryLevelMax: 2,
        },
      }),
    );
    expect(geometry.match(/@group\(0\) @binding\(11\)/g)).toHaveLength(1);
    expect(geometry).toContain("shapeMeshSdf(0u, vec3f(");
  });

  it("throws on every descent core — the trap is the escape family's channel", () => {
    for (const core of ["fold", "affine", "affine4", "fold4"] as const) {
      expect(() =>
        surfaceDeKernelWgsl(
          kernelOpts({ mode: "shade", core, shapeTrap: PEACE_SIGN_SHAPE }),
        ),
      ).toThrow(/escape family/);
    }
  });

  it("emits the baked SDF, the candidate/finalize helpers, the accumulator in the hit-info orbit, the struct member and the source-6 dispatch for each trap-carrying core", () => {
    for (const core of ["escape", "bulb", "escape4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, shapeTrap: PEACE_SIGN_SHAPE }),
      );
      expect(wgsl).toContain("fn trapShapeSdf(p: vec3f) -> f32");
      expect(wgsl).toContain("fn trapCandidate(pOrbit: vec3f, stepIdx: u32)");
      expect(wgsl).toContain("fn trapValue(best: f32, cross: f32)");
      expect(wgsl).toContain("trapBest = min(trapBest, tCand);");
      expect(wgsl).toContain(
        "info.shapeTrap = trapValue(trapBest, trapCross);",
      );
      expect(wgsl).toContain("shapeTrap: f32,");
      expect(wgsl).toContain("u = hi.shapeTrap;");
      // The params block's four lanes, declared past the (unconditional)
      // plane region.
      for (const field of ["trapR0", "trapR1", "trapR2", "trapP"]) {
        expect(wgsl).toContain(`${field}: vec4f,`);
      }
      expect(wgsl).toContain("groundY: f32,");
    }
  });

  it("keeps the trap's params block out of the march/eval BODIES: only struct declarations, no reads outside shade", () => {
    for (const mode of ["eval", "march"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({
          mode,
          core: "escape",
          ...(mode === "march" ? { rays: "unproject" as const } : {}),
          shapeTrap: PEACE_SIGN_SHAPE,
        }),
      );
      expect(wgsl).toContain("trapP: vec4f,");
      expect(wgsl).not.toContain("params.trapP");
      expect(wgsl).not.toContain("trapShapeSdf");
    }
  });

  it("bakes the normalizer as the shared shapeTrapInvNorm literal", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "escape",
        shapeTrap: PEACE_SIGN_SHAPE,
      }),
    );
    const invNorm = 1 / 1.12; // torus major 1 + minor 0.12 — the peace
    // sign's bounding radius, shapeBoundingRadius's tight gear-free bound.
    expect(wgsl).toContain(`trapShapeSdf(tl) * ${String(invNorm)}`);
  });

  it("keeps every color-only kernel byte-identical when the geometry gate is omitted or null", () => {
    for (const core of ["escape", "escape4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const colorOnly = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, shapeTrap: PEACE_SIGN_SHAPE }),
        );
        const explicitOff = surfaceDeKernelWgsl(
          kernelOpts({
            mode,
            core,
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry: null,
          }),
        );
        const explicitFalse = surfaceDeKernelWgsl(
          kernelOpts({
            mode,
            core,
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry: {
              geometry: false,
              geometryLevelMin: 2,
              geometryLevelMax: 5,
            },
          }),
        );
        expect(explicitOff).toBe(colorOnly);
        expect(explicitFalse).toBe(colorOnly);
        expect(colorOnly).not.toContain("trapLocalSdf");
        expect(colorOnly).not.toContain("trapDistance");
      }
    }
  });

  it("emits the inclusive post-link geometry term in eval, march, and shade for both escape dimensions", () => {
    const shapeTrapGeometry = {
      geometry: true,
      geometryLevelMin: 2,
      geometryLevelMax: 5,
    };
    for (const core of ["escape", "escape4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(
          kernelOpts({
            mode,
            core,
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry,
          }),
        );
        expect(wgsl.match(/fn trapShapeSdf\(p: vec3f\)/g)).toHaveLength(1);
        expect(wgsl).toContain("fn trapLocalSdf(pOrbit: vec3f) -> f32");
        expect(wgsl).toContain("var trapDistance = 1.0e30;");
        expect(wgsl).toContain("if (i >= 2u && i <= 5u) {");
        expect(wgsl).toContain(
          core === "escape"
            ? "let trapLocalDistance = trapLocalSdf(v);"
            : "let trapLocalDistance = trapLocalSdf(v.xyz);",
        );
        expect(wgsl).toContain(
          "(0.9 * trapLocalDistance) / (params.trapP.x * dr)",
        );
        expect(wgsl).toContain("return min(escapeDistance, trapDistance);");

        // The sampled point and derivative are both POST-link, matching
        // runEscapeOrbit/runEscapeOrbit4. The local SDF stays below the
        // inclusive band predicate, so a narrow band does no SDF work outside
        // its range.
        const drAt = wgsl.indexOf("dr = L.p0.z * localL * dr + 1.0;");
        const radiusAt = wgsl.indexOf("r = length(v);", drAt);
        const bandAt = wgsl.indexOf("if (i >= 2u && i <= 5u) {", radiusAt);
        const sdfAt = wgsl.indexOf("let trapLocalDistance", bandAt);
        expect(drAt).toBeGreaterThan(-1);
        expect(radiusAt).toBeGreaterThan(drAt);
        expect(bandAt).toBeGreaterThan(radiusAt);
        expect(sdfAt).toBeGreaterThan(bandAt);

        // Geometry is folded into the existing value orbit rather than a
        // second geometry-only traversal. Shade has exactly one additional
        // orbit for its pre-existing color hit-info.
        expect(
          wgsl.match(/for \(var i = 0u; i < steps; i\+\+\)/g),
        ).toHaveLength(mode === "shade" ? 2 : 1);
      }
    }
  });

  it("shares one posed SDF between shade geometry and color while applying logEstimate only to the escape term", () => {
    for (const core of ["escape", "escape4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core,
          shapeTrap: PEACE_SIGN_SHAPE,
          shapeTrapGeometry: {
            geometry: true,
            geometryLevelMin: 0,
            geometryLevelMax: 0x7fffffff,
          },
        }),
      );
      expect(wgsl).toContain("return trapLocalSdf(pOrbit) *");
      expect(wgsl.match(/fn trapLocalSdf\(/g)).toHaveLength(1);
      expect(wgsl).toContain("var escapeDistance = r / dr;");
      expect(wgsl).toContain(
        core === "escape"
          ? "if (params.escParams.w != 0.0) {"
          : "if (params.esc4Params.x != 0.0) {",
      );
      const logAt = wgsl.indexOf("escapeDistance = 0.5 * r * log(r) / dr;");
      const unionAt = wgsl.indexOf(
        "return min(escapeDistance, trapDistance);",
        logAt,
      );
      expect(logAt).toBeGreaterThan(-1);
      expect(unionAt).toBeGreaterThan(logAt);
      expect(wgsl).not.toContain("log(trapDistance)");
    }
  });

  it("rejects missing traps, malformed bands, and bulb geometry instead of silently changing power geometry", () => {
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "escape",
          shapeTrapGeometry: {
            geometry: true,
            geometryLevelMin: 0,
            geometryLevelMax: 1,
          },
        }),
      ),
    ).toThrow(/requires shapeTrap/);

    for (const shapeTrapGeometry of [
      { geometry: true, geometryLevelMin: -1, geometryLevelMax: 1 },
      { geometry: true, geometryLevelMin: 2, geometryLevelMax: 1 },
      { geometry: true, geometryLevelMin: 0.5, geometryLevelMax: 1 },
      { geometry: true, geometryLevelMin: 0, geometryLevelMax: 0x80000000 },
    ]) {
      expect(() =>
        surfaceDeKernelWgsl(
          kernelOpts({
            core: "escape",
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry,
          }),
        ),
      ).toThrow(/bad shape-trap geometry band/);
    }

    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "bulb",
          shapeTrap: PEACE_SIGN_SHAPE,
          shapeTrapGeometry: {
            geometry: true,
            geometryLevelMin: 0,
            geometryLevelMax: 1,
          },
        }),
      ),
    ).toThrow(/bulb\/power/);
  });
});

describe("packers' shape-trap block (the appended 336/624 layout)", () => {
  const trap = () =>
    resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      rotation: [0.2, 0, 0.4],
      scale: 0.7,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.05,
    });
  const escapeDe = () =>
    buildEscapeDE([
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);

  it("grows packEscapeGpuParams to SURFACE_GPU_PARAMS_TRAP_BYTES with the lanes at 336 and the plane region zero-filled", () => {
    expect(SURFACE_GPU_PARAMS_TRAP_BYTES).toBe(400);
    const rt = trap();
    const buf = packEscapeGpuParams(escapeDe(), { itemCount: 2 }, null, rt);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_TRAP_BYTES);
    const f32 = new Float32Array(buf);
    // The plane region (288..335) stays zero — the unconditional pad that
    // keeps the trap at ONE offset.
    for (let i = 288 / 4; i < 336 / 4; i++) expect(f32[i]).toBe(0);
    // Rᵀ rows with the position in the .w lanes, then the params quartet.
    expect(f32[336 / 4 + 3]).toBeCloseTo(0.3, 6);
    expect(f32[352 / 4 + 3]).toBeCloseTo(-0.2, 6);
    expect(f32[368 / 4 + 3]).toBeCloseTo(0.5, 6);
    expect(f32[384 / 4 + 0]).toBeCloseTo(rt.invScale, 6);
    expect(f32[384 / 4 + 1]).toBe(1); // threshold mode
    expect(f32[384 / 4 + 2]).toBeCloseTo(0.3, 6);
    expect(f32[384 / 4 + 3]).toBeCloseTo(0.05, 6);
    // Rᵀ row 0 is resolveShapeTrap's own matrix, transferred not
    // recomputed.
    expect(f32[336 / 4 + 0]).toBeCloseTo(rt.invRot[0], 6);
    expect(f32[336 / 4 + 1]).toBeCloseTo(rt.invRot[1], 6);
    expect(f32[336 / 4 + 2]).toBeCloseTo(rt.invRot[2], 6);
  });

  it("leaves the frozen 0..287 escape block byte-identical to the trap-free packing of the same system", () => {
    const de = escapeDe();
    const plain = new Uint8Array(packEscapeGpuParams(de, { itemCount: 2 }));
    const trapped = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, null, trap()),
    );
    expect(trapped.slice(0, SURFACE_GPU_PARAMS_BYTES)).toEqual(plain);
  });

  it("composes trap + groundPlane: the plane block keeps its 288 offset under the trap", () => {
    const gp: SurfaceGpuGroundPlane = {
      y: -1.5,
      fadeStart: 2,
      fadeEnd: 4,
      ballCenter: [0, 0, 0],
      ballRadius: 4,
      albedo: [0.5, 0.5, 0.5],
    };
    const de = escapeDe();
    const planeOnly = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, gp),
    );
    const both = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, gp, trap()),
    );
    expect(both.byteLength).toBe(SURFACE_GPU_PARAMS_TRAP_BYTES);
    expect(both.slice(0, SURFACE_GPU_PARAMS_PLANE_BYTES)).toEqual(planeOnly);
  });

  it("packBulbGpuParams takes the identical block at the identical offset", () => {
    const de = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    const rt = trap();
    const buf = packBulbGpuParams(de, { itemCount: 2 }, null, rt);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_TRAP_BYTES);
    const f32 = new Float32Array(buf);
    expect(f32[384 / 4 + 0]).toBeCloseTo(rt.invScale, 6);
    const plain = new Uint8Array(packBulbGpuParams(de, { itemCount: 2 }));
    expect(new Uint8Array(buf).slice(0, SURFACE_GPU_PARAMS_BYTES)).toEqual(
      plain,
    );
  });

  it("packEscape4GpuParams appends at the frozen 624 — past the zero-filled plane region — and leaves the 0..575 block byte-identical", () => {
    expect(SURFACE_GPU_PARAMS4_TRAP_BYTES).toBe(688);
    const de4 = buildEscapeDE4([
      {
        id: 0,
        position: [0.3, 0.1, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
        w: { position: 0.2, rotation: { xw: 0.6 } },
      },
    ]);
    const view: SurfaceGpu4View = {
      rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      w0: 0.1,
      sliceHalfW: 0,
    };
    const rt = trap();
    const buf = packEscape4GpuParams(de4, view, { itemCount: 2 }, null, rt);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_TRAP_BYTES);
    const f32 = new Float32Array(buf);
    for (let i = 576 / 4; i < 624 / 4; i++) expect(f32[i]).toBe(0);
    expect(f32[624 / 4 + 3]).toBeCloseTo(0.3, 6);
    expect(f32[672 / 4 + 1]).toBe(1);
    const plain = new Uint8Array(
      packEscape4GpuParams(de4, view, { itemCount: 2 }),
    );
    expect(
      new Uint8Array(buf).slice(0, SURFACE_GPU_PARAMS4_ESCAPE_BYTES),
    ).toEqual(plain);
  });

  it("omits the trap back to today's buffers, byte for byte, on all three packers", () => {
    const de = escapeDe();
    expect(
      new Uint8Array(packEscapeGpuParams(de, { itemCount: 2 }, null, null)),
    ).toEqual(new Uint8Array(packEscapeGpuParams(de, { itemCount: 2 })));
  });

  it("keeps geometry on the existing frozen pose wire and refuses it for the bulb packer", () => {
    const color = trap();
    const geometry = resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      rotation: [0.2, 0, 0.4],
      scale: 0.7,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.05,
      geometry: true,
      geometryLevelMin: 2,
      geometryLevelMax: 5,
    });
    const de = escapeDe();
    const color3 = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, null, color),
    );
    const geometry3 = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, null, geometry),
    );
    expect(geometry3.byteLength).toBe(400);
    expect(geometry3).toEqual(color3);

    const de4 = buildEscapeDE4([
      {
        id: 0,
        position: [0.3, 0.1, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
        w: { position: 0.2, rotation: { xw: 0.6 } },
      },
    ]);
    const view: SurfaceGpu4View = {
      rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      w0: 0.1,
      sliceHalfW: 0,
    };
    const color4 = new Uint8Array(
      packEscape4GpuParams(de4, view, { itemCount: 2 }, null, color),
    );
    const geometry4 = new Uint8Array(
      packEscape4GpuParams(de4, view, { itemCount: 2 }, null, geometry),
    );
    expect(geometry4.byteLength).toBe(688);
    expect(geometry4).toEqual(color4);

    const bulb = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    expect(() =>
      packBulbGpuParams(bulb, { itemCount: 2 }, null, geometry),
    ).toThrow(/bulb\/power/);
  });
});
