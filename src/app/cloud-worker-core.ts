/**
 * The live point cloud's worker-side compute: one pure function from
 * a {@link CloudRequest} to a {@link CloudResult} — the chaos game
 * (`runChaosGame` / `runChaosGame4`, seeded) plus, on the 3D path, the baked
 * color buffer (`buildColors`), so a regeneration costs the main thread
 * nothing but a GPU upload. `cloud-worker.ts` is the thin
 * `self.onmessage`/`postMessage` glue that runs this inside the real Worker;
 * `cloud-generator.ts` is the main-thread client that posts requests (and
 * calls {@link generateCloud} directly as its main-thread fallback — the same
 * compute either way, which is what makes the fallback trustworthy).
 *
 * Unlike the flame/voxel worker cores there is no session state machine here:
 * a generation is a one-shot request → response (no chunking, no live
 * commands, no progress streaming). While a huge generation runs, the WORKER
 * is busy but the main thread stays interactive — the cloud is merely a
 * generation behind, which is the entire point (the synchronous
 * alternative was measured at a multi-hundred-ms main-thread stall per
 * drag frame at high point counts). The at-most-one-in-flight policy lives in
 * `cloud-generator.ts`, so this module never sees overlapping requests.
 */
import {
  compactPoints,
  preparePlotWeights,
  runChaosGame,
  runChaosGameTiledPoints,
  visiblePointIndices,
} from "../fractal/chaos-game";
import type { ChaosGameResult } from "../fractal/chaos-game";
import {
  runChaosGame4,
  runChaosGame4TiledPoints,
} from "../fractal/chaos-game-4d";
import type { ChaosGame4Result } from "../fractal/chaos-game-4d";
import { toTransform4 } from "../fractal/affine4";
import { cloudBalloonBall, surfaceBalloonBall } from "../fractal/balloon-ball";
import { buildColors } from "../fractal/color";
import type {
  PointColorSource3D,
  PointColorSource4D,
  PositionAxisColors,
} from "../fractal/color";
import { pointTilingStatus } from "../fractal/point-tiling";
import { resolvePointTilingSession } from "../fractal/point-tiling-session";
import { isResolvedLatticeTiling, type TilingSpec } from "../fractal/tiling";
import {
  latticeCameraCarrierRadius4,
  latticeCameraFitBounds,
} from "../fractal/lattice-march";
import type { PaletteSpec } from "../fractal/palette";
import {
  hasMeshAsset,
  installCustomMeshAsset,
  installSerializedCustomMeshAsset,
  MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  prepareSerializedCustomMeshAsset,
  touchInstalledCustomMeshAssets,
  type CustomMeshAssetId,
  type SerializedPreparedMeshAsset,
} from "../fractal/mesh-shapes";
import { iterationRng, mulberry32 } from "../fractal/rng";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../fractal/sphere-inversion";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import {
  prepareSphereInversionSampler,
  sampleSphereInversionCloud,
  SPHERE_INVERSION_POINTS_MAX,
} from "../fractal/sphere-inversion-sample";
import type { SphereInversionSampler } from "../fractal/sphere-inversion-sample";
import { buildMengerDE } from "../fractal/menger-de";
import { buildMengerDE4 } from "../fractal/menger-de-4d";
import {
  MENGER_POINTS_MAX,
  sampleMengerCloud,
  sampleMengerCloud4,
} from "../fractal/menger-sample";
import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import {
  buildSphairahedron,
  resolveSphairahedron,
  sphairahedronAuthoredDimension,
} from "../fractal/sphairahedron";
import type {
  SphairahedronAuthored,
  SphairahedronConstruction,
} from "../fractal/sphairahedron";
import {
  sampleSphairahedronCloud,
  SPHAIRAHEDRON_POINTS_MAX,
} from "../fractal/sphairahedron-sample";
import type {
  Bounds,
  Bounds4,
  ColorMode,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Vec4,
} from "../fractal/types";
import { framingBounds, framingPivot4, framingRadius4 } from "./framing-bounds";
import type { SurfaceBall } from "../fractal/surface-de";
import type { PointTilingOutcome } from "./point-tiling-outcome";

/**
 * Main thread → worker: one point-cloud generation request. Everything the
 * generation is a pure function of, in main-thread (3D `Transform`) terms —
 * the 4D lift (`toTransform4`) happens worker-side so the wire payload stays
 * one shape for both paths.
 */
