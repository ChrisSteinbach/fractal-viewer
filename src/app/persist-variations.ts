/** Wire form of a map's variation list: the strict decoder and the
 * encoding of each family's optional parameters. */

import { VARIATION_TYPES } from "../fractal/types";
import { isActiveVariation } from "../fractal/variation-families";
import type { Variation, VariationType } from "../fractal/types";
import { clamp } from "../fractal/vec";

import { round4 } from "./persist-wire";

/** Exact set of valid VariationType values. */
const VALID_VARIATION_TYPES = new Set<string>(VARIATION_TYPES);

/**
 * Cap on variations per transform when decoding untrusted input: one entry per
 * distinct warp. Every producer treats a variation list as a type -> weight map
 * (see `types.ts`'s {@link Variation}), so a longer list is either redundant or
 * hand-crafted. The GPU flame Slot's sparse lanes (`flame-gpu-wire.ts`'s
 * `MAX_SLOT_LANES`) are a separate, smaller budget: a decoded blend wider
 * than they hold renders on the CPU accumulator with a disclosed reason,
 * for that document only.
 */
const MAX_VARIATIONS = VARIATION_TYPES.length;

/** Reject wildly out-of-range blend weights from hand-crafted input; clamp the rest. */
export const MAX_VARIATION_WEIGHT = 100;

/**
 * Decode one optional fold-length leaf on an untrusted variation entry —
 * `minRadius`, `fixedRadius`, or `boxLimit` (see `types.ts`'s
 * {@link Variation}). QUIET fallback like {@link decodeTransform}'s
 * `colorIndex`/`colorSpeed`: a malformed value never rejects the whole
 * scene, it just leaves the field absent, exactly as if it had never been
 * supplied. Unlike every other optional-number decoder in this file, this
 * performs NO `Number(x)` coercion: only a genuine, finite `number` survives
 * — a numeric string, a boolean, `null`, `NaN`/`Infinity`, or an object all
 * drop to `undefined` rather than being coerced into one. There is also no
 * clamp — unlike `colorIndex`'s `[0, 1]` range, this field's domain belongs
 * entirely to `variation-folds.ts`'s `resolveFoldRadii`; persist's job here is
 * fidelity, not validation, so an out-of-domain but genuinely finite value
 * (e.g. a negative `fixedRadius`) survives the decode untouched and is
 * resolved at read time exactly as an authored one would be.
 */
