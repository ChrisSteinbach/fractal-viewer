import {
  SURFACE_CHAOS_WILDCARD,
  foldBranchCount,
  stepSector,
  surfaceChaosAllows,
  surfaceRootHides,
} from "./surface-de-query";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceNativeCarrierSample } from "../look/surface-pattern";
import type { Vec3 } from "../shape/vec";

/**
 * The 3D native-trap carriers, the CPU oracle of the surface shaders'
 * pattern trajectories: the affine width-4 ladder and the fold shader's
 * greedy path. The builder calibrates its patterns with them.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

export type SurfaceNativeCarrierContext = Pick<
  SurfaceDE,
  | "maps"
  | "schedule"
  | "chaos"
  | "symmetry"
  | "boundingRadius"
  | "boundCenter"
  | "escapeRadius"
  | "maxDepth"
>;

/** Scratch triple for the native-carrier sector sweep. Calibration runs only
 * during the synchronous DE build, and the public evaluator never re-enters
 * itself, so one module-owned tuple keeps its inner loop allocation-free. */
const NATIVE_CARRIER_SWEEP = [0, 0, 0];

/**
 * Production CPU oracle for the surface shaders' native-trap trajectories.
 * `sourcePoint` is already in the RAW attractor frame: final-transform lenses
 * are deliberately absent from this evaluator. Affine systems mirror the
 * shader's width-4 ladder trajectory; any fold base map selects the fold
 * shader's deliberately greedy width-1 shading path.
 */
export function evaluateSurfaceNativeCarriers(
  de: SurfaceDE,
  sourcePoint: Vec3,
): SurfaceNativeCarrierSample {
  return evaluateSurfaceNativeCarriersRaw(
    de,
    sourcePoint[0],
    sourcePoint[1],
    sourcePoint[2],
  );
}

export function evaluateSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  for (const map of de.maps) {
    if (map.foldKind !== SURFACE_FOLD_NONE) {
      return evaluateFoldSurfaceNativeCarriersRaw(
        de,
        sourceX,
        sourceY,
        sourceZ,
      );
    }
  }
  return evaluateAffineSurfaceNativeCarriersRaw(de, sourceX, sourceY, sourceZ);
}

/** Width-4 affine shading trajectory: the primary chain's rings/sheets see
 * every candidate carried by the top-2 plus rank-3/4 spill ladders. */
function evaluateAffineSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  let rings = 1;
  let sheets = 1;
  const chainX = [sourceX, 0, 0, 0];
  const chainY = [sourceY, 0, 0, 0];
  const chainZ = [sourceZ, 0, 0, 0];
  const chainScale = [1, 1, 1, 1];
  const chainState = [
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
  ];
  const chainLive = [true, false, false, false];
  const key = [1e30, 1e30, 1e30, 1e30];
  const pointX = [0, 0, 0, 0];
  const pointY = [0, 0, 0, 0];
  const pointZ = [0, 0, 0, 0];
  const scale = [1, 1, 1, 1];
  const radius = [0, 0, 0, 0];
  const pointState = [
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
  ];

  for (let depth = 0; depth < de.maxDepth; depth++) {
    if (!chainLive[0] && !chainLive[1] && !chainLive[2] && !chainLive[3]) {
      break;
    }
    key.fill(1e30);
    pointX.fill(0);
    pointY.fill(0);
    pointZ.fill(0);
    scale.fill(1);
    radius.fill(0);

    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;

    for (let chain = 0; chain < 4; chain++) {
      if (!chainLive[chain]) continue;
      const parentScale = chainScale[chain];
      const parentState = chainState[chain];
      let sectorX = chainX[chain];
      let sectorY = chainY[chain];
      let sectorZ = chainZ[chain];
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(
            plane,
            stepCos,
            stepSin,
            sectorX,
            sectorY,
            sectorZ,
            NATIVE_CARRIER_SWEEP,
          );
          sectorX = NATIVE_CARRIER_SWEEP[0];
          sectorY = NATIVE_CARRIER_SWEEP[1];
          sectorZ = NATIVE_CARRIER_SWEEP[2];
        }
        for (const map of levelMaps) {
          if (surfaceRootHides(map, depth, rootDepth)) continue;
          if (
            !inB &&
            !surfaceChaosAllows(de.chaos, parentState, map.stateIndex!)
          ) {
            continue;
          }
          const childState = inB
            ? SURFACE_CHAOS_WILDCARD
            : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          const im = map.invM;
          const it = map.invT;
          // The map's own post-affine inverse — the descent's un-post
          // stage, mirrored so the carrier calibration samples the same
          // geometry the descent estimates.
          let pX = sectorX;
          let pY = sectorY;
          let pZ = sectorZ;
          if (map.postInvM !== null && map.postInvT !== null) {
            const pm = map.postInvM;
            const pt = map.postInvT;
            pX = pm[0] * sectorX + pm[1] * sectorY + pm[2] * sectorZ + pt[0];
            pY = pm[3] * sectorX + pm[4] * sectorY + pm[5] * sectorZ + pt[1];
            pZ = pm[6] * sectorX + pm[7] * sectorY + pm[8] * sectorZ + pt[2];
          }
          const imageX = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
          const imageY = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
          const imageZ = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
          const r = Math.hypot(imageX - bcX, imageY - bcY, imageZ - bcZ);
          const candidateKey = parentScale * (r - R);
          const childScale = parentScale * map.sigmaMin;
          let evictedKey = candidateKey;
          let evictedX = imageX;
          let evictedY = imageY;
          let evictedZ = imageZ;
          let evictedScale = childScale;
          let evictedR = r;
          let evictedState = childState;

          if (candidateKey < key[0]) {
            evictedKey = key[1];
            evictedX = pointX[1];
            evictedY = pointY[1];
            evictedZ = pointZ[1];
            evictedScale = scale[1];
            evictedR = radius[1];
            evictedState = pointState[1];
            key[1] = key[0];
            pointX[1] = pointX[0];
            pointY[1] = pointY[0];
            pointZ[1] = pointZ[0];
            scale[1] = scale[0];
            radius[1] = radius[0];
            pointState[1] = pointState[0];
            key[0] = candidateKey;
            pointX[0] = imageX;
            pointY[0] = imageY;
            pointZ[0] = imageZ;
            scale[0] = childScale;
            radius[0] = r;
            pointState[0] = childState;
          } else if (candidateKey < key[1]) {
            evictedKey = key[1];
            evictedX = pointX[1];
            evictedY = pointY[1];
            evictedZ = pointZ[1];
            evictedScale = scale[1];
            evictedR = radius[1];
            evictedState = pointState[1];
            key[1] = candidateKey;
            pointX[1] = imageX;
            pointY[1] = imageY;
            pointZ[1] = imageZ;
            scale[1] = childScale;
            radius[1] = r;
            pointState[1] = childState;
          }

          if (evictedKey < key[2]) {
            key[3] = key[2];
            pointX[3] = pointX[2];
            pointY[3] = pointY[2];
            pointZ[3] = pointZ[2];
            scale[3] = scale[2];
            radius[3] = radius[2];
            pointState[3] = pointState[2];
            key[2] = evictedKey;
            pointX[2] = evictedX;
            pointY[2] = evictedY;
            pointZ[2] = evictedZ;
            scale[2] = evictedScale;
            radius[2] = evictedR;
            pointState[2] = evictedState;
          } else if (evictedKey < key[3]) {
            key[3] = evictedKey;
            pointX[3] = evictedX;
            pointY[3] = evictedY;
            pointZ[3] = evictedZ;
            scale[3] = evictedScale;
            radius[3] = evictedR;
            pointState[3] = evictedState;
          }
        }
      }
    }

    rings = Math.min(rings, radius[0] / R);
    sheets = Math.min(sheets, Math.abs(pointY[0]) / R);
    for (let chain = 0; chain < 4; chain++) chainLive[chain] = false;
    if (key[0] < 1e29 && radius[0] <= escapeRadius) {
      chainX[0] = pointX[0];
      chainY[0] = pointY[0];
      chainZ[0] = pointZ[0];
      chainScale[0] = scale[0];
      chainState[0] = pointState[0];
      chainLive[0] = true;
    }
    if (key[1] < 1e29 && radius[1] <= escapeRadius) {
      chainX[1] = pointX[1];
      chainY[1] = pointY[1];
      chainZ[1] = pointZ[1];
      chainScale[1] = scale[1];
      chainState[1] = pointState[1];
      chainLive[1] = true;
    }
    if (key[2] < 1e29 && radius[2] <= R) {
      chainX[2] = pointX[2];
      chainY[2] = pointY[2];
      chainZ[2] = pointZ[2];
      chainScale[2] = scale[2];
      chainState[2] = pointState[2];
      chainLive[2] = true;
    }
    if (key[3] < 1e29 && radius[3] <= R) {
      chainX[3] = pointX[3];
      chainY[3] = pointY[3];
      chainZ[3] = pointZ[3];
      chainScale[3] = scale[3];
      chainState[3] = pointState[3];
      chainLive[3] = true;
    }
  }

  return {
    rings: Math.min(1, Math.max(0, rings)),
    sheets: Math.min(1, Math.max(0, sheets)),
  };
}

