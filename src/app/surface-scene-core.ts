/** Screen composition, backgrounds and the depth budget shared by the two tracers. */
import * as THREE from "three";
import {
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../fractal/background-shape";

import { adaptiveSurfaceDetail, type AdaptiveSurfaceDetail } from "./orbit";
import { SURFACE_FULL_HIT_FLOOR } from "./surface-material";
import { encodeSurfaceComputeHdr } from "./surface-compute";
import {
  snapshotTraceBackground,
  traceBackgroundsEqual,
  type TraceBackgroundReference,
} from "../fractal/surface-background-layer";
import type { SurfaceScene } from "./surface-scene";

/** Install the active Surface renderer's unmagnified work budget. IFS
 * callers provide their certified contraction; forward escape/bulb callers
 * pass null and use iteration rungs instead. */
export function installSurfaceDepth(
  this: SurfaceScene,
  baseDepth: number,
  slowestSigma: number | null,
  minimumDepth = 0,
): void {
  this.surfaceMinimumDepth = minimumDepth;
  this.surfaceBaseMaxDepth = Math.max(baseDepth, minimumDepth);
  this.surfaceSlowestSigma = slowestSigma;
  const detail = adaptiveSurfaceDetail(
    this.surfaceBaseMaxDepth,
    this.surfaceZoomMagnification,
    slowestSigma,
  );
  this.surfaceFullMaxDepth = detail.depth;
}

/**
 * Adapt analytic Surface detail to Continuous zoom. Both fragment and
 * compute paths read {@link surfaceFullMaxDepth} when assembling their next
 * frame, so this is the one backend-independent detail funnel. The returned
 * cap bit feeds the View disclosure; it never silently promises resolution
 * after the bounded per-query budget is exhausted.
 */
export function setSurfaceZoomMagnification(
  this: SurfaceScene,
  magnification: number,
): AdaptiveSurfaceDetail {
  this.surfaceZoomMagnification = Math.max(1, magnification);
  const detail = adaptiveSurfaceDetail(
    this.surfaceBaseMaxDepth,
    this.surfaceZoomMagnification,
    this.surfaceSlowestSigma,
  );
  if (detail.depth !== this.surfaceFullMaxDepth) {
    this.surfaceFullMaxDepth = detail.depth;
    this.host.renderNeeded = true;
  }
  return detail;
}

/** Full-tier absolute hit floor follows deep magnification until the f32
 * world-space floor. Preview deliberately keeps its coarse fixed value. */
export function surfaceFullHitFloor(this: SurfaceScene): number {
  return Math.max(1e-7, SURFACE_FULL_HIT_FLOOR / this.surfaceZoomMagnification);
}

/** Tell the scene whether the Surface session owns the shared canvas.
 * Background edits use this to dirty presentation rather than tracing;
 * points/flame/solid retain the ordinary renderNeeded behavior. */
export function setSurfaceDisplayActive(
  this: SurfaceScene,
  active: boolean,
): void {
  if (active && !this.surfaceDisplayActive) {
    // Session-scoped: an image from the previous Surface visit may have a
    // different DE even when its dimensions happen to match.
    this.surfacePresentation = null;
    this.surfaceComputeBackground = null;
  }
  this.surfaceDisplayActive = active;
  if (!active) {
    this.surfaceLightingBackgroundTexture?.dispose();
    this.surfaceLightingBackgroundTexture = null;
    this.surfaceHdrReadback = null;
    this.surfaceSampleLight = null;
    this.releaseSurfaceLightTexture();
  }
  this.surfaceCompositePending = false;
}

/** Held while a later pass of a faded preview traces over the preview
 * target: the retained image is half of one state and half of another
 * until they are blended, and the finished preview repaints anyway. */
export function surfaceCompositeNeeded(this: SurfaceScene): boolean {
  const mixing = this.surfacePreviewJob !== null && this.surfacePreviewPass > 0;
  return this.surfaceCompositePending && !mixing;
}

/** Repaint the last surface source against the live backdrop. False before
 * any trace has presented in this session. */
export function presentSurfaceComposite(this: SurfaceScene): boolean {
  const source = this.surfacePresentation;
  if (!source) return false;
  this.blitSurface(
    source.color,
    null,
    source.layer,
    source.background,
    null,
    undefined,
    source.metadataInSourceAlpha,
  );
  this.surfaceCompositePending = false;
  return true;
}

/**
 * Measured evidence for what a surface capture at `exportScale` would
 * cost, or null when nothing survives to predict from. The
 * export modal uses it for ONE decision — whether to skip the grace
 * period and show at once — and deliberately never displays it: the same
 * number over-predicts by ~4x off preview evidence (see
 * {@link predictSurfaceFullCostMs}), which is exactly the patience-
 * guessing the preview tier already reverted. Coverage and elapsed are
 * measured; a predicted total would not be.
 */
export function predictSurfaceCaptureMs(
  this: SurfaceScene,
  exportScale = 1,
): number | null {
  const { width, height } = this.host.exportSize(exportScale);
  return this.predictSurfaceFullCostMs(width * height);
}

/**
 * Whether an async capture drain currently owns the surface
 * tracer. It yields to the event loop, so the rAF loop runs DURING a
 * capture — `SurfaceFrames.captureHeld` holds the live tick off, which
 * keeps a preview from clobbering the frozen full-tier uniforms and a
 * settle from re-sizing the target being drained.
 */
export function surfaceCaptureBusy(this: SurfaceScene): boolean {
  return this.surfaceCaptureFlight;
}

/** The analytic source expensive Surface tracers freeze. An active image
 * uses its mean as a flat fallback; the final compositor replaces only the
 * retained background contribution with the full per-pixel source. */
export function surfaceTraceBackground(
  this: SurfaceScene,
  width: number,
  height: number,
): TraceBackgroundReference {
  if (this.host.backdropImageActive && this.host.backdropImage !== null) {
    const mean: [number, number, number] = [...this.host.backdropImageMean];
    return snapshotTraceBackground({
      stops: { top: mean, bottom: [...mean] },
      shape: { kind: "linear" },
      ...(this.surfaceComputeParams?.lighting
        ? { image: this.host.backdropImage }
        : {}),
    });
  }
  return snapshotTraceBackground({
    stops: this.host.backdrop,
    shape: this.host.backgroundShapeSpecForImage(width, height),
  });
}

/** The source the final compositor should show right now. */
export function currentSurfaceBackground(
  this: SurfaceScene,
  width = this.host.viewportWidth,
  height = this.host.viewportHeight,
): TraceBackgroundReference {
  const fallback = this.surfaceTraceBackground(width, height);
  return this.host.backdropImageActive && this.host.backdropImage !== null
    ? snapshotTraceBackground({ ...fallback, image: this.host.backdropImage })
    : fallback;
}

/** {@link currentSurfaceBackground} placed for a capture's centered
 * projection rather than for the panel's. */
export function centeredSurfaceBackground(
  this: SurfaceScene,
  width: number,
  height: number,
): TraceBackgroundReference {
  return this.host.withCenteredProjection(
    () => this.currentSurfaceBackground(width, height),
    false,
  );
}

/** Bind an image reference. The live image reuses the CanvasTexture; a
 * capture-frozen older revision gets a short-lived DataTexture so a later
 * worker delivery cannot alter the export midway through its async drain. */
export function surfaceBackgroundTexture(
  this: SurfaceScene,
  background: TraceBackgroundReference,
): {
  texture: THREE.Texture;
  disposable: THREE.Texture | null;
} {
  const image = background.image;
  if (
    image === undefined ||
    (this.host.backdropImageActive && image === this.host.backdropImage)
  ) {
    return { texture: this.host.backdropTexture, disposable: null };
  }
  const texture = new THREE.DataTexture(
    image.rgba,
    image.width,
    image.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.flipY = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, disposable: texture };
}

export function setSurfaceBlitBackground(
  this: SurfaceScene,
  prefix: "Trace" | "Live",
  background: TraceBackgroundReference,
): THREE.Texture | null {
  const u = this.surfaceBlitMaterial.uniforms;
  const image = this.surfaceBackgroundTexture(background);
  u[`u${prefix}BgImage`].value = image.texture;
  u[`u${prefix}BgKind`].value = background.image === undefined ? 0 : 1;
  (u[`u${prefix}BgTop`].value as THREE.Vector3).set(...background.stops.top);
  (u[`u${prefix}BgBottom`].value as THREE.Vector3).set(
    ...background.stops.bottom,
  );
  u[`u${prefix}BgShape`].value = backgroundShapeCode(background.shape.kind);
  (u[`u${prefix}BgCenter`].value as THREE.Vector2).set(
    ...(background.shape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER),
  );
  (u[`u${prefix}BgScale`].value as THREE.Vector2).set(
    ...(background.shape.scale ?? [1, 1]),
  );
  return image.disposable;
}

/** Fill both attachments with uncovered backdrop. This is the deliberate
 * mid-frame policy: pixels a bounded trace has not reached yet follow a
 * live background edit immediately instead of impersonating misses from a
 * stale reference. */
export function seedSurfaceTarget(
  this: SurfaceScene,
  target: THREE.WebGLRenderTarget,
  background: TraceBackgroundReference,
): void {
  const u = this.surfaceBlitMaterial.uniforms;
  // Uniform branches do not disable WebGL's framebuffer-feedback check.
  // A previous blit (or the initial preview) may still bind this target's
  // attachments, including the initially shared trace-background sampler.
  u.uSrc.value = this.host.backdropTexture;
  u.uLayer.value = this.host.backdropTexture;
  u.uTraceBgImage.value = this.host.backdropTexture;
  u.uHasSource.value = 0;
  u.uHasLayer.value = 0;
  u.uComposite.value = 0;
  u.uDepthOfField.value = 0;
  u.uDofMetadataInSourceAlpha.value = 0;
  const disposable = this.setSurfaceBlitBackground("Live", background);
  this.host.renderer.setRenderTarget(target);
  this.surfaceBlitQuad.render(this.host.renderer);
  this.host.renderer.setRenderTarget(null);
  disposable?.dispose();
}

/** Stretch `src` over `target` (null = the canvas) via the shared opaque
 * compositor. Equal backgrounds take a literal legacy RGB copy; only an
 * actual edit evaluates the sidecar delta. On the canvas a lit picture is
 * developed from its light under `exposure`, wherever that light is. */
export function blitSurface(
  this: SurfaceScene,
  src: THREE.Texture,
  target: THREE.WebGLRenderTarget | null,
  layer: THREE.Texture | null = null,
  background: TraceBackgroundReference | null = null,
  liveOverride: TraceBackgroundReference | null = null,
  depthOfFieldOverride?: boolean,
  metadataInSourceAlpha = false,
  exposure = this.surfaceExposure,
): void {
  const u = this.surfaceBlitMaterial.uniforms;
  const live = liveOverride ?? this.currentSurfaceBackground();
  const light = target === null && exposure ? this.surfaceLightOf(src) : null;
  u.uSrc.value = src;
  u.uLightSource.value = light === null ? 0 : 2;
  if (light !== null && !(light instanceof THREE.Texture)) {
    const { width, height } = src.image as { width: number; height: number };
    u.uSrc.value = this.uploadSurfaceLight(light, width, height);
    u.uLightSource.value = 1;
  } else if (light === null) {
    this.encodeOwedSurfaceBytes(src);
  }
  if (exposure) {
    (u.uExposure.value as THREE.Vector2).set(exposure.gain, exposure.amount);
  }
  u.uLayer.value = layer ?? src;
  u.uHasSource.value = 1;
  u.uHasLayer.value = layer === null ? 0 : 1;
  u.uComposite.value =
    this.surfaceComputeParams?.lighting === undefined &&
    layer !== null &&
    background !== null &&
    !traceBackgroundsEqual(background, live)
      ? 1
      : 0;
  // Filtering belongs only to the final presentation. Intermediate seed,
  // sample and settle copies must keep raw color/metadata or later passes
  // would blur twice and lose the unfiltered trace.
  const owed =
    src === this.surfaceComputeTexture ? this.surfaceComputeBlurOwed : 1;
  u.uDepthOfField.value =
    target === null &&
    owed > 0 &&
    (depthOfFieldOverride ?? this.surfaceDepthOfField) &&
    (layer !== null || metadataInSourceAlpha)
      ? 1
      : 0;
  u.uDepthOfFieldShare.value = owed;
  u.uDofMetadataInSourceAlpha.value =
    target === null && metadataInSourceAlpha ? 1 : 0;
  const liveDisposable = this.setSurfaceBlitBackground("Live", live);
  const traceDisposable =
    background === null
      ? null
      : this.setSurfaceBlitBackground("Trace", background);
  this.host.renderer.setRenderTarget(target);
  this.surfaceBlitQuad.render(this.host.renderer);
  this.host.renderer.setRenderTarget(null);
  liveDisposable?.dispose();
  traceDisposable?.dispose();
  if (target === null) {
    // Every Surface present ends here, so this one call covers them all.
    this.host.renderSurfaceLightGuides(
      this.host.camera,
      this.host.viewportHeight,
    );
    this.host.paintVeil();
    this.surfacePresentation = {
      color: src,
      layer,
      background,
      metadataInSourceAlpha,
    };
    this.surfaceCompositePending = false;
  }
}

/** Fill in the classic bytes a frame traced under an exposure left out,
 * now that the exposure is off and they are what is shown. */
export function encodeOwedSurfaceBytes(
  this: SurfaceScene,
  src: THREE.Texture,
): void {
  const tex = this.surfaceComputeTexture;
  const light = this.surfaceComputeLight;
  if (src !== tex || !light || !this.surfaceComputeBytesOwed) return;
  encodeSurfaceComputeHdr(light, tex.image.data as Uint8Array<ArrayBuffer>);
  tex.needsUpdate = true;
  this.surfaceComputeBytesOwed = false;
}

/**
 * Release {@link surfaceSampleAccum}/{@link surfaceSampleTexture} —
 * however a {@link captureSurfaceFrame} call ends (delivered, Cancelled,
 * or the viewport-mismatch refusal) — so an export-scale sample sequence
 * does not sit resident for a parked view that never arms another settle
 * (up to hundreds of MB at a large export scale). Mirrors
 * {@link exitSurfaceComputeSession}'s dispose+null shape.
 *
 * Safe against the LIVE settle path sharing these exact two fields:
 * {@link beginSurfaceSettle} unconditionally re-arms both, lazily, at ITS
 * OWN (live) size on every settle (`beginSurfaceSamples`'s own
 * reuse-or-reallocate check, this file) — same as
 * {@link beginSurfaceFullFrame} does at the START of every full frame,
 * export or live — and every reader of the two
 * ({@link foldSurfaceSample}, {@link encodeSurfaceSampleMean},
 * {@link presentSurfaceSampleImage}) already no-ops when either is
 * absent. A parked view just never reaches that next settle to reclaim
 * an export-sized buffer on its own. {@link surfaceSettleTarget} is
 * deliberately left alone: {@link presentSettledSurface}'s
 * parked-recorder-frame path reads it directly whenever the sample
 * texture is absent, so it has to stay the one always-valid fallback
 * image — this capture leaves it holding the last pass traced into it,
 * not shrunk ({@link liftSettledSurface} hands the capture another one
 * where that pass is not the live view).
 */
export function releaseSurfaceSampleSequence(this: SurfaceScene): void {
  this.surfacePassReadback = null;
  if (
    this.surfacePresentation?.color === this.surfaceSampleTexture ||
    this.surfacePresentation?.layer === this.surfaceSampleLayerTexture
  ) {
    this.surfacePresentation = null;
  }
  this.surfaceSampleAccum = null;
  this.surfaceSampleLight = null;
  this.releaseSurfaceLightTexture();
  this.surfaceSampleLayerAccum = null;
  this.surfaceSampleCoc = null;
  this.surfaceHdrReadback = null;
  this.surfaceSampleTexture?.dispose();
  this.surfaceSampleTexture = null;
  this.surfaceSampleLayerTexture?.dispose();
  this.surfaceSampleLayerTexture = null;
  this.surfaceSampleMeanReady = false;
}
