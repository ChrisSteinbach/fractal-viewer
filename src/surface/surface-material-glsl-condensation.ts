/**
 * The 3D tracer's condensation GLSL: the authored-shape C0 records and
 * the helpers the descent folds them with.
 */

export const SURFACE_CONDENSATION_DECLS_GLSL = /* glsl */ `\
#if SURFACE_CONDENSATION
  /** Condensation C0 records append after the ordinary map prefix in the
   * same fixed arrays. uMapCount remains recursive; uCondCount counts the
   * symmetry-expanded emitter records. */
  uniform int uCondCount;
  uniform int uCondMapCount;
  uniform int uShadeCount;
  uniform int uCondMinDepth;
  uniform int uCondMaxDepth;
  uniform int uCondShape[MAX_MAPS];
  uniform int uCondShade[MAX_MAPS];
#if SURFACE_CHAOS
  /** The graph state of each physical emitter record. Recursive A states
   * are exactly their map indices; emitters need this explicit selector
   * because physical symmetry copies share one compact base state. */
  uniform int uCondState[MAX_MAPS];
#endif
  // One SDF body per unique authored emitter shape, baked at program-build
  // time; uCondShape selects it for each symmetry copy.
  //__SURFACE_CONDENSATION_SDFS__
  vec2 condensationTerm(
    vec3 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
  ) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return vec2(1.0e30, -1.0);
    depth -= uScheduleDepth;
#endif
    if (depth < uCondMinDepth || depth > uCondMaxDepth) {
      return vec2(1.0e30, -1.0);
    }
    float best = 1.0e30;
    int shade = 0;
    for (int e = 0; e < uCondCount; e++) {
#if SURFACE_CHAOS
      if (!surfaceChaosAllows(currentState, uCondState[e])) continue;
#endif
#if SURFACE_HIDDEN
      // Past the schedule rebase above, so 0 is the A root either way.
      if (depth == 0 && surfaceSlotHidden(uCondMapCount + e)) continue;
#endif
      int slot = uCondMapCount + e;
      vec3 local = uInvM[slot] * q + uInvT[slot];
      float d =
        scale * 0.9 * uSigmaMin[slot] *
        condensationShapeSdf(uCondShape[e], local);
      if (d < best) {
        best = d;
        shade = uCondShade[e];
      }
    }
    return vec2(best, float(shade));
  }
  bool condensationFutureAfterChild(int loopDepth, int mapCount) {
#if SURFACE_SCHEDULE
    loopDepth -= uScheduleDepth;
#endif
    return loopDepth + 1 < 0 ||
      (mapCount > 0 && max(loopDepth + 2, uCondMinDepth) <= uCondMaxDepth);
  }
  /** The affine descent's firstCondensationDepth gate: the band is
   * enabled at the candidate level AFTER loopDepth. An evicted in-ball
   * subtree may only fold its enclosing-ball terminal before that point —
   * afterwards the candidate's own C0 term already spoke, and the loose
   * enclosure would otherwise read as a hit across its whole interior. */
  bool condensationBandOpenAtNextDepth(int loopDepth) {
#if SURFACE_SCHEDULE
    return loopDepth + 1 >= uCondMinDepth + uScheduleDepth;
#else
    return loopDepth + 1 >= uCondMinDepth;
#endif
  }
  void condensationFold(
    vec3 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
    , inout float best
  ) {
    best = min(
      best,
      condensationTerm(
        q,
        scale,
        depth
#if SURFACE_CHAOS
        , currentState
#endif
      ).x
    );
  }
  // A-rooted shade: only the root C0 term keeps the emitter's slot.
  void condensationFoldHit(
    vec3 q,
    float scale,
    int depth,
#if SURFACE_CHAOS
    int currentState,
#endif
    inout float best,
    inout float rootD,
    inout int rootS
  ) {
    vec2 hit = condensationTerm(
      q,
      scale,
      depth
#if SURFACE_CHAOS
      , currentState
#endif
    );
    best = min(best, hit.x);
#if SURFACE_SCHEDULE
    depth -= uScheduleDepth;
#endif
    if (depth == 0 && hit.x < rootD) {
      rootD = hit.x;
      rootS = int(hit.y);
    }
  }
#endif`;
