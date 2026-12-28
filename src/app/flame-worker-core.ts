/**
 * The flame render's Web Worker session state machine: supersampled
 * accumulation, the proactive + reactive OOM guard, throttled downsample, a
 * finished-frame adaptive density-estimation blur, and live
 * tone-map/estimate re-application all run here, off the main thread.
 * `flame-worker.ts` is the thin `self.onmessage`/`postMessage` glue
 * that wires a {@link FlameWorkerSession} to the real worker globals; this
 * module touches none of them directly (no `self`, `postMessage`,
 * `performance`, `setTimeout`), which is what makes it plain-Vitest testable
 * with an injected {@link FlameWorkerDeps} instead of a real Worker.
 *
 * Transport comes in two flavors. The upgrade is a
 * **SharedArrayBuffer-backed display histogram**: when the page is
 * cross-origin isolated (COOP/COEP — natively from the dev server's headers,
 * or injected by the service worker in `sw/sw.ts` on hosts like GitHub Pages
 * that can't send them), the main thread passes two SAB-backed
 * display-resolution frame slots in the `start` command; this session
 * downsamples into them alternately (a double buffer, so the slot the main
 * thread last read is never the one being overwritten) and each update
 * crosses as a scalars-only `sharedFrame` notification — the main thread
 * tone-maps straight out of the live shared buckets, which is also what
 * makes exposure/gamma/vibrancy changes land instantly there with no worker
 * round trip. The notification postMessage doubles as the memory-visibility
 * edge for the bucket writes (message delivery happens-after them), so no
 * Atomics are involved. The **fallback** is the worker's original
 * postMessage TRANSFER: without isolation (SAB is unavailable there at all)
 * the session keeps every histogram to itself and hands the main thread an
 * already-downsampled-and-tone-mapped display-resolution RGBA image per
 * update. Either way the big supersampled accumulator never leaves the
 * worker.
 *
 * Accumulation itself runs through a pluggable {@link FlameAccumBackend}:
 * CPU by default, or — when the `start` command's `gpuPreference` opts in
 * and the real worker wires up a `createGpuBackend` factory — a WebGPU
 * accumulator (`flame-gpu.ts`), which `runChunk` drives through the exact
 * same chunk/redisplay loop. A GPU failure runs through
 * {@link handleGpuFailure}'s recovery ladder — retry ON the GPU at a
 * smaller supersample, one fresh-device retry — before the permanent
 * once-per-session CPU fallback (`gpuFailed`). See that interface's doc for
 * the seam's contract.
 */
import { surfaceBalloonBall } from "../fractal/balloon-ball";
import {
  accumulateFlame,
  clampSupersampleToBudget,
  createAdaptiveDownsampleJob,
  createFlameHistogram,
  downsampleFlame,
  tonemapFlame,
  viewFlameHistogram,
  DEFAULT_GAMMA_THRESHOLD,
} from "../fractal/flame";
import type {
  DensityEstimatorParams,
  FlameBalloonEcho,
  FlameHistogram,
  Mat4,
  TonemapParams,
} from "../fractal/flame";
import {
  BALLOON_RHO_MARGIN,
  buildBalloonFromBall,
} from "../fractal/balloon-de";
import { symmetryIsNonFlat } from "../fractal/affine4";
import { prepareChaosGame } from "../fractal/chaos-game";
import type { PreparedChaosGame } from "../fractal/chaos-game";
import { prepareChaosGame4 } from "../fractal/chaos-game-4d";
import type { PreparedChaosGame4 } from "../fractal/chaos-game-4d";
import { accumulateFlame4 } from "../fractal/flame-4d";
import {
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  findSlotCapacityOverflow,
} from "../fractal/flame-gpu";
import type { SlotCapacityOverflow } from "../fractal/flame-gpu";
import {
  buildColorModeLUT,
  fourDColorNeedsAttribute,
  sameFourDRenderColorInputs,
  transformColors,
  UNIFORM_POINT_COLOR,
  W_SIDE_PALETTES,
} from "../fractal/color";
import type {
  FourDRenderColor,
  PositionAxisColors,
  RenderColorInputs,
} from "../fractal/color";
import {
  composeFlameProjection4,
  composeRotorProjection4,
  projectedOrigin4,
} from "../fractal/project4";
import type { FourDView, RotorProjection4 } from "../fractal/project4";
import { buildPaletteLUT } from "../fractal/palette";
import type { FlameLook } from "../fractal/flame-look-morph";
import type { PaletteSpec } from "../fractal/palette";
import { mulberry32 } from "../fractal/rng";
import type { Rng } from "../fractal/rng";
import type { FlameTilingOutcome } from "./point-tiling-outcome";
import { resolvePointTilingSession } from "../fractal/point-tiling-session";
import type { PointTilingPlan } from "../fractal/point-tiling";
import type { TilingSpec } from "../fractal/tiling";
import {
  hasMeshAsset,
  installCustomMeshAsset,
  installSerializedCustomMeshAsset,
  prepareSerializedCustomMeshAsset,
  type SerializedPreparedMeshAsset,
} from "../fractal/mesh-shapes";
import { FlamePerfMeter } from "./flame-perf";
import { wSupport } from "./rotor4";
import {
  sameFourDWorkerView,
  sameFourDWorkerSpatialView,
  sameProjection,
  type FourDWorkerView,
} from "./four-d-worker-view";
import type {
  FourDColorMode,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  SymmetryPlane,
  Transform,
  Transform4,
  Vec3,
  Vec4,
} from "../fractal/types";
import { MAX_CUSTOM_MESHES_PER_SCENE } from "../fractal/custom-mesh";

// ---------------------------------------------------------------------------
// Protocol
// ---------------------------------------------------------------------------

function sameMeshSource(
  left: SerializedPreparedMeshAsset,
  right: SerializedPreparedMeshAsset,
): boolean {
  return (
    left.vertices instanceof Float64Array &&
    right.vertices instanceof Float64Array &&
    left.triangles instanceof Uint32Array &&
    right.triangles instanceof Uint32Array &&
    left.vertices.length === right.vertices.length &&
    left.triangles.length === right.triangles.length &&
    left.vertices.every((value, index) =>
      Object.is(value, right.vertices[index]),
    ) &&
    left.triangles.every((value, index) => value === right.triangles[index])
  );
}

