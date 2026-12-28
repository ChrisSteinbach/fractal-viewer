/**
 * WebGPU compute renderer for fold, escape, bulb and 4D surface sessions
 * (`{kind:"ifs"|"escape"|"bulb"|"escape4"|"ifs4"}`) — the app integration
 * of the WGSL kernel spike's measured verdict: the march
 * kernel traces mandelboxKifs at ~49µs/ray on the same hardware where the
 * WebGL fragment tracer is unbounded (>1300µs/ray), and compiles in
 * ~0.1-0.3s where the fold GLSL links in ~25s on Mesa (the entry cliff
 * behind the kernel-confirmed i915 preemption hang).
 *
 * A frame is TWO pipelines (an ifs4 session holds two PAIRS: a slab-free
 * variant serves every sliceHalfW=0 frame at a measured 2.2-2.4x kernel
 * discount, the full slab pair any h > 0 frame), both bounded by
 * construction (no submission ever outruns the i915 watchdog): MARCH
 * passes advance every active ray by `stepsThisPass` DE steps (the
 * bench's proven register-light kernel, ray derivation swapped to the
 * GLSL tracer's unproject), with the active list compacted host-side
 * between them FROM 4 B PER ACTIVE RAY (the march status side-channel:
 * the march writes each dispatched ray's status to its own slot in the
 * list being rebuilt, so the sweep no longer reads the whole 16 B/ray
 * states buffer back to look at one field of it — the frame's states
 * never leave the device now, and the terminal tally is kept as rays
 * leave the list); rays that turn terminal join the SHADE QUEUES drained
 * in host-sized batches through the shade kernel (the GLSL tracer's full
 * shading, mirrored term for term). The split is a measured verdict, not
 * taste: shading a freshly-hit ray costs ~40 zero-cutoff on-surface DE
 * evals, and the v1 megakernel — which shaded rays inside whichever march
 * pass terminated them — measured 1.1-5.3s per pass on Iris and LOST THE
 * DEVICE at full depth/budgets (the i915 watchdog through the shading
 * door).
 *
 * Shade batches are sized in HIT units, not ray units (the probe-width
 * verdict's second lesson): only HIT rays pay the on-surface probe evals
 * — miss/exhausted rays write one background pixel — and the queue
 * arrives in scanline order, so cost is spatially CLUSTERED. The original
 * ray-unit doubling grew batch capacity across a run of ~free misses and
 * then submitted thousands of rays straight into a hit band (~108 ms/hit
 * measured full-width near-surface on Iris) — several seconds past the
 * ~7.5 s i915 preemption watchdog, five kernel-confirmed GPU HANGs (ecode
 * 12:1:85dcfffb) in one bench session, and reactive quartering can only
 * react AFTER the killing batch. Now misses drain WHOLE — one dispatch
 * per sweep, no cost cap, since one background write per ray is not a
 * cost to model — and hit batches are sized predictively from a two-term
 * cost model, `intercept + n·marginal` ({@link ShadeHitCost},
 * {@link shadeHitBatchSize}), under a slow-growing capacity cap
 * ({@link nextShadeBatchSize}) that bounds the first encounter with an
 * unmeasured-cost region. THE TWO TERMS ARE THE POINT: a shade dispatch's
 * wall time is flat in its width to at least eight workgroups on Iris, so
 * charging a whole submission's time to its ray count read LATENCY as
 * per-hit work and the sizer walked itself down to the floor — the
 * settle-park trapdoor at every width below the occupancy knee rather
 * than only at n=1.
 *
 * Division of labor: this module owns the live DEVICE and the one
 * cancellation boundary, and runs a frame — the sweep, the transport lane and
 * publication, in that order — and returns finished RGBA8 frames. What a
 * session is built from is `surface-compute-setup.ts`; how a frame reaches the
 * queue and comes back is `surface-compute-submissions.ts`, `-commands.ts`,
 * `-clock.ts` and `-readback.ts`; what it becomes is `-results.ts` and
 * `-sample-job.ts`. scene.ts owns presentation (DataTexture upload + the
 * shared surface blit to the one WebGL canvas, so capture and the recorder
 * keep working unchanged) and assembles frame specs (camera, tier budgets,
 * live SurfaceParams). `surface-session.ts` owns the routing and the fallback
 * to the WebGL tracer, `surface-compute-frames.ts` the cadence of previews and
 * settles.
 *
 * No Three.js here, deliberately: inputs are plain arrays and numbers, so
 * the module's contract is the kernel's byte-layout contract.
 *
 * Failure taxonomy follows flame-gpu-backend.ts: a context with no usable
 * WebGPU throws {@link SurfaceComputeUnavailableError} (the session routes
 * to the WebGL tracer — THE fallback); anything else (WGSL compile, device
 * creation) is a plain rejection the session treats the same way. The
 * renderer never attempts its own fallback. `device.lost` latches
 * {@link SurfaceComputeRenderer.lost} and fires `onLost` once — the session
 * re-enters via the WebGL path.
 */

