import type { ShapeSpec } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import type { SurfaceDEMap, SurfaceDE } from "../bounds/surface-de-state";
import {
  surfaceFragmentFor,
  surfaceFragmentResolvedFor,
} from "./surface-material-assembler";
import { createSurfaceMaterial } from "./surface-material";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import {
  de3,
  map3,
  black,
  COND_SPHERE,
  countOccurrences,
  MESH_SHAPE,
  meshShape,
} from "./surface-material.fixture";
import type * as THREE from "three";
import { Data3DTexture, RedFormat, FloatType, NearestFilter } from "three";
import { defaultTransforms } from "../examples/presets-flakes";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { prepareCustomMeshObj } from "../shape/custom-mesh";
import {
  installCustomMeshAsset,
  uninstallCustomMeshAsset,
  meshAssetCatalogIndex,
} from "../shape/mesh-registry";
import { setSurfaceShapeMeshSdf } from "./surface-material-textures";
import { activeMeshSdfAtlas } from "../distance/mesh-sdf-atlas-cache";
import { MESH_ASSET_IDS } from "../shape/mesh-asset";
import { SURFACE_CONDENSATION_GLSL_DEPTH_MAX } from "./surface-material-limits";
import { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";

const COND_BOX: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
      combine: "union",
    },
  ],
};

function condEmitter3(shape: ShapeSpec, shadeIndex: number, invT: Vec3) {
  return {
    shape,
    baseIndex: shadeIndex,
    shadeIndex,
    sigmaMin: 0.25,
    invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    invT,
    center: [0, 0, 0] as Vec3,
    radius: 1,
  };
}

function scheduled3(
  maps: SurfaceDEMap[],
  depth = 2,
): NonNullable<SurfaceDE["schedule"]> {
  return {
    maps,
    depth,
    bounds: Array.from({ length: depth + 1 }, (_, d) => ({
      center: [d, d + 0.25, -d] as Vec3,
      radius: 10 - d,
      escapeRadius: 20 - 2 * d,
    })),
  };
}