function installStartMeshAssets(
  wires: readonly SerializedPreparedMeshAsset[] = [],
): void {
  if (wires.length > MAX_CUSTOM_MESHES_PER_SCENE) {
    throw new RangeError("too many custom mesh sources in start command");
  }
  for (let index = 0; index < wires.length; index += 1) {
    for (let earlier = 0; earlier < index; earlier += 1) {
      if (
        wires[earlier].id === wires[index].id &&
        !sameMeshSource(wires[earlier], wires[index])
      ) {
        throw new RangeError("serialized mesh conflicts within start command");
      }
    }
  }
  for (const wire of wires) {
    if (hasMeshAsset(wire.id)) installSerializedCustomMeshAsset(wire);
  }
  const stagedIds = new Set<string>();
  const staged = [];
  for (const wire of wires) {
    if (hasMeshAsset(wire.id) || stagedIds.has(wire.id)) continue;
    staged.push(prepareSerializedCustomMeshAsset(wire));
    stagedIds.add(wire.id);
  }
  for (const asset of staged) installCustomMeshAsset(asset);
}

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
      /** Row-major camera projection*view — see `flame.ts`'s `Mat4` doc. */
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
       * via {@link flameAccumBudgetBuckets} — the device signals it reads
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
       * (see `handleGpuFailure`).
       */
      fourD?: {
        /** The 4D transform set — see `chaos-game-4d.ts`'s `PreparedChaosGame4`. */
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
       * Emitted synchronously, right where {@link FlameWorkerSession}'s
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
       * failure-recovery ladder (see {@link handleGpuFailure}: supersample
       * shrink-and-retry, the one device-loss retry) is exhausted or the
       * failure class rules retrying out — right as the session ratchets
       * `gpuFailed` and falls back to CPU for the rest of its life. At most
       * once per session: `gpuFailed` ratchets once, and once set no further
       * GPU work runs, so no later failure can re-emit (every failure site
       * routes through {@link failGpuBackendToCpu}, which emits only on the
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
       * {@link FLAME_REDISPLAY_INTERVAL_MS} of measured wall time — the same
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
  /** Defaults to {@link FLAME_ESTIMATE_BAND_WORK}; overridable so a test can
   * force a multi-band finished-frame density estimate (and thus progress
   * events, throttling and mid-pass supersession) with a tiny fixture
   * instead of needing a real multi-second pass. */
  estimateBandWork?: number;
  /**
   * Async factory for the WebGPU accumulation backend, tried when
   * a `start`/restart's `gpuPreference` is `"auto"`. Absent
   * means CPU-only, unconditionally, regardless of `gpuPreference`: this
   * factory's presence, not the preference field, is what actually gates
   * the attempt. Rejection is non-fatal: {@link handleGpuFailure} decides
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

// ---------------------------------------------------------------------------
// Tuning constants for the accumulation loop's chunk size and redisplay
// cadence: unaffected by which thread runs the loop, since neither depends
// on that.
// ---------------------------------------------------------------------------

/** Iterations per accumulation chunk; self-tunes toward FLAME_FRAME_BUDGET_MS. */
const FLAME_CHUNK_INITIAL = 1_000_000;
const FLAME_CHUNK_MIN = 100_000;
const FLAME_CHUNK_MAX = 20_000_000;
/** Target wall-clock time per accumulation chunk — keeps chunks short enough
 * that a `setSupersample`/`setExposure`/etc. command is picked up promptly
 * (the worker only checks for a new command between scheduled chunks). */
const FLAME_FRAME_BUDGET_MS = 8;

/**
 * GPU counterparts of the CPU chunk-size constants above — used by
 * `adaptChunkSize`/`startAccumulation` whenever the CURRENT backend's `kind`
 * is `"gpu"`. An order of magnitude (or more) bigger than the CPU numbers
 * because a GPU dispatch's iteration rate is itself orders of magnitude
 * higher, so a CPU-sized chunk would be gone in a fraction of a millisecond
 * — all overhead, no useful work.
 */
const FLAME_GPU_CHUNK_INITIAL = 8_000_000;
const FLAME_GPU_CHUNK_MIN = 262_144;
const FLAME_GPU_CHUNK_MAX = 536_870_912;
/**
 * Target wall-clock time per GPU accumulation chunk — much larger than
 * {@link FLAME_FRAME_BUDGET_MS}. A GPU chunk's fixed JS/submit overhead
 * (building the bind group, `queue.submit`, the dispatch bookkeeping) is
 * roughly 1-2 ms REGARDLESS of how many iterations the chunk covers, so
 * chasing the CPU's 8 ms target would tax throughput by ~20% just servicing
 * that fixed cost every chunk; 24 ms keeps the tax to roughly 4-8% while
 * still picking up a live command ~40 times a second — plenty responsive
 * (see `FLAME_FRAME_BUDGET_MS`'s doc for why that cadence matters). The MAX
 * above is sized so even a single chunk on a very fast (~10 G
 * iterations/second) discrete GPU comfortably fits within this budget with
 * room to spare, rather than needing a second dispatch mid-budget.
 */
const FLAME_GPU_FRAME_BUDGET_MS = 24;

/** Fixed reconstruction-filter radius (display pixels) `downsampleFlame` blurs
 * PROGRESSIVE (not-yet-finished) frames with in `runChunk` — see its doc for
 * why fixed rather than density-adaptive. The finished frame instead gets
 * `adaptiveDownsampleFlame`, which has no equivalent fixed-radius
 * constant since its whole point is a radius computed per cell. Exported
 * so `GpuBackendRequest`'s `progressiveFilterRadius` and the
 * gpu-bench agreement harness both read the SAME value rather than each
 * re-declaring their own copy that could silently drift from this one. */
export const FLAME_FILTER_RADIUS = 0.4;
/** Minimum time between downsample + tone-map + transfer refreshes while
 * actively accumulating. Accumulation itself still runs every scheduled
 * chunk; only the pricier, unchunked progressive downsample pass is
 * throttled. The finished-frame adaptive pass (banded, see
 * {@link FLAME_ESTIMATE_BAND_WORK}) reuses this same interval as its
 * `estimateProgress` event cadence. */
const FLAME_REDISPLAY_INTERVAL_MS = 150;

/**
 * Work budget per scheduled band of the finished-frame adaptive
 * density-estimation pass — `AdaptiveDownsampleJob.run`'s `workBudget`, in
 * the pass's own tap units. Sized so one band is roughly a tenth of a second
 * at the pass's measured throughput (~2-3e8 taps/s; figures in
 * `docs/architecture.md`'s flame section): long enough that the scheduler's
 * per-yield overhead stays a small tax, short enough that a live estimator
 * edit or a restart is picked up within a band. Overridable per session via
 * `FlameWorkerDeps.estimateBandWork` so tests can force multi-band passes
 * cheaply.
 */
const FLAME_ESTIMATE_BAND_WORK = 30_000_000;

/** Bytes per accumulation bucket: one Float64 `hits` + three Float64 `sumRGB`. */
const BYTES_PER_ACCUM_BUCKET = 32;
const MIB = 1024 * 1024;
/**
 * Phone-safe floor (and no-better-information default) for one accumulation
 * histogram's `hits` + `sumRGB` combined. 300 MiB is chosen to comfortably
 * survive on a memory-constrained phone (this app is explicitly served to
 * phones), where over-committing doesn't fail politely: mobile OSes kill the
 * whole tab before an allocation ever throws, so `runChunk`'s reactive
 * accumulate try/catch never gets a say. Desktops, whose failure mode is a
 * catchable allocation error (or, worst case, swap), get a larger budget via
 * {@link flameAccumBudgetBuckets}.
 */
const FLAME_ACCUM_FLOOR_BYTES = 300 * MIB;
const FLAME_ACCUM_FLOOR_BUCKETS = Math.floor(
  FLAME_ACCUM_FLOOR_BYTES / BYTES_PER_ACCUM_BUCKET,
);
/** Desktop budget scale: accumulation bytes allowed per GiB of *reported*
 * device memory. 320 MiB/GiB lands an 8-GiB report exactly on the ceiling. */
const FLAME_ACCUM_BYTES_PER_GIB = 320 * MIB;
/**
 * Desktop budget ceiling. 2.5 GiB covers the worst realistic ask — 3×
 * supersample of a 4K drawing buffer is ~2.23 GiB — while staying a modest
 * slice of any machine `navigator.deviceMemory` reports as 8 GiB (its cap,
 * meaning "8 or more"). Well under every engine's per-TypedArray limit.
 */
const FLAME_ACCUM_MAX_BYTES = 2560 * MIB;

/**
 * The accumulation-memory budget (in buckets — see
 * {@link BYTES_PER_ACCUM_BUCKET}) for the device we're actually running on,
 * from the two signals only the MAIN thread can read; it computes this and
 * ships the result in the `start` command. Before this, the budget
 * was a flat 300 MiB sized for phones, which on any display larger than
 * ~1920×1280 device pixels clamped supersampling to 1× no matter how much
 * RAM the machine had — a 64 GB desktop with a 1440p/4K monitor was capped
 * *harder* than a 1080p laptop.
 *
 * - `coarsePointer` (from `matchMedia("(pointer: coarse)")`) marks
 *   phone/tablet-class devices: they keep the flat floor, and their
 *   `deviceMemory` is deliberately IGNORED — flagship phones report the
 *   capped maximum of 8 despite being exactly the devices the conservative
 *   floor exists for (see {@link FLAME_ACCUM_FLOOR_BYTES}).
 * - `deviceMemoryGiB` (`navigator.deviceMemory`: Chromium-only, quantized,
 *   capped at 8) scales the desktop budget. Where it's unavailable
 *   (Firefox/Safari) a fine-pointer device is assumed desktop-class (8):
 *   optimistic, but desktops fail catchably, and a genuinely weaker machine
 *   is still protected by `runChunk`'s reactive OOM fallback plus the
 *   session's learned {@link maxSafeSupersample} ceiling.
 */
export function flameAccumBudgetBuckets(
  deviceMemoryGiB: number | undefined,
  coarsePointer: boolean,
): number {
  if (coarsePointer) return FLAME_ACCUM_FLOOR_BUCKETS;
  const bytes = (deviceMemoryGiB ?? 8) * FLAME_ACCUM_BYTES_PER_GIB;
  const clamped = Math.min(
    FLAME_ACCUM_MAX_BYTES,
    Math.max(FLAME_ACCUM_FLOOR_BYTES, bytes),
  );
  return Math.floor(clamped / BYTES_PER_ACCUM_BUCKET);
}

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Accumulation backend seam
// ---------------------------------------------------------------------------

/**
 * A GPU backend-factory failure caused by the ACCUMULATION SIZE — the
 * histogram (or its staging twin) exceeds a device limit, or its allocation
 * was refused by the browser's allocator (a scoped out-of-memory error at
 * create time). Thrown by `flame-gpu-backend.ts`'s factories; defined HERE,
 * next to the seam those factories implement, so the session can classify
 * failures by `instanceof` without importing the WebGPU-touching module
 * (which imports this one — the classes living there would be a cycle).
 *
 * The session treats this class as RETRYABLE AT A SMALLER SIZE (the
 * supersample ladder): the same GPU that refuses a `w*ss × h*ss` histogram
 * almost always accepts `ss-1` — measured ceilings sit far below reported
 * limits and even move run-to-run with memory pressure, so "this size
 * failed" carries no information about smaller sizes.
 */
export class FlameGpuSizeError extends Error {}

/**
 * WebGPU is not usable in the calling CONTEXT at all: `navigator.gpu` is
 * missing or `requestAdapter()` returned null. Same placement rationale as
 * {@link FlameGpuSizeError}. The session treats this as permanent for the
 * session (no size would help) and reports it as `reason: "no-webgpu"` on
 * the `gpuUnavailable` event.
 */
export class FlameGpuUnavailableError extends Error {}

/**
 * A GPU backend's adaptive-display pass stopped because its `onBand`
 * callback answered "superseded" — the session must DROP it silently,
 * never fall back to the CPU job: a newer pass (or a resumed accumulation)
 * already owns the display slot and the frame, and re-running the CPU job
 * here would fight it. Defined next to the seam that documents the
 * contract, like the two GPU error classes above.
 */
export class FlameGpuAdaptiveAbortError extends Error {}

/**
 * One accumulation run's engine — the seam a WebGPU accumulator
 * (`flame-gpu.ts`) plugs into alongside the CPU implementation below. The
 * session (`runChunk`) drives whichever backend is current in chunks and
 * snapshots it on the redisplay cadence; nothing outside this interface
 * (and `createBackend`, which chooses an implementation) knows which engine
 * is actually running.
 *
 * `accumulate`/`snapshot` return a plain value OR a `Promise` of one quite
 * deliberately, not always a `Promise` — see `runChunk`'s `isPromiseLike`
 * guard. The CPU backend below returns synchronously, and `runChunk` only
 * evaluates an `await` when the returned value is ACTUALLY a promise, so a
 * CPU-only accumulation never yields to the microtask queue: it runs one
 * chunk start-to-finish (accumulate, maybe snapshot, maybe schedule the
 * next chunk) in the same synchronous stretch it always has, which is what
 * keeps it byte-identical to before this seam existed and keeps it
 * drivable by a plain synchronous `while` loop (see
 * flame-worker-core.test.ts's `stepScheduler`).
 */
export interface FlameAccumBackend {
  readonly kind: "cpu" | "gpu";
  /**
   * Advance ~`iterations` more steps; returns (or resolves to) the count
   * ACTUALLY retired. The CPU backend retires exactly `iterations`; a GPU
   * backend may retire more (rounding up to its dispatch granularity) but
   * never less — `runChunk` accumulates whatever comes back into
   * `iterationsDone`, so a render can finish slightly ABOVE its budget.
   * May throw/reject; the session owns recovery (see `runChunk`'s catch).
   */
  accumulate(iterations: number): number | Promise<number>;
  /**
   * Everything accumulated so far, as a {@link FlameHistogram}. The CPU
   * backend returns its live accumulator object — the exact same object
   * every call, zero conversion cost. A GPU backend reads its device buffers
   * back and converts them into one. Called only on the redisplay cadence
   * (`runChunk`'s `due` branch) or once more at finish — never per chunk —
   * since a GPU readback is comparatively expensive. May throw/reject (a GPU
   * readback can fail on its own — e.g. a device lost between a successful
   * `accumulate` and this call — independently of `accumulate` ever
   * failing); the session owns recovery, with the same GPU-fallback/CPU-
   * error shape as `accumulate`'s (see `runChunk`'s `due` branch).
   */
  snapshot(): FlameHistogram | Promise<FlameHistogram>;
  /**
   * OPTIONAL: a progressive-display-resolution downsample WITHOUT a
   * full-histogram readback — a GPU backend runs its downsample compute
   * kernel over the resident accumulation buffer and reads back only a
   * `displayWidth x displayHeight` histogram, instead of `snapshot()`'s full
   * `width x height` one followed by a CPU `downsampleFlame` pass. Display
   * dimensions and filter radius are baked in at backend-creation time (see
   * `GpuBackendRequest`'s `displayWidth`/`displayHeight`/
   * `progressiveFilterRadius`); the caller passes an `out` histogram with
   * EXACTLY those dimensions (one of `runChunk`'s `displaySlots`), and every
   * bucket is unconditionally overwritten (the same dirty-reuse contract as
   * `downsampleFlame`'s own `out`). The CPU backend does NOT implement this
   * — its live accumulator IS already display-cheap to downsample on the
   * main-thread-adjacent worker, so there is no readback to avoid. When
   * present, `runChunk`'s due branch prefers this over `snapshot()` for every
   * NOT-yet-finished redisplay tick; the finished frame always calls
   * `snapshot()` regardless (see that method's doc and `runChunk`'s own).
   */
  snapshotDisplay?(
    out: FlameHistogram,
  ): FlameHistogram | Promise<FlameHistogram>;
  /**
   * OPTIONAL: the finished-frame adaptive density-estimate pass, run on the
   * device over the RESIDENT accumulation histogram instead of the CPU
   * job `createAdaptiveDownsampleJob`. A GPU backend implements this (the
   * CPU backend does NOT — its live accumulator is already display-cheap to
   * process locally, and `flame-adaptive.ts`'s banded job is both the oracle and the
   * fallback); `beginAdaptiveRebuild` prefers it whenever it exists and
   * falls back to the CPU job — into the SAME `out` slot — on any non-abort
   * throw or rejection, so a GPU failure can never leave a half-written
   * display.
   *
   * `out` is a display-slot histogram at the backend's own
   * `displayWidth`/`displayHeight`, unconditionally overwritten exactly like
   * `snapshotDisplay`'s; `hist` is the full-resolution snapshot the caller
   * already holds (the class mapping is resolved from it CPU-side — see
   * `flame-gpu.ts`'s adaptive section). `params` are the LIVE estimator
   * params, re-read per call: this is the pass a finished-frame estimator
   * edit re-runs.
   *
   * `onBand(done, total)` is called after every completed row band with
   * cumulative whole-number work units (`adaptiveGatherWork` over each
   * cell's full in-bounds footprint) and the pass's fixed total; returning
   * `false` makes the backend throw {@link FlameGpuAdaptiveAbortError} and
   * leave `out` untouched — the session's supersession check between bands,
   * which is what lets a live edit or an accumulation restart abandon an
   * in-flight pass cleanly.
   */
  adaptiveDisplay?(
    hist: FlameHistogram,
    params: DensityEstimatorParams,
    out: FlameHistogram,
    onBand?: (done: number, total: number) => boolean,
  ): FlameHistogram | Promise<FlameHistogram>;
  /** Release any resources this backend holds (GPU buffers/pipelines). A
   * no-op for the CPU backend. Idempotent — safe to call more than once
   * (e.g. a generation hand-off destroying an already-orphaned backend). */
  destroy(): void;
  /** Adapter/device label the backend factory discovered (e.g. a
   * `GPUAdapterInfo` description) — surfaced verbatim in the `"backend"`
   * event for the UI to display. `undefined` for the CPU backend, and for
   * any GPU backend that has no better label to offer. */
  readonly adapterLabel?: string;
  /**
   * True when this GPU backend runs on a FALLBACK (software) adapter —
   * SwiftShader-class, not real hardware. Chrome hands exactly that out
   * right after a GPU-process crash (measured: the crashed
   * hardware gets blocklisted for a while and `requestAdapter()` silently
   * succeeds with `google/swiftshader`), so the session's device-loss retry
   * checks this to avoid trading a hardware backend for a 10-100x slower
   * software one without saying so. Absent/`undefined` on the CPU backend.
   */
  readonly software?: boolean;
}

/**
 * Everything a `createGpuBackend` factory needs to stand up one
 * accumulation's worth of GPU state — the GPU counterpart of the fields the
 * CPU backend reads off the session directly (it doesn't need a request
 * object; it closes over the session's own fields instead, since it never
 * crosses an async boundary before its first use).
 */
export interface GpuBackendRequest {
  /** The raw (un-rotated, un-symmetried) transform list — see
   * `FlameWorkerSession.baseTransforms`. */
  transforms: Transform[];
  finalTransform: Transform | null;
  /** Kaleidoscope symmetry — see `chaos-game.ts`'s `prepareChaosGame`. */
  order: number;
  plane: SymmetryPlane;
  /** The rotated copies' crossfade strength (`SymmetryParams.blend`),
   * absent for the full kaleidoscope — the same value the CPU oracle's
   * prepare received. */
  blend?: number;
  /** Structural-coloring palette; `"legacy"` = per-transform hue, and it
   * may also be a self-contained `CustomPalette` payload. */
  palette: PaletteSpec;
  projection: Mat4;
  /** Same optional echo object the CPU accumulator receives. */
  echo?: FlameBalloonEcho;
  /** Independent balloon LUT, or absent for exact primary-color inherit. */
  echoColorLUT?: Float32Array;
  /** The scheduled-hybrid post-word block the session retained from its
   * start command — `packGpuSystem` appends B's affine slots and the kernel
   * runs the plot-time post-word; absent/`null` is byte-identical. */
  schedule?: HybridSchedule | null;
  /** The session's depth lift (`depth-lift.ts`), shared with the CPU
   * oracle's `prepareChaosGame`. Absent/null is the classic path. */
  depthLift?: DepthLift | null;
  /** Worker-resolved point-space tiling plan for this accumulation. `null`/
   * absent preserves the historical one-attractor kernel path. */
  pointTilingPlan?: PointTilingPlan | null;
  /** ACCUMULATION resolution (display size x effective supersample) — NOT
   * the display resolution `start.width`/`height` carry. */
  width: number;
  height: number;
  /**
   * Deterministic per-restart seed, drawn from the session's own (already
   * `start`-seeded) `Rng` at backend-creation time — so it is fully
   * determined by the `start` command's seed, yet distinct for every
   * restart within the session, mirroring how the CPU path's continuing
   * `rng` instance makes each restart's orbit stream distinct too.
   */
  seed: number;
  /**
   * DISPLAY resolution (the session's fixed `width`/`height` — NOT
   * `width`/`height` above, which are the accumulation size) and the fixed
   * reconstruction-filter radius progressive redisplays blur with — sizes
   * and parameterizes a `snapshotDisplay`-capable backend's downsample
   * pipeline at creation time, once per accumulation.
   */
  displayWidth: number;
  displayHeight: number;
  progressiveFilterRadius: number;
}

/**
 * Everything a `createGpuBackend4` factory needs to stand up one 4D
 * accumulation's worth of GPU state — the 4D twin of
 * {@link GpuBackendRequest}, carrying exactly what `flame-gpu-4d.ts`'s
 * packers consume. `projection`, `view`, and `color` are the SAME objects
 * the CPU oracle (`accumulateFlame4`, via `Cpu4DFlameBackend`) takes, so
 * the two engines cannot disagree on what is being rendered. There is no
 * `palette`: its dispatch is already resolved into `color` by the session's
 * own `buildFourDColor`.
 */
export interface GpuBackendRequest4 {
  /** The raw (un-rotated, un-symmetried) 4D transform set — see
   * `FlameWorkerSession.baseTransforms4`. */
  transforms4: Transform4[];
  finalTransform4: Transform4 | null;
  /** Kaleidoscope symmetry — see `chaos-game-4d.ts`'s
   * `prepareChaosGame4`. Flattened exactly like {@link GpuBackendRequest}'s
   * `order`/`plane`, plus the `twist` only a 4D rotation can carry. */
  order: number;
  plane: SymmetryPlane;
  twist: number;
  /** See {@link GpuBackendRequest}'s own `blend`. */
  blend?: number;
  /** The 20-coefficient composed rotor+camera affine (`project4.ts`'s
   * `composeFlameProjection4`), row-major 4x5 — the same array
   * `accumulateFlame4` takes. */
  projection: Float64Array;
  /** Separate reduction and camera maps needed for project-then-invert. */
  rotorProjection?: RotorProjection4;
  cameraProjection?: Mat4;
  /** Same optional echo object the CPU 4D accumulator receives. */
  echo?: FlameBalloonEcho;
  /** Independent balloon LUT, or absent for exact primary-color inherit. */
  echoColorLUT?: Float32Array;
  /** The scheduled-hybrid post-word block, in the DOCUMENT's flat 3D form —
   * `packGpuSystem4` lifts it exactly as `prepareSchedule4` lifts the CPU
   * oracle's; absent/`null` is byte-identical. */
  schedule?: HybridSchedule | null;
  /** The session's depth lift (`depth-lift.ts`), both amounts — shared
   * with the CPU oracle's `prepareChaosGame4`. */
  depthLift?: DepthLift | null;
  /** Worker-resolved 4D point-space tiling plan. `null`/absent preserves the
   * historical one-attractor kernel path. */
  pointTilingPlan?: PointTilingPlan | null;
  /** The current accumulation's 4D view (signed-w normalization + soft slice) — see
   * `project4.ts`'s `FourDView`. */
  view: FourDView;
  /** The session's built {@link FourDRenderColor} — see `buildFourDColor`. */
  color: FourDRenderColor;
  /** ACCUMULATION resolution (display size x effective supersample). */
  width: number;
  height: number;
  /** Deterministic per-restart seed — same contract as
   * {@link GpuBackendRequest.seed}. */
  seed: number;
  /** Display resolution + progressive filter radius — same contract
   * as {@link GpuBackendRequest}'s fields of the same names. */
  displayWidth: number;
  displayHeight: number;
  progressiveFilterRadius: number;
}

/**
 * Resolves `value` immediately if it is already a plain value, or `await`s
 * it if it is genuinely a promise — see {@link FlameAccumBackend}'s doc for
 * why this distinction (rather than an unconditional `await`) is load-
 * bearing: an `async` function's `await` ALWAYS defers to the microtask
 * queue, even for a non-thenable operand, so unconditionally writing `await
 * backend.accumulate(n)` would make every CPU chunk yield once — breaking a
 * synchronous `while` loop's ability to drive a render to completion (its
 * next iteration would find nothing queued yet, since the scheduled
 * continuation is still sitting in the microtask queue). Guarding the
 * `await` so it is only ever textually evaluated for an actual thenable
 * keeps a CPU-only `runChunk` fully synchronous end-to-end, exactly as
 * before this backend seam existed.
 */
function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Promise<T>).then === "function"
  );
}

