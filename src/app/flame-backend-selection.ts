/**
 * Which engine accumulates a Flame session, and at what size: the memory
 * budget and learned supersample ceilings, the choice between WebGPU and the
 * CPU, the vetting of a fresh adapter, and the recovery ladder a GPU failure
 * runs through. It asks its session to restart and never restarts, schedules
 * or publishes anything itself.
 */
import { accumulateFlame } from "../fractal/flame";
import { clampSupersampleToBudget } from "../fractal/flame-histogram";
import {
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
} from "../fractal/flame-gpu-wire";
import {
  describeError,
  FlameGpuUnavailableError,
  type Cpu4DFlameBackend,
  type FlameAccumBackend,
  type GpuBackendRequest,
  type GpuBackendRequest4,
} from "./flame-accum-backend";
import { FLAME_ACCUM_FLOOR_BUCKETS } from "./flame-accum-budget";
import type {
  FlameWorkerCommand,
  FlameWorkerDeps,
  FlameWorkerEvent,
} from "./flame-worker-protocol";
import type { FlameFrameSize, FlameWorkerScene } from "./flame-worker-scene";

export class FlameBackendSelection {
  private readonly emit: (event: FlameWorkerEvent) => void;
  private readonly accumulate: typeof accumulateFlame;
  /** Absent = CPU-only regardless of `gpuPreference` — see FlameWorkerDeps. */
  private readonly createGpuBackend?: (
    request: GpuBackendRequest,
  ) => Promise<FlameAccumBackend>;
  /** The 4D factory — same absent-means-CPU rule, for 4D sessions. */
  private readonly createGpuBackend4?: (
    request: GpuBackendRequest4,
  ) => Promise<FlameAccumBackend>;
  /** Diagnostic sink for GPU-fallback/failure messages — see FlameWorkerDeps. */
  private readonly log: (message: string) => void;
  /** Fallback budget for starts that don't carry one — see FlameWorkerDeps. */
  private readonly defaultMaxAccumBuckets: number;
  /** The budget the CURRENT session runs under: the `start` command's
   * device-aware value (see `flameAccumBudgetBuckets`), or the
   * fallback when the command carried none. */
  private maxAccumBuckets: number;
  /** Ratchets from `false` to `true` when this session gives up on WebGPU
   * for good — a context-level failure (no adapter, a compile error), or the
   * recovery ladder in {@link handleGpuFailure} exhausted — and never
   * resets. NOT set by an individual size/mid-render failure while the
   * ladder still has smaller supersamples (or the one device-loss retry)
   * left to try: measurements showed GPU allocation ceilings sit
   * far below reported limits AND move run-to-run with memory pressure, so
   * "failed once at this size" says nothing about smaller sizes. */
  private gpuFailed = false;
  /** GPU-only supersample ceiling, learned by {@link handleGpuFailure}'s
   * shrink-and-retry ladder: ratchets DOWN from the failing effective
   * supersample so the retry recomputes a smaller accumulation and stays ON
   * the GPU — the prescribed real fix for a refused allocation, where
   * dropping to CPU is not. Consulted by `computeEffectiveSupersample` only
   * while GPU is still eligible — once `gpuFailed` sets, the CPU fallback
   * recomputes WITHOUT this clamp and gets its full budgeted supersample
   * back. Session-lifetime, reset by `start`. */
  private gpuMaxSupersample = Infinity;
  /** Whether this session has already spent its ONE free full-size GPU
   * retry after a mid-render failure at supersample 1 (typically a lost
   * device — a driver reset or GPU-process crash — where a fresh
   * adapter/device often works again). One, not unlimited: a machine whose
   * GPU keeps dying mid-render should land on CPU, not oscillate. */
  private gpuLossRetried = false;
  /** True once a HARDWARE (non-fallback-adapter) GPU backend has run this
   * session — the device-loss retry refuses a `software` replacement when
   * this is set (see {@link FlameAccumBackend.software}: Chrome hands out
   * SwiftShader right after a GPU-process crash). */
  private hadHardwareGpu = false;
  /** From the `start` command (see its doc); `"off"` unless the main thread
   * explicitly opts in. Read fresh on every backend creation, so a `start`
   * with no `createGpuBackend` factory wired up
   * behaves identically regardless of what this says. */
  private gpuPreference: "auto" | "off" = "off";

