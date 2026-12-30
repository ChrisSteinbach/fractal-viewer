/**
 * flam3's density estimation: the finished frame's density-adaptive
 * downsample, in the linear accumulation domain. The class map here is the one
 * definition the CPU scatter and `flame-gpu.ts`'s gather both consume.
 */
import { createFlameHistogram } from "./flame-histogram";
import type { FlameHistogram } from "./flame-histogram";

/**
 * Controls for {@link adaptiveDownsampleFlame}'s per-source kernel width —
 * flam3's "density estimation" parameters, with flam3's meanings.
 */
export interface DensityEstimatorParams {
  /** flam3's `estimator_radius`: the kernel width (output pixels, before
   * flam3's one-bucket `+1`) a source cell with ~one hit spreads over — the
   * widest any kernel gets, filling gaps in sparse/noisy regions. The width
   * is where the kernel is CUT, not its sigma (see
   * {@link adaptiveDownsampleFlame}'s ALGORITHM). */
  estimatorRadius: number;
  /** flam3's `estimator_minimum`: the floor a densely-sampled source's width
   * narrows to; 0 leaves well-sampled regions pin-sharp (a width of one
   * source cell, which spreads nothing). Clamped to `estimatorRadius` if
   * given a larger value, so "minimum" can never exceed "maximum". */
  estimatorMinimumRadius: number;
  /** flam3's `estimator_curve`: how quickly the width narrows as a source's
   * own hit count grows — `width / count ** estimatorCurve`. Below 1 the
   * width narrows gently, so moderately-sampled regions keep some
   * smoothing; above 1 it collapses to the minimum after a few hits. flam3's
   * default is 0.4. */
  estimatorCurve: number;
}

/** Steps (in output pixels) between distinct precomputed kernel widths in
 * {@link adaptiveDownsampleFlame} — see its doc for why widths are quantized
 * into a small set of classes instead of every source building its own
 * kernel. */
const RADIUS_QUANTUM = 0.5;

/**
 * Side length (source cells) of one occupancy tile in the GPU adaptive
 * port's occupied-footprint clip (`flame-gpu.ts`'s adaptive section). Small
 * enough that a tile is a fine-grained emptiness probe and the occupied
 * bounding box hugs the content, large enough that the table stays small
 * (~1/16th of the histogram's cell count). Chosen by measurement on the
 * imported Electric Sheep corpus at 960x540 output, when the CPU pass was
 * the same clipped gather: the clipped scan was 20-40% smaller at 4 than at
 * 16. EXPORTED because the generated WGSL interpolates it as `TILE`.
 */
export const OCCUPANCY_TILE = 4;

/**
 * The number of source taps one output cell's clipped GPU gather may scan:
 * the `(2 * radiusX + 1) x (2 * radiusY + 1)` footprint clipped to the
 * source histogram's bounds and to an occupied bounding box (`clipX0`..
 * `clipY1`, inclusive source coordinates; pass the full in-bounds rect for
 * an unclipped cell). This is the GPU adaptive port's WORK unit, the one
 * definition its packer charges per cell (`packGpuAdaptive`'s `cellWork`)
 * and the worker's `estimateProgress` totals report.
 *
 * `baseX`/`baseY` are the cell's home source coordinate and `radiusX`/
 * `radiusY` the footprint half-extents.
 */
export function adaptiveGatherWork(
  baseX: number,
  baseY: number,
  radiusX: number,
  radiusY: number,
  srcWidth: number,
  srcHeight: number,
  clipX0: number,
  clipY0: number,
  clipX1: number,
  clipY1: number,
): number {
  const x0 = Math.max(0, baseX - radiusX, clipX0);
  const x1 = Math.min(srcWidth - 1, baseX + radiusX, clipX1);
  const y0 = Math.max(0, baseY - radiusY, clipY0);
  const y1 = Math.min(srcHeight - 1, baseY + radiusY, clipY1);
  return (x1 - x0 + 1) * (y1 - y0 + 1);
}

/**
 * Work charged to every output cell on top of its taps — the GPU gather's
 * per-cell class/footprint setup, and the CPU scatter's final write of the
 * cell. Keeping it nonzero also keeps {@link AdaptiveDownsampleJob.total}
 * positive for an all-empty frame (so progress is always a real fraction).
 * EXPORTED because the GPU port's progress charges the same base unit in
 * its own per-cell work sum — one definition, not two.
 */
