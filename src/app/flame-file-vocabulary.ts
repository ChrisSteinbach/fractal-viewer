/**
 * The `.flame` codec's variation and xform attribute vocabulary, both ways:
 * which attribute names a variation, which carry its parameters, which the
 * importer knows without warning, and what the exporter writes for a map.
 * The asymmetries are deliberate: import accepts more spellings than export
 * writes, and `docs/flame-interop.md` records what does not cross.
 */
import { VARIATION_TYPES } from "../fractal/types";
import type { Transform, Variation, VariationType } from "../fractal/types";
import {
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_PDJ_PARAMS,
  CLASSIC_PERSPECTIVE_ANGLE,
  CLASSIC_PERSPECTIVE_DIST,
  CLASSIC_RADIAL_BLUR_ANGLE,
  CLASSIC_RECTANGLES_PARAMS,
  CLASSIC_RINGS2_VAL,
  CLASSIC_SUPER_SHAPE_PARAMS,
  CLASSIC_DISC2_ROT,
  CLASSIC_DISC2_TWIST,
  CLASSIC_PARABOLA_PARAMS,
  CLASSIC_WAVES2_PARAMS,
  CLASSIC_FLOWER_PARAMS,
  CLASSIC_BLOB_PARAMS,
  CLASSIC_NGON_PARAMS,
  CLASSIC_FAN2_PARAMS,
  CLASSIC_PIE_PARAMS,
  CLASSIC_BENT2_PARAMS,
  CLASSIC_CONIC_PARAMS,
  CLASSIC_SPLIT_PARAMS,
  CLASSIC_WEDGE_SPH_PARAMS,
  CLASSIC_CELL_PARAMS,
  CLASSIC_ESCHER_PARAMS,
  CLASSIC_MODULUS_PARAMS,
  CLASSIC_SPLITS_PARAMS,
  CLASSIC_STRIPES_PARAMS,
  CLASSIC_WHORL_PARAMS,
  CLASSIC_FLUX_PARAMS,
  CLASSIC_CPOW_PARAMS,
  CLASSIC_CURVE_PARAMS,
  CLASSIC_LAZYSUSAN_PARAMS,
  CLASSIC_OSCILLOSCOPE_PARAMS,
  CLASSIC_POPCORN2_PARAMS,
  CLASSIC_SEPARATION_PARAMS,
  CLASSIC_WEDGE_PARAMS,
  CLASSIC_WEDGE_JULIA_PARAMS,
  CLASSIC_AUGER_PARAMS,
  CLASSIC_MOBIUS_PARAMS,
  isClassicCurlParams,
  isClassicJuliaParams,
  resolveCurlParams,
  resolveBipolarShift,
  resolveJuliaParams,
  resolvePdjParams,
  resolvePerspectiveParams,
  resolveRadialBlurParams,
  resolveRectanglesParams,
  resolveRings2Val,
  resolveSuperShapeParams,
  resolveDisc2Params,
  resolveParabolaParams,
  resolveWaves2Params,
  resolveFlowerParams,
  resolveBlobParams,
  resolveNgonParams,
  resolveFan2Params,
  resolvePieParams,
  resolveBent2Params,
  resolveConicParams,
  resolveSplitParams,
  resolveWedgeSphParams,
  resolveCellParams,
  resolveEscherParams,
  resolveModulusParams,
  resolveSplitsParams,
  resolveStripesParams,
  resolveWhorlParams,
  resolveFluxParams,
  resolveCpowParams,
  resolveCurveParams,
  resolveLazysusanParams,
  resolveOscilloscopeParams,
  resolvePopcorn2Params,
  resolveSeparationParams,
  resolveWedgeParams,
  resolveWedgeJuliaParams,
  resolveAugerParams,
  resolveMobiusParams,
} from "../fractal/variation-params";
import {
  isParametricVariationType,
  isActiveVariation,
} from "../fractal/variation-families";
import type { ParametricVariationType } from "../fractal/variation-families";
import { attrNumber, fmt } from "./flame-file-xml";

/** Our variation names — flam3's attribute names for the classic and exact
 * measured families, plus our own fold family (see
 * docs/flame-interop.md). */
export const VARIATION_NAMES = new Set<string>(VARIATION_TYPES);

/**
 * The parameter-bearing flam3 families, as the wire attribute each value rides
 * beside its variation's own weight attribute —
 * `julian="0.5" julian_power="3" julian_dist="1"` is ONE variation whose weight
 * attribute names the type and whose params are separate attributes. Only the
 * weight attribute is matched by {@link VARIATION_NAMES}; the params are read
 * here by explicit name at the weight's match site, so attribute ORDER never
 * matters (a `julian_power` listed before its `julian` still lands on the
 * entry).
 */
