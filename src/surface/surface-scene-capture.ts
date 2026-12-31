/** Present compute pictures and save either engine while holding the live view aside. */

import { tileRows } from "../browser/capture-tiles";
import { SurfaceCaptureCostError } from "../browser/capture-cost";
import { type RenderTier, type PreviewGovernor } from "./render-tier";
import { STRIP_WORST_EVIDENCE_SAFETY } from "./strip-evidence";
import {
  encodeExposedSurface,
  surfaceExposuresEqual,
  surfaceLightFloats,
} from "./surface-exposure";
import type { SurfaceLight } from "./surface-exposure";
import { REAL_LIGHT_TILE } from "./real-light-gpu";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";
import { surfaceComputeLensRows } from "./surface-compute-real-light";
import {
  compositeSurfaceBackgroundLayer,
  snapshotTraceBackground,
  traceBackgroundsEqual,
} from "./surface-background-layer";
import { CAPTURE_PACE, newStripJob, type StripJob } from "./strip-job";
import type { DrainOutcome } from "./strip-queue";
import { DRAW_SIZE, sizeTarget, SURFPERF } from "./surface-scene-common";
import { exportImageFrom, type ExportImage } from "../browser/scene-image";
import type { SurfaceScene } from "./surface-scene";

/** Predicted-cost ceiling (ms) past which a full-tier SYNCHRONOUS frame
 * REFUSES up front (sync callers only — the interactive capture discloses and
 * lets the user stop it instead of predicting for them). Prediction uses
 * measured evidence only — a completed settle's whole-frame cost, else the
 * completed preview's scaled by the tier gap; never the fold-class prior,
 * which is probe-sizing pessimism ~100x past typical fold pixels and would
 * refuse every fold export sight unseen. Generous by design: prediction
 * honesty is ~4x at worst (a floor-rung preview measured overpredicting the
 * real grind 4x), so this only catches the minutes-to-HOURS class that the
 * spend ceiling below would otherwise burn a real minute of frozen tab
 * discovering. */
const SURFACE_CAPTURE_PREDICT_CEILING_MS = 120_000;
/** Measured-spend ceiling (ms) at which an in-progress full-tier sync
 * drain gives up — the backstop for poses with no (or
 * pose-stale) evidence: an offline export's fresh keyframe pose runs
 * un-predicted, and a monster pose there used to freeze the tab for
 * the frame's bounded-submission-but-hours-long duration. A minute of
 * genuine grind is the tolerated worst case — long enough for every
 * legitimately expensive export measured to date, short enough that a
 * user (or the browser's hang detector) still owns the tab. The yielding
 * capture drain has no equivalent: nothing about it is frozen,
 * so the tab is the user's throughout and Cancel is the backstop. */
const SURFACE_CAPTURE_SPEND_CEILING_MS = 60_000;

/** A full-tier frame's arming state: the strip job, plus the measured
 * evidence the arming itself discarded. */
interface SurfaceFullFrameArm {
  job: StripJob;
  /** {@link SurfaceScene.surfaceFullPxCostMs} as it stood before
   * `abandonSurfaceSettle` cleared it. Restored when the frame does not
   * complete — see {@link SurfaceScene.finishSurfaceFullFrame}. */
  priorPxCostMs: number | null;
}

/** "~Ns of GPU" / "~N min of GPU" / "~N hr of GPU" for
 * {@link SurfaceCaptureCostError} messages. The hours tier exists
 * because heavy-pose preview evidence can put hour-scale full-frame
 * predictions into the refusal message — "3534 min" reads as a bug,
 * not a verdict. Same 90x tier rule at both cuts. */
function formatGpuMinutes(ms: number): string {
  if (ms < 90_000) return `${String(Math.round(ms / 1000))}s of GPU time`;
  if (ms < 90 * 60_000) {
    return `${String(Math.round(ms / 60_000))} min of GPU time`;
  }
  return `${String(Math.round(ms / 3_600_000))} hr of GPU time`;
}

/** One compute-export band. `layers` is Surface's retained background
 * sidecar; when present the scene composes it against the capture-frozen live
 * source before bands are assembled. */
export interface SurfaceComputeCaptureBand {
  pixels: Uint8Array;
  layers?: Uint8Array;
  /** A lit band's averaged light, which a camera exposure develops. */
  light?: SurfaceLight;
}

