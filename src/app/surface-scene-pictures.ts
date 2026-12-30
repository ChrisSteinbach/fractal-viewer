import { encodeSurfaceComputeHdr } from "./surface-compute-samples";
import * as THREE from "three";
import {
  boundSurfaceLight,
  type SurfaceLight,
  surfaceMeanLight,
} from "../fractal/surface-exposure";
import type { TraceBackgroundReference } from "../fractal/surface-background-layer";
import type { SurfaceRayCensus } from "./surface-ray-census";

/** The full-resolution WebGL target and the sequence accumulated into its
 * retained mean. A centered save gets its own sequence. A scratch array
 * is never needed to present the completed picture again. */
export class SurfaceSamples {
  constructor(
    readonly target: THREE.WebGLRenderTarget = new THREE.WebGLRenderTarget(
      2,
      2,
      {
        count: 2,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      },
    ),
  ) {}
  background: TraceBackgroundReference | null = null;
  /** Passes the ACTIVE {@link target} supersampling sequence
   * wants — {@link surfaceSettleSamples} for a settle or an
   * interactive Save-PNG, 1 for everything else, which is every path that
   * existed before supersampling. */
  total = 1;
  /** Which pass of that sequence is IN FLIGHT (0-based). */
  index = 0;
  /** Off when one sample per pixel was asked for and the sequence only
   * exists for its opacity states: every pass then aims at the centre. */
  jittered = false;
  /** One pass's bytes before they are weighed into the mean. A faded
   * system's pass is not a picture to present, so it never lands in
   * {@link texture}. */
  passReadback: { color: Uint8Array; layer: Uint8Array } | null = null;
  /** Passes already folded into {@link accum}. */
  taken = 0;
  /** Linear-light sum of the completed passes, 3 floats per pixel.
   * f32 rather than a float render target: this arm is the
   * FALLBACK one — no adapter, `?surfacegl`, a lost device — so it may
   * not assume `EXT_color_buffer_float`, and the sum then costs no
   * precision at all. See {@link foldSurfaceSample} for where the gamma
   * decode happens and why. */
  accum: Float32Array | null = null;
  /** Byte-domain sums of the coverage/fog/background-weight sidecar. The
   * RGB mean keeps the existing linear-light path; metadata is averaged in
   * its own affine domain for changed-background presentation. */
  layerAccum: Float32Array | null = null;
  /** Frontmost signed-CoC byte per pixel across completed samples. Kept as
   * one byte/pixel instead of growing the float RGB sidecar accumulator. */
  coc: Uint8Array | null = null;
  /** RGBA8 scratch the passes read back into and the mean is encoded back
   * into — the {@link texture}'s own storage, so a pass costs
   * one readback and one upload, no intermediate copy. */
  texture: THREE.DataTexture | null = null;
  layerTexture: THREE.DataTexture | null = null;
  /** Frame the sequence's buffers are sized for. */
  width = 0;
  height = 0;
  /** Whether {@link texture} currently holds a mean of two or
   * more completed passes — i.e. whether it, rather than the settle
   * target, is the image this surface last presented. */
  meanReady = false;
  /** Exact terminal-ray census of the FIRST completed pass in the current
   * settle, or null before that pass completes (and after invalidation).
   * Read from the invisible trace-target alpha status bytes in the readback
   * the accumulator already pays for. */
  census: SurfaceRayCensus | null = null;
  hdrReadback: Float32Array | null = null;
  /** The light behind {@link texture}: the WebGL arm's. */
  light: Float32Array | null = null;

