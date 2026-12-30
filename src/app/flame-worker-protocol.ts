/**
 * What crosses between the main thread and the Flame render worker, and the
 * environment a {@link FlameWorkerDeps} injects into its session: commands,
 * events and the shared frame slots. Types only. The transports are described
 * in `flame-worker-core.ts`.
 */
import type { accumulateFlame, FlameBalloonEcho } from "../fractal/flame";
import type { Mat4, Vec4 } from "../fractal/vec";
import type { RenderColorInputs, PositionAxisColors } from "../fractal/color";
import type { FlameLook } from "../fractal/flame-look-morph";
import type { PaletteSpec } from "../fractal/palette";
import type { TilingSpec } from "../fractal/tiling";
import type { SerializedPreparedMeshAsset } from "../fractal/mesh-registry";
import type {
  FlameAccumBackend,
  GpuBackendRequest,
  GpuBackendRequest4,
} from "./flame-accum-backend";
import type { FlameTilingOutcome } from "./point-tiling-outcome";
import type { FourDWorkerView } from "./four-d-worker-view";
import type {
  FourDColorMode,
  DepthLift,
  HybridSchedule,
  SymmetryPlane,
  Transform,
  Transform4,
} from "../fractal/types";

/**
 * One shared display-resolution frame slot: views over
 * SharedArrayBuffers, allocated by the main thread and handed to the worker
 * in the `start` command (structured clone of a SAB-backed view shares the
 * buffer — nothing is copied or transferred). Same bucket layout as
 * {@link FlameHistogram}'s `hits`/`sumRGB`, at display resolution: that plus
 * the per-notification `maxHits`/`hitMass` scalars are everything
 * `tonemapFlame` needs, so the main thread can tone-map a live view of the
 * worker's downsample output.
 */
export interface SharedFrameBuffers {
  /** Hit count per display bucket, row-major, length `width * height`. */
  hits: Float64Array<SharedArrayBuffer>;
  /** Summed color per display bucket, interleaved RGB, length `width * height * 3`. */
  sumRGB: Float64Array<SharedArrayBuffer>;
}

