import { surfaceChaosAllows, surfaceRootHides } from "./surface-de-query";
import {
  UNPOST4,
  UNPOST_EXT4,
  applyLinear4,
  foldBranchCount4,
  scheduledCondensationTerm4,
  segmentRadius,
  stepSector4,
  unpostPoint4,
} from "./surface-de-query-4d";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";

/**
 * The 4D refined certificate, the fold frontier's: the refined affine
 * descent keeps its own closure. Its scratch is its own; the fold
 * descent's per-query reset also clears its two extent buffers.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/** {@link refinedCertValue4}'s own sector scratch: refinement sweeps from
 * INSIDE the frontier body's candidate loop, where the buffers above are
 * live (3D's `CERT_SWEEP` rationale, with the extent alongside). */
const CERT_SWEEP4 = [0, 0, 0, 0];

export const CERT_SWEEP_EXT4 = new Float64Array(4);

export const CERT_IMG_EXT4 = new Float64Array(4);

/**
 * One extra Hutchinson level on a frozen escaped candidate's own inverse
 * image, over every `(sector, base map, fold branch)` triple — 3D's
 * `refinedCertValue` one dimension up: the certificate becomes
 * `childScale * max(r - R, inner)`, never below the plain
 * `childScale * (r - R)`. Called only from {@link descendFold4}'s refined
 * path, and only for folds whose PLAIN certificate already beats the running
 * min (the fold-time laziness guard). The affine ladder keeps its own
 * fold-free closure inside `descend4Refined` — that estimator predates folds
 * and stays self-contained, exactly as the two 4D estimators do.
 *
 * The inner min must cover the same candidate set the frontier expands (every
 * sector, every base map, every fold BRANCH), or a fold map's certificate
 * would skip pieces of the attractor; each term carries the same REGION
 * strengthening the frontier's certificates do,
 * `max(branchSigma·(rj − R), |w|·regionDist)`.
 *
 * `iExt` is the candidate's slab half-extent, transported here exactly as
 * the frontier transports it: turned by each sector step, scaled into u-space,
 * signed by the box branch's `diag(±1)` derivative, then carried through
 * `invM`. Under `segment === false` it is identically zero and every
 * propagation below is skipped.
 */
