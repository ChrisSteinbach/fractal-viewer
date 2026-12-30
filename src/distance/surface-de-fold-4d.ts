import {
  CERT_IMG_EXT4,
  CERT_SWEEP_EXT4,
  refinedCertValue4,
} from "./surface-de-certificate-4d";
import {
  SURFACE_CHAOS_WILDCARD,
  condensationLastLevel,
  surfaceChaosAllows,
  surfaceRootHides,
  descentValue,
} from "./surface-de-query";
import {
  UNPOST4,
  UNPOST_EXT4,
  applyLinear4,
  foldBranchCount4,
  isSegment,
  scheduledCondensationHasFutureDepth4,
  scheduledCondensationTerm4,
  segmentRadius,
  stepSector4,
  unpostPoint4,
} from "./surface-de-query-4d";
import { expandPreBandStampsFold4 } from "./surface-de-stamps-4d";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { Vec4 } from "../shape/vec";

/**
 * The 4D fold descent, the twin of `surface-de-fold.ts`, with the slab
 * half-extent carried beside each frontier slot.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

// ---------------------------------------------------------------------------
// Fold frontier scratch — 3D's `descendFold` module-scope state one
// dimension up: the CURRENT frontier (`fc*`), the next level's kept tuples
// (`fn*`, key-ascending only in the sense that the kept SET is the level's
// smallest keys — the storage itself is deliberately unsorted, see the
// insertion comment), the sector-sweep quadruple, and the slab half-extent
// buffers every point is shadowed by. Zero-allocation hot path; single-threaded
// by construction (each worker owns its module instance, and
// {@link refinedCertValue4} — which carries its OWN sweep scratch — never
// re-enters the frontier body).
//
// Every chain and candidate carries FOUR extra lanes over 3D: the `w`
// coordinate and the four half-extent components. Extent lanes are written
// only under a slab query (zero otherwise) but MOVED unconditionally with the
// coordinates — moving zeros is free and keeps insertion/eviction/promote one
// shape instead of two.
const FOLD_W4 = SURFACE_FOLD_BEAM_WIDTH;

const fcX = new Float64Array(FOLD_W4);

const fcY = new Float64Array(FOLD_W4);

const fcZ = new Float64Array(FOLD_W4);

const fcW = new Float64Array(FOLD_W4);

const fcExtX = new Float64Array(FOLD_W4);

const fcExtY = new Float64Array(FOLD_W4);

const fcExtZ = new Float64Array(FOLD_W4);

const fcExtW = new Float64Array(FOLD_W4);

const fcScale = new Float64Array(FOLD_W4);

const fcFloor = new Float64Array(FOLD_W4);

const fcR = new Float64Array(FOLD_W4);

const fcState = new Uint32Array(FOLD_W4);

const fnKey = new Float64Array(FOLD_W4);

const fnX = new Float64Array(FOLD_W4);

const fnY = new Float64Array(FOLD_W4);

const fnZ = new Float64Array(FOLD_W4);

const fnW = new Float64Array(FOLD_W4);

const fnExtX = new Float64Array(FOLD_W4);

const fnExtY = new Float64Array(FOLD_W4);

const fnExtZ = new Float64Array(FOLD_W4);

const fnExtW = new Float64Array(FOLD_W4);

const fnScale = new Float64Array(FOLD_W4);

const fnFloor = new Float64Array(FOLD_W4);

const fnR = new Float64Array(FOLD_W4);

const fnCert = new Float64Array(FOLD_W4);

const fnState = new Uint32Array(FOLD_W4);

const FOLD_SWEEP4 = [0, 0, 0, 0];

/** The (lensed) query's own half-extent — rewritten at every entry. */
const FOLD_EXT4 = new Float64Array(4);

/** The current chain's half-extent, turned one sector step at a time. */
const FOLD_SWEEP_EXT4 = new Float64Array(4);

/** The candidate child's half-extent (`invM · D · e_u`, or `invM · e` on the
 * affine arm). */
const FOLD_IMG_EXT4 = new Float64Array(4);

/** The half-extent of whatever leaves the kept set — the newcomer or the
 * displaced worst slot — for {@link refinedCertValue4}. */
const FOLD_EV_EXT4 = new Float64Array(4);

/**
 * Zero every extent buffer a POINT query leaves untouched. Module scratch
 * outlives a call, and under `h = 0` nothing below writes these (the extent
 * propagation is `segment`-gated, exactly as in `descend4Refined`), so a
 * previous SLAB query's residue would otherwise leak in and shrink every
 * radius that reads them — a silent OVERSHOOT, the one error class this
 * module refuses to ship. One reset per point query keeps `h = 0` value-exact
 * against the pre-slab arithmetic. (The frontier's own `fc*`/`fn*` extent
 * lanes need no reset: they are written unconditionally from
 * {@link FOLD_IMG_EXT4} and {@link FOLD_EXT4}, both of which this covers.)
 */
function clearFoldSegmentScratch(): void {
  FOLD_SWEEP_EXT4.fill(0);
  FOLD_IMG_EXT4.fill(0);
  FOLD_EV_EXT4.fill(0);
  CERT_SWEEP_EXT4.fill(0);
  CERT_IMG_EXT4.fill(0);
}

