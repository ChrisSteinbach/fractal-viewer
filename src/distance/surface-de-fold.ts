import { refinedCertValue } from "./surface-de-certificate";
import {
  SURFACE_CHAOS_WILDCARD,
  condensationLastLevel,
  descentValue,
  footprintDepthCap,
  scheduledCondensationHasFutureDepth,
  scheduledCondensationTerm3,
  stepSector,
  surfaceChaosAllows,
  surfaceRootHides,
} from "./surface-de-query";
import { expandPreBandStampsFold } from "./surface-de-stamps";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { Vec3 } from "../shape/vec";

/**
 * The 3D fold descent, ordinary and refined: a frontier over every
 * (sector, map, fold branch) child, with its scratch and the test-only
 * observation tap.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

// Module-scope scratch for descendFold — the current frontier, the
// next-level kept tuples (key-ascending), and the sector-sweep triple.
// Zero-allocation hot path; single-threaded by construction (each worker
// owns its module instance, and refinedCertValue never re-enters
// descendFold).
const FOLD_W = SURFACE_FOLD_BEAM_WIDTH;

const fcX = new Float64Array(FOLD_W);

const fcY = new Float64Array(FOLD_W);

const fcZ = new Float64Array(FOLD_W);

const fcScale = new Float64Array(FOLD_W);

const fcFloor = new Float64Array(FOLD_W);

const fcR = new Float64Array(FOLD_W);

const fcState = new Uint32Array(FOLD_W);

const fnKey = new Float64Array(FOLD_W);

const fnX = new Float64Array(FOLD_W);

const fnY = new Float64Array(FOLD_W);

const fnZ = new Float64Array(FOLD_W);

const fnScale = new Float64Array(FOLD_W);

const fnFloor = new Float64Array(FOLD_W);

const fnR = new Float64Array(FOLD_W);

const fnCert = new Float64Array(FOLD_W);

const fnState = new Uint32Array(FOLD_W);

const FOLD_SWEEP = [0, 0, 0];

/** One frontier-insertion candidate as {@link FoldFrontierTap} reports it:
 * the floored selection key and the chain state the slot would carry. */
export interface FoldFrontierCandidate {
  key: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  floor: number;
  r: number;
}

/**
 * Test-only observation tap on {@link descendFold}'s frontier.
 * When installed, every candidate that reaches frontier INSERTION (i.e.
 * survived the floor-vs-best prune and the B&B skips and did not fold as
 * an escape) is reported in arrival order, and every level that completes
 * its sweep reports the kept slots in slot order — levels truncated by a
 * value-exact early exit report nothing. The contract this exists to pin:
 * the kept set is exactly the level's FOLD_W smallest floored keys, a
 * full frontier replacing its first-scanned worst slot only when a
 * STRICTLY smaller key arrives (ties evict the newcomer). The cross-check
 * lives in surface-de-fold.test.ts as a brute-force replay of the candidate
 * stream. Production never installs a tap: the null path costs one
 * pointer check per inserted candidate and per level, and the GLSL/WGSL
 * mirrors carry no counterpart — the tap reads state, never perturbs it.
 */
export interface FoldFrontierTap {
  candidate(depth: number, c: FoldFrontierCandidate): void;
  level(depth: number, kept: FoldFrontierCandidate[]): void;
}

let foldFrontierTap: FoldFrontierTap | null = null;

/** Install (or clear, with `null`) the {@link FoldFrontierTap}. Tests
 * only; callers must clear the tap in a `finally`. */
export function setFoldFrontierTap(tap: FoldFrontierTap | null): void {
  foldFrontierTap = tap;
}

