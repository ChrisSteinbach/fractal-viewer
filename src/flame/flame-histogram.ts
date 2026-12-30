/**
 * The flame histogram: its one layout, what a deposit weight means in it, and
 * the supersample budget its allocation allows. Both accumulators (`flame.ts`,
 * `flame-4d.ts`), the GPU converters and every display stage share it.
 */
import { CHAOS_SUB_ORBIT_POINTS } from "../chaos/chaos-game-orbit";
import type { PointTilingCursorState } from "../chaos/point-tiling";
import type { Vec3 } from "../shape/vec";

/**
 * A 2D density accumulation: one bucket per pixel of the target image, each
 * tracking how many iterations landed there and their summed color (so the
 * average — `sumRGB / hits` — is the bucket's color). Both `hits` and
 * `sumRGB` are `Float64Array`, not `Float32Array`, because a single hot
 * bucket in a converged render can exceed 2^24 — the point past which
 * `Float32` can no longer represent every integer exactly, and, worse, where
 * its ULP exceeds 1: once `sumRGB[o]` (which accumulates an O(1) palette
 * channel per hit) passes that magnitude in `Float32`, `+=` increments
 * smaller than the local ULP round away to a complete no-op, so the sum
 * *stops growing* while `hits` (correctly `Float64`) keeps climbing —
 * `sumRGB / hits` then systematically undershoots, desaturating and
 * darkening exactly the hottest, most-converged bucket toward black. That
 * is precisely the region this renderer (and the higher iteration counts
 * progressive rendering pushes toward) is built to render brightest, so the
 * extra memory (~2x `sumRGB`'s share — roughly 66 MB total at 1920x1080)
 * buys
 * correctness where it matters most, not just cosmetic precision.
 *
 * Pass a histogram back into {@link accumulateFlame} to keep converging it —
 * see {@link createFlameHistogram} and {@link accumulateFlame}'s `orbit`
 * field for how a chunked render resumes.
 */
export interface FlameHistogram {
  width: number;
  height: number;
  /** Hit count per bucket, row-major (`row * width + col`), length `width * height`. */
  hits: Float64Array;
  /** Summed color per bucket, interleaved RGB, length `width * height * 3`. */
  sumRGB: Float64Array;
  /**
   * The running sum of DEPOSITED hit weights — the exact sum of the `hits`
   * array at any moment the same sites write both (tiling mirror deposits and
   * the balloon echo's second splat included), so the mean
   * `hitMass / (width * height)` is the actual mean of the `hits` array and
   * `h / mean` in {@link tonemapFlame} is a pure ratio. "Samples per pixel"
   * is deliberately NOT the definition: weighted deposits (density
   * estimation, tiling, the echo) make a plot count ambiguous and would fork
   * CPU/GPU definitions, while mass is derivable from the histogram itself
   * on both engines. Maintained at every deposit site, recomputed exactly by
   * both downsamplers and all four GPU converters (each already walks every
   * output bucket for `maxHits`), and pinned by an invariant test —
   * `sum(hist.hits) === hist.hitMass` within fp tolerance — so a missed site
   * fails loudly.
   */
  hitMass: number;
  /**
   * Highest hit count seen in any bucket so far. INSTRUMENT ONLY — it no
   * longer anchors {@link tonemapFlame} (the log-density curve now
   * normalizes on the mean deposited density, see {@link hitMass}); it stays
   * because diagnostics read it (gpu-bench's agreement legs report
   * maxHits CPU/GPU, the tiling sheets report it per pose) and its
   * maintenance sites are the cheapest per-bucket scan the converters and
   * downsamplers already perform.
   */
  maxHits: number;
  /**
   * Orbit continuation point: where the chaos-game iterator left off. Not
   * part of the image — internal iterator state that lets a chunked,
   * progressive render (repeated {@link accumulateFlame} calls passing the
   * same histogram back in) resume the exact same orbit instead of
   * restarting — and rewarming — it every chunk.
   */
  orbit: Vec3;
  /**
   * The orbit's color coordinate (flam3 semantics): a value in `[0, 1]` that
   * blends toward the picked transform's slot each step, indexing a smooth
   * gradient palette when {@link accumulateFlame} is given a `colorLUT`. Kept
   * on the histogram — alongside {@link orbit} — so a chunked render resumes
   * the exact same color walk; only read/written on the `colorLUT` path (it
   * stays at its `0.5` default in the per-transform `"legacy"` mode). NOT
   * folded into `orbit` because it is not a spatial coordinate.
   */
  orbitColor: number;
  /**
   * The 4D orbit's fourth-coordinate continuation — `flame-4d.ts`'s
   * `accumulateFlame4` twin of {@link orbit}'s `x`/`y`/`z`, kept here (rather
   * than a fourth slot on `orbit` itself) so `orbit` stays exactly the `Vec3`
   * every 3D caller already expects. Used ONLY by `accumulateFlame4`; stays at
   * its `0` default on the 3D path (`accumulateFlame` never reads or writes
   * it), so nothing here changes for any existing caller.
   */
  orbitW: number;
  /**
   * Graph-directed selection continuation: the BASE index of the last
   * applied map (`-1` = entry pick — the fresh-histogram default, and what
   * an escape-reseed resets to). Only meaningful when the prepared system
   * carries chi rows; a chi-free accumulation never reads it. Kept on the
   * histogram — like {@link orbit}/{@link orbitColor} — so a chunked render
   * resumes the exact same selection walk.
   */
  orbitPrevBase: number;
  /**
   * Plotted points remaining in the current chaos SUB-ORBIT before the next
   * re-fuse (`chaos-game-orbit.ts`'s {@link CHAOS_SUB_ORBIT_POINTS}, the
   * fresh-histogram default — the opening warm-up IS sub-orbit 0's fuse).
   * Persisted here — NOT worker-local — so the re-fuse cadence is a pure
   * function of accumulated iterations, independent of worker CHUNK
   * boundaries (chunk sizes vary per frame budget; the rendered object must
   * not). Only meaningful on the chi path, like {@link orbitPrevBase}.
   */
  orbitChaosLeft: number;
  /**
   * Plot-time tiling continuation. Lazily attached only when an active
   * {@link PointTilingPlan} is supplied, so every untiled histogram retains
   * its historical runtime shape. Credit and cursor live beside the orbit so
   * progressive chunk boundaries cannot change the weighted image sequence.
   */
  pointTiling?: PointTilingCursorState;
}

