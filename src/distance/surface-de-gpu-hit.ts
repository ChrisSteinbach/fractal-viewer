import { LATTICE_TILING_CODE } from "../shape/tiling";

import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { KernelCore } from "./surface-de-gpu-context";
import type { LensHitSource } from "./surface-de-gpu-lens-hit";
import type { CoverSource } from "./surface-de-gpu-cover";

export type HitSource = ReturnType<typeof buildHit>;

export function buildHit({
  settings,
  variants,
  core: coreSource,
  lensHit,
  cover,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  core: KernelCore;
  lensHit: LensHitSource;
  cover: CoverSource;
}) {
  const {
    core,
    lens,
    core4,
    forward,
    tilingInfo,
    tiling,
    latticeTiling,
    balloon,
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
  } = settings;
  const {
    slabExt,
    slabCover,
    tiledSlab,
    tiledSlabCover,
    tilingSlabCutsCap,
    probeWidth,
    coveredProbe,
    handReach,
    nearer,
  } = variants;
  const { rawCoreHitInfoText } = coreSource;
  const { lensHitWrapText, lens4HitWrapText } = lensHit;
  const {
    scheduleKernelCore,
    coverHitInfoWrapText,
    tilingSlabCoverHitInfoWrapText,
  } = cover;

  const coreHitInfoText = scheduleKernelCore(rawCoreHitInfoText, true);
  const lensedHitInfoText = lens
    ? `${coreHitInfoText.replace(
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoCore(",
      )}

// The lens hit-info argmin sweep — around the renamed
// core hit-info, like the value pair below.
${core4 ? lens4HitWrapText : lensHitWrapText}`
    : coreHitInfoText;
  const coveredHitInfoText = slabCover
    ? `${lensedHitInfoText.replace(
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoCovered(",
      )}

${coverHitInfoWrapText}`
    : lensedHitInfoText;

  // THE BALLOON WRAPPER (module doc): rename exactly one
  // PUBLIC definition one level out — under a lens the public names are
  // the lens wrappers, and the `(` anchor keeps the …Core/…Fractal
  // names untouched — throwing on structural surprises rather than
  // emitting a half-wrapped kernel.
  const balloonRename = (src: string, from: string, to: string): string => {
    const at = src.indexOf(from);
    if (at < 0 || src.includes(from, at + from.length)) {
      throw new Error(
        `surface-de-gpu: balloon rename expected exactly one "${from}"`,
      );
    }
    return src.replace(from, to);
  };
  // The balloon hit-info wrapper (the GLSL arm's surfaceDEBalloonHitInfo
  // term for term): argmin over the two terms' VALUE form picks which
  // query point's hit-info descent runs — ties to the fractal term
  // (`dS < dF` strict, the oracle's attribution convention) — and
  // colorPos carries the winner's own query point to the height/radius
  // color sources, while `shell` carries WHICH term that was,
  // so the shade entry's echo tint reaches shell hits alone. The value
  // form is the probe under fold shade configs (GLSL parity: its balloon
  // hit-info rides the no-cutoff value form, which folds route to the
  // probe — the width-1 probe's 23.8x shading verdict).
  const balloonValueDe =
    probeWidth === null && !coveredProbe
      ? "surfaceDEFractal"
      : "surfaceDEProbeFractal";
  const balloonHitWrapText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
${handReach("1.0e30", "  ")}  let dF = ${balloonValueDe}(p, 0.0, li);
  let inv = balloonInvert(p);
${handReach("1.0e30", "  ")}  let dS = inv.w * ${balloonValueDe}(inv.xyz, 0.0, li);
  if (dS < dF) {
    var hi = surfaceDEHitInfoFractal(inv.xyz, li);
    hi.colorPos = inv.xyz;
    hi.shell = 1.0;
    return hi;
  }
  var hi = surfaceDEHitInfoFractal(p, li);
  hi.colorPos = p;
  hi.shell = 0.0;
  return hi;
}`;
  const withBalloonHitInfo = (inner: string): string =>
    balloon
      ? `${balloonRename(
          inner,
          "fn surfaceDEHitInfo(",
          "fn surfaceDEHitInfoFractal(",
        )}

// The balloon hit-info argmin wrapper — around the renamed
// public, the lens sweep's mechanism one level further out.
${balloonHitWrapText}`
      : inner;
  const tilingLiftExpression = core4
    ? core === "escape4"
      ? "liftEscape4(p)"
      : "rotorInvApply4(vec4f(p, params.w0))"
    : "p";
  const tilingHitFoldedPoint = latticeTiling ? "folded" : "folded.point";
  const tilingHitCoreArgs = core4
    ? `${tilingHitFoldedPoint}${!forward && slabExt ? ", vec4f(0.0)" : ""}, li`
    : `${tilingHitFoldedPoint}, li`;
  const tilingHitPoint4 = core4
    ? tilingHitFoldedPoint
    : `vec4f(${tilingHitFoldedPoint}, 0.0)`;
  const tilingRawPoint4 = core4
    ? "rawTilingPoint"
    : "vec4f(rawTilingPoint, 0.0)";
  const finiteTiledHitInfoText =
    tiling && !latticeTiling
      ? `${balloonRename(
          lensedHitInfoText,
          "fn surfaceDEHitInfo(",
          "fn surfaceDEHitInfoTilingCore(",
        )}

