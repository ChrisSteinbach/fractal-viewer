/**
 * The pictures of a Surface session on WebGPU: quick previews while the view
 * moves, the finished picture once it rests, and the full ones that a clip or
 * a saved PNG is made of.
 *
 * The renderer (surface-compute.ts) draws one picture at a time and answers
 * later, so this is about order: which picture is worth starting, which one
 * gives way, and which late answer is still wanted. When the view moves and
 * when it rests is for surface-frames.ts to say, which holds one of these.
 *
 * Nothing here can hurt the graphics card. The renderer cuts every picture
 * into pieces that the card can take, and the time limit below only decides
 * when to stop, never how much is sent at once.
 */
import type { SphairahedronConstruction } from "../shape/sphairahedron-geometry";
import type { SphereInversionConstruction } from "../shape/sphere-inversion";
import type { SurfaceCalls } from "./surface-scene";
import type { ExportRun } from "../browser/export-progress";
import type { ExportImage } from "../browser/scene-image";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
} from "./surface-compute-types";
import type { SurfaceComputeRenderer } from "./surface-compute";
import { surfaceComputeForceFrameKey } from "./surface-force-frame-key";
import type { SurfaceComputeProgress } from "./surface-progress";
import { exactSurfaceRayCensus } from "./surface-ray-census";
import type { SurfaceSettle } from "./surface-settle";

/**
 * How long a preview may take, in ms. A size that is too heavy for this device
 * still ends then, is shown as far as it got, and is MEASURED, so the next one
 * is smaller. Without it, a view that keeps moving could call off every heavy
 * preview before one measurement existed.
 *
 * It says something about the size and nothing about the view: where no
 * smaller size is left, the preview runs once more without a limit.
 */
const PREVIEW_BUDGET_MS = 2000;
/** A preview in real light has no limit: it is never cut short, and says how
 * far it is once it has taken this long, in ms. */
const PREVIEW_TELL_MS = 1000;
/** How often a saved PNG reports, in ms: half as often as a picture on screen,
 * for each report reads back the whole of a frame that is 1 to 16 times as
 * large. */
const EXPORT_REPORT_MS = 1000;

const rayText = ({ hit, miss, exhausted }: SurfaceComputeFrame["counts"]) =>
  `hit ${String(hit)} / miss ${String(miss)} / exhausted ${String(exhausted)}`;

function previewLine(frame: SurfaceComputeFrame, last: boolean): string {
  const tail = frame.transport?.tailCut;
  const how = frame.truncated
    ? !last && tail !== undefined
      ? ` (transport tail ${tail})`
      : " (truncated)"
    : last
      ? " (completion)"
      : "";
  return (
    `Surface compute preview ${String(frame.width)}x${String(frame.height)}: ` +
    `${frame.wallMs.toFixed(0)}ms wall, ${String(frame.passes)} passes${how}, ` +
    `${rayText(frame.counts)} / active ${String(frame.counts.active)}`
  );
}

function finishedLine(frame: SurfaceComputeFrame): string {
  const { realLight: lit } = frame;
  return (
    `Surface compute settle ${String(frame.width)}x${String(frame.height)}: ` +
    `${frame.wallMs.toFixed(0)}ms wall, ${String(frame.passes)} passes, ` +
    rayText(frame.counts) +
    (lit
      ? `; real light: copy ${lit.copyMs.toFixed(0)}ms, ` +
        `view ${lit.viewMs.toFixed(0)}ms, light ${lit.lightMs.toFixed(0)}ms, ` +
        `longest job ${lit.worstMs.toFixed(0)}ms (${lit.worstJob})`
      : "")
  );
}

