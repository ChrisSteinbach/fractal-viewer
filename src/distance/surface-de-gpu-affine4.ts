import { buildAffine4Hit } from "./surface-de-gpu-affine4-hit";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildAffine4(context: KernelContext): KernelCore {
  const { settings, variants, shared } = context;
  const {
    schedule,
    chaos,
    rootHiddenGate,
    rootHiddenCertGate,
    stateBounds,
    condensationShapes,
  } = settings;
  const { bodySlabExt, core4ExternalLift, searchStart, blockBranch } = variants;
  const { core4Params, lift4Text } = shared;

  // The AFFINE4 core: estimateDistance4Refined
  // (surface-de-4d.ts) behind the view lift — the 4D GLSL tracer's
  // estimator (surface-material-4d-glsl-descent.ts's plain surfaceDE overload, the
  // f32 formulation this port follows line for line) in WGSL. Section
  // for section it is the AFFINE ladder above one dimension up, at the
  // oracle's FIXED width 4 (`wide` true, `extra` 2 — its width
  // conditionals collapse exactly as the GLSL's): A/B beam chains +
  // V1/V2 validity slots, the 4D spike's refined certificate under
  // the laziness guard at every refined fold site. New here:
  // the view-lift prologue (rotor + w0, the GLSL's uInvRotor line), the
  // slice-thickness slab query — one vec4f half-extent register beside every
  // point, moved by LINEAR parts alone and gated on the dynamically
  // uniform `segment` flag, segmentRadius4 in place of every |q| — and
  // the sector sweep stepping one whole backward 4x4. NO
  // footprint depth cap (the 4D oracle takes none; the packer throws on
  // one), so the loop runs plain params.maxDepth. `opts.width`,
  // `sharedFrontier` and `bnbStage2` are all inert here, like "affine".
  const affine4DescentText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCert closure — the 4D spike's
// measured ghost-eliminator, with its laziness guard riding at every
// call site): the certificate becomes childScale * max(r - R,
// min_j sigmaMin_j * (segmentRadius(invMap_j(img)) - R)) — never below
// the plain childScale * (r - R). "Every map" means every (sector, base
// map) pair, the candidate's half-extent sweeping alongside by
// LINEAR parts alone; segment is recomputed from
// params.sliceHalfW — the 4D GLSL's free-function move, dynamically
// uniform, so both branches cost nothing across a dispatch.
`
      : `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCert closure — the 4D spike's
// measured ghost-eliminator, with its laziness guard riding at every
// call site): the certificate becomes childScale * max(r - R,
// min_j sigmaMin_j * (length(invMap_j(img)) - R)) — never below the
// plain childScale * (r - R). "Every map" means every (sector, base
// map) pair. Under slabExt=false (the register-pressure probe): no
// half-extent register — img is a point, not a segment.
`
  }${
    slabExt
      ? `fn refinedCert(img: vec4f, imgExt: vec4f, r: f32, childScale: f32${
          condensationShapes || schedule || chaos ? ", depth: u32" : ""
        }${chaos ? ", currentState: u32" : ""}) -> f32 {
`
      : `fn refinedCert(img: vec4f, r: f32, childScale: f32${
          condensationShapes || schedule || chaos ? ", depth: u32" : ""
        }${chaos ? ", currentState: u32" : ""}) -> f32 {
`
  }${
    slabExt
      ? `  let segment = params.sliceHalfW > 0.0;
`
      : ``
  }  var inner = ${
    condensationShapes
      ? `condensationTerm(img, 1.0, depth${chaos ? ", currentState" : ""})`
      : "1e30"
  };
  var sImg = img;
${
  slabExt
    ? `  var sExt = imgExt;
`
    : ``
}  for (var k = 0u; k < params.symOrder; k++) {
    if (k > 0u) {
      sImg = stepSector4(sImg);
${
  slabExt
    ? `      if (segment) {
        sExt = stepSector4(sExt);
      }
`
    : ``
}    }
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
      let jImg = mapApply4(m, mapUnpost4(m, sImg));
${
  slabExt
    ? `      var jExt = vec4f(0.0);
      if (segment) {
        jExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
      }
`
    : ``
}      inner = min(
        inner,
${
  slabExt
    ? `${stateBounds ? `        m.p0.x * (select(segmentRadius4(jImg, jExt), length(jImg - stateCenterOf4(j, vec4f(0.0))), !segment) - select(params.boundingRadius, stateRadiusOf4(j, params.boundingRadius), !segment)),` : `        m.p0.x * (segmentRadius4(jImg, jExt) - params.boundingRadius),`}
`
    : `${stateBounds ? `        m.p0.x * (length(jImg - stateCenterOf4(j, vec4f(0.0))) - stateRadiusOf4(j, params.boundingRadius)),` : `        m.p0.x * (length(jImg) - params.boundingRadius),`}
`
}      );
    }
  }
  return childScale * max(r - ${stateBounds ? (slabExt ? "select(params.boundingRadius, stateRadiusOf4(currentState, params.boundingRadius), !segment)" : "stateRadiusOf4(currentState, params.boundingRadius)") : "params.boundingRadius"}, inner);
}

fn surfaceDE(${core4Params("pIn", slabExt, lens)}, cutoff: f32, li: u32) -> f32 {
${lift4Text(
  "pIn",
  slabExt
    ? `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue. The slab query's half-extent is the rotor's w
  // column times sliceHalfW — a view-frame w displacement lifted into
  // the attractor frame — and the lens moves it by its LINEAR part
  // alone (a translation slides a segment's centre, never its extent).
`
    : `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue. Under slabExt=false (the register-pressure probe): no
  // half-extent register — q is a point, not a segment.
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
${blockBranch("q", "params.maxDepth", "final4SigmaMin", slabExt ? " && !segment" : "")}${
    slabExt
      ? `  // Chain A starts at the (lifted, lensed) query; B idles until beam
  // selection fills it. Each chain carries the contraction accumulated
  // INCLUDING its own map, the radius it was selected at — scale *
  // (r - R) is its terminal bound — and its own segment half-extent,
  // one vec4f where the oracle unrolls a 4-element buffer. The validity
  // chains carry no R field: unlike A/B they never fold a terminal (see
  // past the loop), and expansion re-derives every child radius.
`
      : `  // Chain A starts at the (lifted, lensed) query; B idles until beam
  // selection fills it. Each chain carries the contraction accumulated
  // INCLUDING its own map and the radius it was selected at — scale *
  // (r - R) is its terminal bound. The validity chains carry no R
  // field: unlike A/B they never fold a terminal (see past the loop),
  // and expansion re-derives every child radius.
`
  }  var aQ = q;
${
  slabExt
    ? `  var aExt = ext;
`
    : ``
}  var aScale = 1.0;
  var aR = startR;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec4f(0.0);
${
  slabExt
    ? `  var bExt = vec4f(0.0);
`
    : ``
}  var bScale = 1.0;
  var bR = 0.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
  var bLive = false;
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
  // NO cone-footprint depth cap in this core — the 4D oracle takes
  // none (packSurface4GpuParams throws on a nonzero footprint), so the
  // loop runs plain params.maxDepth.
${condensationShapes ? "  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < params.maxDepth; depth++) {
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
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    // The four smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate
    // fold below.
    var c1Key = 1e30;
    var c1Q = vec4f(0.0);
${
  slabExt
    ? `    var c1Ext = vec4f(0.0);
`
    : ``
}    var c1Scale = 1.0;
    var c1R = 0.0;
    var c1Cert = 0.0;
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
    var c2Cert = 0.0;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
    // by everything the top-2 ladder evicts, so the pair holds exactly
    // the level's third- and fourth-smallest keys.
    var c3Key = 1e30;
    var c3Q = vec4f(0.0);
${
  slabExt
    ? `    var c3Ext = vec4f(0.0);
`
    : ``
}    var c3Scale = 1.0;
    var c3R = 0.0;
    var c3Cert = 0.0;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Key = 1e30;
    var c4Q = vec4f(0.0);
${
  slabExt
    ? `    var c4Ext = vec4f(0.0);
`
    : ``
}    var c4Scale = 1.0;
    var c4R = 0.0;
    var c4Cert = 0.0;
${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}
    for (var c = 0u; c < 4u; c++) {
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
    ? `      // Sector sweep (the 3D shape one dimension up): the
      // chain point — and, under a slab query, its half-extent, since
      // the backward step is an isometry taking segments to segments —
      // turns one step per kaleidoscope sector and every BASE map is
      // applied to it there, SECTOR-MAJOR (the expansion's k*n + i slot
      // order), so the candidate stream and the ladders' tie-breaks are
      // exactly the expansion's.
`
    : `      // Sector sweep (the 3D shape one dimension up): the
      // chain point turns one step per kaleidoscope sector and every
      // BASE map is applied to it there, SECTOR-MAJOR (the expansion's
      // k*n + i slot order), so the candidate stream and the ladders'
      // tie-breaks are exactly the expansion's.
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
    ? `          // GpuMap4 keeps translation in its own t field, so the
          // linear apply IS the inverse map's linear part — all a
          // segment's half-extent ever sees.
          var imgExt = vec4f(0.0);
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
    ? `          best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf4(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : stateBounds ? `          let cert = childScale * (r - stateRadiusOf4(j, R));\n` : "          let cert = childScale * (r - R);\n"}          // Exactly one tuple leaves the top-2 ladder per candidate —
          // the displaced runner-up, or the candidate itself. It spills
          // into the rank-3/4 ladder or folds below; empty-slot
          // sentinels flow through both harmlessly (key 1e30 never
          // inserts, r = 0 never folds).
          var eKey = key;
          var eQ = img;
${
  slabExt
    ? `          var eExt = imgExt;
`
    : ``
}          var eScale = childScale;
          var eR = r;
          var eCert = cert;
${chaos ? "          var eState = childState;\n" : ""}
          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = c1Key;
            c2Q = c1Q;
${
  slabExt
    ? `            c2Ext = c1Ext;
`
    : ``
}            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
${chaos ? "            c2State = c1State;\n" : ""}
            c1Key = key;
            c1Q = img;
${
  slabExt
    ? `            c1Ext = imgExt;
`
    : ``
}            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
${chaos ? "            c1State = childState;\n" : ""}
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
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = key;
            c2Q = img;
${
  slabExt
    ? `            c2Ext = imgExt;
`
    : ``
}            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
${chaos ? "            c2State = childState;\n" : ""}
          }
${
  slabExt
    ? `          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, extent, scale, radius, certificate) survive, and
          // width 4 is fixed here, so there is no tKey.
`
    : `          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, scale, radius, certificate) survive, and width 4 is
          // fixed here, so there is no tKey.
`
}          if (eKey < c3Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
${
  slabExt
    ? `            let tExt = c4Ext;
`
    : ``
}            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = c3Key;
            c4Q = c3Q;
${
  slabExt
    ? `            c4Ext = c3Ext;
`
    : ``
}            c4Scale = c3Scale;
            c4R = c3R;
            c4Cert = c3Cert;
${chaos ? "            c4State = c3State;\n" : ""}
            c3Key = eKey;
            c3Q = eQ;
${
  slabExt
    ? `            c3Ext = eExt;
`
    : ``
}            c3Scale = eScale;
            c3R = eR;
            c3Cert = eCert;
${chaos ? "            c3State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
${
  slabExt
    ? `            eExt = tExt;
`
    : ``
}            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          } else if (eKey < c4Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
${
  slabExt
    ? `            let tExt = c4Ext;
`
    : ``
}            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = eKey;
            c4Q = eQ;
${
  slabExt
    ? `            c4Ext = eExt;
`
    : ``
}            c4Scale = eScale;
            c4R = eR;
            c4Cert = eCert;
${chaos ? "            c4State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
${
  slabExt
    ? `            eExt = tExt;
`
    : ``
}            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          }
          // The tuple leaving the beam frontier: an escaped candidate
          // folds its REFINED certificate (which closes the
          // barely-escaped-sibling ghost), skipped whole when its PLAIN
          // certificate cannot beat the running min anyway (the
          // oracle's laziness guard, bit-exact); an in-sphere
          // tuple carries no positive certificate — it can only get
          // here past FOUR smaller keys, the shrunken validity-slot
          // residual drop.
          if (eR > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && eCert < best) {
${
  slabExt
    ? `            best = min(best, refinedCert(eQ, eExt, eR, eScale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", eState" : ""}));
`
    : `            best = min(best, refinedCert(eQ, eR, eScale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", eState" : ""}));
`
}            // Cutoff exit plus the value-exact sphere-floor pin:
            // the folded certificate is FINALIZED (already refined) and
            // best only falls from here, so once best is at or below
            // sphereBound the return is pinned no matter how much
            // further it falls, and short of that the settled verdict
            // against the caller's cutoff cannot be lifted back either.
            if (
              best <= sphereBound ||
              best * params.final4SigmaMin < bailBelow
            ) {
              return max(best, sphereBound) * params.final4SigmaMin;
            }
          }${
            condensationShapes
              ? ` else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"}));
            }
          }`
              : ""
          }
        }
      }
    }
    // Promote: the best candidate continues as chain A, the runner-up as
    // chain B; past the escape radius a candidate folds its PLAIN
    // terminal and dies instead (deeper refinement cannot improve the
    // min). Ranks 3/4 continue as validity chains ONLY while in-sphere;
    // escaped, they fold the same refined certificate they would have
    // folded without the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
      if (c1R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
        aQ = c1Q;
${
  slabExt
    ? `        aExt = c1Ext;