export interface CloudRequest {
  /** Monotonic tag stamped by `cloud-generator.ts` and echoed on the result,
   * so the client can match a reply to its request and drop stale ones. */
  id: number;
  /** Custom mesh cache-miss sources needed by this generation. Workers own a
   * separate module registry; persistent clients attach the complete active
   * ids below and only the structured-cloneable wires absent from that realm.
   * Synchronous callers attach the full set. */
  meshAssets?: readonly SerializedPreparedMeshAsset[];
  /** Complete active custom-mesh id set. The persistent worker uses it to
   * refresh resident entries before installing only the cache misses carried
   * by `meshAssets`; synchronous callers may omit it because their full wires
   * already carry the same set. */
  meshAssetIds?: readonly CustomMeshAssetId[];
  transforms: Transform[];
  finalTransform: Transform | null;
  numPoints: number;
  /** Explicit numeric seed (a live `Rng` can't cross postMessage) — same
   * discipline as the flame/voxel `start` commands. */
  seed: number;
  /** Kaleidoscope symmetry, 3D and 4D alike. Both paths honor it —
   * `runChaosGame4` rotates its copies in a PLANE (optionally a second,
   * orthogonal one, for a double rotation) where `runChaosGame` rotates about
   * an axis, and the two agree entry for entry wherever a system is flat. */
  symmetry: SymmetryParams;
  /** True → the system is non-flat: lift through `toTransform4` and run the
   * 4D chaos game. Decided by the MAIN thread (`systemIsNonFlat(state)`) so
   * the view-flip bookkeeping there and the generation here can't disagree. */
  fourD: boolean;
  /** The scheduled-hybrid post-word block (`types.ts`'s
   * {@link HybridSchedule}), in main-thread 3D terms for BOTH paths — the
   * 4D prepare lifts B worker-side exactly like the transforms themselves.
   * `null`/absent — every pre-feature document — runs both chaos games
   * byte-identically to before the field existed. */
  schedule: HybridSchedule | null;
  /** The depth lift (`types.ts`'s {@link DepthLift}), both paths: the 3D
   * chaos game reads its z amount, the 4D one both. A nonzero `w` is 4D
   * content, so `fourD` already accounts for it. `null`/absent is the
   * classic path, byte-identically. */
  depthLift?: DepthLift | null;
  /** Raw, structured-clone-safe authored space-tiling block. The worker
   * resolves estimator radius, session clip pose and point-image tables in
   * its own module realm; resolved finite plans must never cross this wire. */
  tiling?: TilingSpec | null;
  /** Balloon is a presentation-level refusal for lattice tiling. It travels
   * with the request so a delayed result reports the policy it actually ran,
   * never whatever the live checkbox says when it arrives. */
  balloonEcho?: boolean;
  /** The raw authored sphere-inversion block, or `null`/absent. When present
   * it REPLACES the transform system as the cloud's subject: the worker
   * resolves it in its own realm and draws `sphere-inversion-sample.ts`'s
   * exact boundary sample of its seed orbit instead of running the chaos
   * game (a refused block draws nothing), and `fourD` is the block's
   * dimension (`scene-dimension.ts`). Read from the LIVE document even
   * mid-morph, like `schedule`: the block never interpolates, so a
   * replace-load's target block applies from the first intermediate. */
  sphereInversion?: SphereInversionAuthored | null;
  /** The raw authored Menger-carve block, or `null`/absent. When present
   * (and no sphere-inversion block took the subject first) it REPLACES the
   * transform system as the cloud's subject: the worker resolves it in its
   * own realm and draws `menger-sample.ts`'s rejection boundary sample of
   * the carved surface instead of running the chaos game (a refused block
   * draws nothing), and `fourD` is the block's dimension
   * (`scene-dimension.ts`). Read from the LIVE document even mid-morph,
   * like `schedule`: the block never interpolates, so a replace-load's
   * target block applies from the first intermediate. */
  mengerTwist?: MengerTwistAuthored | null;
  /** The raw authored sphairahedron block, or `null`/absent. When present
   * (and neither earlier subject block took it first) it REPLACES the
   * transform system as the cloud's subject: the worker resolves it in
   * its own realm and draws `sphairahedron-sample.ts`'s limit-set sampler
   * (the inverse-iteration walk for finite constructions, the column sweep
   * of the estimate's sign for infinite ones) instead of running the
   * chaos game, and `fourD` is the block's dimension
   * (`scene-dimension.ts`). READ FROM THE MORPH SAMPLE when one is in
   * flight — the family's own stance lerps the moduli through
   * `buildSphairahedron` (`morph.ts`'s `lerpSphairahedron`), so unlike the
   * two earlier blocks this one DOES interpolate, and the request carries
   * the sampled block; a replace-load pair (cross-family, infinite↔finite,
   * one-sided) pops the target's block from the first intermediate exactly
   * as the others'. */
  sphairahedron?: SphairahedronAuthored | null;
  /** 3D color bake inputs (`buildColors`); unused on the 4D path, where color
   * is shader-owned or rebaked main-side per mode (see main.ts's
   * `applyFourDColor`). */
  colorMode: ColorMode;
  colorGamma: number;
  /**
   * Gradient palette for the height/radius color-mode ramps,
   * resolved by the MAIN thread (`resolvePalette` — the bare `"custom"`
   * sentinel has no payload to cross the wire with; see `palette.ts`'s
   * `PaletteSpec`), exactly like the flame/voxel start commands' `palette`.
   * `"legacy"` is the built-in ramps; inert for every other `colorMode`, and
   * on the 4D path like the rest of the color-bake inputs.
   */
  rampPalette: PaletteSpec;
  /** The position mode's custom axis colors — `buildColors`'
   * parameter of the same name; absent = the legacy XYZ→RGB mapping. Inert
   * for every other `colorMode`, and on the 4D path like the rest of the
   * color-bake inputs. */
  positionAxisColors?: PositionAxisColors;
  /**
   * Delivery metadata for the main thread's arrival handler — the worker
   * ignores both. `replaced` marks a whole-system replacement (preset load /
   * Surprise Me / snapshot restore), driving the "fresh visit" view resets;
   * `fit` asks the arrival handler to auto-frame the camera on this result.
   * When `cloud-generator.ts` coalesces a still-unsent request into a newer
   * one, these OR together — a superseded preset load's replacement-ness (and
   * its camera fit) must survive into the request that actually runs.
   */
  replaced: boolean;
  fit: boolean;
}