export const ADAPTIVE_CELL_BASE_WORK = 1;

/**
 * A resumable {@link adaptiveDownsampleFlame} pass: the same scatter, split
 * into bounded {@link run} steps that report work done against a total
 * fixed before the first tap is spread. The flame worker drives one of
 * these across scheduler ticks so the finished-frame density estimate can
 * report determinate progress and yield to live commands; the one-shot
 * wrapper below is the same job run to completion in a single step, so the
 * two can never render different frames.
 *
 * The split is safe for the output because every source is spread in the
 * same row-major order regardless of where a step boundary falls, into a
 * private accumulator the target only receives once the pass finishes (a
 * reused target — possibly the shared buffer the main thread tone-maps
 * from — never shows a half-spread frame). Work units are whole numbers, so
 * summing them in bands versus one pass is exact in Float64 — `done`
 * reaches `total` exactly, not approximately.
 */
export interface AdaptiveDownsampleJob {
  /** Predicted total work, fixed when the job is created. Always positive. */
  readonly total: number;
  /** Work completed so far. Reaches exactly {@link total} when
   * {@link run} first returns true. */
  readonly done: number;
  /**
   * Run sources in row-major order until at least `workBudget` more work
   * units have been charged, or the pass completes. Returns true once the
   * pass is complete (subsequent calls are no-ops returning true). At least
   * one unit of work always runs, so any budget makes progress — the
   * caller's band can therefore never wedge.
   */
  run(workBudget: number): boolean;
  /**
   * The completed output histogram (the `out` the job was created with, or a
   * freshly allocated one). Throws if the pass hasn't finished — a partial
   * frame must never be mistaken for a result.
   */
  result(): FlameHistogram;
}

/**
 * One distinct quantized kernel width in {@link adaptiveClassMap}: the
 * separable, box-integrated scatter weights every SOURCE cell in that class
 * spreads with, plus the per-source in-bounds renormalization. Built in
 * SOURCE-cell units per axis.
 *
 * Indexing (x shown; y is the same with rows): a source at column `sx`
 * contributes to the output cell whose home block starts at column `baseX`
 * with weight `kernelX[sx - baseX + radiusX] * normX[sx]` (times the y
 * pair). `kernelX` is flam3's 1-D kernel box-summed over the `scaleX`
 * source columns of that home block — exactly "spread at source resolution,
 * then box-average into output cells", which is what keeps a narrow kernel
 * mass-exact under supersampling. Offsets past the kernel's reach hold 0.
 *
 * This is the shape BOTH engines share: the CPU job scatters with it, and
 * the GPU adaptive seam narrows the four arrays to f32 and gathers with
 * them — so the two can never pick a different kernel for a source.
 */
export interface AdaptiveRadiusClass {
  /** The quantized flam3 width this class was created for, in output pixels
   * — a multiple of `RADIUS_QUANTUM`. */
  radius: number;
  /** flam3's width `h` in source cells, per axis (`radius * scale`): the
   * kernel is `exp(-4.5 d^2 / h^2)`, cut at `ceil(h) - 1` cells. */
  widthX: number;
  widthY: number;
  /** Half-extents of {@link kernelX}/{@link kernelY}: the cut plus the
   * home block's `scale - 1` (the box sum's reach). */
  radiusX: number;
  radiusY: number;
  /** Box-summed weight at source-minus-block-origin offset `u`, stored at
   * `[u + radiusX]` / `[u + radiusY]`. */
  kernelX: Float64Array;
  kernelY: Float64Array;
  /** Per SOURCE column/row: `1 / (scale * in-bounds kernel sum)` — the
   * renormalization that keeps a source near the frame's edge from losing
   * the mass its kernel would spread off-image, and folds in the box
   * average's `1 / scale`. Length `srcWidth` / `srcHeight`. */
  normX: Float64Array;
  normY: Float64Array;
}

/**
 * {@link adaptiveClassMap}'s result: the per-output-cell kernel-CLASS
 * assignment, in the one shape both engines consume. A source cell's class
 * is the class of the output cell whose home block contains it.
 *
 * Extracted so the class mapping cannot drift between the CPU scatter and
 * the GPU adaptive-display seam, and — the load-bearing half — so it stays
 * CPU-side: a quantized width-class boundary is a DISCONTINUITY in the
 * output, so the class must be chosen from f64 counts, never picked by f32
 * GPU arithmetic. Uploading the map means only the per-tap arithmetic is
 * f32.
 */
