/**
 * Pure interpolation between two IFS systems — the dependency-free core of
 * the system-morphing feature: when a replace-load (preset /
 * Surprise Me / gallery) swaps in a new attractor, a follow-up driver tweens
 * through this module's {@link lerpSystem} instead of snapping straight to
 * the target. A {@link MorphSystem} is the attractor-SHAPING subset of a
 * generation request — transforms, the optional final-transform lens, and
 * kaleidoscope symmetry — deliberately excluding point count, colors, and
 * palettes: the app adopts the target's instantly, so only the geometry that
 * actually shapes the attractor morphs.
 *
 * `t <= 0` and `t >= 1` return `a`/`b` BY REFERENCE — byte-identical to a
 * plain load of that endpoint, no synthesized defaults materialized. A
 * follow-up driver's final sample relies on this: it must be `=== to`. Every
 * intermediate (`0 < t < 1`) is a freshly built system.
 *
 * A handful of decisions make the interpolation feel intentional rather than
 * mechanical:
 * - Rotation lerps through the NEAREST turn ({@link nearestAngle}), not raw
 *   numeric distance: 350° -> 10° morphs as a +20° turn through 360°, never
 *   backward through -340°.
 * - A transform-count mismatch pads the shorter side with phantom copies of
 *   the longer side's surplus maps at resolved weight 0 (same geometry, only
 *   the weight is forced), so extra maps fade in/out in place instead of
 *   sliding in from the origin. This relies on {@link lerp}'s
 *   `a + (b - a) * t` form, which returns the shared value EXACTLY when both
 *   sides are equal — the padded geometry stays bit-pinned across the whole
 *   morph.
 * - Flat <-> 4D morphs stay continuous: an absent `w.scale` derives from the
 *   endpoint's own mean spatial contraction (`affine4.ts`'s
 *   `meanContraction`, the same formula `toTransform4` itself falls back
 *   to), and a pair only grows a `w` block when `isFlatTransform` calls at
 *   least one side genuinely non-flat — a flat-flat pair stays w-less so it
 *   never flips `systemIsFlat` mid-morph for no visual gain.
 * - Negative scale lerps straight through zero on purpose: the momentary
 *   planar collapse is the correct mirror fold-through, not a case to dodge.
 * - A variation list present on only one side (a lens fading in, a map
 *   gaining its first variation) fades against the other side's IMPLICIT
 *   `[linear 1]`: an absent or all-inactive list leaves the map affine, and
 *   that is what it renders. Fading from nothing instead shrank the attractor
 *   toward a point near the empty end. See {@link lerpVariations}.
 * - The chain twist is a fixed rigid motion per orbit link, so it glides:
 *   angles through the nearest turn, offsets linearly, an absent field
 *   reading as the neutral twist. See {@link lerpTwist}. The Menger carve's
 *   twist glides the same way, an absent rotation reading as that family's
 *   own default; its carve depth pops. See {@link lerpMengerTwist}.
 * - `symmetry`'s order/plane/twist are discrete and cannot interpolate, but its
 *   VISUAL WEIGHT can: when the two sides' kaleidoscopes differ —
 *   the identity tuple is (order, plane, twist), see {@link lerpSymmetry} —
 *   `a`'s fades out over the first half (`blend` 1 -> 0, see
 *   `SymmetryParams.blend`) and `b`'s fades in over the second — continuous
 *   at the midpoint, where both ends sit at blend 0 (bit-identical to order
 *   1, per `prepareChaosGame`). A matching pair stays untouched and an
 *   order-1 side needs no fade (it has no copies) — both ride by reference.
 * - The fold's three lengths (`Variation.minRadius`/`fixedRadius`/
 *   `boxLimit`) lerp like any other absent-means-default optional number
 *   ({@link lerpOptional}), but the default they resolve an absent side
 *   through is the CLASSIC length (`variations.ts`'s `SPHERE_FOLD_MIN_RADIUS`/
 *   `SPHERE_FOLD_FIXED_RADIUS`/`BOX_FOLD_LIMIT`), never a synthesized 0 — so
 *   `minRadius: 0.3` against an absent side morphs 0.3 -> 0.5, not 0.3 -> 0.
 *   Both sides absent stays absent, keeping an unparameterized morph
 *   byte-identical to before those fields existed.
 * - `Transform.finish` (the optional per-transform surface shading — see
 *   `types.ts`'s {@link SurfaceFinish}) lerps the identical way, one field
 *   family over: each of its six fields goes through {@link lerpOptional}
 *   with ITS OWN classic value (`surface-finish.ts`'s
 *   `CLASSIC_SURFACE_FINISH`) as the absent side's fallback, so
 *   `metalness: 1` against a side that omits it (the field OR the whole
 *   `finish` object) morphs 1 -> 0, never toward a synthesized hole, and a
 *   field absent on both sides stays absent. Both `finish` objects absent
 *   stays absent, keeping an unparameterized morph byte-identical to before
 *   the field existed.
 * - `Transform.post` (the per-transform POST-AFFINE — flam3's `post=`)
 *   lerps the fold lengths' rule one matrix up: every entry and translation
 *   component goes through {@link lerpPost} with the IDENTITY as the absent
 *   side's fallback (absence renders the identity map, so that is what a
 *   one-sided post fades from and to), and both sides absent stays absent.
 *   An endpooint pair that never authored a post morphs byte-identically to
 *   before the field existed.
 * - `Transform.chaos` (graph-directed selection rows) lerps entrywise with
 *   the absent side reading all-1s at the other side's length, and an
 *   all-1s result is dropped — see {@link lerpChaos}. A transform-count
 *   mismatch needs no extra rule: the phantom padding copies the surplus
 *   map's row verbatim (like every other metadata field), and rows shorter
 *   than the paired side's pad with 1s inside the entry lerp.
 * - `Transform.emitter` (the condensation shape) lerps NUMERICALLY only
 *   when both sides carry STRUCTURALLY EQUAL specs — same part count,
 *   same per-part primitive kind and combine op, same gear tooth count (a
 *   discrete sector count, `symmetry.order`'s treatment) — in which case
 *   each part's numeric shape params and pose lerp (the transform's own
 *   TRS, the shape's pose, already lerps as affine fields). ANY OTHER
 *   pair — one-sided, or structurally mismatched — POPS to the TARGET
 *   side's spec (or absence) from the morph's first intermediate, the
 *   scheduled-hybrid block's placement: there is no meaningful midpoint
 *   between two different shapes, and the slot-per-slot pairing
 *   {@link lerpTransformPair} is built on has no room to split one slot
 *   into two fading transforms. A transform-COUNT mismatch still fades an
 *   emitter map by weight for free — the phantom padding copies the
 *   surplus map, emitter included, and only its weight animates. See
 *   {@link lerpEmitter}; endpoints stay exact by {@link lerpSystem}'s
 *   by-reference returns.
 * - The scene's sphere-inversion block (`sphere-inversion.ts`'s authored
 *   form) is NOT part of {@link MorphSystem} and never interpolates: a
 *   replace-load applies the TARGET's block from the leg's first push, the
 *   scheduled-hybrid placement. Interpolating even within one arrangement is
 *   not trivially sound — a radius fraction or seed length moving between two
 *   admitted values can pass through a refused one (a shell sphere through a
 *   generator centre is a plane image; a seed can enter one generator ball
 *   and empty the orbit), and the depth is an integer.
 */
import { composeAffine } from "./affine";
import {
  composeAffine4,
  isFlatTransform,
  meanContraction,
  systemIsFlat,
  toTransform4,
} from "./affine4";
import type { Affine } from "./types";
/** The identity post the one-sided `lerpPost` falls back to — a fresh
 * row-major identity and zero translation, matching `isIdentityAffine`'s
 * exact shape. */
const IDENTITY_POST_M = [1, 0, 0, 0, 1, 0, 0, 0, 1];
import type { CondensationDepthBand } from "./condensation-de";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  resolveFinalColor,
} from "./chaos-game";
import { MENGER_TWIST_DEFAULTS, resolveMengerTwist } from "./menger-twist";
import type { MengerTwistAuthored } from "./menger-twist";
import { DEFAULT_SHAPE_TRAP_THRESHOLD } from "./shape-trap";
import type { ShapePart, ShapePose, ShapeSpec } from "./shapes";
import { isLatticeTilingSpec } from "./tiling";
import type { TilingSpec } from "./tiling";
import type { SphairahedronAuthored } from "./sphairahedron";
import { resolveTwist } from "./twist";
import type { TwistAuthored } from "./twist";
import { CLASSIC_SURFACE_FINISH } from "./surface-finish";
import { transformFadesAtRoot } from "./surface-opacity";
import { DIELECTRIC_IOR } from "./surface-dielectric";
import {
  PATTERN_DEFAULT_SCALE,
  resolveSurfacePattern,
} from "./surface-pattern";
import type {
  ShapeTrap,
  SurfaceFinish,
  SurfaceOptics,
  SurfacePattern,
  SymmetryParams,
  Transform,
  Variation,
  VariationType,
  Vec3,
  WExtension,
  WPostExtension,
} from "./types";
import {
  BOX_FOLD_LIMIT,
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_CURL_C1,
  CLASSIC_CURL_C2,
  CLASSIC_JULIA_DIST,
  CLASSIC_JULIA_POWER,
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
  CLASSIC_FLUX_PARAMS,
  CLASSIC_MODULUS_PARAMS,
  CLASSIC_SPLITS_PARAMS,
  CLASSIC_STRIPES_PARAMS,
  CLASSIC_WHORL_PARAMS,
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
  SPHERE_FOLD_FIXED_RADIUS,
  SPHERE_FOLD_MIN_RADIUS,
  isActiveVariation,
  isFoldVariationType,
  resolveFoldRadii,
} from "./variations";