/** One frontier-insertion candidate as {@link FoldFrontierTap4} reports it:
 * the floored selection key and the chain state the slot would carry. The
 * slab half-extent is deliberately absent — the replay cross-check drives
 * POINT queries, where it is identically zero. */
export interface FoldFrontierCandidate4 {
  key: number;
  x: number;
  y: number;
  z: number;
  w: number;
  scale: number;
  floor: number;
  r: number;
}

/**
 * Test-only observation tap on {@link descendFold4}'s frontier — 3D's
 * `FoldFrontierTap` one dimension up. When installed, every candidate that
 * reaches frontier INSERTION (i.e. survived the floor-vs-best prune and the
 * B&B skips and did not fold as an escape) is reported in arrival order, and
 * every level that completes its sweep reports the kept slots in slot order —
 * levels truncated by a value-exact early exit report nothing. The contract
 * this exists to pin: the kept set is exactly the level's {@link FOLD_W4}
 * smallest floored keys, a full frontier replacing its first-scanned worst
 * slot only when a STRICTLY smaller key arrives (ties evict the newcomer).
 * Production never installs a tap: the null path costs one pointer check per
 * inserted candidate and per level, and the tap reads state, never perturbs
 * it.
 */
export interface FoldFrontierTap4 {
  candidate(depth: number, c: FoldFrontierCandidate4): void;
  level(depth: number, kept: FoldFrontierCandidate4[]): void;
}

let foldFrontierTap4: FoldFrontierTap4 | null = null;

/** Install (or clear, with `null`) the {@link FoldFrontierTap4}. Tests only;
 * callers must clear the tap in a `finally`. */
export function setFoldFrontierTap4(tap: FoldFrontierTap4 | null): void {
  foldFrontierTap4 = tap;
}

/**
 * Fold-branch frontier descent, one dimension up — the 4D twin
 * of 3D's `descendFold`: a width-{@link FOLD_W4} frontier
 * over the `(sector, base map, fold branch)` candidate stream, region
 * floors from the branch validity cells, the branch-and-bound's stage-1/2
 * skips, the cutoff/sphere-floor exits at every settled fold, and — under
 * `refine` — the refined certificate on escaped evictions. `halfExtent`
 * rides only where {@link slabExact4} holds (boxfold branch inverses are
 * per-axis reflections — segment-exact); the public entries refuse it
 * otherwise, so this body may assume every fold branch it transports a
 * segment through is affine.
 *
 * The three mechanisms that make a wide frontier both correct and affordable
 * are 3D's, and their arguments are dimension-free (read `descendFold`'s doc
 * for the measured record behind each):
 *
 * - REGION FLOORS. Every candidate inherits its chain's floor — the
 *   strongest `scale · |w| · regionDist` certificate its branch history ever
 *   earned — and every value it folds (escape certificate, drop, cap
 *   terminal) is raised to it. A floor-0 chain took an exact preimage at
 *   every level, so its negative cap terminal is the legitimate hit signal,
 *   while a spherefold-inversion "wanderer" strays by construction, earns a
 *   positive floor and can no longer fabricate a hit.
 * - FLOORED KEYS + THE DROP-FOLD RULE. Selection ranks by
 *   `max(pScale·(r − R), floor)`, and a tuple dropped off the frontier folds
 *   its floor when it has one — the subtree's every fold is >= its floor, so
 *   the drop loses tightness, never validity.
 * - FLOOR-VS-BEST PRUNE + the stage-2 BRANCH-AND-BOUND SKIP, both
 *   priced BEFORE the child transform.
 *
 * FOUR DIMENSIONS, FOUR DELTAS. The branch fan grows ({@link
 * foldBranchCount4}: boxfold 3^4 = 81 with `b = selX + 3·selY + 9·selZ +
 * 27·selW`, spherefold still 3, mandelbox 3·81 = 243 with
 * `b = boxIndex + 81·sphereIndex`); every radius is {@link segmentRadius}
 * rather than `|q|`, so the slab rides one extra 4-vector per chain
 * and candidate; there is NO probe-fit bound centre (this module's ball is
 * origin-anchored — where 3D subtracts `boundCenter`, 4D subtracts nothing)
 * and NO footprint cap (no cone-footprint parameter exists up here),
 * so the loop runs `de.maxDepth`. Like 3D, this body IGNORES
 * `de.beamWidth` — the affine ladder's 1/2/3/4 slots are replaced wholesale
 * by the {@link FOLD_W4}-wide frontier, whose measured sizing is a
 * statement about branch fans and region floors that the lift keeps.
 */
