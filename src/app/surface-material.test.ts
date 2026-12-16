import type * as THREE from "three";
import {
  Data3DTexture,
  DataTexture,
  FloatType,
  NearestFilter,
  RedFormat,
  Texture,
} from "three";
import {
  buildSurfaceFragment,
  createSurfaceBlitMaterial,
  createSurfaceMaterial,
  materialSurfaceTiling,
  packSurfaceBalloonPalette,
  packSurfaceBalloonTint,
  setBulbSystem,
  setSphereInversionSystem,
  setMengerSystem,
  sphereInversionFitsFragmentArm,
  sphereInversionHitFloor,
  SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
  setEscapeSystem,
  setSphairahedronSystem,
  sphairahedronFragmentArmLimit,
  SURFACE_SPHAIRA_MAX_FACES,
  SURFACE_SPHAIRA_MAX_PIECES,
  SURFACE_SPHAIRA_MAX_TERMS,
  setSurfaceBalloon,
  setSurfaceGrid,
  setSurfaceGridEnabled,
  setSurfaceMaterials,
  setSurfaceGroundPlane,
  setSurfaceShapeMeshSdf,
  setSurfaceSystem,
  surfaceFragmentFor,
  surfaceFragmentResolvedFor,
  SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
  SURFACE_GLSL_STRIP_BYTES,
  SURFACE_MAX_MAPS,
  SURFACE_SHADE_DE_WIDTH,
} from "./surface-material";
import { surface4FragmentResolvedFor } from "./surface-material-4d";
import {
  PENTAGRID_FLOOR_GLSL,
  packFloorPentagridUniforms,
  pentagridDerived,
  pentagridFloorAlbedoSource,
  resolveFloorPentagrid,
} from "../fractal/pentagrid-floor";
import type { MengerDE } from "../fractal/menger-de";
import { resolveSurfaceFinish } from "../fractal/surface-finish";
import {
  DIELECTRIC_ANCHOR_ENVELOPE_REL,
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_ERROR_BUDGET,
  DIELECTRIC_MAX_STACK,
  DIELECTRIC_QUERY_MAX_STEPS,
  DIELECTRIC_REPLAY_PASSES,
  dielectricOpticsSource,
} from "../fractal/surface-dielectric";
import { SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS } from "../fractal/surface-de-gpu";
import {
  CLASSIC_SURFACE_MATERIAL,
  resolveSurfaceMaterial,
  surfaceMaterialLanes,
  type SurfaceMaterialSlots,
} from "../fractal/surface-material-wire";
import {
  buildBulbDE,
  BULB_ITERATIONS,
  BULB_STEP_SCALE,
} from "../fractal/bulb-de";
import { buildEscapeDE, ESCAPE_TIME_RADIUS } from "../fractal/escape-de";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import { buildSphairahedronDE } from "../fractal/sphairahedron-de";
import { shapeTrapInvNorm } from "../fractal/shape-trap";
import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";
import {
  MESH_ASSET_IDS,
  installCustomMeshAsset,
  meshAssetCatalogIndex,
  uninstallCustomMeshAsset,
  type MeshAssetId,
} from "../fractal/mesh-shapes";
import { prepareCustomMeshObj } from "../fractal/custom-mesh";
import {
  PEACE_SIGN_SHAPE,
  SHAPE_MARCH_SAFETY,
  type ShapeSpec,
} from "../fractal/shapes";
import type {
  SurfaceBalloonSpec,
  SurfaceGroundPlaneSpec,
} from "./surface-material";
import {
  BALLOON_FAR_CAP_RHO,
  BALLOON_RHO_MARGIN,
  balloonBall,
  buildBalloon,
} from "../fractal/balloon-de";
import {
  buildSurfaceDE,
  surfaceFoldRadii,
  CLASSIC_SURFACE_FOLD_RADII,
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_LENS_SWIRL,
} from "../fractal/surface-de";
import type { SurfaceDE, SurfaceDEMap } from "../fractal/surface-de";
import {
  resolveTiling,
  TILING_GROUP_INFO,
  TILING_GROUPS,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
} from "../fractal/tiling";
import { defaultTransforms, sierpinskiTetrahedron } from "../fractal/presets";
import type { ShapeTrap, Transform, Vec3 } from "../fractal/types";
import { createHash } from "node:crypto";
import { PRE_PATTERN_SOURCE_HASHES } from "./surface-pattern-baseline";
import { swirlLensShaderSource } from "../fractal/swirl-lens-shader";
import { mulberry32 } from "../fractal/rng";
import {
  resolveSphereInversion,
  SPHERE_INVERSION_ARRANGEMENTS,
  SPHERE_INVERSION_MAX_DEPTH,
  SPHERE_INVERSION_SEED_KINDS,
  sphereInversionGenerationSlots,
  type SphereInversionAuthored,
} from "../fractal/sphere-inversion";
import {
  buildSphereInversionDE,
  estimateSphereInversionDistance,
  sphereInversionHitInfo,
} from "../fractal/sphere-inversion-de";
import { buildSphereInversionDE4 } from "../fractal/sphere-inversion-de-4d";
import {
  packSphereInversionGpuTables,
  SPHERE_INVERSION_GPU_POLE_FLOOR,
  SPHERE_INVERSION_GPU_SLACK,
  sphereInversionF32,
  sphereInversionWgslSource,
  type SphereInversionGpuTables,
} from "../fractal/surface-sphere-inversion-gpu";

/** Intentional pattern-off source advance for the balloon palette arm. Kept
 * local to this feature test so the pre-pattern fixture remains the baseline
 * for every unaffected variant. */
const BALLOON_PALETTE_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  "3D balloon finish0": {
    resolved: "9e0bb35ffd947d21",
    emitted: "8a3ca649ed45d7c2",
  },
  "3D balloon finish1": {
    resolved: "2f4f9b3d0505f8be",
    emitted: "42cb004286b5631f",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D escape+balloon finish0": {
    resolved: "a90b36c91af7e94f",
    emitted: "22a13206008bddc5",
  },
  "3D escape+balloon finish1": {
    resolved: "5fda6672df87d33a",
    emitted: "92a9414f41dbbccd",
  },
  "3D bulb+balloon finish0": {
    resolved: "f154b9993153245f",
    emitted: "f154b9993153245f",
  },
  "3D bulb+balloon finish1": {
    resolved: "909cd1e086a6613f",
    emitted: "909cd1e086a6613f",
  },
};

/** Lens variants gain separate certified strides and global-G acceptance;
 * all other source baselines
 * remain unchanged, including the 3D forward arms and every 4D classic arm. */
const SWIRL_LENS_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  "3D lens finish0": {
    resolved: "9d831d4770d4ba2c",
    emitted: "b8b80b22b2b010aa",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+plane finish0": {
    resolved: "603258830f65d186",
    emitted: "1d800fd704bf8b22",
  },
  "3D lens finish1": {
    resolved: "cbdb20952c331989",
    emitted: "5fb19947acab728d",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D lens+plane finish1": {
    resolved: "5b81ef9c414bee8c",
    emitted: "043cba2ce5f38daa",
  },
};

/** Intentional whole-tracer source advance for signed-CoC metadata. */
const DEPTH_OF_FIELD_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  // resolved re-recorded for the alternatives chain's closing comment
  // naming the sphairahedron fold (the PRE_PATTERN copy carries the same
  // note) — one comment paragraph, no code motion.
  "3D affine finish0": {
    resolved: "1f98436899cf5d88",
    emitted: "91d566a8234dee47",
  },
  "3D lens finish0": {
    resolved: "9d831d4770d4ba2c",
    emitted: "b8b80b22b2b010aa",
  },
  "3D balloon finish0": {
    resolved: "9e0bb35ffd947d21",
    emitted: "8a3ca649ed45d7c2",
  },
  "3D plane finish0": {
    resolved: "03a0199b9d273363",
    emitted: "2a11802c26c88f88",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+plane finish0": {
    resolved: "603258830f65d186",
    emitted: "1d800fd704bf8b22",
  },
  "3D escape finish0": {
    resolved: "86f0c307bb5e92ad",
    emitted: "86f0c307bb5e92ad",
  },
  "3D escape+balloon finish0": {
    resolved: "a90b36c91af7e94f",
    emitted: "22a13206008bddc5",
  },
  "3D escape+plane finish0": {
    resolved: "441f4b02c35daa0c",
    emitted: "6309d7e5c8b2ecc6",
  },
  "3D bulb finish0": {
    resolved: "934401b39b9527d3",
    emitted: "934401b39b9527d3",
  },
  "3D bulb+balloon finish0": {
    resolved: "f154b9993153245f",
    emitted: "f154b9993153245f",
  },
  "3D bulb+plane finish0": {
    resolved: "af2c211091e4bb9b",
    emitted: "fa7af5d1b727b460",
  },
  "3D affine finish1": {
    resolved: "0a7caa7f3494c958",
    emitted: "1b1db9eb3b2085cb",
  },
  "3D lens finish1": {
    resolved: "cbdb20952c331989",
    emitted: "5fb19947acab728d",
  },
  "3D balloon finish1": {
    resolved: "2f4f9b3d0505f8be",
    emitted: "42cb004286b5631f",
  },
  "3D plane finish1": {
    resolved: "c1335096aa03bbf6",
    emitted: "ec489c54da48f3c5",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D lens+plane finish1": {
    resolved: "5b81ef9c414bee8c",
    emitted: "043cba2ce5f38daa",
  },
  "3D escape finish1": {
    resolved: "72322288f75e62e8",
    emitted: "72322288f75e62e8",
  },
  "3D escape+balloon finish1": {
    resolved: "5fda6672df87d33a",
    emitted: "92a9414f41dbbccd",
  },
  "3D escape+plane finish1": {
    resolved: "22d526a8068501d9",
    emitted: "b3dd2680b40f523d",
  },
  "3D bulb finish1": {
    resolved: "1f3ae76aed3c0ae9",
    emitted: "1f3ae76aed3c0ae9",
  },
  "3D bulb+balloon finish1": {
    resolved: "909cd1e086a6613f",
    emitted: "909cd1e086a6613f",
  },
  "3D bulb+plane finish1": {
    resolved: "a52f251f39fb8585",
    emitted: "7de6f32668250747",
  },
};

/**
 * The tracer itself is verified by running the app, but its kaleidoscope
 * PACKER is pinned here. The descent sweeps symmetry sectors instead of
 * expanding them into map slots, so the whole kaleidoscope crosses into
 * GLSL as three scalars — an order, a PLANE CODE, and one (cos, sin)
 * step. A plane mapped to the wrong int, or a step of the wrong sign,
 * rotates the estimator's sectors away from the plotted attractor and is
 * invisible until someone loads a kaleidoscope in a browser. These are
 * pure uniform reads: no GL context involved.
 */

/** A minimal contracting inverse-map slot, merged with each test's
 * overrides (identity inverse unless a test cares about the matrix). */
function map3(overrides: Partial<SurfaceDEMap> = {}): SurfaceDEMap {
  return {
    invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    invT: [0, 0, 0],
    postInvM: null,
    postInvT: null,
    postSigmaMin: 1,
    sigmaMin: 0.5,
    foldKind: 0,
    foldInvW: 1,
    foldSigma: 0.5,
    foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    baseIndex: 0,
    invMSigmaMin: 1,
    invTNorm: 0,
    bnbDir: [0, 0, 0],
    ...overrides,
  };
}

/** The smallest DE the packer accepts, wrapped around the given slots. */
function de3(
  maps: SurfaceDEMap[],
  symmetry: SurfaceDE["symmetry"] = {
    order: 1,
    plane: "xz",
    stepCos: 1,
    stepSin: 0,
  },
): SurfaceDE {
  return {
    maps,
    symmetry,
    boundingRadius: 1,
    boundCenter: [0, 0, 0],
    visibleBoundingRadius: 1,
    escapeRadius: 2,
    maxDepth: 8,
    slowestSigma: 0.5,
    beamWidth: 4,
    stepScale: 1,
    patternCalibration: {
      ringsLow: 0,
      ringsInvSpan: 0,
      sheetsLow: 0,
      sheetsInvSpan: 0,
    },
    final: null,
    foldFinal: null,
  };
}

const black: Vec3 = [0, 0, 0];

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

const COND_SPHERE: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "sphere", radius: 0.4 },
      combine: "union",
    },
  ],
};

const COND_BOX: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
      combine: "union",
    },
  ],
};

function meshShape(meshId: MeshAssetId): ShapeSpec {
  return {
    parts: [
      {
        primitive: { kind: "mesh", meshId },
        combine: "union",
      },
    ],
  };
}

const MESH_SHAPE: ShapeSpec = meshShape("star-prism-v1");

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
        0,
        0,
        false,
        0,
        1,
      ).length,
    ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
  });
});