/**
 * The attractor-shaping subset of a generation request that a morph
 * interpolates: the base maps, the optional final-transform lens, and
 * kaleidoscope symmetry. Point count, colors, and palettes are deliberately
 * NOT here — the app adopts the target's instantly rather than tweening
 * them, so a morph only animates the geometry that actually shapes the
 * attractor.
 */
export interface MorphSystem {
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  /**
   * The scene's optional shape-trap color block ({@link ShapeTrap}) —
   * carried so a trap POSE can glide between two trapped keyframes of the
   * SAME shape. Interpolation rule ({@link lerpShapeTrap}): both sides
   * trapped with DEEPLY-EQUAL specs and the same mode lerp their
   * position/rotation/scale/threshold/fade through the absent-means-classic
   * fallbacks. Geometry and its inclusive level band are discrete render
   * topology, so they POP to the TARGET's settings from the first
   * intermediate even while those same-shape color/pose fields glide. Any
   * other pair — one-sided, a different shape, a different mode — pops the
   * whole target block (there is no meaningful midpoint between two shapes).
   * Absent on both sides stays absent, and the
   * endpoints are exact by {@link lerpSystem}'s by-reference returns.
   * Optional (`undefined` and `null` both mean "no trap") so every
   * existing caller's plain `{transforms, finalTransform, symmetry}`
   * object stays valid.
   */
  shapeTrap?: ShapeTrap | null;
  /**
   * Surface condensation's inclusive word-depth band. It is discrete scene
   * structure, so intermediate samples adopt the target block immediately;
   * the exact endpoints still return by reference.
   */
  condensationDepthBand?: CondensationDepthBand | null;
  /**
   * The scene's optional space-tiling block (`fractal/tiling.ts`'s
   * {@link TilingSpec}) — carried so the block's placement in a morph is
   * ONE rule ({@link lerpTiling}). The group is discrete — never
   * interpolated — so the target's block pops at the leg's first push, the
   * scheduled-hybrid placement (a replace-load applies the TARGET's block
   * from the first generation). The optional clip follows the shape-trap
   * precedent: a deeply-equal clip rides the target's verbatim, any other
   * pair pops the target's whole block. Absent on both sides stays absent,
   * and the endpoints are exact by {@link lerpSystem}'s by-reference
   * returns. Optional (`undefined` and `null` both mean "no tiling") so
   * every existing caller's plain object stays valid.
   */
  tiling?: TilingSpec | null;
  /**
   * The scene's optional sphairahedron block (`fractal/sphairahedron.ts`'s
   * {@link SphairahedronAuthored}) — carried so the block's placement in a
   * morph is ONE rule ({@link lerpSphairahedron}), and it is the FIRST
   * subject block that INTERPOLATES: two same-family endpoints with the
   * same finiteness lerp their moduli (and, between two finite
   * constructions, the inversion sphere's centre and radius — the
   * quasi-sphere deforms continuously with J, measured in the study), and
   * the intermediates resolve through `buildSphairahedron`, the
   * construction-existence path, NOT the document resolver — the region is
   * NOT convex (the type-1 cusp and its moduli swap are both in-region;
   * their midpoint is not), so a region gate on midpoints would break a
   * legal morph mid-glide, and out-of-region intermediates render
   * coherently (measured). Every other pair — cross-family,
   * infinite↔finite, one-sided — pops the target's whole block (the
   * scheduled-hybrid placement), disclosed by the morph driver. Absent on
   * both sides stays absent, and the endpoints are exact by
   * {@link lerpSystem}'s by-reference returns. Optional (`undefined` and
   * `null` both mean "no block") so every existing caller's plain object
   * stays valid.
   */
  sphairahedron?: SphairahedronAuthored | null;
  /**
   * The scene's optional chain-twist block ({@link TwistAuthored}), carried
   * so the twist glides between two keyframes ({@link lerpTwist}). Only
   * the escape-time and bulb estimators read it. Absent on both sides stays
   * absent, and the endpoints are exact by {@link lerpSystem}'s
   * by-reference returns. Optional (`undefined` and `null` both mean "no
   * twist") so every existing caller's plain object stays valid.
   */
  chainTwist?: TwistAuthored | null;
  /**
   * The scene's optional Menger-carve block ({@link MengerTwistAuthored}),
   * carried so the carve's twist glides between two keyframes
   * ({@link lerpMengerTwist}). Its carve depth is a whole number of levels
   * and pops to the target's. Only a Surface leg draws the intermediates:
   * the Points cloud samples the target's block from a morph's first push.
   * Absent on both sides stays absent, and the endpoints are exact by
   * {@link lerpSystem}'s by-reference returns. Optional (`undefined` and
   * `null` both mean "no block") so every existing caller's plain object
   * stays valid.
   */
  mengerTwist?: MengerTwistAuthored | null;
}

/** The three w-mixing planes shared by {@link WExtension}'s `rotation` and
 * `shear` sub-objects (both `Pick<Rotation4 | Shear4, "xw" | "yw" | "zw">`,
 * structurally identical) — one shape lets {@link lerpWPlanes} serve both. */
type WPlanes = { xw?: number; yw?: number; zw?: number };

const ZERO_VEC3: Vec3 = [0, 0, 0];
const TWO_PI = Math.PI * 2;

/** `a + (b - a) * t`, not `(1 - t) * a + t * b`: when `a === b` this form
 * returns that value EXACTLY (`x + 0 * t === x`), which the surplus-map
 * padding and flat-pair geometry pinning both rely on to stay bit-exact
 * across the whole morph. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shift `angle` by a multiple of `period` (default 2π) so it lands within
 * half a period of `reference` — the nearest representative of the same
 * rotation, so a component never lerps the "long way around" (350° -> 10°
 * turns +20° through 360°, not -340°). Exported as the one nearest-turn
 * rule: the Surface look morph turns its light azimuth (period 360°) and
 * the pentagrid floor's phases (period 1) and rotation (period 72°) by it. */
export function nearestAngle(
  reference: number,
  angle: number,
  period: number = TWO_PI,
): number {
  const half = period / 2;
  let delta = (angle - reference) % period;
  if (delta > half) delta -= period;
  if (delta < -half) delta += period;
  return reference + delta;
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Euler-XYZ rotation lerp: each component goes through {@link nearestAngle}
 * before the numeric lerp, so the turn is always the short way around. */
function lerpRotation(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    lerp(a[0], nearestAngle(a[0], b[0]), t),
    lerp(a[1], nearestAngle(a[1], b[1]), t),
    lerp(a[2], nearestAngle(a[2], b[2]), t),
  ];
}

/** Absent-means-`fallback` scalar lerp, shared by every optional numeric
 * field (`weight`, `colorSpeed`, `w.position`, each w-mixing plane) — plus
 * `colorIndex`, whose `fallback` is `derivedColorIndex(i, n)`
 * rather than a constant (see {@link lerpTransforms}): absent on both sides
 * stays absent, otherwise both sides resolve through `fallback` and lerp. */
function lerpOptional(
  a: number | undefined,
  b: number | undefined,
  fallback: number,
  t: number,
): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  return lerp(a ?? fallback, b ?? fallback, t);
}

/** {@link lerpOptional}'s Vec3 shape, for `Transform.shear` (absent ⇒
 * `[0,0,0]`). */
function lerpOptionalVec3(
  a: Vec3 | undefined,
  b: Vec3 | undefined,
  t: number,
): Vec3 | undefined {
  if (a === undefined && b === undefined) return undefined;
  return lerpVec3(a ?? ZERO_VEC3, b ?? ZERO_VEC3, t);
}

/** {@link WExtension.rotation}/`.shear`'s shared shape: each plane absent ⇒
 * 0, emitted UNLESS absent on both sides, and the whole sub-object omitted
 * when nothing gets emitted. */
