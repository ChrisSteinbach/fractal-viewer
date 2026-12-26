import { settleAction } from "./surface-scene-policy";
/** Program readiness, supersample accumulation and the finished WebGL picture. */
import * as THREE from "three";
import { installSurfaceLightingUniforms } from "./surface-lighting-material";

import {
  setSurfaceRootHidden,
  surfaceOpacityStatesOf,
} from "./surface-material";
import { createStripPlanner } from "./strip-planner";
import { setSurfaceRootHidden4 } from "./surface-material-4d";
import { surfaceOpacityPasses } from "../fractal/surface-opacity";
import type { SurfaceOpacityState } from "../fractal/surface-opacity";
import {
  encodeExposedSurface,
  SURFACE_BYTE_TO_LIGHT,
  SURFACE_OUTPUT_GAMMA,
  surfaceMeanLight,
} from "../fractal/surface-exposure";
import type { SurfaceExposure } from "../fractal/surface-exposure";
import { subPixelSample } from "./surface-compute";
import {
  decodeSurfaceRayCensus,
  type SurfaceRayCensus,
} from "./surface-ray-census";
import { type TraceBackgroundReference } from "../fractal/surface-background-layer";
import type { SurfaceStripJob } from "./surface-scene-job";
import {
  DRAW_SIZE,
  SURFACE_STRIP_QUEUE_MS,
  SURFACE_SETTLE_PRESENT_MS,
  SYNC_PIXEL,
  SURFPERF,
  sizeTarget,
} from "./surface-scene-job";
import type { SurfaceScene } from "./surface-scene";

/**
 * Compile the ACTIVE surface material's program off the critical path.
 * The fold-frontier variant (the SURFACE_FOLDS define) is a large
 * program measured at ~25s of driver compile on desktop Mesa —
 * synchronous at first draw, it blocks the main thread for the whole
 * stall. `WebGLRenderer.compileAsync` compiles via
 * KHR_parallel_shader_compile where the driver offers it (polling
 * completion instead of blocking); where it doesn't, this degrades to
 * the same one-off synchronous compile as before, just before the first
 * frame rather than inside it. The session gates its first-frame
 * flag on the returned promise, keeping the live explorer on screen
 * until the tracer is actually ready to draw.
 */
export async function compileSurfaceMaterial(
  this: SurfaceScene,
): Promise<void> {
  if (!this.surfaceCompileScene) {
    // The compile meshes MUST use FullScreenQuad's exact geometry — a
    // fullscreen triangle with position + uv and NO normal. Geometry
    // attributes feed the program cache key, so compiling the material
    // on (say) a PlaneGeometry links a program variant the real quad
    // draw then can't reuse — measured on Mesa/Iris as a SECOND ~68KB
    // fold link right after the first, which crashed the driver's
    // compiler where either alone succeeds.
    const quadGeometry = () => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3),
      );
      geometry.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2),
      );
      return geometry;
    };
    this.surfaceCompileScene = new THREE.Scene();
    this.surfaceCompileMesh = new THREE.Mesh(
      quadGeometry(),
      this.activeSurfaceMaterial,
    );
    this.surfaceCompileScene.add(this.surfaceCompileMesh);
    // The blit material rides along: it is tiny, but its first-use link
    // would otherwise JOIN the driver's compile queue right behind the
    // fold program and stall the first present for the whole compile.
    this.surfaceCompileScene.add(
      new THREE.Mesh(quadGeometry(), this.surfaceBlitMaterial),
    );
  }
  this.surfaceCompileMesh!.material = this.activeSurfaceMaterial;
  const compileStart = performance.now();
  await this.host.renderer.compileAsync(
    this.surfaceCompileScene,
    this.host.camera,
  );
  if (SURFPERF) {
    // Wall time of the driver's program compile+link — the fold variant's
    // measured ~25s Mesa cliff, and the gate metric for growing the
    // fold source. `khr` reports whether the async path
    // (KHR_parallel_shader_compile) was even on offer: the session-death
    // lottery is sessions that come up without it and pay the link
    // synchronously.
    const khr = this.host.renderer.extensions.has("KHR_parallel_shader_compile")
      ? 1
      : 0;
    console.log(
      `[surfperf] surface compileAsync ms=${(
        performance.now() - compileStart
      ).toFixed(0)} khr=${String(khr)}`,
    );
  }
}