/**
 * Fold-system descent: a width-{@link SURFACE_FOLD_BEAM_WIDTH}
 * FRONTIER of chains replaces {@link descend}'s two-plus-two ladder
 * slots. The shape is forced by measurement, not preference: fold maps
 * spawn up to 81 branch candidates each, whole SETS of them stay
 * in-sphere simultaneously (exhaustive reference peaks of 30-50 live
 * chains against the affine mode's at-most-m), and a four-slot beam
 * measurably erodes the surface (exact on-attractor queries read up to
 * ~2e-2R positive). Three mechanisms make the wide frontier both correct
 * and affordable:
 *
 * - REGION FLOORS. Every candidate inherits its chain's floor — the
 *   strongest `scale · |w| · regionDist` certificate collected along its
 *   branch history (module doc, fold section) — and every value the
 *   candidate ever folds (escape certificate, drop, cap terminal) is
 *   raised to it. A chain whose floor is still 0 at the cap took every
 *   fold branch inside that branch's output region, so an exact preimage
 *   exists at every level (affine steps always are one): the query is
 *   within the chain's telescoped Lipschitz product of the attractor,
 *   and its negative cap terminal is the legitimate hit signal — while a
 *   spurious "wanderer" (the inversion-riding chains that otherwise
 *   never escape) strays by construction, earns a positive floor, and
 *   can no longer fabricate a hit. This is what turns the mid branch's
 *   escape-defeating inversion from unsound to merely expensive.
 * - FLOORED KEYS + THE DROP-FOLD RULE. Selection ranks by
 *   `max(pScale·(r − R), floor)`, so strayed branches never outrank a
 *   floor-0 (possibly true) tracker, and a tuple dropped off the
 *   frontier folds its floor when it has one — the subtree's every fold
 *   is >= its floor (floors only grow), so the drop loses tightness,
 *   never validity. Measured: violations are 0 at EVERY width with the
 *   rule active, width included only buys tracking accuracy.
 * - FLOOR-VS-BEST PRUNE. A candidate whose floor already reaches the
 *   running min cannot advance it (every deeper fold is >= the floor),
 *   so it is skipped outright — this is what collapses the frontier from
 *   branch-count blowup to the measured 10-33 peak.
 * - BRANCH-AND-BOUND SKIP (stage 2). Both the floor prune and
 *   the transform reorder above it still pay the branch decode; this
 *   skip prices the CHILD before the inverse application, from
 *   `r >= invMSigmaMin·|pre| − invTNorm`. A candidate provably past the
 *   escape radius with certificate >= best, or — frontier full — provably
 *   both non-displacing (key >= worst kept) and fold-no-op, is a state
 *   no-op and is skipped BIT-IDENTICALLY (the in-loop comment carries
 *   the case analysis; measured byte-identical on the harness's full
 *   probe gauntlet, transforms/call sharply down).
 *
 * Everything else mirrors {@link descend}: same prologue/lens, same
 * selection-key semantics otherwise, same escape-radius folds (plain on
 * both paths), same guarded refinement of escaped folds
 * ({@link refinedCertValue} — the certificate keeps its floor via max:
 * refinement examines the child's own neighbourhood, the floor its
 * branch history, so the pair's max is the strongest settled term), same
 * cutoff/sphere-floor exits after every settled fold (the cutoff and
 * sphere-floor contract carries verbatim: `best` is monotone and every folded
 * term is finalized), and the same KIFS cap terminals — floor-raised,
 * for every live chain alike (the affine body's A/B-vs-validity-slot
 * asymmetry exists to starve affine wanderers, which floors handle
 * better here). In-sphere floor-0 drops past the frontier width remain
 * the one silent residual, overshoot-direction only — measured zero at
 * this width on the probe set.
 *
 * MIRROR NOTE: the GLSL fold tracer marches this body's refine=FALSE
 * path — and refine=false IS the fold production estimator everywhere
 * (the SURFACE_FOLDS GLSL variant, the WGSL fold core, the empty-space grid
 * floors priced "plain"; refined-on-folds is harness/test-only). Region
 * floors, not refinement, carry the ghost-killing on fold systems
 * (deep-void false hits are 0 for both estimators), and
 * {@link refinedCertValue}'s branch sweep inlined into the frontier's
 * innermost GLSL loop is part of what Mesa's compiler died on (see
 * surface-material-glsl-fold.ts's notes). Refinement is NOT a bit-level
 * no-op here: it carries the disclosed width-bound tail, so the
 * surface-beam harness gates the base row.
 */
