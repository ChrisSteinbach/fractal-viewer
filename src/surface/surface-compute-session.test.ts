import {
  type PaletteResourceHarness,
  framesOf,
  tablesOf,
  createPaletteResourceHarness,
  frameSpec,
  captureParamsWrite,
  createHarness,
} from "./surface-compute.fixture";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";
import { SURFACE_COMPUTE_TS_QUERY_CAPACITY } from "./surface-compute-timing";
import { resolveTiling } from "../shape/tiling";
import {
  type SurfaceComputeTarget,
  surfaceComputeTargetMeshIds,
} from "./surface-compute-target";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { defaultTransforms } from "../examples/presets-flakes";
import {
  SURFACE_GPU_PARAMS_TILING_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_TILING_BYTES,
  SURFACE_GPU_PARAMS4_TILING_BYTES,
  SURFACE_GPU_LENS_POST_BYTES,
  SURFACE_GPU_LENS4_POST_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_CHAOS_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_CHAOS_BYTES,
} from "../distance/surface-de-gpu-layout";
import { buildEscapeDE } from "../distance/escape-de";
import {
  foldChain,
  mandelbulbClassic,
  mandelboxBrick,
} from "../examples/presets-escape";
import { buildBulbDE } from "../distance/bulb-de";
import { buildEscapeDE4 } from "../distance/escape-de-4d";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { rotorMatrix, identityRotorPair } from "../view/rotor4";
import type { Transform } from "../shape/types";
import { starFoundry, gearworks } from "../examples/presets-compositions";
import { activeMeshSdfAtlas } from "../distance/mesh-sdf-atlas-cache";
import { PRESET_TRAPS } from "../examples/presets-tables";
import { resolveShapeTrap } from "../shape/shape-trap";
import {
  type SphereInversionAuthored,
  resolveSphereInversion,
} from "../shape/sphere-inversion";
import { resolveSphairahedron } from "../shape/sphairahedron";
import { buildSphereInversionDE } from "../distance/sphere-inversion-de";
import { packSphereInversionGpuTables } from "../distance/surface-sphere-inversion-gpu";
import { buildSphereInversionDE4 } from "../distance/sphere-inversion-de-4d";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import { packSphairaGpuTables } from "../distance/surface-de-gpu-pack-subjects";
import { buildSphairahedronDE4 } from "../distance/sphairahedron-de-4d";

async function runPaletteFramePrelude(
  harness: PaletteResourceHarness,
  spec: SurfaceComputeFrameSpec,
): Promise<{ flags: number; textureCalls: unknown[][] }> {
  // Stop immediately after the shade uniform write. This observes LUT
  // upload + flag packing without mocking the march loop or readbacks.
  Reflect.set(framesOf(harness.renderer), "allocate", async () => ({}));
  Reflect.set(
    tablesOf(harness.renderer),
    "uploadedLutVersion",
    spec.lutVersion,
  );
  harness.textureWrites.mockClear();
  harness.bufferWrites.mockClear();
  const stop = new Error("shade prelude observed");
  let shadeBytes: ArrayBuffer | null = null;
  harness.bufferWrites.mockImplementationOnce(
    (_buffer: GPUBuffer, _offset: number, data: ArrayBuffer) => {
      shadeBytes = data;
      throw stop;
    },
  );
  const run = Reflect.get(harness.renderer, "runFrame") as (
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: Record<string, never>,
  ) => Promise<unknown>;
  await expect(run.call(harness.renderer, 0, spec, {})).rejects.toBe(stop);
  expect(shadeBytes).not.toBeNull();
  return {
    flags: new DataView(shadeBytes!).getUint32(124, true),
    textureCalls: harness.textureWrites.mock.calls,
  };
}

