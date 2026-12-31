import {
  clampFromSource,
  VARIATION_WEIGHT_JITTER_HALF_RANGE,
  VARIATION_WEIGHT_CLAMP_MIN,
  VARIATION_WEIGHT_CLAMP_MAX,
  FOLD_RADIUS_JITTER_HALF_RANGE,
  FOLD_RADIUS_CLAMP_MAX,
  jitterWithinSpan,
} from "./mutate-ranges";
import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import type { Variation } from "../shape/types";
import {
  FLAM3_VARIATION_FLOORS,
  JULIA_POWER_FLOOR,
} from "../shape/variation-params";

/**
 * How each variation family's authored parameters are nudged, and the weight
 * rule every entry shares. The order of the arms is the order of the draws:
 * changing it is a jitter-rule change. A parameter the base lacks stays absent.
 */

/** Jitter a variation's weight: multiply the MAGNITUDE by a `U(1 ± halfRange)`
 * factor, clamp the magnitude to `[{@link VARIATION_WEIGHT_CLAMP_MIN},
 * {@link VARIATION_WEIGHT_CLAMP_MAX}]`, then reapply the original sign —
 * {@link jitterWScale}'s sign-preserving shape (`mutate-fields.ts`): a mutation
 * nudges how strongly a variation acts, never which side of zero it acts
 * from. For `weight >= 0` this is bit-identical to the old
 * plain-clamp behavior, so every positive-weight mutation stream is
 * unchanged. Exactly one {@link uniform} draw per call, as before, so the
 * fixed-seed golden-snapshot test's rng-draw count doesn't shift. */