describe("the resolved GLSL's comment balance", () => {
  // A `*/` inside a comment's TEXT closes it early and the rest of the
  // comment compiles as source — the sphaira arm shipped exactly this
  // ("the uMen*/uBulb* precedent") and only the ?surfacegl gate leg
  // could see it: the WGSL cores and every presence pin stayed green.
  // GLSL has no `*/` token outside a comment, so openers must equal
  // closers in every resolved arm; the same holds for a text `/*`.
  const balance = (source: string): { open: number; close: number } => ({
    open: (source.match(/\/\*/g) ?? []).length,
    close: (source.match(/\*\//g) ?? []).length,
  });
  const arms: Array<[string, Parameters<typeof surfaceFragmentResolvedFor>]> = [
    ["plain", [0, 0]],
    ["escape", [1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    [
      "menger",
      [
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
        0,
        0,
        false,
        1,
        0,
      ],
    ],
    [
      "sphaira",
      [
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
        0,
        0,
        false,
        0,
        1,
      ],
    ],
    [
      "sphereInversion",
      [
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
      ],
    ],
    ["plane+finish", [0, 0, 0, 1, 0, 1]],
  ];
  for (const [name, args] of arms) {
    it(`balances in the ${name} arm`, () => {
      const { open, close } = balance(surfaceFragmentResolvedFor(...args));
      expect(close, `unbalanced GLSL comments in ${name}`).toBe(open);
    });
  }
});

describe("SURFACE_SPHAIRA GLSL arm", () => {
  const resolved = surfaceFragmentResolvedFor(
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
    0,
    0,
    false,
    0,
    1,
  );

  it("replaces the descent bodies wholesale with the scan fold's own three surfaceDE overloads", () => {
    expect(resolved).toContain("uniform vec4 uSphFaces[12];");
    expect(resolved).toContain("uniform vec4 uSphTerms[16];");
    expect(resolved).toContain("uniform vec4 uSphPieces[2];");
    expect(resolved).toContain("uniform vec4 uSphParams;");
    expect(resolved).toContain("void sphairaFold(");
    expect(resolved).toContain("float sphairaTileSDF(");
    // Exactly the arm's three overloads, and none of the descent
    // machinery.
    expect((resolved.match(/float surfaceDE\(/g) ?? []).length).toBe(3);
    expect(resolved).not.toContain("fcQ[FOLD_W]");
    expect(resolved).not.toContain("uEscM");
    // The estimate's damping is the arm's own constant, and the pass cap
    // is baked — no uMaxDepth read in the fold.
    expect(resolved).toContain("SPHAIRA_FUDGE = 0.2");
    expect(resolved).toContain("SPHAIRA_CAP = 50");
    // The hit overload's attribution: last-move face + move count trap.
    expect(resolved).toContain("firstChoice = max(lastFace, 0)");
    expect(resolved).toContain("clamp(float(moves) / 16.0, 0.0, 1.0)");
  });

  it("refuses every alternative-arm and transform-system clash, naming the define", () => {
    // Every clash call carries the sphaira flag itself — the arm's own
    // refusal, not a plain variant's. Full positional lists, the
    // resolver's own signature shape.
    const withSphaira = (
      escape: number,
      lens = 0,
      balloon = 0,
      plane = 0,
      bulb = 0,
      menger = 0,
    ): Parameters<typeof surfaceFragmentResolvedFor> => [
      escape,
      lens,
      balloon,
      plane,
      bulb,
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
      0,
      0,
      false,
      menger,
      1,
    ];
    expect(() => surfaceFragmentResolvedFor(...withSphaira(1))).toThrow(
      /SURFACE_ESCAPE/,
    );
    expect(() =>
      surfaceFragmentResolvedFor(...withSphaira(0, 0, 0, 0, 1)),
    ).toThrow(/SURFACE_BULB/);
    expect(() =>
      surfaceFragmentResolvedFor(...withSphaira(0, 0, 0, 0, 0, 1)),
    ).toThrow(/SURFACE_MENGER/);
    expect(() => surfaceFragmentResolvedFor(...withSphaira(0, 1))).toThrow(
      /SURFACE_FOLD_LENS/,
    );
    expect(() => surfaceFragmentResolvedFor(...withSphaira(0, 0, 1))).toThrow(
      /SURFACE_BALLOON/,
    );
  });

  it("setSphairahedronSystem packs the kernel's table wire and flips the material onto the arm", () => {
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    const u = material.uniforms;
    expect((u.uSphParams.value as { x: number; y: number; z: number }).x).toBe(
      de.faceCount,
    );
    expect((u.uSphParams.value as { y: number; z: number }).y).toBe(
      de.termCount,
    );
    expect(u.uMapCount.value).toBe(de.faceCount);
    // Face 0's A/B lanes carry the DE's own table values (the kernel's
    // binding-1 wire, read through the same packer).
    const face0 = (u.uSphFaces.value as { toArray: () => number[] }[])[0];
    expect(face0.toArray()[0]).toBeCloseTo(de.faceData[0], 12);
    expect(face0.toArray()[1]).toBeCloseTo(de.faceData[1], 12);
    expect(face0.toArray()[2]).toBeCloseTo(de.faceData[2], 12);
    expect(face0.toArray()[3]).toBe(0);
    const face1 = (u.uSphFaces.value as { toArray: () => number[] }[])[1];
    expect(face1.toArray()[0]).toBe(de.faceData[3]);
    expect(face1.toArray()[1]).toBe(0);
    expect(face1.toArray()[2]).toBe(0);
    // The slot wire: one colour per face, the trap coordinate its face
    // index over faceCount − 1.
    expect(
      (u.uMapColor.value as { toArray: () => number[] }[])[0].toArray(),
    ).toEqual([1, 0, 0]);
    expect((u.uTrapIndex.value as number[])[3]).toBe(1);
    // The march sphere: the construction's framing ball, step scale 1.
    expect(u.uBoundingRadius.value).toBe(de.boundingRadius);
    expect(u.uStepScale.value).toBe(1);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FOLDS).toBe(0);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    // The colour-count contract refuses a mismatched wire.
    expect(() => setSphairahedronSystem(material, de, [[1, 0, 0]])).toThrow(
      /4 face colours/,
    );
    material.dispose();
  });

  it("fits every shipped construction inside the per-table caps", () => {
    const families: Array<
      [Parameters<typeof resolveSphairahedron>[0], number]
    > = [
      [{ family: "tetra333" }, 4],
      [{ family: "prism2", z2: 2 }, 5],
      [{ family: "cube1", za: 0.5, zb: 1.0 }, 6],
      [{ family: "cube4", za: 0.4, zb: 0.3 }, 6],
      [{ family: "cube9", za: 0.3, zb: 0.2 }, 6],
      [
        {
          family: "tetra333",
          inversion: { cx: 0.5, cy: 3, cz: 0, r: 1.3 },
        },
        4,
      ],
    ];
    for (const [block, faces] of families) {
      const r = resolveSphairahedron(block);
      if (!r.ok) throw new Error(r.reasons.join("; "));
      const de = buildSphairahedronDE(r.construction);
      expect(de.faceCount).toBe(faces);
      expect(sphairahedronFragmentArmLimit(de)).toBeNull();
      // The setter's own contract: the counts ride the wire it packs.
      expect(de.termCount).toBeLessThanOrEqual(SURFACE_SPHAIRA_MAX_TERMS);
      expect(de.pieceCount).toBeLessThanOrEqual(SURFACE_SPHAIRA_MAX_PIECES);
    }
    // A hypothetical over-cap construction refuses with the cap named.
    expect(
      sphairahedronFragmentArmLimit({
        faceCount: 7,
        termCount: 5,
        pieceCount: 1,
      }),
    ).toBe("faces");
    expect(
      sphairahedronFragmentArmLimit({
        faceCount: 6,
        termCount: 9,
        pieceCount: 1,
      }),
    ).toBe("terms");
  });

  it("a finish-gate flip inside the arm re-resolves WITH the sphaira core", () => {
    // The latent defect the per-face finishes surface: setSurfaceMaterials'
    // re-resolve passed no menger/sphaira args, so the flip compiled a
    // program with no sphaira core under tables the material still packs.
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    const finishSlots: SurfaceMaterialSlots = {
      slots: [
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
      ],
      finish: true,
      pattern: false,
      optics: false,
    };
    setSurfaceMaterials(material, finishSlots);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FINISH).toBe(1);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    expect(material.fragmentShader).toContain("finishShade");
    // The reverse flip (classic-from-finished) keeps the core too.
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    expect(material.fragmentShader).not.toContain("finishShade");
    material.dispose();
  });
});

describe("the subject-family defines are handed back by every other system setter", () => {
  const mengerDE = (): MengerDE => ({
    twistM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    twistB: [0, 0, 0],
    levels: 4,
    boundingRadius: Math.sqrt(3),
    visibleBoundingRadius: Math.sqrt(3),
    maxDepth: 4,
    stepScale: 1,
  });

  it("setMengerSystem after a sphaira session zeroes SURFACE_SPHAIRA", () => {
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    setMengerSystem(material, mengerDE(), black);
    expect(material.defines.SURFACE_MENGER).toBe(1);
    expect(material.defines.SURFACE_SPHAIRA).toBe(0);
    expect(material.fragmentShader).toContain("mengerBoxDistance");
    expect(material.fragmentShader).not.toContain("void sphairaFold(");
    material.dispose();
  });

  it("setSurfaceSystem after a subject session rebuilds the descent arm and zeroes both defines", () => {
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    // A plain affine IFS with folds off wants the exact define set the
    // sphaira arm left behind — the stale-fragment state the old condition
    // could not see. The subject defines in the condition force the
    // rebuild.
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_SPHAIRA).toBe(0);
    expect(material.defines.SURFACE_MENGER).toBe(0);
    expect(material.fragmentShader).not.toContain("void sphairaFold(");
    expect(material.fragmentShader).toContain("surfaceDE");
    material.dispose();
  });
});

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
    expect(sha256(sourceFor(a3))).toBe(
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
          undefined,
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

describe("the supersampling jitter uniform", () => {
  const variants: [string, string][] = [
    ["affine", surfaceFragmentFor(0, 0)],
    ["fold lens", surfaceFragmentFor(0, 1)],
    ["balloon", surfaceFragmentFor(0, 0, 1)],
    ["ground plane", surfaceFragmentFor(0, 0, 0, 1)],
    ["lens + plane", surfaceFragmentFor(0, 1, 0, 1)],
    ["escape", surfaceFragmentFor(1, 0)],
    ["bulb", surfaceFragmentFor(0, 0, 0, 0, 1)],
  ];

  it("defaults to the pixel CENTRE, which is what makes a single-pass trace the pre-supersampling one", () => {
    // The whole byte-identity argument rests here: at (0,0,0,0) the two
    // reads below add exactly 0.0, and IEEE addition of +0.0 is exact. A
    // preview, a thumbnail, an offline force frame and pass 0 of a
    // supersampled settle all trace with this value.
    const material = createSurfaceMaterial();
    const jitter = material.uniforms.uPixelJitter.value as THREE.Vector4;
    expect([jitter.x, jitter.y, jitter.z, jitter.w]).toEqual([0, 0, 0, 0]);
  });

  it("enters every variant in exactly two places — the ray and the dither, never the backdrop", () => {
    // The count is the contract, not a style rule. The background gradient
    // is a smooth ramp with nothing to alias AND has to agree with the
    // seed the untraced strips still show, so a third read appearing here
    // would be a bug the passes would average into a soft-edged backdrop.
    for (const [name, src] of variants) {
      expect(countOccurrences(src, "uniform vec4 uPixelJitter;"), name).toBe(1);
      expect(countOccurrences(src, "uPixelJitter"), name).toBe(3);
      expect(src, name).toContain("(vUv + uPixelJitter.xy) * 2.0 - 1.0");
      expect(src, name).toContain("hash(gl_FragCoord.xy + uPixelJitter.zw)");
    }
  });

  it("leaves the background gradient on the UNJITTERED pixel", () => {
    for (const [name, src] of variants) {
      expect(src, name).toContain(
        "mix(uBgBottom, uBgTop, backgroundShapeT(vUv))",
      );
      expect(src, name).toContain("float backgroundShapeT(vec2 p)");
    }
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

/** Counts non-overlapping occurrences of a literal substring. */
function countOccurrences(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

/** SHA-256 of a source string (the baseline fixture's hash function). */
function sha256(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

describe("buildSurfaceFragment shade probe", () => {
  it("keeps every variant free of the probe when built at the beam width (A/A)", () => {
    const source = buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH);
    expect(surfaceFragmentFor(0, 0, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
    expect(surfaceFragmentFor(0, 1, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
    expect(surfaceFragmentFor(1, 0, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
  });

  it("compiles exactly one width-1 probe, routed as the shading taps' value form", () => {
    const resolved = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(
      countOccurrences(resolved, "float surfaceDEProbe(vec3 p, float cutoff)"),
    ).toBe(1);
    expect(resolved).toContain("return surfaceDEProbe(p, 0.0);");
  });

  it("strips the probe body's comments and indentation, unlike the public descent body", () => {
    const resolved = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(resolved).toContain("\nvec3 fcQ[1];");
    expect(resolved).toContain("vec3 fcQ[FOLD_W];");
  });

  it("never changes the escape variant's source across probe widths", () => {
    const atWidth1 = surfaceFragmentFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    const atBeamWidth = surfaceFragmentFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH),
    );
    expect(atWidth1).toBe(atBeamWidth);
  });

  it("carries no probe under the fold lens, which keeps its surfaceDECore rename", () => {
    const resolved = surfaceFragmentFor(
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(resolved).not.toContain("surfaceDEProbe");
    expect(resolved).toContain("surfaceDECore");
  });

  it("adds the probe as a new name rather than another surfaceDE overload", () => {
    const needle = "float surfaceDE(vec3 p, float cutoff) {";
    const atWidth1 = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    const atBeamWidth = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH),
    );
    expect(countOccurrences(atWidth1, needle)).toBe(
      countOccurrences(atBeamWidth, needle),
    );
  });

  it("ships width 1 by default, so the module's own fragment source carries the probe", () => {
    expect(SURFACE_SHADE_DE_WIDTH).toBe(1);
    const material = createSurfaceMaterial();
    expect(material.fragmentShader).toContain("surfaceDEProbe");
  });
});

describe("SURFACE_BALLOON variant", () => {
  /** The spec scene.ts builds — fractal/balloon-de.ts's buildBalloon
   * convention (margined rho, world-unit R) plus the oracle's far cap. */
  function specFor(de: SurfaceDE, rMult: number): SurfaceBalloonSpec {
    const ball = balloonBall(de);
    return {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: rMult * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
  }

  it("strips every balloon token from every variant while the flag is off — the byte-identity mechanism", () => {
    // With balloon 0 the resolved source must be byte-identical to the
    // pre-balloon build: every added line lives in a resolver-owned
    // SURFACE_BALLOON arm, so no "Balloon"/"uBalloon" token may survive
    // (the shipped shader's own lowercase "balloon ghost" commentary
    // predates the feature and stays).
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 0);
      expect(resolved).not.toContain("Balloon");
      expect(resolved).not.toContain("uBalloon");
    }
  });

  it("compiles the wrapper over every variant with the flag on, leaving no unresolved variant conditionals", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 1);
      // The wrapper and its rename are in.
      expect(resolved).toContain("#define surfaceDE surfaceDEFractal");
      expect(resolved).toContain("vec3 balloonInvert(vec3 p, out float scale)");
      expect(resolved).toContain("surfaceDEBalloonHitInfo");
      // All three JS-resolved names are gone; only the driver-side
      // SURFACE_FOLDS conditionals may remain.
      expect(resolved).not.toContain("#if SURFACE_BALLOON");
      expect(resolved).not.toContain("#if SURFACE_ESCAPE");
      expect(resolved).not.toContain("#if SURFACE_FOLD_LENS");
    }
    // The affine/folds split stays a driver-side conditional under the
    // balloon, exactly as without it.
    expect(surfaceFragmentFor(0, 0, 1)).toContain("#if SURFACE_FOLDS");
  });

  it("balances the rename chain per variant: one #undef plain/escape, three under the lens", () => {
    // Under balloon+lens the surfaceDEFractal rename is #undef'd before
    // the core rename (a bare re-#define would be a redefinition error),
    // re-established at the lens wrapper head, and #undef'd once more
    // where the balloon wrapper takes the public name.
    expect(
      countOccurrences(surfaceFragmentFor(0, 0, 1), "#undef surfaceDE\n"),
    ).toBe(1);
    expect(
      countOccurrences(surfaceFragmentFor(1, 0, 1), "#undef surfaceDE\n"),
    ).toBe(1);
    expect(
      countOccurrences(surfaceFragmentFor(0, 1, 1), "#undef surfaceDE\n"),
    ).toBe(3);
    // Without the balloon the lens keeps its single shipped #undef.
    expect(
      countOccurrences(surfaceFragmentFor(0, 1, 0), "#undef surfaceDE\n"),
    ).toBe(1);
    // The core rename survives the balloon exactly once.
    expect(
      countOccurrences(
        surfaceFragmentFor(0, 1, 1),
        "#define surfaceDE surfaceDECore",
      ),
    ).toBe(1);
  });

  it("packs uniforms matching buildBalloon's numbers for a real DE, margined rho and far cap included", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const ball = balloonBall(de);
    const oracle = buildBalloon(de, 1.6);
    const spec = specFor(de, 1.6);
    // The spec-building convention IS the oracle's: same center, same
    // margined divisor, same world-unit R.
    expect(spec.center).toEqual(oracle.center);
    expect(spec.rho).toBe(oracle.rho);
    expect(spec.R).toBe(oracle.R);
    expect(spec.far).toBe(BALLOON_FAR_CAP_RHO * ball.radius);

    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    setSurfaceBalloon(material, spec);
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    expect(material.fragmentShader).toContain("balloonInvert");
    const u = material.uniforms;
    const center = u.uBalloonCenter.value as THREE.Vector3;
    expect([center.x, center.y, center.z]).toEqual([...oracle.center]);
    expect(u.uBalloonRho.value).toBe(oracle.rho);
    expect(u.uBalloonR.value).toBe(oracle.R);
    expect(u.uBalloonFar.value).toBe(BALLOON_FAR_CAP_RHO * ball.radius);
  });

  it("rewrites uniforms without touching the shader on an R-only change", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    const spec = specFor(de, 1.6);
    setSurfaceBalloon(material, spec);
    const shader = material.fragmentShader;

    setSurfaceBalloon(material, { ...spec, R: spec.R * 0.5 });

    // Same string identity — the radius slider's per-drag-tick guarantee.
    expect(material.fragmentShader).toBe(shader);
    expect(material.uniforms.uBalloonR.value).toBe(spec.R * 0.5);
    expect(material.defines.SURFACE_BALLOON).toBe(1);
  });

  it("survives a system swap: the define-comparison blocks preserve the current balloon flag", () => {
    const de = buildSurfaceDE(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const material = createSurfaceMaterial();
    setSurfaceSystem(
      material,
      de,
      de.maps.map((): Vec3 => [0, 0, 0]),
    );
    setSurfaceBalloon(material, specFor(de, 1.6));

    // A lens system forces a variant rebuild — the balloon must ride it.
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
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    expect(material.fragmentShader).toContain("balloonInvert");
    expect(material.fragmentShader).toContain("surfaceDECore");

    // And null clears it back to the byte-identical pre-balloon source.
    setSurfaceBalloon(material, null);
    expect(material.defines.SURFACE_BALLOON).toBe(0);
    expect(material.fragmentShader).not.toContain("uBalloon");
  });

  it("packs the echo tint's uniforms and the shell-gated base-albedo mix into every variant the balloon composes with", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 1);
      expect(resolved).toContain("uniform vec3 uBalloonTint;");
      expect(resolved).toContain("uniform float uBalloonTintStrength;");
      // Gated on shell, and on the BASE ALBEDO — before the linear-light
      // lit/specular product a few lines below reads it.
      expect(resolved).toContain(
        "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);",
      );
    }
  });

  it("gates an independent shell-only palette lookup on explicit non-inherit, using the exact renderer-neutral source coordinate before tint", () => {
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentResolvedFor(escape, lens, 1);
      const guard = "if (uBalloonPaletteEnabled > 0.5 && shell > 0.5) {";
      const radial = `float balloonU = clamp(
        length(cpos - uBalloonCenter) / uBalloonRho,
        0.0,
        1.0
      );`;
      const bucket =
        "float balloonIndex = min(floor(balloonU * 256.0), 255.0);";
      const lookup = `base = texture(
        uBalloonColorLUT,
        vec2((balloonIndex + 0.5) / 256.0, 0.5)
      ).rgb;`;
      const tint =
        "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);";

      expect(resolved).toContain("uniform sampler2D uBalloonColorLUT;");
      expect(resolved).toContain("uniform float uBalloonPaletteEnabled;");
      expect(resolved).toContain(guard);
      expect(resolved).toContain(radial);
      expect(resolved).toContain(bucket);
      expect(resolved).toContain(lookup);
      expect(resolved.indexOf(lookup)).toBeLessThan(resolved.indexOf(tint));
      // Exactly one palette read, and it lives inside the shell + enabled
      // guard. The ordinary source path above remains the inherit branch.
      expect(countOccurrences(resolved, "uBalloonColorLUT,")).toBe(1);
      expect(resolved.indexOf(guard)).toBeLessThan(resolved.indexOf(lookup));
    }
  });

  it("pays nothing for the echo tint while the balloon is off", () => {
    // uBalloonTint/uBalloonTintStrength both carry the uBalloon prefix the
    // byte-identity test above already nets, but pinning the tint's own
    // tokens independently means a future narrowing of that wider check
    // cannot silently stop covering this one.
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      const resolved = surfaceFragmentFor(escape, lens, 0);
      expect(resolved).not.toContain("uBalloonTint");
      expect(resolved).not.toContain("uBalloonTintStrength");
      expect(resolved).not.toContain("uBalloonColorLUT");
      expect(resolved).not.toContain("uBalloonPaletteEnabled");
      expect(resolved).not.toContain("balloonIndex");
      expect(resolved).not.toContain("* shell");
    }
  });

  it("surfaceDEBalloonHitInfo reports shell 1.0 on the inverted term and 0.0 on the fractal term/tie, right after colorPos", () => {
    // Palette support moved escape+balloon over the emission strip
    // threshold. Read the resolver-owned source directly so this exact
    // semantic pin keeps its indentation independent of emission policy.
    const resolved = surfaceFragmentResolvedFor(1, 0, 1);
    expect(resolved).toContain(
      "    vec3 p,\n    out vec3 colorPos,\n    out float shell,\n    out int firstChoice,",
    );
    expect(resolved).toContain(
      "    if (dS < dF) {\n      colorPos = q;\n      shell = 1.0;\n      return scale * surfaceDEFractal(q, firstChoice, trap, rings, sheets);\n    }\n    colorPos = p;\n    shell = 0.0;\n    return surfaceDEFractal(p, firstChoice, trap, rings, sheets);",
    );
  });

  it("packSurfaceBalloonTint writes the tint's three components and the strength onto a material's uniforms", () => {
    const material = createSurfaceMaterial();
    packSurfaceBalloonTint(material, [0.2, 0.4, 0.6], 0.75);
    const tint = material.uniforms.uBalloonTint.value as THREE.Vector3;
    expect([tint.x, tint.y, tint.z]).toEqual([0.2, 0.4, 0.6]);
    expect(material.uniforms.uBalloonTintStrength.value).toBe(0.75);
  });

  it("packSurfaceBalloonTint never touches the shader — a value-only path like the radius slider's", () => {
    const material = createSurfaceMaterial();
    setSurfaceBalloon(material, specFor(de3([map3()]), 1.6));
    const shader = material.fragmentShader;
    const version = material.version;

    packSurfaceBalloonTint(material, [1, 0, 0], 0.5);

    expect(material.fragmentShader).toBe(shader);
    expect(material.version).toBe(version);
  });

  it("packSurfaceBalloonPalette treats null as explicit inherit and swaps only palette uniforms", () => {
    const material = createSurfaceMaterial();
    const primary = material.uniforms.uColorLUT.value;
    const inherited = material.uniforms.uBalloonColorLUT.value;
    const texture = new DataTexture(new Uint8Array(4), 1, 1);
    const shader = material.fragmentShader;
    const version = material.version;

    packSurfaceBalloonPalette(material, texture);
    expect(material.uniforms.uBalloonColorLUT.value).toBe(texture);
    expect(material.uniforms.uBalloonPaletteEnabled.value).toBe(1);
    expect(material.uniforms.uColorLUT.value).toBe(primary);

    packSurfaceBalloonPalette(material, null);
    expect(material.uniforms.uBalloonPaletteEnabled.value).toBe(0);
    // Inherit disables the lookup rather than replacing the valid sampler.
    expect(material.uniforms.uBalloonColorLUT.value).toBe(texture);
    expect(material.uniforms.uBalloonColorLUT.value).not.toBe(inherited);
    expect(material.fragmentShader).toBe(shader);
    expect(material.version).toBe(version);
  });
});

describe("SURFACE_GROUND_PLANE variant", () => {
  it("strips every ground-plane token from every variant while the flag is off — the byte-identity mechanism", () => {
    for (const [escape, lens, balloon] of [
      [0, 0, 0],
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [1, 0, 1],
    ] as const) {
      const withPlaneOff = surfaceFragmentFor(escape, lens, balloon, 0);
      expect(withPlaneOff).not.toContain("uGround");
      expect(withPlaneOff).not.toContain("shadeGroundPlane");
      expect(withPlaneOff).not.toContain("SURFACE_GROUND_PLANE");
      // The pentagrid floor is plane-arm text: its body, uniform and
      // dispatch branch resolve away with the plane.
      expect(withPlaneOff).not.toContain("uPentagridData");
      expect(withPlaneOff).not.toContain("floorPentagridAlbedo");
      // The plane arg omitted must resolve to the same explicit-0 source.
      expect(surfaceFragmentFor(escape, lens, balloon)).toBe(withPlaneOff);
    }
  });

  it("splices the pentagrid floor beside the checker under the same define — one body, one uniform, one dispatch", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 1);
    // The checker text stays inline, untouched; the pentagrid branch sits
    // BESIDE it, dispatching on the same uGroundPattern uniform.
    expect(resolved).toContain("if (uGroundPattern == 1) {");
    expect(resolved).toContain("floorAlbedo *= mix(0.035, 1.0, checker);");
    expect(resolved).toContain("} else if (uGroundPattern == 2) {");
    expect(resolved).toContain(
      "floorAlbedo = floorPentagridAlbedo(rel, uAcceptPixelEps * tp);",
    );
    // The 32-float wire declared exactly once.
    expect(
      countOccurrences(resolved, "uniform float uPentagridData[32];"),
    ).toBe(1);
    // The body's ONE definition — the finish room body may call it, never
    // re-define it.
    expect(
      countOccurrences(
        resolved,
        "vec3 floorPentagridAlbedo(vec2 rel, float px) {",
      ),
    ).toBe(1);
    // The emitted body is the module's own GLSL dialect emission, verbatim
    // in the RESOLVED source (the emitted program is comment-stripped —
    // the plane arm's size rule).
    expect(surfaceFragmentResolvedFor(0, 0, 0, 1)).toContain(
      pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL),
    );
  });

  it("composes the pentagrid reflection with the finish arm — the room body reads the same uniforms", () => {
    const resolved = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 1);
    // The room body's branch: the reflected floor samples the pentagrid
    // through the acceptance-epsilon parameter, only at pattern >= 1.5.
    expect(resolved).toContain(
      "floorBase = floorPentagridAlbedo(floorP.xz - uGroundBallC.xz, acceptEps * floorT);",
    );
    // Plane-off finish-on stays free of the branch: it resolves away with
    // the plane guard it sits inside.
    const noPlane = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 1);
    expect(noPlane).not.toContain("floorPentagridAlbedo");
  });

  it("compiles the floor arm with the flag on — comment-stripped whole-source, and far under the fold source's Mesa-cliff budget", () => {
    const resolved = surfaceFragmentFor(0, 0, 0, 1);
    expect(resolved).toContain("vec3 shadeGroundPlane(");
    expect(resolved).toContain("uniform float uGroundY;");
    // The driver-side SURFACE_FOLDS conditional survives the strip.
    expect(resolved).toContain("#if SURFACE_FOLDS");
    // Plane programs are comment-stripped whole-source — raw size is what
    // Mesa prices — so no comment marker of either style survives.
    expect(resolved).not.toContain("//");
    expect(resolved).not.toContain("/*");
    // The per-map POST-AFFINE stage added ~250 resolved bytes (one
    // un-post line per descent site + the two uniforms) — still half
    // the ~80KB Mesa cliff the margin guards.
    expect(resolved.length).toBeLessThan(41 * 1024);
  });

  it("composes under the lens and escape variants, both staying far under the Mesa-cliff budget", () => {
    const lensed = surfaceFragmentFor(0, 1, 0, 1);
    expect(lensed).toContain("surfaceDECore");
    expect(lensed).toContain("shadeGroundPlane");
    expect(lensed.length).toBeLessThan(40 * 1024);

    const escaped = surfaceFragmentFor(1, 0, 0, 1);
    expect(escaped).toContain("shadeGroundPlane");
  });

  it("refuses to compile into the balloon variant — no horizon inside the shell", () => {
    expect(() => surfaceFragmentFor(0, 0, 1, 1)).toThrow(RangeError);
  });

  it("setSurfaceGroundPlane packs the spec into uniforms and flips the define; null resets both to the inert byte-identical off state", () => {
    const material = createSurfaceMaterial();
    const block = resolveFloorPentagrid({ colorRule: "pair", grout: 2 });
    const spec: SurfaceGroundPlaneSpec = {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
      pattern: 2,
      tileScale: 0.64,
      emission: 1.4,
      pentagrid: block,
    };
    setSurfaceGroundPlane(material, spec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    const u = material.uniforms;
    expect(u.uGroundY.value).toBe(-1.2);
    expect(u.uGroundFadeStart.value).toBe(4);
    expect(u.uGroundFadeEnd.value).toBe(10);
    expect(u.uGroundBallR.value).toBe(1);
    const ballC = u.uGroundBallC.value as THREE.Vector3;
    expect([ballC.x, ballC.y, ballC.z]).toEqual([0, 0, 0]);
    const albedo = u.uGroundAlbedo.value as THREE.Vector3;
    expect([albedo.x, albedo.y, albedo.z]).toEqual([0.62, 0.62, 0.62]);
    expect(u.uGroundPattern.value).toBe(2);
    expect(u.uGroundTileScale.value).toBe(0.64);
    expect(u.uGroundEmission.value).toBe(1.4);
    // The pentagrid wire lands f32-packed from the resolved block at this
    // ball's scale, and the uniform's backing array is mutated IN PLACE
    // (Three binds uniform values by object identity).
    const data = u.uPentagridData.value as Float32Array;
    expect(data).toHaveLength(32);
    expect(Array.from(data)).toEqual(
      Array.from(
        packFloorPentagridUniforms(pentagridDerived(block, 1, 0.64), block),
      ),
    );
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    // A pattern-1 spec zeroes the wire — the branch never reads it.
    setSurfaceGroundPlane(material, { ...spec, pattern: 1 });
    expect(u.uGroundPattern.value).toBe(1);
    expect(Array.from(u.uPentagridData.value as Float32Array)).toEqual(
      Array.from(new Float32Array(32)),
    );

    setSurfaceGroundPlane(material, null);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(0);
    expect(u.uGroundY.value).toBe(0);
    expect(u.uGroundFadeStart.value).toBe(0);
    expect(u.uGroundFadeEnd.value).toBe(0);
    expect(u.uGroundBallR.value).toBe(1);
    expect([ballC.x, ballC.y, ballC.z]).toEqual([0, 0, 0]);
    expect([albedo.x, albedo.y, albedo.z]).toEqual([1, 1, 1]);
    expect(u.uGroundPattern.value).toBe(0);
    expect(u.uGroundTileScale.value).toBe(0.64);
    expect(u.uGroundEmission.value).toBe(0);
    expect(material.fragmentShader).not.toContain("uGround");
  });

  it("survives a system swap into the lens variant: the define-comparison block preserves the current ground-plane flag", () => {
    const material = createSurfaceMaterial();
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);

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
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    expect(material.fragmentShader).toContain("surfaceDECore");
    expect(material.fragmentShader).toContain("shadeGroundPlane");
  });

  it("yields seniority to the balloon: enabling the balloon drops the ground plane, and re-enabling the plane over the balloon throws", () => {
    const material = createSurfaceMaterial();
    const spec: SurfaceGroundPlaneSpec = {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    };
    setSurfaceGroundPlane(material, spec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);

    // The spec-building convention IS the SURFACE_BALLOON describe's
    // specFor helper, inlined: buildBalloon's margined rho, world-unit R.
    const de = de3([map3()]);
    const ball = balloonBall(de);
    const balloonSpec: SurfaceBalloonSpec = {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
    setSurfaceBalloon(material, balloonSpec);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(0);
    expect(material.fragmentShader).toContain("uBalloon");
    expect(material.fragmentShader).not.toContain("shadeGroundPlane");

    // The balloon is senior: the plane cannot compile back in over it.
    expect(() => setSurfaceGroundPlane(material, spec)).toThrow(RangeError);
  });
});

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