/** The 3D result: the chaos-game output plus the worker-baked color buffer. */
export interface CloudResult3D extends ChaosGameResult {
  id: number;
  fourD: false;
  /** `buildColors(...)` over this result at the REQUEST's colorMode/gamma —
   * shader-ready; main.ts recolors on arrival only if the mode changed while
   * this generation was in flight. */
  colors: Float32Array;
  /**
   * Outlier-robust box for the camera fit: per-axis trimmed
   * quantiles of the delivered cloud (`framing-bounds.ts`), baked worker-side
   * like `colors`. The camera fit/chase frames THIS; `bounds` stays the true
   * min/max extent, which color normalization and the glow-exposure estimate
   * still read.
   */
  frameBounds: Bounds;
  /** Active tiled clouds retain the canonical post-schedule/post-lens source
   * aligned to every emitted image so live structural recolor stays attached
   * to the source rather than the replicated carrier. */
  canonicalColorSource?: PointColorSource3D;
  /** Present only when the request authored tiling (active or refused). */
  pointTiling?: PointTilingOutcome;
  /** Present exactly when the cloud is a sphere-inversion boundary sample:
   * `transformIndices` then carry each point's GENERATION, and "By
   * Transform" colours read this many generation slots
   * (`sphereInversionGenerationSlots`) instead of the document's
   * transforms. */
  generationCount?: number;
  /** Certified origin ball of this landed tiled set, independent of sampling. */
  tilingOriginRadius?: number;
  /** The sphere this cloud's balloon echo inverts through, baked worker-side
   * when the request had the echo on ({@link cloudResultBalloonBall}). */
  balloonBall?: SurfaceBall;
}

/** The 4D result: the 4D chaos-game output as-is. No baked colors — the 4D
 * projection's color is shader-owned (w-ramp modes) or rebaked main-side per
 * mode over the cached result (see main.ts's `applyFourDColor`), exactly as
 * it was under the synchronous path. */
export interface CloudResult4D extends ChaosGame4Result {
  id: number;
  fourD: true;
  /**
   * The point every 4D view of this cloud tumbles about and the camera fit
   * aims at. A chaos-game cloud's is outlier-robust (`framing-bounds.ts`'s
   * `framingPivot4`), because an orbit can fling rare strays far outside the
   * shape. A tiled cloud's is the origin its carrier is centred on, and an
   * exactly sampled subject block's is its `center`: neither has strays.
   *
   * `center` stays the raw `bounds` midpoint, where the signed-w signal of
   * the slice and the w colours reads zero.
   */
  pivot: Vec4;
  /**
   * Outlier-robust framing radius for the camera fit: a trimmed
   * quantile of the 4D distance-from-`pivot` (`framing-bounds.ts`), still
   * rotation-invariant because the tumble rotates about `pivot` itself.
   * The fit frames this ball; the EXACT `radius` keeps feeding the frustum
   * culling sphere, which must cover every point.
   */
  frameRadius: number;
  canonicalColorSource?: PointColorSource4D;
  pointTiling?: PointTilingOutcome;
  /** {@link CloudResult3D.generationCount}'s 4D twin: present exactly for a
   * sphere-inversion boundary sample. */
  generationCount?: number;
  tilingOriginRadius?: number;
  /** {@link CloudResult3D.balloonBall}'s 4D twin, centred on the 4D origin. */
  balloonBall?: SurfaceBall;
}

/** Worker → main thread: the generated cloud, tagged with the request's id. */
export type CloudResult = CloudResult3D | CloudResult4D;

/** Hard worker-wire ceiling for active tiled color provenance. At the
 * authored 5M-point maximum the larger 4D source is exactly 80 MB; 3D is
 * 60 MB. This is intentionally the provenance increment, not a claim about
 * the cloud result's complete resident size. */
export const MAX_CANONICAL_COLOR_SOURCE_BYTES = 80_000_000;

/**
 * Extra resident/transfer storage retained only for an active tiled cloud's
 * canonical color provenance. The source is aligned one-for-one with the
 * delivered carrier, so its upper bound is a pure multiple of the authored
 * output capacity: xyz f32 in 3D, xyz+w f32 in 4D. Keeping this calculation
 * explicit lets the worker integration gate the 5M-point document ceiling
 * without allocating a maximum-sized cloud in a unit test.
 */
export function canonicalColorSourceByteCeiling(
  pointCapacity: number,
  fourD: boolean,
): number {
  if (!Number.isSafeInteger(pointCapacity) || pointCapacity < 0) {
    throw new RangeError(
      "canonical color source capacity must be a non-negative safe integer",
    );
  }
  const bytes =
    pointCapacity * Float32Array.BYTES_PER_ELEMENT * (fourD ? 4 : 3);
  if (!Number.isSafeInteger(bytes)) {
    throw new RangeError("canonical color source byte ceiling is unsafe");
  }
  return bytes;
}

/**
 * XOR'd into `request.seed` to derive the iteration-local stream's own seed
 * (the golden-ratio constant, but any fixed value works —
 * `mulberry32`'s mixing decorrelates any two distinct seeds). One derivation
 * for the 3D and 4D paths, so a flat↔4D morph's alternating requests keep
 * one discipline.
 */
const ITERATION_SEED_XOR = 0x9e3779b9;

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

