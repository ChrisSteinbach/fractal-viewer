import { lerpOptional } from "./morph-lerp";
import type { Variation } from "../shape/types";
import {
  SPHERE_FOLD_MIN_RADIUS,
  SPHERE_FOLD_FIXED_RADIUS,
  BOX_FOLD_LIMIT,
} from "../shape/variation-folds";
import {
  CLASSIC_JULIA_POWER,
  CLASSIC_JULIA_DIST,
  CLASSIC_CURL_C1,
  CLASSIC_CURL_C2,
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_PDJ_PARAMS,
  CLASSIC_RECTANGLES_PARAMS,
  CLASSIC_RINGS2_VAL,
  CLASSIC_RADIAL_BLUR_ANGLE,
  CLASSIC_PERSPECTIVE_ANGLE,
  CLASSIC_PERSPECTIVE_DIST,
  CLASSIC_SUPER_SHAPE_PARAMS,
  CLASSIC_PARABOLA_PARAMS,
  CLASSIC_WAVES2_PARAMS,
  CLASSIC_DISC2_ROT,
  CLASSIC_DISC2_TWIST,
  CLASSIC_FLOWER_PARAMS,
  CLASSIC_BLOB_PARAMS,
  CLASSIC_NGON_PARAMS,
  CLASSIC_FAN2_PARAMS,
  CLASSIC_PIE_PARAMS,
  CLASSIC_CONIC_PARAMS,
  CLASSIC_SPLIT_PARAMS,
  CLASSIC_BENT2_PARAMS,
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
} from "../shape/variation-params";

/**
 * The interpolation of every authored variation parameter: each through its
 * own classic value on the side that omits it. A new parameter is added here
 * and to {@link VariationInfo}.
 */

/** One type's pooled data: the summed weight plus whichever fold lengths and
 * authored variation parameters its entries carried — the shape
 * `morph-variations.ts` unions across both sides. */
export type VariationInfo = {
  weight: number;
  minRadius?: number;
  fixedRadius?: number;
  boxLimit?: number;
  julianPower?: number;
  julianDist?: number;
  juliascopePower?: number;
  juliascopeDist?: number;
  curlC1?: number;
  curlC2?: number;
  bipolarShift?: number;
  pdjA?: number;
  pdjB?: number;
  pdjC?: number;
  pdjD?: number;
  rectanglesX?: number;
  rectanglesY?: number;
  rings2Val?: number;
  radialBlurAngle?: number;
  perspectiveAngle?: number;
  perspectiveDist?: number;
  superShapeRnd?: number;
  superShapeM?: number;
  superShapeN1?: number;
  superShapeN2?: number;
  superShapeN3?: number;
  superShapeHoles?: number;
  parabolaHeight?: number;
  parabolaWidth?: number;
  waves2ScaleX?: number;
  waves2ScaleY?: number;
  waves2FreqX?: number;
  waves2FreqY?: number;
  disc2Rot?: number;
  disc2Twist?: number;
  flowerPetals?: number;
  flowerHoles?: number;
  blobLow?: number;
  blobHigh?: number;
  blobWaves?: number;
  ngonSides?: number;
  ngonPower?: number;
  ngonCorners?: number;
  ngonCircle?: number;
  fan2X?: number;
  fan2Y?: number;
  pieSlices?: number;
  pieRotation?: number;
  pieThickness?: number;
  conicEccentricity?: number;
  conicHoles?: number;
  splitXSize?: number;
  splitYSize?: number;
  bent2X?: number;
  bent2Y?: number;
  wedgeSphAngle?: number;
  wedgeSphHole?: number;
  wedgeSphCount?: number;
  wedgeSphSwirl?: number;
  cellSize?: number;
  escherBeta?: number;
  modulusX?: number;
  modulusY?: number;
  splitsX?: number;
  splitsY?: number;
  stripesSpace?: number;
  stripesWarp?: number;
  whorlInside?: number;
  whorlOutside?: number;
  fluxSpread?: number;
  cpowR?: number;
  cpowI?: number;
  cpowPower?: number;
  curveXAmp?: number;
  curveYAmp?: number;
  curveXLength?: number;
  curveYLength?: number;
  lazysusanSpace?: number;
  lazysusanTwist?: number;
  lazysusanSpin?: number;
  lazysusanX?: number;
  lazysusanY?: number;
  oscilloscopeSeparation?: number;
  oscilloscopeFrequency?: number;
  oscilloscopeAmplitude?: number;
  oscilloscopeDamping?: number;
  popcorn2X?: number;
  popcorn2Y?: number;
  popcorn2C?: number;
  separationX?: number;
  separationXInside?: number;
  separationY?: number;
  separationYInside?: number;
  wedgeAngle?: number;
  wedgeHole?: number;
  wedgeCount?: number;
  wedgeSwirl?: number;
  wedgeJuliaPower?: number;
  wedgeJuliaDist?: number;
  wedgeJuliaCount?: number;
  wedgeJuliaAngle?: number;
  augerFreq?: number;
  augerWeight?: number;
  augerSym?: number;
  augerScale?: number;
  mobiusReA?: number;
  mobiusImA?: number;
  mobiusReB?: number;
  mobiusImB?: number;
  mobiusReC?: number;
  mobiusImC?: number;
  mobiusReD?: number;
  mobiusImD?: number;
};

