/** Flame entry, transport, tiling and event ownership across 3D and 4D. */
import type { FlameMotionBlock } from "./flame-motion-block";
import { DEFAULT_GAMMA_THRESHOLD, tonemapFlame } from "../flame/flame-tonemap";
import { viewFlameHistogram } from "../flame/flame-histogram";
import type { FlameBalloonEcho } from "../flame/flame";
import { flameAccumBudgetBuckets } from "../flame/flame-accum-budget";
import type {
  FlameWorkerCommand,
  FlameWorkerEvent,
  SharedFrameBuffers,
} from "../flame/flame-worker-protocol";
import type { RenderSessionHandle } from "./render-session";
import type { FlameTilingOutcome } from "../chaos/point-tiling-outcome";
import { resolvePalette } from "../look/palette";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import { RenderSession } from "./render-session";

import type { resolveBalloonPalette } from "./state-look";
import {
  leaveSampledSession,
  createWorkerHost,
  postWorkerStart,
  type SampledHost,
} from "./worker-host";
// User-facing note for a runtime accumulate failure, used by the
// flame worker "error" handler. Distinct from showRenderError's
// default "try reloading" hint: a reload won't reliably fix a compute fault,
// so this just states what happened rather than over-promising.
const RENDER_ACCUMULATE_ERROR = "Render failed — returning to the explorer.";