describe("the pass-duration instrument's creation", () => {
  it("allocates the query set and its resolve/read staging only when the device exposes timestamp-query", async () => {
    const withFeature = await createPaletteResourceHarness(
      false,
      undefined,
      false,
      ["timestamp-query"],
    );
    const tsBuffers = withFeature.bufferDescriptors.filter((d) =>
      Boolean(d.usage & GPUBufferUsage.QUERY_RESOLVE),
    );
    expect(tsBuffers).toHaveLength(1);
    expect(tsBuffers[0].size).toBe(SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8);
    expect(tsBuffers[0].usage & GPUBufferUsage.COPY_SRC).toBeTruthy();
    const tsRead = withFeature.bufferDescriptors.filter(
      (d) =>
        Boolean(d.usage & GPUBufferUsage.MAP_READ) &&
        Boolean(d.usage & GPUBufferUsage.COPY_DST),
    );
    expect(tsRead).toHaveLength(1);
    expect(tsRead[0].size).toBe(SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8);

    const withoutFeature = await createPaletteResourceHarness(false);
    expect(
      withoutFeature.bufferDescriptors.filter((d) =>
        Boolean(d.usage & GPUBufferUsage.QUERY_RESOLVE),
      ),
    ).toEqual([]);
  });
});

describe("SurfaceComputeRenderer finite-tiling target integration", () => {
  it("routes every 3D/4D target through tiled codegen and an exactly sized Params allocation/write", async () => {
    const clip = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.4 },
          combine: "union" as const,
        },
      ],
    };
    const tiling3 = resolveTiling({ group: "a3", clip })!;
    const tiling4 = resolveTiling({ group: "f4", clip })!;
    const cases: {
      label: string;
      target: SurfaceComputeTarget;
      dimension: 3 | 4;
      groupCode: number;
      expectedBytes: number;
    }[] = [
      {
        label: "ifs",
        target: {
          kind: "ifs",
          de: buildSurfaceDE(defaultTransforms(), null, {
            order: 1,
            plane: "xz",
          }),
          tiling: tiling3,
        },
        dimension: 3,
        groupCode: 1,
        expectedBytes: SURFACE_GPU_PARAMS_TILING_BYTES,
      },
      {
        label: "escape",
        target: {
          kind: "escape",
          de: buildEscapeDE(foldChain()),
          tiling: tiling3,
        },
        dimension: 3,
        groupCode: 1,
        expectedBytes: SURFACE_GPU_PARAMS_TILING_BYTES,
      },
      {
        label: "bulb",
        target: {
          kind: "bulb",
          de: buildBulbDE(mandelbulbClassic()),
          tiling: tiling3,
        },
        dimension: 3,
        groupCode: 1,
        expectedBytes: SURFACE_GPU_PARAMS_TILING_BYTES,
      },
      {
        label: "escape4",
        target: {
          kind: "escape4",
          de: buildEscapeDE4(mandelboxBrick()),
          tiling: tiling4,
        },
        dimension: 4,
        groupCode: 6,
        expectedBytes: SURFACE_GPU_PARAMS4_ESCAPE_TILING_BYTES,
      },
      {
        label: "ifs4",
        target: {
          kind: "ifs4",
          de: buildSurfaceDE4(defaultTransforms(), null, {
            order: 1,
            plane: "xz",
          }),
          tiling: tiling4,
        },
        dimension: 4,
        groupCode: 6,
        expectedBytes: SURFACE_GPU_PARAMS4_TILING_BYTES,
      },
    ];

    for (const testCase of cases) {
      const harness = await createPaletteResourceHarness(
        false,
        testCase.target,
      );
      expect(harness.shaderSources.length, testCase.label).toBeGreaterThan(0);
      for (const source of harness.shaderSources) {
        expect(source, testCase.label).toContain(
          `fn tilingFold(pIn: vec${testCase.dimension}f)`,
        );
        expect(source, testCase.label).toContain("fn tilingClipSdf(");
        expect(source, testCase.label).toContain(
          `params.tilingGroup != ${testCase.groupCode}u`,
        );
      }

      const spec = frameSpec();
      if (testCase.dimension === 4) {
        spec.view4 = {
          rotor: rotorMatrix(identityRotorPair()),
          w0: 0,
          sliceHalfW: 0,
        };
      }
      const params = await captureParamsWrite(harness, spec);
      expect(harness.bufferDescriptors[0].size, testCase.label).toBe(
        testCase.expectedBytes,
      );
      expect(params.byteLength, testCase.label).toBe(testCase.expectedBytes);
      const tilingOffset = testCase.expectedBytes - 16;
      expect(
        new DataView(params).getUint32(tilingOffset, true),
        testCase.label,
      ).toBe(testCase.groupCode);
      expect(
        Array.from(new Uint8Array(params, tilingOffset + 4, 12)),
        testCase.label,
      ).toEqual(new Array(12).fill(0));
      harness.renderer.destroy();
    }
  });
});

