/**
 * What a Flame worker session is rendering: the prepared orbit in either
 * dimension, the view it is projected through, its colors, balloon echo and
 * point-space tiling, and the orbit's random stream. It builds the engines'
 * inputs from that state, and each live edit answers whether the edit leaves
 * the accumulated histogram wrong. It never accumulates, schedules or
 * publishes a frame.
 */
import { surfaceBalloonBall } from "../fractal/balloon-ball";
import type { accumulateFlame } from "../fractal/flame";
import type { FlameBalloonEcho, Mat4 } from "../fractal/flame";
import {
  BALLOON_RHO_MARGIN,
  buildBalloonFromBall,
} from "../fractal/balloon-de";
import { symmetryIsNonFlat } from "../fractal/affine4";
import { prepareChaosGame } from "../fractal/chaos-game";
import type { PreparedChaosGame } from "../fractal/chaos-game";
import { prepareChaosGame4 } from "../fractal/chaos-game-4d";
import type { PreparedChaosGame4 } from "../fractal/chaos-game-4d";
import { findSlotCapacityOverflow } from "../fractal/flame-gpu";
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
import type { PaletteSpec } from "../fractal/palette";
import { mulberry32 } from "../fractal/rng";
import type { Rng } from "../fractal/rng";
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
import {
  Cpu4DFlameBackend,
  CpuFlameBackend,
  FLAME_FILTER_RADIUS,
  type FlameAccumBackend,
  type GpuBackendRequest,
  type GpuBackendRequest4,
} from "./flame-accum-backend";
import type {
  FlameWorkerCommand,
  FlameWorkerEvent,
} from "./flame-worker-protocol";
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
  Vec4,
} from "../fractal/types";
import { MAX_CUSTOM_MESHES_PER_SCENE } from "../fractal/custom-mesh";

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

/** The display size, and the accumulation size the selected engine runs at. */
export interface FlameFrameSize {
  width: number;
  height: number;
  accumWidth: number;
  accumHeight: number;
}

export class FlameWorkerScene {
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
   * change mid-life, only a brand-new `start` can. Read by the backend
   * selection. */
  is4D = false;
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
  /** Built once per accumulation (never per chunk — see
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
   * the CPU accumulator (see `FlameBackendSelection`'s `gpuEligible`)
   * without touching the session's `gpuFailed` ratchet, and the `backend`
   * event discloses it. Read by the backend selection. */
  slotCapacityOverflow: SlotCapacityOverflow | null = null;
  /** The symmetry actually baked into `this.prepared` (or, in a 4D session,
   * `this.prepared4`) right now — lets setSymmetry no-op a repeat value
   * instead of restarting for nothing (the order slider fires "input"
   * continuously while dragging, and can report the same integer step's value
   * more than once in a row — the same class of problem
   * the supersample restart guard handles). */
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

  constructor(
    private readonly emit: (event: FlameWorkerEvent) => void,
    private readonly log: (message: string) => void,
  ) {}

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

  /** The geometry, color and view half of `start`. */
  install(cmd: Extract<FlameWorkerCommand, { type: "start" }>): void {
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
  }

  /**
   * Whether `start` has populated this session's geometry — 3D `prepared`/
   * `projection`, or (for a 4D session) `prepared4`/`projection4`/
   * `fourDView` — the shared "is there an active session to restart/run"
   * gate the chunk loop and every live edit use.
   */
  hasGeometry(): boolean {
    return this.is4D
      ? this.prepared4 !== null &&
          this.projection4 !== null &&
          this.fourDView !== null
      : this.prepared !== null && this.projection !== null;
  }

  /**
   * Build this session's {@link FourDRenderColor} from the CURRENT
   * `paletteSpec`/`colorLUT` and the `start` command's `fourD` block —
   * called once per accumulation (never per chunk), so a live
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

  /** Rebuild the 4D color dispatch from the CURRENT palette and color mode,
   * for the accumulation about to start. A 3D session has none. */
  rebuildFourDColor(): void {
    if (this.is4D) {
      this.fourDColor = this.buildFourDColor();
    }
  }