function decodeFoldRadius(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Decode one optional per-variation parameter leaf on an untrusted variation
 * entry — the julian/juliascope/curl fields, `bipolarShift`, or
 * `pdjA`/`pdjB`/`pdjC`/`pdjD` (see `types.ts`'s {@link Variation}). QUIET fallback
 * exactly like {@link decodeFoldRadius}, one feature over: a malformed value
 * never rejects the whole scene, it just leaves the field absent — and the
 * fold lengths' two deliberate deviations apply verbatim: NO `Number(x)`
 * coercion (only a genuine, finite `number` survives — a numeric string, a
 * boolean, `null`, `NaN`/`Infinity`, or an object all drop) and NO clamp.
 * Each parameter's domain belongs entirely to `variations.ts`'s shared
 * family resolvers; persist's job here is fidelity, so an out-of-domain but
 * genuinely finite value (e.g. a `curlC2` the
 * resolver would keep as-is, or a `julianPower` below its floor) survives
 * the decode untouched and is resolved at read time exactly as an authored
 * one would be.
 */
function decodeVariationParam(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Validate one transform's untrusted `variations` field: an array (capped at
 * {@link MAX_VARIATIONS}) of `{ type, weight }` with a known {@link VariationType}
 * and a finite weight (clamped to ±{@link MAX_VARIATION_WEIGHT}), plus the
 * fold's three optional lengths (`minRadius`/`fixedRadius`/`boxLimit`) and
 * the variation parameter fields, each decoded independently via
 * {@link decodeFoldRadius} or {@link decodeVariationParam} and
 * never gated on `type`, matching how `weight` itself isn't type-checked
 * here either. Returns the parsed list, or `null` when the `type`/`weight`
 * pair is malformed so the caller rejects the whole scene — matching how
 * every other field guards untrusted input; a malformed fold length alone
 * never rejects the scene (see {@link decodeFoldRadius}).
 */
export function decodeVariations(raw: unknown): Variation[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_VARIATIONS) return null;
  const variations: Variation[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) return null;
    const v = entry as Record<string, unknown>;
    if (typeof v.type !== "string" || !VALID_VARIATION_TYPES.has(v.type))
      return null;
    const weight = Number(v.weight);
    if (!Number.isFinite(weight)) return null;
    const decoded: Variation = {
      type: v.type as VariationType,
      weight: clamp(weight, -MAX_VARIATION_WEIGHT, MAX_VARIATION_WEIGHT),
    };
    const minRadius = decodeFoldRadius(v.minRadius);
    if (minRadius !== undefined) decoded.minRadius = minRadius;
    const fixedRadius = decodeFoldRadius(v.fixedRadius);
    if (fixedRadius !== undefined) decoded.fixedRadius = fixedRadius;
    const boxLimit = decodeFoldRadius(v.boxLimit);
    if (boxLimit !== undefined) decoded.boxLimit = boxLimit;
    const julianPower = decodeVariationParam(v.julianPower);
    if (julianPower !== undefined) decoded.julianPower = julianPower;
    const julianDist = decodeVariationParam(v.julianDist);
    if (julianDist !== undefined) decoded.julianDist = julianDist;
    const juliascopePower = decodeVariationParam(v.juliascopePower);
    if (juliascopePower !== undefined)
      decoded.juliascopePower = juliascopePower;
    const juliascopeDist = decodeVariationParam(v.juliascopeDist);
    if (juliascopeDist !== undefined) decoded.juliascopeDist = juliascopeDist;
    const curlC1 = decodeVariationParam(v.curlC1);
    if (curlC1 !== undefined) decoded.curlC1 = curlC1;
    const curlC2 = decodeVariationParam(v.curlC2);
    if (curlC2 !== undefined) decoded.curlC2 = curlC2;
    const bipolarShift = decodeVariationParam(v.bipolarShift);
    if (bipolarShift !== undefined) decoded.bipolarShift = bipolarShift;
    const pdjA = decodeVariationParam(v.pdjA);
    if (pdjA !== undefined) decoded.pdjA = pdjA;
    const pdjB = decodeVariationParam(v.pdjB);
    if (pdjB !== undefined) decoded.pdjB = pdjB;
    const pdjC = decodeVariationParam(v.pdjC);
    if (pdjC !== undefined) decoded.pdjC = pdjC;
    const pdjD = decodeVariationParam(v.pdjD);
    if (pdjD !== undefined) decoded.pdjD = pdjD;
    const rectanglesX = decodeVariationParam(v.rectanglesX);
    if (rectanglesX !== undefined) decoded.rectanglesX = rectanglesX;
    const rectanglesY = decodeVariationParam(v.rectanglesY);
    if (rectanglesY !== undefined) decoded.rectanglesY = rectanglesY;
    const rings2Val = decodeVariationParam(v.rings2Val);
    if (rings2Val !== undefined) decoded.rings2Val = rings2Val;
    const radialBlurAngle = decodeVariationParam(v.radialBlurAngle);
    if (radialBlurAngle !== undefined)
      decoded.radialBlurAngle = radialBlurAngle;
    const perspectiveAngle = decodeVariationParam(v.perspectiveAngle);
    if (perspectiveAngle !== undefined)
      decoded.perspectiveAngle = perspectiveAngle;
    const perspectiveDist = decodeVariationParam(v.perspectiveDist);
    if (perspectiveDist !== undefined)
      decoded.perspectiveDist = perspectiveDist;
    const superShapeRnd = decodeVariationParam(v.superShapeRnd);
    if (superShapeRnd !== undefined) decoded.superShapeRnd = superShapeRnd;
    const superShapeM = decodeVariationParam(v.superShapeM);
    if (superShapeM !== undefined) decoded.superShapeM = superShapeM;
    const superShapeN1 = decodeVariationParam(v.superShapeN1);
    if (superShapeN1 !== undefined) decoded.superShapeN1 = superShapeN1;
    const superShapeN2 = decodeVariationParam(v.superShapeN2);
    if (superShapeN2 !== undefined) decoded.superShapeN2 = superShapeN2;
    const superShapeN3 = decodeVariationParam(v.superShapeN3);
    if (superShapeN3 !== undefined) decoded.superShapeN3 = superShapeN3;
    const superShapeHoles = decodeVariationParam(v.superShapeHoles);
    if (superShapeHoles !== undefined)
      decoded.superShapeHoles = superShapeHoles;
    const parabolaHeight = decodeVariationParam(v.parabolaHeight);
    if (parabolaHeight !== undefined) decoded.parabolaHeight = parabolaHeight;
    const parabolaWidth = decodeVariationParam(v.parabolaWidth);
    if (parabolaWidth !== undefined) decoded.parabolaWidth = parabolaWidth;
    const waves2ScaleX = decodeVariationParam(v.waves2ScaleX);
    if (waves2ScaleX !== undefined) decoded.waves2ScaleX = waves2ScaleX;
    const waves2ScaleY = decodeVariationParam(v.waves2ScaleY);
    if (waves2ScaleY !== undefined) decoded.waves2ScaleY = waves2ScaleY;
    const waves2FreqX = decodeVariationParam(v.waves2FreqX);
    if (waves2FreqX !== undefined) decoded.waves2FreqX = waves2FreqX;
    const waves2FreqY = decodeVariationParam(v.waves2FreqY);
    if (waves2FreqY !== undefined) decoded.waves2FreqY = waves2FreqY;
    const disc2Rot = decodeVariationParam(v.disc2Rot);
    if (disc2Rot !== undefined) decoded.disc2Rot = disc2Rot;
    const disc2Twist = decodeVariationParam(v.disc2Twist);
    if (disc2Twist !== undefined) decoded.disc2Twist = disc2Twist;
    const flowerPetals = decodeVariationParam(v.flowerPetals);
    if (flowerPetals !== undefined) decoded.flowerPetals = flowerPetals;
    const flowerHoles = decodeVariationParam(v.flowerHoles);
    if (flowerHoles !== undefined) decoded.flowerHoles = flowerHoles;
    const blobLow = decodeVariationParam(v.blobLow);
    if (blobLow !== undefined) decoded.blobLow = blobLow;
    const blobHigh = decodeVariationParam(v.blobHigh);
    if (blobHigh !== undefined) decoded.blobHigh = blobHigh;
    const blobWaves = decodeVariationParam(v.blobWaves);
    if (blobWaves !== undefined) decoded.blobWaves = blobWaves;
    const ngonSides = decodeVariationParam(v.ngonSides);
    if (ngonSides !== undefined) decoded.ngonSides = ngonSides;
    const ngonPower = decodeVariationParam(v.ngonPower);
    if (ngonPower !== undefined) decoded.ngonPower = ngonPower;
    const ngonCorners = decodeVariationParam(v.ngonCorners);
    if (ngonCorners !== undefined) decoded.ngonCorners = ngonCorners;
    const ngonCircle = decodeVariationParam(v.ngonCircle);
    if (ngonCircle !== undefined) decoded.ngonCircle = ngonCircle;
    const fan2X = decodeVariationParam(v.fan2X);
    if (fan2X !== undefined) decoded.fan2X = fan2X;
    const fan2Y = decodeVariationParam(v.fan2Y);
    if (fan2Y !== undefined) decoded.fan2Y = fan2Y;
    const pieSlices = decodeVariationParam(v.pieSlices);
    if (pieSlices !== undefined) decoded.pieSlices = pieSlices;
    const pieRotation = decodeVariationParam(v.pieRotation);
    if (pieRotation !== undefined) decoded.pieRotation = pieRotation;
    const pieThickness = decodeVariationParam(v.pieThickness);
    if (pieThickness !== undefined) decoded.pieThickness = pieThickness;
    const conicEccentricity = decodeVariationParam(v.conicEccentricity);
    if (conicEccentricity !== undefined)
      decoded.conicEccentricity = conicEccentricity;
    const conicHoles = decodeVariationParam(v.conicHoles);
    if (conicHoles !== undefined) decoded.conicHoles = conicHoles;
    const splitXSize = decodeVariationParam(v.splitXSize);
    if (splitXSize !== undefined) decoded.splitXSize = splitXSize;
    const splitYSize = decodeVariationParam(v.splitYSize);
    if (splitYSize !== undefined) decoded.splitYSize = splitYSize;
    const bent2X = decodeVariationParam(v.bent2X);
    if (bent2X !== undefined) decoded.bent2X = bent2X;
    const bent2Y = decodeVariationParam(v.bent2Y);
    if (bent2Y !== undefined) decoded.bent2Y = bent2Y;
    const wedgeSphAngle = decodeVariationParam(v.wedgeSphAngle);
    if (wedgeSphAngle !== undefined) decoded.wedgeSphAngle = wedgeSphAngle;
    const wedgeSphHole = decodeVariationParam(v.wedgeSphHole);
    if (wedgeSphHole !== undefined) decoded.wedgeSphHole = wedgeSphHole;
    const wedgeSphCount = decodeVariationParam(v.wedgeSphCount);
    if (wedgeSphCount !== undefined) decoded.wedgeSphCount = wedgeSphCount;
    const wedgeSphSwirl = decodeVariationParam(v.wedgeSphSwirl);
    if (wedgeSphSwirl !== undefined) decoded.wedgeSphSwirl = wedgeSphSwirl;
    const cellSize = decodeVariationParam(v.cellSize);
    if (cellSize !== undefined) decoded.cellSize = cellSize;
    const escherBeta = decodeVariationParam(v.escherBeta);
    if (escherBeta !== undefined) decoded.escherBeta = escherBeta;
    const modulusX = decodeVariationParam(v.modulusX);
    if (modulusX !== undefined) decoded.modulusX = modulusX;
    const modulusY = decodeVariationParam(v.modulusY);
    if (modulusY !== undefined) decoded.modulusY = modulusY;
    const splitsX = decodeVariationParam(v.splitsX);
    if (splitsX !== undefined) decoded.splitsX = splitsX;
    const splitsY = decodeVariationParam(v.splitsY);
    if (splitsY !== undefined) decoded.splitsY = splitsY;
    const stripesSpace = decodeVariationParam(v.stripesSpace);
    if (stripesSpace !== undefined) decoded.stripesSpace = stripesSpace;
    const stripesWarp = decodeVariationParam(v.stripesWarp);
    if (stripesWarp !== undefined) decoded.stripesWarp = stripesWarp;
    const whorlInside = decodeVariationParam(v.whorlInside);
    if (whorlInside !== undefined) decoded.whorlInside = whorlInside;
    const whorlOutside = decodeVariationParam(v.whorlOutside);
    if (whorlOutside !== undefined) decoded.whorlOutside = whorlOutside;
    const fluxSpread = decodeVariationParam(v.fluxSpread);
    if (fluxSpread !== undefined) decoded.fluxSpread = fluxSpread;
    const cpowR = decodeVariationParam(v.cpowR);
    if (cpowR !== undefined) decoded.cpowR = cpowR;
    const cpowI = decodeVariationParam(v.cpowI);
    if (cpowI !== undefined) decoded.cpowI = cpowI;
    const cpowPower = decodeVariationParam(v.cpowPower);
    if (cpowPower !== undefined) decoded.cpowPower = cpowPower;
    const curveXAmp = decodeVariationParam(v.curveXAmp);
    if (curveXAmp !== undefined) decoded.curveXAmp = curveXAmp;
    const curveYAmp = decodeVariationParam(v.curveYAmp);
    if (curveYAmp !== undefined) decoded.curveYAmp = curveYAmp;
    const curveXLength = decodeVariationParam(v.curveXLength);
    if (curveXLength !== undefined) decoded.curveXLength = curveXLength;
    const curveYLength = decodeVariationParam(v.curveYLength);
    if (curveYLength !== undefined) decoded.curveYLength = curveYLength;
    const lazysusanSpace = decodeVariationParam(v.lazysusanSpace);
    if (lazysusanSpace !== undefined) decoded.lazysusanSpace = lazysusanSpace;
    const lazysusanTwist = decodeVariationParam(v.lazysusanTwist);
    if (lazysusanTwist !== undefined) decoded.lazysusanTwist = lazysusanTwist;
    const lazysusanSpin = decodeVariationParam(v.lazysusanSpin);
    if (lazysusanSpin !== undefined) decoded.lazysusanSpin = lazysusanSpin;
    const lazysusanX = decodeVariationParam(v.lazysusanX);
    if (lazysusanX !== undefined) decoded.lazysusanX = lazysusanX;
    const lazysusanY = decodeVariationParam(v.lazysusanY);
    if (lazysusanY !== undefined) decoded.lazysusanY = lazysusanY;
    const oscilloscopeSeparation = decodeVariationParam(
      v.oscilloscopeSeparation,
    );
    if (oscilloscopeSeparation !== undefined)
      decoded.oscilloscopeSeparation = oscilloscopeSeparation;
    const oscilloscopeFrequency = decodeVariationParam(v.oscilloscopeFrequency);
    if (oscilloscopeFrequency !== undefined)
      decoded.oscilloscopeFrequency = oscilloscopeFrequency;
    const oscilloscopeAmplitude = decodeVariationParam(v.oscilloscopeAmplitude);
    if (oscilloscopeAmplitude !== undefined)
      decoded.oscilloscopeAmplitude = oscilloscopeAmplitude;
    const oscilloscopeDamping = decodeVariationParam(v.oscilloscopeDamping);
    if (oscilloscopeDamping !== undefined)
      decoded.oscilloscopeDamping = oscilloscopeDamping;
    const popcorn2X = decodeVariationParam(v.popcorn2X);
    if (popcorn2X !== undefined) decoded.popcorn2X = popcorn2X;
    const popcorn2Y = decodeVariationParam(v.popcorn2Y);
    if (popcorn2Y !== undefined) decoded.popcorn2Y = popcorn2Y;
    const popcorn2C = decodeVariationParam(v.popcorn2C);
    if (popcorn2C !== undefined) decoded.popcorn2C = popcorn2C;
    const separationX = decodeVariationParam(v.separationX);
    if (separationX !== undefined) decoded.separationX = separationX;
    const separationXInside = decodeVariationParam(v.separationXInside);
    if (separationXInside !== undefined)
      decoded.separationXInside = separationXInside;
    const separationY = decodeVariationParam(v.separationY);
    if (separationY !== undefined) decoded.separationY = separationY;
    const separationYInside = decodeVariationParam(v.separationYInside);
    if (separationYInside !== undefined)
      decoded.separationYInside = separationYInside;
    const wedgeAngle = decodeVariationParam(v.wedgeAngle);
    if (wedgeAngle !== undefined) decoded.wedgeAngle = wedgeAngle;
    const wedgeHole = decodeVariationParam(v.wedgeHole);
    if (wedgeHole !== undefined) decoded.wedgeHole = wedgeHole;
    const wedgeCount = decodeVariationParam(v.wedgeCount);
    if (wedgeCount !== undefined) decoded.wedgeCount = wedgeCount;
    const wedgeSwirl = decodeVariationParam(v.wedgeSwirl);
    if (wedgeSwirl !== undefined) decoded.wedgeSwirl = wedgeSwirl;
    const wedgeJuliaPower = decodeVariationParam(v.wedgeJuliaPower);
    if (wedgeJuliaPower !== undefined)
      decoded.wedgeJuliaPower = wedgeJuliaPower;
    const wedgeJuliaDist = decodeVariationParam(v.wedgeJuliaDist);
    if (wedgeJuliaDist !== undefined) decoded.wedgeJuliaDist = wedgeJuliaDist;
    const wedgeJuliaCount = decodeVariationParam(v.wedgeJuliaCount);
    if (wedgeJuliaCount !== undefined)
      decoded.wedgeJuliaCount = wedgeJuliaCount;
    const wedgeJuliaAngle = decodeVariationParam(v.wedgeJuliaAngle);
    if (wedgeJuliaAngle !== undefined)
      decoded.wedgeJuliaAngle = wedgeJuliaAngle;
    const augerFreq = decodeVariationParam(v.augerFreq);
    if (augerFreq !== undefined) decoded.augerFreq = augerFreq;
    const augerWeight = decodeVariationParam(v.augerWeight);
    if (augerWeight !== undefined) decoded.augerWeight = augerWeight;
    const augerSym = decodeVariationParam(v.augerSym);
    if (augerSym !== undefined) decoded.augerSym = augerSym;
    const augerScale = decodeVariationParam(v.augerScale);
    if (augerScale !== undefined) decoded.augerScale = augerScale;
    const mobiusReA = decodeVariationParam(v.mobiusReA);
    if (mobiusReA !== undefined) decoded.mobiusReA = mobiusReA;
    const mobiusImA = decodeVariationParam(v.mobiusImA);
    if (mobiusImA !== undefined) decoded.mobiusImA = mobiusImA;
    const mobiusReB = decodeVariationParam(v.mobiusReB);
    if (mobiusReB !== undefined) decoded.mobiusReB = mobiusReB;
    const mobiusImB = decodeVariationParam(v.mobiusImB);
    if (mobiusImB !== undefined) decoded.mobiusImB = mobiusImB;
    const mobiusReC = decodeVariationParam(v.mobiusReC);
    if (mobiusReC !== undefined) decoded.mobiusReC = mobiusReC;
    const mobiusImC = decodeVariationParam(v.mobiusImC);
    if (mobiusImC !== undefined) decoded.mobiusImC = mobiusImC;
    const mobiusReD = decodeVariationParam(v.mobiusReD);
    if (mobiusReD !== undefined) decoded.mobiusReD = mobiusReD;
    const mobiusImD = decodeVariationParam(v.mobiusImD);
    if (mobiusImD !== undefined) decoded.mobiusImD = mobiusImD;
    variations.push(decoded);
  }
  return variations;
}

