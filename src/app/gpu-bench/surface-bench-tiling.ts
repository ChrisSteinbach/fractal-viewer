import { resolveTiling } from "../../shape/tiling";
import { PEACE_SIGN_SHAPE } from "../../shape/shapes";
import type { Vec3, Vec4 } from "../../shape/vec";
import {
  type SurfaceGpu4View,
  packSurface4GpuParams,
  packEscape4GpuParams,
  packEscape4GpuMaps,
} from "../../distance/surface-de-gpu-pack4";
import {
  type SurfaceTilingAbiSpec,
  surfaceFiniteBalloonAbiSpec,
  surfaceFiniteBalloonFrameFixtures,
} from "./surface-tiling-legs";
import {
  packSurfaceGpuParams,
  packEscapeGpuParams,
  packEscapeGpuMaps,
  packBulbGpuParams,
} from "../../distance/surface-de-gpu-pack";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import {
  estimateDistanceRefinedTiled,
  estimateDistanceTiled,
  estimateEscapeDistanceTiled,
  estimateBulbDistanceTiled,
  estimateDistance4RefinedTiled,
  estimateDistance4Tiled,
  estimateEscapeDistance4Tiled,
} from "../../distance/tiling-de";
import { SURFACE_GPU_MAP_VEC4 } from "../../distance/surface-de-gpu-layout";
import { surface4ToleranceR } from "./surface-queries";
import type {
  SurfaceMarchSystem,
  SurfaceSystemState,
  SurfaceEscapeSystemState,
  Surface4SystemState,
  SurfaceEscape4SystemState,
  SurfaceBulbSystemState,
} from "./surface-device";
import { buildSurfaceTilingSymmetryAbiSpecs } from "./tiling-symmetry";
import { surfaceEvalTol } from "./surface-compare";

