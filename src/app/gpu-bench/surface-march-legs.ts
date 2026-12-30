/**
 * Whole marches by Surface's kernels, timed, and ray by ray against the CPU's.
 */
import { BALLOON_FAR_CAP_RHO, buildBalloonFromBall } from "../../shape/balloon";
import {
  balloonBall,
  balloonBall4,
  buildBalloon,
  buildBalloon4,
} from "../../bounds/balloon-ball";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  surfaceOriginVisibleRadius,
} from "../../bounds/surface-de-state";
import type { SurfaceDE } from "../../bounds/surface-de-state";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import {
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_EXHAUSTED,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_SHADE_BYTES,
} from "../../distance/surface-de-gpu-layout";
import { packSurface4GpuParams } from "../../distance/surface-de-gpu-pack4";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { packSurfaceGpuShade } from "../../distance/surface-de-gpu-shade";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import type {
  SurfaceGpuPose,
  SurfaceGpuRunParams,
} from "../../distance/surface-de-gpu-options";
import { surfaceHasRootOpacity } from "../../look/surface-opacity";
import type { ResolvedFiniteTiling } from "../../shape/tiling";
import type { Vec3 } from "../../shape/vec";
import {
  SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
} from "../../surface/surface-compute-batches";
import type { SurfaceComputeFrameSpec } from "../../surface/surface-compute-types";
import { surfaceChaosKernelSpec, surfaceChaosStateBounds } from "./chaos";
import { surfaceCondensationKernelSpec } from "./condensation";
import type { ActivityBadge } from "./page";
import { surfaceScheduleKernelSpec } from "./schedule";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  createSurfaceBuffer,
  surfaceUnprojectBindGroupLayout,
} from "./surface-device";
import type {
  Surface4SystemState,
  SurfaceFrameSystem,
  SurfaceMarchSystem,
} from "./surface-device";
import {
  SURFACE_MARCH_STEPS,
  SURFACE_PIXEL_EPS,
  buildSurfacePose,
  describeSurfaceUnprojectMismatch,
  surfaceBalloonMarchDistance,
  surfaceCpuHitTCorridor,
  surfaceCpuMarchApproach,
  surfaceCpuMarchState,
  surfaceInvProjView,
  surfaceUnprojectRay,
} from "./surface-rays";
import type { SurfaceCpuBalloon } from "./surface-rays";
import type { SurfaceKernelConfig, SurfaceUnprojectRow } from "./surface-rows";

/** How many un-excluded status mismatches a march-unproject row describes
 * ray-by-ray before it stops printing. Sized for the handful of
 * silhouette rays a healthy leg produces, not for a broken kernel. */
const SURFACE_MISMATCH_DIAG_CAP = 8;

/** How far the CPU march's closest approach may sit from the acceptance
 * threshold — as a factor either side of `d / eps == 1` — and still count
 * as a silhouette flip rather than a real disagreement. The 1.5 band
 * discriminates sharply: the two measured flips read 0.994 and 1.02, while
 * a solid hit the other side never approached, or a genuinely empty ray,
 * reads orders of magnitude away. */
const SURFACE_SILHOUETTE_RATIO_BAND = 1.5;

/** Direct local-output matches never get enough prevalence to hide a
 * systematic divergence. */
const SURFACE_HIT_T_CORRIDOR_CAP_FRACTION = 0.03;

const SURFACE_HIT_T_CORRIDOR_HARD_CAP = 7;

/** Adaptive stepsThisPass: start at 1, double while the last pass came in
 * under the target, capped — every submission stays bounded (the
 * kernel-confirmed i915 preemption-hang lesson, host-side). */
const SURFACE_PASS_TARGET_MS = 250;

const SURFACE_MAX_STEPS_PER_PASS = 32;

/** Leg A raster — an agreement gate, not a timing, so small keeps
 * both the CPU emulator (a full estimateDistance march per pixel) and the
 * SwiftShader CI path affordable. 16:9 like the timing raster, so leg B's
 * real-adapter raster shares the same aspect (and therefore the same
 * invProjView tanHalf column scaling). */
export const SURFACE_UNPROJ_WIDTH = 96;

export const SURFACE_UNPROJ_HEIGHT = 54;