/**
 * Sphere-trace the surface DE from the CURRENT camera, filling the canvas
 * — used in place of {@link render} while the surface render is active.
 * Reads the live camera each call (the DE is world-space and
 * camera-independent, exactly like the solid render's volume), so
 * orbit/zoom keep working. The cone-tracing hit epsilon is the camera's
 * angular pixel footprint, recomputed here so an export-scaled drawing
 * buffer (see {@link captureSurfaceFrame}) traces at its own, finer
 * resolution rather than the on-screen one.
 *
 * `tier` is main.ts's interaction split: "full" (the default —
 * offline export and thumbnails land here by construction) traces at full
 * quality SYNCHRONOUSLY, through the same adaptive scissored strips and
 * the same pump the async settle job uses (every strip is its own
 * flushed submission, so even a pathological close-up export cannot
 * wedge the GPU process), then presents the completed frame; "preview" traces
 * {@link surfacePreviewTarget} at {@link surfacePreviewGovernor}'s
 * measured rung with the preview-tier quality knobs (depth clamp,
 * march/shadow/AO budgets, hit floor) and stretches it over the canvas —
 * the cheap frames that keep a drag/tumble fluid while the settle frame
 * carries the quality. Every knob is a plain uniform write restored by
 * the next full-tier call, so the shader bodies (and their CPU-oracle
 * discipline) are untouched. Each preview trace also feeds its own
 * measured cost back to the governor, so the rung tracks what
 * this device actually manages on this system — and only preview frames
 * are sampled, never the settle or capture paths.
 */
export function renderSurface(
  this: SurfaceScene,
  tier: RenderTier = "full",
): void {
  // A yielding capture owns the target and the frozen full-tier
  // uniforms. The app's tick already stands aside for it
  // (`SurfaceFrames.captureHeld`); leaving renderNeeded set means the
  // invalidation this call carried is honoured once the capture lets go,
  // rather than being swallowed here.
  if (this.surfaceCaptureFlight) return;
  this.host.renderNeeded = false;
  if (this.surfaceComputeActive) {
    // A compute session never compiled the fold GLSL — a stray call
    // through this path must not trigger the ~25s Mesa link the mode
    // exists to avoid. main.ts routes ticks and captures
    // before this can matter; re-presenting keeps an accidental caller
    // harmless.
    this.representSurfaceComputeFrame();
    return;
  }
  const size = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
  if (tier === "preview") {
    // Arm a fresh preview strip job for THIS invalidation (superseding
    // any in-flight one — its partial measurement still teaches the
    // governor, see armSurfacePreview) and advance it by one frame's
    // budget. On systems where a whole preview fits the budget — every
    // fold-free system on a healthy GPU — the job completes right here
    // and this call is behaviorally the old single-draw path; on heavy
    // systems the partial presents and stepSurfacePreview continues it
    // next frame.
    this.armSurfacePreview(size);
    this.stepSurfacePreview();
    return;
  }
  // Full quality, synchronously — but never as one unbounded GPU
  // submission: the same adaptive strips through the same
  // pipelined pump as the async settle job, run to completion
  // right here. Offline export and thumbnails land on this path, so a
  // pathological close-up export is watchdog-safe
  // too — and COST-BOUNDED: a monster fold pose prices a
  // full-tier frame in minutes to HOURS of frozen tab, so the frame
  // refuses up front when measured evidence predicts past the export
  // ceiling (checked before any live job is disturbed), and the drain
  // below aborts when an unpredicted pose lies. Both throw
  // {@link SurfaceCaptureCostError}; callers own the surface (offline
  // "Export failed", thumbnail's explorer fallback). This is where the
  // ceilings live NOW and only here: these callers freeze the
  // tab for the frame's whole duration and offer no way to stop it, so a
  // predicted monster has to be refused for them. The interactive
  // Save-PNG has a modal, a percentage and a Cancel, so it is refused
  // nothing — see {@link captureSurfaceFrame}.
  const totalPx = size.x * size.y;
  let arm = this.beginSurfaceFullFrame(size.x, size.y, true);
  let spentMs = 0;
  for (;;) {
    const outcome = this.strips.drainSync(
      arm.job,
      this.samples.target,
      SURFACE_CAPTURE_SPEND_CEILING_MS - spentMs,
    );
    this.finishSurfaceFullFrame(arm, totalPx, outcome);
    if (outcome === "context-lost") {
      // finishSurfaceFullFrame returns quietly here (the async capture's
      // caller reports its own null); this synchronous caller must refuse.
      throw new SurfaceCaptureCostError(
        "the WebGL context was lost — export aborted",
      );
    }
    // One pass, unless faded maps make the frame a round of them.
    if (this.samples.total <= 1) break;
    spentMs += arm.job.spentMs;
    this.foldSurfaceSample();
    this.encodeSurfaceSampleMean();
    if (this.samples.advance()) break;
    arm = {
      job: this.armSurfaceSamplePass(size.x, size.y),
      priorPxCostMs: this.costs.fullMs,
    };
  }
  if (this.presentSurfaceSampleImage()) return;
  this.blitSurface(
    this.samples.target.texture,
    null,
    this.samples.target.textures[1],
    this.samples.background,
  );
}

