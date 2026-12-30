/**
 * The 4D descent's value body: the refined width-4 beam, slab query
 * included, and the value form the shading taps call.
 */

export const SURFACE4_DESCENT_GLSL = /* glsl */ `\
  /**
   * Both surfaceDE overloads mirror estimateDistance4Refined in
   * src/fractal/surface-de-4d.ts (the tested CPU oracle) — any change
   * there must land in BOTH bodies here, and vice versa. Width-4 BEAM
   * inverse-map descent (paired A/B chains, ported one dimension up by the
   * 4D surface spike) with REFINED sibling certificates (that spike's
   * measured ghost-eliminator: one extra Hutchinson level applied to a
   * candidate's own inverse image before it freezes into the running min)
   * — hardcoded as 3D hardcodes its beam width, so there is no 'wide'
   * flag. The rank-3/4 validity slots ride along as extra V1/V2 chains,
   * live only while their image stays in-sphere — an escaped rank-3/4
   * candidate folds the same refined certificate instead. Refined folds
   * replace plain ones at the single per-candidate EVICTION fold
   * (whichever tuple the rank-1..4 ladders displace) and the two rank-3/4
   * PROMOTE folds (a validity candidate that escaped before it could
   * occupy V1/V2); the two ESCAPE-RADIUS folds and the two TERMINAL folds
   * at loop end (chains A/B only — validity chains fold no terminal at
   * all) stay PLAIN, exactly as estimateDistance4Refined keeps them —
   * refining those would cost another inverse-map sweep for candidates
   * already destined for the running min by a cheaper route. Every refined
   * fold site carries the oracle's laziness guard:
   * refinement can only RAISE a certificate, so a fold whose PLAIN
   * certificate already fails to beat the running min is skipped whole —
   * bit-exact, and it caps the inner sweeps at the folds that actually
   * advance the min (measured on the beam harness: tesseract 1504 -> 450
   * apps/call, values unchanged). 1e30 stands in for Infinity
   * (slot-occupancy tests use < 1e29). This plain overload is the workhorse
   * (march, normals, shadow, occlusion); the out-param overload below adds
   * hit-shading extras.
   *
   * EARLY-OUT CUTOFF, mirroring the oracle's cutoff parameter. The march
   * needs a HIT DECISION, not a distance, so it passes its own acceptance
   * epsilon and the descent stops as soon as the value it would return is
   * already below it; a cutoff of 0.0 is the full descent. Above the
   * cutoff the value is the full-descent one (exits only ever return
   * BELOW it), so step lengths never drift; below it the hit verdict is
   * identical. Both rest on best only ever FALLING, and on the exits
   * testing it only after a fold has SETTLED it — refined, here — never on
   * the raw plain certificate that gates the fold, which would re-open the
   * ghost class refinement exists to kill.
   *
   * SPHERE FLOOR, mirroring the oracle's own unconditional exit: once best
   * falls to or below sphereBound the return is already pinned at
   * sphereBound * uFinalSigmaMin by the epilogue's max(best, sphereBound),
   * so the descent exits the instant best <= sphereBound, unconditionally
   * — no cutoff involved. Unlike the cutoff exit above, this one is
   * value-exact for EVERY caller, including a cutoff of 0.0 (the
   * zero-argument overload below): it returns the full-descent value
   * bit-for-bit, always. Live on anisotropic maps (certificates lose a
   * sigmaMin/sigmaMax factor per level and dip under the floor); provably
   * dead on isotropic invariant-ball maps (see the oracle's paragraph).
   *
   * SLAB QUERIES, mirroring the oracle's halfExtent parameter. The query
   * is the SEGMENT through the slab of half-thickness uSliceHalfW — the
   * part of |w - uW0| <= uSliceHalfW over p — so the marched object is the
   * slab's shadow. Affine maps take segments to segments, so the descent
   * carries one extra vec4 beside each chain's and candidate's point,
   * pushed through the inverse map's LINEAR part alone (a translation
   * slides a segment's centre and leaves its extent alone), and every
   * |q| - R ball certificate becomes segmentRadius(q, ext) - R. Beam,
   * validity slots, refined certificates, terminal KIFS bound, depth-0
   * sphere floor, final lens and both early exits are structurally
   * untouched; the bound only loosens, by at most uSliceHalfW (see the
   * oracle's HOW MUCH THE BOUND CAN LOSE), and the zero set is exactly
   * the shadow being marched, so nothing new can go unsound. Cost:
   * uSliceHalfW greater than 0
   * is the segment flag each body hoists, DYNAMICALLY UNIFORM across a
   * draw, so the propagation branches cost nothing when the slab is off —
   * but the extra vec4 per chain, candidate, eviction and image slot is
   * live register pressure either way. At uSliceHalfW == 0 every value
   * here is today's, bit for bit.
   *
   * SECTOR SWEEP, mirroring the oracle's kaleidoscope. Each chain point
   * (and its slab half-extent) turns one backward step per sector via
   * uSymStepBack, and every base map is applied to it there, sector-major
   * (k*n + i, the chaos-game expansion's slot order), so the candidate
   * stream — keys, certificates, tie-breaks — is exactly the expanded
   * system's without a single expanded slot. uSymOrder 1 leaves the k > 0
   * branches dead: non-symmetric systems run the pre-sweep arithmetic
   * unchanged. The oracle module's SYMMETRY section carries the validity
   * argument and why a single wedge FOLD would not be sound here.
   */
  float surfaceDE(vec3 p, float cutoff) {
    // View -> attractor frame: a rotation is an isometry, so the DE's
    // distances and gradients survive the lift untouched; then the final
    // lens, exactly as the oracle's prologue.
    vec4 q = uInvRotor * vec4(p, uW0);
    // The query's half-extent, carried alongside the point down every
    // chain. Zero — the shipped slider position — is the point query this
    // tracer shipped with, and every term below collapses to it exactly
    // (see segmentRadius). The slab's half-extent in the ATTRACTOR frame:
    // a w displacement of uSliceHalfW in the view frame is uSliceHalfW
    // times the inverse rotor's w column.
    bool segment = uSliceHalfW > 0.0;
    vec4 ext = segment ? uInvRotor[3] * uSliceHalfW : vec4(0.0);
    q = uFinalInvM * q + uFinalInvT;
    // The lens carries the extent by its LINEAR part alone — uFinalInvT
    // slides the segment's centre and leaves its extent untouched.
    if (segment) {
      ext = uFinalInvM * ext;
    }
    float startR = segmentRadius(q, ext);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The value below which this descent may stop (the oracle bailBelow).
    // -1e30 disables the test: a cutoff of 0.0, and a depth-0 sphere floor
    // that already holds the answer at or above the cutoff no matter how
    // far best falls, since the floor is what the return clamps to. (That
    // sphere floor case now has its own unconditional exit — the
    // sphere-floor pin below — that fires the moment best reaches it,
    // cutoff or not.)
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // Chain slot A starts at the (lensed) query; slot B idles until beam
    // selection fills it. Each chain carries the contraction accumulated
    // INCLUDING its own map and the radius it was selected at, plus its
    // own segment half-extent — one vec4 where the oracle unrolls a
    // 4-element buffer.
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
#if SURFACE_CONDENSATION
    bool bandEnded = false;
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
      if (aLive) condensationFold4(aQ, aScale, depth
#if SURFACE_CHAOS
        , aState
#endif
        , best);
      if (bLive) condensationFold4(bQ, bScale, depth
#if SURFACE_CHAOS
        , bState
#endif
        , best);
      if (v1Live) condensationFold4(v1Q, v1Scale, depth
#if SURFACE_CHAOS
        , v1State
#endif
        , best);
      if (v2Live) condensationFold4(v2Q, v2Scale, depth
#if SURFACE_CHAOS
        , v2State
#endif
        , best);
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild4(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      // The four smallest-key candidates this level, key-ascending. The
      // sentinel r = 0 keeps empty slots out of every escaped-candidate
      // fold below.
      float c1Key = 1e30;
      vec4 c1Q = vec4(0.0);
      vec4 c1Ext = vec4(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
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
            condensationFold4(img, childScale, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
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
              // tuple: future condensation distinguishes an actual in-ball
              // eviction from the empty r=0 slot through this lane.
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
              // Cutoff exit plus the sphere-floor pin: the folded
              // certificate is FINALIZED (already refined), and best only
              // falls from here. Once best is at or below sphereBound the
              // return is already pinned at sphereBound * uFinalSigmaMin no
              // matter how much further best still falls, so that case
              // exits unconditionally; short of it, the settled verdict
              // against the caller's cutoff means the rest of the descent
              // cannot lift it back either.
              if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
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
                if (best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * uFinalSigmaMin;
                }
              } else {
                best = min(best, eScale * (eR - childBound.x));
              }
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius4(eState) &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
                if (best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * uFinalSigmaMin;
                }
              } else {
                best = min(best, eScale * (eR - stateBoundRadius4(eState)));
              }
#endif
#endif
            }
          }
        }
      }
      // Promote: the best candidate continues as chain A, the runner-up
      // as chain B; past the escape radius a candidate folds its PLAIN
      // terminal and dies instead (deeper refinement cannot improve the
      // min, and the oracle's escape fold stays unrefined). Ranks 3/4
      // continue as validity chains ONLY while in-sphere; escaped, they
      // fold the same refined certificate they would have folded without
      // the slots.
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
      // Cutoff exit plus the sphere-floor pin, covering the four promote
      // folds above in one test: each either wrote a settled certificate
      // into best (refined at the two validity-slot sites, the
      // deliberately plain escape-radius bound at the other two) or
      // continued a chain, and best only falls from here. Once best is at
      // or below sphereBound the eventual return is already pinned at
      // sphereBound * uFinalSigmaMin, so that case exits unconditionally.
      // Deliberately NOT a break: the terminal bounds past the loop are
      // folds the FULL descent only makes at the depth cap, and folding
      // one here could drop best below a value that descent never reaches.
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
    // formula, PLAIN — not refined): non-positive when the chain tracked
    // the attractor all the way down.
#if SURFACE_CONDENSATION
    if (aLive) condensationFold4(aQ, aScale, uMaxDepth
#if SURFACE_CHAOS
      , aState
#endif
      , best);
    if (bLive) condensationFold4(bQ, bScale, uMaxDepth
#if SURFACE_CHAOS
      , bState
#endif
      , best);
    if (v1Live) condensationFold4(v1Q, v1Scale, uMaxDepth
#if SURFACE_CHAOS
      , v1State
#endif
      , best);
    if (v2Live) condensationFold4(v2Q, v2Scale, uMaxDepth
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
    // descent-depth ceiling rose from 48 to 128.)
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }

  /** Value form: the full descent, no early-out — every caller that needs
   * the DISTANCE rather than a hit decision (normal taps, shadow rays,
   * occlusion probes) goes through here, exactly as they pass the oracle
   * its default cutoff of 0. */
  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }`;
