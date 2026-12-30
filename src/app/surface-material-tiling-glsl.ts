/**
 * The tiling wrappers, applied to a composed tracer source as text:
 * finite reflection groups (with the 4D slab's wall split) and the
 * affine-A1 lattice, plus the hit-attribution and march edits each needs.
 * Both dimensions' sources pass through these.
 */
import {
  LATTICE_TILING_CODE,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
  TILING_GROUP_INFO,
  isCanonicalResolvedLatticeTiling,
  isResolvedLatticeTiling,
  latticeFoldSource,
  tilingFoldSource,
  tilingGroupCode,
  tilingReflectionWalls,
  tilingSlabSource,
} from "../fractal/tiling";
import type { ShapeSpec } from "../fractal/types";
import { shapeMeshIds, shapeSdfSource } from "../fractal/shapes";
import { latticePresentationCarrierSource } from "../fractal/lattice-march";

/** Compose a paired march sample through the same tiling intersections as
 * the scalar estimator. Below-cutoff samples carry acceptance in both
 * lanes, so a rejecting clip floor also supplies a conservative stride. */
function tilingMarchSource(
  fourD: boolean,
  hasClip: boolean,
  lattice: boolean,
): string {
  const point = fourD ? "vec4" : "vec3";
  const clip = `tilingClipSdf(q${fourD ? ".xyz" : ""})`;
  const floor = lattice
    ? hasClip
      ? `max(length(q) - uVisibleRadius, ${clip})`
      : "length(q) - uVisibleRadius"
    : clip;
  return `
${fourD ? "" : "#if SURFACE_FOLD_LENS"}
vec2 surfaceDEMarch(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return vec2(0.0);
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  vec2 inner = surfaceDEMarchTilingCore(${fourD ? "p" : "q"}, cutoff);
  ${hasClip || lattice ? `return max(inner, vec2(${floor}));` : "return inner;"}
}
${fourD ? "" : "#endif"}
`;
}

/**
 * Compile-gate the finite tiling wrapper around one tracer source. This is
 * deliberately a SOURCE transform rather than another conditional threaded
 * through the estimators: with `tiling === null` the function is never
 * called, so the pre-feature source is returned byte for byte; with tiling
 * present, the existing public `surfaceDE` entries in the estimator prefix
 * are token-renamed to `surfaceDETilingCore`, then one outer wrapper owns the
 * public overloads. The split point is the ground-plane arm: floor probes are
 * consumers of the public tiled estimator and therefore remain outside the
 * renamed prefix.
 *
 * 4D's public tracer takes a sliced `vec3` but its tiling fold is genuinely
 * four-dimensional. The compiled-only adapter replaces the two estimator
 * prologues' view lift with `surfaceTilingQuery4`, which the outer wrapper
 * fills from `tilingFold(uInvRotor * vec4(p, uW0))` before calling the
 * otherwise untouched bodies. Slabs are refused by the GUARD form below
 * (`|| uSliceHalfW > 0.0` returns the conservative 0) unless
 * {@link withTilingGlsl} receives `slabCapable` — the finite arm's composed
 * wall split (tiling.ts's `tilingSlabPieces`): the baked walls and cut
 * enumerator divide the lifted segment at every wall crossing, each folded
 * straight piece rides the same query globals into the untouched body, and
 * the answer mins the per-piece `max(core, clipSdf(mid) - halfLen)` — DE
 * and clip combined AT ONE SEGMENT PARAMETER. The gate is the resolver's
 * (`slabCapable`): the 4D arm's estimator is the segment-exact affine
 * descent, but the swirl lens (whose wrapper owns the lift and hard-disables
 * the segment flag) and the condensation shapes keep the guard form — their
 * slab refusals stand, and a stale live `uSliceHalfW` still returns 0.
 */