export interface AdaptiveClassMap {
  /**
   * Kernel class index per output cell, row-major (`row * outWidth + col`),
   * indexing {@link classes}. Every cell gets a class — an empty home block
   * maps to the widest width, which no source ever spreads with (an empty
   * block holds no source).
   */
  classOf: Int32Array<ArrayBuffer>;
  /** Distinct classes in first-use order (row-major cell order). */
  classes: AdaptiveRadiusClass[];
  /** The widest `radiusX`/`radiusY` over {@link classes} — the footprint a
   * GATHER must scan so that every source whose kernel reaches a cell is
   * visited. */
  maxRadiusX: number;
  maxRadiusY: number;
}

/** flam3's 1-D density-estimation kernel for width `h` source cells (rect.c
 * / filters.c `flam3_create_de_filters`: the Gaussian filter
 * `exp(-2 x^2)` at `x = 1.5 d / h`, nonzero only out to `ceil(h) - 1`
 * cells), normalized to unit sum. Index `k + cut` for offset `k`. */
function flam3DeKernel(h: number): Float64Array {
  const cut = Math.max(0, Math.ceil(h) - 1);
  const g = new Float64Array(2 * cut + 1);
  let sum = 0;
  for (let k = -cut; k <= cut; k++) {
    const d = (1.5 * k) / h;
    const v = Math.exp(-2 * d * d);
    g[k + cut] = v;
    sum += v;
  }
  for (let k = 0; k < g.length; k++) g[k] /= sum;
  return g;
}

/** Box-sum `g` (cut `cut`) over a `scale`-cell home block: entry
 * `u + radius` holds `sum_{i < scale} g(i - u)`, `radius = cut + scale - 1`
 * — see {@link AdaptiveRadiusClass}'s indexing note. */
function boxSummedKernel(g: Float64Array, scale: number): Float64Array {
  const cut = (g.length - 1) / 2;
  const radius = cut + scale - 1;
  const out = new Float64Array(2 * radius + 1);
  for (let u = -radius; u <= radius; u++) {
    let sum = 0;
    for (let i = 0; i < scale; i++) {
      const k = i - u;
      if (k >= -cut && k <= cut) sum += g[k + cut];
    }
    out[u + radius] = sum;
  }
  return out;
}

/** Per-source renormalization for one axis: `1 / (scale * sum over
 * in-bounds output cells of the box-summed weight)`. An interior source's
 * sum is the whole kernel (1), so its entry is exactly the box average's
 * `1 / scale`; a source within reach of the edge spreads its full mass over
 * the cells it can reach instead of leaking the rest off-image. */
function edgeNorm(
  kernel: Float64Array,
  radius: number,
  srcSize: number,
  outSize: number,
  scale: number,
): Float64Array {
  const norm = new Float64Array(srcSize);
  for (let s = 0; s < srcSize; s++) {
    const lo = Math.max(0, Math.ceil((s - radius) / scale));
    const hi = Math.min(outSize - 1, Math.floor((s + radius) / scale));
    let sum = 0;
    for (let d = lo; d <= hi; d++) sum += kernel[s - d * scale + radius];
    norm[s] = sum > 0 ? 1 / (scale * sum) : 0;
  }
  return norm;
}

/**
 * Resolve every output cell's home-block count to its kernel class — steps
 * 1-3 of {@link adaptiveDownsampleFlame}'s ALGORITHM, extracted as THE
 * definition both the CPU scatter and the GPU adaptive-display seam consume.
 * Params are clamped here (`estimatorRadius >= 0`, `estimatorMinimumRadius`
 * in `[0, estimatorRadius]`), so no caller can re-derive a different width
 * rule.
 *
 * The walk is row-major and classes are minted on first use, which keeps a
 * class's index stable across both consumers.
 */
