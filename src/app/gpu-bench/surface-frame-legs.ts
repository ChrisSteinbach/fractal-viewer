/**
 * Whole pictures by the shipped renderer, each held to a coarse march on the CPU.
 */
import { symmetryRotation4 } from "../../shape/affine4";
import { balloonBall, balloonBall4 } from "../../bounds/balloon-ball";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  estimateEscapeDistance,
} from "../../distance/escape-de";
import {
  LATTICE_PRESENTATION_RADIUS_MULT,
  intersectLatticePresentation3,
  intersectLatticePresentation4,
  latticeCameraCarrierRadius3,
  latticeCameraCarrierRadius4,
} from "../../shape/lattice-march";
import type { LatticePresentation } from "../../shape/lattice-march";
import { deHasFolds } from "../../distance/surface-de-query";
import type { SurfaceDE } from "../../bounds/surface-de-state";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_PLANE,
} from "../../distance/surface-de-gpu-layout";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { SurfaceGpuGroundPlane } from "../../distance/surface-de-gpu-pack";
import type { SurfaceGpuPose } from "../../distance/surface-de-gpu-options";
import { surfaceSwirlAcceptanceScale } from "../../shape/swirl-lens";
import type {
  ResolvedFiniteTiling,
  ResolvedLatticeTiling,
} from "../../shape/tiling";
import {
  estimateDistance4RefinedTiled,
  estimateDistance4Tiled,
  estimateDistanceRefinedTiled,
  estimateDistanceTiled,
  estimateEscapeDistance4Tiled,
  estimateEscapeDistanceTiled,
} from "../../distance/tiling-de";
import type { Transform } from "../../shape/types";
import type { Vec3, Vec4 } from "../../shape/vec";
import { SurfaceComputeRenderer } from "../../surface/surface-compute";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../../surface/surface-compute-types";
import type { SurfaceComputeTarget } from "../../surface/surface-compute-target";
import {
  ifsShadeSlots,
  surfaceSlotColors,
  surfaceSlotMaterials,
  surfaceTrapIndices,
} from "../../distance/surface-slots";
import type { ActivityBadge } from "./page";
import {
  drawSurfaceComputeFrame,
  surfaceFrameCanvas,
  surfaceLabeledCanvas,
} from "./surface-canvases";
import type { SurfaceSectionDom } from "./surface-canvases";
import type {
  Surface4SystemState,
  SurfaceEscape4SystemState,
  SurfaceEscapeSystemState,
  SurfaceFrameSystem,
  SurfaceSystemState,
} from "./surface-device";
import {
  SURFACE_UNPROJ_HEIGHT,
  SURFACE_UNPROJ_WIDTH,
  surfaceCpuBalloonFor,
} from "./surface-march-legs";
import { estimateSurface4Composed } from "./surface-queries";
import {
  SURFACE_FRAME_AO_TAPS,
  SURFACE_FRAME_SHADOW_STEPS,
  SURFACE_MARCH_STEPS,
  SURFACE_PIXEL_EPS,
  SURFACE_POSE_DIST_FACTOR,
  SURFACE_POSE_FOV_DEG,
  buildSurfacePose,
  surfaceCameraDepth,
  surfaceCpuMarchState,
  surfaceInvProjView,
  surfaceNormalize,
  surfaceSanityPixels,
  surfaceUnprojectRay,
} from "./surface-rays";
import type {
  SurfaceComputeFrameRow,
  SurfacePlaneFrameRow,
} from "./surface-rows";

/** Hit-rate gap beyond which a timing config's sanity reads "suspect". */
export const SURFACE_SANITY_HIT_RATE_TOL = 0.15;

/** Leg B raster/budget: full-tier knobs at 256x144 on a real
 * adapter; the SwiftShader CI path shrinks the raster and stretches the
 * budget (truncation is accepted there — software timing is not the
 * point, the exercised host loop is). */
const SURFACE_FRAME_WIDTH = 256;

const SURFACE_FRAME_HEIGHT = 144;

const SURFACE_FRAME_WIDTH_SW = 96;

const SURFACE_FRAME_HEIGHT_SW = 54;

export const SURFACE_FRAME_BUDGET_MS = 120_000;

export const SURFACE_FRAME_BUDGET_SW_MS = 300_000;

/** scene.ts's `GROUND_PLANE_*` floor geometry, duplicated like
 * this file's other cross-module mirrors ({@link SURFACE_NO_SYMMETRY},
 * {@link SURFACE_MARCH_STEPS}) — they are module-private there, and the
 * plane frame leg's whole point is to feed the kernel the numbers the APP
 * feeds it. Applied to the session ball exactly as `surfaceGroundPlaneSpec`
 * applies them: floor at `center.y − radius·DROP`, radial fade band in
 * multiples of the radius from the ball's xz center. */
const SURFACE_PLANE_DROP = 1.02;

const SURFACE_PLANE_FADE_START = 4;

const SURFACE_PLANE_FADE_END = 10;

const SURFACE_PLANE_ALBEDO: Vec3 = [0.62, 0.62, 0.62];

/**
 * Leg B driver: one end-to-end IFS frame through the
 * PRODUCTION `SurfaceComputeRenderer` — its own device, its own march/shade
 * pipelines, the app's host loop — at full-tier knobs, presented onto the
 * section's canvas (progressively, like the app's settle presents). Colors
 * and trap indices come from `surface-slots.ts`'s `surfaceSlotColors`/
 * `surfaceTrapIndices` — the same helpers `main.ts` calls — so slot keying
 * (a map's "By Transform" color; its authored `colorIndex`, else the even
 * spread) matches the app exactly. Throws on renderer-creation failure or a
 * null frame — the caller fails the section. `cpuSanity` strengthens the
 * forward/4D frame legs' strided hit-rate precedent to a same-pixel hit-mask
 * oracle; the mesh leg enables it so binding 11 is checked against the CPU
 * Surface marcher rather than merely compiled and pictured.
 */
