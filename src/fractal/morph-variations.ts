import { lerp } from "./morph-lerp";
import { lerpVariationParams } from "./morph-variation-params";
import type { Variation, VariationType } from "./types";
import { isActiveVariation } from "./variations";

/**
 * Which variation entries of a morph's two ends correspond, and what a
 * one-sided list fades against. The per-parameter interpolation is in
 * `morph-variation-params.ts`.
 */

/** One type's pooled data: the summed weight plus whichever fold lengths and
 * authored variation parameters its entries carried — the shape
 * {@link lerpVariations} unions across both sides. */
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

/** Sum a variation list into a type -> {@link VariationInfo} map (duplicate
 * types add their weights; a later same-type entry's fold lengths win — the
 * shared invariant every producer upholds is AT MOST ONE ENTRY PER TYPE, see
 * `types.ts`'s {@link Variation}, so this tie-break only ever matters for
 * hand-crafted input) — the shape {@link lerpVariations} unions across both
 * sides. Absent/empty ⇒ an empty map, matching that both mean "no
 * variations". */
function variationInfo(
  variations: Variation[] | undefined,
): Map<VariationType, VariationInfo> {
  const info = new Map<VariationType, VariationInfo>();
  if (!variations) return info;
  for (const v of variations) {
    const existing = info.get(v.type);
    if (existing === undefined) {
      info.set(v.type, {
        weight: v.weight,
        minRadius: v.minRadius,
        fixedRadius: v.fixedRadius,
        boxLimit: v.boxLimit,
        julianPower: v.julianPower,
        julianDist: v.julianDist,
        juliascopePower: v.juliascopePower,
        juliascopeDist: v.juliascopeDist,
        curlC1: v.curlC1,
        curlC2: v.curlC2,
        bipolarShift: v.bipolarShift,
        pdjA: v.pdjA,
        pdjB: v.pdjB,
        pdjC: v.pdjC,
        pdjD: v.pdjD,
        rectanglesX: v.rectanglesX,
        rectanglesY: v.rectanglesY,
        rings2Val: v.rings2Val,
        radialBlurAngle: v.radialBlurAngle,
        perspectiveAngle: v.perspectiveAngle,
        perspectiveDist: v.perspectiveDist,
        superShapeRnd: v.superShapeRnd,
        superShapeM: v.superShapeM,
        superShapeN1: v.superShapeN1,
        superShapeN2: v.superShapeN2,
        superShapeN3: v.superShapeN3,
        superShapeHoles: v.superShapeHoles,
        parabolaHeight: v.parabolaHeight,
        parabolaWidth: v.parabolaWidth,
        waves2ScaleX: v.waves2ScaleX,
        waves2ScaleY: v.waves2ScaleY,
        waves2FreqX: v.waves2FreqX,
        waves2FreqY: v.waves2FreqY,
        disc2Rot: v.disc2Rot,
        disc2Twist: v.disc2Twist,
        flowerPetals: v.flowerPetals,
        flowerHoles: v.flowerHoles,
        blobLow: v.blobLow,
        blobHigh: v.blobHigh,
        blobWaves: v.blobWaves,
        ngonSides: v.ngonSides,
        ngonPower: v.ngonPower,
        ngonCorners: v.ngonCorners,
        ngonCircle: v.ngonCircle,
        fan2X: v.fan2X,
        fan2Y: v.fan2Y,
        pieSlices: v.pieSlices,
        pieRotation: v.pieRotation,
        pieThickness: v.pieThickness,
        conicEccentricity: v.conicEccentricity,
        conicHoles: v.conicHoles,
        splitXSize: v.splitXSize,
        splitYSize: v.splitYSize,
        bent2X: v.bent2X,
        bent2Y: v.bent2Y,
        wedgeSphAngle: v.wedgeSphAngle,
        wedgeSphHole: v.wedgeSphHole,
        wedgeSphCount: v.wedgeSphCount,
        wedgeSphSwirl: v.wedgeSphSwirl,
        cellSize: v.cellSize,
        escherBeta: v.escherBeta,
        modulusX: v.modulusX,
        modulusY: v.modulusY,
        splitsX: v.splitsX,
        splitsY: v.splitsY,
        stripesSpace: v.stripesSpace,
        stripesWarp: v.stripesWarp,
        whorlInside: v.whorlInside,
        whorlOutside: v.whorlOutside,
        fluxSpread: v.fluxSpread,
        cpowR: v.cpowR,
        cpowI: v.cpowI,
        cpowPower: v.cpowPower,
        curveXAmp: v.curveXAmp,
        curveYAmp: v.curveYAmp,
        curveXLength: v.curveXLength,
        curveYLength: v.curveYLength,
        lazysusanSpace: v.lazysusanSpace,
        lazysusanTwist: v.lazysusanTwist,
        lazysusanSpin: v.lazysusanSpin,
        lazysusanX: v.lazysusanX,
        lazysusanY: v.lazysusanY,
        oscilloscopeSeparation: v.oscilloscopeSeparation,
        oscilloscopeFrequency: v.oscilloscopeFrequency,
        oscilloscopeAmplitude: v.oscilloscopeAmplitude,
        oscilloscopeDamping: v.oscilloscopeDamping,
        popcorn2X: v.popcorn2X,
        popcorn2Y: v.popcorn2Y,
        popcorn2C: v.popcorn2C,
        separationX: v.separationX,
        separationXInside: v.separationXInside,
        separationY: v.separationY,
        separationYInside: v.separationYInside,
        wedgeAngle: v.wedgeAngle,
        wedgeHole: v.wedgeHole,
        wedgeCount: v.wedgeCount,
        wedgeSwirl: v.wedgeSwirl,
        wedgeJuliaPower: v.wedgeJuliaPower,
        wedgeJuliaDist: v.wedgeJuliaDist,
        wedgeJuliaCount: v.wedgeJuliaCount,
        wedgeJuliaAngle: v.wedgeJuliaAngle,
        augerFreq: v.augerFreq,
        augerWeight: v.augerWeight,
        augerSym: v.augerSym,
        augerScale: v.augerScale,
        mobiusReA: v.mobiusReA,
        mobiusImA: v.mobiusImA,
        mobiusReB: v.mobiusReB,
        mobiusImB: v.mobiusImB,
        mobiusReC: v.mobiusReC,
        mobiusImC: v.mobiusImC,
        mobiusReD: v.mobiusReD,
        mobiusImD: v.mobiusImD,
      });
      continue;
    }
    existing.weight += v.weight;
    if (v.minRadius !== undefined) existing.minRadius = v.minRadius;
    if (v.fixedRadius !== undefined) existing.fixedRadius = v.fixedRadius;
    if (v.boxLimit !== undefined) existing.boxLimit = v.boxLimit;
    if (v.julianPower !== undefined) existing.julianPower = v.julianPower;
    if (v.julianDist !== undefined) existing.julianDist = v.julianDist;
    if (v.juliascopePower !== undefined)
      existing.juliascopePower = v.juliascopePower;
    if (v.juliascopeDist !== undefined)
      existing.juliascopeDist = v.juliascopeDist;
    if (v.curlC1 !== undefined) existing.curlC1 = v.curlC1;
    if (v.curlC2 !== undefined) existing.curlC2 = v.curlC2;
    if (v.bipolarShift !== undefined) existing.bipolarShift = v.bipolarShift;
    if (v.pdjA !== undefined) existing.pdjA = v.pdjA;
    if (v.pdjB !== undefined) existing.pdjB = v.pdjB;
    if (v.pdjC !== undefined) existing.pdjC = v.pdjC;
    if (v.pdjD !== undefined) existing.pdjD = v.pdjD;
    if (v.rectanglesX !== undefined) existing.rectanglesX = v.rectanglesX;
    if (v.rectanglesY !== undefined) existing.rectanglesY = v.rectanglesY;
    if (v.rings2Val !== undefined) existing.rings2Val = v.rings2Val;
    if (v.radialBlurAngle !== undefined)
      existing.radialBlurAngle = v.radialBlurAngle;
    if (v.perspectiveAngle !== undefined)
      existing.perspectiveAngle = v.perspectiveAngle;
    if (v.perspectiveDist !== undefined)
      existing.perspectiveDist = v.perspectiveDist;
    if (v.superShapeRnd !== undefined) existing.superShapeRnd = v.superShapeRnd;
    if (v.superShapeM !== undefined) existing.superShapeM = v.superShapeM;
    if (v.superShapeN1 !== undefined) existing.superShapeN1 = v.superShapeN1;
    if (v.superShapeN2 !== undefined) existing.superShapeN2 = v.superShapeN2;
    if (v.superShapeN3 !== undefined) existing.superShapeN3 = v.superShapeN3;
    if (v.superShapeHoles !== undefined)
      existing.superShapeHoles = v.superShapeHoles;
    if (v.parabolaHeight !== undefined)
      existing.parabolaHeight = v.parabolaHeight;
    if (v.parabolaWidth !== undefined) existing.parabolaWidth = v.parabolaWidth;
    if (v.waves2ScaleX !== undefined) existing.waves2ScaleX = v.waves2ScaleX;
    if (v.waves2ScaleY !== undefined) existing.waves2ScaleY = v.waves2ScaleY;
    if (v.waves2FreqX !== undefined) existing.waves2FreqX = v.waves2FreqX;
    if (v.waves2FreqY !== undefined) existing.waves2FreqY = v.waves2FreqY;
    if (v.disc2Rot !== undefined) existing.disc2Rot = v.disc2Rot;
    if (v.disc2Twist !== undefined) existing.disc2Twist = v.disc2Twist;
    if (v.flowerPetals !== undefined) existing.flowerPetals = v.flowerPetals;
    if (v.flowerHoles !== undefined) existing.flowerHoles = v.flowerHoles;
    if (v.blobLow !== undefined) existing.blobLow = v.blobLow;
    if (v.blobHigh !== undefined) existing.blobHigh = v.blobHigh;
    if (v.blobWaves !== undefined) existing.blobWaves = v.blobWaves;
    if (v.ngonSides !== undefined) existing.ngonSides = v.ngonSides;
    if (v.ngonPower !== undefined) existing.ngonPower = v.ngonPower;
    if (v.ngonCorners !== undefined) existing.ngonCorners = v.ngonCorners;
    if (v.ngonCircle !== undefined) existing.ngonCircle = v.ngonCircle;
    if (v.fan2X !== undefined) existing.fan2X = v.fan2X;
    if (v.fan2Y !== undefined) existing.fan2Y = v.fan2Y;
    if (v.pieSlices !== undefined) existing.pieSlices = v.pieSlices;
    if (v.pieRotation !== undefined) existing.pieRotation = v.pieRotation;
    if (v.pieThickness !== undefined) existing.pieThickness = v.pieThickness;
    if (v.conicEccentricity !== undefined)
      existing.conicEccentricity = v.conicEccentricity;
    if (v.conicHoles !== undefined) existing.conicHoles = v.conicHoles;
    if (v.splitXSize !== undefined) existing.splitXSize = v.splitXSize;
    if (v.splitYSize !== undefined) existing.splitYSize = v.splitYSize;
    if (v.bent2X !== undefined) existing.bent2X = v.bent2X;
    if (v.bent2Y !== undefined) existing.bent2Y = v.bent2Y;
    if (v.wedgeSphAngle !== undefined) existing.wedgeSphAngle = v.wedgeSphAngle;
    if (v.wedgeSphHole !== undefined) existing.wedgeSphHole = v.wedgeSphHole;
    if (v.wedgeSphCount !== undefined) existing.wedgeSphCount = v.wedgeSphCount;
    if (v.wedgeSphSwirl !== undefined) existing.wedgeSphSwirl = v.wedgeSphSwirl;
    if (v.cellSize !== undefined) existing.cellSize = v.cellSize;
    if (v.escherBeta !== undefined) existing.escherBeta = v.escherBeta;
    if (v.modulusX !== undefined) existing.modulusX = v.modulusX;
    if (v.modulusY !== undefined) existing.modulusY = v.modulusY;
    if (v.splitsX !== undefined) existing.splitsX = v.splitsX;
    if (v.splitsY !== undefined) existing.splitsY = v.splitsY;
    if (v.stripesSpace !== undefined) existing.stripesSpace = v.stripesSpace;
    if (v.stripesWarp !== undefined) existing.stripesWarp = v.stripesWarp;
    if (v.whorlInside !== undefined) existing.whorlInside = v.whorlInside;
    if (v.whorlOutside !== undefined) existing.whorlOutside = v.whorlOutside;
    if (v.fluxSpread !== undefined) existing.fluxSpread = v.fluxSpread;
    if (v.cpowR !== undefined) existing.cpowR = v.cpowR;
    if (v.cpowI !== undefined) existing.cpowI = v.cpowI;
    if (v.cpowPower !== undefined) existing.cpowPower = v.cpowPower;
    if (v.curveXAmp !== undefined) existing.curveXAmp = v.curveXAmp;
    if (v.curveYAmp !== undefined) existing.curveYAmp = v.curveYAmp;
    if (v.curveXLength !== undefined) existing.curveXLength = v.curveXLength;
    if (v.curveYLength !== undefined) existing.curveYLength = v.curveYLength;
    if (v.lazysusanSpace !== undefined)
      existing.lazysusanSpace = v.lazysusanSpace;
    if (v.lazysusanTwist !== undefined)
      existing.lazysusanTwist = v.lazysusanTwist;
    if (v.lazysusanSpin !== undefined) existing.lazysusanSpin = v.lazysusanSpin;
    if (v.lazysusanX !== undefined) existing.lazysusanX = v.lazysusanX;
    if (v.lazysusanY !== undefined) existing.lazysusanY = v.lazysusanY;
    if (v.oscilloscopeSeparation !== undefined)
      existing.oscilloscopeSeparation = v.oscilloscopeSeparation;
    if (v.oscilloscopeFrequency !== undefined)
      existing.oscilloscopeFrequency = v.oscilloscopeFrequency;
    if (v.oscilloscopeAmplitude !== undefined)
      existing.oscilloscopeAmplitude = v.oscilloscopeAmplitude;
    if (v.oscilloscopeDamping !== undefined)
      existing.oscilloscopeDamping = v.oscilloscopeDamping;
    if (v.popcorn2X !== undefined) existing.popcorn2X = v.popcorn2X;
    if (v.popcorn2Y !== undefined) existing.popcorn2Y = v.popcorn2Y;
    if (v.popcorn2C !== undefined) existing.popcorn2C = v.popcorn2C;
    if (v.separationX !== undefined) existing.separationX = v.separationX;
    if (v.separationXInside !== undefined)
      existing.separationXInside = v.separationXInside;
    if (v.separationY !== undefined) existing.separationY = v.separationY;
    if (v.separationYInside !== undefined)
      existing.separationYInside = v.separationYInside;
    if (v.wedgeAngle !== undefined) existing.wedgeAngle = v.wedgeAngle;
    if (v.wedgeHole !== undefined) existing.wedgeHole = v.wedgeHole;
    if (v.wedgeCount !== undefined) existing.wedgeCount = v.wedgeCount;
    if (v.wedgeSwirl !== undefined) existing.wedgeSwirl = v.wedgeSwirl;
    if (v.wedgeJuliaPower !== undefined)
      existing.wedgeJuliaPower = v.wedgeJuliaPower;
    if (v.wedgeJuliaDist !== undefined)
      existing.wedgeJuliaDist = v.wedgeJuliaDist;
    if (v.wedgeJuliaCount !== undefined)
      existing.wedgeJuliaCount = v.wedgeJuliaCount;
    if (v.wedgeJuliaAngle !== undefined)
      existing.wedgeJuliaAngle = v.wedgeJuliaAngle;
    if (v.augerFreq !== undefined) existing.augerFreq = v.augerFreq;
    if (v.augerWeight !== undefined) existing.augerWeight = v.augerWeight;
    if (v.augerSym !== undefined) existing.augerSym = v.augerSym;
    if (v.augerScale !== undefined) existing.augerScale = v.augerScale;
    if (v.mobiusReA !== undefined) existing.mobiusReA = v.mobiusReA;
    if (v.mobiusImA !== undefined) existing.mobiusImA = v.mobiusImA;
    if (v.mobiusReB !== undefined) existing.mobiusReB = v.mobiusReB;
    if (v.mobiusImB !== undefined) existing.mobiusImB = v.mobiusImB;
    if (v.mobiusReC !== undefined) existing.mobiusReC = v.mobiusReC;
    if (v.mobiusImC !== undefined) existing.mobiusImC = v.mobiusImC;
    if (v.mobiusReD !== undefined) existing.mobiusReD = v.mobiusReD;
    if (v.mobiusImD !== undefined) existing.mobiusImD = v.mobiusImD;
  }
  return info;
}