export function jitterVariationWeight(
  rng: Rng,
  weight: number,
  spread: number,
): number {
  const magnitude = clampFromSource(
    Math.abs(weight) *
      uniform(
        rng,
        1 - VARIATION_WEIGHT_JITTER_HALF_RANGE * spread,
        1 + VARIATION_WEIGHT_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(weight),
    VARIATION_WEIGHT_CLAMP_MIN,
    VARIATION_WEIGHT_CLAMP_MAX,
  );
  return weight < 0 ? -magnitude : magnitude;
}

/**
 * Multiplicative, sign-preserving jitter for a julia-family power
 * (`julianPower`/`juliascopePower`): {@link jitterScaleAxis}'s shape — a
 * power's SIGN is shape (a negative power runs the spiral backwards, flam3's
 * own real-valued behavior), so a mutation nudges how many sectors fan out,
 * never which side of zero they fan on. Clamped at
 * {@link JULIA_POWER_FLOOR} in magnitude — imported, so a mutant can never
 * cross into the resolver's fallback domain — and at
 * {@link FOLD_RADIUS_CLAMP_MAX} for the repeated-re-mutation ceiling.
 */
function jitterJuliaPower(rng: Rng, value: number, spread: number): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(
        rng,
        1 - FOLD_RADIUS_JITTER_HALF_RANGE * spread,
        1 + FOLD_RADIUS_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(value),
    JULIA_POWER_FLOOR,
    FOLD_RADIUS_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/**
 * Additive jitter for a curl coefficient or a julia-family `dist`:
 * `U(-0.08, 0.08)`·spread, matching {@link BOX_LIMIT_JITTER}'s magnitude —
 * additive rather than multiplicative (unlike the radii and the power
 * above) so a deliberate 0 can still move under a mutation instead of
 * multiplying to a permanent 0. Both `dist = 0` (a unit ring) and `c1 = 0`
 * (a pure c2 term) are legitimate authored shapes the resolvers keep, and
 * the clamp bounds are the same repeated-re-mutation ceiling ±
 * {@link FOLD_RADIUS_CLAMP_MAX}.
 */
const CURL_COEFFICIENT_JITTER = 0.08;

function jitterVariationCoefficient(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return jitterWithinSpan(
    rng,
    value,
    CURL_COEFFICIENT_JITTER * spread,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/** The exact-flam3 additions use their editor/flam3 authoring domains rather
 * than curl's older repeated-mutation ceiling. */
const BIPOLAR_SHIFT_CLAMP = 1;

const PDJ_COEFFICIENT_CLAMP = 3;

/** rectangles' cell size: the editor's authoring span. */
const RECTANGLES_SIZE_CLAMP = 2;

/** flam3 batch 2, each its editor span: rings2_val follows flam3's
 * `[0, 2]` randomizer (mirrored — the band width squares the sign away),
 * the two angles (quarter turns) flam3's `[-1, 1]`, and perspective's
 * distance spans flam3's `[1, 3]` randomizer with room either side. */
const RINGS2_VAL_CLAMP = 2;

const BATCH2_ANGLE_CLAMP = 1;

const PERSPECTIVE_DIST_CLAMP = 4;

/** flam3 batch 3, super_shape — the Electric Sheep corpus's spans (m up to
 * 10, n1 up to 40, n2/n3 up to ~34, holes up to ~4.3) with the editor's
 * rounding; rnd clamps to [0, 1], flam3's parser clamp. */
const SUPER_SHAPE_M_CLAMP = 12;

const SUPER_SHAPE_EXPONENT_CLAMP = 40;

const SUPER_SHAPE_HOLES_CLAMP = 4;

/** flam3 batch 5, each its editor span, from the Electric Sheep corpus:
 * parabola amplitudes and waves2 scales up to ~1.5, waves2 frequencies to
 * 22.5, disc2 rot to ~4.2; disc2 twist spans past ±2π so both of flam3's
 * precalc branches stay reachable. */
const PARABOLA_AMPLITUDE_CLAMP = 2;

const WAVES2_SCALE_CLAMP = 2;

const WAVES2_FREQ_CLAMP = 25;

const DISC2_ROT_CLAMP = 5;

const DISC2_TWIST_CLAMP = 7;

function jitterExactFlam3Coefficient(
  rng: Rng,
  value: number,
  spread: number,
  limit: number,
  floor = -limit,
): number {
  return clampFromSource(
    value +
      uniform(
        rng,
        -CURL_COEFFICIENT_JITTER * spread,
        CURL_COEFFICIENT_JITTER * spread,
      ),
    value,
    floor,
    limit,
  );
}

/**
 * Jitter one parametric variation entry: `weight` always moves (the
 * unchanged rule, same as every other type), and each of the family's own
 * parameters that is already PRESENT on `v` is nudged — the powers through
 * {@link jitterJuliaPower}'s sign-preserving shape, the dist/c1/c2
 * coefficients, bipolar shift, and PDJ coefficients through
 * {@link jitterVariationCoefficient}'s additive one.
 * An absent parameter ALWAYS stays absent — a mutation never materializes
 * one, `wildcard` included. The fold-radii arm's exact verdict one feature
 * over: a mutation grid must stay a grid of the system you brought it, so a
 * cell may perturb a parameter the author already carries but must never
 * invent shape parameters the base system never had. The entry is COPIED
 * rather than rebuilt ({@link jitterVariationEntry}'s standing rule), so a
 * field this function has no rule for rides through untouched.
 */
export function jitterParametricVariationEntry(
  rng: Rng,
  v: Variation,
  spread: number,
): Variation {
  const result: Variation = {
    ...v,
    weight: jitterVariationWeight(rng, v.weight, spread),
  };
  if (v.curlC1 !== undefined) {
    result.curlC1 = jitterVariationCoefficient(rng, v.curlC1, spread);
  }
  if (v.curlC2 !== undefined) {
    result.curlC2 = jitterVariationCoefficient(rng, v.curlC2, spread);
  }
  if (v.bipolarShift !== undefined) {
    result.bipolarShift = jitterExactFlam3Coefficient(
      rng,
      v.bipolarShift,
      spread,
      BIPOLAR_SHIFT_CLAMP,
    );
  }
  if (v.pdjA !== undefined) {
    result.pdjA = jitterExactFlam3Coefficient(
      rng,
      v.pdjA,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjB !== undefined) {
    result.pdjB = jitterExactFlam3Coefficient(
      rng,
      v.pdjB,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjC !== undefined) {
    result.pdjC = jitterExactFlam3Coefficient(
      rng,
      v.pdjC,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjD !== undefined) {
    result.pdjD = jitterExactFlam3Coefficient(
      rng,
      v.pdjD,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.rectanglesX !== undefined) {
    result.rectanglesX = jitterExactFlam3Coefficient(
      rng,
      v.rectanglesX,
      spread,
      RECTANGLES_SIZE_CLAMP,
    );
  }
  if (v.rectanglesY !== undefined) {
    result.rectanglesY = jitterExactFlam3Coefficient(
      rng,
      v.rectanglesY,
      spread,
      RECTANGLES_SIZE_CLAMP,
    );
  }
  if (v.rings2Val !== undefined) {
    result.rings2Val = jitterExactFlam3Coefficient(
      rng,
      v.rings2Val,
      spread,
      RINGS2_VAL_CLAMP,
    );
  }
  if (v.radialBlurAngle !== undefined) {
    result.radialBlurAngle = jitterExactFlam3Coefficient(
      rng,
      v.radialBlurAngle,
      spread,
      BATCH2_ANGLE_CLAMP,
    );
  }
  if (v.perspectiveAngle !== undefined) {
    result.perspectiveAngle = jitterExactFlam3Coefficient(
      rng,
      v.perspectiveAngle,
      spread,
      BATCH2_ANGLE_CLAMP,
    );
  }
  if (v.perspectiveDist !== undefined) {
    result.perspectiveDist = jitterExactFlam3Coefficient(
      rng,
      v.perspectiveDist,
      spread,
      PERSPECTIVE_DIST_CLAMP,
    );
  }
  if (v.superShapeRnd !== undefined) {
    result.superShapeRnd = jitterExactFlam3Coefficient(
      rng,
      v.superShapeRnd,
      spread,
      1,
      0,
    );
  }
  if (v.superShapeM !== undefined) {
    result.superShapeM = jitterExactFlam3Coefficient(
      rng,
      v.superShapeM,
      spread,
      SUPER_SHAPE_M_CLAMP,
      FLAM3_VARIATION_FLOORS.superShapeM,
    );
  }
  if (v.superShapeN1 !== undefined) {
    result.superShapeN1 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN1,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
      FLAM3_VARIATION_FLOORS.superShapeN1,
    );
  }
  if (v.superShapeN2 !== undefined) {
    result.superShapeN2 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN2,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
      FLAM3_VARIATION_FLOORS.superShapeN2,
    );
  }
  if (v.superShapeN3 !== undefined) {
    result.superShapeN3 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN3,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
      FLAM3_VARIATION_FLOORS.superShapeN3,
    );
  }
  if (v.superShapeHoles !== undefined) {
    result.superShapeHoles = jitterExactFlam3Coefficient(
      rng,
      v.superShapeHoles,
      spread,
      SUPER_SHAPE_HOLES_CLAMP,
      FLAM3_VARIATION_FLOORS.superShapeHoles,
    );
  }
  if (v.parabolaHeight !== undefined) {
    result.parabolaHeight = jitterExactFlam3Coefficient(
      rng,
      v.parabolaHeight,
      spread,
      PARABOLA_AMPLITUDE_CLAMP,
    );
  }
  if (v.parabolaWidth !== undefined) {
    result.parabolaWidth = jitterExactFlam3Coefficient(
      rng,
      v.parabolaWidth,
      spread,
      PARABOLA_AMPLITUDE_CLAMP,
    );
  }
  if (v.waves2ScaleX !== undefined) {
    result.waves2ScaleX = jitterExactFlam3Coefficient(
      rng,
      v.waves2ScaleX,
      spread,
      WAVES2_SCALE_CLAMP,
    );
  }
  if (v.waves2ScaleY !== undefined) {
    result.waves2ScaleY = jitterExactFlam3Coefficient(
      rng,
      v.waves2ScaleY,
      spread,
      WAVES2_SCALE_CLAMP,
    );
  }
  if (v.waves2FreqX !== undefined) {
    result.waves2FreqX = jitterExactFlam3Coefficient(
      rng,
      v.waves2FreqX,
      spread,
      WAVES2_FREQ_CLAMP,
    );
  }
  if (v.waves2FreqY !== undefined) {
    result.waves2FreqY = jitterExactFlam3Coefficient(
      rng,
      v.waves2FreqY,
      spread,
      WAVES2_FREQ_CLAMP,
    );
  }
  if (v.disc2Rot !== undefined) {
    result.disc2Rot = jitterExactFlam3Coefficient(
      rng,
      v.disc2Rot,
      spread,
      DISC2_ROT_CLAMP,
    );
  }
  if (v.disc2Twist !== undefined) {
    result.disc2Twist = jitterExactFlam3Coefficient(
      rng,
      v.disc2Twist,
      spread,
      DISC2_TWIST_CLAMP,
    );
  }
  if (v.flowerPetals !== undefined) {
    result.flowerPetals = jitterExactFlam3Coefficient(
      rng,
      v.flowerPetals,
      spread,
      12,
      FLAM3_VARIATION_FLOORS.flowerPetals,
    );
  }
  if (v.flowerHoles !== undefined) {
    result.flowerHoles = jitterExactFlam3Coefficient(
      rng,
      v.flowerHoles,
      spread,
      4,
      FLAM3_VARIATION_FLOORS.flowerHoles,
    );
  }
  if (v.blobLow !== undefined) {
    result.blobLow = jitterExactFlam3Coefficient(
      rng,
      v.blobLow,
      spread,
      2,
      FLAM3_VARIATION_FLOORS.blobLow,
    );
  }
  if (v.blobHigh !== undefined) {
    result.blobHigh = jitterExactFlam3Coefficient(
      rng,
      v.blobHigh,
      spread,
      2,
      FLAM3_VARIATION_FLOORS.blobHigh,
    );
  }
  if (v.blobWaves !== undefined) {
    result.blobWaves = jitterExactFlam3Coefficient(
      rng,
      v.blobWaves,
      spread,
      16,
      FLAM3_VARIATION_FLOORS.blobWaves,
    );
  }
  if (v.ngonSides !== undefined) {
    result.ngonSides = jitterExactFlam3Coefficient(
      rng,
      v.ngonSides,
      spread,
      16,
      FLAM3_VARIATION_FLOORS.ngonSides,
    );
  }
  if (v.ngonPower !== undefined) {
    result.ngonPower = jitterExactFlam3Coefficient(
      rng,
      v.ngonPower,
      spread,
      4,
      FLAM3_VARIATION_FLOORS.ngonPower,
    );
  }
  if (v.ngonCorners !== undefined) {
    result.ngonCorners = jitterExactFlam3Coefficient(
      rng,
      v.ngonCorners,
      spread,
      9,
      FLAM3_VARIATION_FLOORS.ngonCorners,
    );
  }
  if (v.ngonCircle !== undefined) {
    result.ngonCircle = jitterExactFlam3Coefficient(
      rng,
      v.ngonCircle,
      spread,
      5,
      FLAM3_VARIATION_FLOORS.ngonCircle,
    );
  }
  if (v.fan2X !== undefined) {
    result.fan2X = jitterExactFlam3Coefficient(rng, v.fan2X, spread, 2);
  }
  if (v.fan2Y !== undefined) {
    result.fan2Y = jitterExactFlam3Coefficient(rng, v.fan2Y, spread, 10);
  }
  if (v.pieSlices !== undefined) {
    result.pieSlices = jitterExactFlam3Coefficient(
      rng,
      v.pieSlices,
      spread,
      12,
      FLAM3_VARIATION_FLOORS.pieSlices,
    );
  }
  if (v.pieRotation !== undefined) {
    result.pieRotation = jitterExactFlam3Coefficient(
      rng,
      v.pieRotation,
      spread,
      7,
    );
  }
  if (v.pieThickness !== undefined) {
    result.pieThickness = jitterExactFlam3Coefficient(
      rng,
      v.pieThickness,
      spread,
      1,
      0,
    );
  }
  // flam3 batch 6, each to its editor span (the corpus's own ranges sit
  // inside: eccentricity [0, 1], holes [0, 3], split sizes to ~3, bent2
  // factors to ~1.5, wedge_sph angle [0, π], hole ±0.5, count 1..5).
  if (v.conicEccentricity !== undefined) {
    result.conicEccentricity = jitterExactFlam3Coefficient(
      rng,
      v.conicEccentricity,
      spread,
      2,
      FLAM3_VARIATION_FLOORS.conicEccentricity,
    );
  }
  if (v.conicHoles !== undefined) {
    result.conicHoles = jitterExactFlam3Coefficient(
      rng,
      v.conicHoles,
      spread,
      4,
      FLAM3_VARIATION_FLOORS.conicHoles,
    );
  }
  if (v.splitXSize !== undefined) {
    result.splitXSize = jitterExactFlam3Coefficient(
      rng,
      v.splitXSize,
      spread,
      3,
    );
  }
  if (v.splitYSize !== undefined) {
    result.splitYSize = jitterExactFlam3Coefficient(
      rng,
      v.splitYSize,
      spread,
      3,
    );
  }
  if (v.bent2X !== undefined) {
    result.bent2X = jitterExactFlam3Coefficient(rng, v.bent2X, spread, 2);
  }
  if (v.bent2Y !== undefined) {
    result.bent2Y = jitterExactFlam3Coefficient(rng, v.bent2Y, spread, 2);
  }
  if (v.wedgeSphAngle !== undefined) {
    result.wedgeSphAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphAngle,
      spread,
      4,
    );
  }
  if (v.wedgeSphHole !== undefined) {
    result.wedgeSphHole = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphHole,
      spread,
      1,
    );
  }
  if (v.wedgeSphCount !== undefined) {
    result.wedgeSphCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphCount,
      spread,
      8,
    );
  }
  if (v.wedgeSphSwirl !== undefined) {
    result.wedgeSphSwirl = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphSwirl,
      spread,
      2,
    );
  }
  // flam3 batch 9, each to its editor span (the corpus's own ranges sit
  // inside — see ui.ts's PARAMETRIC_PARAM_BOUNDS).
  if (v.cellSize !== undefined) {
    result.cellSize = jitterExactFlam3Coefficient(
      rng,
      v.cellSize,
      spread,
      3,
      0,
    );
  }
  if (v.escherBeta !== undefined) {
    result.escherBeta = jitterExactFlam3Coefficient(
      rng,
      v.escherBeta,
      spread,
      3.2,
    );
  }
  if (v.modulusX !== undefined) {
    result.modulusX = jitterExactFlam3Coefficient(rng, v.modulusX, spread, 1);
  }
  if (v.modulusY !== undefined) {
    result.modulusY = jitterExactFlam3Coefficient(rng, v.modulusY, spread, 1);
  }
  if (v.splitsX !== undefined) {
    result.splitsX = jitterExactFlam3Coefficient(rng, v.splitsX, spread, 2);
  }
  if (v.splitsY !== undefined) {
    result.splitsY = jitterExactFlam3Coefficient(rng, v.splitsY, spread, 2);
  }
  if (v.stripesSpace !== undefined) {
    result.stripesSpace = jitterExactFlam3Coefficient(
      rng,
      v.stripesSpace,
      spread,
      1,
      0,
    );
  }
  if (v.stripesWarp !== undefined) {
    result.stripesWarp = jitterExactFlam3Coefficient(
      rng,
      v.stripesWarp,
      spread,
      5,
    );
  }
  if (v.whorlInside !== undefined) {
    result.whorlInside = jitterExactFlam3Coefficient(
      rng,
      v.whorlInside,
      spread,
      1,
    );
  }
  if (v.whorlOutside !== undefined) {
    result.whorlOutside = jitterExactFlam3Coefficient(
      rng,
      v.whorlOutside,
      spread,
      1,
    );
  }
  if (v.fluxSpread !== undefined) {
    result.fluxSpread = jitterExactFlam3Coefficient(
      rng,
      v.fluxSpread,
      spread,
      1,
      0,
    );
  }
  // flam3 batch 10, each to its editor span (ui.ts's PARAMETRIC_PARAM_BOUNDS).
  if (v.cpowR !== undefined) {
    result.cpowR = jitterExactFlam3Coefficient(rng, v.cpowR, spread, 3);
  }
  if (v.cpowI !== undefined) {
    result.cpowI = jitterExactFlam3Coefficient(rng, v.cpowI, spread, 1);
  }
  if (v.cpowPower !== undefined) {
    result.cpowPower = jitterExactFlam3Coefficient(rng, v.cpowPower, spread, 6);
  }
  if (v.curveXAmp !== undefined) {
    result.curveXAmp = jitterExactFlam3Coefficient(rng, v.curveXAmp, spread, 3);
  }
  if (v.curveYAmp !== undefined) {
    result.curveYAmp = jitterExactFlam3Coefficient(rng, v.curveYAmp, spread, 3);
  }
  if (v.curveXLength !== undefined) {
    result.curveXLength = jitterExactFlam3Coefficient(
      rng,
      v.curveXLength,
      spread,
      3,
      0,
    );
  }
  if (v.curveYLength !== undefined) {
    result.curveYLength = jitterExactFlam3Coefficient(
      rng,
      v.curveYLength,
      spread,
      3,
      0,
    );
  }
  if (v.lazysusanSpace !== undefined) {
    result.lazysusanSpace = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanSpace,
      spread,
      2,
    );
  }
  if (v.lazysusanTwist !== undefined) {
    result.lazysusanTwist = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanTwist,
      spread,
      2,
    );
  }
  if (v.lazysusanSpin !== undefined) {
    result.lazysusanSpin = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanSpin,
      spread,
      3.2,
    );
  }
  if (v.lazysusanX !== undefined) {
    result.lazysusanX = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanX,
      spread,
      2,
    );
  }
  if (v.lazysusanY !== undefined) {
    result.lazysusanY = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanY,
      spread,
      2,
    );
  }
  if (v.oscilloscopeSeparation !== undefined) {
    result.oscilloscopeSeparation = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeSeparation,
      spread,
      2,
      0,
    );
  }
  if (v.oscilloscopeFrequency !== undefined) {
    result.oscilloscopeFrequency = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeFrequency,
      spread,
      3.2,
    );
  }
  if (v.oscilloscopeAmplitude !== undefined) {
    result.oscilloscopeAmplitude = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeAmplitude,
      spread,
      3,
      0,
    );
  }
  if (v.oscilloscopeDamping !== undefined) {
    result.oscilloscopeDamping = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeDamping,
      spread,
      1,
      0,
    );
  }
  if (v.popcorn2X !== undefined) {
    result.popcorn2X = jitterExactFlam3Coefficient(
      rng,
      v.popcorn2X,
      spread,
      0.5,
    );
  }
  if (v.popcorn2Y !== undefined) {
    result.popcorn2Y = jitterExactFlam3Coefficient(
      rng,
      v.popcorn2Y,
      spread,
      0.5,
    );
  }
  if (v.popcorn2C !== undefined) {
    result.popcorn2C = jitterExactFlam3Coefficient(rng, v.popcorn2C, spread, 5);
  }
  if (v.separationX !== undefined) {
    result.separationX = jitterExactFlam3Coefficient(
      rng,
      v.separationX,
      spread,
      2,
    );
  }
  if (v.separationXInside !== undefined) {
    result.separationXInside = jitterExactFlam3Coefficient(
      rng,
      v.separationXInside,
      spread,
      2,
    );
  }
  if (v.separationY !== undefined) {
    result.separationY = jitterExactFlam3Coefficient(
      rng,
      v.separationY,
      spread,
      2,
    );
  }
  if (v.separationYInside !== undefined) {
    result.separationYInside = jitterExactFlam3Coefficient(
      rng,
      v.separationYInside,
      spread,
      2,
    );
  }
  if (v.wedgeAngle !== undefined) {
    result.wedgeAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeAngle,
      spread,
      3.2,
    );
  }
  if (v.wedgeHole !== undefined) {
    result.wedgeHole = jitterExactFlam3Coefficient(rng, v.wedgeHole, spread, 1);
  }
  if (v.wedgeCount !== undefined) {
    result.wedgeCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeCount,
      spread,
      8,
    );
  }
  if (v.wedgeSwirl !== undefined) {
    result.wedgeSwirl = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSwirl,
      spread,
      2,
    );
  }
  if (v.wedgeJuliaPower !== undefined) {
    result.wedgeJuliaPower = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaPower,
      spread,
      8,
    );
  }
  if (v.wedgeJuliaDist !== undefined) {
    result.wedgeJuliaDist = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaDist,
      spread,
      3,
    );
  }
  if (v.wedgeJuliaCount !== undefined) {
    result.wedgeJuliaCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaCount,
      spread,
      8,
    );
  }
  if (v.wedgeJuliaAngle !== undefined) {
    result.wedgeJuliaAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaAngle,
      spread,
      3.2,
    );
  }
  if (v.augerFreq !== undefined) {
    result.augerFreq = jitterExactFlam3Coefficient(rng, v.augerFreq, spread, 6);
  }
  if (v.augerWeight !== undefined) {
    result.augerWeight = jitterExactFlam3Coefficient(
      rng,
      v.augerWeight,
      spread,
      1,
    );
  }
  if (v.augerSym !== undefined) {
    result.augerSym = jitterExactFlam3Coefficient(rng, v.augerSym, spread, 1);
  }
  if (v.augerScale !== undefined) {
    result.augerScale = jitterExactFlam3Coefficient(
      rng,
      v.augerScale,
      spread,
      1,
    );
  }
  if (v.mobiusReA !== undefined) {
    result.mobiusReA = jitterExactFlam3Coefficient(rng, v.mobiusReA, spread, 1);
  }
  if (v.mobiusImA !== undefined) {
    result.mobiusImA = jitterExactFlam3Coefficient(rng, v.mobiusImA, spread, 1);
  }
  if (v.mobiusReB !== undefined) {
    result.mobiusReB = jitterExactFlam3Coefficient(rng, v.mobiusReB, spread, 1);
  }
  if (v.mobiusImB !== undefined) {
    result.mobiusImB = jitterExactFlam3Coefficient(rng, v.mobiusImB, spread, 1);
  }
  if (v.mobiusReC !== undefined) {
    result.mobiusReC = jitterExactFlam3Coefficient(rng, v.mobiusReC, spread, 1);
  }
  if (v.mobiusImC !== undefined) {
    result.mobiusImC = jitterExactFlam3Coefficient(rng, v.mobiusImC, spread, 1);
  }
  if (v.mobiusReD !== undefined) {
    result.mobiusReD = jitterExactFlam3Coefficient(rng, v.mobiusReD, spread, 1);
  }
  if (v.mobiusImD !== undefined) {
    result.mobiusImD = jitterExactFlam3Coefficient(rng, v.mobiusImD, spread, 1);
  }
  if (v.julianDist !== undefined) {
    result.julianDist = jitterVariationCoefficient(rng, v.julianDist, spread);
  }
  if (v.juliascopeDist !== undefined) {
    result.juliascopeDist = jitterVariationCoefficient(
      rng,
      v.juliascopeDist,
      spread,
    );
  }
  if (v.julianPower !== undefined) {
    result.julianPower = jitterJuliaPower(rng, v.julianPower, spread);
  }
  if (v.juliascopePower !== undefined) {
    result.juliascopePower = jitterJuliaPower(rng, v.juliascopePower, spread);
  }
  return result;
}