export async function runSurfaceComputeFrameLeg(
  sys:
    | SurfaceFrameSystem
    | Pick<Surface4SystemState, "name" | "de" | "transforms" | "view4">,
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
  options: {
    canvasLabel?: string;
    cpuSanity?: boolean;
    label?: string;
    smallRaster?: boolean;
    cheapShade?: boolean;
    deterministic?: boolean;
    balloonR?: number;
    tiling?: ResolvedFiniteTiling;
    pose?: SurfaceGpuPose;
    pattern?: boolean;
  } = {},
): Promise<SurfaceComputeFrameRow> {
  const width = options.smallRaster
    ? SURFACE_UNPROJ_WIDTH
    : software
      ? SURFACE_FRAME_WIDTH_SW
      : SURFACE_FRAME_WIDTH;
  const height = options.smallRaster
    ? SURFACE_UNPROJ_HEIGHT
    : software
      ? SURFACE_FRAME_HEIGHT_SW
      : SURFACE_FRAME_HEIGHT;
  const budgetMs = software
    ? SURFACE_FRAME_BUDGET_SW_MS
    : SURFACE_FRAME_BUDGET_MS;
  const view4 = "view4" in sys ? sys.view4 : null;
  const balloonCpu =
    options.balloonR === undefined
      ? null
      : surfaceCpuBalloonFor(sys, options.balloonR, options.tiling);
  const balloonPack = balloonCpu
    ? { ...balloonCpu.b, far: balloonCpu.far }
    : undefined;
  const materials = options.pattern
    ? surfaceSlotMaterials(
        sys.transforms.map((transform) => ({
          ...transform,
          surfacePattern: { kind: "wood", axis: "z", scale: 6, strength: 0.8 },
        })),
        ifsShadeSlots(sys.de),
        sys.de.patternCalibration,
      )
    : null;
  const pose = options.pose ?? buildSurfacePose(sys.de, width, height);
  const invProjView = surfaceInvProjView(sys.de, pose);
  const colors = surfaceSlotColors(sys.transforms, ifsShadeSlots(sys.de));
  const trapIndices = surfaceTrapIndices(sys.transforms, ifsShadeSlots(sys.de));

  const label = options.label ?? "compute frame";
  activity.setState("gpu", `Surface ${label} (app path)`);
  status(`${label}: creating SurfaceComputeRenderer…`);
  const renderer = await SurfaceComputeRenderer.create(
    "view4" in sys
      ? {
          kind: "ifs4",
          de: sys.de,
          ...(balloonPack ? { balloon: true } : {}),
          ...(options.tiling ? { tiling: options.tiling } : {}),
        }
      : {
          kind: "ifs",
          de: sys.de,
          ...(balloonPack ? { balloon: true } : {}),
          ...(options.tiling ? { tiling: options.tiling } : {}),
        },
    colors,
    trapIndices,
    materials ? { materials } : {},
  );
  try {
    const canvas = options.canvasLabel
      ? surfaceLabeledCanvas(
          dom,
          options.canvasLabel,
          `SurfaceComputeRenderer ${label} — ${sys.name}`,
          width,
          height,
        )
      : surfaceFrameCanvas(dom, width, height);
    const spec: SurfaceComputeFrameSpec = {
      width,
      height,
      invProjView,
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(
        pose,
        "view4" in sys
          ? balloonBall4(sys.de).center
          : balloonBall(sys.de).center,
      ),
      // The harness's fixed acceptance slope (tier-pinned acceptance
      // semantics) — the same eps leg A marched with; trace slope from
      // this raster's own height, scene.ts's convention.
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      maxDepth: sys.de.maxDepth,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: options.cheapShade ? 0 : SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: options.cheapShade ? 0 : SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // Harness convention: black backdrop, like the eval legs' own
      // packSurfaceGpuShade calls — the compute-frame legs compare HIT
      // RATES against the CPU sanity march, never miss-pixel colors.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 0,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: options.cheapShade || options.deterministic ? false : true,
      ...(view4 ? { view4 } : {}),
      ...(balloonPack
        ? {
            balloon: balloonPack,
            balloonTint: [0.2, 0.5, 0.9] as Vec3,
            balloonTintStrength: 0.65,
          }
        : {}),
      ...(materials ? { materials } : {}),
      ...(options.tiling && balloonPack
        ? {
            // A visible independent echo palette makes the balloon-only binding
            // and strict shell gate execute in the production shade pipeline.
            balloonLut: Uint8Array.from({ length: 256 * 4 }, (_, i) => {
              const channel = i % 4;
              const step = Math.floor(i / 4);
              return channel === 0
                ? step
                : channel === 1
                  ? 255 - step
                  : channel === 2
                    ? 160
                    : 255;
            }),
            balloonLutVersion: 1,
          }
        : {}),
    };
    status(`${label}: rendering ${width}x${height}…`);
    console.info(
      `[surface-bench] ${label}: rendering ${String(width)}x${String(height)} (budget ${String(budgetMs)}ms)…`,
    );
    const frame = await renderer.renderFrame(spec, {
      budgetMs,
      onProgress: (pixels) => {
        drawSurfaceComputeFrame(canvas, pixels, width, height);
      },
    });
    if (!frame) {
      throw new Error(
        "renderFrame resolved null — the app path produced no frame",
      );
    }
    drawSurfaceComputeFrame(canvas, frame.pixels, width, height);
    let sanityGpuHitRate: number | undefined;
    let sanityCpuHitRate: number | undefined;
    let sanitySamples: number | undefined;
    let sanityHitMismatches: number | undefined;
    let sanityMismatchRate: number | undefined;
    if (options.cpuSanity) {
      let cpuHits = 0;
      let gpuHits = 0;
      let mismatches = 0;
      const sampled = surfaceSanityPixels(width, height);
      const ro: Vec3 = [
        Math.fround(pose.ro[0]),
        Math.fround(pose.ro[1]),
        Math.fround(pose.ro[2]),
      ];
      for (let i = 0; i < sampled.length; i++) {
        const ray = sampled[i];
        const px = ray % width;
        const py = Math.floor(ray / width);
        const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
        const result = surfaceCpuMarchState(
          sys.de,
          ro,
          rd,
          SURFACE_PIXEL_EPS,
          SURFACE_MARCH_STEPS,
          balloonCpu,
          view4,
        );
        const cpuHit = result.status === SURFACE_GPU_RAY_HIT;
        const gpuHit = frame.layers[ray * 4] !== 0;
        if (cpuHit) cpuHits++;
        if (gpuHit) gpuHits++;
        if (gpuHit !== cpuHit) mismatches++;
        if ((i & 31) === 31) {
          status(`${label}: CPU sanity ${i + 1}/${sampled.length}…`);
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      sanitySamples = sampled.length;
      sanityHitMismatches = mismatches;
      sanityGpuHitRate = gpuHits / Math.max(1, sampled.length);
      sanityCpuHitRate = cpuHits / Math.max(1, sampled.length);
      sanityMismatchRate = mismatches / Math.max(1, sampled.length);
    }
    console.info(
      `[surface-bench] ${label}: done — ${String(frame.passes)} passes, ` +
        `${frame.wallMs.toFixed(0)}ms wall, hit=${String(frame.counts.hit)}` +
        (sanityGpuHitRate !== undefined && sanityCpuHitRate !== undefined
          ? ` (gpu rate ${sanityGpuHitRate.toFixed(3)} vs cpu sanity ${sanityCpuHitRate.toFixed(3)}, ` +
            `sample mismatches=${String(sanityHitMismatches)}/${String(sanitySamples)})`
          : "") +
        `${frame.truncated ? ", TRUNCATED" : ""}`,
    );
    return {
      width: frame.width,
      height: frame.height,
      adapterLabel: renderer.adapterLabel,
      software: renderer.software,
      wallMs: frame.wallMs,
      gpuMs: frame.gpuMs,
      passes: frame.passes,
      truncated: frame.truncated,
      counts: frame.counts,
      ...(sanityGpuHitRate !== undefined ? { sanityGpuHitRate } : {}),
      ...(sanityCpuHitRate !== undefined ? { sanityCpuHitRate } : {}),
      ...(sanitySamples !== undefined ? { sanitySamples } : {}),
      ...(sanityHitMismatches !== undefined ? { sanityHitMismatches } : {}),
      ...(sanityMismatchRate !== undefined ? { sanityMismatchRate } : {}),
    };
  } finally {
    renderer.destroy();
  }
}

/**
 * Leg B's escape twin: one end-to-end frame through the
 * PRODUCTION renderer with a `{ kind: "escape" }` target — the app path
 * for `analyzeEscapeSystem` sessions (forward-orbit core, no maps buffer,
 * one shade slot). Geometry sanity is a strided CPU march compared as HIT
 * RATES (the timing legs' `SURFACE_SANITY_HIT_RATE_TOL` idiom), NOT the
 * per-pixel status-exclusion tiers — deliberate: the march entry
 * text is shared across cores (test-pinned) and the escape DE is
 * eval-pinned over 700 stability-gated queries per system, so a rate band
 * absorbs the boundary flips a chaotic forward orbit produces without
 * duplicating that machinery for a second DE type.
 */
export async function runSurfaceComputeFrameEscapeLeg(
  sys: SurfaceEscapeSystemState,
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
  // The canvas label, so the cross-family arm gets its own
  // picture instead of painting over the fold one (surfaceLabeledCanvas
  // reuses by label, and only captions on creation).
  canvasLabel = "frame-escape",
): Promise<SurfaceComputeFrameRow> {
  const width = software ? SURFACE_FRAME_WIDTH_SW : SURFACE_FRAME_WIDTH;
  const height = software ? SURFACE_FRAME_HEIGHT_SW : SURFACE_FRAME_HEIGHT;
  const budgetMs = software
    ? SURFACE_FRAME_BUDGET_SW_MS
    : SURFACE_FRAME_BUDGET_MS;
  const R = sys.de.boundingRadius;
  // The bailout ball is the escape session's whole visible world — the
  // same pose/unproject math as leg B, framed on R.
  const pose = buildSurfacePose({ visibleBoundingRadius: R }, width, height);
  const invProjView = surfaceInvProjView({ boundingRadius: R }, pose);

  activity.setState("gpu", "Surface compute frame (escape app path)");
  status("compute frame escape: creating SurfaceComputeRenderer…");
  const renderer = await SurfaceComputeRenderer.create(
    { kind: "escape", de: sys.de },
    [[0.8, 0.5, 0.2]],
    [0],
  );
  try {
    const canvas = surfaceLabeledCanvas(
      dom,
      canvasLabel,
      `compute frame escape — ${sys.name}`,
      width,
      height,
    );
    const spec: SurfaceComputeFrameSpec = {
      width,
      height,
      invProjView,
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(pose),
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      // The orbit's iteration budget — surface-scene-compute.ts's
      // enterSurfaceComputeEscapeSession sets the same full depth.
      maxDepth: ESCAPE_TIME_ITERATIONS,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // Harness convention: black backdrop, like the eval legs' own
      // packSurfaceGpuShade calls — the compute-frame legs compare HIT
      // RATES against the CPU sanity march, never miss-pixel colors.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 0,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: true,
    };
    status(`compute frame escape: rendering ${width}x${height}…`);
    console.info(
      `[surface-bench] compute frame escape: rendering ${String(width)}x${String(height)} (budget ${String(budgetMs)}ms)…`,
    );
    const frame = await renderer.renderFrame(spec, {
      budgetMs,
      onProgress: (pixels) => {
        drawSurfaceComputeFrame(canvas, pixels, width, height);
      },
    });
    if (!frame) {
      throw new Error(
        "renderFrame resolved null — the escape app path produced no frame",
      );
    }
    drawSurfaceComputeFrame(canvas, frame.pixels, width, height);
    // Strided CPU sanity march: the kernel's own unproject rays
    // (surfaceUnprojectRay over the identical f32 matrix), the escape
    // marcher's exact quantities — 1.02R gate, eps = max(acceptEps·t,
    // R·hitFloor), t += d·ESCAPE_STEP_SCALE — over every 8th pixel.
    let cpuHits = 0;
    const sampled = surfaceSanityPixels(width, height);
    for (const ray of sampled) {
      const px = ray % width;
      const py = Math.floor(ray / width);
      const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
      const ro = pose.ro;
      const radius = R * 1.02;
      const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
      const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - radius * radius;
      const disc = b * b - c;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const tFar = -b + sq;
      if (tFar <= 0) continue;
      let t = Math.max(-b - sq, 0);
      for (let i = 0; i < SURFACE_MARCH_STEPS && t <= tFar; i++) {
        const eps = Math.max(SURFACE_PIXEL_EPS * t, R * SURFACE_GPU_HIT_FLOOR);
        const d = estimateEscapeDistance(sys.de, [
          ro[0] + rd[0] * t,
          ro[1] + rd[1] * t,
          ro[2] + rd[2] * t,
        ]);
        if (d < eps) {
          cpuHits++;
          break;
        }
        t += d * ESCAPE_STEP_SCALE;
      }
    }
    const sanityGpuHitRate = frame.counts.hit / (width * height);
    const sanityCpuHitRate = cpuHits / Math.max(1, sampled.length);
    console.info(
      `[surface-bench] compute frame escape: done — ${String(frame.passes)} passes, ` +
        `${frame.wallMs.toFixed(0)}ms wall, hit=${String(frame.counts.hit)} ` +
        `(gpu rate ${sanityGpuHitRate.toFixed(3)} vs cpu sanity ${sanityCpuHitRate.toFixed(3)})` +
        `${frame.truncated ? ", TRUNCATED" : ""}`,
    );
    return {
      width: frame.width,
      height: frame.height,
      wallMs: frame.wallMs,
      gpuMs: frame.gpuMs,
      passes: frame.passes,
      truncated: frame.truncated,
      counts: frame.counts,
      sanityGpuHitRate,
      sanityCpuHitRate,
    };
  } finally {
    renderer.destroy();
  }
}

/**
 * The march kernel's own `groundPlaneStatus`, mirrored term for
 * term — the analytic geometry that turns a sphere-gate/sphere-exit MISS
 * into {@link SURFACE_GPU_RAY_PLANE}. From the WGSL `surfaceDeKernelWgsl`
 * emits under `groundPlane: true`, verbatim:
 *
 * ```wgsl
 * if (ro.y <= params.groundY || rd.y >= -1.0e-6) { return MISS; }
 * let tp = (params.groundY - ro.y) / rd.y;
 * let rel = (ro + rd * tp).xz - params.groundBallC.xz;
 * if (dot(rel, rel) >= params.groundFadeEnd * params.groundFadeEnd) {
 *   return MISS;
 * }
 * return PLANE;
 * ```
 *
 * One-sided (from below the floor everything is background), downward rays
 * only, and bounded by fadeEnd — past the band the shade returns pure
 * background anyway, so those rays keep the cheap one-write MISS path.
 *
 * The CALLER applies it to a MISS and to nothing else: the kernel splices
 * this call in at exactly three sites (`disc < 0`, `tFar <= 0`, and the step
 * loop's `t > tFar` sphere exit), while the step-BUDGET exit writes
 * EXHAUSTED literally — so an exhausted ray never planes, however far below
 * the horizon it points.
 */
function surfaceGroundPlaneStatus(
  ro: Vec3,
  rd: Vec3,
  gp: { y: number; fadeEnd: number; ballCenter: Vec3 },
): number {
  if (ro[1] <= gp.y || rd[1] >= -1.0e-6) return SURFACE_GPU_RAY_MISS;
  const tp = (gp.y - ro[1]) / rd[1];
  const relX = ro[0] + rd[0] * tp - gp.ballCenter[0];
  const relZ = ro[2] + rd[2] * tp - gp.ballCenter[2];
  if (relX * relX + relZ * relZ >= gp.fadeEnd * gp.fadeEnd) {
    return SURFACE_GPU_RAY_MISS;
  }
  return SURFACE_GPU_RAY_PLANE;
}

/**
 * Leg B's GROUND-PLANE twin — one end-to-end frame through the
 * PRODUCTION `SurfaceComputeRenderer` with `{ kind: "ifs", groundPlane:
 * true }`, which is the only place in this bench where a ground-plane
 * kernel is compiled, packed, marched AND shaded. Everything else about
 * the plane is pinned by source/packer unit tests and in-browser
 * verification; what those cannot reach is the composition — the appended
 * 336-byte params block arriving at the offset the generated struct reads,
 * the fifth ray status surviving the host's terminal-ray compaction, and
 * the shade batches pricing PLANE terminals with the hits.
 *
 * OPT-IN (`config.planeFrame`) because it is a SECOND end-to-end frame on
 * top of the five leg B already renders, and its subject — a floor — is
 * orthogonal to every gating question the standard section answers.
 *
 * Fixture is the caller's choice; `affineTetra` is what the section
 * passes: the cheapest 3D core (fold-free ⇒ `core: "affine"`, the refined
 * ladder rather than a fold frontier), so an extra frame stays affordable
 * even on SwiftShader, and its ball sits at the origin under a camera at
 * ~+0.87R, which is what guarantees the frame actually contains plane
 * pixels rather than passing vacuously.
 *
 * Geometry sanity is the {@link runSurfaceComputeFrameEscapeLeg} idiom: a
 * strided CPU march compared as RATES, not per-pixel statuses — but here
 * two of them, hit and plane. Both bands are
 * {@link SURFACE_SANITY_HIT_RATE_TOL}: the two rates come out of the SAME
 * stride sample, so they carry the same sampling noise, and the plane test
 * itself is exact analytic geometry that adds none of its own (its only
 * error source is the hit/miss split it inherits). The band's width is set
 * by that sampling: at stride 8 the software raster leaves 84 samples,
 * where a rate near 0.5 has a ~5.5% binomial sigma — 0.15 is ~3 of them.
 *
 * Throws on renderer-creation failure or a null frame; the caller fails the
 * section.
 */
export async function runSurfaceComputeFramePlaneLeg(
  sys: SurfaceSystemState,
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
): Promise<SurfacePlaneFrameRow> {
  const width = software ? SURFACE_FRAME_WIDTH_SW : SURFACE_FRAME_WIDTH;
  const height = software ? SURFACE_FRAME_HEIGHT_SW : SURFACE_FRAME_HEIGHT;
  const budgetMs = software
    ? SURFACE_FRAME_BUDGET_SW_MS
    : SURFACE_FRAME_BUDGET_MS;
  const pose = buildSurfacePose(sys.de, width, height);
  const invProjView = surfaceInvProjView(sys.de, pose);
  const colors = surfaceSlotColors(sys.transforms, ifsShadeSlots(sys.de));
  const trapIndices = surfaceTrapIndices(sys.transforms, ifsShadeSlots(sys.de));
  // scene.ts's floor, derived the app's way: the session ball is
  // `balloonBall(de)` (enterSurfaceComputeSession re-derives exactly this),
  // and surfaceGroundPlaneSpec applies the GROUND_PLANE_* multiples to it.
  const ball = balloonBall(sys.de);
  const groundPlane = {
    y: ball.center[1] - ball.radius * SURFACE_PLANE_DROP,
    fadeStart: ball.radius * SURFACE_PLANE_FADE_START,
    fadeEnd: ball.radius * SURFACE_PLANE_FADE_END,
    ballCenter: ball.center,
    ballRadius: ball.radius,
    albedo: SURFACE_PLANE_ALBEDO,
  };

  activity.setState("gpu", "Surface compute frame (ground plane)");
  status("compute frame plane: creating SurfaceComputeRenderer…");
  const renderer = await SurfaceComputeRenderer.create(
    { kind: "ifs", de: sys.de, groundPlane: true },
    colors,
    trapIndices,
  );
  try {
    const canvas = surfaceLabeledCanvas(
      dom,
      "frame-plane",
      `compute frame ground plane — ${sys.name}`,
      width,
      height,
    );
    const spec: SurfaceComputeFrameSpec = {
      width,
      height,
      invProjView,
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(pose, ball.center),
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      maxDepth: sys.de.maxDepth,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // The other frame legs' black backdrop — this leg compares RATES too,
      // never miss-pixel colors. It does mean the floor's own radial fade
      // runs out into black rather than into a gradient; the STATUS the
      // march assigns, which is what the leg measures, is untouched by it.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 0,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: true,
      // A plane session's spec MUST carry the floor block (the
      // renderer throws otherwise — the 336-byte struct has no default).
      groundPlane,
    };
    status(`compute frame plane: rendering ${width}x${height}…`);
    console.info(
      `[surface-bench] compute frame plane: rendering ${String(width)}x${String(height)} (budget ${String(budgetMs)}ms)…`,
    );
    const frame = await renderer.renderFrame(spec, {
      budgetMs,
      onProgress: (pixels) => {
        drawSurfaceComputeFrame(canvas, pixels, width, height);
      },
    });
    if (!frame) {
      throw new Error(
        "renderFrame resolved null — the ground-plane app path produced no frame",
      );
    }
    drawSurfaceComputeFrame(canvas, frame.pixels, width, height);
    // Strided CPU sanity march: the kernel's own unproject rays over the
    // identical f32 matrix, then surfaceCpuMarchState — whose check order
    // (sphere exit, then budget, then eval) IS marchRays' — and the plane
    // classification applied to its MISS terminal alone, exactly where the
    // kernel splices `groundPlaneStatus` in.
    let cpuHits = 0;
    let cpuPlane = 0;
    const sampled = surfaceSanityPixels(width, height);
    for (const ray of sampled) {
      const px = ray % width;
      const py = Math.floor(ray / width);
      const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
      const st = surfaceCpuMarchState(
        sys.de,
        pose.ro,
        rd,
        SURFACE_PIXEL_EPS,
        SURFACE_MARCH_STEPS,
      );
      if (st.status === SURFACE_GPU_RAY_HIT) {
        cpuHits++;
      } else if (
        st.status === SURFACE_GPU_RAY_MISS &&
        surfaceGroundPlaneStatus(pose.ro, rd, groundPlane) ===
          SURFACE_GPU_RAY_PLANE
      ) {
        cpuPlane++;
      }
    }
    const rays = width * height;
    const samples = Math.max(1, sampled.length);
    const sanityGpuHitRate = frame.counts.hit / rays;
    const sanityCpuHitRate = cpuHits / samples;
    const sanityGpuPlaneRate = frame.counts.plane / rays;
    const sanityCpuPlaneRate = cpuPlane / samples;
    console.info(
      `[surface-bench] compute frame plane: done — ${String(frame.passes)} passes, ` +
        `${frame.wallMs.toFixed(0)}ms wall, hit=${String(frame.counts.hit)} ` +
        `plane=${String(frame.counts.plane)} ` +
        `(gpu hit ${sanityGpuHitRate.toFixed(3)} vs cpu ${sanityCpuHitRate.toFixed(3)}, ` +
        `gpu plane ${sanityGpuPlaneRate.toFixed(3)} vs cpu ${sanityCpuPlaneRate.toFixed(3)})` +
        `${frame.truncated ? ", TRUNCATED" : ""}`,
    );
    return {
      system: sys.name,
      width: frame.width,
      height: frame.height,
      wallMs: frame.wallMs,
      gpuMs: frame.gpuMs,
      passes: frame.passes,
      truncated: frame.truncated,
      counts: frame.counts,
      plane: {
        y: groundPlane.y,
        fadeStart: groundPlane.fadeStart,
        fadeEnd: groundPlane.fadeEnd,
        ballRadius: groundPlane.ballRadius,
      },
      sanityGpuHitRate,
      sanityCpuHitRate,
      sanityGpuPlaneRate,
      sanityCpuPlaneRate,
      sanitySamples: sampled.length,
    };
  } finally {
    renderer.destroy();
  }
}

/**
 * The lattice frame legs' CPU-system descriptor — one union for the four
 * lattice families, each carrying the system state the shared leg body
 * needs (the family selects the kernel core, the CPU oracle, the
 * authority radius and the 4D view).
 */
export type SurfaceLatticeFrameSystem =
  | { family: "inverse3"; sys: SurfaceSystemState }
  | { family: "escape"; sys: SurfaceEscapeSystemState }
  | { family: "inverse4"; sys: Surface4SystemState }
  | { family: "escape4"; sys: SurfaceEscape4SystemState };

/** The lattice estimator authority for a family — the kernel wrappers'
 * ball-term rule: the full visible radius for the inverse descents, the
 * bailout marching ball for the forward orbits. */
function surfaceLatticeAuthorityRadius(
  family: SurfaceLatticeFrameSystem["family"],
  de: { boundingRadius: number; visibleBoundingRadius: number },
): number {
  return family === "escape" || family === "escape4"
    ? de.boundingRadius
    : de.visibleBoundingRadius;
}

/** The 4D carrier's inverse rotor from the bench's view: the view's
 * `rotor` array is the WORLD rotor (row-major), and the carrier's slab
 * coordinate is the ATTRACTOR y of the lifted query — the inverse rotor's
 * y row = the rotor's transpose (the lift's own math, `rot[i]·p.x +
 * rot[4+i]·p.y + …`, which is exactly what the kernel's packed
 * `rotorInvR1` holds). */
function surfaceLatticeInverseRotor(view: SurfaceGpu4View): number[] {
  const rot = view.rotor;
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) out[r * 4 + c] = rot[c * 4 + r];
  }
  return out;
}