/**
 * Arm a full-tier strip job over a `width` x `height` buffer: refuse up
 * front when measured evidence prices the frame past the export ceiling,
 * clear the live jobs out of the way, size the settle target and freeze
 * this frame's uniforms into it. Split out of {@link renderSurface} so
 * the synchronous drain and the yielding capture drain arm
 * IDENTICALLY — the refusal, the abandon trio and the uniform freeze are
 * the parts that must not drift between them.
 *
 * The size is passed rather than read from the drawing buffer because
 * the async capture no longer holds the export pixel ratio across its
 * drain (see {@link captureSurfaceFrame}); the CALLER establishes the
 * centered projection around this call, since
 * {@link setSurfaceFrameUniforms} snapshots the camera into uniforms and
 * nothing after it reads the camera again.
 *
 * `costCeilings` is the interactive/synchronous split. The SYNCHRONOUS
 * callers pass true: offline export and thumbnails run with nobody watching
 * and no way to interrupt a frame, so a predicted monster is refused here —
 * BEFORE any live job is disturbed, so a refused export leaves the pane
 * exactly as it was — with {@link SurfaceCaptureCostError}. The interactive
 * capture passes false and is never refused: it has a modal disclosing
 * measured coverage and a Cancel that works, which is a better answer than
 * a prediction that over-predicts ~4x, and the same button already behaves
 * that way on the WebGPU arm.
 */
export function beginSurfaceFullFrame(
  this: SurfaceScene,
  width: number,
  height: number,
  costCeilings: boolean,
): SurfaceFullFrameArm {
  if (costCeilings) {
    const predictedMs = this.predictSurfaceFullCostMs(
      width * height * this.activeSurfaceOpacityStates.length,
    );
    if (
      predictedMs !== null &&
      predictedMs > SURFACE_CAPTURE_PREDICT_CEILING_MS
    ) {
      throw new SurfaceCaptureCostError(
        `Surface frame would take ~${formatGpuMinutes(predictedMs)} to ` +
          `trace at this view — export skipped`,
      );
    }
  }
  // A stale async job must not interleave with this frame's strips —
  // nor a stale preview job resume after it with full-tier uniforms.
  const priorPxCostMs = this.costs.fullMs;
  this.abandonSurfaceSettle();
  this.abandonSurfacePreview();
  sizeTarget(this.samples.target, width, height);
  this.samples.prepare(this.setSurfaceFrameUniforms("full", height, height));
  // Single-pass by default, which is what the synchronous
  // callers of this — offline export force frames and thumbnails — stay
  // at: an export's cost would multiply by the frame count, and a
  // thumbnail is already cheap and small. The interactive Save-PNG
  // re-opens the sequence at full width right after this returns.
  this.beginSurfaceSamples(1, width, height);
  // The job stays LOCAL: {@link surfaceStripJob} is the ASYNC settle's
  // slot, and a drain that parked its job there would only invite an
  // abandon path to half-release it mid-call.
  const job = newStripJob(
    { width, height },
    this.surfaceStripPrices(),
    CAPTURE_PACE,
  );
  // Adopt whatever the jobs just abandoned still have executing
  // rather than flushing it: the drains pipeline, so their
  // refill ceiling has to price the REAL GL queue, and their first fence
  // batch has to attribute its busy wall over backlog + own pixels
  // instead of charging a predecessor's queue to this frame. Inherited
  // pixels stay out of `spentMs`, which is what keeps the export's spend
  // ceiling measuring this frame and nothing else.
  this.strips.adoptBacklog(job);
  return { job, priorPxCostMs };
}

/**
 * Retire a full-tier job and record what it taught. The shared tail of
 * {@link renderSurface} and {@link captureSurfaceFrame}; throws
 * {@link SurfaceCaptureCostError} on the spend ceiling, which only the
 * synchronous drain can reach, and the caller surfaces the
 * refusal.
 *
 * A frame that did not finish teaches nothing about its own cost — a
 * partial's per-pixel figure understates a frame whose expensive rows
 * it never reached, and strip cost is bimodal enough (a measured
 * 100-1000x band) that under-predicting is the direction that freezes
 * a tab. But the evidence the ARMING threw away is still good: the pose
 * has not moved, so what priced this view a moment ago prices it now.
 * Restoring it keeps a cancelled export from sending the next one to the
 * preview fallback's ~5x over-prediction — which now decides only
 * whether the modal skips its grace period for an interactive save, but
 * still decides whether a thumbnail or an offline frame is refused
 * outright.
 */