  /** The effective (post-budget-clamp) supersample factor `histogram` was
   * created at — not necessarily the raw requested value; see
   * `clampSupersampleToBudget`. */
  effectiveSupersample = 1;
  /** Ratchets DOWN (never up) when an accumulation allocation actually fails
   * at some size — learned once per session: a device's real memory ceiling
   * doesn't improve mid-session, so retrying a size that just failed would
   * just fail again. An extra cap on top of clampSupersampleToBudget's own
   * proactive, estimate-based one. */
  private maxSafeSupersample = Infinity;
  private lastRequestedSupersample: number | undefined;
  /** The size the current accumulation runs at, set by {@link resize}. */
  private readonly size: FlameFrameSize = {
    width: 0,
    height: 0,
    accumWidth: 0,
    accumHeight: 0,
  };

  constructor(
    deps: FlameWorkerDeps,
    private readonly scene: FlameWorkerScene,
    /** Discard the current accumulation and start it again at the requested
     * supersample. */
    private readonly restart: () => void,
  ) {
    this.emit = deps.emit;
    this.accumulate = deps.accumulate ?? accumulateFlame;
    this.createGpuBackend = deps.createGpuBackend;
    this.createGpuBackend4 = deps.createGpuBackend4;
    this.log = deps.log ?? (() => {});
    this.defaultMaxAccumBuckets =
      deps.maxAccumBuckets ?? FLAME_ACCUM_FLOOR_BUCKETS;
    this.maxAccumBuckets = this.defaultMaxAccumBuckets;
  }

  /** A new session's policy: the command's sizes, budget and preference, with
   * nothing learned yet. The scene is already installed. */
  begin(cmd: Extract<FlameWorkerCommand, { type: "start" }>): void {
    this.size.width = cmd.width;
    this.size.height = cmd.height;
    this.maxSafeSupersample = Infinity; // a fresh session has no learned ceiling yet.
    this.gpuMaxSupersample = Infinity; // ...nor a learned GPU-size ceiling,
    this.gpuLossRetried = false; // ...nor a spent device-loss retry,
    this.hadHardwareGpu = false; // ...nor a hardware adapter sighting.
    this.maxAccumBuckets = cmd.maxAccumBuckets ?? this.defaultMaxAccumBuckets;
    this.gpuPreference = cmd.gpuPreference ?? "off";
    const overflow = this.scene.slotCapacityOverflow;
    if (overflow !== null && this.gpuAvailable()) {
      this.log(
        `Flame: variation list ${overflow.index} needs ${overflow.lanes} ` +
          `lanes and ${overflow.paramFloats} parameter floats, past the GPU ` +
          `slot's ${MAX_SLOT_LANES}/${MAX_SLOT_PARAM_FLOATS}; this document ` +
          `renders on CPU.`,
      );
    }
  }

  /** The supersample the user last asked for, which a restart asks for again. */
  get requestedSupersample(): number {
    return this.lastRequestedSupersample ?? this.effectiveSupersample;
  }

  /** Record a request that changes nothing about the running accumulation. */
  noteRequest(requested: number): void {
    this.lastRequestedSupersample = requested;
  }

  /** Size the next accumulation for `requested`; returns the effective
   * supersample. */
  resize(requested: number): number {
    const effective = this.computeEffectiveSupersample(requested);
    this.size.accumWidth = this.size.width * effective;
    this.size.accumHeight = this.size.height * effective;
    this.effectiveSupersample = effective;
    this.lastRequestedSupersample = requested;
    return effective;
  }

  /** A CPU histogram failed to allocate at this size: never ask for it again. */
  learnCpuCeiling(): void {
    this.maxSafeSupersample = this.effectiveSupersample - 1;
  }

  /** The `backend` event's reason when a CPU engine runs although GPU was
   * eligible but for this document. */
  cpuReason(created: FlameAccumBackend): { cpuReason?: "variation-lanes" } {
    return created.kind === "cpu" &&
      this.scene.slotCapacityOverflow !== null &&
      this.gpuAvailable()
      ? { cpuReason: "variation-lanes" as const }
      : {};
  }