/**
 * One-pixel proof that the compiled tracer actually DRAWS:
 * `compileAsync` resolves when the program's compile completes, not when
 * it succeeds — a driver that crashed its compiler thread (observed on
 * Mesa/Iris under the 68KB fold program) reports link
 * failure only at first use, as an INVALID_OPERATION on the draw. A
 * 1x1 scissored trace into the preview target is one DE evaluation —
 * microseconds — and `getError` after it is the verdict the session
 * needs to fail into the render-error path instead of presenting a
 * black canvas on a dying context.
 *
 * That draw can also take the context along: when a software renderer is not
 * done with a large program after 12 s, Chrome ends its graphics process. The
 * page hears of it a moment later, so there is no error yet, but the pixel
 * never arrives. Taken for a success, the program was built again at once,
 * and after a second loss Chrome refuses the page WebGL altogether.
 */
export function probeSurfaceProgram(this: SurfaceScene): boolean {
  const size = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
  // The probe takes the preview target, so nothing from the session before
  // may go on using it. A re-entry never deactivates the mode: its last
  // preview, still in flight, finished into this one pixel and stretched
  // it over the canvas. The retained image is gone for the same reason.
  this.abandonSurfacePreview();
  if (this.surfacePresentation?.color === this.surfacePreviewTarget.texture)
    this.surfacePresentation = null;
  sizeTarget(this.surfacePreviewTarget, 1, 1);
  this.setSurfaceFrameUniforms("preview", 1, size.y);
  const target = this.surfacePreviewTarget;
  target.scissorTest = true;
  target.scissor.set(0, 0, 1, 1);
  this.host.renderer.setRenderTarget(target);
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  // Drain any error already latched by unrelated code, so the verdict
  // below is this draw's own.
  gl.getError();
  this.surfaceQuad.render(this.host.renderer);
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  // No pixel equals both marks, so one of them is overwritten if any arrives.
  const arrived = [1, 2].some((mark) => {
    SYNC_PIXEL.fill(mark);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, SYNC_PIXEL);
    return SYNC_PIXEL.some((channel) => channel !== mark);
  });
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  const ok = arrived && gl.getError() === gl.NO_ERROR;
  target.scissorTest = false;
  target.scissor.set(0, 0, target.width, target.height);
  this.host.renderer.setRenderTarget(null);
  return ok;
}

/**
 * Open a supersampling sequence over a `width` x `height` frame in
 * {@link surfaceSettleTarget} — the compute arm's supersampling shape
 * said in strip vocabulary.
 *
 * `samples` PASSES, each a whole-frame strip job through the untouched
 * pump, at {@link subPixelSample}'s offsets — the SAME R2 sequence the
 * WebGPU arm walks, so "8 samples" means one thing in this app. The
 * alternative, an N-loop inside the fragment, multiplies EVERY strip's
 * cost by N: the planner would ratchet and shrink strips to stay
 * watchdog-safe, so it would be safe, but a 3s settle would become 24s
 * with nothing to show at 3s — against the bounded-strip tuning the
 * preemption hang forced and against the standing verdict that this
 * renderer discloses progress rather than making the user wait blind.
 *
 * A system with faded maps rounds the count up to whole rounds of its
 * opacity states, so even one sample is a sequence there.
 *
 * `samples <= 1` is otherwise every path that existed before this: previews (cheap
 * by definition and replaced anyway), thumbnails, and offline video force
 * frames (whose cost would multiply by the frame count). It releases the
 * accumulator and leaves the jitter at the pixel centre, so those traces
 * are the pre-supersampling ones value for value.
 */
