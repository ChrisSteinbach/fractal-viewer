/**
 * GPU Flame readbacks back into a {@link FlameHistogram}, both dimensions: the
 * resident emulated-u64 buckets, and the interleaved f32 display buckets the
 * fixed downsample and the adaptive gather both write. The dimension-named
 * pairs are the backend's seams; the arithmetic is the same because both
 * kernels share one bucket layout and both fixed-point scales
 * (`chaos-gpu-wire.ts`).
 */
import { createFlameHistogram } from "./flame-histogram";
import type { FlameHistogram } from "./flame-histogram";
import {
  COLOR_FIXED_POINT_SCALE,
  HIST_U32_PER_BUCKET,
  WEIGHT_FIXED_POINT_SCALE,
} from "../chaos/chaos-gpu-wire";

/**
 * Combine an emulated-u64 (lo, hi) word pair into a JS number — the inverse
 * of the kernel's `addU64`. Values through 2^53 are exact; a deliberately
 * adversarial maximum-export tiled render can exceed that while remaining
 * finite with negligible Float64 relative error at that scale.
 */
function combineU64(lo: number, hi: number): number {
  return lo + hi * 2 ** 32;
}

/**
 * Convert a GPU readback of the `hist` storage buffer into a
 * {@link FlameHistogram} — the inverse of the kernel's fixed-point/
 * emulated-u64 accumulation (see the byte-layout doc comment's `hist` entry
 * and the kernel's `addU64`). `words` must be exactly `width * height *
 * HIST_U32_PER_BUCKET` long; throws `RangeError` (naming both the actual and
 * expected length) otherwise.
 *
 * Per bucket: `hits` divides by {@link WEIGHT_FIXED_POINT_SCALE}, and each
 * `sumRGB` channel divides by that scale times
 * {@link COLOR_FIXED_POINT_SCALE}. This is the exact inverse of the kernel's
 * weighted deposit; a normal one-splat hit carries exactly 256 and therefore
 * converts to the same integer hit/color values as before the echo existed.
 * `maxHits` and {@link FlameHistogram.hitMass} are both recomputed as the
 * max/sum over every converted bucket in this one pass, exactly like a fresh
 * CPU histogram's own bookkeeping — the mass especially, since
 * `tonemapFlame`'s normalizer is the MEAN deposited density and must be the
 * exact sum of the converted `hits` array.
 *
 * Pass `out` to convert into an existing histogram instead of allocating —
 * the same contract as `downsampleFlame`'s `out`: dimensions must match (or
 * `RangeError`), and every bucket is unconditionally overwritten, so a dirty
 * reuse reads identically to a fresh allocation. Omit it to allocate a fresh
 * one via `createFlameHistogram`.
 *
 * Like `viewFlameHistogram`'s wrapped histograms, the result's `orbit` /
 * `orbitColor` are meaningless filler — a GPU accumulation has no single CPU
 * orbit to resume (many independent chains, not one orbit; see the module
 * doc), so nothing should ever read them. They are left at whatever
 * `createFlameHistogram` defaults to, or a reused `out`'s stale value.
 */
export function convertGpuHistogram(
  words: Uint32Array,
  width: number,
  height: number,
  out?: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * HIST_U32_PER_BUCKET;
  if (words.length !== expectedLength) {
    throw new RangeError(
      `convertGpuHistogram: expected ${expectedLength} words for ${width}x${height} at ${HIST_U32_PER_BUCKET} words/bucket, got ${words.length}`,
    );
  }
  if (out && (out.width !== width || out.height !== height)) {
    throw new RangeError(
      `convertGpuHistogram: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const hist = out ?? createFlameHistogram(width, height);
  const { hits, sumRGB } = hist;
  const colorScale = COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * HIST_U32_PER_BUCKET;
    const hitCount =
      combineU64(words[w], words[w + 1]) / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitCount;
    if (hitCount > maxHits) maxHits = hitCount;
    hitMass += hitCount;
    const o = i * 3;
    sumRGB[o] = combineU64(words[w + 2], words[w + 3]) / colorScale;
    sumRGB[o + 1] = combineU64(words[w + 4], words[w + 5]) / colorScale;
    sumRGB[o + 2] = combineU64(words[w + 6], words[w + 7]) / colorScale;
  }
  hist.maxHits = maxHits;
  hist.hitMass = hitMass;
  return hist;
}

/**
 * Convert a {@link FLAME_GPU_DOWNSAMPLE_WGSL} `displayHist` readback —
 * interleaved f32 `[hits, r, g, b]` per bucket, ALREADY normalized (unlike
 * {@link convertGpuHistogram}'s emulated-u64 accumulation buckets) — into an
 * existing {@link FlameHistogram}. `out` is mandatory (not optional): unlike
 * `convertGpuHistogram`, every caller already owns a specific display-slot
 * histogram to reuse (the GPU downsample's whole point is never allocating
 * a fresh one per redisplay tick) — see `flame-accum-backend.ts`'s
 * `FlameAccumBackend.snapshotDisplay` doc. Every bucket is unconditionally
 * overwritten (the same dirty-reuse contract as `convertGpuHistogram`'s
 * `out`), and `maxHits`/`hitMass` are recomputed as the max/sum over every
 * converted bucket in this pass — the mass being the tone-map's normalizer,
 * summed from the output exactly like `downsampleFlame`'s.
 *
 * Throws `RangeError` (naming both the actual and expected length/dims) on a
 * `data` length mismatch or an `out` dimension mismatch — same shape as
 * `convertGpuHistogram`'s own checks.
 */
export function convertGpuDisplayHistogram(
  data: Float32Array,
  width: number,
  height: number,
  out: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * 4;
  if (data.length !== expectedLength) {
    throw new RangeError(
      `convertGpuDisplayHistogram: expected ${expectedLength} floats for ${width}x${height} at 4 floats/bucket, got ${data.length}`,
    );
  }
  if (out.width !== width || out.height !== height) {
    throw new RangeError(
      `convertGpuDisplayHistogram: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const { hits, sumRGB } = out;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * 4;
    const hitVal = data[w] / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitVal;
    if (hitVal > maxHits) maxHits = hitVal;
    hitMass += hitVal;
    const o = i * 3;
    sumRGB[o] = data[w + 1] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 1] = data[w + 2] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 2] = data[w + 3] / WEIGHT_FIXED_POINT_SCALE;
  }
  out.maxHits = maxHits;
  out.hitMass = hitMass;
  return out;
}

