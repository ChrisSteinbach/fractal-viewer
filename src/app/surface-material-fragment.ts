/**
 * The 3D tracer's fragment source: every variant arm in one template,
 * resolved per variant by surface-material-assembler.ts.
 */
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../fractal/background-shape";
import {
  PENTAGRID_FLOOR_GLSL,
  pentagridFloorAlbedoSource,
} from "../fractal/pentagrid-floor";
import { SHAPE_MARCH_SAFETY } from "../fractal/shapes";
import { SHAPE_TRAP_NO_CROSSING } from "../fractal/shape-trap";
import {
  SPHEREFOLD_MID_MIN_R,
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_LENS_SWIRL,
} from "../fractal/surface-de";
import {
  SPHERE_INVERSION_FOLD_DOMAIN,
  SPHERE_INVERSION_FOLD_EXHAUSTED,
  SPHERE_INVERSION_FOLD_POLE,
  SPHERE_INVERSION_MAX_DEPTH,
} from "../fractal/sphere-inversion";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../fractal/surface-finish";
import {
  SURFACE_GRID_SKIP_CAP,
  SURFACE_MAX_SCHEDULE_DEPTH,
  SURFACE_SHADE_WIDTH_DEFINE,
} from "./surface-material-limits";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import {
  SPHERE_INVERSION_GLSL_COLOR_SLOTS as SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SPHERE_INVERSION_GLSL_MAX_GENERATORS as SURFACE_SPHERE_INVERSION_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_TABLE_ENTRIES as SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
} from "../fractal/surface-sphere-inversion-gpu";
import { SURFACE_TRACE_EXHAUSTED_ALPHA } from "./surface-ray-census";
import { SWIRL_BALLOON_STRIDE_TRANSITION } from "../fractal/swirl-lens";
import { inversionDistanceShaderSource } from "../fractal/inversion";
import { stripGlslComments } from "./surface-material-preprocess";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";
import { swirlLensShaderSource } from "../fractal/swirl-lens-shader";

/** `?surfshadewidth=N` (1..SURFACE_FOLD_BEAM_WIDTH) pins the probe width
 * for A/B runs, read once at module load like scene.ts's `?surfperf`; null
 * leaves it to the system. N equal to the beam width DISABLES the probe and
 * reproduces the pre-probe fragment source byte for byte, the WGSL twin's
 * A/A discipline (equal widths emit identical source). */
function pinnedShadeDeWidth(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("surfshadewidth");
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= SURFACE_FOLD_BEAM_WIDTH
    ? n
    : null;
}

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
const foldDescentGlsl = (fnName: string, width: string): string =>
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

/**
 * SURFACE_SPHERE_INVERSION: the sphere-inversion seed orbit's 3D fragment
 * arm — `surface-sphere-inversion-gpu.ts`'s WGSL `siEstimate` in GLSL,
 * statement for statement (a test normalizes the two dialects and compares
 * them token for token), so it carries the same four recorded departures
 * from the CPU oracle: the unit-arrangement radial reject + nearest-centre
 * search, the absolute f32 slack, the `2^-20·r` pole floor, and the ignored
 * cutoff. The tables are that module's deduplicated wire, packed unchanged
 * into a std140 block. Replaces the descent bodies wholesale, so it is an
 * ALTERNATIVE to the escape, bulb, lens and balloon arms.
 */
const sphereInversionArmGlsl = (): string => /* glsl */ `
  /** The table wire (packSphereInversionGpuTables, 3D: one (c.xyz, ±r)
   * vec4 per generalized ball — generators, seed members, then per
   * generator its seed images and gap balls) and the per-generation
   * "By Transform" colours. A block, not default uniforms: 218 vec4 would
   * blow WebGL2's guaranteed 224 fragment uniform vectors on their own. */
  layout(std140) uniform SurfaceSphereInv3 {
    vec4 uSiTable[${SURFACE_SPHERE_INVERSION_TABLE_ENTRIES}];
    vec4 uSiColor[${SURFACE_SPHERE_INVERSION_COLOR_SLOTS}];
  };
  /** (n, s, D, s + n - 1). */
  uniform ivec4 uSiCounts;
  /** (shared generator radius, its square, pole floor², slack). */
  uniform vec4 uSiRadii;
  /** 1 when the tables are a unit arrangement (the nearest-centre search). */
  uniform int uSiUnit;

  ${inversionDistanceShaderSource("glsl")}

  struct SiResult {
    float d;
    vec3 x;
    int k;
    int status;
    int parent;
    int first;
    int termJ;
    int termGap;
    float ring;
  };

  vec3 siCenter(int i) {
    return uSiTable[i].xyz;
  }

  // Signed radius: the member's sign rides the radius lane.
  float siRadius(int i) {
    return uSiTable[i].w;
  }

  float siMember(vec3 x, int i) {
    float rs = siRadius(i);
    float v = length(x - siCenter(i)) - abs(rs);
    return (rs < 0.0 ? -v : v);
  }

  // sphere-inversion-de.ts's evaluate3 in f32, cutoff ignored.
  SiResult siEstimate(vec3 q) {
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    int depth = uSiCounts.z;
    int stride = uSiCounts.w;
    float slack = uSiRadii.w;
    vec3 x = q;
    int k = 0;
    int parent = -1;
    int first = -1;
    int status = ${SPHERE_INVERSION_FOLD_DOMAIN};
    float foldR[${SPHERE_INVERSION_MAX_DEPTH}];
    float foldR2[${SPHERE_INVERSION_MAX_DEPTH}];
    float ring = 1.0;
    // THE FOLD: each pass breaks or spends one inversion of the D budget.
    for (int it = 0; it <= ${SPHERE_INVERSION_MAX_DEPTH}; it++) {
      int found = -1;
      float foundD2 = 0.0;
      if (uSiUnit != 0) {
        if (abs(length(x) - 1.0) < uSiRadii.x + slack) {
          float bestDot = -3.0e38;
          int bestJ = -1;
          for (int j = 0; j < n; j++) {
            if (j == parent) {
              continue;
            }
            float dd = dot(x, siCenter(j));
            if (dd > bestDot) {
              bestDot = dd;
              bestJ = j;
            }
          }
          if (bestJ >= 0) {
            vec3 dv = x - siCenter(bestJ);
            float d2 = dot(dv, dv);
            float rj = siRadius(bestJ);
            if (d2 < rj * rj) {
              found = bestJ;
              foundD2 = d2;
            }
          }
        }
      } else {
        for (int j = 0; j < n; j++) {
          if (j == parent) {
            continue;
          }
          vec3 dv = x - siCenter(j);
          float d2 = dot(dv, dv);
          float rj = siRadius(j);
          if (d2 < rj * rj) {
            found = j;
            foundD2 = d2;
            break;
          }
        }
      }
      if (found < 0) {
        break;
      }
      if (k == depth) {
        status = ${SPHERE_INVERSION_FOLD_EXHAUSTED};
        break;
      }
      vec3 c = siCenter(found);
      float rf = siRadius(found);
      float r2 = rf * rf;
      if (foundD2 <= uSiRadii.z * r2) {
        status = ${SPHERE_INVERSION_FOLD_POLE};
        break;
      }
      x = c + (r2 / foundD2) * (x - c);
      foldR[k] = sqrt(foundD2);
      foldR2[k] = r2;
      ring = min(ring, foldR[k] / rf);
      if (k == 0) {
        first = found;
      }
      k++;
      parent = found;
    }
    SiResult res = SiResult(0.0, x, k, status, parent, first, -1, -1, ring);
    if (status == ${SPHERE_INVERSION_FOLD_POLE}) {
      return res;
    }
    int m = depth - k;
    // THE COVER: the folded seed, then each admissible generator's one-step
    // copy and depth-2 gap balls in one pass over the deduplicated wire.
    float best = -3.0e38;
    for (int i = 0; i < s; i++) {
      best = max(best, siMember(x, n + i));
    }
    float gd[${SURFACE_SPHERE_INVERSION_MAX_GENERATORS}];
    for (int i = 0; i < n; i++) {
      float di = length(x - siCenter(i));
      gd[i] = di;
      best = max(best, siRadius(i) - di);
    }
    int termJ = -1;
    int termGap = -1;
    if (best > 0.0) {
      for (int j = 0; j < n; j++) {
        bool isParent = j == parent;
        if (!isParent && m < 1) {
          continue;
        }
        float rj = siRadius(j);
        if (gd[j] - rj >= best) {
          continue;
        }
        int base = n + s + j * stride;
        float copy = gd[j] - rj;
        for (int i = 0; i < s; i++) {
          copy = max(copy, siMember(x, base + i));
        }
        float minGap = 3.0e38;
        int gapArg = 0;
        for (int i = 0; i + 1 < n; i++) {
          int e = base + s + i;
          float v = length(x - siCenter(e)) - siRadius(e);
          if (v < minGap) {
            minGap = v;
            gapArg = i;
          }
        }
        copy = max(copy, -minGap);
        if (copy < best) {
          best = copy;
          termJ = j;
          termGap = -1;
        }
        if (best <= 0.0) {
          break;
        }
        if ((isParent || m >= 2) && minGap < best) {
          best = minGap;
          termJ = j;
          termGap = gapArg;
        }
      }
    }
    // THE TRANSPORT, innermost first, then the absolute f32 slack. A return
    // <= 0 is the folded member signal, untransported, as on the CPU.
    float v = best;
    if (best > 0.0) {
      for (int i = k; i > 0; i--) {
        v = inversionDistanceLowerBound(foldR[i - 1], foldR2[i - 1], v);
      }
      v = max(0.0, v - slack);
    }
    res.d = v;
    res.termJ = termJ;
    res.termGap = termGap;
    return res;
  }

  // The winning term's word length (GENERATION).
  int siGeneration(SiResult res) {
    if (res.termJ < 0) {
      return res.k;
    }
    if (res.termGap < 0) {
      return res.k + 1;
    }
    return res.k + 2;
  }

  // The binding seed member of the winning intersection, else -1.
  int siSeedMember(SiResult res) {
    if (res.status == ${SPHERE_INVERSION_FOLD_POLE} || res.termGap >= 0) {
      return -1;
    }
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    vec3 x = res.x;
    int seedBase = n;
    float rest = -3.0e38;
    if (res.termJ < 0) {
      for (int i = 0; i < n; i++) {
        rest = max(rest, siRadius(i) - length(x - siCenter(i)));
      }
    } else {
      int j = res.termJ;
      seedBase = n + s + j * uSiCounts.w;
      rest = length(x - siCenter(j)) - siRadius(j);
      for (int i = 0; i + 1 < n; i++) {
        int e = seedBase + s + i;
        rest = max(rest, siRadius(e) - length(x - siCenter(e)));
      }
    }
    float seedMax = -3.0e38;
    int seedArg = -1;
    for (int i = 0; i < s; i++) {
      float v = siMember(x, seedBase + i);
      if (v > seedMax) {
        seedMax = v;
        seedArg = i;
      }
    }
    return (seedMax >= rest ? seedArg : -1);
  }

  float surfaceDE(vec3 p, float cutoff) {
    return siEstimate(p).d;
  }

  float surfaceDE(vec3 p) {
    return siEstimate(p).d;
  }

  /** Hit-shading overload, the WGSL core's surfaceDEHitInfo: firstChoice is
   * the GENERATION (main() colours it from uSiColor), trap = generation over
   * D + 2, rings = the fold's closest normalized radial approach, sheets =
   * the binding seed member (0 for a wall, gap ball or pole). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    SiResult res = siEstimate(p);
    int generation = siGeneration(res);
    int member = siSeedMember(res);
    firstChoice = generation;
    trap = clamp(float(generation) / float(uSiCounts.z + 2), 0.0, 1.0);
    rings = clamp(res.ring, 0.0, 1.0);
    sheets = member < 0 ? 0.0 : float(member + 1) / float(uSiCounts.y + 1);
    return res.d;
  }
`;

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
const foldProbeGlsl = (shadeDeWidth: number | null): string =>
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
const foldValueFormGlsl = (shadeDeWidth: number | null): string =>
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

/**
 * Assemble the fragment source for one shading-probe width, or for the
 * width each system's own define names (null, what ships);
 * `SURFACE_FOLD_BEAM_WIDTH` disables the probe and reproduces the
 * pre-probe source byte for byte. Exported for tests; the module ships
 * exactly one build (SURFACE_FRAGMENT below).
 */
export function buildSurfaceFragment(shadeDeWidth: number | null): string {
  return /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  const int MAX_MAPS = ${SURFACE_MAX_MAPS};
  const int GRID_SKIP_CAP = ${SURFACE_GRID_SKIP_CAP};
  /** Sphere-trace step budget per ray — a per-tier uniform: the preview
   * tier trades steps for frame rate on map-heavy systems whose DE cost
   * the depth clamp can't touch. Tracer-side only, like the loop caps
   * below — the DE bodies stay oracle-mirrored. */
  uniform int uMarchSteps;
  /** Penumbra shadow-ray step budget per hit (per-tier). */
  uniform int uShadowSteps;
  /** Ambient-occlusion probe count along the normal (per-tier). */
  uniform int uAoTaps;
  /** Absolute floor of the cone hit test, as a fraction of the bounding
   * radius (per-tier): the preview accepts coarser hits near the camera,
   * where uPixelEps * t degenerates. */
  uniform float uHitFloor;

  /** Inverse linear part per BASE map (uMapCount live slots; the rest are
   * stale/identity and never read). Kaleidoscope copies are swept, not
   * stored — see uSymOrder. */
  uniform mat3 uInvM[MAX_MAPS];
  /** Inverse translation per map: -inv(M_i) . t_i. */
  uniform vec3 uInvT[MAX_MAPS];
#if SURFACE_POST
  /** One homogeneous post-affine per slot. The same std140 block carries
   * inverse posts for IFS descent and forward posts for escape links; those
   * variants are mutually exclusive. Keeping this out of the default block
   * avoids 96 vectors at 24 maps — enough by itself to exceed WebGL2's
   * guaranteed 224 fragment-uniform vectors. */
  layout(std140) uniform SurfacePosts3 {
    mat4 uMapPost[MAX_MAPS];
    mat4 uLensPost;
  };
  vec3 applyMapPost(int slot, vec3 p) {
    return (uMapPost[slot] * vec4(p, 1.0)).xyz;
  }
  vec3 applyLensPost(vec3 p) {
    return (uLensPost * vec4(p, 1.0)).xyz;
  }
#endif
  /** Smallest singular value of each FORWARD map — the certified
   * contraction factor multiplied into the running scale product. */
  uniform float uSigmaMin[MAX_MAPS];
  /** sRGB 0..1 base color per map slot (keyed to base maps caller-side). */
  uniform vec3 uMapColor[MAX_MAPS];
#if SURFACE_SCHEDULE
  /** Finite B-prefix records occupy [uMapCount, uMapCount+uScheduleCount).
   * Inner level bounds occupy slots depth-1; depth >= uScheduleDepth clamps
   * to A's ordinary bound in the last live slot. The root remains the
   * classic uBoundCenter/uBoundingRadius/uEscapeRadius trio. */
  uniform int uScheduleCount;
  uniform int uScheduleDepth;
  uniform vec4 uScheduleBounds[${SURFACE_MAX_SCHEDULE_DEPTH}];
  uniform float uScheduleEscapeRadius[${SURFACE_MAX_SCHEDULE_DEPTH}];
#endif
#if SURFACE_CHAOS
  /** Reverse binary chi support. Entry current contains predecessor bit i
   * iff the forward point sampler can take i -> current. Six uvec4 lanes
   * cover the frozen 24-state cap without moving any classic uniform. */
  // Every 24-bit mask is exactly representable in fragment highp float.
  // Float arithmetic avoids a pathological dynamic-u32 shift in Mesa's
  // fragment compiler while preserving the same binary support test.
  uniform vec4 uChaosPredecessorMasks[6];
  /** Per-state certified balls for the descent's local frame (see
   * SurfaceDEMap.stateBoundCenter). Slot j is state j, matching
   * surfaceChaosChildState's slot-state identity; the build packs the
   * global ball into every slot when no per-component bounds exist, so
   * the arithmetic is identical for single-component systems. */
  uniform vec3 uStateCenter[${SURFACE_MAX_MAPS}];
  uniform float uStateRadius[${SURFACE_MAX_MAPS}];
  bool surfaceChaosAllows(int currentState, int predecessorState) {
    if (currentState < 0) return true;
    vec4 group = uChaosPredecessorMasks[currentState / 4];
    float mask = currentState % 4 == 0 ? group.x :
      (currentState % 4 == 1 ? group.y :
      (currentState % 4 == 2 ? group.z : group.w));
    float bit = exp2(float(predecessorState));
    return mod(floor(mask / bit), 2.0) >= 1.0;
  }
  int surfaceChaosChildState(int depth, int mapSlot) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return -1;
#endif
    return mapSlot;
  }