export function withTilingGlsl(
  source: string,
  tiling: ResolvedTiling,
  fourD: boolean,
  trap: ShapeSpec | null,
  hasMarchPair: boolean,
  balloon = false,
  slabCapable = false,
): string {
  if (isResolvedLatticeTiling(tiling)) {
    return withLatticeTilingGlsl(source, tiling, fourD, trap, hasMarchPair);
  }
  const expectedDim = fourD ? 4 : 3;
  const canonicalInfo = TILING_GROUP_INFO[tiling.group];
  if (!canonicalInfo || tiling.info !== canonicalInfo) {
    throw new RangeError(
      "Space tiling must use resolveTiling's canonical frozen group info",
    );
  }
  if (tiling.info.dim !== expectedDim) {
    throw new RangeError(
      `${tiling.group} is ${tiling.info.dim}D and cannot compile into the ${expectedDim}D Surface tracer`,
    );
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  // The finite estimator must be complete before Balloon inverts a query.
  // Keep the historical ground-plane split for every non-balloon source.
  const marker = (
    balloon
      ? /\n#if SURFACE_BALLOON\n#undef surfaceDE/
      : /\n#if SURFACE_GROUND_PLANE\n {2}\/\*\* Ground plane/
  ).exec(source);
  if (!marker || marker.index === undefined) {
    throw new Error("surface-material: tiling wrapper split point is missing");
  }
  const split = marker.index + 1;
  let core = source
    .slice(0, split)
    .replace(/\bsurfaceDE\b/g, "surfaceDETilingCore")
    .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchTilingCore");
  if (balloon) {
    // The existing balloon macros rename the public descent. Tiling now
    // owns that public boundary, so leave the renamed core/lens names local
    // and give the tiled overloads the Fractal names explicitly below.
    core = core
      .replaceAll("#define surfaceDETilingCore surfaceDEFractal", "")
      .replaceAll("#define surfaceDEMarchTilingCore surfaceDEMarchFractal", "");
  }
  if (fourD) {
    const composed = slabCapable;
    let replaced = 0;
    core = core.replace(/vec4 q = uInvRotor \* vec4\(p, uW0\);/g, () => {
      replaced++;
      return "vec4 q = surfaceTilingQuery4;";
    });
    // The composed arm hands each folded piece's extent through a second
    // global beside the query, replacing the bodies' own `uInvRotor[3] *
    // uSliceHalfW` derivation. Point-only lifts (the balloon hit-info's
    // own) keep their q lines and have no ext line to replace — the
    // invariant is that NO descent body still derives an extent of its
    // own, which the post-check asserts.
    if (composed) {
      core = core.replace(
        /vec4 ext = segment \? uInvRotor\[3\] \* uSliceHalfW : vec4\(0\.0\);/g,
        "vec4 ext = surfaceTilingQuery4Ext;",
      );
      if (core.includes("uInvRotor[3] * uSliceHalfW")) {
        throw new Error(
          "surface-material: a 4D body still derives its own slab extent " +
            "under the composed tiling arm",
        );
      }
    }
    // +1 per prologue the early optics splice contributes to THIS core
    // half: the closed-solid transport field's own lift rides the same
    // `vec4 q = uInvRotor * vec4(p, uW0)` line. It sits before the
    // ground-plane split for non-balloon sources and after the balloon
    // arm's split otherwise, so the count reads the core half itself;
    // the backend refuses tiling, so the field's branch never reaches
    // the driver either way — the rewrite just keeps its count honest.
    const expectedPrologues =
      (hasMarchPair ? 3 : 2) +
      (core.includes("float transportSolidField(vec3 p) {") ? 1 : 0);
    if (replaced !== expectedPrologues) {
      throw new Error(
        `surface-material: expected ${expectedPrologues} 4D tiling query prologues, found ${replaced}`,
      );
    }
    // A fragment shader has no implicit float precision. Keep Three's
    // leading precision declaration first, then make the adapter query a
    // global before either renamed estimator body references it.
    const precision = "precision highp float;";
    const precisionAt = core.indexOf(precision);
    if (precisionAt < 0) {
      throw new Error(
        "surface-material: 4D tiling query precision anchor is missing",
      );
    }
    const declarationAt = precisionAt + precision.length;
    core = `${core.slice(0, declarationAt)}\nvec4 surfaceTilingQuery4;${core.slice(declarationAt)}`;
    if (composed) {
      const queryAt = core.indexOf("vec4 surfaceTilingQuery4;");
      core = `${core.slice(0, queryAt)}vec4 surfaceTilingQuery4Ext;\n${core.slice(queryAt)}`;
    }
  }
  let rest = source.slice(split);
  const replaceRequired = (from: string, to: string): void => {
    if (!rest.includes(from)) {
      throw new Error(
        `surface-material: tiling attribution site is missing (${from})`,
      );
    }
    rest = rest.replace(from, to);
  };
  // Hit ATTRIBUTION follows the folded source copy: replicated images keep
  // the chamber content's height/radius and object-attached pattern. World
  // position deliberately remains raw for normals, light, room/floor
  // reflection and fog — those describe where the visible copy actually is,
  // not which source copy supplied its authored material.
  if (fourD) {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "vec4 q4 = uInvRotor * vec4(pos, uW0 + sStar * uSliceHalfW);",
      "vec4 q4 = surfaceTilingHitPoint;",
    );
    replaceRequired(
      "vec4 patternLifted = uInvRotor * patternSource4;",
      "vec4 patternLifted = surfaceTilingHitPoint;",
    );
  } else {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);",
      "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
    );
    replaceRequired(
      "patternSource = pos;",
      "patternSource = surfaceTilingHitPoint;",
    );
  }
  if (balloon) {
    // The winning hit-info query has already set the canonical copy point.
    // Keep cpos itself visible-3D for the independent balloon palette, while
    // inherited height/radius/pattern repeat the tiled source's material.
    replaceRequired(
      "u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      fourD
        ? "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);"
        : "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    if (fourD) {
      replaceRequired(
        "vec4 q4 = uInvRotor * vec4(cpos, uW0 + sStar * uSliceHalfW);",
        "vec4 q4 = surfaceTilingHitPoint;",
      );
    } else {
      replaceRequired(
        "u = clamp(length(cpos) / uVisibleRadius, 0.0, 1.0);",
        "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
      );
      replaceRequired(
        "patternSource = cpos;",
        "patternSource = surfaceTilingHitPoint;",
      );
    }
  }
  const point = fourD ? "vec4" : "vec3";
  const rawQuery = fourD ? "uInvRotor * vec4(p, uW0)" : "p";
  const clipSource = tiling.clip
    ? `${shapeSdfSource(tiling.clip, "glsl", "tilingClipSdf")}\n`
    : "";
  const clipTerm = tiling.clip
    ? `return max(inner, tilingClipSdf(q${fourD ? ".xyz" : ""}));`
    : "return inner;";
  const composed = fourD && slabCapable;
  const guard = composed
    ? `uTilingGroup != ${tilingGroupCode(tiling.group)}`
    : fourD
      ? `uTilingGroup != ${tilingGroupCode(tiling.group)} || uSliceHalfW > 0.0`
      : `uTilingGroup != ${tilingGroupCode(tiling.group)}`;
  const failHit = fourD
    ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; sStar = 0.0;"
    : trap
      ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; shapeTrap = 0.0;"
      : "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0;";
  const hitSignature = fourD
    ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float sStar
)`
    : trap
      ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float shapeTrap
)`
      : `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets
)`;
  const hitArgs = fourD
    ? "firstChoice, trap, rings, sheets, sStar"
    : trap
      ? "firstChoice, trap, rings, sheets, shapeTrap"
      : "firstChoice, trap, rings, sheets";
  // The composed arm's per-piece clip term: the raw signed SDF at the
  // folded piece midpoint minus the piece half-length — the triangle
  // inequality on the true distance field, DE and clip combined AT ONE
  // SEGMENT PARAMETER.
  const slabClipPieceTerm = tiling.clip
    ? "max(inner, tilingClipSdf(surfaceTilingQuery4.xyz) - halfLen)"
    : "inner";
  const wrapper = composed
    ? `
// Finite reflection tiling through a SLAB query: the split vocabulary
// (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator
// below) divides the lifted segment at every wall crossing — at most
// maxWordLength + 1 pieces, on each of which the fold is ONE isometry, so
// the piece's folded image is straight — and the untouched core answers
// each folded piece through the query globals. The answer is
// min_j max(coreDE(F_j), clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter.
// The cutoff threads like the WGSL cover's: a piece asked at
// cutoff + halfLen that clears it proves the piece clears cutoff. Zero
// thickness takes the point path, value for value.
uniform int uTilingGroup;
${tilingFoldSource(tiling.info, "glsl")}
${tilingSlabSource(tiling.info, "glsl", { walls: "tilingWalls", cuts: "tilingSlabCuts" })}
bool surfaceTilingFold4(vec4 raw, out vec4 q) {
  TilingFoldResult folded = tilingFold(raw);
  q = folded.point;
  return folded.ok;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  if (${guard}) return 0.0;
  vec4 q0 = uInvRotor * vec4(p, uW0);
  if (uSliceHalfW <= 0.0) {
    vec4 q;
    if (!surfaceTilingFold4(q0, q)) return 0.0;
    surfaceTilingQuery4 = q;
    surfaceTilingQuery4Ext = vec4(0.0);
    float inner = surfaceDETilingCore(p, cutoff);
    ${clipTerm}
  }
  vec4 e = uInvRotor[3] * uSliceHalfW;
  float cuts[${tilingReflectionWalls(tiling.info).length + 2}];
  int cutCount = tilingSlabCuts(q0, e, cuts);
  float bound = 1e30;
  for (int k = 0; k + 1 < cutCount; k++) {
    float s0 = cuts[k];
    float s1 = cuts[k + 1];
    if (s1 <= s0) continue;
    TilingFoldResult fa = tilingFold(q0 + s0 * e);
    TilingFoldResult fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) return 0.0;
    surfaceTilingQuery4Ext = 0.5 * (fb.point - fa.point);
    surfaceTilingQuery4 = 0.5 * (fa.point + fb.point);
    float halfLen = length(surfaceTilingQuery4Ext);
    float inner = surfaceDETilingCore(p, cutoff > 0.0 ? cutoff + halfLen : 0.0);
    float pieceBound = ${slabClipPieceTerm};
    bound = min(bound, pieceBound);
  }
  return max(bound, 0.0);
}
float surfaceDE(vec3 p) {
  return surfaceDE(p, 0.0);
}
${hitSignature} {
  vec4 rawTilingPoint = uInvRotor * vec4(p, uW0);
  surfaceTilingHitPoint = rawTilingPoint;
  if (${guard}) {
    ${failHit}
    return 0.0;
  }
  if (uSliceHalfW <= 0.0) {
    vec4 q;
    if (!surfaceTilingFold4(rawTilingPoint, q)) {
      surfaceTilingHitPoint = rawTilingPoint;
      ${failHit}
      return 0.0;
    }
    surfaceTilingHitPoint = q;
    surfaceTilingQuery4 = q;
    surfaceTilingQuery4Ext = vec4(0.0);
    float inner = surfaceDETilingCore(p, ${hitArgs});
    ${clipTerm}
  }
  vec4 e = uInvRotor[3] * uSliceHalfW;
  float cuts[${tilingReflectionWalls(tiling.info).length + 2}];
  int cutCount = tilingSlabCuts(rawTilingPoint, e, cuts);
  float bestD = 1e30;
  float bestStart = -1.0;
  float bestEnd = 1.0;
  vec4 bestMid = vec4(0.0);
  vec4 bestExt = vec4(0.0);
  for (int k = 0; k + 1 < cutCount; k++) {
    float s0 = cuts[k];
    float s1 = cuts[k + 1];
    if (s1 <= s0) continue;
    TilingFoldResult fa = tilingFold(rawTilingPoint + s0 * e);
    TilingFoldResult fb = tilingFold(rawTilingPoint + s1 * e);
    if (!fa.ok || !fb.ok) {
      surfaceTilingHitPoint = rawTilingPoint;
      ${failHit}
      return 0.0;
    }
    surfaceTilingQuery4Ext = 0.5 * (fb.point - fa.point);
    surfaceTilingQuery4 = 0.5 * (fa.point + fb.point);
    float halfLen = length(surfaceTilingQuery4Ext);
    float pieceBound = surfaceDETilingCore(p);${tiling.clip ? `\n    pieceBound = max(pieceBound, tilingClipSdf(surfaceTilingQuery4.xyz) - halfLen);` : ""}
    if (pieceBound < bestD) {
      bestD = pieceBound;
      bestStart = s0;
      bestEnd = s1;
      bestMid = surfaceTilingQuery4;
      bestExt = surfaceTilingQuery4Ext;
    }
  }
  surfaceTilingQuery4 = bestMid;
  surfaceTilingQuery4Ext = bestExt;
  float inner = surfaceDETilingCore(p, ${hitArgs});
  float sLocal = sStar;
  surfaceTilingHitPoint = bestMid + sLocal * bestExt;
  sStar = bestStart + (sLocal + 1.0) * 0.5 * (bestEnd - bestStart);
  ${
    tiling.clip
      ? "return max(inner, tilingClipSdf(surfaceTilingHitPoint.xyz));"
      : "return inner;"
  }
}
`
    : `
// Finite reflection tiling: fold once, evaluate the untouched core, then
// intersect with the optional authored clip through max(core, signed SDF).
uniform int uTilingGroup;
${tilingFoldSource(tiling.info, "glsl")}
${clipSource}bool surfaceTilingFold(vec3 p, out ${point} q) {
  if (${guard}) return false;
  TilingFoldResult folded = tilingFold(${rawQuery});
  q = folded.point;
  return folded.ok;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, cutoff);
  ${clipTerm}
}
float surfaceDE(vec3 p) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"});
  ${clipTerm}
}
${hitSignature} {
  ${point} q;
  if (!surfaceTilingFold(p, q)) {
    surfaceTilingHitPoint = ${rawQuery};
    ${failHit}
    return 0.0;
  }
  surfaceTilingHitPoint = q;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, ${hitArgs});
  ${clipTerm}
}
`;
  const marchWrapper = hasMarchPair
    ? tilingMarchSource(fourD, tiling.clip !== undefined, false)
    : "";
  const tiled = `${wrapper}${marchWrapper}`;
  const publicTiled = balloon
    ? tiled
        .replace(/\bsurfaceDE\b/g, "surfaceDEFractal")
        .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchFractal")
    : tiled;
  return `${core}${publicTiled}${rest}`;
}