/** The lattice frame legs' strided CPU sanity march: the kernel's own
 * unproject rays over the identical f32 matrix, the lattice marcher's
 * quantities — the PRESENTATION CARRIER interval (world sphere ∩
 * attractor-y slab, the frozen window multiplier) as the march gate
 * instead of the visible-sphere gate, eps = max(acceptEps·t, R·hitFloor)
 * — over the family's own TILED CPU oracle (the exact estimator the
 * kernel wrapper mirrors), every SURFACE_SANITY_STRIDE-th pixel. The
 * plane classification applies surfaceGroundPlaneStatus to MISS terminals
 * exactly where the kernel splices groundPlaneStatus in (carrier-miss
 * rays included). */
function surfaceLatticeCpuSanity(
  system: SurfaceLatticeFrameSystem,
  tiling: ResolvedLatticeTiling,
  invProjView: Float32Array,
  ro: Vec3,
  width: number,
  height: number,
  groundPlane: SurfaceGpuGroundPlane | null,
): { hits: number; planes: number; samples: number } {
  const family = system.family;
  const de = system.sys.de;
  const fourD = family === "inverse4" || family === "escape4";
  const R = surfaceLatticeAuthorityRadius(
    family,
    de as { boundingRadius: number; visibleBoundingRadius: number },
  );
  const presentation: LatticePresentation = {
    contentRadius: R,
    outerRadius: R * LATTICE_PRESENTATION_RADIUS_MULT,
  };
  const inverseRotor = fourD
    ? surfaceLatticeInverseRotor(
        (
          system as {
            family: "inverse4" | "escape4";
            sys: { view4: SurfaceGpu4View };
          }
        ).sys.view4,
      )
    : null;
  const view4 = fourD
    ? (
        system as {
          family: "inverse4" | "escape4";
          sys: { view4: SurfaceGpu4View };
        }
      ).sys.view4
    : null;
  const lift = (p: Vec3): Vec4 => {
    const rot = view4!.rotor;
    return [
      rot[0] * p[0] + rot[4] * p[1] + rot[8] * p[2] + rot[12] * view4!.w0,
      rot[1] * p[0] + rot[5] * p[1] + rot[9] * p[2] + rot[13] * view4!.w0,
      rot[2] * p[0] + rot[6] * p[1] + rot[10] * p[2] + rot[14] * view4!.w0,
      rot[3] * p[0] + rot[7] * p[1] + rot[11] * p[2] + rot[15] * view4!.w0,
    ];
  };
  const estimate = (p: Vec3, eps: number): number => {
    switch (family) {
      case "inverse3": {
        const d = system.sys.de;
        return deHasFolds(d)
          ? estimateDistanceTiled(tiling, d, p, eps)
          : estimateDistanceRefinedTiled(tiling, d, p, eps);
      }
      case "escape": {
        const d = system.sys.de;
        return estimateEscapeDistanceTiled(tiling, d, p);
      }
      case "inverse4": {
        const d = system.sys.de;
        const q = lift(p);
        return deHasFolds4(d)
          ? estimateDistance4Tiled(tiling, d, q)
          : estimateDistance4RefinedTiled(tiling, d, q);
      }
      case "escape4": {
        const d = system.sys.de;
        return estimateEscapeDistance4Tiled(tiling, d, lift(p));
      }
    }
  };
  const stepScale =
    family === "escape" || family === "escape4"
      ? ESCAPE_STEP_SCALE
      : (de as SurfaceDE).stepScale;
  const hitFloorR =
    family === "escape" || family === "escape4"
      ? R
      : (de as SurfaceDE).boundingRadius;
  let hits = 0;
  let planes = 0;
  const sampled = surfaceSanityPixels(width, height);
  for (const ray of sampled) {
    const px = ray % width;
    const py = Math.floor(ray / width);
    const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
    const interval = fourD
      ? intersectLatticePresentation4(
          ro,
          rd,
          view4!.w0,
          inverseRotor!,
          presentation,
        )
      : intersectLatticePresentation3(ro, rd, presentation);
    if (interval === null) {
      // The kernel's carrier-miss path: the gate writes MISS, and the
      // ground-plane splice classifies that MISS — mirror it.
      if (
        groundPlane &&
        surfaceGroundPlaneStatus(ro, rd, groundPlane) === SURFACE_GPU_RAY_PLANE
      ) {
        planes++;
      }
      continue;
    }
    let t = interval.tEnter;
    let hit = false;
    for (let i = 0; i < SURFACE_MARCH_STEPS && t <= interval.tFar; i++) {
      const eps =
        (family === "inverse3" || family === "inverse4"
          ? surfaceSwirlAcceptanceScale(de as SurfaceDE | SurfaceDE4)
          : 1) *
        Math.max(SURFACE_PIXEL_EPS * t, hitFloorR * SURFACE_GPU_HIT_FLOOR);
      const d = estimate(
        [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t],
        eps,
      );
      if (d < eps) {
        hit = true;
        break;
      }
      t += d * stepScale;
    }
    if (hit) {
      hits++;
    } else if (
      groundPlane &&
      surfaceGroundPlaneStatus(ro, rd, groundPlane) === SURFACE_GPU_RAY_PLANE
    ) {
      planes++;
    }
  }
  return { hits, planes, samples: sampled.length };
}