export function adaptiveClassMap(
  hist: FlameHistogram,
  outWidth: number,
  outHeight: number,
  params: DensityEstimatorParams,
): AdaptiveClassMap {
  const { width: srcWidth, height: srcHeight, hits: srcHits } = hist;
  const scaleX = srcWidth / outWidth;
  const scaleY = srcHeight / outHeight;
  const estimatorRadius = Math.max(0, params.estimatorRadius);
  const estimatorMinimumRadius = Math.min(
    estimatorRadius,
    Math.max(0, params.estimatorMinimumRadius),
  );
  // flam3's `comp_max_radius = max_rad * ss + 1`: the `+1` is one SOURCE
  // cell ("the assumed distance to the first pixel"), so in output pixels it
  // is `1 / scale`.
  const bucket = 1 / scaleX;
  const widest = estimatorRadius + bucket;
  const narrowest = estimatorMinimumRadius + bucket;

  const classes: AdaptiveRadiusClass[] = [];
  const classIndices = new Map<number, number>();
  const classOf = new Int32Array(outWidth * outHeight);
  let maxRadiusX = 0;
  let maxRadiusY = 0;

  for (let oy = 0; oy < outHeight; oy++) {
    const baseY = oy * scaleY; // exact integer: the output cell's home row.
    for (let ox = 0; ox < outWidth; ox++) {
      const baseX = ox * scaleX; // exact integer: the cell's home column.

      // Step 1: local density from this cell's home block, not a single
      // (noisy) source cell — flam3 sums its ss x ss neighborhood the same
      // way.
      let localCount = 0;
      for (let j = 0; j < scaleY; j++) {
        const rowBase = (baseY + j) * srcWidth;
        for (let i = 0; i < scaleX; i++) {
          localCount += srcHits[rowBase + baseX + i];
        }
      }

      // Step 2: flam3's width curve on the ABSOLUTE count — `width /
      // count ** curve`, clamped to [minimum, maximum]. max(1, count) keeps
      // an empty block at exactly the widest width.
      const width = Math.min(
        widest,
        Math.max(
          narrowest,
          widest / Math.max(1, localCount) ** params.estimatorCurve,
        ),
      );

      // Step 3: resolve the (cached-by-quantized-width) class. The floor at
      // one source cell keeps quantization from rounding a pin-sharp width
      // down to nothing.
      const quantized = Math.max(
        bucket,
        Math.round(width / RADIUS_QUANTUM) * RADIUS_QUANTUM,
      );
      let classIndex = classIndices.get(quantized);
      if (classIndex === undefined) {
        const widthX = quantized * scaleX;
        const widthY = quantized * scaleY;
        const kernelX = boxSummedKernel(flam3DeKernel(widthX), scaleX);
        const kernelY = boxSummedKernel(flam3DeKernel(widthY), scaleY);
        const radiusX = (kernelX.length - 1) / 2;
        const radiusY = (kernelY.length - 1) / 2;
        classIndex = classes.length;
        classes.push({
          radius: quantized,
          widthX,
          widthY,
          radiusX,
          radiusY,
          kernelX,
          kernelY,
          normX: edgeNorm(kernelX, radiusX, srcWidth, outWidth, scaleX),
          normY: edgeNorm(kernelY, radiusY, srcHeight, outHeight, scaleY),
        });
        classIndices.set(quantized, classIndex);
        if (radiusX > maxRadiusX) maxRadiusX = radiusX;
        if (radiusY > maxRadiusY) maxRadiusY = radiusY;
      }
      classOf[oy * outWidth + ox] = classIndex;
    }
  }
  return { classOf, classes, maxRadiusX, maxRadiusY };
}

/** Output-cell range `[lo, hi]` (inclusive, clamped to the frame) a source
 * at `s` reaches with half-extent `radius` — the cells whose home-block
 * origin `d * scale` lies within `radius` of it. */
function reachLo(s: number, radius: number, scale: number): number {
  return Math.max(0, Math.ceil((s - radius) / scale));
}
function reachHi(
  s: number,
  radius: number,
  scale: number,
  outSize: number,
): number {
  return Math.min(outSize - 1, Math.floor((s + radius) / scale));
}

/** Mutable resume state for one banded scatter — see
 * {@link runAdaptiveScatter}. Kept as one object so a run can be a
 * top-level function with local (not closure-slot) array reads: a
 * closure-slot read per tap measured ~13% slower on the gather this
 * replaced. */