  prepare(background: TraceBackgroundReference): void {
    this.background = background;
  }
  start(total: number, jittered: boolean, width: number, height: number): void {
    this.total = total;
    this.jittered = jittered;
    this.index = 0;
    this.taken = 0;
    this.meanReady = false;
    this.width = width;
    this.height = height;
    if (this.total <= 1) {
      this.releaseMean();
      return;
    }
    const px = width * height;
    if (this.accum?.length === px * 3) {
      this.accum.fill(0);
    } else {
      this.accum = new Float32Array(px * 3);
    }
    if (this.layerAccum?.length === px * 3) {
      this.layerAccum.fill(0);
    } else {
      this.layerAccum = new Float32Array(px * 3);
    }
    if (this.coc?.length === px) {
      this.coc.fill(255);
    } else {
      this.coc = new Uint8Array(px);
      this.coc.fill(255);
    }
    this.texture = rgbaTexture(this.texture, width, height);
    this.layerTexture = rgbaTexture(this.layerTexture, width, height);
  }
  advance(): boolean {
    return ++this.index >= this.total;
  }
  recordCensus(census: SurfaceRayCensus | null): void {
    this.census = census;
  }
  presented(): void {
    this.meanReady = true;
  }
  passBytes(length: number) {
    if (this.passReadback?.color.length !== length)
      this.passReadback = {
        color: new Uint8Array(length),
        layer: new Uint8Array(length),
      };
    return this.passReadback;
  }
  hdrBytes(length: number): Float32Array {
    if (this.hdrReadback?.length !== length)
      this.hdrReadback = new Float32Array(length);
    return this.hdrReadback;
  }
  /** Publish light only at the end of a complete opacity round. */
  folded(states: number, retainLight: boolean): boolean {
    this.taken++;
    if (!retainLight || this.taken % states !== 0 || !this.accum) return false;
    this.light = surfaceMeanLight(this.accum, states / this.taken, this.light);
    return true;
  }
  dropLight(): void {
    this.hdrReadback = null;
    this.light = null;
  }
  /** Keep only the presentation, without pinning a second full set of
   * readback and accumulation buffers across the save. */
  releaseScratch(): void {
    this.passReadback = null;
    this.hdrReadback = null;
    this.accum = null;
    this.layerAccum = null;
    this.coc = null;
  }
  releaseMean(): void {
    this.releaseScratch();
    this.light = null;
    this.texture?.dispose();
    this.texture = null;
    this.layerTexture?.dispose();
    this.layerTexture = null;
    this.meanReady = false;
  }
}

/** Both engines keep bottom-up RGBA bytes. A texture can be reused only
 * when both dimensions match, even at an identical pixel count. */
function rgbaTexture(
  current: THREE.DataTexture | null,
  width: number,
  height: number,
): THREE.DataTexture {
  if (
    current &&
    current.image.width === width &&
    current.image.height === height
  )
    return current;
  const next = new THREE.DataTexture(
    new Uint8Array(width * height * 4),
    width,
    height,
  );
  next.minFilter = THREE.LinearFilter;
  next.magFilter = THREE.LinearFilter;
  next.wrapS = THREE.ClampToEdgeWrapping;
  next.wrapT = THREE.ClampToEdgeWrapping;
  current?.dispose();
  return next;
}

/** Color, optional sidecar and lighting always describe one compute result. */
export class SurfaceComputePicture {
  /** Last compute frame, uploaded as a plain RGBA8 texture and stretched
   * over the canvas by the shared surface blit — the same presentation
   * seam as the preview/settle targets, so capture and the recorder keep
   * reading the one WebGL canvas. Row 0 is the BOTTOM row (the kernel's
   * py=0 is ndcY=-1), which is exactly an unflipped DataTexture under the
   * blit quad's v=0-at-bottom UVs. */
  texture: THREE.DataTexture | null = null;
  layerTexture: THREE.DataTexture | null = null;
  background: TraceBackgroundReference | null = null;
  metadataInSourceAlpha = false;
  /** How much of the ordinary blur that picture still gets on its way to the
   * screen, where the scene has Depth of Field: all of it, or what the lens of
   * its real light has not done. */
  blurOwed = 1;
  /** The averaged light behind {@link texture}, or null for a
   * picture that has none: unlit, or a capture larger than the pane. */
  light: SurfaceLight | null = null;
  /** {@link texture} does not hold that light's classic bytes,
   * because an exposure was on and nothing needed them. */
  bytesOwed = false;

