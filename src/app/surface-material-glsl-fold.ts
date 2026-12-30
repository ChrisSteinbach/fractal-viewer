/**
 * The 3D fold-frontier descent: one template instantiated at the march's
 * width and, for shading, at the probe's, plus the value form that routes
 * the shading taps.
 */
import { SURFACE_FOLD_BEAM_WIDTH } from "../fractal/surface-de-state";
import { SURFACE_SHADE_WIDTH_DEFINE } from "./surface-material-limits";
import { stripGlslComments } from "./surface-material-preprocess";

/**
 * The fold-frontier descent body (the pure-fold branch sweep through its
 * branch-and-bound) as ONE template instantiated twice, mirroring
 * surface-de-gpu.ts's surfaceDEProbe derivation: the public `surfaceDE` at
 * width FOLD_W, plus (when the shade width differs) a `surfaceDEProbe`
 * copy at the shading width. One text, two names: the bodies
 * cannot drift. Unlike the WGSL twin's module-scope frontier, the arrays
 * here are function-local, so the instances share scratch names safely and
 * only the function name and width vary.
 */
export const foldDescentGlsl = (fnName: string, width: string): string =>
  `  float ${fnName}(vec3 p, float cutoff) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The oracle's bailBelow: -1e30 disables the test.
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // The frontier (the oracle's fc* scratch): point, scale, floor and
    // selection radius per live chain.
    vec3 fcQ[${width}];
    float fcScale[${width}];
    float fcFloor[${width}];
    float fcR[${width}];
#if SURFACE_CHAOS
    int fcState[${width}];
#endif
    int chainCount = 1;
    fcQ[0] = q;
    fcScale[0] = 1.0;
    fcFloor[0] = 0.0;
    fcR[0] = startR;
#if SURFACE_CHAOS
    fcState[0] = -1;
#endif
    // Next-level kept tuples — UNSORTED, worst slot tracked by rescan
    // (the oracle's fn* scratch; see its insertion comment — Mesa dies on
    // the sorted insert-shift chains, one indexed write + a fixed-bound
    // read-only scan compiles).
    float fnKey[${width}];
    vec3 fnQ[${width}];
    float fnScale[${width}];
    float fnFloor[${width}];
    float fnR[${width}];
    float fnCert[${width}];
#if SURFACE_CHAOS
    int fnState[${width}];
#endif
#if SURFACE_CONDENSATION
    bool bandEnded = false;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (chainCount == 0) {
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
      for (int c = 0; c < chainCount; c++) {
        condensationFold(
          fcQ[c],
          fcScale[c],
          depth
#if SURFACE_CHAOS
          , fcState[c]
#endif
          , best
        );
      }
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      // THE BAND'S LAST LEVEL (the affine body's rule): no descendant of
      // this level's children can hold an enabled C0, and each child's own
      // C0 folded as it was generated below. Every other term this level
      // could fold — the candidate's ball certificate, the mid branch's
      // shell bound, an evicted chain's drop floor, the depth-cap terminal
      // — speaks for the PLAIN attractor (ball and region certificates
      // alike bound where pieces of EVERY level live), which drew a finite
      // band's phantom attractor surfaces. They are gated, the frontier
      // swap still runs, and the loop ends with this level.
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#else
      bool lastLevel = false;
#endif
      int keptCount = 0;
      float fnWorstKey = -1e30;
      int fnWorstIdx = 0;
      for (int c = 0; c < chainCount; c++) {
        float pScale = fcScale[c];
        float pFloor = fcFloor[c];
        vec3 sQ = fcQ[c];
#if SURFACE_CHAOS
        int pState = fcState[c];
#endif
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
            if (!surfaceChaosAllows(pState, childState)) continue;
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
            // The un-post stage sits between the sector sweep and branch
            // machinery. The compile-time off arm keeps the historic sQ
            // expressions byte-for-byte and pays no map-post block.
            vec3 postQ = applyMapPost(j, sQ);
#endif
            // Branch-and-bound stage 2 is deliberately CPU-ONLY. The
            // oracle's branch-and-bound skips (descendFold) are VALUE
            // no-ops, so this mirror computes identical values without them
            // — and every GLSL encoding tried (full dual-bound, dir-form
            // only, uniform-array data, in-shader-derived data) pushed this
            // variant's already-critical Mesa/Iris LINK over the browser
            // watchdog cliff: sessions died at entry with the
            // VALIDATE_STATUS-false/empty-log reset debris (stage 1 alone
            // links and runs clean — bisected commit by commit on the real
            // driver). The trade is measured: the width sweep shows this
            // kernel OCCUPANCY-bound (superlinear in frontier width; ALU
            // cuts bought ~14% at equal width), so the skip's GPU value is
            // small, while its CPU value (grid builds, oracle consumers:
            // 75x fewer transforms/call) is kept in full.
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
              // The candidate's floor is knowable BEFORE the child
              // transform (stage 1: branchRd needs only the branch
              // decode), so the floor-vs-best prune runs first and only
              // surviving branches pay the inverse application — the
              // oracle's exact order.
              float candFloor = pFloor;
              if (kind == 0) {
                if (candFloor > 0.0 && candFloor >= best) {
                  continue;
                }
#if SURFACE_POST
                img = uInvM[j] * postQ + uInvT[j];
#else
                img = uInvM[j] * sQ + uInvT[j];
#endif
                branchSigma = uSigmaMin[j];
              } else {
                float branchRd;
                if (kind == 2 || (kind == 3 && b % 27 == 0)) {
                  // (Re)compute the spherefold branch this b enters, with
                  // its distance to the branch's OUTPUT region.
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
                      // f32 overflow guard: fold the unit-shell bound
                      // (~pScale * |w|, never a near-zero ghost term) and
                      // skip the branch + its box expansion. At the band's
                      // last level the shell bound speaks for out-of-band
                      // content only (the branch produces no candidate, and
                      // one it would is at radius fR²/|u| — far outside
                      // every C0's ball), so the fold is skipped with it.
#if SURFACE_POST
                      float shellCert =
                        pScale * absW * postSigmaMin * (fr.fixedR - ru);
#else
                      float shellCert = pScale * absW * (fr.fixedR - ru);
#endif
                      shellCert = max(shellCert, pFloor);
#if SURFACE_CONDENSATION
                      if (!lastLevel)
#endif
                      {
                        if (shellCert < best) {
                          best = shellCert;
                          if (
                            best <= sphereBound ||
                            best * uFinalSigmaMin < bailBelow
                          ) {
                            return max(best, sphereBound) * uFinalSigmaMin;
                          }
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
                if (kind == 2) {
                  pre = v;
                  branchRd = sfRd;
                } else {
                  // Box branch decode: per-axis preimage selectors, x
                  // fastest (b = selX + 3*selY + 9*selZ).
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
                // Floor-vs-best prune: the subtree's every fold is >= its
                // floor, which already cannot advance the min. Pruned
                // branches never reach the inverse application below.
                if (candFloor > 0.0 && candFloor >= best) {
                  continue;
                }
                img = uInvM[j] * pre + uInvT[j];
                branchSigma = fp.z * sfSigma;
              }
#if SURFACE_SCHEDULE
              float r = length(img - childBound.xyz);
#else
              float r = length(img - uBoundCenter);
#endif
              float childScale = pScale * branchSigma;
#if SURFACE_CONDENSATION
              condensationFold(
                img,
                childScale,
                depth + 1
#if SURFACE_CHAOS
                , childState
#endif
                , best
              );
#endif
#if SURFACE_SCHEDULE
              float key = pScale * (r - childBound.w);
#else
              float key = pScale * (r - uBoundingRadius);
#endif
              if (candFloor > 0.0 && candFloor > key) {
                key = candFloor;
              }
#if SURFACE_SCHEDULE
              float cert = childScale * (r - childBound.w);
#else
              float cert = childScale * (r - uBoundingRadius);
#endif
              if (candFloor > 0.0 && candFloor > cert) {
                cert = candFloor;
              }
#if SURFACE_CONDENSATION
              // The candidate's ball certificate — the affine body's
              // last-level rule: at the band's last level it would bound
              // the plain attractor, so it folds nothing (the escape fold
              // below and the out-of-sphere eviction fold become no-ops).
              if (lastLevel) {
                cert = 1e30;
              }
#endif
              // Past the escape radius deeper refinement cannot improve
              // the min: fold the (floor-raised) certificate plain.
#if SURFACE_SCHEDULE
              if (r > childEscape) {
#else
              if (r > uEscapeRadius) {
#endif
                if (cert < best) {
                  best = cert;
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
                }
                continue;
              }
              // Frontier insertion: unsorted storage, worst-slot replace
              // (the oracle's structure, term for term). Whatever leaves
              // the kept set folds plain: escaped tuples their
              // (floor-raised) certificate, in-sphere tuples their floor
              // — the drop-fold rule.
              float evR = 0.0;
              float evCert = 0.0;
              float evFloor = 0.0;
#if SURFACE_CONDENSATION
              // The newcomer, unless it displaces a kept piece below.
              vec3 evQ = img;
              float evScale = childScale;
#if SURFACE_CHAOS
              int evState = childState;
#else
              int evState = -1;
#endif
#endif
              bool evHas = false;
              if (keptCount == ${width} && key >= fnWorstKey) {
                evR = r;
                evCert = cert;
                evFloor = candFloor;
                evHas = true;
              } else {
                int slot;
                if (keptCount == ${width}) {
                  slot = fnWorstIdx;
                  evR = fnR[slot];
                  evCert = fnCert[slot];
                  evFloor = fnFloor[slot];
#if SURFACE_CONDENSATION
                  evQ = fnQ[slot];
                  evScale = fnScale[slot];
#if SURFACE_CHAOS
                  evState = fnState[slot];
#endif
#endif
                  evHas = true;
                } else {
                  slot = keptCount;
                  keptCount++;
                }
                fnKey[slot] = key;
                fnQ[slot] = img;
                fnScale[slot] = childScale;
                fnFloor[slot] = candFloor;
                fnR[slot] = r;
                fnCert[slot] = cert;
#if SURFACE_CHAOS
                fnState[slot] = childState;
#endif
                // Recompute the worst kept key once the frontier is full
                // — a fixed-bound scan of reads, first max wins.
                if (keptCount == ${width}) {
                  fnWorstKey = -1e30;
                  fnWorstIdx = 0;
                  for (int s2 = 0; s2 < ${width}; s2++) {
                    if (fnKey[s2] > fnWorstKey) {
                      fnWorstKey = fnKey[s2];
                      fnWorstIdx = s2;
                    }
                  }
                }
              }
              if (evHas) {
#if SURFACE_SCHEDULE
                if (evR > childBound.w) {
#else
                if (evR > uBoundingRadius) {
#endif
                  if (evCert < best) {
                    best = evCert;
                    if (
                      best <= sphereBound ||
                      best * uFinalSigmaMin < bailBelow
                    ) {
                      return max(best, sphereBound) * uFinalSigmaMin;
                    }
                  }
#if SURFACE_CONDENSATION
                } else if (
                  futureCondensation && !condensationBandOpenAtNextDepth(depth)
                ) {
                  // The evicted in-ball terminal, gated like the affine
                  // arms (the evicted-subtree terminal gate, which this
                  // arm had missed): once
                  // the band is open at the candidate's own level its C0
                  // term has already been folded and the enclosure ball
                  // must not double as a hit. One level short of the
                  // band's opening the stamp expansion folds the first
                  // enabled stamps' real terms instead.
                  condensationExpandStamps(
                    evQ, evScale, evR, evState, evFloor, depth, best
                  );
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
#endif
                } else if (
#if SURFACE_CONDENSATION
                  // The drop-fold rule — gated at the band's last level
                  // like every other non-C0 term: the floor is a valid
                  // bound for the subtree's pieces at ANY level, so near
                  // out-of-band content it reads small and fabricates the
                  // phantom the last-level rule removes.
                  !lastLevel &&
#endif
                  evFloor > 0.0 &&
                  evFloor < best
                ) {
                  best = evFloor;
                  if (
                    best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * uFinalSigmaMin;
                  }
                }
              }
            }
          }
        }
      }
      // The kept tuples become the next frontier.
      for (int i = 0; i < keptCount; i++) {
        fcQ[i] = fnQ[i];
        fcScale[i] = fnScale[i];
        fcFloor[i] = fnFloor[i];
        fcR[i] = fnR[i];
#if SURFACE_CHAOS
        fcState[i] = fnState[i];
#endif
      }
      chainCount = keptCount;
#if SURFACE_CONDENSATION
      // THE BAND ENDS HERE (the affine body's break): every level below
      // this one holds out-of-band content only, so the kept frontier
      // would never reach a term the band displays.
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
    // Floor-raised KIFS terminals for every chain alive at the depth cap:
    // a floor-0 chain is a true preimage orbit (its negative terminal is
    // the hit signal), a strayed chain folds its certified positive floor.
    // A band that ENDED the descent leaves nothing below its chains: their
    // ball terminal would be the plain attractor's hit signal (the phantom
    // the last-level rule removes), so it folds only at a real depth cap —
    // the affine body's !bandEnded asymmetry, with the condensation terms
    // kept (they are +Infinity outside the band, no-ops either way).
    for (int c = 0; c < chainCount; c++) {
#if SURFACE_CONDENSATION
      condensationFold(
        fcQ[c],
        fcScale[c],
        uMaxDepth
#if SURFACE_CHAOS
        , fcState[c]
#endif
        , best
      );
#endif
#if SURFACE_CONDENSATION
      if (!bandEnded)
#endif
      {
#if SURFACE_SCHEDULE
        float terminal = fcScale[c] * (fcR[c] - surfaceLevelBound(uMaxDepth).w);
#else
        float terminal = fcScale[c] * (fcR[c] - uBoundingRadius);
#endif
        if (fcFloor[c] > 0.0 && fcFloor[c] > terminal) {
          terminal = fcFloor[c];
        }
        best = min(best, terminal);
      }
    }
    return max(best, sphereBound) * uFinalSigmaMin;
  }`;

