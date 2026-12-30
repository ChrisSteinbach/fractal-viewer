/**
 * The camera of Surface's legs, its rays, and the marches along them on the CPU.
 */
import type { Balloon } from "../../shape/balloon";
import {
  estimateBalloonDistance,
  estimateBalloonDistance4,
  estimateBalloonDistance4Sample,
  estimateBalloonDistanceSample,
} from "../../distance/balloon-de";
import type { BalloonDistance } from "../../distance/balloon-de";
import { deHasFolds } from "../../distance/surface-de-query";
import {
  estimateDistance,
  estimateDistanceRefined,
  estimateDistanceRefinedSample,
  estimateDistanceSample,
} from "../../distance/surface-de";
import type {
  SurfaceDE,
  SurfaceDistanceSample,
} from "../../bounds/surface-de-state";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import {
  estimateDistance4RefinedSample,
  estimateDistance4Sample,
} from "../../distance/surface-de-4d";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_EXHAUSTED,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
} from "../../distance/surface-de-gpu-layout";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { SurfaceGpuPose } from "../../distance/surface-de-gpu-options";
import { surfaceSwirlAcceptanceScale } from "../../shape/swirl-lens";
import type { ResolvedFiniteTiling } from "../../shape/tiling";
import {
  estimateDistance4RefinedSampleTiled,
  estimateDistance4RefinedTiled,
  estimateDistance4SampleTiled,
  estimateDistance4Tiled,
  estimateDistanceRefinedSampleTiled,
  estimateDistanceRefinedTiled,
  estimateDistanceSampleTiled,
  estimateDistanceTiled,
} from "../../distance/tiling-de";
import type { Vec3 } from "../../shape/vec";
import * as THREE from "three";
import {
  estimateSurface4Composed,
  surface4ComposedQuery,
} from "./surface-queries";

/** `SURFACE_FULL_MARCH_STEPS` mirror (`src/surface/surface-material-limits.ts`) — the
 * full-tier whole-ray analytic budget the timing march replays. Duplicated
 * like the harness emulators do (fold-cost-split.harness.ts's convention)
 * rather than importing the three-laden material module. */
export const SURFACE_MARCH_STEPS = 160;

/** poseRays pose (scripts/fold-cost-split.harness.ts): off-axis orbit
 * angles deliberately not aligned to any coordinate plane or mandelboxKifs's
 * T_d symmetry, distance as a multiple of the visible bounding radius. */
const SURFACE_POSE_THETA = 0.9;

const SURFACE_POSE_PHI = 1.2;

export const SURFACE_POSE_DIST_FACTOR = 2.4;

export const SURFACE_POSE_FOV_DEG = 60;

/** Cone-eps slope `2·tan(fov/2) / 720` — 720 is the beam-width sweep's
 * viewport HEIGHT (scripts/fold-width-sweep.mjs), deliberately DECOUPLED
 * from the bench raster exactly like erosion-repro.harness.ts's
 * APP_PIXEL_EPS: the raster only decides how many rays we trace, not how
 * fine the hit test is. */
