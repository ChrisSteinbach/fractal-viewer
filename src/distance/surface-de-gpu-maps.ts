import type { SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";

import {
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_MAP_STATE_STRIDE_VEC4,
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_MAP4_STATE_STRIDE_VEC4,
  SURFACE_COMPUTE_MAX_MAPS,
} from "./surface-de-gpu-layout";
import {
  surfaceScheduleWireInfo,
  validateSurfacePhysicalMapCount,
  condensationWireInfo,
} from "./surface-de-gpu-wire";

/** Packer options shared by the 3D and 4D map packers. */
export interface SurfaceGpuMapPackOptions {
  /** Append the per-map STATE-BOUND lane (`stateBound`) to every record
   * (maps, schedule suffixes, condensation emitters — zero for the latter
   * two, which carry no bounds). Pass this exactly when the kernel that
   * binds the buffer was generated with {@link
   * SurfaceGpuKernelOptions.stateBounds}: the lane presence IS the record
   * stride, so a mismatch reads every lane as garbage. Absent/false
   * reproduces the pre-lane bytes value for value. */
  stateBounds?: boolean;
}

/** Pack the per-map storage array (layout contract above). */
export function packSurfaceGpuMaps(
  de: SurfaceDE,
  options: SurfaceGpuMapPackOptions = {},
): Float32Array {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const emitterCount = condensation?.emitterCount ?? 0;
  validateSurfacePhysicalMapCount(de, emitterCount, SURFACE_COMPUTE_MAX_MAPS);
  const scheduleMapCount = schedule?.mapCount ?? 0;
  const stride = options.stateBounds
    ? SURFACE_GPU_MAP_STATE_STRIDE_VEC4
    : SURFACE_GPU_MAP_VEC4;
  const out = new Float32Array(
    (de.maps.length + scheduleMapCount + emitterCount) * stride * 4 ||
      stride * 4,
  );
  de.maps.forEach((m, j) => {
    const base = j * stride * 4;
    out[base + 0] = m.invM[0];
    out[base + 1] = m.invM[1];
    out[base + 2] = m.invM[2];
    out[base + 3] = m.invT[0];
    out[base + 4] = m.invM[3];
    out[base + 5] = m.invM[4];
    out[base + 6] = m.invM[5];
    out[base + 7] = m.invT[1];
    out[base + 8] = m.invM[6];
    out[base + 9] = m.invM[7];
    out[base + 10] = m.invM[8];
    out[base + 11] = m.invT[2];
    out[base + 12] = m.sigmaMin;
    out[base + 13] = m.foldInvW;
    out[base + 14] = m.foldSigma;
    out[base + 15] = m.foldKind;
    out[base + 16] = m.bnbDir[0];
    out[base + 17] = m.bnbDir[1];
    out[base + 18] = m.bnbDir[2];
    out[base + 19] = m.invTNorm;
    out[base + 20] = m.invMSigmaMin;
    if (m.rootHidden === true) out[base + 21] = 1;
    // fold = the map's three AUTHORED lengths. Absent fields
    // resolved to the classic set by `resolveFoldRadii` long before here,
    // so a plain-affine slot carries (0.5, 1, 1) and never reads them.
    out[base + 24] = m.foldRadii.minR;
    out[base + 25] = m.foldRadii.fixedR;
    out[base + 26] = m.foldRadii.wall;
    out[base + 27] = m.postSigmaMin;
    // The map's own POST-AFFINE inverse (the un-post stage): row xyz with
    // the translation in .w. IDENTITY/zero when the map authors none —
    // the kernel's unconditional apply is value-exact.
    if (m.postInvM !== null && m.postInvT !== null) {
      const pm = m.postInvM;
      for (let r = 0; r < 3; r++) {
        out[base + 28 + r * 4] = pm[r * 3];
        out[base + 28 + r * 4 + 1] = pm[r * 3 + 1];
        out[base + 28 + r * 4 + 2] = pm[r * 3 + 2];
        out[base + 28 + r * 4 + 3] = m.postInvT[r];
      }
    } else {
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    }
    if (options.stateBounds) {
      const sb = m.stateBoundCenter;
      const lane = base + SURFACE_GPU_MAP_VEC4 * 4;
      out[lane] = sb === undefined ? 0 : sb[0];
      out[lane + 1] = sb === undefined ? 0 : sb[1];
      out[lane + 2] = sb === undefined ? 0 : sb[2];
      out[lane + 3] = m.stateBoundRadius ?? 0;
    }
  });
  if (schedule) {
    const scheduleMaps = de.schedule?.maps ?? [];
    scheduleMaps.forEach((raw, j) => {
      const m = raw;
      const base = (de.maps.length + j) * stride * 4;
      out[base + 0] = m.invM[0];
      out[base + 1] = m.invM[1];
      out[base + 2] = m.invM[2];
      out[base + 3] = m.invT[0];
      out[base + 4] = m.invM[3];
      out[base + 5] = m.invM[4];
      out[base + 6] = m.invM[5];
      out[base + 7] = m.invT[1];
      out[base + 8] = m.invM[6];
      out[base + 9] = m.invM[7];
      out[base + 10] = m.invM[8];
      out[base + 11] = m.invT[2];
      out[base + 12] = m.sigmaMin;
      // B is an affine-only alphabet. The fold lanes stay zero even if a
      // hand-built object carries stray fields, so the shader cannot fan it.
      out[base + 15] = 0;
      out[base + 24] = m.foldRadii?.minR ?? 0.5;
      out[base + 25] = m.foldRadii?.fixedR ?? 1;
      out[base + 26] = m.foldRadii?.wall ?? 1;
      out[base + 27] = 1;
      // B is affine-only by the document rule: its post stage stays
      // identity (the value-exact "no post" apply).
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    });
  }
  de.condensation?.emitters.forEach((emitter, j) => {
    if (!condensation) return;
    const base = (de.maps.length + scheduleMapCount + j) * stride * 4;
    out[base + 0] = emitter.invM[0];
    out[base + 1] = emitter.invM[1];
    out[base + 2] = emitter.invM[2];
    out[base + 3] = emitter.invT[0];
    out[base + 4] = emitter.invM[3];
    out[base + 5] = emitter.invM[4];
    out[base + 6] = emitter.invM[5];
    out[base + 7] = emitter.invT[1];
    out[base + 8] = emitter.invM[6];
    out[base + 9] = emitter.invM[7];
    out[base + 10] = emitter.invM[8];
    out[base + 11] = emitter.invT[2];
    out[base + 12] = emitter.sigmaMin;
    out[base + 13] = emitter.shadeIndex;
    out[base + 14] = emitter.shadeIndex - de.maps.length;
    if (emitter.rootHidden === true) out[base + 21] = 1;
    out[base + 27] = 1;
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    out[base + 28] = 1;
    out[base + 32 + 1] = 1;
    out[base + 36 + 2] = 1;
  });
  return out;
}

/**
 * Write one opacity state's root-visibility flags (`surface-opacity.ts`)
 * into an already packed maps array, in place: `hidden` is per physical
 * slot, the order both packers lay records in. The lane is the one they set
 * from `rootHidden`, and every other float of the array stays as packed.
 */
export function writeSurfaceGpuRootHidden(
  maps: Float32Array,
  hidden: readonly boolean[],
  dimension: 3 | 4,
): void {
  if (hidden.length === 0) return;
  const stride = maps.length / hidden.length;
  const lane = dimension === 3 ? 21 : 30;
  hidden.forEach((hides, slot) => {
    maps[slot * stride + lane] = hides ? 1 : 0;
  });
}

/** Pack the per-map storage array for the 4D cores (`core: "affine4"` /
 * `core: "fold4"`; layout contract above): invM rows row-major, then
 * invT, then the p0/bnb/p1 parameter lanes. ONE layout for both cores —
 * the fold lanes ride along inert under "affine4" exactly as they do for
 * the 3D "affine" core. Pads to one zero stride when empty, like
 * {@link packSurfaceGpuMaps}. */
export function packSurfaceGpuMaps4(
  de: SurfaceDE4,
  options: SurfaceGpuMapPackOptions = {},
): Float32Array {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const emitterCount = condensation?.emitterCount ?? 0;
  validateSurfacePhysicalMapCount(de, emitterCount, SURFACE_COMPUTE_MAX_MAPS);
  const scheduleMapCount = schedule?.mapCount ?? 0;
  const stride = options.stateBounds
    ? SURFACE_GPU_MAP4_STATE_STRIDE_VEC4
    : SURFACE_GPU_MAP4_VEC4;
  const out = new Float32Array(
    (de.maps.length + scheduleMapCount + emitterCount) * stride * 4 ||
      stride * 4,
  );
  de.maps.forEach((m, j) => {
    const base = j * stride * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = m.invM[i];
    }
    out[base + 16] = m.invT[0];
    out[base + 17] = m.invT[1];
    out[base + 18] = m.invT[2];
    out[base + 19] = m.invT[3];
    // p0 = the 3D lane order (sigmaMin, foldInvW, foldSigma, foldKind),
    // so the fold4 kernel's decode is the 3D one's text.
    out[base + 20] = m.sigmaMin;
    out[base + 21] = m.foldInvW;
    out[base + 22] = m.foldSigma;
    out[base + 23] = m.foldKind;
    // bnb/p1 — stage-2 branch-and-bound data, read by the covered fold4
    // body's group skip alone (module doc, `slabCover`).
    out[base + 24] = m.bnbDir[0];
    out[base + 25] = m.bnbDir[1];
    out[base + 26] = m.bnbDir[2];
    out[base + 27] = m.bnbDir[3];
    out[base + 28] = m.invTNorm;
    out[base + 29] = m.invMSigmaMin;
    if (m.rootHidden === true) out[base + 30] = 1;
    // The 3D `fold` lane one dimension up — SAME three lengths, because
    // `SurfaceFoldRadii` is shared by the two oracles (two copies
    // of "what does an absent field mean" is how a 3D system and its 4D
    // lift start rendering different objects).
    out[base + 32] = m.foldRadii.minR;
    out[base + 33] = m.foldRadii.fixedR;
    out[base + 34] = m.foldRadii.wall;
    out[base + 35] = m.postSigmaMin;
    // The map's own POST-AFFINE inverse (the un-post stage, 4 rows +
    // translation at the struct's appended tail). IDENTITY/zero when the
    // map authors none — the kernel's unconditional apply is value-exact.
    if (m.postInvM !== null && m.postInvT !== null) {
      for (let i = 0; i < 16; i++) {
        out[base + 36 + i] = m.postInvM[i];
      }
      out[base + 52] = m.postInvT[0];
      out[base + 53] = m.postInvT[1];
      out[base + 54] = m.postInvT[2];
      out[base + 55] = m.postInvT[3];
    } else {
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    }
    if (options.stateBounds) {
      const sb = m.stateBoundCenter;
      const lane = base + SURFACE_GPU_MAP4_VEC4 * 4;
      out[lane] = sb === undefined ? 0 : sb[0];
      out[lane + 1] = sb === undefined ? 0 : sb[1];
      out[lane + 2] = sb === undefined ? 0 : sb[2];
      out[lane + 3] = sb === undefined ? 0 : sb[3];
      out[lane + 4] = m.stateBoundRadius ?? 0;
    }
  });
  if (schedule) {
    const scheduleMaps = de.schedule?.maps ?? [];
    scheduleMaps.forEach((raw, j) => {
      const m = raw;
      const base = (de.maps.length + j) * stride * 4;
      for (let i = 0; i < 16; i++) {
        out[base + i] = m.invM[i];
      }
      out[base + 16] = m.invT[0];
      out[base + 17] = m.invT[1];
      out[base + 18] = m.invT[2];
      out[base + 19] = m.invT[3];
      out[base + 20] = m.sigmaMin;
      out[base + 23] = 0;
      out[base + 32] = m.foldRadii?.minR ?? 0.5;
      out[base + 33] = m.foldRadii?.fixedR ?? 1;
      out[base + 34] = m.foldRadii?.wall ?? 1;
      out[base + 35] = 1;
      // B is affine-only by the document rule: its post stage stays
      // identity (the value-exact "no post" apply).
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    });
  }
  de.condensation?.emitters.forEach((emitter, j) => {
    if (!condensation) return;
    const base = (de.maps.length + scheduleMapCount + j) * stride * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = emitter.invM[i];
    }
    out[base + 16] = emitter.invT[0];
    out[base + 17] = emitter.invT[1];
    out[base + 18] = emitter.invT[2];
    out[base + 19] = emitter.invT[3];
    out[base + 20] = emitter.sigmaMin;
    out[base + 21] = emitter.shadeIndex;
    out[base + 22] = emitter.shadeIndex - de.maps.length;
    if (emitter.rootHidden === true) out[base + 30] = 1;
    out[base + 35] = 1;
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    out[base + 36] = 1;
    out[base + 36 + 5] = 1;
    out[base + 36 + 10] = 1;
    out[base + 36 + 15] = 1;
  });
  return out;
}