export function beginSurfaceSamples(
  this: SurfaceScene,
  samples: number,
  width: number,
  height: number,
): void {
  const states = this.activeSurfaceOpacityStates;
  const requested = Math.max(1, Math.floor(samples));
  const total = surfaceOpacityPasses(states.length, requested);
  this.surfaceSampleTotal = total;
  this.surfaceSampleJittered = requested > 1;
  this.surfaceSampleIndex = 0;
  this.surfaceSampleTaken = 0;
  this.installSurfaceOpacityState(states, 0);
  this.surfaceSampleMeanReady = false;
  this.surfaceSampleWidth = width;
  this.surfaceSampleHeight = height;
  if (total <= 1) {
    // A single-pass caller has no use for either accumulation pair.
    this.surfaceSampleLight = null;
    this.surfaceSampleAccum = null;
    this.surfaceSampleLayerAccum = null;
    this.surfaceSampleCoc = null;
    if (
      this.surfacePresentation?.color === this.surfaceSampleTexture ||
      this.surfacePresentation?.layer === this.surfaceSampleLayerTexture
    ) {
      this.surfacePresentation = null;
    }
    this.surfaceSampleTexture?.dispose();
    this.surfaceSampleTexture = null;
    this.surfaceSampleLayerTexture?.dispose();
    this.surfaceSampleLayerTexture = null;
    return;
  }
  const px = width * height;
  if (this.surfaceSampleAccum?.length === px * 3) {
    this.surfaceSampleAccum.fill(0);
  } else {
    this.surfaceSampleAccum = new Float32Array(px * 3);
  }
  if (this.surfaceSampleLayerAccum?.length === px * 3) {
    this.surfaceSampleLayerAccum.fill(0);
  } else {
    this.surfaceSampleLayerAccum = new Float32Array(px * 3);
  }
  if (this.surfaceSampleCoc?.length === px) {
    this.surfaceSampleCoc.fill(255);
  } else {
    this.surfaceSampleCoc = new Uint8Array(px);
    this.surfaceSampleCoc.fill(255);
  }
  const tex = this.surfaceSampleTexture;
  if (!tex || tex.image.width !== width || tex.image.height !== height) {
    tex?.dispose();
    const next = new THREE.DataTexture(new Uint8Array(px * 4), width, height);
    // Linear + clamp like the targets it stands in for — a capture
    // presents it at export ratio, and a live present at DPR.
    next.minFilter = THREE.LinearFilter;
    next.magFilter = THREE.LinearFilter;
    next.wrapS = THREE.ClampToEdgeWrapping;
    next.wrapT = THREE.ClampToEdgeWrapping;
    this.surfaceSampleTexture = next;
  }
  const layerTex = this.surfaceSampleLayerTexture;
  if (
    !layerTex ||
    layerTex.image.width !== width ||
    layerTex.image.height !== height
  ) {
    layerTex?.dispose();
    const next = new THREE.DataTexture(new Uint8Array(px * 4), width, height);
    next.minFilter = THREE.LinearFilter;
    next.magFilter = THREE.LinearFilter;
    next.wrapS = THREE.ClampToEdgeWrapping;
    next.wrapT = THREE.ClampToEdgeWrapping;
    this.surfaceSampleLayerTexture = next;
  }
}

/** Point the active tracer at the CURRENT pass's spot inside the pixel
 * and arm a whole-frame strip job for it. Priors and worst
 * prices come from the same accessors {@link beginSurfaceSettle} uses,
 * so a later pass paces exactly like the first — except that pass 0's
 * completed retire has by now put a MEASURED observation in the evidence
 * chain, which is strictly better than the class floor it started from.
 *
 * The present CADENCE is pass 0's, deliberately, even though a later
 * pass has no new image to show until it lands: present-on-drain is how
 * this pump bounds its own queue (see {@link pumpStrips}), and a job
 * that never takes a gap keeps ~{@link SURFACE_STRIP_QUEUE_MS} of work
 * permanently in flight for whatever interrupts it to wait behind.
 * MEASURED (scripts/surface-tier.verify.mjs, SwiftShader, default
 * system): with the gaps suppressed the mid-drag preview took longer than
 * the gate's 1.5s to reach the canvas and its softness check read 1.03
 * against a 0.81 control — i.e. a drag mid-settle showed the settled frame
 * instead of a preview — the re-arm-discards-partials symptom arriving by
 * another route. What a later pass presents INTO that gap is the last
 * COMPLETED image ({@link presentSurfaceSampleImage}), never
 * the half-traced pass being written over it. */
export function armSurfaceSamplePass(
  this: SurfaceScene,
  width: number,
  height: number,
): SurfaceStripJob {
  if (this.surfaceComputeParams?.lighting && this.surfaceLightingFrameRuntime) {
    installSurfaceLightingUniforms(
      this.activeSurfaceMaterial,
      this.surfaceComputeParams.lighting,
      {
        ...this.surfaceLightingFrameRuntime,
        sampleIndex: this.surfaceSampleIndex,
      },
    );
  }
  this.installSurfaceOpacityState(
    this.activeSurfaceOpacityStates,
    this.surfaceSampleIndex,
  );
  const [sx, sy] = subPixelSample(
    this.surfaceSampleJittered ? this.surfaceSampleIndex : 0,
  );
  const dx = sx - 0.5;
  const dy = sy - 0.5;
  (this.activeSurfaceMaterial.uniforms.uPixelJitter.value as THREE.Vector4).set(
    dx / Math.max(1, width),
    dy / Math.max(1, height),
    dx,
    dy,
  );
  return this.newStripJob(
    createStripPlanner(height, width, {
      priorMsPerPx: this.surfaceStripPriorMsPerPx(),
      worstMsPerPx: this.surfaceStripWorstMsPerPx(),
      maxStripPixels: this.surfaceLightingStripCap(),
    }),
    this.surfaceStripPriorMsPerPx(),
    SURFACE_SETTLE_PRESENT_MS,
  );
}