export const SURFACE_PIXEL_EPS =
  (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / 720;

/** The CPU sanity march samples every Nth pixel in both raster axes. */
const SURFACE_SANITY_STRIDE = 8;

/** Leg B full-tier shading budgets — `SURFACE_FULL_SHADOW_STEPS` /
 * `SURFACE_FULL_AO_TAPS` mirrors (surface-material-limits.ts), duplicated like
 * {@link SURFACE_MARCH_STEPS} is. */
export const SURFACE_FRAME_SHADOW_STEPS = 32;

export const SURFACE_FRAME_AO_TAPS = 5;

export function surfaceNormalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

function surfaceCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function surfaceCameraDepth(
  pose: Pick<SurfaceGpuPose, "ro" | "fwd">,
  center: Vec3 = [0, 0, 0],
): number {
  return (
    (center[0] - pose.ro[0]) * pose.fwd[0] +
    (center[1] - pose.ro[1]) * pose.fwd[1] +
    (center[2] - pose.ro[2]) * pose.fwd[2]
  );
}

/** `poseRays`'s camera math (scripts/fold-cost-split.harness.ts) verbatim —
 * target origin, orbit angles (0.9, 1.2), distance
 * `distFactor` × visibleBoundingRadius (default `SURFACE_POSE_DIST_FACTOR`
 * 2.4 — every existing caller), vertical fov 60° — packed into the kernel's
 * {@link SurfaceGpuPose}. `distFactor` is the shade probe-width A/B leg's
 * hook for its closer "near" pose
 * ({@link SURFACE_SHADE_AB_NEAR_DIST_FACTOR}). The optional authored camera
 * pins the finite Balloon frames to the production-browser fixtures while
 * retaining this gate's established raster and acceptance epsilon. */
export function buildSurfacePose(
  // Structural pick, not the whole DE: the escape frame leg frames its
  // bailout ball through the same pose math.
  de: Pick<SurfaceDE, "visibleBoundingRadius">,
  rasterWidth: number,
  rasterHeight: number,
  distFactor: number = SURFACE_POSE_DIST_FACTOR,
  camera?: { radius: number; theta: number; phi: number; fov: number },
): SurfaceGpuPose {
  const target: Vec3 = [0, 0, 0];
  const radius = camera?.radius ?? distFactor * de.visibleBoundingRadius;
  const theta = camera?.theta ?? SURFACE_POSE_THETA;
  const phi = camera?.phi ?? SURFACE_POSE_PHI;
  const ro: Vec3 = [
    target[0] + radius * Math.sin(phi) * Math.sin(theta),
    target[1] + radius * Math.cos(phi),
    target[2] + radius * Math.sin(phi) * Math.cos(theta),
  ];
  const fwd = surfaceNormalize([
    target[0] - ro[0],
    target[1] - ro[1],
    target[2] - ro[2],
  ]);
  const right = surfaceNormalize(surfaceCross(fwd, [0, 1, 0]));
  const up = surfaceCross(right, fwd);
  const fov = ((camera?.fov ?? SURFACE_POSE_FOV_DEG) * Math.PI) / 180;
  return {
    ro,
    right,
    up,
    fwd,
    tanHalf: Math.tan(fov / 2),
    aspect: rasterWidth / rasterHeight,
    rasterWidth,
    rasterHeight,
    pixelEps: SURFACE_PIXEL_EPS,
  };
}

/** The KERNEL's own pixel→ray mapping (marchRays' NDC lines) — used by the
 * CPU sanity march so "the same pixels" is literal. Note the kernel's ndcY
 * is poseRays' NEGATED (no vertical flip); the pose vectors are identical,
 * so this only re-indexes rows, but a per-pixel comparison must use the
 * kernel's convention. */
export function surfaceRayDir(
  pose: SurfaceGpuPose,
  px: number,
  py: number,
): Vec3 {
  const ndcX = ((px + 0.5) / pose.rasterWidth) * 2 - 1;
  const ndcY = ((py + 0.5) / pose.rasterHeight) * 2 - 1;
  const dx = ndcX * pose.tanHalf * pose.aspect;
  const dy = ndcY * pose.tanHalf;
  return surfaceNormalize([
    pose.fwd[0] + pose.right[0] * dx + pose.up[0] * dy,
    pose.fwd[1] + pose.right[1] * dx + pose.up[1] * dy,
    pose.fwd[2] + pose.right[2] * dx + pose.up[2] * dy,
  ]);
}

/** The GLSL march minus shading, ported from erosion-repro.harness.ts's
 * `march()` WITHOUT the grid branches (gridless) and on the PLAIN
 * `estimateDistance` — the same sphere gate, cone-eps hit test, budget and
 * stepScale the kernel's marchRays runs, with the DE's eps passed as the
 * cutoff exactly like both of them. */
/** The estimator a system's kernel marches — the freeze loop's
 * routing, verbatim: fold base maps the plain descent, fold-free ones the
 * refined ladder; both route a `foldFinal` through `descendLens`
 * internally, so the march emulators stay one call either way. */
export function surfaceMarchEstimate(
  de: SurfaceDE | SurfaceDE4,
  p: Vec3,
  eps: number,
  view4: SurfaceGpu4View | null = null,
  tiling: ResolvedFiniteTiling | null = null,
): number {
  if (tiling) {
    if (view4) {
      const de4 = de as SurfaceDE4;
      const query = surface4ComposedQuery(view4, p);
      return deHasFolds4(de4)
        ? estimateDistance4Tiled(tiling, de4, query.p, query.ext)
        : estimateDistance4RefinedTiled(tiling, de4, query.p, eps, query.ext);
    }
    const de3 = de as SurfaceDE;
    return deHasFolds(de3)
      ? estimateDistanceTiled(tiling, de3, p, eps)
      : estimateDistanceRefinedTiled(tiling, de3, p, eps);
  }
  if (view4) {
    const de4 = de as SurfaceDE4;
    return estimateSurface4Composed(de4, view4, p, !deHasFolds4(de4), eps);
  }
  const de3 = de as SurfaceDE;
  return deHasFolds(de3)
    ? estimateDistance(de3, p, eps)
    : estimateDistanceRefined(de3, p, eps);
}

/** Paired CPU oracle for the production march, with the same view lift,
 * core choice and cutoff as scalar acceptance evals. */
function surfaceMarchSample(
  de: SurfaceDE | SurfaceDE4,
  p: Vec3,
  eps: number,
  view4: SurfaceGpu4View | null = null,
  tiling: ResolvedFiniteTiling | null = null,
): SurfaceDistanceSample {
  if (tiling) {
    if (view4) {
      const de4 = de as SurfaceDE4;
      const query = surface4ComposedQuery(view4, p);
      return deHasFolds4(de4)
        ? estimateDistance4SampleTiled(tiling, de4, query.p, query.ext)
        : estimateDistance4RefinedSampleTiled(
            tiling,
            de4,
            query.p,
            eps,
            query.ext,
          );
    }
    const de3 = de as SurfaceDE;
    return deHasFolds(de3)
      ? estimateDistanceSampleTiled(tiling, de3, p, eps)
      : estimateDistanceRefinedSampleTiled(tiling, de3, p, eps);
  }
  if (view4) {
    const de4 = de as SurfaceDE4;
    const query = surface4ComposedQuery(view4, p);
    return deHasFolds4(de4)
      ? estimateDistance4Sample(de4, query.p, query.ext)
      : estimateDistance4RefinedSample(de4, query.p, eps, query.ext);
  }
  const de3 = de as SurfaceDE;
  return deHasFolds(de3)
    ? estimateDistanceSample(de3, p, eps)
    : estimateDistanceRefinedSample(de3, p, eps);
}

/** The march emulators' balloon arm: the oracle ball in
 * `buildBalloon`'s convention plus the march far cap — present exactly
 * when a leg marches a `balloon: true` kernel. */
export interface SurfaceCpuBalloon {
  b: Balloon;
  far: number;
  tiling?: ResolvedFiniteTiling;
}

/** {@link surfaceMarchEstimate} under the balloon union:
 * `estimateBalloonDistance` composed over the SAME core-routed estimator
 * — the exact function the balloon kernels mirror (the wrapper over the
 * public descent, `balloon-de.ts`'s oracle link). */
export function surfaceBalloonMarchDistance(
  de: SurfaceDE | SurfaceDE4,
  balloon: SurfaceCpuBalloon,
  p: Vec3,
  eps: number,
  view4: SurfaceGpu4View | null = null,
): BalloonDistance {
  if (view4) {
    return estimateBalloonDistance4(
      (d, q, cutoff = 0) =>
        surfaceMarchEstimate(
          d,
          [q[0], q[1], q[2]],
          cutoff,
          view4,
          balloon.tiling,
        ),
      de as SurfaceDE4,
      balloon.b,
      p,
      view4.w0,
      eps,
    );
  }
  return estimateBalloonDistance(
    (d, q, cutoff = 0) =>
      surfaceMarchEstimate(d, q, cutoff, null, balloon.tiling),
    de as SurfaceDE,
    balloon.b,
    p,
    eps,
  );
}

export function surfaceBalloonMarchEstimate(
  de: SurfaceDE | SurfaceDE4,
  balloon: SurfaceCpuBalloon,
  p: Vec3,
  eps: number,
  view4: SurfaceGpu4View | null = null,
): number {
  return surfaceBalloonMarchDistance(de, balloon, p, eps, view4).d;
}

export function surfaceBalloonMarchSample(
  de: SurfaceDE | SurfaceDE4,
  balloon: SurfaceCpuBalloon,
  p: Vec3,
  eps: number,
  view4: SurfaceGpu4View | null = null,
): SurfaceDistanceSample {
  if (view4) {
    return estimateBalloonDistance4Sample(
      (d, q, cutoff = 0) =>
        surfaceMarchSample(
          d,
          [q[0], q[1], q[2]],
          cutoff,
          view4,
          balloon.tiling,
        ),
      de as SurfaceDE4,
      balloon.b,
      p,
      view4.w0,
      eps,
    );
  }
  return estimateBalloonDistanceSample(
    (d, q, cutoff = 0) =>
      surfaceMarchSample(d, q, cutoff, null, balloon.tiling),
    de as SurfaceDE,
    balloon.b,
    p,
    eps,
  );
}

export function surfaceCpuMarch(
  de: SurfaceDE,
  ro: Vec3,
  rd: Vec3,
  pixelEps: number,
  maxSteps: number,
): boolean {
  const radius = de.visibleBoundingRadius * 1.02;
  const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
  const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return false;
  const sq = Math.sqrt(disc);
  const tFar = -b + sq;
  if (tFar <= 0) return false;
  let t = Math.max(-b - sq, 0);
  for (let i = 0; i < maxSteps; i++) {
    if (t > tFar) break;
    const eps =
      surfaceSwirlAcceptanceScale(de) *
      Math.max(pixelEps * t, de.boundingRadius * SURFACE_GPU_HIT_FLOOR);
    const p: Vec3 = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
    const d = surfaceMarchEstimate(de, p, eps);
    if (d < eps) return true;
    t += d * de.stepScale;
  }
  return false;
}

/**
 * `inverse(P·V)` for the harness pose — the exact matrix scene.ts uploads
 * as uInvProjView (column-major THREE.Matrix4.elements), constructed from
 * the SAME pose basis the march legs use: camera world matrix with columns
 * right/up/−fwd/ro (THREE cameras look down local −Z), symmetric
 * perspective from the pose's tanHalf/aspect. near/far only shape the
 * matrix's depth row — the unproject divides them back out — so round
 * radius-proportional picks are fine. Returned as Float32Array so the CPU
 * emulator reads the IDENTICAL f32 entries the kernel's uniform holds.
 */
export function surfaceInvProjView(
  de: Pick<SurfaceDE, "boundingRadius">,
  pose: SurfaceGpuPose,
): Float32Array {
  const near = de.boundingRadius * 1e-3;
  const far = de.boundingRadius * 10;
  const top = near * pose.tanHalf;
  const right = top * pose.aspect;
  const proj = new THREE.Matrix4().makePerspective(
    -right,
    right,
    top,
    -top,
    near,
    far,
  );
  // prettier-ignore
  const world = new THREE.Matrix4().set(
    pose.right[0], pose.up[0], -pose.fwd[0], pose.ro[0],
    pose.right[1], pose.up[1], -pose.fwd[1], pose.ro[1],
    pose.right[2], pose.up[2], -pose.fwd[2], pose.ro[2],
    0, 0, 0, 1,
  );
  const view = world.clone().invert();
  const inv = new THREE.Matrix4().multiplyMatrices(proj, view).invert();
  return new Float32Array(inv.elements);
}

/**
 * The march "unproject" kernel's per-pixel ray, emulated in f32: every
 * intermediate `Math.fround`ed (surfaceQueries' discipline) over the SAME
 * Float32Array matrix entries the kernel's ShadeParams uniform holds — ndc
 * from pixel centers, near/far clip points through invProjView with
 * perspective divides, `normalize(far − near)`. Residual GPU-vs-emulator
 * noise (accumulation order, fma) is what the leg's tolerance absorbs.
 */
export function surfaceUnprojectRay(
  inv: Float32Array,
  px: number,
  py: number,
  rasterWidth: number,
  rasterHeight: number,
): Vec3 {
  const f = Math.fround;
  const ndcX = f(f(f(f(px + 0.5) / rasterWidth) * 2) - 1);
  const ndcY = f(f(f(f(py + 0.5) / rasterHeight) * 2) - 1);
  const mul = (z: number): [number, number, number, number] => {
    const out: [number, number, number, number] = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) {
      let acc = f(inv[r] * ndcX);
      acc = f(acc + f(inv[4 + r] * ndcY));
      acc = f(acc + f(inv[8 + r] * z));
      acc = f(acc + inv[12 + r]);
      out[r] = acc;
    }
    return out;
  };
  const nearP = mul(-1);
  const farP = mul(1);
  const dx = f(f(farP[0] / farP[3]) - f(nearP[0] / nearP[3]));
  const dy = f(f(farP[1] / farP[3]) - f(nearP[1] / nearP[3]));
  const dz = f(f(farP[2] / farP[3]) - f(nearP[2] / nearP[3]));
  const len = f(Math.sqrt(f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz))));
  return [f(dx / len), f(dy / len), f(dz / len)];
}

