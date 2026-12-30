import { BULB_POWER } from "./bulb-de";

import { bulbPow8Text } from "./surface-de-gpu-helpers";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildBulb({ settings }: KernelContext): KernelCore {
  const {
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
    trapDecl,
    trapStep,
    trapFinal,
  } = settings;

  // Bulb hit-info (the GLSL SURFACE_BULB shading overload, term for
  // term): the same forward triplex-power orbit with the escape
  // family's shading extras — trap is the CONTINUOUS escape count in the
  // POWER-map form (see the value body's derivation), rings/sheets the
  // orbit's closest radial / y-plane approaches, normalized by the ORBIT's
  // own ball (the bailout) rather than the query-space marching radius the
  // escape arm could use for both. firstChoice is always 0 (one map).
  // Colors-only convention (every hit-info body's): the estimate's dr
  // accumulator is the one value-side term trimmed here.
  const bulbHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let bail = params.bulbParams.y;
  let c = vec3f(
    dot(params.bulbM0, p) + params.bulbT0,
    dot(params.bulbM1, p) + params.bulbT1,
    dot(params.bulbM2, p) + params.bulbT2,
  );
  // The CHAIN TWIST's per-step affine, the value body's branch term for
  // term — the hit-info colors what the value body's geometry drew.
  var stepM0 = params.bulbM0;
  var stepM1 = params.bulbM1;
  var stepM2 = params.bulbM2;
  var stepC = c;
  if (params.bulbParams.z != 0.0) {
    stepM0 = params.finalM0;
    stepM1 = params.finalM1;
    stepM2 = params.finalM2;
    stepC = vec3f(
      dot(params.finalM0, p) + params.finalT0,
      dot(params.finalM1, p) + params.finalT1,
      dot(params.finalM2, p) + params.finalT2,
    );
  }
  var y = c;
  var r2 = dot(y, y);
  var r = sqrt(r2);
  var escapedAt = params.maxDepth;${trapDecl}
  for (var i = 0u; i < params.maxDepth; i++) {
    if (r > bail) {
      escapedAt = i;
      break;
    }
    let v = bulbPow8(y, r2);
    y = vec3f(dot(stepM0, v), dot(stepM1, v), dot(stepM2, v)) + stepC;
    r2 = dot(y, y);
    r = sqrt(r2);
    info.rings = min(info.rings, r / bail);
    info.sheets = min(info.sheets, abs(y.y) / bail);${trapStep("y", "i")}
  }
  // The continuous escape count for a POWER map, the GLSL
  // arm's escFrac term for term: r grows as r^n, not by a constant
  // factor, so the fold arm's log(r/R)/log(growth) is the wrong
  // interpolant here and the classic log(log r / log R)/log n is the
  // right one. Guarded on having escaped at all and on a bailout above 1
  // (BULB_BAILOUT_FLOOR is 4, so log(bail) is comfortably positive).
  var escFrac = 0.0;
  if (escapedAt < params.maxDepth && bail > 1.0) {
    escFrac = clamp(log(log(r) / log(bail)) / log(${BULB_POWER}.0), 0.0, 1.0);
  }
  info.trap = clamp((f32(escapedAt) - escFrac) / f32(params.maxDepth), 0.0, 1.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);${trapFinal}
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The BULB core: bulb-de.ts's estimateBulbDistance — the
  // forward triplex-power orbit with the Boettcher log estimate,
  // DE = 0.5 * |y| * ln|y| / dr — in the SURFACE_BULB GLSL arm's f32
  // formulation (surface-material-glsl-bulb.ts, the variant this core replaces on
  // the compute route). Structurally the escape core: no descent, no
  // frontier, no prunes, so cutoff is accepted for signature parity and
  // ignored (every return IS the cutoff-0 result, trivially the cutoff
  // contract) and li never indexes anything. Plain params.maxDepth — the
  // orbit's iteration budget; no footprint cap, like the GLSL arm.
  const bulbDescentText = /* wgsl */ `${bulbPow8Text}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let sigma = params.bulbParams.x;
  let bail = params.bulbParams.y;
  // y_0 = M p + t — the point the power is applied to, and the
  // Mandelbrot form's per-iteration offset in y space. Under a twist this
  // stays the SEED; the per-step affine below swaps to the twist's own
  // pair.
  let c = vec3f(
    dot(params.bulbM0, pIn) + params.bulbT0,
    dot(params.bulbM1, pIn) + params.bulbT1,
    dot(params.bulbM2, pIn) + params.bulbT2,
  );
  // The CHAIN TWIST's per-step affine: (M, y_0) untwisted;
  // (m' = M·R, m'·p + c0) twisted — the final-transform lanes repurposed
  // (bulb-de.ts's CHAIN TWIST wire paragraph; the gate refuses a final
  // transform, so the lanes are dead for this core, and the flag lane is
  // one the packer leaves zero when absent). Absent, both selects read
  // the shipped values and the loop is byte-identical.
  var stepM0 = params.bulbM0;
  var stepM1 = params.bulbM1;
  var stepM2 = params.bulbM2;
  var stepC = c;
  if (params.bulbParams.z != 0.0) {
    stepM0 = params.finalM0;
    stepM1 = params.finalM1;
    stepM2 = params.finalM2;
    stepC = vec3f(
      dot(params.finalM0, pIn) + params.finalT0,
      dot(params.finalM1, pIn) + params.finalT1,
      dot(params.finalM2, pIn) + params.finalT2,
    );
  }
  var y = c;
  // dr bounds |d y_n / d p|, so it starts at |M| rather than 1.
  var dr = sigma;
  var r2 = dot(y, y);
  var r = sqrt(r2);
  for (var i = 0u; i < params.maxDepth; i++) {
    if (r > bail) {
      break;
    }
    // 8*r^7 is the triplex power's radial/polar stretch, then M's
    // operator norm, then the offset's own derivative — which also
    // FLOORS dr at sigma, load-bearing wherever |y| < 1 (bulb-de.ts).
    dr = ${BULB_POWER}.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
    let v = bulbPow8(y, r2);
    y = vec3f(dot(stepM0, v), dot(stepM1, v), dot(stepM2, v)) + stepC;
    r2 = dot(y, y);
    r = sqrt(r2);
  }
  // ln|y| goes NEGATIVE below |y| = 1, which a converging orbit reaches,
  // and a negative estimate marches the tracer BACKWARDS. Returning 0
  // there is the inside signal and is safe in the direction a sphere
  // tracer needs (bulb-de.ts's closing comment).
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;
}`;
  return {
    rawCoreHitInfoText: bulbHitInfoText,
    rawDescentBlock: `// estimateBulbDistance (bulb-de.ts) — the forward triplex-power
// orbit's Mandelbulb estimator, the SURFACE_BULB GLSL arm's twin.
${bulbDescentText}`,
  };
}
