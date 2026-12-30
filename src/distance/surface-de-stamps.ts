import { refinedCertValue } from "./surface-de-certificate";
import {
  SURFACE_CHAOS_WILDCARD,
  condensationLastLevel,
  scheduledCondensationHasFutureDepth,
  scheduledCondensationTerm3,
  stateRadiusOf,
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
 * Pre-band stamp expansion for condensation in 3D: the one level whose
 * next level opens the depth band is expanded candidate by candidate, so
 * an evicted subtree leaves its shape stamps and not its ball. The affine
 * and fold descents call their own arm with their own frontier.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/** Module-scope sweep scratch for {@link expandPreBandStamps}, distinct from
 * the descents' own sweep triples. Single-threaded by construction (each
 * worker owns its module instance) and never re-entrant: every call site
 * runs to completion inside its own candidate-loop iteration. */
const EXPANSION_SWEEP = [0, 0, 0];

/**
 * The pre-band stamp expansion: one Hutchinson level past an evicted
 * in-ball candidate whose level is still below the condensation band, when
 * the band opens exactly at the level below it (`depth + 2 ===
 * firstCondensationDepth`). The evicted-subtree ball terminal
 * (`scale * (radius - R)`) is a sound lower bound — the invariant ball
 * encloses the whole attractor — but not a hit signal: on a ball loose
 * against its content (multi-cluster bounds) it folds negative over every
 * query inside the ball and the march reads the whole enclosure as surface
 * (measured -0.828 plain/refined at a point whose sampled clearance is
 * +0.176). Where the band opens one level below the candidate, the
 * expansion replaces that terminal with what the walk itself would have
 * folded for the subtree's first enabled stamps: each (sector, map)
 * grandchild folds its escape certificate when it leaves its ball — a
 * positive bound covering everything below it, REFINED wherever the caller
 * refines its own — and the C0 term at the band's first enabled level
 * otherwise, the same term the beam's own children fold at generation. The
 * refinement is what lets the sweep cover every sector: the plain
 * `scale * (r - R)` is zero at the ball's edge, so it marches the grandchild's
 * bounding ball as a shell. On the band's last level there is no certificate
 * and every grandchild folds its C0 term. A stamp reached through an in-ball chain
 * lands in that C0 term and folds negative (the adversary's hit signal is
 * preserved); the subtree's deeper levels fall to the accepted
 * residual-drop class, exactly as they already do behind evictions at
 * band-open levels. Deeper pre-band levels — a band opening three or more
 * levels below a pre-band candidate — keep the bare ball terminal: the
 * expansion is one level deep and a full tree to the band is exponential.
 *
 * Returns the updated `best`; the caller owns the cutoff exits. The
 * arithmetic mirrors the caller's own child computation (post inverse, then
 * base inverse, then the map's state ball) so the two cannot drift.
 */
export function expandPreBandStamps(
  de: SurfaceDE,
  depth: number,
  eX: number,
  eY: number,
  eZ: number,
  eScale: number,
  eState: number,
  refine: boolean,
  best: number,
): number {
  let acc = best;
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const schedDepth = de.schedule?.depth ?? 0;
  // The maps the expansion applies are the evicted candidate's own level's
  // (depth + 1), not the caller depth's: in a scheduled hybrid the candidate
  // can sit in the B prefix while the caller depth is still above it.
  const inB = de.schedule !== undefined && depth + 1 < schedDepth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 2, schedDepth)]
    : null;
  const Rg = childBound ? childBound.radius : de.boundingRadius;
  const gcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const gcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const gcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  // The grandchild's certificate carries the same last-level gate the
  // caller's own certificates do: a level past which no enabled C0 exists
  // must not fold the plain attractor's ball bound (the phantom the
  // last-level rule removes). Its own C0 term is then all it has, so there it
  // folds that one outside its ball too, as the walk does for every child.
  const gLast = condensationLastLevel(
    de,
    scheduledCondensationHasFutureDepth(de, depth + 3),
  );
  // The swept point carries from sector to sector: one step each.
  let sX = eX;
  let sY = eY;
  let sZ = eZ;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sX, sY, sZ, EXPANSION_SWEEP);
      sX = EXPANSION_SWEEP[0];
      sY = EXPANSION_SWEEP[1];
      sZ = EXPANSION_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const map = levelMaps[j];
      if (surfaceRootHides(map, depth + 1, schedDepth)) continue;
      if (!inB && !surfaceChaosAllows(de.chaos, eState, map.stateIndex!)) {
        continue;
      }
      const childState = inB
        ? SURFACE_CHAOS_WILDCARD
        : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
      const im = map.invM;
      const it = map.invT;
      let pX = sX;
      let pY = sY;
      let pZ = sZ;
      if (map.postInvM !== null && map.postInvT !== null) {
        const pm = map.postInvM;
        const pt = map.postInvT;
        pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
        pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
        pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
      }
      const ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
      const iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
      const iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
      const mapBoundR = map.stateBoundRadius ?? Rg;
      const mapBoundC = map.stateBoundCenter;
      const icx = mapBoundC === undefined ? ix - gcX : ix - mapBoundC[0];
      const icy = mapBoundC === undefined ? iy - gcY : iy - mapBoundC[1];
      const icz = mapBoundC === undefined ? iz - gcZ : iz - mapBoundC[2];
      const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
      const gScale = eScale * map.sigmaMin;
      if (!gLast && r > stateRadiusOf(de, childState, Rg)) {
        const gcert = gScale * (r - mapBoundR);
        if (gcert < acc) {
          const folded = refine
            ? refinedCertValue(de, ix, iy, iz, r, gScale, depth + 2, childState)
            : gcert;
          if (folded < acc) acc = folded;
        }
      } else {
        const shapeTerm = scheduledCondensationTerm3(
          de,
          depth + 2,
          gScale,
          ix,
          iy,
          iz,
          childState,
        );
        if (shapeTerm < acc) acc = shapeTerm;
      }
    }
  }
  return acc;
}