#endif
#if SURFACE_HIDDEN
  /** ROOT VISIBILITY (surface-de.ts's surfaceRootHides): one lane per
   * physical record slot, nonzero where that map or emitter is at opacity
   * 0. Such a record is skipped where it would be a chain's first A map
   * and admitted at every level below, so only its top-level piece goes. */
  uniform vec4 uRootHidden[${SURFACE_MAX_MAPS / 4}];
  bool surfaceSlotHidden(int slot) {
    return uRootHidden[slot / 4][slot % 4] != 0.0;
  }
  bool surfaceRootHides(int slot, int depth) {
#if SURFACE_SCHEDULE
    return depth == uScheduleDepth && surfaceSlotHidden(slot);
#else
    return depth == 0 && surfaceSlotHidden(slot);
#endif
  }
#endif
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
#endif
#if SURFACE_FINISH || SURFACE_PATTERN
  /** Per-map surface material, in surface-material-wire.ts's two wire
   * lanes (the ONE lane definition the WGSL shade stride shares): A =
   * (specular, shininess, metalness, reflect), B = (transmit,
   * reflectionTint, patternConfig, scale). Keyed to base maps like uMapColor and read at the shading
   * site through the hit's depth-0 map. Declared INSIDE the arm (the
   * SURFACE_BULB precedent), so an unfinished document's program pays no
   * bytes for them — and in this SHARED section rather than any other
   * arm, so every variant, the forward-orbit escape and bulb arms
   * included, can read them. */
  uniform vec4 uMapFinishA[MAX_MAPS];
  uniform vec4 uMapFinishB[MAX_MAPS];
#endif
#if SURFACE_PATTERN
  /** One calibration quartet per built DE/session, never repeated per map:
   * (ringsLow, ringsInvSpan, sheetsLow, sheetsInvSpan). The downstream
   * pattern-shading bead consumes it. */
  uniform vec4 uPatternCalibration;
#if SURFACE_SCHEDULE
  // The hit-info descent publishes the point after the finite B prefix;
  // pattern space begins there, while final lenses remain outside it.
  vec3 patternScheduleSource;
#endif
  /** The SURFACE_PATTERN shading arm's ONE shared body — the accepted V3
   * pattern arithmetic (surface-pattern-shade.ts), spliced by both GLSL
   * tracers so the 3D and 4D formula copies cannot drift. It reads no
   * uniforms directly: the call site in main() supplies the normalized
   * source hit, the hit's B lane, the per-DE calibration and the pixel
   * footprint. */
  ${surfacePatternShadeSource()}
#endif
#if SURFACE_FOLDS
  /** Fold-branch sweep, compiled in only for systems with pure-fold maps
   * (the SURFACE_FOLDS define; affine systems keep the ladder bodies
   * verbatim). Frontier width, from the oracle's measured
   * SURFACE_FOLD_BEAM_WIDTH. */
  const int FOLD_W = ${SURFACE_FOLD_BEAM_WIDTH};
  /** Per-map fold data + the orbit-trap coordinate uTrapIndex carries in
   * the affine variant (folded in here so the swap is uniform-budget
   * neutral): (foldKind 0..3, 1/w signed, |w|*sigmaMin, trapIndex). */
  uniform vec4 uFoldParams[MAX_MAPS];
  /** Per-map AUTHORED fold lengths: (minRadius, fixedRadius, boxLimit,
   * unused) — resolveFoldRadii's own output, the three numbers a document
   * carries. foldRadiiOf below re-derives the branch algebra from them,
   * so the wire stays checkable against the document by eye. The one new
   * per-map array this variant pays for; declared INSIDE the arm, so an
   * affine program is byte-identical to the pre-authored-lengths build. */
  uniform vec4 uFoldRadii[MAX_MAPS];
#else
  /** Per-slot palette coordinate in [0, 1] for the orbit trap
   * (CPU-precomputed from each slot's base-map index). */
  uniform float uTrapIndex[MAX_MAPS];
#endif
  uniform int uMapCount;
  /** Kaleidoscope sectors swept around every base map (>= 1). 1 leaves
   * the sweep a single pass with no rotation, which is what keeps
   * non-symmetric systems bit-identical to the pre-sweep tracer. */
  uniform int uSymOrder;
  /** Symmetry plane: 0 = yz, 1 = xz, 2 = xy (surface-de.ts's SYM_PLANE_CODE
   * — the pre-4D axis codes, renamed and not renumbered). */
  uniform int uSymPlane;
  /** cos/sin of ONE forward sector step 2*PI/uSymOrder. Sectors are walked
   * incrementally off this pair, so no per-sector transcendental — and no
   * order-sized uniform table the budget could not carry. */
  uniform vec2 uSymStep;
  /** Bounding-sphere radius R of the RAW attractor (pre final transform). */
  uniform float uBoundingRadius;
  /** Center of the raw attractor's bounding ball (the probe-fit
   * near-smallest enclosing ball when it beats the origin ball, else the
   * origin). Every attractor-sphere term below reads length(x -
   * uBoundCenter) - uBoundingRadius; u-space fold geometry and the
   * uVisibleRadius gates stay origin-anchored. The escape-time variant
   * never reads it (its uBoundingRadius is that mode's own
   * bailout radius). */
  uniform vec3 uBoundCenter;
  // Per-state local frame for the descent: slot j is state j under
  // SURFACE_CHAOS (surfaceChaosChildState's slot-state identity), with the
  // global ball packed into every slot when no per-component bounds exist.
  vec3 stateBoundCenter(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateCenter[state] : uBoundCenter;
#else
    return uBoundCenter;
#endif
  }
  float stateBoundRadius(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateRadius[state] : uBoundingRadius;
#else
    return uBoundingRadius;
#endif
  }
  /** Descent stops once the greedy image escapes this (2R): deeper
   * certificates cannot improve the min. */
  uniform float uEscapeRadius;
  /** Descent depth cap, sized CPU-side so the slowest contraction chain
   * resolves features below resolution. */
  uniform int uMaxDepth;
  /** March step multiplier in (0, 1]: 1 for conformal systems, smaller as
   * anisotropy grows (SurfaceEligibility.stepScale). */
  uniform float uStepScale;
  /** Radius bounding the VISIBLE set F(attractor) — the ray/sphere gate. */
  uniform float uVisibleRadius;
  /** Pre-inverted final-transform lens; identity / zero / 1 when absent. */
  uniform mat3 uFinalInvM;
  uniform vec3 uFinalInvT;
  uniform float uFinalSigmaMin;
#if SURFACE_SCHEDULE
  vec4 surfaceLevelBound(int depth) {
    if (depth <= 0) return vec4(uBoundCenter, uBoundingRadius);
    return uScheduleBounds[min(depth, uScheduleDepth) - 1];
  }
  float surfaceLevelEscape(int depth) {
    if (depth <= 0) return uEscapeRadius;
    return uScheduleEscapeRadius[min(depth, uScheduleDepth) - 1];
  }
  int surfaceLevelMapBegin(int depth) {
    return depth < uScheduleDepth ? uMapCount : 0;
  }
  int surfaceLevelMapEnd(int depth) {
    return depth < uScheduleDepth ? uMapCount + uScheduleCount : uMapCount;
  }
  int surfaceLevelSymOrder(int depth) {
    return depth < uScheduleDepth ? 1 : uSymOrder;
  }
#endif
  /** Pure-fold final lens: (foldKind, 1/w, |w|, sigmaMin of the lens's
   * affine part). Alive only under the SURFACE_FOLD_LENS define — the
   * wrapper past the descent bodies enumerates the fold's inverse
   * branches around the UNTOUCHED cores, and the uFinal* trio above is
   * packed IDENTITY so the cores run their no-lens arithmetic verbatim
   * (the oracle's descendLens / foldFinal split). */
  uniform vec4 uLensParams;
  uniform mat3 uLensInvM;
  uniform vec3 uLensInvT;
  /** The lens fold's AUTHORED lengths, uFoldRadii's per-map quartet for
   * the one map that is not in the array. Zero without a lens,
   * which the wrapper never reads. */
#if SURFACE_POST
  uniform vec4 uLensRadii;
#else
  uniform vec3 uLensRadii;
#endif
  /** Base-color source: 0 = by-transform (uMapColor), 1 = orbit-trap
   * palette, 2 = height ramp, 3 = radius ramp, 4 = orbit rings, 5 = orbit
   * sheets. Sources 1-5 sample uColorLUT. */
  uniform int uColorSource;
  /** Per-level decay of the orbit-trap blend weight (flam3's color
   * speed): 0.5 = the classic halving, 0 = pure depth-0 regions, 1 =
   * every level weighs the same. Read by the "palette" source only. */
  uniform float uColorSpeed;
  /** 256x1 RGBA ramp for sources 1-5, built CPU-side by color.ts's ONE
   * ramp definition and uploaded by the scene — no ramp math lands here. */
  uniform sampler2D uColorLUT;
  /** Unit vector pointing from surfaces TOWARD the light. */
  uniform vec3 uLightDir;
  uniform float uAmbient;
  uniform vec3 uCamPos;
  uniform mat4 uInvProjView;
  /** xyz = camera forward; w = enclosing-ball centre depth. */
  uniform vec4 uFocusPlane;
  uniform vec3 uBgTop;
  uniform vec3 uBgBottom;
  /** The backdrop's gradient SHAPE: 0 = linear (vertical ramp, the
   * shipped shape), 1 = radial (vignette). uBgCenter/uBgScale are the
   * radial branch's normalized-image centre and per-axis scale (see
   * fractal/background-shape.ts's backgroundRadialScale); linear ignores
   * both. Read by the shared backgroundShapeT body spliced in below. */
  uniform int uBgShape;
  uniform vec2 uBgCenter;
  uniform vec2 uBgScale;
  /** Depth-fog density multiplier: scales the traveled-distance term of
   * the fog blend below (main()'s float fog computation) — 1 is the fixed
   * fog it replaced, 0 (scene-set floor) fades it away entirely.
   * Scene-set, independent of the installed system — see scene.ts's
   * setFogDensity. */
  uniform float uFogDensity;
  /** Fog tint: what the depth fog blends toward is mix(background,
   * uFogTint, uFogTintStrength) — strength 0 (the default) is a bit-exact
   * identity, the pre-tint fog toward the
   * pixel's own backdrop color. scene.setFogTint keeps both current. */
  uniform vec3 uFogTint;
  uniform float uFogTintStrength;
  /** Environment-light strength: how far the light is tinted toward the
   * backdrop sampled along the shading normal. 0 is a bit-exact identity
   * — the neutral light it replaced. The tint multiplies the WHOLE lit
   * term, not just the ambient half: ambient-only was MEASURED invisible
   * even at strength 1 on both built-in backdrops (docs/
   * surface-glsl-tracers.md carries the numbers), because ambient is a
   * quarter of the light and this app's dark/haze stops are near the same
   * hue. Specular is deliberately left OUT of the product — the untinted
   * highlight is what keeps a strongly tinted render from reading
   * monochrome. */
  uniform float uEnvLight;
  /** The backdrop as a two-stop environment, normalized to its own max
   * channel so uEnvLight moves HUE and never brightness — which is what
   * lets the knob read at all against the near-black default backdrop,
   * where
   * an honest additive environment term would contribute nothing. */
  vec3 envTint(vec3 n) {
    vec3 e = mix(uBgBottom, uBgTop, n.y * 0.5 + 0.5);
    return mix(vec3(1.0), e / max(max(e.r, max(e.g, e.b)), 1.0e-4), uEnvLight);
  }
#if SURFACE_GROUND_PLANE
  uniform float uGroundY;
  uniform float uGroundFadeStart;
  uniform float uGroundFadeEnd;
  uniform float uGroundBallR;
  uniform vec3 uGroundBallC;
  uniform vec3 uGroundAlbedo;
  uniform int uGroundPattern;
  uniform float uGroundTileScale;
  uniform float uGroundEmission;
  /** The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's
   * packFloorPentagridUniforms): seed offset xy, rhombus scale, five family
   * normals xy, five phason shifts, the color-rule id, the palette's
   * a/b/c/d, grout. Present with every floor variant; read only by the
   * pattern-2 branch below. */
  uniform float uPentagridData[32];
  /** The ONE body both GLSL tracers and the WGSL compute kernel splice —
   * pentagridFloorAlbedoSource's GLSL emission, beside the checker branch
   * it dispatches against (the checker text stays inline). It sits here,
   * before the finish lighting block below, so that block's room body can
   * call it in the reflection path: GLSL needs declaration before use, and
   * the direct path (shadeGroundPlane below) and the reflection must
   * agree. */
