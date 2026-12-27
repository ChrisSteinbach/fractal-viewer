import type { SolidScene } from "./solid-scene";
import { DRAW_SIZE } from "./surface-scene-job";
import {
  repaintWhenEmptied,
  exportImageFrom,
  type ExportImage,
} from "./scene-image";
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import {
  backgroundColorAt,
  backgroundImageUv,
  backgroundMeanColor,
  backgroundRadialScale,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../fractal/background-shape";
import type { BackgroundShapeSpec } from "../fractal/background-shape";
import { clamp } from "../fractal/vec";

import {
  backgroundGradientsEqual,
  DEFAULT_BACKGROUND,
  resolveBackground,
} from "./background";
import type { BackgroundGradient, BackgroundShape } from "./background";
import { rgbToHex } from "../fractal/palette";
import { type TraceBackgroundImage } from "../fractal/surface-background-layer";
import { flameBackdropWindow } from "./flame-backdrop-generator";
import type {
  FlameBackdropImage,
  FlameBackdropWindow,
} from "./flame-backdrop-generator";

export interface PictureHost {
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly solid: Pick<
    SolidScene,
    "background" | "backgroundImage" | "backgroundShape"
  >;
  renderNeeded: boolean;
  backgroundChanged(): void;
  paintVeil(): void;
  invalidate(): void;
  imageLost(): void;
}

/** One backdrop for all modes. Flame and Glass reuse a single canvas and
 * texture, but only Flame composites its centered picture over the backdrop. */
export class PictureScene {
  // The scene backdrop: ONE mutable canvas-backed gradient texture,
  // repainted in place by setBackground — every render style shows it, and
  // the flame composite / capture underlays / compute frame spec all read the
  // same `backdrop` stops, so no path can disagree about what's behind the
  // attractor.
  private _backdrop: BackgroundGradient = resolveBackground(DEFAULT_BACKGROUND);
  // The backdrop's gradient SHAPE — orthogonal to `backdrop`'s
  // colors, see setBackground. Kept alongside it for the same reason:
  // applyFogColor, resize and every GLSL push need to know the CURRENT
  // shape, not just the current stops.
  private _backdropShape: BackgroundShape = "linear";
  /** The generated backdrop is transient render state. Its bytes are an
   * immutable 256x256 snapshot so Surface's host compositor and a capture
   * spanning multiple event turns can keep a stable source by reference. */
  private _backdropImage: TraceBackgroundImage | null = null;
  private _backdropImageMean: readonly [number, number, number] = [0, 0, 0];
  /** The delivered flame image as drawn, for the centered projection. What
   * the canvas and {@link backdropImage} hold is this image PLACED for the
   * live projection ({@link placeFlameBackdrop}). */
  private backdropSource: HTMLCanvasElement | null = null;
  /** The image itself, to paint that canvas again if it is lost. */
  private backdropPixels: ImageData | null = null;
  /** The window {@link backdropCanvas} currently shows of the source. */
  private backdropWindow: FlameBackdropWindow | null = null;
  /** Recent placements of the current source. A capture lifts the panel
   * inset and puts it back; returning the SAME image object is what keeps
   * the Surface compositor from reading that round trip as an edit. */
  private readonly backdropPlacements = new Map<
    string,
    TraceBackgroundImage & { readonly rgba: Uint8ClampedArray<ArrayBuffer> }
  >();
  private backdropRevision = 0;
  private readonly backdropCanvas: HTMLCanvasElement;
  private readonly backdropCtx: CanvasRenderingContext2D | null;
  readonly backdropTexture: THREE.CanvasTexture;
  // The flame mode's underlay quad — renderFlame draws it first, then the
  // screen-blended flame quad on top (see renderFlame's doc).
  private readonly backdropQuad: FullScreenQuad;
  // The flame render: a plain 2D canvas holds the tone-mapped RGBA
  // image (see `setFlameImage`) and doubles as both the CanvasTexture source
  // for on-screen display AND the Save-PNG export source (`captureFlameFrame`).
  // The 2D canvas retains true per-pixel alpha (transparent where the histogram
  // was never hit); captureFlameFrame composites it over the background color.
  private readonly flameCanvas: HTMLCanvasElement;
  private readonly flameCtx: CanvasRenderingContext2D;
  private flameTexture: THREE.CanvasTexture;
  private readonly flameMaterial: THREE.MeshBasicMaterial;
  private readonly flameQuad: FullScreenQuad;

  get backdrop() {
    return this._backdrop;
  }
  get backdropShape() {
    return this._backdropShape;
  }
  get backdropImage() {
    return this._backdropImage;
  }
  get backdropImageActive() {
    return this._backdropImage !== null;
  }
  get backdropImageMean() {
    return this._backdropImageMean;
  }
  constructor(private readonly host: PictureHost) {
    // A camera-independent vertical gradient as the scene backdrop, so the
    // cloud floats in a sense of depth instead of a flat fill. One texture,
    // repainted in place when the Background control moves.
    this.backdropCanvas = document.createElement("canvas");
    this.backdropCanvas.width = BACKDROP_CANVAS_PX;
    this.backdropCanvas.height = BACKDROP_CANVAS_PX;
    this.backdropCtx = this.backdropCanvas.getContext("2d");
    if (this.backdropCtx) {
      paintBackdropGradient(
        this.backdropCtx,
        BACKDROP_CANVAS_PX,
        BACKDROP_CANVAS_PX,
        this.backdrop,
      );
    }
    this.backdropTexture = new THREE.CanvasTexture(this.backdropCanvas);
    repaintWhenEmptied(this.backdropCanvas, () => this.repaintBackdrop());
    this.backdropQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        map: this.backdropTexture,
        depthTest: false,
        depthWrite: false,
      }),
    );
    // 1x1 until the first setFlameImage call sizes it to the actual render.
    this.flameCanvas = document.createElement("canvas");
    this.flameCanvas.width = 1;
    this.flameCanvas.height = 1;
    const flameCtx = this.flameCanvas.getContext("2d");
    if (!flameCtx) {
      throw new Error("2D canvas context unavailable for the flame renderer.");
    }
    this.flameCtx = flameCtx;
    repaintWhenEmptied(this.flameCanvas, () => this.host.imageLost());
    this.flameTexture = flameCanvasTexture(this.flameCanvas);
    this.flameMaterial = new THREE.MeshBasicMaterial({
      map: this.flameTexture,
      depthTest: false,
      depthWrite: false,
      // SCREEN-composite the flame over the backdrop quad renderFlame draws
      // first: out = flame + bg·(1 − flame), per channel. Over a black
      // backdrop this reduces to the flame bytes exactly (the look before the
      // backdrop was persisted), zero-hit pixels show pure backdrop, and
      // near-zero densities fade smoothly into it — no coverage/alpha needed,
      // which matters because tonemapFlame writes binary alpha (255 wherever
      // any density landed). The same composite is exactly expressible in the
      // 2D-canvas capture paths (globalCompositeOperation "screen" — see
      // captureFlameFrame/thumbnailFrom), so captures match the live view
      // byte for byte.
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
    });
    this.flameQuad = new FullScreenQuad(this.flameMaterial);
  }

  /** Flame is centered for export, Glass already includes the live inset. */
  flameThumbnail(maxDim: number): string {
    return thumbnailFrom(
      this.flameCanvas,
      maxDim,
      this.backdrop,
      this.backdropShape,
      "screen",
      this.backdropImageActive ? this.backdropCanvas : null,
    );
  }
  thumbnail(
    frame: HTMLCanvasElement | "glass",
    maxDim: number,
    widthFraction = 1,
  ): string {
    return thumbnailFrom(
      frame === "glass" ? this.flameCanvas : frame,
      maxDim,
      this.backdrop,
      this.backdropShape,
      "source-over",
      null,
      widthFraction,
    );
  }

  renderBackdrop(): void {
    this.backdropQuad.render(this.host.renderer);
  }
  meanColor() {
    return this.backdropImage !== null
      ? this.backdropImageMean
      : backgroundMeanColor(
          this.backdrop,
          this.backgroundShapeSpecForImage(
            this.host.viewportWidth,
            this.host.viewportHeight,
          ),
        );
  }
  /**
   * The current backdrop shape as a {@link BackgroundShapeSpec} for a canvas
   * (or GLSL fragment shader viewport) whose own pixel dimensions ARE the
   * full image it represents — the live viewport, a flame capture canvas
   * at its own accumulation size, a downscaled thumbnail — so `scale`
   * comes from {@link backgroundRadialScale} of THAT `width`/`height`, not
   * some other buffer's. Linear ignores both and returns the bare kind.
   */
  backgroundShapeSpecForImage(
    width: number,
    height: number,
  ): BackgroundShapeSpec {
    return this.backdropShape === "linear"
      ? { kind: "linear" }
      : {
          kind: "radial",
          center: DEFAULT_BACKGROUND_SHAPE_CENTER,
          scale: backgroundRadialScale(width, height),
        };
  }

  /**
   * Set the scene backdrop and its shape: repaint the gradient
   * texture in place, re-derive the fog color from the new midpoint
   * (surfaces must haze into what's actually behind them), and
   * push the miss-gradient uniforms to the three GLSL tracers. The flame
   * composite, the capture/thumbnail underlays and the WebGPU compute frame
   * spec all read `this.backdrop`/`this.backdropShape`, so one call moves
   * every renderer at once. Cheap and live-reactive (a uniform write + a
   * small canvas repaint) — safe to call per frame during a background
   * crossfade (which never changes `shape` mid-fade — see
   * `background.ts`'s `BackgroundTween` doc).
   *
   * `shape`'s SCALE is derived from the LIVE VIEWPORT, not the
   * small backdrop canvas's own resolution — see
   * {@link backgroundShapeSpecForImage} and {@link paintBackdropGradient}'s
   * doc for why that is what keeps the vignette circular in real pixels
   * once the canvas is stretched to fit. `resize` re-applies this same
   * geometry when the viewport's aspect moves without the stops/shape
   * changing.
   */
  setBackground(
    stops: BackgroundGradient,
    shape: BackgroundShape = "linear",
  ): void {
    if (
      backgroundGradientsEqual(this.backdrop, stops) &&
      this.backdropShape === shape &&
      !this.backdropImageActive
    ) {
      return;
    }
    this._backdrop = stops;
    this._backdropShape = shape;
    this.backdropSource = null;
    this.backdropPixels = null;
    this._backdropImage = null;
    this.backdropWindow = null;
    this.backdropPlacements.clear();
    this.host.backgroundChanged();
    this.paintBackdrop();

    const spec = this.backgroundShapeSpecForImage(
      this.host.viewportWidth,
      this.host.viewportHeight,
    );
    // Surface tracers snapshot their backdrop when a frame is ARMED. A live
    // edit must only move the compositor while that expensive frame remains
    // valid; mutating their uniforms here would tear a scissored frame across
    // old/new backgrounds. Solid still shades directly to the canvas.
    this.host.solid.background(stops, spec);
  }

  /**
   * Publish the latest low-budget flame render as the active scene backdrop.
   * The display canvas keeps its construction-time 256x256 dimensions: Three
   * allocates immutable texture storage for a CanvasTexture, so resizing that
   * canvas after first upload can silently leave the old GPU allocation bound.
   * A viewport-shaped worker image is therefore resampled into the fixed
   * canvas, and the exact resampled bytes become Surface's immutable source.
   *
   * The image must be drawn from {@link flameProjectionMatrix}; it is
   * then placed for whatever projection is live, so the panel, a capture and
   * a thumbnail all line up without a render of their own.
   */
  setFlameBackdropImage(image: FlameBackdropImage): void {
    const source = document.createElement("canvas");
    source.width = image.width;
    source.height = image.height;
    const sourceCtx = source.getContext("2d");
    if (!sourceCtx || !this.backdropCtx) return;
    this.backdropPixels = new ImageData(image.rgba, image.width, image.height);
    sourceCtx.putImageData(this.backdropPixels, 0, 0);
    repaintWhenEmptied(source, () => this.repaintBackdrop());
    this.backdropSource = source;
    this.backdropWindow = null;
    this.backdropPlacements.clear();
    this.placeFlameBackdrop();
    this._backdropImageMean = image.meanRgb;
    this.host.backgroundChanged();

    this.host.solid.backgroundImage();
  }

  /** The live projection's window on an image drawn for the centered view:
   * the generated backdrop and the Flame render. */
  private liveWindow(): FlameBackdropWindow {
    const e = this.host.camera.projectionMatrix.elements;
    return flameBackdropWindow(
      e[0],
      e[8],
      e[5],
      this.host.viewportWidth / this.host.viewportHeight,
    );
  }

  /** Diagnostics: the window painted, beside the one the camera needs. */
  flameBackdropPlacement(): {
    placed: FlameBackdropWindow | null;
    live: FlameBackdropWindow;
  } {
    return {
      placed: this.backdropImageActive ? this.backdropWindow : null,
      live: this.liveWindow(),
    };
  }

  /** Show the part of the generated image the live projection looks at.
   * Follows every projection change through {@link syncProjection}, and
   * leaves dirtying the frame to that change's own caller. */
  placeFlameBackdrop(): void {
    const source = this.backdropSource;
    const ctx = this.backdropCtx;
    if (source === null || !ctx) return;
    const window = this.liveWindow();
    const { left, width } = window;
    if (
      this.backdropWindow?.left === left &&
      this.backdropWindow.width === width
    ) {
      return;
    }
    this.backdropWindow = window;
    const size = BACKDROP_CANVAS_PX;
    const key = `${String(left)}/${String(width)}`;
    let image = this.backdropPlacements.get(key);
    if (image) {
      ctx.putImageData(new ImageData(image.rgba, size, size), 0, 0);
      // Re-inserted, so the eviction below drops the least recently used.
      this.backdropPlacements.delete(key);
    } else {
      ctx.clearRect(0, 0, size, size);
      ctx.imageSmoothingEnabled = true;
      const { width: w, height: h } = source;
      // Past the image's sides, hold its edge columns. With the panel open
      // that is half the inset on the right, all of it behind the panel.
      if (left + width > 1)
        ctx.drawImage(source, w - 1, 0, 1, h, 0, 0, size, size);
      if (left < 0) {
        ctx.drawImage(source, 0, 0, 1, h, 0, 0, (-left / width) * size, size);
      }
      ctx.drawImage(source, (-left / width) * size, 0, size / width, size);
      image = {
        width: size,
        height: size,
        rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, size, size).data),
        revision: ++this.backdropRevision,
      };
    }
    this.backdropPlacements.set(key, image);
    if (this.backdropPlacements.size > 3) {
      const [oldest] = this.backdropPlacements.keys();
      this.backdropPlacements.delete(oldest);
    }
    this._backdropImage = image;
    this.backdropTexture.needsUpdate = true;
  }

  /** Paint the gradient on the backdrop's canvas, for the live viewport. */
  private paintBackdrop(): void {
    if (!this.backdropCtx) return;
    paintBackdropGradient(
      this.backdropCtx,
      BACKDROP_CANVAS_PX,
      BACKDROP_CANVAS_PX,
      this.backdrop,
      this.backgroundShapeSpecForImage(
        this.host.viewportWidth,
        this.host.viewportHeight,
      ),
    );
    this.backdropTexture.needsUpdate = true;
  }

  /** The backdrop's canvases came back empty. A generated image has two, which
   * return in either order, so each return paints both. */
  private repaintBackdrop(): void {
    if (this.backdropImageActive && this.backdropPixels) {
      this.backdropSource
        ?.getContext("2d")
        ?.putImageData(this.backdropPixels, 0, 0);
      this.backdropWindow = null;
      this.backdropPlacements.clear();
      this.placeFlameBackdrop();
    } else this.paintBackdrop();
    this.host.invalidate();
  }

  /** Paint the active source at an arbitrary capture size. */
  private paintCurrentBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    if (this.backdropImage !== null) {
      ctx.drawImage(this.backdropCanvas, 0, 0, width, height);
      return;
    }
    paintBackdropGradient(
      ctx,
      width,
      height,
      this.backdrop,
      this.backgroundShapeSpecForImage(width, height),
    );
  }

  /**
   * Re-apply the CURRENT backdrop shape's geometry to the live viewport's
   * new aspect — called from {@link resize}. A no-op under
   * `"linear"`, whose shape has no notion of aspect at all; under
   * `"radial"` this repaints the backdrop canvas and re-pushes
   * `uBgCenter`/`uBgScale` with a freshly computed
   * {@link backgroundRadialScale}, so the vignette stays circular in real
   * pixels as the window/canvas resizes instead of stretching into an
   * ellipse between background pushes.
   */
  refreshBackgroundShapeForViewport(): void {
    if (this.backdropImageActive || this.backdropShape !== "radial") return;
    const spec = this.backgroundShapeSpecForImage(
      this.host.viewportWidth,
      this.host.viewportHeight,
    );
    this.paintBackdrop();
    this.host.solid.backgroundShape(spec);
  }

  /** Viewport-shaped worker raster for the decorative backdrop. The long
   * side is capped independently of DPR: the fixed 256px display texture is
   * intentionally low-detail and the worker must stay cheap on 4K screens. */
  flameBackdropRenderSize(maxSide = BACKDROP_CANVAS_PX): {
    width: number;
    height: number;
  } {
    const scale = Math.min(
      1,
      maxSide / Math.max(this.host.viewportWidth, this.host.viewportHeight, 1),
    );
    return {
      width: Math.max(1, Math.round(this.host.viewportWidth * scale)),
      height: Math.max(1, Math.round(this.host.viewportHeight * scale)),
    };
  }
  /**
   * Upload a Flame or Glass image (RGBA bytes, row 0 = top). Glass changes
   * resolution between moving and settled frames. WebGL texture storage
   * keeps its allocated dimensions, so resize the canvas and replace its
   * texture together. The quad scales each new texture to fill the view.
   */
  setFlameImage(
    image: Uint8ClampedArray<ArrayBuffer>,
    width: number,
    height: number,
  ): void {
    this.host.renderNeeded = true;
    if (
      this.flameCanvas.width !== width ||
      this.flameCanvas.height !== height
    ) {
      this.flameTexture.dispose();
      this.flameCanvas.width = width;
      this.flameCanvas.height = height;
      this.flameTexture = flameCanvasTexture(this.flameCanvas);
      this.flameMaterial.map = this.flameTexture;
    }
    this.flameCtx.putImageData(new ImageData(image, width, height), 0, 0);
    this.flameTexture.needsUpdate = true;
  }

  /**
   * Render the backdrop quad, then the flame quad screen-blended over it
   * (see the flame material's blending doc in the constructor) —
   * used in place of {@link render} while a flame render is active, so the
   * (frozen) 3D scene never draws. autoClear is suspended for the second
   * draw: the flame quad renders through its own pass, which would
   * otherwise clear the backdrop it is meant to composite over.
   *
   * The image is the centered view ({@link flameProjectionMatrix}); an open
   * panel slides it, with the backdrop, clear of the panel. By whole device
   * pixels, so the picture is moved and never resampled.
   */
  renderFlame(): void {
    this.host.renderNeeded = false;
    this.host.renderer.setRenderTarget(null);
    this.backdropQuad.render(this.host.renderer);
    const { x: width } = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
    this.flameTexture.offset.x =
      Math.round(this.liveWindow().left * width) / width;
    const autoClear = this.host.renderer.autoClear;
    this.host.renderer.autoClear = false;
    try {
      this.flameQuad.render(this.host.renderer);
    } finally {
      this.host.renderer.autoClear = autoClear;
    }
    this.host.paintVeil();
  }

  /** Present the opaque Glass frame with its own rendered surroundings. It
   * was traced for the live view, panel and all, so it is never slid. */
  renderGlass(): void {
    this.host.renderNeeded = false;
    this.host.renderer.setRenderTarget(null);
    this.flameTexture.offset.x = 0;
    const blending = this.flameMaterial.blending;
    this.flameMaterial.blending = THREE.NoBlending;
    try {
      this.flameQuad.render(this.host.renderer);
    } finally {
      this.flameMaterial.blending = blending;
    }
    this.host.paintVeil();
  }

  /**
   * Save-PNG source while a flame render is active. Screen-composites the
   * flame canvas over the scene backdrop gradient — the same
   * `flame + bg·(1 − flame)` blend {@link renderFlame} draws (see the flame
   * material's constructor doc), via canvas 2D's own "screen" operation, so
   * the exported PNG matches the on-screen appearance for any Background
   * choice. No `exportScale` parameter on purpose: a
   * flame session ACCUMULATES at the export size (see
   * {@link flameRenderSize}), so its canvas already is the export —
   * re-scaling here would only interpolate. It is already centered too; the
   * wrapper is there to place a generated backdrop under it the same way.
   */
  captureFlameFrame(): Promise<ExportImage | null> {
    const { width, height } = this.flameCanvas;
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d");
    if (!ctx) return Promise.resolve(null);
    this.paintCurrentBackdrop(ctx, width, height);
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(this.flameCanvas, 0, 0);
    return exportImageFrom(out);
  }

  /**
   * Leave the flame render session (a mode switch away from "flame"):
   * shrink the accumulator canvas back to its 1x1 placeholder (see the
   * constructor) and drop the texture's uploaded GPU copy — a flame
   * session ACCUMULATES AT EXPORT SIZE (see {@link setFlameImage} and
   * {@link captureFlameFrame}'s doc), so a 4x export leaves ~132MB of
   * canvas + GPU texture resident for the rest of the page's life once
   * nothing shrinks it back down. Glass shares this presentation canvas.
   * The next {@link setFlameImage}
   * call allocates the texture for the incoming raster and binds it to the
   * quad's material.
   */
  exitFlameSession(): void {
    this.flameCanvas.width = 1;
    this.flameCanvas.height = 1;
    this.flameTexture.dispose();
  }
}
/**
 * Paint the backdrop gradient across a whole canvas — the one
 * gradient-drawing routine the backdrop texture, the flame capture underlay
 * and the thumbnail underlay share, so no capture path can render
 * a different shape than the live scene. Authored in sRGB and left
 * unconverted to match the rest of the pipeline (ColorManagement is off);
 * canvas gradients/pixels are written in the same space.
 *
 * `shape.kind === "linear"` (the default) takes the LINEAR FAST PATH: the
 * canvas 2D API has a vertical ramp natively, so painting it as one
 * `createLinearGradient` call is cheaper than looping `backgroundColorAt`
 * per pixel and produces the same result for a shape that ignores `u` and
 * is monotonic in `v`. DELIBERATE Y-FLIP: canvas row 0 is the TOP of the
 * frame, i.e. `t = 1` (`addColorStop(0, ...top)` below) — the opposite of
 * every GPU site's `imageUv.y`, where row 0 is `t = 0`. Both are correct
 * for their own coordinate system; this is the one place that has to
 * remember it flips.
 *
 * `"radial"` falls to a per-pixel `backgroundColorAt` loop
 * instead — the canvas 2D API's own `createRadialGradient` has
 * no `smoothstep` easing and no per-axis scale, so it can't express this
 * shape directly. The linear fast path's Y-flip does NOT need reproducing
 * here: a radial `t` depends only on distance from a `v = 0.5`-centered
 * `center`, which is exactly symmetric under `v -> 1 - v`, so the flipped
 * and unflipped canvas conventions evaluate to the identical `t` at every
 * pixel. `width`/`height` are THIS CANVAS's own pixel dimensions — not
 * necessarily the viewport's, since the live backdrop texture is a small
 * proxy stretched to fit (see {@link FractalScene.setBackground}) while a
 * capture/thumbnail underlay paints at its own final size directly; either
 * way `shape.scale` must already be `backgroundRadialScale` of whatever
 * FULL IMAGE this canvas represents, computed by the caller.
 */