/** Main thread → worker. */
export type FlameWorkerCommand =
  | {
      type: "start";
      /** Custom mesh sources referenced by either dimensional transform set.
       * The worker validates the full batch before mutating its realm-local
       * registry or preparing either chaos game. */
      meshAssets?: readonly SerializedPreparedMeshAsset[];
      transforms: Transform[];
      finalTransform: Transform | null;
      /** Row-major camera projection*view — see `vec.ts`'s `Mat4` doc. */
      projection: Mat4;
      /** Display resolution — fixed for the session's life. */
      width: number;
      height: number;
      /** Explicit numeric seed (not a live `Rng`, which can't cross postMessage) —
       * also makes a render a reproducible pure function of its inputs. */
      seed: number;
      /** Raw (un-clamped) slider value; the session computes its own effective one. */
      requestedSupersample: number;
      /**
       * Accumulation-memory ceiling in buckets, computed by the main thread
       * via `flameAccumBudgetBuckets` — the device signals it reads
       * (`navigator.deviceMemory`, pointer coarseness) only exist there.
       * Omitted, the session falls back to the phone-safe floor.
       */
      maxAccumBuckets?: number;
      iterationsBudget: number;
      /**
       * Scales `iterationsBudget` — and every later `setIterationsBudget`
       * command — for a hi-res export session: the export size's
       * area ratio vs. the screen, so per-OUTPUT-PIXEL sample density matches
       * a 1× render instead of dimming/noising as the histogram spreads over
       * more buckets. Lives worker-side so the main thread's live budget
       * slider keeps posting the SLIDER's raw value unchanged. Optional;
       * values below 1 (or absent) mean no scaling.
       */
      iterationsBudgetScale?: number;
      exposure: number;
      gamma: number;
      vibrancy: number;
      /** See `TonemapParams.highlightPower`; absent is the classic clip.
       * Live edits arrive as `setHighlightPower`. */
      highlightPower?: number;
      /** Initial {@link DensityEstimatorParams} — see that type's doc. */
      estimatorRadius: number;
      estimatorMinimumRadius: number;
      estimatorCurve: number;
      /**
       * Structural-coloring palette; `"legacy"` = per-transform hue, and
       * it may also be a self-contained `CustomPalette` payload.
       */
      palette: PaletteSpec;
      /**
       * Optional balloon echo, snapshotted from the sphere the Points
       * echo inverts through when Flame is entered. Omitted — including for
       * every pre-feature/off document — the accumulator takes its original
       * byte-identical single-splat path.
       */
      balloonEcho?: FlameBalloonEcho;
      /** Authored Balloon state, independent of whether the main thread had
       * a usable enclosing ball for the optional render payload above. Space
       * tiling legality follows the document bit, never payload availability. */
      balloonEchoEnabled?: boolean;
      /**
       * Independent balloon gradient. Omitted means inherit the primary
       * sample color exactly; callers resolve custom selections to their
       * self-contained payload before crossing the worker boundary.
       */
      balloonPalette?: PaletteSpec;
      /**
       * Optional scheduled-hybrid post-word block (`types.ts`'s
       * {@link HybridSchedule}), in the document's flat 3D form for BOTH
       * dimensions (the 4D prepare lifts it, exactly like the cloud
       * request). Omitted/absent — every pre-feature document — both
       * prepares and both GPU packers take their byte-identical
       * no-post-word paths.
       */
      schedule?: HybridSchedule | null;
      /**
       * The depth lift (`types.ts`'s {@link DepthLift}), both dimensions:
       * the 3D prepare reads its z amount, the 4D prepare both. Absent —
       * every pre-feature document — is the byte-identical classic path.
       */
      depthLift?: DepthLift | null;
      /**
       * Authored point-space tiling. The worker resolves this raw document
       * block locally against the session geometry; active plans take the CPU
       * accumulator until the separate GPU-kernel lift lands. Off/refused
       * sessions retain their literal historical backend path.
       */
      tiling?: TilingSpec | null;
      /** Kaleidoscope symmetry, 4D as well as 3D — which is also why
       * `twist` rides along (the second angle of a 4D double rotation, which
       * only the 4D path can express). Absent `twist` means 0. */
      order: number;
      plane: SymmetryPlane;
      twist?: number;
      /** The rotated copies' crossfade strength (`SymmetryParams.blend`):
       * only a morph's interpolated sample carries one, and a document never
       * does. Absent is the full kaleidoscope. */
      blend?: number;
      /**
       * Optional 4D flame render: present when the explorer was in
       * 4D mode when the render was entered. When present, the session
       * drives `chaos-game-4d.ts`'s 4D chaos game and `flame-4d.ts`'s
       * `accumulateFlame4` instead of the 3D path. `transforms`/
       * `finalTransform` above still arrive either way (the main thread
       * always sends both), but are simply unused when this is present.
       * `gpuPreference` applies to 4D sessions too: `"auto"` tries
       * the `createGpuBackend4` factory (`flame-gpu-4d.ts`'s WGSL kernel)
       * with the same recovery-ladder-then-CPU discipline as the 3D path
       * (see `FlameBackendSelection.handleGpuFailure`).
       */
      fourD?: {
        /** The 4D transform set — see `chaos-game-prepare-4d.ts`'s `PreparedChaosGame4`. */
        transforms4: Transform4[];
        finalTransform4: Transform4 | null;
        /** Initial row-major 4x4 rotor matrix (the
         * `affine4.ts`/`rotationMatrix4` convention) — see `project4.ts`'s
         * `composeRotorProjection4`. A settled `setFourDView` may replace it
         * and restart accumulation. */
        rotor: number[];
        /** The cloud's 4D pivot, the point the rotor turns about — see
         * `composeRotorProjection4`. */
        center: Vec4;
        /** Half-extents of the active entry cloud's 4D bounds. Retained by
         * the worker so every later rotor endpoint recomputes signed-w
         * normalization against this session's support, never a newer
         * document cloud. */
        halfExtents: Vec4;
        /** Midpoint of the 4D bounds `halfExtents` describes, where the
         * signed-w signal reads zero — see `composeRotorProjection4`. Absent
         * means the pivot itself. */
        boxCenter?: Vec4;
        /** Optional canonical-source color normalization frame. Tiled views
         * may keep an origin/carrier geometry pivot while Height/Radius/
         * Position remain attached to the canonical source. Absent preserves
         * the legacy one-frame-for-both contract. */
        colorCenter?: Vec4;
        colorHalfExtents?: Vec4;
        /** Optional rotation-invariant geometry carrier. Solid consumes this
         * shared snapshot field; Flame currently resolves its own active plan
         * and otherwise retains the historical AABB support. */
        entryCarrierRadius?: number;
        /** `1 / wSupport(rotor, halfExtents)` at render entry — see
         * `project4.ts`'s `FourDView.invWAmp` and `rotor4.ts`'s
         * `wSupport`. */
        invWAmp: number;
        /** Whether the soft w-slice is on — `scene.ts`'s `uSliceOn`. */
        sliceOn: boolean;
        /** Slice center in the normalized signed-w signal — `uSliceCenter`. */
        sliceCenter: number;
        /** Slice width — `uSliceWidth`, sent as a plain number (the main
         * thread reads `FOUR_D_SLICE_WIDTH`). */
        sliceWidth: number;
        /** Whether the w-ramp color modes recenter their ramp on the slice
         * window — `project4.ts`'s `FourDView.sliceRelativeColor`. */
        sliceRelativeColor: boolean;
        /** The explorer's active 4D color mode — drives the "legacy"
         * palette dispatch (see `color.ts`'s `FourDRenderColor`). */
        colorMode: FourDColorMode;
        /** Shared contrast exponent for Height/Radius/Position. Absent keeps
         * the legacy neutral exponent for older callers. */
        colorGamma?: number;
        /** Position mode's custom XYZ axis colors; absent is legacy XYZ→RGB. */
        positionAxisColors?: PositionAxisColors;
        /** Min/max 4D distance from `colorCenter` over the explorer's own cloud
         * (`ChaosGame4Result`), computed by the main thread — the "radius"
         * color mode's normalization range. */
        radiusMin: number;
        radiusMax: number;
        /**
         * Gradient palette for the "radius" color mode's ramp — the
         * same `rampPaletteId` selection the explorer's 3D height/radius
         * ramps follow, resolved by the main thread; `"legacy"` = the
         * built-in warm→cool ramp. Only the radius mode reads it; initially
         * snapshotted at render entry like the rest of this block, then kept
         * current by the shared Color editor's atomic `setColorInputs`
         * command.
         */
        rampPalette: PaletteSpec;
      };
      /**
       * Two SAB-backed display-resolution frame slots, present only
       * when the page is cross-origin isolated (the main thread gates the
       * allocation on `crossOriginIsolated`). Their presence selects the
       * transport: the session downsamples into them alternately and emits
       * `sharedFrame` notifications; omitted, it emits `progress` transfers
       * exactly as before. Two slots — a double buffer — so the slot the
       * main thread was last told to read is never the one the next
       * downsample is concurrently overwriting.
       */
      sharedFrames?: [SharedFrameBuffers, SharedFrameBuffers];
      /**
       * Opt into the WebGPU accumulation backend when the real
       * worker's `createGpuBackend` factory is wired up: `"auto"` tries GPU
       * first and falls back to CPU (once per session) on any failure;
       * `"off"` — and, deliberately, absent — never attempts it. Absent
       * defaults to `"off"` rather than `"auto"` because a session with no
       * `createGpuBackend` factory at all must run CPU-only regardless:
       * this field's mere presence is not itself a
       * signal that GPU is available.
       */
      gpuPreference?: "auto" | "off";
      /**
       * Opt into per-chunk throughput instrumentation: when true, the
       * session times each accumulation chunk's accumulate / readback / inter-
       * chunk-gap phases and periodically logs a {@link FlamePerfMeter} summary
       * via the `log` dep. Absent/false (production default) leaves the loop
       * byte-for-byte unchanged — every added clock read is guarded — so this
       * is a diagnostics-only opt-in (main.ts wires it to a `?flameperf` URL
       * param). Exists to pin down the real-app
       * mobile-GPU throughput deficit vs the `/gpu-bench/` raw-kernel number,
       * which the bench can't reproduce because it times `accumulate()` alone
       * (no readback, no scheduling gap — see gpu-bench's `runGpuTimed`).
       */
      instrument?: boolean;
    }
  | { type: "setIterationsBudget"; iterations: number }
  | { type: "setExposure"; exposure: number }
  | { type: "setGamma"; gamma: number }
  | { type: "setVibrancy"; vibrancy: number }
  /** Absent `highlightPower` switches back to the classic clip. */
  | { type: "setHighlightPower"; highlightPower?: number }
  | { type: "setSupersample"; supersample: number }
  | { type: "setEstimatorRadius"; estimatorRadius: number }
  | { type: "setEstimatorMinimumRadius"; estimatorMinimumRadius: number }
  | { type: "setEstimatorCurve"; estimatorCurve: number }
  | { type: "setPalette"; palette: PaletteSpec }
  | { type: "setColorInputs"; inputs: RenderColorInputs }
  | { type: "setBalloonPalette"; palette?: PaletteSpec }
  | {
      type: "setFourDView";
      /**
       * A settled manual rotor/slice endpoint. The worker retains the active
       * entry's geometry, centre and camera, rebuilds their composed 4D
       * projection, then starts a fresh accumulation. A flat session ignores
       * this command.
       */
      view: FourDWorkerView;
    }
  | {
      type: "setProjection";
      /**
       * A settled FLAT camera endpoint — the motion-clip export's per-frame
       * commit, the 3D sibling of `setFourDView`: the worker replaces the
       * camera projection the `start` froze and restarts the accumulation,
       * so the next chunk re-projects the attractor from the new angle. A
       * 4D session refuses (its composed rotor+camera projection is
       * `setFourDView`'s subject, and the motion clip moves only the
       * rotor); a timeline block that moves both commits them through
       * `setSystem`. The LIVE flame
       * view stays frozen: no gesture or camera drag routes here — only the
       * record path commits, deliberately, one full restart per frame.
       */
      projection: Mat4;
    }
  | {
      /** A live kaleidoscope edit: always the document's own, so it also
       * clears any crossfade `blend` a `setSystem` sample left behind. */
      type: "setSymmetry";
      order: number;
      plane: SymmetryPlane;
      /** See the `start` command's own `twist`. */
      twist?: number;
    }
  /**
   * Swap the session's SYSTEM in place and restart the accumulation — one
   * sample of a continuous-motion timeline leg, where every exported frame
   * is a converged flame of an interpolated system and a full session
   * restart (`start` on a fresh worker) per frame is out of the question.
   * Geometry, symmetry, the hybrid schedule and the depth lift are the
   * `start` command's fields with its meanings; `fourD` carries the 4D
   * twin's lifted maps and must be present exactly when the session is 4D
   * (a dimension change is refused — the main thread re-enters instead).
   * `look` optionally replaces the palette and tonemap/estimator settings
   * in the same restart. `seed`, when present, reseeds the orbit stream
   * before the restart, so every frame of a block draws the same samples
   * and residual noise does not shimmer frame to frame. Emits `restarted`
   * like every in-place restart, so `motion-export.ts`'s two-phase wait
   * applies unchanged. View, size, tiling and mesh assets are untouched.
   */
  | {
      type: "setSystem";
      transforms: Transform[];
      finalTransform: Transform | null;
      order: number;
      plane: SymmetryPlane;
      twist?: number;
      /** See the `start` command's own `blend`: a leg's sample crossfades a
       * kaleidoscope change through it instead of switching at the
       * midpoint. */
      blend?: number;
      schedule?: HybridSchedule | null;
      depthLift?: DepthLift | null;
      fourD?: {
        transforms4: Transform4[];
        finalTransform4: Transform4 | null;
      };
      look?: FlameLook;
      seed?: number;
      /** Optional camera projection (`start`'s meaning), staged into the
       * SAME restart — a continuous-motion frame moves the view and the
       * system together, and two separate restarts would let a stale
       * budget-met chunk between them satisfy a frame waiter. */
      projection?: Mat4;
      /** Optional 4D view endpoint (`setFourDView`'s meaning), staged into
       * the same restart; ignored by a 3D session. */
      fourDView?: FourDWorkerView;
    };

