import {
  stripJobCoverage,
  presentBetweenBatches,
} from "./surface-scene-policy";
/** The single fenced strip pump used by previews, settles and both capture drains. */
import * as THREE from "three";
import {
  surfaceLightingAmbientLevel,
  surfaceLightingRuntime,
} from "../fractal/surface-lighting";
import { installSurfaceLightingUniforms } from "./surface-lighting-material";
import {
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../fractal/background-shape";

import {
  sphereInversionHitFloor,
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
  SURFACE_PREVIEW_AO_TAPS,
  SURFACE_PREVIEW_HIT_FLOOR,
  SURFACE_PREVIEW_MARCH_STEPS,
  SURFACE_PREVIEW_SHADOW_STEPS,
} from "./surface-material";
import { previewMaxDepth, type RenderTier } from "./render-tier";
import { type Strip } from "./strip-planner";
import {
  surfaceMaterialsNeedAo,
  surfaceMaterialsNeedShadow,
} from "../fractal/surface-material-wire";
import { type TraceBackgroundReference } from "../fractal/surface-background-layer";
import type { SurfaceDrainOutcome, SurfaceStripJob } from "./surface-scene-job";
import {
  SURFACE_STRIP_QUEUE_MS,
  SURFACE_STRIP_MAX_SUBMITS_PER_PUMP,
  SURFACE_STRIP_FENCE_GROUP_MS,
  SURFACE_STRIP_FENCE_GROUP_MAX,
  SURFACE_STRIP_SYNC_TAX_MS,
  SURFACE_STRIP_SYNC_ESCAPE_MS,
  SURFACE_STRIP_QUEUE_WORST_MS,
  nextDrainTick,
  SYNC_PIXEL,
  SURFPERF,
  SURFPERF_HEAVY_STRIP_MS,
} from "./surface-scene-job";
import type { SurfaceScene } from "./surface-scene";

/**
 * Camera + per-tier quality uniforms on the ACTIVE surface material, for
 * a trace whose buffer is `height` pixels tall. `acceptHeight` is the
 * height of the FULL-RESOLUTION frame this trace stands in for (the
 * settle/capture buffer): hit acceptance derives its epsilon from THAT,
 * tier-independently, so a preview can never accept a hit the settle frame
 * would reject (the fold-phantom fix; see uAcceptPixelEps's doc in
 * surface-material.ts). The tier knobs are all tracer-side (march/shadow/AO
 * budgets, hit floor, depth clamp — plain uniform writes); the
 * oracle-mirrored DE bodies never change.
 */
export function setSurfaceFrameUniforms(
  this: SurfaceScene,
  tier: RenderTier,
  height: number,
  acceptHeight: number,
): TraceBackgroundReference {
  this.host.camera.updateMatrixWorld();
  const u = this.activeSurfaceMaterial.uniforms;
  const background = this.surfaceTraceBackground(
    this.host.viewportWidth,
    this.host.viewportHeight,
  );
  (u.uBgTop.value as THREE.Vector3).set(...background.stops.top);
  (u.uBgBottom.value as THREE.Vector3).set(...background.stops.bottom);
  u.uBgShape.value = backgroundShapeCode(background.shape.kind);
  (u.uBgCenter.value as THREE.Vector2).set(
    ...(background.shape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER),
  );
  (u.uBgScale.value as THREE.Vector2).set(
    ...(background.shape.scale ?? [1, 1]),
  );
  (u.uCamPos.value as THREE.Vector3).copy(this.host.camera.position);
  const focus = this.surfaceFocusPlane();
  (u.uFocusPlane.value as THREE.Vector4).set(
    focus.forward.x,
    focus.forward.y,
    focus.forward.z,
    focus.depth,
  );
  (u.uInvProjView.value as THREE.Matrix4)
    .multiplyMatrices(
      this.host.camera.projectionMatrix,
      this.host.camera.matrixWorldInverse,
    )
    .invert();
  const angularPerPixel = 2 * Math.tan((this.host.camera.fov * Math.PI) / 360);
  u.uPixelEps.value = angularPerPixel / Math.max(height, 1);
  u.uAcceptPixelEps.value = angularPerPixel / Math.max(acceptHeight, 1);
  // Every freshly armed job aims at the pixel CENTRE. This is
  // the ONE funnel each of them goes through, so resetting here is what
  // makes an abandoned supersampling pass unable to leak its jitter into
  // the preview, thumbnail or export that follows — and what keeps every
  // single-pass trace value-identical to the pre-supersampling one. Only
  // {@link armSurfaceSamplePass} sets it otherwise, and only after this
  // has run for the sequence's first pass.
  (u.uPixelJitter.value as THREE.Vector4).set(0, 0, 0, 0);
  const preview = tier === "preview";
  const lighting = this.surfaceComputeParams?.lighting;
  this.surfaceLightingFrameRuntime = lighting
    ? surfaceLightingRuntime({
        dimension: this.activeSurfaceMaterial === this.surfaceMaterial4 ? 4 : 3,
        boundingRadius: this.surfaceLightingBoundRadius,
      })
    : undefined;
  installSurfaceLightingUniforms(
    this.activeSurfaceMaterial,
    lighting,
    this.surfaceLightingFrameRuntime,
  );
  this.surfaceLightingBackgroundTexture?.dispose();
  this.surfaceLightingBackgroundTexture = null;
  if (lighting && background.image) {
    const image = background.image;
    const texture = new THREE.DataTexture(
      new Uint8Array(image.rgba),
      image.width,
      image.height,
    );
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.flipY = true;
    texture.needsUpdate = true;
    this.surfaceLightingBackgroundTexture = texture;
  }
  u.uCinematicBackground.value =
    this.surfaceLightingBackgroundTexture ?? this.host.backdropTexture;
  u.uCinematicBackgroundOn.value = this.surfaceLightingBackgroundTexture
    ? 1
    : 0;
  // Derived per frame, never cached: the clamp depends on BOTH the
  // active DE's own full depth and the live governor rung, and the two
  // change independently. A finer rung resolves smaller
  // pixels, so it must trace deeper or its unresolved core becomes a
  // visible blob — see previewMaxDepth.
  u.uMaxDepth.value = Math.max(
    this.surfaceMinimumDepth,
    preview
      ? previewMaxDepth(
          this.surfaceFullMaxDepth,
          this.surfacePreviewGovernor.scale,
        )
      : this.surfaceFullMaxDepth,
  );
  u.uMarchSteps.value = preview
    ? SURFACE_PREVIEW_MARCH_STEPS
    : SURFACE_FULL_MARCH_STEPS;
  u.uShadowSteps.value =
    this.surfaceGroundPlaneOn ||
    surfaceMaterialsNeedShadow(
      this.surfaceComputeParams?.ambient ?? 0,
      this.surfaceMaterials,
    )
      ? preview
        ? SURFACE_PREVIEW_SHADOW_STEPS
        : SURFACE_FULL_SHADOW_STEPS
      : 0;
  const aoLighting = this.surfaceComputeParams?.lighting;
  u.uAoTaps.value =
    this.surfaceGroundPlaneOn ||
    surfaceMaterialsNeedAo(
      aoLighting
        ? surfaceLightingAmbientLevel(aoLighting)
        : (this.surfaceComputeParams?.ambient ?? 0),
      this.surfaceMaterials,
    )
      ? preview
        ? SURFACE_PREVIEW_AO_TAPS
        : SURFACE_FULL_AO_TAPS
      : 0;
  const hitFloor = preview
    ? SURFACE_PREVIEW_HIT_FLOOR
    : this.surfaceFullHitFloor();
  // The sphere-inversion arm subtracts an absolute f32 slack from its
  // bound, so acceptance may never fall below it (the WGSL packer's clamp,
  // sphereInversionHitFloor): the zoom floor that implies is the family's.
  u.uHitFloor.value =
    this.activeSurfaceMaterial.defines.SURFACE_SPHERE_INVERSION === 1
      ? sphereInversionHitFloor(hitFloor, u.uBoundingRadius.value as number)
      : hitFloor;
  return background;
}

/**
 * Advance the in-flight settle job through {@link pumpStrips} —
 * pipelined fenced strips against the given queue budget (see
 * pumpStrips' doc for the regimes and why fences and readbacks bound
 * every submission where `gl.finish()` could not; the capture drains
 * pump the same way from their own loops, {@link drainStripsSync}).
 * Disarms the job when all pixels are traced.
 */
export function renderSurfaceStrips(
  this: SurfaceScene,
  queueBudgetMs: number,
): {
  done: boolean;
  present: boolean;
  lost: boolean;
} {
  const job = this.surfaceStripJob;
  if (!job) return { done: true, present: false, lost: false };
  const result = this.pumpStrips(job, this.surfaceSettleTarget, queueBudgetMs);
  // The pump's own gate aborts BEFORE the strips, but a sync-collapse
  // job completes inside the single pump call that would have caught a
  // mid-call loss — so the completion path re-checks before publishing
  // anything (the census readback has its own guard; this keeps the
  // disclosure latch in step with it).
  const lost =
    result.lost ||
    (this.host.renderer.getContext() as WebGL2RenderingContext).isContextLost();
  if (lost) {
    return { ...result, lost: true };
  }
  const done = result.done;
  if (done) {
    this.retireStripJob(job, "completed");
    // The completed settle's whole-frame cost is the capture
    // predictor's best evidence — same tier, same pose;
    // it dies with the pose in abandonSurfaceSettle.
    this.surfaceFullPxCostMs = job.spentMs / Math.max(1, job.planner.totalPx);
    if (SURFPERF) {
      const t = this.surfaceSettleTarget;
      console.log(
        `[surfperf] settle complete ${t.width}x${t.height}` +
          ` spentMs=${job.spentMs.toFixed(1)}` +
          ` wall=${(performance.now() - job.stat.t0).toFixed(0)}` +
          ` strips=${job.stat.strips} polls=${job.stat.polls}` +
          ` calls=${job.stat.calls} presents=${job.stat.presents}`,
      );
    }
    this.surfaceStripJob = null;
  }
  return result;
}

/**
 * The shared strip pump under both the settle job and the preview job — the
 * bounded-submission answer to the kernel-confirmed i915 preemption hang:
 * collect completed strips, submit new ones, report completion and when the
 * caller should present. THE cost model this pump exists for, measured on
 * Mesa/Iris: a forced-completion readback costs ~10-25ms REGARDLESS of
 * strip size, so per-strip joins multiply that floor by the planner's strip
 * count — the capped fold frames that keep submissions watchdog-safe plan
 * THOUSANDS of strips, and joining each one turned a measured ~2s of GPU
 * into ~55s of drains where main's ~50 uncapped strips paid ~1s. Fences
 * amortize the floor to ~50us/strip; the caps become free.
 *
 * EVERY surface trace runs through this pump: the live preview and settle
 * one budget per rAF, the capture and offline drains in their own loops
 * (they used to join every strip themselves, which is the same
 * multiplication in export clothing). The drains differ from the live
 * callers in exactly two ways: how they WAIT between pump calls (a
 * blocking {@link joinStripQueue} for the synchronous one, a hand-back for
 * the yielding one) and that they never present.
 *
 * Two regimes:
 *
 * - SYNC COLLAPSE (`msPerPxEstimate` null — affine-cheap systems, no
 *   cost prior): render strips and join each with the forced-completion
 *   readback in a tight loop, exactly the legacy single-call behavior —
 *   a light preview/settle completes right here in a handful of strips,
 *   and the few drains are cheaper than a frame of fence latency. A
 *   strip measuring past {@link SURFACE_STRIP_SYNC_ESCAPE_MS} is the
 *   "not actually light" signal: its measurement seeds the estimate and
 *   every later call runs pipelined.
 * - PIPELINED (estimate known — fold-class priors or any measured
 *   system): every strip goes out as its own flushed draw group closed
 *   by a fence, ~{@link SURFACE_STRIP_QUEUE_MS} of PREDICTED work rides
 *   in flight, and the pump NEVER blocks. Completed fences are measured
 *   in batches per poll ({@link collectStripFences} — the busy wall since
 *   the queue last had work, attributed across the batch's pixels; poll
 *   timestamps quantize to the caller's clock, so cheap batches read
 *   high, which only over-queues cheap regions, and at saturation, where
 *   pricing matters, it is accurate). Each batch is reported to the
 *   planner at the width it was measured at, where the two-term cost
 *   model attributes it — the sizing call itself passes NO
 *   measurement, since re-quoting a batch average at one strip's width
 *   is what drove the old sizer to 1px strips. The estimate still
 *   spikes the moment a batch lands in an expensive band, emptying the
 *   refill behind it. The
 *   estimate is also one whole batch BEHIND reality, and fold frames
 *   are 100-1000x bimodal — so the refill ALSO prices the queue at the
 *   job's queue price, raised live by the planner's ratcheted
 *   observations ({@link SURFACE_STRIP_QUEUE_WORST_MS}): an
 *   est-lagged cost-band entry used to ride the queue as whole seconds
 *   of unpredicted work (measured 16-22s groups in the stale-evidence
 *   incident, ~3s main-thread stalls once per crease
 *   pixel) that everything touching the GL stream then stalled behind;
 *   queue-pricing bounds that exposure at ~one worst-capped strip
 *   beyond the strip executing, while the evidence-relaxed price keeps
 *   the bound above the est-priced budget on measured-cheap systems
 *   (so the fast paths never feel it).
 *   PRESENT-ON-DRAIN: canvas blits ride the same GL queue as strips, so
 *   presenting behind a deep queue would stall the page's own frames
 *   (the first pipelined cut measured multi-second rAF beats) — instead,
 *   every `presentIntervalMs` the pump stops refilling, lets the queue
 *   drain, and tells the caller to present into the gap. Each present
 *   owes one refill (`refillOwed`), so a caller ticking slower than the
 *   interval alternates present/refill instead of presenting forever.
 */
export function pumpStrips(
  this: SurfaceScene,
  job: SurfaceStripJob,
  target: THREE.WebGLRenderTarget,
  queueBudgetMs: number,
): { done: boolean; present: boolean; lost: boolean } {
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  const diagnostic = job.diagnostic;
  if (gl.isContextLost()) {
    // The GL context died mid-frame — a driver reset, or a software
    // rasterizer's device loss (measured on SwiftShader: a balloon
    // session's context dies between the preview and the settle). THREE's
    // render() no-ops every draw against a lost context and the pump's
    // own fences and readbacks "succeed" instantly, so without this gate
    // the pump grinds the whole planned strip sequence to "completion"
    // against a dead context, the settle latch fires, and the census
    // reads the CLEARED target as an honest-looking 100% miss the app
    // then presents and discloses. Abort instead; the caller owns the
    // user-facing disclosure, and this frame publishes no cost evidence
    // (a dead context's timings are garbage in both directions).
    this.retireStripJob(job, "superseded");
    if (this.surfaceStripJob === job) this.surfaceStripJob = null;
    if (this.surfacePreviewJob === job) this.surfacePreviewJob = null;
    if (diagnostic) {
      diagnostic.lastExitReason = "context-lost";
      diagnostic.lastPumpExitAt = performance.now();
    }
    return { done: true, present: false, lost: true };
  }
  if (diagnostic) {
    diagnostic.lastPumpAt = performance.now();
    diagnostic.lastQueueBudgetMs = queueBudgetMs;
    diagnostic.lastExitReason = "pumping";
  }
  if (job.presentDue === 0) {
    job.presentDue = performance.now() + job.presentIntervalMs;
    job.stat.t0 = performance.now();
  }
  job.stat.calls += 1;
  // Sync collapse only with an EMPTY queue: a no-prior job that
  // adopted a backlog must poll the inherited fences out
  // first — a forced-completion join here would block the main thread
  // behind the whole backlog and attribute it to one strip. The first
  // completed batch below seeds the estimate, and the job continues
  // pipelined.
  if (job.msPerPxEstimate === null && job.inFlight.length === 0) {
    const escaped = this.collapseStripsSync(job, target);
    if (!escaped) {
      if (diagnostic) {
        diagnostic.lastExitReason = "sync-complete";
        diagnostic.lastPumpExitAt = performance.now();
      }
      return { done: true, present: true, lost: false };
    }
  }
  // Pipelined regime: retire whatever the GPU has finished, then refill.
  this.collectStripFences(job);
  let now = performance.now();
  let present = false;
  if (presentBetweenBatches(job, now)) {
    // The queue is drained on schedule: present into the gap and let
    // the NEXT call refill — submitting first would queue the caller's
    // blit behind the fresh strips. That next call OWES the refill even
    // if it, too, arrives past `presentDue`: without the debt, ticks
    // `presentIntervalMs` or more apart (headless SwiftShader's 1 Hz
    // rAF measured it) present on every call, refill on none, and the
    // job never completes. With it, present and refill alternate at any
    // tick rate; at 60 fps a refill always lands between presents, so
    // the cadence is unchanged.
    present = true;
    job.refillOwed = true;
    job.stat.presents += 1;
    job.presentDue = now + job.presentIntervalMs;
    if (diagnostic) diagnostic.lastExitReason = "present-gap";
  } else {
    // A refill owed by the last present runs to the queue budgets below
    // even past `presentDue`; the budgets, not the clock, bound it.
    const owed = job.refillOwed;
    // Refill in FENCE GROUPS: each strip is its own flushed draw group
    // (the preemption boundary the watchdog needs), but the ~80ms sync
    // service cost is paid once per group, not per strip.
    let submits = 0;
    let groupPx = 0;
    let groupStrips = 0;
    // PRICE THE PACING ON THE MARGINAL, not on the batch
    // average. A batch's wall carries its fixed cost — the fence
    // service, and for a yielding drain one whole caller tick of poll
    // quantization — and charging that to the pixels that happened to
    // ride it collapses both lines below to a single strip on exactly
    // the frames where the fixed cost dominates, which is where a
    // pipeline is worth having (a queue one strip deep re-measures the
    // same tick against fewer pixels, which is the one-way-ratchet loop
    // seen from the caller's side). On an ordinary frame the two agree
    // within `(px + pivot)/px` and nothing moves. SAFETY IS NOT ON
    // THIS LINE: the queue's real bound is `worst()` below, priced at
    // the planner's raw ms/px ratchet and untouched.
    const est = (): number =>
      job.planner.cost.marginalMsPerPx > 0
        ? job.planner.cost.marginalMsPerPx
        : (job.msPerPxEstimate ?? 0);
    const worst = (): number =>
      Math.max(job.queueWorstMsPerPx, job.planner.observedWorstMsPerPx);
    const closeGroup = (): boolean => {
      if (groupPx === 0) return true;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        if (diagnostic) diagnostic.fenceFailures += 1;
        return false;
      }
      if (diagnostic) diagnostic.fencesCreated += 1;
      job.busyMark ??= performance.now();
      job.inFlight.push({ sync, px: groupPx, inherited: false });
      job.inFlightPx += groupPx;
      groupPx = 0;
      groupStrips = 0;
      return true;
    };
    while (
      // No refill while an adopted backlog rides unmeasured:
      // est() would read 0 and admit unbounded strips behind a queue
      // whose cost nothing has priced yet. The first completed batch
      // seeds the estimate and refill resumes. Every other path into
      // this loop carries a non-null estimate (prior-seeded, batch-
      // attributed, or the sync-collapse escape's own measurement).
      job.msPerPxEstimate !== null &&
      (now < job.presentDue || owed) &&
      submits < SURFACE_STRIP_MAX_SUBMITS_PER_PUMP &&
      (job.inFlightPx + groupPx) * est() < queueBudgetMs &&
      // Queue-priced twin of the line above: the estimate
      // lags a cost-band entry by a whole fence batch, so the queue is
      // ALSO bounded at the job's queue price raised by the planner's
      // own ratcheted observations — an empty queue always admits one
      // strip, so the degenerate case is one worst-capped strip riding
      // alone, never a stall.
      (job.inFlightPx + groupPx) * worst() < SURFACE_STRIP_QUEUE_WORST_MS
    ) {
      // NULL, NOT THE ESTIMATE: this regime measures FENCE
      // BATCHES, and {@link collectStripFences} already reports each
      // one to `planner.observe` at the width it was measured at.
      // Handing the same batch back here as
      // `estimate x lastSubmittedPx` would be a fabricated measurement
      // at a width nothing was measured at — the per-pixel-average
      // re-quotation the two-term model exists to undo — and the
      // planner would attribute it a second time. Its worst-price
      // ratchet contribution was redundant anyway: identical ms/px, and
      // the ratchet is a max.
      const strip = job.planner.next(null);
      if (!strip) break;
      this.renderStripRects(target, strip.rects);
      // The flush hands the strip to the GPU as its own submission now —
      // without it the whole group would ride one oversized submission
      // with no preemption boundaries inside it.
      gl.flush();
      if (diagnostic) diagnostic.flushes += 1;
      job.stat.strips += 1;
      groupPx += strip.px;
      groupStrips += 1;
      if (
        groupPx * est() >= SURFACE_STRIP_FENCE_GROUP_MS ||
        groupStrips >= SURFACE_STRIP_FENCE_GROUP_MAX
      ) {
        if (!closeGroup()) {
          // Dying context (fenceSync failed): join what the group has
          // with the forced-completion readback so the job still
          // terminates — correctness over smoothness.
          const t0 = performance.now();
          this.readStripCorner(gl, strip);
          const ms = performance.now() - t0;
          job.spentMs += ms;
          job.msPerPxEstimate = ms / Math.max(1, groupPx);
          job.planner.observe(ms, groupPx);
          groupPx = 0;
          groupStrips = 0;
        }
      }
      submits += 1;
      job.refillOwed = false;
      now = performance.now();
    }
    if (diagnostic) {
      diagnostic.lastExitReason = job.planner.done
        ? "planner-done"
        : job.msPerPxEstimate === null
          ? "waiting-for-price"
          : now >= job.presentDue && !owed
            ? "waiting-for-present-drain"
            : submits >= SURFACE_STRIP_MAX_SUBMITS_PER_PUMP
              ? "submit-limit"
              : !((job.inFlightPx + groupPx) * est() < queueBudgetMs)
                ? "estimate-budget"
                : "worst-budget";
    }
    if (!closeGroup()) {
      // Same dying-context degrade for a trailing open group.
      const gl2 = gl;
      gl2.readBuffer(gl2.COLOR_ATTACHMENT1);
      gl2.readPixels(0, 0, 1, 1, gl2.RGBA, gl2.UNSIGNED_BYTE, SYNC_PIXEL);
      gl2.readBuffer(gl2.COLOR_ATTACHMENT0);
      groupPx = 0;
    }
  }
  this.resetScissor(target);
  if (diagnostic) diagnostic.lastPumpExitAt = performance.now();
  return {
    done: job.planner.done && job.inFlight.length === 0,
    present,
    lost: false,
  };
}