/** Legal interval of the production march gate on one ray. */
function surfaceCpuMarchInterval(
  de: SurfaceDE | SurfaceDE4,
  ro: Vec3,
  rd: Vec3,
  balloon: SurfaceCpuBalloon | null,
  view4: SurfaceGpu4View | null = null,
): { tEnter: number; tFar: number } | null {
  if (balloon) {
    const c = balloon.b.center;
    return {
      tEnter: 0,
      tFar: Math.hypot(ro[0] - c[0], ro[1] - c[1], ro[2] - c[2]) + balloon.far,
    };
  }
  const minW = view4 ? Math.max(Math.abs(view4.w0) - view4.sliceHalfW, 0) : 0;
  const visR = de.visibleBoundingRadius;
  const radius =
    (view4 ? Math.sqrt(Math.max(visR * visR - minW * minW, 0)) : visR) * 1.02;
  const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
  const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const tFar = -b + sq;
  if (tFar <= 0) return null;
  return { tEnter: Math.max(-b - sq, 0), tFar };
}

/**
 * {@link surfaceCpuMarch} with the terminal CONTRACT surfaced — status +
 * final `t`, mirroring marchRays' persisted-state semantics exactly (one
 * continuous f64 loop ≡ the kernel's pass-bounded loop resumed on
 * `(t, steps)`; the check order — sphere exit, then budget, then eval — is
 * the kernel's). Ray derivation is the caller's; the loop itself stays
 * surfaceCpuMarch's: f64 accumulation, {@link surfaceMarchEstimate} (the
 * system's own core estimator), the same
 * eps/hit-floor/stepScale. Pre-gate misses report `t = −1`, matching the
 * kernel's untouched `st.x` initialization.
 */