describe("SURFACE_SPHERE_INVERSION variant", () => {
  function siDE(authored: SphereInversionAuthored) {
    const r = resolveSphereInversion(authored);
    if (!r.ok) throw new Error(r.reasons.join("; "));
    return buildSphereInversionDE(r.construction);
  }

  function siSource(plane = 0, finish = 0, lighting = 0): string {
    return surfaceFragmentFor(
      0,
      0,
      0,
      plane,
      0,
      finish,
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
      lighting,
      1,
    );
  }

  function siColors(depth: number): Vec3[] {
    return Array.from(
      { length: sphereInversionGenerationSlots(depth) },
      (_, g) => [g / 40, 0.5, 1 - g / 40] as Vec3,
    );
  }

  function siBlock(material: THREE.ShaderMaterial) {
    return material.uniformsGroups.find(
      (g) => (g as { name?: string }).name === "SurfaceSphereInv3",
    );
  }

  /** Both dialects reduced to one token stream: comments, declaration
   * types, WGSL's let/var/fn/-> and u-suffixes, integer casts and the
   * accessor spellings removed, WGSL select() spelled as GLSL's ternary. */
  function siTokens(src: string): string[] {
    let t = src.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    t = t.replace(/\bfn\s+/g, "");
    t = t.replace(/\)\s*->\s*\w+\s*\{/g, ") {");
    t = t.replace(/:\s*array<[^>]*>/g, "");
    t = t.replace(/(\w)\s*:\s*(?:vec3f|f32|i32|u32|bool|SiResult)\b/g, "$1");
    t = t.replace(/\b(?:let|var)\s+/g, "");
    t = t
      .replace(/\bparams\.siCounts\b/g, "uSiCounts")
      .replace(/\bparams\.siRadii\b/g, "uSiRadii")
      .replace(/\bparams\.siFlags\.x\b/g, "uSiUnit")
      .replace(/\bsiTable\b/g, "uSiTable");
    t = t.replace(/\b(\d+)u\b/g, "$1");
    t = t.replace(
      /\bselect\(([^,()]+), ([^,()]+), ([^()]+)\)/g,
      "($3 ? $2 : $1)",
    );
    t = t.replace(
      /\b(?:float|int|bool|vec3|SiResult)\s+(\w+)\s*\[\s*\d+\s*\]/g,
      "$1",
    );
    t = t.replace(/\b(?:float|int|bool|vec3|SiResult)\s+(?=\w)/g, "");
    t = t.replace(/\b(?:i32|u32|int)\(([\w.]+)\)/g, "$1");
    return (
      t.match(
        /[A-Za-z_]\w*|\d+(?:\.\d*)?(?:e[+-]?\d+)?|[<>=!]=|&&|\|\||\+\+|--|\S/g,
      ) ?? []
    );
  }

  const legacyPairings = [
    [0, 0, 0, 0, 0],
    [0, 1, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, 1, 0],
    [1, 0, 0, 0, 0],
    [1, 0, 1, 0, 0],
    [1, 0, 0, 1, 0],
    [0, 0, 0, 0, 1],
    [0, 0, 1, 0, 1],
    [0, 0, 0, 1, 1],
    [0, 1, 1, 0, 0],
    [0, 1, 0, 1, 0],
  ] as const;

  it("adds no byte to any pre-existing 3D pairing while the flag is off", () => {
    for (const finish of [0, 1]) {
      for (const [escape, lens, balloon, plane, bulb] of legacyPairings) {
        const omitted = surfaceFragmentResolvedFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
        );
        const explicit = surfaceFragmentResolvedFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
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
        );
        expect(explicit).toBe(omitted);
        for (const token of [
          "siEstimate",
          "uSiTable",
          "uSiColor",
          "SurfaceSphereInv3",
          "SURFACE_SPHERE_INVERSION",
        ]) {
          expect(omitted).not.toContain(token);
        }
      }
    }
  });

  it("replaces the descent bodies wholesale, leaving no unresolved variant conditional", () => {
    const source = siSource();
    expect(countOccurrences(source, "float surfaceDE(")).toBe(3);
    expect(source).toContain("layout(std140) uniform SurfaceSphereInv3 {");
    expect(source).toContain(
      `vec4 uSiTable[${SURFACE_SPHERE_INVERSION_TABLE_ENTRIES}];`,
    );
    expect(source).toContain(
      `vec4 uSiColor[${SURFACE_SPHERE_INVERSION_COLOR_SLOTS}];`,
    );
    expect(source).toContain(
      "base = uSiColor[clamp(firstChoice, 0, uSiCounts.z + 2)].rgb;",
    );
    expect(source).not.toContain("uMapColor[clamp(firstChoice");
    expect(source).not.toContain("fcQ");
    expect(source).not.toContain("surfaceDECore");
    expect(source).not.toContain("bulbPow8");
    expect(source).not.toContain("uEscParams");
    for (const arm of [
      "#if SURFACE_SPHERE_INVERSION",
      "#if SURFACE_ESCAPE",
      "#if SURFACE_BULB",
      "#if SURFACE_FOLD_LENS",
    ]) {
      expect(source).not.toContain(arm);
    }
    expect(countOccurrences(source, "float inversionDistanceLowerBound(")).toBe(
      1,
    );
  });

  it("is the WGSL core's estimator statement for statement, the dialects normalized", () => {
    const wgsl = sphereInversionWgslSource(3);
    const wgslBody = wgsl.slice(wgsl.indexOf("fn siCenter("));
    const glsl = siSource();
    const glslBody = glsl.slice(
      glsl.indexOf("vec3 siCenter(int i)"),
      glsl.indexOf("float surfaceDE(vec3 p, float cutoff)"),
    );
    const w = siTokens(wgslBody);
    const g = siTokens(glslBody);
    // The comparison is not vacuous: it spans every helper and both scans.
    expect(w.length).toBeGreaterThan(1200);
    for (const name of [
      "siCenter",
      "siMember",
      "siEstimate",
      "siGeneration",
      "siSeedMember",
      "inversionDistanceLowerBound",
    ]) {
      expect(g).toContain(name);
    }
    expect(g).toEqual(w);
  });

  it("carries the WGSL hit-info's attribution: generation slot, trap over D + 2, fold ring, seed member", () => {
    const source = siSource();
    expect(source).toContain("firstChoice = generation;");
    expect(source).toContain(
      "trap = clamp(float(generation) / float(uSiCounts.z + 2), 0.0, 1.0);",
    );
    expect(source).toContain("rings = clamp(res.ring, 0.0, 1.0);");
    expect(source).toContain(
      "sheets = member < 0 ? 0.0 : float(member + 1) / float(uSiCounts.y + 1);",
    );
  });

  it("keeps the arm unstripped and every pairing with the floor, finish and lighting under the Mesa cliff", () => {
    for (const finish of [0, 1]) {
      const resolved = surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        finish,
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
      );
      expect(resolved.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      expect(siSource(0, finish)).toBe(resolved);
    }
    for (const plane of [0, 1]) {
      for (const finish of [0, 1]) {
        for (const lighting of [0, 1]) {
          const emitted = siSource(plane, finish, lighting);
          expect(emitted.length).toBeLessThan(80 * 1024);
          if (plane) expect(emitted).toContain("shadeGroundPlane");
          if (finish) expect(emitted).toContain("finishShade(");
          if (lighting) expect(emitted).toContain("cinematicSurface");
        }
      }
    }
  });

  it("refuses to compile with every arm it replaces or cannot wrap", () => {
    const base = [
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
    ] as Parameters<typeof surfaceFragmentFor>;
    const withArg = (i: number, v: unknown) => {
      const args = [...base] as unknown[];
      args[i] = v;
      return args as Parameters<typeof surfaceFragmentFor>;
    };
    const sphere = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.3 },
          combine: "union" as const,
        },
      ],
    };
    for (const args of [
      withArg(0, 1),
      withArg(1, 1),
      withArg(2, 1),
      withArg(4, 1),
      withArg(6, 1),
      withArg(8, sphere),
      withArg(9, [sphere]),
      withArg(12, 1),
      withArg(13, 1),
      withArg(14, resolveTiling({ group: "a3" })!),
      withArg(15, 1),
    ]) {
      expect(() => surfaceFragmentResolvedFor(...args)).toThrow(
        /SURFACE_SPHERE_INVERSION cannot compile with/,
      );
    }
  });

  it("measures its resolved and emitted source against the strip threshold", () => {
    // `surface-material.ts`'s measure-before-adding rule, made executable
    // for this arm: the STRIP decision is on the RESOLVED source against
    // SURFACE_GLSL_STRIP_BYTES, and the ~80 KB Mesa link cliff is on what
    // is actually EMITTED. Both numbers are the ones the family's GLSL-arm
    // record carries, so a paragraph added to the arm moves a figure here
    // before it can surprise a driver.
    const resolved = (plane: number, finish: number, lighting: number) =>
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        plane,
        0,
        finish,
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
        lighting,
        1,
      );
    const emitted = (plane: number, finish: number, lighting: number) =>
      surfaceFragmentFor(
        0,
        0,
        0,
        plane,
        0,
        finish,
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
        lighting,
        1,
      );
    // Plain: under the threshold, so it reaches the driver unstripped.
    expect(resolved(0, 0, 0).length).toBe(42561);
    expect(emitted(0, 0, 0).length).toBe(42561);
    expect(resolved(0, 0, 0).length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    // Plane + finish + lighting crosses the threshold and strips. The
    // plane leg re-recorded for the pentagrid floor: its body (~6KB
    // resolved) splices beside the checker under the same define, the
    // finish leg's acceptEps parameter rides every finish-on program, and
    // the cinematic floor's own pentagrid dispatch rides the lighting leg.
    // The lighting leg re-recorded for the smooth-lights transport: its
    // hit and floor splices now carry the tracer's own ambient occlusion
    // and fog (+1,523 resolved, +704 emitted).
    expect(resolved(1, 1, 1).length).toBe(68798);
    expect(emitted(1, 1, 1).length).toBe(28767);
    expect(emitted(1, 1, 1).length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
  });

  it("sizes its block to every 3D registry construction at the deepest legal depth, and to no 4D one", () => {
    let fitted = 0;
    for (const [id, arrangement] of Object.entries(
      SPHERE_INVERSION_ARRANGEMENTS,
    )) {
      if (arrangement.dim !== 3) continue;
      if (id === "icosidodec30") continue; // past the ceiling, below
      for (const kind of SPHERE_INVERSION_SEED_KINDS) {
        const de = siDE({
          arrangement: id,
          seed: { kind },
          depth: SPHERE_INVERSION_MAX_DEPTH,
        });
        expect(sphereInversionFitsFragmentArm(de)).toBe(true);
        const gpu = packSphereInversionGpuTables(de);
        expect(gpu.data.length).toBeLessThanOrEqual(
          SURFACE_SPHERE_INVERSION_TABLE_ENTRIES * 4,
        );
        expect(sphereInversionGenerationSlots(de.depth)).toBeLessThanOrEqual(
          SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
        );
        fitted++;
      }
    }
    expect(fitted).toBe(18);
    // The one 3D registry arrangement past the ceiling routes to compute, so
    // the arm never has to hold it.
    expect(
      sphereInversionFitsFragmentArm(
        siDE({ arrangement: "icosidodec30", seed: { kind: "ball" } }),
      ),
    ).toBe(false);
    // rhombicuboct24 cut shell is the largest construction the arm holds
    // (651 table vec4), inside caps that are now the guaranteed block's ceiling rather
    // than the registry's largest: 931 + 35 vec4 = 15,456 B against 16,384.
    expect(SURFACE_SPHERE_INVERSION_TABLE_ENTRIES).toBe(931);
    expect(SURFACE_SPHERE_INVERSION_COLOR_SLOTS).toBe(35);
    expect(
      (SURFACE_SPHERE_INVERSION_TABLE_ENTRIES +
        SURFACE_SPHERE_INVERSION_COLOR_SLOTS) *
        16,
    ).toBeLessThanOrEqual(16384);
    const vault = resolveSphereInversion({
      arrangement: "cell600",
      seed: { kind: "cutShell", size: 0.9, thickness: 0.04 },
      depth: 5,
    });
    if (!vault.ok) throw new Error(vault.reasons.join("; "));
    expect(
      sphereInversionFitsFragmentArm(
        buildSphereInversionDE4(vault.construction),
      ),
    ).toBe(false);
  });

  it("setSphereInversionSystem packs the WGSL table wire unchanged and the header the WGSL params carry", () => {
    const material = createSurfaceMaterial();
    const de = siDE({
      arrangement: "ico12",
      seed: { kind: "cutShell" },
      depth: 5,
    });
    const colors = siColors(5);
    setSphereInversionSystem(material, de, colors);

    expect(material.defines.SURFACE_SPHERE_INVERSION).toBe(1);
    expect(material.defines.SURFACE_ESCAPE).toBe(0);
    expect(material.defines.SURFACE_BULB).toBe(0);
    expect(material.defines.SURFACE_FOLDS).toBe(0);
    expect(material.fragmentShader).toContain("siEstimate");
    const group = siBlock(material);
    expect(group).toBeDefined();
    const gpu = packSphereInversionGpuTables(de);
    const table = group!.uniforms[0] as THREE.Uniform<Float32Array>;
    const colorLane = group!.uniforms[1] as THREE.Uniform<Float32Array>;
    expect(Array.from(table.value.slice(0, gpu.data.length))).toEqual(
      Array.from(gpu.data),
    );
    expect(table.value.slice(gpu.data.length).every((v) => v === 0)).toBe(true);
    expect(Array.from(colorLane.value.slice(0, 8))).toEqual(
      Array.from(new Float32Array([...colors[0], 1, ...colors[1], 1])),
    );
    const u = material.uniforms;
    expect(u.uSiCounts.value).toEqual([12, 3, 5, 14]);
    const radii = u.uSiRadii.value as THREE.Vector4;
    expect(radii.toArray()).toEqual([
      gpu.uniformRadius,
      gpu.uniformRadius * gpu.uniformRadius,
      SPHERE_INVERSION_GPU_POLE_FLOOR ** 2,
      SPHERE_INVERSION_GPU_SLACK,
    ]);
    expect(u.uSiUnit.value).toBe(1);
    expect(u.uBoundingRadius.value).toBe(de.boundingRadius);
    expect(u.uVisibleRadius.value).toBe(de.boundingRadius);
    expect(u.uStepScale.value).toBe(1);
    expect(u.uMapCount.value).toBe(1);
  });

  it("the wire on the material reproduces the CPU oracle through the kernel's f32 twin", () => {
    for (const authored of [
      { arrangement: "oct6", seed: { size: 0.28 }, depth: 8 },
      { arrangement: "cube8", seed: { kind: "shell" }, depth: 7 },
      { arrangement: "ico12", seed: { kind: "cutShell" }, depth: 5 },
    ]) {
      const material = createSurfaceMaterial();
      const de = siDE(authored);
      setSphereInversionSystem(material, de, siColors(de.depth));
      const u = material.uniforms;
      const [n, s, depth, stride] = u.uSiCounts.value as number[];
      const table = (
        siBlock(material)!.uniforms[0] as THREE.Uniform<Float32Array>
      ).value;
      const onMaterial: SphereInversionGpuTables = {
        dim: 3,
        data: table.slice(0, (n + s + n * stride) * 4),
        generatorCount: n,
        seedCount: s,
        depth,
        termStride: stride,
        uniformUnit: u.uSiUnit.value === 1,
        uniformRadius: (u.uSiRadii.value as THREE.Vector4).x,
        boundingRadius: u.uBoundingRadius.value as number,
      };
      const rng = mulberry32(0x51ab);
      let positive = 0;
      for (let i = 0; i < 400; i++) {
        const q: Vec3 = [
          (2 * rng() - 1) * de.boundingRadius,
          (2 * rng() - 1) * de.boundingRadius,
          (2 * rng() - 1) * de.boundingRadius,
        ];
        const cpu = estimateSphereInversionDistance(de, q);
        const hit = sphereInversionHitInfo(de, q);
        const twin = sphereInversionF32(onMaterial, q);
        expect(Math.abs(twin.d - cpu)).toBeLessThanOrEqual(
          4 * SPHERE_INVERSION_GPU_SLACK,
        );
        if (cpu > 0) {
          positive++;
          expect(twin.d).toBeLessThanOrEqual(cpu);
        }
        expect([twin.generation, twin.seedMember]).toEqual([
          hit.depth,
          hit.seedMember,
        ]);
      }
      expect(positive).toBeGreaterThan(200);
    }
  });

  it("clamps the hit floor to the slack over the bounding radius, the WGSL packer's clamp", () => {
    expect(sphereInversionHitFloor(1e-5, 1.7)).toBe(1e-5);
    expect(sphereInversionHitFloor(1e-7, 1.7)).toBe(
      SPHERE_INVERSION_GPU_SLACK / 1.7,
    );
    expect(1.7 * sphereInversionHitFloor(1e-7, 1.7)).toBeCloseTo(
      SPHERE_INVERSION_GPU_SLACK,
      15,
    );
  });

  it("refuses 4D tables and a colour count that is not one per generation", () => {
    const material = createSurfaceMaterial();
    const de = siDE({ arrangement: "oct6", depth: 4 });
    expect(() => setSphereInversionSystem(material, de, siColors(3))).toThrow(
      RangeError,
    );
    const vault = resolveSphereInversion({ arrangement: "cross8", depth: 3 });
    if (!vault.ok) throw new Error(vault.reasons.join("; "));
    expect(() =>
      setSphereInversionSystem(
        material,
        buildSphereInversionDE4(vault.construction),
        siColors(3),
      ),
    ).toThrow(RangeError);
  });

  it("keeps the arm through floor, balloon-off and lighting rebuilds, and preserves an authored finish", () => {
    const material = createSurfaceMaterial();
    material.defines.SURFACE_FINISH = 1;
    const de = siDE({ arrangement: "oct6", depth: 4 });
    setSphereInversionSystem(material, de, siColors(4));
    expect(material.fragmentShader).toContain("finishShade(");
    setSurfaceGroundPlane(material, {
      y: -1.5,
      fadeStart: 3,
      fadeEnd: 9,
      ballCenter: [0, 0, 0],
      ballRadius: de.boundingRadius,
      albedo: [0.4, 0.5, 0.6],
      pattern: 1,
      tileScale: 0.64,
      emission: 0,
    });
    expect(material.fragmentShader).toContain("siEstimate");
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    setSurfaceBalloon(material, null);
    setSurfaceGroundPlane(material, null);
    expect(material.fragmentShader).toContain("siEstimate");
    expect(material.fragmentShader).not.toContain("shadeGroundPlane");
  });

  it("drops a balloon it cannot compose with", () => {
    const material = createSurfaceMaterial();
    setSurfaceSystem(material, de3([map3()]), [black]);
    setSurfaceBalloon(material, { center: [0, 0, 0], R: 1, rho: 1, far: 2 });
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    setSphereInversionSystem(
      material,
      siDE({ arrangement: "oct6" }),
      siColors(8),
    );
    expect(material.defines.SURFACE_BALLOON).toBe(0);
    expect(material.fragmentShader).toContain("siEstimate");
  });

  it("hands the descent bodies back and detaches its block when another system installs over it", () => {
    const material = createSurfaceMaterial();
    const de = siDE({ arrangement: "cube8", depth: 3 });
    setSphereInversionSystem(material, de, siColors(3));
    expect(siBlock(material)).toBeDefined();

    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_SPHERE_INVERSION).toBeUndefined();
    expect(siBlock(material)).toBeUndefined();
    expect(material.fragmentShader).not.toContain("siEstimate");

    setSphereInversionSystem(material, de, siColors(3));
    setBulbSystem(
      material,
      buildBulbDE([
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ]),
      black,
    );
    expect(material.defines.SURFACE_SPHERE_INVERSION).toBeUndefined();
    expect(siBlock(material)).toBeUndefined();
    expect(material.fragmentShader).toContain("bulbPow8");
  });
});