/**
 * The compact wire form of one variation entry: `{ type, weight }` plus the
 * fold's three optional lengths and every variation family's optional
 * parameters, each present only when the
 * source field is finite (see `encodeTransform`'s `encodeFoldRadius` and
 * `encodeVariationParam`).
 */
export interface EncodedVariation {
  type: VariationType;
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
}

/**
 * Encode one of the fold's three lengths for the wire IFF it's
 * present and finite — `encodeTransform`'s counterpart to
 * {@link decodeFoldRadius}: `undefined` in, `undefined` out, so an absent
 * `minRadius`/`fixedRadius`/`boxLimit` writes nothing and a document that
 * never authored these fields encodes byte-identically to one that predates
 * them.
 */
function encodeFoldRadius(
  n: number | undefined,
  geometryNumber: (value: number) => number = round4,
): number | undefined {
  return n !== undefined && Number.isFinite(n) ? geometryNumber(n) : undefined;
}

/**
 * Encode one variation parameter for the
 * wire IFF it's present and finite — the identical shape as
 * {@link encodeFoldRadius} one feature over: `undefined` in, `undefined`
 * out, so an absent julian/juliascope/curl, bipolar, or PDJ field writes
 * nothing and a document that
 * never authored these fields encodes byte-identically to one that predates
 * them.
 */
