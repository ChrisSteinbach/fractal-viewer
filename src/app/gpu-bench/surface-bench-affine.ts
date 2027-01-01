import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import {
  buildSurfacePipeline,
  ensureSurfaceEvalBuffers,
  runSurfaceEvalDispatch,
  SURFACE_AFFINE_LADDER_WIDTH,
  type SurfaceSystemState,
} from "./surface-device";
import { describeError } from "./page";
import { compareSurfaceAgreement, surfaceEvalTol } from "./surface-compare";
import { SURFACE_SCHEDULE_ROW_3D, surfaceScheduleKernelSpec } from "./schedule";
import {
  SURFACE_CHAOS_ROW_3D,
  surfaceChaosKernelSpec,
  surfaceChaosStateBounds,
} from "./chaos";
import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import {
  surfaceRootHiddenKernelSpec,
  surfaceRootHiddenFixtures,
  surfaceRootVisibleTwin,
  surfaceRootHiddenTeeth,
  SURFACE_ROOT_HIDDEN_MIN_TEETH,
} from "./root-hidden";
import { surfaceCondensationKernelSpec } from "./condensation";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import { presetTransforms } from "../../examples/presets-catalog";
import { PRESET_SCHEDULES } from "../../examples/presets-tables";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { SURFACE_NO_SYMMETRY, surfaceQueries } from "./surface-queries";
import {
  estimateDistanceRefined,
  estimateDistance,
} from "../../distance/surface-de";
import { deHasFolds } from "../../distance/surface-de-query";

export async function prepareScheduledFixture(reporter: SurfaceBenchReporter) {
  const { activity, render, status } = reporter;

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
  return {
    scheduledTransforms,
    scheduledHybrid,
    scheduledQueries,
    scheduledSystem,
  };
}

export async function prepareChaosFixture(reporter: SurfaceBenchReporter) {
  const { activity, render, status } = reporter;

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
  return { chaosTransforms, chaosQueries, chaosSystem };
}

export async function prepareRootHiddenFixtures(
  reporter: SurfaceBenchReporter,
) {
  const { activity, results, render, status } = reporter;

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
  return rootHiddenSystems;
}

export async function runAffineAgreement(
  context: SurfaceAgreementContext,
  {
    affineSystems,
    affineEvalConfig,
    scheduledSystem,
    chaosSystem,
    rootHiddenSystems,
    condensationSystems,
  }: {
    affineSystems: SurfaceSystemState[];
    affineEvalConfig: SurfaceKernelConfig;
    scheduledSystem: SurfaceSystemState;
    chaosSystem: SurfaceSystemState;
    rootHiddenSystems: SurfaceSystemState[];
    condensationSystems: SurfaceSystemState[];
  },
): Promise<void> {
  const {
    config,
    activity,
    results,
    render,
    status,
    device,
    bindGroupLayout,
    pipelineLayout,
    configLabel,
    canaryCheck,
    failures,
  } = context;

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
      failures.compileFailed = true;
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
      failures.compileFailed = true;
      results.notes.push(`agreement ${label}: ${describeError(e)}`);
    }
    if (scheduledPipeline !== null) {
      await ensureSurfaceEvalBuffers(device, bindGroupLayout, scheduledSystem);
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
      failures.compileFailed = true;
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
      failures.compileFailed = true;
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
      failures.compileFailed = true;
      results.notes.push(`agreement ${label} ${sys.name}: ${describeError(e)}`);
    }
    render();
    await new Promise<void>((resolve) => setTimeout(resolve));
  }

  await canaryCheck("the M8 condensation agreement leg");
}