describe("surface trace alpha statuses", () => {
  it("keeps miss, exhausted, and covered distinct without changing RGB", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0);
    const terminal = shader.slice(shader.indexOf("if (!hit)"));
    expect(terminal).toContain("if (t > tFar) {");
    expect(terminal).toContain("outColor = vec4(background, 0.0);");
    expect(terminal).toContain("outColor = vec4(background, 0.5);");
    expect(shader).toContain("outColor = vec4(col, 1.0);");
  });

  it("keeps exhausted distinct when a sphere-exit miss can become a plane", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 0);
    expect(shader).toMatch(
      /shadeGroundPlane\(\s*ro,\s*rd,\s*background,\s*planeCovMiss,\s*planeLayerCoverageMiss,\s*planeLayerFogMiss,\s*planeLayerDepthMiss\s*\)/,
    );
    expect(shader).toContain("outColor = vec4(background, 0.5);");
  });

  it("emits coverage, fog, backdrop weight, and signed CoC without repurposing status alpha", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 0);
    const focus = createSurfaceMaterial().uniforms.uFocusPlane.value;
    expect(focus.toArray()).toEqual([0, 0, -1, 1]);
    expect(shader).toContain("layout(location = 0) out vec4 outColor;");
    expect(shader).toContain("layout(location = 1) out vec4 outTraceLayer;");
    expect(shader).toContain(
      [
        "float beta = 1.0 - coverage +",
        "      coverage * fog * (1.0 - uFogTintStrength);",
        "    float coc = coverage > 0.0",
        "      ? clamp(",
        "          (cameraDepth - uFocusPlane.w) / max(uVisibleRadius, 1.0e-6),",
        "          -1.0,",
        "          1.0",
        "        )",
        "      : 1.0;",
        "    float cocCode = (128.0 + 127.0 * coc) / 255.0;",
        "    return vec4(coverage, fog, beta, cocCode);",
      ].join("\n"),
    );
    expect(shader).toContain("layerCoverage = 0.0;");
    expect(shader).toContain("layerFog = 0.0;");
    expect(shader).toContain("layerDepth = 0.0;");
    expect(shader).toContain("cov = 1.0;\n    layerCoverage = fade;");
    expect(shader).toContain("layerDepth = dot(hp - ro, uFocusPlane.xyz);");
    expect(shader).toContain("layerFog = clamp(fog, 0.0, 1.0);");
    expect(shader).toMatch(
      /outTraceLayer = traceLayer\(\s*planeLayerCoverageMiss,\s*planeLayerFogMiss,\s*planeLayerDepthMiss\s*\);/,
    );
    expect(shader).toContain("outTraceLayer = traceLayer(0.0, 0.0, 0.0);");
    expect(shader).toMatch(
      /outTraceLayer = traceLayer\(\s*1\.0,\s*clamp\(fog, 0\.0, 1\.0\),\s*dot\(pos - ro, uFocusPlane\.xyz\)\s*\);/,
    );
    for (const [name, source] of [
      ["plain", surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0)],
      ["balloon", surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 0, 0)],
      ["ground", shader],
    ] as const) {
      expect(countOccurrences(source, "outTraceLayer ="), name).toBe(
        countOccurrences(source, "outColor ="),
      );
    }
  });
});

