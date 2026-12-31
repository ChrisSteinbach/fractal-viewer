/** Authoring domains for variation rows. Catalog examples stay preview-only. */
import type { Transform, Variation, VariationType } from "../shape/types";
import {
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_CURL_PARAMS,
  CLASSIC_JULIA_PARAMS,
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
  FLAM3_VARIATION_FLOORS,
} from "../shape/variation-params";
import {
  CLASSIC_FOLD_RADII,
  isFoldVariationType,
} from "../shape/variation-folds";

/** The fold family's three authored lengths. */
type FoldRadiusKey = "minRadius" | "fixedRadius" | "boxLimit";

/**
 * Which of the three lengths each fold actually READS. A box fold has no
 * sphere and a sphere fold has no wall, and a sweep measured exactly that:
 * "a box-fold link's mR/fR are inert, so a per-variation schema hands
 * boxfold two fields it cannot use". Handing them to the user anyway would
 * be worse than handing them nothing — a control that does not move the
 * picture teaches that the group does not work.
 */
const FOLD_RADIUS_FIELDS: Record<
  "boxfold" | "spherefold" | "mandelbox",
  FoldRadiusKey[]
> = {
  boxfold: ["boxLimit"],
  spherefold: ["minRadius", "fixedRadius"],
  mandelbox: ["minRadius", "fixedRadius", "boxLimit"],
};

const FOLD_RADIUS_LABELS: Record<FoldRadiusKey, string> = {
  minRadius: "Min radius",
  fixedRadius: "Fixed radius",
  boxLimit: "Box limit",
};

/**
 * Fold-length slider bounds. The two SPHERE radii are lengths in the fold's
 * own u-space, floored well above `variations.ts`'s relative domain floor —
 * the magnification is `fR²/mR²`, so the bottom of this range is already a
 * 22500x fold and nothing below it is a picture. The BOX wall floors at 0
 * instead, which is a real authored fold rather than a degenerate one:
 * `2·clamp(t, 0, 0) − t = −t` is a point reflection (`resolveFoldRadii`
 * keeps it deliberately).
 *
 * The min-radius ceiling is NOT `FOLD_RADIUS_MAX`: the fold's domain is
 * `0 < mR <= fR`, so that slider's own max is the current fixed radius and
 * moves with it. Enforced in the row rather than left to
 * `resolveFoldRadii`'s clamp, so the readout never shows a length the
 * renderer is not using.
 */
const FOLD_RADIUS_MIN = 0.01;
const FOLD_RADIUS_MAX = 3;
const BOX_LIMIT_MIN = 0;
const BOX_LIMIT_MAX = 3;
const FOLD_RADIUS_STEP = 0.005;

type FieldKey = Exclude<keyof Variation, "type" | "weight">;
type VariationParamKey = Exclude<FieldKey, FoldRadiusKey>;

/**
 * Parameterized variations' authored fields, in row order per type — the
 * fold family's {@link FOLD_RADIUS_FIELDS} one feature over.
 */

const PARAMETRIC_FIELDS: Partial<
  Record<VariationType, readonly (readonly [VariationParamKey, string])[]>
