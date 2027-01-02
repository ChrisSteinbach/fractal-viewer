import {
  foldGroupSkipText,
  foldGroupSkipVars,
} from "./surface-de-gpu-fold-group-skip";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildFold({
  settings,
  variants,
  condensation,
  shared,
}: KernelContext): KernelCore {
  const {
    chaos,
    rootHiddenGate,
    condensationShapes,
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
  } = settings;
  const {
    shadeStride,
    probeWidth,
    W,
    arrays,
    frontierArrayType,
    privateDecls,
    fanByAxes,
    fanAxesVars,
    fanDistanceText,
    fanColorText,
    dropFarText,
  } = variants;
  const {
    condensationHitFold,
    condensationRootDecl,
    condensationRootAttribution,
  } = condensation;
  const {
    stage2ChainHoist,
    stage2MapHoist,
    stage2AffineSkipFor,
    stage2SphereRescale,
    stage2FoldSkipFor,
    descentPrologue,
  } = shared;

  const groupSkip =
    !settings.realLight && !settings.optics && !condensationShapes;

  // Hit-info descent bodies: one per core, selected
  // like the value descents — and under the lens, renamed `…Core` with
  // the argmin sweep wrapper owning the public name, exactly the value
  // pair's move one function over.
  const foldHitInfoText = /* wgsl */ `// Fold hit-info descent (surface-material.ts's SURFACE_FOLDS shading
// overload, term for term): a GREEDY width-1 chain — at each level the
// smallest floored-key candidate over every (sector, map, branch) triple
// — feeding colors only, so no frontier arrays and no prunes. Plain
// params.maxDepth on purpose: the GLSL reads uMaxDepth, never the
// footprint cap.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let q = vec3f(
    dot(params.finalM0, p) + params.finalT0,
    dot(params.finalM1, p) + params.finalT1,
    dot(params.finalM2, p) + params.finalT2,
  );
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  var chQ = q;
  var chScale = 1.0;
  var chFloor = 0.0;
${chaos ? "  var chState = CHAOS_WILDCARD;\n" : ""}
  var live = true;
  let R = params.boundingRadius;
${condensationShapes ? "  var condensationBest = 1e30;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!live) {
      break;
    }
${condensationHitFold("chQ", "chScale", "depth", "condensationBest", "chState")}    var lbKey = 1e30;
    var lbMap = 0u;
    var lbR = 0.0;
    var lbAbsY = 0.0;
    var lbQ = vec3f(0.0);
    var lbScale = 1.0;
    var lbFloor = 0.0;
${chaos ? "    var lbState = CHAOS_WILDCARD;\n" : ""}
    let pScale = chScale;
    let pFloor = chFloor;
${chaos ? "    let pState = chState;\n" : ""}
    var sQ = chQ;
    for (var k = 0u; k < params.symOrder; k++) {
      if (k > 0u) {
        sQ = stepSector(sQ);
      }
      for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("        ")}${
    chaos
      ? `        if (!chaosAllows(j, pState)) {
          continue;
        }
`
      : ""
  }
        let m = maps[j];
        let kind = u32(m.p0.w);
        var branchCount = 1u;
        if (kind == 1u) {
          branchCount = 27u;
        } else if (kind == 2u) {
          branchCount = 3u;
        } else if (kind == 3u) {
          branchCount = 81u;
        }
        let mapSigma = m.p0.x;
        let absW = m.p0.z / mapSigma;
        let fr = foldRadiiOf(m.fold);
        var u = vec3f(0.0);
        var ru = 0.0;
        var pre0 = vec3f(0.0);
        var pre1 = vec3f(0.0);
        var pre2 = vec3f(0.0);
        var dUp = vec3f(0.0);
        var dDn = vec3f(0.0);
        var v = vec3f(0.0);
        var sfSigma = 1.0;
        var sfRd = 0.0;
        if (kind != 0u) {
          u = mapUnpost(m, sQ) * m.p0.y;
          if (kind == 1u) {
            pre0 = u;
            pre1 = fr.wall2 - u;
            pre2 = -fr.wall2 - u;
            dUp = max(u - fr.wall, vec3f(0.0));
            dDn = max(-fr.wall - u, vec3f(0.0));
          } else {
            ru = length(u);
          }
        }
${fanByAxes ? fanAxesVars(3) : ""}        for (var b = 0u; b < branchCount; b++) {
          var img: vec3f;
          var branchSigma: f32;
          var branchRd = 0.0;
          if (kind == 0u) {
            img = mapApply(m, mapUnpost(m, sQ));
            branchSigma = mapSigma;
          } else {
            if (kind == 2u || (kind == 3u && (b % 27u) == 0u)) {
              var s = b;
              if (kind == 3u) {
                s = b / 27u;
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
                  // GLSL parity: plain skip — the shading chain folds no
                  // shell certificate (there is no best to fold it into).
                  if (kind == 3u) {
                    b += 26u;
                  }
                  continue;
                }
                let invR2 = fr.fixedR2 / (ru * ru);
                v = u * invR2;
                sfSigma = ru * fr.invFixedR;
                sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
              }
              if (kind == 3u) {
                pre0 = v;
                pre1 = fr.wall2 - v;
                pre2 = -fr.wall2 - v;
                dUp = max(v - fr.wall, vec3f(0.0));
                dDn = max(-fr.wall - v, vec3f(0.0));
              }
            }
${fanByAxes ? fanColorText(3, false) : ""}            var pre: vec3f;
            if (kind == 2u) {
              pre = v;
              branchRd = sfRd;
            } else {
              var bb = b;
              if (kind == 3u) {
                bb = b % 27u;
              }
              let selX = bb % 3u;
              let selY = (bb / 3u) % 3u;
              let selZ = bb / 9u;
              pre = vec3f(
                select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
              );
              let dd = vec3f(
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
              );
              let boxRd = length(dd);
              if (kind == 1u) {
                branchRd = boxRd;
              } else {
                branchRd = max(sfRd, sfSigma * boxRd);
              }
            }
            img = mapApply(m, pre);
            branchSigma = m.p0.z * sfSigma;
          }
          let r = length(img - params.boundCenter);
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${condensationHitFold(
  "img",
  "pScale * branchSigma",
  "depth + 1u",
  "condensationBest",
  "childState",
)}          var candFloor = pFloor;
          if (branchRd > 0.0) {
            candFloor = max(
              candFloor,
              pScale * absW * m.fold.w * branchRd,
            );
          }
          var key = pScale * (r - R);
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
${chaos ? "            lbState = childState;\n" : ""}
          }
        }
      }
    }
    if (lbKey >= 1e29) {
      break;
    }
    if (depth == 0u) {
      info.firstChoice = i32(lbMap);
    }
    trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
    info.rings = min(info.rings, lbR / R);
    info.sheets = min(info.sheets, lbAbsY / R);
    if (lbR > params.escapeRadius) {
      live = false;
    } else {
      chQ = lbQ;
      chScale = lbScale;
      chFloor = lbFloor;
${chaos ? "      chState = lbState;\n" : ""}
    }
  }
${
  condensationShapes
    ? `  if (live) {
${condensationHitFold("chQ", "chScale", "params.maxDepth", "condensationBest", "chState")}  }
`
    : ""
}${condensationRootAttribution("condensationBest")}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(q, 0.0);` : ""}
  return info;
}`;

  // ONE descent body template: the main surfaceDE below is
  // this text verbatim; the probe descent is derived from the SAME text
  // by token rename ({@link renameToProbe}) so the two descents cannot
  // drift. Width is a REAL template parameter — small integer literals
  // ("2u", "3u") collide with body constants, so a post-hoc width rename
  // could never be safe.
  const descentFnText = (
    Wstr: string,
    decls: string,
  ): string => /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
${decls}
${descentPrologue}
  var chainCount = 1u;
  fcX[frontierIx(0u, li)] = q.x;
  fcY[frontierIx(0u, li)] = q.y;
  fcZ[frontierIx(0u, li)] = q.z;
  fcScale[frontierIx(0u, li)] = 1.0;
  fcFloor[frontierIx(0u, li)] = 0.0;
  fcR[frontierIx(0u, li)] = startR;
${chaos ? "  fcState[frontierIx(0u, li)] = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  // Set when the finite band's last level ends the loop (the band's\n  // own no-phantom rule — see lastLevel below).\n  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < maxDepth; depth++) {
    if (chainCount == 0u) {
      break;
    }${
      condensationShapes
        ? `
    for (var rootC = 0u; rootC < chainCount; rootC++) {
      let rootQ = vec3f(
        fcX[frontierIx(rootC, li)],
        fcY[frontierIx(rootC, li)],
        fcZ[frontierIx(rootC, li)],
      );
      best = min(
        best,
        condensationTerm(rootQ, fcScale[frontierIx(rootC, li)], depth${chaos ? ", fcState[frontierIx(rootC, li)]" : ""}),
      );
    }
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    // THE BAND'S LAST LEVEL (the affine core's rule): no descendant of
    // this level's children can hold an enabled C0, and each child's own
    // C0 folded as it was generated below. Every other term this level
    // could fold — the candidate's ball certificate, the mid branch's
    // shell bound, an evicted chain's drop floor, the depth-cap terminal
    // — speaks for the PLAIN attractor (ball and region certificates
    // alike bound where pieces of EVERY level live), which drew a finite
    // band's phantom attractor surfaces. They are gated, the frontier
    // swap still runs, and the loop ends with this level.
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    var keptCount = 0u;
    var fnWorstKey = -1e30;
    var fnWorstIdx = 0u;
    for (var c = 0u; c < chainCount; c++) {
      let pScale = fcScale[frontierIx(c, li)];
      let pFloor = fcFloor[frontierIx(c, li)];
${chaos ? "      let pState = fcState[frontierIx(c, li)];\n" : ""}
      let sQ0 = vec3f(
        fcX[frontierIx(c, li)],
        fcY[frontierIx(c, li)],
        fcZ[frontierIx(c, li)],
      );
      var sQ = sQ0;${stage2ChainHoist}
      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector(sQ);
        }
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
          var branchCount = 1u;
          if (kind == 1u) {
            branchCount = 27u;
          } else if (kind == 2u) {
            branchCount = 3u;
          } else if (kind == 3u) {
            branchCount = 81u;
          }
          let mapSigma = m.p0.x;
          let absW = m.p0.z / mapSigma;
          let fr = foldRadiiOf(m.fold);${stage2MapHoist}
          var u = vec3f(0.0);
          var ru = 0.0;
          var pre0 = vec3f(0.0);
          var pre1 = vec3f(0.0);
          var pre2 = vec3f(0.0);
          var dUp = vec3f(0.0);
          var dDn = vec3f(0.0);
          var v = vec3f(0.0);
          var sfSigma = 1.0;
          var sfRd = 0.0;
          if (kind != 0u) {
            u = mapUnpost(m, sQ) * m.p0.y;
            if (kind == 1u) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, vec3f(0.0));
              dDn = max(-fr.wall - u, vec3f(0.0));
            } else {
              ru = length(u);
            }
          }
