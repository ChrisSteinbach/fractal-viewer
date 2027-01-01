/** Authored Flame settings and their defaults in both dimensions. */
import type { FlamePaletteId, PaletteSelection } from "../look/palette";

/**
 * Render-current-view settings for the flame renderer (`src/flame/flame.ts`).
 * Persists as a render setting like `colorMode` / `renderStyle`, independent
 * of the active renderer.
 */
export interface FlameParams {
  /** Brightness multiplier over the log-density tone-map; 1 = neutral. */
  exposure: number;
  /** Total chaos-game iterations to accumulate before a render is "done". */
  iterations: number;
  /**
   * Gamma-reshapes the log-density curve (see `flame-tonemap.ts`'s `TonemapParams`);
   * 1 = neutral (the original curve, unchanged). Applied live over the
   * current accumulation — never needs a re-accumulate.
   */
  gamma: number;
  /**
   * Blends density-scaled color (1) against a flat gamma-only color that
   * ignores density (0) — see `TonemapParams`. Applied live, like `gamma`.
   */
  vibrancy: number;
  /**
   * flam3's `highlight_power` (see `flame-tonemap.ts`'s
   * `TonemapParams.highlightPower`): ABSENT is the classic per-channel clip;
   * a value `>= 0` brings a clipping bucket back along its hue instead.
   * Written only by the `.flame` importer (no panel control yet), always
   * through `resolveHighlightPower`, so a stored value is finite and `>= 0`.
   */
  highlightPower?: number;
  /**
   * Linear supersample factor: accumulates into a `supersample`x-larger
   * histogram (in each axis), then downfilters it to display resolution
   * every frame for antialiasing (see `flame-downsample.ts`'s `downsampleFlame`).
   * Changing it mid-render restarts accumulation — the histogram's
   * dimensions change, so there is nothing to keep.
   */
  supersample: number;
  /**
   * Widest per-cell blur radius (output pixels), used for near-zero-density
   * cells — see `flame-adaptive.ts`'s `DensityEstimatorParams.estimatorRadius`. Only
   * ever applied to the finished/paused frame (the adaptive pass is too
   * costly to run on every progressive preview); a change while a render is
   * still accumulating takes effect once it finishes, and re-runs just that
   * pass (not a re-accumulate) if it already had.
   */
  estimatorRadius: number;
  /** Narrowest per-cell blur radius, used for fully-sampled cells; 0 leaves
   * them pin-sharp. Live-reactive like `estimatorRadius`. */
  estimatorMinimumRadius: number;
  /** Shapes how quickly the radius narrows as density rises — see
   * `flame-adaptive.ts`'s `DensityEstimatorParams.estimatorCurve`. Live-reactive like
   * `estimatorRadius`. */
  estimatorCurve: number;
  /**
   * Structural-coloring palette (see `palette.ts`). A cosine-gradient
   * id paints continuous color along the orbit; `"legacy"` keeps the original
   * per-transform-hue coloring; `"custom"` selects the user-authored
   * gradient in the scene's custom palette. Defaults to a gradient
   * (`DEFAULT_FLAME_PALETTE`) — an absent or unrecognized decoded value
   * falls back to the same default (see `persist.ts`). Changing it restarts
   * accumulation — the accumulated color sums bake in the palette, so there
   * is nothing to keep (see `main.ts`).
   */
  paletteId: PaletteSelection;
}

/** Neutral brightness multiplier for a freshly started flame render. */
export const DEFAULT_FLAME_EXPOSURE = 1;

/**
 * Default iteration budget for a full flame render: enough for a
 * reasonably converged image within a few seconds on typical hardware
 * (chunked across animation frames — see `main.ts`), without the tab
 * stalling on an unbounded accumulation.
 */
export const DEFAULT_FLAME_ITERATIONS = 20_000_000;

export const MIN_FLAME_EXPOSURE = 0.2;

export const MAX_FLAME_EXPOSURE = 4;

export const MIN_FLAME_ITERATIONS = 1_000_000;

/**
 * GPU accumulation measures ~10G iterations/sec on discrete GPUs (the
 * accumulation spike's addendum), so billion-iteration budgets stay
 * interactive. 2B stays under 2^31, so the value is int32-safe everywhere
 * (worker messages, GPU dispatch counts, etc.) without needing a separate
 * "GPU mode" ceiling.
 */
