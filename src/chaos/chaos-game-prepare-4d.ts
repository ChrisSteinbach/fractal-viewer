/**
 * What a 4D chaos-game run works out once: `prepareChaosGame4` and the lifted
 * schedule. `chaos-game-prepare.ts`'s 4D twin; selection, weights, emitters and
 * the schedule table come from the 3D modules.
 */

import {
  composeAffine4,
  symmetryIsNonFlat,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import { prepareEmitters } from "./chaos-game-emitters";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  buildChaosSelection,
  buildScheduleTable,
  derivedColorIndex,
  effectiveSymmetryOrder,
  expandedSlotWeights,
  preparePlotWeights,
  resolveFinalColor,
  resolveScheduleDepth,
} from "./chaos-game-prepare";
import { inflateFinal4, inflateTransforms4 } from "../shape/depth-inflate";
import {
  depthLiftPinsW,
  depthOffsetsW,
  pinAffine4W,
  resolveDepthLift,
} from "../shape/depth-lift";
import type { Rng } from "../shape/rng";
import type {
  Bounds4,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform4,
  Affine4,
} from "../shape/types";
import type { Vec3 } from "../shape/vec";
import {
  composeVariations4,
  preAffineCoupling4,
  type VariationBlend4,
} from "../shape/variations4";

/** {@link prepareChaosGame4}'s default `symmetry`, mirroring `chaos-game-prepare.ts`'s
 * `NO_SYMMETRY`: order 1 is the identity (today's unreplicated system) for any
 * plane and any twist, so every existing caller that omits the parameter gets
 * byte-identical behavior. */
export const NO_SYMMETRY4: SymmetryParams = { order: 1, plane: "xz" };

/**
 * The prepared post-word stage one dimension up — `chaos-game-prepare.ts`'s
 * `PreparedSchedule` with 4D affines. The weight table fields are
 * STRUCTURALLY the 3D shape on purpose: `pickScheduleIndex` (the one shared
 * pick — selection has no dimension) reads them directly, so a system and
 * its 4D lift draw B identically.
 */
export interface PreparedSchedule4 {
  /** System B's composed 4D affine per entry — the document's flat 3D maps
   * lifted through `toTransform4` once at prepare (see
   * {@link prepareSchedule4}). */
  affines: Affine4[];
  /** Running sum of B weights — `pickScheduleIndex`'s `cumulative` shape. */
  cumulative: Float64Array;
  /** Sum of all B weights. */
  totalWeight: number;
  /** Whether any B entry has a non-1 weight. */
  weighted: boolean;
  /** `schedule.transforms.length` — the uniform draw range. */
  count: number;
  /** The word length k. */
  depth: number;
}

/**
 * Compose the DOCUMENT's schedule block into a 4D prepared stage, or `null`
 * for an absent/empty block — `chaos-game-prepare.ts`'s `prepareSchedule` one
 * dimension up. The wire stays one shape for both paths (the cloud
 * request's own rule): B is authored as flat 3D `Transform`s, and this lift
 * runs `toTransform4` ONCE at prepare — a flat B embeds with `w` riding
 * through untouched (scaled by the embed's derived `scale_w`, exactly as
 * any flat map lifts), so the post-word bends the 4D plotted point without
 * collapsing its `w`. The weight table is built by the ONE shared
 * `buildScheduleTable`, and the depth domain by the ONE shared
 * `resolveScheduleDepth`, so the two dimensions cannot disagree on what a
 * block means.
 */
export function prepareSchedule4(
  schedule: HybridSchedule | null | undefined,
): PreparedSchedule4 | null {
  const depth = resolveScheduleDepth(schedule);
  if (depth === 0 || !schedule) return null;
  const table = buildScheduleTable(schedule.transforms);
  return {
    affines: schedule.transforms.map((t) => composeAffine4(toTransform4(t))),
    cumulative: table.cumulative,
    totalWeight: table.totalWeight,
    weighted: table.weighted,
    count: table.count,
    depth,
  };
}

export function emptyBounds4(): Bounds4 {
  return {
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    minZ: 0,
    maxZ: 0,
    minW: 0,
    maxW: 0,
  };
}