export function finishSurfaceFullFrame(
  this: SurfaceScene,
  arm: SurfaceFullFrameArm,
  totalPx: number,
  outcome: DrainOutcome,
): void {
  // Capture-mode retirement: an export-scale drain's observation may
  // TIGHTEN the live evidence but never own it — the pose did not move,
  // so the completed live settle/preview evidence is still the truth the
  // next live job should price from. A COMPLETED one may additionally
  // SEED an empty chain, which is the only evidence an offline
  // export ever gets.
  this.retireStripJob(
    arm.job,
    outcome === "done" ? "capture-completed" : "capture",
  );
  if (SURFPERF) {
    console.log(
      `[surfperf] capture ${outcome} px=${String(totalPx)}` +
        ` spentMs=${arm.job.spentMs.toFixed(1)}` +
        ` wall=${(performance.now() - arm.job.stat.t0).toFixed(0)}` +
        ` strips=${arm.job.stat.strips} polls=${arm.job.stat.polls}` +
        ` calls=${arm.job.stat.calls}`,
    );
  }
  if (outcome !== "done" || arm.job.timingIncomplete) {
    this.costs.restoreFull(arm.priorPxCostMs);
    if (outcome === "ceiling") {
      throw new SurfaceCaptureCostError(
        `Surface frame passed ${Math.round(arm.job.spentMs / 1000)}s of ` +
          `GPU time — export aborted`,
      );
    }
    if (outcome === "cancel-timeout") {
      throw new SurfaceCaptureCostError(
        "Export cancelled. The graphics card did not finish queued work in time.",
      );
    }
    return;
  }
  this.costs.observeFull(arm.job.spentMs, totalPx);
}

/**
 * Best measured prediction (ms) for a full-tier frame of `totalPx`
 * pixels, or null when no measurement survives (fresh session, or a
 * pose the evidence can no longer vouch for): a completed full-tier
 * frame's own per-pixel cost when the pose hasn't moved since, else
 * the completed preview's scaled by the measured preview->full tier
 * gap. The fold-class PRIOR deliberately does not predict — it is
 * calibrated ~100x past typical fold pixels (probe-sizing pessimism)
 * and would refuse every fold export sight unseen.
 */
export function predictSurfaceFullCostMs(
  this: SurfaceScene,
  totalPx: number,
): number | null {
  const pxCost =
    this.costs.fullMs ??
    (this.costs.previewMs !== null
      ? this.costs.previewMs * STRIP_WORST_EVIDENCE_SAFETY
      : null);
  return pxCost !== null ? pxCost * totalPx : null;
}

/**
 * Save-PNG source while the surface render is active: trace the frame at
 * export resolution into the settle target, then present and read it back
 * in ONE synchronous span at the export pixel ratio — the same two-phase
 * shape as {@link captureSurfaceComputeFrame}, and for the same reason:
 * the paint and the `toBlob` snapshot must share a task (the renderer
 * runs without `preserveDrawingBuffer`), but the TRACE must not, because
 * it can run for minutes.
 *
 * That split is the export modal's prerequisite. The drain used to run
 * inside the ratio/projection wrappers with no yield, freezing the tab for
 * its whole duration; now it hands the main thread back between two looks at
 * the card (`StripQueue.drainAsync`), so the export modal can disclose
 * coverage and offer a working Cancel. Two consequences follow. The export
 * pixel ratio is NOT held across the trace — the size is derived
 * arithmetically instead (three.js floors a buffer out of a ratio the same
 * way), so the live canvas keeps its own buffer and nothing giant ever
 * reaches the screen mid-drain. And the centered projection wraps only the
 * arming call, because {@link setSurfaceFrameUniforms} snapshots the camera
 * into uniforms and the drain never reads it again.
 *
 * `opts.onProgress` reports traced coverage in [0, 1]; `opts.cancelled`
 * is polled at every tick and resolves the capture `null` — the caller
 * knows it asked, so it owns the difference between "cancelled" and "the
 * browser refused the encode".
 *
 * NO COST CEILING RUNS HERE. The predict refusal and the
 * spend abort were written for a drain that froze the tab for its whole
 * duration, where refusing was the only protection there was. This one
 * yields, discloses measured coverage and stops the instant the user
 * says so — so a refusal would only be the app guessing at a patience
 * the user is already expressing, off a prediction measured to
 * over-predict ~4x, on a button whose WebGPU arm has never refused
 * anything. The ceilings stay where nobody is watching:
 * {@link renderSurface}'s full tier, which offline export and thumbnails
 * drain synchronously with no way to interrupt a frame.
 */
