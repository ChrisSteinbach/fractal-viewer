import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";

import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type LensHitSource = ReturnType<typeof buildLensHit>;

export function buildLensHit({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const { lensPost, tiling, pattern } = settings;
  const { slabCover, bodySlabExt, handReach, nearer } = variants;

  // Lens hit-info wrapper (the GLSL lens hit overload
  // term for term): re-run the branch sweep with FULL-width zero-cutoff
  // core calls, tracking the ARGMIN branch's core query (identity-branch
  // fallback, so a fully pruned loop — only reachable off-surface —
  // still hands the core hit call a sane point), then fetch the shading
  // extras from ONE core hit-info call on the winner. The shell guard
  // plain-skips here: there is no caller cutoff and no visible pin in a
  // shading call, exactly the GLSL's shape.
  const lensHitWrapText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
${lensPost ? "  let pq = lensUnpost(p);\n" : ""}  let kind = u32(params.lensParams.x);
  let absW = params.lensParams.z;
  let u = ${lensPost ? "pq" : "p"} * params.lensParams.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    return surfaceDEHitInfoCore(q, li);
  }
  let fr = foldRadiiOf(params.lensFold);
  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec3f(0.0);
  var pre1 = vec3f(0.0);
  var pre2 = vec3f(0.0);
  var dUp = vec3f(0.0);
  var dDn = vec3f(0.0);
  var v = vec3f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  var bestQ = vec3f(
    dot(params.lensM0, u) + params.lensT0,
    dot(params.lensM1, u) + params.lensT1,
    dot(params.lensM2, u) + params.lensT2,
  );
  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec3f(0.0));
    dDn = max(-fr.wall - u, vec3f(0.0));
  } else {
    ru = length(u);
  }
  var branchCount = 81u;
  if (kind == 1u) {
    branchCount = 27u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
    if (kind == 2u || (kind == 3u && b % 27u == 0u)) {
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
    var pre: vec3f;
    var branchRd: f32;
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
    let flr = absW * params.lensFold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    let factor = absW * sfSigma * params.lensParams.w;
    let rq = length(q - params.boundCenter);
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
${handReach("min(best / factor, 1.0e30)", "    ")}    var term = factor * surfaceDECore(q, 0.0, li);
    term = max(term, flr);
    if (${nearer("term", "best")}) {
      best = term;
      bestQ = q;
    }
  }
  return surfaceDEHitInfoCore(bestQ, li);
}`;

  // The 4D lens hit-info wrapper: the sweep above one
  // dimension up, sharing every 4D delta the value wrapper's comment
  // lists (81/3/243 fans, the four-digit box code, segmentRadius4) and
  // the same hoisted VIEW LIFT — the core hit-info takes the lifted 4D
  // query here, exactly like the value core. Shading conventions are the
  // 3D wrapper's: FULL-width zero-cutoff core calls, no visible pin and
  // no cutoff exits (a shading call has neither), the shell guard plain-
  // skipping, and an identity-branch fallback so a fully pruned loop
  // still hands the core hit call a sane point.
  const lens4HitParams = tiling
    ? bodySlabExt
      ? "pFolded: vec4f, pFoldedExt: vec4f"
      : "pFolded: vec4f"
    : slabCover
      ? "qIn: vec4f"
      : "p: vec3f";
  const lens4HitLiftText = tiling
    ? bodySlabExt
      ? `  let pq = pFolded;
  let segment = params.sliceHalfW > 0.0;
  var pExt = pFoldedExt;
`
      : `  let pq = pFolded;
`
    : slabCover
      ? `  let pq = qIn;
`
      : `  let pq = rotorInvApply4(vec4f(p, params.w0));
${
  bodySlabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var pExt = vec4f(0.0);
  if (segment) {
    pExt = rotorInvWCol4() * params.sliceHalfW;
  }
`
    : ``
}`;
  const lens4HitWrapText = /* wgsl */ `fn surfaceDEHitInfo(${lens4HitParams}, li: u32) -> SurfaceHitInfo {
${lens4HitLiftText}${lensPost ? "  let pUnpost = lensUnpost4(pq);\n" : ""}  let kind = u32(params.lens4Params.x);
  let absW = params.lens4Params.z;
  let u = ${lensPost ? "pUnpost" : "pq"} * params.lens4Params.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
${
  pattern
    ? `    var hi = surfaceDEHitInfoCore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}li);
    hi.source4 = q;
    return hi;`
    : `    return surfaceDEHitInfoCore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}li);`
}
  }
  let fr = foldRadiiOf(params.lens4Fold);
${
  bodySlabExt
    ? `  var eu = vec4f(0.0);
  if (segment) {
    eu = ${lensPost ? "lensUnpostLinear4(pExt)" : "pExt"} * params.lens4Params.y;
  }
