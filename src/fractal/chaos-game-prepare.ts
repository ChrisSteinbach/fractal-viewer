/**
 * What a chaos-game run works out once: the plot policy (map weights, opacity,
 * color slots, the final lens's color), the graph-directed selection rows, the
 * schedule's table, the kaleidoscope's slots and rotations, and
 * `prepareChaosGame`. Selection, weights, color and the schedule table have no
 * dimension, so `chaos-game-prepare-4d.ts` imports them from here.
 * `chaos-game.ts` re-exports the public names.
 */

import { composeAffine, rotationMatrixXYZ, type Affine } from "./affine";
import { prepareEmitters } from "./chaos-game-emitters";
import { inflateFinal, inflateTransforms } from "./depth-inflate";
import { resolveDepthLift } from "./depth-lift";
import type { Rng } from "./rng";
import type {
  Bounds,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Vec3,
} from "./types";
import {
  composeVariations,
  preAffineCoupling,
  type VariationBlend,
} from "./variations";

/** Uint8 transform indices cap the system at 256 maps. */
export const MAX_TRANSFORMS = 256;

/** `prepareChaosGame`'s default `symmetry`: order 1 is the identity (today's
 * unreplicated system) for any plane, so every existing caller that omits the
 * parameter gets byte-identical behavior. */
export const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };

/**
 * A transform's structural color speed when it authors none
 * (`Transform.colorSpeed` absent): the halfway blend `c ← (c + slot) / 2` that
 * every flame AND solid render used before the field existed (both walk the
 * same coordinate; see `PreparedChaosGame.colorIndex`'s two readers).
 * In flam3 terms this is `color_speed 0.5` ⇔ the legacy `symmetry 0` —
 * flam3's own default too.
 */
export const DEFAULT_COLOR_SPEED = 0.5;

/**
 * The final transform's resolved color pair: where the plot-time lens pulls
 * the PLOTTED point's color coordinate, and how far — flam3's `<finalxform>`
 * `color`/`color_speed`. The lens recolors only what it plots: the blended
 * coordinate `c·(1 − speed) + index·speed` selects the palette entry and is
 * never written back into the orbit, exactly as the lens's position is not.
 *
 * ABSENT SPEED IS 0 HERE, NOT {@link DEFAULT_COLOR_SPEED}. A lens without a
 * `colorSpeed` never recolored before the field was read, so absent must stay
 * that behavior byte for byte (`c·1 + index·0` is `c` exactly for every
 * finite `c`, and the hot loops skip the blend at speed 0 anyway). An absent
 * `colorIndex` reads 0, the slot the `.flame` export has always written for
 * a lens that authors none. This is the ONE definition: both CPU preparers,
 * both GPU packers and the `.flame` export resolve through it.
 */
export function resolveFinalColor(
  final: { colorIndex?: number; colorSpeed?: number } | null,
): { index: number; speed: number } {
  return {
    index: final?.colorIndex ?? 0,
    speed: final?.colorSpeed ?? 0,
  };
}

/**
 * The deposit weight a map's `opacity` (flam3's per-xform `opacity`) puts on
 * every point it plots: flam3's `adjust_percentage` (interpolation.c),
 * `10^(−log2(1/opacity))`, i.e. `10^log2(opacity)` — so 1 stays 1, 0.5
 * deposits at 0.1, 0.25 at 0.01, and exactly 0 deposits nothing. flam3
 * stores this as the sample's `vis_adjusted` and scales BOTH the bucket's
 * color and its count by it (rect.c), which is what the density renders
 * here do with their per-deposit weight. The curve is flam3's, not linear,
 * so an imported genome plots its half-visible maps as dimly as flam3 does.
 *
 * Absent is 1, byte for byte: the renders multiply nothing when no map
 * authors one (see {@link preparePlotWeights}). Out-of-range or non-finite
 * values clamp to `[0, 1]` (NaN reads as fully visible, the absent answer).
 * This is the ONE definition: both CPU preparers and both GPU packers
 * resolve through it.
 */
export function resolvePlotWeight(opacity: number | undefined): number {
  if (opacity === undefined || !(opacity < 1)) return 1;
  if (!(opacity > 0)) return 0;
  return Math.pow(10, Math.log2(opacity));
}

/**
 * Per-BASE-map plot weights ({@link resolvePlotWeight}), or `null` when every
 * map plots at weight 1 — the "no opacity anywhere" answer the hot loops test
 * once, so an opacity-free document runs the pre-feature deposit exactly.
 * Indexed like `PreparedChaosGame.colorIndex` (`idx % baseTransformCount`),
 * so every kaleidoscope copy plots as the map it copies. Shared by
 * `prepareChaosGame` and `chaos-game-4d.ts`'s `prepareChaosGame4`.
 */
export function preparePlotWeights(
  transforms: readonly { opacity?: number }[],
  baseTransformCount: number,
): Float64Array | null {
  let weights: Float64Array | null = null;
  for (let i = 0; i < baseTransformCount; i++) {
    const w = resolvePlotWeight(transforms[i].opacity);
    if (w === 1) continue;
    if (weights === null)
      weights = new Float64Array(baseTransformCount).fill(1);
    weights[i] = w;
  }
  return weights;
}