/**
 * Retire every fence at the head of `job`'s queue that the GPU has
 * finished, attribute the busy wall since the last observation across the
 * batch, and teach the planner what it measured. The pump's first act on
 * every call — and the whole of what an aborting capture drain still owes
 * its own queue ({@link windDownStrips}).
 *
 * `assumeComplete` retires the queue WITHOUT polling it, and only
 * {@link drainStripsSync} passes it, only immediately after a
 * {@link joinStripQueue}. The second reason for it is not an
 * optimisation. The readback is a strictly stronger barrier than the
 * fences it retires — every command submitted before it has executed, so
 * every fence behind it is signaled by construction — and MEASURED, a
 * sync object's signaled state is NOT observable from a loop that never
 * returns to the event loop: `clientWaitSync(sync, 0, 0)` is a
 * client-side check against state the command buffer refreshes on the
 * page's own message loop, so a synchronous drain that polls it reads
 * TIMEOUT_EXPIRED forever. The pump then collects nothing, the queue
 * bound blocks every refill, and the drain spins on a queue the GPU
 * finished long ago — measured as a thumbnail capture going from 4.3s to
 * a >300s hang, with `spentMs` frozen at 0 so even the spend ceiling
 * could not end it. The yielding drain never meets this: its ticks ARE
 * the message loop.
 *
 * When polling, completion is in submission order (one GL queue), so the
 * first still-running fence ends the batch. Time lands in three places
 * with three different rules, all of them load-bearing:
 *
 * - `spentMs` — THIS frame's cost (the governor sample, the px-cost
 *   fields, the capture spend ceiling) — takes only the OWN-pixel share:
 *   inherited fences traced a superseded pose's frame.
 * - the estimate and the planner's ratchet take the WHOLE batch: that
 *   wall really did trace that many pixels of this system, and the
 *   ratchet is a max, so a cheap inherited batch cannot lower it.
 * - the busy MARK re-bases only when time was just attributed (or the
 *   queue drained): advancing it on a completion-less poll would silently
 *   discard the GPU-busy time since the previous poll, and both `spentMs`
 *   and the estimate would read low by exactly the discarded share.
 */
