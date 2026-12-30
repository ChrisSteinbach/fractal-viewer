import type { StripJobOutcome } from "./strip-evidence";
import { stripJobCoverage } from "./surface-scene-policy";
/** Measured strip costs, progressive preview passes and progress reporting. */
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

import {
  createSurfaceOpacityMixMaterial,
  surfaceOpacityStatesOf,
} from "./surface-material-present";
import { SURFACE_FULL_MARCH_STEPS } from "./surface-material-limits";
import {
  createStripPlanner,
  STRIP_AFFINE_WORST_MS_PER_PX,
  STRIP_FOLD_PRIOR_MS_PER_PX,
  STRIP_FOLD_WORST_MS_PER_PX,
  type StripPlanner,
} from "./strip-planner";
import type {
  SurfaceStripJob,
  SurfaceStripDiagnostics,
} from "./surface-scene-job";
import {
  SURFACE_STRIP_QUEUE_MS,
  SURFACE_PREVIEW_PRESENT_MS,
  SURFACE_PREVIEW_STRIP_TARGET_MS,
  stripJobSnapshot,
  STRIP_DIAGNOSTICS,
  nextStripDiagnosticId,
  SURFPERF,
  sizeTarget,
} from "./surface-scene-job";
import type { SurfaceScene } from "./surface-scene";

/**
 * Best per-pixel cost estimate (ms) available BEFORE a strip job's probe
 * runs — the planner sizes the probe from it. A completed
 * preview's measurement when one exists (it understates the full tier's
 * deeper depth clamp and richer budgets by a small factor, which the
 * probe's target absorbs); else the pessimistic fold-class prior, so a
 * fold session's very FIRST submission is bounded the way the compute
 * path's first slice is (the shade-batch discipline); else null —
 * affine-cheap systems keep the legacy rows-fraction probe.
 */
export function surfaceLightingWorkFactor(this: SurfaceScene): number {
  const runtime = this.surfaceLightingFrameRuntime;
  const lighting = this.surfaceComputeParams?.lighting;
  if (!lighting || !runtime) return 1;
  return Math.max(
    1,
    (lighting.lights.length * runtime.surfaceSamples * runtime.shadowSteps) /
      SURFACE_FULL_MARCH_STEPS,
  );
}

export function surfaceLightingStripCap(
  this: SurfaceScene,
): number | undefined {
  if (!this.surfaceComputeParams?.lighting) return undefined;
  const expensive =
    this.surfaceDeFoldClass ||
    this.activeSurfaceMaterial === this.surfaceMaterial4;
  return expensive ? 64 : 512;
}

export function surfaceStripPriorMsPerPx(this: SurfaceScene): number | null {
  return (
    this.costs.previewMs ??
    (this.surfaceComputeParams?.lighting
      ? this.surfaceLightingWorkFactor() *
        (this.surfaceDeFoldClass
          ? STRIP_FOLD_PRIOR_MS_PER_PX
          : STRIP_AFFINE_WORST_MS_PER_PX)
      : this.surfaceDeFoldClass
        ? STRIP_FOLD_PRIOR_MS_PER_PX
        : null)
  );
}

/** Worst-case per-pixel price (ms) for the planner's strip cap — the second
 * mechanism guarding against the preemption hang: {@link
 * StripCostEvidence.price} on the class-pessimistic WORST constants — a
 * single strip that plans into the frame's most expensive band must still
 * fit the watchdog, so before evidence exists the fold floor assumes band
 * prices ({@link STRIP_FOLD_WORST_MS_PER_PX}'s doc). Without the evidence
 * relaxation, measured-cheap fold settles would crawl through tens of
 * thousands of class-floor micro-strips of pure readback overhead. */
export function surfaceStripWorstMsPerPx(this: SurfaceScene): number {
  return this.stripEvidence.price(
    (this.surfaceDeFoldClass
      ? STRIP_FOLD_WORST_MS_PER_PX
      : STRIP_AFFINE_WORST_MS_PER_PX) * this.surfaceLightingWorkFactor(),
  );
}

