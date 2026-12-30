import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  SHAPE_TRAP_NO_CROSSING,
  shapeTrapInvNorm,
} from "../shape/shape-trap";
import {
  SHAPE_MARCH_SAFETY,
  shapeMeshIds,
  shapeSdfSource,
  shapeSpecsMeshIds,
} from "../shape/shapes";
import type { ShapeSpec } from "../shape/types";
import { meshSdfAtlasShaderIndex } from "./mesh-sdf-atlas-cache";
import type { MeshAssetId } from "../shape/mesh-asset";
import { resolveSphereInversionTransportChunkPaths } from "../look/finite-transport-work";
import {
  latticeFoldSource,
  tilingFoldSource,
  type ResolvedFiniteTiling,
} from "../shape/tiling";
import { latticePresentationCarrierSource } from "../shape/lattice-march";

import {
  SURFACE_GPU_UNIFORM_MAP_SLOTS,
  SURFACE_COMPUTE_MAX_MAPS,
  SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS,
} from "./surface-de-gpu-layout";
import {
  surfaceChaosWireInfo,
  condensationWireInfo,
  surfaceTilingWireInfo,
} from "./surface-de-gpu-wire";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import {
  wgslFloatLit,
  surfaceMeshSdfWgslSource,
} from "./surface-de-gpu-helpers";

export type SettingsSource = ReturnType<typeof buildSettings>;