/** Width-1 fold shading trajectory: strict lowest floored candidate over the
 * complete sector/base-map/fold-branch stream at every level. */
function evaluateFoldSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  let rings = 1;
  let sheets = 1;
  let chX = sourceX;
  let chY = sourceY;
  let chZ = sourceZ;
  let chScale = 1;
  let chFloor = 0;
  let chState = SURFACE_CHAOS_WILDCARD;

  for (let depth = 0; depth < de.maxDepth; depth++) {
    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    let lowestKey = Infinity;
    let lowestR = 0;
    let lowestAbsY = 0;
    let lowestX = 0;
    let lowestY = 0;
    let lowestZ = 0;
    let lowestScale = 1;
    let lowestFloor = 0;
    let lowestState = SURFACE_CHAOS_WILDCARD;
    const parentScale = chScale;
    const parentFloor = chFloor;
    let sectorX = chX;
    let sectorY = chY;
    let sectorZ = chZ;

    for (let k = 0; k < sectorOrder; k++) {
      if (k > 0) {
        stepSector(
          plane,
          stepCos,
          stepSin,
          sectorX,
          sectorY,
          sectorZ,
          NATIVE_CARRIER_SWEEP,
        );
        sectorX = NATIVE_CARRIER_SWEEP[0];
        sectorY = NATIVE_CARRIER_SWEEP[1];
        sectorZ = NATIVE_CARRIER_SWEEP[2];
      }

      for (const map of levelMaps) {
        if (surfaceRootHides(map, depth, rootDepth)) continue;
        if (!inB && !surfaceChaosAllows(de.chaos, chState, map.stateIndex!)) {
          continue;
        }
        const im = map.invM;
        const it = map.invT;
        // The map's own post-affine inverse — the descent's un-post stage,
        // mirrored so the fold-carrier calibration samples the same
        // geometry the fold frontier estimates (applied BEFORE the
        // un-weighted u-space point below, exactly the forward map's
        // affine -> variations -> post order read backwards).
        let postX = sectorX;
        let postY = sectorY;
        let postZ = sectorZ;
        if (map.postInvM !== null && map.postInvT !== null) {
          const pm = map.postInvM;
          const pt = map.postInvT;
          postX = pm[0] * sectorX + pm[1] * sectorY + pm[2] * sectorZ + pt[0];
          postY = pm[3] * sectorX + pm[4] * sectorY + pm[5] * sectorZ + pt[1];
          postZ = pm[6] * sectorX + pm[7] * sectorY + pm[8] * sectorZ + pt[2];
        }
        const kind = map.foldKind;
        const branchCount = foldBranchCount(kind);
        const absW = map.foldSigma / map.sigmaMin;
        const regionAbsW =
          map.postInvM === null ? absW : absW * map.postSigmaMin;
        const fr = map.foldRadii;
        const wall = fr.wall;
        const wall2 = 2 * wall;

        let ux = 0;
        let uy = 0;
        let uz = 0;
        let ru = 0;
        let px0 = 0;
        let px1 = 0;
        let px2 = 0;
        let py0 = 0;
        let py1 = 0;
        let py2 = 0;
        let pz0 = 0;
        let pz1 = 0;
        let pz2 = 0;
        let dxUp = 0;
        let dxDn = 0;
        let dyUp = 0;
        let dyDn = 0;
        let dzUp = 0;
        let dzDn = 0;
        let vx = 0;
        let vy = 0;
        let vz = 0;
        let sphereSigma = 1;
        let sphereRegionDistance = 0;

        if (kind !== SURFACE_FOLD_NONE) {
          ux = postX * map.foldInvW;
          uy = postY * map.foldInvW;
          uz = postZ * map.foldInvW;
          if (kind === SURFACE_FOLD_BOXFOLD) {
            px0 = ux;
            px1 = wall2 - ux;
            px2 = -wall2 - ux;
            py0 = uy;
            py1 = wall2 - uy;
            py2 = -wall2 - uy;
            pz0 = uz;
            pz1 = wall2 - uz;
            pz2 = -wall2 - uz;
            dxUp = Math.max(ux - wall, 0);
            dxDn = Math.max(-wall - ux, 0);
            dyUp = Math.max(uy - wall, 0);
            dyDn = Math.max(-wall - uy, 0);
            dzUp = Math.max(uz - wall, 0);
            dzDn = Math.max(-wall - uz, 0);
          } else {
            ru = Math.hypot(ux, uy, uz);
          }
        }

        for (let branch = 0; branch < branchCount; branch++) {
          let preX: number;
          let preY: number;
          let preZ: number;
          let branchSigma: number;
          let branchRegionDistance = 0;

          if (kind === SURFACE_FOLD_NONE) {
            preX = postX;
            preY = postY;
            preZ = postZ;
            branchSigma = map.sigmaMin;
          } else {
            if (
              kind === SURFACE_FOLD_SPHEREFOLD ||
              (kind === SURFACE_FOLD_MANDELBOX && branch % 27 === 0)
            ) {
              const piece =
                kind === SURFACE_FOLD_SPHEREFOLD
                  ? branch
                  : Math.floor(branch / 27);
              if (piece === 0) {
                vx = ux;
                vy = uy;
                vz = uz;
                sphereSigma = 1;
                sphereRegionDistance = Math.max(fr.fixedR - ru, 0);
              } else if (piece === 1) {
                vx = fr.innerScale * ux;
                vy = fr.innerScale * uy;
                vz = fr.innerScale * uz;
                sphereSigma = fr.innerSigma;
                sphereRegionDistance = Math.max(ru - fr.outputR, 0);
              } else {
                if (ru < fr.midMinR) {
                  if (kind === SURFACE_FOLD_MANDELBOX) branch += 26;
                  continue;
                }
                const invR2 = fr.fixedR2 / (ru * ru);
                vx = ux * invR2;
                vy = uy * invR2;
                vz = uz * invR2;
                sphereSigma = ru * fr.invFixedR;
                sphereRegionDistance = Math.max(
                  Math.max(fr.fixedR - ru, ru - fr.outputR),
                  0,
                );
              }

              if (kind === SURFACE_FOLD_MANDELBOX) {
                px0 = vx;
                px1 = wall2 - vx;
                px2 = -wall2 - vx;
                py0 = vy;
                py1 = wall2 - vy;
                py2 = -wall2 - vy;
                pz0 = vz;
                pz1 = wall2 - vz;
                pz2 = -wall2 - vz;
                dxUp = Math.max(vx - wall, 0);
                dxDn = Math.max(-wall - vx, 0);
                dyUp = Math.max(vy - wall, 0);
                dyDn = Math.max(-wall - vy, 0);
                dzUp = Math.max(vz - wall, 0);
                dzDn = Math.max(-wall - vz, 0);
              }
            }

            if (kind === SURFACE_FOLD_SPHEREFOLD) {
              preX = vx;
              preY = vy;
              preZ = vz;
              branchRegionDistance = sphereRegionDistance;
            } else {
              const boxBranch =
                kind === SURFACE_FOLD_BOXFOLD ? branch : branch % 27;
              const selectX = boxBranch % 3;
              const selectY = Math.floor(boxBranch / 3) % 3;
              const selectZ = Math.floor(boxBranch / 9);
              preX = selectX === 0 ? px0 : selectX === 1 ? px1 : px2;
              preY = selectY === 0 ? py0 : selectY === 1 ? py1 : py2;
              preZ = selectZ === 0 ? pz0 : selectZ === 1 ? pz1 : pz2;
              const distX =
                selectX === 0
                  ? Math.max(dxUp, dxDn)
                  : selectX === 1
                    ? dxUp
                    : dxDn;
              const distY =
                selectY === 0
                  ? Math.max(dyUp, dyDn)
                  : selectY === 1
                    ? dyUp
                    : dyDn;
              const distZ =
                selectZ === 0
                  ? Math.max(dzUp, dzDn)
                  : selectZ === 1
                    ? dzUp
                    : dzDn;
              // Hot calibration path: the inputs are finite fold-region
              // distances, so mirror shader `length` directly instead of
              // paying Math.hypot's general-purpose rescaling cost.
              const boxRegionDistance = Math.sqrt(
                distX * distX + distY * distY + distZ * distZ,
              );
              branchRegionDistance =
                kind === SURFACE_FOLD_BOXFOLD
                  ? boxRegionDistance
                  : Math.max(
                      sphereRegionDistance,
                      sphereSigma * boxRegionDistance,
                    );
            }
            branchSigma = map.foldSigma * sphereSigma;
          }

          const imageX = im[0] * preX + im[1] * preY + im[2] * preZ + it[0];
          const imageY = im[3] * preX + im[4] * preY + im[5] * preZ + it[1];
          const imageZ = im[6] * preX + im[7] * preY + im[8] * preZ + it[2];
          const dx = imageX - bcX;
          const dy = imageY - bcY;
          const dz = imageZ - bcZ;
          const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
          let candidateFloor = parentFloor;
          if (branchRegionDistance > 0) {
            candidateFloor = Math.max(
              candidateFloor,
              parentScale * regionAbsW * branchRegionDistance,
            );
          }
          let key = parentScale * (r - R);
          if (candidateFloor > 0 && candidateFloor > key) key = candidateFloor;
          if (key < lowestKey) {
            lowestKey = key;
            lowestR = r;
            lowestAbsY = Math.abs(imageY);
            lowestX = imageX;
            lowestY = imageY;
            lowestZ = imageZ;
            lowestScale = parentScale * branchSigma;
            lowestFloor = candidateFloor;
            lowestState = inB
              ? SURFACE_CHAOS_WILDCARD
              : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          }
        }
      }
    }

    if (lowestKey === Infinity) break;
    rings = Math.min(rings, lowestR / R);
    sheets = Math.min(sheets, lowestAbsY / R);
    if (lowestR > escapeRadius) break;
    chX = lowestX;
    chY = lowestY;
    chZ = lowestZ;
    chScale = lowestScale;
    chFloor = lowestFloor;
    chState = lowestState;
  }

  return {
    rings: Math.min(1, Math.max(0, rings)),
    sheets: Math.min(1, Math.max(0, sheets)),
  };
}
