import { SHAPE_MARCH_SAFETY, shapeSdfSource } from "../shape/shapes";

import { wgslFloatLit } from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type CondensationSource = ReturnType<typeof buildCondensation>;

export function buildCondensation({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const {
    mode,
    core4,
    schedule,
    chaos,
    rootHidden,
    rootHiddenLane,
    rootHiddenExpandGate,
    condensationAtRoot,
    stateBounds,
    condensationShapes,
    meshIndex,
    foldCore,
    vecF,
    vecU,
  } = settings;
  const { bodySlabExt } = variants;

  // The stamp expansion's per-map body on the fold cores: every fold branch
  // of the map, `expandPreBandStampsFold`/`Fold4` term for term.
  const condensationExpandFoldBody = `      let m = maps[j];
      let childState = ${chaos ? "chaosChildState(depth + 1u, j)" : "0u"};
      let ball = ${
        schedule
          ? "scheduleBound(childDepth)"
          : "vec4f(params.boundCenter, params.boundingRadius)"
      };
      let preQ = ${core4 ? "mapUnpost4(m, sQ)" : "mapUnpost(m, sQ)"};
      let kind = u32(m.p0.w);
      var branchCount = 1u;
      if (kind == 1u) {
        branchCount = ${core4 ? "81u" : "27u"};
      } else if (kind == 2u) {
        branchCount = 3u;
      } else if (kind == 3u) {
        branchCount = ${core4 ? "243u" : "81u"};
      }
      let regionScale = eScale * m.p0.z / m.p0.x * m.fold.w;
      let fr = foldRadiiOf(m.fold);
      let u = preQ * m.p0.y;
      let ru = length(u);
      for (var b = 0u; b < branchCount; b++) {
        var pre = preQ;
        var sigma = m.p0.x;
        var branchRd = 0.0;
        if (kind != 0u) {
          pre = u;
          sigma = 1.0;
          if (kind != 1u) {
            let s = select(b, b / ${core4 ? "81u" : "27u"}, kind == 3u);
            if (s == 0u) {
              branchRd = max(fr.fixedR - ru, 0.0);
            } else if (s == 1u) {
              pre = fr.innerScale * u;
              sigma = fr.innerSigma;
              branchRd = max(ru - fr.outputR, 0.0);
            } else {
              if (ru < fr.midMinR) {
                if (!gLast) {
                  acc = min(acc, max(regionScale * (fr.fixedR - ru), eFloor));
                }
                if (kind == 3u) {
                  b += ${core4 ? "80u" : "26u"};
                }
                continue;
              }
              pre = u * (fr.fixedR2 / (ru * ru));
              sigma = ru * fr.invFixedR;
              branchRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
            }
          }
          if (kind != 2u) {
            let sel = ${
              core4
                ? "vec4u(b, b / 3u, b / 9u, b / 27u) % vec4u(3u)"
                : "vec3u(b, b / 3u, b / 9u) % vec3u(3u)"
            };
            let isIn = sel == ${vecU}(0u);
            let isUp = sel == ${vecU}(1u);
            let dUp = max(pre - fr.wall, ${vecF}(0.0));
            let dDn = max(-fr.wall - pre, ${vecF}(0.0));
            let dd = select(select(dDn, dUp, isUp), max(dUp, dDn), isIn);
            pre = select(select(-fr.wall2 - pre, fr.wall2 - pre, isUp), pre, isIn);
            branchRd = max(branchRd, sigma * length(dd));
          }
          sigma *= m.p0.z;
        }
        let floorCert = max(eFloor, regionScale * branchRd);
        if (floorCert > 0.0 && floorCert >= acc) {
          continue;
        }
        let img = ${core4 ? "mapApply4(m, pre)" : "mapApply(m, pre)"};
        let r = length(img${core4 ? "" : " - ball.xyz"});
        let childScale = eScale * sigma;
        if (!gLast && r > ball.w) {
          acc = min(acc, max(childScale * (r - ball.w), floorCert));
        } else {
          acc = min(acc, condensationTerm(img, childScale, childDepth${
            chaos ? ", childState" : ""
          }));
        }
      }
`;
  const condensationHelperText = condensationShapes
    ? `${condensationShapes
        .map((shape, i) =>
          shapeSdfSource(shape, "wgsl", `condensationShape${i}`, {
            meshIndex,
          }),
        )
        .join("\n")}
struct CondensationHit {
  distance: f32,
  shade: i32,
}

fn condensationShapeSdf(selector: u32, p: vec3f) -> f32 {
  switch selector {
${condensationShapes
  .map(
    (_, i) => `    case ${i}u: {
      return condensationShape${i}(p);
    }`,
  )
  .join("\n")}
    default: {
      return 1e30;
    }
  }
}

fn condensationDistance(q: ${core4 ? "vec4f" : "vec3f"}${
        chaos ? ", currentState: u32" : ""
      }${rootHidden ? ", atRoot: bool" : ""}) -> CondensationHit {
  var best = 1e30;
  var shade = 0;
  for (var e = 0u; e < params.condEmitterCount; e++) {
    let m = maps[params.mapCount${schedule ? " + params.scheduleMapCount" : ""} + e];
${
  rootHidden
    ? `    if (atRoot && m.p1.${rootHiddenLane} != 0.0) {
      continue;
    }
`
    : ""
}${
        chaos
          ? `    if (!chaosAllows(u32(m.p0.y), currentState)) {
      continue;
    }
`
          : ""
      }
    let local = ${core4 ? "mapApply4(m, q)" : "mapApply(m, q)"};
    let shapeDistance = condensationShapeSdf(u32(m.p0.z), local.xyz);
    let embeddedDistance = ${
      core4
        ? "length(vec2f(max(shapeDistance, 0.0), local.w))"
        : "shapeDistance"
    };
    let d = m.p0.x * embeddedDistance;
    if (d < best) {
      best = d;
      shade = i32(m.p0.y);
    }
  }
  return CondensationHit(best, shade);
}

fn condensationTerm(q: ${core4 ? "vec4f" : "vec3f"}, scale: f32, depth: u32${
        chaos ? ", currentState: u32" : ""
      }) -> f32 {
${
  schedule
    ? `  if (depth < params.scheduleDepth) {
    return 1e30;
  }
  let aDepth = depth - params.scheduleDepth;
`
    : ""
}  if (${schedule ? "aDepth" : "depth"} < params.condDepthMin || ${schedule ? "aDepth" : "depth"} > params.condDepthMax) {
    return 1e30;
  }
  return scale * ${wgslFloatLit(SHAPE_MARCH_SAFETY)} * condensationDistance(q${
    chaos ? ", currentState" : ""
  }${condensationAtRoot}).distance;
}
${
  mode === "shade"
    ? `
fn condensationTermHit(q: ${core4 ? "vec4f" : "vec3f"}, scale: f32, depth: u32${
        chaos ? ", currentState: u32" : ""
      }) -> CondensationHit {
${
  schedule
    ? `  if (depth < params.scheduleDepth) {
    return CondensationHit(1e30, -1);
  }
  let aDepth = depth - params.scheduleDepth;
`
    : ""
}  if (${schedule ? "aDepth" : "depth"} < params.condDepthMin || ${schedule ? "aDepth" : "depth"} > params.condDepthMax) {
    return CondensationHit(1e30, -1);
  }
  let hit = condensationDistance(q${chaos ? ", currentState" : ""}${condensationAtRoot});
  return CondensationHit(
    scale * ${wgslFloatLit(SHAPE_MARCH_SAFETY)} * hit.distance,
    hit.shade,
  );
}
`
    : ""
}

// Whether a strict descendant of this already-generated child can still
// carry an enabled C0. The call sites pass depth + 1, matching the CPU's
// condensationHasFutureDepth(band, depth + 1) exactly. Once a finite B
// prefix finishes, zero A maps have no descendants even with an open band.
fn condensationHasFuture(childDepth: u32) -> bool {
${
  schedule
    ? `  if (childDepth < params.scheduleDepth) {
    return true;
  }
  let aChildDepth = childDepth - params.scheduleDepth;
  return params.mapCount > 0u && max(aChildDepth + 1u, params.condDepthMin) <= params.condDepthMax;`
    : "  return params.mapCount > 0u && max(childDepth + 1u, params.condDepthMin) <= params.condDepthMax;"
}
}

// The affine descent's firstCondensationDepth gate: the band is enabled
// at the candidate level AFTER loopDepth. An evicted in-ball subtree may
// only fold its enclosing-ball terminal before that point; afterwards the
// candidate's own C0 term already spoke, and the loose enclosure would
// otherwise read as a hit across its whole interior.
fn condensationBandOpenAtNextDepth(loopDepth: u32) -> bool {
${
  schedule
    ? "  return loopDepth + 1u >= params.condDepthMin + params.scheduleDepth;"
    : "  return loopDepth + 1u >= params.condDepthMin;"
}
}
`
    : "";
  // The stamp expansion, a thunk because an affine core's refinement takes the
  // body's half-extent register, settled further down.
  const condensationExpandText = (): string =>
    condensationShapes
      ? `
// The oracle's expandPreBandStamps: one Hutchinson level past an evicted
// in-ball candidate whose level is still below the band, when the band
// opens exactly at the level below it (the call sites test
// condensationBandOpenAtNextDepth(depth + 1u) beside their own
// !condensationBandOpenAtNextDepth(depth) gate). Each (sector, map)
// grandchild folds its escape certificate when it leaves its ball — refined
// on the affine cores, plain on the fold cores, as each walk's own are, under
// the same last-level gate one level deeper — and the C0 term at the band's
// first enabled level otherwise. The last level has no certificates, so there
// every grandchild folds its C0 term.
// Deeper pre-band levels keep the bare ball terminal (the call sites'
// else branch). The child arithmetic mirrors the descent's own (un-post,
// base inverse, the map's or the child's state ball), so the two cannot
// drift.${
          foldCore
            ? `
// A fold core's grandchildren are its maps' fold BRANCHES, decoded here from
// the branch index alone: the frontier hoists the same terms across a map's
// branches and adds its bookkeeping, neither of which this rare path needs.
// Each branch carries the frontier's floor-vs-best prune and floor-raised
// certificate, measured against the LEVEL ball as the frontier does.`
            : ""
        }
${
  schedule
    ? `// The grandchild's level is depth + 1, which can be the A root or still
// inside the B prefix: its maps, sectors and ball are that level's own, never
// the composite's, which is what the plain params hold under a schedule.
`
    : ""
}fn condensationExpandStamps(eQ: ${core4 ? "vec4f" : "vec3f"}, eScale: f32, depth: u32, eState: u32, ${foldCore ? "eFloor: f32, " : ""}best: f32) -> f32 {
  var acc = best;
  let childDepth = depth + 2u;
  let gLast = params.mapCount > 0u && !condensationHasFuture(depth + 3u);
  var sQ = eQ;
  for (var k = 0u; k < ${schedule ? "scheduleSymOrder(depth + 1u)" : "params.symOrder"}; k++) {
    if (k > 0u) {
      sQ = ${core4 ? "stepSector4(sQ)" : "stepSector(sQ)"};
    }
    for (var j = ${schedule ? "scheduleMapStart(depth + 1u); j < scheduleMapEnd(depth + 1u)" : "0u; j < params.mapCount"}; j++) {
${rootHiddenExpandGate("      ")}${
          chaos
            ? `      if (!chaosAllows(j, eState)) {
        continue;
      }
`
            : ""
        }${
          foldCore
            ? condensationExpandFoldBody
            : `      let m = maps[j];
      let img = ${core4 ? "mapApply4(m, mapUnpost4(m, sQ))" : "mapApply(m, mapUnpost(m, sQ))"};
      let childState = ${chaos ? "chaosChildState(depth + 1u, j)" : "0u"};
      let r = length(img - ${
        core4
          ? stateBounds
            ? "stateCenterOf4(j, vec4f(0.0))"
            : "vec4f(0.0)"
          : stateBounds
            ? "stateCenterOf(j, params.boundCenter)"
            : schedule
              ? "scheduleBound(childDepth).xyz"
              : "params.boundCenter"
      });
      let ballR = ${
        stateBounds
          ? core4
            ? "stateRadiusOf4(childState, params.boundingRadius)"
            : "stateRadiusOf(childState, params.boundingRadius)"
          : schedule
            ? "scheduleBound(childDepth).w"
            : "params.boundingRadius"
      };
      let certR = ${
        stateBounds
          ? core4
            ? "stateRadiusOf4(j, params.boundingRadius)"
            : "stateRadiusOf(j, params.boundingRadius)"
          : schedule
            ? "scheduleBound(childDepth).w"
            : "params.boundingRadius"
      };
      let childScale = eScale * m.p0.x;
      if (!gLast && r > ballR) {
        if (childScale * (r - certR) < acc) {
          acc = min(acc, refinedCert(img, ${core4 && bodySlabExt ? "vec4f(0.0), " : ""}r, childScale, childDepth${
            chaos ? ", childState" : ""
          }));
        }
      } else {
        let term = condensationTerm(img, childScale, childDepth${
          chaos ? ", childState" : ""
        });
        if (term < acc) {
          acc = term;
        }
      }
`
        }    }
  }
  return acc;
}
`
      : "";
  // Shade-only descents attribute material A-ROOTED, the GLSL
  // condensationFoldHit's convention (docs/surface-glsl-tracers.md,
  // "Condensation material attribution"): every term folds into the
  // distance, but only the ROOT C0 term — the emitter evaluated before any
  // A choice — is tracked for the emitter's own shade; a copy reached
  // through A maps wears the depth-0 A choice, as Points colors it. The
  // root depth is spelled out (not `depth == 0u`) so the schedule arm's
  // textual depth rewrite cannot touch it. A lexical block makes the
  // helper safe to interpolate more than once in one WGSL scope; the
  // strict `<` keeps the first root term on ties, as in GLSL.
  const condensationRootDepth = schedule ? "params.scheduleDepth" : "0u";
  const condensationHitFold = (
    q: string,
    scale: string,
    depth: string,
    best: string,
    state: string,
  ): string =>
    condensationShapes
      ? `    {
      let condensationHit = condensationTermHit(${q}, ${scale}, ${depth}${
        chaos ? `, ${state}` : ""
      });
      ${best} = min(${best}, condensationHit.distance);
      if (
        ${depth} == ${condensationRootDepth} &&
        condensationHit.distance < condRootBest
      ) {
        condRootBest = condensationHit.distance;
        condRootShade = condensationHit.shade;
      }
    }
`
      : "";
  const condensationLiveHitFold = (
    live: string,
    q: string,
    scale: string,
    depth: string,
    best: string,
    state: string,
  ): string =>
    condensationShapes
      ? `    if (${live}) {
${condensationHitFold(q, scale, depth, best, state)}    }
`
      : "";
  // The hit descents' root-attribution locals and their tail hand-over:
  // the emitter's shade only where the root C0 surface is the nearest
  // term of the whole descent.
  const condensationRootDecl = condensationShapes
    ? "  var condRootBest = 1e30;\n  var condRootShade = 0;\n"
    : "";
  const condensationRootAttribution = (best: string): string =>
    condensationShapes
      ? `  if (condRootBest <= ${best}) {
    info.firstChoice = condRootShade;
  }
`
      : "";
  return {
    condensationHelperText,
    condensationExpandText,
    condensationHitFold,
    condensationLiveHitFold,
    condensationRootDecl,
    condensationRootAttribution,
  };
}