export interface SurfaceComputeFramesDeps {
  readonly scene: {
    readonly surface: SurfaceCalls<
      | "captureSurfaceComputeFrame"
      | "presentSurfaceComputeFrame"
      | "sampleSurfaceComputeCost"
      | "surfaceComputeFrameSpec"
      | "surfaceExposed"
    >;
  };
  readonly settle: SurfaceSettle;
  /** The construction that the running session draws, where it is one of these. */
  readonly facts: () => {
    readonly sphereInversion: SphereInversionConstruction | null;
    readonly sphairahedron: SphairahedronConstruction | null;
  };
  /** Whether a Surface session is what is on screen. */
  readonly active: () => boolean;
  /** Whether a saved PNG, a clip or a look-up has the renderer to itself. */
  readonly held: () => boolean;
  /** How often each pixel of a finished picture is drawn. */
  readonly samples: () => number;
  /** Whether a timeline leg is about to swap in its next step, which would
   * throw away a preview begun now. */
  readonly swapDue: () => boolean;
  readonly nextFrame: () => Promise<unknown>;
  /** A preview or finished frame is available for reuse. */
  readonly onPresented: () => void;
  /** A finished picture is on screen. */
  readonly onFinished: (picture: SurfaceComputeFrame) => void;
  /** Drawing broke down in a way that will come again: go on without WebGPU. */
  readonly onBroken: () => void;
}

export class SurfaceComputeFrames {
  private current: SurfaceComputeRenderer | null = null;
  /** The previews' loop runs; `previewDue` asks it for one more. */
  private previewing = false;
  private previewDue = false;
  /** The preview being drawn is the one without a time limit. */
  private completing = false;
  private previewDone: number | null = null;
  /** Which of the session's systems the last preview on screen showed. */
  private shownRevision = -1;
  private finishing = false;
  private finishedDone: number | null = null;
  private finishedPass: number | null = null;
  private finishedPasses = 1;
  /** What the last full picture of a clip was drawn from. */
  private clipKey: string | null = null;

  constructor(private readonly app: SurfaceComputeFramesDeps) {}

  /** The session's renderer: null on WebGL, and until it is ready. */
  get renderer(): SurfaceComputeRenderer | null {
    return this.current;
  }

  /** Whether a preview is being drawn or asked for. */
  get previewActive(): boolean {
    return this.previewing || this.previewDue;
  }

  /** Whether the previews' loop runs, so that nothing else may begin. */
  get previewInFlight(): boolean {
    return this.previewing;
  }

  get finishInFlight(): boolean {
    return this.finishing;
  }

  get progress(): SurfaceComputeProgress {
    return {
      preview: this.previewDone,
      finished: this.finishedDone,
      pass: this.finishedPass,
      passes: this.finishedPasses,
    };
  }

  /** Whether a preview has shown the system that the session has now. */
  get showsTarget(): boolean {
    return (
      this.current !== null &&
      this.shownRevision === this.current.targetRevision
    );
  }

  /** The session draws with this renderer from now on. */
  begin(renderer: SurfaceComputeRenderer): void {
    this.current = renderer;
  }

  /** The session is over. */
  end(): void {
    this.current?.destroy();
    this.current = null;
    this.previewDue = false;
    this.completing = false;
    this.finishing = false;
    this.clipKey = null;
    this.finishedDone = null;
    this.previewDone = null;
    this.app.settle.forgetRays();
  }

  /** Call off whatever is being drawn. */
  cancel(): void {
    this.current?.cancel();
  }

  /** The scene changed: a clip may not show its last picture again. */
  forgetClipFrame(): void {
    this.clipKey = null;
  }

  /**
   * Draw a preview of the view as it is now. While one is being drawn this
   * only notes that another is due, so a drag shows pictures as fast as they
   * finish, each of the newest view, instead of starting over with every move
   * and never finishing one.
   */
  preview(): void {
    this.previewDue = true;
    if (this.previewing) {
      // The preview without a time limit has to be called off; waiting for it
      // could take minutes. The others end soon by themselves, and calling one
      // off would lose the measurement just when the view moves.
      if (this.completing) this.current?.cancel();
      return;
    }
    void this.drawPreviews();
  }

  /** Give up on the preview, for the finished picture is wanted now. */
  dropPreview(): void {
    this.previewDue = false;
    this.current?.cancel();
  }

