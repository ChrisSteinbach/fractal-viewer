import type { KernelContext } from "./surface-de-gpu-context";

export function buildFold4Hit({
  settings,
  variants,
  condensation,
  shared,
}: KernelContext): string {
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
    slabCover,
    bodySlabExt,
    core4ExternalLift,
    fanByAxes,
    fanAxesVars,
    fanColorText,
  } = variants;
  const {
    condensationHitFold,
    condensationRootDecl,
    condensationRootAttribution,
  } = condensation;
  const { core4Params, lift4Text } = shared;

  // 4D FOLD hit-info descent: the 3D fold twin's
  // GREEDY width-1 chain — at each level the smallest floored-key
  // candidate over every (sector, map, BRANCH) triple — one dimension
  // up, behind the value body's view lift. Colors only (the value side
  // never steers it), so no frontier, no prunes and no shell
  // certificate on the mid-branch guard, exactly the 3D fold hit-info's
  // conventions; plain params.maxDepth, like every other hit-info body.
  const fold4HitInfoText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// 4D fold hit-info descent (surface-de-4d.ts's descendFold4
// trajectory, the 3D fold hit-info's shape one dimension up): a greedy
// width-1 chain over every (sector, map, branch) triple, one vec4f
// half-extent riding beside the chain point, feeding colors
// only. Branch fans 81/3/243 (foldBranchCount4).
`
      : `// 4D fold hit-info descent (surface-de-4d.ts's descendFold4
// trajectory, the 3D fold hit-info's shape one dimension up): a greedy
// width-1 chain over every (sector, map, branch) triple, feeding colors
// only. Branch fans 81/3/243 (foldBranchCount4). Under slabExt=false
// (the register-pressure probe): no half-extent registers — every radius
// below is a plain length.
`
  }fn surfaceDEHitInfo(${core4Params(
    "p",
    slabExt,
    core4ExternalLift,
  )}, li: u32) -> SurfaceHitInfo {
${lift4Text("p", "", slabExt, core4ExternalLift)}  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  var chQ = q;
${
  slabExt
    ? `  var chExt = ext;
`
    : ``
}  var chScale = 1.0;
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
    var lbQ = vec4f(0.0);
${
  slabExt
    ? `    var lbExt = vec4f(0.0);
`
    : ``
}    var lbScale = 1.0;
    var lbFloor = 0.0;
${chaos ? "    var lbState = CHAOS_WILDCARD;\n" : ""}
    let pScale = chScale;
    let pFloor = chFloor;
${chaos ? "    let pState = chState;\n" : ""}
    var sQ = chQ;
${
  slabExt
    ? `    var sExt = chExt;
`
    : ``
}    for (var k = 0u; k < params.symOrder; k++) {
      if (k > 0u) {
        sQ = stepSector4(sQ);
${
  slabExt
    ? `        if (segment) {
          sExt = stepSector4(sExt);
        }
`
    : ``
}      }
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
    ? `        var eu = vec4f(0.0);
`
    : ``
}        var ru = 0.0;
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
    ? `          if (segment) {
            // u-space is a SCALAR multiple of world space, so the
            // half-extent scales with the point and stays a segment — and
            // it rides the UN-POSTED extent, the CPU's
            // applyLinear4(postInvM, ext) before the invW scale.
            eu = mapUnpostLinear4(m, sExt) * m.p0.y;
          }
`
    : ``
}          if (kind == 1u) {
            pre0 = u;
            pre1 = fr.wall2 - u;
            pre2 = -fr.wall2 - u;
            dUp = max(u - fr.wall, vec4f(0.0));
            dDn = max(-fr.wall - u, vec4f(0.0));
${
  slabExt
    ? `            if (segment) {
              let ae = abs(eu);
              dUp = max(dUp - ae, vec4f(0.0));
              dDn = max(dDn - ae, vec4f(0.0));
            }
`
    : ``
}          } else {
            ru = length(u);
          }
        }
${fanByAxes ? fanAxesVars(4, slabExt) : ""}        for (var b = 0u; b < branchCount; b++) {
          var img: vec4f;
${
  slabExt
    ? `          var imgExt = vec4f(0.0);
`
    : ``
}          var branchSigma: f32;
          var branchRd = 0.0;
          if (kind == 0u) {
            img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `            if (segment) {
              imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
            }
`
    : ``
}            branchSigma = mapSigma;
          } else {
            if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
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
                  // GLSL parity: plain skip — the shading chain folds no
                  // shell certificate (there is no best to fold it into).
                  // The mandelbox box expansion is 81 wide up here.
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
                pre0 = v;
                pre1 = fr.wall2 - v;
                pre2 = -fr.wall2 - v;
                dUp = max(v - fr.wall, vec4f(0.0));
                dDn = max(-fr.wall - v, vec4f(0.0));
              }
            }
${fanByAxes ? fanColorText(4, slabExt) : ""}            var pre: vec4f;
${
  slabExt
    ? `            var preExt = vec4f(0.0);
`
    : ``
}            if (kind == 2u) {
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
    ? `              if (segment) {
                preExt = vec4f(
                  select(-eu.x, eu.x, selX == 0u),
                  select(-eu.y, eu.y, selY == 0u),
                  select(-eu.z, eu.z, selZ == 0u),
                  select(-eu.w, eu.w, selW == 0u),
                );
              }
`
    : ``
}              let dd = vec4f(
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
            img = mapApply4(m, pre);
${
  slabExt
    ? `            if (segment) {
              imgExt = mapApplyLinear4(m, preExt);
            }
`
    : ``
}            branchSigma = m.p0.z * sfSigma;
          }
${
  slabExt
    ? `          let r = segmentRadius4(img, imgExt);
`
    : `          let r = length(img);
`
}${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}${condensationHitFold(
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
${
  slabExt
    ? `            lbExt = imgExt;
`
    : ``
}            lbScale = pScale * branchSigma;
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
${
  slabExt
    ? `    // Under a slab query rings rides the SEGMENT radius (lbR is one);
    // sheets keeps reading the segment's CENTRE y by design — a shading
    // extra, and a coordinate is what the plane trap wants.
`
    : ``
}    info.rings = min(info.rings, lbR / R);
    info.sheets = min(info.sheets, lbAbsY / R);
${
  slabExt
    ? `    // Overwritten, not min-tracked: the deepest level's winner is the
    // honest place along the slab segment (the GLSL twin's rule).
    info.sStar = segmentS4(lbQ, lbExt);
`
    : ``
}    if (lbR > params.escapeRadius) {
      live = false;
    } else {
      chQ = lbQ;
${
  slabExt
    ? `      chExt = lbExt;
`
    : ``
}      chScale = lbScale;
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
${pattern && !lens && !slabCover ? `  info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));` : ""}
  return info;
}`;
  return fold4HitInfoText(bodySlabExt, core4ExternalLift);
}
