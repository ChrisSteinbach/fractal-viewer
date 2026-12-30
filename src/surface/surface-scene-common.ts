/** What the files of Surface's drawing share, and what a trace has cost so far. */
import * as THREE from "three";

/** Scratch for `renderSurface`'s per-call drawing-buffer query. */
export const DRAW_SIZE = new THREE.Vector2();
/** `?surfperf`: diagnostics-only opt-in, the surface twin of
 * main.ts's `?flameperf`. When present, every completed surface strip job
 * logs its accumulated MEASURED GPU cost (`spentMs` — per-strip
 * forced-completion/fence timings, the planner's own bookkeeping), which
 * lets external sweeps (the fold beam-width spill probe) read
 * settled-frame trace cost from the console without new plumbing. */
export const SURFPERF =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("surfperf");
/** Resize a render target only when the wanted size differs — `setSize`
 * reallocates, so per-frame calls must be no-ops at steady state. */
export function sizeTarget(
  target: THREE.WebGLRenderTarget,
  width: number,
  height: number,
): void {
  if (target.width !== width || target.height !== height) {
    target.setSize(width, height);
  }
}

/** Give a WebGL trace target the storage its picture needs: unclipped light
 * for a lit one, bytes for any other. A change of storage drops the picture. */
export function fitSurfaceTarget(
  target: THREE.WebGLRenderTarget,
  lit: boolean,
): void {
  const type = lit ? THREE.FloatType : THREE.UnsignedByteType;
  if (target.texture.type === type) return;
  target.dispose();
  target.texture.type = type;
  // Float texture filtering is optional; nearest works on every device
  // with EXT_color_buffer_float. Final accumulated images filter normally.
  target.texture.minFilter = lit ? THREE.NearestFilter : THREE.LinearFilter;
  target.texture.magFilter = target.texture.minFilter;
}

/** The preview prior survives a change of pose. The full-frame measurement
 * survives only while that same view stays installed. */
export class SurfaceTraceCosts {
  /** Measured per-pixel cost (ms) of the FRESHEST preview evidence for the
   * current system — the last completed preview trace, or a superseded job's
   * partial attribution when a re-arm interrupted one that had measured
   * (fresher pose wins; see {@link armSurfacePreview}) — or null before any.
   * SIZES the next job's probe strip (the planner turns a prior into a
   * pixel-bounded probe), so a heavy DE's first submission is target-sized
   * from its very first strip, and prices the pipelined queue's est-side
   * admission. Reset with the governor on every system upload — a new DE is a
   * new cost profile. */
  private preview: number | null = null;
  /** Measured per-pixel cost (ms) of the last COMPLETED full-tier frame —
   * a finished settle job or a finished capture drain — for the CURRENT
   * pose, or null. The capture cost ceiling's best predictor:
   * unlike {@link preview} it needs no tier-gap scaling.
   * Cleared wherever the pose-validity of a settle dies — every
   * {@link abandonSurfaceSettle} (each preview invalidation lands there)
   * and every system upload — so it can never price a moved pose. */
  private full: number | null = null;

  get previewMs() {
    return this.preview;
  }
  get fullMs() {
    return this.full;
  }
  observePreview(cost: number): void {
    this.preview = cost;
  }
  observeFull(ms: number, pixels: number): void {
    this.full = ms / Math.max(1, pixels);
  }
  restoreFull(cost: number | null): void {
    this.full = cost;
  }
  invalidatePose(): void {
    this.full = null;
  }
  resetPreview(): void {
    this.preview = null;
  }
  reset(): void {
    this.resetPreview();
    this.invalidatePose();
  }
}