function installRequestMeshAssets(
  wires: readonly SerializedPreparedMeshAsset[] = [],
  activeIds: readonly CustomMeshAssetId[] = wires.map((wire) => wire.id),
): void {
  if (
    wires.length > MAX_CUSTOM_MESH_RUNTIME_ASSETS ||
    activeIds.length > MAX_CUSTOM_MESH_RUNTIME_ASSETS ||
    new Set([...activeIds, ...wires.map((wire) => wire.id)]).size >
      MAX_CUSTOM_MESH_RUNTIME_ASSETS
  ) {
    throw new RangeError("too many custom mesh sources in request");
  }
  for (let index = 0; index < wires.length; index += 1) {
    for (let earlier = 0; earlier < index; earlier += 1) {
      if (
        wires[earlier].id === wires[index].id &&
        !sameMeshSource(wires[earlier], wires[index])
      ) {
        throw new RangeError("serialized mesh conflicts within request");
      }
    }
  }
  touchInstalledCustomMeshAssets(activeIds);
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
 * Run one point-cloud generation — the pure request → result function both
 * the real worker (`cloud-worker.ts`) and the main-thread synchronous
 * fallback (`cloud-generator.ts`) execute. Seeded via `mulberry32`, so a
 * given request reproduces exactly, wherever it runs.
 *
 * Iteration-local randomness — a stochastic variation's coin flips, the
 * escape-reseed coordinates — draws from a per-iteration stream derived from
 * the same request seed ({@link ITERATION_SEED_XOR}; see `rng.ts`'s
 * `iterationRng`). Still a pure function of the request, but the primary
 * pick stream's consumption becomes rigid (one draw per pick), and each
 * iteration's dice are its own. That keeps the morph's pinned-seed point
 * correspondence intact across ε-different samples: on one shared
 * stream, a single differing escape — or a weight-boundary pick flip landing
 * on a `julia`-carrying map in one sample only — shifted every subsequent
 * transform pick and re-rolled the entire remaining cloud; the morph
 * visibly boiled.
 */
/** The per-point arrays a culled cloud compacts together (`w` and the
 * canonical colour sources exist only on the 4D / tiled results). */
interface CullablePoints {
  positions: Float32Array;
  transformIndices: Uint8Array;
  count: number;
  w?: Float32Array;
  canonicalPositions?: Float32Array;
  canonicalW?: Float32Array;
}

/**
 * Drop the points a Points render does not draw under the maps' plot
 * opacity (`Transform.opacity`; `chaos-game.ts`'s `visiblePointIndices`):
 * a hidden helper map's points vanish, a fractional one's thin by its plot
 * weight — the point-cloud reading of the density renders' weighted
 * deposits. Every parallel per-point array compacts together; bounds,
 * centre and radii stay those of the whole orbit (the attractor the hidden
 * maps still shape), while framing, computed afterwards, sees only what is
 * drawn. An opacity-free system returns `result` itself, untouched.
 */
function cullHiddenPoints<R extends CullablePoints>(
  result: R,
  transforms: readonly Transform[],
): R {
  const kept = visiblePointIndices(
    result.transformIndices,
    result.count,
    preparePlotWeights(transforms, transforms.length),
  );
  if (kept === null) return result;
  return {
    ...result,
    positions: compactPoints(result.positions, 3, kept),
    transformIndices: compactPoints(result.transformIndices, 1, kept),
    count: kept.length,
    ...(result.w ? { w: compactPoints(result.w, 1, kept) } : {}),
    ...(result.canonicalPositions
      ? {
          canonicalPositions: compactPoints(result.canonicalPositions, 3, kept),
        }
      : {}),
    ...(result.canonicalW
      ? { canonicalW: compactPoints(result.canonicalW, 1, kept) }
      : {}),
  };
}

export function generateCloud(request: CloudRequest): CloudResult {
  const result = generateCloudPoints(request);
  if (request.balloonEcho) {
    const ball = cloudResultBalloonBall(request, result);
    if (ball) result.balloonBall = ball;
  }
  return result;
}

/**
 * The balloon sphere of a landed cloud: Surface's own ball for the system
 * that generated it (`balloon-ball.ts`). The worker bakes it while the echo
 * is on; main calls this when the echo is switched on over a cloud that
 * landed without one. `null` where no echo may draw: an empty cloud, a
 * subject-block sample, an infinite lattice.
 */
export function cloudResultBalloonBall(
  request: CloudRequest,
  result: CloudResult,
): SurfaceBall | null {
  if (result.balloonBall) return result.balloonBall;
  if (result.count === 0 || result.generationCount !== undefined) return null;
  if (result.pointTiling?.availability === "active") {
    return result.pointTiling.kind === "finite" &&
      result.tilingOriginRadius !== undefined
      ? { center: [0, 0, 0], radius: result.tilingOriginRadius }
      : null;
  }
  return surfaceBalloonBall(request) ?? cloudBalloonBall(result);
}

function generateCloudPoints(request: CloudRequest): CloudResult {
  // A sphere-inversion block replaces the transform system as the subject:
  // no mesh, tiling plan or chaos-game stream is built for it.
  if (request.sphereInversion) {
    return generateSphereInversionCloud(request, request.sphereInversion);
  }
  if (request.mengerTwist) {
    return generateMengerCloud(request, request.mengerTwist);
  }
  if (request.sphairahedron) {
    return generateSphairahedronCloud(request, request.sphairahedron);
  }

  // Guard the raw authored wire before mesh installation, session fitting,
  // RNG construction or any output-capacity typed arrays. Main-thread state
  // already clamps authored points to 5M; this makes that memory invariant
  // independently executable in the worker/fallback boundary.
  if (request.tiling) {
    const canonicalBytes = canonicalColorSourceByteCeiling(
      request.numPoints,
      request.fourD,
    );
    if (canonicalBytes > MAX_CANONICAL_COLOR_SOURCE_BYTES) {
      throw new RangeError(
        `canonical color source requires ${canonicalBytes} bytes, exceeding the ${MAX_CANONICAL_COLOR_SOURCE_BYTES}-byte worker ceiling`,
      );
    }
  }

  installRequestMeshAssets(request.meshAssets, request.meshAssetIds);

  // Resolve legality and the worker-local matrix/CDF plan before constructing
  // either request-seeded stream. The clip-fit probes use their own fixed
  // seed, so neither a legal plan nor a refusal can perturb the ordinary
  // orbit's primary/auxiliary RNG contract.
  const pointTiling = resolvePointTilingSession(
    request.transforms,
    request.finalTransform,
    request.symmetry,
    request.schedule,
    request.tiling ?? null,
    request.balloonEcho ?? false,
    request.fourD,
  );

  if (pointTiling.status === "active") {
    const rng = mulberry32(request.seed);
    const iterRng = iterationRng(request.seed ^ ITERATION_SEED_XOR);
    if (request.fourD) {
      const transforms4 = request.transforms.map(toTransform4);
      const final4 = request.finalTransform
        ? toTransform4(request.finalTransform)
        : null;
      const emitted = runChaosGame4TiledPoints(
        transforms4,
        request.numPoints,
        pointTiling.plan,
        rng,
        final4,
        request.symmetry,
        iterRng,
        request.schedule,
        request.depthLift ?? null,
      );
      const result = cullHiddenPoints(emitted, request.transforms);
      const canonicalColorSource: PointColorSource4D = {
        positions: result.canonicalPositions,
        w: result.canonicalW,
        bounds: result.canonicalBounds,
        center: result.canonicalCenter,
      };
      const frameRadius = isResolvedLatticeTiling(pointTiling.resolved)
        ? latticeCameraCarrierRadius4(
            pointTiling.resolved.h,
            pointTiling.resolved.radius,
          )
        : framingRadius4(
            result.positions,
            result.w,
            result.count,
            result.center,
          );
      const outcome: PointTilingOutcome = {
        availability: "active",
        kind: pointTiling.plan.kind,
        // The tiling's own fill, before any opacity cull: a hidden map is
        // not an underfilled tiling.
        fill: pointTilingStatus(request.numPoints, emitted.count),
        requested: request.numPoints,
        attempts: result.pointTilingState.attempts,
        accepted: result.pointTilingState.accepted,
        candidateTests: result.pointTilingState.candidateTests,
      };
      const {
        canonicalPositions: _canonicalPositions,
        canonicalW: _canonicalW,
        canonicalBounds: _canonicalBounds,
        canonicalCenter: _canonicalCenter,
        pointTilingState: _pointTilingState,
        ...cloud
      } = result;
      return {
        id: request.id,
        fourD: true,
        ...cloud,
        pivot: cloud.center,
        frameRadius,
        canonicalColorSource,
        pointTiling: outcome,
        tilingOriginRadius: pointTiling.originVisibleRadius,
      };
    }

    const emitted = runChaosGameTiledPoints(
      request.transforms,
      request.numPoints,
      pointTiling.plan,
      rng,
      request.finalTransform,
      request.symmetry,
      iterRng,
      request.schedule,
      request.depthLift ?? null,
    );
    const result = cullHiddenPoints(emitted, request.transforms);
    const canonicalColorSource: PointColorSource3D = {
      positions: result.canonicalPositions,
      bounds: result.canonicalBounds,
    };
    const colors = buildColors(
      result,
      request.transforms,
      request.colorMode,
      request.colorGamma,
      request.rampPalette,
      request.positionAxisColors,
      canonicalColorSource,
    );
    const frameBounds = isResolvedLatticeTiling(pointTiling.resolved)
      ? latticeCameraFitBounds(
          pointTiling.resolved.h,
          pointTiling.resolved.radius,
          false,
        )
      : framingBounds(result.positions, result.count);
    const outcome: PointTilingOutcome = {
      availability: "active",
      kind: pointTiling.plan.kind,
      fill: pointTilingStatus(request.numPoints, emitted.count),
      requested: request.numPoints,
      attempts: result.pointTilingState.attempts,
      accepted: result.pointTilingState.accepted,
      candidateTests: result.pointTilingState.candidateTests,
    };
    const {
      canonicalPositions: _canonicalPositions,
      canonicalBounds: _canonicalBounds,
      pointTilingState: _pointTilingState,
      ...cloud
    } = result;
    return {
      id: request.id,
      fourD: false,
      ...cloud,
      colors,
      frameBounds,
      canonicalColorSource,
      pointTiling: outcome,
      tilingOriginRadius: pointTiling.originVisibleRadius,
    };
  }

  // The classic/refused arm below is deliberately the historical generation
  // path: same calls, arrays and RNG construction. A refusal adds only
  // request-associated disclosure metadata; it never substitutes a tiled
  // empty/underfilled result, because those return from the active arm above.
  const refusedOutcome: PointTilingOutcome | undefined =
    pointTiling.status === "refused"
      ? { availability: "refused", note: pointTiling.note }
      : undefined;
  const rng = mulberry32(request.seed);
  const iterRng = iterationRng(request.seed ^ ITERATION_SEED_XOR);
  if (request.fourD) {
    const transforms4 = request.transforms.map(toTransform4);
    const final4 = request.finalTransform
      ? toTransform4(request.finalTransform)
      : null;
    const result = cullHiddenPoints(
      runChaosGame4(
        transforms4,
        request.numPoints,
        rng,
        final4,
        request.symmetry,
        iterRng,
        request.schedule,
        request.depthLift ?? null,
      ),
      request.transforms,
    );
    const pivot = framingPivot4(result.positions, result.w, result.count);
    const frameRadius = framingRadius4(
      result.positions,
      result.w,
      result.count,
      pivot,
    );
    return {
      id: request.id,
      fourD: true,
      ...result,
      pivot,
      frameRadius,
      ...(refusedOutcome ? { pointTiling: refusedOutcome } : {}),
    };
  }
  const result = cullHiddenPoints(
    runChaosGame(
      request.transforms,
      request.numPoints,
      rng,
      request.finalTransform,
      request.symmetry,
      iterRng,
      request.schedule,
      request.depthLift ?? null,
    ),
    request.transforms,
  );
  const colors = buildColors(
    result,
    request.transforms,
    request.colorMode,
    request.colorGamma,
    request.rampPalette,
    request.positionAxisColors,
  );
  const frameBounds = framingBounds(result.positions, result.count);
  return {
    id: request.id,
    fourD: false,
    ...result,
    colors,
    frameBounds,
    ...(refusedOutcome ? { pointTiling: refusedOutcome } : {}),
  };
}

/** The tiling refusal a sphere-inversion Points cloud discloses
 * (`surface-eligibility.ts`'s combination policy: no tiling wrapper covers the
 * family). The cloud is the untiled seed orbit's boundary. */
export const SPHERE_INVERSION_POINT_TILING_NOTE =
  "Space tiling is not available with a sphere-inversion scene; Points draws the untiled seed orbit.";

/** The "By Transform" slots of a sphere-inversion sample: `count` slots with
 * no authored colour index, so hues spread evenly over the generations the
 * way `transformColors` spreads them over unauthored transforms. */
export function sphereInversionColorSlots(
  count: number,
): Pick<Transform, "colorIndex">[] {
  return Array.from({ length: count }, () => ({}));
}

/** What "By Transform" colours a landed cloud's points by. */
export function cloudColorSlots(
  { generationCount }: Pick<CloudResult, "generationCount">,
  transforms: readonly Pick<Transform, "colorIndex">[],
): readonly Pick<Transform, "colorIndex">[] {
  return generationCount === undefined
    ? transforms
    : sphereInversionColorSlots(generationCount);
}

/** The box around a 4D cloud's `center` in which its signed w is measured, as
 * half its edges. A tiled cloud's centre is the origin its carrier sits on,
 * not the middle of what its sample reached. */
export function cloudHalfExtents4({
  bounds: b,
  pointTiling,
}: Pick<CloudResult4D, "bounds" | "pointTiling">): Vec4 {
  const half =
    pointTiling?.availability === "active"
      ? (low: number, high: number) => Math.max(Math.abs(low), Math.abs(high))
      : (low: number, high: number) => (high - low) / 2;
  return [
    half(b.minX, b.maxX),
    half(b.minY, b.maxY),
    half(b.minZ, b.maxZ),
    half(b.minW, b.maxW),
  ];
}

let cachedSphereInversionSampler: {
  key: string;
  sampler: SphereInversionSampler | null;
} | null = null;

/** The prepared sampler for an authored block, or `null` when the resolver
 * refuses it. Its pilot costs about 100 ms at the 600-cell, so a regeneration
 * that did not touch the block (a colour or point-count edit, every morph
 * intermediate) reuses the last one. The key is the verbatim JSON, which is
 * what the document persists. */
function sphereInversionSamplerFor(
  authored: SphereInversionAuthored,
): SphereInversionSampler | null {
  const key = JSON.stringify(authored);
  if (cachedSphereInversionSampler?.key === key) {
    return cachedSphereInversionSampler.sampler;
  }
  const resolution = resolveSphereInversion(authored);
  const sampler = resolution.ok
    ? prepareSphereInversionSampler(resolution.construction)
    : null;
  cachedSphereInversionSampler = { key, sampler };
  return sampler;
}

function sampledBounds3(positions: Float32Array, count: number): Bounds {
  if (count === 0) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      minR: 0,
      maxR: 0,
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    const r = Math.sqrt(x * x + y * y + z * z);
    minR = Math.min(minR, r);
    maxR = Math.max(maxR, r);
  }
  return { minX, maxX, minY, maxY, minZ, maxZ, minR, maxR };
}

