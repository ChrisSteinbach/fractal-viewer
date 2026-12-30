import type { KernelContext } from "./surface-de-gpu-context";

export function buildAffine4Hit({
  settings,
  variants,
  condensation,
  shared,
}: KernelContext): string {
  const {
    chaos,
    rootHiddenGate,
    stateBounds,
    condensationShapes,
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
  } = settings;
  const {
    shadeStride,
    emitterOnlyTrap,
    slabCover,
    bodySlabExt,
    core4ExternalLift,
  } = variants;
  const {
    condensationHitFold,
    condensationLiveHitFold,
    condensationRootDecl,
    condensationRootAttribution,
  } = condensation;
  const { core4Params, lift4Text } = shared;

  // 4D hit-info: surface-material-4d-glsl-hit.ts's shading
  // overload (the out-param surfaceDE), trajectory term for term — the
  // width-4 refined ladder behind the SAME view lift as the value body,
  // under the colors-only convention the fold/affine twins set: best and
  // refinedCert never steer the ladder (keys route the beam,
  // escape/bounding radii route the chains), and the GLSL overload's
  // returned distance is exactly the value side trimmed here. Plain
  // params.maxDepth on purpose, like the other twins.
  const affine4HitInfoText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// 4D hit-info descent (surface-material-4d.ts's shading overload): the
// width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4 validity
// spill, sector-major enumeration, one vec4f half-extent per register —
// behind the value body's view lift, feeding colors only
// (the value side never steers it; see the generator comment).
`
      : `// 4D hit-info descent (surface-material-4d.ts's shading overload): the
// width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4 validity
// spill, sector-major enumeration — behind the value body's view lift,
// feeding colors only (the value side never steers it; see the
// generator comment). Under slabExt=false (the register-pressure probe):
// no half-extent registers — every radius below is a plain length.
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
  let R = params.boundingRadius;
${
  condensationShapes
    ? `  var best = 1e30;
  var aR = ${slabExt ? "segmentRadius4(q, ext)" : "length(q)"};
`
    : ""
}  var aQ = q;
${
  slabExt
    ? `  var aExt = ext;
`
    : ``
}  var aScale = 1.0;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec4f(0.0);
${
  slabExt
    ? `  var bExt = vec4f(0.0);
`
    : ``
}  var bScale = 1.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  var bR = 0.0;\n" : ""}  var bLive = false;
  var v1Q = vec4f(0.0);
${
  slabExt
    ? `  var v1Ext = vec4f(0.0);
`
    : ``
}  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec4f(0.0);
${
  slabExt
    ? `  var v2Ext = vec4f(0.0);
`
    : ``
}  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
${condensationShapes ? "  var bandEnded = false;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "depth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "depth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "depth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "depth", "best", "v2State")}    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;
`
    : ""
}    var c1Key = 1e30;
    var c1Q = vec4f(0.0);
${
  slabExt
    ? `    var c1Ext = vec4f(0.0);
`
    : ``
}    var c1Scale = 1.0;
    var c1R = 0.0;
${condensationShapes ? "    var c1Cert = 0.0;\n" : ""}    var c1Map = 0u;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec4f(0.0);
${
  slabExt
    ? `    var c2Ext = vec4f(0.0);
`
    : ``
}    var c2Scale = 1.0;
    var c2R = 0.0;
${condensationShapes ? "    var c2Cert = 0.0;\n" : ""}    var c3Key = 1e30;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    var c3Q = vec4f(0.0);
${
  slabExt
    ? `    var c3Ext = vec4f(0.0);
`
    : ``
}    var c3Scale = 1.0;
    var c3R = 0.0;
${condensationShapes ? "    var c3Cert = 0.0;\n" : ""}    var c4Key = 1e30;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Q = vec4f(0.0);
${
  slabExt
    ? `    var c4Ext = vec4f(0.0);
`
    : ``
}    var c4Scale = 1.0;
    var c4R = 0.0;
${condensationShapes ? "    var c4Cert = 0.0;\n" : ""}${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}    for (var c = 0u; c < 4u; c++) {
      var pQ = vec4f(0.0);
${
  slabExt
    ? `      var pExt = vec4f(0.0);