/** Leg A must reach COMPLETION to gate anything (a truncated march has
 * unverifiable rays), so it carries its own generous cap instead of the
 * timing legs' `surfaceCapMs` — on SwiftShader the march is slow but small
 * (5184 rays); truncation is reported and FAILS the leg, never waters down
 * the comparison. */
export const SURFACE_UNPROJ_CAP_MS = 600_000;

/** Leg A march pacing: unlike the timing legs' `runSurfaceMarchConfig`
 * (real adapters only — software adapters skip timing), this leg's march
 * also runs on SwiftShader, where the kernel executes on the CPU and a
 * whole-raster dispatch of width-12 descents is a MINUTES-long single
 * submission — Chrome kills the GPU process (and took the page with it,
 * measured on the first CI-shaped run of this leg) — exactly the
 * unbounded-submission class the i915 preemption hang bans. So the leg's
 * own host loop slices the ACTIVE LIST too (surface-compute-batches.ts's
 * marchChunkFor idea, floor sized for software costs), from a deliberately
 * pessimistic initial per-ray·step cost on software adapters that the
 * measured EMA
 * immediately corrects; step growth waits on MEASURED sub-target passes,
 * never assumed ones. */
const SURFACE_UNPROJ_MIN_CHUNK = 64;

const SURFACE_UNPROJ_INITIAL_RAY_STEP_US_SW = 1000;

export function surfaceMarchCore(
  sys: SurfaceMarchSystem,
): SurfaceKernelConfig["core"] {
  return "view4" in sys
    ? deHasFolds4(sys.de)
      ? "fold4"
      : "affine4"
    : sys.core;
}

export function packSurfaceMarchParams(
  sys: SurfaceMarchSystem,
  run: SurfaceGpuRunParams,
  balloon: SurfaceComputeFrameSpec["balloon"] | null = null,
  tiling: ResolvedFiniteTiling | null = null,
): ArrayBuffer {
  return "view4" in sys
    ? packSurface4GpuParams(sys.de, sys.view4, run, balloon, null, tiling)
    : packSurfaceGpuParams(sys.de, run, balloon, null, tiling);
}

export function surfaceCpuBalloonFor(
  sys:
    | SurfaceFrameSystem
    | Pick<Surface4SystemState, "name" | "de" | "transforms" | "view4">,
  rMult: number,
  tiling: ResolvedFiniteTiling | null = null,
): SurfaceCpuBalloon {
  if (tiling) {
    const radius = surfaceOriginVisibleRadius(sys.de);
    return {
      b: buildBalloonFromBall({ center: [0, 0, 0], radius }, rMult),
      far: BALLOON_FAR_CAP_RHO * radius,
      tiling,
    };
  }
  return "view4" in sys
    ? {
        b: buildBalloon4(sys.de, rMult),
        far: BALLOON_FAR_CAP_RHO * balloonBall4(sys.de).radius,
      }
    : {
        b: buildBalloon(sys.de, rMult),
        far: BALLOON_FAR_CAP_RHO * balloonBall(sys.de).radius,
      };
}

interface SurfaceMarchOutcome {
  states: Float32Array;
  gpuMs: number;
  wallMs: number;
  passes: number;
  truncated: boolean;
  activeRemaining: number;
}

/**
 * Drive one march config to completion (or the wall cap): bounded passes of
 * `stepsThisPass` DE steps each, gpuMs summed over the submit →
 * onSubmittedWorkDone span of each COMPUTE submission (the readback is its
 * own untimed submission), states read back and the active list
 * host-compacted between passes — brief §3.7's "compaction every N steps".
 */