/** Per-pixel price (ms) for the pump's in-flight queue bound
 * — {@link StripCostEvidence.price} on the TYPICAL-cost class floors (the
 * fold probe prior, not the fold worst constant), still raised live by
 * the job's own ratcheted observations in the pump. The two bounds
 * deliberately price differently: the strip cap bounds ONE submission
 * against the band's worst single pixels (watchdog math — pessimism is
 * cheap there, it just shortens strips), while the queue bound paces
 * how much unmeasured work rides between rAF polls — and pricing THAT
 * at the 50ms/px worst constant rAF-dripped a fresh fold session's
 * first preview through an 80px queue, ~10x its real wall (measured on
 * the lens scenario: 8.6s spentMs against a 0.041ms/px marginal
 * estimate), inflating the governor sample and the preview evidence
 * with pacing bubbles. The band-entry exposure this leaves before the
 * first expensive batch ratchets the price is ~one
 * {@link SURFACE_STRIP_QUEUE_WORST_MS} of prior-priced pixels — the
 * measured 0.5-4ms/px transition class lands that at low seconds, the
 * irreducible per-monster-pixel floor. */
export function surfaceStripQueueWorstMsPerPx(this: SurfaceScene): number {
  return this.stripEvidence.price(
    (this.surfaceDeFoldClass
      ? STRIP_FOLD_PRIOR_MS_PER_PX
      : STRIP_AFFINE_WORST_MS_PER_PX) * this.surfaceLightingWorkFactor(),
  );
}

/** Retire a strip job into the evidence chain — the rules (completed
 * replaces both directions, superseded raises only, capture never owns, a
 * completed capture may seed an empty chain) live in {@link
 * StripCostEvidence.retire}; this adapter contributes only the job's
 * observed worst px cost. */
export function retireStripJob(
  this: SurfaceScene,
  job: SurfaceStripJob,
  outcome: StripJobOutcome,
): void {
  this.stripEvidence.retire(outcome, job.planner.observedWorstMsPerPx);
}

/** Build a strip job around `planner`: the cost estimate starts at the
 * probe prior (null for affine-cheap systems — the sync-collapse
 * regime's marker, see pumpStrips), the in-flight queue prices at the
 * frozen {@link surfaceStripQueueWorstMsPerPx} (frozen like the
 * planner's floor, and raised live by the planner's own ratchet),
 * and presents pace at `presentIntervalMs` (see present-on-drain in
 * pumpStrips; `Infinity` for the capture jobs, which never present). */
export function newStripJob(
  this: SurfaceScene,
  planner: StripPlanner,
  priorMsPerPx: number | null,
  presentIntervalMs: number,
): SurfaceStripJob {
  return {
    planner,
    msPerPxEstimate: priorMsPerPx,
    queueWorstMsPerPx: this.surfaceStripQueueWorstMsPerPx(),
    spentMs: 0,
    inFlight: [],
    inFlightPx: 0,
    inheritedPx: 0,
    busyMark: null,
    presentDue: 0,
    refillOwed: false,
    presentIntervalMs,
    stat: { strips: 0, polls: 0, presents: 0, calls: 0, t0: 0 },
    diagnostic: STRIP_DIAGNOSTICS
      ? {
          id: nextStripDiagnosticId(),
          plannerWorstFloorMsPerPx: this.surfaceStripWorstMsPerPx(),
          lastPumpAt: null,
          lastPumpExitAt: null,
          lastExitReason: "unstarted",
          lastQueueBudgetMs: 0,
          fencePolls: 0,
          lastFenceResult: null,
          lastFencePollAt: null,
          fencesCreated: 0,
          fenceFailures: 0,
          fencesRetired: 0,
          flushes: 0,
          syncStrips: 0,
        }
      : null,
  };
}

/**
 * Arm a preview strip job at the governor's current rung: size the
 * target, freeze this frame's camera + preview-tier uniforms (any later
 * invalidation re-arms, so they cannot go stale mid-job — the settle
 * job's own discipline), and plan strips against the preview strip
 * target. A superseded in-flight job first feeds the governor its
 * measured cost extrapolated to the full frame: a device too slow to
 * EVER finish a preview inside one gesture frame would otherwise never
 * produce a sample, and the ladder (whose panic path acts on the very
 * first sample after warm-up) could not learn its way down to a rung
 * the device can hold.
 */
