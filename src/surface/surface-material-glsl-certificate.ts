/**
 * The certificates a frozen escaped candidate folds in the 3D descents:
 * the refined certificate and the condensation stamps past an evicted one.
 */

export const SURFACE_CERTIFICATE_GLSL = /* glsl */ `\
  /** One extra Hutchinson level on a frozen escaped candidate's own
   * inverse image (the oracle's refinedCert): the certificate becomes
   * childScale * max(r - R, min_j sigmaMin_j * (|invMap_j(img)| - R)) —
   * never below the plain childScale * (r - R). The 4D surface spike
   * measured this exact refinement eliminating every march ghost; the
   * port brings it down from the 4D tracer, closing the balloon membranes
   * the plain certificates painted across attractor voids. "Every map"
   * means every (sector, base map) pair, which the sweep spells out where
   * the expanded
   * slot list used to. */
  // The per-step cone-footprint depth cap is deliberately CPU-ONLY
  // (estimateDistance*'s optional footprint parameter). Every GLSL
  // encoding tried — a mutable global as the descent loop bound, and the
  // same global as an in-loop break under a uniform bound — regressed
  // this variant's already-critical Mesa/Iris fold LINK past the browser
  // watchdog (context lost at entry with the VALIDATE_STATUS-false reset
  // debris; bisected on the real driver). A depth-cap PARAMETER threaded
  // through the overloads (an SSA value, not a global) is the credible
  // future encoding.

#if SURFACE_FOLDS
  // The fold variant defines NO refinedCert at all: its descent folds
  // PLAIN certificates (the oracle's descendFold refine=false path). Two
  // reasons, both measured. Correctness: on fold systems the region
  // floors, not refinement, carry the ghost-killing — deep-void false
  // hits are 0 for both estimators, and refinement adds only a
  // width-bound tail the surface-beam harness discloses rather than gates
  // (refined-on-folds is harness-only; the gates pin the base row this
  // variant marches). Compile survival: refinement's inner (sector x map
  // x branch) sweep inlines into the frontier's innermost loop, and
  // Mesa's compiler already dies on this variant without it (Iris Xe:
  // linkProgram stall, empty info log, context lost). The affine variant
  // below keeps the refined discipline unchanged.
#else
  // The head is UNCONDITIONAL because the body and the descent's refined
  // fold sites are: gating the head on the condensation/schedule/chaos
  // arms (2026-09-26, unifying refinedCert's signature) left the
  // plain-affine build a bare body and dangling brace under the driver's
  // SURFACE_FOLDS=0, and every affine GLSL session bounced at entry —
  // the plain build's own head must always reach the driver.
  float refinedCert(
    vec3 img,
    float r,
    float childScale,
    int depth,
    int currentState
  ) {
#if SURFACE_CONDENSATION
#if SURFACE_CHAOS
    float inner = condensationTerm(img, 1.0, depth, currentState).x;
#else
    float inner = condensationTerm(img, 1.0, depth).x;
#endif
#else
    float inner = 1e30;
#endif
#if SURFACE_SCHEDULE
    vec4 currentBound = surfaceLevelBound(depth);
    vec4 childBound = surfaceLevelBound(depth + 1);
    int mapBegin = surfaceLevelMapBegin(depth);
    int mapEnd = surfaceLevelMapEnd(depth);
    int symOrder = surfaceLevelSymOrder(depth);
#endif
    vec3 sImg = img;
#if SURFACE_SCHEDULE
    for (int k = 0; k < symOrder; k++) {
#else
    for (int k = 0; k < uSymOrder; k++) {
#endif
      if (k > 0) {
        sImg = stepSector(sImg);
      }
#if SURFACE_SCHEDULE
      for (int j = mapBegin; j < mapEnd; j++) {
#else
      for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides(j, depth)) continue;
#endif
#endif
#if SURFACE_CHAOS
        int nextState = surfaceChaosChildState(depth, j);
        if (!surfaceChaosAllows(currentState, nextState)) continue;
#endif
#if SURFACE_POST
        vec3 jImg = uInvM[j] * applyMapPost(j, sImg) + uInvT[j];
#else
        vec3 jImg = uInvM[j] * sImg + uInvT[j];
#endif
#if SURFACE_SCHEDULE
        inner = min(
          inner,
          uSigmaMin[j] * (length(jImg - childBound.xyz) - childBound.w)
        );
#else
        inner = min(
          inner,
          uSigmaMin[j] *
            (length(jImg - stateBoundCenter(j)) - stateBoundRadius(j))
        );
#endif
      }
    }
#if SURFACE_SCHEDULE
    return childScale * max(r - currentBound.w, inner);
#else
    return childScale * max(r - stateBoundRadius(currentState), inner);
#endif
  }
#endif
#if SURFACE_CONDENSATION
  /** The oracle's expandPreBandStamps: one Hutchinson level past an
   * evicted in-ball candidate whose level is still below the band (the
   * caller's own !condensationBandOpenAtNextDepth(depth) gate). When the
   * band opens exactly one level further down, each (sector, map)
   * grandchild folds its escape certificate when it leaves its ball,
   * refined as the walk's own are, under the same last-level gate one
   * level deeper. Otherwise, and always on the band's last level, it
   * folds the C0 term at the band's first enabled level, the same term the beam's own children fold at
   * generation. A stamp at the query through an in-ball chain folds
   * negative; the subtree's deeper levels fall to the accepted
   * residual-drop class, exactly as they already do behind evictions at
   * band-open levels. When the band opens deeper still, the piece folds
   * its bare ball terminal here. The child arithmetic mirrors the descent
   * loop's own (sector sweep, post inverse, then base inverse), so the two
   * cannot drift.
   *
   * A fold program's grandchildren are its maps' fold BRANCHES, decoded
   * here from the branch index alone and measured against the level ball,
   * with the frontier's floor-vs-best prune and floor-raised certificate,
   * plain as every fold certificate here is (expandPreBandStampsFold). */
  void condensationExpandStamps(
    vec3 eQ,
    float eScale,
    float eR,
    int eState,
#if SURFACE_FOLDS
    float eFloor,
#endif
    int depth,
    inout float best
  ) {
    // The evicted piece's own level; its grandchildren sit one below.
    depth++;
    if (!condensationBandOpenAtNextDepth(depth)) {
#if SURFACE_SCHEDULE
      eR -= surfaceLevelBound(depth).w;
#else
#if SURFACE_FOLDS
      eR -= uBoundingRadius;
#else
      eR -= stateBoundRadius(eState);
#endif
#endif
      best = min(best, eScale * eR);
      return;
    }
#if SURFACE_SCHEDULE
    int begin = surfaceLevelMapBegin(depth);
    int end = surfaceLevelMapEnd(depth);
    int sectors = surfaceLevelSymOrder(depth);
#else
    int begin = 0;
    int end = uMapCount;
    int sectors = uSymOrder;
#endif
    // The grandchildren's certificate carries the same last-level gate the
    // walk's own certificates do, one level deeper than the loop's.
    bool gLast =
      uMapCount > 0 && !condensationFutureAfterChild(depth + 1, uMapCount);
    vec3 sQ = eQ;
    for (int k = 0; k < sectors; k++) {
      if (k > 0) sQ = stepSector(sQ);
      for (int j = begin; j < end; j++) {
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides(j, depth)) continue;
#endif
#endif
        int childState = -1;
#if SURFACE_CHAOS
        childState = surfaceChaosChildState(depth, j);
        if (!surfaceChaosAllows(eState, childState)) continue;
#endif
#if SURFACE_SCHEDULE
        vec4 ball = surfaceLevelBound(depth + 1);
#else
#if SURFACE_FOLDS
        vec4 ball = vec4(uBoundCenter, uBoundingRadius);
#else
        vec4 ball =
          vec4(stateBoundCenter(childState), stateBoundRadius(childState));
#endif
#endif
#if SURFACE_POST
        vec3 pre = applyMapPost(j, sQ);
#else
        vec3 pre = sQ;
#endif
        float sigma = uSigmaMin[j];
#if SURFACE_FOLDS
        float floorCert = 0.0;
        vec4 fp = uFoldParams[j];
        int kind = int(fp.x);
        int branchCount =
          kind == 0 ? 1 : kind == 1 ? 27 : kind == 2 ? 3 : 81;
        float regionScale = eScale * fp.z / sigma * uFoldRadii[j].w;
        FoldRadii fr = foldRadiiOf(uFoldRadii[j].xyz);
        vec3 u = pre * fp.y;
        float ru = length(u);
        // Distances to the two sphere regions; negative means inside, and
        // eFloor >= 0 absorbs that below.
        float outerRd = fr.fixedR - ru;
        float innerRd = ru - fr.outputR;
        for (int b = 0; b < branchCount; b++) {
          float branchRd = 0.0;
          if (kind != 0) {
            pre = u;
            sigma = 1.0;
            if (kind != 1) {
              int s = kind == 2 ? b : b / 27;
              if (s == 0) {
                branchRd = outerRd;
              } else if (s == 1) {
                pre *= fr.innerScale;
                sigma = fr.innerSigma;
                branchRd = innerRd;
              } else {
                if (ru < fr.midMinR) {
                  if (!gLast) best = min(best, max(regionScale * outerRd, eFloor));
                  if (kind == 3) b += 26;
                  continue;
                }
                pre *= fr.fixedR2 / (ru * ru);
                sigma = ru * fr.invFixedR;
                branchRd = max(outerRd, innerRd);
              }
            }
            if (kind != 2) {
              // Per axis: 0 the identity, +1 the upper wall, -1 the lower.
              vec3 side = vec3((ivec3(b, b / 3, b / 9) + 1) % 3 - 1);
              vec3 id = 1.0 - abs(side);
              branchRd = max(branchRd, sigma * length(
                max(mix(side * pre, abs(pre), id) - fr.wall, 0.0)
              ));
              pre = mix(side * fr.wall2 - pre, pre, id);
            }
            sigma *= fp.z;
          }
          floorCert = max(eFloor, regionScale * branchRd);
          if (floorCert > 0.0 && floorCert >= best) continue;
#endif
          vec3 img = uInvM[j] * pre + uInvT[j];
          float r = length(img - ball.xyz);
          if (!gLast && r > ball.w) {
            float cert = eScale * sigma * (r - ball.w);
#if SURFACE_FOLDS
            best = min(best, max(cert, floorCert));
#else
            if (cert < best) best = min(
              best,
              refinedCert(img, r, eScale * sigma, depth + 1, childState)
            );
#endif
          } else {
            condensationFold(img, eScale * sigma, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
          }
#if SURFACE_FOLDS
        }
#endif
      }
    }
  }
#endif`;