/**
 * The per-run setup shared by every 4D chaos-game consumer — the 4D twin of
 * `chaos-game-prepare.ts`'s {@link import("./chaos-game-prepare").PreparedChaosGame}: composed
 * affines and variation blends (one pair per transform), the optional
 * final-transform lens, and the weighted-selection table. Building this once
 * per run — rather than recomputing it every iteration — is what lets both the
 * point-cloud recorder ({@link runChaosGame4}) and a future 4D histogram
 * accumulator drive the exact same tested stepping logic ({@link stepOrbit4},
 * {@link plotPoint4}) while each owns its own tight loop and output sink.
 */
export interface PreparedChaosGame4 {
  /** Composed affine map per transform, indexed like `transforms`. */
  affines: Affine4[];
  /** Composed variation blend per transform, or `null` for a purely affine map. */
  variations: (VariationBlend4 | null)[];
  /** Composed final-transform affine (the plot-time lens), or `null` when absent. */
  finalAffine: Affine4 | null;
  /** Composed final-transform variation blend, or `null`. */
  finalWarp: VariationBlend4 | null;
  /**
   * The final transform's own post-affine ({@link Transform4.post4}), or
   * `null` — `chaos-game-prepare.ts`'s `PreparedChaosGame.finalPost` one dimension
   * up, applied by {@link plotPoint4} after `finalWarp` and un-applied first
   * by Surface's 4D lens inverse.
   */
  finalPost: Affine4 | null;
  /**
   * The final lens's resolved color pair — `chaos-game-prepare.ts`'s
   * `resolveFinalColor`, imported, so the lens recolors identically in both
   * dimensions: plot-time only, never fed back, speed 0 (absent) is no
   * recolor, and the depth lift keys on the orbit coordinate.
   */
  finalColorIndex: number;
  /** Companion to {@link finalColorIndex}. */
  finalColorSpeed: number;
  /**
   * The draw range for the unweighted uniform pick in {@link pickIndex4}:
   * every rotated-copy SLOT, not just the base maps — `baseTransformCount *
   * effectiveSymmetryOrder(...)`. Equal to `baseTransformCount` at symmetry
   * order 1 (see {@link baseTransformCount}).
   */
  transformCount: number;
  /**
   * `transforms.length` — the number of BASE (un-rotated) maps, i.e. the
   * length `affines`/`variations`/`postRotations` would have with no
   * symmetry. A {@link pickIndex4} draw (0..`transformCount` - 1) recovers
   * the "logical" map it came from via `idx % baseTransformCount` — see
   * {@link stepOrbit4} — which is what per-transform coloring and the
   * editor's selection must key on to keep meaning "logical map" rather than
   * "which kaleidoscope copy". Equal to `transformCount` at symmetry order 1.
   */
  baseTransformCount: number;
  /** Whether any transform has a non-1 weight — selects the weighted draw in {@link pickIndex4}. */
  weighted: boolean;
  /** Running sum of weights, indexed like `transforms`; binary-searched when `weighted`. */
  cumulative: Float64Array;
  /** Sum of all transform weights. */
  totalWeight: number;
  /**
   * Graph-directed selection rows, or `null` for a system with no
   * non-trivial chi — `chaos-game-prepare.ts`'s `PreparedChaosGame.chaosRows`
   * verbatim (selection is dimension-agnostic; both prepares build these
   * through the ONE shared `buildChaosSelection`).
   */
  chaosRows: Float64Array[] | null;
  /** Per-row weighted totals — see `PreparedChaosGame.chaosRowTotals`. */
  chaosRowTotals: Float64Array | null;
  /** Degenerate-row record — see `PreparedChaosGame.chaosFallbackRows`. */
  chaosFallbackRows: number[] | null;
  /**
   * Row-major 4x4 rotation applied AFTER a slot's affine + variation output
   * (the 4D kaleidoscope copies — `chaos-game.ts`'s 3x3
   * `PreparedChaosGame.postRotations` one dimension up), indexed like
   * `affines`/`variations`, or `null` for an unrotated slot — every slot at
   * symmetry order 1, and every copy-0 slot at any order, so the RNG stream
   * and every coordinate stay byte-identical to the pre-symmetry code path
   * exactly where there is nothing to rotate. See {@link stepOrbit4}.
   */
  postRotations: (number[] | null)[];
  /**
   * The per-slot POST-AFFINE stage ({@link Transform4.post4}) —
   * `chaos-game-prepare.ts`'s `PreparedChaosGame.posts` one dimension up: the base
   * map's composed post, identical across its kaleidoscope copies (it
   * applies BEFORE the copy rotation), or `null` for a map that authors
   * none. Read by {@link stepOrbit4} between the variation sum and the
   * post-rotation; emitter steps skip it exactly as they skip the
   * variations. A 3D post lifts into here through `affine4.ts`'s
   * `liftPostToPost4` (w-identity), so a lifted system and its source
   * cannot disagree.
   */
  posts: (Affine4 | null)[];
  /**
   * The scheduled-hybrid post-word stage ({@link prepareSchedule4}), or
   * `null` for a document with no schedule block — `chaos-game-prepare.ts`'s
   * `PreparedChaosGame.schedule` one dimension up, consumed at PLOT time
   * only by {@link plotPoint4} and the hand-inlined 4D mirrors.
   */
  schedule: PreparedSchedule4 | null;
  /**
   * Per-BASE-map shape-emitter samplers — `chaos-game-prepare.ts`'s
   * `PreparedChaosGame.emitters` VERBATIM, built by the one shared
   * `prepareEmitters` (a `Transform4`'s emitter rides the 3D → 4D lift like
   * its chi row, and the shape vocabulary is deliberately 3D — `shapes.ts`'s
   * own parity statement — so the samplers ARE the 3D samplers). The 4D
   * step embeds each sample at `w = 0` and lets the transform's 4D affine
   * pose it; see {@link stepOrbit4}.
   */
  emitters: (((rng: Rng) => Vec3) | null)[] | null;
  /**
   * Resolved flame palette slot per BASE map — length
   * {@link baseTransformCount}, indexed by `idx % baseTransformCount`, never
   * by the expanded slot: every kaleidoscope copy of a map colors as that
   * map. Each entry is the transform's own `colorIndex` or `chaos-game-prepare.ts`'s
   * `derivedColorIndex` spread; read by the two structural-coloring hot loops
   * this prepared object drives — `flame-4d.ts`'s `accumulateFlame4` and
   * `voxel-4d.ts`'s `accumulateVoxels4`.
   */
  colorIndex: Float64Array;
  /**
   * Resolved flame color speed per BASE map, the companion to
   * {@link colorIndex}: the transform's own `colorSpeed` or `chaos-game-prepare.ts`'s
   * `DEFAULT_COLOR_SPEED`. Same indexing, same two readers.
   */
  colorSpeed: Float64Array;
  /**
   * Per-BASE-map deposit weight — `PreparedChaosGame.plotWeight`'s twin,
   * built by the same `chaos-game.ts` `preparePlotWeights`. `null` is
   * weight 1 everywhere, the pre-feature deposit exactly. Read by
   * `accumulateFlame4` and `accumulateVoxels4`.
   */
  plotWeight: Float64Array | null;
  /** The depth lift's resolved z amount — `PreparedChaosGame.depthZ`'s
   * twin (0 = off): every plot seam adds `depthOffsetZ(depthZ, c)` to the
   * PLOTTED point's z, walking `c` whenever this is nonzero. */
  depthZ: number;
  /** The depth lift's per-BASE-map w offsets (`depth-lift.ts`'s
   * `depthOffsetsW`), or null when the w amount is 0: every plot seam adds
   * `depthW[baseIdx]` to the PLOTTED point's w, keyed on the map that
   * produced it. */
  depthW: Float64Array | null;
}