export function armSurfacePreview(
  this: SurfaceScene,
  size: THREE.Vector2,
): void {
  const job = this.surfacePreviewJob;
  // Per-pixel cost prediction for the NEW job's probe pacing and queue
  // pricing. Rung-invariant only approximately (finer rungs trace
  // deeper), but it only picks a pacing regime — both regimes are
  // correct.
  let pxCostMs = this.costs.previewMs;
  if (job) {
    this.surfacePreviewJob = null;
    this.retireStripJob(job, "superseded");
    // Pixels still riding in-flight fences were planned but never
    // accounted — extrapolate from the MEASURED pixels only, or the
    // estimate would read low by the whole queued cost. Own pixels
    // only: fences this job itself inherited were never in
    // its planner's plannedPx, so counting them would deflate (or
    // negate) the traced share. Computed BEFORE the harvest below
    // zeroes the counters.
    const tracedPx = job.planner.plannedPx - (job.inFlightPx - job.inheritedPx);
    this.poolStripBacklog(job);
    if (tracedPx > 0 && job.spentMs > 0) {
      this.surfacePreviewGovernor.sample(
        ((job.spentMs * job.planner.totalPx) / tracedPx) *
          this.surfacePreviewStates.length,
      );
      // FRESHER WINS: the superseded job measured the pose
      // the view is at (or just left), while surfacePreviewPxCostMs can
      // predate the whole gesture. 4D slice moves shift per-pixel cost
      // 20-40x pose to pose, and re-arming at the stale-cheap completed
      // prior priced the pipelined queue's est-side admission ~150x
      // under reality — each of a drag's coalesced re-arms then
      // orphaned seconds of already-submitted strips in the GL queue
      // ahead of the final preview (measured: 30.8s post-drag wall
      // where a fresh session at the same pose paid 4.3s). Written back
      // to the field so the NEXT re-arm prices from this pose evidence
      // even if its own job dies before a fence lands. Partial batch
      // attributions quantize toward rAF boundaries, which only reads
      // HIGH — smaller probes and queues, the safe direction — and the
      // next completed preview overwrites with its whole-frame number.
      pxCostMs = job.spentMs / tracedPx;
      this.costs.observePreview(pxCostMs);
    }
  }
  // uPixelEps derives from the TARGET's height (shading probes match
  // the preview pixels), but ACCEPTANCE derives from the native height
  // — a preview must never accept a hit the settle frame would reject
  // (see setSurfaceFrameUniforms).
  const scale = this.surfacePreviewGovernor.scale;
  const w = Math.max(1, Math.round(size.x * scale));
  const h = Math.max(1, Math.round(size.y * scale));
  sizeTarget(this.surfacePreviewTarget, w, h);
  this.surfacePreviewBackground = this.setSurfaceFrameUniforms(
    "preview",
    h,
    size.y,
  );
  // Deliberate composite-layer prefill: unresolved rows are uncovered
  // backdrop (coverage=0, fog=0, beta=1), even on a same-size re-arm.
  // Carrying the prior frame would mix two trace-background references in
  // one MRT and make a later background edit impossible to recompose.
  this.seedSurfaceTarget(
    this.surfacePreviewTarget,
    this.surfacePreviewBackground,
  );
  // Probe SIZED from the prior: a measured px cost when one
  // exists, else the pessimistic fold-class prior. Either way the probe
  // plans at most ~one strip target of predicted GPU — during a drag on
  // a heavy fold system every frame re-arms, and each re-arm's first
  // submission stays bounded (priming the PACING alone used to leave
  // the probe's SIZE fixed at a rows fraction, which on fold systems
  // was seconds of GPU in the one unmeasured submission).
  const previewPrior =
    pxCostMs ?? (this.surfaceDeFoldClass ? STRIP_FOLD_PRIOR_MS_PER_PX : null);
  if (SURFPERF) {
    // The evidence-chain components behind worst= (the instruments the
    // off-centre-slice cost diagnosis shipped): evidenced= is the
    // completed-job floor (null until one completes), partial= the
    // superseded-job term — both RAW, before STRIP_WORST_EVIDENCE_SAFETY
    // scales them into worst.
    console.log(
      `[surfperf] preview armed ${String(w)}x${String(h)}` +
        ` prior=${String(previewPrior)}` +
        ` worst=${this.surfaceStripWorstMsPerPx().toFixed(2)}` +
        ` evidenced=${String(this.stripEvidence.evidencedRawMsPerPx)}` +
        ` partial=${this.stripEvidence.partialRawMsPerPx.toFixed(3)}`,
    );
  }
  this.surfacePreviewStates = surfaceOpacityStatesOf(
    this.activeSurfaceMaterial,
    "preview",
  );
  this.surfacePreviewPass = 0;
  this.surfacePreviewPassesMs = 0;
  this.surfacePreviewJob = this.newSurfacePreviewJob(w, h, previewPrior);
  // Inherit whatever the superseded job (or an abandoned settle — one
  // GL queue, whichever target owned it) still has executing:
  // the refill ceiling then sees the real queue instead of stacking
  // another probe behind the backlog, and the first fence batch
  // attributes over backlog + own pixels.
  this.adoptStripBacklog(this.surfacePreviewJob);
}

