import { resolveShapeTrap } from "../../shape/shape-trap";
import { PEACE_SIGN_SHAPE } from "../../shape/shapes";
import {
  type SurfaceEscapeSystemState,
  type SurfaceBulbSystemState,
  type SurfaceEscape4SystemState,
  surfaceForwardBindGroupLayout,
  buildSurfacePipeline,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  destroySurfaceForwardEvalBuffers,
} from "./surface-device";
import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { describeError } from "./page";
import {
  packEscapeGpuParams,
  packEscapeGpuMaps,
  packBulbGpuParams,
} from "../../distance/surface-de-gpu-pack";
import {
  compareSurfaceForwardAgreement,
  SURFACE_ESCAPE_FLIP_CAP,
  SURFACE_BULB_FLIP_CAP,
  surfaceEvalTol,
} from "./surface-compare";
import {
  estimateEscapeDistanceF32,
  estimateBulbDistanceF32,
  estimateEscapeDistance4F32,
  liftEscape4F32,
  forwardQueryStable,
} from "./surface-mirrors";
import { forwardExclusionBudgetNotes } from "./surface-caps";
import { SURFACE_GPU_MAP_VEC4 } from "../../distance/surface-de-gpu-layout";
import {
  packEscape4GpuParams,
  packEscape4GpuMaps,
} from "../../distance/surface-de-gpu-pack4";
import type { Vec3 } from "../../shape/vec";
import {
  estimateEscapeDistance,
  ESCAPE_TIME_ITERATIONS,
} from "../../distance/escape-de";
import { estimateEscape4Composed } from "./surface-queries";
import type { SurfaceAgreementContext } from "./surface-bench-context";