function encodeVariationParam(
  n: number | undefined,
  geometryNumber: (value: number) => number = round4,
): number | undefined {
  return n !== undefined && Number.isFinite(n) ? geometryNumber(n) : undefined;
}

/** The active entries of a map's variation list; `undefined` when none is, so
 * the key is left off the wire. */
export function encodeVariations(
  variations: Variation[] | undefined,
  geometryNumber: (value: number) => number,
): EncodedVariation[] | undefined {
  if (!variations || variations.length === 0) return undefined;
  const active: EncodedVariation[] = variations
    .filter(isActiveVariation)
    .map((v) => {
      const ev: EncodedVariation = {
        type: v.type,
        weight: geometryNumber(v.weight),
      };
      // The fold's three lengths: written ONLY when present and
      // finite, so a document that never authored them encodes
      // byte-identically to one predating the fields entirely — see
      // encodeFoldRadius.
      const minRadius = encodeFoldRadius(v.minRadius, geometryNumber);
      if (minRadius !== undefined) ev.minRadius = minRadius;
      const fixedRadius = encodeFoldRadius(v.fixedRadius, geometryNumber);
      if (fixedRadius !== undefined) ev.fixedRadius = fixedRadius;
      const boxLimit = encodeFoldRadius(v.boxLimit, geometryNumber);
      if (boxLimit !== undefined) ev.boxLimit = boxLimit;
      // Variation parameters use the identical
      // present-and-finite-only rule one feature over — see
      // encodeVariationParam.
      const julianPower = encodeVariationParam(v.julianPower, geometryNumber);
      if (julianPower !== undefined) ev.julianPower = julianPower;
      const julianDist = encodeVariationParam(v.julianDist, geometryNumber);
      if (julianDist !== undefined) ev.julianDist = julianDist;
      const juliascopePower = encodeVariationParam(
        v.juliascopePower,
        geometryNumber,
      );
      if (juliascopePower !== undefined) ev.juliascopePower = juliascopePower;
      const juliascopeDist = encodeVariationParam(
        v.juliascopeDist,
        geometryNumber,
      );
      if (juliascopeDist !== undefined) ev.juliascopeDist = juliascopeDist;
      const curlC1 = encodeVariationParam(v.curlC1, geometryNumber);
      if (curlC1 !== undefined) ev.curlC1 = curlC1;
      const curlC2 = encodeVariationParam(v.curlC2, geometryNumber);
      if (curlC2 !== undefined) ev.curlC2 = curlC2;
      const bipolarShift = encodeVariationParam(v.bipolarShift, geometryNumber);
      if (bipolarShift !== undefined) ev.bipolarShift = bipolarShift;
      const pdjA = encodeVariationParam(v.pdjA, geometryNumber);
      if (pdjA !== undefined) ev.pdjA = pdjA;
      const pdjB = encodeVariationParam(v.pdjB, geometryNumber);
      if (pdjB !== undefined) ev.pdjB = pdjB;
      const pdjC = encodeVariationParam(v.pdjC, geometryNumber);
      if (pdjC !== undefined) ev.pdjC = pdjC;
      const pdjD = encodeVariationParam(v.pdjD, geometryNumber);
      if (pdjD !== undefined) ev.pdjD = pdjD;
      const rectanglesX = encodeVariationParam(v.rectanglesX, geometryNumber);
      if (rectanglesX !== undefined) ev.rectanglesX = rectanglesX;
      const rectanglesY = encodeVariationParam(v.rectanglesY, geometryNumber);
      if (rectanglesY !== undefined) ev.rectanglesY = rectanglesY;
      const rings2Val = encodeVariationParam(v.rings2Val, geometryNumber);
      if (rings2Val !== undefined) ev.rings2Val = rings2Val;
      const radialBlurAngle = encodeVariationParam(
        v.radialBlurAngle,
        geometryNumber,
      );
      if (radialBlurAngle !== undefined) ev.radialBlurAngle = radialBlurAngle;
      const perspectiveAngle = encodeVariationParam(
        v.perspectiveAngle,
        geometryNumber,
      );
      if (perspectiveAngle !== undefined)
        ev.perspectiveAngle = perspectiveAngle;
      const perspectiveDist = encodeVariationParam(
        v.perspectiveDist,
        geometryNumber,
      );
      if (perspectiveDist !== undefined) ev.perspectiveDist = perspectiveDist;
      const superShapeRnd = encodeVariationParam(
        v.superShapeRnd,
        geometryNumber,
      );
      if (superShapeRnd !== undefined) ev.superShapeRnd = superShapeRnd;
      const superShapeM = encodeVariationParam(v.superShapeM, geometryNumber);
      if (superShapeM !== undefined) ev.superShapeM = superShapeM;
      const superShapeN1 = encodeVariationParam(v.superShapeN1, geometryNumber);
      if (superShapeN1 !== undefined) ev.superShapeN1 = superShapeN1;
      const superShapeN2 = encodeVariationParam(v.superShapeN2, geometryNumber);
      if (superShapeN2 !== undefined) ev.superShapeN2 = superShapeN2;
      const superShapeN3 = encodeVariationParam(v.superShapeN3, geometryNumber);
      if (superShapeN3 !== undefined) ev.superShapeN3 = superShapeN3;
      const superShapeHoles = encodeVariationParam(
        v.superShapeHoles,
        geometryNumber,
      );
      if (superShapeHoles !== undefined) ev.superShapeHoles = superShapeHoles;
      const parabolaHeight = encodeVariationParam(
        v.parabolaHeight,
        geometryNumber,
      );
      if (parabolaHeight !== undefined) ev.parabolaHeight = parabolaHeight;
      const parabolaWidth = encodeVariationParam(
        v.parabolaWidth,
        geometryNumber,
      );
      if (parabolaWidth !== undefined) ev.parabolaWidth = parabolaWidth;
      const waves2ScaleX = encodeVariationParam(v.waves2ScaleX, geometryNumber);
      if (waves2ScaleX !== undefined) ev.waves2ScaleX = waves2ScaleX;
      const waves2ScaleY = encodeVariationParam(v.waves2ScaleY, geometryNumber);
      if (waves2ScaleY !== undefined) ev.waves2ScaleY = waves2ScaleY;
      const waves2FreqX = encodeVariationParam(v.waves2FreqX, geometryNumber);
      if (waves2FreqX !== undefined) ev.waves2FreqX = waves2FreqX;
      const waves2FreqY = encodeVariationParam(v.waves2FreqY, geometryNumber);
      if (waves2FreqY !== undefined) ev.waves2FreqY = waves2FreqY;
      const disc2Rot = encodeVariationParam(v.disc2Rot, geometryNumber);
      if (disc2Rot !== undefined) ev.disc2Rot = disc2Rot;
      const disc2Twist = encodeVariationParam(v.disc2Twist, geometryNumber);
      if (disc2Twist !== undefined) ev.disc2Twist = disc2Twist;
      const flowerPetals = encodeVariationParam(v.flowerPetals, geometryNumber);
      if (flowerPetals !== undefined) ev.flowerPetals = flowerPetals;
      const flowerHoles = encodeVariationParam(v.flowerHoles, geometryNumber);
      if (flowerHoles !== undefined) ev.flowerHoles = flowerHoles;
      const blobLow = encodeVariationParam(v.blobLow, geometryNumber);
      if (blobLow !== undefined) ev.blobLow = blobLow;
      const blobHigh = encodeVariationParam(v.blobHigh, geometryNumber);
      if (blobHigh !== undefined) ev.blobHigh = blobHigh;
      const blobWaves = encodeVariationParam(v.blobWaves, geometryNumber);
      if (blobWaves !== undefined) ev.blobWaves = blobWaves;
      const ngonSides = encodeVariationParam(v.ngonSides, geometryNumber);
      if (ngonSides !== undefined) ev.ngonSides = ngonSides;
      const ngonPower = encodeVariationParam(v.ngonPower, geometryNumber);
      if (ngonPower !== undefined) ev.ngonPower = ngonPower;
      const ngonCorners = encodeVariationParam(v.ngonCorners, geometryNumber);
      if (ngonCorners !== undefined) ev.ngonCorners = ngonCorners;
      const ngonCircle = encodeVariationParam(v.ngonCircle, geometryNumber);
      if (ngonCircle !== undefined) ev.ngonCircle = ngonCircle;
      const fan2X = encodeVariationParam(v.fan2X, geometryNumber);
      if (fan2X !== undefined) ev.fan2X = fan2X;
      const fan2Y = encodeVariationParam(v.fan2Y, geometryNumber);
      if (fan2Y !== undefined) ev.fan2Y = fan2Y;
      const pieSlices = encodeVariationParam(v.pieSlices, geometryNumber);
      if (pieSlices !== undefined) ev.pieSlices = pieSlices;
      const pieRotation = encodeVariationParam(v.pieRotation, geometryNumber);
      if (pieRotation !== undefined) ev.pieRotation = pieRotation;
      const pieThickness = encodeVariationParam(v.pieThickness, geometryNumber);
      if (pieThickness !== undefined) ev.pieThickness = pieThickness;
      const conicEccentricity = encodeVariationParam(
        v.conicEccentricity,
        geometryNumber,
      );
      if (conicEccentricity !== undefined)
        ev.conicEccentricity = conicEccentricity;
      const conicHoles = encodeVariationParam(v.conicHoles, geometryNumber);
      if (conicHoles !== undefined) ev.conicHoles = conicHoles;
      const splitXSize = encodeVariationParam(v.splitXSize, geometryNumber);
      if (splitXSize !== undefined) ev.splitXSize = splitXSize;
      const splitYSize = encodeVariationParam(v.splitYSize, geometryNumber);
      if (splitYSize !== undefined) ev.splitYSize = splitYSize;
      const bent2X = encodeVariationParam(v.bent2X, geometryNumber);
      if (bent2X !== undefined) ev.bent2X = bent2X;
      const bent2Y = encodeVariationParam(v.bent2Y, geometryNumber);
      if (bent2Y !== undefined) ev.bent2Y = bent2Y;
      const wedgeSphAngle = encodeVariationParam(
        v.wedgeSphAngle,
        geometryNumber,
      );
      if (wedgeSphAngle !== undefined) ev.wedgeSphAngle = wedgeSphAngle;
      const wedgeSphHole = encodeVariationParam(v.wedgeSphHole, geometryNumber);
      if (wedgeSphHole !== undefined) ev.wedgeSphHole = wedgeSphHole;
      const wedgeSphCount = encodeVariationParam(
        v.wedgeSphCount,
        geometryNumber,
      );
      if (wedgeSphCount !== undefined) ev.wedgeSphCount = wedgeSphCount;
      const wedgeSphSwirl = encodeVariationParam(
        v.wedgeSphSwirl,
        geometryNumber,
      );
      if (wedgeSphSwirl !== undefined) ev.wedgeSphSwirl = wedgeSphSwirl;
      const cellSize = encodeVariationParam(v.cellSize, geometryNumber);
      if (cellSize !== undefined) ev.cellSize = cellSize;
      const escherBeta = encodeVariationParam(v.escherBeta, geometryNumber);
      if (escherBeta !== undefined) ev.escherBeta = escherBeta;
      const modulusX = encodeVariationParam(v.modulusX, geometryNumber);
      if (modulusX !== undefined) ev.modulusX = modulusX;
      const modulusY = encodeVariationParam(v.modulusY, geometryNumber);
      if (modulusY !== undefined) ev.modulusY = modulusY;
      const splitsX = encodeVariationParam(v.splitsX, geometryNumber);
      if (splitsX !== undefined) ev.splitsX = splitsX;
      const splitsY = encodeVariationParam(v.splitsY, geometryNumber);
      if (splitsY !== undefined) ev.splitsY = splitsY;
      const stripesSpace = encodeVariationParam(v.stripesSpace, geometryNumber);
      if (stripesSpace !== undefined) ev.stripesSpace = stripesSpace;
      const stripesWarp = encodeVariationParam(v.stripesWarp, geometryNumber);
      if (stripesWarp !== undefined) ev.stripesWarp = stripesWarp;
      const whorlInside = encodeVariationParam(v.whorlInside, geometryNumber);
      if (whorlInside !== undefined) ev.whorlInside = whorlInside;
      const whorlOutside = encodeVariationParam(v.whorlOutside, geometryNumber);
      if (whorlOutside !== undefined) ev.whorlOutside = whorlOutside;
      const fluxSpread = encodeVariationParam(v.fluxSpread, geometryNumber);
      if (fluxSpread !== undefined) ev.fluxSpread = fluxSpread;
      const cpowR = encodeVariationParam(v.cpowR, geometryNumber);
      if (cpowR !== undefined) ev.cpowR = cpowR;
      const cpowI = encodeVariationParam(v.cpowI, geometryNumber);
      if (cpowI !== undefined) ev.cpowI = cpowI;
      const cpowPower = encodeVariationParam(v.cpowPower, geometryNumber);
      if (cpowPower !== undefined) ev.cpowPower = cpowPower;
      const curveXAmp = encodeVariationParam(v.curveXAmp, geometryNumber);
      if (curveXAmp !== undefined) ev.curveXAmp = curveXAmp;
      const curveYAmp = encodeVariationParam(v.curveYAmp, geometryNumber);
      if (curveYAmp !== undefined) ev.curveYAmp = curveYAmp;
      const curveXLength = encodeVariationParam(v.curveXLength, geometryNumber);
      if (curveXLength !== undefined) ev.curveXLength = curveXLength;
      const curveYLength = encodeVariationParam(v.curveYLength, geometryNumber);
      if (curveYLength !== undefined) ev.curveYLength = curveYLength;
      const lazysusanSpace = encodeVariationParam(
        v.lazysusanSpace,
        geometryNumber,
      );
      if (lazysusanSpace !== undefined) ev.lazysusanSpace = lazysusanSpace;
      const lazysusanTwist = encodeVariationParam(
        v.lazysusanTwist,
        geometryNumber,
      );
      if (lazysusanTwist !== undefined) ev.lazysusanTwist = lazysusanTwist;
      const lazysusanSpin = encodeVariationParam(
        v.lazysusanSpin,
        geometryNumber,
      );
      if (lazysusanSpin !== undefined) ev.lazysusanSpin = lazysusanSpin;
      const lazysusanX = encodeVariationParam(v.lazysusanX, geometryNumber);
      if (lazysusanX !== undefined) ev.lazysusanX = lazysusanX;
      const lazysusanY = encodeVariationParam(v.lazysusanY, geometryNumber);
      if (lazysusanY !== undefined) ev.lazysusanY = lazysusanY;
      const oscilloscopeSeparation = encodeVariationParam(
        v.oscilloscopeSeparation,
        geometryNumber,
      );
      if (oscilloscopeSeparation !== undefined)
        ev.oscilloscopeSeparation = oscilloscopeSeparation;
      const oscilloscopeFrequency = encodeVariationParam(
        v.oscilloscopeFrequency,
        geometryNumber,
      );
      if (oscilloscopeFrequency !== undefined)
        ev.oscilloscopeFrequency = oscilloscopeFrequency;
      const oscilloscopeAmplitude = encodeVariationParam(
        v.oscilloscopeAmplitude,
        geometryNumber,
      );
      if (oscilloscopeAmplitude !== undefined)
        ev.oscilloscopeAmplitude = oscilloscopeAmplitude;
      const oscilloscopeDamping = encodeVariationParam(
        v.oscilloscopeDamping,
        geometryNumber,
      );
      if (oscilloscopeDamping !== undefined)
        ev.oscilloscopeDamping = oscilloscopeDamping;
      const popcorn2X = encodeVariationParam(v.popcorn2X, geometryNumber);
      if (popcorn2X !== undefined) ev.popcorn2X = popcorn2X;
      const popcorn2Y = encodeVariationParam(v.popcorn2Y, geometryNumber);
      if (popcorn2Y !== undefined) ev.popcorn2Y = popcorn2Y;
      const popcorn2C = encodeVariationParam(v.popcorn2C, geometryNumber);
      if (popcorn2C !== undefined) ev.popcorn2C = popcorn2C;
      const separationX = encodeVariationParam(v.separationX, geometryNumber);
      if (separationX !== undefined) ev.separationX = separationX;
      const separationXInside = encodeVariationParam(
        v.separationXInside,
        geometryNumber,
      );
      if (separationXInside !== undefined)
        ev.separationXInside = separationXInside;
      const separationY = encodeVariationParam(v.separationY, geometryNumber);
      if (separationY !== undefined) ev.separationY = separationY;
      const separationYInside = encodeVariationParam(
        v.separationYInside,
        geometryNumber,
      );
      if (separationYInside !== undefined)
        ev.separationYInside = separationYInside;
      const wedgeAngle = encodeVariationParam(v.wedgeAngle, geometryNumber);
      if (wedgeAngle !== undefined) ev.wedgeAngle = wedgeAngle;
      const wedgeHole = encodeVariationParam(v.wedgeHole, geometryNumber);
      if (wedgeHole !== undefined) ev.wedgeHole = wedgeHole;
      const wedgeCount = encodeVariationParam(v.wedgeCount, geometryNumber);
      if (wedgeCount !== undefined) ev.wedgeCount = wedgeCount;
      const wedgeSwirl = encodeVariationParam(v.wedgeSwirl, geometryNumber);
      if (wedgeSwirl !== undefined) ev.wedgeSwirl = wedgeSwirl;
      const wedgeJuliaPower = encodeVariationParam(
        v.wedgeJuliaPower,
        geometryNumber,
      );
      if (wedgeJuliaPower !== undefined) ev.wedgeJuliaPower = wedgeJuliaPower;
      const wedgeJuliaDist = encodeVariationParam(
        v.wedgeJuliaDist,
        geometryNumber,
      );
      if (wedgeJuliaDist !== undefined) ev.wedgeJuliaDist = wedgeJuliaDist;
      const wedgeJuliaCount = encodeVariationParam(
        v.wedgeJuliaCount,
        geometryNumber,
      );
      if (wedgeJuliaCount !== undefined) ev.wedgeJuliaCount = wedgeJuliaCount;
      const wedgeJuliaAngle = encodeVariationParam(
        v.wedgeJuliaAngle,
        geometryNumber,
      );
      if (wedgeJuliaAngle !== undefined) ev.wedgeJuliaAngle = wedgeJuliaAngle;
      const augerFreq = encodeVariationParam(v.augerFreq, geometryNumber);
      if (augerFreq !== undefined) ev.augerFreq = augerFreq;
      const augerWeight = encodeVariationParam(v.augerWeight, geometryNumber);
      if (augerWeight !== undefined) ev.augerWeight = augerWeight;
      const augerSym = encodeVariationParam(v.augerSym, geometryNumber);
      if (augerSym !== undefined) ev.augerSym = augerSym;
      const augerScale = encodeVariationParam(v.augerScale, geometryNumber);
      if (augerScale !== undefined) ev.augerScale = augerScale;
      const mobiusReA = encodeVariationParam(v.mobiusReA, geometryNumber);
      if (mobiusReA !== undefined) ev.mobiusReA = mobiusReA;
      const mobiusImA = encodeVariationParam(v.mobiusImA, geometryNumber);
      if (mobiusImA !== undefined) ev.mobiusImA = mobiusImA;
      const mobiusReB = encodeVariationParam(v.mobiusReB, geometryNumber);
      if (mobiusReB !== undefined) ev.mobiusReB = mobiusReB;
      const mobiusImB = encodeVariationParam(v.mobiusImB, geometryNumber);
      if (mobiusImB !== undefined) ev.mobiusImB = mobiusImB;
      const mobiusReC = encodeVariationParam(v.mobiusReC, geometryNumber);
      if (mobiusReC !== undefined) ev.mobiusReC = mobiusReC;
      const mobiusImC = encodeVariationParam(v.mobiusImC, geometryNumber);
      if (mobiusImC !== undefined) ev.mobiusImC = mobiusImC;
      const mobiusReD = encodeVariationParam(v.mobiusReD, geometryNumber);
      if (mobiusReD !== undefined) ev.mobiusReD = mobiusReD;
      const mobiusImD = encodeVariationParam(v.mobiusImD, geometryNumber);
      if (mobiusImD !== undefined) ev.mobiusImD = mobiusImD;
      return ev;
    });
  return active.length > 0 ? active : undefined;
}
