/**
 * What a running Surface session draws in each frame of the page, on either
 * engine: a quick preview while the view moves, the finished picture once it
 * has rested for a moment, and nothing at all after that.
 *
 * WebGPU draws while the page goes on and answers later; those pictures are
 * surface-compute-frames.ts, which this holds. WebGL draws a few strips in
 * every frame of the page, and the scene keeps its place. Both follow the one
 * clock here (render-tier.ts), and both give way to whatever has the tracer to
 * itself: a saved PNG, a clip, or the look-up of a place that was clicked.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import type { SceneVeil } from "./picture-scene-veil";
import type { Vec3 } from "../shape/vec";
import type { ExportRun } from "../browser/export-progress";
import type { GlassPanel } from "./glass-panel";
import { createRenderTierScheduler } from "../surface/render-tier";
import type { ExportImage } from "../browser/scene-image";
import type { FractalScene } from "./scene";
import type { SurfaceParams } from "../surface/surface-params";
import {
  SurfaceComputeFrames,
  type SurfaceComputeFramesDeps,
} from "../surface/surface-compute-frames";
import {
  glassComputeProgress,
  surfaceComputeRow,
  surfaceWebglRow,
} from "../surface/surface-progress";
import { SurfaceSettle } from "../surface/surface-settle";
import type { SurfaceSessionFacts } from "./surface-session-facts";
import type { Ui } from "./ui";

export interface SurfaceFramesDeps extends Omit<
  SurfaceComputeFramesDeps,
  "facts" | "scene" | "settle" | "held" | "onPresented"
> {
  /** What the running session decided at its start. */
  readonly facts: () => SurfaceSessionFacts;
  readonly scene: SurfaceComputeFramesDeps["scene"] &
    Pick<FractalScene, "clearRenderNeeded" | "invalidate" | "needsRender"> & {
      readonly surface: SurfaceCalls<
        | "abandonSurfacePreview"
        | "abandonSurfaceSettle"
        | "beginSurfaceSettle"
        | "captureSurfaceFrame"
        | "presentSettledSurface"
        | "presentSurfaceComposite"
        | "renderSurface"
        | "representSurfaceComputeFrame"
        | "setSurfaceParams"
        | "stepSurfacePreview"
        | "stepSurfaceSettle"
        | "surfaceCoveredFraction"
        | "surfacePlaceAt"
        | "surfacePreviewActive"
        | "surfaceRealLight"
        | "surfaceRenderProgress"
        | "surfaceSettleActive"
        | "takeSurfaceSettleContextLost"
      >;
    } & { readonly veil: Pick<SceneVeil, "opaque"> };
  readonly ui: Pick<Ui, "flashToast" | "setSurfaceProgress"> & {
    readonly glass: Pick<GlassPanel, "setProgress">;
  };
  /** Whether the session draws exact spheres for Glass, whose panel has a
   * progress row of its own. */
  readonly inGlass: () => boolean;
  /** Whether the session can draw yet: its tracer takes a while to be ready. */
  readonly canDraw: () => boolean;
  /** Whether the canvas is being recorded, which needs it painted even while
   * nothing changes. */
  readonly recording: () => boolean;
  /** Whether a timeline leg fades in over a picture at rest (leg-dip.ts). */
  readonly fadingIn: () => boolean;
  /** Whether the open panel moves the view aside. */
  readonly viewMovedAside: () => boolean;
  readonly showError: (message: string) => void;
}

export class SurfaceFrames {
  readonly settle: SurfaceSettle;
  readonly compute: SurfaceComputeFrames;
  /** Whether a moving view shows quick previews. Off, the last picture stays
   * until the view rests, and the finished one starts at once. */
  previews = true;
  /** A saved PNG or a clip has the tracer to itself. It hands control back to
   * the page between its pieces, so that it can be called off, and frames of
   * the page go by meanwhile: none of them may touch what it draws with. */
  captureHeld = false;
  /** So does the look-up of a clicked place, for a moment. */
  private lookingUp = false;
  private readonly clock = createRenderTierScheduler();
  /** The WebGL session owes its first preview. The scene's own note that it
   * needs drawing can be used up by another draw before the clock reads it,
   * and with no move of the view to follow, the session would show nothing. */
  private webglPreviewDue = false;
  private firstPicture?: () => void;

  private presented(): void {
    const notify = this.firstPicture;
    this.firstPicture = undefined;
    notify?.();
  }

  constructor(private readonly app: SurfaceFramesDeps) {
    this.settle = new SurfaceSettle(() => {
      const { blankNotice } = app.facts();
      if (blankNotice !== null) app.ui.flashToast(blankNotice);
    });
    this.compute = new SurfaceComputeFrames({
      ...app,
      onPresented: () => this.presented(),
      settle: this.settle,
      held: () => this.captureHeld || this.lookingUp,
    });
  }

  /** What the probe tells of the WebGL arm's debt. */
  get firstPreviewDue(): boolean {
    return this.webglPreviewDue;
  }