describe("the present blit strips trace-status alpha", () => {
  // The tracers write terminal status into alpha, a private
  // side-channel of the trace targets. three r163+ creates the canvas
  // WebGL context alpha:true regardless of the renderer's `alpha` param,
  // so a coverage-0 pixel that reaches the canvas makes the
  // premultiplied compositor ADD the page background to the pane —
  // measured as exactly +#0f1018 on every miss pixel of a WebGL surface
  // settle, the whole of the two 4D arms' IoU 0.24/0.35 divergence. The
  // blit is every surface present's last hop (settle, preview, compute
  // DataTexture, capture's present-then-toBlob), so alpha must die here.
  it("forces alpha to 1 so trace status never reaches the always-alpha:true canvas", () => {
    const material = createSurfaceBlitMaterial(new Texture());
    expect(material.fragmentShader).toContain(
      "outColor = vec4(centerRgb, 1.0);",
    );
    expect(material.fragmentShader).toContain(
      "blitEncodeLight(sum / max(sumWeight, 1.0e-6))",
    );
    expect(material.fragmentShader).toContain("outColor = vec4(liveBg, 1.0);");
    expect(material.fragmentShader).not.toContain(
      "outColor = texture(uSrc, vUv);",
    );
  });

  it("supports image color sources without moving the default gradient/copy path", () => {
    const fallback = new Texture();
    const material = createSurfaceBlitMaterial(fallback);
    const u = material.uniforms;
    expect(u.uTraceBgImage.value).toBe(fallback);
    expect(u.uLiveBgImage.value).toBe(fallback);
    expect(u.uTraceBgKind.value).toBe(0);
    expect(u.uLiveBgKind.value).toBe(0);
    expect(u.uComposite.value).toBe(0);
    expect(material.fragmentShader).toContain(
      "uniform sampler2D uTraceBgImage;",
    );
    expect(material.fragmentShader).toContain(
      "uniform sampler2D uLiveBgImage;",
    );
    expect(material.fragmentShader).toContain(
      "if (kind == 1) {\n      return texture(image, p).rgb;",
    );
    expect(material.fragmentShader).toContain(
      "rgb += layer.b * (liveBg - traceBg);",
    );
  });

  it("keeps DoF runtime-bounded, recomposes each tap, and supports packed capture metadata", () => {
    const material = createSurfaceBlitMaterial(new Texture());
    const shader = material.fragmentShader;
    expect(material.uniforms.uDepthOfField.value).toBe(0);
    expect(material.uniforms.uDofMetadataInSourceAlpha.value).toBe(0);
    expect(shader).toContain("if (uDepthOfField == 0) {");
    expect(shader).toContain("const vec2 DOF_TAPS[8] = vec2[8](");
    expect(shader).toContain("for (int i = 0; i < 8; i++) {");
    expect(shader).toContain(
      "vec3 tapRgb = blitCompositeSample(tapUv, tapSource, tapLayer);",
    );
    expect(shader).toContain("uLiveBgScale,\n        p");
    expect(shader).toContain("uTraceBgScale,\n        p");
    expect(shader).toContain("if (uDofMetadataInSourceAlpha == 1) {");
    expect(shader).toContain("source.a = texelFetch(uSrc, sourcePixel, 0).a;");
    expect(shader).toContain(
      "vec4 nearestLayer = texelFetch(uLayer, layerPixel, 0);",
    );
    expect(shader).toContain("encoded = source.a;");
    expect(shader).toContain(
      "coverage = encoded < (254.5 / 255.0) ? 1.0 : 0.0;",
    );
    expect(shader).toContain("encoded = layer.a;");
    expect(shader).toContain("coverage = layer.r;");
    expect(shader).toContain(
      "float depthWeight = 1.0 - coveredCenter * farther;",
    );
    expect(shader).toContain("sum += blitDecodeLight(tapRgb) * weight;");
    expect(shader).toContain("blitEncodeLight(sum / max(sumWeight, 1.0e-6))");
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
    // SURFACE_SHADE_DE_WIDTH is 1, so the shipped source carries a FIFTH
    // copy: foldDescentGlsl instantiated as surfaceDEProbe. That one goes
    // out through stripGlslComments, which trims every line, so the shared
    // dedent above cannot line it up with the others — comparing per-line
    // TRIMMED text is what is left, and it still catches any token drift.
    const trimmed = (block: string): string =>
      block
        .split("\n")
        .map((line) => line.trim())
        .join("\n");
    const copies = boxBranchDecodes(
      buildSurfaceFragment(SURFACE_SHADE_DE_WIDTH),
    ).map(trimmed);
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

describe("the balloon's empty-space-grid gate", () => {
  it("keeps the out-of-box refusal inside the balloon arm, so every other variant's source is untouched", () => {
    // The guard exists because a balloon ray marches from the camera to
    // the far cap and leaves the grid cube, where an edge-clamped read
    // returns a border cell's fractal-only floor. Non-balloon marches are
    // confined to the traced sphere inside the cube and never meet it —
    // so the text lives in a resolver-owned SURFACE_BALLOON arm and the
    // shipped fold/affine/escape programs are byte-identical to their
    // pre-gate selves.
    for (const [escape, lens] of [
      [0, 0],
      [0, 1],
      [1, 0],
    ] as const) {
      expect(surfaceFragmentFor(escape, lens, 0)).not.toContain("gridUv");
    }
    expect(surfaceFragmentFor(0, 0, 1)).toContain("gridUv");
  });

  it("refuses the skip outside the cube rather than clamping to a border cell's floor", () => {
    // The texture coordinate is p * uGridInvSpan + 0.5, so [0,1]^3 IS the
    // cube: outside it the loop breaks and the sample pays the analytic
    // union DE instead of stepping by a floor that bounds only the
    // fractal.
    const balloon = surfaceFragmentFor(0, 0, 1);
    expect(balloon).toContain("any(lessThan(gridUv, vec3(0.0)))");
    expect(balloon).toContain("any(greaterThan(gridUv, vec3(1.0)))");
    // Still one grid fetch per skip iteration, gated ahead of it.
    expect(countOccurrences(balloon, "texture(uGridTex")).toBe(1);
  });

  it("setSurfaceGridEnabled flips the march's reads without disturbing the installed grid", () => {
    // The radius slider's path: the predicate is re-answered per frame
    // while the cube, its floors and its span stay exactly as built.
    const material = createSurfaceMaterial();
    const texture = new Data3DTexture(new Float32Array(8), 2, 2, 2);
    setSurfaceGrid(material, texture, 4);
    expect(material.uniforms.uGridEnabled.value).toBe(1);

    setSurfaceGridEnabled(material, false);
    expect(material.uniforms.uGridEnabled.value).toBe(0);
    expect(material.uniforms.uGridTex.value).toBe(texture);
    expect(material.uniforms.uGridInvSpan.value).toBe(1 / 8);

    setSurfaceGridEnabled(material, true);
    expect(material.uniforms.uGridEnabled.value).toBe(1);
    expect(material.uniforms.uGridTex.value).toBe(texture);
    expect(material.uniforms.uGridInvSpan.value).toBe(1 / 8);
  });
});

describe("SURFACE_FINISH variant", () => {
  /** Every legal variant pairing — the twelve the strip-rule test above
   * enumerates — as (escape, lens, balloon, plane, bulb) tuples, so the
   * finish arm is checked against ALL of them rather than a sample. */
  const pairings: [string, [number, number, number, number, number]][] = [
    ["affine", [0, 0, 0, 0, 0]],
    ["fold lens", [0, 1, 0, 0, 0]],
    ["balloon", [0, 0, 1, 0, 0]],
    ["ground plane", [0, 0, 0, 1, 0]],
    ["lens + balloon", [0, 1, 1, 0, 0]],
    ["lens + plane", [0, 1, 0, 1, 0]],
    ["escape", [1, 0, 0, 0, 0]],
    ["escape + balloon", [1, 0, 1, 0, 0]],
    ["escape + plane", [1, 0, 0, 1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    ["bulb + balloon", [0, 0, 1, 0, 1]],
    ["bulb + plane", [0, 0, 0, 1, 1]],
  ];

  const fetchLine =
    "vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);";

  /** A finish with every field away from classic and every field a
   * different number, so a lane landing one component off is visible. */
  const authored = resolveSurfaceFinish({
    specular: 0.9,
    shininess: 64,
    metalness: 0.3,
    reflect: 0.5,
    transmit: 0.2,
  });
  const finishMaterials = (
    finishes: readonly (typeof authored)[],
  ): SurfaceMaterialSlots => ({
    slots: finishes.map((finish) => ({
      finish,
      pattern: CLASSIC_SURFACE_MATERIAL.pattern,
    })),
    finish: true,
    pattern: false,
    optics: false,
  });
  const calibration = {
    ringsLow: 0.1,
    ringsInvSpan: 2,
    sheetsLow: 0.2,
    sheetsInvSpan: 3,
  };
  const patterned = resolveSurfaceMaterial(undefined, {
    kind: "wood",
    axis: "z",
    scale: 4,
    strength: 0.75,
  });
  const patternMaterials = (finish = false): SurfaceMaterialSlots => ({
    slots: [finish ? { ...patterned, finish: authored } : patterned],
    finish,
    pattern: true,
    patternCalibration: calibration,
    optics: false,
  });

  it("strips every finish token from every variant while the flag is off — the byte-identity mechanism", () => {
    // With finish 0 the resolved source must be byte-identical to the
    // pre-finish build: every added line lives in a resolver-owned
    // SURFACE_FINISH arm, so no finishShade/uMapFinish token may survive,
    // and the omitted argument must mean exactly the explicit 0.
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const explicit = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
      );
      expect(explicit, name).not.toContain("finishShade");
      expect(explicit, name).not.toContain("uMapFinish");
      expect(explicit, name).not.toContain("SURFACE_FINISH");
      expect(
        surfaceFragmentResolvedFor(escape, lens, balloon, plane, bulb),
        name,
      ).toBe(explicit);
      expect(surfaceFragmentFor(escape, lens, balloon, plane, bulb), name).toBe(
        surfaceFragmentFor(escape, lens, balloon, plane, bulb, 0),
      );
    }
  });

  it("compiles exactly one finishShade and the per-map fetch into EVERY variant with the flag on — the forward arms included, with no refusal of its own", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
      );
      // The arrays are declared in the SHARED uniform section, so the
      // escape and bulb arms — which replace the descent bodies
      // wholesale — read them exactly as the descents do.
      expect(resolved, name).toContain("uniform vec4 uMapFinishA[MAX_MAPS];");
      expect(resolved, name).toContain("uniform vec4 uMapFinishB[MAX_MAPS];");
      expect(
        countOccurrences(
          resolved,
          "vec3 finishShade(vec3 base, vec3 pos, vec3 n, vec3 rd, float shadow, float ao, vec3 bg, vec4 fa, vec4 fb, float acceptEps) {",
        ),
        name,
      ).toBe(1);
      expect(resolved, name).toContain(
        "int fSlot = clamp(firstChoice, 0, uMapCount - 1);",
      );
      expect(countOccurrences(resolved, fetchLine), name).toBe(1);
      // The JS-resolved directive is gone; only SURFACE_FOLDS may remain.
      expect(resolved, name).not.toContain("#if SURFACE_FINISH");
      // The #else branch — today's fixed formula — was resolved away: its
      // literal highlight is the one line no other arm shares.
      expect(resolved, name).not.toContain("32.0) * 0.4;");
      expect(resolved, name).not.toContain(
        "vec3 col = pow(linBase * lit + vec3(specular * shadow), vec3(1.0 / 2.2));",
      );
    }
    // The two existing refusals hold with the finish on; the finish adds
    // none.
    expect(() => surfaceFragmentFor(0, 0, 1, 1, 0, 1)).toThrow(RangeError);
    expect(() => surfaceFragmentFor(1, 0, 0, 0, 1, 1)).toThrow(RangeError);
  });

  it("leaves the fixed formula in place with the flag off, so the unfinished program is today's program", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
      );
      expect(resolved, name).toContain(
        "float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
    }
  });

  it("keeps escape+balloon safely over the strip threshold in both finish states", () => {
    // The palette source intentionally pushed the already-tight finish-off
    // pairing over the threshold too. Both states therefore emit the same
    // compact token stream policy; semantic assertions use the resolved
    // source elsewhere in this suite when whitespace matters.
    for (const finish of [0, 1]) {
      const resolved = surfaceFragmentResolvedFor(1, 0, 1, 0, 0, finish);
      expect(resolved.length).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
      const emitted = surfaceFragmentFor(1, 0, 1, 0, 0, finish);
      expect(emitted).not.toContain("//");
      expect(emitted).not.toContain("/*");
      expect(emitted.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES / 4);
    }
  });

  it("keeps the two shipped forward arms under the strip threshold with the finish on, so a finished escape or bulb session still reads as source in a driver log", () => {
    // The same readability property the flag-off test above gates, one
    // arm over: measured 57878 B (escape) and 41390 B (bulb) at landing.
    expect(surfaceFragmentResolvedFor(1, 0, 0, 0, 0, 1).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
    expect(surfaceFragmentResolvedFor(0, 0, 0, 0, 1, 1).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
  });

  it("defaults every finish slot to the CLASSIC lanes, never zero, so a stray enabled read renders the fixed highlight rather than matte black", () => {
    const material = createSurfaceMaterial();
    expect(material.defines.SURFACE_FINISH).toBe(0);
    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneA).toHaveLength(SURFACE_MAX_MAPS);
    expect(laneB).toHaveLength(SURFACE_MAX_MAPS);
    const classic = surfaceMaterialLanes(CLASSIC_SURFACE_MATERIAL);
    expect(classic.a).toEqual([0.4, 32, 0, 0]);
    for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
      expect(laneA[j].toArray()).toEqual(classic.a);
      expect(laneB[j].toArray()).toEqual(classic.b);
    }
  });

  it("setSurfaceMaterials packs finish-only slots in the shared lane order, resets the rest, flips the finish gate and recompiles", () => {
    const material = createSurfaceMaterial();
    const versionBefore = material.version;
    const second = resolveSurfaceFinish({ specular: 0.1, shininess: 8 });
    setSurfaceMaterials(material, finishMaterials([authored, second]));

    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneA[0].toArray()).toEqual([0.9, 64, 0.3, 0.5]);
    expect(laneB[0].toArray()).toEqual([0.2, 1, 0, 0]);
    expect(laneA[1].toArray()).toEqual([0.1, 8, 0, 0]);
    expect(laneB[1].toArray()).toEqual([0, 1, 0, 0]);
    // Slot 2 onward: the classic lanes, not a leftover and not zero.
    expect(laneA[2].toArray()).toEqual([0.4, 32, 0, 0]);
    expect(laneA[SURFACE_MAX_MAPS - 1].toArray()).toEqual([0.4, 32, 0, 0]);

    expect(material.defines.SURFACE_FINISH).toBe(1);
    expect(material.fragmentShader).toContain("vec3 finishShade(");
    expect(material.fragmentShader).toContain(
      "uniform vec4 uMapFinishA[MAX_MAPS];",
    );
    expect(material.fragmentShader).not.toContain("32.0) * 0.4;");
    expect(material.version).toBeGreaterThan(versionBefore);
  });

  it("rewrites the lanes without touching the shader on a value-only change, and null hands the fixed formula back with every slot classic", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, finishMaterials([authored]));
    const version = material.version;
    const shader = material.fragmentShader;

    // A finish slider's per-drag tick: lanes move, the program does not.
    setSurfaceMaterials(
      material,
      finishMaterials([{ ...authored, reflect: 1 }]),
    );
    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    expect(laneA[0].toArray()).toEqual([0.9, 64, 0.3, 1]);
    expect(material.version).toBe(version);
    expect(material.fragmentShader).toBe(shader);

    // null: the caller's gate says the document is classic.
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(laneA[0].toArray()).toEqual([0.4, 32, 0, 0]);
    expect(material.fragmentShader).not.toContain("finishShade");
    expect(material.fragmentShader).toContain("32.0) * 0.4;");
    expect(material.fragmentShader).toBe(surfaceFragmentFor(0, 0));
    expect(material.version).toBeGreaterThan(version);
    // A second null is a no-op on the program.
    const settled = material.version;
    setSurfaceMaterials(material, null);
    expect(material.version).toBe(settled);
  });

  it("keeps pattern-only stride data independent from finish lighting and routes the per-DE calibration", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials());
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(material.defines.SURFACE_PATTERN).toBe(1);
    expect(material.fragmentShader).toContain(
      "uniform vec4 uMapFinishA[MAX_MAPS];",
    );
    expect(material.fragmentShader).toContain(
      "uniform vec4 uPatternCalibration;",
    );
    expect(material.fragmentShader).not.toContain("finishShade");
    expect(material.fragmentShader).toContain("32.0) * 0.4;");
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneB[0].w).toBe(4);
    expect(laneB[0].z).not.toBe(0);
    expect(
      (material.uniforms.uPatternCalibration.value as THREE.Vector4).toArray(),
    ).toEqual([0.1, 2, 0.2, 3]);

    setSurfaceMaterials(material, null);
    expect("SURFACE_PATTERN" in material.defines).toBe(false);
    expect(material.fragmentShader).toBe(surfaceFragmentFor(0, 0));
    expect(laneB[0].toArray()).toEqual([0, 1, 0, 0]);
  });

  it("survives every recompose site: a system swap, the lens, the forward arms, the balloon and the floor all preserve the finish define and its text", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials(true));
    const finished = (what: string) => {
      expect(material.defines.SURFACE_FINISH, what).toBe(1);
      expect(material.defines.SURFACE_PATTERN, what).toBe(1);
      expect(material.fragmentShader, what).toContain(fetchLine);
      expect(material.fragmentShader, what).toContain("uPatternCalibration");
      expect(material.fragmentShader, what).not.toContain("32.0) * 0.4;");
    };

    // setSurfaceSystem, affine then lens (a variant rebuild).
    setSurfaceSystem(material, de3([map3()]), [black]);
    finished("affine system");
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
    finished("lens system");

    // The forward arms: escape, then bulb (each replaces the descent
    // bodies wholesale, so each is a full rebuild).
    setEscapeSystem(
      material,
      buildEscapeDE([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ]),
      black,
    );
    expect(material.defines.SURFACE_ESCAPE).toBe(1);
    finished("escape system");
    setBulbSystem(
      material,
      buildBulbDE([
        {
          id: 0,
          position: [0.05, -0.1, 0.02],
          rotation: [0, 0, 0],
          scale: [1.3, 1.3, 1.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ]),
      black,
    );
    expect(material.defines.SURFACE_BULB).toBe(1);
    finished("bulb system");

    // Back to a descent, then the two scene arms on and off.
    const de = de3([map3()]);
    setSurfaceSystem(material, de, [black]);
    const ball = balloonBall(de);
    setSurfaceBalloon(material, {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    });
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    finished("balloon on");
    setSurfaceBalloon(material, null);
    finished("balloon off");
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    finished("plane on");
    setSurfaceGroundPlane(material, null);
    finished("plane off");

    // And the finish setter reads the CURRENT arms back: clearing it over
    // a live floor keeps the floor.
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    expect(material.fragmentShader).not.toContain("finishShade");
  });

  it("refuses more material slots than the per-map arrays carry", () => {
    const material = createSurfaceMaterial();
    expect(() =>
      setSurfaceMaterials(
        material,
        finishMaterials(
          Array.from({ length: SURFACE_MAX_MAPS + 1 }, () => authored),
        ),
      ),
    ).toThrow(RangeError);
    expect(() =>
      setSurfaceMaterials(
        material,
        finishMaterials(
          Array.from({ length: SURFACE_MAX_MAPS }, () => authored),
        ),
      ),
    ).not.toThrow();
  });
});

