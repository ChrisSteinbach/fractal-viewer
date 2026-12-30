/**
 * What goes into one WebGPU compute Surface frame and what comes out of it:
 * the frame spec, the options of a render, the finished frame, and the two
 * records a supersampled job shares between its samples. Types only.
 */

import type {
  BackgroundShapeSpec,
  TraceBackgroundImage,
} from "../fractal/background-shape";
import type { SurfaceGpu4View } from "../fractal/surface-de-gpu-pack4";
import type { SurfaceGpuGroundPlane } from "../fractal/surface-de-gpu-pack";
import type { SurfaceLight } from "../fractal/surface-exposure";
import type {
  SurfaceLighting,
  SurfaceLightingRuntime,
} from "../fractal/surface-lighting";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import type { ShapeTrap } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import type { JointTransportTally } from "./surface-compute-transport";

/** Everything one frame needs beyond the session-frozen DE: raster size,
 * camera, tier budgets, live lighting/color params. Assembled by scene.ts
 * (`surfaceComputeFrameSpec`) so the eps discipline stays in one place:
 * `acceptPixelEps` derives from the NATIVE buffer height (a preview
 * coarsens sampling, never acceptance), `tracePixelEps` from the
 * trace raster's own height (dither + normal probe scale). */
export interface SurfaceComputeFrameSpec {
  width: number;
  height: number;
  /** Column-major inverse(projection * view) — THREE.Matrix4.elements of
   * the exact matrix the GLSL tracer gets as uInvProjView. */
  invProjView: Float32Array;
  camPos: Vec3;
  /** Normalized camera forward in world space. The shade kernel projects
   * covered hit positions onto it to derive camera-space depth. */
  camForward: Vec3;
  /** Camera-space depth of the active Surface framing/enclosing-ball centre. */
  focusDepth: number;
  acceptPixelEps: number;
  tracePixelEps: number;
  /** Tier depth clamp — previewMaxDepth(...) for previews, de.maxDepth
   * for full frames. */
  maxDepth: number;
  marchSteps: number;
  shadowSteps: number;
  aoTaps: number;
  /** Tier hit floor (fraction of boundingRadius) — surface-material-limits.ts's
   * SURFACE_FULL_HIT_FLOOR / SURFACE_PREVIEW_HIT_FLOOR. */
  hitFloor: number;
  lightDir: Vec3;
  ambient: number;
  /** Optional authored lighting. Presence is a session compile gate; values
   * are live and copied when renderFrame is requested. */
  lighting?: SurfaceLighting;
  /** Shared quality policy from surfaceLightingRuntime. The renderer owns
   * phase scheduling and advances sampleIndex for every progressive sample. */
  lightingRuntime?: SurfaceLightingRuntime;
  /** Immutable, top-origin authored image used directly by lit rays. The
   * full-image coordinates also apply when this frame is a capture band. */
  lightingBackground?: TraceBackgroundImage;
  /** Light the picture for real (`fractal/real-light.ts`) instead of with the
   * classic or authored-lamp shading. Less than 1 is a mixture of the two
   * lights, with this share of the real one. */
  realLight?: number;
  /** How misty the air is in real light, 0 to 1. */
  mist?: number;
  /** How far the camera's lens blurs things in real light, sharp at
   * `focusDepth` ({@link REAL_LIGHT_LENS_BLUR}). Absent is all sharp. */
  lensBlur?: number;
  /** How much of the ordinary blur the picture still gets on its way to the
   * screen where the scene has Depth of Field, 0 to 1: that of its share of
   * ordinary light. Absent is all of it. */
  blurOwed?: number;
  /** Environment-light strength — the ShadeParams tail (module doc in
   * `fractal/surface-de-gpu.ts`): how far the shade kernel's AMBIENT term
   * is tinted toward the backdrop sampled along the normal. Optional so
   * callers predating this feature (gpu-bench's spec literals) keep
   * compiling; absent/0 is the bit-exact untinted
   * identity, matching {@link packSurfaceGpuShade}'s own default. */
  envLight?: number;
  /** The scene backdrop's two gradient stops — the pair the GLSL tracers
   * carry as uBgTop/uBgBottom, fed to the shade kernel's miss/fog
   * gradient AND the device-side frame seed (both read ShadeParams),
   * re-read per spec assembly like the lighting. */
  bgTop: Vec3;
  bgBottom: Vec3;
  /** The traced raster's pixel offset within, and pixel size of, the FULL
   * image — `fractal/background-shape.ts`'s coordinate contract,
   * forwarded to the shade kernel's `bgOffset`/`bgExtent`, which the
   * device-side frame seed reads too. OPTIONAL here,
   * unlike {@link packSurfaceGpuShade}'s own required fields: the
   * renderer knows the frame's own raster, so an absent pair defaults to
   * offset `(0, 0)` and extent equal to `(width, height)` above — an
   * ordinary frame — which is what keeps gpu-bench's spec literals
   * compiling unchanged. A capture band passes both explicitly. */
  bgOffset?: [number, number];
  bgExtent?: [number, number];
  /** The shared background shape — `fractal/background-shape.ts`'s
   * `BackgroundShapeSpec`, forwarded to the shade kernel's
   * `bgShape`/`bgCenter`/`bgScale`, which the device-side frame seed
   * reads too. OPTIONAL, same
   * discipline as `bgOffset`/`bgExtent`: absent defaults to `{kind:
   * "linear"}`, keeping gpu-bench's spec literals compiling unchanged. A
   * radial shape's `scale` must already be `backgroundRadialScale` of the
   * FULL image `bgExtent` names — see `surface-scene-compute.ts`'s
   * `surfaceComputeFrameSpecAt`. */
  bgShape?: BackgroundShapeSpec;
  /** Index into SURFACE_COLOR_SOURCES — the shader's dispatch integer. */
  colorSource: number;
  colorSpeed: number;
  /** 256x4 RGBA bytes (scene.ts's Uint8-quantized ramp), or null for the
   * transform color source (a white LUT is bound, never sampled). */
  lut: Uint8Array | null;
  /** Monotonic version so the renderer re-uploads the LUT texture only
   * when the ramp actually changed. */
  lutVersion: number;
  /** Independent balloon 256x4 RGBA palette bytes. `null`/absent is explicit
   * inherit; non-balloon targets ignore it and allocate no second texture. */
  balloonLut?: Uint8Array | null;
  /** Monotonic balloon-LUT revision, independent of the primary surface LUT. */
  balloonLutVersion?: number;
  dither: boolean;
  /** The 4D session's LIVE view: the same (rotor, w0, sliceHalfW) triple
   * `setSurfaceView4` receives, re-read from scene state at every spec
   * assembly — the spec is rebuilt per renderFrame, which is exactly what
   * keeps the rotor/slice as live as the camera. REQUIRED for an `ifs4`
   * target (runFrame throws without it — a 4D frame with no pose is a
   * contract bug, not a default); ignored for
   * the 3D kinds. */
  view4?: SurfaceGpu4View;
  /** The balloon session's LIVE inverted-union parameters:
   * `buildBalloon`'s convention — center + MARGINED rho (the bound's
   * divisor), R in world units — plus the march far cap
   * (`BALLOON_FAR_CAP_RHO · raw ball radius`). Re-read from scene state
   * at every spec assembly so the R slider is live per-frame, exactly
   * view4's rotor/slice discipline across the WebGPU seam. REQUIRED when
   * the session's target was created with `balloon: true` (runFrame
   * throws without it — the balloon kernel's params struct is 320 bytes
   * and has no meaningful default); ignored otherwise. */
  balloon?: { center: Vec3; rho: number; R: number; far: number };
  /** Depth-fog density multiplier — the WGSL params struct's former pad1
   * slot (module doc in `fractal/surface-de-gpu.ts`), re-read from scene
   * state at every spec assembly like the rest of this interface.
   * Defaults to 1 (the fixed fog it replaced) when omitted,
   * matching {@link SurfaceGpuRunParams.fogDensity}'s own default. */
  fogDensity?: number;
  /** Fog tint color — the ShadeParams tail (module doc in
   * `fractal/surface-de-gpu.ts`): the shade kernel's fog blends toward
   * mix(bg, fogTint, fogTintStrength); re-read from scene state at every
   * spec assembly like fogDensity. Defaults to [1, 1, 1] when omitted,
   * matching {@link packSurfaceGpuShade}'s own default. */
  fogTint?: Vec3;
  /** Fog tint strength, 0..1 — 0 (the default when omitted, matching
   * {@link packSurfaceGpuShade}) is the identity: fog toward the pixel's
   * own backdrop color alone; misses keep the pure untinted
   * backdrop either way. */
  fogTintStrength?: number;
  /** The balloon echo's tint color — the ShadeParams tail (module doc in
   * `fractal/surface-de-gpu.ts`): a SHELL hit's base albedo mixes toward
   * it before lighting, so the inverted copy reads as an echo rather than
   * as more of the same object. Re-read from scene state at every spec
   * assembly like fogTint. Defaults to [0, 0, 0] when omitted, matching
   * {@link packSurfaceGpuShade}'s own default — the document's
   * `DEFAULT_BALLOON_TINT`, black, which is what makes the strength
   * slider alone a dimmer. Unread by a session
   * whose target was created without `balloon: true`. */
  balloonTint?: Vec3;
  /** The balloon echo's tint strength, 0..1 — 0 (the default when
   * omitted, matching {@link packSurfaceGpuShade}) is the identity,
   * `mix(x, y, 0)` = x, so an unset pair renders the pre-tint frame byte
   * for byte. The kernel gates it per-ray on the union argmin, so a
   * FRACTAL-term hit is untouched at any strength. */
  balloonTintStrength?: number;
  /** The session's unified per-slot materials — CREATE-TIME state (the
   * `create()` opts' `materials`, packed into the shadeMaps buffer once),
   * disclosed on the spec so the offline force-frame memo key
   * (`surface-force-frame-key.ts`) changes when a timeline leg's document
   * authors different finish or pattern fields under a parked camera. The
   * renderer itself deliberately never reads it — a material edit reaches a live session
   * through the same session re-enter a color edit takes — so this is
   * `lutVersion`'s role without the counter: the values themselves are
   * the version. Absent exactly when the session compiled the classic
   * (material-less) kernels, matching the packer's absent default. */
  materials?: SurfaceMaterialSlots;
  /** Ground plane block — REQUIRED whenever the session's target carried
   * `groundPlane: true` (the kernels' 336-byte params struct has no
   * meaningful default; view4/balloon's required-throw discipline),
   * ignored otherwise. Re-derived from scene state at every
   * spec assembly like the balloon block. */
  groundPlane?: SurfaceGpuGroundPlane;
  /** The shape-trap DOCUMENT block — REQUIRED whenever the session's
   * target carried `shapeTrap` (the trap-grown params struct has no
   * meaningful default; the balloon's required-throw discipline), ignored
   * otherwise. The whole block rather than pre-resolved numbers: the LIVE
   * half (pose/mode/threshold/fade) is resolved at pack through
   * `resolveShapeTrap` — the one domain — and the SHAPE half, though
   * create-time on the renderer, rides along so the offline force-frame
   * memo key sees a shape swap under a parked camera
   * (surface-force-frame-key.ts's hazard doc). Re-read from scene state at
   * every spec assembly, so a trap pose slider is live per frame. */
  shapeTrap?: ShapeTrap;
}