  /**
   * One preview for every change of the view, and where the smallest size does
   * not fit the time limit and the view rests, one more without the limit.
   *
   * Cutting a preview short gets the next one a smaller size. At the smallest
   * there is none to get, and a view at rest was left with a picture that was
   * mostly backdrop until the finished one came, minutes later. On a device
   * with a slow WebGPU that was every preview of every folded scene. The last
   * one shows what it has as it goes, says how far it is, and can be skipped.
   * What it costs, measured: docs/surface-strip-pipeline.md.
   */
  private async drawPreviews(): Promise<void> {
    const { scene } = this.app;
    const renderer = this.current;
    if (!renderer) {
      this.previewDue = false;
      return;
    }
    this.previewing = true;
    let lastDue = false;
    try {
      // With the renderer taken, `previewDue` stays set. A PNG at more than 1x
      // resizes the canvas back afterwards, which asks again, and one at 1x has
      // put a finished picture of this same view on screen.
      while ((this.previewDue || lastDue) && !this.app.held()) {
        if (this.app.swapDue()) {
          await this.app.nextFrame();
          continue;
        }
        // A change of the view comes before finishing the last one.
        const last = !this.previewDue;
        this.previewDue = false;
        lastDue = false;
        if (this.current !== renderer) return;
        renderer.cancel();
        const spec = scene.surface.surfaceComputeFrameSpec("preview");
        const revision = renderer.targetRevision;
        const start = performance.now();
        this.completing = last;
        const frame = await renderer.renderFrame(spec, {
          motion: "live",
          lightOnly: scene.surface.surfaceExposed,
          ...(last
            ? this.lastPreview(renderer, spec)
            : this.quickPreview(spec, start)),
        });
        this.completing = false;
        this.previewDone = null;
        if (this.current !== renderer || !this.app.active()) return;
        if (!frame) continue;
        this.present(spec, frame);
        this.shownRevision = revision;
        lastDue = this.judgePreview(
          frame,
          // A faded scene is several frames, and the size is judged on one of
          // them: most of a small frame is waiting for the card, which no
          // smaller one gets back (RX 7900 XTX, dragging the Menger sponge
          // with a faded map: 250 ms a preview at 77x49, 300 ms at 242x154).
          // Real light allows for that itself, and is told the picture's own
          // time: the first of a move also waits for the last piece of the
          // finished picture that it interrupts.
          spec.realLight
            ? frame.wallMs
            : (performance.now() - start) / (frame.opacityStates ?? 1),
          last,
        );
        console.debug(previewLine(frame, last));
      }
    } catch (error: unknown) {
      // The renderer answers null for whatever goes wrong inside it, a lost
      // device included, so what arrives here is our own mistake. The finished
      // picture that follows meets it again, and moves to WebGL if it stays.
      if (this.current !== renderer) return;
      console.warn("Surface compute preview failed unexpectedly.", error);
    } finally {
      this.previewing = false;
      this.completing = false;
      this.previewDone = null;
      // A session that began while this wound down asked for its first
      // preview, and found the loop still taken.
      if (this.previewDue && this.current !== renderer) {
        void this.drawPreviews();
      }
    }
  }

  private present(
    spec: SurfaceComputeFrameSpec,
    { pixels, width, height, layers, light }: SurfaceComputeFrame,
  ): void {
    this.app.scene.surface.presentSurfaceComputeFrame(
      pixels,
      width,
      height,
      layers,
      spec,
      { light },
    );
    this.app.onPresented();
  }

  /** What a quick preview is drawn with. */
  private quickPreview(
    spec: SurfaceComputeFrameSpec,
    start: number,
  ): Partial<SurfaceComputeFrameOptions> {
    return {
      budgetMs: PREVIEW_BUDGET_MS,
      ...(spec.realLight
        ? {
            onHeldProgress: (done: number, total: number) => {
              if (performance.now() - start > PREVIEW_TELL_MS) {
                this.previewDone = done / total;
              }
            },
          }
        : {}),
      // A glass picture whose rays have all had their turn only waits for the
      // slowest of them, and a view that has moved on gains nothing from that.
      endTail: () => this.previewDue,
    };
  }