/** A fresh, empty histogram: every bucket at zero hits, ready to accumulate into. */
export function createFlameHistogram(
  width: number,
  height: number,
): FlameHistogram {
  return {
    width,
    height,
    hits: new Float64Array(width * height),
    sumRGB: new Float64Array(width * height * 3),
    maxHits: 0,
    hitMass: 0,
    orbit: [0, 0, 0],
    orbitColor: 0.5,
    orbitW: 0,
    orbitPrevBase: -1,
    orbitChaosLeft: CHAOS_SUB_ORBIT_POINTS,
  };
}

/**
 * Wrap externally-owned bucket arrays as a {@link FlameHistogram} — the
 * shared-memory counterpart to {@link createFlameHistogram}. Exists for the
 * flame worker's SharedArrayBuffer transport, where `hits`/`sumRGB`
 * are views over memory shared between the worker (which downsamples into
 * them) and the main thread (which tone-maps straight out of them): both
 * sides need the same wrapper, and neither should have to know that `orbit`/
 * `orbitColor` are meaningless filler on a display-only histogram (see
 * `downsampleFlame`'s closing comment for why).
 *
 * `maxHits`/`hitMass` are parameters (not recomputed) because the caller —
 * the shared-frame notification, or a GPU readback converter — already knows
 * both scalars for the array it is handing over; `hitMass` is the tone-map's
 * normalizer and MUST be the sum of the wrapped `hits` (the worker's
 * downsamplers and GPU converters maintain it exactly like `maxHits`), or
 * every bucket's density — and with it the whole image's brightness —
 * shifts.
 */
export function viewFlameHistogram(
  width: number,
  height: number,
  hits: Float64Array,
  sumRGB: Float64Array,
  maxHits: number,
  hitMass: number,
): FlameHistogram {
  return {
    width,
    height,
    hits,
    sumRGB,
    maxHits,
    hitMass,
    orbit: [0, 0, 0],
    orbitColor: 0.5,
    orbitW: 0,
    orbitPrevBase: -1,
    orbitChaosLeft: CHAOS_SUB_ORBIT_POINTS,
  };
}

/**
 * Largest integer supersample factor `<= requested` (and always `>= 1`)
 * whose accumulation buckets — `(width * ss) * (height * ss)` — fit within
 * `maxBuckets`. `width`/`height` are the DISPLAY resolution (already
 * whatever the device's pixel ratio made it — see the app layer's
 * `flameRenderSize`), so supersample multiplies an already-device-scaled
 * size; on a hi-DPI display this can demand a single, huge `Float64Array`
 * allocation before the user-chosen supersample factor even applies. This
 * caps that proactively — a fixed byte budget divided among what
 * `createFlameHistogram` actually allocates (`hits` + `sumRGB`, both
 * `Float64`) turns into a bucket-count ceiling the caller passes in.
 *
 * A tiny loop, not a closed-form `sqrt`, because `requested` is always a
 * small integer (a handful at most) in practice — clearer to read as "try
 * each size down from what was asked" than to reason about rounding at a
 * `Math.sqrt` boundary.
 */
export function clampSupersampleToBudget(
  width: number,
  height: number,
  requested: number,
  maxBuckets: number,
): number {
  const start = Math.max(1, Math.floor(requested));
  if (width <= 0 || height <= 0) return start;
  for (let ss = start; ss > 1; ss--) {
    if (width * ss * (height * ss) <= maxBuckets) return ss;
  }
  return 1;
}
