/**
 * Surface's legs for tilings, and for the balloon and the swirl lens on top of them.
 */
import { invertBalloon } from "../../fractal/balloon";
import { pentatope } from "../../fractal/presets-flakes";
import { mulberry32 } from "../../fractal/rng";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  surfaceOriginVisibleRadius,
} from "../../fractal/surface-de-state";
import { buildSurfaceDE } from "../../fractal/surface-de-build";
import { buildSurfaceDE4 } from "../../fractal/surface-de-build-4d";
import { deHasFolds4 } from "../../fractal/surface-de-query-4d";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../fractal/surface-de-gpu-maps";
import { surfaceDeKernelWgsl } from "../../fractal/surface-de-gpu";
import type { SurfaceGpuPose } from "../../fractal/surface-de-gpu-options";
import { resolveTiling } from "../../fractal/tiling";
import type {
  ResolvedFiniteTiling,
  ResolvedTiling,
} from "../../fractal/tiling";
import type { Transform } from "../../fractal/types";
import type { Vec3 } from "../../fractal/vec";
import { normalizeRotorPair, rotorMatrix } from "../rotor4";
import { surfaceChaosStateBounds } from "./chaos";
import {
  compareSurface4Agreement,
  compareSurfaceAgreement,
  compareSurfaceFold4Agreement,
  surfaceEvalTol,
} from "./surface-compare";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  createSurfaceBuffer,
  destroySurface4EvalBuffers,
  destroySurfaceEvalBuffers,
  destroySurfaceForwardEvalBuffers,
  ensureSurface4EvalBuffers,
  ensureSurfaceEvalBuffers,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  surfaceForwardBindGroupLayout,
} from "./surface-device";
import type {
  SurfaceForwardSystemState,
  SurfaceMarchSystem,
} from "./surface-device";
import {
  SURFACE_UNPROJ_HEIGHT,
  SURFACE_UNPROJ_WIDTH,
  packSurfaceMarchParams,
  surfaceCpuBalloonFor,
  surfaceMarchCore,
} from "./surface-march-legs";
import {
  SURFACE_NO_SYMMETRY,
  surface4QueryStable,
  surface4ToleranceR,
} from "./surface-queries";
import {
  SURFACE_POSE_DIST_FACTOR,
  buildSurfacePose,
  surfaceBalloonMarchEstimate,
  surfaceBalloonMarchSample,
  surfaceMarchEstimate,
} from "./surface-rays";
import type { SurfaceAgreementRow, SurfaceKernelConfig } from "./surface-rows";

/** Same geometry, view, camera and normalized echo radius as
 * scripts/tiling-balloon.verify.mjs's Surface rows. In particular Pentatope
 * occupies A4's chamber, where the unrelated affine4 eval fixture at its
 * identity slice was empty under F4. The older B3/F4 scalar/stride ABI rows
 * retain the harder groups and all four inverse-descent cores. */
export function surfaceFiniteBalloonFrameFixtures(): {
  sys: SurfaceMarchSystem;
  tiling: ResolvedFiniteTiling;
  balloonR: number;
  pose: SurfaceGpuPose;
}[] {
  const transforms3: Transform[] = (
    [
      [0.5, 0.5, 0.5],
      [-0.5, 0.5, -0.5],
      [0.5, -0.5, -0.5],
      [-0.5, -0.5, 0.5],
    ] as Vec3[]
  ).map((position, id) => ({
    id,
    position,
    rotation: [0, 0, 0],
    // The classic just-touching scale, load-bearing for the balloon legs:
    // 0.8 makes the four maps overlap into a solid interior whose refined
    // descent dips slightly negative, so every balloon shell term wins at
    // the march's first step — 5184/5184 shell hits, source=0, and the
    // unproj leg's anti-vacuity gate fails on both counts.
    scale: [0.5, 0.5, 0.5],
  }));
  const transforms4 = pentatope();
  const pair = normalizeRotorPair(
    [0.9847, 0.1741, 0, 0],
    [0.9847, -0.1741, 0, 0],
  )!;
  const systems: SurfaceMarchSystem[] = [
    {
      name: "finiteA3Tetra",
      core: "affine",
      de: buildSurfaceDE(transforms3, null, SURFACE_NO_SYMMETRY),
      transforms: transforms3,
      queries: [],
      cpu: [],
    },
    {
      name: "finiteA4Pentatope",
      de: buildSurfaceDE4(transforms4, null, SURFACE_NO_SYMMETRY),
      transforms: transforms4,
      view4: { rotor: rotorMatrix(pair), w0: 0, sliceHalfW: 0 },
      queries: [],
      cpu: [],
      stable: [],
    },
  ];
  return systems.map((sys) => ({
    sys,
    tiling: resolveTiling({ group: "view4" in sys ? "a4" : "a3" })!,
    balloonR: 0.5,
    pose: buildSurfacePose(
      sys.de,
      SURFACE_UNPROJ_WIDTH,
      SURFACE_UNPROJ_HEIGHT,
      SURFACE_POSE_DIST_FACTOR,
      { radius: "view4" in sys ? 3.2 : 4.7, theta: 0.71, phi: 1.1, fov: 50 },
    ),
  }));
}

