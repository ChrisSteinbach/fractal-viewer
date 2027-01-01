import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  ensureSurfaceEvalBuffers,
  runSurfaceEvalDispatch,
  type SurfaceSystemState,
  ensureSurface4EvalBuffers,
  type Surface4SystemState,
} from "./surface-device";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import {
  compareSurfaceAgreement,
  compareSurface4Agreement,
  compareSurfaceFold4Agreement,
  surfaceEvalTol,
} from "./surface-compare";
import { describeError } from "./page";
import { lens4ExcludedCap } from "./surface-caps";
import type { Transform } from "../../shape/types";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { pentatope } from "../../examples/presets-flakes";
import {
  packSurface4GpuParams,
  type SurfaceGpu4View,
} from "../../distance/surface-de-gpu-pack4";
import {
  surfaceLensSwirlFinal,
  withSurfaceBenchPost,
  surfaceLens4BoxfoldFinal,
  surfaceLens4MandelboxFinal,
  surfaceFold4Boxfold,
} from "./surface-systems";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import { symmetryRotation4 } from "../../shape/affine4";
import { analyzeSurfaceSystem4 } from "../../bounds/surface-de-prepare-4d";
import {
  affine4Queries,
  estimateSurface4Composed,
  surface4ToleranceR,
  surface4QueryStable,
} from "./surface-queries";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";

export async function prepareLens4Fixtures(reporter: SurfaceBenchReporter) {
  const { activity, render, status } = reporter;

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
  return { lens4AffineSystems, lens4FoldSystems };
}

export async function runFoldLensAgreement(
  context: SurfaceAgreementContext,
  lensSystems: SurfaceSystemState[],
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
      failures.compileFailed = true;
      results.notes.push(`agreement ${label} ${sys.name}: ${describeError(e)}`);
    }
    render();
    await new Promise<void>((resolve) => setTimeout(resolve));
  }

  await canaryCheck("the M1 fold-lens agreement leg");
}

export async function runLens4Agreement(
  context: SurfaceAgreementContext,
  {
    lens4AffineSystems,
    lens4FoldSystems,
  }: {
    lens4AffineSystems: Surface4SystemState[];
    lens4FoldSystems: Surface4SystemState[];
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
      failures.compileFailed = true;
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
          failures.lens4GateFail = true;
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
        failures.compileFailed = true;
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
              failures.lens4GateFail = true;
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
      failures.lens4PackGuardFailed = true;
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
      failures.lens4PackGuardFailed = true;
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
}