export function collectStripFences(
  this: SurfaceScene,
  job: SurfaceStripJob,
  assumeComplete = false,
): void {
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  const now = performance.now();
  let completedPx = 0;
  let completedOwnPx = 0;
  let completedCount = 0;
  while (job.inFlight.length > 0) {
    const head = job.inFlight[0];
    if (!assumeComplete) {
      const result = gl.clientWaitSync(head.sync, 0, 0);
      if (job.diagnostic) {
        job.diagnostic.fencePolls += 1;
        job.diagnostic.lastFenceResult = result;
        job.diagnostic.lastFencePollAt = now;
      }
      if (result === gl.TIMEOUT_EXPIRED) break;
    }
    // Signaled (or WAIT_FAILED on a dying context — treat as done
    // rather than polling forever): account it.
    gl.deleteSync(head.sync);
    if (job.diagnostic) job.diagnostic.fencesRetired += 1;
    job.inFlight.shift();
    job.inFlightPx -= head.px;
    if (head.inherited) {
      job.inheritedPx -= head.px;
    } else {
      completedOwnPx += head.px;
    }
    completedPx += head.px;
    completedCount += 1;
  }
  if (completedCount > 0) {
    const busyMs = now - (job.busyMark ?? now);
    job.spentMs += busyMs * (completedOwnPx / completedPx);
    // MARGINAL px rate: subtract the fixed sync tax the batch's fence
    // observation cost, floored at 5% of the raw figure so a cheap
    // stack cannot drive the estimate to zero.
    const marginalMs = Math.max(
      busyMs - SURFACE_STRIP_SYNC_TAX_MS,
      busyMs * 0.05,
    );
    job.msPerPxEstimate = marginalMs / Math.max(1, completedPx);
    // Report at measurement time: the `prevMs` door on
    // next() never hears about a job's LAST batch — which is exactly
    // the batch that discovers the expensive band on frames traced
    // top-down toward the surface.
    job.planner.observe(marginalMs, completedPx);
    job.stat.polls += 1;
    if (SURFPERF && busyMs > SURFPERF_HEAVY_STRIP_MS) {
      console.log(
        `[surfperf] heavy batch px=${completedPx}` +
          ` strips=${completedCount} ms=${busyMs.toFixed(0)}`,
      );
    }
  }
  if (completedCount > 0 || job.inFlight.length === 0) {
    job.busyMark = job.inFlight.length > 0 ? now : null;
  }
}