/**
 * The CPU accumulation backend: wraps today's exact `accumulateFlame` call
 * behind {@link FlameAccumBackend} so the session can drive either engine
 * through one seam. Holds the one thing that makes a chunked render
 * resumable — its own {@link FlameHistogram}, `null` until the first
 * `accumulate` call — plus everything `accumulateFlame` needs that doesn't
 * change chunk to chunk (the prepared geometry, camera, dimensions,
 * palette/colorLUT, and the session's SHARED `Rng` instance: threading the
 * very same live `rng` through every chunk, rather than each backend owning
 * a copy, is what makes a chunked render produce the identical orbit a
 * single unchunked call would).
 */
class CpuFlameBackend implements FlameAccumBackend {
  readonly kind = "cpu" as const;
  private histogram: FlameHistogram | null = null;

  constructor(
    private readonly accumulateFn: typeof accumulateFlame,
    private readonly prepared: PreparedChaosGame,
    private readonly projection: Mat4,
    private readonly width: number,
    private readonly height: number,
    private readonly palette: Vec3[],
    private readonly rng: Rng,
    private readonly colorLUT: Float32Array | null,
    private readonly echo: FlameBalloonEcho | undefined,
    private readonly echoColorLUT: Float32Array | null,
    private readonly tilingPlan: PointTilingPlan | null,
  ) {}

  accumulate(iterations: number): number {
    this.histogram = this.accumulateFn(
      this.prepared,
      this.projection,
      this.width,
      this.height,
      iterations,
      this.rng,
      this.palette,
      this.histogram ?? undefined,
      this.colorLUT ?? undefined,
      this.echo,
      this.echoColorLUT ?? undefined,
      this.tilingPlan ?? undefined,
    );
    return iterations; // CPU always retires exactly what it was asked for.
  }

  snapshot(): FlameHistogram {
    // Shouldn't happen: `runChunk` only ever snapshots after at least one
    // successful `accumulate` on this backend. Thrown, not silently
    // defaulted, so a future ordering bug surfaces immediately.
    if (!this.histogram) {
      throw new Error("CpuFlameBackend.snapshot() called before accumulate()");
    }
    return this.histogram;
  }

  destroy(): void {
    // Nothing to release: accumulateFlame only ever touches plain JS
    // objects/typed arrays, which the GC reclaims on its own.
  }
}

/**
 * The CPU 4D accumulation backend: wraps `flame-4d.ts`'s
 * `accumulateFlame4` in the same shape {@link CpuFlameBackend} wraps
 * `accumulateFlame` in for the 3D path. Driven through the same
 * `FlameWorkerSession.backend` seam and `runChunk` loop as every other
 * engine (until the 4D GPU kernel existed, this class had its own
 * synchronous `runChunk4` twin); its `accumulate`/`snapshot` return plain
 * values (never promises), so `runChunk`'s `isPromiseLike` guard keeps a
 * CPU-only 4D render exactly as synchronous as it always was. This is both
 * the no-GPU engine and the engine a 4D session falls BACK to when the
 * `createGpuBackend4` factory is absent or fails — the same role
 * `CpuFlameBackend` plays for 3D.
 */
class Cpu4DFlameBackend implements FlameAccumBackend {
  readonly kind = "cpu" as const;
  private histogram: FlameHistogram | null = null;

  constructor(
    private readonly prepared: PreparedChaosGame4,
    private readonly projection: Float64Array,
    private readonly view: FourDView,
    private readonly width: number,
    private readonly height: number,
    private readonly rng: Rng,
    private readonly color: FourDRenderColor,
    private readonly echo: FlameBalloonEcho | undefined,
    private readonly rotorProjection: RotorProjection4 | undefined,
    private readonly cameraProjection: Mat4 | undefined,
    private readonly echoColorLUT: Float32Array | null,
    private readonly tilingPlan: PointTilingPlan | null,
  ) {}

  accumulate(iterations: number): number {
    this.histogram = accumulateFlame4(
      this.prepared,
      this.projection,
      this.view,
      this.width,
      this.height,
      iterations,
      this.rng,
      this.color,
      this.histogram ?? undefined,
      this.echo,
      this.rotorProjection,
      this.cameraProjection,
      this.echoColorLUT ?? undefined,
      this.tilingPlan ?? undefined,
    );
    return iterations; // CPU always retires exactly what it was asked for.
  }

  snapshot(): FlameHistogram {
    // Shouldn't happen: runChunk only ever snapshots after at least one
    // successful accumulate() on this backend — see CpuFlameBackend's own
    // snapshot() for the same discipline.
    if (!this.histogram) {
      throw new Error(
        "Cpu4DFlameBackend.snapshot() called before accumulate()",
      );
    }
    return this.histogram;
  }

  destroy(): void {
    // Nothing to release: accumulateFlame4 only ever touches plain JS
    // objects/typed arrays, which the GC reclaims on its own.
  }
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

/**
 * One flame render's worker-side session: owns the supersampled accumulator,
 * the OOM guard, the throttled downsample, the finished-frame adaptive
 * density-estimation blur, and live tone-map/estimate re-application. One
 * instance per `start` — a supersample change restarts accumulation
 * in-place (see {@link startAccumulation}), it does not create a new session;
 * the main thread gets a fresh session by terminating the worker and
 * spinning up a new one (see `flame-session.ts`),
 * so there is no `cancel` command here — an in-flight synchronous
 * `accumulateFlame` call can't be interrupted mid-call regardless (workers
 * are single-threaded JS too), and `Worker.terminate()` from the main thread
 * is the only thing that actually stops one immediately.
 */
export class FlameWorkerSession {
  private readonly now: () => number;
  private readonly schedule: (fn: () => void) => void;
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
   * device-aware value (see {@link flameAccumBudgetBuckets}), or the
   * fallback when the command carried none. */
  private maxAccumBuckets: number;
  private readonly initialChunkSize: number;

  private prepared: PreparedChaosGame | null = null;
  private projection: Mat4 | null = null;
  /** Original command ball retains the authored radius multiple across live
   * bound changes. Absent is also the generated backdrop's deliberate path. */
  private entryBalloonEcho: FlameBalloonEcho | undefined;
  /** Resolved ball: finite tiling replaces the entry's sampled/off-origin
   * ball with the worker's certified origin ball in either dimension. */
  private balloonEcho: FlameBalloonEcho | undefined;
  /** The authored Balloon size, read off the entry snapshot once so a run
   * of live system edits cannot drift it. */
  private balloonRadiusMultiple = 1;
  private balloonEchoEnabled = false;
  /** Independent echo-only gradient; null is the exact inherit path. */
  private balloonColorLUT: Float32Array | null = null;
  /** Raw authored block retained so a live symmetry edit can re-resolve the
   * active/refused policy without a new start command. */
  private tilingSpec: TilingSpec | null = null;
  /** Worker-local matrix/CDF plan consumed by both CPU and GPU kernels. */
  private pointTilingPlan: PointTilingPlan | null = null;
  /** Certified origin radius from the active resolver, used by the genuine
   * 4D carrier/view policy. Null for off/refused sessions. */
  private pointTilingOriginRadius: number | null = null;
  /** True when the current session's `start` carried a `fourD` block — see
   * that field's doc. Set once per `start`; a restart (setSupersample/
   * setPalette) never toggles it, since a session's dimensionality doesn't
   * change mid-life, only a brand-new `start` can. */
  private is4D = false;
  private prepared4: PreparedChaosGame4 | null = null;
  /** The 20-coefficient rotor+camera projection `composeFlameProjection4`
   * builds — resolution-independent (NDC-based), exactly like the 3D path's
   * `projection` above. Built at `start`, rebuilt by `setFourDView`, and
   * reused by restarts that do not change the view. */
  private projection4: Float64Array | null = null;
  /** The unfused 4D reduction map used only by project-then-invert. */
  private rotorProjection4: RotorProjection4 | null = null;
  private fourDView: FourDView | null = null;
  /** Last settled rotor/view endpoint, retained both for exact command
   * de-duplication and for rebuilding the projection around `fourDCenter`. */
  private fourDWorkerView: FourDWorkerView | null = null;
  private fourDColorMode: FourDColorMode = "wBlueOrange";
  /** Entry geometry retained independently of the active tiling view so an
   * untiled session can return to the exact entry pivot/support. */
  private fourDEntryCenter: Vec4 = [0, 0, 0, 0];
  private fourDEntryHalfExtents: Vec4 = [0, 0, 0, 0];
  private fourDEntryBoxCenter: Vec4 = [0, 0, 0, 0];
  private fourDCenter: Vec4 = [0, 0, 0, 0];
  /** Canonical-source normalization stays independent of the image carrier. */
  private fourDColorCenter: Vec4 = [0, 0, 0, 0];
  private fourDColorHalfExtents: Vec4 = [0, 0, 0, 0];
  private fourDRadiusMin = 0;
  private fourDRadiusMax = 1;
  private fourDColorGamma = 1;
  private fourDRampPalette: PaletteSpec = "legacy";
  private fourDPositionAxisColors: PositionAxisColors | undefined;
  /** Built once per `startAccumulation` (never per chunk — see
   * `buildFourDColor`) from the current `paletteSpec`/`colorLUT` and the
   * `fourD` block's `colorMode`. `null` for a 3D session. */
  private fourDColor: FourDRenderColor | null = null;
  private palette: ReturnType<typeof transformColors> = [];
  /** Gradient lookup table for structural coloring, or `null` for the
   * per-transform `"legacy"` palette — see `flame.ts`'s `accumulateFlame`. */
  private colorLUT: Float32Array | null = null;
  /** The palette `colorLUT` was built from — `colorLUT` alone loses this
   * (`"legacy"` and any future no-op palette both look like `null`), and a
   * `GpuBackendRequest` needs the spec itself, not the CPU-side LUT. Named
   * `paletteSpec`, not `palette`, to avoid colliding with the CPU legacy
   * per-transform color table above. */
  private paletteSpec: PaletteSpec = "legacy";
  /** The raw (un-rotated) transforms/finalTransform from the last "start" —
   * retained so setSymmetry can re-prepare with a NEW symmetry without the
   * main thread resending the whole transform list. */
  private baseTransforms: Transform[] = [];
  private baseFinalTransform: Transform | null = null;
  /** The session's scheduled-hybrid post-word block (document form, both
   * dimensions — see the start command's field), retained like
   * `baseTransforms` so symmetry/supersample restarts re-prepare with it. */
  private hybridSchedule: HybridSchedule | null = null;
  /** The session's depth lift, retained like {@link hybridSchedule}. */
  private depthLift: DepthLift | null = null;
  /** The raw 4D transform set from the last "start"'s `fourD` block —
   * retained (alongside the composed `prepared4`) because a
   * {@link GpuBackendRequest4} carries the raw transforms; the GPU packer
   * composes its own affines from them, exactly as the 3D path retains
   * `baseTransforms` for `GpuBackendRequest`. Empty for a 3D session. */
  private baseTransforms4: Transform4[] = [];
  private baseFinalTransform4: Transform4 | null = null;
  /** The current document's first variation list that the GPU flame slot
   * cannot hold, or null — resolved once per `start` over the dimension's
   * base transforms and final transform. Non-null routes THIS document to
   * the CPU accumulator (see {@link gpuEligible}) without touching the
   * session's `gpuFailed` ratchet, and the `backend` event discloses it. */
  private slotCapacityOverflow: SlotCapacityOverflow | null = null;
  /** The symmetry actually baked into `this.prepared` (or, in a 4D session,
   * `this.prepared4`) right now — lets setSymmetry no-op a repeat value
   * instead of restarting for nothing (the order slider fires "input"
   * continuously while dragging, and can report the same integer step's value
   * more than once in a row — the same class of problem
   * computeEffectiveSupersample's restart guard handles). */
  private symmetryOrder = 1;
  private symmetryPlane: SymmetryPlane = "xz";
  /** The second angle of a 4D double rotation — 0 for every 3D
   * session, which cannot express one. */
  private symmetryTwist = 0;
  /** The rotated copies' crossfade strength a continuous-motion leg's sample
   * carries (`SymmetryParams.blend`); `undefined` — every document — is the
   * full kaleidoscope, and {@link symmetry} then omits the field. */
  private symmetryBlend: number | undefined = undefined;
  private rng: Rng = Math.random;

  /** The current accumulation's engine — `null` between a
   * `startAccumulation` and the next `runChunk` call, which creates one
   * lazily (GPU creation is async; `startAccumulation`'s callers are all
   * synchronous command handlers, so they can't await it themselves). */
  private backend: FlameAccumBackend | null = null;
  /** Bumped every `startAccumulation` (a restart, in place, of the SAME
   * session) — `runChunk` captures it on entry and re-checks it after every
   * `await`, so a restart that lands while a chunk/backend-creation is in
   * flight is detected and that stale work is discarded rather than
   * clobbering the new accumulation's state (see `runChunk`'s doc). */
  private generation = 0;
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

  /** Throughput instrumentation, all inert unless the `start` command
   * set `instrument` (see its doc). `perf` accumulates per-chunk phase timings
   * and periodically yields a summary to `log`; `lastChunkEndAt` is the clock
   * reading at the previous chunk's end, so the next chunk can attribute the
   * scheduling gap between them. Every clock read that feeds these is guarded
   * by `this.instrument`, so a non-instrumented run's timing is unchanged. */
  private instrument = false;
  private perf: FlamePerfMeter | null = null;
  private lastChunkEndAt: number | undefined = undefined;

  /** The latest accumulation snapshot: CPU backend, the live accumulator
   * object itself (identical semantics to before this backend seam
   * existed, since a chunked CPU accumulate mutates and returns that same
   * object every call — see `CpuFlameBackend`); GPU backend-to-come, the
   * last-converted mirror. Refreshed only on the redisplay cadence
   * (`runChunk`'s `due` branch), same as `displayHistogram` below — every
   * OTHER reader of this field (`redisplayWithFreshEstimate`, the
   * `setIterationsBudget`-lowered path) only ever runs once accumulation
   * has stopped, by which point the terminal chunk's `due` branch (finished
   * is always due) has already refreshed it. At accumWidth x accumHeight
   * (display size x effective supersample). */
  private histogram: FlameHistogram | null = null;
  /** Display-resolution derivative, refreshed on the cadence `runChunk`
   * decides — never fed back into `accumulateFlame` (see `downsampleFlame`).
   * Always points at whichever of {@link displaySlots} was written last to
   * COMPLETION: an in-flight banded adaptive pass writes its target slot
   * across several ticks but does not move this pointer (or
   * {@link lastDisplaySlot}) until it finishes, so a live tone-map re-send
   * mid-pass can never name a half-written frame. `null` only while nothing
   * has been downsampled yet this accumulation. */
  private displayHistogram: FlameHistogram | null = null;
  /** The display-resolution histogram(s) `rebuildDisplay` cycles through as
   * `downsampleFlame`/`adaptiveDownsampleFlame` `out` targets. Shared mode:
   * the two SAB-backed slots from the `start` command (the double buffer the
   * protocol doc describes). Transfer mode: ONE locally-owned histogram —
   * reused so a progressive render stops churning a display-size Float64
   * allocation every redisplay tick (nobody else ever reads it; the
   * tone-map happens synchronously right after each rebuild). */
  private displaySlots: FlameHistogram[] = [];
  /** Cursor into {@link displaySlots}: which slot the NEXT rebuild writes. */
  private nextDisplaySlot = 0;
  /** Index of the slot written to completion LAST — what a `sharedFrame`
   * notification names, including a re-notification for an already-built
   * frame. Recorded by whoever finishes a slot write, never by
   * {@link takeDisplaySlot} itself: an in-flight banded pass must not name
   * its target until the last band has landed in it. */
  private lastDisplaySlot = 0;
  /** True when `start` carried `sharedFrames` — selects which event shape
   * {@link sendProgress} emits. */
  private sharedMode = false;