/**
 * {@link expandPreBandStamps} for the fold frontier ({@link descendFold}): the
 * same one-level stamp expansion, through the maps' fold-BRANCH enumeration
 * instead of a single inverse application — 27 (boxfold), 3 (spherefold), 81
 * (mandelbox), 1 (affine map in a mixed system), decoded exactly as the
 * frontier's own candidate loop decodes them (u-space un-weight, the
 * sphere-branch recompute at boxfold-group boundaries, the per-axis box
 * preimage selectors) but WITHOUT the frontier bookkeeping. It keeps the
 * frontier's floor-vs-best skip: a branch whose region floor already reaches
 * the running min cannot lower it, and without the skip one evicted piece can
 * cost tens of thousands of inverses. The frontier measures its candidates
 * against the LEVEL ball only (no per-state bounds), so the escape test reads
 * `Rg`; the branch's region floor raises the escaped grandchild's certificate
 * exactly as the frontier raises its own, and the spherefold mid-shell guard
 * folds its shell bound (floor-raised, last-level-gated) instead of producing a
 * candidate, with the mandelbox group skip. The certificate stays PLAIN on
 * both paths: the shaders' fold arms define no refinement, and here it moves
 * nothing, the region floors already holding the shells down. Returns the
 * updated `best`; the caller owns the cutoff exits.
 */
