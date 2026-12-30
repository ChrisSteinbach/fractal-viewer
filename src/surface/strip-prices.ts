/**
 * WHAT A PIXEL MAY COST BEFORE ANY STRIP OF THE PICTURE IS MEASURED: all that a
 * strip queue has to go by when it opens. Too low, and one strip outruns the
 * driver's watchdog and takes the page's graphics with it. Too high, and the
 * picture comes in slices of a pixel, each with the fixed cost of a wait
 * (docs/surface-strip-pipeline.md, "Cost priors and the evidence chain").
 */
import type { StripCostEvidence } from "./strip-evidence";
import {
  STRIP_AFFINE_WORST_MS_PER_PX,
  STRIP_FOLD_PRIOR_MS_PER_PX,
  STRIP_FOLD_WORST_MS_PER_PX,
} from "./strip-planner";
import { SURFACE_FULL_MARCH_STEPS } from "./surface-material-limits";

/** What is known of a picture before it is traced. */
export interface StripWork {
  /** Fold maps or a fold lens: microseconds for most pixels, seconds for a few. */
  foldClass: boolean;
  fourD: boolean;
  /** How often a lit pixel is asked about how many lights, or nothing for a
   * picture in the ordinary light. */
  lighting?: { lights: number; surfaceSamples: number; shadowSteps: number };
  /** What the freshest preview of this system took for a pixel (ms). */
  measuredMsPerPx: number | null;
}

/** Prices in ms for one pixel. */
export interface StripPrices {
  /** What it probably costs, which sizes the first strip. A measurement if there
   * is one, else a pessimistic figure, so that the very first submission of a
   * heavy system is bounded too. Null for a system so cheap that its first strip
   * may be a few whole rows. */
  priorMsPerPx: number | null;
  /** What it may cost at worst. This bounds ONE submission: a strip that lands in
   * the dearest part of the picture must still fit the watchdog, and pessimism
   * only makes strips shorter. */
  worstMsPerPx: number;
  /** The same for the work that waits on the card, from the TYPICAL price of the
   * class. At the worst price a new fold session's first preview trickled through a
   * queue of 80 px and took about ten times as long as its work. What this lets
   * through before the first dear strip is measured is about one
   * `SURFACE_STRIP_QUEUE_WORST_MS`, seconds at the most. */
  queueWorstMsPerPx: number;
  /** A lit picture's strips are bounded by their pixels as well, whatever has been
   * measured. */
  maxStripPixels: number | undefined;
}

export function stripPrices(
  { foldClass, fourD, lighting, measuredMsPerPx }: StripWork,
  evidence: StripCostEvidence,
): StripPrices {
  const factor = lighting
    ? Math.max(
        1,
        (lighting.lights * lighting.surfaceSamples * lighting.shadowSteps) /
          SURFACE_FULL_MARCH_STEPS,
      )
    : 1;
  const typical =
    factor *
    (foldClass ? STRIP_FOLD_PRIOR_MS_PER_PX : STRIP_AFFINE_WORST_MS_PER_PX);
  const worst =
    factor *
    (foldClass ? STRIP_FOLD_WORST_MS_PER_PX : STRIP_AFFINE_WORST_MS_PER_PX);
  return {
    priorMsPerPx: measuredMsPerPx ?? (foldClass || lighting ? typical : null),
    worstMsPerPx: evidence.price(worst),
    queueWorstMsPerPx: evidence.price(typical),
    maxStripPixels: lighting ? (foldClass || fourD ? 64 : 512) : undefined,
  };
}