/** Worker → main thread. */
export type FlameWorkerEvent =
  | {
      type: "progress";
      iterationsDone: number;
      iterationsBudget: number;
      /** Display-resolution RGBA, transferred (zero-copy) — see `tonemapFlame`. */
      image: Uint8ClampedArray<ArrayBuffer>;
      width: number;
      height: number;
    }
  | {
      /**
       * Shared-memory counterpart to `progress`: the frame is
       * already sitting in one of the `start` command's `sharedFrames`
       * slots, so only scalars cross here — the main thread tone-maps the
       * named slot itself. Delivery of this message is also what guarantees
       * the slot's bucket writes are visible to the main thread.
       */
      type: "sharedFrame";
      /** Index into `sharedFrames` of the slot that was just (re)written. */
      slot: number;
      /** `maxHits` of the display histogram in that slot — an instrument
       * scalar (gpu-bench reports it, the tiling sheets read it); it no
       * longer anchors the tone-map. */
      maxHits: number;
      /** `hitMass` of the display histogram in that slot — the sum of the
       * slot's `hits` and the ONE input `tonemapFlame` needs that doesn't
       * live in the shared arrays: its density curve normalizes on the mean
       * deposited density, `hitMass / (width * height)`. */
      hitMass: number;
      iterationsDone: number;
      iterationsBudget: number;
    }
  | {
      type: "supersampleNote";
      /** Maps directly onto `Ui.setFlameSupersampleNote`'s own signature. */
      effective: number | null;
      requested?: number;
    }
  | {
      /**
       * Emitted synchronously, right where `FlameWorkerSession`'s
       * `startAccumulation` discards the in-flight accumulation —
       * a live `setSupersample`/`setPalette`/`setColorInputs`/
       * `setFourDView`/`setSymmetry` restart, the
       * allocation-failure fallback, or the initial `start` (harmless there:
       * nothing stale is on screen yet to correct). The next `progress`/
       * `sharedFrame` report — the only other thing that carries
       * `iterationsDone`/`iterationsBudget` — can be seconds away on CPU at
       * a high supersample, so without this the main thread keeps showing
       * the PRE-restart count (e.g. "6.7M / 20.0M (33%)") until that first
       * post-restart chunk lands. Carries `iterationsBudget` (the new
       * accumulation's target — unchanged by most restarts, but a live
       * `setIterationsBudget` could have landed just before) so a listener
       * can zero its displayed count without waiting on anything else.
       */
      type: "restarted";
      iterationsBudget: number;
    }
  | {
      /**
       * Which {@link FlameAccumBackend} is driving the CURRENT
       * accumulation — emitted once per backend creation, i.e. on the first
       * chunk of every `start`/restart (a live `setSupersample`/`setPalette`/
       * `setFourDView`/`setSymmetry`, or a GPU-failure/OOM-ratchet restart),
       * so the UI's
       * label always reflects the backend actually in use, including across
       * a mid-session fallback. Emitted in EVERY session, not just GPU-
       * attempted ones (a CPU-only session emits `backend: "cpu"` too), so
       * the event is a reliable signal regardless of `gpuPreference`.
       */
      type: "backend";
      backend: "gpu" | "cpu";
      /** Whatever label the backend factory's adapter exposes (e.g. a
       * `GPUAdapterInfo` description) — see {@link FlameAccumBackend.adapterLabel}. */
      adapter?: string;
      /** True when a GPU backend runs on a SOFTWARE (fallback/SwiftShader-
       * class) adapter — see {@link FlameAccumBackend.software}. The main
       * thread escalates its backend note to the warning tier:
       * software rasterization must not pass as a normal GPU render.
       * Absent for CPU backends. */
      software?: boolean;
      /** Why a CPU backend runs for THIS document although GPU was
       * eligible: `"variation-lanes"` when a transform's active variations
       * or their parameters exceed the GPU flame slot
       * (`findSlotCapacityOverflow`). Per document, never a session
       * ratchet — the next `start` that fits goes back to GPU. Absent for
       * GPU backends and for CPU renders with no such reason. */
      cpuReason?: "variation-lanes";
    }
  | {
      /** Worker-resolved point-space tiling availability for the active
       * Flame session. This is result-associated: the main thread must not
       * infer forward-debris or estimator refusals from authored state. */
      type: "tilingOutcome";
      outcome: FlameTilingOutcome;
    }
  | { type: "error"; message: string }
  | {
      /**
       * Emitted when THIS session gives up on WebGPU for good — after the
       * failure-recovery ladder (see `FlameBackendSelection.handleGpuFailure`: supersample
       * shrink-and-retry, the one device-loss retry) is exhausted or the
       * failure class rules retrying out — right as the session ratchets
       * `gpuFailed` and falls back to CPU for the rest of its life. At most
       * once per session: `gpuFailed` ratchets once, and once set no further
       * GPU work runs, so no later failure can re-emit (every failure site
       * routes through `failGpuBackendToCpu`, which emits only on the
       * false→true transition). NOT emitted for ladder retries that stay on
       * GPU — those only log.
       *
       * Purely ADVISORY: the session still falls back to CPU entirely on its
       * own, so a host that ignores this event behaves exactly as before. The
       * main thread uses it to annotate the subsequent "backend"
       * event's CPU note with WHY the GPU path was abandoned.
       */
      type: "gpuUnavailable";
      reason: "no-webgpu" | "error";
    }
  | {
      /**
       * Emitted right before the adaptive density-estimation pass — on the
       * finished frame, and again on every live estimator-param/budget
       * change that re-runs it once done. `postMessage` queues immediately,
       * so this reaches the main thread while the worker is still planning
       * that pass; it is the busy PULSE, shown only until the first
       * {@link estimateProgress} number arrives (a quick pass sends none —
       * its completion `progress`/`sharedFrame` follows directly). Either
       * way, the next frame event clears whatever busy state it set.
       */
      type: "estimating";
    }
  | {
      /**
       * Determinate progress for an in-flight adaptive density-estimation
       * pass, in the pass's own WORK units (see `flame-adaptive.ts`'s
       * `AdaptiveDownsampleJob`): `done` is monotonic within one pass and
       * reaches exactly `total`, which is fixed before the first tap is
       * gathered. Emitted at most once per
       * `FLAME_REDISPLAY_INTERVAL_MS` of measured wall time — the same
       * cadence the accumulation's own redisplays use — plus one final
       * `done === total` event; a pass that finishes in its first band emits
       * NONE (its frame event follows the pulse directly), so the common
       * quick pass never flashes a bar that would just rewind. Not to be
       * confused with accumulation progress: `progress`/`sharedFrame` carry
       * the iteration counters, which stay untouched while this phase runs.
       */
      type: "estimateProgress";
      done: number;
      total: number;
    };