/** The sync-collapse regime of {@link pumpStrips}: serial strips with
 * forced-completion joins, the legacy whole-job-in-one-call behavior
 * for systems with no cost prior. Returns true when a strip measured
 * past {@link SURFACE_STRIP_SYNC_ESCAPE_MS} — the caller then continues
 * pipelined with the measurement as its seed estimate — false when the
 * job completed here. */
export function collapseStripsSync(
  this: SurfaceScene,
  job: SurfaceStripJob,
  target: THREE.WebGLRenderTarget,
): boolean {
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  let lastMs: number | null = null;
  let strip = job.planner.next(lastMs);
  while (strip) {
    this.renderStripRects(target, strip.rects);
    if (job.diagnostic) job.diagnostic.syncStrips += 1;
    const t0 = performance.now();
    this.readStripCorner(gl, strip);
    lastMs = performance.now() - t0;
    job.spentMs += lastMs;
    // Measurement-time report: the final strip's — and an
    // escaping strip's — measurement never reaches next().
    job.planner.observe(lastMs, strip.px);
    if (SURFPERF && lastMs > SURFPERF_HEAVY_STRIP_MS) {
      console.log(
        `[surfperf] heavy strip px=${strip.px} ms=${lastMs.toFixed(0)}`,
      );
    }
    if (lastMs > SURFACE_STRIP_SYNC_ESCAPE_MS) {
      job.msPerPxEstimate =
        Math.max(lastMs - SURFACE_STRIP_SYNC_TAX_MS, lastMs * 0.05) /
        Math.max(1, strip.px);
      this.resetScissor(target);
      return true;
    }
    strip = job.planner.next(lastMs);
  }
  this.resetScissor(target);
  return false;
}