type ParametricParamKey =
  | "julianPower"
  | "julianDist"
  | "juliascopePower"
  | "juliascopeDist"
  | "curlC1"
  | "curlC2"
  | "bipolarShift"
  | "pdjA"
  | "pdjB"
  | "pdjC"
  | "pdjD"
  | "rectanglesX"
  | "rectanglesY"
  | "rings2Val"
  | "radialBlurAngle"
  | "perspectiveAngle"
  | "perspectiveDist"
  | "superShapeRnd"
  | "superShapeM"
  | "superShapeN1"
  | "superShapeN2"
  | "superShapeN3"
  | "superShapeHoles"
  | "parabolaHeight"
  | "parabolaWidth"
  | "waves2ScaleX"
  | "waves2ScaleY"
  | "waves2FreqX"
  | "waves2FreqY"
  | "disc2Rot"
  | "disc2Twist"
  | "flowerPetals"
  | "flowerHoles"
  | "blobLow"
  | "blobHigh"
  | "blobWaves"
  | "ngonSides"
  | "ngonPower"
  | "ngonCorners"
  | "ngonCircle"
  | "fan2X"
  | "fan2Y"
  | "pieSlices"
  | "pieRotation"
  | "pieThickness"
  | "conicEccentricity"
  | "conicHoles"
  | "splitXSize"
  | "splitYSize"
  | "bent2X"
  | "bent2Y"
  | "wedgeSphAngle"
  | "wedgeSphHole"
  | "wedgeSphCount"
  | "wedgeSphSwirl"
  | "cellSize"
  | "escherBeta"
  | "modulusX"
  | "modulusY"
  | "splitsX"
  | "splitsY"
  | "stripesSpace"
  | "stripesWarp"
  | "whorlInside"
  | "whorlOutside"
  | "fluxSpread"
  | "cpowR"
  | "cpowI"
  | "cpowPower"
  | "curveXAmp"
  | "curveYAmp"
  | "curveXLength"
  | "curveYLength"
  | "lazysusanSpace"
  | "lazysusanTwist"
  | "lazysusanSpin"
  | "lazysusanX"
  | "lazysusanY"
  | "oscilloscopeSeparation"
  | "oscilloscopeFrequency"
  | "oscilloscopeAmplitude"
  | "oscilloscopeDamping"
  | "popcorn2X"
  | "popcorn2Y"
  | "popcorn2C"
  | "separationX"
  | "separationXInside"
  | "separationY"
  | "separationYInside"
  | "wedgeAngle"
  | "wedgeHole"
  | "wedgeCount"
  | "wedgeSwirl"
  | "wedgeJuliaPower"
  | "wedgeJuliaDist"
  | "wedgeJuliaCount"
  | "wedgeJuliaAngle"
  | "augerFreq"
  | "augerWeight"
  | "augerSym"
  | "augerScale"
  | "mobiusReA"
  | "mobiusImA"
  | "mobiusReB"
  | "mobiusImB"
  | "mobiusReC"
  | "mobiusImC"
  | "mobiusReD"
  | "mobiusImD";

type FlameParametricVariationType =
  | ParametricVariationType
  | "bipolar"
  | "pdj"
  | "rectangles"
  | "rings2"
  | "radial_blur"
  | "perspective"
  | "super_shape"
  | "parabola"
  | "waves2"
  | "disc2"
  | "flower"
  | "blob"
  | "ngon"
  | "fan2"
  | "pie"
  | "conic"
  | "split"
  | "bent2"
  | "wedge_sph"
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

const PARAMETRIC_PARAM_ATTRS: Record<
  FlameParametricVariationType,
  readonly (readonly [string, ParametricParamKey])[]