function lerpWPlanes(
  a: WPlanes | undefined,
  b: WPlanes | undefined,
  t: number,
): WPlanes | undefined {
  const result: WPlanes = {};
  const xw = lerpOptional(a?.xw, b?.xw, 0, t);
  if (xw !== undefined) result.xw = xw;
  const yw = lerpOptional(a?.yw, b?.yw, 0, t);
  if (yw !== undefined) result.yw = yw;
  const zw = lerpOptional(a?.zw, b?.zw, 0, t);
  if (zw !== undefined) result.zw = zw;
  return Object.keys(result).length === 0 ? undefined : result;
}

/** One type's pooled data: the summed weight plus whichever fold lengths and
 * authored variation parameters its entries carried — the shape
 * {@link lerpVariations} unions across both sides. */
type VariationInfo = {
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
function lerpVariations(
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
    const boxLimit = lerpOptional(
      av?.boxLimit,
      bv?.boxLimit,
      BOX_FOLD_LIMIT,
      t,
    );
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
    return result;
  });
}

/**
 * `Transform.chaos` for a pair: entrywise lerp, the absent side reading
 * ALL-1s at the other side's length (1 is the field's absent-means default —
 * see `types.ts`'s {@link Transform.chaos} — so a row fades toward "no
 * constraint", never toward a synthesized 0 that would starve maps out of
 * selection mid-morph; the fold lengths' classic-fallback rule applied to
 * selection). Two present rows of different lengths pad the shorter with 1s
 * the same way. An all-1s RESULT is ABSENT — `lerp(1, 1, t)` is exactly 1
 * (the `a + (b - a) * t` form), so a trivial-vs-absent pair emits nothing at
 * every `t` and an unauthored morph stays byte-identical to before the field
 * existed; the endpoints themselves are exact by {@link lerpSystem}'s
 * by-reference returns.
 */
function lerpChaos(
  a: number[] | undefined,
  b: number[] | undefined,
  t: number,
): number[] | undefined {
  if (a === undefined && b === undefined) return undefined;
  const length = Math.max(a?.length ?? 0, b?.length ?? 0);
  const result = new Array<number>(length);
  let trivial = true;
  for (let j = 0; j < length; j++) {
    const value = lerp(a?.[j] ?? 1, b?.[j] ?? 1, t);
    result[j] = value;
    if (value !== 1) trivial = false;
  }
  return trivial ? undefined : result;
}

/**
 * Whether two emitter specs are the SAME SHAPE, structurally — the identity
 * {@link lerpEmitter} keys its numeric-lerp arm on: equal part counts, and
 * per part an equal primitive `kind`, an equal `combine` op, and equal
 * discrete primitive identity: a gear's `teeth` count and a mesh's catalog
 * id. Neither can interpolate, exactly like `symmetry.order` (a fractional
 * tooth count would round through `resolveGearTeeth` into mid-morph pops,
 * and there is no midpoint asset between two mesh ids). Pose
 * PRESENCE deliberately does not join the identity: an absent pose field
 * is the identity value, so it lerps numerically through its fallback like
 * any optional field.
 */
function emitterStructurallyEqual(a: ShapeSpec, b: ShapeSpec): boolean {
  if (a.parts.length !== b.parts.length) return false;
  for (let i = 0; i < a.parts.length; i++) {
    const pa = a.parts[i];
    const pb = b.parts[i];
    if (pa.combine !== pb.combine) return false;
    if (pa.primitive.kind !== pb.primitive.kind) return false;
    if (
      pa.primitive.kind === "gear" &&
      pb.primitive.kind === "gear" &&
      pa.primitive.teeth !== pb.primitive.teeth
    ) {
      return false;
    }
    if (
      pa.primitive.kind === "mesh" &&
      pb.primitive.kind === "mesh" &&
      pa.primitive.meshId !== pb.primitive.meshId
    ) {
      return false;
    }
  }
  return true;
}

/** A shape part's pose for a structurally-equal pair: `offset` through the
 * zero fallback ({@link lerpOptionalVec3}), `rotate` through the
 * nearest-turn Euler lerp with the zero fallback (emitted when either side
 * has one), `scale` through the identity fallback 1 ({@link lerpOptional});
 * absent-on-both fields stay absent, and an all-absent pose stays absent. */
function lerpShapePose(
  a: ShapePose | undefined,
  b: ShapePose | undefined,
  t: number,
): ShapePose | undefined {
  if (a === undefined && b === undefined) return undefined;
  const result: ShapePose = {};
  const offset = lerpOptionalVec3(a?.offset, b?.offset, t);
  if (offset !== undefined) result.offset = offset;
  if (a?.rotate !== undefined || b?.rotate !== undefined) {
    result.rotate = lerpRotation(
      a?.rotate ?? ZERO_VEC3,
      b?.rotate ?? ZERO_VEC3,
      t,
    );
  }
  const scale = lerpOptional(a?.scale, b?.scale, 1, t);
  if (scale !== undefined) result.scale = scale;
  return Object.keys(result).length === 0 ? undefined : result;
}

/** One structurally-equal part pair: every numeric shape param lerps
 * ({@link lerp} — same-kind established by
 * {@link emitterStructurallyEqual}, which is what makes the casts below
 * sound), the pose through {@link lerpShapePose}. */
function lerpEmitterPart(a: ShapePart, b: ShapePart, t: number): ShapePart {
  const pa = a.primitive;
  const pb = b.primitive;
  let primitive: ShapePart["primitive"];
  switch (pa.kind) {
    case "sphere": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "sphere" }>;
      primitive = { kind: "sphere", radius: lerp(pa.radius, q.radius, t) };
      break;
    }
    case "box": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "box" }>;
      primitive = { kind: "box", half: lerpVec3(pa.half, q.half, t) };
      break;
    }
    case "torus": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "torus" }>;
      primitive = {
        kind: "torus",
        major: lerp(pa.major, q.major, t),
        minor: lerp(pa.minor, q.minor, t),
      };
      break;
    }
    case "capsule": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "capsule" }>;
      primitive = {
        kind: "capsule",
        a: lerpVec3(pa.a, q.a, t),
        b: lerpVec3(pa.b, q.b, t),
        radius: lerp(pa.radius, q.radius, t),
      };
      break;
    }
    case "gear": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "gear" }>;
      primitive = {
        kind: "gear",
        // Equal by the structural identity — carried, never lerped.
        teeth: pa.teeth,
        radius: lerp(pa.radius, q.radius, t),
        tooth: [
          lerp(pa.tooth[0], q.tooth[0], t),
          lerp(pa.tooth[1], q.tooth[1], t),
        ],
        // `hole` 0 means NO bore (shapes.ts) — still a plain numeric lerp:
        // the term fades in continuously as the value leaves 0.
        hole: lerp(pa.hole, q.hole, t),
        halfHeight: lerp(pa.halfHeight, q.halfHeight, t),
      };
      break;
    }
    case "mesh": {
      // Equal by structural identity — a catalog asset is discrete, while
      // the part pose around it remains free to glide below.
      primitive = { kind: "mesh", meshId: pa.meshId };
      break;
    }
  }
  const part: ShapePart = { primitive, combine: a.combine };
  const pose = lerpShapePose(a.pose, b.pose, t);
  if (pose !== undefined) part.pose = pose;
  return part;
}

/**
 * `Transform.emitter` for a pair (see the module header's bullet): both
 * absent stays absent; both present AND structurally equal
 * ({@link emitterStructurallyEqual}) lerps every numeric shape param and
 * pose field ({@link lerpEmitterPart} — the transform's own TRS, the
 * shape's pose, already lerps as ordinary affine fields); ANY other pair —
 * one-sided or structurally mismatched — POPS to the TARGET side `b`'s
 * spec (or absence) from the first intermediate, the scheduled-hybrid
 * block's placement (there is no meaningful midpoint between two different
 * shapes, and the slot pairing has no room to split one slot in two). The
 * popped spec rides BY REFERENCE — intermediates are consumed, never
 * mutated, and the endpoints are exact via {@link lerpSystem}'s
 * by-reference returns regardless.
 */
function lerpEmitter(
  a: ShapeSpec | undefined,
  b: ShapeSpec | undefined,
  t: number,
): ShapeSpec | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined || b === undefined || !emitterStructurallyEqual(a, b)) {
    return b;
  }
  return {
    parts: a.parts.map((part, i) => lerpEmitterPart(part, b.parts[i], t)),
  };
}

/**
 * `Transform.w` for a pair: `undefined` unless {@link isFlatTransform} calls
 * at least one side genuinely non-flat (a flat-flat pair would otherwise
 * flip `systemIsFlat` mid-morph for no visual gain — see the module
 * header). Otherwise every field lerps with its documented absent-default
 * EXCEPT `scale`, which is always emitted, resolving an absent side to that
 * side's OWN mean spatial contraction ({@link meanContraction} of its
 * unlerped 3D `scale`) rather than `1` — the same derivation `toTransform4`
 * itself uses, so a w-less side morphs exactly as if it had been lifted all
 * along.
 */