/**
 * Fold the completed pass sitting in {@link surfaceSettleTarget} into the
 * running linear-light sum.
 *
 * THE GAMMA DECODE HAPPENS HERE, on the way in, and the re-encode in
 * {@link encodeSurfaceSampleMean} on the way out. Both tracers end with
 * `pow(lit, 1/2.2)`, so the bytes this readback returns are
 * gamma-ENCODED; summing them directly is the classic edge-darkening
 * antialiasing bug — a half-covered edge pixel would come out darker
 * than the average light reaching it. A 256-entry table makes the decode
 * a lookup per channel rather than a `Math.pow`.
 *
 * The readback is also the sequence's barrier: it forces every strip of
 * this pass to have executed before the next pass is armed, which is the
 * clean-probe guarantee {@link beginSurfaceSettle} pays a 1x1 readback
 * for. It is ONE sync point per PASS, outside any job, so the pump's
 * cost model never sees it.
 */
export function foldSurfaceSample(this: SurfaceScene): void {
  const accum = this.surfaceSampleAccum;
  const layerAccum = this.surfaceSampleLayerAccum;
  const coc = this.surfaceSampleCoc;
  const tex = this.surfaceSampleTexture;
  const layerTex = this.surfaceSampleLayerTexture;
  if (!accum || !layerAccum || !coc || !tex || !layerTex) return;
  const width = this.surfaceSampleWidth;
  const height = this.surfaceSampleHeight;
  const states = this.activeSurfaceOpacityStates;
  const state = states[this.surfaceSampleTaken % states.length];
  let buf = tex.image.data as Uint8Array;
  let layerBuf = layerTex.image.data as Uint8Array;
  if (states.length > 1) {
    if (this.surfacePassReadback?.color.length !== buf.length) {
      this.surfacePassReadback = {
        color: new Uint8Array(buf.length),
        layer: new Uint8Array(buf.length),
      };
    }
    buf = this.surfacePassReadback.color;
    layerBuf = this.surfacePassReadback.layer;
  }
  const t0 = SURFPERF ? performance.now() : 0;
  const hdr = this.readSurfaceColor(
    this.surfaceSettleTarget,
    width,
    height,
    buf,
  );
  this.host.renderer.readRenderTargetPixels(
    this.surfaceSettleTarget,
    0,
    0,
    width,
    height,
    layerBuf,
    0,
    1,
  );
  const tRead = SURFPERF ? performance.now() : 0;
  const px = width * height;
  // The terminal census is measured on the FIRST completed pass — the
  // frame the verifier and blank-frame question care about; passes 1..7
  // only anti-alias it. The decoder rejects any alpha outside the exact
  // miss/exhausted/covered vocabulary rather than guessing.
  if (this.surfaceSampleTaken === 0) {
    this.surfaceSettledRayCensus = decodeSurfaceRayCensus(buf, width, height);
  }
  for (let i = 0, p = 0, a = 0; i < px; i++, p += 4, a += 3) {
    for (let c = 0; c < 3; c++) {
      accum[a + c] +=
        state.weight *
        (hdr
          ? Math.pow(Math.max(0, hdr[p + c]), SURFACE_OUTPUT_GAMMA)
          : SURFACE_BYTE_TO_LIGHT[buf[p + c]]);
      layerAccum[a + c] += state.weight * layerBuf[p + c];
    }
    // Signed CoC is monotone camera depth. Arithmetic averaging would let
    // near/far samples cancel at silhouettes, so retain the frontmost
    // covered sample; an all-uncovered pixel keeps the far sentinel 255.
    // Of a faded system's states only the heaviest is asked.
    if (state.leads && layerBuf[p] > 0)
      coc[i] = Math.min(coc[i], layerBuf[p + 3]);
  }
  this.surfaceSampleTaken += 1;
  // The texture now holds THIS pass verbatim — which is already the
  // right image to re-present while pass 1 traces over the target
  // (encodeSurfaceSampleMean takes over from two passes on).
  if (states.length === 1) {
    tex.needsUpdate = true;
    layerTex.needsUpdate = true;
  }
  // The same image's light, for the camera exposure. Whole rounds only,
  // like the mean, and never for a capture: at export scale a second float
  // copy may not fit, so a capture develops its bytes from the sum.
  if (
    hdr &&
    !this.surfaceCaptureFlight &&
    this.surfaceSampleTaken % states.length === 0
  ) {
    this.surfaceSampleLight = surfaceMeanLight(
      accum,
      states.length / this.surfaceSampleTaken,
      this.surfaceSampleLight,
    );
    this.surfaceLightStale = true;
  }
  if (SURFPERF) {
    // The accumulator's whole overhead, the number the host-side-vs-float-
    // target choice was made on: readback + decode, once per PASS.
    console.log(
      `[surfperf] sample fold ${String(this.surfaceSampleTaken)} ` +
        `${String(width)}x${String(height)} read=${(tRead - t0).toFixed(1)}ms` +
        ` decode=${(performance.now() - tRead).toFixed(1)}ms`,
    );
  }
}