/** The probe instance, emitted only when the width differs from
 * the beam's and only into the NON-lens source: its taps keep full-width
 * cores through the public wrapper, and the compute probe-width verdict
 * never covered lenses (the twin renders no foldFinal systems).
 *
 * A THIRD reason this exclusion used to give has RETIRED, and is written
 * out so nobody reinstates it: that the lens source "already sits at the
 * Mesa cliff". It does not. The lens variant resolves past
 * {@link SURFACE_GLSL_STRIP_BYTES} and therefore reaches the driver
 * STRIPPED, at about a third of its resolved size — measured 86223 B
 * resolved against 28958 B emitted, where the cliff is ~80KB of EMITTED
 * source. The argument was sound when it was written, before the strip
 * became a size rule; reinstating one needs a fresh measurement of the
 * emitted source, which is the only size Mesa ever walks. Comments are
 * stripped in this body for the reason they always were — it is spliced
 * INTO another variant's source and has no shipped-bytes baseline of its
 * own, the precedent {@link stripGlslSource} later generalized. */
export const foldProbeGlsl = (shadeDeWidth: number | null): string =>
  shadeDeWidth === SURFACE_FOLD_BEAM_WIDTH
    ? ""
    : `
#if SURFACE_FOLD_LENS
#else
${stripGlslComments(foldDescentGlsl("surfaceDEProbe", String(shadeDeWidth ?? SURFACE_SHADE_WIDTH_DEFINE)))}
#endif`;