describe("SURFACE_OPTICS variant (the dielectric transport lane)", () => {
  /** The legal descent pairings optics composes with, as
   * (lens, balloon, plane) tuples — the forward-orbit arms REFUSE optics
   * (the resolver throws), so only descents sweep. */
  const descentPairings: [string, [number, number, number]][] = [
    ["affine", [0, 0, 0]],
    ["fold lens", [1, 0, 0]],
    ["balloon", [0, 1, 0]],
    ["ground plane", [0, 0, 1]],
    ["lens + balloon", [1, 1, 0]],
    ["lens + plane", [1, 0, 1]],
  ];

  /** 82200: the byte size Mesa was observed to crash at (the module doc's
   * recorded cliff), plus a hair of margin for the comparison. */
  const MESA_CLIFF = 82_200;

  /** The resolver's trailing optics argument list, positionally. */
  const opticsOn = [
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
    // main's sphere-inversion arm took the slot between lighting and
    // optics: every positional caller — these included — now feeds the
    // sphere-inversion slot (0) before the optics gate.
    0,
    1,
    0,
  ] as const;

  it("strips every optics token from every descent variant while the flag is off — the byte-identity mechanism", () => {
    for (const [name, [lens, balloon, plane]] of descentPairings) {
      const explicit = surfaceFragmentResolvedFor(0, lens, balloon, plane);
      expect(explicit, name).not.toContain("uMapOptics");
      expect(explicit, name).not.toContain("transportTrace");
      expect(explicit, name).not.toContain("SURFACE_OPTICS");
      expect(surfaceFragmentFor(0, lens, balloon, plane), name).toBe(
        surfaceFragmentFor(
          0,
          lens,
          balloon,
          plane,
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
        ),
      );
    }
  });

  it("splices the ONE shared optics body verbatim and the kernel's own runtime constants", () => {
    const src = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0, ...opticsOn);
    // The emitted math text: no restated constants, the oracle's own body.
    expect(src).toContain(dielectricOpticsSource("glsl"));
    // The runtime vocabulary: the oracle's qualified constants and the
    // kernel's own caps — never restated numbers.
    expect(src).toContain(
      `const int TRANSPORT_QUERY_MAX_STEPS = ${DIELECTRIC_QUERY_MAX_STEPS};`,
    );
    expect(src).toContain(
      `const int TRANSPORT_REPLAY_PASSES = ${DIELECTRIC_REPLAY_PASSES};`,
    );
    expect(src).toContain(
      `const int TRANSPORT_MAX_STACK = ${DIELECTRIC_MAX_STACK};`,
    );
    expect(src).toContain(
      `const int TRANSPORT_MAX_PROCESSED = ${SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS};`,
    );
    expect(src).toContain(
      `const float TRANSPORT_CROSSING_EPS_REL = ${DIELECTRIC_CROSSING_EPS_REL};`,
    );
    expect(src).toContain(
      `const float TRANSPORT_ANCHOR_ENVELOPE_REL = ${DIELECTRIC_ANCHOR_ENVELOPE_REL.toFixed(1)};`,
    );
    expect(src).toContain(
      `const float TRANSPORT_ERROR_BUDGET = ${DIELECTRIC_ERROR_BUDGET};`,
    );
  });

  it("resolves the transport over every legal descent arm, stripped, under the emitted Mesa cliff", () => {
    for (const [name, [lens, balloon, plane]] of descentPairings) {
      const resolved = surfaceFragmentResolvedFor(
        0,
        lens,
        balloon,
        plane,
        0,
        0,
        0,
        ...opticsOn,
      );
      const emitted = surfaceFragmentFor(
        0,
        lens,
        balloon,
        plane,
        0,
        0,
        0,
        ...opticsOn,
      );
      // Every optics program is past the strip threshold (the base descent
      // sources already are), so the driver walks the stripped text —
      // measured sizes: the arm costs ~20.8KB resolved / ~12.2KB emitted.
      expect(resolved.length, name).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
      expect(emitted.length, name).not.toBe(resolved.length);
      expect(emitted.length, name).toBeLessThan(MESA_CLIFF);
      expect(emitted, name).toContain("TransportTrace transportTrace(");
      expect(emitted, name).toContain("float transportDomainExit(");
    }
  });

  it("composes with the pattern arm — the worst measured 3D pairing, emitted 51526 B, still under the cliff", () => {
    const resolved = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      1,
      ...opticsOn,
    );
    const emitted = surfaceFragmentFor(0, 0, 0, 0, 0, 0, 1, ...opticsOn);
    // Measured row (the module doc's size table): optics+pattern is the 3D
    // arm's worst emitted pairing — resolved 118210 / emitted 51526 over an
    // off arm of 96425/39216 — the inequalities keep it honest through
    // unrelated template churn.
    expect(resolved.length).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
    expect(emitted.length).toBeLessThan(MESA_CLIFF);
    expect(emitted.length).toBeGreaterThan(50_000);
    expect(emitted).toContain("TransportTrace transportTrace(");
    const off = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 1);
    expect(off).not.toContain("uMapOptics");
    expect(off).not.toContain("transportTrace");
  });

  it("refuses the forward-orbit arms and the cinematic lighting rig", () => {
    expect(() =>
      surfaceFragmentResolvedFor(1, 0, 0, 0, 0, 0, 0, ...opticsOn),
    ).toThrow(/forward-orbit/);
    expect(() =>
      surfaceFragmentResolvedFor(0, 0, 0, 0, 1, 0, 0, ...opticsOn),
    ).toThrow(/forward-orbit/);
    expect(() =>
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
        1,
        0, // sphereInversion
        1, // optics
      ),
    ).toThrow(/cinematic lighting/);
  });

  it("routes per hit slot in main(): optical hits trace, classic slots fall through, replay passes retrace from scratch", () => {
    const src = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0, ...opticsOn);
    // The lane read: the frozen lane pair per slot, ior > 0 marks optical.
    expect(src).toContain("vec4 opticsLane0 = uMapOptics[oSlot * 2];");
    expect(src).toContain("if (opticsLane0.x > 0.0) {");
    // The inline replay schedule: the halved theta per pass, FROM SCRATCH.
    expect(src).toContain(
      "dielectricReplayTheta(float(pass), TRANSPORT_INITIAL_THETA)",
    );
    expect(src).toMatch(
      /for \(int pass = 0; pass < TRANSPORT_REPLAY_PASSES; pass\+\+\)/,
    );
    // The three exits: invalid black (never retried), the accepted paint
    // (2.2-encode + the hit fog), and the schedule-exhausted black.
    expect(src).toMatch(
      /if \(traced\.status == TRANSPORT_STATUS_INVALID\) \{[\s\S]*?outColor = vec4\(0\.0, 0\.0, 0\.0, 1\.0\);/,
    );
    expect(src).toContain(
      "pow(max(traced.radiance, vec3(0.0)), vec3(1.0 / 2.2))",
    );
    expect(src).toMatch(
      /Still pending[\s\S]*?outColor = vec4\(0\.0, 0\.0, 0\.0, 1\.0\);/,
    );
    // Alpha is the coverage flag on every transport exit: a HIT.
    expect(src).toContain(
      "outTraceLayer = traceLayer(1.0, 0.0, dot(pos - ro, uFocusPlane.xyz))",
    );
  });

  it("setSurfaceMaterials flips the optics gate, writes the frozen lane pair, and resets it exactly", () => {
    const material = createSurfaceMaterial();
    const opticsMaterial = resolveSurfaceMaterial(
      undefined,
      undefined,
      { model: "dielectric" },
      2,
    );
    expect(opticsMaterial.optics).toBeDefined();
    const wire: SurfaceMaterialSlots = {
      slots: [opticsMaterial, opticsMaterial],
      finish: false,
      pattern: false,
      optics: true,
    };
    setSurfaceMaterials(material, wire);
    expect(material.defines.SURFACE_OPTICS).toBe(1);
    const lane = material.uniforms.uMapOptics.value as unknown[];
    expect(lane.length).toBe(2 * SURFACE_MAX_MAPS);
    // The frozen lane layout (surfaceMaterialOpticsLanes): ior, radius,
    // absorption.r/g; absorption.b on the second lane.
    expect((lane[0] as { x: number }).x).toBe(opticsMaterial.optics!.ior);
    expect((lane[0] as { y: number }).y).toBe(opticsMaterial.optics!.radius);
    expect((lane[0] as { z: number }).z).toBe(
      opticsMaterial.optics!.absorption[0],
    );
    expect((lane[0] as { w: number }).w).toBe(
      opticsMaterial.optics!.absorption[1],
    );
    expect((lane[1] as { x: number }).x).toBe(
      opticsMaterial.optics!.absorption[2],
    );
    // The resolved fragment carries the transport.
    expect(material.fragmentShader).toContain("TransportTrace transportTrace(");
    // Unreached slots stay at the exact classic bytes (ior 0).
    expect((lane[4] as { x: number }).x).toBe(0);
    // null resets every lane and the gate.
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_OPTICS).toBeUndefined();
    expect((lane[0] as { x: number }).x).toBe(0);
    expect((lane[1] as { x: number }).x).toBe(0);
    expect(material.fragmentShader).not.toContain("transportTrace");
  });

  it("packs a mixed wire's lanes — zero lanes for a classic slot, not a refusal", () => {
    const material = createSurfaceMaterial();
    const opticsMaterial = resolveSurfaceMaterial(
      undefined,
      undefined,
      { model: "dielectric" },
      2,
    );
    const mixed: SurfaceMaterialSlots = {
      slots: [opticsMaterial, resolveSurfaceMaterial(undefined, undefined)],
      finish: false,
      pattern: false,
      optics: true,
    };
    setSurfaceMaterials(material, mixed);
    const laneOptics = material.uniforms.uMapOptics.value as THREE.Vector4[];
    // Slot 0 carries its lanes (ior 1.45 first); slot 1 pads the zero
    // lanes — ior 0 is the per-hit route-around.
    expect(laneOptics[0].x).toBeCloseTo(1.45, 5);
    expect(laneOptics[2].x).toBe(0);
    expect(laneOptics[3].x).toBe(0);
    // The fold refusal: the same measured verdict the wire's
    // admitOptics=false records, enforced at the gate that would compile it.
    material.defines.SURFACE_FOLDS = 1;
    const wire: SurfaceMaterialSlots = {
      slots: [opticsMaterial],
      finish: false,
      pattern: false,
      optics: true,
    };
    expect(() => setSurfaceMaterials(material, wire)).toThrow(
      /fold-shaped descent refuses the optical transport/,
    );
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

describe("SURFACE_PATTERN variant", () => {
  /** Every legal variant pairing — the same twelve the finish arm sweeps,
   * with the pattern flag appended. */
  const pairings: [string, [number, number, number, number, number]][] = [
    ["affine", [0, 0, 0, 0, 0]],
    ["fold lens", [0, 1, 0, 0, 0]],
    ["balloon", [0, 0, 1, 0, 0]],
    ["ground plane", [0, 0, 0, 1, 0]],
    ["lens + balloon", [0, 1, 1, 0, 0]],
    ["lens + plane", [0, 1, 0, 1, 0]],
    ["escape", [1, 0, 0, 0, 0]],
    ["escape + balloon", [1, 0, 1, 0, 0]],
    ["escape + plane", [1, 0, 0, 1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    ["bulb + balloon", [0, 0, 1, 0, 1]],
    ["bulb + plane", [0, 0, 0, 1, 1]],
  ];

  const calibration = {
    ringsLow: 0.1,
    ringsInvSpan: 2,
    sheetsLow: 0.2,
    sheetsInvSpan: 3,
  };
  const patterned = resolveSurfaceMaterial(undefined, {
    kind: "wood",
    axis: "z",
    scale: 4,
    strength: 0.75,
  });
  const patternMaterials = (finish = false): SurfaceMaterialSlots => ({
    slots: [finish ? { ...patterned, finish: authoredFinish() } : patterned],
    finish,
    pattern: true,
    patternCalibration: calibration,
    optics: false,
  });

  /** A finish with every field away from classic, shared with the finish
   * suite's own authored value so the two arms' tests cannot disagree. */
  const authoredFinish = (): ReturnType<typeof resolveSurfaceFinish> =>
    resolveSurfaceFinish({
      specular: 0.9,
      shininess: 64,
      metalness: 0.3,
      reflect: 0.5,
      transmit: 0.2,
    });

  // Every hash in this block moved once, together, when the per-map
  // POST-AFFINE stage landed in the GLSL (uInvPostM/uInvPostT + the un-post
  // lines at each descent site — the value-exact identity apply, so only
  // the BYTES moved, never any pre-post value). Later source edits move
  // them again.
  it("matches the pinned pattern-off byte identity for every variant", () => {
    const variants: [string, number[]][] = [
      ["3D affine", [0, 0, 0, 0, 0]],
      ["3D lens", [0, 1, 0, 0, 0]],
      ["3D balloon", [0, 0, 1, 0, 0]],
      ["3D plane", [0, 0, 0, 1, 0]],
      ["3D lens+balloon", [0, 1, 1, 0, 0]],
      ["3D lens+plane", [0, 1, 0, 1, 0]],
      ["3D escape", [1, 0, 0, 0, 0]],
      ["3D escape+balloon", [1, 0, 1, 0, 0]],
      ["3D escape+plane", [1, 0, 0, 1, 0]],
      ["3D bulb", [0, 0, 0, 0, 1]],
      ["3D bulb+balloon", [0, 0, 1, 0, 1]],
      ["3D bulb+plane", [0, 0, 0, 1, 1]],
    ];
    for (const finish of [0, 1]) {
      for (const [name, [escape, lens, balloon, plane, bulb]] of variants) {
        const key = `${name} finish${finish}`;
        const expected =
          SWIRL_LENS_SOURCE_HASHES[key] ??
          DEPTH_OF_FIELD_SOURCE_HASHES[key] ??
          BALLOON_PALETTE_SOURCE_HASHES[key] ??
          PRE_PATTERN_SOURCE_HASHES[key];
        expect(expected, key).toBeDefined();
        const resolved = surfaceFragmentResolvedFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
          0,
        );
        const emitted = surfaceFragmentFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
          0,
        );
        expect(sha256(resolved).slice(0, 16), `${key} resolved`).toBe(
          expected.resolved,
        );
        expect(sha256(emitted).slice(0, 16), `${key} emitted`).toBe(
          expected.emitted,
        );
        // The arm adds no token even to the raw composition.
        expect(resolved, key).not.toContain("patternShade");
        expect(resolved, key).not.toContain("patternHash3");
        expect(resolved, key).not.toContain("SURFACE_PATTERN");
      }
    }
  });

  it("compiles exactly one patternShade body and the routing splice into EVERY variant with the flag on", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
        1,
      );
      expect(
        countOccurrences(
          resolved,
          "vec3 patternShade(vec3 base, vec3 objectP, vec4 fb, vec4 calibration, float sheets, float pixelFootprint) {",
        ),
        name,
      ).toBe(1);
      expect(resolved, name).toContain("uniform vec4 uPatternCalibration;");
      // The pattern slot fetch and the shading call, once each.
      expect(
        countOccurrences(
          resolved,
          "int patternSlot = clamp(firstChoice, 0, uMapCount - 1);",
        ),
        name,
      ).toBe(1);
      expect(countOccurrences(resolved, "base = patternShade("), name).toBe(1);
      expect(resolved, name).toContain("uMapFinishB[patternSlot]");
      // The shared A/B gate exposes both arrays under pattern-only too.
      expect(resolved, name).toContain("uniform vec4 uMapFinishA[MAX_MAPS];");
      expect(resolved, name).toContain("uniform vec4 uMapFinishB[MAX_MAPS];");
    }
    // The two existing refusals hold with the pattern on; it adds none.
    expect(() => surfaceFragmentFor(0, 0, 1, 1, 0, 0, 1)).toThrow(RangeError);
    expect(() => surfaceFragmentFor(1, 0, 0, 0, 1, 0, 1)).toThrow(RangeError);
  });

  it("keeps the fixed classic lighting formula under pattern-only, and no pattern tokens under finish-only", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      // Pattern-only: the fixed formula stays literal.
      const patternedOnly = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
        1,
      );
      expect(patternedOnly, name).toContain(
        "float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
      expect(patternedOnly, name).not.toContain("finishShade");
      // Finish-only: no pattern helper, no calibration read.
      const finishOnly = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
        0,
      );
      expect(finishOnly, name).not.toContain("patternShade");
      expect(finishOnly, name).not.toContain("uPatternCalibration");
      expect(finishOnly, name).not.toContain("patternHash3");
      // Both: the fixed formula is gone and both arms are present.
      const both = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
        1,
      );
      expect(both, name).toContain("patternShade");
      expect(both, name).toContain("finishShade");
      expect(both, name).not.toContain("32.0) * 0.4;");
    }
  });

  it("orders pattern albedo after the balloon palette and tint and before the shadow/AO lighting, leaving the floor untouched", () => {
    const resolved = surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 1, 1);
    const balloonPalette = resolved.indexOf(
      "base = texture(\n        uBalloonColorLUT,",
    );
    const balloonTint = resolved.indexOf(
      "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);",
    );
    const patternCall = resolved.indexOf("base = patternShade(");
    const shadowLoop = resolved.indexOf("// Soft shadow: classic DE penumbra");
    expect(balloonPalette).toBeGreaterThan(0);
    expect(balloonTint).toBeGreaterThan(balloonPalette);
    expect(patternCall).toBeGreaterThan(balloonTint);
    expect(shadowLoop).toBeGreaterThan(patternCall);
    // The ground-plane shader never calls the transform pattern helper.
    const plane = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 1);
    const groundMatch = plane.match(/vec3 shadeGroundPlane\([\s\S]*?\n\s*\}/);
    expect(groundMatch).not.toBeNull();
    expect(groundMatch![0]).not.toContain("patternShade");
    expect(groundMatch![0]).not.toContain("uPatternCalibration");
  });

  it("routes the source hit through balloon cpos and the final inverse, and through the fold-lens winner", () => {
    // Balloon + affine final: shell winners use the pre-inversion cpos,
    // then the existing final inverse applies.
    const balloon = surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 0, 1);
    expect(balloon).toContain("if (shell > 0.5) {");
    expect(balloon).toContain("patternSource = cpos;");
    expect(balloon).toContain(
      "patternSource = uFinalInvM * patternSource + uFinalInvT;",
    );
    expect(balloon).toContain(
      "vec3 objectP = (patternSource - uBoundCenter) / uBoundingRadius;",
    );
    // Non-balloon: pos straight into the final inverse.
    const plain = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 1);
    expect(plain).toContain("patternSource = pos;");
    expect(plain).not.toContain("patternSource = cpos;");
    // The fold lens: the winning branch's core query, never a matrix.
    const lens = surfaceFragmentResolvedFor(0, 1, 0, 0, 0, 0, 1);
    expect(lens).toContain("patternSource = patternFoldLensSource;");
    expect(lens).not.toContain(
      "patternSource = uFinalInvM * patternSource + uFinalInvT;",
    );
    expect(lens).toContain("patternFoldLensSource = bestQ;");
    // The footprint is the tier-independent acceptance epsilon at the hit,
    // normalized by the RAW bounding radius.
    expect(plain).toContain(
      "float patternFootprint = uAcceptPixelEps * t / uBoundingRadius;",
    );
  });

  it("keeps the pattern arm on through every recompose site and hands the calibration to the shader", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials(true));
    const fetchLine =
      "vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);";
    const finished = (what: string) => {
      expect(material.defines.SURFACE_PATTERN, what).toBe(1);
      expect(material.defines.SURFACE_FINISH, what).toBe(1);
      expect(material.fragmentShader, what).toContain("vec3 patternShade(");
      expect(material.fragmentShader, what).toContain(fetchLine);
      expect(material.fragmentShader, what).toContain("uPatternCalibration");
    };
    setSurfaceSystem(material, de3([map3()]), [black]);
    finished("affine system");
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
    expect(material.fragmentShader).toContain("patternFoldLensSource");
    finished("lens system");
    setEscapeSystem(
      material,
      buildEscapeDE([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ]),
      black,
    );
    finished("escape system");
    setBulbSystem(
      material,
      buildBulbDE([
        {
          id: 0,
          position: [0.05, -0.1, 0.02],
          rotation: [0, 0, 0],
          scale: [1.3, 1.3, 1.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ]),
      black,
    );
    finished("bulb system");
    const de = de3([map3()]);
    setSurfaceSystem(material, de, [black]);
    const ball = balloonBall(de);
    setSurfaceBalloon(material, {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    });
    finished("balloon on");
    setSurfaceBalloon(material, null);
    finished("balloon off");
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    finished("plane on");
    setSurfaceMaterials(material, null);
    expect(material.fragmentShader).not.toContain("patternShade");
  });
});