/** Read encoded HDR without clipping before the sample accumulator. The
 * parallel bytes are for the current single-sample display and census. */
export function readSurfaceColor(
  this: SurfaceScene,
  target: THREE.WebGLRenderTarget,
  width: number,
  height: number,
  bytes: Uint8Array,
): Float32Array | null {
  if (target.texture.type !== THREE.FloatType) {
    this.host.renderer.readRenderTargetPixels(
      target,
      0,
      0,
      width,
      height,
      bytes,
    );
    return null;
  }
  if (this.surfaceHdrReadback?.length !== bytes.length)
    this.surfaceHdrReadback = new Float32Array(bytes.length);
  const hdr = this.surfaceHdrReadback;
  this.host.renderer.readRenderTargetPixels(target, 0, 0, width, height, hdr);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Math.round(255 * Math.max(0, Math.min(1, hdr[i])));
  return hdr;
}

/** Count the completed target's terminal status: alpha 255 is a hit or
 * floor, 0 a miss, and 128 exhaustion, matching the compute census. */
export function measureSurfaceRayCensus(
  this: SurfaceScene,
  width: number,
  height: number,
): void {
  const px = width * height;
  if (px <= 0) return;
  // A lost context reads back its cleared attachments as all-zero — a
  // census that would publish a false 100% miss. The pump's own gate
  // aborts a frame whose strips ran dead, so this only fires for a loss
  // in the exact window between the last strip and this readback.
  if (
    (this.host.renderer.getContext() as WebGL2RenderingContext).isContextLost()
  ) {
    return;
  }
  const buf = new Uint8Array(px * 4);
  this.readSurfaceColor(this.surfaceSettleTarget, width, height, buf);
  this.surfaceSettledRayCensus = decodeSurfaceRayCensus(buf, width, height);
}

/** Exact status census for the current completed settle pass, or null
 * while that pass is absent/in flight. */
export function surfaceRayCensus(this: SurfaceScene): SurfaceRayCensus | null {
  return this.surfaceSettledRayCensus;
}

/** Read-and-clear {@link surfaceSettleContextLost}. */
export function takeSurfaceSettleContextLost(this: SurfaceScene): boolean {
  const lost = this.surfaceSettleContextLost;
  this.surfaceSettleContextLost = false;
  return lost;
}

/**
 * Share of the completed settle frame that drew something, or null if no
 * settle pass has completed since the last {@link beginSurfaceSettle}.
 * The blank-frame notice reads this on the WebGL arm, where
 * `surface-compute.ts` hands it `(hit + plane) / rays` directly.
 * Same units — a fraction of the settle frame's pixels — and the same
 * classification, so the two engines cannot disagree about whether a
 * document rendered.
 */
export function surfaceCoveredFraction(this: SurfaceScene): number | null {
  const census = this.surfaceSettledRayCensus;
  return census && census.rays > 0 ? census.covered / census.rays : null;
}

/**
 * Re-encode the mean of the folded passes over the readback buffer it was
 * accumulated from — the gamma decode's inverse, see
 * {@link foldSurfaceSample}. In place, so a pass costs one full-frame
 * readback and one upload with no copy between them. Color alpha is left as
 * the trace wrote it — the last folded pass's terminal status rather than
 * an opacity, which is invisible because the present blit strips alpha to 1
 * (three r163+ creates the canvas `alpha: true` regardless of the
 * renderer's `alpha` param, so a coverage-0 pixel that DID reach the canvas
 * composited the page background into the pane — the earlier "canvas is
 * alpha:false" claim here was wrong) and is nothing this path reads.
 * Sidecar alpha is the frontmost covered sample's CoC (all-uncovered stays
 * the far sentinel), deliberately not a near/far-cancelling mean. A
 * no-op at one pass, where the buffer already holds that pass verbatim and
 * a round trip through the table could only lose a least significant bit.
 * A capture passes the camera exposure it froze, and gets the developed
 * picture; the live pane develops its own in the blit.
 */
