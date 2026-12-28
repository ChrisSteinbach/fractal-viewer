/**
 * The tone-map: a flame histogram to a displayable image, for 3D and 4D
 * alike. It is CPU-only and has no WGSL mirror.
 *
 * **The tone-map anchor is the MEAN deposited density, not the hottest
 * bucket.** {@link tonemapFlame}'s density curve reads `log1p(h / mean) /
 * log1p(FLAME_DENSITY_SATURATION)`, where `mean` is {@link FlameHistogram.hitMass}
 * (the exact running sum of deposited hit weights) divided by the bucket
 * count. Anchoring on the hottest bucket instead made whole-image brightness a
 * function of that single bucket: one contractive map's tiny image region
 * drove max/mean to 21356 and crushed the frame, and a converging render never
 * settled in appearance (max/mean drifted 20.5 -> 13.6 -> 10.0 across a 16x
 * budget ladder on one system — more iterations dimmed the image even though
 * the object was the same). The ratio form is invariant under more
 * iterations, under supersample pooling (the downsamplers write weighted
 * MEANS — hits and mass stay proportional), and under tiling/echo deposit
 * weights (they raise hits and mass in lockstep), so a render's exposure no
 * longer moves while it converges. See {@link FLAME_DENSITY_SATURATION} for
 * the constant and its calibration.
 */
import type { FlameHistogram } from "./flame-histogram";

/**
 * Recommended `gammaThreshold` (see {@link TonemapParams}) when the app
 * doesn't expose it as its own control — flam3 uses a value in this
 * neighborhood as an internal noise-suppression constant rather than
 * something users routinely tune.
 */
export const DEFAULT_GAMMA_THRESHOLD = 0.01;

/**
 * The mean-density-multiple at which {@link tonemapFlame}'s log-density curve
 * reaches 1 — the explicit ceiling that replaces the hottest bucket as the
 * curve's anchor. The density is `log1p(h / mean) / log1p(32)`, so a bucket
 * at 32x the mean deposited density lands at density 1 (full brightness) and
 * denser buckets keep rising past it only to clamp in the 8-bit output —
 * the hot core saturates to white instead of dragging every other bucket
 * darker. The curve's SHAPE is flam3's own: `rect.c` computes
 * `k1 * log(1 + c[3] * k2)` with `k2 ∝ 1/(area * sample_density)` — the log
 * argument is hits RELATIVE to mean sample density, never the hottest
 * bucket. This form is that curve with an explicit ceiling constant instead
 * of a per-render normalizer.
 *
 * 32 is calibrated against the shipped systems: the median max/mean ratio
 * over seven preset-class systems at a fixed 1M-iteration budget is ~31.5
 * (default 17.4, mengerSponge 13.6, chiralLace 31.5, spiral 65.5,
 * dodecahedronFlake 10.2, barnsleyFern 130.5, sierpinskiTetrahedron 583), so
 * a typical default render keeps its ballpark exposure — the old curve put
 * the mean bucket at `log1p(1)/log1p(max/mean)`, which for the median system
 * (max/mean ≈ 31.5) is 0.201, and the new curve puts it at
 * `log1p(1)/log1p(32)` = 0.200 — while the VARIANCE across systems and
 * budgets dies (the old anchor made whole-image brightness swing with the
 * single hottest bucket: max/mean 21356 for one contractive-map system vs
 * 17.4 for the default, and 20.5 -> 10.0 drift across a 16x budget ladder on
 * one system).
 */
export const FLAME_DENSITY_SATURATION = 32;

/**
 * Tone-mapping controls: `exposure` alone was enough to make a converging
 * render usable; `gamma`, `gammaThreshold`, and `vibrancy` add the rest of
 * the classic flame "punchy, painterly" look on top.
 */