  /** Display resolution — fixed for the session's life. */
  private width = 0;
  private height = 0;
  private accumWidth = 0;
  private accumHeight = 0;

  /** The effective (post-budget-clamp) supersample factor `histogram` was
   * created at — not necessarily the raw requested value; see
   * `clampSupersampleToBudget`. */
  private effectiveSupersample = 1;
  /** Ratchets DOWN (never up) when an accumulation allocation actually fails
   * at some size — learned once per session: a device's real memory ceiling
   * doesn't improve mid-session, so retrying a size that just failed would
   * just fail again. An extra cap on top of clampSupersampleToBudget's own
   * proactive, estimate-based one. */
  private maxSafeSupersample = Infinity;
  private lastRequestedSupersample: number | undefined;

  private iterationsDone = 0;
  private iterationsBudget = 0;
  /** See the start command's `iterationsBudgetScale`. Session-lifetime, set by `start`. */
  private iterationsBudgetScale = 1;

  private tonemapParams: TonemapParams = {
    exposure: 1,
    gamma: 1,
    gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
    vibrancy: 1,
  };
  /** Only ever read once accumulation is finished (see `runChunk`'s `due`
   * block) — this inline default is overwritten by `start` before that can
   * happen, same as `tonemapParams` above. */
  private estimatorParams: DensityEstimatorParams = {
    estimatorRadius: 0,
    estimatorMinimumRadius: 0,
    estimatorCurve: 1,
  };

  /** undefined until the first downsample+tonemap+transfer of this session,
   * so that first one is never throttled. */
  private lastDownsampleAt: number | undefined;
  /**
   * "The finished-frame adaptive display for the CURRENT accumulation +
   * budget has been sent, or is being produced by the one in-flight banded
   * adaptive pass" (latched at pass START — see `beginAdaptiveRebuild`).
   * Exists because a
   * `snapshotDisplay`-capable (GPU) backend's progressive due ticks
   * deliberately never refresh `this.histogram` (see that method's doc) —
   * so `setIterationsBudget`'s lowered-mid-render branch can no longer
   * safely re-run the finished-frame adaptive pass itself (its only
   * histogram to rebuild from would be null or, worse, STALE from a
   * previous finish). This flag lets that branch do nothing for a non-CPU
   * backend (see its own doc) and instead guards `runChunk`'s budget-met
   * entry bail, which fetches a fresh snapshot and produces the finished
   * frame exactly once per accumulation+budget, no matter how many already-
   * scheduled chunks re-enter after the render is actually done.
   */
  private finalFrameDisplayed = false;
  private chunkSize: number;
  /** True while a chunk is scheduled or in flight — guards against
   * double-scheduling the loop (e.g. a `setIterationsBudget` bump arriving
   * while a chunk is already pending). */
  private running = false;
  /** True while a deferred re-estimate is sitting in the schedule
   * queue — guards `setEstimatorParam` against queuing a second one on top
   * of it, which is what lets a burst of live estimator-param commands
   * coalesce into a single adaptive pass instead of one per command (see
   * that method's doc). Cleared when the deferred task actually runs,
   * whether or not it goes on to call `redisplayWithFreshEstimate` — a
   * stale/superseded/still-running bail still means nothing is pending
   * anymore, so the next live change should queue a fresh one. */
  private estimatorRedisplayPending = false;
  /** Id of the newest banded adaptive density-estimation pass; bumped every
   * time one starts, so an older pass's next scheduled band sees it has been
   * superseded (by a live estimator edit, or by an accumulation-restarting
   * command) and stops without writing or emitting anything further. 0 means
   * no pass has run yet in this session. */
  private estimateRunId = 0;
  /** {@link FlameWorkerDeps.now} stamp of the last `estimateProgress`
   * emission — the throttled cadence, reset (`undefined`) at every pass
   * start so the pass's first band always gets a number out promptly. */
  private lastEstimateProgressAt: number | undefined;
  /** Work budget per banded step — see {@link FLAME_ESTIMATE_BAND_WORK}. */
  private readonly estimateBandWork: number;
  constructor(deps: FlameWorkerDeps) {
    this.now = deps.now;
    this.schedule = deps.schedule;
    this.emit = deps.emit;
    this.accumulate = deps.accumulate ?? accumulateFlame;
    this.createGpuBackend = deps.createGpuBackend;
    this.createGpuBackend4 = deps.createGpuBackend4;
    this.log = deps.log ?? (() => {});
    this.defaultMaxAccumBuckets =
      deps.maxAccumBuckets ?? FLAME_ACCUM_FLOOR_BUCKETS;
    this.maxAccumBuckets = this.defaultMaxAccumBuckets;
    this.initialChunkSize = deps.initialChunkSize ?? FLAME_CHUNK_INITIAL;
    this.estimateBandWork = deps.estimateBandWork ?? FLAME_ESTIMATE_BAND_WORK;
    this.chunkSize = this.initialChunkSize;
  }

  /** Dispatch one command from the main thread. */
  handle(command: FlameWorkerCommand): void {
    switch (command.type) {
      case "start":
        this.start(command);
        break;
      case "setIterationsBudget": {
        const wasFinished = this.iterationsDone >= this.iterationsBudget;
        this.iterationsBudget = Math.round(
          command.iterations * this.iterationsBudgetScale,
        );
        if (this.iterationsDone < this.iterationsBudget) {
          // Resuming past a prior finish (or past whatever had accumulated)
          // means a new finished frame will eventually be owed again —
          // un-latch the guard before ensureRunning() schedules the
          // chunk that will (eventually) produce it.
          this.finalFrameDisplayed = false;
          this.ensureRunning();
        } else if (wasFinished) {
          // Already finished before this change, so the frame on screen is
          // already the adaptive finished one — only the label's target is
          // now stale. Re-send (a cheap re-tonemap in transfer
          // mode, a scalars-only re-notification in shared mode) so it
          // reads 100% against the new budget.
          this.redisplayNow();
        } else if (this.backend?.kind === "cpu" && this.histogram) {
          // Lowered to/below the accumulated count mid-render: that finishes
          // the render on the spot, but no chunk will run to say so — the
          // already-scheduled one bails silently in runChunk — so the label
          // would freeze at its last value and the display would
          // keep the cheap progressive filter instead of the finished-frame
          // adaptive estimate. Finish here: adaptive pass + final progress —
          // but ONLY for the CPU backend, whose live `this.histogram` is
          // always current (this preserves today's synchronous event timing
          // for CPU exactly).
          this.redisplayWithFreshEstimate();
        }
        // else: a snapshotDisplay-capable (GPU) backend mid-render, or no
        // backend/histogram yet at all. this.histogram here is either null
        // (never refreshed this accumulation — GPU's progressive due ticks
        // deliberately skip it, see FlameAccumBackend.snapshotDisplay's doc)
        // or STALE (left over from a PREVIOUS finish), so redisplaying from
        // it now would either no-op or silently show old data — do nothing
        // here. runChunk's own budget-met entry bail is what
        // actually finishes the render in this case: it fetches a fresh
        // `backend.snapshot()` and produces the finished frame instead —
        // mid-render implies `running === true`, so a chunk is always
        // scheduled or in flight, and is therefore guaranteed to reach that
        // bail and run it, exactly once (see `finalFrameDisplayed`'s doc).
        break;
      }
      case "setExposure":
        this.setTonemapParam("exposure", command.exposure);
        break;
      case "setGamma":
        this.setTonemapParam("gamma", command.gamma);
        break;
      case "setVibrancy":
        this.setTonemapParam("vibrancy", command.vibrancy);
        break;
      case "setHighlightPower":
        this.setTonemapParam("highlightPower", command.highlightPower);
        break;
      case "setSupersample":
        this.setSupersample(command.supersample);
        break;
      case "setEstimatorRadius":
        this.setEstimatorParam("estimatorRadius", command.estimatorRadius);
        break;
      case "setEstimatorMinimumRadius":
        this.setEstimatorParam(
          "estimatorMinimumRadius",
          command.estimatorMinimumRadius,
        );
        break;
      case "setEstimatorCurve":
        this.setEstimatorParam("estimatorCurve", command.estimatorCurve);
        break;
      case "setPalette":
        this.setPalette(command.palette);
        break;
      case "setColorInputs":
        this.setColorInputs(command.inputs);
        break;
      case "setBalloonPalette":
        this.setBalloonPalette(command.palette);
        break;
      case "setFourDView":
        this.setFourDView(command.view);
        break;
      case "setProjection":
        this.setProjection(command.projection);
        break;
      case "setSymmetry":
        this.setSymmetry(command.order, command.plane, command.twist ?? 0);
        break;
      case "setSystem":
        this.setSystem(command);
        break;
    }
  }

  /** The session's live kaleidoscope as the one object every consumer
   * wants: `prepareChaosGame`/`prepareChaosGame4`, `symmetryIsNonFlat`,
   * and the GPU packer all take a {@link SymmetryParams}, so the three
   * retained scalars are reassembled here rather than at each call site. */
  private symmetry(): SymmetryParams {
    return {
      order: this.symmetryOrder,
      plane: this.symmetryPlane,
      twist: this.symmetryTwist,
      ...(this.symmetryBlend !== undefined
        ? { blend: this.symmetryBlend }
        : {}),
    };
  }

  /**
   * {@link symmetry} as the 3D `prepareChaosGame` can express it: a 4D
   * kaleidoscope (a w-plane, or a twist) has no 3D expansion at
   * all, and `chaos-game.ts`'s `symmetryRotation` THROWS on a w-plane rather
   * than degrade, so the 3D prepare is asked for the identity instead.
   * Authoring one also makes the SYSTEM non-flat, so in a 4D session that
   * prepare goes unread anyway (`prepared4` carries the real kaleidoscope);
   * in a 3D session — a live command that turned a flat system 4D under a
   * render that can no longer follow it — an unreplicated render beats a
   * crashed worker.
   */
  private symmetry3D(): SymmetryParams {
    const symmetry = this.symmetry();
    return symmetryIsNonFlat(symmetry)
      ? { order: 1, plane: symmetry.plane }
      : symmetry;
  }

  /** Re-derive the balloon sphere after a live edit replaced the system the
   * entry snapshot was taken from, keeping its authored radius multiple. A
   * system with no estimator ball keeps the entry sphere: this worker has no
   * landed cloud to fit one to. */
  private refreshBalloonBall(): void {
    const entry = this.entryBalloonEcho;
    if (entry === undefined) return;
    const ball = surfaceBalloonBall({
      transforms: this.baseTransforms,
      finalTransform: this.baseFinalTransform,
      symmetry: this.is4D ? this.symmetry() : this.symmetry3D(),
      schedule: this.hybridSchedule,
      depthLift: this.depthLift,
      fourD: this.is4D,
    });
    if (ball === null) return;
    this.entryBalloonEcho = {
      ...entry,
      balloon: buildBalloonFromBall(ball, this.balloonRadiusMultiple),
    };
  }

  /** Resolve the authored point-space block inside the worker realm. Plans
   * contain cached typed arrays and never cross postMessage; only this compact
   * outcome returns to the panel. Re-run after a live symmetry edit because
   * its source attractor and fitted clip/bound have changed. Resolve against
   * the same retained dimension and symmetry that prepared the orbit. */
  private resolvePointTiling(): void {
    const resolution = resolvePointTilingSession(
      this.baseTransforms,
      this.baseFinalTransform,
      this.is4D ? this.symmetry() : this.symmetry3D(),
      this.hybridSchedule,
      this.tilingSpec,
      this.balloonEchoEnabled,
      this.is4D,
    );
    this.pointTilingPlan =
      resolution.status === "active" ? resolution.plan : null;
    this.pointTilingOriginRadius =
      resolution.status === "active" ? resolution.originVisibleRadius : null;
    this.balloonEcho = this.entryBalloonEcho;
    if (
      this.entryBalloonEcho !== undefined &&
      resolution.status === "active" &&
      resolution.plan.kind === "finite"
    ) {
      const entry = this.entryBalloonEcho;
      this.balloonEcho = {
        ...entry,
        balloon: buildBalloonFromBall(
          { center: [0, 0, 0], radius: resolution.originVisibleRadius },
          this.balloonRadiusMultiple,
        ),
      };
    }
    if (resolution.status !== "off") {
      this.emit({
        type: "tilingOutcome",
        outcome:
          resolution.status === "active"
            ? { availability: "active", kind: resolution.plan.kind }
            : resolution.status === "refused"
              ? { availability: "refused", note: resolution.note }
              : { availability: "off" },
      });
    }
    this.applyPointTilingViewPolicy();
  }

  /** A tiled 4D Flame reduces raw images around the certified origin-centred
   * carrier, independently of the explorer cloud that happened to be landed
   * when the render began. The carrier is a rotation-invariant ball, so its
   * signed-w amplitude is exactly its radius at every rotor pose. Off/refused
   * sessions restore the historical entry pivot and sampled-box support. */
  private applyPointTilingViewPolicy(): void {
    if (
      !this.is4D ||
      this.fourDWorkerView === null ||
      this.projection === null
    ) {
      return;
    }
    const radius =
      this.pointTilingPlan === null || this.pointTilingOriginRadius === null
        ? null
        : this.pointTilingPlan.kind === "lattice"
          ? this.pointTilingPlan.tiling.presentation.outerRadius
          : this.pointTilingOriginRadius;
    this.fourDCenter =
      radius === null ? [...this.fourDEntryCenter] : [0, 0, 0, 0];
    this.rotorProjection4 = composeRotorProjection4(
      this.fourDWorkerView.rotor,
      this.fourDCenter,
      radius === null ? this.fourDEntryBoxCenter : this.fourDCenter,
    );
    this.projection4 = composeFlameProjection4(
      this.projection,
      this.rotorProjection4,
    );
    // The balloon sphere is centred on the 4D origin, which this pose
    // displays off the 3D one whenever the cloud's centre is elsewhere.
    if (this.balloonEcho !== undefined) {
      this.balloonEcho = {
        ...this.balloonEcho,
        balloon: {
          ...this.balloonEcho.balloon,
          center: projectedOrigin4(
            this.fourDWorkerView.rotor,
            this.fourDCenter,
          ),
        },
      };
    }
    this.fourDView = {
      invWAmp:
        radius === null
          ? 1 /
            Math.max(
              wSupport(this.fourDWorkerView.rotor, this.fourDEntryHalfExtents),
              1e-6,
            )
          : 1 / Math.max(radius, 1e-6),
      sliceOn: this.fourDWorkerView.sliceOn,
      sliceCenter: this.fourDWorkerView.sliceCenter,
      sliceWidth: this.fourDWorkerView.sliceWidth,
      sliceRelativeColor: this.fourDWorkerView.sliceRelativeColor,
    };
  }