/** `runChaosGame4`'s bounds, box centre, exact radius about that centre and
 * exact origin radius, over a sampled cloud. */
function sampledBounds4(
  positions: Float32Array,
  w: Float32Array,
  count: number,
): { bounds: Bounds4; center: Vec4; radius: number; originRadius: number } {
  if (count === 0) {
    return {
      bounds: {
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        minZ: 0,
        maxZ: 0,
        minW: 0,
        maxW: 0,
      },
      center: [0, 0, 0, 0],
      radius: 0,
      originRadius: 0,
    };
  }
  const min = [Infinity, Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < 4; a++) {
      const v = a < 3 ? positions[i * 3 + a] : w[i];
      min[a] = Math.min(min[a], v);
      max[a] = Math.max(max[a], v);
    }
  }
  const center: Vec4 = [0, 1, 2, 3].map((a) => (min[a] + max[a]) / 2) as Vec4;
  let radiusSq = 0;
  let originSq = 0;
  for (let i = 0; i < count; i++) {
    let d2 = 0;
    let o2 = 0;
    for (let a = 0; a < 4; a++) {
      const v = a < 3 ? positions[i * 3 + a] : w[i];
      d2 += (v - center[a]) ** 2;
      o2 += v * v;
    }
    radiusSq = Math.max(radiusSq, d2);
    originSq = Math.max(originSq, o2);
  }
  return {
    bounds: {
      minX: min[0],
      maxX: max[0],
      minY: min[1],
      maxY: max[1],
      minZ: min[2],
      maxZ: max[2],
      minW: min[3],
      maxW: max[3],
    },
    center,
    radius: Math.sqrt(radiusSq),
    originRadius: Math.sqrt(originSq),
  };
}

