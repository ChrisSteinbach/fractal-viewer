import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildAffine({
  settings,
  variants,
  condensation,
  shared,
}: KernelContext): KernelCore {
  const {
    schedule,
    chaos,
    rootHiddenGate,
    rootHiddenCertGate,
    stateBounds,
    condensationShapes,
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
  } = settings;
  const { shadeStride, emitterOnlyTrap, blockBranch } = variants;
  const {
    condensationHitFold,
    condensationLiveHitFold,
    condensationRootDecl,
    condensationRootAttribution,
  } = condensation;
  const { descentPrologue } = shared;

  // Affine hit-info descent (surface-material-glsl-affine-hit.ts's affine shading
  // overload, trajectory term for term): the width-4 refined ladder
  // WITHOUT its value side — `best`/`refinedCert` never steer the ladder
  // (keys route the beam, escape/bounding radii route the chains), and
  // the fold twin above set the convention: the shading descent feeds
  // colors only, so the value folds are trimmed rather than mirrored.
  // Plain params.maxDepth on purpose, like the fold twin.
  const affineHitInfoText = /* wgsl */ `// Affine hit-info descent (surface-material.ts's affine shading
// overload): the width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4
// validity spill, sector-major enumeration — feeding colors
// only (the value side never steers it; see the generator comment).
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
  let R = params.boundingRadius;
${
  condensationShapes
    ? `  var best = 1e30;
  var aR = length(q - params.boundCenter);
`
    : ""
}  var aQ = q;
  var aScale = 1.0;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec3f(0.0);
  var bScale = 1.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  var bR = 0.0;\n" : ""}  var bLive = false;
  var v1Q = vec3f(0.0);
  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec3f(0.0);
  var v2Scale = 1.0;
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
    var c1Q = vec3f(0.0);
    var c1Scale = 1.0;
    var c1R = 0.0;
${condensationShapes ? "    var c1Cert = 0.0;\n" : ""}    var c1Map = 0u;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec3f(0.0);
    var c2Scale = 1.0;
    var c2R = 0.0;
${condensationShapes ? "    var c2Cert = 0.0;\n" : ""}    var c3Key = 1e30;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    var c3Q = vec3f(0.0);
    var c3Scale = 1.0;
    var c3R = 0.0;
${condensationShapes ? "    var c3Cert = 0.0;\n" : ""}    var c4Key = 1e30;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Q = vec3f(0.0);
    var c4Scale = 1.0;
    var c4R = 0.0;
${condensationShapes ? "    var c4Cert = 0.0;\n" : ""}${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}    for (var c = 0u; c < 4u; c++) {
      var pQ = vec3f(0.0);
      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
      // Sector sweep: sector-major enumeration, the expanded
      // slot list's order, so ladder tie-breaks match the oracle's.
      var sQ = pQ;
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
          let img = mapApply(m, mapUnpost(m, sQ));
          let r = length(img - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"});
          let key = pScale * (r - ${stateBounds ? "stateRadiusOf(j, R)" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}${condensationHitFold("img", "childScale", "depth + 1u", "best", "childState")}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : ""}          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii flow through — the spill
          // ladder routes on them.
          var eKey = key;
          var eQ = img;
          var eScale = childScale;
          var eR = r;
${chaos ? "          var eState = childState;\n" : ""}
${condensationShapes ? "          var eCert = cert;\n" : ""}          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = c1Key;
            c2Q = c1Q;
            c2Scale = c1Scale;
            c2R = c1R;
${chaos ? "            c2State = c1State;\n" : ""}
${condensationShapes ? "            c2Cert = c1Cert;\n" : ""}            c1Key = key;
            c1Q = img;
            c1Scale = childScale;
            c1R = r;
${chaos ? "            c1State = childState;\n" : ""}
${condensationShapes ? "            c1Cert = cert;\n" : ""}            c1Map = j;
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = key;
            c2Q = img;
            c2Scale = childScale;
            c2R = r;
${chaos ? "            c2State = childState;\n" : ""}
${condensationShapes ? "            c2Cert = cert;\n" : ""}          }
          if (eKey < c3Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = c3Key;
            c4Q = c3Q;
            c4Scale = c3Scale;
            c4R = c3R;
${chaos ? "            c4State = c3State;\n" : ""}
${condensationShapes ? "            c4Cert = c3Cert;\n" : ""}            c3Key = eKey;
            c3Q = eQ;
            c3Scale = eScale;
            c3R = eR;
${chaos ? "            c3State = eState;\n" : ""}
${
  condensationShapes
    ? `            c3Cert = eCert;
            eKey = tKey;
            eQ = tQ;
            eScale = tScale;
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
            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = eKey;
            c4Q = eQ;
            c4Scale = eScale;
            c4R = eR;
${chaos ? "            c4State = eState;\n" : ""}
${
  condensationShapes
    ? `            c4Cert = eCert;
            eKey = tKey;
            eQ = tQ;
            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          }
${
  condensationShapes
    ? `          if (eR > ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, eR, eScale, depth + 1u${chaos ? ", eState" : ""}));
          } else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            // One level short of the band's opening the stamp expansion
            // folds the first enabled stamps' real terms instead of the
            // invariant-ball terminal; deeper pre-band levels keep the
            // ball terminal.
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? "stateRadiusOf(eState, R)" : "R"}));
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
    info.rings = min(info.rings, c1R / R);
    info.sheets = min(info.sheets, abs(c1Q.y) / R);
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
${
  condensationShapes
    ? `      if (c1R > ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
`
    : `      if (c1R <= ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
`
}        aQ = c1Q;
        aScale = c1Scale;