/** The value form the shading taps call, routed per the probe rule (probe
 * under SURFACE_FOLDS, full descent elsewhere) — or the pre-probe text
 * verbatim when the probe is disabled. */
export const foldValueFormGlsl = (shadeDeWidth: number | null): string =>
  shadeDeWidth === SURFACE_FOLD_BEAM_WIDTH
    ? `  /** Value form: the full descent, no early-out — every caller that needs
   * the DISTANCE rather than a hit decision (normal taps, shadow rays,
   * occlusion probes) goes through here, exactly as they pass the oracle
   * its default cutoff of 0. */
  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }`
    : `  /** Value form: what the shading taps call — normal gradient, penumbra
   * shadow and occlusion probes; the march and hit acceptance use the
   * cutoff overload and stay full-width. Fold systems route it to the
   * width-${String(shadeDeWidth ?? SURFACE_SHADE_WIDTH_DEFINE)} shading-probe descent (the measured
   * probe-width verdict). The affine ladder keeps the full descent, and
   * under the fold lens the public wrapper below owns the taps with
   * full-width cores — see foldProbeGlsl for why the lens
   * variant carries no probe. */
  float surfaceDE(vec3 p) {
#if SURFACE_FOLD_LENS
    return surfaceDE(p, 0.0);
#else
#if SURFACE_FOLDS
    return surfaceDEProbe(p, 0.0);
#else
    return surfaceDE(p, 0.0);
#endif
#endif
  }`;