/** Union the two sides' variation types (a type missing on one side resolves
 * to weight 0 there) and lerp each type's weight — weights are free
 * strengths, never renormalized — alongside its fold lengths, each
 * through {@link lerpOptional} with the CLASSIC length as the fallback
 * (`SPHERE_FOLD_MIN_RADIUS`/`SPHERE_FOLD_FIXED_RADIUS`/`BOX_FOLD_LIMIT` —
 * `variations.ts`'s own constants, never re-typed here as a magic number). A
 * type missing entirely on one side resolves through that same fallback
 * exactly as an absent field on a present entry would — `minRadius: 0.3`
 * against no entry at all morphs 0.3 -> 0.5 exactly as it would against an
 * entry that merely omits `minRadius`. Deterministic order: `a`'s types in
 * `a`'s order, then `b`'s remaining types in `b`'s order. `undefined` when
 * the union is empty.
 *
 * A side with NO active entry (absent, empty, or every weight zero or
 * non-finite — `variations.ts`'s `isActiveVariation`) is an AFFINE map,
 * which renders as an implicit `[linear 1]`. When the other side IS active,
 * that implicit linear joins the union at weight 1, so a one-sided list
 * crossfades from the shape actually shown, `(1-t)·p + t·V(p)`. Without it
 * the leg would be `t·V(p)` alone, scaling every point toward the origin
 * near the empty end. Measured: a butterfly final fading in over a
 * Sierpinski tetrahedron dropped the attractor's radius from 1.68 to 0.03
 * at t = 0.02. Two active sides and two affine sides are unchanged, and
 * endpoints stay by reference ({@link lerpSystem}), so only intermediates
 * change.
 *
 * Keying the union by TYPE (rather than concatenating the two lists) is also
 * what bounds a sample's blend LENGTH at the two sides' combined size (plus
 * the one implicit linear lane). The
 * GPU flame Slot's sparse lanes (`flame-gpu.ts`'s `MAX_SLOT_LANES`) are
 * sized to hold a morph between two corpus-maximum transforms; a wider
 * sample routes that render to the CPU accumulator with a disclosed reason
 * (`findSlotCapacityOverflow`), never a silently dropped term. */
export function lerpVariations(
  a: Variation[] | undefined,
  b: Variation[] | undefined,
  t: number,
): Variation[] | undefined {
  const aInfo = variationInfo(a);
  const bInfo = variationInfo(b);
  const aActive = (a ?? []).some(isActiveVariation);
  const bActive = (b ?? []).some(isActiveVariation);
  if (aActive !== bActive) {
    // The affine side's implicit [linear 1] (see above). A present linear
    // entry there is inactive by definition, so it is overwritten rather
    // than added to.
    const affineSide = aActive ? bInfo : aInfo;
    const linear = affineSide.get("linear");
    if (linear === undefined) affineSide.set("linear", { weight: 1 });
    else linear.weight = 1;
  }
  if (aInfo.size === 0 && bInfo.size === 0) return undefined;

  const order: VariationType[] = [...aInfo.keys()];
  for (const type of bInfo.keys()) {
    if (!aInfo.has(type)) order.push(type);
  }
  return order.map((type) => {
    const av = aInfo.get(type);
    const bv = bInfo.get(type);
    const result: Variation = {
      type,
      weight: lerp(av?.weight ?? 0, bv?.weight ?? 0, t),
    };
    lerpVariationParams(result, av, bv, t);
    return result;
  });
}