interface AdaptiveScatterState {
  classOf: Int32Array;
  classes: AdaptiveRadiusClass[];
  /** Output column / row of each source column / row's home block. */
  colOut: Int32Array;
  rowOut: Int32Array;
  srcHits: Float64Array;
  srcRGB: Float64Array;
  /** Private `[hits, r, g, b]` per output cell. */
  acc: Float64Array;
  srcWidth: number;
  srcHeight: number;
  outWidth: number;
  outHeight: number;
  scaleX: number;
  scaleY: number;
  target: FlameHistogram;
  nextSource: number;
  done: number;
  finished: boolean;
}

/**
 * Run the scatter from `state.nextSource` until `workBudget` units are
 * charged, then (once every source has spread) write the accumulator into
 * the target with its recomputed `maxHits`/`hitMass`.
 */
function runAdaptiveScatter(
  state: AdaptiveScatterState,
  workBudget: number,
): boolean {
  if (state.finished) return true;
  const {
    classOf,
    classes,
    colOut,
    rowOut,
    srcHits,
    srcRGB,
    acc,
    srcWidth,
    srcHeight,
    outWidth,
    outHeight,
    scaleX,
    scaleY,
  } = state;
  const srcCells = srcWidth * srcHeight;
  let { nextSource } = state;
  let ran = 0;
  while (nextSource < srcCells) {
    const s = nextSource++;
    const h = srcHits[s];
    if (h <= 0) continue;
    const sy = (s / srcWidth) | 0;
    const sx = s - sy * srcWidth;
    const klass = classes[classOf[rowOut[sy] * outWidth + colOut[sx]]];
    const { kernelX, kernelY, radiusX, radiusY } = klass;
    const mass = klass.normX[sx] * klass.normY[sy];
    const so = s * 3;
    const hm = h * mass;
    const rm = srcRGB[so] * mass;
    const gm = srcRGB[so + 1] * mass;
    const bm = srcRGB[so + 2] * mass;
    const dx0 = reachLo(sx, radiusX, scaleX);
    const dx1 = reachHi(sx, radiusX, scaleX, outWidth);
    const dy0 = reachLo(sy, radiusY, scaleY);
    const dy1 = reachHi(sy, radiusY, scaleY, outHeight);
    for (let dy = dy0; dy <= dy1; dy++) {
      const wy = kernelY[sy - dy * scaleY + radiusY];
      const rowBase = dy * outWidth;
      for (let dx = dx0; dx <= dx1; dx++) {
        const w = wy * kernelX[sx - dx * scaleX + radiusX];
        const o = (rowBase + dx) << 2;
        acc[o] += w * hm;
        acc[o + 1] += w * rm;
        acc[o + 2] += w * gm;
        acc[o + 3] += w * bm;
      }
    }
    ran += (dx1 - dx0 + 1) * (dy1 - dy0 + 1);
    if (ran >= workBudget) break;
  }
  state.nextSource = nextSource;
  if (nextSource < srcCells) {
    state.done += ran;
    return false;
  }
  // Final write: every bucket overwritten (a reused `out` may be dirty), and
  // maxHits/hitMass recomputed from the written values.
  const { hits: dstHits, sumRGB: dstRGB } = state.target;
  const outCells = outWidth * outHeight;
  let maxHits = 0;
  let hitMass = 0;
  for (let c = 0; c < outCells; c++) {
    const o = c << 2;
    const hv = acc[o];
    dstHits[c] = hv;
    dstRGB[c * 3] = acc[o + 1];
    dstRGB[c * 3 + 1] = acc[o + 2];
    dstRGB[c * 3 + 2] = acc[o + 3];
    if (hv > maxHits) maxHits = hv;
    hitMass += hv;
  }
  ran += outCells * ADAPTIVE_CELL_BASE_WORK;
  state.target.maxHits = maxHits;
  state.target.hitMass = hitMass;
  state.done += ran;
  state.finished = true;
  return true;
}