/** A strip job for the preview pass {@link surfacePreviewPass} names, its
 * opacity state installed. */
export function newSurfacePreviewJob(
  this: SurfaceScene,
  width: number,
  height: number,
  priorMsPerPx: number | null,
): SurfaceStripJob {
  this.installSurfaceOpacityState(
    this.surfacePreviewStates,
    this.surfacePreviewPass,
  );
  return this.newStripJob(
    createStripPlanner(height, width, {
      targetMs: SURFACE_PREVIEW_STRIP_TARGET_MS,
      priorMsPerPx,
      worstMsPerPx: this.surfaceStripWorstMsPerPx(),
      maxStripPixels: this.surfaceLightingStripCap(),
    }),
    priorMsPerPx,
    SURFACE_PREVIEW_PRESENT_MS,
  );
}

/**
 * Blend the preview pass just traced into the mean of the ones before it,
 * and once the round is whole put the mean back in the preview target, so
 * every later reader (the present, the settle's seed, a background edit's
 * recomposite) finds one ordinary frame there. True when it is whole.
 */
export function mixSurfacePreviewPass(this: SurfaceScene): boolean {
  const target = this.surfacePreviewTarget;
  const states = this.surfacePreviewStates;
  const { type } = target.texture;
  let mix = this.surfaceOpacityMix;
  if (mix && mix.mean.texture.type !== type) {
    mix.mean.dispose();
    mix.back.dispose();
    mix.material.dispose();
    mix.quad.dispose();
    mix = null;
  }
  if (!mix) {
    const buffer = (): THREE.WebGLRenderTarget =>
      new THREE.WebGLRenderTarget(target.width, target.height, {
        count: 2,
        type,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
      });
    const material = createSurfaceOpacityMixMaterial(this.host.backdropTexture);
    mix = {
      material,
      quad: new FullScreenQuad(material),
      mean: buffer(),
      back: buffer(),
    };
    this.surfaceOpacityMix = mix;
  }
  sizeTarget(mix.mean, target.width, target.height);
  sizeTarget(mix.back, target.width, target.height);
  const u = mix.material.uniforms;
  const { mean, back } = mix;
  const draw = (
    pass: THREE.WebGLRenderTarget,
    into: THREE.WebGLRenderTarget,
    share: number,
    takeDepth: boolean,
  ): void => {
    const other = into === mean ? back : mean;
    u.uPass.value = pass.texture;
    u.uPassLayer.value = pass.textures[1];
    u.uMean.value = other.texture;
    u.uMeanLayer.value = other.textures[1];
    u.uShare.value = share;
    u.uTakeDepth.value = takeDepth ? 1 : 0;
    this.host.renderer.setRenderTarget(into);
    this.surfaceOpacityMix!.quad.render(this.host.renderer);
    this.host.renderer.setRenderTarget(null);
  };
  const at = this.surfacePreviewPass;
  const state = states[at];
  let before = 0;
  for (let i = 0; i < at; i++) before += states[i].weight;
  draw(
    target,
    back,
    at === 0 ? 1 : state.weight / (before + state.weight),
    state.leads,
  );
  mix.mean = back;
  mix.back = mean;
  if (at + 1 < states.length) return false;
  // Nothing reads the target while it is written: the pass samplers point
  // at the mean.
  draw(back, target, 1, true);
  return true;
}

