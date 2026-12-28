/**
 * What runs every iteration: the picks, the orbit step and the plot seam, with
 * the warm-up, escape and sub-orbit re-fuse numbering they share. `stepOrbit`
 * and `plotPoint` are the reference the recorders' hand-inlined loops follow.
 * `chaos-game.ts` re-exports all of it.
 */

import { applyAffine } from "./affine";
import { emitterSeed } from "./chaos-game-emitters";
import type { PreparedChaosGame } from "./chaos-game-prepare";
import { mulberry32, type Rng } from "./rng";
import type { Vec3 } from "./types";

/**
 * Iterations discarded so the orbit settles onto the attractor first. A
 * consumer that drives {@link stepOrbit} itself (rather than through
 * {@link runChaosGame}) must run this many warmup steps before recording, to
 * converge onto the same attractor and stay RNG-identical.
 */
export const WARMUP_ITERATIONS = 100;
/**
 * Reset to a fresh seed point if a coordinate diverges past this magnitude.
 * Exported alongside {@link pickIndex} so a hand-inlined hot loop (see
 * `flame.ts`'s `accumulateFlame`) can replicate `stepOrbit`'s escape check
 * exactly, rather than duplicating (and risking drift from) this threshold.
 */
export const ESCAPE_LIMIT = 50;

/**
 * Plotted points per chaos SUB-ORBIT under graph-directed selection (chi
 * rows — see {@link systemHasChaos}). With a block-diagonal chi a single
 * orbit NEVER leaves the block its entry pick landed in, and every consumer
 * runs one orbit for its whole output — so without re-fusing, an "isolated"
 * two-system document would render exactly one of its systems. Every
 * chi-consuming loop therefore re-fuses each `CHAOS_SUB_ORBIT_POINTS`
 * plotted points: a fresh seed point drawn from the ITERATION-LOCAL (aux)
 * stream — three draws there, so the primary stream keeps its exactly-one-
 * draw-per-pick rigidity — `prevBase` reset to `-1` (a fresh ENTRY pick),
 * then {@link WARMUP_ITERATIONS} unrecorded warm-up steps, exactly like the
 * run's own opening fuse (flam3's fuse, re-run per batch). 4096 keeps the
 * re-fuse overhead ~2.5% of iterations while sampling every block thousands
 * of times per render.
 *
 * THE ENTRY PICK (prevBase −1) USES THE EXISTING GLOBAL TABLE — a deliberate
 * deviation from "re-pick the entry base uniformly": for unit weights the
 * global table IS the uniform draw (byte-identically), for weighted systems
 * it honors the authored weights (a fern block whose maps sum to weight 100
 * gets its authored share of sub-orbits), and it reaches every
 * positive-weight block with positive probability, which is all the
 * isolation invariant needs. An escape-reseed re-fuses the entry pick the
 * same way (prevBase resets to −1; flam3 re-fuses) without the warm-up —
 * the reseed is a safety net, not a scheduled boundary.
 *
 * The chi-absent path never re-fuses and is byte-identical to before chi
 * existed: same stream, same output, zero extra draws.
 */
export const CHAOS_SUB_ORBIT_POINTS = 4096;

/**
 * Iteration number of plotted point `i` under chi's sub-orbit re-fusing, for
 * an `iterationRng`-driven run ({@link runChaosGame}) — a PURE FUNCTION of
 * the plotted-point index, so two chi-carrying runs under one pinned seed
 * stay point-for-point correspondent for morphs exactly as chi-free runs do.
 * Numbering is consecutive in execution order: the run's own warm-up takes
 * `0..WARMUP_ITERATIONS-1` and sub-orbit 0's points follow (identical to the
 * chi-free numbering), then each later sub-orbit's re-fuse block — one seed
 * iteration ({@link chaosRefuseIteration}) plus `WARMUP_ITERATIONS` warm-up
 * iterations — is numbered consecutively before its points.
 */
export function chaosPointIteration(i: number): number {
  const sub = Math.floor(i / CHAOS_SUB_ORBIT_POINTS);
  return WARMUP_ITERATIONS + i + sub * (WARMUP_ITERATIONS + 1);
}

