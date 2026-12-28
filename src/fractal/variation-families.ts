import type { VariationType, Variation } from "./types";

/**
 * Which family a variation type belongs to, and which entries of a list are
 * active: the guards and named lists the composers and the analyzers' refusals
 * share. `variations.ts` re-exports this module.
 */

/**
 * The parametric julia family and curl, as a type guard — the variations
 * that read the parameters resolved by
 * {@link resolveJuliaParams}/{@link resolveCurlParams}. Everything else
 * ignores the six fields entirely. This is the guard the fold family's
 * {@link isFoldVariationType} role is to the folds: the packers, the UI
 * rows and the analyzers gate on it, so a parametric variation's params can
 * never be silently ignored at a site that still thinks in
 * type -> weight maps.
 */
export type ParametricVariationType = "julian" | "juliascope" | "curl";

export function isParametricVariationType(
  type: VariationType,
): type is ParametricVariationType {
  return type === "julian" || type === "juliascope" || type === "curl";
}

/**
 * The ACTIVE parametric entries' types, in list order — the eligibility
 * gates' named-refusal helper. Each Surface/escape/bulb analyzer keeps its
 * own private whitelist of estimable warps, so a parametric one is refused
 * by default; this helper lets each refusal NAME what it refuses
 * (`surface-eligibility-forward.ts`'s qsquare-hint precedent) instead of the
 * generic "uses variations" that leaves the reader guessing which warp.
 * "Active" is `composeVariations`' filter (finite, nonzero weight), the
 * same criterion the analyzers already apply.
 */
export function activeParametricVariationTypes(
  variations: Variation[] | undefined,
): ParametricVariationType[] {
  const out: ParametricVariationType[] = [];
  for (const v of variations ?? []) {
    if (
      isParametricVariationType(v.type) &&
      Number.isFinite(v.weight) &&
      v.weight !== 0 &&
      !out.includes(v.type)
    ) {
      out.push(v.type);
    }
  }
  return out;
}

/** The whole measured exact-flam3 vocabulary: the parametric family, the
 * bipolar/diamond/ex/pdj/rings batch and batches 1 to 7. Surface-family refusals
 * use this broader set rather than the parameter-only guard so every one of
 * them is named. */
export type ExactFlam3VariationType =
  | ParametricVariationType
  | "bipolar"
  | "diamond"
  | "ex"
  | "pdj"
  | "rings"
  | "fisheye"
  | "waves"
  | "gaussian_blur"
  | "rectangles"
  | "blur"
  | "cylinder"
  | "hyperbolic"
  | "rings2"
  | "eyefish"
  | "radial_blur"
  | "perspective"
  | "exponential"
  | "noise"
  | "super_shape"
  | "fan"
  | "power"
  | "bent"
  | "cross"
  | "cosine"
  | "popcorn"
  | "parabola"
  | "waves2"
  | "disc2"
  | "secant2"
  | "arch"
  | "flower"
  | "blob"
  | "pre_blur"
  | "ngon"
  | "fan2"
  | "pie"
  | "rays"
  | "tangent"
  | "blade"
  | "conic"
  | "split"
  | "twintrian"
  | "bent2"
  | "wedge_sph"
  | "exp"
  | "log"
  | "sin"
  | "cos"
  | "tan"
  | "sec"
  | "csc"
  | "cot"
  | "sinh"
  | "cosh"
  | "tanh"
  | "sech"
  | "csch"
  | "coth"
  | "square"
  | "boarders"
  | "butterfly"
  | "edisc"
  | "elliptic"
  | "foci"
  | "loonie"
  | "polar2"
  | "scry"
  | "cell"
  | "escher"
  | "modulus"
  | "splits"
  | "stripes"
  | "whorl"
  | "flux"
  | "cpow"
  | "curve"
  | "lazysusan"
  | "oscilloscope"
  | "popcorn2"
  | "separation"
  | "wedge"
  | "wedge_julia"
  | "auger"
  | "mobius";

