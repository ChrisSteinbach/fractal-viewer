import { condensationTraversalDepth } from "../shape/condensation-de";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
} from "./escape-de";
import type { ResolvedShapeTrap } from "../shape/shape-trap";
import { SYM_PLANE_CODE4, type EscapeDE4 } from "./escape-de-4d";
import {
  SURFACE_LENS_SWIRL,
  validatedSwirlLensRadius,
  validatedSwirlLensLipschitz,
} from "../shape/swirl-lens";
import {
  SPHERE_INVERSION_GPU_POLE_FLOOR,
  SPHERE_INVERSION_GPU_SLACK,
} from "./surface-sphere-inversion-gpu";
import type { SphereInversionGpuTables } from "./surface-sphere-inversion-gpu";
import {
  SPHERE_INVERSION_STEP_SCALE,
  sphereInversionGenerationSlots,
} from "../shape/sphere-inversion";
import { radiusBandInvRange, slabSupported4 } from "./surface-de-4d";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { ResolvedTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";

import {
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_BYTES,
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_LENS4_POST_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS_SPHERE_INV_BYTES,
  SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_TRAP_BYTES,
  SURFACE_GPU_TILING_BYTES,
  SURFACE_GPU_MAP4_VEC4,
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
import {
  type SurfaceGpuGroundPlane,
  writeGroundPlane,
  writeShapeTrap,
} from "./surface-de-gpu-pack";

/** Per-frame 4D view for `core: "affine4"` — the same (rotor, w0,
 * sliceHalfW) triple `setSurfaceView4` receives: `rotor` is the
 * ROW-MAJOR pose rotor (`fourDView.matrix()`'s output), and the packer
 * stores its TRANSPOSE — the world→attractor rotation the body applies
 * — as the rotorInv rows (the exact `setSurfaceView4` dance); `w0` and
 * `sliceHalfW` are LITERAL world w (rotor4.ts's `wSupport` conversion
 * happens before this seam). */
export interface SurfaceGpu4View {
  rotor: ArrayLike<number>;
  w0: number;
  sliceHalfW: number;
}

/**
 * Pack the params uniform for the AFFINE4 core. The
 * frozen block carries the 4D session's marching quantities with two
 * core-specific meanings: `boundCenter` packs the ORIGIN (the 4D oracle
 * is origin-anchored by construction — `buildSurfaceDE4`'s probe) and
 * `visibleRadius` packs the SLICE-ADJUSTED sliceVisR — the slab's
 * widest 3D shadow, `surface-material-4d-glsl-march.ts`'s march gate — so the
 * shared march entry's sphere gate is the 4D GLSL's, textually
 * unchanged; repacked per pass, which is what keeps it live as the
 * rotor/slice move. The 208.. tail is the 4D variant block (layout
 * contract in the module doc): rotorInv/stepBack4/final4M as row-vec4
 * quartets holding the ROW-MAJOR bytes of the matrix the body applies,
 * the affine final lens packing identity/1 when absent (the 3D finalM
 * rows always pack identity here — the 4D lens rides the tail alone).
 * `slowestSigma`/`stepCos` pack benign 1s the body never reads (no
 * footprint cap, no (cos, sin) sector step — the escape packer's
 * never-uninitialized convention), and a nonzero `footprint` THROWS:
 * the 4D oracle takes no footprint argument, and the app path always
 * passes 0.
 *
 * A `foldFinal` DE APPENDS the lens4 block and returns
 * {@link SURFACE_GPU_PARAMS4_LENS_BYTES} bytes — the 4D twin of the 3D
 * packer's 208..271 lens block, one dimension up: `invM` as four
 * row-vec4s, `invT`, then `(foldKind, invW, absW, sigmaMin)` in the GLSL
 * `uLensParams` order. Without one the buffer is the 432-byte block
 * unchanged, byte for byte. The cores' own final4M/final4T slots still
 * pack IDENTITY/0/1 there, because `buildSurfaceDE4` keeps `final` null
 * whenever `foldFinal` is set (3D's invariant one dimension up): the
 * cores run their no-lens arithmetic verbatim and the wrapper alone
 * applies the lens.
 *
 * `balloon` and `groundPlane` append their blocks at
 * the frozen 576 — the 3D packer's frozen-288 pair one dimension up,
 * mutually exclusive by the same throw — and force the lens4 region to be
 * written (zero-filled when there is no lens) so that offset holds
 * whether or not a lens is present. The balloon's `center`/`rho` are 3D
 * quantities in the MARCHED space: the wrapper inverts before the body's
 * rotor lift, which is the 4D lift's slice-then-invert semantics.
 *
 * HOST CONTRACT for that growth: size the uniform buffer from the
 * RETURNED `byteLength` (or from {@link SURFACE_GPU_PARAMS4_LENS_BYTES}
 * whenever `de.foldFinal` is set — the two agree) and generate the
 * kernel with `lens: true` for the same DE. A host that sizes 432
 * unconditionally will fail validation the moment a 4D fold FINAL
 * reaches it, and one that packs the block into a no-lens kernel simply
 * renders without the lens (the struct ends at 432 and never reads it).
 * `src/app/gpu-bench/` already sizes off `byteLength`.
 *
 * A slab query (`sliceHalfW > 0`) THROWS only where the CPU entries
 * refuse one too ({@link slabSupported4}: a swirl final lens or a
 * condensation shape — neither has a point cover in this coordinate
 * frame). Spherefold/mandelbox systems are supported and passed: their
 * slab is answered by the bounded midpoint cover, which the kernel for
 * those systems must be generated with (`slabCover: true`; the exact
 * `slabExt` kernel is for systems {@link slabExact4} accepts, and the
 * callers' pairing is the host contract). Under a FINITE tiling the
 * cover composes through the wall split (`tiling.ts`'s
 * {@link tilingSlabPieces}): the kernel for those systems carries
 * `slabCover: true` AND the tiling, so the split-plus-cover arm is
 * generated beside the baked walls; the lattice arm still refuses (its
 * walls need their own crossing enumeration) and a `slabExt: false`
 * kernel must never be fed a slab for ANY system. The app clamps
 * `sliceHalfW` to 0 for refused sessions.
 */
export function packSurface4GpuParams(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  balloon: { center: Vec3; rho: number; R: number; far: number } | null = null,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const chaos = surfaceChaosWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const tilingInfo = surfaceTilingWireInfo(tiling, 4);
  validateSurfaceLatticeRadius(tilingInfo, de.visibleBoundingRadius);
  validateSurfacePhysicalMapCount(
    de,
    condensation?.emitterCount ?? 0,
    SURFACE_COMPUTE_MAX_MAPS,
  );
  if (balloon && groundPlane) {
    throw new Error(
      "surface-de-gpu: groundPlane+balloon: excluded — the two " +
        "blocks share the frozen offset 576 in 4D exactly as they share " +
        "288 in 3D, and the kernels refuse the pair",
    );
  }
  if (balloon && tilingInfo?.kind === "lattice") {
    throw new Error(
      "surface-de-gpu: lattice tiling+balloon is excluded — the infinite " +
        "set has no finite enclosing ball for inversion",
    );
  }
  if (tilingInfo && view4.sliceHalfW !== 0) {
    if (tilingInfo.kind === "lattice") {
      throw new Error(
        "surface-de-gpu: lattice tiling+4D slab is excluded — the " +
          "affine-A1 product's walls need their own crossing enumeration " +
          "and bounded work; tiled lattice 4D sessions run slice 0",
      );
    }
    if (!slabSupported4(de)) {
      throw new Error(
        "surface-de-gpu: slab queries are refused for a swirl final lens " +
          "or condensation shape, tiled or not — clamp sliceHalfW to 0 " +
          "for this system (slabSupported4)",
      );
    }
  }
  if ((run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: the affine4 core has no cone-footprint depth cap " +
        "(the 4D oracle takes no footprint argument; hosts pass 0)",
    );
  }
  if (view4.sliceHalfW > 0 && !slabSupported4(de)) {
    throw new Error(
      "surface-de-gpu: slab queries are refused for a swirl final lens or " +
        "condensation shape — clamp sliceHalfW to 0 for this system " +
        "(slabSupported4)",
    );
  }
  const lens4 = de.foldFinal;
  const lens4PostM = lens4?.postInvM ?? null;
  const lens4PostT = lens4?.postInvT ?? null;
  if ((lens4PostM === null) !== (lens4PostT === null)) {
    throw new Error(
      "surface-de-gpu: a 4D foldFinal post inverse must carry both matrix and translation",
    );
  }
  const lens4Post = lens4PostM !== null;
  // The appended blocks force the lens4 region to exist (zero-filled
  // without a lens), which is what keeps their own offset at 576 for
  // every 4D core — the 3D packer's frozen-288 rule one dimension up.
  const baseBytes = schedule
    ? condensation
      ? balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES
          : SURFACE_GPU_PARAMS4_SCHEDULE_BYTES
    : condensation
      ? balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS4_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_BYTES
          : lens4
            ? SURFACE_GPU_PARAMS4_LENS_BYTES
            : chaos
              ? SURFACE_GPU_PARAMS4_LENS_BYTES
              : SURFACE_GPU_PARAMS4_BYTES;
  const buf = new ArrayBuffer(
    baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0) +
      (lens4Post ? SURFACE_GPU_LENS4_POST_BYTES : 0),
  );
  const view = new DataView(buf);
  const rootBound = schedule ? de.schedule?.bounds[0] : undefined;
  view.setFloat32(12, rootBound?.radius ?? de.boundingRadius, true);
  view.setFloat32(16, rootBound?.escapeRadius ?? de.escapeRadius, true);
  view.setFloat32(20, de.stepScale, true);
  const minW = Math.max(Math.abs(view4.w0) - view4.sliceHalfW, 0);
  const visR = de.visibleBoundingRadius;
  view.setFloat32(24, Math.sqrt(Math.max(visR * visR - minW * minW, 0)), true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, de.symmetry.order, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, de.maps.length, true);
  view.setUint32(
    52,
    condensationTraversalDepth(de, run.maxDepth ?? de.maxDepth),
    true,
  );
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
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
  // line. The 4D cores' shade path reads it through the same shared
  // shadeRays fn as the 3D cores.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The 4D variant tail. rotorInv rows are the TRANSPOSE of the
  // row-major pose rotor — row i of Mᵀ is column i of M — the one real
  // transpose in the pipeline; stepBack4 and final4M are applied
  // row-major by the oracle already, so their rows pack sequentially.
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  const sb = de.symmetry.stepBack;
  for (let i = 0; i < 16; i++) {
    view.setFloat32(272 + i * 4, sb[i], true);
  }
  const f = de.final;
  const fm = f ? f.invM : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) {
    view.setFloat32(336 + i * 4, fm[i], true);
  }
  const ft = f ? f.invT : [0, 0, 0, 0];
  view.setFloat32(400, ft[0], true);
  view.setFloat32(404, ft[1], true);
  view.setFloat32(408, ft[2], true);
  view.setFloat32(412, ft[3], true);
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(420, view4.sliceHalfW, true);
  view.setFloat32(424, f ? f.sigmaMin : 1, true);
  // The FULL 4D visible radius — the height color source's
  // slice-invariant normalizer (the frozen visibleRadius slot carries
  // the slice-ADJUSTED march gate above), and descendLens4's visible
  // ball.
  view.setFloat32(428, de.visibleBoundingRadius, true);
  // Radius-ramp band: center + minD + the core's ONE
  // inverse-range definition (shared with the GLSL packer), so the
  // radius color source maps the visible set's own [minD, maxD] onto
  // the whole ramp the way buildColors4's radius mode does.
  const band = de.radiusBand;
  view.setFloat32(432, band.center[0], true);
  view.setFloat32(436, band.center[1], true);
  view.setFloat32(440, band.center[2], true);
  view.setFloat32(444, band.center[3], true);
  view.setFloat32(448, band.minD, true);
  view.setFloat32(452, radiusBandInvRange(band), true);
  // The appended lens4 block, present exactly when the
  // DE carries a fold FINAL (a no-lens 4D kernel's struct ends at 464 and
  // never reads past it, so its buffer simply stops here). Same row-major
  // convention as every other 4D matrix on this wire, and the tail vec4f
  // is the GLSL uLensParams order (kind, invW, absW, sigmaMin), so the
  // wrapper reads like descendLens4 line for line.
  if (lens4) {
    for (let i = 0; i < 16; i++) {
      view.setFloat32(464 + i * 4, lens4.invM[i], true);
    }
    view.setFloat32(528, lens4.invT[0], true);
    view.setFloat32(532, lens4.invT[1], true);
    view.setFloat32(536, lens4.invT[2], true);
    view.setFloat32(540, lens4.invT[3], true);
    view.setFloat32(544, lens4.foldKind, true);
    view.setFloat32(548, lens4.invW, true);
    view.setFloat32(552, lens4.absW, true);
    view.setFloat32(556, lens4.sigmaMin, true);
    // The 4D lens fold's authored lengths, the 3D `lensFold`
    // quartet at this block's own offset.
    view.setFloat32(
      560,
      lens4.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensRadius(lens4.swirlRadius)
        : lens4.foldRadii.minR,
      true,
    );
    view.setFloat32(
      564,
      lens4.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensLipschitz(lens4.swirlRadius, lens4.swirlLipschitz)
        : lens4.foldRadii.fixedR,
      true,
    );
    view.setFloat32(
      568,
      lens4.foldKind === SURFACE_LENS_SWIRL ? 0 : lens4.foldRadii.wall,
      true,
    );
    view.setFloat32(572, lens4.postSigmaMin, true);
  }
  // The balloon/plane shared block at 576, the 3D packer's frozen
  // 288 one dimension up. The lens4 region above stays zero-filled when
  // there is no lens, which is exactly what a balloon/plane 4D kernel's
  // unconditionally-declared struct members read.
  if (balloon) {
    writeVec3(view, 576, balloon.center);
    view.setFloat32(588, balloon.rho, true);
    view.setFloat32(592, balloon.R, true);
    view.setFloat32(596, balloon.far, true);
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  if (condensation) {
    writeCondensationBlock(
      view,
      balloon ? 608 : groundPlane ? 624 : 576,
      condensation,
    );
  }
  if (schedule) {
    const scheduleOffset = condensation
      ? balloon
        ? 624
        : groundPlane
          ? 640
          : 592
      : balloon
        ? 608
        : groundPlane
          ? 624
          : 576;
    writeSurfaceScheduleBlock(view, scheduleOffset, schedule, 4);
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
  if (lens4Post) {
    const postOffset =
      baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0);
    const pm = lens4PostM;
    for (let i = 0; i < 16; i++) {
      view.setFloat32(postOffset + i * 4, pm[i], true);
    }
    const pt = lens4PostT!;
    for (let i = 0; i < 4; i++) {
      view.setFloat32(postOffset + 64 + i * 4, pt[i], true);
    }
  }
  return buf;
}

/** {@link writeGroundPlane}'s 4D twin — the same block at the 4D cores'
 * own shared offset. Two writers rather than one offset
 * argument, so each dimension's frozen offset is a literal a reader can
 * check against the module doc. */
export function writeGroundPlane4(
  view: DataView,
  gp: SurfaceGpuGroundPlane,
): void {
  view.setFloat32(576, gp.y, true);
  view.setFloat32(580, gp.fadeStart, true);
  view.setFloat32(584, gp.fadeEnd, true);
  view.setFloat32(588, gp.ballRadius, true);
  writeVec3(view, 592, gp.ballCenter);
  writeVec3(view, 608, gp.albedo);
}

/**
 * Pack the params uniform for the ESCAPE4 core — the 3D escape
 * packer and the 4D one crossed, which is what this core is.
 *
 * From the escape packer: the bailout ball in `boundingRadius`,
 * {@link ESCAPE_STEP_SCALE}, the LINK COUNT in `mapCount`, `maxDepth` as
 * the orbit's PASS budget, and `symOrder`/`symPlane` carrying the
 * query-space wedge fold — with `symPlane` in {@link SYM_PLANE_CODE4}'s
 * six-plane code rather than the descents' collapsed one, because the
 * fold picks its two axes by name. `escapeRadius` (16) packs the ORBIT
 * BAILOUT, not the outer sphere: the value body's per-step test reads it,
 * and the chain twist grows `boundingRadius` by its offset's length.
 *
 * From the 4D packer: the rotor rows, `w0`, and the slice-ADJUSTED
 * `visibleRadius` so the shared march entry's sphere gate is textually
 * unchanged. `sliceHalfW` packs 0 — a forward orbit cannot thread a
 * segment ({@link import("./escape-de-4d").estimateEscapeDistance4}), so
 * a nonzero one THROWS rather than rendering a slab it cannot bound;
 * `stepBack4` and `final4M`/`final4T` pack IDENTITY (no sector sweep, no
 * lens), and the radius band packs `(0, 0, 1/visRadius4)` so the radius
 * colour ramp is `|q4|` over the bailout ball — an escape chain has no
 * probe-fit band.
 *
 * The 464..575 VARIANT block holds the CHAIN-LEVEL word — `esc4Params.x`
 * the estimate form, `esc4Params.y` the twist on-flag — and, when the
 * twist is live, its SO(4) rows + offset at 480..559, the lens4 block's
 * region behind the word (560..575 stays pad). It is sized to the lens4
 * block ({@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES}) so the shared plane
 * block below lands at 576 for every 4D core.
 */
export function packEscape4GpuParams(
  de: EscapeDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const tilingInfo = surfaceTilingWireInfo(tiling, 4);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the escape4 core takes no slab — a forward orbit " +
        "cannot thread a segment (escape-de-4d.ts's NO SLAB paragraph); " +
        "clamp sliceHalfW to 0 for this session",
    );
  }
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS4_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS4_PLANE_BYTES
      : SURFACE_GPU_PARAMS4_ESCAPE_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  // The ORBIT BAILOUT — ESCAPE_TIME_RADIUS — not the outer sphere: the
  // value body's per-step escape test reads this lane, and the chain
  // twist grows R by its offset's length (the 3D escape packer's rule).
  view.setFloat32(16, ESCAPE_TIME_RADIUS, true);
  view.setFloat32(20, ESCAPE_STEP_SCALE, true);
  // The slice-adjusted marching ball: |(p, w0)| <= R implies |p| <= this,
  // the affine4 packer's own line at sliceHalfW 0.
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(R * R - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, de.symmetryOrder, true);
  view.setUint32(44, SYM_PLANE_CODE4[de.symmetryPlane], true);
  view.setUint32(48, de.links.length, true);
  view.setUint32(52, run.maxDepth ?? ESCAPE_TIME_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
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
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  // The CHAIN-LEVEL word: .x the estimate form (the one live word this
  // block has carried since the chain reached the mirrors), .y the chain
  // twist's on-flag.
  view.setFloat32(464, de.logEstimate ? 1 : 0, true);
  view.setFloat32(468, de.twistM !== null ? 1 : 0, true);
  if (de.twistM !== null && de.twistB !== null) {
    // The chain twist's SO(4) rows + offset, riding the lens4 block's
    // region at 480..559 (the packer doc names the layout; 560..575
    // stays pad). Row-major rows, applied per link as
    // v <- R(f(v) + q + off).
    const m = de.twistM;
    const b = de.twistB;
    for (let i = 0; i < 4; i++) {
      view.setFloat32(480 + i * 16, m[i * 4], true);
      view.setFloat32(484 + i * 16, m[i * 4 + 1], true);
      view.setFloat32(488 + i * 16, m[i * 4 + 2], true);
      view.setFloat32(492 + i * 16, m[i * 4 + 3], true);
    }
    for (let i = 0; i < 4; i++) {
      view.setFloat32(544 + i * 4, b[i], true);
    }
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  // The trap's live block at the frozen 624 — past the plane region, which
  // stays zero-filled when there is no floor (a block at 576 would land
  // INSIDE it: the lens4Fold corruption's shape, one append later).
  if (shapeTrap) {
    writeShapeTrap(view, 624, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}

/**
 * Pack the ESCAPE4 core's formula CHAIN into the `GpuMap4` layout —
 * {@link packEscapeGpuMaps} one dimension up, and the same
 * two divergences from the descent lanes: `p0` is the
 * (kind, w, derivGrowth, 0) quartet rather than the descent's sigma set,
 * and `fold` carries the SQUARED sphere radii the forward orbit's
 * `fR²/clamp(r², mR², fR²)` wants. Every other lane is zero — the same
 * "one layout, lanes a core may ignore" contract the 4D descent cores
 * already ride.
 */
export function packEscape4GpuMaps(de: EscapeDE4): Float32Array {
  const out = new Float32Array(
    de.links.length * SURFACE_GPU_MAP4_VEC4 * 4 || SURFACE_GPU_MAP4_VEC4 * 4,
  );
  de.links.forEach((link, j) => {
    const base = j * SURFACE_GPU_MAP4_VEC4 * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = link.m[i];
    }
    out[base + 16] = link.t[0];
    out[base + 17] = link.t[1];
    out[base + 18] = link.t[2];
    out[base + 19] = link.t[3];
    out[base + 20] = link.kind;
    out[base + 21] = link.w;
    out[base + 22] = link.derivGrowth;
    out[base + 32] = link.minRadius2;
    out[base + 33] = link.fixedRadius2;
    out[base + 34] = link.boxLimit;
    // The link's own POST-AFFINE, read FORWARD by the kernel's
    // linkPostForward4 — IDENTITY/zero when absent (mandatory: an
    // unwritten lane would collapse the orbit to the query point).
    if (link.postM !== null && link.postT !== null) {
      for (let i = 0; i < 16; i++) {
        out[base + 36 + i] = link.postM[i];
      }
      out[base + 52] = link.postT[0];
      out[base + 53] = link.postT[1];
      out[base + 54] = link.postT[2];
      out[base + 55] = link.postT[3];
    } else {
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    }
  });
  return out;
}

/** The frozen 0..207 block both sphere-inversion packers share: the
 * origin-centred bounding ball, step scale 1, no kaleidoscope, the GENERATION
 * SLOT count (`sphereInversionGenerationSlots(D)` = D + 3) in `mapCount` and
 * the depth in `maxDepth` (the kernel reads its depth from `siCounts.z`, so a
 * preview tier's `run.maxDepth` cannot change the object — the construction is
 * create-time). `mapCount`'s ONE reader in these cores is the shared shade
 * entry's `firstChoice` slot clamp — the estimator reads `siCounts` — and the
 * hit-info's `firstChoice` is the word length, so the clamp must cover every
 * generation slot the host packs; the generator count would clamp oct6 at
 * depth 8 to six hues where Points and the GLSL arm show eleven. The hit
 * acceptance floor is
 * CLAMPED to at least the f32 slack (decision 4): the kernel zeroes a bound
 * below the slack, so an acceptance below it would stall rays at deep zoom. */
function writeSphereInversionFrozen(
  view: DataView,
  gpu: SphereInversionGpuTables,
  run: SurfaceGpuRunParams,
  visibleRadius: number,
): void {
  const R = gpu.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHERE_INVERSION_STEP_SCALE, true);
  view.setFloat32(24, visibleRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(48, sphereInversionGenerationSlots(gpu.depth), true);
  view.setUint32(52, gpu.depth, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    Math.max(
      R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
      SPHERE_INVERSION_GPU_SLACK,
    ),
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
  view.setFloat32(204, run.fogDensity ?? 1, true);
}

/** The sphere-inversion header at `base`: siCounts (n, s, D, s + n − 1),
 * siRadii (r, r², pole floor², slack) and siFlags (uniformUnit, 0, 0, 0).
 * The pole floor is RELATIVE (the kernel compares `|x − c|² <= floor²·r²`),
 * as the CPU's is. */
function writeSphereInversionHeader(
  view: DataView,
  base: number,
  gpu: SphereInversionGpuTables,
): void {
  view.setUint32(base, gpu.generatorCount, true);
  view.setUint32(base + 4, gpu.seedCount, true);
  view.setUint32(base + 8, gpu.depth, true);
  view.setUint32(base + 12, gpu.termStride, true);
  view.setFloat32(base + 16, gpu.uniformRadius, true);
  view.setFloat32(base + 20, gpu.uniformRadius * gpu.uniformRadius, true);
  view.setFloat32(base + 24, SPHERE_INVERSION_GPU_POLE_FLOOR ** 2, true);
  view.setFloat32(base + 28, SPHERE_INVERSION_GPU_SLACK, true);
  view.setUint32(base + 32, gpu.uniformUnit ? 1 : 0, true);
}

/**
 * Pack the params uniform for `core: "sphereInv"` (docs/sphere-inversion-gpu.md
 * section 3): the frozen block as {@link writeSphereInversionFrozen}, the
 * header at 208, zero pad through 287, and the ground-plane block at the
 * frozen 288 when given. The tables ride the maps binding
 * (`packSphereInversionGpuTables`). Throws for 4D tables.
 */
export function packSphereInversionGpuParams(
  gpu: SphereInversionGpuTables,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (gpu.dim !== 3) {
    throw new Error(
      "surface-de-gpu: packSphereInversionGpuParams needs 3D tables",
    );
  }
  const buf = new ArrayBuffer(
    groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_SPHERE_INV_BYTES,
  );
  const view = new DataView(buf);
  writeSphereInversionFrozen(view, gpu, run, gpu.boundingRadius);
  writeSphereInversionHeader(view, 208, gpu);
  if (groundPlane) writeGroundPlane(view, groundPlane);
  return buf;
}

/**
 * Pack the params uniform for `core: "sphereInv4"`: the escape4 packer's 4D
 * tail (rotor rows live, stepBack4/final4 identity, `w0` live, the frozen
 * `visibleRadius` slice-adjusted while `visRadius4` keeps the full radius so
 * HEIGHT does not swim with the slice, the RADIUS band `(origin, 0, 1/R)`),
 * the header at 464, zero pad through 575, and the ground-plane block at the
 * frozen 576 when given. THROWS on a nonzero slab: the CPU estimator refuses
 * `halfExtent` (sphere-inversion-de-4d.ts's NO SLAB paragraph).
 */
export function packSphereInversion4GpuParams(
  gpu: SphereInversionGpuTables,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (gpu.dim !== 4) {
    throw new Error(
      "surface-de-gpu: packSphereInversion4GpuParams needs 4D tables",
    );
  }
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the sphereInv4 core takes no slab — a thick slice " +
        "has no certified sphere-inversion estimator; hold sliceHalfW at 0",
    );
  }
  const buf = new ArrayBuffer(
    groundPlane
      ? SURFACE_GPU_PARAMS4_PLANE_BYTES
      : SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
  );
  const view = new DataView(buf);
  const R = gpu.boundingRadius;
  const w = Math.abs(view4.w0);
  writeSphereInversionFrozen(
    view,
    gpu,
    run,
    Math.sqrt(Math.max(R * R - w * w, 0)),
  );
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  writeSphereInversionHeader(view, 464, gpu);
  if (groundPlane) writeGroundPlane4(view, groundPlane);
  return buf;
}