${
  // The composed slab attribution: the winning piece is the
  // VALUE-argmin piece (the same min the value wrapper returns,
  // clip included), and only that piece's hit info is built. The
  // core hit-info's own sStar is the segment parameter on the
  // PIECE's folded segment, so it remaps into the original slab
  // coordinate (s = start + (sLocal + 1) / 2 * (end - start)),
  // and tilingPoint — the chamber point every 4D tiled color
  // source reads — is the winning piece's hit position, not the
  // raw query's fold. Zero thickness keeps the point path.
  tiledSlab
    ? `// Finite tiling hit attribution through a SLAB query: attribute the
// hit to the VALUE-argmin piece, so radius/pattern coloring rides the
// piece that actually won.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(rawTilingPoint);
    if (!folded.ok) {
      return failed;
    }
    var info = surfaceDEHitInfoTilingCore(${tilingHitFoldedPoint}, vec4f(0.0), li);
    info.tilingPoint = ${tilingHitPoint4};${
      balloon && pattern && core4 && !lens
        ? "\n  info.source4 = finalApply4(folded.point);"
        : ""
    }
    return info;
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(rawTilingPoint, e, &cuts);
  var bestD = 1e30;
  var bestStart = -1.0;
  var bestEnd = 1.0;
  var bestMid = vec4f(0.0);
  var bestExt = vec4f(0.0);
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
    let fa = tilingFold(rawTilingPoint + s0 * e);
    let fb = tilingFold(rawTilingPoint + s1 * e);
    if (!fa.ok || !fb.ok) {
      return failed;
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
${handReach("bestD", "    ")}    var pieceBound = surfaceDETilingCore(mid, ext, 0.0, li);
    ${tiling?.clip ? `pieceBound = max(pieceBound, tilingClipSdf(mid.xyz) - halfLen);` : ""}
    if (${nearer("pieceBound", "bestD")}) {
      bestD = pieceBound;
      bestStart = s0;
      bestEnd = s1;
      bestMid = mid;
      bestExt = ext;
    }
  }
  var info = surfaceDEHitInfoTilingCore(bestMid, bestExt, li);
  let sLocal = info.sStar;
  info.tilingPoint = bestMid + sLocal * bestExt;
  info.sStar = bestStart + (sLocal + 1.0) * 0.5 * (bestEnd - bestStart);${
    balloon && pattern && core4 && !lens
      ? "\n  info.source4 = finalApply4(bestMid + sLocal * bestExt);"
      : ""
  }
  return info;
}`
    : `// Finite tiling hit attribution: fold FIRST, then ask the untouched
// core/lens trajectory at that folded point. The optional clip moves only
// the distance max; it has no transform-slot trajectory of its own.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  let folded = tilingFold(rawTilingPoint);
  if (!folded.ok) {
    return failed;
  }
  var info = surfaceDEHitInfoTilingCore(${tilingHitCoreArgs});
  info.tilingPoint = ${tilingHitPoint4};${
    balloon && pattern && core4 && !lens
      ? "\n  info.source4 = finalApply4(folded.point);"
      : ""
  }
  return info;
}`
}`
      : "";
  const latticeTiledHitInfoText = latticeTiling
    ? `${balloonRename(
        lensedHitInfoText,
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoTilingCore(",
      )}

// Mirrored lattice hit attribution: fold FIRST, then ask the untouched
// core/lens trajectory once at that canonical-cell point. The mandatory ball
// and optional clip move only the distance max; neither owns a transform-slot
// trajectory of its own.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${LATTICE_TILING_CODE}u) {
    return failed;
  }
  let folded = tilingFold(rawTilingPoint, params.tilingH);
  var info = surfaceDEHitInfoTilingCore(${tilingHitCoreArgs});
  info.tilingPoint = ${tilingHitPoint4};
  return info;
}`
    : "";
  const tiledHitInfoText = withBalloonHitInfo(
    tiling
      ? latticeTiling
        ? latticeTiledHitInfoText
        : tiledSlabCover
          ? `${balloonRename(
              lensedHitInfoText,
              "fn surfaceDEHitInfo(",
              "fn surfaceDEHitInfoCovered(",
            )}

${tilingSlabCoverHitInfoWrapText}`
          : finiteTiledHitInfoText
      : coveredHitInfoText,
  );
  return { balloonRename, tiledHitInfoText };
}