export function refinedCertValue4(
  de: SurfaceDE4,
  ix: number,
  iy: number,
  iz: number,
  iw: number,
  iExt: Float64Array,
  r: number,
  childScale: number,
  segment: boolean,
  depth: number,
  currentState: number,
): number {
  const { order, stepBack } = de.symmetry;
  // The first A level, where a hidden map is not admitted.
  const rootDepth = de.schedule?.depth ?? 0;
  const inB = de.schedule !== undefined && depth < de.schedule.depth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const currentStateRadius =
    !segment && currentState >= 0
      ? de.maps[currentState]?.stateBoundRadius
      : undefined;
  const currentR = de.schedule
    ? de.schedule.bounds[Math.min(depth, de.schedule.depth)].radius
    : (currentStateRadius ?? de.boundingRadius);
  const childR = de.schedule
    ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)].radius
    : de.boundingRadius;
  let inner = scheduledCondensationTerm4(
    de,
    depth,
    1,
    ix,
    iy,
    iz,
    iw,
    currentState,
  );
  let sx = ix;
  let sy = iy;
  let sz = iz;
  let sw = iw;
  if (segment) CERT_SWEEP_EXT4.set(iExt);
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector4(stepBack, sx, sy, sz, sw, CERT_SWEEP4);
      sx = CERT_SWEEP4[0];
      sy = CERT_SWEEP4[1];
      sz = CERT_SWEEP4[2];
      sw = CERT_SWEEP4[3];
      if (segment) applyLinear4(stepBack, CERT_SWEEP_EXT4, CERT_SWEEP_EXT4);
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
      const kindJ = mapJ.foldKind;
      const branchCountJ = foldBranchCount4(kindJ);
      const absWJ = mapJ.foldSigma / mapJ.sigmaMin;
      const regionAbsWJ =
        mapJ.postInvM === null ? absWJ : absWJ * mapJ.postSigmaMin;
      // u-space point + per-axis box preimage quadruple {u, 2−u, −2−u} with
      // the matching output-interval distances — FOUR axes here, `w` folded
      // exactly like x/y/z (`variations4.ts`).
      let ux = 0;
      let uy = 0;
      let uz = 0;
      let uw = 0;
      let ru = 0;
      let euX = 0;
      let euY = 0;
      let euZ = 0;
      let euW = 0;
      let px0 = 0;
      let px1 = 0;
      let px2 = 0;
      let py0 = 0;
      let py1 = 0;
      let py2 = 0;
      let pz0 = 0;
      let pz1 = 0;
      let pz2 = 0;
      let pw0 = 0;
      let pw1 = 0;
      let pw2 = 0;
      let dxUp = 0;
      let dxDn = 0;
      let dyUp = 0;
      let dyDn = 0;
      let dzUp = 0;
      let dzDn = 0;
      let dwUp = 0;
      let dwDn = 0;
      let vx = 0;
      let vy = 0;
      let vz = 0;
      let vw = 0;
      let sfSigma = 1;
      let sfRd = 0;
      // The map's authored fold lengths, hoisted out of the
      // branch loop. At the classic set every expression below reduces to
      // the literal that shipped — `wall` 1, `innerScale` 0.25,
      // `innerSigma` 4, `fixedR`/`invFixedR`/`fixedR2` 1, `outputR` 2 — so
      // an unparameterized document descends bit-identically.
      const fr = mapJ.foldRadii;
      const wall = fr.wall;
      const wall2 = 2 * wall;
      // The map's own POST-AFFINE inverse — the un-post stage (null:
      // untouched), applied before the u-space point and the affine
      // inverse below.
      let pX = sx;
      let pY = sy;
      let pZ = sz;
      let pW = sw;
      if (mapJ.postInvM !== null) {
        unpostPoint4(mapJ, sx, sy, sz, sw, segment ? CERT_SWEEP_EXT4 : null);
        pX = UNPOST4[0];
        pY = UNPOST4[1];
        pZ = UNPOST4[2];
        pW = UNPOST4[3];
      }
      if (kindJ !== SURFACE_FOLD_NONE) {
        ux = pX * mapJ.foldInvW;
        uy = pY * mapJ.foldInvW;
        uz = pZ * mapJ.foldInvW;
        uw = pW * mapJ.foldInvW;
        if (segment) {
          // u-space is a SCALAR multiple of world space, so the segment's
          // half-extent scales with it and stays a segment.
          const ext0 = mapJ.postInvM !== null ? UNPOST_EXT4 : CERT_SWEEP_EXT4;
          euX = ext0[0] * mapJ.foldInvW;
          euY = ext0[1] * mapJ.foldInvW;
          euZ = ext0[2] * mapJ.foldInvW;
          euW = ext0[3] * mapJ.foldInvW;
        }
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
          pw0 = uw;
          pw1 = wall2 - uw;
          pw2 = -wall2 - uw;
          dxUp = ux > wall ? ux - wall : 0;
          dxDn = ux < -wall ? -wall - ux : 0;
          dyUp = uy > wall ? uy - wall : 0;
          dyDn = uy < -wall ? -wall - uy : 0;
          dzUp = uz > wall ? uz - wall : 0;
          dzDn = uz < -wall ? -wall - uz : 0;
          dwUp = uw > wall ? uw - wall : 0;
          dwDn = uw < -wall ? -wall - uw : 0;
          if (segment) {
            // Same per-axis segment relaxation the frontier applies — see
            // the frontier's own comment for the min-over-segment argument.
            const ax = Math.abs(euX);
            const ay = Math.abs(euY);
            const az = Math.abs(euZ);
            const aw = Math.abs(euW);
            dxUp = dxUp > ax ? dxUp - ax : 0;
            dxDn = dxDn > ax ? dxDn - ax : 0;
            dyUp = dyUp > ay ? dyUp - ay : 0;
            dyDn = dyDn > ay ? dyDn - ay : 0;
            dzUp = dzUp > az ? dzUp - az : 0;
            dzDn = dzDn > az ? dzDn - az : 0;
            dwUp = dwUp > aw ? dwUp - aw : 0;
            dwDn = dwDn > aw ? dwDn - aw : 0;
          }
        } else {
          ru = Math.sqrt(ux * ux + uy * uy + uz * uz + uw * uw);
        }
      }
      for (let b = 0; b < branchCountJ; b++) {
        let jx: number;
        let jy: number;
        let jz: number;
        let jw: number;
        let branchSigma: number;
        let branchRd = 0;
        if (kindJ === SURFACE_FOLD_NONE) {
          jx = imJ[0] * pX + imJ[1] * pY + imJ[2] * pZ + imJ[3] * pW + itJ[0];
          jy = imJ[4] * pX + imJ[5] * pY + imJ[6] * pZ + imJ[7] * pW + itJ[1];
          jz = imJ[8] * pX + imJ[9] * pY + imJ[10] * pZ + imJ[11] * pW + itJ[2];
          jw =
            imJ[12] * pX + imJ[13] * pY + imJ[14] * pZ + imJ[15] * pW + itJ[3];
          if (segment) {
            if (mapJ.postInvM !== null) {
              applyLinear4(imJ, UNPOST_EXT4, CERT_IMG_EXT4);
            } else {
              applyLinear4(imJ, CERT_SWEEP_EXT4, CERT_IMG_EXT4);
            }
          }
          branchSigma = mapJ.sigmaMin;
        } else {
          if (
            kindJ === SURFACE_FOLD_SPHEREFOLD ||
            (kindJ === SURFACE_FOLD_MANDELBOX && b % 81 === 0)
          ) {
            // The mandelbox chains 81 box branches per sphere branch here
            // (3D: 27), so the sphere branch turns over every 81st index.
            const s = kindJ === SURFACE_FOLD_SPHEREFOLD ? b : b / 81;
            if (s === 0) {
              vx = ux;
              vy = uy;
              vz = uz;
              vw = uw;
              sfSigma = 1;
              sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
            } else if (s === 1) {
              vx = fr.innerScale * ux;
              vy = fr.innerScale * uy;
              vz = fr.innerScale * uz;
              vw = fr.innerScale * uw;
              sfSigma = fr.innerSigma;
              sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
            } else {
              if (ru < fr.midMinR) {
                // Same shell stand-in the frontier folds, in the frozen
                // child's own frame. (Unreachable under a segment: the
                // public entries refuse spherefold/mandelbox slabs.)
                const shellTerm = regionAbsWJ * (fr.fixedR - ru);
                if (shellTerm < inner) inner = shellTerm;
                if (kindJ === SURFACE_FOLD_MANDELBOX) b += 80;
                continue;
              }
              const invR2 = fr.fixedR2 / (ru * ru);
              vx = ux * invR2;
              vy = uy * invR2;
              vz = uz * invR2;
              vw = uw * invR2;
              sfSigma = ru * fr.invFixedR;
              sfRd =
                ru < fr.fixedR
                  ? fr.fixedR - ru
                  : ru > fr.outputR
                    ? ru - fr.outputR
                    : 0;
            }
            if (kindJ === SURFACE_FOLD_MANDELBOX) {
              // No segment relaxation needed on this refresh — a mandelbox
              // map never transports one (slabExact4).
              px0 = vx;
              px1 = wall2 - vx;
              px2 = -wall2 - vx;
              py0 = vy;
              py1 = wall2 - vy;
              py2 = -wall2 - vy;
              pz0 = vz;
              pz1 = wall2 - vz;
              pz2 = -wall2 - vz;
              pw0 = vw;
              pw1 = wall2 - vw;
              pw2 = -wall2 - vw;
              dxUp = vx > wall ? vx - wall : 0;
              dxDn = vx < -wall ? -wall - vx : 0;
              dyUp = vy > wall ? vy - wall : 0;
              dyDn = vy < -wall ? -wall - vy : 0;
              dzUp = vz > wall ? vz - wall : 0;
              dzDn = vz < -wall ? -wall - vz : 0;
              dwUp = vw > wall ? vw - wall : 0;
              dwDn = vw < -wall ? -wall - vw : 0;
            }
          }
          let cx: number;
          let cy: number;
          let cz: number;
          let cw: number;
          let bex = 0;
          let bey = 0;
          let bez = 0;
          let bew = 0;
          if (kindJ === SURFACE_FOLD_SPHEREFOLD) {
            cx = vx;
            cy = vy;
            cz = vz;
            cw = vw;
            branchRd = sfRd;
          } else {
            // Box branch decode, FOUR axes: x fastest,
            // `b = selX + 3·selY + 9·selZ + 27·selW` (3D's three-axis
            // `selX + 3·selY + 9·selZ` with the w digit appended).
            const bb = kindJ === SURFACE_FOLD_BOXFOLD ? b : b % 81;
            const selX = bb % 3;
            const selY = ((bb / 3) | 0) % 3;
            const selZ = ((bb / 9) | 0) % 3;
            const selW = (bb / 27) | 0;
            cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
            cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
            cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
            cw = selW === 0 ? pw0 : selW === 1 ? pw1 : pw2;
            if (segment) {
              // Branch derivative `diag(±1)`: the in-box preimage is `u`
              // (+1), both folded ones are `±2 − u` (−1).
              bex = selX === 0 ? euX : -euX;
              bey = selY === 0 ? euY : -euY;
              bez = selZ === 0 ? euZ : -euZ;
              bew = selW === 0 ? euW : -euW;
            }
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
            const ddw =
              selW === 0
                ? dwUp > dwDn
                  ? dwUp
                  : dwDn
                : selW === 1
                  ? dwUp
                  : dwDn;
            const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz + ddw * ddw;
            const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
            branchRd =
              kindJ === SURFACE_FOLD_BOXFOLD
                ? boxRd
                : sfRd > sfSigma * boxRd
                  ? sfRd
                  : sfSigma * boxRd;
          }
          jx = imJ[0] * cx + imJ[1] * cy + imJ[2] * cz + imJ[3] * cw + itJ[0];
          jy = imJ[4] * cx + imJ[5] * cy + imJ[6] * cz + imJ[7] * cw + itJ[1];
          jz = imJ[8] * cx + imJ[9] * cy + imJ[10] * cz + imJ[11] * cw + itJ[2];
          jw =
            imJ[12] * cx + imJ[13] * cy + imJ[14] * cz + imJ[15] * cw + itJ[3];
          if (segment) {
            CERT_IMG_EXT4[0] =
              imJ[0] * bex + imJ[1] * bey + imJ[2] * bez + imJ[3] * bew;
            CERT_IMG_EXT4[1] =
              imJ[4] * bex + imJ[5] * bey + imJ[6] * bez + imJ[7] * bew;
            CERT_IMG_EXT4[2] =
              imJ[8] * bex + imJ[9] * bey + imJ[10] * bez + imJ[11] * bew;
            CERT_IMG_EXT4[3] =
              imJ[12] * bex + imJ[13] * bey + imJ[14] * bez + imJ[15] * bew;
          }
          branchSigma = mapJ.foldSigma * sfSigma;
        }
        const imageBoundC = segment ? undefined : mapJ.stateBoundCenter;
        const rj =
          imageBoundC === undefined
            ? segmentRadius(jx, jy, jz, jw, CERT_IMG_EXT4)
            : Math.hypot(
                jx - imageBoundC[0],
                jy - imageBoundC[1],
                jz - imageBoundC[2],
                jw - imageBoundC[3],
              );
        let innerTerm =
          branchSigma *
          (rj - (segment ? childR : (mapJ.stateBoundRadius ?? childR)));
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
