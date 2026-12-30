/**
 * The fold lens in the 3D tracer: the rename that makes the descent bodies
 * its cores, and the wrapper that takes the public surfaceDE names.
 */
import { SURFACE_LENS_SWIRL } from "../fractal/swirl-lens";
import { inversionDistanceShaderSource } from "../fractal/inversion";
import { swirlLensShaderSource } from "../fractal/swirl-lens-shader";

export const SURFACE_LENS_CORE_RENAME_GLSL = /* glsl */ `\
#if SURFACE_FOLD_LENS
  // Compile every descent body below under a CORE name: the fold-lens
  // wrapper past the hit variants owns the public surfaceDE overloads and
  // calls these once per lens branch (the oracle's descendLens). With the
  // define off this block vanishes and the bodies keep their shipped
  // names, untouched.
#if SURFACE_BALLOON
  // Under balloon+lens the surfaceDEFractal rename above is still active;
  // a bare re-#define of the same token would be a redefinition error.
  #undef surfaceDE
#endif
  #define surfaceDE surfaceDECore
#endif`;

export const SURFACE_FOLD_LENS_GLSL = /* glsl */ `\
#if SURFACE_FOLD_LENS
  #undef surfaceDE
#if SURFACE_BALLOON
  // The lens wrapper owns the variant's PUBLIC names — which under the
  // balloon are surfaceDEFractal (the balloon wrapper past main()'s
  // prologue owns surfaceDE itself), so re-establish the rename.
  #define surfaceDE surfaceDEFractal
  #define surfaceDEMarch surfaceDEMarchFractal
#endif
  ${swirlLensShaderSource("glsl", 3)}
  ${inversionDistanceShaderSource("glsl")}
  /**
   * Pure-fold FINAL lens, mirroring the oracle's descendLens line for
   * line: the visible set is F(A) with F = w*V(M p + t), so each of V's
   * inverse branches seeds one root descent through the untouched cores
   * above (uFinal* is packed identity when this define is on), with the
   * fold branch vocabulary — preimage, conformal sigma, region floor —
   * lifted one level to the query. The estimate is the min over branch
   * terms, floored by the visible-set sphere bound. Prunes (region floor
   * vs best, sphere certificate vs best, visible-sphere pin) are
   * value-exact — see the oracle's doc for the argument, and the cutoff
   * contract note there for why inner descents receive min(best, cutoff)
   * / factor.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float visBound = length(p) - uVisibleRadius;
    int kind = int(uLensParams.x);
    float absW = uLensParams.z;
#if SURFACE_POST
    float postSigmaMin = uLensRadii.w;
#endif
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    if (kind == ${SURFACE_LENS_SWIRL}) {
      vec3 pre = swirlLensInverse(u);
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * uLensParams.w / uLensRadii.y;
      return max(factor * surfaceDECore(q, cutoff / factor), visBound);
    }
#if SURFACE_POST
    FoldRadii fr = foldRadiiOf(uLensRadii.xyz);
#else
    FoldRadii fr = foldRadiiOf(uLensRadii);
#endif
    float best = 1e30;
    float ru = 0.0;
    vec3 pre0 = vec3(0.0);
    vec3 pre1 = vec3(0.0);
    vec3 pre2 = vec3(0.0);
    vec3 dUp = vec3(0.0);
    vec3 dDn = vec3(0.0);
    vec3 v = vec3(0.0);
    float sfSigma = 1.0;
    float sfRd = 0.0;
    if (kind == 1) {
      pre0 = u;
      pre1 = fr.wall2 - u;
      pre2 = -fr.wall2 - u;
      dUp = max(u - fr.wall, 0.0);
      dDn = max(-fr.wall - u, 0.0);
    } else {
      ru = length(u);
    }
    int branchCount = kind == 1 ? 27 : (kind == 2 ? 3 : 81);
    for (int b = 0; b < branchCount; b++) {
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
            // Shell guard (the oracle's): fold the settled shell bound,
            // skip the branch + its box expansion.
#if SURFACE_POST
            float shellCert = absW * postSigmaMin * (fr.fixedR - ru);
#else
            float shellCert = absW * (fr.fixedR - ru);
#endif
            if (shellCert < best) {
              best = shellCert;
              if (best <= visBound) {
                return visBound;
              }
              if (cutoff > 0.0 && best < cutoff) {
                return max(best, visBound);
              }
            }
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
      float branchRd;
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
#if SURFACE_POST
      float flr = absW * postSigmaMin * branchRd;
#else
      float flr = absW * branchRd;
#endif
      if (flr > 0.0 && flr >= best) {
        continue;
      }
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * sfSigma * uLensParams.w;
      float rq = length(q - uBoundCenter);
      // The core never undercuts its own depth-0 sphere bound, so a branch
      // whose scaled sphere certificate reaches the running min cannot
      // advance it — an exact skip.
      if (factor * (rq - uBoundingRadius) >= best) {
        continue;
      }
      float innerCutoff = cutoff > 0.0 ? min(best, cutoff) / factor : 0.0;
      float term = factor * surfaceDECore(q, innerCutoff);
      term = max(term, flr);
      if (term < best) {
        best = term;
        if (best <= visBound) {
          return visBound;
        }
        if (cutoff > 0.0 && best < cutoff) {
          return max(best, visBound);
        }
      }
    }
    return max(best, visBound);
  }

  // x is the certified stride; y retains the scalar global-G acceptance.
  // Both derive from ONE raw descent, including each balloon source query.
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    if (int(uLensParams.x) != ${SURFACE_LENS_SWIRL}) {
      return vec2(surfaceDE(p, cutoff));
    }
    float visBound = length(p) - uVisibleRadius;
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    vec3 pre = swirlLensInverse(u);
    vec3 q = uLensInvM * pre + uLensInvT;
    float affineFactor = uLensParams.z * uLensParams.w;
    float factor = affineFactor / uLensRadii.y;
    // A rejecting floor needs the exact raw value before recovering a
    // longer stride. A below-cutoff value alone promises only a hit.
    float innerCutoff = cutoff > 0.0 && visBound < cutoff ? cutoff / factor : 0.0;
    float raw = surfaceDECore(q, innerCutoff);
    float acceptance = max(factor * raw, visBound);
    if (acceptance < cutoff) return vec2(acceptance);
    float localLipschitz = swirlMarchInverseLipschitz(length(u), uLensRadii.x, uLensRadii.y);
    return vec2(max((affineFactor / localLipschitz) * raw, visBound), acceptance);
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }
#if SURFACE_PATTERN
  // The fold-lens hit-info overload's winning core query, published for the
  // pattern arm in main() (see the assignment in that overload's epilogue).
  vec3 patternFoldLensSource;
#endif

  /** Hit-shading overload under the lens: re-run the branch loop tracking
   * the ARGMIN branch's core query, then fetch the shading extras from one
   * core hit call on that winner. Called once per accepted hit; the return
   * value keeps signature parity (main() discards it). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    int kind = int(uLensParams.x);
    float absW = uLensParams.z;
#if SURFACE_POST
    float postSigmaMin = uLensRadii.w;
#endif
#if SURFACE_POST
    vec3 u = applyLensPost(p) * uLensParams.y;
#else
    vec3 u = p * uLensParams.y;
#endif
    if (kind == ${SURFACE_LENS_SWIRL}) {
      vec3 pre = swirlLensInverse(u);
      vec3 q = uLensInvM * pre + uLensInvT;
#if SURFACE_PATTERN
      patternFoldLensSource = q;
#endif
      return surfaceDECore(q, firstChoice, trap, rings, sheets);
    }
#if SURFACE_POST
    FoldRadii fr = foldRadiiOf(uLensRadii.xyz);
#else
    FoldRadii fr = foldRadiiOf(uLensRadii);
#endif
    float best = 1e30;
    float ru = 0.0;
    vec3 pre0 = vec3(0.0);
    vec3 pre1 = vec3(0.0);
    vec3 pre2 = vec3(0.0);
    vec3 dUp = vec3(0.0);
    vec3 dDn = vec3(0.0);
    vec3 v = vec3(0.0);
    float sfSigma = 1.0;
    float sfRd = 0.0;
    if (kind == 1) {
      pre0 = u;
      pre1 = fr.wall2 - u;
      pre2 = -fr.wall2 - u;
      dUp = max(u - fr.wall, 0.0);
      dDn = max(-fr.wall - u, 0.0);
    } else {
      ru = length(u);
    }
    // Fallback: the identity-branch query, so a fully pruned loop (only
    // reachable off-surface) still hands the core hit call a sane point.
    vec3 bestQ = uLensInvM * u + uLensInvT;
    int branchCount = kind == 1 ? 27 : (kind == 2 ? 3 : 81);
    for (int b = 0; b < branchCount; b++) {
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
      float branchRd;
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
#if SURFACE_POST
      float flr = absW * postSigmaMin * branchRd;
#else
      float flr = absW * branchRd;
#endif
      if (flr > 0.0 && flr >= best) {
        continue;
      }
      vec3 q = uLensInvM * pre + uLensInvT;
      float factor = absW * sfSigma * uLensParams.w;
      float rq = length(q - uBoundCenter);
      if (factor * (rq - uBoundingRadius) >= best) {
        continue;
      }
      float term = factor * surfaceDECore(q, 0.0);
      term = max(term, flr);
      if (term < best) {
        best = term;
        bestQ = q;
      }
    }
#if SURFACE_PATTERN
    // The pattern arm's source-hit handoff: a fold final is multivalued, so
    // the pattern evaluator cannot invent one matrix inverse — it must use
    // the WINNING branch's already-resolved core query (the frame oracle's
    // foldFinalSourceHit). The hit-info overload below is the only place
    // that point exists, so it publishes it here for main()'s pattern arm
    // to read (surface-pattern-frame.ts's contract, verbatim).
    patternFoldLensSource = bestQ;
#endif
    return surfaceDECore(bestQ, firstChoice, trap, rings, sheets);
  }
#endif`;
