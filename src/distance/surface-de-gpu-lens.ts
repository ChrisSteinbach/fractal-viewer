import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";
import { swirlLensShaderSource } from "./swirl-lens-shader";

import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { KernelCore } from "./surface-de-gpu-context";
import type { CoverSource } from "./surface-de-gpu-cover";

export type LensSource = ReturnType<typeof buildLens>;

export function buildLens({
  settings,
  variants,
  core: coreSource,
  cover,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  core: KernelCore;
  cover: CoverSource;
}) {
  const { core, lens, lensPost, core4, tiling } = settings;
  const {
    slabCover,
    bodySlabExt,
    probeWidth,
    coveredProbe,
    searchStart,
    handReach,
    nearer,
  } = variants;
  const { rawDescentBlock } = coreSource;
  const {
    scheduleKernelCore,
    coverValueWrapText,
    coverWinnerDecl,
    coverProbeWrapText,
    coverFloorProbeWrapText,
  } = cover;

  const descentBlock = scheduleKernelCore(rawDescentBlock, false);

  const lensPostHelperText = !lensPost
    ? ""
    : core4
      ? /* wgsl */ `fn lensUnpost4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.lens4PostI0, v),
    dot(params.lens4PostI1, v),
    dot(params.lens4PostI2, v),
    dot(params.lens4PostI3, v),
  ) + params.lens4PostT;
}

fn lensUnpostLinear4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.lens4PostI0, v),
    dot(params.lens4PostI1, v),
    dot(params.lens4PostI2, v),
    dot(params.lens4PostI3, v),
  );
}
`
      : /* wgsl */ `fn lensUnpost(v: vec3f) -> vec3f {
  return vec3f(
    dot(params.lensPostI0, v) + params.lensPostT0,
    dot(params.lensPostI1, v) + params.lensPostT1,
    dot(params.lensPostI2, v) + params.lensPostT2,
  );
}
`;

  // The FOLD FINAL lens: `descendLens` (surface-de.ts)
  // one level up — exactly the GLSL SURFACE_FOLD_LENS move
  // (surface-material-glsl-lens.ts's `#define surfaceDE surfaceDECore`) in this
  // generator's own token-rename idiom: the descent body keeps its text
  // under the name `surfaceDECore`, the wrapper owns the public
  // `surfaceDE`, and the mode entries' call sites never change. The
  // wrapper enumerates the lens's inverse fold branches — kind and count
  // from the params uniform, like the fold body's per-map kind switch
  // (one pipeline per session, GLSL parity) — and seeds one core descent
  // per surviving branch. Every prune is the oracle's, value-exact: the
  // region floor, the scaled sphere certificate, the visible-sphere pin,
  // the march-epsilon cutoff exits (inner descents get `min(best, cutoff) /
  // factor`, so inexact inner exits stay under the caller's cutoff), and
  // the spherefold mid-branch shell guard with the mandelbox `b += 26u`
  // box-expansion skip. The cores' own final slots are packed IDENTITY/1
  // under the lens ({@link packSurfaceGpuParams}), so they run their
  // no-lens path verbatim; `params.footprint` is 0 by the same packing
  // contract, keeping the cores' depth cap inert exactly like the CPU's
  // `innerFootprint = 0`.
  const lensWrapText = /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let visBound = length(pIn) - params.visibleRadius;
${lensPost ? "  let p = lensUnpost(pIn);\n" : ""}  let kind = u32(params.lensParams.x);
  let absW = params.lensParams.z;
  let u = ${lensPost ? "p" : "pIn"} * params.lensParams.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    let factor = absW * params.lensParams.w / params.lensFold.y;
    let innerCutoff = cutoff / factor;
${handReach("min(realLightReach / factor, 1.0e30)", "    ")}    return max(factor * surfaceDECore(q, innerCutoff, li), visBound);
  }
  let fr = foldRadiiOf(params.lensFold);
  var best = ${searchStart()};
  var ru = 0.0;
  var pre0 = vec3f(0.0);
  var pre1 = vec3f(0.0);
  var pre2 = vec3f(0.0);
  var dUp = vec3f(0.0);
  var dDn = vec3f(0.0);
  var v = vec3f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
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
          // Shell guard (the oracle's): fold the settled shell bound,
          // skip the branch + its box expansion.
          let shellCert =
            absW * params.lensFold.w * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) {
              return visBound;
            }
            if (cutoff > 0.0 && best < cutoff) {
              return max(best, visBound);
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
      // Box branch decode: per-axis preimage selectors, x fastest
      // (b = selX + 3*selY + 9*selZ).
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
    // The core never undercuts its own depth-0 sphere bound, so a branch
    // whose scaled sphere certificate reaches the running min cannot
    // advance it — an exact skip.
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
    var innerCutoff = 0.0;
    if (cutoff > 0.0) {
      innerCutoff = min(best, cutoff) / factor;
    }
${handReach("min(best / factor, 1.0e30)", "    ")}    var term = factor * surfaceDECore(q, innerCutoff, li);
    term = max(term, flr);
    if (${nearer("term", "best")}) {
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
}`;

  // THE 4D FOLD FINAL LENS: `descendLens4`
  // (surface-de-4d.ts) — the wrapper above one dimension up, with every
  // dimension-sensitive quantity the 4D one: 81/3/243 branches decoded
  // `b = selX + 3*selY + 9*selZ + 27*selW` (the mandelbox's sphere branch
  // turning over every 81st index, its shell guard skipping `b += 80u`),
  // `segmentRadius4` in place of every `length` so a slice-thickness slab
  // rides through the lens where the ext machinery exists — a boxfold
  // lens takes it directly; a nonlinear lens (spherefold/mandelbox) is
  // answered by the cover OUTSIDE it (the covered body samples the lensed
  // point estimator, slabCover), and {@link packSurface4GpuParams} throws
  // rather than pack a system no slab answer exists for —
  // and an ORIGIN-anchored visible ball at the FULL 4D radius
  // `params.visRadius4` — NOT the frozen `visibleRadius` slot, which
  // carries this core's slice-adjusted march gate (packing contract).
  //
  // The wrapper also owns the VIEW LIFT: the 4D cores keep theirs in
  // their own prologue, so under the lens it is hoisted here and each
  // branch hands the core an already-lifted 4D query — the documented
  // deviation from 3D's untouched-core signatures (module doc, THE
  // FOLD-LENS WRAPPER).
  //
  // THE REFINE SEAM. `descendLens4` routes its inner descent
  // `hasFolds ? descendFold4(…, refine ? innerCutoff : 0) : refine ?
  // descend4Refined(…, innerCutoff) : descend4(…)`, and each kernel core
  // mirrors ONE arm: "affine4" IS the refined estimator, so it takes the
  // march-epsilon inner cutoff `min(best, cutoff) / factor`; "fold4" is the
  // PLAIN frontier (refine=false), so it takes cutoff 0 and the inner
  // cutoff is never even computed. Swapping them would silently mirror a
  // different estimator than the oracle the bench pins against.
  const lens4Refined = core === "affine4";
  const lens4CoreCall = `surfaceDECore(q, ${bodySlabExt ? "qExt, " : ""}${
    lens4Refined ? "innerCutoff" : "0.0"
  }, li)`;
  const lens4WrapParams = tiling
    ? bodySlabExt
      ? "pFolded: vec4f, pFoldedExt: vec4f"
      : "pFolded: vec4f"
    : slabCover
      ? "qIn: vec4f"
      : "pIn: vec3f";
  const lens4LiftText = tiling
    ? bodySlabExt
      ? `  // The tiling wrapper already lifted and folded the point before
  // this plot-time lens. Tiled 4D sessions pin sliceHalfW to zero, so the
  // transported extent is the explicit zero passed by that wrapper.
  let p = pFolded;
  let segment = params.sliceHalfW > 0.0;
  var pExt = pFoldedExt;
`
      : `  // The tiling wrapper already lifted and folded the point before
  // this plot-time lens.
  let p = pFolded;
`
    : slabCover
      ? `  // The cover wrapper owns the view lift and hands this point body
  // already-lifted attractor-frame samples (THE SLAB COVER): every call is
  // a POINT query, so the sweep carries no half-extent at all.
  let p = qIn;
`
      : `  // The cores' view lift, hoisted: ONE rotor apply for the whole sweep
  // (and one half-extent seed under a slab), where the no-lens bodies do
  // it per call.
  let p = rotorInvApply4(vec4f(pIn, params.w0));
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
  const lens4WrapText = /* wgsl */ `fn surfaceDE(${lens4WrapParams}, cutoff: f32, li: u32) -> f32 {
${lens4LiftText}${
    bodySlabExt
      ? `  let visBound = segmentRadius4(p, pExt) - params.visRadius4;
`
      : `  let visBound = length(p) - params.visRadius4;
`
  }${lensPost ? "  let pUnpost = lensUnpost4(p);\n" : ""}  let kind = u32(params.lens4Params.x);
  let absW = params.lens4Params.z;
  let u = ${lensPost ? "pUnpost" : "p"} * params.lens4Params.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
    let factor = absW * params.lens4Params.w / params.lens4Fold.y;
${lens4Refined ? "    let innerCutoff = cutoff / factor;\n" : ""}${handReach("min(realLightReach / factor, 1.0e30)", "    ")}    return max(factor * surfaceDECore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}${lens4Refined ? "innerCutoff" : "0.0"}, li), visBound);
  }
  let fr = foldRadiiOf(params.lens4Fold);