export function encodeSurfaceSampleMean(
  this: SurfaceScene,
  exposure: SurfaceExposure | null = null,
): void {
  const accum = this.surfaceSampleAccum;
  const layerAccum = this.surfaceSampleLayerAccum;
  const coc = this.surfaceSampleCoc;
  const tex = this.surfaceSampleTexture;
  const layerTex = this.surfaceSampleLayerTexture;
  if (
    !accum ||
    !layerAccum ||
    !coc ||
    !tex ||
    !layerTex ||
    this.surfaceSampleTaken < 2
  ) {
    return;
  }
  // A faded system has a mean only at the end of a round, where the
  // weights summed so far come to the number of rounds.
  const states = this.activeSurfaceOpacityStates.length;
  if (this.surfaceSampleTaken % states !== 0) return;
  const buf = tex.image.data as Uint8Array;
  const layerBuf = layerTex.image.data as Uint8Array;
  if (states > 1) buf.set(this.surfacePassReadback!.color);
  const inv = states / this.surfaceSampleTaken;
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  if (exposure) encodeExposedSurface(accum, 3, inv, exposure, buf);
  for (let p = 0, a = 0, i = 0; p < buf.length; p += 4, a += 3, i++) {
    if (!exposure) {
      buf[p] = Math.round(
        255 * Math.min(1, Math.pow(accum[a] * inv, invGamma)),
      );
      buf[p + 1] = Math.round(
        255 * Math.min(1, Math.pow(accum[a + 1] * inv, invGamma)),
      );
      buf[p + 2] = Math.round(
        255 * Math.min(1, Math.pow(accum[a + 2] * inv, invGamma)),
      );
    }
    layerBuf[p] = Math.round(layerAccum[a] * inv);
    layerBuf[p + 1] = Math.round(layerAccum[a + 1] * inv);
    layerBuf[p + 2] = Math.round(layerAccum[a + 2] * inv);
    layerBuf[p + 3] = coc[i];
  }
  tex.needsUpdate = true;
  layerTex.needsUpdate = true;
}

/**
 * Stretch the last COMPLETED image of the current sequence over `target`
 * (null = the canvas): the mean of the folded passes, or pass 0 verbatim
 * while it is the only one. False — and nothing drawn — before any pass
 * has landed, which is the single-pass caller's whole path: it presents
 * its traced target directly, byte for byte as before supersampling.
 */
export function presentSurfaceSampleImage(
  this: SurfaceScene,
  target: THREE.WebGLRenderTarget | null = null,
  liveOverride: TraceBackgroundReference | null = null,
  depthOfFieldOverride?: boolean,
): boolean {
  const tex = this.surfaceSampleTexture;
  if (!tex || this.surfaceSampleTaken < 1 || this.surfaceFirstRoundOpen)
    return false;
  this.blitSurface(
    tex,
    target,
    this.surfaceSampleLayerTexture,
    this.surfaceSettleBackground,
    liveOverride,
    depthOfFieldOverride,
  );
  this.surfaceSampleMeanReady = true;
  return true;
}

/** A faded system whose opacity states have not all landed once: there is
 * no honest image of it yet. Never true with nothing faded. */
export function surfaceFirstRoundOpen(this: SurfaceScene): boolean {
  const states = this.activeSurfaceOpacityStates.length;
  return states > 1 && this.surfaceSampleTaken < states;
}

/** The frames whose mean draws the live session's faded maps. */
export function activeSurfaceOpacityStates(
  this: SurfaceScene,
): readonly SurfaceOpacityState[] {
  return surfaceOpacityStatesOf(this.activeSurfaceMaterial);
}

/** Point the active tracer at opacity state `pass`, counted round and
 * round. One state is already installed and stays. */
export function installSurfaceOpacityState(
  this: SurfaceScene,
  states: readonly SurfaceOpacityState[],
  pass: number,
): void {
  if (states.length < 2) return;
  const { hidden } = states[pass % states.length];
  if (this.activeSurfaceMaterial === this.surfaceMaterial4)
    setSurfaceRootHidden4(this.surfaceMaterial4, hidden);
  else setSurfaceRootHidden(this.surfaceMaterial, hidden);
}

/**
 * Start the ASYNC full-quality settle job: freeze the camera +
 * full-tier quality uniforms (surface-frames.ts abandons the job on any
 * invalidation, so they cannot go stale mid-job), seed the settle target
 * with the parked preview stretched to full size — per-step progress
 * blits then show the preview sharpening strip by strip, never
 * uninitialized rows — and arm the strip planner.
 * {@link stepSurfaceSettle} does the actual tracing, a bounded slice per
 * animation frame. It always ARMS — however expensive the frame, the
 * planner's caps keep every submission bounded and the progressive
 * blits keep the grind visible and interruptible; a silent refusal
 * would read as a broken render (the preemption hang's review lesson).
 */