export async function runSurfaceMarchConfig(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
  buffers: {
    params: GPUBuffer;
    states: GPUBuffer;
    active: GPUBuffer;
    staging: GPUBuffer;
  },
  de: SurfaceDE,
  pose: SurfaceGpuPose,
  wg: number,
  capMs: number,
  onProgress: (text: string) => void,
): Promise<SurfaceMarchOutcome> {
  const rays = pose.rasterWidth * pose.rasterHeight;
  const stateBytes = rays * 16;
  // Host-initialized ray states: (-1, 0, 0, 0) — t < 0 means the sphere
  // gate has not run yet (surface-de-gpu.ts's contract).
  const init = new Float32Array(rays * 4);
  for (let i = 0; i < rays; i++) init[i * 4] = -1;
  device.queue.writeBuffer(buffers.states, 0, init);
  let active = new Uint32Array(rays);
  for (let i = 0; i < rays; i++) active[i] = i;
  let states = init;
  let stepsThisPass = 1;
  let gpuMs = 0;
  let passes = 0;
  let truncated = false;
  const wallStart = performance.now();
  while (active.length > 0) {
    if (performance.now() - wallStart > capMs) {
      truncated = true;
      break;
    }
    const params = packSurfaceGpuParams(de, {
      itemCount: active.length,
      stepsThisPass,
      marchSteps: SURFACE_MARCH_STEPS,
      pose,
      cutoff: 0,
      footprint: 0,
    });
    device.queue.writeBuffer(buffers.params, 0, params);
    device.queue.writeBuffer(buffers.active, 0, active);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(active.length / wg));
    pass.end();
    const t0 = performance.now();
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    const passMs = performance.now() - t0;
    gpuMs += passMs;
    passes++;
    const copyEncoder = device.createCommandEncoder();
    copyEncoder.copyBufferToBuffer(
      buffers.states,
      0,
      buffers.staging,
      0,
      stateBytes,
    );
    device.queue.submit([copyEncoder.finish()]);
    await buffers.staging.mapAsync(GPUMapMode.READ);
    states = new Float32Array(buffers.staging.getMappedRange().slice(0));
    buffers.staging.unmap();
    const next: number[] = [];
    for (let i = 0; i < active.length; i++) {
      const ray = active[i];
      if (states[ray * 4 + 1] === SURFACE_GPU_RAY_ACTIVE) next.push(ray);
    }
    active = Uint32Array.from(next);
    onProgress(
      `pass ${passes} (${stepsThisPass} steps): ${active.length}/${rays} active, ${passMs.toFixed(0)}ms`,
    );
    if (
      passMs < SURFACE_PASS_TARGET_MS &&
      stepsThisPass < SURFACE_MAX_STEPS_PER_PASS
    ) {
      stepsThisPass = Math.min(stepsThisPass * 2, SURFACE_MAX_STEPS_PER_PASS);
    }
  }
  return {
    states,
    gpuMs,
    wallMs: performance.now() - wallStart,
    passes,
    truncated,
    activeRemaining: active.length,
  };
}

export function summarizeSurfaceMarch(
  states: Float32Array,
  rays: number,
): {
  hits: number;
  miss: number;
  exhausted: number;
  activeRemaining: number;
  meanSteps: number;
  stepsDone: number;
  activeSteps: number;
} {
  let hits = 0;
  let miss = 0;
  let exhausted = 0;
  let activeRemaining = 0;
  let stepsDone = 0;
  let activeSteps = 0;
  for (let i = 0; i < rays; i++) {
    const status = states[i * 4 + 1];
    const steps = states[i * 4 + 2];
    stepsDone += steps;
    if (status === SURFACE_GPU_RAY_HIT) hits++;
    else if (status === SURFACE_GPU_RAY_MISS) miss++;
    else if (status === SURFACE_GPU_RAY_EXHAUSTED) exhausted++;
    else {
      activeRemaining++;
      activeSteps += steps;
    }
  }
  return {
    hits,
    miss,
    exhausted,
    activeRemaining,
    meanSteps: rays > 0 ? stepsDone / rays : 0,
    stepsDone,
    activeSteps,
  };
}

/**
 * Leg A's own march loop: `runSurfaceMarchConfig`'s protocol (host-
 * initialized states, compaction between passes, gpuMs = Σ compute-submit
 * spans) with BOTH work axes bounded per submission — `stepsThisPass` AND
 * an active-list slice sized from the measured per-ray·step EMA against
 * `SURFACE_PASS_TARGET_MS` (see the SURFACE_UNPROJ_MIN_CHUNK doc for why
 * the timing legs' whole-list dispatch cannot be reused on a software
 * adapter). Steps double only after a MEASURED whole-sweep pass came in
 * under target, so a software adapter never talks itself into a 32-step
 * mega-dispatch.
 */