  /** What a preview without a time limit is drawn with: it shows what it has
   * and says how far it is, like the finished picture. */
  private lastPreview(
    renderer: SurfaceComputeRenderer,
    spec: SurfaceComputeFrameSpec,
  ): Partial<SurfaceComputeFrameOptions> {
    const tell = (done: number, total: number): void => {
      this.previewDone = total > 0 ? done / total : null;
    };
    return {
      onHeldProgress: tell,
      onProgress: (pixels, layers, done, total, light) => {
        if (this.current !== renderer || !this.app.active()) return;
        this.app.scene.surface.presentSurfaceComputeFrame(
          pixels,
          spec.width,
          spec.height,
          layers,
          spec,
          { light },
        );
        tell(done, total);
      },
    };
  }

  /** Let the picture's time decide the size of the next. Returns whether the
   * same one is due again without a time limit. */
  private judgePreview(
    frame: SurfaceComputeFrame,
    ms: number,
    last: boolean,
  ): boolean {
    // The one without a limit says nothing about the size: it is the picture
    // that did not fit, drawn with the view at rest, and its minutes would hold
    // the next previews small long after that view is gone.
    if (last) return false;
    const { scene } = this.app;
    // Glass cut off while it waits for its slowest rays: those are as slow at
    // any size, and a smaller one only starts cold again (the 3D glass scene's
    // first preview, 480x270, was cut at 2 s, and 112x63 still took 0.86 s).
    // Called off for a newer view, its time up to there is that size's own.
    // Cut by the limit it says nothing, and at rest it runs again as it is.
    const tail = frame.truncated ? frame.transport?.tailCut : undefined;
    if (tail === "yielded") scene.surface.sampleSurfaceComputeCost(ms, false);
    if (tail !== undefined) return tail === "budget" && !this.previewDue;
    const smaller = scene.surface.sampleSurfaceComputeCost(
      ms,
      frame.truncated,
      frame.realLight?.fixedMs,
    );
    if (!frame.truncated) return false;
    // Cut short, so draw it again: nothing else will ask at a view at rest,
    // and the pane would hold a picture that is mostly backdrop until the
    // finished one comes (45 s of black on a slow WebGPU, where the preview
    // took 0.4 s on a fast one). At a smaller size it usually fits. Where
    // there is none, any preview cut short ends here, and the one without a
    // limit takes over; it is never cut, so this ends.
    if (smaller === null) return true;
    this.previewDue = true;
    return false;
  }

  /** Draw the finished picture of the view as it is now. */
  async finish(): Promise<void> {
    const { scene, settle } = this.app;
    const renderer = this.current;
    if (!renderer || this.finishing || this.app.held()) return;
    this.finishing = true;
    settle.forgetRays();
    const passes = this.app.samples();
    this.finishedPasses = passes;
    const tell = (done: number, total: number): void => {
      this.finishedDone = total > 0 ? done / total : null;
    };
    try {
      renderer.cancel();
      const spec = scene.surface.surfaceComputeFrameSpec("full");
      const frame = await renderer.renderFrame(spec, {
        // Worth more than one sample a pixel, for it is what a view at rest
        // shows in the end, and the speckle of the escape-time objects is
        // smaller than a pixel. The first pass is what one sample would be.
        samples: passes,
        lightOnly: scene.surface.surfaceExposed,
        // Tens of seconds, for a folded scene: the picture grows on screen, the
        // rays that are done over the backdrop of the others.
        onHeldProgress: (done, total) => {
          if (this.current === renderer) tell(done, total);
        },
        onProgress: (pixels, layers, done, total, light) => {
          if (this.current !== renderer || !this.app.active()) return;
          scene.surface.presentSurfaceComputeFrame(
            pixels,
            spec.width,
            spec.height,
            layers,
            spec,
            { light },
          );
          tell(done, total);
          // `done` runs through all the passes, and ends exactly on the last.
          this.finishedPass =
            total > 0
              ? Math.min(passes, Math.floor((done / total) * passes) + 1)
              : null;
        },
      });
      if (this.current !== renderer || !this.app.active()) return;
      if (!frame) return;
      this.present(spec, frame);
      const { counts, exhaustedIndices } = frame;
      const rays = frame.width * frame.height;
      const drawn = counts.hit + counts.plane;
      settle.lightingVisibility = frame.lightingVisibility ?? null;
      settle.census = exactSurfaceRayCensus(
        rays,
        drawn,
        counts.miss,
        counts.exhausted,
        exhaustedIndices,
      );
      settle.land(frame.truncated || rays === 0 ? null : drawn / rays);
      this.app.onFinished(frame);
      console.debug(finishedLine(frame));
    } catch (error: unknown) {
      // As in the previews, the renderer never throws, and a lost device tells
      // the session itself. So this is our own mistake, and it would meet every
      // later picture too: go on without WebGPU.
      if (this.current !== renderer || renderer.lost) return;
      console.warn(
        "Surface compute settle failed unexpectedly; re-entering via the WebGL tracer.",
        error,
      );
      this.app.onBroken();
    } finally {
      this.finishing = false;
      this.finishedDone = null;
      this.finishedPass = null;
    }
  }

