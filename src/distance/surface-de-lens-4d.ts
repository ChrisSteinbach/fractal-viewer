import { descend4 } from "./surface-de-descent-4d";
import { descend4Refined } from "./surface-de-refined-4d";
import { descendFold4 } from "./surface-de-fold-4d";
import {
  applyLinear4,
  deHasFolds4,
  foldBranchCount4,
  isSegment,
  segmentRadius,
} from "./surface-de-query-4d";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type { SurfaceDistanceSample } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import {
  SURFACE_LENS_SWIRL,
  inverseSwirlInto,
  swirlMarchInverseLipschitz,
} from "../shape/swirl-lens";
import type { Vec4 } from "../shape/vec";

/**
 * The 4D final-transform fold or swirl lens, the twin of
 * `surface-de-lens.ts`: its branches seed root descents through the
 * untouched 4D cores, slabs included where the lens keeps a segment a
 * segment.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/** Scratch query quadruple + half-extent for {@link descendLens4}'s root
 * descents — module scope so the branch loop never allocates, and DISTINCT
 * from the frontier body's buffers (which `descendFold4` owns and rewrites
 * on every branch call this loop makes). Single-threaded by construction,
 * like the descent scratch above; `descendLens4` never re-enters itself. */
const LENS_QUERY4: Vec4 = [0, 0, 0, 0];

const LENS_QUERY_EXT4: Vec4 = [0, 0, 0, 0];

/** The lens query's own half-extent, and the branch preimage's transported
 * one — the {@link segmentRadius} arguments the two `Vec4`s above cannot be
 * (that helper reads a `Float64Array`). Written in lockstep with them. */
const LENS_EXT4 = new Float64Array(4);

const LENS_BRANCH_EXT4 = new Float64Array(4);

/**
 * Fold FINAL lens sweep, one dimension up — the 4D twin of 3D's
 * `descendLens`: the visible set is `F(A)` with `F = w·V(M p + t)`
 * and `V` a fold family, so
 *
 *     dist(p, F(A)) = |w| · dist(p/w, V(Y))        (odd folds; Y = M·A + t)
 *                   >= min_c max( |w|·regionDist_c(p/w),
 *                                 |w|·sigma_c·sigmaMin(M) · dist(q_c, A) )
 *
 * — the fold-branch vocabulary (branch preimages, conformal sigmas, region
 * floors) lifted ONE level, to the query itself: each branch seeds a root
 * descent at `q_c = invM·B_c^-1(p/w) + invT` through the UNTOUCHED cores
 * ({@link descendFold4} when the base maps fold, else the affine ladder —
 * `de.final` is null whenever `de.foldFinal` is set, so the cores run their
 * no-lens arithmetic verbatim), and the estimate is the min over branch
 * terms, floored by the visible-set sphere bound
 * `|p| − visibleBoundingRadius`. Every dimension-sensitive quantity is the
 * 4D one: 81/3/243 branches ({@link foldBranchCount4}) with the box code
 * `selX + 3·selY + 9·selZ + 27·selW`, and {@link segmentRadius} in place of
 * every `|q|` so a slab rides through the lens too (boxfold lenses
 * only — {@link slabExact4} refuses the rest at the public entries).
 *
 * Three prunes keep the branch loop from costing its worst case, each
 * VALUE-EXACT (a pruned branch's term is proven `>= best`, so the min is
 * untouched):
 *
 * - REGION FLOOR vs best: `|w|·regionDist_c >= best` — every value the
 *   branch could contribute is at least its floor.
 * - SPHERE CERTIFICATE vs best: `factor_c·(|q_c| − R) >= best` — the core's
 *   return never undercuts its own depth-0 sphere bound (the same statement
 *   under a segment, where both sides read {@link segmentRadius}).
 * - VISIBLE-SPHERE PIN (the sphere-floor argument, outer edition): once
 *   `best <= |p| − visibleR` the eventual `max(best, visBound)` is pinned;
 *   return it immediately, bit-exact for every caller.
 *
 * The visible ball stays ORIGIN-centered, matching 3D's deliberate choice —
 * trivially so here, since this module never adopted 3D's probe-fit
 * centre for the raw attractor's ball either (module doc, FIXED SUBSPACE).
 *
 * The spherefold MID branch keeps its shell guard, scaled by the map's own
 * `fR` (`foldRadii.midMinR`): a query that close to the origin
 * in u-space folds the settled shell bound `|w|·(fR − ru)` instead of
 * inverting (and, for the mandelbox, skips that sphere branch's whole
 * 81-wide box expansion), exactly as the iterated sweep does.
 *
 * BRANCH ORDER IS DELIBERATELY THE INDEX ORDER — carried up from 3D's record
 * rather than re-derived (measured 2026-07-30; do not "fix" this
 * without re-measuring). Best-FIRST ordering (seed the sweep with the argmin
 * of each branch's exact depth-0 lower bound, then sweep skipping it) was
 * implemented in 3D's function, its WGSL mirror and their tests, and
 * REVERTED: core descents per call fell 4.46 -> 2.26 on the lens archetype,
 * but the real Iris Xe driver measured 1.46-1.54x SLOWER end to end, because
 * pricing all the branch preimages a second time costs the GPU more than the
 * descent transforms it saves. The survivors after seeding are branches whose
 * preimages land INSIDE the bounding ball, where the depth-0 sphere
 * certificate is vacuous at ANY visit order — ordering had already reached
 * its ceiling.
 *
 * AND THE STRONGER IN-BALL CERTIFICATE IS AT ITS CEILING TOO (measured
 * 2026-07-30, 3D — recorded here so a 4D reader does not rebuild it). A
 * conservative distance floor over the BASE attractor, sampled at each branch
 * preimage from `surface-grid.ts`, was wired in as a fourth prune and measured
 * on three systems: ONE paid (the identity-lens field class, 6.83 -> 3.71 core
 * descents per call), the other two got 3-12% and nothing while still paying
 * the fetch. Unlike the three prunes above it is SOUND BUT NOT VALUE-EXACT — a
 * floor bounds the TRUE distance, which the core's return only under-estimates
 * — so every mirror not sampling the same floors becomes a DIFFERENT
 * estimator. NOT LANDED; the 3D twin's `descendLens` doc carries the tables.
 * (4D has no grid at all — the live rotor/slice would invalidate one per frame
 * — so the prune is doubly unavailable here.)
 *
 * CUTOFF CONTRACT (the march-epsilon one, honored verbatim): inner descents
 * receive `min(best, cutoff)/factor_c` when `cutoff > 0` — an inner value
 * below that line certifies its term below `min(best, cutoff)`, so any inexact
 * (early-exited) term forces the final return under the cutoff, and every
 * return at or above the cutoff is a min over EXACT terms. ONE SEAM over 3D:
 * the plain 4D core (`descend4`) predates the cutoff machinery and takes none,
 * so on the `refine === false` affine arm the root descents run EXACT —
 * tighter than the contract requires, never looser, and the plain public entry
 * passes `cutoff = 0` anyway, so no caller can tell.
 */