/**
 * The capture/offline drain ({@link renderSurface}'s full tier calls
 * this): run the job to completion right here, through the same
 * {@link pumpStrips} the live settle rides — pipelined fence groups, not
 * the per-strip forced-completion joins this drain used to pay.
 * The old shape bought exact per-strip measurements at one
 * ~{@link SURFACE_STRIP_SYNC_TAX_MS} sync point PER STRIP, and a capped
 * frame plans hundreds to thousands of them: measured on SwiftShader at
 * 1280x720, a Save-PNG of a pose the live settle finished in 19s had
 * covered ~37% when it hit the 60s spend ceiling. Now the queue carries
 * the frame and a synchronous caller pays ONE sync point per queueful
 * ({@link joinStripQueue}) — the wait it has instead of a yield.
 *
 * Tolerate is not "forever": a monster fold pose prices a frame
 * in hours of frozen tab, and THIS drain really does freeze it — its
 * callers have no modal, no percentage and no Cancel — so past
 * `spendCeilingMs` ({@link SURFACE_CAPTURE_SPEND_CEILING_MS}) of measured
 * spend it gives up and returns false, and the caller surfaces the
 * refusal. The yielding drain, which has all three, is bounded by the
 * user instead. Giving up winds the queue down first (see
 * {@link windDownStrips} for why the fences cannot simply be left
 * behind).
 */