describe("GLSL finite schedule packing and source", () => {
  it("keeps absent and zero-depth schedules on the exact legacy program", () => {
    const legacy = surfaceFragmentFor(0, 0);
    expect(
      surfaceFragmentFor(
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
      ),
    ).toBe(legacy);
    expect(legacy).not.toContain("uSchedule");
    expect(legacy).not.toContain("surfaceLevelBound");

    const material = createSurfaceMaterial();
    const original = material.fragmentShader;
    setSurfaceSystem(
      material,
      { ...de3([map3()]), schedule: scheduled3([map3()], 0) },
      [black],
    );
    expect(material.defines.SURFACE_SCHEDULE).toBeUndefined();
    expect(material.uniforms.uScheduleDepth.value).toBe(0);
    expect(material.fragmentShader).toBe(original);
  });

  it("packs [A][B][emitters], separate counts, inner bounds, and no B fold/material attribution", () => {
    const material = createSurfaceMaterial();
    const a = [map3({ invT: [1, 0, 0] }), map3({ invT: [2, 0, 0] })];
    const b = [
      map3({ invT: [3, 0, 0], foldKind: 3, foldInvW: 9 }),
      map3({ invT: [4, 0, 0] }),
    ];
    const de: SurfaceDE = {
      ...de3(a),
      schedule: scheduled3(b),
      condensation: {
        emitters: [condEmitter3(COND_SPHERE, 2, [5, 0, 0])],
        depthBand: { minDepth: 0, maxDepth: 2 },
      },
    };
    setSurfaceSystem(material, de, [black, black, [1, 0, 0]]);
    const u = material.uniforms;
    expect(u.uMapCount.value).toBe(2);
    expect(u.uScheduleCount.value).toBe(2);
    expect(u.uScheduleDepth.value).toBe(2);
    expect(u.uCondMapCount.value).toBe(4);
    expect(u.uCondCount.value).toBe(1);
    expect(u.uShadeCount.value).toBe(3);
    expect(
      (u.uInvT.value as THREE.Vector3[]).slice(0, 5).map((v) => v.x),
    ).toEqual([1, 2, 3, 4, 5]);
    expect((u.uFoldParams.value as THREE.Vector4[])[2].x).toBe(0);
    expect((u.uFoldParams.value as THREE.Vector4[])[2].w).toBe(0);
    const bounds = u.uScheduleBounds.value as THREE.Vector4[];
    expect([bounds[0].x, bounds[0].w, bounds[1].x, bounds[1].w]).toEqual([
      1, 9, 2, 8,
    ]);
    expect(u.uScheduleEscapeRadius.value.slice(0, 2)).toEqual([18, 16]);
  });

  it("switches the refiner at d=k-1, suppresses B symmetry, and starts A attribution at d=k", () => {
    const src = surfaceFragmentResolvedFor(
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
    );
    expect(src).toContain("return depth < uScheduleDepth ? uMapCount : 0;");
    expect(src).toContain("return depth < uScheduleDepth ? 1 : uSymOrder;");
    expect(src).toContain("vec4 childBound = surfaceLevelBound(depth + 1);");
    expect(src).toContain("refinedCert(eQ, eR, eScale, depth + 1, eState)");
    expect(src).toContain("if (depth == uScheduleDepth)");
    expect(src).toContain("if (depth >= uScheduleDepth)");
  });

  it("composes schedule, condensation and a fold lens while preserving the post-B pattern source", () => {
    const shapes = [COND_SPHERE] as const;
    const src = surfaceFragmentFor(
      0,
      1,
      0,
      0,
      0,
      1,
      1,
      undefined,
      null,
      shapes,
      false,
      0,
      1,
    );
    expect(src).toContain("depth -= uScheduleDepth;");
    expect(src).toContain("int slot = uCondMapCount + e;");
    expect(src).toContain("patternScheduleSource = c1Q;");
    expect(src).toContain("patternSource = patternScheduleSource;");
    expect(src).toContain("surfaceDECore(bestQ, firstChoice");
    expect(src).not.toContain("patternSource = patternFoldLensSource;");
  });

  it("accepts 24 physical records, rejects 25, and keeps every scheduled variant below 64KB emitted", () => {
    const accepted = createSurfaceMaterial();
    setSurfaceSystem(
      accepted,
      {
        ...de3([map3(), map3()]),
        schedule: scheduled3(Array.from({ length: 22 }, () => map3())),
      },
      [black, black],
    );
    expect(accepted.uniforms.uScheduleCount.value).toBe(22);
    expect(() =>
      setSurfaceSystem(
        createSurfaceMaterial(),
        {
          ...de3([map3(), map3()]),
          schedule: scheduled3(Array.from({ length: 23 }, () => map3())),
        },
        [black, black],
      ),
    ).toThrow(/schedule maps/);

    const variants = [
      surfaceFragmentFor(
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
      surfaceFragmentFor(
        0,
        1,
        0,
        0,
        0,
        1,
        1,
        undefined,
        null,
        null,
        false,
        0,
        1,
      ),
      surfaceFragmentFor(
        0,
        0,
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
        1,
      ),
      surfaceFragmentFor(
        0,
        1,
        0,
        1,
        0,
        1,
        1,
        undefined,
        null,
        null,
        false,
        0,
        1,
      ),
      surfaceFragmentFor(
        0,
        0,
        0,
        0,
        0,
        1,
        1,
        undefined,
        null,
        [COND_SPHERE],
        false,
        0,
        1,
      ),
    ];
    for (const src of variants) expect(src.length).toBeLessThan(64 * 1024);
  });
});

describe("GLSL reverse-chi packing and source", () => {
  function graphDE(schedule = false): SurfaceDE {
    const emitters = [
      condEmitter3(COND_SPHERE, 2, [5, 0, 0]),
      // A physical symmetry copy shares the emitter's one logical state.
      condEmitter3(COND_SPHERE, 2, [6, 0, 0]),
    ];
    return {
      ...de3([map3({ stateIndex: 0 }), map3({ stateIndex: 1 })]),
      schedule: schedule ? scheduled3([map3(), map3()]) : undefined,
      condensation: {
        emitters,
        depthBand: { minDepth: 0, maxDepth: 8 },
      },
      chaos: {
        // Entry current contains predecessor bits: 0 <- {0,2},
        // 1 <- {1}, and emitter-state 2 <- {0,1,2}.
        predecessorMasks: Uint32Array.from([0b101, 0b010, 0b111]),
        emitterStateIndices: Uint8Array.from([2, 2]),
        activeStateCount: 3,
      },
    };
  }

  it("keeps absent chi byte-identical and restores it exactly after a live graph", () => {
    const classic = surfaceFragmentFor(0, 0);
    expect(surfaceFragmentFor(0, 0, 0, 0, 0, 0, 0)).toBe(classic);
    expect(classic).not.toContain("surfaceChaosAllows");
    expect(classic).not.toContain("uChaosPredecessorMasks");
    expect(classic).not.toContain("uniform vec4 uChaosPredecessorMasks");

    const authored = defaultTransforms();
    const allOnes = buildSurfaceDE(
      authored.map((transform) => ({
        ...transform,
        chaos: new Array<number>(authored.length).fill(1),
      })),
    );
    expect(allOnes.chaos).toBeUndefined();
    const allOnesMaterial = createSurfaceMaterial();
    setSurfaceSystem(
      allOnesMaterial,
      allOnes,
      allOnes.maps.map(() => black),
    );
    expect(allOnesMaterial.defines.SURFACE_CHAOS).toBeUndefined();
    expect(allOnesMaterial.fragmentShader).toBe(classic);

    const material = createSurfaceMaterial();
    const baseline = material.fragmentShader;
    setSurfaceSystem(material, graphDE(), [black, black, [1, 0, 0]]);
    expect(material.defines.SURFACE_CHAOS).toBe(1);
    expect(material.fragmentShader).toContain("surfaceChaosAllows");
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_CHAOS).toBeUndefined();
    expect(material.fragmentShader).toBe(baseline);
  });

  it("packs current-state predecessor masks and physical emitter states without expanding logical shade state", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(material, graphDE(true), [black, black, [1, 0, 0]]);
    const masks = material.uniforms.uChaosPredecessorMasks
      .value as THREE.Vector4[];
    expect([masks[0].x, masks[0].y, masks[0].z, masks[0].w]).toEqual([
      0b101, 0b010, 0b111, 0,
    ]);
    expect(material.uniforms.uCondState.value.slice(0, 2)).toEqual([2, 2]);
    expect(material.uniforms.uShadeCount.value).toBe(3);
    expect(material.uniforms.uCondCount.value).toBe(2);
  });

  it("carries a wildcard root and B prefix, then filters A predecessors, the refiner, and condensation terminals", () => {
    const src = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      [COND_SPHERE],
      false,
      0,
      1,
      1,
    );
    expect(src).toContain("if (currentState < 0) return true;");
    expect(src).toContain("uniform vec4 uChaosPredecessorMasks");
    expect(src).toContain("return mod(floor(mask / bit), 2.0) >= 1.0;");
    expect(src).toContain("if (depth < uScheduleDepth) return -1;");
    expect(src).toContain("int chState = -1;");
    expect(src).toContain(
      "if (!surfaceChaosAllows(chState, childState)) continue;",
    );
    expect(src).toContain(
      "if (!surfaceChaosAllows(pState, childState)) continue;",
    );
    expect(src).toContain(
      "if (!surfaceChaosAllows(currentState, nextState)) continue;",
    );
    expect(src).toContain(
      "if (!surfaceChaosAllows(currentState, uCondState[e])) continue;",
    );
    // Symmetry rotates geometry only; it never manufactures another state.
    expect(src).toContain("childState = surfaceChaosChildState(depth, j)");
    expect(src).not.toContain("childState = k");
  });

  it("keeps the largest emitted chaos/schedule/condensation/lens program below the 65,536-byte linker ceiling", () => {
    const variants: string[] = [];
    for (const lens of [0, 1]) {
      for (const balloon of [0, 1]) {
        for (const plane of [0, 1]) {
          if (balloon && plane) continue;
          for (const finish of [0, 1]) {
            for (const pattern of [0, 1]) {
              for (const condensation of [0, 1]) {
                for (const schedule of [0, 1]) {
                  variants.push(
                    surfaceFragmentFor(
                      0,
                      lens,
                      balloon,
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
                      1,
                    ),
                  );
                }
              }
            }
          }
        }
      }
    }
    expect(Math.max(...variants.map((src) => src.length))).toBeLessThan(65_536);
  });
});