${groupSkip ? foldGroupSkipVars(3) : ""}${fanByAxes ? fanAxesVars(3) : ""}          for (var b = 0u; b < branchCount; b++) {
            var img: vec3f;
            var branchSigma: f32;
            // The candidate's floor is knowable BEFORE the child
            // transform (branch-and-bound stage 1), so the floor-vs-best prune
            // runs first and only surviving branches pay the inverse
            // application — the oracle's exact order.
            var candFloor = pFloor;
            if (kind == 0u) {
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              // The UN-POSTED chain point: the stage-2 bound and the base
              // inverse both price the point the affine inverse actually
              // applies to, which is unpost(sQ) once a map carries its own
              // post-affine — the chain-point hoist (chainNormSq) is
              // sector-invariant, not post-invariant. Identity/zero post
              // rows make mapUnpost the identity, so a post-free map prices
              // the same bounds it always did (a sound bound's skip set
              // never changes the returned value).
              let preQ = mapUnpost(m, sQ);${stage2AffineSkipFor(Wstr)}
              img = mapApply(m, preQ);
              branchSigma = mapSigma;
            } else {
              var branchRd: f32;
              if (kind == 2u || (kind == 3u && (b % 27u) == 0u)) {
                // (Re)compute the spherefold branch this b enters, with
                // its distance to the branch's OUTPUT region.
                var s = b;
                if (kind == 3u) {
                  s = b / 27u;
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
                    // skip the branch + its box expansion.${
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
                        best * params.finalSigmaMin < bailBelow
                      ) {
                        return max(best, sphereBound) * params.finalSigmaMin;
                      }
                    }
                    if (kind == 3u) {
                      b += 26u;
                    }
                    continue;
                  }
                  let invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }${stage2SphereRescale}
                if (kind == 3u) {
                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, vec3f(0.0));
                  dDn = max(-fr.wall - v, vec3f(0.0));
                }
              }