describe("SurfaceComputeRenderer fold-final post params tail", () => {
  const finalTransform: Transform = {
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
    post: {
      m: [0.5, 0, 0, 0, 1, 0, 0, 0, 2],
      t: [0.25, -0.5, 0.75],
    },
  };

  it("compile-gates lensPost and allocates its exact appended tail in 3D and 4D", async () => {
    const cases: {
      label: string;
      target: SurfaceComputeTarget;
      expectedBytes: number;
      marker: string;
    }[] = [
      {
        label: "ifs",
        target: {
          kind: "ifs",
          de: buildSurfaceDE(defaultTransforms(), finalTransform),
        },
        expectedBytes: 288 + SURFACE_GPU_LENS_POST_BYTES,
        marker: "lensPostI0: vec3f",
      },
      {
        label: "ifs4",
        target: {
          kind: "ifs4",
          de: buildSurfaceDE4(defaultTransforms(), finalTransform),
        },
        expectedBytes: 576 + SURFACE_GPU_LENS4_POST_BYTES,
        marker: "lens4PostI0: vec4f",
      },
    ];

    for (const testCase of cases) {
      const harness = await createPaletteResourceHarness(
        false,
        testCase.target,
      );
      expect(harness.bufferDescriptors[0].size, testCase.label).toBe(
        testCase.expectedBytes,
      );
      for (const source of harness.shaderSources) {
        expect(source, testCase.label).toContain(testCase.marker);
      }
      harness.renderer.destroy();
    }
  });
});