> = {
  julian: [
    ["julianPower", "Power"],
    ["julianDist", "Dist"],
  ],
  juliascope: [
    ["juliascopePower", "Power"],
    ["juliascopeDist", "Dist"],
  ],
  curl: [
    ["curlC1", "C1"],
    ["curlC2", "C2"],
  ],
  bipolar: [["bipolarShift", "Shift"]],
  pdj: [
    ["pdjA", "A"],
    ["pdjB", "B"],
    ["pdjC", "C"],
    ["pdjD", "D"],
  ],
  rectangles: [
    ["rectanglesX", "Width"],
    ["rectanglesY", "Height"],
  ],
  rings2: [["rings2Val", "Value"]],
  radial_blur: [["radialBlurAngle", "Angle"]],
  perspective: [
    ["perspectiveAngle", "Angle"],
    ["perspectiveDist", "Distance"],
  ],
  super_shape: [
    ["superShapeRnd", "Randomness"],
    ["superShapeM", "Symmetry"],
    ["superShapeN1", "Exponent 1"],
    ["superShapeN2", "Exponent 2"],
    ["superShapeN3", "Exponent 3"],
    ["superShapeHoles", "Holes"],
  ],
  parabola: [
    ["parabolaHeight", "Height"],
    ["parabolaWidth", "Width"],
  ],
  waves2: [
    ["waves2ScaleX", "X scale"],
    ["waves2ScaleY", "Y scale"],
    ["waves2FreqX", "X frequency"],
    ["waves2FreqY", "Y frequency"],
  ],
  disc2: [
    ["disc2Rot", "Rotation"],
    ["disc2Twist", "Twist"],
  ],
  flower: [
    ["flowerPetals", "Petals"],
    ["flowerHoles", "Holes"],
  ],
  blob: [
    ["blobLow", "Low"],
    ["blobHigh", "High"],
    ["blobWaves", "Waves"],
  ],
  ngon: [
    ["ngonSides", "Sides"],
    ["ngonPower", "Power"],
    ["ngonCorners", "Corners"],
    ["ngonCircle", "Circle"],
  ],
  fan2: [
    ["fan2X", "X"],
    ["fan2Y", "Y"],
  ],
  pie: [
    ["pieSlices", "Slices"],
    ["pieRotation", "Rotation"],
    ["pieThickness", "Thickness"],
  ],
  conic: [
    ["conicEccentricity", "Eccentricity"],
    ["conicHoles", "Holes"],
  ],
  split: [
    ["splitXSize", "X size"],
    ["splitYSize", "Y size"],
  ],
  bent2: [
    ["bent2X", "X"],
    ["bent2Y", "Y"],
  ],
  wedge_sph: [
    ["wedgeSphAngle", "Angle"],
    ["wedgeSphHole", "Hole"],
    ["wedgeSphCount", "Count"],
    ["wedgeSphSwirl", "Swirl"],
  ],
  cell: [["cellSize", "Size"]],
  escher: [["escherBeta", "Beta"]],
  modulus: [
    ["modulusX", "X"],
    ["modulusY", "Y"],
  ],
  splits: [
    ["splitsX", "X"],
    ["splitsY", "Y"],
  ],
  stripes: [
    ["stripesSpace", "Space"],
    ["stripesWarp", "Warp"],
  ],
  whorl: [
    ["whorlInside", "Inside"],
    ["whorlOutside", "Outside"],
  ],
  flux: [["fluxSpread", "Spread"]],
  cpow: [
    ["cpowR", "Real"],
    ["cpowI", "Imaginary"],
    ["cpowPower", "Power"],
  ],
  curve: [
    ["curveXAmp", "X amp"],
    ["curveYAmp", "Y amp"],
    ["curveXLength", "X length"],
    ["curveYLength", "Y length"],
  ],
  lazysusan: [
    ["lazysusanSpace", "Space"],
    ["lazysusanTwist", "Twist"],
    ["lazysusanSpin", "Spin"],
    ["lazysusanX", "X"],
    ["lazysusanY", "Y"],
  ],
  oscilloscope: [
    ["oscilloscopeSeparation", "Separation"],
    ["oscilloscopeFrequency", "Frequency"],
    ["oscilloscopeAmplitude", "Amplitude"],
    ["oscilloscopeDamping", "Damping"],
  ],
  popcorn2: [
    ["popcorn2X", "X"],
    ["popcorn2Y", "Y"],
    ["popcorn2C", "C"],
  ],
  separation: [
    ["separationX", "X"],
    ["separationXInside", "X inside"],
    ["separationY", "Y"],
    ["separationYInside", "Y inside"],
  ],
  wedge: [
    ["wedgeAngle", "Angle"],
    ["wedgeHole", "Hole"],
    ["wedgeCount", "Count"],
    ["wedgeSwirl", "Swirl"],
  ],
  wedge_julia: [
    ["wedgeJuliaPower", "Power"],
    ["wedgeJuliaDist", "Dist"],
    ["wedgeJuliaCount", "Count"],
    ["wedgeJuliaAngle", "Angle"],
  ],
  auger: [
    ["augerFreq", "Freq"],
    ["augerWeight", "Weight"],
    ["augerSym", "Sym"],
    ["augerScale", "Scale"],
  ],
  mobius: [
    ["mobiusReA", "Re A"],
    ["mobiusImA", "Im A"],
    ["mobiusReB", "Re B"],
    ["mobiusImB", "Im B"],
    ["mobiusReC", "Re C"],
    ["mobiusImC", "Im C"],
    ["mobiusReD", "Re D"],
    ["mobiusImD", "Im D"],
  ],
};