export function beginSurfaceSettle(
  this: SurfaceScene,
  seed: "preview" | "hold" = "preview",
): void {
  // surface-frames.ts holds the settle off until the preview is done; a
  // still-armed job here would resume later with THIS frame's full-tier
  // uniforms, so drop it defensively.
  this.abandonSurfacePreview();
  const size = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
  sizeTarget(this.surfaceSettleTarget, size.x, size.y);
  this.surfaceSettleBackground = this.setSurfaceFrameUniforms(
    "full",
    size.y,
    size.y,
  );
  // Seed for the rows the strips haven't traced yet. "preview" — the
  // normal choreography — upscales the completed preview of THIS pose.
  // "hold" (the previews-off pref) keeps the target's own stale pixels:
  // no preview of this pose exists, and the previous settled frame is the
  // exact image the frozen pane is already showing, so the develop stays
  // seamless.
  // (A resize re-allocates the target and the hold seed degrades to
  // undefined rows — rare, and strips overwrite them progressively.)
  if (seed === "preview") {
    this.blitSurface(
      this.surfacePreviewTarget.texture,
      this.surfaceSettleTarget,
      this.surfacePreviewTarget.textures[1],
      this.surfacePreviewBackground,
    );
  } else {
    // With previews disabled there is no coherent same-pose layer to seed
    // from. Start uncovered so a mid-frame background edit remains exact.
    this.seedSurfaceTarget(
      this.surfaceSettleTarget,
      this.surfaceSettleBackground,
    );
  }
  // Force the seed — and every frame still queued before it — to
  // COMPLETE before the probe strip runs, so the probe's measurement is
  // the probe alone, not leftover backlog. A 1x1 readback is the one
  // sync a driver cannot fake (see renderSurfaceStrips); on a healthy
  // device this is microseconds.
  this.host.renderer.setRenderTarget(this.surfaceSettleTarget);
  const gl = this.host.renderer.getContext() as WebGL2RenderingContext;
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, SYNC_PIXEL);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  this.host.renderer.setRenderTarget(null);
  // The barrier above just drained any pooled backlog with the queue —
  // its fences carry nothing the settle needs (the normal
  // choreography completes the preview before this runs, so a pool
  // here is the rare defensive-abandon case). Flush so the settle's
  // clean-probe invariant holds exactly as before inheritance existed.
  this.flushStripBacklog();
  // Probe SIZED from the completed preview's measured per-pixel cost —
  // or the pessimistic fold prior when none exists. The
  // rows-fraction probe this replaces was the settle's one unmeasured
  // submission: at full resolution on a fold system it measured up to
  // ~15s of GPU, past the i915 7.5s preemption window — the
  // kernel-confirmed context-loss class. Sized from the prior, the probe
  // plans ~one strip target of predicted GPU and the real measurement
  // takes over from the second strip.
  if (SURFPERF) {
    console.log(
      `[surfperf] settle armed prior=${String(this.surfaceStripPriorMsPerPx())}` +
        ` worst=${this.surfaceStripWorstMsPerPx().toFixed(2)}` +
        ` evidenced=${String(this.stripEvidence.evidencedRawMsPerPx)}` +
        ` partial=${this.stripEvidence.partialRawMsPerPx.toFixed(3)}`,
    );
  }
  // The settle is the one live frame worth supersampling — it is what a
  // parked view finally shows, and the escape-time objects' speckle is
  // sub-pixel structure no march budget or viewport reaches (measured on
  // the compute engine this arm stands in for). Pass
  // 0 is armed exactly as it always was, below.
  this.beginSurfaceSamples(this.surfaceSettleSamples, size.x, size.y);
  this.surfaceSettledRayCensus = null;
  this.surfaceStripJob = this.newStripJob(
    createStripPlanner(size.y, size.x, {
      priorMsPerPx: this.surfaceStripPriorMsPerPx(),
      worstMsPerPx: this.surfaceStripWorstMsPerPx(),
      maxStripPixels: this.surfaceLightingStripCap(),
    }),
    this.surfaceStripPriorMsPerPx(),
    SURFACE_SETTLE_PRESENT_MS,
  );
}

/**
 * Advance the settle job — pipelined strips against the shared queue
 * budget — and repaint the canvas with the progress (the traced strips
 * over the preview-seeded rest) on the pump's present-on-drain cadence.
 * Returns true when the frame is complete (the job is then disarmed).
 * No-op true when no job is running.
 *
 * "Complete" means the whole SUPERSAMPLING SEQUENCE: a
 * finished pass folds itself into the running mean and arms the next
 * one here, so the caller's loop is unchanged and its own settled flag
 * still means "this is the final image". Pass 0 lands exactly when it
 * always did.
 */
