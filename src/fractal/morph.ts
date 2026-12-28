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
 * The rules below are the whole morph's. Their code is split by what it
 * decides: `morph-variations.ts` and `morph-variation-params.ts` (warps),
 * `morph-maps.ts` and `morph-fields.ts` (maps), `morph-blocks.ts` (scene
 * blocks), `morph-set-path.ts` (the Surface renderer's second policy), and
 * the symmetry crossfade and {@link lerpSystem} here.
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
import type { CondensationDepthBand } from "./condensation-de";
import type { MengerTwistAuthored } from "./menger-twist";
import {
  lerpShapeTrap,
  lerpTiling,
  lerpSphairahedron,
  lerpTwist,
  lerpMengerTwist,
} from "./morph-blocks";
import { lerpTransforms, lerpFinalTransform } from "./morph-maps";
import type { SphairahedronAuthored } from "./sphairahedron";
import type { TilingSpec } from "./tiling";
import type { TwistAuthored } from "./twist";
import type { Transform, SymmetryParams, ShapeTrap } from "./types";

export { nearestAngle } from "./morph-lerp";
export * from "./morph-blocks";
export * from "./morph-set-path";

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
