import { buildFold4Hit } from "./surface-de-gpu-fold4-hit";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildFold4(context: KernelContext): KernelCore {
  const { settings, variants, shared } = context;
  const { width, core, schedule, chaos, rootHiddenGate, condensationShapes } =
    settings;
  const {
    slabCover,
    bodySlabExt,
    core4ExternalLift,
    probeWidth,
    searchStart,
    fanByAxes,
    fanAxesVars,
    fanDistanceText,
    dropFarText,
  } = variants;
  const { core4Params, lift4Text } = shared;

  // The FOLD4 core: `descendFold4`'s refine=FALSE
  // path (surface-de-4d.ts) — the 3D fold core's width-parameterized
  // frontier ONE DIMENSION UP, behind the affine4 core's view lift.
  // refine=false is the fold cores' standing precedent (the fold GLSL
  // marches the plain estimator; phase 1 measured refinement a value
  // no-op on pure-fold systems), so `refinedCert` has no counterpart
  // here and an evicted tuple's POINT is dead — only its radius,
  // certificate and floor ever fold. Width is a REAL template parameter
  // (small integer literals collide with body constants, so a post-hoc
  // rename could never be safe), the frontier is ALWAYS function-scope
  // private (3D measured shared 2-3.3x slower), and the stage-2
  // skips are NOT emitted (3D measured them 1.4-1.6x slower GPU-side;
  // they are value no-ops, so the oracle agreement is untouched) — the
  // stage-1 floor prune, priced before the child transform, is the
  // whole branch-and-bound story in this body, the covered variant's
  // group skip aside.
  //
  // THE FOLD FAN'S GROUP SKIP — the covered fold4 body only. Every piece of a
  // slab cover walks the whole 81-branch box fan (243 for the mandelbox) at
  // every chain and level, and nearly every branch ends at a prune whose
  // outcome the fan's first digits already decide. The box code counts
  // x fastest, so a run of 27, 9 or 3 consecutive branches shares its w,
  // w+z or w+z+y selectors; this tests the whole fan, then each run as it
  // opens, and steps over the ones in which EVERY branch is a state no-op.
  //
  // The tests are the CPU descent's own — the region floor against the best
  // bound, and `descendFold4`'s stage-2 escape and full-frontier skips, whose
  // case analysis is there — with each still-open axis replaced by its
  // minimum over the three selectors. That only lowers the child radius and
  // the floor, so a run is skipped only when all of its branches would be,
  // `best` and the worst kept key only tighten inside a run, and the value
  // is the one the unskipped loop returns. Bounds read the level's own ball
  // under a schedule; a schedule's B maps are affine and never reach here.
  //
  // Thickness 0 compiles without it: those programs keep their exact text.
  const fold4GroupSkipVars = `          var fanDir = vec4f(0.0);
          var fanSq = vec4f(0.0);
`;
  const fold4GroupSkipText = (
    w: number,
  ): string => `              if (kind != 2u${fanByAxes ? " && !fanSquare" : ""}) {
                let run = select(b, b % 81u, kind == 3u);
                if (run % 3u == 0u) {
                  if (run == 0u) {
                    fanDir = min(m.bnb * pre0, min(m.bnb * pre1, m.bnb * pre2));
                    fanSq = min(pre0 * pre0, min(pre1 * pre1, pre2 * pre2));
                  }
                  let sel = vec4u(run, run / 3u, run / 9u, run / 27u) % vec4u(3u);
                  let isId = sel == vec4u(0u);
                  let isUp = sel == vec4u(1u);
                  let runPre = select(select(pre2, pre1, isUp), pre0, isId);
                  let runRd = select(select(dDn, dUp, isUp), max(dUp, dDn), isId);
                  let levelR = ${schedule ? "scheduleBound(depth + 1u).w" : "R"};
                  let levelEscape = ${schedule ? "scheduleEscapeRadius(depth + 1u)" : "params.escapeRadius"};
                  let runScale = pScale * m.p0.z * sfSigma;
                  // The widest run that opens at this branch, then its first
                  // sub-runs in turn.
                  var runSize = 3u;
                  if (run == 0u) {
                    runSize = 81u;
                  } else if (run % 27u == 0u) {
                    runSize = 27u;
                  } else if (run % 9u == 0u) {
                    runSize = 9u;
                  }
                  var skipRun = false;
                  for (; runSize >= 3u; runSize /= 3u) {
                    let fixedAxis = vec4u(1u, 3u, 9u, 27u) >= vec4u(runSize);
                    let runFloor = max(
                      pFloor,
                      pScale * absW * m.fold.w * max(
                        sfRd,
                        sfSigma * length(select(vec4f(0.0), runRd, fixedAxis)),
                      ),
                    );
                    // r >= dot(bnb, pre) + |invT| and r >= sigma |pre| - |invT|.
                    let rDir = m.p1.x +
                      dot(select(fanDir, m.bnb * runPre, fixedAxis), vec4f(1.0));
                    let rSig = m.p1.y * sqrt(
                      dot(select(fanSq, runPre * runPre, fixedAxis), vec4f(1.0)),
                    ) - m.p1.x;
                    let rLow = max(rDir, rSig);
                    // Past the kept set (escaped, or outside the ball with
                    // a key the full frontier refuses), a child only folds
                    // its certificate.
                    let leavesKept = rLow > levelEscape || (
                      keptCount == ${w}u && rLow > levelR &&
                      pScale * (rLow - levelR) >= fnWorstKey
                    );
                    if (
                      (runFloor > 0.0 && runFloor >= best) ||
                      (leavesKept && runScale * (rLow - levelR) >= best)
                    ) {
                      skipRun = true;
                      break;
                    }
                  }
                  if (skipRun) {
                    b += runSize - 1u;
                    continue;
                  }
                }
              }
`;
  const fold4DescentFnText = (
    w: number,
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `fn surfaceDE(${core4Params(
    "pIn",
    slabExt,
    lens,
  )}, cutoff: f32, li: u32) -> f32 {
  // The width-${w} frontier, in FUNCTION-SCOPE PRIVATE arrays: this core
  // emits no workgroup-shared variant, so sharedFrontier is inert and
  // li — kept for signature parity with every other core — indexes
  // nothing.
  var fcQ: array<vec4f, ${w}>;
${
  slabExt
    ? `  var fcExt: array<vec4f, ${w}>;
`
    : ``
}  var fcScale: array<f32, ${w}>;
  var fcFloor: array<f32, ${w}>;
  var fcR: array<f32, ${w}>;
${
  chaos
    ? `  var fcState: array<u32, ${w}>;
`
    : ""
}
  var fnKey: array<f32, ${w}>;
  var fnQ: array<vec4f, ${w}>;
${
  slabExt
    ? `  var fnExt: array<vec4f, ${w}>;
`
    : ``
}  var fnScale: array<f32, ${w}>;
  var fnFloor: array<f32, ${w}>;
  var fnR: array<f32, ${w}>;
  var fnCert: array<f32, ${w}>;
${
  chaos
    ? `  var fnState: array<u32, ${w}>;
`
    : ""
}
${lift4Text(
  "pIn",
  slabExt
    ? `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue (a fold-BASE system may still carry an affine final; a fold
  // FINAL routes through the lens wrapper, which owns this lift).
  // The slab query's half-extent is the rotor's w column times
  // sliceHalfW, and the lens moves it by its LINEAR part alone.
`
    : `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue (a fold-BASE system may still carry an affine final; a fold
  // FINAL routes through the lens wrapper, which owns this lift).
  // Under slabExt=false (the register-pressure probe): no half-extent
  // register — q is a point, not a segment.
`,
  slabExt,
  lens,
)}  let R = params.boundingRadius;
${
  slabExt
    ? `  let startR = segmentRadius4(q, ext);
`
    : `  let startR = length(q);
`
}  let sphereBound = startR - R;
  var best = ${searchStart("final4SigmaMin")};
  var bailBelow = -1e30;
  if (cutoff > 0.0 && sphereBound * params.final4SigmaMin < cutoff) {
    bailBelow = cutoff;
  }
  var chainCount = 1u;
  fcQ[0] = q;
${
  slabExt
    ? `  fcExt[0] = ext;
`
    : ``
}  fcScale[0] = 1.0;
  fcFloor[0] = 0.0;
  fcR[0] = startR;
${chaos ? "  fcState[0] = CHAOS_WILDCARD;\n" : ""}
  // NO cone-footprint depth cap in this core — the 4D oracle takes
  // none (packSurface4GpuParams throws on a nonzero footprint), so the
  // loop runs plain params.maxDepth.
${condensationShapes ? "  // Set when the finite band's last level ends the loop (the band's\n  // own no-phantom rule — see lastLevel below).\n  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (chainCount == 0u) {
      break;
    }${
      condensationShapes
        ? `
    for (var rootC = 0u; rootC < chainCount; rootC++) {
      best = min(best, condensationTerm(fcQ[rootC], fcScale[rootC], depth${chaos ? ", fcState[rootC]" : ""}));
    }
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    // THE BAND'S LAST LEVEL (the affine core's rule, one dimension up of
    // the 3D fold core's): no descendant of this level's children can hold
    // an enabled C0, and each child's own C0 folded as it was generated
    // below. Every other term this level could fold — the candidate's ball
    // certificate, the mid branch's shell bound, an evicted chain's drop
    // floor, the depth-cap terminal — speaks for the PLAIN attractor,
    // which drew a finite band's phantom attractor surfaces. They are
    // gated, the frontier swap still runs, and the loop ends with this
    // level.
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    var keptCount = 0u;
    var fnWorstKey = -1e30;
    var fnWorstIdx = 0u;
    for (var c = 0u; c < chainCount; c++) {
      let pScale = fcScale[c];
      let pFloor = fcFloor[c];
${chaos ? "      let pState = fcState[c];\n" : ""}
      var sQ = fcQ[c];
${
  slabExt
    ? `      var sExt = fcExt[c];
`
    : ``
}      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector4(sQ);
${
  slabExt
    ? `          if (segment) {
            sExt = stepSector4(sExt);
          }
`
    : ``
}        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let kind = u32(m.p0.w);
          // Fold-branch fans ONE DIMENSION UP (foldBranchCount4): the
          // boxfold folds four axes (3^4 = 81), the spherefold stays
          // radial (3), the mandelbox chains them (3 * 81 = 243).
          var branchCount = 1u;
          if (kind == 1u) {
            branchCount = 81u;
          } else if (kind == 2u) {
            branchCount = 3u;
          } else if (kind == 3u) {
            branchCount = 243u;
          }
          let mapSigma = m.p0.x;
          let absW = m.p0.z / mapSigma;
          let fr = foldRadiiOf(m.fold);
          var u = vec4f(0.0);
${
  slabExt
    ? `          var eu = vec4f(0.0);
`
    : ``
}          var ru = 0.0;
          var pre0 = vec4f(0.0);
          var pre1 = vec4f(0.0);
          var pre2 = vec4f(0.0);
          var dUp = vec4f(0.0);
          var dDn = vec4f(0.0);
          var v = vec4f(0.0);
          var sfSigma = 1.0;
          var sfRd = 0.0;
          if (kind != 0u) {
            u = mapUnpost4(m, sQ) * m.p0.y;
${
  slabExt
    ? `            // u-space is a SCALAR multiple of world space, so the
            // half-extent scales with the point and stays a segment.
            if (segment) {
              // u-space is a SCALAR multiple of world space, so the
              // half-extent scales with the point and stays a segment — and
              // it rides the UN-POSTED extent (the post-inverse's linear
              // part), the hit-info body's rule above.
              eu = mapUnpostLinear4(m, sExt) * m.p0.y;
            }
`
    : ``
}            if (kind == 1u) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, vec4f(0.0));
              dDn = max(-fr.wall - u, vec4f(0.0));
${
  slabExt
    ? `              // REGION DISTANCES UNDER A SEGMENT (the slab through
              // the 4D fold branches):
              // each per-axis distance is 1-Lipschitz in its own axis,
              // so relaxing it by |e_a| bounds the whole segment from
              // below, and the cell distance composes those bounds
              // independently. Relaxing HERE — before any selector reads
              // them — also covers the in-box selector's max(dUp, dDn),
              // since relaxation is monotone. Only BOXFOLD branches ever
              // transport a segment (slabExact4), so the mandelbox
              // refresh below needs no counterpart.
              if (segment) {
                let ae = abs(eu);
                dUp = max(dUp - ae, vec4f(0.0));
                dDn = max(dDn - ae, vec4f(0.0));
              }
`
    : ``
}            } else {
              ru = length(u);
            }
          }
${slabCover ? fold4GroupSkipVars : ""}${fanByAxes ? fanAxesVars(4) : ""}          for (var b = 0u; b < branchCount; b++) {
            var img: vec4f;
${
  slabExt
    ? `            // Zeroed per BRANCH where the oracle keeps one module
            // scratch vector across them: the two differ only for a
            // spherefold/mandelbox branch under a segment query, and
            // slabExact4 refuses that system outright (the CPU entries
            // throw), so no reachable query separates them.
            var imgExt = vec4f(0.0);
`
    : ``
}            var branchSigma: f32;
            // The candidate's floor is knowable BEFORE the child
            // transform (branch-and-bound stage 1), so the floor-vs-best prune
            // runs first and only surviving branches pay the inverse
            // application — the oracle's exact order. Stage 2 is
            // deliberately not emitted (option doc).
            var candFloor = pFloor;
            if (kind == 0u) {
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `              if (segment) {
                imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
              }
`
    : ``
}              branchSigma = mapSigma;
            } else {
              var branchRd: f32;
              if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
                // (Re)compute the spherefold branch this b enters, with
                // its distance to the branch's OUTPUT region. Every one
                // of those is a RADIAL statement, so the 3D constants
                // carry up unchanged — only ru gained a term. The
                // mandelbox's box expansion is 81 wide here, so its
                // sphere branch turns over every 81st index (3D: 27th).
                var s = b;
                if (kind == 3u) {
                  s = b / 81u;
                }
                if (s == 0u) {
                  v = u;
                  sfSigma = 1.0;
                  sfRd = max(fr.fixedR - ru, 0.0);
                } else if (s == 1u) {
                  v = fr.innerScale * u;
                  sfSigma = fr.innerSigma;
                  sfRd = max(ru - fr.outputR, 0.0);
                } else {
                  if (ru < fr.midMinR) {
                    // f32 overflow guard: fold the unit-shell bound and
                    // skip the branch + its box expansion (81 wide up
                    // here). A settled fold, so the standard exits apply.${
                      condensationShapes
                        ? ` At the band's
                    // last level the shell bound speaks for out-of-band
                    // content only (the branch produces no candidate, and
                    // one it would is at radius fR²/|u| — far outside
                    // every C0's ball), so the fold is skipped with it.`
                        : ""
                    }
                    var shellCert =
                      pScale * absW * m.fold.w * (fr.fixedR - ru);
                    shellCert = max(shellCert, pFloor);
                    if (${condensationShapes ? "!lastLevel && " : ""}shellCert < best) {
                      best = shellCert;
                      if (
                        best <= sphereBound ||
                        best * params.final4SigmaMin < bailBelow
                      ) {
                        return max(best, sphereBound) * params.final4SigmaMin;
                      }
                    }
                    if (kind == 3u) {
                      b += 80u;
                    }
                    continue;
                  }
                  let invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }
                if (kind == 3u) {
${
  slabExt
    ? `                  // No segment relaxation on this refresh — a mandelbox
                  // map never transports one (slabExact4).
`
    : ``
}                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, vec4f(0.0));
                  dDn = max(-fr.wall - v, vec4f(0.0));
                }
              }
${slabCover ? fold4GroupSkipText(w) : ""}${fanByAxes ? fanDistanceText(4, slabExt) : ""}              var pre: vec4f;
${
  slabExt
    ? `              var preExt = vec4f(0.0);
`
    : ``
}              if (kind == 2u) {
                pre = v;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest, FOUR digits
                // (b = selX + 3*selY + 9*selZ + 27*selW).
                var bb = b;
                if (kind == 3u) {
                  bb = b % 81u;
                }
                let selX = bb % 3u;
                let selY = (bb / 3u) % 3u;
                let selZ = (bb / 9u) % 3u;
                let selW = bb / 27u;
                pre = vec4f(
                  select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                  select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                  select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
                  select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),
                );
${
  slabExt
    ? `                // The branch's own derivative is diag(+-1): the in-box
                // preimage is u (+1), both folded ones are +-2 - u (-1).
                // A reflection takes a segment to a segment, so the
                // half-extent just picks up those signs.
                if (segment) {
                  preExt = vec4f(
                    select(-eu.x, eu.x, selX == 0u),
                    select(-eu.y, eu.y, selY == 0u),
                    select(-eu.z, eu.z, selZ == 0u),
                    select(-eu.w, eu.w, selW == 0u),
                  );
                }
`
    : ``
}                let dd = vec4f(
                  select(
                    select(dDn.x, dUp.x, selX == 1u),
                    max(dUp.x, dDn.x),
                    selX == 0u,
                  ),
                  select(
                    select(dDn.y, dUp.y, selY == 1u),
                    max(dUp.y, dDn.y),
                    selY == 0u,
                  ),
                  select(
                    select(dDn.z, dUp.z, selZ == 1u),
                    max(dUp.z, dDn.z),
                    selZ == 0u,
                  ),
                  select(
                    select(dDn.w, dUp.w, selW == 1u),
                    max(dUp.w, dDn.w),
                    selW == 0u,
                  ),
                );
                let boxRd = length(dd);
                if (kind == 1u) {
                  branchRd = boxRd;
                } else {
                  branchRd = max(sfRd, sfSigma * boxRd);
                }
              }
              if (branchRd > 0.0) {
                candFloor = max(
                  candFloor,
                  pScale * absW * m.fold.w * branchRd,
                );
              }
              // Floor-vs-best prune: the subtree's every fold is >= its
              // floor, which already cannot advance the min.
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              img = mapApply4(m, pre);
${
  slabExt
    ? `              if (segment) {
                imgExt = mapApplyLinear4(m, preExt);
              }
`
    : ``
}              branchSigma = m.p0.z * sfSigma;
            }