export function descendFold(
  de: SurfaceDE,
  p: Vec3,
  refine: boolean,
  cutoff = 0,
  footprint = 0,
): number {
  const maxDepth = footprintDepthCap(de, footprint);
  let x = p[0];
  let y = p[1];
  let z = p[2];
  let finalScale = 1;
  if (de.final) {
    const f = de.final;
    const qx = f.invM[0] * x + f.invM[1] * y + f.invM[2] * z + f.invT[0];
    const qy = f.invM[3] * x + f.invM[4] * y + f.invM[5] * z + f.invT[1];
    const qz = f.invM[6] * x + f.invM[7] * y + f.invM[8] * z + f.invT[2];
    x = qx;
    y = qy;
    z = qz;
    finalScale = f.sigmaMin;
  }

  const { order, plane, stepCos, stepSin } = de.symmetry;
  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const condensation = de.condensation;
  // The first A level, where a hidden map is not admitted (surfaceRootHides).
  const rootDepth = de.schedule?.depth ?? 0;
  // The affine body's `firstCondensationDepth` gate, verbatim: the in-ball
  // eviction terminal is suppressed once the band is open at the
  // candidate's own level (its C0 term already spoke), where the enclosing
  // ball would otherwise read as a hit across its whole interior.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = Math.hypot(x - bcX, y - bcY, z - bcZ);
  const sphereBound = startR - R;
  let best = Infinity;
  const bailBelow =
    cutoff > 0 && sphereBound * finalScale < cutoff ? cutoff : -Infinity;

  let chainCount = 1;
  fcX[0] = x;
  fcY[0] = y;
  fcZ[0] = z;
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
    const stage2 = !inB && !condensation;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    if (condensation) {
      for (let c = 0; c < chainCount; c++) {
        const term = scheduledCondensationTerm3(
          de,
          depth,
          fcScale[c],
          fcX[c],
          fcY[c],
          fcZ[c],
          fcState[c],
        );
        if (term < best) best = term;
      }
      if (best <= sphereBound || best * finalScale < bailBelow) {
        return descentValue(best, sphereBound, finalScale);
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth(
      de,
      depth + 1,
    );
    // THE BAND'S LAST LEVEL ({@link condensationLastLevel}): no descendant
    // of this level's children can hold an enabled C0, and each child's own
    // C0 is folded as it is generated below. Every other term this level
    // could fold — the candidate's ball certificate, the mid branch's shell
    // bound, an evicted chain's drop floor, the depth-cap ball terminal —
    // speaks for the PLAIN attractor (ball and region certificates alike
    // bound where pieces of EVERY level live), which drew a finite band's
    // phantom attractor surfaces. They are gated, the frontier swap still
    // runs, and the loop ends with this level; the terminals past it are
    // skipped (bandEnded).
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
      // Stage-2 hoists: the chain-point norm is sector-invariant
      // (sectors rotate about an axis through the origin), so the affine
      // arm's |pre|² is one number per chain; 1/pScale prices the skip's
      // frontier-key condition.
      // Off under condensation. R still encloses every nested C0, so the
      // skip stays sound there, but not a no-op: a candidate's own C0 term
      // is damped to 0.9 of its distance, which can read below best when the
      // ball certificate does not. The GPU mirrors run without the skips and
      // fold that term, so skipping it here read up to 0.057 above them.
      const chainNormSq = sX * sX + sY * sY + sZ * sZ;
      const invPScale = 1 / pScale;
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(plane, stepCos, stepSin, sX, sY, sZ, FOLD_SWEEP);
          sX = FOLD_SWEEP[0];
          sY = FOLD_SWEEP[1];
          sZ = FOLD_SWEEP[2];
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
          // Fold-branch sweep (module doc): one candidate per inverse
          // BRANCH — 27 (boxfold), 3 (spherefold), 81 (mandelbox), 1
          // (affine map in a mixed system) — enumerated unconditionally;
          // validity never depends on which fold cell the attractor
          // actually occupies.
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
          const regionAbsW =
            map.postInvM === null ? absW : absW * map.postSigmaMin;
          // The map's own POST-AFFINE inverse, between the sector sweep and
          // the branch machinery (the un-post stage — applied BEFORE the
          // un-weighted u-space point below, since the forward order is
          // affine -> variations -> post). `null` skips.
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
          // the second stays tight when the inverse translation
          // dominates the child radius — the measured fold case, where
          // the sigma form's −|invT| slack made it fire never.) The
          // directional form is radical-free and tested directly; the
          // sigma form is tested squared (both sides nonnegative by
          // construction). Two no-op classes:
          //
          // - ESCAPE skip: rLower STRICTLY > escapeRadius forces the
          //   plain escape fold, which is a no-op when also
          //   childScale·(rLower − R) >= best (the folded certificate is
          //   >= its own lower bound; a cert >= best never updates best,
          //   so the early exits cannot fire either). No frontier state
          //   involved, so this arm works at ANY keptCount.
          // - FRONTIER skip, only with the frontier FULL: (a)
          //   rLower >= R and childScale·(rLower − R) >= best — the
          //   eviction fold cannot advance the min (refinement only
          //   raises folded certificates, and at rLower = R exactly,
          //   possible only with best <= 0, the in-sphere eviction folds
          //   a positive floor or nothing — either way a no-op) — AND
          //   (b) pScale·(rLower − R) >= fnWorstKey, so key >= fnWorstKey
          //   and ties-evict-the-newcomer takes the eviction path for
          //   certain. Encoded via qReq = R + max(0, best/childScale,
          //   fnWorstKey/pScale): skip iff
          //   |pre|²·invMSigmaMin² >= (qReq + invTNorm)².
          //
          // best/fnWorstKey only DECREASE within a level, so a skip
          // decided now would also be decided at any later state;
          // enumeration order (and thus every tie-break) is untouched.
          const bnbSigma = map.invMSigmaMin;
          const bnbSigmaSq = bnbSigma * bnbSigma;
          const bnbT = map.invTNorm;
          const needE = escapeRadius + bnbT;
          const needESq = needE * needE;
          const bnbDir = map.bnbDir;
          const gX = bnbDir[0];
          const gY = bnbDir[1];
          const gZ = bnbDir[2];
          let invChildScale =
            1 /
            (pScale *
              (kind === SURFACE_FOLD_NONE ? map.sigmaMin : map.foldSigma));
          // u-space chain point (q/w), the per-axis box preimage triple
          // {u, 2−u, −2−u} with the matching per-axis output-interval
          // distances (boxfold reads them off u once; mandelbox refreshes
          // them from each spherefold branch output), and the current
          // spherefold branch output + conformal sigma + region distance.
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
          // The map's authored fold lengths, hoisted out of the
          // branch loop; classic values reduce every expression to the
          // literal that shipped.
          const fr = map.foldRadii;
          const wall = fr.wall;
          const wall2 = 2 * wall;
          if (kind !== SURFACE_FOLD_NONE) {
            // The un-posted chain point (the post inverse applied to the
            // swept sX/sY/sZ above), then un-weighted into u-space — the
            // forward order affine -> variations -> post read backwards.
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
            // The candidate's floor — its chain's floor, raised below by
            // the branch's own region certificate — is knowable BEFORE the
            // child transform (stage 1: branchRd needs only the
            // branch decode), so the floor-vs-best prune runs first and
            // only surviving branches pay the inverse application.
            let candFloor = pFloor;
            if (kind === SURFACE_FOLD_NONE) {
              if (candFloor > 0 && candFloor >= best) continue;
              // Stage-2 B&B skips (see the hoist comment above). A map with
              // its own post prices `pre` = the UN-POSTED point (pX) — the
              // chain-point hoist is sector-invariant, not post-invariant —
              // so its two bounds read pX directly; post-free maps keep the
              // hoisted chain-point forms bit for bit.
              const preNormSq =
                map.postInvM !== null
                  ? pX * pX + pY * pY + pZ * pZ
                  : chainNormSq;
              const rDir =
                (map.postInvM !== null
                  ? gX * pX + gY * pY + gZ * pZ
                  : gX * sX + gY * sY + gZ * sZ) + bnbT;
              const rEsc = R + best * invChildScale;
              if (stage2 && rDir > escapeRadius && rDir >= rEsc) continue;
              const sTerm = preNormSq * bnbSigmaSq;
              if (stage2 && sTerm > needESq) {
                const needC = rEsc + bnbT;
                if (needC <= 0 || sTerm >= needC * needC) continue;
              }
              if (stage2 && keptCount === FOLD_W) {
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
              ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
              iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
              iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
              branchSigma = map.sigmaMin;
            } else {
              let branchRd: number;
              if (
                kind === SURFACE_FOLD_SPHEREFOLD ||
                (kind === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
              ) {
                // (Re)compute the spherefold branch this b enters: outer
                // identity, inner ×mR²/fR² (conformal sigma fR²/mR²), mid
                // inversion in the sphere of radius fR (query-dependent
                // sigma |u|/fR — module doc), each with its distance to the
                // branch's OUTPUT region (outer outside radius fR, inner
                // inside fR²/mR, mid the shell between).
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
                    // Inverting a chain point this close to the sector
                    // origin would overflow the GLSL mirror's f32; the mid
                    // piece lives in the u-space shell fR <= |·| <= fR²/mR,
                    // so fold the shell bound |w|·(fR − |u|) — ~pScale·|w|·fR,
                    // never a near-zero ghost term — and skip the branch
                    // (box expansion included). A settled fold, so the
                    // standard exits apply. At the band's last level the
                    // shell bound speaks for out-of-band content only (the
                    // branch produces no candidate, and one it would is at
                    // radius fR²/|u| — far outside every C0's ball), so the
                    // fold is skipped with it.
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
                // This sphere branch's childScale reciprocal for the
                // stage-2 skip (sfSigma just changed).
                invChildScale = 1 / (pScale * map.foldSigma * sfSigma);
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
                // Box branch decode: per-axis preimage selectors, x
                // fastest (b = selX + 3·selY + 9·selZ), each selector
                // paired with the distance from the source point to that
                // branch's output interval (id [−1,1], up (−inf,1],
                // down [−1,inf)).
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
              // guard.
              const rDir = gX * cx + gY * cy + gZ * cz + bnbT;
              const rEsc = R + best * invChildScale;
              if (stage2 && rDir > escapeRadius && rDir >= rEsc) continue;
              const sTerm = (cx * cx + cy * cy + cz * cz) * bnbSigmaSq;
              if (stage2 && sTerm > needESq) {
                const needC = rEsc + bnbT;
                if (needC <= 0 || sTerm >= needC * needC) continue;
              }
              if (stage2 && keptCount === FOLD_W) {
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
              ix = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
              iy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
              iz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
              branchSigma = map.foldSigma * sfSigma;
            }
            const icx = ix - bcX;
            const icy = iy - bcY;
            const icz = iz - bcZ;
            const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
            const childScale = pScale * branchSigma;
            if (condensation) {
              const shapeTerm = scheduledCondensationTerm3(
                de,
                depth + 1,
                childScale,
                ix,
                iy,
                iz,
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
            if (foldFrontierTap !== null) {
              foldFrontierTap.candidate(depth, {
                key,
                x: ix,
                y: iy,
                z: iz,
                scale: childScale,
                floor: candFloor,
                r,
              });
            }
            // Frontier insertion: UNSORTED storage with a tracked worst
            // slot. The kept set is still exactly the level's FOLD_W
            // smallest floored keys — a full frontier replaces its worst
            // slot whenever a smaller key arrives, ties evicting the
            // newcomer — only the storage ORDER differs from the sorted
            // insert-shift this replaces. The shape is forced by the GLSL
            // mirror: Mesa's compiler dies outright on the data-dependent
            // shift chains (measured on Iris Xe: seconds of linkProgram
            // stall, then VALIDATE_STATUS false with an empty info log and
            // a lost GL context — the driver-reset signature), while one
            // indexed write plus a fixed-bound read-only rescan compiles
            // fine; the oracle keeps the identical structure so the two
            // stay in lockstep term for term. Whatever leaves the kept set
            // — this candidate, or the displaced worst slot — folds:
            // escaped tuples their certificate, in-sphere tuples their
            // floor (the drop-fold rule; a floor-0 in-sphere drop stays
            // the silent overshoot-direction residual, measured zero at
            // this width).
            let evX = 0;
            let evY = 0;
            let evZ = 0;
            let evScale = 0;
            let evR = 0;
            let evCert = 0;
            let evFloor = 0;
            let evState = SURFACE_CHAOS_WILDCARD;
            let evHas = false;
            if (keptCount === FOLD_W && key >= fnWorstKey) {
              evX = ix;
              evY = iy;
              evZ = iz;
              evScale = childScale;
              evR = r;
              evCert = cert;
              evFloor = candFloor;
              evState = childState;
              evHas = true;
            } else {
              let slot: number;
              if (keptCount === FOLD_W) {
                slot = fnWorstIdx;
                evX = fnX[slot];
                evY = fnY[slot];
                evZ = fnZ[slot];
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
              fnScale[slot] = childScale;
              fnFloor[slot] = candFloor;
              fnR[slot] = r;
              fnCert[slot] = cert;
              fnState[slot] = childState;
              // Recompute the worst kept key once the frontier is full —
              // a fixed-bound scan of reads, first max wins.
              if (keptCount === FOLD_W) {
                fnWorstKey = -Infinity;
                fnWorstIdx = 0;
                for (let s = 0; s < FOLD_W; s++) {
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
                    const rc = refinedCertValue(
                      de,
                      evX,
                      evY,
                      evZ,
                      evR,
                      evScale,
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
                if (depth + 2 === firstCondensationDepth) {
                  best = expandPreBandStampsFold(
                    de,
                    depth,
                    evX,
                    evY,
                    evZ,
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
    // artifacts; the chains carry point, scale, floor and radius).
    for (let i = 0; i < keptCount; i++) {
      fcX[i] = fnX[i];
      fcY[i] = fnY[i];
      fcZ[i] = fnZ[i];
      fcScale[i] = fnScale[i];
      fcFloor[i] = fnFloor[i];
      fcR[i] = fnR[i];
      fcState[i] = fnState[i];
    }
    chainCount = keptCount;
    if (foldFrontierTap !== null) {
      const kept: FoldFrontierCandidate[] = [];
      for (let i = 0; i < keptCount; i++) {
        kept.push({
          key: fnKey[i],
          x: fnX[i],
          y: fnY[i],
          z: fnZ[i],
          scale: fnScale[i],
          floor: fnFloor[i],
          r: fnR[i],
        });
      }
      foldFrontierTap.level(depth, kept);
    }
    // THE BAND ENDS HERE (the affine body's break): every level below this
    // one holds out-of-band content only, so the kept frontier would never
    // reach a term the band displays.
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
      const shapeTerm = scheduledCondensationTerm3(
        de,
        maxDepth,
        fcScale[c],
        fcX[c],
        fcY[c],
        fcZ[c],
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