${groupSkip ? foldGroupSkipText(3, Wstr, false, fanByAxes ? " && !fanSquare" : "") : ""}${fanByAxes ? fanDistanceText(3, false, Wstr) : ""}              var pre: vec3f;
              if (kind == 2u) {
                pre = v;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest (b = selX + 3*selY + 9*selZ).
                var bb = b;
                if (kind == 3u) {
                  bb = b % 27u;
                }
                let selX = bb % 3u;
                let selY = (bb / 3u) % 3u;
                let selZ = bb / 9u;
                pre = vec3f(
                  select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                  select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                  select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
                );
                let dd = vec3f(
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
              }${stage2FoldSkipFor(Wstr)}
              img = mapApply(m, pre);
              branchSigma = m.p0.z * sfSigma;
            }
            let r = length(img - params.boundCenter);
            let childScale = pScale * branchSigma;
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
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }
              continue;
            }
            // Frontier insertion: unsorted storage, worst-slot replace
            // (the oracle's structure, term for term). Whatever leaves
            // the kept set folds plain: escaped tuples their
            // (floor-raised) certificate, in-sphere tuples their floor.
            var evR = 0.0;
${
  condensationShapes
    ? `            var evScale = 0.0;
            var evQ = vec3f(0.0);
${chaos ? "            var evState = CHAOS_WILDCARD;\n" : ""}`
    : ""
}            var evCert = 0.0;
            var evFloor = 0.0;
            var evHas = false;
            if (keptCount == ${Wstr} && key >= fnWorstKey) {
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
              if (keptCount == ${Wstr}) {
                slot = fnWorstIdx;
                evR = fnR[frontierIx(slot, li)];
${
  condensationShapes
    ? `                evScale = fnScale[frontierIx(slot, li)];
                evQ = vec3f(
                  fnX[frontierIx(slot, li)],
                  fnY[frontierIx(slot, li)],
                  fnZ[frontierIx(slot, li)],
                );
${chaos ? "                evState = fnState[frontierIx(slot, li)];\n" : ""}`
    : ""
}                evCert = fnCert[frontierIx(slot, li)];
                evFloor = fnFloor[frontierIx(slot, li)];
                evHas = true;
              } else {
                keptCount++;
              }
              fnKey[frontierIx(slot, li)] = key;
              fnX[frontierIx(slot, li)] = img.x;
              fnY[frontierIx(slot, li)] = img.y;
              fnZ[frontierIx(slot, li)] = img.z;
              fnScale[frontierIx(slot, li)] = childScale;
              fnFloor[frontierIx(slot, li)] = candFloor;
              fnR[frontierIx(slot, li)] = r;
              fnCert[frontierIx(slot, li)] = cert;
${chaos ? "              fnState[frontierIx(slot, li)] = childState;\n" : ""}
              // Recompute the worst kept key once the frontier is full
              // — a fixed-bound scan of reads, first max wins.
              if (keptCount == ${Wstr}) {
                fnWorstKey = -1e30;
                fnWorstIdx = 0u;
                for (var s2 = 0u; s2 < ${Wstr}; s2++) {
                  if (fnKey[frontierIx(s2, li)] > fnWorstKey) {
                    fnWorstKey = fnKey[frontierIx(s2, li)];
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
                    best * params.finalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * params.finalSigmaMin;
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
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }`
                  : ""
              } else if (${
                condensationShapes
                  ? `!lastLevel && evFloor > 0.0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term: the floor is a valid bound for
                // the subtree's pieces at ANY level, so near out-of-band
                // content it reads small and fabricates the phantom the
                // last-level rule removes.
                best = evFloor;`
                  : "evFloor > 0.0 && evFloor < best) {\n                best = evFloor;"
              }
                if (
                  best <= sphereBound ||
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }
            }
          }
        }
      }
    }
    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, scale, floor and radius).
    for (var i2 = 0u; i2 < keptCount; i2++) {
      fcX[frontierIx(i2, li)] = fnX[frontierIx(i2, li)];
      fcY[frontierIx(i2, li)] = fnY[frontierIx(i2, li)];
      fcZ[frontierIx(i2, li)] = fnZ[frontierIx(i2, li)];
      fcScale[frontierIx(i2, li)] = fnScale[frontierIx(i2, li)];
      fcFloor[frontierIx(i2, li)] = fnFloor[frontierIx(i2, li)];
      fcR[frontierIx(i2, li)] = fnR[frontierIx(i2, li)];
${chaos ? "      fcState[frontierIx(i2, li)] = fnState[frontierIx(i2, li)];\n" : ""}
    }
    chainCount = keptCount;
${
  condensationShapes
    ? `    // THE BAND ENDS HERE (the affine core's break): every level below
    // this one holds out-of-band content only, so the kept frontier would
    // never reach a term the band displays.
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
    ? `    let terminalQ = vec3f(
      fcX[frontierIx(cc, li)],
      fcY[frontierIx(cc, li)],
      fcZ[frontierIx(cc, li)],
    );
    best = min(
      best,
      condensationTerm(
        terminalQ,
        fcScale[frontierIx(cc, li)],
        maxDepth,
${chaos ? "        fcState[frontierIx(cc, li)],\n" : ""}
      ),
    );
`
    : ""
}${
    condensationShapes
      ? `
    // A band that ENDED the descent leaves nothing below its chains: their
    // ball terminal would be the plain attractor's hit signal (the phantom
    // the last-level rule removes), so it folds only at a real depth cap —
    // the affine core's !bandEnded asymmetry, with the condensation terms
    // kept (they are +Infinity outside the band, no-ops either way).
    if (!bandEnded) {\n      `
      : "    "
  }var terminal = fcScale[frontierIx(cc, li)] * (fcR[frontierIx(cc, li)] - R);
    let tFloor = fcFloor[frontierIx(cc, li)];
    if (tFloor > 0.0 && tFloor > terminal) {
      terminal = tFloor;
    }
    best = min(best, terminal);${condensationShapes ? "\n    }" : ""}
  }
  return max(best, sphereBound) * params.finalSigmaMin;
}`;

  // Probe derivation: rename the descent's identity tokens —
  // fn name, index helper, the 14 frontier array names ("f…" → "p…") —
  // over the SAME body text. Distinct names rather than shadowing, so a
  // workgroup-shared MAIN frontier and the always-private probe frontier
  // can never collide.
  const renameToProbe = (text: string): string => {
    let out = text.replace("fn surfaceDE(", "fn surfaceDEProbe(");
    out = out.replaceAll("frontierIx(", "probeIx(");
    for (const a of arrays) {
      out = out.replaceAll(a, `p${a.slice(1)}`);
    }
    return out;
  };
  const probeDeFns =
    probeWidth === null
      ? ""
      : `

// The CHEAP descent for the shading probe taps — normal,
// shadow and AO light a hit the full-width march already certified, so
// they ride a width-${probeWidth} frontier (width 1 = the old greedy
// descent) in function-scope private arrays: narrow arrays are
// registers, which is the point. Same body as surfaceDE, renamed.
fn probeIx(slot: u32, li: u32) -> u32 {
  return slot;
}

${renameToProbe(
  descentFnText(
    `${probeWidth}u`,
    arrays
      .map((a) => `  var ${a}: array<${frontierArrayType(a)}, ${probeWidth}>;`)
      .join("\n"),
  ),
)}`;
  return {
    rawCoreHitInfoText: foldHitInfoText,
    rawDescentBlock: `// descendFold's refine=false path (surface-de.ts), the estimator the
// fold GLSL marches, in that mirror's f32 formulation.
${descentFnText(W, privateDecls)}${probeDeFns}`,
  };
}
