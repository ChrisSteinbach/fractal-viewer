/**
 * Surface's whole section, leg after leg, and its verdict. What each leg pins, its
 * fixtures and its known false failure: docs/gpu-bench-surface.md.
 */
import { symmetryRotation4 } from "../../shape/affine4";
import { BALLOON_FAR_CAP_RHO } from "../../shape/balloon";
import { balloonBall, buildBalloon } from "../../bounds/balloon-ball";
import { estimateBalloonDistance } from "../../distance/balloon-de";
import { buildBulbDE, estimateBulbDistance } from "../../distance/bulb-de";
import { analyzeBulbSystem } from "../../bounds/bulb-system";
import {
  ESCAPE_LINK_SPHEREFOLD,
  ESCAPE_TIME_ITERATIONS,
  analyzeEscapeSystem,
  buildEscapeDE,
  estimateEscapeDistance,
} from "../../distance/escape-de";
import {
  analyzeEscapeSystem4,
  buildEscapeDE4,
} from "../../distance/escape-de-4d";
import type { EscapeDE4 } from "../../distance/escape-de-4d";
import { buildMengerDE, estimateMengerDistance } from "../../shape/menger-de";
import type { MengerDE } from "../../shape/menger-de";
import { buildMengerDE4 } from "../../shape/menger-de-4d";
import type { MengerDE4 } from "../../shape/menger-de-4d";
import { resolveMengerTwist } from "../../shape/menger-twist";
import type { MengerTwistAuthored } from "../../shape/menger-twist";
import { PRESET_SCHEDULES } from "../../examples/presets-tables";
import { gearworks } from "../../examples/presets-compositions";
import { mandelboxKifs } from "../../examples/presets-surface";
import { pentatope } from "../../examples/presets-flakes";
import { presetTransforms } from "../../examples/presets-catalog";
import { resolveShapeTrap } from "../../shape/shape-trap";
import { PEACE_SIGN_SHAPE } from "../../shape/shapes";
import { defaultSphairahedronInversion } from "../../shape/sphairahedron-construction";
import { resolveSphairahedron } from "../../shape/sphairahedron";
import type { SphairahedronAuthored } from "../../shape/sphairahedron";
import {
  buildSphairahedronDE,
  estimateSphairahedronDistance,
} from "../../distance/sphairahedron-de";
import type { SphairahedronDE } from "../../distance/sphairahedron-de";
import { buildSphairahedronDE4 } from "../../distance/sphairahedron-de-4d";
import type { SphairahedronDE4 } from "../../distance/sphairahedron-de-4d";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { deHasFolds } from "../../distance/surface-de-query";
import {
  estimateDistance,
  estimateDistanceRefined,
} from "../../distance/surface-de";
import { analyzeSurfaceSystem4 } from "../../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import { slabExact4, slabSupported4 } from "../../distance/surface-de-4d";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import {
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_RAY_HIT,
} from "../../distance/surface-de-gpu-layout";
import {
  packBulbGpuParams,
  packEscapeGpuMaps,
  packEscapeGpuParams,
  packSurfaceGpuParams,
} from "../../distance/surface-de-gpu-pack";
import {
  packEscape4GpuMaps,
  packEscape4GpuParams,
  packSurface4GpuParams,
} from "../../distance/surface-de-gpu-pack4";
import {
  packMenger4GpuParams,
  packMengerGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuParams,
  packSphairaGpuTables,
} from "../../distance/surface-de-gpu-pack-subjects";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { surfaceGpuWorkgroupBytes } from "../../distance/surface-de-gpu-options";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import { resolveTiling } from "../../shape/tiling";
import type {
  ResolvedFiniteTiling,
  ResolvedLatticeTiling,
} from "../../shape/tiling";
import {
  estimateBulbDistanceTiled,
  estimateDistance4RefinedTiled,
  estimateDistance4Tiled,
  estimateDistanceRefinedTiled,
  estimateDistanceTiled,
  estimateEscapeDistance4Tiled,
  estimateEscapeDistanceTiled,
} from "../../distance/tiling-de";
import type { TwistAuthored } from "../../shape/twist";
import type { SymmetryParams, Transform } from "../../shape/types";
import type { Vec3, Vec4 } from "../../shape/vec";
import { setSurfaceComputeSchedulePins } from "../../surface/surface-compute-pins";
import {
  SURFACE_CHAOS_ROW_3D,
  SURFACE_CHAOS_ROW_4D,
  surfaceChaosFrameAcceptance,
  surfaceChaosKernelSpec,
  surfaceChaosMarchAcceptance,
  surfaceChaosStateBounds,
} from "./chaos";
import { surfaceCondensationKernelSpec } from "./condensation";
import { runSurfaceEmitterOnlyAgreement } from "./condensation-emitter-only";
import { describeError } from "./page";
import type { ActivityBadge } from "./page";
import {
  SURFACE_ROOT_HIDDEN_MIN_TEETH,
  surfaceRootHiddenEdgeFree,
  surfaceRootHiddenFixtures,
  surfaceRootHiddenKernelSpec,
  surfaceRootHiddenLift,
  surfaceRootHiddenTeeth,
  surfaceRootVisibleTwin,
} from "./root-hidden";
import {
  SURFACE_SCHEDULE_ROW_3D,
  SURFACE_SCHEDULE_ROW_4D,
  surfaceScheduleFrameAcceptance,
  surfaceScheduleKernelSpec,
  surfaceScheduleMarchAcceptance,
} from "./schedule";
import { runSphereInversionBench } from "./sphere-inversion-legs";
import type { SiTimingSubject } from "./sphere-inversion-legs";
import {
  drawSurfaceComputeFrame,
  surfaceLabeledCanvas,
} from "./surface-canvases";
import type { SurfaceSectionDom } from "./surface-canvases";
import {
  SURFACE_AFFINE4_EXCLUDED_CAP,
  SURFACE_FOLD4_EXCLUDED_CAP,
  SURFACE_FOLD4_SLABEXT_TOL_FACTOR,
  cover4ExcludedCap,
  fold4ExcludedCap,
  forwardExclusionBudgetNotes,
  lens4ExcludedCap,
} from "./surface-caps";
import {
  SURFACE_BULB_FLIP_CAP,
  SURFACE_ESCAPE_FLIP_CAP,
  SurfaceDeviceUnreliableError,
  compareSurface4Agreement,
  compareSurfaceAgreement,
  compareSurfaceFold4Agreement,
  compareSurfaceForwardAgreement,
  createSurfaceCanary,
  surfaceEvalTol,
} from "./surface-compare";
import type { SurfaceCanary } from "./surface-compare";
import { surfaceWgFor } from "./surface-config";
import type { SurfaceSectionConfig } from "./surface-config";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  acquireSurfaceDevice,
  buildSurfacePipeline,
  createSurfaceBuffer,
  destroySurface4EvalBuffers,
  destroySurfaceEvalBuffers,
  destroySurfaceForwardEvalBuffers,
  ensureSurface4EvalBuffers,
  ensureSurfaceEvalBuffers,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  surfaceBindGroupLayout,
  surfaceForwardBindGroupLayout,
} from "./surface-device";
import type {
  Surface4SystemState,
  SurfaceBulbSystemState,
  SurfaceEscape4SystemState,
  SurfaceEscapeSystemState,
  SurfaceFrameSystem,
  SurfaceMarchSystem,
  SurfaceSystemState,
} from "./surface-device";
import {
  SURFACE_FRAME_BUDGET_MS,
  SURFACE_FRAME_BUDGET_SW_MS,
  SURFACE_SANITY_HIT_RATE_TOL,
  runSurfaceComputeFrame4Leg,
  runSurfaceComputeFrameEscapeLeg,
  runSurfaceComputeFrameLeg,
  runSurfaceComputeFramePlaneLeg,
  runSurfaceLatticeFrameLeg,
} from "./surface-frame-legs";
import type { SurfaceLatticeFrameSystem } from "./surface-frame-legs";
import {
  SURFACE_UNPROJ_CAP_MS,
  runSurfaceMarchConfig,
  runSurfaceUnprojectLeg,
  summarizeSurfaceMarch,
} from "./surface-march-legs";
import {
  boundaryRingUnstable,
  estimateBulbDistanceF32,
  estimateEscapeDistance4F32,
  estimateEscapeDistanceF32,
  estimateMengerDistance4F32,
  estimateMengerDistanceF32,
  estimateSphaira4ComposedF32,
  estimateSphairahedronDistanceF32,
  forwardQueryStable,
  liftEscape4F32,
} from "./surface-mirrors";
import {
  SURFACE_NO_SYMMETRY,
  affine4Queries,
  bulbQueries,
  escape4Queries,
  escapeQueries,
  estimateEscape4Composed,
  estimateMenger4Composed,
  estimateSphaira4Composed,
  estimateSurface4Composed,
  menger4Queries,
  mengerQueries,
  sphaira4Queries,
  sphairaQueries,
  surface4ComposedQuery,
  surface4QueryStable,
  surface4ToleranceR,
  surfaceQueries,
} from "./surface-queries";
import {
  SURFACE_MARCH_STEPS,
  buildSurfacePose,
  surfaceCpuMarch,
  surfaceRayDir,
  surfaceSanityPixels,
} from "./surface-rays";
import { surfaceTransportAgreementNote } from "./surface-rows";
import type {
  SurfaceDeResults,
  SurfaceGlassDepthPoint,
  SurfaceKernelConfig,
  SurfaceTimingRow,
  SurfaceVariant,
} from "./surface-rows";
import { runSurfaceShadeAbLeg } from "./surface-shade-legs";
import { runSurfaceAff4SweepLeg } from "./surface-sweep-legs";
import {
  COVER4_BOX_KIFS_SHARE,
  surfaceAff4Final,
  surfaceAff4FinalBase,
  surfaceAff4Kaleido,
  surfaceAff4Tetra,
  surfaceAffineTetra,
  surfaceAffineTwist,
  surfaceAffineTwistFinal,
  surfaceCover4BoxKifs,
  surfaceCover4SpherefoldPair,
  surfaceFold4Boxfold,
  surfaceFold4Mandelbox,
  surfaceFold4Parameterized,
  surfaceFoldBoxfoldNegPlusAffine,
  surfaceFoldBoxfoldPair,
  surfaceFoldParameterizedPair,
  surfaceFoldSpherefoldPair,
  surfaceLens4BoxfoldFinal,
  surfaceLens4MandelboxFinal,
  surfaceLensBoxfoldFinal,
  surfaceLensMandelboxFinal,
  surfaceLensParameterizedFinal,
  surfaceLensSpherefoldFinal,
  surfaceLensSwirlBalloonFinal,
  surfaceLensSwirlFinal,
  tiledAlignedPentatope,
  withSurfaceBenchPost,
} from "./surface-systems";
import {
  runSurfaceSwirlBalloonEvalLeg,
  runSurfaceTilingAbiLeg,
  surfaceFiniteBalloonAbiSpec,
  surfaceFiniteBalloonFrameFixtures,
} from "./surface-tiling-legs";
import type { SurfaceTilingAbiSpec } from "./surface-tiling-legs";
import {
  GLASS_ENVELOPE_PREVIEW_LINE_MS,
  runSurfaceTransportEnvelopeLeg,
  type SurfaceTransportEnvelopeInputs,
  surfaceTransportEnvelopeNote,
  surfaceTransportEnvelopeRowFailures,
} from "./surface-transport-envelope";
import { runSurfaceTransportAgreementLegs } from "./surface-transport-legs";
import { buildSurfaceTilingSymmetryAbiSpecs } from "./tiling-symmetry";

/**
 * The section driver: CPU oracles first (no GPU needed), then one device
 * for every GPU leg — the agreement protocol (always), the cross-checks,
 * and the march timing protocol (mandelboxKifs only; auto-skipped on
 * software adapters unless forced). Never throws: unavailable WebGPU is a
 * "skipped" verdict, anything after device acquisition that breaks is a
 * "fail" with the error in `reason`/`notes` — except a device-sanity
 * canary trip, which is the "device-unreliable" verdict: the
 * shared device stopped reproducing its own baseline mid-run, so numeric
 * rows are not evidence either way and the only honest instruction is
 * "rerun on a quiet machine" (see {@link createSurfaceCanary}).
 */