  private start(cmd: Extract<FlameWorkerCommand, { type: "start" }>): void {
    installStartMeshAssets(cmd.meshAssets);

    this.baseTransforms = cmd.transforms;
    this.baseFinalTransform = cmd.finalTransform;
    this.hybridSchedule = cmd.schedule ?? null;
    this.depthLift = cmd.depthLift ?? null;
    this.tilingSpec = cmd.tiling ?? null;
    this.symmetryOrder = cmd.order;
    this.symmetryPlane = cmd.plane;
    this.symmetryTwist = cmd.twist ?? 0;
    this.symmetryBlend = cmd.blend;
    // Built unconditionally (see `symmetry3D` for the 4D-kaleidoscope case):
    // even in a 4D session this still arrives, and is simply unused.
    this.prepared = prepareChaosGame(
      cmd.transforms,
      cmd.finalTransform,
      this.symmetry3D(),
      this.hybridSchedule,
      this.depthLift,
    );
    this.projection = cmd.projection;
    this.entryBalloonEcho = cmd.balloonEcho;
    this.balloonEcho = cmd.balloonEcho;
    if (cmd.balloonEcho) {
      const { R, rho } = cmd.balloonEcho.balloon;
      this.balloonRadiusMultiple = R / (rho / BALLOON_RHO_MARGIN);
    }
    this.balloonEchoEnabled =
      cmd.balloonEchoEnabled === true || cmd.balloonEcho !== undefined;
    // A palette without an echo is inert: avoid even building its LUT. A
    // resolved spec that unexpectedly has no gradient (currently "legacy")
    // degrades to inherit rather than inventing a renderer-local meaning.
    this.balloonColorLUT =
      cmd.balloonEcho && cmd.balloonPalette !== undefined
        ? buildPaletteLUT(cmd.balloonPalette)
        : null;
    this.palette = transformColors(
      cmd.transforms.length,
      cmd.transforms.map((t) => t.colorIndex),
    );
    // null for "legacy" — accumulateFlame then colors by transform (palette).
    this.colorLUT = buildPaletteLUT(cmd.palette);
    this.paletteSpec = cmd.palette;
    this.is4D = cmd.fourD !== undefined;
    if (cmd.fourD) {
      const fourD = cmd.fourD;
      this.baseTransforms4 = fourD.transforms4;
      this.baseFinalTransform4 = fourD.finalTransform4;
      this.prepared4 = prepareChaosGame4(
        fourD.transforms4,
        fourD.finalTransform4,
        this.symmetry(),
        this.hybridSchedule,
        this.depthLift,
      );
      // Resolution-independent (NDC-based), like the 3D path's own
      // `projection` — built once here and reused across every
      // startAccumulation restart (see `projection4`'s doc).
      this.rotorProjection4 = composeRotorProjection4(
        fourD.rotor,
        fourD.center,
        fourD.boxCenter,
      );
      this.projection4 = composeFlameProjection4(
        cmd.projection,
        this.rotorProjection4,
      );
      this.fourDView = {
        invWAmp: fourD.invWAmp,
        sliceOn: fourD.sliceOn,
        sliceCenter: fourD.sliceCenter,
        sliceWidth: fourD.sliceWidth,
        sliceRelativeColor: fourD.sliceRelativeColor,
      };
      this.fourDWorkerView = {
        rotor: [...fourD.rotor],
        sliceOn: fourD.sliceOn,
        sliceCenter: fourD.sliceCenter,
        sliceWidth: fourD.sliceWidth,
        sliceRelativeColor: fourD.sliceRelativeColor,
      };
      this.fourDColorMode = fourD.colorMode;
      this.fourDEntryCenter = [...fourD.center];
      this.fourDEntryHalfExtents = [...fourD.halfExtents];
      this.fourDEntryBoxCenter = [...(fourD.boxCenter ?? fourD.center)];
      this.fourDCenter = [...fourD.center];
      this.fourDColorCenter = [...(fourD.colorCenter ?? fourD.center)];
      this.fourDColorHalfExtents = [
        ...(fourD.colorHalfExtents ?? fourD.halfExtents),
      ];
      this.fourDRadiusMin = fourD.radiusMin;
      this.fourDRadiusMax = fourD.radiusMax;
      this.fourDColorGamma = fourD.colorGamma ?? 1;
      this.fourDRampPalette = fourD.rampPalette;
      this.fourDPositionAxisColors = fourD.positionAxisColors;
    } else {
      this.baseTransforms4 = [];
      this.baseFinalTransform4 = null;
      this.prepared4 = null;
      this.projection4 = null;
      this.rotorProjection4 = null;
      this.fourDView = null;
      this.fourDWorkerView = null;
      this.fourDEntryCenter = [0, 0, 0, 0];
      this.fourDEntryHalfExtents = [0, 0, 0, 0];
      this.fourDEntryBoxCenter = [0, 0, 0, 0];
      this.fourDColorCenter = [0, 0, 0, 0];
      this.fourDColorHalfExtents = [0, 0, 0, 0];
    }
    // Hybrid-schedule B slots are affine-only, so only the base maps and the
    // final lens can carry variation lanes.
    this.slotCapacityOverflow = this.is4D
      ? findSlotCapacityOverflow([
          ...this.baseTransforms4.map((t) => t.variations),
          this.baseFinalTransform4?.variations,
        ])
      : findSlotCapacityOverflow([
          ...this.baseTransforms.map((t) => t.variations),
          this.baseFinalTransform?.variations,
        ]);
    // Plan resolution precedes RNG construction: estimator fitting owns its
    // own fixed probe stream and must never perturb the Flame orbit.
    this.resolvePointTiling();
    this.rng = mulberry32(cmd.seed);
    this.width = cmd.width;
    this.height = cmd.height;
    this.sharedMode = cmd.sharedFrames !== undefined;
    this.displaySlots = cmd.sharedFrames
      ? cmd.sharedFrames.map((frame) =>
          viewFlameHistogram(
            cmd.width,
            cmd.height,
            frame.hits,
            frame.sumRGB,
            0,
            0,
          ),
        )
      : [createFlameHistogram(cmd.width, cmd.height)];
    this.nextDisplaySlot = 0;
    this.iterationsBudgetScale = Math.max(1, cmd.iterationsBudgetScale ?? 1);
    this.iterationsBudget = Math.round(
      cmd.iterationsBudget * this.iterationsBudgetScale,
    );
    this.tonemapParams = {
      exposure: cmd.exposure,
      gamma: cmd.gamma,
      gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
      vibrancy: cmd.vibrancy,
      ...(cmd.highlightPower !== undefined
        ? { highlightPower: cmd.highlightPower }
        : {}),
    };
    this.estimatorParams = {
      estimatorRadius: cmd.estimatorRadius,
      estimatorMinimumRadius: cmd.estimatorMinimumRadius,
      estimatorCurve: cmd.estimatorCurve,
    };
    this.maxSafeSupersample = Infinity; // a fresh session has no learned ceiling yet.
    this.gpuMaxSupersample = Infinity; // ...nor a learned GPU-size ceiling,
    this.gpuLossRetried = false; // ...nor a spent device-loss retry,
    this.hadHardwareGpu = false; // ...nor a hardware adapter sighting.
    this.maxAccumBuckets = cmd.maxAccumBuckets ?? this.defaultMaxAccumBuckets;
    this.gpuPreference = cmd.gpuPreference ?? "off";
    this.instrument = cmd.instrument ?? false;
    this.perf = this.instrument ? new FlamePerfMeter() : null;
    this.lastChunkEndAt = undefined;
    const overflow = this.slotCapacityOverflow;
    if (overflow !== null && this.gpuAvailable()) {
      this.log(
        `Flame: variation list ${overflow.index} needs ${overflow.lanes} ` +
          `lanes and ${overflow.paramFloats} parameter floats, past the GPU ` +
          `slot's ${MAX_SLOT_LANES}/${MAX_SLOT_PARAM_FLOATS}; this document ` +
          `renders on CPU.`,
      );
    }
    this.startAccumulation(cmd.requestedSupersample);
  }

  /**
   * Whether `start` has populated this session's geometry — 3D `prepared`/
   * `projection`, or (for a 4D session) `prepared4`/`projection4`/
   * `fourDView` — the shared "is there an active session to restart/run"
   * gate `ensureRunning` and every live-command handler use.
   */
  private hasGeometry(): boolean {
    return this.is4D
      ? this.prepared4 !== null &&
          this.projection4 !== null &&
          this.fourDView !== null
      : this.prepared !== null && this.projection !== null;
  }

  /**
   * Build this session's {@link FourDRenderColor} from the CURRENT
   * `paletteSpec`/`colorLUT` and the `start` command's `fourD` block —
   * called once per `startAccumulation` (never per chunk), so a live
   * `setPalette` rebuilds it fresh on every restart. A non-`"legacy"`
   * `paletteSpec` always wins (structural coloring, exactly mirroring the
   * 3D path's own `colorLUT !== null` precedence); `"legacy"` dispatches on
   * the explorer's own 4D color mode — see `color.ts`'s `FourDRenderColor`
   * doc for what each variant reproduces.
   */
  private buildFourDColor(): FourDRenderColor {
    if (this.colorLUT !== null) {
      return { kind: "structural", lut: this.colorLUT };
    }
    switch (this.fourDColorMode) {
      case "wBlueOrange":
      case "wPurpleGreen":
      case "wCyanMagenta":
        return { kind: "wRamp", side: W_SIDE_PALETTES[this.fourDColorMode] };
      case "transform":
        return {
          kind: "transform",
          // BASE maps, not the symmetry-EXPANDED slot count:
          // `accumulateFlame4` (and the GPU kernel) index this by
          // `idx % baseTransformCount`, so every kaleidoscope copy takes the
          // color of the map it copies — and the hues stay put when the
          // kaleidoscope's order changes. colorIndexes come from
          // the same `baseTransforms4` the structural walk already resolves
          // its own colorIndex/colorSpeed pair from — no second wire channel
          // needed.
          palette: transformColors(
            this.prepared4?.baseTransformCount ?? 0,
            this.baseTransforms4.map((t) => t.colorIndex),
          ),
        };
      case "height":
        return {
          kind: "height",
          lut: buildColorModeLUT(
            "height",
            this.fourDColorGamma,
            this.fourDRampPalette,
          ),
          minY: this.fourDColorCenter[1] - this.fourDColorHalfExtents[1],
          maxY: this.fourDColorCenter[1] + this.fourDColorHalfExtents[1],
        };
      case "radius":
        return {
          kind: "radius",
          lut: buildColorModeLUT(
            "radius",
            this.fourDColorGamma,
            this.fourDRampPalette,
          ),
          center: this.fourDColorCenter,
          minD: this.fourDRadiusMin,
          maxD: this.fourDRadiusMax,
        };
      case "position":
        return {
          kind: "position",
          min: [
            this.fourDColorCenter[0] - this.fourDColorHalfExtents[0],
            this.fourDColorCenter[1] - this.fourDColorHalfExtents[1],
            this.fourDColorCenter[2] - this.fourDColorHalfExtents[2],
          ],
          max: [
            this.fourDColorCenter[0] + this.fourDColorHalfExtents[0],
            this.fourDColorCenter[1] + this.fourDColorHalfExtents[1],
            this.fourDColorCenter[2] + this.fourDColorHalfExtents[2],
          ],
          colorGamma: this.fourDColorGamma,
          axisColors: this.fourDPositionAxisColors,
        };
      case "uniform":
        return { kind: "uniform", color: UNIFORM_POINT_COLOR };
    }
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
    return this.gpuAvailable() && this.slotCapacityOverflow === null;
  }

  /** {@link gpuEligible} before the per-document slot-capacity check: the
   * session would try GPU for a document that fits. */
  private gpuAvailable(): boolean {
    return (
      this.gpuPreference === "auto" &&
      !this.gpuFailed &&
      (this.is4D
        ? this.createGpuBackend4 !== undefined
        : this.createGpuBackend !== undefined)
    );
  }

