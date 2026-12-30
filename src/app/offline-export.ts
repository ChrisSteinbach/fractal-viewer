/**
 * Clips made frame by frame: the loop that both kinds go through, the
 * timeline's (`timeline-clip.ts`) and a turn of the view
 * (`motion-export.ts`), and {@link ClipMaker}, which is what they share around
 * it. The loop steps a VIRTUAL clock one exported frame at a time —
 * `startMs + i * frameMs`, never `performance.now()` — settling each frame's
 * generation before it is rendered and encoded.
 *
 * ## Why not the realtime capture (`recorder.ts`)?
 *
 * The MediaRecorder export records the live canvas: the CONTENT is already
 * seed-deterministic (timeline.ts's `legSeed` pins every leg's generation
 * stream), but the TIMING is whatever this run of the event loop delivered —
 * a GC hitch drops frames, device speed sizes the morph intermediates
 * (`morph-budget.ts` adapts point counts to measured latency), and the cloud
 * generator's latest-wins slot silently skips samples that outran the
 * worker. This driver removes every one of those: the clock is arithmetic,
 * each frame's generation is awaited (`stepFrame` resolves only once the
 * sample is on the scene), and the encoder receives exactly one frame per
 * timestep. Same device + same timeline + hands off the controls =>
 * the same clip, frame for frame — slower or faster than realtime,
 * whichever the machine dictates, and correct either way. (One asterisk:
 * a render keyframe's flame/solid session rolls a fresh seed per entry, so
 * its converged still carries run-to-run residual-noise differences; the
 * clip's TIMING stays exact either way, because the park in step 3 below
 * contributes no frames.)
 *
 * ## The per-frame contract
 *
 * For frame `i` at virtual time `t = startMs + i * frameMs`:
 *
 * 1. `await stepFrame(t)` — the shared virtual clock stands at `t`, and the
 *    animate loop's LOGIC phase runs (timeline player poll — which may launch
 *    a leg or finish the run — morph sample, camera/4D tween advance), then
 *    the cloud generator's `settle()` is awaited so the request that logic
 *    just issued has been delivered to the scene.
 * 2. `running()` — checked immediately after, because the step itself is
 *    what learns the run ended (the player's `done` event, or a user stop
 *    that landed between frames). A frame stepped after the end is never
 *    rendered or encoded: the run's last captured frame is the last one the
 *    playback actually owned.
 * 3. While `renderParked()` — this frame's step landed a render keyframe's
 *    terminal cloud and entered its flame/solid session — the
 *    loop PARKS: the virtual clock stays at `t` and nothing is encoded
 *    while the render converges to its iteration budget in real time,
 *    exactly the live playback's held schedule (timeline-player.ts's "Held
 *    legs") with the convergence cut out of the clip instead of recorded.
 *    Each `nextParkSignal()` wake re-checks; a wake that is still parked
 *    (a convergence progress chunk) repaints via `renderFrame(t)` — not
 *    encoded — so the on-screen canvas shows the render converging rather
 *    than freezing on the last captured frame. Convergence resumes the
 *    player's schedule (holdMs restarts at the parked `t`), the park
 *    condition breaks, and the loop falls through — frame `i` captures the
 *    CONVERGED still, and the following frames dwell on it for the step's
 *    authored holdMs. A render that exits early (error, Back) falls
 *    through the same way and captures whatever the playback now shows; a
 *    stop mid-park ends the run with nothing further captured.
 * 4. `renderFrame(t)` — the RENDER phase, forced: render-on-demand would
 *    skip a visually-identical dwell frame, but the encoder needs a painted
 *    canvas for every timestamp (and the paint and the encode must share
 *    one task — the WebGL drawing buffer is only guaranteed until the
 *    browser composites). `running()` is checked once more: a stop that
 *    landed while the frame was being drawn has left the canvas empty, and
 *    encoding it ended every clip stopped in Flame or Solid with a black
 *    frame.
 * 5. `await encodeFrame(i)` — hands the canvas to the encoder and honors
 *    its backpressure before the clock is allowed to advance.
 *
 * Between frames the loop yields (`yieldToUi`) so input stays live — a
 * click can still reach the stop button mid-export. The injected yield is
 * expected to be MessageChannel-based rather than `setTimeout`: timers are
 * throttled in background tabs, and outliving a backgrounded tab is one of
 * this export's advantages over the rAF-driven realtime capture (which
 * stops on `visibilitychange` because its captureStream stalls).
 *
 * ## Ending
 *
 * The loop ends when the playback reports itself over (`running()` false —
 * the player's natural `done`, or any "user reached in" stop chokepoint) or
 * at `maxFrames` (the recorder's MAX_RECORDING_SECONDS cap, kept for
 * parity), whichever comes first; `capped` distinguishes the cut. What comes
 * after — flushing the encoder, muxing, downloading, and unwinding the
 * virtual clock — is {@link ClipMaker}'s.
 *
 * ## Tested without a browser
 *
 * Every effect is injected, WebCodecs and the scene included, so the ordering
 * rules (settle before render, encode before advance, never capture a frame
 * the run doesn't own) are unit-tested, the same discipline as `drift.ts` /
 * `timeline-player.ts` one shape over: those are per-rAF-poll state machines,
 * this is an async loop that OWNS its frames, because frame-exactness is the
 * point.
 */