  /**
   * Whether the NEXT backend creation will attempt GPU: the `start` opted
   * in, this session hasn't permanently given up on GPU, and the current
   * dimension actually has a factory wired up. Shared by `createBackend`
   * (which acts on it) and `computeEffectiveSupersample` (whose GPU-size
   * clamp must apply exactly when the GPU will be attempted — clamping a
   * CPU-only accumulation by a GPU ceiling would shrink it for no reason).
   * Chaos rows, shape emitters, and point-space tiling no longer affect this
   * choice because their WGSL twins consume the same worker-resolved inputs.
   */
  private gpuEligible(): boolean {
    return this.gpuAvailable() && this.scene.slotCapacityOverflow === null;
  }

  /** {@link gpuEligible} before the per-document slot-capacity check: the
   * session would try GPU for a document that fits. */
  private gpuAvailable(): boolean {
    return (
      this.gpuPreference === "auto" &&
      !this.gpuFailed &&
      (this.scene.is4D
        ? this.createGpuBackend4 !== undefined
        : this.createGpuBackend !== undefined)
    );
  }

  computeEffectiveSupersample(requested: number): number {
    const budgeted = clampSupersampleToBudget(
      this.size.width,
      this.size.height,
      requested,
      this.maxAccumBuckets,
    );
    // The GPU-learned ceiling applies only while a GPU backend is what this
    // accumulation will actually run on — once GPU is off the table
    // (`gpuFailed`), the CPU path gets its full budgeted supersample back.
    const gpuClamped = this.gpuEligible()
      ? Math.min(budgeted, this.gpuMaxSupersample)
      : budgeted;
    return Math.min(gpuClamped, this.maxSafeSupersample);
  }

  /**
   * Bring up a backend for the CURRENT accumulation: GPU first when
   * `gpuPreference` is `"auto"`, the session's dimension has a factory
   * wired up, and GPU hasn't already failed this session; CPU otherwise.
   * Dimension-aware: a 4D session tries `createGpuBackend4` and
   * falls back to {@link Cpu4DFlameBackend}, a 3D one tries
   * `createGpuBackend` and falls back to {@link CpuFlameBackend} — one
   * `gpuPreference`/`gpuFailed` discipline over both. Returns the CPU
   * backend DIRECTLY (not wrapped in a `Promise`) whenever GPU isn't
   * attempted — deliberately not declared `async` (which would implicitly
   * wrap every return in a `Promise`, promise-ifying even the all-CPU path
   * and defeating `runChunk`'s `isPromiseLike` guard at the one call site
   * that runs on EVERY first chunk of EVERY accumulation) — so `runChunk`
   * applies the exact same conditional-`await` pattern here as it does for
   * `accumulate`/`snapshot`. The actual GPU attempts (which DO need
   * `async`/`try`/`catch`) live in {@link createGpuBackendWithFallback} /
   * {@link createGpuBackend4WithFallback}.
   *
   * Reads the scene's own geometry rather than taking it as
   * parameters: it is only ever called synchronously from `runChunk`, after
   * `hasGeometry()` has confirmed the current dimension's fields are
   * populated — and if a restart lands while a (GPU) creation is in flight,
   * `runChunk`'s generation re-check destroys whatever comes back, so a
   * stale read can never be installed.
   */
  createBackend(): FlameAccumBackend | Promise<FlameAccumBackend | null> {
    if (this.gpuEligible()) {
      if (this.scene.is4D) {
        return this.createGpuBackend4WithFallback(this.createGpuBackend4!);
      }
      return this.createGpuBackendWithFallback(this.createGpuBackend!);
    }
    return this.scene.is4D ? this.makeCpu4DBackend() : this.makeCpuBackend();
  }

  /** Ratchet `gpuFailed`, log the failure, and emit `gpuUnavailable` ONCE (on
   * the false→true transition) so the main thread can annotate the CPU
   * fallback's backend note with WHY. Reached only through {@link handleGpuFailure},
   * which owns the retry ladder in front of this permanent ratchet. The
   * transition guard on the emit is purely defensive — once `gpuFailed` is set
   * no further GPU work runs this session, so no second site is ever reached —
   * but it keeps the "at most once per session" contract true by construction
   * rather than by that argument alone. */
  private failGpuBackendToCpu(
    logMessage: string,
    reason: "no-webgpu" | "error",
  ): void {
    if (!this.gpuFailed) this.emit({ type: "gpuUnavailable", reason });
    this.gpuFailed = true;
    this.log(logMessage);
  }

