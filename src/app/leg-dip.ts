/**
 * The DIP: how a continuous-motion timeline leg that cannot morph in place
 * crosses from its departure to its arrival. Pure clock, no DOM or
 * Three.js. `timeline-playback.ts` drives it and `scene.ts` paints what it says.
 *
 * A Surface or Flame block leg the block player refuses (an admission
 * refusal: a mirror flip, a floor or balloon at one end only, a different
 * kind; or a Flame leg changing dimension, tiling, balloon or mesh
 * assets) used to drop to the Points explorer for its whole morph and
 * re-enter the render on arrival, so a Surface clip changed visual
 * language mid-leg. The owner chose this look from three sample clips of
 * the same export (Points, a dip through the backdrop, a crossfade):
 *
 *   1. FADE OUT, the first half of the leg: the departure's last frame,
 *      held still, fades to the empty backdrop. The document cuts to the
 *      arrival underneath and its render enters, out of sight.
 *   2. WAIT, only while the arrival's render is not ready yet: the
 *      backdrop holds. Live playback spends its entry time here; an export
 *      parks its clock there instead, so a clip never shows it.
 *   3. FADE IN, the second half of the leg: the backdrop fades away over
 *      the arrival's live render.
 *
 * Both fades ease with smoothstep, as the sample clips did. The arrival's
 * hold and its block motion start when the fade in ends ({@link
 * LegDip.endMs}), so a dipped leg keeps its authored length in an export.
 *
 * What the veil draws, per frame: the backdrop, the held still mixed over
 * it by `still`, the whole laid over the canvas with opacity `alpha`.
 * Fading out and waiting are opaque (`alpha` 1), so whatever the canvas
 * holds underneath is hidden; fading in is the one translucent phase.
 */

/** One frame of the veil (module doc). `still` mixes the departure's held
 * frame over the backdrop; `alpha` lays the result over the canvas. */
export interface LegDipVeil {
  still: number;
  alpha: number;
}

/** Smoothstep on [0, 1], clamped: the sample clips' easing. */
function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

export class LegDip {
  /** When the arrival's render became ready to show, or null until then. */
  private readyMs: number | null = null;

  /**
   * @param startMs the leg's launch, on the clock the player runs on
   * @param legMs the leg's authored morph; each fade takes half of it
   */
  constructor(
    readonly startMs: number,
    readonly legMs: number,
  ) {}

  private get halfMs(): number {
    return Math.max(0, this.legMs) / 2;
  }

  /** The arrival's render is ready (its session entered, or its flame
   * converged). The first call wins; the fade in starts at the later of
   * this and the fade out's end. */
  markReady(nowMs: number): void {
    if (this.readyMs === null) this.readyMs = nowMs;
  }

  get ready(): boolean {
    return this.readyMs !== null;
  }

  /** When the fade in starts, once the arrival is ready. */
  fadeInMs(): number | null {
    if (this.readyMs === null) return null;
    return Math.max(this.startMs + this.halfMs, this.readyMs);
  }

  /** When the dip ends and the arrival's hold begins, once it is ready. */
  endMs(): number | null {
    const fadeIn = this.fadeInMs();
    return fadeIn === null ? null : fadeIn + this.halfMs;
  }

  /** Whether the dip is over at `nowMs`: the veil is gone. */
  done(nowMs: number): boolean {
    const end = this.endMs();
    return end !== null && nowMs >= end;
  }

  /** The veil at `nowMs` (module doc). */
  veil(nowMs: number): LegDipVeil {
    const half = this.halfMs;
    const outEnd = this.startMs + half;
    if (nowMs < outEnd) {
      return { still: 1 - ease((nowMs - this.startMs) / half), alpha: 1 };
    }
    const fadeIn = this.fadeInMs();
    if (fadeIn === null || nowMs < fadeIn) return { still: 0, alpha: 1 };
    if (half === 0) return { still: 0, alpha: 0 };
    return { still: 0, alpha: 1 - ease((nowMs - fadeIn) / half) };
  }
}