/** Compile the mirrored affine-A1 lattice as a distinct source arm. The
 * finite wrapper above is deliberately left untouched: an existing finite
 * document must continue to produce the exact shader bytes it produced before
 * lattice support existed. `uTilingH` is the only lattice-specific live wire;
 * the estimator's already-live `uVisibleRadius` is the certified full-radius
 * authority used by the mandatory origin-ball intersection. */
function withLatticeTilingGlsl(
  source: string,
  tiling: ResolvedLatticeTiling,
  fourD: boolean,
  trap: ShapeSpec | null,
  hasMarchPair: boolean,
): string {
  if (!isCanonicalResolvedLatticeTiling(tiling)) {
    throw new RangeError(
      "Surface lattice tiling must use resolveTiling's canonical resolved geometry",
    );
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  const fadeStartMult =
    tiling.presentation.fadeStartRadius / tiling.presentation.contentRadius;
  const fadeStartMultText = Number.isInteger(fadeStartMult)
    ? `${fadeStartMult}.0`
    : String(fadeStartMult);
  const marker = /\n#if SURFACE_GROUND_PLANE\n {2}\/\*\* Ground plane/.exec(
    source,
  );
  if (!marker || marker.index === undefined) {
    throw new Error("surface-material: tiling wrapper split point is missing");
  }
  const split = marker.index + 1;
  let core = source
    .slice(0, split)
    .replace(/\bsurfaceDE\b/g, "surfaceDETilingCore")
    .replace(/\bsurfaceDEMarch\b/g, "surfaceDEMarchTilingCore");
  if (fourD) {
    let replaced = 0;
    core = core.replace(/vec4 q = uInvRotor \* vec4\(p, uW0\);/g, () => {
      replaced++;
      return "vec4 q = surfaceTilingQuery4;";
    });
    // +1 per prologue the early optics splice contributes to THIS core
    // half: the closed-solid transport field's own lift rides the same
    // `vec4 q = uInvRotor * vec4(p, uW0)` line. It sits before the
    // ground-plane split for non-balloon sources and after the balloon
    // arm's split otherwise, so the count reads the core half itself;
    // the backend refuses tiling, so the field's branch never reaches
    // the driver either way — the rewrite just keeps its count honest.
    const expectedPrologues =
      (hasMarchPair ? 3 : 2) +
      (core.includes("float transportSolidField(vec3 p) {") ? 1 : 0);
    if (replaced !== expectedPrologues) {
      throw new Error(
        `surface-material: expected ${expectedPrologues} 4D tiling query prologues, found ${replaced}`,
      );
    }
    const precision = "precision highp float;";
    const precisionAt = core.indexOf(precision);
    if (precisionAt < 0) {
      throw new Error(
        "surface-material: 4D tiling query precision anchor is missing",
      );
    }
    const declarationAt = precisionAt + precision.length;
    core = `${core.slice(0, declarationAt)}\nvec4 surfaceTilingQuery4;${core.slice(declarationAt)}`;
  }
  let rest = source.slice(split);
  const replaceRequired = (from: string, to: string): void => {
    if (!rest.includes(from)) {
      throw new Error(
        `surface-material: tiling attribution site is missing (${from})`,
      );
    }
    rest = rest.replace(from, to);
  };
  if (fourD) {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp((transpose(uInvRotor) * surfaceTilingHitPoint).y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "vec4 q4 = uInvRotor * vec4(pos, uW0 + sStar * uSliceHalfW);",
      "vec4 q4 = surfaceTilingHitPoint;",
    );
    replaceRequired(
      "vec4 patternLifted = uInvRotor * patternSource4;",
      "vec4 patternLifted = surfaceTilingHitPoint;",
    );
  } else {
    replaceRequired(
      "u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
      "u = clamp(surfaceTilingHitPoint.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);",
    );
    replaceRequired(
      "u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);",
      "u = clamp(length(surfaceTilingHitPoint) / uVisibleRadius, 0.0, 1.0);",
    );
    replaceRequired(
      "patternSource = pos;",
      "patternSource = surfaceTilingHitPoint;",
    );
  }
  const point = fourD ? "vec4" : "vec3";
  const rawQuery = fourD ? "uInvRotor * vec4(p, uW0)" : "p";
  const clipSource = tiling.clip
    ? `${shapeSdfSource(tiling.clip, "glsl", "tilingClipSdf")}\n`
    : "";
  const clipTerm = tiling.clip
    ? `return max(bounded, tilingClipSdf(q${fourD ? ".xyz" : ""}));`
    : "return bounded;";
  const guard = fourD
    ? `uTilingGroup != ${LATTICE_TILING_CODE} || uSliceHalfW > 0.0`
    : `uTilingGroup != ${LATTICE_TILING_CODE}`;
  const failHit = fourD
    ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; sStar = 0.0;"
    : trap
      ? "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0; shapeTrap = 0.0;"
      : "firstChoice = 0; trap = 0.0; rings = 0.0; sheets = 0.0;";
  const hitSignature = fourD
    ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float sStar
)`
    : trap
      ? `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float shapeTrap
)`
      : `
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets
)`;
  const hitArgs = fourD
    ? "firstChoice, trap, rings, sheets, sStar"
    : trap
      ? "firstChoice, trap, rings, sheets, shapeTrap"
      : "firstChoice, trap, rings, sheets";
  const foldSource = latticeFoldSource("glsl", fourD ? 4 : 3, "tilingFold");
  // The carrier: the finite presentation of an unbounded set — one
  // world-3D observation sphere intersected with the unrepeated-attractor-y
  // slab, the CPU authority's own emitted text (lattice-march.ts). The
  // interval bounds every primary/shadow march; the contains predicate
  // makes out-of-carrier probe taps open space, so the artificial window
  // never becomes geometry, casts a shadow or contributes AO. The
  // presentation radius is the frozen window multiplier times the
  // certified content radius R (uVisibleRadius is R on every GLSL arm).
  const carrierSource = latticePresentationCarrierSource(fourD ? 4 : 3, "glsl");
  const carrierContains = fourD
    ? `latticePresentationContains(p, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR)`
    : `latticePresentationContains(p, uVisibleRadius, uTilingPresentationR)`;
  const wrapper = `