export const MAX_FLAME_ITERATIONS = 2_000_000_000;

/**
 * A moderately "punchy" default — MIN_FLAME_GAMMA (1) is the neutral point
 * that leaves the original log-density curve unreshaped; 2.4 pushes
 * faint/sparse detail brighter, the classic flame look (see TonemapParams.gamma).
 */
export const DEFAULT_FLAME_GAMMA = 2.4;

export const MIN_FLAME_GAMMA = 1;

export const MAX_FLAME_GAMMA = 6;

/** Fully density-scaled color — today's look, before vibrancy existed. */
export const DEFAULT_FLAME_VIBRANCY = 1;

export const MIN_FLAME_VIBRANCY = 0;

export const MAX_FLAME_VIBRANCY = 1;

/**
 * The Highlight power slider's span (`FlameParams.highlightPower`). 1 is
 * what switching the hue-keeping highlight on starts at: the value Electric
 * Sheep genomes commonly carry. 0 keeps a clipping bucket fully saturated;
 * by 4 nearly every clipping bucket reads white, so the slider stops there.
 * An imported value past 4 is kept exactly (flam3 has no cap) — only a
 * slider edit clamps.
 */
export const DEFAULT_FLAME_HIGHLIGHT_POWER = 1;

export const MIN_FLAME_HIGHLIGHT_POWER = 0;

export const MAX_FLAME_HIGHLIGHT_POWER = 4;

/** A modest 2x2 antialiasing oversample — MIN_FLAME_SUPERSAMPLE (1) is what
 * "no supersampling, accumulate straight at display resolution" means. */
export const DEFAULT_FLAME_SUPERSAMPLE = 2;

export const MIN_FLAME_SUPERSAMPLE = 1;

/**
 * Memory is O(supersample^2): a Float64 hits + Float64x3 sumRGB bucket is 32
 * bytes, so 3x at a 1920x1080 accumulation target is already ~597 MB — and
 * that target can be considerably larger than the CSS window size, since
 * `flameRenderSize()` returns the devicePixelRatio-scaled drawing buffer
 * (scene.ts caps the ratio at 2x, so a "1080p" *window* can already mean a
 * ~2160p buffer *before* supersample multiplies it again). This cap alone
 * does not prevent an OOM on a hi-DPI display; the flame worker's
 * device-aware byte-budget guard does that (see `flame-accum-budget.ts`'s
 * `flameAccumBudgetBuckets` + `clampSupersampleToBudget`).
 */
export const MAX_FLAME_SUPERSAMPLE = 3;

/**
 * Defaults for the adaptive density-estimation blur (see
 * `flame-adaptive.ts`'s `DensityEstimatorParams`). estimatorCurve's range and default
 * follow that type's doc ("flam3-ish values sit around 0.3-0.6"); the MIN is
 * a small positive floor, not 0 — `count ** 0` is 1 regardless of count,
 * which would pin every cell at the widest radius and make the whole
 * "adaptive" part of the pass inert.
 */
export const DEFAULT_ESTIMATOR_RADIUS = 6;

export const MIN_ESTIMATOR_RADIUS = 1;

export const MAX_ESTIMATOR_RADIUS = 15;

/** 0 = pin-sharp where well-sampled, flam3's usual choice and this app's default. */
export const DEFAULT_ESTIMATOR_MINIMUM_RADIUS = 0;

export const MIN_ESTIMATOR_MINIMUM_RADIUS = 0;

export const MAX_ESTIMATOR_MINIMUM_RADIUS = 15;

export const DEFAULT_ESTIMATOR_CURVE = 0.4;

export const MIN_ESTIMATOR_CURVE = 0.1;

export const MAX_ESTIMATOR_CURVE = 3;

/**
 * Default flame palette: the classic full-spectrum cosine gradient,
 * so the first flame a user ever renders shows the iridescent structural
 * coloring the feature exists for rather than the flat per-transform hues of
 * `"legacy"`. Both the fresh-session default AND `persist.ts`'s decode
 * fallback for an absent or unrecognized `paletteId`.
 */
export const DEFAULT_FLAME_PALETTE: FlamePaletteId = "spectrum";