export interface TonemapParams {
  /**
   * Brightness multiplier applied to the final color; 1 is neutral. Above 1
   * pushes more of the image toward full brightness (and lets the hottest
   * buckets clip to white); below 1 darkens the whole image.
   */
  exposure: number;
  /**
   * Reshapes the log-density curve by `density ** (1/gamma)`; 1 leaves the
   * log-density curve exactly as the original log-density tonemap shipped
   * it (no reshaping — the collapse point every gamma-related test is pinned
   * to). Above 1 pushes faint, sparsely-visited detail brighter relative to
   * the hot buckets — the "punchy" flame look; below 1 does the reverse.
   */
  gamma: number;
  /**
   * Below this density, the gamma curve is replaced by a straight
   * line through the origin whose value matches `density ** (1/gamma)`
   * exactly at the threshold (continuous — no jump), though not its slope
   * there (a faint kink, not a discontinuity). `density ** (1/gamma)` has
   * infinite slope at density = 0 whenever gamma > 1, so without even that
   * much, a single stray hit in an otherwise-empty bucket — exactly what
   * fills a not-yet-converged progressive render — gets blown out into a
   * bright speckle. Has no effect when `gamma` is 1 (see
   * {@link DEFAULT_GAMMA_THRESHOLD}).
   */
  gammaThreshold: number;
  /**
   * How much of the final color comes from the density-scaled accumulated
   * hue (1) vs. a flat `gamma`-only curve on the raw averaged color that
   * ignores density entirely (0); fractional values blend the two. 1 is the
   * collapse point — today's color exactly, scaled purely by density.
   */
  vibrancy: number;
  /**
   * flam3's `highlight_power`: how a bucket whose density-scaled color
   * would clip is brought back into range. ABSENT (or negative, flam3's own
   * "off" value and its parser default) is the classic per-channel clip — a
   * saturating bucket's channels each clamp at 1 independently, which
   * shifts its hue toward the brightest channels. `>= 0` is flam3's
   * hue-preserving path (`flam3_calc_newrgb` in palettes.c): the vivid
   * color is rescaled so its largest channel is exactly 1, then its HSV
   * saturation is multiplied by `(1 / overshoot) ** highlightPower`, where
   * `overshoot` is the largest channel's unclipped value — 0 keeps the hue
   * fully saturated, larger values whiten hot buckets faster. Normalize an
   * untrusted value through {@link resolveHighlightPower}.
   */
  highlightPower?: number;
}

/**
 * The ONE reading of a flam3 `highlight_power` value for the document:
 * `undefined` (absent, the classic per-channel clip) for anything that is
 * not a finite number `>= 0` — flam3 treats every negative value as "off"
 * and defaults an absent attribute to -1, so negative and absent are the
 * same render and the document keeps only the absent form (ABSENT MEANS
 * CLASSIC). No upper clamp: any finite power is well defined (a huge one
 * simply whitens every clipping bucket).
 */
export function resolveHighlightPower(
  value: number | undefined,
): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

/**
 * Render a {@link FlameHistogram} to an RGBA image (row-major, top row
 * first, matching `ImageData`/canvas conventions): brightness is the
 * log-density of hits RELATIVE TO THE MEAN deposited density
 * (`log1p(h / mean) / log1p(FLAME_DENSITY_SATURATION)`, where
 * `mean = hitMass / (width * height)`), so a bucket with a single hit stays
 * faintly visible instead of vanishing while a bucket at 32x the mean
 * density anchors the top of the curve — the classic flame tone-map that
 * keeps both a blazing core and wispy, sparsely-visited tendrils legible in
 * one image, WITHOUT the old hottest-bucket anchor that let one contractive
 * map's hot spot (max/mean 21356) crush the whole frame and made a
 * converging render's brightness drift with the iteration budget. Because
 * `mean` is a property of the histogram itself (see
 * {@link FlameHistogram.hitMass}), the curve is invariant under more
 * iterations, supersample pooling, and deposit weighting — the image
 * converges in appearance, not just in detail. `gamma` reshapes that curve
 * and `vibrancy` blends the density-scaled color against a flat gamma-only
 * one (see {@link TonemapParams}). Buckets with no hits are fully
 * transparent black, so the image composites cleanly over any backdrop.
 *
 * At `gamma: 1, vibrancy: 1` every term those controls introduce provably
 * reduces to a no-op (`x ** 1 === x`, `0 * anything-finite === 0`,
 * `1 * x === x`), collapsing the formula to the plain log-density tone-map —
 * pinned byte-for-byte against an independent oracle in flame.test.ts
 * ("collapses to the neutral tonemap") with no gamma/vibrancy-aware special
 * case.
 *
 * Pure, and does one pass over `width * height` (independent of how many
 * iterations are behind the histogram) — safe to call every frame while a
 * render converges.
 */