function lerpW(a: Transform, b: Transform, t: number): WExtension | undefined {
  if (isFlatTransform(a) && isFlatTransform(b)) return undefined;

  const result: WExtension = {
    scale: lerp(
      a.w?.scale ?? meanContraction(a.scale),
      b.w?.scale ?? meanContraction(b.scale),
      t,
    ),
  };

  const position = lerpOptional(a.w?.position, b.w?.position, 0, t);
  if (position !== undefined) result.position = position;

  const rotation = lerpWPlanes(a.w?.rotation, b.w?.rotation, t);
  if (rotation !== undefined) result.rotation = rotation;

  const shear = lerpWPlanes(a.w?.shear, b.w?.shear, t);
  if (shear !== undefined) result.shear = shear;

  const post = lerpWPost(a.w?.post, b.w?.post, t);
  if (post !== undefined) result.post = post;

  return result;
}

/**
 * `WExtension.post` (the post's w-plane block) for a pair: each field
 * lerps against its IDENTITY when one side lacks it — position 0, scale 1
 * (not the pre-affine's derived mean; see `WPostExtension`), planes 0 —
 * so a one-sided block fades from and to what absence renders. Both sides
 * absent stays absent, and the block is omitted when nothing is emitted.
 */
function lerpWPost(
  a: WPostExtension | undefined,
  b: WPostExtension | undefined,
  t: number,
): WPostExtension | undefined {
  if (a === undefined && b === undefined) return undefined;
  const result: WPostExtension = {};
  const position = lerpOptional(a?.position, b?.position, 0, t);
  if (position !== undefined) result.position = position;
  const scale = lerpOptional(a?.scale, b?.scale, 1, t);
  if (scale !== undefined) result.scale = scale;
  const rotation = lerpWPlanes(a?.rotation, b?.rotation, t);
  if (rotation !== undefined) result.rotation = rotation;
  const shear = lerpWPlanes(a?.shear, b?.shear, t);
  if (shear !== undefined) result.shear = shear;
  return Object.keys(result).length === 0 ? undefined : result;
}

/**
 * `Transform.finish` for a pair: each of the six fields lerps
 * INDEPENDENTLY through {@link lerpOptional}, with that field's OWN
 * `CLASSIC_SURFACE_FINISH` value (`surface-finish.ts`) as the absent side's
 * fallback — `metalness: 1` against a side that omits `finish` entirely, or
 * that carries a `finish` but omits `metalness`, morphs 1 -> 0 either way,
 * never toward a synthesized hole. Same "build then drop if empty" shape as
 * {@link lerpWPlanes} rather than {@link lerpW}'s flatness-gated shape (a
 * finish has no cross-field identity predicate to key an early return on):
 * `undefined` whenever nothing in the built object survives, which is
 * exactly when every field was absent on BOTH sides — including when both
 * `a`/`b` themselves have no `finish` at all.
 */
function lerpFinish(
  a: SurfaceFinish | undefined,
  b: SurfaceFinish | undefined,
  t: number,
): SurfaceFinish | undefined {
  const result: SurfaceFinish = {};
  const specular = lerpOptional(
    a?.specular,
    b?.specular,
    CLASSIC_SURFACE_FINISH.specular,
    t,
  );
  if (specular !== undefined) result.specular = specular;
  const shininess = lerpOptional(
    a?.shininess,
    b?.shininess,
    CLASSIC_SURFACE_FINISH.shininess,
    t,
  );
  if (shininess !== undefined) result.shininess = shininess;
  const metalness = lerpOptional(
    a?.metalness,
    b?.metalness,
    CLASSIC_SURFACE_FINISH.metalness,
    t,
  );
  if (metalness !== undefined) result.metalness = metalness;
  const reflect = lerpOptional(
    a?.reflect,
    b?.reflect,
    CLASSIC_SURFACE_FINISH.reflect,
    t,
  );
  if (reflect !== undefined) result.reflect = reflect;
  const transmit = lerpOptional(
    a?.transmit,
    b?.transmit,
    CLASSIC_SURFACE_FINISH.transmit,
    t,
  );
  if (transmit !== undefined) result.transmit = transmit;
  const reflectionTint = lerpOptional(
    a?.reflectionTint,
    b?.reflectionTint,
    CLASSIC_SURFACE_FINISH.reflectionTint,
    t,
  );
  if (reflectionTint !== undefined) result.reflectionTint = reflectionTint;
  return Object.keys(result).length === 0 ? undefined : result;
}

/**
 * Pattern morphing keeps discrete family/orientation changes invisible by
 * crossing strength through zero. Absence is the sole `none` state. Numeric
 * leaves interpolate through their core defaults and stay sparse when both
 * sides omit them; the outer endpoint fast paths still return authored
 * systems by reference.
 */
function lerpSurfacePattern(
  a: SurfacePattern | undefined,
  b: SurfacePattern | undefined,
  t: number,
): SurfacePattern | undefined {
  if (a === b) return a;
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) {
    const resolved = resolveSurfacePattern(b);
    return { ...b!, strength: resolved.strength * t };
  }
  if (b === undefined) {
    const resolved = resolveSurfacePattern(a);
    return { ...a, strength: resolved.strength * (1 - t) };
  }

  const ra = resolveSurfacePattern(a);
  const rb = resolveSurfacePattern(b);
  const sameIdentity = a.kind === b.kind && ra.axis === rb.axis;
  if (sameIdentity) {
    const result: SurfacePattern = { kind: a.kind, axis: a.axis };
    const scale = lerpOptional(
      a.scale,
      b.scale,
      PATTERN_DEFAULT_SCALE[a.kind],
      t,
    );
    if (scale !== undefined) result.scale = scale;
    const strength = lerpOptional(a.strength, b.strength, 1, t);
    if (strength !== undefined) result.strength = strength;
    return result;
  }

  const selected = t < 0.5 ? a : b;
  const strength =
    t < 0.5 ? ra.strength * (1 - 2 * t) : rb.strength * (2 * t - 1);
  return {
    ...selected,
    scale: lerp(ra.scale, rb.scale, t),
    strength,
  };
}

/**
 * The optical model's morph ({@link SurfaceOptics} — `lerpSurfacePattern`'s
 * rule without the strength fade, because the transport has no per-slot
 * weight to fade): the model is DISCRETE, so its boundary must be defined —
 * same model on both sides (including both absent) lerps `scale`
 * continuously through the default-1 fallback, `distortion` through the
 * default-0 fallback (the straight state) and `ior` through the qualified
 * `DIELECTRIC_IOR` fallback (absent on one side morphs
 * default <-> authored, endpoint-exact, sparse when both sides omit it); a
 * model CHANGE is a different optical object with no meaningful midpoint,
 * so the whole block pops at t = 0.5 — the pattern's own family-change
 * rule, minus the strength ramp it has and optics has no use for. Both
 * sides absent stays absent (never a synthesized block); endpoints are
 * exact by {@link lerpSystem}'s by-reference returns. The ior lerp stays
 * inside the resolver's band by convexity: both endpoints in band, the
 * interpolation strictly between them (t = 0/1 return the endpoints'
 * authored-or-default values exactly).
 */
function lerpSurfaceOptics(
  a: SurfaceOptics | undefined,
  b: SurfaceOptics | undefined,
  t: number,
): SurfaceOptics | undefined {
  if (a === b) return a;
  if (a === undefined && b === undefined) return undefined;
  if (a?.model !== b?.model) return t < 0.5 ? a : b;

  const result: SurfaceOptics = { model: a!.model };
  const scale = lerpOptional(a?.scale, b?.scale, 1, t);
  if (scale !== undefined) result.scale = scale;
  const distortion = lerpOptional(a?.distortion, b?.distortion, 0, t);
  if (distortion !== undefined) result.distortion = distortion;
  const ior = lerpOptional(a?.ior, b?.ior, DIELECTRIC_IOR, t);
  if (ior !== undefined) result.ior = ior;
  return result;
}

/**
 * The per-transform POST-AFFINE's morph: each of the nine matrix entries
 * and three translation components lerps with the IDENTITY as the absent
 * side's fallback — the fold lengths' rule (the classic value, never a
 * synthesized zero), because absence renders the identity map and that is
 * what a one-sided post must fade from and to. Both sides absent stays
 * absent; the result is written sparse-but-complete (a present pair always
 * lerps to a full post object). Endpoint-exact by construction: at t = 0
 * every entry equals `a`'s (or the identity), at t = 1 `b`'s.
 */
function lerpPost(
  a: Affine | undefined,
  b: Affine | undefined,
  t: number,
): Affine | undefined {
  if (a === undefined && b === undefined) return undefined;
  const ma = a?.m ?? IDENTITY_POST_M;
  const mb = b?.m ?? IDENTITY_POST_M;
  const ta = a?.t ?? [0, 0, 0];
  const tb = b?.t ?? [0, 0, 0];
  const m = ma.map((v, i) => lerp(v, mb[i], t));
  const post: Affine = {
    m,
    t: [lerp(ta[0], tb[0], t), lerp(ta[1], tb[1], t), lerp(ta[2], tb[2], t)],
  };
  return post;
}