${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}
#endif
#if SURFACE_FINISH
  /** The parametric lighting composition — fractal/surface-finish.ts's
   * ONE body template, emitted in the GLSL dialect (the WGSL shade entry
   * emits the same text in its own), so the three shader mirrors cannot
   * drift on the arithmetic. It reads uLightDir/uAmbient/uEnvLight and
   * the uBgTop/uBgBottom pair above, and at the classic lanes reproduces
   * the fixed formula in main()'s #else branch VALUE for value — never
   * byte for byte, which is why it is define-gated rather than shipped. */
  ${surfaceFinishShadeSource(SURFACE_FINISH_GLSL, true, true)}
#endif
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}
  /** Angular pixel footprint of the ACTIVE buffer (scene-set per frame):
   * sizes the shading probes (normal offsets, ray dither) to the pixels
   * actually being rendered. NOT the hit test's epsilon — see
   * uAcceptPixelEps. */
  uniform float uPixelEps;
  /** Angular pixel footprint of the FULL-RESOLUTION frame (the settle /
   * capture buffer), scene-set per frame and tier-INDEPENDENT: the
   * march's hit acceptance, the grid's no-hit proof, and the DE's cutoff
   * all run at max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor) in
   * EVERY tier. A tier may coarsen sampling, never acceptance: scaling
   * the acceptance epsilon with a preview's smaller buffer let it cross
   * the fold DE's loose-but-valid plateau band (fold-branch region floors
   * measure DE/D as low as 0.13 near fold faces, vs 0.6+ on affine
   * systems), which rendered entire box-face shells as crisp phantom
   * geometry on coarse rungs — solid faces the settle frame then erased,
   * except fold systems settle slowest, so the phantom was what users
   * actually saw. Pinning acceptance to the full-resolution epsilon makes
   * a preview unable to accept any hit the settle frame would reject;
   * measured on the phantom-face repro (CPU march emulation, 40-step
   * preview
   * budget): phantom hits 2 -> 0, hole cost 0.4-0.9% of true hits. */
  uniform float uAcceptPixelEps;
  /** Where inside its pixel THIS pass aims (the WebGL arm's
   * supersampling, the compute arm's shape in strip vocabulary). .xy is
   * the offset in UV, .zw the SAME offset in pixels; the scene derives
   * both from surface-compute.ts's subPixelSample, so the two engines
   * walk one R2 sequence. All zero is the pixel CENTRE, which is what
   * every single-pass trace writes — a preview, a thumbnail, an offline
   * force frame, and pass 0 of a supersampled settle — so the two reads
   * below add exactly 0.0 there and the frame is the pre-supersampling
   * frame value for value.
   *
   * TWO reads, deliberately. The ray's own UV moves (that is the sample),
   * and the march-start dither's hash takes the JITTERED pixel so passes
   * do not share a t offset — an identical dither under a moved ray would
   * correlate the banding it exists to break, and averaging would not
   * cancel it. The BACKGROUND gradient below reads the unjittered vUv on
   * purpose: it is a smooth ramp with nothing to alias, and it has to
   * agree with the seed the untraced strips still show. */
  uniform vec4 uPixelJitter;

  /** Empty-space-skipping grid, the CPU-built surface-grid.ts cube
   * uploaded as a 3D texture: each texel is a conservative distance floor
   * good for EVERY point of its cell (DE at the cell center minus the
   * cell's half-diagonal, f32-floored — see that module's validity
   * chain), 0 where no positive floor could be certified. NEAREST-sampled
   * so a lookup reads exactly the cell the point is in — interpolated
   * floors of NEIGHBOR cells would not be valid here. 0 while no grid has
   * arrived (uGridEnabled 0 keeps the
   * march off the placeholder anyway). */
  uniform sampler3D uGridTex;
  /** 1 / (2 * halfExtent) of the grid cube: world point -> texture
   * coordinate is p * uGridInvSpan + 0.5 (the cube is origin-centered,
   * like the traced sphere it covers). */
  uniform float uGridInvSpan;
  /** 1 once a grid for the ACTIVE system is uploaded, else 0 — and, in
   * balloon mode, 0 whenever the shell fails to clear the grid box (the
   * balloon's per-frame validity gate, setSurfaceGridEnabled's
   * write). */
  uniform float uGridEnabled;

  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outTraceLayer;

  /** RGB = coverage/fog/beta; A = signed CoC (focus 128, uncovered 255). */
  vec4 traceLayer(float coverage, float fog, float cameraDepth) {
    float beta = 1.0 - coverage +
      coverage * fog * (1.0 - uFogTintStrength);
    float coc = coverage > 0.0
      ? clamp(
          (cameraDepth - uFocusPlane.w) / max(uVisibleRadius, 1.0e-6),
          -1.0,
          1.0
        )
      : 1.0;
    float cocCode = (128.0 + 127.0 * coc) / 255.0;
    return vec4(coverage, fog, beta, cocCode);
  }

  /** Per-pixel dither for the march start so grazing rays don't band. */
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  /** One sector step of the kaleidoscope sweep (the oracle's stepSector):
   * turn a point BACKWARD by 2*PI/uSymOrder in the symmetry plane. That
   * is the transpose of the rotation copy k applies AFTER its base map, so
   * descending through the copy un-rotates first; transposing a single-plane
   * rotation flips the sign of sin alone, which is why one (cos, sin) pair
   * of the FORWARD step drives every sector. */
  vec3 stepSector(vec3 p) {
    float c = uSymStep.x;
    float s = uSymStep.y;
    if (uSymPlane == 0) {
      return vec3(p.x, c * p.y + s * p.z, -s * p.y + c * p.z);
    }
    if (uSymPlane == 1) {
      return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    }
    return vec3(c * p.x + s * p.y, -s * p.x + c * p.y, p.z);
  }

  /** The fold's three AUTHORED lengths, re-expressed in the branch
   * algebra's own terms — surface-de.ts's surfaceFoldRadii field for
   * field. The wire carries the lengths and this derives the rest, once
   * per map per descent level, outside a branch loop that runs up to 81
   * times; at the classic (0.5, 1, 1) every expression is exactly the
   * literal that shipped, so an unparameterized document traces
   * bit-identically. Declared unconditionally: the fold-lens wrapper
   * reads
   * it around an AFFINE core too, where SURFACE_FOLDS is 0. */
  struct FoldRadii {
    float wall;
    float wall2;
    float fixedR;
    float invFixedR;
    float fixedR2;
    float innerScale;
    float innerSigma;
    float outputR;
    float midMinR;
  };

  FoldRadii foldRadiiOf(vec3 f) {
    float mR = f.x;
    float fR = f.y;
    float fR2 = fR * fR;
    float mR2 = mR * mR;
    return FoldRadii(
      f.z,
      2.0 * f.z,
      fR,
      1.0 / fR,
      fR2,
      mR2 / fR2,
      fR2 / mR2,
      fR2 / mR,
      ${SPHEREFOLD_MID_MIN_R} * fR
    );
  }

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
#endif

  /**
   * Both surfaceDE overloads mirror estimateDistanceRefined in
   * src/fractal/surface-de.ts (the tested CPU oracle) — any change there
   * must land in BOTH bodies here, and vice versa. Width-4 BEAM
   * inverse-map descent (paired A/B chains, plus the rank-3/4 validity
   * slots; the CPU oracle's beamWidth is always 4 in production builds,
   * so the tracer hardcodes it): each level expands every live chain
   * through every map — every (kaleidoscope sector, base map) pair, swept
   * rather than stored — and ranks the four smallest-key candidates by
   * chainScale * (r - R) — the best two continue as the next A/B chains,
   * and ranks 3/4 continue as extra chains ONLY while their image stays
   * in-sphere, folding the same REFINED certificate below the moment they
   * escape instead — and folds every OTHER escaped candidate's REFINED
   * certificate (refinedCert above) into the running min — so surfaces
   * reachable through a shallower or second-nearest branch are never
   * overshot, and barely-escaped siblings no longer freeze the near-zero
   * plain bounds that false-hit as balloons — while chains A/B keep
   * refining down to their terminal last-value bound (folded PLAIN when a
   * chain escapes past uEscapeRadius or the depth cap ends the loop,
   * exactly as the oracle keeps them; validity chains fold no cap
   * terminal at all — see the promote comment below). Every refined fold
   * site carries the oracle's laziness guard: refinement can only RAISE a
   * certificate, so a fold whose PLAIN certificate already fails to beat
   * the running min is skipped whole — bit-exact, and it caps the inner
   * sweeps at the folds that actually advance the min. See the oracle
   * module's doc for the validity argument and the measured numbers. 1e30
   * stands in for Infinity (slot-occupancy tests use < 1e29): with sigma
   * products <= 1 and real distances O(1..10) it can never be confused
   * for a real bound. This plain overload is the workhorse (march,
   * normals, shadow, occlusion); the out-param overload below adds
   * hit-shading extras.
   *
   * EARLY-OUT CUTOFF, mirroring the oracle's cutoff parameter. The march
   * needs a HIT DECISION, not a distance, so it passes its own acceptance
   * epsilon and the descent stops as soon as the value it would return is
   * already below it. A cutoff of 0.0 — the zero-argument overload below,
   * every tap that needs the DISTANCE — is the full descent. Above the
   * cutoff the value is the full-descent one (early exits only ever
   * return BELOW it, so step lengths never drift); below it, the full
   * descent would have landed below too, so the hit verdict is identical.
   * Both rest on best only ever FALLING, and on the exits testing it only
   * after a fold has SETTLED it — refined, here — never on the raw plain
   * certificate that gates the fold. Exiting on the latter would re-open
   * the balloon ghosts refinement exists to kill: a barely-escaped
   * sibling dips under the epsilon, the full descent lifts it back above.
   *
   * SPHERE FLOOR, mirroring the oracle's own unconditional exit. Once
   * best falls to or below sphereBound the return is already pinned at
   * sphereBound * uFinalSigmaMin — the epilogue clamps through max(best,
   * sphereBound), and best only ever falls, so no later fold can lift the
   * clamp back off sphereBound. The descent therefore exits the instant
   * best <= sphereBound, unconditionally — no cutoff involved. Unlike the
   * cutoff exit above, this one is value-exact for EVERY caller,
   * including a cutoff of 0.0 (the zero-argument overload below): it
   * returns the full-descent value bit-for-bit, always. Live on
   * anisotropic maps (certificates lose a sigmaMin/sigmaMax factor per
   * level and dip under the floor); provably dead on isotropic
   * invariant-ball maps, where certificates never dip (see the oracle's
   * paragraph).
   *
   * FOLD SYSTEMS compile the WIDE-FRONTIER variant instead — the oracle's
   * descendFold, selected by the SURFACE_FOLDS define at system-set time
   * so the affine ladder text above stays byte-for-byte what shipped: a
   * FOLD_W-slot frontier replaces the four ladder slots (fold maps spawn
   * 27/3/81 branch candidates and whole sets stay in-sphere at once),
   * every candidate carries a REGION FLOOR (the strongest scale * |w| *
   * regionDist certificate of its branch history) that its keys,
   * certificates and cap terminals are raised to, tuples dropped off the
   * frontier fold their floor (the drop-fold rule — validity at any
   * width), and candidates whose floor already reaches the running min
   * are pruned outright. Two deliberate departures from the affine
   * variant's shape, both forced by real drivers (Mesa on Iris Xe died
   * compiling the first cut — linkProgram stall, empty info log, lost
   * context): the frontier is stored UNSORTED with a tracked worst slot
   * (one indexed write + a fixed-bound read-only rescan, where the sorted
   * insert-shift's data-dependent chains killed the compiler), and the
   * variant marches the oracle's refine=false path — PLAIN certificates,
   * no refinedCert at all (see the fold refinedCert note above: on fold
   * systems the region floors carry the ghost-killing, and base is the
   * production estimator the harness gates). See descendFold's doc for
   * the measured numbers.
   */
#if SURFACE_BALLOON
// The balloon inverted-union scene. The wrapper at the bottom of this
// file composes fractal/balloon-de.ts's estimateBalloonDistance over the
// compiled variant's public DE — this rename points every variant's
// public definitions at surfaceDEFractal so the wrapper can own the
// public names, the SURFACE_FOLD_LENS idiom one level further out.
// uBalloon* are packed by setSurfaceBalloon from buildBalloon's
// convention: center + MARGINED rho (the bound's divisor), R in world
// units, uBalloonFar = BALLOON_FAR_CAP_RHO * raw ball radius.
uniform vec3 uBalloonCenter;
uniform float uBalloonR;
uniform float uBalloonRho;
uniform float uBalloonFar;
// The echo's own tint, packed by packSurfaceBalloonTint: mixed into the
// BASE COLOUR of a shell hit, before lighting, so the shell still shades
// as geometry and the specular stays untinted — the envTint precedent.
// Declared inside this arm, the SURFACE_BULB precedent: no other variant
// pays these bytes. Strength 0 is the default and mix(x, y, 0.0) == x
// exactly, so an unset tint is today's frame byte for byte.
uniform vec3 uBalloonTint;
uniform float uBalloonTintStrength;
// Independent balloon gradient. Disabled is explicit inherit: the shell
// keeps the already-resolved base colour and performs no texture lookup.
uniform sampler2D uBalloonColorLUT;
uniform float uBalloonPaletteEnabled;
#define surfaceDE surfaceDEFractal
#endif
#if SURFACE_SPHERE_INVERSION
${sphereInversionArmGlsl()}
#else
#if SURFACE_ESCAPE
  /** Escape-time render, a LIST: the FORWARD affine (M, t) of every CHAIN
   * LINK and its (kind, w, |w|·sigma_max(M), unused) quartet, uMapCount
   * slots live — the document's own transform list IS the formula
   * sequence (escape-de.ts's THE TRANSFORM LIST IS THE SEQUENCE).
   * Declared INSIDE the arm, the SURFACE_BULB precedent: an array per
   * link is the one uniform block the descent variants would pay real
   * EMITTED bytes for (uniforms are live tokens; they survive the strip)
   * and could never read. t is the PRE-fold offset; the per-iteration offset is the
   * query point (the Mandelbrot form). kind is escape-de.ts's
   * EscapeLinkKind — the three folds, plus the two POWER maps at 4 and 5.
   * BOTH TAILS ARE STILL UNUSED (uEscParams[i].w and uEscRadii[i].w): the
   * one flag this wire has gained since rides uEscLogForm below instead,
   * because it is one number per CHAIN and not
   * one per link. */
  uniform mat3 uEscM[MAX_MAPS];
  uniform vec3 uEscT[MAX_MAPS];
  uniform vec4 uEscParams[MAX_MAPS];
  /** Each LINK's own fold lengths, SQUARED for the sphere pair:
   * (minRadius^2, fixedRadius^2, boxLimit, unused), which is the form
   * EscapeLink keeps and the form fR2/clamp(r2, mR2, fR2) wants. A chain
   * may hold a different apparatus per link, so this is per-slot like the
   * three above and not a single uniform. */
  uniform vec4 uEscRadii[MAX_MAPS];
  /** Read the terminal radius through the Boettcher/Green's form 0.5*r*ln
   * r / dr (1) or the fold family's linear r / dr (0) —
   * EscapeDE.logEstimate, which is true exactly when some link is a POWER
   * map. A chain-level flag and not a per-link one: the estimate is read
   * once, after the orbit, and making it depend on WHICH link happened to
   * terminate would put a 1.4x step across every boundary between the two
   * (the multiplier 0.5*ln r is continuous in r; a per-link switch would
   * not be). This is the flag the block above once reserved a params tail
   * for — a scalar instead, since a per-link slot is the wrong shape for
   * one number per chain (the WGSL kernel, whose params block has no
   * scalars to spare, does
   * ride that tail). */
  uniform int uEscLogForm;

  /** The CHAIN TWIST's pre-composed isometry — twist.ts's block, the
   * shared vocabulary the twisted Menger family reads — as the orbit
   * applies it: v <- R(f(v) + q + off) at EVERY link (escape-de.ts's
   * CHAIN TWIST paragraph). uEscTwistM rows + uEscTwistB in q <- R q + b
   * form (b = R·off), uEscTwist the on-flag; the per-eval anchor
   * R·q + twistB is folded into the bodies at runtime from these (the
   * CPU hoists it once per query, and so do the bodies below). One set
   * per CHAIN — the twist is chain-level, like uEscLogForm — declared
   * INSIDE the arm so no other variant pays the bytes. Flag 0 runs the
   * untwisted line verbatim, and the uploader fills identity/zero rows
   * then, so the uniforms never carry an uninitialized word. */
  uniform int uEscTwist;
  uniform mat3 uEscTwistM;
  uniform vec3 uEscTwistB;