function parameter(classic: number, min: number, max: number, step: number) {
  return { classic, min, max, step };
}

/**
 * Parametric-parameter slider bounds — the classic value each row's
 * write/remove rule compares against lives in
 * {@link PARAMETERS} below, imported from `variations.ts`
 * (the CLASSIC_JULIA_*, CLASSIC_CURL_*, CLASSIC_BIPOLAR_SHIFT and
 * CLASSIC_PDJ_PARAMS constants), never re-typed. The
 * powers span flam3's real-valued domain with its usual integer sweet spot
 * centered (negative power runs the spiral backwards, a legal flam3
 * authoring); the dist exponent and the curl coefficients span the values
 * that actually move the shape (the classic 1 / 1 / 0 sit inside
 * comfortably). Bipolar spans its one non-duplicated period `[-1, 1]`; PDJ
 * follows flam3's `[-3, 3]` coefficient randomizer; rectangles' cell size
 * spans `[-2, 2]` around flam3's unit default (0 passes the axis through,
 * negative mirrors the cell). Batch 2 follows flam3's randomizers: rings2's
 * value `[-2, 2]` (flam3 rolls `[0, 2]`; the band squares the sign away),
 * the radial-blur and perspective angles `[-1, 1]` quarter turns, and the
 * perspective distance `[-4, 4]` around flam3's rolled `[1, 3]`. Batch 3's
 * super_shape follows the Electric Sheep corpus: rnd `[0, 1]` (flam3's
 * parser clamp), m `[0, 12]`, the three exponents `[-2, 40]` and holes
 * `[-1, 4]`. Batch 5 follows the same corpus: parabola amplitudes and
 * waves2 scales `[-2, 2]`, waves2 frequencies `[-25, 25]`, disc2 rotation
 * `[-5, 5]` and twist `[-7, 7]` (past ±2π, flam3's precalc branch). Batch 4
 * likewise: flower petals `[0, 12]`/holes `[-1, 4]`, blob low/high `[-1, 2]`
 * and waves `[0, 16]`, ngon sides `[-4, 16]`/power `[-2, 4]`/corners
 * `[-6, 9]`/circle `[-1, 5]`, fan2 x `[-2, 2]`/y `[-10, 10]`, pie slices
 * `[-6, 12]`/rotation `[-7, 7]`/thickness `[0, 1]`. Batch 6 likewise:
 * conic eccentricity `[0, 2]` (the corpus spans `[0, 1]`; past 1 the pole
 * line opens)/holes `[-1, 4]`, split sizes `[-3, 3]`, bent2 factors
 * `[-2, 2]`, wedge_sph angle `[-4, 4]`/hole `[-1, 1]`/count `[-8, 8]`/swirl
 * `[-2, 2]`. Batch 9 follows the Electric Sheep corpus (measured
 * 2026-12-05, its observed span in brackets): cell size `[0, 3]`
 * (`[0.53, 2.49]`; 0 is the planar-zero edge), escher beta `[-3.2, 3.2]`
 * (one turn), modulus half-widths `[-1, 1]` (`[-1, 0.99]`), splits offsets
 * `[-2, 2]` (±1 only), stripes space `[0, 1]` and warp `[-5, 5]` (`[0,
 * 5]`), whorl twists `[-1, 1]` (`[0, 1]`), flux spread `[0, 1]` (`[0.5,
 * 1]`). Batch 10 likewise (2026-12-05): cpow real `[-3, 3]` (`[0.03,
 * 2.96]`)/imaginary `[-1, 1]` (±0.49)/power `[-6, 6]` (`[1, 4]`; 0 is the
 * planar-zero pole), curve amps `[-3, 3]` (±2.5)/lengths `[0, 3]` (`[1.01,
 * 3]`), lazysusan space/twist/x/y `[-2, 2]` (±2)/spin `[-3.2, 3.2]`,
 * oscilloscope separation `[0, 2]`/frequency `[-3.2, 3.2]`/amplitude `[0,
 * 3]` (`[1, 2.98]`)/damping `[0, 1]`, popcorn2 x/y `[-0.5, 0.5]` (`[0,
 * 0.2]`)/c `[-5, 5]` (`[0.02, 4.99]`), separation `[-2, 2]` (the corpus
 * writes none), wedge as wedge_sph's span but angle `[-3.2, 3.2]` and hole
 * `[-1, 1]` (±0.49), wedge_julia power/count `[-8, 8]` (`[2, 6]`, `[1,
 * 3]`)/dist `[-3, 3]` (1)/angle `[-3.2, 3.2]`, auger freq `[-6, 6]` (`[1,
 * 5]`)/weight, sym, scale `[-1, 1]`, mobius' eight `[-1, 1]` (±1). `step` is the Arrow
 * increment only — the exact-value companions keep PRECISION the domain,
 * never the step. An imported value outside these authoring bounds widens
 * its own row just far enough to remain visible and editable without clamp.
 */