export async function captureSurfaceFrame(
  this: SurfaceScene,
  exportScale = 1,
  opts?: {
    onProgress?: (fraction: number) => void;
    cancelled?: () => boolean;
  },
): Promise<ExportImage | null> {
  // A compute session never compiled the fold GLSL. SurfaceFrames
  // routes captures to captureSurfaceComputeFrame before this can
  // matter; refusing keeps an accidental caller from paying the ~25s
  // Mesa link the mode exists to avoid.
  if (this.surfaceComputeActive) return null;
  const ratio = this.host.exportPixelRatio(exportScale);
  const width = Math.floor(this.host.viewportWidth * ratio);
  const height = Math.floor(this.host.viewportHeight * ratio);
  const captureBackground = this.centeredSurfaceBackground(width, height);
  const captureDepthOfField = this.surfaceDepthOfField;
  const captureExposure = this.surfaceExposure;
  // The capture is the centered view. With the panel open the live view is
  // another one, so its picture steps aside and is back on the canvas in
  // the task that paints the capture: never traced again, never seen to
  // move.
  const restoreLive =
    this.host.rightInsetPx > 0 ? this.liftSettledSurface() : null;
  // Protect the live frame from the first allocation onward. Preparing
  // the export can fail before the strip drain even has a job.
  let armed = false;
  try {
    // invalidate: false — this arms the offscreen capture job under the
    // centered camera; a capture job never presents (strip-planner's own
    // rule), so nothing centered ever reaches the live canvas and the
    // wrapper's invalidation would re-arm a full settle for a frame that
    // never changed.
    const arm = this.host.withCenteredProjection(
      () => this.beginSurfaceFullFrame(width, height, false),
      false,
    );
    armed = true;
    // A saved PNG gets the same supersampling the pane it was saved from
    // does, exactly as on the WebGPU arm — the aliasing is scale-invariant,
    // so exporting larger does not fix it and an unsampled export would be
    // visibly worse than the screen it came from. Coverage below spans the
    // passes, and Cancel lands between them.
    this.beginSurfaceSamples(this.surfaceSettleSamples, width, height);
    this.samples.dropLight();
    this.surfaceCaptureFlight = true;
    // Definite by the loop's first iteration; the initializer only tells
    // the compiler the `finally` cannot see it unassigned.
    let outcome!: DrainOutcome;
    let job = arm.job;
    try {
      for (;;) {
        const pass = this.samples.index;
        // Each pass retires on its OWN completed measurement, so a cancel
        // mid-sequence restores the last pass that finished rather than
        // the pre-capture prior (finishSurfaceFullFrame's rule, applied
        // per pass because each pass IS a full frame at this pose).
        const passArm = {
          job,
          priorPxCostMs: pass === 0 ? arm.priorPxCostMs : this.costs.fullMs,
        };
        outcome = await this.strips.drainAsync(job, this.samples.target, {
          onProgress: opts?.onProgress
            ? (fraction) =>
                opts.onProgress?.(
                  (pass + fraction) / Math.max(1, this.samples.total),
                )
            : undefined,
          cancelled: opts?.cancelled,
        });
        // "cancelled" returns having restored the evidence the arming
        // discarded, so the next export prices this pose from what already
        // measured it.
        this.finishSurfaceFullFrame(passArm, width * height, outcome);
        if (outcome !== "done" || this.samples.total <= 1) break;
        this.foldSurfaceSample();
        if (this.samples.advance()) {
          // Only the last mean is ever seen, so only it is encoded.
          this.encodeSurfaceSampleMean(captureExposure);
          break;
        }
        job = this.armSurfaceSamplePass(width, height);
      }
    } finally {
      this.surfaceCaptureFlight = false;
    }
    // A context-lost capture has no picture either: the target holds
    // nothing this session drew (the pump aborted at the first queueful).
    if (outcome === "cancelled" || outcome === "context-lost") return null;
    // A viewport resize during the drain leaves the traced target and the
    // canvas the blit lands on at different sizes — the export would be a
    // scaled, half-stale frame. Rare (the modal's scrim covers the app,
    // but not the window chrome), so refuse rather than ship a torn image.
    if (
      Math.floor(this.host.viewportWidth * ratio) !== width ||
      Math.floor(this.host.viewportHeight * ratio) !== height
    ) {
      return null;
    }
    const delivery = this.host.withPixelRatio(ratio, () => {
      // The mean of the completed passes, or — for a single-pass
      // export, and for every caller that predates supersampling — the
      // traced target itself, byte for byte as before. The image reads the
      // CANVAS, already blitted synchronously, so nothing needs this
      // capture's sample sequence once this returns.
      if (
        this.samples.taken < 2 ||
        !this.presentSurfaceSampleImage(
          null,
          captureBackground,
          captureDepthOfField,
        )
      ) {
        this.blitSurface(
          this.samples.target.texture,
          null,
          this.samples.target.textures[1],
          this.samples.background,
          captureBackground,
          captureDepthOfField,
          false,
          captureExposure,
        );
      }
      return exportImageFrom(this.host.renderer.domElement);
    });
    if (restoreLive) {
      restoreLive();
      this.presentSettledSurface();
      return await delivery;
    }
    const exported = await delivery;
    if (
      !traceBackgroundsEqual(
        captureBackground,
        this.centeredSurfaceBackground(width, height),
      )
    ) {
      this.display.requestRepaint();
    } else if (captureDepthOfField !== this.surfaceDepthOfField) {
      this.display.requestRepaint();
    }
    if (!surfaceExposuresEqual(captureExposure, this.surfaceExposure)) {
      this.host.renderNeeded = true;
    }
    return exported;
  } finally {
    // A capture that delivered nothing painted nothing either: the canvas
    // still shows the live picture, and only its buffers come back.
    if (restoreLive) restoreLive();
    else if (armed) this.releaseSurfaceSampleSequence();
  }
}

