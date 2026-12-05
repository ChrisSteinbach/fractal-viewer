/**
 * The flam3/Apophysis `.flame` XML codec — file interop with the
 * wider fractal-flame ecosystem, sitting beside `scene-file.ts`'s JSON
 * envelope as a second import/export format.
 *
 * The mapping is exact where the vocabularies genuinely coincide, and an
 * explicit, warned approximation where they don't — see
 * `docs/flame-interop.md` for the full correspondence table. The load-bearing
 * facts:
 *
 *  - A flame xform's `coefs="a b c d e f"` applies `x' = a·x + c·y + e`,
 *    `y' = b·x + d·y + f` (column order, like an SVG matrix). Our
 *    {@link Transform} parameterizes the FULL 2D affine group through
 *    `M = R·diag(scale)·U` (rotation + per-axis scale + shear), so any coefs
 *    matrix imports EXACTLY via QR decomposition — θ from the first column,
 *    per-axis scales, and the one in-plane shear component. Imported maps pin
 *    `scale.z = 0` (and every z field to 0), so the orbit lives in the
 *    `z = 0` plane where our 3D variation lifts reproduce flam3's planar
 *    formulas bit-for-bit.
 *  - Ninety-nine of our one hundred and four {@link VARIATION_TYPES} — every
 *    variation flam3 3.1.1 defines — ARE flam3 variation
 *    names, with matching formulas at nonsingular `z = 0` points and the same
 *    unnormalized weighted-sum blend (`variations.ts`'s `composeVariations` ≡
 *    flam3's variation sum), so those pass through by name in both directions.
 *    Thirty-nine parameter-bearing families carry their values through flam3's own
 *    names (`julian_power`, `curl_c1`, `bipolar_shift`, `pdj_a`,
 *    `rectangles_x`, `rings2_val`, `radial_blur_angle`,
 *    `perspective_dist`, `super_shape_n1`, `waves2_freqx`, `disc2_rot`,
 *    `ngon_sides`, `pie_slices`, `wedge_sph_count`, …); `pre_blur` carries
 *    only its weight;
 *    `rings`, `waves`, `fan` and `popcorn` read the xform's own coefs, as
 *    flam3's do; isolated
 *    poles use `variations.ts`'s documented finite extensions. The
 *    other five — the Mandelbox fold family and the two escape-time power
 *    maps — are ours, not flam3's; see `docs/flame-interop.md` for the
 *    round-trip consequences (the folds' `minRadius`/`fixedRadius`/
 *    `boxLimit` have no XML slot at all and export with a warning whenever
 *    they're not the classic lengths; the flam3 parameter fields round-trip
 *    losslessly through their own attributes).
 *  - flam3's `<finalxform>` is a plot-time lens that never feeds back into
 *    the orbit — exactly our `finalTransform`, color included: its
 *    `color`/`color_speed` recolor the PLOTTED point only (`chaos-game.ts`'s
 *    `resolveFinalColor`). A lens with neither speed attribute imports at
 *    flam3's own default speed 0.5, since our absent final speed means 0.
 *  - An xform's `color` is a palette COORDINATE, not an RGB triple: the slot
 *    a flame's structural color coordinate is pulled toward whenever the map
 *    is picked, at the map's `color_speed` (deprecated spelling: `symmetry
 *    = 1 - 2·speed`). Those are exactly `Transform.colorIndex` /
 *    `Transform.colorSpeed` — same `[0, 1]` range, same blend
 *    `c ← c·(1 - speed) + color·speed` (`flame.ts`'s `accumulateFlame`) — so
 *    a file's authored color structure crosses in both directions.
 *  - An xform's `opacity` is `Transform.opacity`: the map still iterates,
 *    and only its deposit is weighted, through flam3's own
 *    `adjust_percentage` curve (`chaos-game.ts`'s `resolvePlotWeight`), so
 *    a helper map at 0 stays hidden and a half-visible one plots as dimly as
 *    flam3 draws it. A `<finalxform>`'s `opacity` is flam3's probability of
 *    applying the lens at all; ours always applies, so a partial one warns.
 *
 * Import (`decodeFlameFile`) is a never-throwing trust boundary in the same
 * mold as `scene-file.ts`'s `decodeImportFile`: anything unusable becomes
 * `null` (not a flame file at all) or a dropped flame with a warning, never
 * an exception. Every `encoded` string it returns has been round-tripped
 * through `decodeScene` and found loadable. Unsupported flam3 features
 * (xaos, post on a nonlinear xform, variations we don't implement) degrade
 * with human-readable warnings rather than rejecting the file, and a
 * concatenated multi-flame file — several complete `<flame>` roots back to
 * back, the shape Electric Sheep's genome servers served — is repaired by
 * wrapping the text in `<flames>`, so every flame in it imports instead of
 * the file being rejected for having more than one root.
 *
 * Export (`encodeFlameFile`) writes the system's XY shadow: exact for z-flat
 * systems — including anything imported from a `.flame` in the first place —
 * and a warned flattening for genuinely 3D/4D ones. Kaleidoscope copies are
 * baked into explicit xforms (composed into `coefs` for affine maps, a
 * `post` rotation for nonlinear ones), which is also how flam3's own
 * symmetry macro materializes. Per-xform colors are written RESOLVED — a
 * map's authored `colorIndex`/`colorSpeed` or the fallbacks the render itself
 * resolves through — so the file states what we draw rather than what we
 * store.
 *
 * DOM note: this module uses `DOMParser`, so unlike `scene-file.ts` it is
 * browser-tied (tests run under jsdom); that is why it lives in `src/app/`
 * and not the dependency-free `src/fractal/`.
 */
import { resolveDepthLift } from "../fractal/depth-lift";
import { composeAffine, rotationMatrixXYZ } from "../fractal/affine";
import { isFlatTransform, planeHasW } from "../fractal/affine4";
import { resolveHighlightPower } from "../fractal/flame";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  chaosRowIsNonTrivial,
  derivedColorIndex,
  effectiveSymmetryOrder,
  resolveChaosEntry,
  resolveFinalColor,
  resolveScheduleDepth,
  runChaosGame,
  systemHasChaos,
  systemHasEmitters,
} from "../fractal/chaos-game";
import { transformColors } from "../fractal/color";
import {
  CUSTOM_PALETTE_ID,
  buildPaletteLUT,
  resolvePalette,
} from "../fractal/palette";
import type { PaletteSpec, RampPalette, RgbStop } from "../fractal/palette";
import {
  RAMP_AUTHOR_ENTRIES,
  rampEntriesFromHex,
  rampEntriesFromIndexed,
} from "../fractal/palette-ramp";
import { mulberry32 } from "../fractal/rng";
import { VARIATION_TYPES } from "../fractal/types";
import type {
  SymmetryParams,
  SymmetryPlane,
  Transform,
  Variation,
  VariationType,
} from "../fractal/types";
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
  isClassicFoldRadii,
  isClassicJuliaParams,
  isFoldVariationType,
  isParametricVariationType,
  resolveCurlParams,
  resolveBipolarShift,
  resolveFoldRadii,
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
} from "../fractal/variations";
import type { ParametricVariationType } from "../fractal/variations";
import { COLLECTION_CAP } from "./collection";
import {
  DEFAULT_CAMERA_FOV,
  MAX_CAMERA_FOV,
  MAX_RADIUS,
  MIN_DEEP_ZOOM_FOV,
  MIN_RADIUS,
  normalizeRoll,
  sphericalToCartesian,
  type CameraPose,
} from "./orbit";
import {
  CAMERA_TARGET_LIMIT,
  decodeScene,
  encodeScene,
  toSnapshot,
} from "./persist";
import type { SceneSnapshot } from "./persist";
import { PARAM, clampToSpec, initialState } from "./state";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** One flame successfully decoded from a `.flame` file. */
export interface DecodedFlameScene {
  /** The flame's `name` attribute, or a positional fallback. */
  name: string;
  /**
   * A `persist.ts` wire string, verified loadable (`decodeScene` accepted
   * it) — ready for the exact load/merge paths JSON imports use.
   */
  encoded: string;
}

/** `decodeFlameFile`'s success shape. `scenes` may be empty (the file IS a
 * flame file, but nothing in it was usable — see the per-flame warnings). */
export interface DecodedFlameFile {
  scenes: DecodedFlameScene[];
  /** Human-readable notes on anything skipped or approximated, deduplicated. */
  warnings: string[];
}