import type { AppClock } from "./app-clock";
import { SurfaceCaptureCostError } from "../browser/capture-cost";
import type { downloadBlob } from "./download";
import { recordingFileName } from "./recorder";
import type { RenderProgress } from "./render-progress";
import type { Ui } from "./ui";
import type {
  createOfflineEncoder,
  OfflineEncoderSession,
} from "./video-encode";

export interface OfflineExportDeps {
  /** Virtual clock reading of frame 0 — `performance.now()` at export
   * start, so tweens already in flight continue seamlessly onto the
   * virtual clock. */
  startMs: number;
  /** Milliseconds between exported frames (1000 / fps). */
  frameMs: number;
  /** Hard cap on captured frames (MAX_RECORDING_SECONDS × fps — recorder
   * parity). The loop never steps past it. */
  maxFrames: number;
  /** Progress denominator: the authored timeline's expected frame count,
   * already capped to `maxFrames` by the caller. Rounding at the schedule's
   * end can run `framesDone` one past this — display code clamps. */
  totalFrames: number;
  /** Run one virtual frame's app logic at `nowMs` and resolve once the
   * generation it issued has landed on the scene (see the module header's
   * per-frame contract, step 1). */
  stepFrame(nowMs: number): Promise<void>;
  /** Whether the playback run still owns the stage — false once the player
   * reported done or a stop reached it. */
  running(): boolean;
  /** Whether the playback is parked on a converging render keyframe: the
   * frame's leg has entered its flame/solid session and the player is
   * holding for the render's budget-met signal. Checked after
   * `stepFrame`; while true the driver captures nothing and the virtual
   * clock stays put (see the module header's per-frame contract, step 3). */
  renderParked(): boolean;
  /** Resolves on the next signal that could end a render park — a
   * convergence progress event, the render exiting early, the run
   * stopping. The driver re-checks `renderParked()`/`running()` after each;
   * spurious signals are harmless. */
  nextParkSignal(): Promise<void>;
  /** Paint the settled frame at `nowMs` to the canvas, forced past
   * render-on-demand. May be async (the surface compute path
   * traces its full-quality frame on the GPU first), and the driver
   * awaits it — but the PAINT itself must be the implementation's final
   * synchronous act, so the canvas read in `encodeFrame` shares its task
   * (the WebGL drawing buffer is only guaranteed until the browser
   * composites, and awaits that cross real task boundaries must all
   * happen BEFORE the paint). Park wakes also call it un-encoded, purely
   * to keep the on-screen canvas honest while a render converges. */
  renderFrame(nowMs: number): void | Promise<void>;
  /** Encode the just-painted canvas as frame `index`; resolves once the
   * encoder accepted it (backpressure honored). A rejection aborts the
   * export — the caller catches. */
  encodeFrame(index: number): Promise<void>;
  /** After each captured frame: `framesDone` of `totalFrames`. */
  onProgress(framesDone: number, totalFrames: number): void;
  /** Yield to the event loop between frames so input/UI stay live. */
  yieldToUi(): Promise<void>;
}

export interface OfflineExportRun {
  /** Frames actually captured (0 when the run was over before frame 0). */
  frames: number;
  /** True when the loop hit `maxFrames` with the playback still running —
   * the clip was cut at the cap rather than ending naturally. */
  capped: boolean;
}

/**
 * Drive one offline export to its end (natural finish, external stop, or
 * the frame cap) and resolve with what happened. Never calls the encoder's
 * finalization — the caller flushes/muxes/downloads after this resolves,
 * and decides what a rejection (an `encodeFrame` failure) discards.
 */