/**
 * Upload a finished (or progressively presenting) compute frame and
 * stretch it over the canvas via the shared blit — presentation only,
 * deliberately not an invalidation: presents must not re-arm the
 * preview tier they themselves satisfy.
 *
 * `presentation.light` is a lit frame's averaged light, kept for the camera
 * exposure. `pixels` may be empty beside it (a `lightOnly` frame).
 */
export function presentSurfaceComputeFrame(
  this: SurfaceScene,
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  layers?: Uint8Array,
  traceSpec?: SurfaceComputeFrameSpec,
  presentation?: {
    depthOfFieldOverride?: boolean;
    metadataInSourceAlpha?: boolean;
    blurOwed?: number;
    light?: SurfaceLight;
  },
): void {
  const background =
    layers && traceSpec
      ? snapshotTraceBackground({
          stops: { top: traceSpec.bgTop, bottom: traceSpec.bgBottom },
          shape: traceSpec.bgShape ?? { kind: "linear" },
        })
      : null;
  const frame = this.computePicture;
  const tex = frame.upload(pixels, width, height, {
    layers,
    background,
    light: presentation?.light,
    metadataInSourceAlpha: presentation?.metadataInSourceAlpha ?? false,
    blurOwed: presentation?.blurOwed ?? traceSpec?.blurOwed ?? 1,
  });
  this.display.lightChanged();
  this.blitSurface(
    tex,
    null,
    frame.layerTexture,
    frame.background,
    null,
    presentation?.depthOfFieldOverride,
    frame.metadataInSourceAlpha,
  );
}

/** Repaint the last presented compute frame (recorder ticks, forced
 * offline frames, exit repaints). False when none exists yet. */
export function representSurfaceComputeFrame(this: SurfaceScene): boolean {
  if (!this.computePicture.texture) return false;
  this.blitSurface(
    this.computePicture.texture,
    null,
    this.computePicture.layerTexture,
    this.computePicture.background,
    null,
    undefined,
    this.computePicture.metadataInSourceAlpha,
  );
  return true;
}

/** The control that sizes this session's previews. */
export function surfaceComputePreviewGovernor(
  this: SurfaceScene,
): PreviewGovernor {
  return this.surfaceRealLightShown > 0
    ? this.surfaceRealPreviewGovernor
    : this.surfacePreviewGovernor;
}

/** A new shape takes its own time, in either light. */
export function resetSurfaceComputePreviews(
  this: SurfaceScene,
  costWeight?: number,
): void {
  this.surfacePreviewGovernor.reset(costWeight);
  this.surfaceRealPreviewGovernor.reset();
}

/** Feed the preview governor a measured compute preview cost — the
 * compute path's analogue of the strip jobs' completed-trace samples. */
/** Feed a compute preview's measured wall cost to the preview governor.
 * `truncated` marks a budget-cut frame (unresolved rays remained): the
 * governor then panics through its warm-up (the truncated-preview
 * panic — see PreviewGovernor.sample). Returns the new scale when the
 * sample tipped a rung, else null — the caller re-kicks a truncated
 * preview exactly when a drop happened. `fixedMs` of it would have been the
 * same at any size. */
export function sampleSurfaceComputeCost(
  this: SurfaceScene,
  traceMs: number,
  truncated = false,
  fixedMs = 0,
): number | null {
  const sample = { truncated, fixedMs };
  return this.surfaceComputePreviewGovernor.sample(traceMs, sample);
}

