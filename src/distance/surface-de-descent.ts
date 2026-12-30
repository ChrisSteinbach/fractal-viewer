import { refinedCertValue } from "./surface-de-certificate";
import {
  SURFACE_CHAOS_WILDCARD,
  condensationLastLevel,
  descentValue,
  footprintDepthCap,
  scheduledCondensationHasFutureDepth,
  scheduledCondensationTerm3,
  stateRadiusOf,
  stepSector,
  surfaceChaosAllows,
  surfaceRootHides,
} from "./surface-de-query";
import { expandPreBandStamps } from "./surface-de-stamps";
import { ESCAPE_FACTOR } from "../bounds/surface-de-state";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { Vec3 } from "../shape/vec";

/**
 * The 3D affine descent: one beam ladder for the ordinary and the
 * refined estimate, told apart by `refine`. Fold systems go to
 * `surface-de-fold.ts`.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/**
 * Shared beam-descent body for the FOLD-FREE {@link estimateDistance}
 * (`refine` false: plain frozen certificates) and
 * {@link estimateDistanceRefined} (`refine` true: one extra Hutchinson
 * level on the folds that beat the running min). One body, not two:
 * unlike the 4D twin (whose two estimators predate the guard and stay
 * self-contained), the refined 3D descent IS the plain descent with three
 * fold sites upgraded, and duplicating the ~100-line skeleton would leave
 * the mirrors to drift. The GLSL tracer mirrors the `refine === true`
 * path line for line. Systems with pure-fold maps route to
 * {@link descendFold} instead — a different frontier structure entirely
 * (see its doc) — so this body stays the affine mode's arithmetic,
 * untouched by the fold-branch sweep.
 *
 * `cutoff` is {@link estimateDistanceRefined}'s early-out threshold (see its
 * doc for the contract and why the exits sit where they sit); `0` — what
 * {@link estimateDistance} always passes — disables it entirely.
 */
