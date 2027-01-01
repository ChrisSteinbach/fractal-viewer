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
  packSphairaGpuParams,
  packSphairaGpuTables,
} from "../../distance/surface-de-gpu-pack-subjects";
import { compareSurfaceAgreement, surfaceEvalTol } from "./surface-compare";
import {
  type SphairahedronDE,
  buildSphairahedronDE,
  estimateSphairahedronDistance,
} from "../../distance/sphairahedron-de";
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
import { defaultSphairahedronInversion } from "../../shape/sphairahedron-construction";
import { sphairaQueries } from "./surface-queries";
import { estimateSphairahedronDistanceF32 } from "./surface-mirrors";

export async function prepareSphairaFixtures(
  reporter: SurfaceBenchReporter,
  failures: SurfaceAgreementFailures,
) {
  const { activity, results, render, status } = reporter;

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
  const sphairaSystems: SphairaBenchSystems = [];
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
            failures.sphairaGateFail = true;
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
  return sphairaSystems;
}

type SphairaBenchSystems = {
  name: string;
  de: SphairahedronDE;
  queries: Vec3[];
  cpu: number[];
}[];
export async function runSphairaAgreement(
  context: SurfaceAgreementContext,
  sphairaSystems: SphairaBenchSystems,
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
      failures.compileFailed = true;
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
}