export interface SurfaceComputeFrameOptions {
  /** Wall-clock cap for the whole frame; rays still active when it runs
   * out keep their device-seeded backdrop and the frame reports
   * `truncated`. */
  budgetMs?: number;
  /** Asked between sphere-inversion pool chunks once every ray has had its
   * slot: true ends the frame there, truncated, its still-running traces
   * keeping their seeds (`transport.tailCut` "yielded"). The pool's tail is
   * its longest serial traces, a length no raster changes, so a caller
   * with newer work waiting (the preview loop's pending invalidation)
   * gains nothing by waiting it out. */
  endTail?: () => boolean;
  /** This frame is an off-canvas CAPTURE (a Save-PNG tile), not the live
   * pane: it neither seeds from the last live frame nor becomes the seed
   * for the next one. Both directions would be wrong — an export traces a
   * different raster (and, tiled, a BAND of a different image), and it
   * needs no seed at all, having no wall budget to leave rays
   * unresolved by. */
  capture?: boolean;
  /** The caller draws a lit session's frames from their light alone (a
   * camera exposure), so every `pixels` comes back EMPTY. Encoding them is
   * main-thread time, about 0.4 s for a 1920x1057 picture (V8, dev box), paid
   * at every progressive present. Ignored by an unlit session. */
  lightOnly?: boolean;
  /** Progressive present: called with the immutable legacy RGBA reference
   * plus its packed RGBA layer sidecar at most
   * every `progressIntervalMs` while rays are still marching. `done` /
   * `total` are ray-work tallies from `surfaceComputeProgressDone`: a
   * ray's march half accrues CONTINUOUSLY with its consumed steps and
   * lands in full on going terminal; the shade half lands once its pixel
   * is shaded. The render-backend disclosure hook: the app drives the
   * surface progress row from them, so a compute settle reports honest
   * coverage the way the WebGL strip path's `surfaceRenderProgress()`
   * does. `done` may be fractional. `light` is the partial picture's
   * {@link SurfaceComputeFrame.light}. */
  onProgress?: (
    pixels: Uint8Array,
    layers: Uint8Array,
    done: number,
    total: number,
    light?: SurfaceLight,
  ) => void;
  progressIntervalMs?: number;
  /** Progress alone, in {@link onProgress}'s tallies, while a frame with
   * faded maps traces its first round: until every opacity state has landed
   * once there is no honest picture to present, only one with the piece
   * fully there or fully gone. */
  onHeldProgress?: (done: number, total: number) => void;
  /**
   * Samples per pixel. `1` — the default and every preview's value — is
   * the pre-supersampling path, call for call.
   *
   * WHY IT IS N FRAMES AND NOT N RAYS. Supersampling measured the
   * escape-time speckle as sub-pixel structure the marcher cannot reach:
   * partial coverage at 16 spp is 8-13% of the object's pixels against a
   * unit sphere's 1.31%, and its exponent against output resolution is
   * -0.21..-0.36 where the sphere measures the perimeter law at -0.98, so
   * no viewport resolves it. The fix is samples, not pixels. Widening a
   * frame to N rays per pixel would multiply the eight per-ray buffers and
   * meet the device ray ceiling N times sooner; tracing N FRAMES at N
   * sub-pixel offsets and averaging costs the same GPU work, keeps every
   * buffer and every watchdog bound exactly as measured, and makes the
   * result PROGRESSIVE — sample 0 is the pre-supersampling image,
   * arriving when it always did, and each later one only improves it. A
   * superseded job keeps the samples it finished.
   *
   * A system with faded maps rounds this up to whole rounds of its opacity
   * states (`surface-opacity.ts`), even at 1.
   */
  samples?: number;
  /** A picture in real light that is one of many: of a view that moves, made
   * in the time of a frame, or of a clip. Absent, it is a finished one. The
   * ordinary light has no use for it. */
  motion?: "live" | "clip";
  /** Diagnostic-only raw optical record readback after a completed sample.
   * Allocates temporary staging only when requested; canceled jobs return
   * null. A multisample result carries its last completed sample's records. */
  transportReadback?: boolean;
  /** Read-only observation of each completed, untruncated sample before
   * averaging. The aggregate frame retains only the last sample's census,
   * so qualification must observe every sample's transport and batch cost.
   * Not called for cancelled or partial samples; the caller must not mutate
   * the frame's buffers, which retain the ordinary renderFrame lifetime. */
  onSample?: (frame: Readonly<SurfaceComputeFrame>, index: number) => void;
}