/**
 * A sphere-inversion document's cloud: `sphere-inversion-sample.ts`'s exact
 * boundary sample of the block's seed orbit, at most
 * {@link SPHERE_INVERSION_POINTS_MAX} points from the request's own seed,
 * shaped exactly like a chaos-game result so every downstream consumer
 * (upload, framing, 4D projection) is unchanged. Each point's generation
 * rides `transformIndices`. A refused block draws an EMPTY cloud of the
 * request's dimension (the Surface gate's note says why), and an authored
 * tiling block is disclosed as refused rather than silently dropped.
 */
function generateSphereInversionCloud(
  request: CloudRequest,
  authored: SphereInversionAuthored,
): CloudResult {
  const sampler = sphereInversionSamplerFor(authored);
  if (sampler && (sampler.dim === 4) !== request.fourD) {
    throw new Error(
      "sphere-inversion cloud request's fourD disagrees with its arrangement",
    );
  }
  const generationCount = sphereInversionGenerationSlots(sampler?.depth ?? 0);
  const cloud = sampler
    ? sampleSphereInversionCloud(
        sampler,
        Math.min(request.numPoints, SPHERE_INVERSION_POINTS_MAX),
        mulberry32(request.seed),
      )
    : null;
  const count = cloud?.count ?? 0;
  const positions = cloud?.positions ?? new Float32Array(0);
  const transformIndices = cloud?.generations ?? new Uint8Array(0);
  const disclosure = request.tiling
    ? {
        pointTiling: {
          availability: "refused",
          note: SPHERE_INVERSION_POINT_TILING_NOTE,
        } satisfies PointTilingOutcome,
      }
    : {};
  if (request.fourD) {
    const w = cloud?.w ?? new Float32Array(0);
    const { bounds, center, radius, originRadius } = sampledBounds4(
      positions,
      w,
      count,
    );
    return {
      id: request.id,
      fourD: true,
      positions,
      w,
      transformIndices,
      count,
      bounds,
      center,
      pivot: center,
      radius,
      originRadius,
      frameRadius: framingRadius4(positions, w, count, center),
      generationCount,
      ...disclosure,
    };
  }
  const result: ChaosGameResult = {
    positions,
    transformIndices,
    count,
    bounds: sampledBounds3(positions, count),
  };
  const colors = buildColors(
    result,
    sphereInversionColorSlots(generationCount),
    request.colorMode,
    request.colorGamma,
    request.rampPalette,
    request.positionAxisColors,
  );
  return {
    id: request.id,
    fourD: false,
    ...result,
    colors,
    frameBounds: framingBounds(positions, count),
    generationCount,
    ...disclosure,
  };
}