/** Lerp one paired transform, field by field, assigning `id` from the pair's
 * position rather than either side's own id (mid-morph ids are
 * display-only — see the module header). `colorIndexFallback` is the
 * absent-side default for `colorIndex` — passed in rather than
 * derived here, since it depends on the pair's INDEX and the system's map
 * COUNT, neither of which this function knows; see {@link lerpTransforms}
 * and {@link lerpFinalTransform} for the two callers' fallback choices. */
function lerpTransformPair(
  a: Transform,
  b: Transform,
  t: number,
  id: number,
  colorIndexFallback: number,
  colorSpeedFallback: number = DEFAULT_COLOR_SPEED,
): Transform {
  const result: Transform = {
    id,
    position: lerpVec3(a.position, b.position, t),
    rotation: lerpRotation(a.rotation, b.rotation, t),
    scale: lerpVec3(a.scale, b.scale, t),
  };

  const shear = lerpOptionalVec3(a.shear, b.shear, t);
  if (shear !== undefined) result.shear = shear;

  const weight = lerpOptional(a.weight, b.weight, 1, t);
  if (weight !== undefined) result.weight = weight;

  const colorIndex = lerpOptional(
    a.colorIndex,
    b.colorIndex,
    colorIndexFallback,
    t,
  );
  if (colorIndex !== undefined) result.colorIndex = colorIndex;

  const colorSpeed = lerpOptional(
    a.colorSpeed,
    b.colorSpeed,
    colorSpeedFallback,
    t,
  );
  if (colorSpeed !== undefined) result.colorSpeed = colorSpeed;

  // Plot opacity: the raw authored value lerps (its absent side is 1, fully
  // visible), and the renders' flam3 curve maps each frame's value — so a
  // map fades in or out through the same curve an authored value plots on.
  const opacity = lerpOptional(a.opacity, b.opacity, 1, t);
  if (opacity !== undefined) result.opacity = opacity;

  const variations = lerpVariations(a.variations, b.variations, t);
  if (variations !== undefined) result.variations = variations;

  // The per-transform POST-AFFINE: every matrix entry and translation
  // component lerps with the IDENTITY side as the absent side's fallback
  // (the fold lengths' rule — the classic value, never a synthesized zero:
  // a post morphing in from nothing must fade from the IDENTITY map, since
  // that is what absence renders), both-absent stays absent. A post that
  // lerps back to exactly the identity stays — a present-but-identity post
  // renders identically to absent (the engine applies it and the
  // identity-skip is value-exact), and dropping it mid-morph would be a
  // second, undocumented cleanup rule.
  const post = lerpPost(a.post, b.post, t);
  if (post !== undefined) result.post = post;

  const chaos = lerpChaos(a.chaos, b.chaos, t);
  if (chaos !== undefined) result.chaos = chaos;

  const emitter = lerpEmitter(a.emitter, b.emitter, t);
  if (emitter !== undefined) result.emitter = emitter;

  const w = lerpW(a, b, t);
  if (w !== undefined) result.w = w;

  const finish = lerpFinish(a.finish, b.finish, t);
  if (finish !== undefined) result.finish = finish;

  const surfacePattern = lerpSurfacePattern(
    a.surfacePattern,
    b.surfacePattern,
    t,
  );
  if (surfacePattern !== undefined) result.surfacePattern = surfacePattern;

  const optics = lerpSurfaceOptics(a.optics, b.optics, t);
  if (optics !== undefined) result.optics = optics;

  return result;
}

/** A copy of `t` at resolved weight 0 — the padding a shorter `transforms`
 * side gets for the longer side's surplus maps (see the module header): same
 * geometry and material metadata (position/rotation/scale/shear/variations/
 * w/finish/surfacePattern unchanged), so
 * {@link lerpTransformPair} lerps it against the genuine `t` bit-exactly,
 * and only the weight animates 0 <-> `t`'s own resolved weight. */
function phantomTransform(t: Transform): Transform {
  return { ...t, weight: 0 };
}

/** Pair `a`/`b`'s transforms by index, padding the shorter side with
 * {@link phantomTransform} copies of the longer side's surplus maps, and
 * lerp each pair. Each pair's `colorIndex` fallback is
 * `derivedColorIndex(i, length)` — the PAIRED length (after phantom
 * padding), used for BOTH sides of the pair, never either side's own
 * (possibly shorter) `transforms.length`. Two reasons: a
 * {@link phantomTransform} is a copy of the OTHER side's own map, so both
 * sides of a phantom pair must resolve through the SAME fallback or the
 * padding stops lerping "bit-exactly, only the weight animating" — its
 * documented contract; and each side's own count would place a surplus
 * index outside its own `[0, 1]` spread entirely (e.g. index 3 of a 2-map
 * system). This only ever shapes a MID-morph sample — {@link lerpSystem}
 * returns `a`/`b` by reference at the endpoints, so a rendered system's own
 * authored or derived colors are never touched by this choice. */
function lerpTransforms(
  a: Transform[],
  b: Transform[],
  t: number,
): Transform[] {
  const length = Math.max(a.length, b.length);
  const result: Transform[] = [];
  for (let i = 0; i < length; i++) {
    const left = i < a.length ? a[i] : phantomTransform(b[i]);
    const right = i < b.length ? b[i] : phantomTransform(a[i]);
    result.push(
      lerpTransformPair(left, right, t, i, derivedColorIndex(i, length)),
    );
  }
  return result;
}

/** The identity affine map, used as the missing side's endpoint when only
 * one system carries a final-transform lens (see {@link
 * lerpFinalTransform}). */
