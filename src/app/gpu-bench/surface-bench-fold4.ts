import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import {
  buildSurfacePipeline,
  ensureSurface4EvalBuffers,
  runSurfaceEvalDispatch,
  type Surface4SystemState,
} from "./surface-device";
import { describeError } from "./page";
import {
  compareSurfaceFold4Agreement,
  surfaceEvalTol,
} from "./surface-compare";
import {
  fold4ExcludedCap,
  SURFACE_FOLD4_SLABEXT_TOL_FACTOR,
} from "./surface-caps";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import type { Transform, SymmetryParams } from "../../shape/types";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import {
  surfaceFold4Boxfold,
  surfaceFold4Mandelbox,
  withSurfaceBenchPost,
  surfaceFold4Parameterized,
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
import { deHasFolds4 } from "../../distance/surface-de-query-4d";

export async function prepareFold4Fixtures(reporter: SurfaceBenchReporter) {
  const { activity, render, status } = reporter;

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
  return fold4Systems;
}

export async function runFold4Agreement(
  context: SurfaceAgreementContext,
  fold4Systems: Surface4SystemState[],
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
        failures.compileFailed = true;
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
              failures.fold4GateFail = true;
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
          failures.fold4SlabExtFailed = true;
          results.notes.push(
            `fold4 slabExt A/B ${boxfold.name}: ${String(mismatches)} mismatches, ` +
              `maxAbs ${maxAbs.toExponential(2)} exceeds tolerance ${tol.toExponential(2)} — ` +
              "slabExt true/false DISAGREE at sliceHalfW 0, failing the leg",
          );
        }
      } catch (e) {
        failures.fold4SlabExtFailed = true;
        results.notes.push(`fold4 slabExt A/B: ${describeError(e)}`);
      }
      render();
    }
  }

  await canaryCheck("the M4 fold4 agreement leg");
}