/**
 * Advance the in-flight preview job — light systems complete right here
 * in the pump's sync-collapse regime, heavy ones ride the pipelined
 * queue — and repaint the canvas on its present-on-drain cadence. On
 * completion the job's accumulated GPU-busy cost feeds the governor
 * and true is returned (no-op true when no job is running).
 * However expensive the pose, the job runs to COMPLETION — the standing
 * no-automatic-give-up verdict: an automatic give-up (bail, sub-floor
 * rung, or spend/prediction truncation — two shipped rounds of the
 * latter each clipped a completable heavy-lens preview) decides for
 * the user what only the user can weigh, so the mode instead
 * discloses {@link surfaceRenderProgress} and leaves the wait/move
 * decision to them. Every submission stays strip-bounded and the
 * partial presents keep the grind visible and interruptible.
 */
export function stepSurfacePreview(this: SurfaceScene): boolean {
  // A faded system's passes run back to back while they fit this call: a
  // drag re-arms every frame, and one pass per frame would never finish a
  // round.
  for (;;) {
    const step = this.stepSurfacePreviewPass();
    if (step !== "next-pass") return step === "done";
  }
}

export function stepSurfacePreviewPass(
  this: SurfaceScene,
): "done" | "running" | "next-pass" {
  const job = this.surfacePreviewJob;
  if (!job) return "done";
  const { done, present, lost } = this.pumpStrips(
    job,
    this.surfacePreviewTarget,
    SURFACE_STRIP_QUEUE_MS,
  );
  if (lost) {
    // The context died under the preview: nothing this job drew landed.
    // The trace is not cost evidence and the target is not a picture —
    // stop here; the settle path owns the user-facing disclosure (see
    // stepSurfaceSettle).
    this.surfacePreviewJob = null;
    this.retireStripJob(job, "superseded");
    return "done";
  }
  if (done) {
    this.surfacePreviewJob = null;
    this.retireStripJob(job, "completed");
    const { width, height } = this.surfacePreviewTarget;
    // Per-pixel cost of the completed trace: primes the settle job's
    // probe prediction (beginSurfaceSettle) so ITS first strip can
    // fence-pace instead of blocking for seconds on the devices this
    // matters for.
    const measured = job.spentMs / Math.max(1, width * height);
    this.costs.observePreview(measured);
    this.surfacePreviewPassesMs += job.spentMs;
    if (this.surfacePreviewStates.length > 1 && !this.mixSurfacePreviewPass()) {
      this.surfacePreviewPass += 1;
      this.surfacePreviewJob = this.newSurfacePreviewJob(
        width,
        height,
        this.costs.previewMs,
      );
      return "next-pass";
    }
    this.surfacePreviewGovernor.sample(this.surfacePreviewPassesMs);
    if (SURFPERF) {
      console.log(
        `[surfperf] preview complete ${String(width)}x${String(height)}` +
          ` spentMs=${job.spentMs.toFixed(1)}` +
          ` pxCost=${measured.toFixed(4)}` +
          ` worstSeen=${job.planner.observedWorstMsPerPx.toFixed(3)}` +
          // The two-term cost model, so a field run can tell a
          // fixed-cost-dominated frame from an expensive one: an
          // intercept past the tier target is the regime the sizer
          // switches branches in.
          ` fixedMs=${job.planner.cost.interceptMs.toFixed(1)}` +
          ` marginal=${job.planner.cost.marginalMsPerPx.toFixed(4)}`,
      );
    }
  }
  // Present on the pump's drain gaps (and on completion): the blit
  // rides the same GL queue as the strips, so presenting mid-queue
  // would stall the page's own frames behind the queued trace work.
  // A later pass of a faded preview is no picture of its own.
  if (done || (present && this.surfacePreviewPass === 0)) {
    this.blitSurface(
      this.surfacePreviewTarget.texture,
      null,
      this.surfacePreviewTarget.textures[1],
      this.surfacePreviewBackground,
    );
  }
  return done ? "done" : "running";
}

