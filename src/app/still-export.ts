/** One still at a time, from the renderer the user chose, in 3D or 4D. */
import type { SurfaceCalls } from "../surface/surface-scene";
import type { FractalScene } from "./scene";
import type { ExportImage } from "../browser/scene-image";
import type { Ui } from "./ui";
import type { AppState } from "./state-model";
import type { SurfaceFrames } from "./surface-frames";
import type { SurfaceSession } from "./surface-session";
import type { RenderProgress } from "./render-progress";
import type { ExportWaitPolicy } from "./export-wait";
import {
  EXPORT_MODAL_SLOW_PREDICTION_MS,
  type ExportProgressDriver,
  type ExportRun,
} from "../browser/export-progress";
import {
  endSampledSolidStatus,
  sampledSolidFileTag,
  sampledSolidSnapshotText,
  sampledSolidStatusText,
  type SampledSolidStatus,
} from "./solid-render-status";
import { SurfaceCaptureCostError } from "../browser/capture-cost";
import type { downloadBlob } from "./download";
/** What a Save-PNG is about to do, resolved once so the modal and the
 * capture cannot disagree about which engine is tracing. */
export interface PngExportPlan {
  /** The modal's subtitle: what actually saves, and on which engine. */
  detail: string;
  /** Measured evidence, feeding ONE decision — whether to skip the
   * modal's grace period. Never displayed: the surface predictor
   * over-predicts ~4x off preview evidence, and a wrong "~90s" is the
   * patience-guessing that was reverted. Null = let the grace period
   * decide, which is right whenever the capture yields. */
  predictedMs: number | null;
  /** False states honestly that the work cannot be interrupted, and
   * hides Cancel rather than offering a dead button. */
  cancellable: boolean;
  /** True while this capture owns the surface tracer, so the surface
   * tick and the compute loops stand aside for it. */
  holdsSurfaceTracer: boolean;
  /** Stops the work early. The WebGL drain polls `run.cancelled`
   * instead, so its plan leaves this out. */
  onCancel?: () => void;
  /** Block until the mode's own render IS the picture this plan will
   * capture. Resolves null when it is, or a user-presentable note when it
   * never will be. `capture` stands `holdsSurfaceTracer` down for its
   * duration — a surface export that held the tracer here would be
   * waiting for a first frame it had itself prevented. */
  awaitReady?: (run: ExportRun) => Promise<string | null>;
  /** The export modal's second action, present only for a wait
   * with a partial to hand over — see export-wait.ts's
   * `renderExportOffersEarlySave`. `taken()` is read back AFTER the
   * capture: it answers what actually happened rather than what was
   * pressed, so a press the finished render beat to the line does not get
   * labelled rough. */
  deliverEarly?: {
    label: string;
    onDeliver: () => void;
    taken: () => boolean;
  };
  capture: (run: ExportRun) => Promise<ExportImage | null>;
}