const PARAMETERS: Record<VariationParamKey, ReturnType<typeof parameter>> = {
  julianPower: parameter(CLASSIC_JULIA_PARAMS.power, -12, 12, 0.05),
  julianDist: parameter(CLASSIC_JULIA_PARAMS.dist, -3, 3, 0.005),
  juliascopePower: parameter(CLASSIC_JULIA_PARAMS.power, -12, 12, 0.05),
  juliascopeDist: parameter(CLASSIC_JULIA_PARAMS.dist, -3, 3, 0.005),
  curlC1: parameter(CLASSIC_CURL_PARAMS.c1, -3, 3, 0.005),
  curlC2: parameter(CLASSIC_CURL_PARAMS.c2, -3, 3, 0.005),
  bipolarShift: parameter(CLASSIC_BIPOLAR_SHIFT, -1, 1, 0.005),
  pdjA: parameter(CLASSIC_PDJ_PARAMS.a, -3, 3, 0.005),
  pdjB: parameter(CLASSIC_PDJ_PARAMS.b, -3, 3, 0.005),
  pdjC: parameter(CLASSIC_PDJ_PARAMS.c, -3, 3, 0.005),
  pdjD: parameter(CLASSIC_PDJ_PARAMS.d, -3, 3, 0.005),
  rectanglesX: parameter(CLASSIC_RECTANGLES_PARAMS.x, -2, 2, 0.005),
  rectanglesY: parameter(CLASSIC_RECTANGLES_PARAMS.y, -2, 2, 0.005),
  rings2Val: parameter(CLASSIC_RINGS2_VAL, -2, 2, 0.005),
  radialBlurAngle: parameter(CLASSIC_RADIAL_BLUR_ANGLE, -1, 1, 0.005),
  perspectiveAngle: parameter(CLASSIC_PERSPECTIVE_ANGLE, -1, 1, 0.005),
  perspectiveDist: parameter(CLASSIC_PERSPECTIVE_DIST, -4, 4, 0.005),
  superShapeRnd: parameter(CLASSIC_SUPER_SHAPE_PARAMS.rnd, 0, 1, 0.005),
  superShapeM: parameter(
    CLASSIC_SUPER_SHAPE_PARAMS.m,
    FLAM3_VARIATION_FLOORS.superShapeM,
    12,
    0.005,
  ),
  superShapeN1: parameter(
    CLASSIC_SUPER_SHAPE_PARAMS.n1,
    FLAM3_VARIATION_FLOORS.superShapeN1,
    40,
    0.005,
  ),
  superShapeN2: parameter(
    CLASSIC_SUPER_SHAPE_PARAMS.n2,
    FLAM3_VARIATION_FLOORS.superShapeN2,
    40,
    0.005,
  ),
  superShapeN3: parameter(
    CLASSIC_SUPER_SHAPE_PARAMS.n3,
    FLAM3_VARIATION_FLOORS.superShapeN3,
    40,
    0.005,
  ),
  superShapeHoles: parameter(
    CLASSIC_SUPER_SHAPE_PARAMS.holes,
    FLAM3_VARIATION_FLOORS.superShapeHoles,
    4,
    0.005,
  ),
  parabolaHeight: parameter(CLASSIC_PARABOLA_PARAMS.height, -2, 2, 0.005),
  parabolaWidth: parameter(CLASSIC_PARABOLA_PARAMS.width, -2, 2, 0.005),
  waves2ScaleX: parameter(CLASSIC_WAVES2_PARAMS.scaleX, -2, 2, 0.005),
  waves2ScaleY: parameter(CLASSIC_WAVES2_PARAMS.scaleY, -2, 2, 0.005),
  waves2FreqX: parameter(CLASSIC_WAVES2_PARAMS.freqX, -25, 25, 0.005),
  waves2FreqY: parameter(CLASSIC_WAVES2_PARAMS.freqY, -25, 25, 0.005),
  disc2Rot: parameter(CLASSIC_DISC2_ROT, -5, 5, 0.005),
  disc2Twist: parameter(CLASSIC_DISC2_TWIST, -7, 7, 0.005),
  flowerPetals: parameter(
    CLASSIC_FLOWER_PARAMS.petals,
    FLAM3_VARIATION_FLOORS.flowerPetals,
    12,
    0.005,
  ),
  flowerHoles: parameter(
    CLASSIC_FLOWER_PARAMS.holes,
    FLAM3_VARIATION_FLOORS.flowerHoles,
    4,
    0.005,
  ),
  blobLow: parameter(
    CLASSIC_BLOB_PARAMS.low,
    FLAM3_VARIATION_FLOORS.blobLow,
    2,
    0.005,
  ),
  blobHigh: parameter(
    CLASSIC_BLOB_PARAMS.high,
    FLAM3_VARIATION_FLOORS.blobHigh,
    2,
    0.005,
  ),
  blobWaves: parameter(
    CLASSIC_BLOB_PARAMS.waves,
    FLAM3_VARIATION_FLOORS.blobWaves,
    16,
    0.005,
  ),
  ngonSides: parameter(
    CLASSIC_NGON_PARAMS.sides,
    FLAM3_VARIATION_FLOORS.ngonSides,
    16,
    0.005,
  ),
  ngonPower: parameter(
    CLASSIC_NGON_PARAMS.power,
    FLAM3_VARIATION_FLOORS.ngonPower,
    4,
    0.005,
  ),
  ngonCorners: parameter(
    CLASSIC_NGON_PARAMS.corners,
    FLAM3_VARIATION_FLOORS.ngonCorners,
    9,
    0.005,
  ),
  ngonCircle: parameter(
    CLASSIC_NGON_PARAMS.circle,
    FLAM3_VARIATION_FLOORS.ngonCircle,
    5,
    0.005,
  ),
  fan2X: parameter(CLASSIC_FAN2_PARAMS.x, -2, 2, 0.005),
  fan2Y: parameter(CLASSIC_FAN2_PARAMS.y, -10, 10, 0.005),
  pieSlices: parameter(
    CLASSIC_PIE_PARAMS.slices,
    FLAM3_VARIATION_FLOORS.pieSlices,
    12,
    0.005,
  ),
  pieRotation: parameter(CLASSIC_PIE_PARAMS.rotation, -7, 7, 0.005),
  pieThickness: parameter(CLASSIC_PIE_PARAMS.thickness, 0, 1, 0.005),
  conicEccentricity: parameter(
    CLASSIC_CONIC_PARAMS.eccentricity,
    FLAM3_VARIATION_FLOORS.conicEccentricity,
    2,
    0.005,
  ),
  conicHoles: parameter(
    CLASSIC_CONIC_PARAMS.holes,
    FLAM3_VARIATION_FLOORS.conicHoles,
    4,
    0.005,
  ),
  splitXSize: parameter(CLASSIC_SPLIT_PARAMS.xSize, -3, 3, 0.005),
  splitYSize: parameter(CLASSIC_SPLIT_PARAMS.ySize, -3, 3, 0.005),
  bent2X: parameter(CLASSIC_BENT2_PARAMS.x, -2, 2, 0.005),
  bent2Y: parameter(CLASSIC_BENT2_PARAMS.y, -2, 2, 0.005),
  wedgeSphAngle: parameter(CLASSIC_WEDGE_SPH_PARAMS.angle, -4, 4, 0.005),
  wedgeSphHole: parameter(CLASSIC_WEDGE_SPH_PARAMS.hole, -1, 1, 0.005),
  wedgeSphCount: parameter(CLASSIC_WEDGE_SPH_PARAMS.count, -8, 8, 0.005),
  wedgeSphSwirl: parameter(CLASSIC_WEDGE_SPH_PARAMS.swirl, -2, 2, 0.005),
  cellSize: parameter(CLASSIC_CELL_PARAMS.size, 0, 3, 0.005),
  escherBeta: parameter(CLASSIC_ESCHER_PARAMS.beta, -3.2, 3.2, 0.005),
  modulusX: parameter(CLASSIC_MODULUS_PARAMS.x, -1, 1, 0.005),
  modulusY: parameter(CLASSIC_MODULUS_PARAMS.y, -1, 1, 0.005),
  splitsX: parameter(CLASSIC_SPLITS_PARAMS.x, -2, 2, 0.005),
  splitsY: parameter(CLASSIC_SPLITS_PARAMS.y, -2, 2, 0.005),
  stripesSpace: parameter(CLASSIC_STRIPES_PARAMS.space, 0, 1, 0.005),
  stripesWarp: parameter(CLASSIC_STRIPES_PARAMS.warp, -5, 5, 0.005),
  whorlInside: parameter(CLASSIC_WHORL_PARAMS.inside, -1, 1, 0.005),
  whorlOutside: parameter(CLASSIC_WHORL_PARAMS.outside, -1, 1, 0.005),
  fluxSpread: parameter(CLASSIC_FLUX_PARAMS.spread, 0, 1, 0.005),
  cpowR: parameter(CLASSIC_CPOW_PARAMS.r, -3, 3, 0.005),
  cpowI: parameter(CLASSIC_CPOW_PARAMS.i, -1, 1, 0.005),
  cpowPower: parameter(CLASSIC_CPOW_PARAMS.power, -6, 6, 0.05),
  curveXAmp: parameter(CLASSIC_CURVE_PARAMS.xAmp, -3, 3, 0.005),
  curveYAmp: parameter(CLASSIC_CURVE_PARAMS.yAmp, -3, 3, 0.005),
  curveXLength: parameter(CLASSIC_CURVE_PARAMS.xLength, 0, 3, 0.005),
  curveYLength: parameter(CLASSIC_CURVE_PARAMS.yLength, 0, 3, 0.005),
  lazysusanSpace: parameter(CLASSIC_LAZYSUSAN_PARAMS.space, -2, 2, 0.005),
  lazysusanTwist: parameter(CLASSIC_LAZYSUSAN_PARAMS.twist, -2, 2, 0.005),
  lazysusanSpin: parameter(CLASSIC_LAZYSUSAN_PARAMS.spin, -3.2, 3.2, 0.005),
  lazysusanX: parameter(CLASSIC_LAZYSUSAN_PARAMS.x, -2, 2, 0.005),
  lazysusanY: parameter(CLASSIC_LAZYSUSAN_PARAMS.y, -2, 2, 0.005),
  oscilloscopeSeparation: parameter(
    CLASSIC_OSCILLOSCOPE_PARAMS.separation,
    0,
    2,
    0.005,
  ),
  oscilloscopeFrequency: parameter(
    CLASSIC_OSCILLOSCOPE_PARAMS.frequency,
    -3.2,
    3.2,
    0.005,
  ),
  oscilloscopeAmplitude: parameter(
    CLASSIC_OSCILLOSCOPE_PARAMS.amplitude,
    0,
    3,
    0.005,
  ),
  oscilloscopeDamping: parameter(
    CLASSIC_OSCILLOSCOPE_PARAMS.damping,
    0,
    1,
    0.005,
  ),
  popcorn2X: parameter(CLASSIC_POPCORN2_PARAMS.x, -0.5, 0.5, 0.001),
  popcorn2Y: parameter(CLASSIC_POPCORN2_PARAMS.y, -0.5, 0.5, 0.001),
  popcorn2C: parameter(CLASSIC_POPCORN2_PARAMS.c, -5, 5, 0.005),
  separationX: parameter(CLASSIC_SEPARATION_PARAMS.x, -2, 2, 0.005),
  separationXInside: parameter(CLASSIC_SEPARATION_PARAMS.xInside, -2, 2, 0.005),
  separationY: parameter(CLASSIC_SEPARATION_PARAMS.y, -2, 2, 0.005),
  separationYInside: parameter(CLASSIC_SEPARATION_PARAMS.yInside, -2, 2, 0.005),
  wedgeAngle: parameter(CLASSIC_WEDGE_PARAMS.angle, -3.2, 3.2, 0.005),
  wedgeHole: parameter(CLASSIC_WEDGE_PARAMS.hole, -1, 1, 0.005),
  wedgeCount: parameter(CLASSIC_WEDGE_PARAMS.count, -8, 8, 0.05),
  wedgeSwirl: parameter(CLASSIC_WEDGE_PARAMS.swirl, -2, 2, 0.005),
  wedgeJuliaPower: parameter(CLASSIC_WEDGE_JULIA_PARAMS.power, -8, 8, 0.05),
  wedgeJuliaDist: parameter(CLASSIC_WEDGE_JULIA_PARAMS.dist, -3, 3, 0.005),
  wedgeJuliaCount: parameter(CLASSIC_WEDGE_JULIA_PARAMS.count, -8, 8, 0.05),
  wedgeJuliaAngle: parameter(
    CLASSIC_WEDGE_JULIA_PARAMS.angle,
    -3.2,
    3.2,
    0.005,
  ),
  augerFreq: parameter(CLASSIC_AUGER_PARAMS.freq, -6, 6, 0.005),
  augerWeight: parameter(CLASSIC_AUGER_PARAMS.weight, -1, 1, 0.005),
  augerSym: parameter(CLASSIC_AUGER_PARAMS.sym, -1, 1, 0.005),
  augerScale: parameter(CLASSIC_AUGER_PARAMS.scale, -1, 1, 0.005),
  mobiusReA: parameter(CLASSIC_MOBIUS_PARAMS.reA, -1, 1, 0.005),
  mobiusImA: parameter(CLASSIC_MOBIUS_PARAMS.imA, -1, 1, 0.005),
  mobiusReB: parameter(CLASSIC_MOBIUS_PARAMS.reB, -1, 1, 0.005),
  mobiusImB: parameter(CLASSIC_MOBIUS_PARAMS.imB, -1, 1, 0.005),
  mobiusReC: parameter(CLASSIC_MOBIUS_PARAMS.reC, -1, 1, 0.005),
  mobiusImC: parameter(CLASSIC_MOBIUS_PARAMS.imC, -1, 1, 0.005),
  mobiusReD: parameter(CLASSIC_MOBIUS_PARAMS.reD, -1, 1, 0.005),
  mobiusImD: parameter(CLASSIC_MOBIUS_PARAMS.imD, -1, 1, 0.005),
};