export async function runShapeTrapAgreement(
  context: SurfaceAgreementContext,
  {
    escapeSystems,
    escape4Systems,
    bulbSystems,
  }: {
    escapeSystems: SurfaceEscapeSystemState[];
    escape4Systems: SurfaceEscape4SystemState[];
    bulbSystems: SurfaceBulbSystemState[];
  },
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

  // ----- The SHAPE-TRAP agreement legs (escape/bulb/escape4 + trap) -----
  // The trap is COLOR ONLY, so the CPU oracle values are the plain legs'
  // own — what these rows pin is everything the channel appends to the
  // wire and the module: the baked-SDF compile, the trap params block at
  // its ONE offset per dimension (a misplaced append corrupts the frozen
  // fields, which the distance agreement catches immediately — the
  // lens4Fold corruption's class), and the pads that hold the plane
  // region under it. One representative fixture per family, under the
  // same forward-orbit classifier layers and caps as the plain legs; the
  // rows are distinguished by the "+trap" system name.
  {
    const trap = resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      rotation: [0.2, 0, 0.4],
      scale: 0.5,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.05,
    });
    const trapLegs: {
      family: "escape" | "bulb" | "escape4";
      sys:
        | SurfaceEscapeSystemState
        | SurfaceBulbSystemState
        | SurfaceEscape4SystemState
        | undefined;
    }[] = [
      {
        family: "escape",
        sys:
          escapeSystems.find((s) => s.name === "escChainPair") ??
          escapeSystems[0],
      },
      { family: "bulb", sys: bulbSystems[0] },
      { family: "escape4", sys: escape4Systems[0] },
    ];
    for (const leg of trapLegs) {
      const base = leg.sys;
      if (!base) continue;
      const cfg: SurfaceKernelConfig = {
        core: leg.family,
        variant: "private",
        width: SURFACE_FOLD_BEAM_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `${configLabel(cfg)}+trap`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const layout = surfaceForwardBindGroupLayout(device);
      const pipelineLayout = device.createPipelineLayout({
        label: `surface-de ${leg.family}+trap pipeline layout`,
        bindGroupLayouts: [layout],
      });
      let pipeline: GPUComputePipeline | null = null;
      let compileMs = 0;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: leg.family,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          shapeTrap: PEACE_SIGN_SHAPE,
        });
        ({ pipeline, compileMs } = await buildSurfacePipeline(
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
      if (pipeline === null) continue;
      // A fresh state that SHARES the base fixture's queries and oracle
      // values (the trap moves no distance) but owns its buffers, so the
      // plain leg's cached set is untouched and the row's system name is
      // its own.
      if (leg.family === "escape") {
        const src = base as SurfaceEscapeSystemState;
        const sys: SurfaceEscapeSystemState = {
          ...src,
          name: `${src.name}+trap`,
          buffers: undefined,
        };
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceForwardEvalBuffers(
          device,
          layout,
          sys,
          packEscapeGpuParams(
            sys.de,
            { itemCount: sys.queries.length, cutoff: 0 },
            null,
            trap,
          ),
          packEscapeGpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          sys.de.boundingRadius,
          (q) => estimateEscapeDistanceF32(sys.de, q),
          cfg,
          gpu,
          compileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(row, "escape+trap")) {
          failures.escapeGateFail = true;
          results.notes.push(note);
        }
        if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escapeGateFail = true;
          results.notes.push(
            `escape+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
              `verified chaotic flips (> ${SURFACE_ESCAPE_FLIP_CAP})`,
          );
        }
        destroySurfaceForwardEvalBuffers(sys);
      } else if (leg.family === "bulb") {
        const src = base as SurfaceBulbSystemState;
        const sys: SurfaceBulbSystemState = {
          ...src,
          name: `${src.name}+trap`,
          buffers: undefined,
        };
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceForwardEvalBuffers(
          device,
          layout,
          sys,
          packBulbGpuParams(
            sys.de,
            { itemCount: sys.queries.length, cutoff: 0 },
            null,
            trap,
          ),
          // The bulb core declares no maps binding; one zero stride
          // fills the layout's slot exactly as the plain leg does.
          new Float32Array(SURFACE_GPU_MAP_VEC4 * 4),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          sys.de.boundingRadius,
          (q) => estimateBulbDistanceF32(sys.de, q),
          cfg,
          gpu,
          compileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(row, "bulb+trap")) {
          failures.bulbGateFail = true;
          results.notes.push(note);
        }
        if ((row.chaoticFlips ?? 0) > SURFACE_BULB_FLIP_CAP) {
          failures.bulbGateFail = true;
          results.notes.push(
            `bulb+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
              `verified chaotic flips (> ${SURFACE_BULB_FLIP_CAP})`,
          );
        }
        destroySurfaceForwardEvalBuffers(sys);
      } else {
        const src = base as SurfaceEscape4SystemState;
        const sys: SurfaceEscape4SystemState = {
          ...src,
          name: `${src.name}+trap`,
          buffers: undefined,
        };
        status(`agreement: ${label} × ${sys.name}…`);
        await ensureSurfaceForwardEvalBuffers(
          device,
          layout,
          sys,
          packEscape4GpuParams(
            sys.de,
            sys.view4,
            { itemCount: sys.queries.length, cutoff: 0 },
            null,
            trap,
          ),
          packEscape4GpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          sys.de.boundingRadius,
          (q) =>
            estimateEscapeDistance4F32(sys.de, liftEscape4F32(sys.view4, q)),
          cfg,
          gpu,
          compileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(row, "escape4+trap")) {
          failures.escape4GateFail = true;
          results.notes.push(note);
        }
        if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escape4GateFail = true;
          results.notes.push(
            `escape4+trap agreement ${sys.name}: ${row.chaoticFlips ?? 0} ` +
              `verified chaotic flips (> ${SURFACE_ESCAPE_FLIP_CAP})`,
          );
        }
        destroySurfaceForwardEvalBuffers(sys);
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  }

  // ----- Shape-trap GEOMETRY agreement (escape + escape4) -----
  // Unlike the color-only rows above, these two rows change the distance
  // value: the posed peace-sign SDF is divided by dr AFTER each sampled
  // link, admitted only at levels 0..2, then min-unioned with the ordinary
  // escape term. The dedicated f32 twins include that same term, so the
  // forward-orbit stability classifier still separates chaotic orbit
  // divergence from a shader/packer defect. Bulb is deliberately absent:
  // power maps are outside the conformal fold-only geometry gate.
  {
    const trap = resolveShapeTrap({
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      rotation: [0.2, 0, 0.4],
      scale: 0.5,
      geometry: true,
      geometryLevelMin: 0,
      geometryLevelMax: 2,
    });
    const cfgFor = (core: "escape" | "escape4"): SurfaceKernelConfig => ({
      core,
      variant: "private",
      width: SURFACE_FOLD_BEAM_WIDTH,
      stage2: false,
      wg: surfaceWgFor(config, "private"),
    });

    const escapeBase =
      escapeSystems.find((s) => s.name === "escChainPair") ?? escapeSystems[0];
    if (escapeBase) {
      const cfg = cfgFor("escape");
      const label = `${configLabel(cfg)}+trap-geometry`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const layout = surfaceForwardBindGroupLayout(device);
      const pipelineLayout = device.createPipelineLayout({
        label: "surface-de escape+trap-geometry pipeline layout",
        bindGroupLayouts: [layout],
      });
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "escape",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          shapeTrap: PEACE_SIGN_SHAPE,
          shapeTrapGeometry: trap,
        });
        const { pipeline, compileMs } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        );
        const evalF32 = (q: Vec3): number =>
          estimateEscapeDistanceF32(escapeBase.de, q, trap);
        const cpu64 = escapeBase.queries.map((q) =>
          estimateEscapeDistance(
            escapeBase.de,
            q,
            ESCAPE_TIME_ITERATIONS,
            trap,
          ),
        );
        const geometryWins = cpu64.reduce(
          (count, distance, i) =>
            count + (distance < escapeBase.cpu64[i] ? 1 : 0),
          0,
        );
        results.notes.push(
          `escape+trap-geometry active samples ${geometryWins}/${cpu64.length}`,
        );
        // A numerically green row whose trap never wins only re-tests the
        // classic escape term. Keep a material activation population so
        // the real-driver gate genuinely reaches the new min-union.
        if (geometryWins < 32) {
          failures.escapeGateFail = true;
          results.notes.push(
            `escape+trap-geometry activation too sparse: ${geometryWins}/${cpu64.length} (< 32)`,
          );
        }
        const R = escapeBase.de.boundingRadius;
        const sys: SurfaceEscapeSystemState = {
          ...escapeBase,
          name: `${escapeBase.name}+trap-geometry`,
          cpu64,
          cpu32: escapeBase.queries.map(evalF32),
          stable: cpu64.map((c64, i) =>
            forwardQueryStable(
              evalF32,
              escapeBase.queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
          ),
          buffers: undefined,
        };
        await ensureSurfaceForwardEvalBuffers(
          device,
          layout,
          sys,
          packEscapeGpuParams(
            sys.de,
            { itemCount: sys.queries.length, cutoff: 0 },
            null,
            trap,
          ),
          packEscapeGpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          R,
          evalF32,
          cfg,
          gpu,
          compileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(
          row,
          "escape+trap-geometry",
        )) {
          failures.escapeGateFail = true;
          results.notes.push(note);
        }
        if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escapeGateFail = true;
          results.notes.push(
            `escape+trap-geometry agreement ${sys.name}: ` +
              `${row.chaoticFlips ?? 0} verified chaotic flips ` +
              `(> ${SURFACE_ESCAPE_FLIP_CAP})`,
          );
        }
        destroySurfaceForwardEvalBuffers(sys);
      } catch (e) {
        failures.compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    const escape4Base = escape4Systems[0];
    if (escape4Base) {
      const cfg = cfgFor("escape4");
      const label = `${configLabel(cfg)}+trap-geometry`;
      status(`agreement: compiling ${label}…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      const layout = surfaceForwardBindGroupLayout(device);
      const pipelineLayout = device.createPipelineLayout({
        label: "surface-de escape4+trap-geometry pipeline layout",
        bindGroupLayouts: [layout],
      });
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: "escape4",
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
          shapeTrap: PEACE_SIGN_SHAPE,
          shapeTrapGeometry: trap,
        });
        const { pipeline, compileMs } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label}`,
        );
        const evalF32 = (q: Vec3): number =>
          estimateEscapeDistance4F32(
            escape4Base.de,
            liftEscape4F32(escape4Base.view4, q),
            trap,
          );
        const cpu64 = escape4Base.queries.map((q) =>
          estimateEscape4Composed(escape4Base.de, escape4Base.view4, q, trap),
        );
        const geometryWins = cpu64.reduce(
          (count, distance, i) =>
            count + (distance < escape4Base.cpu64[i] ? 1 : 0),
          0,
        );
        results.notes.push(
          `escape4+trap-geometry active samples ${geometryWins}/${cpu64.length}`,
        );
        if (geometryWins < 32) {
          failures.escape4GateFail = true;
          results.notes.push(
            `escape4+trap-geometry activation too sparse: ${geometryWins}/${cpu64.length} (< 32)`,
          );
        }
        const R = escape4Base.de.boundingRadius;
        const sys: SurfaceEscape4SystemState = {
          ...escape4Base,
          name: `${escape4Base.name}+trap-geometry`,
          cpu64,
          cpu32: escape4Base.queries.map(evalF32),
          stable: cpu64.map((c64, i) =>
            forwardQueryStable(
              evalF32,
              escape4Base.queries[i],
              c64,
              surfaceEvalTol(c64, R),
            ),
          ),
          buffers: undefined,
        };
        await ensureSurfaceForwardEvalBuffers(
          device,
          layout,
          sys,
          packEscape4GpuParams(
            sys.de,
            sys.view4,
            { itemCount: sys.queries.length, cutoff: 0 },
            null,
            trap,
          ),
          packEscape4GpuMaps(sys.de),
        );
        const t0 = performance.now();
        const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
        const gpuMs = performance.now() - t0;
        const row = compareSurfaceForwardAgreement(
          sys,
          R,
          evalF32,
          cfg,
          gpu,
          compileMs,
          gpuMs,
        );
        results.agreement.push(row);
        for (const note of forwardExclusionBudgetNotes(
          row,
          "escape4+trap-geometry",
        )) {
          failures.escape4GateFail = true;
          results.notes.push(note);
        }
        if ((row.chaoticFlips ?? 0) > SURFACE_ESCAPE_FLIP_CAP) {
          failures.escape4GateFail = true;
          results.notes.push(
            `escape4+trap-geometry agreement ${sys.name}: ` +
              `${row.chaoticFlips ?? 0} verified chaotic flips ` +
              `(> ${SURFACE_ESCAPE_FLIP_CAP})`,
          );
        }
        destroySurfaceForwardEvalBuffers(sys);
      } catch (e) {
        failures.compileFailed = true;
        results.notes.push(`agreement ${label}: ${describeError(e)}`);
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  }

  await canaryCheck("the shape-trap agreement legs");
}