export function surfaceCpuMarchState(
  de: SurfaceDE | SurfaceDE4,
  ro: Vec3,
  rd: Vec3,
  pixelEps: number,
  maxSteps: number,
  balloon: SurfaceCpuBalloon | null = null,
  view4: SurfaceGpu4View | null = null,
): { status: number; t: number } {
  const interval = surfaceCpuMarchInterval(de, ro, rd, balloon, view4);
  if (!interval) return { status: SURFACE_GPU_RAY_MISS, t: -1 };
  let t = interval.tEnter;
  const { tFar } = interval;
  let steps = 0;
  for (;;) {
    if (t > tFar) return { status: SURFACE_GPU_RAY_MISS, t };
    if (steps >= maxSteps) return { status: SURFACE_GPU_RAY_EXHAUSTED, t };
    const eps =
      surfaceSwirlAcceptanceScale(de) *
      Math.max(pixelEps * t, de.boundingRadius * SURFACE_GPU_HIT_FLOOR);
    const p: Vec3 = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
    const { d, stride } = balloon
      ? surfaceBalloonMarchSample(de, balloon, p, eps, view4)
      : surfaceMarchSample(de, p, eps, view4);
    steps++;
    if (d < eps) return { status: SURFACE_GPU_RAY_HIT, t };
    t += (balloon ? stride : d) * de.stepScale;
  }
}