function paintBackdropGradient(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stops: BackgroundGradient,
  shape: BackgroundShapeSpec = { kind: "linear" },
): void {
  if (shape.kind === "linear") {
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, rgbToHex(stops.top));
    g.addColorStop(1, rgbToHex(stops.bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const image = ctx.createImageData(width, height);
  const data = image.data;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [u, v] = backgroundImageUv(px, py, [0, 0], [width, height]);
      const [rf, gf, bf] = backgroundColorAt(u, v, stops, shape);
      const o = (py * width + px) * 4;
      data[o] = Math.round(clamp(rf, 0, 1) * 255);
      data[o + 1] = Math.round(clamp(gf, 0, 1) * 255);
      data[o + 2] = Math.round(clamp(bf, 0, 1) * 255);
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * The backdrop canvas's pixel size — ONE size for every shape,
 * and the "one" is the load-bearing word.
 *
 * The obvious design gives each shape the canvas it wants: linear keeps its
 * shipped 4x256 vertical-ramp trick, radial gets a square. THAT IS A BUG,
 * and a silent one. three.js allocates a CanvasTexture's GPU storage with
 * IMMUTABLE `texStorage2D` (`useTexStorage = texture.isVideoTexture !==
 * true`, WebGLTextures), so the very first upload fixes the texture's
 * dimensions for its lifetime. Resizing the source canvas afterwards
 * repaints the 2D context and sets `needsUpdate`, and the new pixels simply
 * never reach the GPU: the points explorer and the flame composite keep
 * rendering the FIRST shape's backdrop forever, with no error anywhere.
 * MEASURED before the fix: switching Shape to Radial moved the solid
 * tracer's four corner luminances to a single value (a vignette) while the
 * points and flame backdrops kept the vertical ramp's top-dark/bottom-light
 * split unchanged, 14.7/15.0 against 32.9/32.9. A second, independent run
 * caught the same breakage from the other end and named the symptom: every
 * flip to Radial logged `GL_INVALID_VALUE: glCopySubTextureCHROMIUM:
 * Offset overflows texture dimensions`, from exactly the renderers that go
 * through this canvas, and never from the two that read the shape as plain
 * uniforms. THAT ERROR IS THE IMMUTABLE ALLOCATION REFUSING THE NEW SIZE,
 * and it is worth knowing it is NOT adapter-specific: `useTexStorage` is a
 * three.js policy, not a driver behaviour, so this would have shipped
 * broken on every GPU rather than only on the software rasteriser it
 * happened to be caught on.
 *
 * So the canvas is 256x256 always. The cost is a 256 KB canvas instead of a
 * 4 KB one, once; the linear ramp is unchanged where it is sampled, since
 * `createLinearGradient` still runs down the same 256 rows and every column
 * of the result is identical — 4 identical columns and 256 identical
 * columns sample the same under any filtering.
 */
const BACKDROP_CANVAS_PX = 256;

/**
 * Downscale a source canvas to at most `maxDim` px on the long side and
 * JPEG-encode it over the scene backdrop gradient — the shared tail of every
 * `captureThumbnail` mode. The underlay + `composite` op are what
 * make the flame canvas match its on-screen appearance (`"screen"`, the same
 * blend `renderFlame` draws — see `captureFlameFrame`); for the
 * already-opaque WebGL canvas the underlay is fully covered and the default
 * `"source-over"` changes nothing. Returns `""` when a 2D context is
 * unavailable.
 *
 * `shape`'s scale is derived from THIS OUTPUT canvas's own `w`/`h`
 * — the downscale keeps `src`'s aspect ratio (both axes scale by the same
 * factor), so the vignette painted here stays circular in the thumbnail's
 * own pixels, matching what a full-resolution capture of the same frame
 * would show.
 *
 * `share` is how much of `src`'s width to keep, from its left edge.
 */
function thumbnailFrom(
  src: HTMLCanvasElement,
  maxDim: number,
  backdrop: BackgroundGradient,
  shape: BackgroundShape,
  composite: GlobalCompositeOperation = "source-over",
  backdropImage: HTMLCanvasElement | null = null,
  share = 1,
): string {
  const srcWidth = Math.round(src.width * share);
  const longSide = Math.max(srcWidth, src.height);
  const scale = longSide > maxDim ? maxDim / longSide : 1;
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return "";
  if (backdropImage) {
    ctx.drawImage(backdropImage, 0, 0, w, h);
  } else {
    paintBackdropGradient(
      ctx,
      w,
      h,
      backdrop,
      shape === "radial"
        ? {
            kind: "radial",
            center: DEFAULT_BACKGROUND_SHAPE_CENTER,
            scale: backgroundRadialScale(w, h),
          }
        : { kind: "linear" },
    );
  }
  ctx.globalCompositeOperation = composite;
  ctx.drawImage(src, 0, 0, srcWidth, src.height, 0, 0, w, h);
  return out.toDataURL("image/jpeg", 0.72);
}

/**
 * The texture on the canvas Flame and Glass share. MIRRORED sideways for the
 * Flame: slid clear of an open panel, its image ends half the panel's width
 * short of the right edge. All of that strip is behind the panel, but the
 * panel is translucent and a recording has no panel, and a reflection leaves
 * no seam where a held edge column or bare backdrop would.
 */
function flameCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.MirroredRepeatWrapping;
  return texture;
}
