import {
  SURFACE_CHAOS_WILDCARD,
  scheduledCondensationTerm3,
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

/**
 * The 3D refined certificate: one more level under a branch that has
 * left its ball. The affine descent, the fold frontier and condensation's
 * stamp expansion call it from inside their candidate loops, so it
 * carries its own sweep scratch.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/** Scratch triple for {@link refinedCertValue}'s sector sweep — module
 * scope so the hot path never allocates. Distinct from the descent
 * bodies' own sweep scratch: refinement sweeps from inside their
 * candidate loops. Single-threaded by construction (each worker owns its
 * module instance). */
const CERT_SWEEP = [0, 0, 0];

/**
 * One extra Hutchinson level on a frozen escaped candidate's own inverse
 * image, over every (sector, base map, fold branch) triple (see
 * {@link estimateDistanceRefined}'s doc): the certificate becomes
 * `childScale * max(r - R, inner)` — never below the plain
 * `childScale * (r - R)`. Only called on the refined paths, and only for
 * folds whose plain certificate beats the running min. Shared by the
 * affine descent and the fold frontier ({@link descendFold}); fold-free
 * systems run the pre-fold-sweep arithmetic bit for bit (every branch loop
 * below collapses to the single affine child).
 */
export function refinedCertValue(
  de: SurfaceDE,
  ix: number,
  iy: number,
  iz: number,
  r: number,
  childScale: number,
  depth: number,
  currentState = SURFACE_CHAOS_WILDCARD,
): number {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  const inB = de.schedule !== undefined && depth < de.schedule.depth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
    : null;
  const currentBound = de.schedule
    ? de.schedule.bounds[Math.min(depth, de.schedule.depth)]
    : null;
  // The radius the candidate was selected in: its own component's ball
  // when one is carried (the caller's `r` is measured against that same
  // centre), the global ball otherwise.
  const currentStateRadius =
    currentState >= 0 ? de.maps[currentState]?.stateBoundRadius : undefined;
  const currentR = currentBound
    ? currentBound.radius
    : (currentStateRadius ?? de.boundingRadius);
  const R = childBound ? childBound.radius : de.boundingRadius;
  const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  let inner = scheduledCondensationTerm3(
    de,
    depth,
    1,
    ix,
    iy,
    iz,
    currentState,
  );
  let sx = ix;
  let sy = iy;
  let sz = iz;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sx, sy, sz, CERT_SWEEP);
      sx = CERT_SWEEP[0];
      sy = CERT_SWEEP[1];
      sz = CERT_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const mapJ = levelMaps[j];
      if (surfaceRootHides(mapJ, depth, rootDepth)) continue;
      if (
        !inB &&
        !surfaceChaosAllows(de.chaos, currentState, mapJ.stateIndex!)
      ) {
        continue;
      }
      const imJ = mapJ.invM;
      const itJ = mapJ.invT;
      // Fold-branch sweep, one Hutchinson level deep: the inner min must
      // cover the same candidate set the fold frontier expands, or a fold
      // map's certificate would skip pieces. Each term carries the same
      // REGION strengthening the frontier's certificates do:
      // max(branchSigma·(r − R), |w|·regionDist).
      const kindJ = mapJ.foldKind;
      const branchCountJ =
        kindJ === SURFACE_FOLD_NONE
          ? 1
          : kindJ === SURFACE_FOLD_BOXFOLD
            ? 27
            : kindJ === SURFACE_FOLD_SPHEREFOLD
              ? 3
              : 81;
      const absWJ = mapJ.foldSigma / mapJ.sigmaMin;
      const regionAbsWJ =
        mapJ.postInvM === null ? absWJ : absWJ * mapJ.postSigmaMin;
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
      let sfSigma = 1;
      let sfRd = 0;
      // The map's authored fold lengths, hoisted out of the branch
      // loop. At the classic set every expression below reduces to the
      // literal that shipped — `wall` 1, `innerScale` 0.25, `innerSigma` 4,
      // `fixedR`/`invFixedR`/`fixedR2` 1, `outputR` 2 — so an unparameterized
      // document descends bit-identically.
      const fr = mapJ.foldRadii;
      const wall = fr.wall;
      const wall2 = 2 * wall;
      // The map's own POST-AFFINE inverse — the un-post stage, applied
      // before both the un-weighted u-space point and the affine inverse
      // below (null: every map predating posts, untouched).
      let pX = sx;
      let pY = sy;
      let pZ = sz;
      if (mapJ.postInvM !== null && mapJ.postInvT !== null) {
        const pm = mapJ.postInvM;
        const pt = mapJ.postInvT;
        pX = pm[0] * sx + pm[1] * sy + pm[2] * sz + pt[0];
        pY = pm[3] * sx + pm[4] * sy + pm[5] * sz + pt[1];
        pZ = pm[6] * sx + pm[7] * sy + pm[8] * sz + pt[2];
      }
      if (kindJ !== SURFACE_FOLD_NONE) {
        ux = pX * mapJ.foldInvW;
        uy = pY * mapJ.foldInvW;
        uz = pZ * mapJ.foldInvW;
        if (kindJ === SURFACE_FOLD_BOXFOLD) {
          px0 = ux;
          px1 = wall2 - ux;
          px2 = -wall2 - ux;
          py0 = uy;
          py1 = wall2 - uy;
          py2 = -wall2 - uy;
          pz0 = uz;
          pz1 = wall2 - uz;
          pz2 = -wall2 - uz;
          dxUp = ux > wall ? ux - wall : 0;
          dxDn = ux < -wall ? -wall - ux : 0;
          dyUp = uy > wall ? uy - wall : 0;
          dyDn = uy < -wall ? -wall - uy : 0;
          dzUp = uz > wall ? uz - wall : 0;
          dzDn = uz < -wall ? -wall - uz : 0;
        } else {
          ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
        }
      }
      for (let b = 0; b < branchCountJ; b++) {
        let jx: number;
        let jy: number;
        let jz: number;
        let branchSigma: number;
        let branchRd = 0;
        if (kindJ === SURFACE_FOLD_NONE) {
          jx = imJ[0] * pX + imJ[1] * pY + imJ[2] * pZ + itJ[0];
          jy = imJ[3] * pX + imJ[4] * pY + imJ[5] * pZ + itJ[1];
          jz = imJ[6] * pX + imJ[7] * pY + imJ[8] * pZ + itJ[2];
          branchSigma = mapJ.sigmaMin;
        } else {
          if (
            kindJ === SURFACE_FOLD_SPHEREFOLD ||
            (kindJ === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
          ) {
            const s = kindJ === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
            if (s === 0) {
              vx = ux;
              vy = uy;
              vz = uz;
              sfSigma = 1;
              sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
            } else if (s === 1) {
              vx = fr.innerScale * ux;
              vy = fr.innerScale * uy;
              vz = fr.innerScale * uz;
              sfSigma = fr.innerSigma;
              sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
            } else {
              if (ru < fr.midMinR) {
                // Same shell stand-in the frontier folds, in the frozen
                // child's own frame.
                const shellTerm = regionAbsWJ * (fr.fixedR - ru);
                if (shellTerm < inner) inner = shellTerm;
                if (kindJ === SURFACE_FOLD_MANDELBOX) b += 26;
                continue;
              }
              const invR2 = fr.fixedR2 / (ru * ru);
              vx = ux * invR2;
              vy = uy * invR2;
              vz = uz * invR2;
              sfSigma = ru * fr.invFixedR;
              sfRd =
                ru < fr.fixedR
                  ? fr.fixedR - ru
                  : ru > fr.outputR
                    ? ru - fr.outputR
                    : 0;
            }
            if (kindJ === SURFACE_FOLD_MANDELBOX) {
              px0 = vx;
              px1 = wall2 - vx;
              px2 = -wall2 - vx;
              py0 = vy;
              py1 = wall2 - vy;
              py2 = -wall2 - vy;
              pz0 = vz;
              pz1 = wall2 - vz;
              pz2 = -wall2 - vz;
              dxUp = vx > wall ? vx - wall : 0;
              dxDn = vx < -wall ? -wall - vx : 0;
              dyUp = vy > wall ? vy - wall : 0;
              dyDn = vy < -wall ? -wall - vy : 0;
              dzUp = vz > wall ? vz - wall : 0;
              dzDn = vz < -wall ? -wall - vz : 0;
            }
          }
          let cx: number;
          let cy: number;
          let cz: number;
          if (kindJ === SURFACE_FOLD_SPHEREFOLD) {
            cx = vx;
            cy = vy;
            cz = vz;
            branchRd = sfRd;
          } else {
            const bb = kindJ === SURFACE_FOLD_BOXFOLD ? b : b % 27;
            const selX = bb % 3;
            const selY = ((bb / 3) | 0) % 3;
            const selZ = (bb / 9) | 0;
            cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
            cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
            cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
            const ddx =
              selX === 0
                ? dxUp > dxDn
                  ? dxUp
                  : dxDn
                : selX === 1
                  ? dxUp
                  : dxDn;
            const ddy =
              selY === 0
                ? dyUp > dyDn
                  ? dyUp
                  : dyDn
                : selY === 1
                  ? dyUp
                  : dyDn;
            const ddz =
              selZ === 0
                ? dzUp > dzDn
                  ? dzUp
                  : dzDn
                : selZ === 1
                  ? dzUp
                  : dzDn;
            const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
            const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
            branchRd =
              kindJ === SURFACE_FOLD_BOXFOLD
                ? boxRd
                : sfRd > sfSigma * boxRd
                  ? sfRd
                  : sfSigma * boxRd;
          }
          jx = imJ[0] * cx + imJ[1] * cy + imJ[2] * cz + itJ[0];
          jy = imJ[3] * cx + imJ[4] * cy + imJ[5] * cz + itJ[1];
          jz = imJ[6] * cx + imJ[7] * cy + imJ[8] * cz + itJ[2];
          branchSigma = mapJ.foldSigma * sfSigma;
        }
        // A state-bound image measures to its own component's ball
        // (absent on scheduled/fold builds, where the level bound stands).
        const imageBoundR = mapJ.stateBoundRadius ?? R;
        const imageBoundC = mapJ.stateBoundCenter;
        const jcx = imageBoundC === undefined ? jx - bcX : jx - imageBoundC[0];
        const jcy = imageBoundC === undefined ? jy - bcY : jy - imageBoundC[1];
        const jcz = imageBoundC === undefined ? jz - bcZ : jz - imageBoundC[2];
        const rj = Math.sqrt(jcx * jcx + jcy * jcy + jcz * jcz);
        let innerTerm = branchSigma * (rj - imageBoundR);
        if (branchRd > 0) {
          const regionTerm = regionAbsWJ * branchRd;
          if (regionTerm > innerTerm) innerTerm = regionTerm;
        }
        if (innerTerm < inner) inner = innerTerm;
      }
    }
  }
  return childScale * Math.max(r - currentR, inner);
}