function surfaceRayStatusName(status: number): string {
  if (status === SURFACE_GPU_RAY_HIT) return "HIT";
  if (status === SURFACE_GPU_RAY_MISS) return "MISS";
  if (status === SURFACE_GPU_RAY_EXHAUSTED) return "EXHAUSTED";
  if (status === SURFACE_GPU_RAY_ACTIVE) return "ACTIVE";
  return `?${String(status)}`;
}

/**
 * {@link surfaceCpuMarchState}'s loop run for its CLOSEST APPROACH instead
 * of its terminal event: the smallest `d / eps` the march ever sampled, and
 * where. A ray that misses by f64 noise reports a ratio just above 1 — the
 * signature of a silhouette graze, where the two sides' f32 trajectories
 * legitimately disagree about whether the surface was touched. A genuinely
 * empty ray reports a ratio orders of magnitude above it.
 *
 * This is what the silhouetteFlips exclusion GATES on, not merely
 * what a row prints: a terminal `t` says where a march stopped, and for a
 * hit-vs-miss pair those places are unrelated by construction, but the
 * closest approach says where it came NEAREST — the one place both sides
 * can be compared. `tAtMin` is therefore the evidence that two marches
 * tracked the same trajectory, and `minRatio` the evidence that the
 * acceptance test itself was the marginal quantity.
 */