describe("SURFACE_SHAPE_TRAP variant (the escape family's shape-trap channel)", () => {
  it("shares the one mesh helper across trap parts and switches both forward material installers to the cached atlas", () => {
    const source = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      MESH_SHAPE,
    );
    expect(
      countOccurrences(source, "uniform highp sampler3D uShapeMeshSdf;"),
    ).toBe(1);
    expect(countOccurrences(source, "texelFetch(uShapeMeshSdf")).toBe(8);
    expect(source).toContain("shapeMeshSdf(0, vec3(");

    const escape = buildEscapeDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const bulb = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    const material = createSurfaceMaterial();
    setEscapeSystem(material, escape, black, { shape: MESH_SHAPE });
    const atlas = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
    expect(atlas.image).toMatchObject({ width: 64, height: 64, depth: 64 });
    setEscapeSystem(material, escape, black, null);
    const placeholder = material.uniforms.uShapeMeshSdf.value;
    expect(material.uniforms.uShapeMeshSdf.value.image.depth).toBe(1);
    setBulbSystem(material, bulb, black, { shape: MESH_SHAPE });
    expect(material.uniforms.uShapeMeshSdf.value).toBe(atlas);
    setBulbSystem(material, bulb, black, null);
    expect(material.uniforms.uShapeMeshSdf.value).toBe(placeholder);
    expect(material.uniforms.uShapeMeshSdf.value.image.depth).toBe(1);
  });

  it("pins the shipped trap-absent and color-only bytes while geometry is omitted or false", () => {
    const cases = [
      {
        source: surfaceFragmentResolvedFor(1, 0),
        hash: "86f0c307bb5e92ad7114011b122735979b329bb13ab3fb004ec19e21581dc20f",
      },
      {
        source: surfaceFragmentResolvedFor(
          1,
          0,
          0,
          0,
          0,
          0,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ),
        hash: "ffba364784383cd357a15877de500a7c0971f73da5625b1338951ea58a2cf9b9",
      },
      {
        source: surfaceFragmentResolvedFor(
          1,
          0,
          0,
          0,
          0,
          1,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ),
        // Re-recorded for the pentagrid floor's arrival: the finish arm's
        // reflection branch rides every finish-on program (the acceptEps
        // parameter and its call-site argument), the branch itself
        // plane-resolved away here — bytes moved, no value did.
        hash: "8b94726252b2ecadc6b4c749caf7cafe1e5f1eea01be420a8e2f5c11c5a0ddc3",
      },
    ];
    for (const { source, hash } of cases) {
      expect(sha256(source)).toBe(hash);
      expect(source).not.toContain("uTrapGeometryLevels");
      expect(source).not.toContain("trapDistance");
    }
    expect(
      surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        0,
      ),
    ).toBe(cases[1].source);
  });

  it("omitted and explicit trap:null produce identical source for every legal pairing — the byte-identical off state", () => {
    const cases: [number, number, number, number, number, number, number][] = [
      [0, 0, 0, 0, 0, 0, 0],
      [0, 1, 0, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0, 0],
      [1, 0, 0, 0, 0, 0, 0],
      [1, 0, 0, 1, 0, 0, 0],
      [1, 0, 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 1, 0, 0],
      [0, 0, 0, 1, 1, 0, 0],
    ];
    for (const [e, l, b, p, bu, f, pa] of cases) {
      const omitted = surfaceFragmentResolvedFor(e, l, b, p, bu, f, pa);
      const explicit = surfaceFragmentResolvedFor(
        e,
        l,
        b,
        p,
        bu,
        f,
        pa,
        undefined,
        null,
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("surfaceTrapSdf");
      expect(omitted).not.toContain("uTrapInvRot");
      expect(omitted).not.toContain("__SURFACE_TRAP");
    }
  });

  it("refuses the trap outside the escape/bulb arms, and refuses it under the balloon", () => {
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/escape\/bulb/);
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/escape\/bulb/);
    expect(() =>
      surfaceFragmentResolvedFor(
        1,
        0,
        1,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/balloon/);
  });

  it("compiles the baked SDF, the live uniforms, the accumulator, the six-out overload and the source-6 dispatch into each forward arm — with no placeholder left behind", () => {
    for (const arm of ["escape", "bulb"] as const) {
      const resolved = surfaceFragmentResolvedFor(
        arm === "escape" ? 1 : 0,
        0,
        0,
        0,
        arm === "bulb" ? 1 : 0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      );
      expect(resolved).toContain("float surfaceTrapSdf(vec3 p)");
      expect(resolved).toContain("uniform mat3 uTrapInvRot;");
      expect(resolved).toContain("uniform vec4 uTrapPose;");
      expect(resolved).toContain("uniform vec4 uTrapParams;");
      expect(resolved).toContain("trapBest = min(trapBest, tCand);");
      expect(resolved).toContain("shapeTrap = trapValue(trapBest, trapCross);");
      expect(resolved).toContain("out float shapeTrap");
      expect(resolved).toContain(
        "surfaceDE(pos, firstChoice, trap, rings, sheets, shapeTrap);",
      );
      expect(resolved).toContain("u = shapeTrap;");
      expect(resolved).not.toContain("__SURFACE_TRAP");
      // The normalizer bakes from the ONE shared definition.
      expect(resolved).toContain(
        `surfaceTrapSdf(tl) * ${String(shapeTrapInvNorm(PEACE_SIGN_SHAPE))}`,
      );
    }
  });

  it("compiles escape geometry as an inclusive post-link min-union and shares the hit-info local SDF with color", () => {
    const resolved = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
      null,
      false,
      1,
    );
    expect(resolved).toContain("uniform ivec2 uTrapGeometryLevels;");
    expect(resolved).toContain(
      "if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y)",
    );
    expect(countOccurrences(resolved, "float tLocal = trapLocalSdf(v);")).toBe(
      2,
    );
    expect(resolved).toContain("trapCandidateFromLocal(tLocal, i)");
    expect(countOccurrences(resolved, "surfaceTrapSdf(tl)")).toBe(1);
    expect(countOccurrences(resolved, `${SHAPE_MARCH_SAFETY} * tLocal`)).toBe(
      2,
    );
    expect(countOccurrences(resolved, "uTrapPose.w * dr")).toBe(2);
    expect(
      countOccurrences(resolved, "return min(escapeDistance, trapDistance);"),
    ).toBe(2);
    // The logarithmic form is selected only for the classic escape term;
    // the trap distance joins after that selection.
    expect(
      countOccurrences(resolved, "float escapeDistance = uEscLogForm"),
    ).toBe(2);
    expect(resolved).not.toContain("float trapCandidate(vec3 pOrbit");
    expect(resolved).not.toContain("SURFACE_TRAP_GEOMETRY");
  });

  it("keeps bulb traps color-only even if a direct caller requests geometry", () => {
    const colorOnly = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    const requested = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
      null,
      false,
      1,
    );
    expect(requested).toBe(colorOnly);
    expect(requested).not.toContain("uTrapGeometryLevels");
    expect(requested).not.toContain("trapDistance");
  });

  it("emits the two arms' trap helper text character for character — the bulbPow8 duplication discipline", () => {
    const grab = (src: string): string => {
      // The resolved source carries no #if scaffolding, so the slice runs
      // from the candidate helper's opening to trapValue's closing line —
      // the whole shared helper text.
      const start = src.indexOf("float trapCandidate(");
      const endMarker = "return clamp(cross / uTrapParams.y, 0.0, 1.0);\n  }";
      const end = src.indexOf(endMarker, start);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      return src.slice(start, end + endMarker.length);
    };
    const escape = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    const bulb = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    expect(grab(escape)).toBe(grab(bulb));
  });

  it("records the forward arms' strip statuses with the trap on — the reference peace-sign spec included", () => {
    // Measured at the change: escape+trap 60412 B (5124 B under), bulb+trap
    // 43752 B (21784 B under); with the finish arm too, escape+finish+trap
    // 62811 B (2725 B under) — THE pairing to watch next, and the reason
    // this assertion exists. Crossing is BENIGN (stripping brings the
    // emitted source to a third, far under Mesa's cliff); what this
    // protects is the arms' commentary surviving into a driver log.
    //
    // The chain twist crossed it for the FINISH rows (its uniforms + the
    // bodies' wrap/anchor push escape+finish+trap to 66570 B and
    // escape+geometry+finish+trap to 66617 B — both now STRIP, emitted
    // 14959/15585 B, far under the cliff; the trap-free rows stay under:
    // escape 60494, escape+trap 64171, escape+geometry+trap 64218). The
    // finish rows therefore assert the strip FIRED, exactly the benign
    // event the doc predicted, with the emitted source under the cliff.
    for (const finish of [0, 1]) {
      const escapeResolved = surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ).length;
      const escapeEmitted = surfaceFragmentFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ).length;
      if (finish === 0) {
        expect(escapeResolved).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
        expect(escapeEmitted).toBe(escapeResolved);
      } else {
        expect(escapeResolved).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
        expect(escapeEmitted).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      }
      expect(
        surfaceFragmentResolvedFor(
          0,
          0,
          0,
          0,
          1,
          finish,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ).length,
      ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    }
  });

  it("records escape trap geometry's strip statuses, including finish", () => {
    // The chain twist crossed the finish row (66570 -> 66617 B resolved,
    // 15585 B emitted — stripped, far under the cliff); the finish-free
    // rows stay under (64218 B). Same benign event the forward-arms test
    // records.
    for (const finish of [0, 1]) {
      const resolved = surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        1,
      ).length;
      const emitted = surfaceFragmentFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        1,
      ).length;
      if (finish === 0) {
        expect(resolved).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
        expect(emitted).toBe(resolved);
      } else {
        expect(resolved).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
        expect(emitted).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      }
    }
  });

  it("setEscapeSystem with a trap flips SURFACE_SHAPE_TRAP, bakes the shape, pushes the live uniforms, and a shape swap alone rebuilds", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const trap: ShapeTrap = {
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      scale: 0.5,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.1,
    };
    setEscapeSystem(material, de, [1, 0, 0], trap);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTrapSdf");
    const pose = material.uniforms.uTrapPose.value as {
      x: number;
      y: number;
      z: number;
      w: number;
    };
    expect(pose.x).toBeCloseTo(0.3, 6);
    expect(pose.w).toBeCloseTo(2, 6); // invScale of 0.5
    const params = material.uniforms.uTrapParams.value as {
      x: number;
      y: number;
      z: number;
    };
    expect(params.x).toBe(1);
    expect(params.y).toBeCloseTo(0.3, 6);
    expect(params.z).toBeCloseTo(0.1, 6);
    // A shape swap at unchanged defines still re-bakes the program.
    const before = material.fragmentShader;
    setEscapeSystem(material, de, [1, 0, 0], {
      ...trap,
      shape: {
        parts: [{ primitive: { kind: "sphere", radius: 1 }, combine: "union" }],
      },
    });
    expect(material.fragmentShader).not.toBe(before);
    // And a later DESCENT install clears the channel entirely.
    const ifs = buildSurfaceDE([
      {
        id: 0,
        position: [0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 1,
        position: [-0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ]);
    setSurfaceSystem(material, ifs, [
      [1, 0, 0],
      [0, 1, 0],
    ]);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(0);
    expect(material.fragmentShader).not.toContain("surfaceTrapSdf");
  });

  it("packs the normalized geometry band, clamps its unbounded maximum, and rebuilds only the escape geometry arm", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const colorOnly: ShapeTrap = { shape: PEACE_SIGN_SHAPE };
    setEscapeSystem(material, de, [1, 0, 0], colorOnly);
    const shippedColorSource = material.fragmentShader;
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();

    setEscapeSystem(material, de, [1, 0, 0], {
      ...colorOnly,
      geometry: true,
      geometryLevelMin: Number.MAX_SAFE_INTEGER,
      geometryLevelMax: 7,
    });
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBe(1);
    expect(material.fragmentShader).toContain("uTrapGeometryLevels");
    const levels = material.uniforms.uTrapGeometryLevels.value as {
      x: number;
      y: number;
    };
    expect(levels.x).toBe(7);
    expect(levels.y).toBe(0x7fffffff);

    setEscapeSystem(material, de, [1, 0, 0], colorOnly);
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();
    expect(material.fragmentShader).toBe(shippedColorSource);
  });

  it("setBulbSystem takes the same trap wire", () => {
    const material = createSurfaceMaterial();
    const de = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    setBulbSystem(material, de, [1, 0, 0], { shape: PEACE_SIGN_SHAPE });
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(1);
    expect(material.defines.SURFACE_BULB).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTrapSdf");
    const colorOnlySource = material.fragmentShader;
    setBulbSystem(material, de, [1, 0, 0], {
      shape: PEACE_SIGN_SHAPE,
      geometry: true,
      geometryLevelMin: 2,
      geometryLevelMax: 5,
    });
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();
    expect(material.fragmentShader).toBe(colorOnlySource);
    expect(material.fragmentShader).not.toContain("uTrapGeometryLevels");
    setBulbSystem(material, de, [1, 0, 0], null);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(0);
    expect(material.fragmentShader).not.toContain("surfaceTrapSdf");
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

describe("SURFACE_OPTICS_CLOSED_SOLID (the signed closed-solid backend)", () => {
  /** An emitter-only condensation union's shapes — the emitter-only
   * admission the backend serves (the signed field IS their union). */
  const emitterShapes: readonly ShapeSpec[] = [
    {
      parts: [
        { primitive: { kind: "box", half: [0.3, 0.3, 0.3] }, combine: "union" },
      ],
    },
  ];

  it("refuses every composition the signed field cannot follow — the compute codegen's list, mirrored", () => {
    // Needs emitters: the signed field IS their union.
    expect(() =>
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
        1,
        1,
      ),
    ).toThrow(/needs condensation emitters/);
    // Chaos / schedule / fold-final lens / tiling / balloon.
    expect(() =>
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
        emitterShapes,
        false,
        0,
        0,
        1,
        null,
        0,
        0,
        0,
        1,
        1,
      ),
    ).toThrow(/graph-directed selection/);
    expect(() =>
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
        emitterShapes,
        false,
        0,
        1,
        0,
        null,
        0,
        0,
        0,
        1,
        1,
      ),
    ).toThrow(/hybrid schedule/);
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        emitterShapes,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        1,
        1,
      ),
    ).toThrow(/fold-final lens/);
    expect(() =>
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
        emitterShapes,
        false,
        0,
        0,
        0,
        resolveTiling({ group: "f4" }),
        0,
        0,
        0,
        1,
        1,
      ),
    ).toThrow(/tiling/);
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
        emitterShapes,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        1,
        1,
      ),
    ).toThrow(/balloon echo/);
  });

  it("admits a mesh emitter through the declared-resolution treatment and resolves the analytic union", () => {
    const meshShapes: readonly ShapeSpec[] = [
      {
        parts: [
          {
            primitive: { kind: "mesh", meshId: MESH_ASSET_IDS[0] },
            combine: "union",
          },
        ],
      },
    ];
    // The treatment is one unit: a mesh shape without the caller's
    // declared-resolution cap (or the cap without a mesh shape) is a
    // caller bug.
    expect(() =>
      surfaceFragmentResolvedFor(
        0, // escape
        0, // lens
        0, // balloon
        0, // plane
        0, // bulb
        0, // finish
        0, // pattern
        undefined, // source
        null, // trap
        meshShapes, // condensation
        false, // condensation4
        0, // trapGeometry
        0, // schedule
        0, // chaos
        null, // tiling
        0, // post
        0, // lighting
        0, // sphereInversion
        1, // optics
        1, // opticsBackend
        false, // slabCapable
        0, // menger
        0, // sphaira
        null, // meshSolidBand — the pairing is a caller bug
      ),
    ).toThrow(/one unit/);
    const mesh = surfaceFragmentResolvedFor(
      0, // escape
      0, // lens
      0, // balloon
      0, // plane
      0, // bulb
      0, // finish
      0, // pattern
      undefined, // source
      null, // trap
      meshShapes, // condensation
      false, // condensation4
      0, // trapGeometry
      0, // schedule
      0, // chaos
      null, // tiling
      0, // post
      0, // lighting
      0, // sphereInversion
      1, // optics
      1, // opticsBackend
      false, // slabCapable
      0, // menger
      0, // sphaira
      0.017, // meshSolidBand
    );
    // The exact predicate the gate's branches call, emitted ahead of the
    // corridor that shares it.
    expect(mesh).toContain(
      "bool transportSolidContains(vec3 p) {\n    return transportSolidField(p) <= 0.0;\n  }",
    );
    // The membership-crossed branch's bisection, which finds the declared
    // wall at any ramp slope.
    expect(mesh).toContain("transportSolidContains(origin + dir * mid)");
    // The interior stride caps at the declared resolution; the corridor's
    // stride carries the same declared cap.
    expect(mesh).toMatch(
      /float stride = f < 0\.0\n {8}\? min\(abs\(f\) \* uStepScale, 0\.017\)\n {8}: abs\(f\) \* uStepScale;/,
    );
    expect(mesh).toMatch(
      /ts = ts \+ clamp\(f < 0\.0 \? min\(abs\(f\) \* uStepScale, 0\.017\) : abs\(f\) \* uStepScale, ballR \* 2\.0e-4, visR\);/,
    );
    // The analytic union resolves: the signed query over the condensation
    // term at the root — and its bytes are the pre-treatment ones (no
    // contains fn, no clamp, no gate branch).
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
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      1,
      1,
    );
    expect(src).toContain("float transportSolidField(vec3 p) {");
    expect(src).toContain("return condensationTerm(p, 1.0, 0).x;");
    expect(src).toContain("TRANSPORT_REASON_STATE_MISMATCH");
    expect(src).toContain("if (abs(f) < eps) {");
    expect(src).not.toContain("transportSolidContains");
    expect(src).not.toContain("min(abs(f) * uStepScale");
    // The estimator query is gone — the backend REPLACES it.
    expect(src).not.toContain("float d = surfaceDE(p, 0.0);");
  });

  it("keeps the estimator backend the default: absent means the estimator march, byte for byte", () => {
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
        emitterShapes,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        1,
      ),
    ).not.toContain("transportSolidField");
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
        emitterShapes,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        1,
        0,
      ),
    ).toBe(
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
        emitterShapes,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        1,
      ),
    );
  });

  it("forces the backend under a dropped optics gate — the kernel's own rule, mirrored", () => {
    // A stamped closed-solid backend surviving an optics drop (the session
    // wire stripped, the fold path dropped the define) used to compile the
    // floor corridor's transportShadowVisibility call sites WITHOUT their
    // definition — the program failed to link. The emitted source with
    // optics=0 must be byte-identical whether the caller passed the
    // backend or not.
    const withBackend = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      0,
      1,
    );
    const without = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      0,
      0,
    );
    expect(withBackend).toBe(without);
    expect(withBackend).not.toContain("transportShadowVisibility");
    // And the optics-on pair still differs: the backend emission is real.
    const opticsOn = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      null,
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      1,
      1,
    );
    expect(opticsOn).toContain("transportShadowVisibility");
    expect(opticsOn.length).not.toBe(withBackend.length);
  });

  it("the 4D arm mirrors the ADDITIVE-PENALTY signed field through the live rotor/slice", () => {
    const src = surface4FragmentResolvedFor(
      0,
      0,
      0,
      0,
      emitterShapes,
      0,
      0,
      null,
      0,
      0,
      1,
      1,
    );
    expect(src).toContain("float transportSolidField(vec3 p) {");
    // The penalty form, not the hypot: sigmaMin · sdShape + |local w|.
    // (The descent's own condensationTerm4 keeps its hypot estimator —
    // only the signed FIELD is the penalty form.)
    const field = src.slice(
      src.indexOf("float transportSolidField(vec3 p) {"),
      src.indexOf(
        "return best *",
        src.indexOf("float transportSolidField(vec3 p) {"),
      ),
    );
    expect(field).toContain("vec4 q = uInvRotor * vec4(p, uW0);");
    expect(field).toContain("uMapColorSigma[slot].w * sd + abs(local.w)");
    expect(field).toContain("condensation4ShapeSdf(uCondShape[e], local.xyz)");
    expect(field).not.toContain("length(vec2");
  });

  it("refuses the 4D swirl final under the closed-solid backend", () => {
    expect(() =>
      surface4FragmentResolvedFor(
        0,
        0,
        0,
        0,
        emitterShapes,
        0,
        0,
        null,
        1,
        0,
        1,
        1,
      ),
    ).toThrow(/swirl-final lens/);
  });
});

