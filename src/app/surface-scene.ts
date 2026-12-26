/** Surface resources for one canvas. Only the host can move its camera,
 * resize its drawing buffer or paint overlays. Methods share one tracer
 * and one fence queue across previews, full frames and saves. */
import * as THREE from "three";
import { type SurfaceLightingRuntime } from "../fractal/surface-lighting";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { BackgroundShapeSpec } from "../fractal/background-shape";
import type { ShapeTrap, Vec3, Vec4 } from "../fractal/types";

import type { BackgroundGradient } from "./background";
import {
  createSurfaceBlitMaterial,
  createSurfaceMaterial,
} from "./surface-material";
import {
  createLearningPreviewGovernor,
  createPreviewGovernor,
} from "./render-tier";
import { StripCostEvidence } from "./strip-evidence";
import { createSurfaceMaterial4 } from "./surface-material-4d";
import type { SurfaceOpacityState } from "../fractal/surface-opacity";
import type {
  SurfaceExposure,
  SurfaceLight,
} from "../fractal/surface-exposure";
import { type SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import type { SurfaceParams } from "./state";
import { type SurfaceRayCensus } from "./surface-ray-census";
import {
  type TraceBackgroundImage,
  type TraceBackgroundReference,
} from "../fractal/surface-background-layer";
import type { SurfaceStripJob } from "./surface-scene-job";
import * as capture from "./surface-scene-capture";
import * as compute from "./surface-scene-compute";
import * as core from "./surface-scene-core";
import * as preview from "./surface-scene-preview";
import * as pump from "./surface-scene-pump";
import * as settle from "./surface-scene-settle";
import * as systems from "./surface-scene-systems";
export interface SurfaceHost {
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly balloonPaletteEnabled: boolean;
  readonly balloonPaletteLUTVersion: number;
  readonly balloonEchoPaletteTexture: THREE.DataTexture | null;
  readonly balloonTint: Vec3;
  readonly balloonTintStrength: number;
  readonly fourDHalfExtents: Vec4;
  readonly fogTint: Vec3;
  readonly fogTintStrength: number;
  readonly fogDensity: number;
  renderNeeded: boolean;
  readonly rightInsetPx: number;
  readonly viewportHeight: number;
  readonly viewportWidth: number;
  readonly backdrop: BackgroundGradient;
  readonly backdropImage: TraceBackgroundImage | null;
  readonly backdropImageMean: readonly [number, number, number];
  readonly backdropTexture: THREE.CanvasTexture;
  readonly backdropImageActive: boolean;
  paintVeil(): void;
  withCenteredProjection<T>(readback: () => T, invalidate?: boolean): T;
  withPixelRatio<T>(ratio: number, readback: () => T): T;
  exportPixelRatio(scale: number): number;
  exportSize(scale?: number): { width: number; height: number };
  backgroundShapeSpecForImage(
    width: number,
    height: number,
  ): BackgroundShapeSpec;
  renderSurfaceLightGuides(camera: THREE.Camera, cssHeight: number): void;
}
export class SurfaceScene {
  // The live surface session's unified per-slot materials, or null for a
  // classic+none document — SESSION state set beside the system itself (planSurface
  // computes it once per surface enter through surface-slots.ts's gate).
  // Three readers: setSurfaceMaterials pushes it into both fragment
  // materials' uniform lanes + independent finish/pattern defines, and
  // surfaceComputeFrameSpecAt discloses it on every compute frame spec so
  // the offline force-frame memo key re-traces when a timeline leg's
  // document authors different materials under a parked camera (the compute
  // renderer's own copy is create-time, packed into its shadeMaps buffer).
  surfaceMaterials: SurfaceMaterialSlots | null = null;

  // The surface render: the IFS attractor sphere-traced as an
  // implicit surface against an analytic distance estimator (see
  // surface-material.ts / surface-de.ts). No volume, no worker — the whole
  // "session" is uniforms, so like the solid render the camera stays LIVE.
  readonly surfaceMaterial: THREE.ShaderMaterial;
  /** The 4D twin: same tracer one dimension up, marching the
   * w = w0 slice of the rotor-posed 4D attractor (surface-material-4d.ts /
   * surface-de-4d.ts). Shares {@link surfaceQuad}. */
  readonly surfaceMaterial4: THREE.ShaderMaterial;
  /** The material {@link renderSurface} traces with — assigned by
   * {@link setSurfaceSystem} (3D) / {@link setSurfaceSystem4} (4D), so the
   * render/capture paths stay dimension-agnostic. */
  activeSurfaceMaterial: THREE.ShaderMaterial;
  readonly surfaceQuad: FullScreenQuad;
  /** Last rotor + w0 pushed to the 4D tracer — {@link setSurface4View} is
   * called every 4D-surface frame (paused tumble included), so equality
   * short-circuits the dirty flag exactly like {@link setRot4}. */
  readonly surface4Rot = new Array<number>(16).fill(NaN);
  surface4W0 = NaN;
  /** Last slab half-thickness pushed alongside {@link surface4W0},
   * in the same world w units — part of the same equality guard. */
  surface4HalfW = NaN;
  /** The 3D empty-space-skipping grid texture the march
   * samples before paying a descent, or null while none is uploaded —
   * gridless marching is always correct, just slower. Owned here (created
   * in {@link setSurfaceGrid}, disposed on every system change and on the
   * next upload); the material only holds uniforms into it. */
  surfaceGridTexture: THREE.Data3DTexture | null = null;

  /** The installed grid cube's half side, kept beside the texture because
   * {@link applySurfaceGridEnable} re-answers the balloon's grid-validity
   * predicate against it at every balloon change — the grid itself never
   * moves, only `R` does. `null` exactly when no grid is installed. */
  surfaceGridHalfExtent: number | null = null;
  /** The installed grid's per-axis cell count, kept beside the texture for
   * {@link surfaceGridInfo} — the worker may deliver a downshifted
   * resolution the request only named as a ceiling, and which grid was
   * actually built is the fact a boot-to-boot determinism investigation
   * reads. `null` exactly when no grid is installed. */
  surfaceGridResolution: number | null = null;
  /** Which installed system an empty-space grid may be built for: a 3D
   * install ({@link setSurfaceSystem}) and every in-place retarget
   * ({@link retargetSurfaceSystem} and its twins) issue a new one.
   * surface-grid-requests.ts reads {@link surfaceGridTicket} when it requests
   * a build and hands it back with the result; {@link setSurfaceGrid} refuses a
   * build whose ticket is no longer current, because its floors bound an
   * earlier system's DE and would skip straight through the live surface. */
  surfaceGridEpoch = 0;
  /** The surface balloon: the DE ball of the INSTALLED surface system —
   * balloonBall(de) for IFS systems, the origin-centered bailout ball for
   * escape systems — recorded by {@link setSurfaceSystem} and {@link
   * setEscapeSystem} so {@link setSurfaceBalloon} can derive the uniform spec
   * from whatever system is actually live (and a new install re-derives under
   * a stored on flag). Null until the first surface install; the 4D install
   * path stores `balloonBall4(de)` and applies through these same methods
   * (see {@link setSurfaceSystem4}). */
  surfaceBalloonBall: { center: Vec3; radius: number } | null = null;
  /** Stable autofocus target for Surface depth of field. Unlike the balloon
   * ball, this remains present for filled escape-family sessions; unlike the
   * floor ball, it never depends on whether the Floor control is enabled. */
  surfaceFocusBall: { center: Vec3; radius: number } | null = null;
  surfaceBalloonOn = false;
  /** The ground plane's session ball: balloonBall(de) for IFS
   * installs, the origin bailout ball for escape — a SEPARATE field from
   * {@link surfaceBalloonBall} because escape sessions null that one
   * (the balloon degenerates there) while the classic Mandelbox floor is
   * exactly an escape session's look. Null until the first surface
   * install; the 4D install path sets it from `balloonBall4(de)` like the
   * balloon's. */
  surfaceGroundBall: { center: Vec3; radius: number } | null = null;
  /** The persisted Floor toggle's stored intent, pushed by
   * {@link setSurfaceGroundPlane} and re-asserted against the installed
   * system after every install/toggle — the {@link surfaceBalloonOn}
   * discipline. The material define may sit BELOW this intent (the
   * balloon variant refuses the plane arm); the intent survives so the
   * floor returns when the balloon leaves. */
  surfaceGroundPlaneOn = false;
  surfaceFloorPaletteAlbedo: Vec3 | null = null;
  /** Normalized balloon radius (multiples of the raw ball radius —
   * buildBalloon's rMult). 1.6 mirrors {@link balloonEchoRadius}'s inert
   * default; every session overwrites it before it can matter. */
  surfaceBalloonRMult = 1.6;
  /** Lazily allocated 256x1 ramp for the surface tracer's palette/height/
   * radius color sources — dimensions never change, so one texture is
   * mutated in place (see {@link setSurfaceColorLUT}). */
  surfaceLUTTexture: THREE.DataTexture | null = null;
  /** Preview-tier target: while the view moves, the tracer
   * renders here at {@link surfacePreviewGovernor}'s current rung of the
   * drawing buffer and {@link surfaceBlitQuad} stretches it over the
   * canvas. Lazily sized in {@link renderSurface} so resizes/DPR changes —
   * and adaptive rung changes — are absorbed without a per-frame
   * reallocation. */
  readonly surfacePreviewTarget: THREE.WebGLRenderTarget;
  readonly surfaceBlitMaterial: THREE.ShaderMaterial;
  readonly surfaceBlitQuad: FullScreenQuad;
  /** The ACTIVE DE's full-detail descent/iteration cap: installed from the
   * session's base depth, then extended by Continuous zoom. The preview tier
   * clamps `uMaxDepth` below it and the full tier restores it, so the two
   * tiers can interleave freely. */
  surfaceFullMaxDepth = 0;
  /** Unmagnified session depth and, for inverse-IFS surfaces, its certified
   * slowest contraction. Continuous zoom derives the live full depth from
   * these instead of compounding each wheel event onto the previous result. */
  surfaceBaseMaxDepth = 0;
  /** Finite emitter unions must finish B and visit the root even in preview. */
  surfaceMinimumDepth = 0;
  surfaceSlowestSigma: number | null = null;
  surfaceZoomMagnification = 1;
  /** Which (scale, depth) rung preview traces currently cost, driven by
   * the measured cost of the traces themselves. Reset by
   * {@link setSurfaceSystem}/{@link setSurfaceSystem4}: a new DE is a new
   * cost profile, so the ladder re-adapts from the shipped 0.3 rung rather
   * than inheriting a verdict measured on the previous system. The rung's
   * depth is derived per frame in {@link setSurfaceFrameUniforms} rather
   * than cached, so it always matches both the live rung and the active
   * DE's own full depth — the contraction-aware clamp that keeps a
   * slow-map system from previewing as one giant core ball. */
  readonly surfacePreviewGovernor = createPreviewGovernor();
  /** The same for previews in real light, whose time follows their size far
   * less. */
  readonly surfaceRealPreviewGovernor = createLearningPreviewGovernor();
  /** Full-resolution target every FULL-quality trace renders into as
   * adaptive scissored strips: a forced-completion readback
   * between strips keeps every GPU submission bounded, so a pathological
   * close-up can no longer wedge the GPU process — the failure that used
   * to require a browser restart. The async settle job spreads the strips
   * across animation frames; {@link renderSurface}'s full tier runs them
   * to completion synchronously (offline export, thumbnails), and
   * {@link captureSurfaceFrame} drains them while yielding. */
  surfaceSettleTarget: THREE.WebGLRenderTarget;
  /** Background snapshot baked into each MRT target's legacy RGB. The
   * sidecar attachment makes that RGB cheaply re-compositable against a
   * later live backdrop without touching the tracer. */
  surfacePreviewBackground: TraceBackgroundReference | null = null;
  surfaceSettleBackground: TraceBackgroundReference | null = null;
  /** In-flight strip job over {@link surfaceSettleTarget}, or null. */
  surfaceStripJob: SurfaceStripJob | null = null;
  /** Passes the ACTIVE {@link surfaceSettleTarget} supersampling sequence
   * wants — {@link surfaceSettleSamples} for a settle or an
   * interactive Save-PNG, 1 for everything else, which is every path that
   * existed before supersampling. */
  surfaceSampleTotal = 1;
  /** Which pass of that sequence is IN FLIGHT (0-based). */
  surfaceSampleIndex = 0;
  /** Off when one sample per pixel was asked for and the sequence only
   * exists for its opacity states: every pass then aims at the centre. */
  surfaceSampleJittered = false;
  /** One pass's bytes before they are weighed into the mean. A faded
   * system's pass is not a picture to present, so it never lands in
   * {@link surfaceSampleTexture}. */
  surfacePassReadback: { color: Uint8Array; layer: Uint8Array } | null = null;
  /** Passes already folded into {@link surfaceSampleAccum}. */
  surfaceSampleTaken = 0;
  /** Linear-light sum of the completed passes, 3 floats per pixel.
   * f32 rather than a float render target: this arm is the
   * FALLBACK one — no adapter, `?surfacegl`, a lost device — so it may
   * not assume `EXT_color_buffer_float`, and the sum then costs no
   * precision at all. See {@link foldSurfaceSample} for where the gamma
   * decode happens and why. */
  surfaceSampleAccum: Float32Array | null = null;
  /** Byte-domain sums of the coverage/fog/background-weight sidecar. The
   * RGB mean keeps the existing linear-light path; metadata is averaged in
   * its own affine domain for changed-background presentation. */
  surfaceSampleLayerAccum: Float32Array | null = null;
  /** Frontmost signed-CoC byte per pixel across completed samples. Kept as
   * one byte/pixel instead of growing the float RGB sidecar accumulator. */
  surfaceSampleCoc: Uint8Array | null = null;
  /** RGBA8 scratch the passes read back into and the mean is encoded back
   * into — the {@link surfaceSampleTexture}'s own storage, so a pass costs
   * one readback and one upload, no intermediate copy. */
  surfaceSampleTexture: THREE.DataTexture | null = null;
  surfaceSampleLayerTexture: THREE.DataTexture | null = null;
  /** Frame the sequence's buffers are sized for. */
  surfaceSampleWidth = 0;
  surfaceSampleHeight = 0;
  /** Whether {@link surfaceSampleTexture} currently holds a mean of two or
   * more completed passes — i.e. whether it, rather than the settle
   * target, is the image this surface last presented. */
  surfaceSampleMeanReady = false;
  /** Exact terminal-ray census of the FIRST completed pass in the current
   * settle, or null before that pass completes (and after invalidation).
   * Read from the invisible trace-target alpha status bytes in the readback
   * the accumulator already pays for. */
  surfaceSettledRayCensus: SurfaceRayCensus | null = null;
  /** True while {@link captureSurfaceFrame}'s yielding drain owns
   * {@link surfaceSettleTarget} and the full-tier uniforms — see
   * {@link surfaceCaptureBusy} for who has to respect it. */
  surfaceCaptureFlight = false;
  /** In-flight strip job over {@link surfacePreviewTarget}, or null. Preview
   * traces used to be ONE unbounded GPU submission — the one path the
   * settle/capture tiers' strips left unarmored, and on fold-frontier systems
   * (10^2-10^4x an affine descent per pixel) or software GL the FIRST frame
   * of a session could hand the GPU watchdog a minutes-long submission before
   * the preview governor had any sample to act on. Now every preview renders
   * as the same forced-completion scissor strips as the settle/capture tiers,
   * advanced by a per-frame budget: a frame too heavy to finish presents its
   * partial progress and continues (or is superseded by the next
   * invalidation, feeding the governor an extrapolated cost so the ladder
   * still learns). `spentMs` accumulates the job's own measured strip time
   * across frames — the governor sample on completion. */
  surfacePreviewJob: SurfaceStripJob | null = null;

  /** The opacity states (`surface-opacity.ts`) this preview blends, which of
   * them its job traces, and the GPU time its finished siblings took. Held
   * from the arm, because a continuous-motion leg can retarget the system
   * under a preview that spans frames. A system with nothing faded has one
   * state, so one job is the whole preview. */
  surfacePreviewStates: readonly SurfaceOpacityState[] = [];
  surfacePreviewPass = 0;
  surfacePreviewPassesMs = 0;

  /** The running mean of a faded preview's passes and its back buffer, built
   * on the first one that needs them. */
  surfaceOpacityMix: {
    material: THREE.ShaderMaterial;
    quad: FullScreenQuad;
    mean: THREE.WebGLRenderTarget;
    back: THREE.WebGLRenderTarget;
  } | null = null;
  /** In-flight fences a superseded/abandoned strip job left behind,
   * awaiting adoption by the next job to arm. Deleting them (the old
   * behavior) forgot that the submitted GPU work still executes FIFO ahead of
   * everything a successor submits: the successor's refill
   * ceiling under-counted the queue (each re-arm in a drag burst stacked
   * another mispriced probe behind the grinding backlog) and its FIRST
   * fence attributed the whole backlog's GPU time to its own strip's
   * pixels (measured ~90x on an order-6 4D kaleidoscope leg), poisoning the
   * preview px-cost field and the settle's evidence caps. Pooled entries
   * keep submission order — everything rides the ONE GL queue — and
   * `busyMark` keeps the oldest job's busy continuity so the successor's
   * first batch attributes over backlog + own pixels. Adopted at
   * {@link armSurfacePreview}/{@link beginSurfaceSettle}/
   * {@link beginSurfaceFullFrame} arm time; a system upload flushes
   * instead (cross-system observations must not seed a fresh evidence
   * chain). */
  surfaceStripBacklog: {
    entries: { sync: WebGLSync; px: number }[];
    px: number;
    busyMark: number;
    /** Predicted GPU cost (ms) of `px` at the pooling jobs' own estimates
     * — the bound on how much busy wall this pool can honestly still
     * owe. A pool has a timestamp, not a clock: nothing observes it
     * while it waits, so an adoption minutes later would otherwise carry
     * a busy origin from work that finished in the first second, and the
     * adopting job's first batch would read (and TEACH) that whole idle
     * wall as trace cost. */
    predictedMs: number;
  } | null = null;
  /** Scene holding a throwaway mesh that shares the active surface
   * material, for {@link compileSurfaceMaterial}'s async program compile.
   * Lazily built once. */
  surfaceCompileScene: THREE.Scene | null = null;
  surfaceCompileMesh: THREE.Mesh | null = null;
  /** Measured per-pixel cost (ms) of the FRESHEST preview evidence for the
   * current system — the last completed preview trace, or a superseded job's
   * partial attribution when a re-arm interrupted one that had measured
   * (fresher pose wins; see {@link armSurfacePreview}) — or null before any.
   * SIZES the next job's probe strip (the planner turns a prior into a
   * pixel-bounded probe), so a heavy DE's first submission is target-sized
   * from its very first strip, and prices the pipelined queue's est-side
   * admission. Reset with the governor on every system upload — a new DE is a
   * new cost profile. */
  surfacePreviewPxCostMs: number | null = null;
  /** Measured per-pixel cost (ms) of the last COMPLETED full-tier frame —
   * a finished settle job or a finished capture drain — for the CURRENT
   * pose, or null. The capture cost ceiling's best predictor:
   * unlike {@link surfacePreviewPxCostMs} it needs no tier-gap scaling.
   * Cleared wherever the pose-validity of a settle dies — every
   * {@link abandonSurfaceSettle} (each preview invalidation lands there)
   * and every system upload — so it can never price a moved pose. */
  surfaceFullPxCostMs: number | null = null;
  /** Whether the active WebGL surface DE is FOLD-CLASS (fold maps or a
   * fold lens — `surfaceDescentCostWeight` > 1): before ANY measurement
   * exists, its strip probes are sized from the pessimistic
   * {@link STRIP_FOLD_PRIOR_MS_PER_PX} instead of the rows-fraction
   * default. The unprimed rows-fraction probe on a fold system was
   * the kernel-confirmed i915 preemption hang: 0.5-4ms/px at full
   * resolution put the one submission that runs before measurement past
   * the 7.5s watchdog. Affine and escape-time systems (microseconds per
   * pixel) keep the legacy probe. */
  surfaceDeFoldClass = false;
  /** The strip cost evidence chain — completed observations own the
   * price in both directions, partials raise only, captures seed-or-raise.
   * The rules and their measured verdicts live in strip-evidence.ts
   * (extracted per the capture-cost.ts precedent so they test without a
   * WebGL context); reset on every system upload. */
  readonly stripEvidence = new StripCostEvidence();
  /** Whether the ACTIVE surface session renders on the WebGPU compute path
   * — set by {@link enterSurfaceComputeSession}. While true the
   * fold GLSL is never compiled: {@link renderSurface} degrades to a
   * re-present so a stray call cannot trigger the ~25s Mesa link the
   * compute path exists to avoid, and {@link captureThumbnail} reads the
   * last presented frame instead of tracing. */
  surfaceComputeActive = false;
  surfaceRealLightFailed = false;
  surfaceRealLightShare = 1;
  /** How much of its own blur the ordinary light of such a picture has. */
  surfaceOrdinaryBlur = 1;
  /** Whether that compute session is the 4D kind — set by {@link
   * enterSurfaceCompute4Session}. While true every frame spec carries the
   * live rotor/slice view4 for the affine4 kernel's params tail (per-frame,
   * the fragment tracer's live-uniform discipline across the WebGPU seam). */
  surfaceCompute4 = false;
  /** Whether that compute session's kernels carry the balloon
   * inverted-union wrapper — the SESSION's record, frozen at
   * {@link enterSurfaceComputeSession} beside the create-target's flag,
   * deliberately distinct from the live {@link surfaceBalloonOn} toggle:
   * a balloon kernel's 320-byte params struct needs the spec's balloon
   * block on EVERY frame of the session, however the toggle moves before
   * the restart lands (a toggle flip re-enters the session with fresh
   * kernels). While true every frame spec carries the live
   * center/rho/R/far block re-derived from the stored ball + rMult —
   * the R slider's per-frame door, view4's discipline. */
  surfaceComputeBalloon = false;
  /** Whether the ACTIVE compute session's kernels carry the ground-plane
   * arm — the {@link surfaceComputeBalloon} discipline:
   * created-with is what the 336-byte params struct needs on EVERY frame
   * of the session, however the toggle moves before the restart lands.
   * While true every frame spec carries the live floor block re-derived
   * from the stored ball. */
  surfaceComputeGroundPlane = false;
  /** Whether the ACTIVE compute session's kernels carry the shape-trap
   * channel — the {@link surfaceComputeBalloon} discipline: created-with
   * is what the trap-grown params struct needs on EVERY frame of the
   * session (a shape edit re-enters with fresh kernels). While true every
   * frame spec carries the stored document block re-read at assembly, so
   * pose/threshold/fade edits are live per frame. */
  surfaceComputeShapeTrap = false;
  /** Whether the ACTIVE surface session — either engine — carries the
   * shape-trap channel at all: set by the forward installers/enters, false
   * for every descent session. The `"shapeTrap"` color source resolves to
   * `"transform"` while this is false ({@link surfaceColorSourceIndex}'s
   * pinned fallback). */
  surfaceShapeTrapLive = false;
  /** The document's shape-trap block, stored by
   * {@link setSurfaceShapeTrap} — the ONE source the GLSL uniforms and
   * every compute frame spec re-derive from, `surfaceBalloonRMult`'s
   * live-value discipline. */
  surfaceShapeTrap: ShapeTrap | null = null;
  /** Rays the ACTIVE compute session's device can trace as ONE frame
   * — `SurfaceComputeRenderer.maxFrameRays`, handed over at
   * create by {@link setSurfaceComputeRayCap}. Infinity until then (and
   * again after exit), which reads as "unbounded" everywhere it is
   * consulted: {@link captureSurfaceComputeFrame} still tiles at
   * SURFACE_COMPUTE_MAX_TILE_RAYS, and the live fit becomes a no-op. */
  surfaceComputeRayCap = Number.POSITIVE_INFINITY;
  /** Whether a live frame has already been fitted under
   * {@link surfaceComputeRayCap} this session — the one-shot latch behind
   * the "traced at N x M" console note, so an every-frame clamp discloses
   * itself once instead of per frame. */
  surfaceComputeFitNoted = false;
  /** Last compute frame, uploaded as a plain RGBA8 texture and stretched
   * over the canvas by the shared surface blit — the same presentation
   * seam as the preview/settle targets, so capture and the recorder keep
   * reading the one WebGL canvas. Row 0 is the BOTTOM row (the kernel's
   * py=0 is ndcY=-1), which is exactly an unflipped DataTexture under the
   * blit quad's v=0-at-bottom UVs. */
  surfaceComputeTexture: THREE.DataTexture | null = null;
  surfaceComputeLayerTexture: THREE.DataTexture | null = null;
  surfaceComputeBackground: TraceBackgroundReference | null = null;
  surfaceComputeMetadataInSourceAlpha = false;
  /** How much of the ordinary blur that picture still gets on its way to the
   * screen, where the scene has Depth of Field: all of it, or what the lens of
   * its real light has not done. */
  surfaceComputeBlurOwed = 1;
  /** Background edits are presentation work while Surface owns the canvas.
   * They never set renderNeeded (the trace dirty bit); tickRender consumes
   * this latch through presentSurfaceComposite. */
  surfaceDisplayActive = false;
  surfaceCompositePending = false;
  surfaceLightingBoundRadius = 1;
  surfaceLightingFrameRuntime: SurfaceLightingRuntime | undefined;
  surfaceLightingBackgroundTexture: THREE.DataTexture | null = null;
  surfaceHdrReadback: Float32Array | null = null;
  /** Surface-owned retained-frame optical treatment. Metadata is produced
   * unconditionally, so this flag changes presentation without retracing. */
  surfaceDepthOfField = false;
  /** The camera exposure a lit picture is shown under, or null for the
   * classic clip: presentation too, from the light kept in the fields below. */
  surfaceExposure: SurfaceExposure | null = null;
  /** The averaged light behind {@link surfaceComputeTexture}, or null for a
   * picture that has none: unlit, or a capture larger than the pane. */
  surfaceComputeLight: SurfaceLight | null = null;
  /** {@link surfaceComputeTexture} does not hold that light's classic bytes,
   * because an exposure was on and nothing needed them. */
  surfaceComputeBytesOwed = false;
  /** The light behind {@link surfaceSampleTexture}: the WebGL arm's. */
  surfaceSampleLight: Float32Array | null = null;
  /** The one of those two last shown under an exposure, on the GPU. */
  surfaceLightTexture: THREE.DataTexture | null = null;
  surfaceLightStale = false;
  /** The last source actually shown on the canvas, retained so a backdrop
   * tween can repaint it without re-tracing. */
  surfacePresentation: {
    color: THREE.Texture;
    layer: THREE.Texture | null;
    background: TraceBackgroundReference | null;
    /** Capture-only compact sidecar transport; live frames keep full uLayer. */
    metadataInSourceAlpha: boolean;
  } | null = null;
  /** Live SurfaceParams snapshot for compute frame specs — kept beside the
   * GLSL uniform writes in {@link setSurfaceParams} so both paths read the
   * one document. */
  surfaceComputeParams: SurfaceParams | null = null;
  /** Effective settle/capture sample count, including any diagnostic query
   * override resolved once by main.ts. Previews remain one sample. */
  surfaceSettleSamples = 8;
  /** Bumped by {@link setSurfaceColorLUT} so the compute renderer
   * re-uploads its LUT texture only when the ramp actually changed. */
  surfaceLUTVersion = 0;

  /** The active settle ran against a LOST GL context, latched by
   * {@link stepSurfaceSettle} and consumed once by surface-frames.ts,
   * which discloses it. Nothing about that frame is publishable:
   * the target holds nothing the session drew, and a census read from it
   * would report an honest-looking 100% miss that is a lie. */
  surfaceSettleContextLost = false;
  /** A backdrop edit can reuse an unlit picture with a retained layer.
   * Traced lighting consumes the backdrop itself and needs another pass. */
  backgroundChanged() {
    if (
      this.surfaceComputeParams?.lighting === undefined &&
      this.surfaceDisplayActive &&
      this.surfacePresentation !== null &&
      this.surfacePresentation.layer !== null &&
      this.surfacePresentation.background !== null
    ) {
      this.surfaceCompositePending = true;
    } else {
      this.host.renderNeeded = true;
    }
  }
  constructor(readonly host: SurfaceHost) {
    // Zero-map placeholder until the first setSurfaceSystem call.
    this.surfaceMaterial = createSurfaceMaterial();
    this.surfaceMaterial4 = createSurfaceMaterial4();
    this.activeSurfaceMaterial = this.surfaceMaterial;
    this.surfaceQuad = new FullScreenQuad(this.surfaceMaterial);
    // Placeholder-sized; renderSurface's preview path sizes it to the live
    // drawing buffer. No depth/stencil — the tracer is a full-screen quad —
    // and linear filtering so the upscale blit smooths rather than blocks.
    this.surfacePreviewTarget = new THREE.WebGLRenderTarget(2, 2, {
      count: 2,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.surfaceSettleTarget = new THREE.WebGLRenderTarget(2, 2, {
      count: 2,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.surfaceBlitMaterial = createSurfaceBlitMaterial(
      this.surfacePreviewTarget.texture,
      this.surfacePreviewTarget.textures[1],
    );
    this.surfaceBlitQuad = new FullScreenQuad(this.surfaceBlitMaterial);
  }
  readonly renderSurface = capture.renderSurface;
  readonly beginSurfaceFullFrame = capture.beginSurfaceFullFrame;
  readonly finishSurfaceFullFrame = capture.finishSurfaceFullFrame;
  readonly predictSurfaceFullCostMs = capture.predictSurfaceFullCostMs;
  readonly captureSurfaceFrame = capture.captureSurfaceFrame;
  readonly liftSettledSurface = capture.liftSettledSurface;
  readonly presentSurfaceComputeFrame = capture.presentSurfaceComputeFrame;
  readonly representSurfaceComputeFrame = capture.representSurfaceComputeFrame;
  readonly liftSurfaceComputeFrame = capture.liftSurfaceComputeFrame;
  get surfaceComputePreviewGovernor() {
    return capture.surfaceComputePreviewGovernor.call(this);
  }
  readonly resetSurfaceComputePreviews = capture.resetSurfaceComputePreviews;
  readonly sampleSurfaceComputeCost = capture.sampleSurfaceComputeCost;
  readonly captureSurfaceComputeFrame = capture.captureSurfaceComputeFrame;
  readonly deliverSurfaceCapture = capture.deliverSurfaceCapture;
  readonly enterSurfaceComputeSession = compute.enterSurfaceComputeSession;
  readonly enterSurfaceComputeForwardSession =
    compute.enterSurfaceComputeForwardSession;
  readonly enterSurfaceComputeEscapeSession =
    compute.enterSurfaceComputeEscapeSession;
  readonly enterSurfaceComputeBulbSession =
    compute.enterSurfaceComputeBulbSession;
  readonly enterSurfaceCompute4Session = compute.enterSurfaceCompute4Session;
  readonly enterSurfaceComputeEscape4Session =
    compute.enterSurfaceComputeEscape4Session;
  readonly placeSurfaceComputeSystem = compute.placeSurfaceComputeSystem;
  readonly placeSurfaceComputeSystem4 = compute.placeSurfaceComputeSystem4;
  readonly placeSurfaceComputeForward = compute.placeSurfaceComputeForward;
  readonly retargetSurfaceComputeSystem = compute.retargetSurfaceComputeSystem;
  readonly setSurfaceLegPlacement = compute.setSurfaceLegPlacement;
  get surfaceSessionMaterials() {
    return compute.surfaceSessionMaterials.call(this);
  }
  readonly enterSurfaceComputeSphereInversionSession =
    compute.enterSurfaceComputeSphereInversionSession;
  readonly enterSurfaceComputeMengerSession =
    compute.enterSurfaceComputeMengerSession;
  readonly enterSurfaceComputeSphairahedronSession =
    compute.enterSurfaceComputeSphairahedronSession;
  readonly setSurfaceComputeRayCap = compute.setSurfaceComputeRayCap;
  readonly exitSurfaceComputeSession = compute.exitSurfaceComputeSession;
  get surfaceComputeSessionActive() {
    return compute.surfaceComputeSessionActive.call(this);
  }
  readonly surfaceComputeFrameSpec = compute.surfaceComputeFrameSpec;
  readonly surfaceFocusPlane = compute.surfaceFocusPlane;
  get surfaceFocusInView() {
    return compute.surfaceFocusInView.call(this);
  }
  readonly surfaceFocusMovedTo = compute.surfaceFocusMovedTo;
  readonly surfacePlaceAt = compute.surfacePlaceAt;
  readonly surfaceComputeFrameSpecAt = compute.surfaceComputeFrameSpecAt;
  readonly installSurfaceDepth = core.installSurfaceDepth;
  readonly setSurfaceZoomMagnification = core.setSurfaceZoomMagnification;
  readonly surfaceFullHitFloor = core.surfaceFullHitFloor;
  readonly setSurfaceDisplayActive = core.setSurfaceDisplayActive;
  get surfaceCompositeNeeded() {
    return core.surfaceCompositeNeeded.call(this);
  }
  readonly presentSurfaceComposite = core.presentSurfaceComposite;
  readonly predictSurfaceCaptureMs = core.predictSurfaceCaptureMs;
  get surfaceCaptureBusy() {
    return core.surfaceCaptureBusy.call(this);
  }
  readonly surfaceTraceBackground = core.surfaceTraceBackground;
  readonly currentSurfaceBackground = core.currentSurfaceBackground;
  readonly centeredSurfaceBackground = core.centeredSurfaceBackground;
  readonly surfaceBackgroundTexture = core.surfaceBackgroundTexture;
  readonly setSurfaceBlitBackground = core.setSurfaceBlitBackground;
  readonly seedSurfaceTarget = core.seedSurfaceTarget;
  readonly blitSurface = core.blitSurface;
  readonly encodeOwedSurfaceBytes = core.encodeOwedSurfaceBytes;
  readonly releaseSurfaceSampleSequence = core.releaseSurfaceSampleSequence;
  readonly surfaceLightingWorkFactor = preview.surfaceLightingWorkFactor;
  readonly surfaceLightingStripCap = preview.surfaceLightingStripCap;
  readonly surfaceStripPriorMsPerPx = preview.surfaceStripPriorMsPerPx;
  readonly surfaceStripWorstMsPerPx = preview.surfaceStripWorstMsPerPx;
  readonly surfaceStripQueueWorstMsPerPx =
    preview.surfaceStripQueueWorstMsPerPx;
  readonly retireStripJob = preview.retireStripJob;
  readonly newStripJob = preview.newStripJob;
  readonly armSurfacePreview = preview.armSurfacePreview;
  readonly newSurfacePreviewJob = preview.newSurfacePreviewJob;
  readonly mixSurfacePreviewPass = preview.mixSurfacePreviewPass;
  readonly stepSurfacePreview = preview.stepSurfacePreview;
  readonly stepSurfacePreviewPass = preview.stepSurfacePreviewPass;
  readonly abandonSurfacePreview = preview.abandonSurfacePreview;
  get surfacePreviewActive() {
    return preview.surfacePreviewActive.call(this);
  }
  readonly surfaceRenderProgress = preview.surfaceRenderProgress;
  readonly surfaceStripDiagnostics = preview.surfaceStripDiagnostics;
  readonly setSurfaceFrameUniforms = pump.setSurfaceFrameUniforms;
  readonly renderSurfaceStrips = pump.renderSurfaceStrips;
  readonly pumpStrips = pump.pumpStrips;
  readonly collectStripFences = pump.collectStripFences;
  readonly collapseStripsSync = pump.collapseStripsSync;
  readonly drainStripsSync = pump.drainStripsSync;
  readonly drainStripsAsync = pump.drainStripsAsync;
  readonly windDownStrips = pump.windDownStrips;
  readonly joinStripQueue = pump.joinStripQueue;
  readonly renderStripRects = pump.renderStripRects;
  readonly readStripCorner = pump.readStripCorner;
  readonly resetScissor = pump.resetScissor;
  readonly poolStripBacklog = pump.poolStripBacklog;
  readonly adoptStripBacklog = pump.adoptStripBacklog;
  readonly flushStripBacklog = pump.flushStripBacklog;
  readonly compileSurfaceMaterial = settle.compileSurfaceMaterial;
  readonly probeSurfaceProgram = settle.probeSurfaceProgram;
  readonly beginSurfaceSamples = settle.beginSurfaceSamples;
  readonly armSurfaceSamplePass = settle.armSurfaceSamplePass;
  readonly foldSurfaceSample = settle.foldSurfaceSample;
  readonly readSurfaceColor = settle.readSurfaceColor;
  readonly measureSurfaceRayCensus = settle.measureSurfaceRayCensus;
  get surfaceRayCensus() {
    return settle.surfaceRayCensus.call(this);
  }
  readonly takeSurfaceSettleContextLost = settle.takeSurfaceSettleContextLost;
  get surfaceCoveredFraction() {
    return settle.surfaceCoveredFraction.call(this);
  }
  readonly encodeSurfaceSampleMean = settle.encodeSurfaceSampleMean;
  readonly presentSurfaceSampleImage = settle.presentSurfaceSampleImage;
  get surfaceFirstRoundOpen() {
    return settle.surfaceFirstRoundOpen.call(this);
  }
  get activeSurfaceOpacityStates() {
    return settle.activeSurfaceOpacityStates.call(this);
  }
  readonly installSurfaceOpacityState = settle.installSurfaceOpacityState;
  readonly beginSurfaceSettle = settle.beginSurfaceSettle;
  readonly stepSurfaceSettle = settle.stepSurfaceSettle;
  readonly advanceSurfaceSettleSample = settle.advanceSurfaceSettleSample;
  readonly abandonSurfaceSettle = settle.abandonSurfaceSettle;
  get surfaceSettleActive() {
    return settle.surfaceSettleActive.call(this);
  }
  readonly presentSettledSurface = settle.presentSettledSurface;
  readonly setSurfaceSystem = systems.setSurfaceSystem;
  readonly placeSurfaceSystem = systems.placeSurfaceSystem;
  readonly retargetSurfaceSystem = systems.retargetSurfaceSystem;
  readonly retargetSurfaceSystem4 = systems.retargetSurfaceSystem4;
  readonly retargetEscapeSystem = systems.retargetEscapeSystem;
  readonly retargetBulbSystem = systems.retargetBulbSystem;
  readonly retargetMengerSystem = systems.retargetMengerSystem;
  readonly surfaceRetargetMismatch = systems.surfaceRetargetMismatch;
  readonly surfaceRetargetRefusal = systems.surfaceRetargetRefusal;
  readonly retargetedSurfaceSystem = systems.retargetedSurfaceSystem;
  readonly setSurfaceMaterials = systems.setSurfaceMaterials;
  readonly setEscapeSystem = systems.setEscapeSystem;
  readonly setSphereInversionSystem = systems.setSphereInversionSystem;
  readonly setBulbSystem = systems.setBulbSystem;
  readonly placeForwardSystem = systems.placeForwardSystem;
  readonly setMengerSystem = systems.setMengerSystem;
  readonly setSphairahedronSystem = systems.setSphairahedronSystem;
  readonly setSurfaceBalloon = systems.setSurfaceBalloon;
  readonly setSurfaceBalloonRadius = systems.setSurfaceBalloonRadius;
  readonly setSurfaceShapeTrap = systems.setSurfaceShapeTrap;
  readonly setSurfaceLatticeScale = systems.setSurfaceLatticeScale;
  readonly surfaceBalloonSpec = systems.surfaceBalloonSpec;
  readonly applySurfaceBalloon = systems.applySurfaceBalloon;
  readonly applySurfaceGridEnable = systems.applySurfaceGridEnable;
  readonly setSurfaceGroundPlane = systems.setSurfaceGroundPlane;
  readonly surfaceGroundPlaneSpec = systems.surfaceGroundPlaneSpec;
  readonly surfaceWebglFloorSpec = systems.surfaceWebglFloorSpec;
  readonly applySurfaceGroundPlane = systems.applySurfaceGroundPlane;
  readonly setSurfaceGrid = systems.setSurfaceGrid;
  get surfaceGridTicket() {
    return systems.surfaceGridTicket.call(this);
  }
  readonly dropSurfaceGridTexture = systems.dropSurfaceGridTexture;
  get surfaceGridInfo() {
    return systems.surfaceGridInfo.call(this);
  }
  readonly setSurfaceSystem4 = systems.setSurfaceSystem4;
  readonly placeSurfaceSystem4 = systems.placeSurfaceSystem4;
  readonly setSurface4View = systems.setSurface4View;
  get surfaceSliceW() {
    return systems.surfaceSliceW.call(this);
  }
  readonly setSurfaceParams = systems.setSurfaceParams;
  get surfaceRealLight() {
    return systems.surfaceRealLight.call(this);
  }
  readonly setSurfaceRealLightShare = systems.setSurfaceRealLightShare;
  get surfaceRealLightShown() {
    return systems.surfaceRealLightShown.call(this);
  }
  readonly failSurfaceRealLight = systems.failSurfaceRealLight;
  readonly setSurfaceDepthOfField = systems.setSurfaceDepthOfField;
  readonly setSurfaceExposure = systems.setSurfaceExposure;
  get surfaceExposed() {
    return systems.surfaceExposed.call(this);
  }
  readonly surfaceLightOf = systems.surfaceLightOf;
  readonly uploadSurfaceLight = systems.uploadSurfaceLight;
  readonly releaseSurfaceLightTexture = systems.releaseSurfaceLightTexture;
  readonly setSurfaceSettleSamples = systems.setSurfaceSettleSamples;
  readonly surfaceColorSourceIndex = systems.surfaceColorSourceIndex;
  readonly setSurfaceColorLUT = systems.setSurfaceColorLUT;
}