export function surfaceCpuMarchApproach(
  de: SurfaceDE | SurfaceDE4,
  ro: Vec3,
  rd: Vec3,
  pixelEps: number,
  maxSteps: number,
  balloon: SurfaceCpuBalloon | null = null,
  view4: SurfaceGpu4View | null = null,
): { minRatio: number; tAtMin: number } {
  const interval = surfaceCpuMarchInterval(de, ro, rd, balloon, view4);
  if (!interval) return { minRatio: Infinity, tAtMin: -1 };
  let t = interval.tEnter;
  const { tFar } = interval;
  let minRatio = Infinity;
  let tAtMin = -1;
  for (let steps = 0; steps < maxSteps && t <= tFar; steps++) {
    const eps =
      surfaceSwirlAcceptanceScale(de) *
      Math.max(pixelEps * t, de.boundingRadius * SURFACE_GPU_HIT_FLOOR);
    const p: Vec3 = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
    const { d, stride } = balloon
      ? surfaceBalloonMarchSample(de, balloon, p, eps, view4)
      : surfaceMarchSample(de, p, eps, view4);
    const ratio = d / eps;
    if (ratio < minRatio) {
      minRatio = ratio;
      tAtMin = t;
    }
    if (d < eps) break;
    t += (balloon ? stride : d) * de.stepScale;
  }
  return { minRatio, tAtMin };
}