${chaos ? "        aState = c1State;\n" : ""}
${condensationShapes ? "        aR = c1R;\n" : ""}        aLive = true;
      }
    }
    if (c2Key < 1e29) {
${
  condensationShapes
    ? `      if (c2R > ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
`
    : `      if (c2R <= ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
`
}        bQ = c2Q;
        bScale = c2Scale;
${chaos ? "        bState = c2State;\n" : ""}
${condensationShapes ? "        bR = c2R;\n" : ""}        bLive = true;
      }
    }
    if (c3Key < 1e29) {
${
  condensationShapes
    ? `      if (c3R > ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, c3R, c3Scale, depth + 1u${chaos ? ", c3State" : ""}));
        }
      } else {
`
    : `      if (c3R <= ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
`
}        v1Q = c3Q;
        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
${
  condensationShapes
    ? `      if (c4R > ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, c4R, c4Scale, depth + 1u${chaos ? ", c4State" : ""}));
        }
      } else {
`
    : `      if (c4R <= ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
`
}        v2Q = c4Q;
        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "params.maxDepth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "params.maxDepth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "params.maxDepth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "params.maxDepth", "best", "v2State")}  if (aLive && !bandEnded) {
    best = min(best, aScale * (aR - ${stateBounds ? "stateRadiusOf(aState, R)" : "R"}));
  }
  if (bLive && !bandEnded) {
    best = min(best, bScale * (bR - ${stateBounds ? "stateRadiusOf(bState, R)" : "R"}));
  }
`
    : ""
}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
${condensationRootAttribution("best")}${emitterOnlyTrap}  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(q, 0.0);` : ""}
  return info;
}`;

  // The AFFINE core: `descend`'s refine=TRUE path —
  // {@link estimateDistanceRefined}, the estimator a fold-free base map
  // set is entitled to — ported term for term from its GLSL mirror
  // (`surface-material-glsl-affine.ts`, the f32 formulation reference).
  // FIXED width 4, exactly as that mirror hardcodes it: A/B are the beam
  // chains, V1/V2 the rank-3/4 validity slots, which hold the
  // level's rank-3/4 candidates ONLY while those stay in-sphere. Every
  // escaped sibling folds the REFINED sibling certificate, under the
  // oracle's laziness guard (refinement can only RAISE a certificate, so
  // a fold whose plain certificate already fails to beat the running min
  // is skipped whole — bit-exact). `opts.width`, `sharedFrontier` and
  // `bnbStage2` are all inert here.
  const affineDescentText = /* wgsl */ `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCertValue): the