`
    : ``
}  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec4f(0.0);
  var pre1 = vec4f(0.0);
  var pre2 = vec4f(0.0);
  var dUp = vec4f(0.0);
  var dDn = vec4f(0.0);
  var v = vec4f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  var bestQ = vec4f(
    dot(params.lens4MR0, u),
    dot(params.lens4MR1, u),
    dot(params.lens4MR2, u),
    dot(params.lens4MR3, u),
  ) + params.lens4T;
${
  bodySlabExt
    ? `  var bestExt = vec4f(0.0);
  if (segment) {
    bestExt = vec4f(
      dot(params.lens4MR0, eu),
      dot(params.lens4MR1, eu),
      dot(params.lens4MR2, eu),
      dot(params.lens4MR3, eu),
    );
  }
`
    : ``
}  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec4f(0.0));
    dDn = max(-fr.wall - u, vec4f(0.0));
${
  bodySlabExt
    ? `    if (segment) {
      let ae = abs(eu);
      dUp = max(dUp - ae, vec4f(0.0));
      dDn = max(dDn - ae, vec4f(0.0));
    }
`
    : ``
}  } else {
    ru = length(u);
  }
  var branchCount = 243u;
  if (kind == 1u) {
    branchCount = 81u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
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
    var pre: vec4f;
${
  bodySlabExt
    ? `    var preExt = vec4f(0.0);
`
    : ``
}    var branchRd: f32;
    if (kind == 2u) {
      pre = v;
      branchRd = sfRd;
    } else {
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
  bodySlabExt
    ? `      if (segment) {
        preExt = vec4f(
          select(-eu.x, eu.x, selX == 0u),
          select(-eu.y, eu.y, selY == 0u),
          select(-eu.z, eu.z, selZ == 0u),
          select(-eu.w, eu.w, selW == 0u),
        );
      }
`
    : ``
}      let dd = vec4f(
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
    let flr = absW * params.lens4Fold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
${
  bodySlabExt
    ? `    var qExt = vec4f(0.0);
    if (segment) {
      qExt = vec4f(
        dot(params.lens4MR0, preExt),
        dot(params.lens4MR1, preExt),
        dot(params.lens4MR2, preExt),
        dot(params.lens4MR3, preExt),
      );
    }
`
    : ``
}    let factor = absW * sfSigma * params.lens4Params.w;
${
  bodySlabExt
    ? `    let rq = segmentRadius4(q, qExt);
`
    : `    let rq = length(q);
`
}    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
${handReach("min(best / factor, 1.0e30)", "    ")}    var term = factor * surfaceDECore(q, ${bodySlabExt ? "qExt, " : ""}0.0, li);
    term = max(term, flr);
    if (${nearer("term", "best")}) {
      best = term;
      bestQ = q;
${
  bodySlabExt
    ? `      bestExt = qExt;
`
    : ``
}    }
  }
${
  pattern
    ? bodySlabExt
      ? `  // Pattern only: the fold-final source is the WINNING BRANCH TUPLE
  // (the frame oracle's bestQ + sStar * bestExt — the branch centre plus
  // the hit's place along the transported segment; inverse maps preserve
  // the segment parameterization). The core's own fill ran at its query
  // with the slab centre w, so the wrapper overwrites it with the
  // branch's transported tuple.
  var hi = surfaceDEHitInfoCore(bestQ, bestExt, li);
  hi.source4 = bestQ + hi.sStar * bestExt;
  return hi;`
      : `  var hi = surfaceDEHitInfoCore(bestQ, li);
  hi.source4 = bestQ;
  return hi;`
    : `  return surfaceDEHitInfoCore(bestQ, ${bodySlabExt ? "bestExt, " : ""}li);`
}
}`;
  return { lensHitWrapText, lens4HitWrapText };
}