  private computeEffectiveSupersample(requested: number): number {
    const budgeted = clampSupersampleToBudget(
      this.width,
      this.height,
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
   * (Re)size the accumulator for `requested` (clamped to what fits the
   * memory budget) and discard any progress: shared by `start`, a live
   * `setSupersample`/`setPalette`/`setFourDView`/`setSymmetry` command, and the
   * allocation-failure fallback in `runChunk` — all need a from-scratch
   * histogram at a (possibly new) size, and this is the ONE place that
   * actually discards one, which is also where the `restarted` event is
   * emitted. Assumes width/height (the display size) are already set.
   */
  private startAccumulation(requested: number): void {
    const effective = this.computeEffectiveSupersample(requested);
    this.accumWidth = this.width * effective;
    this.accumHeight = this.height * effective;
    this.effectiveSupersample = effective;
    this.lastRequestedSupersample = requested;
    // A restart, in place, of the SAME session — bump the
    // generation so a `runChunk` already in flight (mid-chunk, or awaiting
    // GPU backend creation) recognizes on its next check that IT has been
    // superseded, and destroy the outgoing backend now rather than leaving
    // that to whichever stale `runChunk` eventually notices (it may never
    // get the chance to — see that method's doc).
    this.generation++;
    this.backend?.destroy();
    this.backend = null;
    this.histogram = null;
    this.displayHistogram = null;
    this.iterationsDone = 0;
    // Tell the main thread right now, not on the next chunk (see the
    // `restarted` event's doc) — emitted unconditionally, including from
    // `start`'s own call into this method, which keeps this the one place
    // that announces a discard rather than special-casing the first one.
    this.emit({ type: "restarted", iterationsBudget: this.iterationsBudget });
    this.lastDownsampleAt = undefined;
    this.finalFrameDisplayed = false;
    // Reset to the CPU initial unconditionally: a backend doesn't exist yet
    // (just destroyed above), so the CPU size is the only sane baseline —
    // `runChunk` bumps this to the GPU initial itself, once, right after it
    // lazily creates a GPU backend (see its doc).
    this.chunkSize = this.initialChunkSize;
    // The color sums a fresh accumulation will produce depend on the
    // CURRENT paletteSpec/colorMode — rebuilt here (not just in `start`) so a
    // live setPalette's restart picks up the new palette (see
    // buildFourDColor's doc).
    if (this.is4D) {
      this.fourDColor = this.buildFourDColor();
    }
    this.emitSupersampleNote(effective, requested);
    this.ensureRunning();
  }

  private emitSupersampleNote(effective: number, requested: number): void {
    this.emit({
      type: "supersampleNote",
      effective: effective < requested ? effective : null,
      requested,
    });
  }

  private setTonemapParam<K extends keyof TonemapParams>(
    key: K,
    value: TonemapParams[K],
  ): void {
    this.tonemapParams = { ...this.tonemapParams, [key]: value };
    // Transfer mode only, in practice: in shared mode the main thread owns
    // the tone-map and applies these params locally without ever sending a
    // command (see flame-session.ts) — if one arrives anyway, the redisplay below
    // just re-notifies the current slot, which is harmless.
    //
    // While still accumulating, the next naturally-scheduled (throttled)
    // redisplay already reads tonemapParams fresh, so nothing else to do.
    // Once done, nothing else will ever refresh the display again — this is
    // the only thing that will, so do it now.
    if (!this.running) this.redisplayNow();
  }

  /**
   * Unlike tonemapParams (re-read fresh by sendProgress on every send, so
   * just resending picks up a live change), estimatorParams only feeds the
   * adaptive downsample baked into `displayHistogram` by `runChunk`'s
   * finished branch — resending as-is would just re-tonemap the OLD
   * estimate. While still accumulating, that finished branch hasn't run yet
   * and will read estimatorParams fresh when it does, so nothing else to do
   * here. Once finished, nothing will ever rebuild displayHistogram again on
   * its own — this is the only thing that will.
   *
   * That adaptive pass is O(width * height * radius^2) — can take seconds
   * at a wide radius — and dragging an estimator slider posts a BURST of
   * these commands in quick succession. Running the pass synchronously per
   * command makes the visible display lag behind the pointer by (queued
   * commands × pass cost): a one-second drag can queue ~30 of them, each
   * replaying the full pass before the next command is even read.
   *
   * So instead of running it inline, defer the pass through `schedule`
   * (`(fn) => setTimeout(fn, 0)` in the real worker) and coalesce with
   * `estimatorRedisplayPending` so a burst only ever has ONE deferred pass
   * outstanding. `estimatorParams` above is still updated eagerly on every
   * call — only the expensive part is deferred. `setTimeout(fn, 0)` lands
   * behind every command already sitting in the session thread's message
   * queue, so by the time the deferred pass fires, the whole burst has
   * already landed in `estimatorParams` — the pass reads it once, at the
   * end, with the NEWEST value of every param, not just whichever command
   * happened to trigger it. Ticks that arrive WHILE a long pass is
   * running queue up behind it the same way: the deferred task clears the
   * flag BEFORE doing the work, so once the pass finishes, the first
   * queued tick re-arms one fresh deferred pass and the rest of the
   * backlog coalesces into it. Net effect: the display lags at most one
   * pass behind the newest params, with no fixed debounce constant to tune
   * and no perceptible added latency when the pass itself is fast.
   *
   * The deferred callback re-validates before doing the expensive work,
   * mirroring `runChunk`'s own supersede discipline: `gen` covers a restart
   * in the meantime (a DIFFERENT accumulation's own finished branch already
   * reads estimatorParams fresh on its own, so this stale task has nothing
   * useful left to do). `running` additionally
   * covers `setIterationsBudget` resuming accumulation WITHOUT bumping
   * `generation` (see that case's comment) — without this check, a
   * deferred pass firing mid-resume would waste a full pass on a histogram
   * about to be overwritten AND prematurely set `finalFrameDisplayed`,
   * suppressing the resumed render's own real finished frame.
   */
  private setEstimatorParam<K extends keyof DensityEstimatorParams>(
    key: K,
    value: DensityEstimatorParams[K],
  ): void {
    this.estimatorParams = { ...this.estimatorParams, [key]: value };
    if (this.running || this.estimatorRedisplayPending) return;
    this.estimatorRedisplayPending = true;
    const gen = this.generation;
    this.schedule(() => {
      this.estimatorRedisplayPending = false;
      if (gen !== this.generation || this.running) return;
      this.redisplayWithFreshEstimate();
    });
  }

  private setSupersample(requested: number): void {
    if (!this.hasGeometry()) return; // no active session yet.
    const newEffective = this.computeEffectiveSupersample(requested);
    if (newEffective !== this.effectiveSupersample) {
      this.startAccumulation(requested);
    } else {
      // The effective size didn't change (e.g. two requested values already
      // clamp to the same one), so nothing to restart — but the note's
      // "(from Nx)" wording would otherwise go stale, still naming whatever
      // was requested the last time a restart actually ran.
      this.lastRequestedSupersample = requested;
      this.emitSupersampleNote(newEffective, requested);
    }
  }

  private setPalette(palette: PaletteSpec): void {
    if (!this.hasGeometry()) return; // no active session yet.
    this.colorLUT = buildPaletteLUT(palette);
    this.paletteSpec = palette;
    // sumRGB has the old palette's colors baked into it, so — unlike a
    // tone-map param — this can't be re-applied to the existing accumulation;
    // it has to accumulate afresh. Same restart path setSupersample uses (the
    // size is unchanged, so this reallocates an identical-size histogram).
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /**
   * Stage the document's latest shared color inputs. A flat Flame never reads
   * them, and a structural primary palette overrides them, so neither case
   * discards useful accumulation. A 4D legacy session bakes `fourDColor`
   * (including active contrast/ramp/axis inputs) into sumRGB and therefore
   * restarts through the
   * same accumulation-only path as `setPalette`; geometry, projection and the
   * frozen view remain intact.
   */
  private setColorInputs(inputs: RenderColorInputs): void {
    if (!this.hasGeometry()) return;
    const unchanged = sameFourDRenderColorInputs(
      {
        colorMode: this.fourDColorMode,
        colorGamma: this.fourDColorGamma,
        rampPalette: this.fourDRampPalette,
        positionAxisColors: this.fourDPositionAxisColors,
      },
      inputs.fourD,
    );
    this.fourDColorMode = inputs.fourD.colorMode;
    this.fourDColorGamma = inputs.fourD.colorGamma ?? 1;
    this.fourDRampPalette = inputs.fourD.rampPalette;
    this.fourDPositionAxisColors = inputs.fourD.positionAxisColors;
    if (!this.is4D || this.paletteSpec !== "legacy" || unchanged) return;
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /**
   * Replace only the balloon's baked colors. Like the primary palette, an
   * active echo requires a fresh histogram because sumRGB already contains
   * the old colors. With no echo, retain the exact no-work path: the setting
   * cannot affect this session and a later enable arrives via a new `start`.
   */
  private setBalloonPalette(palette: PaletteSpec | undefined): void {
    if (!this.hasGeometry()) return;
    if (!this.balloonEcho) {
      this.balloonColorLUT = null;
      return;
    }
    this.balloonColorLUT =
      palette === undefined ? null : buildPaletteLUT(palette);
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /**
   * Apply one settled manual 4D pose edit to the active render. Projection,
   * slice weight and active Classic W-ramp color are baked into the histogram,
   * so every spatial endpoint change discards it through the ordinary
   * generation-aware restart path. An inert slice-relative-color endpoint is
   * staged until the color path consumes it. The entry centre and camera
   * remain the session's; signed-w normalization is recomputed here from the
   * retained entry support rather than trusted to the caller's current
   * document.
   */
  private setFourDView(view: FourDWorkerView): void {
    if (
      !this.is4D ||
      !this.hasGeometry() ||
      this.fourDWorkerView === null ||
      sameFourDWorkerView(this.fourDWorkerView, view)
    ) {
      return;
    }

    const relativeColorOnly = sameFourDWorkerSpatialView(
      this.fourDWorkerView,
      view,
    );
    this.fourDWorkerView = { ...view, rotor: [...view.rotor] };
    if (relativeColorOnly) {
      this.fourDView = {
        ...this.fourDView!,
        sliceRelativeColor: view.sliceRelativeColor,
      };
      // A structural primary palette overrides the 4D mode altogether, and
      // the attribute modes never read the W-ramp remap. Keep the endpoint
      // staged so a later return to Classic W-ramp sees it, without throwing
      // away accumulation that cannot change yet.
      if (
        this.paletteSpec !== "legacy" ||
        fourDColorNeedsAttribute(this.fourDColorMode)
      ) {
        return;
      }
      this.startAccumulation(
        this.lastRequestedSupersample ?? this.effectiveSupersample,
      );
      return;
    }

    this.applyPointTilingViewPolicy();
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /**
   * The motion-clip export's flat camera commit: replace the projection the
   * `start` command froze and restart the accumulation, so the next chunk
   * re-projects the attractor from the new camera (`this.projection` is read
   * at backend-creation time, exactly where the restart re-creates it). The
   * 3D sibling of `setFourDView`'s restart, and refused symmetrically: a 4D
   * session's camera is composed into `projection4` and owned by
   * `setFourDView`, and a session without geometry has nothing to
   * re-project. An unchanged projection no-ops — the driver only posts
   * frames whose camera actually moved, but the equality guard keeps a
   * redundant post from discarding a converging frame for nothing.
   */
  private setProjection(projection: Mat4): void {
    if (
      this.is4D ||
      !this.hasGeometry() ||
      this.projection === null ||
      sameProjection(this.projection, projection)
    ) {
      return;
    }
    this.projection = projection;
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /** Live kaleidoscope change. Both dimensions rebuild their own prepared
   * game (the 4D path has `postRotations`/base-map bookkeeping of its
   * own, so this is no longer 3D-only) and restart the accumulation. */
  private setSymmetry(
    order: number,
    plane: SymmetryPlane,
    twist: number,
  ): void {
    if (!this.hasGeometry()) return; // no active session yet.
    if (
      order === this.symmetryOrder &&
      plane === this.symmetryPlane &&
      twist === this.symmetryTwist &&
      this.symmetryBlend === undefined
    ) {
      return;
    }
    this.symmetryOrder = order;
    this.symmetryPlane = plane;
    this.symmetryTwist = twist;
    this.symmetryBlend = undefined;
    if (this.is4D) {
      this.prepared4 = prepareChaosGame4(
        this.baseTransforms4,
        this.baseFinalTransform4,
        this.symmetry(),
        this.hybridSchedule,
        this.depthLift,
      );
    } else {
      this.prepared = prepareChaosGame(
        this.baseTransforms,
        this.baseFinalTransform,
        this.symmetry3D(),
        this.hybridSchedule,
        this.depthLift,
      );
    }
    this.refreshBalloonBall();
    this.resolvePointTiling();
    // The accumulated color sums (and the slot layout itself) assume the OLD
    // geometry — symmetry changes which slots exist, not just a tone-map
    // parameter — so, like setPalette, this can't be re-applied to the
    // existing accumulation; it has to accumulate afresh. Same restart path
    // setSupersample/setPalette use (the display size is unchanged, so this
    // reallocates an identical-size histogram).
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  /** See the `setSystem` command's doc. Re-runs exactly the geometry half
   * of {@link start} (prepare, per-transform colors, GPU slot capacity,
   * point-tiling resolution) against the retained view, then restarts. */
  private setSystem(
    cmd: Extract<FlameWorkerCommand, { type: "setSystem" }>,
  ): void {
    if (!this.hasGeometry()) return; // no active session yet.
    if ((cmd.fourD !== undefined) !== this.is4D) {
      this.log(
        "Flame: setSystem refused — the system's dimension differs from the " +
          "session's; the main thread must re-enter the render.",
      );
      return;
    }
    this.baseTransforms = cmd.transforms;
    this.baseFinalTransform = cmd.finalTransform;
    this.symmetryOrder = cmd.order;
    this.symmetryPlane = cmd.plane;
    this.symmetryTwist = cmd.twist ?? 0;
    this.symmetryBlend = cmd.blend;
    this.hybridSchedule = cmd.schedule ?? null;
    this.depthLift = cmd.depthLift ?? null;
    this.prepared = prepareChaosGame(
      cmd.transforms,
      cmd.finalTransform,
      this.symmetry3D(),
      this.hybridSchedule,
      this.depthLift,
    );
    if (cmd.fourD) {
      this.baseTransforms4 = cmd.fourD.transforms4;
      this.baseFinalTransform4 = cmd.fourD.finalTransform4;
      this.prepared4 = prepareChaosGame4(
        cmd.fourD.transforms4,
        cmd.fourD.finalTransform4,
        this.symmetry(),
        this.hybridSchedule,
        this.depthLift,
      );
    }
    this.palette = transformColors(
      cmd.transforms.length,
      cmd.transforms.map((t) => t.colorIndex),
    );
    this.slotCapacityOverflow = this.is4D
      ? findSlotCapacityOverflow([
          ...this.baseTransforms4.map((t) => t.variations),
          this.baseFinalTransform4?.variations,
        ])
      : findSlotCapacityOverflow([
          ...this.baseTransforms.map((t) => t.variations),
          this.baseFinalTransform?.variations,
        ]);
    if (cmd.projection) this.projection = cmd.projection;
    if (cmd.fourDView && this.is4D) {
      this.fourDWorkerView = {
        ...cmd.fourDView,
        rotor: [...cmd.fourDView.rotor],
      };
    }
    if (cmd.look) {
      const look = cmd.look;
      this.colorLUT = buildPaletteLUT(look.palette);
      this.paletteSpec = look.palette;
      this.tonemapParams = {
        ...this.tonemapParams,
        exposure: look.exposure,
        gamma: look.gamma,
        vibrancy: look.vibrancy,
        highlightPower: look.highlightPower,
      };
      if (look.highlightPower === undefined) {
        delete this.tonemapParams.highlightPower;
      }
      this.estimatorParams = {
        estimatorRadius: look.estimatorRadius,
        estimatorMinimumRadius: look.estimatorMinimumRadius,
        estimatorCurve: look.estimatorCurve,
      };
    }
    this.refreshBalloonBall();
    this.resolvePointTiling();
    if (cmd.seed !== undefined) this.rng = mulberry32(cmd.seed);
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
  }

  private ensureRunning(): void {
    if (this.running) return;
    if (!this.hasGeometry()) return;
    if (this.iterationsDone >= this.iterationsBudget) return;
    this.running = true;
    this.schedule(() => {
      void this.runChunk();
    });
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
   * Reads the session's own geometry fields rather than taking them as
   * parameters: it is only ever called synchronously from `runChunk`, after
   * `hasGeometry()` has confirmed the current dimension's fields are
   * populated — and if a restart lands while a (GPU) creation is in flight,
   * `runChunk`'s generation re-check destroys whatever comes back, so a
   * stale read can never be installed.
   */
  private createBackend():
    FlameAccumBackend | Promise<FlameAccumBackend | null> {
    if (this.gpuEligible()) {
      if (this.is4D) {
        return this.createGpuBackend4WithFallback(this.createGpuBackend4!);
      }
      return this.createGpuBackendWithFallback(this.createGpuBackend!);
    }
    return this.is4D ? this.makeCpu4DBackend() : this.makeCpuBackend();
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
  private handleGpuFailure(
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
    this.startAccumulation(
      this.lastRequestedSupersample ?? this.effectiveSupersample,
    );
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

  /** Non-null assertions throughout: only ever called (via
   * {@link createBackend}) after `hasGeometry()` has confirmed the 3D
   * fields are populated — the same "trust `start`'s invariant" discipline
   * this method has always applied to `this.accumWidth`/`this.palette`. */
  private makeCpuBackend(): FlameAccumBackend {
    return new CpuFlameBackend(
      this.accumulate,
      this.prepared!,
      this.projection!,
      this.accumWidth,
      this.accumHeight,
      this.palette,
      this.rng,
      this.colorLUT,
      this.balloonEcho,
      this.balloonColorLUT,
      this.pointTilingPlan,
    );
  }

  /** The 4D counterpart of {@link makeCpuBackend} — same non-null-assertion
   * discipline (`hasGeometry()` has confirmed `prepared4`/`projection4`/
   * `fourDView`, and `startAccumulation` populates `fourDColor` alongside
   * them before any chunk can run). */
  private makeCpu4DBackend(): Cpu4DFlameBackend {
    return new Cpu4DFlameBackend(
      this.prepared4!,
      this.projection4!,
      this.fourDView!,
      this.accumWidth,
      this.accumHeight,
      this.rng,
      this.fourDColor!,
      this.balloonEcho,
      this.balloonEcho ? this.rotorProjection4! : undefined,
      this.balloonEcho ? this.projection! : undefined,
      this.balloonColorLUT,
      this.pointTilingPlan,
    );
  }

  /** Assembles a {@link GpuBackendRequest} from the session's retained
   * "last start" state — see that type's doc for the per-restart `seed`.
   * Same non-null-assertion discipline as {@link makeCpuBackend}, and the
   * same field-free shape as {@link buildGpuBackendRequest4}
   * (`createBackend` is arg-free; a lingering `projection` parameter here
   * would suggest a per-call value where there is only the session's own). */
  private buildGpuBackendRequest(): GpuBackendRequest {
    const symmetry = this.symmetry3D();
    return {
      transforms: this.baseTransforms,
      finalTransform: this.baseFinalTransform,
      order: symmetry.order,
      plane: symmetry.plane,
      ...(symmetry.blend !== undefined ? { blend: symmetry.blend } : {}),
      palette: this.paletteSpec,
      projection: this.projection!,
      echo: this.balloonEcho,
      echoColorLUT: this.balloonColorLUT ?? undefined,
      schedule: this.hybridSchedule,
      depthLift: this.depthLift,
      pointTilingPlan: this.pointTilingPlan,
      width: this.accumWidth,
      height: this.accumHeight,
      seed: Math.floor(this.rng() * 0x100000000) >>> 0,
      displayWidth: this.width,
      displayHeight: this.height,
      progressiveFilterRadius: FLAME_FILTER_RADIUS,
    };
  }

  /** The 4D twin of {@link buildGpuBackendRequest}. Non-null
   * assertions per {@link makeCpu4DBackend}'s discipline; `fourDColor` is
   * rebuilt by every `startAccumulation`, so the request always carries the
   * CURRENT palette/color-mode dispatch, exactly like the CPU backend. */
  private buildGpuBackendRequest4(): GpuBackendRequest4 {
    return {
      transforms4: this.baseTransforms4,
      finalTransform4: this.baseFinalTransform4,
      order: this.symmetryOrder,
      plane: this.symmetryPlane,
      twist: this.symmetryTwist,
      ...(this.symmetryBlend !== undefined
        ? { blend: this.symmetryBlend }
        : {}),
      projection: this.projection4!,
      rotorProjection: this.balloonEcho ? this.rotorProjection4! : undefined,
      cameraProjection: this.balloonEcho ? this.projection! : undefined,
      echo: this.balloonEcho,
      echoColorLUT: this.balloonColorLUT ?? undefined,
      schedule: this.hybridSchedule,
      depthLift: this.depthLift,
      pointTilingPlan: this.pointTilingPlan,
      view: this.fourDView!,
      color: this.fourDColor!,
      width: this.accumWidth,
      height: this.accumHeight,
      seed: Math.floor(this.rng() * 0x100000000) >>> 0,
      displayWidth: this.width,
      displayHeight: this.height,
      progressiveFilterRadius: FLAME_FILTER_RADIUS,
    };
  }

  /**
   * Advance the current accumulation by one chunk, refresh the display on
   * the throttled cadence, and reschedule until the iteration budget is
   * met. `async` so a GPU backend's genuinely-asynchronous
   * accumulate/snapshot/creation calls can be awaited — but every `await`
   * below is guarded by `isPromiseLike` (see its doc), so a CPU-only
   * accumulation never actually suspends: it runs exactly as synchronously
   * as a CPU-only accumulation always has, which is what lets
   * flame-worker-core.test.ts's synchronous `scheduler.drain()` keep
   * driving every CPU-only test to completion unmodified — an
   * unconditional `await` here would instead make even a CPU chunk yield to
   * the microtask queue, and a plain synchronous `while` loop can never
   * catch that continuation (see `isPromiseLike`'s doc).
   *
   * Generation handling: `gen` is this call's accumulation
   * identity, captured on entry. Because backend creation and accumulation
   * can both genuinely suspend (the GPU paths), a `setSupersample`/
   * `setPalette`/`setFourDView`/`setSymmetry`/OOM-ratchet/GPU-failure restart can land on
   * `this` WHILE this call is suspended — `startAccumulation` bumps
   * `this.generation`, destroys `this.backend`, and — because `this.running`
   * is still `true` (this very call hasn't returned yet) — its own
   * `ensureRunning()` no-ops, leaving THIS call as the only thing that will
   * ever reschedule the loop. So every point below that resumes from an
   * `await` re-checks `gen !== this.generation` and, if superseded, cleans
   * up anything only this stale call owns (an orphaned just-created
   * backend nobody has installed yet) and calls `this.running = false;
   * this.ensureRunning();` — which this time actually schedules the new
   * generation's first chunk, hanging the loop off to it rather than
   * letting it die or double-running it.
   */
  private async runChunk(): Promise<void> {
    const gen = this.generation;
    // Re-checked here, not just in ensureRunning's gate before scheduling:
    // a chunk already scheduled runs regardless of what happens in between
    // (JS is single-threaded, but a `setIterationsBudget` command handled
    // before this chunk fires doesn't retroactively unschedule it).
    // `hasGeometry()` covers whichever dimension this session runs in (this
    // one loop drives 3D and 4D alike; see `createBackend`).
    if (!this.hasGeometry()) {
      this.running = false;
      return;
    }

    // A budget LOWERED below iterationsDone in the meantime (or one that was
    // never raised past it) must stop here too — without this,
    // `iterationsBudget - iterationsDone` below goes negative and silently
    // corrupts the progress count instead of just finishing. Split out from
    // the prepared/projection bail above: unlike that,
    // this case may still owe the finished-frame adaptive display — a
    // snapshotDisplay-capable (GPU) backend's progressive due ticks
    // deliberately never refresh `this.histogram` (see
    // FlameAccumBackend.snapshotDisplay's doc), so `setIterationsBudget`'s
    // lowered-mid-render branch can't safely redisplay from it itself (see
    // that branch's own doc) — THIS pending chunk (guaranteed to run, since
    // mid-render implies `running` was true when the budget changed) is
    // where that finished frame actually gets produced instead.
    // `finalFrameDisplayed` (see its doc) makes this idempotent: a chunk
    // that re-enters here after the render is already fully displayed just
    // bails, without redoing the fetch+rebuild+send.
    if (this.iterationsDone >= this.iterationsBudget) {
      if (!this.finalFrameDisplayed && this.backend !== null) {
        const backend = this.backend;
        let snap: FlameHistogram;
        try {
          const snapResult = backend.snapshot();
          snap = isPromiseLike(snapResult) ? await snapResult : snapResult;
        } catch (e) {
          // Mirrors the due branch's own finished-snapshot catch below
          // exactly (gen-recheck first, then the GPU-recovery / CPU-error
          // split) — kept as a separate, inline copy rather than a shared
          // helper: the two call sites sit in different control-flow
          // shapes (this one always bails outright; the due branch's falls
          // through to the reschedule-or-stop tail), and threading a helper
          // through both would either flatten that difference back out via
          // an extra tri-state return value or muddy the generation dance
          // this method's own doc describes — inline duplication reads more
          // clearly here than the abstraction would.
          if (gen !== this.generation) {
            this.running = false;
            this.ensureRunning();
            return;
          }
          if (backend.kind === "gpu") {
            this.handleGpuFailure(e, "midrender", "GPU snapshot");
            this.running = false;
            this.ensureRunning();
          } else {
            this.running = false;
            this.emit({ type: "error", message: describeError(e) });
          }
          return;
        }
        if (gen !== this.generation) {
          this.running = false;
          this.ensureRunning();
          return;
        }
        this.histogram = snap;
        // Starts the banded adaptive pass, which latches `finalFrameDisplayed`
        // and sends the frame when it completes — see beginAdaptiveRebuild.
        this.rebuildDisplay(true);
      }
      // backend === null here means the budget was lowered before any chunk
      // ever ran this accumulation — nothing has been accumulated yet, so
      // there is nothing to display; bail as today.
      this.running = false;
      return;
    }

    // Lazily bring up this accumulation's backend — not in
    // startAccumulation, which is a synchronous command handler and can't
    // await the (possibly async) GPU factory.
    if (this.backend === null) {
      const createdResult = this.createBackend();
      const created = isPromiseLike(createdResult)
        ? await createdResult
        : createdResult;
      if (created === null || gen !== this.generation) {
        // Superseded while the factory was in flight — by a live command's
        // restart, or (`null`) by the factory's own failure ladder
        // restarting at a smaller supersample (see this method's doc and
        // handleGpuFailure). Nobody else references `created` — it was
        // never installed as `this.backend` — so release it now rather
        // than leak it (a no-op for CPU, real cleanup for GPU).
        created?.destroy();
        this.running = false;
        this.ensureRunning();
        return;
      }
      this.backend = created;
      // A GPU backend just came up: its dispatch granularity dwarfs a CPU
      // chunk (see FLAME_GPU_CHUNK_INITIAL's doc) — bump off the CPU-sized
      // value startAccumulation just reset chunkSize to, rather than wait
      // for adaptChunkSize to climb there one 2x step at a time. The
      // equality check is always true here in practice (backend creation
      // only ever happens immediately after that reset, before anything
      // else can touch chunkSize) — kept explicit rather than unconditional
      // so the intent ("bump only the first GPU chunk after a backend
      // comes up") reads directly at the call site instead of leaning on
      // that ordering invariant silently.
      if (created.kind === "gpu" && this.chunkSize === this.initialChunkSize) {
        this.chunkSize = FLAME_GPU_CHUNK_INITIAL;
      }
      this.emit({
        type: "backend",
        backend: created.kind,
        adapter: created.adapterLabel,
        software: created.software,
        ...(created.kind === "cpu" &&
        this.slotCapacityOverflow !== null &&
        this.gpuAvailable()
          ? { cpuReason: "variation-lanes" as const }
          : {}),
      });
    }
    const backend = this.backend;

    // Instrumentation: this chunk's steady-state start (AFTER any
    // one-time backend creation above, so backend-bring-up cost isn't charged
    // to steady-state throughput) and the scheduling gap since the previous
    // chunk's work ended. Both guarded — a non-instrumented run reads the
    // clock exactly where it always did (t0/t1 around accumulate).
    const tEntry = this.instrument ? this.now() : 0;
    const gapMs =
      this.instrument && this.lastChunkEndAt !== undefined
        ? tEntry - this.lastChunkEndAt
        : 0;

    const chunk = Math.min(
      this.chunkSize,
      this.iterationsBudget - this.iterationsDone,
    );
    // Only the FIRST accumulate call for a given backend allocates (inside
    // accumulateFlame, CPU side) — a later call resuming an already-
    // allocated histogram isn't expected to newly fail for memory reasons,
    // so only a fresh-start failure gets the shrink-and-retry treatment
    // below; anything else is a real bug and should surface, not be
    // swallowed. Still exactly `this.histogram === null`, not something
    // read off the backend: the very first chunk after ANY (re)start is
    // unconditionally "due" (`lastDownsampleAt` is freshly `undefined` — see
    // the `due` computation below), so `this.histogram` is always populated
    // from that very chunk's snapshot before `runChunk` can be called
    // again — this session-level flag correctly tracks "fresh start" across
    // every backend. (A snapshotDisplay-capable GPU backend's
    // progressive due ticks leave `this.histogram` unpopulated — see that
    // method's doc — so the "first due chunk populates this.histogram"
    // invariant above doesn't hold universally. It still holds everywhere
    // `wasFreshStart` is actually READ, though: this flag is only ever
    // consulted below, in the CPU-only OOM-ratchet catch, which a GPU
    // backend's `accumulate` failure never reaches — it takes the
    // unconditional `backend.kind === "gpu"` branch first, several lines
    // down. CPU backends never have `snapshotDisplay`, so wherever this
    // flag is read, its computation above holds correctly.)
    const wasFreshStart = this.histogram === null;
    const t0 = this.now();
    let actual: number;
    try {
      const result = backend.accumulate(chunk);
      actual = isPromiseLike(result) ? await result : result;
    } catch (e) {
      if (gen !== this.generation) {
        // Superseded while accumulating — the new generation already owns
        // its own backend/state; this stale failure carries nothing useful.
        this.running = false;
        this.ensureRunning();
        return;
      }
      if (backend.kind === "gpu") {
        // GPU failure recovery: a GPU accumulate failure at a big
        // supersample IS very often a size signal — measured
        // allocation ceilings far below reported limits, moving with live
        // memory pressure, and surfacing mid-render when create-time scopes
        // miss them — so handleGpuFailure's ladder retries smaller ON the
        // GPU (then one fresh-device retry, then the permanent CPU ratchet).
        this.handleGpuFailure(e, "midrender", "GPU accumulation");
        this.running = false;
        this.ensureRunning();
        return;
      }
      this.running = false;
      if (wasFreshStart && this.effectiveSupersample > 1) {
        // The proactive budget estimate (clampSupersampleToBudget) wasn't
        // conservative enough for this device at this size — learn that and
        // retry smaller, rather than failing every attempt forever.
        // requested state (the user's slider) is untouched: this is a
        // capability ceiling, not the user's request.
        this.maxSafeSupersample = this.effectiveSupersample - 1;
        this.startAccumulation(
          this.lastRequestedSupersample ?? this.effectiveSupersample,
        );
      } else {
        // Nothing smaller left to fall back to (already at 1x), or this
        // wasn't even a fresh allocation — surface it; the main thread
        // returns to the explorer rather than retrying forever.
        this.emit({ type: "error", message: describeError(e) });
      }
      return;
    }
    if (gen !== this.generation) {
      // Succeeded, but superseded while in flight — discard the result
      // rather than folding a stale generation's work into the new one's
      // iterationsDone/histogram.
      this.running = false;
      this.ensureRunning();
      return;
    }

    const t1 = this.now();
    // `actual`, not `chunk`: a backend may retire MORE than it was asked
    // for (GPU rounds up to its dispatch granularity — see
    // FlameAccumBackend's doc) — iterationsDone may end up slightly ABOVE
    // iterationsBudget, which is fine: the `finished`/`due` checks below
    // only ever compare `>=`.
    this.iterationsDone += actual;
    this.adaptChunkSize(t1 - t0);

    const finished = this.iterationsDone >= this.iterationsBudget;
    const due =
      finished ||
      this.lastDownsampleAt === undefined ||
      t1 - this.lastDownsampleAt >= FLAME_REDISPLAY_INTERVAL_MS;
    // Bracket the WHOLE redisplay (readback + convert + display) so its
    // cost is attributed apart from accumulate. Reading the clock here (not
    // inside the branches) leaves their control flow untouched; a superseded/
    // failed readback returns early and never reaches the meter feed below.
    const tReadback0 = this.instrument && due ? this.now() : 0;
    if (due) {
      if (!finished && backend.snapshotDisplay !== undefined) {
        // GPU progressive display path: the downsample runs
        // resident on the device, reading back only a display-resolution
        // histogram — no full w*h*ss^2 readback + CPU downsampleFlame every
        // tick (see FlameAccumBackend.snapshotDisplay's doc). `this.histogram`
        // is deliberately NOT refreshed here: only the full-snapshot branch
        // below (which this `!finished` guard always routes away from while
        // a GPU backend is still mid-render) and the budget-met entry bail
        // above ever populate it.
        const { slot, index } = this.takeDisplaySlot();
        let result: FlameHistogram;
        try {
          const resultOrPromise = backend.snapshotDisplay(slot);
          result = isPromiseLike(resultOrPromise)
            ? await resultOrPromise
            : resultOrPromise;
        } catch (e) {
          // Mirrors the full-snapshot catch below (gen-recheck first, then
          // the GPU recovery ladder) but with no CPU flavor to fall through
          // to: `snapshotDisplay` only ever exists on a GPU backend (see
          // that method's doc — the CPU backend never implements it), so
          // routing to handleGpuFailure unconditionally (rather than
          // branching on `backend.kind`, as the other two catches in this
          // method do) is exact, not a simplifying assumption.
          if (gen !== this.generation) {
            this.running = false;
            this.ensureRunning();
            return;
          }
          this.handleGpuFailure(e, "midrender", "GPU display downsample");
          this.running = false;
          this.ensureRunning();
          return;
        }
        if (gen !== this.generation) {
          this.running = false;
          this.ensureRunning();
          return;
        }
        this.displayHistogram = result;
        this.lastDisplaySlot = index;
        this.lastDownsampleAt = t1;
        this.sendProgress();
      } else {
        let snap: FlameHistogram;
        try {
          const snapResult = backend.snapshot();
          snap = isPromiseLike(snapResult) ? await snapResult : snapResult;
        } catch (e) {
          // Mirrors the accumulate catch above: a GPU readback can fail on
          // its own (e.g. a device lost between a successful accumulate and
          // this snapshot) independently of accumulate ever failing, and
          // letting that rejection escape `runChunk` unhandled would trip
          // the main thread's generic worker.onerror ("crashed") path
          // instead of the graceful fallback accumulate failures get for the
          // exact same underlying event — inconsistent recovery for the same
          // failure.
          if (gen !== this.generation) {
            this.running = false;
            this.ensureRunning();
            return;
          }
          if (backend.kind === "gpu") {
            this.handleGpuFailure(e, "midrender", "GPU snapshot");
            this.running = false;
            this.ensureRunning();
          } else {
            // CpuFlameBackend.snapshot only throws on a broken invariant (see
            // its doc) — not a retryable/ratchetable condition like the CPU
            // accumulate OOM path above — so there is nothing smaller to try;
            // surface it exactly like the accumulate catch's own CPU branch.
            this.running = false;
            this.emit({ type: "error", message: describeError(e) });
          }
          return;
        }
        if (gen !== this.generation) {
          this.running = false;
          this.ensureRunning();
          return;
        }
        this.histogram = snap;
        this.rebuildDisplay(finished);
        this.lastDownsampleAt = t1;
        // A progressive redisplay (CPU backend, not finished) is synchronous
        // and is sent right here, as always. The FINISHED adaptive pass is
        // banded: it owns the send and the `finalFrameDisplayed` latch, and
        // completes on a later scheduled band — see beginAdaptiveRebuild.
        if (!finished) this.sendProgress();
      }
    }

    // Feed this chunk's phase timings to the meter and periodically log
    // a summary. Reaching here means the chunk's accumulate (and any due
    // redisplay) both succeeded for the current generation. `now` also stamps
    // the chunk's end so the NEXT chunk can attribute the scheduling gap.
    if (this.instrument && this.perf) {
      const now = this.now();
      const summary = this.perf.record({
        accumulateMs: t1 - t0,
        iterations: actual,
        readbackMs: due ? now - tReadback0 : 0,
        gapMs,
        wallMs: now - tEntry,
        chunkSize: this.chunkSize,
        backendKind: backend.kind,
      });
      if (summary !== null) this.log(summary);
      this.lastChunkEndAt = now;
    }

    if (finished) {
      this.running = false;
    } else {
      this.schedule(() => {
        void this.runChunk();
      });
    }
  }

  private adaptChunkSize(elapsed: number): void {
    if (elapsed <= 0) return;
    // Damped multiplicative correction (capped to 0.5x-2x per chunk) so one
    // slow chunk (e.g. a GC pause) doesn't overcorrect wildly. Target/bounds
    // are picked by the CURRENT backend's kind (see the FLAME_GPU_* consts'
    // doc for why the GPU numbers are so much larger); falls back to the CPU
    // numbers if somehow called with no backend up yet, though in practice
    // this only ever runs right after a successful accumulate, which always
    // has one.
    const gpu = this.backend?.kind === "gpu";
    const budgetMs = gpu ? FLAME_GPU_FRAME_BUDGET_MS : FLAME_FRAME_BUDGET_MS;
    const minChunk = gpu ? FLAME_GPU_CHUNK_MIN : FLAME_CHUNK_MIN;
    const maxChunk = gpu ? FLAME_GPU_CHUNK_MAX : FLAME_CHUNK_MAX;
    const scale = Math.min(2, Math.max(0.5, budgetMs / elapsed));
    this.chunkSize = Math.round(
      Math.min(maxChunk, Math.max(minChunk, this.chunkSize * scale)),
    );
  }

  /**
   * Advance the display-slot cursor and return the slot the caller should
   * write into next, plus its index — the slot-cycling dance `rebuildDisplay`
   * (the CPU/finished-frame downsample path) and the GPU progressive display
   * path (`runChunk`'s due branch) both need identically: cycles
   * {@link displaySlots} (the SAB-backed double buffer in shared mode, or the
   * one locally-owned reused histogram in transfer mode). The caller records
   * the index into {@link lastDisplaySlot} only once its write is COMPLETE —
   * the banded adaptive pass does so on its final band — so a `sharedFrame`
   * notice can never name a slot still being written.
   */
  private takeDisplaySlot(): { slot: FlameHistogram; index: number } {
    const index = this.nextDisplaySlot;
    this.nextDisplaySlot = (index + 1) % this.displaySlots.length;
    return { slot: this.displaySlots[index], index };
  }

  /**
   * Rebuild `displayHistogram` from the current (full-resolution)
   * `histogram`. `adaptive` picks the filter and the shape of the work: the
   * full density-estimation pass is O(width * height * radius^2) and runs as
   * a banded, scheduler-yielding job ({@link beginAdaptiveRebuild}) so it can
   * report determinate progress and let live commands supersede it — cheap
   * enough to pay ONCE on the finished frame, but not on every throttled
   * progressive redisplay while still accumulating (that loop's whole reason
   * to be throttled at all). The cheap fixed-radius filter covers every
   * preview tick instead, synchronously; see `downsampleFlame`'s and
   * `adaptiveDownsampleFlame`'s docs for why the two coexist rather than one
   * replacing the other.
   */
  private rebuildDisplay(adaptive: boolean): void {
    if (!this.histogram) return;
    if (adaptive) {
      this.beginAdaptiveRebuild();
      return;
    }
    const { slot, index } = this.takeDisplaySlot();
    this.displayHistogram = downsampleFlame(
      this.histogram,
      this.width,
      this.height,
      FLAME_FILTER_RADIUS,
      slot,
    );
    this.lastDisplaySlot = index;
  }

  /**
   * Start the finished-frame adaptive density-estimation pass. Two engines
   * can own it, chosen here:
   *
   * - A backend with {@link FlameAccumBackend.adaptiveDisplay} (GPU
   *   accumulation) runs the pass on the device, in row bands that report
   *   the same whole-number work units and are re-checked for supersession
   *   between bands; any non-abort failure falls back to the CPU job below,
   *   into the SAME slot, under the same pass id.
   * - Otherwise (CPU accumulation, or a fallback) the banded CPU job of
   *   `flame-adaptive.ts`'s `createAdaptiveDownsampleJob` runs exactly as before:
   *   plan synchronously (fixing the work total), run the FIRST band inline
   *   (so a quick pass still finishes in the caller's own tick, exactly as
   *   the pre-banding synchronous pass did), then one band per scheduled
   *   task, emitting throttled `estimateProgress` events and finishing with
   *   the frame itself.
   *
   * SUPERSESSION, in three layers, all checked before any work or emission —
   * so nothing from a stale pass can reach the display or the UI:
   * - `estimateRunId`: a newer pass exists (a live estimator edit, or the
   *   deferred re-estimate it queued), so this one stops; the newer pass has
   *   already taken its own display slot and emits its own pulse/total.
   * - `generation`: an accumulation restart (palette/supersample/symmetry/
   *   fourD view/backend fallback) owns the session now; its own finished
   *   frame will refresh the display when it converges.
   * - `running`: accumulation resumed under the SAME generation (a raised
   *   budget — see `setIterationsBudget`), so this pass is estimating a
   *   histogram about to be extended; that command cleared
   *   `finalFrameDisplayed`, and the resumed render's own finished pass will
   *   follow. Checked on every band but the first — the first band runs
   *   while a chunk is legitimately executing, or queued behind a lowered
   *   budget.
   *
   * `finalFrameDisplayed` is latched HERE, at pass start, not at completion:
   * it means "the finished-frame adaptive display for this
   * accumulation+budget is owned", which keeps `runChunk`'s budget-met entry
   * bail from fetching a snapshot and starting a second pass while this one
   * is still running. `lastDisplaySlot`/`displayHistogram` are only moved on
   * completion (see {@link takeDisplaySlot}), so no reader can observe the
   * half-written slot.
   */
  private beginAdaptiveRebuild(): void {
    if (!this.histogram) return;
    const { slot, index } = this.takeDisplaySlot();
    const runId = ++this.estimateRunId;
    const gen = this.generation;
    this.finalFrameDisplayed = true;
    this.lastEstimateProgressAt = undefined;
    // The pulse goes out BEFORE the plan/upload below so the UI is busy
    // across it; the plan is synchronous by design — it must fix `total`
    // before the first number can be reported — and costs no more than the
    // old inline per-cell work did (see the job's doc).
    this.emit({ type: "estimating" });
    const backend = this.backend;
    if (backend?.adaptiveDisplay !== undefined) {
      this.beginGpuAdaptiveRebuild(backend, slot, index, runId, gen);
      return;
    }
    this.beginCpuAdaptiveRebuild(slot, index, runId, gen);
  }

  /** {@link beginAdaptiveRebuild}'s CPU arm — the banded oracle job. Also
   * the fallback a failed GPU pass lands in (see
   * {@link handleGpuAdaptiveFailure}), which is why the `estimating` pulse
   * is the CALLER's: a fallback must not re-announce. */
  private beginCpuAdaptiveRebuild(
    slot: FlameHistogram,
    index: number,
    runId: number,
    gen: number,
  ): void {
    const histogram = this.histogram;
    if (!histogram) return;
    const job = createAdaptiveDownsampleJob(
      histogram,
      this.width,
      this.height,
      this.estimatorParams,
      slot,
    );
    const runBand = (inline: boolean): void => {
      if (
        runId !== this.estimateRunId ||
        gen !== this.generation ||
        // The inline first band runs inside the caller's own tick, where
        // `running` is legitimately true (a chunk is executing, or a
        // chunk is already queued behind a lowered budget). Only a
        // SCHEDULED band treats a raised `running` as "accumulation
        // resumed after this pass started" and stops.
        (!inline && this.running)
      ) {
        return;
      }
      const finished = job.run(this.estimateBandWork);
      if (finished) {
        this.displayHistogram = job.result();
        this.lastDisplaySlot = index;
        // Close a determinate sequence, but only one that actually started:
        // a pass quick enough to finish in the first band emits no
        // `estimateProgress` at all (the frame event follows directly), so a
        // common quick pass looks exactly as it did before banding.
        if (this.lastEstimateProgressAt !== undefined) {
          this.emit({
            type: "estimateProgress",
            done: job.done,
            total: job.total,
          });
        }
        this.sendProgress();
        return;
      }
      const now = this.now();
      if (
        this.lastEstimateProgressAt === undefined ||
        now - this.lastEstimateProgressAt >= FLAME_REDISPLAY_INTERVAL_MS
      ) {
        this.lastEstimateProgressAt = now;
        this.emit({
          type: "estimateProgress",
          done: job.done,
          total: job.total,
        });
      }
      this.schedule(() => runBand(false));
    };
    // The first band runs INLINE: a quick pass therefore finishes and sends
    // its frame in the caller's own tick (the pre-banding timing, and what
    // keeps the pulse-only path above event-identical), while a long pass
    // yields from here on. The pulse was posted before the plan, so the main
    // thread paints it while this band crunches.
    runBand(true);
  }

  /**
   * {@link beginAdaptiveRebuild}'s GPU arm: hand the pass to the backend,
   * which drives it in row bands and calls `onBand` after each one. The
   * callback is the between-band supersession check — the GPU counterpart
   * of `runBand`'s guard — and returns `false` to abort (the backend then
   * throws {@link FlameGpuAdaptiveAbortError}, which
   * {@link handleGpuAdaptiveFailure} drops silently).
   */
  private beginGpuAdaptiveRebuild(
    backend: FlameAccumBackend,
    slot: FlameHistogram,
    index: number,
    runId: number,
    gen: number,
  ): void {
    const histogram = this.histogram;
    if (!histogram) return;
    let firstBand = true;
    let sawProgress = false;
    let lastDone = 0;
    let lastTotal = 0;
    const onBand = (done: number, total: number): boolean => {
      if (runId !== this.estimateRunId || gen !== this.generation) return false;
      if (!firstBand && this.running) return false;
      firstBand = false;
      lastDone = done;
      lastTotal = total;
      const now = this.now();
      if (
        this.lastEstimateProgressAt === undefined ||
        now - this.lastEstimateProgressAt >= FLAME_REDISPLAY_INTERVAL_MS
      ) {
        this.lastEstimateProgressAt = now;
        sawProgress = true;
        this.emit({ type: "estimateProgress", done, total });
      }
      return true;
    };
    let result: FlameHistogram | Promise<FlameHistogram>;
    try {
      result = backend.adaptiveDisplay!(
        histogram,
        this.estimatorParams,
        slot,
        onBand,
      );
    } catch (e) {
      this.handleGpuAdaptiveFailure(e, runId, gen, slot, index);
      return;
    }
    if (isPromiseLike(result)) {
      result.then(
        (hist) =>
          this.completeGpuAdaptive(
            hist,
            runId,
            gen,
            index,
            sawProgress,
            lastDone,
            lastTotal,
          ),
        (e: unknown) =>
          this.handleGpuAdaptiveFailure(e, runId, gen, slot, index),
      );
    } else {
      this.completeGpuAdaptive(
        result,
        runId,
        gen,
        index,
        sawProgress,
        lastDone,
        lastTotal,
      );
    }
  }

  /** The GPU pass finished: adopt its display histogram exactly as the CPU
   * job's final band would, under the same supersession re-check (a
   * superseded pass must not move `displayHistogram`/`lastDisplaySlot` or
   * send a frame). `running` is re-checked here too: a budget raise between
   * the last band and this completion resumed accumulation, so the frame
   * would be estimating a histogram that is already being extended. */
  private completeGpuAdaptive(
    hist: FlameHistogram,
    runId: number,
    gen: number,
    index: number,
    sawProgress: boolean,
    done: number,
    total: number,
  ): void {
    if (runId !== this.estimateRunId || gen !== this.generation) return;
    if (this.running) return;
    this.displayHistogram = hist;
    this.lastDisplaySlot = index;
    if (sawProgress) {
      this.emit({ type: "estimateProgress", done, total });
    }
    this.sendProgress();
  }

  /**
   * A GPU adaptive pass failed. Four cases:
   * - Superseded (runId/generation moved): drop, the newer owner has the
   *   slot.
   * - {@link FlameGpuAdaptiveAbortError}: the between-band callback said
   *   superseded (including "accumulation resumed" without a generation
   *   bump) — drop; falling back to the CPU job here would fight the
   *   resumed render.
   * - `running` became true without a newer pass (a budget raise): the
   *   histogram is about to be extended — drop for the same reason.
   * - Anything else: a genuine GPU failure. The CPU job is the oracle AND
   *   the fallback (the standing requirement), so re-run the pass in the
   *   SAME slot under the SAME pass id — its own guards then apply.
   */
  private handleGpuAdaptiveFailure(
    e: unknown,
    runId: number,
    gen: number,
    slot: FlameHistogram,
    index: number,
  ): void {
    if (runId !== this.estimateRunId || gen !== this.generation) return;
    if (e instanceof FlameGpuAdaptiveAbortError) return;
    if (this.running) return;
    this.beginCpuAdaptiveRebuild(slot, index, runId, gen);
  }

  private sendProgress(): void {
    const display = this.displayHistogram;
    if (!display) return;
    if (this.sharedMode) {
      // The frame is already sitting in the shared slot; only scalars cross.
      // This postMessage is also the memory-visibility edge for the slot's
      // bucket writes — see the module doc.
      this.emit({
        type: "sharedFrame",
        slot: this.lastDisplaySlot,
        maxHits: display.maxHits,
        hitMass: display.hitMass,
        iterationsDone: this.iterationsDone,
        iterationsBudget: this.iterationsBudget,
      });
      return;
    }
    const image = tonemapFlame(display, this.tonemapParams);
    this.emit({
      type: "progress",
      iterationsDone: this.iterationsDone,
      iterationsBudget: this.iterationsBudget,
      image,
      width: this.width,
      height: this.height,
    });
  }

  private redisplayNow(): void {
    if (this.displayHistogram) this.sendProgress();
  }

  /** Re-runs the adaptive pass over the frame already in hand with the
   * latest `estimatorParams` (into the next display slot) — the
   * finished-frame counterpart to `redisplayNow`'s "just re-send what's
   * already there", used when the thing that changed affects the downsample
   * itself, not just the tone-map applied after it. Only ever called once
   * accumulation is finished (see call sites — `setEstimatorParam`'s
   * deferred callback re-checks `running`/`generation` itself right before
   * calling this, precisely so that stays true even though the command
   * that queued it may have arrived mid-accumulation), so this IS the
   * finished-frame adaptive display for the current accumulation + budget —
   * the banded pass owns the frame send and the `finalFrameDisplayed` latch
   * on completion (see {@link beginAdaptiveRebuild}). */
  private redisplayWithFreshEstimate(): void {
    if (!this.histogram) return;
    this.rebuildDisplay(true);
  }
}
