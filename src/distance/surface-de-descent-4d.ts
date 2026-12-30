import { condensationTraversalDepth } from "../shape/condensation-de";
import {
  SURFACE_CHAOS_WILDCARD,
  condensationLastLevel,
  surfaceChaosAllows,
  surfaceRootHides,
} from "./surface-de-query";
import {
  UNPOST4,
  UNPOST_EXT4,
  applyLinear4,
  isSegment,
  scheduledCondensationHasFutureDepth4,
  scheduledCondensationTerm4,
  segmentRadius,
  stepSector4,
  unpostPoint4,
} from "./surface-de-query-4d";
import { expandPreBandStamps4 } from "./surface-de-stamps-4d";
import { ESCAPE_FACTOR } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { Vec4 } from "../shape/vec";

/**
 * The ordinary 4D affine descent. The refined one is
 * `surface-de-refined-4d.ts`; fold systems go to
 * `surface-de-fold-4d.ts`.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

export function descend4(
  de: SurfaceDE4,
  p: Vec4,
  halfExtent: Vec4 | null = null,
): number {
  const maxDepth = condensationTraversalDepth(de, de.maxDepth);
  let x = p[0];
  let y = p[1];
  let z = p[2];
  let w = p[3];
  // The query's half-extent, carried alongside the point down every chain.
  // Zero — the default — is the point query this module shipped with, and
  // every term below collapses to it exactly (see `segmentRadius`).
  const segment = isSegment(halfExtent);
  const ext = new Float64Array(4);
  if (segment) ext.set(halfExtent);
  let finalScale = 1;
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
    if (segment) applyLinear4(im, ext, ext);
    finalScale = f.sigmaMin;
  }

  // Kaleidoscope sectors swept around the base maps — `order` 1
  // leaves every `k > 0` branch below dead, so a system without symmetry
  // runs the pre-sweep arithmetic unchanged. `sweep`/`sweepExt` are the
  // sector scratch (point quadruple + slab half-extent), hoisted here so
  // the hot loop never allocates.
  const { order, stepBack } = de.symmetry;
  // The first A level, where a hidden map is not admitted.
  const rootDepth = de.schedule?.depth ?? 0;
  const sweep = [0, 0, 0, 0];
  const sweepExt = new Float64Array(4);

  const R = de.boundingRadius;
  const condensation = de.condensation;
  // The 3D body's `firstCondensationDepth` gate, verbatim.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = segmentRadius(x, y, z, w, ext);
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
    !segment &&
    state >= 0 &&
    de.maps[state] !== undefined &&
    de.maps[state].stateBoundRadius !== undefined
      ? de.maps[state].stateBoundRadius
      : levelR;
  let best = Infinity;

  // Chain slot A starts at the (lensed) query; slot B idles until beam
  // selection fills it (width-2 up). V1/V2 are the validity slots
  // (widths 3/4): they hold the level's rank-3/4 candidates ONLY while
  // those are in-sphere — branches that carry no positive certificate, so
  // dropping them was the measured invalidity — and fold the ordinary
  // certificate the moment they escape. Mirrors 3D's estimateDistance with
  // a fourth coordinate on every chain and candidate slot.
  //
  // Each slot's segment half-extent rides in its own 4-element buffer rather
  // than four more unrolled scalars: that keeps this body line-for-line with
  // the GLSL mirror, where the same quantity is one `vec4`. The candidate and
  // eviction buffers are hoisted out of the depth loop (the GLSL declares
  // them inside it, where declarations are free) — safe because a slot's
  // contents are read only once its own key/radius sentinel says it is
  // occupied, and occupancy is re-decided from scratch every level.
  const extra = de.beamWidth - 2;
  let aX = x;
  let aY = y;
  let aZ = z;
  let aW = w;
  const aExt = new Float64Array(ext);
  let aScale = 1;
  let aR = startR;
  let aState = SURFACE_CHAOS_WILDCARD;
  let aLive = true;
  let bX = 0;
  let bY = 0;
  let bZ = 0;
  let bW = 0;
  const bExt = new Float64Array(4);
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
  let v1W = 0;
  const v1Ext = new Float64Array(4);
  let v1Scale = 1;
  let v1State = SURFACE_CHAOS_WILDCARD;
  let v1Live = false;
  let v2X = 0;
  let v2Y = 0;
  let v2Z = 0;
  let v2W = 0;
  const v2Ext = new Float64Array(4);
  let v2Scale = 1;
  let v2State = SURFACE_CHAOS_WILDCARD;
  let v2Live = false;
  const c1Ext = new Float64Array(4);
  const c2Ext = new Float64Array(4);
  const c3Ext = new Float64Array(4);
  const c4Ext = new Float64Array(4);
  const eExt = new Float64Array(4);
  const imgExt = new Float64Array(4);
  // No `tExt` here, unlike the refined twin: this estimator's rank-3/4 spill
  // hands the fold site a radius and a certificate only — never a point, and
  // so never an extent — so the displaced tuple's extent dies with it.

  // Set when the finite band's last level ends the loop.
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
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    if (condensation) {
      if (aLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm4(de, depth, aScale, aX, aY, aZ, aW, aState),
        );
      }
      if (bLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm4(de, depth, bScale, bX, bY, bZ, bW, bState),
        );
      }
      if (v1Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm4(
            de,
            depth,
            v1Scale,
            v1X,
            v1Y,
            v1Z,
            v1W,
            v1State,
          ),
        );
      }
      if (v2Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm4(
            de,
            depth,
            v2Scale,
            v2X,
            v2Y,
            v2Z,
            v2W,
            v2State,
          ),
        );
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth4(
      de,
      depth + 1,
    );
    // The finite band's last level (surface-de-query.ts's condensationLastLevel,
    // the one rule): no certificate folds, and the descent ends here.
    const lastLevel = condensationLastLevel(de, futureCondensation);
    // The two smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate fold
    // below (their certificates are meaningless until occupied).
    let c1Key = Infinity;
    let c1X = 0;
    let c1Y = 0;
    let c1Z = 0;
    let c1W = 0;
    let c1Scale = 1;
    let c1R = 0;
    let c1Cert = 0;
    let c1State = SURFACE_CHAOS_WILDCARD;
    let c2Key = Infinity;
    let c2X = 0;
    let c2Y = 0;
    let c2Z = 0;
    let c2W = 0;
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
    let c3W = 0;
    let c3Scale = 1;
    let c3R = 0;
    let c3Cert = 0;
    let c3State = SURFACE_CHAOS_WILDCARD;
    let c4Key = Infinity;
    let c4X = 0;
    let c4Y = 0;
    let c4Z = 0;
    let c4W = 0;
    let c4Scale = 1;
    let c4R = 0;
    let c4Cert = 0;
    let c4State = SURFACE_CHAOS_WILDCARD;
    for (let c = 0; c < 4; c++) {
      let pX: number;
      let pY: number;
      let pZ: number;
      let pW: number;
      // Read-only alias of the chain's own extent buffer — every write below
      // lands in `imgExt` or the sector scratch `sweepExt` (a copy), never
      // here.
      let pExt: Float64Array;
      let pScale: number;
      let pState: number;
      if (c === 0) {
        if (!aLive) continue;
        pX = aX;
        pY = aY;
        pZ = aZ;
        pW = aW;
        pExt = aExt;
        pScale = aScale;
        pState = aState;
      } else if (c === 1) {
        if (!bLive) continue;
        pX = bX;
        pY = bY;
        pZ = bZ;
        pW = bW;
        pExt = bExt;
        pScale = bScale;
        pState = bState;
      } else if (c === 2) {
        if (!v1Live) continue;
        pX = v1X;
        pY = v1Y;
        pZ = v1Z;
        pW = v1W;
        pExt = v1Ext;
        pScale = v1Scale;
        pState = v1State;
      } else {
        if (!v2Live) continue;
        pX = v2X;
        pY = v2Y;
        pZ = v2Z;
        pW = v2W;
        pExt = v2Ext;
        pScale = v2Scale;
        pState = v2State;
      }
      // Sector sweep (3D's shape one dimension up): the chain
      // point — and, under a slab query, its half-extent, since the backward
      // step is an isometry taking segments to segments — turns one step per
      // kaleidoscope sector, and every BASE map is applied to it there, so
      // the candidates and their SECTOR-MAJOR enumeration order (k*n + i,
      // exactly chaos-game-4d's expansion slots) are the ones the expansion
      // would have produced. The ladders below therefore break ties the same
      // way, and the beam, the validity slots and the exits see an unchanged
      // stream. See the module doc's SYMMETRY section for why a single wedge
      // FOLD would not be sound here.
      let sX = pX;
      let sY = pY;
      let sZ = pZ;
      let sW = pW;
      if (segment) sweepExt.set(pExt);
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector4(stepBack, sX, sY, sZ, sW, sweep);
          sX = sweep[0];
          sY = sweep[1];
          sZ = sweep[2];
          sW = sweep[3];
          if (segment) applyLinear4(stepBack, sweepExt, sweepExt);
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
          // The map's own POST-AFFINE inverse — the un-post stage between
          // the sector sweep and the base inverse (null: untouched).
          let pX = sX;
          let pY = sY;
          let pZ = sZ;
          let pW = sW;
          if (map.postInvM !== null) {
            unpostPoint4(map, sX, sY, sZ, sW, segment ? sweepExt : null);
            pX = UNPOST4[0];
            pY = UNPOST4[1];
            pZ = UNPOST4[2];
            pW = UNPOST4[3];
          }
          const ix = im[0] * pX + im[1] * pY + im[2] * pZ + im[3] * pW + it[0];
          const iy = im[4] * pX + im[5] * pY + im[6] * pZ + im[7] * pW + it[1];
          const iz =
            im[8] * pX + im[9] * pY + im[10] * pZ + im[11] * pW + it[2];
          const iw =
            im[12] * pX + im[13] * pY + im[14] * pZ + im[15] * pW + it[3];
          if (segment) {
            if (map.postInvM !== null) {
              applyLinear4(im, UNPOST_EXT4, imgExt);
            } else {
              applyLinear4(im, sweepExt, imgExt);
            }
          }
          const mapBoundR = segment ? R : (map.stateBoundRadius ?? R);
          const mapBoundC = segment ? undefined : map.stateBoundCenter;
          const r =
            mapBoundC === undefined
              ? segmentRadius(ix, iy, iz, iw, imgExt)
              : Math.hypot(
                  ix - mapBoundC[0],
                  iy - mapBoundC[1],
                  iz - mapBoundC[2],
                  iw - mapBoundC[3],
                );
          const key = pScale * (r - mapBoundR);
          const childScale = pScale * map.sigmaMin;
          const cert = lastLevel ? Infinity : childScale * (r - mapBoundR);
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
          // Exactly one tuple leaves the top-2 ladder per candidate — the
          // displaced runner-up, or the candidate itself. It spills to the
          // rank-3/4 ladder (widths 3/4) or folds below; empty-slot
          // sentinels flow through both harmlessly (key Infinity never
          // inserts, r = 0 never folds).
          let eKey = key;
          let eX = ix;
          let eY = iy;
          let eZ = iz;
          let eW = iw;
          eExt.set(imgExt);
          let eScale = childScale;
          let eR = r;
          let eCert = cert;
          let eState = childState;
          if (key < c1Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eW = c2W;
            eExt.set(c2Ext);
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = c1Key;
            c2X = c1X;
            c2Y = c1Y;
            c2Z = c1Z;
            c2W = c1W;
            c2Ext.set(c1Ext);
            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
            c2State = c1State;
            c1Key = key;
            c1X = ix;
            c1Y = iy;
            c1Z = iz;
            c1W = iw;
            c1Ext.set(imgExt);
            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
            c1State = childState;
          } else if (key < c2Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eW = c2W;
            eExt.set(c2Ext);
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = key;
            c2X = ix;
            c2Y = iy;
            c2Z = iz;
            c2W = iw;
            c2Ext.set(imgExt);
            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
            c2State = childState;
          }
          if (extra > 0) {
            // Spill into the rank-3/4 ladder; what THAT evicts (or the
            // spilled tuple itself, when it beats neither slot) falls
            // through to the fold below, whole: the certificate reads the
            // radius and state, the stamp expansion the point. Only the
            // half-extent stays behind, a condensation query having none.
            if (eKey < c3Key) {
              const tKey = extra > 1 ? c4Key : c3Key;
              const tX = extra > 1 ? c4X : c3X;
              const tY = extra > 1 ? c4Y : c3Y;
              const tZ = extra > 1 ? c4Z : c3Z;
              const tW = extra > 1 ? c4W : c3W;
              const tScale = extra > 1 ? c4Scale : c3Scale;
              const tR = extra > 1 ? c4R : c3R;
              const tCert = extra > 1 ? c4Cert : c3Cert;
              const tState = extra > 1 ? c4State : c3State;
              if (extra > 1) {
                c4Key = c3Key;
                c4X = c3X;
                c4Y = c3Y;
                c4Z = c3Z;
                c4W = c3W;
                c4Ext.set(c3Ext);
                c4Scale = c3Scale;
                c4R = c3R;
                c4Cert = c3Cert;
                c4State = c3State;
              }
              c3Key = eKey;
              c3X = eX;
              c3Y = eY;
              c3Z = eZ;
              c3W = eW;
              c3Ext.set(eExt);
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
              c3State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eW = tW;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            } else if (extra > 1 && eKey < c4Key) {
              const tKey = c4Key;
              const tX = c4X;
              const tY = c4Y;
              const tZ = c4Z;
              const tW = c4W;
              const tScale = c4Scale;
              const tR = c4R;
              const tCert = c4Cert;
              const tState = c4State;
              c4Key = eKey;
              c4X = eX;
              c4Y = eY;
              c4Z = eZ;
              c4W = eW;
              c4Ext.set(eExt);
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
              c4State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eW = tW;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            }
          }
          // The tuple leaving the beam frontier: escaped candidates fold
          // their plain certificate; an in-sphere tuple carries no positive
          // certificate — on widths 3/4 it can only get here past FOUR
          // smaller keys, the (shrunken) residual drop the slots exist for.
          if (eR > stateBallRadius(eState, R) && eCert < best) best = eCert;
          else if (
            eKey < Infinity &&
            futureCondensation &&
            eR <= stateBallRadius(eState, R) &&
            depth + 1 < firstCondensationDepth
          ) {
            if (depth + 2 === firstCondensationDepth) {
              best = expandPreBandStamps4(
                de,
                depth,
                eX,
                eY,
                eZ,
                eW,
                eScale,
                eState,
                null,
                best,
              );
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
    // exactly the classic sibling certificate. Ranks 3/4 (widths 3/4)
    // continue as validity chains ONLY while in-sphere; escaped they fold
    // the same certificate they would have folded without the slots.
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
        aW = c1W;
        aExt.set(c1Ext);
        aScale = c1Scale;
        aR = c1R;
        aState = c1State;
        aLive = true;
      }
    }
    if (c2Key < Infinity) {
      if (
        !wide ||
        c2R >
          (childBound
            ? escapeRadius
            : ESCAPE_FACTOR * stateBallRadius(c2State, R))
      ) {
        if (c2R > stateBallRadius(c2State, R) && c2Cert < best) best = c2Cert;
        else if (
          !wide &&
          futureCondensation &&
          c2R <= stateBallRadius(c2State, R) &&
          depth + 1 < firstCondensationDepth
        ) {
          if (depth + 2 === firstCondensationDepth) {
            best = expandPreBandStamps4(
              de,
              depth,
              c2X,
              c2Y,
              c2Z,
              c2W,
              c2Scale,
              c2State,
              null,
              best,
            );
          } else {
            const subtree = c2Scale * (c2R - stateBallRadius(c2State, R));
            if (subtree < best) best = subtree;
          }
        }
      } else {
        bX = c2X;
        bY = c2Y;
        bZ = c2Z;
        bW = c2W;
        bExt.set(c2Ext);
        bScale = c2Scale;
        bR = c2R;
        bState = c2State;
        bLive = true;
      }
    }
    if (extra > 0 && c3Key < Infinity) {
      if (c3R > stateBallRadius(c3State, R)) {
        if (c3Cert < best) best = c3Cert;
      } else {
        v1X = c3X;
        v1Y = c3Y;
        v1Z = c3Z;
        v1W = c3W;
        v1Ext.set(c3Ext);
        v1Scale = c3Scale;
        v1State = c3State;
        v1Live = true;
      }
    }
    if (extra > 1 && c4Key < Infinity) {
      if (c4R > stateBallRadius(c4State, R)) {
        if (c4Cert < best) best = c4Cert;
      } else {
        v2X = c4X;
        v2Y = c4Y;
        v2Z = c4Z;
        v2W = c4W;
        v2Ext.set(c4Ext);
        v2Scale = c4Scale;
        v2State = c4State;
        v2Live = true;
      }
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
        scheduledCondensationTerm4(
          de,
          maxDepth,
          aScale,
          aX,
          aY,
          aZ,
          aW,
          aState,
        ),
      );
    }
    if (bLive) {
      best = Math.min(
        best,
        scheduledCondensationTerm4(
          de,
          maxDepth,
          bScale,
          bX,
          bY,
          bZ,
          bW,
          bState,
        ),
      );
    }
    if (v1Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm4(
          de,
          maxDepth,
          v1Scale,
          v1X,
          v1Y,
          v1Z,
          v1W,
          v1State,
        ),
      );
    }
    if (v2Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm4(
          de,
          maxDepth,
          v2Scale,
          v2X,
          v2Y,
          v2Z,
          v2W,
          v2State,
        ),
      );
    }
  }
  const terminalRadius = (state: number): number =>
    de.schedule
      ? de.schedule.bounds[Math.min(maxDepth, de.schedule.depth)].radius
      : stateBallRadius(state, R);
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
  let d = best;
  if (sphereBound > d) d = sphereBound;
  return d * finalScale;
}
