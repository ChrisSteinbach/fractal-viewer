import { descend } from "./surface-de-descent";
import { descendFold } from "./surface-de-fold";
import { deHasFolds, foldBranchCount } from "./surface-de-query";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type {
  SurfaceDE,
  SurfaceDistanceSample,
} from "../bounds/surface-de-state";
import {
  SURFACE_LENS_SWIRL,
  inverseSwirlInto,
  swirlMarchInverseLipschitz,
} from "../shape/swirl-lens";
import type { Vec3 } from "../shape/vec";

/**
 * The 3D final-transform lens that is not one affine inverse: a pure fold
 * or a swirl applied once to the query. It enumerates the branches and
 * seeds a root descent at each through the untouched cores.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/**
 * Pure-fold FINAL-transform lens descent: the visible set is
 * `F(A)` with `F = w·V(M p + t)` and `V` a fold family, so
 *
 *     dist(p, F(A)) = |w| · dist(p/w, V(Y))          (odd folds; Y = M·A + t)
 *                   >= |w| · min_c max( regionDist_c(p/w),
 *                                       sigma_c · dist(B_c^-1(p/w), Y) )
 *                   >= min_c max( |w|·regionDist_c(p/w),
 *                                 |w|·sigma_c·sigmaMin(M) · dist(q_c, A) )
 *
 * — exactly the fold-branch sweep vocabulary (branch preimages,
 * conformal sigmas, region floors) lifted ONE level, to the query itself:
 * each fold branch seeds a root descent at `q_c = invM·B_c^-1(p/w) + invT`
 * through the UNTOUCHED descent cores ({@link descend}/{@link descendFold}
 * — `de.final` is null whenever `de.foldFinal` is set, so the cores run
 * their no-lens arithmetic verbatim), and the estimate is the min over
 * branch terms, floored by the visible-set sphere bound
 * `|p| − visibleBoundingRadius`.
 *
 * Three prunes keep the branch loop from costing its worst case, each
 * VALUE-EXACT (a pruned branch's term is proven `>= best`, so the min is
 * untouched):
 *
 * - REGION FLOOR vs best: `|w|·regionDist_c >= best` — every value the
 *   branch could contribute is at least its floor.
 * - SPHERE CERTIFICATE vs best: `factor_c·(|q_c| − R) >= best` — the
 *   core's return never undercuts its own depth-0 sphere bound.
 * - VISIBLE-SPHERE PIN (the sphere-floor argument, outer edition): once
 *   `best <= |p| − visibleR` the eventual `max(best, visBound)` is pinned;
 *   return it immediately, bit-exact for every caller.
 *
 * The spherefold MID branch keeps its {@link SPHEREFOLD_MID_MIN_R} shell
 * guard: a query that close to the origin in u-space folds the settled
 * shell bound `|w|·(1 − ru)` instead of inverting (and, for the mandelbox,
 * skips that sphere branch's whole box expansion), exactly as the iterated
 * sweep does.
 *
 * BRANCH ORDER IS DELIBERATELY THE INDEX ORDER (measured 2026-07-30 — do
 * not "fix" this without re-measuring). The prunes all
 * test against the running `best`, so visiting a near-argmin branch first
 * would strengthen every later one, and best-FIRST ordering (seed the
 * sweep with the argmin of each branch's exact depth-0 lower bound
 * `max(floor_c, factor_c·(rq_c − R))`, kept in six scalars, then sweep
 * skipping it) was implemented in all of this function, its WGSL mirror
 * and their tests, and REVERTED. It works as designed and still loses:
 * core descents per call fell 4.46 -> 2.26 on the `lensMandelboxOverTetra`
 * archetype and 6.83 -> 5.94 on the identity-lens field class (9-15% of CPU
 * wall, `scripts/lens-branch-cost.harness.ts`), but the real Iris Xe driver
 * measured 1.46-1.54x SLOWER end to end (frame-lens 3425 -> 4986ms,
 * unproj-lens 184 -> 283ms), because pricing all 81 branch preimages a
 * second time costs the GPU more than the ~16% of descent transforms it
 * saves — the branch-and-bound's stage-2 verdict, one level up. The
 * survivors that remain after seeding are branches whose preimages land
 * INSIDE the bounding ball, where the depth-0 sphere certificate is vacuous
 * at ANY visit order, so ordering had already reached its ceiling. Cutting
 * the sweep's remaining ~4.3x tax over the un-lensed system needs a
 * stronger in-ball certificate, not a cheaper route to this one.
 *
 * AND THE STRONGER IN-BALL CERTIFICATE IS AT ITS CEILING TOO (measured
 * 2026-07-30 — the sentence above sends a reader here, so read
 * this before building one). The strongest in-ball certificate that
 * exists is a conservative distance floor over the BASE attractor,
 * sampled at each branch preimage: `surface-grid.ts` prices its cells
 * with a FULL descent at the cell center, so nothing short of an exact
 * `dist(q_c, A)` beats one by more than a cell radius. Wired in as a
 * fourth prune (`factor_c · floor_grid(q_c) >= best`, NEAREST fetch, the
 * grid built over the same transforms with no final) and measured on the
 * three systems of `scripts/lens-branch-cost.harness.ts` — core descents
 * per call, then transforms per call, at the harness pose and at the 0.6x
 * framing where the class costs 2-3x more per ray:
 *
 *   lensMandelboxIdentityOverDefault  6.83 -> 3.71 (262 -> 170)
 *     at 0.6x                         7.57 -> 2.97 (356 -> 211), 1.68x wall
 *   lensMandelboxOverTetra            4.46 -> 4.33 (195 -> 190)
 *     at 0.6x                         3.68 -> 3.33 (158 -> 145), 1.12x wall
 *   lensBoxfoldOverTetra              2.34 -> 2.31 ( 44 ->  43)
 *     at 0.6x                         1.15 -> 1.10 ( 91 ->  91), 0.98x wall
 *
 * ONE system pays — the identity-lens field class — and it pays MORE the
 * closer the camera gets: gridless survivors RISE across that sweep (6.83
 * -> 7.57) while pruned ones FALL (3.71 -> 2.97). The
 * `lensMandelboxOverTetra` archetype and the boxfold lens get 3-12% and
 * nothing, and would still pay the fetch. Neither grid resolution nor cube
 * reach is the limit: 32 and 64 agree within 0.1 descents, and inflating
 * the cover to 2x/4x the descent ball moves nothing monotonically (4.27 ->
 * 4.12 -> 4.26). What the floors cannot kill are branches whose preimages
 * sit genuinely NEAR the base attractor, where a floor is zero by
 * construction — real candidates for the min, not waste. So most of the
 * ~4.3x tax is what a lens with several preimages near its own attractor
 * simply COSTS.
 *
 * NOT LANDED, and the shape of the refusal matters as much as the numbers.
 * Unlike the three prunes above, this one is SOUND BUT NOT VALUE-EXACT: a
 * floor bounds the TRUE distance, which the core's return only
 * under-estimates, so a pruned branch's exact term can sit below `best` and
 * a grid-carrying DE returns `>=` the gridless one (measured 0 deviation
 * over 12,000 points at cutoff 0 — the inexactness is structural, not
 * frequent). Every mirror not sampling the same floors is therefore a
 * DIFFERENT estimator, which is a fourth mirror's worth of obligation for a
 * win one system in three can spend — against a lineage where the
 * branch-and-bound's stage 2 and the ordering pass above were both
 * CPU-positive and measured NET NEGATIVE on the real Iris driver, and where
 * this trade adds divergent memory traffic where those two added ALU. If it
 * is ever revisited: the field class is where the prize is, the tables
 * above are what a fresh attempt has to beat, and the real-driver
 * `bench:surface` verdict has to be green first or the GPU A/B that would
 * decide it cannot be read.
 *
 * CUTOFF CONTRACT (the march-epsilon one, honored verbatim): inner descents
 * receive `min(best, cutoff)/factor_c` when `cutoff > 0` — an inner value
 * below that line certifies its term below `min(best, cutoff)`, so any
 * inexact (early-exited) term forces the final return under the cutoff, and
 * every return at or above the cutoff is a min over EXACT terms. With
 * `cutoff <= 0` the inner descents run full (`0`), keeping the value
 * callers (normals, AO taps, the grid's floor build) bit-exact — the prunes
 * above carry the cost saving instead.
 */