${
  slabExt
    ? `            let r = segmentRadius4(img, imgExt);
`
    : `            let r = length(img);
`
}            let childScale = pScale * branchSigma;
${chaos ? "            let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `            best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}            var key = pScale * (r - R);
            if (candFloor > 0.0 && candFloor > key) {
              key = candFloor;
            }
            ${
              condensationShapes
                ? `            // The candidate's ball certificate — the affine core's
            // last-level rule: at the band's last level it would bound the
            // plain attractor, so it folds nothing (the escape fold below
            // and the out-of-sphere eviction fold become no-ops).
            var cert = select(childScale * (r - R), 1e30, lastLevel);`
                : "var cert = childScale * (r - R);"
            }
            if (candFloor > 0.0 && candFloor > cert) {
              cert = candFloor;
            }
${dropFarText}            // Past the escape radius deeper refinement cannot improve
            // the min: fold the (floor-raised) certificate plain.
            if (r > params.escapeRadius) {
              if (cert < best) {
                best = cert;
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }
              continue;
            }
            // Frontier insertion: unsorted storage, worst-slot replace,
            // ties evicting the newcomer (the oracle's structure, term
            // for term). Whatever leaves the kept set folds plain:
            // escaped tuples their (floor-raised) certificate, in-sphere
            // tuples their floor — the drop-fold rule.
            var evR = 0.0;
${
  condensationShapes
    ? `            var evScale = 0.0;
            var evQ = vec4f(0.0);
${chaos ? "            var evState = CHAOS_WILDCARD;\n" : ""}`
    : ""
}            var evCert = 0.0;
            var evFloor = 0.0;
            var evHas = false;
            if (keptCount == ${w}u && key >= fnWorstKey) {
              evR = r;
${
  condensationShapes
    ? `              evScale = childScale;
              evQ = img;
${chaos ? "              evState = childState;\n" : ""}`
    : ""
}              evCert = cert;
              evFloor = candFloor;
              evHas = true;
            } else {
              var slot = keptCount;
              if (keptCount == ${w}u) {
                slot = fnWorstIdx;
                evR = fnR[slot];
${
  condensationShapes
    ? `                evScale = fnScale[slot];
                evQ = fnQ[slot];
${chaos ? "                evState = fnState[slot];\n" : ""}`
    : ""
}                evCert = fnCert[slot];
                evFloor = fnFloor[slot];
                evHas = true;
              } else {
                keptCount++;
              }
              fnKey[slot] = key;
              fnQ[slot] = img;
${
  slabExt
    ? `              fnExt[slot] = imgExt;
`
    : ``
}              fnScale[slot] = childScale;
              fnFloor[slot] = candFloor;
              fnR[slot] = r;
              fnCert[slot] = cert;
${chaos ? "              fnState[slot] = childState;\n" : ""}
              // Recompute the worst kept key once the frontier is full
              // — a fixed-bound scan of reads, first max wins.
              if (keptCount == ${w}u) {
                fnWorstKey = -1e30;
                fnWorstIdx = 0u;
                for (var s2 = 0u; s2 < ${w}u; s2++) {
                  if (fnKey[s2] > fnWorstKey) {
                    fnWorstKey = fnKey[s2];
                    fnWorstIdx = s2;
                  }
                }
              }
            }
            if (evHas) {
              if (evR > R) {
                if (evCert < best) {
                  best = evCert;
                  if (
                    best <= sphereBound ||
                    best * params.final4SigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * params.final4SigmaMin;
                  }
                }
              }${
                condensationShapes
                  ? ` else if (futureCondensation && !condensationBandOpenAtNextDepth(depth)) {
                // The evicted in-ball terminal, gated like the affine
                // cores (the evicted-subtree terminal gate, which this
                // core had missed):
                // once the band is open at the candidate's own level its
                // C0 term has already been folded and the enclosure ball
                // must not double as a hit. One level short of the band's
                // opening the stamp expansion folds the first enabled
                // stamps' real terms instead.
                if (condensationBandOpenAtNextDepth(depth + 1u)) {
                  best = condensationExpandStamps(evQ, evScale, depth, ${chaos ? "evState" : "0u"}, evFloor, best);
                } else {
                  best = min(best, evScale * (evR - R));
                }
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }`
                  : ""
              } else if (${
                condensationShapes
                  ? `!lastLevel && evFloor > 0.0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term (the 3D fold core's rule).
                best = evFloor;`
                  : "evFloor > 0.0 && evFloor < best) {\n                best = evFloor;"
              }
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }
            }
          }
        }
      }
    }