export function descendFold4(
  de: SurfaceDE4,
  p: Vec4,
  refine: boolean,
  cutoff: number,
  halfExtent: Vec4 | null,
): number {
  // No footprint cap in 4D (see the doc): the depth cap is the built one.
  const maxDepth = de.maxDepth;
  let x = p[0];
  let y = p[1];
  let z = p[2];
  let w = p[3];
  const segment = isSegment(halfExtent);
  FOLD_EXT4.fill(0);
  if (segment) {
    FOLD_EXT4.set(halfExtent);
  } else {
    // A point query must not inherit a previous slab query's extent residue.
    clearFoldSegmentScratch();
  }
  let finalScale = 1;
  // AFFINE final lens (a fold-base system may still carry one). A fold FINAL
  // never reaches here: `descendLens4` owns that shape and `de.final` is null
  // whenever `de.foldFinal` is set.
  if (de.final) {
    const f = de.final;
    const im = f.invM;
    const it = f.invT;
    const qx = im[0] * x + im[1] * y + im[2] * z + im[3] * w + it[0];
    const qy = im[4] * x + im[5] * y + im[6] * z + im[7] * w + it[1];
    const qz = im[8] * x + im[9] * y + im[10] * z + im[11] * w + it[2];
    const qw = im[12] * x + im[13] * y + im[14] * z + im[15] * w + it[3];
    x = qx;
    y = qy;
    z = qz;
    w = qw;
    // The lens carries the extent by its LINEAR part alone.
    if (segment) applyLinear4(im, FOLD_EXT4, FOLD_EXT4);
    finalScale = f.sigmaMin;
  }

  const { order, stepBack } = de.symmetry;
  // The first A level, where a hidden map is not admitted.
  const rootDepth = de.schedule?.depth ?? 0;
  const R = de.boundingRadius;
  const condensation = de.condensation;
  // The affine bodies' `firstCondensationDepth` gate — descendFold4 had
  // missed it when the affine bodies gated the evicted-subtree terminal,
  // so its in-ball eviction folded the enclosure ball at band-open levels too.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = segmentRadius(x, y, z, w, FOLD_EXT4);
  const sphereBound = startR - R;
  let best = Infinity;
  const bailBelow =
    cutoff > 0 && sphereBound * finalScale < cutoff ? cutoff : -Infinity;

  let chainCount = 1;
  fcX[0] = x;
  fcY[0] = y;
  fcZ[0] = z;
  fcW[0] = w;
  fcExtX[0] = FOLD_EXT4[0];
  fcExtY[0] = FOLD_EXT4[1];
  fcExtZ[0] = FOLD_EXT4[2];
  fcExtW[0] = FOLD_EXT4[3];
  fcScale[0] = 1;
  fcFloor[0] = 0;
  fcR[0] = startR;
  fcState[0] = SURFACE_CHAOS_WILDCARD;
  // Set when the finite band's last level ends the loop (see lastLevel).
  let bandEnded = false;

  for (let depth = 0; depth < maxDepth && chainCount > 0; depth++) {
    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const stage2 = !segment && !inB && !condensation;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    if (condensation) {
      for (let c = 0; c < chainCount; c++) {
        const term = scheduledCondensationTerm4(
          de,
          depth,
          fcScale[c],
          fcX[c],
          fcY[c],
          fcZ[c],
          fcW[c],
          fcState[c],
        );
        if (term < best) best = term;
      }
      if (best <= sphereBound || best * finalScale < bailBelow) {
        return descentValue(best, sphereBound, finalScale);
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth4(
      de,
      depth + 1,
    );
    // THE BAND'S LAST LEVEL (the 3D fold frontier's rule, {@link
    // condensationLastLevel}): no descendant of this level's children can
    // hold an enabled C0, and each child's own C0 is folded as it is
    // generated below. Every other term this level could fold — the
    // candidate's ball certificate, the mid branch's shell bound, an
    // evicted chain's drop floor, the depth-cap ball terminal — speaks for
    // the PLAIN attractor (ball and region certificates alike bound where
    // pieces of EVERY level live), which drew a finite band's phantom
    // attractor surfaces. They are gated, the frontier swap still runs,
    // and the loop ends with this level; the terminals past it are skipped
    // (bandEnded).
    const lastLevel = condensationLastLevel(de, futureCondensation);
    let keptCount = 0;
    // Worst kept slot, maintained by a fixed-bound rescan whenever the
    // frontier is full (see the insertion comment below for why the
    // storage is deliberately UNSORTED).
    let fnWorstKey = -Infinity;
    let fnWorstIdx = 0;
    for (let c = 0; c < chainCount; c++) {
      const pScale = fcScale[c];
      const pFloor = fcFloor[c];
      const pState = fcState[c];
      let sX = fcX[c];
      let sY = fcY[c];
      let sZ = fcZ[c];
      let sW = fcW[c];
      if (segment) {
        FOLD_SWEEP_EXT4[0] = fcExtX[c];
        FOLD_SWEEP_EXT4[1] = fcExtY[c];
        FOLD_SWEEP_EXT4[2] = fcExtZ[c];
        FOLD_SWEEP_EXT4[3] = fcExtW[c];
      }
      // Stage-2 hoists: the chain-point norm is sector-invariant
      // (every generator is an orthogonal map fixing the origin — the module
      // doc's FIXED SUBSPACE note), so the affine arm's |pre|² is one number
      // per chain; 1/pScale prices the skip's frontier-key condition.
      // Off under condensation, for descendFold's reason: there the skips
      // are sound but drop a damped C0 term the GPU mirrors fold.
      const chainNormSq = sX * sX + sY * sY + sZ * sZ + sW * sW;
      const invPScale = 1 / pScale;
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector4(stepBack, sX, sY, sZ, sW, FOLD_SWEEP4);
          sX = FOLD_SWEEP4[0];
          sY = FOLD_SWEEP4[1];
          sZ = FOLD_SWEEP4[2];
          sW = FOLD_SWEEP4[3];
          if (segment) applyLinear4(stepBack, FOLD_SWEEP_EXT4, FOLD_SWEEP_EXT4);
        }
        for (let j = 0; j < levelMaps.length; j++) {
          const map = levelMaps[j];
          if (surfaceRootHides(map, depth, rootDepth)) continue;
          if (!inB && !surfaceChaosAllows(de.chaos, pState, map.stateIndex!)) {
            continue;
          }
          const childState = inB
            ? SURFACE_CHAOS_WILDCARD
            : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          const im = map.invM;
          const it = map.invT;
          // Fold-branch sweep: one candidate per inverse BRANCH — 81
          // (boxfold), 3 (spherefold), 243 (mandelbox), 1 (affine map in a
          // mixed system) — enumerated unconditionally; validity never
          // depends on which fold cell the attractor actually occupies.
          const kind = map.foldKind;
          const branchCount = foldBranchCount4(kind);
          const absW = map.foldSigma / map.sigmaMin;
          const regionAbsW =
            map.postInvM === null ? absW : absW * map.postSigmaMin;
          // The map's own POST-AFFINE inverse — the un-post stage between
          // the sector sweep and the branch machinery (null: untouched).
          let pX = sX;
          let pY = sY;
          let pZ = sZ;
          let pW = sW;
          if (map.postInvM !== null) {
            unpostPoint4(map, sX, sY, sZ, sW, segment ? FOLD_SWEEP_EXT4 : null);
            pX = UNPOST4[0];
            pY = UNPOST4[1];
            pZ = UNPOST4[2];
            pW = UNPOST4[3];
          }
          // Stage 2 (branch-and-bound skip): a candidate whose
          // processing is provably a STATE no-op — nothing folded below
          // best, nothing displaced in the frontier — can be skipped
          // bit-identically, not merely validly. The child radius is
          // lower-bounded from `pre` alone, by the LARGER of two forms:
          //
          //     r = |invM·pre + invT| >= invMSigmaMin·|pre| − invTNorm
          //     r                     >= dot(bnbDir, pre) + invTNorm
          //
          // (the sigma form; and the directional form — project onto the
          // unit direction of invT: |x| >= dot(d, x) for unit d, so
          // r >= dot(d, invM·pre) + |invT|. The first survives invT = 0,
          // the second stays tight when the inverse translation dominates
          // the child radius — the measured fold case.) Two no-op classes:
          //
          // - ESCAPE skip: rLower STRICTLY > escapeRadius forces the plain
          //   escape fold, which is a no-op when also
          //   childScale·(rLower − R) >= best. No frontier state involved,
          //   so this arm works at ANY keptCount.
          // - FRONTIER skip, only with the frontier FULL: the eviction fold
          //   cannot advance the min AND the key cannot displace the worst
          //   kept slot (ties evict the newcomer), encoded via
          //   qReq = R + max(0, best/childScale, fnWorstKey/pScale).
          //
          // best/fnWorstKey only DECREASE within a level, so a skip decided
          // now would also be decided at any later state; enumeration order
          // (and thus every tie-break) is untouched.
          //
          // SEGMENT BYPASS (slab × fold, a 4D-only decision): both
          // forms are POINT statements, and under a slab query `r` is the
          // segment's MINIMUM radius, which sits BELOW them. The sigma form
          // relaxes cheaply (replace `|pre|` with the segment's own radius),
          // but the directional form's relaxation needs `|invM·e_pre|` — the
          // very inverse application the skip exists to avoid — so a slab
          // query would pay most of the skip's cost to keep half its
          // strength. Skips are state NO-OPS by construction (never taking
          // one is always sound and always value-identical), so the whole
          // stage-2 block is gated off under a segment: `h = 0` — the
          // shipped default, and the only path the mirrors march — keeps
          // 3D's arithmetic verbatim, and slab sessions simply pay the
          // stage-1 floor prune alone.
          const bnbSigma = map.invMSigmaMin;
          const bnbSigmaSq = bnbSigma * bnbSigma;
          const bnbT = map.invTNorm;
          const needE = escapeRadius + bnbT;
          const needESq = needE * needE;
          const bnbDir = map.bnbDir;
          const gX = bnbDir[0];
          const gY = bnbDir[1];
          const gZ = bnbDir[2];
          const gW = bnbDir[3];
          let invChildScale =
            1 /
            (pScale *
              (kind === SURFACE_FOLD_NONE ? map.sigmaMin : map.foldSigma));
          // u-space chain point (q/w), the per-axis box preimage triple
          // {u, 2−u, −2−u} with the matching per-axis output-interval
          // distances (boxfold reads them off u once; mandelbox refreshes
          // them from each spherefold branch output), and the current
          // spherefold branch output + conformal sigma + region distance.
          // FOUR axes, not three: `variations4.ts` folds `w` like every
          // spatial axis, so the w quadruple is the whole 4D delta here.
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
          // branch loop; classic values reduce every expression to the
          // literal that shipped.
          const fr = map.foldRadii;
          const wall = fr.wall;
          const wall2 = 2 * wall;
          if (kind !== SURFACE_FOLD_NONE) {
            // The un-posted chain point, then un-weighted into u-space —
            // the forward order affine -> variations -> post read backwards.
            ux = pX * map.foldInvW;
            uy = pY * map.foldInvW;
            uz = pZ * map.foldInvW;
            uw = pW * map.foldInvW;
            if (segment) {
              // u-space is a SCALAR multiple of world space, so the
              // half-extent scales with the point and stays a segment.
              const ext0 =
                map.postInvM !== null ? UNPOST_EXT4 : FOLD_SWEEP_EXT4;
              euX = ext0[0] * map.foldInvW;
              euY = ext0[1] * map.foldInvW;
              euZ = ext0[2] * map.foldInvW;
              euW = ext0[3] * map.foldInvW;
            }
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
                // REGION DISTANCES UNDER A SEGMENT (slab × fold). The
                // distances above are measured from the u-space CENTRE, but
                // the query is the whole segment `u ± e_u`. Each per-axis
                // distance is 1-Lipschitz in its axis, so
                // `min_s d_a(u_a + s·e_a) >= max(0, d_a(u_a) − |e_a|)`, and
                // the cell distance `sqrt(Σ_a d_a²)` minimized over the
                // segment is at least the same composition of those
                // per-axis relaxations (each term bounded below
                // independently). Relaxing HERE — before any selector reads
                // them — also covers the in-box selector's `max(dUp, dDn)`,
                // since relaxation is monotone. Only BOXFOLD branches ever
                // transport a segment (`slabExact4`), so the mandelbox
                // refresh below needs no counterpart.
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
          for (let b = 0; b < branchCount; b++) {
            let ix: number;
            let iy: number;
            let iz: number;
            let iw: number;
            let branchSigma: number;
            // The candidate's floor — its chain's floor, raised below by
            // the branch's own region certificate — is knowable BEFORE the
            // child transform (stage 1: branchRd needs only the
            // branch decode), so the floor-vs-best prune runs first and
            // only surviving branches pay the inverse application.
            let candFloor = pFloor;
            if (kind === SURFACE_FOLD_NONE) {
              if (candFloor > 0 && candFloor >= best) continue;
              // Stage-2 B&B skips (see the hoist comment above), point
              // queries only.
              if (stage2) {
                // A post-carrying map prices `pre` = the UN-POSTED point
                // (the chain-point hoist is sector-invariant, not
                // post-invariant); post-free maps keep the hoisted forms.
                const postLiveArm = map.postInvM !== null;
                const rDir =
                  (postLiveArm
                    ? gX * pX + gY * pY + gZ * pZ + gW * pW
                    : gX * sX + gY * sY + gZ * sZ + gW * sW) + bnbT;
                const sTerm0 = postLiveArm
                  ? pX * pX + pY * pY + pZ * pZ + pW * pW
                  : chainNormSq;
                const rEsc = R + best * invChildScale;
                if (rDir > escapeRadius && rDir >= rEsc) continue;
                const sTerm = sTerm0 * bnbSigmaSq;
                if (sTerm > needESq) {
                  const needC = rEsc + bnbT;
                  if (needC <= 0 || sTerm >= needC * needC) continue;
                }
                if (keptCount === FOLD_W4) {
                  const qReq =
                    R +
                    Math.max(
                      0,
                      Math.max(best * invChildScale, fnWorstKey * invPScale),
                    );
                  if (rDir >= qReq) continue;
                  const need = qReq + bnbT;
                  if (sTerm >= need * need) continue;
                }
              }
              ix = im[0] * pX + im[1] * pY + im[2] * pZ + im[3] * pW + it[0];
              iy = im[4] * pX + im[5] * pY + im[6] * pZ + im[7] * pW + it[1];
              iz = im[8] * pX + im[9] * pY + im[10] * pZ + im[11] * pW + it[2];
              iw =
                im[12] * pX + im[13] * pY + im[14] * pZ + im[15] * pW + it[3];
              if (segment) {
                if (map.postInvM !== null) {
                  applyLinear4(im, UNPOST_EXT4, FOLD_IMG_EXT4);
                } else {
                  applyLinear4(im, FOLD_SWEEP_EXT4, FOLD_IMG_EXT4);
                }
              }
              branchSigma = map.sigmaMin;
            } else {
              let branchRd: number;
              if (
                kind === SURFACE_FOLD_SPHEREFOLD ||
                (kind === SURFACE_FOLD_MANDELBOX && b % 81 === 0)
              ) {
                // (Re)compute the spherefold branch this b enters: outer
                // identity, inner ×mR²/fR² (conformal sigma fR²/mR²), mid
                // inversion in the sphere of radius fR (query-dependent
                // sigma |u|/fR), each with its distance to the branch's
                // OUTPUT region (outer outside radius fR, inner inside
                // fR²/mR, mid the shell between). Every one of those is a
                // RADIAL statement, so the 3D expressions carry up
                // unchanged — only `ru` gained a term. The mandelbox's box
                // expansion is 81 wide here, so its sphere branch turns
                // over every 81st index (3D: 27th).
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
                    // Inverting a chain point this close to the sector
                    // origin would overflow the GPU mirrors' f32; the mid
                    // piece lives in the u-space shell fR <= |·| <= fR²/mR,
                    // so fold the shell bound |w|·(fR − |u|) —
                    // ~pScale·|w|·fR, never a near-zero ghost term — and
                    // skip the branch (box expansion included, 81 wide
                    // here). A settled fold, so the standard exits apply.
                    // Point queries only: a spherefold map never transports
                    // a segment (`slabExact4`), so the shell bound needs no
                    // segment form. At the band's last level the shell
                    // bound speaks for out-of-band content only (the
                    // branch produces no candidate, and one it would is at
                    // radius fR²/|u| — far outside every C0's ball), so
                    // the fold is skipped with it.
                    if (!lastLevel) {
                      let shellCert = pScale * regionAbsW * (fr.fixedR - ru);
                      if (pFloor > shellCert) shellCert = pFloor;
                      if (shellCert < best) {
                        best = shellCert;
                        if (
                          best <= sphereBound ||
                          best * finalScale < bailBelow
                        ) {
                          return descentValue(best, sphereBound, finalScale);
                        }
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
                // This sphere branch's childScale reciprocal for the
                // stage-2 skip (sfSigma just changed).
                invChildScale = 1 / (pScale * map.foldSigma * sfSigma);
                if (kind === SURFACE_FOLD_MANDELBOX) {
                  // No segment relaxation on this refresh — a mandelbox map
                  // never transports one (`slabExact4`).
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
              if (kind === SURFACE_FOLD_SPHEREFOLD) {
                cx = vx;
                cy = vy;
                cz = vz;
                cw = vw;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest, FOUR digits — `b = selX + 3·selY + 9·selZ +
                // 27·selW` (3D's three-digit code with the w axis
                // appended). Each selector is paired with the distance from
                // the source point to that branch's output interval (id
                // [−1,1], up (−inf,1], down [−1,inf)).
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
                  // The branch's own derivative is `diag(±1)`: the in-box
                  // preimage is `u` (+1), both folded ones are `±2 − u`
                  // (−1). A reflection takes the segment to a segment, so
                  // the half-extent just picks up those signs.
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
                  kind === SURFACE_FOLD_BOXFOLD
                    ? boxRd
                    : sfRd > sfSigma * boxRd
                      ? sfRd
                      : sfSigma * boxRd;
              }
              if (branchRd > 0) {
                const flr = pScale * regionAbsW * branchRd;
                if (flr > candFloor) candFloor = flr;
              }
              // Floor-vs-best prune: every fold the candidate's subtree
              // could ever contribute is >= its floor, which already
              // cannot advance the min. Pruned branches never reach the
              // inverse application below.
              if (candFloor > 0 && candFloor >= best) continue;
              // Stage-2 B&B skips (see the hoist comment above); the
              // bounds read the branch preimage exactly, after the shell
              // guard. Point queries only — see the SEGMENT BYPASS note.
              if (stage2) {
                const rDir = gX * cx + gY * cy + gZ * cz + gW * cw + bnbT;
                const rEsc = R + best * invChildScale;
                if (rDir > escapeRadius && rDir >= rEsc) continue;
                const sTerm =
                  (cx * cx + cy * cy + cz * cz + cw * cw) * bnbSigmaSq;
                if (sTerm > needESq) {
                  const needC = rEsc + bnbT;
                  if (needC <= 0 || sTerm >= needC * needC) continue;
                }
                if (keptCount === FOLD_W4) {
                  const qReq =
                    R +
                    Math.max(
                      0,
                      Math.max(best * invChildScale, fnWorstKey * invPScale),
                    );
                  if (rDir >= qReq) continue;
                  const need = qReq + bnbT;
                  if (sTerm >= need * need) continue;
                }
              }
              ix = im[0] * cx + im[1] * cy + im[2] * cz + im[3] * cw + it[0];
              iy = im[4] * cx + im[5] * cy + im[6] * cz + im[7] * cw + it[1];
              iz = im[8] * cx + im[9] * cy + im[10] * cz + im[11] * cw + it[2];
              iw =
                im[12] * cx + im[13] * cy + im[14] * cz + im[15] * cw + it[3];
              if (segment) {
                FOLD_IMG_EXT4[0] =
                  im[0] * bex + im[1] * bey + im[2] * bez + im[3] * bew;
                FOLD_IMG_EXT4[1] =
                  im[4] * bex + im[5] * bey + im[6] * bez + im[7] * bew;
                FOLD_IMG_EXT4[2] =
                  im[8] * bex + im[9] * bey + im[10] * bez + im[11] * bew;
                FOLD_IMG_EXT4[3] =
                  im[12] * bex + im[13] * bey + im[14] * bez + im[15] * bew;
              }
              branchSigma = map.foldSigma * sfSigma;
            }
            const r = segmentRadius(ix, iy, iz, iw, FOLD_IMG_EXT4);
            const childScale = pScale * branchSigma;
            if (condensation) {
              const shapeTerm = scheduledCondensationTerm4(
                de,
                depth + 1,
                childScale,
                ix,
                iy,
                iz,
                iw,
                childState,
              );
              if (shapeTerm < best) best = shapeTerm;
            }
            let key = pScale * (r - R);
            if (candFloor > 0 && candFloor > key) key = candFloor;
            // The candidate's ball certificate — the affine body's
            // last-level rule: at the band's last level it would bound the
            // plain attractor, so it folds nothing (the escape fold below
            // and the out-of-sphere eviction fold become no-ops).
            let cert = lastLevel ? Infinity : childScale * (r - R);
            if (candFloor > 0 && candFloor > cert) cert = candFloor;
            // Past the escape radius deeper refinement cannot improve the
            // min: fold the (floor-raised) certificate plain, exactly as
            // the affine body's escape-radius folds stay plain.
            if (r > escapeRadius) {
              if (cert < best) {
                best = cert;
                if (best <= sphereBound || best * finalScale < bailBelow) {
                  return descentValue(best, sphereBound, finalScale);
                }
              }
              continue;
            }
            if (foldFrontierTap4 !== null) {
              foldFrontierTap4.candidate(depth, {
                key,
                x: ix,
                y: iy,
                z: iz,
                w: iw,
                scale: childScale,
                floor: candFloor,
                r,
              });
            }
            // Frontier insertion: UNSORTED storage with a tracked worst
            // slot. The kept set is still exactly the level's FOLD_W4
            // smallest floored keys — a full frontier replaces its worst
            // slot whenever a smaller key arrives, ties evicting the
            // newcomer — only the storage ORDER differs from a sorted
            // insert-shift. The shape is forced by 3D's GPU mirrors (Mesa's
            // compiler dies outright on data-dependent shift chains), and
            // this oracle keeps the identical structure so the eventual 4D
            // mirrors inherit a body that already compiles. Whatever leaves
            // the kept set — this candidate, or the displaced worst slot —
            // folds: escaped tuples their certificate, in-sphere tuples
            // their floor (the drop-fold rule; a floor-0 in-sphere drop
            // stays the silent overshoot-direction residual).
            let evX = 0;
            let evY = 0;
            let evZ = 0;
            let evW = 0;
            let evScale = 0;
            let evR = 0;
            let evCert = 0;
            let evFloor = 0;
            let evState = SURFACE_CHAOS_WILDCARD;
            let evHas = false;
            if (keptCount === FOLD_W4 && key >= fnWorstKey) {
              evX = ix;
              evY = iy;
              evZ = iz;
              evW = iw;
              FOLD_EV_EXT4.set(FOLD_IMG_EXT4);
              evScale = childScale;
              evR = r;
              evCert = cert;
              evFloor = candFloor;
              evState = childState;
              evHas = true;
            } else {
              let slot: number;
              if (keptCount === FOLD_W4) {
                slot = fnWorstIdx;
                evX = fnX[slot];
                evY = fnY[slot];
                evZ = fnZ[slot];
                evW = fnW[slot];
                FOLD_EV_EXT4[0] = fnExtX[slot];
                FOLD_EV_EXT4[1] = fnExtY[slot];
                FOLD_EV_EXT4[2] = fnExtZ[slot];
                FOLD_EV_EXT4[3] = fnExtW[slot];
                evScale = fnScale[slot];
                evR = fnR[slot];
                evCert = fnCert[slot];
                evFloor = fnFloor[slot];
                evState = fnState[slot];
                evHas = true;
              } else {
                slot = keptCount;
                keptCount++;
              }
              fnKey[slot] = key;
              fnX[slot] = ix;
              fnY[slot] = iy;
              fnZ[slot] = iz;
              fnW[slot] = iw;
              fnExtX[slot] = FOLD_IMG_EXT4[0];
              fnExtY[slot] = FOLD_IMG_EXT4[1];
              fnExtZ[slot] = FOLD_IMG_EXT4[2];
              fnExtW[slot] = FOLD_IMG_EXT4[3];
              fnScale[slot] = childScale;
              fnFloor[slot] = candFloor;
              fnR[slot] = r;
              fnCert[slot] = cert;
              fnState[slot] = childState;
              // Recompute the worst kept key once the frontier is full —
              // a fixed-bound scan of reads, first max wins.
              if (keptCount === FOLD_W4) {
                fnWorstKey = -Infinity;
                fnWorstIdx = 0;
                for (let s = 0; s < FOLD_W4; s++) {
                  if (fnKey[s] > fnWorstKey) {
                    fnWorstKey = fnKey[s];
                    fnWorstIdx = s;
                  }
                }
              }
            }
            if (evHas) {
              if (evR > R) {
                if (evCert < best) {
                  let folded = evCert;
                  if (refine) {
                    // The lazy guard: refinement can only RAISE a
                    // certificate, so only folds that would advance the min
                    // pay the extra Hutchinson level.
                    const rc = refinedCertValue4(
                      de,
                      evX,
                      evY,
                      evZ,
                      evW,
                      FOLD_EV_EXT4,
                      evR,
                      evScale,
                      segment,
                      depth + 1,
                      evState,
                    );
                    if (rc > folded) folded = rc;
                  }
                  if (folded < best) {
                    best = folded;
                    if (best <= sphereBound || best * finalScale < bailBelow) {
                      return descentValue(best, sphereBound, finalScale);
                    }
                  }
                }
              } else if (
                futureCondensation &&
                depth + 1 < firstCondensationDepth
              ) {
                // The evicted in-ball terminal, gated like the 3D fold
                // frontier's (the evicted-subtree terminal gate, which
                // descendFold4 had missed): once the band is open at the
                // candidate's own
                // level its C0 term has already been folded, so the
                // enclosure ball must not double as a hit, and the
                // candidate takes the drop-fold rule below. One level short
                // of the band's opening the stamp expansion folds the
                // first enabled stamps' real terms instead.
                if (depth + 2 === firstCondensationDepth) {
                  best = expandPreBandStampsFold4(
                    de,
                    depth,
                    evX,
                    evY,
                    evZ,
                    evW,
                    evScale,
                    evState,
                    evFloor,
                    best,
                  );
                  if (best <= sphereBound || best * finalScale < bailBelow) {
                    return descentValue(best, sphereBound, finalScale);
                  }
                } else {
                  const subtree = evScale * (evR - R);
                  if (subtree < best) best = subtree;
                  if (best <= sphereBound || best * finalScale < bailBelow) {
                    return descentValue(best, sphereBound, finalScale);
                  }
                }
              } else if (!lastLevel && evFloor > 0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term: the floor is a valid bound for
                // the subtree's pieces at ANY level, so near out-of-band
                // content it reads small and fabricates the phantom the
                // last-level rule removes. The band's own signal is already
                // folded per candidate above.
                best = evFloor;
                if (best <= sphereBound || best * finalScale < bailBelow) {
                  return descentValue(best, sphereBound, finalScale);
                }
              }
            }
          }
        }
      }
    }
    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, half-extent, scale, floor and
    // radius).
    for (let i = 0; i < keptCount; i++) {
      fcX[i] = fnX[i];
      fcY[i] = fnY[i];
      fcZ[i] = fnZ[i];
      fcW[i] = fnW[i];
      fcExtX[i] = fnExtX[i];
      fcExtY[i] = fnExtY[i];
      fcExtZ[i] = fnExtZ[i];
      fcExtW[i] = fnExtW[i];
      fcScale[i] = fnScale[i];
      fcFloor[i] = fnFloor[i];
      fcR[i] = fnR[i];
      fcState[i] = fnState[i];
    }
    chainCount = keptCount;
    if (foldFrontierTap4 !== null) {
      const kept: FoldFrontierCandidate4[] = [];
      for (let i = 0; i < keptCount; i++) {
        kept.push({
          key: fnKey[i],
          x: fnX[i],
          y: fnY[i],
          z: fnZ[i],
          w: fnW[i],
          scale: fnScale[i],
          floor: fnFloor[i],
          r: fnR[i],
        });
      }
      foldFrontierTap4.level(depth, kept);
    }
    // THE BAND ENDS HERE (the 3D fold frontier's break): every level below
    // this one holds out-of-band content only, so the kept frontier would
    // never reach a term the band displays.
    if (lastLevel) {
      bandEnded = true;
      break;
    }
  }

  // Floor-raised KIFS terminals for every chain alive at the depth cap: a
  // floor-0 chain is a true preimage orbit (its negative terminal is the
  // hit signal), a strayed chain folds its certified positive floor.
  // A band that ENDED the descent leaves nothing below its chains: their
  // ball terminal would be the plain attractor's hit signal (the phantom
  // the last-level rule removes), so it folds only at a real depth cap —
  // the affine body's !bandEnded asymmetry, with the condensation terms
  // kept (they are +Infinity outside the band, no-ops either way).
  const terminalR = de.schedule
    ? de.schedule.bounds[Math.min(maxDepth, de.schedule.depth)].radius
    : R;
  for (let c = 0; c < chainCount; c++) {
    if (condensation) {
      const shapeTerm = scheduledCondensationTerm4(
        de,
        maxDepth,
        fcScale[c],
        fcX[c],
        fcY[c],
        fcZ[c],
        fcW[c],
        fcState[c],
      );
      if (shapeTerm < best) best = shapeTerm;
    }
    if (!bandEnded) {
      let terminal = fcScale[c] * (fcR[c] - terminalR);
      if (fcFloor[c] > 0 && fcFloor[c] > terminal) terminal = fcFloor[c];
      if (terminal < best) best = terminal;
    }
  }
  return descentValue(best, sphereBound, finalScale);
}