#if SURFACE_SHAPE_TRAP
  /** The shape trap's LIVE pose/mode quantities (escape-de.ts's
   * resolveShapeTrap fields; the shape GEOMETRY is baked below at
   * resolve time, the WGSL core's create-time decision). uTrapPose is
   * (position.xyz, invScale); uTrapParams is (mode, threshold, fade,
   * unused) — the same value set as the WGSL trapP lane in this arm's own
   * idiom. Declared INSIDE the arm, the uBulb* precedent: no other
   * variant pays these bytes. */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
#if SURFACE_TRAP_GEOMETRY
  /** Inclusive zero-based post-link levels whose posed SDF joins the
   * escape set. Geometry is a resolved arm so color-only traps keep their
   * shipped source and arithmetic byte for byte. */
  uniform ivec2 uTrapGeometryLevels;
#endif
//__SURFACE_TRAP_SDF__
#if SURFACE_TRAP_GEOMETRY
  /** The one pose/SDF evaluation shared by geometry and color in the
   * hit-info orbit. The similarity's value factor is restored only at the
   * geometry use site by dividing through invScale. */
  float trapLocalSdf(vec3 pOrbit) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl);
  }
  float trapCandidateFromLocal(float localSdf, int stepIdx) {
    return localSdf * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#else
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#endif
  /** escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
   * approach; threshold mode sweeps the first crossing over
   * [0, threshold] and reads 1.0 when nothing crossed (the resolver
   * floors the threshold, so the division is total). */
  float trapValue(float best, float cross) {
    if (uTrapParams.x < 0.5) {
      return clamp(best, 0.0, 1.0);
    }
    if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
      return 1.0;
    }
    return clamp(cross / uTrapParams.y, 0.0, 1.0);
  }

