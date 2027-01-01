import type { Transform } from "../../shape/types";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import { symmetryRotation4 } from "../../shape/affine4";
import {
  surfaceCover4SpherefoldPair,
  surfaceLens4MandelboxFinal,
  surfaceCover4BoxKifs,
  COVER4_BOX_KIFS_SHARE,
  tiledAlignedPentatope,
  surfaceFold4Boxfold,
  surfaceFold4Parameterized,
} from "./surface-systems";
import { pentatope } from "../../examples/presets-flakes";
import {
  type Surface4SystemState,
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  ensureSurface4EvalBuffers,
  runSurfaceEvalDispatch,
} from "./surface-device";
import { analyzeSurfaceSystem4 } from "../../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { slabExact4, slabSupported4 } from "../../distance/surface-de-4d";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import {
  affine4Queries,
  estimateSurface4Composed,
  surface4ToleranceR,
  surface4QueryStable,
  surface4ComposedQuery,
} from "./surface-queries";
import {
  surfaceEvalTol,
  compareSurfaceFold4Agreement,
  compareSurface4Agreement,
} from "./surface-compare";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import type { SurfaceKernelConfig } from "./surface-rows";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  cover4ExcludedCap,
  SURFACE_FOLD4_SLABEXT_TOL_FACTOR,
} from "./surface-caps";
import { type ResolvedFiniteTiling, resolveTiling } from "../../shape/tiling";
import type { Vec3 } from "../../shape/vec";
import {
  estimateDistance4RefinedTiled,
  estimateDistance4Tiled,
} from "../../distance/tiling-de";
import type { SurfaceAgreementContext } from "./surface-bench-context";

export async function runSlabCoverAgreement(
  context: SurfaceAgreementContext,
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
        failures.compileFailed = true;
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
            failures.cover4GateFail = true;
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
        activity.setState("gpu", `Surface DE ${group.name} cover identity A/B`);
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
              failures.cover4IdentityFailed = true;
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
          failures.cover4IdentityFailed = true;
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
        failures.compileFailed = true;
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
              failures.cover4IdentityFailed = true;
              results.notes.push(
                `${group.name} identity A/B ${sys.name}: ` +
                  `${String(mismatches)} mismatches, maxAbs ` +
                  `${maxAbs.toExponential(2)} exceeds tolerance ` +
                  `${tol.toExponential(2)}`,
              );
            }
          }
        } catch (e) {
          failures.cover4IdentityFailed = true;
          results.notes.push(`${group.name} identity A/B: ${describeError(e)}`);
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
      activity.setState("cpu", `Surface cover-tiled CPU oracle — ${def.name}`);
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
        failures.compileFailed = true;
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
              failures.cover4IdentityFailed = true;
              results.notes.push(
                `${group.name} identity A/B ${sys.name}: ` +
                  `${String(mismatches)} mismatches, maxAbs ` +
                  `${maxAbs.toExponential(2)} exceeds tolerance ` +
                  `${tol.toExponential(2)}`,
              );
            }
          }
        } catch (e) {
          failures.cover4IdentityFailed = true;
          results.notes.push(`${group.name} identity A/B: ${describeError(e)}`);
        }
        render();
      }
    }
  }

  await canaryCheck("the M5d split-plus-cover agreement leg");
}