export interface FlameSessionDeps extends SampledHost {
  ui: Pick<
    Ui,
    | "setFlameBackendNote"
    | "setFlameEstimateProgress"
    | "setFlameEstimating"
    | "setFlameProgress"
    | "setFlameSupersampleNote"
    | "setFlameTilingOutcome"
    | "updateLabels"
  >;
  scene: Pick<
    FractalScene,
    | "exitFlameSession"
    | "flameProjectionMatrix"
    | "flameRenderSize"
    | "invalidate"
    | "setFlameImage"
  >;
  flameMotion: Pick<FlameMotionBlock, "look" | "active">;
  flameBalloonEchoSnapshot: () => FlameBalloonEcho | undefined;
  flameBalloonPaletteSnapshot: () =>
    NonNullable<ReturnType<typeof resolveBalloonPalette>> | undefined;
  flamePerfEnabled: () => boolean;
  isolated: () => boolean;
}
export function createFlameSession(app: FlameSessionDeps) {
  const {
    ui,
    scene,
    flameMotion,
    flameBalloonEchoSnapshot,
    flameBalloonPaletteSnapshot,
    flamePerfEnabled,
    nextRenderSeed,
    showRenderError,
    createWorker,
    coarsePointer,
    deviceMemory,
    customMeshWires,
    currentDocument,
    fourDRenderSnapshot,
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
  } = app;
  // Transform Color edits re-enter Flame/Solid to rebuild only the consumed
  // palette lanes. These one-shot overrides keep the stochastic orbit fixed,
  // so a color comparison does not silently become a new sampled object.
  let flameSeedOverride: number | null = null;
  let activeFlameSeed: number | null = null;
  let activeFlameNonFlat = false;
  let hasImage = false;
  // Flame render session: a dedicated Worker owns the supersampled
  // accumulation, the OOM guard, the throttled downsample, and (in transfer
  // mode) the tone-map (see flame-worker-core.ts) — this is thin glue that
  // spins one up per render and forwards UI events as messages. When the page
  // is cross-origin isolated (natively in dev via vite's server headers; in
  // production via the COOP/COEP-injecting service worker in sw/sw.ts, since
  // GitHub Pages cannot send those headers itself), the render upgrades to a
  // SharedArrayBuffer transport: the worker downsamples into shared
  // display-resolution buckets and THIS thread tone-maps a live view of them
  // (see presentSharedFrame), so exposure/gamma/vibrancy changes land
  // instantly with no worker round trip and nothing per-tick crosses but a
  // few scalars. Without isolation it falls back to the postMessage transfer
  // of a tone-mapped image. Either way the big oversampled accumulator never
  // leaves the worker. The shared-transport session: the two SAB-backed frame
  // slots this side allocated for the current render, plus which slot the
  // worker most recently told us to read (and its two scalars — maxHits, an
  // instrument, and hitMass, the sum of the slot's hits, which is the one
  // tonemapFlame input that isn't in the shared arrays: the tone-map's mean
  // deposited density normalizer). null whenever the
  // current render runs in transfer mode (not isolated, or the slots failed
  // to allocate).
  interface FlameSharedSession {
    frames: [SharedFrameBuffers, SharedFrameBuffers];
    width: number;
    height: number;
    last: { slot: number; maxHits: number; hitMass: number } | null;
  }
  let flameShared: FlameSharedSession | null = null;
  // What the CURRENT flame session actually accumulates at, i.e. what a
  // Save-PNG from it will actually be. Not the same number as
  // `scene.flameRenderSize(state.exportScale)`: `start` below shrinks that
  // target until the histogram fits the accumulator memory budget, and it is
  // the shrunken canvas the export composites. null between sessions.
  let flameRenderDims: { width: number; height: number } | null = null;

  // Why the CURRENT render's worker gave up on GPU (null while it hasn't):
  // remembered from the `gpuUnavailable` event so the subsequent `backend`
  // event's CPU note can say WHY it reads "CPU accumulation" — the absence of
  // that why is what made field reports of this flakiness undiagnosable.
  // Cleared by `clearNotes` on every fresh session start.
  let flameGpuUnavailableReason: "no-webgpu" | "error" | null = null;
  // A tiling edit replaces the worker, but it must not turn a device already
  // proven unavailable into another expensive GPU probe. Generic Flame entry
  // and non-tiling restarts retain the historical fresh-attempt behavior.
  let flameGpuFallbackHeldReason: "no-webgpu" | "error" | null = null;
  let activeFlameTilingOutcome: FlameTilingOutcome | undefined;
  let flameTilingPending = false;
  let retainFlameTilingDisclosureOnNextEntry = false;

  // Allocate the two shared display-resolution frame slots, or null to fall
  // back to transfer mode: when the page isn't cross-origin isolated the
  // SharedArrayBuffer constructor isn't even exposed, and when it is, the
  // slots (32 bytes per display pixel across both) can still lose to a
  // memory-constrained device — a fallback, not a failure, either way.
  function tryCreateFlameSharedSession(
    width: number,
    height: number,
  ): FlameSharedSession | null {
    if (!app.isolated() || typeof SharedArrayBuffer === "undefined")
      return null;
    const bytes = Float64Array.BYTES_PER_ELEMENT;
    try {
      const frame = (): SharedFrameBuffers => ({
        hits: new Float64Array(new SharedArrayBuffer(width * height * bytes)),
        sumRGB: new Float64Array(
          new SharedArrayBuffer(width * height * 3 * bytes),
        ),
      });
      return { frames: [frame(), frame()], width, height, last: null };
    } catch {
      return null;
    }
  }

  // Tone-map the worker's most recent shared frame straight out of the live
  // shared buckets and put it on screen. Runs on a "sharedFrame"
  // notification AND directly from the exposure/gamma/vibrancy handlers —
  // the shared transport's whole payoff: a tone-map slider re-renders
  // immediately, even while the worker is deep inside an accumulate chunk.
  // Reading the last-notified slot is safe mid-accumulation: the worker
  // writes the OTHER slot next (double buffer), and the notification that
  // flips slots is what re-points `last` here first.
  function presentSharedFrame(): void {
    if (!flameShared?.last) return;
    const { frames, width, height, last } = flameShared;
    const frame = frames[last.slot];
    // A continuous-motion leg blends the tonemap with the system; the
    // document already holds the arrival's settings.
    const tonemapLook = flameMotion.look ?? app.state.flame;
    const image = tonemapFlame(
      viewFlameHistogram(
        width,
        height,
        frame.hits,
        frame.sumRGB,
        last.maxHits,
        last.hitMass,
      ),
      {
        exposure: tonemapLook.exposure,
        gamma: tonemapLook.gamma,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: tonemapLook.vibrancy,
        highlightPower: tonemapLook.highlightPower,
      },
    );
    scene.setFlameImage(image, width, height);
  }

  function settleFlameTilingOutcome(): void {
    if (!flameTilingPending) return;
    flameTilingPending = false;
    ui.setFlameTilingOutcome(activeFlameTilingOutcome, false);
    ui.updateLabels(app.state);
  }

  function handleFlameEvent(event: FlameWorkerEvent): void {
    switch (event.type) {
      case "progress":
        scene.setFlameImage(event.image, event.width, event.height);
        ui.setFlameProgress(event.iterationsDone, event.iterationsBudget);
        noteRenderProgress(
          "flame",
          event.iterationsDone,
          event.iterationsBudget,
        );
        flameSession.markFirstFrame();
        settleFlameTilingOutcome();
        break;
      case "sharedFrame":
        // Shared-mode counterpart to "progress": the frame is already in
        // the named shared slot; remember which one (plus its maxHits and
        // hitMass) and tone-map it here. The guard is defensive — a
        // sharedFrame can only arrive from a session this side started WITH
        // shared frames.
        if (flameShared) {
          flameShared.last = {
            slot: event.slot,
            maxHits: event.maxHits,
            hitMass: event.hitMass,
          };
          presentSharedFrame();
          ui.setFlameProgress(event.iterationsDone, event.iterationsBudget);
          noteRenderProgress(
            "flame",
            event.iterationsDone,
            event.iterationsBudget,
          );
          flameSession.markFirstFrame();
          settleFlameTilingOutcome();
        }
        break;
      case "restarted":
        // The worker just discarded its accumulation (a live palette/
        // supersample/symmetry restart, or the OOM fallback) — zero the
        // readout NOW instead of showing the stale pre-restart count until
        // the first post-restart chunk reports, seconds away on CPU. No
        // markFirstFrame: there is no frame yet.
        ui.setFlameProgress(0, event.iterationsBudget);
        noteRenderProgress("flame", 0, event.iterationsBudget);
        flameSession.invalidateFirstFrame();
        if (activeFlameTilingOutcome?.availability === "active") {
          flameTilingPending = true;
          ui.setFlameTilingOutcome(activeFlameTilingOutcome, true);
          ui.updateLabels(app.state);
        }
        break;
      case "supersampleNote":
        ui.setFlameSupersampleNote(event.effective, event.requested);
        break;
      case "backend":
        {
          const fallbackReason =
            flameGpuUnavailableReason ?? flameGpuFallbackHeldReason;
          ui.setFlameBackendNote(
            event.backend,
            event.adapter,
            // A CPU backend AFTER a gpuUnavailable is a fallback — say why,
            // briefly. A CPU backend with no preceding gpuUnavailable is just
            // a CPU render (GPU never attempted): no reason to show.
            // Wording per the render-backend disclosure's legibility lesson:
            // no API names inside negations — "WebGPU unavailable" was
            // field-misread as a positive WebGPU indicator (the eye catches
            // the API name, not the negation).
            event.backend === "cpu" && fallbackReason !== null
              ? fallbackReason === "no-webgpu"
                ? "no GPU API in this browser"
                : "GPU failed"
              : event.cpuReason === "variation-lanes"
                ? // This document only: a transform blends more variations
                  // (or their parameters) than the GPU slot holds.
                  "too many variations on one transform for GPU"
                : undefined,
            // Software adapters escalate the note to the warning tier
            // — SwiftShader accumulation must not pass as the GPU.
            event.software === true,
          );
        }
        break;
      case "gpuUnavailable":
        // The worker's GPU recovery ladder is exhausted — it will fall back
        // to CPU accumulation. Record the reason so the subsequent "backend"
        // event's CPU note can say WHY. No escalation: the worker's CPU path
        // is the correct, universal fallback.
        flameGpuUnavailableReason = event.reason;
        flameGpuFallbackHeldReason = event.reason;
        break;
      case "tilingOutcome":
        activeFlameTilingOutcome = event.outcome;
        flameTilingPending = event.outcome.availability === "active";
        ui.setFlameTilingOutcome(event.outcome, flameTilingPending);
        ui.updateLabels(app.state);
        break;
      case "estimating":
        ui.setFlameEstimating();
        break;
      case "estimateProgress":
        // Determinate work through the same readout/bar the iterations use;
        // the following progress/sharedFrame event restores the iteration
        // text (now at 100%) — see ui.setFlameEstimateProgress.
        ui.setFlameEstimateProgress(event.done, event.total);
        break;
      case "error":
        console.error(
          "Flame render failed to accumulate; returning to explorer.",
          event.message,
        );
        showRenderError(RENDER_ACCUMULATE_ERROR);
        flameSession.exit();
        break;
    }
  }
  // Wraps the real flame Worker in a RenderSessionHandle so RenderSession's
  // start/post/exit can drive it uniformly (same shape the solid worker uses).
  function createFlameWorkerHost(): RenderSessionHandle<FlameWorkerCommand> {
    const worker = createWorker();
    return createWorkerHost<FlameWorkerCommand, FlameWorkerEvent>(
      worker,
      handleFlameEvent,
      (e) => {
        console.error("Flame worker crashed; returning to explorer.", e);
        showRenderError();
        flameSession.exit();
      },
    );
  }
  // The flame render session: freeze the current camera and converge a flame
  // render of it in a fresh dedicated Worker. Entered only from the Render
  // button — never automatically — so the explorer stays the default,
  // always-interactive experience; exited on Back, on a render error, or on
  // an undo/redo. The enter/exit/terminate + first-frame-gate choreography is
  // shared with the Solid session through RenderSession
  // (render-session.ts); only the genuine flame specifics — the
  // SharedArrayBuffer transport and the `start` payload — live in these
  // injected deps. The defensive double-entry terminate lives in
  // RenderSession.enter, so `start` only builds and kicks off.
  const flameSession = new RenderSession<FlameWorkerCommand>({
    start: () => {
      // Phone/tablet-class devices: shared with the memory-budget computation
      // below, so only read matchMedia once.
      const coarse = coarsePointer();
      // Device-aware memory budget for the supersampled accumulator.
      // Computed here because its inputs — deviceMemory (Chromium-only,
      // hence the cast; absent from TS's DOM lib) and pointer coarseness —
      // are main-thread/window facilities a worker can't reliably read.
      const maxAccumBuckets = flameAccumBudgetBuckets(deviceMemory(), coarse);

      // The render target: the screen buffer × the Export-size multiple
      // (scene clamps to its texture ceilings), then shrunk until the
      // histogram fits the accumulation budget even at supersample 1 — the
      // worker's own clampSupersampleToBudget can't go below 1×, and on a
      // phone overshooting the budget kills the tab rather than throwing (see
      // FLAME_ACCUM_FLOOR_BYTES). At 1× this is exactly the screen.
      const base = scene.flameRenderSize();
      let { width, height } = scene.flameRenderSize(app.state.exportScale);
      const over = Math.sqrt((width * height) / maxAccumBuckets);
      if (over > 1) {
        width = Math.floor(width / over);
        height = Math.floor(height / over);
      }
      // Scale the iteration budget with the export area so per-OUTPUT-PIXEL
      // sample density — brightness and noise — matches the 1× render the
      // budget slider was tuned against (see the worker command's
      // iterationsBudgetScale doc). 1 exactly at 1×.
      const iterationsBudgetScale = Math.max(
        1,
        (width * height) / (base.width * base.height),
      );
      const projection = scene.flameProjectionMatrix();
      const fourD = fourDRenderSnapshot();
      const seed = flameSeedOverride ?? nextRenderSeed();
      flameSeedOverride = null;
      activeFlameSeed = seed;
      activeFlameNonFlat = fourD !== undefined;

      // Post-clamp, so the export modal quotes the size that will actually
      // save rather than the size that was asked for.
      flameRenderDims = { width, height };
      flameShared = tryCreateFlameSharedSession(width, height);
      console.info(
        flameShared
          ? "Flame render: SharedArrayBuffer transport (cross-origin isolated)."
          : "Flame render: postMessage-transfer transport.",
      );
      const balloonPalette = flameBalloonPaletteSnapshot();
      const meshAssets = customMeshWires(currentDocument());

      const command: FlameWorkerCommand = {
        type: "start",
        ...(meshAssets.length > 0 ? { meshAssets } : {}),
        transforms: app.state.transforms,
        finalTransform: app.state.finalTransform ?? null,
        projection,
        width,
        height,
        // Rolled through the shared helper so a timeline render keyframe
        // can pin it — see nextRenderSeed's doc.
        seed,
        requestedSupersample: app.state.flame.supersample,
        maxAccumBuckets,
        iterationsBudget: app.state.flame.iterations,
        iterationsBudgetScale,
        exposure: app.state.flame.exposure,
        gamma: app.state.flame.gamma,
        vibrancy: app.state.flame.vibrancy,
        ...(app.state.flame.highlightPower !== undefined
          ? { highlightPower: app.state.flame.highlightPower }
          : {}),
        estimatorRadius: app.state.flame.estimatorRadius,
        estimatorMinimumRadius: app.state.flame.estimatorMinimumRadius,
        estimatorCurve: app.state.flame.estimatorCurve,
        palette: resolvePalette(
          app.state.flame.paletteId,
          app.state.customPalette,
        ),
        balloonEcho: flameBalloonEchoSnapshot(),
        ...(app.state.balloonEcho ? { balloonEchoEnabled: true } : {}),
        // Optional by construction: omitted is the worker's exact inherit
        // path. Only send a resolved independent gradient while the balloon
        // is enabled, avoiding even a LUT build in an echo-off session.
        ...(balloonPalette ? { balloonPalette } : {}),
        order: app.state.symmetry.order,
        plane: app.state.symmetry.plane,
        twist: app.state.symmetry.twist ?? 0,
        // The scheduled-hybrid post-word, snapshotted at entry like the
        // transform set (document form for both dimensions — the worker's
        // 4D prepare lifts it).
        schedule: app.state.schedule ?? null,
        // The depth lift, snapshotted at entry like the schedule; a nonzero
        // w already routed this session 4D through systemIsNonFlat.
        depthLift: app.state.depthLift ?? null,
        // Raw document block: the worker resolves its typed-array plan in
        // its own realm before constructing the seeded Flame stream. Absent
        // preserves the historical worker command and lifecycle shape.
        ...(app.state.tiling ? { tiling: app.state.tiling } : {}),
        // SAB-backed views structured-clone by SHARING their buffers — the
        // worker sees the same memory these frames wrap, nothing is copied.
        sharedFrames: flameShared?.frames,
        // Try GPU unless a tiling-only replacement worker is carrying a
        // failure already learned by this live session. Both dimensions
        // consume an active tiling plan through the ordinary GPU path.
        gpuPreference: flameGpuFallbackHeldReason === null ? "auto" : "off",
        // Per-chunk throughput instrumentation, off unless `?flameperf`
        // asks.
        instrument: flamePerfEnabled(),
        // The entry 4D view, or undefined for the unchanged 3D path. Settled
        // manual edits later arrive through setFourDView.
        fourD,
      };
      return postWorkerStart(createFlameWorkerHost(), command);
    },
    onStartError: (error) => {
      console.error("Could not start Flame.", error);
      showRenderError();
    },
    clearNotes: () => {
      ui.setFlameSupersampleNote(null); // clear any note from a previous render before the fresh session reports its own.
      ui.setFlameBackendNote(null); // clear any note from a previous render before the fresh session reports its own.
      flameGpuUnavailableReason = null; // a fresh session gets a fresh GPU verdict.
      if (retainFlameTilingDisclosureOnNextEntry) {
        flameTilingPending = true;
        ui.setFlameTilingOutcome(undefined, true);
        retainFlameTilingDisclosureOnNextEntry = false;
      } else {
        activeFlameTilingOutcome = undefined;
        flameTilingPending = false;
        ui.setFlameTilingOutcome(undefined, false);
      }
    },
    resetProgress: () => {
      ui.setFlameProgress(0, app.state.flame.iterations); // reset from a previous render's "100%" rather than leaving it stale until the first progress event.
      renderProgress.restart("flame");
    },
    activate: () => {
      app.mode.activate();
      guides.refresh();
      refreshUi();
    },
    deactivate: () => {
      hasImage = false;
      activeFlameSeed = null;
      activeFlameNonFlat = false;
      flameSeedOverride = null;
      flameShared = null; // drop our half of the shared buffers; with the worker's half gone too, the SABs are collectable.
      flameRenderDims = null; // no session, no accumulation size.
      flameGpuFallbackHeldReason = null;
      retainFlameTilingDisclosureOnNextEntry = false;
      leaveSampledSession(app, () => {
        scene.invalidate();
        // An export-scale restart reuses the warm canvas. Only a genuine
        // departure releases the accumulator canvas and GPU texture.
        scene.exitFlameSession();
      });
    },
    // The flame's first image lands: any entry saved during the startup gap
    // can now be re-photographed as the flame it was tagged with.
    onFirstFrame: () => {
      app.mode.ready();
      hasImage = true;
      thumbnails.firstFrame("flame");
    },
  });

  function restart(reuseSeed = false) {
    if (reuseSeed && activeFlameSeed !== null)
      flameSeedOverride = activeFlameSeed;
    flameGpuFallbackHeldReason = null;
    flameSession.enter();
  }
  function restartFlameTilingRender() {
    if (app.state.renderMode !== "flame") return;
    if (activeFlameSeed !== null) flameSeedOverride = activeFlameSeed;
    retainFlameTilingDisclosureOnNextEntry = true;
    flameSession.enter();
  }
  function presentSharedFlameFrame() {
    if (!flameShared) return false;
    presentSharedFrame();
    return true;
  }
  /** The canvas lost the flame picture: draw it again, from the shared frame
   * where there is one, else as a move of the exposure slider does. */
  function restorePicture(): void {
    if (presentSharedFlameFrame()) return;
    flameSession.post({
      type: "setExposure",
      exposure: app.state.flame.exposure,
    });
  }
  return {
    flameSession,
    restart,
    restartFlameTilingRender,
    presentSharedFlameFrame,
    restorePicture,
    // A continuous-motion restart keeps the previous image on screen while
    // capture and export wait for the first image of the new generation.
    get canDisplay(): boolean {
      return flameSession.hasFirstFrame || (flameMotion.active && hasImage);
    },
    get seed() {
      return activeFlameSeed;
    },
    get nonFlat() {
      return activeFlameNonFlat;
    },
    get dimensions() {
      return flameRenderDims;
    },
  };
}
