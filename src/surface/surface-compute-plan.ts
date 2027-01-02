/**
 * THE SESSION PLAN: everything a compute session derives from its system and
 * settings before it touches the device — kernel text, uniform sizes and
 * per-system buffer contents — the shape a live session is frozen to, and
 * which new system may be swapped in place. Pure and device-free, so the
 * leg verdict worker asks the same questions the renderer does.
 */

import {
  resolveSphereInversionTransportChunkPaths,
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
} from "../look/finite-transport-work";
import { BLOCK_PIECES, blockTree, packBlocks } from "../distance/block-de";
import type { MeshAssetId } from "../shape/mesh-asset";
import { packEscape4GpuMaps } from "../distance/surface-de-gpu-pack4";
import { packEscapeGpuMaps } from "../distance/surface-de-gpu-pack";
import { packSphairaGpuTables } from "../distance/surface-de-gpu-pack-subjects";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../distance/surface-de-gpu-maps";
import {
  packSurfaceGpuOpticsMaps,
  packSurfaceGpuShadeMaps,
} from "../distance/surface-de-gpu-shade";
import {
  SURFACE_GPU_CHAOS_BYTES,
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
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_SPHAIRA_BYTES,
  SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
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
  SURFACE_GPU_SHADE_BYTES,
  SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES,
  SURFACE_GPU_SHADE_LIGHTING_BYTES,
  SURFACE_GPU_SHADE_OPTICS_BYTES,
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_TILING_BYTES,
} from "../distance/surface-de-gpu-layout";
import { surfaceDeKernelWgsl } from "../distance/surface-de-gpu";
import type { SurfaceGpuKernelOptions } from "../distance/surface-de-gpu-options";
import { deHasFolds } from "../distance/surface-de-query";
import { SURFACE_FOLD_BEAM_WIDTH } from "../bounds/surface-de-state";
import { deHasFolds4 } from "../distance/surface-de-query-4d";
import {
  SLAB_COVER_PIECES,
  slabExact4,
  slabSupported4,
} from "../distance/surface-de-4d";
import type { SurfaceMaterialSlots } from "../distance/surface-material-wire";
import {
  SURFACE_OPACITY_PREVIEW_STATES,
  surfaceHasRootOpacity,
  surfaceOpacityStates,
  type SurfaceOpacityState,
} from "../look/surface-opacity";
import { isResolvedLatticeTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";
import { SURFACE_COMPUTE_WORKGROUP_SIZE } from "./surface-compute-batches";
import { surfaceComputePins } from "./surface-compute-pins";
import {
  isDescentTarget,
  isForwardTarget,
  isFourDTarget,
  isMengerTarget,
  isSphairahedronTarget,
  isSphereInversionTarget,
  sphereInversionGpuTablesFor,
  surfaceComputeShadeDeWidth,
  surfaceComputeTargetMeshIds,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";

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
  blockTreeData: ArrayBuffer | null;
  /** The distance library real light compiles behind its own passes, for a
   * thick 4D slice or a thin one, and how many searches one of its distances
   * takes. Generated on demand: most sessions never switch real light on. */
  realLightSource: (thick: boolean) => { code: string; pieces: number };
}

/** Derive a session's {@link SurfaceComputeSessionPlan} — pure, no device:
 * `limits` is the one device fact the codegen reads (the sphere-inversion
 * workgroup table's ceiling). A motion sample can supply `boxSearch` to
 * reuse the live affine program. */
export function surfaceComputeSessionPlan(
  system: SurfaceComputeSessionSystem,
  settings: SurfaceComputeSessionSettings,
  limits: Pick<GPUSupportedLimits, "maxComputeWorkgroupStorageSize">,
  boxSearch?: boolean,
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
  const boxes =
    isDescentTarget(target) && !materials?.optics && boxSearch !== false
      ? blockTree(target.de)
      : null;
  // A motion sample can keep the live shader. Zero is its fallback when
  // the between-sample geometry no longer has a box tree.
  const canHoldBoxSearch =
    boxSearch === true &&
    isDescentTarget(target) &&
    !materials?.optics &&
    !targetHasSchedule &&
    !targetHasCondensation &&
    !targetHasChaos &&
    !targetStateBounds &&
    (target.kind === "ifs" ? !deHasFolds(target.de) : !deHasFolds4(target.de));
  const blockTreeData =
    canHoldBoxSearch || (boxes && boxes.pieces.length <= BLOCK_PIECES)
      ? packBlocks(boxes)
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
    blocks: blockTreeData !== null,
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
    ...(isSphereInversionTarget(target) && !surfaceComputePins().siShapeOff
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
    blockTreeData,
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
  boxSearch: boolean;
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
    boxSearch: plan.blockTreeData !== null,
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

/** Plan `system` for a live session and admit it only at a shape that
 * session can take: the plan to install, or why not. Touches no device. */
export function planSurfaceComputeSwap(
  live: {
    gone: boolean;
    settings: SurfaceComputeSessionSettings | null;
    shape: SurfaceComputeSessionShape | null;
  },
  system: SurfaceComputeSessionSystem,
  limits: Pick<GPUSupportedLimits, "maxComputeWorkgroupStorageSize">,
  holdBoxSearch = false,
):
  | { ok: true; plan: SurfaceComputeSessionPlan }
  | { ok: false; reason: string } {
  if (live.gone) {
    return { ok: false, reason: "the session is gone" };
  }
  if (live.settings === null || live.shape === null) {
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
      live.settings,
      limits,
      holdBoxSearch ? live.shape.boxSearch : undefined,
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
    live.shape,
    surfaceComputeSessionShape(plan),
  );
  return reason === null ? { ok: true, plan } : { ok: false, reason };
}

/** The opacity states a session at `target` draws by flipping flags in
 * `mapsData`. Only a descent reads a map's opacity. */
export function surfaceComputeOpacityStates(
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
export function surfaceComputeMapsKey(
  plan: Pick<SurfaceComputeSessionPlan, "mapsData" | "shadeMapsData">,
): string {
  return [plan.mapsData, plan.shadeMapsData]
    .map((data) =>
      new Uint32Array(data.buffer, data.byteOffset, data.length).join(),
    )
    .join("|");
}