${
  slabExt
    ? `    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, half-extent, scale, floor and
    // radius).
`
    : `    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, scale, floor and radius).
`
}    for (var i2 = 0u; i2 < keptCount; i2++) {
      fcQ[i2] = fnQ[i2];
${
  slabExt
    ? `      fcExt[i2] = fnExt[i2];
`
    : ``
}      fcScale[i2] = fnScale[i2];
      fcFloor[i2] = fnFloor[i2];
      fcR[i2] = fnR[i2];
${chaos ? "      fcState[i2] = fnState[i2];\n" : ""}
    }
    chainCount = keptCount;
${
  condensationShapes
    ? `    // THE BAND ENDS HERE (the 3D fold core's break, one dimension up):
    // every level below this one holds out-of-band content only, so the
    // kept frontier would never reach a term the band displays.
    if (lastLevel) {
      bandEnded = true;
      break;
    }
`
    : ""
}  }
  // Floor-raised KIFS terminals for every chain alive at the depth cap.
  for (var cc = 0u; cc < chainCount; cc++) {
${
  condensationShapes
    ? `    best = min(
      best,
      condensationTerm(fcQ[cc], fcScale[cc], params.maxDepth${chaos ? ", fcState[cc]" : ""}),
    );
`
    : ""
}${
    condensationShapes
      ? `
    // A band that ENDED the descent leaves nothing below its chains (the
    // 3D fold core's rule, one dimension up): the ball terminal folds only
    // at a real depth cap.
    if (!bandEnded) {\n      `
      : "    "
  }var terminal = fcScale[cc] * (fcR[cc] - R);
    let tFloor = fcFloor[cc];
    if (tFloor > 0.0 && tFloor > terminal) {
      terminal = tFloor;
    }
    best = min(best, terminal);${condensationShapes ? "\n    }" : ""}
  }
  return max(best, sphereBound) * params.final4SigmaMin;
}`;

  // The fold4 probe (the width-1 probe's discipline in 4D): the SAME body text at
  // the probe width under a second name. Both instantiations keep their
  // frontier in function-scope arrays — distinct scopes, so unlike 3D
  // there is nothing to rename but the declaration itself.
  const renameToProbe4 = (text: string): string =>
    text.replace("fn surfaceDE(", "fn surfaceDEProbe(");
  const probe4DeFns =
    probeWidth === null || core !== "fold4"
      ? ""
      : `

// The CHEAP descent for the shading probe taps — normal,
// shadow and AO light a hit the full-width march already certified, so
// they ride a width-${probeWidth} frontier (width 1 = the greedy
// descent). Same body as surfaceDE, renamed.
${renameToProbe4(fold4DescentFnText(probeWidth, bodySlabExt, core4ExternalLift))}`;
  return {
    rawCoreHitInfoText: buildFold4Hit(context),
    rawDescentBlock: `// descendFold4's refine=false path (surface-de-4d.ts) behind the same
// view lift — the 4D fold-branch frontier, f32.
${fold4DescentFnText(width, bodySlabExt, core4ExternalLift)}${probe4DeFns}`,
  };
}
