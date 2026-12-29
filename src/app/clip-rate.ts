/** How many frames a second a clip has: a motion clip's (`motion-export.ts`)
 * and a timeline's (`timeline-clip.ts`). */

/** Default frame rate of BOTH frame-exact exports — this motion clip and
 * the timeline's Export clip (`offline-export.ts`'s loop drives both) — so
 * "30 fps" has one meaning on every machine. Each export's own session
 * rate slider starts here. 30 halves the per-clip generation work of 60
 * while staying a standard smooth video rate, and unlike the realtime
 * capture the rate is exact: every frame is authored, none are dropped. */
export const MOTION_EXPORT_FPS = 30;

/** The rate sliders' domain (both exports' — the Capture section's and the
 * Timeline section's), which a `?motionfps` override obeys as well. */
export const MOTION_CLIP_MIN_FPS = 1;
export const MOTION_CLIP_MAX_FPS = 60;

/** What a rate slider's value stands for, whatever the page says it is. */
export function clipRate(raw: number): number {
  const fps = Math.round(raw);
  return Math.min(MOTION_CLIP_MAX_FPS, Math.max(MOTION_CLIP_MIN_FPS, fps));
}

/**
 * `?motionfps=N`: a rate that wins over the slider's, for a browser check that
 * wants a clip of two or three frames instead of sixty full pictures, and must
 * not depend on a slider that it does not see. Null if there is none, or it is
 * no rate that the slider could have.
 */
export function fixedClipRate(raw: string | null): number | null {
  const fps = Number.parseInt(raw ?? "", 10);
  return fps >= MOTION_CLIP_MIN_FPS && fps <= MOTION_CLIP_MAX_FPS ? fps : null;
}
