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
 * Division of labor: this module owns the DEVICE — acquisition, the
 * per-session pipeline (the DE is frozen at session enter, matching the
 * surface session's snapshot semantics), the bounded pass loop, readback —
 * and returns finished RGBA8 frames. scene.ts owns presentation (DataTexture
 * upload + the shared surface blit to the one WebGL canvas, so capture and
 * the recorder keep working unchanged) and assembles frame specs (camera,
 * tier budgets, live SurfaceParams). main.ts owns routing and choreography
 * (preview/settle cadence, fallback to the WebGL tracer).
 *
 * No Three.js here, deliberately: inputs are plain arrays and numbers, so
 * the module's contract is the kernel's byte-layout contract plus a handful
 * of pure helpers (seed tiling, pass sizing) that carry unit tests.
 *
 * Failure taxonomy follows flame-gpu-backend.ts: a context with no usable
 * WebGPU throws {@link SurfaceComputeUnavailableError} (the session routes
 * to the WebGL tracer — THE fallback); anything else (WGSL compile, device
 * creation) is a plain rejection the session treats the same way. The
 * renderer never attempts its own fallback. `device.lost` latches
 * {@link SurfaceComputeRenderer.lost} and fires `onLost` once — the session
 * re-enters via the WebGL path.
 */

import {
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
  type BackgroundShapeSpec,
} from "../fractal/background-shape";
import type { BulbDE } from "../fractal/bulb-de";
import type { EscapeDE } from "../fractal/escape-de";
import { resolveShapeTrap } from "../fractal/shape-trap";
import { PENTAGRID_UNIFORM_FLOATS } from "../fractal/pentagrid-floor";
import type { ResolvedShapeTrap } from "../fractal/shape-trap";
import type { EscapeDE4 } from "../fractal/escape-de-4d";
import {
  shapeMeshIds,
  shapeSpecsMeshIds,
  type ShapeSpec,
} from "../fractal/shapes";
import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";
import type { MeshAssetId } from "../fractal/mesh-shapes";
import { latticePresentationPolicyOf } from "../fractal/lattice-march";
import {
  isResolvedLatticeTiling,
  resolveTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import {
  FINITE_TRANSPORT_RUNNING,
  FINITE_TRANSPORT_RUNNING_OFFSET,
  SPHERE_INVERSION_POOL_FRESH_BIT,
  SPHERE_INVERSION_POOL_SPEC_BIT,
  SPHERE_INVERSION_POOL_PASS_MASK,
  SPHERE_INVERSION_POOL_RAY_BITS,
  SPHERE_INVERSION_POOL_RAY_MASK,
  sphereInversionPoolWord,
  sphereInversionJointStride,
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_JOINT_STRIDE_OFFSET,
  TRANSPORT_PATH_BYTES,
  resolveSphereInversionTransportChunkPaths,
  transportWorkBytes,
  SPHERE_INVERSION_TRANSPORT_LOG_SLOTS,
  transportLogDataBytes,
  transportLogIndexBytes,
} from "../fractal/finite-transport-work";
import type {
  SurfaceGpu4View,
  SurfaceGpuGroundPlane,
  SurfaceGpuKernelOptions,
  SurfaceGpuRunParams,
  SurfaceGpuShadeParams,
} from "../fractal/surface-de-gpu";
import type { MengerDE } from "../fractal/menger-de";
import type { MengerDE4 } from "../fractal/menger-de-4d";
import type { SphairahedronDE } from "../fractal/sphairahedron-de";
import type { SphairahedronDE4 } from "../fractal/sphairahedron-de-4d";
import {
  packBulbGpuParams,
  packEscape4GpuMaps,
  packEscape4GpuParams,
  packSphereInversion4GpuParams,
  packSphereInversionGpuParams,
  packEscapeGpuMaps,
  packEscapeGpuParams,
  packSurface4GpuParams,
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
  writeSurfaceGpuRootHidden,
  packSurfaceGpuOpticsMaps,
  packSurfaceGpuParams,
  packSurfaceGpuSeed,
  packSurfaceGpuShade,
  packSurfaceGpuShadeMaps,
  packMenger4GpuParams,
  packMengerGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuParams,
  packSphairaGpuTables,
} from "../fractal/surface-de-gpu";
import {
  SURFACE_GPU_LENS4_POST_BYTES,
  SURFACE_GPU_LENS_POST_BYTES,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS4_BALLOON_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BYTES,
  SURFACE_GPU_PARAMS4_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS4_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_TRAP_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_PARAMS_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_TRAP_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_EXHAUSTED,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_PLANE,
  SURFACE_GPU_SEED_PARAMS_BYTES,
  SURFACE_GPU_SEED_WORKGROUP_SIZE,
  SURFACE_GPU_SHADE_BYTES,
  SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES,
  SURFACE_GPU_SHADE_LIGHTING_BYTES,
  SURFACE_GPU_SHADE_OPTICS_BYTES,
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_SKIPPED,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
  SURFACE_GPU_TILING_BYTES,
  surfaceComputeSeedWgsl,
  surfaceDeKernelWgsl,
} from "../fractal/surface-de-gpu";
import { DIELECTRIC_REPLAY_PASSES } from "../fractal/surface-dielectric";
import {
  deHasFolds,
  FOOTPRINT_DEPTH_FLOOR,
  SURFACE_FOLD_BEAM_WIDTH,
  surfaceShadeDeWidth,
  type SurfaceDE,
} from "../fractal/surface-de";
import {
  SURFACE_OPACITY_PREVIEW_STATES,
  surfaceHasRootOpacity,
  surfaceOpacityPasses,
  surfaceOpacityStates,
} from "../fractal/surface-opacity";
import type { SurfaceOpacityState } from "../fractal/surface-opacity";
import {
  SURFACE_BYTE_TO_LIGHT,
  SURFACE_OUTPUT_GAMMA,
  surfaceLightFloats,
  surfaceMeanLight,
  type SurfaceLight,
} from "../fractal/surface-exposure";
import type { SurfaceDE4 } from "../fractal/surface-de-4d";
import type { SphereInversionDE } from "../fractal/sphere-inversion";
import { packSphereInversionGpuTables } from "../fractal/surface-sphere-inversion-gpu";
import type { SphereInversionGpuTables } from "../fractal/surface-sphere-inversion-gpu";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import {
  cloneSurfaceLighting,
  resolveSurfaceLighting,
  surfaceLightingRuntime,
  type SurfaceLighting,
  type SurfaceLightingRuntime,
} from "../fractal/surface-lighting";
import {
  sampleTraceBackgroundImage,
  type TraceBackgroundImage,
} from "../fractal/surface-background-layer";
import {
  deHasFolds4,
  SLAB_COVER_PIECES,
  slabExact4,
  slabSupported4,
  surfaceShadeDeWidth4,
} from "../fractal/surface-de-4d";
import { SURFACE_LENS_SWIRL } from "../fractal/swirl-lens";
import type { ShapeTrap, Vec3 } from "../fractal/types";
import { clamp } from "../fractal/vec";
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_LENS_VIEWS,
  REAL_LIGHT_PASSES,
  REAL_LIGHT_PATHS,
  realLightBlur,
  realLightMistDensity,
  resolveRealLightRig,
  type RealLightLens,
} from "../fractal/real-light";
import { blockTree, packBlocks } from "../fractal/block-de";
import { REAL_LIGHT_BEHIND } from "../fractal/real-light-gpu";
import { gpuDone, gpuUnnoticed } from "./gpu-wait";
import { reachOfBlur, rowsForBlur } from "./real-light-blur";
import { depthInOrdinaryLight, placeAtDepth } from "./surface-focus";
import {
  REAL_LIGHT_CLIP_VIEWS,
  RealLightCompute,
  type RealLightWatch,
} from "./real-light-compute";
import type { RealLightShape, RealLightView } from "./real-light-copy";
import { webgpuAdapterStatus } from "./render-backend";

type SurfaceComputeTraceSink = (line: string) => void;

let surfaceComputeTrace: SurfaceComputeTraceSink | null = null;

/** Opt-in frame-loop tracing: captured once per frame at start. */
export function setSurfaceComputeTrace(
  sink: SurfaceComputeTraceSink | null,
): void {
  surfaceComputeTrace = sink;
}

/**
 * Debug-only pins on the frame loop's sizing dials, read once per
 * frame exactly like the trace sink above: `?surfacemarchchunk=N` forces
 * every march slice to N rays, `?surfacemarchsteps=S` forces the per-ray
 * step budget to S, and `?surfaceshadehits=H` forces every HIT shade
 * batch to H hits — each in place of the measured estimate that normally
 * picks it. `?surfacefencegroup=N` pins the fence group's dispatch count
 * and `?surfacets` pins the MEASUREMENT CURRENCY (see
 * {@link surfaceComputeTimestampsPin}).
 *
 * THEY EXIST BECAUSE A SIZER CANNOT OTHERWISE BE ASKED ITS OWN QUESTION.
 * Both sizers price a dispatch per unit of work, and a per-unit cost is
 * only meaningful where a dispatch has no large fixed cost — the defect
 * the two-term cost model found on the shade side, where the same
 * statistic was measuring the wrong quantity outright. Deciding that
 * means pricing cost against WIDTH, and the widths a sizer picks are
 * picked BY the estimate under test: "THE TABLE ALONE PROVES NOTHING"
 * (docs/surface-compute-renderer.md). A FORCED width is the one lever
 * independent of the model, and until these pins existed the renderer had
 * no such lever at all — every recorded cost-vs-width table in that
 * document is bucketed over widths its own model chose.
 *
 * THEY ARE DIAGNOSTIC KNOBS, NOT BOUNDED ONES, and the bounds they can
 * leave are worth knowing before pointing one at a machine you care
 * about. The WIDTH pins only ever ask for less than the schedule would
 * have allowed on its own — a march slice is still clamped by the
 * remaining active list and the device's dispatch ceiling, a hit batch by
 * the queue and the same ceiling — except that the hit pin deliberately
 * overrides BOTH {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH} and the
 * adaptive capacity, because "is that cap costing us anything" is a
 * question the cap itself would otherwise answer no to; a large enough
 * value therefore buys a single multi-million-hit dispatch and the
 * watchdog conversation that goes with it.
 *
 * The STEPS pin is the one that can ask for MORE. It shrinks the model's
 * march width by the factor it raises the step count, so the pass-target
 * bound rides through — the {@link SURFACE_COMPUTE_MARCH_CHUNK_MIN} floor
 * now bounds RAY·STEPS rather than rays (see {@link marchChunkFor}), so it
 * takes over only where the per-ray·step EMA itself exceeds ~61µs — the
 * cold prior's own scale — instead of widening with the pin as it used to.
 * The real bound above it is the kernel's own `steps >= params.marchSteps`
 * break, not the sizer. Both are fine for an instrument run and neither is
 * something to leave in a URL. `?surfacesamples=N` and
 * `?surfacemaxrays=N` are the same shape of escape hatch. Unlike the
 * app's own shareable links, which ride the `#v1=` hash, a diagnostic pin
 * rides a plain query param, so a hostile page can hand a victim a
 * `?surfacemarchsteps=` link and a click into Surface mode buys a single
 * watchdog-tripping dispatch — which is why
 * {@link SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP} bounds this one pin below
 * whatever the sizer would otherwise allow.
 */
/**
 * `?surfacefencegroup=N` — how many dispatches one
 * `onSubmittedWorkDone` round-trip may stand behind, in place of
 * {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} and
 * {@link SURFACE_COMPUTE_FENCE_GROUP_MS} together.
 *
 * IT IS THE FOURTH PIN AND THE ONLY ONE THAT IS ALSO A BEFORE/AFTER
 * SWITCH: `?surfacefencegroup=1` fences every dispatch, which is exactly
 * the loop that shipped before grouping, so the grouping's own A/B runs
 * on ONE build against ONE scene rather than against a remembered number
 * from another checkout. The width pins above cannot do that for their
 * features; this one can, and the measured rows in
 * `docs/surface-compute-renderer.md` were taken through it.
 *
 * The bound it leaves is CANCELLATION DEBT, not the watchdog: every
 * dispatch is still its own submission and still sized by its own model,
 * so a large pin buys a longer queue of individually bounded work rather
 * than one unbounded piece — a laggier Escape, not a hung compositor.
 * Progressive presents and the frame budget still close a group early
 * whatever the pin says.
 */
/**
 * `?surfacets=0|1` — the measurement-currency pin. `=0` forces the
 * pass-duration instrument OFF, sizing every dispatch from the
 * fence-subtracted wall share exactly as the loop did before it; `=1`
 * forces the GPU currency ON past the fence-cost ceiling
 * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) even on a polled fence — its
 * in-app price is measured in that constant's doc. Together they are the
 * instrument's A/B arms the way `?surfacefencegroup=1` is the grouping
 * A/B: on ONE build the two currencies are measurable back to back.
 * Absent leaves the rule the code measures: the instrument engages where
 * the device exposes the feature AND the session's own fence round-trip
 * is cheap enough for its after-fence resolve to be free.
 */
let surfaceComputeTimestampsPin: boolean | null = null;
let surfaceComputeFenceGroupPin: number | null = null;
let surfaceComputeMarchChunkPin: number | null = null;
let surfaceComputeMarchStepsPin: number | null = null;
let surfaceComputeShadeHitsPin: number | null = null;
/**
 * `?surfacesichunk=N` — a FIXED sphere-inversion glass continuation
 * quantum, in processed paths per submission, for a session created while
 * it is set. A pinned quantum switches the per-submission ladder off
 * ({@link nextTransportQuantum}), so it is also the ladder's A/B arm. The
 * instrument the base (`SPHERE_INVERSION_TRANSPORT_CHUNK_PATHS`) was
 * measured through; absent leaves the base and the ladder.
 */
let surfaceComputeSiTransportChunkPin: number | null = null;
/**
 * `?surfacesinormal=exact` — the sphere-inversion glass backend's EXACT
 * MÖBIUS NORMAL arm (`surface-de-gpu.ts`'s `sphereInversionExactNormal`) for
 * a session created while it is set. A LOOK A/B, not a schedule: it changes
 * the transport's normals, so it ships only as this pin until the owner
 * decides (`docs/sphere-inversion-family.md`, "The exact normal").
 */
let surfaceComputeSiExactNormalPin = false;
/**
 * `?surfacesijoint=0` — the sphere-inversion glass JOINT POOL off
 * ({@link SURFACE_COMPUTE_JOINT_ARENA_BYTES}): each supersample runs its
 * own pool and drain, the schedule before the joint pool. A schedule A/B
 * only; no pixel moves either way. Read per frame, like the trace sink.
 */
let surfaceComputeSiJointOffPin = false;
/**
 * `?surfacesishape=0` — the session-shaped estimator OFF: sphere-inversion
 * kernels keep the estimator's private arrays at the registry maxima and
 * read the table from its storage binding (`surface-de-gpu.ts`'s
 * `sphereInversionShape` and `sphereInversionWorkgroupTable`), for a
 * session created while it is set. A codegen A/B only; no pixel moves.
 */
let surfaceComputeSiShapeOffPin = false;
/**
 * `?surfacesispec=0` — no SPECULATIVE replay passes in the sphere-inversion
 * transport pool ({@link SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD},
 * {@link SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP}): a pending ray's next
 * pass starts only once the pass before it ends. A
 * schedule A/B only; no pixel moves. Read per frame, like the trace sink.
 */
let surfaceComputeSiSpecOffPin = false;
/**
 * `?surfacesilog=0` — the pending chain's replay log OFF (`surface-de-gpu.ts`'s
 * `transportLog`): pass k+1 re-marches every one of pass k's queries, and a
 * pending ray's next real pass queues FIFO instead of pinning to its slot.
 * The log's A/B arm — the byte-identity legs run both ways; no pixel moves.
 */
let surfaceComputeSiTransportLogOffPin = false;

function positivePin(value: number | null | undefined): number | null {
  return value !== null &&
    value !== undefined &&
    Number.isFinite(value) &&
    value >= 1
    ? Math.floor(value)
    : null;
}

/** See {@link surfaceComputeMarchChunkPin}. Any field may be null or
 * absent to leave that dial adaptive. */
export function setSurfaceComputeSchedulePins(pins: {
  marchChunk?: number | null;
  marchSteps?: number | null;
  shadeHits?: number | null;
  fenceGroup?: number | null;
  timestamps?: boolean | null;
  siTransportChunk?: number | null;
  siExactNormal?: boolean | null;
  siJointOff?: boolean | null;
  siShapeOff?: boolean | null;
  siSpecOff?: boolean | null;
  siTransportLogOff?: boolean | null;
}): void {
  surfaceComputeTimestampsPin = pins.timestamps ?? null;
  surfaceComputeFenceGroupPin = positivePin(pins.fenceGroup);
  surfaceComputeMarchChunkPin = positivePin(pins.marchChunk);
  surfaceComputeMarchStepsPin = positivePin(pins.marchSteps);
  surfaceComputeShadeHitsPin = positivePin(pins.shadeHits);
  surfaceComputeSiTransportChunkPin = positivePin(pins.siTransportChunk);
  surfaceComputeSiExactNormalPin = pins.siExactNormal === true;
  surfaceComputeSiJointOffPin = pins.siJointOff === true;
  surfaceComputeSiShapeOffPin = pins.siShapeOff === true;
  surfaceComputeSiSpecOffPin = pins.siSpecOff === true;
  surfaceComputeSiTransportLogOffPin = pins.siTransportLogOff === true;
}

/** Threads per workgroup — the kernel spike's measured winner (private
 * frontier, stage-1 prune only; wg size itself measured a non-factor, 64
 * matches the
 * bench's private-variant default). */
export const SURFACE_COMPUTE_WORKGROUP_SIZE = 64;

/** Frontier width for the shade kernel's PROBE evals, the normal, shadow
 * and contact taps. They light a hit the full-width march already certified
 * and never decide geometry, so they run a narrower descent: width 4 where
 * the system expands few candidates, width 1 where it expands many
 * (`surfaceShadeDeWidth` and its 4D twin hold the rule; the measurements are
 * in `docs/fold-de-performance-brief.md`). Inert for the affine ladders and
 * the forward cores. Rerun the A/B with
 * `npm run bench:surface -- --display=:0 --surface-shade-width=1,4`. */
export function surfaceComputeShadeDeWidth(
  target: SurfaceComputeAnyTarget,
): number {
  return target.kind === "ifs"
    ? surfaceShadeDeWidth(target.de)
    : target.kind === "ifs4"
      ? surfaceShadeDeWidth4(target.de)
      : 1;
}

/** Per-pass GPU-time target the adaptive `stepsThisPass` doubles toward —
 * the bench host loop's own pacing constant. Far under the ~7.5s i915
 * preemption watchdog while keeping pass overhead amortized. */
export const SURFACE_COMPUTE_PASS_TARGET_MS = 250;

/** Cap on DE steps a single dispatch may advance a ray — the bench's own
 * bound; with the full march budget at 160 a frame is never more than a
 * few dozen passes. */
export const SURFACE_COMPUTE_MAX_STEPS_PER_PASS = 32;

/** Ceiling on {@link surfaceComputeMarchStepsPin}: unlike the chunk and
 * hit pins, marchSteps has no downstream `Math.min` — it seeds
 * `stepsThisPass` directly, which rides unmodified into `writeParams` as
 * a per-dispatch DE-steps-per-ray count, so an unclamped pin is the one
 * URL-reachable path past every other sizing dial's safety machinery and
 * into the i915 watchdog. Anchored to a generous multiple of
 * {@link SURFACE_COMPUTE_MAX_STEPS_PER_PASS} — the adaptive scheduler's
 * own ceiling on that same `stepsThisPass` quantity — rather than picked
 * fresh: 128x is a few thousand, far past any legitimate experiment (the
 * full march budget is ~160 steps/ray, spread across many dispatches) and
 * far short of the millions a watchdog trip needed. */
export const SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP =
  SURFACE_COMPUTE_MAX_STEPS_PER_PASS * 128;

/** Default interval between progressive presents of a long frame. */
export const SURFACE_COMPUTE_PROGRESS_MS = 500;

/**
 * THE MEASURED PRESENT SHARE one cadence period may spend IN presents —
 * the ceiling that stretches {@link SURFACE_COMPUTE_PROGRESS_MS} when a
 * present costs enough of it to break.
 *
 * WHY THERE IS A CAP AT ALL. A progressive present is a full-frame readback
 * plus (lit) an HDR encode plus the pane upload, so its cost scales with
 * the raster while the cadence does not: MEASURED on this machine's AMD RX
 * 7900 XTX at 1920x1080, a LIT pane-scale present costs ~206 ms against the
 * shipped 500 ms — a fixed cadence spends up to ~29% of a slow settle's
 * wall re-reading frames the GPU already rendered (measured at 30% on a
 * 501 s settle: 687 presents × ~220 ms). The share is pure arithmetic —
 * cost/(interval+cost) — so the fix prices presents the way the loop
 * already prices dispatches: measure the cost, and stretch the interval to
 * the share the constant names. Unlit pane-scale presents cost ~21 ms and
 * previews' far less, so their interval stays at the shipped base and the
 * cap only engages where the defect lives.
 *
 * WHY 0.2 AND NOT SMALLER. The present is not waste — it is the product
 * (the screen developing, the progress row) — and pass 1 is the frame a
 * user watches most. 0.2 bounds the duty cycle at a fifth while keeping a
 * slow settle's update cadence near the present's own cost plus the
 * interval (~1 s at the measured 206 ms), which no user of a minutes-long
 * settle reads as stalled. The constant is the lever; a measured share
 * above it is a regression, not a tuning invitation.
 */
export const SURFACE_COMPUTE_PRESENT_SHARE_MAX = 0.2;

/**
 * How much MEASURED work one fence may stand behind — the compute arm's
 * `SURFACE_STRIP_FENCE_GROUP_MS`, and deliberately the same number,
 * because it is the same trade already made once on the WebGL arm: every
 * sync point on a stack costs the same tax REGARDLESS of the work behind
 * it, so the only lever on that tax is how much work each one carries.
 *
 * WHY IT IS NOT ZERO AND NOT INFINITE. A fenced null dispatch costs
 * 100.960 ms in Firefox against 3.265 ms in Chrome (measured, one real
 * AMD RX 7900 XTX, hardware adapters confirmed in both), and after
 * {@link surfaceComputeDispatchWorkMs} took that constant out of every
 * SIZING decision, what was left of Firefox's 8-11x against Chrome was
 * the per-fence price itself: 150 fences x ~100 ms against a 13.2 s
 * frame. Fencing every dispatch prices a queue-limited sliver — a march
 * tail slice, a free batch that paints backdrop, a hit batch the sweep
 * could only half fill — at a full round-trip for nearly no work.
 * Grouping to a work target fixes exactly those and leaves an expensive
 * dispatch alone: a lane whose dispatches MEASURE at the pass target
 * closes its group at one ({@link surfaceComputeFenceGroupSize}).
 *
 * WHAT IT TRADES AGAINST is why the group is bounded by three things and
 * not just this one. Each dispatch is still its own SUBMISSION, so the
 * i915 preemption boundary is untouched — a group is a fence, not a wider
 * dispatch. But the queued work is cancellation debt and it is present
 * debt, so `runFrame` closes a group early at whichever comes first: this
 * target, {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} dispatches, or the time
 * left before the next progressive present (or the frame budget) falls
 * due.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_MS = 300;

/**
 * HOW LONG ONE DRIVER JOB MAY RUN BEFORE THE GPU IS RESET — a MEASURED
 * ceiling, read off the device in front of us and never off the driver's
 * documented default.
 *
 * MEASURED on one real AMD RX 7900 XTX (RDNA 3, kernel 7.0.0-29) under
 * Chrome on `DISPLAY=:0`, by an app-free probe on a routed one-line page
 * so the number belongs to the browser and the driver rather than to this
 * renderer (`scripts/webgpu-job-watchdog.repro.mjs`): ONE
 * `queue.submit()` carrying 2000 ms of GPU spin survives — its fence
 * resolves at 2004 ms — and one carrying 3000 ms dies with `amdgpu: ring
 * gfx_0.0.0 timeout`. amdgpu nominally gives its gfx ring TEN seconds;
 * this stack cuts a job at TWO, so the documented default is five times
 * too generous to reason with.
 *
 * WHAT A JOB IS, since the constant is worthless without it. K command
 * buffers in ONE `submit()` are ONE job: the same probe's `multicb` arm
 * dies 2033, 2042 and 2063 ms into payloads of 4002, 3000 and 6000 ms —
 * the same instant whatever stood behind it, which is what a fixed
 * deadline looks like. This renderer submits one command buffer per
 * submission ({@link SurfaceComputeRenderer}'s `submitDispatch`) and is
 * clear of that; a caller that ever batched command buffers to "save
 * submissions" would walk straight into it.
 *
 * AND THE FENCE GROUP IS NOT THE WATCHDOG'S UNIT. K separate submissions
 * behind one `onSubmittedWorkDone` are K jobs with K deadlines — 4002 ms
 * of that survives, and 6000 ms survives when each second is fenced — so
 * the earlier reading, that a queued backlog accumulates into one job, is
 * REFUTED. So the unit is the SUBMISSION, and each of this loop's
 * dispatches is one.
 *
 * WHAT THIS NUMBER IS NOT. The same probe saw unfenced INTERVALS lose the
 * device intermittently near 3 s of total queued work with nothing in the
 * kernel log, and an earlier draft of this comment built the bound on
 * that. It is WITHDRAWN: those rows were taken on a machine whose other
 * workloads nobody was tracking, and an intermittent death at a threshold
 * nothing else in the probe shows is what a second process competing for
 * the GPU looks like. The ~2.0 s above survives it — a deadline landing at
 * 2033, 2042 and 2063 ms under three different payloads is not something
 * contention manufactures — but nothing here may lean on the 3 s.
 * `docs/surface-compute-renderer.md` carries the withdrawal, and
 * `scripts/lib/machine-quiet.mjs` is what stops the next such row being
 * believed.
 */
export const SURFACE_COMPUTE_JOB_WATCHDOG_MS = 2000;

/**
 * The margin held under {@link SURFACE_COMPUTE_JOB_WATCHDOG_MS} — 4x,
 * this project's usual watchdog margin, the figure the WebGL arm's strip
 * cap already stands on (`docs/surface-compute-renderer.md` records it as
 * "4.3x under the ~7.5 s i915 watchdog"). Nothing about a GPU deadline is
 * measured precisely enough to spend a factor of two on, and the
 * ceiling itself is one machine's, read once, and a device deadline is
 * not the kind of quantity anyone should spend a factor of two of
 * confidence on.
 */
export const SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN = 4;

/**
 * Dispatches one fence may stand behind whatever they measure — and THIS
 * IS NOT A TUNING CONSTANT, it is a MEASURED BROWSER CEILING.
 *
 * **FIREFOX DIED AT FOUR — and the quantity that killed it is no longer
 * queued.** The first measurement (this repository's AMD RX 7900 XTX on
 * `DISPLAY=:0`, the fence gate's own fixture, production build) lost the
 * device — `Uncaptured WebGPU error: Not enough memory left` — at four or
 * more dispatches behind one `onSubmittedWorkDone`, reproduced at 4 and 6,
 * and shipped this cap at 2. `scripts/webgpu-staging-ceiling.repro.mjs`
 * then settled WHAT dies: not a dispatch COUNT and not the two small
 * writes each one stages (row C, 0/20 dead with them) but `writeBuffer`
 * STAGING held behind the fence — and the frame's own MEGABYTE PREFILL
 * was the app's volume, not the dispatches. `runFrame` no longer stages
 * that prefill: one `seedFrame` dispatch (`surface-de-gpu.ts`'s
 * `surfaceComputeSeedWgsl`) seeds `color`, `layer` and `states` on the
 * device, and the ray lists that still scale with the raster are bounded
 * per group by {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}, the
 * second closing rule.
 *
 * THE RE-MEASUREMENT THE RAISE WAITED ON, 2026-10: the gate's fixture on
 * Firefox at 640x360 with pinned `?surfacefencegroup=4` and `=6` — the two
 * counts that died — and `=8`, every run clean on the compute engine and
 * a hardware adapter across eight sessions (unlit 4/6/8 twice each, 8 a
 * third time, lit 8 once; fences 55 -> 44-47, settle frame 5006 ->
 * 4307-4517 ms), and the repro's row-C shape extended to a group of EIGHT,
 * 0/20 at ten rounds. So the cap rose to 8 — Chrome's own
 * `SURFACE_STRIP_FENCE_GROUP_MAX`, whose tolerance of eight was already on
 * record — and the smallest stack's is now the bigger number. On a real
 * lane the WORK target governs well under this count; the cap binds on
 * frames of queue-limited slivers, where it is the whole reason they do
 * not fence one at a time. Measured rows: `docs/surface-compute-renderer.md`.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_MAX = 8;

/**
 * Where inside its pixel sample `s` aims.
 *
 * Sample 0 is the pixel CENTRE exactly, so a supersampled job's first
 * pass reproduces the pre-supersampling frame value for value and every
 * later pass only refines it. The rest walk the R2 low-discrepancy
 * sequence (Roberts' generalized golden ratio) from that centre: a fixed,
 * seedless, well-distributed 2D stratification that needs no state, gives
 * the same offsets for the same `s` on every device, and — unlike a
 * jittered grid — is progressive, so stopping after any number of samples
 * still leaves an evenly covered pixel.
 */
export function subPixelSample(s: number): [number, number] {
  if (s <= 0) return [0.5, 0.5];
  return [
    (0.5 + 0.7548776662466927 * s) % 1,
    (0.5 + 0.569840290998053 * s) % 1,
  ];
}

/** The bytes of a frame whose caller asked for its light alone. */
const NO_PIXELS = new Uint8Array(0);

/** Re-encode a linear-light accumulator as RGBA8, reusing `alpha`'s alpha
 * channel (always opaque, but copied rather than assumed). */
function encodeLinearMean(
  accum: Float32Array,
  taken: number,
  alpha: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(alpha.length);
  const inv = 1 / taken;
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0, a = 0; p < out.length; p += 4, a += 3) {
    out[p] = Math.round(255 * Math.pow(clamp(accum[a] * inv, 0, 1), invGamma));
    out[p + 1] = Math.round(
      255 * Math.pow(clamp(accum[a + 1] * inv, 0, 1), invGamma),
    );
    out[p + 2] = Math.round(
      255 * Math.pow(clamp(accum[a + 2] * inv, 0, 1), invGamma),
    );
    out[p + 3] = alpha[p + 3];
  }
  return out;
}

/** Encode one linear HDR readback for presentation. The GPU values remain
 * unclipped until the progressive sample mean is formed; RGBA8 conversion
 * never feeds back into lighting accumulation. Writes only RGB, so a caller's
 * own `out` keeps its alpha. */
export function encodeSurfaceComputeHdr(
  light: SurfaceLight,
  out: Uint8Array<ArrayBuffer> = new Uint8Array(light.length).fill(255),
): Uint8Array<ArrayBuffer> {
  const linear = surfaceLightFloats(light);
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0; p < out.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      out[p + c] = Math.round(
        255 * Math.pow(clamp(linear[p + c], 0, 1), invGamma),
      );
    }
  }
  return out;
}

/** Decode the exact integer diagnostic carried in HDR.w by lighting kernels. */
export function surfaceComputeLightingVisibility(linear: Float32Array): {
  exhausted: number;
  invalid: number;
} {
  let exhausted = 0;
  let invalid = 0;
  for (let p = 3; p < linear.length; p += 4) {
    const packed = linear[p];
    if (!Number.isFinite(packed)) {
      invalid++;
      continue;
    }
    exhausted += packed % 65536;
    invalid += Math.floor(packed / 65536);
  }
  return { exhausted, invalid };
}

/** Fold one packed layer sample into the supersample accumulators. RGB are
 * scalar coefficients and sum arithmetically. Alpha is monotonic signed CoC,
 * so the nearest COVERED sample wins; uncovered sentinel 255 never masks a
 * real surface and an all-uncovered pixel remains 255. `weight` is the
 * sample's share of an opacity mean, and `takeCoc` is off for every state of
 * one but its heaviest: a depth cannot be averaged, so the pixel focuses
 * where most of its light comes from. Exported as the small
 * pure seam that pins this presentation-metadata rule without a GPU. */
export function foldSurfaceComputeLayerSample(
  accum: Float32Array,
  frontmostCoc: Uint8Array,
  layer: Uint8Array,
  weight = 1,
  takeCoc = true,
): void {
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    accum[a] += weight * layer[p];
    accum[a + 1] += weight * layer[p + 1];
    accum[a + 2] += weight * layer[p + 2];
    if (takeCoc && layer[p] > 0 && layer[p + 3] < frontmostCoc[i]) {
      frontmostCoc[i] = layer[p + 3];
    }
  }
}

/** Average packed layer-sidecar RGB bytes in their own scalar space and
 * attach the front-most signed CoC selected by
 * {@link foldSurfaceComputeLayerSample}. */
export function encodeSurfaceComputeLayerMean(
  accum: Float32Array,
  taken: number,
  frontmostCoc: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(frontmostCoc.length * 4);
  const inv = 1 / taken;
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    out[p] = Math.round(accum[a] * inv);
    out[p + 1] = Math.round(accum[a + 1] * inv);
    out[p + 2] = Math.round(accum[a + 2] * inv);
    out[p + 3] = frontmostCoc[i];
  }
  return out;
}

/** A context with no usable WebGPU at all (`navigator.gpu` missing, or no
 * compatible adapter) — the session's signal to route to the WebGL tracer
 * without noting an error. */
export class SurfaceComputeUnavailableError extends Error {}

/**
 * A raster this device cannot allocate a frame's buffers for: past its
 * own `maxBufferSize`/`maxStorageBufferBindingSize`, or refused by the
 * allocator. Thrown BEFORE the kernels ever see it, because WebGPU does
 * not throw here on its own — an over-limit `createBuffer` returns an
 * INVALID buffer plus a validation error, and the first thing that
 * rejects is the staging `mapAsync`, whose "Invalid buffer" says nothing
 * about the size that caused it (the field report that found this, from a
 * 4x export).
 */
export class SurfaceComputeFrameSizeError extends Error {}

/**
 * What one compute session traces: an IFS attractor descent (the fold and
 * fold-lens classes, `SurfaceDE` frozen at enter), an escape-time forward
 * orbit (`EscapeDE`, the systems `analyzeEscapeSystem` admits — the IFS
 * gate's complement), a Mandelbulb forward orbit (`BulbDE`, the systems
 * `analyzeBulbSystem` admits; structurally the escape kind one formula
 * over, so every branch below that names "escape" names this too), or a
 * 4D IFS descent (`SurfaceDE4`, the 4D cut — the systems
 * `analyzeSurfaceSystem4` admits; its rotor/slice VIEW is per-frame SPEC
 * state, never frozen here). The kind picks the kernel core, the params
 * packer and the maps buffer's layout; everything else — the bounded
 * march/shade host loop, the progressive presents, the failure ladder —
 * is shared.
 *
 * A fifth kind: a 4D escape-time forward orbit (`EscapeDE4`, the systems
 * `analyzeEscapeSystem4` admits — the 4D IFS gate's complement), which is
 * the first target that is BOTH forward and 4D. It takes the ifs4 kind's
 * per-frame `view4` and its `GpuMap4` maps layout, and the escape kind's
 * everything-else.
 *
 * An `ifs`/`ifs4` target's `balloon` flag, lifted to 4D with the rest,
 * compiles the kernels with the balloon inverted-union wrapper over
 * whichever core/lens the DE picks; the live balloon parameters then ride
 * every frame's spec (`SurfaceComputeFrameSpec.balloon` — the R slider's
 * live-per-frame door, view4's discipline). No FORWARD kind ever sets it
 * (the codegen throws for all three: a filled solid's echo swallows the
 * camera — the balloon's measured verdict for the escape solid,
 * re-measured on the Mandelbulb).
 */

export type SurfaceComputeTarget =
  | {
      kind: "ifs";
      de: SurfaceDE;
      balloon?: boolean;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
    }
  | {
      kind: "escape";
      de: EscapeDE;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      /** The shape-trap channel's CREATE-TIME geometry (`AppState.shapeTrap`'s
       * shape): compiles the trap accumulator + baked SDF into the kernels
       * and grows their params struct; the LIVE pose/mode block then rides
       * every frame's spec (`SurfaceComputeFrameSpec.shapeTrap`). The three
       * FORWARD kinds only — the trap is the escape family's color channel
       * (the codegen throws for every descent core). */
      shapeTrap?: ShapeSpec;
      /** Optional marching use of that same baked shape. The live pose rides
       * the frame trap block; only the normalized enable/band compile here. */
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "bulb";
      de: BulbDE;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "ifs4";
      de: SurfaceDE4;
      balloon?: boolean;
      groundPlane?: boolean;
      tiling?: ResolvedTiling;
    };

/**
 * The SPHERE-INVERSION kinds (docs/sphere-inversion-gpu.md): the scene-level
 * block's seed orbit on `core: "sphereInv"` / `"sphereInv4"`, named like the
 * Surface gate's routing kinds. The construction is FIXED AT CREATE (the
 * tables and header pack from `de` once; a construction edit is a session
 * restart), the ground plane composes, and `tiling` is declared absent so
 * the host's shared `target.tiling ?? null` reads stay typed. The 4D kind's
 * rotor/slice is per-frame `view4` state like every 4D kind's, and its slab
 * is refused at pack.
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for now: that union's callers in
 * the app narrow "not forward" to the IFS kinds, which is exactly the
 * assumption these kinds break. The renderer accepts
 * {@link SurfaceComputeAnyTarget}; the app joins the two when it routes the
 * family.
 */
export type SphereInversionComputeTarget =
  | {
      kind: "sphereInversion";
      de: SphereInversionDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "sphereInversion4";
      de: SphereInversionDE;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** Every kind the renderer can build. */
export type SurfaceComputeAnyTarget =
  | SurfaceComputeTarget
  | SphereInversionComputeTarget
  | MengerComputeTarget
  | SphairahedronComputeTarget;

/**
 * The MENGER kinds (the twisted mod-Menger carve family): the scene-level
 * block's construction on `core: "menger"` / `"menger4"`, named like the
 * Surface gate's routing kinds. The whole construction (the twist rows and
 * the levels) is packed from `de` into every frame's params, so nothing of
 * it is compiled in: an authored block edit restarts the session, and a
 * continuous-motion block swaps it in place
 * ({@link SurfaceComputeRenderer.setSystem}). The ground plane composes,
 * and `tiling` is declared absent (the carve refuses it at the gate).
 * Neither a descent nor a forward
 * orbit: the carve chain is bounded work by construction, so no frontier
 * width and no orbit bailout. The 4D kind's rotor/slice is per-frame
 * `view4` state like every 4D kind's, and its slab is refused at pack
 * (the carve estimator has no segment cover).
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for the sphere-inversion
 * kinds' reason: that union's callers narrow "not forward" to the IFS
 * kinds, which is exactly the assumption these kinds break. The renderer
 * accepts {@link SurfaceComputeAnyTarget}; the app joins the two when it
 * routes the family.
 */
export type MengerComputeTarget =
  | {
      kind: "menger";
      de: MengerDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "menger4";
      de: MengerDE4;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** The menger kinds, 3D and native 4D — bindingless, the construction on
 * the params variant block (the bulb/sphereInversion convention). */
export function isMengerTarget(
  target: SurfaceComputeAnyTarget,
): target is MengerComputeTarget {
  return target.kind === "menger" || target.kind === "menger4";
}

/**
 * The SPHAIRAHEDRON kinds (the sphairahedron family's limit-set render):
 * the scene-level block's construction on `core: "sphaira"` / `"sphaira4"`,
 * named like the Surface gate's routing kinds. The construction is FIXED
 * AT CREATE (the face/term/piece tables pack from `de` once into the
 * binding-1 table wire; a construction edit restarts the session), the
 * ground plane composes, and `tiling` is declared absent (the gate refuses
 * it). Neither a descent nor a forward orbit: the pass-restart face scan
 * is bounded work by the baked cap, so no frontier and no orbit bailout.
 * The 4D kind's rotor/slice is per-frame `view4` state like every 4D
 * kind's, and its slab is refused at pack (a segment through an inversion
 * bends — no certificate).
 *
 * Kept OUTSIDE {@link SurfaceComputeTarget} for the sphere-inversion
 * kinds' reason: that union's callers narrow "not forward" to the IFS
 * kinds, which is exactly the assumption these kinds break. The renderer
 * accepts {@link SurfaceComputeAnyTarget}; the app joins the two when it
 * routes the family.
 */
export type SphairahedronComputeTarget =
  | {
      kind: "sphairahedron";
      de: SphairahedronDE;
      groundPlane?: boolean;
      tiling?: undefined;
    }
  | {
      kind: "sphairahedron4";
      de: SphairahedronDE4;
      groundPlane?: boolean;
      tiling?: undefined;
    };

/** The sphairahedron kinds, 3D and native 4D — one shade slot per fold
 * face, the tables on binding 1 (the sphereInv convention). */
export function isSphairahedronTarget(
  target: SurfaceComputeAnyTarget,
): target is SphairahedronComputeTarget {
  return target.kind === "sphairahedron" || target.kind === "sphairahedron4";
}

/** The FORWARD-orbit kinds (escape, bulb, escape4): a forward orbit
 * rather than an inverse descent, so no descent lens and no frontier
 * width — and the same session-shaping consequences everywhere the host
 * loop asks "is this a descent?". Named once so a fourth forward core
 * cannot be added to one branch and missed in another.
 *
 * NOT "no maps buffer": the two ESCAPE kinds carry their formula chain on
 * the maps binding, so every maps-shaped branch names them before it
 * reaches this predicate — bulb is the one bindingless
 * kind. */
export function isForwardTarget(target: SurfaceComputeAnyTarget): target is
  | {
      kind: "escape";
      de: EscapeDE;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "bulb";
      de: BulbDE;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
      shapeTrapGeometry?: Pick<
        ResolvedShapeTrap,
        "geometry" | "geometryLevelMin" | "geometryLevelMax"
      >;
    } {
  return (
    target.kind === "escape" ||
    target.kind === "bulb" ||
    target.kind === "escape4"
  );
}

/** The inverse-DESCENT kinds (ifs, ifs4): the only ones whose DE carries a
 * fold final, condensation, a schedule or xaos. Named so "not forward" is
 * never read as "descent" — the sphere-inversion kinds are neither. */
export function isDescentTarget(
  target: SurfaceComputeAnyTarget,
): target is Extract<SurfaceComputeTarget, { kind: "ifs" | "ifs4" }> {
  return target.kind === "ifs" || target.kind === "ifs4";
}

/** The sphere-inversion kinds, 3D and native 4D. */
export function isSphereInversionTarget(
  target: SurfaceComputeAnyTarget,
): target is SphereInversionComputeTarget {
  return (
    target.kind === "sphereInversion" || target.kind === "sphereInversion4"
  );
}

const sphereInversionTables = new WeakMap<
  SphereInversionDE,
  SphereInversionGpuTables
>();

/** The packed table wire and header for a session's frozen construction,
 * packed once per DE (the maps buffer and every frame's params read it). */
export function sphereInversionGpuTablesFor(
  de: SphereInversionDE,
): SphereInversionGpuTables {
  let tables = sphereInversionTables.get(de);
  if (!tables) {
    tables = packSphereInversionGpuTables(de);
    sphereInversionTables.set(de, tables);
  }
  return tables;
}

/** Built-in mesh assets whose conservative atlas the frozen session reads. */
export function surfaceComputeTargetMeshIds(
  target: SurfaceComputeAnyTarget,
): MeshAssetId[] {
  if (isForwardTarget(target)) {
    return target.shapeTrap ? shapeMeshIds(target.shapeTrap) : [];
  }
  if (!isDescentTarget(target)) return [];
  const shapes =
    target.de.condensation?.emitters.map((emitter) => emitter.shape) ?? [];
  return shapeSpecsMeshIds(shapes);
}

/** The 4D kinds: the ones whose frame spec must carry `view4` (their
 * rotor/slice is per-FRAME state, never frozen at enter) and whose maps
 * ride the `GpuMap4` layout. `escape4` is in both this set and
 * {@link isForwardTarget}. */
export function isFourDTarget(target: SurfaceComputeAnyTarget): target is
  | {
      kind: "ifs4";
      de: SurfaceDE4;
      balloon?: boolean;
      groundPlane?: boolean;
    }
  | {
      kind: "escape4";
      de: EscapeDE4;
      groundPlane?: boolean;
      shapeTrap?: ShapeSpec;
    }
  | {
      kind: "sphereInversion4";
      de: SphereInversionDE;
      groundPlane?: boolean;
    }
  | {
      kind: "menger4";
      de: MengerDE4;
      groundPlane?: boolean;
    }
  | {
      kind: "sphairahedron4";
      de: SphairahedronDE4;
      groundPlane?: boolean;
    } {
  return (
    target.kind === "ifs4" ||
    target.kind === "escape4" ||
    target.kind === "sphereInversion4" ||
    target.kind === "menger4" ||
    target.kind === "sphairahedron4"
  );
}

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
  /** Tier hit floor (fraction of boundingRadius) — surface-material.ts's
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
   * FULL image `bgExtent` names — see `scene.ts`'s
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
   * is shaded. The render-backend disclosure hook: main.ts drives the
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
interface SurfaceComputeSample extends SurfaceComputeFrame {
  /** A joint frame's earlier sample: its glass rays went to the joint pool
   * and its pixels, layers and transport tally are filled in afterwards. */
  deferred?: boolean;
}

/** One sample's transport tally from the joint pool. */
interface JointTransportTally {
  resolved: number;
  unresolved: number;
  invalid: number;
  passes: number;
  /** Unresolved traces by failure/reason class, the trace feed's detail. */
  failures: Map<string, number>;
}

/** A joint frame's shared transport state (finite-transport-work.ts's
 * joint pool), owned by {@link SurfaceComputeRenderer.renderFrame}: every
 * sample but the last queues its glass rays here, and the last runs ONE
 * pool over all of them. */
interface JointTransportJob {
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

/** One dispatch of the frame seed: the pixel its workgroup (0, 0) starts at
 * and its 2D workgroup counts. */
export interface SurfaceComputeSeedDispatch {
  originX: number;
  originY: number;
  groupsX: number;
  groupsY: number;
}

/**
 * The frame seed's dispatches (`surface-de-gpu.ts`'s
 * `surfaceComputeSeedWgsl`, which writes `color`, `layer` and `states` on
 * the device) for a `width x height` raster: ONE 2D dispatch of
 * {@link SURFACE_GPU_SEED_WORKGROUP_SIZE}-square workgroups, tiled only
 * where a side would need more than the device's
 * `maxComputeWorkgroupsPerDimension` — 1,048,560 pixels a side at the spec
 * minimum, so every real raster is one tile. An empty raster needs none.
 * Pure, so the tiling arithmetic is unit-tested.
 */
export function surfaceComputeSeedDispatches(
  width: number,
  height: number,
  limits: { maxComputeWorkgroupsPerDimension: number },
): SurfaceComputeSeedDispatch[] {
  const edge = SURFACE_GPU_SEED_WORKGROUP_SIZE;
  const tile =
    Math.max(1, Math.floor(limits.maxComputeWorkgroupsPerDimension)) * edge;
  const dispatches: SurfaceComputeSeedDispatch[] = [];
  for (let originY = 0; originY < height; originY += tile) {
    for (let originX = 0; originX < width; originX += tile) {
      dispatches.push({
        originX,
        originY,
        groupsX: Math.ceil(Math.min(tile, width - originX) / edge),
        groupsY: Math.ceil(Math.min(tile, height - originY) / edge),
      });
    }
  }
  return dispatches;
}

/** Smallest march slice worth its dispatch overhead. */
export const SURFACE_COMPUTE_MARCH_CHUNK_MIN = 4096;

/**
 * THE SMALLEST march dispatch whose per-ray·step reading the throughput
 * sizer may BELIEVE — the sizer's own floor, in RAY·STEPS: every dispatch
 * the sizer sizes carries at least this much work, so the only
 * sub-threshold dispatches are the queue-limited sweep remnants (and the
 * slices safety forces smaller, which the saturation threshold below
 * already excludes). A remnant's work is the deep band's total spread
 * over a few ray·steps, and believing those readings is what ratcheted
 * an earlier cut of this fix into 793 tiny dispatches and a tripled
 * settle (96s -> 250-295s: the EMA read 19-108µs/ray·step off the
 * remnants, collapsed the chunks, and stalled the step ladder).
 *
 * THE THRESHOLD MUST STAY AT THE SIZER'S FLOOR, AND THAT IS A DEADLOCK
 * LESSON, not a tuning choice: a first draft put the threshold at 4x
 * this value while the cold-start EMA still read the 90µs prior — every
 * dispatch the sizer produced was then the 4096-ray × 1-step floor
 * (4096 ray·steps, sub-threshold), every reading was filtered, the EMA
 * froze at the prior, and the frame ground 2124 floor-sized slices for
 * 23s of march GPU. A filter above what the sizer can produce is a
 * filter that never lets the sizer learn.
 */
export const SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS =
  SURFACE_COMPUTE_MARCH_CHUNK_MIN;

/**
 * THE SMALLEST march dispatch whose per-ray·step reading the WATCHDOG
 * CAP may believe — one saturated raster's worth, MEASURED on the
 * pane-scale fold-4D settles (RX 7900 XTX): the same deep bands read
 * ~1.6-3µs/ray·step at 159-316k-ray·step dispatches and 9-45µs at
 * 3-16k-ray·step ones — the per-ray·step cost is a function of WIDTH
 * (occupancy: a 980-ray slice is 16 workgroups on 96 CUs and 83% of the
 * machine idles behind unhidden latency), so a cap fed the small-width
 * readings caps every later slice into the slow regime and holds it
 * there: the first cut of this fix fed the cap a 14-22µs tail reading,
 * the tail's slices collapsed to 4-16k ray·steps, the step ladder
 * stalled, the sweeps tripled, and the settle ran 15x the shipped tail
 * cost (16.2s against 1.1s). At or above this threshold the reading is
 * the band's honest saturated rate — the quantity the cap needs, since
 * the cap's own outputs stay saturated (allowance/worstRate ray·steps is
 * 100k+ at the record's rates) and the fixed point is self-consistent.
 */
export const SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS = 100_000;

/**
 * The driver's job deadline was MEASURED at ~2.0 s on this machine
 * ({@link SURFACE_COMPUTE_JOB_WATCHDOG_MS}) and the fence group's
 * allowance spends it at the project's 4x margin. A march slice's TRUE
 * cost is its width × the band's per-ray·step rate — and the EMA prices
 * the AVERAGE band, so the class that tripped the amdgpu cut five times
 * one evening (a ~1.9M-ray·step mid-sweep slice priced at the cheap
 * bands' 0.2µs EMA landing on the 1.6µs band: 3 s of TRUE work) is
 * invisible to the EMA by construction. This module's answer is a second
 * sizer input, priced at the WORST rate the frame has measured at
 * saturated widths, capping every slice at one allowance of TRUE work.
 * There is no separate budget constant and no overshoot seed: an earlier
 * cut of this fix carried both (budget = allowance / max(seed, o)) and
 * the crush collapsed the widths — the seed priced EVERY frame at 150ms
 * of predicted work (1.5x the settle wall) and the o evidence — a frame
 * MAX over the deep bands' 4-11x lag — held the crush there; lifted to
 * the honesty threshold's own budget it still collapsed the tail's
 * widths 14x. The worst-rate cap bounds the same dispatches in TRUE
 * units at the widths they will run at, and the pass target (250ms)
 * stays the sizing target, byte-identical to the shipped loop wherever
 * nothing has been measured yet.
 */

/** Conservative pre-measurement guess of march cost per ray·step (µs) —
 * sizes the very first slice of a frame; the measured EMA takes over from
 * the second slice on. ~8.7µs/ray·step measured far-field on Iris. */
export const SURFACE_COMPUTE_INITIAL_RAY_STEP_US = 10;

/**
 * March slice sizing: how many rays one dispatch may advance by `steps`
 * DE steps, from the measured per-ray·step EMA — the bound that keeps a
 * FULL-RESOLUTION settle's submissions bounded (a 921k-ray raster at
 * ~9µs/ray·step would otherwise hand the driver an ~8s pass). Pure so
 * the bound is unit-tested.
 *
 * THE BUDGET, THE CAP AND THE FLOOR, each in the unit it is honest in:
 *
 * - `budgetMs` — the pass target: the EMA prices the AVERAGE band, and
 *   the sizing target is a throughput choice. The shipped loop's
 *   `SURFACE_COMPUTE_PASS_TARGET_MS`, unchanged.
 * - `worstRayStepUs` — the frame's worst MEASURED per-ray·step cost AT
 *   SATURATED WIDTHS
 *   ({@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS}) — caps the
 *   slice at one fence-group allowance of TRUE work,
 *   `allowanceUs / (steps × worstRate)` rays. The driver cuts the worst
 *   SUBMISSION, not the mean one, and the EMA prices the average band —
 *   the class that tripped the amdgpu cut five times one evening was a
 *   ~1.9M-ray·step mid-sweep slice priced at the cheap bands' 0.2µs EMA
 *   landing on the 1.6µs band: 3 s of TRUE work, invisible to the EMA by
 *   construction. Zero (nothing measured yet) leaves the cap unbound and
 *   this function byte-identical to the shipped sizer.
 * - The dispatch-overhead floor raises a slice up to
 *   `SURFACE_COMPUTE_MARCH_CHUNK_MIN` RAYS — the occupancy floor: a
 *   128-ray slice is 2 workgroups on 96 CUs and 98% of the machine idles
 *   behind unhidden latency, which is why the floor is in RAYS and not
 *   in ray·steps — and YIELDS TO SAFETY: a floor past the worst-rate
 *   bound would size the very dispatch the cap exists to bound (the
 *   shipped floor's 4096-ray × 32-step minimum was 131k ray·steps —
 *   1.7 s of TRUE work on the 13.2µs band the record's tails measured).
 *
 * THE HONESTY COUPLING is why the two thresholds differ
 * ({@link SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS} for the EMA,
 * {@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS} for the cap):
 * the per-ray·step rate is width-dependent, so the cap must be fed
 * saturated-width readings only, while the EMA must hear every honest
 * reading or it freezes at the cold prior and the sizer never learns —
 * the two failure modes an earlier cut of this fix demonstrated in that
 * order.
 */
export function marchChunkFor(
  emaUsPerRayStep: number,
  steps: number,
  budgetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  worstRayStepUs = 0,
): number {
  const stepCount = Math.max(1, steps);
  const denom = Math.max(1e-3, emaUsPerRayStep * stepCount);
  const rays = Math.floor((budgetMs * 1000) / denom);
  const worst = Math.max(1e-3, worstRayStepUs);
  const safeChunk = Math.floor(
    (surfaceComputeFenceGroupAllowanceMs() * 1000) / (stepCount * worst),
  );
  return Math.max(
    Math.min(SURFACE_COMPUTE_MARCH_CHUNK_MIN, safeChunk),
    Math.min(rays, safeChunk),
  );
}

/** HIT shade batch ceiling — the capacity ladder's saturation point and the
 * width's hard stop. Hit-only since the free/hit drain split: the FREE
 * queue has no cost model to cap (see the free-batch comment in
 * `runFrame`), and one constant standing for both queues is what let a
 * MEAN over them be read as a finding.
 *
 * IT SAT AT 4096 FROM BIRTH AND THAT VALUE WAS A DELIBERATELY DECLINED
 * HEADROOM, not a finding: the free-drain work's own record measured
 * `lens3`'s batches pinned at it costing 66 ms against a 250 ms budget —
 * the model would have asked ~15000 hits — and left it, because the cap is
 * the last absolute stop on the model being WRONG and raising it "is a
 * separate safety argument with its own measurements (a batch is only as
 * safe as the multiple by which an unmeasured band can exceed the measured
 * one)". That argument exists now, and it is {@link shadeBandHitCap}: the
 * width's ceiling is no longer this constant alone but this constant
 * clamped by the frame's own measured worst per-eval march rate, so the
 * unmeasured band's product `width × marginal` stays under the shade
 * dispatch ceiling at any width this constant allows. With that bound in
 * place the 4096 value is what the immersed regime's measurements paid for
 * keeping: a pane whose every ray hits (a camera inside the drawn solid —
 * the sphere-less sphaira families' ordinary zoom, any deep dolly one
 * family over) shades ~2.07M hits per supersampling pass at ≤4096 hits per
 * dispatch, ~507 hit dispatches each paying its ~1.2 ms submission wall
 * against 0.3 ms of GPU work, and the 1080p settle ran 9.4 s against
 * 3.7 s at 65536 (MEASURED on the AMD RX 7900 XTX, 2026-10-14, the
 * `?surfaceshadehits` A/B: 16384 → 4.4 s, 65536 → 3.7 s, 262144 → 3.45 s,
 * the last already march-floored). The finite control pays the same in the
 * same regime, so the raise is the renderer's, not the family's.
 *
 * 65536 AND NOT 262144: the extra 7% rides a wider first-encounter
 * exposure for no measured settle gain, and the band ceiling's cliff
 * argument prices every width this constant allows — a smaller constant is
 * the same argument with more margin. */
export const SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH = 65536;

/**
 * THE WIDTH'S BAND CEILING — the safety argument the 4096 cap used to be
 * alone. The cap bounds a dispatch whose batch the model MISPRICED: the
 * queue's raster-ordered drain means a cheap band (ground-plane terminals
 * shading analytically, a shallow field) can drive the capacity ladder's
 * honest climb far past the width an expensive band later in the same
 * queue can afford, and one dispatch then pays `width × the band's true
 * marginal` with no measurement behind it. The shipped 4096 priced that
 * product at the record's worst band (~390 µs/hit, mandelboxKifs on Iris)
 * at ~1.6-2 s — the accepted boundary, measured survived. 65536 would
 * price it at 25 s, past every watchdog on record. So the ceiling is now
 * a FUNCTION of the one instrument that sees the expensive band BEFORE the
 * shade queue does: the march lane's worst measured per-ray·step cost at
 * saturated widths (`marchWorstRayStepUs`, the same frame, reset with the
 * march EMA). The shade chain is the same DE at the same query field — a
 * hit's cost is its probe taps' evals, and the march crossed every band
 * the drain will shade — so the product stays bounded:
 *
 *     width ≤ SHADE_CEILING / (BAND_EVALS_BOUND × worstRayStepUs)
 *     cliff  = width × marginal ≤ width × BAND_EVALS_BOUND × worstRayStepUs
 *            ≤ SHADE_CEILING
 *
 * with BAND_EVALS_BOUND the conservative wall-normalized evals per hit:
 * the shade chain's own eval budget (shadow 32 steps + normal/AO taps ≈
 * 44-64 evals at the full tier) times the shadow-corridor margin (a
 * shadow ray may traverse bands the primary rays never crossed — the one
 * hole a march reading cannot close), together 4096. The record's scenes
 * sit far inside it: marginal/worstRayStep measures 130-600 (mandelboxKifs
 * ~195, the sphaira ~600, kaleido4 ≤65), so the bound's product holds with
 * ~7x margin, and the RESIDUAL is stated, not hidden: a scene whose shade
 * bands cost more than 4096× the march's worst saturated per-eval rate can
 * still land one bad dispatch — the constant prices that risk at the same
 * ~2 s the shipped 4096 cap accepted, now across every width instead of
 * only below 4096.
 *
 * THE FLOOR. `shadeBandHitCap` never returns less than
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR} — the legacy 4096 — so no
 * scene's width shrinks below what shipped before the raise: the heaviest
 * recorded scenes' widths are byCost- or ladder-bound below it and their
 * behavior is byte-identical, while the floor only ever LIFTS the ceiling
 * the band argument would otherwise impose on them.
 */
export const SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND = 4096;

/** The band ceiling's floor — the hit cap the first four months shipped,
 * kept as the width's lower bound so the band argument can never shrink a
 * scene's width below its shipped behavior. See
 * {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND}. */
export const SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR = 4096;

/**
 * The hit-shade width's band-aware ceiling, from the march lane's own
 * worst measured per-ray·step rate — see
 * {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND} for the argument and its
 * stated residual. `worstRayStepUs` of 0 (nothing measured yet) returns
 * the hard cap: the capacity ladder paces the climb out of the cold model
 * through measured doublings, which is the same first-encounter bound the
 * 4096 cap provided, at ladder speed instead of by decree. Pure so the
 * bound is unit-tested.
 */
export function shadeBandHitCap(worstRayStepUs: number): number {
  const worst = Math.max(worstRayStepUs, 1e-6);
  const ceiling =
    (SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000) /
    (SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND * worst);
  return Math.max(
    SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR,
    Math.min(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH, Math.floor(ceiling)),
  );
}

/** First hit-batch CAPACITY of a frame — deliberately minimal: even at
 * the worst per-hit cost measured on Iris (~250 ms full-width probes at a
 * near-surface silhouette), one workgroup's worth of hits stays well
 * under the ~7.5 s i915 watchdog while the frame's first measurements
 * come in (the wall doesn't scale with batch size inside a workgroup —
 * see {@link shadeHitBatchSize}). Floored at
 * {@link SURFACE_COMPUTE_WORKGROUP_SIZE} rather than lower: starting
 * below one workgroup couldn't reduce per-submission wall either, and it
 * only kept the first hit batches measuring in the degenerate regime that
 * fed the old floor's trapdoor.
 *
 * THIS IS ALSO THE WHOLE COST PRIOR. A frame opens with an EMPTY cost
 * model ({@link ShadeHitCost} zeroed) rather than a pessimistic per-hit
 * guess, because a prior on top of this cap could only make the first
 * batches smaller than one workgroup — which the floor forbids anyway —
 * while costing the frame a long climb back out of it (the old 20 ms/hit
 * prior decayed at 0.4 per dispatch and held ~7 dispatches at the floor
 * before the measurements it was guarding against could speak).
 * The cap ladder is the first-encounter bound; the model is the sizer. */
export const SURFACE_COMPUTE_SHADE_HIT_CAP_START =
  SURFACE_COMPUTE_WORKGROUP_SIZE;

/** Hard ceiling (ms) on the PREDICTED TOTAL cost of one hit dispatch —
 * where {@link shadeHitAllowanceUs}'s latency-bound allowance stops
 * buying hits. 3.75x under the ~7.5 s i915 preemption watchdog, and the
 * frame presents and re-checks its wall budget between dispatches, so
 * being generous here costs at most one dispatch of added cancel latency
 * on a pose about to be abandoned.
 *
 * IT SITS AT 2 s AND NOT 1 s FOR A MEASURED REASON. A ceiling on the
 * total necessarily squeezes the allowance to nothing as the intercept
 * approaches it — the intercept is measured, not chosen, so the only
 * lever left is refusing to put hits in a dispatch that is going to cost
 * that much anyway, which is the settle-park trapdoor rebuilt inside its
 * own replacement. That squeeze has to sit OUTSIDE the range real scenes
 * measure in, and mandelboxKifs — the hardest scene this project has —
 * measures its intercept between 430 and 960 ms. At 1 s the squeeze bit
 * that scene directly (its allowance fell to 38 ms and the sizer floored
 * at one workgroup while a 500-hit batch would have cost 4% more); at 2 s
 * it does not bite until a dispatch's FIXED cost alone is a watchdog
 * conversation, where declining to add work is the right
 * answer rather than a trapdoor. */
export const SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS = 2000;

/**
 * How much MARGINAL work one hit dispatch may carry per unit of the fixed
 * cost it is going to pay anyway — the middle term of
 * {@link shadeHitAllowanceUs}, and the dial that sets the hit batch width
 * on every scene whose fixed cost is worth more than an eighth of the pass
 * target.
 *
 * READ IT AS A WIDTH, NOT AS AN EFFICIENCY, because that is what it is.
 * {@link nextShadeHitCost} preserves `interceptUs = PIVOT · marginalUs`
 * wherever its clamps do not bind — see the proof in that function's doc
 * — so in this branch `allowance / marginal` is `this constant × PIVOT`
 * and nothing about the scene survives into the answer. At 1, which is
 * what the two-term model shipped, that is 512 hits on every scene in the
 * project; at 7 it is 3584. Read as an UPPER BOUND: the marginal's decay
 * floor takes the ratio below the pivot whenever a dispatch measures
 * under half its prediction, which a queue-limited sliver reaches
 * routinely, and the width then lands under it — the shipped kaleido4
 * settle reports 3583 at its widest and a 2464 mean. That is the same
 * non-answer about the scene from a different arbitrary number, and it
 * errs narrow.
 *
 * SEVEN, MEASURED (real Iris Xe / Mesa 25.2.8, kaleido4 — two maps at
 * kaleidoscope order 6 — 1024x640, production build, identity rotor, one
 * fresh session per cell, hit batch FORCED via `?surfaceshadehits=N` so
 * the width is independent of the model under test). One settle frame
 * shades the same ~32.3k hits at every width, so ms/frame is the
 * comparison:
 *
 *     width      64     256     512    1024    3690   10764
 *     ms/disp   287     313     321     336     395     947
 *     ms/frame  144594  39661   20503   10756   3452    2841
 *     settle    —       —       180.1s  100.1s  40.2s   35.0s
 *
 * A 168x width buys 3.3x the dispatch: the fit over all six widths is
 * `283.1 ms + 64.8 µs/hit`, so at the shipped 512 NINETY PER CENT of every
 * hit dispatch was fixed cost. 7 lands the width at 3584, which is where
 * that curve stops paying — 3690 measured 40.2 s against 10764's 35.0 s,
 * a further 13% for 2.4x the worst dispatch (441.7 ms against 1371.1 ms).
 * AND THE WORST DISPATCH DOES NOT GROW at 7: 441.7 ms against the shipped
 * width's own 397.3 ms, on a scene whose settle fell 4.5x, which is the
 * watchdog question a mean cannot answer.
 *
 * WHAT THE FIXED COST IS, since it is 283 ms rather than a submission's
 * ~1.15 ms: a hit dispatch's wall is its DEEPEST ray's shading chain —
 * ~40 zero-cutoff on-surface DE evals in series — and at kaleidoscope
 * order 6 one such eval is a deep sector-swept beam descent. Lanes run in
 * parallel across EUs, so until the batch is wide enough to fill the
 * machine that chain IS the dispatch. 512 hits is 8 workgroups on a 96-EU
 * part; it does not come close.
 *
 * WHY NOT WIDER STILL, and the answer has TWO halves. The
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} term already aims a
 * genuinely expensive scene at the ceiling, and this term must not turn a
 * dispatch into a watchdog conversation on a scene nobody has measured.
 * The other half used to be that `7 · PIVOT` = 3584 sat within 14% of the
 * 4096 the hit cap then shipped, so the cap was the next binding
 * constraint and these two dials stopped meaning what their comments say
 * past it. That collision is gone — the cap is 65536 and its safety
 * argument moved into {@link shadeBandHitCap}'s band ceiling — but the
 * width dial still stops paying at 7: the measured curve above is the
 * whole of that record, and the cap's raise changed nothing about where
 * THIS constant's knee sits. 8·intercept is the predicted total here, so
 * the ceiling still binds first wherever the fixed cost alone exceeds
 * 250 ms — and `mandelboxKifs`, the hardest scene in the project, sits
 * exactly on that boundary. Its own measurement (800x520, a 150 s fixed
 * window, since it does not settle): 387.3 -> 1299.9 hits/s, 3.36x, at a
 * worst dispatch of 2056.5 ms against the old width's 1744.5 — the
 * ceiling's number rather than this constant's, 2.8% over its predicted
 * 2000 ms and 3.6x under the ~7.5 s i915 watchdog.
 */
export const SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST = 7;

/** How far the per-hit MARGINAL estimate may fall on one measurement — a
 * halving, matching the capacity ladder's own doubling rate.
 *
 * The model's optimism needs a rate limit for the same reason its width
 * does. `nextShadeHitCost` clamps the marginal at zero, and zero means
 * FREE: the sizer then asks for the whole capacity on the strength of one
 * cheap dispatch. That is reachable — a wide batch of ground-plane
 * terminals (the ground plane queues them WITH the hits, and they shade
 * analytically) landing on a model converged to expensive fold hits reads
 * as exactly that surprise — and it is the probe-width lesson's "a cheap
 * run inflates the capacity a hit band then pays" re-opened one level up,
 * in the cost model rather than in the queue. Halving bounds the next
 * batch at twice the last, which is the rate the capacity ladder already
 * enforces, and it costs nothing measured: the marginal's per-dispatch
 * moves during a real convergence are a few percent (169.9 -> 159.9 µs
 * over the whole
 * boxfold-pair climb). */
export const SURFACE_COMPUTE_SHADE_MARGINAL_DECAY = 0.5;

/** Batch width at which one hit-dispatch measurement is half about the
 * per-dispatch INTERCEPT and half about the per-hit MARGINAL cost — the
 * attribution pivot in {@link nextShadeHitCost}. 512 = eight workgroups,
 * which is where the two-term model measured the cost-vs-width curve
 * still flat on Iris Xe (87.2 -> 136.2 ms per dispatch while hits per
 * dispatch rose ~11x): below it a measurement is nearly all fixed cost,
 * above it the marginal term is what moved.
 *
 * IT IS ALSO THE UNIT THE HIT BATCH WIDTH IS COUNTED IN, which is not
 * what the paragraph above would lead anyone to expect and is worth
 * knowing before touching it: {@link nextShadeHitCost} preserves
 * `intercept = this · marginal` wherever its clamps do not bind (proof
 * there), so {@link shadeHitAllowanceUs}'s middle term hands
 * {@link shadeHitBatchSize} up to
 * `SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST` times THIS number of hits.
 * Moving the pivot moves the shipped batch width by the same factor — a
 * second dial on the same quantity, and the one whose doc comment does
 * not say so — until the width reaches
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, past which moving it does
 * nothing (the cap was 4096 when this was written, so that crossover sat
 * at a pivot of 585; it now needs 128). Change the other one. */
export const SURFACE_COMPUTE_SHADE_COST_PIVOT = 512;

/**
 * The hit-shade cost model: `cost(n) = intercept + n·marginal`, in µs,
 * for a dispatch of `n` HIT rays.
 *
 * The two terms are physically different things and conflating them is
 * the defect this type exists to name. `interceptUs` is what a dispatch
 * costs before any width — the batch's DEEPEST ray, since lanes run in
 * parallel across EUs, so a 16-hit batch and a 512-hit batch of the same
 * scanline band cost about the same. `marginalUs` is what each extra hit
 * adds once past that. The model's own run measured the intercept at ~88
 * ms and the marginal at ~0.15 ms/hit on the boxfold pair: dividing a
 * whole submission's time by its ray count called that 5.2 ms PER HIT at
 * n=16, the sizer divided the pass target by the inflated number, picked
 * another small batch, and re-measured the same inflation — the
 * settle-park trapdoor at every width below the occupancy knee rather
 * than only at n=1.
 */
export interface ShadeHitCost {
  /** Fixed per-dispatch cost (µs), independent of batch width. */
  interceptUs: number;
  /** Added cost (µs) per hit beyond the intercept. */
  marginalUs: number;
}

/** A frame opens knowing nothing: both terms zero, so
 * {@link shadeHitBatchSize} asks for everything and
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_START} hands it one workgroup.
 * See that constant for why there is no pessimistic prior any more. */
export function initialShadeHitCost(): ShadeHitCost {
  return { interceptUs: 0, marginalUs: 0 };
}

/**
 * GPU time (µs) one hit dispatch may spend on MARGINAL work — hits — on
 * top of the intercept it is going to pay whatever its width.
 *
 * `max(pass target − intercept, K · intercept)`, and never more than
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} leaves. Below the
 * knee that is the room left inside the pass target (a ~25 ms intercept
 * leaves ~225 ms of hits to buy). Above it, it is the whole point of the
 * two-term model — spend on hits in proportion to the fixed cost already
 * being spent: a dispatch whose intercept alone is 400 ms cannot be made
 * cheaper by shrinking it, so refusing to widen it past the pass target
 * buys no safety and costs an order of throughput (64 hits for 432 ms
 * against 800 hits for 800 ms — the same work ~12x faster).
 *
 * K IS {@link SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST} AND IT IS A
 * WIDTH, not a ratio the scene has any say in — see that constant for the
 * identity that makes it one, and for the measured table that picked 7.
 * The model as first shipped used 1, which held every scene in the
 * project at 512 hits per dispatch and, on the one measured here, made
 * 90% of every hit dispatch fixed cost.
 *
 * THE CEILING TERM IS THE ONE PLACE THIS CAN STILL SHRINK, and where it
 * sits is the whole of its safety argument — see that constant. It now
 * binds from a fixed cost of 250 ms up rather than 1 s, so the scenes
 * whose dispatches are genuinely expensive are aimed at the ceiling
 * itself, which is the widest thing that was ever safe to ask for.
 *
 * `targetMs` and `ceilingMs` default to the unlit hit lane's. The LIT lane
 * passes its own ({@link surfaceComputeLightingAllowanceUs}) and keeps the
 * same shape, the middle term included, which is the point of passing them
 * rather than restating the formula: that lane once had the target branch
 * alone and floored at one workgroup.
 */
export function shadeHitAllowanceUs(
  interceptUs: number,
  targetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
): number {
  return Math.max(
    0,
    Math.min(
      ceilingMs * 1000 - interceptUs,
      Math.max(
        targetMs * 1000 - interceptUs,
        SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST * interceptUs,
      ),
    ),
  );
}

/** What a hit dispatch sized against {@link shadeHitAllowanceUs} is
 * predicted to cost in total (µs) — the number the capacity ladder judges
 * the measurement against, since a threshold has to be the number the
 * sizer aimed at. Same lane parameters as the allowance. */
export function shadeHitBudgetUs(
  interceptUs: number,
  targetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
): number {
  return interceptUs + shadeHitAllowanceUs(interceptUs, targetMs, ceilingMs);
}

/**
 * The leading fence(s) a calibration issues and does NOT hand to
 * {@link surfaceComputeFenceRoundTripMs} — they exist to put every COUNTED
 * probe at the phase a real dispatch actually lands at, rather than at a
 * cold, random phase of Firefox's polling tick.
 *
 * MEASURED (`scripts/webgpu-fence-phase.repro.mjs`, 20 reps, real AMD RX
 * 7900 XTX): a session's very first-ever fence lands at a roughly uniform
 * phase of Firefox's ~100 ms `onSubmittedWorkDone` poll (min/median/max
 * 11/54.5/99 ms), while every fence submitted right after one that just
 * resolved must wait a near-full tick (99/100/112 ms) — it starts right
 * after the tick fired. So a probe run that starts timing on the very
 * first dispatch samples a DIFFERENT, faster population than the one
 * every real frame-loop dispatch belongs to. One throwaway fence is
 * enough to land the session on that same tick-aligned phase, so the
 * count stays 1: its own timing is discarded, not averaged away.
 * (Firefox's figures here and below are from before `gpu-wait.ts`, with
 * which its fence takes ~5 ms.)
 */
export const SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES = 1;

/**
 * How many COUNTED null dispatches a session times, after the alignment
 * fence(s) above, to learn its own fence round-trip. Small, because the
 * calibration is paid at the very latency it is measuring — MEASURED at
 * five probes: ~12 ms on Chrome and ~0.50 s on Firefox, once per session,
 * against the minutes the subtraction saves there; the alignment fence
 * adds one more round-trip to each. More than one, because {@link surfaceComputeFenceRoundTripMs}
 * still takes the MINIMUM of the counted probes for jitter — the
 * alignment fence removes the one high-variance draw (a cold fence at a
 * random tick phase) a smaller count used to need, but does not make the
 * counted probes identical.
 */
export const SURFACE_COMPUTE_FENCE_PROBES = 5;

/**
 * The session's fence round-trip from its calibration probes: the
 * MINIMUM of the COUNTED probes — every sample after the leading
 * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} alignment fence(s),
 * which this function discards unconditionally — not the median or the
 * mean, because the two directions of error here are not symmetric.
 *
 * UNDER-stating the round-trip leaves part of a fixed cost in the number
 * the models read, which is the bug this whole path exists to shrink and
 * is bounded by how much was left. OVER-stating it is the dangerous
 * direction: {@link surfaceComputeDispatchWorkMs} floors at zero, so an
 * over-stated constant makes every dispatch read cheaper than it was, and
 * {@link nextShadeHitCost} takes that reading DIRECTLY — once the model
 * is calibrated the capacity ladder above it binds nothing, so on that
 * path there is no doubling-per-dispatch pace protecting anything, only
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY}'s halving per update.
 *
 * THE LEADING PROBE USED TO BE COUNTED, AND IT WAS A DIFFERENT
 * POPULATION. Firefox resolves `onSubmittedWorkDone` only on a ~100 ms
 * polling tick (Mozilla bug 1870699), not at submit time. A session's
 * very first fence is submitted at whatever random phase of that tick the
 * app happens to reach it — MEASURED roughly uniform on (0, 100] — while
 * every fence submitted right after one that just resolved must wait a
 * near-full tick (~99-112 ms), because it starts right after the tick
 * fired. Timing probes back-to-back from a cold start therefore drew
 * probe #1 from the FAST population and every later probe from the SLOW
 * one, and the minimum of the run was overwhelmingly probe #1's
 * random-phase draw rather than a stable platform constant — CONFIRMED
 * both app-free (`scripts/webgpu-fence-phase.repro.mjs`: probe #1 was the
 * minimum of the first five probes in 20/20 reps) and in-app
 * (`scripts/surface-fence-cost.verify.mjs`: probe #1 was the reported
 * minimum in all 9 runs, including one calibration of
 * 16.42 ms against four neighboring probes at 100.1-100.6 ms whose
 * under-subtraction pinned a lit capacity ladder at the one-workgroup
 * floor for a 121,519 ms settle). So the statistic was sampling a
 * DIFFERENT population from the one it gets subtracted from —
 * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} fixes that upstream, by
 * paying one throwaway fence before any COUNTED probe, so every counted
 * sample lands at the same tick-aligned phase a real dispatch does.
 *
 * THE BOUND THAT MAKES SUBTRACTING A ~FULL TICK SAFE: a tick-aligned probe
 * (near-zero host delay) is the LARGEST fence a tick-aligned dispatch can
 * ever be charged, so the aligned minimum cannot exceed one tick. A real
 * dispatch that lands with some host delay `d` after the previous fence
 * reads up to `d` cheaper than that minimum, so
 * `workMs = max(0, wallMs - fenceMs)` under-reads true work by less than
 * one tick — the residue this file has always claimed is "bounded by one
 * fence quantum" (see {@link surfaceComputeDispatchWorkMs}), now actually
 * true of the population being measured, where a random-phase draw could
 * previously leave up to a whole extra tick in every reading.
 *
 * The probes are still back-to-back on a COLD device on a session's first
 * frame, so the outliers a small COUNTED sample really carries are HIGH
 * ones — exactly the ones a median admits and a minimum rejects. The
 * floor is also the honest quantity: the round-trip is a per-fence price
 * every dispatch pays at least once, so the smallest pure round-trip
 * observed is the most that can be attributed to it without attributing
 * work.
 *
 * An empty COUNTED sample set — no samples at all, or only the alignment
 * probe(s) — means "not measured", which is a zero subtraction and
 * therefore exactly today's behaviour. Pure so the choice of statistic is
 * unit-tested.
 */
export function surfaceComputeFenceRoundTripMs(
  samples: readonly number[],
): number {
  const counted = samples.slice(SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES);
  if (counted.length === 0) return 0;
  return Math.max(0, Math.min(...counted));
}

/**
 * THE ONE CHOKEPOINT between a measured WALL dispatch and every SIZING
 * decision: the wall time with the session's own fence round-trip taken
 * out, so a per-fence constant cannot be read as the cost of the work
 * behind it. On the GPU currency (the pass-duration instrument, engaged
 * where {@link SURFACE_COMPUTE_TS_FENCE_COST_MS} allows) this function is
 * not consulted at all — the sizers read the passes' own device
 * durations, which contain no fence to subtract; the wall fallback below
 * is for the instrument's absence, and everything in this doc is that
 * path's record.
 *
 * WHY IT EXISTS. The frame loop times its dispatches across its own
 * `device.queue.onSubmittedWorkDone()`, so the fence latency is inside
 * the number (one fence per GROUP of them, since grouping — see
 * {@link surfaceComputeFenceGroupSize}). MEASURED on one real AMD RX 7900 XTX, hardware adapters
 * confirmed in both browsers: a fenced null dispatch costs 100.960 ms in
 * Firefox against 3.265 ms in Chrome — Firefox's round 100 ms suggesting
 * the promise resolves on a polling tick, so the price is per fence
 * whatever sits behind it. Fed raw to the CAPS, which compare a TOTAL
 * dispatch time against a budget, that constant is fatal rather than
 * merely wasteful — and THE TWO LADDERS FAIL DIFFERENTLY, said here
 * because a first draft of this comment had them failing the same way.
 * The LIT one quarters: no Firefox dispatch comes in under
 * {@link nextLightingRayCap}'s 50 ms target, so `Math.floor(cap / 4)`
 * walks it down to {@link SURFACE_COMPUTE_WORKGROUP_SIZE} and pins it
 * there for the life of the session. The UNLIT hit ladder cannot be
 * quartered by a fence this size at all — {@link nextShadeBatchSize}
 * quarters past `budgetMs * 2` and {@link shadeHitBudgetUs}'s own floor
 * is {@link SURFACE_COMPUTE_PASS_TARGET_MS}, so that would take a fence
 * over 250 ms — it STALLS instead: a dispatch that fit its budget reads
 * over it, the capacity never doubles, and the whole drain runs at
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_START}. Either way one full-pane
 * pass turns Chrome's few hundred dispatches into tens of thousands,
 * each paying another ~100 ms.
 *
 * THIS IS `strip-planner.ts`'S `SURFACE_STRIP_SYNC_TAX_MS` ONE ENGINE
 * OVER, and that file's record says a flat subtraction was not enough on
 * its own there — a single ms/px term absorbs whatever fixed cost the
 * constant under-states, a one-way ratchet into a 1 px absorbing state.
 * The compute arm's answer is narrower because the shape is: the hit
 * queue ALREADY carries the two-term model that file had to grow
 * ({@link nextShadeHitCost}), so the residue lands in the intercept and
 * sizing reads the marginal alone. The march's own model is single-term
 * (µs per ray·step) and does absorb it, but shrinking dilutes nothing
 * there — {@link SURFACE_COMPUTE_MARCH_CHUNK_MIN} floors the slice, and a
 * bigger slice spreads the same residue over more ray·steps, so the term
 * FALLS as the chunk grows instead of ratcheting.
 *
 * THE FLOOR IS ZERO, so the case to be careful of is an OVER-stated
 * `fenceMs`, and the pacing that bounds it is weaker than it first looks:
 * the two capacity ladders may only double per dispatch, but a calibrated
 * {@link nextShadeHitCost} reads this number directly and the ladder
 * above it then binds nothing, so on that path the only rate limit is
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY}'s halving per update. That
 * is why {@link surfaceComputeFenceRoundTripMs} takes the MINIMUM of its
 * probes rather than their middle: the error belongs on the
 * under-subtracting side, which costs throughput and nothing else. Under
 * a polling-tick fence the subtraction under-states what it removes
 * anyway (a dispatch is charged the tick it lands in, less one whole
 * tick), so the residue is bounded by one fence quantum. The march's
 * single-term EMA carries 0.6 of its previous value, so even a run of
 * under-fence measurements needs ~18 slices to walk the chunk sizer out
 * to its guard. Pure so the clamp is unit-tested.
 */
export function surfaceComputeDispatchWorkMs(
  wallMs: number,
  fenceMs: number,
): number {
  return Math.max(0, wallMs - fenceMs);
}

/**
 * HOW MUCH WORK ONE FENCE INTERVAL MAY STAND BEHIND: the smaller of what
 * the fence-tax trade ASKS for ({@link SURFACE_COMPUTE_FENCE_GROUP_MS})
 * and what the driver's job deadline ALLOWS
 * ({@link SURFACE_COMPUTE_JOB_WATCHDOG_MS} at
 * {@link SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN}).
 *
 * IT CHANGES NOTHING TODAY, AND THAT IS DELIBERATE. The allowance is
 * 2000/4 = 500 ms and the shipped target is 300 ms, so the `Math.min`
 * picks the target and every group this renderer sizes is the group it
 * sized before the bound existed. A constant that binds nothing is still
 * worth writing down when the thing it bounds is a device reset: the
 * point is that {@link SURFACE_COMPUTE_FENCE_GROUP_MS} can no longer be
 * RAISED — by a session tuning the fence tax, which is a throughput
 * decision and looks like one — past the measured ceiling without
 * something refusing it. The trade that sets the target has no term for
 * the watchdog in it at all, so left alone it would cross that ceiling
 * silently, and the failure is not a slow frame but a Surface renderer a
 * compute-only session cannot get back.
 *
 * WHY THE INTERVAL AND NOT THE DISPATCH, now that the interval's own
 * death is withdrawn. The measurement says the watchdog's unit is the
 * SUBMISSION, and each of this frame's dispatches is its own submission,
 * so a group of any size is safe on the measurement alone. Bounding the
 * GROUP is CONSERVATISM, not a second finding: the host cannot see how
 * much of its queued backlog the driver takes as one busy period, and a
 * group is at most {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} dispatches, so
 * holding the group holds every member well under the deadline whichever
 * way that goes. It costs nothing to be wrong in this direction. Pure so
 * the clamp is unit-tested at a raised target the module does not ship.
 */
export function surfaceComputeFenceGroupAllowanceMs(
  groupMs = SURFACE_COMPUTE_FENCE_GROUP_MS,
): number {
  return Math.min(
    groupMs,
    SURFACE_COMPUTE_JOB_WATCHDOG_MS / SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN,
  );
}

/**
 * HOW MANY DISPATCHES ONE FENCE MAY STAND BEHIND, from the only evidence
 * that means anything here: what a dispatch of this LANE was last MEASURED
 * to cost, with its fence taken out.
 *
 * IT IS NOT A PREDICTION, and that is the correction this function's own
 * first draft needed. Both schedulers SIZE a dispatch to hit a target —
 * {@link marchChunkFor} divides the pass target by the per-ray·step EMA,
 * {@link shadeHitBatchSize} divides the hit allowance by the marginal — so
 * a dispatch's model-predicted cost is that target BY CONSTRUCTION and
 * carries no information at all. MEASURED on Firefox at 640x360: every
 * march slice of a settle predicted exactly 250.0 ms while measuring
 * 26-29 ms of fence-free work, so a group sized off the prediction closed
 * at two dispatches on a lane where eight were affordable.
 *
 * SO THE INPUT IS THE LANE'S RUNNING MAXIMUM per-dispatch work this frame,
 * doubled to price the queued cancellation debt — this is
 * `surfaceComputeLightingFenceGroup` from the removed participating
 * medium, constant for constant, and its reasoning holds unchanged: a
 * running MAX can only ever be raised by a later, slower dispatch, which
 * is the safe direction for a decision about how much work to queue. The
 * maximum is per FRAME, so an expensive band cannot pin the group size for
 * a session.
 *
 * `null` — no dispatch of this lane has come back yet — returns 1: THE
 * PILOT. No group is built on a cost this frame has not measured, so a
 * cold or badly scaled lane misprices at most one dispatch's worth of
 * queued work rather than {@link SURFACE_COMPUTE_FENCE_GROUP_MAX}.
 *
 * `remainingMs` is the CALLER's ceiling — the time before the next
 * progressive present falls due, or before the frame budget cuts,
 * whichever is nearer. Queued work is present debt as well as
 * cancellation debt: the screen has to keep developing through a long
 * drain and a budget cut has to be able to land, so a caller with nothing
 * left to spend gets a group of one, which is the pre-grouping loop
 * exactly. Pure so all three bounds are unit-tested.
 */
export function surfaceComputeFenceGroupSize(
  peakDispatchWorkMs: number | null,
  remainingMs = Infinity,
  maxDispatches = SURFACE_COMPUTE_FENCE_GROUP_MAX,
): number {
  if (
    peakDispatchWorkMs === null ||
    !Number.isFinite(peakDispatchWorkMs) ||
    peakDispatchWorkMs < 0
  ) {
    return 1;
  }
  return Math.max(
    1,
    Math.min(
      maxDispatches,
      Math.floor(
        // The work target, already held under the driver's own job
        // deadline (surfaceComputeFenceGroupAllowanceMs), against
        // whatever the CALLER has left to spend.
        Math.min(surfaceComputeFenceGroupAllowanceMs(), remainingMs) /
          Math.max(0.01, 2 * peakDispatchWorkMs),
      ),
    ),
  );
}

/**
 * THE SECOND WAY A FENCE GROUP CLOSES: the bytes it has STAGED. A group
 * closes once what it has put through `queue.writeBuffer`/`writeTexture`
 * since its last fence — params blocks, ray lists, the frame's own uniforms
 * and textures, anything — reaches this, whatever the dispatch count or the
 * measured work would still allow.
 *
 * WHY BYTES. The app-free repro's rows, twenty reps a cell on Firefox
 * (`docs/surface-compute-renderer.md`, "It is a VOLUME, not a count"): C,
 * four dispatches staging two 16 KB writes each, dies 0/20; D, the same
 * group plus 8 MB, 7/20; E, that 8 MB behind a group of ONE, 0/20; F, 32 MB
 * across four dispatches, 13/20. Staged volume held behind one fence is
 * the killer. The device seed removed the frame prefill but not the ray
 * lists: a march slice's list and the shade FREE queue, which drains whole
 * (3.7 MB at 1280x720), both still scale with the raster. This bound is
 * what should let {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} rise safely at
 * any raster.
 *
 * IT ONLY EVER MAKES A GROUP SMALLER, NEVER EMPTY, AND SKIPS NO FENCE: a
 * dispatch whose own writes pass the ceiling still goes out, as a group of
 * one (row E). 1 MiB keeps the grouping the raised count cap was measured
 * with — eight 16 KB dispatches are 13% of it — while sitting far below
 * row D's 8 MB.
 * What no group rule can fix is row G: one dispatch whose OWN list is tens
 * of megabytes (4K-class rasters) stages that much behind its own fence.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES = 1 << 20;

/**
 * Must the open fence group close before `nextBytes` more are staged —
 * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}'s rule. Asked twice per
 * dispatch: BEFORE staging its writes (`nextBytes` = its params block plus
 * ray list), so a big write never joins a group already holding staging;
 * and AFTER submitting it (`nextBytes` = 0), so a group that has reached
 * the ceiling closes at once. An EMPTY group never closes, which is what
 * sends an oversized dispatch out alone. Pure so the rule is unit-tested.
 */
export function surfaceComputeFenceGroupStagedFull(
  groupDispatches: number,
  stagedBytes: number,
  nextBytes = 0,
  ceilingBytes = SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
): boolean {
  return groupDispatches > 0 && stagedBytes + nextBytes >= ceilingBytes;
}

/**
 * THE PRESENT-COST EMA one new measurement folds into: the first
 * measurement ADOPTS fully (a stale-zero seed must not hold a ~200 ms
 * present to the shipped 500 ms cadence — one over-frequent present is the
 * defect the policy exists to stop), later ones average at 0.5 so the
 * interval readapts within two presents after a raster change (a preview's
 * cheap presents pull it back to the base; a settle's expensive ones
 * stretch it again). Pure so the adoption rule is unit-tested.
 */
export function surfaceComputePresentCostEma(
  prev: number,
  measured: number,
): number {
  return prev === 0 ? measured : prev * 0.5 + measured * 0.5;
}

/**
 * THE INTERVAL the frame's measured present cost calls for, against
 * {@link SURFACE_COMPUTE_PRESENT_SHARE_MAX}: the shipped cadence until a
 * present's cost would exceed the share's slice of the completion-to-
 * completion period (period = interval + cost, so share = cost / period),
 * then `cost·(1−share)/share` — 4× the measured cost at the shipped 0.2.
 * The interval NEVER SHRINKS below the base, so a cheap present (a
 * preview's, an unlit one) leaves the shipped cadence byte for byte, and a
 * mid-frame raster change readapts through the EMA in two presents. Pure
 * so the share arithmetic is unit-tested.
 */
export function surfaceComputePresentInterval(
  baseMs: number,
  presentCostMs: number,
): number {
  const s = SURFACE_COMPUTE_PRESENT_SHARE_MAX;
  return Math.max(baseMs, (presentCostMs * (1 - s)) / s);
}

/**
 * THE PER-DISPATCH SHARE of one fence group's fence-free work: an EQUAL
 * split, said out loud because a group measures ONE time for N pieces of
 * work and every capacity ladder below still judges a single dispatch
 * against a budget.
 *
 * WHY EQUAL IS THE RIGHT SPLIT FOR A LADDER. The alternative — split by
 * each member's predicted cost — asks the model to say which member was
 * expensive, which is precisely what the group did not measure; it would
 * make the evidence a restatement of the prediction. An equal split
 * claims nothing beyond the group's own average, and both ladders are
 * coarse instruments (a doubling, or a quartering past twice budget) that
 * an average serves honestly. The members of a group are also nearly
 * always the same width — a drain sizes every batch from the same sizer
 * state, a sweep slices from the same EMA — with the queue-limited tail
 * the one exception, and the queue-limited rule already forbids THAT
 * member from growing a capacity.
 *
 * WHAT DOES NOT USE THIS. The two-term cost model does not need a share
 * at all: {@link nextShadeHitCost} takes the group's dispatch COUNT and
 * fits `d·intercept + N·marginal` to the one measurement, which is exact
 * at any mix of widths. And the march's per-ray·step EMA reads the
 * group's aggregate rate (its work over its total ray·steps), which is
 * what one dispatch of the same total rays would have given. So the equal
 * split is the ladders' number alone — it is not a general attribution
 * rule, and nothing here should grow into one.
 *
 * AND THE EQUAL SPLIT IS THE WALL CURRENCY'S TOOL ALONE. When the
 * pass-duration instrument is live every member carries its OWN measured
 * begin-to-end on the device — the group no longer measures one time for N
 * pieces — so the ladders judge each member's own duration and this split
 * is used only for the wall column of the trace (a fence the frame really
 * waited on is still time the frame really spent) and as the fallback
 * currency where the instrument is absent. Equal remains the WALL
 * attribution; it is no longer a stand-in for evidence.
 */
export function surfaceComputeGroupDispatchMs(
  groupWorkMs: number,
  dispatches: number,
): number {
  return groupWorkMs / Math.max(1, dispatches);
}

/**
 * How many timestamp slots one fence group may stand behind — two per
 * instrumented pass, reset after every {@link flushGroup} read. It bounds
 * the query set and its staging pair, so it must cover any group the
 * sizing rules can build: the shipped cap is two members, the
 * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES} rule closes a group
 * around ~64 march slices at the smallest useful slice, and a `?surfacefencegroup=N`
 * pin could ask for more. A group whose members do not all fit is not
 * instrumented at all — the wall currency prices it exactly as before
 * ({@link surfaceComputeGpuGroupMs}) — rather than partially priced.
 */
export const SURFACE_COMPUTE_TS_QUERY_CAPACITY = 512;

/**
 * THE FENCE COST the pass-duration instrument must stay under to engage —
 * the session's own calibrated round-trip
 * ({@link surfaceComputeFenceRoundTripMs}) is compared against
 * `SURFACE_COMPUTE_FENCE_GROUP_MS / 12` (25 ms shipped).
 *
 * WHY A CEILING AT ALL. The instrument's resolve is its own submission
 * AFTER the group's fence (`flushGroup`; the same-submission alternative
 * is measured-broken), and its map waits on that submission. On a stack
 * where a fence resolves on a poll, that adds ONE MORE POLL to every
 * group — MEASURED on Firefox (this machine's RX 7900 XTX, wgpu): fence
 * 100 ms + map wait 101 ms = 201 ms per group against the 100 ms the
 * group already pays, a ~2x settle cost the GPU currency's accuracy
 * cannot buy back. Firefox DOES expose `timestamp-query`, so a feature
 * check alone would tax the very browser the fence-tax battle was fought
 * on — the ceiling takes the decision from the session's own measured
 * fence price instead: where a fence is cheap (Chrome's ~2.4 ms, or
 * 0.35 ms on the round-trip this file now measures) the instrument is
 * free and engages; where a fence is a poll (~100 ms) the wall currency
 * stays exactly as shipped. The two known platforms were 40x apart and
 * the threshold sits an order of magnitude from each. `gpu-wait.ts` has
 * since brought Firefox's fence to ~5 ms, but every reading is still one
 * more wait in which Firefox has to be made to look: 1 s of a picture of
 * 3 s. So such a browser keeps the wall currency whatever its fence costs.
 * The `?surfacets` pins override in both directions.
 */
export const SURFACE_COMPUTE_TS_FENCE_COST_MS =
  SURFACE_COMPUTE_FENCE_GROUP_MS / 12;

/**
 * Milliseconds of GPU time per recorded pass, straight out of the mapped
 * timestamp read buffer: the pass's own begin-to-end ON THE DEVICE, in
 * submission order, nothing on the host subtracted or split. This is the
 * currency the driver's job deadline is denominated in
 * (`SURFACE_COMPUTE_JOB_WATCHDOG_MS`), which the wall share could only
 * approximate by subtracting a calibrated fence from a whole-group wall
 * and dividing it equally.
 *
 * Raw values are nanoseconds (`BigUint64` differences); a zero difference
 * is a legal reading for a trivial pass and is NOT itself the broken-
 * instrument signal — {@link surfaceComputeGpuGroupMs} owns that verdict
 * over the whole group. Pure so the conversion is unit-tested.
 */
export function surfaceComputePassDurationsMs(
  raw: ArrayLike<bigint>,
  pairs: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < pairs; i++) {
    out.push(Number(raw[2 * i + 1] - raw[2 * i]) / 1e6);
  }
  return out;
}

/**
 * THE GROUP'S GPU-SIDE CURRENCY, or `null` when the instrument's reading
 * must not be believed. `null` is the wall currency's cue:
 * `flushGroup` then sizes from the fence-subtracted wall share exactly as
 * it always has, and every consumer below (`nextShadeHitCost`, the two
 * capacity ladders, the march EMA, the group-size peaks) is written to
 * take either number without knowing which currency produced it.
 *
 * Null in three cases: no readings (the group's members were not all
 * instrumented — slot exhaustion under a group-size pin, or the feature
 * absent), a non-finite reading, and a TOTAL of zero. The first two are
 * self-evident; the third is the broken-instrument guard: a group of
 * priced members whose passes all report zero device time means the
 * timestamps are not a clock on this stack, and reading that as "free
 * work" would explode every sizer — the capacity ladders grow on
 * under-budget readings and the two-term model would converge to zero.
 * A genuinely trivial pass reads nonzero (nanosecond units), so zero is
 * reserved for the broken case.
 */
export function surfaceComputeGpuGroupMs(
  memberMs: readonly number[] | null,
): number | null {
  if (memberMs === null || memberMs.length === 0) return null;
  let total = 0;
  for (const ms of memberMs) {
    if (!Number.isFinite(ms)) return null;
    total += ms;
  }
  return total > 0 ? total : null;
}

/**
 * Adaptive hit-batch CAPACITY: grow while hit batches come in under the
 * budget they were sized for, QUARTER on a big overshoot. This is the
 * slow-trust bound layered over {@link shadeHitBatchSize}'s cost
 * prediction: a width the model has never priced can only be reached by
 * doubling through widths it has, so the climb out of an EMPTY model
 * cannot jump straight to the ceiling. The floor is one workgroup, never
 * lower — see {@link shadeHitBatchSize} for why a sub-workgroup capacity
 * buys no submission-wall safety.
 *
 * WHAT IT DOES NOT BOUND, said plainly because an earlier draft of this
 * comment claimed it did: once the model is calibrated it sizes at or
 * under the budget by construction, so this capacity grows on nearly
 * every dispatch, saturates at
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, and thereafter binds
 * nothing — the width is the MODEL's answer, not the ladder's. That is
 * the intended division (the model sizes, the ladder paces the climb),
 * and it means a cost STEP inside a calibrated frame is bounded by the
 * model's own spike response, which is reactive, plus
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY} bounding how fast the
 * model may become optimistic in the first place.
 *
 * `budgetMs` is {@link shadeHitBudgetUs}'s answer for the batch being
 * judged, NOT the fixed pass target: the growth threshold has to be the
 * same number the sizer aimed at, or the ladder freezes exactly where the
 * sizer wants to go. (It was `PASS_TARGET / 2`, which pinned the capacity
 * at whatever width cost 125 ms — ~256 hits on the measured scene,
 * against a measured optimum of ~1050.) Pure so the safety bias is
 * unit-tested.
 */
export function nextShadeBatchSize(
  current: number,
  lastBatchMs: number,
  budgetMs: number,
  max = SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
): number {
  if (lastBatchMs < budgetMs && current < max) {
    return Math.min(current * 2, max);
  }
  if (lastBatchMs > budgetMs * 2) {
    return Math.max(SURFACE_COMPUTE_WORKGROUP_SIZE, Math.floor(current / 4));
  }
  return current;
}

/**
 * Predictive hit-batch sizing, corrected by the two-term cost model: as
 * many hits as the measured MARGINAL cost says fit the dispatch budget
 * once the intercept is paid, clamped by the slow-trust capacity cap and
 * floored at one WORKGROUP rather than one hit.
 *
 * Sub-workgroup batches buy zero watchdog safety: GPU cost inside a
 * single workgroup ({@link SURFACE_COMPUTE_WORKGROUP_SIZE} threads) is
 * depth-dominated, not width-dominated — a dispatch of 64 independent
 * rays costs about as much wall time as a dispatch of 1, since lanes run
 * in parallel across EUs — so shrinking below one workgroup only
 * multiplies the number of worst-ray-cost submissions without shrinking
 * any single one of them. The model's measurement is that the same
 * argument holds to at least EIGHT workgroups, which is why the divisor
 * here is the marginal cost and not a whole submission's time over its
 * ray count: the old form charged the intercept to every hit, so the
 * predicted width fell as the batch narrowed and the sizer walked itself
 * down to the floor. Pure so the prediction is unit-tested.
 */
export function shadeHitBatchSize(
  cost: ShadeHitCost,
  cap: number,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
): number {
  const byCost = Math.floor(
    shadeHitAllowanceUs(
      cost.interceptUs,
      SURFACE_COMPUTE_PASS_TARGET_MS,
      ceilingMs,
    ) / Math.max(1, cost.marginalUs),
  );
  return Math.max(SURFACE_COMPUTE_WORKGROUP_SIZE, Math.min(cap, byCost));
}

/**
 * The predicted-total ceiling (ms) on one hit dispatch of a SLAB-COVER
 * frame: a quarter of the tightest measured submission deadline, the
 * project's standing margin, where
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} is that deadline itself.
 * The unlit lane keeps 2 s because its hardest scenes measure a fixed cost
 * near half a second and a tighter ceiling would squeeze their batches to
 * one workgroup. A covered hit runs sixteen descents where a plain one runs
 * one, so it reaches that ceiling for real, and nothing is left for a batch
 * that costs more than its prediction.
 */
export const SURFACE_COMPUTE_COVER_HIT_CEILING_MS =
  SURFACE_COMPUTE_JOB_WATCHDOG_MS / SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN;

/**
 * The TRANSPORT lane's predicted-total ceiling (ms) on one dispatch, far
 * below the shade lane's {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS}.
 *
 * The shade ceiling was placed against the i915's ~7.5 s preemption
 * watchdog, but the AMD box cuts ONE submission at ~2.0 s — the ceiling's
 * own value — so a lane whose cost is heavy-tailed can land a batch past
 * the cut on a prediction the ceiling allowed. The transport lane is that
 * lane: a ray's cost is its whole optical trace, which varies by orders of
 * magnitude between rays that exit at once and rays that ride a near-kissing
 * cusp. Measured on the RX 7900 XTX (2026-09-23), sphere-inversion glass
 * at the shade ceiling: the worst transport dispatches read 848 ms (oct6
 * pearls D3), 1436 ms (icosidodec30 D3), 1456 ms (cell24 D2) and 1847 ms
 * (tess16 D2) — each a ~3,500-ray batch the sizer grew into — and the
 * 600-cell shell at D2 lost the device (`VK_ERROR_DEVICE_LOST`).
 *
 * 500 ms is a quarter of the tightest measured cut. What it costs is more
 * submissions on the light end, where a batch was already far under it;
 * what it cannot fix is a single WORKGROUP whose trace alone outruns the
 * watchdog — only a resumable continuation (the finite backend's chunked
 * transport) bounds that, and the floor below stays one workgroup.
 */
export const SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS = 500;

/** {@link shadeHitBatchSize} for the transport lane: the same model and
 * floor, with the predicted total held under
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}. Pure, tested. */
export function transportBatchSize(cost: ShadeHitCost, cap: number): number {
  const room =
    SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS * 1000 - cost.interceptUs;
  const byCeiling = Math.floor(
    Math.max(0, room) / Math.max(1, cost.marginalUs),
  );
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.min(shadeHitBatchSize(cost, cap), byCeiling),
  );
}

/**
 * The sphere-inversion transport POOL's slot capacity: its continuation
 * buffer's slots and the most rays one pool chunk dispatches. Larger than
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, which is where the pool
 * pinned on the RX 7900 XTX: 4,096 rays is well under one wave per compute
 * unit, and every chunk's width still climbs the lane's own ladder against
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}. At 2,352 B a slot
 * the buffer is 36.8 MiB, inside the envelope's 128 MiB of additional state
 * with the export raster's transport records.
 */
export const SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS = 16384;

/**
 * The share of a transport pool's predicted pending pixels (the speculative
 * replay passes' prediction, the pool's doc) that must go pending again for
 * the next pool at that raster to speculate. A steady view repeats its
 * pending set exactly; a moving one shifts it, and every wrongly speculated
 * lane slows the chunks the real rays run in (measured: 64 lanes that never
 * went pending took a 4D preview 0.57 -> 0.96 s).
 */
export const SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP = 0.5;

/**
 * How many replay passes a ray that has GONE PENDING keeps speculated ahead
 * of its real one (the pool's doc), for rays the prediction did not seed: a
 * session's first frame at a raster has no prediction. The evidence is the
 * ray's own pending outcome, not a guess about other rays, so a session that
 * never goes pending (a 4D starter) never speculates. Pass 0 still runs
 * alone and the rest side by side: the cost sheet's worst critical path is
 * 119,747 evaluations in order against 79,021 (at 64 px; 142,712 against
 * 86,850 at 192 px), and no traced ray ran past pass 3, so one pass ahead
 * reaches nearly all of it and wastes at most one lane per pending ray.
 * MEASURED (RX 7900 XTX, pixel-identical): the 3D starter's cold 4-spp
 * settle 4.8-4.9 -> 4.1-4.3 s; its cold PREVIEW unchanged, because that
 * frame's tail is the path guard's traces, not pending chains ("Cold frames"
 * in docs/sphere-inversion-family.md). A PREDICTED ray never chains: past
 * its known depth the extra lane is pure loss, measured as the warm repeat
 * 0.82 -> 1.02 s before the exclusion.
 */
export const SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD = 1;

/** Bytes one ray costs in EACH joint-pool sample arena: states 16 + color
 * 4 + layer 4 + transport record 32 (the four per-ray buffers the
 * transport reads or writes; the joint pool is refused for lit sessions,
 * whose color is 16). */
export const SURFACE_COMPUTE_JOINT_RAY_BYTES = 16 + 4 + 4 + 32;

/**
 * THE JOINT POOL'S ARENA CEILING: the most bytes a frame's per-sample
 * arenas may hold, all samples together. A sphere-inversion glass sample's
 * transport is paced by its longest serial traces, not by the device's
 * width, so a supersampled frame queues every sample's glass rays into ONE
 * pool (finite-transport-work.ts's joint pool) and their drains overlap —
 * but only where every sample's per-ray state fits beside the pool's own
 * slots. 64 MiB holds the 8-sample app settle at 512x288 (66 MB with the
 * stride's rounding) and the envelope's 4-sample settle with room; with
 * the pool's 36.8 MiB it stays inside the envelope's 128 MiB of
 * additional state. An export raster past it keeps one pool per sample —
 * its line already passes that way.
 */
export const SURFACE_COMPUTE_JOINT_ARENA_BYTES = 64 * 1024 * 1024;

/**
 * The largest sphere-inversion table a session reads from WORKGROUP memory
 * (`surface-de-gpu.ts`'s `sphereInversionWorkgroupTable`): 256 vec4, 4 KB,
 * and never past the device's `maxComputeWorkgroupStorageSize` (the
 * session requests the default 16 KB). Each workgroup holds a copy for its
 * lifetime, so a large table would cost the dense phase occupancy, which
 * is measured only at the two glass starters' tables (43 vec4, 3D oct6;
 * 146 vec4, 4D cross8). Past the ceiling (a 24-cell's 1,250, the
 * 600-cell's thousands) the storage binding serves as before.
 */
export const SURFACE_COMPUTE_SI_WORKGROUP_TABLE_MAX_VEC4 = 256;

/** The joint pool's arena bytes, all samples together, for a supersampled
 * glass frame of `rays` at `samples` — or 0 where the frame keeps one pool
 * per sample by the size rules: the ceiling above, the device's binding
 * and buffer limits (the transport records are the widest arena) and the
 * pool word's ray field. The session-kind rules (adaptive glass, unlit,
 * unbudgeted) are the renderer's. Pure apart from `?surfacesijoint=0`. */
export function surfaceComputeJointArenaBytes(
  rays: number,
  samples: number,
  limits: { maxStorageBufferBindingSize: number; maxBufferSize: number },
): number {
  if (
    surfaceComputeSiJointOffPin ||
    samples <= 1 ||
    samples > SPHERE_INVERSION_JOINT_SAMPLES_MAX
  )
    return 0;
  const arenaRays = samples * sphereInversionJointStride(rays);
  const bytes = arenaRays * SURFACE_COMPUTE_JOINT_RAY_BYTES;
  const widest = arenaRays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES;
  return arenaRays > SPHERE_INVERSION_POOL_RAY_MASK ||
    bytes > SURFACE_COMPUTE_JOINT_ARENA_BYTES ||
    widest > limits.maxStorageBufferBindingSize ||
    widest > limits.maxBufferSize
    ? 0
    : bytes;
}

/**
 * The sphere-inversion continuation's per-submission TARGET (ms) for a
 * chunk whose quantum the ladder has grown — an eighth of
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}, a thirtieth of the
 * AMD box's ~2.0 s job cut.
 *
 * WHY A LADDER. A trace that rides the processed-path guard is 2,048
 * paths, 64 chunks at the base quantum of 32, and once the pool's queue has
 * drained those few traces are all that run: each chunk is a few rays'
 * worth of work behind a ~4 ms status round trip (measured under fixed
 * batches on the curved-glass starter's settle, RX 7900 XTX: chunks entered
 * with under a tenth of the batch still running were ~45% of the
 * transport's wall time). The base quantum exists to bound a FULL-width
 * chunk, and a draining pool no longer needs it. It grows only while the
 * pool cannot widen (the pool loop's width-first rule).
 *
 * WHY IT IS SAFE: TWO INDEPENDENT GUARDS. A chunk's rays are a subset of
 * the previous chunk's (a finished slot never restarts inside its batch),
 * so doubling the quantum at most doubles a chunk's cost at a stationary
 * per-path price, and the ladder doubles only after a chunk measured under
 * HALF this target; a chunk over the target halves the quantum, one over
 * twice it drops to the base. But a measured chunk is an AVERAGE over its
 * paths, and one path's cost spans its march's whole step budget, so a
 * lane that turns from cheap paths to a streak of expensive ones could
 * outrun any average. Hence the second guard, {@link transportQuantumCap}:
 * a FULL-width base chunk runs thousands of lanes at the base quantum, so
 * its time is the slowest of their base-quantum paths, and the quantum may
 * never grow past the multiple of the base at which the latest such
 * chunk's per-path price would reach half the transport ceiling. A subject
 * whose full-width chunk is already heavy (the 600-cell, ~0.5 s) never
 * grows.
 * Every chunk stays its own submission, so the watchdog's unit is
 * unchanged. A pause moves no pixel at any quantum
 * (`finite-transport-work.ts`), which the bench's chunk-identity rows pin.
 */
export const SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS = 64;

/** The pool's quantum ceiling from its latest full-width base chunk (the
 * target's doc, second guard): the largest multiple of `base` at which that
 * chunk's per-path price stays under half
 * {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS}, never below `base`
 * and never above `maxProcessed`, past which no trace can pause. Pure,
 * tested. */
export function transportQuantumCap(
  base: number,
  fullChunkMs: number,
  maxProcessed: number,
): number {
  const multiple = Math.floor(
    SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS /
      2 /
      Math.max(1, Number.isFinite(fullChunkMs) ? fullChunkMs : Infinity),
  );
  return Math.max(base, Math.min(maxProcessed, base * Math.max(1, multiple)));
}

/** The next chunk's quantum from the last chunk's measured work (the
 * target's doc, first guard). Never below `base`, never above `max` — the
 * pool's {@link transportQuantumCap}. Pure, tested. */
export function nextTransportQuantum(
  current: number,
  base: number,
  lastChunkMs: number,
  max: number,
): number {
  if (!(lastChunkMs <= SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS * 2))
    return base;
  if (lastChunkMs > SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS)
    return Math.max(base, Math.floor(current / 2));
  if (lastChunkMs < SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS / 2)
    return Math.min(Math.max(base, max), current * 2);
  return current;
}

/**
 * Fold one measured hit dispatch into the cost model.
 *
 * One observation, two unknowns — so the surprise (measured minus
 * predicted) is SPLIT by how much this width can speak about each term:
 * `w = n / (n + PIVOT)` of it to the marginal, the rest to the intercept.
 * A one-workgroup batch is nearly all fixed cost and moves the intercept;
 * a wide one moves the marginal. Both clamp at zero, and the split is
 * exact-fitting — after the update the model reproduces the measurement
 * at that width — so nothing is double counted in either direction.
 *
 * THE SPIKE RESPONSE SURVIVES the change of shape, which is the safety
 * property the old asymmetric EMA existed for: an expensive band lands as
 * a large positive surprise, most of it at a wide `n` (so most of it in
 * the marginal), and the next batch collapses to the floor in ONE step —
 * measured in the cost-model simulation at a 19x marginal lift and a 16x
 * batch cut from a single 30x-cost dispatch. What does NOT survive is the
 * old slow decay, and deliberately: re-earning a cheap region took ~10
 * dispatches of a frame that only had ~17, so a settle spent most of its
 * hit budget climbing out of readings that were never per-hit costs.
 *
 * THE QUEUE-LIMITED BATCH is the case that most needs the split. A sweep
 * that yields fewer hits than the sizer asked for dispatches a narrow
 * batch whose whole-submission time is dominated by the intercept; the
 * old form read that as an expensive per-hit region and shrank. Here the
 * pivot hands it to the intercept and the next full-width batch is
 * essentially unmoved. Pure so both the split and the clamps are
 * unit-tested.
 *
 * WHAT THE SPLIT CANNOT DO, and the width fix had to prove before it
 * could believe it: IT NEVER IDENTIFIES THE TWO TERMS. Unclamped, this
 * function preserves `interceptUs = PIVOT · marginalUs` IDENTICALLY. From
 * a zeroed model, one update at width n gives `I = (1−w)C` and `m =
 * wC/n`, so `I/m = n(1−w)/w = n·(P/(n+P))·((n+P)/n) = P`; and if `I =
 * P·m` already, then `I' / m' = (I + Ps/(n+P)) / (m + s/(n+P)) = P` for
 * ANY surprise s and any width n. Two parameters, one measurement, an
 * exact fit — so the RATIO is set by the attribution weight alone and the
 * data only ever moves the scale.
 *
 * THE CLAMPS BREAK IT, AND ONE OF THEM IS REACHABLE IN ORDINARY
 * OPERATION — said here because a first draft of this comment claimed the
 * identity held "whatever the measurements say", which is false and would
 * mislead exactly the reader it is written for. The marginal's decay floor
 * binds when `m + w·s/n < m·DECAY`, i.e. exactly when a dispatch measures
 * under HALF what the model predicted; the ratio then becomes
 * `2·P·(measured/predicted)`, which is BELOW P for any measurement that
 * triggered it. The intercept's own `max(0, …)` is unreachable from an
 * on-invariant state (it needs a negative measurement) but becomes
 * reachable once the ratio has already fallen.
 *
 * The trigger is the queue-limited batch two paragraphs up, which is
 * normal operation rather than a corner: a sliver of hits lands most of a
 * large positive surprise on the INTERCEPT (small n, small w), and the
 * next full-width batch then measures a fraction of that inflated
 * prediction and trips the floor. MEASURED shape, replaying the shipped
 * sizer against the width fix's own kaleido4 curve with its own drain
 * pattern: the ratio leaves P after one such pair and settles around
 * 250-310, and the width the sizer asks for lands in 1764-3584 rather
 * than pinned at `K·P`.
 *
 * SO `K · PIVOT` IS AN UPPER BOUND ON THE WIDTH, NOT A CONSTANT, and the
 * direction of the error is conservative. None of it makes the width any
 * more the SCENE's: `2·P·(measured/predicted)` is as much an artifact of
 * the attribution weight and the decay floor as `P` is. The conclusion is
 * unchanged and if anything stronger — no sizing rule here may be written
 * in terms of `interceptUs` alone.
 *
 * That is not a defect in the model, which predicts the cost at the width
 * it was measured at exactly and predicts a doubling within a factor of
 * two. It is a defect in any SIZING rule written in terms of `intercept`
 * alone: {@link shadeHitAllowanceUs}'s middle term divides an allowance
 * proportional to `I` by `m`, so it returns a constant number of hits and
 * the width it names is the CONSTANT's, not the scene's. The two-term
 * model read that branch as "spend as much again on hits as the fixed
 * cost", which is true of the model and says nothing about the machine;
 * the width fix measured the machine and found the resulting 512 hits
 * leaving 90% of every dispatch on fixed cost, four and a half times
 * slower than the same frame at 3690. So the constant is now chosen as a
 * width and measured as one.
 *
 * THE REMEDY IS NOT MORE PARAMETERS. Identifying `I` and `m` separately
 * needs two measurements at widths far enough apart to be a lever —
 * exactly the discipline this file's own record demands of a fit ("over a
 * WIDE lever or not at all") — and the sizer visits one width at a time
 * by design. `?surfaceshadehits=N` (see
 * {@link setSurfaceComputeSchedulePins}) is the lever, run offline.
 */
export function nextShadeHitCost(
  cost: ShadeHitCost,
  hits: number,
  measuredUs: number,
  /** How many DISPATCHES that one measurement covers — a fence group's
   * members, since a group measures once for all of them
   * ({@link surfaceComputeFenceGroupSize}). `hits` is then the group's
   * TOTAL hits and the model fitted is `d·intercept + N·marginal`, which
   * is the honest statement of what was measured: d fixed costs were
   * paid and N hits were shaded. One dispatch — the default — is the
   * original function character for character.
   *
   * EVERY PROPERTY ABOVE SURVIVES THE GENERALIZATION, which is why it is
   * a parameter rather than a second function. The fit stays EXACT
   * (`d·I' + N·m' = measured`, since the intercept absorbs `(1−w)s/d` on
   * each of d dispatches and the marginal `w·s/N` on each of N hits), and
   * the ratio invariant is untouched: with `w = N/(N + d·PIVOT)`,
   * `I/m = PIVOT` is preserved identically, exactly as it is at d = 1
   * (and the clamps break it in the same reachable way — see the
   * queue-limited paragraph above, which a group does not change).
   *
   * AND AT EQUAL WIDTHS IT IS THE SAME ANSWER as folding each member
   * separately at {@link surfaceComputeGroupDispatchMs}'s equal share:
   * substituting `N = d·n` and `measured = d·(C/d)` gives `w` and both
   * updates back unchanged, so the two readings of a uniform group agree
   * by algebra and not by luck. Unequal widths are where they part, and
   * the joint fit is the one that does not have to guess. */
  dispatches = 1,
): ShadeHitCost {
  const d = Math.max(1, dispatches);
  const n = Math.max(1, hits);
  const surpriseUs = measuredUs - (d * cost.interceptUs + n * cost.marginalUs);
  const w = n / (n + d * SURFACE_COMPUTE_SHADE_COST_PIVOT);
  return {
    interceptUs: Math.max(0, cost.interceptUs + ((1 - w) * surpriseUs) / d),
    marginalUs: Math.max(
      0,
      // The rate limit on optimism — see
      // SURFACE_COMPUTE_SHADE_MARGINAL_DECAY. Nothing else stops one
      // cheap dispatch from clamping the marginal to zero, which the
      // sizer reads as "hits are free" and answers with the whole
      // capacity.
      cost.marginalUs * SURFACE_COMPUTE_SHADE_MARGINAL_DECAY,
      cost.marginalUs + (w * surpriseUs) / n,
    ),
  };
}

/** Everything the hit-shade sizer learns during a frame, in one mutable
 * carrier so a supersampling job can hand it to the next pass. See the
 * `sizer` declaration in `runFrame` for why that carry is sound
 * for passes of one job and for nothing else. */
interface ShadeSizerState {
  cost: ShadeHitCost;
  cap: number;
  /** A LIT hit dispatch is priced apart from an unlit one: it pays a
   * bounded visibility march per emitter per hit, so its two-term model
   * and its capacity ladder are its own. `surfaceCost` is LIVE — every lit
   * hit dispatch feeds it through `nextShadeHitCost`, so
   * `surfaceComputeLightingRayBatch` sizes on this scene rather than on a
   * fixed conservative width. An inert cost lane is a pinned width, not a
   * safe default: these lanes shipped inert once and pinned every lit
   * dispatch at ONE WORKGROUP, which cost a 64 px settle 17.7x. */
  lighting?: {
    surfaceCost: ShadeHitCost;
    rayCap: number;
  };
}

export const SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS = 50;

/**
 * The lit lane's predicted-total ceiling (ms) on one dispatch: the
 * transport lane's, {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS},
 * for the transport lane's reason. A lit hit's cost is its visibility
 * marches, and they are heavy-tailed: one hit leaves both lights in a
 * handful of steps, its neighbour creeps through a porous shell for its
 * whole budget. MEASURED (real RX 7900 XTX) on Platonic Bloom's Menger ->
 * Sierpinski leg at blend 0.99: one 64-hit dispatch ran up to 170 ms, and
 * 4,096- and 16,384-hit dispatches both peaked at ~210 ms. So the worst
 * dispatch is set by its slowest ray, not its width, and the predicted
 * total it may be sized to stays a quarter of the AMD box's ~2.0 s cut.
 */
export const SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS =
  SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS;

/** {@link shadeHitAllowanceUs} for the LIT lane: the room inside the lit
 * dispatch target while the fixed cost fits there, `K · intercept` once it
 * does not, and never past the lit ceiling.
 *
 * THE MIDDLE TERM IS THE FIX. This lane once sized on
 * `(target - intercept) / marginal` alone, the target branch, which answers
 * one workgroup as soon as the fixed cost nears 50 ms. A lit scene whose
 * slowest ray takes that long then shaded 64 hits per dispatch on an
 * otherwise idle GPU: MEASURED (real RX 7900 XTX, Platonic Bloom's
 * Menger -> Sierpinski leg at blend 0.99, 320x180, 8 samples), 658 of the
 * frame's 929 lit dispatches sat at the one-workgroup floor at ~985 us per
 * hit, against ~12 us per hit in its few wide ones, and the settle took
 * 108.5 s. Forced to 4,096 and 16,384 hits the same frame settled in
 * 12.7 s and 6.4 s with an identical census. Unlit default lighting
 * settles that frame in 2.7 s, and the timeline's clip export spent
 * 90-280 s per frame over that leg's last tenth. The unlit lane learned the
 * same lesson first (that function's doc: a dispatch whose fixed cost
 * alone is the target cannot be made cheaper by shrinking it).
 *
 * BELOW `target / (1 + K)` (6.25 ms) nothing changes: the target branch
 * binds exactly as it always did, so every cheap lit scene, the cathedral
 * included, sizes as before. */
export function surfaceComputeLightingAllowanceUs(interceptUs: number): number {
  return shadeHitAllowanceUs(
    interceptUs,
    SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
    SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
  );
}

/** What a lit dispatch sized against
 * {@link surfaceComputeLightingAllowanceUs} is predicted to cost in total
 * (ms): the threshold {@link nextLightingRayCap} judges that dispatch
 * against, recorded when the batch is sized. */
export function surfaceComputeLightingBudgetMs(interceptUs: number): number {
  return (
    shadeHitBudgetUs(
      interceptUs,
      SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
      SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
    ) / 1000
  );
}

/** The lit terminal dispatch's width: as many hits as the lit lane's
 * measured MARGINAL says fit {@link surfaceComputeLightingAllowanceUs},
 * under the capacity ladder's cap, floored at one workgroup.
 * NO FIXED RAY CEILING of its own — the ladder's cap is the device's own
 * per-dispatch ray ceiling, and the batch site clamps at it again
 * (MEASURED: the fixed 4096 this used to share with the unlit batch
 * constant sat at the ceiling in 3,970 of 3,976 steps at ~15-25 ms each
 * against its own 50 ms target; lifting it to the device cap cut a lit
 * cathedral settle 118.75 s -> 21.52 s, 5.5x, the settled frame
 * byte-identical — docs/cinematic-surface-lighting.md). */
export function surfaceComputeLightingRayBatch(
  surfaceCost: ShadeHitCost,
  cap: number,
): number {
  const width = Math.min(
    cap,
    surfaceComputeLightingAllowanceUs(surfaceCost.interceptUs) /
      Math.max(1, surfaceCost.marginalUs),
  );
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.floor(width / SURFACE_COMPUTE_WORKGROUP_SIZE) *
      SURFACE_COMPUTE_WORKGROUP_SIZE,
  );
}

/**
 * The LIT capacity ladder: how fast the lit hit width may climb, paced by
 * the last dispatch's measured time against the budget that dispatch was
 * sized for ({@link surfaceComputeLightingBudgetMs}, which is the lit
 * target for every cheap scene).
 *
 * It exists for the same reason {@link nextShadeBatchSize} does one queue
 * over: the two-term model sizes, the ladder paces the climb, so a scene
 * nobody has measured cannot go from one workgroup to the device's own
 * dispatch ceiling on a single cheap dispatch. Doubling on evidence and
 * quartering on a 2x overrun are that file's shape deliberately, not a
 * second set of dials, so it is that function, with the lane's ceiling.
 *
 * THE THRESHOLD IS THE BUDGET, NOT THE FIXED TARGET, for the reason that
 * function's own record gives: a threshold must be the number the sizer
 * aimed at, or the ladder freezes where the sizer wants to go. Judged
 * against the bare 50 ms target, a lit scene whose single workgroup costs
 * 50-100 ms could neither climb nor be quartered, and its width stayed at
 * the floor (the measured case at {@link surfaceComputeLightingAllowanceUs}).
 *
 * THE CEILING IS THE DEVICE'S, not a fixed constant: the shipped 4096
 * arrived with the authored-lighting integration as "one fixed
 * conservative width" copying the unlit batch number, with no derivation,
 * and sat at the ceiling in 3,970 of 3,976 steps at ~15-25 ms per
 * dispatch against its own 50 ms target on a lit cathedral (1920x1057,
 * 8 samples) — the settle ran 118.75 s against 21.52 s with the ceiling
 * lifted to 65536, the settled frame byte-identical
 * (docs/cinematic-surface-lighting.md). The caller passes {@link
 * surfaceComputeMaxDispatchRays}, so the climb stops only where the
 * device itself stops.
 *
 * WHY THE CLIMB IS WORTH PACING AT ALL, measured on the participating
 * medium this renderer no longer has (real AMD RX 7900 XTX, cathedral,
 * 64x64 = 4096 rays, one sample, width forced through
 * `?surfaceshadehits=N`): the settle ran 27.22s at width 64 against 1.54s
 * at 4096, a 17.7x range for identical coverage at every width, because
 * 64 invocations do not begin to fill the machine. The medium is gone but
 * the lesson is not — a lit dispatch's fixed cost still dominates a narrow
 * one, and the image does not change with the width. Pure so the safety
 * bias is unit-tested.
 */
export function nextLightingRayCap(
  current: number,
  worstDispatchMs: number,
  budgetMs: number,
  ceiling: number,
): number {
  return nextShadeBatchSize(current, worstDispatchMs, budgetMs, ceiling);
}

/**
 * How many DE steps the next sweep gives every active ray, from the
 * costliest dispatch of the sweep that just ran: double while it came in
 * under the pass target, hold up to twice the target, and come back down
 * in proportion past that. Pure so the pacing is unit-tested.
 *
 * THE MEASUREMENT IS NOT OPTIONAL. Once an active list is down to a few
 * thousand rays a dispatch's cost is its slowest workgroup's, whatever its
 * width, and that is work the per-ray·step EMA and the watchdog cap both
 * decline to hear (too few ray·steps). The loop used to pass 0 here, so the
 * ladder doubled blind: on the Hyperbox KIFS at slice thickness 0.25 one
 * step cost up to 340 ms, 641 rays x 4 steps measured 1262 ms, and the next
 * sweep's 348 rays x 8 steps outran the 2 s submission deadline and took
 * the GPU down (RX 7900 XTX). Doubling under the target predicts at most
 * twice it, a quarter of that deadline.
 *
 * It reads the LAST sweep and not the frame's worst, so one reading
 * inflated by other work on the machine costs one sweep and no more.
 */
export function nextStepsPerPass(current: number, lastPassMs: number): number {
  const holdMs = 2 * SURFACE_COMPUTE_PASS_TARGET_MS;
  if (lastPassMs > holdMs) {
    return Math.max(1, Math.floor((current * holdMs) / lastPassMs));
  }
  if (
    lastPassMs < SURFACE_COMPUTE_PASS_TARGET_MS &&
    current < SURFACE_COMPUTE_MAX_STEPS_PER_PASS
  ) {
    return Math.min(current * 2, SURFACE_COMPUTE_MAX_STEPS_PER_PASS);
  }
  return current;
}

/**
 * Nearest-neighbor resample of the previous frame's pixels into a new
 * raster — the compute path's analogue of the strip settle's
 * preview-seeded target (scene.ts beginSurfaceSettle): unresolved rays
 * show the last known image instead of bare backdrop, so a settle's
 * progressive presents never look WORSE than the preview they follow.
 * Pure so the row mapping (row 0 = bottom on both sides) is unit-tested.
 */
export function resampleSurfacePixels(
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) {
    const sy = Math.min(
      srcHeight - 1,
      Math.floor(((py + 0.5) / height) * srcHeight),
    );
    for (let px = 0; px < width; px++) {
      const sx = Math.min(
        srcWidth - 1,
        Math.floor(((px + 0.5) / width) * srcWidth),
      );
      const s = (sy * srcWidth + sx) * 4;
      const o = (py * width + px) * 4;
      out[o] = src[s];
      out[o + 1] = src[s + 1];
      out[o + 2] = src[s + 2];
      out[o + 3] = src[s + 3];
    }
  }
  return out;
}

/** Bytes the WIDEST per-ray buffer costs (the `vec4f` ray state) — the one
 * a device's buffer/binding ceilings bite first. It has no staging twin
 * since the march status side-channel landed: nothing reads it back. */
export const SURFACE_COMPUTE_RAY_STATE_BYTES = 16;

/** Bytes of GPU buffer ONE ray costs a frame, across all eight per-ray
 * buffers: states 16 + active 4 + color 4 + stagingColor 4 + layer 4 +
 * stagingLayer 4 + status 4 + stagingStatus 4. Was 36 immediately before
 * the background-composite sidecar; the earlier status-side-channel change
 * had cut 44 to 36 by trading the 16 B/ray states staging twin for a 4 B/ray
 * status side-channel and its own twin. */
export const SURFACE_COMPUTE_RAY_BYTES = 44;

/** Authored lighting replaces color and stagingColor by vec4f radiance;
 * all six other per-ray buffers keep their frozen layout. */
export const SURFACE_COMPUTE_LIGHTING_RAY_BYTES = 68;

/** The optical transport's per-ray record: TWO vec4f — radiance.rgb +
 * residual, then status/failure/reason/generation. Allocated only under
 * the session's optics gate; the seed zeroes it per frame. */
export const SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES = 32;

/** Byte count as MiB, for the size errors' messages. */
function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/**
 * Rays ONE dispatch may cover on a device with these limits. Every
 * dispatch this module issues is one-dimensional — `ceil(count /
 * SURFACE_COMPUTE_WORKGROUP_SIZE)` workgroups along x — so
 * `maxComputeWorkgroupsPerDimension` IS a ray count once multiplied
 * through, and the device is requested without raising that limit (only
 * the two storage ones), which pins it at WebGPU's spec minimum 65535 on
 * every adapter: 4,194,240 rays.
 *
 * BOTH SIZING PATHS CLAMP AT IT, and neither did before. A free shade
 * batch asks for its whole queue by design. A march slice is
 * `min(cost-EMA prediction, active list)`, and the EMA is MEASURED, so a
 * cheap far-field frame drives the prediction above the active list and
 * the whole list goes out as one dispatch. Either is only a problem on a
 * raster bigger than this ceiling — and {@link surfaceComputeMaxFrameRays}
 * of a spec-minimum 128 MiB storage binding is 8.4M rays, twice it, which
 * a hidpi 1440p pane sits inside. WebGPU answers an over-limit
 * `dispatchWorkgroups` with a validation error that invalidates the
 * encoder, so the submission silently does NOTHING and those rays keep
 * whatever their pixels were seeded with: a wrong image, not a crash,
 * which is why it has never been reported. Pure so the arithmetic is
 * unit-tested.
 */
export function surfaceComputeMaxDispatchRays(limits: {
  maxComputeWorkgroupsPerDimension: number;
}): number {
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.floor(limits.maxComputeWorkgroupsPerDimension) *
      SURFACE_COMPUTE_WORKGROUP_SIZE,
  );
}

/**
 * The largest raster ONE frame may allocate for on a device with these
 * limits, in rays. `states` is both the widest per-ray buffer and a bound
 * STORAGE buffer, so it meets whichever ceiling is lower — and it is the
 * binding ceiling that decides, which is why the status side-channel's
 * cheaper readback (one 4 B/ray status buffer in place of the 16 B/ray
 * staging twin) cuts a frame's total commitment without moving this
 * bound. Pure so the arithmetic behind a refusal is unit-tested.
 *
 * DELIBERATELY NOT MET AGAINST {@link surfaceComputeMaxDispatchRays},
 * even though that one is the lower of the two on a spec-minimum device:
 * a frame's rays are a MEMORY question and a dispatch's are a
 * SUBMISSION-SHAPE one, and folding the smaller in here would make a 4K
 * pane (8.3M rays, inside a spec-minimum 128 MiB binding) fit one rung
 * softer for a ceiling no single piece of work has to meet. Every
 * dispatch this loop issues is sized at its own site, and clamps there.
 */
export function surfaceComputeMaxFrameRays(limits: {
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
}): number {
  const widest = Math.min(
    limits.maxBufferSize,
    limits.maxStorageBufferBindingSize,
  );
  return Math.max(1, Math.floor(widest / SURFACE_COMPUTE_RAY_STATE_BYTES));
}

/**
 * Rays one CAPTURE tile may cost, however much the device would allow. A
 * frame's buffers are 44 B/ray and its host mirrors another ~28 B/ray, so
 * an untiled 4x export of a 1920x1057 pane (32.5M rays) commits ~1.43 GB
 * of GPU memory plus its host mirrors and reads back up to 130 MB of ray status per march sweep
 * (a flat 520 MB of ray STATE before the status side-channel) — a device
 * that reports gigabytes of `maxBufferSize` will still refuse or thrash.
 * At this cap a tile is ~176 MB of GPU buffers, comfortably above the live
 * rasters the same code paths run all session (a 1920x1057 pane is 2.0M
 * rays), so tiling costs an export nothing it was not already paying per
 * frame.
 */
export const SURFACE_COMPUTE_MAX_TILE_RAYS = 4_000_000;

/**
 * Rows per capture tile: as tall a band as {@link
 * SURFACE_COMPUTE_MAX_TILE_RAYS} and the device's own ceiling allow,
 * BALANCED across the tiles it takes (so the last band is never a
 * one-row remainder, and the export modal's per-tile progress advances
 * evenly). Full-width bands on purpose — rows are the raster's own
 * contiguous unit, so a tile's pixels land in the assembled image with
 * one `set`. Floored at ONE row, which no real device can refuse: an
 * export row is at most EXPORT_MAX_LONG_SIDE rays (~131 KB of ray
 * state) against a `maxStorageBufferBindingSize` whose SPEC MINIMUM is
 * 128 MiB. Real light works in square blocks of pixels: given their side, every
 * band starts on one's edge, as they lie in the whole image. A band that is
 * traced with rows `beyond` its own ({@link surfaceComputeLensRows}) leaves room
 * for them, but has no fewer of its own, or the export would hardly get on.
 * Pure so the bound is unit-tested.
 */
export function surfaceComputeTileRows(
  width: number,
  height: number,
  maxFrameRays: number,
  block = 1,
  beyond = 0,
): number {
  const cap = Math.max(
    1,
    Math.min(maxFrameRays, SURFACE_COMPUTE_MAX_TILE_RAYS),
  );
  const fits = Math.max(1, Math.floor(cap / Math.max(1, width)));
  if (fits >= height) return height;
  const perTile = Math.max(1, fits - 2 * beyond, Math.min(fits, beyond));
  const rows = Math.ceil(height / Math.ceil(height / perTile));
  const up = Math.ceil(rows / block) * block;
  return up <= perTile ? up : Math.floor(rows / block) * block || rows;
}

/**
 * Shrink a raster to fit a device's own frame ceiling, keeping its
 * aspect. The live pane cannot tile the way a capture can — one frame IS the
 * image — so an enormous drawing buffer (a hidpi 5K desktop) that would
 * overrun {@link surfaceComputeMaxFrameRays} traces slightly soft and
 * blits up, the preview tier's own mechanism, instead of failing to
 * allocate. Pure so the fit is unit-tested.
 */
export function fitSurfaceComputeRaster(
  width: number,
  height: number,
  maxFrameRays: number,
): { width: number; height: number } {
  if (width * height <= maxFrameRays) return { width, height };
  const s = Math.sqrt(maxFrameRays / (width * height));
  let w = Math.max(1, Math.floor(width * s));
  let h = Math.max(1, Math.floor(height * s));
  if (w * h > maxFrameRays) {
    // Only reachable for a ceiling below one row or column of the raster
    // — no real device — but the fit has to hold there too.
    w = Math.max(1, Math.min(w, Math.floor(maxFrameRays / h)));
    h = Math.max(1, Math.min(h, Math.floor(maxFrameRays / w)));
  }
  return { width: w, height: h };
}

/**
 * Ray-work `done` tally for a settle's progress report.
 *
 * A ray's unit of progress splits half march, half shade: the march half
 * accrues CONTINUOUSLY as the ray consumes its step budget, lands in full
 * on going terminal, and the shade half lands when the pixel is shaded.
 * Counting only shaded rays displayed a heavy frame's whole first march
 * sweep as 0% for a minute of honest work, then read the cheap miss-drain
 * as a sprint; crediting only TERMINAL rays (the first fix) still parked
 * a fully in-sphere pose at a low pct through its long first sweep — no
 * ray terminates until deep into the step budget, so the sweep's real
 * work stayed invisible. Sub-ray credit is exact host-side bookkeeping,
 * no extra readback: the kernel's march loop breaks only on terminal
 * transitions, so a still-ACTIVE ray has consumed exactly the steps the
 * host issued to it (`sweepSteps`, plus `stepsThisPass` for the `sliced`
 * rays the current sweep has already dispatched), never more than
 * `marchSteps` by the exhaustion rule.
 *
 * Monotone by construction: step fractions only grow (capped at 1, and
 * a marching ray's credit never exceeds the terminal half), `active`
 * only shrinks, queues only move rays toward shaded; exactly `rays` at
 * frame completion.
 */
export function surfaceComputeProgressDone(tally: {
  /** Frame ray total. */
  rays: number;
  /** Rays still on the active list. Mid-sweep this includes rays whose
   * terminal status hasn't been read back yet — they credit as marching,
   * an undercount that resolves upward at the sweep's end. */
  active: number;
  /** Terminal rays queued for a shade batch, hits and misses alike. */
  shadeQueued: number;
  /** March steps every active ray received from COMPLETED sweeps. */
  sweepSteps: number;
  /** Active rays the current sweep has already dispatched — they hold
   * `stepsThisPass` steps beyond `sweepSteps`. */
  sliced: number;
  /** Steps the current sweep issues per dispatched ray. */
  stepsThisPass: number;
  /** Per-ray march budget (`spec.marchSteps`). */
  marchSteps: number;
}): number {
  const budget = Math.max(1, tally.marchSteps);
  const before = Math.min(1, tally.sweepSteps / budget);
  const after = Math.min(1, (tally.sweepSteps + tally.stepsThisPass) / budget);
  const marching =
    0.5 * (tally.sliced * after + (tally.active - tally.sliced) * before);
  return tally.rays - tally.active - 0.5 * tally.shadeQueued + marching;
}

const WHITE_LUT = new Uint8Array(256 * 4).fill(255);

/**
 * Everything {@link SurfaceComputeRenderer}'s constructor needs, built up
 * by the (long) {@link SurfaceComputeRenderer.buildOnDevice} driver. The
 * same shape `GpuFlameBackendInit` takes one module over, and for the
 * same two reasons: there are enough GPU resources here that positional
 * arguments would be unreadable, and a NAMED init object is an injection
 * point — `surface-compute.test.ts` drives this renderer's
 * deferred-teardown state machine over a fake device through it, which a
 * private constructor behind an adapter-acquiring `create()` offered no
 * way to reach. Production code still arrives through
 * {@link SurfaceComputeRenderer.create}, never by naming this type.
 */
export interface SurfaceComputeRendererInit {
  device: GPUDevice;
  /** The system's target at enter. A system EDIT re-enters the session (see
   * {@link SurfaceComputeRenderer.create}); the one in-place retarget is
   * {@link SurfaceComputeRenderer.setSystem}, within this session's
   * {@link shape}. */
  target: SurfaceComputeAnyTarget;
  /** The settings and shape {@link SurfaceComputeRenderer.create} built the
   * session from ({@link surfaceComputeSessionPlan}): what
   * {@link SurfaceComputeRenderer.setSystem} plans a new system under and
   * compares it against. Absent on a hand-built renderer, which then
   * refuses every swap. */
  settings?: SurfaceComputeSessionSettings | null;
  shape?: SurfaceComputeSessionShape | null;
  marchPipeline: GPUComputePipeline;
  marchLayout: GPUBindGroupLayout;
  shadePipeline: GPUComputePipeline;
  shadeLayout: GPUBindGroupLayout;
  /** ifs4 only: the slab-free kernel pair every sliceHalfW=0 frame rides
   * — null for every other target kind. */
  marchPipelineNoSlab: GPUComputePipeline | null;
  shadePipelineNoSlab: GPUComputePipeline | null;
  /** The optical transport pass — compiled from the shade module's
   * `transportRays` entry under the session's optics gate; null for every
   * classic session. The NoSlab twin mirrors the shade pipeline's ifs4
   * pair. */
  transportPipeline: GPUComputePipeline | null;
  transportPipelineNoSlab: GPUComputePipeline | null;
  /** Sphere-inversion glass only: continuation over the generic
   * path stride, on binding 16. Omitted selects the production quantum;
   * zero is the uninterrupted equivalence control. */
  sphereInversionTransportChunkPaths?: number;
  /** Sphere-inversion glass only: the ADAPTIVE transport schedule — the
   * refill pool (`finite-transport-work.ts`'s slot word) with its
   * per-submission quantum ladder ({@link nextTransportQuantum}) — in place
   * of fixed batches at a fixed quantum. True exactly when no caller or pin
   * chose the quantum, so a pinned quantum stays the fixed schedule it
   * names (the A/B arm). */
  sphereInversionAdaptiveSchedule?: boolean;
  /** The pending chain's replay log ON (si glass shade sessions only): the
   * kernel was generated with the log, the pool arms and pins slots, and
   * the log buffers exist. The codegen's own default is on; this field
   * mirrors the create-time decision for the buffers and the pool. */
  transportLogOn?: boolean;
  /** Diagnostic override of the shader's existing coupled path/interface cap. */
  transportMaxPaths?: number;
  /** The frozen `opticsMaps` lane buffer (packSurfaceGpuOpticsMaps) —
   * null when no slot resolves optics. */
  opticsMapsBuf: GPUBuffer | null;
  /** The frame seed (`surfaceComputeSeedWgsl`, lighting variant matching the
   * session's compile gate): writes `color`/`layer`/`states` on the device
   * so no frame stages them through the queue. */
  seedPipeline: GPUComputePipeline;
  seedLayout: GPUBindGroupLayout;
  /** The seed's 16-byte `SeedParams` uniform. */
  seedBuf: GPUBuffer;
  paramsBuf: GPUBuffer;
  shadeBuf: GPUBuffer;
  mapsBuf: GPUBuffer;
  /** What {@link mapsBuf} was filled with, for the opacity states to flip
   * their flags in. Absent draws every faded map solid. */
  mapsData?: Float32Array<ArrayBuffer>;
  /** {@link surfaceComputeMapsKey} of the plan. */
  mapsKey?: string;
  /** {@link SurfaceComputeSessionPlan.realLightSource}. */
  realLightSource?: SurfaceComputeSessionPlan["realLightSource"];
  shadeMapsBuf: GPUBuffer;
  lutTex: GPUTexture;
  /** Balloon-only LUT, allocated only for a target compiled with balloon. */
  balloonLutTex?: GPUTexture | null;
  /** Mesh-only conservative R32F atlas at frozen binding 11. */
  meshSdfTex?: GPUTexture | null;
  /** Lighting-only full-image backdrop texture, initially a valid 1x1. */
  lightingBackgroundTex?: GPUTexture | null;
  /** Session compile gate and color-buffer ABI; absent retains RGBA8. */
  lighting?: boolean;
  lutSamp: GPUSampler;
  /** The GPU-side pass-duration instrument, or null when the device
   * exposes no `timestamp-query` — the wall currency then prices every
   * dispatch exactly as shipped. Null also on a broken instrument mid-
   * session (see {@link tsBroken}). */
  timestamps?: SurfaceComputeTimestampInstrument | null;
  /** Adapter label from create()'s requestAdapter — surfaced in the UI's
   * backend disclosure; undefined when the adapter offered no
   * vendor/architecture. */
  adapterLabel?: string;
  /** True when the adapter is a software rasterizer (fallback flag or a
   * SwiftShader-class string tell — see render-backend.ts): the UI's cue to
   * warn rather than let a CPU-rasterized settle pass as the GPU. */
  software: boolean;
}

/**
 * The GPU-side pass-duration instrument: one `timestamp-query` query set
 * plus its resolve/read staging pair, created only when the device exposes
 * the feature (see {@link surfaceComputeGpuGroupMs} for the currency rule
 * and the `?surfacets` pins for the override). Each instrumented compute
 * pass writes a begin/end pair into two consecutive slots;
 * {@link flushGroup} resolves the group's pairs in ONE submission after
 * the group's fence and maps the read buffer — never inside a dispatch's
 * own submission (measured-broken on Chrome/Dawn, see `submitDispatch`).
 */
export interface SurfaceComputeTimestampInstrument {
  querySet: GPUQuerySet;
  resolveBuf: GPUBuffer;
  /** MAP_READ staging the resolved pairs, one mapped range per group. */
  readBuf: GPUBuffer;
}

/** A per-ray arena's sub-range, in rays. */
interface ArenaRange {
  offset: number;
  size: number;
}

/** A buffer binding over `range` of `buffer`, whose rays are
 * `bytesPerRay` wide; no range binds the whole buffer. */
function arenaResource(
  buffer: GPUBuffer,
  bytesPerRay: number,
  range?: ArenaRange,
): GPUBufferBinding {
  return range
    ? {
        buffer,
        offset: range.offset * bytesPerRay,
        size: range.size * bytesPerRay,
      }
    : { buffer };
}

interface SampleBindGroups {
  marchBindGroup: GPUBindGroup;
  shadeBindGroup: GPUBindGroup;
  /** The frame seed's bind group: rebuilt with the shade one, since both
   * bind the lighting background texture. */
  seedBindGroup: GPUBindGroup;
}

interface FrameBindGroups extends SampleBindGroups {
  /** A joint frame's per-sample groups (index = sample); empty for one
   * sample slot, whose groups are the frame's own. */
  sampleGroups: SampleBindGroups[];
  /** A joint frame's transport group over the WHOLE arenas. */
  jointShadeBindGroup?: GPUBindGroup;
}

type FrameBufferSet = Omit<FrameBuffers, keyof FrameBindGroups>;

interface FrameBuffers extends FrameBindGroups {
  rays: number;
  /** Supersamples the per-ray arenas hold (the joint pool's; 1 = one). */
  sampleSlots: number;
  /** Rays per sample in the arenas: `rays` for one slot, else rounded up
   * to the joint stride alignment. */
  sampleStride: number;
  states: GPUBuffer;
  active: GPUBuffer;
  color: GPUBuffer;
  /** Packed RGBA8 presentation sidecar: coverage/fog/beta/signed-CoC. */
  layer: GPUBuffer;
  /** The march status side-channel: one `u32` per ACTIVE-LIST SLOT,
   * written by every march dispatch and read back once per sweep. */
  status: GPUBuffer;
  stagingStatus: GPUBuffer;
  stagingColor: GPUBuffer;
  stagingLayer: GPUBuffer;
  /** The optical transport's per-ray records (two vec4f each) — present
   * only when the session's optics gate is live; the seed zeroes them per
   * frame and the transport lane reads the status side-channel beside it,
   * never these 32 B/ray records. */
  transportState?: GPUBuffer;
  /** The transport's status side-channel: one `u32` per RAY, written at
   * every transport pass exit (SKIPPED for classic slots). */
  transportStatus?: GPUBuffer;
  stagingTransportStatus?: GPUBuffer;
  /** One reusable finite continuation batch, never a full-image stack. */
  transportWork?: GPUBuffer;
  stagingTransportRunning?: GPUBuffer;
  /** The pending chain's replay log (transportLogOn gate only): binding 19
   * is one index word per pool slot (host-written between dispatches),
   * binding 20 the log slots' two regions each (kernel-written only). */
  transportLogIndex?: GPUBuffer;
  transportLogData?: GPUBuffer;
}

/**
 * The create-time settings of a session other than the system it draws:
 * the shade probe width, the lighting and optics gates' engine choices, and
 * the diagnostics' scheduling pins. A session keeps its own copy, so
 * {@link SurfaceComputeRenderer.setSystem} plans the next system under
 * exactly the settings the live pipelines were compiled with.
 */
export interface SurfaceComputeSessionSettings {
  /** The bench's pin; undefined takes {@link surfaceComputeShadeDeWidth}. */
  shadeDeWidth: number | undefined;
  lighting: boolean;
  opticsBackend: "sphereInversion" | undefined;
  transportMaxPaths: number | undefined;
  sphereInversionTransportChunkPaths: number | undefined;
  sphereInversionExactNormal: boolean;
  transportLogOff: boolean;
}

/** The system a session draws: {@link SurfaceComputeRenderer.create}'s
 * target, per-slot colors and trap indices, and the unified materials —
 * exactly what {@link SurfaceComputeRenderer.setSystem} swaps in place. */
export interface SurfaceComputeSessionSystem {
  target: SurfaceComputeAnyTarget;
  colors: Vec3[];
  trapIndices: number[];
  materials: SurfaceMaterialSlots | null;
}

/**
 * Everything a session derives from (system, settings) before it touches
 * the device: the transport schedule's create-time decisions, the compile
 * flags, the generated WGSL of every kernel entry it compiles, the uniform
 * sizes, and the contents of the per-system storage buffers. ONE
 * derivation: {@link SurfaceComputeRenderer.create} builds the session from
 * it, and {@link surfaceComputeSessionShapeMismatch} decides from two of
 * their shapes whether a new system fits a live session's pipelines and
 * buffers — by the codegen's own output rather than by a hand-kept list of
 * gates that could drift from it.
 */
export interface SurfaceComputeSessionPlan {
  kind: SurfaceComputeAnyTarget["kind"];
  siChunkPaths: number;
  siAdaptiveSchedule: boolean;
  transportLogOn: boolean;
  targetHasBalloon: boolean;
  targetMeshIds: MeshAssetId[];
  targetHasMesh: boolean;
  /** The generated WGSL per compiled entry; the slab-free pair is null
   * wherever the session compiles none (every kind but a slab-capable
   * ifs4). */
  sources: {
    march: string;
    shade: string;
    marchNoSlab: string | null;
    shadeNoSlab: string | null;
  };
  paramsBufferSize: number;
  shadeBufferSize: number;
  mapsData: Float32Array<ArrayBuffer>;
  shadeMapsData: Float32Array<ArrayBuffer>;
  opticsMapsData: Float32Array<ArrayBuffer> | null;
  /** The distance library real light compiles behind its own passes, for a
   * thick 4D slice or a thin one, and how many searches one of its distances
   * takes. Generated on demand: most sessions never switch real light on. */
  realLightSource: (thick: boolean) => { code: string; pieces: number };
}

/** Derive a session's {@link SurfaceComputeSessionPlan} — pure, no device:
 * `limits` is the one device fact the codegen reads (the sphere-inversion
 * workgroup table's ceiling). */
export function surfaceComputeSessionPlan(
  system: SurfaceComputeSessionSystem,
  settings: SurfaceComputeSessionSettings,
  limits: Pick<GPUSupportedLimits, "maxComputeWorkgroupStorageSize">,
): SurfaceComputeSessionPlan {
  const { target, colors, trapIndices, materials } = system;
  const shadeDeWidth =
    settings.shadeDeWidth ?? surfaceComputeShadeDeWidth(target);
  const {
    lighting,
    opticsBackend,
    transportMaxPaths,
    sphereInversionTransportChunkPaths,
    sphereInversionExactNormal,
    transportLogOff,
  } = settings;
  // The sphere-inversion glass continuation: an optics session on these
  // cores IS this backend (the codegen refuses any other).
  const siChunkPaths =
    isSphereInversionTarget(target) && materials?.optics
      ? resolveSphereInversionTransportChunkPaths(
          sphereInversionTransportChunkPaths,
        )
      : 0;
  const siAdaptiveSchedule =
    siChunkPaths > 0 && sphereInversionTransportChunkPaths === undefined;
  // The pending chain's replay log: si-glass shade sessions, off by the
  // pin or the create opt (the A/B arm). The kernel's own default is on
  // for every si chunk session, so only the OFF arm passes the option.
  const transportLogOn = siChunkPaths > 0 && !transportLogOff;
  // TWO pipelines (the measured v2 split — see the module doc): the
  // march kernel is the bench's proven register-light shape with only
  // the ray derivation swapped to the app's unproject, and the shade
  // kernel runs over host-sized batches of terminal rays so no shading
  // submission is ever unbounded.
  const targetHasLensPost =
    isDescentTarget(target) && (target.de.foldFinal?.postInvM ?? null) !== null;
  // The per-map STATE-BOUND lane (surface-de-gpu.ts): an xaos descent's
  // per-component balls, live for the affine ladders the CPU's
  // `descend`/`descend4` mirror. Same routing as the core pick below —
  // fold frontiers' oracle reads no state ball, and a hybrid schedule's
  // level bounds govern instead — so kernel and maps packer agree by
  // one derivation.
  const targetStateBounds =
    (target.kind === "ifs" || target.kind === "ifs4") &&
    target.de.chaos !== undefined &&
    (target.de.schedule?.depth ?? 0) === 0 &&
    (target.kind === "ifs4" ? !deHasFolds4(target.de) : !deHasFolds(target.de));
  const targetHasBalloon =
    (target.kind === "ifs" || target.kind === "ifs4") &&
    target.balloon === true;
  const targetHasCondensation =
    (target.kind === "ifs" || target.kind === "ifs4") &&
    (target.de.condensation?.emitters.length ?? 0) > 0;
  const targetHasSchedule =
    (target.kind === "ifs" || target.kind === "ifs4") &&
    (target.de.schedule?.depth ?? 0) > 0 &&
    (target.de.schedule?.maps.length ?? 0) > 0;
  const targetHasChaos =
    (target.kind === "ifs" || target.kind === "ifs4") &&
    (target.de.chaos?.activeStateCount ?? 0) > 0;
  // An ifs4 target compiles a SECOND, slab-free kernel pair beside the
  // full one: the shipped slider position is sliceHalfW 0, where the
  // slab pair's ext registers are pure occupancy tax. Both pairs share
  // the explicit bind group layouts below, so bind groups stay
  // variant-agnostic and runFrame's pick is a pipeline handle. A tiled
  // 4D system takes a slab wherever the CPU entries answer one: a
  // segment-exact fold set through the finite wall split (the exact
  // ext-transport kernel), a nonlinear fold set (spherefold/mandelbox,
  // recursive or in the final lens) through the split-plus-cover
  // composition — the finite kernel generated with `slabCover: true`
  // beside its baked walls — and the lattice arm keeps the single
  // slab-free pair (the packer's own throws refuse any sliceHalfW
  // nothing can answer). An untiled nonlinear system takes the full
  // pair generated with `slabCover` (the bounded midpoint cover IS its
  // slab answer), and its slab-free twin is the shipped h=0 kernel.
  const targetTiling = target.tiling ?? null;
  const canSlab =
    target.kind !== "ifs4" ||
    (slabSupported4(target.de) &&
      (targetTiling === null || !isResolvedLatticeTiling(targetTiling)));
  const slabCover = target.kind === "ifs4" && canSlab && !slabExact4(target.de);
  const wantNoSlab = target.kind === "ifs4" && canSlab;
  const targetMeshIds = surfaceComputeTargetMeshIds(target);
  const targetHasMesh = targetMeshIds.length > 0;
  const baseParamsBufferSize = isFourDTarget(target)
    ? targetHasSchedule
      ? targetHasCondensation
        ? targetHasBalloon
          ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES
            : SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES
        : targetHasBalloon
          ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES
            : SURFACE_GPU_PARAMS4_SCHEDULE_BYTES
      : targetHasCondensation
        ? targetHasBalloon
          ? SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES
            : SURFACE_GPU_PARAMS4_CONDENSATION_BYTES
        : target.kind === "ifs4" && target.balloon === true
          ? SURFACE_GPU_PARAMS4_BALLOON_BYTES
          : target.kind === "escape4" && target.shapeTrap !== undefined
            ? // The trap block at the frozen 624, past the
              // unconditionally declared plane region — the 3D trap
              // sizing one dimension up.
              SURFACE_GPU_PARAMS4_TRAP_BYTES
            : target.groundPlane === true
              ? SURFACE_GPU_PARAMS4_PLANE_BYTES
              : target.kind === "sphereInversion4"
                ? // The sphere-inversion header sits inside the lens4
                  // block's region, padded to it (576).
                  SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES
                : target.kind === "escape4"
                  ? // The escape4 variant block is the lens4
                    // block's own region, so its size is the lens size.
                    SURFACE_GPU_PARAMS4_ESCAPE_BYTES
                  : target.kind === "menger4"
                    ? // The menger4 variant block is that same
                      // region (the construction word + the twist's
                      // SO(4) rows), so its size is the lens size.
                      SURFACE_GPU_PARAMS4_ESCAPE_BYTES
                    : target.kind === "sphairahedron4"
                      ? // The sphaira4 variant block is that same
                        // region (the counts word, the rest pad), so
                        // its size is the lens size — the sphereInv4
                        // shape one core over.
                        SURFACE_GPU_PARAMS4_SPHAIRA_BYTES
                      : target.de.foldFinal !== null || targetHasChaos
                        ? // A fold FINAL grows the params with
                          // the lens block past the 4D tail; a chaos
                          // session shares that base because its masks
                          // append after the unconditionally declared
                          // lens4 region (chaos bytes added below).
                          SURFACE_GPU_PARAMS4_LENS_BYTES
                        : SURFACE_GPU_PARAMS4_BYTES
    : targetHasSchedule
      ? targetHasCondensation
        ? targetHasBalloon
          ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES
            : SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES
        : targetHasBalloon
          ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES
            : SURFACE_GPU_PARAMS_SCHEDULE_BYTES
      : targetHasCondensation
        ? targetHasBalloon
          ? SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES
          : target.groundPlane === true
            ? SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES
            : SURFACE_GPU_PARAMS_CONDENSATION_BYTES
        : target.kind === "ifs" && target.balloon === true
          ? // The balloon kernel's params struct appends the balloon
            // block at the frozen offset 288 (272 before the lens-fold
            // quartet took that slot).
            SURFACE_GPU_PARAMS_BALLOON_BYTES
          : isForwardTarget(target) && target.shapeTrap !== undefined
            ? // A trap kernel's struct appends the trap block past the
              // (unconditionally declared) plane region — one size
              // whether or not the session has a floor.
              SURFACE_GPU_PARAMS_TRAP_BYTES
            : target.groundPlane === true
              ? // The plane kernel's struct appends the
                // plane block at the same frozen offset (the two are
                // mutually exclusive by the codegen throw).
                SURFACE_GPU_PARAMS_PLANE_BYTES
              : SURFACE_GPU_PARAMS_BYTES;
  const paramsBufferSize =
    baseParamsBufferSize +
    (targetHasChaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
    (target.tiling ? SURFACE_GPU_TILING_BYTES : 0) +
    (targetHasLensPost
      ? isFourDTarget(target)
        ? SURFACE_GPU_LENS4_POST_BYTES
        : SURFACE_GPU_LENS_POST_BYTES
      : 0);
  // A patterned session's shade struct declares the calibration quartet
  // at 224 (SURFACE_GPU_SHADE_PATTERN_BYTES); the march struct still
  // ends at 224, and one buffer serves both pipelines of the pair — a
  // struct never reads past its own size, so binding the larger buffer
  // to the march pipeline is valid.
  //
  // An OPTICS session's per-frame pack carries the transport member
  // the same way: at 224 when optics is alone (240 — the size the
  // pattern quartet would take), after the quartet at 240 when both
  // gates are live (SURFACE_GPU_SHADE_OPTICS_BYTES). Allocate the
  // optics top either way — the renderer-envelope leg caught the
  // missing growth as a failed queue.writeBuffer that left the
  // uniform un-staged, silently invalidating EVERY dispatch that
  // binds it (all rays stay ACTIVE, the budget exhausts them, the
  // frame renders its seed backdrop).
  // The pentagrid floor's tail: a floor session's shade struct declares
  // the gated floor tail AFTER every other conditional member, so the
  // shade buffer allocates it past the lighting/optics top either way —
  // the optics top's own measured failure (the missing growth left the
  // uniform un-staged) is the reason the term is here.
  const shadeBufferSize =
    (lighting
      ? SURFACE_GPU_SHADE_LIGHTING_BYTES
      : materials?.optics
        ? SURFACE_GPU_SHADE_OPTICS_BYTES
        : materials?.pattern
          ? SURFACE_GPU_SHADE_PATTERN_BYTES
          : SURFACE_GPU_SHADE_BYTES) +
    (target.groundPlane === true ? SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES : 0);
  // Re-wrapped copies: the kernel packers' bare Float32Array types
  // (ArrayBufferLike-backed) don't satisfy writeBuffer's non-shared
  // buffer requirement — the bench's own idiom. The BULB kernel never
  // DECLARES the maps binding, but the explicit bind group layouts
  // below keep entry 1 (a layout may carry entries a shader ignores),
  // so that target binds one zero stride there rather than forking
  // every layout/bind-group path. The ESCAPE kernel DOES read it (one
  // GpuMap per chain link, the document's transform list being the
  // formula sequence). A 4D target packs the GpuMap4 layout (144-byte
  // stride: eight vec4s for the fold lanes, nine with the authored fold
  // radii; its own field contract).
  const mapsData = isSphereInversionTarget(target)
    ? // The sphere-inversion table wire re-types binding 1 as
      // array<vec4f> — the same buffer and layout entry every kind binds.
      new Float32Array(sphereInversionGpuTablesFor(target.de).data)
    : target.kind === "escape"
      ? new Float32Array(packEscapeGpuMaps(target.de))
      : target.kind === "escape4"
        ? // The same chain one dimension up, in the GpuMap4
          // layout — named BEFORE isForwardTarget, which no longer
          // implies "bindingless".
          new Float32Array(packEscape4GpuMaps(target.de))
        : isSphairahedronTarget(target)
          ? // The sphaira cores re-type binding 1 as the face/term/piece
            // table wire (the sphereInversion convention).
            new Float32Array(packSphairaGpuTables(target.de))
          : isMengerTarget(target)
            ? // The menger cores never declare the maps binding —
              // zero stride, the bulb/sphereInversion convention.
              new Float32Array(SURFACE_GPU_MAP_VEC4 * 4)
            : isForwardTarget(target)
              ? new Float32Array(SURFACE_GPU_MAP_VEC4 * 4)
              : target.kind === "ifs4"
                ? new Float32Array(
                    packSurfaceGpuMaps4(target.de, {
                      stateBounds: targetStateBounds,
                    }),
                  )
                : new Float32Array(
                    packSurfaceGpuMaps(target.de, {
                      stateBounds: targetStateBounds,
                    }),
                  );
  // The shadeMaps stride contract: the packer's `materials` argument is
  // present exactly when the kernel was generated with finish OR pattern
  // true (the two gates just above), so an optics-only wire must NOT reach
  // it — its slots would mint stride-3 bytes for a stride-1 kernel. The
  // optical model rides its OWN frozen buffer below.
  const shadeMaterialSlots =
    materials && (materials.finish || materials.pattern)
      ? materials.slots
      : undefined;
  const shadeMapsData = new Float32Array(
    packSurfaceGpuShadeMaps(colors, trapIndices, shadeMaterialSlots),
  );
  // The optical transport's lane buffer: the frozen opticsMaps layout,
  // adopted now that the kernel declares binding 13. Created only under
  // the wire's optics gate — a classic session allocates nothing and
  // binds nothing at 13/14/15 (the invariant "packer presence == codegen
  // gates", the shadeMaps gate's own rule one buffer over).
  // The sphere-inversion glass sessions append the joint pool's
  // per-sample jitter tail (finite-transport-work.ts), zero until a joint
  // frame writes it; the lanes above it keep their frozen offsets.
  const opticsLanes = materials?.optics
    ? packSurfaceGpuOpticsMaps(materials.slots)
    : null;
  const opticsMapsData = opticsLanes
    ? siChunkPaths > 0
      ? (() => {
          const out = new Float32Array(
            opticsLanes.length + SPHERE_INVERSION_JOINT_SAMPLES_MAX * 4,
          );
          out.set(opticsLanes);
          return out;
        })()
      : new Float32Array(opticsLanes)
    : null;
  const kernelOptions = (
    mode: "march" | "shade",
    slabExt: boolean,
    /** The nonlinear slab cover (surface-de-gpu.ts, THE SLAB COVER):
     * meaningful only under a 4D descent pair with `slabExt` on — the
     * pair for a system `slabExact4` refuses. The slab-free twin is
     * generated with it off (the h=0 point kernel is the same body). */
    slabCover: boolean,
  ): SurfaceGpuKernelOptions => ({
    mode,
    rays: mode === "march" ? "unproject" : undefined,
    // The march writes each dispatched ray's post-pass status to
    // its own ACTIVE-LIST SLOT, which is the only field the sweep's
    // rebuild reads — 4 B per active ray in place of the whole 16
    // B/ray states buffer.
    statusOut: mode === "march",
    // The DE picks the descent core exactly as the CPU estimators
    // route — fold base maps march the wide frontier, fold-free
    // ones the width-4 refined ladder (width/shadeDeWidth are inert
    // there) — and a fold FINAL lens wraps either core in
    // descendLens's branch sweep. An escape target takes the
    // forward-orbit core instead (no lens — the escape gate refuses
    // final transforms). A 4D target routes the SAME way one
    // dimension up — fold base maps the fold4 frontier, fold-free
    // ones the affine4 ladder, and a 4D fold FINAL wraps either in
    // descendLens4's sweep.
    core:
      target.kind === "sphereInversion"
        ? "sphereInv"
        : target.kind === "sphereInversion4"
          ? "sphereInv4"
          : target.kind === "menger"
            ? // The twisted mod-Menger carve — bindingless, the whole
              // construction on the params variant block.
              "menger"
            : target.kind === "menger4"
              ? // The carve one dimension up, behind the 4D cores'
                // view lift — no fragment mirror exists (the escape4
                // verdict), so this kind is compute-only.
                "menger4"
              : target.kind === "sphairahedron"
                ? // The sphairahedron fold — the face/term/piece
                  // tables ride binding 1, the counts the params
                  // variant block.
                  "sphaira"
                : target.kind === "sphairahedron4"
                  ? // The fold one dimension up, behind the 4D cores'
                    // view lift — no fragment mirror exists (the
                    // escape4 verdict, three families running), so
                    // this kind is compute-only.
                    "sphaira4"
                  : target.kind === "escape"
                    ? "escape"
                    : target.kind === "escape4"
                      ? // The escape orbit one dimension up — 4D tail
                        // and GpuMap4 maps, forward orbit and no frontier.
                        "escape4"
                      : target.kind === "bulb"
                        ? // The Mandelbulb's forward triplex-power orbit
                          // — the escape core's sibling, and a CORE of its own
                          // rather than a fourth foldKind (surface-de-gpu.ts's
                          // own reasoning: the escape bodies dispatch on
                          // `kind != 2`/`kind != 1`, so an unrecognized kind
                          // would silently run both folds).
                          "bulb"
                        : target.kind === "ifs4"
                          ? deHasFolds4(target.de)
                            ? "fold4"
                            : "affine4"
                          : deHasFolds(target.de)
                            ? "fold"
                            : "affine",
    lens: isDescentTarget(target) && target.de.foldFinal !== null,
    lensPost: targetHasLensPost,
    // A balloon ifs/ifs4 target compiles the inverted-union wrapper
    // over whichever core+lens the DE picked; the FORWARD kinds
    // never set the flag (their codegen throws are the backstop).
    balloon:
      (target.kind === "ifs" || target.kind === "ifs4") &&
      target.balloon === true,
    // The ground plane compiles into every kind — the classic
    // Mandelbox/Mandelbulb floor, and the floor under a w-slice —
    // and a balloon+plane target is a caller bug the codegen
    // rejects loudly.
    groundPlane: target.groundPlane === true,
    // The floor pattern's look field rides the plane arm's gate —
    // the kernel compiles the 32-float tail + the WGSL body exactly
    // when the plane arm is on, so a LIVE pattern edit (a look
    // change, shading only) never regenerates kernels. The codegen
    // scopes the flag to shade mode itself; the march stays
    // byte-identical.
    floorPattern: target.groundPlane === true,
    // Tiling KIND and CLIP are frozen with the session like the
    // estimator core. A lattice scale may change live afterward: it
    // alters only h in the params tail, while this generated source
    // depends on the lattice discriminator and baked clip alone.
    tiling: target.tiling ?? null,
    // The shape-trap channel — FORWARD kinds only (the target union
    // carries the field nowhere else). Baked geometry: the create-time
    // decision, so a shape edit re-enters the session with fresh
    // kernels while pose/mode edits ride the live params block.
    shapeTrap: isForwardTarget(target) ? (target.shapeTrap ?? null) : null,
    shapeTrapGeometry: isForwardTarget(target)
      ? (target.shapeTrapGeometry ?? null)
      : null,
    // Condensation geometry belongs to the inverse-descent family.
    // Pass the analyzer's already-expanded emitter records straight
    // through so codegen, params packing, and map packing validate one
    // wire contract and bake one SDF per unique shade suffix.
    condensation: isDescentTarget(target)
      ? target.de.condensation
        ? {
            mapCount: target.de.maps.length,
            emitters: target.de.condensation.emitters,
          }
        : null
      : null,
    // A hybrid surface packs the scheduled affine B suffix directly
    // after the recursive A maps. The live depth and per-level bounds
    // stay in params, while these creation-time counts select the
    // scheduled descent source and its physical map ranges.
    schedule: isDescentTarget(target)
      ? target.de.schedule &&
        target.de.schedule.depth > 0 &&
        target.de.schedule.maps.length > 0
        ? {
            mapCount: target.de.maps.length,
            scheduleMapCount: target.de.schedule.maps.length,
          }
        : null
      : null,
    chaos: isDescentTarget(target)
      ? target.de.chaos
        ? {
            activeStateCount: target.de.chaos.activeStateCount,
            predecessorMasks: target.de.chaos.predecessorMasks,
          }
        : null
      : null,
    stateBounds: targetStateBounds,
    // A map at opacity 0: the flag itself rides the map records, so this
    // gate only picks the source that reads it.
    rootHidden: isDescentTarget(target) && surfaceHasRootOpacity(target.de),
    width: SURFACE_FOLD_BEAM_WIDTH,
    shadeDeWidth: mode === "shade" ? shadeDeWidth : undefined,
    workgroupSize: SURFACE_COMPUTE_WORKGROUP_SIZE,
    sharedFrontier: false,
    bnbStage2: false,
    // The slab half-extent registers cost the affine4 kernel a
    // measured 2.2-2.4x at EVERY kaleidoscope order on Iris
    // (occupancy — they are live whether or not the slab is on), so
    // an ifs4 session compiles BOTH variants and runFrame picks per
    // frame by the live sliceHalfW. Inert for every other core. A
    // system `slabExact4` refuses takes the cover in the slab
    // variant instead of the exact ext transport; its slab-free
    // twin stays the shipped point kernel.
    slabExt,
    slabCover,
    // Independent per-slot material gates made real on this engine
    // (create()'s opts doc). Structurally inert in march mode
    // — the march never reads shadeMaps — so one flag serves both
    // kernels of the pair.
    finish: materials?.finish ?? false,
    lighting,
    pattern: materials?.pattern ?? false,
    // The optical transport gate (create()'s opts doc): the wire's
    // own `optics` flag, frozen with the materials it derives from.
    // Structurally inert in march mode — one flag serves both
    // kernels of the pair. The backend rides the same way; the
    // codegen refuses compositions the signed field cannot follow.
    optics: materials?.optics ?? false,
    opticsBackend,
    ...(transportMaxPaths !== undefined ? { transportMaxPaths } : {}),
    ...(mode === "shade" && siChunkPaths > 0
      ? { sphereInversionTransportChunkPaths: siChunkPaths }
      : {}),
    ...(mode === "shade" && siChunkPaths > 0 && !transportLogOn
      ? { transportLog: false }
      : {}),
    // THE SESSION-SHAPED ESTIMATOR: the sphere-inversion cores size
    // their per-evaluation private arrays to this session's frozen
    // construction, and read a small table from workgroup memory
    // (the two kernel options' docs). `?surfacesishape=0` keeps the
    // registry maxima and the storage binding.
    ...(isSphereInversionTarget(target) && !surfaceComputeSiShapeOffPin
      ? {
          sphereInversionShape: {
            generators: sphereInversionGpuTablesFor(target.de).generatorCount,
            depth: sphereInversionGpuTablesFor(target.de).depth,
          },
          ...(sphereInversionGpuTablesFor(target.de).data.length / 4 <=
          Math.min(
            SURFACE_COMPUTE_SI_WORKGROUP_TABLE_MAX_VEC4,
            Math.floor(limits.maxComputeWorkgroupStorageSize / 16),
          )
            ? {
                sphereInversionWorkgroupTable:
                  sphereInversionGpuTablesFor(target.de).data.length / 4,
              }
            : {}),
        }
      : {}),
    ...(mode === "shade" &&
    sphereInversionExactNormal &&
    isSphereInversionTarget(target) &&
    materials?.optics &&
    opticsBackend === "sphereInversion"
      ? { sphereInversionExactNormal: true }
      : {}),
  });
  return {
    kind: target.kind,
    siChunkPaths,
    siAdaptiveSchedule,
    transportLogOn,
    targetHasBalloon,
    targetMeshIds,
    targetHasMesh,
    sources: {
      march: surfaceDeKernelWgsl(kernelOptions("march", canSlab, slabCover)),
      shade: surfaceDeKernelWgsl(kernelOptions("shade", canSlab, slabCover)),
      marchNoSlab: wantNoSlab
        ? surfaceDeKernelWgsl(kernelOptions("march", false, false))
        : null,
      shadeNoSlab: wantNoSlab
        ? surfaceDeKernelWgsl(kernelOptions("shade", false, false))
        : null,
    },
    paramsBufferSize,
    shadeBufferSize,
    mapsData,
    shadeMapsData,
    opticsMapsData,
    realLightSource: (thick) => {
      const slab = wantNoSlab ? thick : canSlab;
      const cover = slab && slabCover;
      return {
        code: surfaceDeKernelWgsl({
          ...kernelOptions("shade", slab, cover),
          lighting: false,
          realLight: true,
        }),
        pieces: thick && cover ? SLAB_COVER_PIECES : 1,
      };
    },
  };
}

/**
 * What a live session is FROZEN to: the part of its
 * {@link SurfaceComputeSessionPlan} that pipelines, bind group layouts and
 * buffer allocations were built from. Two systems run on the same session
 * when {@link surfaceComputeSessionShapeMismatch} finds no difference. The
 * per-map storage sizes (maps, shadeMaps, opticsMaps) are recorded but free
 * to change: {@link SurfaceComputeRenderer.setSystem} reallocates those
 * buffers at the new system's sizes and rebuilds the bind groups over them.
 */
export interface SurfaceComputeSessionShape {
  kind: SurfaceComputeAnyTarget["kind"];
  sources: SurfaceComputeSessionPlan["sources"];
  paramsBufferSize: number;
  shadeBufferSize: number;
  mapsBytes: number;
  shadeMapsBytes: number;
  /** Null when the session allocates no opticsMaps lane buffer. */
  opticsMapsBytes: number | null;
  meshIds: readonly MeshAssetId[];
}

export function surfaceComputeSessionShape(
  plan: SurfaceComputeSessionPlan,
): SurfaceComputeSessionShape {
  return {
    kind: plan.kind,
    sources: plan.sources,
    paramsBufferSize: plan.paramsBufferSize,
    shadeBufferSize: plan.shadeBufferSize,
    mapsBytes: plan.mapsData.byteLength,
    shadeMapsBytes: plan.shadeMapsData.byteLength,
    opticsMapsBytes: plan.opticsMapsData?.byteLength ?? null,
    meshIds: plan.targetMeshIds,
  };
}

/** Why `next` cannot run on a session frozen to `live`, or null when it
 * can: the same route kind, kernel text, uniform sizes, opticsMaps lane
 * (present or not) and mesh atlas. The per-map storage buffers may differ
 * in size, a map-count change: `setSystem` reallocates them. The reason
 * names the first difference found, for a caller's disclosure; it is not a
 * ranking of how far apart the two are. */
export function surfaceComputeSessionShapeMismatch(
  live: SurfaceComputeSessionShape,
  next: SurfaceComputeSessionShape,
): string | null {
  if (live.kind !== next.kind) {
    return `the route kind changes (${live.kind} to ${next.kind})`;
  }
  const entries = ["march", "shade", "marchNoSlab", "shadeNoSlab"] as const;
  for (const entry of entries) {
    if (live.sources[entry] !== next.sources[entry]) {
      return `the ${entry} kernel's source changes`;
    }
  }
  const sizes = [
    ["params uniform", live.paramsBufferSize, next.paramsBufferSize],
    ["shade uniform", live.shadeBufferSize, next.shadeBufferSize],
  ] as const;
  for (const [name, a, b] of sizes) {
    if (a !== b) {
      return `the ${name} changes size (${String(a)} to ${String(b)} bytes)`;
    }
  }
  if ((live.opticsMapsBytes === null) !== (next.opticsMapsBytes === null)) {
    return live.opticsMapsBytes === null
      ? "the system needs an opticsMaps lane the session has none of"
      : "the system drops the session's opticsMaps lane";
  }
  if (
    live.meshIds.length !== next.meshIds.length ||
    live.meshIds.some((id, i) => id !== next.meshIds[i])
  ) {
    return "the mesh atlas changes";
  }
  return null;
}

/** The route kinds {@link SurfaceComputeRenderer.setSystem} retargets in
 * place: the document's own transform system, drawn by a descent (ifs,
 * ifs4) or by a forward orbit (escape, escape4, bulb), and the Menger carve
 * (menger, menger4), whose construction is all per-frame params. These are
 * the kinds the swap is pinned for — its buffers and params equal a fresh
 * create's. The other subject kinds (sphere inversion,
 * sphairahedron) refuse: their sessions also carry construction-shaped state outside the
 * plan (the glass continuation's schedule and speculative pool, the
 * cell decomposition's chunk backend), and widening this set owes the same
 * pin for each. */
const SURFACE_COMPUTE_SWAP_KINDS: ReadonlySet<SurfaceComputeAnyTarget["kind"]> =
  new Set(["ifs", "ifs4", "escape", "escape4", "bulb", "menger", "menger4"]);

/** Camera positions of a finished picture in real light: the scene's own
 * samples. A lens takes more, and at least as many as a clip has, or single
 * ones would show. */
function realLightStillViews(samples: number, lens: boolean): number {
  const views = Math.max(1, Math.floor(samples));
  return lens
    ? Math.max(REAL_LIGHT_CLIP_VIEWS, views * REAL_LIGHT_LENS_VIEWS)
    : views;
}

/** The lens that real light looks through, or null for none. */
function realLightLensOf(spec: SurfaceComputeFrameSpec): RealLightLens | null {
  const { camForward: ahead, focusDepth: focus, lensBlur: blur = 0 } = spec;
  return blur > 0 ? { ahead, focus, blur } : null;
}

/** Rows that a band of a saved picture may be traced with on either side of its
 * own, for the blur of what is in them ({@link rowsForBlur}). The fewest camera
 * positions reach farthest. */
export function surfaceComputeLensRows(spec: SurfaceComputeFrameSpec): number {
  const lens = realLightLensOf(spec);
  const picture = {
    height: spec.bgExtent?.[1] ?? spec.height,
    pixelAngle: spec.tracePixelEps,
  };
  const blur = lens && realLightBlur(lens, picture, REAL_LIGHT_CLIP_VIEWS);
  return blur ? reachOfBlur(blur) : 0;
}

/** How the light paths of a finished picture in real light are shared out over
 * its camera positions, of which it needs so many or as many passes. A lens
 * takes more positions, but no more paths. */
export function realLightPasses(
  views: number,
  least: number,
  lens: boolean,
): { passesPerView: number; paths: number } {
  const passesPerView = Math.ceil(least / views);
  const paths = REAL_LIGHT_PATHS / REAL_LIGHT_PASSES;
  if (!lens) return { passesPerView, paths };
  const without = views / REAL_LIGHT_LENS_VIEWS;
  const usual = without * Math.ceil(least / without);
  return {
    passesPerView,
    paths: Math.ceil((paths * usual) / (views * passesPerView)),
  };
}

/** How many pixels of a picture in real light are covered. */
function coveredCounts(layers: Uint8Array): SurfaceComputeFrame["counts"] {
  let hit = 0;
  for (let p = 0; p < layers.length; p += 4) if (layers[p] > 0) hit++;
  const miss = layers.length / 4 - hit;
  return { hit, miss, exhausted: 0, active: 0, plane: 0 };
}

/** `?reallightreference[=paths]`: a diagnostic that sends real light through
 * the exact shape, one path a pass so no job runs long. How many paths a
 * pixel gets, or 0 for the usual light. */
const realLightReference = (): number => {
  if (typeof location === "undefined") return 0;
  const asked = new URLSearchParams(location.search).get("reallightreference");
  return asked === null ? 0 : Math.max(0, Number(asked)) || REAL_LIGHT_PATHS;
};

/**
 * How deep real light's copy descends for cells of this side: to pieces half
 * a cell wide, which is as fine as such cells can show. The full depth is for
 * the picture; on a Mandelbox KIFS it costs a copy 400 times as much and
 * changes no cell. A shape with emitters or a schedule keeps its full depth,
 * because its levels are not all alike.
 */
export function realLightCopyDepth(
  target: SurfaceComputeAnyTarget,
  maxDepth: number,
  cell: number,
): number {
  if (!isDescentTarget(target)) return maxDepth;
  const { de } = target;
  if (de.schedule || de.condensation || de.maps.length === 0) return maxDepth;
  const levels = Math.ceil(
    Math.log(cell / (4 * de.boundingRadius)) / Math.log(de.slowestSigma),
  );
  return Math.min(maxDepth, Math.max(FOOTPRINT_DEPTH_FLOOR, levels));
}

/** The opacity states a session at `target` draws by flipping flags in
 * `mapsData`. Only a descent reads a map's opacity. */
function opacityStatesFor(
  target: SurfaceComputeAnyTarget,
  mapsData: Float32Array | null,
): {
  full: readonly SurfaceOpacityState[];
  preview: readonly SurfaceOpacityState[];
} {
  if (!isDescentTarget(target) || mapsData === null) {
    const solid = [{ weight: 1, hidden: [], leads: true }];
    return { full: solid, preview: solid };
  }
  return {
    full: surfaceOpacityStates(target.de),
    preview: surfaceOpacityStates(target.de, SURFACE_OPACITY_PREVIEW_STATES),
  };
}

/** Names a system's maps with their colors. */
function surfaceComputeMapsKey(
  plan: Pick<SurfaceComputeSessionPlan, "mapsData" | "shadeMapsData">,
): string {
  return [plan.mapsData, plan.shadeMapsData]
    .map((data) =>
      new Uint32Array(data.buffer, data.byteOffset, data.length).join(),
    )
    .join("|");
}

/** The last {@link SurfaceComputeRenderer.targetRevision} handed out. One
 * counter for the whole page, so no session ever repeats a revision an
 * earlier session used. */
let lastSurfaceComputeTargetRevision = 0;

export class SurfaceComputeRenderer {
  /** Cheap sync routing predicate — a context without `navigator.gpu`
   * never even attempts {@link create}. */
  static supported(): boolean {
    return typeof navigator !== "undefined" && !!navigator.gpu;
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
  } /**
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
    if (!SurfaceComputeRenderer.supported()) {
      throw new SurfaceComputeUnavailableError(
        "Surface compute: WebGPU is not available (navigator.gpu is undefined)",
      );
    }
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) {
      throw new SurfaceComputeUnavailableError(
        "Surface compute: requestAdapter() returned null — no compatible GPU adapter",
      );
    }
    // Without requiredLimits the device silently defaults to WebGPU's
    // conservative spec minimums — the flame accumulation spike's lesson.
    // A full-resolution settle's state buffer (16 bytes/ray) fits the
    // 128MiB default comfortably, but pass the adapter's real ceiling
    // anyway so a hi-res export never trips a limit the hardware doesn't
    // have. The pass-duration instrument rides along when the adapter
    // exposes it ({@link SurfaceComputeTimestampInstrument}): its GPU-side
    // currency is the one the driver's deadline is denominated in, and it
    // is opt-in per browser flag (Chrome gates the feature behind
    // `--enable-dawn-features=allow_unsafe_apis`), so absence is the
    // normal path and the wall currency stays exactly as shipped.
    //
    // The OPTICS sessions need one more ceiling: the transport lane's
    // three buffers (13/14/15) take the shade stage's storage-buffer count
    // to 9, past the spec-default per-stage limit of 8 — a default device
    // fails the shade bind group layout's validation and poisons every
    // layout and pipeline derived from it ("[Invalid PipelineLayout] is
    // invalid due to a previous error"; the renderer-envelope leg's
    // finding, which is what made the merged transport reachable). The
    // adapter's real ceiling rides the same way the buffer-size ceilings
    // do; an adapter that cannot grant it fails create into the classic
    // fallback, disclosed.
    const device = await adapter.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxBufferSize: adapter.limits.maxBufferSize,
        ...(opts.materials?.optics
          ? {
              maxStorageBuffersPerShaderStage:
                adapter.limits.maxStorageBuffersPerShaderStage,
            }
          : {}),
      },
      ...(adapter.features.has("timestamp-query")
        ? { requiredFeatures: ["timestamp-query"] as GPUFeatureName[] }
        : {}),
    });
    // Capture the adapter's identity before the reference is dropped —
    // the renderer discloses label + software verdict to the UI (the
    // shared render-backend derivation, same as the flame worker's; the
    // older spec kept `isFallbackAdapter` on the adapter itself).
    const adapterStatus = webgpuAdapterStatus(
      adapter.info,
      (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
    );
    try {
      const renderer = await SurfaceComputeRenderer.buildOnDevice(
        device,
        target,
        colors,
        trapIndices,
        opts.shadeDeWidth,
        adapterStatus,
        opts.materials ?? null,
        opts.lighting ?? false,
        opts.opticsBackend,
        opts.transportMaxPaths,
        opts.sphereInversionTransportChunkPaths ??
          surfaceComputeSiTransportChunkPin ??
          undefined,
        surfaceComputeSiExactNormalPin,
        opts.transportLogOff === true || surfaceComputeSiTransportLogOffPin,
      );
      return renderer;
    } catch (e) {
      // Partial resources die with the device — never leak a live
      // GPUDevice from a failed create (flame-gpu-backend's discipline).
      device.destroy();
      throw e;
    }
  }

  private static async buildOnDevice(
    device: GPUDevice,
    target: SurfaceComputeAnyTarget,
    colors: Vec3[],
    trapIndices: number[],
    shadeDeWidth: number | undefined,
    adapterStatus: { label: string | undefined; software: boolean },
    materials: SurfaceMaterialSlots | null,
    lighting = false,
    opticsBackend?: "sphereInversion",
    transportMaxPaths?: number,
    sphereInversionTransportChunkPaths?: number,
    sphereInversionExactNormal = false,
    transportLogOff = false,
  ): Promise<SurfaceComputeRenderer> {
    // The error-scope pair (out-of-memory outside, validation inside):
    // WebGPU's createBuffer never throws on allocation failure — it
    // returns an invalid buffer whose failure would otherwise surface
    // mid-render with a message naming the wrong thing.
    device.pushErrorScope("out-of-memory");
    device.pushErrorScope("validation");
    const settings: SurfaceComputeSessionSettings = {
      shadeDeWidth,
      lighting,
      opticsBackend,
      transportMaxPaths,
      sphereInversionTransportChunkPaths,
      sphereInversionExactNormal,
      transportLogOff,
    };
    const plan = surfaceComputeSessionPlan(
      { target, colors, trapIndices, materials },
      settings,
      device.limits,
    );
    const {
      siChunkPaths,
      siAdaptiveSchedule,
      transportLogOn,
      targetHasBalloon,
      targetMeshIds,
      targetHasMesh,
      paramsBufferSize,
      shadeBufferSize,
      mapsData,
      shadeMapsData,
      opticsMapsData,
    } = plan;
    const compileEntry = async (
      mode: "march" | "shade",
      code: string,
    ): Promise<GPUShaderModule> => {
      const module = device.createShaderModule({ code });
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === "error");
      if (errors.length > 0) {
        throw new Error(
          `Surface compute: ${mode} WGSL compile failed:\n${errors
            .map(
              (m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`,
            )
            .join("\n")}`,
        );
      }
      return module;
    };

    const bufferEntry = (
      binding: number,
      type: GPUBufferBindingType,
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type },
    });
    const meshTextureLayoutEntry: GPUBindGroupLayoutEntry = {
      binding: 11,
      visibility: GPUShaderStage.COMPUTE,
      texture: { sampleType: "unfilterable-float", viewDimension: "3d" },
    };
    // March (rays:"unproject") binds params/maps/active/states + the
    // shade uniform (invProjView + dither knobs only) + the status
    // side-channel at 5.
    const marchLayout = device.createBindGroupLayout({
      entries: [
        bufferEntry(0, "uniform"),
        bufferEntry(1, "read-only-storage"),
        bufferEntry(2, "read-only-storage"),
        bufferEntry(3, "storage"),
        bufferEntry(4, "uniform"),
        bufferEntry(5, "storage"),
        ...(targetHasMesh ? [meshTextureLayoutEntry] : []),
      ],
    });
    const shadeLayout = device.createBindGroupLayout({
      entries: [
        bufferEntry(0, "uniform"),
        bufferEntry(1, "read-only-storage"),
        bufferEntry(2, "read-only-storage"),
        bufferEntry(3, "storage"),
        bufferEntry(4, "uniform"),
        bufferEntry(5, "read-only-storage"),
        bufferEntry(6, "storage"),
        {
          binding: 7,
          visibility: GPUShaderStage.COMPUTE,
          texture: { sampleType: "float" },
        },
        {
          binding: 8,
          visibility: GPUShaderStage.COMPUTE,
          sampler: { type: "filtering" },
        },
        bufferEntry(9, "storage"),
        ...(lighting
          ? [
              {
                binding: 12,
                visibility: GPUShaderStage.COMPUTE,
                texture: { sampleType: "float" as const },
              },
            ]
          : []),
        ...(targetHasBalloon
          ? [
              {
                binding: 10,
                visibility: GPUShaderStage.COMPUTE,
                texture: { sampleType: "float" as const },
              },
            ]
          : []),
        ...(materials?.optics
          ? [
              bufferEntry(13, "read-only-storage"),
              bufferEntry(14, "storage"),
              bufferEntry(15, "storage"),
              // The sphere-inversion continuation's own slot: binding 1 is
              // its table. The tenth storage buffer, within the adapter
              // ceiling requested for optics sessions.
              ...(siChunkPaths > 0 ? [bufferEntry(16, "storage")] : []),
              // The pending chain's replay log: index words + the log
              // slots' regions, si-glass shade sessions with the log on.
              ...(siChunkPaths > 0 && transportLogOn
                ? [bufferEntry(19, "storage"), bufferEntry(20, "storage")]
                : []),
            ]
          : []),
        ...(targetHasMesh ? [meshTextureLayoutEntry] : []),
      ],
    });
    const [marchModule, shadeModule, marchModuleNoSlab, shadeModuleNoSlab] =
      await Promise.all([
        compileEntry("march", plan.sources.march),
        compileEntry("shade", plan.sources.shade),
        plan.sources.marchNoSlab === null
          ? null
          : compileEntry("march", plan.sources.marchNoSlab),
        plan.sources.shadeNoSlab === null
          ? null
          : compileEntry("shade", plan.sources.shadeNoSlab),
      ]);
    const marchPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [marchLayout],
    });
    const shadePipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [shadeLayout],
    });
    const [
      marchPipeline,
      shadePipeline,
      marchPipelineNoSlab,
      shadePipelineNoSlab,
      transportPipeline,
      transportPipelineNoSlab,
    ] = await Promise.all([
      device.createComputePipelineAsync({
        layout: marchPipelineLayout,
        compute: { module: marchModule, entryPoint: "marchRays" },
      }),
      device.createComputePipelineAsync({
        layout: shadePipelineLayout,
        compute: { module: shadeModule, entryPoint: "shadeRays" },
      }),
      marchModuleNoSlab
        ? device.createComputePipelineAsync({
            layout: marchPipelineLayout,
            compute: { module: marchModuleNoSlab, entryPoint: "marchRays" },
          })
        : null,
      shadeModuleNoSlab
        ? device.createComputePipelineAsync({
            layout: shadePipelineLayout,
            compute: { module: shadeModuleNoSlab, entryPoint: "shadeRays" },
          })
        : null,
      materials?.optics
        ? device.createComputePipelineAsync({
            layout: shadePipelineLayout,
            compute: { module: shadeModule, entryPoint: "transportRays" },
          })
        : null,
      materials?.optics && shadeModuleNoSlab
        ? device.createComputePipelineAsync({
            layout: shadePipelineLayout,
            compute: {
              module: shadeModuleNoSlab,
              entryPoint: "transportRays",
            },
          })
        : null,
    ]);
    // The frame seed: writes color/layer/states on the device, so no frame
    // stages them through the queue (surfaceComputeSeedWgsl's doc). Its
    // bindings reuse the shade kernel's numbers; the lit variant adds the
    // backdrop image and the sampler that reads it.
    const seedLayout = device.createBindGroupLayout({
      entries: [
        bufferEntry(0, "uniform"),
        bufferEntry(3, "storage"),
        bufferEntry(4, "uniform"),
        bufferEntry(6, "storage"),
        bufferEntry(9, "storage"),
        ...(materials?.optics ? [bufferEntry(14, "storage")] : []),
        ...(lighting
          ? [
              {
                binding: 8,
                visibility: GPUShaderStage.COMPUTE,
                sampler: { type: "filtering" as const },
              },
              {
                binding: 12,
                visibility: GPUShaderStage.COMPUTE,
                texture: { sampleType: "float" as const },
              },
            ]
          : []),
      ],
    });
    const seedModule = device.createShaderModule({
      code: surfaceComputeSeedWgsl({
        lighting,
        optics: materials?.optics ?? false,
      }),
    });
    const seedErrors = (await seedModule.getCompilationInfo()).messages.filter(
      (m) => m.type === "error",
    );
    if (seedErrors.length > 0) {
      throw new Error(
        `Surface compute: seed WGSL compile failed:\n${seedErrors
          .map((m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`)
          .join("\n")}`,
      );
    }
    const seedPipeline = await device.createComputePipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [seedLayout] }),
      compute: { module: seedModule, entryPoint: "seedFrame" },
    });

    const paramsBuf = device.createBuffer({
      // Hybrid schedules append their live depth/map-range/bound block after
      // the legacy variant regions. Use the matching host allocation for
      // every balloon/plane/condensation combination; schedule-off sizes stay
      // exactly on the frozen ABI above.
      size: paramsBufferSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const shadeBuf = device.createBuffer({
      // The size is the session plan's (surfaceComputeSessionPlan):
      // the per-gate top every frame's shade spec packs into.
      size: shadeBufferSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const mapsBuf = device.createBuffer({
      size: mapsData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(mapsBuf, 0, mapsData);
    const shadeMapsBuf = device.createBuffer({
      size: shadeMapsData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(shadeMapsBuf, 0, shadeMapsData);
    const opticsMapsBuf = opticsMapsData
      ? device.createBuffer({
          size: opticsMapsData.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        })
      : null;
    if (opticsMapsBuf && opticsMapsData) {
      device.queue.writeBuffer(opticsMapsBuf, 0, opticsMapsData);
    }
    const lutTex = device.createTexture({
      size: { width: 256, height: 1 },
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: lutTex },
      WHITE_LUT,
      { bytesPerRow: 256 * 4 },
      { width: 256, height: 1 },
    );
    const balloonLutTex = targetHasBalloon
      ? device.createTexture({
          size: { width: 256, height: 1 },
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (balloonLutTex) {
      device.queue.writeTexture(
        { texture: balloonLutTex },
        WHITE_LUT,
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
    }
    const meshAtlas = targetHasMesh ? activeMeshSdfAtlas(targetMeshIds) : null;
    const meshSdfTex = meshAtlas
      ? device.createTexture({
          size: {
            width: meshAtlas.width,
            height: meshAtlas.height,
            depthOrArrayLayers: meshAtlas.depth,
          },
          dimension: "3d",
          format: "r32float",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (meshAtlas && meshSdfTex) {
      device.queue.writeTexture(
        { texture: meshSdfTex },
        meshAtlas.values,
        {
          bytesPerRow: meshAtlas.width * Float32Array.BYTES_PER_ELEMENT,
          rowsPerImage: meshAtlas.height,
        },
        {
          width: meshAtlas.width,
          height: meshAtlas.height,
          depthOrArrayLayers: meshAtlas.depth,
        },
      );
    }
    const lutSamp = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });
    const lightingBackgroundTex = lighting
      ? device.createTexture({
          size: { width: 1, height: 1 },
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (lightingBackgroundTex) {
      device.queue.writeTexture(
        { texture: lightingBackgroundTex },
        new Uint8Array([0, 0, 0, 255]),
        { bytesPerRow: 4 },
        { width: 1, height: 1 },
      );
    }

    const seedBuf = device.createBuffer({
      size: SURFACE_GPU_SEED_PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // The GPU-side pass-duration instrument, when the device exposes the
    // feature create() requested. Guarded through the same error scopes as
    // every other resource, so a createQuerySet failure surfaces as the
    // honest "resource creation failed" and the caller falls back to the
    // WebGL tracer — an instrument that cannot be created is a refusal,
    // never a silently degraded session. The fake-device seam in the
    // tests predates the feature check, so `features` is read defensively
    // rather than assumed.
    let timestamps: SurfaceComputeTimestampInstrument | null = null;
    if (
      (device as { features?: GPUSupportedFeatures }).features?.has(
        "timestamp-query",
      ) === true
    ) {
      const querySet = device.createQuerySet({
        type: "timestamp",
        count: SURFACE_COMPUTE_TS_QUERY_CAPACITY,
      });
      const resolveBuf = device.createBuffer({
        size: SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      const readBuf = device.createBuffer({
        size: SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      timestamps = { querySet, resolveBuf, readBuf };
    }

    const validation = await device.popErrorScope();
    const oom = await device.popErrorScope();
    const scopeError = validation ?? oom;
    if (scopeError) {
      throw new Error(
        `Surface compute: resource creation failed: ${scopeError.message}`,
      );
    }

    return new SurfaceComputeRenderer({
      device,
      target,
      settings,
      shape: surfaceComputeSessionShape(plan),
      marchPipeline,
      marchLayout,
      shadePipeline,
      shadeLayout,
      marchPipelineNoSlab,
      shadePipelineNoSlab,
      transportPipeline,
      transportPipelineNoSlab,
      sphereInversionTransportChunkPaths: siChunkPaths,
      sphereInversionAdaptiveSchedule: siAdaptiveSchedule,
      transportLogOn,
      transportMaxPaths,
      opticsMapsBuf,
      seedPipeline,
      seedLayout,
      seedBuf,
      paramsBuf,
      shadeBuf,
      mapsBuf,
      mapsData,
      mapsKey: surfaceComputeMapsKey(plan),
      realLightSource: plan.realLightSource,
      shadeMapsBuf,
      lutTex,
      balloonLutTex,
      meshSdfTex,
      lightingBackgroundTex,
      lighting,
      lutSamp,
      timestamps,
      adapterLabel: adapterStatus.label,
      software: adapterStatus.software,
    });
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
    // surface session, and its assigning caller is mid-setup (main.ts marks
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
  /** Monotonic across frames and AA samples; never reused for a new batch. */
  private transportGeneration = 0;
  /** The speculative replay passes' PREDICTION (the pool's doc): the last
   * completed transport pool's raster and, per pixel that went pending, the
   * deepest replay pass it reached. */
  private transportPendingPrediction: {
    width: number;
    height: number;
    passes: Map<number, number>;
    /** Whether the prediction before it came true
     * ({@link SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP}). */
    stable: boolean;
  } | null = null;
  /** The session's own fence round-trip in ms, measured once by the first
   * frame's calibration probes and subtracted from every later dispatch
   * before a sizing model sees it — {@link surfaceComputeDispatchWorkMs}
   * for what that buys and why it is measured per SESSION rather than
   * assumed per browser. `null` means "not calibrated yet", which is a
   * zero subtraction. On the pass-duration instrument's GPU currency
   * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) the sizers do not read
   * fence-subtracted wall, but the calibration still runs: the fallback
   * groups (slot exhaustion under a group pin, a broken instrument) need
   * it, and `scripts/surface-fence-cost.verify.mjs` reads the calibrated
   * figure as its regression signal in both currencies. It is also the
   * instrument's ENGAGEMENT gate — a fence expensive enough that the
   * resolve's own submission+map would cost a second poll keeps the wall
   * currency. */
  private fenceMs: number | null = null;
  /** That gate's verdict, from the calibration on. */
  private readsClock = false;
  /** The GPU-side pass-duration instrument when the device exposes the
   * feature (see {@link SurfaceComputeTimestampInstrument}); null sizes
   * everything from the fence-subtracted wall share exactly as shipped. */
  private readonly timestamps: SurfaceComputeTimestampInstrument | null;
  /** Latched by one failed timestamp readback: the instrument stops
   * answering for the rest of the session and every group reverts to the
   * wall currency, rather than paying a failed map per group. */
  private tsBroken = false;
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
  private frame: FrameBuffers | null = null;
  /** {@link runFrame}'s identity active list, contents pass-invariant, so
   * it is cached at exact size and refilled only when the raster changes.
   * Nothing writes into it once built: the pass loop reads `active` and
   * rebinds its local at each sweep's rebuild. (The ray STATES are seeded on
   * the device instead — {@link SurfaceComputeRendererInit.seedPipeline}.) */
  private activeSeed: Uint32Array<ArrayBuffer> | null = null;
  /** {@link runSamples}' supersampling accumulators, zero-filled per job —
   * the sibling of scene.ts's `beginSurfaceSamples` reuse. */
  private sampleAccum: Float32Array | null = null;
  private sampleLayerAccum: Float32Array | null = null;
  private sampleCoc: Uint8Array | null = null;
  private uploadedLutVersion: number | null = null;
  private uploadedBalloonLutVersion: number | null = null;
  private readonly device: GPUDevice;
  /** The system's target — replaced in place only by {@link setSystem},
   * whose admission keeps every pipeline and buffer below valid for it. */
  private target: SurfaceComputeAnyTarget;
  /** See {@link targetRevision}. */
  private targetRevisionValue = ++lastSurfaceComputeTargetRevision;
  /** See {@link SurfaceComputeRendererInit.settings}. */
  private readonly sessionSettings: SurfaceComputeSessionSettings | null;
  /** The live system's shape: the create's, then each accepted
   * {@link setSystem}'s, whose map buffers may be sized anew. */
  private sessionShape: SurfaceComputeSessionShape | null;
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
  /** Processed paths per continuation submission (0: uninterrupted), the
   * backend whose continuation it is, and that backend's stack stride. */
  private readonly transportChunkPaths: number;
  /** The adaptive transport schedule is live (the init field's doc). */
  private readonly transportAdaptiveSchedule: boolean;
  /** The pending chain's replay log ON (init.transportLogOn): the pool
   * arms log slots, pins pending chains to their slot, and binds the two
   * log buffers the kernel's generated text expects. */
  private readonly transportLogOn: boolean;
  private readonly transportChunkBackend: "sphereInversion" | null;
  private readonly transportWorkPathBytes: number;
  private readonly transportMaxProcessed: number;
  /** The opticsMaps lane buffer; null when no slot resolves optics. Its
   * presence is frozen at create; {@link setSystem} may size it anew. */
  private opticsMapsBuf: GPUBuffer | null;
  /** The session's optics gate — the wire's own state, frozen at create
   * like the materials it derives from. */
  private readonly optics: boolean;
  /** See {@link SurfaceComputeRendererInit.seedPipeline}. */
  private readonly seedPipeline: GPUComputePipeline;
  private readonly seedLayout: GPUBindGroupLayout;
  private readonly seedBuf: GPUBuffer;
  private readonly paramsBuf: GPUBuffer;
  private readonly shadeBuf: GPUBuffer;
  /** The per-system storage buffers, sized to the live system's map count
   * ({@link setSystem} reallocates them when a swap changes it). */
  private mapsBuf: GPUBuffer;
  /** {@link SurfaceComputeRendererInit.mapsData}; follows the target. */
  private mapsData: Float32Array<ArrayBuffer> | null;
  /** Follows the target too. A Timeline leg that only changes the light
   * repeats it at every step, so real light keeps its copy of the shape. */
  private mapsKey: string;
  /** Follows the target, like the maps. */
  private realLightSource: SurfaceComputeSessionPlan["realLightSource"] | null;
  /** Made by the first picture that asks for real light. */
  private realLight: RealLightCompute | null = null;
  /** Real light could not run on this device. The frame that asked for it has
   * no picture; the session should ask again without. */
  onRealLightFailed: (() => void) | null = null;
  /** The frames whose mean draws {@link target}'s faded maps
   * (`surface-opacity.ts`): one state when nothing is faded. A frame with a
   * wall budget is a drag's preview and takes the shorter list. */
  private opacityStates: ReturnType<typeof opacityStatesFor>;
  private shadeMapsBuf: GPUBuffer;
  private readonly lutTex: GPUTexture;
  private readonly balloonLutTex: GPUTexture | null;
  private readonly meshSdfTex: GPUTexture | null;
  private lightingBackgroundTex: GPUTexture | null;
  private lightingBackgroundSize: [number, number] = [1, 1];
  private uploadedLightingBackground: TraceBackgroundImage | null = null;
  private readonly lighting: boolean;
  /** The pentagrid floor's session gate (init target's groundPlane): true
   * compiles the shade struct's gated floor tail + the WGSL floor body
   * (the look field's own gate — the pattern VALUE is live per frame, so
   * the flag keys the text, never the pattern), and the shade spec packs
   * the 32-float wire. The march kernel's text stays byte-identical. */
  private readonly floorPattern: boolean;
  private readonly lutSamp: GPUSampler;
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
    this.target = init.target;
    this.sessionSettings = init.settings ?? null;
    this.sessionShape = init.shape ?? null;
    this.marchPipeline = init.marchPipeline;
    this.marchLayout = init.marchLayout;
    this.shadePipeline = init.shadePipeline;
    this.shadeLayout = init.shadeLayout;
    this.marchPipelineNoSlab = init.marchPipelineNoSlab;
    this.shadePipelineNoSlab = init.shadePipelineNoSlab;
    this.transportPipeline = init.transportPipeline;
    this.transportPipelineNoSlab = init.transportPipelineNoSlab;
    this.opticsMapsBuf = init.opticsMapsBuf;
    this.optics = init.transportPipeline !== null;
    const siChunk = this.optics && isSphereInversionTarget(init.target);
    this.transportChunkPaths = siChunk
      ? resolveSphereInversionTransportChunkPaths(
          init.sphereInversionTransportChunkPaths,
        )
      : 0;
    this.transportAdaptiveSchedule =
      siChunk &&
      this.transportChunkPaths > 0 &&
      init.sphereInversionAdaptiveSchedule === true;
    this.transportLogOn =
      siChunk && this.transportChunkPaths > 0 && init.transportLogOn === true;
    this.transportChunkBackend =
      this.transportChunkPaths === 0 ? null : "sphereInversion";
    this.transportWorkPathBytes = TRANSPORT_PATH_BYTES;
    // The shader uses the same limit for path and interface counts.
    this.transportMaxProcessed =
      init.transportMaxPaths ?? SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS;
    this.seedPipeline = init.seedPipeline;
    this.seedLayout = init.seedLayout;
    this.seedBuf = init.seedBuf;
    this.paramsBuf = init.paramsBuf;
    this.shadeBuf = init.shadeBuf;
    this.mapsBuf = init.mapsBuf;
    this.mapsData = init.mapsData ?? null;
    this.mapsKey = init.mapsKey ?? "";
    this.realLightSource = init.realLightSource ?? null;
    this.opacityStates = opacityStatesFor(init.target, this.mapsData);
    this.shadeMapsBuf = init.shadeMapsBuf;
    this.lutTex = init.lutTex;
    this.balloonLutTex = init.balloonLutTex ?? null;
    this.meshSdfTex = init.meshSdfTex ?? null;
    this.lightingBackgroundTex = init.lightingBackgroundTex ?? null;
    this.lighting = init.lighting ?? false;
    this.floorPattern = init.target.groundPlane === true;
    this.lutSamp = init.lutSamp;
    this.timestamps = init.timestamps ?? null;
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
      this.realLight?.release();
      return this.runSamples(token, spec, opts);
    }
    try {
      return await (spec.realLight < 1
        ? this.runMixedLight(token, spec, opts)
        : this.runRealLight(token, spec, opts));
    } catch (error) {
      if (this.destroyed || this.isLost) throw error;
      console.error("Real light failed; this session does without.", error);
      this.realLight?.destroy();
      this.realLight = null;
      this.onRealLightFailed?.();
      return null;
    }
  }

  /**
   * The supersampling wrapper: `opts.samples` passes of {@link runFrame}
   * at {@link subPixelSample} offsets, averaged in LINEAR light. At
   * `samples <= 1` it is {@link runFrame} itself, call for call.
   *
   * AVERAGING IS LINEAR, NOT sRGB. Both tracers finish with the
   * `pow(lit, 1/2.2)` encode (surface-material.ts's shade path, mirrored
   * in the WGSL), so the bytes coming back are gamma-encoded; averaging
   * them directly is the classic edge-darkening antialiasing bug. Decode
   * through a 256-entry table (exact, free), accumulate, re-encode once
   * per completed sample.
   *
   * A SUPERSEDED JOB KEEPS WHAT IT FINISHED. `runFrame` resolves null the
   * moment the token moves, so a camera nudge mid-refinement returns the
   * mean of the samples already taken rather than throwing them away —
   * and sample 0 alone is exactly the frame this renderer produced before
   * supersampling, so the caller can never end up with less than it used
   * to get. A TRUNCATED sample (a wall budget cut mid-pass) ends the
   * refinement too: its unresolved pixels still carry the frame seed's
   * uncovered backdrop, so folding it in would dilute the mean with
   * pixels that were never traced.
   *
   * FADED MAPS RIDE THE SAME PASSES (`surface-opacity.ts`). With several
   * opacity states a job is whole ROUNDS, each tracing every state once, and
   * its mean weighs each pass by its state's share. Two rules change. No
   * mean exists until a round is complete, so nothing is presented or
   * returned before the first one. And the first round always runs to its
   * end under a shared wall budget, reporting `truncated` if any of it was
   * cut, because half a round is a picture with the piece wrongly solid or
   * wrongly gone.
   */
  private async runSamples(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const requested = Math.max(1, Math.floor(opts.samples ?? 1));
    const states = Number.isFinite(opts.budgetMs ?? Infinity)
      ? this.opacityStates.preview
      : this.opacityStates.full;
    const faded = states.length > 1;
    const samples = surfaceOpacityPasses(states.length, requested);
    if (samples === 1) {
      const frame = await this.runFrame(token, spec, opts);
      if (frame && !frame.truncated) opts.onSample?.(frame, 0);
      return frame;
    }
    const rays = spec.width * spec.height;
    const accum =
      this.sampleAccum?.length === rays * 3
        ? this.sampleAccum.fill(0)
        : (this.sampleAccum = new Float32Array(rays * 3));
    const layerAccum =
      this.sampleLayerAccum?.length === rays * 3
        ? this.sampleLayerAccum.fill(0)
        : (this.sampleLayerAccum = new Float32Array(rays * 3));
    const frontmostCoc =
      this.sampleCoc?.length === rays
        ? this.sampleCoc.fill(255)
        : (this.sampleCoc = new Uint8Array(rays).fill(255));
    let taken = 0;
    let out: SurfaceComputeFrame | null = null;
    let wallMs = 0;
    let gpuMs = 0;
    let lightingExhausted = 0;
    let lightingInvalid = 0;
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
      : this.jointTransportJob(spec, opts, samples);
    const jobStart = performance.now();
    /** The lit job's mean light, rewritten by each completed pass. */
    let meanLight: Float32Array | null = null;
    /** A faded job's first frame, the one hiding the least: the census the
     * job reports. */
    let census: SurfaceComputeSample | null = null;
    let cut = false;
    /** Fold one completed sample into the job; false ends the job. */
    const take = (frame: SurfaceComputeSample, s: number): boolean => {
      const state = states[s % states.length];
      const firstRound = s < states.length;
      if (!frame.truncated) opts.onSample?.(frame, s);
      wallMs += frame.wallMs;
      gpuMs += frame.gpuMs;
      if (s > 0 && frame.truncated && !(faded && firstRound)) return false;
      lightingExhausted += frame.lightingVisibility?.exhausted ?? 0;
      lightingInvalid += frame.lightingVisibility?.invalid ?? 0;
      const px = frame.pixels;
      const layers = frame.layers;
      const light = frame.light;
      for (let i = 0, p = 0, a = 0; i < rays; i++, p += 4, a += 3) {
        accum[a] += state.weight * (light?.[p] ?? SURFACE_BYTE_TO_LIGHT[px[p]]);
        accum[a + 1] +=
          state.weight * (light?.[p + 1] ?? SURFACE_BYTE_TO_LIGHT[px[p + 1]]);
        accum[a + 2] +=
          state.weight * (light?.[p + 2] ?? SURFACE_BYTE_TO_LIGHT[px[p + 2]]);
      }
      foldSurfaceComputeLayerSample(
        layerAccum,
        frontmostCoc,
        layers,
        state.weight,
        state.leads,
      );
      if (faded) {
        census ??= frame;
        cut ||= frame.truncated;
        if ((s + 1) % states.length !== 0) {
          if (firstRound) opts.onHeldProgress?.((s + 1) * rays, samples * rays);
          return true;
        }
      }
      // Passes for an ordinary job, completed rounds for a faded one: what
      // the weights summed so far come to.
      taken++;
      if (s === 0) {
        // Pass 0 IS the pre-supersampling frame — hand it back untouched
        // (its own runFrame already presented its partials), so a job
        // superseded here delivers exactly what this
        // renderer delivered before supersampling existed.
        out = { ...frame, wallMs, gpuMs };
      } else {
        if (light) meanLight = surfaceMeanLight(accum, 1 / taken, meanLight);
        const mean =
          light && opts.lightOnly
            ? NO_PIXELS
            : encodeLinearMean(accum, taken, px);
        const layerMean = encodeSurfaceComputeLayerMean(
          layerAccum,
          taken,
          frontmostCoc,
        );
        out = {
          ...(census ?? frame),
          pixels: mean,
          ...(meanLight ? { light: meanLight } : {}),
          layers: layerMean,
          wallMs,
          gpuMs,
          truncated: cut || frame.truncated,
          ...(faded ? { opacityStates: states.length } : {}),
        };
        // The completed mean is what later samples present; their in-flight
        // prefill remains deliberately uncovered background.
        opts.onProgress?.(
          mean,
          layerMean,
          (s + 1) * rays,
          samples * rays,
          meanLight ?? undefined,
        );
      }
      if (out && this.lighting)
        out.lightingVisibility = {
          exhausted: lightingExhausted,
          invalid: lightingInvalid,
        };
      return !frame.truncated && !cut;
    };
    // A joint job's earlier samples, waiting on the last one's pool.
    const deferred: SurfaceComputeSample[] = [];
    for (let s = 0; s < samples; s++) {
      if (faded) {
        // A job superseded by setSystem must not write its old system's
        // flags over the maps the swap just installed.
        if (token !== this.frameToken || this.isLost || this.destroyed) break;
        this.writeOpacityState(states[s % states.length]);
      }
      const firstRoundLeft = faded ? states.length - s : 0;
      const frame = await this.runFrame(
        token,
        spec,
        {
          ...opts,
          ...(opts.budgetMs !== undefined && firstRoundLeft > 0
            ? {
                budgetMs: Math.max(
                  0,
                  (opts.budgetMs - (performance.now() - jobStart)) /
                    firstRoundLeft,
                ),
              }
            : {}),
          // Sample 0 presents its partials exactly as a single-sample
          // frame does — the image has to develop the way it always has —
          // and its ray tallies are stretched over the whole job so the
          // progress row stays monotone across every sample. Later samples
          // present only their finished mean: a partial pass would repaint
          // aliased pixels over the smoothed ones and read as the render
          // getting worse. (A joint job's pool presents sample 0's arena
          // through its own sink.)
          // A faded job's first round has no picture to develop, so its
          // passes report their coverage alone.
          onProgress: !opts.onProgress
            ? undefined
            : firstRoundLeft > 0
              ? (_pixels, _layers, done, total) => {
                  opts.onHeldProgress?.(s * total + done, total * samples);
                }
              : s === 0
                ? (pixels, layers, done, total, light) => {
                    opts.onProgress?.(
                      pixels,
                      layers,
                      done,
                      total * samples,
                      light,
                    );
                  }
                : undefined,
        },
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
          if (!filled) return out;
          if (!take(filled, d)) return out;
        }
      }
      if (!take(frame, s)) break;
    }
    if (
      opts.transportReadback &&
      (token !== this.frameToken || this.isLost || this.destroyed)
    )
      return null;
    return out;
  }

  /** Point the live maps at one opacity state's root visibility. */
  private writeOpacityState(state: SurfaceOpacityState): void {
    const maps = this.mapsData;
    if (maps === null || !isDescentTarget(this.target)) return;
    writeSurfaceGpuRootHidden(
      maps,
      state.hidden,
      this.target.kind === "ifs4" ? 4 : 3,
    );
    this.device.queue.writeBuffer(this.mapsBuf, 0, maps);
  }

  /**
   * The joint pool for this supersampled frame, or undefined for one pool
   * per sample. Joint only where it is a schedule and nothing else: an
   * adaptive sphere-inversion glass session, unlit (the arenas carry RGBA8
   * color), unbudgeted (a budget cut would strand every sample at once,
   * where one sample at a time keeps the finished ones), no diagnostic
   * record readback, and every sample's arena inside
   * {@link SURFACE_COMPUTE_JOINT_ARENA_BYTES}, the device's binding limit
   * and the pool word's ray field.
   */
  private jointTransportJob(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    samples: number,
  ): JointTransportJob | undefined {
    if (
      !this.transportAdaptiveSchedule ||
      this.lighting ||
      Number.isFinite(opts.budgetMs ?? Infinity) ||
      opts.endTail ||
      opts.transportReadback ||
      surfaceComputeJointArenaBytes(
        spec.width * spec.height,
        samples,
        this.device.limits,
      ) === 0
    )
      return undefined;
    const onProgress = opts.onProgress;
    return {
      slots: samples,
      jitters: Array.from({ length: samples }, (_, s) => subPixelSample(s)),
      words: [],
      tallies: Array.from({ length: samples }, () => ({
        resolved: 0,
        unresolved: 0,
        invalid: 0,
        passes: 0,
        failures: new Map<string, number>(),
      })),
      ...(onProgress ? { onProgress } : {}),
    };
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
    const buffers = this.frame;
    if (!buffers || buffers.sampleSlots < joint.slots)
      throw new Error("Surface compute: joint arenas were released mid-job");
    const [pixelBytes, layerBytes] = await this.readbackFrame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      rays * 4,
      sample * buffers.sampleStride,
    );
    if (token !== this.frameToken || this.isLost || this.destroyed) return null;
    const tally = joint.tallies[sample];
    const { deferred: _deferred, ...rest } = frame;
    return {
      ...rest,
      pixels: new Uint8Array(pixelBytes),
      layers: new Uint8Array(layerBytes),
      transport: {
        ...(frame.transport ?? { batchMs: [] }),
        resolved: tally.resolved,
        unresolved: tally.unresolved,
        invalid: tally.invalid,
        passes: tally.passes,
      },
    };
  }

  /** Supersede any in-flight and queued frames — they resolve null at
   * their next await. */
  cancel(): void {
    this.frameToken++;
  }

  /** Update the one live field of an existing lattice target. Pipelines and
   * buffer sizes are unchanged because kind and clip stay frozen; the next
   * frame's params pack reads the new canonical `h`. Cancel first so an
   * in-flight multi-pass frame cannot mix two cell sizes. */
  setLatticeScale(cellScale: number): void {
    const current = this.target.tiling;
    if (!current || !isResolvedLatticeTiling(current)) return;
    const next = resolveTiling(
      {
        kind: "lattice",
        cellScale,
        ...(current.clip ? { clip: current.clip } : {}),
      },
      current.radius,
      latticePresentationPolicyOf(current.presentation),
    );
    if (!next || !isResolvedLatticeTiling(next)) {
      throw new Error("Surface compute: failed to resolve live lattice scale");
    }
    if (next.h === current.h) return;
    this.cancel();
    this.target.tiling = next;
    this.targetRevisionValue = ++lastSurfaceComputeTargetRevision;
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
    return this.targetRevisionValue;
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
   * ({@link resizeSystemBuffers}); the params and shade uniforms are packed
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
    const { plan } = planned;
    this.cancel();
    this.resizeSystemBuffers(plan);
    const queue = this.device.queue;
    queue.writeBuffer(this.mapsBuf, 0, plan.mapsData);
    queue.writeBuffer(this.shadeMapsBuf, 0, plan.shadeMapsData);
    if (this.opticsMapsBuf !== null && plan.opticsMapsData !== null) {
      queue.writeBuffer(this.opticsMapsBuf, 0, plan.opticsMapsData);
    }
    this.target = system.target;
    this.mapsData = plan.mapsData;
    this.mapsKey = surfaceComputeMapsKey(plan);
    this.realLightSource = plan.realLightSource;
    this.opacityStates = opacityStatesFor(system.target, plan.mapsData);
    this.targetRevisionValue = ++lastSurfaceComputeTargetRevision;
    // The speculative replay's prediction describes the old geometry's
    // pending pixels: stale, it would only cost speculation, but nothing
    // in it carries over to the new system.
    this.transportPendingPrediction = null;
    return null;
  }

  /**
   * Reallocate each per-system storage buffer `plan` sizes differently from
   * the live one, at EXACTLY the plan's size, as create() sizes them: the
   * opticsMaps kernels find their jitter table at the buffer's
   * `arrayLength`, so a buffer larger than its data would be misread. The
   * replaced buffers are destroyed (WebGPU keeps one alive for work already
   * submitted), and every bind group over the frame's buffers is rebuilt in
   * place, the lighting background's resize stance: a frame span already
   * holding the object reads the new groups.
   */
  private resizeSystemBuffers(plan: SurfaceComputeSessionPlan): void {
    const shape = surfaceComputeSessionShape(plan);
    const live = this.sessionShape;
    this.sessionShape = shape;
    if (live === null) return;
    const storage = (size: number): GPUBuffer =>
      this.device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    let rebound = false;
    if (shape.mapsBytes !== live.mapsBytes) {
      this.mapsBuf.destroy();
      this.mapsBuf = storage(shape.mapsBytes);
      rebound = true;
    }
    if (shape.shadeMapsBytes !== live.shadeMapsBytes) {
      this.shadeMapsBuf.destroy();
      this.shadeMapsBuf = storage(shape.shadeMapsBytes);
      rebound = true;
    }
    if (
      this.opticsMapsBuf !== null &&
      shape.opticsMapsBytes !== null &&
      shape.opticsMapsBytes !== live.opticsMapsBytes
    ) {
      this.opticsMapsBuf.destroy();
      this.opticsMapsBuf = storage(shape.opticsMapsBytes);
      rebound = true;
    }
    if (rebound && this.frame) {
      Object.assign(this.frame, this.frameBindGroups(this.frame));
    }
  }

  private planSystem(
    system: SurfaceComputeSessionSystem,
  ):
    | { ok: true; plan: SurfaceComputeSessionPlan }
    | { ok: false; reason: string } {
    if (this.destroyed || this.isLost) {
      return { ok: false, reason: "the session is gone" };
    }
    if (this.sessionSettings === null || this.sessionShape === null) {
      return { ok: false, reason: "the session was built without a plan" };
    }
    if (!SURFACE_COMPUTE_SWAP_KINDS.has(system.target.kind)) {
      return {
        ok: false,
        reason: `a ${system.target.kind} session is never retargeted in place`,
      };
    }
    let plan: SurfaceComputeSessionPlan;
    try {
      plan = surfaceComputeSessionPlan(
        system,
        this.sessionSettings,
        this.device.limits,
      );
    } catch (e) {
      return {
        ok: false,
        reason: `the system cannot be planned: ${
          e instanceof Error ? e.message : String(e)
        }`,
      };
    }
    const reason = surfaceComputeSessionShapeMismatch(
      this.sessionShape,
      surfaceComputeSessionShape(plan),
    );
    return reason === null ? { ok: true, plan } : { ok: false, reason };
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
    this.realLight?.destroy();
    this.device.destroy();
  }

  /**
   * {@link ensureFrameBuffers} with the device's own verdict attached. A
   * frame's eight per-ray buffers are the only allocation that scales with
   * the caller's raster, and WebGPU reports both ways it can fail WITHOUT
   * throwing: an over-limit size is a validation error returning an
   * invalid buffer, an exhausted allocator an out-of-memory one. Either
   * way the first REJECTION comes from a staging `mapAsync` several
   * awaits later ("Invalid buffer" — the field report), so the size that
   * caused it is checked up front and the scopes convert what is left
   * into an error that names it.
   *
   * Only the allocating call pays for this: a reused frame (every frame
   * at a steady raster) returns before the scopes are pushed, so the
   * `popErrorScope` round-trip never lands in the per-frame path.
   */
  private async allocateFrameBuffers(
    rays: number,
    sampleSlots = 1,
  ): Promise<FrameBuffers> {
    if (
      this.frame &&
      this.frame.rays >= rays &&
      this.frame.sampleSlots >= sampleSlots
    )
      return this.frame;
    const cap = this.maxFrameRays;
    if (rays > cap) {
      const limits = this.device.limits;
      throw new SurfaceComputeFrameSizeError(
        `Surface compute: a ${String(rays)}-ray frame needs a ` +
          `${mib(rays * SURFACE_COMPUTE_RAY_STATE_BYTES)} ray-state buffer, ` +
          `past this device's limits (maxStorageBufferBindingSize ` +
          `${mib(limits.maxStorageBufferBindingSize)}, maxBufferSize ` +
          `${mib(limits.maxBufferSize)}) — at most ${String(cap)} rays fit`,
      );
    }
    this.device.pushErrorScope("validation");
    this.device.pushErrorScope("out-of-memory");
    const buffers = this.ensureFrameBuffers(rays, sampleSlots);
    const oom = await this.device.popErrorScope();
    const validation = await this.device.popErrorScope();
    const error = oom ?? validation;
    if (error) {
      // The buffers behind an error scope are invalid but still cached,
      // and a later (smaller) frame would happily reuse them — drop them
      // so the next raster allocates fresh.
      this.releaseFrameBuffers();
      throw new SurfaceComputeFrameSizeError(
        `Surface compute: allocating a ${String(rays)}-ray frame ` +
          `(${mib(rays * (this.lighting ? SURFACE_COMPUTE_LIGHTING_RAY_BYTES : SURFACE_COMPUTE_RAY_BYTES))} of buffers) failed: ` +
          error.message,
      );
    }
    return buffers;
  }

  private releaseFrameBuffers(): void {
    if (!this.frame) return;
    for (const b of [
      this.frame.states,
      this.frame.active,
      this.frame.color,
      this.frame.layer,
      this.frame.status,
      this.frame.stagingStatus,
      this.frame.stagingColor,
      this.frame.stagingLayer,
      this.frame.transportState,
      this.frame.transportStatus,
      this.frame.stagingTransportStatus,
      this.frame.transportWork,
      this.frame.stagingTransportRunning,
      this.frame.transportLogIndex,
      this.frame.transportLogData,
    ]) {
      b?.destroy();
    }
    this.frame = null;
  }

  private ensureFrameBuffers(rays: number, sampleSlots = 1): FrameBuffers {
    if (
      this.frame &&
      this.frame.rays >= rays &&
      this.frame.sampleSlots >= sampleSlots
    )
      return this.frame;
    this.releaseFrameBuffers();
    const device = this.device;
    // The joint pool's arenas (finite-transport-work.ts): the four per-ray
    // buffers the transport reads or writes hold `sampleSlots` samples at a
    // 256-byte-aligned stride. One slot is today's exact allocation.
    const sampleStride =
      sampleSlots > 1 ? sphereInversionJointStride(rays) : rays;
    const arenaRays = sampleSlots * sampleStride;
    // The states buffer is no longer a COPY_SRC — nothing reads it back.
    // The host's per-sweep question is one field of it, and the march
    // answers that directly through `status`.
    const states = device.createBuffer({
      size: arenaRays * SURFACE_COMPUTE_RAY_STATE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const active = device.createBuffer({
      size: rays * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    const color = device.createBuffer({
      size: arenaRays * (this.lighting ? 16 : 4),
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_DST |
        GPUBufferUsage.COPY_SRC,
    });
    const layer = device.createBuffer({
      size: arenaRays * 4,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_DST |
        GPUBufferUsage.COPY_SRC,
    });
    const status = device.createBuffer({
      size: rays * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const stagingStatus = device.createBuffer({
      size: rays * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const stagingColor = device.createBuffer({
      size: rays * (this.lighting ? 16 : 4),
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const stagingLayer = device.createBuffer({
      size: rays * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    // The optical transport's per-frame state: the per-ray record pair
    // (seed-zeroed on device) and its 4 B/ray status side-channel. Both
    // exist exactly when the session's optics gate is live — a classic
    // session allocates none of it.
    let transportState: GPUBuffer | undefined;
    let transportStatus: GPUBuffer | undefined;
    let stagingTransportStatus: GPUBuffer | undefined;
    let transportWork: GPUBuffer | undefined;
    let stagingTransportRunning: GPUBuffer | undefined;
    let transportLogIndex: GPUBuffer | undefined;
    let transportLogData: GPUBuffer | undefined;
    if (this.optics) {
      transportState = device.createBuffer({
        size: arenaRays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_DST |
          GPUBufferUsage.COPY_SRC,
      });
      transportStatus = device.createBuffer({
        size: rays * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      stagingTransportStatus = device.createBuffer({
        size: rays * 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      if (this.transportChunkPaths > 0) {
        transportWork = device.createBuffer({
          label: "si-transport-work",
          size: transportWorkBytes(
            Math.min(
              rays,
              this.transportAdaptiveSchedule
                ? SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS
                : SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
            ),
            this.transportWorkPathBytes,
          ),
          usage:
            GPUBufferUsage.STORAGE |
            GPUBufferUsage.COPY_DST |
            GPUBufferUsage.COPY_SRC,
        });
        stagingTransportRunning = device.createBuffer({
          label: "si-transport-running",
          size: 4,
          usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
        });
      }
      if (this.transportLogOn) {
        // THE PENDING CHAIN'S REPLAY LOG: one index word per pool slot
        // (host-written, all-unarmed until the pool arms a slot) and the
        // log slots' two regions each (kernel-written only). The pool's
        // arming rule is the tail: the queue drains while the frame's
        // long traces are still live, and those are the chains the log
        // exists for.
        transportLogIndex = device.createBuffer({
          label: "si-transport-log-index",
          size: transportLogIndexBytes(SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        });
        transportLogData = device.createBuffer({
          label: "si-transport-log-data",
          size: transportLogDataBytes(),
          usage: GPUBufferUsage.STORAGE,
        });
      }
    }
    const frame: FrameBufferSet = {
      rays,
      sampleSlots,
      sampleStride,
      states,
      active,
      color,
      layer,
      status,
      stagingStatus,
      stagingColor,
      stagingLayer,
      transportState,
      transportStatus,
      stagingTransportStatus,
      transportWork,
      stagingTransportRunning,
      transportLogIndex,
      transportLogData,
    };
    this.frame = { ...frame, ...this.frameBindGroups(frame) };
    return this.frame;
  }

  /** Every bind group over a frame's buffers. One sample slot binds the
   * whole buffers, the pre-joint groups exactly. A joint frame binds each
   * sample's arena sub-range for its march, shade and seed (sample 0's as
   * the frame's own groups, so every single-sample path is unchanged) and
   * the WHOLE arenas for the joint pool's transport. */
  private frameBindGroups(frame: FrameBufferSet): FrameBindGroups {
    const groupsFor = (range?: ArenaRange): SampleBindGroups => ({
      marchBindGroup: this.device.createBindGroup({
        layout: this.marchLayout,
        entries: [
          { binding: 0, resource: { buffer: this.paramsBuf } },
          { binding: 1, resource: { buffer: this.mapsBuf } },
          { binding: 2, resource: { buffer: frame.active } },
          {
            binding: 3,
            resource: arenaResource(
              frame.states,
              SURFACE_COMPUTE_RAY_STATE_BYTES,
              range,
            ),
          },
          { binding: 4, resource: { buffer: this.shadeBuf } },
          { binding: 5, resource: { buffer: frame.status } },
          ...(this.meshSdfTex
            ? [
                {
                  binding: 11,
                  resource: this.meshSdfTex.createView({ dimension: "3d" }),
                },
              ]
            : []),
        ],
      }),
      shadeBindGroup: this.createShadeBindGroup(frame, range),
      // After the march and shade groups, so their creation order is
      // unchanged.
      seedBindGroup: this.createSeedBindGroup(frame, range),
    });
    if (frame.sampleSlots <= 1) return { ...groupsFor(), sampleGroups: [] };
    const sampleGroups: SampleBindGroups[] = [];
    for (let s = 0; s < frame.sampleSlots; s++)
      sampleGroups.push(
        groupsFor({ offset: s * frame.sampleStride, size: frame.sampleStride }),
      );
    return {
      ...sampleGroups[0],
      sampleGroups,
      jointShadeBindGroup: this.createShadeBindGroup(frame),
    };
  }

  private createShadeBindGroup(
    frame: FrameBufferSet,
    range?: ArenaRange,
  ): GPUBindGroup {
    const {
      active,
      states,
      color,
      layer,
      transportState,
      transportStatus,
      transportWork,
    } = frame;
    const colorStride = this.lighting ? 16 : 4;
    const siWork =
      this.transportChunkBackend === "sphereInversion"
        ? transportWork
        : undefined;
    return this.device.createBindGroup({
      layout: this.shadeLayout,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuf } },
        {
          binding: 1,
          resource: { buffer: this.mapsBuf },
        },
        { binding: 2, resource: { buffer: active } },
        {
          binding: 3,
          resource: arenaResource(
            states,
            SURFACE_COMPUTE_RAY_STATE_BYTES,
            range,
          ),
        },
        { binding: 4, resource: { buffer: this.shadeBuf } },
        { binding: 5, resource: { buffer: this.shadeMapsBuf } },
        { binding: 6, resource: arenaResource(color, colorStride, range) },
        { binding: 7, resource: this.lutTex.createView() },
        { binding: 8, resource: this.lutSamp },
        { binding: 9, resource: arenaResource(layer, 4, range) },
        ...(this.lightingBackgroundTex
          ? [{ binding: 12, resource: this.lightingBackgroundTex.createView() }]
          : []),
        ...(this.balloonLutTex
          ? [
              {
                binding: 10,
                resource: this.balloonLutTex.createView(),
              },
            ]
          : []),
        ...(this.meshSdfTex
          ? [
              {
                binding: 11,
                resource: this.meshSdfTex.createView({ dimension: "3d" }),
              },
            ]
          : []),
        ...(transportState && transportStatus && this.opticsMapsBuf
          ? [
              {
                binding: 13,
                resource: { buffer: this.opticsMapsBuf },
              },
              {
                binding: 14,
                resource: arenaResource(
                  transportState,
                  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                  range,
                ),
              },
              { binding: 15, resource: { buffer: transportStatus } },
              ...(siWork
                ? [{ binding: 16, resource: { buffer: siWork } }]
                : []),
              ...(frame.transportLogIndex && frame.transportLogData
                ? [
                    {
                      binding: 19,
                      resource: { buffer: frame.transportLogIndex },
                    },
                    {
                      binding: 20,
                      resource: { buffer: frame.transportLogData },
                    },
                  ]
                : []),
            ]
          : []),
      ],
    });
  }

  /** Called only inside the serialized frame span, after all earlier GPU
   * work unwound. Replacing a texture rebuilds the two bind groups that bind
   * it — the shade group and the frame seed's. Returns the bytes it staged
   * through `writeTexture` (0 when nothing changed), which count toward the
   * first fence group's staged-bytes bound. */
  private prepareLightingBackground(
    image: TraceBackgroundImage | undefined,
  ): number {
    if (!image || !this.lighting) return 0;
    const previous = this.uploadedLightingBackground;
    if (
      previous &&
      previous.width === image.width &&
      previous.height === image.height &&
      previous.revision === image.revision &&
      previous.rgba === image.rgba
    )
      return 0;
    // Reuse the shared image validator before allocation/upload.
    sampleTraceBackgroundImage(image, 0.5, 0.5);
    if (
      image.width > this.device.limits.maxTextureDimension2D ||
      image.height > this.device.limits.maxTextureDimension2D
    ) {
      throw new SurfaceComputeFrameSizeError(
        "Surface compute: lighting background exceeds the device texture limit",
      );
    }
    if (
      this.lightingBackgroundSize[0] !== image.width ||
      this.lightingBackgroundSize[1] !== image.height
    ) {
      this.lightingBackgroundTex?.destroy();
      this.lightingBackgroundTex = this.device.createTexture({
        size: { width: image.width, height: image.height },
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      this.lightingBackgroundSize = [image.width, image.height];
      if (this.frame) {
        // Every group binding the texture, rebuilt over the SAME buffers —
        // the transport bindings and every sample's sub-range included.
        // In place: a frame span already holding this object reads them.
        Object.assign(this.frame, this.frameBindGroups(this.frame));
      }
    }
    if (!this.lightingBackgroundTex)
      throw new Error(
        "Surface compute: lighting background texture is missing",
      );
    this.device.queue.writeTexture(
      { texture: this.lightingBackgroundTex },
      new Uint8Array(image.rgba),
      { bytesPerRow: image.width * 4 },
      { width: image.width, height: image.height },
    );
    this.uploadedLightingBackground = image;
    return image.rgba.byteLength;
  }

  /** The frame seed's bind group, at the shade kernel's binding numbers
   * (`surfaceComputeSeedWgsl`'s doc). It binds the session's own shade
   * uniform, and — lit — the same backdrop texture and sampler the shade
   * group does, so {@link prepareLightingBackground} rebuilds both. */
  private createSeedBindGroup(
    frame: FrameBufferSet,
    range?: ArenaRange,
  ): GPUBindGroup {
    const { states, color, layer, transportState } = frame;
    return this.device.createBindGroup({
      layout: this.seedLayout,
      entries: [
        { binding: 0, resource: { buffer: this.seedBuf } },
        {
          binding: 3,
          resource: arenaResource(
            states,
            SURFACE_COMPUTE_RAY_STATE_BYTES,
            range,
          ),
        },
        { binding: 4, resource: { buffer: this.shadeBuf } },
        {
          binding: 6,
          resource: arenaResource(color, this.lighting ? 16 : 4, range),
        },
        { binding: 9, resource: arenaResource(layer, 4, range) },
        ...(transportState
          ? [
              {
                binding: 14,
                resource: arenaResource(
                  transportState,
                  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                  range,
                ),
              },
            ]
          : []),
        ...(this.lightingBackgroundTex
          ? [
              { binding: 8, resource: this.lutSamp },
              {
                binding: 12,
                resource: this.lightingBackgroundTex.createView(),
              },
            ]
          : []),
      ],
    });
  }

  /** Copy the immutable reference and its layer sidecar in one submission,
   * then map both staging buffers together. Their row/ray order is identical
   * by construction, so callers always receive an aligned pair. */
  private async readbackFrame(
    color: GPUBuffer,
    stagingColor: GPUBuffer,
    layer: GPUBuffer,
    stagingLayer: GPUBuffer,
    bytes: number,
    colorBytes = bytes,
    /** The first ray read: a joint frame's sample arena offset. */
    fromRay = 0,
  ): Promise<[ArrayBuffer, ArrayBuffer]> {
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(
      color,
      fromRay * (this.lighting ? 16 : 4),
      stagingColor,
      0,
      colorBytes,
    );
    encoder.copyBufferToBuffer(layer, fromRay * 4, stagingLayer, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    return Promise.all([
      this.drainStaging(stagingColor, colorBytes),
      this.drainStaging(stagingLayer, bytes),
    ]);
  }

  /** Map, copy out and unmap a staging buffer whose bytes are ALREADY on
   * the queue — the march statuses arrive that way, one copy per slice
   * riding the slice's own submission, and the resolved timestamp pairs
   * the same way, one resolve+copy per group riding
   * {@link resolvePassTimestamps}'s own submission — so the caller pays
   * one `mapAsync` round trip rather than one per piece. `mapAsync` queues
   * behind everything already submitted, which is the same ordering
   * guarantee {@link readbackFrame} leans on. */
  private async drainStaging(
    staging: GPUBuffer,
    bytes: number,
    offset = 0,
  ): Promise<ArrayBuffer> {
    await gpuDone(
      this.device.queue,
      staging.mapAsync(GPUMapMode.READ, offset, bytes),
    );
    // Copy out BEFORE unmap(): unmap() detaches the range getMappedRange()
    // views, and a throw between map and unmap would leave the buffer
    // wedged mapped for every later mapAsync.
    try {
      return staging.getMappedRange(offset, bytes).slice(0);
    } finally {
      staging.unmap();
    }
  }

  /** Resolve one fence group's recorded begin/end pairs — `pairs` passes
   * starting at query slot `tsFrom` — and read them off the MAP_READ
   * staging. The resolve+copy is its OWN submission, submitted here AFTER
   * the group's fence has resolved: MEASURED on Chrome/Dawn (see
   * `submitDispatch`), a resolve riding the pass's own submission zeroes
   * every later pass's readings, while this shape reads every pair. The
   * `mapAsync` is requested right after the resolve submission, so the
   * group pays the fence it already waited on plus one tiny submission;
   * on a polled backend both deliver on the next poll — which is what
   * {@link SURFACE_COMPUTE_TS_FENCE_COST_MS} gates. Returns the passes'
   * device durations in ms, in submission order. */
  private async resolvePassTimestamps(
    tsFrom: number,
    pairs: number,
  ): Promise<number[]> {
    const timestamps = this.timestamps;
    if (timestamps === null || pairs <= 0) return [];
    const bytes = pairs * 2 * 8;
    const encoder = this.device.createCommandEncoder();
    encoder.resolveQuerySet(
      timestamps.querySet,
      tsFrom,
      pairs * 2,
      timestamps.resolveBuf,
      0,
    );
    encoder.copyBufferToBuffer(
      timestamps.resolveBuf,
      0,
      timestamps.readBuf,
      0,
      bytes,
    );
    this.device.queue.submit([encoder.finish()]);
    const raw = new BigUint64Array(
      await this.drainStaging(timestamps.readBuf, bytes),
    );
    return surfaceComputePassDurationsMs(raw, pairs);
  }

  /** One dispatch's share of the params uniform: budgets and the camera. */
  private runParams(
    spec: SurfaceComputeFrameSpec,
    itemCount: number,
    steps: number,
  ): SurfaceGpuRunParams {
    const { width, height } = spec;
    return {
      itemCount,
      stepsThisPass: steps,
      marchSteps: spec.marchSteps,
      maxDepth: spec.maxDepth,
      hitFloor: spec.hitFloor,
      cutoff: 0,
      footprint: 0,
      fogDensity: spec.fogDensity,
      focusDepth: spec.focusDepth,
      pose: {
        ro: spec.camPos,
        right: [1, 0, 0],
        up: [0, 1, 0],
        fwd: spec.camForward,
        tanHalf: 0,
        aspect: width / Math.max(1, height),
        rasterWidth: width,
        rasterHeight: height,
        // The ACCEPTANCE slope: eps = max(pixelEps * t, hitFloorEps) in
        // the kernel's march — native-height derived, tier-independent.
        pixelEps: spec.acceptPixelEps,
      },
    };
  }

  private realLightEngine(): RealLightCompute {
    return (this.realLight ??= new RealLightCompute(this.device, {
      balloon: this.balloonLutTex !== null,
      mesh: this.meshSdfTex !== null,
    }));
  }

  /** Compile real light while the first previews are drawn, so the first
   * finished picture need not wait for it. `thick` is whether the 4D slice
   * has a thickness. */
  prepareRealLight(thick: boolean): void {
    if (this.realLightSource === null || this.isLost || this.destroyed) return;
    this.realLightEngine()
      .prepare(this.realLightSource(thick).code, isForwardTarget(this.target))
      // The picture itself meets the same failure and reports it.
      .catch(() => undefined);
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
    const real = await this.runRealLight(
      token,
      // The ordinary light is blurred on the way to the screen, and that blur
      // makes way for the lens as its light does.
      { ...spec, fogDensity: 0, lensBlur: (spec.lensBlur ?? 0) * share },
      {
        ...quiet,
        lightOnly: true,
        onHeldProgress: (done) => onHeldProgress?.(done / 2, rays),
      },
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
    const light = new Float32Array(rays * 4);
    const lit = surfaceLightFloats(real.light);
    const classic = plain.light ? surfaceLightFloats(plain.light) : null;
    for (let i = 0; i < light.length; i++) {
      const own = classic?.[i] ?? SURFACE_BYTE_TO_LIGHT[plain.pixels[i]];
      light[i] = own + (lit[i] - own) * share;
    }
    const layers = new Float32Array(rays * 3);
    const nearest = new Uint8Array(rays).fill(255);
    foldSurfaceComputeLayerSample(layers, nearest, plain.layers, 1 - share);
    foldSurfaceComputeLayerSample(layers, nearest, real.layers, share);
    return {
      ...real,
      pixels: opts.lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
      light,
      layers: encodeSurfaceComputeLayerMean(layers, 1, nearest),
      wallMs: plain.wallMs + real.wallMs,
      gpuMs: plain.gpuMs + real.gpuMs,
      marchMs: plain.marchMs + real.marchMs,
      shadeMs: plain.shadeMs + real.shadeMs,
      passes: plain.passes + real.passes,
      truncated: plain.truncated,
    };
  }

  /**
   * A picture drawn with real light: {@link runLights}' branch that leaves
   * the classic frame loop out altogether. A finished one has `opts.samples`
   * camera positions; the light paths of a pixel are spread over them, so more
   * of them cost little. One of many (`opts.motion`) reads its light from
   * cells. The light is always linear, and a camera exposure develops it like
   * any lit picture. With `spec.realLight` below 1 it is the real part of a
   * mixed one.
   */
  private async runRealLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const { motion, samples = 1 } = opts;
    const { height, bgOffset: [x, bottom] = [0, 0] } = spec;
    const states =
      motion === "live" ? this.opacityStates.preview : this.opacityStates.full;
    const lens = realLightLensOf(spec);
    const still = realLightStillViews(samples, lens !== null);
    const views = surfaceOpacityPasses(
      states.length,
      motion === "live"
        ? 1
        : motion === "clip"
          ? REAL_LIGHT_CLIP_VIEWS
          : // A lens in exact light: every path from a place of its own on it.
            lens
            ? Math.max(realLightReference(), still)
            : still,
    );
    const full = spec.bgExtent?.[1] ?? height;
    const picture = { height: full, pixelAngle: spec.tracePixelEps };
    const blur = lens && realLightBlur(lens, picture, views / states.length);
    const rows = blur
      ? rowsForBlur(blur, { bottom, height }, full)
      : { bottom, height };
    const wide: SurfaceComputeFrameSpec =
      rows.height === height
        ? spec
        : { ...spec, height: rows.height, bgOffset: [x, rows.bottom] };
    const frame = await this.drawRealLight(token, wide, opts, {
      states,
      views,
      lens,
    });
    if (!frame || wide === spec) return frame;
    const from = spec.width * (bottom - rows.bottom) * 4;
    const to = from + spec.width * height * 4;
    const layers = frame.layers.slice(from, to);
    return {
      ...frame,
      pixels: frame.pixels.slice(from, to),
      light: frame.light?.slice(from, to),
      layers,
      height,
      counts: coveredCounts(layers),
    };
  }

  /** What the engine is told of a frame: the view, and the shape in each state
   * of its faded maps. */
  private realLightScene(
    spec: SurfaceComputeFrameSpec,
    states: readonly SurfaceOpacityState[],
    lens: RealLightLens | null,
  ): {
    view: RealLightView;
    shapeOf: (state: SurfaceOpacityState) => RealLightShape;
  } {
    this.prepareLightingBackground(spec.lightingBackground);
    this.uploadRamps(spec);
    const { target } = this;
    const { width, height, realLight: share = 1 } = spec;
    const thick = (spec.view4?.sliceHalfW ?? 0) > 0;
    const pack = this.paramsPacker(spec);
    const run = this.runParams(spec, 0, 0);
    // The copy is of the shape alone, so its numbers name no camera and no
    // tier: a view that starts to move keeps the finished picture's.
    const copyParams = (cell: number): ArrayBuffer =>
      pack({
        ...run,
        marchSteps: 0,
        maxDepth: realLightCopyDepth(target, spec.maxDepth, cell),
        hitFloor: 0,
        focusDepth: 0,
        pose: {
          ...run.pose!,
          ro: [0, 0, 0],
          fwd: [0, 0, -1],
          aspect: 1,
          rasterWidth: 1,
          rasterHeight: 1,
          pixelEps: 1e-3,
        },
      });
    const params = pack(run);
    // Offset 24, which every core packs from its own idea of the radius.
    const visibleRadius = new Float32Array(params)[6];
    const shade = this.shadeParams(spec, [0.5, 0.5], undefined, undefined);
    const floor = spec.groundPlane;
    const rig = resolveRealLightRig(spec.lightDir, spec.lighting);
    const { code, pieces } = this.realLightSource!(thick);
    const key = [
      this.mapsKey,
      thick,
      ...new Uint32Array(copyParams((2 * visibleRadius) / REAL_LIGHT_CELLS)),
      shade.colorSource,
      shade.colorSpeed,
      shade.balloonPalette,
      spec.balloonTint,
      spec.balloonTintStrength,
      shade.patternCalibration,
      spec.lutVersion,
      spec.balloonLutVersion,
    ].join("|");
    const view: RealLightView = {
      width,
      height,
      imageOffset: spec.bgOffset ?? [0, 0],
      imageExtent: spec.bgExtent ?? [width, height],
      invProjView: spec.invProjView,
      eye: spec.camPos,
      pixelAngle: spec.tracePixelEps,
      rig,
      behind: rig.sky
        ? REAL_LIGHT_BEHIND.sky
        : spec.lightingBackground
          ? REAL_LIGHT_BEHIND.image
          : REAL_LIGHT_BEHIND.gradient,
      floor: floor
        ? {
            fadeStart: floor.fadeStart,
            fadeEnd: floor.fadeEnd,
            center: [floor.ballCenter[0], floor.ballCenter[2]],
            glow: floor.emission ?? 0,
            key: [
              floor.albedo,
              floor.pattern,
              floor.tileScale,
              floor.pentagridWire,
            ].join("|"),
            // The same few shapes, moving or not, or the floor would jump.
            ...(states.length > 1
              ? {
                  shapes: {
                    key: JSON.stringify([key, this.opacityStates.preview]),
                    of: this.opacityStates.preview.map((state) => ({
                      weight: state.weight,
                      choose: () => this.writeOpacityState(state),
                    })),
                  },
                }
              : {}),
            ...(share < 1 ? { rising: { from: floor.y, share } } : {}),
          }
        : null,
      radius: visibleRadius,
      mist: realLightMistDensity(spec.mist, visibleRadius),
      lens,
    };
    const shapeOf = (state: SurfaceOpacityState): RealLightShape => ({
      code,
      maps: this.mapsBuf,
      blocks: packBlocks(isDescentTarget(target) ? blockTree(target.de) : null),
      shadeMaps: this.shadeMapsBuf,
      lut: this.lutTex,
      sampler: this.lutSamp,
      balloonLut: this.balloonLutTex,
      mesh: this.meshSdfTex,
      backdrop: spec.lightingBackground ? this.lightingBackgroundTex : null,
      params,
      copyParams,
      shade: packSurfaceGpuShade(shade),
      radius: visibleRadius,
      leaps: isForwardTarget(target),
      pieces,
      key: `${state.hidden.map(Number).join("")}|${key}`,
      // One session draws one shape, or on a Timeline leg its next step.
      kin: String(thick),
    });
    return { view, shapeOf };
  }

  private async findPlace(
    token: number,
    spec: SurfaceComputeFrameSpec,
    [x, y]: readonly [number, number],
  ): Promise<Vec3 | null> {
    const alive = (): boolean =>
      token === this.frameToken && !this.isLost && !this.destroyed;
    if (!alive()) return null;
    const { width, height } = spec;
    const one: SurfaceComputeFrameSpec = {
      ...spec,
      width: 1,
      height: 1,
      bgOffset: [x, y],
      bgExtent: [width, height],
    };
    if (spec.realLight && this.realLightSource) {
      const states = this.opacityStates.preview;
      const state = states.find(({ leads }) => leads)!;
      if (states.length > 1) this.writeOpacityState(state);
      const { view, shapeOf } = this.realLightScene(one, states, null);
      return this.realLightEngine().look(shapeOf(state), view, alive);
    }
    const params = this.paramsPacker(one)(this.runParams(one, 0, 0));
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

  private async drawRealLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    {
      states,
      views,
      lens,
    }: {
      states: readonly SurfaceOpacityState[];
      views: number;
      lens: RealLightLens | null;
    },
  ): Promise<SurfaceComputeFrame | null> {
    const alive = (): boolean =>
      token === this.frameToken && !this.isLost && !this.destroyed;
    if (this.realLightSource === null || !alive()) return null;
    const start = performance.now();
    const engine = this.realLightEngine();
    const { view, shapeOf } = this.realLightScene(spec, states, lens);
    const { motion } = opts;
    const viewsPerState = views / states.length;
    const exact = realLightReference();
    const { width, height } = spec;
    const rays = width * height;
    /** The mean over the opacity states, or the one state's own light. */
    let light: SurfaceLight | null = null;
    let layers: Uint8Array | null = null;
    let jobs = 0;
    let done = 0;
    const spent: NonNullable<SurfaceComputeFrame["realLight"]> = {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      worstMs: 0,
      worstJob: "",
      fixedMs: 0,
      floorY: null,
    };
    for (let s = 0; s < states.length; s++) {
      const state = states[s];
      if (states.length > 1) this.writeOpacityState(state);
      const shape = shapeOf(state);
      const watch: RealLightWatch = {
        alive,
        onWork: (fraction) => {
          done = ((s + fraction) / states.length) * rays;
          opts.onHeldProgress?.(done, rays);
        },
      };
      const frame =
        motion === "live"
          ? await engine.move(shape, view, watch, {
              index: s,
              count: states.length,
            })
          : motion === "clip"
            ? await engine.film(
                shape,
                view,
                { views: viewsPerState, jitter: subPixelSample },
                alive,
              )
            : await engine.render(
                shape,
                {
                  ...view,
                  views: viewsPerState,
                  jitter: subPixelSample,
                  ...(exact
                    ? { passesPerView: Math.ceil(exact / views), paths: 1 }
                    : realLightPasses(
                        viewsPerState,
                        Math.max(4, REAL_LIGHT_PASSES / states.length),
                        lens !== null,
                      )),
                  exact: exact > 0,
                },
                {
                  ...watch,
                  // One state alone is a picture with a faded map solid or
                  // gone, and a capture shows nothing before its end.
                  ...(opts.onProgress && !opts.capture && states.length === 1
                    ? {
                        onSharp: ({ light, layers }) =>
                          opts.onProgress?.(
                            opts.lightOnly
                              ? NO_PIXELS
                              : encodeSurfaceComputeHdr(light),
                            layers,
                            done,
                            rays,
                            light,
                          ),
                      }
                    : {}),
                },
              );
      if (!frame) return null;
      const { timings } = engine;
      spent.copyMs += timings.copyMs;
      spent.viewMs += timings.viewMs;
      spent.lightMs += timings.lightMs;
      spent.fixedMs += timings.fixedMs;
      spent.floorY ??= frame.floorY;
      if (timings.worstMs > spent.worstMs) {
        spent.worstMs = timings.worstMs;
        spent.worstJob = timings.worstJob;
      }
      for (const job of Object.values(timings.jobs)) jobs += job.count;
      if (states.length === 1) {
        light = frame.light;
      } else {
        const one = surfaceLightFloats(frame.light);
        const mean: SurfaceLight = (light ??= new Float32Array(rays * 4));
        for (let p = 0; p < mean.length; p++) mean[p] += state.weight * one[p];
      }
      if (layers === null) layers = frame.layers;
      else if (state.leads) layers.set(frame.layers);
    }
    if (light === null || layers === null) return null;
    return {
      pixels: opts.lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
      light,
      layers,
      width,
      height,
      wallMs: performance.now() - start,
      gpuMs: spent.copyMs + spent.viewMs + spent.lightMs,
      marchMs: spent.copyMs + spent.viewMs,
      shadeMs: spent.lightMs,
      realLight: spent,
      passes: jobs,
      truncated: false,
      ...(states.length > 1 ? { opacityStates: states.length } : {}),
      counts: coveredCounts(layers),
      exhaustedIndices: [],
    };
  }

  /** Bring the color ramps up to date. Returns the bytes it staged. */
  private uploadRamps(spec: SurfaceComputeFrameSpec): number {
    let staged = 0;
    if (spec.lutVersion !== this.uploadedLutVersion) {
      this.device.queue.writeTexture(
        { texture: this.lutTex },
        // Re-wrapped: the spec's bytes are scene.ts's live texture data
        // (ArrayBufferLike-typed); 1KB per ramp change.
        spec.lut ? new Uint8Array(spec.lut) : WHITE_LUT,
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedLutVersion = spec.lutVersion;
      staged += 256 * 4;
    }
    if (
      this.balloonLutTex &&
      spec.balloonLut &&
      (spec.balloonLutVersion ?? 0) !== this.uploadedBalloonLutVersion
    ) {
      this.device.queue.writeTexture(
        { texture: this.balloonLutTex },
        new Uint8Array(spec.balloonLut),
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedBalloonLutVersion = spec.balloonLutVersion ?? 0;
      staged += 256 * 4;
    }
    return staged;
  }

  /** The shade uniform's fields for one frame at one sub-pixel position. */
  private shadeParams(
    spec: SurfaceComputeFrameSpec,
    pixelJitter: [number, number],
    lighting: SurfaceLighting | undefined,
    runtime: SurfaceLightingRuntime | undefined,
  ): SurfaceGpuShadeParams {
    const { width, height } = spec;
    // An absent bgOffset/bgExtent means an ordinary frame — this raster
    // IS the full image (module doc on SurfaceComputeFrameSpec).
    const bgOffset: [number, number] = spec.bgOffset ?? [0, 0];
    const bgExtent: [number, number] = spec.bgExtent ?? [width, height];
    // An absent bgShape means linear, the shape that shipped first.
    const bgShape: BackgroundShapeSpec = spec.bgShape ?? {
      kind: DEFAULT_BACKGROUND_SHAPE,
    };
    const bgCenter: [number, number] =
      bgShape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER;
    const bgScale: [number, number] = bgShape.scale ?? [1, 1];

    return {
      invProjView: spec.invProjView,
      lightDir: spec.lightDir,
      ambient: spec.ambient,
      lighting,
      lightingRuntime: runtime,
      lightingBackground: this.lighting && !!spec.lightingBackground,
      bgTop: spec.bgTop,
      bgBottom: spec.bgBottom,
      colorSpeed: spec.colorSpeed,
      tracePixelEps: spec.tracePixelEps,
      colorSource: spec.colorSource,
      shadowSteps: spec.shadowSteps,
      aoTaps: spec.aoTaps,
      dither: spec.dither,
      balloonPalette: this.balloonLutTex !== null && !!spec.balloonLut,
      fogTint: spec.fogTint,
      fogTintStrength: spec.fogTintStrength,
      // Ground and balloon kernels are mutually exclusive. Reuse the
      // balloon tint tail for the floor's shading-only appearance so the
      // frozen ShadeParams layout does not grow: (tile, emission, pattern).
      balloonTint: spec.groundPlane
        ? [
            spec.groundPlane.tileScale ?? 0.64,
            spec.groundPlane.emission ?? 0,
            spec.groundPlane.pattern ?? 0,
          ]
        : spec.balloonTint,
      balloonTintStrength: spec.balloonTintStrength,
      // The pattern arm's native-carrier calibration, present exactly
      // when the session compiled the pattern gate — the shade struct's
      // conditional member at 224 (the buffer was sized 240 above).
      patternCalibration:
        spec.materials?.pattern === true
          ? [
              spec.materials.patternCalibration.ringsLow,
              spec.materials.patternCalibration.ringsInvSpan,
              spec.materials.patternCalibration.sheetsLow,
              spec.materials.patternCalibration.sheetsInvSpan,
            ]
          : undefined,
      // The pentagrid floor's wire, present exactly when the session
      // compiled the floor tail (the target's groundPlane gate): the
      // spec's once-per-build packed wire packs verbatim into the tail,
      // so a live pattern/rule/palette/grout edit is a uniform rewrite.
      floorPentagrid:
        this.floorPattern && spec.groundPlane !== undefined
          ? (spec.groundPlane.pentagridWire ??
            new Float32Array(PENTAGRID_UNIFORM_FLOATS))
          : undefined,
      pixelJitter,
      envStrength: spec.envLight,
      bgOffset,
      bgExtent,
      bgCenter,
      bgScale,
      bgShape: backgroundShapeCode(bgShape.kind),
    };
  }

  /** What packs the live target's params uniform, given the frame's own
   * blocks: 4D view, balloon, floor, shape trap. */
  private paramsPacker(
    spec: SurfaceComputeFrameSpec,
  ): (run: SurfaceGpuRunParams) => ArrayBuffer {
    // One packer per frame, kind-routed once: the 4D packer additionally
    // closes over the spec's live view (rotor/slice re-read per frame by
    // scene.ts) — an ifs4 frame without one is a contract bug, thrown
    // loud here rather than defaulted (a 4D frame with no pose has no
    // meaningful default).
    const target = this.target;
    // A plane session's spec must carry the live floor block
    // (view4/balloon's required-throw discipline — the 336-byte kernel
    // struct has no meaningful default); a no-plane session ignores any
    // stray spec.groundPlane — its buffer never grew.
    const groundPlane =
      target.groundPlane === true
        ? (() => {
            const gp = spec.groundPlane;
            if (!gp) {
              throw new Error(
                "Surface compute: a ground-plane frame spec must carry groundPlane",
              );
            }
            return gp;
          })()
        : null;
    // The 4D kinds' live view, read once per frame — an ifs4/escape4
    // frame without one is a contract bug, thrown loud rather than
    // defaulted.
    const view4 = isFourDTarget(target)
      ? (() => {
          const v = spec.view4;
          if (!v) {
            throw new Error(
              `Surface compute: an ${target.kind} frame spec must carry view4`,
            );
          }
          return v;
        })()
      : null;
    // The trap session's live block, resolved once per frame — a
    // trap-kernel frame spec must carry the document block (the trap-grown
    // params struct has no meaningful default; the balloon's required-throw
    // discipline). A trap-free session ignores any stray spec.shapeTrap —
    // its buffer never grew.
    const shapeTrap =
      isForwardTarget(target) && target.shapeTrap !== undefined
        ? (() => {
            const st = spec.shapeTrap;
            if (!st) {
              throw new Error(
                "Surface compute: a shape-trap frame spec must carry shapeTrap",
              );
            }
            return resolveShapeTrap(st);
          })()
        : null;
    return target.kind === "sphereInversion"
      ? (run) =>
          packSphereInversionGpuParams(
            sphereInversionGpuTablesFor(target.de),
            run,
            groundPlane,
          )
      : target.kind === "sphereInversion4"
        ? (run) =>
            packSphereInversion4GpuParams(
              sphereInversionGpuTablesFor(target.de),
              view4!,
              run,
              groundPlane,
            )
        : target.kind === "menger"
          ? // The carve packer's own variant block: the twist rows +
            // levels word, the construction's box ball as both radii.
            (run) => packMengerGpuParams(target.de, run, groundPlane)
          : target.kind === "menger4"
            ? // The carve packer one dimension up, behind the 4D view
              // lift (the rotor transposed exactly packEscape4GpuParams's
              // dance).
              (run) => packMenger4GpuParams(target.de, view4!, run, groundPlane)
            : target.kind === "sphairahedron"
              ? // The fold packer's own variant block: the counts word,
                // the tables riding binding 1.
                (run) => packSphairaGpuParams(target.de, run, groundPlane)
              : target.kind === "sphairahedron4"
                ? // The fold packer one dimension up, behind the 4D view
                  // lift (the rotor transposed exactly
                  // packMenger4GpuParams's dance); the slab throws.
                  (run) =>
                    packSphaira4GpuParams(target.de, view4!, run, groundPlane)
                : target.kind === "escape"
                  ? (run) =>
                      packEscapeGpuParams(
                        target.de,
                        run,
                        groundPlane,
                        shapeTrap,
                        target.tiling ?? null,
                      )
                  : target.kind === "escape4"
                    ? (run) =>
                        packEscape4GpuParams(
                          target.de,
                          view4!,
                          run,
                          groundPlane,
                          shapeTrap,
                          target.tiling ?? null,
                        )
                    : target.kind === "bulb"
                      ? // The escape packer's twin — one asymmetry, and it
                        // is inside packBulbGpuParams: the ORBIT bailout and the
                        // QUERY-space marching ball are different numbers for this
                        // object, so the frozen radii take the latter.
                        (run) =>
                          packBulbGpuParams(
                            target.de,
                            run,
                            groundPlane,
                            shapeTrap,
                            target.tiling ?? null,
                          )
                      : target.kind === "ifs4"
                        ? (() => {
                            // A balloon 4D session's spec must carry the live balloon
                            // block, exactly as a 3D one's does.
                            if (target.balloon === true) {
                              const balloon = spec.balloon;
                              if (!balloon) {
                                throw new Error(
                                  "Surface compute: a balloon frame spec must carry balloon",
                                );
                              }
                              return (run: SurfaceGpuRunParams) =>
                                packSurface4GpuParams(
                                  target.de,
                                  view4!,
                                  run,
                                  balloon,
                                  null,
                                  target.tiling ?? null,
                                );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurface4GpuParams(
                                target.de,
                                view4!,
                                run,
                                null,
                                groundPlane,
                                target.tiling ?? null,
                              );
                          })()
                        : (() => {
                            // A balloon session's spec must carry the live balloon
                            // block (the R slider's per-frame door — view4's
                            // required-throw discipline; the 320-byte kernel struct
                            // has no meaningful default). A no-balloon session ignores
                            // any stray spec.balloon — its buffer is 288 bytes.
                            if (target.balloon === true) {
                              const balloon = spec.balloon;
                              if (!balloon) {
                                throw new Error(
                                  "Surface compute: a balloon frame spec must carry balloon",
                                );
                              }
                              return (run: SurfaceGpuRunParams) =>
                                packSurfaceGpuParams(
                                  target.de,
                                  run,
                                  balloon,
                                  null,
                                  target.tiling ?? null,
                                );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurfaceGpuParams(
                                target.de,
                                run,
                                null,
                                groundPlane,
                                target.tiling ?? null,
                              );
                          })();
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
    const trace = surfaceComputeTrace;
    // Read once per frame beside the trace sink, so a pin can never change
    // under a frame that is already scheduling against it (see
    // {@link surfaceComputeMarchChunkPin}).
    const marchChunkPin = surfaceComputeMarchChunkPin;
    const marchStepsPin = surfaceComputeMarchStepsPin;
    const shadeHitsPin = surfaceComputeShadeHitsPin;
    // The measurement-currency pin, read per frame like the rest: false
    // forces the fence-subtracted wall share for this whole frame, even on
    // a device carrying the instrument; true forces the GPU currency past
    // the fence-cost ceiling (its own A/B lever, priced in
    // SURFACE_COMPUTE_TS_FENCE_COST_MS's doc); null leaves the measured
    // rule.
    const tsPin = surfaceComputeTimestampsPin;
    const tsPinOff = tsPin === false;
    // The instrument's per-frame verdict: present, unbroken, unpinned.
    // (`tsBroken` is additionally checked live per dispatch, since it can
    // latch mid-frame, and the fence-cost gate is checked per group in
    // flushGroup — the calibration can complete mid-frame.)
    const tsInstrumentLive =
      this.timestamps !== null && !this.tsBroken && !tsPinOff;
    // The pass-duration instrument's slot cursor and the open group's
    // first slot — two per instrumented pass, reset after each group's
    // read ({@link SURFACE_COMPUTE_TS_QUERY_CAPACITY} bounds them).
    let tsNext = 0;
    let tsGroupStartSlot = -1;
    const traceT0 = performance.now();
    const tr = (line: string): void => {
      trace?.(`[${(performance.now() - traceT0).toFixed(0)}ms] ${line}`);
    };
    if (token !== this.frameToken || this.isLost || this.destroyed) return null;
    const wallStart = performance.now();
    const budgetMs = opts.budgetMs ?? Infinity;
    // The SHIPPED cadence is the floor; the live interval stretches with
    // the frame's measured present cost
    // ({@link surfaceComputePresentInterval}), and every consumer — the
    // cadence itself, the fence group's allowance
    // ({@link surfaceComputeFenceGroupAllowanceMs} callers read it here) and
    // the hit-batch hold bound — reads the LIVE value, because they are all
    // pricing the same debt: work that delays the next present.
    const baseProgressMs =
      opts.progressIntervalMs ?? SURFACE_COMPUTE_PROGRESS_MS;
    let progressMs = baseProgressMs;
    let presentCostEma = 0;
    const { width, height } = spec;
    const rays = width * height;
    const device = this.device;
    if (this.lighting !== (spec.lighting !== undefined)) {
      throw new Error(
        "Surface compute: lighting presence must match the session compile gate",
      );
    }
    const lighting = spec.lighting
      ? resolveSurfaceLighting(spec.lighting)
      : undefined;
    const runtime = lighting
      ? {
          ...(spec.lightingRuntime ??
            surfaceLightingRuntime({
              dimension: isFourDTarget(this.target) ? 4 : 3,
              boundingRadius: this.target.de.boundingRadius,
            })),
          sampleIndex: (spec.lightingRuntime?.sampleIndex ?? 0) + sampleIndex,
        }
      : undefined;
    const colorBytes = rays * (this.lighting ? 16 : 4);
    /** Bytes put through `queue.writeBuffer`/`writeTexture` since the last
     * fence — the fence group's second closing rule
     * ({@link surfaceComputeFenceGroupStagedFull}). Everything this frame
     * stages goes through {@link stage} or adds itself here. */
    let stagedBytes = this.prepareLightingBackground(spec.lightingBackground);
    const stage = (
      buffer: GPUBuffer,
      data: ArrayBuffer | ArrayBufferView<ArrayBuffer>,
    ): void => {
      device.queue.writeBuffer(buffer, 0, data);
      stagedBytes += data.byteLength;
    };
    const frameBuffers = await this.allocateFrameBuffers(
      rays,
      joint?.slots ?? 1,
    );
    if (token !== this.frameToken || this.isLost || this.destroyed) return null;
    // A joint sample traces into its own arena sub-range; everything else
    // binds the frame's own groups, sample 0's.
    const buffers = joint
      ? { ...frameBuffers, ...frameBuffers.sampleGroups[sampleIndex] }
      : frameBuffers;
    const jointStride = joint ? frameBuffers.sampleStride : 0;
    const deferTransport = joint !== undefined && sampleIndex < joint.slots - 1;

    stagedBytes += this.uploadRamps(spec);
    // Hoisted so the optical transport's replay lane can re-pack the SAME
    // uniform with a new replay-pass word per pass — the transport word is
    // the one per-pass quantity, and the write is 240/256 B against the
    // dispatch it schedules.
    const shadeParamsBase = this.shadeParams(
      spec,
      pixelJitter,
      lighting,
      runtime,
    );
    stage(
      this.shadeBuf,
      packSurfaceGpuShade(
        this.optics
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
      stage(
        this.seedBuf,
        packSurfaceGpuSeed(width, height, tile.originX, tile.originY),
      );
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.seedPipeline);
      pass.setBindGroup(0, buffers.seedBindGroup);
      pass.dispatchWorkgroups(tile.groupsX, tile.groupsY);
      pass.end();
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
    // Rays that turned terminal in a march pass, awaiting a shade batch.
    // The QUEUES are the v2 architecture's point: shading a freshly-HIT
    // ray costs ~40 zero-cutoff on-surface DE evals — orders of
    // magnitude more than a march step — and letting it ride the march
    // pass that terminated it measured 1.1-5.3s submissions and a real
    // device loss on Iris (the i915 watchdog through the shading door).
    // Hits and misses queue SEPARATELY because their costs differ by
    // those same orders of magnitude and the arrival order is
    // scanline-coherent: a shared ray-unit queue let miss runs inflate
    // the batch size that a following hit band then paid — the module
    // doc's five kernel- confirmed GPU hangs. Host-sized pure batches
    // keep every shading submission bounded in the unit that actually
    // costs.
    let shadeHitQueue: number[] = [];
    let shadeFreeQueue: number[] = [];
    // The optical transport's work list: every HIT ray when the session's
    // optics gate is live — the transport entry routes per ray (optics
    // slot → dielectric trace; classic slot → SKIPPED, shadeRays's
    // business), and the host keeps no per-slot knowledge to filter by.
    const transportQueue: number[] = [];
    // Empty mist regions cannot authorize wider geometry batches.
    const lightingCovered = this.lighting ? new Uint8Array(rays) : null;
    // The one pin with no downstream Math.min (see the chunk and hit
    // pins' own consumption sites below), so it is clamped here — the
    // one place a pin value becomes stepsThisPass — rather than left to
    // grow into a per-dispatch step count a hostile URL could pick.
    let stepsThisPass = Math.min(
      marchStepsPin ?? 1,
      SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP,
    );
    // Sub-ray credit bookkeeping: march steps issued to every surviving
    // active ray by COMPLETED sweeps, and how many of the current
    // sweep's rays have been dispatched so far (those hold stepsThisPass
    // steps more). Exact for still-active rays — the kernel's march loop
    // exits early only on terminal transitions.
    let sweepSteps = 0;
    let sweepSliced = 0;
    // The hit-shade cost model and its capacity ladder. A supersampling
    // JOB hands the same carrier to every pass: passes 1..N-1 differ
    // from pass 0 by a sub-pixel offset and NOTHING else — same pose,
    // same raster, same DE, same hits — so re-learning the model from
    // one workgroup eight times over is eight ramps paid for one frame's
    // worth of information. A single-sample frame gets a fresh model,
    // which is where the ladder's first-encounter bound belongs.
    const sizer: ShadeSizerState = jobSizer ?? {
      cost: initialShadeHitCost(),
      cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
    };
    const lightingSizer = this.lighting
      ? (sizer.lighting ??= {
          surfaceCost: initialShadeHitCost(),
          // One workgroup until the frame's own dispatches say a wider one
          // fits — {@link nextLightingRayCap}. `?surfaceshadehits=N` FIXES
          // the width instead, which is the offline lever a two-term fit
          // needs (`nextShadeHitCost`'s own record: "over a WIDE lever or
          // not at all") and is how this path's terms were identified.
          rayCap: shadeHitsPin ?? SURFACE_COMPUTE_WORKGROUP_SIZE,
        })
      : null;
    // A fold FINAL lens multiplies every march step by its branch sweep
    // — 27 boxfold / 3 spherefold / 81 mandelbox branches around the
    // core, discounted /8 for the prunes' measured-typical survival
    // (surfaceDescentCostWeight's factor, surface-de.ts) — so
    // first-slice sizing starts from a proportionally raised prior and
    // stays watchdog-safe before the EMA takes over. The SHADE side
    // carries no prior at all (see SURFACE_COMPUTE_SHADE_HIT_CAP_START):
    // its first batch is one workgroup whatever a prior would have said,
    // so scaling one only lengthened the climb back out. (Both FORWARD
    // kinds scale nothing: the orbit is phone-cheap — the bulb measured
    // 3.5x CHEAPER per eval than the fold mode (bulb-de.ts's verdict) —
    // and the pessimistic base prior only errs toward smaller first
    // slices. Affine 4D targets scale nothing either — the affine4
    // ladder starts from the same pessimistic base prior the 3D affine
    // class would. FOLD-shaped 4D targets scale: the base
    // prior absorbed the 3D fold class's 27/81-branch fans, and the 4D
    // fans are 3x wider — 81 boxfold / 243 mandelbox — so the first
    // slice scales by maxFan/27 (spherefold's 3 stays at the floor); a
    // 4D fold FINAL multiplies its own fan/8 exactly like the 3D lens.)
    const lensKind = isDescentTarget(this.target)
      ? this.target.de.foldFinal?.foldKind
      : undefined;
    const lensFan4 =
      this.target.kind === "ifs4" && lensKind !== undefined
        ? lensKind === 1
          ? 81
          : lensKind === 2
            ? 3
            : 243
        : undefined;
    const baseFoldScale =
      this.target.kind === "ifs4"
        ? Math.max(
            1,
            this.target.de.maps.reduce(
              (acc, m) =>
                Math.max(
                  acc,
                  m.foldKind === 1 ? 81 : m.foldKind === 3 ? 243 : 1,
                ),
              1,
            ) / 27,
          )
        : 1;
    const lensCostScale =
      baseFoldScale *
      (lensKind === undefined || lensKind === SURFACE_LENS_SWIRL
        ? 1
        : Math.max(
            1,
            (lensFan4 ?? (lensKind === 1 ? 27 : lensKind === 2 ? 3 : 81)) / 8,
          ));
    // The balloon union pays the inverted shell eval on top of the
    // fractal term — the balloon spike measured rest-state march steps
    // x1.25-2.06 over plain (value queries x1.00-1.27) — so the first
    // march slice's prior starts doubled; erring toward smaller first
    // slices is the safe direction, and the EMA takes over from the
    // first measurement.
    const balloonCostScale =
      (this.target.kind === "ifs" || this.target.kind === "ifs4") &&
      this.target.balloon === true
        ? 2
        : 1;
    let passes = 0;
    let gpuMs = 0;
    let marchGpuMs = 0;
    let shadeGpuMs = 0;
    let truncated = false;
    let lastProgress = wallStart;
    // When the last HIT batch went out — the clock the partial-batch hold
    // below is bounded by, so no hit waits longer than one present
    // interval however slowly the sweeps are feeding the queue.
    let lastHitDispatch = wallStart;

    const packParams = this.paramsPacker(spec);
    // An ifs4 frame at the shipped sliceHalfW 0 rides the slab-free
    // kernel pair (measured 2.2-2.4x cheaper at every kaleidoscope order
    // — the slab's ext registers are occupancy tax even when dynamically
    // dead); any h > 0 frame takes the full slab pair. Per frame, not
    // per session — the thickness slider is live and can cross 0
    // mid-session. Non-ifs4 targets carry no noslab pair, so they always
    // resolve to the main one. The h = 0 outputs are bit-identical
    // between the pairs (segmentRadius4 at e = 0 IS length(q)), pinned
    // by the bench's aff4 sweep agreement gate.
    const slabFrame = (spec.view4?.sliceHalfW ?? 0) > 0;
    // A thick frame of a fold set the exact segment refuses: every DE eval
    // is the sixteen-piece midpoint cover, so its hit batches aim at
    // {@link SURFACE_COMPUTE_COVER_HIT_CEILING_MS}.
    const coverFrame =
      slabFrame && this.target.kind === "ifs4" && !slabExact4(this.target.de);
    const hitCeilingMs = coverFrame
      ? SURFACE_COMPUTE_COVER_HIT_CEILING_MS
      : SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS;
    const marchPipeline =
      !slabFrame && this.marchPipelineNoSlab !== null
        ? this.marchPipelineNoSlab
        : this.marchPipeline;
    const shadePipeline =
      !slabFrame && this.shadePipelineNoSlab !== null
        ? this.shadePipelineNoSlab
        : this.shadePipeline;
    const transportPipeline =
      !slabFrame && this.transportPipelineNoSlab !== null
        ? this.transportPipelineNoSlab
        : this.transportPipeline;
    /** One dispatch's params block, packed but not yet staged —
     * `stageDispatch` below decides whether a fence must come first. */
    const packRunParams = (itemCount: number, steps: number): ArrayBuffer => {
      return packParams(this.runParams(spec, itemCount, steps));
    };
    const submitDispatch = (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
      count: number,
      /** A device-local copy appended to the SAME submission — the
       * march slice's `count` statuses, staged at the slice's own
       * offset in the sweep's readback. Riding the dispatch costs no
       * extra submission and no extra fence; it lands in the measured
       * pass time, which is the honest place for it (a `count`-word
       * copy
       * against a `count`×`stepsThisPass` DE march). */
      copyAfter?: {
        src: GPUBuffer;
        dst: GPUBuffer;
        dstOffset: number;
        /** Finite-only continuation counter, copied beside the statuses. */
        running?: { src: GPUBuffer; dst: GPUBuffer };
        /** The inside-miss dump's per-slot records, copied beside the
         * statuses (`dstOffset` in record bytes). */
      },
    ): { t0: number; tsSlot: number } => {
      const encoder = device.createCommandEncoder();
      // The pass-duration instrument: a begin/end timestamp pair for THIS
      // pass in the next two free slots of the session's query set. The
      // pairs are RESOLVED LATER — one `resolveQuerySet` per fence group,
      // in its own submission after the group's fence resolves
      // (`flushGroup`), never inside this one. MEASURED (Chrome/Dawn on
      // this machine's RX 7900 XTX): a resolve riding the pass's OWN
      // submission zeroes every later pass's readings — even within one
      // fence group — while one resolve after the fence reads every pair
      // correctly; `docs/surface-compute-renderer.md` carries the
      // isolation matrix. A pass that does not fit the capacity (a
      // pin-built group past {@link SURFACE_COMPUTE_TS_QUERY_CAPACITY})
      // gets -1 and prices its group from the wall currency instead.
      const tsActive =
        this.timestamps !== null &&
        !this.tsBroken &&
        !tsPinOff &&
        tsNext + 2 <= SURFACE_COMPUTE_TS_QUERY_CAPACITY;
      const tsSlot = tsActive ? tsNext : -1;
      if (tsActive) tsNext += 2;
      const pass = encoder.beginComputePass(
        tsActive && this.timestamps !== null
          ? {
              timestampWrites: {
                querySet: this.timestamps.querySet,
                beginningOfPassWriteIndex: tsSlot,
                endOfPassWriteIndex: tsSlot + 1,
              },
            }
          : undefined,
      );
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(count / SURFACE_COMPUTE_WORKGROUP_SIZE),
      );
      pass.end();
      if (copyAfter) {
        encoder.copyBufferToBuffer(
          copyAfter.src,
          0,
          copyAfter.dst,
          copyAfter.dstOffset,
          count * 4,
        );
        if (copyAfter.running)
          encoder.copyBufferToBuffer(
            copyAfter.running.src,
            FINITE_TRANSPORT_RUNNING_OFFSET,
            copyAfter.running.dst,
            0,
            4,
          );
      }
      const t0 = performance.now();
      device.queue.submit([encoder.finish()]);
      return { t0, tsSlot };
    };
    /**
     * THE SESSION'S OWN FENCE ROUND-TRIP, measured once and thereafter
     * subtracted from every dispatch the sizers read
     * ({@link surfaceComputeDispatchWorkMs}). A NULL dispatch — this
     * frame's real pipeline and bind group at ZERO workgroups, so it is a
     * genuine submit-and-fence with no GPU work, no side effect and no
     * dependence on what the params buffer happens to hold — repeated
     * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} +
     * {@link SURFACE_COMPUTE_FENCE_PROBES} times: the leading alignment
     * probe(s) put every later probe at the phase a real dispatch actually
     * lands at, and only {@link surfaceComputeFenceRoundTripMs} gets to
     * see which is which (it discards the leading one(s) itself — see its
     * own doc for the tick-phase finding this fixes).
     *
     * MEASURED rather than assumed per browser: the constant is the
     * PLATFORM's (~2.4 ms Chrome, ~100 ms Firefox, same AMD adapter, same
     * build, measured by this very probe) and this renderer has no
     * business hard-coding either. It is paid INSIDE the frame's own
     * in-flight accounting so {@link destroy} still drains it, the token
     * is re-checked between probes so cancellation stays responsive, and
     * it hangs off the first real dispatch rather than the top of
     * `runFrame` so a frame that never reaches one — the params-write
     * seam the tiling tests stop at — never pays for it either.
     *
     * IT STAYS UNCONDITIONAL, instrument or not. With the pass-duration
     * instrument live the sizers no longer read fence-subtracted wall —
     * but the calibration is once per session, it keeps the fallback
     * currency calibrated for the groups that must still use it (slot
     * exhaustion under a group pin, a mid-session instrument failure),
     * and `scripts/surface-fence-cost.verify.mjs` reads the calibrated
     * figure as its own regression signal in both currencies.
     *
     * Returns false when the frame was cancelled mid-calibration.
     */
    const ensureFenceCalibrated = async (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
    ): Promise<boolean> => {
      if (this.fenceMs !== null) return true;
      const probes: number[] = [];
      const totalProbes =
        SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES + SURFACE_COMPUTE_FENCE_PROBES;
      for (let i = 0; i < totalProbes; i++) {
        const { t0 } = submitDispatch(pipeline, bindGroup, 0);
        await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
        if (token !== this.frameToken || this.isLost || this.destroyed) {
          return false;
        }
        probes.push(performance.now() - t0);
      }
      // Each probe paid a real fence, so nothing staged before them is
      // still outstanding.
      stagedBytes = 0;
      this.fenceMs = surfaceComputeFenceRoundTripMs(probes);
      this.readsClock =
        this.fenceMs <= SURFACE_COMPUTE_TS_FENCE_COST_MS &&
        !(await gpuUnnoticed(device.queue));
      // The trace lists EVERY timed probe, the alignment one included —
      // cheap context for reading a session's own calibration.
      // `surfaceComputeFenceRoundTripMs` is what discards the leading
      // one(s), not this line.
      tr(
        `fence calibrated ms=${this.fenceMs.toFixed(2)} probes=${probes
          .map((ms) => ms.toFixed(2))
          .join(",")} clock=${this.readsClock ? "gpu" : "wall"}`,
      );
      return true;
    };

    // balloonCostScale: the balloon spike's march-step numbers (the
    // prior comment above `balloonCostScale`).
    let rayStepEmaUs =
      SURFACE_COMPUTE_INITIAL_RAY_STEP_US * lensCostScale * balloonCostScale;
    /**
     * THE MARCH LANE'S WATCHDOG EVIDENCE, per frame: the worst measured
     * per-ray·step cost AT SATURATED WIDTHS — the quantity the sizer's
     * true-cost cap prices every slice at, because the EMA prices the
     * AVERAGE band and the amdgpu cut landed on the average's blind spot
     * (a ~1.9M-ray·step mid-sweep slice at the cheap bands' EMA cost 3 s
     * of TRUE work on the 1.6µs band, five times one evening). Resets
     * per frame with the EMA: a new pose re-prices from evidence, not
     * from a stale frame's bands.
     */
    let marchWorstRayStepUs = 0;
    /** The current sweep's costliest march dispatch (ms), every reading
     * counted: what {@link nextStepsPerPass} paces the next sweep by. */
    let sweepPeakWorkMs = 0;
    /**
     * THE FENCE GROUP: what has been SUBMITTED since the last fence and
     * what each of those dispatches still owes its model.
     *
     * Every dispatch is still its own submission — the i915 preemption
     * boundary, and the reason `submitDispatch` is untouched — but the
     * `onSubmittedWorkDone` round-trip is paid once per GROUP, because
     * that round-trip costs the same whatever stands behind it — this
     * session's own calibration probes say how much, and the two
     * browsers this project measures differ by more than an order of
     * magnitude. A group is a fence, not a wider dispatch.
     *
     * The record is what the flush needs and nothing more: a march slice
     * owes the per-ray·step EMA its ray·steps, a hit batch owes
     * {@link nextShadeHitCost} its width and the two capacity ladders the
     * budget it was sized against plus whether the queue could even fill
     * it. A FREE batch owes nothing — it has no cost model, and its GPU
     * time is a background write per ray.
     *
     * `ts` is the pass's timestamp-pair slot (-1 when uninstrumented),
     * recorded at submit so `flushGroup` knows whether the group's pairs
     * are all present and where they start — the base record omits it,
     * because only the submit knows the slot.
     */
    type PendingDispatchBase =
      | {
          kind: "march";
          rays: number;
          steps: number;
          /** What this slice was PREDICTED at submit — the EMA the sizer
           * used, which the flush needs so the measured overshoot is
           * judged against the sizing that committed the work, not
           * against an EMA the group has since moved. */
          predictedUs: number;
        }
      | {
          kind: "shade";
          free: boolean;
          hits: number;
          /** What the sizer ASKED for, against which `hits` says whether
           * this batch was queue-limited — the evidence rule the capacity
           * ladders below turn on. */
          wanted: number;
          budgetMs: number;
          /** A lit session's LIT budget for this batch: what
           * {@link surfaceComputeLightingBudgetMs} predicted when the lit
           * sizer picked its width, which the lit ladder judges it
           * against. `null` in an unlit session. */
          litBudgetMs: number | null;
        };
    type PendingDispatch = PendingDispatchBase & { ts: number };
    let pending: PendingDispatch[] = [];
    /** `performance.now()` at the group's FIRST submit — the group's wall
     * clock is measured from there across the one fence, so it is the
     * honest "time the frame spent on this group". */
    let groupStart = 0;
    /** Fences actually paid, the instrument this grouping exists to move
     * (a frame's dispatch count is unchanged by design). */
    let fences = 0;
    /**
     * THE EVIDENCE THE GROUP SIZE IS BUILT ON: each lane's running MAXIMUM
     * fence-free work per dispatch, this frame
     * ({@link surfaceComputeFenceGroupSize}). `null` until that lane's
     * first group comes back, which is the PILOT — one dispatch, one
     * fence, no group built on a cost nothing has measured.
     *
     * PER FRAME, not per session: a frame is one pose at one raster, so
     * its dispatches are comparable to each other in a way another
     * frame's are not, and an expensive band cannot pin the group size
     * for the life of a session. A shade group reads the HIT lane — a
     * free batch has no cost of its own to contribute, and pricing the
     * group by the hits it also carries is the conservative direction.
     */
    let marchPeakWorkMs: number | null = null;
    let hitPeakWorkMs: number | null = null;

    /**
     * WHAT THE OPEN GROUP HAS PREDICTED FOR ITSELF, in ms — read from the
     * same two models that SIZED its members, so the figure and the
     * sizing cannot disagree: the march's per-ray·step EMA, and the hit
     * queue's `intercept + n·marginal` in the exact shape
     * {@link nextShadeHitCost} subtracts its surprise from. A FREE batch
     * contributes nothing, exactly as it is attributed nothing at the
     * fence.
     *
     * IT IS NOT EVIDENCE AND NOTHING SIZES ANYTHING FROM IT. A dispatch's
     * predicted cost is its sizer's target BY CONSTRUCTION —
     * {@link surfaceComputeFenceGroupSize}'s own doc is the record of what
     * reading it as evidence cost. It is here because it is the only
     * figure that EXISTS before the work runs, and a submit-time line has
     * nothing else to carry.
     */
    const groupPredictedWorkMs = (): number => {
      let us = 0;
      let hitDispatches = 0;
      let hits = 0;
      for (const d of pending) {
        if (d.kind === "march") {
          us += d.rays * Math.max(1, d.steps) * rayStepEmaUs;
        } else if (!d.free) {
          hitDispatches++;
          hits += d.hits;
        }
      }
      us +=
        hitDispatches * sizer.cost.interceptUs + hits * sizer.cost.marginalUs;
      return us / 1000;
    };

    /** Submit one dispatch into the current group. Returns false only
     * when the frame was cancelled during the session's one-time fence
     * calibration. */
    const queueDispatch = async (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
      count: number,
      record: PendingDispatchBase,
      copyAfter?: { src: GPUBuffer; dst: GPUBuffer; dstOffset: number },
    ): Promise<boolean> => {
      if (!(await ensureFenceCalibrated(pipeline, bindGroup))) return false;
      const { t0, tsSlot } = submitDispatch(
        pipeline,
        bindGroup,
        count,
        copyAfter,
      );
      if (pending.length === 0) {
        groupStart = t0;
        tsGroupStartSlot = tsSlot;
      }
      pending.push({ ...record, ts: tsSlot });
      passes++;
      // WRITTEN AT SUBMIT, NOT AT THE FENCE, and that is the whole of why
      // it exists. Every other number a frame records is taken in
      // `flushGroup` when `onSubmittedWorkDone` RESOLVES, so a submission
      // that never resolves — the one that lost the device — is never
      // recorded at all, and "the worst dispatch we measured was 40 ms"
      // is a statement about the survivors alone. A session that dies
      // mid-frame now leaves its last line naming the dispatch it died
      // on: the lane, what was handed to the queue, and how much work the
      // host believed was already outstanding behind this fence — the
      // interval quantity {@link surfaceComputeFenceGroupAllowanceMs}
      // bounds, which nothing else here prints. Diagnostic only, and it
      // costs nothing when it is not wanted: the sink is null unless
      // `?surfacetrace` installed one, and the prediction is not walked
      // at all in that case.
      if (trace) {
        const detail =
          record.kind === "march"
            ? `steps=${record.steps}`
            : `isFree=${record.free}`;
        tr(
          `${record.kind} SUBMIT len=${count} ${detail} ahead=${pending.length - 1} predicted=${groupPredictedWorkMs().toFixed(1)}`,
        );
      }
      return true;
    };

    /** Must the group close now? `limitMs` is what the CALLER has left to
     * spend before the next progressive present (or the frame budget)
     * falls due — see {@link surfaceComputeFenceGroupSize}. */
    const groupClosed = (limitMs: number): boolean => {
      if (pending.length === 0) return false;
      // The staged-bytes bound comes first and binds under a pin too: it
      // only ever shrinks a group, and it is what makes a raised count
      // safe at any raster (SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES).
      if (surfaceComputeFenceGroupStagedFull(pending.length, stagedBytes)) {
        return true;
      }
      // A pin names a COUNT outright, so it stands in for the measured
      // sizing entirely — `=1` is one fence per dispatch, the loop
      // exactly as it ran before grouping.
      const pin = surfaceComputeFenceGroupPin;
      if (pin !== null) return pending.length >= pin;
      const lane =
        pending[0].kind === "march" ? marchPeakWorkMs : hitPeakWorkMs;
      return pending.length >= surfaceComputeFenceGroupSize(lane, limitMs);
    };

    /** What THIS group has left to spend: the time before the next
     * progressive present falls due, or before the frame budget cuts,
     * whichever is nearer. Both are debts the queued work delays — the
     * screen has to keep developing through a long drain, and a budget
     * cut has to be able to land — so whichever runs out first closes the
     * group. A caller with no present to make and no budget has
     * `Infinity` and is bounded by the work target and the count alone. */
    const groupLimitMs = (): number =>
      Math.min(
        opts.onProgress
          ? progressMs - (performance.now() - lastProgress)
          : Infinity,
        budgetMs - (performance.now() - wallStart),
      );

    // The device's own ceiling on ONE dispatch — the last clamp on every
    // sizing path below (the hit sizers, the march slice, and the LIT
    // ladder's climb ceiling). See {@link surfaceComputeMaxDispatchRays}.
    const maxDispatchRays = surfaceComputeMaxDispatchRays(device.limits);

    /**
     * Fence the group, then hand its ONE measurement to the models the
     * dispatches behind it belong to. Returns false when the frame was
     * cancelled (the caller returns null, exactly as a null dispatch
     * timing used to mean).
     *
     * THE SUBTRACTION IS ONE FENCE PER GROUP, not one per dispatch: the
     * group paid a single round-trip, so a single round-trip is what
     * comes out ({@link surfaceComputeDispatchWorkMs}).
     *
     * THE TALLY IS WALL CLOCK — a fence the frame really waited on is
     * time the frame really spent — while everything that SIZES anything
     * reads the fence-free work. That split is unchanged; what changed is
     * the unit it is measured over.
     *
     * THE ATTRIBUTION, spelled out because a group measures one time for
     * N pieces of work:
     *
     * - the march's per-ray·step EMA takes the group's AGGREGATE rate,
     *   its work over its total ray·steps, which is what one dispatch of
     *   the same total rays would have given. One measurement, one EMA
     *   update;
     * - the hit queue's two-term model takes the group as a group —
     *   `d` dispatches and `N` hits fitted jointly, which is exact at any
     *   mix of widths ({@link nextShadeHitCost}'s `dispatches`);
     * - the two capacity LADDERS judge one dispatch against a budget. On the
     *   wall currency they get {@link surfaceComputeGroupDispatchMs}'s equal
     *   share, once per member, in submit order — the ladder paces the climb
     *   per DISPATCH because the watchdog sees dispatches, and folding a
     *   group into a single ladder step would slow the climb out of the cold
     *   cap by the group size. On the GPU currency each member carries its
     *   OWN measured begin-to-end on the device and the ladder judges that;
     * - a FREE batch is attributed ZERO on the wall currency and feeds
     *   nothing. That is not a convenience: its shade-entry exit is two
     *   lines (evaluate the backdrop ramp at this pixel, store it), so what
     *   a free dispatch costs really is the submission and the fence rather
     *   than work, which is the whole reason the queues are split. On the
     *   GPU currency it carries its own measured duration — which is the
     *   same point seen through the instrument: its device time really is
     *   the ~0 a background write costs, and its ladder shares stay zero
     *   because the ladders judge PRICED members only. A group of nothing
     *   BUT free batches has no priced member, so its work is shared over
     *   the frees for the trace's sake alone.
     *
     * THE CURRENCY RULE, one sentence: the sizers read the group's GPU-side
     * pass durations whenever every member was instrumented and the readings
     * form a believable clock ({@link surfaceComputeGpuGroupMs}), and the
     * fence-subtracted wall share otherwise.
     *
     * THE RESOLVE IS ITS OWN SUBMISSION, AFTER THE FENCE, and the same
     * matrix that forced that shape also prices it. MEASURED (Chrome/Dawn,
     * RX 7900 XTX): resolving inside the pass's own submission zeroes every
     * later pass's readings, so the resolve cannot ride the dispatches; it
     * costs one tiny resolve+copy submission after the fence instead, and
     * the map waits on it. On a polled backend (Firefox resolves fences and
     * delivers maps on one ~100 ms poll) that submission+map adds one more
     * poll to every group — MEASURED 201 ms per group against the 100 ms
     * the group already pays — so THE INSTRUMENT ENGAGES ONLY WHERE A FENCE
     * IS CHEAP: the session's own calibrated round-trip
     * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) decides, the same measured
     * per-session constant the wall currency subtracts, and a polled
     * backend, even one made to look (`gpu-wait.ts`), keeps the wall
     * currency exactly as shipped. The `?surfacets` pins override either way.
     */
    const flushGroup = async (): Promise<boolean> => {
      if (pending.length === 0) return true;
      const instrumented =
        tsInstrumentLive &&
        (tsPin === true || this.readsClock) &&
        pending.every((d) => d.ts >= 0) &&
        tsGroupStartSlot >= 0;
      await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
      if (token !== this.frameToken || this.isLost || this.destroyed) {
        return false;
      }
      let memberGpuMs: number[] | null = null;
      if (instrumented && this.timestamps !== null) {
        try {
          // One resolve+copy submission for the group's pairs, then the
          // map. AFTER the fence by measurement (the same-submission
          // resolve zeroes later readings); the map's completion is
          // event-driven where the fence is, so the group pays one fence
          // plus a sub-ms resolve on this class of stack.
          memberGpuMs = await this.resolvePassTimestamps(
            tsGroupStartSlot,
            pending.length,
          );
        } catch {
          // One failed readback ends the instrument for the session; a
          // rejected `mapAsync` always leaves the buffer unmapped, so no
          // wedge is left behind.
          this.tsBroken = true;
          memberGpuMs = null;
          tr("ts readback failed; wall currency for the rest of the session");
        }
      }
      tsNext = 0;
      tsGroupStartSlot = -1;
      const group = pending;
      pending = [];
      // The fence released everything staged ahead of it.
      stagedBytes = 0;
      fences++;
      const wallMs = performance.now() - groupStart;
      const gpuTotalMs = surfaceComputeGpuGroupMs(memberGpuMs);
      const useGpu = gpuTotalMs !== null;
      const src = useGpu ? "gpu" : "wall";
      // On the wall currency this is the fence-subtracted share, exactly
      // as shipped; on the GPU currency it is the group's pass durations
      // summed — no fence inside it to subtract.
      const workMs = useGpu
        ? gpuTotalMs
        : surfaceComputeDispatchWorkMs(wallMs, this.fenceMs ?? 0);
      gpuMs += wallMs;
      // A GROUP IS HOMOGENEOUS by construction, which is what lets one
      // tally lane take its whole wall: the sweep closes its group at the
      // end of the active list (the status readback cannot run behind
      // unfenced work) and the drain closes its own when the queues empty
      // or the HOLD breaks out, so a march slice and a shade batch can
      // never share a fence. Free and hit batches DO share one — same
      // lane, same tally — and the attribution below is what keeps them
      // apart where it matters.
      if (group[0].kind === "march") {
        marchGpuMs += wallMs;
        // BOTH currencies, per dispatch: `ms` is this member's share of
        // the group's WALL (a fence the frame really waited on is time the
        // frame really spent — that attribution is unchanged), and `work`
        // is the member's OWN measured pass duration on the GPU currency
        // or its equal share of the fence-free wall on the fallback.
        const marchWallShare = surfaceComputeGroupDispatchMs(
          wallMs,
          group.length,
        );
        const marchWorkShare = surfaceComputeGroupDispatchMs(
          workMs,
          group.length,
        );
        let peak = marchPeakWorkMs ?? 0;
        let member = 0;
        let trustedRaySteps = 0;
        let trustedWorkMs = 0;
        for (const d of group) {
          if (d.kind !== "march") continue;
          const ownWork = useGpu
            ? (memberGpuMs as number[])[member]
            : marchWorkShare;
          member++;
          tr(
            `march END ms=${marchWallShare.toFixed(1)} work=${ownWork.toFixed(1)} len=${d.rays} steps=${d.steps} predicted=${(d.predictedUs / 1000).toFixed(1)}`,
          );
          peak = Math.max(peak, ownWork);
          sweepPeakWorkMs = Math.max(sweepPeakWorkMs, ownWork);
          // TWO HONESTY GATES, one per consumer. The EMA's aggregate rate
          // prices throughput from dispatches at or above the sizer's own
          // floor — a queue-limited remnant's work is the deep band's
          // total spread over a few ray·steps, and believing that reading
          // is what ratcheted an earlier cut of this fix into 793 tiny
          // dispatches and a tripled settle. The watchdog cap's input
          // prices safety from SATURATED dispatches only
          // ({@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS}) — the
          // same deep bands read 1.6-3µs at 159-316k ray·steps and 9-45µs
          // at 3-16k, and feeding the cap the small-width readings
          // collapsed the widths it caps and held the slow regime.
          const memberRaySteps = d.rays * Math.max(1, d.steps);
          if (memberRaySteps >= SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS) {
            trustedRaySteps += memberRaySteps;
            trustedWorkMs += ownWork;
          }
          if (memberRaySteps >= SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS) {
            marchWorstRayStepUs = Math.max(
              marchWorstRayStepUs,
              (ownWork * 1000) / memberRaySteps,
            );
          }
        }
        // ONCE PER TRUSTED DISPATCH, at the group's aggregate rate over the
        // trusted members: the measurement covers those dispatches' worth
        // of ray·steps, so it is that much evidence, and folding it in once
        // would slow the EMA's convergence — and with it marchChunkFor's
        // climb — by the group size. MEASURED on Chrome, where a single
        // fold per group turned a 141-dispatch settle into a 210-dispatch
        // one at the same wall time: more, smaller slices, each still
        // paying a submission. Sub-threshold members price nothing — their
        // work is the band's, not a rate.
        if (trustedRaySteps > 0) {
          const usPerRayStep = (trustedWorkMs * 1000) / trustedRaySteps;
          rayStepEmaUs = rayStepEmaUs * 0.6 + usPerRayStep * 0.4;
        }
        marchPeakWorkMs = peak;
        tr(
          `fence march dispatches=${group.length} wall=${wallMs.toFixed(1)} work=${workMs.toFixed(1)} src=${src} perDispatch=${marchWorkShare.toFixed(1)} peak=${marchPeakWorkMs.toFixed(1)} emaUs=${rayStepEmaUs.toFixed(3)} worstRayStepUs=${marchWorstRayStepUs.toFixed(3)}`,
        );
        return true;
      }
      shadeGpuMs += wallMs;
      const shade = group.filter(
        (d): d is Extract<PendingDispatch, { kind: "shade" }> =>
          d.kind === "shade",
      );
      const hits = shade.filter((d) => !d.free);
      const priced = hits.length > 0 ? hits : shade;
      const shareMs = surfaceComputeGroupDispatchMs(workMs, priced.length);
      const shareWallMs = surfaceComputeGroupDispatchMs(wallMs, priced.length);
      // Each member's own measured device time on the GPU currency — the
      // group no longer measures once for N pieces, so the ladders below
      // judge each member's own duration — or the wall currency's equal
      // share, unchanged.
      const ownWorkMs = (d: Extract<PendingDispatch, { kind: "shade" }>) =>
        useGpu
          ? (memberGpuMs as number[])[shade.indexOf(d)]
          : priced.includes(d)
            ? shareMs
            : 0;
      for (const d of shade) {
        const own = priced.includes(d);
        tr(
          `shade END ms=${(own ? shareWallMs : 0).toFixed(1)} work=${ownWorkMs(d).toFixed(1)} isFree=${d.free} len=${d.hits}`,
        );
      }
      if (hits.length > 0) {
        let totalHits = 0;
        for (const d of hits) totalHits += d.hits;
        // Hit economics only — free batches would just dilute the model
        // toward zero and re-open the miss-inflated-capacity hole.
        sizer.cost = nextShadeHitCost(
          sizer.cost,
          totalHits,
          workMs * 1000,
          hits.length,
        );
        for (const d of hits) {
          // A QUEUE-LIMITED batch (the sweep had fewer hits than the
          // sizer asked for) may shrink the capacity but never grow it:
          // coming in under budget on a batch that could not be any wider
          // is not evidence that a wider one would fit. That is the
          // probe-width lesson — miss runs inflating a capacity a hit
          // band then paid — in the one place it can still happen now the
          // queues are split.
          const grown = nextShadeBatchSize(sizer.cap, ownWorkMs(d), d.budgetMs);
          sizer.cap = d.hits < d.wanted ? Math.min(sizer.cap, grown) : grown;
        }
        tr(
          `shade cost→${sizer.cost.interceptUs.toFixed(0)}+n*${sizer.cost.marginalUs.toFixed(1)}us cap→${sizer.cap}`,
        );
        if (lightingSizer && shadeHitsPin === null) {
          // The lit lanes, on the same evidence rule as the unlit one
          // above: a QUEUE-LIMITED batch may shrink the capacity and
          // never grow it, because coming in under budget on a batch
          // that could not be wider is not evidence that a wider one
          // fits. A pinned width is the offline lever and is left alone.
          lightingSizer.surfaceCost = nextShadeHitCost(
            lightingSizer.surfaceCost,
            totalHits,
            workMs * 1000,
            hits.length,
          );
          for (const d of hits) {
            // The watchdog sees dispatches, not groups, so the ladder is
            // paced by this dispatch's OWN measured time (GPU currency) or
            // its equal share (wall currency), and its climb stops at the
            // device's own dispatch ceiling.
            const litGrown = nextLightingRayCap(
              lightingSizer.rayCap,
              ownWorkMs(d),
              d.litBudgetMs ?? SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
              maxDispatchRays,
            );
            lightingSizer.rayCap =
              d.hits < d.wanted
                ? Math.min(lightingSizer.rayCap, litGrown)
                : litGrown;
          }
          tr(
            `lit cost surf→${lightingSizer.surfaceCost.interceptUs.toFixed(0)}+n*${lightingSizer.surfaceCost.marginalUs.toFixed(1)}us rayCap→${lightingSizer.rayCap} budget→${surfaceComputeLightingBudgetMs(lightingSizer.surfaceCost.interceptUs).toFixed(0)}ms`,
          );
        }
        hitPeakWorkMs = Math.max(
          hitPeakWorkMs ?? 0,
          ...priced.map((d) => ownWorkMs(d)),
        );
      }
      tr(
        `fence shade dispatches=${group.length} hitDispatches=${hits.length} wall=${wallMs.toFixed(1)} work=${workMs.toFixed(1)} src=${src} perDispatch=${shareMs.toFixed(1)} peak=${(hitPeakWorkMs ?? 0).toFixed(1)}`,
      );
      return true;
    };

    // Progress presents fire BETWEEN bounded pieces of work — march
    // slices and shade batches alike — never only at iteration ends: a
    // full-depth shade drain can grind for minutes, and the whole point
    // of progressive presents is that the screen develops through it.
    // `doneOverride` — the optical transport lane's own tally: the march
    // and shade queues are empty there, so the formula would read
    // complete while the replay passes still have pending rays; the
    // lane reports rays-minus-pending instead.
    const maybePresent = async (
      doneOverride?: number,
      sink = opts.onProgress,
      total = rays,
    ): Promise<boolean> => {
      if (!sink) return true;
      if (performance.now() - lastProgress < progressMs) return true;
      // The present's whole span is the cost the share cap prices —
      // readback, encode and the sink's upload — so it starts at the
      // decision, not at the readback.
      const presentStart = performance.now();
      tr("present readback BEGIN");
      const [partialBytes, partialLayerBytes] = await this.readbackFrame(
        buffers.color,
        buffers.stagingColor,
        buffers.layer,
        buffers.stagingLayer,
        rays * 4,
        colorBytes,
      );
      const light = this.lighting ? new Float32Array(partialBytes) : undefined;
      const partial = !light
        ? new Uint8Array(partialBytes)
        : opts.lightOnly
          ? NO_PIXELS
          : encodeSurfaceComputeHdr(light);
      const partialLayers = new Uint8Array(partialLayerBytes);
      tr("present readback END");
      if (token !== this.frameToken || this.isLost || this.destroyed) {
        return false;
      }
      // March credit accrues per consumed step, shade credit on shaded
      // pixels — surfaceComputeProgressDone owns the formula and the
      // monotonicity argument.
      sink(
        partial,
        partialLayers,
        doneOverride ??
          surfaceComputeProgressDone({
            rays,
            active: active.length,
            shadeQueued: shadeHitQueue.length + shadeFreeQueue.length,
            sweepSteps,
            sliced: sweepSliced,
            stepsThisPass,
            marchSteps: spec.marchSteps,
          }),
        total,
        light,
      );
      // The interval turns AFTER the whole present is paid — the sunk cost
      // prices the next gap, and `lastProgress` stays "when the screen was
      // last updated" only if it moves at the sink's end. (It used to move
      // before the sink, which under-counted the upload on every frame
      // whose pane upload was comparable to its readback.)
      lastProgress = performance.now();
      const presentMs = lastProgress - presentStart;
      presentCostEma = surfaceComputePresentCostEma(presentCostEma, presentMs);
      progressMs = surfaceComputePresentInterval(
        baseProgressMs,
        presentCostEma,
      );
      tr(
        `present cost=${presentMs.toFixed(1)}ms ema=${presentCostEma.toFixed(1)}ms interval→${progressMs.toFixed(0)}ms`,
      );
      return true;
    };

    /**
     * Stage one dispatch's params block and ray list — fencing the open
     * group FIRST when adding them would carry its staged bytes to
     * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}, so a raster-sized
     * list never joins a group already holding staging (the rule's
     * pre-check; `groupClosed` is its post-check). An empty group is never
     * fenced here, so an oversized dispatch still goes out, alone. Returns
     * false when the frame was cancelled during that fence or its present.
     */
    const stageDispatch = async (
      itemCount: number,
      steps: number,
      list: Uint32Array<ArrayBuffer>,
    ): Promise<boolean> => {
      const params = packRunParams(itemCount, steps);
      const nextBytes = params.byteLength + list.byteLength;
      if (
        surfaceComputeFenceGroupStagedFull(
          pending.length,
          stagedBytes,
          nextBytes,
        )
      ) {
        tr(`fence staged=${stagedBytes} next=${nextBytes}`);
        if (!(await flushGroup())) return false;
        if (!(await maybePresent())) return false;
      }
      stage(this.paramsBuf, params);
      stage(buffers.active, list);
      return true;
    };

    // The frame's terminal tally, accumulated as each sweep classifies
    // its rays — the whole-states scan that used to produce it needed a
    // readback this loop no longer pays for.
    const counts = { hit: 0, miss: 0, exhausted: 0, active: 0, plane: 0 };
    const exhaustedIndices: number[] = [];
    tr(
      `frame start sample=${sampleIndex} samples=${Math.max(1, Math.floor(opts.samples ?? 1))} token=${token} rays=${rays} marchSteps=${spec.marchSteps} budgetMs=${budgetMs} fenceMs=${(this.fenceMs ?? 0).toFixed(2)} ts=${tsInstrumentLive ? "on" : "off"} shadeCost0=${sizer.cost.interceptUs.toFixed(0)}+n*${sizer.cost.marginalUs.toFixed(1)}us rayStepEmaUs0=${rayStepEmaUs} shadeHitCap0=${sizer.cap}`,
    );
    outer: while (
      active.length > 0 ||
      shadeHitQueue.length > 0 ||
      shadeFreeQueue.length > 0
    ) {
      if (performance.now() - wallStart > budgetMs) {
        truncated = true;
        tr("budget truncated (outer)");
        break;
      }
      if (active.length > 0) {
        // One sweep over the active list, in slices sized from the
        // measured per-ray·step cost so no single submission outruns the
        // pass target — a full-resolution settle is ~200x a preview's
        // rays, and stepsThisPass alone cannot bound it.
        sweepPeakWorkMs = 0;
        for (let offset = 0; offset < active.length;) {
          if (performance.now() - wallStart > budgetMs) {
            if (!(await flushGroup())) return null;
            truncated = true;
            tr("budget truncated (march)");
            break outer;
          }
          // marchChunkPin carries no cap of its own — the two terms below
          // already bound whatever it asks for (a ray count, unlike the
          // steps pin's per-ray work), so an unclamped parse is not a
          // hazard here. The sizer prices the slice at the EMA (the pass
          // target) and caps it at one fence-group allowance of TRUE work
          // at the frame's measured saturated worst rate
          // ({@link marchChunkFor}).
          const chunk = Math.min(
            marchChunkPin ??
              marchChunkFor(
                rayStepEmaUs,
                stepsThisPass,
                SURFACE_COMPUTE_PASS_TARGET_MS,
                marchWorstRayStepUs,
              ),
            active.length - offset,
            maxDispatchRays,
          );
          if (!Number.isFinite(chunk) || chunk <= 0) {
            tr(`ANOMALY march chunk=${chunk} emaUs=${rayStepEmaUs}`);
          }
          const slice = active.subarray(offset, offset + chunk);
          if (!(await stageDispatch(slice.length, stepsThisPass, slice))) {
            return null;
          }
          tr(
            `march BEGIN offset=${offset} chunk=${chunk} len=${slice.length} steps=${stepsThisPass} emaUs=${rayStepEmaUs.toFixed(3)} active=${active.length}`,
          );
          if (
            !(await queueDispatch(
              marchPipeline,
              buffers.marchBindGroup,
              slice.length,
              {
                kind: "march",
                rays: slice.length,
                steps: stepsThisPass,
                // The EMA the slice was sized against, frozen at submit —
                // the flush's overshoot evidence must judge the sizing
                // that committed the work, not whatever the group has
                // since measured.
                predictedUs:
                  slice.length * Math.max(1, stepsThisPass) * rayStepEmaUs,
              },
              // This slice's statuses, staged where the sweep's rebuild
              // expects them — the kernel writes slot-relative
              // (`statusOut[gid]`), so slice k's answers land at k's own
              // offset and one map at the sweep's end reads the lot.
              // Queue writes and their following submissions are ordered,
              // so a LATER slice in the same group cannot overtake this
              // copy of the status buffer it is about to overwrite.
              {
                src: buffers.status,
                dst: buffers.stagingStatus,
                dstOffset: offset * 4,
              },
            ))
          ) {
            return null;
          }
          offset += chunk;
          sweepSliced = offset;
          // The sweep's own end closes the group whatever it holds: the
          // status readback below cannot run behind unfenced work, and a
          // present between sweeps is the cadence this loop promises.
          if (offset >= active.length || groupClosed(groupLimitMs())) {
            if (!(await flushGroup())) return null;
            if (!(await maybePresent())) return null;
          }
        }
        if (!(await flushGroup())) return null;
        // 4 B per ACTIVE ray, already staged by the slices' own
        // submissions — where this used to read the WHOLE 16 B/ray states
        // buffer back every sweep, active list or not, to look at one
        // field of it. The saving compounds as the sweep count rises: a
        // raster too big to sweep whole holds stepsThisPass at 1, so a
        // full-tier settle is up to `marchSteps` sweeps, and each one
        // used to cost the frame's entire ray state.
        tr(`status readback BEGIN active=${active.length}`);
        const statusCopy = new Uint32Array(
          await this.drainStaging(buffers.stagingStatus, active.length * 4),
        );
        tr("status readback END");
        if (token !== this.frameToken || this.isLost || this.destroyed) {
          return null;
        }
        const next: number[] = [];
        for (let slot = 0; slot < active.length; slot++) {
          const ray = active[slot];
          const rayStatus = statusCopy[slot];
          if (rayStatus === SURFACE_GPU_RAY_ACTIVE) {
            next.push(ray);
          } else if (
            rayStatus === SURFACE_GPU_RAY_HIT ||
            rayStatus === SURFACE_GPU_RAY_PLANE
          ) {
            if (rayStatus === SURFACE_GPU_RAY_HIT) counts.hit++;
            else counts.plane++;
            if (lightingCovered) lightingCovered[ray] = 1;
            // Plane rays are priced WITH the hits — a floor pixel pays
            // the penumbra-shadow/AO probe evals a hit pays (within
            // its corridor gates), nothing like a miss's one
            // background write; the hit EMA's slow-trust policy
            // absorbs the remaining within-band spread, and the
            // original 100-1000x miss/hit bimodality that forced the
            // queue split never recurs.
            shadeHitQueue.push(ray);
            // The transport takes HIT rays only — a floor terminal is
            // shadeRays's, and it is also a rear-scene terminal the
            // dielectric never re-enters.
            if (this.optics && rayStatus === SURFACE_GPU_RAY_HIT) {
              transportQueue.push(ray);
            }
          } else {
            if (rayStatus === SURFACE_GPU_RAY_MISS) counts.miss++;
            else if (rayStatus === SURFACE_GPU_RAY_EXHAUSTED) {
              counts.exhausted++;
              exhaustedIndices.push(ray);
            }
            shadeFreeQueue.push(ray);
          }
        }
        // Steps grow only while the WHOLE active set fits a single slice
        // — small rasters (previews) climb toward 32 exactly like the
        // bench loop; big rasters stay at fine steps and let the slicing
        // do the bounding (same total work, bounded pieces, presents in
        // between). The test sizes at the pass target with the same
        // worst-rate cap the slices use, so the answer is the one the
        // sizing made.
        const sweptWhole =
          marchChunkFor(
            rayStepEmaUs,
            stepsThisPass,
            SURFACE_COMPUTE_PASS_TARGET_MS,
            marchWorstRayStepUs,
          ) >= active.length;
        // Every surviving ray consumed this sweep's steps; must land
        // BEFORE stepsThisPass may grow for the next sweep.
        sweepSteps += stepsThisPass;
        sweepSliced = 0;
        active = Uint32Array.from(next);
        if (marchStepsPin === null) {
          const paced = nextStepsPerPass(stepsThisPass, sweepPeakWorkMs);
          if (sweptWhole || paced < stepsThisPass) stepsThisPass = paced;
        }
        tr(
          `sweep done active=${active.length} hitQ=${shadeHitQueue.length} freeQ=${shadeFreeQueue.length} sweepSteps=${sweepSteps} stepsThisPass=${stepsThisPass}`,
        );
      }
      while (shadeHitQueue.length > 0 || shadeFreeQueue.length > 0) {
        if (performance.now() - wallStart > budgetMs) {
          // Marched-but-unshaded rays keep their seed pixels — the
          // documented truncation contract.
          if (!(await flushGroup())) return null;
          truncated = true;
          tr("budget truncated (shade)");
          break outer;
        }
        // Free rays (miss/exhausted) first, ALL OF THEM IN ONE DISPATCH —
        // and presents fill the backdrop before the hit grind starts.
        //
        // The free queue has no cost model to cap because there is no
        // cost to model: every exit the shade entry offers a non-HIT
        // status is the same two lines — evaluate the backdrop ramp at
        // this pixel's row, store it — so a free batch's GPU time is its
        // (tiny) memory traffic plus the per-submission wall, and the
        // wall is the whole of it at any batch size worth naming.
        // MEASURED at the flat 4096 this used to share with the hit
        // queue: 3.2 ms per dispatch, 2492 dispatches, 8.0 s of a 35 s
        // settle spent painting backdrop — ~307 submissions per
        // full-resolution frame times the 8 supersampling passes. Nothing
        // in that number is work.
        //
        // The i915 hangs behind the hit queue's slow-trust sizing do not
        // reach here: they were HIT batches sized in RAY units, where one
        // ray's probe evals can cost 100 ms. The only ceiling a free batch
        // has to meet is the device's own dispatch one.
        const isFree = shadeFreeQueue.length > 0;
        // The budget this batch is SIZED for, kept for the capacity
        // ladder below: the growth threshold has to be the number the
        // sizer aimed at, not a fixed constant.
        const hitBudgetMs =
          shadeHitBudgetUs(
            sizer.cost.interceptUs,
            SURFACE_COMPUTE_PASS_TARGET_MS,
            hitCeilingMs,
          ) / 1000;
        // The BAND ceiling: this frame's own worst measured per-eval march
        // rate prices the largest width an unmeasured expensive band can
        // still afford — the cliff argument
        // {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND} carries. Read per
        // batch: the march lane's worst updates as the frame's sweeps
        // measure, and the drain interleaves with them.
        const bandCap = shadeBandHitCap(marchWorstRayStepUs);
        // shadeHitsPin is unclamped at parse too, but it names a HIT
        // COUNT, not per-ray work, so the device's own maxDispatchRays
        // clamp on this batch already bounds it exactly like the free
        // queue's batch size — no separate cap needed, unlike
        // marchStepsPin ({@link SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP}).
        const batchSize = isFree
          ? Math.min(shadeFreeQueue.length, maxDispatchRays)
          : Math.min(
              this.lighting
                ? Math.min(
                    shadeHitsPin ?? Infinity,
                    surfaceComputeLightingRayBatch(
                      lightingSizer!.surfaceCost,
                      lightingSizer!.rayCap,
                    ),
                  )
                : (shadeHitsPin ??
                    shadeHitBatchSize(
                      sizer.cost,
                      Math.min(sizer.cap, bandCap),
                      hitCeilingMs,
                    )),
              maxDispatchRays,
            );
        // HOLD a partial hit batch for the next sweep's hits rather than
        // paying a whole dispatch's fixed cost for it. The intercept is
        // the same whether a dispatch carries 15 hits or 1000 — ~88 ms
        // measured on the boxfold pair, ~480 ms on mandelboxKifs — and a
        // sweep hands over its hits a few hundred at a time, so draining
        // to empty after every sweep spent a frame's fixed costs several
        // times over (MEASURED: 6 hit dispatches per settle frame where
        // the sizer had priced 2-3, every one of the extras a
        // queue-limited sliver).
        //
        // TWO BOUNDS keep it from becoming a stall. The march must still
        // be able to ADD to the queue — once the active list is empty
        // nothing more is coming, and the outer loop's own condition
        // means the queue always drains before the frame ends. And no hit
        // waits longer than one progressive-present interval: the screen
        // has to keep developing, which is the whole reason presents fire
        // between bounded pieces at all. Rays held over a budget cut keep
        // their seed pixels — uncovered backdrop in both the colour and
        // layer buffers, the composite-layer seed contract at the top of
        // runFrame — never a previous frame's shading.
        if (
          !isFree &&
          active.length > 0 &&
          shadeHitQueue.length < batchSize &&
          performance.now() - lastHitDispatch < progressMs
        ) {
          tr(
            `shade HOLD hitQ=${shadeHitQueue.length} want=${batchSize} active=${active.length}`,
          );
          break;
        }
        const batch = Uint32Array.from(
          (isFree ? shadeFreeQueue : shadeHitQueue).slice(0, batchSize),
        );
        if (!Number.isFinite(batchSize) || batch.length === 0) {
          tr(
            `ANOMALY shade isFree=${isFree} batchSize=${batchSize} len=${batch.length} cost=${sizer.cost.interceptUs}+n*${sizer.cost.marginalUs} cap=${sizer.cap}`,
          );
        }
        tr(
          `shade BEGIN isFree=${isFree} hitQ=${shadeHitQueue.length} freeQ=${shadeFreeQueue.length} batchSize=${batchSize} len=${batch.length} interceptUs=${sizer.cost.interceptUs.toFixed(0)} marginalUs=${sizer.cost.marginalUs.toFixed(1)} budgetMs=${hitBudgetMs.toFixed(0)} cap=${sizer.cap} bandCap=${bandCap}`,
        );
        if (!(await stageDispatch(batch.length, 0, batch))) return null;
        if (
          !(await queueDispatch(
            shadePipeline,
            buffers.shadeBindGroup,
            batch.length,
            {
              kind: "shade",
              free: isFree,
              hits: batch.length,
              wanted: batchSize,
              budgetMs: hitBudgetMs,
              litBudgetMs: lightingSizer
                ? surfaceComputeLightingBudgetMs(
                    lightingSizer.surfaceCost.interceptUs,
                  )
                : null,
            },
          ))
        ) {
          return null;
        }
        // The queues advance at SUBMIT time — a later batch in the same
        // group must not re-send rays this one already took — while every
        // model and ladder waits for the group's one measurement.
        if (isFree) shadeFreeQueue = shadeFreeQueue.slice(batch.length);
        else {
          shadeHitQueue = shadeHitQueue.slice(batch.length);
          lastHitDispatch = performance.now();
        }
        // Draining the queues closes the group: the outer loop is about
        // to march again (a different pipeline, a different tally lane),
        // and nothing more is coming to fill this fence.
        if (
          (shadeHitQueue.length === 0 && shadeFreeQueue.length === 0) ||
          groupClosed(groupLimitMs())
        ) {
          if (!(await flushGroup())) return null;
          if (!(await maybePresent())) return null;
        }
      }
      // The HOLD above breaks out with hits still queued and possibly a
      // group still open; the march is next, so close it here.
      if (!(await flushGroup())) return null;
    }

    // ---- The optical transport's replay lane (docs/surface-dielectric-
    // transport.md, "Resumption, scheduling and truthfulness") ----
    // The contract's GPU resumption shape: each pass dispatches the
    // still-pending rays and every pending sample re-traces FROM SCRATCH
    // at the halved theta; an accepted sample never reprocesses. Six
    // passes and a still-pending sample is final UNRESOLVED — the kernel
    // writes that itself on the last pass — and the frame's counts
    // disclose every terminal kind. One dispatch is one submission (the
    // watchdog's unit), completed and checked for cancellation independently,
    // including finite chunks at the same theta. This is not a fence-group
    // lane: the group machinery's measurement attribution is
    // keyed to the march/shade lanes, and a transport pass has no
    // sibling work to share a fence with.
    let transportResolved = 0;
    let transportLastResolved = 0;
    let transportLastUnresolved = 0;
    let transportUnresolved = 0;
    let transportInvalid = 0;
    // Hits whose slot resolves no optics (SKIPPED: shadeRays owns them) —
    // these pixels retain opaque shading. Counted in the frame's hit total.
    let transportSkipped = 0;
    const transportFailures = new Map<string, number>();
    const transportBatchMs: number[] = [];
    let transportPassesStarted = 0;
    let transportContinuationChunks = 0;
    let transportTailCut: "budget" | "yielded" | undefined;
    // A joint frame's earlier samples queue their glass rays for the last
    // sample's pool, as global rays over the arenas.
    if (deferTransport)
      for (const ray of transportQueue)
        joint.words.push(
          sphereInversionPoolWord(sampleIndex * jointStride + ray, 0, false),
        );
    if (
      this.optics &&
      transportPipeline !== null &&
      !deferTransport &&
      (transportQueue.length > 0 || (joint?.words.length ?? 0) > 0) &&
      buffers.transportStatus !== undefined &&
      buffers.stagingTransportStatus !== undefined
    ) {
      const transportBuffers = {
        status: buffers.transportStatus,
        stagingStatus: buffers.stagingTransportStatus,
      };
      // Its OWN two-term model: a transport ray's cost is nothing like a
      // shade hit's, and sharing a sizer would let the two lanes' shapes
      // fight. Starts zeroed like the shade sizer does, and — like it — at
      // ONE WORKGROUP of capacity, climbing the shade lane's own ladder
      // against the transport ceiling: an empty model asks for everything,
      // so a cap started at the maximum made the "pilot" a 4,096-ray
      // dispatch, which on the 600-cell glass subject ran 2.05 s and lost
      // the device on its first submission (AMD, 2026-09-23).
      const transportSizer: ShadeSizerState = {
        cost: initialShadeHitCost(),
        cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
      };
      let pending = transportQueue;
      let transportPass = 0;
      if (this.transportAdaptiveSchedule) {
        // THE REFILL POOL (the sphere-inversion lane's adaptive schedule,
        // `finite-transport-work.ts`'s slot word): a fixed batch ran chunk
        // after chunk until its slowest trace finished and every pass
        // waited for its slowest ray, so one serial ~1 s trace trailed
        // every batch and every pass. Here a slot that finishes takes the
        // next queued ray at once, and a ray whose trace came back PENDING
        // re-enters the queue at its next replay pass, so those traces run
        // BESIDE the rest of the frame and the only drain is the frame's
        // own end. A ray's arithmetic is its own at every schedule, so no
        // pixel moves. Every chunk is still one submission, sized as the
        // fixed batches were: its width by the lane's two-term model on
        // base-quantum chunks, its quantum by the ladder under its
        // per-width cap.
        const base = this.transportChunkPaths;
        const guardChunks = Math.ceil(this.transportMaxProcessed / base) + 1;
        const work = buffers.transportWork;
        if (!work)
          throw new Error("Surface compute: transport pool buffers missing");
        const transportLogIndex = buffers.transportLogIndex;
        const logOn = this.transportLogOn && transportLogIndex !== undefined;
        const capacity = Math.min(
          rays,
          SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
          maxDispatchRays,
        );
        const queue: number[] = [
          ...(joint?.words ?? []),
          ...transportQueue.map((ray) =>
            sphereInversionPoolWord(sampleIndex * jointStride + ray, 0, false),
          ),
        ];
        // The rays still owed a pool slot or running in one, over every
        // sample of a joint frame: its progress counts them all.
        const poolRays = (joint?.slots ?? 1) * rays;
        if (joint) {
          const opticsMaps = this.opticsMapsBuf;
          if (!opticsMaps)
            throw new Error(
              "Surface compute: joint pool lost its optics lanes",
            );
          const jitters = new Float32Array(
            SPHERE_INVERSION_JOINT_SAMPLES_MAX * 4,
          );
          joint.jitters.forEach(([x, y], i) => {
            jitters[i * 4] = x;
            jitters[i * 4 + 1] = y;
          });
          device.queue.writeBuffer(
            opticsMaps,
            opticsMaps.size - jitters.byteLength,
            jitters,
          );
          stagedBytes += jitters.byteLength;
        }
        const tallyOf = (word: number): JointTransportTally | undefined => {
          if (!joint) return undefined;
          const sample = Math.floor(
            (word & SPHERE_INVERSION_POOL_RAY_MASK) / jointStride,
          );
          return sample === sampleIndex ? undefined : joint.tallies[sample];
        };
        let queueHead = 0;
        const slotWord: number[] = [];
        const slotLive: boolean[] = [];
        const slotChunks: number[] = [];
        // A pinned slot's next pass re-dispatches FRESH: the flag must
        // survive to the words loop, so it is pool state, not a refill
        // local (a refill re-arms it beside slotChunks's reset).
        const slotFresh: boolean[] = [];
        // THE SPECULATIVE REPLAY PASSES (finite-transport-work.ts's SPEC
        // bit). A pending ray re-traces from scratch, so in order its passes
        // cost their SUM, and the few rays that go pending are a frame's
        // longest traces: its critical path (the cost sheet's critical-path
        // line: 24 of 2,137 glass hits, worst 119,747 evaluations in order
        // against 52,262 side by side). So a pixel that went pending in the
        // session's last pool at this raster has its later passes, up to the
        // deepest it reached, queued right beside its pass 0, and they run
        // together from the start. A speculative trace writes nothing: it
        // stores its result in its slot, however early it finishes (a later
        // pass can FAIL before its predecessor finishes — its stack fills
        // sooner, or a path only it keeps is refused — which the real
        // driver showed; only a success needs the whole superset). It is
        // HELD until its predecessor's outcome: pending promotes it to the
        // ray's real pass (a finished one commits its stored result on the
        // next dispatch, a running one writes when it finishes); anything
        // final kills it, unwritten. A pass's arithmetic is its own, so the
        // ray ends exactly as in order. Keys are the plain pool word of
        // (ray, pass).
        const speculate =
          !surfaceComputeSiSpecOffPin &&
          frameBuffers.states.size / SURFACE_COMPUTE_RAY_STATE_BYTES <=
            SPHERE_INVERSION_POOL_RAY_MASK;
        const slotSpec: boolean[] = [];
        /** Per ray, its outstanding speculative passes, ascending. */
        const specPasses = new Map<number, number[]>();
        /** Speculative keys waiting in the queue; cancelled keys to skip. */
        const queuedSpec = new Set<number>();
        const cancelled = new Set<number>();
        /** Running speculative keys by slot. */
        const specSlotOf = new Map<number, number>();
        /** Speculative traces that finished, held for their predecessor. */
        const heldSpec = new Set<number>();
        /** Promoted finished traces whose next dispatch commits them. */
        const committing = new Set<number>();
        /** This pool's own record for the next one: per pixel that went
         * pending, the deepest pass it reached. */
        const pendingPixels = new Map<number, number>();
        /** Rays whose passes the prediction seeded: its depth is their
         * evidence, so they never chain (SPEC_AHEAD's doc). */
        const predictedRays = new Set<number>();
        let specLaunched = 0;
        let specPromoted = 0;
        let specKilled = 0;
        const keyRay = (key: number) => key & SPHERE_INVERSION_POOL_RAY_MASK;
        // THE PENDING CHAIN'S REPLAY LOG (transportLogOn): the log rides
        // the SLOT — a pass writes its region there and its pinned
        // successor consumes it — so the pool assigns log slots to pool
        // slots and keeps the assignment until the ray finals. The arming
        // rule is the TAIL: the queue drains while the frame's long
        // traces are still live, and those are the chains the log exists
        // for. A slot the free list cannot arm traces exactly as today.
        const logFree: number[] = [];
        const slotLog: (number | undefined)[] = new Array<number | undefined>(
          capacity,
        );
        const logIndexMirror = new Uint32Array(
          transportLogIndex ? transportLogIndex.size / 4 : 0,
        );
        let logDirtyFrom = -1;
        let logDirtyTo = -1;
        let armedDrain = false;
        const logMarkDirty = (slot: number): void => {
          if (logDirtyFrom < 0 || slot < logDirtyFrom) logDirtyFrom = slot;
          if (logDirtyFrom < 0 || slot > logDirtyTo) logDirtyTo = slot;
        };
        const logFlush = (): void => {
          if (
            !transportLogIndex ||
            logDirtyFrom < 0 ||
            logDirtyTo < logDirtyFrom
          )
            return;
          device.queue.writeBuffer(
            transportLogIndex,
            logDirtyFrom * 4,
            logIndexMirror.buffer,
            logDirtyFrom * 4,
            (logDirtyTo - logDirtyFrom + 1) * 4,
          );
          logDirtyFrom = -1;
          logDirtyTo = -1;
        };
        const logArm = (slot: number): void => {
          if (!transportLogIndex || slotLog[slot] !== undefined) return;
          if (logFree.length === 0) return;
          const log = logFree.pop() as number;
          slotLog[slot] = log;
          logIndexMirror[slot] = log;
          logMarkDirty(slot);
        };
        const logRelease = (slot: number): void => {
          const log = slotLog[slot];
          if (log === undefined) return;
          slotLog[slot] = undefined;
          logFree.push(log);
          logIndexMirror[slot] = 0xffffffff;
          logMarkDirty(slot);
        };
        const killSpecs = (ray: number): void => {
          for (const pass of specPasses.get(ray) ?? []) {
            const k = sphereInversionPoolWord(ray, pass, false);
            specKilled++;
            if (queuedSpec.delete(k)) {
              cancelled.add(k);
              continue;
            }
            const s = specSlotOf.get(k);
            if (s === undefined) continue;
            specSlotOf.delete(k);
            heldSpec.delete(k);
            // Parked on a word the kernel's bounds guard refuses without
            // touching any ray, until the refill takes the slot.
            slotLive[s] = false;
            slotSpec[s] = false;
            slotWord[s] = SPHERE_INVERSION_POOL_RAY_MASK;
            logRelease(s);
          }
          specPasses.delete(ray);
        };
        // Seed the prediction: every predicted ray's later passes follow its
        // pass 0 in the queue. Only at the raster it was recorded at, and
        // never where nothing went pending (a 4D starter never does), since
        // every chunk waits for its slowest lane and a speculated lane
        // slows each real ray it runs beside (measured: speculating every
        // long runner took the 4D preview 0.57 -> 0.91 s).
        const prediction =
          speculate &&
          this.transportPendingPrediction?.stable === true &&
          this.transportPendingPrediction.width === width &&
          this.transportPendingPrediction.height === height
            ? this.transportPendingPrediction.passes
            : null;
        if (prediction && prediction.size > 0) {
          for (const word of queue.splice(0)) {
            queue.push(word);
            const ray = keyRay(word);
            const upto = Math.min(
              prediction.get(jointStride > 0 ? ray % jointStride : ray) ?? 0,
              DIELECTRIC_REPLAY_PASSES - 1,
            );
            if (upto < 1) continue;
            predictedRays.add(ray);
            const specs: number[] = [];
            for (let pass = 1; pass <= upto; pass++) {
              const k = sphereInversionPoolWord(ray, pass, false);
              queue.push(k);
              queuedSpec.add(k);
              specs.push(pass);
              specLaunched++;
            }
            specPasses.set(ray, specs);
          }
        }
        const generation = ++this.transportGeneration;
        if (generation > 0xffffffff)
          throw new Error(
            "Surface compute: finite continuation generation exhausted",
          );
        let quantum = base;
        let quantumCap = base;
        let maxPass = 0;
        let poolChunks = 0;
        transportPassesStarted = 1;
        if (transportLogIndex) {
          // Every pool slot starts UNARMED (the kernel recomputes whole),
          // and the log slots are all free. One write per pool run: the
          // mirror is the source of truth the flush keeps current.
          logIndexMirror.fill(0xffffffff);
          for (let i = 0; i < SPHERE_INVERSION_TRANSPORT_LOG_SLOTS; i++)
            logFree.push(i);
          device.queue.writeBuffer(
            transportLogIndex,
            0,
            logIndexMirror.buffer,
            0,
            logIndexMirror.byteLength,
          );
          logDirtyFrom = -1;
          logDirtyTo = -1;
        }
        for (;;) {
          if (token !== this.frameToken || this.isLost || this.destroyed)
            return null;
          if (performance.now() - wallStart > budgetMs) {
            truncated = true;
            // Every ray already had its slot: what the budget cut was the
            // pool's serial tail, whose length no raster changes.
            const tail =
              queue.length - queueHead - queuedSpec.size - cancelled.size === 0;
            if (tail) transportTailCut = "budget";
            tr(`budget truncated (transport pool) tail=${tail}`);
            break;
          }
          if (
            opts.endTail &&
            queue.length - queueHead - queuedSpec.size - cancelled.size === 0 &&
            opts.endTail()
          ) {
            truncated = true;
            transportTailCut = "yielded";
            tr("tail yielded (transport pool)");
            break;
          }
          // Refill up to the width the model asks for; a slot past it
          // drains without a successor.
          const wanted = Math.min(
            transportBatchSize(transportSizer.cost, transportSizer.cap),
            capacity,
          );
          const queueEmpty =
            queue.length - queueHead - queuedSpec.size - cancelled.size === 0;
          if (logOn && !armedDrain && queueEmpty) {
            // THE DRAIN ARM: the queue's real work is gone while live
            // slots still trace — the tail, whose chains are the frame's
            // end. Arm every live slot now; a pass armed mid-flight
            // latches its log's base ordinal at its next chunk, and the
            // pre-arm pops recompute (the header's base is the design).
            armedDrain = true;
            for (let i = 0; i < capacity; i++) {
              if (slotLive[i]) logArm(i);
            }
          }
          for (let i = 0; i < wanted && queueHead < queue.length; i++) {
            if (slotLive[i]) continue;
            let next = queue[queueHead++];
            while (cancelled.delete(next)) {
              if (queueHead >= queue.length) {
                next = -1;
                break;
              }
              next = queue[queueHead++];
            }
            if (next < 0) break;
            slotWord[i] = next;
            slotLive[i] = true;
            slotChunks[i] = 0;
            slotFresh[i] = true;
            slotSpec[i] = queuedSpec.delete(next);
            if (slotSpec[i]) specSlotOf.set(next, i);
            if (logOn && armedDrain) logArm(i);
          }
          const width = slotLive.lastIndexOf(true) + 1;
          if (width === 0) break;
          let live = 0;
          const words = new Uint32Array(width);
          for (let i = 0; i < width; i++) {
            // A drained slot inside the width is re-dispatched on its old
            // word: the kernel keeps its final status and returns.
            const word = slotSpec[i]
              ? (slotWord[i] | SPHERE_INVERSION_POOL_SPEC_BIT) >>> 0
              : slotWord[i];
            words[i] = slotFresh[i]
              ? (word | SPHERE_INVERSION_POOL_FRESH_BIT) >>> 0
              : word;
            slotFresh[i] = false;
            if (slotLive[i]) live++;
          }
          logFlush();
          if (!(await stageDispatch(width, 0, words))) return null;
          const header = new Uint32Array([
            0,
            0,
            generation,
            width,
            quantum,
            0,
            0,
            0,
          ]);
          header[SPHERE_INVERSION_JOINT_STRIDE_OFFSET / 4] = jointStride;
          stage(work, header);
          const { t0 } = submitDispatch(
            transportPipeline,
            joint
              ? (frameBuffers.jointShadeBindGroup ?? buffers.shadeBindGroup)
              : buffers.shadeBindGroup,
            width,
            {
              src: transportBuffers.status,
              dst: transportBuffers.stagingStatus,
              dstOffset: 0,
            },
          );
          // The status copy rides the chunk's own submission, so its map
          // completion fences the chunk and every staged write before it.
          const statusCopy = new Uint32Array(
            await this.drainStaging(transportBuffers.stagingStatus, width * 4),
          );
          if (token !== this.frameToken || this.isLost || this.destroyed)
            return null;
          stagedBytes = 0;
          const wallMs = performance.now() - t0;
          transportBatchMs.push(wallMs);
          const workMs = Math.max(0, wallMs - (this.fenceMs ?? 0));
          let running = 0;
          // Which slots ran SPECULATIVE in this chunk, and which of those
          // finished: every one is known before any real slot resolves, so
          // a promotion sees a same-chunk finish whatever the slot order.
          const wasSpec = slotSpec.slice(0, width);
          for (let i = 0; i < width; i++)
            if (
              slotLive[i] &&
              wasSpec[i] &&
              (statusCopy[i] & 0xff) !== FINITE_TRANSPORT_RUNNING
            )
              heldSpec.add(slotWord[i]);
          for (let i = 0; i < width; i++) {
            if (!slotLive[i]) continue;
            const packedStatus = statusCopy[i];
            const st = packedStatus & 0xff;
            if (st === FINITE_TRANSPORT_RUNNING) {
              running++;
              if (++slotChunks[i] > guardChunks)
                throw new Error(
                  "Surface compute: transport continuation did not terminate",
                );
              continue;
            }
            // Finished speculatively, nothing written: held above, decided
            // by its predecessor.
            if (wasSpec[i]) continue;
            committing.delete(slotWord[i]);
            slotLive[i] = false;
            // A joint pool's other samples tally into their own records.
            const other = tallyOf(slotWord[i]);
            if (other)
              other.passes = Math.max(
                other.passes,
                ((slotWord[i] >>> SPHERE_INVERSION_POOL_RAY_BITS) &
                  SPHERE_INVERSION_POOL_PASS_MASK) +
                  1,
              );
            if (st === SURFACE_GPU_TRANSPORT_PENDING) {
              const pass =
                (slotWord[i] >>> SPHERE_INVERSION_POOL_RAY_BITS) &
                SPHERE_INVERSION_POOL_PASS_MASK;
              if (pass + 1 >= DIELECTRIC_REPLAY_PASSES)
                throw new Error(
                  "Surface compute: a transport trace stayed pending past the last replay pass",
                );
              const ray = keyRay(slotWord[i]);
              const pixel = jointStride > 0 ? ray % jointStride : ray;
              pendingPixels.set(
                pixel,
                Math.max(pendingPixels.get(pixel) ?? 0, pass + 1),
              );
              const nextKey = sphereInversionPoolWord(ray, pass + 1, false);
              const specs = specPasses.get(ray);
              if (specs?.[0] === pass + 1) {
                // The next pass is already speculated: it becomes real.
                specs.shift();
                if (specs.length === 0) specPasses.delete(ray);
                specPromoted++;
                if (!queuedSpec.delete(nextKey)) {
                  const s = specSlotOf.get(nextKey);
                  if (s === undefined)
                    throw new Error(
                      "Surface compute: a speculative pass lost its slot",
                    );
                  specSlotOf.delete(nextKey);
                  slotSpec[s] = false;
                  if (heldSpec.delete(nextKey)) committing.add(nextKey);
                } else if (logOn) {
                  // The speculated pass never got a slot: it becomes real
                  // HERE, in the slot that just traced its predecessor,
                  // so its consumption reads this slot's own log.
                  const qi = queue.indexOf(nextKey, queueHead);
                  if (qi >= 0) queue.splice(qi, 1);
                  slotLive[i] = true;
                  slotWord[i] = nextKey;
                  slotSpec[i] = false;
                  slotFresh[i] = true;
                  slotChunks[i] = 0;
                  logArm(i);
                }
              } else if (logOn) {
                // THE CHAIN'S SLOT: the ray's next real pass takes the
                // slot that just traced its predecessor — the log rides
                // the slot, and the chain starts without a FIFO wait.
                slotLive[i] = true;
                slotWord[i] = nextKey;
                slotSpec[i] = false;
                slotFresh[i] = true;
                slotChunks[i] = 0;
                logArm(i);
              } else {
                queue.push(nextKey);
              }
              // Keep SPEC_AHEAD passes speculated beyond the real one: the
              // ray's own pending outcome is the evidence (the constant's
              // doc), so a cold frame's pending rays run their later passes
              // side by side too.
              if (speculate && !predictedRays.has(ray)) {
                const ahead = specPasses.get(ray) ?? [];
                const lastPass =
                  ahead.length > 0 ? ahead[ahead.length - 1] : pass + 1;
                for (
                  let p = lastPass + 1;
                  p <= pass + 1 + SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD &&
                  p < DIELECTRIC_REPLAY_PASSES;
                  p++
                ) {
                  const k = sphereInversionPoolWord(ray, p, false);
                  queue.push(k);
                  queuedSpec.add(k);
                  ahead.push(p);
                  specLaunched++;
                }
                if (ahead.length > 0) specPasses.set(ray, ahead);
              }
              if (other) other.passes = Math.max(other.passes, pass + 2);
              else maxPass = Math.max(maxPass, pass + 1);
            } else if (
              st === SURFACE_GPU_TRANSPORT_COMPLETE ||
              st === SURFACE_GPU_TRANSPORT_RESIDUAL
            ) {
              if (other) other.resolved++;
              else transportResolved++;
            } else if (st === SURFACE_GPU_TRANSPORT_UNRESOLVED) {
              if (other) other.unresolved++;
              else transportUnresolved++;
              const failure = (packedStatus >>> 8) & 0xff;
              const reason = (packedStatus >>> 16) & 0xff;
              const key = `f${failure}/r${reason}`;
              const failures = other ? other.failures : transportFailures;
              failures.set(key, (failures.get(key) ?? 0) + 1);
            } else if (st === SURFACE_GPU_TRANSPORT_INVALID) {
              if (other) other.invalid++;
              else transportInvalid++;
            } else if (st === SURFACE_GPU_TRANSPORT_SKIPPED) {
              if (!other) transportSkipped++;
            } else {
              throw new Error(
                "Surface compute: unknown chunked transport status",
              );
            }
            // SKIPPED: a classic slot — shadeRays owns the pixel.
            // Anything but pending is the ray's last word: its speculative
            // successors die unwritten, and the slot's log assignment
            // returns to the free list.
            if (st !== SURFACE_GPU_TRANSPORT_PENDING) {
              killSpecs(keyRay(slotWord[i]));
              logRelease(i);
            }
          }
          logFlush();
          if (running > 0) transportContinuationChunks++;
          transportPassesStarted = maxPass + 1;
          const firstPoolChunk = poolChunks === 0;
          poolChunks++;
          // The width model and its capacity ladder price the base-quantum
          // chunks, the ones whose cost the width governs. A full-width one
          // re-caps the quantum ladder (transportQuantumCap's doc), and so
          // does the pool's first chunk, the widest a frame whose every
          // ray fits in it will ever dispatch.
          if (quantum === base) {
            transportSizer.cost = nextShadeHitCost(
              transportSizer.cost,
              live,
              workMs * 1000,
            );
            const grown = nextShadeBatchSize(
              transportSizer.cap,
              workMs,
              SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
              SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
            );
            transportSizer.cap =
              live < wanted ? Math.min(transportSizer.cap, grown) : grown;
            if (live >= wanted || firstPoolChunk)
              quantumCap = transportQuantumCap(
                base,
                workMs,
                this.transportMaxProcessed,
              );
          }
          // WIDTH BEFORE DEPTH: the quantum grows only while the pool
          // cannot widen — its queue drained, or its width at capacity.
          // A grown quantum starves the width ladder of the base-quantum
          // chunks it learns from (measured: the pool pinned at 256 rays,
          // a few waves on a 96-CU card, and the 3D settle doubled).
          const chunkQuantum = quantum;
          // Speculative entries are not work the width holds back: counted,
          // they pinned the quantum at the base through a tail of few lanes
          // (measured: the 4D preview 0.57 -> 0.96 s at 32-path chunks).
          const widthLimited =
            queue.length - queueHead - queuedSpec.size - cancelled.size > 0 &&
            Math.min(
              transportBatchSize(transportSizer.cost, transportSizer.cap),
              capacity,
            ) < capacity;
          quantum = widthLimited
            ? base
            : nextTransportQuantum(quantum, base, workMs, quantumCap);
          tr(
            `transport pool width=${width} wanted=${wanted} live=${live} queued=${queue.length - queueHead} running=${running} wallMs=${wallMs.toFixed(1)} workMs=${workMs.toFixed(1)} quantum=${chunkQuantum} maxPass=${maxPass} spec=${specLaunched}/${specPromoted}/${specKilled} cost=${transportSizer.cost.interceptUs.toFixed(0)}+n*${transportSizer.cost.marginalUs.toFixed(1)}us`,
          );
          transportLastResolved = transportResolved;
          transportLastUnresolved = transportUnresolved;
          if (
            !(await maybePresent(
              poolRays -
                (queue.length - queueHead - queuedSpec.size - cancelled.size) -
                (slotLive.filter(Boolean).length - specSlotOf.size),
              joint ? joint.onProgress : opts.onProgress,
              poolRays,
            ))
          )
            return null;
        }
        // A budget-truncated pool records too: what went pending is true
        // whatever did not finish, so its evidence merges into the last
        // pool's at this raster rather than replacing it.
        // The prediction is kept only while it keeps coming true: a view
        // that moves shifts which pixels go pending, and a wrong guess is a
        // slow lane beside real ones. A first record at a raster is trusted
        // once.
        const last = this.transportPendingPrediction;
        const sameRaster = last?.width === width && last.height === height;
        let stable = true;
        if (sameRaster && last.passes.size > 0) {
          let cameTrue = 0;
          for (const pixel of last.passes.keys())
            if (pendingPixels.has(pixel)) cameTrue++;
          stable =
            cameTrue >=
            SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP * last.passes.size;
        }
        if (truncated && sameRaster)
          for (const [pixel, pass] of last.passes)
            pendingPixels.set(
              pixel,
              Math.max(pendingPixels.get(pixel) ?? 0, pass),
            );
        this.transportPendingPrediction = {
          width,
          height,
          passes: pendingPixels,
          stable,
        };
        // Rays still queued or running were truncated mid-schedule: they
        // keep their seed pixels, as the fixed batches' own truncation.
        pending = [];
      }
      transportLane: while (
        pending.length > 0 &&
        transportPass < DIELECTRIC_REPLAY_PASSES
      ) {
        if (token !== this.frameToken || this.isLost || this.destroyed) {
          return null;
        }
        if (performance.now() - wallStart > budgetMs) {
          truncated = true;
          tr("budget truncated (transport)");
          break;
        }
        transportPassesStarted++;
        // The pass word is the one per-pass quantity: re-pack the SAME
        // uniform the frame staged (240/256 B against a full pass of
        // traces).
        stage(
          this.shadeBuf,
          packSurfaceGpuShade({
            ...shadeParamsBase,
            transport: [transportPass, DIELECTRIC_REPLAY_PASSES],
          }),
        );
        const nextPending: number[] = [];
        for (let offset = 0; offset < pending.length;) {
          if (token !== this.frameToken || this.isLost || this.destroyed) {
            return null;
          }
          if (performance.now() - wallStart > budgetMs) {
            truncated = true;
            tr("budget truncated (transport batch)");
            break transportLane;
          }
          const wanted = transportBatchSize(
            transportSizer.cost,
            transportSizer.cap,
          );
          const batch = Math.min(
            wanted,
            pending.length - offset,
            maxDispatchRays,
          );
          // The sphere-inversion kernel reads the pool's slot word (ray,
          // pass, fresh bit); a fixed batch starts every slot through the
          // header's initialize and carries the batch-wide pass.
          const slice = Uint32Array.from(
            pending.slice(offset, offset + batch),
            this.transportChunkBackend === "sphereInversion"
              ? (ray) => sphereInversionPoolWord(ray, transportPass, false)
              : (ray) => ray,
          );
          if (!(await stageDispatch(slice.length, 0, slice))) return null;
          const work = buffers.transportWork;
          const runningReadback = buffers.stagingTransportRunning;
          if (this.transportChunkPaths > 0 && (!work || !runningReadback))
            throw new Error(
              "Surface compute: transport continuation buffers missing",
            );
          let generation = 0;
          if (work) {
            generation = ++this.transportGeneration;
            if (generation > 0xffffffff)
              throw new Error(
                "Surface compute: finite continuation generation exhausted",
              );
          }
          let chunk = 0;
          let running = slice.length;
          let worstChunkWorkMs = 0;
          const quantum = this.transportChunkPaths;
          // Hold this exact list and slot mapping until the replay completes.
          // A paused trace resumes at the SAME theta; only the outer PENDING
          // queue starts a new trace at the next replay threshold.
          do {
            if (token !== this.frameToken || this.isLost || this.destroyed)
              return null;
            if (performance.now() - wallStart > budgetMs) {
              truncated = true;
              tr("budget truncated (transport chunk)");
              break transportLane;
            }
            if (work) {
              // Every invocation either finishes or advances the bounded
              // processed-path counter. One extra chunk reaches a guard at
              // the exact cap. Refuse a broken continuation that never drains.
              if (
                chunk >=
                Math.ceil(
                  this.transportMaxProcessed / this.transportChunkPaths,
                ) +
                  1
              )
                throw new Error(
                  "Surface compute: transport continuation did not terminate",
                );
              stage(
                work,
                new Uint32Array([
                  chunk === 0 ? 1 : 0,
                  0,
                  generation,
                  slice.length,
                  quantum,
                  0,
                  0,
                  0,
                ]),
              );
            }
            const { t0 } = submitDispatch(
              transportPipeline,
              buffers.shadeBindGroup,
              slice.length,
              {
                src: transportBuffers.status,
                dst: transportBuffers.stagingStatus,
                dstOffset: offset * 4,
                ...(work && runningReadback
                  ? { running: { src: work, dst: runningReadback } }
                  : {}),
              },
            );
            const previousRunning = running;
            running = 0;
            if (runningReadback) {
              // This copy follows the dispatch and status copy in the SAME
              // submission. Its map completion fences the whole chunk and
              // all prior staged writes, without a redundant queue fence.
              const counter = new Uint32Array(
                await this.drainStaging(runningReadback, 4),
              );
              if (token !== this.frameToken || this.isLost || this.destroyed)
                return null;
              if (counter.length !== 1 || counter[0] > previousRunning)
                throw new Error(
                  "Surface compute: invalid transport continuation running count",
                );
              running = counter[0];
              if (running > 0) transportContinuationChunks++;
            } else {
              await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
              if (token !== this.frameToken || this.isLost || this.destroyed)
                return null;
            }
            stagedBytes = 0;
            // Finite timing includes the completing map, not merely submit
            // or a preceding fence. Keep one observation per real chunk.
            const wallMs = performance.now() - t0;
            transportBatchMs.push(wallMs);
            const workMs = Math.max(0, wallMs - (this.fenceMs ?? 0));
            worstChunkWorkMs = Math.max(worstChunkWorkMs, workMs);
            if (running === 0) {
              // Price the batch by its largest individual submission.
              transportSizer.cost = nextShadeHitCost(
                transportSizer.cost,
                slice.length,
                worstChunkWorkMs * 1000,
              );
              // The capacity ladder, judged against the transport ceiling.
              // A queue-limited batch may shrink it but never grow it (the
              // shade lane's probe-width rule).
              const grown = nextShadeBatchSize(
                transportSizer.cap,
                worstChunkWorkMs,
                SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
              );
              transportSizer.cap =
                slice.length < wanted
                  ? Math.min(transportSizer.cap, grown)
                  : grown;
            }
            tr(
              `transport pass=${transportPass} batch=${slice.length} wallMs=${wallMs.toFixed(1)} workMs=${workMs.toFixed(1)} cost=${transportSizer.cost.interceptUs.toFixed(0)}+n*${transportSizer.cost.marginalUs.toFixed(1)}us` +
                (work
                  ? ` chunk=${chunk} running=${running} quantum=${quantum}`
                  : ""),
            );
            chunk++;
          } while (running > 0);
          offset += batch;
        }
        // One readback per PASS (not per batch): every batch's copy
        // landed at its own slot window.
        const statusCopy = new Uint32Array(
          await this.drainStaging(
            transportBuffers.stagingStatus,
            pending.length * 4,
          ),
        );
        if (token !== this.frameToken || this.isLost || this.destroyed) {
          return null;
        }
        for (let slot = 0; slot < pending.length; slot++) {
          const packedStatus = statusCopy[slot];
          const s = packedStatus & 0xff;
          if (this.transportChunkPaths > 0 && s === FINITE_TRANSPORT_RUNNING)
            throw new Error(
              "Surface compute: running transport trace escaped its batch",
            );
          if (s === SURFACE_GPU_TRANSPORT_PENDING) {
            nextPending.push(pending[slot]);
          } else if (
            s === SURFACE_GPU_TRANSPORT_COMPLETE ||
            s === SURFACE_GPU_TRANSPORT_RESIDUAL
          ) {
            transportResolved++;
          } else if (s === SURFACE_GPU_TRANSPORT_UNRESOLVED) {
            transportUnresolved++;
            const failure = (packedStatus >>> 8) & 0xff;
            const reason = (packedStatus >>> 16) & 0xff;
            const key = `f${failure}/r${reason}`;
            transportFailures.set(key, (transportFailures.get(key) ?? 0) + 1);
          } else if (s === SURFACE_GPU_TRANSPORT_INVALID) {
            transportInvalid++;
          } else if (s === SURFACE_GPU_TRANSPORT_SKIPPED) {
            transportSkipped++;
          } else if (this.transportChunkPaths > 0) {
            throw new Error(
              "Surface compute: unknown chunked transport status",
            );
          }
          // SKIPPED: a classic slot — shadeRays owns the pixel; not
          // transport work to count or re-dispatch.
        }
        // Accepted and unresolved rays leave the pending queue exactly once.
        // These cumulative terminal counts are the final frame partition.
        transportLastResolved = transportResolved;
        transportLastUnresolved = transportUnresolved;
        if (!(await maybePresent(rays - pending.length))) return null;
        pending = nextPending;
        transportPass++;
      }
      // Rays still PENDING here were truncated mid-schedule: they keep
      // their seed pixels under the documented truncation contract, and
      // `truncated` above discloses the incompleteness. The full
      // schedule's own exit classifies every ray — the kernel's last-pass
      // write leaves no PENDING status behind.
    }

    if (this.optics && transportPipeline !== null && !deferTransport) {
      // The transport lane's own per-frame tally — the failure-mode
      // diagnostic the field-qualification work reads (resolved /
      // unresolved / invalid split the black-pixel question three ways:
      // budget exhaustion, refused queries, and NaN paths respectively).
      tr(
        `transport done final resolved=${transportLastResolved} unresolved=${transportLastUnresolved} (cumulative resolved=${transportResolved} unresolved=${transportUnresolved} invalid=${transportInvalid}) passes=${transportPassesStarted} skipped=${transportSkipped}`,
      );
    }

    if (transportFailures.size > 0) {
      tr(
        `transport failures ${[...transportFailures].map(([key, count]) => `${key}=${count}`).join(" ")}`,
      );
    }
    if (joint && !deferTransport) {
      // The joint pool finished every earlier sample too. Their tallies
      // are tagged with the sample they belong to, so a reader of the feed
      // files each under that sample's own frame (surface-transport-trace.mjs).
      for (let k = 0; k < joint.slots; k++) {
        if (k === sampleIndex) continue;
        const t = joint.tallies[k];
        tr(
          `transport done final sample=${k} resolved=${t.resolved} unresolved=${t.unresolved} (cumulative resolved=${t.resolved} unresolved=${t.unresolved} invalid=${t.invalid}) passes=${t.passes}`,
        );
        if (t.failures.size > 0)
          tr(
            `transport failures sample=${k} ${[...t.failures].map(([key, count]) => `${key}=${count}`).join(" ")}`,
          );
      }
    }

    let rawTransportState: Uint32Array | undefined;
    if (opts.transportReadback && buffers.transportState && !truncated) {
      if (token !== this.frameToken || this.isLost || this.destroyed)
        return null;
      const bytes = rays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES;
      const staging = device.createBuffer({
        label: "transport diagnostic readback",
        size: bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(
          buffers.transportState,
          0,
          staging,
          0,
          bytes,
        );
        device.queue.submit([encoder.finish()]);
        rawTransportState = new Uint32Array(
          await this.drainStaging(staging, bytes),
        );
        if (token !== this.frameToken || this.isLost || this.destroyed)
          return null;
      } finally {
        staging.destroy();
      }
    }

    if (deferTransport) {
      // The joint pool has not run yet: renderFrame reads this sample's
      // arena, and its tally, once the last sample's pool finishes.
      counts.active =
        rays - counts.hit - counts.miss - counts.exhausted - counts.plane;
      // Its march is done; its transport tally arrives, tagged, with the
      // last sample's pool.
      tr("transport deferred (joint pool)");
      tr(
        `frame done passes=${passes} fences=${fences} truncated=${truncated} hit=${counts.hit} miss=${counts.miss} exhausted=${counts.exhausted} active=${counts.active} plane=${counts.plane}`,
      );
      return {
        pixels: new Uint8Array(0),
        layers: new Uint8Array(0),
        deferred: true,
        width,
        height,
        wallMs: performance.now() - wallStart,
        gpuMs,
        marchMs: marchGpuMs,
        shadeMs: shadeGpuMs,
        passes,
        truncated,
        counts,
        exhaustedIndices,
        transport: {
          resolved: 0,
          unresolved: 0,
          invalid: 0,
          passes: 0,
          batchMs: [],
          continuationChunks: 0,
        },
      };
    }
    tr("final readback BEGIN");
    const [pixelBytes, layerBytes] = await this.readbackFrame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      colorBytes,
      sampleIndex * jointStride,
    );
    const light = this.lighting ? new Float32Array(pixelBytes) : undefined;
    const pixels = !light
      ? new Uint8Array(pixelBytes)
      : opts.lightOnly
        ? NO_PIXELS
        : encodeSurfaceComputeHdr(light);
    const layers = new Uint8Array(layerBytes);
    if (token !== this.frameToken || this.isLost || this.destroyed) return null;
    // The tally is kept as rays LEAVE the active list, so it needs no
    // final pass over the ray states (there is none to read). ACTIVE is
    // what is left over — rays a budget cut stranded mid-march, rays no
    // sweep ever classified, and (unreachably) any status outside the
    // vocabulary, which is exactly what the whole-buffer scan used to
    // count as active.
    counts.active =
      rays - counts.hit - counts.miss - counts.exhausted - counts.plane;
    tr(
      `frame done passes=${passes} fences=${fences} truncated=${truncated} hit=${counts.hit} miss=${counts.miss} exhausted=${counts.exhausted} active=${counts.active} plane=${counts.plane}`,
    );
    return {
      pixels,
      layers,
      ...(light
        ? {
            light,
            lightingVisibility: surfaceComputeLightingVisibility(light),
          }
        : {}),
      width,
      height,
      wallMs: performance.now() - wallStart,
      gpuMs,
      marchMs: marchGpuMs,
      shadeMs: shadeGpuMs,
      passes,
      truncated,
      counts,
      exhaustedIndices,
      ...(rawTransportState ? { transportState: rawTransportState } : {}),
      ...(this.optics
        ? {
            transport: {
              resolved: transportResolved,
              unresolved: transportUnresolved,
              invalid: transportInvalid,
              skipped: transportSkipped,
              passes: transportPassesStarted,
              batchMs: transportBatchMs,
              ...(this.transportChunkPaths > 0
                ? { continuationChunks: transportContinuationChunks }
                : {}),
              ...(transportTailCut ? { tailCut: transportTailCut } : {}),
            },
          }
        : {}),
    };
  }
}