async function runSurfaceUnprojectMarch(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
  buffers: {
    params: GPUBuffer;
    states: GPUBuffer;
    active: GPUBuffer;
    staging: GPUBuffer;
  },
  sys: SurfaceMarchSystem,
  pose: SurfaceGpuPose,
  software: boolean,
  capMs: number,
  onProgress: (text: string) => void,
  balloon: {
    center: Vec3;
    rho: number;
    R: number;
    far: number;
  } | null = null,
  tiling: ResolvedFiniteTiling | null = null,
): Promise<SurfaceMarchOutcome> {
  const rays = pose.rasterWidth * pose.rasterHeight;
  const stateBytes = rays * 16;
  const init = new Float32Array(rays * 4);
  for (let i = 0; i < rays; i++) init[i * 4] = -1;
  device.queue.writeBuffer(buffers.states, 0, init);
  let active = new Uint32Array(rays);
  for (let i = 0; i < rays; i++) active[i] = i;
  let states = init;
  let stepsThisPass = 1;
  let emaUsPerRayStep = software
    ? SURFACE_UNPROJ_INITIAL_RAY_STEP_US_SW
    : SURFACE_COMPUTE_INITIAL_RAY_STEP_US;
  let gpuMs = 0;
  let passes = 0;
  let truncated = false;
  const wallStart = performance.now();
  outer: while (active.length > 0) {
    let sweptWhole = true;
    let lastPassMs = Infinity;
    for (let offset = 0; offset < active.length;) {
      if (performance.now() - wallStart > capMs) {
        truncated = true;
        break outer;
      }
      const budgetUs = SURFACE_PASS_TARGET_MS * 1000;
      const chunk = Math.min(
        Math.max(
          SURFACE_UNPROJ_MIN_CHUNK,
          Math.floor(
            budgetUs / Math.max(1e-3, emaUsPerRayStep * stepsThisPass),
          ),
        ),
        active.length - offset,
      );
      if (offset > 0 || chunk < active.length) sweptWhole = false;
      const slice = active.subarray(offset, offset + chunk);
      const params = packSurfaceMarchParams(
        sys,
        {
          itemCount: slice.length,
          stepsThisPass,
          marchSteps: SURFACE_MARCH_STEPS,
          pose,
          cutoff: 0,
          footprint: 0,
        },
        balloon,
        tiling,
      );
      device.queue.writeBuffer(buffers.params, 0, params);
      device.queue.writeBuffer(buffers.active, 0, slice);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(slice.length / SURFACE_COMPUTE_WORKGROUP_SIZE),
      );
      pass.end();
      const t0 = performance.now();
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      lastPassMs = performance.now() - t0;
      gpuMs += lastPassMs;
      passes++;
      emaUsPerRayStep =
        emaUsPerRayStep * 0.6 +
        ((lastPassMs * 1000) / (slice.length * stepsThisPass)) * 0.4;
      offset += chunk;
    }
    const copyEncoder = device.createCommandEncoder();
    copyEncoder.copyBufferToBuffer(
      buffers.states,
      0,
      buffers.staging,
      0,
      stateBytes,
    );
    device.queue.submit([copyEncoder.finish()]);
    await buffers.staging.mapAsync(GPUMapMode.READ);
    states = new Float32Array(buffers.staging.getMappedRange().slice(0));
    buffers.staging.unmap();
    const next: number[] = [];
    for (const ray of active) {
      if (states[ray * 4 + 1] === SURFACE_GPU_RAY_ACTIVE) next.push(ray);
    }
    active = Uint32Array.from(next);
    onProgress(
      `pass ${passes} (${stepsThisPass} steps): ${active.length}/${rays} active, ` +
        `${lastPassMs.toFixed(0)}ms`,
    );
    if (
      sweptWhole &&
      lastPassMs < SURFACE_PASS_TARGET_MS &&
      stepsThisPass < SURFACE_MAX_STEPS_PER_PASS
    ) {
      stepsThisPass = Math.min(stepsThisPass * 2, SURFACE_MAX_STEPS_PER_PASS);
    }
  }
  return {
    states,
    gpuMs,
    wallMs: performance.now() - wallStart,
    passes,
    truncated,
    activeRemaining: active.length,
  };
}

/**
 * Leg A driver: compile the march kernel at the app's EXACT config
 * (`rays:"unproject"`, production width, private frontier, stage-2 off,
 * `SURFACE_COMPUTE_WORKGROUP_SIZE`), march the agreement raster to
 * completion through {@link runSurfaceUnprojectMarch}'s bounded host loop,
 * then emulate every ray on the CPU (f32 unproject + plain-estimateDistance
 * march) and gate statuses + hit `t` per ray. Throws on compile/buffer
 * failure — the caller notes it and fails the section.
 */