function identityTransform(id: number): Transform {
  return { id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}

/**
 * `symmetry` for a morph: two kaleidoscopes are the SAME exactly
 * when the identity tuple (order, plane, twist) matches — `blend`
 * deliberately ignored, it's a morph artifact, not an identity — and a
 * matching pair rides through untouched; a differing pair CROSSFADES — the
 * departing kaleidoscope's rotated copies thin to nothing over the first
 * half (`blend`: own strength -> 0), the arriving one's grow from nothing
 * over the second (0 -> own strength) — so the midpoint is continuous: both
 * ends sit at blend 0, which `prepareChaosGame` renders bit-identically to
 * order 1. An order-1 side has no copies to fade, so it rides by reference;
 * each side's own strength resolves through `blend ?? 1`, which is what lets
 * a CHAINED morph (morph-tween.ts) depart from a mid-fade sample without its
 * kaleidoscope popping back to full first.
 *
 * `twist` rides each side's own branch untouched, NEVER
 * interpolated — a crossfade fades one kaleidoscope OUT and the other IN, so
 * each half is still that side's own group, twist included (an interpolated
 * twist would sweep the copies through rotations that belong to neither
 * side's group). It joins the identity comparison for the same reason
 * `plane` does: two kaleidoscopes of equal order that turn differently are
 * not the same kaleidoscope. Flatness plays no part here (the old non-flat
 * skip died when the 4D pipeline learned to render a kaleidoscope): a 4D
 * sample renders its kaleidoscope like any other, so the crossfade is always
 * worth computing.
 */
function lerpSymmetry(
  a: SymmetryParams,
  b: SymmetryParams,
  t: number,
): SymmetryParams {
  if (
    a.order === b.order &&
    a.plane === b.plane &&
    (a.twist ?? 0) === (b.twist ?? 0)
  ) {
    return t < 0.5 ? a : b;
  }
  if (t < 0.5) {
    if (a.order === 1) return a;
    return {
      order: a.order,
      plane: a.plane,
      // Absent stays absent (never an explicit `undefined`), so a plain
      // simple-rotation sample is the same object shape it always was.
      ...(a.twist ? { twist: a.twist } : {}),
      blend: (a.blend ?? 1) * (1 - 2 * t),
    };
  }
  if (b.order === 1) return b;
  return {
    order: b.order,
    plane: b.plane,
    ...(b.twist ? { twist: b.twist } : {}),
    blend: (b.blend ?? 1) * (2 * t - 1),
  };
}

/**
 * `finalTransform` for a morph: both null stays null; when only one side has
 * a lens, the other's endpoint is the identity map (carrying the present
 * side's id) so the lens fades in/out through {@link lerpTransformPair}'s
 * ordinary field rules; when both have one, they lerp directly with `b`'s
 * id. The lens's `colorIndex`/`colorSpeed` pair recolors the plotted point
 * (`chaos-game.ts`'s `resolveFinalColor`), and its absent side resolves to
 * index 0 / speed 0 — not a base map's derived slot and 0.5 — so those are
 * the fallbacks here: a lens morphing in from none fades its recolor in
 * from nothing, and both sides absent stays absent.
 */
function lerpFinalTransform(
  a: Transform | null,
  b: Transform | null,
  t: number,
): Transform | null {
  const absent = resolveFinalColor(null);
  const colorIndexFallback = absent.index;
  const colorSpeedFallback = absent.speed;
  if (a === null) {
    return b === null
      ? null
      : lerpTransformPair(
          identityTransform(b.id),
          b,
          t,
          b.id,
          colorIndexFallback,
          colorSpeedFallback,
        );
  }
  if (b === null) {
    return lerpTransformPair(
      a,
      identityTransform(a.id),
      t,
      a.id,
      colorIndexFallback,
      colorSpeedFallback,
    );
  }
  return lerpTransformPair(
    a,
    b,
    t,
    b.id,
    colorIndexFallback,
    colorSpeedFallback,
  );
}

/**
 * Interpolate between two {@link MorphSystem}s at `t`. `t <= 0` returns `a`
 * and `t >= 1` returns `b`, both BY REFERENCE (see the module header for why
 * that exactness matters). Every intermediate is a freshly built system —
 * `a`/`b` are never mutated. See the module header for the field-by-field
 * rules: nearest-angle rotation, surplus-map padding, flat/4D continuity,
 * negative-scale fold-through, and the symmetry crossfade.
 */
export function lerpSystem(
  a: MorphSystem,
  b: MorphSystem,
  t: number,
): MorphSystem {
  if (t <= 0) return a;
  if (t >= 1) return b;
  // No flatness is derived here (that would be circular: flatness consumes
  // symmetry via `symmetryIsNonFlat`) — symmetry is simply computed, and any
  // caller that wants the SAMPLE's flatness derives it
  // from the finished parts + symmetry, exactly as for an authored system.
  const system: MorphSystem = {
    transforms: lerpTransforms(a.transforms, b.transforms, t),
    finalTransform: lerpFinalTransform(a.finalTransform, b.finalTransform, t),
    symmetry: lerpSymmetry(a.symmetry, b.symmetry, t),
  };
  const shapeTrap = lerpShapeTrap(a.shapeTrap ?? null, b.shapeTrap ?? null, t);
  if (shapeTrap) system.shapeTrap = shapeTrap;
  if (b.condensationDepthBand) {
    system.condensationDepthBand = { ...b.condensationDepthBand };
  }
  const tiling = lerpTiling(a.tiling ?? null, b.tiling ?? null, t);
  if (tiling) system.tiling = tiling;
  const sphairahedron = lerpSphairahedron(
    a.sphairahedron ?? null,
    b.sphairahedron ?? null,
    t,
  );
  if (sphairahedron) system.sphairahedron = sphairahedron;
  const chainTwist = lerpTwist(a.chainTwist ?? null, b.chainTwist ?? null, t);
  if (chainTwist) system.chainTwist = chainTwist;
  const mengerTwist = lerpMengerTwist(
    a.mengerTwist ?? null,
    b.mengerTwist ?? null,
    t,
  );
  if (mengerTwist) system.mengerTwist = mengerTwist;
  return system;
}

/**
 * A bound on each leg end's attractor in its maps' own space (3D, or 4D for
 * a lifted system): every attractor point lies within `from` (`to`) of the
 * ORIGIN. Origin-centred on purpose: a kaleidoscope copy rotates the point
 * before or after its map, and only a ball about the origin bounds every
 * copy's input at once.
 */
export interface SetPathBounds {
  from: number;
  to: number;
}

/** How far past a map's image the neutral box wall sits. Strictly beyond
 * it, so the fold is the identity on every point the map produces. */
export const SET_PATH_NEUTRAL_MARGIN = 1.01;

/**
 * A leg's set-admissible ends: the departure's and the arrival's SETS,
 * rewritten so that `lerpSystem(from, to, t)` draws a path a set renderer
 * can follow without a pop. `from` draws exactly the set `a` draws, and
 * `to` exactly the set `b` draws; only their parametrization differs.
 */
export interface SetAdmissibleEnds {
  from: MorphSystem;
  to: MorphSystem;
  /** Per transform of `from`, the index of `a`'s map it draws: its own
   * index, or the map a duplicate copies. */
  fromSource: number[];
  /** `to`'s twin of {@link fromSource}, into `b`. */
  toSource: number[];
}

const isActiveMap = (t: Transform): boolean => (t.weight ?? 1) > 0;

/** The map's translation, w included when it has one. */
function mapTranslation(t: Transform): number[] {
  return t.w?.position !== undefined
    ? [...t.position, t.w.position]
    : [...t.position, 0];
}

/** The index of the active map in `maps` nearest `target` by translation;
 * -1 when none is active. Ties keep the lowest index. */
function nearestActiveMap(
  maps: readonly Transform[],
  target: Transform,
): number {
  const goal = mapTranslation(target);
  let best = -1;
  let bestD = Infinity;
  maps.forEach((m, i) => {
    if (!isActiveMap(m)) return;
    const p = mapTranslation(m);
    let d = 0;
    for (let c = 0; c < 4; c++) d += (p[c] - goal[c]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The one fold type a map's ACTIVE variations consist of, at one entry;
 * null for an affine map, a blend, or any non-fold warp. */
function soleFold(t: Transform): Variation | null {
  const active = (t.variations ?? []).filter(isActiveVariation);
  if (active.length !== 1) return null;
  return isFoldVariationType(active[0].type) ? active[0] : null;
}

const isAffineMap = (t: Transform): boolean =>
  !(t.variations ?? []).some(isActiveVariation);

/**
 * The largest coordinate any point of the map's image reaches, for inputs
 * within `radius` of the origin: per output row, `|t_r| + radius · |row_r|`.
 * The fold acts on exactly this point (the affine's output, before any
 * post), so a box wall past it folds nothing.
 */
function imageExtent(t: Transform, radius: number, fourD: boolean): number {
  const rows = fourD ? 4 : 3;
  const affine = fourD ? composeAffine4(toTransform4(t)) : composeAffine(t);
  let extent = 0;
  for (let r = 0; r < rows; r++) {
    let norm2 = 0;
    for (let c = 0; c < rows; c++) norm2 += affine.m[r * rows + c] ** 2;
    extent = Math.max(
      extent,
      Math.abs(affine.t[r]) + radius * Math.sqrt(norm2),
    );
  }
  return extent;
}

/**
 * The fold `fold` at the lengths where it is the identity on the map
 * `affineSide`'s image: weight 1; a sphere fold with its minimum radius
 * raised to its fixed radius (the mid shell closed, `resolveFoldRadii`'s
 * documented identity, at the fold's own fixed radius so only one length
 * moves); a box wall just past the image.
 */
function neutralFold(
  fold: Variation,
  affineSide: Transform,
  radius: number,
  fourD: boolean,
): Variation {
  const { fixedRadius } = resolveFoldRadii(fold);
  const wall = SET_PATH_NEUTRAL_MARGIN * imageExtent(affineSide, radius, fourD);
  switch (fold.type) {
    case "boxfold":
      return { type: "boxfold", weight: 1, boxLimit: wall };
    case "spherefold":
      return {
        type: "spherefold",
        weight: 1,
        minRadius: fixedRadius,
        fixedRadius,
      };
    default:
      return {
        type: "mandelbox",
        weight: 1,
        boxLimit: wall,
        minRadius: fixedRadius,
        fixedRadius,
      };
  }
}

/** Give whichever side of a pair is affine the other's sole fold at its
 * neutral lengths. Unchanged (same objects) unless exactly one side is
 * affine and the other a sole fold; null when that needs the bounds and
 * `bounds` has none. */
function neutralFoldPair(
  left: Transform,
  right: Transform,
  bounds: () => SetPathBounds | null,
  fourD: boolean,
): [Transform, Transform] | null {
  const leftFold = soleFold(left);
  const rightFold = soleFold(right);
  if (rightFold !== null && leftFold === null && isAffineMap(left)) {
    const b = bounds();
    if (b === null) return null;
    return [
      { ...left, variations: [neutralFold(rightFold, left, b.from, fourD)] },
      right,
    ];
  }
  if (leftFold !== null && rightFold === null && isAffineMap(right)) {
    const b = bounds();
    if (b === null) return null;
    return [
      left,
      { ...right, variations: [neutralFold(leftFold, right, b.to, fourD)] },
    ];
  }
  return [left, right];
}

/** Write the solid opacity 1 on whichever side of a pair leaves it out while
 * the other authors one, so the leg's every sample says how solid the map
 * is. Unchanged (same objects) unless exactly one side authors it. */
function solidOpacityPair(
  left: Transform,
  right: Transform,
): [Transform, Transform] {
  if (left.opacity === undefined && right.opacity !== undefined)
    return [{ ...left, opacity: 1 }, right];
  if (right.opacity === undefined && left.opacity !== undefined)
    return [left, { ...right, opacity: 1 }];
  return [left, right];
}

/** A copy of `map` that adds nothing to the picture it joins. Two copies of
 * a solid map are one; two of a faded map would cover more than it does, so
 * the copy of one starts gone. */
function unseenDuplicate(map: Transform): Transform {
  return transformFadesAtRoot(map) ? { ...map, opacity: 0 } : { ...map };
}

/** A map structure a duplicate cannot copy faithfully: graph-directed rows
 * (a duplicate needs a column in every other row) and condensation
 * emitters (a duplicate emitter adds records, not nothing). */
function hasMapStructure(s: MorphSystem): boolean {
  return s.transforms.some(
    (t) => t.chaos !== undefined || t.emitter !== undefined,
  );
}

/**
 * The set-admissible path between `a` and `b`, as the ends
 * `lerpSystem` should be run between — or null when it is the classic
 * path, so a caller keeps `lerpSystem(a, b, t)` byte for byte.
 *
 * A SET renderer (Surface) draws every active map's whole image, so the
 * classic path's two fades do not fade there: a weight-0 map pops in whole
 * at the first intermediate sample, and a fold weighted against the
 * implicit linear is a blend the IFS route cannot draw. The set path
 * replaces both with motions the set follows continuously:
 *
 * - A map active at one end only (absent, or at weight 0) grows out of a
 *   DUPLICATE of the other end's nearest active map, by translation (w
 *   included): the duplicate adds nothing to that end's set (a faded
 *   map's is at opacity 0), then moves to the arriving map. Refused (null) when either end has graph-directed
 *   rows or a condensation emitter.
 * - A map (or final lens) that is affine at one end and a SOLE fold at the
 *   other takes that fold at the affine end at its NEUTRAL lengths: weight
 *   1, a sphere fold's minimum radius raised to its fixed radius (the
 *   closed shell is the identity), a box wall {@link SET_PATH_NEUTRAL_MARGIN}
 *   past the map's image of the end's attractor bound. The lengths then
 *   lerp to the fold's own.
 * - A map whose opacity is authored at one end only takes the solid 1 at the
 *   other. It draws the same, and every sample of the leg then reads an
 *   authored opacity, which is what an IFS Surface's program follows
 *   (`surface-opacity.ts`).
 *
 * Mirror flips (a sign change through a singular scale) and every other
 * warp stay classic. Only intermediates change: a caller samples
 * `t <= 0` and `t >= 1` as `a` and `b` themselves.
 *
 * `bounds` may be a function, called at most once and only when a fold
 * needs its neutral wall: pricing a bound means building the ends'
 * estimators. A null there keeps the classic path.
 */
export function setAdmissibleEnds(
  a: MorphSystem,
  b: MorphSystem,
  bounds: SetPathBounds | (() => SetPathBounds | null),
): SetAdmissibleEnds | null {
  let priced: SetPathBounds | null | undefined;
  const boundsOf = (): SetPathBounds | null => {
    priced ??= typeof bounds === "function" ? bounds() : bounds;
    return priced;
  };
  const finals = [a.finalTransform, b.finalTransform].filter(
    (f): f is Transform => f !== null && f !== undefined,
  );
  const fourD = !systemIsFlat([...a.transforms, ...b.transforms, ...finals]);
  const n = Math.max(a.transforms.length, b.transforms.length);
  const from: Transform[] = [];
  const to: Transform[] = [];
  const fromSource: number[] = [];
  const toSource: number[] = [];
  let changed = false;
  for (let i = 0; i < n; i++) {
    let left: Transform | undefined = a.transforms[i];
    let right: Transform | undefined = b.transforms[i];
    let leftSource = i < a.transforms.length ? i : -1;
    let rightSource = i < b.transforms.length ? i : -1;
    const leftOn = left !== undefined && isActiveMap(left);
    const rightOn = right !== undefined && isActiveMap(right);
    if (leftOn !== rightOn) {
      if (hasMapStructure(a) || hasMapStructure(b)) return null;
      if (rightOn) {
        leftSource = nearestActiveMap(a.transforms, right);
        if (leftSource < 0) return null;
        left = unseenDuplicate(a.transforms[leftSource]);
      } else {
        rightSource = nearestActiveMap(b.transforms, left);
        if (rightSource < 0) return null;
        right = unseenDuplicate(b.transforms[rightSource]);
      }
      changed = true;
    } else if (left === undefined) {
      left = phantomTransform(right);
    } else if (right === undefined) {
      right = phantomTransform(left);
    }
    const pair = neutralFoldPair(left, right, boundsOf, fourD);
    if (pair === null) return null;
    const [l, r] = leftOn || rightOn ? solidOpacityPair(...pair) : pair;
    if (l !== left || r !== right) changed = true;
    from.push(l);
    to.push(r);
    fromSource.push(leftSource);
    toSource.push(rightSource);
  }
  const fa = a.finalTransform ?? null;
  const fb = b.finalTransform ?? null;
  let finalFrom = fa;
  let finalTo = fb;
  if (fa !== null || fb !== null) {
    const pair = neutralFoldPair(
      fa ?? identityTransform(fb!.id),
      fb ?? identityTransform(fa!.id),
      boundsOf,
      fourD,
    );
    if (pair === null) return null;
    const [l, r] = pair;
    if (fa === null ? l.variations !== undefined : l !== fa) {
      finalFrom = l;
      changed = true;
    }
    if (fb === null ? r.variations !== undefined : r !== fb) {
      finalTo = r;
      changed = true;
    }
  }
  if (!changed) return null;
  return {
    from: { ...a, transforms: from, finalTransform: finalFrom },
    to: { ...b, transforms: to, finalTransform: finalTo },
    fromSource,
    toSource,
  };
}

/**
 * The sphairahedron block's interpolation ({@link MorphSystem.sphairahedron}'s
 * rule, the family doc's decided stance): two same-family endpoints with
 * the SAME finiteness lerp the moduli the family reads (za/zb for the
 * cubes, z2 for the prism) — and, between two finite constructions, the
 * inversion sphere's centre components and radius; every other pair
 * (cross-family, infinite↔finite, one-sided) pops the TARGET's whole
 * block, the scheduled-hybrid placement. Intermediates resolve through
 * `buildSphairahedron` (the construction-existence path) at the consumer —
 * the region is not convex, so a region gate on midpoints would break a
 * legal morph (module doc). The endpoints are exact by {@link
 * lerpSystem}'s by-reference returns. Exported for the pinning tests; app
 * callers go through {@link lerpSystem}.
 */
export function lerpSphairahedron(
  a: SphairahedronAuthored | null,
  b: SphairahedronAuthored | null,
  t: number,
): SphairahedronAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (a.family !== b.family) return b;
  const aFinite = a.inversion !== undefined;
  const bFinite = b.inversion !== undefined;
  if (aFinite !== bFinite) return b;
  const out: SphairahedronAuthored = { ...b, family: b.family };
  // The moduli: lerp every field either side authors (an absent field on
  // one side reads that side's own value as the constant it renders —
  // the absent-means-default rule evaluated at the endpoint).
  for (const key of ["za", "zb", "z2"] as const) {
    const av = a[key];
    const bv = b[key];
    if (av === undefined && bv === undefined) continue;
    const l = lerp(av ?? bv ?? 0, bv ?? av ?? 0, t);
    out[key] = l;
  }
  if (aFinite && bFinite) {
    const ai = a.inversion as Record<string, unknown>;
    const bi = b.inversion as Record<string, unknown>;
    const inv: Record<string, number> = {};
    for (const key of ["cx", "cy", "cz", "cw", "r"] as const) {
      const av = ai[key];
      const bv = bi[key];
      if (av === undefined && bv === undefined) continue;
      inv[key] = lerp(
        typeof av === "number" ? av : (bv as number),
        typeof bv === "number" ? bv : (av as number),
        t,
      );
    }
    out.inversion = inv;
  }
  return out;
}

/**
 * Key-order-insensitive JSON text for the block comparisons below: an
 * object's own keys sort, so two structurally equal blocks built by
 * different paths — a hand-authored preset literal vs a persist-decoded
 * document — compare equal whatever order their keys were inserted in.
 * Per-value text is `JSON.stringify`'s own (undefined-valued keys drop,
 * non-finite numbers and array holes become null), so a pair the
 * same-order comparison called equal still is. Exported as the one
 * "are these two document blocks the same" text (a Surface block leg's
 * fixed fields compare through it too).
 */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${Array.from(value, canonicalJson).join(",")}]`;
  }
  const entries: string[] = [];
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) {
      entries.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
    }
  }
  return `{${entries.join(",")}}`;
}

/**
 * The shape-trap block's interpolation ({@link MorphSystem.shapeTrap}'s
 * rule): a pose glide when both sides trap the SAME object — deeply-equal
 * specs, same mode — through the block's own absent-means-classic
 * fallbacks ({@link lerpOptional} idioms: position/rotation toward zero,
 * scale toward 1, threshold toward the classic default, fade toward 0,
 * absent-on-both-sides stays absent), while geometry and its inclusive band
 * POP discretely to the target from the first intermediate; a POP to the
 * target's whole block for
 * every other pair, the scheduled-hybrid placement. Exported for the
 * pinning tests; app callers go through {@link lerpSystem}.
 */
export function lerpShapeTrap(
  a: ShapeTrap | null,
  b: ShapeTrap | null,
  t: number,
): ShapeTrap | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (canonicalJson(a.shape) !== canonicalJson(b.shape)) return b;
  const aMode = a.mode === "threshold" ? "threshold" : "min";
  const bMode = b.mode === "threshold" ? "threshold" : "min";
  if (aMode !== bMode) return b;
  const out: ShapeTrap = { shape: b.shape };
  const position = lerpOptionalVec3(a.position, b.position, t);
  if (position !== undefined) out.position = position;
  // Euler angles take the nearest-turn treatment the transforms' own
  // rotation gets, through the optional-Vec3 shape (absent reads zero).
  if (a.rotation !== undefined || b.rotation !== undefined) {
    out.rotation = lerpRotation(
      a.rotation ?? ZERO_VEC3,
      b.rotation ?? ZERO_VEC3,
      t,
    );
  }
  const scale = lerpOptional(a.scale, b.scale, 1, t);
  if (scale !== undefined) out.scale = scale;
  if (bMode === "threshold") {
    out.mode = "threshold";
    // The absent side reads the resolver's own classic bar — imported, so
    // the fallback cannot drift from what an absent field renders as.
    const threshold = lerpOptional(
      a.threshold,
      b.threshold,
      DEFAULT_SHAPE_TRAP_THRESHOLD,
      t,
    );
    if (threshold !== undefined) out.threshold = threshold;
  }
  const fade = lerpOptional(a.fade, b.fade, 0, t);
  if (fade !== undefined) out.fade = fade;
  // Changing the union itself or its stamped depths changes topology; there
  // is no meaningful fractional boolean/level interval. Target-pop keeps the
  // endpoint's intent intact while the independent color/pose values above
  // continue their same-shape glide.
  if (b.geometry === true) {
    out.geometry = true;
    if (b.geometryLevelMin !== undefined) {
      out.geometryLevelMin = b.geometryLevelMin;
    }
    if (b.geometryLevelMax !== undefined) {
      out.geometryLevelMax = b.geometryLevelMax;
    }
  }
  return out;
}

/** The six planes a twist's `w.rotation` may author (`affine4.ts`'s). */
const TWIST_PLANES = ["xy", "xz", "yz", "xw", "yw", "zw"] as const;

/**
 * The chain-twist block's interpolation ({@link MorphSystem.chainTwist}'s
 * rule). Every part of a twist is continuous, so it glides: the Euler
 * angles and each `w` plane angle through the nearest turn, the offsets
 * linearly. An absent field reads as the neutral twist `twist.ts` resolves
 * it to, so a one-sided block grows from, or fades to, the untwisted chain.
 * A field absent on both sides stays absent, and a deeply-equal pair rides
 * verbatim. A block the resolver REFUSES has no readable midpoint: the
 * target's block pops at the first intermediate, unchanged, so it stays
 * refused. The endpoints come back by reference. Exported for the pinning
 * tests; app callers go through {@link lerpSystem}.
 */
export function lerpTwist(
  a: TwistAuthored | null,
  b: TwistAuthored | null,
  t: number,
): TwistAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (canonicalJson(a) === canonicalJson(b)) return b;
  if ((a && !resolveTwist(a).ok) || (b && !resolveTwist(b).ok)) return b;
  const out: TwistAuthored = {};
  if (a?.rotation !== undefined || b?.rotation !== undefined) {
    out.rotation = lerpRotation(
      a?.rotation ?? ZERO_VEC3,
      b?.rotation ?? ZERO_VEC3,
      t,
    );
  }
  const offset = lerpOptionalVec3(a?.offset, b?.offset, t);
  if (offset !== undefined) out.offset = offset;
  if (a?.w !== undefined || b?.w !== undefined) {
    const w: NonNullable<TwistAuthored["w"]> = {};
    const from = a?.w?.rotation;
    const to = b?.w?.rotation;
    if (from !== undefined || to !== undefined) {
      const rotation: NonNullable<typeof w.rotation> = {};
      for (const plane of TWIST_PLANES) {
        if (from?.[plane] === undefined && to?.[plane] === undefined) continue;
        const angle = from?.[plane] ?? 0;
        rotation[plane] = lerp(angle, nearestAngle(angle, to?.[plane] ?? 0), t);
      }
      w.rotation = rotation;
    }
    const offsetW = lerpOptional(a?.w?.offset, b?.w?.offset, 0, t);
    if (offsetW !== undefined) w.offset = offsetW;
    out.w = w;
  }
  return out;
}

/**
 * The Menger-carve block's interpolation ({@link MorphSystem.mengerTwist}'s
 * rule): its twist glides exactly as the chain twist does
 * ({@link lerpTwist}), except that an absent rotation reads as the FAMILY's
 * default, the reference construction's turn, and not as the neutral twist
 * (`menger-twist.ts`'s `MENGER_TWIST_DEFAULTS`). The carve depth is a whole
 * number of levels with nothing between two of them, so the target's
 * applies from the first intermediate. The block is the scene's subject: a
 * one-sided pair, or one the family's resolver refuses, has no midpoint and
 * pops to the target's. The endpoints come back by reference. Exported for
 * the pinning tests; app callers go through {@link lerpSystem}.
 */
export function lerpMengerTwist(
  a: MengerTwistAuthored | null,
  b: MengerTwistAuthored | null,
  t: number,
): MengerTwistAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (canonicalJson(a) === canonicalJson(b)) return b;
  if (!resolveMengerTwist(a).ok || !resolveMengerTwist(b).ok) return b;
  const turned = a.rotation !== undefined || b.rotation !== undefined;
  const twistOf = (block: MengerTwistAuthored): TwistAuthored => {
    const { levels: _levels, ...twist } = block;
    if (!turned || twist.rotation !== undefined) return twist;
    return { ...twist, rotation: [...MENGER_TWIST_DEFAULTS.rotation] as Vec3 };
  };
  const out: MengerTwistAuthored = { ...lerpTwist(twistOf(a), twistOf(b), t) };
  if (b.levels !== undefined) out.levels = b.levels;
  return out;
}

/**
 * The tiling block's interpolation ({@link MorphSystem.tiling}'s rule), the
 * scheduled-hybrid placement combined with the shape-trap one. Finite GROUPS
 * and finite↔lattice KIND changes are discrete, so the target's block pops at
 * the leg's first push. Two lattice endpoints with the same clip interpolate
 * their authored `cellScale`: it is continuous geometry and both accepted
 * endpoints are >=1, so the interpolation remains in-domain without a
 * synthesized default. The optional CLIP follows the shape-trap
 * precedent for its shape: both sides carrying deeply-equal clips rides the
 * TARGET's clip verbatim (the trap carries the target's shape while its own
 * pose fields glide — a clip has no trap-level pose counterpart, so there
 * is nothing here to glide), and every other pair — one-sided, or clips
 * that differ — pops the target's WHOLE block. Absent on both sides stays
 * absent (never a synthesized block), and the endpoints are exact by
 * {@link lerpSystem}'s by-reference returns. Exported for the pinning
 * tests; app callers go through {@link lerpSystem}.
 */
export function lerpTiling(
  a: TilingSpec | null,
  b: TilingSpec | null,
  t: number,
): TilingSpec | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  const aLattice = isLatticeTilingSpec(a);
  const bLattice = isLatticeTilingSpec(b);
  // A source-program kind change is discrete. The complete target block
  // arrives together; no finite group/cellScale hybrid is synthesized.
  if (aLattice !== bLattice) return b;
  // A different clip is a different composition — no meaningful midpoint
  // between two shapes, the trap's own pop. Deeply-equal clips glide by
  // riding the target's verbatim (the trap carries the target's shape the
  // same way while its pose fields glide).
  if (canonicalJson(a.clip) !== canonicalJson(b.clip)) return b;
  if (aLattice && bLattice) {
    const out: TilingSpec = {
      kind: "lattice",
      cellScale: lerp(a.cellScale, b.cellScale, t),
    };
    if (b.clip !== undefined) out.clip = b.clip;
    return out;
  }
  // Both guards are false, so both arms are finite. TS does not correlate two
  // independent predicate results, hence the local narrowed casts.
  const finiteB = b as Exclude<TilingSpec, { kind: "lattice" }>;
  const out: TilingSpec = { group: finiteB.group };
  if (b.clip !== undefined) out.clip = b.clip;
  return out;
}