/**
 * Pointwise CPU-oracle search inside an already-authorized hit-distance
 * corridor, clamped to the legal production march interval. This directly
 * tests output geometry: one of 65 evenly spaced points must satisfy the
 * ordinary strict `d < eps(t)` condition. It does not claim why two marchers
 * sampled different points, or widen either the t tolerance or hit test.
 *
 * Called only for the handful of both-hit rays already outside the t gate,
 * so the deliberately dense oracle scan is immaterial to benchmark timing.
 */
export function surfaceCpuHitTCorridor(
  de: SurfaceDE | SurfaceDE4,
  ro: Vec3,
  rd: Vec3,
  pixelEps: number,
  center: number,
  radius: number,
  balloon: SurfaceCpuBalloon | null = null,
  view4: SurfaceGpu4View | null = null,
): { hit: boolean; minRatio: number; tAtMin: number } {
  const segments = 64;
  const interval = surfaceCpuMarchInterval(de, ro, rd, balloon, view4);
  if (!interval) return { hit: false, minRatio: Infinity, tAtMin: -1 };
  const lo = Math.max(interval.tEnter, center - radius);
  const hi = Math.min(interval.tFar, center + radius);
  if (lo > hi) return { hit: false, minRatio: Infinity, tAtMin: -1 };
  let minRatio = Infinity;
  let tAtMin = lo;
  for (let i = 0; i <= segments; i++) {
    const t = lo + ((hi - lo) * i) / segments;
    const eps =
      surfaceSwirlAcceptanceScale(de) *
      Math.max(pixelEps * t, de.boundingRadius * SURFACE_GPU_HIT_FLOOR);
    const p: Vec3 = [ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t];
    const d = balloon
      ? surfaceBalloonMarchEstimate(de, balloon, p, eps, view4)
      : surfaceMarchEstimate(de, p, eps, view4);
    const ratio = d / eps;
    if (ratio < minRatio) {
      minRatio = ratio;
      tAtMin = t;
    }
  }
  return { hit: minRatio < 1, minRatio, tAtMin };
}

/**
 * What a status mismatch the boundary rule did not cover prints
 * about ITSELF — whether it went on to be excluded as a silhouette flip or
 * to fail the gate (the caller tags which). The aggregate counters name a
 * count, never a ray, so the first move on a red verdict used to be
 * re-deriving the ray by hand from the leg's pose; this puts its index,
 * direction, both terminal states, and the two pieces of evidence that
 * distinguish a silhouette flip from a diverged trajectory on the record
 * instead:
 *
 * - `oracle` — the CPU oracle's distance at the HITTING side's endpoint,
 *   relative to that endpoint's own acceptance eps. The corridor test may
 *   still confirm nearby output geometry when this single point lies across
 *   a discontinuity.
 * - `approach` — the caller's already-computed {@link surfaceCpuMarchApproach}
 *   result (closest approach in eps units), supplied rather than recomputed
 *   here — the caller already needed it for the silhouetteFlips test. Just
 *   above 1 means the f64 march came within rounding of a hit.
 */
