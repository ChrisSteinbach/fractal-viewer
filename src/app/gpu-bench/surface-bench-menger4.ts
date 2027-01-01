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
import { packMenger4GpuParams } from "../../distance/surface-de-gpu-pack-subjects";
import { SURFACE_GPU_MAP_VEC4 } from "../../distance/surface-de-gpu-layout";
import { compareSurfaceAgreement, surfaceEvalTol } from "./surface-compare";
import { type MengerDE4, buildMengerDE4 } from "../../shape/menger-de-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { Vec3 } from "../../shape/vec";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
  SurfaceAgreementFailures,
} from "./surface-bench-context";
import {
  type MengerTwistAuthored,
  resolveMengerTwist,
} from "../../shape/menger-twist";
import { symmetryRotation4 } from "../../shape/affine4";
import { menger4Queries, estimateMenger4Composed } from "./surface-queries";
import { estimateMengerDistance4F32 } from "./surface-mirrors";

export async function prepareMenger4Fixtures(
  reporter: SurfaceBenchReporter,
  failures: SurfaceAgreementFailures,
) {
  const { activity, results, render, status } = reporter;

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
  const menger4Systems: Menger4BenchSystems = [];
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
            failures.menger4GateFail = true;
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
  return menger4Systems;
}

type Menger4BenchSystems = {
  name: string;
  de: MengerDE4;
  view4: SurfaceGpu4View;
  queries: Vec3[];
  cpu: number[];
}[];
export async function runMenger4Agreement(
  context: SurfaceAgreementContext,
  menger4Systems: Menger4BenchSystems,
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
      failures.compileFailed = true;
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
}