/**
 * A Menger-carve document's cloud: `menger-sample.ts`'s rejection boundary
 * sample of the construction's carved surface, at most
 * {@link MENGER_POINTS_MAX} points from the request's own seed, shaped
 * exactly like a chaos-game result so every downstream consumer (upload,
 * framing, 4D projection) is unchanged. Each point's winning carve level
 * rides `transformIndices` — the color slot — and `generationCount` says so
 * (one slot per level, the sphere-inversion sample's exact convention). A
 * refused block draws an EMPTY cloud of the request's dimension (the
 * Surface gate's note says why), and an authored tiling block is disclosed
 * as refused rather than silently dropped.
 */
function generateMengerCloud(
  request: CloudRequest,
  authored: MengerTwistAuthored,
): CloudResult {
  const resolution = resolveMengerTwist(authored);
  const construction = resolution.ok ? resolution.construction : null;
  const fourD = construction?.dim === 4;
  if (construction && fourD !== request.fourD) {
    throw new Error(
      "menger-carve cloud request's fourD disagrees with its block",
    );
  }
  const generationCount = construction?.levels ?? 1;
  const cap = Math.min(request.numPoints, MENGER_POINTS_MAX);
  const rng = mulberry32(request.seed);
  const cloud = construction
    ? fourD
      ? sampleMengerCloud4(buildMengerDE4(construction), cap, rng)
      : sampleMengerCloud(buildMengerDE(construction), cap, rng)
    : null;
  const count = cloud?.count ?? 0;
  const positions = cloud?.positions ?? new Float32Array(0);
  const transformIndices = cloud?.levels ?? new Uint8Array(0);
  const disclosure = request.tiling
    ? {
        pointTiling: {
          availability: "refused",
          note: MENGER_POINT_TILING_NOTE,
        } satisfies PointTilingOutcome,
      }
    : {};
  if (request.fourD) {
    const w =
      cloud && "w" in cloud ? (cloud.w as Float32Array) : new Float32Array(0);
    const { bounds, center, radius, originRadius } = sampledBounds4(
      positions,
      w,
      count,
    );
    return {
      id: request.id,
      fourD: true,
      positions,
      w,
      transformIndices,
      count,
      bounds,
      center,
      pivot: center,
      radius,
      originRadius,
      frameRadius: framingRadius4(positions, w, count, center),
      generationCount,
      ...disclosure,
    };
  }
  const result: ChaosGameResult = {
    positions,
    transformIndices,
    count,
    bounds: sampledBounds3(positions, count),
  };
  const colors = buildColors(
    result,
    sphereInversionColorSlots(generationCount),
    request.colorMode,
    request.colorGamma,
    request.rampPalette,
    request.positionAxisColors,
  );
  return {
    id: request.id,
    fourD: false,
    ...result,
    colors,
    frameBounds: framingBounds(positions, count),
    generationCount,
    ...disclosure,
  };
}

/** The tiling refusal a Menger-carve Points cloud discloses
 * (`surface-eligibility.ts`'s combination policy: no tiling wrapper covers
 * the family). The cloud is the untiled carve's boundary. */
export const MENGER_POINT_TILING_NOTE =
  "Space tiling is not available with a Menger carve; Points draws the untiled carve.";

/** The tiling refusal a sphairahedron Points cloud discloses — the
 * menger note's shape, the family's own combination policy (no tiling
 * wrapper certifies a fold estimator yet). The cloud is the untiled
 * construction's limit-set sample. */
export const SPHAIRAHEDRON_POINT_TILING_NOTE =
  "Space tiling is not available with a sphairahedron; Points draws the untiled set.";

/**
 * Whether a resolution refusal is EXACTLY the family's valid-region one —
 * the only refusal a MORPH intermediate can carry: the region is not
 * convex (the type-1 cusp and its moduli swap are both in-region; their
 * midpoint is not), so same-family lerps land out-of-region mid-glide and
 * the family's decided stance renders them coherently through the
 * construction-existence path (`buildSphairahedron`) instead of drawing
 * nothing. Every other refusal (unknown family, malformed moduli, a
 * finite request without its sphere, a degenerate construction) draws an
 * empty cloud — the refused-block rule the other subject blocks run.
 * The region reasons' text is `resolveSphairahedron`'s own regionRead
 * shape, matched by prefix so the contract cannot silently widen.
 */
