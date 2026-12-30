/**
 * The certificates a frozen escaped candidate folds in the 4D descents:
 * the refined certificate and the condensation stamps past an evicted one.
 */

export const SURFACE4_CERTIFICATE_GLSL = /* glsl */ `\
  /** One extra Hutchinson level on a frozen escaped candidate's own
   * inverse image (the oracle's refinedCert): the certificate becomes
   * childScale * max(r - R, min sigmaMin_j * (|invMap_j(img)| - R)) —
   * never below the base childScale * (r - R), with the min over every
   * (sector, base map) pair, which the sweep spells out exactly as the
   * oracle's refinedCert does — skipping the rotated pieces would skip
   * candidates the descent itself sweeps. The 4D surface spike measured
   * this exact refinement eliminating every march ghost.
   *
   * imgExt is the candidate's segment half-extent, rotated one backward
   * step per sector alongside the point and carried through each inner map
   * by its LINEAR part alone, turning that |invMap_j(img)| into a segment
   * radius; zero — the point query — leaves every term above unchanged.
   * The segment flag is recomputed from uSliceHalfW here rather than
   * passed, because a free function sees no caller scope; it is the same
   * dynamically-uniform test the descent bodies hoist, so both
   * branches cost nothing across a draw. */
  // Head UNCONDITIONAL: the body and every descent call site are (2026-09-26
  // regression; the 3D twin's refinedCert comment carries the record).
  float refinedCert4(
    vec4 img,
    vec4 imgExt,
    float r,
    float childScale,
    int depth,
    int currentState
  ) {
    bool segment = uSliceHalfW > 0.0;
#if SURFACE_CONDENSATION
#if SURFACE_CHAOS
    float inner = condensationTerm4(img, 1.0, depth, currentState).x;
#else
    float inner = condensationTerm4(img, 1.0, depth).x;
#endif
#else
    float inner = 1e30;
#endif
#if SURFACE_SCHEDULE
    vec2 currentBound = surface4LevelBound(depth);
    vec2 childBound = surface4LevelBound(depth + 1);
    int mapBegin = surface4LevelMapBegin(depth);
    int mapEnd = surface4LevelMapEnd(depth);
    int symOrder = surface4LevelSymOrder(depth);
#endif
    vec4 sImg = img;
    vec4 sExt = imgExt;
#if SURFACE_SCHEDULE
    for (int k = 0; k < symOrder; k++) {
#else
    for (int k = 0; k < uSymOrder; k++) {
#endif
      if (k > 0) {
        sImg = stepSector4(sImg);
        if (segment) {
          sExt = uSymStepBack * sExt;
        }
      }
#if SURFACE_SCHEDULE
      for (int j = mapBegin; j < mapEnd; j++) {
#else
      for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides4(j, depth)) continue;
#endif
#endif
#if SURFACE_CHAOS
        int childState = surfaceChaosChildState4(depth, j);
        if (!surfaceChaosAllows4(currentState, childState)) continue;
#endif
        vec4 jImg =
          uInvM[j] * (uInvPostM[j] * sImg + uInvPostT[j]) + uInvT[j];
        vec4 jExt = segment ? uInvM[j] * uInvPostM[j] * sExt : vec4(0.0);
        float rj = segmentRadius(jImg - stateBoundCenter4(j), jExt);
#if SURFACE_SCHEDULE
        inner = min(inner, uMapColorSigma[j].w * (rj - childBound.x));
#else
        inner = min(
          inner,
          uMapColorSigma[j].w * (rj - stateBoundRadius4(j))
        );
#endif
      }
    }
#if SURFACE_SCHEDULE
    return childScale * max(r - currentBound.x, inner);
#else
    return childScale * max(r - stateBoundRadius4(currentState), inner);
#endif
  }
#if SURFACE_CONDENSATION
  /** The oracle's expandPreBandStamps4: one Hutchinson level past an
   * evicted in-ball candidate whose level is still below the band, when
   * the band opens exactly at the level below it (the caller tests
   * condensationBandOpenAtNextDepth4(depth + 1) beside its own
   * !condensationBandOpenAtNextDepth4(depth) gate). Each (sector, map)
   * grandchild folds its escape certificate when it leaves its ball,
   * refined as the walk's own are, under the same last-level gate one
   * level deeper. Otherwise, and always on the band's last level, it
   * folds the C0 term at the band's first enabled level, the same term the beam's own children fold at
   * generation. A condensation system never carries a slab query (the
   * build refuses one), so this helper is a point query by construction.
   * Deeper pre-band levels keep the bare ball terminal (the caller's else
   * branch). The child arithmetic mirrors the descent loop's own (sector
   * sweep, un-post, base inverse), so the two cannot drift. */
  void condensationExpandStamps4(
    vec4 eQ,
    float eScale,
    int eState,
    int depth,
    inout float best
  ) {
    int childDepth = depth + 2;
#if SURFACE_SCHEDULE
    int begin = surface4LevelMapBegin(depth + 1);
    int end = surface4LevelMapEnd(depth + 1);
    int sectors = surface4LevelSymOrder(depth + 1);
    vec2 gbound = surface4LevelBound(childDepth);
#else
    int begin = 0;
    int end = uMapCount;
    int sectors = uSymOrder;
#endif
    bool gLast =
      uMapCount > 0 && !condensationFutureAfterChild4(depth + 2, uMapCount);
    vec4 sQ = eQ;
    for (int k = 0; k < sectors; k++) {
      if (k > 0) {
        sQ = stepSector4(sQ);
      }
      for (int j = begin; j < end; j++) {
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides4(j, depth + 1)) continue;
#endif
#endif
        int childState = -1;
#if SURFACE_CHAOS
        childState = surfaceChaosChildState4(depth + 1, j);
        if (!surfaceChaosAllows4(eState, childState)) {
          continue;
        }
#endif
        vec4 img = uInvM[j] * (uInvPostM[j] * sQ + uInvPostT[j]) + uInvT[j];
#if SURFACE_SCHEDULE
        float r = length(img - stateBoundCenter4(childState));
        float ballR = gbound.x;
#else
        float r = length(img - stateBoundCenter4(childState));
        float ballR = stateBoundRadius4(childState);
#endif
        float childScale = eScale * uMapColorSigma[j].w;
        if (!gLast && r > ballR) {
          if (childScale * (r - ballR) < best) best = min(
            best,
            refinedCert4(img, vec4(0.0), r, childScale, childDepth, childState)
          );
        } else {
          condensationFold4(img, childScale, childDepth
#if SURFACE_CHAOS
            , childState
#endif
            , best);
        }
      }
    }
  }
#endif`;
