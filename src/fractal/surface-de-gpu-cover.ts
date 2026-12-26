import { SLAB_COVER_PIECES } from "./surface-de-4d";

import { SLAB_FLOOR_COVER_PIECES } from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type CoverSource = ReturnType<typeof buildCover>;

export function buildCover({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const {
    lens,
    core4,
    tilingInfo,
    tiling,
    schedule,
    balloon,
    groundPlane,
    pattern,
    realLight,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
  } = settings;
  const {
    shadeStride,
    tiledSlabCover,
    tilingSlabCutsCap,
    probeWidth,
    coverWinnerMarch,
    coveredProbe,
    searchStart,
    handReach,
    nearer,
  } = variants;

  const scheduleKernelCore = (source: string, hitInfo: boolean): string => {
    if (!schedule) return source;
    const terminalDepth = hitInfo
      ? "params.maxDepth"
      : core4
        ? "params.maxDepth"
        : "maxDepth";
    let out = source
      .replaceAll(
        "for (var k = 0u; k < params.symOrder; k++)",
        "for (var k = 0u; k < scheduleSymOrder(depth); k++)",
      )
      .replaceAll(
        "for (var j = 0u; j < params.mapCount; j++)",
        "for (var j = scheduleMapStart(depth); j < scheduleMapEnd(depth); j++)",
      )
      .replaceAll(
        "length(img - params.boundCenter)",
        "length(img - scheduleBound(depth + 1u).xyz)",
      )
      .replaceAll(
        "length(jImg - params.boundCenter) - params.boundingRadius",
        "length(jImg - scheduleBound(depth + 1u).xyz) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "segmentRadius4(jImg, jExt) - params.boundingRadius",
        "segmentRadius4(jImg, jExt) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "length(jImg) - params.boundingRadius",
        "length(jImg) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "return childScale * max(r - params.boundingRadius, inner);",
        "return childScale * max(r - scheduleBound(depth).w, inner);",
      )
      .replaceAll("r - R", "r - scheduleBound(depth + 1u).w")
      .replaceAll("eR > R", "eR > scheduleBound(depth + 1u).w")
      .replaceAll("eR <= R", "eR <= scheduleBound(depth + 1u).w")
      .replaceAll("eR - R", "eR - scheduleBound(depth + 1u).w")
      .replaceAll("evR > R", "evR > scheduleBound(depth + 1u).w")
      .replaceAll("evR - R", "evR - scheduleBound(depth + 1u).w")
      .replaceAll("c3R > R", "c3R > scheduleBound(depth + 1u).w")
      .replaceAll("c3R <= R", "c3R <= scheduleBound(depth + 1u).w")
      .replaceAll("c4R > R", "c4R > scheduleBound(depth + 1u).w")
      .replaceAll("c4R <= R", "c4R <= scheduleBound(depth + 1u).w")
      .replaceAll(
        "r > params.escapeRadius",
        "r > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "lbR > params.escapeRadius",
        "lbR > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c1R > params.escapeRadius",
        "c1R > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c1R <= params.escapeRadius",
        "c1R <= scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c2R > params.escapeRadius",
        "c2R > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c2R <= params.escapeRadius",
        "c2R <= scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll("lbR - R", "lbR - scheduleBound(depth + 1u).w")
      .replaceAll("lbR / R", "lbR / scheduleBound(depth + 1u).w")
      .replaceAll("lbAbsY / R", "lbAbsY / scheduleBound(depth + 1u).w")
      .replaceAll("c1R / R", "c1R / scheduleBound(depth + 1u).w")
      .replaceAll("abs(c1Q.y) / R", "abs(c1Q.y) / scheduleBound(depth + 1u).w")
      .replaceAll("if (depth == 0u", "if (depth == params.scheduleDepth")
      .replaceAll(
        `    trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;`,
        `    if (depth >= params.scheduleDepth) {
      trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
      trapNorm += trapW;
      trapW *= shade.colorSpeed;
    }`,
      )
      .replaceAll(
        `    trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;`,
        `    if (depth >= params.scheduleDepth) {
      trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
      trapNorm += trapW;
      trapW *= shade.colorSpeed;
    }`,
      );
    out = out
      .replaceAll(
        "fcR[frontierIx(cc, li)] - R",
        `fcR[frontierIx(cc, li)] - scheduleBound(${terminalDepth}).w`,
      )
      .replaceAll("fcR[cc] - R", `fcR[cc] - scheduleBound(${terminalDepth}).w`)
      .replaceAll("aR - R", `aR - scheduleBound(${terminalDepth}).w`)
      .replaceAll("bR - R", `bR - scheduleBound(${terminalDepth}).w`);
    return out;
  };

  // THE SLAB COVER (option doc, THE SLAB COVER in the module doc): the
  // value wrapper the nonlinear 4D slab query runs. The composed descent
  // above it is the POINT estimator (renamed `surfaceDECovered`), so each
  // sample is one point descent on the attractor-frame segment — the CPU
  // oracle's `estimateDistance4SlabCover` term for term: N equally spaced
  // midpoints, each certified `DE(mid) - halfPiece` by the triangle
  // inequality over the point estimator's own distance-bound contract.
  // A COMPLETE partition makes the bound sound at any N; the count is the
  // measured accuracy/cost point (`SLAB_COVER_PIECES`). The public
  // signature stays `(pIn, cutoff, li)` — the wrapper owns the view lift
  // the covered body no longer does — so every outer composition
  // (balloon) and the mode entries are untouched. Zero thickness takes
  // the point body, value for value.
  const coverFraction = 1 / SLAB_COVER_PIECES;
  // REAL LIGHT TAKES THE PIECES ONE AT A TIME. All of them in one go is a
  // chain as many searches long, up to 150 ms for a single group of a fold
  // system, and no job can be shorter than its longest chain. So it names the
  // span of pieces a call answers for and keeps the least of them itself.
  const coverPieces = realLight
    ? "var i = realLightPieceFrom; i < realLightPieceTo"
    : `var i = 0u; i < ${SLAB_COVER_PIECES}u`;
  const coverPieceText = (at: string, bound: string, place: string): string =>
    `${handReach(`${bound} + halfPiece`, "").trim()}
      let d = surfaceDECovered(${at}, innerCutoff, li);
      if (${nearer("d", `${bound} + halfPiece`)}) {
        ${bound} = d - halfPiece;
        ${place} = s;
      }`;
  const coverValueWrapText = /* wgsl */ `// The nonlinear slab query's bounded midpoint cover
// (surface-de-4d.ts's estimateDistance4SlabCover): ${SLAB_COVER_PIECES}
// equally spaced piece midpoints on the lifted segment, each a POINT
// descent into the body above certified by the triangle inequality
// (\`DE(mid) - halfPiece\`) — sound for any piece count, since the cover
// is a complete partition; ${SLAB_COVER_PIECES} is the measured working
// point. \`cutoff > 0\` adds the piece radius to each inner query, so a
// sample clearing \`cutoff + halfPiece\` proves the cover clears \`cutoff\`.
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return surfaceDECovered(q0, cutoff, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let halfPiece = length(e) * ${coverFraction};
  let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
  var bound = ${searchStart()};
  for (${coverPieces}; i++) {
    let s = -1.0 + (2.0 * f32(i) + 1.0) * ${coverFraction};
    ${
      realLight
        ? coverPieceText("q0 + s * e", "bound", "slabWinS")
        : coverWinnerMarch
          ? `let d = surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece;
    if (d < bound) {
      bound = d;
      slabWinS = s;
    }`
          : `bound = min(bound, surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece);`
    }
  }
  return max(bound, 0.0);
}`;
  const coverProbeTarget =
    probeWidth === null ? "surfaceDECovered" : "surfaceDEProbeCovered";
  const coverWinnerDecl =
    coverWinnerMarch || coveredProbe
      ? `// THE WINNING PIECE: the segment parameter, in [-1, 1], of the cover
// sample a hit lies on. The march writes it, shade reads it back.
var<private> slabWinS: f32;${
          coveredProbe
            ? `
// The probe's zero level at that sample: its piece radius, which the
// hit-info latches (see \`coverPadText\` in the generator).
var<private> slabWinPad: f32;`
            : ""
        }${
          coveredProbe && tiledSlabCover
            ? `
// The wall piece holding that sample: its centre, in the same parameter,
// and its half-length. Latched with the pad, for the probe's clip.
var<private> slabWinMid: f32;
var<private> slabWinHalf: f32;`
            : ""
        }
`
      : "";
  // Shade's read of the lane, ahead of every hit-info call. The pad is the
  // untiled piece radius until the hit-info latches the hit's own.
  const coverWinnerSeed = coveredProbe
    ? `  slabWinS = st.w;
  slabWinPad = length(rotorInvWCol4()) * params.sliceHalfW * ${coverFraction};
`
    : "";
  // The zero level the taps measure from. The march stopped where the FULL
  // body read the piece radius; a frontier core's taps run the width-1
  // body, which can read a little less there, and a shadow ray that starts
  // below zero blacks its pixel out (dots along every seam between pieces).
  // So that core takes its own reading at the hit when it is the smaller.
  // The affine ladder taps the body that marched and needs no second look.
  const coverPadText = (point: string, halfPiece: string): string =>
    probeWidth === null
      ? `slabWinPad = ${halfPiece};`
      : `${realLight ? `realLightReach = ${halfPiece};\n  ` : ""}slabWinPad = min(${halfPiece}, ${coverProbeTarget}(${point}, 0.0, li));`;
  const coverProbeWrapText = /* wgsl */ `// The covered shading probe (\`coveredProbe\`): the point estimate at the
// WINNING sample (\`slabWinS\`, THE WINNING PIECE) less its pad.
// The marched surface IS that level set, so the value is ~0 at the hit and
// has the surface's own slope there. SIGNED: a normal tap may sit inside.
fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return ${coverProbeTarget}(q0, cutoff, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let innerCutoff = select(0.0, cutoff + slabWinPad, cutoff > 0.0);
${handReach("realLightReach + slabWinPad", "  ")}  return ${coverProbeTarget}(q0 + slabWinS * e, innerCutoff, li) - slabWinPad;
}`;
  // The FLOOR's shadow and contact taps have no hit and so no winning
  // piece: they ask for the whole slab, at a coarser cover of their own
  // ({@link SLAB_FLOOR_COVER_PIECES}).
  const floorFraction = 1 / SLAB_FLOOR_COVER_PIECES;
  const floorProbeLeaf = tiledSlabCover
    ? `let folded = tilingFold(q0 + s * e);
    if (!folded.ok) {
      return 0.0;
    }
    let d = ${coverProbeTarget}(folded.point, innerCutoff, li);
    bound = min(bound, ${tiling?.clip ? "max(d, tilingClipSdf(folded.point.xyz))" : "d"} - halfPiece);`
    : `bound = min(bound, ${coverProbeTarget}(q0 + s * e, innerCutoff, li) - halfPiece);`;
  const coverFloorProbeWrapText =
    coveredProbe && groundPlane
      ? /* wgsl */ `

// The FLOOR taps' probe: no hit, so no winning sample — a cover of the
// whole slab at ${SLAB_FLOOR_COVER_PIECES} pieces.
fn surfaceDEFloorProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.sliceHalfW <= 0.0) {
    return surfaceDEProbe(pIn, cutoff, li);
  }${
    tiledSlabCover
      ? `
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }`
      : ""
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  let e = rotorInvWCol4() * params.sliceHalfW;
  let halfPiece = length(e) * ${floorFraction};
  let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
  var bound = 1e30;
  for (var i = 0u; i < ${SLAB_FLOOR_COVER_PIECES}u; i++) {
    let s = -1.0 + (2.0 * f32(i) + 1.0) * ${floorFraction};
    ${floorProbeLeaf}
  }
  return max(bound, 0.0);
}`
      : "";
  // The cover's hit-info twin: the descent at the winning sample, which the
  // march already found (THE WINNING PIECE). sStar becomes that sample's
  // parameter (the exact path's own read is the segment parameter it
  // descended to), and the no-lens pattern source is the winning sample's
  // final-applied attractor point, matching the exact body's
  // `finalApply4(rotorInvApply4(…w0 + sStar*h))` line. Under a fold-final
  // lens the covered lens hit-info already resolved the winning branch
  // tuple into source4; only sStar is overwritten then.
  const coverHitInfoWrapText = /* wgsl */ `// The covered hit-info twin: attribute the hit to the sample the march
// accepted it on, so radius/pattern coloring rides the piece that won.
fn surfaceDEHitInfo(pIn: vec3f, li: u32) -> SurfaceHitInfo {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return surfaceDEHitInfoCovered(q0, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let qWin = q0 + slabWinS * e;
  ${coverPadText("qWin", `length(e) * ${coverFraction}`)}
  var hi = surfaceDEHitInfoCovered(qWin, li);
  hi.sStar = slabWinS;${
    pattern && !lens
      ? `
  hi.source4 = finalApply4(rotorInvApply4(vec4f(pIn, params.w0 + slabWinS * params.sliceHalfW)));`
      : ""
  }
  return hi;
}`;

  // THE SPLIT-PLUS-COVER ARM (tiling + slabCover): the tiled wrapper's
  // piece loop calling the covered POINT body. The split vocabulary
  // (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator in
  // the header) divides the lifted segment at every wall crossing — at
  // most maxWordLength + 1 pieces, on each of which the fold is ONE
  // isometry, so the piece's folded image is straight — and each folded
  // piece is answered by the BOUNDED MIDPOINT COVER over it:
  // ${SLAB_COVER_PIECES} equally spaced point descents into the covered
  // body, each certified `DE(mid_i) - halfPiece` by the triangle
  // inequality over a COMPLETE partition of the piece — the cover's own
  // soundness argument, per piece, so the composition adds no soundness
  // surface. The piece loop mirrors `tilingSlabValueWrapText` term for
  // term (the DE+clip combined AT ONE SEGMENT PARAMETER per piece), the
  // cover loop mirrors `coverValueWrapText`'s sample loop term for term
  // (cutoff `+ halfPiece` per piece, its own contract). Zero thickness is
  // the tiled point path, value for value.
  const tilingSlabCoverValueWrapText = tiledSlabCover
    ? /* wgsl */ `// Finite reflection tiling through a SLAB query on a nonlinear fold
// set: the split vocabulary (tiling.ts's tilingSlabPieces — the baked
// walls and cut enumerator in the header) divides the lifted segment at
// every wall crossing — at most maxWordLength + 1 pieces, on each of
// which the fold is ONE isometry, so the piece's folded image is
// straight — and each folded piece is answered by the BOUNDED MIDPOINT
// COVER over it: ${SLAB_COVER_PIECES} equally spaced point descents into
// the covered body above, each certified \`DE(mid_i) - halfPiece\` by the
// triangle inequality over a COMPLETE partition of the piece. The answer
// is min_j max(coverCert_j, clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter,
// the min over the complete piece cover lower-bounds the segment's
// distance. The cutoff threads like the cover's: a piece asked at
// cutoff + halfPiece that clears it proves the piece clears cutoff.
// Zero thickness takes the point path, value for value.
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return 0.0;
    }
    let inner = surfaceDECovered(folded.point, cutoff, li);
    ${tiling?.clip ? "return max(inner, tilingClipSdf(folded.point.xyz));" : "return inner;"}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(q0, e, &cuts);
  var bound = ${searchStart()};
  var k = 0u;
  loop {
    if (k + 1u >= cutCount) {
      break;
    }
    let s0 = cuts[k];
    let s1 = cuts[k + 1u];
    k = k + 1u;
    if (s1 <= s0) {
      continue;
    }
    let fa = tilingFold(q0 + s0 * e);
    let fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) {
      return 0.0;
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    let halfPiece = halfLen * ${coverFraction};
    let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
    var coverBound = ${realLight ? "bound" : "1e30"};${coverWinnerMarch ? "\n    var coverS = 0.0;" : ""}
    for (${coverPieces}; i++) {
      let s = -1.0 + (2.0 * f32(i) + 1.0) * ${coverFraction};
      ${
        realLight
          ? coverPieceText("mid + s * ext", "coverBound", "coverS")
          : coverWinnerMarch
            ? `let d = surfaceDECovered(mid + s * ext, innerCutoff, li) - halfPiece;
      if (d < coverBound) {
        coverBound = d;
        coverS = s;
      }`
            : `coverBound = min(coverBound, surfaceDECovered(mid + s * ext, innerCutoff, li) - halfPiece);`
      }
    }
    let pieceBound = ${tiling?.clip ? "max(coverBound, tilingClipSdf(mid.xyz) - halfLen)" : "coverBound"};
    ${
      coverWinnerMarch
        ? `if (pieceBound < bound) {
      bound = pieceBound;
      slabWinS = s0 + (coverS + 1.0) * 0.5 * (s1 - s0);
    }`
        : `bound = min(bound, pieceBound);`
    }
  }
  return max(bound, 0.0);
}`
    : "";
  // The composed arm's shading probe (`coveredProbe`): the untiled probe's
  // rule inside the winning WALL piece, whose centre and half-length the
  // hit-info below latches — the fold is continuous, so a tap near the hit
  // stays on that piece's image. The clip rides the wall piece's own
  // midpoint, exactly as the value wrapper intersects it.
  const tilingSlabCoverProbeWrapText = tiledSlabCover
    ? /* wgsl */ `// The composed shading probe (\`coveredProbe\` under tiling): the point
// estimate at the folded WINNING sample less its pad, intersected
// with the clip at the winning wall piece's midpoint — the marched
// surface's own level set, SIGNED.
fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return 0.0;
    }
    let inner = ${coverProbeTarget}(folded.point, cutoff, li);
    ${tiling?.clip ? "return max(inner, tilingClipSdf(folded.point.xyz));" : "return inner;"}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let folded = tilingFold(q0 + slabWinS * e);
  if (!folded.ok) {
    return 0.0;
  }
  let innerCutoff = select(0.0, cutoff + slabWinPad, cutoff > 0.0);
${handReach("realLightReach + slabWinPad", "  ")}  let inner = ${coverProbeTarget}(folded.point, innerCutoff, li) - slabWinPad;${
        tiling?.clip
          ? `
  let wallMid = tilingFold(q0 + slabWinMid * e);
  if (!wallMid.ok) {
    return 0.0;
  }
  return max(inner, tilingClipSdf(wallMid.point.xyz) - slabWinHalf);`
          : `
  return inner;`
      }
}`
    : "";
  // The composed hit-info twin: the descent at the winning sample's folded
  // position, which the march already found (slabWinS is in the original
  // slab coordinate). tilingPoint — the chamber point every 4D tiled color
  // source reads — is that position. The winning wall piece is the one
  // holding slabWinS, a cover midpoint and so never on a wall; the probe
  // above reads its centre and half-length. Zero thickness keeps the point
  // path.
  const tilingSlabCoverHitInfoWrapText = tiledSlabCover
    ? /* wgsl */ `// Finite tiling hit attribution through a SLAB query on a nonlinear
// fold set: attribute the hit to the cover sample the march accepted it
// on, and latch that sample's wall piece for the shading probe.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = rotorInvApply4(vec4f(p, params.w0));
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = rawTilingPoint;
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(rawTilingPoint);
    if (!folded.ok) {
      return failed;
    }
    var info = surfaceDEHitInfoCovered(folded.point, li);
    info.tilingPoint = folded.point;${
      balloon && pattern && core4 && !lens
        ? "\n  info.source4 = finalApply4(folded.point);"
        : ""
    }
    return info;
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(rawTilingPoint, e, &cuts);
  for (var k = 0u; k + 1u < cutCount; k++) {
    if (slabWinS <= cuts[k + 1u]) {
      slabWinMid = 0.5 * (cuts[k] + cuts[k + 1u]);
      slabWinHalf = 0.5 * (cuts[k + 1u] - cuts[k]) * length(e);
      break;
    }
  }
  let folded = tilingFold(rawTilingPoint + slabWinS * e);
  if (!folded.ok) {
    return failed;
  }
  ${coverPadText("folded.point", `slabWinHalf * ${coverFraction}`)}
  var info = surfaceDEHitInfoCovered(folded.point, li);
  info.tilingPoint = folded.point;
  info.sStar = slabWinS;${
    balloon && pattern && core4 && !lens
      ? `
  info.source4 = finalApply4(folded.point);`
      : ""
  }
  return info;
}`
    : "";
  return {
    scheduleKernelCore,
    coverFraction,
    coverValueWrapText,
    coverWinnerDecl,
    coverWinnerSeed,
    coverProbeWrapText,
    coverFloorProbeWrapText,
    coverHitInfoWrapText,
    tilingSlabCoverValueWrapText,
    tilingSlabCoverProbeWrapText,
    tilingSlabCoverHitInfoWrapText,
  };
}
