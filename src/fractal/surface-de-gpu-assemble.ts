import { SURFACE_LENS_SWIRL } from "./surface-de";
import { inversionDistanceShaderSource } from "./inversion";
import { SWIRL_BALLOON_STRIDE_TRANSITION } from "./swirl-lens";

import { siTransportWorkNames } from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { CondensationSource } from "./surface-de-gpu-condensation";
import type { SharedSource } from "./surface-de-gpu-shared";
import type { ShadingSource } from "./surface-de-gpu-shading";
import type { OpticsSource } from "./surface-de-gpu-optics";
import type { MarchSource } from "./surface-de-gpu-march";
import type { EntrySource } from "./surface-de-gpu-entry";
import type { HeaderSource } from "./surface-de-gpu-header";
import type { LensSource } from "./surface-de-gpu-lens";
import type { TilingSource } from "./surface-de-gpu-tiling";

export function assembleKernel({
  settings,
  variants,
  condensation,
  shared,
  shading,
  optics,
  march,
  entry: entrySource,
  header,
  lens,
  tiling: tilingSource,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  condensation: CondensationSource;
  shared: SharedSource;
  shading: ShadingSource;
  optics: OpticsSource;
  march: MarchSource;
  entry: EntrySource;
  header: HeaderSource;
  lens: LensSource;
  tiling: TilingSource;
}): string {
  const {
    mode,
    opts,
    core4,
    forward,
    siCore,
    mengerCore,
    sphairaCore,
    tiling,
    latticeTiling,
    rootHiddenHelperText,
    balloon,
    meshSdfHelperText,
    tilingFoldText,
    latticeCarrierText,
    tilingClipText,
    siGlassChunk,
    trapGeometryHelperText,
  } = settings;
  const {
    slabExt,
    tiledSlab,
    tilingSlabText,
    marchSample,
    latticeRadiusExpr,
    blockSearchText,
  } = variants;
  const { condensationHelperText, condensationExpandText } = condensation;
  const { scheduleHelperText, chaosHelperText, stateBoundHelperText } = shared;
  const { shadeHeightU, shadeRadiusU } = shading;
  const { opticsBlock } = optics;
  const { hitLibrary } = march;
  const { entry } = entrySource;
  const { headerText } = header;
  const { lensWrapText, lens4WrapText } = lens;
  const {
    tilingDeWrapText,
    tilingSlabMarchWrapText,
    latticeDeWrapText,
    tiledBodyBlock,
  } = tilingSource;

  // A march sample carries (certified stride, legacy acceptance distance).
  // Reuse the scalar lens's inverse prologue and ONE core evaluation, then
  // transport the two quantities separately through every outer min/max.
  // Scalar evals, shading probes and hit-info attribution retain global G.
  const lensScalarName = tiling
    ? "surfaceDETilingCore"
    : balloon
      ? "surfaceDEFractal"
      : "surfaceDE";
  const lensSampleArgs =
    core4 && tiling
      ? `pFolded${slabExt ? ", pFoldedExt" : ""}, cutoff, li`
      : "pIn, cutoff, li";
  const lensParamsName = core4 ? "lens4Params" : "lensParams";
  const lensFoldName = core4 ? "lens4Fold" : "lensFold";
  const sampleLensPrefix = (core4 ? lens4WrapText : lensWrapText)
    .split("  let fr = foldRadiiOf(")[0]
    .replace("fn surfaceDE(", "fn surfaceDEMarchLens(")
    .replace(
      ") -> f32 {",
      `) -> vec2f {
  if (params.${lensParamsName}.x != ${SURFACE_LENS_SWIRL}.0) {
    return vec2f(${lensScalarName}(${lensSampleArgs}));
  }`,
    )
    .replace(
      "let innerCutoff = cutoff / factor;",
      "let innerCutoff = select(0.0, cutoff / factor, cutoff > 0.0 && visBound < cutoff);",
    )
    .replace(
      /return max\(factor \* (surfaceDECore\([^\n]+\)), visBound\);/,
      `let raw = $1;
    let d = max(factor * raw, visBound);
    let localL = swirlMarchInverseLipschitz(length(u), params.${lensFoldName}.x, params.${lensFoldName}.y);
    let stride = max((absW * params.${lensParamsName}.w / localL) * raw, visBound);
    // Below cutoff the raw descent may be inexact. No step is taken on
    // an accepted sample; a later rejecting clip floor must dominate both
    // components, so use the legacy value on that early-return path.
    return vec2f(select(stride, d, cutoff > 0.0 && d < cutoff), d);`,
    );
  const sampleLensText = `${sampleLensPrefix}  return vec2f(${lensScalarName}(${lensSampleArgs}));
}`;
  const sampleTilingText = tiling
    ? tiledSlab
      ? tilingSlabMarchWrapText
      : (latticeTiling ? latticeDeWrapText : tilingDeWrapText)
          .replace("fn surfaceDE(", "fn surfaceDEMarch(")
          .replace(") -> f32 {", ") -> vec2f {")
          .replaceAll("return 0.0;", "return vec2f(0.0);")
          .replace(
            "return 2.0 * params.tilingPresentationR;",
            "return vec2f(2.0 * params.tilingPresentationR);",
          )
          .replace("surfaceDETilingCore(", "surfaceDEMarchLens(")
          .replace(
            `max(inner, length(folded) - ${latticeRadiusExpr})`,
            `max(inner, vec2f(length(folded) - ${latticeRadiusExpr}))`,
          )
          .replace(
            /max\((inner|bounded), (tilingClipSdf\([^\n]+\))\)/,
            "max($1, vec2f($2))",
          )
    : "";
  const sampleOuterText = balloon
    ? `${tiling ? sampleTilingText.replace("fn surfaceDEMarch(", "fn surfaceDEMarchFractal(") + "\n" : ""}fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  let fractal = ${tiling ? "surfaceDEMarchFractal" : "surfaceDEMarchLens"}(pIn, cutoff, li);
  let inv = balloonInvert(pIn);
  let innerCutoff = select(0.0, cutoff / inv.w, cutoff > 0.0);
  let inner = ${tiling ? "surfaceDEMarchFractal" : "surfaceDEMarchLens"}(inv.xyz, innerCutoff, li);
  var shell = inv.w * inner;
  let radius = length(pIn - params.balloonCenter);
  if (params.${lensParamsName}.x == ${SURFACE_LENS_SWIRL}.0 &&
      (innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * params.balloonRho) {
    shell.x = max(shell.x, inversionDistanceLowerBound(radius, params.balloonR * params.balloonR, inner.x));
  }
  if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
    let blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
    shell.x = shell.y + blend * (shell.x - shell.y);
  }
  return min(vec2f(fractal.y), shell);
}`
    : tiling
      ? sampleTilingText
      : `fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  return surfaceDEMarchLens(pIn, cutoff, li);
}`;

  const estimator = /* wgsl */ `${headerText}${tilingFoldText}${tilingSlabText}${latticeCarrierText}${tilingClipText}${scheduleHelperText}${chaosHelperText}${rootHiddenHelperText}${blockSearchText}${stateBoundHelperText}

${meshSdfHelperText}${trapGeometryHelperText}${condensationHelperText}${condensationExpandText()}${tiledBodyBlock}`;
  if (opts.glassField) {
    if (mode !== "eval" || !(forward || siCore || mengerCore || sphairaCore)) {
      throw new Error(
        "Glass needs a formula or subject estimator in eval mode.",
      );
    }
    const attributes = /* wgsl */ `
fn glassSurfaceHeight(pos: vec3f) -> f32 {
  let visR = params.visibleRadius;
  var u: f32;
  ${shadeHeightU}
  return u;
}
fn glassSurfaceRadius(pos: vec3f) -> f32 {
  let visR = params.visibleRadius;
  var u: f32;
  ${shadeRadiusU}
  return u;
}
`;
    return (estimator + hitLibrary + attributes).replaceAll(
      "@group(0)",
      "@group(1)",
    );
  }
  return /* wgsl */ `${estimator}${marchSample ? `\n${balloon ? inversionDistanceShaderSource("wgsl") : ""}\n${sampleLensText}\n${sampleOuterText}` : ""}
${entry}
${siGlassChunk ? siTransportWorkNames(opticsBlock) : opticsBlock}`;
}