/**
 * The lattice carrier frame leg — one end-to-end frame through the
 * PRODUCTION `SurfaceComputeRenderer` for each of the four lattice
 * families (3D inverse, 3D escape, 4D inverse, 4D escape, each with an
 * optional ground plane), the acceptance matrix's seam-crossing
 * march/unproject/shade proof: the production host loop marches the
 * kernel's unproject rays across the canonical cell (framed by the
 * contract's cell carrier radius, so the raster genuinely crosses the
 * x/z — and in 4D the w — seams), runs the FULL shade pass (normal,
 * shadow, AO, fog from the carrier's tEnter), and a strided CPU sanity
 * march over the same rays with the family's tiled oracle and the same
 * carrier gate gates the hit rate — plus the PLANE terminal count when
 * `plane` is set, against the CPU's own ground-plane classification.
 *
 * The camera frames the CANONICAL CELL rather than the untiled attractor
 * (docs/tiling-contract.md's camera paragraph) — a raster framed on R
 * alone would stare at the middle of the floor with the seams far
 * outside the frustum.
 */
interface SurfaceLatticeFrameRow {
  system: string;
  family: SurfaceLatticeFrameSystem["family"];
  width: number;
  height: number;
  wallMs: number;
  gpuMs: number;
  passes: number;
  truncated: boolean;
  counts: {
    hit: number;
    miss: number;
    exhausted: number;
    active: number;
    plane: number;
  };
  sanityGpuHitRate: number;
  sanityCpuHitRate: number;
  sanityGpuPlaneRate?: number;
  sanityCpuPlaneRate?: number;
  sanitySamples: number;
}