${
  bodySlabExt
    ? `  // u-space is a SCALAR multiple of world space, so the half-extent
  // scales with the point and stays a segment.
  var eu = vec4f(0.0);
  if (segment) {
    eu = ${lensPost ? "lensUnpostLinear4(pExt)" : "pExt"} * params.lens4Params.y;
  }
`
    : ``
}  var best = ${searchStart()};
  var ru = 0.0;
  var pre0 = vec4f(0.0);
  var pre1 = vec4f(0.0);
  var pre2 = vec4f(0.0);
  var dUp = vec4f(0.0);
  var dDn = vec4f(0.0);
  var v = vec4f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec4f(0.0));
    dDn = max(-fr.wall - u, vec4f(0.0));
${
  bodySlabExt
    ? `    // Per-axis segment relaxation, applied BEFORE any selector reads
    // them (the frontier body's argument verbatim): each per-axis
    // distance is 1-Lipschitz in its own axis, so relaxing it by |e_a|
    // bounds the whole segment from below, and monotonicity carries it
    // into the in-box max(dUp, dDn). Only a BOXFOLD lens ever transports
    // a segment (slabExact4), so the mandelbox refresh below needs no
    // counterpart.
    if (segment) {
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
          // Shell guard (the oracle's): fold the settled shell bound,
          // skip the branch + its 81-wide box expansion.
          let shellCert =
            absW * params.lens4Fold.w * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) {
              return visBound;
            }
            if (cutoff > 0.0 && best < cutoff) {
              return max(best, visBound);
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
      // Box branch decode: per-axis preimage selectors, x fastest, FOUR
      // digits (b = selX + 3*selY + 9*selZ + 27*selW).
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
    ? `      // The branch's own derivative is diag(+-1): the in-box preimage
      // is u (+1), both folded ones are +-2 - u (-1). A reflection takes
      // a segment to a segment, so the half-extent picks up those signs.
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
    ? `    // The lens's AFFINE part carries the branch half-extent by its
    // LINEAR part alone (a translation slides a segment's centre, never
    // its extent).
    var qExt = vec4f(0.0);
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
}    // The core never undercuts its own depth-0 sphere bound, so a branch
    // whose scaled sphere certificate reaches the running min cannot
    // advance it — an exact skip.
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
${
  lens4Refined
    ? `    var innerCutoff = 0.0;
    if (cutoff > 0.0) {
      innerCutoff = min(best, cutoff) / factor;
    }
`
    : `    // refine=false arm (see THE REFINE SEAM): the plain frontier core
    // takes cutoff 0, exactly the oracle's \`refine ? innerCutoff : 0\`.
`
}${handReach("min(best / factor, 1.0e30)", "    ")}    var term = factor * ${lens4CoreCall};
    term = max(term, flr);
    if (${nearer("term", "best")}) {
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
}`;

  // Under the lens the probe descent (when emitted) gets the main
  // descent's exact treatment one name over: its body renames to
  // `surfaceDEProbeCore` and a probe lens wrapper — the SAME sweep text,
  // token-renamed like renameToProbe — owns `surfaceDEProbe` for the
  // shading taps (the probe discipline carried through the lens). One
  // text, three names; none can drift.
  const probeLensWrapText = lensWrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDECore(", "surfaceDEProbeCore(");
  const probeLens4WrapText = lens4WrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDECore(", "surfaceDEProbeCore(");
  const lensedBodyBlock = lens
    ? `${descentBlock
        .replace("fn surfaceDE(", "fn surfaceDECore(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCore(")}${
        lensPost ? `\n\n${lensPostHelperText}` : ""
      }

// ${
        core4
          ? "descendLens4 (surface-de-4d.ts) — the 4D fold FINAL lens's\n// branch sweep around the core, whose view lift it now owns."
          : "descendLens (surface-de.ts) — the fold FINAL lens's branch sweep\n// around the untouched core (the pure-fold final lens's vocabulary)."
      }
${swirlLensShaderSource("wgsl", core4 ? 4 : 3)}
${core4 ? lens4WrapText : lensWrapText}${
        probeWidth === null
          ? ""
          : `

// The probe taps' own lens sweep — same text, renamed.
${core4 ? probeLens4WrapText : probeLensWrapText}`
      }`
    : descentBlock;
  // THE SLAB COVER's outer composition: the composed point body (core,
  // or core under its lens) renames one level out and the cover wrapper
  // owns the public `surfaceDE`/`surfaceDEProbe`. Tiling is refused with
  // the cover at codegen, so this is the LAST wrapper before the balloon's
  // union — which is the CPU's order (the balloon oracle composes over the
  // public cover entry).
  const coveredBodyBlock = slabCover
    ? `${lensedBodyBlock
        .replace("fn surfaceDE(", "fn surfaceDECovered(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCovered(")}

${coverWinnerDecl}${coverValueWrapText}${
        coveredProbe
          ? `

// The shading taps' own covered wrapper, at the winning sample.
${coverProbeWrapText}${coverFloorProbeWrapText}`
          : ""
      }`
    : lensedBodyBlock;
  return { lensWrapText, lens4WrapText, lensedBodyBlock, coveredBodyBlock };
}
