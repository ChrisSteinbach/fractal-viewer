import type { Transform, SymmetryParams } from "../../shape/types";
import { mandelboxKifs } from "../../examples/presets-surface";
import {
  surfaceFoldSpherefoldPair,
  surfaceFoldBoxfoldNegPlusAffine,
  withSurfaceBenchPost,
  surfaceFoldParameterizedPair,
  surfaceAffineTetra,
  surfaceAffineTwist,
  surfaceAffineTwistFinal,
  surfaceLensBoxfoldFinal,
  surfaceLensMandelboxFinal,
  surfaceFoldBoxfoldPair,
  surfaceLensSpherefoldFinal,
  surfaceLensParameterizedFinal,
  surfaceLensSwirlFinal,
} from "./surface-systems";
import { gearworks } from "../../examples/presets-compositions";
import type { SurfaceSystemState, SurfaceFrameSystem } from "./surface-device";
import { SURFACE_NO_SYMMETRY, surfaceQueries } from "./surface-queries";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { deHasFolds } from "../../distance/surface-de-query";
import {
  estimateDistance,
  estimateDistanceRefined,
} from "../../distance/surface-de";
import { describeError } from "./page";
import { presetTransforms } from "../../examples/presets-catalog";
import type { SurfaceBenchReporter } from "./surface-bench-context";
import type { SurfaceSectionConfig } from "./surface-config";