/**
 * Environment the session runs in, injected so the state machine has no
 * direct dependency on worker globals (testable) or on `accumulateFlame`'s
 * real allocation behavior (so a test can simulate an OOM deterministically
 * instead of needing to actually exhaust memory).
 */
export interface FlameWorkerDeps {
  /** Wall-clock time source (`performance.now()` in the real worker). */
  now: () => number;
  /** Schedules `fn` to run, yielding first — `(fn) => setTimeout(fn, 0)` in
   * the real worker — so postMessage/cancel between chunks is possible. */
  schedule: (fn: () => void) => void;
  /** Delivers one event to the main thread (`postMessage` in the real worker). */
  emit: (event: FlameWorkerEvent) => void;
  /** Defaults to the real {@link accumulateFlame}; overridable so a test can
   * force the OOM-retry path without a real allocation failure. */
  accumulate?: typeof accumulateFlame;
  /** Fallback bucket budget for `start` commands that don't carry their own
   * `maxAccumBuckets` (defaults to the phone-safe 300 MiB floor); overridable
   * so a test can trigger the proactive `clampSupersampleToBudget` guard with
   * small, cheap-to-allocate dimensions instead of needing genuinely huge
   * ones to cross the real-world ceiling. */
  maxAccumBuckets?: number;
  /** Defaults to the real (1,000,000) initial chunk size; overridable so a
   * test can force a multi-chunk render (to exercise interleaving a live
   * command mid-accumulation) with a tiny iteration budget instead of
   * needing millions of real iterations to span more than one chunk. */
  initialChunkSize?: number;
  /** Defaults to `FLAME_ESTIMATE_BAND_WORK`; overridable so a test can
   * force a multi-band finished-frame density estimate (and thus progress
   * events, throttling and mid-pass supersession) with a tiny fixture
   * instead of needing a real multi-second pass. */
  estimateBandWork?: number;
  /**
   * Async factory for the WebGPU accumulation backend, tried when
   * a `start`/restart's `gpuPreference` is `"auto"`. Absent
   * means CPU-only, unconditionally, regardless of `gpuPreference`: this
   * factory's presence, not the preference field, is what actually gates
   * the attempt. Rejection is non-fatal: `FlameBackendSelection.handleGpuFailure` decides
   * between retrying the factory at a smaller supersample (the ladder's
   * first rung — a {@link FlameGpuSizeError} or any failure at supersample
   * > 1) and the permanent CPU fallback (see `gpuFailed`).
   */
  createGpuBackend?: (request: GpuBackendRequest) => Promise<FlameAccumBackend>;
  /**
   * The 4D counterpart of {@link createGpuBackend}: tried when a 4D
   * session's `gpuPreference` is `"auto"`, with the same absent-means-CPU
   * and rejection-falls-back semantics. A separate factory (rather than one
   * dimension-switched request) because the two kernels' requests share
   * almost nothing — see {@link GpuBackendRequest4}.
   */
  createGpuBackend4?: (
    request: GpuBackendRequest4,
  ) => Promise<FlameAccumBackend>;
  /** Diagnostic sink for GPU-fallback/failure messages (`console.info` in
   * the real worker); defaults to a no-op so tests stay quiet. */
  log?: (message: string) => void;
}