// Mirrored affine-A1 lattice: fold once, evaluate the untouched core once,
// then intersect with the certified origin ball and optional authored clip.
uniform int uTilingGroup;
uniform float uTilingH;
uniform float uTilingPresentationR;
${carrierSource}
${foldSource}
${clipSource}bool surfaceTilingFold(vec3 p, out ${point} q) {
  if (${guard}) return false;
  q = tilingFold(${rawQuery}, uTilingH);
  return true;
}
${point} surfaceTilingHitPoint;
float surfaceDE(vec3 p, float cutoff) {
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, cutoff);
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
float surfaceDE(vec3 p) {
  // Probe taps outside the finite presentation carrier are OPEN SPACE:
  // the window boundary must never read as geometry, cast a shadow or
  // contribute AO (lattice-march.ts's contract). The march's cutoff
  // overload needs no guard — it only ever samples inside the interval.
  if (!${carrierContains}) {
    return 2.0 * uTilingPresentationR;
  }
  ${point} q;
  if (!surfaceTilingFold(p, q)) return 0.0;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"});
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
${hitSignature} {
  ${point} q;
  if (!surfaceTilingFold(p, q)) {
    surfaceTilingHitPoint = ${rawQuery};
    ${failHit}
    return 0.0;
  }
  surfaceTilingHitPoint = q;
${fourD ? "  surfaceTilingQuery4 = q;\n" : ""}  float inner = surfaceDETilingCore(${fourD ? "p" : "q"}, ${hitArgs});
  float bounded = max(inner, length(q) - uVisibleRadius);
  ${clipTerm}
}
`;
  // The march entry: the visible-sphere gate becomes the presentation
  // carrier interval. tEnter/tFar now delimit the carrier (the fog origin
  // is the window's entry, not the ball's), and every miss/ground branch
  // is reached exactly as before — a ray outside the carrier is a miss.
  // The 4D arm evaluates the slab through the inverse rotor's y row at
  // (ro, w0)/(rd, 0); the CPU authority's matrix4Y convention. GLSL mat4
  // is column-indexed, so the row is ASSEMBLED across columns rather than
  // read as uInvRotor[1] (which is the SECOND COLUMN).
  const carrierIntervalArgs = fourD
    ? `ro, rd, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `ro, rd, uVisibleRadius, uTilingPresentationR`;
  const entryGuard = fourD
    ? `uTilingGroup != ${LATTICE_TILING_CODE} || uSliceHalfW > 0.0`
    : `uTilingGroup != ${LATTICE_TILING_CODE}`;
  replaceRequired(
    fourD
      ? `    float radius = sliceVisR * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {`
      : `    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {`,
    `    LatticeCarrierInterval latticeCarrier = latticePresentationInterval(
      ${carrierIntervalArgs}
    );
    if (!latticeCarrier.ok || ${entryGuard}) {`,
  );
  replaceRequired(
    `    float sq = sqrt(disc);
    float tFar = -b + sq;
    if (tFar <= 0.0) {`,
    `    float tFar = latticeCarrier.tFar;
    if (tFar <= 0.0) {`,
  );
  replaceRequired(
    `    float t = max(-b - sq, 0.0);
    // Where the ray enters the bounding sphere — the depth-fog origin.
    float tEnter = t;`,
    `    float t = latticeCarrier.tEnter;
    // Where the ray enters the presentation carrier — the depth-fog origin.
    float tEnter = t;`,
  );
  // The hit path's shadow loop: the shadow ray computes its OWN carrier
  // interval and is fully lit past its own tFar (the contract's shadow
  // rule); the old |sp| > 1.05 R ball exit would fire one step into any
  // ray leaving the ball, but lattice content repeats beyond the ball.
  const shadowCarrierArgs = fourD
    ? `uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `uVisibleRadius, uTilingPresentationR`;
  replaceRequired(
    `    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;`,
    `    float shadow = 1.0;
    float ts = h * 2.0;
    // The shadow ray's own presentation carrier: content exists only
    // inside it, so past its own tFar the ray is fully lit, and a ray
    // that never enters it stays lit.
    LatticeCarrierInterval shadowCarrier = latticePresentationInterval(
      pos + n * h * 2.0, uLightDir, ${shadowCarrierArgs}
    );
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;`,
  );
  replaceRequired(
    fourD
      ? `      ts += clamp(d, uBoundingRadius * 2.0e-4, sliceVisR * 0.1);
      if (shadow < 0.02 || length(sp) > sliceVisR * 1.05) {
        break;
      }`
      : `      if (shadow < 0.02 || length(sp) > uVisibleRadius * 1.05) {
        break;
      }`,
    fourD
      ? `      ts += clamp(d, uBoundingRadius * 2.0e-4, uVisibleRadius * 0.1);
      if (shadow < 0.02 || !shadowCarrier.ok || ts > shadowCarrier.tFar) {
        break;
      }`
      : `      if (shadow < 0.02 || !shadowCarrier.ok || ts > shadowCarrier.tFar) {
        break;
      }`,
  );
  if (fourD) {
    // The 4D hit fog normalizes by the FULL certified radius R, not the
    // slice-adjusted sliceVisR (the contract's "normalized by R, not by
    // the presentation radius" rule; sliceVisR would collapse the fog
    // scale as the slice slider scrubs).
    replaceRequired(
      `      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(sliceVisR, 1.0e-6), 2.0));`,
      `      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));`,
    );
  }
  // The carrier edge is presentation coverage, never geometry. Blend the
  // shaded hit toward this pixel's own backdrop by the shared radial policy
  // and carry the same fractional coverage into the presentation sidecar.
  // The latter is load-bearing for background recomposition and depth of
  // field: beta = 1-cov + cov*fog*(1-tint) is the exact backdrop coefficient
  // of this blend followed by the existing depth fog.
  const alphaComment = fourD
    ? "    // Alpha is a terminal-status flag, not opacity:"
    : "    // Alpha 1: a HIT.";
  replaceRequired(
    `    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

