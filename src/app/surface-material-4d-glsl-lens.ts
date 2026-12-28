/**
 * The 4D swirl lens: a text transform that turns the descent bodies into
 * its cores and takes the public surfaceDE names, with the march's stride
 * correction.
 */
import { SWIRL_BALLOON_STRIDE_TRANSITION } from "../fractal/swirl-lens";
import { inversionDistanceShaderSource } from "../fractal/inversion";
import { swirlLensShaderSource } from "../fractal/swirl-lens-shader";

/** Swirl has one inverse, so its point-only wrapper can reuse the affine
 * 4D ladder without importing the multibranch fold-final compute arm. */
export function withSwirlLens4(source: string): string {
  const start = source.indexOf("  float surfaceDE(vec3 p, float cutoff) {");
  const end = source.indexOf("\n#if SURFACE_BALLOON\n#undef surfaceDE", start);
  if (start < 0 || end < 0) {
    throw new Error(
      "surface-material-4d: swirl lens core boundaries are missing",
    );
  }
  // The wrapper owns the view lift. The unchanged affine ladder receives
  // one point in the raw attractor frame, as the WGSL lens cores do.
  let core = source
    .slice(start, end)
    .replace(/\bsurfaceDE\b/g, "surfaceDESwirlCore");
  core = core
    .replace(/\bvec3 p\b/g, "vec4 pIn")
    .replaceAll("vec4 q = uInvRotor * vec4(p, uW0);", "vec4 q = pIn;")
    .replaceAll("bool segment = uSliceHalfW > 0.0;", "bool segment = false;")
    .replace(
      "return surfaceDESwirlCore(p, 0.0);",
      "return surfaceDESwirlCore(pIn, 0.0);",
    );
  const declarations = `
uniform vec4 uLensParams;
uniform float uLensRadius;
uniform float uLensLipschitz;
uniform mat4 uLensInvM;
uniform vec4 uLensInvT;
uniform mat4 uLensPostInvM;
uniform vec4 uLensPostInvT;
${swirlLensShaderSource("glsl", 4)}
${inversionDistanceShaderSource("glsl")}
`;
  const wrapper = `
float surfaceDE(vec3 p, float cutoff) {
  vec4 q = uInvRotor * vec4(p, uW0);
  float visBound = length(q) - uVisibleRadius;
  vec4 u = (uLensPostInvM * q + uLensPostInvT) * uLensParams.y;
  vec4 pre = swirlLensInverse(u);
  vec4 raw = uLensInvM * pre + uLensInvT;
  float factor = uLensParams.z * uLensParams.w / uLensLipschitz;
  return max(factor * surfaceDESwirlCore(raw, cutoff / factor), visBound);
}
#if SURFACE_BALLOON
#define surfaceDEMarch surfaceDEMarchFractal
#endif
vec2 surfaceDEMarch(vec3 p, float cutoff) {
  vec4 q = uInvRotor * vec4(p, uW0);
  float visBound = length(q) - uVisibleRadius;
  vec4 u = (uLensPostInvM * q + uLensPostInvT) * uLensParams.y;
  vec4 pre = swirlLensInverse(u);
  vec4 rawPoint = uLensInvM * pre + uLensInvT;
  float affineFactor = uLensParams.z * uLensParams.w;
  float factor = affineFactor / uLensLipschitz;
  float innerCutoff = cutoff > 0.0 && visBound < cutoff ? cutoff / factor : 0.0;
  float raw = surfaceDESwirlCore(rawPoint, innerCutoff);
  float acceptance = max(factor * raw, visBound);
  if (acceptance < cutoff) return vec2(acceptance);
  float localLipschitz = swirlMarchInverseLipschitz(length(u), uLensRadius, uLensLipschitz);
  return vec2(max((affineFactor / localLipschitz) * raw, visBound), acceptance);
}
float surfaceDE(vec3 p) {
  return surfaceDE(p, 0.0);
}
float surfaceDE(
  vec3 p,
  out int firstChoice,
  out float trap,
  out float rings,
  out float sheets,
  out float sStar
) {
  vec4 q = uInvRotor * vec4(p, uW0);
  float visBound = length(q) - uVisibleRadius;
  vec4 u = (uLensPostInvM * q + uLensPostInvT) * uLensParams.y;
  vec4 pre = swirlLensInverse(u);
  vec4 raw = uLensInvM * pre + uLensInvT;
  float factor = uLensParams.z * uLensParams.w / uLensLipschitz;
  return max(factor * surfaceDESwirlCore(raw, firstChoice, trap, rings, sheets, sStar), visBound);
}
`;
  const rest = source
    .slice(end)
    .replace(
      "  // NO balloonInnerDE here",
      `#undef surfaceDEMarch
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    vec2 fractal = surfaceDEMarchFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float innerCutoff = cutoff > 0.0 ? cutoff / scale : 0.0;
    vec2 inner = surfaceDEMarchFractal(q, innerCutoff);
    vec2 shell = scale * inner;
    float radius = length(p - uBalloonCenter);
    if ((innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * uBalloonRho) {
      shell.x = max(shell.x, inversionDistanceLowerBound(radius, uBalloonR * uBalloonR, inner.x));
    }
    if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
      float blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
      shell.x = shell.y + blend * (shell.x - shell.y);
    }
    return min(shell, vec2(fractal.y));
  }
  // NO balloonInnerDE here`,
    )
    .replace(
      "float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);",
      "float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor) / uLensLipschitz;",
    )
    .replace(
      "float d = surfaceDE(ro + rd * t, eps);",
      "vec2 marchSample = surfaceDEMarch(ro + rd * t, eps);\n      float d = marchSample.y;",
    )
    .replace(
      "t += d * uStepScale;",
      "#if SURFACE_BALLOON\n      t += marchSample.x * uStepScale;\n#else\n      t += d * uStepScale;\n#endif",
    )
    .replace(
      "vec4 patternRaw = uFinalInvM * patternLifted + uFinalInvT;",
      "vec4 patternRaw = uLensInvM * swirlLensInverse((uLensPostInvM * patternLifted + uLensPostInvT) * uLensParams.y) + uLensInvT;",
    );
  return `${source.slice(0, start)}${declarations}${core}${wrapper}${rest}`;
}