> = {
  julian: [
    ["julian_power", "julianPower"],
    ["julian_dist", "julianDist"],
  ],
  juliascope: [
    ["juliascope_power", "juliascopePower"],
    ["juliascope_dist", "juliascopeDist"],
  ],
  curl: [
    ["curl_c1", "curlC1"],
    ["curl_c2", "curlC2"],
  ],
  bipolar: [["bipolar_shift", "bipolarShift"]],
  pdj: [
    ["pdj_a", "pdjA"],
    ["pdj_b", "pdjB"],
    ["pdj_c", "pdjC"],
    ["pdj_d", "pdjD"],
  ],
  rectangles: [
    ["rectangles_x", "rectanglesX"],
    ["rectangles_y", "rectanglesY"],
  ],
  rings2: [["rings2_val", "rings2Val"]],
  radial_blur: [["radial_blur_angle", "radialBlurAngle"]],
  perspective: [
    ["perspective_angle", "perspectiveAngle"],
    ["perspective_dist", "perspectiveDist"],
  ],
  super_shape: [
    ["super_shape_rnd", "superShapeRnd"],
    ["super_shape_m", "superShapeM"],
    ["super_shape_n1", "superShapeN1"],
    ["super_shape_n2", "superShapeN2"],
    ["super_shape_n3", "superShapeN3"],
    ["super_shape_holes", "superShapeHoles"],
  ],
  parabola: [
    ["parabola_height", "parabolaHeight"],
    ["parabola_width", "parabolaWidth"],
  ],
  waves2: [
    ["waves2_scalex", "waves2ScaleX"],
    ["waves2_scaley", "waves2ScaleY"],
    ["waves2_freqx", "waves2FreqX"],
    ["waves2_freqy", "waves2FreqY"],
  ],
  disc2: [
    ["disc2_rot", "disc2Rot"],
    ["disc2_twist", "disc2Twist"],
  ],
  flower: [
    ["flower_petals", "flowerPetals"],
    ["flower_holes", "flowerHoles"],
  ],
  blob: [
    ["blob_low", "blobLow"],
    ["blob_high", "blobHigh"],
    ["blob_waves", "blobWaves"],
  ],
  ngon: [
    ["ngon_sides", "ngonSides"],
    ["ngon_power", "ngonPower"],
    ["ngon_corners", "ngonCorners"],
    ["ngon_circle", "ngonCircle"],
  ],
  fan2: [
    ["fan2_x", "fan2X"],
    ["fan2_y", "fan2Y"],
  ],
  pie: [
    ["pie_slices", "pieSlices"],
    ["pie_rotation", "pieRotation"],
    ["pie_thickness", "pieThickness"],
  ],
  conic: [
    ["conic_eccentricity", "conicEccentricity"],
    ["conic_holes", "conicHoles"],
  ],
  split: [
    ["split_xsize", "splitXSize"],
    ["split_ysize", "splitYSize"],
  ],
  bent2: [
    ["bent2_x", "bent2X"],
    ["bent2_y", "bent2Y"],
  ],
  wedge_sph: [
    ["wedge_sph_angle", "wedgeSphAngle"],
    ["wedge_sph_hole", "wedgeSphHole"],
    ["wedge_sph_count", "wedgeSphCount"],
    ["wedge_sph_swirl", "wedgeSphSwirl"],
  ],
  cell: [["cell_size", "cellSize"]],
  escher: [["escher_beta", "escherBeta"]],
  modulus: [
    ["modulus_x", "modulusX"],
    ["modulus_y", "modulusY"],
  ],
  splits: [
    ["splits_x", "splitsX"],
    ["splits_y", "splitsY"],
  ],
  stripes: [
    ["stripes_space", "stripesSpace"],
    ["stripes_warp", "stripesWarp"],
  ],
  whorl: [
    ["whorl_inside", "whorlInside"],
    ["whorl_outside", "whorlOutside"],
  ],
  flux: [["flux_spread", "fluxSpread"]],
  cpow: [
    ["cpow_r", "cpowR"],
    ["cpow_i", "cpowI"],
    ["cpow_power", "cpowPower"],
  ],
  curve: [
    ["curve_xamp", "curveXAmp"],
    ["curve_yamp", "curveYAmp"],
    ["curve_xlength", "curveXLength"],
    ["curve_ylength", "curveYLength"],
  ],
  lazysusan: [
    ["lazysusan_space", "lazysusanSpace"],
    ["lazysusan_twist", "lazysusanTwist"],
    ["lazysusan_spin", "lazysusanSpin"],
    ["lazysusan_x", "lazysusanX"],
    ["lazysusan_y", "lazysusanY"],
  ],
  oscilloscope: [
    ["oscope_separation", "oscilloscopeSeparation"],
    ["oscilloscope_separation", "oscilloscopeSeparation"],
    ["oscope_frequency", "oscilloscopeFrequency"],
    ["oscilloscope_frequency", "oscilloscopeFrequency"],
    ["oscope_amplitude", "oscilloscopeAmplitude"],
    ["oscilloscope_amplitude", "oscilloscopeAmplitude"],
    ["oscope_damping", "oscilloscopeDamping"],
    ["oscilloscope_damping", "oscilloscopeDamping"],
  ],
  popcorn2: [
    ["popcorn2_x", "popcorn2X"],
    ["popcorn2_y", "popcorn2Y"],
    ["popcorn2_c", "popcorn2C"],
  ],
  separation: [
    ["separation_x", "separationX"],
    ["separation_xinside", "separationXInside"],
    ["separation_y", "separationY"],
    ["separation_yinside", "separationYInside"],
  ],
  wedge: [
    ["wedge_angle", "wedgeAngle"],
    ["wedge_hole", "wedgeHole"],
    ["wedge_count", "wedgeCount"],
    ["wedge_swirl", "wedgeSwirl"],
  ],
  wedge_julia: [
    ["wedge_julia_power", "wedgeJuliaPower"],
    ["wedge_julia_dist", "wedgeJuliaDist"],
    ["wedge_julia_count", "wedgeJuliaCount"],
    ["wedge_julia_angle", "wedgeJuliaAngle"],
  ],
  auger: [
    ["auger_freq", "augerFreq"],
    ["auger_weight", "augerWeight"],
    ["auger_sym", "augerSym"],
    ["auger_scale", "augerScale"],
  ],
  mobius: [
    ["Re_A", "mobiusReA"],
    ["mobius_re_a", "mobiusReA"],
    ["Im_A", "mobiusImA"],
    ["mobius_im_a", "mobiusImA"],
    ["Re_B", "mobiusReB"],
    ["mobius_re_b", "mobiusReB"],
    ["Im_B", "mobiusImB"],
    ["mobius_im_b", "mobiusImB"],
    ["Re_C", "mobiusReC"],
    ["mobius_re_c", "mobiusReC"],
    ["Im_C", "mobiusImC"],
    ["mobius_im_c", "mobiusImC"],
    ["Re_D", "mobiusReD"],
    ["mobius_re_d", "mobiusReD"],
    ["Im_D", "mobiusImD"],
    ["mobius_im_d", "mobiusImD"],
  ],
};