export function drainStripsSync(
  this: SurfaceScene,
  job: SurfaceStripJob,
  target: THREE.WebGLRenderTarget,
  spendCeilingMs: number,
): "done" | "ceiling" | "context-lost" {
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  for (;;) {
    const pumped = this.pumpStrips(job, target, SURFACE_STRIP_QUEUE_MS);
    if (pumped.lost || gl.isContextLost()) {
      // The context died under the synchronous capture: the drain's
      // remaining queuefuls are no-ops and the target is empty. Fail the
      // capture as the spend-ceiling path does (the offline exporter fails
      // the run; the thumbnail falls back to the explorer render), but say
      // so: reported as the ceiling, a lost context read "Surface frame
      // passed 0s of GPU time", blaming cost for a dead GPU.
      return "context-lost";
    }
    if (pumped.done) {
      return "done";
    }
    const abort = job.spentMs > spendCeilingMs;
    // The pump has queued everything the budget admits, so nothing can
    // advance until the GPU catches up: block on the queue rather than
    // spin. The retire that follows must NOT poll the fences the join
    // just made moot — a loop that never reaches the message loop cannot
    // observe a sync object signal (see collectStripFences) — so it is
    // also the whole of the abort path's wind-down.
    this.joinStripQueue(gl, target);
    this.collectStripFences(job, true);
    if (abort) return "ceiling";
  }
}

