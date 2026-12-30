import { BULB_ITERATIONS, BULB_STEP_SCALE, type BulbDE } from "./bulb-de";
import { condensationTraversalDepth } from "../shape/condensation-de";
import type { FloorPentagrid } from "../look/pentagrid-floor";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
  type EscapeDE,
} from "./escape-de";
import type { ResolvedShapeTrap } from "../shape/shape-trap";
import {
  SURFACE_LENS_SWIRL,
  validatedSwirlLensRadius,
  validatedSwirlLensLipschitz,
} from "../shape/swirl-lens";
import { SYM_PLANE_CODE, type SurfaceDE } from "../bounds/surface-de-state";
import type { ResolvedTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";

import {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_LENS_POST_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_BYTES,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_TRAP_BYTES,
  SURFACE_GPU_TILING_BYTES,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_COMPUTE_MAX_MAPS,
} from "./surface-de-gpu-layout";
import {
  surfaceChaosWireInfo,
  surfaceScheduleWireInfo,
  validateSurfacePhysicalMapCount,
  condensationWireInfo,
  writeSurfaceScheduleBlock,
  writeCondensationBlock,
  writeSurfaceChaosBlock,
  surfaceTilingWireInfo,
  validateSurfaceLatticeRadius,
  writeSurfaceTilingBlock,
  writeVec3,
} from "./surface-de-gpu-wire";
import type { SurfaceGpuRunParams } from "./surface-de-gpu-options";

/**
 * Pack the params uniform for one dispatch. An absent affine final lens
 * packs as the identity, exactly like `setSurfaceSystem`; a `foldFinal`
 * lens fills the 208..271 block — and the cores' own
 * final slots still pack IDENTITY/1, because `buildSurfaceDE` keeps
 * `final` null whenever `foldFinal` is set: the cores run their no-lens
 * path verbatim and the wrapper alone applies the lens. Throws when a
 * footprint is combined with the lens: `descendLens` scales the
 * footprint per branch (`footprint / factor`), which would need a core
 * signature change — out of the fold-lens cut, and the app path always
 * passes footprint 0 (GLSL parity).
 *
 * `balloon`: null — the default — returns the preserved 288-byte base
 * when no fold-final post is live; non-null uses {@link
 * SURFACE_GPU_PARAMS_BALLOON_BYTES} as its prefix, with the balloon block packed
 * at the frozen offset 288 (module-doc contract) — `center`/`rho`/`R`
 * in `buildBalloon`'s convention (`rho` MARGINED, the bound's divisor;
 * `R` world units) and `far` the march cap past the center
 * (`BALLOON_FAR_CAP_RHO · raw ball radius`, the GLSL `uBalloonFar`).
 * Balloon + nonzero footprint throws: the wrapper cannot scale the
 * cores' uniform footprint read per term (the oracle's conformal
 * scaling would need a core signature change), and the app path always
 * passes 0.
 */
export function packSurfaceGpuParams(
  de: SurfaceDE,
  run: SurfaceGpuRunParams,
  balloon: { center: Vec3; rho: number; R: number; far: number } | null = null,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const chaos = surfaceChaosWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.visibleBoundingRadius);
  validateSurfacePhysicalMapCount(
    de,
    condensation?.emitterCount ?? 0,
    SURFACE_COMPUTE_MAX_MAPS,
  );
  if (balloon && groundPlane) {
    throw new Error(
      "surface-de-gpu: groundPlane+balloon: excluded — the two " +
        "blocks share the frozen offset 288 and the kernels refuse the " +
        "pair",
    );
  }
  if (balloon && tilingInfo?.kind === "lattice") {
    throw new Error(
      "surface-de-gpu: lattice tiling+balloon is excluded — the infinite " +
        "set has no finite enclosing ball for inversion",
    );
  }
  if (de.foldFinal && de.final) {
    // buildSurfaceDE's invariant (surface-de.ts, `final` doc): the two
    // lens shapes are mutually exclusive, and the identity-final packing
    // below leans on it. Only a hand-built SurfaceDE can get here — loud
    // beats packing a shape no oracle or shader was ever pinned on.
    throw new Error("surface-de-gpu: foldFinal and final are exclusive");
  }
  if (de.foldFinal && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under a foldFinal lens is out of the " +
        "fold-lens cut (per-branch innerFootprint needs a core signature " +
        "change; the app path always passes 0)",
    );
  }
  if (balloon && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under the balloon wrapper is out of the " +
        "balloon cut (the wrapper cannot scale the cores' uniform " +
        "footprint read per term; the app path always passes 0)",
    );
  }
  if (schedule && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under a hybrid schedule is excluded " +
        "until the cap accounts for the non-stationary B prefix",
    );
  }
  const lens = de.foldFinal;
  const lensPostM = lens?.postInvM ?? null;
  const lensPostT = lens?.postInvT ?? null;
  if ((lensPostM === null) !== (lensPostT === null)) {
    throw new Error(
      "surface-de-gpu: a foldFinal post inverse must carry both matrix and translation",
    );
  }
  const lensPost = lensPostM !== null;
  const baseBytes = schedule
    ? condensation
      ? balloon
        ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES
          : SURFACE_GPU_PARAMS_SCHEDULE_BYTES
    : condensation
      ? balloon
        ? SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS_BALLOON_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_BYTES
          : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0) +
      (lensPost ? SURFACE_GPU_LENS_POST_BYTES : 0),
  );
  const view = new DataView(buf);
  const rootBound = schedule ? de.schedule?.bounds[0] : undefined;
  writeVec3(view, 0, rootBound?.center ?? de.boundCenter);
  view.setFloat32(12, rootBound?.radius ?? de.boundingRadius, true);
  view.setFloat32(16, rootBound?.escapeRadius ?? de.escapeRadius, true);
  view.setFloat32(20, de.stepScale, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, de.slowestSigma, true);
  view.setFloat32(32, de.symmetry.stepCos, true);
  view.setFloat32(36, de.symmetry.stepSin, true);
  view.setUint32(40, de.symmetry.order, true);
  view.setUint32(44, SYM_PLANE_CODE[de.symmetry.plane], true);
  view.setUint32(48, de.maps.length, true);
  view.setUint32(
    52,
    condensationTraversalDepth(de, run.maxDepth ?? de.maxDepth),
    true,
  );
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setFloat32(68, run.footprint ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    (rootBound?.radius ?? de.boundingRadius) *
      (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  const f = de.final;
  const fm = f ? f.invM : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ft = f ? f.invT : ([0, 0, 0] as Vec3);
  writeVec3(view, 96, [fm[0], fm[1], fm[2]]);
  view.setFloat32(108, ft[0], true);
  writeVec3(view, 112, [fm[3], fm[4], fm[5]]);
  view.setFloat32(124, ft[1], true);
  writeVec3(view, 128, [fm[6], fm[7], fm[8]]);
  view.setFloat32(140, ft[2], true);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, f ? f.sigmaMin : 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot, now the fog density multiplier the shared
  // shade entry reads — default 1 (the fixed fog that preceded it).
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The fold-lens block (zeros when no foldFinal — the
  // no-lens kernel's struct ends at 208 and never reads past it). Same
  // vec3f+f32 interleave as the finalM rows above; the tail vec4f is the
  // GLSL `uLensParams` order (kind, invW, absW, sigmaMin), so the
  // wrapper reads like its mirror line for line.
  if (lens) {
    writeVec3(view, 208, [lens.invM[0], lens.invM[1], lens.invM[2]]);
    view.setFloat32(220, lens.invT[0], true);
    writeVec3(view, 224, [lens.invM[3], lens.invM[4], lens.invM[5]]);
    view.setFloat32(236, lens.invT[1], true);
    writeVec3(view, 240, [lens.invM[6], lens.invM[7], lens.invM[8]]);
    view.setFloat32(252, lens.invT[2], true);
    view.setFloat32(256, lens.foldKind, true);
    view.setFloat32(260, lens.invW, true);
    view.setFloat32(264, lens.absW, true);
    view.setFloat32(268, lens.sigmaMin, true);
    // The lens fold's three AUTHORED lengths at 272, the wire
    // `foldRadiiOf` re-derives the branch algebra from. `SurfaceFoldRadii`
    // keeps `minR` for exactly this — every other field of it is already a
    // combination, and shipping combinations is how a mirror drifts.
    view.setFloat32(
      272,
      lens.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensRadius(lens.swirlRadius)
        : lens.foldRadii.minR,
      true,
    );
    view.setFloat32(
      276,
      lens.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensLipschitz(lens.swirlRadius, lens.swirlLipschitz)
        : lens.foldRadii.fixedR,
      true,
    );
    view.setFloat32(
      280,
      lens.foldKind === SURFACE_LENS_SWIRL ? 0 : lens.foldRadii.wall,
      true,
    );
    view.setFloat32(284, lens.postSigmaMin, true);
  }
  // The balloon block at the frozen offset 288 (module-doc
  // contract) — the GLSL uBalloon* quantities in buildBalloon's
  // convention. The variant block above stays zero-filled when no lens,
  // exactly what the balloon kernel's unconditional struct members read.
  if (balloon) {
    writeVec3(view, 288, balloon.center);
    view.setFloat32(300, balloon.rho, true);
    view.setFloat32(304, balloon.R, true);
    view.setFloat32(308, balloon.far, true);
  }
  // The ground-plane block at the frozen offset 288 it SHARES
  // with the balloon block (mutually exclusive — the throw above) — the
  // GLSL uGround* quantities in surface-scene-systems.ts's surfaceGroundPlaneSpec
  // convention.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  if (condensation) {
    writeCondensationBlock(
      view,
      balloon ? 320 : groundPlane ? 336 : 288,
      condensation,
    );
  }
  if (schedule) {
    const scheduleOffset = condensation
      ? balloon
        ? 336
        : groundPlane
          ? 352
          : 304
      : balloon
        ? 320
        : groundPlane
          ? 336
          : 288;
    writeSurfaceScheduleBlock(view, scheduleOffset, schedule, 3);
  }
  if (chaos) {
    writeSurfaceChaosBlock(view, baseBytes, chaos);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(
      view,
      baseBytes + (chaos ? SURFACE_GPU_CHAOS_BYTES : 0),
      tilingInfo,
    );
  }
  if (lensPost) {
    const postOffset =
      baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0);
    const pm = lensPostM;
    const pt = lensPostT!;
    for (let r = 0; r < 3; r++) {
      writeVec3(view, postOffset + r * 16, [
        pm[r * 3],
        pm[r * 3 + 1],
        pm[r * 3 + 2],
      ]);
      view.setFloat32(postOffset + r * 16 + 12, pt[r], true);
    }
  }
  return buf;
}