`
    : ``
}        aScale = c1Scale;
        aR = c1R;
${chaos ? "        aState = c1State;\n" : ""}
        aLive = true;
      }
    }
    if (c2Key < 1e29) {
      if (c2R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
        bQ = c2Q;
${
  slabExt
    ? `        bExt = c2Ext;
`
    : ``
}        bScale = c2Scale;
        bR = c2R;
${chaos ? "        bState = c2State;\n" : ""}
        bLive = true;
      }
    }
    if (c3Key < 1e29) {
      if (c3R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
        if (c3Cert < best) {
${
  slabExt
    ? `          best = min(best, refinedCert(c3Q, c3Ext, c3R, c3Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c3State" : ""}));
`
    : `          best = min(best, refinedCert(c3Q, c3R, c3Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c3State" : ""}));
`
}        }
      } else {
        v1Q = c3Q;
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
      if (c4R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
        if (c4Cert < best) {
${
  slabExt
    ? `          best = min(best, refinedCert(c4Q, c4Ext, c4R, c4Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c4State" : ""}));
`
    : `          best = min(best, refinedCert(c4Q, c4R, c4Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c4State" : ""}));
`
}        }
      } else {
        v2Q = c4Q;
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
    // The same two exits covering the four promote folds in one test:
    // each either wrote a SETTLED bound into best (refined at the two
    // validity-slot sites, the deliberately plain escape-radius bound at
    // the other two) or continued a chain. Deliberately NOT a break: the
    // terminal bounds past the loop are folds the FULL descent only
    // makes at the depth cap, and folding one here could drop best below
    // a value that descent never reaches.
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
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
    best = min(best, condensationTerm(aQ, aScale, params.maxDepth${chaos ? ", aState" : ""}));
  }
  if (bLive) {
    best = min(best, condensationTerm(bQ, bScale, params.maxDepth${chaos ? ", bState" : ""}));
  }
  if (v1Live) {
    best = min(best, condensationTerm(v1Q, v1Scale, params.maxDepth${chaos ? ", v1State" : ""}));
  }
  if (v2Live) {
    best = min(best, condensationTerm(v2Q, v2Scale, params.maxDepth${chaos ? ", v2State" : ""}));
  }
`
    : ""
}  if (${condensationShapes ? "aLive && !bandEnded" : "aLive"}) {
    best = min(best, aScale * (aR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(aState, R), !segment)" : "stateRadiusOf4(aState, R)") : "R"}));
  }
  if (${condensationShapes ? "bLive && !bandEnded" : "bLive"}) {
    best = min(best, bScale * (bR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(bState, R), !segment)" : "stateRadiusOf4(bState, R)") : "R"}));
  }
  return max(best, sphereBound) * params.final4SigmaMin;
}`;
  return {
    rawCoreHitInfoText: buildAffine4Hit(context),
    rawDescentBlock: `// estimateDistance4Refined (surface-de-4d.ts) behind the view lift —
// the estimator the 4D GLSL tracer marches (surface-material-4d.ts), in
// that mirror's f32 formulation. Fixed width 4.
${affine4DescentText(bodySlabExt, core4ExternalLift)}`,
  };
}
