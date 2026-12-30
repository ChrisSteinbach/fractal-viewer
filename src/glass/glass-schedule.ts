/** Which picture rounded Glass draws next, and how coarse a quick one is. The
 * same in 3D and 4D. Exact glass runs a Surface session, which has a tier
 * scheduler of its own. */

/** The finished picture waits until the view has stood still this long, in
 * milliseconds. */
const REST_MS = 160;

export interface GlassWork {
  /** The picture on screen shows the scene and the view as they are now. */
  current: boolean;
  /** And it has all its samples. */
  finished: boolean;
  /** How long ago the scene, the view or the samples asked for last changed. */
  restedMs: number;
  /** This browser's "Quick previews". Without them the last picture stays until
   * the view stands still. */
  previews: boolean;
  /** Any picture is on screen. The first one is always a quick one. */
  started: boolean;
}

/** Null is to wait, or to rest once all is done. */
export function nextGlassPicture(work: GlassWork): "quick" | "finished" | null {
  if (work.finished) return null;
  if (!work.current && (work.previews || !work.started)) return "quick";
  return work.restedMs < REST_MS ? null : "finished";
}

/** The next quick picture's step down from full detail, after one that took so
 * many milliseconds: they are to keep up with a hand on the view. */
export function nextGlassRung(rung: number, tookMs: number): number {
  const step = tookMs > 38 ? 1 : tookMs < 22 ? -1 : 0;
  return Math.min(4, Math.max(1, rung + step));
}