/** The ground plane's wire block — surface-scene-systems.ts's
 * surfaceGroundPlaneSpec convention, all world units: floor height,
 * radial fade band from the session ball's xz center, the ball the
 * shadow/AO gates certify against, and the sRGB floor albedo. */
export interface SurfaceGpuGroundPlane {
  y: number;
  fadeStart: number;
  fadeEnd: number;
  ballCenter: Vec3;
  ballRadius: number;
  albedo: Vec3;
  /** 0 solid, 1 checker, 2 pentagrid — thePresentationFloorSpec's numeric
   * dispatch riding the shade struct's pattern lane. The WGSL shade entry's
   * pattern dispatch widens with the floor-pattern kernel gate. */
  pattern?: 0 | 1 | 2;
  tileScale?: number;
  emission?: number;
  /** The pentagrid's RESOLVED block (presentationFloorSpec's resolution),
   * present for every pattern; the force-frame key reads it, and it rides
   * structurally beside the wire. */
  pentagrid?: FloorPentagrid;
  /** The 32-float wire for {@link pentagrid}, packed ONCE per spec build
   * — the shade struct's gated tail packs it verbatim. */
  pentagridWire?: Float32Array;
}

/** Write the plane block at its frozen offset (module-doc layout: y 288,
 * fadeStart 292, fadeEnd 296, ballRadius 300, ballCenter 304, albedo
 * 320) — one definition for both 3D packers, which is what keeps the block
 * at ONE offset across cores whose 208..287 blocks say different things
 * (the lens fold's authored lengths moved it from 272, and
 * the escape/bulb cores declare a matching pad rather than let the shared
 * block land in two places). */