`
    : ``
}      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
${
  slabExt
    ? `        pExt = aExt;
`
    : ``
}        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
${
  slabExt
    ? `        pExt = bExt;
`
    : ``
}        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
${
  slabExt
    ? `        pExt = v1Ext;
`
    : ``
}        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
${
  slabExt
    ? `        pExt = v2Ext;
`
    : ``
}        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
${
  slabExt
    ? `      // Sector sweep: sector-major enumeration, the
      // expansion's order, so ladder tie-breaks match the oracle's; the
      // half-extent turns through the same backward step (an isometry
      // maps segments to segments).
`
    : `      // Sector sweep: sector-major enumeration, the
      // expansion's order, so ladder tie-breaks match the oracle's.
`
}      var sQ = pQ;
${
  slabExt
    ? `      var sExt = pExt;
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
          let img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `          var imgExt = vec4f(0.0);
          if (segment) {
            imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
          }
          let r = ${stateBounds ? "select(\n            length(img - stateCenterOf4(j, vec4f(0.0))),\n            segmentRadius4(img, imgExt),\n            segment,\n          )" : "segmentRadius4(img, imgExt)"};
${stateBounds ? `          let boundR = select(R, stateRadiusOf4(j, R), !segment);\n` : ""}`
    : `          let r = length(${stateBounds ? "img - stateCenterOf4(j, vec4f(0.0))" : "img"});${stateBounds ? `\n          let boundR = stateRadiusOf4(j, R);` : ""}
`
}          let key = pScale * (r - ${stateBounds ? "boundR" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `${condensationHitFold("img", "childScale", "depth + 1u", "best", "childState")}          let cert = select(childScale * (r - ${stateBounds ? "stateRadiusOf4(j, R)" : "R"}), 1e30, lastLevel);
`
    : ""
}${
    slabExt
      ? `          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii and extents flow through —
          // the spill ladder routes on radii, the chains descend the
          // extents.
`
      : `          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii flow through — the spill
          // ladder routes on radii.
`
  }          var eKey = key;
          var eQ = img;
${
  slabExt
    ? `          var eExt = imgExt;
`
    : ``
}          var eScale = childScale;
          var eR = r;
${chaos ? "          var eState = childState;\n" : ""}
${condensationShapes ? "          var eCert = cert;\n" : ""}          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = c1Key;
            c2Q = c1Q;
${
  slabExt
    ? `            c2Ext = c1Ext;
`
    : ``
}            c2Scale = c1Scale;
            c2R = c1R;
${chaos ? "            c2State = c1State;\n" : ""}
${condensationShapes ? "            c2Cert = c1Cert;\n" : ""}            c1Key = key;
            c1Q = img;
${
  slabExt
    ? `            c1Ext = imgExt;
`
    : ``
}            c1Scale = childScale;
            c1R = r;
${chaos ? "            c1State = childState;\n" : ""}
${condensationShapes ? "            c1Cert = cert;\n" : ""}            c1Map = j;
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = key;
            c2Q = img;
${
  slabExt
    ? `            c2Ext = imgExt;
`
    : ``
}            c2Scale = childScale;
            c2R = r;
${chaos ? "            c2State = childState;\n" : ""}
${condensationShapes ? "            c2Cert = cert;\n" : ""}          }
          if (eKey < c3Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
${slabExt ? "            let tExt = c4Ext;\n" : ""}            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = c3Key;
            c4Q = c3Q;
${
  slabExt
    ? `            c4Ext = c3Ext;
`
    : ``
}            c4Scale = c3Scale;
            c4R = c3R;
${chaos ? "            c4State = c3State;\n" : ""}
${condensationShapes ? "            c4Cert = c3Cert;\n" : ""}            c3Key = eKey;
            c3Q = eQ;
${
  slabExt
    ? `            c3Ext = eExt;
`
    : ``
}            c3Scale = eScale;
            c3R = eR;
${chaos ? "            c3State = eState;\n" : ""}
${
  condensationShapes
    ? `            c3Cert = eCert;
            eKey = tKey;
            eQ = tQ;
${slabExt ? "            eExt = tExt;\n" : ""}            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          } else if (eKey < c4Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
${slabExt ? "            let tExt = c4Ext;\n" : ""}            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = eKey;
            c4Q = eQ;
${
  slabExt
    ? `            c4Ext = eExt;
`
    : ``
}            c4Scale = eScale;
            c4R = eR;
${chaos ? "            c4State = eState;\n" : ""}
${
  condensationShapes
    ? `            c4Cert = eCert;
            eKey = tKey;
            eQ = tQ;
${slabExt ? "            eExt = tExt;\n" : ""}            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          }
${
  condensationShapes
    ? `          if (eR > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, ${slabExt ? "eExt, " : ""}eR, eScale, depth + 1u${chaos ? ", eState" : ""}));
          } else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            // One level short of the band's opening the stamp expansion
            // folds the first enabled stamps' real terms instead of the
            // invariant-ball terminal; deeper pre-band levels keep the
            // ball terminal.
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"}));
            }
          }
`
    : ""
}        }
      }
    }
    if (depth == 0u) {
      info.firstChoice = i32(c1Map);
    }
    trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
