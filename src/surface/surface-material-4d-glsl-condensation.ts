/**
 * The 4D tracer's condensation GLSL: the authored-shape C0 records and
 * the helpers the descent folds them with.
 */

export const SURFACE4_CONDENSATION_DECLS_GLSL = /* glsl */ `\
#if SURFACE_CONDENSATION
  uniform int uCondCount;
#if SURFACE_SCHEDULE
  uniform int uCondMapCount;
#endif
  uniform int uShadeCount;
  uniform int uCondMinDepth;
  uniform int uCondMaxDepth;
  uniform int uCondShape[MAX_MAPS];
  uniform int uCondShade[MAX_MAPS];
#if SURFACE_CHAOS
  uniform int uCondState[MAX_MAPS];
#endif
  //__SURFACE_CONDENSATION_SDFS__
  vec2 condensationTerm4(
    vec4 q,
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
      if (!surfaceChaosAllows4(currentState, uCondState[e])) continue;
#endif
#if SURFACE_SCHEDULE
      int slot = uCondMapCount + e;
#else
      int slot = uMapCount + e;
#endif
#if SURFACE_HIDDEN
      // Past the schedule rebase above, so 0 is the A root either way.
      if (depth == 0 && uMapTrap[slot].y != 0.0) continue;
#endif
      vec4 local = uInvM[slot] * q + uInvT[slot];
      float sd = condensation4ShapeSdf(uCondShape[e], local.xyz);
      float embedded = length(vec2(max(sd, 0.0), local.w));
      float d = scale * 0.9 * uMapColorSigma[slot].w * embedded;
      if (d < best) {
        best = d;
        shade = uCondShade[e];
      }
    }
    return vec2(best, float(shade));
  }
  bool condensationFutureAfterChild4(int loopDepth, int mapCount) {
#if SURFACE_SCHEDULE
    loopDepth -= uScheduleDepth;
#endif
    return loopDepth + 1 < 0 ||
      (mapCount > 0 && max(loopDepth + 2, uCondMinDepth) <= uCondMaxDepth);
  }
  /** The affine descent's firstCondensationDepth gate, the 3D tracer's
   * condensationBandOpenAtNextDepth one dimension up. */
  bool condensationBandOpenAtNextDepth4(int loopDepth) {
#if SURFACE_SCHEDULE
    return loopDepth + 1 >= uCondMinDepth + uScheduleDepth;
#else
    return loopDepth + 1 >= uCondMinDepth;
#endif
  }
  void condensationFold4(
    vec4 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
    , inout float best
  ) {
    best = min(best, condensationTerm4(q, scale, depth
#if SURFACE_CHAOS
      , currentState
#endif
    ).x);
  }
  /** Hit-shading fold, A-ROOTED exactly as the 3D twin's
   * condensationFoldHit (docs/surface-glsl-tracers.md, "Condensation
   * material attribution"): only the root C0 term carries the emitter's
   * own shade; every copy wears the depth-0 A choice. */
  void condensationFoldHit4(
    vec4 q,
    float scale,
    int depth,
#if SURFACE_CHAOS
    int currentState,
#endif
    inout float best,
    inout float rootD,
    inout int rootS
  ) {
    vec2 hit = condensationTerm4(q, scale, depth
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