interface StillDeps {
  state: () => Pick<AppState, "renderMode" | "exportScale">;
  scene: Pick<
    FractalScene,
    | "exportSize"
    | "predictSolidCaptureMs"
    | "captureSolidFrame"
    | "flameRenderSize"
    | "captureFlameFrame"
    | "captureFrame"
  > & { readonly surface: SurfaceCalls<"predictSurfaceCaptureMs"> };
  ui: Pick<Ui, "flashToast" | "setSavePngBusy">;
  surfaceSession: Pick<SurfaceSession, "mode" | "canDraw">;
  surfaceFrames: Pick<SurfaceFrames, "captureHeld" | "savePng"> & {
    compute: Pick<SurfaceFrames["compute"], "renderer" | "cancel">;
  };
  renderProgress: Pick<RenderProgress, "changed">;
  exportProgress: ExportProgressDriver;
  exportWait: ExportWaitPolicy;
  solidStatus: () => SampledSolidStatus;
  recording: () => boolean;
  giveWay: () => Promise<void>;
  roundedGlassActive: () => boolean;
  glassPngPlan: (scale: number) => PngExportPlan;
  surfaceActive: () => boolean;
  flameRenderDims: () => { width: number; height: number } | null;
  settleFlameBackdropView: () => Promise<void>;
  downloadBlob: typeof downloadBlob;
  nextPaint: () => Promise<void>;
}
export function createStillExport(app: StillDeps) {
  const {
    scene,
    ui,
    surfaceSession,
    surfaceFrames,
    renderProgress,
    exportProgress,
    exportWait,
    roundedGlassActive,
    glassPngPlan,
    surfaceActive,
    settleFlameBackdropView,
    downloadBlob,
  } = app;
  let busy = false;
  /** Held while a Save PNG waits for its background, so the automatic
   * orbit/tumble cannot turn the cloud past the picture being drawn. */
  let backdropCaptureHold = false;

  async function save(): Promise<void> {
    // Reserve the button before waiting. A stopped clip may still be writing
    // its file, resizing the canvas and releasing the Surface tracer.
    if (busy || exportProgress.active) return;
    busy = true;
    try {
      await app.giveWay();
      await capture(app.recording() ? 1 : app.state().exportScale);
    } finally {
      busy = false;
    }
  }
  /**
   * Pick the capture arm for the current mode. The arm is the MODE's, full
   * stop: a render that has not produced its picture yet is waited
   * for through `awaitReady`, never silently swapped for the explorer's. The
   * explorer arm is reached by being in points mode, and by nothing else.
   */
  function planPngExport(scale: number): PngExportPlan {
    if (roundedGlassActive()) return glassPngPlan(scale);
    if (surfaceActive()) {
      const size = scene.exportSize(scale);
      const dims = `${String(size.width)} × ${String(size.height)}`;
      // WHICH tracer owns the session is settled at the same instant as its
      // first frame — the compute gate's resolution marks both — so before
      // then there is no engine to name, and the detail line says only the
      // size rather than guessing one (the disclosure rule: a label must
      // not assert an engine).
      const engine = !surfaceSession.canDraw
        ? ""
        : surfaceFrames.compute.renderer
          ? " · WebGPU"
          : " · WebGL";
      return {
        detail: `${dims}${engine}`,
        // Used for ONE thing: whether the modal skips its grace period and
        // shows at once. Nothing is refused on it. Bounded compute
        // passes yield by construction, so for those the grace period alone
        // decides — a cheap frame never flashes a modal and an expensive one
        // shows without having to be predicted; the WebGL drain has a
        // measured prediction and uses it.
        predictedMs: surfaceFrames.compute.renderer
          ? null
          : scene.surface.predictSurfaceCaptureMs(scale),
        cancellable: true,
        holdsSurfaceTracer: true,
        onCancel: () => {
          // The WebGL drain polls `run.cancelled` instead, so this is a
          // no-op on that arm — which is also what it was before, as a
          // missing hook.
          surfaceFrames.compute.cancel();
        },
        ...exportWait.planRenderWait(surfaceSession.mode),
        capture: (run) => surfaceFrames.savePng(scale, run),
      };
    }
    if (app.state().renderMode === "solid") {
      const size = scene.exportSize(scale);
      return {
        detail: `${String(size.width)} × ${String(size.height)} · ${sampledSolidStatusText(app.solidStatus())}`,
        // One synchronous raymarch at export scale: it can report no coverage
        // mid-draw, so this decides the ONE thing left — whether the modal
        // skips its grace period. That decision is MEASURED: the previous
        // export's own ms/px at this volume, pose and threshold, times this
        // export's pixels. `scale > 1` alone had opened a modal on a 320×240
        // scale-2 export that finished in 274ms, flashing it for ~270ms —
        // precisely the noise the grace period exists to absorb — while being
        // right about the 1920×1080 case it was written for.
        //
        // The fallback is TODAY'S HEURISTIC verbatim rather than a
        // pessimistic class prior, and deliberately: a solid march has no
        // cost class to be pessimistic about. Its per-pixel work spans
        // "every ray misses the box" to "every ray runs the full
        // marchStepsForGrid loop", so a prior pitched high enough to cover
        // the second end would show a modal on every FIRST export in the
        // app — the same flash, moved rather than removed. (The surface
        // arm declines its own fold prior for the mirror-image reason: it
        // is calibrated ~100x past typical pixels.) Export scale remains
        // the one knob known to make an unmeasured export slow, so it goes
        // on deciding the unmeasured case, and one export teaches it.
        predictedMs:
          scene.predictSolidCaptureMs(scale) ??
          (scale > 1 ? EXPORT_MODAL_SLOW_PREDICTION_MS + 1 : null),
        // Cancellable for the WAIT, not the raymarch. This arm read `false`
        // while it could only ever BE that one uninterruptible submission,
        // and hiding a dead button was right. Now the long pole is a fresh
        // session's voxel grid, which a Cancel genuinely ends — and a Cancel
        // landing in the raymarch that follows still has an effect, since the
        // finished frame is then discarded rather than downloaded.
        cancellable: true,
        holdsSurfaceTracer: false,
        ...exportWait.planRenderWait("solid"),
        capture: () => scene.captureSolidFrame(scale),
      };
    }
    if (app.state().renderMode === "flame") {
      // A flame session ACCUMULATES at the export size, so the capture is a
      // 2D composite of the canvas the worker has been filling plus the PNG
      // encode — nothing is rendered here. What this arm waits for instead is
      // that accumulation meeting its budget; see export-wait.ts's
      // renderExportReady for why a mid-accumulation frame is the wrong
      // picture rather than merely an early one.
      const size =
        app.flameRenderDims() ?? scene.flameRenderSize(app.state().exportScale);
      return {
        detail: `${String(size.width)} × ${String(size.height)}`,
        // The wait yields on the worker's own progress events, so the grace
        // period alone decides whether it earns a modal: a flame that has
        // already converged still saves instantly and silently, exactly as
        // it did before.
        predictedMs: null,
        cancellable: true,
        holdsSurfaceTracer: false,
        // The one wait that offers the early save: this canvas is
        // already the export, at the export size, so stopping the wait
        // delivers what is on screen at the resolution asked for — and the
        // budget it is waiting out scales with the export AREA, so 4x is
        // 16x the wait and exactly where the escape is worth having.
        ...exportWait.planRenderWait("flame"),
        capture: () => scene.captureFlameFrame(),
      };
    }
    // Points: the explorer IS the picture, and it is already on screen.
    const size = scene.exportSize(scale);
    return {
      detail: `${String(size.width)} × ${String(size.height)}`,
      predictedMs: null,
      cancellable: false,
      holdsSurfaceTracer: false,
      capture: () => scene.captureFrame(scale),
    };
  }

  /** Hand a captured still to the browser as a timestamped download.
   * `rough` says the user cut a render's wait short and this file is the
   * unfinished picture they asked for — the toast is the only record of
   * that once the modal is gone, and a file that looks noisier than the
   * screen it came from should not have to be explained by memory. */
  function deliverPng(
    image: ExportImage | null,
    rough = false,
    solidStatus?: SampledSolidStatus,
  ): void {
    if (!image) {
      ui.flashToast(
        solidStatus
          ? `PNG export failed · ${sampledSolidStatusText(endSampledSolidStatus(solidStatus, "failed"))} · no file saved`
          : "Couldn't encode the PNG",
      );
      return;
    }
    downloadBlob(
      image.blob,
      solidStatus
        ? `fractal-${sampledSolidFileTag(solidStatus)}-${Date.now()}.png`
        : `fractal-${Date.now()}.png`,
    );
    // The device ceilings may have clamped the export below the chosen
    // multiple (scene.exportPixelRatio / the flame memory clamp), so
    // report the size that actually saved.
    ui.flashToast(
      `Saved ${image.width}×${image.height} PNG${rough ? " · rough" : ""}${solidStatus ? ` · ${sampledSolidSnapshotText(solidStatus)}` : ""}`,
    );
  }

  /**
   * Capture a still behind the export modal: the modal discloses measured
   * coverage, Cancel stops the work, and nothing else decides when an
   * export has gone on long enough — the surface arms carry no cost
   * ceiling, so there is no refusal to escalate past and no consented retry
   * to disclose.
   */
  async function capture(scale: number): Promise<void> {
    // A Save-PNG capture would fight the motion clip for the tracer
    // (compute: the capture's cancel() kills the driver's in-flight force
    // frame) — the clip yields, partial clip saved, before the modal opens.

    const captureMode = app.state().renderMode;
    const plan = planPngExport(scale);
    function cancelled(): void {
      ui.flashToast(
        captureMode === "solid"
          ? `PNG export cancelled · ${sampledSolidStatusText(endSampledSolidStatus(app.solidStatus(), "cancelled"))} · no file saved`
          : "Export cancelled",
      );
    }
    const run = exportProgress.begin({
      title: "Saving PNG",
      detail: plan.detail,
      predictedMs: plan.predictedMs,
      cancellable: plan.cancellable,
      // Absent on every arm but flame's, which is what keeps the modal a
      // one-button dialog everywhere else.
      deliverEarly: plan.deliverEarly,
      onCancel: () => {
        plan.onCancel?.();
        // Wake a wait parked in export-wait.ts's awaitRenderExportable — its
        // only other wake-ups are the render's own signals, and a solid grid
        // or a flame chunk can be seconds away — a Cancel must not have to
        // wait one out before it takes effect.
        renderProgress.changed();
      },
    });
    ui.setSavePngBusy(true);
    surfaceFrames.captureHeld = plan.holdsSurfaceTracer;
    try {
      // Let the modal reach the screen before anything blocking starts.
      // The surface drains yield on their own, but the solid raymarch is
      // one synchronous submission — without this its modal would only
      // paint after the render it exists to disclose.
      await app.nextPaint();
      // Wait for the mode's own render to BE the picture this export will
      // save, with the surface-tracer claim STOOD DOWN for the
      // duration: a surface session's first frame arrives on the very tick
      // that claim tells to stand aside, so holding it across the wait would
      // be waiting for a frame we had just prevented. Nothing but a
      // microtask passes here when the render is already exportable, which
      // is every export that could reach this code before the wait existed.
      if (plan.awaitReady) {
        surfaceFrames.captureHeld = false;
        const blocked = await plan.awaitReady(run);
        surfaceFrames.captureHeld = plan.holdsSurfaceTracer;
        if (run.cancelled) return cancelled();
        if (blocked !== null) {
          ui.flashToast(blocked);
          return;
        }
      }
      // Then for the background to be drawn for this view. A recorder is
      // filming the motion, so it is never paused for one.
      backdropCaptureHold = !app.recording();
      await settleFlameBackdropView();
      const image = await plan.capture(run);
      // A cancelled capture resolves null on every arm, which is also how
      // a refused encode resolves — the caller is the only one who knows
      // which happened.
      if (run.cancelled) return cancelled();
      deliverPng(
        image,
        plan.deliverEarly?.taken() ?? false,
        captureMode === "solid" ? app.solidStatus() : undefined,
      );
    } catch (err: unknown) {
      if (run.cancelled) return cancelled();
      // No surface arm refuses on cost any more, so anything reaching here is
      // a genuine failure. A SurfaceCaptureCostError still carries a
      // user-presentable message — only the synchronous drain raises one now,
      // which this path cannot reach, but honouring the message costs nothing
      // and beats swallowing it.
      ui.flashToast(
        captureMode === "solid"
          ? `PNG export failed · ${sampledSolidStatusText(endSampledSolidStatus(app.solidStatus(), "failed"))} · no file saved`
          : err instanceof SurfaceCaptureCostError
            ? err.message
            : "Couldn't encode the PNG",
      );
    } finally {
      surfaceFrames.captureHeld = false;
      backdropCaptureHold = false;
      // Re-enable BEFORE the modal closes: hideExportProgress restores
      // focus to whatever held it when the modal opened — usually this
      // very button — and focusing a disabled button silently drops focus
      // to <body>, stranding a keyboard user after every export.
      ui.setSavePngBusy(false);
      run.end();
    }
  }

  return {
    save,
    get holdsBackdrop() {
      return backdropCaptureHold;
    },
  };
}
// How long nextPaint() waits on rAF before starting the work anyway. Long
// enough for a real compositor frame at 60Hz, short enough that a hidden
// tab's paused rAF costs the export nothing worth noticing.
const NEXT_PAINT_FALLBACK_MS = 120;
/** Resolve once the browser has had a chance to PAINT. rAF alone fires
 * before the frame is composited, so the trailing macrotask is what
 * makes "the modal is on screen now" true rather than merely scheduled.
 * Raced against a timeout because rAF is PAUSED in a hidden tab: an
 * export started just before a tab switch must still begin, rather than
 * waiting for the user to come back to it. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(done, 0));
    setTimeout(done, NEXT_PAINT_FALLBACK_MS);
  });
}