function sphairahedronRegionOnly(reasons: readonly string[]): boolean {
  return (
    reasons.length > 0 &&
    reasons.every((reason) => /^ball .+ crosses the wall/.test(reason))
  );
}

/**
 * A sphairahedron document's cloud: `sphairahedron-sample.ts`'s
 * limit-set sampler (the walk for finite constructions, the column sweep
 * for infinite ones), at most
 * {@link SPHAIRAHEDRON_POINTS_MAX} points from the request's own seed,
 * shaped exactly like a chaos-game result so every downstream consumer
 * (upload, framing, 4D projection) is unchanged. Each point's
 * last-move FACE rides `transformIndices` — the color slot — and
 * `generationCount` says so (one slot per fold face, the sphere-inversion
 * sample's exact convention; the count is the surface route's own face
 * count, so "By Transform" wears the same hue-per-face both modes). A
 * refused block draws an EMPTY cloud of the request's dimension — except
 * the region-only refusal a morph intermediate carries, which renders
 * through the construction-existence path (the family's decided morph
 * stance, {@link sphairahedronRegionOnly}); a still-unbuildable block
 * draws nothing. An authored tiling block is disclosed as refused rather
 * than silently dropped.
 */
function generateSphairahedronCloud(
  request: CloudRequest,
  authored: SphairahedronAuthored,
): CloudResult {
  const resolution = resolveSphairahedron(authored);
  let construction: SphairahedronConstruction | null = resolution.ok
    ? resolution.construction
    : null;
  if (!resolution.ok && sphairahedronRegionOnly(resolution.reasons)) {
    // The morph stance's existence path. The family id is a shipped id
    // (a region refusal implies the family resolved); the sphere is
    // rebuilt at the family's own dimension — a 4D family's centre is
    // length 4 with the authored-or-zero w, a 3D one length 3 — exactly
    // what the resolver itself builds before its region check.
    const dim = sphairahedronAuthoredDimension(authored);
    const inv = authored.inversion;
    const cx = inv?.cx ?? 0;
    const cy = inv?.cy ?? 0;
    const cz = inv?.cz ?? 0;
    try {
      construction = buildSphairahedron(
        authored.family as Parameters<typeof buildSphairahedron>[0],
        { za: authored.za, zb: authored.zb, z2: authored.z2 },
        inv
          ? {
              c: dim === 4 ? [cx, cy, cz, inv.cw ?? 0] : [cx, cy, cz],
              r: inv.r ?? 1,
            }
          : null,
      );
    } catch {
      construction = null;
    }
  }
  const fourD = construction?.dim === 4;
  if (construction && fourD !== request.fourD) {
    throw new Error(
      "sphairahedron cloud request's fourD disagrees with its block",
    );
  }
  const generationCount = construction?.foldFaces.length ?? 1;
  const cap = Math.min(request.numPoints, SPHAIRAHEDRON_POINTS_MAX);
  const rng = mulberry32(request.seed);
  const cloud = construction
    ? sampleSphairahedronCloud(construction, cap, rng)
    : null;
  const count = cloud?.count ?? 0;
  const positions = cloud?.positions ?? new Float32Array(0);
  const transformIndices = cloud?.faces ?? new Uint8Array(0);
  const disclosure = request.tiling
    ? {
        pointTiling: {
          availability: "refused",
          note: SPHAIRAHEDRON_POINT_TILING_NOTE,
        } satisfies PointTilingOutcome,
      }
    : {};
  if (request.fourD) {
    const w =
      cloud && "w" in cloud ? (cloud.w as Float32Array) : new Float32Array(0);
    const { bounds, center, radius, originRadius } = sampledBounds4(
      positions,
      w,
      count,
    );
    return {
      id: request.id,
      fourD: true,
      positions,
      w,
      transformIndices,
      count,
      bounds,
      center,
      pivot: center,
      radius,
      originRadius,
      frameRadius: framingRadius4(positions, w, count, center),
      generationCount,
      ...disclosure,
    };
  }
  const result: ChaosGameResult = {
    positions,
    transformIndices,
    count,
    bounds: sampledBounds3(positions, count),
  };
  const colors = buildColors(
    result,
    sphereInversionColorSlots(generationCount),
    request.colorMode,
    request.colorGamma,
    request.rampPalette,
    request.positionAxisColors,
  );
  return {
    id: request.id,
    fourD: false,
    ...result,
    colors,
    frameBounds: framingBounds(positions, count),
    generationCount,
    ...disclosure,
  };
}

/**
 * The buffers to move (zero-copy ownership transfer, not clone) when posting
 * `result` to the main thread — every per-point array it carries. Each is a
 * fresh standalone allocation per generation (see `runChaosGame` /
 * `runChaosGame4` / `buildColors`), so transferring never detaches memory
 * anything else still holds a view of.
 *
 * The casts narrow the fractal core's loose `ArrayBufferLike` buffer typing:
 * those functions only ever allocate plain `ArrayBuffer`s (`new
 * Float32Array(n)`), never SharedArrayBuffer-backed views.
 */
export function cloudResultTransfers(result: CloudResult): ArrayBuffer[] {
  const transfers = [
    result.positions.buffer as ArrayBuffer,
    result.transformIndices.buffer as ArrayBuffer,
  ];
  if (result.fourD) {
    transfers.push(result.w.buffer as ArrayBuffer);
    if (result.canonicalColorSource) {
      transfers.push(
        result.canonicalColorSource.positions.buffer as ArrayBuffer,
        result.canonicalColorSource.w.buffer as ArrayBuffer,
      );
    }
  } else {
    transfers.push(result.colors.buffer as ArrayBuffer);
    if (result.canonicalColorSource) {
      transfers.push(
        result.canonicalColorSource.positions.buffer as ArrayBuffer,
      );
    }
  }
  return transfers;
}