describe("the closed-solid floor corridor (the straight shadow visibility splice)", () => {
  /** An emitter-only condensation union's shapes — the emitter-only
   * admission the backend serves (the signed field IS their union). */
  const emitterShapes: readonly ShapeSpec[] = [
    {
      parts: [
        { primitive: { kind: "box", half: [0.3, 0.3, 0.3] }, combine: "union" },
      ],
    },
  ];

  /** The floor corridor's own slice: from the shadow seed to the floor's
   * albedo line — the corridor, the AO taps and the lighting line, i.e.
   * everything the floor arm shades with. The first `float shadow = 1.0;`
   * is the corridor's (the hit path's own penumbra sits later, in
   * main()), and the albedo line is floor-arm-only. */
  const corridorSlice = (src: string): string =>
    src.slice(
      src.indexOf("float shadow = 1.0;"),
      src.indexOf("vec3 floorAlbedo = uGroundAlbedo;"),
    );

  it("the closed-solid floor corridor's straight shadow visibility", () => {
    const src = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      undefined,
      null,
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      1,
      1,
    );
    // The splice ahead of the ground-plane arm: the corridor's helper,
    // the signed field it reads, and the shared optics body's Fresnel.
    expect(src).toContain("vec3 transportShadowVisibility(");
    expect(src).toContain("float transportSolidField(vec3 p) {");
    expect(src).toContain("vec3 shadowV = transportShadowVisibility(");
    expect(src).toContain("diffuse * shadowV) *");
    expect(src).toContain("dielectricFresnel");
  });

  it("keeps the closed-solid floor corridor gated on condensation emitters", () => {
    // The existing refusal, pinned at this arm: plane + optics + the
    // closed-solid backend without the union the signed field IS.
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        1,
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
        1,
        1,
      ),
    ).toThrow(/needs condensation emitters/);
  });

  it("the estimator corridor stays byte-identical under the corridor fix", () => {
    // Explicit zeros, the optics arm on the estimator backend, and the
    // omitted-argument call: the corridor's slice must not move — the
    // splice only ever adds the closed-solid branch beside it.
    const explicitOff = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      1,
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
      0,
      0,
    );
    const opticsEstimator = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      1,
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
      1,
    );
    const omitted = surfaceFragmentResolvedFor(0, 0, 0, 1);
    const slices = [
      corridorSlice(explicitOff),
      corridorSlice(opticsEstimator),
      corridorSlice(omitted),
    ];
    expect(slices[0]).toBe(slices[1]);
    expect(slices[0]).toBe(slices[2]);
    expect(slices[1]).toBe(slices[2]);
    // The classic scalar penumbra, and no per-channel visibility anywhere.
    expect(slices[0]).toContain("8.0 * d / ts");
    expect(slices[0]).toContain("diffuse * shadow) *");
    expect(slices[0]).not.toContain("shadowV");
    expect(slices[0]).not.toContain("transportShadowVisibility");
  });

  it("one definition of the shared optics body and the signed field", () => {
    const src = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      undefined,
      null,
      emitterShapes,
      false,
      0,
      0,
      0,
      null,
      0,
      0,
      0,
      1,
      1,
    );
    const body = dielectricOpticsSource("glsl");
    // ONE splice of the shared math text and ONE definition of the signed
    // field — both moved ahead of the floor arm they serve, so the
    // corridor reads them and nothing restates them.
    expect(countOccurrences(src, body)).toBe(1);
    expect(countOccurrences(src, "float transportSolidField(vec3 p) {")).toBe(
      1,
    );
    expect(src.indexOf(body)).toBeLessThan(
      src.indexOf("vec3 shadeGroundPlane("),
    );
    expect(src.indexOf("vec3 transportShadowVisibility(")).toBeLessThan(
      src.indexOf("vec3 shadeGroundPlane("),
    );
  });
});

describe("the optical distortion's terminal splice (the GLSL twins)", () => {
  /** An emitter-only condensation union's shapes — the closed-solid
   * admission the backend serves. */
  const emitterShapes: readonly ShapeSpec[] = [
    {
      parts: [
        { primitive: { kind: "box", half: [0.3, 0.3, 0.3] }, combine: "union" },
      ],
    },
  ];

  it("splices the smoothed normal, the slab displacement and the terminal branch under both backends", () => {
    for (const [optics, backend, cond] of [
      [1, 0, null],
      [1, 1, emitterShapes],
    ] as const) {
      const src = surfaceFragmentResolvedFor(
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        undefined,
        null,
        cond,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        optics,
        backend,
      );
      // The emitted body's displacement fn is spliced once — the shared
      // early splice's own count rule.
      const body = dielectricOpticsSource("glsl");
      const bodyAt = src.indexOf(body);
      expect(bodyAt).toBeGreaterThanOrEqual(0);
      expect(src.indexOf(body, bodyAt + body.length)).toBe(-1);
      expect(src).toContain("vec4 dielectricSlabDisplacement(float dx");
      // The smoothed normal taps the backend's own field.
      expect(src).toContain("float transportSmoothedField(vec3 p) {");
      if (backend === 1) {
        expect(src).toContain("return transportSolidField(p);");
      } else {
        expect(src).toContain("return surfaceDE(p, 0.0);");
      }
      // The terminal branch reads the lane's distortion word and the trace
      // call passes it through.
      expect(src).toContain("float distortionO = opticsLane1.y;");
      expect(src).toContain("background,\n          distortionO");
      expect(src).toContain("if (path.exitPresent == 1 && distortion > 0.0) {");
      expect(src).toContain("trans.exitPresent = incidentInGlass ? 1 : 0;");
      expect(src).toContain("refl.exitPresent = 0;");
    }
  });

  it("keeps the optics-off program free of the distortion splice", () => {
    const src = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      1,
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
      0,
      0,
    );
    expect(src).not.toContain("dielectricSlabDisplacement");
    expect(src).not.toContain("transportSmoothedNormal");
    expect(src).not.toContain("exitPresent");
    expect(src).not.toContain("opticsLane1.y");
  });
});

describe("the sphaira arm's table-uniform sizing", () => {
  it("declares and allocates the WIRE's two vec4s per face/term, not the caps", () => {
    // The arm's fold indexes uSphFaces[fi * 2 + 1] over faceCount faces:
    // at the caps that is 2*6 and 2*8 vec4s. Declared 6/8 — sized by the
    // caps, not the wire — every construction over three faces read
    // out-of-bounds uniforms (inert zeros), the scan folded nothing, and
    // the arm rendered empty for every shipped subject while the gate's
    // surfacegl leg settled vacuously. Pin both halves of the contract:
    // the emitted declaration and the allocated value arrays.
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
      0,
      0,
      null,
      0,
      0,
      0,
      0,
      0,
      false,
      0,
      1,
    );
    expect(src).toContain("uniform vec4 uSphFaces[12]");
    expect(src).toContain("uniform vec4 uSphTerms[16]");
    expect(src).toContain("uniform vec4 uSphPieces[2]");
    const material = createSurfaceMaterial();
    expect((material.uniforms.uSphFaces.value as unknown[]).length).toBe(
      SURFACE_SPHAIRA_MAX_FACES * 2,
    );
    expect((material.uniforms.uSphTerms.value as unknown[]).length).toBe(
      SURFACE_SPHAIRA_MAX_TERMS * 2,
    );
  });
});