export async function runSurfaceUnprojectLeg(
  device: GPUDevice,
  sys: SurfaceMarchSystem,
  software: boolean,
  status: (text: string) => void,
  activity: ActivityBadge,
  balloonR: number | null = null,
  tiling: ResolvedFiniteTiling | null = null,
  authoredPose?: SurfaceGpuPose,
): Promise<SurfaceUnprojectRow> {
  const core = surfaceMarchCore(sys);
  const view4 = "view4" in sys ? sys.view4 : null;
  const width = SURFACE_UNPROJ_WIDTH;
  const height = SURFACE_UNPROJ_HEIGHT;
  const rays = width * height;
  const pose = authoredPose ?? buildSurfacePose(sys.de, width, height);
  const invProjView = surfaceInvProjView(sys.de, pose);
  // balloonMarch: a non-null balloonR marches the SAME system
  // through the balloon kernel — buildBalloon's numbers packed at the
  // frozen 272 offset, the balloon march entry replacing the sphere gate
  // — against the CPU emulator's balloon arm. The pose stays the plain
  // leg's (the app frames the attractor the same way; balloon rays that
  // start outside the visible sphere are exactly the entry this leg
  // exists to pin).
  const balloonCpu: SurfaceCpuBalloon | null =
    balloonR === null ? null : surfaceCpuBalloonFor(sys, balloonR, tiling);
  const balloonPack =
    balloonCpu === null
      ? null
      : {
          center: balloonCpu.b.center,
          rho: balloonCpu.b.rho,
          R: balloonCpu.b.R,
          far: balloonCpu.far,
        };

  activity.setState("gpu", "Surface march-unproject agreement");
  status("march-unproject: compiling…");
  const layout = surfaceUnprojectBindGroupLayout(device);
  const pipelineLayout = device.createPipelineLayout({
    label: "surface-de march-unproject pipeline layout",
    bindGroupLayouts: [layout],
  });
  const code = surfaceDeKernelWgsl({
    mode: "march",
    rays: "unproject",
    // Stage C: the system's own core + lens, the app renderer's
    // exact derivation. mandelboxKifs keeps its byte-identical fold
    // source (explicit fold core + lens:false are the pinned off state).
    core,
    lens: sys.de.foldFinal !== null,
    lensPost: (sys.de.foldFinal?.postInvM ?? null) !== null,
    balloon: balloonPack !== null,
    tiling,
    width:
      core === "fold" || core === "fold4"
        ? SURFACE_FOLD_BEAM_WIDTH
        : SURFACE_AFFINE_LADDER_WIDTH,
    workgroupSize: SURFACE_COMPUTE_WORKGROUP_SIZE,
    sharedFrontier: false,
    bnbStage2: false,
    ...(view4 ? { slabExt: false } : {}),
    ...(!("view4" in sys) && sys.de.condensation
      ? { condensation: surfaceCondensationKernelSpec(sys.de) }
      : {}),
    ...(sys.de.schedule ? { schedule: surfaceScheduleKernelSpec(sys.de) } : {}),
    ...(sys.de.chaos ? { chaos: surfaceChaosKernelSpec(sys.de) } : {}),
    stateBounds: surfaceChaosStateBounds(sys.de),
    rootHidden: surfaceHasRootOpacity(sys.de),
  });
  const { pipeline, compileMs } = await buildSurfacePipeline(
    device,
    pipelineLayout,
    code,
    "marchRays",
    "surface-de march-unproject",
  );
  const params = await createSurfaceBuffer(
    device,
    "surface-de unproj params",
    packSurfaceMarchParams(
      sys,
      {
        itemCount: 0,
        stepsThisPass: 1,
        marchSteps: SURFACE_MARCH_STEPS,
        pose,
        cutoff: 0,
        footprint: 0,
      },
      balloonPack,
      tiling,
    ).byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
  const mapsData = new Float32Array(
    "view4" in sys
      ? packSurfaceGpuMaps4(sys.de, {
          stateBounds: surfaceChaosStateBounds(sys.de),
        })
      : packSurfaceGpuMaps(sys.de, {
          stateBounds: surfaceChaosStateBounds(sys.de),
        }),
  );
  const maps = await createSurfaceBuffer(
    device,
    "surface-de unproj maps",
    mapsData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(maps, 0, mapsData);
  const active = await createSurfaceBuffer(
    device,
    "surface-de unproj active",
    rays * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  const states = await createSurfaceBuffer(
    device,
    "surface-de unproj states",
    rays * 16,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
  );
  const staging = await createSurfaceBuffer(
    device,
    "surface-de unproj staging",
    rays * 16,
    GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  );
  const shade = await createSurfaceBuffer(
    device,
    "surface-de unproj shade",
    SURFACE_GPU_SHADE_BYTES,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  try {
    // Only invProjView and the dither flag reach the march arm (module
    // doc); the shading fields are packed inert. dither OFF so the run is
    // deterministic against the emulator.
    device.queue.writeBuffer(
      shade,
      0,
      packSurfaceGpuShade({
        invProjView,
        lightDir: [0, 1, 0],
        ambient: 0,
        bgTop: [0, 0, 0],
        bgBottom: [0, 0, 0],
        colorSpeed: 0.5,
        tracePixelEps: SURFACE_PIXEL_EPS,
        colorSource: 0,
        shadowSteps: 0,
        aoTaps: 0,
        dither: false,
        // Inert in march mode (only invProjView and the dither flag
        // reach it), but required on the interface — this leg traces
        // the whole width x height raster, so offset is the origin.
        bgOffset: [0, 0],
        bgExtent: [width, height],
        // Also inert in march mode; linear (0) needs no real
        // center/scale.
        bgCenter: [0.5, 0.5],
        bgScale: [1, 1],
        bgShape: 0,
      }),
    );
    const bindGroup = device.createBindGroup({
      label: "surface-de march-unproject bind group",
      layout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: maps } },
        { binding: 2, resource: { buffer: active } },
        { binding: 3, resource: { buffer: states } },
        { binding: 4, resource: { buffer: shade } },
      ],
    });
    console.info(
      `[surface-bench] march-unproject: compiled in ${compileMs.toFixed(0)}ms, marching ${String(rays)} rays…`,
    );
    const outcome = await runSurfaceUnprojectMarch(
      device,
      pipeline,
      bindGroup,
      { params, states, active, staging },
      sys,
      pose,
      software,
      SURFACE_UNPROJ_CAP_MS,
      (text) => status(`march-unproject: ${text}`),
      balloonPack,
      tiling,
    );
    console.info(
      `[surface-bench] march-unproject: march done — ${String(outcome.passes)} passes, ` +
        `${outcome.gpuMs.toFixed(0)}ms gpu${outcome.truncated ? ", TRUNCATED" : ""}`,
    );

    const boundaryFlipRule =
      "excluded from failures: (a) boundaryFlips — status mismatch with " +
      "|tGpu − tCpu| <= max(2e-4·R, 2e-3·max(|tCpu|, 0.05·R)): same " +
      "trajectory, terminal event reclassified by f32/f64 noise; (b) " +
      "hitTCorridorMatches — both-hit rays over that t tolerance with a " +
      "strict CPU d < eps point inside the same legal march corridor " +
      "[tGpu-tol,tGpu+tol], excluded only up to min(7, floor(3% of " +
      "both-hit rays)); " +
      "(c) silhouetteFlips — one-side-HIT status mismatch whose CPU closest " +
      "approach lands within the hit-t tolerance of the hitting side's t AND " +
      "within 1.5x either side of d/eps == 1: same trajectory, same point, " +
      "acceptance decided by f32-vs-f64 rounding. " +
      "Diverged trajectories and off-surface endpoints still fail.";
    const row: SurfaceUnprojectRow = {
      system: balloonR === null ? sys.name : `${sys.name}+balloon@R${balloonR}`,
      width:
        core === "fold" || core === "fold4"
          ? SURFACE_FOLD_BEAM_WIDTH
          : SURFACE_AFFINE_LADDER_WIDTH,
      wg: SURFACE_COMPUTE_WORKGROUP_SIZE,
      rasterWidth: width,
      rasterHeight: height,
      rays,
      statusMismatches: 0,
      boundaryFlips: 0,
      silhouetteFlips: 0,
      boundaryFlipRule,
      maxAbsT: 0,
      hitTCorridorMatches: 0,
      hitTCorridorCap: 0,
      bothHits: 0,
      hitTFailures: 0,
      failures: 0,
      diagnostics: [],
      gpuHits: 0,
      cpuHits: 0,
      compileMs,
      gpuMs: outcome.gpuMs,
      passes: outcome.passes,
      truncated: outcome.truncated,
    };
    if (outcome.truncated) {
      // A truncated march verifies nothing — the caller fails the leg on
      // this flag; comparing partially-marched rays would only muddy it.
      return row;
    }

    activity.setState("cpu", "Surface march-unproject CPU emulator");
    const ro: Vec3 = [
      Math.fround(pose.ro[0]),
      Math.fround(pose.ro[1]),
      Math.fround(pose.ro[2]),
    ];
    const cpuStatus = new Int32Array(rays);
    const cpuT = new Float64Array(rays);
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
        const res = surfaceCpuMarchState(
          sys.de,
          ro,
          rd,
          pose.pixelEps,
          SURFACE_MARCH_STEPS,
          balloonCpu,
          view4,
        );
        const ray = py * width + px;
        cpuStatus[ray] = res.status;
        cpuT[ray] = res.t;
        if (tiling && balloonCpu && res.status === SURFACE_GPU_RAY_HIT) {
          const p = ro.map((v, i) => v + rd[i] * res.t) as Vec3;
          // Shade attribution uses the strict scalar/probe minimum with no
          // acceptance cutoff; paired stride never chooses the material.
          const hit = surfaceBalloonMarchDistance(
            sys.de,
            balloonCpu,
            p,
            0,
            view4,
          );
          const counts = (row.finiteBalloonHits ??= { source: 0, shell: 0 });
          counts[hit.shell ? "shell" : "source"]++;
        }
      }
      status(`march-unproject: cpu emulator row ${py + 1}/${height}…`);
      await new Promise<void>((resolve) => setTimeout(resolve));
    }

    const R = sys.de.boundingRadius;
    // Every mismatch past the boundary rule describes itself,
    // tagged with the verdict it received — the excluded ones too, so a run
    // can confirm the silhouette rule fired on the rays it was meant to and
    // not on others. Capped: a whole-feature divergence would otherwise
    // print thousands of lines to say one thing.
    const failureDiagnostics: string[] = [];
    const informationalDiagnostics: string[] = [];
    for (let ray = 0; ray < rays; ray++) {
      const gpuStatus = outcome.states[ray * 4 + 1];
      const gpuT = outcome.states[ray * 4];
      const gpuLastD = outcome.states[ray * 4 + 3];
      const cs = cpuStatus[ray];
      const ct = cpuT[ray];
      if (gpuStatus === SURFACE_GPU_RAY_HIT) row.gpuHits++;
      if (cs === SURFACE_GPU_RAY_HIT) row.cpuHits++;
      if (gpuStatus === SURFACE_GPU_RAY_HIT && cs === SURFACE_GPU_RAY_HIT) {
        row.bothHits++;
      }
      const tol = Math.max(2e-4 * R, 2e-3 * Math.max(Math.abs(ct), 0.05 * R));
      if (gpuStatus !== cs) {
        row.statusMismatches++;
        if (ct >= 0 && gpuT >= 0 && Math.abs(gpuT - ct) <= tol) {
          row.boundaryFlips++;
        } else {
          // boundaryFlips cannot catch a hit-vs-miss pair — it
          // compares terminal t, but a miss runs on to the sphere exit
          // while a hit stops at the surface, so that gap is always huge.
          // Ask instead whether the CPU march's own CLOSEST APPROACH (not
          // just its terminal event) lands at the hitting side's t: same
          // trajectory, same point, disagreeing only about which side of
          // d < eps that point fell on. Measured real-Iris examples on both
          // the fold and lens field classes land immediately around
          // d/eps=1 — silhouette flips, not estimator disagreement.
          const px = ray % width;
          const py = Math.floor(ray / width);
          const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
          const approach = surfaceCpuMarchApproach(
            sys.de,
            ro,
            rd,
            pose.pixelEps,
            SURFACE_MARCH_STEPS,
            balloonCpu,
            view4,
          );
          const hitT =
            gpuStatus === SURFACE_GPU_RAY_HIT
              ? gpuT
              : cs === SURFACE_GPU_RAY_HIT
                ? ct
                : -1;
          const silhouette =
            hitT >= 0 &&
            Math.abs(approach.tAtMin - hitT) <= tol &&
            approach.minRatio <= SURFACE_SILHOUETTE_RATIO_BAND &&
            approach.minRatio >= 1 / SURFACE_SILHOUETTE_RATIO_BAND;
          if (silhouette) row.silhouetteFlips++;
          const target = silhouette
            ? informationalDiagnostics
            : failureDiagnostics;
          if (target.length < SURFACE_MISMATCH_DIAG_CAP) {
            target.push(
              (silhouette ? "silhouette (excluded) " : "FAILS ") +
                describeSurfaceUnprojectMismatch(
                  sys.de,
                  ro,
                  rd,
                  pose.pixelEps,
                  approach,
                  {
                    ray,
                    px,
                    py,
                    gpuStatus,
                    gpuT,
                    gpuLastD,
                    cpuStatus: cs,
                    cpuT: ct,
                    tol,
                  },
                  balloonCpu,
                  view4,
                ),
            );
          }
        }
      } else if (gpuStatus === SURFACE_GPU_RAY_HIT) {
        const err = Math.abs(gpuT - ct);
        if (err > row.maxAbsT) row.maxAbsT = err;
        if (err > tol) {
          // Compare output geometry, not the first samples chosen by two
          // marchers: accept only when the strict CPU d < eps condition
          // occurs inside the existing legal t corridor.
          const px = ray % width;
          const py = Math.floor(ray / width);
          const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
          const corridor = surfaceCpuHitTCorridor(
            sys.de,
            ro,
            rd,
            pose.pixelEps,
            gpuT,
            tol,
            balloonCpu,
            view4,
          );
          if (corridor.hit) {
            row.hitTCorridorMatches++;
          } else {
            row.hitTFailures++;
          }
          const target = corridor.hit
            ? informationalDiagnostics
            : failureDiagnostics;
          if (target.length < SURFACE_MISMATCH_DIAG_CAP) {
            const approach = surfaceCpuMarchApproach(
              sys.de,
              ro,
              rd,
              pose.pixelEps,
              SURFACE_MARCH_STEPS,
              balloonCpu,
              view4,
            );
            target.push(
              (corridor.hit ? "corridor match " : "FAILS ") +
                describeSurfaceUnprojectMismatch(
                  sys.de,
                  ro,
                  rd,
                  pose.pixelEps,
                  approach,
                  {
                    ray,
                    px,
                    py,
                    gpuStatus,
                    gpuT,
                    gpuLastD,
                    cpuStatus: cs,
                    cpuT: ct,
                    tol,
                  },
                  balloonCpu,
                  view4,
                ) +
                ` corridor: minD/eps=${corridor.minRatio.toExponential(2)}` +
                `@t=${corridor.tAtMin.toExponential(4)}`,
            );
          }
        }
      }
    }
    row.hitTCorridorCap = Math.min(
      SURFACE_HIT_T_CORRIDOR_HARD_CAP,
      Math.floor(row.bothHits * SURFACE_HIT_T_CORRIDOR_CAP_FRACTION),
    );
    const corridorOverflow = Math.max(
      0,
      row.hitTCorridorMatches - row.hitTCorridorCap,
    );
    if (corridorOverflow > 0) {
      failureDiagnostics.unshift(
        `FAILS corridor matches ${String(row.hitTCorridorMatches)} exceed cap ${String(row.hitTCorridorCap)}`,
      );
    }
    row.failures =
      row.statusMismatches -
      row.boundaryFlips -
      row.silhouetteFlips +
      row.hitTFailures +
      corridorOverflow;
    row.diagnostics = [...failureDiagnostics, ...informationalDiagnostics];
    for (const diag of row.diagnostics) {
      console.info(`[surface-bench] march-unproject: mismatch — ${diag}`);
    }
    console.info(
      `[surface-bench] march-unproject: compared — statusMm=${String(row.statusMismatches)} ` +
        `boundary=${String(row.boundaryFlips)} silhouette=${String(row.silhouetteFlips)} ` +
        `corridor=${String(row.hitTCorridorMatches)}/${String(row.hitTCorridorCap)} ` +
        `hitTFail=${String(row.hitTFailures)} ` +
        `maxAbsT=${row.maxAbsT.toExponential(2)} fail=${String(row.failures)}`,
    );
    return row;
  } finally {
    params.destroy();
    maps.destroy();
    active.destroy();
    states.destroy();
    staging.destroy();
    shade.destroy();
  }
}