describe("SurfaceComputeRenderer condensation session resources", () => {
  it("does not allocate, upload, or bind a mesh atlas for an analytic scene", async () => {
    const harness = await createPaletteResourceHarness(false);

    for (const source of harness.shaderSources) {
      expect(source).not.toContain("@binding(11)");
    }
    for (const layout of harness.layoutDescriptors) {
      expect(layout.entries).not.toContainEqual(
        expect.objectContaining({ binding: 11 }),
      );
    }
    expect(harness.textureDescriptors).not.toContainEqual(
      expect.objectContaining({ format: "r32float" }),
    );
    // The one write is the always-present palette LUT, not a mesh slab.
    expect(harness.textureWrites).toHaveBeenCalledTimes(1);
    harness.renderer.destroy();
  });

  it("uploads one active R32F slab and adds binding 11 to both layouts for the mesh preset", async () => {
    const de = buildSurfaceDE(starFoundry());
    const target: SurfaceComputeTarget = { kind: "ifs", de };
    expect(surfaceComputeTargetMeshIds(target)).toEqual(["star-prism-v1"]);
    const harness = await createPaletteResourceHarness(false, target);

    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain(
        "@group(0) @binding(11) var shapeMeshSdfTex: texture_3d<f32>;",
      );
    }
    // Layouts 0 and 1 are the march/shade pair; the frame seed's layout
    // follows them and never samples the atlas.
    const [marchLayout, shadeLayout, seedLayout] = harness.layoutDescriptors;
    for (const layout of [marchLayout, shadeLayout]) {
      expect(layout.entries).toContainEqual(
        expect.objectContaining({
          binding: 11,
          texture: {
            sampleType: "unfilterable-float",
            viewDimension: "3d",
          },
        }),
      );
    }
    expect(
      Array.from(seedLayout.entries).some((entry) => entry.binding === 11),
    ).toBe(false);
    expect(harness.textureDescriptors).toContainEqual(
      expect.objectContaining({
        dimension: "3d",
        format: "r32float",
        size: { width: 64, height: 64, depthOrArrayLayers: 64 },
      }),
    );
    expect(harness.textureWrites).toHaveBeenCalledTimes(2);
    expect(harness.textureWrites.mock.calls[1][1]).toBe(
      activeMeshSdfAtlas(["star-prism-v1"]).values,
    );
    harness.renderer.destroy();
  });

  it("passes emitter geometry into both kernels and allocates the appended params block", async () => {
    const de = buildSurfaceDE(
      gearworks(),
      null,
      { order: 1, plane: "xz" },
      {
        condensationDepthBand: { minDepth: 2, maxDepth: 4 },
      },
    );
    expect(de.condensation?.emitters.length).toBeGreaterThan(0);
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de,
    });

    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain("struct CondensationHit");
      expect(source).toContain("condensationShapeSdf");
    }
    expect(harness.bufferDescriptors[0].size).toBe(304);
    harness.renderer.destroy();
  });

  it("does the same for the slab-refusing 4D kernel pair", async () => {
    const de = buildSurfaceDE4(
      gearworks(),
      null,
      { order: 1, plane: "xz" },
      {
        condensationDepthBand: { maxDepth: 0 },
      },
    );
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs4",
      de,
    });

    // An embedded condensation shape does not admit the 4D segment query,
    // so this session intentionally compiles only its slab-free pair.
    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain("struct CondensationHit");
      expect(source).toContain("condensationShapeSdf");
      expect(source).toContain("max(shapeDistance, 0.0), local.w");
    }
    expect(harness.bufferDescriptors[0].size).toBe(592);
    harness.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer scheduled-hybrid session resources", () => {
  const schedule = {
    transforms: [
      {
        id: 0,
        position: [-0.4, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [0.45, 0.45, 0.45] as [number, number, number],
      },
      {
        id: 1,
        position: [0.4, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [0.45, 0.45, 0.45] as [number, number, number],
      },
    ] satisfies Transform[],
    depth: 2,
  };

  it("selects scheduled 3D kernels and allocates their appended params block", async () => {
    const de = buildSurfaceDE(
      defaultTransforms(),
      null,
      { order: 1, plane: "xz" },
      { schedule },
    );
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de,
    });

    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain("scheduleMapStart");
      expect(source).toContain("scheduleBound1");
    }
    expect(harness.bufferDescriptors[0].size).toBe(
      SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
    );
    harness.renderer.destroy();
  });

  it("does the same for both slab variants of the 4D lift", async () => {
    const de = buildSurfaceDE4(
      defaultTransforms(),
      null,
      { order: 1, plane: "xz" },
      { schedule },
    );
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs4",
      de,
    });

    expect(harness.shaderSources).toHaveLength(4);
    for (const source of harness.shaderSources) {
      expect(source).toContain("scheduleMapStart");
      expect(source).toContain("scheduleBound1");
    }
    expect(harness.bufferDescriptors[0].size).toBe(
      SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
    );
    harness.renderer.destroy();
  });

  it("allocates the combined schedule-plus-condensation ABI", async () => {
    const de = buildSurfaceDE(
      gearworks(),
      null,
      { order: 1, plane: "xz" },
      {
        schedule,
        condensationDepthBand: { minDepth: 1, maxDepth: 3 },
      },
    );
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de,
    });

    for (const source of harness.shaderSources) {
      expect(source).toContain("scheduleMapStart");
      expect(source).toContain("struct CondensationHit");
    }
    expect(harness.bufferDescriptors[0].size).toBe(
      SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
    );
    harness.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer reverse-chi session resources", () => {
  const graphTransforms: Transform[] = [
    {
      id: 0,
      position: [-0.3, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.4, 0.4, 0.4],
      chaos: [1, 0],
    },
    {
      id: 1,
      position: [0.3, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.4, 0.4, 0.4],
      chaos: [0, 1],
    },
  ];

  it("passes graph state to both 3D kernels and allocates the appended 24-mask block", async () => {
    const de = buildSurfaceDE(graphTransforms);
    expect(de.chaos?.predecessorMasks).toEqual(Uint32Array.from([1, 2]));
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs",
      de,
    });

    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain("fn chaosAllows(");
      expect(source).toContain("params.chaosMask0");
    }
    expect(SURFACE_GPU_PARAMS_CHAOS_BYTES).toBe(288 + SURFACE_GPU_CHAOS_BYTES);
    expect(harness.bufferDescriptors[0].size).toBe(
      SURFACE_GPU_PARAMS_CHAOS_BYTES,
    );
    harness.renderer.destroy();
  });

  it("does the same for both flat-lift 4D slab variants without underallocating the forced lens-prefix ABI", async () => {
    const de = buildSurfaceDE4(graphTransforms);
    const harness = await createPaletteResourceHarness(false, {
      kind: "ifs4",
      de,
    });

    expect(harness.shaderSources).toHaveLength(4);
    for (const source of harness.shaderSources) {
      expect(source).toContain("fn chaosAllows(");
      expect(source).toContain("params.chaosMask0");
    }
    expect(SURFACE_GPU_PARAMS4_CHAOS_BYTES).toBe(576 + SURFACE_GPU_CHAOS_BYTES);
    expect(harness.bufferDescriptors[0].size).toBe(
      SURFACE_GPU_PARAMS4_CHAOS_BYTES,
    );
    harness.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer shape-trap geometry session resources", () => {
  const authoredTrap = () => ({
    ...PRESET_TRAPS.foldChainGear!(),
    geometryLevelMin: 2,
    geometryLevelMax: 5,
  });

  it("selects the geometry-enabled 3D kernel pair while color-only stays classic", async () => {
    const trap = authoredTrap();
    const resolved = resolveShapeTrap(trap);
    const de = buildEscapeDE(foldChain());
    const geometry = await createPaletteResourceHarness(false, {
      kind: "escape",
      de,
      shapeTrap: trap.shape,
      shapeTrapGeometry: resolved,
    });

    expect(geometry.bufferDescriptors[0].size).toBe(400);
    expect(geometry.shaderSources).toHaveLength(2);
    for (const source of geometry.shaderSources) {
      expect(source).toContain("var trapDistance = 1.0e30");
      expect(source).toContain("i >= 2u && i <= 5u");
      expect(source).toContain("return min(escapeDistance, trapDistance);");
    }

    const colorOnly = await createPaletteResourceHarness(false, {
      kind: "escape",
      de,
      shapeTrap: trap.shape,
    });
    expect(colorOnly.bufferDescriptors[0].size).toBe(400);
    for (const source of colorOnly.shaderSources) {
      expect(source).not.toContain("var trapDistance = 1.0e30");
    }
    expect(
      colorOnly.shaderSources.some((source) =>
        source.includes("fn trapCandidate"),
      ),
    ).toBe(true);
    geometry.renderer.destroy();
    colorOnly.renderer.destroy();
  });

  it("selects the same inclusive geometry band for the 4D escape kernel pair", async () => {
    const trap = authoredTrap();
    const harness = await createPaletteResourceHarness(false, {
      kind: "escape4",
      de: buildEscapeDE4(mandelboxBrick()),
      shapeTrap: trap.shape,
      shapeTrapGeometry: resolveShapeTrap(trap),
    });

    expect(harness.bufferDescriptors[0].size).toBe(688);
    expect(harness.shaderSources).toHaveLength(2);
    for (const source of harness.shaderSources) {
      expect(source).toContain("i >= 2u && i <= 5u");
      expect(source).toContain("trapLocalSdf(v.xyz)");
      expect(source).toContain("return min(escapeDistance, trapDistance);");
    }
    harness.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer sphere-inversion targets", () => {
  function construction(authored: SphereInversionAuthored) {
    const r = resolveSphereInversion(authored);
    if (!r.ok) throw new Error(r.reasons.join("; "));
    return r.construction;
  }

  function construction3() {
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    return r.construction;
  }

  function construction4() {
    const r = resolveSphairahedron({ family: "tetra4" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    return r.construction;
  }

  it("builds a 3D session on the sphereInv kernel pair with the table wire at binding 1 and a 288 B params buffer (336 B with a floor)", async () => {
    const de = buildSphereInversionDE(
      construction({
        arrangement: "ico12",
        seed: { kind: "cutShell" },
        depth: 5,
      }),
    );
    const tableBytes = packSphereInversionGpuTables(de).data.byteLength;
    const plain = await createPaletteResourceHarness(false, {
      kind: "sphereInversion",
      de,
    });
    expect(plain.bufferDescriptors[0].size).toBe(288);
    expect(plain.bufferDescriptors.some((d) => d.size === tableBytes)).toBe(
      true,
    );
    expect(plain.shaderSources).toHaveLength(2);
    for (const source of plain.shaderSources) {
      expect(source).toContain("var<storage, read> siTable: array<vec4f>;");
      expect(source).toMatch(
        /fn siEstimate\(q: vec3f(?:, signedQuery: bool)?\) -> SiResult/,
      );
    }
    plain.renderer.destroy();
    const floor = await createPaletteResourceHarness(false, {
      kind: "sphereInversion",
      de,
      groundPlane: true,
    });
    expect(floor.bufferDescriptors[0].size).toBe(336);
    expect(floor.shaderSources.every((src) => src.includes("groundY"))).toBe(
      true,
    );
    floor.renderer.destroy();
  });

  it("builds a native 4D session on the sphereInv4 pair: 576 B params (624 B with a floor), the 600-cell's 472,416 B table, one kernel pair with no slab twin", async () => {
    const de = buildSphereInversionDE4(
      construction({
        arrangement: "cell600",
        seed: { kind: "cutShell", size: 0.9, thickness: 0.04 },
        depth: 5,
      }),
    );
    const plain = await createPaletteResourceHarness(false, {
      kind: "sphereInversion4",
      de,
    });
    expect(plain.bufferDescriptors[0].size).toBe(576);
    expect(plain.bufferDescriptors.some((d) => d.size === 472_416)).toBe(true);
    expect(plain.shaderSources).toHaveLength(2);
    for (const source of plain.shaderSources) {
      expect(source).toMatch(
        /fn siEstimate\(q: vec4f(?:, signedQuery: bool)?\) -> SiResult/,
      );
      expect(source).toContain("liftSphereInv4(");
    }
    plain.renderer.destroy();
    const floor = await createPaletteResourceHarness(false, {
      kind: "sphereInversion4",
      de,
      groundPlane: true,
    });
    expect(floor.bufferDescriptors[0].size).toBe(624);
    floor.renderer.destroy();
  });

  it("builds a 3D sphairahedron session on the sphaira kernel pair with the face/term/piece table at binding 1 and a 288 B params buffer (336 B with a floor)", async () => {
    const de = buildSphairahedronDE(construction3());
    const tableBytes = packSphairaGpuTables(de).byteLength;
    const plain = await createPaletteResourceHarness(false, {
      kind: "sphairahedron",
      de,
    });
    expect(plain.bufferDescriptors[0].size).toBe(288);
    expect(plain.bufferDescriptors.some((d) => d.size === tableBytes)).toBe(
      true,
    );
    expect(plain.shaderSources).toHaveLength(2);
    for (const source of plain.shaderSources) {
      expect(source).toContain("var<storage, read> sphTable: array<vec4f>;");
      expect(source).toContain("fn sphairaFold3(");
    }
    plain.renderer.destroy();
    const floor = await createPaletteResourceHarness(false, {
      kind: "sphairahedron",
      de,
      groundPlane: true,
    });
    expect(floor.bufferDescriptors[0].size).toBe(336);
    floor.renderer.destroy();
  });

  it("builds a native 4D sphairahedron session on the sphaira4 pair: 576 B params (624 B with a floor), the lifted fold, one kernel pair with no slab twin", async () => {
    const de = buildSphairahedronDE4(construction4());
    const plain = await createPaletteResourceHarness(false, {
      kind: "sphairahedron4",
      de,
    });
    expect(plain.bufferDescriptors[0].size).toBe(576);
    expect(plain.shaderSources).toHaveLength(2);
    for (const source of plain.shaderSources) {
      expect(source).toContain("fn sphairaFold4(");
      expect(source).toContain("liftSphaira4(");
    }
    plain.renderer.destroy();
    const floor = await createPaletteResourceHarness(false, {
      kind: "sphairahedron4",
      de,
      groundPlane: true,
    });
    expect(floor.bufferDescriptors[0].size).toBe(624);
    floor.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer balloon palette resources", () => {
  it.each([
    [false, 1, false],
    [true, 2, true],
  ] as const)(
    "allocates and binds the second LUT only when target.balloon is %s",
    async (balloon, expectedTextures, expectsBinding10) => {
      const harness = await createPaletteResourceHarness(balloon);
      expect(harness.textureDescriptors).toHaveLength(expectedTextures);
      // Every allocated LUT is initialized to a valid 256x1 white texture.
      expect(harness.textureWrites).toHaveBeenCalledTimes(expectedTextures);
      for (const descriptor of harness.textureDescriptors) {
        expect(descriptor.size).toEqual({ width: 256, height: 1 });
        expect(descriptor.format).toBe("rgba8unorm");
      }
      const shadeLayout = harness.layoutDescriptors[1];
      expect(
        Array.from(shadeLayout.entries).some((entry) => entry.binding === 10),
      ).toBe(expectsBinding10);

      framesOf(harness.renderer).ensure(1);
      const shadeBindGroup = harness.bindGroups[1];
      expect(
        Array.from(shadeBindGroup.entries).some(
          (entry) => entry.binding === 10,
        ),
      ).toBe(expectsBinding10);
      if (expectsBinding10) {
        expect(harness.balloonTexture).not.toBeNull();
      } else {
        expect(harness.balloonTexture).toBeNull();
      }
    },
  );

  it("uploads only the target-specific balloon LUT revision and enables flags bit1", async () => {
    const harness = await createPaletteResourceHarness(true);
    const lut = new Uint8Array(256 * 4).fill(73);
    const spec = frameSpec();
    spec.balloon = { center: [0, 0, 0], rho: 2, R: 3, far: 8 };
    spec.balloonLut = lut;
    spec.balloonLutVersion = 7;

    const first = await runPaletteFramePrelude(harness, spec);
    expect(first.flags).toBe(2);
    expect(first.textureCalls).toHaveLength(1);
    expect(first.textureCalls[0][0]).toEqual({
      texture: harness.balloonTexture,
    });
    expect(first.textureCalls[0][1]).toEqual(lut);

    const cached = await runPaletteFramePrelude(harness, spec);
    expect(cached.flags).toBe(2);
    expect(cached.textureCalls).toHaveLength(0);

    spec.balloonLutVersion = 8;
    const revised = await runPaletteFramePrelude(harness, spec);
    expect(revised.textureCalls).toHaveLength(1);
  });

  it("does not upload or set bit1 for inherit, or for a non-balloon target handed stray palette bytes", async () => {
    const balloon = await createPaletteResourceHarness(true);
    const inherit = frameSpec();
    inherit.balloon = { center: [0, 0, 0], rho: 2, R: 3, far: 8 };
    inherit.balloonLut = null;
    inherit.balloonLutVersion = 4;
    const inherited = await runPaletteFramePrelude(balloon, inherit);
    expect(inherited.flags).toBe(0);
    expect(inherited.textureCalls).toHaveLength(0);

    const plain = await createPaletteResourceHarness(false);
    const stray = frameSpec();
    stray.balloonLut = new Uint8Array(256 * 4).fill(255);
    stray.balloonLutVersion = 4;
    const ignored = await runPaletteFramePrelude(plain, stray);
    expect(ignored.flags).toBe(0);
    expect(ignored.textureCalls).toHaveLength(0);
  });
});

describe("SurfaceComputeRenderer live lattice scale", () => {
  it("re-resolves h on the existing target without changing its baked clip", () => {
    const clip = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.5 },
          combine: "union" as const,
        },
      ],
    };
    const target = {
      kind: "ifs",
      de: {},
      tiling: resolveTiling({ kind: "lattice", cellScale: 1.5, clip }, 2),
    } as unknown as SurfaceComputeTarget;
    const { renderer } = createHarness({ target });

    renderer.setLatticeScale(2.5);

    expect(target.tiling).toEqual(
      resolveTiling({ kind: "lattice", cellScale: 2.5, clip }, 2),
    );
  });

  it("is inert for a target without lattice tiling", () => {
    const target = { kind: "ifs" } as unknown as SurfaceComputeTarget;
    const { renderer } = createHarness({ target });

    renderer.setLatticeScale(2.5);

    expect(target.tiling).toBeUndefined();
  });

  it("bumps the target revision when the new scale moves h", () => {
    const target = {
      kind: "ifs",
      de: {},
      tiling: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 2),
    } as unknown as SurfaceComputeTarget;
    const { renderer } = createHarness({ target });
    const created = renderer.targetRevision;

    renderer.setLatticeScale(2.5);

    expect(renderer.targetRevision).not.toBe(created);
  });

  it("keeps the target revision when the scale leaves h where it was", () => {
    const target = {
      kind: "ifs",
      de: {},
      tiling: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 2),
    } as unknown as SurfaceComputeTarget;
    const { renderer } = createHarness({ target });
    const created = renderer.targetRevision;

    renderer.setLatticeScale(1.5);

    expect(renderer.targetRevision).toBe(created);
  });
});