  /** A session starts: nothing of the last one's pictures counts any more. */
  reset(): void {
    this.firstPicture = undefined;
    this.clock.reset();
    this.webglPreviewDue = false;
    this.settle.clear();
  }

  /**
   * The session can draw. Show its first picture without waiting for the view
   * to move: whatever moved it at the start is over by now, and asked for
   * pictures that nothing could draw yet.
   */
  drawFirst(onPresented?: () => void): void {
    this.firstPicture = onPresented;
    if (this.compute.renderer === null) this.webglPreviewDue = true;
    else if (this.previews) this.compute.preview();
    else this.settle.due = true;
  }

  /**
   * One frame of the page. `force` is a frame of an exported clip, which shows
   * the finished picture whatever the clock says.
   */
  tick(now: number, force: boolean): void {
    if (this.captureHeld || this.lookingUp) {
      // Only the progress row, which a dialog has taken over: "Full detail
      // 43%" would stay behind it and outlive what it told of.
      this.tellProgress();
    } else if (this.compute.renderer !== null) {
      this.tickCompute(now, force);
      this.tellProgress();
    } else if (force) this.forceWebgl();
    else this.tickWebgl(now);
  }

  /** The full picture for the next frame of a clip of the view's own motion.
   * Such a clip holds the tracer, so {@link tick} leaves it alone. */
  async drawClipFrame(): Promise<void> {
    if (this.compute.renderer !== null) return this.compute.drawClipFrame();
    // What is being drawn on screen is NOT abandoned here. The frame does that
    // itself, once it has priced itself by what the last full one cost. With
    // that gone the price came from the last preview, and one of 57x38 pixels,
    // nearly all waiting, had a frame of 0.1 s refused as "~3 min of GPU time".
    this.settle.clear();
    this.app.scene.surface.renderSurface("full");
    this.presented();
  }

  private tickCompute(now: number, force: boolean): void {
    const { scene } = this.app;
    const { compute, settle } = this;
    if (force) {
      // `drawClipFrame` has drawn it by now. Painting it once more puts the
      // paint and the encoding into one task.
      scene.surface.representSurfaceComputeFrame();
      return;
    }
    const tier = this.clock.frame(now, scene.needsRender);
    if (tier === "preview") {
      scene.clearRenderNeeded();
      settle.clear();
      compute.forgetClipFrame();
      if (this.previews) compute.preview();
      // The picture of the view before stops here. A preview would have
      // stopped it, and without one it would go on, and land on the old.
      else compute.cancel();
    } else if (tier === "full") settle.due = true;
    if (settle.due && !compute.previewInFlight) {
      settle.due = false;
      void compute.finish();
    }
    if (
      this.app.recording() &&
      !compute.previewInFlight &&
      !compute.finishInFlight
    ) {
      scene.surface.representSurfaceComputeFrame();
    }
  }

  private forceWebgl(): void {
    const { scene } = this.app;
    // A leg's arrival rests until its fade ends, so a clip shows the last full
    // picture again under the fading veil: drawing the same one anew took about
    // 36 s a frame (SwiftShader, 4D).
    if (
      this.app.fadingIn() &&
      !scene.needsRender &&
      scene.surface.presentSurfaceComposite()
    ) {
      return;
    }
    scene.surface.abandonSurfaceSettle();
    this.settle.clear();
    // Under a veil that hides the whole picture there is none to draw.
    if (!scene.veil.opaque) {
      scene.surface.renderSurface("full");
      this.presented();
    }
  }

  private tickWebgl(now: number): void {
    const { scene } = this.app;
    const { settle } = this;
    const tier = this.clock.frame(
      now,
      scene.needsRender || this.webglPreviewDue,
    );
    if (tier === "preview") {
      scene.surface.abandonSurfaceSettle();
      settle.clear();
      if (!this.previews) {
        // The change is noted, so that the clock can come to rest.
        this.webglPreviewDue = false;
        scene.clearRenderNeeded();
      } else if (scene.surface.surfacePreviewActive) {
        // A preview can span frames of the page, and starting the next one
        // throws it away. When every move did that, a drag on a slow renderer
        // painted nothing for as long as it lasted (SwiftShader, a move every
        // 100 ms: the canvas unchanged for 6 s). So finish this one. It keeps
        // the view it began with, and the change stays noted: the next preview
        // starts from the newest view, as on WebGPU.
        scene.surface.stepSurfacePreview();
      } else {
        this.webglPreviewDue = false;
        scene.surface.renderSurface("preview");
      }
    } else {
      // A preview still on its way goes first: it is the quickest whole picture
      // of this view, and what the finished one starts from.
      if (tier === "full") settle.due = true;
      if (scene.surface.surfacePreviewActive)
        scene.surface.stepSurfacePreview();
    }
    if (
      settle.due &&
      !scene.surface.surfacePreviewActive &&
      // Skipping a preview starts the finished picture at once, and the clock's
      // own word that it is time comes later. It must not start it again.
      !scene.surface.surfaceSettleActive
    ) {
      settle.due = false;
      // Without previews there is none of this view to start from, so the last
      // finished picture stays below.
      scene.surface.beginSurfaceSettle(this.previews ? "preview" : "hold");
    }
    this.tellProgress();
    if (scene.surface.surfaceSettleActive) {
      if (scene.surface.stepSurfaceSettle()) this.landWebgl();
    } else if (this.app.recording() && !scene.surface.surfacePreviewActive) {
      if (settle.done) scene.surface.presentSettledSurface();
      else if (this.previews) scene.surface.renderSurface("preview");
    }
  }