/** Attach a parametric variation's authored parameters, read off the same
 * xform element beside its weight. Only present, finite attributes attach
 * ({@link attrNumber}'s parse); absent ones leave the field absent, which
 * resolves to the classic value exactly as if the attribute had never been
 * written — the resolver's own domain, not a clamp invented here. */
export function attachVariationParams(el: Element, v: Variation): void {
  if (!(v.type in PARAMETRIC_PARAM_ATTRS)) return;
  const type = v.type as FlameParametricVariationType;
  for (const [attr, field] of PARAMETRIC_PARAM_ATTRS[type]) {
    const n = attrNumber(el, attr);
    if (n === undefined) continue;
    (v as Record<ParametricParamKey, number | undefined>)[field] = n;
  }
}

/**
 * Standard xform attributes that are NOT variation weights and need no
 * warning when skipped: either handled elsewhere by the importer (`weight`,
 * `coefs`, `post`, `opacity`, `chaos`, and the per-xform
 * color trio `color` / `color_speed` / `symmetry`), genuinely inert for us
 * (animation flags, editor labels, `var_color`'s per-variation color
 * weighting), or the parameterized flam3 variations' per-variation
 * parameters — the julian/juliascope/curl fields plus `bipolar_shift`,
 * `pdj_a`/`pdj_b`/`pdj_c`/`pdj_d`, `rectangles_x`/`rectangles_y`,
 * `rings2_val`, `radial_blur_angle`, `perspective_angle`/
 * `perspective_dist`, the six `super_shape_*`, `parabola_height`/`_width`,
 * the four `waves2_*`, `disc2_rot`/`_twist` and batch 4's `flower_*`,
 * `blob_*`, `ngon_*`, `fan2_*` and `pie_*`, and batch 6's `conic_*`,
 * `split_*`, `bent2_*` and `wedge_sph_*`, and batch 9's `cell_size`,
 * `escher_beta`, `modulus_*`, `splits_*`, `stripes_*`, `whorl_*` and
 * `flux_spread`, and batch 10's `cpow_*`, `curve_*`, `lazysusan_*`,
 * `oscilloscope_*` (and flam3's own `oscope_*` spelling), `popcorn2_*`,
 * `separation_*`, `wedge_*`, `wedge_julia_*`, `auger_*` and `mobius_*`
 * (and Apophysis' `Re_A` … `Im_D`) — which the variation branch reads
 * by name beside their own variation's weight, and which must be KNOWN even
 * out of order (or without their variation) so a corpus genome carrying
 * only these variations imports with NO aggregated-unsupported warning.
 * Anything outside this set and {@link VARIATION_NAMES} is reported as an
 * unsupported feature.
 */
export const KNOWN_XFORM_ATTRS: ReadonlySet<string> = new Set([
  "weight",
  "color",
  "symmetry",
  "color_speed",
  "coefs",
  "post",
  "opacity",
  "animate",
  "name",
  "plotmode",
  "chaos",
  "var_color",
  "motion_frequency",
  "motion_offset",
  // The parameterized flam3 variations' wire attributes — the
  // import branch reads them by name beside the matching weight attribute.
  "julian_power",
  "julian_dist",
  "juliascope_power",
  "juliascope_dist",
  "curl_c1",
  "curl_c2",
  "bipolar_shift",
  "pdj_a",
  "pdj_b",
  "pdj_c",
  "pdj_d",
  "rectangles_x",
  "rectangles_y",
  "rings2_val",
  "radial_blur_angle",
  "perspective_angle",
  "perspective_dist",
  "super_shape_rnd",
  "super_shape_m",
  "super_shape_n1",
  "super_shape_n2",
  "super_shape_n3",
  "super_shape_holes",
  "parabola_height",
  "parabola_width",
  "waves2_scalex",
  "waves2_scaley",
  "waves2_freqx",
  "waves2_freqy",
  "disc2_rot",
  "disc2_twist",
  "flower_petals",
  "flower_holes",
  "blob_low",
  "blob_high",
  "blob_waves",
  "ngon_sides",
  "ngon_power",
  "ngon_corners",
  "ngon_circle",
  "fan2_x",
  "fan2_y",
  "pie_slices",
  "pie_rotation",
  "pie_thickness",
  "conic_eccentricity",
  "conic_holes",
  "split_xsize",
  "split_ysize",
  "bent2_x",
  "bent2_y",
  "wedge_sph_angle",
  "wedge_sph_hole",
  "wedge_sph_count",
  "wedge_sph_swirl",
  "cell_size",
  "escher_beta",
  "modulus_x",
  "modulus_y",
  "splits_x",
  "splits_y",
  "stripes_space",
  "stripes_warp",
  "whorl_inside",
  "whorl_outside",
  "flux_spread",
  "cpow_r",
  "cpow_i",
  "cpow_power",
  "curve_xamp",
  "curve_yamp",
  "curve_xlength",
  "curve_ylength",
  "lazysusan_space",
  "lazysusan_twist",
  "lazysusan_spin",
  "lazysusan_x",
  "lazysusan_y",
  "oscope_separation",
  "oscilloscope_separation",
  "oscope_frequency",
  "oscilloscope_frequency",
  "oscope_amplitude",
  "oscilloscope_amplitude",
  "oscope_damping",
  "oscilloscope_damping",
  "popcorn2_x",
  "popcorn2_y",
  "popcorn2_c",
  "separation_x",
  "separation_xinside",
  "separation_y",
  "separation_yinside",
  "wedge_angle",
  "wedge_hole",
  "wedge_count",
  "wedge_swirl",
  "wedge_julia_power",
  "wedge_julia_dist",
  "wedge_julia_count",
  "wedge_julia_angle",
  "auger_freq",
  "auger_weight",
  "auger_sym",
  "auger_scale",
  "Re_A",
  "mobius_re_a",
  "Im_A",
  "mobius_im_a",
  "Re_B",
  "mobius_re_b",
  "Im_B",
  "mobius_im_b",
  "Re_C",
  "mobius_re_c",
  "Im_C",
  "mobius_im_c",
  "Re_D",
  "mobius_re_d",
  "Im_D",
  "mobius_im_d",
]);

