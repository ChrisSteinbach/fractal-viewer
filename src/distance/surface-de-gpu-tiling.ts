import { LATTICE_TILING_CODE } from "../shape/tiling";

import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { CoverSource } from "./surface-de-gpu-cover";
import type { HitSource } from "./surface-de-gpu-hit";
import type { LensSource } from "./surface-de-gpu-lens";

export type TilingSource = ReturnType<typeof buildTiling>;

export function buildTiling({
  settings,
  variants,
  cover,
  hit,
  lens,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  cover: CoverSource;
  hit: HitSource;
  lens: LensSource;
}) {
  const {
    core,
    core4,
    forward,
    tilingInfo,
    tiling,
    latticeTiling,
    balloon,
    realLight,
  } = settings;
  const {
    slabExt,
    tiledSlab,
    tiledSlabCover,
    tilingSlabCutsCap,
    probeWidth,
    coverWinnerMarch,
    coveredProbe,
    latticeRadiusExpr,
    latticeContainsCall,
    searchStart,
    handReach,
    nearer,
  } = variants;
  const {
    coverWinnerDecl,
    coverFloorProbeWrapText,
    tilingSlabCoverValueWrapText,
    tilingSlabCoverProbeWrapText,
  } = cover;
  const { balloonRename } = hit;
  const { lensedBodyBlock, coveredBodyBlock } = lens;

  // THE BALLOON WRAPPER (module doc): the union DE over the
  // composed variant's public value descent, derived by .replace from
  // one template string so the probe twin cannot drift (the
  // probeLensWrapText discipline).
  const balloonDeWrapText = /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
${realLight ? "  let reach = realLightReach;\n" : ""}  let dF = surfaceDEFractal(pIn, cutoff, li);${
    coverWinnerMarch ? "\n  let winF = slabWinS;" : ""
  }
  let inv = balloonInvert(pIn);
  let innerCutoff = select(0.0, cutoff / inv.w, cutoff > 0.0);
${handReach("min(min(reach, dF) / inv.w, 1.0e30)", "  ")}  let dS = inv.w * surfaceDEFractal(inv.xyz, innerCutoff, li);${
    realLight
      ? `
  if (${nearer("dS", "dF")}) {
    return dS;
  }${coverWinnerMarch ? "\n  slabWinS = winF;" : ""}
  return dF;`
      : `${
          coverWinnerMarch
            ? `
  // The winning piece belongs to the winning term (ties to the fractal).
  if (dF <= dS) {
    slabWinS = winF;
  }`
            : ""
        }
  return min(dS, dF);`
  }
}`;
  const balloonProbeWrapText = balloonDeWrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDEFractal(", "surfaceDEProbeFractal(");
  const withBalloonBody = (inner: string): string =>
    balloon
      ? `${
          probeWidth === null && !coveredProbe
            ? balloonRename(inner, "fn surfaceDE(", "fn surfaceDEFractal(")
            : balloonRename(
                balloonRename(inner, "fn surfaceDE(", "fn surfaceDEFractal("),
                "fn surfaceDEProbe(",
                "fn surfaceDEProbeFractal(",
              )
        }

// The balloon inverted-union (fractal/balloon-de.ts's
// estimateBalloonDistance, the GLSL SURFACE_BALLOON block's WGSL twin):
// min(DE(p), (|p-c|/rho)*DE(I(p))) over the compiled variant's public DE,
// conservative at every R; the shell cutoff scales by the inverse of its
// value factor so the cutoff contract survives verbatim. No far-field
// clamp here, unlike the GLSL arm's balloonInnerDE: both FORWARD cores
// are refused at codegen (their solids swallow the camera), and
// the IFS descents' far field is the value-exact sphere floor, already
// a true bound.
fn balloonInvert(p: vec3f) -> vec4f {
  let d = p - params.balloonCenter;
  // f32 floor: 1e-6 * rho (the GLSL arm's choice; the CPU oracle's 1e-12
  // would drown in f32 rounding near c).
  let fl = 1e-6 * params.balloonRho;
  let r2 = max(dot(d, d), fl * fl);
  let r = max(length(d), fl);
  return vec4f(
    params.balloonCenter + (params.balloonR * params.balloonR / r2) * d,
    r / params.balloonRho,
  );
}
${balloonDeWrapText}${
          probeWidth === null && !coveredProbe
            ? ""
            : `

// The probe taps' own balloon union — same text, renamed.
${balloonProbeWrapText}`
        }`
      : inner;

  const tilingValueLiftExpression = core4
    ? core === "escape4"
      ? "liftEscape4(pIn)"
      : "rotorInvApply4(vec4f(pIn, params.w0))"
    : "pIn";
  const tilingValueFoldedPoint = latticeTiling ? "folded" : "folded.point";
  const tilingValueCoreArgs = core4
    ? `${tilingValueFoldedPoint}${!forward && slabExt ? ", vec4f(0.0)" : ""}`
    : tilingValueFoldedPoint;
  const tilingClipReturn = tiling?.clip
    ? `return max(inner, tilingClipSdf(${tilingValueFoldedPoint}${
        core4 ? ".xyz" : ""
      }));`
    : "return inner;";
  // The composed slab wrapper's per-piece clip term — DE and clip combined
  // AT ONE SEGMENT PARAMETER (the piece), never minimized separately.
  const tilingSlabClipTerm = tiling?.clip
    ? "max(inner, tilingClipSdf(mid.xyz) - halfLen)"
    : "inner";
  const tilingSlabValueWrapText = tiledSlab
    ? /* wgsl */ `// Finite reflection tiling through a SLAB query: the split vocabulary