  private landWebgl(): void {
    const { scene } = this.app;
    if (scene.surface.takeSurfaceSettleContextLost()) {
      // Nothing was drawn, and a dark pane would read as an empty scene.
      console.warn("Surface render: the WebGL context was lost mid-frame.");
      this.app.showError(
        "WebGL context lost — the frame did not render. Try reloading.",
      );
    } else {
      // Only a completed WebGL mean can be re-presented by a thumbnail
      // without a synchronous trace that interrupts the strip pump.
      this.presented();
    }
    this.settle.land(scene.surface.surfaceCoveredFraction);
  }

  private tellProgress(): void {
    const { scene, ui } = this.app;
    const { progress, renderer } = this.compute;
    if (renderer === null) {
      ui.setSurfaceProgress(
        surfaceWebglRow(
          scene.surface.surfaceRenderProgress(),
          this.app.facts().webglDetail,
        ),
      );
    } else if (this.app.inGlass()) {
      const row = glassComputeProgress(progress, this.settle.done);
      ui.glass.setProgress(row.text, row.fraction);
    } else {
      ui.setSurfaceProgress(
        surfaceComputeRow(progress, {
          software: renderer.software,
          realLight: scene.surface.surfaceRealLight,
        }),
      );
    }
  }

  /**
   * Give up on the preview being drawn and start the finished picture NOW: the
   * progress row's Skip, and what switching the previews off does to the one
   * under way. The next move of the view previews as usual. Nothing happens
   * where no preview is being drawn; skipping a finished picture would only
   * start it over.
   */
  skipPreview(): void {
    if (!this.app.active() || !this.app.canDraw()) return;
    const { scene } = this.app;
    if (this.compute.renderer !== null) {
      if (!this.compute.previewActive) return;
      this.compute.dropPreview();
    } else {
      if (!scene.surface.surfacePreviewActive) return;
      scene.surface.abandonSurfacePreview();
    }
    this.settle.due = true;
  }

  /** Draw the view as it stands again, in a new light. */
  relight(params: SurfaceParams): void {
    const { scene } = this.app;
    this.compute.cancel();
    this.compute.forgetClipFrame();
    this.settle.clear();
    scene.surface.abandonSurfaceSettle();
    scene.surface.abandonSurfacePreview();
    scene.surface.setSurfaceParams(params);
    scene.invalidate();
  }

  /** The picture of a saved PNG, or null when it was called off. */
  async savePng(scale: number, run: ExportRun): Promise<ExportImage | null> {
    const { scene } = this.app;
    // Which engine draws is known once the session has drawn, which the export
    // waited for.
    const { renderer } = this.compute;
    const image = await (renderer
      ? this.compute.savePng(renderer, scale, run)
      : scene.surface.captureSurfaceFrame(scale, {
          onProgress: (fraction) => {
            run.report(fraction);
          },
          cancelled: () => run.cancelled,
        }));
    // That stopped whatever was being drawn on screen. The saved picture stands
    // in for it only where there is one and it shows the same view, which it
    // does not beside an open panel.
    if (!this.settle.done && (image === null || this.app.viewMovedAside())) {
      scene.invalidate();
    }
    return image;
  }

  /**
   * The place that a point of the picture shows, from 0 to 1 across and up:
   * null for the backdrop, and undefined where nothing can be said.
   */
  async placeAt(across: number, up: number): Promise<Vec3 | null | undefined> {
    if (this.captureHeld || !this.app.canDraw()) return undefined;
    const { scene } = this.app;
    const { renderer } = this.compute;
    const session = this.app.facts();
    let place: Vec3 | null;
    this.lookingUp = true;
    try {
      if (renderer) {
        const spec = scene.surface.surfaceComputeFrameSpec("full");
        place = await renderer.placeAt(spec, [
          Math.min(Math.floor(across * spec.width), spec.width - 1),
          Math.min(Math.floor(up * spec.height), spec.height - 1),
        ]);
      } else {
        place = await scene.surface.surfacePlaceAt([
          2 * across - 1,
          2 * up - 1,
        ]);
      }
    } finally {
      this.lookingUp = false;
    }
    if (session !== this.app.facts() || !this.app.active()) return undefined;
    // The look-up stopped whatever was being drawn.
    if (!this.settle.done) scene.invalidate();
    return place;
  }
}