/** The appended swirl union rows reuse the ordinary eval layout, query mix,
 * oracle continuity rule and comparator. Only the bound wrapper changes. */
export async function runSurfaceSwirlBalloonEvalLeg(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  sys: SurfaceMarchSystem,
  wg: number,
  rMult: number,
  evalStride = false,
): Promise<SurfaceAgreementRow> {
  const core = surfaceMarchCore(sys);
  const cfg: SurfaceKernelConfig = {
    core,
    variant: "private",
    stage2: false,
    wg,
    width:
      core === "fold" || core === "fold4"
        ? SURFACE_FOLD_BEAM_WIDTH
        : SURFACE_AFFINE_LADDER_WIDTH,
  };
  const code = surfaceDeKernelWgsl({
    mode: "eval",
    evalStride,
    core,
    lens: true,
    lensPost: true,
    balloon: true,
    width: cfg.width,
    workgroupSize: wg,
    sharedFrontier: false,
    bnbStage2: false,
    ...("view4" in sys ? { slabExt: false } : {}),
  });
  const { pipeline } = await buildSurfacePipeline(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    code,
    "evalQueries",
    `swirl balloon eval ${sys.name}`,
  );
  const balloon = surfaceCpuBalloonFor(sys, rMult);
  // Interleave base and inverted queries: both union terms must become
  // strict winners even when the rest echo sits outside the framed ball.
  const queries = sys.queries.map((point, index) =>
    index % 2 === 0
      ? point
      : (invertBalloon(balloon.b, point).map(Math.fround) as Vec3),
  );
  const querySys = { ...sys, queries, buffers: undefined };
  const bufs =
    "view4" in querySys
      ? await ensureSurface4EvalBuffers(device, layout, querySys)
      : await ensureSurfaceEvalBuffers(device, layout, querySys);
  const paramsData = packSurfaceMarchParams(
    sys,
    { itemCount: queries.length, cutoff: 0, footprint: 0 },
    { ...balloon.b, far: balloon.far },
  );
  const params = await createSurfaceBuffer(
    device,
    `swirl balloon params ${sys.name}`,
    paramsData.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  try {
    device.queue.writeBuffer(params, 0, paramsData);
    const bindGroup = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: bufs.maps } },
        { binding: 2, resource: { buffer: bufs.input } },
        { binding: 3, resource: { buffer: bufs.output } },
      ],
    });
    const gpu = await runSurfaceEvalDispatch(
      device,
      pipeline,
      {
        queries,
        buffers: { output: bufs.output, staging: bufs.staging, bindGroup },
      },
      wg,
    );
    const view4 = "view4" in sys ? sys.view4 : null;
    const estimateAt = (q: Vec3): number =>
      evalStride
        ? surfaceBalloonMarchSample(sys.de, balloon, q, 0, view4).stride
        : surfaceBalloonMarchEstimate(sys.de, balloon, q, 0, view4);
    const cpu = queries.map(estimateAt);
    const shellQueries = cpu.filter(
      (value, index) =>
        value < surfaceMarchEstimate(sys.de, queries[index], 0, view4),
    ).length;
    const name = `${evalStride ? "stride:" : ""}balloon(${sys.name})@R${String(rMult)}`;
    if ("view4" in sys) {
      const R = surface4ToleranceR(sys.de);
      const stable = cpu.map((value, i) =>
        surface4QueryStable(
          sys.de,
          sys.view4,
          queries[i],
          value,
          surfaceEvalTol(value, R),
          !deHasFolds4(sys.de),
          estimateAt,
        ),
      );
      const compare =
        core === "fold4"
          ? compareSurfaceFold4Agreement
          : compareSurface4Agreement;
      return {
        ...compare({ ...sys, name, queries, cpu, stable }, cfg, gpu),
        shellQueries,
      };
    }
    return {
      ...compareSurfaceAgreement({ ...sys, name, queries, cpu }, cfg, gpu),
      shellQueries,
    };
  } finally {
    params.destroy();
    if ("view4" in querySys) destroySurface4EvalBuffers(querySys);
    else destroySurfaceEvalBuffers(querySys);
  }
}