/** Every authored parameter of one type, written onto `result` in the order
 * a sample carries them. Each goes through {@link lerpOptional} with its own
 * CLASSIC value as the absent side's fallback, so a parameter absent on both
 * sides stays absent. `av`/`bv` are the two sides' pooled entries, undefined
 * where a side lacks the type. */
export function lerpVariationParams(
  result: Variation,
  av: VariationInfo | undefined,
  bv: VariationInfo | undefined,
  t: number,
): void {
  const minRadius = lerpOptional(
    av?.minRadius,
    bv?.minRadius,
    SPHERE_FOLD_MIN_RADIUS,
    t,
  );
  if (minRadius !== undefined) result.minRadius = minRadius;
  const fixedRadius = lerpOptional(
    av?.fixedRadius,
    bv?.fixedRadius,
    SPHERE_FOLD_FIXED_RADIUS,
    t,
  );
  if (fixedRadius !== undefined) result.fixedRadius = fixedRadius;
  const boxLimit = lerpOptional(av?.boxLimit, bv?.boxLimit, BOX_FOLD_LIMIT, t);
  if (boxLimit !== undefined) result.boxLimit = boxLimit;
  // Variation parameters use the identical rule one feature over: each
  // through {@link lerpOptional} with its OWN
  // classic value as the absent side's fallback (`variations.ts`'s
  // CLASSIC_JULIA_*/CLASSIC_CURL_* constants — flam3's own param defaults,
  // imported, never re-typed here as magic numbers), so `julianPower: 3`
  // against a side that omits it morphs 3 -> 1, never toward a synthesized
  // hole, and a field absent on both sides stays absent.
  const julianPower = lerpOptional(
    av?.julianPower,
    bv?.julianPower,
    CLASSIC_JULIA_POWER,
    t,
  );
  if (julianPower !== undefined) result.julianPower = julianPower;
  const julianDist = lerpOptional(
    av?.julianDist,
    bv?.julianDist,
    CLASSIC_JULIA_DIST,
    t,
  );
  if (julianDist !== undefined) result.julianDist = julianDist;
  const juliascopePower = lerpOptional(
    av?.juliascopePower,
    bv?.juliascopePower,
    CLASSIC_JULIA_POWER,
    t,
  );
  if (juliascopePower !== undefined) result.juliascopePower = juliascopePower;
  const juliascopeDist = lerpOptional(
    av?.juliascopeDist,
    bv?.juliascopeDist,
    CLASSIC_JULIA_DIST,
    t,
  );
  if (juliascopeDist !== undefined) result.juliascopeDist = juliascopeDist;
  const curlC1 = lerpOptional(av?.curlC1, bv?.curlC1, CLASSIC_CURL_C1, t);
  if (curlC1 !== undefined) result.curlC1 = curlC1;
  const curlC2 = lerpOptional(av?.curlC2, bv?.curlC2, CLASSIC_CURL_C2, t);
  if (curlC2 !== undefined) result.curlC2 = curlC2;
  // The exact-flam3 additions all resolve absence to zero.
  const bipolarShift = lerpOptional(
    av?.bipolarShift,
    bv?.bipolarShift,
    CLASSIC_BIPOLAR_SHIFT,
    t,
  );
  if (bipolarShift !== undefined) result.bipolarShift = bipolarShift;
  const pdjA = lerpOptional(av?.pdjA, bv?.pdjA, CLASSIC_PDJ_PARAMS.a, t);
  if (pdjA !== undefined) result.pdjA = pdjA;
  const pdjB = lerpOptional(av?.pdjB, bv?.pdjB, CLASSIC_PDJ_PARAMS.b, t);
  if (pdjB !== undefined) result.pdjB = pdjB;
  const pdjC = lerpOptional(av?.pdjC, bv?.pdjC, CLASSIC_PDJ_PARAMS.c, t);
  if (pdjC !== undefined) result.pdjC = pdjC;
  const pdjD = lerpOptional(av?.pdjD, bv?.pdjD, CLASSIC_PDJ_PARAMS.d, t);
  if (pdjD !== undefined) result.pdjD = pdjD;
  // rectangles resolves absence to flam3's unit cell, not zero.
  const rectanglesX = lerpOptional(
    av?.rectanglesX,
    bv?.rectanglesX,
    CLASSIC_RECTANGLES_PARAMS.x,
    t,
  );
  if (rectanglesX !== undefined) result.rectanglesX = rectanglesX;
  const rectanglesY = lerpOptional(
    av?.rectanglesY,
    bv?.rectanglesY,
    CLASSIC_RECTANGLES_PARAMS.y,
    t,
  );
  if (rectanglesY !== undefined) result.rectanglesY = rectanglesY;
  // flam3 batch 2: the RAW authored values lerp (flam3's INTERP does the
  // same); the resolvers re-run the precalcs on the blended values.
  const rings2Val = lerpOptional(
    av?.rings2Val,
    bv?.rings2Val,
    CLASSIC_RINGS2_VAL,
    t,
  );
  if (rings2Val !== undefined) result.rings2Val = rings2Val;
  const radialBlurAngle = lerpOptional(
    av?.radialBlurAngle,
    bv?.radialBlurAngle,
    CLASSIC_RADIAL_BLUR_ANGLE,
    t,
  );
  if (radialBlurAngle !== undefined) result.radialBlurAngle = radialBlurAngle;
  const perspectiveAngle = lerpOptional(
    av?.perspectiveAngle,
    bv?.perspectiveAngle,
    CLASSIC_PERSPECTIVE_ANGLE,
    t,
  );
  if (perspectiveAngle !== undefined)
    result.perspectiveAngle = perspectiveAngle;
  const perspectiveDist = lerpOptional(
    av?.perspectiveDist,
    bv?.perspectiveDist,
    CLASSIC_PERSPECTIVE_DIST,
    t,
  );
  if (perspectiveDist !== undefined) result.perspectiveDist = perspectiveDist;
  // flam3 batch 3: super_shape's six RAW values lerp (flam3's INTERP),
  // absent reading flam3's defaults (n1 = n2 = n3 = 1); the resolver
  // re-runs the clamp and precalc on the blend.
  const superShapeRnd = lerpOptional(
    av?.superShapeRnd,
    bv?.superShapeRnd,
    CLASSIC_SUPER_SHAPE_PARAMS.rnd,
    t,
  );
  if (superShapeRnd !== undefined) result.superShapeRnd = superShapeRnd;
  const superShapeM = lerpOptional(
    av?.superShapeM,
    bv?.superShapeM,
    CLASSIC_SUPER_SHAPE_PARAMS.m,
    t,
  );
  if (superShapeM !== undefined) result.superShapeM = superShapeM;
  const superShapeN1 = lerpOptional(
    av?.superShapeN1,
    bv?.superShapeN1,
    CLASSIC_SUPER_SHAPE_PARAMS.n1,
    t,
  );
  if (superShapeN1 !== undefined) result.superShapeN1 = superShapeN1;
  const superShapeN2 = lerpOptional(
    av?.superShapeN2,
    bv?.superShapeN2,
    CLASSIC_SUPER_SHAPE_PARAMS.n2,
    t,
  );
  if (superShapeN2 !== undefined) result.superShapeN2 = superShapeN2;
  const superShapeN3 = lerpOptional(
    av?.superShapeN3,
    bv?.superShapeN3,
    CLASSIC_SUPER_SHAPE_PARAMS.n3,
    t,
  );
  if (superShapeN3 !== undefined) result.superShapeN3 = superShapeN3;
  const superShapeHoles = lerpOptional(
    av?.superShapeHoles,
    bv?.superShapeHoles,
    CLASSIC_SUPER_SHAPE_PARAMS.holes,
    t,
  );
  if (superShapeHoles !== undefined) result.superShapeHoles = superShapeHoles;
  // flam3 batch 5: the raw values lerp through flam3's zero defaults; the
  // disc2 resolver re-runs its precalc on the blend.
  const parabolaHeight = lerpOptional(
    av?.parabolaHeight,
    bv?.parabolaHeight,
    CLASSIC_PARABOLA_PARAMS.height,
    t,
  );
  if (parabolaHeight !== undefined) result.parabolaHeight = parabolaHeight;
  const parabolaWidth = lerpOptional(
    av?.parabolaWidth,
    bv?.parabolaWidth,
    CLASSIC_PARABOLA_PARAMS.width,
    t,
  );
  if (parabolaWidth !== undefined) result.parabolaWidth = parabolaWidth;
  const waves2ScaleX = lerpOptional(
    av?.waves2ScaleX,
    bv?.waves2ScaleX,
    CLASSIC_WAVES2_PARAMS.scaleX,
    t,
  );
  if (waves2ScaleX !== undefined) result.waves2ScaleX = waves2ScaleX;
  const waves2ScaleY = lerpOptional(
    av?.waves2ScaleY,
    bv?.waves2ScaleY,
    CLASSIC_WAVES2_PARAMS.scaleY,
    t,
  );
  if (waves2ScaleY !== undefined) result.waves2ScaleY = waves2ScaleY;
  const waves2FreqX = lerpOptional(
    av?.waves2FreqX,
    bv?.waves2FreqX,
    CLASSIC_WAVES2_PARAMS.freqX,
    t,
  );
  if (waves2FreqX !== undefined) result.waves2FreqX = waves2FreqX;
  const waves2FreqY = lerpOptional(
    av?.waves2FreqY,
    bv?.waves2FreqY,
    CLASSIC_WAVES2_PARAMS.freqY,
    t,
  );
  if (waves2FreqY !== undefined) result.waves2FreqY = waves2FreqY;
  const disc2Rot = lerpOptional(
    av?.disc2Rot,
    bv?.disc2Rot,
    CLASSIC_DISC2_ROT,
    t,
  );
  if (disc2Rot !== undefined) result.disc2Rot = disc2Rot;
  const disc2Twist = lerpOptional(
    av?.disc2Twist,
    bv?.disc2Twist,
    CLASSIC_DISC2_TWIST,
    t,
  );
  if (disc2Twist !== undefined) result.disc2Twist = disc2Twist;
  // flam3 batch 4: raw values lerp through flam3's initializer defaults.
  const flowerPetals = lerpOptional(
    av?.flowerPetals,
    bv?.flowerPetals,
    CLASSIC_FLOWER_PARAMS.petals,
    t,
  );
  if (flowerPetals !== undefined) result.flowerPetals = flowerPetals;
  const flowerHoles = lerpOptional(
    av?.flowerHoles,
    bv?.flowerHoles,
    CLASSIC_FLOWER_PARAMS.holes,
    t,
  );
  if (flowerHoles !== undefined) result.flowerHoles = flowerHoles;
  const blobLow = lerpOptional(
    av?.blobLow,
    bv?.blobLow,
    CLASSIC_BLOB_PARAMS.low,
    t,
  );
  if (blobLow !== undefined) result.blobLow = blobLow;
  const blobHigh = lerpOptional(
    av?.blobHigh,
    bv?.blobHigh,
    CLASSIC_BLOB_PARAMS.high,
    t,
  );
  if (blobHigh !== undefined) result.blobHigh = blobHigh;
  const blobWaves = lerpOptional(
    av?.blobWaves,
    bv?.blobWaves,
    CLASSIC_BLOB_PARAMS.waves,
    t,
  );
  if (blobWaves !== undefined) result.blobWaves = blobWaves;
  const ngonSides = lerpOptional(
    av?.ngonSides,
    bv?.ngonSides,
    CLASSIC_NGON_PARAMS.sides,
    t,
  );
  if (ngonSides !== undefined) result.ngonSides = ngonSides;
  const ngonPower = lerpOptional(
    av?.ngonPower,
    bv?.ngonPower,
    CLASSIC_NGON_PARAMS.power,
    t,
  );
  if (ngonPower !== undefined) result.ngonPower = ngonPower;
  const ngonCorners = lerpOptional(
    av?.ngonCorners,
    bv?.ngonCorners,
    CLASSIC_NGON_PARAMS.corners,
    t,
  );
  if (ngonCorners !== undefined) result.ngonCorners = ngonCorners;
  const ngonCircle = lerpOptional(
    av?.ngonCircle,
    bv?.ngonCircle,
    CLASSIC_NGON_PARAMS.circle,
    t,
  );
  if (ngonCircle !== undefined) result.ngonCircle = ngonCircle;
  const fan2X = lerpOptional(av?.fan2X, bv?.fan2X, CLASSIC_FAN2_PARAMS.x, t);
  if (fan2X !== undefined) result.fan2X = fan2X;
  const fan2Y = lerpOptional(av?.fan2Y, bv?.fan2Y, CLASSIC_FAN2_PARAMS.y, t);
  if (fan2Y !== undefined) result.fan2Y = fan2Y;
  const pieSlices = lerpOptional(
    av?.pieSlices,
    bv?.pieSlices,
    CLASSIC_PIE_PARAMS.slices,
    t,
  );
  if (pieSlices !== undefined) result.pieSlices = pieSlices;
  const pieRotation = lerpOptional(
    av?.pieRotation,
    bv?.pieRotation,
    CLASSIC_PIE_PARAMS.rotation,
    t,
  );
  if (pieRotation !== undefined) result.pieRotation = pieRotation;
  const pieThickness = lerpOptional(
    av?.pieThickness,
    bv?.pieThickness,
    CLASSIC_PIE_PARAMS.thickness,
    t,
  );
  if (pieThickness !== undefined) result.pieThickness = pieThickness;
  // flam3 batch 6: raw values lerp through flam3's own initializer.
  const conicEccentricity = lerpOptional(
    av?.conicEccentricity,
    bv?.conicEccentricity,
    CLASSIC_CONIC_PARAMS.eccentricity,
    t,
  );
  if (conicEccentricity !== undefined)
    result.conicEccentricity = conicEccentricity;
  const conicHoles = lerpOptional(
    av?.conicHoles,
    bv?.conicHoles,
    CLASSIC_CONIC_PARAMS.holes,
    t,
  );
  if (conicHoles !== undefined) result.conicHoles = conicHoles;
  const splitXSize = lerpOptional(
    av?.splitXSize,
    bv?.splitXSize,
    CLASSIC_SPLIT_PARAMS.xSize,
    t,
  );
  if (splitXSize !== undefined) result.splitXSize = splitXSize;
  const splitYSize = lerpOptional(
    av?.splitYSize,
    bv?.splitYSize,
    CLASSIC_SPLIT_PARAMS.ySize,
    t,
  );
  if (splitYSize !== undefined) result.splitYSize = splitYSize;
  const bent2X = lerpOptional(
    av?.bent2X,
    bv?.bent2X,
    CLASSIC_BENT2_PARAMS.x,
    t,
  );
  if (bent2X !== undefined) result.bent2X = bent2X;
  const bent2Y = lerpOptional(
    av?.bent2Y,
    bv?.bent2Y,
    CLASSIC_BENT2_PARAMS.y,
    t,
  );
  if (bent2Y !== undefined) result.bent2Y = bent2Y;
  const wedgeSphAngle = lerpOptional(
    av?.wedgeSphAngle,
    bv?.wedgeSphAngle,
    CLASSIC_WEDGE_SPH_PARAMS.angle,
    t,
  );
  if (wedgeSphAngle !== undefined) result.wedgeSphAngle = wedgeSphAngle;
  const wedgeSphHole = lerpOptional(
    av?.wedgeSphHole,
    bv?.wedgeSphHole,
    CLASSIC_WEDGE_SPH_PARAMS.hole,
    t,
  );
  if (wedgeSphHole !== undefined) result.wedgeSphHole = wedgeSphHole;
  const wedgeSphCount = lerpOptional(
    av?.wedgeSphCount,
    bv?.wedgeSphCount,
    CLASSIC_WEDGE_SPH_PARAMS.count,
    t,
  );
  if (wedgeSphCount !== undefined) result.wedgeSphCount = wedgeSphCount;
  const wedgeSphSwirl = lerpOptional(
    av?.wedgeSphSwirl,
    bv?.wedgeSphSwirl,
    CLASSIC_WEDGE_SPH_PARAMS.swirl,
    t,
  );
  if (wedgeSphSwirl !== undefined) result.wedgeSphSwirl = wedgeSphSwirl;
  const cellSize = lerpOptional(
    av?.cellSize,
    bv?.cellSize,
    CLASSIC_CELL_PARAMS.size,
    t,
  );
  if (cellSize !== undefined) result.cellSize = cellSize;
  const escherBeta = lerpOptional(
    av?.escherBeta,
    bv?.escherBeta,
    CLASSIC_ESCHER_PARAMS.beta,
    t,
  );
  if (escherBeta !== undefined) result.escherBeta = escherBeta;
  const modulusX = lerpOptional(
    av?.modulusX,
    bv?.modulusX,
    CLASSIC_MODULUS_PARAMS.x,
    t,
  );
  if (modulusX !== undefined) result.modulusX = modulusX;
  const modulusY = lerpOptional(
    av?.modulusY,
    bv?.modulusY,
    CLASSIC_MODULUS_PARAMS.y,
    t,
  );
  if (modulusY !== undefined) result.modulusY = modulusY;
  const splitsX = lerpOptional(
    av?.splitsX,
    bv?.splitsX,
    CLASSIC_SPLITS_PARAMS.x,
    t,
  );
  if (splitsX !== undefined) result.splitsX = splitsX;
  const splitsY = lerpOptional(
    av?.splitsY,
    bv?.splitsY,
    CLASSIC_SPLITS_PARAMS.y,
    t,
  );
  if (splitsY !== undefined) result.splitsY = splitsY;
  const stripesSpace = lerpOptional(
    av?.stripesSpace,
    bv?.stripesSpace,
    CLASSIC_STRIPES_PARAMS.space,
    t,
  );
  if (stripesSpace !== undefined) result.stripesSpace = stripesSpace;
  const stripesWarp = lerpOptional(
    av?.stripesWarp,
    bv?.stripesWarp,
    CLASSIC_STRIPES_PARAMS.warp,
    t,
  );
  if (stripesWarp !== undefined) result.stripesWarp = stripesWarp;
  const whorlInside = lerpOptional(
    av?.whorlInside,
    bv?.whorlInside,
    CLASSIC_WHORL_PARAMS.inside,
    t,
  );
  if (whorlInside !== undefined) result.whorlInside = whorlInside;
  const whorlOutside = lerpOptional(
    av?.whorlOutside,
    bv?.whorlOutside,
    CLASSIC_WHORL_PARAMS.outside,
    t,
  );
  if (whorlOutside !== undefined) result.whorlOutside = whorlOutside;
  const fluxSpread = lerpOptional(
    av?.fluxSpread,
    bv?.fluxSpread,
    CLASSIC_FLUX_PARAMS.spread,
    t,
  );
  if (fluxSpread !== undefined) result.fluxSpread = fluxSpread;
  const cpowR = lerpOptional(av?.cpowR, bv?.cpowR, CLASSIC_CPOW_PARAMS.r, t);
  if (cpowR !== undefined) result.cpowR = cpowR;
  const cpowI = lerpOptional(av?.cpowI, bv?.cpowI, CLASSIC_CPOW_PARAMS.i, t);
  if (cpowI !== undefined) result.cpowI = cpowI;
  const cpowPower = lerpOptional(
    av?.cpowPower,
    bv?.cpowPower,
    CLASSIC_CPOW_PARAMS.power,
    t,
  );
  if (cpowPower !== undefined) result.cpowPower = cpowPower;
  const curveXAmp = lerpOptional(
    av?.curveXAmp,
    bv?.curveXAmp,
    CLASSIC_CURVE_PARAMS.xAmp,
    t,
  );
  if (curveXAmp !== undefined) result.curveXAmp = curveXAmp;
  const curveYAmp = lerpOptional(
    av?.curveYAmp,
    bv?.curveYAmp,
    CLASSIC_CURVE_PARAMS.yAmp,
    t,
  );
  if (curveYAmp !== undefined) result.curveYAmp = curveYAmp;
  const curveXLength = lerpOptional(
    av?.curveXLength,
    bv?.curveXLength,
    CLASSIC_CURVE_PARAMS.xLength,
    t,
  );
  if (curveXLength !== undefined) result.curveXLength = curveXLength;
  const curveYLength = lerpOptional(
    av?.curveYLength,
    bv?.curveYLength,
    CLASSIC_CURVE_PARAMS.yLength,
    t,
  );
  if (curveYLength !== undefined) result.curveYLength = curveYLength;
  const lazysusanSpace = lerpOptional(
    av?.lazysusanSpace,
    bv?.lazysusanSpace,
    CLASSIC_LAZYSUSAN_PARAMS.space,
    t,
  );
  if (lazysusanSpace !== undefined) result.lazysusanSpace = lazysusanSpace;
  const lazysusanTwist = lerpOptional(
    av?.lazysusanTwist,
    bv?.lazysusanTwist,
    CLASSIC_LAZYSUSAN_PARAMS.twist,
    t,
  );
  if (lazysusanTwist !== undefined) result.lazysusanTwist = lazysusanTwist;
  const lazysusanSpin = lerpOptional(
    av?.lazysusanSpin,
    bv?.lazysusanSpin,
    CLASSIC_LAZYSUSAN_PARAMS.spin,
    t,
  );
  if (lazysusanSpin !== undefined) result.lazysusanSpin = lazysusanSpin;
  const lazysusanX = lerpOptional(
    av?.lazysusanX,
    bv?.lazysusanX,
    CLASSIC_LAZYSUSAN_PARAMS.x,
    t,
  );
  if (lazysusanX !== undefined) result.lazysusanX = lazysusanX;
  const lazysusanY = lerpOptional(
    av?.lazysusanY,
    bv?.lazysusanY,
    CLASSIC_LAZYSUSAN_PARAMS.y,
    t,
  );
  if (lazysusanY !== undefined) result.lazysusanY = lazysusanY;
  const oscilloscopeSeparation = lerpOptional(
    av?.oscilloscopeSeparation,
    bv?.oscilloscopeSeparation,
    CLASSIC_OSCILLOSCOPE_PARAMS.separation,
    t,
  );
  if (oscilloscopeSeparation !== undefined)
    result.oscilloscopeSeparation = oscilloscopeSeparation;
  const oscilloscopeFrequency = lerpOptional(
    av?.oscilloscopeFrequency,
    bv?.oscilloscopeFrequency,
    CLASSIC_OSCILLOSCOPE_PARAMS.frequency,
    t,
  );
  if (oscilloscopeFrequency !== undefined)
    result.oscilloscopeFrequency = oscilloscopeFrequency;
  const oscilloscopeAmplitude = lerpOptional(
    av?.oscilloscopeAmplitude,
    bv?.oscilloscopeAmplitude,
    CLASSIC_OSCILLOSCOPE_PARAMS.amplitude,
    t,
  );
  if (oscilloscopeAmplitude !== undefined)
    result.oscilloscopeAmplitude = oscilloscopeAmplitude;
  const oscilloscopeDamping = lerpOptional(
    av?.oscilloscopeDamping,
    bv?.oscilloscopeDamping,
    CLASSIC_OSCILLOSCOPE_PARAMS.damping,
    t,
  );
  if (oscilloscopeDamping !== undefined)
    result.oscilloscopeDamping = oscilloscopeDamping;
  const popcorn2X = lerpOptional(
    av?.popcorn2X,
    bv?.popcorn2X,
    CLASSIC_POPCORN2_PARAMS.x,
    t,
  );
  if (popcorn2X !== undefined) result.popcorn2X = popcorn2X;
  const popcorn2Y = lerpOptional(
    av?.popcorn2Y,
    bv?.popcorn2Y,
    CLASSIC_POPCORN2_PARAMS.y,
    t,
  );
  if (popcorn2Y !== undefined) result.popcorn2Y = popcorn2Y;
  const popcorn2C = lerpOptional(
    av?.popcorn2C,
    bv?.popcorn2C,
    CLASSIC_POPCORN2_PARAMS.c,
    t,
  );
  if (popcorn2C !== undefined) result.popcorn2C = popcorn2C;
  const separationX = lerpOptional(
    av?.separationX,
    bv?.separationX,
    CLASSIC_SEPARATION_PARAMS.x,
    t,
  );
  if (separationX !== undefined) result.separationX = separationX;
  const separationXInside = lerpOptional(
    av?.separationXInside,
    bv?.separationXInside,
    CLASSIC_SEPARATION_PARAMS.xInside,
    t,
  );
  if (separationXInside !== undefined)
    result.separationXInside = separationXInside;
  const separationY = lerpOptional(
    av?.separationY,
    bv?.separationY,
    CLASSIC_SEPARATION_PARAMS.y,
    t,
  );
  if (separationY !== undefined) result.separationY = separationY;
  const separationYInside = lerpOptional(
    av?.separationYInside,
    bv?.separationYInside,
    CLASSIC_SEPARATION_PARAMS.yInside,
    t,
  );
  if (separationYInside !== undefined)
    result.separationYInside = separationYInside;
  const wedgeAngle = lerpOptional(
    av?.wedgeAngle,
    bv?.wedgeAngle,
    CLASSIC_WEDGE_PARAMS.angle,
    t,
  );
  if (wedgeAngle !== undefined) result.wedgeAngle = wedgeAngle;
  const wedgeHole = lerpOptional(
    av?.wedgeHole,
    bv?.wedgeHole,
    CLASSIC_WEDGE_PARAMS.hole,
    t,
  );
  if (wedgeHole !== undefined) result.wedgeHole = wedgeHole;
  const wedgeCount = lerpOptional(
    av?.wedgeCount,
    bv?.wedgeCount,
    CLASSIC_WEDGE_PARAMS.count,
    t,
  );
  if (wedgeCount !== undefined) result.wedgeCount = wedgeCount;
  const wedgeSwirl = lerpOptional(
    av?.wedgeSwirl,
    bv?.wedgeSwirl,
    CLASSIC_WEDGE_PARAMS.swirl,
    t,
  );
  if (wedgeSwirl !== undefined) result.wedgeSwirl = wedgeSwirl;
  const wedgeJuliaPower = lerpOptional(
    av?.wedgeJuliaPower,
    bv?.wedgeJuliaPower,
    CLASSIC_WEDGE_JULIA_PARAMS.power,
    t,
  );
  if (wedgeJuliaPower !== undefined) result.wedgeJuliaPower = wedgeJuliaPower;
  const wedgeJuliaDist = lerpOptional(
    av?.wedgeJuliaDist,
    bv?.wedgeJuliaDist,
    CLASSIC_WEDGE_JULIA_PARAMS.dist,
    t,
  );
  if (wedgeJuliaDist !== undefined) result.wedgeJuliaDist = wedgeJuliaDist;
  const wedgeJuliaCount = lerpOptional(
    av?.wedgeJuliaCount,
    bv?.wedgeJuliaCount,
    CLASSIC_WEDGE_JULIA_PARAMS.count,
    t,
  );
  if (wedgeJuliaCount !== undefined) result.wedgeJuliaCount = wedgeJuliaCount;
  const wedgeJuliaAngle = lerpOptional(
    av?.wedgeJuliaAngle,
    bv?.wedgeJuliaAngle,
    CLASSIC_WEDGE_JULIA_PARAMS.angle,
    t,
  );
  if (wedgeJuliaAngle !== undefined) result.wedgeJuliaAngle = wedgeJuliaAngle;
  const augerFreq = lerpOptional(
    av?.augerFreq,
    bv?.augerFreq,
    CLASSIC_AUGER_PARAMS.freq,
    t,
  );
  if (augerFreq !== undefined) result.augerFreq = augerFreq;
  const augerWeight = lerpOptional(
    av?.augerWeight,
    bv?.augerWeight,
    CLASSIC_AUGER_PARAMS.weight,
    t,
  );
  if (augerWeight !== undefined) result.augerWeight = augerWeight;
  const augerSym = lerpOptional(
    av?.augerSym,
    bv?.augerSym,
    CLASSIC_AUGER_PARAMS.sym,
    t,
  );
  if (augerSym !== undefined) result.augerSym = augerSym;
  const augerScale = lerpOptional(
    av?.augerScale,
    bv?.augerScale,
    CLASSIC_AUGER_PARAMS.scale,
    t,
  );
  if (augerScale !== undefined) result.augerScale = augerScale;
  const mobiusReA = lerpOptional(
    av?.mobiusReA,
    bv?.mobiusReA,
    CLASSIC_MOBIUS_PARAMS.reA,
    t,
  );
  if (mobiusReA !== undefined) result.mobiusReA = mobiusReA;
  const mobiusImA = lerpOptional(
    av?.mobiusImA,
    bv?.mobiusImA,
    CLASSIC_MOBIUS_PARAMS.imA,
    t,
  );
  if (mobiusImA !== undefined) result.mobiusImA = mobiusImA;
  const mobiusReB = lerpOptional(
    av?.mobiusReB,
    bv?.mobiusReB,
    CLASSIC_MOBIUS_PARAMS.reB,
    t,
  );
  if (mobiusReB !== undefined) result.mobiusReB = mobiusReB;
  const mobiusImB = lerpOptional(
    av?.mobiusImB,
    bv?.mobiusImB,
    CLASSIC_MOBIUS_PARAMS.imB,
    t,
  );
  if (mobiusImB !== undefined) result.mobiusImB = mobiusImB;
  const mobiusReC = lerpOptional(
    av?.mobiusReC,
    bv?.mobiusReC,
    CLASSIC_MOBIUS_PARAMS.reC,
    t,
  );
  if (mobiusReC !== undefined) result.mobiusReC = mobiusReC;
  const mobiusImC = lerpOptional(
    av?.mobiusImC,
    bv?.mobiusImC,
    CLASSIC_MOBIUS_PARAMS.imC,
    t,
  );
  if (mobiusImC !== undefined) result.mobiusImC = mobiusImC;
  const mobiusReD = lerpOptional(
    av?.mobiusReD,
    bv?.mobiusReD,
    CLASSIC_MOBIUS_PARAMS.reD,
    t,
  );
  if (mobiusReD !== undefined) result.mobiusReD = mobiusReD;
  const mobiusImD = lerpOptional(
    av?.mobiusImD,
    bv?.mobiusImD,
    CLASSIC_MOBIUS_PARAMS.imD,
    t,
  );
  if (mobiusImD !== undefined) result.mobiusImD = mobiusImD;
}