/**
 * flam3's density estimation, fused with the supersample-to-output
 * downsample: every source cell spreads its hits and color with a kernel
 * whose width is driven by ITS OWN local sample density — sparse, noisy
 * sources spread wide (filling gaps, smoothing wispy structure into
 * something legible); dense, well-sampled sources stay pin-sharp. This is
 * the classic fractal-flame algorithm's signature denoising step, and the
 * reason a converging render visibly sharpens as it accumulates instead of
 * just getting less grainy in place.
 *
 * SCATTER, NOT GATHER — the measured correction. The previous pass gathered:
 * each OUTPUT cell picked a radius from its own density and averaged its
 * neighborhood. An empty cell beside a crisp filament then took the widest
 * radius and pulled the filament's mass into itself, so every structure
 * wore a halo of the widest kernel — flam3 never does that, because a dense
 * filament spreads with its own narrow kernel and nothing reaches into the
 * dark around it. On `flame-differential.harness.ts`'s leg B (flam3 3.1.1,
 * 12 Electric Sheep pairs on flam3's own camera) that halo read as lit
 * coverage 59.5% vs flam3's 41.6% (medians); the scatter reads 42.5%. The
 * kernel was also three times flam3's: the old pass used `radius` as a
 * Gaussian SIGMA cut at 3 sigma, where flam3's width is the CUT, with
 * sigma = width / 3. The full record is in `docs/flame-interop.md`.
 *
 * ALGORITHM:
 * 1. Each output cell's local density is the hit count of its home block —
 *    the `scaleX x scaleY` source cells it pools (flam3 sums an ss x ss
 *    neighborhood too). Every source cell in the block shares that count.
 * 2. flam3's width curve maps the ABSOLUTE count to a width in source
 *    cells: `h = (estimatorRadius * scale + 1) / count ** estimatorCurve`,
 *    clamped to `estimatorMinimumRadius * scale + 1` — rect.c's
 *    `comp_max_radius`/`comp_min_radius`, `+1` included. Absolute, because
 *    Monte-Carlo noise depends on the count itself, not on how much hotter
 *    the image's hottest bucket is.
 * 3. Widths are quantized to {@link RADIUS_QUANTUM} output pixels and cached
 *    as classes ({@link adaptiveClassMap}), so a render builds a few dozen
 *    kernels rather than one per source.
 * 4. Each occupied source spreads with flam3's kernel for its class —
 *    `exp(-4.5 d^2 / h^2)` cut at `ceil(h) - 1` cells, unit mass — applied
 *    as a SEPARABLE square product (flam3 cuts a disc; the corners it drops
 *    carry `exp(-4.5)` ~ 1% weight at most), box-summed over each output
 *    cell's home block so a narrow kernel stays mass-exact under
 *    supersampling.
 * 5. A source near the frame's edge renormalizes over the cells it can
 *    reach, so no mass leaks off-image (flam3 keeps a gutter of real
 *    samples instead; ours has none to keep).
 *
 * flam3 spreads LOG-SCALED densities (de_thread's `k1 * log(1 + c * k2)`);
 * this spreads linear counts into the linear accumulation domain, keeping
 * {@link tonemapFlame} the only tone stage. Measured indistinguishable on
 * leg B (every pair's MAD within 0.63 and lit coverage within 0.4 points).
 *
 * Every output cell is a pure function of the class map and the sources, so
 * the GPU port (`flame-gpu.ts`) computes the same sum as a GATHER — each
 * output cell visits sources within the widest class's reach and weights
 * each by the source's own class — differing only in summation order and
 * f32 arithmetic, which `npm run bench:gpu`'s adaptive leg pins.
 *
 * COST: O(sum over occupied sources of the output cells their kernel
 * reaches) — dense sources reach one or two cells, sparse ones the widest
 * class's footprint. Plus one O(source cells) planning scan and one
 * O(output cells) final write. Same slot in the pipeline as
 * `downsampleFlame` (the linear accumulation domain, before
 * {@link tonemapFlame}); for whichever frame calls it, this replaces it.
 *
 * `oversized`'s dimensions must be an exact positive-integer multiple of
 * `outWidth` / `outHeight`, exactly like `downsampleFlame`. Throws
 * `RangeError` otherwise.
 *
 * `out` reuses an existing `outWidth` x `outHeight` histogram instead of
 * allocating (throws `RangeError` on a size mismatch), with every bucket
 * fully overwritten when the pass finishes — same contract as
 * `downsampleFlame`'s `out`. `maxHits` and {@link FlameHistogram.hitMass}
 * are recomputed from the written output.
 *
 * This is the JOB constructor (see {@link AdaptiveDownsampleJob}); the
 * one-shot {@link adaptiveDownsampleFlame} is this job run in a single step.
 */