/** One tiling ABI/agreement scenario. It is deliberately compact, but
 * compares against `tiling-de.ts` after a REAL WebGPU implementation has
 * compiled, bound, and dispatched the tiled Params shape. In particular, it
 * catches a fold/narrowing term composed at the wrong point and a host buffer
 * sized for the live fields alone instead of WGSL's 16-byte-rounded struct. */
export interface SurfaceTilingAbiSpec {
  balloon?: boolean;
  lens?: boolean;
  lensPost?: boolean;
  evalStride?: boolean;
  name: string;
  core: SurfaceKernelConfig["core"];
  tiling: ResolvedTiling;
  params: ArrayBuffer;
  maps: Float32Array;
  queries: Vec3[];
  cpu: number[];
  toleranceRadius: number;
}

/** Compact composed-field queries with explicit missing-feature controls.
 * Both Balloon terms must win, and removing tiling or Balloon must change
 * the answer well beyond the standing eval tolerance. Stable off-boundary
 * queries keep this ABI leg separate from the broad frontier ensembles. */
export function surfaceFiniteBalloonAbiSpec(
  sys: SurfaceMarchSystem,
  tiling: ResolvedFiniteTiling,
  evalStride = false,
): SurfaceTilingAbiSpec {
  const balloon = surfaceCpuBalloonFor(sys, 0.9, tiling);
  const view4 = "view4" in sys ? sys.view4 : null;
  const radius = surfaceOriginVisibleRadius(sys.de);
  const toleranceRadius =
    "view4" in sys ? surface4ToleranceR(sys.de) : sys.de.boundingRadius;
  const scalar = (q: Vec3) =>
    surfaceBalloonMarchEstimate(sys.de, balloon, q, 0, view4);
  const estimate = (q: Vec3) =>
    evalStride
      ? surfaceBalloonMarchSample(sys.de, balloon, q, 0, view4).stride
      : scalar(q);
  const queries: Vec3[] = [];
  const cpu: number[] = [];
  const counts = [0, 0];
  let withoutTilingMargin = 0;
  let withoutBalloonMargin = 0;
  const rng = mulberry32(0xb41100 + (view4 ? 4 : 3));
  for (let attempt = 0; attempt < 2048 && queries.length < 8; attempt++) {
    const q = [0, 1, 2].map(() =>
      Math.fround((2 * rng() - 1) * radius * (attempt % 2 ? 2.5 : 0.7)),
    ) as Vec3;
    const value = estimate(q);
    const tolerance = surfaceEvalTol(value, toleranceRadius);
    const plain = surfaceMarchEstimate(sys.de, q, 0, view4, tiling);
    const shell = scalar(q) < plain ? 1 : 0;
    if (counts[shell] >= 4 || !Number.isFinite(value)) continue;
    let stable = true;
    for (let axis = 0; axis < 3 && stable; axis++) {
      for (const sign of [-1, 1]) {
        const nearby = [...q] as Vec3;
        nearby[axis] += sign * radius * 1e-5;
        if (Math.abs(estimate(nearby) - value) > tolerance * 0.25)
          stable = false;
      }
    }
    if (!stable) continue;
    const noTiling = surfaceBalloonMarchEstimate(
      sys.de,
      { b: balloon.b, far: balloon.far },
      q,
      0,
      view4,
    );
    withoutTilingMargin = Math.max(
      withoutTilingMargin,
      Math.abs(noTiling - scalar(q)) / tolerance,
    );
    withoutBalloonMargin = Math.max(
      withoutBalloonMargin,
      Math.abs(plain - scalar(q)) / tolerance,
    );
    counts[shell]++;
    queries.push(q);
    cpu.push(value);
  }
  if (
    queries.length !== 8 ||
    Math.min(withoutTilingMargin, withoutBalloonMargin) < 8
  ) {
    throw new Error(
      `finite Balloon fixture ${sys.name}: requires 4+4 strict/source winners and both missing-feature controls beyond 8 eval tolerances; got ${counts.join("+")} and ${withoutTilingMargin.toFixed(2)}/${withoutBalloonMargin.toFixed(2)}`,
    );
  }
  return {
    name: `${evalStride ? "stride-" : ""}balloon-${sys.name}-${tiling.group}`,
    core: surfaceMarchCore(sys),
    tiling,
    balloon: true,
    lens: sys.de.foldFinal !== null,
    lensPost: (sys.de.foldFinal?.postInvM ?? null) !== null,
    evalStride,
    params: packSurfaceMarchParams(
      sys,
      { itemCount: queries.length },
      { ...balloon.b, far: balloon.far },
      tiling,
    ),
    maps: new Float32Array(
      "view4" in sys
        ? packSurfaceGpuMaps4(sys.de, {
            stateBounds: surfaceChaosStateBounds(sys.de),
          })
        : packSurfaceGpuMaps(sys.de, {
            stateBounds: surfaceChaosStateBounds(sys.de),
          }),
    ),
    queries,
    cpu,
    toleranceRadius,
  };
}

