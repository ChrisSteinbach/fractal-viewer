import type { SurfaceKernelConfig } from "./surface-rows";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  ensureSurface4EvalBuffers,
  runSurfaceEvalDispatch,
  type Surface4SystemState,
} from "./surface-device";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  compareSurface4Agreement,
  compareSurfaceFold4Agreement,
  surfaceEvalTol,
} from "./surface-compare";
import {
  SURFACE_AFFINE4_EXCLUDED_CAP,
  SURFACE_FOLD4_EXCLUDED_CAP,
} from "./surface-caps";
import { SURFACE_SCHEDULE_ROW_4D, surfaceScheduleKernelSpec } from "./schedule";
import {
  SURFACE_CHAOS_ROW_4D,
  surfaceChaosKernelSpec,
  surfaceChaosStateBounds,
} from "./chaos";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import {
  surfaceRootHiddenKernelSpec,
  surfaceRootHiddenFixtures,
  surfaceRootHiddenLift,
  surfaceRootVisibleTwin,
  surfaceRootHiddenTeeth,
  SURFACE_ROOT_HIDDEN_MIN_TEETH,
  surfaceRootHiddenEdgeFree,
} from "./root-hidden";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import type {
  Transform,
  SymmetryParams,
  HybridSchedule,
} from "../../shape/types";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import {
  surfaceAff4Tetra,
  surfaceAff4Kaleido,
  withSurfaceBenchPost,
  surfaceAff4FinalBase,
  surfaceAff4Final,
} from "./surface-systems";
import { symmetryRotation4 } from "../../shape/affine4";
import { analyzeSurfaceSystem4 } from "../../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import {
  SURFACE_NO_SYMMETRY,
  affine4Queries,
  estimateSurface4Composed,
  surface4ToleranceR,
  surface4QueryStable,
} from "./surface-queries";
import type { Vec3 } from "../../shape/vec";

export async function prepareAffine4Fixtures(
  reporter: SurfaceBenchReporter,
  {
    scheduledTransforms,
    scheduledHybrid,
    scheduledQueries,
    chaosTransforms,
    chaosQueries,
  }: {
    scheduledTransforms: Transform[];
    scheduledHybrid: HybridSchedule;
    scheduledQueries: Vec3[];
    chaosTransforms: Transform[];
    chaosQueries: Vec3[];
  },
) {
  const { activity, results, render, status } = reporter;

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
  return { affine4Systems, scheduledSystem4, chaosSystem4, rootHiddenSystems4 };
}

export async function runAffine4Agreement(
  context: SurfaceAgreementContext,
  {
    affine4Systems,
    scheduledSystem4,
    chaosSystem4,
    rootHiddenSystems4,
  }: {
    affine4Systems: Surface4SystemState[];
    scheduledSystem4: Surface4SystemState;
    chaosSystem4: Surface4SystemState;
    rootHiddenSystems4: Surface4SystemState[];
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
      failures.compileFailed = true;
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
          failures.affine4GateFail = true;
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
      failures.compileFailed = true;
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
        failures.affine4GateFail = true;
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
      failures.compileFailed = true;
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
        failures.affine4GateFail = true;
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
        failures.affine4GateFail = true;
        results.notes.push(
          `root visibility ${sys.name}: excluded ${String(excluded)}/${String(
            row.n,
          )} queries (> ${String(cap)}) from the oracle-continuity gate`,
        );
      }
    } catch (e) {
      failures.compileFailed = true;
      results.notes.push(`agreement ${label}: ${describeError(e)}`);
    }
    render();
    await new Promise<void>((resolve) => setTimeout(resolve));
  }

  await canaryCheck("the root-visibility 4D agreement leg");
}