/** `encodeFlameFile`'s result: the XML text plus fidelity warnings. */
export interface FlameFileExport {
  xml: string;
  /** Human-readable notes on anything the 2D projection loses, deduplicated. */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------

/** Our variation names — flam3's attribute names for the classic and exact
 * measured families, plus our own fold family (see
 * the header + docs/flame-interop.md). */
const VARIATION_NAMES = new Set<string>(VARIATION_TYPES);

/**
 * The parameter-bearing flam3 families, as the wire attribute each
 * value rides beside its variation's own weight
 * attribute — `julian="0.5" julian_power="3" julian_dist="1"` is ONE
 * variation whose weight attribute names the type and whose params are
 * separate attributes (see the module doc). Only the weight attribute is
 * matched by {@link VARIATION_NAMES}; the params are read here by explicit
 * name at the weight's match site, so attribute ORDER never matters (a
 * `julian_power` listed before its `julian` still lands on the entry).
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
function attachVariationParams(el: Element, v: Variation): void {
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
 * warning when skipped: either handled elsewhere in this module (`weight`,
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

/** Mirror of `persist.ts`'s variation-weight clamp, applied at build time so
 * the snapshot we encode is exactly what `decodeScene` would keep. */
const MAX_VARIATION_WEIGHT = 100;

/** Mirror of `persist.ts`'s transform-weight clamp. */
const MIN_XFORM_WEIGHT = 0.0001;
const MAX_XFORM_WEIGHT = 10000;

/** Below this first-column length the QR decomposition treats the column as
 * zero: `persist.ts` rounds to 4 decimals, so finer structure cannot survive
 * the encode anyway. */
const DEGENERATE_COLUMN = 1e-4;

/** Exported image framing: flam3's `size`, and the fit margin around the
 * probe's trimmed bounds. */
const EXPORT_SIZE = 1024;
const EXPORT_MARGIN = 1.15;

/** flam3's brightness lives INSIDE its gamma curve; our exposure lives
 * OUTSIDE ours. rect.c scales the log-density alpha by brightness before
 * gamma (`alpha = (k1 · log(1 + c[3]·k2))^(1/gamma)`, `k1 ∝ brightness`),
 * while `tonemapFlame` multiplies exposure into the already-gamma'd value.
 * Equal pixels therefore need `exposure^gamma = κ · brightness`:
 *
 *   exposure = (κ · brightness)^(1/gamma),   brightness = exposure^gamma / κ
 *
 * — so the old linear `brightness / 4` overexposed every hot genome
 * (brightness 15 at gamma 3.5 asked ×3.75 where flam3's curve sits nearer
 * ×2.7 on that genome's frame).
 *
 * κ is the ratio of the two tools' log-density anchors. flam3 normalizes
 * per WORLD-UNIT area (`k2 = 1/(area · sample_density)`, `area = W·H/scale²`
 * of ITS frame); we normalize on the mean deposited density of our own
 * re-fit frame. So κ falls with the genome's frame area, and the importer
 * uses `κ = FLAM3_BRIGHTNESS_AREA_GAIN / area`. MEASURED, not derived, by
 * `scripts/flame-brightness.harness.ts` (record: docs/flame-interop.md): per
 * genome κ held steady across a brightness × gamma grid, confirming the
 * form; across 15 corpus genomes κ alone spread 58× while κ·area spread
 * about 5× bar one outlier, cutting the median κ error from ×2.3 to ×1.6.
 * A genome with no usable size/scale falls back to the corpus-median κ. */
export const FLAM3_BRIGHTNESS_AREA_GAIN = 2.31;
/** Corpus-median κ, for a genome whose frame area is unknown. */
export const FLAM3_BRIGHTNESS_KAPPA_FALLBACK = 0.44;

/**
 * flam3's camera, as a genome header states it: the frame's `size` in
 * pixels, its `center`, its pixels per world unit (`scale · 2^zoom`, the
 * `ppux` rect.c computes) and its `rotate` in degrees. rect.c rotates each
 * plotted point about the center by `R(rotate)` (`rot = [[c, −s], [s, c]]`),
 * then maps it into an image whose rows run DOWN in world y:
 *
 *   NDC = diag(2·ppu/W, −2·ppu/H) · R(rotate) · (p − center)
 *
 * — measured pixel for pixel against flam3-render (docs/flame-interop.md).
 */
export interface Flam3Camera {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  pixelsPerUnit: number;
  rotateDeg: number;
}

/** The orbit camera that looks at an imported genome's `z = 0` plane the
 * way flam3 frames it. */
const FLAM3_VIEW_THETA = Math.PI;
const FLAM3_VIEW_PHI = Math.PI / 2;

/**
 * The orbit pose that shows a z-flat flame exactly as flam3 frames it.
 *
 * flam3's image is a MIRROR of a front view (`diag(1, −1)` above), and no
 * proper camera mirrors — so the camera looks from BEHIND the plane (at
 * `z < 0`, toward +z), whose unrolled screen is `diag(−1, 1)·(p − c)`.
 * `diag(1, −1)·R(θ) = R(π − θ)·diag(−1, 1)`, and a rolled camera shows
 * `R(−roll)` of its unrolled screen, so `roll = θ − π`. Distance: the frame's
 * world height `H/ppu` fills the vertical field of view, so on a canvas of
 * flam3's own aspect the crop is flam3's to the pixel; a wider canvas shows
 * more beside it, a narrower one crops the sides (the scale — pixels per
 * unit over the canvas height — is what is kept). A frame too small for the
 * orbit's {@link MIN_RADIUS} narrows the lens (continuous zoom) instead, one
 * too large for {@link MAX_RADIUS} widens it to {@link MAX_CAMERA_FOV} and
 * then clamps.
 */
export function flam3CameraPose(cam: Flam3Camera): CameraPose {
  const worldHeight = cam.height / cam.pixelsPerUnit;
  const halfTan = Math.tan((DEFAULT_CAMERA_FOV * Math.PI) / 360);
  let radius = worldHeight / 2 / halfTan;
  let fov = DEFAULT_CAMERA_FOV;
  if (radius < MIN_RADIUS) {
    radius = MIN_RADIUS;
    fov = Math.max(
      MIN_DEEP_ZOOM_FOV,
      (2 * Math.atan(worldHeight / 2 / MIN_RADIUS) * 180) / Math.PI,
    );
  } else if (radius > MAX_RADIUS) {
    radius = MAX_RADIUS;
    fov = Math.min(
      MAX_CAMERA_FOV,
      (2 * Math.atan(worldHeight / 2 / MAX_RADIUS) * 180) / Math.PI,
    );
  }
  const roll = normalizeRoll((cam.rotateDeg * Math.PI) / 180 - Math.PI);
  return {
    target: [cam.centerX, cam.centerY, 0],
    radius,
    theta: FLAM3_VIEW_THETA,
    phi: FLAM3_VIEW_PHI,
    ...(fov !== DEFAULT_CAMERA_FOV ? { fov } : {}),
    ...(fov < DEFAULT_CAMERA_FOV ? { infiniteZoom: true } : {}),
    ...(roll !== 0 ? { roll } : {}),
  };
}

/** How far (radians) a view may lean off the z axis and still export as a
 * flam3 crop. */
const FLAM3_AXIAL_TOLERANCE = 1e-4;

/**
 * The inverse of {@link flam3CameraPose}: the flam3 header that frames what
 * `pose` shows on a canvas of `aspect` (width / height), or `null` when no
 * flam3 header can — the view leans off the z axis (flam3 draws only the
 * XY plane), looks from the FRONT (a mirror of everything flam3 can draw),
 * or sits on the plane's far side. The frame's longer side is
 * {@link EXPORT_SIZE} pixels; its scale is the `z = 0` plane's, measured at
 * that plane's own distance from the eye.
 */
export function flam3CameraFromPose(
  pose: CameraPose,
  aspect: number,
): Flam3Camera | null {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return null;
  const back = sphericalToCartesian({
    radius: 1,
    theta: pose.theta,
    phi: pose.phi,
  });
  if (back[2] > -Math.cos(FLAM3_AXIAL_TOLERANCE)) return null;
  // The eye sits at target.z − radius·|back.z|; the plane at z = 0.
  const eyeZ = pose.target[2] + pose.radius * back[2];
  const distance = -eyeZ;
  if (!(distance > 0)) return null;
  const fov = pose.fov ?? DEFAULT_CAMERA_FOV;
  const worldHeight = 2 * distance * Math.tan((fov * Math.PI) / 360);
  if (!(worldHeight > 0) || !Number.isFinite(worldHeight)) return null;
  // Where the line of sight crosses the plane: the target moved along it.
  const t = pose.target[2] / -back[2];
  const centerX = pose.target[0] + back[0] * t;
  const centerY = pose.target[1] + back[1] * t;
  const width =
    aspect >= 1 ? EXPORT_SIZE : Math.max(1, Math.round(EXPORT_SIZE * aspect));
  const height =
    aspect >= 1 ? Math.max(1, Math.round(EXPORT_SIZE / aspect)) : EXPORT_SIZE;
  const rotate = normalizeRoll((pose.roll ?? 0) + Math.PI);
  return {
    width,
    height,
    centerX,
    centerY,
    pixelsPerUnit: height / worldHeight,
    rotateDeg: (rotate * 180) / Math.PI,
  };
}

/** Read a genome header's camera, or `null` when its `size` or `scale` is
 * missing or unusable (the importer then leaves the document pose-less and
 * the app auto-fits, as before). `center`, `rotate` and `zoom` default as
 * flam3's own parser does: 0 0, 0 and 0. */
export function readFlam3Camera(flameEl: Element): Flam3Camera | null {
  const size = (flameEl.getAttribute("size") ?? "")
    .trim()
    .split(/\s+/)
    .map(Number.parseFloat);
  const scale = attrNumber(flameEl, "scale");
  const zoom = attrNumber(flameEl, "zoom") ?? 0;
  const width = size[0];
  const height = size[1];
  if (scale === undefined || !(width > 0) || !(height > 0)) return null;
  const pixelsPerUnit = scale * 2 ** zoom;
  if (!(pixelsPerUnit > 0) || !Number.isFinite(pixelsPerUnit)) return null;
  const center = (flameEl.getAttribute("center") ?? "")
    .trim()
    .split(/\s+/)
    .map(Number.parseFloat);
  const centerX = Number.isFinite(center[0]) ? center[0] : 0;
  const centerY = Number.isFinite(center[1]) ? center[1] : 0;
  // A center past the document's camera-target bound would be dropped by
  // the decoder anyway; treat it as unusable here so the fallback is the fit.
  if (
    Math.abs(centerX) > CAMERA_TARGET_LIMIT ||
    Math.abs(centerY) > CAMERA_TARGET_LIMIT
  ) {
    return null;
  }
  const rotateDeg = attrNumber(flameEl, "rotate") ?? 0;
  return { width, height, centerX, centerY, pixelsPerUnit, rotateDeg };
}

/** flam3's frame area in world units² (`W·H/scale²`), or `null` when the
 * genome's size or scale is missing or unusable. */
export function flam3FrameArea(
  width: number | undefined,
  height: number | undefined,
  scale: number | undefined,
): number | null {
  if (width === undefined || height === undefined || scale === undefined) {
    return null;
  }
  if (!(width > 0 && height > 0 && scale > 0)) return null;
  const area = (width * height) / (scale * scale);
  return Number.isFinite(area) && area > 0 ? area : null;
}

function brightnessKappa(frameArea: number | null): number {
  return frameArea === null
    ? FLAM3_BRIGHTNESS_KAPPA_FALLBACK
    : FLAM3_BRIGHTNESS_AREA_GAIN / frameArea;
}

/** The exposure that renders like flam3 at `brightness` and `gamma` over a
 * frame of `frameArea` world units² (pass the gamma this document will
 * actually render with — the clamped one). */
export function flam3ExposureFromBrightness(
  brightness: number,
  gamma: number,
  frameArea: number | null,
): number {
  return Math.max(0, brightnessKappa(frameArea) * brightness) ** (1 / gamma);
}

/** The inverse: the flam3 brightness that renders like `exposure` at
 * `gamma` over a frame of `frameArea`. Round-trips
 * {@link flam3ExposureFromBrightness} exactly at the same area. */
export function flam3BrightnessFromExposure(
  exposure: number,
  gamma: number,
  frameArea: number | null,
): number {
  return exposure ** gamma / brightnessKappa(frameArea);
}

/** Seed for the export framing probe — any fixed value keeps exports stable. */
const PROBE_SEED = 0x5eed;
const PROBE_POINTS = 4096;
/** Trim ratio for the framing probe's bounds — same rationale as
 * `framing-bounds.ts`: a nonlinear variation's sparse flung points shouldn't
 * inflate the frame. Deliberately its own constant, like `voxel.ts`'s. */
const PROBE_TRIM = 0.02;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Format a number for XML output: 6 decimals, no trailing zeros, no `-0`. */
function fmt(v: number): string {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? "0" : String(r);
}

/** Escape a string for use inside a double-quoted XML attribute. */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Parse an attribute as a finite number, or `undefined`. */
function attrNumber(el: Element, name: string): number | undefined {
  const raw = el.getAttribute(name);
  if (raw === null) return undefined;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Clamp into `[0, 1]` — the range `Transform.colorIndex` and
 * `Transform.colorSpeed` are both defined on. */
function clampUnit(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * One xform's color speed, in whichever spelling the file uses: flam3's
 * modern `color_speed`, else the deprecated `symmetry` it superseded
 * (`speed = (1 - symmetry) / 2` — flam3's own conversion). `undefined` when
 * neither attribute is present or parseable, which leaves
 * `Transform.colorSpeed` absent so `chaos-game.ts`'s
 * {@link DEFAULT_COLOR_SPEED} applies.
 *
 * The conversion checks out on its fixed point: flam3's default
 * `symmetry="0"` is speed `0.5` — exactly {@link DEFAULT_COLOR_SPEED}, and
 * exactly the halfway blend every flame render hard-coded before the
 * per-xform color trio landed. Its other landmark agrees too: a flam3
 * "symmetry xform" (`symmetry="1"`, which shades without recoloring) is
 * speed `0`, our pinned coordinate.
 *
 * `color_speed` WINS when both are present. That is a choice, not a copy of
 * flam3: its parser walks the attribute list in DOCUMENT ORDER
 * (`parser.c`'s `for (cur_att = att_ptr; cur_att; cur_att = cur_att->next)`,
 * with `symmetry` assigning `color_speed = (1 - value) / 2` and `color_speed`
 * assigning it directly), so whichever attribute comes LAST wins there and
 * there is no name precedence to mirror. What flam3 does have is writers that
 * emit the two consistently — its own `flam3_print_xform` writes one or the
 * other, never a disagreeing pair, and so do we — so the question only arises
 * for a hand-edited file, where preferring the attribute that superseded the
 * other is the reading attribute order can't flip.
 */
function xformColorSpeed(el: Element): number | undefined {
  const modern = attrNumber(el, "color_speed");
  if (modern !== undefined) return clampUnit(modern);
  const legacy = attrNumber(el, "symmetry");
  if (legacy !== undefined) return clampUnit((1 - legacy) / 2);
  return undefined;
}

/**
 * A 2D affine map in flam3's own reading of `coefs="a b c d e f"`:
 * `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
 */
interface Coefs2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY_COEFS: Coefs2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Parse a 6-number attribute (`coefs`/`post`) or `null` when malformed. */
function parseCoefs(raw: string): Coefs2D | null {
  const parts = raw.trim().split(/\s+/).map(Number.parseFloat);
  if (parts.length !== 6 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [a, b, c, d, e, f] = parts;
  return { a, b, c, d, e, f };
}

/** Compose two {@link Coefs2D} as maps: `first`, then `second` — i.e.
 * `second(first(p))`. Used to fold a `post` matrix onto a purely affine
 * xform, where the composition is exact. */
function composeCoefs(second: Coefs2D, first: Coefs2D): Coefs2D {
  // Linear blocks (row-major [[a, c], [b, d]]): S·F.
  return {
    a: second.a * first.a + second.c * first.b,
    b: second.b * first.a + second.d * first.b,
    c: second.a * first.c + second.c * first.d,
    d: second.b * first.c + second.d * first.d,
    e: second.a * first.e + second.c * first.f + second.e,
    f: second.b * first.e + second.d * first.f + second.f,
  };
}

function isIdentityCoefs(m: Coefs2D): boolean {
  return (
    m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0
  );
}

/**
 * QR-decompose a {@link Coefs2D} onto our `Transform` parameterization:
 * `M = R(θ)·diag(sx, sy)·U(k)` with `U` the unit upper-triangular in-plane
 * shear — exactly what `composeAffine` re-composes for a
 * `rotation [0, 0, θ] / scale [sx, sy, ·] / shear [k, 0, 0]` transform, so
 * the import is exact (up to `persist.ts`'s 4-decimal rounding).
 *
 * Degenerate first column (`|col0| < DEGENERATE_COLUMN`): the shear carries
 * no information (`k·sx ≈ 0`), so θ is taken from the second column instead
 * — `R(θ)·diag(0, sy)` spans every rank-≤1 matrix with a zero first column
 * exactly.
 */
function decomposeCoefs(m: Coefs2D): {
  rotation: number;
  scaleX: number;
  scaleY: number;
  shear: number;
} {
  const colLen = Math.hypot(m.a, m.b);
  if (colLen < DEGENERATE_COLUMN) {
    return {
      rotation: m.c === 0 && m.d === 0 ? 0 : Math.atan2(-m.c, m.d),
      scaleX: 0,
      scaleY: Math.hypot(m.c, m.d),
      shear: 0,
    };
  }
  const rotation = Math.atan2(m.b, m.a);
  const det = m.a * m.d - m.b * m.c;
  return {
    rotation,
    scaleX: colLen,
    scaleY: det / colLen,
    shear: (m.a * m.c + m.b * m.d) / (colLen * colLen),
  };
}

/** Multiply two row-major 3x3 matrices: `A·B`. */
function mul3(a: number[], b: number[]): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

/** The rotation matrix of one kaleidoscope copy (`chaos-game.ts`'s
 * `symmetryRotation`, reproduced via the same one-angle Euler call — the same
 * plane → Euler mapping the axis → plane migration pins there). Throws on a
 * `w`-plane: a 4D kaleidoscope has no 3x3, and this exporter writes a flat 2D
 * shadow. */
function symmetryRotation(plane: SymmetryPlane, angle: number): number[] {
  switch (plane) {
    case "yz":
      return rotationMatrixXYZ(angle, 0, 0);
    case "xz":
      return rotationMatrixXYZ(0, angle, 0);
    case "xy":
      return rotationMatrixXYZ(0, 0, angle);
    default:
      throw new Error(`symmetryRotation: "${plane}" mixes w and has no 3x3`);
  }
}

// ---------------------------------------------------------------------------
// Import: .flame XML -> encoded scenes
// ---------------------------------------------------------------------------

/** One xform's imported pieces, before system-level weight normalization. */
interface ImportedXform {
  transform: Transform;
  weight: number;
  /**
   * The xform's raw `chaos` row, if it carried one: whitespace-separated
   * entries parsed and sanitized through {@link resolveChaosEntry} (a
   * non-finite entry reads as 1, a negative one clamps to 0) but NOT YET
   * reindexed onto the surviving transforms' columns — still keyed by this
   * xform's position among the file's raw `<xform>` elements. `flameToScene`
   * does that reindex once every xform in the file has been processed and it
   * knows which raw positions survived (see its ordering-hazard comment).
   * Always `undefined` for a final xform: it sits outside selection.
   */
  chaosRow?: number[];
}

/**
 * Convert one `<xform>`/`<finalxform>` element to a {@link Transform}, or
 * `null` to skip it (malformed coefs; non-positive weight on a base xform).
 * Feature losses are reported into `warnings`/`ignoredAttrs` rather than
 * failing the xform.
 */
function xformToTransform(
  el: Element,
  id: number,
  isFinal: boolean,
  warnings: Set<string>,
  ignoredAttrs: Set<string>,
): ImportedXform | null {
  const rawCoefs = el.getAttribute("coefs");
  let coefs = rawCoefs === null ? IDENTITY_COEFS : parseCoefs(rawCoefs);
  if (coefs === null) {
    warnings.add("Skipped a transform with malformed coefficients");
    return null;
  }

  let weight = 1;
  if (!isFinal) {
    const w = attrNumber(el, "weight");
    if (w !== undefined) weight = w;
    if (!Number.isFinite(weight) || weight <= 0) {
      warnings.add("Skipped a transform with non-positive weight");
      return null;
    }
  }

  // Variation weights, in attribute order (evaluation order only matters for
  // the RNG stream, never the attractor's distribution). Unknown attributes
  // are collected for one aggregated warning — they are either variations we
  // don't implement or their parameters.
  let variations: Variation[] = [];
  let chaosRow: number[] | undefined;
  for (const name of el.getAttributeNames()) {
    if (VARIATION_NAMES.has(name)) {
      const w = attrNumber(el, name);
      if (w === undefined || w === 0) continue;
      const variation: Variation = {
        type: name as VariationType,
        weight: Math.max(
          -MAX_VARIATION_WEIGHT,
          Math.min(MAX_VARIATION_WEIGHT, w),
        ),
      };
      // Parameterized flam3 variations carry separate attributes beside the
      // weight — read by name here, so attribute order never matters.
      attachVariationParams(el, variation);
      variations.push(variation);
      continue;
    }
    if (KNOWN_XFORM_ATTRS.has(name)) {
      if (name === "chaos" && !isFinal) {
        // Whitespace-separated scalars TOWARD each standard xform, in
        // document order (flam3's row-is-FROM, entry-is-TOWARD convention —
        // see `types.ts`'s `Transform.chaos`). Sanitized per entry through
        // the ONE consumption-domain definition — non-finite reads as 1,
        // negative clamps to 0 — right here at the trust boundary, both
        // because that IS `resolveChaosEntry`'s domain and because a raw
        // NaN/Infinity would silently drop the whole row on the next
        // persist.ts decode (JSON has no non-finite numbers). Still in RAW
        // file-column order; the caller reindexes once it knows which
        // xforms in the file survive (see flameToScene's ordering-hazard
        // handling) — a short row's missing tail and a long row's surplus
        // both fall out of that same resolve, so pad/truncate needs no
        // separate code here.
        const raw = el.getAttribute("chaos");
        if (raw !== null) {
          chaosRow = raw
            .trim()
            .split(/\s+/)
            .map((tok) => resolveChaosEntry(Number.parseFloat(tok)));
        }
      }
      if (name === "opacity" && isFinal) {
        // flam3 applies a final xform with probability `opacity` (flam3.c's
        // flam3_iterate); our lens always applies, so a partial one is lost.
        const o = attrNumber(el, "opacity");
        if (o !== undefined && o < 1) {
          warnings.add("A final transform's partial opacity was ignored");
        }
      }
      continue;
    }
    ignoredAttrs.add(name);
  }

  // A pure `linear` blend is the affine map scaled by its total weight —
  // fold that scale into the coefficients exactly and drop the list, so the
  // common linear-only xform imports as a plain affine map.
  if (variations.length > 0 && variations.every((v) => v.type === "linear")) {
    const total = variations.reduce((sum, v) => sum + v.weight, 0);
    coefs = {
      a: coefs.a * total,
      b: coefs.b * total,
      c: coefs.c * total,
      d: coefs.d * total,
      e: coefs.e * total,
      f: coefs.f * total,
    };
    variations = [];
  }

  // `post` applies AFTER the variation sum. On a purely affine xform the
  // composition post∘affine is itself affine — fold it in exactly, so a
  // plain map imports as one affine with no second matrix to carry (the
  // round-trip stays exact: export writes the same composition back into
  // post=, where a re-import folds it again). On a nonlinear xform the post
  // is the engine's own per-map post stage — `Transform.post` — which every
  // renderer realizes; it is no longer dropped with a shape warning.
  let importedPost: Coefs2D | null = null;
  const rawPost = el.getAttribute("post");
  if (rawPost !== null) {
    const post = parseCoefs(rawPost);
    if (post === null) {
      warnings.add("Ignored a malformed post transform");
    } else if (!isIdentityCoefs(post)) {
      if (variations.length === 0) {
        coefs = composeCoefs(post, coefs);
      } else {
        importedPost = post;
      }
    }
  }

  const { rotation, scaleX, scaleY, shear } = decomposeCoefs(coefs);
  const transform: Transform = {
    id,
    position: [coefs.e, coefs.f, 0],
    rotation: [0, 0, rotation],
    // scale.z = 0 pins the orbit to the z = 0 plane, where our 3D variation
    // lifts agree with flam3's planar formulas exactly (see the module doc).
    scale: [scaleX, scaleY, 0],
  };
  if (Math.abs(shear) > 1e-9) transform.shear = [shear, 0, 0];
  if (variations.length > 0) transform.variations = variations;
  if (importedPost !== null) {
    // flam3's post is PLANAR ("a b c d e f"): x' = a·x + c·y + e,
    // y' = b·x + d·y + f, z untouched. The lift is the faithful reading on
    // our 3D engine: the 2x2 rides the upper-left block, the z row and
    // column stay the identity and the z translation 0 — so z passes
    // through exactly as flam3's own 3D mode passes it through.
    transform.post = {
      m: [
        importedPost.a,
        importedPost.c,
        0,
        importedPost.b,
        importedPost.d,
        0,
        0,
        0,
        1,
      ],
      t: [importedPost.e, importedPost.f, 0],
    };
  }

  // Per-xform color: `color` is the palette slot and
  // `color_speed`/`symmetry` the blend rate — our `colorIndex`/`colorSpeed`
  // outright (see the module doc). Store only what the file actually says: an
  // absent or malformed attribute leaves the key OFF, so `chaos-game.ts`'s
  // derived even spread / DEFAULT_COLOR_SPEED apply and the import renders
  // exactly as it did before this module read the attributes at all.
  const colorIndex = attrNumber(el, "color");
  if (colorIndex !== undefined) transform.colorIndex = clampUnit(colorIndex);
  const colorSpeed = xformColorSpeed(el);
  if (colorSpeed !== undefined) {
    transform.colorSpeed = colorSpeed;
  } else if (isFinal) {
    // A lens's ABSENT speed means 0 here (`resolveFinalColor`, no recolor),
    // but flam3 initializes every xform, its final one included, at
    // color_speed 0.5 (`initialize_xforms`). Write flam3's default out so the
    // file renders as flam3 draws it. (Its absent `color` is the xform
    // index's parity there; ours reads 0. No corpus final omits either
    // attribute, so that case is left unmatched.)
    transform.colorSpeed = DEFAULT_COLOR_SPEED;
  }

  // Per-xform opacity: `Transform.opacity` outright (flam3's deposit weight
  // through the same adjust_percentage curve, `chaos-game.ts`'s
  // resolvePlotWeight). Stored only below 1, so a fully visible map stays
  // absent and renders exactly as before the attribute was read. A final
  // xform's opacity means something else in flam3 (see the loop above).
  const opacity = isFinal ? undefined : attrNumber(el, "opacity");
  if (opacity !== undefined && Number.isFinite(opacity) && opacity < 1) {
    transform.opacity = clampUnit(opacity);
  }

  return { transform, weight, chaosRow };
}

/**
 * Parse a flame's palette: the compact `<palette count format="RGB">hex…`
 * block (Apophysis style) or `<color index rgb="R G B"/>` entries (flam3
 * style), preserved at its FULL native entry count as a {@link RampPalette}
 * — a 256-entry flam3 gradient keeps its narrow bright bands, hard hue jumps
 * and dark gaps, which the 8-stop point-sample this module used to take
 * flattened away (the ramp rides the scene's usual Custom palette slots;
 * see `palette.ts`'s "Ramp palettes"). Entries past `MAX_RAMP_ENTRIES`
 * truncate, silently — a palette is cosmetic and never worth a warning that
 * would drown the structural ones. `null` when absent or unusable — the
 * scene simply keeps the default palette.
 */
function parseFlamePalette(flameEl: Element): RampPalette | null {
  let entries: RgbStop[];

  const paletteEl = flameEl.getElementsByTagName("palette")[0];
  if (paletteEl?.textContent) {
    entries =
      rampEntriesFromHex(paletteEl.textContent.replace(/\s+/g, "")) ?? [];
  } else {
    entries = rampEntriesFromIndexed(
      Array.from(flameEl.getElementsByTagName("color")).flatMap((el) => {
        const index = attrNumber(el, "index");
        const rgb = el
          .getAttribute("rgb")
          ?.trim()
          .split(/\s+/)
          .map(Number.parseFloat);
        return index === undefined || rgb === undefined ? [] : [{ index, rgb }];
      }),
    );
  }

  if (entries.length < 2) return null;
  // flam3's palette_mode (rect.c): "linear" blends neighbouring entries and
  // rides the ramp's blend flag; "step" — and flam3's default when the
  // attribute is absent — is the classic nearest-entry lookup, so the flag
  // stays absent.
  return flameEl.getAttribute("palette_mode")?.trim() === "linear"
    ? { kind: "ramp", entries, blend: "linear" }
    : { kind: "ramp", entries };
}

/**
 * Convert one `<flame>` element to a loadable encoded scene, or `null` when
 * nothing usable remains (which lands a warning naming the flame).
 */
function flameToScene(
  flameEl: Element,
  fallbackName: string,
  warnings: Set<string>,
  ignoredAttrs: Set<string>,
): DecodedFlameScene | null {
  const name = flameEl.getAttribute("name") || fallbackName;

  let xformEls = Array.from(flameEl.getElementsByTagName("xform"));
  if (xformEls.length > MAX_TRANSFORMS) {
    warnings.add(
      `Only the first ${MAX_TRANSFORMS} transforms of "${name}" were imported`,
    );
    xformEls = xformEls.slice(0, MAX_TRANSFORMS);
  }

  // `keptRawIndices[newIndex]` is the RAW position (among `xformEls`) of the
  // xform that landed at `newIndex` in `imported`. An xform this loop drops
  // (`xf === null` — malformed coefs, non-positive weight) never enters
  // either array, which is what loses its own chaos row AND its column in
  // every surviving row in one stroke; everything that survives keeps
  // document order, so the surviving columns close back up around the gap
  // below.
  const imported: ImportedXform[] = [];
  const keptRawIndices: number[] = [];
  xformEls.forEach((el, rawIndex) => {
    const xf = xformToTransform(
      el,
      imported.length,
      false,
      warnings,
      ignoredAttrs,
    );
    if (xf !== null) {
      imported.push(xf);
      keptRawIndices.push(rawIndex);
    }
  });
  if (imported.length === 0) {
    warnings.add(`Flame "${name}" has no usable transforms — skipped`);
    return null;
  }

  // Weights: flam3 weights are relative, exactly like ours. When every
  // xform carries the same weight the system is uniform — omit the field
  // entirely so the chaos game keeps its unweighted fast path.
  const transforms = imported.map((xf) => xf.transform);
  const allEqual = imported.every((xf) => xf.weight === imported[0].weight);
  if (!allEqual) {
    for (let i = 0; i < imported.length; i++) {
      transforms[i].weight = Math.min(
        MAX_XFORM_WEIGHT,
        Math.max(MIN_XFORM_WEIGHT, imported[i].weight),
      );
    }
  }

  // Chi rows: reindex each surviving xform's row from RAW file-column space
  // (`ImportedXform.chaosRow`) onto the surviving transforms' own columns,
  // now that `keptRawIndices` names exactly which raw positions made it
  // through. A raw column past what the row's author wrote — or past
  // `keptRawIndices` altogether, i.e. one that pointed at a dropped xform —
  // resolves through `resolveChaosEntry`'s own absent-means-1 rule, so pad,
  // truncate and the column-drop all fall out of the one definition. A row
  // that resolves to all-1s is trivial (`chaosRowIsNonTrivial`, the ONE
  // definition) and is left off the transform entirely, same as no row at
  // all — absent-means-classic, one level up.
  for (let i = 0; i < imported.length; i++) {
    const rawRow = imported[i].chaosRow;
    if (rawRow === undefined) continue;
    const row = keptRawIndices.map((rawJ) => resolveChaosEntry(rawRow[rawJ]));
    if (chaosRowIsNonTrivial(row, imported.length)) transforms[i].chaos = row;
  }

  let finalTransform: Transform | undefined;
  const finalEl = flameEl.getElementsByTagName("finalxform")[0];
  if (finalEl !== undefined) {
    const final = xformToTransform(finalEl, 0, true, warnings, ignoredAttrs);
    if (final !== null) finalTransform = final.transform;
  }

  const base = toSnapshot(initialState(false));
  // The genome's own camera rides the document's `camera` field — the
  // saved-view pose every share link and collection entry already carries —
  // so a batch's collection entries keep their framing too. No usable
  // size/scale: no pose, and the app auto-fits the attractor as before.
  const flam3Camera = readFlam3Camera(flameEl);
  const snapshot: SceneSnapshot = {
    ...base,
    transforms,
    finalTransform,
    flame: { ...base.flame },
    ...(flam3Camera !== null ? { camera: flam3CameraPose(flam3Camera) } : {}),
  };

  // Tone-map header: flam3's gamma/vibrancy are the same knobs our flame
  // render exposes (its tone-map is modeled on flam3's); brightness maps
  // through the gamma it sits inside (flam3ExposureFromBrightness), so gamma
  // is read first and the exposure derives against the gamma this document
  // will render with (export inverts against the same one). Absent
  // attributes keep OUR defaults.
  const gamma = attrNumber(flameEl, "gamma");
  if (gamma !== undefined) {
    snapshot.flame.gamma = clampToSpec(PARAM.flameGamma, gamma);
  }
  const brightness = attrNumber(flameEl, "brightness");
  if (brightness !== undefined) {
    snapshot.flame.exposure = clampToSpec(
      PARAM.flameExposure,
      flam3ExposureFromBrightness(
        brightness,
        snapshot.flame.gamma,
        flam3Camera === null
          ? null
          : flam3FrameArea(
              flam3Camera.width,
              flam3Camera.height,
              flam3Camera.pixelsPerUnit,
            ),
      ),
    );
  }
  const vibrancy = attrNumber(flameEl, "vibrancy");
  if (vibrancy !== undefined) {
    snapshot.flame.vibrancy = clampToSpec(PARAM.flameVibrancy, vibrancy);
  }
  // flam3's hue-preserving highlight (flame.ts TonemapParams.highlightPower).
  // Absent or negative is flam3's per-channel clip, which is ours, so the
  // field stays absent; base.flame never carries one into an import that
  // lacks it.
  delete snapshot.flame.highlightPower;
  const highlightPower = resolveHighlightPower(
    attrNumber(flameEl, "highlight_power"),
  );
  if (highlightPower !== undefined) {
    snapshot.flame.highlightPower = highlightPower;
  }
  const supersample =
    attrNumber(flameEl, "supersample") ?? attrNumber(flameEl, "oversample");
  if (supersample !== undefined) {
    snapshot.flame.supersample = clampToSpec(
      PARAM.flameSupersample,
      supersample,
    );
  }
  const estimatorRadius = attrNumber(flameEl, "estimator_radius");
  if (estimatorRadius !== undefined) {
    snapshot.flame.estimatorRadius = clampToSpec(
      PARAM.estimatorRadius,
      estimatorRadius,
    );
  }
  const estimatorMinimum = attrNumber(flameEl, "estimator_minimum");
  if (estimatorMinimum !== undefined) {
    snapshot.flame.estimatorMinimumRadius = clampToSpec(
      PARAM.estimatorMinimumRadius,
      estimatorMinimum,
    );
  }
  const estimatorCurve = attrNumber(flameEl, "estimator_curve");
  if (estimatorCurve !== undefined) {
    snapshot.flame.estimatorCurve = clampToSpec(
      PARAM.estimatorCurve,
      estimatorCurve,
    );
  }

  const palette = parseFlamePalette(flameEl);
  if (palette !== null) {
    snapshot.customPalette = palette;
    snapshot.flame.paletteId = CUSTOM_PALETTE_ID;
    snapshot.rampPaletteId = CUSTOM_PALETTE_ID;
  }

  const encoded = encodeScene(snapshot);
  // By construction this can't miss — but the module's contract is that
  // every returned scene is PROVEN loadable, so verify rather than trust.
  if (decodeScene(encoded) === null) {
    warnings.add(`Flame "${name}" could not be converted — skipped`);
    return null;
  }
  return { name, encoded };
}

/**
 * Parse `.flame` text into an XML document, repairing the concatenated
 * multi-flame variant Electric Sheep's genome servers served: several
 * complete `<flame>` roots back to back with no enclosing element. XML
 * permits one root, so those files fail a direct parse ("documents may
 * contain only one root") even though every flame in them is well-formed;
 * the repair wraps the whole text in the `<flames>` element the app already
 * accepts for Apophysis batches, where those same flames parse unchanged.
 * A leading XML declaration is dropped for the repair — legal only at the
 * very top of a document, the wrapper would put it inside one. `null` when
 * neither parse yields a flame document (a single malformed root stays
 * rejected: the repair is attempted only when the text really does carry at
 * least two `<flame>` roots).
 */
function parseFlameDocument(text: string): Document | null {
  const parser = new DOMParser();
  const direct = parser.parseFromString(text, "text/xml");
  if (direct.getElementsByTagName("parsererror").length === 0) return direct;

  const roots = text.match(/<flame(?:\s|>|\/)/g);
  if (roots === null || roots.length < 2) return null;
  const stripped = text.replace(/^\uFEFF?\s*<\?xml[\s\S]*?\?>\s*/, "");
  const repaired = parser.parseFromString(
    `<flames>${stripped}</flames>`,
    "text/xml",
  );
  return repaired.getElementsByTagName("parsererror").length === 0
    ? repaired
    : null;
}

/**
 * Parse `.flame` file text into loadable scenes — the never-throwing trust
 * boundary for untrusted flame files, mirroring `scene-file.ts`'s
 * `decodeImportFile` contract. Returns `null` when the text is not a flame
 * file at all (not XML, no `<flame>` elements); otherwise a
 * {@link DecodedFlameFile} whose `scenes` may be empty (nothing usable —
 * the warnings say why). At most {@link COLLECTION_CAP} flames are read, so
 * a hostile file with thousands of `<flame>` elements can't force unbounded
 * work — the merge path caps at the collection size anyway.
 */
export function decodeFlameFile(text: string): DecodedFlameFile | null {
  try {
    // Cheap sniff before invoking a whole XML parse on arbitrary text.
    if (!/<flames?[\s>]/.test(text)) return null;
    const doc = parseFlameDocument(text);
    if (doc === null) return null;

    const flameEls = Array.from(doc.getElementsByTagName("flame"));
    if (flameEls.length === 0) return null;

    const warnings = new Set<string>();
    const ignoredAttrs = new Set<string>();
    if (flameEls.length > COLLECTION_CAP) {
      warnings.add(
        `Only the first ${COLLECTION_CAP} flames in the file were imported`,
      );
    }

    const scenes: DecodedFlameScene[] = [];
    for (const [i, flameEl] of flameEls.slice(0, COLLECTION_CAP).entries()) {
      const scene = flameToScene(
        flameEl,
        `Flame ${i + 1}`,
        warnings,
        ignoredAttrs,
      );
      if (scene !== null) scenes.push(scene);
    }

    if (ignoredAttrs.size > 0) {
      const names = [...ignoredAttrs];
      const shown = names.slice(0, 8).join(", ");
      const more = names.length > 8 ? `, +${names.length - 8} more` : "";
      warnings.add(`Unsupported flame features ignored: ${shown}${more}`);
    }
    return { scenes, warnings: [...warnings] };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Export: SceneSnapshot -> .flame XML
// ---------------------------------------------------------------------------

/** The composed affine of one transform, reduced to flam3's 2D reading:
 * linear block columns from the row-major 3x3's XY block. */
function affineToCoefs(m: number[], t: readonly number[]): Coefs2D {
  return { a: m[0], b: m[3], c: m[1], d: m[4], e: t[0], f: t[1] };
}

function coefsAttr(m: Coefs2D): string {
  return `${fmt(m.a)} ${fmt(m.b)} ${fmt(m.c)} ${fmt(m.d)} ${fmt(m.e)} ${fmt(m.f)}`;
}

/** Merge a transform's variation list by type (XML attributes must be
 * unique), dropping zero/non-finite weights like `composeVariations` does.
 * An empty result means the map is purely affine. */
function mergedVariations(t: Transform): Map<VariationType, number> {
  const merged = new Map<VariationType, number>();
  for (const v of t.variations ?? []) {
    if (!Number.isFinite(v.weight) || v.weight === 0) continue;
    merged.set(v.type, (merged.get(v.type) ?? 0) + v.weight);
  }
  for (const [type, weight] of merged) if (weight === 0) merged.delete(type);
  return merged;
}

/** Whether a merged variation list is pure `linear` — i.e. the map is affine
 * (possibly scaled), so a symmetry copy's rotation composes into `coefs`
 * exactly instead of needing a `post`. */
function isAffineBlend(merged: Map<VariationType, number>): boolean {
  for (const type of merged.keys()) if (type !== "linear") return false;
  return true;
}

/**
 * Whether `v`'s fold lengths (`variations.ts`'s
 * `resolveFoldRadii`) are anything but the classic Mandelbox lengths, i.e.
 * whether writing it to flam3 XML — which has no per-variation radius
 * concept at all, just a bare `type="weight"` attribute — would lose real
 * authored shape rather than the classic default every fold already renders
 * as. Always `false` for a non-fold type: `minRadius`/`fixedRadius`/
 * `boxLimit` are inert there regardless of what a hand-edited document might
 * set. Resolved (not a raw field comparison) so an out-of-domain value that
 * `resolveFoldRadii` would clamp BACK to the classic length — e.g. a
 * `boxLimit` of `-1` — correctly reports no loss, matching what the export
 * actually renders.
 */
function hasNonClassicFoldRadii(v: Variation): boolean {
  return (
    isFoldVariationType(v.type) && !isClassicFoldRadii(resolveFoldRadii(v))
  );
}

/**
 * A resolved color speed written in BOTH of flam3's spellings: the modern
 * `color_speed` and the deprecated `symmetry = 1 - 2·speed` it superseded
 * (the exact inverse of {@link xformColorSpeed}'s import conversion).
 *
 * Writing both is deliberate, and the formula is flam3's own: its
 * `flam3_print_xform` emits `symmetry="1 - 2·color_speed"` when writing the
 * legacy (pre-2.8) format and `color_speed` otherwise. Emitting BOTH is the
 * superset that satisfies either reader generation — flam3 and Fractorium
 * read `color_speed`, older Apophysis builds only ever knew `symmetry` — and
 * because the pair agrees by construction, flam3's document-ordered parser
 * (see {@link xformColorSpeed}) reaches the same speed whichever it sees
 * last. The one side effect is welcome: that parser also derives its animate
 * flag from `symmetry` (`animate = value > 0 ? 0 : 1`), so a
 * `color_speed="0"` map — flam3's own "symmetry xform", which shades without
 * recoloring — writes `symmetry="1"` and is correctly left out of rotational
 * animation, while every other speed keeps `animate` set.
 */
function colorSpeedAttrs(speed: number): string {
  return ` color_speed="${fmt(speed)}" symmetry="${fmt(1 - 2 * speed)}"`;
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
function variationAttrs(t: Transform): string {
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

/**
 * Frame the export like a camera fit: run a short seeded chaos probe and
 * take trimmed XY bounds (sparse flung points shouldn't set the frame — the
 * same rationale as `framing-bounds.ts`, deliberately re-derived here so the
 * codec stays self-contained). Falls back to flam3's classic
 * `center 0 0 / scale 240` for degenerate clouds.
 *
 * `symmetry` is the kaleidoscope the export actually EMITS, not the
 * document's — they differ only for a 4D one, which `encodeFlameFile` drops.
 * Framing the probe on what is written is what keeps the two in
 * agreement; for every w-free document the two are the same value, since the
 * caller's order is already `effectiveSymmetryOrder`'s, which is exactly what
 * `runChaosGame` would have clamped the document's to.
 */
function probeFraming(
  s: SceneSnapshot,
  symmetry: SymmetryParams,
): {
  centerX: number;
  centerY: number;
  scale: number;
} {
  const fallback = { centerX: 0, centerY: 0, scale: 240 };
  const result = runChaosGame(
    s.transforms,
    PROBE_POINTS,
    mulberry32(PROBE_SEED),
    s.finalTransform ?? null,
    symmetry,
  );
  if (result.count < 16) return fallback;

  const xs = new Float64Array(result.count);
  const ys = new Float64Array(result.count);
  for (let i = 0; i < result.count; i++) {
    xs[i] = result.positions[i * 3];
    ys[i] = result.positions[i * 3 + 1];
  }
  xs.sort();
  ys.sort();
  const lo = Math.floor(result.count * PROBE_TRIM);
  const hi = Math.min(
    result.count - 1,
    Math.ceil(result.count * (1 - PROBE_TRIM)),
  );
  const minX = xs[lo];
  const maxX = xs[hi];
  const minY = ys[lo];
  const maxY = ys[hi];
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (
    !Number.isFinite(spanX) ||
    !Number.isFinite(spanY) ||
    Math.max(spanX, spanY) < 1e-6
  ) {
    return fallback;
  }
  return {
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    scale: EXPORT_SIZE / (Math.max(spanX, spanY) * EXPORT_MARGIN),
  };
}

/** Whether the export writes this palette's entries verbatim: a 256-entry
 * ramp, which is a flam3 palette as it stands. */
function writesRampVerbatim(spec: PaletteSpec): spec is RampPalette {
  return (
    typeof spec !== "string" &&
    "kind" in spec &&
    spec.entries.length === RAMP_AUTHOR_ENTRIES
  );
}

/** The `palette_mode` attribute: `"linear"` only for a verbatim-written
 * linear ramp. Everything else is written as its own LUT, which every
 * renderer here reads nearest-entry — flam3's `"step"`. */
function exportPaletteMode(s: SceneSnapshot): "linear" | "step" {
  const spec = resolvePalette(s.flame.paletteId, s.customPalette);
  return writesRampVerbatim(spec) && spec.blend === "linear"
    ? "linear"
    : "step";
}

/** The 256-entry palette block: the scene's resolved gradient palette, or —
 * for the `"legacy"` per-transform mode, which has no gradient — the
 * per-transform hues laid out as equal blocks so each xform's `color` index
 * lands on its own hue. The block hues themselves come from `transformColors`,
 * so an authored `colorIndex` picks a block's hue exactly like it
 * does for the in-app legacy-palette render this file exports — independent
 * of the block BOUNDARIES below, which stay evenly spaced (they only need to
 * agree with the xform `color` attribute's own derived-spread fallback,
 * unchanged here). */
function paletteBlock(s: SceneSnapshot, transformCount: number): string {
  const spec = resolvePalette(s.flame.paletteId, s.customPalette);
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");

  // A 256-entry ramp IS a flam3 palette: write its entries verbatim (its
  // blend rides palette_mode, see exportPaletteMode) rather than the LUT,
  // which for a linear ramp holds the bin means, not the entries.
  const lut = writesRampVerbatim(spec)
    ? new Float32Array(spec.entries.flat())
    : buildPaletteLUT(spec);

  let hex = "";
  if (lut !== null) {
    for (let i = 0; i < 256; i++) {
      hex += byte(lut[i * 3]) + byte(lut[i * 3 + 1]) + byte(lut[i * 3 + 2]);
    }
  } else {
    const colors = transformColors(
      transformCount,
      s.transforms.map((t) => t.colorIndex),
    );
    for (let i = 0; i < 256; i++) {
      const c =
        colors[
          Math.min(transformCount - 1, Math.floor((i / 256) * transformCount))
        ];
      hex += byte(c[0]) + byte(c[1]) + byte(c[2]);
    }
  }

  const lines: string[] = [];
  for (let o = 0; o < hex.length; o += 96) {
    lines.push("      " + hex.slice(o, o + 96));
  }
  return `    <palette count="256" format="RGB">\n${lines.join("\n")}\n    </palette>`;
}

/**
 * Serialize a scene to flam3/Apophysis `.flame` XML — the system's XY
 * shadow (see the module doc). Kaleidoscope copies are baked into explicit
 * xforms exactly the way flam3's own symmetry macro would: composed into
 * `coefs` for affine maps, a `post` rotation for nonlinear ones (our
 * post-rotation applies to the variation output, which at `z = 0` is what
 * flam3's `post` does too). Returns the XML plus warnings for anything the
 * projection genuinely loses (z structure, 4D extensions, out-of-XY-plane
 * kaleidoscopes' rotations, any kaleidoscope twist).
 */
export function encodeFlameFile(
  s: SceneSnapshot,
  name: string,
  aspect = 1,
): FlameFileExport {
  const warnings = new Set<string>();
  const transforms = s.transforms;
  const n = transforms.length;
  // The system-level xaos gate (flam3's own `flam3_check_unity_chaos`
  // disabling): a chaos attribute is written at all only once some row is
  // non-trivial — see the precomputed `chaosAttrs` below and the module doc's
  // Xaos section.
  const hasChaos = systemHasChaos(transforms);

  // A 4D kaleidoscope (a w-plane) has no 3x3 to compose into
  // `coefs`, so it DROPS here rather than throwing — this exporter's whole
  // contract is a lossy XY projection that warns about what it loses (see
  // the 3D/4D flattening warnings just below), and refusing the export would
  // be the one place in the module that treats loss as fatal.
  // The scheduled-hybrid post-word has no flam3 equivalent (a schedule is
  // not expressible as xforms — the closest chi encoding needs depth-many
  // layered B copies): the export writes system A alone and says so, this
  // exporter's standing lossy-with-warnings contract. Keyed on the ONE
  // consumption domain so a dead block warns exactly as it renders: not at
  // all.
  // The depth lift (depth-lift.ts) is plot-time z/w offsets; flam3 plots
  // the xy plane, which is exactly the lift's unchanged shadow, so the file
  // renders the same image head-on and only the depth is lost. Its INFLATE
  // tilts (depth-inflate.ts) change the orbit itself into a genuinely 3D/4D
  // one flam3 cannot iterate, so the file holds the uninflated genome.
  const lift = resolveDepthLift(s.depthLift);
  if (lift.z !== 0 || lift.w !== 0) {
    warnings.add(
      "The depth lift has no .flame equivalent and was dropped — the file holds the flat image it lifts",
    );
  }
  if (lift.inflateZ !== 0 || lift.inflateW !== 0) {
    warnings.add(
      "Inflate has no .flame equivalent and was dropped — the file holds the uninflated genome",
    );
  }
  if (resolveScheduleDepth(s.schedule ?? null) > 0) {
    warnings.add(
      "The hybrid schedule (system B) has no .flame equivalent and was dropped — the file holds system A alone",
    );
  }
  // The sphere-inversion block has no flam3 mapping at all: a flame is an
  // IFS of 2D xforms, and an iterated sphere-inversion seed orbit is neither
  // an xform list nor a variation. The export writes the PRESERVED transform
  // system the block replaces in Surface and says so; import never produces
  // a block.
  if (s.sphereInversion !== undefined) {
    warnings.add(
      "The sphere-inversion scene has no .flame equivalent and was dropped — the file holds the preserved transform system",
    );
  }
  // A shape emitter (condensation) has no faithful flam3 equivalent either —
  // the lossy disc-emitter ≈ gaussian_blur idea is recorded in the epic's
  // brief and deliberately deferred — so an emitter transform exports as its
  // plain affine map (weight/color/chaos row intact, the stamp lost) under
  // the same lossy-with-warnings contract. Keyed on the ONE presence
  // predicate the engine and gates key on.
  if (systemHasEmitters(transforms)) {
    warnings.add(
      "A shape emitter (condensation) has no .flame equivalent — its transform was exported as a plain map",
    );
  }
  const requestedOrder = effectiveSymmetryOrder(s.symmetry.order, n);
  const drops4D = requestedOrder > 1 && planeHasW(s.symmetry.plane);
  const order = drops4D ? 1 : requestedOrder;
  if (drops4D) {
    warnings.add("A 4D kaleidoscope cannot be projected and was dropped");
  } else if (order > 1 && s.symmetry.plane !== "xy") {
    warnings.add(
      "Kaleidoscope outside the XY plane exports as its flat 2D shadow",
    );
  }
  // A twist turns each copy in the plane's orthogonal complement too — for
  // every w-free plane that complement mixes w, so no 2D xform can carry it
  // The in-plane copies still export above; only the second
  // rotation is lost, and when the whole kaleidoscope drops (`drops4D`) the
  // twist rides that warning instead of adding a second one.
  if (!drops4D && order > 1 && (s.symmetry.twist ?? 0) !== 0) {
    warnings.add(
      "The kaleidoscope's twist (a 4D double rotation) cannot be projected and was dropped",
    );
  }

  const affines = transforms.map(composeAffine);
  const finalAffine = s.finalTransform ? composeAffine(s.finalTransform) : null;
  const allAffines = finalAffine === null ? affines : [...affines, finalAffine];
  if (allAffines.some((a) => a.m[6] !== 0 || a.m[7] !== 0 || a.t[2] !== 0)) {
    warnings.add("3D structure was flattened onto the XY plane");
  }
  if (
    transforms.some((t) => !isFlatTransform(t)) ||
    (s.finalTransform !== undefined && !isFlatTransform(s.finalTransform))
  ) {
    warnings.add("4D structure was flattened onto the XY plane");
  }

  // flam3 XML has no per-variation radius concept, so a fold's
  // minRadius/fixedRadius/boxLimit never gets a slot to write into (see
  // hasNonClassicFoldRadii and docs/flame-interop.md's "deliberate
  // deviation" section) — only worth a warning when the document's lengths
  // would actually render differently than the classic ones the file reads
  // back as.
  const transformsForFoldCheck =
    s.finalTransform !== undefined
      ? [...transforms, s.finalTransform]
      : transforms;
  if (
    transformsForFoldCheck.some((t) =>
      (t.variations ?? []).some(hasNonClassicFoldRadii),
    )
  ) {
    warnings.add(
      "A fold's custom minRadius/fixedRadius/boxLimit has no .flame equivalent and exports at the classic Mandelbox lengths",
    );
  }

  // Each base map's exported chaos ROW, computed ONCE and shared by every
  // kaleidoscope copy of that map: chi selection is over BASE maps (the
  // sector sweep that picks a copy is orthogonal to it), so a copy inherits
  // its base's row exactly as it inherits its weight. The row spans every
  // EMITTED xform in the same k-major/i-minor order they're pushed below, so
  // entry `k2*n + i2` is base map i2's resolved entry regardless of which
  // copy k2 it lands on — the column toward EVERY copy of base j carries base
  // j's entry verbatim, reproducing the base-level selection graph exactly
  // (sector choice already rides the split weights, same as the render).
  const chaosAttrs: string[] = hasChaos
    ? transforms.map((t) => {
        const row: number[] = [];
        for (let k2 = 0; k2 < order; k2++) {
          for (let i2 = 0; i2 < n; i2++) {
            row.push(resolveChaosEntry(t.chaos?.[i2]));
          }
        }
        return ` chaos="${row.map(fmt).join(" ")}"`;
      })
    : [];

  const xforms: string[] = [];
  for (let k = 0; k < order; k++) {
    const rot =
      k === 0
        ? null
        : symmetryRotation(s.symmetry.plane, (2 * Math.PI * k) / order);
    for (let i = 0; i < n; i++) {
      const t = transforms[i];
      const affine = affines[i];
      const merged = mergedVariations(t);
      const weight = t.weight ?? 1;
      // The map's RESOLVED palette slot and blend speed: what it
      // authors, else the same fallbacks the render resolves through
      // (`chaos-game.ts`'s `prepareChaosGame`), so the file always states
      // outright what we draw. Both key on the BASE map index `i`, never the
      // emitted xform count — every kaleidoscope copy below colors as the map
      // it copies, which is `flame.ts`'s `idx % baseTransformCount` invariant
      // expressed in flam3's vocabulary.
      const color = t.colorIndex ?? derivedColorIndex(i, n);
      const colorSpeed = t.colorSpeed ?? DEFAULT_COLOR_SPEED;
      // Plot opacity, flam3's own attribute and curve: written only below
      // 1 (flam3 reads an absent one as 1), and onto every copy of the map.
      const opacity =
        t.opacity !== undefined && t.opacity < 1
          ? ` opacity="${fmt(Math.max(0, t.opacity))}"`
          : "";

      let coefs: Coefs2D;
      let post = "";
      // The map's own post-affine (`Transform.post`, read back from a
      // nonlinear xform's post= on import), in flam3's spelling. An
      // affine-only map never carries one here: the import folded its post
      // into the coefficients exactly, and this loop's affine branch below
      // writes the rotation back the same way.
      const userPost: Coefs2D | null = t.post
        ? {
            a: t.post.m[0],
            b: t.post.m[3],
            c: t.post.m[1],
            d: t.post.m[4],
            e: t.post.t[0],
            f: t.post.t[1],
          }
        : null;
      // flam3 has ONE post= slot and ours must carry the copy's whole POST
      // stage — the copy rotation applied AFTER the user post, the engine
      // ordering (affine -> variations -> post -> rotation). Copy rotation
      // OUTER is what makes a flam3 render reproduce it: flam3 applies its
      // post after the variation sum, exactly where our stage sits.
      const rotCoefs: Coefs2D = {
        a: rot === null ? 1 : rot[0],
        b: rot === null ? 0 : rot[3],
        c: rot === null ? 0 : rot[1],
        d: rot === null ? 1 : rot[4],
        e: 0,
        f: 0,
      };
      if (rot === null) {
        coefs = affineToCoefs(affine.m, affine.t);
        if (userPost !== null) {
          // Copy 0: no rotation to compose — the map's own post is the
          // whole stage.
          post = ` post="${coefsAttr(userPost)}"`;
        }
      } else if (isAffineBlend(merged) && userPost === null) {
        // Affine map, no post: the copy's rotation composes into the
        // coefficients exactly (rotate the linear block and the
        // translation) — the cheapest spelling, unchanged.
        const m = mul3(rot, affine.m);
        const tx =
          rot[0] * affine.t[0] + rot[1] * affine.t[1] + rot[2] * affine.t[2];
        const ty =
          rot[3] * affine.t[0] + rot[4] * affine.t[1] + rot[5] * affine.t[2];
        coefs = affineToCoefs(m, [tx, ty]);
      } else {
        // Nonlinear map, or an affine map carrying a real post: the copy's
        // rotation can no longer fold into the coefficients (a post in the
        // way would flip the composition order), so the whole POST stage —
        // rotation composed over the user post — exports into flam3's one
        // post= slot.
        coefs = affineToCoefs(affine.m, affine.t);
        const stage =
          userPost !== null ? composeCoefs(rotCoefs, userPost) : rotCoefs;
        post = ` post="${coefsAttr(stage)}"`;
      }

      xforms.push(
        `    <xform weight="${fmt(weight)}" color="${fmt(color)}"` +
          `${colorSpeedAttrs(colorSpeed)}${opacity}` +
          `${hasChaos ? chaosAttrs[i] : ""}` +
          `${variationAttrs(t)} coefs="${coefsAttr(coefs)}"${post}/>`,
      );
    }
  }

  if (finalAffine !== null && s.finalTransform) {
    // The lens's color pair, RESOLVED (`resolveFinalColor`): an absent
    // speed is written as 0 — no recolor, what we draw — rather than left
    // off, which flam3 would read as its own default 0.5 and pull every
    // plotted point halfway toward this slot.
    const finalColor = resolveFinalColor(s.finalTransform);
    // The lens's own post-affine rides flam3's post= the same way a base
    // map's does (the lens never carries a copy rotation — symmetry does
    // not rotate the final transform — so its post is the whole stage).
    const lensPost: Coefs2D | null = s.finalTransform.post
      ? {
          a: s.finalTransform.post.m[0],
          b: s.finalTransform.post.m[3],
          c: s.finalTransform.post.m[1],
          d: s.finalTransform.post.m[4],
          e: s.finalTransform.post.t[0],
          f: s.finalTransform.post.t[1],
        }
      : null;
    xforms.push(
      `    <finalxform color="${fmt(finalColor.index)}"` +
        `${colorSpeedAttrs(finalColor.speed)}` +
        `${variationAttrs(s.finalTransform)}` +
        ` coefs="${coefsAttr(affineToCoefs(finalAffine.m, finalAffine.t))}"` +
        `${lensPost !== null ? ` post="${coefsAttr(lensPost)}"` : ""}/>`,
    );
  }

  // The header frames what the camera SHOWS when flam3 can show it (a
  // straight-on view of the z = 0 plane from −z — every imported genome's
  // pose, see flam3CameraFromPose); anything else re-fits the attractor from
  // the probe, as every export did before the camera was carried.
  const shown =
    s.camera !== undefined ? flam3CameraFromPose(s.camera, aspect) : null;
  if (s.camera !== undefined && shown === null) {
    warnings.add(
      "The view has no flam3 equivalent (flam3 draws the XY plane seen from −z) — framing re-fit",
    );
  }
  let header: Flam3Camera;
  if (shown !== null) {
    header = shown;
  } else {
    const framing = probeFraming(s, { ...s.symmetry, order });
    header = {
      width: EXPORT_SIZE,
      height: EXPORT_SIZE,
      centerX: framing.centerX,
      centerY: framing.centerY,
      pixelsPerUnit: Math.round(framing.scale * 100) / 100,
      rotateDeg: 0,
    };
  }
  const rotateAttr =
    fmt(header.rotateDeg) === "0" ? "" : `rotate="${fmt(header.rotateDeg)}" `;
  const flameAttrs =
    `name="${escapeXml(name)}" version="fractal-explorer" ` +
    `size="${header.width} ${header.height}" ` +
    `center="${fmt(header.centerX)} ${fmt(header.centerY)}" ` +
    `scale="${fmt(header.pixelsPerUnit)}" ` +
    rotateAttr +
    `background="0 0 0" ` +
    `brightness="${fmt(
      flam3BrightnessFromExposure(
        s.flame.exposure,
        s.flame.gamma,
        flam3FrameArea(header.width, header.height, header.pixelsPerUnit),
      ),
    )}" ` +
    `gamma="${fmt(s.flame.gamma)}" ` +
    `vibrancy="${fmt(s.flame.vibrancy)}" ` +
    // Always written: flam3 defaults an absent attribute to -1 (our classic
    // clip), but other renderers need not, so the file says which it is.
    `highlight_power="${fmt(s.flame.highlightPower ?? -1)}" ` +
    `supersample="${fmt(s.flame.supersample)}" ` +
    `estimator_radius="${fmt(s.flame.estimatorRadius)}" ` +
    `estimator_minimum="${fmt(s.flame.estimatorMinimumRadius)}" ` +
    `estimator_curve="${fmt(s.flame.estimatorCurve)}" ` +
    `palette_mode="${exportPaletteMode(s)}"`;

  const xml =
    `<flames name="${escapeXml(name)}">\n` +
    `  <flame ${flameAttrs}>\n` +
    `${xforms.join("\n")}\n` +
    `${paletteBlock(s, n)}\n` +
    `  </flame>\n` +
    `</flames>\n`;

  return { xml, warnings: [...warnings] };
}
