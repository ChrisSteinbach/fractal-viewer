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
import { packMengerGpuParams } from "../../distance/surface-de-gpu-pack-subjects";
import { SURFACE_GPU_MAP_VEC4 } from "../../distance/surface-de-gpu-layout";
import { compareSurfaceAgreement, surfaceEvalTol } from "./surface-compare";
import {
  type MengerDE,
  buildMengerDE,
  estimateMengerDistance,
} from "../../shape/menger-de";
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
import { mengerQueries } from "./surface-queries";
import { estimateMengerDistanceF32 } from "./surface-mirrors";

export async function prepareMengerFixtures(
  reporter: SurfaceBenchReporter,
  failures: SurfaceAgreementFailures,
) {
  const { activity, results, render, status } = reporter;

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
  const mengerSystems: MengerBenchSystems = [];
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
            failures.mengerGateFail = true;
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
  return mengerSystems;
}

type MengerBenchSystems = {
  name: string;
  de: MengerDE;
  queries: Vec3[];
  cpu: number[];
}[];
export async function runMengerAgreement(
  context: SurfaceAgreementContext,
  mengerSystems: MengerBenchSystems,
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
      failures.compileFailed = true;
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
}