export function writeGroundPlane(
  view: DataView,
  gp: SurfaceGpuGroundPlane,
): void {
  view.setFloat32(288, gp.y, true);
  view.setFloat32(292, gp.fadeStart, true);
  view.setFloat32(296, gp.fadeEnd, true);
  view.setFloat32(300, gp.ballRadius, true);
  writeVec3(view, 304, gp.ballCenter);
  writeVec3(view, 320, gp.albedo);
}

/**
 * Pack the params uniform for the ESCAPE core and its formula CHAIN.
 * The frozen offsets carry the escape session's marching
 * quantities — `boundingRadius` (12) is the QUERY-space marching ball,
 * `escapeRadius` (16) is the ORBIT BAILOUT (`ESCAPE_TIME_RADIUS`, the one
 * per-step test that may not read the grown ball: the chain twist grows
 * `boundingRadius` by its offset's length, and the set's definition is
 * the orbit staying inside the constant — escape-de.ts's MARCHING BALL
 * paragraph), {@link ESCAPE_STEP_SCALE} damps steps (the GLSL variant's
 * `uStepScale`), `maxDepth` is the orbit's iteration budget in PASSES
 * ({@link ESCAPE_TIME_ITERATIONS} full, preview-clamped by
 * `run.maxDepth`), `mapCount` is the LINK COUNT the cycle wraps at, and
 * `symOrder`/`symPlane` are the query-space wedge fold's own order and
 * plane (the `stepCos`/`stepSin` sector-sweep pair stays inert — that is
 * a descent concept).
 *
 * The 208..271 VARIANT block carries the CHAIN TWIST when one is live:
 * its rows in the head-link ballast's row lanes (208/224/240), its
 * `twistB` offset in the `.w` lanes (220/236/252), and the on-flag in
 * `escParams.x` (256) — the head-link ballast repurposed, since the
 * bodies read every link from the maps storage binding and the block's
 * offsets are frozen behind the shared ground-plane block at 288.
 * `escParams.w` (268) stays `EscapeDE.logEstimate`, the block's other
 * live word since the power links landed. Untwisted sessions pack the
 * head-link bytes and flag 0, so absence renders byte-identically — and
 * cannot drift, since `EscapeDE`'s flat fields ARE `links[0]`'s.
 *
 * The final packs identity/1 (the escape gate refuses final transforms);
 * `footprint` packs 0 — a forward loop has no cone-footprint depth cap.
 */