export async function runSurfaceLatticeFrameLeg(
  system: SurfaceLatticeFrameSystem,
  tiling: ResolvedLatticeTiling,
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
  options: { plane?: boolean } = {},
): Promise<SurfaceLatticeFrameRow> {
  const family = system.family;
  const sys = system.sys;
  const de = sys.de;
  const fourD = family === "inverse4" || family === "escape4";
  const width = software ? SURFACE_FRAME_WIDTH_SW : SURFACE_FRAME_WIDTH;
  const height = software ? SURFACE_FRAME_HEIGHT_SW : SURFACE_FRAME_HEIGHT;
  const budgetMs = software
    ? SURFACE_FRAME_BUDGET_SW_MS
    : SURFACE_FRAME_BUDGET_MS;
  const R = surfaceLatticeAuthorityRadius(
    family,
    de as { boundingRadius: number; visibleBoundingRadius: number },
  );
  const cellR = fourD
    ? latticeCameraCarrierRadius4(tiling.h, R)
    : latticeCameraCarrierRadius3(tiling.h, R);
  // The canonical-cell framing: the standard pose at
  // SURFACE_POSE_DIST_FACTOR × the CELL carrier radius.
  const pose = buildSurfacePose(
    { visibleBoundingRadius: R },
    width,
    height,
    (SURFACE_POSE_DIST_FACTOR * cellR) / R,
  );
  const invProjView = surfaceInvProjView({ boundingRadius: R }, pose);
  const groundPlane: SurfaceGpuGroundPlane | null = options.plane
    ? (() => {
        const ball = { center: [0, 0, 0] as Vec3, radius: R };
        return {
          y: ball.center[1] - ball.radius * SURFACE_PLANE_DROP,
          fadeStart: ball.radius * SURFACE_PLANE_FADE_START,
          fadeEnd: ball.radius * SURFACE_PLANE_FADE_END,
          ballCenter: ball.center,
          ballRadius: ball.radius,
          albedo: SURFACE_PLANE_ALBEDO,
        };
      })()
    : null;

  const kind: SurfaceComputeTarget["kind"] =
    family === "escape"
      ? "escape"
      : family === "escape4"
        ? "escape4"
        : family === "inverse4"
          ? "ifs4"
          : "ifs";
  const label = `lattice ${family}${options.plane ? " plane" : ""}`;
  activity.setState("gpu", `Surface ${label} (app path)`);
  status(`${label}: creating SurfaceComputeRenderer…`);
  const renderer = await SurfaceComputeRenderer.create(
    {
      kind,
      de,
      tiling,
      groundPlane: options.plane ?? false,
    } as SurfaceComputeTarget,
    family === "escape" || family === "escape4"
      ? [[0.8, 0.5, 0.2]]
      : surfaceSlotColors(
          (sys as { transforms: Transform[] }).transforms,
          (de as SurfaceDE).maps,
        ),
    family === "escape" || family === "escape4"
      ? [0]
      : surfaceTrapIndices(
          (sys as { transforms: Transform[] }).transforms,
          (de as SurfaceDE).maps,
        ),
  );
  try {
    const canvas = surfaceLabeledCanvas(
      dom,
      `frame-lattice-${family}`,
      `lattice carrier frame — ${family}`,
      width,
      height,
    );
    const spec: SurfaceComputeFrameSpec = {
      width,
      height,
      invProjView,
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(pose, [0, 0, 0]),
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      maxDepth:
        family === "escape" || family === "escape4"
          ? ESCAPE_TIME_ITERATIONS
          : (de as SurfaceDE).maxDepth,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // Harness convention: black backdrop — the leg compares RATES,
      // never miss-pixel colors.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 0,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: true,
      ...(fourD
        ? {
            view4: (sys as { view4: SurfaceGpu4View }).view4,
          }
        : {}),
      ...(groundPlane ? { groundPlane } : {}),
    };
    status(`${label}: rendering ${width}x${height}…`);
    console.info(
      `[surface-bench] ${label}: rendering ${String(width)}x${String(height)} (budget ${String(budgetMs)}ms)…`,
    );
    const frame = await renderer.renderFrame(spec, {
      budgetMs,
      onProgress: (pixels) => {
        drawSurfaceComputeFrame(canvas, pixels, width, height);
      },
    });
    if (!frame) {
      throw new Error(`${label}: renderFrame resolved null`);
    }
    drawSurfaceComputeFrame(canvas, frame.pixels, width, height);
    const sanity = surfaceLatticeCpuSanity(
      system,
      tiling,
      invProjView,
      pose.ro,
      width,
      height,
      groundPlane,
    );
    const rays = width * height;
    const samples = Math.max(1, sanity.samples);
    const sanityGpuHitRate = frame.counts.hit / rays;
    const sanityCpuHitRate = sanity.hits / samples;
    const sanityGpuPlaneRate = groundPlane
      ? frame.counts.plane / rays
      : undefined;
    const sanityCpuPlaneRate = groundPlane
      ? sanity.planes / samples
      : undefined;
    console.info(
      `[surface-bench] ${label}: done — ${String(frame.passes)} passes, ` +
        `${frame.wallMs.toFixed(0)}ms wall, hit=${String(frame.counts.hit)} ` +
        `plane=${String(frame.counts.plane)} ` +
        `(gpu hit ${sanityGpuHitRate.toFixed(3)} vs cpu ${sanityCpuHitRate.toFixed(3)}` +
        (groundPlane
          ? `, gpu plane ${sanityGpuPlaneRate!.toFixed(3)} vs cpu ${sanityCpuPlaneRate!.toFixed(3)})`
          : ")") +
        `${frame.truncated ? ", TRUNCATED" : ""}`,
    );
    return {
      system: sys.name,
      family,
      width: frame.width,
      height: frame.height,
      wallMs: frame.wallMs,
      gpuMs: frame.gpuMs,
      passes: frame.passes,
      truncated: frame.truncated,
      counts: frame.counts,
      sanityGpuHitRate,
      sanityCpuHitRate,
      sanityGpuPlaneRate,
      sanityCpuPlaneRate,
      sanitySamples: samples,
    };
  } finally {
    renderer.destroy();
  }
}