#endif
  /** escape-de.ts's foldQueryIntoSector — the kaleidoscope as a
   * QUERY-SPACE wedge fold, applied ONCE before the orbit (never inside
   * it: the escape set of v <- F(v) + p inherits a rotation only when F
   * commutes with it, which no added rotation arranges). The fold is
   * DIHEDRAL, rotations AND mirrors, and that is forced rather than
   * chosen — the cyclic fold the chaos game uses JUMPS across sector
   * seams, and a discontinuous map has no Lipschitz bound at all, so the
   * estimate would certify empty balls straight through the seam. g is
   * 1-Lipschitz and an isometry per sector, so the orbit is seeded AND
   * offset by g(p), the rendered set is exactly g^-1(M), and neither the
   * marching ball nor dr's "+ 1" needs a new term (the oracle's module
   * doc carries the argument). uSymOrder <= 1 returns the point
   * untouched, which is what keeps an unsymmetrised document
   * bit-identical to the pre-kaleidoscope escape arm's. Plane codes are
   * surface-de.ts's SYM_PLANE_CODE (0 = yz, 1 = xz, 2 = xy), and the two
   * axes per plane are the oracle's own ia/ib. Landing exactly on a
   * sector boundary is consistent either way a round() breaks the tie
   * (the two roundings differ by a reflection the mirror then undoes), so
   * GLSL's implementation-defined
   * half-way rule costs nothing here. */
  vec3 foldQuerySector(vec3 p) {
    if (uSymOrder <= 1) {
      return p;
    }
    float a = uSymPlane == 0 ? p.y : p.x;
    float b = uSymPlane == 2 ? p.y : p.z;
    float sector = 6.283185307179586 / float(uSymOrder);
    // Rotate BACK by the nearest whole sector, then mirror across the
    // first axis: a composition of half-space reflections, hence the
    // reflection group's fundamental-domain retraction.
    float turn = round(atan(b, a) / sector) * sector;
    float c = cos(turn);
    float s = sin(turn);
    float fa = a * c + b * s;
    float fb = abs(b * c - a * s);
    if (uSymPlane == 0) {
      return vec3(p.x, fa, fb);
    }
    if (uSymPlane == 1) {
      return vec3(fa, p.y, fb);
    }
    return vec3(fa, fb, p.z);
  }

  /** The SURFACE_BULB arm's bulbPow8, duplicated CHARACTER FOR CHARACTER:
   * the two forward-orbit arms are ALTERNATIVES — each replaces the
   * descent bodies wholesale, so surfaceFragmentFor refuses the pair and
   * neither can see a definition emitted inside the other — and a chain
   * LINK of kind 4 needs this map. Both mirror variations.ts's
   * triplexPow8, which is the definition; the test that
   * diffs the two arms' bodies is what keeps this copy honest. */
  vec3 bulbPow8(vec3 y, float r2) {
    float a = y.x * y.x + y.y * y.y;
    float z2 = y.z * y.z;
    float r4 = r2 * r2;
    float vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 +
      160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
    float s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 +
      80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
    float rho = sqrt(a);
    float inv = rho > 0.0 ? 1.0 / rho : 0.0;
    float u1 = y.x * inv;
    float v1 = y.y * inv;
    float u2 = u1 * u1 - v1 * v1;
    float v2 = 2.0 * u1 * v1;
    float u4 = u2 * u2 - v2 * v2;
    float v4 = 2.0 * u2 * v2;
    float u8 = u4 * u4 - v4 * v4;
    float v8 = 2.0 * u4 * v4;
    return vec3(rho * s * u8, rho * s * v8, vz);
  }

  /**
   * Escape-time fold DE, CYCLING through the chain, mirroring
   * escape-de.ts's estimateEscapeDistance: iterate the chain's fold maps
   * FORWARD from the query with ONE shared scalar running derivative (the
   * Buddhi/Rrrola Mandelbox form), DE = |v| / dr. This variant REPLACES
   * the inverse-descent bodies wholesale — the whole #else arm below is
   * not compiled — and it is phone-cheap: ~30 branchless folds per link
   * per evaluation, no frontier, no branches. cutoff is accepted for
   * signature parity and ignored: the loop is fixed-cost, so the full
   * value is always returned, trivially satisfying the cutoff contract
   * (every return IS the cutoff-0 result).
   *
   * CYCLING, NOT CHAINING (the oracle's measured verdict):
   * Mandelbulber2's seq->GetSequence(i) — step i applies link i mod n,
   * with "+ q" and the bailout test after EACH link, never after all n
   * (chaining lets n folds compound between derivative floors and fattens
   * the set to 37.1% of the bailout ball at six links against cycling's
   * 0.2%, which is the "object WAS its own bounding sphere" defect the
   * Mandelbrot form fixed, returning). A PASS is one full cycle, so the
   * loop runs uMaxDepth * uMapCount single- link steps and uMaxDepth
   * keeps meaning "how many times is each link applied" at any chain
   * length — the preview tier's depth clamp included.
   */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
    // The CHAIN TWIST's per-eval anchor — R·q + b — hoisted out of the
    // loop so a step pays one mat-vec and one add, the CPU oracle's own
    // factoring (escape-de.ts's CHAIN TWIST paragraph). Flag 0 skips it.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    for (int i = 0; i < steps; i++) {
      // The ORBIT BAILOUT, not the marching ball: the set is defined by
      // the orbit staying inside ESCAPE_TIME_RADIUS, while
      // uBoundingRadius is the QUERY-space ball the tracer enters/exits
      // against — grown by the chain twist's offset length, so it cannot
      // double as this test (escape-de.ts's MARCHING BALL paragraph; the
      // WGSL core's value body reads the same lane).
      if (r > uEscapeRadius) {
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // CPU orbit's rule.
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The Mandelbrot form's offset — the QUERY POINT (folded before
      // the orbit), not the document's t (which stays the pre-fold offset
      // inside y above). The CHAIN TWIST wraps the whole sum —
      // v <- R(f(v) + q + off) — reading the twist's rows + offset with
      // the anchor hoisted above; the untwisted else is the original
      // line, verbatim.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      // EVERY LINK CONTRIBUTES ITS OWN FACTOR to the one shared dr, and
      // the "+ 1" — the per-link offset's own derivative — floors it once
      // per link rather than once per pass.
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
#if SURFACE_TRAP_GEOMETRY
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        float tLocal = trapLocalSdf(v);
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the classic escape-time
   * extras — trap is the CONTINUOUS escape fraction (the canonical Mandelbox palette
   * coordinate), rings/sheets are the orbit's closest radial / y-plane
   * approaches, the same trap vocabulary the IFS variants feed the shared
   * color sources. firstChoice is always 0 (a forward orbit chooses no
   * map — a chain applies every link in turn). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
#if SURFACE_SHAPE_TRAP
    out float sheets,
    out float shapeTrap
#else
    out float sheets
#endif
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
    int escapedAt = steps;
    // The CHAIN TWIST's per-eval anchor — the value form's hoist.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    // The growth factor of the link whose application produced the current
    // r — the head link's until a step has run, so a one-link document
    // reads uEscParams[0].z at every step exactly as it did before the
    // chain landed.
    float growth = uEscParams[0].z;
    // And its DEGREE, 0 until a step has run — which is also what a FOLD
    // leaves here, so a fold-only chain reads the constant-factor arm
    // below at every step exactly as it did before.
    float lastPower = 0.0;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
#endif
    for (int i = 0; i < steps; i++) {
      // The HIT-INFO orbit iterates to the GROWN ball, not the bailout —
      // its rings/sheets/escFrac read uBoundingRadius below and the
      // WGSL hit-info and the CPU carrier sample test the same ball (the
      // value form's ORBIT BAILOUT comment names the split).
      if (r > uBoundingRadius) {
        escapedAt = i;
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // value form's rule above (hit-info shares the orbit's arithmetic).
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The CHAIN TWIST wraps the whole sum, exactly as the value body
      // applies it — the hit-info colors what the value body's geometry
      // drew.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
      growth = prm.z;
      // The DEGREE of the link that produced this r — 0 for a fold, which
      // is asymptotically affine and has no exponent to multiply.
      lastPower = kind == 4 ? 8.0 : (kind == 5 ? 2.0 : 0.0);
      rings = min(rings, r / uBoundingRadius);
      sheets = min(sheets, abs(v.y) / uBoundingRadius);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
#if SURFACE_TRAP_GEOMETRY
      float tLocal = trapLocalSdf(v);
      float tCand = trapCandidateFromLocal(tLocal, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#else
      float tCand = trapCandidate(v, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
    // The CONTINUOUS escape count, not the raw integer. escapedAt is a
    // step function of position, so a palette over it lands adjacent
    // pixels on unrelated colours — confetti, and the more so the finer
    // the structure. Invisible while the escape set was a blob (one
    // iteration count everywhere = one flat colour); the real Mandelbox
    // shows it at once. The orbit leaves the bailout ball by a factor of
    // about growth per step, so how far PAST the radius it landed says
    // where between two counts it really crossed: n -
    // log(r/R)/log(growth). Guarded on having escaped at all (a bounded
    // orbit has r <= R, which would add rather than subtract) and on a
    // growth rate above 1 (below it nothing escapes, and log would flip
    // the sign).
    //
    // The denominator is uMaxDepth, NOT the step budget uMaxDepth * n.
    // escapedAt counts SINGLE-LINK steps and an orbit escapes after a
    // handful of them however long the chain is, so a denominator that
    // multiplies by the link count shrank the reachable slice of the ramp
    // with every link added and a chain painted in the bottom of its
    // palette. The pass budget is chain-length-INVARIANT, which is what a
    // colour coordinate wants; at n = 1 the two are the same expression,
    // so every shipped single-map object renders unchanged, and
    // SURFACE_BULB below has always normalized this way.
    //
    // MEASURED TWICE, by two populations that disagree about the size of
    // the win — recorded together, because the difference is the honest
    // part. Trap [p05 p50 p95]:
    //
    // (a) 20k near-boundary exterior samples per system, drawn uniformly in
    //     the bailout ball and kept where |DE| < 0.02 — the whole surface,
    //     pose-free. Unmoved by the set-extent correction (it never fits
    //     a marching ball), but NOT reproducible from any harness in the
    //     repo either, so read it as a dated record rather than a
    //     re-runnable figure:
    //       mandelboxClassic  1 link  was [0.152 0.291 0.832]  0.9% clamped
    //                                 now  IDENTICAL (same expression)
    //       foldChain         2       was [0.108 0.180 0.716]
    //                                 now [0.216 0.360 1.000] 12.2% clamped
    //       foldChainBoulder  3       was [0.071 0.110 0.575]
    //                                 now [0.214 0.331 1.000] 12.2% clamped
    //       that chain twice  6       was [0.036 0.056 0.439]
    //                                 now [0.215 0.333 1.000] 15.8% clamped
    //
    // (b) chain-speckle.harness.ts's own fixtures, sampled at the PIXELS a
    //     camera actually hits from its pose. TWO READINGS, because that
    //     sheet's marching ball moved under it (the set-extent
    //     correction: fitMarchRadius used to threshold a distance estimate
    //     on a grid, read high, and therefore drew these objects smaller
    //     than they are). The pair from before that correction is what
    //     established the CLAIM:
    //       1 link  was [0.125 0.230 0.757]  now IDENTICAL, 3.99% clamped
    //       2 links was [0.083 0.132 0.313]  now [0.166 0.265 0.626], 1.9%
    //       6 links was [0.043 0.072 0.205]  now [0.256 0.431 1.000], 8.6%
    //     and this is what a run prints TODAY, at the corrected framing —
    //     the sheet computes the clamp share itself now rather than
    //     leaving it to be quoted from a run nobody can repeat:
    //       1 link  [0.149 0.259 1.000]   6.78% clamped
    //       2 links [0.228 0.430 1.000]  10.59%
    //       6 links [0.317 0.710 1.000]  31.44%
    //
    // WHAT BOTH AGREE ON, and it is the claim: n = 1 is unchanged to the
    // bit, and the SYSTEMATIC per-link collapse is gone. The old medians
    // fell by roughly half with every link or two — 0.291/0.180/0.110/0.056
    // in (a), 0.230/0.132/0.072 in (b) — which is the defect, because it
    // tracked the link count rather than the fractal.
    //
    // WHAT THEY DISAGREE ON: whether the result is FLAT in chain length.
    // In (a) two, three and six links land within 0.03 of each other; in
    // (b) six links lands at 1.9x the single map's median and pins its p95
    // at the clamp. Different systems, different populations, so "flat" is
    // not a property this normalizer has — what it has is the absence of a
    // per-link trend. Where a given chain lands is the chain's business.
    //
    // The disclosed cost is the clamp, and the correction moved it UPWARD:
    // 6.78 / 10.59 / 31.44% of the pixels a camera actually hits at one /
    // two / six links (b), up to 15.8% over the whole surface (a). This
    // comment used to read "1.9-8.6% ... at six links (a); ... whole
    // surface (b)", which was wrong three ways at once — the two
    // population labels were swapped against the lists above, 1.9% is the
    // TWO-link row rather than anything at six, and the pixel figures
    // predate the marching-ball correction, which is what moved them. A
    // smaller object inside a larger frame spends its hit pixels on the
    // SILHOUETTE, where orbits escape early; the corrected frame fills
    // with interior pixels whose orbits survive the budget, so the clamp
    // share rose with everything else in that sheet.
    //
    // The longest-surviving orbits — the deepest creases — share the
    // ramp's top with the never-escaped ones. A better trade than the
    // whole object sharing its bottom, and the number to beat if anyone
    // revisits this with a normalizer that does not clamp. Two measured
    // mitigations from the same run: the RAW integer count clamps the
    // identical pixels (6.78 / 10.61 / 31.44%), so this is the
    // coordinate's own saturation and not something the continuous
    // smoothing introduced; and box-averaged over 16 sub-samples the rows
    // read 0.16 / 0.00 / 0.00%, so the flat top-of-ramp PATCHES are a
    // one-sample artifact rather than regions of the object. Read that
    // second one as DIRECTIONAL: it averages the TRAP over 16 sub-samples
    // where the supersampled settle averages the shaded COLOUR over 8, so
    // the shipped settle lands somewhere short of it. Averaging a pinned
    // sample with an unpinned one does not recover what the clamp
    // discarded either way — but it is not a third of the object painted
    // one colour.
    //
    // A SECOND INTERPOLANT, because which one reads the terminal radius
    // depends on the link that PRODUCED it. A fold grows by a constant
    // factor, so the ratio of logs linearises it; a power map multiplies
    // the exponent, so the count is log(log r / log R) / log d — the
    // SURFACE_BULB arm's own expression, with the link's degree in place
    // of its 8. Single-form was worse than merely imprecise on a power
    // link: a pre-scaled one routinely has growth = |w|*sigma_max BELOW 1,
    // so the guard fired, escFrac fell to 0 and the trap degenerated to
    // the raw integer step function this whole comment exists to have
    // removed — the palette confetti, through the back door.
    //
    // AND IT IS PER-TERMINATING-LINK WHERE THE ESTIMATE FORM (uEscLogForm)
    // IS PER-CHAIN, which reads as a contradiction until you ask what each
    // one is a function of. The estimate's multiplier 0.5*ln r is
    // CONTINUOUS in r, so choosing it per link would put a 1.4x step
    // across every boundary between the two — hence one number for the
    // whole chain. The escape count is a COUNT, and the link that carried
    // the orbit out of the ball is the one whose growth law says how far
    // past it the orbit landed. A chain holding both kinds terminates on
    // either, so a chain-level choice here would paint half its own orbits
    // with the wrong law.
    float escFrac = 0.0;
    if (escapedAt < steps) {
      if (lastPower > 1.0) {
        escFrac = clamp(log(log(r) / log(uBoundingRadius)) / log(lastPower), 0.0, 1.0);
      } else if (growth > 1.0) {
        escFrac = clamp(log(r / uBoundingRadius) / log(growth), 0.0, 1.0);
      }
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }
#else
#if SURFACE_BULB
  /** Mandelbulb render: the FORWARD affine (M, t) of the single
   * triplex-power map and (sigma_max(M), bailout, twistFlag, unused).
   * Declared INSIDE the arm, unlike the escape variant's uEsc* trio: the
   * other variants would pay these EMITTED bytes (uniforms are live
   * tokens; they survive the strip) for uniforms they can never read. t is the PRE-power
   * offset, a live deformation knob with the textbook Mandelbulb at t =
   * 0; the per-iteration offset is derived from the query point (the
   * Mandelbrot form). The BAILOUT rides .y because it is the ORBIT's
   * ball, which — unlike the escape mode's — is NOT uBoundingRadius:
   * that stays the query-space marching ball. The twist's flag rides .z,
   * a lane packed 0 when absent (the flag-lane lesson's own rule); the
   * twist's composed pair rides the two uniforms beside, the WGSL bulb
   * core's final-transform ballast one render mode over. */
  uniform mat3 uBulbM;
  uniform vec3 uBulbT;
  uniform vec4 uBulbParams;
  /** The chain twist's composed step affine (bulb-de.ts's CHAIN TWIST
   * paragraph): the step matrix m' = M·R and the constant c0 = M·twistB +
   * t, so the twisted orbit is the shipped loop with the step's matrix
   * and offset swapped. */
  uniform mat3 uBulbTwistM;
  uniform vec3 uBulbTwistC;
  bool uBulbTwistFlag() {
    return uBulbParams.z != 0.0;
  }

#if SURFACE_SHAPE_TRAP
  /** The shape trap's live quantities — the SURFACE_ESCAPE arm's trio
   * character for character (the two forward arms are ALTERNATIVES, so
   * neither can see a definition emitted inside the other; the test that
   * diffs the two arms' bodies keeps the copies honest). */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
//__SURFACE_TRAP_SDF__
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
  /** escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
   * approach; threshold mode sweeps the first crossing over
   * [0, threshold] and reads 1.0 when nothing crossed (the resolver
   * floors the threshold, so the division is total). */
  float trapValue(float best, float cross) {
    if (uTrapParams.x < 0.5) {
      return clamp(best, 0.0, 1.0);
    }
    if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
      return 1.0;
    }
    return clamp(cross / uTrapParams.y, 0.0, 1.0);
  }

#endif
  /** variations.ts's triplexPow8 — the White/Nylander 8th power in its
   * trig-free form: Chebyshev T8/U7 for the polar angle, three complex
   * squarings (de Moivre) for the azimuth, no transcendentals at all. The
   * power is BAKED IN: triplex multiplication is not associative, so p^8
   * is not ((p^2)^2)^2 (they disagree on 48.8% of queries) and every
   * power needs its own closed form — see bulb-de.ts's BULB_POWER doc.
   * r2 is passed in because every caller already has it. */
  vec3 bulbPow8(vec3 y, float r2) {
    float a = y.x * y.x + y.y * y.y;
    float z2 = y.z * y.z;
    float r4 = r2 * r2;
    float vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 +
      160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
    float s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 +
      80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
    float rho = sqrt(a);
    float inv = rho > 0.0 ? 1.0 / rho : 0.0;
    float u1 = y.x * inv;
    float v1 = y.y * inv;
    float u2 = u1 * u1 - v1 * v1;
    float v2 = 2.0 * u1 * v1;
    float u4 = u2 * u2 - v2 * v2;
    float v4 = 2.0 * u2 * v2;
    float u8 = u4 * u4 - v4 * v4;
    float v8 = 2.0 * u4 * v4;
    return vec3(rho * s * u8, rho * s * v8, vz);
  }

  /**
   * Mandelbulb DE, mirroring bulb-de.ts's estimateBulbDistance: iterate
   * the single triplex-power map FORWARD from y_0 = M p + t with a scalar
   * running derivative, and read the Boettcher log estimate 0.5 * |y| *
   * ln|y| / dr off |y| — the PRE-power vector, never the post-power one
   * (the oracle's WHICH VECTOR THE ESTIMATE READS paragraph; mixing the
   * two silently renders a different object). This variant REPLACES the
   * inverse-descent bodies wholesale, exactly as SURFACE_ESCAPE does, and
   * is cheaper than that one: uMaxDepth (16 full, preview-clamped)
   * branchless iterations per evaluation, no frontier, no branches.
   * cutoff is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    // y_0 = M p + t — the point the power is applied to, and the
    // Mandelbrot form's per-iteration offset in y space. Under a twist
    // this stays the SEED; the per-step affine below swaps.
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine: (M, y_0) untwisted;
    // (m' = M·R, m'·p + c0) twisted — the flag packed 0 when absent, so
    // the branchless line below is the shipped orbit byte for byte.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    // dr bounds |d y_n / d p|, so it starts at |M| rather than 1.
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        break;
      }
      // 8*r^7 is the triplex power's radial/polar stretch, then M's
      // operator norm, then the offset's own derivative — the last term
      // also FLOORS dr at sigma, which is load-bearing wherever |y| < 1
      // (most of the interior: 8*r^7 SHRINKS there, and an unfloored dr
      // would return a distance vastly larger than the query's own
      // radius).
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
    }
    // ln|y| goes NEGATIVE below |y| = 1, which a converging orbit reaches,
    // and a negative estimate would march the tracer BACKWARDS. Returning
    // 0 there is the inside signal and is safe in the direction a sphere
    // tracer needs.
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the escape family's
   * extras — trap is the CONTINUOUS escape count, rings/sheets the
   * orbit's closest radial / y-plane approaches, normalized by the
   * ORBIT's own ball (the bailout) rather than the query-space marching
   * radius. firstChoice is always 0 (one map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
#if SURFACE_SHAPE_TRAP
    out float sheets,
    out float shapeTrap
#else
    out float sheets
#endif
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine, the value body's branch term for
    // term — the hit-info colors what the value body's geometry drew.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    int escapedAt = uMaxDepth;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#endif
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        escapedAt = i;
        break;
      }
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
      rings = min(rings, r / bail);
      sheets = min(sheets, abs(y.y) / bail);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
      float tCand = trapCandidate(y, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
    }
    // The CONTINUOUS escape count, the escape arm's escFrac one map
    // family over — and NOT its formula. There the orbit leaves the
    // bailout ball by a roughly constant FACTOR per step, so how far past
    // the radius it landed is log(r/R)/log(growth); here the radius is
    // raised to the POWER n each step (r -> r^n up to the affine part),
    // so iterating once more takes log r to n*log r and the fraction is
    // the classic smooth iteration count log(log r / log R)/log n — 0
    // when the orbit lands exactly on the ball, 1 when it lands where one
    // more step from the ball would have put it. Guarded on having
    // escaped at all (a bounded orbit has r <= bail, whose log-ratio is
    // below 1 and whose log would flip the sign) and on a bailout above 1
    // (BULB_BAILOUT_FLOOR is 4, so log(bail) is comfortably positive).
    float escFrac = 0.0;
    if (escapedAt < uMaxDepth && bail > 1.0) {
      escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }
#else

#if SURFACE_MENGER
  /** Menger carve render: the construction's own twist — one mat3, one
   * offset, the (levels, twistFlag, unused, unused) word. Declared INSIDE
   * the arm, the SURFACE_BULB precedent: the other variants would pay
   * these EMITTED bytes (uniforms are live tokens; they survive the
   * strip) for uniforms they can never read. The twist is the
   * CONSTRUCTION — the rows always pack, and the flag reads 0 exactly
   * when the resolved twist is trivial (the classic sponge): the lane the
   * packer leaves zero, the flag-lane lesson's own rule, and the body's
   * skip branch, since applying the identity matrix is value-exact to
   * skipping it. */
  uniform mat3 uMenM;
  uniform vec3 uMenB;
  uniform vec4 uMenParams;
  bool uMenTwistFlag() {
    return uMenParams.y != 0.0;
  }

  /** GLSL mod(x, 2): x - 2*floor(x/2) — the sawtooth cell fold's
   * coordinate, duplicated from menger-de.ts under the twin-file
   * convention (the estimator is the text the mirrors are written
   * against). */
  float mengerSawtooth(float x) {
    return x - 2.0 * floor(x / 2.0);
  }

  /** sdBox(p, 1) — the construction's own box, read UNTWISTED: the twist
   * applies between levels, exactly as KentaYoshii/Raymarcher's loop
   * does (menger-de.ts's THE ESTIMATE paragraph). */
  float mengerBoxDistance(vec3 p) {
    vec3 q3 = abs(p) - vec3(1.0);
    vec3 m = max(q3, vec3(0.0));
    return length(m) + min(max(q3.x, max(q3.y, q3.z)), 0.0);
  }

  /**
   * Menger DE, mirroring menger-de.ts's estimateMengerDistance: the box,
   * then per level q <- R q + b (the twist, an isometry of R3 — which is
   * what makes the running max a true lower bound at every twist), the
   * sawtooth cell fold, s *= 3, the middle-third indicators, and
   * (median(r) - 1)/s — the level's carve. uMaxDepth (the level budget,
   * preview-clamped) iterations per evaluation, no frontier, no orbit,
   * no bailout — the carve chain is bounded work by construction. cutoff
   * is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
      }
    }
    return d;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the carve family's
   * extras — trap is the WINNING level's fraction (mengerTrap, normalized
   * by the FULL level count in uMenParams.x, not the clamped uMaxDepth),
   * rings/sheets the twisted orbit's closest radial / y-plane approaches,
   * normalized by the box ball. firstChoice is always 0 (the carve
   * chooses no map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    int level = 0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      rings = min(rings, length(q) / uBoundingRadius);
      sheets = min(sheets, abs(q.y) / uBoundingRadius);
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
        level = i;
      }
    }
    trap = uMenParams.x > 1.5
      ? clamp(float(level) / (uMenParams.x - 1.0), 0.0, 1.0)
      : 0.0;
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    return d;
  }
#else
#if SURFACE_SPHAIRA
  /** Sphairahedron render: the IIS fold's pass-restart face scan over the
   * construction's tables (sphairahedron-de.ts, the WGSL sphaira core's
   * GLSL twin). Declared INSIDE the arm, the uMengerTwist/uBulb precedent:
   * the
   * other variants would pay these EMITTED bytes for uniforms they can
   * never read. The tables are packSphairaGpuTables' wire unchanged
   * (binding 1 on the kernel side): per face/term one vec4 pair — coords
   * in A (xyz, w zero-padded; the walls lift with n = (a0, 0, a1, 0),
   * exactly the CPU twin's wall lift) and [r_or_h, kind, sense] in B —
   * then one [start, length] vec4 per tile piece. The array lengths are
   * the WIRE's (TWO vec4s per face/term at the arm caps), not the caps
   * themselves: sized 6/8, the fold's uSphFaces[fi * 2 + 1] indexed past
   * the array for every construction over three faces, the out-of-bounds
   * uniforms read as inert zeros, the scan folded nothing, and the arm
   * rendered empty for EVERY shipped construction while its gate leg
   * settled vacuously. Caps 6 faces / 8 terms / 2 pieces cover every
   * shipped construction; a construction past them is compute-only
   * (sphairahedronFragmentArmLimit, the sphere-inversion family's
   * per-construction limit discipline). */
  uniform vec4 uSphFaces[12];
  uniform vec4 uSphTerms[16];
  uniform vec4 uSphPieces[2];
  /** (faceCount, termCount, pieceCount, 0) — the counts word, the WGSL
   * params variant block's single member. */
  uniform vec4 uSphParams;

  /** The tile SDF at the folded point: min over pieces of the max-form
   * intersections — negative inside the union of tiles, positive outside
   * (sphairahedron-de.ts's tileSDF3, the reference's exact convention). */
  float sphairaTileSDF(vec3 x) {
    float best = 1e30;
    for (int pi = 0; pi < int(uSphParams.z); pi++) {
      vec2 seg = uSphPieces[pi].xy;
      float d = -1e30;
      for (int t = int(seg.x); t < int(seg.x + seg.y); t++) {
        vec4 a = uSphTerms[t * 2];
        vec4 b = uSphTerms[t * 2 + 1];
        float v;
        if (b.y < 0.5) {
          v = length(x - a.xyz) - b.x;
          if (b.z < 0.5) {
            v = -v;
          }
        } else {
          v = dot(a.xyz, x) - b.x;
          if (b.z > 0.5) {
            v = -v;
          }
        }
        d = max(d, v);
      }
      best = min(best, d);
    }
    return best;
  }

  /** The fold, shared by both surfaceDE overloads so the attribution
   * cannot drift between them (the WGSL core's own helper): per pass,
   * scan the faces in the construction's order — scan order is PART of
   * the algorithm once faces intersect — a face sphere holding the point
   * on its REMOVED side inverts it (λ ×= R²/|p−c|²), a violated wall
   * reflects it (λ unchanged); passes repeat until a clean one or the
   * BAKED cap (a numerical guard, never an object parameter — no
   * uMaxDepth here). A query at a face sphere's centre (within the baked
   * relative pole floor) skips the inversion but keeps scanning — the
   * pole contract. minR/minY track the closest radial / y-plane
   * approaches over the pass ends (the hit overload's rings/sheets). */
  const int SPHAIRA_CAP = 50;
  const float SPHAIRA_FUDGE = 0.2;
  const float SPHAIRA_POLE2 = 1e-24;

  void sphairaFold(
    vec3 p,
    out vec3 x,
    out float lambda,
    out int moves,
    out int lastFace,
    out bool pole,
    out bool capped,
    out float minR,
    out float minY
  ) {
    x = p;
    lambda = 1.0;
    moves = 0;
    lastFace = -1;
    pole = false;
    capped = false;
    minR = length(p);
    minY = abs(p.y);
    for (int pass = 0; pass < SPHAIRA_CAP; pass++) {
      bool moved = false;
      for (int fi = 0; fi < int(uSphParams.x); fi++) {
        vec4 a = uSphFaces[fi * 2];
        vec4 b = uSphFaces[fi * 2 + 1];
        if (b.y < 0.5) {
          vec3 d = x - a.xyz;
          float d2 = dot(d, d);
          float r2 = b.x * b.x;
          bool removed = b.z > 0.5 ? d2 > r2 : d2 < r2;
          if (removed) {
            if (d2 < SPHAIRA_POLE2 * r2) {
              pole = true;
            } else {
              float k = r2 / d2;
              x = a.xyz + k * d;
              lambda *= k;
              moves++;
              moved = true;
              lastFace = fi;
            }
          }
        } else {
          float dd = dot(a.xyz, x) - b.x;
          if (dd > 0.0) {
            x -= 2.0 * dd * a.xyz;
            moves++;
            moved = true;
            lastFace = fi;
          }
        }
      }
      minR = min(minR, length(x));
      minY = min(minY, abs(x.y));
      if (!moved) {
        break;
      }
      if (pass == SPHAIRA_CAP - 1) {
        capped = true;
      }
    }
  }

  /** The author-form estimate: tileSDF(folded)/|λ| · fudge — the fudge IS
   * the damping (step scale 1, exactly the reference's marching
   * arithmetic). POLE returns 0, not a member. Cutoff accepted for
   * signature parity and ignored: λ is not monotone, so there is no
   * transportable running minimum — every return IS the cutoff-0 result
   * (the CPU states NO cutoff deliberately; the mirrors honor that). */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same fold, with the scan family's extras —
   * firstChoice is the fold's LAST-MOVE FACE (the per-face color source;
   * a never-moved fold clamps to slot 0, the kernel-side attribution's
   * own rule), trap the move count over the trap normalizer (the study's
   * depth-color arm on the app ramp), rings/sheets the fold's closest
   * radial / y-plane approaches normalized by the marching ball. */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    firstChoice = max(lastFace, 0);
    trap = clamp(float(moves) / 16.0, 0.0, 1.0);
    rings = clamp(minR / uBoundingRadius, 0.0, 1.0);
    sheets = clamp(minY / uBoundingRadius, 0.0, 1.0);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }
#else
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
#endif

#if SURFACE_FOLDS
${foldDescentGlsl("surfaceDE", "FOLD_W")}${foldProbeGlsl(shadeDeWidth)}
#else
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
  }
#endif

${foldValueFormGlsl(shadeDeWidth)}

  /**
   * Hit-shading variant: the SAME refined beam descent as the plain
   * overload — keep the two bodies in lockstep, both mirror
   * estimateDistanceRefined — plus tracer-side extras that are NOT part
   * of the CPU oracle's distance contract (surface-de.ts mirrors distance
   * only). firstChoice is the depth-0 winning candidate's map, keying
   * by-transform color (identical to the old greedy pick: level 0 has one
   * chain at scale 1, so the selection key ranks by radius alone). trap
   * is a flame-style structural blend of the winning candidates' palette
   * coordinates, accumulated TOP-DOWN with geometrically decaying weight
   * (level d weighs uColorSpeed^d, normalized at the end; 0.5 is the
   * classic decay): the depth-0 choice — WHICH top-level copy of the
   * attractor the hit sits in — dominates the final coordinate, matching
   * flam3's convention where the LAST-applied transform dominates a
   * plotted point's color (descent order is application order reversed,
   * so descent level 0 is the most significant digit). The previous blend
   * ran the recurrence deepest-first — address digits that vary
   * sub-pixel, which rendered as per-pixel palette noise with no
   * distinguishable color regions. rings is the classic geometric orbit
   * trap: the winning chain's closest radial approach |image|/R across
   * the descent, min-tracked exactly where the trap blend samples —
   * radial shells in raw attractor space that follow the fractal's own
   * structure. sheets is rings' plane-trap sibling: the winning chain's
   * closest approach |image.y|/R to the attractor frame's y = 0 plane,
   * min-tracked the same way — nested laminar bands cutting across the
   * structure. (An escape-depth extra was tried in this slot first and
   * swapped out pre-release: on uniform-contraction systems the escape
   * level is pinned by the hit epsilon, not local structure, and it
   * rendered one flat hue.) It follows the per-level best candidate and
   * stops when every chain has escaped. Called ONCE per hit; the march
   * itself uses the plain overload.
   *
   * The SURFACE_FOLDS variant runs the same wide frontier as the plain
   * overload (no cutoff — full descent, mirroring the affine pair) and
   * reads its shading extras off a per-level BEST-CANDIDATE tracker:
   * the smallest floored key among every enumerated candidate, exactly
   * the tuple the affine ladders surface as c1 — including candidates
   * the frontier then prunes or escape-folds, which the affine c1 also
   * admits (its escape check happens at promote time).
   */
#if SURFACE_FOLDS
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
  }