/**
 * A fixed hash of a point's index into `[0, 1)` — murmur3's 32-bit
 * finalizer — the Points cloud's stand-in for a deposit weight. A cloud has
 * no deposit to weigh, so a map's plot weight becomes the FRACTION of its
 * points drawn: point `i` shows iff `pointKeepHash(i) < weight`
 * ({@link visiblePointIndices}), which thins the map's dots exactly as the
 * density renders dim its deposits. A hash rather than a draw: it consumes
 * no rng, so the orbit and every pinned-seed correspondence are untouched,
 * and the same index keeps or drops the same way every regeneration.
 */
export function pointKeepHash(i: number): number {
  let h = i >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Which of a cloud's `count` points a Points render draws under the maps'
 * plot weights ({@link preparePlotWeights}, indexed by the BASE map each
 * point records in `transformIndices`): the ascending indices of the points
 * kept, or `null` when every point is kept — always for a `null` weight
 * table, so an opacity-free cloud is passed through untouched. A weight-0
 * (hidden) map keeps none of its points, a weight-1 map all of them, and a
 * fractional one the points whose {@link pointKeepHash} falls below it.
 */
export function visiblePointIndices(
  transformIndices: Uint8Array,
  count: number,
  plotWeight: Float64Array | null,
): Uint32Array | null {
  if (plotWeight === null) return null;
  const kept = new Uint32Array(count);
  let n = 0;
  for (let i = 0; i < count; i++) {
    const w = plotWeight[transformIndices[i]] ?? 1;
    if (w >= 1 || pointKeepHash(i) < w) kept[n++] = i;
  }
  return n === count ? null : kept.slice(0, n);
}

/** Gather the `kept` elements (each `stride` wide) of a per-point array into
 * a fresh array of the same type — the compaction every parallel per-point
 * array of a culled cloud goes through together. */
export function compactPoints<T extends Float32Array | Uint8Array>(
  source: T,
  stride: number,
  kept: Uint32Array,
): T {
  const out = new (source.constructor as new (n: number) => T)(
    kept.length * stride,
  );
  for (let k = 0; k < kept.length; k++) {
    const from = kept[k] * stride;
    for (let c = 0; c < stride; c++) out[k * stride + c] = source[from + c];
  }
  return out;
}

/**
 * The palette slot a transform falls back on when it authors no
 * `Transform.colorIndex`: map `index` of `count` spread evenly over
 * the `[0, 1]` gradient, `0.5` for a lone map (there is no "spread" to speak
 * of, and `0 / 0` would not be one). This is the ONE definition of that
 * derived slot — {@link prepareChaosGame}, `chaos-game-4d.ts`'s
 * {@link import("./chaos-game-4d").prepareChaosGame4}, both WGSL packers
 * (`flame-gpu.ts` / `flame-gpu-4d.ts`), `morph.ts`'s absent-side fallback and
 * the transform editor's readout all resolve through it, so a flame's colors
 * cannot drift between the CPU oracle, the GPU kernel and the UI.
 *
 * `count` is the number of BASE maps — `PreparedChaosGame.baseTransformCount`
 * in 3D and `PreparedChaosGame4.baseTransformCount` in 4D (the 4D path has
 * its own kaleidoscope): every rotated copy of a map shares that map's slot,
 * in either dimension.
 */
export function derivedColorIndex(index: number, count: number): number {
  return count > 1 ? index / (count - 1) : 0.5;
}

/**
 * Resolve one authored chaos-row entry to its consumption value — the ONE
 * definition of the chi domain (see {@link import("./types").Transform.chaos}):
 * absent (an absent row, or a row shorter than the base count) and non-finite
 * both read as `1` (the non-finite arm is defense only — `persist.ts` drops
 * malformed rows before they reach a document), and a finite value clamps to
 * `>= 0` (a negative scale has no probability meaning). The domain lives HERE,
 * at consumption; persist stays faithful, exactly like the fold lengths.
 */
export function resolveChaosEntry(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return value < 0 ? 0 : value;
}

/**
 * Whether a chaos row means anything: padded/truncated to
 * `baseTransformCount` with 1s (flam3's rule), does any resolved entry
 * differ from 1? An absent row, a row of exact 1s, and a row whose only
 * deviations sit PAST the base count are all trivial — they select exactly
 * as no row at all, so consumers (and `persist.ts`'s encoder) treat them
 * identically to absent. The ONE definition; nothing else may re-derive it.
 */
export function chaosRowIsNonTrivial(
  row: readonly number[] | undefined,
  baseTransformCount: number,
): boolean {
  if (row === undefined) return false;
  for (let j = 0; j < baseTransformCount; j++) {
    if (resolveChaosEntry(row[j]) !== 1) return true;
  }
  return false;
}

/**
 * Whether a system carries graph-directed selection at all: any transform's
 * chaos row is non-trivial ({@link chaosRowIsNonTrivial}). The structural
 * parameter type (not `Transform[]`) lets `Transform4` lists — whose rows
 * ride the 3D → 4D lift verbatim — share the one definition. This is the
 * predicate every seam keys on: `prepareChaosGame` builds chi rows exactly
 * when it holds (flam3's `flam3_check_unity_chaos` disabling), the flame
 * worker forces the CPU backend on it, the GPU flame packers throw on it,
 * and the surface/escape/bulb gates refuse on it.
 */
export function systemHasChaos(
  transforms: readonly { chaos?: number[] }[],
): boolean {
  const n = transforms.length;
  for (const t of transforms) {
    if (chaosRowIsNonTrivial(t.chaos, n)) return true;
  }
  return false;
}

/** The chi-selection tables a prepared chaos game carries — see
 * {@link PreparedChaosGame.chaosRows} for field-by-field meaning. */
export interface ChaosSelection {
  chaosRows: Float64Array[];
  chaosRowTotals: Float64Array;
  chaosFallbackRows: number[];
}

/**
 * Build the graph-directed selection tables: one cumulative row PER BASE
 * TRANSFORM over the EXPANDED SLOT list, slot `s` in row `i` weighing
 * `slotWeights[s] * chi_i[s % baseTransformCount]` — so a kaleidoscope copy
 * inherits its base map's chi COLUMN exactly as it inherits its weight (and
 * `symmetry.blend`'s copy scaling, already baked into `slotWeights`, rides
 * through untouched). Returns `null` when {@link systemHasChaos} is false:
 * an all-trivial system builds NOTHING and every existing code path runs
 * untouched — flam3's `flam3_check_unity_chaos` disabling.
 *
 * A row whose weighted total is 0 or non-finite (every reachable entry
 * zeroed, or an over/underflow) is recorded in `chaosFallbackRows` and
 * FALLS BACK to the global table for that draw ({@link pickIndex}) —
 * flam3's tolerance, avoiding stuck orbits. Deliberately NO console warning
 * here: this runs inside workers per generation, and UI disclosure of a
 * degenerate row belongs to the chi matrix editor.
 *
 * Selection has no dimension — this is shared by `prepareChaosGame` and
 * `chaos-game-4d.ts`'s `prepareChaosGame4` rather than duplicated, exactly
 * like {@link effectiveSymmetryOrder}.
 */
export function buildChaosSelection(
  transforms: readonly { chaos?: number[] }[],
  slotWeights: readonly number[],
  baseTransformCount: number,
): ChaosSelection | null {
  if (!systemHasChaos(transforms)) return null;
  const transformCount = slotWeights.length;
  const chaosRows: Float64Array[] = [];
  const chaosRowTotals = new Float64Array(baseTransformCount);
  const chaosFallbackRows: number[] = [];
  for (let i = 0; i < baseTransformCount; i++) {
    const chi = transforms[i].chaos;
    const row = new Float64Array(transformCount);
    let total = 0;
    for (let s = 0; s < transformCount; s++) {
      total +=
        slotWeights[s] * resolveChaosEntry(chi?.[s % baseTransformCount]);
      row[s] = total;
    }
    chaosRows.push(row);
    chaosRowTotals[i] = total;
    if (!(total > 0) || !Number.isFinite(total)) chaosFallbackRows.push(i);
  }
  return { chaosRows, chaosRowTotals, chaosFallbackRows };
}

/**
 * The scheduled-hybrid post-word's depth ceiling (see
 * {@link import("./types").HybridSchedule}): the brief's own control range.
 * Deeper words shrink the A-copies below visibility anyway — finite k IS
 * the artwork — so the slider stops here rather than at some engine limit.
 */
export const MAX_SCHEDULE_DEPTH = 5;

/**
 * The prepared post-word stage a {@link PreparedChaosGame} carries when the
 * document authors a {@link import("./types").HybridSchedule}: system B's
 * composed affines plus its own small weight table, in exactly
 * {@link pickIndex}'s uniform-fast-path/weighted conventions so a
 * {@link pickScheduleIndex} draw costs what a transform pick costs. `null`
 * — the common case — is today's plot path byte-identically.
 *
 * B IS AFFINE-ONLY BY CONSTRUCTION (the document rule — see
 * `HybridSchedule`'s doc): {@link prepareSchedule} composes each entry's
 * affine part alone and never builds variation blends, post-rotations or
 * chi rows for B, which is what keeps the post-word one multiply-add per
 * level in every mirror (CPU + WGSL, 3D + 4D) instead of a second full
 * stepper. CHI AND THE SCHEDULE DO NOT INTERACT, by construction rather
 * than by guard: chi shapes which map the ORBIT picks (`pickIndex`'s
 * `prevBase` rows), while the schedule bends the PLOTTED point after the
 * orbit has moved on — a B-pick is never a `prevBase`, and no chi row has a
 * column for a B map. The post-word never feeds back into the orbit and
 * never runs during warm-up (warm-up doesn't plot).
 *
 * RELATION TO CHI (the xaos layer): once graph-directed selection exists, a
 * periodic schedule IS expressible as layered transform copies under a
 * directed chi — but a depth-3 sponge-of-ferns would need 3 x 20 sponge
 * COPIES (60 extra transforms and rows over them) where this stage needs
 * none, which is why the post-word ships as its own mechanism rather than
 * as sugar over chi.
 */
export interface PreparedSchedule {
  /** System B's composed affine per entry, indexed like
   * `schedule.transforms`. */
  affines: Affine[];
  /** Running sum of B weights, {@link pickIndex}'s `cumulative` shape. */
  cumulative: Float64Array;
  /** Sum of all B weights. */
  totalWeight: number;
  /** Whether any B entry has a non-1 weight — selects the weighted draw in
   * {@link pickScheduleIndex}, exactly like `PreparedChaosGame.weighted`. */
  weighted: boolean;
  /** `schedule.transforms.length` — the uniform draw range. */
  count: number;
  /** The word length k: how many B-picks bend each plotted point. */
  depth: number;
}

/**
 * The dimension-free half of preparing a schedule: B's weight table, built
 * exactly the way {@link prepareChaosGame} builds the main table (absent
 * weight means 1; `weighted` only when some weight differs from 1 AND the
 * total is a positive finite number). Shared by {@link prepareSchedule} and
 * `chaos-game-4d.ts`'s `prepareSchedule4` — selection has no dimension,
 * `buildChaosSelection`'s own reasoning — so the two dimensions cannot
 * drift on what a B weight means.
 */
export function buildScheduleTable(
  transforms: readonly { weight?: number }[],
): {
  cumulative: Float64Array;
  totalWeight: number;
  weighted: boolean;
  count: number;
} {
  const count = transforms.length;
  const cumulative = new Float64Array(count);
  let totalWeight = 0;
  let anyNonUnit = false;
  for (let i = 0; i < count; i++) {
    const w = transforms[i].weight ?? 1;
    if (w !== 1) anyNonUnit = true;
    totalWeight += w;
    cumulative[i] = totalWeight;
  }
  const weighted =
    anyNonUnit && totalWeight > 0 && Number.isFinite(totalWeight);
  return { cumulative, totalWeight, weighted, count };
}

/**
 * Whether a document's schedule block means anything — the consumption-side
 * domain, mirroring `resolveChaosEntry`'s split of duties with `persist.ts`
 * (persist stays faithful; the domain lives at the reader): a block is live
 * only with a non-empty B list and an integer depth in
 * 1..{@link MAX_SCHEDULE_DEPTH}. Depth floors/ceilings rather than
 * rejecting (a hand-crafted 7 renders at 5 instead of silently at 0), but 0
 * or below — and a non-finite depth — means ABSENT, the UI's own
 * classic-removal rule.
 */
export function resolveScheduleDepth(
  schedule: HybridSchedule | null | undefined,
): number {
  if (!schedule || schedule.transforms.length === 0) return 0;
  const depth = Math.floor(schedule.depth);
  if (!Number.isFinite(depth) || depth <= 0) return 0;
  return Math.min(depth, MAX_SCHEDULE_DEPTH);
}

/**
 * Compose a document schedule block into the {@link PreparedSchedule} the
 * plot seam consumes, or `null` for an absent/empty block (see
 * {@link resolveScheduleDepth}) — in which case {@link plotPoint} and every
 * hand-inlined mirror run their pre-schedule paths untouched, zero extra
 * draws. Affine-only on purpose: `composeAffine` reads
 * position/rotation/scale/shear, and everything else a stray entry might
 * carry is deliberately not consulted (the document rule strips it anyway).
 */
export function prepareSchedule(
  schedule: HybridSchedule | null | undefined,
): PreparedSchedule | null {
  const depth = resolveScheduleDepth(schedule);
  if (depth === 0 || !schedule) return null;
  const table = buildScheduleTable(schedule.transforms);
  return {
    affines: schedule.transforms.map(composeAffine),
    cumulative: table.cumulative,
    totalWeight: table.totalWeight,
    weighted: table.weighted,
    count: table.count,
    depth,
  };
}

/**
 * Largest symmetry order `<= requestedOrder` (and always `>= 1`) whose
 * expanded transform count (`order * baseTransformCount`) fits within
 * {@link MAX_TRANSFORMS} — the same "ask for N, get the largest N that fits"
 * shape as `flame.ts`'s `clampSupersampleToBudget`. `requestedOrder` is
 * floored to an integer and floored at 1 first, so a fractional or
 * non-finite input degrades gracefully rather than propagating; exported so
 * the UI can show the same "reduced to Nx" fact `prepareChaosGame` itself
 * acts on, without a round trip through a worker (unlike the memory-budget
 * clamps, this is a pure function of already-known state, not a runtime
 * device fact).
 */
export function effectiveSymmetryOrder(
  requestedOrder: number,
  baseTransformCount: number,
): number {
  const requested = Math.max(1, Math.floor(requestedOrder) || 1);
  if (baseTransformCount <= 0) return requested;
  const fits = Math.floor(MAX_TRANSFORMS / baseTransformCount);
  return Math.max(1, Math.min(requested, fits));
}

/**
 * The selection weight of every EXPANDED slot: `transformCount` slots, copy
 * major, so slot `s` is a copy of base map `s % transforms.length` and the
 * first `transforms.length` slots are the unrotated copy 0. Each slot
 * inherits its base map's weight (absent = 1), and every ROTATED copy is
 * further scaled by `symmetry.blend` clamped to [0, 1] (absent = 1, the full
 * kaleidoscope).
 *
 * The ONE table {@link prepareChaosGame}, `chaos-game-4d.ts`'s
 * `prepareChaosGame4` and both GPU flame packers (`flame-gpu.ts`,
 * `flame-gpu-4d.ts`) build, so a crossfading kaleidoscope (`morph.ts`'s
 * symmetry rule) thins identically on every engine. At the default blend the
 * result is exactly the base weights (`x * 1 === x`), so a document without
 * a blend draws byte for byte as before; at 0 the copies' zero-width
 * cumulative segments can never win a lower-bound draw, rendering like
 * order 1.
 */
export function expandedSlotWeights(
  transforms: readonly { weight?: number }[],
  transformCount: number,
  symmetry: SymmetryParams,
): number[] {
  const baseTransformCount = transforms.length;
  const copyBlend = Math.min(1, Math.max(0, symmetry.blend ?? 1));
  const weights = new Array<number>(transformCount);
  for (let s = 0; s < transformCount; s++) {
    const base = transforms[s % baseTransformCount].weight ?? 1;
    weights[s] = s < baseTransformCount ? base : base * copyBlend;
  }
  return weights;
}

/**
 * Row-major 3x3 rotation by `angle` radians in one of the three w-free
 * coordinate planes — one nonzero Euler angle into {@link rotationMatrixXYZ}
 * gives exactly that, since the other two axes' sin/cos terms all collapse to
 * 0/1. Exported so `surface-de.ts` can sweep kaleidoscope sectors against the
 * exact same matrices {@link prepareChaosGame} rotates copies by (no drift
 * between the plotted set and its distance estimator).
 *
 * ## The axis → plane migration, entry for entry
 *
 * `SymmetryParams` named an AXIS before the kaleidoscope went 4D. A simple
 * rotation fixes the orthogonal complement — an axis in 3D, a plane in 4D —
 * so the same three rotations renamed to the planes they turn IN, and each
 * is the SAME matrix it always was:
 *
 *     legacy axis "x"  →  plane "yz"  =  rotationMatrixXYZ(angle, 0, 0)
 *     legacy axis "y"  →  plane "xz"  =  rotationMatrixXYZ(0, angle, 0)
 *     legacy axis "z"  →  plane "xy"  =  rotationMatrixXYZ(0, 0, angle)
 *
 * so every document predating the migration renders bit-identically (pinned
 * by `chaos-game.test.ts`, entry for entry).
 *
 * ## One sign that is NOT `affine4.ts`'s `R_ab`
 *
 * Worth stating outright, because it is a live trap for the 4D generator this
 * vocabulary exists for: `Rotation4`/`rotationMatrix4` define `R_ab(θ)` as
 * rotating `+a` TOWARD `+b`, and "rotation about the `+y` axis" is the
 * right-handed rotation that carries `+z` toward `+x` — i.e. `R_zx(θ)`, which
 * is `R_xz(−θ)`. So of the three:
 *
 *     symmetryRotation("yz", θ) === upper-3x3 of rotationMatrix4({ yz:  θ })
 *     symmetryRotation("xy", θ) === upper-3x3 of rotationMatrix4({ xy:  θ })
 *     symmetryRotation("xz", θ) === upper-3x3 of rotationMatrix4({ xz: −θ })
 *
 * — exactly the `xz: -ry` that `affine4.ts`'s `embedTransform3` already
 * writes when it lifts a 3D Euler triple, for exactly this reason. This
 * function keeps the LEGACY sign in all three planes, because the migration's
 * first phase must not move a single rendered point; a 4D generator built on
 * `rotationMatrix4` has to negate the `xz` angle to agree with it (or adopt
 * this sign), and the tests pin both relations so the choice cannot be made
 * by accident.
 *
 * Throws on a `w`-plane: the 3D chaos game only ever sees w-free planes with
 * twist 0 (`affine4.ts`'s `symmetryIsNonFlat` routes anything else to the 4D
 * path), so reaching here with one is a bug, not a case to degrade.
 */
export function symmetryRotation(
  plane: SymmetryParams["plane"],
  angle: number,
): number[] {
  switch (plane) {
    case "yz":
      return rotationMatrixXYZ(angle, 0, 0);
    case "xz":
      return rotationMatrixXYZ(0, angle, 0);
    case "xy":
      return rotationMatrixXYZ(0, 0, angle);
    default:
      throw new Error(
        `symmetryRotation: "${plane}" mixes w and has no 3x3 — a 4D ` +
          `symmetry plane must route to the 4D path (symmetryIsNonFlat)`,
      );
  }
}

export function emptyBounds(): Bounds {
  return {
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
    minZ: 0,
    maxZ: 0,
    minR: 0,
    maxR: 0,
  };
}

/**
 * The per-run setup shared by every chaos-game consumer: composed affines and
 * variation blends (one pair per transform), the optional final-transform
 * lens, and the weighted-selection table. Building this once per run — rather
 * than recomputing it every iteration — is what lets both the point-cloud
 * recorder ({@link runChaosGame}) and a future histogram accumulator drive the
 * exact same tested stepping logic ({@link stepOrbit}, {@link plotPoint})
 * while each owns its own tight loop and output sink.
 */
export interface PreparedChaosGame {
  /** Composed affine map per transform, indexed like `transforms`. */
  affines: Affine[];
  /** Composed variation blend per transform, or `null` for a purely affine map. */
  variations: (VariationBlend | null)[];
  /** Composed final-transform affine (the plot-time lens), or `null` when absent. */
  finalAffine: Affine | null;
  /** Composed final-transform variation blend, or `null`. */
  finalWarp: VariationBlend | null;
  /**
   * The final transform's own post-affine ({@link Transform.post}), or
   * `null` — the lens's map is affine -> variations -> post exactly like a
   * base map's, so {@link plotPoint} applies this after `finalWarp` and
   * Surface's lens inverse un-applies it first. `null` for every lens
   * predating the field and for every absent final transform.
   */
  finalPost: Affine | null;
  /**
   * The final lens's resolved color pair ({@link resolveFinalColor}): the
   * plotted point's palette coordinate is `c·(1 − finalColorSpeed) +
   * finalColorIndex·finalColorSpeed`, applied only when the lens's point is
   * adopted and never fed back. Speed 0 (every lens that authors none, and
   * every absent lens) is no recolor. The depth lift keeps keying on the
   * ORBIT coordinate, so recoloring never moves a point.
   */
  finalColorIndex: number;
  /** Companion to {@link finalColorIndex}. */
  finalColorSpeed: number;
  /**
   * The draw range for the unweighted uniform pick in `pickIndex`: every
   * rotated-copy SLOT, not just the base maps — `baseTransformCount *
   * effectiveSymmetryOrder(...)`. Equal to `baseTransformCount` at symmetry
   * order 1 (see {@link baseTransformCount}).
   */
  transformCount: number;
  /**
   * `transforms.length` — the number of BASE (un-rotated) maps, i.e. the
   * length `affines`/`variations`/`postRotations` would have with no
   * symmetry. A `pickIndex` draw (0..`transformCount` - 1) recovers the
   * "logical" map it came from via `idx % baseTransformCount` — see
   * {@link stepOrbit} — which is what per-transform coloring, the editor's
   * selection, and the flame's `palette` array must key on to keep meaning
   * "logical map" rather than "which kaleidoscope copy". Equal to
   * `transformCount` at symmetry order 1.
   */
  baseTransformCount: number;
  /** Whether any transform has a non-1 weight — selects the weighted draw in `pickIndex`. */
  weighted: boolean;
  /** Running sum of weights, indexed like `transforms`; binary-searched when `weighted`. */
  cumulative: Float64Array;
  /** Sum of all transform weights. */
  totalWeight: number;
  /**
   * Graph-directed selection rows ({@link buildChaosSelection}), or `null`
   * for a system with no non-trivial chi — the common case, in which
   * {@link pickIndex} and every consumer run their pre-chi paths untouched.
   * One cumulative `Float64Array` per BASE transform over the EXPANDED slot
   * list: `chaosRows[prevBase]` is the distribution the next pick draws from
   * when the previously applied base map was `prevBase`.
   */
  chaosRows: Float64Array[] | null;
  /**
   * Per-row weighted totals, indexed by base map — `chaosRows[i]`'s last
   * entry, hoisted so {@link pickIndex} reads one scalar. Non-null exactly
   * when {@link chaosRows} is.
   */
  chaosRowTotals: Float64Array | null;
  /**
   * Base-map indices whose chi row weighted to a 0/non-finite total — those
   * draws fall back to the global table (see {@link buildChaosSelection}).
   * Non-null exactly when {@link chaosRows} is; empty for a healthy matrix.
   * Carried for the UI's future disclosure; no consumer branches on it
   * (pickIndex re-checks the total itself).
   */
  chaosFallbackRows: number[] | null;
  /**
   * Row-major 3x3 rotation applied AFTER a slot's affine + variation output
   * (the kaleidoscope copies), indexed like `affines`/`variations`, or
   * `null` for an unrotated slot — every slot at symmetry order 1, and every
   * copy-0 slot at any order, so the RNG stream and every coordinate stay
   * byte-identical to the pre-symmetry code path exactly where there is
   * nothing to rotate. See {@link stepOrbit}.
   */
  postRotations: (number[] | null)[];
  /**
   * The per-slot POST-AFFINE stage ({@link Transform.post}, flam3's
   * `post=`), indexed like `affines`/`variations` — the composed
   * post of the slot's BASE map, identical across its kaleidoscope copies
   * (the post applies BEFORE the copy rotation, so it carries no
   * copy-dependence of its own), or `null` for a map that authors none —
   * every slot of every document predating the field. Read by
   * {@link stepOrbit} between the variation sum and the post-rotation; an
   * emitter step skips it exactly as it skips the variations (a condensation
   * set is a fixed compact shape — the post is part of the warp pipeline the
   * emitter branch replaces). Surface's inverse descent carries the INVERSE
   * of these (`surface-de.ts`'s per-map post inverses) so the plotted set
   * and the estimated set cannot disagree.
   */
  posts: (Affine | null)[];
  /**
   * The scheduled-hybrid post-word stage ({@link prepareSchedule}), or
   * `null` for a document with no schedule block — the common case, in
   * which {@link plotPoint} and every hand-inlined plot mirror run their
   * pre-schedule paths untouched (zero extra draws, byte-identical output).
   * Consumed at PLOT time only: `depth` picks from B per plotted point,
   * post-word THEN lens, never fed back into the orbit.
   */
  schedule: PreparedSchedule | null;
  /**
   * Per-BASE-map shape-emitter samplers ({@link prepareEmitters}), or
   * `null` for a system with no (samplable) emitter — the common case, in
   * which {@link stepOrbit} and every hand-inlined mirror run their
   * pre-emitter paths untouched. Indexed by `idx % baseTransformCount`
   * (kaleidoscope copies inherit their base's emitter); a `null` ENTRY is
   * the documented plain-transform fallback for a spec the sampler must
   * refuse. Consumed at STEP time: the picked slot's sampler replaces the
   * whole affine + variation application (see {@link stepOrbit}).
   */
  emitters: (((rng: Rng) => Vec3) | null)[] | null;
  /**
   * Resolved flame palette slot per BASE map — length
   * {@link baseTransformCount}, indexed by `idx % baseTransformCount`, never by
   * the expanded slot: every kaleidoscope copy of a map colors as that map.
   * Each entry is the transform's own `colorIndex` when it authors one, else
   * {@link derivedColorIndex}'s even spread. Read by the two structural-
   * coloring hot loops this prepared object drives — `flame.ts`'s
   * `accumulateFlame` and `voxel.ts`'s `accumulateVoxels`, which run the same
   * walk over the same picks — which is why it is resolved once here rather
   * than re-derived per iteration in each of them.
   */
  colorIndex: Float64Array;
  /**
   * Resolved flame color speed per BASE map, the companion to
   * {@link colorIndex}: the transform's own `colorSpeed` or
   * {@link DEFAULT_COLOR_SPEED}. Same indexing, same two readers.
   */
  colorSpeed: Float64Array;
  /**
   * Per-BASE-map deposit weight ({@link preparePlotWeights}): every point
   * the map produces deposits at this weight in the density renders
   * (`accumulateFlame`, `accumulateVoxels`). `null` — every document whose
   * maps author no `opacity` below 1 — is weight 1 everywhere, and the loops
   * then deposit exactly as before the field existed. Never touches the
   * orbit, the pick or the color walk.
   */
  plotWeight: Float64Array | null;
  /**
   * The depth lift's resolved z amount (`depth-lift.ts`; 0 = off, the
   * classic path). Every plot seam adds `depthOffsetZ(depthZ, c)` to the
   * PLOTTED point, after the post-word and lens, and walks the color
   * coordinate `c` whenever this is nonzero even without a palette LUT.
   * The 3D path has no w, so a lift's `w` amount is not carried here.
   */
  depthZ: number;
}

/**
 * Compose a transform set — and an optional final-transform lens — into a
 * {@link PreparedChaosGame}: everything about a run that does not change
 * per-iteration. Call once per run and reuse the result for every
 * {@link stepOrbit} / {@link plotPoint} call in that run.
 *
 * `symmetry` (defaults to order 1, the identity) replicates every
 * base map `effectiveSymmetryOrder(symmetry.order, transforms.length)` times,
 * copy `k` rotated by `2π·k / order` in `symmetry.plane` — see
 * {@link stepOrbit} for where that rotation is actually applied. At order 1
 * (any plane) this expansion is a no-op: exactly one (unrotated) copy of each
 * base map, so every existing caller that omits `symmetry` gets a
 * byte-identical `PreparedChaosGame` to before this parameter existed.
 * `symmetry.blend` (default 1) scales the rotated copies' selection
 * weights, continuously fading the kaleidoscope between full strength (1)
 * and bit-identical-to-order-1 (0) — see the weight-table comment below.
 *
 * `schedule` (default `null` — every existing caller) is the scheduled-
 * hybrid post-word block ({@link import("./types").HybridSchedule}),
 * precomposed once here into {@link PreparedChaosGame.schedule} via
 * {@link prepareSchedule}; an absent/empty block prepares to `null` and the
 * whole run is byte-identical to before the parameter existed.
 *
 * Throws `RangeError` if `transforms.length` exceeds {@link MAX_TRANSFORMS}
 * (the Uint8 transform-index cap) — independent of `symmetry`, which instead
 * silently reduces its own effective order to fit that same cap on the
 * EXPANDED count (see {@link effectiveSymmetryOrder}).
 */
export function prepareChaosGame(
  documentTransforms: Transform[],
  documentFinal: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY,
  schedule: HybridSchedule | null = null,
  depthLift: DepthLift | null = null,
): PreparedChaosGame {
  // The depth lift's inflate tilt (`depth-inflate.ts`) is realized as
  // ordinary map fields; uninflated, this is the document's own array.
  const transforms = inflateTransforms(documentTransforms, depthLift);
  const finalTransform = inflateFinal(documentFinal, depthLift);
  if (transforms.length > MAX_TRANSFORMS) {
    throw new RangeError(
      `IFS supports at most ${MAX_TRANSFORMS} transforms, got ${transforms.length}`,
    );
  }

  const baseTransformCount = transforms.length;
  const baseAffines = transforms.map(composeAffine);
  // Per-transform nonlinear warp, or null for a purely affine map. Every entry
  // is null for the existing presets, so `stepOrbit` takes the exact same path
  // (and touches the RNG identically) as before variations existed.
  const baseVariations = transforms.map((t, i) =>
    composeVariations(t.variations, preAffineCoupling(baseAffines[i])),
  );
  // Per-transform POST-AFFINE (flam3's post=), or null — the common case,
  // every document predating the field. The post applies BEFORE the copy
  // rotation, so every kaleidoscope copy of a map carries the SAME entry
  // (copy-major expansion below just repeats it, matching the postRotations
  // layout so both arrays index alike).
  const basePosts = transforms.map((t) => t.post ?? null);
  // The optional final transform: one more affine + variation map applied only
  // when a point is plotted (`plotPoint`), never fed back into the orbit. Both
  // stay null when absent, so `plotPoint` keeps the pre-feature code path.
  const finalAffine = finalTransform ? composeAffine(finalTransform) : null;
  const finalWarp = finalTransform
    ? composeVariations(
        finalTransform.variations,
        preAffineCoupling(finalAffine!),
      )
    : null;
  const finalPost = finalTransform ? (finalTransform.post ?? null) : null;
  const finalColor = resolveFinalColor(finalTransform);

  // Expand into one prepared SLOT per (copy, base map) pair, slot k*n+i —
  // copy 0 first (unrotated), then copy 1, etc. — so `idx % baseTransformCount`
  // always recovers base index i regardless of how many copies exist. Copy 0's
  // rotation is always null (not just an identity matrix) and, at order 1,
  // it's the ONLY copy, so this loop degenerates to exactly the pre-symmetry
  // affines/variations arrays — same values, same order, same RNG behavior.
  const order = effectiveSymmetryOrder(symmetry.order, baseTransformCount);
  const affines: Affine[] = [];
  const variations: (VariationBlend | null)[] = [];
  const postRotations: (number[] | null)[] = [];
  const posts: (Affine | null)[] = [];
  for (let k = 0; k < order; k++) {
    const post =
      k === 0
        ? null
        : symmetryRotation(symmetry.plane, (2 * Math.PI * k) / order);
    for (let i = 0; i < baseTransformCount; i++) {
      affines.push(baseAffines[i]);
      variations.push(baseVariations[i]);
      postRotations.push(post);
      posts.push(basePosts[i]);
    }
  }
  const transformCount = affines.length;

  // Selection weights: each slot inherits its BASE map's weight, so
  // pickIndex's draw over the full expanded list gives every copy an equal
  // share of its base map's total probability mass. When every weight is 1
  // (the common case) we keep the original `Math.floor(rng() * n)` draw, so
  // uniform systems consume the RNG identically and render exactly as before.
  // Only a genuinely weighted system pays for the cumulative-weight table +
  // binary search.
  //
  // `symmetry.blend` additionally scales every ROTATED copy's slot
  // (never copy 0), continuously thinning the kaleidoscope: at its default 1
  // the weights — and thus the `weighted` flag and the whole draw — are
  // untouched, and at 0 the copies' zero-width cumulative segments can never
  // win a draw, rendering bit-identically to order 1 (the lower-bound search
  // over uniform base weights lands exactly where the uniform draw does).
  // That continuity is what lets a morph crossfade a kaleidoscope instead of
  // snapping its discrete order (morph.ts). The table is the shared
  // expandedSlotWeights, which both GPU flame packers build too.
  const weights = expandedSlotWeights(transforms, transformCount, symmetry);
  let totalWeight = 0;
  const cumulative = new Float64Array(transformCount);
  for (let s = 0; s < transformCount; s++) {
    totalWeight += weights[s];
    cumulative[s] = totalWeight;
  }
  const weighted =
    weights.some((w) => w !== 1) &&
    totalWeight > 0 &&
    Number.isFinite(totalWeight);

  // Graph-directed selection (chi): built ONLY when some row is non-trivial
  // (buildChaosSelection returns null otherwise — flam3_check_unity_chaos),
  // so an all-trivial system allocates nothing and pickIndex's chi branch
  // never engages. Rows weigh the same expanded `weights` the global table
  // just summed, so blend-scaled kaleidoscope copies inherit their base's
  // chi column at their scaled weight.
  const chaos = buildChaosSelection(transforms, weights, baseTransformCount);

  // Flame structural-coloring slots, resolved per BASE map — the
  // kaleidoscope copies deliberately get no entries of their own, since
  // `flame.ts` looks them up by `idx % baseTransformCount`. An all-absent
  // system resolves to exactly the `i / (n - 1)` slot and `0.5` speed the
  // accumulator hard-derived before these fields existed.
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
    schedule: prepareSchedule(schedule),
    emitters: prepareEmitters(transforms),
    colorIndex,
    colorSpeed,
    plotWeight: preparePlotWeights(transforms, baseTransformCount),
    depthZ: resolveDepthLift(depthLift).z,
  };
}