export function buildSettings(opts: SurfaceGpuKernelOptions) {
  const {
    mode,
    width,
    workgroupSize,
    sharedFrontier,
    bnbStage2: requestedBnbStage2,
  } = opts;
  // Which descent body. Absent means "fold", so every config
  // that predates the option generates byte-identical source.
  const core = opts.core ?? "fold";
  // Absent means no lens, so every no-lens config generates
  // byte-identical source. Shade support for the affine core and the
  // lens (hit-info bodies + probe composition) landed with the
  // fold-lens port's stage C.
  const lens = opts.lens ?? false;
  // Defined after the slabCover derivation below (the cover disables it).
  const lensPost = opts.lensPost ?? false;
  if (lensPost && !lens) {
    throw new Error(
      "surface-de-gpu: lensPost requires the fold-final lens wrapper",
    );
  }
  if (core === "escape" && lens) {
    // analyzeEscapeSystem refuses final transforms, so no oracle or GLSL
    // arm pins a lensed escape shape — loud beats generating one.
    throw new Error(
      "surface-de-gpu: the escape core cannot take a fold-final lens",
    );
  }
  if (core === "bulb" && lens) {
    // analyzeBulbSystem refuses final transforms for the same reason —
    // the escape arm's throw, one formula over.
    throw new Error(
      "surface-de-gpu: the bulb core cannot take a fold-final lens",
    );
  }
  if (core === "escape4" && lens) {
    // analyzeEscapeSystem4 refuses final transforms exactly as its 3D
    // twin does — and here the refusal is load-bearing beyond taste: the
    // escape4 params block IS the lens4 block's region.
    throw new Error(
      "surface-de-gpu: the escape4 core cannot take a fold-final lens",
    );
  }
  // The 4D cores: one view lift, one params tail, one maps layout. The
  // shared header/entry interpolations below key on this, so an eighth
  // core cannot forget one of them.
  const core4 =
    core === "affine4" ||
    core === "fold4" ||
    core === "escape4" ||
    core === "sphereInv4" ||
    core === "menger4" ||
    core === "sphaira4";
  // The FORWARD cores (escape, bulb and escape4): a forward orbit
  // rather than a descent, so none of the
  // descent helpers and no frontier. The shared header/entry
  // interpolations below key on this the way they key on `core4`, so an
  // eighth core cannot forget one of them. `escape4` is the first core
  // that is BOTH — it takes the 4D tail and the `GpuMap4` layout from the
  // descent cores and the orbit from the 3D escape one.
  const forward = core === "escape" || core === "bulb" || core === "escape4";
  // The SPHERE-INVERSION cores: neither a descent (no inverse maps, no
  // frontier, no descent helpers) nor a forward orbit (no `+ p`, no escape).
  // Every predicate below that the seven shipped cores read evaluates for
  // them exactly as before — pinned by surface-de-gpu-digest.test.ts.
  const siCore = core === "sphereInv" || core === "sphereInv4";
  if (siCore) {
    const refusals: [boolean, string][] = [
      [
        !!opts.lens,
        "a final-transform lens (the scene block has no final transform)",
      ],
      [
        !!opts.balloon,
        "balloon (an inversion-group orbit under a further inversion is unmeasured for the echo's clearance and far-cap rules)",
      ],
      [
        (opts.tiling ?? null) !== null,
        "space tiling (no fixture or look call exists; lattice tiling has no finite ball)",
      ],
      [
        (opts.shapeTrap ?? null) !== null ||
          opts.shapeTrapGeometry?.geometry === true,
        "a shape trap (the escape family's forward-orbit channel)",
      ],
      [
        (opts.condensation?.emitters.length ?? 0) > 0 ||
          (opts.schedule?.scheduleMapCount ?? 0) > 0 ||
          (opts.chaos?.activeStateCount ?? 0) > 0,
        "condensation, a hybrid schedule or xaos (transform-system features)",
      ],
      [
        !!opts.pattern,
        "pattern (not in the first cut: pattern needs a source4 convention)",
      ],
      [
        !!opts.optics && opts.opticsBackend !== "sphereInversion",
        "optics except over its own signed field (the estimator query cannot march a refracted child, and the other backends describe other solids)",
      ],
      [
        !!opts.slabCover,
        "a slab cover (the CPU estimator refuses a thick slice)",
      ],
    ];
    for (const [refused, what] of refusals) {
      if (refused) {
        throw new Error(`surface-de-gpu: the ${core} core refuses ${what}`);
      }
    }
  }
  // The MENGER cores: neither a descent (no inverse maps, no frontier) nor
  // a forward orbit (no `+ p`, no bailout) — the carve chain is bounded
  // work by construction. Bindingless like "bulb"; the whole construction
  // rides the params variant block (twist rows + levels word). The DE is
  // the MengerDE/MengerDE4 the packers take.
  const mengerCore = core === "menger" || core === "menger4";
  if (mengerCore) {
    const refusals: [boolean, string][] = [
      [
        !!opts.lens,
        "a fold-final lens (the carve has no final transform — MengerDE carries none)",
      ],
      [
        !!opts.balloon,
        "balloon (no balloon certificate covers the carve estimator yet)",
      ],
      [
        (opts.tiling ?? null) !== null,
        "space tiling (no tiling wrapper certifies a carve estimator yet)",
      ],
      [
        (opts.shapeTrap ?? null) !== null ||
          opts.shapeTrapGeometry?.geometry === true,
        "a shape trap (the carve has no trap accumulator)",
      ],
      [
        (opts.condensation?.emitters.length ?? 0) > 0 ||
          (opts.schedule?.scheduleMapCount ?? 0) > 0 ||
          (opts.chaos?.activeStateCount ?? 0) > 0,
        "condensation, a hybrid schedule or xaos (transform-system features)",
      ],
      [
        !!opts.slabCover,
        "a slab cover (the carve estimator has no segment cover)",
      ],
    ];
    for (const [refused, what] of refusals) {
      if (refused) {
        throw new Error(`surface-de-gpu: the ${core} core refuses ${what}`);
      }
    }
  }
  // The SPHAIRAHEDRON cores: neither a descent (no inverse maps, no
  // frontier) nor a forward orbit (no `+ p`, no bailout) — the face scan
  // is bounded work by the baked pass cap. The face/term/piece tables
  // ride binding 1 sphTable, the counts the params variant block.
  const sphairaCore = core === "sphaira" || core === "sphaira4";
  if (sphairaCore) {
    const refusals: [boolean, string][] = [
      [
        !!opts.lens,
        "a fold-final lens (the construction has no final transform — SphairahedronDE carries none)",
      ],
      [
        !!opts.balloon,
        "balloon (the union bound composes a heuristic, not a certified bound — the forward families' reason)",
      ],
      [
        (opts.tiling ?? null) !== null,
        "space tiling (no tiling wrapper certifies a fold estimator yet)",
      ],
      [
        (opts.shapeTrap ?? null) !== null ||
          opts.shapeTrapGeometry?.geometry === true,
        "a shape trap (the fold scan has no trap accumulator)",
      ],
      [
        (opts.condensation?.emitters.length ?? 0) > 0 ||
          (opts.schedule?.scheduleMapCount ?? 0) > 0 ||
          (opts.chaos?.activeStateCount ?? 0) > 0,
        "condensation, a hybrid schedule or xaos (transform-system features)",
      ],
      [
        !!opts.slabCover,
        "a slab cover (the scan fold has no segment certificate)",
      ],
    ];
    for (const [refused, what] of refusals) {
      if (refused) {
        throw new Error(`surface-de-gpu: the ${core} core refuses ${what}`);
      }
    }
  }
  // Tiling is a compile gate: finite roots and either arm's analytic clip
  // bake into the source, while the params tail carries the construction code
  // and lattice h. Validate resolver authority before any body text is
  // assembled so malformed options fail before pipeline submission.
  const tilingInfo = surfaceTilingWireInfo(opts.tiling, core4 ? 4 : 3);
  const tiling = tilingInfo?.tiling ?? null;
  const latticeTiling = tilingInfo?.kind === "lattice";
  // The record cap the generated kernel's wire carries (see
  // {@link validateSurfacePhysicalMapCount}'s cap parameter): every descent
  // core packs the runtime-sized storage maps wire, so it carries
  // SURFACE_COMPUTE_MAX_MAPS records in both dimensions — unless this IS
  // the maps-uniform probe, whose fixed `array<GpuMap4, 24>` cannot address
  // more, so its pack refuses above SURFACE_GPU_UNIFORM_MAP_SLOTS instead
  // of silently truncating. `mapsUniform` is structurally inert off the 4D
  // descent cores (its option doc), so the raw option read here agrees with
  // the codegen's own mapsUniform flag wherever either matters.
  const recordCap =
    core4 && (opts.mapsUniform ?? false)
      ? SURFACE_GPU_UNIFORM_MAP_SLOTS
      : SURFACE_COMPUTE_MAX_MAPS;
  let schedule: NonNullable<SurfaceGpuKernelOptions["schedule"]> | null = null;
  if (opts.schedule && opts.schedule.scheduleMapCount !== 0) {
    if (
      !Number.isInteger(opts.schedule.mapCount) ||
      opts.schedule.mapCount < 0 ||
      (opts.schedule.mapCount === 0 && !opts.condensation?.emitters.length) ||
      !Number.isInteger(opts.schedule.scheduleMapCount) ||
      opts.schedule.scheduleMapCount < 1
    ) {
      throw new RangeError(
        `surface-de-gpu: bad hybrid schedule counts A=${opts.schedule.mapCount}, ` +
          `B=${opts.schedule.scheduleMapCount}`,
      );
    }
    if (opts.schedule.mapCount + opts.schedule.scheduleMapCount > recordCap) {
      throw new RangeError(
        `surface-de-gpu: hybrid schedule needs ${
          opts.schedule.mapCount + opts.schedule.scheduleMapCount
        } physical map records; the low-level cap is ${recordCap}`,
      );
    }
    schedule = opts.schedule;
  }
  if (schedule && forward) {
    throw new Error(
      "surface-de-gpu: hybrid schedules are supported only by the " +
        "affine/fold/affine4/fold4 descent cores",
    );
  }
  let chaos: NonNullable<SurfaceGpuKernelOptions["chaos"]> | null = null;
  if (opts.chaos && opts.chaos.activeStateCount !== 0) {
    // Reuse the packer's one validation rule so codegen and the wire cannot
    // disagree about mask length, u32 range, or live-state bits.
    const info = surfaceChaosWireInfo(
      {
        chaos: {
          activeStateCount: opts.chaos.activeStateCount,
          predecessorMasks: opts.chaos.predecessorMasks,
        },
      },
      recordCap,
    );
    chaos = info
      ? {
          activeStateCount: info.activeStateCount,
          predecessorMasks: Array.from(info.predecessorMasks),
        }
      : null;
  }
  if (chaos && forward) {
    throw new Error(
      "surface-de-gpu: graph-directed selection is supported only by the " +
        "affine/fold/affine4/fold4 descent cores",
    );
  }
  const rootHidden = opts.rootHidden === true;
  if (
    rootHidden &&
    core !== "fold" &&
    core !== "affine" &&
    core !== "fold4" &&
    core !== "affine4"
  ) {
    throw new Error(
      "surface-de-gpu: root visibility is supported only by the " +
        "affine/fold/affine4/fold4 descent cores (no other core descends " +
        "maps, so none has a top-level piece to hide)",
    );
  }
  // The flag's lane: the first spare word past each record's p1 data.
  const rootHiddenLane = core4 ? "z" : "y";
  // The descents' gate, one per map loop. Every live chain sits at the loop
  // depth, so the A root is a depth and needs no chain state. Spelled through
  // a helper, so the schedule arm's textual depth rewrite cannot touch it.
  const rootHiddenGate = (indent: string, depth = "depth"): string =>
    rootHidden
      ? `${indent}if (rootHides(j, ${depth})) {
${indent}  continue;
${indent}}
`
      : "";
  // A certificate reads the level below its candidate and an expansion the
  // level below that, so without a B prefix neither can reach the A root
  // (and the certificate carries no depth to ask with).
  const rootHiddenCertGate = (indent: string): string =>
    schedule ? rootHiddenGate(indent) : "";
  const rootHiddenExpandGate = (indent: string): string =>
    schedule ? rootHiddenGate(indent, "depth + 1u") : "";
  const condensationAtRoot = rootHidden
    ? schedule
      ? ", aDepth == 0u"
      : ", depth == 0u"
    : "";
  const rootHiddenHelperText = rootHidden
    ? /* wgsl */ `
// ROOT VISIBILITY (surface-de.ts's surfaceRootHides): opacity 0 on a map
// hides its top-level piece alone, so the map is skipped where it would be
// a chain's first A map and admitted at every level below.
fn rootHides(j: u32, depth: u32) -> bool {
  return depth == ${schedule ? "params.scheduleDepth" : "0u"} && maps[j].p1.${rootHiddenLane} != 0.0;
}
`
    : "";
  // Per-state bounds exist for the AFFINE ladders alone — their oracle
  // (`descend`/`descend4`) is the only one that reads a state ball; a fold
  // frontier's (`descendFold*`) does not. A mismatch would be a silent
  // stride disagreement with the packer, so anything else is loud.
  const stateBounds = opts.stateBounds === true;
  if (stateBounds && core !== "affine" && core !== "affine4") {
    throw new Error(
      "surface-de-gpu: state bounds are supported only by the " +
        "affine/affine4 cores",
    );
  }
  if (stateBounds && !chaos) {
    throw new Error(
      "surface-de-gpu: state bounds require a chaos graph (there is no " +
        "state to bound without one)",
    );
  }
  if (stateBounds && schedule) {
    throw new Error(
      "surface-de-gpu: state bounds are not supported with a hybrid " +
        "schedule (the scheduled levels' bounds, not the state balls, " +
        "govern them)",
    );
  }
  // Stage-2's packed center-specific metadata and stationary-root radii do
  // not certify B levels. Keep the known-safe stage-1 path for schedules.
  // Condensation keeps it too: the skips drop a damped C0 term the oracle
  // folds (descendFold's hoist comment).
  const bnbStage2 =
    requestedBnbStage2 &&
    schedule === null &&
    (opts.condensation?.emitters.length ?? 0) === 0;
  let condensationShapes: readonly ShapeSpec[] | null = null;
  if (opts.condensation && opts.condensation.emitters.length > 0) {
    const codegenCondensation = opts.condensation;
    if (
      !Number.isInteger(codegenCondensation.mapCount) ||
      codegenCondensation.mapCount < 0
    ) {
      throw new RangeError(
        `surface-de-gpu: bad condensation map count ${codegenCondensation.mapCount}`,
      );
    }
    if (schedule && codegenCondensation.mapCount !== schedule.mapCount) {
      throw new RangeError(
        `surface-de-gpu: condensation A count ${codegenCondensation.mapCount} ` +
          `does not match schedule A count ${schedule.mapCount}`,
      );
    }
    const physicalCount =
      codegenCondensation.mapCount +
      (schedule?.scheduleMapCount ?? 0) +
      codegenCondensation.emitters.length;
    if (physicalCount > recordCap) {
      throw new RangeError(
        `surface-de-gpu: schedule+condensation needs ${physicalCount} physical ` +
          `map/emitter records; the low-level cap is ${recordCap}`,
      );
    }
    const info = condensationWireInfo(
      {
        maps: new Array(codegenCondensation.mapCount),
        condensation: {
          emitters: codegenCondensation.emitters,
          depthBand: { minDepth: 0, maxDepth: 0 },
        },
      },
      recordCap,
    )!;
    // Size by the validated shade suffix, not the symmetry-expanded record
    // count, then make every copy agree on its base shape.
    const shapes = new Array<ShapeSpec>(
      info.shadeCount - codegenCondensation.mapCount,
    );
    for (const emitter of codegenCondensation.emitters) {
      const selector = emitter.shadeIndex - codegenCondensation.mapCount;
      const prior = shapes[selector];
      if (prior && prior !== emitter.shape) {
        throw new RangeError(
          `surface-de-gpu: condensation shade ${emitter.shadeIndex} points ` +
            "at multiple ShapeSpecs",
        );
      }
      shapes[selector] = emitter.shape;
    }
    condensationShapes = shapes;
  }
  if (condensationShapes && forward) {
    throw new Error(
      "surface-de-gpu: condensation is supported only by the " +
        "affine/fold/affine4/fold4 descent cores; forward cores refuse it",
    );
  }
  // ...but the escape cores' formula CHAIN rides the maps
  // storage binding — one `GpuMap`/`GpuMap4` per LINK, the descent cores'
  // own layout carrying FORWARD affines (packed by {@link
  // packEscapeGpuMaps} / {@link packEscape4GpuMaps}), because a list is
  // exactly what that binding is for. Bulb is the one bindingless core
  // left: its single map still rides the params variant block.
  const mapsBinding =
    (!forward && !mengerCore) || core === "escape" || core === "escape4";
  // Does any body in this kernel enumerate the fold's INVERSE
  // branches, and so need `foldRadiiOf`? The fold cores do, and so does the
  // lens wrapper around ANY descent core (a fold FINAL is still a fold).
  // The forward cores read their links' lengths straight off the wire —
  // `escape-de.ts` keeps them SQUARED, which is what its orbit wants — so
  // they never derive the branch algebra. Affine kernels stay byte-identical
  // to the source that predates the authored lengths, which is what makes
  // that claim testable.
  const foldRadii = core === "fold" || core === "fold4" || lens;
  // The balloon inverted-union wrapper (THE BALLOON WRAPPER,
  // module doc). Absent means no balloon, so every no-balloon config
  // generates byte-identical source.
  const balloon = opts.balloon ?? false;
  if (balloon && latticeTiling) {
    throw new Error(
      "surface-de-gpu: lattice tiling+balloon is excluded — the infinite " +
        "set has no finite enclosing ball for inversion",
    );
  }
  if (balloon && core === "escape") {
    throw new Error(
      "surface-de-gpu: balloon+escape: excluded — the escape solid's " +
        "interior reaches the ball center, so its echo swallows the " +
        "camera (the escape folds' measured verdict); escape sessions " +
        "render plain",
    );
  }
  if (balloon && core === "bulb") {
    throw new Error(
      "surface-de-gpu: balloon+bulb: excluded — the Mandelbulb's interior " +
        "reaches the ball center exactly as the escape solid's does, so " +
        "its echo swallows the camera (the escape folds' measured " +
        "verdict); bulb sessions render plain",
    );
  }
  if (balloon && core === "escape4") {
    throw new Error(
      "surface-de-gpu: balloon+escape4: excluded — a forward-orbit " +
        "solid's interior reaches the ball center whatever its dimension, " +
        "so its echo swallows the camera (the escape folds' measured " +
        "verdict); escape sessions render plain",
    );
  }
  // The march's status side-channel (option doc). Absent means
  // no side channel, so every config predating it — the bench's march
  // baselines included — generates byte-identical source.
  const statusOut = opts.statusOut ?? false;
  if (statusOut && mode !== "march") {
    throw new Error(
      "surface-de-gpu: statusOut is a march-mode output — only the march " +
        "advances a ray's status, and only the host's active-list rebuild " +
        "reads one",
    );
  }
  // The ground plane — an analytic floor MISS rays classify
  // against in the march (status PLANE inside the fade band) and the
  // shade entry lights with the hit path's penumbra/AO machinery.
  // Absent means no plane, so every config predating it generates
  // byte-identical source.
  const groundPlane = opts.groundPlane ?? false;
  if (groundPlane && balloon) {
    throw new Error(
      "surface-de-gpu: groundPlane+balloon: excluded — the enclosing " +
        "shell has no horizon for a floor to sit on (the GLSL " +
        "arm refuses the same pair)",
    );
  }
  // The escape family's shape-trap color channel (option doc). Absent
  // means no trap, so every trap-free config generates byte-identical
  // source — the compile-gate mechanism, exactly the finish flag's.
  const shapeTrap = opts.shapeTrap ?? null;
  // Geometry is a SECOND compile gate on the same trap. Its band is baked
  // because geometry edits restart the Surface session; the pose and inverse
  // scale remain live in the existing trap block. Keeping this separate from
  // `shapeTrap` is load-bearing for color-only source identity.
  const shapeTrapGeometry =
    opts.shapeTrapGeometry?.geometry === true ? opts.shapeTrapGeometry : null;
  if (shapeTrapGeometry && !shapeTrap) {
    throw new Error(
      "surface-de-gpu: shapeTrapGeometry requires shapeTrap geometry",
    );
  }
  if (shapeTrapGeometry && core === "bulb") {
    throw new Error(
      "surface-de-gpu: shape-trap geometry is excluded from the bulb/power core",
    );
  }
  if (shapeTrapGeometry) {
    const { geometryLevelMin, geometryLevelMax } = shapeTrapGeometry;
    if (
      !Number.isInteger(geometryLevelMin) ||
      !Number.isInteger(geometryLevelMax) ||
      geometryLevelMin < 0 ||
      geometryLevelMax < geometryLevelMin ||
      geometryLevelMax > SHAPE_TRAP_GEOMETRY_LEVEL_MAX
    ) {
      throw new Error(
        `surface-de-gpu: bad shape-trap geometry band ${geometryLevelMin}..${geometryLevelMax}`,
      );
    }
  }
  if (shapeTrap && condensationShapes) {
    throw new Error(
      "surface-de-gpu: condensation+shapeTrap is excluded — condensation " +
        "belongs to descent cores and shapeTrap belongs to forward cores",
    );
  }
  if (shapeTrap && !forward) {
    throw new Error(
      "surface-de-gpu: shapeTrap is the escape family's color channel " +
        "(cores escape/bulb/escape4) — a descent hit-info is a branch " +
        "sweep with no forward orbit for the accumulator to ride",
    );
  }
  // Mesh resources are selected entirely by the baked shape vocabulary,
  // never by a params-wire flag. Trap and condensation are currently
  // exclusive, but derive across both so this seam stays explicit.
  // Source generation itself is eager: the shade-only trap helper is built
  // while assembling every kernel variant, even when that helper is not
  // spliced into eval/march output. Keep a complete slot map for that eager
  // pass, while only declaring/uploading resources in variants that actually
  // evaluate the mesh SDF.
  const sourceMeshIds = [
    ...(shapeTrap ? shapeMeshIds(shapeTrap) : []),
    ...(condensationShapes ? shapeSpecsMeshIds(condensationShapes) : []),
  ];
  const meshIds = [
    ...(shapeTrap && (mode === "shade" || shapeTrapGeometry || opts.glassField)
      ? shapeMeshIds(shapeTrap)
      : []),
    ...(condensationShapes ? shapeSpecsMeshIds(condensationShapes) : []),
  ];
  const meshSdfHelperText =
    meshIds.length > 0 ? `${surfaceMeshSdfWgslSource(meshIds)}\n` : "";
  const meshIndex = (id: MeshAssetId): number =>
    meshSdfAtlasShaderIndex(sourceMeshIds, id);
  const tilingFoldText = tiling
    ? latticeTiling
      ? `${latticeFoldSource("wgsl", core4 ? 4 : 3, "tilingFold")}\n`
      : `${tilingFoldSource(
          (tiling as ResolvedFiniteTiling).info,
          "wgsl",
          "tilingFold",
        )}\n`
    : "";
  // The lattice arm's finite-presentation carrier — the SAME emitted text
  // the GLSL tracers carry (lattice-march.ts's carrier source): the
  // world-3D observation sphere intersected with the attractor-y slab.
  // The interval bounds the march; the contains predicate makes
  // out-of-carrier probe taps open space so the artificial window never
  // becomes geometry, casts a shadow or contributes AO. Inert (absent)
  // for every non-lattice program, which keeps their text byte-identical.
  const latticeCarrierText = latticeTiling
    ? `${latticePresentationCarrierSource(core4 ? 4 : 3, "wgsl")}\n`
    : "";
  const tilingClipText = tiling?.clip
    ? `${shapeSdfSource(tiling.clip, "wgsl", "tilingClipSdf")}\n`
    : "";
  // Per-slot finish lighting (option doc). Absent means the fixed
  // Blinn-Phong lines, so every config predating the option generates
  // byte-identical source; no throw anywhere — the flag composes with
  // every core and wrapper, and is STRUCTURALLY inert outside shade mode
  // (every splice below lands in shade-emitted text alone).
  const finish = opts.finish ?? false;
  // The independent pattern gate (option doc): the shared pattern body,
  // the hit-info's source4 member, and the calibration quartet's
  // ShadeParams member all key on this flag alone.
  const pattern = opts.pattern ?? false;
  const lighting = mode === "shade" && (opts.lighting ?? false);
  const realLight = mode === "shade" && (opts.realLight ?? false);
  if (realLight && (lighting || (opts.optics ?? false))) {
    throw new Error(
      "surface-de-gpu: real light replaces the classic shading entry, so it " +
        "takes neither the authored-light entry nor the glass transport",
    );
  }
  // The optical transport gate (option doc): shade-mode only, structurally
  // inert elsewhere — and structurally EXCLUSIVE with the cinematic
  // lighting entry, which owns the same hit path's output.
  const optics = mode === "shade" && (opts.optics ?? false);
  // The pentagrid floor's gate (option doc): the floor PATTERN is a look
  // field — its 32-float wire rides the shade struct's gated tail and its
  // body splices beside the checker branch — so the flag keys the TEXT, not
  // the pattern value: a floor session compiles it whenever the plane arm
  // is on, and a live pattern edit never regenerates kernels. Structurally
  // inert outside shade mode (every splice lands in shade-emitted text
  // alone) and refused without the plane — there is no floor to paint.
  const floorPattern = mode === "shade" && (opts.floorPattern ?? false);
  if (floorPattern && !groundPlane) {
    throw new Error(
      "surface-de-gpu: the floor pattern arm needs the ground plane — there is no floor to paint",
    );
  }
  if (optics && lighting) {
    throw new Error(
      "surface-de-gpu: the optical transport replaces the hit path and cannot compose with the cinematic lighting entry",
    );
  }
  // Exact dielectric transport uses the sphere-inversion membership field.
  if (
    optics &&
    (opts.opticsBackend !== "sphereInversion" ||
      (core !== "sphereInv" && core !== "sphereInv4"))
  ) {
    throw new Error(
      "surface-de-gpu: the sphere-inversion transport backend needs the sphere-inversion cores — the displayed set IS the optical solid",
    );
  }
  // The exact finite DDA uses its qualified oracle allowance. The lower
  // estimator guard prices an expensive distance-march boundary query;
  // applying it to the DDA truncated otherwise valid finite optical paths.
  const transportMaxPaths =
    opts.transportMaxPaths ?? SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS;
  if (!Number.isInteger(transportMaxPaths) || transportMaxPaths < 1) {
    throw new RangeError(
      "surface-de-gpu: transportMaxPaths must be a positive integer",
    );
  }
  // The same-trace continuation (option docs): the finite backend's, and
  // the sphere-inversion glass backend's over the generic path stride.
  const transportChunkPaths = optics
    ? resolveSphereInversionTransportChunkPaths(
        opts.sphereInversionTransportChunkPaths ?? 0,
      )
    : 0;
  const transportChunk = transportChunkPaths > 0;
  const siGlassChunk = transportChunk;
  const transportLog = siGlassChunk && opts.transportLog !== false;
  if (opts.transportLog === true && !siGlassChunk)
    throw new Error(
      "surface-de-gpu: transportLog is a sphere-inversion glass continuation option",
    );
  const siExactNormal = opts.sphereInversionExactNormal === true;
  if (siExactNormal && !optics)
    throw new Error(
      'surface-de-gpu: sphereInversionExactNormal requires opticsBackend "sphereInversion"',
    );
  if (
    (opts.sphereInversionShape || opts.sphereInversionWorkgroupTable) &&
    core !== "sphereInv" &&
    core !== "sphereInv4"
  )
    throw new Error(
      "surface-de-gpu: sphereInversionShape/WorkgroupTable are sphere-inversion core options",
    );
  if (opts.sphereInversionWorkgroupTable && !opts.sphereInversionShape)
    throw new Error(
      "surface-de-gpu: sphereInversionWorkgroupTable requires sphereInversionShape",
    );
  const material = finish || pattern;
  // The hit-info constructor's pattern member: WGSL value constructors
  // are all-or-none, so under the pattern gate every core's full-member
  // constructor gains the source4 placeholder (zeroed — the core fills it
  // before returning, and the balloon rename extends the SAME text).
  const source4CtorArg = pattern ? ", vec4f(0.0)" : "";
  // The shape trap's hit-info constructor member, appended LAST (after the
  // pattern member; the balloon members never co-exist with it — every
  // forward core throws under balloon — so the balloon rename strings stay
  // untouched text). 1.0 is the far value; the bodies overwrite it.
  const trapCtorArg = shapeTrap ? ", 1.0" : "";
  // Tiling-only shading attribution: the outer wrapper fills the folded
  // chamber point so height/radius/pattern repeat with the chamber content,
  // while normals, lighting and fog keep using the visible world position.
  const tilingCtorArg = tiling ? ", vec4f(0.0)" : "";
  const balloonCtorArg = balloon ? ", vec3f(0.0), 0.0" : "";
  // The trap's per-body splices — the ONE formula (`shape-trap.ts`'s
  // shapeTrapCandidate/shapeTrapValue) in its f32 formulation, emitted only
  // into the three forward hit-info orbits. `-1e+30` is
  // SHAPE_TRAP_NO_CROSSING, interpolated so the two sides cannot drift.
  const trapDecl = shapeTrap
    ? /* wgsl */ `
  var trapBest = 1.0e30;
  var trapCross = ${SHAPE_TRAP_NO_CROSSING};`
    : "";
  // (pointExpr, indexExpr) -> the per-step accumulator lines, placed right
  // after the rings/sheets min-tracks so the trap reads exactly the orbit
  // points they read.
  const trapStep = (point: string, idx: string): string =>
    shapeTrap
      ? /* wgsl */ `
    let tCand = trapCandidate(${point}, ${idx});
    trapBest = min(trapBest, tCand);
    if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < params.trapP.z) {
      trapCross = tCand;
    }`
      : "";
  const trapFinal = shapeTrap
    ? /* wgsl */ `
  info.shapeTrap = trapValue(trapBest, trapCross);`
    : "";
  // Geometry's one posed local-SDF helper. It is emitted beside the value
  // body in every mode so eval/march can use it; shade's color accumulator
  // calls the SAME helper, keeping the pose transform and SDF evaluation in
  // one definition. Color-only keeps its historical helper text below
  // untouched and never emits this block.
  const trapGeometryHelperText =
    shapeTrap && shapeTrapGeometry
      ? `${shapeSdfSource(shapeTrap, "wgsl", "trapShapeSdf", { meshIndex })}
// Shared posed local SDF for shape-trap color and geometry. The similarity's
// value factor is deliberately NOT restored here: color normalizes this local
// value, while geometry divides it by invScale at the post-link dr.
fn trapLocalSdf(pOrbit: vec3f) -> f32 {
  let td = pOrbit - vec3f(params.trapR0.w, params.trapR1.w, params.trapR2.w);
  let tl = vec3f(
    dot(params.trapR0.xyz, td),
    dot(params.trapR1.xyz, td),
    dot(params.trapR2.xyz, td),
  ) * params.trapP.x;
  return trapShapeSdf(tl);
}

`
      : "";
  const trapGeometryDecl = shapeTrapGeometry
    ? /* wgsl */ `
  var trapDistance = 1.0e30;`
    : "";
  const trapGeometryStep = (point: string, idx: string): string =>
    shapeTrapGeometry
      ? /* wgsl */ `
    if (${idx} >= ${shapeTrapGeometry.geometryLevelMin}u && ${idx} <= ${shapeTrapGeometry.geometryLevelMax}u) {
      let trapLocalDistance = trapLocalSdf(${point});
      trapDistance = min(
        trapDistance,
        (${wgslFloatLit(SHAPE_MARCH_SAFETY)} * trapLocalDistance) / (params.trapP.x * dr),
      );
    }`
      : "";
  // The trap's shade-mode helpers: the BAKED shape SDF (per-spec codegen,
  // `shapes.ts`'s shapeSdfSource — the create-time-geometry decision) plus
  // the candidate/finalize pair mirroring `shape-trap.ts`'s
  // shapeTrapCandidate/shapeTrapValue term for term. The normalizer is a
  // baked literal from the ONE shared definition (`shapeTrapInvNorm`), so
  // the kernel and the resolver cannot disagree; everything LIVE rides the
  // appended trap params block.
  const trapHelperText = shapeTrap
    ? `${shapeTrapGeometry ? "" : shapeSdfSource(shapeTrap, "wgsl", "trapShapeSdf", { meshIndex })}
// Step stepIdx's trap candidate at orbit point pOrbit — escape-de.ts's
// shapeTrapCandidate in f32: pose inverse WITHOUT the value factor
// (distances in the shape's own local units), normalized by the baked
// bounding radius so the channel is scale-relative, then the
// fade-by-index weight.
fn trapCandidate(pOrbit: vec3f, stepIdx: u32) -> f32 {
${
  shapeTrapGeometry
    ? `  return trapLocalSdf(pOrbit) * ${wgslFloatLit(shapeTrapInvNorm(shapeTrap))} *
    (1.0 + params.trapP.w * f32(stepIdx));`
    : `  let td = pOrbit - vec3f(params.trapR0.w, params.trapR1.w, params.trapR2.w);
  let tl = vec3f(
    dot(params.trapR0.xyz, td),
    dot(params.trapR1.xyz, td),
    dot(params.trapR2.xyz, td),
  ) * params.trapP.x;
  return trapShapeSdf(tl) * ${wgslFloatLit(shapeTrapInvNorm(shapeTrap))} *
    (1.0 + params.trapP.w * f32(stepIdx));`
}
}

// escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
// approach; threshold mode sweeps the first crossing over [0, threshold]
// and reads 1.0 when no candidate ever dipped under the bar (the
// resolver floors the threshold, so the division is total).
fn trapValue(best: f32, cross: f32) -> f32 {
  if (params.trapP.y < 0.5) {
    return clamp(best, 0.0, 1.0);
  }
  if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
    return 1.0;
  }
  return clamp(cross / params.trapP.z, 0.0, 1.0);
}

`
    : "";
  const foldCore = core === "fold" || core === "fold4";
  const vecF = core4 ? "vec4f" : "vec3f";
  const vecU = core4 ? "vec4u" : "vec3u";
  return {
    mode,
    width,
    workgroupSize,
    sharedFrontier,
    opts,
    core,
    lens,
    lensPost,
    core4,
    forward,
    siCore,
    mengerCore,
    sphairaCore,
    tilingInfo,
    tiling,
    latticeTiling,
    schedule,
    chaos,
    rootHidden,
    rootHiddenLane,
    rootHiddenGate,
    rootHiddenCertGate,
    rootHiddenExpandGate,
    condensationAtRoot,
    rootHiddenHelperText,
    stateBounds,
    bnbStage2,
    condensationShapes,
    mapsBinding,
    foldRadii,
    balloon,
    statusOut,
    groundPlane,
    shapeTrap,
    shapeTrapGeometry,
    meshSdfHelperText,
    meshIndex,
    tilingFoldText,
    latticeCarrierText,
    tilingClipText,
    finish,
    pattern,
    lighting,
    realLight,
    optics,
    floorPattern,
    transportMaxPaths,
    transportChunk,
    siGlassChunk,
    transportLog,
    siExactNormal,
    material,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
    trapDecl,
    trapStep,
    trapFinal,
    trapGeometryHelperText,
    trapGeometryDecl,
    trapGeometryStep,
    trapHelperText,
    foldCore,
    vecF,
    vecU,
  };
}