/** Merge a transform's variation list by type (XML attributes must be
 * unique), dropping zero/non-finite weights like `composeVariations` does.
 * An empty result means the map is purely affine. */
export function mergedVariations(t: Transform): Map<VariationType, number> {
  const merged = new Map<VariationType, number>();
  for (const v of t.variations ?? []) {
    if (!isActiveVariation(v)) continue;
    merged.set(v.type, (merged.get(v.type) ?? 0) + v.weight);
  }
  for (const [type, weight] of merged) if (weight === 0) merged.delete(type);
  return merged;
}

/** Variation attributes for an xform: the merged list — with parameterized
 * flam3 variations' RESOLVED parameters written beside their weight
 * whenever they are anything but the classic defaults — or `linear="1"` for
 * a purely affine map (flam3 xforms need at least one variation term).
 *
 * Params read RESOLVED (`resolveJuliaParams`/`resolveCurlParams`), the
 * fold-radii export's own discipline: an out-of-domain authored value
 * exports in the form the render actually uses, so the file states what we
 * draw and re-importing resolves it back to the same shape — lossless,
 * which is why (unlike the fold radii) the parametric family needs NO
 * export-loss warning. The bare weight for a classic-parameterized entry:
 * flam3's own convention is that a file without the param attributes means
 * the defaults, so writing `julian_power="1"` would be noise.
 */
