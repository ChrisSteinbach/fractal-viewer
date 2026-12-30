/**
 * The 3D affine descent's value body: the refined width-4 beam that marches
 * everything without folds.
 */

export const SURFACE_AFFINE_VALUE_GLSL = /* glsl */ `\
  float surfaceDE(vec3 p, float cutoff) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The value below which this descent may stop (the oracle's
    // bailBelow). -1e30 disables the test: a cutoff of 0.0, and a depth-0
    // sphere floor that already holds the answer at or above the cutoff no
    // matter how far best falls, since the floor is what the return clamps
    // to. (That sphere floor case now has its own unconditional exit — the
    // sphere-floor pin below — that fires the moment best reaches it,
    // cutoff or not.)
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // Chain slot A starts at the (lensed) query; slot B idles until beam
    // selection fills it. Each chain carries the contraction accumulated
    // INCLUDING its own map and the radius it was selected at.
    vec3 aQ = q;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec3 bQ = vec3(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec3 v1Q = vec3(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec3 v2Q = vec3(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFold(aQ, aScale, depth
#if SURFACE_CHAOS
        , aState
#endif
        , best);
      if (bLive) condensationFold(bQ, bScale, depth
#if SURFACE_CHAOS
        , bState
#endif
        , best);
      if (v1Live) condensationFold(v1Q, v1Scale, depth
#if SURFACE_CHAOS
        , v1State
#endif
        , best);
      if (v2Live) condensationFold(v2Q, v2Scale, depth
#if SURFACE_CHAOS
        , v2State
#endif
        , best);
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      // The four smallest-key candidates this level, key-ascending. The
      // sentinel r = 0 keeps empty slots out of every escaped-candidate
      // fold below.
      float c1Key = 1e30;
      vec3 c1Q = vec3(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1State = -1;
      float c2Key = 1e30;
      vec3 c2Q = vec3(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec3 c3Q = vec3(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec3 c4Q = vec3(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec3 pQ = vec3(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep: the chain point turns one step per kaleidoscope
        // sector and every BASE map is applied to it there, so the
        // candidates — and their SECTOR-MAJOR enumeration order, the
        // order the expanded slot list was built in — are exactly the
        // ones the expansion produced. The ladders below therefore break
        // ties the same way, and the beam, the validity slots and the
        // cutoff exits see an unchanged stream. See the oracle module's
        // symmetry section for why a single wedge FOLD would not be sound
        // here.
        vec3 sQ = pQ;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector(sQ);
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState(depth, j);
            if (!surfaceChaosAllows(pState, childState)) continue;
#endif
#if SURFACE_POST
            vec3 img = uInvM[j] * applyMapPost(j, sQ) + uInvT[j];
#else
            vec3 img = uInvM[j] * sQ + uInvT[j];
#endif
#if SURFACE_SCHEDULE
            float r = length(img - childBound.xyz);
            float key = pScale * (r - childBound.w);
#else
            float r = length(img - stateBoundCenter(childState));
            float key = pScale * (r - stateBoundRadius(childState));
#endif
            float childScale = pScale * uSigmaMin[j];
#if SURFACE_CONDENSATION
            condensationFold(img, childScale, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.w);
#else
            float cert = childScale * (r - stateBoundRadius(childState));
#endif
#if SURFACE_CONDENSATION
            if (lastLevel) cert = 1e30;
#endif
            // Exactly one tuple leaves the top-2 ladder per candidate — the
            // displaced runner-up, or the candidate itself. It spills into
            // the rank-3/4 ladder or folds below; empty-slot sentinels flow
            // through both harmlessly (key 1e30 never inserts, r = 0 never
            // folds).
            float eKey = key;
            vec3 eQ = img;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState is UNCONDITIONAL: the plain build's state-bound sites
            // read it through the chaos-guarded helpers, which fall back to
            // the union ball whenever the index is not a real state
            // (2026-09-26 regression, layer two — an undeclared eState in
            // every non-chaos build).
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Scale = childScale;
              c2R = r;
              c2Cert = cert;
#if SURFACE_CHAOS
              c2State = childState;
#endif
            }
            // Spill into the rank-3/4 ladder (unconditional at width 4);
            // what THAT evicts (or the spilled tuple itself, when it beats
            // neither slot) falls through to the fold below.
            if (eKey < c3Key) {
#if SURFACE_CONDENSATION
              // Keep the sentinel/occupancy key paired with the evicted
              // tuple: future condensation distinguishes an actual in-ball
              // eviction from the empty r=0 slot through this lane.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, scale, radius, certificate) survive; width 4
              // is hardcoded here, so there is no tKey.
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
#if SURFACE_CHAOS
              c3State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            } else if (eKey < c4Key) {
#if SURFACE_CONDENSATION
              float tKey = c4Key;
#endif
              vec3 tQ = c4Q;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
#if SURFACE_CHAOS
              c4State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling balloon) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.w && eCert < best) {
#else
            if (eR > stateBoundRadius(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert(eQ, eR, eScale, depth + 1, eState)
              );
              // Cutoff exit plus the sphere-floor pin: the folded
              // certificate is FINALIZED (already refined), and best only
              // falls from here. Once best is at or below sphereBound the
              // return is already pinned at sphereBound * uFinalSigmaMin
              // no matter how much further best still falls, so that case
              // exits unconditionally; short of it, the settled verdict
              // against the caller's cutoff means the rest of the descent
              // cannot lift it back either.
              if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.w &&
                       !condensationBandOpenAtNextDepth(depth)) {
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius(eState) &&
                       !condensationBandOpenAtNextDepth(depth)) {
#endif
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              condensationExpandStamps(eQ, eScale, eR, eState, depth, best);
              if (best <= sphereBound ||
                  best * uFinalSigmaMin < bailBelow
              ) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
#endif
            }
          }
        }
      }
      // Promote: the best candidate continues as chain A, the runner-up
      // as chain B; past the escape radius a candidate folds its terminal
      // and dies instead (deeper refinement cannot improve the min).
      // Ranks 3/4 continue as validity chains ONLY while in-sphere;
      // escaped, they fold the same refined certificate they would have
      // folded without the slots.
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childEscape) {
#else
        if (c1R > 2.0 * stateBoundRadius(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aScale = c1Scale;
          aR = c1R;
#if SURFACE_CHAOS
          aState = c1State;
#endif
          aLive = true;
        }
      }
      if (c2Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c2R > childEscape) {
#else
        if (c2R > 2.0 * stateBoundRadius(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bScale = c2Scale;
          bR = c2R;
#if SURFACE_CHAOS
          bState = c2State;
#endif
          bLive = true;
        }
      }
      if (c3Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c3R > childBound.w) {
#else
        if (c3R > stateBoundRadius(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert(c3Q, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.w) {
#else
        if (c4R > stateBoundRadius(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert(c4Q, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
      // Cutoff exit plus the sphere-floor pin, covering the four promote
      // folds above in one test: each either wrote a settled certificate
      // into best (refined at the two validity-slot sites, the
      // deliberately plain escape-radius bound at the other two) or
      // continued a chain, and best only falls from here. Once best is at
      // or below sphereBound the eventual return is already pinned at
      // sphereBound * uFinalSigmaMin, so that case exits unconditionally.
      // Deliberately NOT a break: the terminal bounds past the loop are
      // folds the FULL descent only makes at the depth cap, and folding
      // one here could drop best below a value that descent never
      // reaches.
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
    // Terminal bound of chains alive at the depth cap (the KIFS last-value
    // formula): non-positive when the chain tracked the attractor all the
    // way down.
#if SURFACE_CONDENSATION
    if (aLive) condensationFold(aQ, aScale, uMaxDepth
#if SURFACE_CHAOS
      , aState
#endif
      , best);
    if (bLive) condensationFold(bQ, bScale, uMaxDepth
#if SURFACE_CHAOS
      , bState
#endif
      , best);
    if (v1Live) condensationFold(v1Q, v1Scale, uMaxDepth
#if SURFACE_CHAOS
      , v1State
#endif
      , best);
    if (v2Live) condensationFold(v2Q, v2Scale, uMaxDepth
#if SURFACE_CHAOS
      , v2State
#endif
      , best);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.w));
#else
      best = min(best, aScale * (aR - stateBoundRadius(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec4 terminalBound = surfaceLevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.w));
#else
      best = min(best, bScale * (bR - stateBoundRadius(bState)));
#endif
    }
    // Validity chains fold NO cap terminal — deliberately asymmetric with
    // A/B. In-sphere means inside the bounding SPHERE, not near the
    // attractor, so a validity chain's cap terminal is a vacuous negative
    // bound that can only ever pull the estimate toward a fabricated hit
    // (the membrane direction the validity-slot record calls the visually
    // harmful one), never fix a real one — the piece it tracks sits within
    // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
    // cap is not clamped. Measured (the beam harness, all systems, both
    // estimators, widths 3/4): folding them changes NOTHING — whenever a
    // validity chain survives to the cap, chain A holds an equal-or-deeper
    // branch whose terminal already dominates — so the fold is omitted on
    // principle, not cost. (The disclosed repro3 void-false-hit uptick, 0
    // -> 2/435 refined at width 4, comes from A's OWN terminal on wanderer
    // branches the validity slots keep alive in-sphere to the depth cap —
    // and in-sphere is not near-attractor, so the KIFS last-value bound is
    // vacuous for them at ANY cap size: re-measured unchanged after the
    // descent-depth ceiling rose from 48 to 128.)
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }`;