export function createAdaptiveDownsampleJob(
  oversized: FlameHistogram,
  outWidth: number,
  outHeight: number,
  params: DensityEstimatorParams,
  out?: FlameHistogram,
): AdaptiveDownsampleJob {
  const {
    width: srcWidth,
    height: srcHeight,
    hits: srcHits,
    sumRGB: srcRGB,
  } = oversized;
  if (
    outWidth <= 0 ||
    outHeight <= 0 ||
    srcWidth % outWidth !== 0 ||
    srcHeight % outHeight !== 0
  ) {
    throw new RangeError(
      `adaptiveDownsampleFlame: source ${srcWidth}x${srcHeight} is not a positive-integer multiple of target ${outWidth}x${outHeight}`,
    );
  }
  if (out && (out.width !== outWidth || out.height !== outHeight)) {
    throw new RangeError(
      `adaptiveDownsampleFlame: out histogram is ${out.width}x${out.height}, but ${outWidth}x${outHeight} was requested`,
    );
  }
  const target = out ?? createFlameHistogram(outWidth, outHeight);
  const scaleX = srcWidth / outWidth;
  const scaleY = srcHeight / outHeight;
  const { classOf, classes } = adaptiveClassMap(
    oversized,
    outWidth,
    outHeight,
    params,
  );
  const colOut = new Int32Array(srcWidth);
  for (let sx = 0; sx < srcWidth; sx++) colOut[sx] = (sx / scaleX) | 0;
  const rowOut = new Int32Array(srcHeight);
  for (let sy = 0; sy < srcHeight; sy++) rowOut[sy] = (sy / scaleY) | 0;

  // PLAN: the total is fixed before the first tap — every occupied source's
  // reach, computed by the same reach functions the scatter uses, plus the
  // final write's per-cell base.
  let total = outWidth * outHeight * ADAPTIVE_CELL_BASE_WORK;
  for (let sy = 0; sy < srcHeight; sy++) {
    const rowBase = sy * srcWidth;
    const classRow = rowOut[sy] * outWidth;
    for (let sx = 0; sx < srcWidth; sx++) {
      if (srcHits[rowBase + sx] <= 0) continue;
      const { radiusX, radiusY } = classes[classOf[classRow + colOut[sx]]];
      total +=
        (reachHi(sx, radiusX, scaleX, outWidth) -
          reachLo(sx, radiusX, scaleX) +
          1) *
        (reachHi(sy, radiusY, scaleY, outHeight) -
          reachLo(sy, radiusY, scaleY) +
          1);
    }
  }

  const state: AdaptiveScatterState = {
    classOf,
    classes,
    colOut,
    rowOut,
    srcHits,
    srcRGB,
    acc: new Float64Array(outWidth * outHeight * 4),
    srcWidth,
    srcHeight,
    outWidth,
    outHeight,
    scaleX,
    scaleY,
    target,
    nextSource: 0,
    done: 0,
    finished: false,
  };

  return {
    get total(): number {
      return total;
    },
    get done(): number {
      return state.done;
    },
    run(workBudget: number): boolean {
      return runAdaptiveScatter(state, workBudget);
    },
    result(): FlameHistogram {
      if (!state.finished) {
        throw new Error(
          "createAdaptiveDownsampleJob: result requested before the pass finished",
        );
      }
      // Same non-answer as downsampleFlame's — see its doc — this is a
      // display-only derivative, never fed back into accumulateFlame.
      return target;
    },
  };
}

/**
 * One-shot {@link createAdaptiveDownsampleJob}: run the whole adaptive pass
 * in a single step and return the completed histogram. Every caller that
 * doesn't need progress (tests, harnesses, offline renders) uses this, and
 * the worker's banded pass runs the identical sources in the identical
 * order through the same job, so a banded result is byte-identical to this
 * one.
 */
export function adaptiveDownsampleFlame(
  oversized: FlameHistogram,
  outWidth: number,
  outHeight: number,
  params: DensityEstimatorParams,
  out?: FlameHistogram,
): FlameHistogram {
  const job = createAdaptiveDownsampleJob(
    oversized,
    outWidth,
    outHeight,
    params,
    out,
  );
  job.run(Infinity);
  return job.result();
}