#else
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 q = uFinalInvM * p + uFinalInvT;
    float startR = length(q - uBoundCenter);
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleSource = q;
#endif
#endif
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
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
    firstChoice = 0;
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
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
      vec4 childBound = surfaceLevelBound(depth + 1);
      float childEscape = surfaceLevelEscape(depth + 1);
      int mapBegin = surfaceLevelMapBegin(depth);
      int mapEnd = surfaceLevelMapEnd(depth);
      int symOrder = surfaceLevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFoldHit(aQ, aScale, depth,
#if SURFACE_CHAOS
        aState,
#endif
        best, rootD, rootS);
      if (bLive) condensationFoldHit(bQ, bScale, depth,
#if SURFACE_CHAOS
        bState,
#endif
        best, rootD, rootS);
      if (v1Live) condensationFoldHit(v1Q, v1Scale, depth,
#if SURFACE_CHAOS
        v1State,
#endif
        best, rootD, rootS);
      if (v2Live) condensationFoldHit(v2Q, v2Scale, depth,
#if SURFACE_CHAOS
        v2State,
#endif
        best, rootD, rootS);
      bool futureCondensation = condensationFutureAfterChild(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      float c1Key = 1e30;
      vec3 c1Q = vec3(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1Map = 0;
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
            condensationFoldHit(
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
              c1Map = j;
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
              // tuple; see the value body's identical ladder above.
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
      if (depth + 1 == uScheduleDepth) patternScheduleSource = c1Q;
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uTrapIndex[c1Map];
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, c1R / childBound.w);
      sheets = min(sheets, abs(c1Q.y) / childBound.w);
#else
      trapAcc += trapW * uTrapIndex[c1Map];
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, c1R / uBoundingRadius);
      sheets = min(sheets, abs(c1Q.y) / uBoundingRadius);
#endif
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
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
#if SURFACE_CONDENSATION
    if (aLive) condensationFoldHit(aQ, aScale, uMaxDepth,
#if SURFACE_CHAOS
      aState,
#endif
      best, rootD, rootS);
    if (bLive) condensationFoldHit(bQ, bScale, uMaxDepth,
#if SURFACE_CHAOS
      bState,
#endif
      best, rootD, rootS);
    if (v1Live) condensationFoldHit(v1Q, v1Scale, uMaxDepth,
#if SURFACE_CHAOS
      v1State,
#endif
      best, rootD, rootS);
    if (v2Live) condensationFoldHit(v2Q, v2Scale, uMaxDepth,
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
    // descent-depth ceiling rose from 48 to 128.) Normalize the top-down
    // blend. Every call that can reach a hit runs depth 0 (uMapCount >= 1,
    // chains start live), so trapNorm >= 1; the guard just keeps a
    // zero-map placeholder call from dividing by zero.
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
#if SURFACE_CONDENSATION
    if (rootD <= best) firstChoice = rootS;
    // A finite emitter union has no recursive palette choices.
    if (uMapCount == 0) trap = uTrapIndex[firstChoice];
#endif
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }
#endif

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
#endif

// Closes SURFACE_SPHAIRA's #else arm, then SURFACE_MENGER's #else arm,
// then SURFACE_BULB's #else arm, then SURFACE_ESCAPE's: everything from
// the fold-lens rename through the lens wrapper exists only when NEITHER
// forward-orbit variant (escape, bulb), the menger carve, nor the
// sphairahedron fold is on.
#endif
#endif
#endif
#endif
#endif

#if SURFACE_BALLOON
#undef surfaceDE
  // The balloon union: fractal/balloon-de.ts's estimateBalloonDistance
  // mirrored term for term over the variant's public DE. min(DE(p),
  // (|p-c|/rho)*DE(I(p))) is conservative at every R; the shell cutoff
  // scales by the inverse of its value factor so the cutoff early-exit
  // contract survives verbatim (the oracle's module doc carries the
  // argument).
  vec3 balloonInvert(vec3 p, out float scale) {
    vec3 d = p - uBalloonCenter;
    // f32 floor: 1e-6 * rho (the explorer echo's precedent, scene.ts) —
    // the CPU oracle's 1e-12 would drown in dot(d,d)'s f32 rounding
    // near c.
    float fl = 1.0e-6 * uBalloonRho;
    float r2 = max(dot(d, d), fl * fl);
    float r = max(length(d), fl);
    scale = r / uBalloonRho;
    return uBalloonCenter + (uBalloonR * uBalloonR / r2) * d;
  }
  // The union requires its inner estimator to be far-field SOUND — a true
  // lower bound on distance for queries outside the ball. The certified
  // IFS descents are (far queries exit through the value-exact sphere
  // floor), but the escape DE's zero-iteration far value is |q|/dr = |q|
  // — not a distance to anything — and the plain march never evaluates it
  // (the visible-sphere gate starts rays at the ball). The balloon march
  // DOES: unclamped, the very first step from the camera blew through the
  // whole scene and every ray missed (measured — a black frame). The
  // clamp below is exactly the certified far-field the IFS cores already
  // have: the set lives inside the bailout ball, so |q| - R_ball is a
  // true conservative bound out there; inside the ball the escape
  // heuristic applies unchanged (a claim-class note). NOTE the
  // app never routes an escape session here anymore — the escape solid's
  // interior reaches the ball center, so its echo swallows the camera
  // (scene.setEscapeSystem's measured-degeneracy comment) — but the
  // combination stays source-valid and the clamp records the far-field
  // requirement for any future composition.
  float balloonInnerDE(vec3 p, float cutoff) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    // The bulb DE needs the identical far-field clamp: its zero-iteration
    // far value is 0.5*|y|*ln|y|/sigma, likewise not a distance to
    // anything, and the set lives inside the same marching ball. A
    // separate #if rather than a compound condition, so both names stay
    // JS-resolved (resolveVariantArms) and no dead text ever reaches the
    // driver.
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p, cutoff);
  }
  float balloonInnerDE(vec3 p) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p);
  }
  float surfaceDE(vec3 p, float cutoff) {
    float dF = balloonInnerDE(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS =
      scale * balloonInnerDE(q, cutoff > 0.0 ? cutoff / scale : 0.0);
    return min(dS, dF);
  }
#if SURFACE_FOLD_LENS
#undef surfaceDEMarch
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    vec2 fractal = surfaceDEMarchFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float innerCutoff = cutoff > 0.0 ? cutoff / scale : 0.0;
    vec2 inner = surfaceDEMarchFractal(q, innerCutoff);
    vec2 shell = scale * inner;
    float radius = length(p - uBalloonCenter);
    if (uLensParams.x == 4.0 && (innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * uBalloonRho) {
      shell.x = max(shell.x, inversionDistanceLowerBound(radius, uBalloonR * uBalloonR, inner.x));
    }
    if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
      float blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
      shell.x = shell.y + blend * (shell.x - shell.y);
    }
    return min(shell, vec2(fractal.y));
  }