export async function prepareIfsFixtures(
  reporter: SurfaceBenchReporter,
  config: SurfaceSectionConfig,
) {
  const { activity, results, render, status } = reporter;

  // ----- Systems + CPU oracle (pure CPU, before any GPU acquisition) -----
  const systemDefs: {
    name: string;
    transforms: Transform[];
    finalTransform?: Transform;
    symmetry?: SymmetryParams;
  }[] = [];
  if (config.systems !== "synthetic") {
    systemDefs.push({ name: "mandelboxKifs", transforms: mandelboxKifs() });
  }
  systemDefs.push(
    { name: "foldSpherefoldPair", transforms: surfaceFoldSpherefoldPair() },
    {
      name: "foldBoxfoldNegPlusAffine",
      transforms: surfaceFoldBoxfoldNegPlusAffine(),
    },
    // The fold's AUTHORED lengths. Appended after the existing
    // fold entries rather than inserted among them: the march-unproject
    // leg falls back to `foldSystems[0]` when mandelboxKifs is excluded
    // (surfaceSystems=synthetic), and that leg's fixture should not change
    // because a new agreement row arrived.
    {
      name: "foldParameterizedPostPair",
      transforms: withSurfaceBenchPost(surfaceFoldParameterizedPair()),
    },
    // M0 — the AFFINE core's systems. Fold-free base maps, so the
    // routing below hands them the refined ladder and its own oracle.
    { name: "affineTetra", transforms: surfaceAffineTetra() },
    {
      name: "affineTwistPostFinal",
      transforms: withSurfaceBenchPost(surfaceAffineTwist()),
      finalTransform: surfaceAffineTwistFinal(),
      symmetry: { order: 3, plane: "xz" },
    },
    // Stage B (M1) — the fold FINAL lens systems. `buildSurfaceDE`
    // turns each fold-carrying final into `de.foldFinal`; the CPU calls
    // below route through `descendLens` on their own, and the M1 leg
    // compiles the kernel with `lens: true` around each system's core.
    {
      name: "lensBoxfoldPostOverAffine",
      transforms: withSurfaceBenchPost(surfaceAffineTetra()),
      finalTransform: surfaceLensBoxfoldFinal(),
    },
    {
      name: "lensMandelboxOverAffine",
      transforms: surfaceAffineTetra(),
      finalTransform: surfaceLensMandelboxFinal(),
    },
    {
      name: "lensOverFold",
      transforms: surfaceFoldBoxfoldPair(),
      finalTransform: surfaceLensSpherefoldFinal(),
    },
    // The lens's own authored lengths, over M0's affine base
    // (see surfaceLensParameterizedFinal's doc for why the lens block is a
    // second, independently-packed site).
    {
      name: "lensParameterizedOverAffine",
      transforms: surfaceAffineTetra(),
      finalTransform: surfaceLensParameterizedFinal(),
    },
    {
      name: "lensSwirlPostOverAffine",
      transforms: withSurfaceBenchPost(surfaceAffineTetra()),
      finalTransform: surfaceLensSwirlFinal(),
    },
    {
      name: "lensSwirlPostOverFold",
      transforms: surfaceFoldBoxfoldPair(),
      finalTransform: surfaceLensSwirlFinal(),
    },
    // Condensation is appended as its own field class. It must not enter the
    // shared affine pipeline below because its gear ShapeSpec is generated
    // into shader source; the dedicated M8 leg compiles that source and
    // reuses the same 700-query oracle/comparator.
    {
      name: "gearworksCondensation",
      transforms: gearworks(),
    },
  );
  const systems: SurfaceSystemState[] = [];
  for (const def of systemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const finalTransform = def.finalTransform ?? null;
      const symmetry = def.symmetry ?? SURFACE_NO_SYMMETRY;
      const de = buildSurfaceDE(def.transforms, finalTransform, symmetry);
      // The DE picks BOTH the kernel core and the CPU oracle, by
      // the same `deHasFolds` test `estimateDistance*` route on. Fold base
      // maps march the wide frontier, pinned against PLAIN
      // `estimateDistance` (refine=false — the estimator that kernel
      // mirrors term for term); fold-free ones march the width-4 refined
      // ladder, pinned against `estimateDistanceRefined`, which is what
      // the affine GLSL marches. Both at cutoff 0.
      const core = deHasFolds(de) ? "fold" : "affine";
      // Lens systems size the uniform-box class from the LENSED visible
      // ball — the set the DE actually describes (M1b's mandelbox lens
      // GROWS the attractor: visR 2.12 vs base R 1.26, so a base-R box
      // would leave the outer sheets unsampled). Pre-lens systems keep
      // `boundingRadius`, freezing their query streams bit-for-bit.
      const queries = surfaceQueries(
        def.transforms,
        de.foldFinal ? de.visibleBoundingRadius : de.boundingRadius,
        finalTransform,
        symmetry,
      );
      const cpu = queries.map((q) =>
        core === "fold"
          ? estimateDistance(de, q, 0)
          : estimateDistanceRefined(de, q, 0),
      );
      systems.push({
        name: def.name,
        core,
        de,
        transforms: def.transforms,
        queries,
        cpu,
      });
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }
  const foldPostSystem = systems.find(
    (system) => system.name === "foldParameterizedPostPair",
  );
  for (const name of ["lensSwirlPostOverAffine", "lensSwirlPostOverFold"]) {
    const lens = systems.find((system) => system.name === name)?.de.foldFinal;
    if (lens?.swirlRadius === undefined || lens.postInvM === null) {
      throw new Error(`required swirl lens fixture ${name} did not build live`);
    }
  }
  const affineFinalPostSystem = systems.find(
    (system) => system.name === "affineTwistPostFinal",
  );
  const productionPostLensSystem = systems.find(
    (system) => system.name === "lensBoxfoldPostOverAffine",
  );
  if (!foldPostSystem?.de.maps.some((map) => map.postInvM !== null)) {
    throw new Error("required Surface fold post fixture did not build live");
  }
  if (
    !affineFinalPostSystem?.de.maps.some((map) => map.postInvM !== null) ||
    affineFinalPostSystem.de.final === null ||
    systemDefs.find((def) => def.name === "affineTwistPostFinal")
      ?.finalTransform?.post === undefined
  ) {
    throw new Error(
      "required Surface affine map/final post fixture did not build live",
    );
  }
  if (
    !productionPostLensSystem?.de.maps.some((map) => map.postInvM !== null) ||
    productionPostLensSystem.de.foldFinal?.postInvM === null ||
    productionPostLensSystem.de.foldFinal?.postInvM === undefined
  ) {
    throw new Error(
      "required production Surface map/lens post fixture did not build live",
    );
  }
  const mandelboxStressSystem = systems.find(
    (system) => system.name === "lensMandelboxOverAffine",
  );
  if (
    mandelboxStressSystem === undefined ||
    mandelboxStressSystem.de.foldFinal === null ||
    mandelboxStressSystem.de.maps.some((map) => map.postInvM !== null) ||
    mandelboxStressSystem.de.foldFinal.postInvM !== null
  ) {
    throw new Error(
      "required unposted Mandelbox lens stress fixture did not build cleanly",
    );
  }

  // Tier 3's mesh field deliberately stays out of `systems`: the direct
  // eval/unproject layouts above freeze the older buffer-only 0..4 binding
  // set, whereas the production renderer owns binding 11's 3D atlas texture.
  // Leg B below is therefore the cleaner end-to-end proof: the shipped Star
  // Foundry target compiles, uploads, marches and shades through that texture,
  // then a strided `surfaceCpuMarchState` run supplies the Surface oracle.
  let meshCondensationSystem: SurfaceFrameSystem | null = null;
  try {
    const transforms = presetTransforms("starFoundry");
    const de = buildSurfaceDE(transforms, null, SURFACE_NO_SYMMETRY);
    if (!de.condensation) {
      throw new Error("Star Foundry did not produce a condensation field");
    }
    meshCondensationSystem = {
      name: "starFoundryMeshCondensation",
      de,
      transforms,
    };
  } catch (e) {
    results.notes.push(`starFoundry mesh frame fixture: ${describeError(e)}`);
  }
  render();
  return { systems, meshCondensationSystem };
}
