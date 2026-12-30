/**
 * The 3D fold variant's hit shading: the greedy single-chain descent that
 * attributes a hit.
 */

export const SURFACE_FOLD_HIT_GLSL = /* glsl */ `\
  /** Fold-variant hit shading: a GREEDY single-chain fold descent — at
   * each level the smallest floored-key candidate over every (sector,
   * base map, fold branch) triple is the tuple the affine body surfaces
   * as c1, and the chain follows it. No frontier arrays on purpose: this
   * overload only feeds colors (main() discards its return value — the
   * march already owns the hit), a second full frontier body is what
   * pushed Mesa's compiler over the edge, and a width-1 color pick
   * diverging from the width-12 march near beam ties is a shading
   * nuance, not a validity concern. The return value is the depth-0
   * sphere bound, kept only for signature parity with the affine
   * overload. */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 q = uFinalInvM * p + uFinalInvT;
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleSource = q;
#endif
#endif
    firstChoice = 0;
#if SURFACE_CONDENSATION
    float condensationBest = 1e30;
    float rootD = 1e30;
    int rootS = 0;
#endif
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
    float trapAcc = 0.0;
    float trapNorm = 0.0;
    float trapW = 1.0;
    vec3 chQ = q;
    float chScale = 1.0;
    float chFloor = 0.0;
    bool live = true;
#if SURFACE_CHAOS
    int chState = -1;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!live) {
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
      condensationFoldHit(
        chQ,
        chScale,
        depth,
#if SURFACE_CHAOS
        chState,
#endif
        condensationBest,
        rootD, rootS
      );
#endif
      float lbKey = 1e30;
      int lbMap = 0;
      float lbR = 0.0;
      float lbAbsY = 0.0;
      vec3 lbQ = vec3(0.0);
      float lbScale = 1.0;
      float lbFloor = 0.0;
#if SURFACE_CHAOS
      int lbState = -1;
#endif
      float pScale = chScale;
      float pFloor = chFloor;
      vec3 sQ = chQ;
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
#if SURFACE_CHAOS
          int childState = surfaceChaosChildState(depth, j);
          if (!surfaceChaosAllows(chState, childState)) continue;
#endif
          vec4 fp = uFoldParams[j];
          int kind = int(fp.x);
          int branchCount =
            kind == 0 ? 1 : (kind == 1 ? 27 : (kind == 2 ? 3 : 81));
          float absW = fp.z / uSigmaMin[j];
#if SURFACE_POST
          float postSigmaMin = uFoldRadii[j].w;
#endif
          FoldRadii fr = foldRadiiOf(uFoldRadii[j].xyz);
#if SURFACE_POST
          // The un-post stage between the sector and branch machinery.
          vec3 postQ = applyMapPost(j, sQ);
#endif
          vec3 u = vec3(0.0);
          float ru = 0.0;
          vec3 pre0 = vec3(0.0);
          vec3 pre1 = vec3(0.0);
          vec3 pre2 = vec3(0.0);
          vec3 dUp = vec3(0.0);
          vec3 dDn = vec3(0.0);
          vec3 v = vec3(0.0);
          float sfSigma = 1.0;
          float sfRd = 0.0;
          if (kind != 0) {
#if SURFACE_POST
            u = postQ * fp.y;
#else
            u = sQ * fp.y;
#endif
            if (kind == 1) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, 0.0);
              dDn = max(-fr.wall - u, 0.0);
            } else {
              ru = length(u);
            }
          }
          for (int b = 0; b < branchCount; b++) {
            vec3 img;
            float branchSigma;
            float branchRd = 0.0;
            if (kind == 0) {
#if SURFACE_POST
              img = uInvM[j] * postQ + uInvT[j];
#else
              img = uInvM[j] * sQ + uInvT[j];
#endif
              branchSigma = uSigmaMin[j];
            } else {
              if (kind == 2 || (kind == 3 && b % 27 == 0)) {
                int s = kind == 2 ? b : b / 27;
                if (s == 0) {
                  v = u;
                  sfSigma = 1.0;
                  sfRd = max(fr.fixedR - ru, 0.0);
                } else if (s == 1) {
                  v = fr.innerScale * u;
                  sfSigma = fr.innerSigma;
                  sfRd = max(ru - fr.outputR, 0.0);
                } else {
                  if (ru < fr.midMinR) {
                    if (kind == 3) {
                      b += 26;
                    }
                    continue;
                  }
                  float invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }
                if (kind == 3) {
                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, 0.0);
                  dDn = max(-fr.wall - v, 0.0);
                }
              }
              vec3 pre;
              if (kind == 2) {
                pre = v;
                branchRd = sfRd;
              } else {
                int bb = kind == 1 ? b : b % 27;
                int selX = bb % 3;
                int selY = (bb / 3) % 3;
                int selZ = bb / 9;
                pre = vec3(
                  selX == 0 ? pre0.x : (selX == 1 ? pre1.x : pre2.x),
                  selY == 0 ? pre0.y : (selY == 1 ? pre1.y : pre2.y),
                  selZ == 0 ? pre0.z : (selZ == 1 ? pre1.z : pre2.z)
                );
                vec3 dd = vec3(
                  selX == 0 ? max(dUp.x, dDn.x) : (selX == 1 ? dUp.x : dDn.x),
                  selY == 0 ? max(dUp.y, dDn.y) : (selY == 1 ? dUp.y : dDn.y),
                  selZ == 0 ? max(dUp.z, dDn.z) : (selZ == 1 ? dUp.z : dDn.z)
                );
                float boxRd = length(dd);
                branchRd = kind == 1 ? boxRd : max(sfRd, sfSigma * boxRd);
              }
              img = uInvM[j] * pre + uInvT[j];
              branchSigma = fp.z * sfSigma;
            }
#if SURFACE_SCHEDULE
            float r = length(img - childBound.xyz);
#else
            float r = length(img - uBoundCenter);
#endif
            float candFloor = pFloor;
            if (branchRd > 0.0) {
#if SURFACE_POST
              candFloor = max(
                candFloor,
                pScale * absW * postSigmaMin * branchRd
              );
#else
              candFloor = max(candFloor, pScale * absW * branchRd);
#endif
            }
#if SURFACE_SCHEDULE
            float key = pScale * (r - childBound.w);
#else
            float key = pScale * (r - uBoundingRadius);
#endif
#if SURFACE_CONDENSATION
            condensationFoldHit(
              img,
              pScale * branchSigma,
              depth + 1,
#if SURFACE_CHAOS
              childState,
#endif
              condensationBest,
              rootD, rootS
            );
#endif
            if (candFloor > 0.0 && candFloor > key) {
              key = candFloor;
            }
            if (key < lbKey) {
              lbKey = key;
              lbMap = j;
              lbR = r;
              lbAbsY = abs(img.y);
              lbQ = img;
              lbScale = pScale * branchSigma;
              lbFloor = candFloor;
#if SURFACE_CHAOS
              lbState = childState;
#endif
            }
          }
        }
      }
      if (lbKey >= 1e29) {
        break;
      }
#if SURFACE_SCHEDULE
      if (depth == uScheduleDepth) {
#else
      if (depth == 0) {
#endif
        firstChoice = lbMap;
      }
#if SURFACE_SCHEDULE
#if SURFACE_PATTERN
      if (depth + 1 == uScheduleDepth) patternScheduleSource = lbQ;
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uFoldParams[lbMap].w;
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, lbR / childBound.w);
      sheets = min(sheets, lbAbsY / childBound.w);
      if (lbR > childEscape) {
#else
      trapAcc += trapW * uFoldParams[lbMap].w;
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, lbR / uBoundingRadius);
      sheets = min(sheets, lbAbsY / uBoundingRadius);
      if (lbR > uEscapeRadius) {
#endif
        live = false;
      } else {
        chQ = lbQ;
        chScale = lbScale;
        chFloor = lbFloor;
#if SURFACE_CHAOS
        chState = lbState;
#endif
      }
    }
#if SURFACE_CONDENSATION
    if (live) {
      condensationFoldHit(
        chQ,
        chScale,
        uMaxDepth,
#if SURFACE_CHAOS
        chState,
#endif
        condensationBest,
        rootD, rootS
      );
    }
    if (rootD <= condensationBest) firstChoice = rootS;
#endif
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    return (length(q - uBoundCenter) - uBoundingRadius) * uFinalSigmaMin;
  }`;