export function descendLens(
  de: SurfaceDE,
  p: Vec3,
  refine: boolean,
  cutoff = 0,
  footprint = 0,
  sample?: SurfaceDistanceSample,
): number {
  const lens = de.foldFinal!;
  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const hasFolds = deHasFolds(de);
  // The VISIBLE ball stays origin-centered (its own bound, its own
  // radius); only the raw attractor's descent ball carries the probe-fit
  // center.
  const visBound =
    Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) -
    de.visibleBoundingRadius;
  const kind = lens.foldKind;
  const absW = lens.absW;
  const im = lens.invM;
  const it = lens.invT;
  const sigmaMinM = lens.sigmaMin;
  const regionAbsW = lens.postInvM === null ? absW : absW * lens.postSigmaMin;
  // The lens's own post-affine inverse, un-applied FIRST (the lens's map is
  // affine -> variations -> post, so its inverse starts with the un-post).
  // `null` — every lens predating posts — skips with the query untouched.
  let pqx = p[0];
  let pqy = p[1];
  let pqz = p[2];
  if (lens.postInvM !== null && lens.postInvT !== null) {
    const pm = lens.postInvM;
    const pt = lens.postInvT;
    const ux0 = pm[0] * pqx + pm[1] * pqy + pm[2] * pqz + pt[0];
    const uy0 = pm[3] * pqx + pm[4] * pqy + pm[5] * pqz + pt[1];
    const uz0 = pm[6] * pqx + pm[7] * pqy + pm[8] * pqz + pt[2];
    pqx = ux0;
    pqy = uy0;
    pqz = uz0;
  }

  const ux = pqx * lens.invW;
  const uy = pqy * lens.invW;
  const uz = pqz * lens.invW;
  if (kind === SURFACE_LENS_SWIRL) {
    LENS_QUERY[0] = ux;
    LENS_QUERY[1] = uy;
    LENS_QUERY[2] = uz;
    inverseSwirlInto(LENS_QUERY, LENS_QUERY);
    const vx = LENS_QUERY[0];
    const vy = LENS_QUERY[1];
    const vz = LENS_QUERY[2];
    LENS_QUERY[0] = im[0] * vx + im[1] * vy + im[2] * vz + it[0];
    LENS_QUERY[1] = im[3] * vx + im[4] * vy + im[5] * vz + it[1];
    LENS_QUERY[2] = im[6] * vx + im[7] * vy + im[8] * vz + it[2];
    // sigmaMin already includes the separate post-affine minimum.
    const affineFactor = absW * sigmaMinM;
    const factor = affineFactor / lens.swirlLipschitz!;
    // A visible floor that already rejects the hit must not let an early,
    // inexact raw result become a larger stride after division by L<G.
    // Scalar calls retain their original cutoff and exact value behavior.
    const innerCutoff =
      cutoff > 0 && (!sample || visBound < cutoff) ? cutoff / factor : 0;
    // G compensates stride and acceptance, never the core's chosen LOD.
    // Dividing the footprint by factor would enlarge it by G and silently
    // coarsen the raw geometry under the otherwise compensated hit test.
    const innerFootprint = footprint > 0 ? footprint / affineFactor : 0;
    const inner = hasFolds
      ? descendFold(de, LENS_QUERY, refine, innerCutoff, innerFootprint)
      : descend(de, LENS_QUERY, refine, innerCutoff, innerFootprint);
    const d = Math.max(visBound, factor * inner);
    if (sample) {
      const lipschitz = swirlMarchInverseLipschitz(
        Math.sqrt(ux * ux + uy * uy + uz * uz),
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
  let best = Infinity;

  // Per-axis box preimage triples + output-interval distances (boxfold
  // reads them off u once; the mandelbox refreshes them from each
  // spherefold branch output) — the iterated sweep's locals, one level up.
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
    dxUp = ux > wall ? ux - wall : 0;
    dxDn = ux < -wall ? -wall - ux : 0;
    dyUp = uy > wall ? uy - wall : 0;
    dyDn = uy < -wall ? -wall - uy : 0;
    dzUp = uz > wall ? uz - wall : 0;
    dzDn = uz < -wall ? -wall - uz : 0;
  } else {
    ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
  }

  const branchCount = foldBranchCount(kind);
  for (let b = 0; b < branchCount; b++) {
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
          // Shell guard (see doc): fold the settled shell bound and skip
          // the branch, box expansion included.
          const shellCert = regionAbsW * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) return visBound;
            if (cutoff > 0 && best < cutoff) {
              return best > visBound ? best : visBound;
            }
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
    let branchRd: number;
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
        selX === 0 ? (dxUp > dxDn ? dxUp : dxDn) : selX === 1 ? dxUp : dxDn;
      const ddy =
        selY === 0 ? (dyUp > dyDn ? dyUp : dyDn) : selY === 1 ? dyUp : dyDn;
      const ddz =
        selZ === 0 ? (dzUp > dzDn ? dzUp : dzDn) : selZ === 1 ? dzUp : dzDn;
      const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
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
    const qx = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
    const qy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
    const qz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
    const factor = absW * sfSigma * sigmaMinM;
    const qcx = qx - bcX;
    const qcy = qy - bcY;
    const qcz = qz - bcZ;
    const rq = Math.sqrt(qcx * qcx + qcy * qcy + qcz * qcz);
    // The core's return never undercuts its own depth-0 sphere bound
    // (|q − boundCenter| − R against the probe-fit ball), so a branch
    // whose scaled sphere certificate already reaches the running min
    // cannot advance it — skip the whole descent, exactly.
    if (factor * (rq - R) >= best) continue;
    const innerCutoff =
      cutoff > 0 ? (best < cutoff ? best : cutoff) / factor : 0;
    // The footprint scales like the cutoff: a world feature of
    // size f is an inner-space feature of size f / factor — a lens with
    // |w| > 1 SHRINKS inner features in world terms, so dividing keeps
    // the cap resolving exactly to the caller's resolution either way.
    const innerFootprint = footprint > 0 ? footprint / factor : 0;
    LENS_QUERY[0] = qx;
    LENS_QUERY[1] = qy;
    LENS_QUERY[2] = qz;
    const inner = hasFolds
      ? descendFold(de, LENS_QUERY, refine, innerCutoff, innerFootprint)
      : descend(de, LENS_QUERY, refine, innerCutoff, innerFootprint);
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

/** Scratch query triple for {@link descendLens}' root descents — module
 * scope so the branch loop never allocates. Single-threaded by
 * construction, like the descent scratch above. */
const LENS_QUERY: Vec3 = [0, 0, 0];