export function descend(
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

  // Kaleidoscope sectors swept around the base maps — `order` 1
  // leaves every `k > 0` branch below dead, so a system without symmetry
  // runs the pre-sweep arithmetic unchanged.
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const sweep = [0, 0, 0];

  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const condensation = de.condensation;
  // The first A level, where a hidden map is not admitted (surfaceRootHides).
  const rootDepth = de.schedule?.depth ?? 0;
  // Absolute depth of the band's FIRST enabled level. An evicted in-ball
  // candidate whose own level is already enabled had its C0 term folded at
  // generation (the candidate loop's `shapeTerm`), so the invariant-ball
  // terminal the eviction would add is redundant there — and, because the
  // ball encloses the whole attractor, it is a HIT over every query inside
  // it, fabricating a surface across voids whenever the ball is loose
  // (multi-cluster bounds). It survives only for the pre-band levels, where
  // no C0 term can speak for the subtree at all.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = Math.hypot(x - bcX, y - bcY, z - bcZ);
  const sphereBound = startR - R;
  const wide = de.beamWidth > 1;
  // A chain's own component ball selects its escape / in-ball thresholds;
  // with no per-state bounds (single component, or a scheduled level) the
  // level's constants apply, bit for bit — so the fallback is the CALLER'S
  // own level radius, passed at each site (the depth loop's R is the
  // schedule level's bound when one exists; a single shared fallback would
  // read the global ball inside scheduled levels and shift the descent
  // there — the measured schedule-agreement drift).
  const stateBallRadius = (state: number, levelR: number): number =>
    stateRadiusOf(de, state, levelR);
  let best = Infinity;

  // Early-out threshold: the value below which the descent may
  // stop and hand the caller what it has. `-Infinity` disables the test —
  // for `cutoff <= 0` (callers that need the distance itself), and for a
  // depth-0 sphere floor that already holds the answer at or above the
  // cutoff no matter how far `best` falls, since the floor is what the
  // return would clamp to. Both exits below test `best * finalScale`
  // against it AFTER a fold, never a raw pre-refinement key. (That sphere
  // floor case now has its own unconditional exit — the sphere-floor pin
  // below — that fires the moment `best` reaches it, cutoff or not.)
  const bailBelow =
    cutoff > 0 && sphereBound * finalScale < cutoff ? cutoff : -Infinity;

  // Chain slot A starts at the (lensed) query; slot B idles until beam
  // selection fills it (width-2 systems only). Each chain carries the
  // contraction accumulated INCLUDING its own map and the radius its point
  // was selected at — `scale · (r - R)` is its terminal bound. V1/V2 are
  // the validity slots (widths 3/4): they hold the level's rank-3/4
  // candidates ONLY while those are in-sphere — branches that carry no
  // positive certificate, so dropping them was the measured invalidity —
  // and fold the ordinary refined certificate the moment they escape.
  const extra = de.beamWidth - 2;
  let aX = x;
  let aY = y;
  let aZ = z;
  let aScale = 1;
  let aR = startR;
  let aState = SURFACE_CHAOS_WILDCARD;
  let aLive = true;
  let bX = 0;
  let bY = 0;
  let bZ = 0;
  let bScale = 1;
  let bR = 0;
  let bState = SURFACE_CHAOS_WILDCARD;
  let bLive = false;
  // Validity chains carry no R field: unlike A/B they never fold a
  // terminal (see the note past the loop), and expansion re-derives every
  // child radius, so the selection radius is dead weight once occupancy
  // is decided.
  let v1X = 0;
  let v1Y = 0;
  let v1Z = 0;
  let v1Scale = 1;
  let v1State = SURFACE_CHAOS_WILDCARD;
  let v1Live = false;
  let v2X = 0;
  let v2Y = 0;
  let v2Z = 0;
  let v2Scale = 1;
  let v2State = SURFACE_CHAOS_WILDCARD;
  let v2Live = false;
  // Set when the finite band's last level ends the loop (see lastLevel).
  let bandEnded = false;

  for (let depth = 0; depth < maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) break;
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
    if (condensation) {
      if (aLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(de, depth, aScale, aX, aY, aZ, aState),
        );
      }
      if (bLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(de, depth, bScale, bX, bY, bZ, bState),
        );
      }
      if (v1Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(
            de,
            depth,
            v1Scale,
            v1X,
            v1Y,
            v1Z,
            v1State,
          ),
        );
      }
      if (v2Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(
            de,
            depth,
            v2Scale,
            v2X,
            v2Y,
            v2Z,
            v2State,
          ),
        );
      }
      if (best <= sphereBound || best * finalScale < bailBelow) {
        return descentValue(best, sphereBound, finalScale);
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth(
      de,
      depth + 1,
    );
    // THE BAND'S LAST LEVEL: no descendant of this level's children can hold
    // an enabled C0, and each child's own C0 is folded as it is generated.
    // Its ball certificate would bound the plain attractor instead, which
    // drew a finite band's phantom attractor surfaces, so it is +Infinity
    // and the descent ends with this level ({@link condensationLastLevel}).
    const lastLevel = condensationLastLevel(de, futureCondensation);
    // The two smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate fold
    // below (their certificates are meaningless until occupied).
    let c1Key = Infinity;
    let c1X = 0;
    let c1Y = 0;
    let c1Z = 0;
    let c1Scale = 1;
    let c1R = 0;
    let c1Cert = 0;
    let c1State = SURFACE_CHAOS_WILDCARD;
    let c2Key = Infinity;
    let c2X = 0;
    let c2Y = 0;
    let c2Z = 0;
    let c2Scale = 1;
    let c2R = 0;
    let c2Cert = 0;
    let c2State = SURFACE_CHAOS_WILDCARD;
    // Ranks 3/4, tracked the same way on widths 3/4 (a second insert-shift
    // ladder fed by everything the top-2 ladder evicts, so the pair holds
    // exactly the level's third- and fourth-smallest keys).
    let c3Key = Infinity;
    let c3X = 0;
    let c3Y = 0;
    let c3Z = 0;
    let c3Scale = 1;
    let c3R = 0;
    let c3Cert = 0;
    let c3State = SURFACE_CHAOS_WILDCARD;
    let c4Key = Infinity;
    let c4X = 0;
    let c4Y = 0;
    let c4Z = 0;
    let c4Scale = 1;
    let c4R = 0;
    let c4Cert = 0;
    let c4State = SURFACE_CHAOS_WILDCARD;
    for (let c = 0; c < 4; c++) {
      let pX: number;
      let pY: number;
      let pZ: number;
      let pScale: number;
      let pState: number;
      if (c === 0) {
        if (!aLive) continue;
        pX = aX;
        pY = aY;
        pZ = aZ;
        pScale = aScale;
        pState = aState;
      } else if (c === 1) {
        if (!bLive) continue;
        pX = bX;
        pY = bY;
        pZ = bZ;
        pScale = bScale;
        pState = bState;
      } else if (c === 2) {
        if (!v1Live) continue;
        pX = v1X;
        pY = v1Y;
        pZ = v1Z;
        pScale = v1Scale;
        pState = v1State;
      } else {
        if (!v2Live) continue;
        pX = v2X;
        pY = v2Y;
        pZ = v2Z;
        pScale = v2Scale;
        pState = v2State;
      }
      // Sector sweep: the chain point turns one step per
      // kaleidoscope sector and every BASE map is applied to it there, so
      // the candidates — and their SECTOR-MAJOR enumeration order, which is
      // exactly the order the expanded map list was built in — are the ones
      // the expansion produced. The ladders below therefore break ties the
      // same way, and the beam, the validity slots and the cutoff exits see
      // an unchanged stream.
      let sX = pX;
      let sY = pY;
      let sZ = pZ;
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(plane, stepCos, stepSin, sX, sY, sZ, sweep);
          sX = sweep[0];
          sY = sweep[1];
          sZ = sweep[2];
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
          // The map's own POST-AFFINE inverse, between the sector sweep and
          // the base inverse — the un-post stage the forward map's P
          // inserts (null: every map predating posts, untouched). The sweep
          // carries the copy dependence (Rot_kᵀ), so this factor is
          // per-MAP, not per-copy.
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
          // Per-component local frame when this map carries one (see
          // SurfaceDEMap.stateBoundCenter); the global ball otherwise, so
          // single-component builds are bit-identical.
          const mapBoundR = map.stateBoundRadius ?? R;
          const mapBoundC = map.stateBoundCenter;
          const icx = mapBoundC === undefined ? ix - bcX : ix - mapBoundC[0];
          const icy = mapBoundC === undefined ? iy - bcY : iy - mapBoundC[1];
          const icz = mapBoundC === undefined ? iz - bcZ : iz - mapBoundC[2];
          const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
          const key = pScale * (r - mapBoundR);
          const childScale = pScale * map.sigmaMin;
          const cert = lastLevel ? Infinity : childScale * (r - mapBoundR);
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
          // Exactly one tuple leaves the top-2 ladder per candidate — the
          // displaced runner-up, or the candidate itself. It spills to the
          // rank-3/4 ladder (widths 3/4) or folds below; empty-slot
          // sentinels flow through both harmlessly (key Infinity never
          // inserts, r = 0 never folds).
          let eKey = key;
          let eX = ix;
          let eY = iy;
          let eZ = iz;
          let eScale = childScale;
          let eR = r;
          let eCert = cert;
          let eState = childState;
          if (key < c1Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = c1Key;
            c2X = c1X;
            c2Y = c1Y;
            c2Z = c1Z;
            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
            c2State = c1State;
            c1Key = key;
            c1X = ix;
            c1Y = iy;
            c1Z = iz;
            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
            c1State = childState;
          } else if (key < c2Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = key;
            c2X = ix;
            c2Y = iy;
            c2Z = iz;
            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
            c2State = childState;
          }
          if (extra > 0) {
            // Spill into the rank-3/4 ladder; what THAT evicts (or the
            // spilled tuple itself, when it beats neither slot) falls
            // through to the fold below.
            if (eKey < c3Key) {
              // Keep the key paired with the evicted tuple. Condensation's
              // future-subtree fold distinguishes an actual in-ball eviction
              // from the empty Infinity/r=0 sentinel; dropping only this lane
              // turns that sentinel into a false whole-ball hit.
              const tKey = extra > 1 ? c4Key : c3Key;
              const tX = extra > 1 ? c4X : c3X;
              const tY = extra > 1 ? c4Y : c3Y;
              const tZ = extra > 1 ? c4Z : c3Z;
              const tScale = extra > 1 ? c4Scale : c3Scale;
              const tR = extra > 1 ? c4R : c3R;
              const tCert = extra > 1 ? c4Cert : c3Cert;
              const tState = extra > 1 ? c4State : c3State;
              if (extra > 1) {
                c4Key = c3Key;
                c4X = c3X;
                c4Y = c3Y;
                c4Z = c3Z;
                c4Scale = c3Scale;
                c4R = c3R;
                c4Cert = c3Cert;
                c4State = c3State;
              }
              c3Key = eKey;
              c3X = eX;
              c3Y = eY;
              c3Z = eZ;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
              c3State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            } else if (extra > 1 && eKey < c4Key) {
              const tKey = c4Key;
              const tX = c4X;
              const tY = c4Y;
              const tZ = c4Z;
              const tScale = c4Scale;
              const tR = c4R;
              const tCert = c4Cert;
              const tState = c4State;
              c4Key = eKey;
              c4X = eX;
              c4Y = eY;
              c4Z = eZ;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
              c4State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            }
          }
          // The tuple leaving the beam frontier: escaped candidates fold
          // their certificate (REFINED on the refined path, where the guard
          // already knows the plain certificate would have advanced the
          // min); an in-sphere tuple carries no positive certificate — on
          // widths 3/4 it can only get here past FOUR smaller keys, the
          // (shrunken) residual drop the slots exist for.
          if (eR > stateBallRadius(eState, R) && eCert < best) {
            const folded = refine
              ? refinedCertValue(de, eX, eY, eZ, eR, eScale, depth + 1, eState)
              : eCert;
            if (folded < best) {
              best = folded;
              // Cutoff exit plus the sphere-floor pin.
              // `folded` is FINALIZED — already refined on the refined
              // path, so no later level can lift it — and `best` only
              // falls from here. Once `best` sits at or below the depth-0
              // sphere bound the return is pinned at `sphereBound *
              // finalScale` no matter how much further `best` still
              // falls, so that case exits unconditionally; short of it,
              // once the value this would return sits under the caller's
              // acceptance epsilon the remaining descent cannot change
              // its verdict either.
              if (best <= sphereBound || best * finalScale < bailBelow) {
                return descentValue(best, sphereBound, finalScale);
              }
            }
          } else if (
            eKey < Infinity &&
            futureCondensation &&
            eR <= stateBallRadius(eState, R) &&
            depth + 1 < firstCondensationDepth
          ) {
            // Pre-band eviction: no C0 term can speak for this subtree yet
            // (its own level is disabled). One level short of the band's
            // opening the stamp expansion folds the first enabled stamps'
            // real terms instead of the invariant-ball terminal (see
            // {@link expandPreBandStamps}); deeper pre-band levels keep
            // the ball terminal.
            if (depth + 2 === firstCondensationDepth) {
              best = expandPreBandStamps(
                de,
                depth,
                eX,
                eY,
                eZ,
                eScale,
                eState,
                refine,
                best,
              );
              if (best <= sphereBound || best * finalScale < bailBelow) {
                return descentValue(best, sphereBound, finalScale);
              }
            } else {
              const subtree = eScale * (eR - stateBallRadius(eState, R));
              if (subtree < best) best = subtree;
            }
          }
        }
      }
    }
    // Promote: the best candidate always continues as chain A (or, past
    // the escape radius, folds its terminal and dies); the runner-up
    // becomes chain B only on width-2+ systems — width 1 folds it frozen,
    // exactly the classic sibling certificate. An in-sphere runner-up on a
    // width-1 system folds nothing: that is the documented residual drop.
    // Ranks 3/4 (widths 3/4) continue as validity chains ONLY while
    // in-sphere; escaped they fold the same refined certificate they would
    // have folded without the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < Infinity) {
      if (
        c1R >
        (childBound
          ? escapeRadius
          : ESCAPE_FACTOR * stateBallRadius(c1State, R))
      ) {
        if (c1Cert < best) best = c1Cert;
      } else {
        aX = c1X;
        aY = c1Y;
        aZ = c1Z;
        aScale = c1Scale;
        aR = c1R;
        aState = c1State;
        aLive = true;
      }
    }
    if (c2Key < Infinity) {
      if (!wide) {
        // Width-1 runner-up: the classic frozen sibling — the exact
        // certificate the 4D DE spike measured every ghost back to, so
        // the refined path refines it; the escape-radius fold below stays
        // PLAIN on both paths (matching estimateDistance4Refined: a
        // candidate past 2R folds a bound already >= childScale * R —
        // comfortably positive, so it can never read as a ghost and
        // refining it buys nothing a marcher could see).
        if (c2R > stateBallRadius(c2State, R) && c2Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c2X,
                c2Y,
                c2Z,
                c2R,
                c2Scale,
                depth + 1,
                c2State,
              )
            : c2Cert;
          if (folded < best) best = folded;
        } else if (
          futureCondensation &&
          c2R <= stateBallRadius(c2State, R) &&
          depth + 1 < firstCondensationDepth
        ) {
          if (depth + 2 === firstCondensationDepth) {
            best = expandPreBandStamps(
              de,
              depth,
              c2X,
              c2Y,
              c2Z,
              c2Scale,
              c2State,
              refine,
              best,
            );
            if (best <= sphereBound || best * finalScale < bailBelow) {
              return descentValue(best, sphereBound, finalScale);
            }
          } else {
            const subtree = c2Scale * (c2R - stateBallRadius(c2State, R));
            if (subtree < best) best = subtree;
          }
        }
      } else if (
        c2R >
        (childBound
          ? escapeRadius
          : ESCAPE_FACTOR * stateBallRadius(c2State, R))
      ) {
        if (c2Cert < best) best = c2Cert;
      } else {
        bX = c2X;
        bY = c2Y;
        bZ = c2Z;
        bScale = c2Scale;
        bR = c2R;
        bState = c2State;
        bLive = true;
      }
    }
    if (extra > 0 && c3Key < Infinity) {
      if (c3R > stateBallRadius(c3State, R)) {
        if (c3Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c3X,
                c3Y,
                c3Z,
                c3R,
                c3Scale,
                depth + 1,
                c3State,
              )
            : c3Cert;
          if (folded < best) best = folded;
        }
      } else {
        v1X = c3X;
        v1Y = c3Y;
        v1Z = c3Z;
        v1Scale = c3Scale;
        v1State = c3State;
        v1Live = true;
      }
    }
    if (extra > 1 && c4Key < Infinity) {
      if (c4R > stateBallRadius(c4State, R)) {
        if (c4Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c4X,
                c4Y,
                c4Z,
                c4R,
                c4Scale,
                depth + 1,
                c4State,
              )
            : c4Cert;
          if (folded < best) best = folded;
        }
      } else {
        v2X = c4X;
        v2Y = c4Y;
        v2Z = c4Z;
        v2Scale = c4Scale;
        v2State = c4State;
        v2Live = true;
      }
    }
    // Cutoff exit plus the sphere-floor pin, covering
    // the four promote folds above in one test: each of them either wrote
    // a SETTLED bound into `best` — the certificate this path folds
    // (refined for the caller that can pass a cutoff at all) at the three
    // refinable sites, the deliberately plain escape-radius bound at the
    // other two — or continued a chain, and neither the rest of this
    // level nor any deeper one can raise the running min back. Once
    // `best` is at or below the depth-0 sphere bound the eventual return
    // is already pinned at `sphereBound * finalScale`, so that case exits
    // unconditionally. Deliberately NOT a `break`: the
    // terminal bounds past the loop are folds the FULL descent only makes
    // at the depth cap, and folding one here could drop `best` below a
    // value the full computation never reaches.
    if (best <= sphereBound || best * finalScale < bailBelow) {
      return descentValue(best, sphereBound, finalScale);
    }
    if (lastLevel) {
      bandEnded = true;
      break;
    }
  }

  // Terminal bound of chains alive at the depth cap (the KIFS last-value
  // formula): non-positive when the chain tracked the attractor all the
  // way down.
  if (condensation) {
    if (aLive) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(de, maxDepth, aScale, aX, aY, aZ, aState),
      );
    }
    if (bLive) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(de, maxDepth, bScale, bX, bY, bZ, bState),
      );
    }
    if (v1Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(
          de,
          maxDepth,
          v1Scale,
          v1X,
          v1Y,
          v1Z,
          v1State,
        ),
      );
    }
    if (v2Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(
          de,
          maxDepth,
          v2Scale,
          v2X,
          v2Y,
          v2Z,
          v2State,
        ),
      );
    }
  }
  const terminalRadius = (state: number): number =>
    de.schedule
      ? de.schedule.bounds[Math.min(maxDepth, de.schedule.depth)].radius
      : stateBallRadius(state, R);
  // A band that ENDED the descent leaves nothing below its chains: their
  // ball terminal would be the plain attractor's hit signal (the phantom
  // the last-level rule removes), so it folds only at a real depth cap.
  if (aLive && !bandEnded) {
    const terminal = aScale * (aR - terminalRadius(aState));
    if (terminal < best) best = terminal;
  }
  if (bLive && !bandEnded) {
    const terminal = bScale * (bR - terminalRadius(bState));
    if (terminal < best) best = terminal;
  }
  // Validity chains fold NO cap terminal — deliberately asymmetric with
  // A/B. In-sphere means inside the bounding SPHERE, not near the
  // attractor, so a validity chain's cap terminal is a vacuous negative
  // bound that can only ever pull the estimate toward a fabricated hit
  // (the membrane direction the beam record calls the visually harmful
  // one), never fix a real one — the piece it tracks sits within
  // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
  // cap is not clamped. Measured (beam harness, all systems, both
  // estimators, widths 3/4): folding them changes NOTHING — whenever a
  // validity chain survives to the cap, chain A holds an equal-or-deeper
  // branch whose terminal already dominates — so the fold is omitted on
  // principle, not cost. (The disclosed repro3 void-false-hit uptick,
  // 0 -> 2/435 refined at width 4, comes from A's OWN terminal on
  // wanderer branches the validity slots keep alive in-sphere to the
  // depth cap — and in-sphere is not near-attractor, so the KIFS
  // last-value bound is vacuous for them at ANY cap size: re-measured
  // unchanged after the ceiling was raised from 48 to 128.)
  return descentValue(best, sphereBound, finalScale);
}