export interface VariationField {
  key: FieldKey;
  label: string;
  classic: number;
  min: number;
  max: number;
  step: number;
}

export function variationFields(variation: Variation): VariationField[] {
  const { type } = variation;
  if (isFoldVariationType(type)) {
    return FOLD_RADIUS_FIELDS[type].map((key) => ({
      key,
      label: FOLD_RADIUS_LABELS[key],
      classic: CLASSIC_FOLD_RADII[key],
      min: key === "boxLimit" ? BOX_LIMIT_MIN : FOLD_RADIUS_MIN,
      max:
        key === "boxLimit"
          ? BOX_LIMIT_MAX
          : key === "minRadius"
            ? (variation.fixedRadius ?? CLASSIC_FOLD_RADII.fixedRadius)
            : FOLD_RADIUS_MAX,
      step: FOLD_RADIUS_STEP,
    }));
  }
  return (PARAMETRIC_FIELDS[type] ?? []).map(([key, label]) => {
    const spec = PARAMETERS[key];
    const value = variation[key] ?? spec.classic;
    return {
      key,
      label,
      ...spec,
      min: Math.min(spec.min, value),
      max: Math.max(spec.max, value),
    };
  });
}

/** Only an edited field gets authored. Returning to classic removes it. */
export function writeVariationField(
  variation: Variation,
  field: VariationField,
  value: number,
): void {
  if (value === field.classic) delete variation[field.key];
  else variation[field.key] = value;
}