export function convertGpuHistogram4(
  words: Uint32Array,
  width: number,
  height: number,
  out?: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * HIST_U32_PER_BUCKET;
  if (words.length !== expectedLength) {
    throw new RangeError(
      `convertGpuHistogram4: expected ${expectedLength} words for ${width}x${height} at ${HIST_U32_PER_BUCKET} words/bucket, got ${words.length}`,
    );
  }
  if (out && (out.width !== width || out.height !== height)) {
    throw new RangeError(
      `convertGpuHistogram4: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const hist = out ?? createFlameHistogram(width, height);
  const { hits, sumRGB } = hist;
  const colorScale = COLOR_FIXED_POINT_SCALE * WEIGHT_FIXED_POINT_SCALE;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * HIST_U32_PER_BUCKET;
    const hitCount =
      combineU64(words[w], words[w + 1]) / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitCount;
    if (hitCount > maxHits) maxHits = hitCount;
    hitMass += hitCount;
    const o = i * 3;
    sumRGB[o] = combineU64(words[w + 2], words[w + 3]) / colorScale;
    sumRGB[o + 1] = combineU64(words[w + 4], words[w + 5]) / colorScale;
    sumRGB[o + 2] = combineU64(words[w + 6], words[w + 7]) / colorScale;
  }
  hist.maxHits = maxHits;
  hist.hitMass = hitMass;
  return hist;
}

/**
 * Convert a `FLAME_GPU_DOWNSAMPLE_WGSL` `displayHist` readback taken over a
 * 4D-kernel histogram into an existing {@link FlameHistogram} — the 4D
 * counterpart of flame-gpu-histogram.ts's `convertGpuDisplayHistogram`, with the same
 * mandatory-`out`/overwrite/`RangeError` contract. The shared downsample
 * kernel is a LINEAR filter over the resident buckets, so the 4D buckets'
 * extra {@link WEIGHT_FIXED_POINT_SCALE} factor rides through it untouched
 * (the kernel's own 1/256 color scale removes only the
 * `COLOR_FIXED_POINT_SCALE` half); this conversion divides that remaining
 * factor out of all four channels — which is the whole reason the downsample
 * WGSL needs no 4D variant (see `chaos-gpu-4d.ts`'s module doc).
 */
export function convertGpuDisplayHistogram4(
  data: Float32Array,
  width: number,
  height: number,
  out: FlameHistogram,
): FlameHistogram {
  const bucketCount = width * height;
  const expectedLength = bucketCount * 4;
  if (data.length !== expectedLength) {
    throw new RangeError(
      `convertGpuDisplayHistogram4: expected ${expectedLength} floats for ${width}x${height} at 4 floats/bucket, got ${data.length}`,
    );
  }
  if (out.width !== width || out.height !== height) {
    throw new RangeError(
      `convertGpuDisplayHistogram4: out histogram is ${out.width}x${out.height}, but ${width}x${height} was requested`,
    );
  }
  const { hits, sumRGB } = out;
  let maxHits = 0;
  let hitMass = 0;
  for (let i = 0; i < bucketCount; i++) {
    const w = i * 4;
    const hitVal = data[w] / WEIGHT_FIXED_POINT_SCALE;
    hits[i] = hitVal;
    if (hitVal > maxHits) maxHits = hitVal;
    hitMass += hitVal;
    const o = i * 3;
    sumRGB[o] = data[w + 1] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 1] = data[w + 2] / WEIGHT_FIXED_POINT_SCALE;
    sumRGB[o + 2] = data[w + 3] / WEIGHT_FIXED_POINT_SCALE;
  }
  out.maxHits = maxHits;
  out.hitMass = hitMass;
  return out;
}