export function tonemapFlame(
  histogram: FlameHistogram,
  params: TonemapParams,
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, hits, sumRGB, hitMass } = histogram;
  const out = new Uint8ClampedArray(width * height * 4);
  // Mass is the normalizer's own input and is > 0 iff some bucket is > 0 —
  // the exact semantics the old `maxHits <= 0` empty guard had, read off the
  // quantity the formula below actually divides by.
  if (hitMass <= 0) return out; // Nothing accumulated yet — fully transparent.

  const { exposure, gamma, gammaThreshold, vibrancy } = params;
  const highlightPower = resolveHighlightPower(params.highlightPower);
  const invGamma = 1 / gamma;
  const flatness = 1 - vibrancy;
  // Slope of the line from the origin through (gammaThreshold, gammaThreshold
  // ** invGamma) — a chord, not the power curve's own tangent slope at that
  // point, which is what leaves a faint kink there (see the doc comment
  // above). Self-division makes this exactly 1 at gamma = 1 regardless of
  // gammaThreshold, which is what keeps the linear branch below agreeing
  // with the power branch at the collapse point.
  const thresholdSlope =
    gammaThreshold > 0 ? gammaThreshold ** invGamma / gammaThreshold : 1;
  // The MEAN DEPOSITED DENSITY over every bucket (empty ones included), and
  // the curve's anchor: density is a function of h/mean ONLY, so the image's
  // brightness no longer depends on the single hottest bucket. log1p of the
  // RATIO, not of h: finite (and 0) at h = 0 or mean, so a bucket at exactly
  // the mean density lands near the bottom of the curve instead of at
  // -Infinity or needing a discontinuous special case.
  const mean = hitMass / (width * height);
  const logSaturation = Math.log1p(FLAME_DENSITY_SATURATION);

  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (h <= 0) continue;
    const density = Math.log1p(h / mean) / logSaturation;
    // Gamma-reshape the log-density curve; linear below gammaThreshold so a
    // lone hit's infinite-slope singularity at density = 0 never blows out
    // into a bright speckle (see TonemapParams.gammaThreshold). density is
    // always >= 0, so when gammaThreshold <= 0 this always takes the power
    // branch — the linear branch is only ever reached for a positive
    // threshold, exactly as intended.
    const alpha =
      density >= gammaThreshold
        ? density ** invGamma
        : density * thresholdSlope;
    // glow bundles exposure into the density term (`density * exposure`) —
    // precomputing it this way, rather than multiplying exposure in
    // afterward, is what makes the vivid branch below reduce to the exact
    // neutral closed form at gamma = 1 (see the doc comment above), not just
    // a numerically close one.
    const glow = alpha * exposure;
    const invHits = 1 / h;
    const o = i * 3;
    const oi = i * 4;

    // avg is always >= 0 in practice (palette colors are sRGB in [0, 1] — see
    // hslToRgb — so sumRGB only ever accumulates non-negative values); the
    // clamp is a defensive guard so a negative/garbage channel can never
    // reach `** invGamma` and produce a silently-clamped-to-black NaN instead
    // of a loud failure.
    const r = Math.max(0, sumRGB[o] * invHits);
    const g = Math.max(0, sumRGB[o + 1] * invHits);
    const b = Math.max(0, sumRGB[o + 2] * invHits);

    // vivid: the density-scaled accumulated color (today's look). flat: a
    // gamma-only curve on the raw averaged color, ignoring density — the
    // desaturated-toward-white-in-dense-areas alternative vibrancy blends
    // against. At vibrancy = 1, `flatness` is exactly 0 and `flat`'s own
    // value (always finite) is multiplied away without affecting the result.
    // Uint8ClampedArray rounds and clamps to [0, 255] on assignment, so an
    // over-exposed (>1) or negative channel never needs a manual clamp.
    let vr = vibrancy * (r * glow);
    let vg = vibrancy * (g * glow);
    let vb = vibrancy * (b * glow);
    // flam3's hue-preserving highlight (see TonemapParams.highlightPower):
    // only the VIVID term, before the flat term is added — flam3_calc_newrgb
    // runs on `ls * c` and rect.c adds the `(1 - vibrancy)` term after it.
    // The rescaled color has max channel 1, i.e. HSV value 1, where every
    // channel is `1 - S * w(hue)`; scaling S by `k` is therefore the closed
    // form `1 - k * (1 - c)` per channel — no HSV round trip needed.
    if (highlightPower !== undefined) {
      const peak = Math.max(vr, vg, vb);
      if (peak > 1) {
        const k = (1 / peak) ** highlightPower;
        const maxAvg = Math.max(r, g, b);
        vr = 1 - k * (1 - r / maxAvg);
        vg = 1 - k * (1 - g / maxAvg);
        vb = 1 - k * (1 - b / maxAvg);
      }
    }
    out[oi] = (vr + flatness * r ** invGamma * exposure) * 255;
    out[oi + 1] = (vg + flatness * g ** invGamma * exposure) * 255;
    out[oi + 2] = (vb + flatness * b ** invGamma * exposure) * 255;
    out[oi + 3] = 255;
  }
  return out;
}