  /**
   * The one GPU-failure policy, shared by every failure site — the factory
   * catches below and `runChunk`'s mid-render catches. Decides
   * between the recovery ladder (stay on GPU at a smaller size, or one
   * fresh-device retry) and the permanent CPU ratchet, restarting the
   * accumulation whenever its effective size must change or the failed
   * backend had already been driving it (`site === "midrender"` — its
   * partial progress is unreadable). Returns what the caller should do:
   *
   * - `"restarted"`: a new generation owns the render (every ladder retry,
   *   every mid-render fallback, and any create-time fallback whose CPU
   *   supersample differs from the GPU-clamped one) — bail out through the
   *   standard stale-chunk dance. `startAccumulation` is called with
   *   `running` still true, so its `ensureRunning` no-ops and the caller's
   *   own `running = false; ensureRunning()` remains the SINGLE re-arm
   *   point, exactly like every other supersede in `runChunk`.
   * - `"cpu"`: permanent ratchet at create time with the accumulation size
   *   unchanged — continue THIS accumulation on a CPU backend.
   *
   * The ladder, concretely (all measurements from the flame
   * GPU-selection investigation, `docs/flame-gpu-selection-investigation.md`):
   * - {@link FlameGpuUnavailableError} → permanent, `"no-webgpu"` (no size
   *   or retry would help — the context simply has no WebGPU).
   * - Any other failure with effective supersample > 1 → learn
   *   `gpuMaxSupersample = effective - 1` and retry ON the GPU: reported
   *   limits overstate real, pressure-dependent allocator ceilings so badly
   *   (4 GiB reported vs ~1.5-2 GiB real on the measured Chrome/Iris Xe;
   *   1 GiB reported vs <1 GiB mappable on Firefox) that one step down
   *   almost always fits — and a GPU render at 1x beats a CPU render at 2x
   *   by an order of magnitude in the iterations that actually converge the
   *   image — the real fix a refused GPU allocation needs, where
   *   escalating to a second WebGPU host was tried and reverted (both
   *   hosts throw the same out-of-memory).
   * - At supersample 1, one `gpuLossRetried` full-size mid-render retry (a
   *   lost device — driver reset/GPU-process crash — usually comes back
   *   with a fresh adapter), then permanent `"error"`.
   */
  handleGpuFailure(
    e: unknown,
    site: "create" | "midrender",
    what: string,
  ): "restarted" | "cpu" {
    const err = describeError(e);
    if (e instanceof FlameGpuUnavailableError) {
      this.failGpuBackendToCpu(
        `Flame: ${what} failed, falling back to CPU (${err}).`,
        "no-webgpu",
      );
      return this.fallCpuDisposition(site);
    }
    if (this.effectiveSupersample > 1) {
      this.gpuMaxSupersample = this.effectiveSupersample - 1;
      this.log(
        `Flame: ${what} failed at ${this.effectiveSupersample}x supersample (${err}); ` +
          `retrying on the GPU at ${this.gpuMaxSupersample}x.`,
      );
      return this.restartAccumulation();
    }
    if (site === "midrender" && !this.gpuLossRetried) {
      this.gpuLossRetried = true;
      this.log(
        `Flame: ${what} failed mid-render (${err}); retrying once with a fresh GPU device.`,
      );
      return this.restartAccumulation();
    }
    this.failGpuBackendToCpu(
      `Flame: ${what} failed, falling back to CPU (${err}).`,
      "error",
    );
    return this.fallCpuDisposition(site);
  }

  /** Restart the accumulation in place under the current learned ceilings —
   * see {@link handleGpuFailure}'s `"restarted"` contract for the `running`
   * discipline this relies on. */
  private restartAccumulation(): "restarted" {
    this.restart();
    return "restarted";
  }