// (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator
// above) divides the lifted segment at every wall crossing — at most
// maxWordLength + 1 pieces, on each of which the fold is ONE isometry, so
// the piece's folded image is straight — and the inner core answers each
// folded piece with its own segment machinery. The answer is
// min_j max(coreDE(F_j), clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter,
// the min over the complete piece cover lower-bounds the segment's
// distance. The cutoff threads like the cover's: a piece asked at
// cutoff + halfLen that clears it proves the piece clears cutoff. Zero
// thickness takes the point path, value for value.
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
    let inner = surfaceDETilingCore(${tilingValueFoldedPoint}, vec4f(0.0), cutoff, li);
    ${tilingClipReturn}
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
${handReach("bound", "    ")}    let inner = surfaceDETilingCore(mid, ext, cutoff, li);
    let pieceBound = ${tilingSlabClipTerm};
    ${
      realLight
        ? `if (${nearer("pieceBound", "bound")}) {
      bound = pieceBound;
    }`
        : "bound = min(bound, pieceBound);"
    }
  }
  return max(bound, 0.0);
}`
    : "";
  const tilingDeWrapText = tiledSlab
    ? tilingSlabValueWrapText
    : tiling && !latticeTiling && !tiledSlabCover
      ? /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let folded = tilingFold(${tilingValueLiftExpression});
  if (!folded.ok) {
    return 0.0;
  }
  let inner = surfaceDETilingCore(${tilingValueCoreArgs}, cutoff, li);
  ${tilingClipReturn}
}`
      : "";
  // The composed arm's march-sample twin: the same wall split, each folded
  // piece answering through the LENS march pair (whose (stride, d) lanes
  // transport the swirl divergence — the only reason the pair exists),
  // the per-piece clip floor maxed into BOTH lanes, and the min over the
  // complete piece cover of each lane — the CPU sample twin's
  // (stride, d) transport. Zero thickness is the lens's own pair.
  const tilingSlabClipReturn2 = tiling?.clip
    ? `return max(inner, vec2f(tilingClipSdf(${tilingValueFoldedPoint}.xyz)));`
    : "return inner;";
  const tilingSlabMarchWrapText = tiledSlab
    ? /* wgsl */ `fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return vec2f(0.0);
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return vec2f(0.0);
    }
    let inner = surfaceDEMarchLens(${tilingValueFoldedPoint}, vec4f(0.0), cutoff, li);
    ${tilingSlabClipReturn2}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(q0, e, &cuts);
  var bound = vec2f(1e30);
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
      return vec2f(0.0);
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    let pair = surfaceDEMarchLens(mid, ext, cutoff, li);${
      tiling?.clip
        ? `
    let clipFloor = tilingClipSdf(mid.xyz) - halfLen;
    let d = max(pair.y, clipFloor);
    let stride = max(pair.x, clipFloor);`
        : `
    let d = pair.y;
    let stride = pair.x;`
    }
    bound = vec2f(min(bound.x, stride), min(bound.y, d));
  }
  return bound;
}`
    : "";
  const latticeClipReturn = tiling?.clip
    ? `return max(bounded, tilingClipSdf(folded${core4 ? ".xyz" : ""}));`
    : "return bounded;";
  const latticeDeWrapText = latticeTiling
    ? /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${LATTICE_TILING_CODE}u) {
    return 0.0;
  }
  // Probe taps outside the finite presentation carrier are OPEN SPACE:
  // the window boundary must never read as geometry, cast a shadow or
  // contribute AO (lattice-march.ts's contract). The march itself never
  // samples outside the interval, so the guard only ever fires on
  // normal/AO/shadow probes and the bench's in-domain evals.
  if (!${latticeContainsCall("pIn")}) {
    return 2.0 * params.tilingPresentationR;
  }
  let folded = tilingFold(${tilingValueLiftExpression}, params.tilingH);
  let inner = surfaceDETilingCore(${tilingValueCoreArgs}, cutoff, li);
  let bounded = max(inner, length(folded) - ${latticeRadiusExpr});
  ${latticeClipReturn}
}`
    : "";
  const tilingProbeWrapText = tiling
    ? (latticeTiling ? latticeDeWrapText : tilingDeWrapText)
        .replace("fn surfaceDE(", "fn surfaceDEProbe(")
        .replaceAll("surfaceDETilingCore(", "surfaceDEProbeTilingCore(")
    : "";
  const finiteTiledBodyBlock =
    tiling && !latticeTiling && !tiledSlabCover
      ? `${balloonRename(
          probeWidth === null
            ? lensedBodyBlock
            : balloonRename(
                lensedBodyBlock,
                "fn surfaceDEProbe(",
                "fn surfaceDEProbeTilingCore(",
              ),
          "fn surfaceDE(",
          "fn surfaceDETilingCore(",
        )}