/**
 * Compute-path Save-PNG: trace at the export raster fully
 * off-canvas (`trace` runs the async compute frame), then present and
 * read back in ONE synchronous span at the export pixel ratio — the
 * paint and the `toBlob` snapshot share a task, the same discipline as
 * {@link captureSurfaceFrame}. The spec is assembled under the centered
 * projection so the export composes like every other capture
 * (the panel inset is lifted), at the export buffer's own eps (finer
 * resolution traces finer, exactly like the GLSL capture).
 *
 * TILED, because a frame's cost in GPU memory scales with its rays
 * (44 B/ray across eight buffers with the status and background-layer
 * side channels; 36 before the layer) and an export's rays scale
 * with exportScale SQUARED: a 4x export of a 1920x1057 pane is 32.5M
 * rays — a 520 MB ray-state buffer inside a ~1.43 GB GPU frame — which
 * devices refuse. WebGPU does not throw for it either; `createBuffer`
 * returns an invalid buffer and the first REJECTION is a staging
 * `mapAsync` ("Invalid buffer"), which is how the bug reached a user as
 * a failed export and a console line naming nothing. So the export
 * traces as full-width horizontal BANDS, each one a row range of the
 * SAME whole-image projection at the same eps — the band's place in the
 * image rides `bgOffset`/`bgExtent`, and the kernels derive every
 * full-image quantity from that pair — sized under the device's own
 * ceiling ({@link tileRows}) and assembled here. One tile
 * is the whole image on any ordinary export, and that path is
 * byte-identical to the untiled one; so, now, is a banded one.
 */