#endif
  // Composes over the variant's own NO-CUTOFF form, never the cutoff form
  // above: fold systems route that form to the width-1 probe, and
  // building on the cutoff form would silently upgrade every normal/AO
  // tap back to the full-width descent — the 23.8x shading regression.
  float surfaceDE(vec3 p) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    return min(dS, dF);
  }
  // Hit-info with argmin routing (the oracle's attribution convention:
  // ties -> fractal). The descent runs at the winning term's own query
  // point; colorPos reports that point so the height/radius color sources
  // read the shell's SOURCE geometry instead of clamping at the far wall.
  // shell mirrors the same argmin as a 0/1 flag — 1.0 when the inverted
  // echo term won, 0.0 on the fractal term or a tie — so the caller can
  // restrict the tint mix to shell hits alone.
  float surfaceDEBalloonHitInfo(
    vec3 p,
    out vec3 colorPos,
    out float shell,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    if (dS < dF) {
      colorPos = q;
      shell = 1.0;
      return scale * surfaceDEFractal(q, firstChoice, trap, rings, sheets);
    }
    colorPos = p;
    shell = 0.0;
    return surfaceDEFractal(p, firstChoice, trap, rings, sheets);
  }

#endif
#if SURFACE_GROUND_PLANE
  /** Ground plane: an infinite one-sided floor at y = uGroundY, dropped
   * below the session ball (uGroundBallC/uGroundBallR — balloonBall's
   * convention for IFS, the origin bailout ball for escape; certified to
   * contain the visible set), receiving the fractal's penumbra shadow.
   * Only rays that MISS the fractal reach it: the ball sits strictly
   * above the plane, so along any downward ray every possible surface hit
   * precedes the plane crossing — the floor can never occlude geometry.
   * Uniforms live in this arm rather than the shared block so the OFF
   * variants' resolved source stays
   * byte-identical (the uBalloonCenter precedent). */
  /** The out param cov is the trace-alpha coverage flag: 1 where the
   * floor was actually lit, 0 where this function returned the caller's
   * own backdrop. The WebGPU arm counts a PLANE terminal for exactly
   * those pixels, so the two engines' blank-frame arithmetic agrees on a
   * document with a floor. */
  vec3 shadeGroundPlane(
    vec3 ro,
    vec3 rd,
    vec3 background,
    out float cov,
    out float layerCoverage,
    out float layerFog,
    out float layerDepth
  ) {
    cov = 0.0;
    layerCoverage = 0.0;
    layerFog = 0.0;
    layerDepth = 0.0;
    // One-sided: visible from above only; parallel or climbing rays miss.
    if (ro.y <= uGroundY || rd.y >= -1.0e-6) {
      return background;
    }
    float tp = (uGroundY - ro.y) / rd.y;
    vec3 hp = ro + rd * tp;
    vec2 rel = hp.xz - uGroundBallC.xz;
    // Scene-anchored radial fade to the pixel's own backdrop color, so
    // neither a disc edge nor a hard horizon ever shows; past the far
    // band the floor IS the background and the shading below is skipped.
    float fade =
      1.0 - smoothstep(uGroundFadeStart, uGroundFadeEnd, length(rel));
    if (fade <= 0.0) {
      return background;
    }
    cov = 1.0;
    layerCoverage = fade;
    layerDepth = dot(hp - ro, uFocusPlane.xyz);

    // Penumbra shadow toward the light: the hit path's DE loop, adapted
    // for a start OUTSIDE the certified ball. Two analytic gates make the
    // infinite floor affordable — cost proportional to the shadow
    // CORRIDOR, not the floor area:
    //  (a) ball behind: with the floor >= 1.02 R below the center, a
    //      shadow ray whose closest approach to the ball center lies at
    //      or behind its start keeps 8 d / ts >= 1 everywhere (d is at
    //      least |p - C| - R along it, and min_s 8 (sqrt(s^2 + D^2) - R)
    //      / s ~ 8 (0.992 D - R) >= 0 once D >= 1.008 R) — shadow is
    //      exactly 1, zero DE evals.
    //  (b) corridor: a closest approach clearing 1.05 R + 0.3 * along
    //      keeps the penumbra ratio provably >= 1 against the 8 / ts
    //      sharpening (numerically margined across the corridor's
    //      geometries) — again shadow 1 for free. The margin errs toward
    //      marching; the estimators' far field is their value-exact
    //      sphere floor, so the gated and marched answers agree at the
    //      boundary.
    // Inside the corridor the loop's exit is outside-AND-receding — the
    // hit path's |sp| > 1.05 R alone would fire immediately down here.
    float shadow = 1.0;
    vec3 toC = uGroundBallC - hp;
    float along = dot(toC, uLightDir);
    float perp2 = dot(toC, toC) - along * along;
    float corridor = uGroundBallR * 1.05 + 0.3 * along;
    if (along > 0.0 && perp2 < corridor * corridor) {
      float ts = uGroundBallR * 4.0e-4;
      for (int i = 0; i < uShadowSteps; i++) {
        vec3 sp = hp + uLightDir * ts;
        float d = surfaceDE(sp);
        shadow = min(shadow, 8.0 * d / ts);
        ts += clamp(d, uGroundBallR * 2.0e-4, uVisibleRadius * 0.1);
        if (shadow < 0.02 ||
            (dot(sp - uGroundBallC, uLightDir) > 0.0 &&
              length(sp - uGroundBallC) > uGroundBallR * 1.05)) {
          break;
        }
      }
      shadow = clamp(shadow, 0.0, 1.0);
    }

    // Contact occlusion: the hit path's AO taps straight up from the
    // floor, skipped once the floor point is provably beyond every tap's
    // reach of the ball (each tap needs DE < tap height, and DE is at
    // least |hp - C| - hh - R — so |hp - C| >= R + 2 hh_max certifies
    // occlusion 0; 0.02 R of margin on top).
    float ao = 1.0;
    float reach = uGroundBallR * (1.02 + 0.04 * float(uAoTaps));
    vec3 relC = hp - uGroundBallC;
    if (dot(relC, relC) < reach * reach) {
      float occ = 0.0;
      float wgt = 1.0;
      float norm = 0.0;
      for (int i = 1; i <= uAoTaps; i++) {
        float hh = uGroundBallR * 0.02 * float(i);
        occ += wgt *
          clamp((hh - surfaceDE(hp + vec3(0.0, hh, 0.0))) / hh, 0.0, 1.0);
        norm += wgt;
        wgt *= 0.6;
      }
      ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
    }

    // The hit path's lighting minus specular (a matte floor), in the same
    // linear space: n is +y, so diffuse is just uLightDir.y.
    float diffuse = max(uLightDir.y, 0.0);
    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(vec3(0.0, 1.0, 0.0));
    vec3 floorAlbedo = uGroundAlbedo;
    if (uGroundPattern == 1) {
      float cell = max(uGroundBallR * uGroundTileScale, 1.0e-4);
      vec2 tile = floor((hp.xz - uGroundBallC.xz) / cell);
      float checker = mod(tile.x + tile.y, 2.0);
      floorAlbedo *= mix(0.035, 1.0, checker);
    } else if (uGroundPattern == 2) {
      // The pentagrid floor: rel is already this point relative to the
      // ball center, and the footprint is the tier-INDEPENDENT acceptance
      // epsilon at the plane distance (the pattern arm's convention — a
      // preview may coarsen sampling, never the material detail).
      floorAlbedo = floorPentagridAlbedo(rel, uAcceptPixelEps * tp);
    }
    vec3 floorLinear = pow(floorAlbedo, vec3(2.2));
    vec3 col = pow(
      floorLinear * (lit + vec3(uGroundEmission)),
      vec3(1.0 / 2.2)
    );

    // Depth fog, the hit path's formula at the plane distance: the fog
    // origin is the ray's closest approach to the ball center (clamped to
    // the segment), so the floor under the fractal stays as crisp as the
    // fractal and the fade band fogs like the far wall it is.
    float dist = tp - clamp(dot(uGroundBallC - ro, rd), 0.0, tp);
    float fog =
      1.0 - exp(-0.12 * pow(dist * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
    layerFog = clamp(fog, 0.0, 1.0);

    return mix(background, col, fade);
  }

#endif
  void main() {
    // The shared background shape at FULL-IMAGE coordinates. This arm
    // always traces the whole image (capture scissors strips out of a
    // full-size target), so vUv IS imageUv — the compute arm, which traces
    // capture BANDS, carries a bgOffset/bgExtent pair instead.
    vec3 background = mix(uBgBottom, uBgTop, backgroundShapeT(vUv));

    // Reconstruct the camera ray by unprojecting this pixel on the near
    // and far clip planes — at the supersampling pass's own point inside
    // the pixel (the pixel centre on every single-pass trace).
    vec2 ndc = (vUv + uPixelJitter.xy) * 2.0 - 1.0;
    vec4 nearP = uInvProjView * vec4(ndc, -1.0, 1.0);
    vec4 farP = uInvProjView * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    vec3 ro = uCamPos;

#if SURFACE_BALLOON
    // Balloon mode drops the visible-sphere skip (the oracle module's
    // march-entry semantics): every ray can hit the enclosing shell, so
    // every ray marches from the camera, capped at uBalloonFar past the
    // balloon center — capped rays fall through to the existing background
    // below (the balloon is a HIT, not a background). The sphere entry
    // still seeds the fog origin, so the FRACTAL's own depth fog is
    // unchanged — and for rays that MISS the sphere the origin is the
    // closest-approach depth max(-b, 0), NOT 0: both forms meet at the
    // silhouette (disc -> 0 collapses the entry to -b), so the fog origin
    // is CONTINUOUS across the whole frame. Seeding misses from the camera
    // instead painted the sphere's silhouette as a visibly lighter disc
    // over the shell — same wall, ~|cam| less fog distance inside the disc
    // than one pixel outside it (user-reported on the R=0.99 mid-flip from
    // a far camera). Shell hits nearer than the origin clamp fog at zero
    // (the min just before the fog term).
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    float tFar = length(uCamPos - uBalloonCenter) + uBalloonFar;
    float t = 0.0;
    float tEnter = max(-b - (disc >= 0.0 ? sqrt(disc) : 0.0), 0.0);
#else
    // Entry/exit against the origin-centered sphere bounding the VISIBLE
    // set (small margin so silhouettes right at the bound aren't clipped):
    // solve |ro + t rd|^2 = radius^2. No intersection, or an exit behind
    // the camera, is a miss.
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCov;
      float planeLayerCoverage;
      float planeLayerFog;
      float planeLayerDepth;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCov,
          planeLayerCoverage,
          planeLayerFog,
          planeLayerDepth
        ),
        planeCov
      );
      outTraceLayer = traceLayer(
        planeLayerCoverage,
        planeLayerFog,
        planeLayerDepth
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float sq = sqrt(disc);
    float tFar = -b + sq;
    if (tFar <= 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCovExit;
      float planeLayerCoverageExit;
      float planeLayerFogExit;
      float planeLayerDepthExit;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCovExit,
          planeLayerCoverageExit,
          planeLayerFogExit,
          planeLayerDepthExit
        ),
        planeCovExit
      );
      outTraceLayer = traceLayer(
        planeLayerCoverageExit,
        planeLayerFogExit,
        planeLayerDepthExit
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float t = max(-b - sq, 0.0);
    // Where the ray enters the bounding sphere — the depth-fog origin.
    float tEnter = t;
#endif

    // Tiny dithered start: just breaks banding on grazing rays. Hashed on
    // the JITTERED pixel so supersampling passes get independent start
    // offsets instead of averaging one banding pattern N times.
    t += hash(gl_FragCoord.xy + uPixelJitter.zw) * uPixelEps * max(t, 1.0);

    // --- sphere trace
    // ------------------------------------------------------- Cone-style
    // hit test: accept once the bound drops below the pixel's angular
    // footprint at that depth (uPixelEps * t — resolution scales with
    // distance), floored so the test can't degenerate at t ~ 0. That same
    // epsilon is handed to the DE as its early-out cutoff: this test is
    // all the step asks of the descent, so the descent may stop as soon as
    // its bound is provably under it. A returned value at or above the
    // epsilon is the full-descent distance bit for bit, so the step length
    // below never drifts. The march runs the plain DE overload; the hit's
    // coloring extras are fetched once below.
#if SURFACE_FOLD_LENS
    float lensEpsScale = int(uLensParams.x) == ${SURFACE_LENS_SWIRL} ? 1.0 / uLensRadii.y : 1.0;
#endif
    bool hit = false;
    // Whole-ray budget for grid cell skips, SEPARATE from uMarchSteps: a
    // skip is one texel read, orders of magnitude cheaper than the descent
    // uMarchSteps exists to bound, and its conservative floor advances far
    // less than the analytic step it stands in for — charging skips
    // against the march budget shrank the ray's REACH, dissolving
    // far/threaded geometry into dropout speckle. Running dry here only
    // falls through to the analytic step: slower, never wrong.
    int gridSkips = GRID_SKIP_CAP;
    for (int i = 0; i < uMarchSteps; i++) {
      if (t > tFar) {
        break;
      }
      // Acceptance epsilon: tier-independent by design — see
      // uAcceptPixelEps.
      float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
      eps *= lensEpsScale;
#endif
      // Empty-space skip: texture reads against the precomputed grid
      // before paying a descent. The stored floor bounds the distance
      // from ANYWHERE in the sample's cell (surface-grid.ts's validity
      // chain), so a step of g cannot cross the surface — and a floor
      // above eps also proves this sample is no hit, so the analytic DE
      // has nothing to add. Cells outside the grid's certified sphere
      // store 0 and fall through; uStepScale damps the step exactly as
      // the analytic path damps its own, since the floors inherit the
      // same probed-bounding-radius margins the damping exists for.
      // Consecutive skips drain in this inner walk — the same
      // read/compare/step sequence the outer \`continue\` used to
      // produce, bit for bit — so they spend gridSkips, not analytic
      // march steps.
      if (uGridEnabled > 0.5) {
        for (; gridSkips > 0; gridSkips--) {
#if SURFACE_BALLOON
          // A balloon ray marches from the CAMERA out to the far cap
          // rather than across the visible sphere, so most of its samples
          // land OUTSIDE the grid cube — where the sampler's edge clamp
          // hands back a BORDER cell's floor. That floor still bounds the
          // FRACTAL from here (the cube is convex and holds the
          // attractor, so clamping is a projection onto it and can only
          // shorten the distance), but it bounds NOTHING about the SHELL,
          // which at any radius the enable admits lies entirely outside
          // the cube. So an out-of-box sample takes no skip at all — the
          // same in-box restriction the balloon's coverage measurement
          // modelled, whose admitted-system 18.1-31.1% of steps skipped is
          // the rate AFTER it. Inside the box the stored floor is a valid union bound by
          // that measurement's own per-cell check (surface-grid.ts's
          // balloon section).
          vec3 gridUv = (ro + rd * t) * uGridInvSpan + 0.5;
          if (any(lessThan(gridUv, vec3(0.0))) ||
              any(greaterThan(gridUv, vec3(1.0)))) {
            break;
          }
#endif
          float g =
            texture(uGridTex, (ro + rd * t) * uGridInvSpan + 0.5).r;
          if (g <= eps) {
            break;
          }
          t += g * uStepScale;
          if (t > tFar) {
            break;
          }
          eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
          eps *= lensEpsScale;
#endif
        }
        if (t > tFar) {
          break;
        }
      }
      // The per-step cone-footprint depth cap runs CPU-side only — see
      // the note above the descent bodies for the measured Mesa link
      // cliff that keeps it out of this shader.
#if SURFACE_FOLD_LENS
      vec2 marchSample = surfaceDEMarch(ro + rd * t, eps);
      float d = marchSample.y;
#else
      float d = surfaceDE(ro + rd * t, eps);
#endif
      if (d < eps) {
        hit = true;
        break;
      }
#if SURFACE_FOLD_LENS
#if SURFACE_BALLOON
      t += marchSample.x * uStepScale;
#else
      t += d * uStepScale;
#endif
#else
      t += d * uStepScale;
#endif
    }
    if (!hit) {
      if (t > tFar) {
#if SURFACE_GROUND_PLANE
        // Sphere-exit misses land on the floor. A floor pixel is COVERED
        // when shadeGroundPlane sets planeCovMiss, otherwise it is a MISS.
        float planeCovMiss;
        float planeLayerCoverageMiss;
        float planeLayerFogMiss;
        float planeLayerDepthMiss;
        outColor = vec4(
          shadeGroundPlane(
            ro,
            rd,
            background,
            planeCovMiss,
            planeLayerCoverageMiss,
            planeLayerFogMiss,
            planeLayerDepthMiss
          ),
          planeCovMiss
        );
        outTraceLayer = traceLayer(
          planeLayerCoverageMiss,
          planeLayerFogMiss,
          planeLayerDepthMiss
        );
#else
        outColor = vec4(background, 0.0);
        outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
        return;
      }
      // The trace target's alpha is an invisible status byte: RGBA8 UNORM
      // encodes 0.5 as 128 for EXHAUSTED, distinct from MISS 0 and COVERED
      // 255. RGB remains the same backdrop, and BLIT_FRAGMENT strips the
      // status to presented alpha 1.
      outColor = vec4(background, ${SURFACE_TRACE_EXHAUSTED_ALPHA.toFixed(1)});
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
      return;
    }
    vec3 pos = ro + rd * t;

    // One hit-info evaluation for the coloring extras: the hit point's
    // depth-0 greedy map, orbit-trap coordinate, and rings/sheets traps
    // (the distance itself is discarded — the march already accepted this
    // point).
    int firstChoice;
    float trap;
    float rings;
    float sheets;
#if SURFACE_BALLOON
    // Argmin routing: a shell hit's extras come from the descent at its
    // INVERTED query point, and cpos carries that point to the
    // height/radius color sources below.
    vec3 cpos;
    float shell;
    surfaceDEBalloonHitInfo(pos, cpos, shell, firstChoice, trap, rings, sheets);
#else
#if SURFACE_SHAPE_TRAP
    // The trap-carrying forward overload's sixth out — only the
    // escape/bulb arms compile it (surfaceFragmentResolvedFor refuses
    // every other pairing), so this call site can name it plainly.
    float shapeTrap;
    surfaceDE(pos, firstChoice, trap, rings, sheets, shapeTrap);
#else
    surfaceDE(pos, firstChoice, trap, rings, sheets);
#endif
#endif

    // --- shade --------------------------------------------------------------
    // Normal from the DE gradient (tetrahedron offsets: four samples instead
    // of six), probed at the hit's own resolution scale. A hit with a
    // vanishing gradient still needs SOME normal; face the camera rather
    // than dividing by ~zero.
    float h = max(uPixelEps * t, uBoundingRadius * 2.0e-4);
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * surfaceDE(pos + e.xyy * h) +
      e.yyx * surfaceDE(pos + e.yyx * h) +
      e.yxy * surfaceDE(pos + e.yxy * h) +
      e.xxx * surfaceDE(pos + e.xxx * h);
    vec3 n = dot(grad, grad) > 1e-12 ? normalize(grad) : -rd;

    // Base color by source. Sources 1-5 sample the LUT built CPU-side by
    // color.ts's ONE ramp definition — no ramp math lands here; height and
    // radius normalize against the visible bounding sphere, the world-space
    // frame the tracer already lives in; rings and sheets arrive
    // pre-normalized from the descent.
    vec3 base;
    if (uColorSource == 0) {
#if SURFACE_SPHERE_INVERSION
      base = uSiColor[clamp(firstChoice, 0, uSiCounts.z + 2)].rgb;
#else
#if SURFACE_CONDENSATION
      base = uMapColor[clamp(firstChoice, 0, uShadeCount - 1)];
#else
      base = uMapColor[clamp(firstChoice, 0, uMapCount - 1)];
#endif
#endif
    } else {
      float u;
      if (uColorSource == 1) {
        u = trap;
#if SURFACE_BALLOON
      // The winning term's SOURCE point: a shell hit reads its
      // pre-inversion geometry, so the ramps sweep the same range as the
      // fractal's own instead of clamping at the far wall.
      } else if (uColorSource == 2) {
        u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(cpos) / uVisibleRadius, 0.0, 1.0);
#else
      } else if (uColorSource == 2) {
        u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);
#endif
      } else if (uColorSource == 4) {
        u = rings;
#if SURFACE_SHAPE_TRAP
      } else if (uColorSource == 5) {
        u = sheets;
      } else {
        // Source 6, the shape trap — reachable only in trap-carrying
        // sessions (scene.ts resolves the select's value to "transform"
        // for every other one).
        u = shapeTrap;
      }
#else
      } else {
        u = sheets;
      }