export function expandPreBandStampsFold(
  de: SurfaceDE,
  depth: number,
  eX: number,
  eY: number,
  eZ: number,
  eScale: number,
  eState: number,
  eFloor: number,
  best: number,
): number {
  let acc = best;
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const schedDepth = de.schedule?.depth ?? 0;
  const inB = de.schedule !== undefined && depth + 1 < schedDepth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 2, schedDepth)]
    : null;
  const Rg = childBound ? childBound.radius : de.boundingRadius;
  const gcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const gcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const gcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  const gLast = condensationLastLevel(
    de,
    scheduledCondensationHasFutureDepth(de, depth + 3),
  );
  // The swept point carries from sector to sector: one step each.
  let sX = eX;
  let sY = eY;
  let sZ = eZ;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sX, sY, sZ, EXPANSION_SWEEP);
      sX = EXPANSION_SWEEP[0];
      sY = EXPANSION_SWEEP[1];
      sZ = EXPANSION_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const map = levelMaps[j];
      if (surfaceRootHides(map, depth + 1, schedDepth)) continue;
      if (!inB && !surfaceChaosAllows(de.chaos, eState, map.stateIndex!)) {
        continue;
      }
      const childState = inB
        ? SURFACE_CHAOS_WILDCARD
        : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
      const im = map.invM;
      const it = map.invT;
      let pX = sX;
      let pY = sY;
      let pZ = sZ;
      if (map.postInvM !== null && map.postInvT !== null) {
        const pm = map.postInvM;
        const pt = map.postInvT;
        pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
        pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
        pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
      }
      const kind = map.foldKind;
      const branchCount =
        kind === SURFACE_FOLD_NONE
          ? 1
          : kind === SURFACE_FOLD_BOXFOLD
            ? 27
            : kind === SURFACE_FOLD_SPHEREFOLD
              ? 3
              : 81;
      const absW = map.foldSigma / map.sigmaMin;
      const regionAbsW = map.postInvM === null ? absW : absW * map.postSigmaMin;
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
      let sfSigma = 1;
      let sfRd = 0;
      if (kind !== SURFACE_FOLD_NONE) {
        ux = pX * map.foldInvW;
        uy = pY * map.foldInvW;
        uz = pZ * map.foldInvW;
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
      for (let b = 0; b < branchCount; b++) {
        let ix: number;
        let iy: number;
        let iz: number;
        let branchSigma: number;
        let branchRd: number;
        // The branch's region floor, raised by the evicted chain's own, and
        // the frontier's floor-vs-best prune on it: whatever lies in the
        // branch is at least that far, so it cannot advance the min.
        let floor = eFloor;
        if (kind === SURFACE_FOLD_NONE) {
          if (floor > 0 && floor >= acc) continue;
          ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
          iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
          iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
          branchSigma = map.sigmaMin;
        } else {
          if (
            kind === SURFACE_FOLD_SPHEREFOLD ||
            (kind === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
          ) {
            const s = kind === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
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
                if (!gLast) {
                  let shellCert = eScale * regionAbsW * (fr.fixedR - ru);
                  if (eFloor > shellCert) shellCert = eFloor;
                  if (shellCert < acc) acc = shellCert;
                }
                if (kind === SURFACE_FOLD_MANDELBOX) b += 26;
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
          if (kind === SURFACE_FOLD_SPHEREFOLD) {
            cx = vx;
            cy = vy;
            cz = vz;
            branchRd = sfRd;
          } else {
            const bb = kind === SURFACE_FOLD_BOXFOLD ? b : b % 27;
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
              kind === SURFACE_FOLD_BOXFOLD
                ? boxRd
                : sfRd > sfSigma * boxRd
                  ? sfRd
                  : sfSigma * boxRd;
          }
          floor = Math.max(floor, eScale * regionAbsW * branchRd);
          if (floor > 0 && floor >= acc) continue;
          ix = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
          iy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
          iz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
          branchSigma = map.foldSigma * sfSigma;
        }
        const icx = ix - gcX;
        const icy = iy - gcY;
        const icz = iz - gcZ;
        const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
        const gScale = eScale * branchSigma;
        if (!gLast && r > Rg) {
          const gcert = gScale * (r - Rg);
          const raised = floor > gcert ? floor : gcert;
          if (raised < acc) acc = raised;
        } else {
          const shapeTerm = scheduledCondensationTerm3(
            de,
            depth + 2,
            gScale,
            ix,
            iy,
            iz,
            childState,
          );
          if (shapeTerm < acc) acc = shapeTerm;
        }
      }
    }
  }
  return acc;
}