/**
 * Compose a 4D transform set — and an optional final-transform lens — into a
 * {@link PreparedChaosGame4}: everything about a run that does not change
 * per-iteration. Call once per run and reuse the result for every
 * {@link stepOrbit4} / {@link plotPoint4} call in that run. Mirrors
 * `chaos-game-prepare.ts`'s `prepareChaosGame` one dimension up.
 *
 * `symmetry` (defaults to order 1, the identity) replicates every
 * base map `effectiveSymmetryOrder(symmetry.order, transforms.length)` times,
 * copy `k` rotated by `2π·k / order` in `symmetry.plane` — plus
 * `2π·k·twist / order` in the plane orthogonal to it, the second angle of a 4D
 * DOUBLE rotation (`affine4.ts`'s {@link symmetryRotation4}). See
 * {@link stepOrbit4} for where that rotation is actually applied. At order 1
 * (any plane, any twist) this expansion is a no-op: exactly one (unrotated)
 * copy of each base map, so every existing caller that omits `symmetry` gets a
 * byte-identical `PreparedChaosGame4` to before this parameter existed.
 * `symmetry.blend` (default 1) scales the rotated copies' selection
 * weights, continuously fading the kaleidoscope between full strength (1) and
 * bit-identical-to-order-1 (0) — see the weight-table comment below.
 *
 * `schedule` (default `null`) is the scheduled-hybrid post-word block —
 * the DOCUMENT's flat 3D form, lifted here through {@link prepareSchedule4}
 * (the cloud request's own one-wire-shape rule); an absent/empty block
 * prepares to `null` and the whole run is byte-identical to before the
 * parameter existed.
 *
 * Throws `RangeError` if `transforms.length` exceeds {@link MAX_TRANSFORMS}
 * (the Uint8 transform-index cap), matching `prepareChaosGame`'s message text
 * exactly — and, like it, independent of `symmetry`, which instead silently
 * reduces its own effective order to fit that same cap on the EXPANDED count
 * (see {@link effectiveSymmetryOrder}).
 */