export async function runSurfaceTilingAbiLeg(
  device: GPUDevice,
  specs: readonly SurfaceTilingAbiSpec[],
  wg: number,
  status: (text: string) => void,
): Promise<void> {
  const layout = surfaceForwardBindGroupLayout(device);
  const pipelineLayout = device.createPipelineLayout({
    label: "surface-de tiling ABI pipeline layout",
    bindGroupLayouts: [layout],
  });
  for (const spec of specs) {
    status(`tiling ABI: compiling ${spec.name}…`);
    const { pipeline } = await buildSurfacePipeline(
      device,
      pipelineLayout,
      surfaceDeKernelWgsl({
        mode: "eval",
        core: spec.core,
        width: SURFACE_FOLD_BEAM_WIDTH,
        workgroupSize: wg,
        sharedFrontier: false,
        bnbStage2: false,
        tiling: spec.tiling,
        balloon: spec.balloon,
        lens: spec.lens,
        lensPost: spec.lensPost,
        evalStride: spec.evalStride,
      }),
      "evalQueries",
      `surface-de tiling ABI ${spec.name}`,
    );
    const state: SurfaceForwardSystemState<null> = {
      name: `tiling ABI ${spec.name}`,
      de: null,
      queries: spec.queries,
      cpu64: spec.cpu,
      cpu32: spec.cpu,
      stable: spec.cpu.map(() => true),
      stabilityExcluded: 0,
      boundaryExcluded: 0,
    };
    try {
      await ensureSurfaceForwardEvalBuffers(
        device,
        layout,
        state,
        spec.params,
        spec.maps,
      );
      const output = await runSurfaceEvalDispatch(device, pipeline, state, wg);
      for (let i = 0; i < spec.cpu.length; i++) {
        const gpu = output[i];
        const cpu = spec.cpu[i];
        const tolerance = surfaceEvalTol(cpu, spec.toleranceRadius);
        if (!Number.isFinite(gpu) || Math.abs(gpu - cpu) > tolerance) {
          throw new Error(
            `tiling ABI ${spec.name} q${String(i)}: ` +
              `gpu=${String(gpu)} cpu=${String(cpu)} tol=${String(tolerance)}`,
          );
        }
      }
    } finally {
      destroySurfaceForwardEvalBuffers(state);
    }
  }
}
