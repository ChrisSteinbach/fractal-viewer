import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import {
  surfaceForwardBindGroupLayout,
  buildSurfacePipeline,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  type SurfaceBulbSystemState,
} from "./surface-device";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import { packBulbGpuParams } from "../../distance/surface-de-gpu-pack";
import { SURFACE_GPU_MAP_VEC4 } from "../../distance/surface-de-gpu-layout";
import {
  compareSurfaceForwardAgreement,
  SURFACE_BULB_FLIP_CAP,
  surfaceEvalTol,
} from "./surface-compare";
import {
  estimateBulbDistanceF32,
  forwardQueryStable,
  boundaryRingUnstable,
} from "./surface-mirrors";
import { forwardExclusionBudgetNotes } from "./surface-caps";
import type {
  SurfaceAgreementContext,
  SurfaceBenchReporter,
} from "./surface-bench-context";
import type { Transform } from "../../shape/types";
import type { TwistAuthored } from "../../shape/twist";
import { analyzeBulbSystem } from "../../bounds/bulb-system";
import { buildBulbDE, estimateBulbDistance } from "../../distance/bulb-de";
import { bulbQueries } from "./surface-queries";
import type { Vec3 } from "../../shape/vec";

export async function prepareBulbFixtures(reporter: SurfaceBenchReporter) {
  const { activity, results, render, status } = reporter;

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
  return bulbSystems;
}

export async function runBulbAgreement(
  context: SurfaceAgreementContext,
  bulbSystems: SurfaceBulbSystemState[],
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
      failures.compileFailed = true;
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
          failures.bulbGateFail = true;
          results.notes.push(note);
        }
        const flips = row.chaoticFlips ?? 0;
        if (flips > SURFACE_BULB_FLIP_CAP) {
          failures.bulbGateFail = true;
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
}