export async function runOfflineExport(
  deps: OfflineExportDeps,
): Promise<OfflineExportRun> {
  let frames = 0;
  while (frames < deps.maxFrames && deps.running()) {
    const nowMs = deps.startMs + frames * deps.frameMs;
    await deps.stepFrame(nowMs);
    // The step is what learns the run ended (player `done`, a stop that
    // landed since the last frame) — a frame stepped after the end is
    // never captured.
    if (!deps.running()) break;
    // A render keyframe's park: the step above landed the leg's
    // terminal cloud and entered its flame/solid render — hold the virtual
    // clock right here, capturing nothing, until the render converges (or
    // exits, or the run stops). Still-parked wakes repaint so the screen
    // shows the convergence; the capture below then reads the CONVERGED
    // still at this same frame's time. See the module header, step 3.
    while (deps.running() && deps.renderParked()) {
      await deps.nextParkSignal();
      if (deps.running() && deps.renderParked()) await deps.renderFrame(nowMs);
    }
    if (!deps.running()) break;
    await deps.renderFrame(nowMs);
    if (!deps.running()) break;
    await deps.encodeFrame(frames);
    frames++;
    deps.onProgress(frames, deps.totalFrames);
    await deps.yieldToUi();
  }
  return { frames, capped: frames >= deps.maxFrames && deps.running() };
}

/** What a clip shows: the timeline, or a turn of the view. */
export interface ClipSource extends Pick<
  OfflineExportDeps,
  | "maxFrames"
  | "renderFrame"
  | "renderParked"
  | "running"
  | "stepFrame"
  | "totalFrames"
> {
  readonly fps: number;
  /** How long it will be: the encoder shares out the file's size by that. */
  readonly seconds: number;
  /** Its size as a multiple of the screen's, if that can be chosen. */
  readonly scale?: number;
  /** Whether it is still wanted, now that the encoder is there. If not, it has
   * said why. */
  wanted(): boolean;
  /** Its first frame is next. */
  begin(): void;
  /** End it here. What it has so far is saved. */
  stop(): void;
  /** Whether `frames` are all of it. */
  complete(frames: number): boolean;
  /** Nothing of it runs any more. */
  end(): void;
  /** Its button says how far it is, and with null what it always says. */
  progress(text: string | null): void;
  /** More about the frame that has just been drawn. */
  detail?(): string | undefined;
  /** For the toast: that all of it is saved, and that it was broken off. */
  readonly saved: string;
  readonly stopped: string;
}

export interface ClipMakerDeps {
  readonly canvas: HTMLCanvasElement;
  readonly clock: Pick<AppClock, "release" | "standAt">;
  readonly renderProgress: Pick<RenderProgress, "next">;
  readonly openEncoder: typeof createOfflineEncoder;
  /** The canvas keeps its size from here on, and that is `scale` times the
   * screen's. */
  readonly holdSize: (scale: number | undefined) => void;
  readonly releaseSize: () => void;
  /** Put the picture into the middle of what can be seen of it, at once. A clip
   * shows the whole canvas, whatever the panel does meanwhile. */
  readonly center: () => void;
  /** Whatever is still on its way arrives. It set out by the clip's time, which
   * may be minutes from now. */
  readonly arrive: () => void;
  readonly page: Pick<Window, "addEventListener" | "removeEventListener">;
  readonly ui: Pick<Ui, "flashToast" | "setClipExportStatus">;
  readonly download: typeof downloadBlob;
}

/**
 * What both kinds of clip share around the loop: an encoder for a canvas that
 * keeps its size, the page's time standing at each frame, the panel saying how
 * far it is, a file at the end even of a clip that was broken off, and
 * everything back in real time afterwards.
 */
