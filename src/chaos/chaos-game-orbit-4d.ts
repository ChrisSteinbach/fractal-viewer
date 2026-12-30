/**
 * The 4D twins of `chaos-game-orbit.ts`'s pick, orbit step and plot seam: the
 * reference the 4D recorders' hand-inlined loops follow.
 */

import { applyAffine4 } from "../shape/affine4";
import { emitterSeed } from "./chaos-game-emitters";
import { ESCAPE_LIMIT, pickScheduleIndex } from "./chaos-game-orbit";
import type { PreparedChaosGame4 } from "./chaos-game-prepare-4d";
import { mulberry32, type Rng } from "../shape/rng";
import type { Vec4 } from "../shape/vec";

/**
 * Smallest index whose cumulative weight exceeds `r = rng() * totalWeight`, or
 * the plain uniform draw `Math.floor(rng() * n)` when no transform has a
 * non-1 weight — the fast, RNG-identical path for the common unweighted case
 * (see {@link prepareChaosGame4}). Mirrors `chaos-game-orbit.ts`'s `pickIndex`
 * exactly, one dimension up (the pick itself has no dimension — it only ever
 * touches `prepared.transformCount`/`cumulative`/`totalWeight`), including
 * `prevBase`: the graph-directed row draw, the degenerate-row fallback, and
 * the exactly-one-`rng()`-draw discipline are that function's, word for word
 * — see its doc.
 *
 * Exported so a future hand-inlined 4D hot loop (a `flame-gpu.ts`-style
 * accumulator) can pick a transform the exact same way {@link stepOrbit4}
 * does, without paying for `stepOrbit4`'s per-call `OrbitStep4` allocation.
 */