// Finite reflection tiling: fold once, evaluate the untouched compiled
// core/lens, then intersect with the optional authored analytic clip through
// max(core, signed SDF). The group word refuses stale source/params pairings.
${tilingDeWrapText}${
          probeWidth === null
            ? ""
            : `

// The shade taps' probe width gets the identical outer composition.
${tilingProbeWrapText}`
        }`
      : "";
  // THE SPLIT-PLUS-COVER body block: the covered POINT body (the cover
  // flow's own rename — `surfaceDECovered`, `surfaceDEProbeCovered`) with
  // the composed tiled wrappers owning the public names. No
  // `surfaceDETilingCore` exists here: the piece loop inlines the cover's
  // sample loop over `surfaceDECovered` directly (THE SPLIT-PLUS-COVER
  // ARM's comment).
  const tiledSlabCoverBodyBlock = tiledSlabCover
    ? `${lensedBodyBlock
        .replace("fn surfaceDE(", "fn surfaceDECovered(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCovered(")}

${coverWinnerDecl}${tilingSlabCoverValueWrapText}${
        coveredProbe
          ? `

// The composed shading taps' own probe, at the winning sample.
${tilingSlabCoverProbeWrapText}${coverFloorProbeWrapText}`
          : ""
      }`
    : "";
  const latticeTiledBodyBlock = latticeTiling
    ? `${balloonRename(
        probeWidth === null
          ? lensedBodyBlock
          : balloonRename(
              lensedBodyBlock,
              "fn surfaceDEProbe(",
              "fn surfaceDEProbeTilingCore(",
            ),
        "fn surfaceDE(",
        "fn surfaceDETilingCore(",
      )}

// Mirrored affine-A1 lattice: fold once, evaluate the untouched compiled
// core/lens once, then intersect with the mandatory origin-centred authority
// ball and optional authored analytic clip. The code word refuses stale
// source/params pairings; h is the resolver-owned half-cell.
${latticeDeWrapText}${
        probeWidth === null
          ? ""
          : `

// The shade taps' probe width gets the identical outer composition.
${tilingProbeWrapText}`
      }`
    : "";
  // In 4D tiling lifts each visible 3D query into the sliced attractor.
  // Balloon therefore wraps this completed public estimator, keeping its
  // inversion in the displayed 3D space and its source attribution intact.
  const tiledBodyBlock = withBalloonBody(
    tiling
      ? latticeTiling
        ? latticeTiledBodyBlock
        : tiledSlabCover
          ? tiledSlabCoverBodyBlock
          : finiteTiledBodyBlock
      : coveredBodyBlock,
  );
  return {
    tilingDeWrapText,
    tilingSlabMarchWrapText,
    latticeDeWrapText,
    tiledBodyBlock,
  };
}
