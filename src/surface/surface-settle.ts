/**
 * The finished picture of a view at rest, on whichever engine draws it:
 * whether it is due, whether it is on screen, and what its rays say.
 */
import type { SurfaceRayCensus } from "./surface-ray-census";

/**
 * A session whose first finished picture hits less than this share of its
 * rays says so. NOT zero, which would never happen: a hit is accepted at the
 * size of a pixel, far coarser than any epsilon of the estimator, so a few
 * rays catch even a system so large that every orbit leaves on its first pass.
 *
 * MEASURED at the entry pose, 1024x640 = 655360 rays. The nine Escape-time
 * presets of the menu hit 32752-67313 rays (5.0-10.3%), the thinnest of them
 * `mandelboxRings`, a dust of filaments with no volume that can be measured. A
 * Mandelbox scaled by 8 beforehand, whose set is degenerate, hits 126
 * (0.019%). This sits in the ~260x between them, 50x below the thinnest real
 * object and 5x above the degenerate one: fewer than 655 pixels, which is dust
 * on a backdrop and no picture.
 */
export const SURFACE_BLANK_HIT_FRACTION = 0.001;

export class SurfaceSettle {
  /** It is on screen, and shows the view as it is now. */
  done = false;
  /** The view rests, and the picture is due once the preview in flight has
   * landed. */
  due = false;
  /** How its rays ended, on WebGPU. The scene counts them on WebGL. */
  census: SurfaceRayCensus | null = null;
  /** How often a placed light could not be told from its shadow. */
  lightingVisibility: { exhausted: number; invalid: number } | null = null;

  /** `onEmpty` is told of a first picture that drew next to nothing. */
  constructor(private readonly onEmpty: () => void) {}

  /** The view or the scene changed, so what is on screen is of before. */
  clear(): void {
    this.done = false;
    this.due = false;
    this.forgetRays();
  }

  /** What was counted belongs to a picture that is no longer the one. */
  forgetRays(): void {
    this.census = null;
    this.lightingVisibility = null;
  }

  /**
   * It landed. `drawn` is the share of its rays that hit anything, or null
   * where the picture cannot tell. Next to nothing, with the whole object in
   * view, IS an empty set by the renderer's own count, so what is said of it
   * cannot disagree with the screen.
   * Asking the set for its volume beforehand did: an escape-time set is often
   * so thin that none is found, and `mandelboxRings` reads 0.0000% at 65536
   * samples while ~38k of its rays hit.
   */
  land(drawn: number | null): void {
    const first = !this.done;
    this.done = true;
    if (first && drawn !== null && drawn < SURFACE_BLANK_HIT_FRACTION)
      this.onEmpty();
  }
}