export function descendLens4(
  de: SurfaceDE4,
  p: Vec4,
  refine: boolean,
  cutoff: number,
  halfExtent: Vec4 | null,
  sample?: SurfaceDistanceSample,
): number {
  const lens = de.foldFinal!;
  const R = de.boundingRadius;
  const hasFolds = deHasFolds4(de);
  const segment = isSegment(halfExtent);
  LENS_EXT4.fill(0);
  if (segment) LENS_EXT4.set(halfExtent);
  // Written per branch under a segment; zeroed here so a point query reads
  // the plain `|q|` out of every `segmentRadius` below (module scratch
  // outlives the call — see `clearFoldSegmentScratch`).
  LENS_BRANCH_EXT4.fill(0);
  // The VISIBLE ball is origin-anchored (its own bound, its own radius).
  const visBound =
    segmentRadius(p[0], p[1], p[2], p[3], LENS_EXT4) - de.visibleBoundingRadius;
  const kind = lens.foldKind;
  const absW = lens.absW;
  const im = lens.invM;
  const it = lens.invT;
  const sigmaMinM = lens.sigmaMin;
  const regionAbsW = lens.postInvM === null ? absW : absW * lens.postSigmaMin;
  // The lens's own post-affine inverse, un-applied FIRST (the lens's map is
  // affine -> variations -> post, so its inverse starts with the un-post).
  // `null` — every lens predating posts — skips with the query untouched.
  const lensHasPost = lens.postInvM !== null;
  let pqx = p[0];
  let pqy = p[1];
  let pqz = p[2];
  let pqw = p[3];
  if (lensHasPost) {
    const pm = lens.postInvM!;
    const pt = lens.postInvT!;
    pqx = pm[0] * p[0] + pm[1] * p[1] + pm[2] * p[2] + pm[3] * p[3] + pt[0];
    pqy = pm[4] * p[0] + pm[5] * p[1] + pm[6] * p[2] + pm[7] * p[3] + pt[1];
    pqz = pm[8] * p[0] + pm[9] * p[1] + pm[10] * p[2] + pm[11] * p[3] + pt[2];
    pqw = pm[12] * p[0] + pm[13] * p[1] + pm[14] * p[2] + pm[15] * p[3] + pt[3];
    if (segment) applyLinear4(pm, LENS_EXT4, LENS_EXT4);
  }

  const ux = pqx * lens.invW;
  const uy = pqy * lens.invW;
  const uz = pqz * lens.invW;
  const uw = pqw * lens.invW;
  if (kind === SURFACE_LENS_SWIRL) {
    // Public entries already refuse nonzero slab segments: inverse swirl
    // bends them, so a straight half-extent would change the drawn set.
    LENS_QUERY4[0] = ux;
    LENS_QUERY4[1] = uy;
    LENS_QUERY4[2] = uz;
    LENS_QUERY4[3] = uw;
    inverseSwirlInto(LENS_QUERY4, LENS_QUERY4);
    const vx = LENS_QUERY4[0];
    const vy = LENS_QUERY4[1];
    const vz = LENS_QUERY4[2];
    const vw = LENS_QUERY4[3];
    LENS_QUERY4[0] = im[0] * vx + im[1] * vy + im[2] * vz + im[3] * vw + it[0];
    LENS_QUERY4[1] = im[4] * vx + im[5] * vy + im[6] * vz + im[7] * vw + it[1];
    LENS_QUERY4[2] =
      im[8] * vx + im[9] * vy + im[10] * vz + im[11] * vw + it[2];
    LENS_QUERY4[3] =
      im[12] * vx + im[13] * vy + im[14] * vz + im[15] * vw + it[3];
    const affineFactor = absW * sigmaMinM;
    const factor = affineFactor / lens.swirlLipschitz!;
    const innerCutoff =
      cutoff > 0 && (!sample || visBound < cutoff) ? cutoff / factor : 0;
    const inner = hasFolds
      ? descendFold4(de, LENS_QUERY4, refine, innerCutoff, null)
      : refine
        ? descend4Refined(de, LENS_QUERY4, innerCutoff, null)
        : descend4(de, LENS_QUERY4, null);
    const d = Math.max(visBound, factor * inner);
    if (sample) {
      const lipschitz = swirlMarchInverseLipschitz(
        Math.sqrt(ux * ux + uy * uy + uz * uz + uw * uw),
        lens.swirlRadius!,
        lens.swirlLipschitz!,
      );
      sample.stride =
        cutoff > 0 && d < cutoff
          ? d
          : Math.max(visBound, (affineFactor / lipschitz) * inner);
    }
    return d;
  }
  // u-space is a SCALAR multiple of world space, so a slab query's
  // half-extent scales with the point and stays a segment.
  const euX = LENS_EXT4[0] * lens.invW;
  const euY = LENS_EXT4[1] * lens.invW;
  const euZ = LENS_EXT4[2] * lens.invW;
  const euW = LENS_EXT4[3] * lens.invW;
  let best = Infinity;

  // Per-axis box preimage triples + output-interval distances (boxfold reads
  // them off u once; the mandelbox refreshes them from each spherefold branch
  // output) — the iterated sweep's locals, one level up, with the w axis
  // `variations4.ts` folds like every spatial one.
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
  let ru = 0;
  // The LENS fold's own authored lengths — a final transform
  // carries its three fields exactly like a base map, and the classic set
  // reduces every expression below to the literal that shipped.
  const fr = lens.foldRadii;
  const wall = fr.wall;
  const wall2 = 2 * wall;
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
      // Per-axis segment relaxation — the frontier body's argument verbatim
      // (each `d_a` is 1-Lipschitz, so the min over the segment is at least
      // the composition of the relaxed per-axis distances), applied before
      // any selector reads them so the in-box `max(dUp, dDn)` inherits it.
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

  const branchCount = foldBranchCount4(kind);
  for (let b = 0; b < branchCount; b++) {
    if (
      kind === SURFACE_FOLD_SPHEREFOLD ||
      (kind === SURFACE_FOLD_MANDELBOX && b % 81 === 0)
    ) {
      const s = kind === SURFACE_FOLD_SPHEREFOLD ? b : b / 81;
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
          // Shell guard (see doc): fold the settled shell bound and skip
          // the branch, box expansion included. Point queries only — a
          // spherefold lens never transports a segment (`slabExact4`).
          const shellCert = regionAbsW * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) return visBound;
            if (cutoff > 0 && best < cutoff) {
              return best > visBound ? best : visBound;
            }
          }
          if (kind === SURFACE_FOLD_MANDELBOX) b += 80;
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
    let branchRd: number;
    if (kind === SURFACE_FOLD_SPHEREFOLD) {
      cx = vx;
      cy = vy;
      cz = vz;
      cw = vw;
      branchRd = sfRd;
    } else {
      const bb = kind === SURFACE_FOLD_BOXFOLD ? b : b % 81;
      const selX = bb % 3;
      const selY = ((bb / 3) | 0) % 3;
      const selZ = ((bb / 9) | 0) % 3;
      const selW = (bb / 27) | 0;
      cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
      cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
      cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
      cw = selW === 0 ? pw0 : selW === 1 ? pw1 : pw2;
      if (segment) {
        // Branch derivative `diag(±1)`: in-box `u` (+1), folded `±2 − u`
        // (−1). A reflection takes the segment to a segment.
        bex = selX === 0 ? euX : -euX;
        bey = selY === 0 ? euY : -euY;
        bez = selZ === 0 ? euZ : -euZ;
        bew = selW === 0 ? euW : -euW;
      }
      const ddx =
        selX === 0 ? (dxUp > dxDn ? dxUp : dxDn) : selX === 1 ? dxUp : dxDn;
      const ddy =
        selY === 0 ? (dyUp > dyDn ? dyUp : dyDn) : selY === 1 ? dyUp : dyDn;
      const ddz =
        selZ === 0 ? (dzUp > dzDn ? dzUp : dzDn) : selZ === 1 ? dzUp : dzDn;
      const ddw =
        selW === 0 ? (dwUp > dwDn ? dwUp : dwDn) : selW === 1 ? dwUp : dwDn;
      const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz + ddw * ddw;
      const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
      branchRd =
        kind === SURFACE_FOLD_BOXFOLD
          ? boxRd
          : sfRd > sfSigma * boxRd
            ? sfRd
            : sfSigma * boxRd;
    }
    const floor = regionAbsW * branchRd;
    if (floor > 0 && floor >= best) continue;
    const qx = im[0] * cx + im[1] * cy + im[2] * cz + im[3] * cw + it[0];
    const qy = im[4] * cx + im[5] * cy + im[6] * cz + im[7] * cw + it[1];
    const qz = im[8] * cx + im[9] * cy + im[10] * cz + im[11] * cw + it[2];
    const qw = im[12] * cx + im[13] * cy + im[14] * cz + im[15] * cw + it[3];
    if (segment) {
      // The lens's AFFINE part carries the branch half-extent by its linear
      // part alone; the two buffers stay in lockstep (one is the descent
      // hand-off, the other the `segmentRadius` argument).
      LENS_BRANCH_EXT4[0] =
        im[0] * bex + im[1] * bey + im[2] * bez + im[3] * bew;
      LENS_BRANCH_EXT4[1] =
        im[4] * bex + im[5] * bey + im[6] * bez + im[7] * bew;
      LENS_BRANCH_EXT4[2] =
        im[8] * bex + im[9] * bey + im[10] * bez + im[11] * bew;
      LENS_BRANCH_EXT4[3] =
        im[12] * bex + im[13] * bey + im[14] * bez + im[15] * bew;
      LENS_QUERY_EXT4[0] = LENS_BRANCH_EXT4[0];
      LENS_QUERY_EXT4[1] = LENS_BRANCH_EXT4[1];
      LENS_QUERY_EXT4[2] = LENS_BRANCH_EXT4[2];
      LENS_QUERY_EXT4[3] = LENS_BRANCH_EXT4[3];
    }
    const factor = absW * sfSigma * sigmaMinM;
    const rq = segmentRadius(qx, qy, qz, qw, LENS_BRANCH_EXT4);
    // The core's return never undercuts its own depth-0 sphere bound, so a
    // branch whose scaled sphere certificate already reaches the running min
    // cannot advance it — skip the whole descent, exactly.
    if (factor * (rq - R) >= best) continue;
    const innerCutoff =
      cutoff > 0 ? (best < cutoff ? best : cutoff) / factor : 0;
    LENS_QUERY4[0] = qx;
    LENS_QUERY4[1] = qy;
    LENS_QUERY4[2] = qz;
    LENS_QUERY4[3] = qw;
    const innerExt = segment ? LENS_QUERY_EXT4 : null;
    const inner = hasFolds
      ? descendFold4(
          de,
          LENS_QUERY4,
          refine,
          refine ? innerCutoff : 0,
          innerExt,
        )
      : refine
        ? descend4Refined(de, LENS_QUERY4, innerCutoff, innerExt)
        : descend4(de, LENS_QUERY4, innerExt);
    let term = factor * inner;
    if (floor > term) term = floor;
    if (term < best) {
      best = term;
      if (best <= visBound) return visBound;
      if (cutoff > 0 && best < cutoff) {
        return best > visBound ? best : visBound;
      }
    }
  }
  return best > visBound ? best : visBound;
}