/** The ifs4 frame leg's strided CPU sanity march (affine4 first, then
 * widened to the fold4 core): the kernel's own unproject rays
 * over the identical f32 matrix, the affine4/fold4 marcher's shared
 * quantities — the SLICE-ADJUSTED sphere gate (sliceVisR · 1.02,
 * recomputed the packer's offset-24 way from max(|w0| − h, 0)), cone eps
 * = max(acceptEps·t, R4·hitFloor), t += d·de.stepScale — with the
 * COMPOSED f64 oracle as the estimator, every 8th pixel in both axes.
 * `refined` picks the SAME oracle mode the kernel core marches
 * (`estimateSurface4Composed`'s doc): callers pass `!deHasFolds4(de)` —
 * `true` (the affine4 ladder's `estimateDistance4Refined`) for aff4Kaleido,
 * `false` (fold4's plain `estimateDistance4`) for fold4Boxfold. Returns the
 * sampled hit rate. */
function surface4CpuSanityRate(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  invProjView: Float32Array,
  ro: Vec3,
  width: number,
  height: number,
  refined: boolean,
): number {
  const R4 = de.boundingRadius;
  const visR = de.visibleBoundingRadius;
  const minW = Math.max(Math.abs(view4.w0) - view4.sliceHalfW, 0);
  const sliceVisR = Math.sqrt(Math.max(visR * visR - minW * minW, 0));
  const radius = sliceVisR * 1.02;
  let cpuHits = 0;
  const sampled = surfaceSanityPixels(width, height);
  for (const ray of sampled) {
    const px = ray % width;
    const py = Math.floor(ray / width);
    const rd = surfaceUnprojectRay(invProjView, px, py, width, height);
    const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
    const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - radius * radius;
    const disc = b * b - c;
    if (disc < 0) continue;
    const sq = Math.sqrt(disc);
    const tFar = -b + sq;
    if (tFar <= 0) continue;
    let t = Math.max(-b - sq, 0);
    for (let i = 0; i < SURFACE_MARCH_STEPS && t <= tFar; i++) {
      const eps =
        surfaceSwirlAcceptanceScale(de) *
        Math.max(SURFACE_PIXEL_EPS * t, R4 * SURFACE_GPU_HIT_FLOOR);
      const d = estimateSurface4Composed(
        de,
        view4,
        [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t],
        refined,
      );
      if (d < eps) {
        cpuHits++;
        break;
      }
      t += d * de.stepScale;
    }
  }
  return cpuHits / Math.max(1, sampled.length);
}