export async function captureSurfaceComputeFrame(
  this: SurfaceScene,
  exportScale: number,
  trace: (
    spec: SurfaceComputeFrameSpec,
    tile: { index: number; count: number; lightOnly: boolean },
  ) => Promise<SurfaceComputeCaptureBand | null>,
): Promise<ExportImage | null> {
  const ratio = this.host.exportPixelRatio(exportScale);
  // The renderer floors when deriving a buffer from a ratio — match it
  // (flameRenderSize's own arithmetic) without paying a resize just to
  // measure.
  const width = Math.floor(this.host.viewportWidth * ratio);
  const height = Math.floor(this.host.viewportHeight * ratio);
  // Like the camera/background specs below, the optical choice is frozen at
  // capture arm. A checkbox change during a long tiled trace affects the
  // live pane afterward, never some bands but not others in the PNG.
  const captureDepthOfField = this.surfaceDepthOfField;
  const captureExposure = this.surfaceExposure;
  // EVERY band's spec is assembled in this one synchronous span, before
  // any of them traces. A tiled export spans minutes, and the live
  // camera can move through it (auto-orbit, a drift leg, a tween still
  // gliding): re-reading the pose per band would compose each stripe
  // from a different one. This is the compute path's answer to the
  // WebGL drain's frozen full-tier uniforms — and it freezes
  // the live lighting/backdrop/palette inputs with it.
  // invalidate: false — this readback only assembles band specs under the
  // centered camera; nothing paints the live canvas, so the wrapper's
  // capture invalidation would be a phantom pose change costing a full
  // re-settle after every compute Save-PNG.
  const { bands, rows } = this.host.withCenteredProjection(() => {
    const band = (bottom: number, rows: number): SurfaceComputeFrameSpec =>
      this.surfaceComputeFrameSpecAt("full", width, rows, height, {
        bottom,
        fullHeight: height,
      });
    const rows = tileRows(
      width,
      height,
      this.surfaceComputeRayCap,
      this.surfaceRealLightShown > 0 ? REAL_LIGHT_TILE : 1,
      surfaceComputeLensRows(band(0, height)),
    );
    const bands: SurfaceComputeFrameSpec[] = [];
    for (let bottom = 0; bottom < height; bottom += rows) {
      bands.push(band(bottom, Math.min(rows, height - bottom)));
    }
    return { bands, rows };
  }, false);
  const count = bands.length;
  const { blurOwed = 1 } = bands[0];
  const captureBackground = this.centeredSurfaceBackground(width, height);
  const deliverFrozen = async (
    pixels: Uint8Array | Uint8ClampedArray,
    metadataInSourceAlpha: boolean,
    light?: SurfaceLight,
  ): Promise<ExportImage | null> => {
    // The capture is the centered view. With the panel open the live view
    // is another one, so its picture steps aside and is back on the canvas
    // before this task ends: never traced again, never seen to move.
    const live =
      this.host.rightInsetPx > 0 ? this.liftSurfaceComputeFrame() : null;
    // Painted and snapshotted by the time this returns; only the PNG
    // encode is still to come.
    let delivery: Promise<ExportImage | null>;
    try {
      delivery = this.deliverSurfaceCapture(
        pixels,
        width,
        height,
        ratio,
        captureDepthOfField,
        metadataInSourceAlpha,
        blurOwed,
      );
    } finally {
      live?.();
    }
    if (live) return delivery;
    const pane = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
    if (
      light instanceof Float32Array &&
      pane.x === width &&
      pane.y === height
    ) {
      // At the pane's own size the capture stays on screen as the live
      // picture, so its light stays too and a later exposure change needs
      // no trace. The depth filter reads a flattened picture's depth from
      // its alpha, which moves over with it.
      for (let p = 3; p < light.length; p += 4) light[p] = pixels[p] / 255;
      this.computePicture.retainLight(light, captureExposure !== null);
      this.display.lightChanged();
    }
    const result = await delivery;
    if (
      !traceBackgroundsEqual(
        captureBackground,
        this.centeredSurfaceBackground(width, height),
      )
    ) {
      // The capture has consumed beta into flattened RGB. Its compact alpha
      // retains CoC only, so a later backdrop edit still needs one live
      // compute frame to recover the full sidecar.
      this.display.cancelRepaint();
      this.host.renderNeeded = true;
    } else if (captureDepthOfField !== this.surfaceDepthOfField) {
      // CoC survived in source alpha, so a switch moved during capture can
      // re-present immediately without tracing the scene again. A lens cannot
      // be taken out of a picture, or put in.
      if (metadataInSourceAlpha) this.display.requestRepaint();
      else this.display.cancelRepaint();
      if (this.surfaceRealLightShown > 0) this.host.renderNeeded = true;
    }
    if (!surfaceExposuresEqual(captureExposure, this.surfaceExposure)) {
      if (this.computePicture.light) this.display.requestRepaint();
      else this.host.renderNeeded = true;
    }
    return result;
  };
  // One band is the whole image: trace it and present its own pixels,
  // no assembly buffer (a 4x export's would be another 130 MB).
  const image = count === 1 ? null : new Uint8Array(width * height * 4);
  let metadataComplete = true;
  for (let index = 0; index < count; index++) {
    const band = bands[index];
    const traced = await trace(band, {
      index,
      count,
      lightOnly: captureExposure !== null,
    });
    if (!traced) return null;
    // Developed here, a band at a time, because a 4x export's light would
    // not fit in memory at once.
    let color = traced.pixels;
    if (captureExposure && traced.light) {
      color = new Uint8Array(traced.light.length).fill(255);
      const light = surfaceLightFloats(traced.light);
      encodeExposedSurface(light, 4, 1, captureExposure, color);
    }
    const referenceBackground = snapshotTraceBackground({
      stops: { top: band.bgTop, bottom: band.bgBottom },
      shape: band.bgShape ?? { kind: "linear" },
    });
    const pixels = traced.layers
      ? compositeSurfaceBackgroundLayer({
          width,
          height: band.height,
          legacyRgba: color,
          layerRgba: traced.layers,
          referenceBackground,
          liveBackground: captureBackground,
          traceOffset: band.bgOffset,
          traceExtent: band.bgExtent,
          outputAlpha: "circle-of-confusion",
        })
      : color;
    if (!traced.layers) metadataComplete = false;
    if (image === null) {
      return deliverFrozen(pixels, metadataComplete, traced.light);
    }
    // Row 0 is the bottom row on both sides (the kernel's py=0 row is
    // ndcY=-1), so a band's rows land contiguously at its own offset.
    image.set(
      pixels.subarray(0, width * band.height * 4),
      index * rows * width * 4,
    );
  }
  return image ? deliverFrozen(image, metadataComplete) : null;
}

/** Present a finished capture at the export pixel ratio and read it
 * back — the paint and the `toBlob` snapshot in ONE synchronous span
 * (the renderer runs without `preserveDrawingBuffer`). */
export function deliverSurfaceCapture(
  this: SurfaceScene,
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  ratio: number,
  depthOfField: boolean,
  metadataInSourceAlpha: boolean,
  blurOwed: number,
): Promise<ExportImage | null> {
  return this.host.withPixelRatio(ratio, () => {
    this.presentSurfaceComputeFrame(
      pixels,
      width,
      height,
      undefined,
      undefined,
      {
        depthOfFieldOverride: depthOfField,
        metadataInSourceAlpha,
        blurOwed,
      },
    );
    return exportImageFrom(this.host.renderer.domElement);
  });
}
