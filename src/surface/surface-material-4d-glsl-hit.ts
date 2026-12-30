/**
 * The 4D hit-shading overload: the same beam as the value body, also
 * returning what the shading colours by.
 */

export const SURFACE4_HIT_GLSL = /* glsl */ `\
  /**
   * Hit-shading variant: the SAME refined beam descent as the plain
   * overload — keep the two bodies in lockstep, both mirror
   * estimateDistance4Refined — plus tracer-side extras that are NOT part
   * of the CPU oracle's distance contract (surface-de-4d.ts mirrors
   * distance only). firstChoice is the depth-0 winning candidate's map,
   * keying by-transform color (identical to the old greedy pick: level 0
   * has one chain at scale 1, so the selection key ranks by radius alone).
   * trap is a flame-style structural blend of the winning candidates'
   * palette coordinates, accumulated TOP-DOWN with geometrically decaying
   * weight (level d weighs uColorSpeed^d, normalized at the end; 0.5 is
   * the classic decay): the depth-0 choice — which top-level copy of the
   * attractor the hit sits in — dominates the final coordinate, matching
   * flam3's convention where the LAST-applied transform dominates a
   * plotted point's color (descent order is application order reversed, so
   * descent level 0 is the most significant digit; the previous
   * deepest-first recurrence rendered as per-pixel palette noise). rings
   * is the classic geometric orbit trap: the winning chain's closest
   * radial approach |image|/R across the descent, min-tracked exactly
   * where the trap blend samples — radial shells in raw attractor space
   * that follow the fractal's own structure. sheets is rings' plane-trap
   * sibling: the winning chain's closest approach |image.y|/R to the
   * attractor frame's y = 0 plane, min-tracked the same way — nested
   * laminar bands cutting across the structure. (An escape-depth extra was
   * tried in this slot first and swapped out pre-release: on
   * uniform-contraction systems the escape level is pinned by the hit
   * epsilon, not local structure, and it rendered one flat hue.) sStar is
   * the slab hit's own place along the query segment: the level winner's
   * closest-approach parameter, overwritten per level so the DEEPEST
   * resolved level — the contracted neighborhood the accepted hit actually
   * sits in — reports; inverse maps preserve the segment parameterization
   * (see segmentS), so it reads directly on the original |w - uW0| <=
   * uSliceHalfW span, and main()'s radius color lifts through w0 + sStar *
   * uSliceHalfW. Always 0 at uSliceHalfW = 0. It follows the per-level
   * best candidate and stops when every chain has escaped. Called ONCE per
   * hit; the march itself uses the plain overload.
   *
   * The slab query rides here identically — same extent prologue, same
   * vec4 per chain, candidate and eviction slot, same segmentRadius at
   * every ball certificate — because lockstep with the plain overload IS
   * the contract; only the extras above are extra. Of those, rings
   * inherits the segment radius (it reads c1R, which is one), while sheets
   * keeps reading the chain centre's y: shading, not distance. The sector
   * sweep rides the same way, and c1Map stays the BASE map index j
   * whichever sector the winning candidate came from — every kaleidoscope
   * copy of a map colors as that map, exactly chaos-game-4d's
   * transformIndices discipline.
   */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets,
    out float sStar
  ) {
    vec4 q = uInvRotor * vec4(p, uW0);
    // The slab query's half-extent, exactly as the plain overload's
    // prologue derives it — see that body's doc comment.
    bool segment = uSliceHalfW > 0.0;
    vec4 ext = segment ? uInvRotor[3] * uSliceHalfW : vec4(0.0);
    q = uFinalInvM * q + uFinalInvT;
    // The lens carries the extent by its LINEAR part alone — uFinalInvT
    // slides the segment's centre and leaves its extent untouched.
    if (segment) {
      ext = uFinalInvM * ext;
    }
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleCenter4 = q;
    patternScheduleExtent4 = ext;
#endif
#endif
    float startR = segmentRadius(q, ext);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    vec4 aQ = q;
    vec4 aExt = ext;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec4 bQ = vec4(0.0);
    vec4 bExt = vec4(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec4 v1Q = vec4(0.0);
    vec4 v1Ext = vec4(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec4 v2Q = vec4(0.0);
    vec4 v2Ext = vec4(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
    firstChoice = 0;
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
    sStar = 0.0;
    float trapAcc = 0.0;
    float trapNorm = 0.0;
    float trapW = 1.0;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
    float rootD = 1e30;
    int rootS = 0;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec2 childBound = surface4LevelBound(depth + 1);
      int mapBegin = surface4LevelMapBegin(depth);
      int mapEnd = surface4LevelMapEnd(depth);
      int symOrder = surface4LevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFoldHit4(aQ, aScale, depth,
#if SURFACE_CHAOS
        aState,
#endif
        best, rootD, rootS);
      if (bLive) condensationFoldHit4(bQ, bScale, depth,
#if SURFACE_CHAOS
        bState,
#endif
        best, rootD, rootS);
      if (v1Live) condensationFoldHit4(v1Q, v1Scale, depth,
#if SURFACE_CHAOS
        v1State,
#endif
        best, rootD, rootS);
      if (v2Live) condensationFoldHit4(v2Q, v2Scale, depth,
#if SURFACE_CHAOS
        v2State,
#endif
        best, rootD, rootS);
      bool futureCondensation = condensationFutureAfterChild4(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      float c1Key = 1e30;
      vec4 c1Q = vec4(0.0);
      vec4 c1Ext = vec4(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1Map = 0;
      int c1State = -1;
      float c2Key = 1e30;
      vec4 c2Q = vec4(0.0);
      vec4 c2Ext = vec4(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec4 c3Q = vec4(0.0);
      vec4 c3Ext = vec4(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec4 c4Q = vec4(0.0);
      vec4 c4Ext = vec4(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec4 pQ = vec4(0.0);
        vec4 pExt = vec4(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pExt = aExt;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pExt = bExt;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pExt = v1Ext;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pExt = v2Ext;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep, the 3D tracer's shape one dimension up: the chain
        // point — and, under a slab query, its half-extent, since the
        // backward step is an isometry taking segments to segments — turns
        // one step per kaleidoscope sector, and every BASE map is applied
        // to it there, so the candidates and their SECTOR-MAJOR
        // enumeration order (k*n + i, exactly chaos-game-4d's expansion
        // slots) are the ones the expansion would have produced. The
        // ladders below therefore break ties the same way, and the beam,
        // the validity slots and the exits see an unchanged stream. See
        // the oracle module's SYMMETRY section for why a single wedge FOLD
        // would not be sound here.
        vec4 sQ = pQ;
        vec4 sExt = pExt;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector4(sQ);
            if (segment) {
              sExt = uSymStepBack * sExt;
            }
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides4(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState4(depth, j);
            if (!surfaceChaosAllows4(pState, childState)) continue;
#endif
            // Un-post stage, then the base inverse.
            vec4 img =
              uInvM[j] * (uInvPostM[j] * sQ + uInvPostT[j]) + uInvT[j];
            vec4 imgExt =
              segment ? uInvM[j] * uInvPostM[j] * sExt : vec4(0.0);
            float r = segmentRadius(img - stateBoundCenter4(childState), imgExt);
#if SURFACE_SCHEDULE
            float key = pScale * (r - childBound.x);
#else
            float key = pScale * (r - stateBoundRadius4(childState));
#endif
            float childScale = pScale * uMapColorSigma[j].w;
#if SURFACE_CONDENSATION
            condensationFoldHit4(
              img,
              childScale,
              depth + 1,
#if SURFACE_CHAOS
              childState,
#endif
              best,
              rootD, rootS
            );
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.x);
#else
            float cert = childScale * (r - stateBoundRadius4(childState));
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
            vec4 eQ = img;
            vec4 eExt = imgExt;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState UNCONDITIONAL (the 3D twin's 2026-09-27 layer-two
            // fix): the plain build reads it through the chaos-guarded
            // helpers, which fall back to the union ball.
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Ext = c1Ext;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Ext = imgExt;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
              c1Map = j;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Ext = imgExt;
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
              // tuple; see the value body's identical ladder above.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, extent, scale, radius, certificate) survive;
              // width 4 is hardcoded here, so there is no tKey — and the
              // oracle's width-3/4 'extra' conditionals collapse with it (its
              // ternary here always takes the c4 arm).
#endif
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Ext = c3Ext;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Ext = eExt;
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
              eExt = tExt;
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
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Ext = eExt;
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
              eExt = tExt;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling ghost) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.x && eCert < best) {
#else
            if (eR > stateBoundRadius4(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert4(eQ, eExt, eR, eScale, depth + 1, eState)
              );
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.x &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
              } else {
                best = min(best, eScale * (eR - childBound.x));
              }
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius4(eState) &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
              } else {
                best = min(best, eScale * (eR - stateBoundRadius4(eState)));
              }
#endif
#endif
            }
          }
        }
      }
#if SURFACE_SCHEDULE
      if (depth == uScheduleDepth) {
#else
      if (depth == 0) {
#endif
        firstChoice = c1Map;
      }
#if SURFACE_SCHEDULE
#if SURFACE_PATTERN
      if (depth + 1 == uScheduleDepth) {
        patternScheduleCenter4 = c1Q;
        patternScheduleExtent4 = c1Ext;
      }
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uMapTrap[c1Map].x;
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, c1R / childBound.x);
#else
      trapAcc += trapW * uMapTrap[c1Map].x;
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, c1R / uBoundingRadius);
#endif
      // Under a slab query rings rides the SEGMENT radius, since c1R is
      // one; sheets keeps reading the segment's CENTRE y by design — a
      // shading extra, not part of the distance contract, and a coordinate
      // is what the plane trap wants.
#if SURFACE_SCHEDULE
      sheets = min(sheets, abs(c1Q.y) / childBound.x);
#else
      sheets = min(sheets, abs(c1Q.y) / uBoundingRadius);
#endif
      // Overwritten, not min-tracked: the deepest level's winner is the
      // honest place along the slab segment (see the doc above).
      sStar = segmentS(c1Q, c1Ext);
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childBound.y) {
#else
        if (c1R > 2.0 * stateBoundRadius4(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aExt = c1Ext;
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
        if (c2R > childBound.y) {
#else
        if (c2R > 2.0 * stateBoundRadius4(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bExt = c2Ext;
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
        if (c3R > childBound.x) {
#else
        if (c3R > stateBoundRadius4(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert4(c3Q, c3Ext, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Ext = c3Ext;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.x) {
#else
        if (c4R > stateBoundRadius4(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert4(c4Q, c4Ext, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Ext = c4Ext;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
#if SURFACE_CONDENSATION
    if (aLive) condensationFoldHit4(aQ, aScale, uMaxDepth,
#if SURFACE_CHAOS
      aState,
#endif
      best, rootD, rootS);
    if (bLive) condensationFoldHit4(bQ, bScale, uMaxDepth,
#if SURFACE_CHAOS
      bState,
#endif
      best, rootD, rootS);
    if (v1Live) condensationFoldHit4(v1Q, v1Scale, uMaxDepth,
#if SURFACE_CHAOS
      v1State,
#endif
      best, rootD, rootS);
    if (v2Live) condensationFoldHit4(v2Q, v2Scale, uMaxDepth,
#if SURFACE_CHAOS
      v2State,
#endif
      best, rootD, rootS);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.x));
#else
      best = min(best, aScale * (aR - stateBoundRadius4(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.x));
#else
      best = min(best, bScale * (bR - stateBoundRadius4(bState)));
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
    // descent-depth ceiling rose from 48 to 128.) Normalize the top-down
    // blend. Every call that can reach a hit runs depth 0 (uMapCount >= 1,
    // chains start live), so trapNorm >= 1; the guard just keeps a
    // zero-map placeholder call from dividing by zero.
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
#if SURFACE_CONDENSATION
    // A-rooted attribution: the emitter's own shade only where the root
    // C0 surface is the nearest term of the whole descent.
    if (rootD <= best) firstChoice = rootS;
    // A finite emitter union has no recursive palette choices.
    if (uMapCount == 0) trap = uMapTrap[firstChoice].x;
#endif
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }`;