export function pickIndex4(
  prepared: PreparedChaosGame4,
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

/** The orbit point (and the transform that produced it) after one {@link stepOrbit4} call. */
export interface OrbitStep4 {
  x: number;
  y: number;
  z: number;
  w: number;
  /** Index of the transform that produced this step (see `stepOrbit`'s caveat
   * about the escape-reseed case — the same caveat applies here). */
  index: number;
  /** Whether this step escape-reseeded — `chaos-game-orbit.ts`'s
   * `OrbitStep.escaped`, same chi-threading contract (`next prevBase =
   * escaped ? -1 : index`). Chi-free callers can ignore it. */
  escaped: boolean;
}

/**
 * Advance the 4D chaos-game orbit by one iteration: pick a random transform
 * (per `prepared`'s weights), apply its affine + variation, and reseed all
 * four coordinates if the landing point escapes to infinity. Pure: takes the
 * current orbit point and returns the next one plus the chosen transform
 * index, so a caller — the warmup loop, {@link runChaosGame4}'s recording
 * loop, or a future 4D histogram accumulator — carries the state forward
 * itself.
 *
 * Mirrors `chaos-game-orbit.ts`'s `stepOrbit` one dimension up: same pick, same
 * affine-then-variation order, same post-rotation position, same escape check
 * (now over all four coordinates), same reseed-all-coordinates recovery.
 *
 * Symmetry: when `prepared` has rotated copies, the picked slot's
 * `postRotations` entry — the copy's 4x4 rotation, applied to the map's FULL
 * affine + variation output — bends the landing point before the escape
 * check, since that rotated point is what actually feeds back into the orbit.
 * `null` (every slot at symmetry order 1, and every unrotated copy-0 slot at
 * any order) skips this step entirely, so the RNG stream and every coordinate
 * stay byte-identical to the pre-symmetry code path exactly where there is
 * nothing to rotate. The returned `index` is always the BASE map index
 * (`idx % prepared.baseTransformCount`), never the expanded slot, so
 * per-transform coloring and the editor's selection keep meaning "logical
 * map" regardless of which kaleidoscope copy actually fired.
 *
 * `auxRng` mirrors `stepOrbit`'s parameter of the same name — the
 * stream every iteration-local draw (a stochastic variation's coin flips,
 * the escape-reseed coordinates) comes from, defaulting to `rng` itself (the
 * original single-stream behavior, byte-identical for every existing
 * caller). See that doc for why a separate stream keeps morph samples
 * point-for-point correspondent.
 *
 * `prevBase` mirrors `stepOrbit`'s parameter of the same name — the
 * graph-directed selection state the CALLER threads (`next = step.escaped ?
 * -1 : step.index`); `-1` (the default) is the entry pick, and with no chi
 * rows the parameter is inert.
 *
 * EMITTER STEPS mirror `stepOrbit`'s condensation branch — same one-seed-
 * draw discipline ({@link emitterSeed}), same skipped variations, same
 * post-rotation/escape/plot treatment of the emitted point — with the ONE
 * dimensional decision stated here because this is where it acts: the
 * shape vocabulary is 3D (`shapes.ts`'s parity statement), so the sample
 * is embedded AT `w = 0` — `(sx, sy, sz, 0)` — and the transform's own 4D
 * affine poses it, exactly as `toTransform4` embeds a flat map. The `w`
 * column of `M` therefore drops out of the emitted point's algebra, and an
 * emitter reaches out of the `w = 0` slice exactly as far as its
 * transform's `w` block sends it.
 */
export function stepOrbit4(
  prepared: PreparedChaosGame4,
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng,
  auxRng: Rng = rng,
  prevBase = -1,
): OrbitStep4 {
  const idx = pickIndex4(prepared, rng, prevBase);
  const baseIdx = idx % prepared.baseTransformCount;
  const emitter =
    prepared.emitters !== null ? prepared.emitters[baseIdx] : null;
  let nx: number;
  let ny: number;
  let nz: number;
  let nw: number;
  if (emitter !== null) {
    // Condensation step (doc above): the 3D sample lifts to (sx, sy, sz, 0)
    // and the slot's 4D affine poses it; incoming point and variations are
    // deliberately not consulted.
    const sample = emitter(mulberry32(emitterSeed(rng)));
    const p = applyAffine4(
      prepared.affines[idx],
      sample[0],
      sample[1],
      sample[2],
      0,
    );
    nx = p[0];
    ny = p[1];
    nz = p[2];
    nw = p[3];
  } else {
    const p = applyAffine4(prepared.affines[idx], x, y, z, w);
    const warp = prepared.variations[idx];
    if (warp === null) {
      nx = p[0];
      ny = p[1];
      nz = p[2];
      nw = p[3];
    } else {
      // Nonlinear maps can send a point to infinity — or, at a singularity,
      // to NaN. The reseed guard below catches both (NaN fails
      // Number.isFinite), stopping a bad landing from poisoning the rest of
      // the orbit.
      const q = warp(p[0], p[1], p[2], p[3], auxRng);
      nx = q[0];
      ny = q[1];
      nz = q[2];
      nw = q[3];
    }
    // The slot's POST-AFFINE, between the variation sum and the
    // post-rotation — stepOrbit's insertion one dimension up. `null`
    // (every map that authors none) skips. Emitter steps never reach here.
    const post = prepared.posts[idx];
    if (post !== null) {
      const m = post.m;
      const t = post.t;
      const px = m[0] * nx + m[1] * ny + m[2] * nz + m[3] * nw + t[0];
      const py = m[4] * nx + m[5] * ny + m[6] * nz + m[7] * nw + t[1];
      const pz = m[8] * nx + m[9] * ny + m[10] * nz + m[11] * nw + t[2];
      const pw = m[12] * nx + m[13] * ny + m[14] * nz + m[15] * nw + t[3];
      nx = px;
      ny = py;
      nz = pz;
      nw = pw;
    }
  }
  const post = prepared.postRotations[idx];
  if (post !== null) {
    const rx = post[0] * nx + post[1] * ny + post[2] * nz + post[3] * nw;
    const ry = post[4] * nx + post[5] * ny + post[6] * nz + post[7] * nw;
    const rz = post[8] * nx + post[9] * ny + post[10] * nz + post[11] * nw;
    const rw = post[12] * nx + post[13] * ny + post[14] * nz + post[15] * nw;
    nx = rx;
    ny = ry;
    nz = rz;
    nw = rw;
  }
  let escaped = false;
  if (
    !Number.isFinite(nx) ||
    !Number.isFinite(ny) ||
    !Number.isFinite(nz) ||
    !Number.isFinite(nw) ||
    Math.abs(nx) > ESCAPE_LIMIT ||
    Math.abs(ny) > ESCAPE_LIMIT ||
    Math.abs(nz) > ESCAPE_LIMIT ||
    Math.abs(nw) > ESCAPE_LIMIT
  ) {
    nx = auxRng() - 0.5;
    ny = auxRng() - 0.5;
    nz = auxRng() - 0.5;
    nw = auxRng() - 0.5;
    escaped = true;
  }
  return {
    x: nx,
    y: ny,
    z: nz,
    w: nw,
    index: baseIdx,
    escaped,
  };
}

/**
 * Compute the plotted point for a 4D orbit point: the point itself,
 * optionally bent by the scheduled-hybrid POST-WORD and then — when
 * `prepared` has a final transform — by the final-transform "lens"
 * (fractal-flame terminology: applied only at plot time, never fed back into
 * the orbit; see {@link runChaosGame4}). Mirrors `chaos-game-orbit.ts`'s
 * `plotPoint` one dimension up, stage for stage: the post-word runs FIRST
 * (`depth` B-picks, each EXACTLY ONE draw from the PRIMARY `rng` through the
 * one shared `pickScheduleIndex`, the word computed unconditionally and
 * adopted only while all four coordinates stay finite — on non-finite it
 * falls back to the point BEFORE the word), THEN the lens bends the result,
 * with its own adopt-only-if-finite rule.
 *
 * `auxRng` mirrors `plotPoint`'s parameter of the same name: the
 * stream a stochastic lens's own draws come from, defaulting to `rng` — the
 * original single-stream behavior. Affine B-maps draw nothing themselves.
 */
export function plotPoint4(
  prepared: PreparedChaosGame4,
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng,
  auxRng: Rng = rng,
): Vec4 {
  const { finalAffine, finalWarp, finalPost, schedule } = prepared;
  let px = x;
  let py = y;
  let pz = z;
  let pw = w;
  if (schedule !== null) {
    let sx = px;
    let sy = py;
    let sz = pz;
    let sw = pw;
    for (let d = 0; d < schedule.depth; d++) {
      const b = schedule.affines[pickScheduleIndex(schedule, rng)];
      const m = b.m;
      const t = b.t;
      const nx = m[0] * sx + m[1] * sy + m[2] * sz + m[3] * sw + t[0];
      const ny = m[4] * sx + m[5] * sy + m[6] * sz + m[7] * sw + t[1];
      const nz = m[8] * sx + m[9] * sy + m[10] * sz + m[11] * sw + t[2];
      const nw = m[12] * sx + m[13] * sy + m[14] * sz + m[15] * sw + t[3];
      sx = nx;
      sy = ny;
      sz = nz;
      sw = nw;
    }
    if (
      Number.isFinite(sx) &&
      Number.isFinite(sy) &&
      Number.isFinite(sz) &&
      Number.isFinite(sw)
    ) {
      px = sx;
      py = sy;
      pz = sz;
      pw = sw;
    }
  }
  if (finalAffine === null) return [px, py, pz, pw];
  const p = applyAffine4(finalAffine, px, py, pz, pw);
  let fx = p[0];
  let fy = p[1];
  let fz = p[2];
  let fw = p[3];
  if (finalWarp !== null) {
    const q = finalWarp(fx, fy, fz, fw, auxRng);
    fx = q[0];
    fy = q[1];
    fz = q[2];
    fw = q[3];
  }
  // The lens's own post-affine, after its variation blend — the lens order
  // one dimension up.
  if (finalPost !== null) {
    const m = finalPost.m;
    const t = finalPost.t;
    const gx = m[0] * fx + m[1] * fy + m[2] * fz + m[3] * fw + t[0];
    const gy = m[4] * fx + m[5] * fy + m[6] * fz + m[7] * fw + t[1];
    const gz = m[8] * fx + m[9] * fy + m[10] * fz + m[11] * fw + t[2];
    const gw = m[12] * fx + m[13] * fy + m[14] * fz + m[15] * fw + t[3];
    fx = gx;
    fy = gy;
    fz = gz;
    fw = gw;
  }
  if (
    Number.isFinite(fx) &&
    Number.isFinite(fy) &&
    Number.isFinite(fz) &&
    Number.isFinite(fw)
  ) {
    return [fx, fy, fz, fw];
  }
  return [px, py, pz, pw];
}