// certificate becomes childScale * max(r - R, min_j sigmaMin_j *
// (|invMap_j(img)| - R)) — never below the plain childScale * (r - R).
// "Every map" means every (sector, base map) pair, which the sector
// sweep spells out where the expanded slot list used to.
fn refinedCert(img: vec3f, r: f32, childScale: f32${
    condensationShapes || schedule || chaos ? ", depth: u32" : ""
  }${chaos ? ", currentState: u32" : ""}) -> f32 {
  var inner = ${
    condensationShapes
      ? `condensationTerm(img, 1.0, depth${chaos ? ", currentState" : ""})`
      : "1e30"
  };
  var sImg = img;
  for (var k = 0u; k < params.symOrder; k++) {
    if (k > 0u) {
      sImg = stepSector(sImg);
    }
    for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenCertGate("      ")}${
    chaos
      ? `      if (!chaosAllows(j, currentState)) {
        continue;
      }
`
      : ""
  }
      let m = maps[j];
      let jImg = mapApply(m, mapUnpost(m, sImg));
      inner = min(
        inner,
        m.p0.x * (length(jImg - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"}) - ${stateBounds ? "stateRadiusOf(j, params.boundingRadius)" : "params.boundingRadius"}),
      );
    }
  }
  return childScale * max(r - ${stateBounds ? "stateRadiusOf(currentState, params.boundingRadius)" : "params.boundingRadius"}, inner);
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
${descentPrologue}
${blockBranch("vec4f(q, 0.0)", "maxDepth", "finalSigmaMin")}  // Chain A starts at the (lensed) query; B idles until beam selection
  // fills it. Each chain carries the contraction accumulated INCLUDING
  // its own map and the radius it was selected at — scale * (r - R) is
  // its terminal bound. The validity chains carry no R field: unlike A/B
  // they never fold a terminal (see past the loop), and expansion
  // re-derives every child radius.
  var aQ = q;
  var aScale = 1.0;
  var aR = startR;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec3f(0.0);
  var bScale = 1.0;
  var bR = 0.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
  var bLive = false;
  var v1Q = vec3f(0.0);
  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec3f(0.0);
  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
${condensationShapes ? "  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }${
      condensationShapes
        ? `
    if (aLive) {
      best = min(best, condensationTerm(aQ, aScale, depth${chaos ? ", aState" : ""}));
    }
    if (bLive) {
      best = min(best, condensationTerm(bQ, bScale, depth${chaos ? ", bState" : ""}));
    }
    if (v1Live) {
      best = min(best, condensationTerm(v1Q, v1Scale, depth${chaos ? ", v1State" : ""}));
    }
    if (v2Live) {
      best = min(best, condensationTerm(v2Q, v2Scale, depth${chaos ? ", v2State" : ""}));
    }
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    // The four smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate
    // fold below.
    var c1Key = 1e30;
    var c1Q = vec3f(0.0);
    var c1Scale = 1.0;
    var c1R = 0.0;
    var c1Cert = 0.0;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec3f(0.0);
    var c2Scale = 1.0;
    var c2R = 0.0;
    var c2Cert = 0.0;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
    // by everything the top-2 ladder evicts, so the pair holds exactly
    // the level's third- and fourth-smallest keys.
    var c3Key = 1e30;
    var c3Q = vec3f(0.0);
    var c3Scale = 1.0;
    var c3R = 0.0;
    var c3Cert = 0.0;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Key = 1e30;
    var c4Q = vec3f(0.0);
    var c4Scale = 1.0;
    var c4R = 0.0;
    var c4Cert = 0.0;
${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}
    for (var c = 0u; c < 4u; c++) {
      var pQ = vec3f(0.0);
      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
      // Sector sweep: the chain point turns one step per
      // kaleidoscope sector and every BASE map is applied to it there,
      // so the candidates — and their SECTOR-MAJOR enumeration order,
      // the order the expanded slot list was built in — are exactly the
      // ones the expansion produced, and the ladders below break ties
      // the same way.
      var sQ = pQ;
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
          let img = mapApply(m, mapUnpost(m, sQ));
          let r = length(img - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"});
          let key = pScale * (r - ${stateBounds ? "stateRadiusOf(j, R)" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `          best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : stateBounds ? `          let cert = childScale * (r - stateRadiusOf(j, R));\n` : "          let cert = childScale * (r - R);\n"}          // Exactly one tuple leaves the top-2 ladder per candidate —
          // the displaced runner-up, or the candidate itself. It spills
          // into the rank-3/4 ladder or folds below; empty-slot
          // sentinels flow through both harmlessly (key 1e30 never
          // inserts, r = 0 never folds).
          var eKey = key;
          var eQ = img;
          var eScale = childScale;
          var eR = r;
          var eCert = cert;
${chaos ? "          var eState = childState;\n" : ""}
          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = c1Key;
            c2Q = c1Q;
            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
${chaos ? "            c2State = c1State;\n" : ""}
            c1Key = key;
            c1Q = img;
            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
${chaos ? "            c1State = childState;\n" : ""}
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = key;
            c2Q = img;
            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
${chaos ? "            c2State = childState;\n" : ""}
          }
          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, scale, radius, certificate) survive, and width 4 is
          // fixed here, so there is no tKey.
          if (eKey < c3Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = c3Key;
            c4Q = c3Q;
            c4Scale = c3Scale;
            c4R = c3R;
            c4Cert = c3Cert;
${chaos ? "            c4State = c3State;\n" : ""}
            c3Key = eKey;
            c3Q = eQ;
            c3Scale = eScale;
            c3R = eR;
            c3Cert = eCert;
${chaos ? "            c3State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          } else if (eKey < c4Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = eKey;
            c4Q = eQ;
            c4Scale = eScale;
            c4R = eR;
            c4Cert = eCert;
${chaos ? "            c4State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          }
          // The tuple leaving the beam frontier: an escaped candidate
          // folds its REFINED certificate (which closes the
          // barely-escaped-sibling balloon), skipped whole when its
          // PLAIN certificate cannot beat the running min anyway (the
          // oracle's laziness guard, bit-exact); an in-sphere tuple
          // carries no positive certificate — it can only get here past
          // FOUR smaller keys, the shrunken validity-slot residual drop.
          if (eR > ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, eR, eScale${
              condensationShapes || schedule || chaos ? ", depth + 1u" : ""
            }${chaos ? ", eState" : ""}));
            // Cutoff exit plus the value-exact sphere-floor pin:
            // the folded certificate is FINALIZED (already refined) and
            // best only falls from here, so once best is at or below
            // sphereBound the return is pinned no matter how much
            // further it falls, and short of that the settled verdict
            // against the caller's cutoff cannot be lifted back either.
            if (
              best <= sphereBound ||
              best * params.finalSigmaMin < bailBelow
            ) {
              return max(best, sphereBound) * params.finalSigmaMin;
            }
          }${
            condensationShapes
              ? ` else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? "stateRadiusOf(eState, R)" : "R"}));
            }
          }`
              : ""
          }
        }
      }
    }
    // Promote: the best candidate continues as chain A, the runner-up as
    // chain B; past the escape radius a candidate folds its terminal and
    // dies instead (deeper refinement cannot improve the min). Ranks 3/4
    // continue as validity chains ONLY while in-sphere; escaped, they
    // fold the same refined certificate they would have folded without
    // the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
      if (c1R > ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
        aQ = c1Q;
        aScale = c1Scale;
        aR = c1R;
${chaos ? "        aState = c1State;\n" : ""}
        aLive = true;
      }
    }
    if (c2Key < 1e29) {
      if (c2R > ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
        bQ = c2Q;
        bScale = c2Scale;
        bR = c2R;
${chaos ? "        bState = c2State;\n" : ""}
        bLive = true;
      }
    }
    if (c3Key < 1e29) {
      if (c3R > ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, c3R, c3Scale${
            condensationShapes || schedule || chaos ? ", depth + 1u" : ""
          }${chaos ? ", c3State" : ""}));
        }
      } else {
        v1Q = c3Q;
        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
      if (c4R > ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, c4R, c4Scale${
            condensationShapes || schedule || chaos ? ", depth + 1u" : ""
          }${chaos ? ", c4State" : ""}));
        }
      } else {
        v2Q = c4Q;
        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
    // The same two exits covering the four promote folds in one test:
    // each either wrote a SETTLED bound into best (refined at the two
    // validity-slot sites, the deliberately plain escape-radius bound at
    // the other two) or continued a chain. Deliberately NOT a break: the
    // terminal bounds past the loop are folds the FULL descent only
    // makes at the depth cap, and folding one here could drop best below
    // a value that descent never reaches.
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
  // Terminal bound of the chains alive at the depth cap (the KIFS
  // last-value formula): non-positive when the chain tracked the
  // attractor all the way down. Validity chains fold NO cap terminal —
  // deliberately asymmetric with A/B: in-sphere means inside the
  // bounding SPHERE, not near the attractor, so their cap terminal is a
  // vacuous negative bound (folding them was measured to change
  // nothing, so the omission is on principle, not cost).
${
  condensationShapes
    ? `  if (aLive) {
    best = min(best, condensationTerm(aQ, aScale, maxDepth${chaos ? ", aState" : ""}));
  }
  if (bLive) {
    best = min(best, condensationTerm(bQ, bScale, maxDepth${chaos ? ", bState" : ""}));
  }
  if (v1Live) {
    best = min(best, condensationTerm(v1Q, v1Scale, maxDepth${chaos ? ", v1State" : ""}));
  }
  if (v2Live) {
    best = min(best, condensationTerm(v2Q, v2Scale, maxDepth${chaos ? ", v2State" : ""}));
  }
`
    : ""
}  if (${condensationShapes ? "aLive && !bandEnded" : "aLive"}) {
    best = min(best, aScale * (aR - ${stateBounds ? "stateRadiusOf(aState, R)" : "R"}));
  }
  if (${condensationShapes ? "bLive && !bandEnded" : "bLive"}) {
    best = min(best, bScale * (bR - ${stateBounds ? "stateRadiusOf(bState, R)" : "R"}));
  }
  return max(best, sphereBound) * params.finalSigmaMin;
}`;
  return {
    rawCoreHitInfoText: affineHitInfoText,
    rawDescentBlock: `// descend's refine=true path (surface-de.ts) — the estimator the
// AFFINE GLSL marches, in that mirror's f32 formulation. Fixed width 4.
${affineDescentText}`,
  };
}