export function prepareChaosGame4(
  documentTransforms: Transform4[],
  documentFinal: Transform4 | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY4,
  schedule: HybridSchedule | null = null,
  depthLift: DepthLift | null = null,
): PreparedChaosGame4 {
  // The depth lift's inflate tilts (`depth-inflate.ts`), realized as
  // ordinary map fields; uninflated, this is the document's own array.
  const transforms = inflateTransforms4(documentTransforms, depthLift);
  const finalTransform = inflateFinal4(documentFinal, depthLift);
  if (transforms.length > MAX_TRANSFORMS) {
    throw new RangeError(
      `IFS supports at most ${MAX_TRANSFORMS} transforms, got ${transforms.length}`,
    );
  }

  // Compose every affine once up front (never per-iteration). Alongside each,
  // its nonlinear variation blend or `null` for a purely-affine map — every
  // entry is `null` for the existing presets, so those take the exact same
  // (RNG-identical) path as before variations existed.
  const baseTransformCount = transforms.length;
  const composedAffines: Affine4[] = transforms.map(composeAffine4);
  const baseVariations: (VariationBlend4 | null)[] = transforms.map((t, i) =>
    composeVariations4(t.variations, preAffineCoupling4(composedAffines[i])),
  );
  // Per-transform POST-AFFINE (Transform4.post4), or null — the common
  // case. Carried identically across the kaleidoscope copies (it applies
  // BEFORE the copy rotation), the posts layout one dimension up.
  const basePosts: (Affine4 | null)[] = transforms.map((t) => t.post4 ?? null);
  // The depth lift's w pin (depth-lift.ts's depthLiftPinsW): a w-flat
  // system on the 4D path only because of its lift steps at w = 0, so its
  // xyz are the 3D renderers' and its plotted w is the sheet alone.
  const lift = resolveDepthLift(depthLift);
  const pinW = depthLiftPinsW(
    lift.w,
    composedAffines,
    finalTransform ? composeAffine4(finalTransform) : null,
    basePosts,
    symmetryIsNonFlat(symmetry),
  );
  const baseAffines: Affine4[] = pinW
    ? composedAffines.map(pinAffine4W)
    : composedAffines;

  // The optional plot-time lens: one more affine + variation blend applied only
  // when a point is recorded, never fed back into the orbit. Both stay `null`
  // when there is no final transform, so `plotPoint4` keeps the pre-lens path.
  const finalAffine = finalTransform ? composeAffine4(finalTransform) : null;
  const finalWarp = finalTransform
    ? composeVariations4(
        finalTransform.variations,
        preAffineCoupling4(finalAffine!),
      )
    : null;
  const finalPost = finalTransform ? (finalTransform.post4 ?? null) : null;
  const finalColor = resolveFinalColor(finalTransform);

  // Expand into one prepared SLOT per (copy, base map) pair, slot k*n+i —
  // copy 0 first (unrotated), then copy 1, etc. — so `idx % baseTransformCount`
  // always recovers base index i regardless of how many copies exist. Copy 0's
  // rotation is always null (not just an identity matrix) and, at order 1,
  // it's the ONLY copy, so this loop degenerates to exactly the pre-symmetry
  // affines/variations arrays — same values, same order, same RNG behavior.
  const order = effectiveSymmetryOrder(symmetry.order, baseTransformCount);
  const twist = symmetry.twist ?? 0;
  const affines: Affine4[] = [];
  const variations: (VariationBlend4 | null)[] = [];
  const postRotations: (number[] | null)[] = [];
  const posts: (Affine4 | null)[] = [];
  for (let k = 0; k < order; k++) {
    const post =
      k === 0
        ? null
        : symmetryRotation4(symmetry.plane, (2 * Math.PI * k) / order, twist);
    for (let i = 0; i < baseTransformCount; i++) {
      affines.push(baseAffines[i]);
      variations.push(baseVariations[i]);
      postRotations.push(post);
      posts.push(basePosts[i]);
    }
  }
  const transformCount = affines.length;

  // Weighted-selection table (see `chaos-game-orbit.ts`'s `pickIndex` for the same
  // discipline): each slot inherits its BASE map's weight, so `pickIndex4`'s
  // draw over the full expanded list gives every copy an equal share of its
  // base map's total probability mass. When every weight is 1 we keep the
  // plain uniform `Math.floor(rng() * n)` draw, so a uniform system consumes
  // the RNG identically to the obvious code; only a genuinely weighted system
  // pays for the cumulative table + binary search.
  //
  // `symmetry.blend` additionally scales every ROTATED copy's slot
  // (never copy 0), continuously thinning the kaleidoscope: at its default 1
  // the weights — and thus the `weighted` flag and the whole draw — are
  // untouched, and at 0 the copies' zero-width cumulative segments can never
  // win a draw, rendering bit-identically to order 1 (the lower-bound search
  // over uniform base weights lands exactly where the uniform draw does).
  // The table is chaos-game-prepare.ts's shared expandedSlotWeights.
  const weights = expandedSlotWeights(transforms, transformCount, symmetry);
  let totalWeight = 0;
  const cumulative = new Float64Array(transformCount);
  for (let s = 0; s < transformCount; s++) {
    totalWeight += weights[s];
    cumulative[s] = totalWeight;
  }
  const weighted =
    weights.some((wt) => wt !== 1) &&
    totalWeight > 0 &&
    Number.isFinite(totalWeight);

  // Graph-directed selection (chi), through the ONE shared
  // buildChaosSelection — a Transform4's row rides the 3D → 4D lift
  // verbatim, and selection has no dimension, so sharing the builder is
  // what keeps a system and its lift drawing from the same graph.
  const chaos = buildChaosSelection(transforms, weights, baseTransformCount);

  // Flame structural-coloring slots, resolved per BASE map — the
  // kaleidoscope copies deliberately get no entries of their own, since
  // `flame-4d.ts` looks them up by `idx % baseTransformCount`.
  const colorIndex = new Float64Array(baseTransformCount);
  const colorSpeed = new Float64Array(baseTransformCount);
  for (let i = 0; i < baseTransformCount; i++) {
    colorIndex[i] =
      transforms[i].colorIndex ?? derivedColorIndex(i, baseTransformCount);
    colorSpeed[i] = transforms[i].colorSpeed ?? DEFAULT_COLOR_SPEED;
  }

  return {
    affines,
    variations,
    finalAffine,
    finalWarp,
    finalPost,
    finalColorIndex: finalColor.index,
    finalColorSpeed: finalColor.speed,
    transformCount,
    baseTransformCount,
    weighted,
    cumulative,
    totalWeight,
    chaosRows: chaos ? chaos.chaosRows : null,
    chaosRowTotals: chaos ? chaos.chaosRowTotals : null,
    chaosFallbackRows: chaos ? chaos.chaosFallbackRows : null,
    postRotations,
    posts,
    schedule: prepareSchedule4(schedule),
    emitters: prepareEmitters(transforms),
    colorIndex,
    colorSpeed,
    plotWeight: preparePlotWeights(transforms, baseTransformCount),
    depthZ: lift.z,
    depthW:
      lift.w === 0
        ? null
        : depthOffsetsW(lift.w, baseTransformCount, derivedColorIndex),
  };
}