/**
 * Leg B's ifs4 twin (stage B2, later widened to the fold4 core): TWO
 * end-to-end frames through the PRODUCTION renderer with ONE `{ kind:
 * "ifs4" }` target — the app path for
 * `analyzeSurfaceSystem4` sessions (GpuMap4 maps at binding 1, the
 * REQUIRED spec-carried `view4`) — the second frame at a DIFFERENT view4
 * (rotated rotor, different w0), proving the per-frame view repack end to
 * end on the same renderer: `spec.view4` is per-renderFrame state, exactly
 * scene.ts's live rotor/slice contract. Generic over `sys`:
 * `SurfaceComputeRenderer.create` picks `core: "affine4"` vs `core:
 * "fold4"` from `deHasFolds4(sys.de)` on its own (surface-compute-plan.ts), so
 * this same body backs both the affine4 leg (aff4Kaleido) and the fold4
 * leg (fold4Boxfold) — nothing here is aff4Kaleido-specific. colorSource 3
 * (radius) so the rotor-lifted shade arm (the `visRadius4` normalizer)
 * executes; `lut: null` binds the renderer's white LUT — the arm still
 * samples it, geometry is what the leg gates. Sanity per frame is the
 * escape twin's strided CPU rate-band march ({@link
 * surface4CpuSanityRate}), its `refined` flag matched to whichever core
 * `create` picked so the sanity oracle never disagrees with the kernel
 * over a refined-vs-plain tightness delta rather than a real miss; no
 * chaotic-flip machinery — the ladder/frontier core's band absorbs edge
 * pixels (per-query agreement is M3/M4's job).
 */