  /**
   * Put the full picture for a clip's next frame on screen, before the frame is
   * painted and encoded. A clip that rests on one view shows the last picture
   * again.
   *
   * One sample a pixel: a clip is hundreds of these, and motion hides what it
   * does to an edge.
   */
  async drawClipFrame(): Promise<void> {
    const { scene } = this.app;
    const renderer = this.current;
    if (!renderer) return;
    const spec = scene.surface.surfaceComputeFrameSpec("full");
    const facts = this.app.facts();
    const key = surfaceComputeForceFrameKey(
      spec,
      facts.sphereInversion,
      facts.sphairahedron,
      renderer.targetRevision,
    );
    if (key === this.clipKey) return;
    renderer.cancel();
    const frame = await renderer.renderFrame(spec, {
      motion: "clip",
      lightOnly: scene.surface.surfaceExposed,
    });
    if (!frame || this.current !== renderer) return;
    this.present(spec, frame);
    this.clipKey = key;
  }

  /** Draw the picture of a saved PNG at its own size, off screen, in as many
   * bands as the card needs. Null when it was called off. */
  savePng(
    renderer: SurfaceComputeRenderer,
    scale: number,
    run: ExportRun,
  ): Promise<ExportImage | null> {
    return this.app.scene.surface.captureSurfaceComputeFrame(
      scale,
      async (spec, band) => {
        // Cancel calls off the band being drawn. This is for the next one.
        if (run.cancelled) return null;
        renderer.cancel();
        const start = performance.now();
        const tell = (done: number, total: number): void => {
          run.report(
            total > 0 ? (band.index + done / total) / band.count : null,
          );
        };
        const frame = await renderer.renderFrame(spec, {
          // How far it is, and not what it looks like so far: the picture goes
          // on the canvas once, at its own size, when it is read back.
          onProgress: (_pixels, _layers, done, total) => {
            tell(done, total);
          },
          onHeldProgress: tell,
          progressIntervalMs: EXPORT_REPORT_MS,
          // It neither starts from the picture on screen nor leaves one there.
          capture: true,
          lightOnly: band.lightOnly,
          // The samples of the picture it was saved from. Jagged edges stay as
          // jagged at any size (measured), so fewer would look worse than the
          // screen did.
          samples: this.app.samples(),
        });
        if (!frame) return null;
        console.debug(
          `Surface compute export tile ${String(band.index + 1)}/${String(band.count)} ` +
            `${String(frame.width)}x${String(frame.height)}: ` +
            `${(performance.now() - start).toFixed(0)}ms wall, ` +
            `${String(frame.passes)} passes, hit ${String(frame.counts.hit)}`,
        );
        return {
          pixels: frame.pixels,
          ...(frame.layers ? { layers: frame.layers } : {}),
          ...(frame.light ? { light: frame.light } : {}),
        };
      },
    );
  }
}