export function isExactFlam3VariationType(
  type: VariationType,
): type is ExactFlam3VariationType {
  return (
    isParametricVariationType(type) ||
    type === "bipolar" ||
    type === "diamond" ||
    type === "ex" ||
    type === "pdj" ||
    type === "rings" ||
    type === "fisheye" ||
    type === "waves" ||
    type === "gaussian_blur" ||
    type === "rectangles" ||
    type === "blur" ||
    type === "cylinder" ||
    type === "hyperbolic" ||
    type === "rings2" ||
    type === "eyefish" ||
    type === "radial_blur" ||
    type === "perspective" ||
    type === "exponential" ||
    type === "noise" ||
    type === "super_shape" ||
    type === "fan" ||
    type === "power" ||
    type === "bent" ||
    type === "cross" ||
    type === "cosine" ||
    type === "popcorn" ||
    type === "parabola" ||
    type === "waves2" ||
    type === "disc2" ||
    type === "secant2" ||
    type === "arch" ||
    type === "flower" ||
    type === "blob" ||
    type === "pre_blur" ||
    type === "ngon" ||
    type === "fan2" ||
    type === "pie" ||
    type === "rays" ||
    type === "tangent" ||
    type === "blade" ||
    type === "conic" ||
    type === "split" ||
    type === "twintrian" ||
    type === "bent2" ||
    type === "wedge_sph" ||
    isComplexFunctionVariationType(type) ||
    type === "square" ||
    type === "boarders" ||
    type === "butterfly" ||
    type === "edisc" ||
    type === "elliptic" ||
    type === "foci" ||
    type === "loonie" ||
    type === "polar2" ||
    type === "scry" ||
    type === "cell" ||
    type === "escher" ||
    type === "modulus" ||
    type === "splits" ||
    type === "stripes" ||
    type === "whorl" ||
    type === "flux" ||
    type === "cpow" ||
    type === "curve" ||
    type === "lazysusan" ||
    type === "oscilloscope" ||
    type === "popcorn2" ||
    type === "separation" ||
    type === "wedge" ||
    type === "wedge_julia" ||
    type === "auger" ||
    type === "mobius"
  );
}

/** flam3 batch 7, the complex-function family (var82..var95), in flam3's
 * own order. Parameterless and draw-free; listed once here so the analyzer
 * refusals and tests name the same fourteen. */
export const COMPLEX_FUNCTION_VARIATION_TYPES = [
  "exp",
  "log",
  "sin",
  "cos",
  "tan",
  "sec",
  "csc",
  "cot",
  "sinh",
  "cosh",
  "tanh",
  "sech",
  "csch",
  "coth",
] as const satisfies readonly VariationType[];

export type ComplexFunctionVariationType =
  (typeof COMPLEX_FUNCTION_VARIATION_TYPES)[number];

export function isComplexFunctionVariationType(
  type: VariationType,
): type is ComplexFunctionVariationType {
  return (
    COMPLEX_FUNCTION_VARIATION_TYPES as readonly VariationType[]
  ).includes(type);
}

/** Active exact-flam3 batch entries in document order, deduplicated. */
export function activeExactFlam3VariationTypes(
  variations: Variation[] | undefined,
): ExactFlam3VariationType[] {
  const out: ExactFlam3VariationType[] = [];
  for (const v of variations ?? []) {
    if (
      isExactFlam3VariationType(v.type) &&
      Number.isFinite(v.weight) &&
      v.weight !== 0 &&
      !out.includes(v.type)
    ) {
      out.push(v.type);
    }
  }
  return out;
}

/**
 * Whether one list entry takes part in a blend: a finite, nonzero weight.
 * The ONE filter {@link composeVariations} and `variations4.ts`'s
 * `composeVariations4` apply. A list with no such entry composes to `null`
 * and its map stays AFFINE, which renders as an implicit `[linear 1]`, not
 * as "no output". `morph.ts`'s variation lerp relies on that reading when it
 * fades a one-sided list in or out.
 */
export function isActiveVariation(v: Variation): boolean {
  return Number.isFinite(v.weight) && v.weight !== 0;
}