/** Discard the in-flight preview job (a full-tier trace or a session
 * exit supersedes it). No governor sample: the discard is not evidence
 * about trace cost. Its in-flight fences pool for the next job to arm
 * — the entry points that must not inherit flush the pool
 * themselves. */
export function abandonSurfacePreview(this: SurfaceScene): void {
  this.poolStripBacklog(this.surfacePreviewJob);
  this.surfacePreviewJob = null;
}

/** Whether a preview job is mid-flight (surface-frames.ts steps it and
 * holds the settle job off until it completes). */
export function surfacePreviewActive(this: SurfaceScene): boolean {
  return this.surfacePreviewJob !== null;
}

/** Honest coverage of the in-flight surface trace, for the panel's
 * progress row (the standing verdict: the mode never gives up on a
 * frame — it reports progress and the USER decides whether the pose
 * is worth the wait). Traced-and-measured pixels over the job's
 * total: the preview job when one is mid-flight, else the settle
 * job, else null (nothing grinding — settled, superseded, or not in
 * surface mode). No time predictions here by design: two shipped
 * rounds of prediction-driven truncation each misjudged a
 * completable preview; a moving percent lets the user
 * read the rate themselves. */
export function surfaceRenderProgress(this: SurfaceScene): {
  phase: "preview" | "settle";
  fraction: number;
  /** Which supersampling pass is tracing, 1-based, and how
   * many the sequence wants. Always 1/1 for a preview and for every
   * single-pass settle, so a caller that ignores them reads exactly what
   * it read before. */
  sample: number;
  samples: number;
} | null {
  const preview = this.surfacePreviewJob;
  if (preview) {
    return {
      phase: "preview",
      fraction:
        (this.surfacePreviewPass + stripJobCoverage(preview)) /
        this.surfacePreviewStates.length,
      sample: 1,
      samples: 1,
    };
  }
  const settle = this.surfaceStripJob;
  if (settle) {
    // Coverage spans the WHOLE sequence, so the row's percentage stays
    // monotone across the passes instead of resetting to 0% eight times
    // (the compute arm's `done`/`total` convention).
    const samples = this.samples.total;
    return {
      phase: "settle",
      fraction:
        (this.samples.index + stripJobCoverage(settle)) / Math.max(1, samples),
      // Passes that only blend opacity states smooth no edges.
      sample: this.samples.jittered
        ? Math.min(samples, this.samples.index + 1)
        : 1,
      samples,
    };
  }
  return null;
}

/** `?stripdiag` snapshots host-side state only. Fence results come from
 * the pump's existing polls; reading this must never query or submit GL
 * work, since either could repair the stalled queue being investigated. */
export function surfaceStripDiagnostics(
  this: SurfaceScene,
): SurfaceStripDiagnostics | null {
  if (!STRIP_DIAGNOSTICS) return null;
  const nowMs = performance.now();
  const backlog = this.surfaceStripBacklog;
  return {
    nowMs,
    sampleIndex: this.samples.index,
    sampleTotal: this.samples.total,
    captureFlight: this.surfaceCaptureFlight,
    preview: stripJobSnapshot(
      this.surfacePreviewJob,
      this.surfacePreviewTarget,
      nowMs,
    ),
    settle: stripJobSnapshot(this.surfaceStripJob, this.samples.target, nowMs),
    backlog: backlog
      ? {
          count: backlog.entries.length,
          px: backlog.px,
          busyMark: backlog.busyMark,
          predictedMs: backlog.predictedMs,
        }
      : null,
  };
}
