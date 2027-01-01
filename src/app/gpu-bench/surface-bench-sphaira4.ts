import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import {
  surfaceForwardBindGroupLayout,
  buildSurfacePipeline,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
} from "./surface-device";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  packSphaira4GpuParams,
  packSphairaGpuTables,
} from "../../distance/surface-de-gpu-pack-subjects";
import { compareSurfaceAgreement, surfaceEvalTol } from "./surface-compare";
import {
  type SphairahedronDE4,
  buildSphairahedronDE4,
} from "../../distance/sphairahedron-de-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { Vec3 } from "../../shape/vec";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
  SurfaceAgreementFailures,
} from "./surface-bench-context";
import {
  type SphairahedronAuthored,
  resolveSphairahedron,
} from "../../shape/sphairahedron";
import { symmetryRotation4 } from "../../shape/affine4";
import { sphaira4Queries, estimateSphaira4Composed } from "./surface-queries";
import { estimateSphaira4ComposedF32 } from "./surface-mirrors";

export async function prepareSphaira4Fixtures(
  reporter: SurfaceBenchReporter,
  failures: SurfaceAgreementFailures,
) {
  const { activity, results, render, status } = reporter;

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
  const sphaira4Systems: Sphaira4BenchSystems = [];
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
            failures.sphaira4GateFail = true;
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
  return sphaira4Systems;
}

type Sphaira4BenchSystems = {
  name: string;
  de: SphairahedronDE4;
  view4: SurfaceGpu4View;
  queries: Vec3[];
  cpu: number[];
}[];
export async function runSphaira4Agreement(
  context: SurfaceAgreementContext,
  sphaira4Systems: Sphaira4BenchSystems,
): Promise<void> {
  const {
    config,
    activity,
    results,
    render,
    status,
    device,
    configLabel,
    canaryCheck,
    failures,
  } = context;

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
      failures.compileFailed = true;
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
}