/**
 * Iteration number of sub-orbit `sub`'s re-fuse SEED draw (`sub >= 1`; the
 * run's own seed is not numbered — it precedes iteration 0, exactly as
 * today). The block's warm-up steps take the `WARMUP_ITERATIONS` numbers
 * immediately after it, then the sub-orbit's first point continues at
 * {@link chaosPointIteration}`(sub * CHAOS_SUB_ORBIT_POINTS)`.
 */
export function chaosRefuseIteration(sub: number): number {
  return (
    chaosPointIteration(sub * CHAOS_SUB_ORBIT_POINTS) - (WARMUP_ITERATIONS + 1)
  );
}

/**
 * Draw one B index from a prepared schedule — {@link pickIndex}'s exact
 * conventions over B's own table: the plain uniform draw when no B weight
 * differs from 1 (RNG-identical to `Math.floor(rng() * count)`), else the
 * lower-bound binary search, EXACTLY ONE `rng()` DRAW either way. The
 * parameter type is structural (the table fields alone) so
 * `chaos-game-4d.ts`'s `PreparedSchedule4` shares this one definition —
 * the pick has no dimension.
 */
export function pickScheduleIndex(
  schedule: {
    cumulative: Float64Array;
    totalWeight: number;
    weighted: boolean;
    count: number;
  },
  rng: Rng,
): number {
  if (!schedule.weighted) {
    return Math.floor(rng() * schedule.count);
  }
  const { cumulative, totalWeight } = schedule;
  const r = rng() * totalWeight;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r < cumulative[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Smallest index whose cumulative weight exceeds `r = rng() * totalWeight`, or
 * the plain uniform draw `Math.floor(rng() * n)` when no transform has a
 * non-1 weight — the fast, RNG-identical path for the common unweighted case
 * (see {@link prepareChaosGame}). For all-unit weights the lower-bound search
 * coincides with the uniform draw, so the two paths agree where they overlap.
 *
 * `prevBase` is the BASE index of the last applied map, for graph-directed
 * selection: when `prepared` carries chi rows AND `prevBase >= 0`, the draw
 * comes from `chaosRows[prevBase]` — the same one-`rng()`-draw lower-bound
 * search, over that row and its own total — so selection reads the row of
 * the FROM map, flam3's convention. `-1` (the default, and every caller
 * predating chi) means "no previous map": the ENTRY pick, which uses the
 * global table below exactly as before. A degenerate row (0/non-finite
 * total — see {@link buildChaosSelection}) also falls THROUGH to the global
 * table for that draw, flam3's stuck-orbit tolerance. EXACTLY ONE `rng()`
 * DRAW ON EVERY PATH — the stream discipline that keeps a chi edit
 * decorrelating a morph no worse than a weight edit does.
 *
 * Exported so a hand-inlined hot loop (see `flame.ts`'s `accumulateFlame`)
 * can pick a transform the exact same way {@link stepOrbit} does, without
 * paying for `stepOrbit`'s per-call `OrbitStep` allocation.
 */
export function pickIndex(
  prepared: PreparedChaosGame,
  rng: Rng,
  prevBase = -1,
): number {
  const { chaosRows, chaosRowTotals } = prepared;
  if (chaosRows !== null && chaosRowTotals !== null && prevBase >= 0) {
    const rowTotal = chaosRowTotals[prevBase];
    if (rowTotal > 0 && Number.isFinite(rowTotal)) {
      const row = chaosRows[prevBase];
      const r = rng() * rowTotal;
      let lo = 0;
      let hi = row.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (r < row[mid]) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    }
    // Degenerate row: fall through to the global table — one draw either way.
  }
  if (!prepared.weighted) {
    return Math.floor(rng() * prepared.transformCount);
  }
  const { cumulative, totalWeight } = prepared;
  const r = rng() * totalWeight;
  let lo = 0;
  let hi = cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r < cumulative[mid]) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The orbit point (and the transform that produced it) after one {@link stepOrbit} call. */
export interface OrbitStep {
  x: number;
  y: number;
  z: number;
  /** Index of the transform that produced this step (see caveat below). */
  index: number;
  /**
   * Whether this step's landing point tripped the escape guard and was
   * reseeded. A chi-threading caller's selection state must then re-fuse:
   * its next `prevBase` is `escaped ? -1 : index` — an escape-reseed re-runs
   * the ENTRY pick (flam3 re-fuses) rather than chaining from the map that
   * triggered the blow-up. Chi-free callers can ignore it.
   */
  escaped: boolean;
}

/**
 * Advance the chaos-game orbit by one iteration: pick a random transform (per
 * `prepared`'s weights), apply its affine + variation, and reseed if the
 * landing point escapes to infinity. Pure: takes the current orbit point and
 * returns the next one plus the chosen transform index, so a caller — the
 * warmup loop, {@link runChaosGame}'s recording loop, or another consumer
 * entirely — carries the state forward itself.
 *
 * Known caveat: when a point escapes and is reseeded, the returned index is
 * the transform that TRIGGERED the escape, not one that "placed" the new
 * random seed. A caller that tags the reseeded point with this index (e.g.
 * for "by transform" coloring) is therefore slightly inaccurate. This is
 * intentional — the alternative (retry or skip) adds complexity for a case
 * that is essentially impossible with contractive IFS maps (escape requires a
 * net-expansive application, which a well-formed IFS never produces in steady
 * state). The reseed path is a safety net only.
 *
 * Symmetry: when `prepared` has rotated copies, the picked slot's
 * `postRotations` entry — the copy's rotation, applied to the map's FULL
 * affine + variation output — bends the landing point before the escape
 * check, since that rotated point is what actually feeds back into the
 * orbit. `null` (every slot at symmetry order 1, and every unrotated copy-0
 * slot at any order) skips this step entirely, so the RNG stream and every
 * coordinate stay byte-identical to the pre-symmetry code path exactly where
 * there is nothing to rotate. The returned `index` is always the BASE map
 * index (`idx % prepared.baseTransformCount`), never the expanded slot, so
 * per-transform coloring and the editor's selection keep meaning "logical
 * map" regardless of which kaleidoscope copy actually fired.
 *
 * POST-AFFINE: a slot's `posts` entry (flam3's `post=`) applies to the
 * variation sum's output immediately BEFORE the post-rotation, in the
 * non-emitter branch only — emitter steps skip it exactly as they skip the
 * variations (a condensation set is fixed; the post is part of the warp
 * pipeline the emitter branch replaces), while the SYMMETRY rotation still
 * bends an emitted point. `null` entries skip with zero extra work — the
 * identity-skip every mirror shares.
 *
 * `auxRng` is the stream every ITERATION-LOCAL draw comes from —
 * a stochastic variation's coin flips (`julia`) and the escape-reseed
 * coordinates; the transform pick alone stays on `rng`. It defaults to `rng`
 * itself: the original single-stream behavior, byte-identical for every
 * existing caller. Passing a separate stream makes the primary stream's
 * consumption rigid (exactly one draw per step), so two runs of ε-different
 * systems under the same primary seed keep their pick sequences aligned even
 * when one escapes — or flips a weight-boundary pick onto a
 * differently-drawing map — where the other doesn't, and corresponding
 * points stay corresponding outside a short contraction wake. That
 * correspondence is what the replace-load/drift morph's pinned seed exists
 * to provide (morph-tween.ts); on one shared stream, a single differing draw
 * re-rolls the entire remaining cloud — the morph visibly "boils". See
 * {@link runChaosGame}'s `iterationRng` for the per-iteration discipline the
 * cloud generation layers on top.
 *
 * `prevBase` is the graph-directed selection state (see {@link pickIndex}):
 * the BASE index of the last applied map, handed straight to the pick. The
 * CALLER threads it — `next = step.escaped ? -1 : step.index` — because an
 * orbit's selection state lives with the orbit point, not the prepared
 * tables. `-1` (the default, and every caller predating chi) is the entry
 * pick; with no chi rows the parameter is inert and every existing caller
 * is byte-identical.
 *
 * EMITTER STEPS (condensation — see {@link PreparedChaosGame.emitters}):
 * when the picked slot's BASE transform carries a prepared emitter, the
 * step IGNORES the incoming point entirely — the new orbit point is the
 * transform's own affine TRS applied to a fresh uniform sample of the
 * shape. The transform's VARIATIONS are deliberately SKIPPED: a
 * condensation set is a fixed compact shape `C₀`, and warping each sample
 * would make the plotted union some other set than `⋃ f_w(C₀)`. Everything
 * after the landing point is the ordinary step: a kaleidoscope copy's
 * post-rotation bends the emitted point (the emitter stamps replicate
 * around the axis), the escape guard still applies, and the emitted point
 * both feeds the orbit and plots through the unchanged plot stage
 * (post-word, lens, colors). RNG: exactly ONE draw from the primary `rng`
 * beyond the pick ({@link emitterSeed}); the sampler's own (unbounded)
 * draws all come from the derived `mulberry32(seed)` stream, so the
 * primary stream's cost per emitter step is constant. Selection is
 * untouched — chi rows and the schedule treat emitter slots like any slot.
 */
export function stepOrbit(
  prepared: PreparedChaosGame,
  x: number,
  y: number,
  z: number,
  rng: Rng,
  auxRng: Rng = rng,
  prevBase = -1,
): OrbitStep {
  const idx = pickIndex(prepared, rng, prevBase);
  const baseIdx = idx % prepared.baseTransformCount;
  const emitter =
    prepared.emitters !== null ? prepared.emitters[baseIdx] : null;
  let nx: number;
  let ny: number;
  let nz: number;
  if (emitter !== null) {
    // Condensation step (see the doc above): pose a fresh shape sample by
    // this slot's affine; the incoming point and the variations are
    // deliberately not consulted.
    const sample = emitter(mulberry32(emitterSeed(rng)));
    const p = applyAffine(
      prepared.affines[idx],
      sample[0],
      sample[1],
      sample[2],
    );
    nx = p[0];
    ny = p[1];
    nz = p[2];
  } else {
    const p = applyAffine(prepared.affines[idx], x, y, z);
    const warp = prepared.variations[idx];
    if (warp === null) {
      nx = p[0];
      ny = p[1];
      nz = p[2];
    } else {
      // Nonlinear maps can send a point to infinity — or, at a singularity,
      // to NaN. The reseed guard below catches both (NaN fails
      // Number.isFinite), stopping a bad landing from poisoning the rest of
      // the orbit.
      const q = warp(p[0], p[1], p[2], auxRng);
      nx = q[0];
      ny = q[1];
      nz = q[2];
    }
    // The slot's POST-AFFINE (flam3's post=), between the variation sum and
    // the symmetry post-rotation — the engine ordering every mirror
    // realizes. `null` (every map that authors none) skips: the affine
    // result passes through untouched, byte-identically. Emitter steps
    // never reach here — their branch above replaces the whole
    // affine+variation application, and the post is part of the pipeline it
    // replaces.
    const post = prepared.posts[idx];
    if (post !== null) {
      const m = post.m;
      const t = post.t;
      const px = m[0] * nx + m[1] * ny + m[2] * nz + t[0];
      const py = m[3] * nx + m[4] * ny + m[5] * nz + t[1];
      const pz = m[6] * nx + m[7] * ny + m[8] * nz + t[2];
      nx = px;
      ny = py;
      nz = pz;
    }
  }
  const post = prepared.postRotations[idx];
  if (post !== null) {
    const rx = post[0] * nx + post[1] * ny + post[2] * nz;
    const ry = post[3] * nx + post[4] * ny + post[5] * nz;
    const rz = post[6] * nx + post[7] * ny + post[8] * nz;
    nx = rx;
    ny = ry;
    nz = rz;
  }
  let escaped = false;
  if (
    !Number.isFinite(nx) ||
    !Number.isFinite(ny) ||
    !Number.isFinite(nz) ||
    Math.abs(nx) > ESCAPE_LIMIT ||
    Math.abs(ny) > ESCAPE_LIMIT ||
    Math.abs(nz) > ESCAPE_LIMIT
  ) {
    nx = auxRng() - 0.5;
    ny = auxRng() - 0.5;
    nz = auxRng() - 0.5;
    escaped = true;
  }
  return {
    x: nx,
    y: ny,
    z: nz,
    index: baseIdx,
    escaped,
  };
}

/**
 * Compute the plotted point for an orbit point: the point itself, optionally
 * bent by the scheduled-hybrid POST-WORD and then — when `prepared` has a
 * final transform — by the final-transform "lens" (fractal-flame
 * terminology: applied only at plot time, never fed back into the orbit; see
 * {@link runChaosGame}). A nonlinear lens can diverge at a singularity; the
 * bent point is only adopted while every coordinate stays finite, otherwise
 * this returns its input unchanged so a bad landing never produces NaN/Inf.
 *
 * THE POST-WORD RUNS FIRST, THEN THE LENS: with a prepared schedule
 * ({@link PreparedSchedule}), `depth` B-maps — each drawn independently by
 * {@link pickScheduleIndex}, EXACTLY ONE draw from the PRIMARY `rng` per
 * level (the pick stream's rigidity rule: `depth` draws exactly when the
 * block is present, zero when absent) — are applied to the plotted point in
 * sequence, and the lens then bends the RESULT. The whole word is computed
 * unconditionally (all `depth` draws happen even if the arithmetic
 * overflows — the draw count must be a pure function of the document, or a
 * morph's pinned-seed correspondence breaks), and the bent point is adopted
 * only while finite, exactly the lens's own rule: on non-finite, the
 * post-word falls back to the point BEFORE the word and the lens applies to
 * that. Affine B-maps draw nothing themselves, so `auxRng` stays the
 * stochastic LENS's stream alone.
 */
export function plotPoint(
  prepared: PreparedChaosGame,
  x: number,
  y: number,
  z: number,
  rng: Rng,
  auxRng: Rng = rng,
): Vec3 {
  const { finalAffine, finalWarp, finalPost, schedule } = prepared;
  let px = x;
  let py = y;
  let pz = z;
  if (schedule !== null) {
    let sx = px;
    let sy = py;
    let sz = pz;
    for (let d = 0; d < schedule.depth; d++) {
      const b = schedule.affines[pickScheduleIndex(schedule, rng)];
      const m = b.m;
      const t = b.t;
      const nx = m[0] * sx + m[1] * sy + m[2] * sz + t[0];
      const ny = m[3] * sx + m[4] * sy + m[5] * sz + t[1];
      const nz = m[6] * sx + m[7] * sy + m[8] * sz + t[2];
      sx = nx;
      sy = ny;
      sz = nz;
    }
    if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) {
      px = sx;
      py = sy;
      pz = sz;
    }
  }
  if (finalAffine === null) return [px, py, pz];
  const p = applyAffine(finalAffine, px, py, pz);
  let fx = p[0];
  let fy = p[1];
  let fz = p[2];
  if (finalWarp !== null) {
    const q = finalWarp(fx, fy, fz, auxRng);
    fx = q[0];
    fy = q[1];
    fz = q[2];
  }
  // The lens's own post-affine, after its variation blend — the same
  // affine -> variations -> post order a base map realizes, one lens over.
  if (finalPost !== null) {
    const m = finalPost.m;
    const t = finalPost.t;
    const gx = m[0] * fx + m[1] * fy + m[2] * fz + t[0];
    const gy = m[3] * fx + m[4] * fy + m[5] * fz + t[1];
    const gz = m[6] * fx + m[7] * fy + m[8] * fz + t[2];
    fx = gx;
    fy = gy;
    fz = gz;
  }
  if (Number.isFinite(fx) && Number.isFinite(fy) && Number.isFinite(fz)) {
    return [fx, fy, fz];
  }
  return [px, py, pz];
}