/**
 * {@link drainStripsSync}, yielding: the same pump, the same
 * fence groups, the same spend backstop — but between pump calls it hands
 * the main thread back ({@link nextDrainTick}) instead of blocking on a
 * join, so the export modal can paint its coverage and its Cancel button
 * can actually be clicked. Without this the modal would open on an
 * already frozen tab and read as a hang: worse than no modal at all.
 *
 * The hand-back is safe precisely here: every strip's measurement is
 * already folded into the job and the planner, the scissor state is
 * unwound by each pump call and re-established by the next, and the
 * queue's fences are POLLED, never waited on. What it does NOT survive is
 * another writer: the caller must fence the live tier off for the
 * duration ({@link surfaceCaptureBusy}), or a preview tick would clobber
 * the frozen full-tier uniforms and a settle would re-size the target
 * being drained. The app does exactly that — for the tracing arms
 * (`SurfaceFrames.captureHeld`), and for the two uniform writers that used to
 * sit outside the guard: a live 4D view push, which would have split an
 * exported frame across two hyperplanes, and a late grid upload.
 *
 * The main thread never blocks on GPU work at all, so
 * responsiveness no longer bottoms out at one strip's cost (the planner
 * caps a strip at `STRIP_WORST_CASE_CAP_MS` of predicted GPU, and on a
 * monster fold pose single crease pixels have measured 1.7-3.1s): a
 * cancel is observed within a tick even while such a strip executes.
 * What a cancel still waits for is the queue it already submitted.
 *
 * There is no spend ceiling here. This drain runs exactly as
 * long as the user lets it: `cancelled` is the stop, `onProgress` is the
 * basis they stop on, and an abort the app decided for itself would be
 * the same patience-guessing the preview tier already reverted — and
 * worse timed, since it would arrive after a minute of watching a
 * percentage climb. {@link drainStripsSync} keeps its ceiling: its
 * callers have neither a percentage nor a Cancel.
 */
export async function drainStripsAsync(
  this: SurfaceScene,
  job: SurfaceStripJob,
  target: THREE.WebGLRenderTarget,
  hooks: {
    onProgress?: (fraction: number) => void;
    cancelled?: () => boolean;
  },
): Promise<SurfaceDrainOutcome> {
  for (;;) {
    const pumped = this.pumpStrips(job, target, SURFACE_STRIP_QUEUE_MS);
    if (pumped.lost) {
      // The context died under the capture: the export-scale target
      // holds nothing this session drew, so there is no picture to
      // deliver and no point grinding the remaining queuefuls against a
      // dead context. finishSurfaceFullFrame drops the evidence and the
      // capture surfaces the failure to its caller.
      return "context-lost";
    }
    if (pumped.done) {
      return "done";
    }
    hooks.onProgress?.(stripJobCoverage(job));
    await nextDrainTick();
    if (hooks.cancelled?.() === true) {
      return this.windDownStrips(job, "cancelled");
    }
  }
}

/**
 * Let an abandoned capture's already-submitted strips finish before the
 * drain returns. The queued GPU work cannot be recalled, and an
 * export's leftovers are the last thing the live tier should inherit: the
 * strips write the EXPORT-SIZED settle target, which the next settle
 * re-sizes (reallocating texture and framebuffer) the moment it takes the
 * pane back — defined behaviour in GL, but not a queue worth leaving
 * outstanding for a live job to price, attribute and draw behind.
 * Attribution is the sharper half: the fences are THIS frame's, so
 * collecting them here charges their wall to the frame that submitted
 * them rather than to whichever live job observes the queue next
 * (the pooled-fence contamination, one queueful of it).
 *
 * The wait costs the queue's own remaining time, with the main thread
 * free throughout. That is what a cancel waits for, and it is not free:
 * the refill admitted {@link SURFACE_STRIP_QUEUE_WORST_MS} of work priced
 * at the job's QUEUE price (the typical-cost class floor), so a
 * queue that entered an expensive band before the planner's ratchet
 * caught it can hold several worst-capped strips — low seconds on the
 * measured transition class, the same order the per-strip drain's cancel
 * already cost while a crease strip joined. Once the ratchet has seen the
 * band the queue pins to ~one strip and a cancel is near-instant.
 */
export async function windDownStrips(
  this: SurfaceScene,
  job: SurfaceStripJob,
  outcome: SurfaceDrainOutcome,
): Promise<SurfaceDrainOutcome> {
  while (job.inFlight.length > 0) {
    await nextDrainTick();
    this.collectStripFences(job);
  }
  return outcome;
}

/** Block until every strip the pump has submitted has executed: a 1x1
 * readback from the target they wrote is a data dependency the whole GL
 * queue must clear first (`gl.finish()` returns early on some
 * command-buffer paths — see {@link readStripCorner}). The synchronous
 * drain's wait, paid once per QUEUEFUL where that drain used to pay the
 * same ~{@link SURFACE_STRIP_SYNC_TAX_MS} once per STRIP. */
export function joinStripQueue(
  this: SurfaceScene,
  gl: WebGL2RenderingContext,
  target: THREE.WebGLRenderTarget,
): void {
  this.host.renderer.setRenderTarget(target);
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, SYNC_PIXEL);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  this.host.renderer.setRenderTarget(null);
}