  upload(
    pixels: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    options: {
      light?: SurfaceLight;
      layers?: Uint8Array;
      background: TraceBackgroundReference | null;
      metadataInSourceAlpha: boolean;
      blurOwed: number;
    },
  ): THREE.DataTexture {
    const texture = rgbaTexture(this.texture, width, height);
    this.texture = texture;
    this.retainLight(options.light ?? null, pixels.length === 0);
    if (!this.bytesOwed) {
      (texture.image.data as Uint8Array).set(pixels);
      texture.needsUpdate = true;
    }
    if (options.layers && options.background) {
      const layer = rgbaTexture(this.layerTexture, width, height);
      this.layerTexture = layer;
      (layer.image.data as Uint8Array).set(options.layers);
      layer.needsUpdate = true;
    } else {
      this.layerTexture?.dispose();
      this.layerTexture = null;
    }
    this.background = options.background;
    this.metadataInSourceAlpha = options.metadataInSourceAlpha;
    this.blurOwed = options.blurOwed;
    return texture;
  }
  retainLight(light: SurfaceLight | null, bytesOwed: boolean): void {
    this.light = light;
    this.bytesOwed = bytesOwed;
  }
  encodeIfOwed(src: THREE.Texture): void {
    if (src !== this.texture || !this.light || !this.bytesOwed) return;
    encodeSurfaceComputeHdr(
      this.light,
      this.texture.image.data as Uint8Array<ArrayBuffer>,
    );
    this.texture.needsUpdate = true;
    this.bytesOwed = false;
  }
  forgetBackground(): void {
    this.background = null;
  }
  dispose(): void {
    this.texture?.dispose();
    this.texture = null;
    this.layerTexture?.dispose();
    this.layerTexture = null;
    this.background = null;
    this.metadataInSourceAlpha = false;
    this.blurOwed = 1;
    this.retainLight(null, false);
  }
}

/** The last blit and its uploaded light. A pending repaint asks for a
 * composite of this picture without rescheduling either tracer. */
export class SurfaceDisplay {
  /** The one of those two last shown under an exposure, on the GPU. */
  private surfaceLightTexture: THREE.DataTexture | null = null;
  private surfaceLightStale = false;
  /** The last source actually shown on the canvas, retained so a backdrop
   * tween can repaint it without re-tracing. */
  private source: {
    color: THREE.Texture;
    layer: THREE.Texture | null;
    background: TraceBackgroundReference | null;
    /** Capture-only compact sidecar transport; live frames keep full uLayer. */
    metadataInSourceAlpha: boolean;
  } | null = null;

  private pending = false;
  get shown() {
    return this.source;
  }
  get repaintPending() {
    return this.pending;
  }
  requestRepaint(): void {
    this.pending = true;
  }
  cancelRepaint(): void {
    this.pending = false;
  }
  present(source: NonNullable<SurfaceDisplay["shown"]>): void {
    this.source = source;
    this.pending = false;
  }
  forget(): void {
    this.source = null;
  }
  suspend(): () => void {
    const previous = this.source;
    this.source = null;
    return () => {
      this.source = previous;
    };
  }
  lightChanged(): void {
    this.surfaceLightStale = true;
  }
  /** The GPU copy of `light`, uploaded only when its content changed. */
  uploadLight(
    light: SurfaceLight,
    width: number,
    height: number,
  ): THREE.DataTexture {
    const type =
      light instanceof Float32Array ? THREE.FloatType : THREE.HalfFloatType;
    let tex = this.surfaceLightTexture;
    if (
      !tex ||
      tex.type !== type ||
      tex.image.width !== width ||
      tex.image.height !== height
    ) {
      tex?.dispose();
      tex = new THREE.DataTexture(light, width, height, THREE.RGBAFormat, type);
      // Half floats filter linearly on every WebGL2 device, where 32-bit ones
      // need an extension; previews stretch over the canvas like the bytes.
      tex.internalFormat = "RGBA16F";
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      this.surfaceLightTexture = tex;
      this.surfaceLightStale = true;
    }
    if (this.surfaceLightStale || tex.image.data !== light) {
      if (light instanceof Float32Array) boundSurfaceLight(light);
      tex.image.data = light;
      tex.needsUpdate = true;
      this.surfaceLightStale = false;
    }
    return tex;
  }

  releaseLight(): void {
    this.surfaceLightTexture?.dispose();
    this.surfaceLightTexture = null;
  }
}