export function stepSurfaceSettle(this: SurfaceScene): boolean {
  if (!this.surfaceStripJob) return true;
  const result = this.renderSurfaceStrips(SURFACE_STRIP_QUEUE_MS);
  const action = settleAction(result, this);
  if (action === "lost") {
    // The context died under the settle: no census, no present, no
    // accumulator fold — the target holds nothing this session drew, and
    // a census read from it would publish a false 100% miss. Latched for
    // surface-frames.ts to disclose; the settle sequence ends.
    this.surfaceSettleContextLost = true;
    return true;
  }
  if (action !== "advance") {
    // Present into the pump's drain gap. Pass 0 shows its own strips
    // sharpening over the preview seed, exactly as this always did; a
    // LATER pass repaints the last completed image instead —
    // the gap itself is what keeps the queue from running permanently
    // full, but the pass being traced over the target must not be shown
    // half-done.
    // A faded system has nothing to show before its first round is whole:
    // the canvas keeps the blended preview.
    if (action === "present") {
      if (this.surfaceSampleIndex === 0 || !this.presentSurfaceSampleImage()) {
        this.blitSurface(
          this.surfaceSettleTarget.texture,
          null,
          this.surfaceSettleTarget.textures[1],
          this.surfaceSettleBackground,
        );
      }
    }
    return false;
  }
  return this.advanceSurfaceSettleSample();
}

/**
 * A settle pass just completed: fold it in, present, and arm
 * the next one — or report the sequence finished.
 *
 * PASS 0 IS THE PRE-SUPERSAMPLING SETTLE and is presented as one: the
 * traced target itself, at the moment it always arrived. Everything after it
 * only refines, and an abandon between passes leaves the canvas showing
 * the mean of what completed — never a partially traced pass, which is
 * why the later jobs repaint that mean into their drain gaps rather than
 * the target they are writing.
 */
export function advanceSurfaceSettleSample(this: SurfaceScene): boolean {
  const target = this.surfaceSettleTarget;
  if (this.surfaceSampleTotal <= 1) {
    // `?surfacesamples=1` — no accumulator, so the status census has to
    // buy its own readback. One frame, once per settle, on a
    // debug path: the alternative is a blank-frame notice that silently
    // stops working under the flag that exists to A/B this arm.
    this.measureSurfaceRayCensus(target.width, target.height);
    this.blitSurface(
      target.texture,
      null,
      target.textures[1],
      this.surfaceSettleBackground,
    );
    return true;
  }
  const first = this.surfaceSampleIndex === 0;
  this.foldSurfaceSample();
  this.encodeSurfaceSampleMean();
  if (
    !this.surfaceFirstRoundOpen &&
    (first || !this.presentSurfaceSampleImage())
  ) {
    // Pass 0 presents its own TARGET — the pre-supersampling settle, at
    // the moment it always arrived — and never the readback of it.
    this.blitSurface(
      target.texture,
      null,
      target.textures[1],
      this.surfaceSettleBackground,
    );
  }
  this.surfaceSampleIndex += 1;
  if (this.surfaceSampleIndex >= this.surfaceSampleTotal) return true;
  if (SURFPERF) {
    console.log(
      `[surfperf] settle sample ${String(this.surfaceSampleIndex)}/` +
        `${String(this.surfaceSampleTotal)} armed`,
    );
  }
  this.surfaceStripJob = this.armSurfaceSamplePass(target.width, target.height);
  return false;
}

/** Discard the in-flight settle job (a fresh invalidation supersedes
 * it). The settle target keeps its stale pixels; nothing reads them
 * until a new job re-seeds it. The completed-full-frame cost dies with
 * the pose too: every invalidation lands here, so the
 * capture predictor can never price a pose the measurement didn't
 * see. */
export function abandonSurfaceSettle(this: SurfaceScene): void {
  // Settle fences pool for the NEXT preview to adopt: the
  // abandon crosses render targets, but the GL queue is one — the
  // re-armed preview's strips execute behind these exact submissions.
  this.poolStripBacklog(this.surfaceStripJob);
  this.surfaceStripJob = null;
  this.surfaceFullPxCostMs = null;
  this.surfaceSettledRayCensus = null;
}

/** Whether a settle job is mid-flight (surface-frames.ts steps it). */
export function surfaceSettleActive(this: SurfaceScene): boolean {
  return this.surfaceStripJob !== null;
}

/**
 * Repaint the canvas from the COMPLETED settle target — the cheap
 * repaint for recorder frames of a parked, already-settled view (the
 * caller tracks validity; a re-trace would be seconds of GPU for an
 * identical image).
 */
export function presentSettledSurface(this: SurfaceScene): void {
  // The supersampled settle's own image is the MEAN, not the last pass
  // left in the target — a re-present has to repaint what the
  // pane is already showing, or a recorder frame of a parked view would
  // be visibly noisier than the view it recorded.
  if (this.surfaceSampleMeanReady && this.presentSurfaceSampleImage()) return;
  this.blitSurface(
    this.surfaceSettleTarget.texture,
    null,
    this.surfaceSettleTarget.textures[1],
    this.surfaceSettleBackground,
  );
}