#endif
      base = texture(uColorLUT, vec2(u, 0.5)).rgb;
    }
#if SURFACE_BALLOON
    // Renderer-neutral balloon coordinate (balloon-de.ts): the normalized
    // radius of the exact pre-inversion source query whose shell image won.
    // Palette first, then the orthogonal tint mix below. Fractal-term hits
    // and explicit inherit retain the existing base path exactly.
    if (uBalloonPaletteEnabled > 0.5 && shell > 0.5) {
      float balloonU = clamp(
        length(cpos - uBalloonCenter) / uBalloonRho,
        0.0,
        1.0
      );
      float balloonIndex = min(floor(balloonU * 256.0), 255.0);
      base = texture(
        uBalloonColorLUT,
        vec2((balloonIndex + 0.5) / 256.0, 0.5)
      ).rgb;
    }
    // The echo's own tint, on the BASE ALBEDO before lighting — shell
    // restricts it to the inverted term (the oracle's own attribution;
    // ties go to the fractal), so a fractal-term hit is untouched at any
    // strength. strength 0 (the default) makes this mix(base,
    // uBalloonTint, 0.0) == base — today's frame byte for byte.
    base = mix(base, uBalloonTint, uBalloonTintStrength * shell);
#endif
#if SURFACE_PATTERN
    // Patterned albedo, BEFORE lighting and fog — the document's order:
    // color source -> balloon palette -> tint -> pattern -> lighting -> fog.
    // The pattern is object-attached, so the albedo reads the RAW attractor
    // point, reconstructed by reversing the render's remaps in the
    // surface-pattern-frame.ts order (visible hit -> balloon source query
    // -> final inverse; a fold final is multivalued and uses the winning
    // branch's already-resolved core query instead of an invented matrix
    // inverse). The hit's own slot picks its material from the shared B
    // lane; the footprint is the tier-INDEPENDENT acceptance epsilon at the
    // hit depth, normalized by the raw bounding radius, so preview and
    // settle tiers cannot change the material detail.
    vec3 patternSource;
#if SURFACE_SCHEDULE
    patternSource = patternScheduleSource;
    vec4 patternBound = surfaceLevelBound(uScheduleDepth);
    vec3 objectP = (patternSource - patternBound.xyz) / patternBound.w;
    float patternFootprint = uAcceptPixelEps * t / patternBound.w;
#else
#if SURFACE_FOLD_LENS
    patternSource = patternFoldLensSource;
#else
    patternSource = pos;
#if SURFACE_BALLOON
    if (shell > 0.5) {
      patternSource = cpos;
    }
#endif
    patternSource = uFinalInvM * patternSource + uFinalInvT;
#endif
    vec3 objectP = (patternSource - uBoundCenter) / uBoundingRadius;
    float patternFootprint = uAcceptPixelEps * t / uBoundingRadius;
#endif
#if SURFACE_CONDENSATION
    int patternSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int patternSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    base = patternShade(
      base,
      objectP,
      uMapFinishB[patternSlot],
      uPatternCalibration,
      sheets,
      patternFootprint
    );
#endif

    // Soft shadow: classic DE penumbra toward the light — the shadow ray's
    // closest approach to a surface, sharpened by 8/ts, starting just off
    // the surface to dodge self-shadowing. Leaving the bounding sphere
    // means fully lit from there on, and near-black penumbras end early.
    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;
#if SURFACE_BALLOON
      // The balloon receives shadows, never casts them: shadow rays test
      // the FRACTAL alone, so the enclosing shell cannot black out the
      // scene it wraps. Tetra normal and AO stay on the public union
      // forms. balloonInnerDE, not surfaceDEFractal: a shell hit launches
      // this ray from far OUTSIDE the ball, where the escape core's raw
      // far value is unsound (its doc above) — the clamped form both
      // keeps it sound and walks the ray to the ball in a few steps, so
      // the fractal's occlusion is actually tested.
      float d = balloonInnerDE(sp);
#else
      float d = surfaceDE(sp);
#endif
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, uBoundingRadius * 2.0e-4, uVisibleRadius * 0.1);
      if (shadow < 0.02 || length(sp) > uVisibleRadius * 1.05) {
        break;
      }
    }
    shadow = clamp(shadow, 0.0, 1.0);

    // Ambient occlusion: five short DE probes along the normal, each
    // measuring how far the free space at height hh falls short of hh
    // (crevices leave less), geometrically down-weighted with depth.
    float occ = 0.0;
    float wgt = 1.0;
    float norm = 0.0;
    for (int i = 1; i <= uAoTaps; i++) {
      float hh = uBoundingRadius * 0.02 * float(i);
      occ += wgt * clamp((hh - surfaceDE(pos + n * hh)) / hh, 0.0, 1.0);
      norm += wgt;
      wgt *= 0.6;
    }
    float ao = norm > 0.0
      ? clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0)
      : 1.0;

#if SURFACE_FINISH
    // The hit's depth-0 map picks its AUTHORED finish — surface-finish.ts's
    // finishShade, the fixed formula of the #else branch made parametric,
    // handed this pixel's own backdrop for its reflection and transmission
    // terms. The forward arms (escape, bulb) set firstChoice 0, so there
    // the HEAD transform's finish is the scene's; the caller packs it as
    // the one live slot.
#if SURFACE_CONDENSATION
    int fSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int fSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);
#else
    float diffuse = max(dot(n, uLightDir), 0.0);
    vec3 halfVec = normalize(uLightDir - rd);
    float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;

    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(n);
    // Light in linear space (as in voxel-material.ts): base is
    // sRGB-authored (color.ts), so decode with gamma 2.2, apply the
    // light/specular product there, and re-encode for the pass-through
    // canvas (ColorManagement is off). A fully lit, specular-free surface
    // round-trips to base verbatim — the authored-color invariant the rest
    // of the app keeps — while midtones and shadows are no longer crushed
    // ~2x by scaling the gamma encoding itself.
    vec3 linBase = pow(base, vec3(2.2));
    vec3 col = pow(linBase * lit + vec3(specular * shadow), vec3(1.0 / 2.2));
#endif

#if SURFACE_BALLOON
    // A shell hit can land NEARER than the sphere entry seeding the fog
    // origin; clamp so the fog term's pow never sees a negative base
    // (undefined in GLSL) and such hits read fog-free — the march-entry
    // semantics above. tEnter is dead past the fog term.
    tEnter = min(tEnter, t);
#endif
    // Depth fog toward the backdrop: squared-exponential in the distance
    // traveled inside the bounding sphere — ~0.38 haze at the far side (a
    // full 2R chord), a depth cue matching the explorer's fog feel
    // (constants tuned by eye).
    float fog =
      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

    // Alpha 1: a HIT. The alpha channel of this tracer's output is a
    // terminal-status flag — 1 where the frame drew something, 0 for a
    // miss, and 0.5 for an exhausted ray — and never an opacity. It is invisible to the
    // user because BLIT_FRAGMENT strips it to 1 at every present (three
    // r163+ creates the canvas alpha:true regardless of the renderer's
    // alpha param, so a coverage-0 pixel reaching the canvas composites
    // the page's own background ADDITIVELY over the pane — measured
    // +#0f1018 on every miss pixel); the one reader is scene.ts's settle
    // fold, which counts it off the TRACE target so the WebGL arm can
    // answer the blank-frame question the WebGPU arm answers from its own
    // per-ray status tally.
    outColor = vec4(col, 1.0);
    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),
      dot(pos - ro, uFocusPlane.xyz)
    );
  }
`;
}

/** The one shipped fragment source: the probe width is the system's define
 * unless `?surfshadewidth` pinned it at module load. */
export const SURFACE_FRAGMENT = buildSurfaceFragment(pinnedShadeDeWidth());