export function describeSurfaceUnprojectMismatch(
  de: SurfaceDE | SurfaceDE4,
  ro: Vec3,
  rd: Vec3,
  pixelEps: number,
  approach: { minRatio: number; tAtMin: number },
  info: {
    ray: number;
    px: number;
    py: number;
    gpuStatus: number;
    gpuT: number;
    gpuLastD?: number;
    cpuStatus: number;
    cpuT: number;
    tol: number;
  },
  balloon: SurfaceCpuBalloon | null = null,
  view4: SurfaceGpu4View | null = null,
): string {
  const hitT =
    info.gpuStatus === SURFACE_GPU_RAY_HIT
      ? info.gpuT
      : info.cpuStatus === SURFACE_GPU_RAY_HIT
        ? info.cpuT
        : -1;
  let oracle = "n/a (neither side hit)";
  if (hitT >= 0) {
    const p: Vec3 = [
      ro[0] + rd[0] * hitT,
      ro[1] + rd[1] * hitT,
      ro[2] + rd[2] * hitT,
    ];
    const eps =
      surfaceSwirlAcceptanceScale(de) *
      Math.max(pixelEps * hitT, de.boundingRadius * SURFACE_GPU_HIT_FLOOR);
    // A balloon hit's endpoint can sit on the SHELL, so the on-surface
    // question is the union's, not the fractal's alone. Route the core the
    // same way the march does: fold-free systems use the refined ladder.
    const distanceAt = (q: Vec3): number =>
      balloon
        ? surfaceBalloonMarchEstimate(de, balloon, q, eps, view4)
        : surfaceMarchEstimate(de, q, eps, view4);
    const d = distanceAt(p);
    // The kernel constructs p in f32. Report both legal host-side models of
    // that expression as diagnostic evidence: implementations may contract
    // `ro + rd * t` into an FMA, while the split form rounds the product
    // first. The f64 reconstruction above can lie on another side of a thin
    // fold boundary even when the stored ray/t agree exactly.
    const pFused = p.map((v) => Math.fround(v)) as Vec3;
    const pSplit = ro.map((v, i) =>
      Math.fround(v + Math.fround(rd[i] * hitT)),
    ) as Vec3;
    const dFused = distanceAt(pFused);
    const dSplit = distanceAt(pSplit);
    const side = info.gpuStatus === SURFACE_GPU_RAY_HIT ? "gpu" : "cpu";
    oracle =
      `${side} endpoint d/eps=${(d / eps).toExponential(2)} ` +
      `(f32 fused=${(dFused / eps).toExponential(2)} ` +
      `split=${(dSplit / eps).toExponential(2)} ` +
      `d=${d.toExponential(2)} eps=${eps.toExponential(2)})`;
  }
  const gpuTerminal =
    info.gpuStatus === SURFACE_GPU_RAY_HIT && info.gpuLastD !== undefined
      ? (() => {
          const eps = Math.fround(
            Math.fround(surfaceSwirlAcceptanceScale(de)) *
              Math.max(
                Math.fround(Math.fround(pixelEps) * Math.fround(info.gpuT)),
                Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR),
              ),
          );
          return `gpuTerminalD/eps=${(info.gpuLastD / eps).toExponential(2)} `;
        })()
      : "";
  return (
    `ray=${String(info.ray)} px=${String(info.px)},${String(info.py)} ` +
    `gpu=${surfaceRayStatusName(info.gpuStatus)}@t=${info.gpuT.toExponential(4)} ` +
    `cpu=${surfaceRayStatusName(info.cpuStatus)}@t=${info.cpuT.toExponential(4)} ` +
    `|dt|=${Math.abs(info.gpuT - info.cpuT).toExponential(2)} tol=${info.tol.toExponential(2)} ` +
    gpuTerminal +
    `rd=[${rd.map((v) => v.toFixed(6)).join(",")}] ` +
    `oracle: ${oracle} ` +
    `approach: minD/eps=${approach.minRatio.toExponential(2)}@t=${approach.tAtMin.toExponential(4)}`
  );
}

/** Every SURFACE_SANITY_STRIDE-th pixel in both axes, as ray indices. */
export function surfaceSanityPixels(width: number, height: number): number[] {
  const out: number[] = [];
  for (let py = 0; py < height; py += SURFACE_SANITY_STRIDE) {
    for (let px = 0; px < width; px += SURFACE_SANITY_STRIDE) {
      out.push(py * width + px);
    }
  }
  return out;
}