import { newTransportTally } from "./surface-compute-transport";
import {
  initialShadeHitCost,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  type ShadeSizerState,
  surfaceComputeMaxDispatchRays,
} from "./surface-compute-batches";
import { SurfaceDispatchSchedule } from "./surface-compute-schedule";
import { SurfaceRaySweep } from "./surface-compute-sweep";
import {
  packSurfaceGpuSeed,
  packSurfaceGpuShade,
} from "../fractal/surface-de-gpu";
import { DIELECTRIC_REPLAY_PASSES } from "../fractal/surface-dielectric";
import { surfaceOpacityPasses } from "../fractal/surface-opacity";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import { cloneSurfaceLighting } from "../fractal/surface-lighting";
import type { Vec3 } from "../fractal/types";
import { depthInOrdinaryLight, placeAtDepth } from "./surface-focus";
import {
  surfaceComputePins,
  surfaceComputeTraceSink,
} from "./surface-compute-pins";
import {
  planSurfaceComputeSwap,
  type SurfaceComputeSessionSettings,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import {
  surfaceComputeMaxFrameRays,
  surfaceComputeSeedDispatches,
  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
} from "./surface-compute-raster";
import { type SurfaceComputeAnyTarget } from "./surface-compute-target";
import type {
  JointTransportJob,
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
  SurfaceComputeSample,
} from "./surface-compute-types";
import {
  surfaceComputeFrameBindGroups,
  type SurfaceComputeBindSources,
} from "./surface-compute-bindings";
import { SurfaceComputeFrameResources } from "./surface-compute-frame-buffers";
import { SurfaceComputeRealLight } from "./surface-compute-real-light";
import { subPixelSample } from "./surface-compute-samples";
import {
  buildSurfaceComputeSession,
  type SurfaceComputeRendererInit,
} from "./surface-compute-setup";
import { SurfaceComputeSystem } from "./surface-compute-system";
import { SurfaceComputeTables } from "./surface-compute-tables";
import {
  surfaceComputeParamsPacker,
  surfaceComputeRunParams,
  surfaceComputeShadeParams,
  type SurfaceComputeShadeSession,
} from "./surface-compute-uniforms";
import { surfaceComputeSeedCommands } from "./surface-compute-commands";
import {
  surfaceComputeFrameChoices,
  surfaceComputeFrameLighting,
  surfaceComputeSlabPipeline,
} from "./surface-compute-frame-choices";
import {
  queueSurfaceComputeJointRays,
  runSurfaceComputeTransport,
  surfaceComputeTransportGates,
  SurfaceComputeTransportHistory,
  traceSurfaceComputeTransport,
  type SurfaceComputeTransportGates,
} from "./surface-compute-frame-transport";
import { SurfaceComputeClock } from "./surface-compute-clock";
import { SurfaceComputeReadback } from "./surface-compute-readback";
import {
  decodeSurfaceComputeReadback,
  surfaceComputeActiveRays,
  surfaceComputeDeferredSample,
  surfaceComputeFinishedSample,
  surfaceComputeJointSample,
  surfaceComputePresenter,
} from "./surface-compute-results";
import {
  surfaceComputeJointJob,
  SurfaceComputeSampleJob,
  SurfaceComputeSampleStore,
} from "./surface-compute-sample-job";
import { mixSurfaceComputeLights } from "./surface-compute-samples";
import {
  SurfaceComputeStaging,
  SurfaceComputeSubmissions,
} from "./surface-compute-submissions";
import {
  acquireSurfaceComputeDevice,
  surfaceComputeSupported,
} from "./surface-compute-setup";
export {
  transportBatchSize,
  nextTransportQuantum,
  transportQuantumCap,
  SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
  SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD,
  SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP,
  SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS,
} from "./surface-compute-transport";
export * from "./surface-compute-batches";
export * from "./surface-compute-plan";
export * from "./surface-compute-raster";
export {
  realLightCopyDepth,
  realLightPasses,
  surfaceComputeLensRows,
} from "./surface-compute-real-light";
export {
  encodeSurfaceComputeHdr,
  encodeSurfaceComputeLayerMean,
  foldSurfaceComputeLayerSample,
  resampleSurfacePixels,
  subPixelSample,
  surfaceComputeLightingVisibility,
} from "./surface-compute-samples";
export * from "./surface-compute-target";
export * from "./surface-compute-timing";
export * from "./surface-compute-types";
export {
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
} from "./surface-compute-pins";
export {
  SurfaceComputeUnavailableError,
  type SurfaceComputeRendererInit,
} from "./surface-compute-setup";
export { meshSdfTexture } from "./surface-compute-tables";
export class SurfaceComputeRenderer {
  /** Cheap sync routing predicate — a context without `navigator.gpu`
   * never even attempts {@link create}. */
  static supported(): boolean {
    return surfaceComputeSupported();
  }

  /** One UNCACHED adapter probe: whether a fresh `requestAdapter()` yields
   * an adapter in this context RIGHT NOW. {@link supported} alone admits
   * contexts that EXPOSE `navigator.gpu` with no working adapter behind
   * it — modern Firefox ships the object ahead of per-platform support —
   * and fold-4D routing has no fallback arm to absorb that late surprise.
   * The probed adapter is discarded — {@link create} requests its own;
   * same powerPreference so the answers cannot diverge.
   *
   * The verdict is a RETRYABLE class, not a one-way one: an adapter's
   * absence is usually Chrome's GPU process still initializing, not a
   * missing GPU. The retry and re-probe policy that exploits that —
   * `surface-compute-reprobe.ts`'s boot ladder (retry a fresh probe on a
   * short backoff before latching "unavailable") and session-door
   * re-probe (a stale "unavailable" verdict is re-asked at the next
   * Surface entry, so a page that lost the race recovers on its first
   * click) — drives THIS method; every attempt is uncached by design, so
   * a losing race's answer never outlives its moment. The one-way class
   * is a failed create() or a lost device, which is a different block
   * value ("failed") and never re-probed. */
  static probeAdapterFresh(): Promise<boolean> {
    if (!SurfaceComputeRenderer.supported()) return Promise.resolve(false);
    return navigator.gpu
      .requestAdapter({ powerPreference: "high-performance" })
      .then((adapter) => adapter !== null)
      .catch(() => false);
  }

  /**
   * Acquire a device and build the session pipeline for `target` (frozen
   * — a system edit re-enters the session; the one in-place retarget is a
   * continuous-motion block's {@link setSystem}, admitted only within the
   * session's shape; an ifs4 target's rotor/slice view is per-frame SPEC
   * state, the one deliberately live input). `colors[j]`/`trapIndices[j]` shade
   * `de.maps[j]` for the IFS kinds (3D and 4D alike) — the same per-slot
   * inputs the GLSL packers take — and slot 0 alone for the escape kind
   * (one map, the GLSL `setEscapeSystem` shape). `opts.shadeDeWidth` overrides the shipped shade probe width
   * ({@link surfaceComputeShadeDeWidth}) — the gpu-bench A/B knob,
   * never set by the app; inert for escape (its loop has no width).
   * Rejects with {@link SurfaceComputeUnavailableError} when WebGPU is
   * absent, or a plain error (compile/validation) the caller treats
   * identically: fall back to the WebGL tracer.
   */
  static async create(
    target: SurfaceComputeAnyTarget,
    colors: Vec3[],
    trapIndices: number[],
    opts: {
      shadeDeWidth?: number;
      /** Unified per-slot materials (`surface-slots.ts`'s
       * `surfaceSlotMaterials`), or null/absent for classic+none —
       * THE COMPILE GATES: non-null packs the stride-3 shadeMaps buffer,
       * while its independent finish/pattern flags drive codegen;
       * absent compiles literally today's program text (the caller
       * decides through the shared slot resolver, since parametric finish
       * is value- not byte-identical at the classic lanes). Must
       * cover every color slot when present — the packer throws on a
       * mismatch. Forward targets pass ONE slot, chosen by the shared
       * first-positive-weight rule (their kernels' `firstChoice` is 0).
       * CREATE-TIME state, like the
       * colors beside it: a material edit reaches a live session through
       * the same session re-enter a color edit takes. `optics: true`
       * (the wire's third gate) compiles the optical transport beside
       * the shade entry, allocates the frozen `opticsMaps` lane buffer
       * and the per-frame transport records, and routes HIT rays through
       * the replay-pass lane — the capability matrix in
       * `docs/surface-dielectric-transport.md` records per core/wrapper
       * what that admits. Refuses to combine with `lighting` (both own
       * the hit path's output — the codegen throws). */
      materials?: SurfaceMaterialSlots | null;
      lighting?: boolean;
      /** Exact dielectric transport for sphere-inversion cores. */
      opticsBackend?: "sphereInversion";
      /** Omitted selects production continuation. Zero uses one submission. */
      sphereInversionTransportChunkPaths?: number;
      /** Diagnostic guard-equivalence control; production leaves it absent. */
      transportMaxPaths?: number;
      /** The pending chain's replay log OFF (`surface-de-gpu.ts`'s
       * `transportLog`): pass k+1 re-marches pass k's queries and a
       * pending ray's next real pass queues FIFO. The log's A/B arm —
       * the byte-identity legs run both ways; no pixel moves. Absent
       * (on) is the production path. */
      transportLogOff?: boolean;
    } = {},
  ): Promise<SurfaceComputeRenderer> {
    const { device, adapterStatus } = await acquireSurfaceComputeDevice(
      !!opts.materials?.optics,
    );
    try {
      const session = await buildSurfaceComputeSession(device, {
        target,
        colors,
        trapIndices,
        shadeDeWidth: opts.shadeDeWidth,
        adapterStatus,
        materials: opts.materials ?? null,
        lighting: opts.lighting ?? false,
        opticsBackend: opts.opticsBackend,
        transportMaxPaths: opts.transportMaxPaths,
        sphereInversionTransportChunkPaths:
          opts.sphereInversionTransportChunkPaths ??
          surfaceComputePins().siTransportChunk ??
          undefined,
        sphereInversionExactNormal: surfaceComputePins().siExactNormal,
        transportLogOff:
          opts.transportLogOff === true ||
          surfaceComputePins().siTransportLogOff,
      });
      return new SurfaceComputeRenderer(session);
    } catch (e) {
      // Partial resources die with the device — never leak a live
      // GPUDevice from a failed create (flame-gpu-backend's discipline).
      device.destroy();
      throw e;
    }
  }

  /** Latched true by `device.lost` (or {@link destroy}); every later
   * {@link renderFrame} resolves null. */
  get lost(): boolean {
    return this.isLost;
  }

  /**
   * The largest raster this device can trace as ONE frame, in rays —
   * {@link surfaceComputeMaxFrameRays} of its real limits. Callers that
   * own the raster read it: captures TILE against it
   * ({@link surfaceComputeTileRows}), the live pane FITS to it
   * ({@link fitSurfaceComputeRaster}). A frame past it throws
   * {@link SurfaceComputeFrameSizeError} rather than reaching the
   * kernels.
   */
  get maxFrameRays(): number {
    return surfaceComputeMaxFrameRays(this.device.limits);
  }

  /** Fired once when the device is lost OUTSIDE {@link destroy} — the
   * session's cue to re-enter via the WebGL path. */
  get onLost(): (() => void) | null {
    return this.onLostCb;
  }

  /**
   * An ACCESSOR rather than a plain field because the loss can PRECEDE the
   * assignment: `create()` spends seconds in pipeline compiles (Mesa's own
   * worst case, and exactly when a flaky driver dies), so `device.lost` can
   * already be resolved when the constructor registers its handler — which
   * then runs with no callback to call, and main.ts, whose only reader of
   * this state is `onLost` itself, would never hear about it (a silently
   * dead renderer whose every {@link renderFrame} resolves null: a
   * permanently blank pane, no toast, no WebGL fallback). So a pending loss
   * is DELIVERED here instead. Exactly once across both paths, so
   * re-assigning a callback afterwards is not a second toast-and-re-enter.
   */
  set onLost(cb: (() => void) | null) {
    this.onLostCb = cb;
    if (cb === null || !this.isLost || this.destroyed || this.lossDelivered)
      return;
    this.lossDelivered = true;
    // Never from inside the assignment itself: the handler RE-ENTERS the
    // surface session, and its assigning caller is mid-setup (it marks
    // the session's first frame several statements below this line — on the
    // re-entered WebGL session, which has not drawn anything yet). A
    // microtask is also how the ordinary path arrives, so a delivered loss
    // and a live one look the same from outside.
    queueMicrotask(() => {
      if (this.destroyed) return;
      this.onLostCb?.();
    });
  }

  private onLostCb: (() => void) | null = null;
  /** True once a device loss has been handed to a callback — by the
   * constructor's `device.lost` handler or by the setter above, whichever
   * saw one first. Not "the device was lost" ({@link isLost} is that): a
   * loss observed with no callback registered is still UNDELIVERED, and the
   * next assignment owes it. */
  private lossDelivered = false;

  private isLost = false;
  /** True once {@link destroy} has been called. This is the cancellation
   * signal every in-flight await checks — it means "teardown requested",
   * NOT "device gone": with a frame still parked on live submitted GPU
   * work, the real `device.destroy()` is deferred until
   * {@link framesInFlight} drains to zero. See {@link deviceDestroyed}
   * for
   * the device's actual state. */
  private destroyed = false;
  /** True once `device.destroy()` has actually run. Both {@link destroy}
   * (nothing was in flight) and {@link releaseFrame} (the last in-flight
   * frame just unwound) can reach the real teardown, and since `destroyed`
   * alone no longer tells the two apart, this is the guard that keeps
   * either path from calling `device.destroy()` a second time. */
  private deviceDestroyed = false;
  private frameToken = 0;
  private readonly transportHistory = new SurfaceComputeTransportHistory();
  private readonly clock: SurfaceComputeClock;
  private readonly readback: SurfaceComputeReadback;
  /** Frames between their {@link renderFrame} call and their final
   * unwind. A frame parks on LIVE submitted GPU work (`mapAsync` over a
   * submitted `copyBufferToBuffer`, `onSubmittedWorkDone` over a
   * submitted dispatch), and destroying the device out from under one of
   * those takes the whole browser process down on Firefox — so
   * {@link destroy} hands the real teardown to whichever frame unwinds
   * last instead of running
   * it out from under a live await. */
  private framesInFlight = 0;
  /** Serializes frames: they share buffers and staging maps, so two pass
   * loops must never interleave. */
  private chain: Promise<unknown> = Promise.resolve();
  /** The per-frame buffers and their bind groups. */
  private readonly frames: SurfaceComputeFrameResources;
  /** {@link runFrame}'s identity active list, contents pass-invariant, so
   * it is cached at exact size and refilled only when the raster changes.
   * Nothing writes into it once built: the pass loop reads `active` and
   * rebinds its local at each sweep's rebuild. (The ray STATES are seeded on
   * the device instead — {@link SurfaceComputeRendererInit.seedPipeline}.) */
  private activeSeed: Uint32Array<ArrayBuffer> | null = null;
  private readonly sampleStore = new SurfaceComputeSampleStore();
  private readonly device: GPUDevice;
  /** The live system, replaced in place only by {@link setSystem}. */
  private readonly system: SurfaceComputeSystem;
  /** See {@link SurfaceComputeRendererInit.settings}. */
  private readonly sessionSettings: SurfaceComputeSessionSettings | null;
  private readonly marchPipeline: GPUComputePipeline;
  private readonly marchLayout: GPUBindGroupLayout;
  private readonly shadePipeline: GPUComputePipeline;
  private readonly shadeLayout: GPUBindGroupLayout;
  /** ifs4 only: the slab-free kernel pair every sliceHalfW=0 frame rides
   * — null for every other target kind. */
  private readonly marchPipelineNoSlab: GPUComputePipeline | null;
  private readonly shadePipelineNoSlab: GPUComputePipeline | null;
  /** The optical transport pass, under the session's optics gate; null
   * for every classic session. */
  private readonly transportPipeline: GPUComputePipeline | null;
  private readonly transportPipelineNoSlab: GPUComputePipeline | null;
  private readonly transport: SurfaceComputeTransportGates;
  /** See {@link SurfaceComputeRendererInit.seedPipeline}. */
  private readonly seedPipeline: GPUComputePipeline;
  private readonly seedLayout: GPUBindGroupLayout;
  private readonly seedBuf: GPUBuffer;
  private readonly paramsBuf: GPUBuffer;
  private readonly shadeBuf: GPUBuffer;
  /** The sampled textures, and what each frame uploads of them. */
  private readonly tables: SurfaceComputeTables;
  /** The shade block's session gates. */
  private readonly shadeSession: SurfaceComputeShadeSession;
  private readonly realLight: SurfaceComputeRealLight;
  /** Real light could not run on this device. The frame that asked for it has
   * no picture; the session should ask again without. */
  onRealLightFailed: (() => void) | null = null;
  private readonly lighting: boolean;
  /** See {@link SurfaceComputeRendererInit.adapterLabel}. */
  readonly adapterLabel: string | undefined;
  /** See {@link SurfaceComputeRendererInit.software}. */
  readonly software: boolean;

  /** Public over a NAMED init object rather than private over sixteen
   * positional GPU resources — see {@link SurfaceComputeRendererInit} for
   * why (the flame backend's own constructor shape, and the seam
   * `surface-compute.test.ts` drives the teardown state machine through).
   * Production builds this through {@link create}. */
  constructor(init: SurfaceComputeRendererInit) {
    this.device = init.device;
    this.system = new SurfaceComputeSystem(init.device, init);
    this.sessionSettings = init.settings ?? null;
    this.marchPipeline = init.marchPipeline;
    this.marchLayout = init.marchLayout;
    this.shadePipeline = init.shadePipeline;
    this.shadeLayout = init.shadeLayout;
    this.marchPipelineNoSlab = init.marchPipelineNoSlab;
    this.shadePipelineNoSlab = init.shadePipelineNoSlab;
    this.transportPipeline = init.transportPipeline;
    this.transportPipelineNoSlab = init.transportPipelineNoSlab;
    this.transport = surfaceComputeTransportGates(init);
    this.seedPipeline = init.seedPipeline;
    this.seedLayout = init.seedLayout;
    this.seedBuf = init.seedBuf;
    this.paramsBuf = init.paramsBuf;
    this.shadeBuf = init.shadeBuf;
    this.lighting = init.lighting ?? false;
    this.tables = new SurfaceComputeTables(
      init.device,
      {
        lutTex: init.lutTex,
        balloonLutTex: init.balloonLutTex ?? null,
        meshSdfTex: init.meshSdfTex ?? null,
        lutSamp: init.lutSamp,
        lightingBackgroundTex: init.lightingBackgroundTex ?? null,
      },
      this.lighting,
    );
    // The pentagrid floor's session gate: the target's groundPlane compiles
    // the shade struct's floor tail and the WGSL floor body. The pattern
    // value is live per frame. The march kernel's text is unchanged.
    this.shadeSession = {
      lighting: this.lighting,
      balloonPalette: this.tables.balloonLutTex !== null,
      floorPattern: init.target.groundPlane === true,
    };
    this.frames = new SurfaceComputeFrameResources(
      init.device,
      {
        lighting: this.lighting,
        optics: this.transport.optics,
        chunkPaths: this.transport.chunkPaths,
        adaptiveSchedule: this.transport.adaptiveSchedule,
        transportLog: this.transport.logOn,
      },
      (set) =>
        surfaceComputeFrameBindGroups(this.device, this.bindSources(), set),
    );
    this.realLight = new SurfaceComputeRealLight({
      device: init.device,
      system: this.system,
      tables: this.tables,
      shade: this.shadeSession,
      rebind: () => this.frames.rebind(),
    });
    this.clock = new SurfaceComputeClock(init.timestamps ?? null);
    this.readback = new SurfaceComputeReadback(init.device, this.lighting);
    this.adapterLabel = init.adapterLabel;
    this.software = init.software;
    void this.device.lost.then(() => {
      this.isLost = true;
      // No callback yet means UNDELIVERED, not delivered-to-nobody: the
      // setter picks it up (see {@link lossDelivered}).
      if (this.destroyed || this.lossDelivered || this.onLostCb === null)
        return;
      this.lossDelivered = true;
      this.onLostCb();
    });
  }

  /**
   * Trace one frame as bounded compute passes and resolve with its RGBA8
   * pixels — or null when superseded ({@link cancel} or a newer frame),
   * lost, or destroyed. Frames are serialized internally; latest-wins
   * semantics belong to the caller (cancel, then request anew).
   */
  renderFrame(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions = {},
  ): Promise<SurfaceComputeFrame | null> {
    // A queued frame must retain the rig authored at request time; mutable
    // nested light/medium arrays must not follow a later UI edit. Backdrop
    // images already carry the immutable content/revision contract.
    const snapshot = spec.lighting
      ? {
          ...spec,
          lighting: cloneSurfaceLighting(spec.lighting),
          ...(spec.lightingRuntime
            ? { lightingRuntime: { ...spec.lightingRuntime } }
            : {}),
        }
      : spec;
    return this.queue((token) => this.runLights(token, snapshot, opts));
  }

  /**
   * The place that a pixel of a picture shows, counted from its left and its
   * bottom edge, or null for the backdrop. Also null when superseded, as a
   * frame is, because it waits its turn among them. It is exact in real light,
   * and to 1/127 of the shape's radius in ordinary light.
   */
  placeAt(
    spec: SurfaceComputeFrameSpec,
    pixel: readonly [number, number],
  ): Promise<Vec3 | null> {
    return this.queue((token) => this.findPlace(token, spec, pixel));
  }

  /** Whether the work holding `token` is still the one wanted: the one
   * cancellation boundary. */
  private aliveFor(token: number): () => boolean {
    return () => token === this.frameToken && !this.isLost && !this.destroyed;
  }

  /** The handles a set of frame bind groups is made from, as they stand. */
  private bindSources(): SurfaceComputeBindSources {
    const { system, tables } = this;
    return {
      marchLayout: this.marchLayout,
      shadeLayout: this.shadeLayout,
      seedLayout: this.seedLayout,
      paramsBuf: this.paramsBuf,
      shadeBuf: this.shadeBuf,
      seedBuf: this.seedBuf,
      mapsBuf: system.mapsBuf,
      shadeMapsBuf: system.shadeMapsBuf,
      opticsMapsBuf: system.opticsMapsBuf,
      lutTex: tables.lutTex,
      balloonLutTex: tables.balloonLutTex,
      meshSdfTex: tables.meshSdfTex,
      lightingBackgroundTex: tables.lightingBackgroundTex,
      lutSamp: tables.lutSamp,
      lighting: this.lighting,
      sphereInversionWork: this.transport.chunkBackend === "sphereInversion",
    };
  }

  /** Do a piece of work once those asked for before it are done or have
   * stopped. */
  private queue<T>(
    work: (token: number) => Promise<T | null>,
  ): Promise<T | null> {
    const token = ++this.frameToken;
    // Counted from here to the .finally below, whatever the outcome —
    // this is the span destroy() waits out before it is safe to actually
    // tear the device down.
    this.framesInFlight++;
    const run = this.chain
      .then(() =>
        work(token).catch((error: unknown) => {
          // A destroyed/lost device rejects in-flight awaits — that is a
          // cancellation, not a render error. Anything else is logged once
          // and degrades to "no frame"; the session's lost-latch (not this
          // path) owns recovery.
          if (!this.destroyed && !this.isLost) {
            console.error("Surface compute frame failed", error);
          }
          return null;
        }),
      )
      .finally(() => {
        this.releaseFrame();
      });
    this.chain = run;
    return run;
  }

  /** One picture in the light its spec asks for. */
  private async runLights(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    if (!spec.realLight) {
      // Real light was switched off, and what it keeps is of no more use.
      this.realLight.release();
      return this.runSamples(token, spec, opts);
    }
    try {
      return await (spec.realLight < 1
        ? this.runMixedLight(token, spec, opts)
        : this.realLight.picture(spec, opts, this.aliveFor(token)));
    } catch (error) {
      if (this.destroyed || this.isLost) throw error;
      console.error("Real light failed; this session does without.", error);
      this.realLight.discard();
      this.onRealLightFailed?.();
      return null;
    }
  }

  /**
   * The supersampling wrapper: `opts.samples` passes of {@link runFrame}
   * at {@link subPixelSample} offsets, folded by one
   * {@link SurfaceComputeSampleJob}. At `samples <= 1` it is
   * {@link runFrame} itself, call for call.
   */
  private async runSamples(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const alive = this.aliveFor(token);
    const requested = Math.max(1, Math.floor(opts.samples ?? 1));
    const states = Number.isFinite(opts.budgetMs ?? Infinity)
      ? this.system.opacityStates.preview
      : this.system.opacityStates.full;
    const faded = states.length > 1;
    const samples = surfaceOpacityPasses(states.length, requested);
    if (samples === 1) {
      const frame = await this.runFrame(token, spec, opts);
      if (frame && !frame.truncated) opts.onSample?.(frame, 0);
      return frame;
    }
    const rays = spec.width * spec.height;
    // ONE hit-shade sizer for the whole job. Every pass here traces the
    // SAME pose at the SAME raster with the SAME DE — only the sub-pixel
    // offset moves — so the cost model pass 0 measured is exactly the
    // model passes 1..N-1 need, and re-deriving it from one workgroup
    // each time costs the job N climbs for one frame's worth of
    // information. This is the only carry that is sound: across frames
    // the pose can jump, and the capacity ladder's first-encounter bound
    // is precisely what a jumped pose needs.
    const jobSizer: ShadeSizerState = {
      cost: initialShadeHitCost(),
      cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
    };
    // One pool per sample where the maps change between samples: a deferred
    // sample would finish its glass against another state's scene.
    const joint = faded
      ? undefined
      : surfaceComputeJointJob(spec, opts, samples, {
          adaptiveSchedule: this.transport.adaptiveSchedule,
          lighting: this.lighting,
          limits: this.device.limits,
        });
    const job = new SurfaceComputeSampleJob({
      states,
      rays,
      samples,
      opts,
      lighting: this.lighting,
      store: this.sampleStore,
    });
    // A joint job's earlier samples, waiting on the last one's pool.
    const deferred: SurfaceComputeSample[] = [];
    for (let s = 0; s < samples; s++) {
      if (faded) {
        // A job superseded by setSystem must not write its old system's
        // flags over the maps the swap just installed.
        if (!alive()) break;
        this.system.writeOpacityState(states[s % states.length]);
      }
      const frame = await this.runFrame(
        token,
        spec,
        job.passOptions(s),
        // One sample per pixel stays at the centre for every state.
        subPixelSample(requested === 1 ? 0 : s),
        jobSizer,
        s,
        joint,
      );
      if (!frame) break;
      if (frame.deferred) {
        deferred.push(frame);
        continue;
      }
      if (joint) {
        // The pool has finished every sample: read each earlier one's
        // arena and tally, then fold them in order before this one.
        for (let d = 0; d < deferred.length; d++) {
          const filled = await this.readJointSample(
            token,
            deferred[d],
            d,
            joint,
            rays,
          );
          if (!filled) return job.result;
          if (!job.take(filled, d)) return job.result;
        }
      }
      if (!job.take(frame, s)) break;
    }
    if (opts.transportReadback && !alive()) return null;
    return job.result;
  }

  /** A joint frame's earlier sample, completed from its arena and its
   * tally once the last sample's pool has run; null when superseded. */
  private async readJointSample(
    token: number,
    frame: SurfaceComputeSample,
    sample: number,
    joint: JointTransportJob,
    rays: number,
  ): Promise<SurfaceComputeSample | null> {
    const buffers = this.frames.current;
    if (!buffers || buffers.sampleSlots < joint.slots)
      throw new Error("Surface compute: joint arenas were released mid-job");
    const [pixelBytes, layerBytes] = await this.readback.frame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      rays * 4,
      sample * buffers.sampleStride,
    );
    if (!this.aliveFor(token)()) return null;
    return surfaceComputeJointSample(
      frame,
      pixelBytes,
      layerBytes,
      joint.tallies[sample],
    );
  }

  /** Supersede any in-flight and queued frames — they resolve null at
   * their next await. */
  cancel(): void {
    this.frameToken++;
  }

  /** Update the one live field of an existing lattice target
   * ({@link SurfaceComputeSystem.setLatticeScale}). */
  setLatticeScale(cellScale: number): void {
    this.system.setLatticeScale(cellScale, () => this.cancel());
  }

  /**
   * Which geometry the session traces. Fresh for every session, and bumped
   * by each in-place change to the target: an accepted {@link setSystem}, or
   * a {@link setLatticeScale} that moves `h`. A refused swap keeps it. The
   * frame spec carries none of that state, so the offline-export force-frame
   * memo (`surface-force-frame-key.ts`) keys this number. Without it, a swap
   * under a parked camera would re-present the previous system's frame.
   */
  get targetRevision(): number {
    return this.system.revision;
  }

  /**
   * Whether {@link setSystem} would accept `system`: null when it would,
   * else the refusal's reason. Plans the system under this session's own
   * settings and compares the shapes, touching no device state — the exact
   * predicate the swap applies, so a caller can pre-flight a morph path
   * against it.
   */
  systemMismatch(system: SurfaceComputeSessionSystem): string | null {
    const planned = this.planSystem(system);
    return planned.ok ? null : planned.reason;
  }

  /**
   * Retarget the LIVE session at `system` without a new device or
   * pipeline: the continuous-motion block's in-place morph. Admitted only
   * for a route kind in {@link SURFACE_COMPUTE_SWAP_KINDS} whose
   * {@link SurfaceComputeSessionShape} the session can take
   * ({@link surfaceComputeSessionShapeMismatch}): the same kernel text and
   * uniform sizes. Cancels any in-flight or queued frame first (they
   * resolve null, so no frame presents a mix of two systems), then rewrites
   * the per-system storage buffers create() filled (maps, shadeMaps,
   * opticsMaps), reallocating each whose size the map count changed
   * ({@link SurfaceComputeSystem.install}); the params and shade uniforms are packed
   * from the live target every frame already. The frame loop's own state —
   * fence calibration, cost models, LUT uploads — survives: none of it
   * describes the system, and a morph's cost moves smoothly. Returns null
   * when the swap happened (bumping {@link targetRevision}), or the
   * refusal's reason with the session untouched; the caller then re-enters
   * the session classically.
   */
  setSystem(system: SurfaceComputeSessionSystem): string | null {
    const planned = this.planSystem(system);
    if (!planned.ok) return planned.reason;
    this.cancel();
    this.system.install(system, planned.plan, () => this.frames.rebind());
    // The speculative replay's prediction describes the old geometry's
    // pending pixels: stale, it would only cost speculation, but nothing
    // in it carries over to the new system.
    this.transportHistory.prediction = null;
    return null;
  }

  private planSystem(system: SurfaceComputeSessionSystem) {
    return planSurfaceComputeSwap(
      {
        gone: this.destroyed || this.isLost,
        settings: this.sessionSettings,
        shape: this.system.shape,
      },
      system,
      this.device.limits,
    );
  }

  /** Cancel, then tear the device down — immediately if nothing is in
   * flight, or deferred to {@link releaseFrame} if a frame is still
   * parked on live submitted GPU work. Destroying the device under a
   * pending `mapAsync`/`onSubmittedWorkDone` takes the whole browser
   * process down on Firefox, so this hands the real `device.destroy()`
   * call to whichever frame unwinds last rather than running it out from
   * under one; the token bump below already guarantees no NEW work gets
   * submitted meanwhile, so the only cost of waiting is one device
   * outliving its session by the length of one in-flight frame. Safe to
   * call twice — the early return below means a second call during that
   * deferred window is a no-op and will NOT retry the teardown, which is
   * fine only because the FIRST call already committed it to
   * {@link releaseFrame}. `onLost` does not fire for a deliberate
   * destroy. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.frameToken++;
    if (this.framesInFlight > 0) return;
    this.destroyDevice();
  }

  /** One frame's counted span ({@link renderFrame}) has fully unwound.
   * Releases its claim on the device and, if {@link destroy} came in while
   * it — or a sibling queued behind it on {@link chain} — was still live,
   * this is the last one out and owes the deferred teardown. */
  private releaseFrame(): void {
    this.framesInFlight--;
    if (this.framesInFlight === 0 && this.destroyed) this.destroyDevice();
  }

  /** The actual `GPUDevice.destroy()` call, behind the one-shot
   * {@link deviceDestroyed} guard: reachable from both {@link destroy}
   * (idle — nothing was in flight) and {@link releaseFrame} (busy —
   * something was, and just finished), and since `destroyed` alone no
   * longer distinguishes those two calls from the outside, the guard is
   * what keeps them from ever destroying the
   * device twice. */
  private destroyDevice(): void {
    if (this.deviceDestroyed) return;
    this.deviceDestroyed = true;
    this.realLight.destroy();
    this.device.destroy();
  }

  /** Compile real light while the first previews are drawn, so the first
   * finished picture need not wait for it. `thick` is whether the 4D slice
   * has a thickness. */
  prepareRealLight(thick: boolean): void {
    if (this.isLost || this.destroyed) return;
    this.realLight.prepare(thick);
  }

  /** A picture on the way from the ordinary light to real light or back, on a
   * Timeline leg: one in each, mixed as light. */
  private async runMixedLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const { realLight: share = 1, ...ordinary } = spec;
    const { onProgress: _unmixed, onHeldProgress, ...quiet } = opts;
    const rays = spec.width * spec.height;
    const real = await this.realLight.picture(
      // The ordinary light is blurred on the way to the screen, and that blur
      // makes way for the lens as its light does.
      { ...spec, fogDensity: 0, lensBlur: (spec.lensBlur ?? 0) * share },
      {
        ...quiet,
        lightOnly: true,
        onHeldProgress: (done) => onHeldProgress?.(done / 2, rays),
      },
      this.aliveFor(token),
    );
    if (!real?.light) return null;
    // Both have the floor at one height.
    const y = real.realLight?.floorY ?? null;
    if (ordinary.groundPlane && y !== null)
      ordinary.groundPlane = { ...ordinary.groundPlane, y };
    const plain = await this.runSamples(token, ordinary, {
      ...quiet,
      lightOnly: false,
      // As few states of faded maps as a preview has, but all of the picture.
      budgetMs: opts.motion === "live" ? Number.MAX_SAFE_INTEGER : undefined,
      onHeldProgress: (done, total) =>
        onHeldProgress?.((rays * (1 + done / Math.max(1, total))) / 2, rays),
    });
    if (!plain) return null;
    return mixSurfaceComputeLights(
      plain,
      { ...real, light: real.light },
      share,
      opts.lightOnly,
    );
  }

  private async findPlace(
    token: number,
    spec: SurfaceComputeFrameSpec,
    [x, y]: readonly [number, number],
  ): Promise<Vec3 | null> {
    const alive = this.aliveFor(token);
    if (!alive()) return null;
    const { width, height } = spec;
    const one: SurfaceComputeFrameSpec = {
      ...spec,
      width: 1,
      height: 1,
      bgOffset: [x, y],
      bgExtent: [width, height],
    };
    if (spec.realLight && this.system.realLightSource) {
      return this.realLight.place(one, alive);
    }
    const params = surfaceComputeParamsPacker(
      this.system.target,
      one,
    )(surfaceComputeRunParams(one, 0, 0));
    const depth = await depthInOrdinaryLight(
      spec.focusDepth,
      new Float32Array(params)[6],
      async (focusDepth) => {
        const looked = { ...one, focusDepth };
        // A capture's picture: the next one on screen takes nothing from it.
        const frame = await this.runSamples(token, looked, { capture: true });
        return frame && frame.layers;
      },
    );
    const at = [(2 * x + 1) / width - 1, (2 * y + 1) / height - 1] as const;
    return depth === null ? null : placeAtDepth(spec, at, depth);
  }

  private async runFrame(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    /** This pass's sub-pixel sample position. The default is the pixel
     * centre — the value every ray derivation used to hardcode — so
     * a single-sample frame is the pre-supersampling one. */
    pixelJitter: [number, number] = [0.5, 0.5],
    /** The supersampling job's shared hit-shade sizer state, mutated in
     * place so each pass starts where the last one converged.
     * Absent = a fresh model and a one-workgroup capacity. */
    jobSizer?: ShadeSizerState,
    sampleIndex = 0,
    /** A joint frame's shared pool; absent is a frame with its own. */
    joint?: JointTransportJob,
  ): Promise<SurfaceComputeSample | null> {
    const trace = surfaceComputeTraceSink();
    // Read once per frame beside the trace sink, so a pin can never change
    // under a frame that is already scheduling against it (see
    // {@link SurfaceComputeSchedulePins.marchChunk}).
    const marchChunkPin = surfaceComputePins().marchChunk;
    const marchStepsPin = surfaceComputePins().marchSteps;
    const shadeHitsPin = surfaceComputePins().shadeHits;
    // The measurement-currency pin, read per frame like the rest: false
    // forces the fence-subtracted wall share for this whole frame, even on
    // a device carrying the instrument; true forces the GPU currency past
    // the fence-cost ceiling (its own A/B lever, priced in
    // SURFACE_COMPUTE_TS_FENCE_COST_MS's doc); null leaves the measured
    // rule.
    const tsPin = surfaceComputePins().timestamps;
    const tsPinOff = tsPin === false;
    // The instrument's per-frame verdict: present, unbroken, unpinned.
    // (A broken instrument is additionally checked live per dispatch, since
    // it can latch mid-frame, and the fence-cost gate is checked per group at
    // its fence — the calibration can complete mid-frame.)
    const tsInstrumentLive = this.clock.instrument !== null && !tsPinOff;
    const traceT0 = performance.now();
    const tr = (line: string): void => {
      trace?.(`[${(performance.now() - traceT0).toFixed(0)}ms] ${line}`);
    };
    const alive = this.aliveFor(token);
    const frameCancelled = () => !alive();
    if (frameCancelled()) return null;
    const wallStart = performance.now();
    const budgetMs = opts.budgetMs ?? Infinity;
    const { width, height } = spec;
    const rays = width * height;
    const device = this.device;
    const { lighting, runtime } = surfaceComputeFrameLighting(
      this.system.target,
      spec,
      this.lighting,
      sampleIndex,
    );
    const colorBytes = rays * (this.lighting ? 16 : 4);
    const staging = new SurfaceComputeStaging(device.queue);
    staging.add(
      this.tables.uploadLightingBackground(spec.lightingBackground, () =>
        this.frames.rebind(),
      ),
    );
    const frameBuffers = await this.frames.allocate(rays, joint?.slots ?? 1);
    if (frameCancelled()) return null;
    // A joint sample traces into its own arena sub-range; everything else
    // binds the frame's own groups, sample 0's.
    const buffers = joint
      ? { ...frameBuffers, ...frameBuffers.sampleGroups[sampleIndex] }
      : frameBuffers;
    const jointStride = joint ? frameBuffers.sampleStride : 0;
    const deferTransport = joint !== undefined && sampleIndex < joint.slots - 1;

    staging.add(this.tables.uploadRamps(spec));
    // Hoisted so the optical transport's replay lane can re-pack the SAME
    // uniform with a new replay-pass word per pass — the transport word is
    // the one per-pass quantity, and the write is 240/256 B against the
    // dispatch it schedules.
    const shadeParamsBase = surfaceComputeShadeParams(
      this.shadeSession,
      spec,
      pixelJitter,
      lighting,
      runtime,
    );
    staging.write(
      this.shadeBuf,
      packSurfaceGpuShade(
        this.transport.optics
          ? {
              ...shadeParamsBase,
              transport: [0, DIELECTRIC_REPLAY_PASSES] as [number, number],
            }
          : shadeParamsBase,
      ),
    );
    // Composite-layer seed contract: rays still ACTIVE at a budget cut are
    // uncovered background in BOTH buffers. A prior frame's RGB cannot be
    // paired with coverage zero under this frame's background reference:
    // the first edit would apply the wrong delta to stale geometry. The
    // layer describes this frame's CURRENT trace — uncovered, unfogged and
    // wholly background-responsive (beta 1) until a ray reaches a terminal
    // shade — so a truncated frame's active metadata cannot masquerade as
    // the previous frame's settled geometry. Every ray starts ACTIVE and
    // unmarched.
    //
    // All three are written ON THE DEVICE by the seed kernel, which reads
    // the shade uniform staged just above. Staging them through writeBuffer
    // (24 B/ray unlit, 36 lit) is the volume that exhausts Firefox's device
    // ({@link SURFACE_COMPUTE_FENCE_GROUP_MAX}). The submission lands ahead
    // of the first march in queue order, so every readback sees seeded
    // values, and rides the first fence rather than paying its own; nothing
    // awaits between the token check above and these submits.
    for (const tile of surfaceComputeSeedDispatches(
      width,
      height,
      device.limits,
    )) {
      staging.write(
        this.seedBuf,
        packSurfaceGpuSeed(width, height, tile.originX, tile.originY),
      );
      const encoder = surfaceComputeSeedCommands(
        device,
        this.seedPipeline,
        buffers.seedBindGroup,
        tile,
      );
      device.queue.submit([encoder.finish()]);
    }

    let active: Uint32Array<ArrayBuffer>;
    if (this.activeSeed !== null && this.activeSeed.length === rays) {
      active = this.activeSeed;
    } else {
      active = new Uint32Array(rays);
      for (let i = 0; i < rays; i++) active[i] = i;
      this.activeSeed = active;
    }
    const { slabFrame, hitCeilingMs, initialRayStepUs } =
      surfaceComputeFrameChoices(this.system.target, spec);
    const packParams = surfaceComputeParamsPacker(this.system.target, spec);
    // An ifs4 frame at the shipped sliceHalfW 0 rides the slab-free
    // kernel pair (measured 2.2-2.4x cheaper at every kaleidoscope order
    // — the slab's ext registers are occupancy tax even when dynamically
    // dead); any h > 0 frame takes the full slab pair. Per frame, not
    // per session — the thickness slider is live and can cross 0
    // mid-session. Non-ifs4 targets carry no noslab pair, so they always
    // resolve to the main one. The h = 0 outputs are bit-identical
    // between the pairs (segmentRadius4 at e = 0 IS length(q)), pinned
    // by the bench's aff4 sweep agreement gate.
    const marchPipeline = surfaceComputeSlabPipeline(
      slabFrame,
      this.marchPipeline,
      this.marchPipelineNoSlab,
    );
    const shadePipeline = surfaceComputeSlabPipeline(
      slabFrame,
      this.shadePipeline,
      this.shadePipelineNoSlab,
    );
    const transportPipeline = surfaceComputeSlabPipeline(
      slabFrame,
      this.transportPipeline,
      this.transportPipelineNoSlab,
    );
    // The device's own ceiling on ONE dispatch — the last clamp on every
    // sizing path below (the hit sizers, the march slice, and the LIT
    // ladder's climb ceiling). See {@link surfaceComputeMaxDispatchRays}.
    const maxDispatchRays = surfaceComputeMaxDispatchRays(device.limits);

    const schedule = new SurfaceDispatchSchedule({
      maxDispatchRays,
      wallStart,
      budgetMs,
      progressIntervalMs: opts.progressIntervalMs,
      progressive: !!opts.onProgress,
      initialRayStepUs,
      lighting: this.lighting,
      hitCeilingMs,
      marchChunkPin,
      marchStepsPin,
      shadeHitsPin,
      fenceGroupPin: surfaceComputePins().fenceGroup,
      jobSizer,
      trace: tr,
    });
    const sweep = new SurfaceRaySweep({
      seed: active,
      optics: this.transport.optics,
      marchSteps: spec.marchSteps,
      schedule,
    });
    // Progress presents fire BETWEEN bounded pieces of work — march
    // slices and shade batches alike — never only at iteration ends.
    const maybePresent = surfaceComputePresenter({
      readback: this.readback,
      buffers,
      rays,
      colorBytes,
      lighting: this.lighting,
      lightOnly: opts.lightOnly,
      sink: opts.onProgress,
      schedule,
      progress: () => sweep.progress,
      cancelled: frameCancelled,
      trace: tr,
    });
    const submissions = new SurfaceComputeSubmissions({
      device,
      clock: this.clock,
      readback: this.readback,
      staging,
      schedule,
      cancelled: frameCancelled,
      instrumented: tsInstrumentLive,
      tsPin,
      tracing: trace !== null,
      trace: tr,
      params: (itemCount, steps) =>
        packParams(surfaceComputeRunParams(spec, itemCount, steps)),
      paramsBuf: this.paramsBuf,
      active: buffers.active,
      present: () => maybePresent(),
    });

    const { sizer, rayStepEmaUs } = schedule;
    tr(
      `frame start sample=${sampleIndex} samples=${Math.max(1, Math.floor(opts.samples ?? 1))} token=${token} rays=${rays} marchSteps=${spec.marchSteps} budgetMs=${budgetMs} fenceMs=${(this.clock.fenceMs ?? 0).toFixed(2)} ts=${tsInstrumentLive ? "on" : "off"} shadeCost0=${sizer.cost.interceptUs.toFixed(0)}+n*${sizer.cost.marginalUs.toFixed(1)}us rayStepEmaUs0=${rayStepEmaUs} shadeHitCap0=${sizer.cap}`,
    );

    const outcome = await sweep.run({
      now: () => performance.now(),
      cancelled: frameCancelled,
      stageDispatch: (itemCount, steps, list) =>
        submissions.stageDispatch(itemCount, steps, list),
      groupClosed: () => submissions.closed(),
      flushGroup: () => submissions.flush(),
      maybePresent: () => maybePresent(),
      readStatus: async (count) =>
        new Uint32Array(
          await this.readback.staging(buffers.stagingStatus, count * 4),
        ),
      submit: (record) =>
        record.kind === "march"
          ? submissions.queue(
              marchPipeline,
              buffers.marchBindGroup,
              record.rays,
              record,
              {
                src: buffers.status,
                dst: buffers.stagingStatus,
                dstOffset: record.offset * 4,
              },
            )
          : submissions.queue(
              shadePipeline,
              buffers.shadeBindGroup,
              record.hits,
              record,
            ),
    });
    if (outcome === "cancelled" || frameCancelled()) return null;
    let truncated = outcome === "truncated";
    const { transportQueue, counts, exhaustedIndices } = sweep;
    // What the march and shade cost, as the sweep left it.
    const { fences, gpuMs, marchGpuMs, shadeGpuMs } = schedule;

    const tally = newTransportTally();
    if (deferTransport)
      queueSurfaceComputeJointRays(
        joint,
        transportQueue,
        sampleIndex,
        jointStride,
      );
    const ownLane =
      this.transport.optics && transportPipeline !== null && !deferTransport;
    if (ownLane) {
      const ran = await runSurfaceComputeTransport({
        gates: this.transport,
        history: this.transportHistory,
        device,
        submissions,
        staging,
        readback: this.readback,
        pipeline: transportPipeline,
        frameBuffers,
        buffers,
        opticsMapsBuf: this.system.opticsMapsBuf,
        shadeBuf: this.shadeBuf,
        shadeParams: shadeParamsBase,
        rays,
        width,
        height,
        sampleIndex,
        jointStride,
        joint,
        transportQueue,
        maxDispatchRays,
        fenceMs: this.clock.fenceMs ?? 0,
        tally,
        endTail: opts.endTail,
        cancelled: frameCancelled,
        expired: () => schedule.expired(performance.now()),
        present: (done, total) =>
          maybePresent(done, joint ? joint.onProgress : opts.onProgress, total),
        trace: tr,
      });
      if (!ran || frameCancelled()) return null;
      truncated ||= ran.truncated;
    }
    traceSurfaceComputeTransport(
      tr,
      tally,
      ownLane,
      deferTransport ? undefined : joint,
      sampleIndex,
    );

    let rawTransportState: Uint32Array | undefined;
    if (opts.transportReadback && buffers.transportState && !truncated) {
      if (frameCancelled()) return null;
      rawTransportState = new Uint32Array(
        await this.readback.once(
          buffers.transportState,
          rays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
          "transport diagnostic readback",
        ),
      );
      if (frameCancelled()) return null;
    }

    /** What the frame reports, as its counts stand once the sweep is over. */
    const report = () => {
      counts.active = surfaceComputeActiveRays(counts, rays);
      tr(
        `frame done passes=${submissions.passes} fences=${fences} truncated=${truncated} hit=${counts.hit} miss=${counts.miss} exhausted=${counts.exhausted} active=${counts.active} plane=${counts.plane}`,
      );
      return {
        width,
        height,
        wallStart,
        gpuMs,
        marchGpuMs,
        shadeGpuMs,
        passes: submissions.passes,
        truncated,
        counts,
        exhaustedIndices,
      };
    };
    if (deferTransport) {
      // The joint pool has not run yet: renderFrame reads this sample's
      // arena, and its tally, once the last sample's pool finishes. Its
      // march is done; its transport tally arrives, tagged, with the last
      // sample's pool.
      tr("transport deferred (joint pool)");
      return surfaceComputeDeferredSample(report());
    }
    tr("final readback BEGIN");
    const [pixelBytes, layerBytes] = await this.readback.frame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      colorBytes,
      sampleIndex * jointStride,
    );
    const picture = decodeSurfaceComputeReadback(
      pixelBytes,
      layerBytes,
      this.lighting,
      opts.lightOnly,
    );
    if (frameCancelled()) return null;
    return surfaceComputeFinishedSample(report(), picture, {
      transportState: rawTransportState,
      transport: this.transport.optics ? tally : undefined,
      continuation: this.transport.chunkPaths > 0,
    });
  }
}