export function packEscapeGpuParams(
  de: EscapeDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  view.setFloat32(12, de.boundingRadius, true);
  // The ORBIT BAILOUT — ESCAPE_TIME_RADIUS, the value body's per-step
  // escape test. The descent cores read this lane as the outer-sphere 2R;
  // this core's value body reads the constant instead, which is
  // value-identical while the ball is the bailout and stays right when
  // the chain twist grows it.
  view.setFloat32(16, ESCAPE_TIME_RADIUS, true);
  view.setFloat32(20, ESCAPE_STEP_SCALE, true);
  view.setFloat32(24, de.boundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  // The kaleidoscope's wedge fold — the same two slots the
  // descent's sector sweep reads, meaning the same thing here.
  view.setUint32(40, de.symmetryOrder, true);
  view.setUint32(44, SYM_PLANE_CODE[de.symmetryPlane], true);
  // The LINK COUNT the orbit's cycle wraps at.
  view.setUint32(48, de.links.length, true);
  view.setUint32(52, run.maxDepth ?? ESCAPE_TIME_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    de.boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot — see packSurfaceGpuParams's identical
  // line. The escape shade path reads it through the same shared
  // shadeRays fn as every other core.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  if (de.twistM !== null && de.twistB !== null) {
    // The CHAIN TWIST rides the variant block: its rows in the head-link
    // lanes, its offset in the `.w` lanes, the on-flag in escParams.x —
    // the packer doc comment carries the layout. The kernel applies
    // v <- R(f(v) + q + off) per link; the anchor R·q + twistB is
    // folded into these bytes (twistB = R·off, so R·f + (R·q + twistB)
    // is the same sum rotated).
    const m = de.twistM;
    const b = de.twistB;
    writeVec3(view, 208, [m[0], m[1], m[2]]);
    view.setFloat32(220, b[0], true);
    writeVec3(view, 224, [m[3], m[4], m[5]]);
    view.setFloat32(236, b[1], true);
    writeVec3(view, 240, [m[6], m[7], m[8]]);
    view.setFloat32(252, b[2], true);
    view.setFloat32(256, 1, true);
  } else {
    // Untwisted: the head-link bytes, frozen ballast the kernel reads no
    // link from — EXCEPT the flag lane, which the kernel now reads as the
    // twist's on-flag and MUST pack 0 (the head link's kind rode that
    // lane and is never zero; a kind read as a flag would twist every
    // untwisted session with the ballast as its matrix — caught by the
    // untwisted bench rows failing while the twisted ones agreed).
    writeVec3(view, 208, [de.m[0], de.m[1], de.m[2]]);
    view.setFloat32(220, de.t[0], true);
    writeVec3(view, 224, [de.m[3], de.m[4], de.m[5]]);
    view.setFloat32(236, de.t[1], true);
    writeVec3(view, 240, [de.m[6], de.m[7], de.m[8]]);
    view.setFloat32(252, de.t[2], true);
    view.setFloat32(256, 0, true);
    view.setFloat32(260, de.w, true);
    view.setFloat32(264, de.derivGrowth, true);
  }
  // The CHAIN's estimate form — 0 linear, 1 the Böttcher/
  // Green's form (escape-de.ts's ESTIMATE FORM paragraph). The one
  // live value in the 208..271 variant block, whose other rows stay
  // frozen head-link ballast; this is the slot the
  // layout has reserved since the block was first written.
  view.setFloat32(268, de.logEstimate ? 1 : 0, true);
  // The ground-plane block appends past the escape variant
  // block at the same frozen 288 as the descent cores' — the classic
  // Mandelbox floor is exactly this mode's look.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  // The shape trap's live block past the plane region (zero-filled when no
  // floor — the unconditional-pad contract that keeps ONE offset).
  if (shapeTrap) {
    writeShapeTrap(view, 336, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}

/** The trap's live pose/mode block — ONE writer for both dimensions
 * (module doc's layout row): Rᵀ rows with the trap position in the `.w`
 * lanes, then (invScale, mode, threshold, fade) — `resolveShapeTrap`'s own
 * fields, transferred rather than recomputed. */
export function writeShapeTrap(
  view: DataView,
  base: number,
  trap: ResolvedShapeTrap,
): void {
  const m = trap.invRot;
  writeVec3(view, base, [m[0], m[1], m[2]]);
  view.setFloat32(base + 12, trap.position[0], true);
  writeVec3(view, base + 16, [m[3], m[4], m[5]]);
  view.setFloat32(base + 28, trap.position[1], true);
  writeVec3(view, base + 32, [m[6], m[7], m[8]]);
  view.setFloat32(base + 44, trap.position[2], true);
  view.setFloat32(base + 48, trap.invScale, true);
  view.setFloat32(base + 52, trap.mode, true);
  view.setFloat32(base + 56, trap.threshold, true);
  view.setFloat32(base + 60, trap.fade, true);
}

/**
 * Pack the ESCAPE core's formula chain into the per-map storage array —
 * {@link packSurfaceGpuMaps}' forward-orbit twin, in the
 * SAME `GpuMap` layout and stride, because a chain of maps is exactly
 * what that binding is for and a second struct would be a second thing
 * to keep in step. Per LINK, in document order (the orbit applies
 * `links[step mod n]`):
 *   r0/r1/r2 = the FORWARD linear part's rows, `t` in the `.w` lanes
 *              (the params variant block's own interleave)
 *   p0       = (kind, w, derivGrowth, 0) — the GLSL `uEscParams`
 *              order, so the WGSL body and the GLSL arm read the same
 *              quartet in the same lanes. `kind` is `EscapeLinkKind`:
 *              the three folds, plus the triplex power (4) and
 *              quaternion square (5), which the bodies dispatch past
 *              their fold pair's `kind < 4u` guard
 *   bnb/p1   = zero: branch-and-bound and the descent's sigma lanes are
 *              inverse-descent concepts, packed for layout parity the
 *              way the affine cores pack the fold lanes they never read
 * A chain always has at least one link (the gate refuses zero active
 * maps), but the empty case still pads to one zero stride like every
 * other packer here.
 */
export function packEscapeGpuMaps(de: EscapeDE): Float32Array {
  const out = new Float32Array(
    de.links.length * SURFACE_GPU_MAP_VEC4 * 4 || SURFACE_GPU_MAP_VEC4 * 4,
  );
  de.links.forEach((link, j) => {
    const base = j * SURFACE_GPU_MAP_VEC4 * 4;
    out[base + 0] = link.m[0];
    out[base + 1] = link.m[1];
    out[base + 2] = link.m[2];
    out[base + 3] = link.t[0];
    out[base + 4] = link.m[3];
    out[base + 5] = link.m[4];
    out[base + 6] = link.m[5];
    out[base + 7] = link.t[1];
    out[base + 8] = link.m[6];
    out[base + 9] = link.m[7];
    out[base + 10] = link.m[8];
    out[base + 11] = link.t[2];
    out[base + 12] = link.kind;
    out[base + 13] = link.w;
    out[base + 14] = link.derivGrowth;
    // fold = this LINK's own AUTHORED fold lengths, SQUARED for the two
    // sphere radii because that is the form `EscapeLink` keeps and the
    // form the forward orbit's `fR2 / clamp(r2, mR2, fR2)` wants. The
    // descent cores' `fold` lane carries the raw lengths instead — the
    // same per-core divergence `p0` already has, and each packer transfers
    // its own oracle's numbers rather than recomputing them.
    out[base + 24] = link.minRadius2;
    out[base + 25] = link.fixedRadius2;
    out[base + 26] = link.boxLimit;
    // The link's own POST-AFFINE, read FORWARD by the kernel's
    // linkPostForward (this packer's lane meaning — the descent cores pack
    // the INVERSE there). IDENTITY/zero when the link authors none: the
    // orbit's unconditional apply is value-exact, and an unwritten lane
    // would COLLAPSE the orbit to the query point, so the identity is
    // mandatory here, never a leave-as-zero.
    if (link.postM !== null && link.postT !== null) {
      for (let r = 0; r < 3; r++) {
        out[base + 28 + r * 4] = link.postM[r * 3];
        out[base + 28 + r * 4 + 1] = link.postM[r * 3 + 1];
        out[base + 28 + r * 4 + 2] = link.postM[r * 3 + 2];
        out[base + 28 + r * 4 + 3] = link.postT[r];
      }
    } else {
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    }
  });
  return out;
}

/**
 * Pack the params uniform for the BULB core —
 * {@link packEscapeGpuParams}'s twin one formula over. The frozen offsets
 * carry the bulb session's marching quantities: `boundingRadius` and
 * `visibleRadius` are the QUERY-space marching ball (`BulbDE`'s own —
 * NOT the orbit bailout, which rides the variant block, and which is the
 * one asymmetry against the escape packer, where the two were the same
 * number), {@link BULB_STEP_SCALE} damps steps (the GLSL variant's
 * `uStepScale`), and `maxDepth` is the orbit's iteration budget
 * ({@link BULB_ITERATIONS} full, preview-clamped by `run.maxDepth`). The
 * 208..271 VARIANT block carries the FORWARD map in the escape rows'
 * interleave, tail vec4f in the GLSL `uBulbParams` order (sigmaMax,
 * bailout, 0, 0). Symmetry packs OFF and the final packs identity/1 (the
 * bulb gate refuses both); `escapeRadius` packs the GLSL's dead `2R` so
 * the wire never carries an uninitialized word; `footprint` packs 0 — a
 * forward loop has no cone-footprint depth cap. The maps storage binding
 * does not exist in bulb kernels, so there is no bulb
 * `packSurfaceGpuMaps` twin.
 */
export function packBulbGpuParams(
  de: BulbDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap?.geometry) {
    throw new Error(
      "surface-de-gpu: shape-trap geometry is excluded from the bulb/power core",
    );
  }
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  view.setFloat32(12, de.boundingRadius, true);
  view.setFloat32(16, de.boundingRadius * 2, true);
  view.setFloat32(20, BULB_STEP_SCALE, true);
  view.setFloat32(24, de.boundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? BULB_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    de.boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot — see packSurfaceGpuParams's identical
  // line. The bulb shade path reads it through the same shared shadeRays
  // fn as every other core.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  writeVec3(view, 208, [de.m[0], de.m[1], de.m[2]]);
  view.setFloat32(220, de.t[0], true);
  writeVec3(view, 224, [de.m[3], de.m[4], de.m[5]]);
  view.setFloat32(236, de.t[1], true);
  writeVec3(view, 240, [de.m[6], de.m[7], de.m[8]]);
  view.setFloat32(252, de.t[2], true);
  view.setFloat32(256, de.sigmaMax, true);
  view.setFloat32(260, de.bailout, true);
  // The CHAIN TWIST rides the frozen block's FINAL-TRANSFORM ballast
  // (96..143) — dead for this core because the gate refuses a final
  // transform — with the on-flag in bulbParams.z, a lane left zero when
  // absent (bulb-de.ts's CHAIN TWIST wire paragraph; the flag-lane
  // lesson's own rule). Absent, the lanes keep the identity/zero bytes
  // they always packed and the flag stays 0: byte-identical.
  if (de.twistStepM !== null && de.twistStepC !== null) {
    writeVec3(view, 96, [de.twistStepM[0], de.twistStepM[1], de.twistStepM[2]]);
    view.setFloat32(108, de.twistStepC[0], true);
    writeVec3(view, 112, [
      de.twistStepM[3],
      de.twistStepM[4],
      de.twistStepM[5],
    ]);
    view.setFloat32(124, de.twistStepC[1], true);
    writeVec3(view, 128, [
      de.twistStepM[6],
      de.twistStepM[7],
      de.twistStepM[8],
    ]);
    view.setFloat32(140, de.twistStepC[2], true);
    view.setFloat32(264, 1, true);
  }
  // The ground-plane block appends past the bulb variant block
  // at the same frozen 288 the descent cores use — the Mandelbulb on a
  // floor is the same classic look the fold arm carries it for.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  // The shape trap's live block at the same frozen 336 as the escape
  // packer's — one offset across the 3D forward cores.
  if (shapeTrap) {
    writeShapeTrap(view, 336, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}