  setPalette(palette: PaletteSpec): boolean {
    if (!this.hasGeometry()) return false; // no active session yet.
    this.colorLUT = buildPaletteLUT(palette);
    this.paletteSpec = palette;
    // sumRGB has the old palette's colors baked into it, so — unlike a
    // tone-map param — this can't be re-applied to the existing accumulation;
    // it has to accumulate afresh. Same restart path setSupersample uses (the
    // size is unchanged, so this reallocates an identical-size histogram).
    return true;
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
  setColorInputs(inputs: RenderColorInputs): boolean {
    if (!this.hasGeometry()) return false;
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
    return this.is4D && this.paletteSpec === "legacy" && !unchanged;
  }

  /**
   * Replace only the balloon's baked colors. Like the primary palette, an
   * active echo requires a fresh histogram because sumRGB already contains
   * the old colors. With no echo, retain the exact no-work path: the setting
   * cannot affect this session and a later enable arrives via a new `start`.
   */
  setBalloonPalette(palette: PaletteSpec | undefined): boolean {
    if (!this.hasGeometry()) return false;
    if (!this.balloonEcho) {
      this.balloonColorLUT = null;
      return false;
    }
    this.balloonColorLUT =
      palette === undefined ? null : buildPaletteLUT(palette);
    return true;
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
  setFourDView(view: FourDWorkerView): boolean {
    if (
      !this.is4D ||
      !this.hasGeometry() ||
      this.fourDWorkerView === null ||
      sameFourDWorkerView(this.fourDWorkerView, view)
    ) {
      return false;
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
        return false;
      }
      return true;
    }

    this.applyPointTilingViewPolicy();
    return true;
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
  setProjection(projection: Mat4): boolean {
    if (
      this.is4D ||
      !this.hasGeometry() ||
      this.projection === null ||
      sameProjection(this.projection, projection)
    ) {
      return false;
    }
    this.projection = projection;
    return true;
  }

  /** Live kaleidoscope change. Both dimensions rebuild their own prepared
   * game (the 4D path has `postRotations`/base-map bookkeeping of its
   * own, so this is no longer 3D-only) and restart the accumulation. */
  setSymmetry(order: number, plane: SymmetryPlane, twist: number): boolean {
    if (!this.hasGeometry()) return false; // no active session yet.
    if (
      order === this.symmetryOrder &&
      plane === this.symmetryPlane &&
      twist === this.symmetryTwist &&
      this.symmetryBlend === undefined
    ) {
      return false;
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
    // existing accumulation; it has to accumulate afresh.
    return true;
  }

  /** See the `setSystem` command's doc. Re-runs exactly the geometry half
   * of {@link install} (prepare, per-transform colors, GPU slot capacity,
   * point-tiling resolution) against the retained view. */
  replaceSystem(
    cmd: Extract<FlameWorkerCommand, { type: "setSystem" }>,
  ): boolean {
    if (!this.hasGeometry()) return false; // no active session yet.
    if ((cmd.fourD !== undefined) !== this.is4D) {
      this.log(
        "Flame: setSystem refused — the system's dimension differs from the " +
          "session's; the main thread must re-enter the render.",
      );
      return false;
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
      this.colorLUT = buildPaletteLUT(cmd.look.palette);
      this.paletteSpec = cmd.look.palette;
    }
    this.refreshBalloonBall();
    this.resolvePointTiling();
    if (cmd.seed !== undefined) this.rng = mulberry32(cmd.seed);
    return true;
  }

  /** Non-null assertions throughout: only ever called (via
   * `FlameBackendSelection.createBackend`) after `hasGeometry()` has
   * confirmed the 3D fields are populated — the same "trust `start`'s
   * invariant" discipline this method has always applied to the accumulation
   * size and `this.palette`. */
  makeCpuBackend(
    accumulate: typeof accumulateFlame,
    size: FlameFrameSize,
  ): FlameAccumBackend {
    return new CpuFlameBackend(
      accumulate,
      this.prepared!,
      this.projection!,
      size.accumWidth,
      size.accumHeight,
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
   * `fourDView`, and every accumulation populates `fourDColor` through
   * {@link rebuildFourDColor} before any chunk can run). */
  makeCpu4DBackend(size: FlameFrameSize): Cpu4DFlameBackend {
    return new Cpu4DFlameBackend(
      this.prepared4!,
      this.projection4!,
      this.fourDView!,
      size.accumWidth,
      size.accumHeight,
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
   * (a lingering `projection` parameter here would suggest a per-call value
   * where there is only the scene's own). */
  buildGpuBackendRequest(size: FlameFrameSize): GpuBackendRequest {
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
      width: size.accumWidth,
      height: size.accumHeight,
      seed: Math.floor(this.rng() * 0x100000000) >>> 0,
      displayWidth: size.width,
      displayHeight: size.height,
      progressiveFilterRadius: FLAME_FILTER_RADIUS,
    };
  }

  /** The 4D twin of {@link buildGpuBackendRequest}. Non-null
   * assertions per {@link makeCpu4DBackend}'s discipline; `fourDColor` is
   * rebuilt for every accumulation, so the request always carries the
   * CURRENT palette/color-mode dispatch, exactly like the CPU backend. */
  buildGpuBackendRequest4(size: FlameFrameSize): GpuBackendRequest4 {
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
      width: size.accumWidth,
      height: size.accumHeight,
      seed: Math.floor(this.rng() * 0x100000000) >>> 0,
      displayWidth: size.width,
      displayHeight: size.height,
      progressiveFilterRadius: FLAME_FILTER_RADIUS,
    };
  }
}