// Even a field hidden on this formula belongs to the document. Refresh the
// draft after undo or a morph so the next unrelated edit cannot revert it.
const fieldKeys = Object.keys({
  ...CLASSIC_FOLD_RADII,
  ...PARAMETERS,
}) as FieldKey[];

export function sameVariationRows(
  a: readonly Variation[],
  b: readonly Variation[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (v, i) =>
        v.type === b[i].type && fieldKeys.every((key) => v[key] === b[i][key]),
    )
  );
}

/**
 * Display names for variation types whose identifier does not title-case into
 * readable English. Only types that need it appear here; everything else
 * falls through to {@link variationLabel}'s title-case, which is why the
 * existing names are untouched.
 */
const VARIATION_LABELS: Partial<Record<VariationType, string>> = {
  qsquare: "Quaternion square",
  bulb: "Mandelbulb power 8",
  pdj: "PDJ",
  gaussian_blur: "Gaussian blur",
  rings2: "Rings 2",
  radial_blur: "Radial blur",
  super_shape: "Super shape",
  waves2: "Waves 2",
  disc2: "Disc 2",
  secant2: "Secant 2",
  fan2: "Fan 2",
  pre_blur: "Pre blur",
  ngon: "N-gon",
  bent2: "Bent 2",
  wedge_sph: "Wedge sph",
  // flam3 batch 7: "Cos" alone would read as flam3's older `cosine` warp.
  exp: "Complex exp",
  log: "Complex log",
  sin: "Complex sin",
  cos: "Complex cos",
  tan: "Complex tan",
  sec: "Complex sec",
  csc: "Complex csc",
  cot: "Complex cot",
  sinh: "Complex sinh",
  cosh: "Complex cosh",
  tanh: "Complex tanh",
  sech: "Complex sech",
  csch: "Complex csch",
  coth: "Complex coth",
  polar2: "Polar 2",
};

/** Title-case a variation type for display, e.g. "handkerchief" → "Handkerchief". */
export function variationLabel(type: VariationType): string {
  return VARIATION_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

/** One "Var: …" line naming a transform's active variations, for the list row. */
export function variationSummary(t: Transform): string[] {
  const active = (t.variations ?? []).filter((v) => v.weight !== 0);
  if (active.length === 0) return [];
  return [`Var: ${active.map((v) => v.type).join(", ")}`];
}