export interface SurfaceComputeFrame {
  /** RGBA8, row 0 = bottom (the kernel's py=0 row is ndcY=-1), matching
   * an unflipped DataTexture under the shared blit quad. */
  pixels: Uint8Array;
  /** Lit sessions only: the averaged light `pixels` clips and encodes, in the
   * same row order. Linear and unclipped, four numbers a pixel; the fourth is
   * diagnostics, never color. What a camera exposure develops
   * (`surface-exposure.ts`), and what the sample mean is summed from. Half
   * floats only for a picture in real light that is one of many. */
  light?: SurfaceLight;
  /** RGBA8 presentation sidecar, row order matching {@link pixels}: R
   * coverage, G fog, B beta, A signed CoC (focus 128, near-to-far monotonic;
   * uncovered/active/miss/exhausted 255). `pixels` stays the byte-identical
   * traced reference; presentation may combine the pair without retracing. */
  layers: Uint8Array;
  width: number;
  height: number;
  wallMs: number;
  /** Measured compute-submission time (excludes readbacks) — the honest
   * cost sample for the preview governor. */
  gpuMs: number;
  /** March / shade portions of {@link gpuMs} — the probe-width verdict
   * split: shading dominance is the measured lever the shade probe width
   * targets, so the two costs stay separately visible. */
  marchMs: number;
  shadeMs: number;
  /** A picture in real light: what making the copy, looking and lighting
   * took, and its longest single job. {@link marchMs} counts the copy too.
   * `fixedMs` is what a moving view's picture would have taken at any size,
   * and `floorY` where the floor lies, if there is one. */
  realLight?: {
    copyMs: number;
    viewMs: number;
    lightMs: number;
    worstMs: number;
    worstJob: string;
    fixedMs: number;
    floorY: number | null;
  };
  passes: number;
  truncated: boolean;
  /** How many whole frames the image blends for its faded maps; absent for
   * one. `wallMs` and `gpuMs` cover them all, `passes` and `counts` only the
   * first. */
  opacityStates?: number;
  /** Final ray-status tallies — how the frame's rays ended (`active` is
   * nonzero only on truncated frames). Field-debuggability: an
   * exhausted-dominated frame means the march budget ran dry, a
   * miss-dominated one that rays left the visible sphere; `plane` counts
   * misses the march classified onto the ground plane (always 0 without a
   * plane target). Kept as rays LEAVE the active list — `active` is the
   * remainder — where it used to be a
   * final scan of a ray-state buffer the frame loop no longer reads. */
  counts: {
    hit: number;
    miss: number;
    exhausted: number;
    active: number;
    plane: number;
  };
  /** Bottom-row-first raster indices for every terminal exhausted ray. */
  exhaustedIndices: readonly number[];
  /** Conservative visibility refusals over completed lighting samples.
   * Recorded by the lit shader without another per-ray storage buffer. */
  lightingVisibility?: { exhausted: number; invalid: number };
  /** Eight raw u32 words per ray (f32 radiance/residual plus status metadata),
   * present only when transportReadback was requested on a completed sample. */
  transportState?: Uint32Array;
  /** The optical transport's terminal tallies, present only when the
   * session's optics gate is live. `resolved` counts accepted samples;
   * `unresolved` counts the replay schedule's refusals and guards (and a
   * budget truncation's never-resolved remainder is disclosed by
   * `truncated`, not relabeled here); `invalid` counts non-finite
   * outcomes. Unresolved and invalid pixels render BLACK — never
   * background — and these counts are the disclosure. `passes` counts
   * replay passes that dispatched work (≤ `DIELECTRIC_REPLAY_PASSES`);
   * `batchMs` is each submission's completion round-trip in dispatch order,
   * including finite continuation chunks and their completing counter map.
   * Each completion checks cancellation; the maximum is its checkpoint bound. */
  transport?: {
    resolved: number;
    unresolved: number;
    invalid: number;
    /** Hits whose slot resolves no optics — shadeRays owns them (the glass
     * solid's opaque-first pixels under per-map media). */
    skipped?: number;
    passes: number;
    batchMs: number[];
    /** Number of finite chunks that paused live work at the same theta. */
    continuationChunks?: number;
    /** The sphere-inversion pool was cut after every ray had taken a slot,
     * by the budget or by {@link SurfaceComputeFrameOptions.endTail}
     * ("yielded"): the frame stopped in its SERIAL TAIL (the longest
     * traces, the path guard's among them), a length set per ray and not
     * by the raster, so the truncation says nothing about the preview rung
     * ("Cold frames" in docs/sphere-inversion-family.md). */
    tailCut?: "budget" | "yielded";
  };
}

/** One sample of a job, on its way into the mean. */
export interface SurfaceComputeSample extends SurfaceComputeFrame {
  /** A joint frame's earlier sample: its glass rays went to the joint pool
   * and its pixels, layers and transport tally are filled in afterwards. */
  deferred?: boolean;
}

/** A joint frame's shared transport state (finite-transport-work.ts's
 * joint pool), owned by {@link SurfaceComputeRenderer.renderFrame}: every
 * sample but the last queues its glass rays here, and the last runs ONE
 * pool over all of them. */
export interface JointTransportJob {
  /** Samples in the job — every sample of the frame. */
  slots: number;
  /** Each sample's sub-pixel offset, index = sample. */
  jitters: [number, number][];
  /** Pool words queued by the samples before the last (global rays). */
  words: number[];
  /** Per-sample tallies the last sample's pool fills for the others. */
  tallies: JointTransportTally[];
  /** The joint pool's progress sink: it presents sample 0's arena, with
   * `done` and `total` counted over every sample's rays. */
  onProgress?: SurfaceComputeFrameOptions["onProgress"];
}