  /** How a PERMANENT (post-ratchet) CPU fallback proceeds. Mid-render: the
   * dead backend's progress is unreadable — always restart. Create-time:
   * continue this accumulation on CPU as-is, UNLESS dropping the GPU
   * eligibility changed the effective supersample (the GPU ladder had
   * clamped it below what the CPU's memory budget affords — a ratcheted
   * session no longer applies `gpuMaxSupersample`, see
   * `computeEffectiveSupersample`), in which case restart at the size the
   * CPU render actually deserves. */
  private fallCpuDisposition(
    site: "create" | "midrender",
  ): "restarted" | "cpu" {
    if (site === "midrender") return this.restartAccumulation();
    const cpuEffective = this.computeEffectiveSupersample(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
    if (cpuEffective !== this.effectiveSupersample) {
      return this.restartAccumulation();
    }
    return "cpu";
  }

  /** The genuinely-async half of {@link createBackend}'s 3D branch: try the
   * GPU factory, and on a throw/reject let {@link handleGpuFailure} decide —
   * retry at a smaller size (the accumulation restarts; `null` tells
   * `runChunk` this chunk is superseded) or fall back to CPU for this same
   * accumulation. Takes `gpuFactory` as a parameter, already known
   * non-`undefined` by the caller, rather than re-reading
   * `this.createGpuBackend` and asserting it non-null here. */
  private async createGpuBackendWithFallback(
    gpuFactory: (request: GpuBackendRequest) => Promise<FlameAccumBackend>,
  ): Promise<FlameAccumBackend | null> {
    let backend: FlameAccumBackend;
    try {
      backend = await gpuFactory(this.buildGpuBackendRequest());
    } catch (e) {
      if (
        this.handleGpuFailure(e, "create", "GPU backend creation") === "cpu"
      ) {
        return this.makeCpuBackend();
      }
      return null;
    }
    switch (this.vetGpuBackend(backend)) {
      case "ok":
        return backend;
      case "cpu":
        return this.makeCpuBackend();
      case "restarted":
        return null;
    }
  }

  /** The 4D twin of {@link createGpuBackendWithFallback} — same
   * policy, `Cpu4DFlameBackend` as the CPU fallback. */
  private async createGpuBackend4WithFallback(
    gpuFactory4: (request: GpuBackendRequest4) => Promise<FlameAccumBackend>,
  ): Promise<FlameAccumBackend | null> {
    let backend: FlameAccumBackend;
    try {
      backend = await gpuFactory4(this.buildGpuBackendRequest4());
    } catch (e) {
      if (
        this.handleGpuFailure(e, "create", "GPU backend creation") === "cpu"
      ) {
        return this.makeCpu4DBackend();
      }
      return null;
    }
    switch (this.vetGpuBackend(backend)) {
      case "ok":
        return backend;
      case "cpu":
        return this.makeCpu4DBackend();
      case "restarted":
        return null;
    }
  }

  /**
   * Post-create vetting shared by both factories: refuse a SOFTWARE
   * (fallback-adapter) backend when this session has already run on real
   * hardware — the shape Chrome produces right after a GPU-process crash
   * (the device-loss retry's fresh `requestAdapter()` silently hands back
   * SwiftShader; see {@link FlameAccumBackend.software}) — rather than
   * silently continuing 10-100x slower. Refusal is the PERMANENT ratchet
   * (not the ladder — a smaller supersample would still be SwiftShader), so
   * it routes through {@link fallCpuDisposition} like any other permanent
   * fallback. First-time software adapters pass: a machine whose ONLY
   * WebGPU is software (SwiftShader-backed CI, some VMs) still gets the
   * parallel backend, clearly labeled by the factory. Also the one place
   * `hadHardwareGpu` is learned.
   */
  private vetGpuBackend(
    backend: FlameAccumBackend,
  ): "ok" | "restarted" | "cpu" {
    if (backend.software === true && this.hadHardwareGpu) {
      backend.destroy();
      this.failGpuBackendToCpu(
        "Flame: fresh GPU adapter is a software fallback (hardware adapter lost); falling back to CPU.",
        "error",
      );
      return this.fallCpuDisposition("create");
    }
    if (backend.kind === "gpu" && backend.software !== true) {
      this.hadHardwareGpu = true;
    }
    return "ok";
  }

  private makeCpuBackend(): FlameAccumBackend {
    return this.scene.makeCpuBackend(this.accumulate, this.size);
  }

  private makeCpu4DBackend(): Cpu4DFlameBackend {
    return this.scene.makeCpu4DBackend(this.size);
  }

  private buildGpuBackendRequest(): GpuBackendRequest {
    return this.scene.buildGpuBackendRequest(this.size);
  }

  private buildGpuBackendRequest4(): GpuBackendRequest4 {
    return this.scene.buildGpuBackendRequest4(this.size);
  }
}