export function variationAttrs(t: Transform): string {
  const merged = mergedVariations(t);
  if (merged.size === 0) return ` linear="1"`;
  let out = "";
  for (const [type, weight] of merged) {
    out += ` ${type}="${fmt(weight)}"`;
    if (!(type in PARAMETRIC_PARAM_ATTRS)) continue;
    const entry = (t.variations ?? []).find((v) => v.type === type);
    if (!entry) continue;
    if (type === "bipolar") {
      const shift = resolveBipolarShift(entry);
      if (shift !== CLASSIC_BIPOLAR_SHIFT)
        out += ` bipolar_shift="${fmt(shift)}"`;
      continue;
    }
    if (type === "pdj") {
      const p = resolvePdjParams(entry);
      if (p.a !== CLASSIC_PDJ_PARAMS.a) out += ` pdj_a="${fmt(p.a)}"`;
      if (p.b !== CLASSIC_PDJ_PARAMS.b) out += ` pdj_b="${fmt(p.b)}"`;
      if (p.c !== CLASSIC_PDJ_PARAMS.c) out += ` pdj_c="${fmt(p.c)}"`;
      if (p.d !== CLASSIC_PDJ_PARAMS.d) out += ` pdj_d="${fmt(p.d)}"`;
      continue;
    }
    if (type === "rectangles") {
      // flam3's default is 1, not 0 — an absent attribute reads back as the
      // unit cell, so only a non-unit size needs writing.
      const p = resolveRectanglesParams(entry);
      if (p.x !== CLASSIC_RECTANGLES_PARAMS.x)
        out += ` rectangles_x="${fmt(p.x)}"`;
      if (p.y !== CLASSIC_RECTANGLES_PARAMS.y)
        out += ` rectangles_y="${fmt(p.y)}"`;
      continue;
    }
    // flam3 batch 2: every default is 0; the RAW authored values are
    // written (flam3 re-runs its precalcs on load, as the resolvers do).
    if (type === "rings2") {
      const val = resolveRings2Val(entry);
      if (val !== CLASSIC_RINGS2_VAL) out += ` rings2_val="${fmt(val)}"`;
      continue;
    }
    if (type === "radial_blur") {
      const p = resolveRadialBlurParams(entry);
      if (p.angle !== CLASSIC_RADIAL_BLUR_ANGLE)
        out += ` radial_blur_angle="${fmt(p.angle)}"`;
      continue;
    }
    if (type === "perspective") {
      const p = resolvePerspectiveParams(entry);
      if (p.angle !== CLASSIC_PERSPECTIVE_ANGLE)
        out += ` perspective_angle="${fmt(p.angle)}"`;
      if (p.dist !== CLASSIC_PERSPECTIVE_DIST)
        out += ` perspective_dist="${fmt(p.dist)}"`;
      continue;
    }
    // flam3 batch 3: the resolved (rnd-clamped) raw values, never the
    // pm_4/pneg1_n1 precalcs; each default is flam3's own initializer.
    if (type === "super_shape") {
      const p = resolveSuperShapeParams(entry);
      const d = CLASSIC_SUPER_SHAPE_PARAMS;
      if (p.rnd !== d.rnd) out += ` super_shape_rnd="${fmt(p.rnd)}"`;
      if (p.m !== d.m) out += ` super_shape_m="${fmt(p.m)}"`;
      if (p.n1 !== d.n1) out += ` super_shape_n1="${fmt(p.n1)}"`;
      if (p.n2 !== d.n2) out += ` super_shape_n2="${fmt(p.n2)}"`;
      if (p.n3 !== d.n3) out += ` super_shape_n3="${fmt(p.n3)}"`;
      if (p.holes !== d.holes) out += ` super_shape_holes="${fmt(p.holes)}"`;
      continue;
    }
    // flam3 batch 5: every default is 0; raw values, never disc2's precalc.
    if (type === "parabola") {
      const p = resolveParabolaParams(entry);
      const d = CLASSIC_PARABOLA_PARAMS;
      if (p.height !== d.height) out += ` parabola_height="${fmt(p.height)}"`;
      if (p.width !== d.width) out += ` parabola_width="${fmt(p.width)}"`;
      continue;
    }
    if (type === "waves2") {
      const p = resolveWaves2Params(entry);
      const d = CLASSIC_WAVES2_PARAMS;
      if (p.scaleX !== d.scaleX) out += ` waves2_scalex="${fmt(p.scaleX)}"`;
      if (p.scaleY !== d.scaleY) out += ` waves2_scaley="${fmt(p.scaleY)}"`;
      if (p.freqX !== d.freqX) out += ` waves2_freqx="${fmt(p.freqX)}"`;
      if (p.freqY !== d.freqY) out += ` waves2_freqy="${fmt(p.freqY)}"`;
      continue;
    }
    if (type === "disc2") {
      const p = resolveDisc2Params(entry);
      if (p.rot !== CLASSIC_DISC2_ROT) out += ` disc2_rot="${fmt(p.rot)}"`;
      if (p.twist !== CLASSIC_DISC2_TWIST)
        out += ` disc2_twist="${fmt(p.twist)}"`;
      continue;
    }
    // flam3 batch 4: each default is flam3's initializer; raw values.
    if (type === "flower") {
      const p = resolveFlowerParams(entry);
      const d = CLASSIC_FLOWER_PARAMS;
      if (p.petals !== d.petals) out += ` flower_petals="${fmt(p.petals)}"`;
      if (p.holes !== d.holes) out += ` flower_holes="${fmt(p.holes)}"`;
      continue;
    }
    if (type === "blob") {
      const p = resolveBlobParams(entry);
      const d = CLASSIC_BLOB_PARAMS;
      if (p.low !== d.low) out += ` blob_low="${fmt(p.low)}"`;
      if (p.high !== d.high) out += ` blob_high="${fmt(p.high)}"`;
      if (p.waves !== d.waves) out += ` blob_waves="${fmt(p.waves)}"`;
      continue;
    }
    if (type === "ngon") {
      const p = resolveNgonParams(entry);
      const d = CLASSIC_NGON_PARAMS;
      if (p.sides !== d.sides) out += ` ngon_sides="${fmt(p.sides)}"`;
      if (p.power !== d.power) out += ` ngon_power="${fmt(p.power)}"`;
      if (p.corners !== d.corners) out += ` ngon_corners="${fmt(p.corners)}"`;
      if (p.circle !== d.circle) out += ` ngon_circle="${fmt(p.circle)}"`;
      continue;
    }
    if (type === "fan2") {
      const p = resolveFan2Params(entry);
      const d = CLASSIC_FAN2_PARAMS;
      if (p.x !== d.x) out += ` fan2_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` fan2_y="${fmt(p.y)}"`;
      continue;
    }
    if (type === "pie") {
      const p = resolvePieParams(entry);
      const d = CLASSIC_PIE_PARAMS;
      if (p.slices !== d.slices) out += ` pie_slices="${fmt(p.slices)}"`;
      if (p.rotation !== d.rotation)
        out += ` pie_rotation="${fmt(p.rotation)}"`;
      if (p.thickness !== d.thickness)
        out += ` pie_thickness="${fmt(p.thickness)}"`;
      continue;
    }
    // flam3 batch 6: each attribute only where it leaves flam3's default.
    if (type === "conic") {
      const p = resolveConicParams(entry);
      const d = CLASSIC_CONIC_PARAMS;
      if (p.eccentricity !== d.eccentricity)
        out += ` conic_eccentricity="${fmt(p.eccentricity)}"`;
      if (p.holes !== d.holes) out += ` conic_holes="${fmt(p.holes)}"`;
      continue;
    }
    if (type === "split") {
      const p = resolveSplitParams(entry);
      const d = CLASSIC_SPLIT_PARAMS;
      if (p.xSize !== d.xSize) out += ` split_xsize="${fmt(p.xSize)}"`;
      if (p.ySize !== d.ySize) out += ` split_ysize="${fmt(p.ySize)}"`;
      continue;
    }
    if (type === "bent2") {
      const p = resolveBent2Params(entry);
      const d = CLASSIC_BENT2_PARAMS;
      if (p.x !== d.x) out += ` bent2_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` bent2_y="${fmt(p.y)}"`;
      continue;
    }
    if (type === "wedge_sph") {
      const p = resolveWedgeSphParams(entry);
      const d = CLASSIC_WEDGE_SPH_PARAMS;
      if (p.angle !== d.angle) out += ` wedge_sph_angle="${fmt(p.angle)}"`;
      if (p.hole !== d.hole) out += ` wedge_sph_hole="${fmt(p.hole)}"`;
      if (p.count !== d.count) out += ` wedge_sph_count="${fmt(p.count)}"`;
      if (p.swirl !== d.swirl) out += ` wedge_sph_swirl="${fmt(p.swirl)}"`;
      continue;
    }
    if (type === "cell") {
      const p = resolveCellParams(entry);
      const d = CLASSIC_CELL_PARAMS;
      if (p.size !== d.size) out += ` cell_size="${fmt(p.size)}"`;
      continue;
    }
    if (type === "escher") {
      const p = resolveEscherParams(entry);
      const d = CLASSIC_ESCHER_PARAMS;
      if (p.beta !== d.beta) out += ` escher_beta="${fmt(p.beta)}"`;
      continue;
    }
    if (type === "modulus") {
      const p = resolveModulusParams(entry);
      const d = CLASSIC_MODULUS_PARAMS;
      if (p.x !== d.x) out += ` modulus_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` modulus_y="${fmt(p.y)}"`;
      continue;
    }
    if (type === "splits") {
      const p = resolveSplitsParams(entry);
      const d = CLASSIC_SPLITS_PARAMS;
      if (p.x !== d.x) out += ` splits_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` splits_y="${fmt(p.y)}"`;
      continue;
    }
    if (type === "stripes") {
      const p = resolveStripesParams(entry);
      const d = CLASSIC_STRIPES_PARAMS;
      if (p.space !== d.space) out += ` stripes_space="${fmt(p.space)}"`;
      if (p.warp !== d.warp) out += ` stripes_warp="${fmt(p.warp)}"`;
      continue;
    }
    if (type === "whorl") {
      const p = resolveWhorlParams(entry);
      const d = CLASSIC_WHORL_PARAMS;
      if (p.inside !== d.inside) out += ` whorl_inside="${fmt(p.inside)}"`;
      if (p.outside !== d.outside) out += ` whorl_outside="${fmt(p.outside)}"`;
      continue;
    }
    if (type === "flux") {
      const p = resolveFluxParams(entry);
      const d = CLASSIC_FLUX_PARAMS;
      if (p.spread !== d.spread) out += ` flux_spread="${fmt(p.spread)}"`;
      continue;
    }
    if (type === "cpow") {
      const p = resolveCpowParams(entry);
      const d = CLASSIC_CPOW_PARAMS;
      if (p.r !== d.r) out += ` cpow_r="${fmt(p.r)}"`;
      if (p.i !== d.i) out += ` cpow_i="${fmt(p.i)}"`;
      if (p.power !== d.power) out += ` cpow_power="${fmt(p.power)}"`;
      continue;
    }
    if (type === "curve") {
      const p = resolveCurveParams(entry);
      const d = CLASSIC_CURVE_PARAMS;
      if (p.xAmp !== d.xAmp) out += ` curve_xamp="${fmt(p.xAmp)}"`;
      if (p.yAmp !== d.yAmp) out += ` curve_yamp="${fmt(p.yAmp)}"`;
      if (p.xLength !== d.xLength) out += ` curve_xlength="${fmt(p.xLength)}"`;
      if (p.yLength !== d.yLength) out += ` curve_ylength="${fmt(p.yLength)}"`;
      continue;
    }
    if (type === "lazysusan") {
      const p = resolveLazysusanParams(entry);
      const d = CLASSIC_LAZYSUSAN_PARAMS;
      if (p.space !== d.space) out += ` lazysusan_space="${fmt(p.space)}"`;
      if (p.twist !== d.twist) out += ` lazysusan_twist="${fmt(p.twist)}"`;
      if (p.spin !== d.spin) out += ` lazysusan_spin="${fmt(p.spin)}"`;
      if (p.x !== d.x) out += ` lazysusan_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` lazysusan_y="${fmt(p.y)}"`;
      continue;
    }
    if (type === "oscilloscope") {
      const p = resolveOscilloscopeParams(entry);
      const d = CLASSIC_OSCILLOSCOPE_PARAMS;
      if (p.separation !== d.separation)
        out += ` oscilloscope_separation="${fmt(p.separation)}"`;
      if (p.frequency !== d.frequency)
        out += ` oscilloscope_frequency="${fmt(p.frequency)}"`;
      if (p.amplitude !== d.amplitude)
        out += ` oscilloscope_amplitude="${fmt(p.amplitude)}"`;
      if (p.damping !== d.damping)
        out += ` oscilloscope_damping="${fmt(p.damping)}"`;
      continue;
    }
    if (type === "popcorn2") {
      const p = resolvePopcorn2Params(entry);
      const d = CLASSIC_POPCORN2_PARAMS;
      if (p.x !== d.x) out += ` popcorn2_x="${fmt(p.x)}"`;
      if (p.y !== d.y) out += ` popcorn2_y="${fmt(p.y)}"`;
      if (p.c !== d.c) out += ` popcorn2_c="${fmt(p.c)}"`;
      continue;
    }
    if (type === "separation") {
      const p = resolveSeparationParams(entry);
      const d = CLASSIC_SEPARATION_PARAMS;
      if (p.x !== d.x) out += ` separation_x="${fmt(p.x)}"`;
      if (p.xInside !== d.xInside)
        out += ` separation_xinside="${fmt(p.xInside)}"`;
      if (p.y !== d.y) out += ` separation_y="${fmt(p.y)}"`;
      if (p.yInside !== d.yInside)
        out += ` separation_yinside="${fmt(p.yInside)}"`;
      continue;
    }
    if (type === "wedge") {
      const p = resolveWedgeParams(entry);
      const d = CLASSIC_WEDGE_PARAMS;
      if (p.angle !== d.angle) out += ` wedge_angle="${fmt(p.angle)}"`;
      if (p.hole !== d.hole) out += ` wedge_hole="${fmt(p.hole)}"`;
      if (p.count !== d.count) out += ` wedge_count="${fmt(p.count)}"`;
      if (p.swirl !== d.swirl) out += ` wedge_swirl="${fmt(p.swirl)}"`;
      continue;
    }
    if (type === "wedge_julia") {
      const p = resolveWedgeJuliaParams(entry);
      const d = CLASSIC_WEDGE_JULIA_PARAMS;
      if (p.power !== d.power) out += ` wedge_julia_power="${fmt(p.power)}"`;
      if (p.dist !== d.dist) out += ` wedge_julia_dist="${fmt(p.dist)}"`;
      if (p.count !== d.count) out += ` wedge_julia_count="${fmt(p.count)}"`;
      if (p.angle !== d.angle) out += ` wedge_julia_angle="${fmt(p.angle)}"`;
      continue;
    }
    if (type === "auger") {
      const p = resolveAugerParams(entry);
      const d = CLASSIC_AUGER_PARAMS;
      if (p.freq !== d.freq) out += ` auger_freq="${fmt(p.freq)}"`;
      if (p.weight !== d.weight) out += ` auger_weight="${fmt(p.weight)}"`;
      if (p.sym !== d.sym) out += ` auger_sym="${fmt(p.sym)}"`;
      if (p.scale !== d.scale) out += ` auger_scale="${fmt(p.scale)}"`;
      continue;
    }
    if (type === "mobius") {
      const p = resolveMobiusParams(entry);
      const d = CLASSIC_MOBIUS_PARAMS;
      if (p.reA !== d.reA) out += ` mobius_re_a="${fmt(p.reA)}"`;
      if (p.imA !== d.imA) out += ` mobius_im_a="${fmt(p.imA)}"`;
      if (p.reB !== d.reB) out += ` mobius_re_b="${fmt(p.reB)}"`;
      if (p.imB !== d.imB) out += ` mobius_im_b="${fmt(p.imB)}"`;
      if (p.reC !== d.reC) out += ` mobius_re_c="${fmt(p.reC)}"`;
      if (p.imC !== d.imC) out += ` mobius_im_c="${fmt(p.imC)}"`;
      if (p.reD !== d.reD) out += ` mobius_re_d="${fmt(p.reD)}"`;
      if (p.imD !== d.imD) out += ` mobius_im_d="${fmt(p.imD)}"`;
      continue;
    }
    if (!isParametricVariationType(type)) continue;
    if (type === "curl") {
      const c = resolveCurlParams(entry);
      if (!isClassicCurlParams(c)) {
        out += ` curl_c1="${fmt(c.c1)}" curl_c2="${fmt(c.c2)}"`;
      }
    } else {
      const p = resolveJuliaParams(type, entry);
      if (!isClassicJuliaParams(p)) {
        out += ` ${type}_power="${fmt(p.power)}" ${type}_dist="${fmt(p.dist)}"`;
      }
    }
  }
  return out;
}