export async function runSurfaceDeSection(
  config: SurfaceSectionConfig,
  dom: SurfaceSectionDom,
  activity: ActivityBadge,
  onUpdate: (results: SurfaceDeResults) => void,
  makeEnvelopeInputs: () => SurfaceTransportEnvelopeInputs,
): Promise<SurfaceDeResults> {
  const results: SurfaceDeResults = {
    verdict: "skipped",
    adapter: null,
    limits: {},
    agreement: [],
    crossChecks: [],
    timing: [],
    notes: [],
  };
  const render = (): void => {
    dom.pre.textContent = JSON.stringify(results, null, 2);
    onUpdate(results);
  };
  const status = (text: string): void => {
    dom.status.textContent = text;
  };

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

  // ----- Scheduled hybrid: shipped Sponge of Ferns, CPU oracle ----------
  // This is deliberately a fixed, must-build fixture rather than another
  // best-effort systemDefs entry. Four affine fern maps plus the twenty
  // affine Menger B maps occupy all 24 physical records, and depth 2 makes
  // both B levels and the B->A boundary live. The schedule-aware chaos-game
  // query cloud samples the composed object rather than A in isolation.
  status(`cpu oracle: ${SURFACE_SCHEDULE_ROW_3D}…`);
  activity.setState("cpu", "Surface scheduled CPU oracle — 3D");
  await new Promise<void>((resolve) => setTimeout(resolve));
  const scheduledTransforms = presetTransforms("spongeOfFerns");
  const scheduledHybrid = PRESET_SCHEDULES.spongeOfFerns?.();
  if (!scheduledHybrid) {
    throw new Error("scheduled Surface bench fixture is missing its schedule");
  }
  const scheduledDe = buildSurfaceDE(
    scheduledTransforms,
    null,
    SURFACE_NO_SYMMETRY,
    { schedule: scheduledHybrid },
  );
  const scheduledSpec = surfaceScheduleKernelSpec(scheduledDe);
  if (scheduledSpec.mapCount + scheduledSpec.scheduleMapCount !== 24) {
    throw new Error(
      `scheduled Surface bench fixture must occupy 24 map records, got ${String(
        scheduledSpec.mapCount + scheduledSpec.scheduleMapCount,
      )}`,
    );
  }
  const scheduledQueries = surfaceQueries(
    scheduledTransforms,
    scheduledDe.boundingRadius,
    null,
    SURFACE_NO_SYMMETRY,
    scheduledHybrid,
  );
  const scheduledSystem: SurfaceSystemState = {
    name: SURFACE_SCHEDULE_ROW_3D,
    core: "affine",
    de: scheduledDe,
    transforms: scheduledTransforms,
    queries: scheduledQueries,
    cpu: scheduledQueries.map((q) =>
      estimateDistanceRefined(scheduledDe, q, 0),
    ),
  };
  render();

  // ----- Graph-directed xaos: shipped isolated Fern | Sponge -----------
  // This is the full 24-map preset, not a synthetic mini-graph. Its chi
  // rows split the fern and sponge into disconnected inverse-chain
  // components, while the chaos-game's sub-orbit re-entry samples both.
  // The spec call is deliberately unconditional: if graph projection ever
  // disappears, the benchmark fails before it can compile a classic kernel.
  status(`cpu oracle: ${SURFACE_CHAOS_ROW_3D}…`);
  activity.setState("cpu", "Surface xaos CPU oracle — 3D");
  await new Promise<void>((resolve) => setTimeout(resolve));
  const chaosTransforms = presetTransforms("fernSponge");
  const chaosDe = buildSurfaceDE(chaosTransforms, null, SURFACE_NO_SYMMETRY);
  const chaosSpec = surfaceChaosKernelSpec(chaosDe);
  if (chaosDe.maps.length !== 24 || chaosSpec.activeStateCount !== 24) {
    throw new Error(
      `xaos Surface bench fixture must expose 24 active maps/states, got ` +
        `${String(chaosDe.maps.length)}/${String(chaosSpec.activeStateCount)}`,
    );
  }
  const chaosQueries = surfaceQueries(chaosTransforms, chaosDe.boundingRadius);
  const chaosSystem: SurfaceSystemState = {
    name: SURFACE_CHAOS_ROW_3D,
    core: "affine",
    de: chaosDe,
    transforms: chaosTransforms,
    queries: chaosQueries,
    cpu: chaosQueries.map((q) => estimateDistanceRefined(chaosDe, q, 0)),
  };
  render();

  // ----- Root visibility: opacity 0 on a map, CPU oracle ----------------
  // Must-build fixtures (root-hidden.ts), each with its own teeth: a row
  // whose queries cannot tell the hidden system from its visible twin would
  // pass with the gate missing on both engines.
  const rootHiddenSystems: SurfaceSystemState[] = [];
  for (const def of surfaceRootHiddenFixtures()) {
    const name = `${def.name}3`;
    status(`cpu oracle: ${name}…`);
    activity.setState("cpu", `Surface root-visibility CPU oracle — ${name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    const symmetry = def.symmetry ?? SURFACE_NO_SYMMETRY;
    const options = def.options ?? {};
    const de = buildSurfaceDE(def.transforms, null, symmetry, options);
    const core = deHasFolds(de) ? "fold" : "affine";
    const estimate =
      core === "fold" ? estimateDistance : estimateDistanceRefined;
    const queries = surfaceQueries(
      def.transforms,
      de.boundingRadius,
      null,
      symmetry,
      options.schedule ?? undefined,
    );
    const cpu = queries.map((q) => estimate(de, q, 0));
    const twin = buildSurfaceDE(
      surfaceRootVisibleTwin(def.transforms),
      null,
      symmetry,
      options,
    );
    const teeth = surfaceRootHiddenTeeth(
      cpu,
      queries.map((q) => estimate(twin, q, 0)),
      (d) => surfaceEvalTol(d, de.boundingRadius),
    );
    results.notes.push(`root visibility ${name}: teeth=${String(teeth)}`);
    if (teeth < SURFACE_ROOT_HIDDEN_MIN_TEETH) {
      throw new Error(`${name} hides too little to test (${String(teeth)})`);
    }
    rootHiddenSystems.push({
      name,
      core,
      de,
      transforms: def.transforms,
      queries,
      cpu,
    });
    render();
  }

  // ----- Escape-time systems: a SEPARATE gate + CPU oracle -----
  // `buildSurfaceDE` refuses these shapes by design (single non-contracting
  // pure-fold map — `analyzeEscapeSystem` is its deliberate complement), so
  // they never enter `systemDefs`/`systems` above and never touch
  // `deHasFolds`/fold/affine routing. Five SINGLE-MAP systems: both fold arms
  // gated solo (boxfold, spherefold), both together (mandelbox), an off-axis
  // rotated/scaled matrix with a negative fold weight, and a second
  // spherefold carrying the live post-affine. The radial-only spherefold is
  // deliberate: the replaced posted Mandelbox fixture put 242/700 queries
  // outside the existing f32-stability gate even after reducing the post.
  // This replacement is a POST-WIRE row, not a second shape census: none of
  // its 700 f64 samples reaches the nominal DE < 0.02 shell. Its first run's
  // 286 exclusions were instead the stale f32 twin documented above; after
  // that twin applies the post, all 700 queries are stable and still compare
  // the GPU's posted result against the independent f64 oracle.
  //
  // THREE MORE SINCE THE CHAIN LANDED, and they are the load-bearing ones
  // for the chain: the orbit CYCLES through the document's transform list,
  // so on any single-map fixture the whole inner step is a no-op and every
  // mutation of it passes (the bulb leg's sigma_max lesson, one level up).
  // So `escChainPair` runs two links whose FOLD KIND, weight and matrix
  // all differ (a kernel that read slot 0 every step, or applied the
  // links in the wrong order, gets a different orbit); `escChainTriple`
  // adds the third fold kind, so both `kind` dispatches are exercised
  // per-link rather than per-system; and `escChainKaleido` is the same
  // pair under a 5-fold kaleidoscope, because the query-space wedge fold
  // is equally a no-op on every unsymmetrised row.
  //
  // AND FOUR CROSS-FAMILY ROWS SINCE THE POWER LINKS (their own block at
  // the end of the list, with the measured exclusion budget that picked
  // their pre-scales): every row above is fold-only, so none of them
  // reaches the two POWER link kinds, the `kind < 4` guard that keeps them
  // out of the fold pair, or the chain-level `logEstimate` flag.
  const escapeSystemDefs: {
    name: string;
    transforms: Transform[];
    seed: number;
    symmetry?: SymmetryParams;
    /** The chain twist (`twist.ts`'s authored block) the DE builds with —
     * absent on every row that predates the field, so the untwisted rows
     * remain the twist legs' controls. */
    twist?: TwistAuthored;
  }[] = [
    {
      name: "escMandelbox",
      seed: 401,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ],
    },
    {
      name: "escBoxfold",
      seed: 402,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 2 }],
        },
      ],
    },
    {
      name: "escSpherefold",
      seed: 403,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ],
    },
    {
      name: "escSpherefoldPost",
      seed: 405,
      transforms: withSurfaceBenchPost([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ]),
    },
    {
      name: "escMandelboxRot",
      seed: 404,
      transforms: [
        {
          id: 0,
          position: [0.2, -0.3, 0.35],
          rotation: [0.3, 0.2, 0.5],
          scale: [1.1, 0.9, 1.2],
          variations: [{ type: "mandelbox", weight: -2.2 }],
        },
      ],
    },
    // The chain rows — escape-chain.harness.ts's own fixtures,
    // which is where their measured bound/step-violation and fill numbers
    // come from.
    {
      name: "escChainPair",
      seed: 406,
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    {
      name: "escChainTriple",
      seed: 407,
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
      ],
    },
    {
      name: "escChainKaleido",
      seed: 408,
      symmetry: { order: 5, plane: "xz" },
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    // The chain whose links carry DIFFERENT fold apparatus from
    // each other. `EscapeLink` holds its own `boxLimit`/`minRadius2`/
    // `fixedRadius2` resolved at build, and the two shader mirrors pack one
    // slot per link — so the case a per-DOCUMENT wire would pass and a
    // per-LINK one must not is exactly this: link 0 a mandelbox at
    // (0.375, 0.5, 0.75), link 1 a boxfold at wall 3. A kernel that read
    // link 0's radii for every step, or hoisted one set out of the cycle,
    // agrees with its oracle on every other escape row here, where the
    // links either share the classic set or there is only one link.
    //
    // Link 1's sphere pair is ABSENT on purpose, and it is the half of the
    // fixture that pins "absent means classic" ACROSS THE WIRE: a boxfold
    // reads no sphere radii, but the link still packs some, and they must
    // arrive as 0.5/1 (0.25/1 squared) rather than as zeros or as link 0's
    // 0.25/0.5. A per-link wire that zero-filled the fields its own fold
    // kind ignores would look correct until a chain mixed kinds.
    {
      name: "escChainParameterized",
      seed: 409,
      transforms: [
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
      ],
    },
    // The CROSS-FAMILY rows. A link may now be one of two POWER
    // maps (`ESCAPE_LINK_BULB` 4, `ESCAPE_LINK_QSQUARE` 5) beside the three
    // folds, and every row above is fold-only — so all four of the
    // feature's moving parts are invisible to them: the kernels' `kind < 4`
    // GUARD (a power kind reaching the fold pair satisfies BOTH `!= 2` and
    // `!= 1` and silently runs both folds — escape-de.ts's EscapeLinkKind
    // doc names that hazard), the two power bodies and their local factors
    // (`8·|y|⁷`, `2·|y|`), and `EscapeDE.logEstimate` on the wire
    // (`escParams.w`, offset 268), which swaps the whole chain's estimate
    // from `r / dr` to the Böttcher form `0.5·r·ln r / dr`. A fold-only
    // chain packs 0 there, so the nine rows above ALSO pin that the flag
    // leaves them bit-identical.
    //
    // The four cover the power kinds in every chain POSITION, which is
    // what a `kind` read from the wrong slot would survive otherwise: the
    // first two put one in the TAIL (a kernel reading the params block's
    // frozen HEAD link for every step runs mandelbox twice and fails),
    // `escChainPowerMid` puts one BETWEEN two folds of different kinds in a
    // 3-cycle (so the guard is exercised per-link rather than per-system,
    // and the fold links' own radii lanes must still arrive intact past a
    // link that reads none), and `escChainBulbPair` is the two-power chain
    // the module doc calls "a genuinely new set" — the only row where a
    // power map is link 0, i.e. the one the head-link ballast agrees with.
    //
    // PRE-SCALES ARE MEASURED, not tuned by eye: a power link is stiff
    // (`escapeLinkStiffnessLimit`), so its `scale` is what keeps the object
    // off both walls — empty on one side, near-solid on the other. Measured
    // on the CPU oracle at these exact parameters (bailout-ball fill /
    // queries the ENSEMBLE classifier excludes of 700 / queries landing in
    // the mix's own `DE < 0.02` boundary shell), against the two fold-only
    // controls:
    //
    //   escMandelbox     (control)  fill 3.42%  excl  58  nearBnd 283
    //   escChainPair     (control)  fill 1.56%  excl  71  nearBnd 281
    //   escChainBulb                fill 7.71%  excl  72  nearBnd 106
    //   escChainQsquare             fill 6.18%  excl  57  nearBnd 285
    //   escChainPowerMid            fill 7.62%  excl   1  nearBnd 144
    //   escChainBulbPair            fill 9.57%  excl  22  nearBnd 300
    //
    // — every row inside `SURFACE_ESCAPE_EXCLUDED_CAP` (140) with room to
    // spare, and three of the four BELOW the fold controls. That is not
    // luck and it is worth writing down: a power orbit escapes
    // super-exponentially, so its membership decision is made in one or two
    // steps and there is far less of the marginal population the ensemble
    // classifier exists to bracket. The prediction going in was the
    // opposite (`8·r⁷` at r ~ 1.2 is ~27x per link against the folds' ~8x),
    // and it is wrong about the CLASSIFIER for the same reason cycling
    // rescued the stiff chains: the query re-enters after every link.
    //
    // HOW THAT TABLE WAS OBTAINED IS THE REUSABLE PART, and the next
    // person adding an escape fixture should start here rather than
    // guessing a parameter and running the GPU six times. The `excluded`
    // column costs NO GPU: `forwardQueryStable` compares this file's f32
    // twin against the f64 oracle and nothing else, so a candidate's
    // exclusion budget — the one number a new forward-orbit row can
    // plausibly fail its cap on — is a pure function of the fixture,
    // computable in about a second per candidate. Sweep the parameter on
    // the CPU, pick, and spend the bench run on the question only a real
    // driver can answer (`failures`, `chaoticFlips`, `maxAbsErr`). The
    // measured runs then confirmed the method rather than merely using
    // it: every `excluded` above came back IDENTICAL from both adapters.
    //
    // AND PICK FOR WHAT THE ROW TESTS, not for the smallest number. The
    // instructive rejection is `mbox2 -> bulb` at pre-scale 0.5: excl 10
    // — the cheapest candidate measured, five rows better than the one
    // shipped — but its object is small enough (fill 3.00%) that the
    // query mix's chord bisection lands only 16 of 700 queries in the
    // `DE < 0.02` shell, against 106 at 0.4. A nearly-free row that
    // samples the far field is worth less than a slightly dearer one that
    // samples the boundary, which is where a distance estimator is
    // actually hard. Pre-scale 0.3 was rejected from the other side (excl
    // 96, fill 25.77% — legal, and a richer object, but 96 of the 140
    // budget spent for it). The same two-sided read picked the others:
    // qsquare 0.4 over 0.5 (fill 6.18% vs 1.30%, nearBnd 285 vs 269, for
    // excl 57 vs 42) and the mid-chain bulb at 0.3 over 0.4 (fill 7.62%
    // vs 2.42% at excl 1 vs 40).
    //
    // AND THE ROWS THEMSELVES, MEASURED ON BOTH ADAPTERS (private w12
    // s2=off wg64, n=700 each; `--display=:0` real Iris Xe / gen-12lp
    // first, the default SwiftShader run second). fail / maxAbs / p99Abs /
    // excluded / verified chaotic flips:
    //
    //   escChainBulb      0  2.98e-6  8.52e-7  72  1  |  0  3.91e-6  9.54e-7  72  0
    //   escChainQsquare   0  7.70e-6  7.42e-7  57  0  |  0  7.70e-6  7.38e-7  57  0
    //   escChainPowerMid  0  2.51e-6  1.00e-6   1  0  |  0  7.43e-6  9.18e-7   1  0
    //   escChainBulbPair  0  1.53e-5  5.27e-6  22  3  |  0  1.74e-5  6.98e-6  22  0
    //
    // Both adapters gate CLEAN on all four, worst flip count 3 against
    // `SURFACE_ESCAPE_FLIP_CAP`'s 7 and worst exclusion 72 against 140, so
    // NO cap moved and none needed to (the cross-family work went in
    // expecting to have to argue for one). `excluded` is
    // adapter-INDEPENDENT by construction — the ensemble classifier is
    // CPU-only — and it duly reads identical in both columns, which is the
    // same cross-adapter identity the escChainKaleido false-failure
    // diagnosis leaned on. The real-Iris run is the one that judges these
    // rows (this file's standing advice for every forward-orbit leg); the
    // SwiftShader run's only failure is the pre-existing, known
    // SwiftShader-only `escChainKaleido` false failure (fail=5, flips=21,
    // maxAbs 1.333), reproduced here bit for bit and untouched by these
    // fixtures.
    {
      name: "escChainBulb",
      seed: 410,
      transforms: [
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
          rotation: [0, 0, 0],
          // The pre-scale IS the parameter here (escape-de.ts's POWER LINKS
          // ARE STIFF table): 0.4 sits mid-range of the measured 0.2-1.0
          // span where this chain renders, at 7.71% ball fill.
          scale: [0.4, 0.4, 0.4],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      name: "escChainQsquare",
      seed: 411,
      transforms: [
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
          rotation: [0, 0, 0],
          scale: [0.4, 0.4, 0.4],
          variations: [{ type: "qsquare", weight: 1 }],
        },
      ],
    },
    {
      name: "escChainPowerMid",
      seed: 412,
      transforms: [
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.3, 0.3, 0.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
      ],
    },
    {
      name: "escChainBulbPair",
      seed: 413,
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "bulb", weight: 1 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          // Rotated, or the two links would be the same map and the row
          // could not tell a cycle from a single map re-applied.
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      // The reference construction's twist on a two-link chain — the
      // offset is load-bearing (the marching ball grows to 4 + |b|, the
      // set shifts), and this row is what a twisted preset would ride.
      name: "escChainTwisted",
      seed: 413,
      twist: {
        rotation: [0, -0.9272952180016122, 0],
        offset: [1.4, 1.4, 1.4],
      },
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
    {
      // Rotation-only — isolates the twist's rotation from its offset, so
      // a flag or lane mixup between them names itself.
      name: "escChainTwistedRotation",
      seed: 414,
      twist: { rotation: [0.5, -0.3, 0.9] },
      transforms: [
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
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "spherefold", weight: 1.2 }],
        },
        {
          id: 2,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: -1.5 }],
        },
      ],
    },
    {
      // The COMMUTING control: origin-centred box folds under a 90-degree
      // z twist — the one twist that reproduces the untwisted estimates
      // on-axis (escape-de.test.ts's certification), so this row reads
      // against escMandelbox-class rows as a no-op-on-the-axis check while
      // staying load-bearing off it.
      name: "escChainTwistedCommuting",
      seed: 415,
      twist: { rotation: [0, 0, Math.PI / 2] },
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 3 }],
        },
        {
          id: 1,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ],
    },
    {
      // Twist under the kaleidoscope: the query wedge fold composes with
      // the per-step twist (the doc's E = g^-1(M) argument holds verbatim),
      // and this row pins the two isometries' order on the wire.
      name: "escChainTwistKaleido",
      seed: 416,
      symmetry: { order: 3, plane: "xz" },
      twist: { rotation: [0.4, 0, 0] },
      transforms: [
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
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
    },
  ];
  const escapeSystems: SurfaceEscapeSystemState[] = [];
  for (const def of escapeSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface escape CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      // The kaleidoscope row carries a symmetry, so both gate
      // and build take the def's own (the others default to order 1,
      // exactly as before).
      const symmetry = def.symmetry;
      const eligibility = analyzeEscapeSystem(def.transforms, null, symmetry);
      if (eligibility.status === "ineligible") {
        results.notes.push(
          `${def.name}: skipped — ${eligibility.reasons.join("; ")}`,
        );
      } else {
        const de = buildEscapeDE(
          def.transforms,
          null,
          symmetry,
          def.twist ?? null,
        );
        const queries = escapeQueries(de, def.seed);
        const cpu64 = queries.map((q) => estimateEscapeDistance(de, q));
        const cpu32 = queries.map((q) => estimateEscapeDistanceF32(de, q));
        const R = de.boundingRadius;
        // The f32-stability gate (compareSurfaceForwardAgreement's doc):
        // only queries the ENSEMBLE classifier (forwardQueryStable — the
        // fround twin at the query plus its six one-ULP neighbors, all
        // agreeing with the f64 oracle) enter the GPU comparison below —
        // MINUS the boundary rings' widening (boundaryRingUnstable's doc):
        // a query whose twin value at 2..8 ULP has already left the f64
        // oracle's tolerance is parked on the estimate's own
        // discontinuity, where every realization coin-flips.
        const escapeEvalF32 = (q: Vec3): number =>
          estimateEscapeDistanceF32(de, q);
        const ensembleStable = cpu64.map((c64, i) =>
          forwardQueryStable(
            escapeEvalF32,
            queries[i],
            c64,
            surfaceEvalTol(c64, R),
          ),
        );
        const boundaryUnstable = cpu64.map(
          (c64, i) =>
            ensembleStable[i] &&
            boundaryRingUnstable(
              escapeEvalF32,
              queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
        );
        const stable = ensembleStable.map((s, i) => s && !boundaryUnstable[i]);
        escapeSystems.push({
          name: def.name,
          de,
          queries,
          cpu64,
          cpu32,
          stable,
          stabilityExcluded: ensembleStable.filter((s) => !s).length,
          boundaryExcluded: boundaryUnstable.filter((b) => b).length,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }
  const escapePostSystem = escapeSystems.find(
    (system) => system.name === "escSpherefoldPost",
  );
  if (
    escapePostSystem?.de.links.length !== 1 ||
    escapePostSystem.de.links[0].kind !== ESCAPE_LINK_SPHEREFOLD ||
    escapePostSystem.de.links[0].postM === null
  ) {
    throw new Error(
      "required post-affine escape fixture escSpherefoldPost did not build live",
    );
  }

  // ----- Escape4 systems: the escape gate's 4D HALF -----------
  // `analyzeEscapeSystem4` is `analyzeEscapeSystem` with the flatness
  // clause removed and a `bulb` refusal added, so these systems are
  // refused by BOTH 3D gates above (each carries a map that reaches out of
  // the `w = 0` slice) and by `analyzeSurfaceSystem4` (they do not all
  // contract) — a fourth separate gate, and therefore a fourth defs list,
  // query generator, state array and leg. They sit here rather than beside
  // the affine4/fold4 fixtures because what they share is the ORBIT, not
  // the dimension: the whole file's forward-orbit machinery
  // (`forwardQueryStable`, `forwardShadowFlipVerified`,
  // `compareSurfaceForwardAgreement`, `ensureSurfaceForwardEvalBuffers`)
  // serves them unchanged.
  //
  // Each def freezes its own view (rotor + `w0`; `sliceHalfW` is always 0
  // — `packEscape4GpuParams` throws otherwise, because a forward orbit
  // cannot thread a segment). SIX systems, each carrying exactly one thing
  // the others cannot see:
  //
  //   esc4ChainWRot          the headline shape — a two-link fold chain
  //                          whose tail link ROTATES into `w` (`xw` 0.35).
  //                          Identity view, so the orbit is the only 4D
  //                          thing in the row.
  //   esc4SpherefoldPost     a single radial fold with the live post plus a
  //                          small xw rotation, so this row pins the forward
  //                          post wire on a genuinely 4D orbit without the
  //                          Mandelbox's f32-chaotic box seams.
  //   esc4ChainQsquare       the FULL quaternion square beside a fold, at a
  //                          nonzero `w` TRANSLATION (the quaternion `k`
  //                          component), under a NON-IDENTITY rotor. The
  //                          only row with `logEstimate` true, so it is
  //                          also the one that pins `esc4Params.x`.
  //   esc4ChainKaleido       an order-5 kaleidoscope in the `xw` PLANE —
  //                          the one thing the 3D leg structurally cannot
  //                          reach (`analyzeEscapeSystem` refuses a
  //                          kaleidoscope that rotates into 4D), and the
  //                          only user of `SYM_PLANE_CODE4`'s six-plane
  //                          code.
  //   esc4ChainSlice         a nonzero `w0` at the IDENTITY rotor.
  //   esc4ChainSliceRot      the same system at a nonzero `w0` AND a
  //                          non-identity rotor — the CROSS term, and not
  //                          redundant: a kernel that added `w0` to the
  //                          lifted `w` component after the rotor instead
  //                          of inside it passes both single-term rows and
  //                          fails only this one (measured, on
  //                          `liftEscape4F32`'s doc).
  //
  // THE FIXTURE PARAMETERS ARE MEASURED, by the cross-family rows' method:
  // `excluded` is a pure function of the fixture and costs NO GPU (the
  // ensemble classifier compares this file's f32 twin against the f64
  // oracle and nothing else), so the budget was swept on the CPU first and
  // the fixtures picked out of it. Bailout-ball fill (`probeEscapeFill4`,
  // the 4-ball) / ensemble exclusions of 700 / queries landing in the
  // mix's own `DE < 0.02` boundary shell, against the 3D controls for
  // scale:
  //
  //   escMandelbox        (3D control)  fill 3.42%  excl  58  nearBnd 283
  //   escChainPair        (3D control)  fill 1.56%  excl  71  nearBnd 281
  //   esc4ChainWRot                     fill 0.66%  excl  78  nearBnd 176
  //   esc4ChainQsquare                  fill 1.73%  excl  58  nearBnd 163
  //   esc4ChainKaleido                  fill 0.68%  excl  69  nearBnd 174
  //   esc4ChainSlice                    fill 0.46%  excl  44  nearBnd 171
  //   esc4ChainSliceRot                 fill 0.46%  excl  70  nearBnd 178
  //
  // — every measured row inside `SURFACE_ESCAPE_EXCLUDED_CAP` (140) with
  // room to spare, and in the same band as the 3D controls. The new posted
  // spherefold replaces a posted parameterized Mandelbox chain that excluded
  // 250/700 even with a smaller post; changing field class preserves the
  // classifier rather than weakening it. Like its 3D twin it is deliberately
  // a POST-WIRE row rather than a boundary-shape datum (0/700 samples below
  // DE 0.02). Omitting its post from the f32 twin produced 290 base-orbit
  // exclusions (117 uniform + 73 bisection + all 100 origin-cluster); applying
  // the post returns it to 0/700 without a special comparator. The existing
  // f64-oracle gate therefore stays unchanged. `esc4ChainQsquare`'s 0.4
  // pre-scale is `escChainQsquare`'s own, re-measured here rather than inherited
  // (0.5 reads fill 0.29%/nearBnd 151, 0.3 reads 8.50%/nearBnd 158 at excl 61).
  const escape4SystemDefs: {
    name: string;
    transforms: Transform[];
    seed: number;
    symmetry?: SymmetryParams;
    /** The chain twist (`twist.ts`'s authored block, SO(4) rows on the
     * 4D wire) — absent on every row that predates the field. */
    twist?: TwistAuthored;
    view4: (de: EscapeDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "esc4ChainWRot",
      seed: 801,
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          // The 4D degree of freedom this whole module exists for: the
          // tail link rotates x toward w, so the orbit leaves the `w = 0`
          // hyperplane even though the query never does.
          w: { rotation: { xw: 0.35 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4SpherefoldPost",
      seed: 802,
      transforms: withSurfaceBenchPost([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          w: { rotation: { xw: 0.12 } },
          variations: [{ type: "spherefold", weight: 2 }],
        },
      ]),
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainQsquare",
      seed: 803,
      transforms: [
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
          rotation: [0, 0, 0],
          // The pre-scale IS the parameter for a power link (escape-de.ts's
          // POWER LINKS ARE STIFF table); the `w` translation is the `k`
          // component the k-sweep measured, and it is what makes this FULL
          // quaternion square rather than its `w = 0` restriction — the
          // orbit's `w` lane is nonzero from the first step.
          scale: [0.4, 0.4, 0.4],
          w: { position: 0.35 },
          variations: [{ type: "qsquare", weight: 1 }],
        },
      ],
      // The non-identity rotor lives on this row because it is the one
      // whose orbit already exercises every `w` lane — a rotor that
      // scrambles the lifted query cannot hide behind a `w`-inert map here.
      view4: () => ({
        rotor: symmetryRotation4("xw", 0.6),
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainKaleido",
      seed: 804,
      // A `w`-PLANE wedge fold: `analyzeEscapeSystem` refuses this outright
      // ("the kaleidoscope rotates into 4D"), so no 3D row can reach
      // `SYM_PLANE_CODE4`'s codes 3..5 or the fold's `w` axis.
      symmetry: { order: 5, plane: "xw" },
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainSlice",
      seed: 805,
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          w: { rotation: { yw: 0.4 }, position: 0.2 },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      // `w0` alone, at the identity rotor — the prologue's other term, on
      // its own so a failure names it.
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "esc4ChainSliceRot",
      seed: 806,
      // Deliberately `esc4ChainSlice`'s system verbatim: the two rows
      // differ in the VIEW alone, which is what makes the pair a
      // controlled A/B on the prologue rather than two unrelated fixtures.
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          w: { rotation: { yw: 0.4 }, position: 0.2 },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: (de) => ({
        rotor: symmetryRotation4("zw", 0.5),
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      // The chain twist one dimension up: the embedded Euler rotation plus
      // a w-plane angle and a fourth offset component, so every lane of
      // the SO(4) wire is live (rows 480..543, offset 544..559, flag
      // esc4Params.y). The offset grows the marching ball exactly as in
      // 3D, and the value body's bailout test reads the repurposed
      // escapeRadius lane.
      name: "esc4ChainTwisted",
      seed: 807,
      twist: {
        rotation: [0.2, -0.4, 0],
        offset: [0.6, 0.6, 0.6],
        w: { rotation: { zw: 0.5 }, offset: 0.2 },
      },
      transforms: [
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
          rotation: [0, (20 * Math.PI) / 180, 0],
          scale: [1, 1, 1],
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      // The twist under the 4D kaleidoscope — the wedge fold composes with
      // the per-step isometry, and this row pins their order on the
      // SYM_PLANE_CODE4 wire.
      name: "esc4ChainTwistKaleido",
      seed: 808,
      symmetry: { order: 3, plane: "yw" },
      twist: { rotation: [0, 0.5, 0], w: { rotation: { yw: 0.3 } } },
      transforms: [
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
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          w: { rotation: { xw: 0.3 } },
          variations: [{ type: "boxfold", weight: 1.6 }],
        },
      ],
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
  ];
  const escape4Systems: SurfaceEscape4SystemState[] = [];
  for (const def of escape4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface escape4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const symmetry = def.symmetry;
      const eligibility = analyzeEscapeSystem4(def.transforms, null, symmetry);
      if (eligibility.status === "ineligible") {
        results.notes.push(
          `${def.name}: skipped — ${eligibility.reasons.join("; ")}`,
        );
      } else {
        const de = buildEscapeDE4(
          def.transforms,
          null,
          symmetry,
          def.twist ?? null,
        );
        const view4 = def.view4(de);
        const queries = escape4Queries(de, view4, def.seed);
        // Both oracles see the query through the SAME view lift the kernel
        // applies — f64 here, f32 in the twin (estimateEscape4Composed's
        // doc). The lift rides INSIDE the f32 closure because the
        // classifier's ULP walks perturb the 3D marched point.
        const cpu64 = queries.map((q) => estimateEscape4Composed(de, view4, q));
        const evalF32 = (q: Vec3): number =>
          estimateEscapeDistance4F32(de, liftEscape4F32(view4, q));
        const cpu32 = queries.map(evalF32);
        const R = de.boundingRadius;
        // The identical ensemble gate the 3D escape leg uses, plus the
        // boundary rings the run that exposed the class demanded
        // (boundaryRingUnstable's doc) — the 4D rows' own outliers read
        // the same bisection-parked shape.
        const ensembleStable = cpu64.map((c64, i) =>
          forwardQueryStable(evalF32, queries[i], c64, surfaceEvalTol(c64, R)),
        );
        const boundaryUnstable = cpu64.map(
          (c64, i) =>
            ensembleStable[i] &&
            boundaryRingUnstable(
              evalF32,
              queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
        );
        const stable = ensembleStable.map((s, i) => s && !boundaryUnstable[i]);
        escape4Systems.push({
          name: def.name,
          de,
          view4,
          queries,
          cpu64,
          cpu32,
          stable,
          stabilityExcluded: ensembleStable.filter((s) => !s).length,
          boundaryExcluded: boundaryUnstable.filter((b) => b).length,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }
  const escape4PostSystem = escape4Systems.find(
    (system) => system.name === "esc4SpherefoldPost",
  );
  if (
    escape4PostSystem?.de.links.length !== 1 ||
    escape4PostSystem.de.links[0].kind !== ESCAPE_LINK_SPHEREFOLD ||
    escape4PostSystem.de.links[0].postM === null ||
    ![3, 7, 11, 12, 13, 14].some(
      (i) => escape4PostSystem.de.links[0].m[i] !== 0,
    )
  ) {
    throw new Error(
      "required post-affine escape4 fixture esc4SpherefoldPost did not build live",
    );
  }

  // ----- Mandelbulb systems: the escape gate's SIBLING -----
  // `analyzeBulbSystem` admits exactly one shape — a lone pure triplex
  // power at weight 1, flat, non-singular, no final, no kaleidoscope — and
  // both `buildSurfaceDE` and `analyzeEscapeSystem` refuse it, so like the
  // escape systems these carry their own defs, query generator and leg.
  // FOUR systems, and the third is the load-bearing one: `dr` seeds at
  // `sigma_max(M)` and its recurrence's trailing term is `+ sigma_max(M)`,
  // so on an IDENTITY or ROTATION map (sigmaMax = 1) dropping either term
  // is a BIT-EXACT no-op that passes the whole suite — the mutation the
  // quaternion-Julia oracle shipped undetected one object over.
  // `bulbScaled` is the uniformly scaled fixture (s = 1.3 > 1) that makes
  // both visible; `bulbRotAniso` additionally separates sigmaMax from
  // sigmaMin (the escape radius reads min, the derivative reads max) under
  // an off-axis M, the deliberately-worst archetype this family's
  // `escMandelboxRot` plays one object over.
  const bulbSystemDefs: {
    name: string;
    transforms: Transform[];
    seed: number;
    /** The chain twist (`twist.ts`'s authored block) the DE builds with —
     * absent on every row that predates the field. */
    twist?: TwistAuthored;
  }[] = [
    {
      name: "bulbClassic",
      seed: 601,
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      name: "bulbOffset",
      seed: 602,
      transforms: [
        {
          id: 0,
          position: [0.35, -0.2, 0.15],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      name: "bulbScaled",
      seed: 603,
      transforms: [
        {
          id: 0,
          position: [0.12, -0.05, 0.08],
          rotation: [0, 0, 0],
          scale: [1.3, 1.3, 1.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      name: "bulbRotAniso",
      seed: 604,
      transforms: [
        {
          id: 0,
          position: [0.2, -0.15, 0.1],
          rotation: [0.3, 0.2, 0.5],
          scale: [1.15, 0.85, 1],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
    {
      // The chain twist on the bulb core — the reference construction's
      // twist (both the rotation and the offset load-bearing: the offset
      // grows the marching ball, the off-axis rotation genuinely deforms
      // the object since the triplex power is only z-equivariant).
      // bulb-de.ts's CHAIN TWIST paragraph is this fixture's design
      // record; the wire rides the frozen final-transform ballast.
      name: "bulbTwisted",
      seed: 605,
      twist: {
        rotation: [0, -0.9272952180016122, 0],
        offset: [1.4, 1.4, 1.4],
      },
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ],
    },
  ];
  const bulbSystems: SurfaceBulbSystemState[] = [];
  for (const def of bulbSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface bulb CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const eligibility = analyzeBulbSystem(def.transforms);
      if (eligibility.status === "ineligible") {
        results.notes.push(
          `${def.name}: skipped — ${eligibility.reasons.join("; ")}`,
        );
      } else {
        const de = buildBulbDE(
          def.transforms,
          null,
          undefined,
          def.twist ?? null,
        );
        const queries = bulbQueries(de, def.seed);
        const cpu64 = queries.map((q) => estimateBulbDistance(de, q));
        const cpu32 = queries.map((q) => estimateBulbDistanceF32(de, q));
        const R = de.boundingRadius;
        // The identical ensemble gate the escape leg uses — the fround
        // twin at the query plus its six one-ULP neighbors, all agreeing
        // with the f64 oracle — PLUS the boundary rings: the twisted-bulb
        // fixture rides the same bisection-parked discontinuity class the
        // escape rows measured, and one classifier across the forward
        // legs is the point (boundaryRingUnstable's doc records the
        // bulb leg's original un-widened verdict and what changed it).
        const bulbEvalF32 = (q: Vec3): number => estimateBulbDistanceF32(de, q);
        const ensembleStable = cpu64.map((c64, i) =>
          forwardQueryStable(
            bulbEvalF32,
            queries[i],
            c64,
            surfaceEvalTol(c64, R),
          ),
        );
        const boundaryUnstable = cpu64.map(
          (c64, i) =>
            ensembleStable[i] &&
            boundaryRingUnstable(
              bulbEvalF32,
              queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
        );
        const stable = ensembleStable.map((s, i) => s && !boundaryUnstable[i]);
        bulbSystems.push({
          name: def.name,
          de,
          queries,
          cpu64,
          cpu32,
          stable,
          stabilityExcluded: ensembleStable.filter((s) => !s).length,
          boundaryExcluded: boundaryUnstable.filter((b) => b).length,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }

  // ----- Menger carve systems (M9/M10): the carve family's own gate -----
  // The twisted mod-Menger's construction — NOT an IFS and NOT a forward
  // orbit, so neither the descent defs (a chaos-game query mix needs an
  // attractor; the placeholder transforms would sample the wrong set) nor
  // the forward machinery (no orbit, no ensemble/ring/flip classifier —
  // the carve is certified sound and its leg gates fail=0 like the
  // descents') applies. One def list per dimension, the resolver-gated
  // build, `mengerQueries`' re-bracketed mix, and the plain comparator.
  const mengerSystemDefs: {
    name: string;
    seed: number;
    twist: MengerTwistAuthored;
  }[] = [
    {
      // The reference construction — 4 levels, the ma rotation, no
      // offset. Every row carries the block explicitly: the kernel's
      // variant block is the construction, so the fixture exercises
      // exactly the wire the app packs.
      name: "mengerCarveReference",
      seed: 701,
      twist: { levels: 4, rotation: [0, -0.9272952180016122, 0] },
    },
    {
      // The capture-era offset — the chunky displaced-carve look, and the
      // twist's b lanes carrying real values.
      name: "mengerCarveOffset",
      seed: 702,
      twist: {
        levels: 4,
        rotation: [0, -0.9272952180016122, 0],
        offset: [1.4, 1.4, 1.4],
      },
    },
    {
      // A general non-axis twist at 5 levels — every Euler axis live.
      name: "mengerCarveCrust",
      seed: 703,
      twist: {
        levels: 5,
        rotation: [0.35, -0.9272952180016122, 0.21],
        offset: [0.4, -0.3, 0.2],
      },
    },
  ];
  const mengerSystems: {
    name: string;
    de: MengerDE;
    queries: Vec3[];
    cpu: number[];
  }[] = [];
  let mengerGateFail = false;
  for (const def of mengerSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface menger CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const resolution = resolveMengerTwist(def.twist);
      if (!resolution.ok) {
        results.notes.push(
          `${def.name}: skipped — ${resolution.reasons.join("; ")}`,
        );
      } else {
        const de = buildMengerDE(resolution.construction);
        const queries = mengerQueries(de, def.seed);
        const cpu = queries.map((q) => estimateMengerDistance(de, q));
        // The f32 twin's own agreement with the f64 oracle — the
        // realization-noise figure the leg's tolerance must dominate. The
        // carve is not chaotic, so a twin row over tolerance is a BUG in
        // the twin or a tolerance-sized discontinuity, not noise.
        const R = de.boundingRadius;
        let twinMaxAbsErr = 0;
        for (let i = 0; i < cpu.length; i++) {
          const err = Math.abs(
            estimateMengerDistanceF32(de, queries[i]) - cpu[i],
          );
          if (err > twinMaxAbsErr) twinMaxAbsErr = err;
          if (err > surfaceEvalTol(cpu[i], R)) {
            mengerGateFail = true;
            results.notes.push(
              `${def.name}: the f32 twin disagrees with the f64 oracle at ` +
                `query ${String(i)} (maxAbs ${err.toExponential(2)}, tol ` +
                `${surfaceEvalTol(cpu[i], R).toExponential(2)})`,
            );
            break;
          }
        }
        results.notes.push(
          `${def.name}: f32 twin realization noise maxAbs ${twinMaxAbsErr.toExponential(2)}`,
        );
        mengerSystems.push({
          name: def.name,
          de,
          queries,
          cpu,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }

  const menger4SystemDefs: {
    name: string;
    seed: number;
    twist: MengerTwistAuthored;
    view4: () => SurfaceGpu4View;
  }[] = [
    {
      // The hyper-Menger at the identity view: the block's own xw twist
      // is the only w-mixing in play.
      name: "menger4CarveReference",
      seed: 711,
      twist: {
        levels: 4,
        rotation: [0, -0.9272952180016122, 0],
        w: { rotation: { xw: 0.3 }, offset: 0 },
      },
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      // The pose rotor turned, the w offset live: the lift AND the
      // construction's fourth-axis degrees of freedom both in play, and
      // the slice gate reading a nonzero |w0|.
      name: "menger4CarveTilted",
      seed: 712,
      twist: {
        levels: 5,
        rotation: [0.2, -0.9272952180016122, 0.1],
        offset: [0.3, 0, 0],
        w: { rotation: { xw: 0.3, yw: -0.2 }, offset: 0.25 },
      },
      view4: () => {
        const m = symmetryRotation4("xw", 0.55);
        return {
          rotor: m,
          w0: 0.3,
          sliceHalfW: 0,
        };
      },
    },
  ];
  const menger4Systems: {
    name: string;
    de: MengerDE4;
    view4: SurfaceGpu4View;
    queries: Vec3[];
    cpu: number[];
  }[] = [];
  let menger4GateFail = false;
  for (const def of menger4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface menger4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const resolution = resolveMengerTwist(def.twist);
      if (!resolution.ok) {
        results.notes.push(
          `${def.name}: skipped — ${resolution.reasons.join("; ")}`,
        );
      } else {
        const de = buildMengerDE4(resolution.construction);
        const view4 = def.view4();
        const queries = menger4Queries(de, view4, def.seed);
        // The COMPOSED oracle: the f64 lift, then the estimator — the
        // exact function the kernel computes (the M3/M7 discipline) — and
        // the f32 twin's own agreement gate, the 3D loop's rule one
        // dimension up.
        const cpu = queries.map((q) => estimateMenger4Composed(de, view4, q));
        const R = de.boundingRadius;
        let twinMaxAbsErr = 0;
        for (let i = 0; i < cpu.length; i++) {
          const err = Math.abs(
            estimateMengerDistance4F32(de, queries[i], view4) - cpu[i],
          );
          if (err > twinMaxAbsErr) twinMaxAbsErr = err;
          if (err > surfaceEvalTol(cpu[i], R)) {
            menger4GateFail = true;
            results.notes.push(
              `${def.name}: the f32 twin disagrees with the f64 oracle at ` +
                `query ${String(i)} (maxAbs ${err.toExponential(2)}, tol ` +
                `${surfaceEvalTol(cpu[i], R).toExponential(2)})`,
            );
            break;
          }
        }
        results.notes.push(
          `${def.name}: f32 twin realization noise maxAbs ${twinMaxAbsErr.toExponential(2)}`,
        );
        menger4Systems.push({
          name: def.name,
          de,
          view4,
          queries,
          cpu,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }

  // ----- Sphaira systems (S1/S2): the sphairahedron family's own gate -----
  // The IIS fold's construction — NOT an IFS, NOT a forward orbit, and not
  // a carve: a pass-restart face scan bounded by the baked cap, so neither
  // the descent defs (no attractor) nor the forward machinery (no orbit,
  // no ensemble/ring/flip classifier) applies. One def list per dimension,
  // the resolver-gated build, `sphairaQueries`' re-bracketed mix, and the
  // plain comparator. The finite fixtures carry EXPLICIT inversion spheres
  // (the family's authored wire — the resolver refuses a finite request
  // without one), the tetra's from the CPU tests' own pinned J and the
  // cube's the reflected-reference first candidate.
  const sphairaSystemDefs: {
    name: string;
    seed: number;
    block: () => SphairahedronAuthored;
  }[] = [
    {
      // The infinite tetra: the analytic plane anchor's own family, one
      // ball + three walls, the scan's shortest face list.
      name: "sphairaTetraReference",
      seed: 801,
      block: () => ({ family: "tetra333" }),
    },
    {
      // The finite tetra: every face maps to a sphere or a plane, and the
      // J.c neighborhood's measured softness (~3e-3 within 0.03 of the
      // centre) is IN the mix — the query generator brackets against the
      // oracle, so the shell lands wherever the set is.
      name: "sphairaTetraFinite",
      seed: 802,
      block: () => ({
        family: "tetra333",
        inversion: { cx: 0.5, cy: 3, cz: 0, r: 1.3 },
      }),
    },
    {
      // The finite cube: three balls + three walls in the reference's
      // interleaved scan order, the reflected-reference J (the picker's
      // documented FIRST CANDIDATE — the presets child pins the picker's
      // own J's; the leg exercises the wire, not the presentation).
      name: "sphairaCubeFinite",
      seed: 803,
      block: () => {
        const infinite = resolveSphairahedron({
          family: "cube1",
          za: 0.5,
          zb: 1.0,
        });
        if (!infinite.ok) {
          throw new Error(infinite.reasons.join("; "));
        }
        const j = defaultSphairahedronInversion(infinite.construction);
        if (!j) {
          throw new Error("the reflected-reference rule needs three balls");
        }
        return {
          family: "cube1",
          za: 0.5,
          zb: 1.0,
          inversion: { cx: j.c[0], cy: j.c[1], cz: j.c[2], r: j.r },
        };
      },
    },
  ];
  const sphairaSystems: {
    name: string;
    de: SphairahedronDE;
    queries: Vec3[];
    cpu: number[];
  }[] = [];
  let sphairaGateFail = false;
  for (const def of sphairaSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface sphaira CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const resolution = resolveSphairahedron(def.block());
      if (!resolution.ok) {
        results.notes.push(
          `${def.name}: skipped — ${resolution.reasons.join("; ")}`,
        );
      } else {
        const de = buildSphairahedronDE(resolution.construction);
        const queries = sphairaQueries(de, def.seed);
        const cpu = queries.map((q) => estimateSphairahedronDistance(de, q));
        // The f32 twin's own agreement with the f64 oracle — the
        // realization-noise figure the leg's tolerance must dominate. The
        // scan fold is deterministic, so a twin row over tolerance is a
        // discontinuity-sized rounding event, not noise.
        const R = de.boundingRadius;
        let twinMaxAbsErr = 0;
        for (let i = 0; i < cpu.length; i++) {
          const err = Math.abs(
            estimateSphairahedronDistanceF32(de, queries[i]) - cpu[i],
          );
          if (err > twinMaxAbsErr) twinMaxAbsErr = err;
          if (err > surfaceEvalTol(cpu[i], R)) {
            sphairaGateFail = true;
            results.notes.push(
              `${def.name}: the f32 twin disagrees with the f64 oracle at ` +
                `query ${String(i)} (maxAbs ${err.toExponential(2)}, tol ` +
                `${surfaceEvalTol(cpu[i], R).toExponential(2)})`,
            );
            break;
          }
        }
        results.notes.push(
          `${def.name}: f32 twin realization noise maxAbs ${twinMaxAbsErr.toExponential(2)}`,
        );
        sphairaSystems.push({
          name: def.name,
          de,
          queries,
          cpu,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }

  const sphaira4SystemDefs: {
    name: string;
    seed: number;
    block: SphairahedronAuthored;
    view4: () => SurfaceGpu4View;
  }[] = [
    {
      // The tetra lift at the identity view: the walls leave w untouched,
      // so the slice gate reads w0 = 0 and the fold is the 3D one's
      // vec4 realization.
      name: "sphaira4TetraReference",
      seed: 811,
      block: { family: "tetra4" },
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      // The pose rotor turned, the slice plane off-centre: the lift AND
      // the 4D ball's fourth-axis degrees of freedom both in play, and the
      // slice gate reading a nonzero |w0| (the slice-adjusted march ball).
      name: "sphaira4TetraTilted",
      seed: 812,
      block: {
        family: "tetra4",
        inversion: { cx: 0.5, cy: 3, cz: 0, cw: 0, r: 1.3 },
      },
      view4: () => {
        const m = symmetryRotation4("xw", 0.55);
        return {
          rotor: m,
          w0: 0.3,
          sliceHalfW: 0,
        };
      },
    },
  ];
  const sphaira4Systems: {
    name: string;
    de: SphairahedronDE4;
    view4: SurfaceGpu4View;
    queries: Vec3[];
    cpu: number[];
  }[] = [];
  let sphaira4GateFail = false;
  for (const def of sphaira4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface sphaira4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    try {
      const resolution = resolveSphairahedron(def.block);
      if (!resolution.ok) {
        results.notes.push(
          `${def.name}: skipped — ${resolution.reasons.join("; ")}`,
        );
      } else {
        const de = buildSphairahedronDE4(resolution.construction);
        const view4 = def.view4();
        const queries = sphaira4Queries(de, view4, def.seed);
        // The COMPOSED oracle: the f64 lift, then the estimator — the
        // exact function the kernel computes (the M3/M7 discipline) — and
        // the f32 twin's own agreement gate, the 3D loop's rule one
        // dimension up.
        const cpu = queries.map((q) => estimateSphaira4Composed(de, view4, q));
        const R = de.boundingRadius;
        let twinMaxAbsErr = 0;
        for (let i = 0; i < cpu.length; i++) {
          const err = Math.abs(
            estimateSphaira4ComposedF32(de, queries[i], view4) - cpu[i],
          );
          if (err > twinMaxAbsErr) twinMaxAbsErr = err;
          if (err > surfaceEvalTol(cpu[i], R)) {
            sphaira4GateFail = true;
            results.notes.push(
              `${def.name}: the f32 twin disagrees with the f64 oracle at ` +
                `query ${String(i)} (maxAbs ${err.toExponential(2)}, tol ` +
                `${surfaceEvalTol(cpu[i], R).toExponential(2)})`,
            );
            break;
          }
        }
        results.notes.push(
          `${def.name}: f32 twin realization noise maxAbs ${twinMaxAbsErr.toExponential(2)}`,
        );
        sphaira4Systems.push({
          name: def.name,
          de,
          view4,
          queries,
          cpu,
        });
      }
    } catch (e) {
      results.notes.push(`${def.name}: skipped — ${describeError(e)}`);
    }
    render();
  }

  // ----- Affine4 (4D) systems (M3): a THIRD separate gate -----
  // `buildSurfaceDE` has no 4D shape at all — these systems live behind
  // `analyzeSurfaceSystem4`/`buildSurfaceDE4` and the kernel's view lift,
  // so like the escape leg they carry their own defs, query generator,
  // comparator and (M3 below) leg. Each def freezes its own view (rotor +
  // w0 + sliceHalfW), built AFTER the DE so w0/h can scale from the probed
  // radius; together the four cover the pure DE at the identity view, the
  // 4D double-rotation sector sweep at a nonzero w0, the 4D final
  // lens under a w-mixing pose rotor, and the slab query (every
  // ext register live). `symmetryRotation4` mints the pose rotors: any
  // proper rotation works, and that constructor is already convention-safe
  // (PLANE_SIGN) and in the import set.
  const affine4SystemDefs: {
    name: string;
    seed: number;
    transforms: Transform[];
    finalTransform?: Transform;
    symmetry?: SymmetryParams;
    view4: (de: SurfaceDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "aff4Tetra",
      seed: 501,
      transforms: surfaceAff4Tetra(),
      view4: () => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "aff4Kaleido",
      seed: 502,
      transforms: surfaceAff4Kaleido(),
      symmetry: { order: 3, plane: "xz", twist: 1 },
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "aff4PostFinal",
      seed: 503,
      transforms: withSurfaceBenchPost(surfaceAff4FinalBase()),
      finalTransform: surfaceAff4Final(),
      view4: () => ({
        rotor: symmetryRotation4("xw", 0.7),
        w0: 0,
        sliceHalfW: 0,
      }),
    },
    {
      name: "aff4Slab",
      seed: 504,
      transforms: withSurfaceBenchPost(surfaceAff4Tetra()),
      view4: (de) => ({
        rotor: symmetryRotation4("yw", 0.55),
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0.1 * de.boundingRadius,
      }),
    },
  ];
  const affine4Systems: Surface4SystemState[] = [];
  for (const def of affine4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface affine4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    // Def-time eligibility gate — a THROW, deliberately NOT the fold/escape
    // loops' note-and-skip: these are fixed fixtures, so an ineligible one
    // is a bench bug, and a leg quietly running on fewer systems would keep
    // passing while pinning less. Same reasoning for the absent try/catch
    // around the build/oracle calls below — any throw here surfaces as a
    // fatal `__BENCH_ERROR__`, never a degraded green run.
    const eligibility = analyzeSurfaceSystem4(
      def.transforms,
      def.finalTransform ?? null,
    );
    if (eligibility.status === "ineligible") {
      throw new Error(
        `affine4 bench fixture ${def.name} is ineligible: ` +
          eligibility.reasons.join("; "),
      );
    }
    const de = buildSurfaceDE4(
      def.transforms,
      def.finalTransform ?? null,
      def.symmetry ?? SURFACE_NO_SYMMETRY,
    );
    const view4 = def.view4(de);
    const queries = affine4Queries(de, view4, def.seed);
    const cpu = queries.map((q) => estimateSurface4Composed(de, view4, q));
    // The oracle-continuity gate (surface4QueryStable's doc): only queries
    // whose f64 oracle is flat across the ±1-ULP neighbor grid enter the
    // GPU comparison below — the M2 loop's stability idiom, one estimator
    // class over.
    const R = surface4ToleranceR(de);
    const stable = cpu.map((c, i) =>
      surface4QueryStable(de, view4, queries[i], c, surfaceEvalTol(c, R)),
    );
    affine4Systems.push({
      name: def.name,
      de,
      view4,
      transforms: def.transforms,
      queries,
      cpu,
      stable,
    });
    render();
  }
  const aff4PostFinalSystem = affine4Systems.find(
    (system) => system.name === "aff4PostFinal",
  );
  const aff4SlabSystem = affine4Systems.find(
    (system) => system.name === "aff4Slab",
  );
  if (
    !aff4PostFinalSystem?.de.maps.some((map) => map.postInvM !== null) ||
    aff4PostFinalSystem.de.final === null ||
    affine4SystemDefs.find((def) => def.name === "aff4PostFinal")
      ?.finalTransform?.post === undefined
  ) {
    throw new Error("required affine4 map/final post fixture is not live");
  }
  if (
    !aff4SlabSystem?.de.maps.some((map) => map.postInvM !== null) ||
    !(aff4SlabSystem.view4.sliceHalfW > 0)
  ) {
    throw new Error("required affine4 post+slab fixture is not live");
  }

  // The same shipped fixture flat-lifted to 4D. Identity rotor, w0=0 and
  // zero slab thickness make this a direct 3D-to-4D lift while still
  // executing affine4's schedule-aware descent and packing contracts.
  status(`cpu oracle: ${SURFACE_SCHEDULE_ROW_4D}…`);
  activity.setState("cpu", "Surface scheduled CPU oracle — flat 4D");
  await new Promise<void>((resolve) => setTimeout(resolve));
  const scheduledDe4 = buildSurfaceDE4(
    scheduledTransforms,
    null,
    SURFACE_NO_SYMMETRY,
    { schedule: scheduledHybrid },
  );
  const scheduledSpec4 = surfaceScheduleKernelSpec(scheduledDe4);
  if (scheduledSpec4.mapCount + scheduledSpec4.scheduleMapCount !== 24) {
    throw new Error(
      `scheduled flat-4D Surface bench fixture must occupy 24 map records, got ${String(
        scheduledSpec4.mapCount + scheduledSpec4.scheduleMapCount,
      )}`,
    );
  }
  const scheduledView4: SurfaceGpu4View = {
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    w0: 0,
    sliceHalfW: 0,
  };
  // Reuse the 3D row's schedule-aware cloud queries verbatim. This makes
  // the row a controlled dimensional-parity check at the exact same f32
  // points, while avoiding affine4Queries' deliberately ULP-tight boundary
  // bisections: with 20 outer B maps those engineered points densely park
  // on beam-selection discontinuities, where pointwise f32/f64 comparison
  // is not a meaningful kernel-accuracy question. The 3D scheduled march
  // leg separately gates the actual near-surface ray trajectory.
  const scheduledQueries4 = scheduledQueries;
  const scheduledCpu4 = scheduledQueries4.map((q) =>
    estimateSurface4Composed(scheduledDe4, scheduledView4, q),
  );
  const scheduledR4 = surface4ToleranceR(scheduledDe4);
  const scheduledSystem4: Surface4SystemState = {
    name: SURFACE_SCHEDULE_ROW_4D,
    de: scheduledDe4,
    view4: scheduledView4,
    transforms: scheduledTransforms,
    queries: scheduledQueries4,
    cpu: scheduledCpu4,
    stable: scheduledCpu4.map((c, i) =>
      surface4QueryStable(
        scheduledDe4,
        scheduledView4,
        scheduledQueries4[i],
        c,
        surfaceEvalTol(c, scheduledR4),
      ),
    ),
  };
  render();

  // Flat 4D lift of the identical graph and the identical 3D f32 queries.
  // Reusing the query set keeps this a controlled dimensional-parity row
  // and avoids moving boundary probes onto a different beam-selection seam.
  status(`cpu oracle: ${SURFACE_CHAOS_ROW_4D}…`);
  activity.setState("cpu", "Surface xaos CPU oracle — flat 4D");
  await new Promise<void>((resolve) => setTimeout(resolve));
  const chaosDe4 = buildSurfaceDE4(chaosTransforms, null, SURFACE_NO_SYMMETRY);
  const chaosSpec4 = surfaceChaosKernelSpec(chaosDe4);
  if (chaosDe4.maps.length !== 24 || chaosSpec4.activeStateCount !== 24) {
    throw new Error(
      `xaos flat-4D Surface bench fixture must expose 24 active maps/states, got ` +
        `${String(chaosDe4.maps.length)}/${String(chaosSpec4.activeStateCount)}`,
    );
  }
  const chaosView4: SurfaceGpu4View = {
    rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    w0: 0,
    sliceHalfW: 0,
  };
  const chaosQueries4 = chaosQueries;
  const chaosCpu4 = chaosQueries4.map((q) =>
    estimateSurface4Composed(chaosDe4, chaosView4, q),
  );
  const chaosR4 = surface4ToleranceR(chaosDe4);
  const chaosSystem4: Surface4SystemState = {
    name: SURFACE_CHAOS_ROW_4D,
    de: chaosDe4,
    view4: chaosView4,
    transforms: chaosTransforms,
    queries: chaosQueries4,
    cpu: chaosCpu4,
    stable: chaosCpu4.map((c, i) =>
      surface4QueryStable(
        chaosDe4,
        chaosView4,
        chaosQueries4[i],
        c,
        surfaceEvalTol(c, chaosR4),
      ),
    ),
  };
  render();

  // The root-visibility fixtures one dimension up, at a nonzero slice of a
  // live w lift.
  const rootHiddenSystems4: Surface4SystemState[] = [];
  for (const [index, def] of surfaceRootHiddenFixtures().entries()) {
    const name = `${def.name}4`;
    status(`cpu oracle: ${name}…`);
    activity.setState("cpu", `Surface root-visibility CPU oracle — ${name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    const transforms = surfaceRootHiddenLift(def.transforms);
    const symmetry = def.symmetry ?? SURFACE_NO_SYMMETRY;
    const options = def.options ?? {};
    const de = buildSurfaceDE4(transforms, null, symmetry, options);
    const refined = !deHasFolds4(de);
    const view4: SurfaceGpu4View = {
      rotor: symmetryRotation4("xw", 0.3),
      w0: 0.05 * de.boundingRadius,
      sliceHalfW: 0,
    };
    const queries = affine4Queries(de, view4, 541 + index, refined);
    const cpu = queries.map((q) =>
      estimateSurface4Composed(de, view4, q, refined),
    );
    const twin = buildSurfaceDE4(
      surfaceRootVisibleTwin(transforms),
      null,
      symmetry,
      options,
    );
    const R = surface4ToleranceR(de);
    const teeth = surfaceRootHiddenTeeth(
      cpu,
      queries.map((q) => estimateSurface4Composed(twin, view4, q, refined)),
      (d) => surfaceEvalTol(d, R),
    );
    results.notes.push(`root visibility ${name}: teeth=${String(teeth)}`);
    if (teeth < SURFACE_ROOT_HIDDEN_MIN_TEETH) {
      throw new Error(`${name} hides too little to test (${String(teeth)})`);
    }
    rootHiddenSystems4.push({
      name,
      de,
      view4,
      transforms,
      queries,
      cpu,
      stable: cpu.map(
        (c, i) =>
          surface4QueryStable(
            de,
            view4,
            queries[i],
            c,
            surfaceEvalTol(c, R),
            refined,
          ) &&
          surfaceRootHiddenEdgeFree(queries[i], c, surfaceEvalTol(c, R), (p) =>
            estimateSurface4Composed(de, view4, p, refined),
          ),
      ),
    });
    render();
  }

  // M4: the FOLD4 core's own fixed fixture family — the same
  // "def-time eligibility gate throws" idiom as affine4SystemDefs above,
  // for the same reason (fixed fixtures; an ineligible one is a bench bug).
  // Four systems (a fifth for the authored lengths — see its own comment
  // below), each `surfaceFold4Boxfold`/`surfaceFold4Mandelbox`
  // (`surface-de-4d.fixture.ts`'s own fixtures verbatim, so bench and CPU
  // tests pin the identical systems) under a different view/symmetry: the
  // pure DE at a nonzero w0 (fold4Boxfold), the widest fold class at the
  // same view (fold4Mandelbox, 243 branches per map), the 4D kaleidoscope
  // sweep through fold branches (fold4Kaleido), and the slab query
  // threaded through them (fold4Slab, every ext register live). `null`
  // finalTransform always — fold4 FINAL lenses are the LATER phase, out of
  // this cut (surface-de-gpu.ts's module doc).
  const fold4SystemDefs: {
    name: string;
    seed: number;
    transforms: Transform[];
    symmetry?: SymmetryParams;
    view4: (de: SurfaceDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "fold4Boxfold",
      seed: 521,
      transforms: surfaceFold4Boxfold(),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "fold4Mandelbox",
      seed: 522,
      transforms: surfaceFold4Mandelbox(),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "fold4Kaleido",
      seed: 523,
      transforms: surfaceFold4Boxfold(),
      symmetry: { order: 3, plane: "zw", twist: 1 },
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "fold4Slab",
      seed: 524,
      transforms: withSurfaceBenchPost(surfaceFold4Boxfold()),
      view4: (de) => ({
        rotor: symmetryRotation4("yw", 0.55),
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0.1 * de.boundingRadius,
      }),
    },
    // The fold's AUTHORED lengths one dimension up (see
    // surfaceFold4Parameterized's doc), plus the family's live post-affine
    // coverage. Viewed at the same nonzero w0 as fold4Boxfold/fold4Mandelbox
    // above.
    {
      name: "fold4ParameterizedPost",
      seed: 525,
      transforms: withSurfaceBenchPost(surfaceFold4Parameterized()),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.2 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
  ];
  const fold4Systems: Surface4SystemState[] = [];
  for (const def of fold4SystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface fold4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    // Same def-time-throw idiom as affine4SystemDefs above, plus a
    // fold-shape assertion: a fixture that regressed to no fold maps would
    // otherwise silently pass through estimateDistance4's plain-affine
    // path and pin nothing about descendFold4.
    const eligibility = analyzeSurfaceSystem4(def.transforms, null);
    if (eligibility.status === "ineligible") {
      throw new Error(
        `fold4 bench fixture ${def.name} is ineligible: ` +
          eligibility.reasons.join("; "),
      );
    }
    const de = buildSurfaceDE4(
      def.transforms,
      null,
      def.symmetry ?? SURFACE_NO_SYMMETRY,
    );
    if (!deHasFolds4(de)) {
      throw new Error(`fold4 bench fixture ${def.name} has no fold maps`);
    }
    const view4 = def.view4(de);
    // refined=false throughout: fold4 mirrors descendFold4's refine=FALSE
    // path, so both the query mix's boundary bisection and the CPU oracle
    // values below use the PLAIN estimateDistance4
    // (estimateSurface4Composed's doc).
    const queries = affine4Queries(de, view4, def.seed, false);
    const cpu = queries.map((q) =>
      estimateSurface4Composed(de, view4, q, false),
    );
    const R = surface4ToleranceR(de);
    const stable = cpu.map((c, i) =>
      surface4QueryStable(
        de,
        view4,
        queries[i],
        c,
        surfaceEvalTol(c, R),
        false,
      ),
    );
    fold4Systems.push({
      name: def.name,
      de,
      view4,
      transforms: def.transforms,
      queries,
      cpu,
      stable,
    });
    render();
  }
  for (const required of ["fold4Slab", "fold4ParameterizedPost"]) {
    const system = fold4Systems.find(
      (candidate) => candidate.name === required,
    );
    if (
      !system?.de.maps.some((map) => map.postInvM !== null) ||
      (required === "fold4Slab" && !(system.view4.sliceHalfW > 0))
    ) {
      throw new Error(`required fold4 post fixture ${required} is not live`);
    }
  }

  // The 4D LENS fixture family (M5 below) — a fold FINAL
  // over the affine4/fold4 fixtures' own base shapes, `descendLens4`'s
  // branch sweep exercised one dimension up. Same "def-time eligibility
  // gate throws" idiom as affine4SystemDefs/fold4SystemDefs above (fixed
  // fixtures; an ineligible one is a bench bug, not a leg quietly running
  // short). The base for the affine-ladder trio is `pentatope()` —
  // `surface-de-4d-fold.test.ts`'s lens suite uses it throughout ("Base
  // transforms are pentatope() ... 4D's analogue of 3D's
  // sierpinskiTetrahedron() base"), so bench and CPU tests pin the same
  // lensed systems, exactly like `fold4Boxfold` already pins
  // `pureBoxfoldPair4` verbatim.
  //
  // Three systems wrap the REFINED affine4 ladder: `pentatope()` carries no
  // fold maps of its own (`deHasFolds4` false), so `descendLens4`'s root
  // descents run the plain ladder and the lens mirrors
  // `estimateDistance4Refined` — `lens4BoxPostOverAffine` (the posted
  // boxfold lens over a posted base at the shipped identity-rotor view),
  // `lens4MandelboxOverAffine` (the unposted 243-branch mandelbox lens fan,
  // this leg's widest per-query branch count), and `lens4Slab` (the SAME
  // boxfold lens re-viewed through
  // `aff4Slab`'s exact slab — boxfold-only on both the base, trivially
  // true here, and the lens keeps `slabExact4` true, so the slab's
  // segment machinery rides through the lens too). The fourth,
  // `lens4BoxOverFold`, wraps the FOLD frontier instead: the same boxfold
  // lens over `fold4Boxfold`'s own pair (`pureBoxfoldPair4`, fold maps at
  // the base), so `descendLens4`'s root descents route through
  // `descendFold4` and the lens mirrors PLAIN `estimateDistance4` — the
  // M4 fold row's estimator, one lens over.
  const lens4AffineSystemDefs: {
    name: string;
    seed: number;
    transforms: Transform[];
    finalTransform: Transform;
    view4: (de: SurfaceDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "lens4BoxPostOverAffine",
      seed: 541,
      transforms: withSurfaceBenchPost(pentatope()),
      finalTransform: surfaceLens4BoxfoldFinal(),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "lens4MandelboxOverAffine",
      seed: 542,
      transforms: pentatope(),
      finalTransform: surfaceLens4MandelboxFinal(),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "lens4Slab",
      seed: 543,
      transforms: pentatope(),
      finalTransform: surfaceLens4BoxfoldFinal(),
      view4: (de) => ({
        rotor: symmetryRotation4("yw", 0.55),
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0.1 * de.boundingRadius,
      }),
    },
    {
      name: "lens4SwirlPostOverAffine",
      seed: 544,
      transforms: withSurfaceBenchPost(pentatope()),
      finalTransform: surfaceLensSwirlFinal(true),
      view4: (de) => ({
        rotor: symmetryRotation4("xw", 0.4),
        w0: 0.08 * de.visibleBoundingRadius,
        sliceHalfW: 0,
      }),
    },
  ];
  const lens4AffineSystems: Surface4SystemState[] = [];
  for (const def of lens4AffineSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface lens4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    const eligibility = analyzeSurfaceSystem4(
      def.transforms,
      def.finalTransform,
    );
    if (eligibility.status === "ineligible") {
      throw new Error(
        `lens4 bench fixture ${def.name} is ineligible: ` +
          eligibility.reasons.join("; "),
      );
    }
    const de = buildSurfaceDE4(def.transforms, def.finalTransform);
    if (de.foldFinal === null) {
      throw new Error(
        `lens4 bench fixture ${def.name} did not build a fold-final lens ` +
          "(regressed to an affine final, or none at all)",
      );
    }
    const view4 = def.view4(de);
    const queries = affine4Queries(de, view4, def.seed);
    const cpu = queries.map((q) => estimateSurface4Composed(de, view4, q));
    const R = surface4ToleranceR(de);
    const stable = cpu.map((c, i) =>
      surface4QueryStable(de, view4, queries[i], c, surfaceEvalTol(c, R)),
    );
    lens4AffineSystems.push({
      name: def.name,
      de,
      view4,
      transforms: def.transforms,
      queries,
      cpu,
      stable,
    });
    render();
  }

  // The ONE lens4 system that wraps the FOLD frontier —
  // see the block comment above for why this def is separate from
  // lens4AffineSystemDefs (a different base, a different core, a
  // different CPU estimator — `estimateDistance4` plain, not refined).
  const lens4FoldSystemDefs: {
    name: string;
    seed: number;
    transforms: Transform[];
    finalTransform: Transform;
    view4: (de: SurfaceDE4) => SurfaceGpu4View;
  }[] = [
    {
      name: "lens4BoxOverFold",
      seed: 551,
      transforms: surfaceFold4Boxfold(),
      finalTransform: surfaceLens4BoxfoldFinal(),
      view4: (de) => ({
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0.15 * de.boundingRadius,
        sliceHalfW: 0,
      }),
    },
    {
      name: "lens4SwirlPostOverFold",
      seed: 552,
      transforms: surfaceFold4Boxfold(),
      finalTransform: surfaceLensSwirlFinal(true),
      view4: (de) => ({
        // The previous yw/.08R slice lay in a gap in this sparse attractor.
        // This tilted, nonzero-w cut gives six CPU hits at the fixed 96x54
        // agreement raster, with zero exhausted rays plain and with Balloon.
        rotor: symmetryRotation4("zw", 1.4),
        w0: -0.275 * de.visibleBoundingRadius,
        sliceHalfW: 0,
      }),
    },
  ];
  const lens4FoldSystems: Surface4SystemState[] = [];
  for (const def of lens4FoldSystemDefs) {
    status(`cpu oracle: ${def.name}…`);
    activity.setState("cpu", `Surface lens4 CPU oracle — ${def.name}`);
    await new Promise<void>((resolve) => setTimeout(resolve));
    const eligibility = analyzeSurfaceSystem4(
      def.transforms,
      def.finalTransform,
    );
    if (eligibility.status === "ineligible") {
      throw new Error(
        `lens4 bench fixture ${def.name} is ineligible: ` +
          eligibility.reasons.join("; "),
      );
    }
    const de = buildSurfaceDE4(def.transforms, def.finalTransform);
    if (de.foldFinal === null) {
      throw new Error(
        `lens4 bench fixture ${def.name} did not build a fold-final lens ` +
          "(regressed to an affine final, or none at all)",
      );
    }
    if (!deHasFolds4(de)) {
      throw new Error(
        `lens4 bench fixture ${def.name} has no base fold maps — ` +
          "descendLens4 would route through the plain ladder, not " +
          "descendFold4, pinning the wrong estimator",
      );
    }
    const view4 = def.view4(de);
    // refined=false throughout: this system's lens wraps descendFold4, so
    // both the query mix's boundary bisection and the CPU oracle values
    // below use the PLAIN estimateDistance4 (estimateSurface4Composed's
    // doc) — the fold4SystemDefs loop's convention, one lens over.
    const queries = affine4Queries(de, view4, def.seed, false);
    const cpu = queries.map((q) =>
      estimateSurface4Composed(de, view4, q, false),
    );
    const R = surface4ToleranceR(de);
    const stable = cpu.map((c, i) =>
      surface4QueryStable(
        de,
        view4,
        queries[i],
        c,
        surfaceEvalTol(c, R),
        false,
      ),
    );
    lens4FoldSystems.push({
      name: def.name,
      de,
      view4,
      transforms: def.transforms,
      queries,
      cpu,
      stable,
    });
    render();
  }
  const lens4BoxPostSystem = lens4AffineSystems.find(
    (system) => system.name === "lens4BoxPostOverAffine",
  );
  if (
    !lens4BoxPostSystem?.de.maps.some((map) => map.postInvM !== null) ||
    lens4BoxPostSystem.de.foldFinal?.postInvM === null ||
    lens4BoxPostSystem.de.foldFinal?.postInvM === undefined
  ) {
    throw new Error("required lens4 map/lens post fixture is not live");
  }
  for (const system of [...lens4AffineSystems, ...lens4FoldSystems]) {
    if ((system.de.foldFinal?.postInvM ?? null) === null) {
      throw new Error(
        `required lens4 post fixture ${system.name} did not build live`,
      );
    }
  }

  // Lens systems are their own leg: `lens` is a per-SYSTEM kernel option
  // (the wrapper is generated source), while the fold/affine legs share
  // one pipeline per CONFIG — a lens system run through those pipelines
  // would march the bare base attractor and disagree with its own oracle.
  const foldSystems = systems.filter(
    (s) =>
      s.core === "fold" &&
      s.de.foldFinal === null &&
      s.de.condensation === undefined,
  );
  const affineSystems = systems.filter(
    (s) =>
      s.core === "affine" &&
      s.de.foldFinal === null &&
      s.de.condensation === undefined,
  );
  const lensSystems = systems.filter(
    (s) => s.de.foldFinal !== null && s.de.condensation === undefined,
  );
  const swirlSystems: SurfaceMarchSystem[] = [
    ...lensSystems,
    ...lens4AffineSystems,
    ...lens4FoldSystems,
  ].filter((sys) => sys.de.foldFinal?.swirlRadius !== undefined);
  if (swirlSystems.length !== 4) {
    throw new Error(
      "required swirl fixture matrix must contain all four base cores",
    );
  }
  const condensationSystems = systems.filter(
    (s) => s.de.condensation !== undefined,
  );
  if (systems.length === 0) {
    results.reason = "no eligible systems (see notes)";
    status(`skipped — ${results.reason}`);
    activity.setState("idle", "Done");
    render();
    return results;
  }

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

  // ----- Config matrices -----
  const evalConfigs: SurfaceKernelConfig[] = [];
  for (const variant of config.variants) {
    for (const width of config.agreementWidths) {
      evalConfigs.push({
        core: "fold",
        variant,
        width,
        stage2: true,
        wg: surfaceWgFor(config, variant),
      });
    }
  }
  // The stage2=false control: shared width 12 by the brief; when the width
  // list is overridden the FIRST agreement width stands in so the on-vs-off
  // comparison always has its stage2=true twin.
  const stage2OffVariant: SurfaceVariant = config.variants.includes("shared")
    ? "shared"
    : config.variants[0];
  const stage2OffWidth = config.agreementWidths[0];
  evalConfigs.push({
    core: "fold",
    variant: stage2OffVariant,
    width: stage2OffWidth,
    stage2: false,
    wg: surfaceWgFor(config, stage2OffVariant),
  });
  // The affine core's single agreement config (M0): its ladder is
  // FIXED width 4 and the generator ignores `sharedFrontier`/`bnbStage2`
  // there, so a variant/width sweep would compile the identical source
  // four times over. One config, and every row it produces gates.
  const affineEvalConfig: SurfaceKernelConfig = {
    core: "affine",
    variant: "private",
    width: SURFACE_AFFINE_LADDER_WIDTH,
    stage2: false,
    wg: surfaceWgFor(config, "private"),
  };

  const timingConfigs: SurfaceKernelConfig[] = [];
  if (config.timing) {
    for (const variant of config.variants) {
      for (const width of config.timingWidths) {
        timingConfigs.push({
          core: "fold",
          variant,
          width,
          stage2: true,
          wg: surfaceWgFor(config, variant),
        });
      }
    }
    const timingS2OffWidth = config.timingWidths.includes(12)
      ? 12
      : config.timingWidths[0];
    for (const variant of config.variants) {
      timingConfigs.push({
        core: "fold",
        variant,
        width: timingS2OffWidth,
        stage2: false,
        wg: surfaceWgFor(config, variant),
      });
    }
  }

  // ----- Device -----
  let neededWorkgroupBytes = 0;
  for (const cfg of [...evalConfigs, ...timingConfigs]) {
    if (cfg.variant === "shared") {
      neededWorkgroupBytes = Math.max(
        neededWorkgroupBytes,
        surfaceGpuWorkgroupBytes({
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: true,
        }),
      );
    }
  }
  status("acquiring WebGPU device…");
  const acquired = await acquireSurfaceDevice(neededWorkgroupBytes);
  if ("skipped" in acquired) {
    results.reason = acquired.skipped;
    status(`skipped — ${acquired.skipped}`);
    activity.setState("idle", "Done");
    render();
    return results;
  }
  const { device } = acquired;
  results.adapter = acquired.adapterInfo;
  results.limits = acquired.limits;
  let compileFailed = false;
  let emitterOnlyFailed = false;
  let tilingAbiFailed = false;
  let latticeTilingAbiFailed = false;
  // Set when the escape eval leg's f32-stability gate excludes too
  // large a fraction of a system's 700 queries (SURFACE_ESCAPE_EXCLUDED_CAP)
  // — separate from `anyAgreementFail` (computed at verdict time from
  // `results.agreement`) because an over-wide exclusion is a red flag even
  // when the surviving `failures` count itself is 0.
  let escapeGateFail = false;
  // The bulb eval leg's analog of escapeGateFail — same two
  // caps (SURFACE_BULB_EXCLUDED_CAP for the pre-hoc ensemble exclusions,
  // SURFACE_BULB_FLIP_CAP for the post-hoc verified shadow flips).
  let bulbGateFail = false;
  // The escape4 eval leg's analog, reading the ESCAPE leg's own
  // two caps rather than a pair of its own — it is the same orbit one
  // dimension up, the same ensemble classifier and the same 700-query mix,
  // so a separate number would be an unearned degree of freedom (and the
  // measured exclusion census, 44-78 of 700, sits inside the 3D band).
  let escape4GateFail = false;
  // M3: the affine4 leg's analog — set when the oracle-continuity
  // gate excludes more than SURFACE_AFFINE4_EXCLUDED_CAP of a system's
  // queries, for exactly the reason above.
  let affine4GateFail = false;
  // M4: the fold4 leg's analog of affine4GateFail, per-system cap
  // (fold4ExcludedCap).
  let fold4GateFail = false;
  // M4: the fold4 leg's slabExt A/B on fold4Boxfold — set when the
  // slabExt:true/false kernels disagree beyond SURFACE_FOLD4_SLABEXT_TOL_FACTOR
  // at sliceHalfW 0, where surface-de-gpu.ts's slabExt doc says they must
  // be mathematically bit-identical (runSurfaceAff4SweepLeg's own gate,
  // one estimator class over).
  let fold4SlabExtFailed = false;
  // The M5 lens4 leg's analog of affine4GateFail/
  // fold4GateFail — per-system cap (lens4ExcludedCap), checked on every
  // GATING lens4 row (the three affine4-cored rows always gate; the one
  // fold4-cored row only at its production width, mirroring M4).
  let lens4GateFail = false;
  // The pack-guard pin (CPU-only, no GPU dispatch) —
  // `packSurface4GpuParams` must THROW for a swirl-final DE queried
  // through a nonzero sliceHalfW (the slabSupported4 refusal,
  // surface-de-gpu.ts). Set when it does NOT throw, or throws for an
  // unrelated reason.
  let lens4PackGuardFailed = false;
  // M5b: the cover leg's analog of lens4GateFail — per-system cap
  // (cover4ExcludedCap), checked on every gating cover row.
  let cover4GateFail = false;
  // M5b: the cover h=0 identity A/B — set when the covered kernel's
  // `sliceHalfW <= 0` branch disagrees with the `slabExt: false` point
  // kernel beyond SURFACE_FOLD4_SLABEXT_TOL_FACTOR.
  let cover4IdentityFailed = false;
  // The optical-transport agreement legs' gate — set when any core's
  // boundary/trace comparison throws (the leg fails closed; its throw
  // message carries the core, probe index and both sides' values).
  let transportGateFail = false;
  // The sphere-inversion legs' gate (sphere-inversion-legs.ts): any eval,
  // march, frame or compile failure there.
  let sphereInversionFailed = false;

  const configLabel = (cfg: SurfaceKernelConfig): string =>
    cfg.core === "affine"
      ? `affine-ladder w${cfg.width} wg${cfg.wg}`
      : cfg.core === "affine4"
        ? `affine4-ladder w${cfg.width} wg${cfg.wg}`
        : cfg.core === "escape"
          ? `escape-forward wg${cfg.wg}`
          : cfg.core === "escape4"
            ? `escape4-forward wg${cfg.wg}`
            : cfg.core === "bulb"
              ? `bulb-forward wg${cfg.wg}`
              : `${cfg.variant} w${cfg.width} s2=${cfg.stage2 ? "on" : "off"} wg${cfg.wg}`;
  const workgroupBytesFor = (cfg: SurfaceKernelConfig): number =>
    cfg.variant === "shared"
      ? surfaceGpuWorkgroupBytes({
          core: cfg.core,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: true,
        })
      : 0;

  // The device-sanity canary, destroyed in the finally — declared
  // out here so the finally can reach it.
  let canary: SurfaceCanary | undefined;
  try {
    const bindGroupLayout = surfaceBindGroupLayout(device);
    const pipelineLayout = device.createPipelineLayout({
      label: "surface-de pipeline layout",
      bindGroupLayouts: [bindGroupLayout],
    });

    // ----- Device-sanity canary — armed before any leg -----
    // Its t0 baseline brackets every dispatch below; each leg banner
    // re-checks it, so a mid-run device upset (the contended-SwiftShader
    // class) becomes a "device-unreliable" verdict at the boundary where
    // it is first visible instead of plausible numeric fails downstream.
    // See createSurfaceCanary's doc.
    status("arming device-sanity canary…");
    const canaryCreated = await createSurfaceCanary(
      device,
      pipelineLayout,
      bindGroupLayout,
      config.canaryTrip,
      (note) => {
        results.notes.push(note);
        render();
      },
    );
    if ("disabled" in canaryCreated) {
      results.notes.push(
        `device-sanity canary disabled — ${canaryCreated.disabled} ` +
          `(tripwire off this run; a mid-run device upset would land as numeric fails)`,
      );
      render();
    } else {
      canary = canaryCreated;
      results.deviceSanity = canaryCreated.sanity;
    }
    const canaryCheck = async (boundary: string): Promise<void> => {
      await canary?.check(boundary);
    };

    // ----- The sphere-inversion cores (sphereInv / sphereInv4) -----
    // Pinned against the f64 seed-orbit estimator on their own fixtures
    // (sphere-inversion.ts's module doc). The timing subjects run the
    // existing fold (mandelboxKifs, production width) and escape4 kernels on
    // the SAME eval harness, so the µs/query rows compare like with like.
    const runSphereInversionLegs = async (): Promise<void> => {
      try {
        activity.setState("gpu", "Surface sphere-inversion legs");
        const timingSubjects: SiTimingSubject[] = [];
        const kifs = systems.find(
          (s) => s.name === "mandelboxKifs" && s.core === "fold",
        );
        if (kifs) {
          timingSubjects.push({
            name: "mandelboxKifs",
            core: `fold w${SURFACE_FOLD_BEAM_WIDTH}`,
            code: surfaceDeKernelWgsl({
              mode: "eval",
              core: "fold",
              width: SURFACE_FOLD_BEAM_WIDTH,
              workgroupSize: 16,
              sharedFrontier: false,
              bnbStage2: false,
            }),
            packParams: (itemCount) =>
              packSurfaceGpuParams(kifs.de, {
                itemCount,
                cutoff: 0,
                footprint: 0,
              }),
            maps: new Float32Array(packSurfaceGpuMaps(kifs.de)),
            queries: kifs.queries,
          });
        }
        const esc4 = escape4Systems[0];
        if (esc4) {
          timingSubjects.push({
            name: esc4.name,
            core: "escape4",
            code: surfaceDeKernelWgsl({
              mode: "eval",
              core: "escape4",
              width: SURFACE_FOLD_BEAM_WIDTH,
              workgroupSize: 16,
              sharedFrontier: false,
              bnbStage2: false,
            }),
            packParams: (itemCount) =>
              packEscape4GpuParams(esc4.de, esc4.view4, {
                itemCount,
                cutoff: 0,
              }),
            maps: new Float32Array(packEscape4GpuMaps(esc4.de)),
            queries: esc4.queries,
          });
        }
        const si = await runSphereInversionBench({
          device,
          software: acquired.software,
          tol: surfaceEvalTol,
          status,
          update: (partial) => {
            results.sphereInversion = partial;
            render();
          },
          onFrame: (label, caption, pixels, width, height) => {
            drawSurfaceComputeFrame(
              surfaceLabeledCanvas(dom, label, caption, width, height),
              pixels,
              width,
              height,
            );
          },
          timingSubjects,
        });
        results.sphereInversion = si;
        for (const note of si.notes) results.notes.push(note);
        if (si.failed) sphereInversionFailed = true;
      } catch (e) {
        sphereInversionFailed = true;
        results.notes.push(`sphere-inversion legs: ${describeError(e)}`);
      }
      render();
    };

    if (config.transportOnly) {
      const only = config.transportOnly;
      let transportFailed = false;
      try {
        const { rows, notes: transportNotes } =
          await runSurfaceTransportAgreementLegs(
            device,
            status,
            activity,
            (text) => results.notes.push(text),
          );
        results.transportAgreement = rows;
        for (const n of transportNotes) results.notes.push(n);
        for (const row of rows)
          results.notes.push(surfaceTransportAgreementNote(row));
        if (rows.length === 0) transportFailed = true;
      } catch (e) {
        transportFailed = true;
        results.notes.push(`transport agreement: ${describeError(e)}`);
      }
      await canaryCheck(`the ${only} transport legs`);
      results.verdict = transportFailed ? "fail" : "skipped";
      results.reason = transportFailed
        ? `${only} transport agreement failure — see transportAgreement and notes`
        : `surfaceTransportOnly=${only}: only that backend's transport legs ran (and passed); every other leg was skipped, so this certifies nothing about the section`;
      render();
      status(results.verdict + ` — ${results.reason}`);
      return results;
    }

    if (config.sphereInversionOnly) {
      await runSphereInversionLegs();
      await canaryCheck("the sphere-inversion legs");
      // The glass backend's transport agreement legs ride this path too, so
      // iterating on the family's optics does not need the whole section.
      try {
        const { rows, notes: transportNotes } =
          await runSurfaceTransportAgreementLegs(
            device,
            status,
            activity,
            (text) => results.notes.push(text),
          );
        results.transportAgreement = rows;
        for (const n of transportNotes) results.notes.push(n);
        for (const row of rows)
          results.notes.push(surfaceTransportAgreementNote(row));
        if (rows.length === 0) sphereInversionFailed = true;
      } catch (e) {
        sphereInversionFailed = true;
        results.notes.push(`transport agreement: ${describeError(e)}`);
      }
      render();
      await canaryCheck("the sphere-inversion transport legs");
      if (config.siGlassEnvelope) {
        if (acquired.software) {
          results.notes.push(
            "glass envelope: skipped on a software adapter — the lines are real-driver measurements",
          );
        } else {
          const depthCurve: SurfaceGlassDepthPoint[] = [];
          const envelope: NonNullable<SurfaceDeResults["glassEnvelope"]> = {
            rows: [],
            lines: [],
            depthCurve,
          };
          results.glassEnvelope = envelope;
          setSurfaceComputeSchedulePins({
            siExactNormal: config.siExactNormal,
            siJointOff: config.siJointOff,
            siShapeOff: config.siShapeOff,
            siSpecOff: config.siSpecOff,
            siTransportLogOff: config.siLogOff,
          });
          if (config.siExactNormal)
            results.notes.push(
              "glass envelope: EXACT MÖBIUS NORMAL arm (the look A/B, not the shipped normal)",
            );
          if (config.siJointOff)
            results.notes.push(
              "glass envelope: JOINT POOL OFF (one pool per supersample, the schedule A/B)",
            );
          if (config.siSpecOff)
            results.notes.push(
              "glass envelope: SPECULATION OFF (no speculative replay passes, the schedule A/B)",
            );
          if (config.siShapeOff)
            results.notes.push(
              "glass envelope: SHAPE OFF (estimator arrays at the registry maxima, the codegen A/B)",
            );
          if (config.siLogOff)
            results.notes.push(
              "glass envelope: REPLAY LOG OFF (pass k+1 re-marches pass k's queries; the schedule A/B)",
            );
          try {
            envelope.rows = await runSurfaceTransportEnvelopeLeg(
              makeEnvelopeInputs(),
              dom,
              status,
              activity,

              depthCurve,
            );
            for (const row of envelope.rows) {
              // Both Pearls previews have a one-second target.
              const misses = surfaceTransportEnvelopeRowFailures(row).filter(
                (miss) => !miss.startsWith("preview wall"),
              );
              if (
                row.preview.truncated ||
                row.preview.wallMs > GLASS_ENVELOPE_PREVIEW_LINE_MS
              )
                misses.unshift(
                  `preview wall ${row.preview.wallMs.toFixed(0)}ms > ${String(GLASS_ENVELOPE_PREVIEW_LINE_MS)}ms line` +
                    (row.preview.truncated ? " (truncated)" : ""),
                );
              envelope.lines.push({
                core: row.core,
                system: row.system,
                misses,
              });
              results.notes.push(surfaceTransportEnvelopeNote(row));
              results.notes.push(
                `glass envelope ${row.core} × ${row.system}: ${misses.length === 0 ? "every line PASS" : `MISS — ${misses.join("; ")}`}`,
              );
            }
            for (const p of depthCurve)
              results.notes.push(
                `glass depth curve ${p.core} D${String(p.depth)}: ${p.wallMs.toFixed(0)}ms at ${String(p.width)}x${String(p.height)}, hits ${String(p.hit)}, resolved ${String(p.resolved)} unresolved ${String(p.unresolved)} invalid ${String(p.invalid)}, worst submission ${p.maxBatchMs.toFixed(1)}ms`,
              );
          } catch (e) {
            // A thrown leg is not a measured MISS: it is a failure.
            sphereInversionFailed = true;
            results.notes.push(`glass envelope: ${describeError(e)}`);
          }
          setSurfaceComputeSchedulePins({});
          render();
          await canaryCheck("the glass envelope leg");
        }
      }
      results.verdict = sphereInversionFailed ? "fail" : "skipped";
      results.reason = sphereInversionFailed
        ? "sphere-inversion compile/eval/march/frame failure — see sphereInversion and notes"
        : "surfaceSphereInversionOnly: only the sphere-inversion legs ran (and passed); every other leg was skipped, so this certifies nothing about the section";
      render();
      status(results.verdict + ` — ${results.reason}`);
      return results;
    }

    // Zero recursive maps must still evaluate C0, preserve its winning
    // material, and shade through the production entry in both dimensions.
    try {
      activity.setState(
        "gpu",
        "Surface emitter-only eval/hit-info/shade agreement",
      );
      const rows = await runSurfaceEmitterOnlyAgreement(
        device,
        surfaceEvalTol,
        status,
      );
      for (const row of rows) {
        results.notes.push(
          `${row.name}: ${row.queries} eval/hit-info/shade queries, ` +
            `max eval error ${row.evalMaxError.toExponential(3)}, ` +
            `hit-info mismatches ${row.hitInfoMismatches}, shade byte error ${row.shadeMaxByteError}, palette byte error ${row.paletteMaxByteError}`,
        );
      }
    } catch (e) {
      emitterOnlyFailed = true;
      results.notes.push(
        `emitter-only eval/hit-info/shade: ${describeError(e)}`,
      );
    }
    render();
    await canaryCheck("the emitter-only eval/hit-info/shade agreement leg");

    // ----- Finite tiling: all-seven compile/bind/numeric ABI gate -----
    // This runs before the broad agreement matrices so a too-short uniform
    // tail or a bad public wrapper reports as its own failure rather than a
    // generic later device error. Three queries per core keep it cheap.
    try {
      const tilingWg = surfaceWgFor(config, "private");
      activity.setState("gpu", "Surface finite-tiling ABI agreement");
      await runSurfaceTilingAbiLeg(device, tilingAbiSpecs, tilingWg, status);
      results.notes.push(
        `finite tiling + Balloon: ${finiteBalloonSpecs.length}/12 scalar/paired-stride rows, all four descent cores plus posted swirl, 8 queries each with both missing-feature controls beyond 8 eval tolerances`,
        "finite tiling ABI: 7/7 cores compiled, bound exact-size params, " +
          "dispatched, and agreed with tiling-de.ts at 3/3 queries",
        `finite tiling + symmetry: ${symmetryTiling.finite.length}/6 families agreed at 6/6 queries; ` +
          `minimum symmetry control margin ${Math.min(...symmetryTiling.finite.map((s) => s.minimumSymmetryDeltaTolerances)).toFixed(2)} eval tolerances`,
      );
    } catch (e) {
      tilingAbiFailed = true;
      results.notes.push(`finite tiling ABI: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the finite-tiling ABI agreement leg");

    // ----- Mirrored lattice: all-seven eval compile/bind/numeric gate -----
    // This is intentionally eval-only. It pins the fold/ball/clip composition,
    // exact code+h tail, and x/z/w seam arithmetic without implying that the
    // routed march/unproject/shade carriers have landed.
    try {
      const tilingWg = surfaceWgFor(config, "private");
      activity.setState("gpu", "Surface lattice-tiling ABI agreement");
      await runSurfaceTilingAbiLeg(device, latticeAbiSpecs, tilingWg, status);
      results.notes.push(
        "lattice tiling ABI: 7/7 cores compiled, bound exact-size code+h " +
          "params, dispatched, and agreed with tiling-de.ts at 3/3 seam queries",
        `lattice tiling + symmetry: ${symmetryTiling.lattice.length}/6 families agreed at 6/6 queries; ` +
          `minimum symmetry control margin ${Math.min(...symmetryTiling.lattice.map((s) => s.minimumSymmetryDeltaTolerances)).toFixed(2)} eval tolerances`,
      );
    } catch (e) {
      latticeTilingAbiFailed = true;
      results.notes.push(`lattice tiling ABI: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the lattice-tiling ABI agreement leg");

    // ----- Mirrored lattice: the routed carrier acceptance matrix -----
    // The ABI leg above pins the ESTIMATOR; these frame legs pin the LIVE
    // carrier use end to end through the production renderer: the march's
    // unproject rays across the canonical cell (framed by the contract's
    // cell carrier radius, so the raster genuinely crosses the seams), the
    // full shade pass (normal/shadow/AO/fog from the carrier's tEnter),
    // and — in the plane row — the fifth PLANE terminal. The CPU sanity
    // marches the SAME rays with the family's tiled oracle through the
    // SAME carrier gate, and the hit/plane rate bands gate agreement the
    // way the other frame legs do.
    let latticeFrameFailed = false;
    try {
      const latticeFrames: {
        system: SurfaceLatticeFrameSystem;
        tiling: ResolvedLatticeTiling;
        plane?: boolean;
      }[] = [
        {
          system: { family: "inverse3", sys: tilingFold },
          tiling: latticeFold,
        },
        {
          system: { family: "escape", sys: tilingEscape },
          tiling: latticeEscape,
        },
        {
          system: { family: "inverse4", sys: tilingAffine4 },
          tiling: latticeAffine4,
        },
        {
          system: { family: "escape4", sys: tilingEscape4 },
          tiling: latticeEscape4,
        },
        {
          system: { family: "inverse3", sys: tilingFold },
          tiling: latticeFold,
          plane: true,
        },
      ];
      for (const frame of latticeFrames) {
        const row = await runSurfaceLatticeFrameLeg(
          frame.system,
          frame.tiling,
          acquired.software,
          dom,
          status,
          activity,
          { plane: frame.plane },
        );
        const gap = Math.abs(row.sanityGpuHitRate - row.sanityCpuHitRate);
        const planeGap =
          row.sanityGpuPlaneRate === undefined ||
          row.sanityCpuPlaneRate === undefined
            ? null
            : Math.abs(row.sanityGpuPlaneRate - row.sanityCpuPlaneRate);
        results.notes.push(
          `lattice frame ${row.family}${frame.plane ? " plane" : ""} ` +
            `${row.width}x${row.height}: passes=${String(row.passes)} ` +
            `hit=${String(row.counts.hit)} miss=${String(row.counts.miss)} ` +
            `plane=${String(row.counts.plane)} truncated=${String(row.truncated)} ` +
            `hitRate gpu=${row.sanityGpuHitRate.toFixed(3)} cpu=${row.sanityCpuHitRate.toFixed(3)}` +
            (planeGap === null
              ? ""
              : ` planeRate gpu=${row.sanityGpuPlaneRate!.toFixed(3)} cpu=${row.sanityCpuPlaneRate!.toFixed(3)}`),
        );
        if (row.truncated) {
          results.notes.push(
            `lattice frame ${row.family}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
              (acquired.software
                ? "accepted on a software adapter"
                : "failing the leg: a real-adapter lattice frame must complete"),
          );
          if (!acquired.software) latticeFrameFailed = true;
        } else {
          if (row.counts.hit === 0 && !acquired.software) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: zero hit rays on a real adapter — failing the leg`,
            );
          }
          if (gap > SURFACE_SANITY_HIT_RATE_TOL && !acquired.software) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
            );
          }
          if (
            planeGap !== null &&
            planeGap > SURFACE_SANITY_HIT_RATE_TOL &&
            !acquired.software
          ) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: plane-rate gap ${planeGap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
            );
          }
        }
        render();
      }
    } catch (e) {
      latticeFrameFailed = true;
      results.notes.push(`lattice frame: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the lattice carrier frame legs");

    // ----- Agreement protocol (the correctness pin — always runs) -----
    const gpuByKey = new Map<string, Float32Array>();
    for (const cfg of evalConfigs) {
      const label = configLabel(cfg);
      const bytes = workgroupBytesFor(cfg);
      if (bytes > device.limits.maxComputeWorkgroupStorageSize) {
        results.notes.push(
          `agreement ${label}: skipped — needs ${bytes} workgroup bytes, ` +
            `device grants ${device.limits.maxComputeWorkgroupStorageSize}`,
        );
        render();
        continue;
      }
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      let pipeline: GPUComputePipeline;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: cfg.variant === "shared",
          bnbStage2: cfg.stage2,
        });
        ({ pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
        render();
        continue;
      }
      for (const sys of foldSystems) {
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        gpuByKey.set(
          `${sys.name}|${cfg.variant}|${cfg.width}|${String(cfg.stage2)}`,
          gpu,
        );
        results.agreement.push(compareSurfaceAgreement(sys, cfg, gpu));
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }
    }

    await canaryCheck("the fold agreement leg");

    // ----- M0: the AFFINE core's agreement leg — GATING -----
    // Fold-free systems compile the width-4 refined ladder and pin against
    // `estimateDistanceRefined` (their `cpu` values above already are it),
    // the same eval protocol and tolerance formula as the fold rows one
    // estimator over. No width sweep and no cross-checks: the ladder has
    // one width, and `sharedFrontier`/`bnbStage2` generate identical
    // source there, so there is nothing to compare against itself.
    if (affineSystems.length > 0) {
      const label = configLabel(affineEvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      let affinePipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine",
          width: affineEvalConfig.width,
          workgroupSize: affineEvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: affinePipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (affinePipeline !== null) {
        const pipeline = affinePipeline;
        for (const sys of affineSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            affineEvalConfig.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(sys, affineEvalConfig, gpu),
          );
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M0 affine agreement leg");

    // ----- Scheduled 3D affine agreement — GATING -----------------------
    // Its own pipeline is load-bearing: schedule map counts are compile-time
    // source inputs, so sharing M0's classic pipeline would only prove that
    // the buffers can be bound. The ordinary comparator pins every one of
    // the schedule-aware CPU oracle's 700 values at the fixed affine width.
    {
      const cfg = affineEvalConfig;
      const label = `${SURFACE_SCHEDULE_ROW_3D} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface scheduled agreement — ${label}`);
      let scheduledPipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          schedule: surfaceScheduleKernelSpec(scheduledSystem.de),
        });
        ({ pipeline: scheduledPipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (scheduledPipeline !== null) {
        await ensureSurfaceEvalBuffers(
          device,
          bindGroupLayout,
          scheduledSystem,
        );
        const gpu = await runSurfaceEvalDispatch(
          device,
          scheduledPipeline,
          scheduledSystem,
          cfg.wg,
        );
        results.agreement.push(
          compareSurfaceAgreement(scheduledSystem, cfg, gpu),
        );
      }
      render();
    }

    await canaryCheck("the scheduled 3D agreement leg");

    // ----- Graph-directed 3D affine agreement — GATING -----------------
    // A dedicated source compile is essential here: without the explicit
    // chaos spec, packing masks alone would still run the classic all-paths
    // descent and could turn this into a vacuous buffer-layout test.
    {
      const cfg = affineEvalConfig;
      const label = `${SURFACE_CHAOS_ROW_3D} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface xaos agreement — ${label}`);
      let chaosPipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          chaos: surfaceChaosKernelSpec(chaosSystem.de),
          stateBounds: surfaceChaosStateBounds(chaosSystem.de),
        });
        ({ pipeline: chaosPipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (chaosPipeline !== null) {
        await ensureSurfaceEvalBuffers(device, bindGroupLayout, chaosSystem);
        const gpu = await runSurfaceEvalDispatch(
          device,
          chaosPipeline,
          chaosSystem,
          cfg.wg,
        );
        results.agreement.push(compareSurfaceAgreement(chaosSystem, cfg, gpu));
      }
      render();
    }

    await canaryCheck("the graph-directed 3D agreement leg");

    // ----- Root visibility 3D agreement — GATING ------------------------
    // One pipeline per fixture: the schedule, band, graph and emitter each
    // select source, and the gate sits differently in each.
    for (const sys of rootHiddenSystems) {
      const cfg: SurfaceKernelConfig = {
        core: sys.core,
        variant: "private",
        width:
          sys.core === "fold"
            ? SURFACE_FOLD_BEAM_WIDTH
            : SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `${sys.name} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface root visibility — ${label}`);
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: sys.core,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          ...surfaceRootHiddenKernelSpec(sys.de),
        });
        const { pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        );
        await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        results.agreement.push(compareSurfaceAgreement(sys, cfg, gpu));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    await canaryCheck("the root-visibility 3D agreement leg");

    // ----- M8: the condensation affine-core agreement leg — GATING -----
    // Gearworks is deliberately compiled on its own: emitter ShapeSpecs are
    // code-generated, while poses, shade selectors and the inclusive depth
    // band ride the ordinary params/maps buffers. Its CPU values and query
    // mix were built by the same path as M0, so the existing comparator is
    // still the oracle gate; only the compiled source differs.
    for (const sys of condensationSystems) {
      const cfg: SurfaceKernelConfig = {
        ...affineEvalConfig,
        core: sys.core,
      };
      const label = `condensation ${configLabel(cfg)}`;
      status(`agreement: compiling ${label} (${sys.name})…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: sys.core,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          condensation: surfaceCondensationKernelSpec(sys.de),
        });
        const { pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label} ${sys.name}`,
        );
        await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        results.agreement.push(compareSurfaceAgreement(sys, cfg, gpu));
      } catch (e) {
        compileFailed = true;
        results.notes.push(
          `agreement ${label} ${sys.name}: ${describeError(e)}`,
        );
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    await canaryCheck("the M8 condensation agreement leg");

    // ----- M1 (stage B): the fold-lens agreement leg — GATING -----
    // One pipeline PER SYSTEM: `lens` wraps that system's own core
    // (lensOverFold marches the width-12 fold frontier inside the sweep,
    // the affine-based pair the width-4 ladder), and every row compares
    // like against like — the `cpu` values above already routed through
    // `descendLens`. Private frontier, stage 2 off: the shipped config.
    // All lens rows GATE (affine by rule, fold at the oracle's width).
    for (const sys of lensSystems) {
      const cfg: SurfaceKernelConfig = {
        core: sys.core,
        variant: "private",
        width:
          sys.core === "fold"
            ? SURFACE_FOLD_BEAM_WIDTH
            : SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `lens ${configLabel(cfg)}`;
      status(`agreement: compiling ${label} (${sys.name})…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: sys.core,
          lens: true,
          lensPost: (sys.de.foldFinal?.postInvM ?? null) !== null,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        const { pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label} ${sys.name}`,
        );
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        results.agreement.push(compareSurfaceAgreement(sys, cfg, gpu));
      } catch (e) {
        compileFailed = true;
        results.notes.push(
          `agreement ${label} ${sys.name}: ${describeError(e)}`,
        );
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    await canaryCheck("the M1 fold-lens agreement leg");

    // ----- balloonEval: the inverted-union eval leg — GATING -----
    // Three systems — the affine default, one fold system, the pure-fold
    // lens archetype — x the balloon spike's two R regimes (0.35 early /
    // 1.6 rest). Each pipeline compiles the system's OWN core+lens
    // with `balloon: true`; the params pack `buildBalloon`'s numbers as
    // the third argument (the oracle link), and the CPU oracle is
    // `estimateBalloonDistance` over the same core-routed estimator the
    // plain rows pinned. Same tolerance, fail=0 expected: both terms are
    // certified descents the kernels already mirror — the wrapper adds
    // ~3 flops. Rows gate through the standard agreement machinery.
    const balloonEvalSystems = systems.filter((s) =>
      [
        "affineTetra",
        "foldSpherefoldPair",
        "lensBoxfoldPostOverAffine",
      ].includes(s.name),
    );
    for (const sys of balloonEvalSystems) {
      for (const rMult of [0.35, 1.6]) {
        const cfg: SurfaceKernelConfig = {
          core: sys.core,
          variant: "private",
          width:
            sys.core === "fold"
              ? SURFACE_FOLD_BEAM_WIDTH
              : SURFACE_AFFINE_LADDER_WIDTH,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        };
        const label = `balloon@R${String(rMult)} ${configLabel(cfg)}`;
        status(`agreement: compiling ${label} (${sys.name})…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let balloonParams: GPUBuffer | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: sys.core,
            lens: sys.de.foldFinal !== null,
            lensPost: (sys.de.foldFinal?.postInvM ?? null) !== null,
            balloon: true,
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          const { pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label} ${sys.name}`,
          );
          status(`agreement: ${label} × ${sys.name}…`);
          const ball = balloonBall(sys.de);
          const b = buildBalloon(sys.de, rMult);
          const balloon = {
            center: b.center,
            rho: b.rho,
            R: b.R,
            far: BALLOON_FAR_CAP_RHO * ball.radius,
          };
          const fn =
            sys.core === "fold" ? estimateDistance : estimateDistanceRefined;
          const cpu = sys.queries.map(
            (q) => estimateBalloonDistance(fn, sys.de, b, q, 0, 0).d,
          );
          // The shared query/maps/output buffers, with a balloon-block
          // params buffer (304 bytes) swapped into a leg-local bind group.
          const bufs = await ensureSurfaceEvalBuffers(
            device,
            bindGroupLayout,
            sys,
          );
          const paramsData = packSurfaceGpuParams(
            sys.de,
            { itemCount: sys.queries.length, cutoff: 0, footprint: 0 },
            balloon,
          );
          balloonParams = await createSurfaceBuffer(
            device,
            `surface-de balloon params ${sys.name}`,
            paramsData.byteLength,
            GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          );
          device.queue.writeBuffer(balloonParams, 0, paramsData);
          const bindGroup = device.createBindGroup({
            label: `surface-de balloon bind group ${sys.name}`,
            layout: bindGroupLayout,
            entries: [
              { binding: 0, resource: { buffer: balloonParams } },
              { binding: 1, resource: { buffer: bufs.maps } },
              { binding: 2, resource: { buffer: bufs.input } },
              { binding: 3, resource: { buffer: bufs.output } },
            ],
          });
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            {
              queries: sys.queries,
              buffers: {
                output: bufs.output,
                staging: bufs.staging,
                bindGroup,
              },
            },
            cfg.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(
              { ...sys, name: `balloon(${sys.name})@R${String(rMult)}`, cpu },
              cfg,
              gpu,
            ),
          );
        } catch (e) {
          compileFailed = true;
          results.notes.push(
            `agreement ${label} ${sys.name}: ${describeError(e)}`,
          );
        } finally {
          balloonParams?.destroy();
        }
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }
    }

    for (const sys of swirlSystems) {
      for (const [rMult, evalStride] of [
        [0.35, false],
        [1.6, false],
        [0.35, true],
        [1.6, true],
      ] as const) {
        status(`agreement: swirl Balloon × ${sys.name}…`);
        activity.setState("gpu", `Swirl Balloon agreement — ${sys.name}`);
        try {
          const row = await runSurfaceSwirlBalloonEvalLeg(
            device,
            bindGroupLayout,
            sys,
            surfaceWgFor(config, "private"),
            rMult,
            evalStride,
          );
          results.agreement.push(row);
          results.notes.push(
            `swirl Balloon ${row.system}: shellQueries=${String(row.shellQueries)}/${String(row.n)}`,
          );
          if ((row.shellQueries ?? 0) === 0 || row.shellQueries === row.n) {
            lens4GateFail = true;
            results.notes.push(
              `swirl Balloon ${row.system}: both union terms must win in the interleaved base/inverted query mix`,
            );
          }
          if ((row.excluded ?? 0) > lens4ExcludedCap(sys.name)) {
            lens4GateFail = true;
            results.notes.push(
              `swirl Balloon ${sys.name}: excluded ${String(row.excluded)} queries exceeds the existing lens4 continuity cap`,
            );
          }
        } catch (e) {
          compileFailed = true;
          results.notes.push(`swirl Balloon ${sys.name}: ${describeError(e)}`);
        }
        render();
      }
    }

    await canaryCheck("the balloonEval leg");

    // ----- M2: the ESCAPE core's agreement leg — GATING -----
    // Forward escape-time systems never enter `systems` above — `buildSurfaceDE`
    // refuses their shape by design — so `escapeSystems` (built right after
    // the systemDefs CPU-oracle loop) is the only source for this leg. One
    // pipeline for every system: the escape core takes no width/variant/
    // stage2 sweep (inert, like the affine ladder), and its maps binding
    // carries the formula CHAIN rather than inverse descent maps
    // (one `GpuMap` per link, `packEscapeGpuMaps`), so this leg
    // gets its own bind group layout and buffers helper rather than
    // `ensureSurfaceEvalBuffers`'s descent-shaped one.
    if (escapeSystems.length > 0) {
      const escapeEvalConfig: SurfaceKernelConfig = {
        core: "escape",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(escapeEvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const escapeLayout = surfaceForwardBindGroupLayout(device);
      const escapePipelineLayout = device.createPipelineLayout({
        label: "surface-de escape pipeline layout",
        bindGroupLayouts: [escapeLayout],
      });
      let escapePipeline: GPUComputePipeline | null = null;
      let escapeCompileMs = 0;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "escape",
          width: escapeEvalConfig.width,
          workgroupSize: escapeEvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: escapePipeline, compileMs: escapeCompileMs } =
          await buildSurfacePipeline(
            device,
            escapePipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (escapePipeline !== null) {
        const pipeline = escapePipeline;
        for (const sys of escapeSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            escapeLayout,
            sys,
            packEscapeGpuParams(sys.de, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // The chain the kernel cycles through.
            packEscapeGpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            escapeEvalConfig.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            (q) => estimateEscapeDistanceF32(sys.de, q),
            escapeEvalConfig,
            gpu,
            escapeCompileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "escape")) {
            escapeGateFail = true;
            results.notes.push(note);
          }
          const flips = row.chaoticFlips ?? 0;
          if (flips > SURFACE_ESCAPE_FLIP_CAP) {
            escapeGateFail = true;
            results.notes.push(
              `escape agreement ${sys.name}: ${flips} verified chaotic ` +
                `flips (> ${SURFACE_ESCAPE_FLIP_CAP}) — a systematic ` +
                "disagreement is wearing chaos's costume; failing the leg",
            );
          }
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M2 escape agreement leg");

    // ----- M6: the BULB core's agreement leg — GATING -----
    // The escape leg's exact shape one formula over: `bulbSystems` is the
    // only source (no other gate admits a pure triplex power), one
    // pipeline serves every system (no width/variant/stage2 sweep — all
    // inert), and the core declares no maps binding, so it borrows the
    // escape leg's 3-binding layout and forward buffers helper. The gate
    // is the same two-layer chaotic-orbit discipline: pre-hoc, only
    // ensemble-stable queries enter (`forwardQueryStable`, capped by
    // SURFACE_BULB_EXCLUDED_CAP); post-hoc, a residual failure is
    // absolved only if some 1..4-ULP neighbor orbit reproduces the GPU's
    // value (`forwardShadowFlipVerified`, capped by
    // SURFACE_BULB_FLIP_CAP).
    if (bulbSystems.length > 0) {
      const bulbEvalConfig: SurfaceKernelConfig = {
        core: "bulb",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(bulbEvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const bulbLayout = surfaceForwardBindGroupLayout(device);
      const bulbPipelineLayout = device.createPipelineLayout({
        label: "surface-de bulb pipeline layout",
        bindGroupLayouts: [bulbLayout],
      });
      let bulbPipeline: GPUComputePipeline | null = null;
      let bulbCompileMs = 0;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "bulb",
          width: bulbEvalConfig.width,
          workgroupSize: bulbEvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: bulbPipeline, compileMs: bulbCompileMs } =
          await buildSurfacePipeline(
            device,
            bulbPipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (bulbPipeline !== null) {
        const pipeline = bulbPipeline;
        for (const sys of bulbSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            bulbLayout,
            sys,
            packBulbGpuParams(sys.de, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // One zero stride: the bulb kernel declares no maps binding
            // (its single map rides the params variant block), so this
            // buffer exists only to satisfy the shared layout.
            new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            bulbEvalConfig.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            (q) => estimateBulbDistanceF32(sys.de, q),
            bulbEvalConfig,
            gpu,
            bulbCompileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "bulb")) {
            bulbGateFail = true;
            results.notes.push(note);
          }
          const flips = row.chaoticFlips ?? 0;
          if (flips > SURFACE_BULB_FLIP_CAP) {
            bulbGateFail = true;
            results.notes.push(
              `bulb agreement ${sys.name}: ${flips} verified chaotic ` +
                `flips (> ${SURFACE_BULB_FLIP_CAP}) — a systematic ` +
                "disagreement is wearing chaos's costume; failing the leg",
            );
          }
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M6 bulb agreement leg");

    // ----- M3: the AFFINE4 core's agreement leg — GATING -----
    // The 4D refined ladder behind the view lift — `estimateDistance4Refined`
    // (surface-de-4d.ts) as `surface-material-4d-glsl-descent.ts` marches it — pinned
    // against the COMPOSED f64 oracle (`estimateSurface4Composed`: the same
    // lift in f64, then the estimator, which applies `de.final` itself).
    // One pipeline serves all four systems (the kernel source is
    // system-independent — per-system data rides the params/maps buffers,
    // exactly the M0/M2 shape), and it binds the SHARED 4-binding layout:
    // unlike escape, the affine4 core DOES declare binding 1
    // (`array<GpuMap4>`, packed by `packSurfaceGpuMaps4`). Every row GATES
    // (fixed width 4 = the 4D oracle's `beamWidth`; variant/stage2 inert,
    // like the affine ladder) at fail=0 over the ORACLE-CONTINUOUS rows —
    // bisection queries parked on beam-selection discontinuities are
    // excluded pre-hoc and capped (`surface4QueryStable`'s doc carries the
    // measured verdict; the M2 exclusion shape, cheaper criterion).
    if (affine4Systems.length > 0) {
      const affine4EvalConfig: SurfaceKernelConfig = {
        core: "affine4",
        variant: "private",
        // The 4D ladder's fixed width IS the 3D constant's value 4 —
        // `buildSurfaceDE4` always emits `beamWidth` 4, like `buildSurfaceDE`.
        width: SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(affine4EvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      let affine4Pipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine4",
          width: affine4EvalConfig.width,
          workgroupSize: affine4EvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: affine4Pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (affine4Pipeline !== null) {
        const pipeline = affine4Pipeline;
        for (const sys of affine4Systems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            affine4EvalConfig.wg,
          );
          const row = compareSurface4Agreement(sys, affine4EvalConfig, gpu);
          results.agreement.push(row);
          const excluded = row.excluded ?? 0;
          if (excluded > SURFACE_AFFINE4_EXCLUDED_CAP) {
            affine4GateFail = true;
            results.notes.push(
              `affine4 agreement ${sys.name}: excluded ${excluded}/${row.n} ` +
                `queries (> ${SURFACE_AFFINE4_EXCLUDED_CAP}) from the ` +
                "oracle-continuity gate — see surface4QueryStable's doc",
            );
          }
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M3 affine4 agreement leg");

    // ----- Scheduled flat-lift affine4 agreement — GATING ---------------
    // A second compile-gated pipeline proves the schedule reaches affine4
    // source generation as well as its params/maps packers. The view is an
    // exact flat lift, but the CPU oracle and WGSL both execute the 4D core.
    {
      const cfg: SurfaceKernelConfig = {
        core: "affine4",
        variant: "private",
        width: SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `${SURFACE_SCHEDULE_ROW_4D} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface scheduled agreement — ${label}`);
      let scheduledPipeline4: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine4",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          schedule: surfaceScheduleKernelSpec(scheduledSystem4.de),
        });
        ({ pipeline: scheduledPipeline4 } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (scheduledPipeline4 !== null) {
        await ensureSurface4EvalBuffers(
          device,
          bindGroupLayout,
          scheduledSystem4,
        );
        const gpu = await runSurfaceEvalDispatch(
          device,
          scheduledPipeline4,
          scheduledSystem4,
          cfg.wg,
        );
        const row = compareSurface4Agreement(scheduledSystem4, cfg, gpu);
        results.agreement.push(row);
        const excluded = row.excluded ?? 0;
        if (excluded > SURFACE_AFFINE4_EXCLUDED_CAP) {
          affine4GateFail = true;
          results.notes.push(
            `affine4 agreement ${scheduledSystem4.name}: excluded ${String(excluded)}/${String(
              row.n,
            )} queries (> ${String(SURFACE_AFFINE4_EXCLUDED_CAP)}) from the ` +
              "oracle-continuity gate",
          );
        }
      }
      render();
    }

    await canaryCheck("the scheduled flat-4D agreement leg");

    // ----- Graph-directed flat-lift affine4 agreement — GATING ----------
    {
      const cfg: SurfaceKernelConfig = {
        core: "affine4",
        variant: "private",
        width: SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `${SURFACE_CHAOS_ROW_4D} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface xaos agreement — ${label}`);
      let chaosPipeline4: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine4",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          chaos: surfaceChaosKernelSpec(chaosSystem4.de),
          stateBounds: surfaceChaosStateBounds(chaosSystem4.de),
        });
        ({ pipeline: chaosPipeline4 } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (chaosPipeline4 !== null) {
        await ensureSurface4EvalBuffers(device, bindGroupLayout, chaosSystem4);
        const gpu = await runSurfaceEvalDispatch(
          device,
          chaosPipeline4,
          chaosSystem4,
          cfg.wg,
        );
        const row = compareSurface4Agreement(chaosSystem4, cfg, gpu);
        results.agreement.push(row);
        const excluded = row.excluded ?? 0;
        if (excluded > SURFACE_AFFINE4_EXCLUDED_CAP) {
          affine4GateFail = true;
          results.notes.push(
            `affine4 agreement ${chaosSystem4.name}: excluded ${String(excluded)}/${String(
              row.n,
            )} queries (> ${String(SURFACE_AFFINE4_EXCLUDED_CAP)}) from the ` +
              "oracle-continuity gate",
          );
        }
      }
      render();
    }

    await canaryCheck("the graph-directed flat-4D agreement leg");

    // ----- Root visibility 4D agreement — GATING ------------------------
    for (const sys of rootHiddenSystems4) {
      const fold = deHasFolds4(sys.de);
      const cfg: SurfaceKernelConfig = {
        core: fold ? "fold4" : "affine4",
        variant: "private",
        width: fold ? SURFACE_FOLD_BEAM_WIDTH : SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `${sys.name} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface root visibility — ${label}`);
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: cfg.core,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          ...surfaceRootHiddenKernelSpec(sys.de),
        });
        const { pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        );
        await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const row = fold
          ? compareSurfaceFold4Agreement(sys, cfg, gpu)
          : compareSurface4Agreement(sys, cfg, gpu);
        results.agreement.push(row);
        const excluded = row.excluded ?? 0;
        const cap = fold
          ? SURFACE_FOLD4_EXCLUDED_CAP
          : SURFACE_AFFINE4_EXCLUDED_CAP;
        if (excluded > cap) {
          affine4GateFail = true;
          results.notes.push(
            `root visibility ${sys.name}: excluded ${String(excluded)}/${String(
              row.n,
            )} queries (> ${String(cap)}) from the oracle-continuity gate`,
          );
        }
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    await canaryCheck("the root-visibility 4D agreement leg");

    // ----- M4: the FOLD4 core's agreement leg -----
    // The fold frontier one dimension up, behind the SAME view lift as M3
    // — `descendFold4` refine=FALSE (surface-de-4d.ts) as the fold4
    // GLSL/WGSL body marches it — pinned against the COMPOSED f64 oracle
    // at `refined=false` (`estimateSurface4Composed`'s doc). TWO widths,
    // one pipeline each, both dispatched against the SAME four systems'
    // buffers (the params/maps/queries data doesn't depend on kernel
    // width — only the compiled source does): `SURFACE_FOLD_BEAM_WIDTH`
    // (12) is the CPU oracle's own fixed frontier width, so it GATES; 4 is
    // the same narrow-width erosion measurement 3D's fold rows
    // already run, informational only
    // (`compareSurfaceFold4Agreement`'s `gating` rule — the 3D fold row's
    // idiom, not M3's fixed-width "always gate"). Private variant, stage2
    // off always: the fold4 frontier is function-scope private by
    // construction and the branch-and-bound skips are not emitted at all
    // (surface-de-gpu.ts's module doc), so there is no variant/stage2
    // sweep to run here.
    const gpuByFold4Key = new Map<string, Float32Array>();
    if (fold4Systems.length > 0) {
      const fold4Configs: SurfaceKernelConfig[] = [
        {
          core: "fold4",
          variant: "private",
          width: SURFACE_FOLD_BEAM_WIDTH,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        },
        {
          core: "fold4",
          variant: "private",
          width: 4,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        },
      ];
      for (const cfg of fold4Configs) {
        const label = configLabel(cfg);
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let fold4Pipeline: GPUComputePipeline | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: "fold4",
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          ({ pipeline: fold4Pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (fold4Pipeline !== null) {
          const pipeline = fold4Pipeline;
          for (const sys of fold4Systems) {
            status(`agreement: ${label} × ${sys.name}…`);
            await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
            const gpu = await runSurfaceEvalDispatch(
              device,
              pipeline,
              sys,
              cfg.wg,
            );
            gpuByFold4Key.set(`${sys.name}|${String(cfg.width)}`, gpu);
            const row = compareSurfaceFold4Agreement(sys, cfg, gpu);
            results.agreement.push(row);
            // Excluded count doesn't depend on kernel width (the
            // classifier is a pure CPU-oracle question, computed once at
            // system-build time) — check the cap once, off the GATING
            // row, so a system doesn't earn two identical notes.
            if (cfg.width === SURFACE_FOLD_BEAM_WIDTH) {
              const excluded = row.excluded ?? 0;
              const cap = fold4ExcludedCap(sys.name);
              if (excluded > cap) {
                fold4GateFail = true;
                results.notes.push(
                  `fold4 agreement ${sys.name}: excluded ${excluded}/${row.n} ` +
                    `queries (> ${cap}) from the oracle-continuity gate — ` +
                    "see surface4QueryStable's doc",
                );
              }
            }
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        render();
      }

      // M4's slabExt A/B (mirrors runSurfaceAff4SweepLeg's own
      // slab/no-slab comparison + note wording, one estimator class over):
      // fold4Boxfold's own sliceHalfW is 0, so surface-de-gpu.ts's
      // `slabExt` doc applies verbatim — segmentRadius4(q, 0) is length(q)
      // bit for bit, so the slabExt:false kernel (the h=0-only body, no
      // ext registers) must agree with the shipped slabExt (default/true)
      // kernel elementwise on the SAME 700-query batch already dispatched
      // above, at the production width.
      const boxfold = fold4Systems.find((s) => s.name === "fold4Boxfold");
      const gpuSlab = gpuByFold4Key.get(
        `fold4Boxfold|${String(SURFACE_FOLD_BEAM_WIDTH)}`,
      );
      if (!boxfold || !gpuSlab) {
        results.notes.push(
          "fold4 slabExt A/B: skipped — fold4Boxfold's w12 row did not run (see notes)",
        );
      } else {
        const wg = surfaceWgFor(config, "private");
        status("fold4 slabExt A/B: compiling…");
        activity.setState("gpu", "Surface DE fold4 slabExt A/B");
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: "fold4",
            width: SURFACE_FOLD_BEAM_WIDTH,
            workgroupSize: wg,
            sharedFrontier: false,
            bnbStage2: false,
            slabExt: false,
          });
          const { pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            "surface-de eval fold4 noslab",
          );
          status("fold4 slabExt A/B: fold4Boxfold…");
          await ensureSurface4EvalBuffers(device, bindGroupLayout, boxfold);
          const gpuNoslab = await runSurfaceEvalDispatch(
            device,
            pipeline,
            boxfold,
            wg,
          );
          let mismatches = 0;
          let maxAbs = 0;
          for (let i = 0; i < gpuSlab.length; i++) {
            if (gpuSlab[i] !== gpuNoslab[i]) {
              mismatches++;
              maxAbs = Math.max(maxAbs, Math.abs(gpuSlab[i] - gpuNoslab[i]));
            }
          }
          const tol =
            SURFACE_FOLD4_SLABEXT_TOL_FACTOR * boxfold.de.boundingRadius;
          const withinTolerance = maxAbs <= tol;
          results.crossChecks.push({
            kind: "slabext-on-vs-off",
            system: boxfold.name,
            width: SURFACE_FOLD_BEAM_WIDTH,
            n: gpuSlab.length,
            mismatches,
            maxDelta: maxAbs,
            note:
              mismatches === 0
                ? "exact — sliceHalfW 0 makes segmentRadius4(q, 0) length(q) bit for bit"
                : withinTolerance
                  ? "sub-tolerance mismatches (fma/contraction noise)"
                  : "MISMATCH — slabExt true/false must agree at sliceHalfW 0 (surface-de-gpu-options.ts's slabExt doc)",
          });
          if (!withinTolerance) {
            fold4SlabExtFailed = true;
            results.notes.push(
              `fold4 slabExt A/B ${boxfold.name}: ${String(mismatches)} mismatches, ` +
                `maxAbs ${maxAbs.toExponential(2)} exceeds tolerance ${tol.toExponential(2)} — ` +
                "slabExt true/false DISAGREE at sliceHalfW 0, failing the leg",
            );
          }
        } catch (e) {
          fold4SlabExtFailed = true;
          results.notes.push(`fold4 slabExt A/B: ${describeError(e)}`);
        }
        render();
      }
    }

    await canaryCheck("the M4 fold4 agreement leg");

    // ----- M5: the 4D LENS agreement leg -----
    // The fold-FINAL lens (`descendLens4`) wrapped around EITHER 4D core,
    // pinned against the SAME composed-oracle machinery M3/M4 already use —
    // `de.foldFinal` alone routes `estimateDistance4`/`estimateDistance4Refined`
    // through `descendLens4` (surface-de-4d.ts), so `estimateSurface4Composed`'s
    // calls in the fixture loop above already pin the lens; this leg only
    // adds the GPU side. `lens4AffineSystems` (three systems) wrap the
    // REFINED affine4 ladder — fold-free base maps (`pentatope`), so the
    // wrapper's root descents are the plain refined descent, mirroring
    // `estimateDistance4Refined` exactly like M3's rows — and ALWAYS gate,
    // one fixed-width-4 pipeline for all three (M3's shape). `lens4FoldSystems`
    // (one system) wraps the FOLD frontier — a fold base (`fold4Boxfold`'s
    // pair), so the wrapper routes through `descendFold4` and mirrors PLAIN
    // `estimateDistance4` — and sweeps the SAME two widths as M4 (12 gates,
    // 4 is the narrow-width erosion measurement, informational).
    if (lens4AffineSystems.length > 0) {
      const lens4AffineConfig: SurfaceKernelConfig = {
        core: "affine4",
        variant: "private",
        width: SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `lens4 ${configLabel(lens4AffineConfig)}`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      let lens4AffinePipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "affine4",
          lens: true,
          lensPost: true,
          width: lens4AffineConfig.width,
          workgroupSize: lens4AffineConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: lens4AffinePipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (lens4AffinePipeline !== null) {
        const pipeline = lens4AffinePipeline;
        for (const sys of lens4AffineSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            lens4AffineConfig.wg,
          );
          const row = compareSurface4Agreement(sys, lens4AffineConfig, gpu);
          results.agreement.push(row);
          const excluded = row.excluded ?? 0;
          const cap = lens4ExcludedCap(sys.name);
          if (excluded > cap) {
            lens4GateFail = true;
            results.notes.push(
              `lens4 agreement ${sys.name}: excluded ${excluded}/${row.n} ` +
                `queries (> ${cap}) from the oracle-continuity gate — ` +
                "see surface4QueryStable's doc",
            );
          }
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    if (lens4FoldSystems.length > 0) {
      const lens4FoldConfigs: SurfaceKernelConfig[] = [
        {
          core: "fold4",
          variant: "private",
          width: SURFACE_FOLD_BEAM_WIDTH,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        },
        {
          core: "fold4",
          variant: "private",
          width: 4,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        },
      ];
      for (const cfg of lens4FoldConfigs) {
        const label = `lens4 ${configLabel(cfg)}`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let lens4FoldPipeline: GPUComputePipeline | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: "fold4",
            lens: true,
            lensPost: true,
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          ({ pipeline: lens4FoldPipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (lens4FoldPipeline !== null) {
          const pipeline = lens4FoldPipeline;
          for (const sys of lens4FoldSystems) {
            status(`agreement: ${label} × ${sys.name}…`);
            await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
            const gpu = await runSurfaceEvalDispatch(
              device,
              pipeline,
              sys,
              cfg.wg,
            );
            const row = compareSurfaceFold4Agreement(sys, cfg, gpu);
            results.agreement.push(row);
            if (cfg.width === SURFACE_FOLD_BEAM_WIDTH) {
              const excluded = row.excluded ?? 0;
              const cap = lens4ExcludedCap(sys.name);
              if (excluded > cap) {
                lens4GateFail = true;
                results.notes.push(
                  `lens4 agreement ${sys.name}: excluded ${excluded}/${row.n} ` +
                    `queries (> ${cap}) from the oracle-continuity gate — ` +
                    "see surface4QueryStable's doc",
                );
              }
            }
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        render();
      }
    }

    // The pack-guard pin (CPU-only, no GPU dispatch): a SWIRL-final DE
    // queried through a nonzero sliceHalfW must be REFUSED by
    // `packSurface4GpuParams` (`slabSupported4` — the swirl inverse bends
    // the segment with no point cover in this frame), while a
    // spherefold-final DE must PACK: the bounded midpoint cover is that
    // system's slab answer. Neither system touches the GPU (the pack alone
    // is under test), so both run once here. Checks the CAUGHT message
    // too, not just "did it throw": a throw for the WRONG reason (e.g.
    // the footprint guard, which these calls deliberately avoid by
    // omitting `footprint`) would false-pass a regressed slab guard.
    {
      const guardFinal: Transform = {
        id: 197,
        position: [0.05, 0.1, 0],
        rotation: [0.2, 0.1, 0],
        scale: [0.8, 0.8, 0.8],
        w: { position: 0.07, rotation: { yw: -0.15 } },
        variations: [{ type: "spherefold", weight: 0.6 }],
      };
      const guardDe = buildSurfaceDE4(pentatope(), guardFinal);
      const guardView = {
        rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        w0: 0,
        sliceHalfW: 0.1 * guardDe.boundingRadius,
      };
      let spherefoldRefused = false;
      let spherefoldMessage = "";
      try {
        packSurface4GpuParams(guardDe, guardView, { itemCount: 1, cutoff: 0 });
      } catch (e) {
        spherefoldRefused = true;
        spherefoldMessage = describeError(e);
      }
      if (spherefoldRefused) {
        lens4PackGuardFailed = true;
        results.notes.push(
          "pack-guard: packSurface4GpuParams refused a spherefold-final DE " +
            `under sliceHalfW > 0 — "${spherefoldMessage}" — the bounded ` +
            "midpoint cover makes that system supported (slabSupported4)",
        );
      } else {
        results.notes.push(
          "pack-guard: spherefold-final slab packs (the cover's system)",
        );
      }
      const guardSwirlDe = buildSurfaceDE4(
        pentatope(),
        surfaceLensSwirlFinal(true),
      );
      let swirlRefused = false;
      let swirlMessage = "";
      try {
        packSurface4GpuParams(
          guardSwirlDe,
          {
            rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            w0: 0,
            sliceHalfW: 0.1 * guardSwirlDe.boundingRadius,
          },
          { itemCount: 1, cutoff: 0 },
        );
      } catch (e) {
        swirlRefused = true;
        swirlMessage = describeError(e);
      }
      if (!swirlRefused || !swirlMessage.includes("slabSupported4")) {
        lens4PackGuardFailed = true;
        results.notes.push(
          swirlRefused
            ? `pack-guard: packSurface4GpuParams threw for the WRONG reason — "${swirlMessage}" — expected the slabSupported4 slab refusal`
            : "pack-guard: packSurface4GpuParams did NOT throw for a " +
                "swirl-final DE under sliceHalfW > 0 — the slabSupported4 " +
                "refusal regressed (surface-de-gpu.ts)",
        );
      } else {
        results.notes.push(
          `pack-guard: swirl-final slab refusal confirmed — ${swirlMessage}`,
        );
      }
    }

    await canaryCheck("the M5 lens4 agreement leg");

    // ----- M5b: the nonlinear slab COVER's agreement leg — GATING -----
    // The bounded midpoint cover (surface-de-4d.ts's
    // estimateDistance4SlabCover) as BOTH 4D descent cores answer it:
    // `estimateSurface4Composed` routes a supported nonlinear slab through
    // the public cover automatically, so the fixture loops below already
    // built the CPU side; this leg only adds the GPU side. Three fixture
    // families, each at h = 0 (the bit-identity row), h = 0.10 R and
    // h = 0.25 R under two different pose rotors — the shipped samples per
    // slab query, 16 for the production count, so this leg's whole point
    // is that CPU f64 and GPU f32 agree WHILE the work multiplies:
    //   · `cover4SpherePair` — the recursive spherefold pair, a FOLD base
    //     (`deHasFolds4`), so the cover wraps the fold4 frontier and the
    //     oracle is the PLAIN estimator (`refined = false`, M4's arm);
    //   · `cover4MandelFinal` — the mandelbox FINAL lens over `pentatope`
    //     (fold-free base), so the cover wraps the affine4 ladder UNDER
    //     the lens and the oracle is the REFINED estimator (M5's affine
    //     arm) — the "final lens" half the cover exists for;
    //   · `cover4BoxKifs` — four of the Hyperbox KIFS's maps, the wide box
    //     fans the covered fold4 body steps over in runs, against an oracle
    //     that walks every branch.
    // Every row GATES: the fold row at the CPU's fixed frontier width
    // (M4's gating rule), the affine row always (M3's). The h=0 rows also
    // get the identity A/B: the cover wrapper's `sliceHalfW <= 0.0` branch
    // IS the point body, so the covered kernel must agree with the
    // `slabExt: false` point kernel within the M4 slabExt tolerance.
    {
      const cover4Defs: {
        name: string;
        seed: number;
        transforms: Transform[];
        finalTransform: Transform | null;
        share: number;
        view4: (de: SurfaceDE4) => SurfaceGpu4View;
      }[] = [];
      const coverRotorA = symmetryRotation4("yw", 0.55);
      const coverRotorB = symmetryRotation4("xw", 0.62);
      const addCoverFixture = (
        prefix: string,
        seed: number,
        transforms: Transform[],
        finalTransform: Transform | null,
        share = 1,
      ): void => {
        cover4Defs.push(
          {
            name: `${prefix}H0`,
            seed,
            transforms,
            finalTransform,
            share,
            view4: (de) => ({
              rotor: coverRotorA,
              w0: 0.15 * de.boundingRadius,
              sliceHalfW: 0,
            }),
          },
          {
            name: `${prefix}H10`,
            seed: seed + 1,
            transforms,
            finalTransform,
            share,
            view4: (de) => ({
              rotor: coverRotorA,
              w0: 0.15 * de.boundingRadius,
              sliceHalfW: 0.1 * de.boundingRadius,
            }),
          },
          {
            name: `${prefix}H25`,
            seed: seed + 2,
            transforms,
            finalTransform,
            share,
            view4: (de) => ({
              rotor: coverRotorB,
              w0: 0.08 * de.boundingRadius,
              sliceHalfW: 0.25 * de.boundingRadius,
            }),
          },
        );
      };
      addCoverFixture(
        "cover4SpherePair",
        561,
        surfaceCover4SpherefoldPair(),
        null,
      );
      addCoverFixture(
        "cover4MandelFinal",
        571,
        pentatope(),
        surfaceLens4MandelboxFinal(),
      );
      addCoverFixture(
        "cover4BoxKifs",
        581,
        surfaceCover4BoxKifs(),
        null,
        COVER4_BOX_KIFS_SHARE,
      );
      const cover4Systems: Surface4SystemState[] = [];
      for (const def of cover4Defs) {
        status(`cpu oracle: ${def.name}…`);
        activity.setState("cpu", `Surface cover CPU oracle — ${def.name}`);
        await new Promise<void>((resolve) => setTimeout(resolve));
        const eligibility = analyzeSurfaceSystem4(
          def.transforms,
          def.finalTransform,
        );
        if (eligibility.status === "ineligible") {
          throw new Error(
            `cover4 bench fixture ${def.name} is ineligible: ` +
              eligibility.reasons.join("; "),
          );
        }
        const de = buildSurfaceDE4(def.transforms, def.finalTransform);
        // The fixtures must actually NEED the cover: one that regressed to
        // slabExact4 would pass this leg through the exact segment path
        // and pin nothing about the cover.
        if (slabExact4(de)) {
          throw new Error(
            `cover4 bench fixture ${def.name} is slabExact4 — the cover is ` +
              "not what this row would exercise",
          );
        }
        if (!slabSupported4(de)) {
          throw new Error(
            `cover4 bench fixture ${def.name} is not slabSupported4 — the ` +
              "public entry (and the packer) would refuse its slab",
          );
        }
        // The core the app routes: a fold base takes the PLAIN fold4
        // frontier, a fold-free base the REFINED affine4 ladder — the
        // same `deHasFolds4` split M4/M5 use, and the same `refined` the
        // CPU oracle must be asked for.
        const refined = !deHasFolds4(de);
        const view4 = def.view4(de);
        const queries = affine4Queries(
          de,
          view4,
          def.seed,
          refined,
          undefined,
          def.share,
        );
        const cpu = queries.map((q) =>
          estimateSurface4Composed(de, view4, q, refined),
        );
        const R = surface4ToleranceR(de);
        const stable = cpu.map((c, i) =>
          surface4QueryStable(
            de,
            view4,
            queries[i],
            c,
            surfaceEvalTol(c, R),
            refined,
          ),
        );
        cover4Systems.push({
          name: def.name,
          de,
          view4,
          transforms: def.transforms,
          queries,
          cpu,
          stable,
        });
        render();
      }
      const cover4Gpu = new Map<string, Float32Array>();
      const cover4Groups = [
        {
          name: "cover4-fold",
          core: "fold4" as const,
          lens: false,
          lensPost: false,
          width: SURFACE_FOLD_BEAM_WIDTH,
          systems: cover4Systems.filter((sys) => deHasFolds4(sys.de)),
          compare: compareSurfaceFold4Agreement,
        },
        {
          name: "cover4-affine",
          core: "affine4" as const,
          lens: true,
          // The bench lens fixtures all carry a post (`SURFACE_BENCH_POST`),
          // so the kernel must compile the post inverse the CPU oracle's
          // `descendLens4` applies — M5's own `lensPost: true`. Without it
          // the cover samples a DIFFERENT lensed object (measured: 686/700
          // rows at ~0.6 absolute error before this flag was added).
          lensPost: true,
          width: SURFACE_AFFINE_LADDER_WIDTH,
          systems: cover4Systems.filter((sys) => !deHasFolds4(sys.de)),
          compare: compareSurface4Agreement,
        },
      ];
      for (const group of cover4Groups) {
        if (group.systems.length === 0) continue;
        const cfg: SurfaceKernelConfig = {
          core: group.core,
          variant: "private",
          width: group.width,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        };
        const label = `cover4 ${configLabel(cfg)}${group.lens ? " lens" : ""}`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let pipeline: GPUComputePipeline | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: group.core,
            lens: group.lens,
            lensPost: group.lensPost,
            slabExt: true,
            slabCover: true,
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          ({ pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (pipeline !== null) {
          for (const sys of group.systems) {
            status(`agreement: ${label} × ${sys.name}…`);
            await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
            const gpu = await runSurfaceEvalDispatch(
              device,
              pipeline,
              sys,
              cfg.wg,
            );
            cover4Gpu.set(sys.name, gpu);
            const row = group.compare(sys, cfg, gpu);
            results.agreement.push(row);
            const excluded = row.excluded ?? 0;
            const cap = cover4ExcludedCap(sys.name);
            if (excluded > cap) {
              cover4GateFail = true;
              results.notes.push(
                `cover4 agreement ${sys.name}: excluded ${String(excluded)}/${String(
                  row.n,
                )} queries (> ${String(cap)}) from the oracle-continuity gate — ` +
                  "see surface4QueryStable's doc",
              );
            }
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        render();

        // The h=0 identity pin: the cover wrapper's `sliceHalfW <= 0.0`
        // branch is the point body verbatim, so the covered kernel must
        // agree with the `slabExt: false` point kernel elementwise on the
        // same queries — the M4 slabExt A/B's shape, one wrapper over.
        const h0Systems = group.systems.filter(
          (sys) => sys.view4.sliceHalfW === 0,
        );
        if (h0Systems.length > 0) {
          status(`${group.name} cover identity A/B: compiling…`);
          activity.setState(
            "gpu",
            `Surface DE ${group.name} cover identity A/B`,
          );
          try {
            const code = surfaceDeKernelWgsl({
              mode: "eval",
              core: group.core,
              lens: group.lens,
              lensPost: group.lensPost,
              slabExt: false,
              width: group.width,
              workgroupSize: cfg.wg,
              sharedFrontier: false,
              bnbStage2: false,
            });
            const { pipeline: noslabPipeline } = await buildSurfacePipeline(
              device,
              pipelineLayout,
              code,
              "evalQueries",
              `surface-de eval ${group.name} noslab`,
            );
            for (const sys of h0Systems) {
              const gpuCover = cover4Gpu.get(sys.name);
              await ensureSurface4EvalBuffers(device, bindGroupLayout, sys);
              const gpuNoslab = await runSurfaceEvalDispatch(
                device,
                noslabPipeline,
                sys,
                cfg.wg,
              );
              let mismatches = 0;
              let maxAbs = 0;
              if (gpuCover !== undefined) {
                for (let i = 0; i < gpuCover.length; i++) {
                  if (gpuCover[i] !== gpuNoslab[i]) {
                    mismatches++;
                    maxAbs = Math.max(
                      maxAbs,
                      Math.abs(gpuCover[i] - gpuNoslab[i]),
                    );
                  }
                }
              }
              const tol =
                SURFACE_FOLD4_SLABEXT_TOL_FACTOR * sys.de.boundingRadius;
              const withinTolerance = gpuCover !== undefined && maxAbs <= tol;
              results.crossChecks.push({
                kind: "cover-on-vs-noslab",
                system: sys.name,
                width: group.width,
                n: gpuNoslab.length,
                mismatches,
                maxDelta: maxAbs,
                note:
                  gpuCover === undefined
                    ? "MISSING cover row — the h=0 cover dispatch did not run"
                    : mismatches === 0
                      ? "exact — the cover's h=0 branch is the point body bit for bit"
                      : withinTolerance
                        ? "sub-tolerance mismatches (fma/contraction noise)"
                        : "MISMATCH — the cover's h=0 branch must be the point body (surface-de-gpu-options.ts's slabCover doc)",
              });
              if (!withinTolerance) {
                cover4IdentityFailed = true;
                results.notes.push(
                  `${group.name} cover identity A/B ${sys.name}: ` +
                    `${String(mismatches)} mismatches, maxAbs ` +
                    `${maxAbs.toExponential(2)} exceeds tolerance ` +
                    `${tol.toExponential(2)} — the cover's h=0 branch does ` +
                    "NOT reproduce the point kernel",
                );
              }
            }
          } catch (e) {
            cover4IdentityFailed = true;
            results.notes.push(
              `${group.name} cover identity A/B: ${describeError(e)}`,
            );
          }
          render();
        }
      }
    }

    await canaryCheck("the M5b cover agreement leg");

    // ----- M5c: the TILED slab's agreement leg — GATING -----
    // The finite wall split (tiling.ts's tilingSlabPieces, mirrored by the
    // tiled 4D kernels' baked walls and cut enumerator) as the affine4 and
    // fold4 cores answer a slab THROUGH a finite reflection group: the
    // lifted segment splits at the wall crossings, each folded straight
    // piece feeds the untouched core with its own extent, and the answer
    // is min_j max(coreDE(F_j), clip term) — combined PER PIECE so the
    // clip intersection stays at one segment parameter. Two fixture
    // families, each at h = 0 (the identity row), h = 0.10 R and h = 0.25
    // R under two pose rotors — segment-exact fold sets only
    // (`slabExact4`), because the split-plus-cover composition is the
    // separate nonlinear slab work:
    //   · `tiled4Affine` — pentatope under A4 (aligned with tiling.ts's
    //     A4 chamber, matching the production surface-tiling gate), the
    //     affine4 ladder;
    //   · `tiled4Boxfold` — the boxfold pair under F4, the fold4 frontier.
    // The CPU oracle is the tiled composed f64 (the kernel's own lift in
    // f64, then the TILED public entry: refined on the affine arm, plain
    // on the fold arm — M4's refine rule). The h=0 rows also get the
    // identity A/B against the tiled POINT kernel (slabExt false): the
    // composed wrapper's `sliceHalfW <= 0.0` branch is that kernel's own
    // composition, and `segmentRadius4` at e = 0 IS `length(q)`.
    {
      const tiledSlabRotorA = symmetryRotation4("yw", 0.55);
      const tiledSlabRotorB = symmetryRotation4("xw", 0.62);
      const tiledSlabDefs: {
        name: string;
        seed: number;
        transforms: Transform[];
        tiling: ResolvedFiniteTiling;
        rotor: number[];
        w0f: number;
        hF: number;
      }[] = [];
      // This pentatope is aligned with tiling.ts's A4 chamber, matching
      // the production surface-tiling gate (the helper above).
      const tiledAlignedPentatopeFixtures = tiledAlignedPentatope();
      [
        {
          prefix: "tiled4Affine",
          seed: 581,
          transforms: tiledAlignedPentatopeFixtures,
          group: "a4" as const,
        },
        {
          prefix: "tiled4Boxfold",
          seed: 591,
          transforms: surfaceFold4Boxfold(),
          group: "f4" as const,
        },
      ].forEach(({ prefix, seed, transforms, group }) => {
        const tiling = resolveTiling({ group })!;
        (
          [
            ["H0", tiledSlabRotorA, 0.15, 0],
            ["H10", tiledSlabRotorA, 0.15, 0.1],
            ["H25", tiledSlabRotorB, 0.08, 0.25],
          ] as const
        ).forEach(([suffix, rotor, w0f, hF], index) => {
          tiledSlabDefs.push({
            name: `${prefix}${suffix}`,
            seed: seed + index,
            transforms,
            tiling,
            rotor,
            w0f,
            hF,
          });
        });
      });
      const tiledSlabSystems: Surface4SystemState[] = [];
      for (const def of tiledSlabDefs) {
        status(`cpu oracle: ${def.name}…`);
        activity.setState("gpu", `Surface tiled slab CPU oracle — ${def.name}`);
        await new Promise<void>((resolve) => setTimeout(resolve));
        const eligibility = analyzeSurfaceSystem4(def.transforms, null);
        if (eligibility.status === "ineligible") {
          throw new Error(
            `tiled slab bench fixture ${def.name} is ineligible: ` +
              eligibility.reasons.join("; "),
          );
        }
        const de = buildSurfaceDE4(def.transforms, null);
        // The fixtures must actually take the split: a system that
        // regressed out of slabExact4 would pass through the cover route
        // and pin nothing about the wall split.
        if (!slabExact4(de)) {
          throw new Error(
            `tiled slab bench fixture ${def.name} is not slabExact4 — ` +
              "the wall split is not what this row would exercise",
          );
        }
        const refined = !deHasFolds4(de);
        const view4: SurfaceGpu4View = {
          rotor: def.rotor,
          w0: def.w0f * de.boundingRadius,
          sliceHalfW: def.hF * de.boundingRadius,
        };
        const tiledComposed = (q: Vec3): number => {
          const composed = surface4ComposedQuery(view4, q);
          return refined
            ? estimateDistance4RefinedTiled(
                def.tiling,
                de,
                composed.p,
                0,
                composed.ext,
              )
            : estimateDistance4Tiled(def.tiling, de, composed.p, composed.ext);
        };
        const queries = affine4Queries(
          de,
          view4,
          def.seed,
          refined,
          tiledComposed,
        );
        const cpu = queries.map(tiledComposed);
        const R = surface4ToleranceR(de);
        const stable = cpu.map((c, i) =>
          surface4QueryStable(
            de,
            view4,
            queries[i],
            c,
            surfaceEvalTol(c, R),
            refined,
            tiledComposed,
          ),
        );
        tiledSlabSystems.push({
          name: def.name,
          de,
          view4,
          transforms: def.transforms,
          queries,
          cpu,
          stable,
        });
        render();
      }
      const tiledSlabGroups = [
        {
          name: "tiled4-slab-fold",
          core: "fold4" as const,
          width: SURFACE_FOLD_BEAM_WIDTH,
          systems: tiledSlabSystems.filter((sys) => deHasFolds4(sys.de)),
          compare: compareSurfaceFold4Agreement,
        },
        {
          name: "tiled4-slab-affine",
          core: "affine4" as const,
          width: SURFACE_AFFINE_LADDER_WIDTH,
          systems: tiledSlabSystems.filter((sys) => !deHasFolds4(sys.de)),
          compare: compareSurface4Agreement,
        },
      ];
      for (const group of tiledSlabGroups) {
        if (group.systems.length === 0) continue;
        const cfg: SurfaceKernelConfig = {
          core: group.core,
          variant: "private",
          width: group.width,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        };
        const label = `tiled4 slab ${configLabel(cfg)}`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let pipeline: GPUComputePipeline | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: group.core,
            slabExt: true,
            tiling: resolveTiling({
              group: group.core === "fold4" ? "f4" : "a4",
            }),
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          ({ pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (pipeline !== null) {
          for (const sys of group.systems) {
            status(`agreement: ${label} × ${sys.name}…`);
            await ensureSurface4EvalBuffers(
              device,
              bindGroupLayout,
              sys,
              resolveTiling({ group: group.core === "fold4" ? "f4" : "a4" }),
            );
            const gpu = await runSurfaceEvalDispatch(
              device,
              pipeline,
              sys,
              cfg.wg,
            );
            const row = group.compare(sys, cfg, gpu);
            results.agreement.push(row);
            const excluded = row.excluded ?? 0;
            const cap = cover4ExcludedCap(sys.name);
            if (excluded > cap) {
              results.notes.push(
                `tiled4 slab agreement ${sys.name}: excluded ${String(excluded)}/${String(row.n)} queries (> ${String(cap)}) from the oracle-continuity gate`,
              );
            }
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        render();

        // The h=0 identity pin: the composed tiling wrapper's
        // `sliceHalfW <= 0.0` branch is the tiled point wrapper's own
        // composition, and `segmentRadius4` at e = 0 IS `length(q)` — so
        // the slab kernel must agree with the `slabExt: false` tiled
        // point kernel elementwise on the same queries.
        const h0Systems = group.systems.filter(
          (sys) => sys.view4.sliceHalfW === 0,
        );
        if (h0Systems.length > 0 && pipeline !== null) {
          status(`${group.name} identity A/B: compiling…`);
          try {
            const code = surfaceDeKernelWgsl({
              mode: "eval",
              core: group.core,
              slabExt: false,
              tiling: resolveTiling({
                group: group.core === "fold4" ? "f4" : "a4",
              }),
              width: cfg.width,
              workgroupSize: cfg.wg,
              sharedFrontier: false,
              bnbStage2: false,
            });
            const { pipeline: noslabPipeline } = await buildSurfacePipeline(
              device,
              pipelineLayout,
              code,
              "evalQueries",
              `surface-de eval ${group.name} noslab`,
            );
            for (const sys of h0Systems) {
              await ensureSurface4EvalBuffers(
                device,
                bindGroupLayout,
                sys,
                resolveTiling({ group: group.core === "fold4" ? "f4" : "a4" }),
              );
              const gpuPoint = await runSurfaceEvalDispatch(
                device,
                noslabPipeline,
                sys,
                cfg.wg,
              );
              // Re-dispatch the composed pipeline on the same buffers.
              const gpuSlabValue = await runSurfaceEvalDispatch(
                device,
                pipeline,
                sys,
                cfg.wg,
              );
              let mismatches = 0;
              let maxAbs = 0;
              for (let i = 0; i < gpuPoint.length; i++) {
                if (gpuPoint[i] !== gpuSlabValue[i]) {
                  mismatches++;
                  maxAbs = Math.max(
                    maxAbs,
                    Math.abs(gpuPoint[i] - gpuSlabValue[i]),
                  );
                }
              }
              const tol =
                SURFACE_FOLD4_SLABEXT_TOL_FACTOR * sys.de.boundingRadius;
              const withinTolerance = maxAbs <= tol;
              results.crossChecks.push({
                kind: "tiled-slab-on-vs-noslab",
                system: sys.name,
                width: group.width,
                n: gpuPoint.length,
                mismatches,
                maxDelta: maxAbs,
                note:
                  mismatches === 0
                    ? "exact — the composed wrapper's h=0 branch is the tiled point kernel bit for bit"
                    : withinTolerance
                      ? "sub-tolerance mismatches (fma/contraction noise)"
                      : "MISMATCH — the composed wrapper's h=0 branch must reproduce the tiled point kernel (surface-de-gpu.ts's tiled slab doc)",
              });
              if (!withinTolerance) {
                cover4IdentityFailed = true;
                results.notes.push(
                  `${group.name} identity A/B ${sys.name}: ` +
                    `${String(mismatches)} mismatches, maxAbs ` +
                    `${maxAbs.toExponential(2)} exceeds tolerance ` +
                    `${tol.toExponential(2)}`,
                );
              }
            }
          } catch (e) {
            cover4IdentityFailed = true;
            results.notes.push(
              `${group.name} identity A/B: ${describeError(e)}`,
            );
          }
          render();
        }
      }
    }

    await canaryCheck("the M5c tiled slab agreement leg");

    // ----- M5d: the SPLIT-PLUS-COVER leg — the epic's acceptance
    // composition — GATING -----
    // The finite wall split (M5c) composed with the bounded midpoint
    // cover (M5b): the split enumerates the folded pieces exactly as the
    // segment-exact arm does; each folded straight piece is then answered
    // by the COVER over it — SLAB_COVER_PIECES point descents at the
    // piece's equally spaced midpoints, each certified `DE(mid) -
    // halfPiece` by the triangle inequality over a complete partition of
    // the piece — so the answer is min_j max(coverCert_j, clip term),
    // bounded work (pieces x 16 descents), no new soundness surface. Two
    // fixtures, each at h = 0 (the identity row), h = 0.10 R and h = 0.25
    // R under two pose rotors — M5b's cover pairings one tiling over:
    //   · `tiled4CoverMandel` — the A4-aligned pentatope under the
    //     mandelbox FINAL lens, the affine4 core UNDER the lens
    //     (`lens: true`, the M5b cover-affine pairing), the REFINED tiled
    //     oracle;
    //   · `tiled4CoverSphere` — the parameterized mandelbox+spherefold pair
    //     under F4 (24 walls, the widest split), the fold4 frontier, the
    //     PLAIN tiled oracle — AUTHORED fold lengths on both maps, so the
    //     cover reads the same radii the fold4 kernel packs, split across
    //     wall pieces.
    // The CPU oracle is the tiled composed f64 with the split's OWN
    // entry (the cover routes inside it); the kernel carries `slabCover:
    // true` AND the tiling, so the split-plus-cover arm generates beside
    // the baked walls. The h=0 rows also get the identity A/B against the
    // tiled POINT kernel (slabExt false, no cover): the composed h=0
    // branch is that kernel's own composition (fold once, point body,
    // clip) and `segmentRadius4` at e = 0 IS `length(q)`.
    {
      const tiledCoverRotorA = symmetryRotation4("yw", 0.55);
      const tiledCoverRotorB = symmetryRotation4("xw", 0.62);
      const tiledCoverDefs: {
        name: string;
        seed: number;
        transforms: Transform[];
        finalTransform: Transform | null;
        tiling: ResolvedFiniteTiling;
        rotor: number[];
        w0f: number;
        hF: number;
      }[] = [];
      (
        [
          {
            prefix: "tiled4CoverMandel",
            seed: 601,
            transforms: tiledAlignedPentatope(),
            finalTransform: surfaceLens4MandelboxFinal(),
            group: "a4" as const,
          },
          {
            prefix: "tiled4CoverSphere",
            seed: 611,
            transforms: surfaceFold4Parameterized(),
            finalTransform: null,
            group: "f4" as const,
          },
        ] as const
      ).forEach(({ prefix, seed, transforms, finalTransform, group }) => {
        const tiling = resolveTiling({ group })!;
        (
          [
            ["H0", tiledCoverRotorA, 0.15, 0],
            ["H10", tiledCoverRotorA, 0.15, 0.1],
            ["H25", tiledCoverRotorB, 0.08, 0.25],
          ] as const
        ).forEach(([suffix, rotor, w0f, hF], index) => {
          tiledCoverDefs.push({
            name: `${prefix}${suffix}`,
            seed: seed + index,
            transforms,
            finalTransform,
            tiling,
            rotor,
            w0f,
            hF,
          });
        });
      });
      const tiledCoverSystems: Surface4SystemState[] = [];
      for (const def of tiledCoverDefs) {
        status(`cpu oracle: ${def.name}…`);
        activity.setState(
          "cpu",
          `Surface cover-tiled CPU oracle — ${def.name}`,
        );
        await new Promise<void>((resolve) => setTimeout(resolve));
        const eligibility = analyzeSurfaceSystem4(
          def.transforms,
          def.finalTransform,
        );
        if (eligibility.status === "ineligible") {
          throw new Error(
            `tiled cover bench fixture ${def.name} is ineligible: ` +
              eligibility.reasons.join("; "),
          );
        }
        const de = buildSurfaceDE4(def.transforms, def.finalTransform);
        // The fixtures must actually NEED the composition: a segment-exact
        // system would pass through M5c's own wall-split rows and pin
        // nothing about the cover; a swirl/condensation system would be
        // refused before either.
        if (slabExact4(de)) {
          throw new Error(
            `tiled cover bench fixture ${def.name} is slabExact4 — the ` +
              "split-plus-cover arm is not what this row would exercise",
          );
        }
        if (!slabSupported4(de)) {
          throw new Error(
            `tiled cover bench fixture ${def.name} is not slabSupported4 — ` +
              "the tiled composition (and the packer) would refuse its slab",
          );
        }
        const refined = !deHasFolds4(de);
        const view4: SurfaceGpu4View = {
          rotor: def.rotor,
          w0: def.w0f * de.boundingRadius,
          sliceHalfW: def.hF * de.boundingRadius,
        };
        const tiledCoverComposed = (q: Vec3): number => {
          const composed = surface4ComposedQuery(view4, q);
          return refined
            ? estimateDistance4RefinedTiled(
                def.tiling,
                de,
                composed.p,
                0,
                composed.ext,
              )
            : estimateDistance4Tiled(def.tiling, de, composed.p, composed.ext);
        };
        const queries = affine4Queries(
          de,
          view4,
          def.seed,
          refined,
          tiledCoverComposed,
        );
        const cpu = queries.map(tiledCoverComposed);
        const R = surface4ToleranceR(de);
        const stable = cpu.map((c, i) =>
          surface4QueryStable(
            de,
            view4,
            queries[i],
            c,
            surfaceEvalTol(c, R),
            refined,
            tiledCoverComposed,
          ),
        );
        tiledCoverSystems.push({
          name: def.name,
          de,
          view4,
          transforms: def.transforms,
          queries,
          cpu,
          stable,
        });
        render();
      }
      const tiledCoverGroups = [
        {
          name: "tiled4-cover-fold",
          core: "fold4" as const,
          lens: false,
          lensPost: false,
          width: SURFACE_FOLD_BEAM_WIDTH,
          systems: tiledCoverSystems.filter((sys) => deHasFolds4(sys.de)),
          compare: compareSurfaceFold4Agreement,
        },
        {
          name: "tiled4-cover-affine",
          core: "affine4" as const,
          lens: true,
          lensPost: true,
          width: SURFACE_AFFINE_LADDER_WIDTH,
          systems: tiledCoverSystems.filter((sys) => !deHasFolds4(sys.de)),
          compare: compareSurface4Agreement,
        },
      ];
      for (const group of tiledCoverGroups) {
        if (group.systems.length === 0) continue;
        const cfg: SurfaceKernelConfig = {
          core: group.core,
          variant: "private",
          width: group.width,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        };
        const label = `tiled4 cover ${configLabel(cfg)}${group.lens ? " lens" : ""}`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        let pipeline: GPUComputePipeline | null = null;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: group.core,
            lens: group.lens,
            lensPost: group.lensPost,
            slabExt: true,
            slabCover: true,
            tiling: resolveTiling({
              group: group.core === "fold4" ? "f4" : "a4",
            }),
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
          });
          ({ pipeline } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (pipeline !== null) {
          for (const sys of group.systems) {
            status(`agreement: ${label} × ${sys.name}…`);
            await ensureSurface4EvalBuffers(
              device,
              bindGroupLayout,
              sys,
              resolveTiling({
                group: group.core === "fold4" ? "f4" : "a4",
              }),
            );
            const gpu = await runSurfaceEvalDispatch(
              device,
              pipeline,
              sys,
              cfg.wg,
            );
            const row = group.compare(sys, cfg, gpu);
            results.agreement.push(row);
            const excluded = row.excluded ?? 0;
            const cap = cover4ExcludedCap(sys.name);
            if (excluded > cap) {
              results.notes.push(
                `tiled4 cover agreement ${sys.name}: excluded ${String(excluded)}/${String(row.n)} queries (> ${String(cap)}) from the oracle-continuity gate`,
              );
            }
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        render();

        // The h=0 identity pin: the composed wrapper's
        // `sliceHalfW <= 0.0` branch is the tiled point kernel's own
        // composition (fold once, point body, clip), and `segmentRadius4`
        // at e = 0 IS `length(q)` — so the cover-tiled kernel must agree
        // with the `slabExt: false` tiled point kernel elementwise on the
        // same queries (M5c's identity A/B shape, one cover over).
        const h0Systems = group.systems.filter(
          (sys) => sys.view4.sliceHalfW === 0,
        );
        if (h0Systems.length > 0 && pipeline !== null) {
          status(`${group.name} identity A/B: compiling…`);
          try {
            const code = surfaceDeKernelWgsl({
              mode: "eval",
              core: group.core,
              lens: group.lens,
              lensPost: group.lensPost,
              slabExt: false,
              tiling: resolveTiling({
                group: group.core === "fold4" ? "f4" : "a4",
              }),
              width: group.width,
              workgroupSize: cfg.wg,
              sharedFrontier: false,
              bnbStage2: false,
            });
            const { pipeline: noslabPipeline } = await buildSurfacePipeline(
              device,
              pipelineLayout,
              code,
              "evalQueries",
              `surface-de eval ${group.name} noslab`,
            );
            for (const sys of h0Systems) {
              await ensureSurface4EvalBuffers(
                device,
                bindGroupLayout,
                sys,
                resolveTiling({
                  group: group.core === "fold4" ? "f4" : "a4",
                }),
              );
              const gpuPoint = await runSurfaceEvalDispatch(
                device,
                noslabPipeline,
                sys,
                cfg.wg,
              );
              // Re-dispatch the composed pipeline on the same buffers.
              const gpuCoverValue = await runSurfaceEvalDispatch(
                device,
                pipeline,
                sys,
                cfg.wg,
              );
              let mismatches = 0;
              let maxAbs = 0;
              for (let i = 0; i < gpuPoint.length; i++) {
                if (gpuPoint[i] !== gpuCoverValue[i]) {
                  mismatches++;
                  maxAbs = Math.max(
                    maxAbs,
                    Math.abs(gpuPoint[i] - gpuCoverValue[i]),
                  );
                }
              }
              const tol =
                SURFACE_FOLD4_SLABEXT_TOL_FACTOR * sys.de.boundingRadius;
              const withinTolerance = maxAbs <= tol;
              results.crossChecks.push({
                kind: "tiled-cover-on-vs-noslab",
                system: sys.name,
                width: group.width,
                n: gpuPoint.length,
                mismatches,
                maxDelta: maxAbs,
                note:
                  mismatches === 0
                    ? "exact — the split-plus-cover wrapper's h=0 branch is the tiled point kernel bit for bit"
                    : withinTolerance
                      ? "sub-tolerance mismatches (fma/contraction noise)"
                      : "MISMATCH — the split-plus-cover wrapper's h=0 branch must reproduce the tiled point kernel (surface-de-gpu.ts's tiled slab doc)",
              });
              if (!withinTolerance) {
                cover4IdentityFailed = true;
                results.notes.push(
                  `${group.name} identity A/B ${sys.name}: ` +
                    `${String(mismatches)} mismatches, maxAbs ` +
                    `${maxAbs.toExponential(2)} exceeds tolerance ` +
                    `${tol.toExponential(2)}`,
                );
              }
            }
          } catch (e) {
            cover4IdentityFailed = true;
            results.notes.push(
              `${group.name} identity A/B: ${describeError(e)}`,
            );
          }
          render();
        }
      }
    }

    await canaryCheck("the M5d split-plus-cover agreement leg");

    // ----- M7: the ESCAPE4 core's agreement leg — GATING -----
    // The forward escape-time orbit ONE DIMENSION UP, behind the 4D cores'
    // view lift — `escape-de-4d.ts`'s `estimateEscapeDistance4` as the
    // `core: "escape4"` kernel mirrors it — pinned against the COMPOSED
    // f64 oracle (`estimateEscape4Composed`: the kernel's own
    // `rotorInv · vec4f(p, w0)` lift in f64, then the estimator). Without
    // this leg that kernel is unverified code, which is the whole reason
    // the oracle-discipline pattern exists (`flame.ts` <-> `chaos-gpu.ts`,
    // one render mode over).
    //
    // Structurally it is M2's leg exactly — one pipeline for every system
    // (no width/variant/stage2 sweep: all three are inert on a forward
    // core), the escape leg's own 4-binding forward layout and buffers
    // helper, and the SAME two-layer chaotic-orbit gate at the SAME two
    // constants: pre-hoc, only ensemble-stable queries enter
    // (`forwardQueryStable`, capped by SURFACE_ESCAPE_EXCLUDED_CAP);
    // post-hoc, a residual failure is absolved only if some 1..4-ULP
    // neighbor orbit reproduces the GPU's value (`forwardShadowFlipVerified`,
    // capped by SURFACE_ESCAPE_FLIP_CAP). Reusing those caps rather than
    // minting escape4 twins is deliberate — it is the same recurrence, the
    // same query mix and the same classifier, and the measured exclusion
    // census (44-78 of 700) sits inside the 3D leg's own band.
    //
    // TWO THINGS DIFFER FROM M2, both of them the 4D tail's:
    //   - the params buffer is `packEscape4GpuParams(de, view4, …)`, which
    //     needs the system's frozen VIEW (rotor + w0), so the state
    //     carries one and the CPU oracle applies the identical lift;
    //   - the maps buffer is `packEscape4GpuMaps` in the `GpuMap4` layout
    //     (`SURFACE_GPU_MAP4_VEC4` vec4f per link, carrying a FORWARD 4x4)
    //     rather than the 3D `GpuMap`. This core DOES declare binding 1,
    //     exactly like `core: "escape"` — bulb is the one bindingless core
    //     left.
    //
    // Judge these rows on `--display=:0`, not SwiftShader alone: the escape
    // core's own lesson (a classifier that passed SwiftShader clean, then
    // real Iris flipped six "stable" rows) is a property of forward orbits,
    // not of the ambient dimension. The standing SwiftShader false failure
    // is on `escChainKaleido`, a 3D row; no escape4 row is implicated by
    // it, and any escape4 row that fails on a software rasteriser and
    // passes on a real driver should be reported with both columns rather
    // than absolved by analogy.
    if (escape4Systems.length > 0) {
      const escape4EvalConfig: SurfaceKernelConfig = {
        core: "escape4",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(escape4EvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const escape4Layout = surfaceForwardBindGroupLayout(device);
      const escape4PipelineLayout = device.createPipelineLayout({
        label: "surface-de escape4 pipeline layout",
        bindGroupLayouts: [escape4Layout],
      });
      let escape4Pipeline: GPUComputePipeline | null = null;
      let escape4CompileMs = 0;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "escape4",
          width: escape4EvalConfig.width,
          workgroupSize: escape4EvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: escape4Pipeline, compileMs: escape4CompileMs } =
          await buildSurfacePipeline(
            device,
            escape4PipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (escape4Pipeline !== null) {
        const pipeline = escape4Pipeline;
        for (const sys of escape4Systems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            escape4Layout,
            sys,
            packEscape4GpuParams(sys.de, sys.view4, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // The chain the kernel cycles through, in the 4D map layout.
            packEscape4GpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            escape4EvalConfig.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            // The comparator hands this closure 3D MARCHED points, so the
            // lift belongs inside it — the same f32 lift the kernel's
            // prologue performs (liftEscape4F32's doc).
            (q) =>
              estimateEscapeDistance4F32(sys.de, liftEscape4F32(sys.view4, q)),
            escape4EvalConfig,
            gpu,
            escape4CompileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "escape4")) {
            escape4GateFail = true;
            results.notes.push(note);
          }
          const flips = row.chaoticFlips ?? 0;
          if (flips > SURFACE_ESCAPE_FLIP_CAP) {
            escape4GateFail = true;
            results.notes.push(
              `escape4 agreement ${sys.name}: ${flips} verified chaotic ` +
                `flips (> ${SURFACE_ESCAPE_FLIP_CAP}) — a systematic ` +
                "disagreement is wearing chaos's costume; failing the leg",
            );
          }
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M7 escape4 agreement leg");

    // ----- M9: the MENGER core's agreement leg — GATING -----
    // The carve family's own leg, the descent legs' gate shape (fail=0,
    // no exclusions — the carve estimator is certified sound and NOT a
    // chaotic orbit, so no ensemble/ring/flip classifier applies) with the
    // forward legs' buffer helper (the core is bindingless, so it passes
    // its packed params and one zero stride like the bulb does).
    if (mengerSystems.length > 0) {
      const mengerEvalConfig: SurfaceKernelConfig = {
        core: "menger",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(mengerEvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const mengerLayout = surfaceForwardBindGroupLayout(device);
      const mengerPipelineLayout = device.createPipelineLayout({
        label: "surface-de menger pipeline layout",
        bindGroupLayouts: [mengerLayout],
      });
      let mengerPipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "menger",
          width: mengerEvalConfig.width,
          workgroupSize: mengerEvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: mengerPipeline } = await buildSurfacePipeline(
          device,
          mengerPipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (mengerPipeline !== null) {
        const pipeline = mengerPipeline;
        for (const sys of mengerSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            mengerLayout,
            sys,
            packMengerGpuParams(sys.de, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // One zero stride: the menger kernel declares no maps binding.
            new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
          );
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            mengerEvalConfig.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(sys, mengerEvalConfig, gpu),
          );
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M9 menger agreement leg");

    // ----- M10: the MENGER4 core's agreement leg — GATING -----
    // The carve one dimension up, behind the view lift — the composed
    // oracle (the f64 lift, then the estimator) and the f32 twin carrying
    // the same lift, exactly the M3/M7 discipline. No exclusions: the
    // carve is not chaotic and the lift is an isometry.
    if (menger4Systems.length > 0) {
      const menger4EvalConfig: SurfaceKernelConfig = {
        core: "menger4",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(menger4EvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const menger4Layout = surfaceForwardBindGroupLayout(device);
      const menger4PipelineLayout = device.createPipelineLayout({
        label: "surface-de menger4 pipeline layout",
        bindGroupLayouts: [menger4Layout],
      });
      let menger4Pipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "menger4",
          width: menger4EvalConfig.width,
          workgroupSize: menger4EvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: menger4Pipeline } = await buildSurfacePipeline(
          device,
          menger4PipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (menger4Pipeline !== null) {
        const pipeline = menger4Pipeline;
        for (const sys of menger4Systems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            menger4Layout,
            sys,
            packMenger4GpuParams(sys.de, sys.view4, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // One zero stride: the menger4 kernel declares no maps binding.
            new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
          );
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            menger4EvalConfig.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(sys, menger4EvalConfig, gpu),
          );
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the M10 menger4 agreement leg");

    // ----- S1: the SPHAIRA core's agreement leg — GATING -----
    // The sphairahedron family's own leg, the carve legs' gate shape
    // (fail=0, no exclusions — the scan fold is deterministic and bounded
    // work by the cap, so no ensemble/ring/flip classifier applies) with
    // the forward legs' buffer helper: the core DECLARES binding 1 (the
    // face/term/piece table wire), so the maps slot carries the packed
    // tables, not a zero stride.
    if (sphairaSystems.length > 0) {
      const sphairaEvalConfig: SurfaceKernelConfig = {
        core: "sphaira",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(sphairaEvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const sphairaLayout = surfaceForwardBindGroupLayout(device);
      const sphairaPipelineLayout = device.createPipelineLayout({
        label: "surface-de sphaira pipeline layout",
        bindGroupLayouts: [sphairaLayout],
      });
      let sphairaPipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "sphaira",
          width: sphairaEvalConfig.width,
          workgroupSize: sphairaEvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: sphairaPipeline } = await buildSurfacePipeline(
          device,
          sphairaPipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (sphairaPipeline !== null) {
        const pipeline = sphairaPipeline;
        for (const sys of sphairaSystems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            sphairaLayout,
            sys,
            packSphairaGpuParams(sys.de, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            // The face/term/piece tables: the kernel's own binding-1 wire.
            packSphairaGpuTables(sys.de),
          );
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            sphairaEvalConfig.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(sys, sphairaEvalConfig, gpu),
          );
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the S1 sphaira agreement leg");

    // ----- S2: the SPHAIRA4 core's agreement leg — GATING -----
    // The fold one dimension up, behind the view lift — the composed
    // oracle (the f64 lift, then the estimator) and the f32 twin carrying
    // the same lift, exactly the M3/M7 discipline. No exclusions: the scan
    // is deterministic and the lift an isometry.
    if (sphaira4Systems.length > 0) {
      const sphaira4EvalConfig: SurfaceKernelConfig = {
        core: "sphaira4",
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = configLabel(sphaira4EvalConfig);
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const sphaira4Layout = surfaceForwardBindGroupLayout(device);
      const sphaira4PipelineLayout = device.createPipelineLayout({
        label: "surface-de sphaira4 pipeline layout",
        bindGroupLayouts: [sphaira4Layout],
      });
      let sphaira4Pipeline: GPUComputePipeline | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "sphaira4",
          width: sphaira4EvalConfig.width,
          workgroupSize: sphaira4EvalConfig.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        ({ pipeline: sphaira4Pipeline } = await buildSurfacePipeline(
          device,
          sphaira4PipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        ));
      } catch (e) {
        compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      if (sphaira4Pipeline !== null) {
        const pipeline = sphaira4Pipeline;
        for (const sys of sphaira4Systems) {
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            sphaira4Layout,
            sys,
            packSphaira4GpuParams(sys.de, sys.view4, {
              itemCount: sys.queries.length,
              cutoff: 0,
            }),
            packSphairaGpuTables(sys.de),
          );
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            sphaira4EvalConfig.wg,
          );
          results.agreement.push(
            compareSurfaceAgreement(sys, sphaira4EvalConfig, gpu),
          );
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      render();
    }

    await canaryCheck("the S2 sphaira4 agreement leg");

    // ----- The SHAPE-TRAP agreement legs (escape/bulb/escape4 + trap) -----
    // The trap is COLOR ONLY, so the CPU oracle values are the plain legs'
    // own — what these rows pin is everything the channel appends to the
    // wire and the module: the baked-SDF compile, the trap params block at
    // its ONE offset per dimension (a misplaced append corrupts the frozen
    // fields, which the distance agreement catches immediately — the
    // lens4Fold corruption's class), and the pads that hold the plane
    // region under it. One representative fixture per family, under the
    // same forward-orbit classifier layers and caps as the plain legs; the
    // rows are distinguished by the "+trap" system name.
    {
      const trap = resolveShapeTrap({
        shape: PEACE_SIGN_SHAPE,
        position: [0.3, -0.2, 0.5],
        rotation: [0.2, 0, 0.4],
        scale: 0.5,
        mode: "threshold",
        threshold: 0.3,
        fade: 0.05,
      });
      const trapLegs: {
        family: "escape" | "bulb" | "escape4";
        sys:
          | SurfaceEscapeSystemState
          | SurfaceBulbSystemState
          | SurfaceEscape4SystemState
          | undefined;
      }[] = [
        {
          family: "escape",
          sys:
            escapeSystems.find((s) => s.name === "escChainPair") ??
            escapeSystems[0],
        },
        { family: "bulb", sys: bulbSystems[0] },
        { family: "escape4", sys: escape4Systems[0] },
      ];
      for (const leg of trapLegs) {
        const base = leg.sys;
        if (!base) continue;
        const cfg: SurfaceKernelConfig = {
          core: leg.family,
          variant: "private",
          width: SURFACE_FOLD_BEAM_WIDTH,
          stage2: false,
          wg: surfaceWgFor(config, "private"),
        };
        const label = `${configLabel(cfg)}+trap`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        const layout = surfaceForwardBindGroupLayout(device);
        const pipelineLayout = device.createPipelineLayout({
          label: `surface-de ${leg.family}+trap pipeline layout`,
          bindGroupLayouts: [layout],
        });
        let pipeline: GPUComputePipeline | null = null;
        let compileMs = 0;
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: leg.family,
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
            shapeTrap: PEACE_SIGN_SHAPE,
          });
          ({ pipeline, compileMs } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          ));
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        if (pipeline === null) continue;
        // A fresh state that SHARES the base fixture's queries and oracle
        // values (the trap moves no distance) but owns its buffers, so the
        // plain leg's cached set is untouched and the row's system name is
        // its own.
        if (leg.family === "escape") {
          const src = base as SurfaceEscapeSystemState;
          const sys: SurfaceEscapeSystemState = {
            ...src,
            name: `${src.name}+trap`,
            buffers: undefined,
          };
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            layout,
            sys,
            packEscapeGpuParams(
              sys.de,
              { itemCount: sys.queries.length, cutoff: 0 },
              null,
              trap,
            ),
            packEscapeGpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            cfg.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            (q) => estimateEscapeDistanceF32(sys.de, q),
            cfg,
            gpu,
            compileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "escape+trap")) {
            escapeGateFail = true;
            results.notes.push(note);
          }
          if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
            escapeGateFail = true;
            results.notes.push(
              `escape+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
                `verified chaotic flips (> ${SURFACE_ESCAPE_FLIP_CAP})`,
            );
          }
          destroySurfaceForwardEvalBuffers(sys);
        } else if (leg.family === "bulb") {
          const src = base as SurfaceBulbSystemState;
          const sys: SurfaceBulbSystemState = {
            ...src,
            name: `${src.name}+trap`,
            buffers: undefined,
          };
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            layout,
            sys,
            packBulbGpuParams(
              sys.de,
              { itemCount: sys.queries.length, cutoff: 0 },
              null,
              trap,
            ),
            // The bulb core declares no maps binding; one zero stride
            // fills the layout's slot exactly as the plain leg does.
            new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            cfg.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            (q) => estimateBulbDistanceF32(sys.de, q),
            cfg,
            gpu,
            compileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "bulb+trap")) {
            bulbGateFail = true;
            results.notes.push(note);
          }
          if ((row.chaoticFlips ?? 0) > SURFACE_BULB_FLIP_CAP) {
            bulbGateFail = true;
            results.notes.push(
              `bulb+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
                `verified chaotic flips (> ${SURFACE_BULB_FLIP_CAP})`,
            );
          }
          destroySurfaceForwardEvalBuffers(sys);
        } else {
          const src = base as SurfaceEscape4SystemState;
          const sys: SurfaceEscape4SystemState = {
            ...src,
            name: `${src.name}+trap`,
            buffers: undefined,
          };
          status(`agreement: ${label} × ${sys.name}…`);
          await ensureSurfaceForwardEvalBuffers(
            device,
            layout,
            sys,
            packEscape4GpuParams(
              sys.de,
              sys.view4,
              { itemCount: sys.queries.length, cutoff: 0 },
              null,
              trap,
            ),
            packEscape4GpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            cfg.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            sys.de.boundingRadius,
            (q) =>
              estimateEscapeDistance4F32(sys.de, liftEscape4F32(sys.view4, q)),
            cfg,
            gpu,
            compileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(row, "escape4+trap")) {
            escape4GateFail = true;
            results.notes.push(note);
          }
          if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
            escape4GateFail = true;
            results.notes.push(
              `escape4+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
                `verified chaotic flips (> ${SURFACE_ESCAPE_FLIP_CAP})`,
            );
          }
          destroySurfaceForwardEvalBuffers(sys);
        }
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }
    }

    // ----- Shape-trap GEOMETRY agreement (escape + escape4) -----
    // Unlike the color-only rows above, these two rows change the distance
    // value: the posed peace-sign SDF is divided by dr AFTER each sampled
    // link, admitted only at levels 0..2, then min-unioned with the ordinary
    // escape term. The dedicated f32 twins include that same term, so the
    // forward-orbit stability classifier still separates chaotic orbit
    // divergence from a shader/packer defect. Bulb is deliberately absent:
    // power maps are outside the conformal fold-only geometry gate.
    {
      const trap = resolveShapeTrap({
        shape: PEACE_SIGN_SHAPE,
        position: [0.3, -0.2, 0.5],
        rotation: [0.2, 0, 0.4],
        scale: 0.5,
        geometry: true,
        geometryLevelMin: 0,
        geometryLevelMax: 2,
      });
      const cfgFor = (core: "escape" | "escape4"): SurfaceKernelConfig => ({
        core,
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      });

      const escapeBase =
        escapeSystems.find((s) => s.name === "escChainPair") ??
        escapeSystems[0];
      if (escapeBase) {
        const cfg = cfgFor("escape");
        const label = `${configLabel(cfg)}+trap-geometry`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        const layout = surfaceForwardBindGroupLayout(device);
        const pipelineLayout = device.createPipelineLayout({
          label: "surface-de escape+trap-geometry pipeline layout",
          bindGroupLayouts: [layout],
        });
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: "escape",
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry: trap,
          });
          const { pipeline, compileMs } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          );
          const evalF32 = (q: Vec3): number =>
            estimateEscapeDistanceF32(escapeBase.de, q, trap);
          const cpu64 = escapeBase.queries.map((q) =>
            estimateEscapeDistance(
              escapeBase.de,
              q,
              ESCAPE_TIME_ITERATIONS,
              trap,
            ),
          );
          const geometryWins = cpu64.reduce(
            (count, distance, i) =>
              count + (distance < escapeBase.cpu64[i] ? 1 : 0),
            0,
          );
          results.notes.push(
            `escape+trap-geometry active samples ${geometryWins}/${cpu64.length}`,
          );
          // A numerically green row whose trap never wins only re-tests the
          // classic escape term. Keep a material activation population so
          // the real-driver gate genuinely reaches the new min-union.
          if (geometryWins < 32) {
            escapeGateFail = true;
            results.notes.push(
              `escape+trap-geometry activation too sparse: ${geometryWins}/${cpu64.length} (< 32)`,
            );
          }
          const R = escapeBase.de.boundingRadius;
          const sys: SurfaceEscapeSystemState = {
            ...escapeBase,
            name: `${escapeBase.name}+trap-geometry`,
            cpu64,
            cpu32: escapeBase.queries.map(evalF32),
            stable: cpu64.map((c64, i) =>
              forwardQueryStable(
                evalF32,
                escapeBase.queries[i],
                c64,
                surfaceEvalTol(c64, R),
              ),
            ),
            buffers: undefined,
          };
          await ensureSurfaceForwardEvalBuffers(
            device,
            layout,
            sys,
            packEscapeGpuParams(
              sys.de,
              { itemCount: sys.queries.length, cutoff: 0 },
              null,
              trap,
            ),
            packEscapeGpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            cfg.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            R,
            evalF32,
            cfg,
            gpu,
            compileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(
            row,
            "escape+trap-geometry",
          )) {
            escapeGateFail = true;
            results.notes.push(note);
          }
          if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
            escapeGateFail = true;
            results.notes.push(
              `escape+trap-geometry agreement ${sys.name}: ` +
                `${row.chaoticFlips ?? 0} verified chaotic flips ` +
                `(> ${SURFACE_ESCAPE_FLIP_CAP})`,
            );
          }
          destroySurfaceForwardEvalBuffers(sys);
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }

      const escape4Base = escape4Systems[0];
      if (escape4Base) {
        const cfg = cfgFor("escape4");
        const label = `${configLabel(cfg)}+trap-geometry`;
        status(`agreement: compiling ${label}…`);
        activity.setState("gpu", `Surface DE agreement — ${label}`);
        const layout = surfaceForwardBindGroupLayout(device);
        const pipelineLayout = device.createPipelineLayout({
          label: "surface-de escape4+trap-geometry pipeline layout",
          bindGroupLayouts: [layout],
        });
        try {
          const code = surfaceDeKernelWgsl({
            mode: "eval",
            core: "escape4",
            width: cfg.width,
            workgroupSize: cfg.wg,
            sharedFrontier: false,
            bnbStage2: false,
            shapeTrap: PEACE_SIGN_SHAPE,
            shapeTrapGeometry: trap,
          });
          const { pipeline, compileMs } = await buildSurfacePipeline(
            device,
            pipelineLayout,
            code,
            "evalQueries",
            `surface-de eval ${label}`,
          );
          const evalF32 = (q: Vec3): number =>
            estimateEscapeDistance4F32(
              escape4Base.de,
              liftEscape4F32(escape4Base.view4, q),
              trap,
            );
          const cpu64 = escape4Base.queries.map((q) =>
            estimateEscape4Composed(escape4Base.de, escape4Base.view4, q, trap),
          );
          const geometryWins = cpu64.reduce(
            (count, distance, i) =>
              count + (distance < escape4Base.cpu64[i] ? 1 : 0),
            0,
          );
          results.notes.push(
            `escape4+trap-geometry active samples ${geometryWins}/${cpu64.length}`,
          );
          if (geometryWins < 32) {
            escape4GateFail = true;
            results.notes.push(
              `escape4+trap-geometry activation too sparse: ${geometryWins}/${cpu64.length} (< 32)`,
            );
          }
          const R = escape4Base.de.boundingRadius;
          const sys: SurfaceEscape4SystemState = {
            ...escape4Base,
            name: `${escape4Base.name}+trap-geometry`,
            cpu64,
            cpu32: escape4Base.queries.map(evalF32),
            stable: cpu64.map((c64, i) =>
              forwardQueryStable(
                evalF32,
                escape4Base.queries[i],
                c64,
                surfaceEvalTol(c64, R),
              ),
            ),
            buffers: undefined,
          };
          await ensureSurfaceForwardEvalBuffers(
            device,
            layout,
            sys,
            packEscape4GpuParams(
              sys.de,
              sys.view4,
              { itemCount: sys.queries.length, cutoff: 0 },
              null,
              trap,
            ),
            packEscape4GpuMaps(sys.de),
          );
          const t0 = performance.now();
          const gpu = await runSurfaceEvalDispatch(
            device,
            pipeline,
            sys,
            cfg.wg,
          );
          const gpuMs = performance.now() - t0;
          const row = compareSurfaceForwardAgreement(
            sys,
            R,
            evalF32,
            cfg,
            gpu,
            compileMs,
            gpuMs,
          );
          results.agreement.push(row);
          for (const note of forwardExclusionBudgetNotes(
            row,
            "escape4+trap-geometry",
          )) {
            escape4GateFail = true;
            results.notes.push(note);
          }
          if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
            escape4GateFail = true;
            results.notes.push(
              `escape4+trap-geometry agreement ${sys.name}: ` +
                `${row.chaoticFlips ?? 0} verified chaotic flips ` +
                `(> ${SURFACE_ESCAPE_FLIP_CAP})`,
            );
          }
          destroySurfaceForwardEvalBuffers(sys);
        } catch (e) {
          compileFailed = true;
          results.notes.push(`agreement ${label}: ${describeError(e)}`);
        }
        render();
        await new Promise<void>((resolve) => setTimeout(resolve));
      }
    }

    await canaryCheck("the shape-trap agreement legs");

    // ----- Cross-checks (fold core only — see the M0 leg above) -----
    if (
      config.variants.includes("shared") &&
      config.variants.includes("private")
    ) {
      for (const sys of foldSystems) {
        for (const width of config.agreementWidths) {
          const a = gpuByKey.get(`${sys.name}|shared|${width}|true`);
          const b = gpuByKey.get(`${sys.name}|private|${width}|true`);
          if (!a || !b) continue;
          let mismatches = 0;
          let maxDelta = 0;
          for (let i = 0; i < a.length; i++) {
            if (!Object.is(a[i], b[i])) {
              mismatches++;
              maxDelta = Math.max(maxDelta, Math.abs(a[i] - b[i]));
            }
          }
          results.crossChecks.push({
            kind: "shared-vs-private",
            system: sys.name,
            width,
            n: a.length,
            mismatches,
            maxDelta,
            note:
              mismatches === 0
                ? "exact — same arithmetic, different frontier storage"
                : "MISMATCH — shared and private must be bit-equal at identical (width, stage2)",
          });
        }
      }
    }
    for (const sys of foldSystems) {
      const on = gpuByKey.get(
        `${sys.name}|${stage2OffVariant}|${stage2OffWidth}|true`,
      );
      const off = gpuByKey.get(
        `${sys.name}|${stage2OffVariant}|${stage2OffWidth}|false`,
      );
      if (!on || !off) continue;
      let mismatches = 0;
      let maxDelta = 0;
      for (let i = 0; i < on.length; i++) {
        if (!Object.is(on[i], off[i])) {
          mismatches++;
          maxDelta = Math.max(maxDelta, Math.abs(on[i] - off[i]));
        }
      }
      results.crossChecks.push({
        kind: "stage2-on-vs-off",
        system: sys.name,
        width: stage2OffWidth,
        n: on.length,
        mismatches,
        maxDelta,
        note: "informational — the skips are value no-ops, but f32 rounding may flip marginal skips; not verdict-affecting",
      });
    }
    render();

    await canaryCheck("the cross-check leg");

    // ----- Leg A: march-unproject agreement — GATING -----
    // The app path's ray derivation against the CPU emulator, at the exact
    // kernel config SurfaceComputeRenderer compiles. An agreement gate, so
    // it runs on software adapters too (the CI path), like the eval legs.
    let unprojFailed = false;
    {
      // The leg compiles a FOLD march kernel, so it only ever runs on a
      // fold system (the affine systems beside them march a
      // different core, whose march/shade legs are stages C's).
      const sys =
        foldSystems.find((s) => s.name === "mandelboxKifs") ?? foldSystems[0];
      if (!sys) {
        results.marchUnproject = {
          skipped: "no fold system built (see notes)",
        };
        render();
      } else {
        try {
          const row = await runSurfaceUnprojectLeg(
            device,
            sys,
            acquired.software,
            status,
            activity,
          );
          results.marchUnproject = row;
          if (row.truncated) {
            unprojFailed = true;
            results.notes.push(
              `march-unproject: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
                "agreement not verifiable, failing the leg",
            );
          } else if (row.failures > 0) {
            unprojFailed = true;
          }
        } catch (e) {
          unprojFailed = true;
          results.marchUnproject = { skipped: describeError(e) };
          results.notes.push(`march-unproject: ${describeError(e)}`);
        }
        render();
      }

      // Stage C: the same gate over a posted lens field class — the posted
      // affine core under the posted boxfold lens. Same truncation/failure
      // gating as the fold leg above.
      const lensSys = lensSystems.find(
        (s) => s.name === "lensBoxfoldPostOverAffine",
      );
      if (!lensSys) {
        results.marchUnprojectLens = {
          skipped: "lensBoxfoldPostOverAffine did not build (see notes)",
        };
        render();
      } else {
        try {
          const row = await runSurfaceUnprojectLeg(
            device,
            lensSys,
            acquired.software,
            status,
            activity,
          );
          results.marchUnprojectLens = row;
          if (row.truncated) {
            unprojFailed = true;
            results.notes.push(
              `march-unproject lens: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
                "agreement not verifiable, failing the leg",
            );
          } else if (row.failures > 0) {
            unprojFailed = true;
          }
        } catch (e) {
          unprojFailed = true;
          results.marchUnprojectLens = { skipped: describeError(e) };
          results.notes.push(`march-unproject lens: ${describeError(e)}`);
        }
        render();
      }

      // balloonMarch: the same gate through the balloon inverted-union —
      // one fold system's kernel with `balloon: true` at the rest regime
      // R = 1.6 (rest is what persists, and it measured clean; the 0.35
      // rough regime is the eval leg's to pin for values). Same
      // truncation/failure gating as the legs above, the silhouette-flip
      // machinery included (its caps unchanged).
      const balloonSys = foldSystems.find(
        (s) => s.name === "foldSpherefoldPair",
      );
      if (!balloonSys) {
        results.marchUnprojectBalloon = {
          skipped: "foldSpherefoldPair did not build (see notes)",
        };
        render();
      } else {
        try {
          const row = await runSurfaceUnprojectLeg(
            device,
            balloonSys,
            acquired.software,
            status,
            activity,
            1.6,
          );
          results.marchUnprojectBalloon = row;
          if (row.truncated) {
            unprojFailed = true;
            results.notes.push(
              `march-unproject balloon: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
                "agreement not verifiable, failing the leg",
            );
          } else if (row.failures > 0) {
            unprojFailed = true;
          }
        } catch (e) {
          unprojFailed = true;
          results.marchUnprojectBalloon = { skipped: describeError(e) };
          results.notes.push(`march-unproject balloon: ${describeError(e)}`);
        }
        render();
      }

      // M8: the same bounded unproject gate over Gearworks' condensation
      // field. Appended after the established three legs so their fixtures,
      // output ordering and measurements stay stable.
      const condensationSys = condensationSystems.find(
        (s) => s.name === "gearworksCondensation",
      );
      if (!condensationSys) {
        unprojFailed = true;
        results.marchUnprojectCondensation = {
          skipped: "gearworksCondensation did not build (see notes)",
        };
        results.notes.push(
          "march-unproject condensation: Gearworks fixture did not build — failing the leg",
        );
        render();
      } else {
        try {
          const row = await runSurfaceUnprojectLeg(
            device,
            condensationSys,
            acquired.software,
            status,
            activity,
          );
          results.marchUnprojectCondensation = row;
          if (row.truncated) {
            unprojFailed = true;
            results.notes.push(
              `march-unproject condensation: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
                "agreement not verifiable, failing the leg",
            );
          } else if (row.failures > 0) {
            unprojFailed = true;
          }
        } catch (e) {
          unprojFailed = true;
          results.marchUnprojectCondensation = {
            skipped: describeError(e),
          };
          results.notes.push(
            `march-unproject condensation: ${describeError(e)}`,
          );
        }
        render();
      }

      // The shipped scheduled hybrid through the same app-derived rays.
      // This leg has an extra anti-vacuity gate: it must dispatch, finish,
      // agree, and resolve a mixed hit/background raster on BOTH sides.
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          scheduledSystem,
          acquired.software,
          status,
          activity,
        );
        results.marchUnprojectSchedule = row;
        const acceptance = surfaceScheduleMarchAcceptance(row);
        results.notes.push(
          `march-unproject schedule ${row.system}: passes=${String(row.passes)} ` +
            `completed=${String(acceptance.completed)} agreed=${String(acceptance.agreed)} ` +
            `gpuHits=${String(row.gpuHits)}/${String(row.rays)} ` +
            `cpuHits=${String(row.cpuHits)}/${String(row.rays)} ` +
            `useful=${String(acceptance.gpuUseful && acceptance.cpuUseful)}`,
        );
        if (!acceptance.ok) {
          unprojFailed = true;
          results.notes.push(
            "march-unproject schedule: anti-vacuity gate failed — requires passes>0, " +
              "completion, failures=0, and a nonempty/non-full hit mix on GPU and CPU",
          );
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnprojectSchedule = { skipped: describeError(e) };
        results.notes.push(`march-unproject schedule: ${describeError(e)}`);
      }
      render();

      // The shipped isolated Fern | Sponge graph through the same
      // unprojected app rays. The explicit spec assertion plus the leg
      // driver's chaos-aware source options keep this from falling back to
      // the classic all-paths kernel.
      try {
        surfaceChaosKernelSpec(chaosSystem.de);
        const row = await runSurfaceUnprojectLeg(
          device,
          chaosSystem,
          acquired.software,
          status,
          activity,
        );
        results.marchUnprojectChaos = row;
        const acceptance = surfaceChaosMarchAcceptance(row);
        results.notes.push(
          `march-unproject chaos ${row.system}: passes=${String(row.passes)} ` +
            `completed=${String(acceptance.completed)} agreed=${String(acceptance.agreed)} ` +
            `gpuHits=${String(row.gpuHits)}/${String(row.rays)} ` +
            `cpuHits=${String(row.cpuHits)}/${String(row.rays)} ` +
            `useful=${String(acceptance.gpuUseful && acceptance.cpuUseful)}`,
        );
        if (!acceptance.ok) {
          unprojFailed = true;
          results.notes.push(
            "march-unproject chaos: anti-vacuity gate failed — requires passes>0, " +
              "completion, failures=0, and a nonempty/non-full hit mix on GPU and CPU",
          );
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnprojectChaos = { skipped: describeError(e) };
        results.notes.push(`march-unproject chaos: ${describeError(e)}`);
      }
      render();
    }

    results.marchUnprojectSwirl = [];
    for (const sys of swirlSystems) {
      for (const balloonR of [null, 1.6]) {
        try {
          const row = await runSurfaceUnprojectLeg(
            device,
            sys,
            acquired.software,
            status,
            activity,
            balloonR,
          );
          results.marchUnprojectSwirl.push(row);
          const useful =
            row.gpuHits > 0 &&
            row.gpuHits < row.rays &&
            row.cpuHits > 0 &&
            row.cpuHits < row.rays;
          results.notes.push(
            `march-unproject swirl ${row.system}: passes=${String(row.passes)} failures=${String(row.failures)} gpuHits=${String(row.gpuHits)}/${String(row.rays)} cpuHits=${String(row.cpuHits)}/${String(row.rays)} truncated=${String(row.truncated)}`,
          );
          if (
            row.truncated ||
            row.failures > 0 ||
            row.passes === 0 ||
            !useful
          ) {
            unprojFailed = true;
            results.notes.push(
              `march-unproject swirl ${row.system}: requires completion, existing per-ray agreement, and a nonempty/non-full hit mix on both processors`,
            );
          }
        } catch (e) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject swirl ${sys.name}${balloonR === null ? "" : "+balloon"}: ${describeError(e)}`,
          );
        }
        render();
      }
    }

    results.marchUnprojectFiniteBalloon = [];
    for (const { sys, tiling, balloonR, pose } of finiteBalloonFrames) {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          sys,
          acquired.software,
          status,
          activity,
          balloonR,
          tiling,
          pose,
        );
        results.marchUnprojectFiniteBalloon.push(row);
        results.notes.push(
          `march-unproject finite Balloon ${row.system}: passes=${row.passes} failures=${row.failures} gpuHits=${row.gpuHits}/${row.rays} cpuHits=${row.cpuHits}/${row.rays} source=${String(row.finiteBalloonHits?.source ?? 0)} shell=${String(row.finiteBalloonHits?.shell ?? 0)} truncated=${row.truncated}`,
        );
        if (
          row.truncated ||
          row.failures > 0 ||
          row.passes === 0 ||
          row.gpuHits === 0 ||
          row.cpuHits === 0 ||
          row.gpuHits === row.rays ||
          row.cpuHits === row.rays ||
          (row.finiteBalloonHits?.source ?? 0) === 0 ||
          (row.finiteBalloonHits?.shell ?? 0) === 0
        ) {
          unprojFailed = true;
        }
      } catch (e) {
        unprojFailed = true;
        results.notes.push(
          `march-unproject finite Balloon ${sys.name}: ${describeError(e)}`,
        );
      }
      render();
    }

    await canaryCheck("the march-unproject legs");

    // ----- Timing protocol (march — the §3.7 measurement) -----
    if (!config.timing) {
      results.notes.push("timing: skipped (surfaceTiming=0)");
    } else if (config.systems === "synthetic") {
      results.notes.push(
        "timing: skipped — mandelboxKifs excluded (surfaceSystems=synthetic)",
      );
    } else if (acquired.software && !config.force) {
      results.notes.push(
        "timing: skipped — software WebGPU adapter (timings would not be representative; pass surfaceForce=1 to run anyway)",
      );
    } else {
      const mbox = systems.find((s) => s.name === "mandelboxKifs");
      if (!mbox) {
        results.notes.push(
          "timing: skipped — mandelboxKifs did not build (see notes)",
        );
      } else {
        const pose = buildSurfacePose(
          mbox.de,
          config.rasterWidth,
          config.rasterHeight,
        );
        const rays = config.rasterWidth * config.rasterHeight;

        // CPU sanity reference — ONCE, not per config: gridless plain-DE
        // march of every 8th pixel in both axes at the same pose/eps/budget.
        activity.setState("cpu", "Surface CPU sanity march");
        const sanityPixels = surfaceSanityPixels(
          config.rasterWidth,
          config.rasterHeight,
        );
        const cpuHit = new Set<number>();
        for (let i = 0; i < sanityPixels.length; i++) {
          const ray = sanityPixels[i];
          const px = ray % config.rasterWidth;
          const py = Math.floor(ray / config.rasterWidth);
          if (
            surfaceCpuMarch(
              mbox.de,
              pose.ro,
              surfaceRayDir(pose, px, py),
              pose.pixelEps,
              SURFACE_MARCH_STEPS,
            )
          ) {
            cpuHit.add(ray);
          }
          if (i % 32 === 31) {
            status(`timing: cpu sanity march ${i + 1}/${sanityPixels.length}…`);
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        }
        const cpuHitRate = cpuHit.size / sanityPixels.length;
        results.notes.push(
          `cpu sanity march: ${cpuHit.size}/${sanityPixels.length} sampled pixels hit (rate ${cpuHitRate.toFixed(3)})`,
        );
        render();

        const marchParams = await createSurfaceBuffer(
          device,
          "surface-de march params",
          SURFACE_GPU_PARAMS_BYTES,
          GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        );
        // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
        const mapsData = new Float32Array(packSurfaceGpuMaps(mbox.de));
        const marchMaps = await createSurfaceBuffer(
          device,
          "surface-de march maps",
          mapsData.byteLength,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        );
        device.queue.writeBuffer(marchMaps, 0, mapsData);
        const marchActive = await createSurfaceBuffer(
          device,
          "surface-de march active list",
          rays * 4,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        );
        const marchStates = await createSurfaceBuffer(
          device,
          "surface-de march states",
          rays * 16,
          GPUBufferUsage.STORAGE |
            GPUBufferUsage.COPY_DST |
            GPUBufferUsage.COPY_SRC,
        );
        const marchStaging = await createSurfaceBuffer(
          device,
          "surface-de march staging",
          rays * 16,
          GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        );
        const marchBindGroup = device.createBindGroup({
          label: "surface-de march bind group",
          layout: bindGroupLayout,
          entries: [
            { binding: 0, resource: { buffer: marchParams } },
            { binding: 1, resource: { buffer: marchMaps } },
            { binding: 2, resource: { buffer: marchActive } },
            { binding: 3, resource: { buffer: marchStates } },
          ],
        });
        try {
          for (const cfg of timingConfigs) {
            const label = configLabel(cfg);
            const bytes = workgroupBytesFor(cfg);
            if (bytes > device.limits.maxComputeWorkgroupStorageSize) {
              results.notes.push(
                `timing ${label}: skipped — needs ${bytes} workgroup bytes, ` +
                  `device grants ${device.limits.maxComputeWorkgroupStorageSize}`,
              );
              render();
              continue;
            }
            status(`timing: compiling ${label}…`);
            activity.setState("gpu", `Surface DE march — ${label}`);
            let pipeline: GPUComputePipeline;
            let compileMs: number;
            try {
              const code = surfaceDeKernelWgsl({
                mode: "march",
                width: cfg.width,
                workgroupSize: cfg.wg,
                sharedFrontier: cfg.variant === "shared",
                bnbStage2: cfg.stage2,
              });
              ({ pipeline, compileMs } = await buildSurfacePipeline(
                device,
                pipelineLayout,
                code,
                "marchRays",
                `surface-de march ${label}`,
              ));
            } catch (e) {
              compileFailed = true;
              results.notes.push(`timing ${label}: ${describeError(e)}`);
              render();
              continue;
            }
            const outcome = await runSurfaceMarchConfig(
              device,
              pipeline,
              marchBindGroup,
              {
                params: marchParams,
                states: marchStates,
                active: marchActive,
                staging: marchStaging,
              },
              mbox.de,
              pose,
              cfg.wg,
              config.capMs,
              (text) => status(`timing ${label}: ${text}`),
            );
            const summary = summarizeSurfaceMarch(outcome.states, rays);
            const row: SurfaceTimingRow = {
              variant: cfg.variant,
              width: cfg.width,
              stage2: cfg.stage2,
              wg: cfg.wg,
              rays,
              hits: summary.hits,
              miss: summary.miss,
              exhausted: summary.exhausted,
              activeRemaining: summary.activeRemaining,
              meanSteps: summary.meanSteps,
              gpuMs: outcome.gpuMs,
              wallMs: outcome.wallMs,
              compileMs,
              passes: outcome.passes,
              truncated: outcome.truncated,
            };
            let sampledHits = 0;
            for (const ray of sanityPixels) {
              if (outcome.states[ray * 4 + 1] === SURFACE_GPU_RAY_HIT) {
                sampledHits++;
              }
            }
            row.gpuHitRate = sampledHits / sanityPixels.length;
            row.cpuHitRate = cpuHitRate;
            if (outcome.truncated) {
              row.completedFraction =
                rays > 0 ? (rays - summary.activeRemaining) / rays : 1;
              // Fraction of projected ray-steps done, assuming every
              // still-active ray runs to the full budget — an
              // EXTRAPOLATION (upper-bound completion), labeled as such.
              const projected =
                summary.stepsDone +
                summary.activeRemaining * SURFACE_MARCH_STEPS -
                summary.activeSteps;
              const fraction =
                projected > 0 ? summary.stepsDone / projected : 0;
              if (fraction > 0 && Number.isFinite(outcome.gpuMs / fraction)) {
                row.extrapolatedMs = outcome.gpuMs / fraction;
              }
              row.sanity = "skipped (truncated)";
            } else {
              row.sanity =
                Math.abs(row.gpuHitRate - cpuHitRate) >
                SURFACE_SANITY_HIT_RATE_TOL
                  ? "suspect"
                  : "ok";
            }
            results.timing.push(row);
            render();
            await new Promise<void>((resolve) => setTimeout(resolve));
          }
        } finally {
          marchParams.destroy();
          marchMaps.destroy();
          marchActive.destroy();
          marchStates.destroy();
          marchStaging.destroy();
        }
      }
    }

    await canaryCheck("the timing protocol");

    // ----- Leg B: end-to-end frame via SurfaceComputeRenderer --
    // The production app loop on its own device; informational except the
    // two documented conditions. Runs on software adapters too (shrunken
    // raster, stretched budget, truncation accepted — see the constants).
    let frameFailed = false;
    {
      const mbox = systems.find((s) => s.name === "mandelboxKifs");
      if (!mbox) {
        results.computeFrame = {
          skipped:
            "mandelboxKifs did not build or was excluded (surfaceSystems=synthetic)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrameLeg(
            mbox,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFrame = row;
          if (row.counts.hit === 0 && !acquired.software) {
            // A settled mandelboxKifs frame with zero hit rays on real
            // hardware means the app path is broken, not slow.
            frameFailed = true;
            results.notes.push(
              "compute frame: zero hit rays on a real adapter — failing the leg",
            );
          }
          if (row.truncated) {
            results.notes.push(
              `compute frame: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate)"),
            );
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrame = { skipped: describeError(e) };
          results.notes.push(`compute frame: ${describeError(e)}`);
        }
      }
      render();

      // Tier 3: Star Foundry through the production renderer rather than
      // the buffer-only direct-eval fixture. This is the path that owns the
      // frozen binding-11 texture and uploads the active mesh-atlas slab; the
      // strided CPU march makes it an agreement gate, not a compile-only
      // reachability leg.
      if (!meshCondensationSystem) {
        frameFailed = true;
        results.computeFrameMesh = {
          skipped: "Star Foundry mesh fixture did not build (see notes)",
        };
        results.notes.push(
          "compute frame mesh: Star Foundry fixture unavailable — failing the leg",
        );
      } else {
        try {
          const row = await runSurfaceComputeFrameLeg(
            meshCondensationSystem,
            acquired.software,
            dom,
            status,
            activity,
            {
              canvasLabel: "frame-mesh",
              cheapShade: true,
              cpuSanity: true,
              label: "compute frame mesh",
              smallRaster: true,
            },
          );
          results.computeFrameMesh = row;
          const gpuRate = row.sanityGpuHitRate;
          const cpuRate = row.sanityCpuHitRate;
          const rateGap =
            gpuRate === undefined || cpuRate === undefined
              ? Infinity
              : Math.abs(gpuRate - cpuRate);
          const mismatchRate = row.sanityMismatchRate ?? Infinity;
          const rendererSoftware = row.software ?? acquired.software;
          const activated = row.passes > 0;
          const geometry = row.counts.hit > 0;
          const sampledMixed =
            gpuRate !== undefined &&
            cpuRate !== undefined &&
            gpuRate > 0 &&
            gpuRate < 1 &&
            cpuRate > 0 &&
            cpuRate < 1;
          const settled =
            rendererSoftware ||
            (!row.truncated &&
              row.counts.miss > 0 &&
              row.counts.exhausted === 0 &&
              row.counts.active === 0);
          const rateAgreed =
            row.truncated || mismatchRate <= SURFACE_SANITY_HIT_RATE_TOL;
          results.notes.push(
            `compute frame mesh ${meshCondensationSystem.name} ${String(row.width)}x${String(
              row.height,
            )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
              `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
              `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
              `hitRate gpu=${gpuRate?.toFixed(3) ?? "n/a"} cpu=${cpuRate?.toFixed(3) ?? "n/a"} ` +
              `gap=${Number.isFinite(rateGap) ? rateGap.toFixed(3) : "n/a"} ` +
              `samePixelMismatch=${Number.isFinite(mismatchRate) ? mismatchRate.toFixed(3) : "n/a"} ` +
              `adapter=${row.adapterLabel ?? "unknown"} software=${String(rendererSoftware)}`,
          );
          if (
            !activated ||
            !geometry ||
            !sampledMixed ||
            !settled ||
            !rateAgreed
          ) {
            frameFailed = true;
            results.notes.push(
              "compute frame mesh: acceptance failed — requires dispatches and hits; " +
                "the same-pixel CPU/GPU sample must contain both hit and background; " +
                "a real adapter must settle to a HIT/MISS mix, and every completed frame's " +
                `sampled hit-mask mismatch rate must be <= ${String(SURFACE_SANITY_HIT_RATE_TOL)}`,
            );
          }
          if (row.truncated) {
            results.notes.push(
              `compute frame mesh: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
                (rendererSoftware
                  ? "software-adapter activation/geometry only; the incomplete hit rate is disclosed but not gated"
                  : "failing the leg: a real-adapter mesh frame must complete"),
            );
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrameMesh = { skipped: describeError(e) };
          results.notes.push(`compute frame mesh: ${describeError(e)}`);
        }
      }
      render();

      // The production host-loop proof for the scheduled field class.
      // Unlike the ordinary presentation row, this one cannot pass merely
      // by creating its four pipelines: it must dispatch and resolve real
      // scheduled geometry. A real-GPU frame must additionally complete
      // with a clean HIT/MISS terminal mix and no exhausted or active rays.
      try {
        const row = await runSurfaceComputeFrameLeg(
          scheduledSystem,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrameSchedule = row;
        const acceptance = surfaceScheduleFrameAcceptance(
          row,
          acquired.software,
        );
        results.notes.push(
          `compute frame schedule ${SURFACE_SCHEDULE_ROW_3D} ${String(row.width)}x${String(
            row.height,
          )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
            `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
            `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
            `activated=${String(acceptance.activated)} geometry=${String(acceptance.geometry)} ` +
            `settled=${String(acceptance.settled)}`,
        );
        if (!acceptance.ok) {
          frameFailed = true;
          results.notes.push(
            "compute frame schedule: acceptance failed — requires passes>0 and hit>0; " +
              "a completed real-adapter frame also requires miss>0, exhausted=0, active=0",
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame schedule: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
              (acquired.software
                ? "accepted only when dispatch activation and scheduled geometry are visible"
                : "failing the leg: a real-adapter schedule frame must complete"),
          );
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameSchedule = { skipped: describeError(e) };
        results.notes.push(`compute frame schedule: ${describeError(e)}`);
      }
      render();

      // Production renderer over the graph-directed field. Software
      // truncation remains diagnostic-only, while real adapters must settle
      // every ray into a nonempty HIT/MISS mix.
      try {
        surfaceChaosKernelSpec(chaosSystem.de);
        const row = await runSurfaceComputeFrameLeg(
          chaosSystem,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrameChaos = row;
        const acceptance = surfaceChaosFrameAcceptance(row, acquired.software);
        results.notes.push(
          `compute frame chaos ${SURFACE_CHAOS_ROW_3D} ${String(row.width)}x${String(
            row.height,
          )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
            `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
            `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
            `activated=${String(acceptance.activated)} geometry=${String(acceptance.geometry)} ` +
            `settled=${String(acceptance.settled)}`,
        );
        if (!acceptance.ok) {
          frameFailed = true;
          results.notes.push(
            "compute frame chaos: acceptance failed — requires passes>0 and hit>0; " +
              "a completed real-adapter frame also requires miss>0, exhausted=0, active=0",
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame chaos: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
              (acquired.software
                ? "software-adapter diagnostic only; activation and visible geometry still gate"
                : "failing the leg: a real-adapter chaos frame must complete"),
          );
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameChaos = { skipped: describeError(e) };
        results.notes.push(`compute frame chaos: ${describeError(e)}`);
      }
      render();

      // Stage C: the PRODUCTION renderer over the posted lens field class —
      // lensBoxfoldPostOverAffine through the same create/frame protocol
      // (its DE derives core "affine" + lens:true and the branch-scaled
      // priors inside the renderer). Same gates.
      const lensSys = lensSystems.find(
        (s) => s.name === "lensBoxfoldPostOverAffine",
      );
      if (!lensSys) {
        results.computeFrameLens = {
          skipped: "lensBoxfoldPostOverAffine did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrameLeg(
            lensSys,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFrameLens = row;
          if (row.counts.hit === 0 && !acquired.software) {
            frameFailed = true;
            results.notes.push(
              "compute frame lens: zero hit rays on a real adapter — failing the leg",
            );
          }
          if (row.truncated) {
            results.notes.push(
              `compute frame lens: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate)"),
            );
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrameLens = { skipped: describeError(e) };
          results.notes.push(`compute frame lens: ${describeError(e)}`);
        }
      }
      render();

      // Leg B over the escape class — the PRODUCTION renderer on
      // escMandelbox through `{ kind: "escape" }` (forward-orbit core, no
      // maps buffer). Same gates, plus the strided CPU sanity march's
      // hit-rate band on real hardware (see the leg's design comment).
      //
      // NO BULB TWIN. When this leg was written the PRODUCTION
      // `SurfaceComputeRenderer`'s target union carried no
      // `{ kind: "bulb" }` arm at all, so a frame leg written against a
      // renderer path that did not exist would have pinned nothing; the
      // arm has since landed with the bulb routing, and the twin still has
      // not, because what it would buy is already bought here: the
      // march/shade ENTRY text is shared across every core (test-pinned)
      // and the bulb DE is eval-pinned by M6 above, which is exactly the
      // argument the escape frame leg's own doc makes for checking hit
      // RATES instead of pixels.
      const escSys = escapeSystems.find((s) => s.name === "escMandelbox");
      if (!escSys) {
        results.computeFrameEscape = {
          skipped: "escMandelbox did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrameEscapeLeg(
            escSys,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFrameEscape = row;
          if (row.counts.hit === 0 && !acquired.software) {
            frameFailed = true;
            results.notes.push(
              "compute frame escape: zero hit rays on a real adapter — failing the leg",
            );
          }
          // A truncated frame's counts.hit undercounts (rays still
          // `active` haven't resolved to hit/miss/exhausted), so its rate
          // isn't comparable to the CPU sanity march's always-complete
          // sample — skip the gate while truncated, mirroring the timing
          // legs' `sanity = "skipped (truncated)"` convention
          // (SurfaceTimingRow) rather than risking a false fail from an
          // incomplete frame.
          if (row.truncated) {
            results.notes.push(
              `compute frame escape: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
            );
          } else {
            const gap = Math.abs(
              (row.sanityGpuHitRate ?? 0) - (row.sanityCpuHitRate ?? 0),
            );
            if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
              if (acquired.software) {
                results.notes.push(
                  `compute frame escape: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                );
              } else {
                frameFailed = true;
                results.notes.push(
                  `compute frame escape: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                );
              }
            }
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrameEscape = { skipped: describeError(e) };
          results.notes.push(`compute frame escape: ${describeError(e)}`);
        }
      }
      render();

      // The same leg over a CROSS-FAMILY chain — one PRODUCTION
      // frame of `escChainBulb` (mandelbox -> triplex power) through the
      // unchanged `{ kind: "escape" }` target. The eval leg above pins the
      // VALUE body's two power branches over 700 stability-gated queries
      // per row; this pins what has no value-body counterpart — the
      // hit-info body's own power branch and the degree-selected escape
      // count — and demonstrates the routing claim end to end. Same
      // gates, same rate band, same truncation convention, and the same
      // per-frame cost as its fold sibling (measured 154ms on real Iris).
      const escXfamSys = escapeSystems.find((s) => s.name === "escChainBulb");
      if (!escXfamSys) {
        results.computeFrameEscapeXfam = {
          skipped: "escChainBulb did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrameEscapeLeg(
            escXfamSys,
            acquired.software,
            dom,
            status,
            activity,
            "frame-escape-xfam",
          );
          results.computeFrameEscapeXfam = row;
          results.notes.push(
            `compute frame escape xfam (escChainBulb) ${row.width}x${row.height}: ` +
              `wall=${row.wallMs.toFixed(0)}ms gpu=${row.gpuMs.toFixed(0)}ms ` +
              `passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
              `miss=${String(row.counts.miss)} exh=${String(row.counts.exhausted)} ` +
              `active=${String(row.counts.active)} rate gpu=${(row.sanityGpuHitRate ?? 0).toFixed(3)} ` +
              `cpu=${(row.sanityCpuHitRate ?? 0).toFixed(3)}` +
              (row.truncated ? " TRUNCATED" : ""),
          );
          if (row.counts.hit === 0 && !acquired.software) {
            frameFailed = true;
            results.notes.push(
              "compute frame escape xfam: zero hit rays on a real adapter — failing the leg",
            );
          }
          if (row.truncated) {
            results.notes.push(
              `compute frame escape xfam: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
            );
          } else {
            const gap = Math.abs(
              (row.sanityGpuHitRate ?? 0) - (row.sanityCpuHitRate ?? 0),
            );
            if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
              if (acquired.software) {
                results.notes.push(
                  `compute frame escape xfam: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                );
              } else {
                frameFailed = true;
                results.notes.push(
                  `compute frame escape xfam: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                );
              }
            }
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrameEscapeXfam = { skipped: describeError(e) };
          results.notes.push(`compute frame escape xfam: ${describeError(e)}`);
        }
      }
      render();

      // Stage B2: leg B over the ifs4 class — TWO frames on
      // one PRODUCTION renderer (the second at a different view4: the
      // per-frame repack proof). Gates mirror the escape leg's — zero hits
      // on a real adapter, truncation skips the band, the rate band
      // otherwise — plus the completed-empty-vs-CPU-hits clause (see
      // SurfaceDeResults.computeFrame4's doc: the kaleido slice's correct
      // rates are sparse, so the band alone can't tell broken-empty from
      // correct-sparse). The runner's stdout printer predates
      // computeFrame4, so each frame's numbers also land in `notes` in the
      // frame-row voice.
      const aff4Sys = affine4Systems.find((s) => s.name === "aff4Kaleido");
      if (!aff4Sys) {
        results.computeFrame4 = {
          skipped: "aff4Kaleido did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrame4Leg(
            aff4Sys,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFrame4 = row;
          const frames = [
            {
              label: "compute frame ifs4",
              wallMs: row.wallMs,
              gpuMs: row.gpuMs,
              passes: row.passes,
              truncated: row.truncated,
              counts: row.counts,
              gpuRate: row.sanityGpuHitRate ?? 0,
              cpuRate: row.sanityCpuHitRate ?? 0,
            },
            ...(row.view2
              ? [
                  {
                    label: "compute frame ifs4 view2",
                    wallMs: row.view2.wallMs,
                    gpuMs: row.view2.gpuMs,
                    passes: row.view2.passes,
                    truncated: row.view2.truncated,
                    counts: row.view2.counts,
                    gpuRate: row.view2.sanityGpuHitRate,
                    cpuRate: row.view2.sanityCpuHitRate,
                  },
                ]
              : []),
          ];
          for (const fr of frames) {
            results.notes.push(
              `${fr.label} ${row.width}x${row.height}: wall=${fr.wallMs.toFixed(0)}ms ` +
                `gpu=${fr.gpuMs.toFixed(0)}ms passes=${String(fr.passes)} ` +
                `hit=${String(fr.counts.hit)} miss=${String(fr.counts.miss)} ` +
                `exh=${String(fr.counts.exhausted)} active=${String(fr.counts.active)} ` +
                `rate gpu=${fr.gpuRate.toFixed(3)} cpu=${fr.cpuRate.toFixed(3)}` +
                `${fr.truncated ? " TRUNCATED" : ""}`,
            );
            if (fr.counts.hit === 0 && !acquired.software) {
              frameFailed = true;
              results.notes.push(
                `${fr.label}: zero hit rays on a real adapter — failing the leg`,
              );
            }
            if (fr.truncated) {
              results.notes.push(
                `${fr.label}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                  (acquired.software
                    ? " — accepted on a software adapter"
                    : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
              );
            } else {
              if (fr.counts.hit === 0 && fr.cpuRate > 0) {
                frameFailed = true;
                results.notes.push(
                  `${fr.label}: completed with zero hit rays while the CPU sanity march hit ` +
                    `(rate ${fr.cpuRate.toFixed(3)}) — deterministic breakage, failing the leg on any adapter`,
                );
              }
              const gap = Math.abs(fr.gpuRate - fr.cpuRate);
              if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
                if (acquired.software) {
                  results.notes.push(
                    `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                  );
                } else {
                  frameFailed = true;
                  results.notes.push(
                    `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                  );
                }
              }
            }
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrame4 = { skipped: describeError(e) };
          results.notes.push(`compute frame ifs4: ${describeError(e)}`);
        }
      }
      render();

      // The fold4 twin of the leg above — the SAME
      // runSurfaceComputeFrame4Leg body, on the fold4Slab fixture instead
      // of aff4Kaleido. SurfaceComputeRenderer.create routes an ifs4
      // target whose DE carries fold maps to core:"fold4" on its own
      // (deHasFolds4, surface-compute-plan.ts), so nothing here duplicates the
      // leg's create/frame protocol — only this invocation block, mirroring
      // how computeFrame/computeFrameLens already share one leg function
      // with per-system invocation blocks. Same gates as the leg above.
      // fold4Slab over fold4Boxfold deliberately: the boxfold pair's M4
      // view slices EMPTY at this leg's raster (measured — GPU and CPU
      // agreed on zero hits, pinning only the pipeline path), while the
      // slab view's ±0.1R capture renders dense hits, so this leg
      // exercises the shade batches AND the production slab-pipeline
      // selection (runFrame picks the slab pair off the live
      // sliceHalfW > 0) in one frame.
      const fold4Sys = fold4Systems.find((s) => s.name === "fold4Slab");
      if (!fold4Sys) {
        results.computeFrame4Fold = {
          skipped: "fold4Slab did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFrame4Leg(
            fold4Sys,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFrame4Fold = row;
          const frames = [
            {
              label: "compute frame fold4",
              wallMs: row.wallMs,
              gpuMs: row.gpuMs,
              passes: row.passes,
              truncated: row.truncated,
              counts: row.counts,
              gpuRate: row.sanityGpuHitRate ?? 0,
              cpuRate: row.sanityCpuHitRate ?? 0,
            },
            ...(row.view2
              ? [
                  {
                    label: "compute frame fold4 view2",
                    wallMs: row.view2.wallMs,
                    gpuMs: row.view2.gpuMs,
                    passes: row.view2.passes,
                    truncated: row.view2.truncated,
                    counts: row.view2.counts,
                    gpuRate: row.view2.sanityGpuHitRate,
                    cpuRate: row.view2.sanityCpuHitRate,
                  },
                ]
              : []),
          ];
          for (const fr of frames) {
            results.notes.push(
              `${fr.label} ${row.width}x${row.height}: wall=${fr.wallMs.toFixed(0)}ms ` +
                `gpu=${fr.gpuMs.toFixed(0)}ms passes=${String(fr.passes)} ` +
                `hit=${String(fr.counts.hit)} miss=${String(fr.counts.miss)} ` +
                `exh=${String(fr.counts.exhausted)} active=${String(fr.counts.active)} ` +
                `rate gpu=${fr.gpuRate.toFixed(3)} cpu=${fr.cpuRate.toFixed(3)}` +
                `${fr.truncated ? " TRUNCATED" : ""}`,
            );
            // Unlike the aff4Kaleido block above — whose two views were
            // AUTHORED to hit, so any zero-hit real-adapter frame is
            // breakage — this fixture's view2 hyperplane legitimately
            // misses the attractor (deliberate: a completed empty frame
            // the CPU sanity march ALSO reads empty pins the noslab
            // pair's emptiness agreement). The zero-hit clause therefore
            // defers to the CPU march on completed frames — the
            // completed-empty-vs-CPU-hits clause below is the authority —
            // and fails only truncated zero-hit frames, where agreement
            // cannot be read.
            if (fr.counts.hit === 0 && !acquired.software && fr.truncated) {
              frameFailed = true;
              results.notes.push(
                `${fr.label}: zero hit rays in a truncated real-adapter frame — failing the leg`,
              );
            }
            if (fr.truncated) {
              results.notes.push(
                `${fr.label}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                  (acquired.software
                    ? " — accepted on a software adapter"
                    : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
              );
            } else {
              if (fr.counts.hit === 0 && fr.cpuRate > 0) {
                frameFailed = true;
                results.notes.push(
                  `${fr.label}: completed with zero hit rays while the CPU sanity march hit ` +
                    `(rate ${fr.cpuRate.toFixed(3)}) — deterministic breakage, failing the leg on any adapter`,
                );
              }
              const gap = Math.abs(fr.gpuRate - fr.cpuRate);
              if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
                if (acquired.software) {
                  results.notes.push(
                    `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                  );
                } else {
                  frameFailed = true;
                  results.notes.push(
                    `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                  );
                }
              }
            }
          }
        } catch (e) {
          frameFailed = true;
          results.computeFrame4Fold = { skipped: describeError(e) };
          results.notes.push(`compute frame fold4: ${describeError(e)}`);
        }
      }
      render();
    }

    // ----- Opt-in GROUND-PLANE frame leg ---------------------------------
    // Off by default (`config.planeFrame`, `surfacePlaneFrame=1`) and
    // silent when not requested — the aff4 sweep's opt-in shape, for the
    // same reason: it is extra end-to-end work layered on a section that
    // already renders five frames, and nothing else here needs a floor.
    // When it DOES run it gates exactly like its escape sibling (zero hits
    // on a real adapter; both rate bands on an untruncated frame), and its
    // numbers also land in `notes` in the frame-row voice, since the
    // headless runner's stdout printer does not know this row.
    if (config.planeFrame) {
      // affineTetra — the cheapest 3D core, ball at the origin under the
      // pose's raised camera (see the leg's doc for the full argument).
      const planeSys = systems.find((s) => s.name === "affineTetra");
      if (!planeSys) {
        results.computeFramePlane = {
          skipped: "affineTetra did not build (see notes)",
        };
      } else {
        try {
          const row = await runSurfaceComputeFramePlaneLeg(
            planeSys,
            acquired.software,
            dom,
            status,
            activity,
          );
          results.computeFramePlane = row;
          results.notes.push(
            `compute frame plane ${row.system} ${row.width}x${row.height}: ` +
              `wall=${row.wallMs.toFixed(0)}ms gpu=${row.gpuMs.toFixed(0)}ms ` +
              `passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
              `plane=${String(row.counts.plane)} miss=${String(row.counts.miss)} ` +
              `exhausted=${String(row.counts.exhausted)} ` +
              `hitRate=${row.sanityGpuHitRate.toFixed(3)}/${row.sanityCpuHitRate.toFixed(3)} ` +
              `planeRate=${row.sanityGpuPlaneRate.toFixed(3)}/${row.sanityCpuPlaneRate.toFixed(3)} ` +
              `(gpu/cpu over ${String(row.sanitySamples)} sanity rays)` +
              (row.truncated ? " TRUNCATED" : ""),
          );
          if (row.counts.hit === 0 && !acquired.software) {
            frameFailed = true;
            results.notes.push(
              "compute frame plane: zero hit rays on a real adapter — failing the leg",
            );
          }
          if (row.truncated) {
            // A truncated frame leaves rays `active` — unresolved to any
            // terminal status — so neither its hit rate nor its plane rate
            // is comparable to the always-complete CPU sample, and a zero
            // plane tally could be simple incompleteness. Every geometry
            // check below is skipped, the timing legs'
            // `sanity = "skipped (truncated)"` convention.
            results.notes.push(
              `compute frame plane: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (the rate-band checks are skipped while truncated)"),
            );
          } else {
            // A COMPLETED frame with no PLANE rays at all never exercised
            // the status this leg exists for — vacuous rather than slow, so
            // unlike the rate bands it fails on EVERY adapter
            // ({@link SurfaceDeResults.computeFrame4}'s
            // completed-empty-vs-CPU-hits clause, one status over). Guarded
            // on the CPU march finding some, so it can never fire on a pose
            // that legitimately has no floor in frame.
            if (row.counts.plane === 0 && row.sanityCpuPlaneRate > 0) {
              frameFailed = true;
              results.notes.push(
                "compute frame plane: zero PLANE rays on a completed frame while the CPU sanity march found some — failing the leg",
              );
            }
            // Same band for both rates, and the same
            // software-is-informational split as the escape leg's (see the
            // leg's doc for why one constant covers hit and plane alike).
            for (const rate of [
              {
                label: "hit",
                gap: Math.abs(row.sanityGpuHitRate - row.sanityCpuHitRate),
              },
              {
                label: "plane",
                gap: Math.abs(row.sanityGpuPlaneRate - row.sanityCpuPlaneRate),
              },
            ]) {
              if (rate.gap <= SURFACE_SANITY_HIT_RATE_TOL) continue;
              if (acquired.software) {
                results.notes.push(
                  `compute frame plane: ${rate.label}-rate gap ${rate.gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                );
              } else {
                frameFailed = true;
                results.notes.push(
                  `compute frame plane: ${rate.label}-rate gap ${rate.gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                );
              }
            }
          }
        } catch (e) {
          frameFailed = true;
          results.computeFramePlane = { skipped: describeError(e) };
          results.notes.push(`compute frame plane: ${describeError(e)}`);
        }
      }
      render();
    }

    results.computeFrameSwirl = [];
    for (const sys of swirlSystems) {
      const frameSys =
        sys.name === "lensSwirlPostOverAffine"
          ? {
              name: "lensSwirlPostOverAffineBalloonMild",
              transforms: sys.transforms,
              de: buildSurfaceDE(
                sys.transforms,
                surfaceLensSwirlBalloonFinal(),
              ),
            }
          : sys;
      try {
        const row = await runSurfaceComputeFrameLeg(
          frameSys,
          acquired.software,
          dom,
          status,
          activity,
          {
            canvasLabel: `frame-swirl-${frameSys.name}`,
            label: `swirl ${frameSys.name} + Balloon + wood`,
            smallRaster: true,
            deterministic: true,
            cpuSanity: true,
            balloonR: 1.6,
            pattern: true,
          },
        );
        results.computeFrameSwirl.push({ ...row, system: frameSys.name });
        results.notes.push(
          `compute frame swirl ${frameSys.name}: passes=${String(row.passes)} hit=${String(row.counts.hit)} miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} active=${String(row.counts.active)} truncated=${String(row.truncated)} sampleMismatch=${String(row.sanityMismatchRate)}`,
        );
        if (
          row.passes === 0 ||
          row.counts.hit === 0 ||
          (!acquired.software &&
            (row.truncated ||
              row.counts.active > 0 ||
              row.counts.exhausted > 0 ||
              row.counts.miss === 0 ||
              (row.sanityMismatchRate ?? 1) > SURFACE_SANITY_HIT_RATE_TOL))
        ) {
          frameFailed = true;
          results.notes.push(
            `compute frame swirl ${frameSys.name}: requires live hit shading on every adapter, and a completed mixed frame within the existing CPU sanity band on real hardware`,
          );
        }
      } catch (e) {
        frameFailed = true;
        results.notes.push(
          `compute frame swirl ${frameSys.name}: ${describeError(e)}`,
        );
      }
      render();
    }

    results.computeFrameFiniteBalloon = [];
    for (const { sys, tiling, balloonR, pose } of finiteBalloonFrames) {
      try {
        const row = await runSurfaceComputeFrameLeg(
          sys,
          acquired.software,
          dom,
          status,
          activity,
          {
            canvasLabel: `frame-finite-balloon-${sys.name}`,
            label: `finite tiling + Balloon ${sys.name}`,
            smallRaster: true,
            deterministic: true,
            cpuSanity: true,
            balloonR,
            tiling,
            pose,
            pattern: true,
          },
        );
        results.computeFrameFiniteBalloon.push({ ...row, system: sys.name });
        results.notes.push(
          `compute frame finite Balloon ${sys.name}: passes=${row.passes} hit=${row.counts.hit} miss=${row.counts.miss} exhausted=${row.counts.exhausted} active=${row.counts.active} truncated=${row.truncated} sampleMismatch=${String(row.sanityMismatchRate)}`,
        );
        if (
          row.passes === 0 ||
          row.counts.hit === 0 ||
          row.truncated ||
          row.counts.active > 0 ||
          row.counts.exhausted > 0 ||
          row.counts.miss === 0 ||
          (row.sanityMismatchRate ?? 1) > SURFACE_SANITY_HIT_RATE_TOL
        )
          frameFailed = true;
      } catch (e) {
        frameFailed = true;
        results.notes.push(
          `compute frame finite Balloon ${sys.name}: ${describeError(e)}`,
        );
      }
      render();
    }

    await canaryCheck("the compute-frame legs");

    // ----- Opt-in per-kaleidoscope-order affine4/fold4 timing ------------
    // sweep. Off by default (`config.aff4Sweep`, `surfaceAff4Sweep=1`) —
    // never runs in CI, and silent (no notes at all) when not requested,
    // like the shade A/B leg's own `surfaceShadeWidths` gate. GATING when
    // it does run: a slab/no-slab OR uniform/storage-maps disagreement
    // beyond the leg's tolerance fails the section (see
    // `runSurfaceAff4SweepLeg`'s doc) — unlike the shade A/B leg below,
    // which stays purely informational. Every row and the pipelines'
    // compileMs also land in `notes` (the computeFrame4 leg's
    // dual-reporting convention), so a headless run's stdout discloses
    // them via the existing `note:` printer without a bespoke stdout
    // formatter in gpu-flame-bench.mjs.
    let aff4SweepFailed = false;
    try {
      const sweep = await runSurfaceAff4SweepLeg(
        config,
        device,
        pipelineLayout,
        bindGroupLayout,
        acquired.software,
        status,
        activity,
        (partial) => {
          results.aff4Sweep = partial;
          render();
        },
      );
      for (const n of sweep.notes) results.notes.push(n);
      if (sweep.result) results.aff4Sweep = sweep.result;
      aff4SweepFailed = sweep.failed;
    } catch (e) {
      aff4SweepFailed = true;
      results.notes.push(`aff4 sweep: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the aff4 sweep leg");

    // ----- Shade A/B leg: cheap shading-probe-width vs the --------------
    // shipped full-width baseline. Runs AFTER leg B, purely informational —
    // never gates the verdict below (see runSurfaceShadeAbLeg's doc) — so
    // the whole call is wrapped: any thrown error becomes a note instead of
    // failing the section.
    try {
      const { rows, notes: abNotes } = await runSurfaceShadeAbLeg(
        config,
        systems,
        acquired.software,
        dom,
        status,
        activity,
        (partial) => {
          results.shadeAb = partial;
          render();
        },
      );
      for (const n of abNotes) results.notes.push(n);
      if (rows.length > 0) results.shadeAb = rows;
    } catch (e) {
      results.notes.push(`shade-ab: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the shade A/B leg");

    // ----- Optical-transport agreement legs (per core) — GATING -----
    // The emitted optics body (mode "shade" + optics) pinned per kernel
    // core against surface-transport-fixture.ts's CPU twin — the boundary
    // query on unanchored/anchored probes, the replay trace on the
    // primary-hit rays, over a deterministic probe set. Fail closed: any
    // comparison mismatch throws out of the leg, and the catch turns it
    // into the gate flag below; a missing fixture system skips with a
    // note instead.
    try {
      const { rows, notes: transportNotes } =
        await runSurfaceTransportAgreementLegs(
          device,
          status,
          activity,
          (text) => results.notes.push(text),
        );
      results.transportAgreement = rows;
      for (const n of transportNotes) results.notes.push(n);
      for (const row of rows) {
        // The computeFrame4 dual-reporting convention: the headless
        // runner's stdout printer predates this field, so the row also
        // lands in `notes` and the run's summary discloses it.
        results.notes.push(surfaceTransportAgreementNote(row));
      }
      if (rows.length === 0) {
        results.notes.push(
          "transport agreement: no core ran — every fixture system was unavailable (see notes)",
        );
      }
    } catch (e) {
      transportGateFail = true;
      results.notes.push(`transport agreement: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the transport agreement legs");

    await runSphereInversionLegs();

    await canaryCheck("the sphere-inversion legs");

    // ----- Verdict -----
    // Only production-width rows gate: the CPU oracle's fold frontier is
    // the fixed SURFACE_FOLD_BEAM_WIDTH scratch, so narrower-width rows
    // measure the expected narrow-width erosion, not kernel disagreement (see
    // SurfaceAgreementRow.gating).
    const anyAgreementFail = results.agreement.some(
      (r) => r.gating && r.failures > 0,
    );
    const anyCrossFail = results.crossChecks.some(
      (c) => c.kind === "shared-vs-private" && c.mismatches > 0,
    );
    const gatingRows = results.agreement.filter((r) => r.gating);
    const unprojRan =
      results.marchUnproject !== undefined &&
      !("skipped" in results.marchUnproject);
    if (
      compileFailed ||
      anyAgreementFail ||
      anyCrossFail ||
      unprojFailed ||
      frameFailed ||
      escapeGateFail ||
      bulbGateFail ||
      escape4GateFail ||
      mengerGateFail ||
      menger4GateFail ||
      sphairaGateFail ||
      sphaira4GateFail ||
      affine4GateFail ||
      fold4GateFail ||
      fold4SlabExtFailed ||
      lens4GateFail ||
      lens4PackGuardFailed ||
      cover4GateFail ||
      cover4IdentityFailed ||
      aff4SweepFailed ||
      emitterOnlyFailed ||
      tilingAbiFailed ||
      latticeTilingAbiFailed ||
      latticeFrameFailed ||
      transportGateFail ||
      sphereInversionFailed
    ) {
      results.verdict = "fail";
      results.reason = compileFailed
        ? "kernel compile/pipeline failure — WGSL errors verbatim in notes"
        : anyAgreementFail
          ? "agreement tolerance failures — see agreement rows"
          : anyCrossFail
            ? "shared-vs-private exact-equality mismatch — see crossChecks"
            : unprojFailed
              ? "march-unproject (app ray path) agreement failure — see marchUnproject/notes"
              : frameFailed
                ? "compute-frame (app path) failure — see computeFrame/notes"
                : escapeGateFail
                  ? "escape agreement leg excluded too many queries from its f32-stability gate — see notes"
                  : bulbGateFail
                    ? "bulb agreement leg excluded too many queries from its f32-stability gate — see notes"
                    : escape4GateFail
                      ? "escape4 agreement leg excluded too many queries from its f32-stability gate — see notes"
                      : mengerGateFail || menger4GateFail
                        ? "menger agreement leg: the f32 twin disagrees with the f64 oracle — the carve is not chaotic, so this is a bug or a tolerance-sized discontinuity — see notes"
                        : sphairaGateFail || sphaira4GateFail
                          ? "sphaira agreement leg: the f32 twin disagrees with the f64 oracle — the scan fold is deterministic, so this is a bug or a tolerance-sized discontinuity — see notes"
                          : affine4GateFail
                            ? "affine4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                            : fold4GateFail
                              ? "fold4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                              : fold4SlabExtFailed
                                ? "fold4 slabExt A/B: slab/no-slab kernels disagree beyond tolerance at sliceHalfW 0 — see notes"
                                : lens4GateFail
                                  ? "lens4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                                  : lens4PackGuardFailed
                                    ? "lens4 pack-guard: packSurface4GpuParams did not refuse a swirl-final slab query — see notes"
                                    : cover4GateFail
                                      ? "cover4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                                      : cover4IdentityFailed
                                        ? "cover4 identity A/B: the cover's h=0 branch disagrees with the point kernel beyond tolerance — see notes"
                                        : emitterOnlyFailed
                                          ? "emitter-only eval/hit-info/shade agreement failure — see notes"
                                          : tilingAbiFailed
                                            ? "finite-tiling compile/bind/numeric ABI agreement failure — see notes"
                                            : latticeTilingAbiFailed
                                              ? "lattice-tiling eval compile/bind/numeric ABI agreement failure — see notes"
                                              : latticeFrameFailed
                                                ? "lattice carrier frame failure — see notes"
                                                : transportGateFail
                                                  ? "transport agreement failure — see notes"
                                                  : sphereInversionFailed
                                                    ? "sphere-inversion compile/eval/march/frame failure — see sphereInversion and notes"
                                                    : "aff4 sweep leg: a kernel-variant pair (slab/no-slab or uniform/storage maps) disagrees beyond tolerance — see notes";
    } else if (gatingRows.length === 0 && !unprojRan) {
      // Informational-only rows (all widths ≠ SURFACE_FOLD_BEAM_WIDTH) and
      // no march-unproject gate verify nothing against a like-for-like
      // oracle — refuse to certify.
      results.verdict = "skipped";
      results.reason = `no agreement row ran at the oracle width ${SURFACE_FOLD_BEAM_WIDTH} (see notes)`;
    } else {
      results.verdict = "pass";
    }
  } catch (e) {
    if (e instanceof SurfaceDeviceUnreliableError) {
      // Not a kernel verdict at all — the device stopped
      // reproducing its own baseline, so every numeric row this run
      // produced (including any gating failures already recorded above)
      // is evidence of nothing. Remaining legs were skipped on purpose:
      // dispatching more work at a device that returns garbage only
      // burns the wall clock.
      results.verdict = "device-unreliable";
      results.reason =
        `${e.message}; numeric rows from this run are NOT evidence of a ` +
        `kernel defect — rerun on a quiet machine (idle CPU)`;
    } else {
      results.verdict = "fail";
      results.reason = `section error: ${describeError(e)}`;
    }
  } finally {
    canary?.destroy();
    for (const sys of systems) destroySurfaceEvalBuffers(sys);
    destroySurfaceEvalBuffers(scheduledSystem);
    destroySurfaceEvalBuffers(chaosSystem);
    for (const sys of escapeSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of bulbSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of escape4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of mengerSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of menger4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of sphairaSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of sphaira4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of affine4Systems) destroySurface4EvalBuffers(sys);
    destroySurface4EvalBuffers(scheduledSystem4);
    destroySurface4EvalBuffers(chaosSystem4);
    for (const sys of fold4Systems) destroySurface4EvalBuffers(sys);
    for (const sys of lens4AffineSystems) destroySurface4EvalBuffers(sys);
    for (const sys of lens4FoldSystems) destroySurface4EvalBuffers(sys);
    device.destroy();
  }
  status(results.verdict + (results.reason ? ` — ${results.reason}` : ""));
  activity.setState("idle", "Done");
  render();
  return results;
}