${alphaComment}`,
    `    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
    float latticeVisibility = latticePresentationVisibility(
      pos, uVisibleRadius * ${fadeStartMultText}, uTilingPresentationR
    );
    col = mix(background, col, latticeVisibility);

${alphaComment}`,
  );
  replaceRequired(
    `    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),`,
    `    outTraceLayer = traceLayer(
      latticeVisibility,
      clamp(fog, 0.0, 1.0),`,
  );
  // The ground plane: the single-ball shadow corridor and the
  // too-far-from-the-ball AO skip are INVALID for an infinite lattice
  // (content repeats beyond the ball — docs/tiling-contract.md's ground
  // paragraph). The lattice arm replaces both with carrier tests: the
  // shadow ray marches through its own carrier interval, and the AO taps
  // run unconditionally, out-of-carrier taps reading open space through
  // the guarded probe DE.
  const groundCarrierArgs = fourD
    ? `hp, uLightDir, uW0, vec4(uInvRotor[0][1], uInvRotor[1][1], uInvRotor[2][1], uInvRotor[3][1]), uVisibleRadius, uTilingPresentationR`
    : `hp, uLightDir, uVisibleRadius, uTilingPresentationR`;
  replaceRequired(
    `    float corridor = uGroundBallR * 1.05 + 0.3 * along;
    if (along > 0.0 && perp2 < corridor * corridor) {`,
    `    LatticeCarrierInterval groundShadowCarrier = latticePresentationInterval(
      ${groundCarrierArgs}
    );
    if (groundShadowCarrier.ok) {`,
  );
  replaceRequired(
    `        if (shadow < 0.02 ||
            (dot(sp - uGroundBallC, uLightDir) > 0.0 &&
              length(sp - uGroundBallC) > uGroundBallR * 1.05)) {
          break;
        }`,
    `        if (shadow < 0.02 || ts > groundShadowCarrier.tFar) {
          break;
        }`,
  );
  replaceRequired(
    `    float ao = 1.0;
    float reach = uGroundBallR * (1.02 + 0.04 * float(uAoTaps));
    vec3 relC = hp - uGroundBallC;
    if (dot(relC, relC) < reach * reach) {`,
    `    float ao = 1.0;
    {
      // The ball-reach AO certificate is invalid for an infinite
      // lattice: the taps run unconditionally and the guarded probe
      // DE reads any out-of-carrier tap as open space.`,
  );
  const marchWrapper = hasMarchPair
    ? tilingMarchSource(fourD, tiling.clip !== undefined, true)
    : "";
  return `${core}${wrapper}${marchWrapper}${rest}`;
}