/** Render one strip's 1-3 scissor rects (sub-row strips are what let
 * the planner bound fold submissions below one row's cost).
 * All of a strip's rects belong to ONE submission — the bounded
 * quantity is the strip's pixel count, which the planner sized. */
export function renderStripRects(
  this: SurfaceScene,
  target: THREE.WebGLRenderTarget,
  rects: Strip["rects"],
): void {
  target.scissorTest = true;
  for (const r of rects) {
    target.scissor.set(r.x, r.y, r.w, r.h);
    // setRenderTarget re-applies the target's scissor each call — the
    // r185 idiom for scissored render-target draws.
    this.host.renderer.setRenderTarget(target);
    this.surfaceQuad.render(this.host.renderer);
  }
}

/** Forced-completion join on a strip: read a corner of its LAST rect
 * while the target is still bound — freshly written pixels, so the read
 * is a data dependency on the whole strip (`gl.finish()` returns early
 * on some command-buffer paths; a readback cannot). */
export function readStripCorner(
  this: SurfaceScene,
  gl: WebGL2RenderingContext,
  strip: Strip,
): void {
  const last = strip.rects[strip.rects.length - 1];
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(last.x, last.y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, SYNC_PIXEL);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
}

/** Undo strip scissoring on `target` and unbind it. */
export function resetScissor(
  this: SurfaceScene,
  target: THREE.WebGLRenderTarget,
): void {
  target.scissorTest = false;
  target.scissor.set(0, 0, target.width, target.height);
  this.host.renderer.setRenderTarget(null);
}

/** Move a superseded/abandoned job's in-flight fences into
 * {@link surfaceStripBacklog} instead of deleting them — the
 * queued GPU work cannot be recalled, so the next job to arm must see
 * it (queue admission) and attribute its completion honestly (busy
 * continuity). Entries append in submission order; the pool's busyMark
 * keeps the OLDEST busy origin so no busy time is dropped between
 * jobs. A job with an empty queue pools nothing. */
export function poolStripBacklog(
  this: SurfaceScene,
  job: SurfaceStripJob | null,
): void {
  if (!job || job.inFlight.length === 0) return;
  const busyMark = job.busyMark ?? performance.now();
  const pool = (this.surfaceStripBacklog ??= {
    entries: [],
    px: 0,
    busyMark,
    predictedMs: 0,
  });
  pool.busyMark = Math.min(pool.busyMark, busyMark);
  // What this job's own estimate says its queue still owes — the clamp
  // adoption needs on a pool nobody claimed promptly. A job
  // with NO estimate can still hold fences (it adopted a backlog and was
  // superseded before a batch landed), and pricing that queue at zero
  // would hand the next adopter `busyMark = now`: a first batch measuring
  // ~0ms/px, which is the one estimate the refill's own doc calls
  // dangerous. Unpriced means unclamped — the honest bound on unknown
  // work is no bound.
  pool.predictedMs +=
    job.msPerPxEstimate === null
      ? Number.POSITIVE_INFINITY
      : job.inFlightPx * job.msPerPxEstimate;
  for (const f of job.inFlight) {
    pool.entries.push({ sync: f.sync, px: f.px });
    pool.px += f.px;
  }
  job.inFlight = [];
  job.inFlightPx = 0;
  job.inheritedPx = 0;
}

/** Adopt the pooled backlog into a freshly armed `job`: its refill
 * ceiling starts against the REAL GL queue, and its first fence batch
 * attributes the busy wall over backlog + own pixels instead of
 * charging the whole backlog to its own strips (the measured 90x
 * contamination). `spentMs` stays clean — the pump excludes the
 * inherited share (those pixels belong to a superseded pose's frame,
 * not this one's cost). */
export function adoptStripBacklog(
  this: SurfaceScene,
  job: SurfaceStripJob,
): void {
  const pool = this.surfaceStripBacklog;
  if (!pool) return;
  this.surfaceStripBacklog = null;
  job.inFlight = pool.entries.map((e) => ({ ...e, inherited: true }));
  job.inFlightPx = pool.px;
  job.inheritedPx = pool.px;
  // Busy continuity, bounded by what the pooled work could still owe:
  // the normal adoption is a frame or two after pooling, where the clamp
  // is inert; the pathological one is a pool that waited out an
  // idle stretch (a cancelled export leaves the pane parked, and a parked
  // pane arms nothing), where crediting the whole wait as GPU busy would
  // spike the estimate and ratchet the planner's worst-price evidence off
  // a queue that had long since finished.
  job.busyMark = Math.max(pool.busyMark, performance.now() - pool.predictedMs);
  if (SURFPERF) {
    console.log(
      `[surfperf] adopted backlog px=${pool.px}` +
        ` groups=${pool.entries.length}`,
    );
  }
}

/** Delete the pooled backlog's fences without adoption — for the entry
 * points that must NOT price or attribute a predecessor's queue: a
 * system upload (fresh evidence chain, cross-system observations would
 * seed it wrong) and the settle's clean-probe barrier, which has just
 * joined the whole queue anyway. The GPU work itself still drains
 * FIFO. */
export function flushStripBacklog(this: SurfaceScene): void {
  const pool = this.surfaceStripBacklog;
  if (!pool) return;
  this.surfaceStripBacklog = null;
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  for (const f of pool.entries) gl.deleteSync(f.sync);
}