export function prepareTilingFixtures({
  foldSystems,
  escapeSystems,
  affine4Systems,
  escape4Systems,
  fold4Systems,
  bulbSystems,
  affineSystems,
  swirlSystems,
}: {
  foldSystems: SurfaceSystemState[];
  escapeSystems: SurfaceEscapeSystemState[];
  affine4Systems: Surface4SystemState[];
  escape4Systems: SurfaceEscape4SystemState[];
  fold4Systems: Surface4SystemState[];
  bulbSystems: SurfaceBulbSystemState[];
  affineSystems: SurfaceSystemState[];
  swirlSystems: SurfaceMarchSystem[];
}) {
  // The finite-tiling agreement scenarios are deliberately compact: three
  // named points per core, enough to cross a chamber wall, activate the
  // analytic clip, and make F4's w-bearing fourth root live. They compare
  // against tiling-de.ts after real compile + bind + dispatch. Keeping the
  // params buffers at their exact packer byteLength is also the point — a
  // 4-byte tail fails because WGSL rounds Params to 16-byte alignment.
  const tiling3 = resolveTiling({ group: "b3", clip: PEACE_SIGN_SHAPE })!;
  const tiling4 = resolveTiling({ group: "f4", clip: PEACE_SIGN_SHAPE })!;
  const requireSystem = <T>(family: string, list: readonly T[]): T => {
    const first = list[0];
    if (!first) {
      throw new Error(`finite-tiling ABI fixture is missing ${family}`);
    }
    return first;
  };
  const tilingAffine = requireSystem("affine", affineSystems);
  const tilingFold = requireSystem("fold", foldSystems);
  const tilingEscape = requireSystem("escape", escapeSystems);
  const tilingBulb = requireSystem("bulb", bulbSystems);
  const tilingAffine4 = requireSystem("affine4", affine4Systems);
  const tilingFold4 = requireSystem("fold4", fold4Systems);
  const tilingEscape4 = requireSystem("escape4", escape4Systems);
  const tilingQueries: Vec3[] = (
    [
      [-0.75, 0.4, -0.2], // B3 root 0 is violated: a real chamber crossing.
      [2.5, 1.7, -1.3], // Well outside the Peace-sign clip: clip max is live.
      [0.2, -0.8, 0.9], // F4 root 3 couples this z to the nonzero w below.
    ] as Vec3[]
  ).map((q) => q.map(Math.fround) as Vec3);
  const tilingAffine4View: SurfaceGpu4View = {
    ...tilingAffine4.view4,
    w0: 0.37 * tilingAffine4.de.boundingRadius,
    sliceHalfW: 0,
  };
  const tilingFold4View: SurfaceGpu4View = {
    ...tilingFold4.view4,
    w0: 0.37 * tilingFold4.de.boundingRadius,
    sliceHalfW: 0,
  };
  const tilingEscape4View: SurfaceGpu4View = {
    ...tilingEscape4.view4,
    w0: 0.37 * tilingEscape4.de.boundingRadius,
    sliceHalfW: 0,
  };
  const liftTiling4 = (view: SurfaceGpu4View, q: Vec3): Vec4 => {
    const rot = view.rotor;
    return [0, 1, 2, 3].map(
      (i) =>
        rot[i] * q[0] +
        rot[4 + i] * q[1] +
        rot[8 + i] * q[2] +
        rot[12 + i] * view.w0,
    ) as Vec4;
  };
  const tilingAbiSpecs: SurfaceTilingAbiSpec[] = [
    {
      name: "affine-b3",
      core: "affine",
      tiling: tiling3,
      params: packSurfaceGpuParams(
        tilingAffine.de,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling3,
      ),
      maps: new Float32Array(packSurfaceGpuMaps(tilingAffine.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateDistanceRefinedTiled(tiling3, tilingAffine.de, q),
      ),
      toleranceRadius: tilingAffine.de.boundingRadius,
    },
    {
      name: "fold-b3",
      core: "fold",
      tiling: tiling3,
      params: packSurfaceGpuParams(
        tilingFold.de,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling3,
      ),
      maps: new Float32Array(packSurfaceGpuMaps(tilingFold.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateDistanceTiled(tiling3, tilingFold.de, q),
      ),
      toleranceRadius: tilingFold.de.boundingRadius,
    },
    {
      name: "escape-b3",
      core: "escape",
      tiling: tiling3,
      params: packEscapeGpuParams(
        tilingEscape.de,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling3,
      ),
      maps: new Float32Array(packEscapeGpuMaps(tilingEscape.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateEscapeDistanceTiled(tiling3, tilingEscape.de, q),
      ),
      toleranceRadius: tilingEscape.de.boundingRadius,
    },
    {
      name: "bulb-b3",
      core: "bulb",
      tiling: tiling3,
      params: packBulbGpuParams(
        tilingBulb.de,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling3,
      ),
      // Bulb has no maps declaration; one inert stride satisfies the
      // shared explicit layout, exactly as its full agreement leg does.
      maps: new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateBulbDistanceTiled(tiling3, tilingBulb.de, q),
      ),
      toleranceRadius: tilingBulb.de.boundingRadius,
    },
    {
      name: "affine4-f4",
      core: "affine4",
      tiling: tiling4,
      params: packSurface4GpuParams(
        tilingAffine4.de,
        tilingAffine4View,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling4,
      ),
      maps: new Float32Array(packSurfaceGpuMaps4(tilingAffine4.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateDistance4RefinedTiled(
          tiling4,
          tilingAffine4.de,
          liftTiling4(tilingAffine4View, q),
        ),
      ),
      toleranceRadius: surface4ToleranceR(tilingAffine4.de),
    },
    {
      name: "fold4-f4",
      core: "fold4",
      tiling: tiling4,
      params: packSurface4GpuParams(
        tilingFold4.de,
        tilingFold4View,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling4,
      ),
      maps: new Float32Array(packSurfaceGpuMaps4(tilingFold4.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateDistance4Tiled(
          tiling4,
          tilingFold4.de,
          liftTiling4(tilingFold4View, q),
        ),
      ),
      toleranceRadius: surface4ToleranceR(tilingFold4.de),
    },
    {
      name: "escape4-f4",
      core: "escape4",
      tiling: tiling4,
      params: packEscape4GpuParams(
        tilingEscape4.de,
        tilingEscape4View,
        { itemCount: tilingQueries.length },
        null,
        null,
        tiling4,
      ),
      maps: new Float32Array(packEscape4GpuMaps(tilingEscape4.de)),
      queries: tilingQueries,
      cpu: tilingQueries.map((q) =>
        estimateEscapeDistance4Tiled(
          tiling4,
          tilingEscape4.de,
          liftTiling4(tilingEscape4View, q),
        ),
      ),
      toleranceRadius: tilingEscape4.de.boundingRadius,
    },
  ];

  // The mirrored-lattice twin uses one system-owned resolved block per core:
  // its h derives from that estimator's exact authority radius, so sharing a
  // single 3D/4D object here would itself violate the wire contract. Each
  // three-query row lands on, immediately before, and immediately after an
  // x seam. The 4D views rotate that visible x coordinate into attractor w,
  // making the lattice's fourth folded axis numerically live too.
  const latticeFor = (radius: number) =>
    resolveTiling(
      { kind: "lattice", cellScale: 1.25, clip: PEACE_SIGN_SHAPE },
      radius,
    );
  const latticeQueriesFor = (h: number, radius: number): Vec3[] => {
    const seamEps = h / 32;
    return [h, h - seamEps, h + seamEps].map(
      (x) =>
        [
          Math.fround(x),
          Math.fround(-0.11 * radius),
          Math.fround(0.17 * radius),
        ] as Vec3,
    );
  };
  const latticeView4 = (radius: number): SurfaceGpu4View => ({
    // Proper +90° xw rotation. The packer stores its transpose, so the eval
    // lift maps visible x -> attractor -w and w0 -> attractor x.
    rotor: [0, 0, 0, -1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0],
    w0: 0.2 * radius,
    sliceHalfW: 0,
  });

  const latticeAffine = latticeFor(tilingAffine.de.visibleBoundingRadius);
  const latticeAffineQueries = latticeQueriesFor(
    latticeAffine.h,
    latticeAffine.radius,
  );
  const latticeFold = latticeFor(tilingFold.de.visibleBoundingRadius);
  const latticeFoldQueries = latticeQueriesFor(
    latticeFold.h,
    latticeFold.radius,
  );
  const latticeEscape = latticeFor(tilingEscape.de.boundingRadius);
  const latticeEscapeQueries = latticeQueriesFor(
    latticeEscape.h,
    latticeEscape.radius,
  );
  const latticeBulb = latticeFor(tilingBulb.de.boundingRadius);
  const latticeBulbQueries = latticeQueriesFor(
    latticeBulb.h,
    latticeBulb.radius,
  );
  const latticeAffine4 = latticeFor(tilingAffine4.de.visibleBoundingRadius);
  const latticeAffine4Queries = latticeQueriesFor(
    latticeAffine4.h,
    latticeAffine4.radius,
  );
  const latticeAffine4View = latticeView4(latticeAffine4.radius);
  const latticeFold4 = latticeFor(tilingFold4.de.visibleBoundingRadius);
  const latticeFold4Queries = latticeQueriesFor(
    latticeFold4.h,
    latticeFold4.radius,
  );
  const latticeFold4View = latticeView4(latticeFold4.radius);
  const latticeEscape4 = latticeFor(tilingEscape4.de.boundingRadius);
  const latticeEscape4Queries = latticeQueriesFor(
    latticeEscape4.h,
    latticeEscape4.radius,
  );
  const latticeEscape4View = latticeView4(latticeEscape4.radius);
  const latticeAbiSpecs: SurfaceTilingAbiSpec[] = [
    {
      name: "lattice-affine",
      core: "affine",
      tiling: latticeAffine,
      params: packSurfaceGpuParams(
        tilingAffine.de,
        { itemCount: latticeAffineQueries.length },
        null,
        null,
        latticeAffine,
      ),
      maps: new Float32Array(packSurfaceGpuMaps(tilingAffine.de)),
      queries: latticeAffineQueries,
      cpu: latticeAffineQueries.map((q) =>
        estimateDistanceRefinedTiled(latticeAffine, tilingAffine.de, q),
      ),
      toleranceRadius: latticeAffine.radius,
    },
    {
      name: "lattice-fold",
      core: "fold",
      tiling: latticeFold,
      params: packSurfaceGpuParams(
        tilingFold.de,
        { itemCount: latticeFoldQueries.length },
        null,
        null,
        latticeFold,
      ),
      maps: new Float32Array(packSurfaceGpuMaps(tilingFold.de)),
      queries: latticeFoldQueries,
      cpu: latticeFoldQueries.map((q) =>
        estimateDistanceTiled(latticeFold, tilingFold.de, q),
      ),
      toleranceRadius: latticeFold.radius,
    },
    {
      name: "lattice-escape",
      core: "escape",
      tiling: latticeEscape,
      params: packEscapeGpuParams(
        tilingEscape.de,
        { itemCount: latticeEscapeQueries.length },
        null,
        null,
        latticeEscape,
      ),
      maps: new Float32Array(packEscapeGpuMaps(tilingEscape.de)),
      queries: latticeEscapeQueries,
      cpu: latticeEscapeQueries.map((q) =>
        estimateEscapeDistanceTiled(latticeEscape, tilingEscape.de, q),
      ),
      toleranceRadius: latticeEscape.radius,
    },
    {
      name: "lattice-bulb",
      core: "bulb",
      tiling: latticeBulb,
      params: packBulbGpuParams(
        tilingBulb.de,
        { itemCount: latticeBulbQueries.length },
        null,
        null,
        latticeBulb,
      ),
      maps: new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
      queries: latticeBulbQueries,
      cpu: latticeBulbQueries.map((q) =>
        estimateBulbDistanceTiled(latticeBulb, tilingBulb.de, q),
      ),
      toleranceRadius: latticeBulb.radius,
    },
    {
      name: "lattice-affine4",
      core: "affine4",
      tiling: latticeAffine4,
      params: packSurface4GpuParams(
        tilingAffine4.de,
        latticeAffine4View,
        { itemCount: latticeAffine4Queries.length },
        null,
        null,
        latticeAffine4,
      ),
      maps: new Float32Array(packSurfaceGpuMaps4(tilingAffine4.de)),
      queries: latticeAffine4Queries,
      cpu: latticeAffine4Queries.map((q) =>
        estimateDistance4RefinedTiled(
          latticeAffine4,
          tilingAffine4.de,
          liftTiling4(latticeAffine4View, q),
        ),
      ),
      toleranceRadius: latticeAffine4.radius,
    },
    {
      name: "lattice-fold4",
      core: "fold4",
      tiling: latticeFold4,
      params: packSurface4GpuParams(
        tilingFold4.de,
        latticeFold4View,
        { itemCount: latticeFold4Queries.length },
        null,
        null,
        latticeFold4,
      ),
      maps: new Float32Array(packSurfaceGpuMaps4(tilingFold4.de)),
      queries: latticeFold4Queries,
      cpu: latticeFold4Queries.map((q) =>
        estimateDistance4Tiled(
          latticeFold4,
          tilingFold4.de,
          liftTiling4(latticeFold4View, q),
        ),
      ),
      toleranceRadius: latticeFold4.radius,
    },
    {
      name: "lattice-escape4",
      core: "escape4",
      tiling: latticeEscape4,
      params: packEscape4GpuParams(
        tilingEscape4.de,
        latticeEscape4View,
        { itemCount: latticeEscape4Queries.length },
        null,
        null,
        latticeEscape4,
      ),
      maps: new Float32Array(packEscape4GpuMaps(tilingEscape4.de)),
      queries: latticeEscape4Queries,
      cpu: latticeEscape4Queries.map((q) =>
        estimateEscapeDistance4Tiled(
          latticeEscape4,
          tilingEscape4.de,
          liftTiling4(latticeEscape4View, q),
        ),
      ),
      toleranceRadius: latticeEscape4.radius,
    },
  ];

  // Both dimensions and both inverse-map families, then the posted swirl
  // lens's scalar and paired-stride forms under the same finite union.
  const finiteBalloonBaseSystems: SurfaceMarchSystem[] = [
    tilingAffine,
    tilingFold,
    { ...tilingAffine4, view4: tilingAffine4View },
    { ...tilingFold4, view4: tilingFold4View },
  ];
  const finiteBalloonSpecs: SurfaceTilingAbiSpec[] = [];
  for (const sys of [...finiteBalloonBaseSystems, ...swirlSystems]) {
    const tiling = resolveTiling({ group: "view4" in sys ? "f4" : "b3" })!;
    finiteBalloonSpecs.push(surfaceFiniteBalloonAbiSpec(sys, tiling));
    if (sys.de.foldFinal)
      finiteBalloonSpecs.push(surfaceFiniteBalloonAbiSpec(sys, tiling, true));
  }
  tilingAbiSpecs.push(...finiteBalloonSpecs);
  const finiteBalloonFrames = surfaceFiniteBalloonFrameFixtures();

  const symmetryTiling = buildSurfaceTilingSymmetryAbiSpecs(surfaceEvalTol);
  tilingAbiSpecs.push(...symmetryTiling.finite);
  latticeAbiSpecs.push(...symmetryTiling.lattice);
  return {
    tilingFold,
    tilingEscape,
    tilingAffine4,
    tilingEscape4,
    tilingAbiSpecs,
    latticeFold,
    latticeEscape,
    latticeAffine4,
    latticeEscape4,
    latticeAbiSpecs,
    finiteBalloonSpecs,
    finiteBalloonFrames,
    symmetryTiling,
  };
}