${
  slabExt
    ? `    // Under a slab query rings rides the SEGMENT radius (c1R is one);
    // sheets keeps reading the segment's CENTRE y by design — a shading
    // extra, and a coordinate is what the plane trap wants.
`
    : ``
}    info.rings = min(info.rings, c1R / R);
    info.sheets = min(info.sheets, abs(c1Q.y) / R);
${
  slabExt
    ? `    // Overwritten, not min-tracked: the deepest level's winner is the
    // honest place along the slab segment (the GLSL twin's rule).
    info.sStar = segmentS4(c1Q, c1Ext);
`
    : ``
}    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
${
  condensationShapes
    ? `      if (c1R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
`
    : `      if (c1R <= ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
`
}        aQ = c1Q;
${
  slabExt
    ? `        aExt = c1Ext;
`
    : ``
}        aScale = c1Scale;
${chaos ? "        aState = c1State;\n" : ""}
${condensationShapes ? "        aR = c1R;\n" : ""}        aLive = true;
      }
    }
    if (c2Key < 1e29) {
${
  condensationShapes
    ? `      if (c2R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
`
    : `      if (c2R <= ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
`
}        bQ = c2Q;
${
  slabExt
    ? `        bExt = c2Ext;
`
    : ``
}        bScale = c2Scale;
${chaos ? "        bState = c2State;\n" : ""}
${condensationShapes ? "        bR = c2R;\n" : ""}        bLive = true;
      }
    }
    if (c3Key < 1e29) {
${
  condensationShapes
    ? `      if (c3R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, ${slabExt ? "c3Ext, " : ""}c3R, c3Scale, depth + 1u${chaos ? ", c3State" : ""}));
        }
      } else {
`
    : `      if (c3R <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
`
}        v1Q = c3Q;
${
  slabExt
    ? `        v1Ext = c3Ext;
`
    : ``
}        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
${
  condensationShapes
    ? `      if (c4R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, ${slabExt ? "c4Ext, " : ""}c4R, c4Scale, depth + 1u${chaos ? ", c4State" : ""}));
        }
      } else {
`
    : `      if (c4R <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
`
}        v2Q = c4Q;
${
  slabExt
    ? `        v2Ext = c4Ext;
`
    : ``
}        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "params.maxDepth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "params.maxDepth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "params.maxDepth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "params.maxDepth", "best", "v2State")}  if (aLive && !bandEnded) {
    best = min(best, aScale * (aR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(aState, R), !segment)" : "stateRadiusOf4(aState, R)") : "R"}));
  }
  if (bLive && !bandEnded) {
    best = min(best, bScale * (bR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(bState, R), !segment)" : "stateRadiusOf4(bState, R)") : "R"}));
  }
`
    : ""
}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
${condensationRootAttribution("best")}${emitterOnlyTrap}  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern && !lens && !slabCover ? `  info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));` : ""}
  return info;
}`;
  return affine4HitInfoText(bodySlabExt, core4ExternalLift);
}