export class ClipMaker {
  private source: ClipSource | null = null;
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly app: ClipMakerDeps) {}

  /** Whether a clip is being made. */
  get making(): boolean {
    return this.source !== null;
  }

  /** End the clip that is being made, whichever it is. */
  stop(): void {
    this.source?.stop();
  }

  /** Make a clip. Resolves when it is saved or has come to nothing, which has
   * been said then. False if this browser cannot encode it. */
  make(source: ClipSource): Promise<boolean> {
    // One at a time: the one before may only just have been stopped, and still
    // has the canvas and the clock until its file is written.
    const made = this.last.then(() => this.attempt(source));
    this.last = made;
    return made;
  }

  private async attempt(source: ClipSource): Promise<boolean> {
    const { canvas, holdSize, openEncoder, releaseSize, ui } = this.app;
    try {
      holdSize(source.scale);
      const { width, height } = canvas;
      const { fps, seconds } = source;
      const encoder = await openEncoder({ width, height, fps, seconds });
      if (!source.wanted()) encoder?.abort();
      else if (encoder === null) return false;
      else await this.film(source, encoder);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ui.flashToast(`Export failed: ${message}`);
      ui.setClipExportStatus({ phase: "failed", message });
    } finally {
      releaseSize();
    }
    return true;
  }

  private async film(
    source: ClipSource,
    encoder: OfflineEncoderSession,
  ): Promise<void> {
    const { arrive, canvas, center, clock, page, renderProgress } = this.app;
    const start = performance.now();
    // Not a timer: a tab in the background would be made to wait for each.
    const { port1, port2 } = new MessageChannel();
    // The encoder takes frames of one size only.
    const onResize = () => source.stop();
    page.addEventListener("resize", onResize);
    // What moves already goes on from here, by the clip's time.
    clock.standAt(start);
    this.source = source;
    try {
      source.begin();
      center();
      this.report(source, start, 0);
      let refused: string | null = null;
      const { frames, capped } = await runOfflineExport({
        startMs: start,
        frameMs: 1000 / source.fps,
        maxFrames: source.maxFrames,
        totalFrames: source.totalFrames,
        stepFrame: (now) => {
          clock.standAt(now);
          return source.stepFrame(now);
        },
        running: () => source.running(),
        renderParked: () => source.renderParked(),
        nextParkSignal: () => renderProgress.next(),
        renderFrame: async (now) => {
          try {
            await source.renderFrame(now);
          } catch (err) {
            // It would take too long. That spoils none of those before it.
            if (!(err instanceof SurfaceCaptureCostError)) throw err;
            refused = err.message;
            source.stop();
          }
        },
        encodeFrame: (index) => encoder.encodeFrame(canvas, index),
        onProgress: (done) => this.report(source, start, done),
        yieldToUi: () =>
          new Promise((resolve) => {
            port1.onmessage = () => resolve();
            port2.postMessage(undefined);
          }),
      });
      const complete = source.complete(frames);
      if (capped) source.stop();
      await this.save(source, encoder, { complete, frames, refused });
    } catch (err) {
      encoder.abort();
      source.stop();
      throw err;
    } finally {
      page.removeEventListener("resize", onResize);
      port1.close();
      this.source = null;
      source.end();
      center();
      clock.release();
      arrive();
      source.progress(null);
    }
  }

  private report(source: ClipSource, start: number, done: number): void {
    const { totalFrames: total } = source;
    const begun = done > 0;
    const detail = begun ? source.detail?.() : undefined;
    const percent = `${String(Math.min(100, Math.round((done / total) * 100)))}%`;
    source.progress(detail === undefined ? percent : `${percent} · ${detail}`);
    this.app.ui.setClipExportStatus({
      phase: "running",
      done,
      total,
      leftMs: begun
        ? ((performance.now() - start) / done) * (total - done)
        : undefined,
      detail,
    });
  }

  private async save(
    { saved, stopped }: ClipSource,
    encoder: OfflineEncoderSession,
    end: { complete: boolean; frames: number; refused: string | null },
  ): Promise<void> {
    const { download, ui } = this.app;
    const { complete, frames, refused } = end;
    if (frames === 0 && refused === null) {
      encoder.abort();
      ui.setClipExportStatus(null);
      ui.flashToast(`${stopped} — no frame was finished`);
      return;
    }
    const clip = await encoder.finish();
    if (clip === null) {
      const { error } = encoder;
      ui.setClipExportStatus({
        phase: "failed",
        message: refused ?? error ?? "the export produced no data",
      });
      ui.flashToast(
        refused ??
          (error === null
            ? "Export produced no data"
            : `Export failed: ${error}`),
      );
      return;
    }
    const fileName = recordingFileName("video/mp4", Date.now());
    download(clip, fileName);
    ui.setClipExportStatus({
      phase: "saved",
      partial: !complete,
      frames,
      fileName,
    });
    ui.flashToast(
      complete ? saved : `${stopped} — ${refused ?? "partial clip saved"}`,
    );
  }
}