export async function runSurfaceComputeFrame4Leg(
  sys: Surface4SystemState,
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
): Promise<SurfaceComputeFrameRow> {
  const width = software ? SURFACE_FRAME_WIDTH_SW : SURFACE_FRAME_WIDTH;
  const height = software ? SURFACE_FRAME_HEIGHT_SW : SURFACE_FRAME_HEIGHT;
  const budgetMs = software
    ? SURFACE_FRAME_BUDGET_SW_MS
    : SURFACE_FRAME_BUDGET_MS;
  // SurfaceDE4 carries the same radius fields the pose helpers pick
  // structurally, so the 3D pose/unproject math frames the slice's world
  // (visR = R4 here — aff4Kaleido/fold4Boxfold both carry no final lens).
  const pose = buildSurfacePose(sys.de, width, height);
  const invProjView = surfaceInvProjView(sys.de, pose);
  const colors = surfaceSlotColors(sys.transforms, ifsShadeSlots(sys.de));
  const trapIndices = surfaceTrapIndices(sys.transforms, ifsShadeSlots(sys.de));
  // The CPU sanity march (in `runOne` below) must use the SAME oracle mode
  // the renderer's kernel core marches — plain estimateDistance4 for a
  // fold4-routed DE, refined otherwise (surface4CpuSanityRate's doc).
  const sanityRefined = !deHasFolds4(sys.de);

  activity.setState("gpu", "Surface compute frame (ifs4 app path)");
  status("compute frame ifs4: creating SurfaceComputeRenderer…");
  const renderer = await SurfaceComputeRenderer.create(
    { kind: "ifs4", de: sys.de },
    colors,
    trapIndices,
  );
  try {
    const specFor = (view4: SurfaceGpu4View): SurfaceComputeFrameSpec => ({
      width,
      height,
      invProjView,
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(pose),
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      maxDepth: sys.de.maxDepth,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // Harness convention: black backdrop, like the eval legs' own
      // packSurfaceGpuShade calls — the compute-frame legs compare HIT
      // RATES against the CPU sanity march, never miss-pixel colors.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 3,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: true,
      view4,
    });
    const runOne = async (
      label: string,
      view4: SurfaceGpu4View,
    ): Promise<{
      frame: SurfaceComputeFrame;
      sanityGpuHitRate: number;
      sanityCpuHitRate: number;
    }> => {
      const canvas = surfaceLabeledCanvas(
        dom,
        label,
        `${label} — ${sys.name}`,
        width,
        height,
      );
      status(`compute frame ifs4: rendering ${width}x${height} (${label})…`);
      console.info(
        `[surface-bench] ${label}: rendering ${String(width)}x${String(height)} (budget ${String(budgetMs)}ms)…`,
      );
      const frame = await renderer.renderFrame(specFor(view4), {
        budgetMs,
        onProgress: (pixels) => {
          drawSurfaceComputeFrame(canvas, pixels, width, height);
        },
      });
      if (!frame) {
        throw new Error(
          `renderFrame resolved null — the ifs4 app path produced no frame (${label})`,
        );
      }
      drawSurfaceComputeFrame(canvas, frame.pixels, width, height);
      const sanityGpuHitRate = frame.counts.hit / (width * height);
      const sanityCpuHitRate = surface4CpuSanityRate(
        sys.de,
        view4,
        invProjView,
        pose.ro,
        width,
        height,
        sanityRefined,
      );
      console.info(
        `[surface-bench] ${label}: done — ${String(frame.passes)} passes, ` +
          `${frame.wallMs.toFixed(0)}ms wall, hit=${String(frame.counts.hit)} ` +
          `(gpu rate ${sanityGpuHitRate.toFixed(3)} vs cpu sanity ${sanityCpuHitRate.toFixed(3)})` +
          `${frame.truncated ? ", TRUNCATED" : ""}`,
      );
      return { frame, sanityGpuHitRate, sanityCpuHitRate };
    };
    const one = await runOne("frame-ifs4", sys.view4);
    // The repack proof: the SAME renderer, a fresh spec whose view4 rotates
    // the pose rotor into a w-mixing plane and moves w0 to the other side
    // of the slice — a different hyperplane through the same frozen DE.
    const view4B: SurfaceGpu4View = {
      rotor: symmetryRotation4("yw", 0.6),
      w0: -0.15 * sys.de.boundingRadius,
      sliceHalfW: 0,
    };
    const two = await runOne("frame-ifs4-view2", view4B);
    return {
      width: one.frame.width,
      height: one.frame.height,
      wallMs: one.frame.wallMs,
      gpuMs: one.frame.gpuMs,
      passes: one.frame.passes,
      truncated: one.frame.truncated,
      counts: one.frame.counts,
      sanityGpuHitRate: one.sanityGpuHitRate,
      sanityCpuHitRate: one.sanityCpuHitRate,
      view2: {
        wallMs: two.frame.wallMs,
        gpuMs: two.frame.gpuMs,
        passes: two.frame.passes,
        truncated: two.frame.truncated,
        counts: two.frame.counts,
        sanityGpuHitRate: two.sanityGpuHitRate,
        sanityCpuHitRate: two.sanityCpuHitRate,
      },
    };
  } finally {
    renderer.destroy();
  }
}