describe("GLSL condensation packing and source", () => {
  // A name read under one arm and declared under another is text this suite
  // accepts and a driver refuses: the fold frontier read the evicted piece's
  // scale in every emitter program and declared it only under a schedule.
  it.each([
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ])(
    "declares the evicted tuple it reads (schedule=%s, xaos=%s)",
    (schedule, chaos) => {
      const source = surfaceFragmentFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        [COND_SPHERE],
        false,
        0,
        schedule,
        chaos,
      );
      for (const declaration of [
        "vec3 evQ = ",
        "float evScale = ",
        "int evState = ",
      ]) {
        // Once per frontier body: the full descent and the shading probe.
        expect(countOccurrences(source, declaration)).toBe(2);
      }
      expect(
        countOccurrences(
          source.replace(/\s+/g, " "),
          "condensationExpandStamps( evQ, evScale, evR, evState, evFloor, depth, best )",
        ),
      ).toBe(2);
    },
  );

  it("adds one baked-atlas sampler and one eight-fetch interpolation helper only for mesh shapes", () => {
    const analytic = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      [COND_SPHERE],
    );
    expect(analytic).not.toContain("uShapeMeshSdf");
    expect(analytic).not.toContain("shapeMeshSdf(");

    const mesh = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      [MESH_SHAPE, MESH_SHAPE],
    );
    expect(
      countOccurrences(mesh, "uniform highp sampler3D uShapeMeshSdf;"),
    ).toBe(1);
    expect(countOccurrences(mesh, "texelFetch(uShapeMeshSdf")).toBe(8);
    expect(mesh).toContain(
      "boxDistance > 0.0 ? max(interpolated, boxDistance) : interpolated",
    );
    expect(mesh).toContain("shapeMeshSdf(0, vec3(");
    expect(mesh).toMatch(
      /if \(mesh == 0\) return shapeMeshSdfSample\(p, vec3\([^)]*\), vec3\([^)]*\), [^,]+, 0, 64\);/,
    );
  });

  it("routes an installed local mesh through the real surface material atlas", async () => {
    const prepared = await prepareCustomMeshObj(`
v 1 1 1
v -1 -1 1
v -1 1 -1
v 1 -1 -1
f 1 3 2
f 1 2 4
f 1 4 3
f 2 3 4
`);
    installCustomMeshAsset(prepared.asset);
    try {
      const shape = meshShape(prepared.id);
      const source = surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        [shape],
      );
      expect(source).toContain("shapeMeshSdf(0, vec3(");

      const material = createSurfaceMaterial();
      setSurfaceShapeMeshSdf(material, [shape]);
      const texture = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
      expect(texture.image.data).toBe(activeMeshSdfAtlas([prepared.id]).values);
    } finally {
      uninstallCustomMeshAsset(prepared.id);
    }
  }, 30_000);

  // Source resolution intentionally cold-bakes the largest active asset;
  // coverage instrumentation is much slower than the production benchmark.
  it("compacts active mesh slabs into dense shader-slot dispatch", () => {
    const requested = [
      MESH_ASSET_IDS.at(-1)!,
      MESH_ASSET_IDS[0],
      MESH_ASSET_IDS.at(-1)!,
    ];
    const source = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      requested.map(meshShape),
    );
    const activeIds = [...new Set(requested)].sort(
      (a, b) => meshAssetCatalogIndex(a) - meshAssetCatalogIndex(b),
    );
    activeIds.forEach((_id, slabIndex) => {
      expect(source).toMatch(
        new RegExp(
          `if \\(mesh == ${String(slabIndex)}\\) return shapeMeshSdfSample\\([^\\n]+, ${String(
            slabIndex * 64,
          )}, 64\\);`,
        ),
      );
    });
    expect(source).not.toContain(`if (mesh == ${String(activeIds.length)})`);
  }, 30_000);

  it("uploads the cached active-set R32F atlas and restores the 1^3 placeholder", () => {
    const material = createSurfaceMaterial();
    const placeholder = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
    expect(placeholder).toBeInstanceOf(Data3DTexture);
    expect(placeholder.image).toMatchObject({ width: 1, height: 1, depth: 1 });
    expect(placeholder.format).toBe(RedFormat);
    expect(placeholder.type).toBe(FloatType);
    expect(placeholder.internalFormat).toBe("R32F");
    expect(placeholder.minFilter).toBe(NearestFilter);
    expect(placeholder.magFilter).toBe(NearestFilter);

    const de: SurfaceDE = {
      ...de3([map3()]),
      condensation: {
        emitters: [condEmitter3(MESH_SHAPE, 1, [0, 0, 0])],
        depthBand: { minDepth: 0, maxDepth: 8 },
      },
    };
    setSurfaceSystem(material, de, [black, [1, 0, 0]]);
    const atlas = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
    expect(atlas).toBeInstanceOf(Data3DTexture);
    expect(atlas).not.toBe(placeholder);
    expect(atlas.image).toMatchObject({ width: 64, height: 64, depth: 64 });
    expect(atlas.image.data).toBe(activeMeshSdfAtlas(["star-prism-v1"]).values);
    expect(atlas.image.data).toBeInstanceOf(Float32Array);
    expect(atlas.internalFormat).toBe("R32F");
    expect(atlas.minFilter).toBe(NearestFilter);
    expect(atlas.magFilter).toBe(NearestFilter);

    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.uniforms.uShapeMeshSdf.value).toBe(placeholder);
    expect(material.uniforms.uShapeMeshSdf.value.image).toMatchObject({
      width: 1,
      height: 1,
      depth: 1,
    });
  });

  it("switches active asset sets without retaining a stale cached texture", () => {
    const material = createSurfaceMaterial();
    const ids = [...new Set([MESH_ASSET_IDS[0], MESH_ASSET_IDS.at(-1)!])];
    const textures = ids.map((id) => {
      setSurfaceShapeMeshSdf(material, [meshShape(id), meshShape(id)]);
      const texture = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
      expect(texture.image).toMatchObject({ width: 64, height: 64, depth: 64 });
      expect(texture.image.data).toBe(activeMeshSdfAtlas([id]).values);
      return texture;
    });
    if (textures.length > 1) expect(textures[1]).not.toBe(textures[0]);

    setSurfaceShapeMeshSdf(material, [meshShape(ids[0])]);
    expect(material.uniforms.uShapeMeshSdf.value).toBe(textures[0]);
  });

  it("appends symmetry-expanded inverse records while map and shade counts stay separate", () => {
    const material = createSurfaceMaterial();
    const de: SurfaceDE = {
      ...de3([map3()]),
      condensation: {
        emitters: [
          condEmitter3(COND_SPHERE, 1, [1, 2, 3]),
          condEmitter3(COND_BOX, 2, [4, 5, 6]),
          // Symmetry copy: another inverse record, same material slot.
          condEmitter3(COND_SPHERE, 1, [7, 8, 9]),
        ],
        depthBand: { minDepth: 2, maxDepth: 5 },
      },
    };
    setSurfaceSystem(material, de, [black, [1, 0, 0], [0, 1, 0]]);
    const u = material.uniforms;
    expect(u.uMapCount.value).toBe(1);
    expect(u.uCondMapCount.value).toBe(1);
    expect(u.uCondCount.value).toBe(3);
    expect(u.uShadeCount.value).toBe(3);
    expect(u.uCondMinDepth.value).toBe(2);
    expect(u.uCondMaxDepth.value).toBe(5);
    expect(u.uCondShape.value.slice(0, 3)).toEqual([0, 1, 0]);
    expect(u.uCondShade.value.slice(0, 3)).toEqual([1, 2, 1]);
    expect((u.uInvT.value[1] as THREE.Vector3).toArray()).toEqual([1, 2, 3]);
    expect((u.uInvT.value[3] as THREE.Vector3).toArray()).toEqual([7, 8, 9]);
    expect((u.uMapColor.value[1] as THREE.Vector3).toArray()).toEqual([
      1, 0, 0,
    ]);
    expect((u.uMapColor.value[2] as THREE.Vector3).toArray()).toEqual([
      0, 1, 0,
    ]);

    de.condensation!.depthBand.maxDepth = Number.MAX_SAFE_INTEGER;
    setSurfaceSystem(material, de, [black, [1, 0, 0], [0, 1, 0]]);
    expect(u.uCondMaxDepth.value).toBe(SURFACE_CONDENSATION_GLSL_DEPTH_MAX);
  });

  it("completes emitter-only prefixes and preserves distinct shade colors and palette coordinates", () => {
    const material = createSurfaceMaterial();
    for (const depth of [0, 5]) {
      const de: SurfaceDE = {
        ...de3([]),
        maxDepth: 0,
        condensation: {
          emitters: [
            condEmitter3(COND_SPHERE, 0, [1, 0, 0]),
            condEmitter3(COND_BOX, 1, [-1, 0, 0]),
            condEmitter3(COND_SPHERE, 0, [0, 1, 0]),
          ],
          depthBand: { minDepth: 0, maxDepth: 0 },
        },
        ...(depth ? { schedule: scheduled3([map3()], depth) } : {}),
      };
      setSurfaceSystem(
        material,
        de,
        [
          [1, 0, 0],
          [0, 0, 1],
        ],
        [0.125, 0.875],
      );
      const u = material.uniforms;
      expect(u.uMapCount.value).toBe(0);
      expect(u.uCondMapCount.value).toBe(depth ? 1 : 0);
      expect(u.uMaxDepth.value).toBe(depth + 1);
      expect(u.uShadeCount.value).toBe(2);
      expect(u.uCondShade.value.slice(0, 3)).toEqual([0, 1, 0]);
      expect((u.uMapColor.value[0] as THREE.Vector3).toArray()).toEqual([
        1, 0, 0,
      ]);
      expect((u.uMapColor.value[1] as THREE.Vector3).toArray()).toEqual([
        0, 0, 1,
      ]);
      expect(u.uTrapIndex.value.slice(0, 2)).toEqual([0.125, 0.875]);
    }
    material.dispose();
  });

  it("bakes multiple shape SDFs, the inclusive depth band, damping and future-subtree guard only into descent arms", () => {
    const glsl = surfaceFragmentFor(0, 0, 0, 0, 0, 0, 0, undefined, null, [
      COND_SPHERE,
      COND_BOX,
      COND_SPHERE,
    ]);
    expect(glsl).toContain("float condensationSdf0");
    expect(glsl).toContain("float condensationSdf1");
    expect(glsl).not.toContain("condensationSdf2");
    expect(glsl).toContain("depth < uCondMinDepth || depth > uCondMaxDepth");
    expect(glsl).toContain("scale * 0.9 * uSigmaMin[slot]");
    expect(glsl).toContain("condensationFutureAfterChild");
    expect(glsl.match(/float\s+tKey\s*=\s*c4Key\s*;/g)).toHaveLength(4);
    expect(glsl.match(/eKey\s*=\s*tKey\s*;/g)).toHaveLength(4);
    expect(glsl).toContain("uMapColor[clamp(firstChoice, 0, uShadeCount - 1)]");
    expect(glsl).not.toContain("__SURFACE_CONDENSATION_SDFS__");
    expect(glsl.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    expect(() =>
      surfaceFragmentFor(1, 0, 0, 0, 0, 0, 0, undefined, null, [COND_SPHERE]),
    ).toThrow(/inverse-map descent/);
    expect(() =>
      surfaceFragmentFor(0, 0, 0, 0, 1, 0, 0, undefined, null, [COND_SPHERE]),
    ).toThrow(/inverse-map descent/);
  });

  it("composes with the admitted lens, balloon, grid and plane architecture", () => {
    const shapes = [COND_SPHERE] as const;
    const lens = surfaceFragmentFor(
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      shapes,
    );
    const balloon = surfaceFragmentFor(
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      undefined,
      null,
      shapes,
    );
    const plane = surfaceFragmentFor(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      undefined,
      null,
      shapes,
    );
    expect(lens).toContain("surfaceDECore");
    expect(lens).toContain("condensationTerm");
    expect(lens).toContain("uGridEnabled");
    expect(balloon).toContain("balloonInvert");
    expect(balloon).toContain("condensationTerm");
    expect(plane).toContain("shadeGroundPlane");
    expect(plane).toContain("condensationTerm");
  });

  it("restores the exact feature-off shader and rejects total-record overflow", () => {
    const material = createSurfaceMaterial();
    const baseline = material.fragmentShader;
    const withCondensation: SurfaceDE = {
      ...de3([map3()]),
      condensation: {
        emitters: [condEmitter3(COND_SPHERE, 1, [0, 0, 0])],
        depthBand: { minDepth: 0, maxDepth: 8 },
      },
    };
    setSurfaceSystem(material, withCondensation, [black, [1, 0, 0]]);
    expect(material.fragmentShader).not.toBe(baseline);
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.fragmentShader).toBe(baseline);
    expect(material.uniforms.uCondCount.value).toBe(0);

    const maps = Array.from({ length: 20 }, (_, baseIndex) =>
      map3({ baseIndex }),
    );
    const overflow: SurfaceDE = {
      ...de3(maps),
      condensation: {
        emitters: Array.from({ length: 5 }, (_, i) =>
          condEmitter3(COND_SPHERE, 20 + i, [i, 0, 0]),
        ),
        depthBand: { minDepth: 0, maxDepth: 8 },
      },
    };
    expect(() =>
      setSurfaceSystem(
        material,
        overflow,
        Array.from({ length: 25 }, () => black),
      ),
    ).toThrow(/condensation records/);
  });
});
