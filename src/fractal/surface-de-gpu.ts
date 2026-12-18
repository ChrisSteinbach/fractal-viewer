import {
  BACKGROUND_SHAPE_WGSL,
  backgroundShapeSource,
} from "./background-shape";
import {
  BULB_ITERATIONS,
  BULB_POWER,
  BULB_STEP_SCALE,
  type BulbDE,
} from "./bulb-de";
import {
  condensationMeshDeclaredStrideCap,
  condensationTraversalDepth,
} from "./condensation-de";
import {
  PENTAGRID_FLOOR_WGSL,
  PENTAGRID_UNIFORM_FLOATS,
  pentagridFloorAlbedoSource,
  type FloorPentagrid,
} from "./pentagrid-floor";
import {
  condensationSolidWgslSource,
  validateCondensationSolidWire,
  type CondensationSolidWire,
} from "./condensation-solid-gpu";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
  type EscapeDE,
} from "./escape-de";
import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  SHAPE_TRAP_NO_CROSSING,
  shapeTrapInvNorm,
  type ResolvedShapeTrap,
} from "./shape-trap";
import { SYM_PLANE_CODE4, type EscapeDE4 } from "./escape-de-4d";
import { MENGER_STEP_SCALE, type MengerDE } from "./menger-de";
import type { MengerDE4 } from "./menger-de-4d";
import {
  SPHAIRAHEDRON_FOLD_CAP,
  SPHAIRAHEDRON_FUDGE,
  SPHAIRAHEDRON_POLE_FLOOR,
  SPHAIRAHEDRON_STEP_SCALE,
  SPHAIRAHEDRON_TRAP_NORM,
} from "./sphairahedron";
import type { SphairahedronDE } from "./sphairahedron-de";
import type { SphairahedronDE4 } from "./sphairahedron-de-4d";
import {
  SHAPE_MARCH_SAFETY,
  shapeMeshIds,
  shapeSdfSource,
  shapeSpecsMeshIds,
  type ShapeSpec,
} from "./shapes";
import {
  activeMeshSdfAtlas,
  meshSdfAtlasShaderIndex,
} from "./mesh-sdf-atlas-cache";
import type { MeshAssetId } from "./mesh-shapes";
import {
  ESCAPE_FACTOR,
  FOOTPRINT_DEPTH_FLOOR,
  SPHEREFOLD_MID_MIN_R,
  SURFACE_LENS_SWIRL,
  SYM_PLANE_CODE,
  type SurfaceDE,
} from "./surface-de";
import { swirlLensShaderSource } from "./swirl-lens-shader";
import { inversionDistanceShaderSource } from "./inversion";
import {
  FINITE_SOLID_GENERAL_MAX_LEVEL,
  FINITE_SOLID_GENERAL_MAX_MAPS,
  FINITE_SOLID_HALF_EXTENT,
  FINITE_SOLID_MAX_LEVEL,
  FINITE_SOLID_MEDIUM_OPAQUE,
} from "./finite-solid";
import {
  FINITE_TRANSPORT_BUFFER_HEADER_BYTES,
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_POOL_PASS_MASK,
  SPHERE_INVERSION_POOL_RAY_BITS,
  SPHERE_INVERSION_POOL_RAY_MASK,
  SPHERE_INVERSION_POOL_SPEC_BIT,
  SPHERE_INVERSION_SPEC_STORED,
  FINITE_TRANSPORT_RUNNING,
  FINITE_TRANSPORT_WORK_HEADER_BYTES,
  SPHERE_INVERSION_TRANSPORT_LOG_CAP,
  SPHERE_INVERSION_TRANSPORT_LOG_ENTRY_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_HEADER_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_REGION_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_SLOTS,
  resolveFiniteTransportChunkPaths,
  resolveSphereInversionTransportChunkPaths,
} from "./finite-transport-work";
import {
  SURFACE_GPU_PARAMS4_FINITE_BYTES,
  SURFACE_GPU_PARAMS_FINITE_BYTES,
  type FiniteSolidGeneralWire,
  finiteSolidDisplaySource,
  finiteSolidGeneralDisplaySource,
  finiteSolidGeneralTransportSource,
  finiteSolidTransportSource,
} from "./surface-finite-solid-gpu";
import {
  type FiniteCompositeDescent,
  type FiniteSolidCompositeWire,
  finiteCompositeDescentSource,
  finiteCompositeHitInfoSource,
  finiteCompositeStructFields,
  finiteCompositeTransportSource,
  finiteCompositeWrapperSource,
  SURFACE_GPU_PARAMS4_FINITE_COMPOSITE_BYTES,
  SURFACE_GPU_PARAMS_FINITE_COMPOSITE_BYTES,
  validateFiniteCompositeWire,
  writeFiniteCompositeBlock,
} from "./surface-finite-composite-gpu";
import {
  SPHERE_INVERSION_GPU_POLE_FLOOR,
  SPHERE_INVERSION_GPU_SLACK,
  sphereInversionWgslSource,
} from "./surface-sphere-inversion-gpu";
import type {
  SphereInversionGpuTables,
  SphereInversionWgslShape,
} from "./surface-sphere-inversion-gpu";
import {
  SPHERE_INVERSION_STEP_SCALE,
  sphereInversionGenerationSlots,
} from "./sphere-inversion";
import {
  SWIRL_BALLOON_STRIDE_TRANSITION,
  validatedSwirlLensRadius,
  validatedSwirlLensLipschitz,
} from "./swirl-lens";
import {
  radiusBandInvRange,
  SLAB_COVER_PIECES,
  slabSupported4,
  type SurfaceDE4,
} from "./surface-de-4d";
import {
  SURFACE_FINISH_WGSL,
  surfaceFinishShadeSource,
} from "./surface-finish";
import { surfacePatternShadeSourceWgsl } from "./surface-pattern-shade";
import {
  SURFACE_LIGHTING_LANE_COUNT,
  surfaceLightingLanes,
  type SurfaceLighting,
  type SurfaceLightingRuntime,
} from "./surface-lighting";
import { surfaceLightingShaderSource } from "./surface-lighting-shader";
import {
  isResolvedLatticeTiling,
  isCanonicalResolvedLatticeTiling,
  latticeFoldSource,
  LATTICE_TILING_CODE,
  TILING_GROUP_INFO,
  tilingFoldSource,
  tilingGroupCode,
  tilingReflectionWalls,
  tilingSlabSource,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
} from "./tiling";
import { latticePresentationCarrierSource } from "./lattice-march";
import {
  surfaceMaterialLanes,
  surfaceMaterialOpticsLanes,
  type ResolvedSurfaceMaterial,
} from "./surface-material-wire";
import {
  DIELECTRIC_ANCHOR_ENVELOPE_REL,
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_DISTORTION_NORMAL_REL,
  DIELECTRIC_ENVIRONMENT_BOUND,
  DIELECTRIC_ERROR_BUDGET,
  DIELECTRIC_INITIAL_BRANCH_THETA,
  DIELECTRIC_MAX_PROCESSED_PATHS,
  DIELECTRIC_MAX_STACK,
  DIELECTRIC_QUERY_MAX_STEPS,
  DIELECTRIC_REPLAY_PASSES,
  dielectricOpticsSource,
} from "./surface-dielectric";
import type { Vec3 } from "./types";

/**
 * WebGPU (WGSL) fold-DE kernel — the wavefront spike for brief §3.7
 * (`docs/fold-de-performance-brief.md`), gated in by the fold-DE cost
 * instrumentation's measured verdict: the WebGL fold tracer is
 * OCCUPANCY-bound (superlinear settle time in frontier width: w4 400s →
 * w6 1059s, w8+ unbounded on Iris Xe), not ALU-bound (the full
 * branch-and-bound cut bought ~14% at equal width). The suspected
 * mechanism is the `FOLD_W = 12` dynamically indexed per-thread frontier
 * (~672 bytes) spilling to scratch memory.
 *
 * This module carries the WGSL source generator and the buffer-packing
 * layer, following the `flame.ts` ↔ `flame-gpu.ts` oracle discipline one
 * render mode over: the kernel mirrors `surface-de.ts`'s
 * {@link estimateDistance} — the `descendFold` refine=FALSE path, exactly
 * the estimator the fold GLSL marches (surface-de.ts MIRROR NOTE) — term
 * for term, and `src/app/gpu-bench/` pins it against that CPU oracle on
 * real query points before any timing is trusted.
 *
 * SEVEN KERNEL CORES below (`core`; the fold-lens compute port added the
 * second, the escape port the third and — its 4D cut — the fourth, the
 * 4D fold-branch sweep the fifth, the bulb kernel the sixth, the 4D
 * escape lift the seventh) — plus the sphereInv(4), finite(4), menger(4)
 * and sphaira(4) pairs, each documented in its own section further down:
 * FIFTEEN cores in all, so recount this module before asserting any total.
 * Which estimator a system is entitled to is decided exactly as on the
 * CPU — its BASE maps for the two 3D descents AND for the two 4D ones
 * (`deHasFolds` / `deHasFolds4`), the escape gate for the forward fold
 * loop and the bulb gate for the forward triplex-power one,
 * with the 4D gate (`analyzeSurfaceSystem4`) admitting the pair:
 *
 * - `core: "fold"` (the default, and every config that predates the
 *   fold-lens port) emits the width-`width` fold frontier above —
 *   `descendFold` refine=false, the estimator the fold GLSL marches.
 * - `core: "affine"` emits the width-4 REFINED ladder instead: A/B beam
 *   chains plus the rank-3/4 V1/V2 validity slots, with the refined sibling
 *   certificate `refinedCert` on every escaped sibling — `surface-de.ts`'s
 *   `descend` refine=TRUE, i.e. {@link estimateDistanceRefined}, which is
 *   what `surface-material.ts`'s affine arm (its `#else` body, the f32
 *   formulation this port follows line for line) marches. Reusing the fold
 *   frontier for affine maps would NOT be the same estimator (width 12 vs
 *   the ladder's 4, no refinement), so a second body is the only shape that
 *   keeps the term-for-term discipline.
 * - `core: "escape"` is not a descent at all: it emits
 *   `escape-de.ts`'s {@link estimateEscapeDistance} — the FORWARD fold
 *   orbit with the Buddhi/Rrrola scalar derivative, `DE = |v| / dr` —
 *   in the `SURFACE_ESCAPE` GLSL arm's f32 formulation, for exactly the
 *   systems `analyzeEscapeSystem` admits (one or more non-contracting
 *   pure folds; the IFS gate's complement). The orbit CYCLES through
 *   the document's whole formula chain — link `i mod n`,
 *   `+ p` and the bailout test after EACH link, one `GpuMap` per link on
 *   the maps storage binding ({@link packEscapeGpuMaps}), `mapCount` the
 *   link count and `maxDepth` still PASSES (`maxDepth * n` single-link
 *   steps) — with the kaleidoscope a query-space wedge fold off
 *   `symOrder`/`symPlane`. A link may also be a POWER map:
 *   `EscapeLinkKind` 4 is the triplex 8th power (this file's own
 *   `bulbPow8`, shared with the bulb core rather than copied) and 5 the
 *   quaternion square, so the fold pair's `kind != 2` / `kind != 1`
 *   dispatch — exhaustive by NEGATION over {1, 2, 3} alone — sits behind a
 *   `kind < 4u` GUARD in both the value and hit-info bodies; a kind that
 *   reached it unguarded would silently run both folds, which is the same
 *   hazard the bulb core's own bullet cites. The head link still rides the
 *   208..271 VARIANT block of the params uniform ({@link
 *   packEscapeGpuParams}) as frozen layout ballast the bodies no longer
 *   read — with ONE live word in it: `escParams.w` carries
 *   `EscapeDE.logEstimate`, the chain-level choice between `r / dr` and
 *   the Böttcher `0.5·r·ln r / dr` a power link's super-exponential
 *   escape needs. Its hit-info trap gained the matching second
 *   interpolant, picked by the DEGREE of the link that produced the
 *   terminal radius.
 *   `width`/`sharedFrontier`/
 *   `bnbStage2`/`shadeDeWidth` are all inert (no frontier, no branch
 *   fan, no probe — the GLSL arm's shape), and a
 *   fold-final `lens` THROWS (the escape gate refuses final
 *   transforms; nothing pins that shape).
 * - `core: "bulb"` is the escape core's SIBLING, one
 *   formula over: `bulb-de.ts`'s {@link estimateBulbDistance} — the
 *   FORWARD triplex-power orbit `y <- M V(y) + y_0` with the Böttcher
 *   log estimate `0.5·|y|·ln|y| / dr` — for exactly the systems
 *   `analyzeBulbSystem` admits (single pure `bulb` map at weight 1,
 *   flat, non-singular, no final, no kaleidoscope). A SIXTH core rather
 *   than a fourth `foldKind` on the escape one: the escape bodies
 *   dispatch on `kind != 2` / `kind != 1`, so a new kind value would
 *   silently run BOTH folds. Everything structural is the escape core's:
 *   the one forward map rides the 208..271 VARIANT block ({@link
 *   packBulbGpuParams}), the maps storage binding is NOT DECLARED,
 *   `width`/`sharedFrontier`/`bnbStage2`/`shadeDeWidth` are inert,
 *   `maxDepth` is the orbit's iteration budget (`BULB_ITERATIONS` full,
 *   preview-clamped through the same `run.maxDepth` door), and a
 *   fold-final `lens` THROWS (the bulb gate refuses final transforms
 *   too). THREE terms carry more than their weight and every one of
 *   them is invisible to an identity-or-rotation fixture, so the bench
 *   pins them with a uniformly SCALED system: `dr` seeds at
 *   `sigma_max(M)` (not 1 — `dy_0/dp` IS `M`), the recurrence's
 *   trailing `+ sigma_max(M)` is `escape-de.ts`'s `+ 1` carried through
 *   `M` (and FLOORS `dr`, which matters here because `8|y|⁷` shrinks
 *   wherever `|y| < 1`), and the estimate reads `|y|` — the PRE-power
 *   vector — never `|v|`. Its hit-info trap is the continuous escape
 *   count in the power-map form (the classic
 *   `log(log r / log R) / log n`, not the fold arm's constant-factor
 *   `log(r/R)/log(growth)`).
 * - `core: "affine4"` (that 4D cut) is the affine ladder ONE
 *   DIMENSION UP: `surface-de-4d.ts`'s `estimateDistance4Refined` — the
 *   width-4 refined beam with the rank-3/4 validity slots over 4×4+t
 *   inverse maps — for the systems `analyzeSurfaceSystem4` admits, i.e.
 *   the estimator `surface-material-4d.ts` marches. The public
 *   signature stays `surfaceDE(pIn: vec3f, …)`: the VIEW LIFT lives in
 *   the body's own prologue (`q = rotorInv · vec4f(pIn, w0)`, the GLSL
 *   tracer's uInvRotor line), the slice-thickness slab rides a per-chain
 *   half-extent vec4f seeded from rotorInv's w column × sliceHalfW, and
 *   the kaleidoscope sweeps ONE backward-step 4×4 instead of
 *   the 3D (cos, sin) pair. Pack with {@link packSurface4GpuParams}
 *   (the 208.. tail IS this core's variant block — rotor, sector step,
 *   4D final lens, w0/sliceHalfW — and `visibleRadius` packs the
 *   SLICE-ADJUSTED sliceVisR so the shared march entry's sphere gate is
 *   the 4D GLSL's, textually unchanged) and {@link packSurfaceGpuMaps4}
 *   (binding 1 is `array<GpuMap4>` here). Same inert options as
 *   "affine" (the ladder is fixed at the oracle's `beamWidth` 4; no
 *   frontier, no probe), `footprint` THROWS at pack (the 4D oracle has
 *   no cone-footprint cap; hosts pass 0), and a fold-final `lens`
 *   wraps it in `descendLens4`'s branch sweep at refine=TRUE (the 4D
 *   lens arm: this core IS the refined estimator, so its root descents
 *   take the inner cutoff — THE FOLD-LENS WRAPPER below).
 * - `core: "fold4"` (the 4D fold-branch sweep) is the FOLD frontier one
 *   dimension up — `surface-de-4d.ts`'s `descendFold4` refine=FALSE,
 *   behind the identical view lift — for the 4D systems whose BASE maps
 *   fold (`deHasFolds4`, the CPU's own routing key). refine=false is
 *   3D's fold-core precedent, not a shortcut: the fold GLSL marches the
 *   plain estimator, and phase 1 measured refinement a value no-op on
 *   pure-fold systems. FOUR DELTAS from the 3D fold core, all the
 *   oracle's: the branch fans are 81 boxfold / 3 spherefold / 243
 *   mandelbox (`b = selX + 3·selY + 9·selZ + 27·selW`, mandelbox
 *   `b = boxIndex + 81·sphereIndex`, so the sphere branch turns over
 *   every 81st index and the mid-branch shell guard skips `b += 80`);
 *   every radius is `segmentRadius4` (the slice-thickness slab, per-axis
 *   region-distance relaxation included); the kaleidoscope sweeps ONE
 *   backward-step 4x4; and there is NO bound centre and NO cone-
 *   footprint depth cap (the loop runs plain `params.maxDepth`). Pack
 *   exactly like "affine4". `width` and `shadeDeWidth` are LIVE (the
 *   frontier and its width-1 shading probe); `sharedFrontier` and
 *   `bnbStage2` are inert by 3D's measured verdicts — shared frontier
 *   2-3.3x slower, stage-2 skips 1.4-1.6x slower — so this core emits the
 *   private frontier and the stage-1 floor prune ALONE. The skips are value
 *   no-ops, so agreement against the oracle is untouched by their
 *   absence. `lens` wraps it in the SAME `descendLens4` sweep at
 *   refine=FALSE: the wrapper hands this core cutoff
 *   0, exactly the CPU's `refine ? innerCutoff : 0`.
 * - `core: "escape4"` is the FORWARD escape-time orbit one
 *   dimension up — `escape-de-4d.ts`'s `estimateEscapeDistance4`, for
 *   exactly the systems `analyzeEscapeSystem4` admits (a non-flat chain
 *   of folds and quaternion squares that does not all contract; the 4D
 *   IFS gate's complement). It is BOTH a 4D core and a FORWARD one, and
 *   that combination is the whole of its novelty: it takes the 4D tail's
 *   rotor prologue (`rotorInv · vec4f(p, w0)`) and the `GpuMap4` maps
 *   layout from the descent cores, and its orbit, its params-block
 *   scalars and its colors-only hit-info from the 3D escape core. Three
 *   things fall away with the dimension: no `bulbPow8` (a triplex power
 *   has no fourth component, so `analyzeEscapeSystem4` refuses a `bulb`
 *   link and the `kind` dispatch is folds + the FULL quaternion square),
 *   no slab (a forward orbit cannot thread a segment — `sliceHalfW`
 *   packs 0), and no lens (an escape chain has no final transform, which
 *   is what lets its params block reuse lens4's region). The
 *   kaleidoscope is the query-space wedge fold, generalised to all six
 *   planes — the one place this core reads a `symPlane` the 3D one
 *   cannot. `width`/`sharedFrontier`/`bnbStage2`/`shadeDeWidth` are
 *   inert, `lens` and `balloon` throw, and `groundPlane` composes.
 * - `core: "menger"` / `core: "menger4"` are the twisted mod-Menger
 *   CARVE cores — `menger-de.ts`/`menger-de-4d.ts`'s single-chain carve
 *   estimator, for the sessions the `mengerTwist` block routes (the
 *   block REPLACES the transform system as the subject). Neither a
 *   descent nor a forward orbit: the carve chain is bounded work by
 *   construction (`maxDepth` LEVELS of sawtooth + carve, each an
 *   isometry away from exactness — the module doc of the oracles carries
 *   the lower-bound argument and the measured step scale 1.0), so there
 *   is no frontier, no orbit bailout, and no chaotic-orbit classifier on
 *   the bench legs. Bindingless like "bulb"; the whole construction
 *   rides the params VARIANT block — 3D: the twist's rows in the escape
 *   head-link interleave (208..255) + the (levels, twistFlag, 0, 0) word
 *   at 256; 4D: the lens4 region (the construction word at 464, the
 *   SO(4) rows + offset at 480..559). The twist flag reads 0 exactly
 *   when the resolved twist is trivial (the classic sponge) — the
 *   flag-lane lesson's own rule — and the body's skip branch is
 *   value-exact against the oracle's unconditional application (the
 *   identity mat-vec is exact). The 4D core sits behind the shared view
 *   lift (`liftMenger4`), packs `sliceHalfW` 0 with a nonzero THROW (the
 *   carve has no segment cover), and `menger` 3D composes the ground
 *   plane; `lens`, `balloon`, tiling, a shape trap and the
 *   transform-system features THROW, each with its reason. The hit-info
 *   trap is the WINNING level's fraction, normalized by the FULL level
 *   count in the variant word — the preview-clamped `maxDepth` is the
 *   loop budget, a different number under the preview tier, which is why
 *   that word exists.
 * - `core: "sphaira"` / `core: "sphaira4"` are the SPHAIRAHEDRON cores —
 *   `sphairahedron-de.ts`/`-4d.ts`'s IIS fold + accumulated-Jacobian
 *   estimate, for the sessions the `sphairahedron` block routes (the
 *   third subject-replacing block, after the sphere inversion and the
 *   Menger carve). The fold is a PASS-RESTART face scan — per pass, scan
 *   the faces in the construction's order (scan order is PART of the
 *   algorithm once faces intersect); a face sphere holding the point on
 *   its removed side inverts it (λ ×= R²/|p−c|²), a violated wall
 *   reflects it; passes repeat until a clean one or the cap
 *   ({@link SPHAIRAHEDRON_FOLD_CAP}, baked — a numerical guard, never an
 *   object parameter, so it is NOT preview-clamped: clamping passes
 *   would make far queries decision-unreliable). Bounded work by the
 *   cap, so there is no frontier, no orbit bailout and no chaotic-orbit
 *   classifier — the legs gate fail=0 like the carve's. NOT bindingless:
 *   the face system is a VARIABLE construction (≤ 6 faces, ≤ 8 tile
 *   terms), so it rides binding 1 re-typed `sphTable: array<vec4f>` —
 *   one vec4 pair per face/term (coords in A, `[r_or_h, kind, sense]` in
 *   B; dim-generic, 3D zero-pads the coordinate's w), the tile pieces as
 *   `[start, length, 0, 0]` vec4s at the tail — while the params VARIANT
 *   block carries only the counts vec4u (208 in 3D / 464 in 4D, padded
 *   under the shared plane/balloon block's frozen offset, the
 *   sphereInv/escape4 shape). `maxDepth` is inert (packed, never read —
 *   the loop budget is the baked cap), `footprint` throws (bounded
 *   work), the transform-system features, tiling, a shape trap and the
 *   balloon THROW (the union bound composes a heuristic — the forward
 *   families' reason), `groundPlane` composes, and `sliceHalfW` packs 0
 *   with a nonzero THROW at pack (a segment through an inversion bends —
 *   no certificate, the escape4/menger4 reason). The estimate applies
 *   the fudge itself ({@link SPHAIRAHEDRON_FUDGE}, measured — the march
 *   step scale packs 1, the fudge IS the damping) and takes NO cutoff:
 *   λ is not monotone, so there is no transportable running minimum —
 *   cutoff is accepted for signature parity and ignored, every return
 *   the cutoff-0 result. The hit-info's `firstChoice` is the fold's
 *   LAST-MOVE FACE (the per-face color source; one shade slot per face,
 *   clamped to slot 0 when the fold never moved) and `trap` the move
 *   count over {@link SPHAIRAHEDRON_TRAP_NORM} — the study's depth-color
 *   arm on the app ramp. The 4D core sits behind the shared view lift
 *   (`liftSphaira4`); no fragment mirror exists for it (the escape4
 *   verdict, three families running).
 *
 * All bodies share the public signature — `surfaceDE(pIn, cutoff,
 * li)` — so the mode entry points below are textually identical
 * whichever core is picked. The two 3D DESCENT cores additionally share the
 * descent PROLOGUE text (lens, sphere bound, bail threshold, the
 * cone-footprint depth cap) for the same reason `renameToProbe` exists: one
 * text cannot drift from itself; the two 4D cores share the same prologue
 * SHAPE (view lift, slab seed, 4D lens, sphere bound, bail threshold)
 * written per body, since only one of them carries a frontier to seed.
 * (The two FORWARD cores deliberately have NO prologue — those are
 * inverse-descent concepts, and their GLSL arms
 * replace the descent bodies wholesale.) `core: "affine"` IGNORES `width` (the
 * ladder is fixed at the oracle's production `beamWidth` 4),
 * `sharedFrontier` and `bnbStage2` (the unrolled ladder has no frontier
 * arrays and no fold branches to bound), and it declares no workgroup
 * storage ({@link surfaceGpuWorkgroupBytes} returns 0). The fold-lens
 * port's stage A shipped it eval/march-only with a shade throw; its stage C
 * replaced the throw with the affine hit-info descent below, so every mode
 * serves every core today.
 *
 * Lens-only kind 4 adds qualified swirl to this same wrapper in both
 * dimensions: one exact inverse, then one untouched core evaluation scaled
 * by the certified global inverse-Lipschitz bound for acceptance. Balloon
 * marches carry a separate certified echo stride, combining the local swirl
 * certificate and inversion of the core's empty ball; the primary fractal
 * retains its established stride. The existing lens tag at
 * 256/544 stores 4; the unused fold lengths at 272/560 store its pre-swirl
 * radius in x, the CPU-certified global denominator G in y, zero in z,
 * and the post sigma in w. No offset moves. Primary hit acceptance divides
 * its whole epsilon by the same G; dither, shading and material pixel
 * footprints remain unchanged. Inverse arithmetic shares
 * swirl-lens-shader.ts with GLSL; the global bound is built only on the CPU.
 * recursive swirl maps and nonzero 4D swirl slabs remain refused.
 *
 * THE FOLD-LENS WRAPPER (`lens`, that port's stage B) lifts `descendLens` —
 * the CPU route for `foldFinal` systems — over EITHER core. The chosen
 * descent body is emitted with its declaration token-renamed `fn
 * surfaceDE(` → `fn surfaceDECore(` — {@link renameToProbe}'s
 * mechanism playing `surface-material.ts`'s `#define surfaceDE
 * surfaceDECore` move; neither body calls itself, so the declaration
 * site is the whole rename — and a new `surfaceDE` wrapper emitted
 * after it owns the public signature, so the mode entries' call sites
 * stay textually untouched. The wrapper enumerates the lens fold's
 * inverse branches (27 boxfold / 3 spherefold / 81 mandelbox — kind and
 * count are RUNTIME uniform reads, like the fold body's per-map kind
 * switch: one pipeline per session, the GLSL variant's shape) and seeds
 * one core descent per surviving branch; the region-floor prune, sphere-
 * certificate prune, visible-sphere pin, spherefold shell guard (with
 * the mandelbox `b += 26` box-expansion skip) and the
 * `min(best, cutoff) / factor` inner-cutoff contract are the oracle's,
 * value-exact, term for term — `SURFACE_FOLD_LENS`'s GLSL sweep is the
 * f32 formulation reference. The cores run their no-lens path verbatim:
 * `de.final` is null whenever `de.foldFinal` is set, so the packer's
 * identity-final fallback and `finalSigmaMin` 1 hold automatically, and
 * the REAL lens rides the appended params block below. Which core a
 * lens system wraps follows its BASE maps (`deHasFolds`), exactly the
 * CPU's inner routing — lens-over-affine mirrors
 * {@link estimateDistanceRefined} and lens-over-fold mirrors
 * {@link estimateDistance}, each still "the estimator the GLSL marches"
 * for its class. `lens: false` (and absent) generates byte-identical
 * source to the pre-lens generator for every config.
 *
 * THE 4D ARM lifts the same wrapper to `core:
 * "affine4"`/`"fold4"` as `descendLens4` (surface-de-4d.ts), with three
 * deltas the 3D text has no room for:
 *
 * - THE WRAPPER OWNS THE VIEW LIFT. 3D's cores take world points and
 *   keep their signatures untouched under the lens; the 4D cores derive
 *   their 4D query in their own PROLOGUE, so the sweep would redo the
 *   rotor apply per branch and — worse — could not hand a branch its
 *   transported preimage at all. Under the lens the prologue's lift and
 *   slab seed hoist into the wrapper, once, and the core's signature
 *   becomes `surfaceDECore(qIn: vec4f[, qExt: vec4f], cutoff, li)` (the
 *   hit-info and probe twins likewise). Everything after that line is
 *   the no-lens body's own text: the cores keep their `finalApply4`
 *   lines, which the packer's IDENTITY final rows make a bit-exact
 *   no-op ({@link packSurface4GpuParams}, `final` null whenever
 *   `foldFinal` is set — 3D's invariant one dimension up).
 * - THE REFINE SEAM. `descendLens4` routes its root descents
 *   `hasFolds ? descendFold4(…, refine ? innerCutoff : 0) : refine ?
 *   descend4Refined(…, innerCutoff) : descend4(…)`, and each kernel core
 *   mirrors ONE arm: "affine4" is the REFINED estimator, so it takes the
 *   march-epsilon inner cutoff `min(best, cutoff) / factor`; "fold4" is the
 *   PLAIN frontier, so it takes 0. Swapping them would silently mirror an
 *   estimator no oracle pins.
 * - THE 4D QUANTITIES. 81/3/243 branch fans with the four-digit box code
 *   (mandelbox sphere branch every 81st index, shell guard skipping
 *   `b += 80u`), `segmentRadius4` in place of every `length` so a
 *   slice-thickness slab rides through the lens (boxfold lenses only —
 *   `slabExact4`, which the packer now enforces), and an ORIGIN-anchored
 *   visible ball at the FULL 4D radius `params.visRadius4`, NOT the
 *   frozen `visibleRadius` slot this core fills with the slice-adjusted
 *   march gate. The lens itself rides the params block APPENDED past the
 *   4D tail ({@link SURFACE_GPU_PARAMS4_LENS_BYTES}), declared in the
 *   `Params` struct only under the lens, so every no-lens 4D kernel's
 *   text stays byte-identical.
 *
 * THE BALLOON WRAPPER (`balloon`) composes `balloon-de.ts`'s
 * `estimateBalloonDistance` — the inverted-union scene
 * `min(DE(p), (|p−c|/rho)·DE(I(p)))`, the SURFACE_BALLOON GLSL arm's
 * WGSL twin — over the compiled variant's PUBLIC names: the lens
 * mechanism one level further out. After the (optional) lens composition
 * produces the block owning `surfaceDE`/`surfaceDEProbe`/
 * `surfaceDEHitInfo`, those publics rename `…Fractal` and an appended
 * wrapper owns the public names, so the mode entries' call sites stay
 * textually untouched and ANY 3D descent variant (fold/affine, lens or not)
 * composes. The shell term's inner cutoff scales by the inverse of its
 * value factor (`cutoff / scale`), preserving the march-epsilon cutoff
 * contract verbatim (the oracle's module doc carries the argument). Tap
 * routing is the GLSL arm's: march/normal/AO ride the union, the SHADOW tap
 * calls `…Fractal` directly (the balloon receives shadows, never casts
 * them), and the hit-info wrapper argmin-routes to the winning term's
 * own query point (ties → fractal), reporting it as `colorPos` for the
 * height/radius color sources. Balloon mode also swaps the march
 * entry's visible-sphere gate for the oracle's far cap and the shade
 * entry's defensive no-intersection miss for a clamped fog origin
 * (march-entry semantics decided on the oracle). Balloon
 * params ride the appended {@link SURFACE_GPU_PARAMS_BALLOON_BYTES}
 * block — {@link packSurfaceGpuParams}'s third argument. The two FORWARD
 * cores THROW (a forward-orbit solid's interior reaches the ball center,
 * so its echo swallows the camera — the measured verdict for the escape
 * folds, re-measured on the Mandelbulb rather than inherited; those
 * sessions render plain, `core: "escape4"` included), and balloon +
 * nonzero footprint throws at pack. Absent or false generates
 * byte-identical source to the pre-balloon generator for every config.
 *
 * THE 4D DESCENT CORES COMPOSE WITH IT, and the wrapper
 * text is unchanged to do so — which is the semantic decision, not an
 * implementation convenience. Every core shares the public
 * `surfaceDE(pIn, cutoff, li)` signature over a MARCHED 3D point, and a
 * 4D core's body lifts that point to `(p, w0)` and applies the rotor in
 * its own prologue. So wrapping it inverts in the sliced 3D space and the
 * echo is the inversion of exactly what is drawn — SLICE-THEN-INVERT,
 * following the explorer echo's precedent, rather than the slice of a 4D
 * inversion (the two agree wherever the ball's centre lies on the slice,
 * which for this origin-anchored ball is `w0 = 0`). Its params ride the
 * appended {@link SURFACE_GPU_PARAMS4_BALLOON_BYTES} block.
 *
 * TWO FRONTIER VARIANTS, selected at source-generation time so the bench
 * can A/B them with everything else held equal:
 *
 * - `sharedFrontier: false` — the frontier lives in function-scope
 *   (private) arrays, the direct WGSL analog of the GLSL variant whose
 *   occupancy collapse the fold-DE cost instrumentation measured. This
 *   is the CONTROL.
 * - `sharedFrontier: true` — the frontier lives in workgroup shared
 *   memory, banked per thread (no cross-thread sharing, no barriers),
 *   TRANSPOSED so slot `s` of thread `li` sits at `s*WG + li`:
 *   consecutive threads touch consecutive words, which keeps shared-local
 *   accesses conflict-friendly. This is brief §3.7's direct fix for
 *   factor C. Budget: 14 arrays × width × workgroupSize × 4 bytes
 *   ({@link surfaceGpuWorkgroupBytes}) — at width 12 × WG 32 that is
 *   21 504 bytes, above WebGPU's 16 384-byte default limit, so the bench
 *   must request `maxComputeWorkgroupStorageSize` at device acquisition
 *   (nothing else in this repo does; the flame backend's requiredLimits
 *   comment applies).
 *
 * STAGE-2 BRANCH-AND-BOUND (`bnbStage2`): the fold descent's stage-2
 * skips are deliberately CPU-only in the GLSL (every encoding tried
 * pushed the Mesa/Iris link over the watchdog cliff). WGSL has no such
 * link cliff, so here they are a generation flag: `false` reproduces the
 * shipped GLSL body exactly; `true` adds the skips, which are VALUE
 * no-ops (bit-identical on the CPU gauntlet), so both variants pin
 * against the same oracle. The A/B answers the GLSL attempt's open
 * question on a compiler stack that can actually run it.
 *
 * MARCH MODE mirrors `scripts/erosion-repro.harness.ts`'s `march()` (the
 * canonical GLSL-march emulator), gridless: sphere gate at
 * `1.02 × visibleBoundingRadius` (origin-centered, like the GLSL), cone
 * eps `max(pixelEps·t, boundingRadius·SURFACE_GPU_HIT_FLOOR)`, hit on
 * `d < eps`, `t += d·stepScale`, full-tier budget. Ray state persists in
 * a storage buffer across bounded dispatches (`stepsThisPass` per pass),
 * and the host compacts the active list between passes — brief §3.7's
 * "compaction every N steps", which is also what keeps every submission
 * bounded (the kernel-confirmed i915 preemption-timeout lesson).
 *
 * MARCH RAY DERIVATION (`rays`, march mode only): `"pose"` (default)
 * keeps the bench baseline — NDC pixel centers against the pose basis,
 * byte-identical output to the pre-shade-split generator. `"unproject"`
 * derives rays the GLSL tracer's way — near/far clip points through
 * `shade.invProjView` (ShadeParams binds at 4 in this variant), with
 * `params.ro` doubling as uCamPos and the pose basis fields
 * (right/up/fwd/tanHalf/aspect) IGNORED — plus the tracer's march-start
 * hash dither (flags bit0; off for agreement runs). That is the app
 * path, where inset/centered-projection parity matters. Either way the
 * march writes RAY STATES ONLY, never pixels.
 *
 * MARCH STATUS SIDE-CHANNEL (`statusOut`): the host compacts the
 * active list from ONE field of the ray state — the status — so reading
 * the whole `states` buffer back to get it costs 16 B per FRAME ray a
 * sweep where 4 B per ACTIVE ray would do. With the flag set the march
 * additionally writes each dispatched ray's post-pass status as a `u32`
 * at its own SLOT in the active list (binding 5) — the array the host is
 * rebuilding — from every exit, the two sphere-gate early-outs and the
 * defensive non-ACTIVE guard included. A pure side channel: nothing
 * reads it back on the device, so the ray states, the pixels and every
 * measured quantity are what they were, which is what lets the bench
 * baselines stay byte-identical with the flag off.
 *
 * SHADE MODE (`shadeRays`) is the split's other half: one
 * dispatch over a host-compacted list of TERMINAL rays (status HIT /
 * MISS / EXHAUSTED; `itemCount` is the BATCH length, not the frame's ray
 * count). Misses and exhausted rays write the background gradient; hits
 * recompute the unproject + sphere gate for the fog origin and run the
 * full `surface-material.ts` `main()` shade — greedy width-1 hit-info
 * descent (the fold shading overload's colors), tetrahedron normal,
 * soft shadow, AO, linear-space lighting, depth fog — term for term.
 * Shading is the EXPENSIVE half (hit-info descent + 4 normal + up-to-32
 * shadow + 5 AO `surfaceDE` calls, all at on-surface positions): the
 * earlier march+shade megakernel rode it on whichever march pass a ray
 * terminated in, so a mass-hit pass became one unbounded submission —
 * measured 1.1-5.3 s per pass and LOST THE DEVICE at full depth/budgets
 * (the i915 ~7.5 s watchdog, the preemption hang's failure class).
 * Separate entry points let the HOST size shade batches, so every
 * shading submission is bounded — that lesson applied to shading, not
 * just marching.
 *
 * SHADE PROBE WIDTH (`shadeDeWidth`): those on-surface probe evals
 * dominate END-TO-END fold frame cost (the compute path's landing
 * verdict), yet normal/shadow/AO are QUALITATIVE effects — they light a
 * hit the full-width march already certified, never decide geometry. In
 * shade mode, `shadeDeWidth` (when set and ≠ `width`) emits a second
 * descent `surfaceDEProbe` at that frontier width — the identical body
 * derived from the same template by token rename, so the two descents
 * cannot drift; width 1 is the old greedy descent, `surface-de.ts`'s
 * kept-for-tests vocabulary — and the probe taps call it while the
 * hit-info descent (already greedy width-1) and every other mode stay
 * untouched. The probe frontier is ALWAYS function-scope private arrays
 * regardless of `sharedFrontier`: narrow arrays are registers, which is
 * the point, and workgroup budgets stay a main-descent-only concern
 * ({@link surfaceGpuWorkgroupBytes} is unchanged). Absent or equal to
 * `width`, the generated source is byte-identical to the pre-probe-split
 * generator. Quality/timing A/B lives in `src/app/gpu-bench/`'s shade
 * A/B leg, images + march/shade split, since no CPU shading oracle
 * exists to pin against.
 *
 * Scope: BASE fold/affine maps + kaleidoscope sector sweep + affine
 * final lens; and the FOLD final lens — `lens: true` wraps any DESCENT core
 * in `descendLens`'s branch sweep (both 3D cores; both 4D cores as
 * `descendLens4` — THE FOLD-LENS WRAPPER above), with the lens fields
 * appended to the params uniform. A fold final's own post-affine is
 * compile-gated by `lensPost`: its inverse is appended after every older
 * optional tail, then applied before the lens sweep (and only its inverse
 * linear part is applied to a 4D slab half-extent). Footprint under a lens stays out ({@link
 * packSurfaceGpuParams} throws for 3D; the 4D packer refuses ANY
 * footprint already — the app path always passes 0). Stage C
 * finished the shade half: a per-core hit-info descent (the affine one
 * ports its GLSL twin's TRAJECTORY, colors only — the value side never
 * steers the ladder), and under the lens the hit-info renames to
 * `surfaceDEHitInfoCore` behind an argmin-sweep wrapper while the probe
 * (fold core only — the affine core ignores `shadeDeWidth`, like its
 * GLSL arm) gets the same sweep text renamed onto `surfaceDEProbeCore`.
 * Modes "eval" and "march" (rays "pose") are the original spike's
 * bench baselines (`src/app/gpu-bench/` pins them) and their generated
 * source is unchanged by the shade split; march rays "unproject" plus
 * mode "shade" are the GLSL tracer's mirror halves for the app
 * integration program.
 *
 * BYTE LAYOUT CONTRACT (pinned by surface-de-gpu.test.ts):
 *
 * Params uniform — {@link SURFACE_GPU_PARAMS_BYTES} = 288 bytes:
 *   offset  0  vec3f boundCenter          12  f32 boundingRadius
 *          16  f32  escapeRadius          20  f32 stepScale
 *              (per-core meaning: the descent/bulb cores' outer-sphere
 *              2R versus the escape cores' ORBIT BAILOUT
 *              ESCAPE_TIME_RADIUS — the one per-step test that may not
 *              read the grown ball)
 *          24  f32  visibleRadius         28  f32 slowestSigma
 *          32  f32  stepCos               36  f32 stepSin
 *          40  u32  symOrder              44  u32 symPlane (0=yz,1=xz,2=xy)
 *          48  u32  mapCount              52  u32 maxDepth
 *          56  u32  itemCount             60  u32 stepsThisPass
 *          64  f32  cutoff                68  f32 footprint (0 = off)
 *          72  u32  marchSteps            76  f32 pixelEps
 *          80  f32  hitFloorEps           84  u32 rasterWidth
 *          88  u32  rasterHeight          92  f32 focusDepth
 *          96  vec3f finalM row0         108  f32 finalT.x
 *         112  vec3f finalM row1         124  f32 finalT.y
 *         128  vec3f finalM row2         140  f32 finalT.z
 *         144  vec3f ro                  156  f32 finalSigmaMin
 *         160  vec3f right               172  f32 tanHalf
 *         176  vec3f up                  188  f32 aspect
 *         192  vec3f fwd                 204  f32 fogDensity (former
 *              pad1 — the depth-fog density multiplier every core's
 *              shade entry reads, {@link SurfaceGpuRunParams.fogDensity}
 *              defaulting to 1 when the caller omits it)
 *         208..287 — the VARIANT block, keyed on the kernel config
 *              (mutually exclusive by construction; zeros when neither
 *              variant is active, and the plain kernels' Params struct
 *              still ends at 208 — binding the larger buffer is valid,
 *              a struct never reads past its own size):
 *          · `lens: true`:
 *              208 vec3f lensM row0   220 f32 lensT.x
 *              224 vec3f lensM row1   236 f32 lensT.y
 *              240 vec3f lensM row2   252 f32 lensT.z
 *              256 vec4f lensParams — (foldKind as f32, invW, absW,
 *                  sigmaMin), the GLSL `uLensParams` order.
 *              272 vec4f lensFold — the lens fold's three
 *                  AUTHORED lengths (minRadius, fixedRadius, boxLimit)
 *                  plus postSigmaMin (1 when no post), `resolveFoldRadii`'s
 *                  own output plus the outer-space scale for fold region
 *                  floors. The wrapper re-derives the branch algebra
 *                  through the generated `foldRadiiOf`, which is
 *                  `surfaceFoldRadii` field for field; zeros when there
 *                  is no lens, which the wrapper never reads.
 *          · `core: "escape"` — the HEAD LINK's forward map in
 *              the same interleave:
 *              208 vec3f escM row0    220 f32 escT.x
 *              224 vec3f escM row1    236 f32 escT.y
 *              240 vec3f escM row2    252 f32 escT.z
 *              256 vec4f escParams — (kind as f32, w, derivGrowth,
 *                  logEstimate as f32), the GLSL `uEscParams` order plus
 *                  the slot that spare word was reserved for. `escT` is
 *                  the map's PRE-fold offset; the per-iteration offset is
 *                  the query point itself (the Mandelbrot form),
 *                  so no wire field carries it. The `.w` lane is the ONE
 *                  live word of this block — 0 reads the
 *                  terminal radius as `r / dr`, 1 as the Böttcher
 *                  `0.5·r·ln r / dr` (`EscapeDE.logEstimate`, true
 *                  exactly when some link is a POWER map). It belongs
 *                  HERE and not on the maps binding because it is one
 *                  number per CHAIN, read once after the orbit: making it
 *                  depend on which link happened to terminate would put a
 *                  step across every boundary between the two forms.
 *              272 vec4f padF — the lens block's fold-lengths slot, PAD
 *                  here: this core's links carry their own lengths on the
 *                  maps binding, and the slot exists so the shared
 *                  plane/balloon block below lands at ONE offset across
 *                  every 3D core.
 *              The KERNEL reads every link — the head
 *              included — from the maps storage binding below, and this
 *              block is layout ballast: its offsets are frozen (the
 *              ground-plane block lands at 288 behind it) and it cannot
 *              drift from the list, `EscapeDE`'s flat fields being
 *              `links[0]`'s by construction. `symOrder`/`symPlane` in the
 *              frozen block carry the query-space wedge fold (not a
 *              sector sweep — the `stepCos`/`stepSin` pair stays inert),
 *              and `mapCount` the LINK COUNT the orbit cycles through.
 *          · `core: "bulb"` — the escape block's interleave
 *              one formula over, and the whole `BulbDE` fits it: the
 *              map is `m`/`t` and everything else is two scalars, so
 *              the block ends at the frozen 272 exactly like escape's:
 *              208 vec3f bulbM row0   220 f32 bulbT.x
 *              224 vec3f bulbM row1   236 f32 bulbT.y
 *              240 vec3f bulbM row2   252 f32 bulbT.z
 *              256 vec4f bulbParams — (sigmaMax, bailout, 0, 0), the
 *                  GLSL `uBulbParams` order plus two packed-zero
 *                  spares. `bulbT` is the map's PRE-power offset (the
 *                  textbook Mandelbulb is `t = 0`); the per-iteration
 *                  offset is `y_0 = M p + t`, derived in the body from
 *                  the query point itself (the Mandelbrot form), so no
 *                  wire field carries it. `bailout` is the ORBIT's ball
 *                  and is NOT the frozen block's `boundingRadius`,
 *                  which stays the query-space marching ball
 *                  (`BulbDE.boundingRadius`, ~1.1-1.35) — the one place
 *                  this core's wire differs from escape's, where the
 *                  two happened to be the same number. `BULB_POWER` is
 *                  baked into the body, never packed (triplex
 *                  multiplication is not associative, so every power
 *                  needs its own closed form — bulb-de.ts's
 *                  `BULB_POWER` doc).
 *              272 vec4f padF — the escape core's pad again; the bulb has
 *                  no fold at all.
 *          · `core: "menger"` — the carve construction's variant block,
 *              the escape head-link lanes' own interleave:
 *              208 vec3f menM row0    220 f32 menT.x (twistB.x)
 *              224 vec3f menM row1    236 f32 menT.y
 *              240 vec3f menM row2    252 f32 menT.z
 *              256 vec4f menParams — (levels as f32, twistFlag, 0, 0).
 *                  The rows ALWAYS pack (they are the construction, and
 *                  the family's default twist is never the identity); the
 *                  flag reads 0 exactly when the resolved twist is
 *                  trivial (the classic sponge), the flag-lane lesson's
 *                  own rule. `levels` is the FULL carve depth the
 *                  hit-info's trap normalizes the winning level by —
 *                  the preview-clamped `maxDepth` in the frozen block is
 *                  the LOOP budget, a different number under the preview
 *                  tier.
 *              272 vec4f padF — the escape core's pad again; the carve
 *                  has no fold and no lens.
 *          · `core: "menger4"` — the SAME 464..575 region, the
 *              4D VARIANT block's other occupant beside escape4, exactly
 *              {@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES} = 576 bytes:
 *              464 vec4f men4Params — (levels as f32, twistFlag, 0, 0),
 *                  the 3D word one dimension up.
 *              480 vec4f men4TwistR0..R3 (..543) — the SO(4) rows,
 *                  ROW-MAJOR bytes of the matrix the body applies
 *                  (`q <- R q + b` per level).
 *              544 vec4f men4TwistB (..559) — the offset in `q <- R q + b`
 *                  form (b = R·off, the DE's own pre-composition).
 *              560..575 pad — so the shared plane block lands at 576 for
 *                  every 4D core. `lens` and `balloon` throw, and
 *                  `sliceHalfW` packs 0 with a nonzero THROW at pack (the
 *                  carve estimator has no segment cover).
 *          · `balloon: true` — the 3D block GROWS: {@link
 *              SURFACE_GPU_PARAMS_BALLOON_BYTES} = 320 bytes total. The
 *              struct declares the lens variant block UNCONDITIONALLY
 *              (zero-filled by the packer when no lens — the buffer was
 *              always the full base size; only the struct declaration
 *              ended early), so these land at the FROZEN offset 288
 *              (the lensFold quartet moved it up from 272):
 *              288 vec3f balloonCenter
 *              300 f32  balloonRho — MARGINED (`buildBalloon`'s divisor)
 *              304 f32  balloonR — world units
 *              308 f32  balloonFar — BALLOON_FAR_CAP_RHO · raw ball
 *                  radius (the march far cap past the center)
 *              312 f32  padB0        316 f32 padB1   (packed zero)
 *              Never combined with the escape or 4D variants (codegen
 *              throws).
 *          · `core: "affine4"` (the 4D cut) — the variant block
 *              GROWS: {@link SURFACE_GPU_PARAMS4_BYTES} = 464 bytes
 *              total. Every matrix is four row-vec4s holding the
 *              ROW-MAJOR bytes of the matrix the body APPLIES
 *              (`dot(rowN, v)` — no column-major reasoning anywhere;
 *              the packer performs the one real transpose, pose rotor →
 *              world-to-attractor, exactly `setSurfaceView4`'s dance):
 *              208 vec4f rotorInv row0..row3   (..271)
 *              272 vec4f stepBack4 row0..row3  (..335)
 *              336 vec4f final4M row0..row3    (..399) — identity when
 *                  no final, like the 3D finalM rows
 *              400 vec4f final4T
 *              416 f32 w0             420 f32 sliceHalfW
 *              424 f32 final4SigmaMin 428 f32 visRadius4
 *              432 vec4f radiusCenter4
 *              448 f32 radiusMinD     452 f32 radiusInvRange
 *              456 f32 pad4a          460 f32 pad4b   (packed zero)
 *              In this core the frozen block's `visibleRadius` carries
 *              the SLICE-ADJUSTED sliceVisR (the slab's widest 3D
 *              shadow, surface-material-4d.ts's march gate — what the
 *              sphere gate, shadow clamp and fog want), `visRadius4`
 *              keeps the FULL 4D visible radius (the HEIGHT color
 *              source's slice-INVARIANT normalizer, and
 *              `descendLens4`'s visible ball), the radiusCenter4/
 *              radiusMinD/radiusInvRange trio is `SurfaceDE4.radiusBand`
 *              on the wire (the RADIUS color source normalizes
 *              the hit's center-relative 4D distance over the visible
 *              set's own [minD, maxD] band, `buildColors4`'s radius
 *              convention — still slice/rotor-invariant, the band is an
 *              attractor-frame constant), and `boundCenter` packs
 *              the origin (the 4D oracle is origin-anchored by
 *              construction).
 *          · a 4D core under `lens: true` — the tail
 *              GROWS again, APPENDED past 464: {@link
 *              SURFACE_GPU_PARAMS4_LENS_BYTES} = 576 bytes total, and
 *              {@link packSurface4GpuParams} returns exactly this size
 *              for a post-free `foldFinal`:
 *              464 vec4f lens4M row0..row3   (..527)
 *              528 vec4f lens4T
 *              544 vec4f lens4Params — (foldKind as f32, invW, absW,
 *                  sigmaMin), the GLSL `uLensParams` order again.
 *              560 vec4f lens4Fold — the 3D `lensFold` quartet
 *                  at the 4D block's own offset.
 *              The cores' own final4M/final4T rows still pack
 *              IDENTITY/0 here (`final` is null whenever `foldFinal` is
 *              set), so the core bodies run their no-lens arithmetic
 *              and the wrapper alone applies the lens.
 *          · `lensPost: true` — the fold-final post inverse is appended
 *              LAST, after every older enabled feature tail. With no other
 *              optional tail its offsets/totals are:
 *              3D: 288 vec3f row0 + invT.x, 304 row1 + invT.y,
 *                  320 row2 + invT.z; 336 bytes total.
 *              4D: 576 vec4f rows0..3, 640 vec4f invT; 656 bytes total.
 *              Absent post means no bytes and byte-identical source.
 *          · `core: "escape4"` — the SAME 464..575 region, the
 *              4D VARIANT block's other occupant, {@link
 *              SURFACE_GPU_PARAMS4_ESCAPE_BYTES} = 576 bytes total:
 *              464 vec4f esc4Params — (logEstimate as f32, 0, 0, 0). One
 *                  number per CHAIN, read once after the orbit, exactly
 *                  as the 3D core's `escParams.w` is; the links
 *                  themselves ride the maps binding
 *                  ({@link packEscape4GpuMaps}) and nothing is packed
 *                  here as head-link ballast, because this block was
 *                  written after the chain reached the shader mirrors
 *                  rather than frozen before it.
 *              480..575 pad (packed zero) — the block's tail, so the
 *                  shared plane block below lands at ONE offset across
 *                  every 4D core, the `padF` argument of the 3D cores
 *                  one dimension up. Mutually exclusive with lens4 by
 *                  construction: an escape chain has no final transform.
 *              In this core the tail's `stepBack4` rows and
 *              `final4M`/`final4T` pack IDENTITY (no sector sweep — the
 *              kaleidoscope is a query-space wedge fold off
 *              `symOrder`/`symPlane` in the frozen block — and no final
 *              lens), and `sliceHalfW` packs 0: a forward orbit cannot
 *              thread a segment, so the app clamps the slice thickness
 *              for these sessions (`escape-de-4d.ts`'s NO SLAB
 *              paragraph). `visibleRadius` and `visRadius4` both carry
 *              the bailout ball, slice-adjusted and full respectively,
 *              exactly as they do for a descent core.
 *          · `balloon: true` on a 4D core — the 3D balloon
 *              block at the 4D block's own offset, {@link
 *              SURFACE_GPU_PARAMS4_BALLOON_BYTES} = 608 bytes total,
 *              with the variant block above declared UNCONDITIONALLY
 *              (zero-filled by the packer when there is no lens) so it
 *              lands at the frozen 576:
 *              576 vec3f balloonCenter   588 f32 balloonRho
 *              592 f32  balloonR         596 f32 balloonFar
 *              600 f32  padB0            604 f32 padB1
 *              The inversion is a 3D operation on the MARCHED point,
 *              before the body's rotor lift — the slice-then-invert
 *              semantics the 4D lift decided on (the explorer echo's),
 *              which is also why the wrapper text is the 3D one
 *              unchanged.
 *          · `groundPlane: true` on a 4D core — the 3D plane
 *              block at that same frozen 576, {@link
 *              SURFACE_GPU_PARAMS4_PLANE_BYTES} = 624 bytes total, and
 *              sharing the offset with the balloon block exactly as in
 *              3D (the pair throws). The floor is a world-space plane in
 *              the SLICED 3D space, so every 3D certificate holds
 *              verbatim once a ball is chosen; the app chooses the
 *              origin and the FULL 4D visible radius, so the floor does
 *              not slide as the slice scrubs.
 *          · `shapeTrap` (the escape family's shape-trap color channel,
 *              FORWARD cores only — descent cores throw) — the trap's
 *              LIVE pose/mode block, appended past the PLANE block at ONE
 *              offset per dimension: 336 for the 3D forward cores
 *              (escape, bulb), 624 for escape4. The plane block region is
 *              declared UNCONDITIONALLY under the trap (zero-filled by
 *              the packer when there is no floor) so the trap keeps that
 *              one offset — the lens4-under-balloon rule again — and the
 *              4D chain additionally forces the whole 464..575 variant
 *              region declared (`tail4Block`) for the same reason.
 *              Layout, both dimensions (offsets 336.. / 624..):
 *              +0  vec4f trapR0 — Rᵀ row0, .w = trap position.x
 *              +16 vec4f trapR1 — Rᵀ row1, .w = trap position.y
 *              +32 vec4f trapR2 — Rᵀ row2, .w = trap position.z
 *              +48 vec4f trapP — (invScale, mode, threshold, fade),
 *                  `resolveShapeTrap`'s own fields. The shape SPEC is
 *                  never on this wire: it is BAKED at codegen
 *                  (`shapeSdfSource`), with the normalizer `invNorm` a
 *                  baked literal beside it (`shapeTrapInvNorm` — the ONE
 *                  definition the resolver shares). Optional trap geometry
 *                  reuses this pose block; its inclusive level band is baked
 *                  by `shapeTrapGeometry`, so the frozen wire does not grow.
 *                  Totals: {@link
 *                  SURFACE_GPU_PARAMS_TRAP_BYTES} = 400, {@link
 *                  SURFACE_GPU_PARAMS4_TRAP_BYTES} = 688. COLOR ONLY: the
 *                  march/eval bodies never read the block when geometry is
 *                  off (their structs
 *                  merely declare it, so one options object builds a
 *                  session's pair); only the shade hit-info orbits do.
 *
 * Maps storage — {@link SURFACE_GPU_MAP_VEC4} vec4f per map ({@link
 * SURFACE_GPU_MAP_STRIDE_BYTES} bytes), matching WGSL `struct GpuMap`:
 *   r0  = invM row0 xyz, invT.x        r1 = invM row1 xyz, invT.y
 *   r2  = invM row2 xyz, invT.z
 *   p0  = sigmaMin, foldInvW, foldSigma, foldKind (0/1/2/3 as f32)
 *   bnb = bnbDir xyz, invTNorm
 *   p1  = invMSigmaMin, rootHidden (1, else 0), 0, 0
 *   fold = minRadius, fixedRadius, boxLimit, postSigmaMin — the map's
 *          three AUTHORED fold lengths plus the fold-region scale in outer
 *          space (1 when no post). The
 *          body re-derives the branch algebra from them through the
 *          generated `foldRadiiOf` (`surfaceFoldRadii` field for field)
 *          rather than reading eight packed combinations; a plain-affine
 *          slot carries the classic (0.5, 1, 1) and never reads them.
 * Under the `stateBounds` option one more vec4f appends after the post
 * tail (`stateBound` = the per-component fit centre xyz + radius w, zero
 * radius meaning the global ball) and the affine ladder's ball operands
 * read the per-state accessors; every other core's source text is
 * byte-identical to the pre-lane emission (module doc,
 * docs/surface-gpu-kernels.md).
 * `core: "escape"` shares that layout for its formula CHAIN
 * ({@link packEscapeGpuMaps}) — one entry per LINK in document order,
 * carrying FORWARD affines in r0/r1/r2 and the GLSL `uEscParams` quartet
 * (kind, w, derivGrowth, 0) in p0 — `kind` being `escape-de.ts`'s
 * `EscapeLinkKind`, the three folds plus the two POWER maps at 4
 * and 5, where a descent core's own `p0.w` carries a `SurfaceFoldKind`
 * that never leaves {0, 1, 2, 3} — with bnb/p1 zero: the same
 * "one layout, lanes a core may ignore" contract the affine cores already
 * ride. Its `fold` lane says something DIFFERENT from the descent cores' —
 * (minRadius², fixedRadius², boxLimit, 0), the form `EscapeLink` keeps and
 * the form the forward orbit's `fR²/clamp(r², mR², fR²)` wants — exactly
 * as its `p0` already differs from theirs. Each packer transfers its own
 * oracle's numbers rather than recomputing them, which is the whole reason
 * a lane may mean two things here.
 *
 * 4D maps storage (`core: "affine4"` / `core: "fold4"`) — {@link
 * SURFACE_GPU_MAP4_VEC4} vec4f per map, matching WGSL `struct GpuMap4`:
 *   r0..r3 = invM rows 0..3 (row-major)    t = invT
 *   p0     = sigmaMin, foldInvW, foldSigma, foldKind (0/1/2/3 as f32)
 *   bnb    = bnbDir (a whole vec4 up here — 3D squeezes invTNorm into
 *            its .w; in 4D the direction fills the lane)
 *   p1     = invTNorm, invMSigmaMin, rootHidden (1, else 0), 0
 *   fold   = the 3D lane exactly (minRadius, fixedRadius, boxLimit,
 *            postSigmaMin):
 *            `SurfaceFoldRadii` is SHARED by the two oracles, so a 3D
 *            system and its 4D lift cannot disagree about what an absent
 *            field means
 * Under the `stateBounds` option TWO more vec4f append after the post
 * tail (`stateBound` = the 4D fit centre xyzw, `stateRadius.x` = its
 * radius, zero meaning the global ball) — the centre is itself four
 * components, so one lane cannot hold centre and radius. Every other
 * core's source text is byte-identical to the pre-lane emission.
 * ONE layout for all three 4D cores, exactly as the 3D GpuMap carries the
 * fold lanes for a core ("affine") that never reads them: the affine4 body
 * reads `p0.x` alone, the fold4 body reads the whole `p0`, and NEITHER
 * reads `bnb`/`p1` per branch (the stage-2 skips measured 1.4-1.6x SLOWER
 * GPU-side in 3D); their one reader is the covered fold4 body's GROUP skip
 * (`slabCover`). `core: "escape4"` shares it for its formula CHAIN the way `core: "escape"`
 * shares the 3D one ({@link packEscape4GpuMaps}) — one entry per LINK in
 * document order, r0..r3/t carrying the FORWARD 4x4 affine, `p0` the (kind,
 * w, derivGrowth, 0) quartet and `fold` the SQUARED sphere radii (mR², fR²,
 * wall, 0), each divergence being its 3D twin's.
 *
 * March state — one vec4f per ray: (t, status, steps, lastD), host-
 * initialized to `(-1, 0, 0, 0)`; `t < 0` means the sphere gate has not
 * run yet. Status vocabulary: {@link SURFACE_GPU_RAY_ACTIVE} /
 * `_HIT` / `_MISS` / `_EXHAUSTED`, plus `_PLANE` in `groundPlane: true`
 * kernels — a MISS the march classified as crossing the
 * ground plane inside its fade band, shaded by the shade entry's plane
 * arm and priced host-side WITH the hits (it pays a hit's shadow/AO
 * probe evals). Ground-plane params ride the {@link
 * SURFACE_GPU_PARAMS_PLANE_BYTES} block (layout on the constant's doc).
 *
 * Shade uniform (march "unproject" + mode "shade") — {@link
 * SURFACE_GPU_SHADE_BYTES} = 224 bytes, WGSL `struct ShadeParams`:
 *   offset 0..63 mat4x4f invProjView (column-major, the exact
 *                THREE.Matrix4.elements scene.ts uploads as uInvProjView)
 *          64  vec3f lightDir          76  f32 ambient
 *          80  vec3f bgTop             92  f32 colorSpeed
 *          96  vec3f bgBottom         108  f32 tracePixelEps
 *         112  u32  colorSource       116  u32 shadowSteps
 *         120  u32  aoTaps            124  u32 flags (bit0 = dither,
 *                                             bit1 = balloon palette)
 *         128  vec3f fogTint          140  f32 fogTintStrength
 *         144  vec2f pixelJitter      152  f32 envStrength
 *         160  vec2f bgOffset         168  vec2f bgExtent
 *         176  vec2f bgCenter         184  vec2f bgScale
 *         192  u32  bgShape (+ a 196..207 pad no vec3f can use)
 *         208  vec3f balloonTint      220  f32 balloonTintStrength
 * fogTint/fogTintStrength retarget the shade entry's fog blend
 * to mix(bg, fogTint, fogTintStrength) — strength 0 (the default) is the
 * identity (fog blends toward bg alone), and misses never read it.
 * pixelJitter is the sub-pixel position every ray derivation
 * aims at inside its pixel; its default (0.5, 0.5) is the pixel centre
 * those derivations used to spell as a literal, so an unset jitter is the
 * pre-supersampling kernel value for value.
 * envStrength landed in the FORMER alignment pad at 152 — the
 * struct's byte size at the time (160) was unchanged. It is how far the
 * shade entry's AMBIENT term is tinted toward the backdrop sampled along
 * the shading normal (`envTint` at both `lit` sites): default/absent 0 is
 * the bit-exact pre-environment-light identity (mix returns `vec3f(1.0)`
 * at t=0).
 * bgOffset/bgExtent are the shared background shape's pixel
 * offset within, and pixel size of, the FULL image being traced —
 * `background-shape.ts`'s coordinate contract, read by the emitted
 * `backgroundShapeT` — REQUIRED on {@link SurfaceGpuShadeParams} (no safe
 * default exists: an absent extent divides by zero or by one). An
 * ordinary frame packs offset (0, 0) and extent (rasterWidth,
 * rasterHeight); a capture band packs offset (0, bandBottom) and extent
 * (fullWidth, fullHeight) — see `surface-compute.ts`.
 * bgCenter/bgScale/bgShape are the shared background shape's own
 * geometry, appended past bgExtent following the SAME required-no-default
 * precedent: bgShape 0 selects "linear" (bgCenter/bgScale unread), 1
 * selects "radial", whose center/scale the host must have already
 * resolved through `background-shape.ts`'s `backgroundRadialScale` for
 * whatever full image bgExtent names — there is no safe default for a
 * shape-dependent scale either. All three ride the shared emitted
 * `backgroundShapeT` (`BACKGROUND_SHAPE_WGSL`'s `field` accessor reads
 * them as `shade.bgCenter`/`shade.bgScale`/`shade.bgShape`).
 *  balloonTint/balloonTintStrength are the ECHO's own colour: the
 *  shade entry mixes `base = mix(base, balloonTint, strength * hi.shell)`
 *  at the base-albedo site, BEFORE lighting — so the shell still shades as
 *  geometry and the specular stays untinted (the `envTint` note's rule) —
 *  and `hi.shell` restricts it to the rays the union's argmin gave to the
 *  inverted term, leaving a fractal-term hit untouched at any strength.
 *  Strength 0, the default and the absent-field value, is `mix(x, y, 0)` =
 *  x exactly: today's frame byte for byte. The pair rides THIS struct and
 *  NOT the frozen balloon DE params block (288 in 3D, 576 in 4D) because it
 *  LIGHTS a hit rather than moving geometry — the block those offsets
 *  belong to is read by the march, which must stay untouched, and the
 *  struct is declared unconditionally so a `balloon: false` kernel's own
 *  shade text is unchanged.
 *  The pattern calibration quartet (`patternCalibration`, at 224, closing
 *  the struct at 240 — {@link SURFACE_GPU_SHADE_PATTERN_BYTES}) is the
 *  pattern arm's native-carrier clamp `(ringsLow, ringsInvSpan,
 *  sheetsLow, sheetsInvSpan)`, the GLSL `uPatternCalibration` order. It is
 *  declared ONLY under shade mode + the pattern gate: a pattern-enabled
 *  MARCH kernel's text must stay byte-identical (the acceptance sweep),
 *  and the march never reads the member — its struct still ends at 224
 *  while the shade kernel's is 240, which is a legal pair because the host
 *  binds one 240-byte buffer to both pipelines of a patterned session (a
 *  struct never reads past its own size). Absent — every caller predating
 *  the pattern bead — keeps the 224-byte layout byte for byte.
 *
 * A balloon shade kernel also declares binding 10, a second 256x1 RGBA8
 * LUT for the balloon alone. Non-balloon targets do not create, bind, or
 * declare it; explicit inherit clears flags bit1, so even a balloon kernel
 * retains the existing base-colour path without sampling it.
 *
 * Shade maps storage (mode "shade") — one vec4f per map slot:
 * (uMapColor rgb, uFoldParams.w trapIndex); one zero stride when empty,
 * like {@link packSurfaceGpuMaps}. Under `finish: true` OR `pattern: true` the stride is
 * THREE vec4f per slot instead — `[0]` the pair above unchanged, `[1]` =
 * (specular, shininess, metalness, reflect) and `[2]` = (transmit,
 * reflectionTint, patternConfig, scale), `surfaceMaterialLanes`' A/B order
 * — packed by {@link packSurfaceGpuShadeMaps}' `materials` argument, whose
 * presence must match the OR of the two kernel flags (the
 * binding stays a runtime-sized `array<vec4f>`, so the stride is a
 * convention the two sides keep in sync, `slabExt`'s host-contract
 * shape).
 *
 * Bindings per mode — eval and march "pose" bind 0-3 (params, maps, the
 * mode's own pair at 2/3); march "unproject" binds 0-4, the march set
 * plus shade: ShadeParams (rays + dither inputs only — it declares none
 * of shadeMaps/colorOut/lutTex/lutSamp/layerOut); mode "shade" binds 0-9,
 * plus binding 10 only for a balloon target's independent LUT. A kernel
 * whose trap/condensation shape contains a catalog mesh also declares
 * binding 11 in every mode that evaluates that shape: an unfilterable
 * R32F `texture_3d` sampled through eight explicit loads. It appends no
 * params bytes. The
 * BULB core never declares binding 1 (maps) in any mode — its one forward
 * map rides the params variant block — so its hosts skip that buffer;
 * the ESCAPE core DOES declare it (its chain is a list of forward maps,
 * one `GpuMap` per link); the AFFINE4 core declares binding 1 as
 * `array<GpuMap4>` (pack with {@link packSurfaceGpuMaps4}), and under
 * `mapsUniform: true` (the refuted 4D maps-uniform probe, option doc)
 * that binding becomes a fixed-size UNIFORM array — `array<GpuMap4, `{@link
 * SURFACE_GPU_UNIFORM_MAP_SLOTS}`>` — with the matching host-side
 * usage/layout/size obligations; every other binding is identical. Mode
 * "shade" binds:
 *   @binding(4) var<uniform> shade: ShadeParams
 *   @binding(5) var<storage, read> shadeMaps: array<vec4f>
 *   @binding(6) var<storage, read_write> colorOut: array<u32> — one RGBA8
 *               pixel per ray via pack4x8unorm (x lands in byte 0, so a
 *               readback Uint8Array is RGBA order). The HOST MUST SEED
 *               the buffer with the background — on the device, through
 *               {@link surfaceComputeSeedWgsl}, never a staged upload: a
 *               ray still ACTIVE at frame abort is never queued into a
 *               shade batch, writes nothing, and keeps the seed.
 *   @binding(7) var lutTex: texture_2d<f32> — the 256x1 rgba8unorm LUT
 *   @binding(8) var lutSamp: sampler — FILTERING, linear + clamp-to-edge,
 *               so textureSampleLevel(lutTex, lutSamp, vec2f(u, 0.5), 0.0)
 *               is exact parity with GLSL texture(uColorLUT, vec2(u, 0.5))
 *               on the same Uint8-quantized texture.
 *   @binding(9) var<storage, read_write> layerOut: array<u32> — the
 *               background-composite sidecar packed as RGBA8: R coverage,
 *               G fog, B beta = 1 - coverage + coverage * fog *
 *               (1 - fogTintStrength), A 1. `colorOut` remains the immutable
 *               legacy reference; the sidecar lets presentation apply a
 *               backdrop delta without changing those bytes.
 *   @binding(10) var balloonLutTex: texture_2d<f32> — BALLOON SHADE ONLY;
 *                the independent 256x1 RGBA8 gradient, sampled at the
 *                pre-inversion source-radius coordinate when flags bit1 is
 *                set. Non-balloon targets neither declare nor bind it.
 *   @binding(11) var shapeMeshSdfTex: texture_3d<f32> — MESH SHAPES ONLY;
 *                the conservative R32F active-scene atlas (shader dispatch
 *                still uses stable catalog ids), manually interpolated so
 *                filtering support cannot change its lower-bound contract.
 */

/** Mirror of `surface-material.ts`'s `SURFACE_FULL_HIT_FLOOR` (1e-5) —
 * duplicated like the harness emulators do, because `src/fractal/` must
 * stay free of `src/app/` imports. */
export const SURFACE_GPU_HIT_FLOOR = 1.0e-5;

export const SURFACE_GPU_PARAMS_BYTES = 288;
/** A live fold-final post-affine appends its inverse as three
 * `vec3f + f32` rows after every pre-existing 3D params tail. It is
 * compile-gated (`lensPost`) and absent posts append nothing, preserving
 * both the old buffer bytes and generated source. */
export const SURFACE_GPU_LENS_POST_BYTES = 48;
/** Every `SURFACE_GPU_PARAMS*` feature constant below names the preserved
 * prefix size. A live fold-final post adds the dimension's lens-post bytes
 * after all feature, chaos and tiling tails; no older constant or offset
 * moves. */
/** Params size under `balloon: true`: the 288-byte 3D block
 * — variant members declared unconditionally, zero-filled when no lens —
 * plus the appended balloon block at the frozen offset 288 (layout
 * contract in the module doc). Without a live fold-final post,
 * {@link packSurfaceGpuParams} returns THIS size exactly when its `balloon`
 * argument is non-null, and the 288-byte buffer byte for byte when it is
 * null — a no-balloon kernel's struct
 * ends at 208/288 and never reads past it, but a BALLOON kernel's struct
 * is 320 bytes, so its hosts must bind a buffer packed with the balloon
 * argument. */
export const SURFACE_GPU_PARAMS_BALLOON_BYTES = 320;
/** Params size under `groundPlane: true`: the 288-byte 3D
 * block — variant members declared unconditionally, zero-filled when no
 * lens (or carrying the escape core's forward map) — plus the appended
 * plane block at the frozen offset 288, which the plane and balloon
 * blocks SHARE (the escape/lens 208..271 precedent: the two features are
 * mutually exclusive by construction — both the codegen and the packers
 * throw on the pair). Layout: y 288, fadeStart 292, fadeEnd 296,
 * ballRadius 300, ballCenter vec3f 304, albedo vec3f 320.
 * Without a live fold-final post, {@link packSurfaceGpuParams} returns THIS
 * size exactly when `groundPlane` is non-null; forward packers cannot carry
 * a lens. */
export const SURFACE_GPU_PARAMS_PLANE_BYTES = 336;
/** Params sizes when condensation appends its four-u32 control block after
 * the last enabled 3D feature block. The pre-existing prefixes and their
 * frozen offsets are unchanged. */
export const SURFACE_GPU_PARAMS_CONDENSATION_BYTES = 304;
export const SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES = 336;
export const SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES = 352;
/** A hybrid-prefix schedule appends one vec4u control lane and five
 * vec4f inner bounds after every pre-existing feature tail. The root
 * bound remains in the frozen 0..31 prefix. */
export const SURFACE_GPU_SCHEDULE_MAX_DEPTH = 5;
export const SURFACE_GPU_PARAMS_SCHEDULE_BYTES = 384;
export const SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES = 416;
export const SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES = 432;
export const SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES = 400;
export const SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES = 432;
export const SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES = 448;
/** Graph-directed Surface appends 24 predecessor masks as six `vec4u`
 * lanes after every other enabled params tail. Only the first
 * `activeStateCount` words are live; the fixed 24-word footprint keeps one
 * WGSL struct shape for every eligible system while preserving every
 * chaos-absent byte and offset. */
export const SURFACE_GPU_CHAOS_BYTES = 24 * 4;
export const SURFACE_GPU_PARAMS_CHAOS_BYTES =
  SURFACE_GPU_PARAMS_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** The one chaos COMBINATION with a reader: surface-de-gpu.test.ts's
 * mask-placement test asserts {@link packSurfaceGpuParams}' byte length
 * against this exact size. The sibling BALLOON/PLANE/CONDENSATION/SCHEDULE
 * chaos sums had no references anywhere in the repo and are gone. */
export const SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_CHAOS_BYTES =
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** Params size for `core: "affine4"` — the frozen 0..207 block plus the
 * 4D variant tail (layout contract in the module doc). The other cores'
 * structs still end at 208/288; binding the larger buffer to them would
 * be valid, but hosts size per core. */
export const SURFACE_GPU_PARAMS4_BYTES = 464;
/** Params size for a 4D core under `lens: true`: the
 * 464-byte tail above plus the appended lens4 block (layout contract in
 * the module doc). {@link packSurface4GpuParams} returns THIS size for a
 * post-free `foldFinal`; a post-bearing lens appends
 * {@link SURFACE_GPU_LENS4_POST_BYTES}. It returns the 464-byte buffer byte
 * for byte when no lens exists — a no-lens kernel's struct ends at 464 and
 * never reads past it. */
export const SURFACE_GPU_PARAMS4_LENS_BYTES = 576;
/** The 4D fold-final post-affine tail: four inverse-matrix rows plus one
 * inverse-translation vec4f, appended after every pre-existing params tail.
 * As in 3D, the absent case appends nothing. */
export const SURFACE_GPU_LENS4_POST_BYTES = 80;
/** Params size for `core: "escape4"` — the 464-byte 4D tail plus
 * the 4D VARIANT block, which is the lens4 block's own 464..575 region
 * carrying the chain's scalars instead. The two are mutually exclusive by
 * construction (`analyzeEscapeSystem4` refuses a final transform, so an
 * escape chain never has a lens), exactly as the 3D escape core shares the
 * lens's 208..271 block — and sizing it identically is what keeps the
 * shared plane/balloon block at ONE offset (576) across every 4D core. */
export const SURFACE_GPU_PARAMS4_ESCAPE_BYTES = SURFACE_GPU_PARAMS4_LENS_BYTES;
/** The params uniform for `core: "sphereInv"` without a ground plane: the
 * 208..271 variant block carries (siCounts, siRadii, siFlags, pad) and the
 * 272..287 slot is the escape/bulb pad, so the shared plane block keeps its
 * frozen 288 ({@link SURFACE_GPU_PARAMS_PLANE_BYTES} with a floor). */
export const SURFACE_GPU_PARAMS_SPHERE_INV_BYTES = 288;
/** The params uniform for `core: "sphereInv4"` without a ground plane: the
 * affine4 tail, then (siCounts, siRadii, siFlags) at 464..511 inside the
 * lens4 block's region, padded to 576 so the plane block keeps its frozen 576
 * ({@link SURFACE_GPU_PARAMS4_PLANE_BYTES} with a floor). */
export const SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES = 576;
/** The params uniform for `core: "sphaira"` without a ground plane: the
 * 208..223 counts vec4 (faceCount, termCount, pieceCount, 0), then the
 * variant region's remaining 224..271 pad and the escape/bulb 272..287 pad
 * declared as one fixed array, so the shared plane/balloon block keeps its
 * frozen 288. The face/term/piece tables ride binding 1, never here. */
export const SURFACE_GPU_PARAMS_SPHAIRA_BYTES = 288;
/** The params uniform for `core: "sphaira4"` without a ground plane: the
 * counts vec4 at 464..479 inside the lens4 block's region, padded to 576
 * so the plane block keeps its frozen 576 — the sphereInv4 shape one core
 * over. */
export const SURFACE_GPU_PARAMS4_SPHAIRA_BYTES = 576;
/** Params size for a 4D core under `balloon: true`: the 576-byte
 * 4D block — variant members declared unconditionally, zero-filled by the
 * packer when there is no lens — plus the appended balloon block at the
 * frozen offset 576. The 3D pattern one dimension up, and the same host
 * contract: a balloon kernel's struct is this size, so its hosts must bind
 * a buffer packed with the balloon argument. */
export const SURFACE_GPU_PARAMS4_BALLOON_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + 32;
/** Params size for a 4D core under `groundPlane: true`: the
 * 576-byte 4D block plus the appended plane block at 576, which the plane
 * and balloon blocks SHARE one dimension up exactly as they do in 3D (the
 * pair throws at codegen and at pack). Layout is the 3D plane block's,
 * offset by 288: y 576, fadeStart 580, fadeEnd 584, ballRadius 588,
 * ballCenter vec3f 592, albedo vec3f 608. */
export const SURFACE_GPU_PARAMS4_PLANE_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + 48;
/** 4D condensation sizes: its four-u32 control block follows the forced
 * 576-byte variant prefix, or the existing balloon/plane feature tail. */
export const SURFACE_GPU_PARAMS4_CONDENSATION_BYTES = 592;
export const SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES = 624;
export const SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES = 640;
export const SURFACE_GPU_PARAMS4_SCHEDULE_BYTES = 672;
export const SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES = 704;
export const SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES = 720;
export const SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES = 688;
export const SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES = 720;
export const SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES = 736;
export const SURFACE_GPU_PARAMS4_CHAOS_BYTES =
  SURFACE_GPU_PARAMS4_LENS_BYTES + SURFACE_GPU_CHAOS_BYTES;
export const SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_CHAOS_BYTES =
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES + SURFACE_GPU_CHAOS_BYTES;
/** Params size for a 3D FORWARD core (escape, bulb) under `shapeTrap`: the
 * 336-byte plane-bearing block — the plane region declared unconditionally
 * under the trap and zero-filled when there is no floor, which is what
 * keeps the trap block at ONE offset (336) whether or not the session has
 * one — plus the appended 64-byte trap pose/mode block (layout contract in
 * the module doc). {@link packEscapeGpuParams}/{@link packBulbGpuParams}
 * return THIS size exactly when their `shapeTrap` argument is non-null. */
export const SURFACE_GPU_PARAMS_TRAP_BYTES =
  SURFACE_GPU_PARAMS_PLANE_BYTES + 64;
/** Params size for `core: "escape4"` under `shapeTrap`: the 624-byte
 * plane-bearing 4D block — variant region and plane block both declared
 * unconditionally under the trap, zero-filled when absent — plus the same
 * 64-byte trap block at the frozen 624. {@link packEscape4GpuParams}
 * returns THIS size exactly when its `shapeTrap` argument is non-null.
 * (A block appended at 576 would land INSIDE the plane region exactly the
 * way the recorded lens4Fold corruption landed inside that quartet —
 * the offset is 624 and the pads under it are the guarantee.) */
export const SURFACE_GPU_PARAMS4_TRAP_BYTES =
  SURFACE_GPU_PARAMS4_PLANE_BYTES + 64;
/** Finite tiling appends one live group-id `u32` after EVERY existing legal
 * params tail, plus the 12 zero bytes required to round the uniform struct's
 * size back to its 16-byte alignment. Roots and the optional analytic clip
 * are baked into the compiled source; the word is a stale-source/wire guard,
 * with 0 reserved for the absent case. Finite Balloon combinations append
 * after the existing Balloon/condensation/schedule/chaos tails as well;
 * infinite lattice content remains refused because it has no enclosing ball. */
export const SURFACE_GPU_TILING_BYTES = 16;

// 3D tiling tail: the plain 288-byte prefix (lens shares it) plus the
// tiling word — asserted by surface-compute.test.ts's expectedBytes. The
// other legal-combination sums (plane x condensation x schedule x chaos,
// plus the forward trap tail) had no references anywhere in the repo and
// are gone; the live audit is the packer tests against real buffers.
export const SURFACE_GPU_PARAMS_TILING_BYTES =
  SURFACE_GPU_PARAMS_BYTES + SURFACE_GPU_TILING_BYTES;

// 4D tiling tails: the plain descent appends at 464; escape4 appends at
// its frozen 576-byte variant tail — the two combinations
// surface-compute.test.ts's expectedBytes assert. The remaining
// legal-combination sums (lens, plane, condensation, schedule, chaos,
// trap) had no references anywhere in the repo and are gone.
export const SURFACE_GPU_PARAMS4_TILING_BYTES =
  SURFACE_GPU_PARAMS4_BYTES + SURFACE_GPU_TILING_BYTES;
export const SURFACE_GPU_PARAMS4_ESCAPE_TILING_BYTES =
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES + SURFACE_GPU_TILING_BYTES;
export const SURFACE_GPU_MAP_VEC4 = 10;
/** vec4f slots of the 3D map's POST-AFFINE-inverse tail (`postI0..2`): the
 * per-map post's inverse 3x3 with its translation in the rows' `.w`
 * lanes — identity/zero packed for every map that authors none (the
 * unconditional apply is value-exact). APPENDED at the struct's end, the
 * fold lane's own growth discipline, so every pre-post offset is
 * unchanged. */
export const SURFACE_GPU_MAP_POST_VEC4 = 3;
/** vec4f slots of the OPTIONAL per-map STATE-BOUND lane (`stateBound`),
 * appended after the post tail when {@link SurfaceGpuKernelOptions.stateBounds}
 * is on and packed by {@link packSurfaceGpuMaps} under the same option:
 * `xyz` = `SurfaceDEMap.stateBoundCenter`, `w` = `stateBoundRadius`
 * (zero/absent = the global ball, so a zero lane is value-exact). The
 * affine ladders read it in place of the global ball wherever the CPU's
 * `descend`/`refinedCertValue` do; no other core declares it. */
export const SURFACE_GPU_MAP_STATE_VEC4 = 1;
export const SURFACE_GPU_MAP_STRIDE_BYTES = SURFACE_GPU_MAP_VEC4 * 16;
/** Under an explicit state-bounds pack: one appended lane. */
export const SURFACE_GPU_MAP_STATE_STRIDE_VEC4 =
  SURFACE_GPU_MAP_VEC4 + SURFACE_GPU_MAP_STATE_VEC4;
/** vec4f slots per 4D map (`struct GpuMap4`): four invM rows, invT, and
 * the three parameter lanes p0/bnb/p1 (the 4D fold-branch sweep grew it
 * from 6 — the fold lanes the fold4 core decodes, plus the stage-2 lanes
 * only the covered fold4 body's group skip reads). The field layout is its
 * own contract; nothing shares sizing math with the 3D
 * {@link SURFACE_GPU_MAP_VEC4}. */
export const SURFACE_GPU_MAP4_VEC4 = 14;
/** vec4f slots of the 4D map's POST-AFFINE-inverse tail: the inverse 4x4
 * rows (4 vec4f) plus the inverse translation (1 vec4f), appended at the
 * struct's end like the 3D tail. */
export const SURFACE_GPU_MAP4_POST_VEC4 = 5;
/** Under an explicit state-bounds pack: one appended lane, the 3D
 * {@link SURFACE_GPU_MAP_STATE_VEC4} one dimension up — except the 4D
 * fit centre is itself four components, so the lane pair carries the
 * centre (xyzw) and the radius (next lane's `.x`). */
export const SURFACE_GPU_MAP4_STATE_VEC4 = 2;
export const SURFACE_GPU_MAP4_STATE_STRIDE_VEC4 =
  SURFACE_GPU_MAP4_VEC4 + SURFACE_GPU_MAP4_STATE_VEC4;
/** Byte size of the ShadeParams uniform (march "unproject" + mode
 * "shade"; layout contract in the module doc). 144 through the fog tint
 * pair, then 160 with `pixelJitter` at 144 — a WGSL uniform struct rounds
 * to its largest member's 16-byte alignment, so the vec2f costs a full
 * stride, leaving a 152..159 pad `envStrength` filled at 152 — then 176
 * with the `bgOffset`/`bgExtent` vec2f pair appended at 160/168, then 208
 * with the `bgCenter`/`bgScale` vec2f pair at 176/184 plus `bgShape` u32 at
 * 192: 192 + 4 = 196, rounded up to the next 16-byte multiple. And now 224
 * with the `balloonTint`/`balloonTintStrength` pair. That 196 tail is where
 * the growth comes from: the 12 bytes it left are unusable by a `vec3f`
 * (AlignOf 16, and 196 % 16 != 0 — the `envStrength` trick of filling a pad
 * in place does not repeat here), so the tint lands at the next 16-aligned
 * offset, 208, with its f32 strength at 220 closing the struct exactly
 * at 224 with no pad at all. Under shade + the pattern gate a fourth
 * vec4f (`patternCalibration`) appends at 224, closing at 240 — see
 * {@link SURFACE_GPU_SHADE_PATTERN_BYTES}. */
export const SURFACE_GPU_SHADE_BYTES = 224;
/** Map slots a `mapsUniform: true` 4D kernel declares (the refuted
 * maps-uniform probe): uniform-address-space arrays need a
 * creation-fixed footprint, so the binding becomes
 * `array<GpuMap4, 24>` and the HOST must bind a buffer of
 * at least `SURFACE_GPU_UNIFORM_MAP_SLOTS * SURFACE_GPU_MAP4_VEC4 * 16`
 * = 3456 bytes (WebGPU validates the full type size at bind-group
 * creation; slots past `params.mapCount` are never read, and WebGPU
 * zero-fills fresh buffers, so a short `packSurfaceGpuMaps4` write into a
 * full-size buffer is complete). The array is the PROBE's own limit, not a
 * wire-wide one: the production storage maps binding is runtime-sized and
 * carries {@link SURFACE_COMPUTE_MAX_MAPS} records, so a mapsUniform
 * pipeline must pack against 24 whatever the compute route admits — the
 * record validations below take the probe's cap whenever `mapsUniform` is
 * set, so a >24 pack into it refuses instead of silently truncating. */
export const SURFACE_GPU_UNIFORM_MAP_SLOTS = 24;
/**
 * The compute route's record cap, BOTH dimensions: the production STORAGE
 * maps wire is runtime-sized (`array<GpuMap>` / `array<GpuMap4>`, one
 * 160-byte 3D / 224-byte 4D stride per record, sized by
 * {@link packSurfaceGpuMaps} / {@link packSurfaceGpuMaps4} from the DE's own
 * record count), so its capacity is a CHOICE — 48, exactly the 48-record
 * constructions the fixed uniform-block tracers refuse (the 4D hyper-Menger
 * presets' `SURFACE4_MAX_MAPS = 24` and the 3D GLSL tracer's
 * `SURFACE_MAX_MAPS = 24`, both surface-material*.ts). surface-eligibility's
 * records/links gates admit 25..48-record systems on the compute route and
 * refuse them without compute ("compute-only past 24"); past this count no
 * tracer carries the system and the gate refuses outright. The
 * maps-uniform probe keeps its fixed 24: its kernel declares
 * `array<GpuMap4, 24>` and cannot address more, so a mapsUniform pipeline
 * packs against {@link SURFACE_GPU_UNIFORM_MAP_SLOTS} whatever this constant
 * says. */
export const SURFACE_COMPUTE_MAX_MAPS = 48;

interface CondensationWireEmitter {
  shadeIndex: number;
}

interface CondensationWireDE {
  maps: readonly unknown[];
  schedule?: SurfaceScheduleWire | null;
  chaos?: SurfaceChaosWire | null;
  condensation?: {
    emitters: readonly CondensationWireEmitter[];
    depthBand: { minDepth: number; maxDepth: number };
  };
}

interface SurfaceChaosWire {
  predecessorMasks: ArrayLike<number>;
  activeStateCount: number;
}

interface SurfaceChaosWireInfo {
  predecessorMasks: Uint32Array;
  activeStateCount: number;
}

function surfaceChaosWireInfo(
  de: {
    chaos?: SurfaceChaosWire | null;
  },
  /** The state-record cap the caller's wire carries — see
   * {@link validateSurfacePhysicalMapCount}'s own parameter for the split. */
  cap: number = SURFACE_GPU_UNIFORM_MAP_SLOTS,
): SurfaceChaosWireInfo | null {
  const chaos = de.chaos;
  if (!chaos || chaos.activeStateCount === 0) return null;
  if (
    !Number.isInteger(chaos.activeStateCount) ||
    chaos.activeStateCount < 1 ||
    chaos.activeStateCount > cap
  ) {
    throw new RangeError(
      `surface-de-gpu: chaos activeStateCount ${chaos.activeStateCount} is outside 1..${cap}`,
    );
  }
  if (chaos.predecessorMasks.length !== chaos.activeStateCount) {
    throw new RangeError(
      `surface-de-gpu: chaos needs exactly ${chaos.activeStateCount} predecessor masks; ` +
        `found ${chaos.predecessorMasks.length}`,
    );
  }
  const validBits =
    chaos.activeStateCount === 32
      ? 0xffffffff
      : (2 ** chaos.activeStateCount - 1) >>> 0;
  const predecessorMasks = new Uint32Array(chaos.activeStateCount);
  for (let i = 0; i < chaos.activeStateCount; i++) {
    const mask = chaos.predecessorMasks[i];
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xffffffff) {
      throw new RangeError(
        `surface-de-gpu: chaos predecessor mask ${i} is not a u32 (${mask})`,
      );
    }
    const u32 = mask >>> 0;
    if ((u32 & ~validBits) !== 0) {
      throw new RangeError(
        `surface-de-gpu: chaos predecessor mask ${i} references a state outside 0..${chaos.activeStateCount - 1}`,
      );
    }
    predecessorMasks[i] = u32;
  }
  return { predecessorMasks, activeStateCount: chaos.activeStateCount };
}

interface SurfaceScheduleWireMap3 {
  invM: ArrayLike<number>;
  invT: ArrayLike<number>;
  sigmaMin: number;
  foldRadii?: { minR: number; fixedR: number; wall: number };
}

interface SurfaceScheduleWireBound3 {
  center: Vec3;
  radius: number;
  escapeRadius: number;
}

interface SurfaceScheduleWireBound4 {
  radius: number;
  escapeRadius: number;
}

interface SurfaceScheduleWire {
  maps: readonly SurfaceScheduleWireMap3[];
  depth: number;
  bounds: readonly (SurfaceScheduleWireBound3 | SurfaceScheduleWireBound4)[];
}

interface SurfaceScheduleWireInfo {
  mapCount: number;
  depth: number;
  bounds: SurfaceScheduleWire["bounds"];
}

function surfaceScheduleWireInfo(de: {
  maps: readonly unknown[];
  schedule?: SurfaceScheduleWire | null;
  condensation?: { emitters: readonly unknown[] };
}): SurfaceScheduleWireInfo | null {
  const schedule = de.schedule;
  // Prepared zero-depth/empty schedules are the identity representation.
  // Treating them as absent is what preserves the old buffers byte for byte.
  if (!schedule || schedule.depth === 0 || schedule.maps.length === 0) {
    return null;
  }
  if (de.maps.length < 1 && !de.condensation?.emitters.length) {
    throw new RangeError(
      "surface-de-gpu: a hybrid schedule requires recursive A maps or condensation emitters",
    );
  }
  if (
    !Number.isInteger(schedule.depth) ||
    schedule.depth < 1 ||
    schedule.depth > SURFACE_GPU_SCHEDULE_MAX_DEPTH
  ) {
    throw new RangeError(
      `surface-de-gpu: schedule depth ${schedule.depth} is outside 1..${SURFACE_GPU_SCHEDULE_MAX_DEPTH}`,
    );
  }
  if (schedule.bounds.length < schedule.depth + 1) {
    throw new RangeError(
      `surface-de-gpu: schedule depth ${schedule.depth} needs bounds[0..${schedule.depth}]; ` +
        `found ${schedule.bounds.length}`,
    );
  }
  return {
    mapCount: schedule.maps.length,
    depth: schedule.depth,
    bounds: schedule.bounds,
  };
}

function validateSurfacePhysicalMapCount(
  de: {
    maps: readonly unknown[];
    schedule?: SurfaceScheduleWire | null;
    condensation?: { emitters: readonly unknown[] };
  },
  emitterCount = 0,
  /** The record cap the caller's wire carries: {@link
   * SURFACE_COMPUTE_MAX_MAPS} for the production storage packers (both
   * dimensions — the capacity surface-eligibility's records/links gates
   * admit), the fixed-24 uniform probe (SURFACE_GPU_UNIFORM_MAP_SLOTS)
   * only for a mapsUniform pipeline's pack. */
  cap: number = SURFACE_COMPUTE_MAX_MAPS,
): void {
  const scheduleCount = surfaceScheduleWireInfo(de)?.mapCount ?? 0;
  const recordCount = de.maps.length + scheduleCount + emitterCount;
  if (recordCount > cap) {
    throw new RangeError(
      `surface-de-gpu: surface needs ${recordCount} physical map/emitter records; ` +
        `the low-level cap is ${cap}`,
    );
  }
}

interface CondensationWireInfo {
  emitterCount: number;
  shadeCount: number;
  depthMin: number;
  depthMax: number;
}

/** Validate the compact low-level wire shared by params and map packing.
 * Emitters themselves are symmetry-expanded records, while shade slots are
 * unique by base emitter and must be the contiguous suffix after maps. */
function condensationWireInfo(
  de: CondensationWireDE,
  cap: number = SURFACE_GPU_UNIFORM_MAP_SLOTS,
): CondensationWireInfo | null {
  const condensation = de.condensation;
  if (!condensation || condensation.emitters.length === 0) return null;
  validateSurfacePhysicalMapCount(de, condensation.emitters.length, cap);
  const shadeIndices = new Set<number>();
  for (const emitter of condensation.emitters) {
    if (!Number.isInteger(emitter.shadeIndex)) {
      throw new RangeError(
        `surface-de-gpu: condensation shade index ${emitter.shadeIndex} is not an integer`,
      );
    }
    shadeIndices.add(emitter.shadeIndex);
  }
  const sortedShades = [...shadeIndices].sort((a, b) => a - b);
  for (let i = 0; i < sortedShades.length; i++) {
    const expected = de.maps.length + i;
    if (sortedShades[i] !== expected) {
      throw new RangeError(
        `surface-de-gpu: condensation shade slots must be the contiguous ` +
          `suffix [${de.maps.length}, ${de.maps.length + sortedShades.length}); ` +
          `found ${sortedShades.join(", ")}`,
      );
    }
  }
  const shadeCount = de.maps.length + sortedShades.length;
  if (shadeCount > cap) {
    throw new RangeError(
      `surface-de-gpu: condensation needs ${shadeCount} unique shade slots; ` +
        `the low-level cap is ${cap}`,
    );
  }
  return {
    emitterCount: condensation.emitters.length,
    shadeCount,
    depthMin: Math.min(
      0xffffffff,
      Math.max(0, condensation.depthBand.minDepth),
    ),
    depthMax: Math.min(
      0xffffffff,
      Math.max(0, condensation.depthBand.maxDepth),
    ),
  };
}

function writeSurfaceScheduleBlock(
  view: DataView,
  offset: number,
  schedule: SurfaceScheduleWireInfo,
  dimension: 3 | 4,
): void {
  view.setUint32(offset, schedule.mapCount, true);
  view.setUint32(offset + 4, schedule.depth, true);
  for (let level = 1; level <= SURFACE_GPU_SCHEDULE_MAX_DEPTH; level++) {
    const bound = schedule.bounds[Math.min(level, schedule.depth)];
    const at = offset + 16 + (level - 1) * 16;
    if (dimension === 3) {
      const bound3 = bound as SurfaceScheduleWireBound3;
      writeVec3(view, at, bound3.center);
      view.setFloat32(at + 12, bound3.radius, true);
    } else {
      // 4D scheduled bounds remain origin-centred, like the classic 4D
      // certificate. Use the same xyz+radius representation as 3D so the
      // WGSL helper is dimension-agnostic.
      view.setFloat32(at + 12, bound.radius, true);
    }
  }
}

function writeCondensationBlock(
  view: DataView,
  offset: number,
  info: CondensationWireInfo,
): void {
  view.setUint32(offset, info.emitterCount, true);
  view.setUint32(offset + 4, info.depthMin, true);
  view.setUint32(offset + 8, info.depthMax, true);
  view.setUint32(offset + 12, info.shadeCount, true);
}

function writeSurfaceChaosBlock(
  view: DataView,
  offset: number,
  chaos: SurfaceChaosWireInfo,
): void {
  for (let i = 0; i < chaos.predecessorMasks.length; i++) {
    view.setUint32(offset + i * 4, chaos.predecessorMasks[i], true);
  }
}

type SurfaceTilingWireInfo =
  | {
      kind: "finite";
      code: number;
      tiling: ResolvedFiniteTiling;
    }
  | {
      kind: "lattice";
      code: typeof LATTICE_TILING_CODE;
      h: number;
      tiling: ResolvedLatticeTiling;
    };

/** Validate and transfer the resolver's tiling answer. The packer and source
 * generator both call this ONE defensive seam. The finite branch retains its
 * canonical-table and dimension checks; the lattice branch instead pins the
 * resolver-owned `h = cellScale * radius` invariant. Both reject mesh clips
 * because this compile-gated source path has no mesh-atlas binding. Codes come
 * from `tiling.ts`; no GPU mirror re-derives the document mapping. */
function surfaceTilingWireInfo(
  tiling: ResolvedTiling | null | undefined,
  dimension: 3 | 4,
): SurfaceTilingWireInfo | null {
  if (!tiling) return null;
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new Error(
      "surface-de-gpu: mesh-bearing tiling clips are unsupported; tiling " +
        "accepts analytic ShapeSpecs only",
    );
  }
  if (isResolvedLatticeTiling(tiling)) {
    if (!isCanonicalResolvedLatticeTiling(tiling)) {
      throw new Error(
        "surface-de-gpu: lattice tiling must be the canonical resolveTiling result",
      );
    }
    return {
      kind: "lattice",
      code: LATTICE_TILING_CODE,
      h: tiling.h,
      tiling,
    };
  }
  if (
    tiling.info !== TILING_GROUP_INFO[tiling.group] ||
    tiling.info.id !== tiling.group
  ) {
    throw new Error(
      "surface-de-gpu: tiling must be the canonical resolveTiling result",
    );
  }
  if (tiling.info.dim !== dimension) {
    throw new Error(
      `surface-de-gpu: tiling group ${tiling.group} is ${tiling.info.dim}D, ` +
        `but this is a ${dimension}D core`,
    );
  }
  return {
    kind: "finite",
    code: tilingGroupCode(tiling.group),
    tiling,
  };
}

/** The lattice resolver's radius must be the exact estimator authority whose
 * corresponding params field the generated wrapper reads. Otherwise `h` and
 * the mandatory ball term would describe different canonical cells. */
function validateSurfaceLatticeRadius(
  info: SurfaceTilingWireInfo | null,
  authorityRadius: number,
): void {
  if (info?.kind === "lattice" && info.tiling.radius !== authorityRadius) {
    throw new Error(
      `surface-de-gpu: lattice radius ${info.tiling.radius} does not match ` +
        `the estimator authority ${authorityRadius}`,
    );
  }
}

function writeSurfaceTilingBlock(
  view: DataView,
  offset: number,
  tiling: SurfaceTilingWireInfo,
): void {
  view.setUint32(offset, tiling.code, true);
  if (tiling.kind === "lattice") {
    view.setFloat32(offset + 4, tiling.h, true);
    // Renderer-only outer radius in world units. The tail's third word was
    // zero pad before the lattice arm existed; finite tails still leave it
    // zero. The fourth word remains frozen zero pad — fade onset is a
    // source-generation policy derived from the authority radius, so merely
    // choosing a presentation constant cannot alter the params ABI.
    view.setFloat32(offset + 8, tiling.tiling.presentation.outerRadius, true);
  }
}

/** Shade uniform size under the pattern gate (shade mode): the 224-byte
 * layout plus the calibration quartet at the frozen offset 224 (layout
 * contract in the module doc). Only a shade kernel generated with
 * `pattern: true` declares the member, so a patterned session's host binds
 * THIS size to BOTH pipelines of the pair (a march struct ending at 224
 * reading a 240-byte buffer is valid WebGPU). {@link packSurfaceGpuShade}
 * returns this size exactly when its `patternCalibration` argument is
 * present, and the 224-byte buffer byte for byte when it is absent. */
export const SURFACE_GPU_SHADE_PATTERN_BYTES = 240;
/** Optional lighting tail starts after the frozen pattern quartet even
 * when pattern is absent. Existing 224/240-byte packs remain unchanged. */
export const SURFACE_GPU_SHADE_LIGHTING_BYTES =
  SURFACE_GPU_SHADE_PATTERN_BYTES + SURFACE_LIGHTING_LANE_COUNT * 16;

/**
 * The optical transport's ShadeParams member: ONE vec4f — `(replayPass, 0,
 * 0, 0)`, the current replay-pass index the transport dispatch was built
 * with — appended after the pattern quartet (at 240) when both gates are
 * live, at 224 when pattern is absent, and never with the lighting tail
 * (the transport and the cinematic entry both own the hit path, so a
 * kernel that declares one refuses the other at codegen). The member
 * exists only under shade + the optics gate; every kernel predating it
 * packs byte for byte. A shade kernel generated with optics and no
 * pattern is {@link SURFACE_GPU_SHADE_PATTERN_BYTES} (240) bytes — the
 * transport member lands exactly where the calibration quartet would —
 * and with pattern it is this constant (256).
 */
export const SURFACE_GPU_SHADE_OPTICS_BYTES =
  SURFACE_GPU_SHADE_PATTERN_BYTES + 16;

/** The pentagrid floor's gated shade tail: EIGHT vec4f — the 32-float wire
 * `packFloorPentagridUniforms` packs — declared as the shade struct's
 * `floorPentagrid` member ONLY under shade mode + the `floorPattern` gate,
 * APPENDED LAST in the struct's conditional chain (after the pattern
 * calibration, the lighting tail and the optics member), so no earlier
 * member's offset ever moves. The member's own offset is whatever the
 * conditional members before it close at — the packer mirrors the same
 * arithmetic; with none of them live the struct ends at
 * {@link SURFACE_GPU_SHADE_BYTES} + this. */
export const SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES = 8 * 16;

/** Transport-lane runtime work caps (the contract keeps work budgets OUT
 * of material identity — these are the runtime's, not the document's).
 * The distance-estimator boundary query costs an order of magnitude more
 * per path than the qualified fixture's DDA, so the production path caps
 * the per-sample path/interface budget below the oracle's own defaults;
 * a capped sample is unresolved and replays at the next pass's halved
 * theta, and the bench legs measure the real distribution. Never raised
 * to make a failing row green. */
export const SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS = 2048;
export const SURFACE_GPU_TRANSPORT_MAX_INTERFACES = 2048;

/** The closed-solid floor corridor's straight shadow-visibility march
 * step budget (`transportShadowVisibility`, one ray per call — the
 * rear-scene task's corridor fix). The strides step the certified
 * field's |f| on both sides — no stride can overshoot the boundary —
 * so a normal-incidence lobe traversal costs a handful of steps and
 * the budget paces the outside approach plus the grazing tail. 48 is
 * MEASURED, not tuned: the honest march of the grazing TIR control
 * (a unit sphere at x = 0.9, entry cos 0.44) spends 36 steps between
 * its entry and exit bands — the interior strides shrink as |f| near
 * both grazing faces — and the old 24 was sized under the band
 * mis-pairing that zeroed such rays at their ENTRY band, a defect the
 * pairing fix removed. The caps are the runtime's, not the document's
 * — never raised to make a failing row green. */
export const SURFACE_GPU_TRANSPORT_SHADOW_STEPS = 48;

/** Per-ray transport record status codes (transportState[ray*2+1].x, as
 * f32 values of these). PENDING re-traces from scratch at the next
 * replay pass; COMPLETE/RESIDUAL are accepted outcomes (the residual
 * gate is checked host-side per sample); UNRESOLVED and INVALID are
 * final for the frame — an invalid sample is never retried and neither
 * is ever presented as background (the pixel goes black and the frame's
 * counts disclose it). */
export const SURFACE_GPU_TRANSPORT_PENDING = 0;
export const SURFACE_GPU_TRANSPORT_COMPLETE = 1;
export const SURFACE_GPU_TRANSPORT_RESIDUAL = 2;
export const SURFACE_GPU_TRANSPORT_UNRESOLVED = 3;
export const SURFACE_GPU_TRANSPORT_INVALID = 4;
/** The status side-channel's "this ray is not the transport's" code: a
 * HIT whose slot resolves no optics — shadeRays owns the pixel. The host
 * reads it to keep later replay passes from re-paying the skip's
 * hit-info. */
export const SURFACE_GPU_TRANSPORT_SKIPPED = 5;

/** Failure kinds riding the record's second word (the oracle's
 * `DielectricTraceFailureKind`, enumerated for the f32 wire). */
/** Bisection steps of the sphere-inversion glass query's membership-crossed
 * branch (the query's doc): the bracket starts at one march stride and halves
 * each step, locating the crossing to a stride/4096 — far below the crossing
 * scale. Shared with the f64 twin, which imports it. */
export const SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS = 12;

export const SURFACE_GPU_TRANSPORT_FAILURE_NONE = 0;
export const SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED = 1;
export const SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES = 2;
export const SURFACE_GPU_TRANSPORT_FAILURE_STACK = 3;
export const SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL = 4;
export const SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS = 5;

/** The transportDump record's bytes: 12 vec4f per dispatch slot — the
 * primary origin/dir + theta/pass, the failing path's full state (origin,
 * dir, claim, interfaces, intrinsic anchor, flags), the walk's miss answer
 * (kind/reason/t + the 5.0 magic), and the anchor the query reported. */
export const SURFACE_GPU_TRANSPORT_DEBUG_RECORD_BYTES = 12 * 16;

/** The chain dump's ring cap per dispatch slot
 * (opts.transportChainDump): past it the trace keeps walking but stops
 * recording — a cycled chain reports its first events, which is the
 * divergence's window (the cycle's period is a handful of events; 64
 * covers entry plus two periods, and keeps the bench's padded dispatch
 * buffer under ~1 MB). */
export const SURFACE_GPU_TRANSPORT_CHAIN_CAP = 64;
/** The chain record's vec4f count per event: the query state (origin,
 * dir, claim, the full anchor, interfaces, bound), the answer's
 * kind/reason/t/normal + media transition, and the anchor out. */
export const SURFACE_GPU_TRANSPORT_CHAIN_RECORD_VECS = 12;

/** Boundary-query refusal reasons riding the record's third word (the
 * oracle's refusal vocabulary, enumerated). STATE_MISMATCH belongs to the
 * closed-solid backend: the signed field's membership contradicts the
 * caller-carried medium beyond the anchor envelope. */
export const SURFACE_GPU_TRANSPORT_REASON_NONE = 0;
export const SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP = 1;
export const SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT = 2;
export const SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH = 3;

/** Ray-state status codes (the `y` component of a march state vec4).
 * PLANE exists only in `groundPlane: true` kernels: a MISS
 * whose ray crosses the ground plane inside the fade band — the host
 * prices these WITH the hits (they pay the shadow/AO probe evals a hit
 * pays), where plain misses stay one background write. */
export const SURFACE_GPU_RAY_ACTIVE = 0;
export const SURFACE_GPU_RAY_HIT = 1;
export const SURFACE_GPU_RAY_MISS = 2;
export const SURFACE_GPU_RAY_EXHAUSTED = 3;
export const SURFACE_GPU_RAY_PLANE = 4;

/** How many f32 words of frontier state one descent keeps per thread:
 * the oracle's 14 scratch arrays (6 current-frontier + 8 next-level). */
export const SURFACE_GPU_FRONTIER_ARRAYS = 14;

export interface SurfaceGpuKernelOptions {
  /** Emit only the formula field and its hit attribution. The caller owns
   * the entry point and group 0. The Surface params and tables use group 1. */
  glassField?: boolean;

  /** Optional linear HDR shade path. Inert in march/eval; absence preserves
   * shader source and the RGBA8 output layout. Binding6 becomes vec4f/ray,
   * binding12 supplies the optional actual raster backdrop. */
  lighting?: boolean;
  /** Which entry point (and binding interface) to generate. */
  mode: "eval" | "march" | "shade";
  /** Eval diagnostic: return the certified march stride instead of the
   * legacy acceptance distance. Uses the same scalar result buffer and
   * cutoff contract; ordinary eval and all shading keep their old values.
   * Inert outside eval mode. */
  evalStride?: boolean;
  /** Which CORE BODY to emit (module doc). "fold" (the default, and
   * every config predating the second core, byte-identical source) is the
   * width-`width` fold frontier mirroring `estimateDistance`; "affine" is
   * the fixed width-4 refined ladder mirroring `estimateDistanceRefined`
   * — the estimator a FOLD-FREE base map set is entitled to. Pick between
   * those two the way the CPU does, off `deHasFolds(de)`. Under "affine"
   * the `width`, `sharedFrontier`, `bnbStage2` and `shadeDeWidth` options
   * are all inert (the ladder has one width and no branch fan to cheapen
   * — the GLSL affine arm carries no probe either). "escape" is the
   * forward escape-time loop mirroring `estimateEscapeDistance` for
   * `analyzeEscapeSystem` systems, CYCLING through its formula chain
   * — pack with {@link packEscapeGpuParams} AND
   * {@link packEscapeGpuMaps} (binding 1 carries one `GpuMap` per link),
   * same inert options as "affine", and `lens` throws.
   * "affine4" is the refined ladder ONE DIMENSION UP
   * — `surface-de-4d.ts`'s `estimateDistance4Refined` behind the view
   * lift (rotor + w0 + slice-thickness slab) — for `analyzeSurfaceSystem4`
   * systems: pack with {@link packSurface4GpuParams} +
   * {@link packSurfaceGpuMaps4} (binding 1 is `array<GpuMap4>`), same
   * inert options as "affine", and a nonzero `footprint` throws at pack.
   * `lens` is LIVE — `descendLens4`'s branch sweep around this REFINED
   * core, i.e. `descendLens4(refine=true)`.
   * "fold4" is the FOLD frontier one dimension up —
   * `surface-de-4d.ts`'s `descendFold4` refine=FALSE (3D's fold-core
   * precedent: refinement measured a value no-op on pure-fold systems)
   * behind the same view lift — for 4D systems whose base maps fold.
   * Pack it exactly like "affine4" (same params tail, same `GpuMap4`
   * maps, same footprint throw); `width` is LIVE here as it is under
   * "fold", `shadeDeWidth` emits the same probe descent, and
   * `sharedFrontier`/`bnbStage2` are inert by measured 3D verdict (see
   * their own docs). `lens` wraps it in the same sweep at
   * `descendLens4(refine=FALSE)` — the core cutoff the wrapper hands
   * down is the CPU's `refine ? innerCutoff : 0`, so this arm passes 0.
   * "bulb" is the escape core's SIBLING — `bulb-de.ts`'s
   * `estimateBulbDistance`, the forward triplex-power orbit — for
   * `analyzeBulbSystem` systems: pack with {@link packBulbGpuParams},
   * skip the maps buffer (binding 1 is not declared), same inert
   * options as "escape", and `lens`/`balloon` throw for the same
   * reasons. Deliberately NOT a fourth `foldKind` on the escape core:
   * those bodies dispatch on `kind != 2` / `kind != 1`, so an
   * unrecognized kind would silently run both folds.
   * "escape4" is the escape core ONE DIMENSION UP —
   * `escape-de-4d.ts`'s `estimateEscapeDistance4` behind the 4D cores'
   * view lift — for `analyzeEscapeSystem4` systems: pack with
   * {@link packEscape4GpuParams} AND {@link packEscape4GpuMaps} (binding
   * 1 is `array<GpuMap4>` carrying one FORWARD 4x4 per link), same inert
   * options as "escape", `lens`/`balloon` throw, `groundPlane` composes,
   * and a nonzero `footprint` or `sliceHalfW` throws at pack.
   * "sphereInv" and "sphereInv4" are the SPHERE-INVERSION cores —
   * `sphere-inversion-de.ts` / `-de-4d.ts`'s seed-orbit estimator, emitted
   * once for both dimensions by `surface-sphere-inversion-gpu.ts`'s
   * `sphereInversionWgslSource` (the 4D one behind escape4's view lift).
   * Neither a descent nor a forward orbit: binding 1 is re-typed
   * `siTable: array<vec4f>` ({@link packSphereInversionGpuTables}), the
   * header rides the variant block ({@link packSphereInversionGpuParams} /
   * {@link packSphereInversion4GpuParams}). `groundPlane`, `finish`,
   * `lighting`, `statusOut`, `rays` and `evalStride` compose; `width`,
   * `shadeDeWidth`, `sharedFrontier`, `bnbStage2`, `slabExt` and
   * `mapsUniform` are inert; lens, balloon, tiling, shape trap (colour and
   * geometry), condensation, schedule, xaos, pattern, optics and the slab
   * cover THROW, each with its reason (docs/sphere-inversion-gpu.md
   * section 3).
   * "finite" and "finite4" are the FINITE-SOLID cores — the study's
   * level-N cell decomposition displayed co-extensively
   * (`finite-solid.ts`'s construction), emitted once for both dimensions
   * by `surface-finite-solid-gpu.ts` (`finiteSolidDisplaySource`: the
   * certified hybrid display DE). Bindingless like "bulb"; the params
   * tail is the 16-byte finite block ({@link packSurfaceGpuParamsFinite} /
   * {@link packSurfaceGpuParamsFinite4}); the 4D pose IS the shared 4D
   * tail's rotor rows + w0. `finish`, `lighting`, `statusOut`, `rays` and
   * `evalStride` compose; `width`, `shadeDeWidth`, `sharedFrontier`,
   * `bnbStage2`, `slabExt` and `mapsUniform` are inert; lens, balloon,
   * tiling, shape trap, condensation, schedule, xaos, pattern, a nonzero
   * footprint and — 4D — a nonzero slab THROW. With `optics: true` and
   * `opticsBackend: "finiteSolid"` the shade kernel's transport walks the
   * exact DDA (`finiteSolidTransportSource`). */
  core?:
    | "fold"
    | "affine"
    | "escape"
    | "affine4"
    | "fold4"
    | "bulb"
    | "escape4"
    | "sphereInv"
    | "sphereInv4"
    | "finite"
    | "finite4"
    | "menger"
    | "menger4"
    | "sphaira"
    | "sphaira4";
  /** Emit the FOLD FINAL-transform lens wrapper (`descendLens`, the
   * pure-fold final lens's vocabulary; the 4D arm lifts it to the 4D
   * cores as `descendLens4`): the descent body (any core but
   * "escape") is renamed `surfaceDECore` and a new `surfaceDE` sweeps
   * the lens's inverse fold branches around it, each an affine-lensed
   * core descent — so the mode entries' call sites are untouched text.
   * Absent or false reproduces the no-lens source byte for byte. Branch
   * kind and count are RUNTIME params (one pipeline per session, GLSL
   * parity). In shade mode the hit-info descent gets the same treatment
   * (renamed core + argmin-sweep wrapper) and the probe, when emitted, its
   * own renamed sweep — the fold-lens port's stage C. Under the 4D cores
   * the wrapper additionally OWNS THE VIEW LIFT — a documented deviation
   * from 3D's untouched-core signatures, forced by where the lift lives
   * (THE FOLD-LENS WRAPPER in the module doc) — and the lens rides the
   * appended {@link SURFACE_GPU_PARAMS4_LENS_BYTES} params block. */
  lens?: boolean;
  /** Apply the fold-final transform's own post-affine inverse before the
   * lens fold sweep. This is a separate compile gate so a lens whose post
   * is absent retains the pre-post generated source byte for byte. Its
   * inverse rows ride a params tail appended after every older optional
   * block; hosts must pair this flag with a post-bearing `foldFinal` packed
   * by {@link packSurfaceGpuParams}/{@link packSurface4GpuParams}. */
  lensPost?: boolean;
  /** Wrap the compiled variant in the BALLOON inverted-union
   * (`balloon-de.ts`'s `estimateBalloonDistance`, the SURFACE_BALLOON
   * GLSL arm's WGSL twin): after the (optional) lens composition
   * produces the block owning the public names — core, or lens wrapper
   * over core — those publics rename one level out to
   * `surfaceDE*Fractal` and an appended wrapper owns the public
   * `surfaceDE`/`surfaceDEProbe`/`surfaceDEHitInfo`, evaluating
   * `min(DE(p), (|p−c|/rho)·DE(I(p)))` over them — the lens's
   * token-rename mechanism one level further out, composing over ANY 3D
   * descent variant (fold/affine, lens or not), so the mode entries'
   * call sites stay textually untouched (THE BALLOON WRAPPER in the
   * module doc). Balloon params ride the appended {@link
   * SURFACE_GPU_PARAMS_BALLOON_BYTES} params block ({@link
   * packSurfaceGpuParams}'s third argument — a balloon kernel must be
   * fed a balloon-packed buffer). Absent or false reproduces the
   * no-balloon source byte for byte. Every FORWARD core THROWS — a
   * forward-orbit solid's interior reaches the ball center, so its echo
   * swallows the camera (the measured verdict for the escape folds,
   * re-measured on the Mandelbulb rather than inherited); those sessions
   * render plain. The 4D DESCENT cores compose, on the appended {@link
   * SURFACE_GPU_PARAMS4_BALLOON_BYTES} block ({@link
   * packSurface4GpuParams}'s `balloon` argument) — the wrapper text is
   * unchanged, which is what makes the semantics slice-then-invert (THE
   * BALLOON WRAPPER in the module doc). */
  balloon?: boolean;
  /** Ground plane: an infinite one-sided floor below the
   * session ball that MISS rays classify against in the march — a ray
   * crossing the floor inside the fade band terminates {@link
   * SURFACE_GPU_RAY_PLANE} instead of MISS (both sphere-gate early-outs
   * and the step loop's sphere exit; EXHAUSTED never planes) — and the
   * shade entry lights at the analytic crossing with the hit path's
   * penumbra-shadow/AO loops (probe-width discipline included), fog and
   * a radial fade into the pixel's own backdrop, mirroring the
   * SURFACE_GROUND_PLANE GLSL arm term for term. Plane quantities ride
   * the appended {@link SURFACE_GPU_PARAMS_PLANE_BYTES} params block
   * ({@link packSurfaceGpuParams}/{@link packEscapeGpuParams}'s
   * `groundPlane` argument — a plane kernel must be fed a plane-packed
   * buffer). Absent or false reproduces the no-plane source byte for
   * byte. `balloon` THROWS (the enclosing shell has no horizon for a
   * floor to sit on — the GLSL arm refuses the same pair); EVERY core is
   * supported — both FORWARD cores (the classic Mandelbox/Mandelbulb
   * floor) and the three 4D ones, whose plane block
   * rides the appended {@link SURFACE_GPU_PARAMS4_PLANE_BYTES} instead —
   * and `lens` composes exactly as the GLSL side's stripped lens+plane
   * program does. Inert in eval mode (no rays terminate). */
  groundPlane?: boolean;
  /** Space tiling, resolved by `tiling.ts` before this seam. Finite group
   * roots and either arm's optional analytic clip bake into the source; the
   * exact 16-byte tail carries a construction code plus lattice `h` when
   * live. Both wrappers fold the query FIRST and call the otherwise untouched
   * compiled core/lens once. Finite then maxes with the clip; lattice maxes
   * with its mandatory origin ball and the clip — `tiling-de.ts` exactly.
   * Null/absent emits the pre-tiling source byte for byte, and the finite arm
   * retains its already-shipped source byte for byte. All seven cores compose;
   * The core's kaleidoscope stays inside that call; no commuting is needed
   * (docs/tiling-contract.md). Lattice Balloon and a real 4D slab remain refused. Mesh-bearing
   * clips are refused until tiling owns a mesh-atlas binding. */
  tiling?: ResolvedTiling | null;
  /** Per-slot surface FINISHES (surface-finish.ts): replace the shade
   * entry's fixed Blinn-Phong lines with the emitted `finishShade`
   * (`surfaceFinishShadeSource(SURFACE_FINISH_WGSL)`) reading each hit
   * slot's authored lanes. Absent or false reproduces today's source
   * BYTE FOR BYTE across every mode/core/variant — and that is the
   * feature's byte-identity MECHANISM, not a convenience: `pow(x, 32.0)`
   * literal -> a per-slot uniform value is NOT an exact identity, so the
   * parametric path is compile-gated and an unauthored document compiles
   * literally today's program text (`foldVariationFn`'s
   * same-function-object philosophy applied to shaders; the classic
   * params reproduce the fixed formula's VALUES, never its bytes).
   * `finish: true` changes SHADE-MODE emission alone: march/eval kernels
   * never read `shadeMaps`, so their source stays byte-identical even
   * with the flag on — one options object can build a session's march
   * and shade kernels. Under shade + finish the `shadeMaps` stride grows
   * 1 -> 3 vec4f per slot: `[0]` (rgb, trapIndex) unchanged, `[1]` =
   * (specular, shininess, metalness, reflect), `[2]` = (transmit,
   * reflectionTint, patternConfig, scale); finish-only materials keep B.zw
   * zero, byte-identical to the pre-pattern stride. The lane order is
   * `surfaceMaterialLanes`' — the ONE definition, shared with the GLSL
   * uniform pair. Pack the buffer with {@link packSurfaceGpuShadeMaps}'
   * material slots, present exactly when finish OR pattern is set.
   * Deliberately NO `ShadeParams` append ({@link SURFACE_GPU_SHADE_BYTES}
   * stays 224) and NO frozen params-block change at any offset in either
   * dimension — the wire is the per-slot shadeMaps lane alone. The
   * FORWARD cores (escape/bulb/escape4) leave `hi.firstChoice` at its
   * constructed 0, so slot 0 IS their wire: the shared host selector's
   * first positive-weight transform, deterministic and disclosed. Under
   * `balloon` a shell
   * hit's `firstChoice` comes from the hit-info descent at the INVERTED
   * point, so the echo inherits its source map's finish for free —
   * `balloonTint`'s albedo-side mix and its ordering are unchanged (the
   * tint applies to `base` BEFORE `finishShade` sees it). The ground
   * plane stays MATTE: `shadeGroundPlane` is untouched by this flag (its
   * own recorded "lighting minus specular" decision). Composes with
   * every core and with lens/balloon/groundPlane — no new throws. */
  finish?: boolean;
  /** Independent per-slot patterned-albedo gate. Under shade mode it makes
   * shadeMaps stride 3, fetches the shared A/B lanes even when `finish` is
   * false (pattern-only keeps the fixed classic lighting lines), carries
   * the hit's raw attractor-frame source point on the hit-info (the
   * `source4` member), and splices the ONE shared pattern body
   * (surface-pattern-shade.ts's WGSL twin) plus the pattern arm's call
   * into the shade entry — the document's order: color source -> balloon
   * palette -> tint -> pattern -> lighting -> fog. The 224-byte ShadeParams layout
   * grows to 240 under shade+pattern with the calibration quartet
   * (`shade.patternCalibration`); march/eval kernels stay byte-identical,
   * and so does every pattern-absent shade kernel. */
  pattern?: boolean;
  /** The optical transport gate (`docs/surface-dielectric-transport.md`):
   * under SHADE mode it splices `dielectricOpticsSource("wgsl")` — the ONE
   * shared optics body, verbatim — plus the production boundary query (a
   * bounded march of the composed public estimator at
   * `DIELECTRIC_CROSSING_EPS_REL` of the slot's optical radius, anchored
   * same-boundary suppression per `DIELECTRIC_ANCHOR_ENVELOPE_REL`, the
   * march's own domain gates) and a second entry `transportRays` beside
   * `shadeRays`. The transport reads TWO new bindings: 13
   * `opticsMaps` (the frozen `packSurfaceGpuOpticsMaps` lane pair per
   * slot) and 14 `transportState` (two vec4f per ray: radiance.rgb +
   * residual, then status/failure/reason/generation), and ONE
   * `ShadeParams` member — `transport: vec4f`, the replay-pass word
   * (`SURFACE_GPU_SHADE_OPTICS_BYTES` / the pattern-absent 240).
   * Absent or false reproduces today's source BYTE FOR BYTE across every
   * mode/core/variant — the finish gate's compile-gate mechanism is the
   * whole feature's identity discipline: a document without authored
   * transmission compiles literally today's program text, constructs no
   * trace, and the classic finish path (including a legacy
   * `finish.transmit`) is untouched. The transport entry routes per ray:
   * a HIT whose slot resolves optics runs the replay-pass dielectric
   * trace (medium state caller-carried; a crossing's medium flip is
   * definitional, never a distance-sign inference), while a HIT on a
   * classic slot returns after one hit-info evaluation — shadeRays owns
   * that pixel exactly as before. Refusals, guards and inside misses are
   * unresolved work, never background; an invalid or schedule-exhausted
   * sample goes black with the frame's counts disclosing it. Composes
   * with every core and with lens/tiling/balloon/groundPlane (the
   * boundary query rides the same composed estimator the primary march
   * does); REFUSES the lighting gate — both entries own the hit path's
   * output. Rear radiance is the ENVIRONMENT ONLY in this emission
   * (backdrop + the ground-plane terminal, linearized by the file's 2.2
   * convention); rear fractal geometry is the rear-scene task's seam
   * (`transportRearRadiance`, one function). The GLSL twins arrive
   * separately. */
  optics?: boolean;
  /** The optical transport's per-sample path budget — the runtime's, not
   * the document's (the contract keeps work budgets out of material
   * identity), exposed so a caller can bound one dispatch's worst case:
   * the production lane sizes batches from measurements, and the
   * agreement legs bound their control dispatch under the job-watchdog/
   * kernel-driver submission ceilings. Both caps (processed paths and
   * interfaces — the oracle couples them) emit from this one number.
   * Absent emits the shipped cap byte-identically. */
  transportMaxPaths?: number;
  /** Finite optics shade only: pause after this many additional processed
   * paths, retaining the same LIFO trace and replay threshold in binding 1.
   * This is a scheduling quantum, not a work limit. Direct codegen defaults
   * to uninterrupted execution (undefined/0); the host explicitly supplies
   * its resolved production default. No other core or entry is changed. */
  finiteTransportChunkPaths?: number;
  /** Sphere-inversion glass shade only: the same continuation over the
   * generic path stride, pausing after this many additional processed
   * paths. Its storage takes binding 16 (binding 1 is the family's
   * `siTable`), and every WGSL identifier the finite text calls `finite*`
   * emits as `si*`. Direct codegen defaults to uninterrupted execution
   * (undefined/0); the host supplies the resolved production quantum. */
  sphereInversionTransportChunkPaths?: number;
  /** Sphere-inversion glass continuation only: the pending chain's replay
   * log (`finite-transport-work.ts`'s log constants). While a pool slot
   * traces pass k it appends each processed path's boundary-query answer
   * to its log region, and pass k+1 — pinned to the same slot by the
   * host, since the log rides the slot — consumes the region in order
   * for every pop whose bound exceeds pass k's theta (exactly the pops
   * pass k processed; the oracle's superset-in-order argument, executed
   * and verified by the fixture's replay arm) and answers only the new
   * band's queries itself. The radiance/residual arithmetic is untouched
   * (same order, same values), so no pixel moves; only the skipped
   * queries' march cost is saved — the cold pending chain's recompute,
   * which the fixture measured at 82% of pass 1. A pass writing region
   * parity k reads region parity k-1, whose header names the ray and
   * pass that wrote it: a slot inherited from another trace (a promoted
   * speculative pass) fails the check and recomputes whole. Absent/false
   * — every other backend, the unchunked diagnostics, the bench's log-off
   * arm — reproduces today's source BYTE FOR BYTE and allocates nothing. */
  transportLog?: boolean;
  /** The pentagrid floor's gate (`fractal/pentagrid-floor.ts`): the floor
   * PATTERN is a look field, so this flag keys the TEXT, never the pattern
   * value — a floor session compiles it exactly when the ground-plane arm
   * is on, and a live pattern/rule/palette/grout edit is a uniform rewrite
   * of the 32-float tail, never a kernel regeneration. Under SHADE mode it
   * declares the shade struct's `floorPentagrid: array<vec4f, 8>` member
   * (appended LAST in the conditional chain —
   * {@link SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES}), splices the ONE shared
   * WGSL floor body (`pentagridFloorAlbedoSource`) beside the checker
   * branch both floor sites dispatch against (the checker text stays
   * inline), widens the pattern dispatch to
   * `>= 1.5` pentagrid / `>= 0.5` checker, and threads the finish room
   * body's pentagrid reflection + the `acceptEps` parameter it reads
   * (`params.pixelEps`, the march's own acceptance slope). The floor body
   * reads `shade.floorPentagrid` and `params.groundAlbedo` — the look's
   * wire on the shade struct, the ball on the geometry block. March and
   * eval kernels stay byte-identical (structurally inert outside shade
   * mode), and so does every floorPattern-absent shade kernel. THROWS
   * without `groundPlane` — there is no floor to paint. */
  floorPattern?: boolean;
  /** Finite DDA only: retain each axis's crossing time until its cell
   * changes, with the same division and tie order. Default true; false
   * preserves the original uncached query for diagnostic comparisons. */
  finiteCacheCrossings?: boolean;
  /** General finite optics only: shade the transport's OPAQUE terminals
   * (a per-map-media path meeting an opaque subtree) with a deterministic
   * per-branch control color instead of the shade entry's own lighting —
   * the bench legs' form, which the CPU fixture mirrors (the fixture has
   * no shade entry to reproduce). Production leaves it absent. */
  finiteOpaqueControl?: boolean;
  /** DIAGNOSTIC: on the finite backends, dump every unresolved trace's
   * failing-path state — the primary origin/dir, theta/pass, the failing
   * path's full {@link TransportPath} (origin, dir, claim, anchor), and
   * the walk's own answer — to storage binding 17 as 12 vec4f per ray,
   * written at the INSIDE-MISS site and read by the host per failed slot.
   * The gate's inside-miss residue's replay instrument: the app's exact
   * failing rays, as the kernel's own f32 saw them, for the fixture twin
   * to replay. Shade mode + optics only; absent/false reproduces today's
   * source BYTE FOR BYTE and allocates nothing. */
  transportDump?: boolean;
  /** DIAGNOSTIC: on the finite backends, record every chained boundary
   * query a transportTrace makes — the query state (origin, dir, claim,
   * the full anchor), the path's interfaces/bound, and the walk's answer
   * (kind/reason/t/normal, the media transition, the anchor out) — 12
   * vec4f per event, per dispatch slot, to storage binding 18, capped at
   * {@link SURFACE_GPU_TRANSPORT_CHAIN_CAP} events. The bench's replay
   * instrument for a chain whose own states neither mirror can reproduce:
   * the twin's chain replay agrees query by query while the kernel's own
   * chain cycles (measured, finiteGeneralSierpinski3). Shade mode + the
   * finite query only; absent/false reproduces today's source BYTE FOR
   * BYTE and allocates nothing. */
  transportChainDump?: boolean;
  /** The optical transport's boundary backend. `"estimator"` — absent's
   * meaning, byte-identical — marches the composed PUBLIC estimator: the
   * query the renderer-envelope leg measured, sound from OUTSIDE only
   * (the envelope's structural finding: an inside path either misses the
   * domain or crawls its anchor suppression into the step cap).
   * `"closedSolid"` swaps the query body for the closed-solid backend:
   * the SAME march structure over the session's SIGNED closed-solid
   * field — the condensation union at the root, the term the primary
   * march itself uses — whose sign unlocks the inside traversal a
   * refracted child needs (glass IS refraction IS an inside path).
   * Outside, the field understates the distance and the march steps it
   * forward; inside, |f| is the deepest containing part's certified
   * depth, which bounds the distance to the union's complement (the
   * merged interval along the ray ends at the LAST containing part's
   * exit), so a step cannot cross the boundary without sampling its
   * band. The caller-carried medium is CROSS-CHECKED at the anchored
   * restart — beyond the anchor envelope a contradiction refuses
   * state-mismatch, the qualified fixture's exact-occupancy discipline
   * made real by the sign — and the crossing band is two-sided
   * (|f| < eps). The anchor envelope, crossing scale, step budget,
   * domain gate and normal taps stay the estimator query's own
   * definitions; the estimator body's emitted text is unchanged. Shade
   * mode only (it rides the optics gate). REFUSES: no condensation
   * emitters (the signed field IS their union), graph-directed
   * selection, hybrid schedules, the fold-final lens, tiling and balloon
   * (the wrapped displayed solid is no longer the base union the field
   * describes — those sessions keep the estimator query and its
   * disclosed vacuous-optics state), and mesh-bearing emitter shapes
   * (the mesh lattice's interior band is not a certified stepping bound;
   * the mesh's declared-resolution treatment is its own follow-up).
   * `"finiteSolid"` swaps the query for the finite-solid DDA
   * (`finite-solid.ts`'s exact boundary query, emitted by
   * `surface-finite-solid-gpu.ts`'s `finiteSolidTransportSource`):
   * integer cells, analytic planes, NO distance epsilon, the FULL anchor
   * contract (intrinsic point + tied-plane mask + plane/cell indices)
   * carried on `TransportPath` — the qualified fixture's whole point is
   * that f32 reconstruction of cell identities is lossy, so the anchored
   * restart consumes the anchor, never a point. Requires the finite cores
   * (the displayed cells ARE the optical solid — the co-extension rule)
   * and {@link SurfaceGpuKernelOptions.finiteSolid}'s construction; the
   * medium state is cross-checked at the anchored restart exactly as the
   * closed-solid query's is. Shade mode only (it rides the optics gate).
   * `"sphereInversion"` is the CURVED-GLASS backend: the closed-solid
   * query's march over the sphere-inversion family's SIGNED field — the
   * shipped estimator outside, the transported certified clearance inside
   * (`sphereInversionWgslSource`'s `signed` body, pinned to
   * `sphereInversionSignedF32` and through it to the f64
   * `sphereInversionSignedDistance`/`-4`) — plus the MEMBERSHIP GATE the f64
   * twin (`surface-transport-fixture.ts`'s `contains`) carries: the field is
   * a certified BOUND, not a signed distance, so its band also fires where
   * the bound is merely loose (every near-kissing tangency), and a crossing
   * is accepted only where exact membership FLIPS across the landing. The
   * medium cross-check and the shadow march's crossings ask the same
   * predicate. Requires the sphere-inversion cores (the displayed set IS the
   * optical solid); COMPUTE-ONLY in both dimensions by decision, so no
   * fragment arm has a twin. Absent, the closed-solid emission is
   * byte-identical. */
  opticsBackend?:
    "estimator" | "closedSolid" | "finiteSolid" | "sphereInversion";
  /** The GENERAL CURVED SOLID (`condensation-solid-gpu.ts`): with
   * `opticsBackend: "closedSolid"` on the plain affine cores, the closed-
   * solid field becomes the depth band's word-tree search over the
   * session's baked edges instead of the root term. Everything above the
   * field — the query, the medium cross-check, the shadow march — is the
   * closed-solid backend's, unchanged. Requires condensation emitters and
   * recursive maps (emitter-only C0 keeps the root field), and the wire's
   * dimension must match the core's. Absent/null is byte-identical. */
  condensationSolid?: CondensationSolidWire | null;
  /** Emit the 4D closed-solid field's CANONICAL-POSE FAST BODY beside the
   * general search (`condensation-solid-gpu.ts`'s `canonicalFast`): the
   * 3D restriction's search, dispatched by the live
   * `shade.transport.z` word whenever the pose admission passes. The
   * caller must gate the packed word on the SAME admission the emission
   * assumes — the fast body is the canonical pose's field and nothing
   * else. Requires `condensationSolid` on a 4D core; absent/false is
   * byte-identical. */
  condensationSolidFast?: boolean;
  /** The sphere-inversion glass backend's EXACT MÖBIUS NORMAL, OPT-IN and
   * not the shipped default: every transport normal (the boundary query's
   * landing and reported normals, the floor shadow's crossings) comes from
   * the binding member's folded normal reflected back
   * through the fold (`sphere-inversion.ts`'s
   * `sphereInversionFoldedNormal`, one estimator evaluation) instead of four
   * tetrahedron taps, falling back to the taps where no gradient exists.
   * It changes the normal the starters' images were approved with, so it
   * is a LOOK decision and ships only as this A/B arm
   * (`docs/sphere-inversion-family.md`, "The exact normal"). Requires
   * `opticsBackend: "sphereInversion"`; absent/false is byte-identical. */
  sphereInversionExactNormal?: boolean;
  /** The sphere-inversion cores' ONE construction (`sphereInv`/
   * `sphereInv4` only): its generator count and fold depth size the
   * estimator's per-evaluation private arrays and the fold's structural
   * loop bound (`sphereInversionWgslSource`'s `shape`) instead of the
   * registry maxima. The arithmetic is unchanged; the kernel must be run
   * only against that construction's table. Absent is byte-identical. */
  sphereInversionShape?: SphereInversionWgslShape;
  /** The sphere-inversion cores' table in WORKGROUP memory: its vec4
   * count, the construction's whole table (`sphereInversionWgslSource`'s
   * `workgroupTable`). Every entry of the module copies it first, then
   * reads it from there. Requires `sphereInversionShape` (the same frozen
   * construction). Absent is byte-identical. */
  sphereInversionWorkgroupTable?: number;
  /** The finite-solid construction wire (`core: "finite"` / `"finite4"`
   * and `opticsBackend: "finiteSolid"`): the authored level 0..2 of the
   * admitted document (`analyzeFiniteSolidSystem`'s verdict — the gate
   * lives in the routing; codegen only validates the range). The half
   * extent is the module's constant and the grid size derives from the
   * level; both ride the params tail so the kernel reads one wire.
   * `general` present swaps the construction for the document's OWN maps
   * (`analyzeFiniteSolidGeneral`'s simplicial word tree, level 0..4): the
   * maps, their inverses, the root simplex and the level boxes bake into
   * the source (the tiling clip's pattern), the params tail and packers
   * stay byte-identical, and the admission lives in the routing (the
   * general analysis's verdict — codegen validates the shape).
   * `composite` (requires a glass-only `general` wire) renders the opaque
   * maps as the TRUE ATTRACTOR under the glass cells
   * (`surface-finite-composite-gpu.ts`): the shipped affine / affine4
   * refined descent spliced in per opaque branch, its params in the
   * appended opaque-descent block ({@link packSurfaceGpuParamsFinite}'s
   * `composite` argument), its maps baked. Absent is byte-identical. */
  finiteSolid?: {
    level: number;
    general?: FiniteSolidGeneralWire;
    composite?: FiniteSolidCompositeWire;
  } | null;
  /** The escape family's SHAPE-TRAP color channel (`types.ts`'s ShapeTrap;
   * the formula is `escape-de.ts`'s, defined once): bake this spec's SDF
   * into the kernel (`shapeSdfSource`, the create-time-geometry decision —
   * the finish flag's compile-gate precedent), run the trap's two
   * accumulators inside the shade hit-info orbit, carry the value as the
   * hit-info's `shapeTrap` member, and let the shade entry's color-source
   * dispatch read it at source 6. The LIVE pose/mode/threshold/fade
   * quantities ride the appended trap params block (module doc's layout;
   * {@link SURFACE_GPU_PARAMS_TRAP_BYTES} /
   * {@link SURFACE_GPU_PARAMS4_TRAP_BYTES}) — pack with the packers'
   * `shapeTrap` argument. FORWARD cores only (escape, bulb, escape4):
   * every descent core THROWS — the channel is the escape family's, and
   * the descent hit-info is a branch sweep with no forward orbit for the
   * accumulator to ride. Absent or null reproduces the trap-free source
   * BYTE FOR BYTE across every mode/core/variant. COLOR ONLY: march/eval
   * bodies never read the block (their structs declare it so one options
   * object builds a session's kernel pair), and no marching quantity
   * changes at any color setting. Geometry is the independent gate below. */
  shapeTrap?: ShapeSpec | null;
  /** Optional marching use of {@link shapeTrap}. Pass the SAME resolved trap
   * used by the params packer (it is accepted structurally, but only the flag
   * and these two endpoints are read). `geometry: true` compiles the
   * fold-chain term into `core: "escape"` / `"escape4"`; the posed SDF keeps
   * reading the existing live inverse pose/scale block, while the inclusive
   * zero-based band is a create-time constant. Omitted/null/false keeps the
   * color-only source byte-identical. `core: "bulb"` throws when enabled: its
   * power orbit is not eligible geometry and must never change silently. */
  shapeTrapGeometry?: Pick<
    ResolvedShapeTrap,
    "geometry" | "geometryLevelMin" | "geometryLevelMax"
  > | null;
  /** Condensation codegen input. Pass the DE's recursive map count plus its
   * symmetry-expanded emitters directly; codegen validates the same 24-record
   * and unique-shade suffix contract as the packers, then bakes one ShapeSpec
   * per unique base-emitter shade. Absent, null, or an empty emitter list
   * emits the pre-condensation source byte for byte. Descent cores only.
   * `sigmaMin` (the emitter affine's smallest singular value) is the
   * declared-resolution stride cap's world scale for mesh-bearing emitter
   * shapes — the closed-solid mesh treatment's derivation reads it. */
  condensation?: {
    mapCount: number;
    emitters: readonly {
      shape: ShapeSpec;
      shadeIndex: number;
      sigmaMin: number;
    }[];
  } | null;
  /** Hybrid alphabet codegen gate. `mapCount` is the recursive A count;
   * `scheduleMapCount` is the affine B suffix packed immediately after A.
   * A missing/null/zero-B value emits the legacy source byte for byte. */
  schedule?: {
    mapCount: number;
    scheduleMapCount: number;
  } | null;
  /** Graph-directed inverse-chain gate. `predecessorMasks[current]` has
   * bit `source` set exactly when the forward edge source -> current is
   * effective after weight support and the chaos game's degenerate-row
   * fallback. Recursive A states occupy the first map slots; unique
   * condensation emitters follow them and symmetry copies share a state.
   * Missing/null/zero-state input emits the classic source byte for byte. */
  chaos?: {
    activeStateCount: number;
    predecessorMasks: ArrayLike<number>;
  } | null;
  /** ROOT VISIBILITY gate (`surface-de.ts`'s `surfaceRootHides`): some map
   * or emitter carries `rootHidden`, so the descents skip it at the first A
   * level. The flag rides a lane the map record already had spare (`p1.y` in
   * 3D, `p1.z` in 4D), so the wire and the strides do not move. Derive it
   * with `surfaceHasRootOpacity`. Descent cores only. Absent or false
   * emits the classic source byte for byte, and packs the classic bytes. */
  rootHidden?: boolean;
  /** Per-map STATE-BOUND lane. When on, `GpuMap`/`GpuMap4` gain one
   * appended `stateBound: vec4f` member (`xyz` center, `w` radius) and the
   * affine ladders read it in place of the global ball wherever the CPU's
   * `descend`/`refinedCertValue` read a `SurfaceDEMap.stateBound*` field —
   * the multi-component fit that gives each xaos block its own descent
   * frame. Pack the maps buffer with `packSurfaceGpuMaps`/
   * `packSurfaceGpuMaps4` under the SAME `{ stateBounds: true }`, or the
   * stride disagrees; a zero lane falls back to the global ball, so a
   * DE without per-state bounds renders value for value either way.
   * Supported by `core: "affine"`/`"affine4"` only (every other core
   * THROWS: the fold frontiers' oracle reads no state ball). Absent or
   * false emits the pre-lane source byte for byte. */
  stateBounds?: boolean;
  /** March-mode ray derivation. "pose" (default) keeps the bench baseline:
   * NDC pixel centers against the pose basis — byte-identical output to
   * the pre-shade-split generator. "unproject" derives rays the GLSL
   * tracer's way (near/far clip points through shade.invProjView, with
   * params.ro as uCamPos) and adds the flag-gated march-start hash dither
   * — the app path, where inset/centered-projection parity matters.
   * Ignored outside march mode. */
  rays?: "pose" | "unproject";
  /** March-mode STATUS side-channel (module doc): also write each
   * dispatched ray's post-pass status as a `u32` at its own slot in the
   * active list — `@group(0) @binding(5) statusOut: array<u32>` — so the
   * host can rebuild the active list from 4 B per ACTIVE ray instead of
   * reading the whole 16 B/ray `states` buffer back per sweep. The value
   * is `u32(st.y)`, the {@link SURFACE_GPU_RAY_ACTIVE} vocabulary; every
   * exit of `marchRays` writes it, so a slot's word is always this pass's
   * answer and never a stale one. Absent or false reproduces the
   * pre-side-channel source byte for byte — which is what keeps the bench's
   * march baselines the same kernel they have always been — and THROWS
   * outside march mode (a host that binds a status buffer to an eval or
   * shade pipeline has a contract bug worth hearing about). HOST
   * CONTRACT: bind a `rays`-long `array<u32>` at binding 5 with the
   * pipeline layout declaring it `storage`; the kernel writes only slots
   * `[0, itemCount)`, so a slice's answers land at the slice's own
   * offsets and everything past `itemCount` keeps whatever was there. */
  statusOut?: boolean;
  /** Frontier width — `SURFACE_FOLD_BEAM_WIDTH` for production parity;
   * the bench sweeps 12/8/6/4 to reproduce the measured width curve. LIVE
   * under `core: "fold"` and `core: "fold4"`. IGNORED under the fixed
   * width-4 ladders `core: "affine"`/`"affine4"` (still validated, so a
   * bad value is caught wherever it came from). */
  width: number;
  /** Shade-mode only: frontier width for the shading PROBE evals — the
   * normal/shadow/AO taps in `shadeRays` (module doc). When set
   * and ≠ `width`, a second descent `surfaceDEProbe` is emitted at this
   * width (always private frontier arrays) and the probe taps call it.
   * Absent or equal to `width` reproduces the pre-probe-split source byte
   * for byte. Honored by both FRONTIER cores ("fold" and "fold4" — same
   * one-text-two-names derivation). Ignored outside shade mode. */
  shadeDeWidth?: number;
  /** Threads per workgroup. */
  workgroupSize: number;
  /** Workgroup-shared (banked, transposed) frontier vs private arrays.
   * Inert under `core: "affine"`/`"affine4"` — the unrolled ladders keep
   * their four chains in scalars, so there is no frontier to place — and
   * under `core: "fold4"`, whose frontier is ALWAYS function-scope
   * private: 3D measured the workgroup-shared variant 2-3.3x SLOWER, so
   * the 4D port ships the winner alone rather than re-emitting a banked
   * body no one would select ({@link surfaceGpuWorkgroupBytes} stays 0
   * there). */
  sharedFrontier: boolean;
  /** Include the stage-2 branch-and-bound skips (value no-ops).
   * Inert under `core: "affine"`/`"affine4"` — the skips bound FOLD
   * branch enumeration, and the ladders enumerate none — and under
   * `core: "fold4"`, which does not emit them per branch at all: 3D
   * measured them 1.4-1.6x slower GPU-side at both far-field and
   * near-surface poses, and they are value no-ops, so their absence costs
   * the 4D kernel nothing against its oracle (the 4D oracle additionally
   * bypasses them whole under a slab query — `descendFold4`'s SEGMENT
   * BYPASS note). A covered fold4 body applies the same bounds to whole
   * RUNS of branches instead (`slabCover`), whatever this flag says. */
  bnbStage2: boolean;
  /** The slab's register-pressure probe (module doc): the
   * order-6 kaleidoscope-4D sweep runs ~35x slower on compute than the
   * same estimator's fragment GLSL, and the suspected mechanism is the
   * extra live `ext` vec4f registers the slice-thickness slab threads
   * through every beam-ladder tuple. Meaningful ONLY under the 4D cores
   * `"affine4"` and `"fold4"` — inert everywhere
   * else, exactly like `width`/`sharedFrontier`/
   * `bnbStage2` under `core: "affine"`. Absent or `true` reproduces
   * today's slab source byte for byte. `false` emits the
   * 4D descent and hit-info bodies WITHOUT the half-extent
   * machinery: every `segmentRadius4(x, xExt)` call becomes `length(x)`,
   * and the `ext`/`aExt`/…/`imgExt`/`jExt` registers plus their
   * `if (params.sliceHalfW > 0.0)` propagation disappear — under
   * "fold4" that set is `ext`/`sExt`/`eu`/`preExt`/`imgExt` plus the
   * `fcExt`/`fnExt` frontier arrays and the u-space region-distance
   * relaxation the segment needs — the h=0-only kernel. The shared helpers `segmentRadius4`/
   * `mapApplyLinear4`/`finalApplyLinear4`/`rotorInvWCol4` stay declared
   * either way (a struct/function never reads past its own use; Tint
   * DCEs the unused ones). HOST CONTRACT: a `slabExt: false` pipeline
   * must never be fed a packed `sliceHalfW > 0` — the params struct
   * still declares the field, unread by the descent (the shade entry's
   * radius color multiplies it by a hit-info `sStar` this variant pins
   * at 0 — identically no slab influence), so the body would
   * silently render the h=0 slice; the packer cannot see kernel
   * options, so keeping the two in sync is the caller's obligation. */
  slabExt?: boolean;
  /** The bounded midpoint cover for systems {@link slabExt} cannot answer
   * exactly (module doc, THE SLAB COVER): meaningful ONLY under the 4D
   * DESCENT cores `"affine4"`/`"fold4"`, with `slabExt` on, and with no
   * tiling (tiled 4D slabs are refused at pack, so the composition is
   * refused here loudly rather than generated unsound). When set the
   * composed descent (core, or core under its fold-final lens) is renamed
   * `surfaceDECovered`/`surfaceDEProbeCovered` and generated as the POINT
   * estimator behind an external view lift — the `slabExt: false` body
   * verbatim — and an appended `surfaceDE` wrapper owns the public name:
   * it seeds the lifted query and its half-extent, then evaluates
   * {@link SLAB_COVER_PIECES} equally spaced midpoints of the segment and
   * returns `max(0, min_i(DE(mid_i) - halfPiece))` — the CPU oracle's
   * bound, whose complete-partition argument needs no Lipschitz field.
   * The march keeps the value-argmin sample of the hit it accepts in the
   * ray state (`st.w`), and shade lights and colors that hit from that ONE
   * sample: hit-info (`sStar = s_i`; the pattern `source4` from that
   * sample's own hit info), normal, shadow and AO — the surface the march
   * drew is that sample's level set. The march and shade kernels of a
   * cover session are therefore a PAIR. Under a FINITE tiling the cover
   * composes through the wall split: the split-plus-cover arm's piece
   * loop covers each folded piece over the same point body, and the
   * winning sample is kept in the original slab's parameter.
   * `sliceHalfW == 0` takes the point
   * body — value-for-value the no-cover kernel. Over a fold4 core the
   * covered body also steps over whole runs of fold branches whose outcome
   * is already decided (the GROUP SKIP, a value no-op like stage 2): on a
   * box-fold kaleidoscope that takes the cover's GPU time from 111 s to
   * 45-47 s (docs/surface-gpu-kernels.md). Absent or `false`
   * reproduces today's source byte for byte. HOST CONTRACT: a
   * `slabCover: true` pipeline must never be fed a slab for a system
   * `slabExact4` accepts (use the exact `slabExt` kernel there), and a
   * `slabExt: false` pipeline must never be fed `sliceHalfW > 0` — the
   * packer cannot see kernel options, so keeping the two in sync is the
   * caller's obligation. */
  slabCover?: boolean;
  /** The 4D maps-load probe: move the per-map data from the
   * runtime-sized STORAGE buffer to a fixed-size UNIFORM array —
   * `var<uniform> maps: array<GpuMap4, `{@link
   * SURFACE_GPU_UNIFORM_MAP_SLOTS}`>` — leaving every body byte-identical
   * (`maps[j]` is address-space-agnostic in WGSL). The fragment-GLSL 4D
   * tracer this kernel lost to at kaleidoscope order 6 reads its maps
   * from a std140 uniform BLOCK, which Mesa serves from the
   * constant cache / push space; the WGSL storage loads sit in the
   * innermost sector-sweep loop AND inside every `refinedCert` re-sweep,
   * behind Tint's runtime-sized-array robustness clamp — the suspected
   * per-iteration tax this option A/Bs. MEASURED VERDICT (real Iris Xe,
   * 2026-08-11, the extended `--surface-aff4-sweep=1` leg): REFUTED —
   * uniform-vs-storage moved nothing at any kaleidoscope order (fold4
   * 0.99x flat, affine4 0.79-1.02x with the regressions at the extremes),
   * values bit-identical throughout, so ANV already serves the
   * dynamically-uniform-index storage loads well and PRODUCTION NEVER
   * SETS THIS. The order-6 superlinearity the probe chased turned out
   * ALGORITHMIC, not realization-specific — the CPU oracle reproduces the
   * kernel's own curve on the same mixes (x13.5 affine4 / x58.9 fold4 at
   * order 6 vs the 6x naive work ratio;
   * `scripts/aff4-order-cpu.harness.ts`). The option stays as the
   * refutation's executable record, pinned by the sweep leg's
   * uniform-vs-storage agreement gates and the codegen tests' one-line-
   * swap equivalence. Meaningful ONLY under the 4D cores
   * (`"affine4"`/`"fold4"`) — structurally inert everywhere else, exactly
   * like `slabExt`. Absent or `false` reproduces the storage binding byte
   * for byte. HOST CONTRACT: a `mapsUniform: true` pipeline needs its
   * maps buffer created with UNIFORM (not STORAGE) usage and sized to the
   * full 24-slot footprint ({@link SURFACE_GPU_UNIFORM_MAP_SLOTS}'s doc),
   * and a bind-group layout whose binding 1 is
   * `{ buffer: { type: "uniform" } }`. */
  mapsUniform?: boolean;
}

/** Workgroup shared-memory bytes the generated kernel declares — what the
 * bench must cover via `maxComputeWorkgroupStorageSize` when it exceeds
 * the 16 384-byte WebGPU default. Zero for the private variant, and zero
 * for every non-`"fold"` core at any `sharedFrontier`: the affine
 * ladders declare no frontier arrays at all, the two forward loops have
 * no frontier concept to begin with (escape and bulb), and the fold4
 * frontier is private BY CONSTRUCTION (3D measured shared 2-3.3x slower,
 * so the option is inert there). */
export function surfaceGpuWorkgroupBytes(
  opts: Pick<
    SurfaceGpuKernelOptions,
    "width" | "workgroupSize" | "sharedFrontier" | "core" | "chaos"
  >,
): number {
  if (!opts.sharedFrontier || (opts.core ?? "fold") !== "fold") return 0;
  const arrays =
    SURFACE_GPU_FRONTIER_ARRAYS + (opts.chaos?.activeStateCount ? 2 : 0);
  return arrays * opts.width * opts.workgroupSize * 4;
}

/** Camera/raster description for march mode — the bench packs the
 * fold-cost-split harness pose (`poseRays`) into this shape. */
export interface SurfaceGpuPose {
  ro: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  /** `tan(fovRadians / 2)` for the vertical fov. */
  tanHalf: number;
  /** `rasterWidth / rasterHeight`. */
  aspect: number;
  rasterWidth: number;
  rasterHeight: number;
  /** Cone-eps slope — `2·tan(fov/2) / fullResHeightPx`, decoupled from
   * the bench raster exactly like the harness emulators. */
  pixelEps: number;
}

export interface SurfaceGpuRunParams {
  /** eval: query count. march: entries in the active list this pass. */
  itemCount: number;
  /** march: DE steps one dispatch may advance a ray (bounded work). */
  stepsThisPass?: number;
  /** eval: the oracle's `cutoff` argument (march derives eps per step). */
  cutoff?: number;
  /** Cone-footprint depth cap; 0 (default) = off, matching the
   * GLSL tracer. */
  footprint?: number;
  /** march: whole-ray analytic step budget (SURFACE_FULL_MARCH_STEPS). */
  marchSteps?: number;
  /** Overrides the packed maxDepth (offset 52). Default `de.maxDepth`.
   * The app passes render-tier.ts's previewMaxDepth for preview frames. */
  maxDepth?: number;
  /** Overrides the hit-floor fraction in the offset-80 derivation
   * (`boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR)`).
   * The app passes the preview tier's coarser floor. */
  hitFloor?: number;
  pose?: SurfaceGpuPose;
  /** Camera-space depth of the Surface focal plane, packed at the frozen
   * offset 92 formerly reserved as padding. The shade kernel compares each
   * covered hit against it along {@link SurfaceGpuPose.fwd}; default 0 keeps
   * the historical packers' optional-run contract for eval/march callers. */
  focusDepth?: number;
  /** Depth-fog density multiplier, packed at the frozen offset
   * 204 (module doc) by every params packer. Default 1 — the fixed fog
   * that preceded the density control — when omitted, matching the GLSL
   * tracers' own uFogDensity default; 0 disables depth fog in the shade
   * entry's fog term. */
  fogDensity?: number;
}

function writeVec3(view: DataView, offset: number, v: Vec3): void {
  view.setFloat32(offset, v[0], true);
  view.setFloat32(offset + 4, v[1], true);
  view.setFloat32(offset + 8, v[2], true);
}

/**
 * Pack the params uniform for one dispatch. An absent affine final lens
 * packs as the identity, exactly like `setSurfaceSystem`; a `foldFinal`
 * lens fills the 208..271 block — and the cores' own
 * final slots still pack IDENTITY/1, because `buildSurfaceDE` keeps
 * `final` null whenever `foldFinal` is set: the cores run their no-lens
 * path verbatim and the wrapper alone applies the lens. Throws when a
 * footprint is combined with the lens: `descendLens` scales the
 * footprint per branch (`footprint / factor`), which would need a core
 * signature change — out of the fold-lens cut, and the app path always
 * passes footprint 0 (GLSL parity).
 *
 * `balloon`: null — the default — returns the preserved 288-byte base
 * when no fold-final post is live; non-null uses {@link
 * SURFACE_GPU_PARAMS_BALLOON_BYTES} as its prefix, with the balloon block packed
 * at the frozen offset 288 (module-doc contract) — `center`/`rho`/`R`
 * in `buildBalloon`'s convention (`rho` MARGINED, the bound's divisor;
 * `R` world units) and `far` the march cap past the center
 * (`BALLOON_FAR_CAP_RHO · raw ball radius`, the GLSL `uBalloonFar`).
 * Balloon + nonzero footprint throws: the wrapper cannot scale the
 * cores' uniform footprint read per term (the oracle's conformal
 * scaling would need a core signature change), and the app path always
 * passes 0.
 */
export function packSurfaceGpuParams(
  de: SurfaceDE,
  run: SurfaceGpuRunParams,
  balloon: { center: Vec3; rho: number; R: number; far: number } | null = null,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const chaos = surfaceChaosWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.visibleBoundingRadius);
  validateSurfacePhysicalMapCount(
    de,
    condensation?.emitterCount ?? 0,
    SURFACE_COMPUTE_MAX_MAPS,
  );
  if (balloon && groundPlane) {
    throw new Error(
      "surface-de-gpu: groundPlane+balloon: excluded — the two " +
        "blocks share the frozen offset 288 and the kernels refuse the " +
        "pair",
    );
  }
  if (balloon && tilingInfo?.kind === "lattice") {
    throw new Error(
      "surface-de-gpu: lattice tiling+balloon is excluded — the infinite " +
        "set has no finite enclosing ball for inversion",
    );
  }
  if (de.foldFinal && de.final) {
    // buildSurfaceDE's invariant (surface-de.ts, `final` doc): the two
    // lens shapes are mutually exclusive, and the identity-final packing
    // below leans on it. Only a hand-built SurfaceDE can get here — loud
    // beats packing a shape no oracle or shader was ever pinned on.
    throw new Error("surface-de-gpu: foldFinal and final are exclusive");
  }
  if (de.foldFinal && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under a foldFinal lens is out of the " +
        "fold-lens cut (per-branch innerFootprint needs a core signature " +
        "change; the app path always passes 0)",
    );
  }
  if (balloon && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under the balloon wrapper is out of the " +
        "balloon cut (the wrapper cannot scale the cores' uniform " +
        "footprint read per term; the app path always passes 0)",
    );
  }
  if (schedule && (run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: footprint under a hybrid schedule is excluded " +
        "until the cap accounts for the non-stationary B prefix",
    );
  }
  const lens = de.foldFinal;
  const lensPostM = lens?.postInvM ?? null;
  const lensPostT = lens?.postInvT ?? null;
  if ((lensPostM === null) !== (lensPostT === null)) {
    throw new Error(
      "surface-de-gpu: a foldFinal post inverse must carry both matrix and translation",
    );
  }
  const lensPost = lensPostM !== null;
  const baseBytes = schedule
    ? condensation
      ? balloon
        ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES
          : SURFACE_GPU_PARAMS_SCHEDULE_BYTES
    : condensation
      ? balloon
        ? SURFACE_GPU_PARAMS_BALLOON_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS_BALLOON_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS_PLANE_BYTES
          : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0) +
      (lensPost ? SURFACE_GPU_LENS_POST_BYTES : 0),
  );
  const view = new DataView(buf);
  const rootBound = schedule ? de.schedule?.bounds[0] : undefined;
  writeVec3(view, 0, rootBound?.center ?? de.boundCenter);
  view.setFloat32(12, rootBound?.radius ?? de.boundingRadius, true);
  view.setFloat32(16, rootBound?.escapeRadius ?? de.escapeRadius, true);
  view.setFloat32(20, de.stepScale, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, de.slowestSigma, true);
  view.setFloat32(32, de.symmetry.stepCos, true);
  view.setFloat32(36, de.symmetry.stepSin, true);
  view.setUint32(40, de.symmetry.order, true);
  view.setUint32(44, SYM_PLANE_CODE[de.symmetry.plane], true);
  view.setUint32(48, de.maps.length, true);
  view.setUint32(
    52,
    condensationTraversalDepth(de, run.maxDepth ?? de.maxDepth),
    true,
  );
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setFloat32(68, run.footprint ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    (rootBound?.radius ?? de.boundingRadius) *
      (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  const f = de.final;
  const fm = f ? f.invM : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const ft = f ? f.invT : ([0, 0, 0] as Vec3);
  writeVec3(view, 96, [fm[0], fm[1], fm[2]]);
  view.setFloat32(108, ft[0], true);
  writeVec3(view, 112, [fm[3], fm[4], fm[5]]);
  view.setFloat32(124, ft[1], true);
  writeVec3(view, 128, [fm[6], fm[7], fm[8]]);
  view.setFloat32(140, ft[2], true);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, f ? f.sigmaMin : 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot, now the fog density multiplier the shared
  // shade entry reads — default 1 (the fixed fog that preceded it).
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The fold-lens block (zeros when no foldFinal — the
  // no-lens kernel's struct ends at 208 and never reads past it). Same
  // vec3f+f32 interleave as the finalM rows above; the tail vec4f is the
  // GLSL `uLensParams` order (kind, invW, absW, sigmaMin), so the
  // wrapper reads like its mirror line for line.
  if (lens) {
    writeVec3(view, 208, [lens.invM[0], lens.invM[1], lens.invM[2]]);
    view.setFloat32(220, lens.invT[0], true);
    writeVec3(view, 224, [lens.invM[3], lens.invM[4], lens.invM[5]]);
    view.setFloat32(236, lens.invT[1], true);
    writeVec3(view, 240, [lens.invM[6], lens.invM[7], lens.invM[8]]);
    view.setFloat32(252, lens.invT[2], true);
    view.setFloat32(256, lens.foldKind, true);
    view.setFloat32(260, lens.invW, true);
    view.setFloat32(264, lens.absW, true);
    view.setFloat32(268, lens.sigmaMin, true);
    // The lens fold's three AUTHORED lengths at 272, the wire
    // `foldRadiiOf` re-derives the branch algebra from. `SurfaceFoldRadii`
    // keeps `minR` for exactly this — every other field of it is already a
    // combination, and shipping combinations is how a mirror drifts.
    view.setFloat32(
      272,
      lens.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensRadius(lens.swirlRadius)
        : lens.foldRadii.minR,
      true,
    );
    view.setFloat32(
      276,
      lens.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensLipschitz(lens.swirlRadius, lens.swirlLipschitz)
        : lens.foldRadii.fixedR,
      true,
    );
    view.setFloat32(
      280,
      lens.foldKind === SURFACE_LENS_SWIRL ? 0 : lens.foldRadii.wall,
      true,
    );
    view.setFloat32(284, lens.postSigmaMin, true);
  }
  // The balloon block at the frozen offset 288 (module-doc
  // contract) — the GLSL uBalloon* quantities in buildBalloon's
  // convention. The variant block above stays zero-filled when no lens,
  // exactly what the balloon kernel's unconditional struct members read.
  if (balloon) {
    writeVec3(view, 288, balloon.center);
    view.setFloat32(300, balloon.rho, true);
    view.setFloat32(304, balloon.R, true);
    view.setFloat32(308, balloon.far, true);
  }
  // The ground-plane block at the frozen offset 288 it SHARES
  // with the balloon block (mutually exclusive — the throw above) — the
  // GLSL uGround* quantities in scene.ts's surfaceGroundPlaneSpec
  // convention.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  if (condensation) {
    writeCondensationBlock(
      view,
      balloon ? 320 : groundPlane ? 336 : 288,
      condensation,
    );
  }
  if (schedule) {
    const scheduleOffset = condensation
      ? balloon
        ? 336
        : groundPlane
          ? 352
          : 304
      : balloon
        ? 320
        : groundPlane
          ? 336
          : 288;
    writeSurfaceScheduleBlock(view, scheduleOffset, schedule, 3);
  }
  if (chaos) {
    writeSurfaceChaosBlock(view, baseBytes, chaos);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(
      view,
      baseBytes + (chaos ? SURFACE_GPU_CHAOS_BYTES : 0),
      tilingInfo,
    );
  }
  if (lensPost) {
    const postOffset =
      baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0);
    const pm = lensPostM;
    const pt = lensPostT!;
    for (let r = 0; r < 3; r++) {
      writeVec3(view, postOffset + r * 16, [
        pm[r * 3],
        pm[r * 3 + 1],
        pm[r * 3 + 2],
      ]);
      view.setFloat32(postOffset + r * 16 + 12, pt[r], true);
    }
  }
  return buf;
}

/** The ground plane's wire block — scene.ts's
 * surfaceGroundPlaneSpec convention, all world units: floor height,
 * radial fade band from the session ball's xz center, the ball the
 * shadow/AO gates certify against, and the sRGB floor albedo. */
export interface SurfaceGpuGroundPlane {
  y: number;
  fadeStart: number;
  fadeEnd: number;
  ballCenter: Vec3;
  ballRadius: number;
  albedo: Vec3;
  /** 0 solid, 1 checker, 2 pentagrid — thePresentationFloorSpec's numeric
   * dispatch riding the shade struct's pattern lane. The WGSL shade entry's
   * pattern dispatch widens with the floor-pattern kernel gate. */
  pattern?: 0 | 1 | 2;
  tileScale?: number;
  emission?: number;
  /** The pentagrid's RESOLVED block (presentationFloorSpec's resolution),
   * present for every pattern; the force-frame key reads it, and it rides
   * structurally beside the wire. */
  pentagrid?: FloorPentagrid;
  /** The 32-float wire for {@link pentagrid}, packed ONCE per spec build
   * — the shade struct's gated tail packs it verbatim. */
  pentagridWire?: Float32Array;
}

/** Write the plane block at its frozen offset (module-doc layout: y 288,
 * fadeStart 292, fadeEnd 296, ballRadius 300, ballCenter 304, albedo
 * 320) — one definition for both 3D packers, which is what keeps the block
 * at ONE offset across cores whose 208..287 blocks say different things
 * (the lens fold's authored lengths moved it from 272, and
 * the escape/bulb cores declare a matching pad rather than let the shared
 * block land in two places). */
function writeGroundPlane(view: DataView, gp: SurfaceGpuGroundPlane): void {
  view.setFloat32(288, gp.y, true);
  view.setFloat32(292, gp.fadeStart, true);
  view.setFloat32(296, gp.fadeEnd, true);
  view.setFloat32(300, gp.ballRadius, true);
  writeVec3(view, 304, gp.ballCenter);
  writeVec3(view, 320, gp.albedo);
}

/**
 * Pack the params uniform for the ESCAPE core and its formula CHAIN.
 * The frozen offsets carry the escape session's marching
 * quantities — `boundingRadius` (12) is the QUERY-space marching ball,
 * `escapeRadius` (16) is the ORBIT BAILOUT (`ESCAPE_TIME_RADIUS`, the one
 * per-step test that may not read the grown ball: the chain twist grows
 * `boundingRadius` by its offset's length, and the set's definition is
 * the orbit staying inside the constant — escape-de.ts's MARCHING BALL
 * paragraph), {@link ESCAPE_STEP_SCALE} damps steps (the GLSL variant's
 * `uStepScale`), `maxDepth` is the orbit's iteration budget in PASSES
 * ({@link ESCAPE_TIME_ITERATIONS} full, preview-clamped by
 * `run.maxDepth`), `mapCount` is the LINK COUNT the cycle wraps at, and
 * `symOrder`/`symPlane` are the query-space wedge fold's own order and
 * plane (the `stepCos`/`stepSin` sector-sweep pair stays inert — that is
 * a descent concept).
 *
 * The 208..271 VARIANT block carries the CHAIN TWIST when one is live:
 * its rows in the head-link ballast's row lanes (208/224/240), its
 * `twistB` offset in the `.w` lanes (220/236/252), and the on-flag in
 * `escParams.x` (256) — the head-link ballast repurposed, since the
 * bodies read every link from the maps storage binding and the block's
 * offsets are frozen behind the shared ground-plane block at 288.
 * `escParams.w` (268) stays `EscapeDE.logEstimate`, the block's other
 * live word since the power links landed. Untwisted sessions pack the
 * head-link bytes and flag 0, so absence renders byte-identically — and
 * cannot drift, since `EscapeDE`'s flat fields ARE `links[0]`'s.
 *
 * The final packs identity/1 (the escape gate refuses final transforms);
 * `footprint` packs 0 — a forward loop has no cone-footprint depth cap.
 */
export function packEscapeGpuParams(
  de: EscapeDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  view.setFloat32(12, de.boundingRadius, true);
  // The ORBIT BAILOUT — ESCAPE_TIME_RADIUS, the value body's per-step
  // escape test. The descent cores read this lane as the outer-sphere 2R;
  // this core's value body reads the constant instead, which is
  // value-identical while the ball is the bailout and stays right when
  // the chain twist grows it.
  view.setFloat32(16, ESCAPE_TIME_RADIUS, true);
  view.setFloat32(20, ESCAPE_STEP_SCALE, true);
  view.setFloat32(24, de.boundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  // The kaleidoscope's wedge fold — the same two slots the
  // descent's sector sweep reads, meaning the same thing here.
  view.setUint32(40, de.symmetryOrder, true);
  view.setUint32(44, SYM_PLANE_CODE[de.symmetryPlane], true);
  // The LINK COUNT the orbit's cycle wraps at.
  view.setUint32(48, de.links.length, true);
  view.setUint32(52, run.maxDepth ?? ESCAPE_TIME_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    de.boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot — see packSurfaceGpuParams's identical
  // line. The escape shade path reads it through the same shared
  // shadeRays fn as every other core.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  if (de.twistM !== null && de.twistB !== null) {
    // The CHAIN TWIST rides the variant block: its rows in the head-link
    // lanes, its offset in the `.w` lanes, the on-flag in escParams.x —
    // the packer doc comment carries the layout. The kernel applies
    // v <- R(f(v) + q + off) per link; the anchor R·q + twistB is
    // folded into these bytes (twistB = R·off, so R·f + (R·q + twistB)
    // is the same sum rotated).
    const m = de.twistM;
    const b = de.twistB;
    writeVec3(view, 208, [m[0], m[1], m[2]]);
    view.setFloat32(220, b[0], true);
    writeVec3(view, 224, [m[3], m[4], m[5]]);
    view.setFloat32(236, b[1], true);
    writeVec3(view, 240, [m[6], m[7], m[8]]);
    view.setFloat32(252, b[2], true);
    view.setFloat32(256, 1, true);
  } else {
    // Untwisted: the head-link bytes, frozen ballast the kernel reads no
    // link from — EXCEPT the flag lane, which the kernel now reads as the
    // twist's on-flag and MUST pack 0 (the head link's kind rode that
    // lane and is never zero; a kind read as a flag would twist every
    // untwisted session with the ballast as its matrix — caught by the
    // untwisted bench rows failing while the twisted ones agreed).
    writeVec3(view, 208, [de.m[0], de.m[1], de.m[2]]);
    view.setFloat32(220, de.t[0], true);
    writeVec3(view, 224, [de.m[3], de.m[4], de.m[5]]);
    view.setFloat32(236, de.t[1], true);
    writeVec3(view, 240, [de.m[6], de.m[7], de.m[8]]);
    view.setFloat32(252, de.t[2], true);
    view.setFloat32(256, 0, true);
    view.setFloat32(260, de.w, true);
    view.setFloat32(264, de.derivGrowth, true);
  }
  // The CHAIN's estimate form — 0 linear, 1 the Böttcher/
  // Green's form (escape-de.ts's ESTIMATE FORM paragraph). The one
  // live value in the 208..271 variant block, whose other rows stay
  // frozen head-link ballast; this is the slot the
  // layout has reserved since the block was first written.
  view.setFloat32(268, de.logEstimate ? 1 : 0, true);
  // The ground-plane block appends past the escape variant
  // block at the same frozen 288 as the descent cores' — the classic
  // Mandelbox floor is exactly this mode's look.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  // The shape trap's live block past the plane region (zero-filled when no
  // floor — the unconditional-pad contract that keeps ONE offset).
  if (shapeTrap) {
    writeShapeTrap(view, 336, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}

/** The trap's live pose/mode block — ONE writer for both dimensions
 * (module doc's layout row): Rᵀ rows with the trap position in the `.w`
 * lanes, then (invScale, mode, threshold, fade) — `resolveShapeTrap`'s own
 * fields, transferred rather than recomputed. */
function writeShapeTrap(
  view: DataView,
  base: number,
  trap: ResolvedShapeTrap,
): void {
  const m = trap.invRot;
  writeVec3(view, base, [m[0], m[1], m[2]]);
  view.setFloat32(base + 12, trap.position[0], true);
  writeVec3(view, base + 16, [m[3], m[4], m[5]]);
  view.setFloat32(base + 28, trap.position[1], true);
  writeVec3(view, base + 32, [m[6], m[7], m[8]]);
  view.setFloat32(base + 44, trap.position[2], true);
  view.setFloat32(base + 48, trap.invScale, true);
  view.setFloat32(base + 52, trap.mode, true);
  view.setFloat32(base + 56, trap.threshold, true);
  view.setFloat32(base + 60, trap.fade, true);
}

/**
 * Pack the ESCAPE core's formula chain into the per-map storage array —
 * {@link packSurfaceGpuMaps}' forward-orbit twin, in the
 * SAME `GpuMap` layout and stride, because a chain of maps is exactly
 * what that binding is for and a second struct would be a second thing
 * to keep in step. Per LINK, in document order (the orbit applies
 * `links[step mod n]`):
 *   r0/r1/r2 = the FORWARD linear part's rows, `t` in the `.w` lanes
 *              (the params variant block's own interleave)
 *   p0       = (kind, w, derivGrowth, 0) — the GLSL `uEscParams`
 *              order, so the WGSL body and the GLSL arm read the same
 *              quartet in the same lanes. `kind` is `EscapeLinkKind`:
 *              the three folds, plus the triplex power (4) and
 *              quaternion square (5), which the bodies dispatch past
 *              their fold pair's `kind < 4u` guard
 *   bnb/p1   = zero: branch-and-bound and the descent's sigma lanes are
 *              inverse-descent concepts, packed for layout parity the
 *              way the affine cores pack the fold lanes they never read
 * A chain always has at least one link (the gate refuses zero active
 * maps), but the empty case still pads to one zero stride like every
 * other packer here.
 */
export function packEscapeGpuMaps(de: EscapeDE): Float32Array {
  const out = new Float32Array(
    de.links.length * SURFACE_GPU_MAP_VEC4 * 4 || SURFACE_GPU_MAP_VEC4 * 4,
  );
  de.links.forEach((link, j) => {
    const base = j * SURFACE_GPU_MAP_VEC4 * 4;
    out[base + 0] = link.m[0];
    out[base + 1] = link.m[1];
    out[base + 2] = link.m[2];
    out[base + 3] = link.t[0];
    out[base + 4] = link.m[3];
    out[base + 5] = link.m[4];
    out[base + 6] = link.m[5];
    out[base + 7] = link.t[1];
    out[base + 8] = link.m[6];
    out[base + 9] = link.m[7];
    out[base + 10] = link.m[8];
    out[base + 11] = link.t[2];
    out[base + 12] = link.kind;
    out[base + 13] = link.w;
    out[base + 14] = link.derivGrowth;
    // fold = this LINK's own AUTHORED fold lengths, SQUARED for the two
    // sphere radii because that is the form `EscapeLink` keeps and the
    // form the forward orbit's `fR2 / clamp(r2, mR2, fR2)` wants. The
    // descent cores' `fold` lane carries the raw lengths instead — the
    // same per-core divergence `p0` already has, and each packer transfers
    // its own oracle's numbers rather than recomputing them.
    out[base + 24] = link.minRadius2;
    out[base + 25] = link.fixedRadius2;
    out[base + 26] = link.boxLimit;
    // The link's own POST-AFFINE, read FORWARD by the kernel's
    // linkPostForward (this packer's lane meaning — the descent cores pack
    // the INVERSE there). IDENTITY/zero when the link authors none: the
    // orbit's unconditional apply is value-exact, and an unwritten lane
    // would COLLAPSE the orbit to the query point, so the identity is
    // mandatory here, never a leave-as-zero.
    if (link.postM !== null && link.postT !== null) {
      for (let r = 0; r < 3; r++) {
        out[base + 28 + r * 4] = link.postM[r * 3];
        out[base + 28 + r * 4 + 1] = link.postM[r * 3 + 1];
        out[base + 28 + r * 4 + 2] = link.postM[r * 3 + 2];
        out[base + 28 + r * 4 + 3] = link.postT[r];
      }
    } else {
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    }
  });
  return out;
}

/**
 * Pack the params uniform for the BULB core —
 * {@link packEscapeGpuParams}'s twin one formula over. The frozen offsets
 * carry the bulb session's marching quantities: `boundingRadius` and
 * `visibleRadius` are the QUERY-space marching ball (`BulbDE`'s own —
 * NOT the orbit bailout, which rides the variant block, and which is the
 * one asymmetry against the escape packer, where the two were the same
 * number), {@link BULB_STEP_SCALE} damps steps (the GLSL variant's
 * `uStepScale`), and `maxDepth` is the orbit's iteration budget
 * ({@link BULB_ITERATIONS} full, preview-clamped by `run.maxDepth`). The
 * 208..271 VARIANT block carries the FORWARD map in the escape rows'
 * interleave, tail vec4f in the GLSL `uBulbParams` order (sigmaMax,
 * bailout, 0, 0). Symmetry packs OFF and the final packs identity/1 (the
 * bulb gate refuses both); `escapeRadius` packs the GLSL's dead `2R` so
 * the wire never carries an uninitialized word; `footprint` packs 0 — a
 * forward loop has no cone-footprint depth cap. The maps storage binding
 * does not exist in bulb kernels, so there is no bulb
 * `packSurfaceGpuMaps` twin.
 */
export function packBulbGpuParams(
  de: BulbDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap?.geometry) {
    throw new Error(
      "surface-de-gpu: shape-trap geometry is excluded from the bulb/power core",
    );
  }
  const tilingInfo = surfaceTilingWireInfo(tiling, 3);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  view.setFloat32(12, de.boundingRadius, true);
  view.setFloat32(16, de.boundingRadius * 2, true);
  view.setFloat32(20, BULB_STEP_SCALE, true);
  view.setFloat32(24, de.boundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? BULB_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    de.boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot — see packSurfaceGpuParams's identical
  // line. The bulb shade path reads it through the same shared shadeRays
  // fn as every other core.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  writeVec3(view, 208, [de.m[0], de.m[1], de.m[2]]);
  view.setFloat32(220, de.t[0], true);
  writeVec3(view, 224, [de.m[3], de.m[4], de.m[5]]);
  view.setFloat32(236, de.t[1], true);
  writeVec3(view, 240, [de.m[6], de.m[7], de.m[8]]);
  view.setFloat32(252, de.t[2], true);
  view.setFloat32(256, de.sigmaMax, true);
  view.setFloat32(260, de.bailout, true);
  // The CHAIN TWIST rides the frozen block's FINAL-TRANSFORM ballast
  // (96..143) — dead for this core because the gate refuses a final
  // transform — with the on-flag in bulbParams.z, a lane left zero when
  // absent (bulb-de.ts's CHAIN TWIST wire paragraph; the flag-lane
  // lesson's own rule). Absent, the lanes keep the identity/zero bytes
  // they always packed and the flag stays 0: byte-identical.
  if (de.twistStepM !== null && de.twistStepC !== null) {
    writeVec3(view, 96, [de.twistStepM[0], de.twistStepM[1], de.twistStepM[2]]);
    view.setFloat32(108, de.twistStepC[0], true);
    writeVec3(view, 112, [
      de.twistStepM[3],
      de.twistStepM[4],
      de.twistStepM[5],
    ]);
    view.setFloat32(124, de.twistStepC[1], true);
    writeVec3(view, 128, [
      de.twistStepM[6],
      de.twistStepM[7],
      de.twistStepM[8],
    ]);
    view.setFloat32(140, de.twistStepC[2], true);
    view.setFloat32(264, 1, true);
  }
  // The ground-plane block appends past the bulb variant block
  // at the same frozen 288 the descent cores use — the Mandelbulb on a
  // floor is the same classic look the fold arm carries it for.
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  // The shape trap's live block at the same frozen 336 as the escape
  // packer's — one offset across the 3D forward cores.
  if (shapeTrap) {
    writeShapeTrap(view, 336, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}

/**
 * Pack the params uniform for the MENGER core — the twisted mod-Menger
 * carve's own kernel, structurally the bulb packer's sibling: bindingless
 * (the carve chain carries no maps), no orbit, no symmetry, and the whole
 * construction rides the 208..271 VARIANT block. `boundingRadius` is the
 * construction's own box ball sqrt(3) — TWIST-INDEPENDENT, unlike the
 * escape chains' grown ball, because the twist is an isometry that cannot
 * move a point out of the frame whose box bounds the set — so
 * `escapeRadius` (16) packs the GLSL's dead `2R` outer sphere (the wire
 * never carries an uninitialized word) and there is no per-step bailout
 * lane at all: the carve chain is bounded work by construction
 * (`maxDepth` levels, ~30 flops each). `maxDepth` is the LEVEL BUDGET
 * (preview-clamped by `run.maxDepth`); the FULL level count rides
 * `menParams.x` as f32, because the hit-info's trap normalizes the
 * winning level by the full count while the loop budget is clamped — the
 * two are different numbers under the preview tier, which is why the
 * variant word exists. The twist's on-flag rides `menParams.y`, a lane
 * packed 0 exactly when the resolved twist is trivial (identity rotation,
 * zero offset — the classic sponge): the flag-lane lesson's own rule, and
 * the body's skip branch, since applying the identity matrix is
 * value-exact to skipping it.
 *
 * `footprint` packs 0 and a nonzero one THROWS (the carve has no cone cap);
 * tiling and a shape trap THROW (the eligibility refuses both — no wrapper
 * or accumulator certificate covers the carve yet); the ground plane
 * appends at the frozen 288 exactly as every 3D core's does.
 */
export function packMengerGpuParams(
  de: MengerDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap) {
    throw new Error(
      "surface-de-gpu: a shape trap is excluded from the menger core (no trap accumulator covers the carve)",
    );
  }
  if (tiling) {
    throw new Error(
      "surface-de-gpu: space tiling is excluded from the menger core (no tiling wrapper certifies a carve estimator yet)",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the menger core takes no footprint cap (the carve chain is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS_PLANE_BYTES
    : SURFACE_GPU_PARAMS_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, MENGER_STEP_SCALE, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? de.levels, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The VARIANT block: the twist's rows in the escape interleave —
  // 208 vec3f row0 + 220 twistB.x, 224 row1 + 236 twistB.y, 240 row2 +
  // 252 twistB.z — and the (levels, on-flag, 0, 0) word at 256. The
  // rows ALWAYS pack (they are the construction), and the flag reads 0
  // exactly when the twist is the identity: the lane the packer leaves
  // zero when the twist is trivial, which the body skips value-exactly.
  const m = de.twistM;
  const b = de.twistB;
  writeVec3(view, 208, [m[0], m[1], m[2]]);
  view.setFloat32(220, b[0], true);
  writeVec3(view, 224, [m[3], m[4], m[5]]);
  view.setFloat32(236, b[1], true);
  writeVec3(view, 240, [m[6], m[7], m[8]]);
  view.setFloat32(252, b[2], true);
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    b[0] === 0 &&
    b[1] === 0 &&
    b[2] === 0;
  view.setFloat32(256, de.levels, true);
  view.setFloat32(260, trivialTwist ? 0 : 1, true);
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the MENGER4 core — the 3D menger packer
 * and the 4D one crossed, which is what this core is.
 *
 * From the 4D packer: the rotor rows (the packer performs the one real
 * transpose — pose rotor → world-to-attractor — exactly
 * {@link packEscape4GpuParams}'s dance), `w0`, the slice-ADJUSTED
 * `visibleRadius` so the shared march entry's sphere gate is textually
 * unchanged, and `sliceHalfW` packing 0 with a nonzero one THROWS — the
 * carve estimator has no segment cover
 * ({@link MENGER_SLAB_REFUSAL}'s reason at the eligibility), so a slab
 * session is refused rather than bounded badly. `stepBack4` and
 * `final4M`/`final4T` pack IDENTITY (no sector sweep, no lens), and the
 * radius band packs `(0, 0, 1/R)` over the box ball — the carve has no
 * probe-fit band, exactly the escape chain's shape.
 *
 * The 464..575 VARIANT block holds the (levels, on-flag, 0, 0) word —
 * `men4Params.x` the FULL level count the trap normalizes by, `men4Params.y`
 * the twist on-flag — and the twist's SO(4) rows + offset at 480..559, the
 * lens4 block's region behind the word (560..575 stays pad). Sized to the
 * lens4 block ({@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES}) so the shared
 * plane block below lands at 576 for every 4D core. The rows ALWAYS pack;
 * the flag reads 0 exactly when the twist is trivial, the 3D packer's own
 * rule one dimension up.
 */
export function packMenger4GpuParams(
  de: MengerDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the menger4 core takes no slab — the carve estimator " +
        "has no segment cover; clamp sliceHalfW to 0 for this session",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the menger4 core takes no footprint cap (the carve chain is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS4_PLANE_BYTES
    : SURFACE_GPU_PARAMS4_ESCAPE_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, MENGER_STEP_SCALE, true);
  // The slice-adjusted marching ball: |(p, w0)| <= R implies |p| <= this,
  // the affine4 packer's own line at sliceHalfW 0.
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(R * R - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, 1, true);
  view.setUint32(52, run.maxDepth ?? de.levels, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  // The VARIANT word: (levels, on-flag, 0, 0) at 464, then the twist's
  // SO(4) rows + offset at 480..559 — ROW-MAJOR bytes of the matrix the
  // body applies (the DE's own twistM), applied per level as
  // q <- R q + b. 560..575 stays pad.
  const m = de.twistM;
  const b = de.twistB;
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 0 &&
    m[5] === 1 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 0 &&
    m[9] === 0 &&
    m[10] === 1 &&
    m[11] === 0 &&
    m[12] === 0 &&
    m[13] === 0 &&
    m[14] === 0 &&
    m[15] === 1 &&
    b[0] === 0 &&
    b[1] === 0 &&
    b[2] === 0 &&
    b[3] === 0;
  view.setFloat32(464, de.levels, true);
  view.setFloat32(468, trivialTwist ? 0 : 1, true);
  for (let i = 0; i < 4; i++) {
    view.setFloat32(480 + i * 16, m[i * 4], true);
    view.setFloat32(484 + i * 16, m[i * 4 + 1], true);
    view.setFloat32(488 + i * 16, m[i * 4 + 2], true);
    view.setFloat32(492 + i * 16, m[i * 4 + 3], true);
  }
  for (let i = 0; i < 4; i++) {
    view.setFloat32(544 + i * 4, b[i], true);
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the SPHAIRA core — the sphairahedron fold's
 * own kernel, structurally the menger packer's sibling with the counts
 * word in place of the twist: the face/term/piece tables ride binding 1
 * ({@link packSphairaGpuTables}), so the 208..223 VARIANT slot is a single
 * counts vec4u and 224..287 stays pad, keeping the shared plane/balloon
 * block at its frozen 288. `boundingRadius`/`visibleRadius` are the
 * construction's own framing ball (both), `boundCenter` its centre — the
 * march sphere the caller frames on, unlike the carve's origin anchor.
 * `stepScale` packs {@link SPHAIRAHEDRON_STEP_SCALE} (1 — the fudge IS the
 * damping), `mapCount` the FACE count (the shared shade entry's slot clamp
 * — the hit-info's firstChoice is the fold's last-move face), and
 * `maxDepth` packs the full pass cap with the body never reading it (the
 * loop budget is the BAKED cap — clamping passes would make far queries
 * decision-unreliable, so the preview tier's knob is inert here, exactly
 * the carve's preview-clamped `maxDepth` inverted: there the clamp is
 * honest because fewer levels IS a coarser object; here fewer passes is a
 * wrong one). `escapeRadius` packs the dead `2R` (the wire never carries
 * an uninitialized word). `footprint` packs 0 and a nonzero one THROWS
 * (the scan is bounded work by the cap); tiling and a shape trap THROW
 * (the eligibility refuses both); the ground plane appends at the frozen
 * 288 exactly as every 3D core's does.
 */
export function packSphairaGpuParams(
  de: SphairahedronDE,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  if (shapeTrap) {
    throw new Error(
      "surface-de-gpu: a shape trap is excluded from the sphaira core (no trap accumulator covers the fold scan)",
    );
  }
  if (tiling) {
    throw new Error(
      "surface-de-gpu: space tiling is excluded from the sphaira core (no tiling wrapper certifies a fold estimator yet)",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira core takes no footprint cap (the face scan is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS_PLANE_BYTES
    : SURFACE_GPU_PARAMS_SPHAIRA_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const center3: Vec3 = [
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  ];
  writeVec3(view, 0, center3);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHAIRAHEDRON_STEP_SCALE, true);
  view.setFloat32(24, de.visibleBoundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, de.faceCount, true);
  view.setUint32(52, SPHAIRAHEDRON_FOLD_CAP, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The VARIANT block: the counts vec4u at 208 — (faceCount, termCount,
  // pieceCount, 0); 224..287 stays pad (zero), which is the whole
  // construction wire in the params. The tables ride binding 1.
  view.setUint32(208, de.faceCount, true);
  view.setUint32(212, de.termData.length / 5, true);
  view.setUint32(216, de.pieceCount, true);
  view.setUint32(220, 0, true);
  if (groundPlane) {
    writeGroundPlane(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the params uniform for the SPHAIRA4 core — the 3D sphaira packer
 * and the 4D one crossed, which is what this core is. From the 4D packer:
 * the rotor rows (the packer performs the one real transpose — pose rotor
 * → world-to-attractor — exactly {@link packMenger4GpuParams}'s dance),
 * `w0`, the slice-ADJUSTED `visibleRadius` so the shared march entry's
 * sphere gate is textually unchanged, and `sliceHalfW` packing 0 with a
 * nonzero one THROWS — a segment through an inversion bends, so a slab
 * session is refused rather than bounded badly. `boundCenter` packs the
 * construction's framing centre's xyz (the march ball's anchor; the
 * marching happens in the 3D query space). `stepBack4` and
 * `final4M`/`final4T` pack IDENTITY (no sector sweep, no lens), and the
 * radius band packs `(0, 0, 1/visRadius4)` over the framing ball — the
 * fold has no probe-fit band, exactly the carve's shape.
 *
 * The 464..575 VARIANT block holds ONLY the counts vec4u
 * (faceCount/termCount/pieceCount — the tables ride binding 1), padded to
 * the lens4 block's size ({@link SURFACE_GPU_PARAMS4_SPHAIRA_BYTES}) so the
 * shared plane block below lands at 576 for every 4D core.
 */
export function packSphaira4GpuParams(
  de: SphairahedronDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira4 core takes no slab — a segment through an inversion bends, so " +
        "the scan fold has no segment certificate; clamp sliceHalfW to 0 for this session",
    );
  }
  if ((run.footprint ?? 0) !== 0) {
    throw new Error(
      "surface-de-gpu: the sphaira4 core takes no footprint cap (the face scan is bounded work)",
    );
  }
  const baseBytes = groundPlane
    ? SURFACE_GPU_PARAMS4_PLANE_BYTES
    : SURFACE_GPU_PARAMS4_SPHAIRA_BYTES;
  const buf = new ArrayBuffer(baseBytes);
  const view = new DataView(buf);
  const center3: Vec3 = [
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  ];
  writeVec3(view, 0, center3);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHAIRAHEDRON_STEP_SCALE, true);
  // The slice-adjusted marching ball, over the ORIGIN-CENTERED covering
  // radius the shared march gate assumes (the DE's own contract; the
  // affine4 packer's line): |(p, w0)| <= visR implies |p| <= this.
  const visR = de.visibleBoundingRadius;
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(visR * visR - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  view.setUint32(48, de.faceCount, true);
  view.setUint32(52, SPHAIRAHEDRON_FOLD_CAP, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  // The radius ramp's normalizer: the ORIGIN-CENTERED covering radius,
  // so |q4| over the set spans the ramp instead of clamping past the
  // ball's own radius (the height source's visRadius4 the same way).
  view.setFloat32(428, visR, true);
  view.setFloat32(452, 1 / visR, true);
  // The VARIANT block: the counts vec4u at 464; 480..575 stays pad.
  view.setUint32(464, de.faceCount, true);
  view.setUint32(468, de.termData.length / 6, true);
  view.setUint32(472, de.pieceCount, true);
  view.setUint32(476, 0, true);
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  return buf;
}

/**
 * Pack the SPHAIRA table wire — binding 1, `sphTable: array<vec4f>`, the
 * face/term/piece tables in one flat array. Per face (dim-generic lanes):
 * A = the face's coordinate vector (3D zero-pads the w; the walls lift
 * with n = (a0, 0, a1, 0), which is exactly the CPU twin's wall lift), B =
 * `[r_or_h, kind, sense, 0]` — kind 0.0 sphere / 1.0 plane, sense the
 * sphere's `solidInside` (planes carry 0; the CPU normalizes them so the
 * solid side is n·p < h). Per term: the same A/B shapes with sense the
 * sphere's `inside` / the plane's `above` (the negation flags the CPU's
 * pieceSDF branches on). Per piece: one `[start, length, 0, 0]` vec4.
 * The kernel's loops index face i at vec4 2i/2i+1, term t at
 * `termBase + 2t/2t+1` (termBase = 2·faceCount), piece pi at
 * `pieceBase + pi` (pieceBase = termBase + 2·termCount) — the packer and
 * the bodies agree by one layout contract, pinned by the bench legs'
 * value agreement and the unit packer tests.
 */
export function packSphairaGpuTables(
  de: SphairahedronDE | SphairahedronDE4,
): Float32Array {
  const dim = de.faceData.length === de.faceCount * 5 ? 3 : 4;
  const coords = dim === 3 ? 3 : 4;
  const stride = dim === 3 ? 5 : 6;
  // The CPU twins' rows are dim-strided: [c0..c(dim-1), r_or_h, sense] —
  // 3D stride 5 (r at lane 3, sense at 4), 4D stride 6 (r at lane 4,
  // sense at 5). The GPU B lanes are dim-GENERIC ([r_or_h, kind, sense,
  // 0]), so the packer reads the row's own tail lanes, never fixed
  // indices — the 4D rows' w coordinate lives at lane 3, exactly where a
  // fixed-index read would have taken the radius from.
  const valueLane = stride - 2;
  const senseLane = stride - 1;
  const vec4s =
    de.faceCount * 2 + (de.termData.length / stride) * 2 + de.pieceCount;
  const out = new Float32Array(vec4s * 4);
  let o = 0;
  for (let fi = 0; fi < de.faceCount; fi++) {
    for (let k = 0; k < coords; k++) out[o + k] = de.faceData[fi * stride + k];
    if (coords === 3) out[o + 3] = 0;
    const kind = de.faceKind[fi];
    out[o + 4] = de.faceData[fi * stride + valueLane];
    out[o + 5] = kind;
    out[o + 6] = kind === 0 ? de.faceData[fi * stride + senseLane] : 0;
    out[o + 7] = 0;
    o += 8;
  }
  const termCount = de.termData.length / stride;
  for (let t = 0; t < termCount; t++) {
    for (let k = 0; k < coords; k++) out[o + k] = de.termData[t * stride + k];
    if (coords === 3) out[o + 3] = 0;
    const kind = de.termKind[t];
    out[o + 4] = de.termData[t * stride + valueLane];
    out[o + 5] = kind;
    out[o + 6] = de.termData[t * stride + senseLane];
    out[o + 7] = 0;
    o += 8;
  }
  for (let pi = 0; pi < de.pieceCount; pi++) {
    out[o] = de.pieceStart[pi];
    out[o + 1] = de.pieceLength[pi];
    o += 4;
  }
  return out;
}

/** Per-frame 4D view for `core: "affine4"` — the same (rotor, w0,
 * sliceHalfW) triple `setSurfaceView4` receives: `rotor` is the
 * ROW-MAJOR pose rotor (`fourDView.matrix()`'s output), and the packer
 * stores its TRANSPOSE — the world→attractor rotation the body applies
 * — as the rotorInv rows (the exact `setSurfaceView4` dance); `w0` and
 * `sliceHalfW` are LITERAL world w (scene.ts's `wSupport` conversion
 * happens before this seam). */
export interface SurfaceGpu4View {
  rotor: ArrayLike<number>;
  w0: number;
  sliceHalfW: number;
}

/**
 * Pack the params uniform for the AFFINE4 core. The
 * frozen block carries the 4D session's marching quantities with two
 * core-specific meanings: `boundCenter` packs the ORIGIN (the 4D oracle
 * is origin-anchored by construction — `buildSurfaceDE4`'s probe) and
 * `visibleRadius` packs the SLICE-ADJUSTED sliceVisR — the slab's
 * widest 3D shadow, `surface-material-4d.ts`'s march gate — so the
 * shared march entry's sphere gate is the 4D GLSL's, textually
 * unchanged; repacked per pass, which is what keeps it live as the
 * rotor/slice move. The 208.. tail is the 4D variant block (layout
 * contract in the module doc): rotorInv/stepBack4/final4M as row-vec4
 * quartets holding the ROW-MAJOR bytes of the matrix the body applies,
 * the affine final lens packing identity/1 when absent (the 3D finalM
 * rows always pack identity here — the 4D lens rides the tail alone).
 * `slowestSigma`/`stepCos` pack benign 1s the body never reads (no
 * footprint cap, no (cos, sin) sector step — the escape packer's
 * never-uninitialized convention), and a nonzero `footprint` THROWS:
 * the 4D oracle takes no footprint argument, and the app path always
 * passes 0.
 *
 * A `foldFinal` DE APPENDS the lens4 block and returns
 * {@link SURFACE_GPU_PARAMS4_LENS_BYTES} bytes — the 4D twin of the 3D
 * packer's 208..271 lens block, one dimension up: `invM` as four
 * row-vec4s, `invT`, then `(foldKind, invW, absW, sigmaMin)` in the GLSL
 * `uLensParams` order. Without one the buffer is the 432-byte block
 * unchanged, byte for byte. The cores' own final4M/final4T slots still
 * pack IDENTITY/0/1 there, because `buildSurfaceDE4` keeps `final` null
 * whenever `foldFinal` is set (3D's invariant one dimension up): the
 * cores run their no-lens arithmetic verbatim and the wrapper alone
 * applies the lens.
 *
 * `balloon` and `groundPlane` append their blocks at
 * the frozen 576 — the 3D packer's frozen-288 pair one dimension up,
 * mutually exclusive by the same throw — and force the lens4 region to be
 * written (zero-filled when there is no lens) so that offset holds
 * whether or not a lens is present. The balloon's `center`/`rho` are 3D
 * quantities in the MARCHED space: the wrapper inverts before the body's
 * rotor lift, which is the 4D lift's slice-then-invert semantics.
 *
 * HOST CONTRACT for that growth: size the uniform buffer from the
 * RETURNED `byteLength` (or from {@link SURFACE_GPU_PARAMS4_LENS_BYTES}
 * whenever `de.foldFinal` is set — the two agree) and generate the
 * kernel with `lens: true` for the same DE. A host that sizes 432
 * unconditionally will fail validation the moment a 4D fold FINAL
 * reaches it, and one that packs the block into a no-lens kernel simply
 * renders without the lens (the struct ends at 432 and never reads it).
 * `src/app/gpu-bench/` already sizes off `byteLength`.
 *
 * A slab query (`sliceHalfW > 0`) THROWS only where the CPU entries
 * refuse one too ({@link slabSupported4}: a swirl final lens or a
 * condensation shape — neither has a point cover in this coordinate
 * frame). Spherefold/mandelbox systems are supported and passed: their
 * slab is answered by the bounded midpoint cover, which the kernel for
 * those systems must be generated with (`slabCover: true`; the exact
 * `slabExt` kernel is for systems {@link slabExact4} accepts, and the
 * callers' pairing is the host contract). Under a FINITE tiling the
 * cover composes through the wall split (`tiling.ts`'s
 * {@link tilingSlabPieces}): the kernel for those systems carries
 * `slabCover: true` AND the tiling, so the split-plus-cover arm is
 * generated beside the baked walls; the lattice arm still refuses (its
 * walls need their own crossing enumeration) and a `slabExt: false`
 * kernel must never be fed a slab for ANY system. The app clamps
 * `sliceHalfW` to 0 for refused sessions.
 */
export function packSurface4GpuParams(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  balloon: { center: Vec3; rho: number; R: number; far: number } | null = null,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const chaos = surfaceChaosWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const tilingInfo = surfaceTilingWireInfo(tiling, 4);
  validateSurfaceLatticeRadius(tilingInfo, de.visibleBoundingRadius);
  validateSurfacePhysicalMapCount(
    de,
    condensation?.emitterCount ?? 0,
    SURFACE_COMPUTE_MAX_MAPS,
  );
  if (balloon && groundPlane) {
    throw new Error(
      "surface-de-gpu: groundPlane+balloon: excluded — the two " +
        "blocks share the frozen offset 576 in 4D exactly as they share " +
        "288 in 3D, and the kernels refuse the pair",
    );
  }
  if (balloon && tilingInfo?.kind === "lattice") {
    throw new Error(
      "surface-de-gpu: lattice tiling+balloon is excluded — the infinite " +
        "set has no finite enclosing ball for inversion",
    );
  }
  if (tilingInfo && view4.sliceHalfW !== 0) {
    if (tilingInfo.kind === "lattice") {
      throw new Error(
        "surface-de-gpu: lattice tiling+4D slab is excluded — the " +
          "affine-A1 product's walls need their own crossing enumeration " +
          "and bounded work; tiled lattice 4D sessions run slice 0",
      );
    }
    if (!slabSupported4(de)) {
      throw new Error(
        "surface-de-gpu: slab queries are refused for a swirl final lens " +
          "or condensation shape, tiled or not — clamp sliceHalfW to 0 " +
          "for this system (slabSupported4)",
      );
    }
  }
  if ((run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: the affine4 core has no cone-footprint depth cap " +
        "(the 4D oracle takes no footprint argument; hosts pass 0)",
    );
  }
  if (view4.sliceHalfW > 0 && !slabSupported4(de)) {
    throw new Error(
      "surface-de-gpu: slab queries are refused for a swirl final lens or " +
        "condensation shape — clamp sliceHalfW to 0 for this system " +
        "(slabSupported4)",
    );
  }
  const lens4 = de.foldFinal;
  const lens4PostM = lens4?.postInvM ?? null;
  const lens4PostT = lens4?.postInvT ?? null;
  if ((lens4PostM === null) !== (lens4PostT === null)) {
    throw new Error(
      "surface-de-gpu: a 4D foldFinal post inverse must carry both matrix and translation",
    );
  }
  const lens4Post = lens4PostM !== null;
  // The appended blocks force the lens4 region to exist (zero-filled
  // without a lens), which is what keeps their own offset at 576 for
  // every 4D core — the 3D packer's frozen-288 rule one dimension up.
  const baseBytes = schedule
    ? condensation
      ? balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES
          : SURFACE_GPU_PARAMS4_SCHEDULE_BYTES
    : condensation
      ? balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_CONDENSATION_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_CONDENSATION_BYTES
          : SURFACE_GPU_PARAMS4_CONDENSATION_BYTES
      : balloon
        ? SURFACE_GPU_PARAMS4_BALLOON_BYTES
        : groundPlane
          ? SURFACE_GPU_PARAMS4_PLANE_BYTES
          : lens4
            ? SURFACE_GPU_PARAMS4_LENS_BYTES
            : chaos
              ? SURFACE_GPU_PARAMS4_LENS_BYTES
              : SURFACE_GPU_PARAMS4_BYTES;
  const buf = new ArrayBuffer(
    baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0) +
      (lens4Post ? SURFACE_GPU_LENS4_POST_BYTES : 0),
  );
  const view = new DataView(buf);
  const rootBound = schedule ? de.schedule?.bounds[0] : undefined;
  view.setFloat32(12, rootBound?.radius ?? de.boundingRadius, true);
  view.setFloat32(16, rootBound?.escapeRadius ?? de.escapeRadius, true);
  view.setFloat32(20, de.stepScale, true);
  const minW = Math.max(Math.abs(view4.w0) - view4.sliceHalfW, 0);
  const visR = de.visibleBoundingRadius;
  view.setFloat32(24, Math.sqrt(Math.max(visR * visR - minW * minW, 0)), true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, de.symmetry.order, true);
  view.setUint32(44, 1, true);
  view.setUint32(48, de.maps.length, true);
  view.setUint32(
    52,
    condensationTraversalDepth(de, run.maxDepth ?? de.maxDepth),
    true,
  );
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    (rootBound?.radius ?? de.boundingRadius) *
      (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  // The former pad1 slot — see packSurfaceGpuParams's identical
  // line. The 4D cores' shade path reads it through the same shared
  // shadeRays fn as the 3D cores.
  view.setFloat32(204, run.fogDensity ?? 1, true);
  // The 4D variant tail. rotorInv rows are the TRANSPOSE of the
  // row-major pose rotor — row i of Mᵀ is column i of M — the one real
  // transpose in the pipeline; stepBack4 and final4M are applied
  // row-major by the oracle already, so their rows pack sequentially.
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  const sb = de.symmetry.stepBack;
  for (let i = 0; i < 16; i++) {
    view.setFloat32(272 + i * 4, sb[i], true);
  }
  const f = de.final;
  const fm = f ? f.invM : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 16; i++) {
    view.setFloat32(336 + i * 4, fm[i], true);
  }
  const ft = f ? f.invT : [0, 0, 0, 0];
  view.setFloat32(400, ft[0], true);
  view.setFloat32(404, ft[1], true);
  view.setFloat32(408, ft[2], true);
  view.setFloat32(412, ft[3], true);
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(420, view4.sliceHalfW, true);
  view.setFloat32(424, f ? f.sigmaMin : 1, true);
  // The FULL 4D visible radius — the height color source's
  // slice-invariant normalizer (the frozen visibleRadius slot carries
  // the slice-ADJUSTED march gate above), and descendLens4's visible
  // ball.
  view.setFloat32(428, de.visibleBoundingRadius, true);
  // Radius-ramp band: center + minD + the core's ONE
  // inverse-range definition (shared with the GLSL packer), so the
  // radius color source maps the visible set's own [minD, maxD] onto
  // the whole ramp the way buildColors4's radius mode does.
  const band = de.radiusBand;
  view.setFloat32(432, band.center[0], true);
  view.setFloat32(436, band.center[1], true);
  view.setFloat32(440, band.center[2], true);
  view.setFloat32(444, band.center[3], true);
  view.setFloat32(448, band.minD, true);
  view.setFloat32(452, radiusBandInvRange(band), true);
  // The appended lens4 block, present exactly when the
  // DE carries a fold FINAL (a no-lens 4D kernel's struct ends at 464 and
  // never reads past it, so its buffer simply stops here). Same row-major
  // convention as every other 4D matrix on this wire, and the tail vec4f
  // is the GLSL uLensParams order (kind, invW, absW, sigmaMin), so the
  // wrapper reads like descendLens4 line for line.
  if (lens4) {
    for (let i = 0; i < 16; i++) {
      view.setFloat32(464 + i * 4, lens4.invM[i], true);
    }
    view.setFloat32(528, lens4.invT[0], true);
    view.setFloat32(532, lens4.invT[1], true);
    view.setFloat32(536, lens4.invT[2], true);
    view.setFloat32(540, lens4.invT[3], true);
    view.setFloat32(544, lens4.foldKind, true);
    view.setFloat32(548, lens4.invW, true);
    view.setFloat32(552, lens4.absW, true);
    view.setFloat32(556, lens4.sigmaMin, true);
    // The 4D lens fold's authored lengths, the 3D `lensFold`
    // quartet at this block's own offset.
    view.setFloat32(
      560,
      lens4.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensRadius(lens4.swirlRadius)
        : lens4.foldRadii.minR,
      true,
    );
    view.setFloat32(
      564,
      lens4.foldKind === SURFACE_LENS_SWIRL
        ? validatedSwirlLensLipschitz(lens4.swirlRadius, lens4.swirlLipschitz)
        : lens4.foldRadii.fixedR,
      true,
    );
    view.setFloat32(
      568,
      lens4.foldKind === SURFACE_LENS_SWIRL ? 0 : lens4.foldRadii.wall,
      true,
    );
    view.setFloat32(572, lens4.postSigmaMin, true);
  }
  // The balloon/plane shared block at 576, the 3D packer's frozen
  // 288 one dimension up. The lens4 region above stays zero-filled when
  // there is no lens, which is exactly what a balloon/plane 4D kernel's
  // unconditionally-declared struct members read.
  if (balloon) {
    writeVec3(view, 576, balloon.center);
    view.setFloat32(588, balloon.rho, true);
    view.setFloat32(592, balloon.R, true);
    view.setFloat32(596, balloon.far, true);
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  if (condensation) {
    writeCondensationBlock(
      view,
      balloon ? 608 : groundPlane ? 624 : 576,
      condensation,
    );
  }
  if (schedule) {
    const scheduleOffset = condensation
      ? balloon
        ? 624
        : groundPlane
          ? 640
          : 592
      : balloon
        ? 608
        : groundPlane
          ? 624
          : 576;
    writeSurfaceScheduleBlock(view, scheduleOffset, schedule, 4);
  }
  if (chaos) {
    writeSurfaceChaosBlock(view, baseBytes, chaos);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(
      view,
      baseBytes + (chaos ? SURFACE_GPU_CHAOS_BYTES : 0),
      tilingInfo,
    );
  }
  if (lens4Post) {
    const postOffset =
      baseBytes +
      (chaos ? SURFACE_GPU_CHAOS_BYTES : 0) +
      (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0);
    const pm = lens4PostM;
    for (let i = 0; i < 16; i++) {
      view.setFloat32(postOffset + i * 4, pm[i], true);
    }
    const pt = lens4PostT!;
    for (let i = 0; i < 4; i++) {
      view.setFloat32(postOffset + 64 + i * 4, pt[i], true);
    }
  }
  return buf;
}

/** {@link writeGroundPlane}'s 4D twin — the same block at the 4D cores'
 * own shared offset. Two writers rather than one offset
 * argument, so each dimension's frozen offset is a literal a reader can
 * check against the module doc. */
function writeGroundPlane4(view: DataView, gp: SurfaceGpuGroundPlane): void {
  view.setFloat32(576, gp.y, true);
  view.setFloat32(580, gp.fadeStart, true);
  view.setFloat32(584, gp.fadeEnd, true);
  view.setFloat32(588, gp.ballRadius, true);
  writeVec3(view, 592, gp.ballCenter);
  writeVec3(view, 608, gp.albedo);
}

/**
 * Pack the params uniform for the ESCAPE4 core — the 3D escape
 * packer and the 4D one crossed, which is what this core is.
 *
 * From the escape packer: the bailout ball in `boundingRadius`,
 * {@link ESCAPE_STEP_SCALE}, the LINK COUNT in `mapCount`, `maxDepth` as
 * the orbit's PASS budget, and `symOrder`/`symPlane` carrying the
 * query-space wedge fold — with `symPlane` in {@link SYM_PLANE_CODE4}'s
 * six-plane code rather than the descents' collapsed one, because the
 * fold picks its two axes by name. `escapeRadius` (16) packs the ORBIT
 * BAILOUT, not the outer sphere: the value body's per-step test reads it,
 * and the chain twist grows `boundingRadius` by its offset's length.
 *
 * From the 4D packer: the rotor rows, `w0`, and the slice-ADJUSTED
 * `visibleRadius` so the shared march entry's sphere gate is textually
 * unchanged. `sliceHalfW` packs 0 — a forward orbit cannot thread a
 * segment ({@link import("./escape-de-4d").estimateEscapeDistance4}), so
 * a nonzero one THROWS rather than rendering a slab it cannot bound;
 * `stepBack4` and `final4M`/`final4T` pack IDENTITY (no sector sweep, no
 * lens), and the radius band packs `(0, 0, 1/visRadius4)` so the radius
 * colour ramp is `|q4|` over the bailout ball — an escape chain has no
 * probe-fit band.
 *
 * The 464..575 VARIANT block holds the CHAIN-LEVEL word — `esc4Params.x`
 * the estimate form, `esc4Params.y` the twist on-flag — and, when the
 * twist is live, its SO(4) rows + offset at 480..559, the lens4 block's
 * region behind the word (560..575 stays pad). It is sized to the lens4
 * block ({@link SURFACE_GPU_PARAMS4_ESCAPE_BYTES}) so the shared plane
 * block below lands at 576 for every 4D core.
 */
export function packEscape4GpuParams(
  de: EscapeDE4,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  shapeTrap: ResolvedShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): ArrayBuffer {
  const tilingInfo = surfaceTilingWireInfo(tiling, 4);
  validateSurfaceLatticeRadius(tilingInfo, de.boundingRadius);
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the escape4 core takes no slab — a forward orbit " +
        "cannot thread a segment (escape-de-4d.ts's NO SLAB paragraph); " +
        "clamp sliceHalfW to 0 for this session",
    );
  }
  const baseBytes = shapeTrap
    ? SURFACE_GPU_PARAMS4_TRAP_BYTES
    : groundPlane
      ? SURFACE_GPU_PARAMS4_PLANE_BYTES
      : SURFACE_GPU_PARAMS4_ESCAPE_BYTES;
  const buf = new ArrayBuffer(
    baseBytes + (tilingInfo ? SURFACE_GPU_TILING_BYTES : 0),
  );
  const view = new DataView(buf);
  const R = de.boundingRadius;
  view.setFloat32(12, R, true);
  // The ORBIT BAILOUT — ESCAPE_TIME_RADIUS — not the outer sphere: the
  // value body's per-step escape test reads this lane, and the chain
  // twist grows R by its offset's length (the 3D escape packer's rule).
  view.setFloat32(16, ESCAPE_TIME_RADIUS, true);
  view.setFloat32(20, ESCAPE_STEP_SCALE, true);
  // The slice-adjusted marching ball: |(p, w0)| <= R implies |p| <= this,
  // the affine4 packer's own line at sliceHalfW 0.
  const minW = Math.abs(view4.w0);
  const sliceR = Math.sqrt(Math.max(R * R - minW * minW, 0));
  view.setFloat32(24, sliceR, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, de.symmetryOrder, true);
  view.setUint32(44, SYM_PLANE_CODE4[de.symmetryPlane], true);
  view.setUint32(48, de.links.length, true);
  view.setUint32(52, run.maxDepth ?? ESCAPE_TIME_ITERATIONS, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(80, R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR), true);
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  // stepBack4 and final4M pack IDENTITY: this core sweeps no sectors and
  // carries no lens, and the packers' never-uninitialized convention says
  // a slot the body might read holds the value that makes it a no-op.
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  // The CHAIN-LEVEL word: .x the estimate form (the one live word this
  // block has carried since the chain reached the mirrors), .y the chain
  // twist's on-flag.
  view.setFloat32(464, de.logEstimate ? 1 : 0, true);
  view.setFloat32(468, de.twistM !== null ? 1 : 0, true);
  if (de.twistM !== null && de.twistB !== null) {
    // The chain twist's SO(4) rows + offset, riding the lens4 block's
    // region at 480..559 (the packer doc names the layout; 560..575
    // stays pad). Row-major rows, applied per link as
    // v <- R(f(v) + q + off).
    const m = de.twistM;
    const b = de.twistB;
    for (let i = 0; i < 4; i++) {
      view.setFloat32(480 + i * 16, m[i * 4], true);
      view.setFloat32(484 + i * 16, m[i * 4 + 1], true);
      view.setFloat32(488 + i * 16, m[i * 4 + 2], true);
      view.setFloat32(492 + i * 16, m[i * 4 + 3], true);
    }
    for (let i = 0; i < 4; i++) {
      view.setFloat32(544 + i * 4, b[i], true);
    }
  }
  if (groundPlane) {
    writeGroundPlane4(view, groundPlane);
  }
  // The trap's live block at the frozen 624 — past the plane region, which
  // stays zero-filled when there is no floor (a block at 576 would land
  // INSIDE it: the lens4Fold corruption's shape, one append later).
  if (shapeTrap) {
    writeShapeTrap(view, 624, shapeTrap);
  }
  if (tilingInfo) {
    writeSurfaceTilingBlock(view, baseBytes, tilingInfo);
  }
  return buf;
}

/**
 * Pack the ESCAPE4 core's formula CHAIN into the `GpuMap4` layout —
 * {@link packEscapeGpuMaps} one dimension up, and the same
 * two divergences from the descent lanes: `p0` is the
 * (kind, w, derivGrowth, 0) quartet rather than the descent's sigma set,
 * and `fold` carries the SQUARED sphere radii the forward orbit's
 * `fR²/clamp(r², mR², fR²)` wants. Every other lane is zero — the same
 * "one layout, lanes a core may ignore" contract the 4D descent cores
 * already ride.
 */
export function packEscape4GpuMaps(de: EscapeDE4): Float32Array {
  const out = new Float32Array(
    de.links.length * SURFACE_GPU_MAP4_VEC4 * 4 || SURFACE_GPU_MAP4_VEC4 * 4,
  );
  de.links.forEach((link, j) => {
    const base = j * SURFACE_GPU_MAP4_VEC4 * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = link.m[i];
    }
    out[base + 16] = link.t[0];
    out[base + 17] = link.t[1];
    out[base + 18] = link.t[2];
    out[base + 19] = link.t[3];
    out[base + 20] = link.kind;
    out[base + 21] = link.w;
    out[base + 22] = link.derivGrowth;
    out[base + 32] = link.minRadius2;
    out[base + 33] = link.fixedRadius2;
    out[base + 34] = link.boxLimit;
    // The link's own POST-AFFINE, read FORWARD by the kernel's
    // linkPostForward4 — IDENTITY/zero when absent (mandatory: an
    // unwritten lane would collapse the orbit to the query point).
    if (link.postM !== null && link.postT !== null) {
      for (let i = 0; i < 16; i++) {
        out[base + 36 + i] = link.postM[i];
      }
      out[base + 52] = link.postT[0];
      out[base + 53] = link.postT[1];
      out[base + 54] = link.postT[2];
      out[base + 55] = link.postT[3];
    } else {
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    }
  });
  return out;
}

/** The frozen 0..207 block both sphere-inversion packers share: the
 * origin-centred bounding ball, step scale 1, no kaleidoscope, the GENERATION
 * SLOT count (`sphereInversionGenerationSlots(D)` = D + 3) in `mapCount` and
 * the depth in `maxDepth` (the kernel reads its depth from `siCounts.z`, so a
 * preview tier's `run.maxDepth` cannot change the object — the construction is
 * create-time). `mapCount`'s ONE reader in these cores is the shared shade
 * entry's `firstChoice` slot clamp — the estimator reads `siCounts` — and the
 * hit-info's `firstChoice` is the word length, so the clamp must cover every
 * generation slot the host packs; the generator count would clamp oct6 at
 * depth 8 to six hues where Points and the GLSL arm show eleven. The hit
 * acceptance floor is
 * CLAMPED to at least the f32 slack (decision 4): the kernel zeroes a bound
 * below the slack, so an acceptance below it would stall rays at deep zoom. */
function writeSphereInversionFrozen(
  view: DataView,
  gpu: SphereInversionGpuTables,
  run: SurfaceGpuRunParams,
  visibleRadius: number,
): void {
  const R = gpu.boundingRadius;
  view.setFloat32(12, R, true);
  view.setFloat32(16, R * 2, true);
  view.setFloat32(20, SPHERE_INVERSION_STEP_SCALE, true);
  view.setFloat32(24, visibleRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setUint32(40, 1, true);
  view.setUint32(48, sphereInversionGenerationSlots(gpu.depth), true);
  view.setUint32(52, gpu.depth, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    Math.max(
      R * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
      SPHERE_INVERSION_GPU_SLACK,
    ),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
}

/** The sphere-inversion header at `base`: siCounts (n, s, D, s + n − 1),
 * siRadii (r, r², pole floor², slack) and siFlags (uniformUnit, 0, 0, 0).
 * The pole floor is RELATIVE (the kernel compares `|x − c|² <= floor²·r²`),
 * as the CPU's is. */
function writeSphereInversionHeader(
  view: DataView,
  base: number,
  gpu: SphereInversionGpuTables,
): void {
  view.setUint32(base, gpu.generatorCount, true);
  view.setUint32(base + 4, gpu.seedCount, true);
  view.setUint32(base + 8, gpu.depth, true);
  view.setUint32(base + 12, gpu.termStride, true);
  view.setFloat32(base + 16, gpu.uniformRadius, true);
  view.setFloat32(base + 20, gpu.uniformRadius * gpu.uniformRadius, true);
  view.setFloat32(base + 24, SPHERE_INVERSION_GPU_POLE_FLOOR ** 2, true);
  view.setFloat32(base + 28, SPHERE_INVERSION_GPU_SLACK, true);
  view.setUint32(base + 32, gpu.uniformUnit ? 1 : 0, true);
}

/**
 * Pack the params uniform for `core: "sphereInv"` (docs/sphere-inversion-gpu.md
 * section 3): the frozen block as {@link writeSphereInversionFrozen}, the
 * header at 208, zero pad through 287, and the ground-plane block at the
 * frozen 288 when given. The tables ride the maps binding
 * (`packSphereInversionGpuTables`). Throws for 4D tables.
 */
export function packSphereInversionGpuParams(
  gpu: SphereInversionGpuTables,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (gpu.dim !== 3) {
    throw new Error(
      "surface-de-gpu: packSphereInversionGpuParams needs 3D tables",
    );
  }
  const buf = new ArrayBuffer(
    groundPlane
      ? SURFACE_GPU_PARAMS_PLANE_BYTES
      : SURFACE_GPU_PARAMS_SPHERE_INV_BYTES,
  );
  const view = new DataView(buf);
  writeSphereInversionFrozen(view, gpu, run, gpu.boundingRadius);
  writeSphereInversionHeader(view, 208, gpu);
  if (groundPlane) writeGroundPlane(view, groundPlane);
  return buf;
}

/**
 * Pack the params uniform for `core: "sphereInv4"`: the escape4 packer's 4D
 * tail (rotor rows live, stepBack4/final4 identity, `w0` live, the frozen
 * `visibleRadius` slice-adjusted while `visRadius4` keeps the full radius so
 * HEIGHT does not swim with the slice, the RADIUS band `(origin, 0, 1/R)`),
 * the header at 464, zero pad through 575, and the ground-plane block at the
 * frozen 576 when given. THROWS on a nonzero slab: the CPU estimator refuses
 * `halfExtent` (sphere-inversion-de-4d.ts's NO SLAB paragraph).
 */
export function packSphereInversion4GpuParams(
  gpu: SphereInversionGpuTables,
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  groundPlane: SurfaceGpuGroundPlane | null = null,
): ArrayBuffer {
  if (gpu.dim !== 4) {
    throw new Error(
      "surface-de-gpu: packSphereInversion4GpuParams needs 4D tables",
    );
  }
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the sphereInv4 core takes no slab — a thick slice " +
        "has no certified sphere-inversion estimator; hold sliceHalfW at 0",
    );
  }
  const buf = new ArrayBuffer(
    groundPlane
      ? SURFACE_GPU_PARAMS4_PLANE_BYTES
      : SURFACE_GPU_PARAMS4_SPHERE_INV_BYTES,
  );
  const view = new DataView(buf);
  const R = gpu.boundingRadius;
  const w = Math.abs(view4.w0);
  writeSphereInversionFrozen(
    view,
    gpu,
    run,
    Math.sqrt(Math.max(R * R - w * w, 0)),
  );
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 20, 1, true);
    view.setFloat32(336 + i * 20, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, R, true);
  view.setFloat32(452, 1 / R, true);
  writeSphereInversionHeader(view, 464, gpu);
  if (groundPlane) writeGroundPlane4(view, groundPlane);
  return buf;
}

/** The packers' band is the UNION of the two constructions' bands (shaped
 * 0..FINITE_SOLID_MAX_LEVEL, general 0..FINITE_SOLID_GENERAL_MAX_LEVEL): a
 * packer cannot see which construction its kernel bakes, and the codegen
 * gates each band per construction — a shaped kernel refuses a level past
 * its own band at creation, so a deeper packed level only ever meets a
 * general kernel (which reads the level lane alone; the grid lane is
 * unread there). */
const FINITE_SOLID_PACKED_MAX_LEVEL = Math.max(
  FINITE_SOLID_MAX_LEVEL,
  FINITE_SOLID_GENERAL_MAX_LEVEL,
);

function validateFiniteSolidLevel(level: number): void {
  if (
    !Number.isInteger(level) ||
    level < 0 ||
    level > FINITE_SOLID_PACKED_MAX_LEVEL
  ) {
    throw new RangeError(
      `surface-de-gpu: finite-solid level ${level} is outside the certified bands 0..${FINITE_SOLID_PACKED_MAX_LEVEL}`,
    );
  }
}

/** The finite core's frozen base block — the shared 0..207 layout with
 * every descent field inert: the bound is the construction's origin-centred
 * ball, symmetry order 1 (the admission refuses the kaleidoscope), no
 * maps, no final, full steps (the display DE carries its own safety
 * factor). Shared by both dimensions' packers. */
function writeFiniteFrozen(
  view: DataView,
  run: SurfaceGpuRunParams,
  boundingRadius: number,
  slotCount = 1,
): void {
  writeVec3(view, 0, [0, 0, 0]);
  view.setFloat32(12, boundingRadius, true);
  view.setFloat32(16, boundingRadius * 2, true);
  view.setFloat32(20, 1, true);
  view.setFloat32(24, boundingRadius, true);
  view.setFloat32(28, 1, true);
  view.setFloat32(32, 1, true);
  view.setFloat32(36, 0, true);
  view.setUint32(40, 1, true);
  view.setUint32(44, 0, true);
  // mapCount = 1, the bulb packer's bindingless precedent: the shared
  // shade entry's slot clamp reads params.mapCount for every
  // non-condensation core, and the finite cores' ONE shade slot (the
  // hit-info's firstChoice 0) must clamp to itself — a 0 here degenerates
  // the clamp to [-1, 0], the opticsMaps lane read goes out of bounds,
  // reads zero, and every transport path skips as a "classic slot" (the
  // app-level dark-glass defect the bench's control entry cannot see: it
  // passes ior as a probe parameter and never walks the shade entry). The
  // GENERAL word tree's hit-info attributes a hit to its owning BRANCH, so
  // a general session packs one slot per active map (the per-map media).
  if (!Number.isInteger(slotCount) || slotCount < 1) {
    throw new RangeError(
      `surface-de-gpu: the finite cores need a slot count >= 1, got ${String(slotCount)}`,
    );
  }
  view.setUint32(48, slotCount, true);
  view.setUint32(52, 0, true);
  view.setUint32(56, run.itemCount, true);
  view.setUint32(60, run.stepsThisPass ?? 0, true);
  view.setFloat32(64, run.cutoff ?? 0, true);
  view.setUint32(72, run.marchSteps ?? 0, true);
  const pose = run.pose;
  view.setFloat32(76, pose?.pixelEps ?? 0, true);
  view.setFloat32(
    80,
    boundingRadius * (run.hitFloor ?? SURFACE_GPU_HIT_FLOOR),
    true,
  );
  view.setUint32(84, pose?.rasterWidth ?? 0, true);
  view.setUint32(88, pose?.rasterHeight ?? 0, true);
  view.setFloat32(92, run.focusDepth ?? 0, true);
  writeVec3(view, 96, [1, 0, 0]);
  writeVec3(view, 112, [0, 1, 0]);
  writeVec3(view, 128, [0, 0, 1]);
  writeVec3(view, 144, pose?.ro ?? [0, 0, 0]);
  view.setFloat32(156, 1, true);
  writeVec3(view, 160, pose?.right ?? [1, 0, 0]);
  view.setFloat32(172, pose?.tanHalf ?? 0, true);
  writeVec3(view, 176, pose?.up ?? [0, 1, 0]);
  view.setFloat32(188, pose?.aspect ?? 1, true);
  writeVec3(view, 192, pose?.fwd ?? [0, 0, 1]);
  view.setFloat32(204, run.fogDensity ?? 1, true);
}

/** The finite-solid params tail at `base`: the authored construction —
 * half extent, level, grid size — the 16 bytes both dimensions' structs
 * declare. */
function writeFiniteHeader(view: DataView, base: number, level: number): void {
  validateFiniteSolidLevel(level);
  view.setFloat32(base, FINITE_SOLID_HALF_EXTENT, true);
  view.setUint32(base + 4, level, true);
  view.setUint32(base + 8, 3 ** level, true);
}

/**
 * Pack the params uniform for `core: "finite"`: the frozen base block
 * ({@link writeFiniteFrozen}) plus the 16-byte finite tail at 208
 * ({@link SURFACE_GPU_PARAMS_FINITE_BYTES}). Bindingless — the hosts skip
 * buffer 1. `boundingRadius` is the construction's origin-centred bound
 * (the root box's circumscribed sphere); it packs BOTH the bounding and
 * the visible radius, since the whole construction is visible. The optional
 * ground plane packs at the frozen 288 (the buffer growing to the plane
 * size); absent keeps the 224-byte wire the bench legs pin.
 *
 * `composite` (the composite kernel's attractor — the `SurfaceDE` of the
 * document whose maps the construction bakes) grows the buffer to
 * {@link SURFACE_GPU_PARAMS_FINITE_COMPOSITE_BYTES} and copies
 * {@link packSurfaceGpuParams}'s own frozen block for it, under the SAME
 * run params (its live `maxDepth` is the descent's preview depth), into
 * the opaque-descent block; the frozen base keeps the construction's ball.
 */
export function packSurfaceGpuParamsFinite(
  run: SurfaceGpuRunParams,
  level: number,
  boundingRadius: number,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  slotCount = 1,
  composite: SurfaceDE | null = null,
): ArrayBuffer {
  validateFiniteSolidLevel(level);
  if ((run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: the finite cores take no cone footprint (the box-union DE has no footprint argument; hosts pass 0)",
    );
  }
  const buf = new ArrayBuffer(
    composite
      ? SURFACE_GPU_PARAMS_FINITE_COMPOSITE_BYTES
      : groundPlane
        ? SURFACE_GPU_PARAMS_PLANE_BYTES
        : SURFACE_GPU_PARAMS_FINITE_BYTES,
  );
  const view = new DataView(buf);
  writeFiniteFrozen(view, run, boundingRadius, slotCount);
  writeFiniteHeader(view, 208, level);
  if (groundPlane) writeGroundPlane(view, groundPlane);
  if (composite) {
    writeFiniteCompositeBlock(3, buf, packSurfaceGpuParams(composite, run));
  }
  return buf;
}

/**
 * Pack the params uniform for `core: "finite4"`: the frozen base block,
 * the shared 4D tail with the pose rows LIVE (the transpose packing every
 * 4D packer performs — the rows ARE `FiniteSolidPose`'s world→intrinsic
 * rows), stepBack4/final4 identity, `w0` live, and the 16-byte finite
 * tail at 464 ({@link SURFACE_GPU_PARAMS4_FINITE_BYTES}). The optional
 * ground plane packs at the frozen 576 (the buffer growing to the 4D
 * plane size); absent keeps the 480-byte wire the bench legs pin. THROWS
 * on a nonzero slab: the DDA has no segment form (the escape4 refusal).
 * `composite` is the 3D packer's argument one dimension up (the
 * attractor's `SurfaceDE4`, packed by {@link packSurface4GpuParams} under
 * the same view and run into the 4D opaque-descent block).
 */
export function packSurfaceGpuParamsFinite4(
  view4: SurfaceGpu4View,
  run: SurfaceGpuRunParams,
  level: number,
  boundingRadius: number,
  groundPlane: SurfaceGpuGroundPlane | null = null,
  slotCount = 1,
  composite: SurfaceDE4 | null = null,
): ArrayBuffer {
  validateFiniteSolidLevel(level);
  if ((run.footprint ?? 0) > 0) {
    throw new Error(
      "surface-de-gpu: the finite cores take no cone footprint (the box-union DE has no footprint argument; hosts pass 0)",
    );
  }
  if (view4.sliceHalfW !== 0) {
    throw new Error(
      "surface-de-gpu: the finite4 core takes no slab — a forward-cell DDA cannot thread a segment; hold sliceHalfW at 0",
    );
  }
  const buf = new ArrayBuffer(
    composite
      ? SURFACE_GPU_PARAMS4_FINITE_COMPOSITE_BYTES
      : groundPlane
        ? SURFACE_GPU_PARAMS4_PLANE_BYTES
        : SURFACE_GPU_PARAMS4_FINITE_BYTES,
  );
  const view = new DataView(buf);
  writeFiniteFrozen(view, run, boundingRadius, slotCount);
  const rot = view4.rotor;
  for (let i = 0; i < 4; i++) {
    const at = 208 + i * 16;
    view.setFloat32(at, rot[i], true);
    view.setFloat32(at + 4, rot[4 + i], true);
    view.setFloat32(at + 8, rot[8 + i], true);
    view.setFloat32(at + 12, rot[12 + i], true);
  }
  for (let i = 0; i < 4; i++) {
    view.setFloat32(272 + i * 16, 1, true);
    view.setFloat32(336 + i * 16, 1, true);
  }
  view.setFloat32(416, view4.w0, true);
  view.setFloat32(424, 1, true);
  view.setFloat32(428, boundingRadius, true);
  view.setFloat32(452, 1 / boundingRadius, true);
  writeFiniteHeader(view, 464, level);
  if (groundPlane) writeGroundPlane4(view, groundPlane);
  if (composite) {
    writeFiniteCompositeBlock(
      4,
      buf,
      packSurface4GpuParams(composite, view4, run),
    );
  }
  return buf;
}

/** Packer options shared by the 3D and 4D map packers. */
export interface SurfaceGpuMapPackOptions {
  /** Append the per-map STATE-BOUND lane (`stateBound`) to every record
   * (maps, schedule suffixes, condensation emitters — zero for the latter
   * two, which carry no bounds). Pass this exactly when the kernel that
   * binds the buffer was generated with {@link
   * SurfaceGpuKernelOptions.stateBounds}: the lane presence IS the record
   * stride, so a mismatch reads every lane as garbage. Absent/false
   * reproduces the pre-lane bytes value for value. */
  stateBounds?: boolean;
}

/** Pack the per-map storage array (layout contract above). */
export function packSurfaceGpuMaps(
  de: SurfaceDE,
  options: SurfaceGpuMapPackOptions = {},
): Float32Array {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const emitterCount = condensation?.emitterCount ?? 0;
  validateSurfacePhysicalMapCount(de, emitterCount, SURFACE_COMPUTE_MAX_MAPS);
  const scheduleMapCount = schedule?.mapCount ?? 0;
  const stride = options.stateBounds
    ? SURFACE_GPU_MAP_STATE_STRIDE_VEC4
    : SURFACE_GPU_MAP_VEC4;
  const out = new Float32Array(
    (de.maps.length + scheduleMapCount + emitterCount) * stride * 4 ||
      stride * 4,
  );
  de.maps.forEach((m, j) => {
    const base = j * stride * 4;
    out[base + 0] = m.invM[0];
    out[base + 1] = m.invM[1];
    out[base + 2] = m.invM[2];
    out[base + 3] = m.invT[0];
    out[base + 4] = m.invM[3];
    out[base + 5] = m.invM[4];
    out[base + 6] = m.invM[5];
    out[base + 7] = m.invT[1];
    out[base + 8] = m.invM[6];
    out[base + 9] = m.invM[7];
    out[base + 10] = m.invM[8];
    out[base + 11] = m.invT[2];
    out[base + 12] = m.sigmaMin;
    out[base + 13] = m.foldInvW;
    out[base + 14] = m.foldSigma;
    out[base + 15] = m.foldKind;
    out[base + 16] = m.bnbDir[0];
    out[base + 17] = m.bnbDir[1];
    out[base + 18] = m.bnbDir[2];
    out[base + 19] = m.invTNorm;
    out[base + 20] = m.invMSigmaMin;
    if (m.rootHidden === true) out[base + 21] = 1;
    // fold = the map's three AUTHORED lengths. Absent fields
    // resolved to the classic set by `resolveFoldRadii` long before here,
    // so a plain-affine slot carries (0.5, 1, 1) and never reads them.
    out[base + 24] = m.foldRadii.minR;
    out[base + 25] = m.foldRadii.fixedR;
    out[base + 26] = m.foldRadii.wall;
    out[base + 27] = m.postSigmaMin;
    // The map's own POST-AFFINE inverse (the un-post stage): row xyz with
    // the translation in .w. IDENTITY/zero when the map authors none —
    // the kernel's unconditional apply is value-exact.
    if (m.postInvM !== null && m.postInvT !== null) {
      const pm = m.postInvM;
      for (let r = 0; r < 3; r++) {
        out[base + 28 + r * 4] = pm[r * 3];
        out[base + 28 + r * 4 + 1] = pm[r * 3 + 1];
        out[base + 28 + r * 4 + 2] = pm[r * 3 + 2];
        out[base + 28 + r * 4 + 3] = m.postInvT[r];
      }
    } else {
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    }
    if (options.stateBounds) {
      const sb = m.stateBoundCenter;
      const lane = base + SURFACE_GPU_MAP_VEC4 * 4;
      out[lane] = sb === undefined ? 0 : sb[0];
      out[lane + 1] = sb === undefined ? 0 : sb[1];
      out[lane + 2] = sb === undefined ? 0 : sb[2];
      out[lane + 3] = m.stateBoundRadius ?? 0;
    }
  });
  if (schedule) {
    const scheduleMaps = de.schedule?.maps ?? [];
    scheduleMaps.forEach((raw, j) => {
      const m = raw;
      const base = (de.maps.length + j) * stride * 4;
      out[base + 0] = m.invM[0];
      out[base + 1] = m.invM[1];
      out[base + 2] = m.invM[2];
      out[base + 3] = m.invT[0];
      out[base + 4] = m.invM[3];
      out[base + 5] = m.invM[4];
      out[base + 6] = m.invM[5];
      out[base + 7] = m.invT[1];
      out[base + 8] = m.invM[6];
      out[base + 9] = m.invM[7];
      out[base + 10] = m.invM[8];
      out[base + 11] = m.invT[2];
      out[base + 12] = m.sigmaMin;
      // B is an affine-only alphabet. The fold lanes stay zero even if a
      // hand-built object carries stray fields, so the shader cannot fan it.
      out[base + 15] = 0;
      out[base + 24] = m.foldRadii?.minR ?? 0.5;
      out[base + 25] = m.foldRadii?.fixedR ?? 1;
      out[base + 26] = m.foldRadii?.wall ?? 1;
      out[base + 27] = 1;
      // B is affine-only by the document rule: its post stage stays
      // identity (the value-exact "no post" apply).
      out[base + 28] = 1;
      out[base + 32 + 1] = 1;
      out[base + 36 + 2] = 1;
    });
  }
  de.condensation?.emitters.forEach((emitter, j) => {
    if (!condensation) return;
    const base = (de.maps.length + scheduleMapCount + j) * stride * 4;
    out[base + 0] = emitter.invM[0];
    out[base + 1] = emitter.invM[1];
    out[base + 2] = emitter.invM[2];
    out[base + 3] = emitter.invT[0];
    out[base + 4] = emitter.invM[3];
    out[base + 5] = emitter.invM[4];
    out[base + 6] = emitter.invM[5];
    out[base + 7] = emitter.invT[1];
    out[base + 8] = emitter.invM[6];
    out[base + 9] = emitter.invM[7];
    out[base + 10] = emitter.invM[8];
    out[base + 11] = emitter.invT[2];
    out[base + 12] = emitter.sigmaMin;
    out[base + 13] = emitter.shadeIndex;
    out[base + 14] = emitter.shadeIndex - de.maps.length;
    if (emitter.rootHidden === true) out[base + 21] = 1;
    out[base + 27] = 1;
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    out[base + 28] = 1;
    out[base + 32 + 1] = 1;
    out[base + 36 + 2] = 1;
  });
  return out;
}

/**
 * Write one opacity state's root-visibility flags (`surface-opacity.ts`)
 * into an already packed maps array, in place: `hidden` is per physical
 * slot, the order both packers lay records in. The lane is the one they set
 * from `rootHidden`, and every other float of the array stays as packed.
 */
export function writeSurfaceGpuRootHidden(
  maps: Float32Array,
  hidden: readonly boolean[],
  dimension: 3 | 4,
): void {
  if (hidden.length === 0) return;
  const stride = maps.length / hidden.length;
  const lane = dimension === 3 ? 21 : 30;
  hidden.forEach((hides, slot) => {
    maps[slot * stride + lane] = hides ? 1 : 0;
  });
}

/** Pack the per-map storage array for the 4D cores (`core: "affine4"` /
 * `core: "fold4"`; layout contract above): invM rows row-major, then
 * invT, then the p0/bnb/p1 parameter lanes. ONE layout for both cores —
 * the fold lanes ride along inert under "affine4" exactly as they do for
 * the 3D "affine" core. Pads to one zero stride when empty, like
 * {@link packSurfaceGpuMaps}. */
export function packSurfaceGpuMaps4(
  de: SurfaceDE4,
  options: SurfaceGpuMapPackOptions = {},
): Float32Array {
  const schedule = surfaceScheduleWireInfo(de);
  const condensation = condensationWireInfo(de, SURFACE_COMPUTE_MAX_MAPS);
  const emitterCount = condensation?.emitterCount ?? 0;
  validateSurfacePhysicalMapCount(de, emitterCount, SURFACE_COMPUTE_MAX_MAPS);
  const scheduleMapCount = schedule?.mapCount ?? 0;
  const stride = options.stateBounds
    ? SURFACE_GPU_MAP4_STATE_STRIDE_VEC4
    : SURFACE_GPU_MAP4_VEC4;
  const out = new Float32Array(
    (de.maps.length + scheduleMapCount + emitterCount) * stride * 4 ||
      stride * 4,
  );
  de.maps.forEach((m, j) => {
    const base = j * stride * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = m.invM[i];
    }
    out[base + 16] = m.invT[0];
    out[base + 17] = m.invT[1];
    out[base + 18] = m.invT[2];
    out[base + 19] = m.invT[3];
    // p0 = the 3D lane order (sigmaMin, foldInvW, foldSigma, foldKind),
    // so the fold4 kernel's decode is the 3D one's text.
    out[base + 20] = m.sigmaMin;
    out[base + 21] = m.foldInvW;
    out[base + 22] = m.foldSigma;
    out[base + 23] = m.foldKind;
    // bnb/p1 — stage-2 branch-and-bound data, read by the covered fold4
    // body's group skip alone (module doc, `slabCover`).
    out[base + 24] = m.bnbDir[0];
    out[base + 25] = m.bnbDir[1];
    out[base + 26] = m.bnbDir[2];
    out[base + 27] = m.bnbDir[3];
    out[base + 28] = m.invTNorm;
    out[base + 29] = m.invMSigmaMin;
    if (m.rootHidden === true) out[base + 30] = 1;
    // The 3D `fold` lane one dimension up — SAME three lengths, because
    // `SurfaceFoldRadii` is shared by the two oracles (two copies
    // of "what does an absent field mean" is how a 3D system and its 4D
    // lift start rendering different objects).
    out[base + 32] = m.foldRadii.minR;
    out[base + 33] = m.foldRadii.fixedR;
    out[base + 34] = m.foldRadii.wall;
    out[base + 35] = m.postSigmaMin;
    // The map's own POST-AFFINE inverse (the un-post stage, 4 rows +
    // translation at the struct's appended tail). IDENTITY/zero when the
    // map authors none — the kernel's unconditional apply is value-exact.
    if (m.postInvM !== null && m.postInvT !== null) {
      for (let i = 0; i < 16; i++) {
        out[base + 36 + i] = m.postInvM[i];
      }
      out[base + 52] = m.postInvT[0];
      out[base + 53] = m.postInvT[1];
      out[base + 54] = m.postInvT[2];
      out[base + 55] = m.postInvT[3];
    } else {
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    }
    if (options.stateBounds) {
      const sb = m.stateBoundCenter;
      const lane = base + SURFACE_GPU_MAP4_VEC4 * 4;
      out[lane] = sb === undefined ? 0 : sb[0];
      out[lane + 1] = sb === undefined ? 0 : sb[1];
      out[lane + 2] = sb === undefined ? 0 : sb[2];
      out[lane + 3] = sb === undefined ? 0 : sb[3];
      out[lane + 4] = m.stateBoundRadius ?? 0;
    }
  });
  if (schedule) {
    const scheduleMaps = de.schedule?.maps ?? [];
    scheduleMaps.forEach((raw, j) => {
      const m = raw;
      const base = (de.maps.length + j) * stride * 4;
      for (let i = 0; i < 16; i++) {
        out[base + i] = m.invM[i];
      }
      out[base + 16] = m.invT[0];
      out[base + 17] = m.invT[1];
      out[base + 18] = m.invT[2];
      out[base + 19] = m.invT[3];
      out[base + 20] = m.sigmaMin;
      out[base + 23] = 0;
      out[base + 32] = m.foldRadii?.minR ?? 0.5;
      out[base + 33] = m.foldRadii?.fixedR ?? 1;
      out[base + 34] = m.foldRadii?.wall ?? 1;
      out[base + 35] = 1;
      // B is affine-only by the document rule: its post stage stays
      // identity (the value-exact "no post" apply).
      out[base + 36] = 1;
      out[base + 36 + 5] = 1;
      out[base + 36 + 10] = 1;
      out[base + 36 + 15] = 1;
    });
  }
  de.condensation?.emitters.forEach((emitter, j) => {
    if (!condensation) return;
    const base = (de.maps.length + scheduleMapCount + j) * stride * 4;
    for (let i = 0; i < 16; i++) {
      out[base + i] = emitter.invM[i];
    }
    out[base + 16] = emitter.invT[0];
    out[base + 17] = emitter.invT[1];
    out[base + 18] = emitter.invT[2];
    out[base + 19] = emitter.invT[3];
    out[base + 20] = emitter.sigmaMin;
    out[base + 21] = emitter.shadeIndex;
    out[base + 22] = emitter.shadeIndex - de.maps.length;
    if (emitter.rootHidden === true) out[base + 30] = 1;
    out[base + 35] = 1;
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    out[base + 36] = 1;
    out[base + 36 + 5] = 1;
    out[base + 36 + 10] = 1;
    out[base + 36 + 15] = 1;
  });
  return out;
}

/** The GLSL tracer's shading uniforms — bound whole by mode "shade" and,
 * for the ray/dither inputs only (invProjView, tracePixelEps, dither), by
 * march "unproject". `invProjView` is column-major (THREE.Matrix4.elements
 * order), the exact matrix scene.ts uploads as uInvProjView. */
export interface SurfaceGpuShadeParams {
  lighting?: SurfaceLighting;
  lightingRuntime?: SurfaceLightingRuntime;
  lightingBackground?: boolean;
  invProjView: ArrayLike<number>; // 16 floats, column-major
  lightDir: Vec3; // unit, toward the light (uLightDir)
  ambient: number; // uAmbient
  bgTop: Vec3; // uBgTop
  bgBottom: Vec3; // uBgBottom
  colorSpeed: number; // uColorSpeed (hit-info per-level decay)
  /** TRACE-resolution cone slope: dither + normal h (uPixelEps analog) —
   * distinct from the pose's pixelEps, which is the ACCEPTANCE slope
   * (uAcceptPixelEps semantics). */
  tracePixelEps: number;
  /** 0 transform, 1 palette/trap, 2 height, 3 radius, 4 rings, 5 sheets. */
  colorSource: number;
  shadowSteps: number; // uShadowSteps (per tier)
  aoTaps: number; // uAoTaps (per tier)
  dither: boolean; // march-start hash dither (off for bench agreement)
  /** Whether a balloon shade kernel samples its independent LUT. Packed in
   * flags bit1; false/absent is explicit inherit and preserves the existing
   * base-colour path. Ignored by non-balloon kernels. */
  balloonPalette?: boolean;
  /** Fog tint color, packed at offset 128 (module doc): what
   * the shade entry's fog blends toward is mix(bg, fogTint,
   * fogTintStrength). Default [1, 1, 1] when omitted, matching the GLSL
   * tracers' uFogTint default; inert while fogTintStrength is 0. */
  fogTint?: Vec3;
  /** Fog tint strength, packed at offset 140 (module doc).
   * Default 0 — the identity, fog toward the pixel's own backdrop color
   * alone — when omitted, matching the GLSL tracers' uFogTintStrength
   * default; misses never read it. */
  fogTintStrength?: number;
  /**
   * Sub-pixel sample position, packed at offset 144 — where
   * inside pixel `(px, py)` this frame's ray is aimed. The DEFAULT
   * `[0.5, 0.5]` is the pixel centre, i.e. every ray derivation's former
   * literal, so an omitted jitter resolves the pre-supersampling kernel
   * value for value and every bench agreement leg is unmoved.
   *
   * Supersampling is N FRAMES at N offsets averaged by the host, not N
   * rays inside one frame: a frame's raster is bounded by the device's
   * own buffer limits, and multiplying the ray count would hit
   * that ceiling N times sooner for an image the compute path already
   * renders progressively. The march-start dither reads the jittered
   * coordinate too, so the samples do not share a `t` offset.
   */
  pixelJitter?: [number, number];
  /**
   * Environment-light strength, packed at offset 152 — the
   * former ShadeParams alignment pad, so {@link SURFACE_GPU_SHADE_BYTES}
   * is unchanged. How far the shade entry's AMBIENT term is tinted
   * toward the backdrop sampled along the shading normal, hue only
   * (`envTint` normalizes the sampled backdrop to its own max channel).
   * Default/absent 0 is the bit-exact pre-environment-light identity: the tint
   * resolves to `vec3f(1.0)` and `lit` reduces to the old scalar formula
   * replicated per component.
   */
  envStrength?: number;
  /**
   * The traced raster's pixel offset within the FULL image, packed at
   * offset 160 — `background-shape.ts`'s coordinate contract.
   * REQUIRED, not defaulted: there is no safe fallback, since an absent
   * offset would silently shift every non-full-frame trace's backdrop.
   * `[0, 0]` for an ordinary frame; `[0, bandBottom]` for a capture band.
   */
  bgOffset: [number, number];
  /**
   * The FULL image's pixel size, packed at offset 168 — the
   * divisor in `background-shape.ts`'s `imageUv`. REQUIRED: an absent
   * extent divides by zero (or, defaulted to 1, silently renders the
   * wrong shape) rather than failing loudly, and a caller mid-band-trace
   * is exactly the caller most likely to already have this value. Equal
   * to the raster's own size for an ordinary frame; the full image's size
   * for a capture band.
   */
  bgExtent: [number, number];
  /**
   * The shared background shape's normalized-image centre, packed at
   * offset 176 — `background-shape.ts`'s `BackgroundShapeSpec.
   * center`. REQUIRED, same precedent as `bgOffset`/`bgExtent`: unread by
   * `bgShape === 0` ("linear") but there is no universally-safe default
   * for a field whose meaning depends on a sibling field's value.
   */
  bgCenter: [number, number];
  /**
   * The shared background shape's per-axis scale, packed at
   * offset 184 — `background-shape.ts`'s `backgroundRadialScale` of
   * whatever full image `bgExtent` names. REQUIRED for the same reason as
   * `bgCenter`; unread by `bgShape === 0`.
   */
  bgScale: [number, number];
  /**
   * The shared background shape's numeric kind, packed at
   * offset 192 — `background-shape.ts`'s `backgroundShapeCode` (0 =
   * "linear", 1 = "radial"). REQUIRED, no safe default: an absent shape
   * is not "linear" by convention here the way an absent `envStrength` is
   * 0 — the host always knows which shape it resolved.
   */
  bgShape: number;
  /** The balloon echo's tint colour, packed at offset 208
   * (module doc): what a SHELL hit's base albedo mixes toward, before
   * lighting. Default `[0, 0, 0]` when omitted — the document's own
   * `DEFAULT_BALLOON_TINT`, black, which makes the strength slider alone
   * a dimmer (`mix(base, black, s)` is `base * (1 - s)`); inert while
   * balloonTintStrength is 0, and read by no kernel compiled without a
   * balloon. */
  balloonTint?: Vec3;
  /** The balloon echo's tint strength, 0..1, packed at offset
   * 220 (module doc). Default 0 when omitted — the identity, `mix(x, y,
   * 0)` = x, so an unset pair renders the pre-tint frame byte for
   * byte. It is gated per-ray by the union argmin's `hi.shell`, so a
   * FRACTAL-term hit is untouched at any strength. */
  balloonTintStrength?: number;
  /** The pattern calibration quartet `(ringsLow, ringsInvSpan,
   * sheetsLow, sheetsInvSpan)`, packed at offset 224 — the pattern arm's
   * native-carrier clamp (GLSL `uPatternCalibration` order). Present
   * EXACTLY when the shade kernel was generated with the pattern gate:
   * the buffer becomes {@link SURFACE_GPU_SHADE_PATTERN_BYTES} bytes and
   * the host binds it to both pipelines of the patterned session. Absent —
   * every caller predating the pattern bead — keeps the 224-byte buffer
   * byte for byte. */
  patternCalibration?: [number, number, number, number];
  /**
   * The optical transport's replay-pass word, packed as a vec4f at the
   * offset the calibration quartet would take — 240 under pattern+optics,
   * 224 under optics alone (`SURFACE_GPU_SHADE_OPTICS_BYTES` doc). Present
   * EXACTLY when the shade kernel was generated with the optics gate.
   * `[0]` is the replay-pass index; `[1..3]` are reserved and packed 0.
   * Refuses to combine with the lighting tail (the codegen refuses that
   * pair too — both own the hit path's output). Absent — every caller
   * predating the transport — keeps the buffer byte for byte.
   */
  transport?: [number, number];
  /**
   * The curved solid's canonical-pose word, packed into the transport
   * member's first reserved slot (`transport.z`) — `shade.transport.z` is
   * exactly what the 4D closed-solid field's fast gate reads, so the flag
   * is live per pass with the replay-pass word it rides. Present ONLY
   * with `transport` (the member is the flag's only carrier); a 4D
   * closed-solid kernel emitted without the fast body never reads the
   * word, so packing it there is harmless and 0 is the byte-identical
   * default.
   */
  transportCanonical?: boolean;
  /**
   * The pentagrid floor's 32-float wire (`packFloorPentagridUniforms`'s
   * output, the spec's once-per-build `pentagridWire`), packed as the
   * shade struct's `floorPentagrid` tail — EIGHT vec4f appended LAST in
   * the conditional chain, so no earlier member's offset ever moves.
   * Present EXACTLY when the shade kernel was generated with the
   * `floorPattern` gate (the codegen throws for a shade struct without the
   * kernel to read it). Absent — every caller predating the floor pattern
   * — keeps the buffer byte for byte.
   */
  floorPentagrid?: Float32Array;
}

/** Pack the ShadeParams uniform (march "unproject" + mode "shade";
 * layout contract in the module doc). flags bit0 is dither and bit1 enables
 * the independent balloon LUT. A present
 * `patternCalibration` grows the buffer to
 * {@link SURFACE_GPU_SHADE_PATTERN_BYTES} with the quartet at 224;
 * absent, the 224-byte buffer is byte for byte what it was. A present
 * `floorPentagrid` appends the pentagrid tail LAST — after whatever
 * conditional members precede it — the struct's own conditional order. */
export function packSurfaceGpuShade(shade: SurfaceGpuShadeParams): ArrayBuffer {
  const calibration = shade.patternCalibration;
  const transport = shade.transport;
  const floor = shade.floorPentagrid;
  if (floor !== undefined && floor.length !== PENTAGRID_UNIFORM_FLOATS) {
    throw new RangeError(
      `packSurfaceGpuShade: the floor pentagrid wire needs exactly ${PENTAGRID_UNIFORM_FLOATS} floats, got ${String(floor.length)}`,
    );
  }
  if (transport && shade.lighting) {
    throw new Error(
      "packSurfaceGpuShade: the optical transport member cannot combine with the lighting tail",
    );
  }
  const conditionalBytes = (calibration ? 16 : 0) + (transport ? 16 : 0);
  const buf = new ArrayBuffer(
    (shade.lighting
      ? SURFACE_GPU_SHADE_LIGHTING_BYTES
      : 224 + conditionalBytes) +
      (floor ? SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES : 0),
  );
  const view = new DataView(buf);
  for (let k = 0; k < 16; k++) {
    view.setFloat32(k * 4, shade.invProjView[k], true);
  }
  writeVec3(view, 64, shade.lightDir);
  view.setFloat32(76, shade.ambient, true);
  writeVec3(view, 80, shade.bgTop);
  view.setFloat32(92, shade.colorSpeed, true);
  writeVec3(view, 96, shade.bgBottom);
  view.setFloat32(108, shade.tracePixelEps, true);
  view.setUint32(112, shade.colorSource, true);
  view.setUint32(116, shade.shadowSteps, true);
  view.setUint32(120, shade.aoTaps, true);
  view.setUint32(
    124,
    (shade.dither ? 1 : 0) |
      (shade.balloonPalette ? 2 : 0) |
      (shade.lighting && shade.lightingBackground ? 4 : 0),
    true,
  );
  writeVec3(view, 128, shade.fogTint ?? [1, 1, 1]);
  view.setFloat32(140, shade.fogTintStrength ?? 0, true);
  const jitter = shade.pixelJitter ?? [0.5, 0.5];
  view.setFloat32(144, jitter[0], true);
  view.setFloat32(148, jitter[1], true);
  view.setFloat32(152, shade.envStrength ?? 0, true);
  view.setFloat32(160, shade.bgOffset[0], true);
  view.setFloat32(164, shade.bgOffset[1], true);
  view.setFloat32(168, shade.bgExtent[0], true);
  view.setFloat32(172, shade.bgExtent[1], true);
  view.setFloat32(176, shade.bgCenter[0], true);
  view.setFloat32(180, shade.bgCenter[1], true);
  view.setFloat32(184, shade.bgScale[0], true);
  view.setFloat32(188, shade.bgScale[1], true);
  view.setUint32(192, shade.bgShape, true);
  // The balloon echo's tint pair, at the next 16-aligned offset
  // past bgShape's 196 tail (a vec3f cannot sit in that pad). Defaults —
  // black at zero strength — are the identity the mix reduces to, so a
  // host that never heard of the tint packs the pre-tint uniform.
  writeVec3(view, 208, shade.balloonTint ?? [0, 0, 0]);
  view.setFloat32(220, shade.balloonTintStrength ?? 0, true);
  // The pattern calibration quartet at the frozen 224 — present exactly
  // when the kernel was generated with the pattern gate (the struct's own
  // conditional member), growing the buffer to 240.
  if (calibration) {
    view.setFloat32(224, calibration[0], true);
    view.setFloat32(228, calibration[1], true);
    view.setFloat32(232, calibration[2], true);
    view.setFloat32(236, calibration[3], true);
  }
  // The optical transport's replay-pass word, at the next 16-aligned
  // offset after whatever conditional members precede it (240 under
  // pattern, 224 without) — the struct's own conditional order.
  if (transport) {
    const transportOffset = 224 + (calibration ? 16 : 0);
    view.setFloat32(transportOffset, transport[0], true);
    view.setFloat32(transportOffset + 4, transport[1], true);
    view.setFloat32(
      transportOffset + 8,
      shade.transportCanonical ? 1 : 0,
      true,
    );
    view.setFloat32(transportOffset + 12, 0, true);
  }
  if (shade.lighting) {
    new Float32Array(buf, SURFACE_GPU_SHADE_PATTERN_BYTES).set(
      surfaceLightingLanes(shade.lighting, shade.lightingRuntime),
    );
  }
  // The pentagrid floor's wire, appended LAST — after whatever conditional
  // members precede it (the transport word, or the lighting tail), so no
  // earlier member's offset ever moves.
  if (floor) {
    const floorOffset = shade.lighting
      ? SURFACE_GPU_SHADE_LIGHTING_BYTES
      : 224 + conditionalBytes;
    new Float32Array(buf, floorOffset, PENTAGRID_UNIFORM_FLOATS).set(floor);
  }
  return buf;
}

/** Per-map shading storage for mode "shade": one vec4f per map slot,
 * (color.r, color.g, color.b, trapIndex) — uMapColor + the uFoldParams .w
 * trap component, which GpuMap does not carry. Pads to one zero stride
 * when empty, like packSurfaceGpuMaps.
 *
 * `materials` — present exactly when the kernel was generated with finish OR
 * pattern true — grows the stride to THREE vec4f per slot: the vec4 above
 * unchanged at `[0]`, then the slot's two lanes in `surfaceMaterialLanes`'
 * order — `[1]` = (specular, shininess, metalness, reflect), `[2]` =
 * (transmit, reflectionTint, patternConfig, scale). Absent — every caller
 * predating the material wire — returns the 1-vec4-stride buffer byte for
 * byte. Empty colors
 * still pad one zero stride (12 floats here); the shader's slot clamp
 * keeps reads inside real slots, so zero-filled padding is safe. Throws
 * `RangeError` when `materials` is present but does not cover every color
 * slot — a caller bug, like the module's other pack throws. */
export function packSurfaceGpuShadeMaps(
  colors: Vec3[],
  trapIndices: number[],
  materials?: readonly ResolvedSurfaceMaterial[],
): Float32Array {
  if (!materials) {
    const out = new Float32Array(Math.max(colors.length, 1) * 4);
    colors.forEach((c, j) => {
      out[j * 4 + 0] = c[0];
      out[j * 4 + 1] = c[1];
      out[j * 4 + 2] = c[2];
      out[j * 4 + 3] = trapIndices[j] ?? 0;
    });
    return out;
  }
  if (materials.length !== colors.length) {
    throw new RangeError(
      `surface-de-gpu: ${materials.length} materials for ${colors.length} ` +
        "map colors — a material list must cover every slot",
    );
  }
  const out = new Float32Array(Math.max(colors.length, 1) * 12);
  colors.forEach((c, j) => {
    out[j * 12 + 0] = c[0];
    out[j * 12 + 1] = c[1];
    out[j * 12 + 2] = c[2];
    out[j * 12 + 3] = trapIndices[j] ?? 0;
    const lanes = surfaceMaterialLanes(materials[j]);
    out.set(lanes.a, j * 12 + 4);
    out.set(lanes.b, j * 12 + 8);
  });
  return out;
}

/**
 * The optical transport storage for mode "shade": ONE vec4f pair per map
 * slot, laid out by `surface-material-wire.ts`'s
 * `surfaceMaterialOpticsLanes` — `[i*2]` = (ior, radius, absorption.r,
 * absorption.g), `[i*2+1]` = (absorption.b, distortion, reserved,
 * reserved). A slot that resolves no optics packs the zero lanes — ior 0
 * is the kernel's per-hit route-around (transportRays skips the hit and
 * shadeRays owns the pixel), which is what makes per-transform MIXED
 * opaque/transmissive wires the supported shape. Pads to zero strides
 * when no slot resolves optics (the classic route's exact bytes); the
 * buffer's length is always the slot count's, so a kernel indexing any
 * real slot stays in bounds.
 */
export function packSurfaceGpuOpticsMaps(
  materials: readonly ResolvedSurfaceMaterial[],
): Float32Array {
  if (materials.length === 0) {
    return new Float32Array(8);
  }
  // MIXED WIRES PACK: a slot that resolves no optics pads the zero lanes,
  // and ior 0 is exactly the kernel's per-hit route-around
  // (transportRays skips a hit whose slot's lanes read ior <= 0 and hands
  // the pixel back to shadeRays) — per-transform mixed
  // opaque/transmissive materials are the wire's supported shape, not a
  // caller bug. The uniformity throw this loop used to raise predates the
  // per-hit routing being reachable and made every mixed document a
  // failed session build.
  const out = new Float32Array(materials.length * 8);
  materials.forEach((material, j) => {
    const lanes = surfaceMaterialOpticsLanes(material);
    if (!lanes) {
      return;
    }
    out.set(lanes[0], j * 8);
    out.set(lanes[1], j * 8 + 4);
  });
  return out;
}

/**
 * `variations.ts`'s `triplexPow8` in WGSL — ONE definition for the two
 * FORWARD cores that need it. It was the bulb core's private
 * text until an escape-time chain LINK could be a triplex power
 * (`ESCAPE_LINK_BULB`), and two copies of the map both cores' oracles
 * share is exactly the drift `renameToProbe` and the shared descent
 * prologue exist to prevent.
 *
 * Emitted for `core: "bulb"` and `core: "escape"` and for nothing else, so
 * every affine/fold kernel's source stays byte-identical. An escape kernel
 * whose chain holds no power link still emits it — dead code the compiler
 * drops, and DELIBERATELY not narrowed: the source is memoized on the
 * codegen config alone, so a maps-dependent term in the text would key
 * two different kernels to one cache entry. Do not "fix" it by reading
 * the link list here.
 */
const bulbPow8Text = /* wgsl */ `// variations.ts's triplexPow8, the White/Nylander 8th power in its
// trig-free form: Chebyshev T8/U7 for the polar angle, three complex
// squarings (de Moivre) for the azimuth. The power is BAKED IN — triplex
// multiplication is not associative, so p^8 is not ((p^2)^2)^2 and every
// power needs its own closed form (bulb-de.ts's BULB_POWER doc). r2 is
// passed in because every caller already has it.
fn bulbPow8(y: vec3f, r2: f32) -> vec3f {
  let a = y.x * y.x + y.y * y.y;
  let z2 = y.z * y.z;
  let r4 = r2 * r2;
  let vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 + 160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
  let s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 + 80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
  let rho = sqrt(a);
  var inv = 0.0;
  if (rho > 0.0) {
    inv = 1.0 / rho;
  }
  let u1 = y.x * inv;
  let v1 = y.y * inv;
  let u2 = u1 * u1 - v1 * v1;
  let v2 = 2.0 * u1 * v1;
  let u4 = u2 * u2 - v2 * v2;
  let v4 = 2.0 * u2 * v2;
  let u8 = u4 * u4 - v4 * v4;
  let v8 = 2.0 * u4 * v4;
  return vec3f(rho * s * u8, rho * s * v8, vz);
}`;

/**
 * Generate the WGSL source for one kernel configuration. The descent body
 * is `descendFold`'s refine=false path term for term (surface-de.ts) in
 * the GLSL mirror's f32 formulation (surface-material.ts `#if
 * SURFACE_FOLDS`): same enumeration order, same prunes, same unsorted
 * frontier with tracked-worst rescan, same early exits — so the CPU
 * estimator, the GLSL tracer and this kernel stay in lockstep term for
 * term, and any disagreement the bench finds is a bug, not a design gap.
 */
/** A finite number as a WGSL float literal — `shapes.ts`'s `lit` rule
 * (String round-trips f64 exactly; a bare integer gains `.0` so the token
 * reads as a float). Used for the trap's baked normalizer. */
function wgslFloatLit(x: number): string {
  if (!Number.isFinite(x)) {
    throw new Error(`surface-de-gpu: non-finite baked constant (${x})`);
  }
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/**
 * One binding and one manual-trilinear sampler for the active mesh SDF atlas.
 * Shape bodies emitted by `shapeSdfSource` call `shapeMeshSdf` with the stable
 * CATALOG index, while each active entry's z offset addresses its compact
 * slab. Keeping the resource declaration here means a shader containing
 * several trap/condensation shapes still declares the texture exactly once.
 * `textureLoad` is deliberate: R32F is not guaranteed filterable, and the CPU
 * oracle's conservative proof is over these exact eight node loads.
 */
export function surfaceMeshSdfWgslSource(
  activeIds: readonly MeshAssetId[],
): string {
  const atlas = activeMeshSdfAtlas(activeIds);
  const bodies = atlas.entries
    .map((entry) => {
      const n = entry.resolution;
      const hi = n - 1;
      const fn = `shapeMeshSdf${entry.shaderIndex}`;
      return /* wgsl */ `fn ${fn}(p: vec3f) -> f32 {
  let lo = vec3f(${wgslFloatLit(entry.min[0])}, ${wgslFloatLit(entry.min[1])}, ${wgslFloatLit(entry.min[2])});
  let hi = vec3f(${wgslFloatLit(entry.max[0])}, ${wgslFloatLit(entry.max[1])}, ${wgslFloatLit(entry.max[2])});
  let g = clamp((p - lo) / ${wgslFloatLit(entry.cellSize)}, vec3f(0.0), vec3f(${hi}.0));
  let i0 = vec3i(floor(g));
  let i1 = min(i0 + vec3i(1), vec3i(${hi}));
  let f = fract(g);
  let z0 = ${entry.zOffset} + i0.z;
  let z1 = ${entry.zOffset} + i1.z;
  let x00 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i0.y, z0), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i0.y, z0), 0).x,
    f.x,
  );
  let x10 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i1.y, z0), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i1.y, z0), 0).x,
    f.x,
  );
  let x01 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i0.y, z1), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i0.y, z1), 0).x,
    f.x,
  );
  let x11 = mix(
    textureLoad(shapeMeshSdfTex, vec3i(i0.x, i1.y, z1), 0).x,
    textureLoad(shapeMeshSdfTex, vec3i(i1.x, i1.y, z1), 0).x,
    f.x,
  );
  let interpolated = mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
  let outside = max(max(lo - p, p - hi), vec3f(0.0));
  let boxDistance = length(outside);
  if (boxDistance > 0.0) {
    return max(interpolated, boxDistance);
  }
  return interpolated;
}`;
    })
    .join("\n\n");
  const choices = atlas.entries
    .map(
      (entry) => `    case ${entry.shaderIndex}u: {
      return shapeMeshSdf${entry.shaderIndex}(p);
    }`,
    )
    .join("\n");
  return /* wgsl */ `@group(0) @binding(11) var shapeMeshSdfTex: texture_3d<f32>;

${bodies}

fn shapeMeshSdf(meshIndex: u32, p: vec3f) -> f32 {
  switch meshIndex {
${choices}
    default: {
      return 1e30;
    }
  }
}
`;
}

/**
 * The `ShadeParams` uniform struct and its binding-4 declaration — ONE text
 * shared by march "unproject", shade and the frame seed
 * ({@link surfaceComputeSeedWgsl}). `patternMember` appends the shade-only
 * members after the frozen 224-byte base (the pattern calibration quartet
 * and the lighting lanes); every other caller passes `""`.
 */
function shadeParamsWgsl(patternMember: string): string {
  return `

struct ShadeParams {
  invProjView: mat4x4f,
  lightDir: vec3f,
  ambient: f32,
  bgTop: vec3f,
  colorSpeed: f32,
  bgBottom: vec3f,
  tracePixelEps: f32,
  colorSource: u32,
  shadowSteps: u32,
  aoTaps: u32,
  flags: u32,
  fogTint: vec3f,
  fogTintStrength: f32,
  pixelJitter: vec2f,
  envStrength: f32,
  bgOffset: vec2f,
  bgExtent: vec2f,
  bgCenter: vec2f,
  bgScale: vec2f,
  bgShape: u32,
  // The balloon echo's tint pair, declared UNCONDITIONALLY — a
  // uniform struct is one layout across every kernel, and only a balloon
  // shade entry reads it. WGSL lands the vec3f at 208 (AlignOf 16 past
  // bgShape's 196), the f32 at 220, closing the struct at 224.
  balloonTint: vec3f,
  balloonTintStrength: f32,${patternMember}
}

@group(0) @binding(4) var<uniform> shade: ShadeParams;`;
}

/** The layer sidecar's packer (module doc, binding 9), shared by the shade
 * entry and the frame seed. Reads `shade.fogTintStrength`. */
const PACK_SURFACE_LAYER_WGSL = `fn packSurfaceLayer(coverage: f32, fog: f32, coc: f32) -> u32 {
  let beta = 1.0 - coverage +
    coverage * fog * (1.0 - shade.fogTintStrength);
  return pack4x8unorm(vec4f(coverage, fog, beta, coc));
}`;

/** A pixel's FULL-IMAGE coordinate and normalized image uv —
 * `background-shape.ts`'s coordinate contract, reading `px`/`py` and
 * `shade.bgOffset`/`bgExtent`. `pixelName` is the local the caller keeps
 * for its own ray derivation. */
function backdropImageUvWgsl(pixelName: string): string {
  return `  let ${pixelName} = vec2f(f32(px), f32(py)) + shade.bgOffset;
  let imageUv = (${pixelName} + vec2f(0.5)) / shade.bgExtent;`;
}

/** The backdrop gradient at `imageUv` — the unlit miss colour's expression. */
const BACKDROP_GRADIENT_WGSL =
  "mix(shade.bgBottom, shade.bgTop, backgroundShapeT(imageUv))";

/** The lit arm's authored-image override of `bg` (flags bit 2): top-origin
 * image rows, sampled at the same full-image uv. */
const BACKDROP_IMAGE_WGSL = `  if ((shade.flags & 4u) != 0u) {
    bg = textureSampleLevel(cinematicBackgroundTex, lutSamp,
      vec2f(imageUv.x, 1.0 - imageUv.y), 0.0).rgb;
  }`;

/** Workgroup edge of the frame seed's 2D dispatch: 16 x 16 = 256
 * invocations, WebGPU's spec-minimum `maxComputeInvocationsPerWorkgroup`. */
export const SURFACE_GPU_SEED_WORKGROUP_SIZE = 16;

/** The frame seed's own uniform: `(width, height, originX, originY)`, u32. */
export const SURFACE_GPU_SEED_PARAMS_BYTES = 16;

/** Pack {@link surfaceComputeSeedWgsl}'s `SeedParams`: the whole frame's
 * raster, and the pixel this dispatch's workgroup (0, 0) starts at. */
export function packSurfaceGpuSeed(
  width: number,
  height: number,
  originX = 0,
  originY = 0,
): ArrayBuffer {
  const buf = new ArrayBuffer(SURFACE_GPU_SEED_PARAMS_BYTES);
  new Uint32Array(buf).set([width, height, originX, originY]);
  return buf;
}

/** The floor shadow march's inline tetrahedron-tap normal, verbatim (the
 * exact-normal arm swaps each of its four copies for one call). */
const SHADOW_TAP_NORMAL_WGSL = `        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
`;

/** Replace every occurrence of `find`, which must occur exactly `count`
 * times — a generator-time splice that fails loudly if the text drifts. */
function replaceExactly(
  source: string,
  find: string,
  replacement: string,
  count: number,
): string {
  const parts = source.split(find);
  if (parts.length - 1 !== count)
    throw new Error(
      `surface-de-gpu: expected ${count} copies of a spliced block, found ${parts.length - 1}`,
    );
  return parts.join(replacement);
}

/** The exact-normal arm's displayed-space normal: the estimator's folded
 * normal at the displayed point, pulled back through the 4D lift's linear
 * part (the rows of its inverse rotor, transposed) in the 4D cores. */
function siExactNormalWgsl(core4: boolean): string {
  return core4
    ? `

// The exact Möbius normal in the displayed slice: the 4D normal at the
// lifted point pulled back through the lift (component j is the 4D normal
// against column j of the lift's linear part). Zero where it has none.
fn transportSolidExactNormal(p: vec3f) -> vec3f {
  let g = siExactNormal(liftSphereInv4(p));
  return g.x * params.rotorInvR0.xyz + g.y * params.rotorInvR1.xyz +
    g.z * params.rotorInvR2.xyz + g.w * params.rotorInvR3.xyz;
}`
    : `

// The exact Möbius normal at the displayed point. Zero where it has none.
fn transportSolidExactNormal(p: vec3f) -> vec3f {
  return siExactNormal(p);
}`;
}

/**
 * How many pieces the FLOOR's shadow and contact taps cover a nonlinear slab
 * with. A floor point has no hit and so no winning sample, and the whole
 * segment as one piece fattens the shadow by the slab's half-extent in every
 * direction. Four pieces are within a soft edge of all sixteen on the
 * measured scenes (docs/surface-slice-thickness.md).
 */
export const SLAB_FLOOR_COVER_PIECES = 4;

/**
 * THE FRAME SEED: a standalone compute module, entry `seedFrame`, that
 * writes a compute frame's three per-ray starting values ON THE DEVICE —
 * the ray state `(-1, ACTIVE, 0, 0)` (march not started), the layer
 * sidecar `packSurfaceLayer(0, 0, 1)` (uncovered, unfogged, beta 1, far
 * CoC: bytes 0,0,255,255) and the colour reference as the pixel's own
 * backdrop.
 *
 * WHY IT EXISTS. The host used to stage those three buffers through
 * `queue.writeBuffer` once per frame and supersample pass — 24 B/ray unlit,
 * 36 B/ray lit, megabytes at any real raster — and that staging VOLUME is
 * what exhausts Firefox's WebGPU device (`docs/surface-compute-renderer.md`,
 * "It is a VOLUME, not a count"). A dispatch stages only its 16-byte
 * `SeedParams`. A one-time `mappedAtCreation`/`writeBuffer` upload of a
 * same-size seed buffer is NOT an alternative: wgpu stages that too, and a
 * single 32 MB staging dies on its own.
 *
 * WHAT IT CAN CHANGE: nothing in a completed frame. The shade entry
 * overwrites colour and layer for every TERMINAL ray, so the colour seed is
 * only ever visible on rays still ACTIVE at a budget cut and in mid-frame
 * progressive presents.
 *
 * SHARED TEXT, NOT RESTATED. The `ShadeParams` struct and binding — the
 * seed binds the session's own shade uniform, whose base struct is enough
 * (a struct declared shorter than its buffer is valid, and `flags` bit 2,
 * the lighting image, lives in the base) — the full-image coordinate lines,
 * `backgroundShapeT`, the gradient expression, `packSurfaceLayer` and, lit,
 * the image override are the shade entry's own emitted text. Unlit colour
 * is therefore the shade entry's MISS write exactly; lit colour is
 * `pow(clamp(bg, 0, 1), 2.2)` with w = 0 (the visibility-diagnostic lane,
 * not alpha), the lit miss's `bgLinear` for every in-range backdrop.
 *
 * Bindings reuse the shade kernel's numbers for every resource the two
 * share — 3 states, 4 shade, 6 colorOut, 9 layerOut, and lit 8 lutSamp and
 * 12 cinematicBackgroundTex — while 0, the params slot everywhere else,
 * carries `SeedParams`. `originX`/`originY` let a host split a raster past
 * `maxComputeWorkgroupsPerDimension` workgroups a side into tiles.
 */
export function surfaceComputeSeedWgsl({
  lighting,
  optics = false,
}: {
  lighting: boolean;
  /** The optical transport's per-frame reset: the seed zeroes BOTH record
   * words per ray (binding 14, the shade kernel's own number), so a fresh
   * frame starts every pixel pending with no stale radiance from the
   * previous frame. Absent — every caller predating the transport —
   * leaves the module byte for byte. */
  optics?: boolean;
}): string {
  const edge = SURFACE_GPU_SEED_WORKGROUP_SIZE;
  const colorWrite = lighting
    ? `  var bg = ${BACKDROP_GRADIENT_WGSL};
${BACKDROP_IMAGE_WGSL}
  colorOut[ray] = vec4f(pow(clamp(bg, vec3f(0.0), vec3f(1.0)), vec3f(2.2)), 0.0);`
    : `  let bg = ${BACKDROP_GRADIENT_WGSL};
  colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));`;
  return `
struct SeedParams {
  width: u32,
  height: u32,
  originX: u32,
  originY: u32,
}

@group(0) @binding(0) var<uniform> seed: SeedParams;
@group(0) @binding(3) var<storage, read_write> states: array<vec4f>;${shadeParamsWgsl("")}
@group(0) @binding(6) var<storage, read_write> colorOut: array<${lighting ? "vec4f" : "u32"}>;
@group(0) @binding(9) var<storage, read_write> layerOut: array<u32>;${
    optics
      ? `
@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;`
      : ""
  }${
    lighting
      ? `
@group(0) @binding(8) var lutSamp: sampler;
@group(0) @binding(12) var cinematicBackgroundTex: texture_2d<f32>;`
      : ""
  }

${backgroundShapeSource(BACKGROUND_SHAPE_WGSL)}
${PACK_SURFACE_LAYER_WGSL}

@compute @workgroup_size(${edge}, ${edge})
fn seedFrame(@builtin(global_invocation_id) gid: vec3u) {
  let px = gid.x + seed.originX;
  let py = gid.y + seed.originY;
  if (px >= seed.width || py >= seed.height) {
    return;
  }
  let ray = py * seed.width + px;
  states[ray] = vec4f(-1.0, ${SURFACE_GPU_RAY_ACTIVE}.0, 0.0, 0.0);
  layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
${backdropImageUvWgsl("full")}
${colorWrite}${
    optics
      ? `  transportState[ray * 2u] = vec4f(0.0);
  transportState[ray * 2u + 1u] = vec4f(0.0);`
      : ""
  }
}
`;
}

export function surfaceDeKernelWgsl(opts: SurfaceGpuKernelOptions): string {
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
    core === "finite4" ||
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
  // The FINITE-SOLID cores: neither a descent nor a forward orbit — the
  // primary and optical boundaries use the exact DDA; shading probes use
  // the certified box-union hybrid DE. Bindingless like "bulb"; the
  // construction rides the params tail (grid) or bakes into the source
  // (the general word tree — the maps ride the source the way the tiling
  // clip's roots do, so the params wire stays byte-identical).
  const finiteCore = core === "finite" || core === "finite4";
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
  const finiteGeneral = finiteCore ? (opts.finiteSolid?.general ?? null) : null;
  const finiteLevel = finiteCore ? opts.finiteSolid?.level : undefined;
  if (finiteCore) {
    const level = finiteLevel;
    // The band is the construction's own: the shaped grid's 0..2, the
    // general word tree's 0..4 (the four-slot anchor word).
    const maxLevel = finiteGeneral
      ? FINITE_SOLID_GENERAL_MAX_LEVEL
      : FINITE_SOLID_MAX_LEVEL;
    if (
      level === undefined ||
      !Number.isInteger(level) ||
      level < 0 ||
      level > maxLevel
    ) {
      throw new RangeError(
        `surface-de-gpu: the ${core} core needs an authored level 0..${maxLevel}`,
      );
    }
    if (finiteGeneral) {
      const g = finiteGeneral;
      const mapCount = g.mapMatrix.length;
      if (
        !Number.isInteger(mapCount) ||
        mapCount < 1 ||
        mapCount > FINITE_SOLID_GENERAL_MAX_MAPS ||
        g.mapOffset.length !== mapCount
      ) {
        throw new RangeError(
          `surface-de-gpu: the ${core} core's general construction carries 1..${FINITE_SOLID_GENERAL_MAX_MAPS} maps; this wire has ${String(mapCount)}`,
        );
      }
      const finiteVec = (v: readonly number[], length: number): boolean =>
        v.length === length && v.every(Number.isFinite);
      if (
        !g.mapMatrix.every((m) => finiteVec(m, 16)) ||
        !g.mapOffset.every((t) => finiteVec(t, 4)) ||
        (g.rootKind !== "hull" && g.rootKind !== "box") ||
        g.rootVertices.length !==
          (g.rootKind === "box" ? (core4 ? 16 : 8) : core4 ? 5 : 4) ||
        !g.rootVertices.every((v) => finiteVec(v, 4)) ||
        g.levelBoxes.length !== level + 1 ||
        !g.levelBoxes.every(
          (box) => finiteVec(box.min, 4) && finiteVec(box.max, 4),
        )
      ) {
        throw new RangeError(
          `surface-de-gpu: the ${core} core's general construction carries a non-finite map, root vertex or level box, or a root/level-box count that does not match the dimension and level`,
        );
      }
    }
    const refusals: [boolean, string][] = [
      [
        !!opts.lens,
        "a final-transform lens (the admission composes only an untouched identity lens)",
      ],
      [
        !!opts.balloon,
        "balloon (an inverted cell decomposition is unmeasured for the echo's clearance and far-cap rules)",
      ],
      [
        (opts.tiling ?? null) !== null,
        "space tiling (the mirrored cells are not the document's construction)",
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
        "condensation, a hybrid schedule or xaos (the admission requires the bare third-contraction maps)",
      ],
      [
        !!opts.pattern,
        "pattern (not in the first cut: the cells carry no source4 convention)",
      ],
      [
        !!opts.slabCover,
        "a slab cover (the DDA has no segment form and the display DE has no cover)",
      ],
    ];
    for (const [refused, what] of refusals) {
      if (refused) {
        throw new Error(`surface-de-gpu: the ${core} core refuses ${what}`);
      }
    }
  }
  // THE COMPOSITE (option doc): the shipped affine/affine4 refined descent,
  // extracted from its own generated kernel and renamed onto the finite
  // struct's opaque-descent block, so no descent text is restated here.
  const finiteCompositeWire = finiteCore
    ? (opts.finiteSolid?.composite ?? null)
    : null;
  let finiteComposite: FiniteCompositeDescent | null = null;
  if (finiteCompositeWire) {
    if (
      !finiteGeneral ||
      finiteGeneral.glassOnly !== true ||
      finiteGeneral.media === undefined
    ) {
      throw new Error(
        "surface-de-gpu: the composite needs a glass-only general wire with media (its glass cells are the glass maps' subtrees alone)",
      );
    }
    finiteComposite = finiteCompositeDescentSource(
      core4 ? 4 : 3,
      surfaceDeKernelWgsl({
        mode: "shade",
        core: core4 ? "affine4" : "affine",
        width: 4,
        workgroupSize,
        sharedFrontier: false,
        bnbStage2: false,
        ...(core4 ? { slabExt: false } : {}),
      }),
      mode === "shade",
    );
    validateFiniteCompositeWire(
      core4 ? 4 : 3,
      finiteCompositeWire,
      finiteGeneral.mapMatrix.length,
      finiteGeneral.media,
      finiteComposite.mapVec4s,
    );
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
    (!forward && !finiteCore && !mengerCore) ||
    core === "escape" ||
    core === "escape4";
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
    ...(shapeTrap && (mode === "shade" || shapeTrapGeometry)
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
  // The closed-solid backend gate (option doc): the signed query over the
  // condensation union, with every composition the base field cannot
  // follow refused loudly — those sessions keep the estimator query and
  // its disclosed vacuous-optics state rather than traversing a solid the
  // displayed object no longer is.
  const opticsBackend =
    optics && opts.opticsBackend === "closedSolid"
      ? "closedSolid"
      : optics && opts.opticsBackend === "finiteSolid"
        ? "finiteSolid"
        : optics && opts.opticsBackend === "sphereInversion"
          ? "sphereInversion"
          : "estimator";
  if (
    opticsBackend === "sphereInversion" &&
    core !== "sphereInv" &&
    core !== "sphereInv4"
  ) {
    throw new Error(
      "surface-de-gpu: the sphere-inversion transport backend needs the sphere-inversion cores — the displayed set IS the optical solid",
    );
  }
  if (opticsBackend === "finiteSolid") {
    if (core !== "finite" && core !== "finite4") {
      throw new Error(
        "surface-de-gpu: the finite-solid transport backend needs the finite cores — the displayed cells ARE the optical solid",
      );
    }
    const level = opts.finiteSolid?.level;
    const maxLevel = opts.finiteSolid?.general
      ? FINITE_SOLID_GENERAL_MAX_LEVEL
      : FINITE_SOLID_MAX_LEVEL;
    if (
      level === undefined ||
      !Number.isInteger(level) ||
      level < 0 ||
      level > maxLevel
    ) {
      throw new RangeError(
        `surface-de-gpu: the finite-solid backend needs an authored level 0..${maxLevel}`,
      );
    }
  }
  if (opticsBackend === "closedSolid") {
    if (!condensationShapes) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend needs condensation emitters — the signed field IS their union",
      );
    }
    if (chaos) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot follow graph-directed selection",
      );
    }
    if (rootHidden) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot hide a map — the signed field is the union of every emitter",
      );
    }
    if (schedule) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot follow a hybrid schedule — the B prefix moves the union the field describes",
      );
    }
    if (lens) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot follow the fold-final lens",
      );
    }
    if (tiling) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot follow tiling",
      );
    }
    if (balloon) {
      throw new Error(
        "surface-de-gpu: the closed-solid transport backend cannot follow the balloon echo",
      );
    }
  }
  // THE MESH EMITTER'S DECLARED-RESOLUTION TREATMENT (the transport
  // contract's closed-solid section): the mesh lattice's interior is not a
  // certified stepping bound — nodes within a cell radius of the surface
  // store the blanket -2r, so |field| overstates the interior clearance
  // and the field's sign is the true mesh's only up to the lattice's own
  // resolution. The declared treatment owns exactly that: the optical
  // solid is the lattice's own negative region — the same declared wall
  // the display's primary march draws, and a superset of the true mesh
  // (F <= sd everywhere, so no wall is ever lost) — membership is the
  // field's sign, EXACT BY DECLARATION for the declared set; the boundary
  // query runs WITH the membership gate (the declared band's zero-crossing
  // ramp is steeper than a distance field, so a band landing can straddle
  // it — the sign-flip bisection finds the wall at any slope); and the
  // interior strides cap at the declared resolution (the tightest mesh
  // member's cell at its own scale), so a deep stride cannot overshoot a
  // declared wall and sub-resolution gaps merge optically — declared,
  // never silent. null when no emitter carries a mesh: every other
  // session's source is byte for byte today's.
  const solidMeshStrideCap =
    opticsBackend === "closedSolid" && opts.condensation?.emitters.length
      ? condensationMeshDeclaredStrideCap(opts.condensation.emitters)
      : null;
  const condensationSolid = opts.condensationSolid ?? null;
  const condensationSolidFast = opts.condensationSolidFast === true;
  if (condensationSolidFast && condensationSolid?.dim !== 4) {
    throw new Error(
      "surface-de-gpu: condensationSolidFast needs a 4D condensationSolid wire",
    );
  }
  if (condensationSolid) {
    if (opticsBackend !== "closedSolid") {
      throw new Error(
        'surface-de-gpu: condensationSolid rides opticsBackend "closedSolid"',
      );
    }
    if (core !== "affine" && core !== "affine4") {
      throw new Error(
        "surface-de-gpu: condensationSolid needs the plain affine cores — the solid admits no fold map",
      );
    }
    if ((core === "affine4") !== (condensationSolid.dim === 4)) {
      throw new Error(
        "surface-de-gpu: condensationSolid's dimension must match the core's",
      );
    }
    validateCondensationSolidWire(condensationSolid);
  }
  // The exact finite DDA uses its qualified oracle allowance. The lower
  // estimator guard prices an expensive distance-march boundary query;
  // applying it to the DDA truncated otherwise valid finite optical paths.
  const transportMaxPaths =
    opts.transportMaxPaths ??
    (opticsBackend === "finiteSolid"
      ? DIELECTRIC_MAX_PROCESSED_PATHS
      : SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS);
  if (!Number.isInteger(transportMaxPaths) || transportMaxPaths < 1) {
    throw new RangeError(
      "surface-de-gpu: transportMaxPaths must be a positive integer",
    );
  }
  // The same-trace continuation (option docs): the finite backend's, and
  // the sphere-inversion glass backend's over the generic path stride.
  const transportChunkPaths =
    opticsBackend === "finiteSolid"
      ? resolveFiniteTransportChunkPaths(opts.finiteTransportChunkPaths ?? 0)
      : opticsBackend === "sphereInversion"
        ? resolveSphereInversionTransportChunkPaths(
            opts.sphereInversionTransportChunkPaths ?? 0,
          )
        : 0;
  const transportChunk = transportChunkPaths > 0;
  const siGlassChunk = transportChunk && opticsBackend === "sphereInversion";
  const transportLog = siGlassChunk && opts.transportLog !== false;
  if (opts.transportLog === true && !siGlassChunk)
    throw new Error(
      "surface-de-gpu: transportLog is a sphere-inversion glass continuation option",
    );
  const siExactNormal = opts.sphereInversionExactNormal === true;
  if (siExactNormal && opticsBackend !== "sphereInversion")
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
  // The trap's per-body splices — the ONE formula (`escape-de.ts`'s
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
  // the candidate/finalize pair mirroring `escape-de.ts`'s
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
  // The stamp expansion's per-map body on the fold cores: every fold branch
  // of the map, `expandPreBandStampsFold`/`Fold4` term for term.
  const condensationExpandFoldBody = `      let m = maps[j];
      let childState = ${chaos ? "chaosChildState(depth + 1u, j)" : "0u"};
      let ball = ${
        schedule
          ? "scheduleBound(childDepth)"
          : "vec4f(params.boundCenter, params.boundingRadius)"
      };
      let preQ = ${core4 ? "mapUnpost4(m, sQ)" : "mapUnpost(m, sQ)"};
      let kind = u32(m.p0.w);
      var branchCount = 1u;
      if (kind == 1u) {
        branchCount = ${core4 ? "81u" : "27u"};
      } else if (kind == 2u) {
        branchCount = 3u;
      } else if (kind == 3u) {
        branchCount = ${core4 ? "243u" : "81u"};
      }
      let regionScale = eScale * m.p0.z / m.p0.x * m.fold.w;
      let fr = foldRadiiOf(m.fold);
      let u = preQ * m.p0.y;
      let ru = length(u);
      for (var b = 0u; b < branchCount; b++) {
        var pre = preQ;
        var sigma = m.p0.x;
        var branchRd = 0.0;
        if (kind != 0u) {
          pre = u;
          sigma = 1.0;
          if (kind != 1u) {
            let s = select(b, b / ${core4 ? "81u" : "27u"}, kind == 3u);
            if (s == 0u) {
              branchRd = max(fr.fixedR - ru, 0.0);
            } else if (s == 1u) {
              pre = fr.innerScale * u;
              sigma = fr.innerSigma;
              branchRd = max(ru - fr.outputR, 0.0);
            } else {
              if (ru < fr.midMinR) {
                if (!gLast) {
                  acc = min(acc, max(regionScale * (fr.fixedR - ru), eFloor));
                }
                if (kind == 3u) {
                  b += ${core4 ? "80u" : "26u"};
                }
                continue;
              }
              pre = u * (fr.fixedR2 / (ru * ru));
              sigma = ru * fr.invFixedR;
              branchRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
            }
          }
          if (kind != 2u) {
            let sel = ${
              core4
                ? "vec4u(b, b / 3u, b / 9u, b / 27u) % vec4u(3u)"
                : "vec3u(b, b / 3u, b / 9u) % vec3u(3u)"
            };
            let isIn = sel == ${vecU}(0u);
            let isUp = sel == ${vecU}(1u);
            let dUp = max(pre - fr.wall, ${vecF}(0.0));
            let dDn = max(-fr.wall - pre, ${vecF}(0.0));
            let dd = select(select(dDn, dUp, isUp), max(dUp, dDn), isIn);
            pre = select(select(-fr.wall2 - pre, fr.wall2 - pre, isUp), pre, isIn);
            branchRd = max(branchRd, sigma * length(dd));
          }
          sigma *= m.p0.z;
        }
        let floorCert = max(eFloor, regionScale * branchRd);
        if (floorCert > 0.0 && floorCert >= acc) {
          continue;
        }
        let img = ${core4 ? "mapApply4(m, pre)" : "mapApply(m, pre)"};
        let r = length(img${core4 ? "" : " - ball.xyz"});
        let childScale = eScale * sigma;
        if (!gLast && r > ball.w) {
          acc = min(acc, max(childScale * (r - ball.w), floorCert));
        } else {
          acc = min(acc, condensationTerm(img, childScale, childDepth${
            chaos ? ", childState" : ""
          }));
        }
      }
`;
  const condensationHelperText = condensationShapes
    ? `${condensationShapes
        .map((shape, i) =>
          shapeSdfSource(shape, "wgsl", `condensationShape${i}`, {
            meshIndex,
          }),
        )
        .join("\n")}
struct CondensationHit {
  distance: f32,
  shade: i32,
}

fn condensationShapeSdf(selector: u32, p: vec3f) -> f32 {
  switch selector {
${condensationShapes
  .map(
    (_, i) => `    case ${i}u: {
      return condensationShape${i}(p);
    }`,
  )
  .join("\n")}
    default: {
      return 1e30;
    }
  }
}

fn condensationDistance(q: ${core4 ? "vec4f" : "vec3f"}${
        chaos ? ", currentState: u32" : ""
      }${rootHidden ? ", atRoot: bool" : ""}) -> CondensationHit {
  var best = 1e30;
  var shade = 0;
  for (var e = 0u; e < params.condEmitterCount; e++) {
    let m = maps[params.mapCount${schedule ? " + params.scheduleMapCount" : ""} + e];
${
  rootHidden
    ? `    if (atRoot && m.p1.${rootHiddenLane} != 0.0) {
      continue;
    }
`
    : ""
}${
        chaos
          ? `    if (!chaosAllows(u32(m.p0.y), currentState)) {
      continue;
    }
`
          : ""
      }
    let local = ${core4 ? "mapApply4(m, q)" : "mapApply(m, q)"};
    let shapeDistance = condensationShapeSdf(u32(m.p0.z), local.xyz);
    let embeddedDistance = ${
      core4
        ? "length(vec2f(max(shapeDistance, 0.0), local.w))"
        : "shapeDistance"
    };
    let d = m.p0.x * embeddedDistance;
    if (d < best) {
      best = d;
      shade = i32(m.p0.y);
    }
  }
  return CondensationHit(best, shade);
}

fn condensationTerm(q: ${core4 ? "vec4f" : "vec3f"}, scale: f32, depth: u32${
        chaos ? ", currentState: u32" : ""
      }) -> f32 {
${
  schedule
    ? `  if (depth < params.scheduleDepth) {
    return 1e30;
  }
  let aDepth = depth - params.scheduleDepth;
`
    : ""
}  if (${schedule ? "aDepth" : "depth"} < params.condDepthMin || ${schedule ? "aDepth" : "depth"} > params.condDepthMax) {
    return 1e30;
  }
  return scale * ${wgslFloatLit(SHAPE_MARCH_SAFETY)} * condensationDistance(q${
    chaos ? ", currentState" : ""
  }${condensationAtRoot}).distance;
}
${
  mode === "shade"
    ? `
fn condensationTermHit(q: ${core4 ? "vec4f" : "vec3f"}, scale: f32, depth: u32${
        chaos ? ", currentState: u32" : ""
      }) -> CondensationHit {
${
  schedule
    ? `  if (depth < params.scheduleDepth) {
    return CondensationHit(1e30, -1);
  }
  let aDepth = depth - params.scheduleDepth;
`
    : ""
}  if (${schedule ? "aDepth" : "depth"} < params.condDepthMin || ${schedule ? "aDepth" : "depth"} > params.condDepthMax) {
    return CondensationHit(1e30, -1);
  }
  let hit = condensationDistance(q${chaos ? ", currentState" : ""}${condensationAtRoot});
  return CondensationHit(
    scale * ${wgslFloatLit(SHAPE_MARCH_SAFETY)} * hit.distance,
    hit.shade,
  );
}
`
    : ""
}

// Whether a strict descendant of this already-generated child can still
// carry an enabled C0. The call sites pass depth + 1, matching the CPU's
// condensationHasFutureDepth(band, depth + 1) exactly. Once a finite B
// prefix finishes, zero A maps have no descendants even with an open band.
fn condensationHasFuture(childDepth: u32) -> bool {
${
  schedule
    ? `  if (childDepth < params.scheduleDepth) {
    return true;
  }
  let aChildDepth = childDepth - params.scheduleDepth;
  return params.mapCount > 0u && max(aChildDepth + 1u, params.condDepthMin) <= params.condDepthMax;`
    : "  return params.mapCount > 0u && max(childDepth + 1u, params.condDepthMin) <= params.condDepthMax;"
}
}

// The affine descent's firstCondensationDepth gate: the band is enabled
// at the candidate level AFTER loopDepth. An evicted in-ball subtree may
// only fold its enclosing-ball terminal before that point; afterwards the
// candidate's own C0 term already spoke, and the loose enclosure would
// otherwise read as a hit across its whole interior.
fn condensationBandOpenAtNextDepth(loopDepth: u32) -> bool {
${
  schedule
    ? "  return loopDepth + 1u >= params.condDepthMin + params.scheduleDepth;"
    : "  return loopDepth + 1u >= params.condDepthMin;"
}
}
`
    : "";
  // The stamp expansion, a thunk because an affine core's refinement takes the
  // body's half-extent register, settled further down.
  const condensationExpandText = (): string =>
    condensationShapes
      ? `
// The oracle's expandPreBandStamps: one Hutchinson level past an evicted
// in-ball candidate whose level is still below the band, when the band
// opens exactly at the level below it (the call sites test
// condensationBandOpenAtNextDepth(depth + 1u) beside their own
// !condensationBandOpenAtNextDepth(depth) gate). Each (sector, map)
// grandchild folds its escape certificate when it leaves its ball — refined
// on the affine cores, plain on the fold cores, as each walk's own are, under
// the same last-level gate one level deeper — and the C0 term at the band's
// first enabled level otherwise. The last level has no certificates, so there
// every grandchild folds its C0 term.
// Deeper pre-band levels keep the bare ball terminal (the call sites'
// else branch). The child arithmetic mirrors the descent's own (un-post,
// base inverse, the map's or the child's state ball), so the two cannot
// drift.${
          foldCore
            ? `
// A fold core's grandchildren are its maps' fold BRANCHES, decoded here from
// the branch index alone: the frontier hoists the same terms across a map's
// branches and adds its bookkeeping, neither of which this rare path needs.
// Each branch carries the frontier's floor-vs-best prune and floor-raised
// certificate, measured against the LEVEL ball as the frontier does.`
            : ""
        }
${
  schedule
    ? `// The grandchild's level is depth + 1, which can be the A root or still
// inside the B prefix: its maps, sectors and ball are that level's own, never
// the composite's, which is what the plain params hold under a schedule.
`
    : ""
}fn condensationExpandStamps(eQ: ${core4 ? "vec4f" : "vec3f"}, eScale: f32, depth: u32, eState: u32, ${foldCore ? "eFloor: f32, " : ""}best: f32) -> f32 {
  var acc = best;
  let childDepth = depth + 2u;
  let gLast = params.mapCount > 0u && !condensationHasFuture(depth + 3u);
  var sQ = eQ;
  for (var k = 0u; k < ${schedule ? "scheduleSymOrder(depth + 1u)" : "params.symOrder"}; k++) {
    if (k > 0u) {
      sQ = ${core4 ? "stepSector4(sQ)" : "stepSector(sQ)"};
    }
    for (var j = ${schedule ? "scheduleMapStart(depth + 1u); j < scheduleMapEnd(depth + 1u)" : "0u; j < params.mapCount"}; j++) {
${rootHiddenExpandGate("      ")}${
          chaos
            ? `      if (!chaosAllows(j, eState)) {
        continue;
      }
`
            : ""
        }${
          foldCore
            ? condensationExpandFoldBody
            : `      let m = maps[j];
      let img = ${core4 ? "mapApply4(m, mapUnpost4(m, sQ))" : "mapApply(m, mapUnpost(m, sQ))"};
      let childState = ${chaos ? "chaosChildState(depth + 1u, j)" : "0u"};
      let r = length(img - ${
        core4
          ? stateBounds
            ? "stateCenterOf4(j, vec4f(0.0))"
            : "vec4f(0.0)"
          : stateBounds
            ? "stateCenterOf(j, params.boundCenter)"
            : schedule
              ? "scheduleBound(childDepth).xyz"
              : "params.boundCenter"
      });
      let ballR = ${
        stateBounds
          ? core4
            ? "stateRadiusOf4(childState, params.boundingRadius)"
            : "stateRadiusOf(childState, params.boundingRadius)"
          : schedule
            ? "scheduleBound(childDepth).w"
            : "params.boundingRadius"
      };
      let certR = ${
        stateBounds
          ? core4
            ? "stateRadiusOf4(j, params.boundingRadius)"
            : "stateRadiusOf(j, params.boundingRadius)"
          : schedule
            ? "scheduleBound(childDepth).w"
            : "params.boundingRadius"
      };
      let childScale = eScale * m.p0.x;
      if (!gLast && r > ballR) {
        if (childScale * (r - certR) < acc) {
          acc = min(acc, refinedCert(img, ${core4 && bodySlabExt ? "vec4f(0.0), " : ""}r, childScale, childDepth${
            chaos ? ", childState" : ""
          }));
        }
      } else {
        let term = condensationTerm(img, childScale, childDepth${
          chaos ? ", childState" : ""
        });
        if (term < acc) {
          acc = term;
        }
      }
`
        }    }
  }
  return acc;
}
`
      : "";
  // Shade-only descents attribute material A-ROOTED, the GLSL
  // condensationFoldHit's convention (docs/surface-glsl-tracers.md,
  // "Condensation material attribution"): every term folds into the
  // distance, but only the ROOT C0 term — the emitter evaluated before any
  // A choice — is tracked for the emitter's own shade; a copy reached
  // through A maps wears the depth-0 A choice, as Points colors it. The
  // root depth is spelled out (not `depth == 0u`) so the schedule arm's
  // textual depth rewrite cannot touch it. A lexical block makes the
  // helper safe to interpolate more than once in one WGSL scope; the
  // strict `<` keeps the first root term on ties, as in GLSL.
  const condensationRootDepth = schedule ? "params.scheduleDepth" : "0u";
  const condensationHitFold = (
    q: string,
    scale: string,
    depth: string,
    best: string,
    state: string,
  ): string =>
    condensationShapes
      ? `    {
      let condensationHit = condensationTermHit(${q}, ${scale}, ${depth}${
        chaos ? `, ${state}` : ""
      });
      ${best} = min(${best}, condensationHit.distance);
      if (
        ${depth} == ${condensationRootDepth} &&
        condensationHit.distance < condRootBest
      ) {
        condRootBest = condensationHit.distance;
        condRootShade = condensationHit.shade;
      }
    }
`
      : "";
  const condensationLiveHitFold = (
    live: string,
    q: string,
    scale: string,
    depth: string,
    best: string,
    state: string,
  ): string =>
    condensationShapes
      ? `    if (${live}) {
${condensationHitFold(q, scale, depth, best, state)}    }
`
      : "";
  // The hit descents' root-attribution locals and their tail hand-over:
  // the emitter's shade only where the root C0 surface is the nearest
  // term of the whole descent.
  const condensationRootDecl = condensationShapes
    ? "  var condRootBest = 1e30;\n  var condRootShade = 0;\n"
    : "";
  const condensationRootAttribution = (best: string): string =>
    condensationShapes
      ? `  if (condRootBest <= ${best}) {
    info.firstChoice = condRootShade;
  }
`
      : "";
  // The shadeMaps stride token: under either material feature the buffer is 3
  // vec4f per slot ([0] rgb+trap unchanged, [1]/[2] the shared lanes), so EVERY
  // shadeMaps read site's index gains " * 3" through this one string —
  // the four hit-info trap reads and the shade entry's base-color read.
  // Empty when off, keeping the stride-1 text character-identical; a new
  // read site spelled without the token silently reads a finish lane as
  // a trap index, which is what the emitted-source stride test scans for.
  const shadeStride = material ? " * 3" : "";
  // With no recursive A orbit, Palette belongs to the winning root emitter.
  // A finite B prefix contributes no authored color slots of its own.
  const emitterOnlyTrap = condensationShapes
    ? `  if (params.mapCount == 0u) {
    let emitterSlot = clamp(info.firstChoice, 0, i32(params.condShadeCount) - 1);
    info.trap = shadeMaps[emitterSlot${shadeStride}].w;
  }
`
    : "";
  // The 4D tail's VARIANT block (464..575) is declared whenever
  // anything is appended past it, so the shared
  // plane/balloon block lands at ONE offset (576) across every 4D core —
  // the 3D `lens || balloon || groundPlane` rule one dimension up. The
  // packer zero-fills it when there is no lens, exactly as 3D's does.
  // The shape trap appends past THAT (escape4's own 624), so it forces the
  // chain too.
  const tail4Block =
    core4 &&
    (lens ||
      balloon ||
      groundPlane ||
      shapeTrap !== null ||
      condensationShapes !== null ||
      schedule !== null ||
      chaos !== null ||
      (tiling !== null && core === "escape4")); // The slab's register-pressure probe (option doc).
  // Meaningful only under the 4D DESCENT cores — every other core reads
  // `true` unconditionally, so `opts.slabExt` is never even consulted for
  // them and the inertness is structural, not just documented. The
  // escape4 core is 4D and takes no slab at all (a forward orbit cannot
  // thread a segment), so it sits with the 3D cores here.
  const slabExt =
    core4 && !forward && !siCore && !finiteCore && !mengerCore && !sphairaCore
      ? (opts.slabExt ?? true)
      : true;
  // The nonlinear slab cover (option doc). Structurally inert outside the
  // 4D descent cores, exactly like slabExt — but a 4D request must be
  // coherent: the cover IS the slab answer, so it requires slabExt on.
  // Under a FINITE tiling it COMPOSES (the split-plus-cover arm below);
  // under the LATTICE arm it still refuses — the lattice walls need their
  // own crossing enumeration and bounded work, which no finite-root
  // table supplies.
  const slabCover =
    core4 && !forward && !siCore && !finiteCore && !mengerCore && !sphairaCore
      ? (opts.slabCover ?? false)
      : false;
  if (slabCover && !slabExt) {
    throw new Error(
      "surface-de-gpu: slabCover requires slabExt — the cover is the slab " +
        "answer under the 4D descent cores",
    );
  }
  if (slabCover && latticeTiling) {
    throw new Error(
      "surface-de-gpu: slabCover+lattice tiling is excluded — the " +
        "affine-A1 product's walls need their own crossing enumeration " +
        "and bounded work (the finite groups' root table is not that " +
        "enumeration); tiled lattice 4D sessions run slice 0",
    );
  }
  // The covered descent/lens/hit-info bodies are generated as the POINT
  // estimator (the slabExt:false text) behind an external lift the cover
  // wrapper owns, so every sample is one point query on the lifted
  // segment. The public wrapper keeps the slab-facing machinery.
  const bodySlabExt = slabExt && !slabCover;
  // The tiling composition's own slab answer, for the 4D DESCENT cores
  // under a FINITE group: the wall split (tiling.ts's tilingSlabPieces,
  // baked walls and cut enumerator emitted beside the fold). The core
  // body already takes an external (qIn, qExt) pair under tiling, so the
  // split's folded pieces feed it unchanged; the packer admits
  // sliceHalfW wherever the CPU entries do (slabSupported4), which is
  // what keeps this emission reachable only for systems some slab answer
  // exists for. Every other tiling shape keeps the point wrapper.
  const tiledSlab =
    tiling !== null &&
    !latticeTiling &&
    core4 &&
    !forward &&
    slabExt &&
    !slabCover;
  // The split-plus-COVER composition (the slabCover option doc): a
  // nonlinear fold set under a FINITE group. The split enumerates the
  // folded pieces exactly as the segment-exact arm above does; each
  // piece is then answered by the BOUNDED MIDPOINT COVER over its
  // folded straight segment — the point body sampled at the piece's
  // equally spaced midpoints, `min_i max(0, DE(mid_i) - halfPiece)` —
  // sound per piece by the cover's own triangle-inequality argument, so
  // the composition adds no soundness surface: `min_j
  // max(coverCert_j, clipSdf(mid_j) - halfLen_j)`. The body is the
  // POINT estimator (bodySlabExt false), renamed `surfaceDECovered` by
  // the cover flow, and the composed wrapper's piece loop inlines the
  // cover's sample loop over it — `pieces x SLAB_COVER_PIECES` point
  // descents per query, bounded.
  const tiledSlabCover =
    tiling !== null && !latticeTiling && core4 && !forward && slabCover;
  // A 4D fold/lens wrapper must run before the core's affine-final prologue.
  // Both the lens and finite tiling therefore hoist the view lift and hand an
  // already-lifted vec4 into the otherwise shared core body; the cover does
  // the same (its wrapper seeds the lifted query and its half-extent once,
  // then samples).
  const core4ExternalLift = core4 && (lens || tiling !== null || slabCover);
  // The split's baked walls and cut enumerator — emitted only beside the
  // composed wrappers, keeping every other program's text byte-identical.
  const tilingSlabText =
    tiledSlab || tiledSlabCover
      ? `${tilingSlabSource((tiling as ResolvedFiniteTiling).info, "wgsl", {
          walls: "tilingWalls",
          cuts: "tilingSlabCuts",
        })}\n`
      : "";
  const tilingSlabCutsCap =
    tiledSlab || tiledSlabCover
      ? 2 + tilingReflectionWalls((tiling as ResolvedFiniteTiling).info).length
      : 0;
  // The march-sample path (the balloon's certified stride pair) is
  // DISABLED under the cover: the sample twin is derived from the lens
  // wrapper's own text, and the covered lens wrapper takes an
  // already-lifted point — while the only stride/d-value divergence the
  // pair exists for is the SWIRL lens, which the cover refuses
  // (`slabSupported4`). A non-swirl lens's pair is `vec2f(surfaceDE(...))`
  // in both lanes, so the cover loses nothing by marching its value.
  const marchSample =
    lens &&
    !slabCover &&
    ((mode === "march" && !!opts.balloon) ||
      (mode === "eval" && !!opts.evalStride));
  // The maps-load probe (option doc). Same structural inertness
  // as slabExt — only the 4D descent cores ever consult it.
  const mapsUniform =
    core4 && !forward && !siCore && !finiteCore && !mengerCore && !sphairaCore
      ? (opts.mapsUniform ?? false)
      : false;
  if (!Number.isInteger(width) || width < 1) {
    throw new Error(`surface-de-gpu: bad frontier width ${width}`);
  }
  if (
    opts.shadeDeWidth !== undefined &&
    (!Number.isInteger(opts.shadeDeWidth) || opts.shadeDeWidth < 1)
  ) {
    throw new Error(
      `surface-de-gpu: bad shade probe width ${opts.shadeDeWidth}`,
    );
  }
  if (!Number.isInteger(workgroupSize) || workgroupSize < 1) {
    throw new Error(`surface-de-gpu: bad workgroup size ${workgroupSize}`);
  }
  // An active probe width means shade mode's normal/shadow/AO
  // taps call a second, narrower descent (module doc). Equal widths stay
  // a single descent so the "off" state is byte-identical source. The
  // AFFINE cores ignore it: their ladders have one width and no branch
  // fan to cheapen — the GLSL affine arms carry no probe either — so the
  // taps ride the full descent there. Both FRONTIER cores honor it
  // ("fold4" included).
  const probeWidth =
    (core === "fold" || core === "fold4") &&
    mode === "shade" &&
    opts.shadeDeWidth !== undefined &&
    opts.shadeDeWidth !== width
      ? opts.shadeDeWidth
      : null;
  // THE WINNING PIECE: a cover hit lies on ONE sample's level set,
  // `DE(mid_i) = halfPiece`, and everything that lights the hit asks that
  // sample alone. The march knows which one accepted the ray: its value
  // wrapper leaves the argmin sample's segment parameter in the private
  // `slabWinS`, the march stores it in the hit's free state lane (`st.w`,
  // the last distance for every other kernel), and the shade entry seeds
  // `slabWinS` back from there. The hit-info then needs no sixteen-sample
  // search, and the normal/shadow/AO probe (`surfaceDEProbe`) is one point
  // descent with the surface's own slope at the hit.
  //
  // A probe that covers the WHOLE segment with one piece,
  // `max(0, DE(mid) - |e|)`, is a sound bound and useless to light by: at a
  // hit the midpoint is usually nearer the set than |e|, every tap reads 0,
  // the normal vanishes and the first shadow step blacks the pixel out.
  // Measured record, and what the taps cost with all sixteen samples:
  // docs/surface-slice-thickness.md.
  const coverWinnerMarch = slabCover && mode === "march";
  const coveredProbe = slabCover && mode === "shade";
  const probeDe =
    coveredProbe || probeWidth !== null ? "surfaceDEProbe" : "surfaceDE";
  const floorDe = coveredProbe ? "surfaceDEFloorProbe" : probeDe;
  const W = `${width}u`;
  const arrays = [
    "fcX",
    "fcY",
    "fcZ",
    "fcScale",
    "fcFloor",
    "fcR",
    "fnKey",
    "fnX",
    "fnY",
    "fnZ",
    "fnScale",
    "fnFloor",
    "fnR",
    "fnCert",
    ...(chaos ? ["fcState", "fnState"] : []),
  ];
  const frontierArrayType = (name: string): "f32" | "u32" =>
    name.endsWith("State") ? "u32" : "f32";
  const frontierDecls = sharedFrontier
    ? arrays
        .map(
          (a) =>
            `var<workgroup> ${a}: array<${frontierArrayType(a)}, ${width * workgroupSize}>;`,
        )
        .join("\n")
    : "";
  const privateDecls = sharedFrontier
    ? ""
    : arrays
        .map((a) => `  var ${a}: array<${frontierArrayType(a)}, ${width}>;`)
        .join("\n");
  // Transposed banking: slot-major stride keeps consecutive threads on
  // consecutive shared words. The private variant ignores `li`.
  const ixBody = sharedFrontier
    ? `return slot * ${workgroupSize}u + li;`
    : `return slot;`;
  // The 3D fold frontier's MODULE-SCOPE storage and its index helper.
  // No other core declares either — the affine ladders' four chains live
  // in scalars, the two forward loops have no frontier concept, and
  // fold4's frontier is function-scope private by construction, declared
  // inside its own body — which is also why none of them needs a
  // workgroup budget at any `sharedFrontier` ({@link
  // surfaceGpuWorkgroupBytes}).
  const frontierBlock =
    core !== "fold"
      ? ""
      : `
${frontierDecls}

fn frontierIx(slot: u32, li: u32) -> u32 {
  ${ixBody}
}`;

  // "pose" (the default) keeps the march arm's bench-baseline bytes;
  // "unproject" swaps only the ray derivation + dither (module doc).
  const unproject = mode === "march" && opts.rays === "unproject";
  // march and shade share the ray-state I/O. march "unproject" adds the
  // ShadeParams block (binding 4) it reads rays and dither from — nothing
  // else — plus the hash2 helper; mode "shade" adds the full shading
  // interface on top (bindings 4-9, module doc), no hash2 (no dither).
  const rayIo = `
@group(0) @binding(2) var<storage, read> activeList: array<u32>;
@group(0) @binding(3) var<storage, read_write> states: array<vec4f>;`;
  // The march's status side-channel, one u32 per ACTIVE-LIST
  // SLOT. Binding 5 whether or not the "unproject" arm claimed 4 for
  // ShadeParams, so one host layout serves both march arms.
  const statusIo = statusOut
    ? `
@group(0) @binding(5) var<storage, read_write> statusOut: array<u32>;`
    : "";
  // The ShadeParams struct, shared by march "unproject" and shade. Its
  // calibration member exists ONLY under shade mode + the pattern gate
  // (module doc): a pattern-enabled MARCH kernel's text must stay
  // byte-identical, and the march never reads the member — the host binds
  // one 240-byte buffer to both pipelines of a patterned session, and a
  // struct never reads past its own size.
  const shadePatternCalibrationMember =
    mode === "shade" && pattern
      ? `
  // The pattern calibration quartet (ringsLow, ringsInvSpan, sheetsLow,
  // sheetsInvSpan), at 224 — the pattern arm's native-carrier clamp
  // (GLSL uPatternCalibration order). Declared ONLY under shade + the
  // pattern gate: it closes the struct at 240 there
  // (SURFACE_GPU_SHADE_PATTERN_BYTES), while every other kernel's struct
  // still ends at 224, byte for byte.
  patternCalibration: vec4f,`
      : "";
  const shadeLightingMember = lighting
    ? `${pattern ? "" : "\n  cinematicPatternPad: vec4f,"}
  cinematic: array<vec4f, ${SURFACE_LIGHTING_LANE_COUNT}>,`
    : "";
  // The optical transport's per-pass word. Sits at 240 when the pattern
  // quartet is also declared, at 224 when it is not — the packer mirrors
  // the same conditional offset (SURFACE_GPU_SHADE_OPTICS_BYTES doc).
  // Never co-exists with the lighting tail (the codegen throw above).
  const shadeOpticsMember = optics
    ? `
  // The optical transport's replay-pass word (pass, 0, 0, 0) — one vec4f
  // at the offset the calibration quartet would take (240 under pattern,
  // 224 without it). The host re-packs per replay dispatch.
  transport: vec4f,`
    : "";
  // The pentagrid floor's wire, the shade struct's conditional chain's
  // LAST member — the finish pair's append discipline: no earlier member's
  // offset ever moves, whatever gates close before it.
  const shadeFloorMember = floorPattern
    ? `
  // The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's
  // packFloorPentagridUniforms): seed offset xy, rhombus scale, five
  // family normals xy, five phason shifts, the color-rule id, the
  // palette's a/b/c/d, grout — eight vec4f at the offset the conditional
  // members before it close at (the packer mirrors the arithmetic). Read
  // by the pattern-2 floor dispatch below and by the finish room body's
  // reflection branch.
  floorPentagrid: array<vec4f, 8>,`
    : "";
  const balloonLutIo =
    mode === "shade" && balloon
      ? `
@group(0) @binding(10) var balloonLutTex: texture_2d<f32>;`
      : "";
  const hash2Io = `

// Per-pixel march-start dither — surface-material.ts's hash(), fed
// gl_FragCoord.xy parity inputs (pixel centers).
fn hash2(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453);
}`;
  const io =
    mode === "eval"
      ? `
@group(0) @binding(2) var<storage, read> queries: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> results: array<f32>;`
      : mode === "march"
        ? unproject
          ? `${rayIo}${shadeParamsWgsl("")}${statusIo}${hash2Io}`
          : `${rayIo}${statusIo}`
        : `${rayIo}${shadeParamsWgsl(shadePatternCalibrationMember + shadeLightingMember + shadeOpticsMember + shadeFloorMember)}${balloonLutIo}${lighting ? "\n@group(0) @binding(12) var cinematicBackgroundTex: texture_2d<f32>;" : ""}
@group(0) @binding(5) var<storage, read> shadeMaps: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> colorOut: array<${lighting ? "vec4f" : "u32"}>;
@group(0) @binding(7) var lutTex: texture_2d<f32>;
@group(0) @binding(8) var lutSamp: sampler;
@group(0) @binding(9) var<storage, read_write> layerOut: array<u32>;${
            optics
              ? `
@group(0) @binding(13) var<storage, read> opticsMaps: array<vec4f>;
@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;
// The transport's status side-channel, ONE u32 per RAY (not per slot —
// the host's replay lists are ray ids): the exit status this pass left,
// or SKIPPED for a classic slot. 4 B per hit ray replaces any readback of
// the 32 B records, exactly the march's own statusOut discipline.
@group(0) @binding(15) var<storage, read_write> transportStatusOut: array<u32>;${
                  (opts.transportDump ?? false)
                    ? `
// The inside-miss replay dump, ONE 12-vec4 record per dispatch slot,
// written only where a trace fails INSIDE-MISS (transportDump's doc).
@group(0) @binding(17) var<storage, read_write> transportDebug: array<vec4f>;`
                    : ""
                }${
                  (opts.transportChainDump ?? false)
                    ? `
// The chain dump (the bench's replay instrument, transportChainDump's
// doc): 12 vec4f per chained boundary query, per dispatch slot.
@group(0) @binding(18) var<storage, read_write> transportChain: array<vec4f>;`
                    : ""
                }`
              : ""
          }`;

  // March-arm interpolation points, so the "pose" bench baseline stays
  // byte-identical while "unproject" swaps in the GLSL tracer's ray.
  const marchRd = unproject
    ? `  // The sub-pixel sample position, shade.pixelJitter, in place
  // of the pixel centre this line used to spell as 0.5 — its default.
  let sub = shade.pixelJitter;
  // FULL-IMAGE NDC. A capture BAND is a sub-rectangle of the image, and
  // its ray is the image's ray for the same full-image pixel — derived
  // HERE, from bgOffset/bgExtent against the whole image's invProjView,
  // rather than from a sub-frustum against the band's own raster. The two
  // are the same ray in exact arithmetic and NOT in f32, and the
  // difference is a march start, which a chaotic DE amplifies. On an
  // ordinary frame bgOffset is (0, 0) and bgExtent IS
  // (rasterWidth, rasterHeight), so these are the shipped expressions
  // value for value.
  let full = vec2f(f32(px), f32(py)) + shade.bgOffset;
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  // The GLSL tracer's unproject (main(): near/far clip points through
  // uInvProjView); params.ro doubles as uCamPos, and the pose basis
  // right/up/fwd/tanHalf/aspect fields are ignored in this mode.
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;`
    : `  // poseRays mirror (scripts/fold-cost-split.harness.ts): NDC pixel
  // centers against the vertical-fov tangent.
  let ndcX = ((f32(px) + 0.5) / f32(params.rasterWidth)) * 2.0 - 1.0;
  let ndcY = ((f32(py) + 0.5) / f32(params.rasterHeight)) * 2.0 - 1.0;
  let rd = normalize(
    params.fwd +
      params.right * (ndcX * params.tanHalf * params.aspect) +
      params.up * (ndcY * params.tanHalf),
  );
  let ro = params.ro;`;
  const marchDither = unproject
    ? `
    // Tiny dithered start (main()'s hash line), flag-gated so agreement
    // runs stay deterministic against the CPU emulator. Fed the JITTERED
    // coordinate so supersampling's passes do not all share one
    // start offset — at the default centre this is the shipped input.
    // AT FULL-IMAGE COORDINATES, the same contract the shade entry's
    // pixel seed and background UV already keep: a capture BAND's own
    // raster row is not the image's row, so hashing the band-local row
    // alone gave every band a different dither phase, and the tiled export
    // a different march start per pixel from the untiled one. bgOffset is
    // (0, 0) on an ordinary frame, where adding it is exact and this is
    // the shipped input value for value.
    if ((shade.flags & 1u) != 0u) {
      t += hash2(full + sub) * shade.tracePixelEps * max(t, 1.0);
    }`
    : "";

  // The lattice carrier's content radius — the SAME estimator authority
  // expression the mandatory ball max reads (the module doc's
  // guard rule): inverse cores use the full visible radius, forward cores
  // the bailout marching ball. The carrier's outer radius is the frozen
  // presentation multiplier times that same authority.
  const latticeRadiusExpr = core4
    ? forward
      ? "params.boundingRadius"
      : "params.visRadius4"
    : forward
      ? "params.boundingRadius"
      : "params.visibleRadius";
  const latticeFadeStartMult =
    tilingInfo?.kind === "lattice"
      ? tilingInfo.tiling.presentation.fadeStartRadius /
        tilingInfo.tiling.radius
      : 0;
  const latticeFadeStartMultText = Number.isInteger(latticeFadeStartMult)
    ? `${latticeFadeStartMult}.0`
    : String(latticeFadeStartMult);
  // The 4D slab coordinate needs the inverse rotor's y row. The packed
  // rotorInv rows ARE the inverse rotor's rows (rotorInvApply4 applies
  // them), so the y row is rotorInvR1 itself — never an assembled column:
  // the GLSL arm assembles across columns because its mat4 is
  // column-indexed; here the row fields already are rows.
  const latticeCarrierArgs = core4
    ? `ro, rd, params.w0, params.rotorInvR1, ${latticeRadiusExpr}, params.tilingPresentationR`
    : `ro, rd, ${latticeRadiusExpr}, params.tilingPresentationR`;
  const latticeContainsCall = (p: string): string =>
    core4
      ? `latticePresentationContains(${p}, params.w0, params.rotorInvR1, ${latticeRadiusExpr}, params.tilingPresentationR)`
      : `latticePresentationContains(${p}, ${latticeRadiusExpr}, params.tilingPresentationR)`;

  // Hit-info descent bodies: one per core, selected
  // like the value descents — and under the lens, renamed `…Core` with
  // the argmin sweep wrapper owning the public name, exactly the value
  // pair's move one function over.
  const foldHitInfoText = /* wgsl */ `// Fold hit-info descent (surface-material.ts's SURFACE_FOLDS shading
// overload, term for term): a GREEDY width-1 chain — at each level the
// smallest floored-key candidate over every (sector, map, branch) triple
// — feeding colors only, so no frontier arrays and no prunes. Plain
// params.maxDepth on purpose: the GLSL reads uMaxDepth, never the
// footprint cap.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let q = vec3f(
    dot(params.finalM0, p) + params.finalT0,
    dot(params.finalM1, p) + params.finalT1,
    dot(params.finalM2, p) + params.finalT2,
  );
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  var chQ = q;
  var chScale = 1.0;
  var chFloor = 0.0;
${chaos ? "  var chState = CHAOS_WILDCARD;\n" : ""}
  var live = true;
  let R = params.boundingRadius;
${condensationShapes ? "  var condensationBest = 1e30;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!live) {
      break;
    }
${condensationHitFold("chQ", "chScale", "depth", "condensationBest", "chState")}    var lbKey = 1e30;
    var lbMap = 0u;
    var lbR = 0.0;
    var lbAbsY = 0.0;
    var lbQ = vec3f(0.0);
    var lbScale = 1.0;
    var lbFloor = 0.0;
${chaos ? "    var lbState = CHAOS_WILDCARD;\n" : ""}
    let pScale = chScale;
    let pFloor = chFloor;
${chaos ? "    let pState = chState;\n" : ""}
    var sQ = chQ;
    for (var k = 0u; k < params.symOrder; k++) {
      if (k > 0u) {
        sQ = stepSector(sQ);
      }
      for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("        ")}${
    chaos
      ? `        if (!chaosAllows(j, pState)) {
          continue;
        }
`
      : ""
  }
        let m = maps[j];
        let kind = u32(m.p0.w);
        var branchCount = 1u;
        if (kind == 1u) {
          branchCount = 27u;
        } else if (kind == 2u) {
          branchCount = 3u;
        } else if (kind == 3u) {
          branchCount = 81u;
        }
        let mapSigma = m.p0.x;
        let absW = m.p0.z / mapSigma;
        let fr = foldRadiiOf(m.fold);
        var u = vec3f(0.0);
        var ru = 0.0;
        var pre0 = vec3f(0.0);
        var pre1 = vec3f(0.0);
        var pre2 = vec3f(0.0);
        var dUp = vec3f(0.0);
        var dDn = vec3f(0.0);
        var v = vec3f(0.0);
        var sfSigma = 1.0;
        var sfRd = 0.0;
        if (kind != 0u) {
          u = mapUnpost(m, sQ) * m.p0.y;
          if (kind == 1u) {
            pre0 = u;
            pre1 = fr.wall2 - u;
            pre2 = -fr.wall2 - u;
            dUp = max(u - fr.wall, vec3f(0.0));
            dDn = max(-fr.wall - u, vec3f(0.0));
          } else {
            ru = length(u);
          }
        }
        for (var b = 0u; b < branchCount; b++) {
          var img: vec3f;
          var branchSigma: f32;
          var branchRd = 0.0;
          if (kind == 0u) {
            img = mapApply(m, mapUnpost(m, sQ));
            branchSigma = mapSigma;
          } else {
            if (kind == 2u || (kind == 3u && (b % 27u) == 0u)) {
              var s = b;
              if (kind == 3u) {
                s = b / 27u;
              }
              if (s == 0u) {
                v = u;
                sfSigma = 1.0;
                sfRd = max(fr.fixedR - ru, 0.0);
              } else if (s == 1u) {
                v = fr.innerScale * u;
                sfSigma = fr.innerSigma;
                sfRd = max(ru - fr.outputR, 0.0);
              } else {
                if (ru < fr.midMinR) {
                  // GLSL parity: plain skip — the shading chain folds no
                  // shell certificate (there is no best to fold it into).
                  if (kind == 3u) {
                    b += 26u;
                  }
                  continue;
                }
                let invR2 = fr.fixedR2 / (ru * ru);
                v = u * invR2;
                sfSigma = ru * fr.invFixedR;
                sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
              }
              if (kind == 3u) {
                pre0 = v;
                pre1 = fr.wall2 - v;
                pre2 = -fr.wall2 - v;
                dUp = max(v - fr.wall, vec3f(0.0));
                dDn = max(-fr.wall - v, vec3f(0.0));
              }
            }
            var pre: vec3f;
            if (kind == 2u) {
              pre = v;
              branchRd = sfRd;
            } else {
              var bb = b;
              if (kind == 3u) {
                bb = b % 27u;
              }
              let selX = bb % 3u;
              let selY = (bb / 3u) % 3u;
              let selZ = bb / 9u;
              pre = vec3f(
                select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
              );
              let dd = vec3f(
                select(
                  select(dDn.x, dUp.x, selX == 1u),
                  max(dUp.x, dDn.x),
                  selX == 0u,
                ),
                select(
                  select(dDn.y, dUp.y, selY == 1u),
                  max(dUp.y, dDn.y),
                  selY == 0u,
                ),
                select(
                  select(dDn.z, dUp.z, selZ == 1u),
                  max(dUp.z, dDn.z),
                  selZ == 0u,
                ),
              );
              let boxRd = length(dd);
              if (kind == 1u) {
                branchRd = boxRd;
              } else {
                branchRd = max(sfRd, sfSigma * boxRd);
              }
            }
            img = mapApply(m, pre);
            branchSigma = m.p0.z * sfSigma;
          }
          let r = length(img - params.boundCenter);
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${condensationHitFold(
  "img",
  "pScale * branchSigma",
  "depth + 1u",
  "condensationBest",
  "childState",
)}          var candFloor = pFloor;
          if (branchRd > 0.0) {
            candFloor = max(
              candFloor,
              pScale * absW * m.fold.w * branchRd,
            );
          }
          var key = pScale * (r - R);
          if (candFloor > 0.0 && candFloor > key) {
            key = candFloor;
          }
          if (key < lbKey) {
            lbKey = key;
            lbMap = j;
            lbR = r;
            lbAbsY = abs(img.y);
            lbQ = img;
            lbScale = pScale * branchSigma;
            lbFloor = candFloor;
${chaos ? "            lbState = childState;\n" : ""}
          }
        }
      }
    }
    if (lbKey >= 1e29) {
      break;
    }
    if (depth == 0u) {
      info.firstChoice = i32(lbMap);
    }
    trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
    info.rings = min(info.rings, lbR / R);
    info.sheets = min(info.sheets, lbAbsY / R);
    if (lbR > params.escapeRadius) {
      live = false;
    } else {
      chQ = lbQ;
      chScale = lbScale;
      chFloor = lbFloor;
${chaos ? "      chState = lbState;\n" : ""}
    }
  }
${
  condensationShapes
    ? `  if (live) {
${condensationHitFold("chQ", "chScale", "params.maxDepth", "condensationBest", "chState")}  }
`
    : ""
}${condensationRootAttribution("condensationBest")}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(q, 0.0);` : ""}
  return info;
}`;

  // Affine hit-info descent (surface-material.ts's affine shading
  // overload, trajectory term for term): the width-4 refined ladder
  // WITHOUT its value side — `best`/`refinedCert` never steer the ladder
  // (keys route the beam, escape/bounding radii route the chains), and
  // the fold twin above set the convention: the shading descent feeds
  // colors only, so the value folds are trimmed rather than mirrored.
  // Plain params.maxDepth on purpose, like the fold twin.
  const affineHitInfoText = /* wgsl */ `// Affine hit-info descent (surface-material.ts's affine shading
// overload): the width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4
// validity spill, sector-major enumeration — feeding colors
// only (the value side never steers it; see the generator comment).
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let q = vec3f(
    dot(params.finalM0, p) + params.finalT0,
    dot(params.finalM1, p) + params.finalT1,
    dot(params.finalM2, p) + params.finalT2,
  );
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  let R = params.boundingRadius;
${
  condensationShapes
    ? `  var best = 1e30;
  var aR = length(q - params.boundCenter);
`
    : ""
}  var aQ = q;
  var aScale = 1.0;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec3f(0.0);
  var bScale = 1.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  var bR = 0.0;\n" : ""}  var bLive = false;
  var v1Q = vec3f(0.0);
  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec3f(0.0);
  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
${condensationShapes ? "  var bandEnded = false;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "depth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "depth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "depth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "depth", "best", "v2State")}    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;
`
    : ""
}    var c1Key = 1e30;
    var c1Q = vec3f(0.0);
    var c1Scale = 1.0;
    var c1R = 0.0;
${condensationShapes ? "    var c1Cert = 0.0;\n" : ""}    var c1Map = 0u;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec3f(0.0);
    var c2Scale = 1.0;
    var c2R = 0.0;
${condensationShapes ? "    var c2Cert = 0.0;\n" : ""}    var c3Key = 1e30;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    var c3Q = vec3f(0.0);
    var c3Scale = 1.0;
    var c3R = 0.0;
${condensationShapes ? "    var c3Cert = 0.0;\n" : ""}    var c4Key = 1e30;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Q = vec3f(0.0);
    var c4Scale = 1.0;
    var c4R = 0.0;
${condensationShapes ? "    var c4Cert = 0.0;\n" : ""}${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}    for (var c = 0u; c < 4u; c++) {
      var pQ = vec3f(0.0);
      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
      // Sector sweep: sector-major enumeration, the expanded
      // slot list's order, so ladder tie-breaks match the oracle's.
      var sQ = pQ;
      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector(sQ);
        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let img = mapApply(m, mapUnpost(m, sQ));
          let r = length(img - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"});
          let key = pScale * (r - ${stateBounds ? "stateRadiusOf(j, R)" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}${condensationHitFold("img", "childScale", "depth + 1u", "best", "childState")}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : ""}          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii flow through — the spill
          // ladder routes on them.
          var eKey = key;
          var eQ = img;
          var eScale = childScale;
          var eR = r;
${chaos ? "          var eState = childState;\n" : ""}
${condensationShapes ? "          var eCert = cert;\n" : ""}          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = c1Key;
            c2Q = c1Q;
            c2Scale = c1Scale;
            c2R = c1R;
${chaos ? "            c2State = c1State;\n" : ""}
${condensationShapes ? "            c2Cert = c1Cert;\n" : ""}            c1Key = key;
            c1Q = img;
            c1Scale = childScale;
            c1R = r;
${chaos ? "            c1State = childState;\n" : ""}
${condensationShapes ? "            c1Cert = cert;\n" : ""}            c1Map = j;
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = key;
            c2Q = img;
            c2Scale = childScale;
            c2R = r;
${chaos ? "            c2State = childState;\n" : ""}
${condensationShapes ? "            c2Cert = cert;\n" : ""}          }
          if (eKey < c3Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = c3Key;
            c4Q = c3Q;
            c4Scale = c3Scale;
            c4R = c3R;
${chaos ? "            c4State = c3State;\n" : ""}
${condensationShapes ? "            c4Cert = c3Cert;\n" : ""}            c3Key = eKey;
            c3Q = eQ;
            c3Scale = eScale;
            c3R = eR;
${chaos ? "            c3State = eState;\n" : ""}
${
  condensationShapes
    ? `            c3Cert = eCert;
            eKey = tKey;
            eQ = tQ;
            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          } else if (eKey < c4Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = eKey;
            c4Q = eQ;
            c4Scale = eScale;
            c4R = eR;
${chaos ? "            c4State = eState;\n" : ""}
${
  condensationShapes
    ? `            c4Cert = eCert;
            eKey = tKey;
            eQ = tQ;
            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          }
${
  condensationShapes
    ? `          if (eR > ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, eR, eScale, depth + 1u${chaos ? ", eState" : ""}));
          } else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            // One level short of the band's opening the stamp expansion
            // folds the first enabled stamps' real terms instead of the
            // invariant-ball terminal; deeper pre-band levels keep the
            // ball terminal.
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? "stateRadiusOf(eState, R)" : "R"}));
            }
          }
`
    : ""
}        }
      }
    }
    if (depth == 0u) {
      info.firstChoice = i32(c1Map);
    }
    trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
    info.rings = min(info.rings, c1R / R);
    info.sheets = min(info.sheets, abs(c1Q.y) / R);
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
${
  condensationShapes
    ? `      if (c1R > ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
`
    : `      if (c1R <= ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
`
}        aQ = c1Q;
        aScale = c1Scale;
${chaos ? "        aState = c1State;\n" : ""}
${condensationShapes ? "        aR = c1R;\n" : ""}        aLive = true;
      }
    }
    if (c2Key < 1e29) {
${
  condensationShapes
    ? `      if (c2R > ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
`
    : `      if (c2R <= ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
`
}        bQ = c2Q;
        bScale = c2Scale;
${chaos ? "        bState = c2State;\n" : ""}
${condensationShapes ? "        bR = c2R;\n" : ""}        bLive = true;
      }
    }
    if (c3Key < 1e29) {
${
  condensationShapes
    ? `      if (c3R > ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, c3R, c3Scale, depth + 1u${chaos ? ", c3State" : ""}));
        }
      } else {
`
    : `      if (c3R <= ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
`
}        v1Q = c3Q;
        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
${
  condensationShapes
    ? `      if (c4R > ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, c4R, c4Scale, depth + 1u${chaos ? ", c4State" : ""}));
        }
      } else {
`
    : `      if (c4R <= ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
`
}        v2Q = c4Q;
        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "params.maxDepth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "params.maxDepth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "params.maxDepth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "params.maxDepth", "best", "v2State")}  if (aLive && !bandEnded) {
    best = min(best, aScale * (aR - ${stateBounds ? "stateRadiusOf(aState, R)" : "R"}));
  }
  if (bLive && !bandEnded) {
    best = min(best, bScale * (bR - ${stateBounds ? "stateRadiusOf(bState, R)" : "R"}));
  }
`
    : ""
}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
${condensationRootAttribution("best")}${emitterOnlyTrap}  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(q, 0.0);` : ""}
  return info;
}`;

  // THE 4D CORES' PROLOGUE — one text, four bodies (the affine4 ladder,
  // the fold4 frontier and both hit-info twins), for renameToProbe's
  // reason: view -> attractor frame (the 4D GLSL's uInvRotor line), the
  // slice-thickness slab seed, then the affine final lens.
  //
  // Under the LENS the wrapper owns that lift instead
  // (module doc, THE FOLD-LENS WRAPPER): the sweep lifts ONCE and hands
  // each branch's transported query straight in, so the core's signature
  // takes the 4D point (and, under a slab, its half-extent) rather than
  // the view-frame vec3f. The final-lens lines STAY — `buildSurfaceDE4`
  // keeps `final` null whenever `foldFinal` is set, so the packer packs
  // final4M/final4T IDENTITY/0 and these dot-products reproduce their
  // arguments bit for bit — which keeps the rest of every body the
  // no-lens body's own text.
  const core4Params = (arg: string, slabExt: boolean, lens: boolean): string =>
    !lens
      ? `${arg}: vec3f`
      : slabExt
        ? "qIn: vec4f, qExt: vec4f"
        : "qIn: vec4f";
  const lift4Text = (
    arg: string,
    comment: string,
    slabExt: boolean,
    externalLift: boolean,
  ): string =>
    externalLift
      ? `${
          slabCover && !lens
            ? `  // The cover wrapper owns the view lift and hands this point body
  // already-lifted attractor-frame samples (THE SLAB COVER): every call is
  // a POINT query, so no half-extent is threaded here.`
            : `  // The lens wrapper lifted this query into the attractor frame and
  // transported it through ONE inverse fold branch (its half-extent too,
  // under a slab), so the core opens on the 4D point it would
  // otherwise derive.`
        } The affine final lens below is the packer's
  // IDENTITY under a foldFinal, left in place so the rest of this body
  // stays the no-lens body's own text.
  var q = qIn;
${
  slabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var ext = qExt;
`
    : ``
}  q = finalApply4(q);
${
  slabExt
    ? `  if (segment) {
    ext = finalApplyLinear4(ext);
  }
`
    : ``
}`
      : `${comment}  var q = rotorInvApply4(vec4f(${arg}, params.w0));
${
  slabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var ext = vec4f(0.0);
  if (segment) {
    ext = rotorInvWCol4() * params.sliceHalfW;
  }
`
    : ``
}  q = finalApply4(q);
${
  slabExt
    ? `  if (segment) {
    ext = finalApplyLinear4(ext);
  }
`
    : ``
}`;

  // 4D hit-info: surface-material-4d.ts's shading
  // overload (the out-param surfaceDE), trajectory term for term — the
  // width-4 refined ladder behind the SAME view lift as the value body,
  // under the colors-only convention the fold/affine twins set: best and
  // refinedCert never steer the ladder (keys route the beam,
  // escape/bounding radii route the chains), and the GLSL overload's
  // returned distance is exactly the value side trimmed here. Plain
  // params.maxDepth on purpose, like the other twins.
  const affine4HitInfoText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// 4D hit-info descent (surface-material-4d.ts's shading overload): the
// width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4 validity
// spill, sector-major enumeration, one vec4f half-extent per register —
// behind the value body's view lift, feeding colors only
// (the value side never steers it; see the generator comment).
`
      : `// 4D hit-info descent (surface-material-4d.ts's shading overload): the
// width-4 ladder's TRAJECTORY — top-2 beam + rank-3/4 validity
// spill, sector-major enumeration — behind the value body's view lift,
// feeding colors only (the value side never steers it; see the
// generator comment). Under slabExt=false (the register-pressure probe):
// no half-extent registers — every radius below is a plain length.
`
  }fn surfaceDEHitInfo(${core4Params(
    "p",
    slabExt,
    core4ExternalLift,
  )}, li: u32) -> SurfaceHitInfo {
${lift4Text("p", "", slabExt, core4ExternalLift)}  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  let R = params.boundingRadius;
${
  condensationShapes
    ? `  var best = 1e30;
  var aR = ${slabExt ? "segmentRadius4(q, ext)" : "length(q)"};
`
    : ""
}  var aQ = q;
${
  slabExt
    ? `  var aExt = ext;
`
    : ``
}  var aScale = 1.0;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec4f(0.0);
${
  slabExt
    ? `  var bExt = vec4f(0.0);
`
    : ``
}  var bScale = 1.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  var bR = 0.0;\n" : ""}  var bLive = false;
  var v1Q = vec4f(0.0);
${
  slabExt
    ? `  var v1Ext = vec4f(0.0);
`
    : ``
}  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec4f(0.0);
${
  slabExt
    ? `  var v2Ext = vec4f(0.0);
`
    : ``
}  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
${condensationShapes ? "  var bandEnded = false;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "depth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "depth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "depth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "depth", "best", "v2State")}    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;
`
    : ""
}    var c1Key = 1e30;
    var c1Q = vec4f(0.0);
${
  slabExt
    ? `    var c1Ext = vec4f(0.0);
`
    : ``
}    var c1Scale = 1.0;
    var c1R = 0.0;
${condensationShapes ? "    var c1Cert = 0.0;\n" : ""}    var c1Map = 0u;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec4f(0.0);
${
  slabExt
    ? `    var c2Ext = vec4f(0.0);
`
    : ``
}    var c2Scale = 1.0;
    var c2R = 0.0;
${condensationShapes ? "    var c2Cert = 0.0;\n" : ""}    var c3Key = 1e30;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    var c3Q = vec4f(0.0);
${
  slabExt
    ? `    var c3Ext = vec4f(0.0);
`
    : ``
}    var c3Scale = 1.0;
    var c3R = 0.0;
${condensationShapes ? "    var c3Cert = 0.0;\n" : ""}    var c4Key = 1e30;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Q = vec4f(0.0);
${
  slabExt
    ? `    var c4Ext = vec4f(0.0);
`
    : ``
}    var c4Scale = 1.0;
    var c4R = 0.0;
${condensationShapes ? "    var c4Cert = 0.0;\n" : ""}${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}    for (var c = 0u; c < 4u; c++) {
      var pQ = vec4f(0.0);
${
  slabExt
    ? `      var pExt = vec4f(0.0);
`
    : ``
}      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
${
  slabExt
    ? `        pExt = aExt;
`
    : ``
}        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
${
  slabExt
    ? `        pExt = bExt;
`
    : ``
}        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
${
  slabExt
    ? `        pExt = v1Ext;
`
    : ``
}        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
${
  slabExt
    ? `        pExt = v2Ext;
`
    : ``
}        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
${
  slabExt
    ? `      // Sector sweep: sector-major enumeration, the
      // expansion's order, so ladder tie-breaks match the oracle's; the
      // half-extent turns through the same backward step (an isometry
      // maps segments to segments).
`
    : `      // Sector sweep: sector-major enumeration, the
      // expansion's order, so ladder tie-breaks match the oracle's.
`
}      var sQ = pQ;
${
  slabExt
    ? `      var sExt = pExt;
`
    : ``
}      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector4(sQ);
${
  slabExt
    ? `          if (segment) {
            sExt = stepSector4(sExt);
          }
`
    : ``
}        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `          var imgExt = vec4f(0.0);
          if (segment) {
            imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
          }
          let r = ${stateBounds ? "select(\n            length(img - stateCenterOf4(j, vec4f(0.0))),\n            segmentRadius4(img, imgExt),\n            segment,\n          )" : "segmentRadius4(img, imgExt)"};
${stateBounds ? `          let boundR = select(R, stateRadiusOf4(j, R), !segment);\n` : ""}`
    : `          let r = length(${stateBounds ? "img - stateCenterOf4(j, vec4f(0.0))" : "img"});${stateBounds ? `\n          let boundR = stateRadiusOf4(j, R);` : ""}
`
}          let key = pScale * (r - ${stateBounds ? "boundR" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `${condensationHitFold("img", "childScale", "depth + 1u", "best", "childState")}          let cert = select(childScale * (r - ${stateBounds ? "stateRadiusOf4(j, R)" : "R"}), 1e30, lastLevel);
`
    : ""
}${
    slabExt
      ? `          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii and extents flow through —
          // the spill ladder routes on radii, the chains descend the
          // extents.
`
      : `          // Top-2 insert-shift; the displaced tuple (or the candidate
          // itself) spills into the rank-3/4 ladder. Certificates are
          // value-side and trimmed; radii flow through — the spill
          // ladder routes on radii.
`
  }          var eKey = key;
          var eQ = img;
${
  slabExt
    ? `          var eExt = imgExt;
`
    : ``
}          var eScale = childScale;
          var eR = r;
${chaos ? "          var eState = childState;\n" : ""}
${condensationShapes ? "          var eCert = cert;\n" : ""}          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = c1Key;
            c2Q = c1Q;
${
  slabExt
    ? `            c2Ext = c1Ext;
`
    : ``
}            c2Scale = c1Scale;
            c2R = c1R;
${chaos ? "            c2State = c1State;\n" : ""}
${condensationShapes ? "            c2Cert = c1Cert;\n" : ""}            c1Key = key;
            c1Q = img;
${
  slabExt
    ? `            c1Ext = imgExt;
`
    : ``
}            c1Scale = childScale;
            c1R = r;
${chaos ? "            c1State = childState;\n" : ""}
${condensationShapes ? "            c1Cert = cert;\n" : ""}            c1Map = j;
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
${chaos ? "            eState = c2State;\n" : ""}
${condensationShapes ? "            eCert = c2Cert;\n" : ""}            c2Key = key;
            c2Q = img;
${
  slabExt
    ? `            c2Ext = imgExt;
`
    : ``
}            c2Scale = childScale;
            c2R = r;
${chaos ? "            c2State = childState;\n" : ""}
${condensationShapes ? "            c2Cert = cert;\n" : ""}          }
          if (eKey < c3Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
${slabExt ? "            let tExt = c4Ext;\n" : ""}            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = c3Key;
            c4Q = c3Q;
${
  slabExt
    ? `            c4Ext = c3Ext;
`
    : ``
}            c4Scale = c3Scale;
            c4R = c3R;
${chaos ? "            c4State = c3State;\n" : ""}
${condensationShapes ? "            c4Cert = c3Cert;\n" : ""}            c3Key = eKey;
            c3Q = eQ;
${
  slabExt
    ? `            c3Ext = eExt;
`
    : ``
}            c3Scale = eScale;
            c3R = eR;
${chaos ? "            c3State = eState;\n" : ""}
${
  condensationShapes
    ? `            c3Cert = eCert;
            eKey = tKey;
            eQ = tQ;
${slabExt ? "            eExt = tExt;\n" : ""}            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          } else if (eKey < c4Key) {
${
  condensationShapes
    ? `            let tKey = c4Key;
            let tQ = c4Q;
${slabExt ? "            let tExt = c4Ext;\n" : ""}            let tScale = c4Scale;
            let tR = c4R;
${chaos ? "            let tState = c4State;\n" : ""}
            let tCert = c4Cert;
`
    : ""
}            c4Key = eKey;
            c4Q = eQ;
${
  slabExt
    ? `            c4Ext = eExt;
`
    : ``
}            c4Scale = eScale;
            c4R = eR;
${chaos ? "            c4State = eState;\n" : ""}
${
  condensationShapes
    ? `            c4Cert = eCert;
            eKey = tKey;
            eQ = tQ;
${slabExt ? "            eExt = tExt;\n" : ""}            eScale = tScale;
            eR = tR;
${chaos ? "            eState = tState;\n" : ""}
            eCert = tCert;
`
    : ""
}          }
${
  condensationShapes
    ? `          if (eR > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, ${slabExt ? "eExt, " : ""}eR, eScale, depth + 1u${chaos ? ", eState" : ""}));
          } else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            // One level short of the band's opening the stamp expansion
            // folds the first enabled stamps' real terms instead of the
            // invariant-ball terminal; deeper pre-band levels keep the
            // ball terminal.
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"}));
            }
          }
`
    : ""
}        }
      }
    }
    if (depth == 0u) {
      info.firstChoice = i32(c1Map);
    }
    trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
${
  slabExt
    ? `    // Under a slab query rings rides the SEGMENT radius (c1R is one);
    // sheets keeps reading the segment's CENTRE y by design — a shading
    // extra, and a coordinate is what the plane trap wants.
`
    : ``
}    info.rings = min(info.rings, c1R / R);
    info.sheets = min(info.sheets, abs(c1Q.y) / R);
${
  slabExt
    ? `    // Overwritten, not min-tracked: the deepest level's winner is the
    // honest place along the slab segment (the GLSL twin's rule).
    info.sStar = segmentS4(c1Q, c1Ext);
`
    : ``
}    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
${
  condensationShapes
    ? `      if (c1R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
`
    : `      if (c1R <= ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
`
}        aQ = c1Q;
${
  slabExt
    ? `        aExt = c1Ext;
`
    : ``
}        aScale = c1Scale;
${chaos ? "        aState = c1State;\n" : ""}
${condensationShapes ? "        aR = c1R;\n" : ""}        aLive = true;
      }
    }
    if (c2Key < 1e29) {
${
  condensationShapes
    ? `      if (c2R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
`
    : `      if (c2R <= ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
`
}        bQ = c2Q;
${
  slabExt
    ? `        bExt = c2Ext;
`
    : ``
}        bScale = c2Scale;
${chaos ? "        bState = c2State;\n" : ""}
${condensationShapes ? "        bR = c2R;\n" : ""}        bLive = true;
      }
    }
    if (c3Key < 1e29) {
${
  condensationShapes
    ? `      if (c3R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, ${slabExt ? "c3Ext, " : ""}c3R, c3Scale, depth + 1u${chaos ? ", c3State" : ""}));
        }
      } else {
`
    : `      if (c3R <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
`
}        v1Q = c3Q;
${
  slabExt
    ? `        v1Ext = c3Ext;
`
    : ``
}        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
${
  condensationShapes
    ? `      if (c4R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, ${slabExt ? "c4Ext, " : ""}c4R, c4Scale, depth + 1u${chaos ? ", c4State" : ""}));
        }
      } else {
`
    : `      if (c4R <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
`
}        v2Q = c4Q;
${
  slabExt
    ? `        v2Ext = c4Ext;
`
    : ``
}        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
${
  condensationShapes
    ? `${condensationLiveHitFold("aLive", "aQ", "aScale", "params.maxDepth", "best", "aState")}${condensationLiveHitFold("bLive", "bQ", "bScale", "params.maxDepth", "best", "bState")}${condensationLiveHitFold("v1Live", "v1Q", "v1Scale", "params.maxDepth", "best", "v1State")}${condensationLiveHitFold("v2Live", "v2Q", "v2Scale", "params.maxDepth", "best", "v2State")}  if (aLive && !bandEnded) {
    best = min(best, aScale * (aR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(aState, R), !segment)" : "stateRadiusOf4(aState, R)") : "R"}));
  }
  if (bLive && !bandEnded) {
    best = min(best, bScale * (bR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(bState, R), !segment)" : "stateRadiusOf4(bState, R)") : "R"}));
  }
`
    : ""
}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
${condensationRootAttribution("best")}${emitterOnlyTrap}  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern && !lens && !slabCover ? `  info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));` : ""}
  return info;
}`;

  // 4D FOLD hit-info descent: the 3D fold twin's
  // GREEDY width-1 chain — at each level the smallest floored-key
  // candidate over every (sector, map, BRANCH) triple — one dimension
  // up, behind the value body's view lift. Colors only (the value side
  // never steers it), so no frontier, no prunes and no shell
  // certificate on the mid-branch guard, exactly the 3D fold hit-info's
  // conventions; plain params.maxDepth, like every other hit-info body.
  const fold4HitInfoText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// 4D fold hit-info descent (surface-de-4d.ts's descendFold4
// trajectory, the 3D fold hit-info's shape one dimension up): a greedy
// width-1 chain over every (sector, map, branch) triple, one vec4f
// half-extent riding beside the chain point, feeding colors
// only. Branch fans 81/3/243 (foldBranchCount4).
`
      : `// 4D fold hit-info descent (surface-de-4d.ts's descendFold4
// trajectory, the 3D fold hit-info's shape one dimension up): a greedy
// width-1 chain over every (sector, map, branch) triple, feeding colors
// only. Branch fans 81/3/243 (foldBranchCount4). Under slabExt=false
// (the register-pressure probe): no half-extent registers — every radius
// below is a plain length.
`
  }fn surfaceDEHitInfo(${core4Params(
    "p",
    slabExt,
    core4ExternalLift,
  )}, li: u32) -> SurfaceHitInfo {
${lift4Text("p", "", slabExt, core4ExternalLift)}  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  var trapAcc = 0.0;
  var trapNorm = 0.0;
  var trapW = 1.0;
  var chQ = q;
${
  slabExt
    ? `  var chExt = ext;
`
    : ``
}  var chScale = 1.0;
  var chFloor = 0.0;
${chaos ? "  var chState = CHAOS_WILDCARD;\n" : ""}
  var live = true;
  let R = params.boundingRadius;
${condensationShapes ? "  var condensationBest = 1e30;\n" : ""}${condensationRootDecl}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!live) {
      break;
    }
${condensationHitFold("chQ", "chScale", "depth", "condensationBest", "chState")}    var lbKey = 1e30;
    var lbMap = 0u;
    var lbR = 0.0;
    var lbAbsY = 0.0;
    var lbQ = vec4f(0.0);
${
  slabExt
    ? `    var lbExt = vec4f(0.0);
`
    : ``
}    var lbScale = 1.0;
    var lbFloor = 0.0;
${chaos ? "    var lbState = CHAOS_WILDCARD;\n" : ""}
    let pScale = chScale;
    let pFloor = chFloor;
${chaos ? "    let pState = chState;\n" : ""}
    var sQ = chQ;
${
  slabExt
    ? `    var sExt = chExt;
`
    : ``
}    for (var k = 0u; k < params.symOrder; k++) {
      if (k > 0u) {
        sQ = stepSector4(sQ);
${
  slabExt
    ? `        if (segment) {
          sExt = stepSector4(sExt);
        }
`
    : ``
}      }
      for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("        ")}${
    chaos
      ? `        if (!chaosAllows(j, pState)) {
          continue;
        }
`
      : ""
  }
        let m = maps[j];
        let kind = u32(m.p0.w);
        var branchCount = 1u;
        if (kind == 1u) {
          branchCount = 81u;
        } else if (kind == 2u) {
          branchCount = 3u;
        } else if (kind == 3u) {
          branchCount = 243u;
        }
        let mapSigma = m.p0.x;
        let absW = m.p0.z / mapSigma;
        let fr = foldRadiiOf(m.fold);
        var u = vec4f(0.0);
${
  slabExt
    ? `        var eu = vec4f(0.0);
`
    : ``
}        var ru = 0.0;
        var pre0 = vec4f(0.0);
        var pre1 = vec4f(0.0);
        var pre2 = vec4f(0.0);
        var dUp = vec4f(0.0);
        var dDn = vec4f(0.0);
        var v = vec4f(0.0);
        var sfSigma = 1.0;
        var sfRd = 0.0;
        if (kind != 0u) {
          u = mapUnpost4(m, sQ) * m.p0.y;
${
  slabExt
    ? `          if (segment) {
            // u-space is a SCALAR multiple of world space, so the
            // half-extent scales with the point and stays a segment — and
            // it rides the UN-POSTED extent, the CPU's
            // applyLinear4(postInvM, ext) before the invW scale.
            eu = mapUnpostLinear4(m, sExt) * m.p0.y;
          }
`
    : ``
}          if (kind == 1u) {
            pre0 = u;
            pre1 = fr.wall2 - u;
            pre2 = -fr.wall2 - u;
            dUp = max(u - fr.wall, vec4f(0.0));
            dDn = max(-fr.wall - u, vec4f(0.0));
${
  slabExt
    ? `            if (segment) {
              let ae = abs(eu);
              dUp = max(dUp - ae, vec4f(0.0));
              dDn = max(dDn - ae, vec4f(0.0));
            }
`
    : ``
}          } else {
            ru = length(u);
          }
        }
        for (var b = 0u; b < branchCount; b++) {
          var img: vec4f;
${
  slabExt
    ? `          var imgExt = vec4f(0.0);
`
    : ``
}          var branchSigma: f32;
          var branchRd = 0.0;
          if (kind == 0u) {
            img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `            if (segment) {
              imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
            }
`
    : ``
}            branchSigma = mapSigma;
          } else {
            if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
              var s = b;
              if (kind == 3u) {
                s = b / 81u;
              }
              if (s == 0u) {
                v = u;
                sfSigma = 1.0;
                sfRd = max(fr.fixedR - ru, 0.0);
              } else if (s == 1u) {
                v = fr.innerScale * u;
                sfSigma = fr.innerSigma;
                sfRd = max(ru - fr.outputR, 0.0);
              } else {
                if (ru < fr.midMinR) {
                  // GLSL parity: plain skip — the shading chain folds no
                  // shell certificate (there is no best to fold it into).
                  // The mandelbox box expansion is 81 wide up here.
                  if (kind == 3u) {
                    b += 80u;
                  }
                  continue;
                }
                let invR2 = fr.fixedR2 / (ru * ru);
                v = u * invR2;
                sfSigma = ru * fr.invFixedR;
                sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
              }
              if (kind == 3u) {
                pre0 = v;
                pre1 = fr.wall2 - v;
                pre2 = -fr.wall2 - v;
                dUp = max(v - fr.wall, vec4f(0.0));
                dDn = max(-fr.wall - v, vec4f(0.0));
              }
            }
            var pre: vec4f;
${
  slabExt
    ? `            var preExt = vec4f(0.0);
`
    : ``
}            if (kind == 2u) {
              pre = v;
              branchRd = sfRd;
            } else {
              // Box branch decode: per-axis preimage selectors, x
              // fastest, FOUR digits
              // (b = selX + 3*selY + 9*selZ + 27*selW).
              var bb = b;
              if (kind == 3u) {
                bb = b % 81u;
              }
              let selX = bb % 3u;
              let selY = (bb / 3u) % 3u;
              let selZ = (bb / 9u) % 3u;
              let selW = bb / 27u;
              pre = vec4f(
                select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
                select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),
              );
${
  slabExt
    ? `              if (segment) {
                preExt = vec4f(
                  select(-eu.x, eu.x, selX == 0u),
                  select(-eu.y, eu.y, selY == 0u),
                  select(-eu.z, eu.z, selZ == 0u),
                  select(-eu.w, eu.w, selW == 0u),
                );
              }
`
    : ``
}              let dd = vec4f(
                select(
                  select(dDn.x, dUp.x, selX == 1u),
                  max(dUp.x, dDn.x),
                  selX == 0u,
                ),
                select(
                  select(dDn.y, dUp.y, selY == 1u),
                  max(dUp.y, dDn.y),
                  selY == 0u,
                ),
                select(
                  select(dDn.z, dUp.z, selZ == 1u),
                  max(dUp.z, dDn.z),
                  selZ == 0u,
                ),
                select(
                  select(dDn.w, dUp.w, selW == 1u),
                  max(dUp.w, dDn.w),
                  selW == 0u,
                ),
              );
              let boxRd = length(dd);
              if (kind == 1u) {
                branchRd = boxRd;
              } else {
                branchRd = max(sfRd, sfSigma * boxRd);
              }
            }
            img = mapApply4(m, pre);
${
  slabExt
    ? `            if (segment) {
              imgExt = mapApplyLinear4(m, preExt);
            }
`
    : ``
}            branchSigma = m.p0.z * sfSigma;
          }
${
  slabExt
    ? `          let r = segmentRadius4(img, imgExt);
`
    : `          let r = length(img);
`
}${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}${condensationHitFold(
    "img",
    "pScale * branchSigma",
    "depth + 1u",
    "condensationBest",
    "childState",
  )}          var candFloor = pFloor;
          if (branchRd > 0.0) {
            candFloor = max(
              candFloor,
              pScale * absW * m.fold.w * branchRd,
            );
          }
          var key = pScale * (r - R);
          if (candFloor > 0.0 && candFloor > key) {
            key = candFloor;
          }
          if (key < lbKey) {
            lbKey = key;
            lbMap = j;
            lbR = r;
            lbAbsY = abs(img.y);
            lbQ = img;
${
  slabExt
    ? `            lbExt = imgExt;
`
    : ``
}            lbScale = pScale * branchSigma;
            lbFloor = candFloor;
${chaos ? "            lbState = childState;\n" : ""}
          }
        }
      }
    }
    if (lbKey >= 1e29) {
      break;
    }
    if (depth == 0u) {
      info.firstChoice = i32(lbMap);
    }
    trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;
${
  slabExt
    ? `    // Under a slab query rings rides the SEGMENT radius (lbR is one);
    // sheets keeps reading the segment's CENTRE y by design — a shading
    // extra, and a coordinate is what the plane trap wants.
`
    : ``
}    info.rings = min(info.rings, lbR / R);
    info.sheets = min(info.sheets, lbAbsY / R);
${
  slabExt
    ? `    // Overwritten, not min-tracked: the deepest level's winner is the
    // honest place along the slab segment (the GLSL twin's rule).
    info.sStar = segmentS4(lbQ, lbExt);
`
    : ``
}    if (lbR > params.escapeRadius) {
      live = false;
    } else {
      chQ = lbQ;
${
  slabExt
    ? `      chExt = lbExt;
`
    : ``
}      chScale = lbScale;
      chFloor = lbFloor;
${chaos ? "      chState = lbState;\n" : ""}
    }
  }
${
  condensationShapes
    ? `  if (live) {
${condensationHitFold("chQ", "chScale", "params.maxDepth", "condensationBest", "chState")}  }
`
    : ""
}${condensationRootAttribution("condensationBest")}  info.trap = select(0.0, trapAcc / trapNorm, trapNorm > 0.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern && !lens && !slabCover ? `  info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));` : ""}
  return info;
}`;

  // Escape hit-info (the GLSL SURFACE_ESCAPE shading overload, term for
  // term): the same forward orbit with the classic escape-time
  // extras — trap is the CONTINUOUS ESCAPE FRACTION (the
  // canonical Mandelbox palette coordinate), rings/sheets the orbit's
  // closest radial / y-plane approaches — the same trap vocabulary the
  // descent variants feed the shared color sources. firstChoice is
  // always 0 (one map). Colors-only convention (the fold twin's): the
  // GLSL overload also returns the DE, so its dr accumulator is the one
  // value-side term trimmed here.
  const escapeHitInfoText = /* wgsl */ `
// linkPostForward is DEFINED ONCE, in escapeDescentText below — every
// escape kernel (eval, march, shade) includes that text, so re-declaring
// the helper here would collide in the shade kernel (march hit-info walks
// the same links). See the descent's own comment.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let q = foldQuerySector(p);
  var v = q;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;
  var escapedAt = steps;
  // The growth factor of the link whose application produced the current
  // r — the head link's until a step has run, so a one-link document
  // reads maps[0].p0.z at every step exactly as it did before the chain.
  var growth = maps[0].p0.z;
  // And its DEGREE, 0 until a step has run — which is also what a
  // FOLD leaves here, so a fold-only chain reads the constant-factor arm
  // below at every step exactly as it did before.
  var lastPower = 0.0;${trapDecl}
  // The CHAIN TWIST's per-eval anchor — the value body's hoist, so the
  // hit-info colors exactly the geometry the value body drew.
  var twistAnchor = vec3f(0.0);
  if (params.escParams.x != 0.0) {
    twistAnchor = vec3f(
      dot(params.escM0, q) + params.escT0,
      dot(params.escM1, q) + params.escT1,
      dot(params.escM2, q) + params.escT2,
    );
  }
  for (var i = 0u; i < steps; i++) {
    if (r > params.boundingRadius) {
      escapedAt = i;
      break;
    }
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec3f(
      dot(L.r0.xyz, v) + L.r0.w,
      dot(L.r1.xyz, v) + L.r1.w,
      dot(L.r2.xyz, v) + L.r2.w,
    );
    // The FOLD family, GUARDED. The two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so a power kind has to
    // be kept out of them rather than added beside them — kind 4u
    // satisfies both \`!= 2u\` and \`!= 1u\` and would silently run both
    // folds. That hazard is this module's own doc's reason for making the
    // Mandelbulb a sixth CORE rather than a fourth kind; the guard is what
    // makes a fourth and fifth kind safe on the chain core.
    if (kind < 4u) {
      if (kind != 2u) {
        // The link's own AUTHORED box wall — escape-de.ts's foldAxis(t, wall).
        y = clamp(y, vec3f(-L.fold.z), vec3f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // ...and its own sphere shell, SQUARED on the wire exactly as
        // EscapeLink keeps it: fR2 / clamp(r2, mR2, fR2).
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
      }
    } else if (kind == 4u) {
      // The triplex 8th power — the value body's branch minus its localL,
      // which this colors-only body does not track.
      y = bulbPow8(y, dot(y, y));
    } else {
      // The quaternion square on span{1, i, j}, closed there because the
      // \`v x v\` term drops.
      y = vec3f(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
    }
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum, exactly as the value body applies it —
    // the hit-info colors what the value body's geometry drew.
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum — R·f + the hoisted anchor — exactly as
    // the value body applies it (the hit-info colors what the value
    // body's geometry drew).
    let f = linkPostForward(L, L.p0.y * y);
    if (params.escParams.x != 0.0) {
      v = vec3f(
        dot(params.escM0, f),
        dot(params.escM1, f),
        dot(params.escM2, f),
      ) + twistAnchor;
    } else {
      v = f + q;
    }
    r = length(v);
    growth = L.p0.z;
    // The DEGREE of the link that produced this r — 0 for a
    // fold, which is asymptotically affine and has no exponent to
    // multiply.
    lastPower = select(select(0.0, 2.0, kind == 5u), ${BULB_POWER}.0, kind == 4u);
    info.rings = min(info.rings, r / params.boundingRadius);
    info.sheets = min(info.sheets, abs(v.y) / params.boundingRadius);${trapStep(
      "v",
      "i",
    )}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The CONTINUOUS escape count — the GLSL arm's escFrac term for
  // term (see surface-material.ts for why the raw integer reads as confetti).
  // Normalized by params.maxDepth, NOT by the chain's maxDepth * n step
  // budget, which would confine a long chain to the bottom of its palette
  // ramp; the GLSL arm carries the argument.
  //
  // Which interpolant reads the terminal radius depends on the
  // link that produced it. A fold grows by a constant factor, so the
  // ratio of logs linearises it; a power map multiplies the exponent,
  // so the count is \`log(log r / log R) / log d\` — the bulb core's own
  // expression, with the link's degree in place of its 8.
  var escFrac = 0.0;
  if (escapedAt < steps) {
    if (lastPower > 1.0) {
      escFrac = clamp(log(log(r) / log(params.boundingRadius)) / log(lastPower), 0.0, 1.0);
    } else if (growth > 1.0) {
      escFrac = clamp(log(r / params.boundingRadius) / log(growth), 0.0, 1.0);
    }
  }
  info.trap =
    clamp((f32(escapedAt) - escFrac) / f32(params.maxDepth), 0.0, 1.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);${trapFinal}
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // Escape4 hit-info: the escape hit-info over vec4f, behind
  // the same lift its value body uses. Every shading quantity is the 3D
  // one's — the continuous escape fraction with its two interpolants,
  // rings and sheets off the orbit's closest radial / y-plane approaches
  // — with the bulb branch gone (the gate refuses a triplex power) and
  // the quaternion square in its FULL form. `sheets` still reads `v.y`:
  // the orbit runs in the ATTRACTOR frame, exactly as the 4D descents'
  // colour sources do.
  const escape4HitInfoText = /* wgsl */ `
// linkPostForward4 is DEFINED ONCE, in escape4DescentText below — the
// 3D escape hit-info's rule (redeclaring it here would collide in the
// shade kernel, whose march hit-info walks the same links).
fn surfaceDEHitInfo(${tiling ? "qIn: vec4f" : "p: vec3f"}, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let q = foldQuerySector4(${tiling ? "qIn" : "liftEscape4(p)"});
  var v = q;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;
  var escapedAt = steps;
  var growth = maps[0].p0.z;
  var lastPower = 0.0;${trapDecl}
  // The CHAIN TWIST's per-eval anchor — the 4D value body's hoist.
  var twistAnchor4 = vec4f(0.0);
  if (params.esc4Params.y != 0.0) {
    twistAnchor4 = vec4f(
      dot(params.esc4TwistR0, q) + params.esc4TwistB.x,
      dot(params.esc4TwistR1, q) + params.esc4TwistB.y,
      dot(params.esc4TwistR2, q) + params.esc4TwistB.z,
      dot(params.esc4TwistR3, q) + params.esc4TwistB.w,
    );
  }
  for (var i = 0u; i < steps; i++) {
    if (r > params.boundingRadius) {
      escapedAt = i;
      break;
    }
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec4f(dot(L.r0, v), dot(L.r1, v), dot(L.r2, v), dot(L.r3, v)) + L.t;
    if (kind < 4u) {
      if (kind != 2u) {
        y = clamp(y, vec4f(-L.fold.z), vec4f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
      }
    } else {
      y = vec4f(
        y.x * y.x - y.y * y.y - y.z * y.z - y.w * y.w,
        2.0 * y.x * y.y,
        2.0 * y.x * y.z,
        2.0 * y.x * y.w,
      );
    }
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum — R·f + the hoisted anchor — exactly as
    // the value body applies it (the hit-info colors what the value
    // body's geometry drew).
    let f = linkPostForward4(L, L.p0.y * y);
    if (params.esc4Params.y != 0.0) {
      v = vec4f(
        dot(params.esc4TwistR0, f),
        dot(params.esc4TwistR1, f),
        dot(params.esc4TwistR2, f),
        dot(params.esc4TwistR3, f),
      ) + twistAnchor4;
    } else {
      v = f + q;
    }
    r = length(v);
    growth = L.p0.z;
    lastPower = select(0.0, 2.0, kind == 5u);
    info.rings = min(info.rings, r / params.boundingRadius);
    info.sheets = min(info.sheets, abs(v.y) / params.boundingRadius);${trapStep(
      "v.xyz",
      "i",
    )}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  var escFrac = 0.0;
  if (escapedAt < steps) {
    if (lastPower > 1.0) {
      escFrac = clamp(log(log(r) / log(params.boundingRadius)) / log(lastPower), 0.0, 1.0);
    } else if (growth > 1.0) {
      escFrac = clamp(log(r / params.boundingRadius) / log(growth), 0.0, 1.0);
    }
  }
  info.trap =
    clamp((f32(escapedAt) - escFrac) / f32(params.maxDepth), 0.0, 1.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);${trapFinal}
${pattern ? `  info.source4 = ${tiling ? "q" : "liftEscape4(p)"};` : ""}
  return info;
}`;

  // Bulb hit-info (the GLSL SURFACE_BULB shading overload, term for
  // term): the same forward triplex-power orbit with the escape
  // family's shading extras — trap is the CONTINUOUS escape count in the
  // POWER-map form (see the value body's derivation), rings/sheets the
  // orbit's closest radial / y-plane approaches, normalized by the ORBIT's
  // own ball (the bailout) rather than the query-space marching radius the
  // escape arm could use for both. firstChoice is always 0 (one map).
  // Colors-only convention (every hit-info body's): the estimate's dr
  // accumulator is the one value-side term trimmed here.
  const bulbHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let bail = params.bulbParams.y;
  let c = vec3f(
    dot(params.bulbM0, p) + params.bulbT0,
    dot(params.bulbM1, p) + params.bulbT1,
    dot(params.bulbM2, p) + params.bulbT2,
  );
  // The CHAIN TWIST's per-step affine, the value body's branch term for
  // term — the hit-info colors what the value body's geometry drew.
  var stepM0 = params.bulbM0;
  var stepM1 = params.bulbM1;
  var stepM2 = params.bulbM2;
  var stepC = c;
  if (params.bulbParams.z != 0.0) {
    stepM0 = params.finalM0;
    stepM1 = params.finalM1;
    stepM2 = params.finalM2;
    stepC = vec3f(
      dot(params.finalM0, p) + params.finalT0,
      dot(params.finalM1, p) + params.finalT1,
      dot(params.finalM2, p) + params.finalT2,
    );
  }
  var y = c;
  var r2 = dot(y, y);
  var r = sqrt(r2);
  var escapedAt = params.maxDepth;${trapDecl}
  for (var i = 0u; i < params.maxDepth; i++) {
    if (r > bail) {
      escapedAt = i;
      break;
    }
    let v = bulbPow8(y, r2);
    y = vec3f(dot(stepM0, v), dot(stepM1, v), dot(stepM2, v)) + stepC;
    r2 = dot(y, y);
    r = sqrt(r2);
    info.rings = min(info.rings, r / bail);
    info.sheets = min(info.sheets, abs(y.y) / bail);${trapStep("y", "i")}
  }
  // The continuous escape count for a POWER map, the GLSL
  // arm's escFrac term for term: r grows as r^n, not by a constant
  // factor, so the fold arm's log(r/R)/log(growth) is the wrong
  // interpolant here and the classic log(log r / log R)/log n is the
  // right one. Guarded on having escaped at all and on a bailout above 1
  // (BULB_BAILOUT_FLOOR is 4, so log(bail) is comfortably positive).
  var escFrac = 0.0;
  if (escapedAt < params.maxDepth && bail > 1.0) {
    escFrac = clamp(log(log(r) / log(bail)) / log(${BULB_POWER}.0), 0.0, 1.0);
  }
  info.trap = clamp((f32(escapedAt) - escFrac) / f32(params.maxDepth), 0.0, 1.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);${trapFinal}
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The menger hit-info: the carve chain's colors-only twin — the
  // winning level's fraction (mengerTrap, normalized by the FULL level
  // count in menParams.x, not the clamped maxDepth), plus the
  // escape/bulb bodies' rings/sheets vocabulary on the carve's twisted
  // orbit: the closest radial and y-plane approaches of the twisted
  // coordinate, measured AFTER the twist and BEFORE the fold at every
  // level, normalized by the box ball. firstChoice stays 0 — the carve
  // chooses no map (the chain applies no per-map selection). The
  // liftMenger4/mengerBoxDistance4/mengerSawtooth4 helpers are emitted
  // inside the menger4 descent block only; WGSL allows the module-scope
  // forward reference (the escape4 hit-info's own liftEscape4 call).
  const mengerHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  var d = mengerBoxDistance(p);
  var qx = p.x;
  var qy = p.y;
  var qz = p.z;
  var s = 1.0;
  var level = 0u;
  let twist = params.menParams.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec3f(qx, qy, qz);
      qx = dot(params.menM0, t) + params.menT0;
      qy = dot(params.menM1, t) + params.menT1;
      qz = dot(params.menM2, t) + params.menT2;
    }
    info.rings = min(info.rings, length(vec3f(qx, qy, qz)) / params.boundingRadius);
    info.sheets = min(info.sheets, abs(qy) / params.boundingRadius);
    let ax = mengerSawtooth(qx * s) - 1.0;
    let ay = mengerSawtooth(qy * s) - 1.0;
    let az = mengerSawtooth(qz * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let da = max(rx, ry);
    let db = max(ry, rz);
    let dc = max(rz, rx);
    let c = (min(da, min(db, dc)) - 1.0) / s;
    if (c > d) {
      d = c;
      level = i;
    }
  }
  // The winning level's fraction — the CPU oracle's mengerTrap, which
  // normalizes by the FULL level count (de.levels) while the loop above
  // runs the preview-clamped maxDepth. 0 for a single-level carve, both
  // here and there.
  info.trap = select(
    0.0,
    clamp(f32(level) / (params.menParams.x - 1.0), 0.0, 1.0),
    params.menParams.x > 1.5,
  );
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The menger4 hit-info: the 3D one behind the view lift — the same
  // winning-level trap (the FULL level count in men4Params.x), rings and
  // sheets off the twisted orbit's closest approaches. `sheets` still
  // reads q.y: the carve runs in the ATTRACTOR frame, exactly as the 4D
  // escape orbit's own does.
  const menger4HitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${tilingCtorArg}${balloonCtorArg});
  let p4 = liftMenger4(p);
  var d = mengerBoxDistance4(p4);
  var qx = p4.x;
  var qy = p4.y;
  var qz = p4.z;
  var qw = p4.w;
  var s = 1.0;
  var level = 0u;
  let twist = params.men4Params.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec4f(qx, qy, qz, qw);
      qx = dot(params.men4TwistR0, t) + params.men4TwistB.x;
      qy = dot(params.men4TwistR1, t) + params.men4TwistB.y;
      qz = dot(params.men4TwistR2, t) + params.men4TwistB.z;
      qw = dot(params.men4TwistR3, t) + params.men4TwistB.w;
    }
    info.rings = min(info.rings, length(vec4f(qx, qy, qz, qw)) / params.boundingRadius);
    info.sheets = min(info.sheets, abs(qy) / params.boundingRadius);
    let ax = mengerSawtooth4(qx * s) - 1.0;
    let ay = mengerSawtooth4(qy * s) - 1.0;
    let az = mengerSawtooth4(qz * s) - 1.0;
    let aw = mengerSawtooth4(qw * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let rw = abs(1.0 - 3.0 * abs(aw));
    let c =
      (max(
        min(rx, ry),
        max(
          min(rx, rz),
          max(
            min(rx, rw),
            max(min(ry, rz), max(min(ry, rw), min(rz, rw))),
          ),
        ),
      ) -
        1.0) /
      s;
    if (c > d) {
      d = c;
      level = i;
    }
  }
  info.trap = select(
    0.0,
    clamp(f32(level) / (params.men4Params.x - 1.0), 0.0, 1.0),
    params.men4Params.x > 1.5,
  );
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The sphaira hit-info: the scan fold's colors-only twin — firstChoice
  // is the fold's LAST-MOVE FACE (the per-face color source; the
  // kernel-side clamp puts a never-moved fold in slot 0, a measure-zero
  // attribution — the CPU hit carries −1), trap the move count over
  // SPHAIRAHEDRON_TRAP_NORM (the study's depth-color arm on the app
  // ramp), rings/sheets the fold's closest radial / y-plane approaches
  // over the pass ends, normalized by the bounding radius (the menger
  // vocabulary on the scan). The fold helper is SHARED with the value
  // body, so the attribution cannot drift between the two callers.
  const sphairaHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  let f = sphairaFold3(p);
  info.firstChoice = max(f.lastFace, 0);
  info.trap = clamp(f32(f.moves) / ${SPHAIRAHEDRON_TRAP_NORM}.0, 0.0, 1.0);
  info.rings = clamp(f.minR / params.boundingRadius, 0.0, 1.0);
  info.sheets = clamp(f.minY / params.boundingRadius, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The sphaira4 hit-info: the 3D one behind the view lift — the same
  // attribution, trap and closest-approach sources off the 4D fold
  // (which runs in the ATTRACTOR frame, exactly as the 4D carve's own
  // does).
  const sphaira4HitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  let f = sphairaFold4(liftSphaira4(p));
  info.firstChoice = max(f.lastFace, 0);
  info.trap = clamp(f32(f.moves) / ${SPHAIRAHEDRON_TRAP_NORM}.0, 0.0, 1.0);
  info.rings = clamp(f.minR / params.boundingRadius, 0.0, 1.0);
  info.sheets = clamp(f.minY / params.boundingRadius, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // Lens hit-info wrapper (the GLSL lens hit overload
  // term for term): re-run the branch sweep with FULL-width zero-cutoff
  // core calls, tracking the ARGMIN branch's core query (identity-branch
  // fallback, so a fully pruned loop — only reachable off-surface —
  // still hands the core hit call a sane point), then fetch the shading
  // extras from ONE core hit-info call on the winner. The shell guard
  // plain-skips here: there is no caller cutoff and no visible pin in a
  // shading call, exactly the GLSL's shape.
  const lensHitWrapText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
${lensPost ? "  let pq = lensUnpost(p);\n" : ""}  let kind = u32(params.lensParams.x);
  let absW = params.lensParams.z;
  let u = ${lensPost ? "pq" : "p"} * params.lensParams.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    return surfaceDEHitInfoCore(q, li);
  }
  let fr = foldRadiiOf(params.lensFold);
  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec3f(0.0);
  var pre1 = vec3f(0.0);
  var pre2 = vec3f(0.0);
  var dUp = vec3f(0.0);
  var dDn = vec3f(0.0);
  var v = vec3f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  var bestQ = vec3f(
    dot(params.lensM0, u) + params.lensT0,
    dot(params.lensM1, u) + params.lensT1,
    dot(params.lensM2, u) + params.lensT2,
  );
  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec3f(0.0));
    dDn = max(-fr.wall - u, vec3f(0.0));
  } else {
    ru = length(u);
  }
  var branchCount = 81u;
  if (kind == 1u) {
    branchCount = 27u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
    if (kind == 2u || (kind == 3u && b % 27u == 0u)) {
      var s = b;
      if (kind == 3u) {
        s = b / 27u;
      }
      if (s == 0u) {
        v = u;
        sfSigma = 1.0;
        sfRd = max(fr.fixedR - ru, 0.0);
      } else if (s == 1u) {
        v = fr.innerScale * u;
        sfSigma = fr.innerSigma;
        sfRd = max(ru - fr.outputR, 0.0);
      } else {
        if (ru < fr.midMinR) {
          if (kind == 3u) {
            b += 26u;
          }
          continue;
        }
        let invR2 = fr.fixedR2 / (ru * ru);
        v = u * invR2;
        sfSigma = ru * fr.invFixedR;
        sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
      }
      if (kind == 3u) {
        pre0 = v;
        pre1 = fr.wall2 - v;
        pre2 = -fr.wall2 - v;
        dUp = max(v - fr.wall, vec3f(0.0));
        dDn = max(-fr.wall - v, vec3f(0.0));
      }
    }
    var pre: vec3f;
    var branchRd: f32;
    if (kind == 2u) {
      pre = v;
      branchRd = sfRd;
    } else {
      var bb = b;
      if (kind == 3u) {
        bb = b % 27u;
      }
      let selX = bb % 3u;
      let selY = (bb / 3u) % 3u;
      let selZ = bb / 9u;
      pre = vec3f(
        select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
        select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
        select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
      );
      let dd = vec3f(
        select(
          select(dDn.x, dUp.x, selX == 1u),
          max(dUp.x, dDn.x),
          selX == 0u,
        ),
        select(
          select(dDn.y, dUp.y, selY == 1u),
          max(dUp.y, dDn.y),
          selY == 0u,
        ),
        select(
          select(dDn.z, dUp.z, selZ == 1u),
          max(dUp.z, dDn.z),
          selZ == 0u,
        ),
      );
      let boxRd = length(dd);
      if (kind == 1u) {
        branchRd = boxRd;
      } else {
        branchRd = max(sfRd, sfSigma * boxRd);
      }
    }
    let flr = absW * params.lensFold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    let factor = absW * sfSigma * params.lensParams.w;
    let rq = length(q - params.boundCenter);
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
    var term = factor * surfaceDECore(q, 0.0, li);
    term = max(term, flr);
    if (term < best) {
      best = term;
      bestQ = q;
    }
  }
  return surfaceDEHitInfoCore(bestQ, li);
}`;

  // The 4D lens hit-info wrapper: the sweep above one
  // dimension up, sharing every 4D delta the value wrapper's comment
  // lists (81/3/243 fans, the four-digit box code, segmentRadius4) and
  // the same hoisted VIEW LIFT — the core hit-info takes the lifted 4D
  // query here, exactly like the value core. Shading conventions are the
  // 3D wrapper's: FULL-width zero-cutoff core calls, no visible pin and
  // no cutoff exits (a shading call has neither), the shell guard plain-
  // skipping, and an identity-branch fallback so a fully pruned loop
  // still hands the core hit call a sane point.
  const lens4HitParams = tiling
    ? bodySlabExt
      ? "pFolded: vec4f, pFoldedExt: vec4f"
      : "pFolded: vec4f"
    : slabCover
      ? "qIn: vec4f"
      : "p: vec3f";
  const lens4HitLiftText = tiling
    ? bodySlabExt
      ? `  let pq = pFolded;
  let segment = params.sliceHalfW > 0.0;
  var pExt = pFoldedExt;
`
      : `  let pq = pFolded;
`
    : slabCover
      ? `  let pq = qIn;
`
      : `  let pq = rotorInvApply4(vec4f(p, params.w0));
${
  bodySlabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var pExt = vec4f(0.0);
  if (segment) {
    pExt = rotorInvWCol4() * params.sliceHalfW;
  }
`
    : ``
}`;
  const lens4HitWrapText = /* wgsl */ `fn surfaceDEHitInfo(${lens4HitParams}, li: u32) -> SurfaceHitInfo {
${lens4HitLiftText}${lensPost ? "  let pUnpost = lensUnpost4(pq);\n" : ""}  let kind = u32(params.lens4Params.x);
  let absW = params.lens4Params.z;
  let u = ${lensPost ? "pUnpost" : "pq"} * params.lens4Params.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
${
  pattern
    ? `    var hi = surfaceDEHitInfoCore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}li);
    hi.source4 = q;
    return hi;`
    : `    return surfaceDEHitInfoCore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}li);`
}
  }
  let fr = foldRadiiOf(params.lens4Fold);
${
  bodySlabExt
    ? `  var eu = vec4f(0.0);
  if (segment) {
    eu = ${lensPost ? "lensUnpostLinear4(pExt)" : "pExt"} * params.lens4Params.y;
  }
`
    : ``
}  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec4f(0.0);
  var pre1 = vec4f(0.0);
  var pre2 = vec4f(0.0);
  var dUp = vec4f(0.0);
  var dDn = vec4f(0.0);
  var v = vec4f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  var bestQ = vec4f(
    dot(params.lens4MR0, u),
    dot(params.lens4MR1, u),
    dot(params.lens4MR2, u),
    dot(params.lens4MR3, u),
  ) + params.lens4T;
${
  bodySlabExt
    ? `  var bestExt = vec4f(0.0);
  if (segment) {
    bestExt = vec4f(
      dot(params.lens4MR0, eu),
      dot(params.lens4MR1, eu),
      dot(params.lens4MR2, eu),
      dot(params.lens4MR3, eu),
    );
  }
`
    : ``
}  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec4f(0.0));
    dDn = max(-fr.wall - u, vec4f(0.0));
${
  bodySlabExt
    ? `    if (segment) {
      let ae = abs(eu);
      dUp = max(dUp - ae, vec4f(0.0));
      dDn = max(dDn - ae, vec4f(0.0));
    }
`
    : ``
}  } else {
    ru = length(u);
  }
  var branchCount = 243u;
  if (kind == 1u) {
    branchCount = 81u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
    if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
      var s = b;
      if (kind == 3u) {
        s = b / 81u;
      }
      if (s == 0u) {
        v = u;
        sfSigma = 1.0;
        sfRd = max(fr.fixedR - ru, 0.0);
      } else if (s == 1u) {
        v = fr.innerScale * u;
        sfSigma = fr.innerSigma;
        sfRd = max(ru - fr.outputR, 0.0);
      } else {
        if (ru < fr.midMinR) {
          if (kind == 3u) {
            b += 80u;
          }
          continue;
        }
        let invR2 = fr.fixedR2 / (ru * ru);
        v = u * invR2;
        sfSigma = ru * fr.invFixedR;
        sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
      }
      if (kind == 3u) {
        pre0 = v;
        pre1 = fr.wall2 - v;
        pre2 = -fr.wall2 - v;
        dUp = max(v - fr.wall, vec4f(0.0));
        dDn = max(-fr.wall - v, vec4f(0.0));
      }
    }
    var pre: vec4f;
${
  bodySlabExt
    ? `    var preExt = vec4f(0.0);
`
    : ``
}    var branchRd: f32;
    if (kind == 2u) {
      pre = v;
      branchRd = sfRd;
    } else {
      var bb = b;
      if (kind == 3u) {
        bb = b % 81u;
      }
      let selX = bb % 3u;
      let selY = (bb / 3u) % 3u;
      let selZ = (bb / 9u) % 3u;
      let selW = bb / 27u;
      pre = vec4f(
        select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
        select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
        select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
        select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),
      );
${
  bodySlabExt
    ? `      if (segment) {
        preExt = vec4f(
          select(-eu.x, eu.x, selX == 0u),
          select(-eu.y, eu.y, selY == 0u),
          select(-eu.z, eu.z, selZ == 0u),
          select(-eu.w, eu.w, selW == 0u),
        );
      }
`
    : ``
}      let dd = vec4f(
        select(
          select(dDn.x, dUp.x, selX == 1u),
          max(dUp.x, dDn.x),
          selX == 0u,
        ),
        select(
          select(dDn.y, dUp.y, selY == 1u),
          max(dUp.y, dDn.y),
          selY == 0u,
        ),
        select(
          select(dDn.z, dUp.z, selZ == 1u),
          max(dUp.z, dDn.z),
          selZ == 0u,
        ),
        select(
          select(dDn.w, dUp.w, selW == 1u),
          max(dUp.w, dDn.w),
          selW == 0u,
        ),
      );
      let boxRd = length(dd);
      if (kind == 1u) {
        branchRd = boxRd;
      } else {
        branchRd = max(sfRd, sfSigma * boxRd);
      }
    }
    let flr = absW * params.lens4Fold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
${
  bodySlabExt
    ? `    var qExt = vec4f(0.0);
    if (segment) {
      qExt = vec4f(
        dot(params.lens4MR0, preExt),
        dot(params.lens4MR1, preExt),
        dot(params.lens4MR2, preExt),
        dot(params.lens4MR3, preExt),
      );
    }
`
    : ``
}    let factor = absW * sfSigma * params.lens4Params.w;
${
  bodySlabExt
    ? `    let rq = segmentRadius4(q, qExt);
`
    : `    let rq = length(q);
`
}    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
    var term = factor * surfaceDECore(q, ${bodySlabExt ? "qExt, " : ""}0.0, li);
    term = max(term, flr);
    if (term < best) {
      best = term;
      bestQ = q;
${
  bodySlabExt
    ? `      bestExt = qExt;
`
    : ``
}    }
  }
${
  pattern
    ? bodySlabExt
      ? `  // Pattern only: the fold-final source is the WINNING BRANCH TUPLE
  // (the frame oracle's bestQ + sStar * bestExt — the branch centre plus
  // the hit's place along the transported segment; inverse maps preserve
  // the segment parameterization). The core's own fill ran at its query
  // with the slab centre w, so the wrapper overwrites it with the
  // branch's transported tuple.
  var hi = surfaceDEHitInfoCore(bestQ, bestExt, li);
  hi.source4 = bestQ + hi.sStar * bestExt;
  return hi;`
      : `  var hi = surfaceDEHitInfoCore(bestQ, li);
  hi.source4 = bestQ;
  return hi;`
    : `  return surfaceDEHitInfoCore(bestQ, ${bodySlabExt ? "bestExt, " : ""}li);`
}
}`;

  const scheduleCoreSource = (source: string, hitInfo: boolean): string => {
    if (!schedule) return source;
    const terminalDepth = hitInfo
      ? "params.maxDepth"
      : core4
        ? "params.maxDepth"
        : "maxDepth";
    let out = source
      .replaceAll(
        "for (var k = 0u; k < params.symOrder; k++)",
        "for (var k = 0u; k < scheduleSymOrder(depth); k++)",
      )
      .replaceAll(
        "for (var j = 0u; j < params.mapCount; j++)",
        "for (var j = scheduleMapStart(depth); j < scheduleMapEnd(depth); j++)",
      )
      .replaceAll(
        "length(img - params.boundCenter)",
        "length(img - scheduleBound(depth + 1u).xyz)",
      )
      .replaceAll(
        "length(jImg - params.boundCenter) - params.boundingRadius",
        "length(jImg - scheduleBound(depth + 1u).xyz) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "segmentRadius4(jImg, jExt) - params.boundingRadius",
        "segmentRadius4(jImg, jExt) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "length(jImg) - params.boundingRadius",
        "length(jImg) - scheduleBound(depth + 1u).w",
      )
      .replaceAll(
        "return childScale * max(r - params.boundingRadius, inner);",
        "return childScale * max(r - scheduleBound(depth).w, inner);",
      )
      .replaceAll("r - R", "r - scheduleBound(depth + 1u).w")
      .replaceAll("eR > R", "eR > scheduleBound(depth + 1u).w")
      .replaceAll("eR <= R", "eR <= scheduleBound(depth + 1u).w")
      .replaceAll("eR - R", "eR - scheduleBound(depth + 1u).w")
      .replaceAll("evR > R", "evR > scheduleBound(depth + 1u).w")
      .replaceAll("evR - R", "evR - scheduleBound(depth + 1u).w")
      .replaceAll("c3R > R", "c3R > scheduleBound(depth + 1u).w")
      .replaceAll("c3R <= R", "c3R <= scheduleBound(depth + 1u).w")
      .replaceAll("c4R > R", "c4R > scheduleBound(depth + 1u).w")
      .replaceAll("c4R <= R", "c4R <= scheduleBound(depth + 1u).w")
      .replaceAll(
        "r > params.escapeRadius",
        "r > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "lbR > params.escapeRadius",
        "lbR > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c1R > params.escapeRadius",
        "c1R > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c1R <= params.escapeRadius",
        "c1R <= scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c2R > params.escapeRadius",
        "c2R > scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll(
        "c2R <= params.escapeRadius",
        "c2R <= scheduleEscapeRadius(depth + 1u)",
      )
      .replaceAll("lbR - R", "lbR - scheduleBound(depth + 1u).w")
      .replaceAll("lbR / R", "lbR / scheduleBound(depth + 1u).w")
      .replaceAll("lbAbsY / R", "lbAbsY / scheduleBound(depth + 1u).w")
      .replaceAll("c1R / R", "c1R / scheduleBound(depth + 1u).w")
      .replaceAll("abs(c1Q.y) / R", "abs(c1Q.y) / scheduleBound(depth + 1u).w")
      .replaceAll("if (depth == 0u", "if (depth == params.scheduleDepth")
      .replaceAll(
        `    trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;`,
        `    if (depth >= params.scheduleDepth) {
      trapAcc += trapW * shadeMaps[lbMap${shadeStride}].w;
      trapNorm += trapW;
      trapW *= shade.colorSpeed;
    }`,
      )
      .replaceAll(
        `    trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
    trapNorm += trapW;
    trapW *= shade.colorSpeed;`,
        `    if (depth >= params.scheduleDepth) {
      trapAcc += trapW * shadeMaps[c1Map${shadeStride}].w;
      trapNorm += trapW;
      trapW *= shade.colorSpeed;
    }`,
      );
    out = out
      .replaceAll(
        "fcR[frontierIx(cc, li)] - R",
        `fcR[frontierIx(cc, li)] - scheduleBound(${terminalDepth}).w`,
      )
      .replaceAll("fcR[cc] - R", `fcR[cc] - scheduleBound(${terminalDepth}).w`)
      .replaceAll("aR - R", `aR - scheduleBound(${terminalDepth}).w`)
      .replaceAll("bR - R", `bR - scheduleBound(${terminalDepth}).w`);
    return out;
  };

  // THE SLAB COVER (option doc, THE SLAB COVER in the module doc): the
  // value wrapper the nonlinear 4D slab query runs. The composed descent
  // above it is the POINT estimator (renamed `surfaceDECovered`), so each
  // sample is one point descent on the attractor-frame segment — the CPU
  // oracle's `estimateDistance4SlabCover` term for term: N equally spaced
  // midpoints, each certified `DE(mid) - halfPiece` by the triangle
  // inequality over the point estimator's own distance-bound contract.
  // A COMPLETE partition makes the bound sound at any N; the count is the
  // measured accuracy/cost point (`SLAB_COVER_PIECES`). The public
  // signature stays `(pIn, cutoff, li)` — the wrapper owns the view lift
  // the covered body no longer does — so every outer composition
  // (balloon) and the mode entries are untouched. Zero thickness takes
  // the point body, value for value.
  const coverFraction = 1 / SLAB_COVER_PIECES;
  const coverValueWrapText = /* wgsl */ `// The nonlinear slab query's bounded midpoint cover
// (surface-de-4d.ts's estimateDistance4SlabCover): ${SLAB_COVER_PIECES}
// equally spaced piece midpoints on the lifted segment, each a POINT
// descent into the body above certified by the triangle inequality
// (\`DE(mid) - halfPiece\`) — sound for any piece count, since the cover
// is a complete partition; ${SLAB_COVER_PIECES} is the measured working
// point. \`cutoff > 0\` adds the piece radius to each inner query, so a
// sample clearing \`cutoff + halfPiece\` proves the cover clears \`cutoff\`.
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return surfaceDECovered(q0, cutoff, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let halfPiece = length(e) * ${coverFraction};
  let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
  var bound = 1e30;
  for (var i = 0u; i < ${SLAB_COVER_PIECES}u; i++) {
    let s = -1.0 + (2.0 * f32(i) + 1.0) * ${coverFraction};
    ${
      coverWinnerMarch
        ? `let d = surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece;
    if (d < bound) {
      bound = d;
      slabWinS = s;
    }`
        : `bound = min(bound, surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece);`
    }
  }
  return max(bound, 0.0);
}`;
  const coverProbeTarget =
    probeWidth === null ? "surfaceDECovered" : "surfaceDEProbeCovered";
  const coverWinnerDecl =
    coverWinnerMarch || coveredProbe
      ? `// THE WINNING PIECE: the segment parameter, in [-1, 1], of the cover
// sample a hit lies on. The march writes it, shade reads it back.
var<private> slabWinS: f32;${
          coveredProbe
            ? `
// The probe's zero level at that sample: its piece radius, which the
// hit-info latches (see \`coverPadText\` in the generator).
var<private> slabWinPad: f32;`
            : ""
        }${
          coveredProbe && tiledSlabCover
            ? `
// The wall piece holding that sample: its centre, in the same parameter,
// and its half-length. Latched with the pad, for the probe's clip.
var<private> slabWinMid: f32;
var<private> slabWinHalf: f32;`
            : ""
        }
`
      : "";
  // Shade's read of the lane, ahead of every hit-info call. The pad is the
  // untiled piece radius until the hit-info latches the hit's own.
  const coverWinnerSeed = coveredProbe
    ? `  slabWinS = st.w;
  slabWinPad = length(rotorInvWCol4()) * params.sliceHalfW * ${coverFraction};
`
    : "";
  // The zero level the taps measure from. The march stopped where the FULL
  // body read the piece radius; a frontier core's taps run the width-1
  // body, which can read a little less there, and a shadow ray that starts
  // below zero blacks its pixel out (dots along every seam between pieces).
  // So that core takes its own reading at the hit when it is the smaller.
  // The affine ladder taps the body that marched and needs no second look.
  const coverPadText = (point: string, halfPiece: string): string =>
    probeWidth === null
      ? `slabWinPad = ${halfPiece};`
      : `slabWinPad = min(${halfPiece}, ${coverProbeTarget}(${point}, 0.0, li));`;
  const coverProbeWrapText = /* wgsl */ `// The covered shading probe (\`coveredProbe\`): the point estimate at the
// WINNING sample (\`slabWinS\`, THE WINNING PIECE) less its pad.
// The marched surface IS that level set, so the value is ~0 at the hit and
// has the surface's own slope there. SIGNED: a normal tap may sit inside.
fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return ${coverProbeTarget}(q0, cutoff, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let innerCutoff = select(0.0, cutoff + slabWinPad, cutoff > 0.0);
  return ${coverProbeTarget}(q0 + slabWinS * e, innerCutoff, li) - slabWinPad;
}`;
  // The FLOOR's shadow and contact taps have no hit and so no winning
  // piece: they ask for the whole slab, at a coarser cover of their own
  // ({@link SLAB_FLOOR_COVER_PIECES}).
  const floorFraction = 1 / SLAB_FLOOR_COVER_PIECES;
  const floorProbeLeaf = tiledSlabCover
    ? `let folded = tilingFold(q0 + s * e);
    if (!folded.ok) {
      return 0.0;
    }
    let d = ${coverProbeTarget}(folded.point, innerCutoff, li);
    bound = min(bound, ${tiling?.clip ? "max(d, tilingClipSdf(folded.point.xyz))" : "d"} - halfPiece);`
    : `bound = min(bound, ${coverProbeTarget}(q0 + s * e, innerCutoff, li) - halfPiece);`;
  const coverFloorProbeWrapText =
    coveredProbe && groundPlane
      ? /* wgsl */ `

// The FLOOR taps' probe: no hit, so no winning sample — a cover of the
// whole slab at ${SLAB_FLOOR_COVER_PIECES} pieces.
fn surfaceDEFloorProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.sliceHalfW <= 0.0) {
    return surfaceDEProbe(pIn, cutoff, li);
  }${
    tiledSlabCover
      ? `
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }`
      : ""
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  let e = rotorInvWCol4() * params.sliceHalfW;
  let halfPiece = length(e) * ${floorFraction};
  let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
  var bound = 1e30;
  for (var i = 0u; i < ${SLAB_FLOOR_COVER_PIECES}u; i++) {
    let s = -1.0 + (2.0 * f32(i) + 1.0) * ${floorFraction};
    ${floorProbeLeaf}
  }
  return max(bound, 0.0);
}`
      : "";
  // The cover's hit-info twin: the descent at the winning sample, which the
  // march already found (THE WINNING PIECE). sStar becomes that sample's
  // parameter (the exact path's own read is the segment parameter it
  // descended to), and the no-lens pattern source is the winning sample's
  // final-applied attractor point, matching the exact body's
  // `finalApply4(rotorInvApply4(…w0 + sStar*h))` line. Under a fold-final
  // lens the covered lens hit-info already resolved the winning branch
  // tuple into source4; only sStar is overwritten then.
  const coverHitInfoWrapText = /* wgsl */ `// The covered hit-info twin: attribute the hit to the sample the march
// accepted it on, so radius/pattern coloring rides the piece that won.
fn surfaceDEHitInfo(pIn: vec3f, li: u32) -> SurfaceHitInfo {
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    return surfaceDEHitInfoCovered(q0, li);
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let qWin = q0 + slabWinS * e;
  ${coverPadText("qWin", `length(e) * ${coverFraction}`)}
  var hi = surfaceDEHitInfoCovered(qWin, li);
  hi.sStar = slabWinS;${
    pattern && !lens
      ? `
  hi.source4 = finalApply4(rotorInvApply4(vec4f(pIn, params.w0 + slabWinS * params.sliceHalfW)));`
      : ""
  }
  return hi;
}`;

  // THE SPLIT-PLUS-COVER ARM (tiling + slabCover): the tiled wrapper's
  // piece loop calling the covered POINT body. The split vocabulary
  // (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator in
  // the header) divides the lifted segment at every wall crossing — at
  // most maxWordLength + 1 pieces, on each of which the fold is ONE
  // isometry, so the piece's folded image is straight — and each folded
  // piece is answered by the BOUNDED MIDPOINT COVER over it:
  // ${SLAB_COVER_PIECES} equally spaced point descents into the covered
  // body, each certified `DE(mid_i) - halfPiece` by the triangle
  // inequality over a COMPLETE partition of the piece — the cover's own
  // soundness argument, per piece, so the composition adds no soundness
  // surface. The piece loop mirrors `tilingSlabValueWrapText` term for
  // term (the DE+clip combined AT ONE SEGMENT PARAMETER per piece), the
  // cover loop mirrors `coverValueWrapText`'s sample loop term for term
  // (cutoff `+ halfPiece` per piece, its own contract). Zero thickness is
  // the tiled point path, value for value.
  const tilingSlabCoverValueWrapText = tiledSlabCover
    ? /* wgsl */ `// Finite reflection tiling through a SLAB query on a nonlinear fold
// set: the split vocabulary (tiling.ts's tilingSlabPieces — the baked
// walls and cut enumerator in the header) divides the lifted segment at
// every wall crossing — at most maxWordLength + 1 pieces, on each of
// which the fold is ONE isometry, so the piece's folded image is
// straight — and each folded piece is answered by the BOUNDED MIDPOINT
// COVER over it: ${SLAB_COVER_PIECES} equally spaced point descents into
// the covered body above, each certified \`DE(mid_i) - halfPiece\` by the
// triangle inequality over a COMPLETE partition of the piece. The answer
// is min_j max(coverCert_j, clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter,
// the min over the complete piece cover lower-bounds the segment's
// distance. The cutoff threads like the cover's: a piece asked at
// cutoff + halfPiece that clears it proves the piece clears cutoff.
// Zero thickness takes the point path, value for value.
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return 0.0;
    }
    let inner = surfaceDECovered(folded.point, cutoff, li);
    ${tiling?.clip ? "return max(inner, tilingClipSdf(folded.point.xyz));" : "return inner;"}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(q0, e, &cuts);
  var bound = 1e30;
  var k = 0u;
  loop {
    if (k + 1u >= cutCount) {
      break;
    }
    let s0 = cuts[k];
    let s1 = cuts[k + 1u];
    k = k + 1u;
    if (s1 <= s0) {
      continue;
    }
    let fa = tilingFold(q0 + s0 * e);
    let fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) {
      return 0.0;
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    let halfPiece = halfLen * ${coverFraction};
    let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);
    var coverBound = 1e30;${coverWinnerMarch ? "\n    var coverS = 0.0;" : ""}
    for (var i = 0u; i < ${SLAB_COVER_PIECES}u; i++) {
      let s = -1.0 + (2.0 * f32(i) + 1.0) * ${coverFraction};
      ${
        coverWinnerMarch
          ? `let d = surfaceDECovered(mid + s * ext, innerCutoff, li) - halfPiece;
      if (d < coverBound) {
        coverBound = d;
        coverS = s;
      }`
          : `coverBound = min(coverBound, surfaceDECovered(mid + s * ext, innerCutoff, li) - halfPiece);`
      }
    }
    let pieceBound = ${tiling?.clip ? "max(coverBound, tilingClipSdf(mid.xyz) - halfLen)" : "coverBound"};
    ${
      coverWinnerMarch
        ? `if (pieceBound < bound) {
      bound = pieceBound;
      slabWinS = s0 + (coverS + 1.0) * 0.5 * (s1 - s0);
    }`
        : `bound = min(bound, pieceBound);`
    }
  }
  return max(bound, 0.0);
}`
    : "";
  // The composed arm's shading probe (`coveredProbe`): the untiled probe's
  // rule inside the winning WALL piece, whose centre and half-length the
  // hit-info below latches — the fold is continuous, so a tap near the hit
  // stays on that piece's image. The clip rides the wall piece's own
  // midpoint, exactly as the value wrapper intersects it.
  const tilingSlabCoverProbeWrapText = tiledSlabCover
    ? /* wgsl */ `// The composed shading probe (\`coveredProbe\` under tiling): the point
// estimate at the folded WINNING sample less its pad, intersected
// with the clip at the winning wall piece's midpoint — the marched
// surface's own level set, SIGNED.
fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return 0.0;
    }
    let inner = ${coverProbeTarget}(folded.point, cutoff, li);
    ${tiling?.clip ? "return max(inner, tilingClipSdf(folded.point.xyz));" : "return inner;"}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  let folded = tilingFold(q0 + slabWinS * e);
  if (!folded.ok) {
    return 0.0;
  }
  let innerCutoff = select(0.0, cutoff + slabWinPad, cutoff > 0.0);
  let inner = ${coverProbeTarget}(folded.point, innerCutoff, li) - slabWinPad;${
    tiling?.clip
      ? `
  let wallMid = tilingFold(q0 + slabWinMid * e);
  if (!wallMid.ok) {
    return 0.0;
  }
  return max(inner, tilingClipSdf(wallMid.point.xyz) - slabWinHalf);`
      : `
  return inner;`
  }
}`
    : "";
  // The composed hit-info twin: the descent at the winning sample's folded
  // position, which the march already found (slabWinS is in the original
  // slab coordinate). tilingPoint — the chamber point every 4D tiled color
  // source reads — is that position. The winning wall piece is the one
  // holding slabWinS, a cover midpoint and so never on a wall; the probe
  // above reads its centre and half-length. Zero thickness keeps the point
  // path.
  const tilingSlabCoverHitInfoWrapText = tiledSlabCover
    ? /* wgsl */ `// Finite tiling hit attribution through a SLAB query on a nonlinear
// fold set: attribute the hit to the cover sample the march accepted it
// on, and latch that sample's wall piece for the shading probe.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = rotorInvApply4(vec4f(p, params.w0));
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = rawTilingPoint;
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(rawTilingPoint);
    if (!folded.ok) {
      return failed;
    }
    var info = surfaceDEHitInfoCovered(folded.point, li);
    info.tilingPoint = folded.point;${
      balloon && pattern && core4 && !lens
        ? "\n  info.source4 = finalApply4(folded.point);"
        : ""
    }
    return info;
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(rawTilingPoint, e, &cuts);
  for (var k = 0u; k + 1u < cutCount; k++) {
    if (slabWinS <= cuts[k + 1u]) {
      slabWinMid = 0.5 * (cuts[k] + cuts[k + 1u]);
      slabWinHalf = 0.5 * (cuts[k + 1u] - cuts[k]) * length(e);
      break;
    }
  }
  let folded = tilingFold(rawTilingPoint + slabWinS * e);
  if (!folded.ok) {
    return failed;
  }
  ${coverPadText("folded.point", `slabWinHalf * ${coverFraction}`)}
  var info = surfaceDEHitInfoCovered(folded.point, li);
  info.tilingPoint = folded.point;
  info.sStar = slabWinS;${
    balloon && pattern && core4 && !lens
      ? `
  info.source4 = finalApply4(folded.point);`
      : ""
  }
  return info;
}`
    : "";

  // The SPHERE-INVERSION hit-info (decision 6): one siEstimate, whose
  // bookkeeping already names the winning term. "By Transform" colours by
  // GENERATION — firstChoice is the word length, so a host packs one slot per
  // generation 0..D+2 with identical finish lanes (one material) and the
  // shared entry's slot clamp covers any shorter table; trap = generation
  // over D + 2, rings = the fold's closest normalized radial approach,
  // sheets = the binding seed member (0 for a wall, gap ball or pole).
  const siHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0);
  let res = siEstimate(${core === "sphereInv4" ? "liftSphereInv4(p)" : "p"});
  let generation = siGeneration(res);
  let member = siSeedMember(res);
  info.firstChoice = i32(generation);
  info.trap = clamp(f32(generation) / f32(params.siCounts.z + 2u), 0.0, 1.0);
  info.rings = clamp(res.ring, 0.0, 1.0);
  info.sheets = select(
    f32(member + 1) / f32(params.siCounts.y + 1u),
    0.0,
    member < 0,
  );
  return info;
}`;
  const siDescentText = siCore
    ? /* wgsl */ `${sphereInversionWgslSource(core4 ? 4 : 3, opticsBackend === "sphereInversion", siExactNormal, opts.sphereInversionShape, opts.sphereInversionWorkgroupTable ? { vec4s: opts.sphereInversionWorkgroupTable, stride: workgroupSize } : undefined)}
${
  core === "sphereInv4"
    ? `
// The view lift, escape4's liftEscape4 under this core's name (that helper is
// emitted inside the escape4 body only). A slice's distance is at least the
// 4D distance, so the certified 4D bound is a certified in-slice bound.
fn liftSphereInv4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}
`
    : ""
}
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return siEstimate(${core === "sphereInv4" ? "liftSphereInv4(pIn)" : "pIn"}).d;
}`
    : "";
  const rawCoreHitInfoText = siCore
    ? siHitInfoText
    : finiteCore
      ? finiteComposite
        ? finiteCompositeHitInfoSource(core4 ? 4 : 3)
        : finiteGeneral
          ? `// The GENERAL word tree's hit-info: the hit's slot is its OWNING
// BRANCH — the top-level map whose subtree owns the point under the
// per-map media's owner rule (finiteGeneralPointMedium), so a map's own
// finish, color and optics shade its own subtree. A point the march
// accepted just OUTSIDE every leaf falls back to the display DE's nearest
// branch. Neutral trap/rings/sheets, as the grid core's.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0);
  let q = finiteLift(p);
  var branch = finiteGeneralPointMedium(q).y;
  if (branch < 0) {
    branch = finiteDisplayBranch(q);
  }
  info.firstChoice = branch;
  return info;
}`
          : `// The finite core's hit-info: one material slot (the session packs
// the Glass material there), neutral trap/rings/sheets — the cell
// decomposition carries no forward orbit for the trap accumulator and
// no fold for the ring/sheet sources.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0);
  return info;
}`
      : core === "affine"
        ? affineHitInfoText
        : core === "escape"
          ? escapeHitInfoText
          : core === "escape4"
            ? escape4HitInfoText
            : core === "bulb"
              ? bulbHitInfoText
              : core === "menger"
                ? mengerHitInfoText
                : core === "menger4"
                  ? menger4HitInfoText
                  : core === "sphaira"
                    ? sphairaHitInfoText
                    : core === "sphaira4"
                      ? sphaira4HitInfoText
                      : core === "affine4"
                        ? affine4HitInfoText(bodySlabExt, core4ExternalLift)
                        : core === "fold4"
                          ? fold4HitInfoText(bodySlabExt, core4ExternalLift)
                          : foldHitInfoText;
  const coreHitInfoText = scheduleCoreSource(rawCoreHitInfoText, true);
  const lensedHitInfoText = lens
    ? `${coreHitInfoText.replace(
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoCore(",
      )}

// The lens hit-info argmin sweep — around the renamed
// core hit-info, like the value pair below.
${core4 ? lens4HitWrapText : lensHitWrapText}`
    : coreHitInfoText;
  const coveredHitInfoText = slabCover
    ? `${lensedHitInfoText.replace(
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoCovered(",
      )}

${coverHitInfoWrapText}`
    : lensedHitInfoText;

  // THE BALLOON WRAPPER (module doc): rename exactly one
  // PUBLIC definition one level out — under a lens the public names are
  // the lens wrappers, and the `(` anchor keeps the …Core/…Fractal
  // names untouched — throwing on structural surprises rather than
  // emitting a half-wrapped kernel.
  const balloonRename = (src: string, from: string, to: string): string => {
    const at = src.indexOf(from);
    if (at < 0 || src.includes(from, at + from.length)) {
      throw new Error(
        `surface-de-gpu: balloon rename expected exactly one "${from}"`,
      );
    }
    return src.replace(from, to);
  };
  // The balloon hit-info wrapper (the GLSL arm's surfaceDEBalloonHitInfo
  // term for term): argmin over the two terms' VALUE form picks which
  // query point's hit-info descent runs — ties to the fractal term
  // (`dS < dF` strict, the oracle's attribution convention) — and
  // colorPos carries the winner's own query point to the height/radius
  // color sources, while `shell` carries WHICH term that was,
  // so the shade entry's echo tint reaches shell hits alone. The value
  // form is the probe under fold shade configs (GLSL parity: its balloon
  // hit-info rides the no-cutoff value form, which folds route to the
  // probe — the width-1 probe's 23.8x shading verdict).
  const balloonValueDe =
    probeWidth === null && !coveredProbe
      ? "surfaceDEFractal"
      : "surfaceDEProbeFractal";
  const balloonHitWrapText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let dF = ${balloonValueDe}(p, 0.0, li);
  let inv = balloonInvert(p);
  let dS = inv.w * ${balloonValueDe}(inv.xyz, 0.0, li);
  if (dS < dF) {
    var hi = surfaceDEHitInfoFractal(inv.xyz, li);
    hi.colorPos = inv.xyz;
    hi.shell = 1.0;
    return hi;
  }
  var hi = surfaceDEHitInfoFractal(p, li);
  hi.colorPos = p;
  hi.shell = 0.0;
  return hi;
}`;
  const withBalloonHitInfo = (inner: string): string =>
    balloon
      ? `${balloonRename(
          inner,
          "fn surfaceDEHitInfo(",
          "fn surfaceDEHitInfoFractal(",
        )}

// The balloon hit-info argmin wrapper — around the renamed
// public, the lens sweep's mechanism one level further out.
${balloonHitWrapText}`
      : inner;
  const tilingLiftExpression = core4
    ? core === "escape4"
      ? "liftEscape4(p)"
      : "rotorInvApply4(vec4f(p, params.w0))"
    : "p";
  const tilingHitFoldedPoint = latticeTiling ? "folded" : "folded.point";
  const tilingHitCoreArgs = core4
    ? `${tilingHitFoldedPoint}${!forward && slabExt ? ", vec4f(0.0)" : ""}, li`
    : `${tilingHitFoldedPoint}, li`;
  const tilingHitPoint4 = core4
    ? tilingHitFoldedPoint
    : `vec4f(${tilingHitFoldedPoint}, 0.0)`;
  const tilingRawPoint4 = core4
    ? "rawTilingPoint"
    : "vec4f(rawTilingPoint, 0.0)";
  const finiteTiledHitInfoText =
    tiling && !latticeTiling
      ? `${balloonRename(
          lensedHitInfoText,
          "fn surfaceDEHitInfo(",
          "fn surfaceDEHitInfoTilingCore(",
        )}

${
  // The composed slab attribution: the winning piece is the
  // VALUE-argmin piece (the same min the value wrapper returns,
  // clip included), and only that piece's hit info is built. The
  // core hit-info's own sStar is the segment parameter on the
  // PIECE's folded segment, so it remaps into the original slab
  // coordinate (s = start + (sLocal + 1) / 2 * (end - start)),
  // and tilingPoint — the chamber point every 4D tiled color
  // source reads — is the winning piece's hit position, not the
  // raw query's fold. Zero thickness keeps the point path.
  tiledSlab
    ? `// Finite tiling hit attribution through a SLAB query: attribute the
// hit to the VALUE-argmin piece, so radius/pattern coloring rides the
// piece that actually won.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(rawTilingPoint);
    if (!folded.ok) {
      return failed;
    }
    var info = surfaceDEHitInfoTilingCore(${tilingHitFoldedPoint}, vec4f(0.0), li);
    info.tilingPoint = ${tilingHitPoint4};${
      balloon && pattern && core4 && !lens
        ? "\n  info.source4 = finalApply4(folded.point);"
        : ""
    }
    return info;
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(rawTilingPoint, e, &cuts);
  var bestD = 1e30;
  var bestStart = -1.0;
  var bestEnd = 1.0;
  var bestMid = vec4f(0.0);
  var bestExt = vec4f(0.0);
  var k = 0u;
  loop {
    if (k + 1u >= cutCount) {
      break;
    }
    let s0 = cuts[k];
    let s1 = cuts[k + 1u];
    k = k + 1u;
    if (s1 <= s0) {
      continue;
    }
    let fa = tilingFold(rawTilingPoint + s0 * e);
    let fb = tilingFold(rawTilingPoint + s1 * e);
    if (!fa.ok || !fb.ok) {
      return failed;
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    var pieceBound = surfaceDETilingCore(mid, ext, 0.0, li);
    ${tiling?.clip ? `pieceBound = max(pieceBound, tilingClipSdf(mid.xyz) - halfLen);` : ""}
    if (pieceBound < bestD) {
      bestD = pieceBound;
      bestStart = s0;
      bestEnd = s1;
      bestMid = mid;
      bestExt = ext;
    }
  }
  var info = surfaceDEHitInfoTilingCore(bestMid, bestExt, li);
  let sLocal = info.sStar;
  info.tilingPoint = bestMid + sLocal * bestExt;
  info.sStar = bestStart + (sLocal + 1.0) * 0.5 * (bestEnd - bestStart);${
    balloon && pattern && core4 && !lens
      ? "\n  info.source4 = finalApply4(bestMid + sLocal * bestExt);"
      : ""
  }
  return info;
}`
    : `// Finite tiling hit attribution: fold FIRST, then ask the untouched
// core/lens trajectory at that folded point. The optional clip moves only
// the distance max; it has no transform-slot trajectory of its own.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return failed;
  }
  let folded = tilingFold(rawTilingPoint);
  if (!folded.ok) {
    return failed;
  }
  var info = surfaceDEHitInfoTilingCore(${tilingHitCoreArgs});
  info.tilingPoint = ${tilingHitPoint4};${
    balloon && pattern && core4 && !lens
      ? "\n  info.source4 = finalApply4(folded.point);"
      : ""
  }
  return info;
}`
}`
      : "";
  const latticeTiledHitInfoText = latticeTiling
    ? `${balloonRename(
        lensedHitInfoText,
        "fn surfaceDEHitInfo(",
        "fn surfaceDEHitInfoTilingCore(",
      )}

// Mirrored lattice hit attribution: fold FIRST, then ask the untouched
// core/lens trajectory once at that canonical-cell point. The mandatory ball
// and optional clip move only the distance max; neither owns a transform-slot
// trajectory of its own.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  let rawTilingPoint = ${tilingLiftExpression};
  var failed = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  failed.tilingPoint = ${tilingRawPoint4};
  if (params.tilingGroup != ${LATTICE_TILING_CODE}u) {
    return failed;
  }
  let folded = tilingFold(rawTilingPoint, params.tilingH);
  var info = surfaceDEHitInfoTilingCore(${tilingHitCoreArgs});
  info.tilingPoint = ${tilingHitPoint4};
  return info;
}`
    : "";
  const tiledHitInfoText = withBalloonHitInfo(
    tiling
      ? latticeTiling
        ? latticeTiledHitInfoText
        : tiledSlabCover
          ? `${balloonRename(
              lensedHitInfoText,
              "fn surfaceDEHitInfo(",
              "fn surfaceDEHitInfoCovered(",
            )}

${tilingSlabCoverHitInfoWrapText}`
          : finiteTiledHitInfoText
      : coveredHitInfoText,
  );

  // The two LUT color sources whose NORMALIZER is dimension-specific
  // (every other shade term reconciles under the packing contract).
  // The 3D cores read the visible radius straight —
  // for the 4D cores that slot carries the slice-adjusted march gate,
  // which is what the sphere gate/shadow clamp/fog want but would make
  // these two colorings SWIM as w0 slides — so the 4D arm mirrors
  // surface-material-4d.ts instead: HEIGHT normalizes by the FULL 4D
  // visible radius (params.visRadius4), and RADIUS lifts the hit
  // through the rotor for the TRUE 4D radius, then normalizes its
  // center-relative distance over the visible set's own [minD, maxD]
  // band (params.radiusCenter4/radiusMinD/radiusInvRange —
  // buildColors4's radius convention; still rotor/slice-invariant, the
  // band is an attractor-frame constant) — at the slab hit's OWN w:
  // hit-info's sStar places the hit along the query
  // segment, and stays 0 wherever no slab is descended (h = 0, the
  // noslab kernels, every 3D core), which keeps hitW equal to w0 there
  // bit for bit.
  //
  // Under BALLOON both dimensions' sources read the winning term's SOURCE
  // point `hi.colorPos` instead of `pos`. The 4D radius source additionally
  // pairs that point with the same source descent's sStar before the rotor
  // lift, matching the GLSL arm's cpos routing.
  const shadeHeightU = core4
    ? tiling
      ? `let tiledViewY = dot(
        vec4f(
          params.rotorInvR0.y,
          params.rotorInvR1.y,
          params.rotorInvR2.y,
          params.rotorInvR3.y,
        ),
        hi.tilingPoint,
      );
      u = clamp(tiledViewY / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);`
      : `u = clamp(${balloon ? "hi.colorPos" : "pos"}.y / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);`
    : tiling
      ? `u = clamp(hi.tilingPoint.y / visR * 0.5 + 0.5, 0.0, 1.0);`
      : balloon
        ? `u = clamp(hi.colorPos.y / visR * 0.5 + 0.5, 0.0, 1.0);`
        : `u = clamp(pos.y / visR * 0.5 + 0.5, 0.0, 1.0);`;
  const shadeRadiusU =
    core === "escape4" ||
    core === "sphereInv4" ||
    core === "menger4" ||
    core === "sphaira4"
      ? // The same attractor-frame radius ramp, through this
        // core's own lift (it emits none of the descents' 4D helpers, and
        // its slab is pinned to 0 so there is no sStar term to add). The
        // packer fills the band with (0, 0, 1/visRadius4), so the ramp is
        // |q4| over the bounding ball — neither an escape chain nor the
        // carve has a probe-fit band to normalize against.
        tiling
        ? `let q4c = hi.tilingPoint;
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
        : `let q4c = ${
            core === "sphereInv4"
              ? "liftSphereInv4"
              : core === "menger4"
                ? "liftMenger4"
                : core === "sphaira4"
                  ? "liftSphaira4"
                  : "liftEscape4"
          }(pos);
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
      : core4
        ? tiling
          ? `let q4c = hi.tilingPoint;
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
          : `let hitW = params.w0 + hi.sStar * params.sliceHalfW;
      let q4c = rotorInvApply4(vec4f(${balloon ? "hi.colorPos" : "pos"}, hitW));
      u = clamp(
        (length(q4c - params.radiusCenter4) - params.radiusMinD) *
          params.radiusInvRange,
        0.0, 1.0);`
        : tiling
          ? `u = clamp(length(hi.tilingPoint.xyz) / visR, 0.0, 1.0);`
          : balloon
            ? `u = clamp(length(hi.colorPos) / visR, 0.0, 1.0);`
            : `u = clamp(length(pos) / visR, 0.0, 1.0);`;

  // Independent balloon palette first, then the orthogonal tint. The
  // coordinate is balloon-de.ts's renderer-neutral normalized radius of
  // the exact pre-inversion source query whose shell image won. flags bit1
  // is explicit non-inherit; fractal-term hits and inherit retain the
  // existing base path without a second sample.
  const shadeBalloonPalette = balloon
    ? `
  if ((shade.flags & 2u) != 0u && hi.shell > 0.5) {
    let balloonU = clamp(
      length(hi.colorPos - params.balloonCenter) / params.balloonRho,
      0.0,
      1.0,
    );
    let balloonIndex = min(floor(balloonU * 256.0), 255.0);
    base = textureSampleLevel(
      balloonLutTex,
      lutSamp,
      vec2f((balloonIndex + 0.5) / 256.0, 0.5),
      0.0,
    ).rgb;
  }`
    : "";

  // The echo's own tint (balloon only), at the BASE-ALBEDO site
  // — after the colour source resolves `base`, before the sRGB decode and
  // the lighting product — so the inverted copy reads as an echo rather
  // than as more of the same object, while the shell still shades as
  // geometry and the specular stays untinted (the `envTint` rule two
  // paragraphs down). `hi.shell` is the union argmin's attribution, so a
  // FRACTAL-term hit is untouched at ANY strength; and strength 0 — the
  // packer's default and the document's absent-field value — is
  // `mix(x, y, 0)` = x exactly, today's frame byte for byte. A
  // non-balloon kernel emits NOTHING here: it has no `shell` member to
  // read, and its shade text must stay the shipped one.
  const shadeBalloonTint = balloon
    ? `
  base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);`
    : "";

  // The pattern arm's call, at the base-albedo site — AFTER the colour
  // source and the balloon palette/tint, BEFORE lighting and fog (the
  // document's order: color source -> balloon palette -> tint -> pattern ->
  // lighting -> fog).
  // The pattern is object-attached, so the albedo reads the RAW attractor
  // point the hit-info resolved into `hi.source4` (the frame oracle's
  // source4: visible hit -> balloon source query -> inverse 4D view ->
  // final inverse; a fold final is the winning branch's already-resolved
  // tuple). Normalization splits by dimension exactly like the height/
  // radius colour sources: 3D reuses the shared bound centre, 4D the raw
  // bounding radius with the implicit zero centre. The hit's own slot
  // picks its material from the shared B lane (already fetched as `fb`);
  // the footprint is the tier-INDEPENDENT acceptance epsilon at the hit
  // depth — params.pixelEps, the march's own acceptance slope the host
  // packs from the native-height acceptPixelEps — normalized by the raw
  // bounding radius, the GLSL `uAcceptPixelEps * t / uBoundingRadius`
  // twin, so preview and settle tiers cannot change the material detail.
  // Tiled Balloon inherits the winning descent's inverse-final frame,
  // matching both GLSL twins. Keep the older tiling-only source byte-exact;
  // its historical direct tilingPoint read remains outside this new arm.
  const shadePattern = pattern
    ? core4
      ? `
  let objectP = ${tiling && !balloon ? "hi.tilingPoint" : "hi.source4"}.xyz / params.boundingRadius;
  let patternFootprint = params.pixelEps * t / params.boundingRadius;
  base = patternShade(base, objectP, fb, shade.patternCalibration, hi.sheets, patternFootprint);`
      : `
  let objectP = (${tiling && !balloon ? "hi.tilingPoint" : "hi.source4"}.xyz - params.boundCenter) / params.boundingRadius;
  let patternFootprint = params.pixelEps * t / params.boundingRadius;
  base = patternShade(base, objectP, fb, shade.patternCalibration, hi.sheets, patternFootprint);`
    : "";

  // The march entry's gate: balloon mode drops the
  // visible-sphere gate (every ray can hit the enclosing shell) and caps
  // at the oracle's far horizon `|ro − c| + far`; capped rays keep the
  // same MISS path (background). The dither applies at t = 0, where its
  // max(t, 1.0) scale is exactly the GLSL arm's. The non-balloon arm is
  // the shipped text, byte for byte.
  // What a sphere-gate/sphere-exit MISS terminates as. With the
  // ground plane compiled in, the march classifies the miss against the
  // floor (PLANE inside the fade band, MISS past it — beyond fadeEnd the
  // shade would return pure background anyway, so those rays keep the
  // one-write miss path); without it, the literal MISS status — the
  // shipped text, byte for byte. Balloon never composes (throw above),
  // so the step loop's shared sphere-exit write — the balloon gate
  // itself has no early-outs — keeps the literal there too.
  const marchMissStatus = groundPlane
    ? "groundPlaneStatus(ro, rd)"
    : `${SURFACE_GPU_RAY_MISS}.0`;
  // The status side-channel write. Emitted at EVERY exit of
  // marchRays — both sphere-gate early-outs, the defensive non-ACTIVE
  // guard and the fall-through — so a slot's word is this pass's answer
  // and never a stale one; empty, and so byte-identical, without the flag.
  const statusStore = (indent: string): string =>
    statusOut ? `\n${indent}statusOut[slotI] = u32(st.y);` : "";
  const marchGate = balloon
    ? `  // No visible-sphere gate in balloon mode — the enclosing
  // shell can be hit from anywhere, so every ray marches from the
  // camera, capped at the oracle's far horizon.
  let tFar = length(ro - params.balloonCenter) + params.balloonFar;
  var t = st.x;
  if (t < 0.0) {
    t = 0.0;${marchDither}
  }`
    : latticeTiling
      ? `  // Lattice presentation gate: intersect the world observation
  // sphere with the attractor-y slab ONCE, then march only inside the
  // carrier — the finite presentation of an unbounded set (the GLSL
  // arm's entry, one text the host never has to explain). A ray that
  // never enters the carrier is a miss, exactly like the sphere gate.
  let carrier = latticePresentationInterval(${latticeCarrierArgs});
  if (!carrier.ok || params.tilingGroup != ${LATTICE_TILING_CODE}u${
    core4 ? " || params.sliceHalfW > 0.0" : ""
  }) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  let tFar = carrier.tFar;
  if (tFar <= 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  var t = st.x;
  if (t < 0.0) {
    t = carrier.tEnter;${marchDither}
  }`
      : `  // Sphere gate, origin-centered like the GLSL marcher (the emulator's
  // exact arithmetic; recomputed per pass — cheaper than persisting).
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  let sq = sqrt(disc);
  let tFar = -bq + sq;
  if (tFar <= 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  var t = st.x;
  if (t < 0.0) {
    t = max(-bq - sq, 0.0);${marchDither}
  }`;
  // The shade entry's fog-origin gate: balloon mode keeps
  // the sphere-entry recompute but drops the defensive no-intersection
  // miss — a shell hit can sit entirely outside the visible sphere, and
  // that early-out would paint a real hit as background — and clamps
  // tEnter to t so the fog pow never sees a negative base (the GLSL
  // arm's guard); shell hits nearer than the entry read fog-free. The
  // non-balloon arm is the shipped text, byte for byte.
  const shadeGate = balloon
    ? `  // Sphere-gate recompute, only for tEnter (the fog origin) —
  // no defensive no-intersection miss (a shell hit can sit
  // entirely outside the visible sphere).
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  let sq = sqrt(max(disc, 0.0));
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The sphere entry when one exists — and the closest-approach depth
  // max(-bq, 0) for rays that MISS the sphere, NOT 0: both forms meet at
  // the silhouette (disc -> 0 collapses the entry to -bq), so the fog
  // origin is CONTINUOUS across the frame (the GLSL arm's fix — seeding
  // misses from the camera painted the sphere's silhouette as a lighter
  // disc over the shell). Clamped to t: a shell hit can land NEARER than
  // the origin, and the fog pow below must never see a negative base —
  // such hits read fog-free.
  let tEnter = min(max(-bq - sq, 0.0), t);`
    : latticeTiling
      ? `  // Carrier recompute, only for tEnter (the fog origin) — the
  // lattice march's own interval, recomputed exactly as the GLSL arm
  // recomputes the sphere entry. Defensive: a HIT ray always intersected
  // the carrier; a non-ok interval (stale pack or a slab guard) reads
  // fog-free.
  let carrier = latticePresentationInterval(${latticeCarrierArgs});
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The pre-dither carrier entry — exactly main()'s tEnter fog origin.
  let tEnter = select(t, max(carrier.tEnter, 0.0), carrier.ok);`
      : `  // Sphere-gate recompute, only for tEnter (the fog origin) — cheaper
  // than persisting it in the march state.
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    // Defensive — a HIT ray always intersected the gate sphere.
    colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));
    layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
    return;
  }
  let sq = sqrt(disc);
  let t = st.x;
  // --- shade: surface-material.ts main()'s hit path, term for term ---
  let pos = ro + rd * t;
  // The PRE-dither sphere entry — exactly main()'s tEnter fog origin.
  let tEnter = max(-bq - sq, 0.0);`;
  // The shadow tap: the balloon receives shadows, never
  // casts them — shadow rays test the FRACTAL alone, so the enclosing
  // shell cannot black out the scene it wraps. Normal + AO stay on the
  // public union names.
  const shadowDe = balloon ? `${probeDe}Fractal` : probeDe;

  // Per-slot finish lighting (option doc) — these splices stay
  // independent of the material-wire/pattern gate. ONE finishShade emission serves all seven cores: the
  // shade entry below is shared text, which is why the 4D half of this
  // feature costs no extra emission.
  const finishFnText = finish
    ? `
// Per-slot finish lighting — surface-finish.ts's surfaceFinishShadeSource,
// ONE emission shared by every core (the shade entry is shared text).
${surfaceFinishShadeSource(SURFACE_FINISH_WGSL, groundPlane, groundPlane && floorPattern)}`
    : "";
  // The pattern body (surface-pattern-shade.ts's WGSL twin), ONE emission
  // shared by every core — the GLSL tracers' SURFACE_PATTERN arm in the
  // shade kernel's dialect. Spliced into the shade entry alone, exactly
  // like finishFnText, so march/eval kernels stay byte-identical under
  // the flag. Every function reads only its parameters and builtins; the
  // call site supplies the frame reconstruction and the calibration.
  const patternFnText = pattern
    ? `
// Patterned albedo — surface-pattern-shade.ts's surfacePatternShadeSourceWgsl,
// ONE emission shared by every core (the shade entry is shared text).
${surfacePatternShadeSourceWgsl()}`
    : "";
  // The hit slot's two material lanes, hoisted ahead of the color-source
  // branch: the stride-3 slot index the base read used to spell inline,
  // now needed by three reads. The FORWARD cores' hit-info leaves
  // firstChoice at its constructed 0, so slot 0 — the host-selected first
  // positive-weight transform — is their wire (option doc); under balloon,
  // firstChoice comes from
  // the descent at the INVERTED point, so a shell hit inherits its
  // source map's finish for free.
  const shadeSlotCount = condensationShapes
    ? "params.condShadeCount"
    : "params.mapCount";
  const finishLanesFetch = material
    ? `
  // The hit slot's shared material lanes (surfaceMaterialLanes' a/b order).
  let fSlot = clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1);
  let fa = shadeMaps[fSlot * 3 + 1];
  let fb = shadeMaps[fSlot * 3 + 2];`
    : "";
  const shadeBaseRead = material
    ? `base = shadeMaps[fSlot * 3].rgb;`
    : `base = shadeMaps[clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1)].rgb;`;
  // The lighting composition: under finish, the emitted finishShade over
  // the hit slot's lanes (fa/fb fetched above; base already carries
  // shadeBalloonTint's albedo-side mix, so the echo tint's ordering is
  // unchanged); otherwise the fixed Blinn-Phong lines, byte for byte.
  // The fog lines after it are shared — they read col/t/tEnter/bg only.
  const shadeLighting = finish
    ? `  // Parametric finish lighting — surface-finish.ts's finishShade.
  var col = finishShade(base, ${groundPlane ? "pos, " : ""}n, rd, shadow, ao, bg, fa, fb${groundPlane && floorPattern ? ", params.pixelEps" : ""});`
    : `  let diffuse = max(dot(n, shade.lightDir), 0.0);
  let halfVec = normalize(shade.lightDir - rd);
  let specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;
  // Environment tint: the whole light, toward the backdrop
  // sampled along the shading normal, hue-normalized so strength moves
  // color and never brightness; strength 0 is vec3f(1.0), the bit-exact
  // identity (surface-material.ts's envTint, inlined here rather than
  // as a helper). SPECULAR STAYS UNTINTED — the highlight is what keeps
  // a strongly-tinted render from reading monochrome.
  let envE = mix(shade.bgBottom, shade.bgTop, n.y * 0.5 + 0.5);
  let envTint =
    mix(vec3f(1.0), envE / max(max(envE.r, max(envE.g, envE.b)), 1.0e-4), shade.envStrength);
  let lit = (shade.ambient * ao + (1.0 - shade.ambient) * diffuse * shadow) * envTint;
  // Light in linear space: decode the sRGB base, apply the
  // light/specular product there, re-encode for the canvas.
  let linBase = pow(base, vec3f(2.2));
  var col = pow(linBase * lit + vec3f(specular * shadow), vec3f(1.0 / 2.2));`;

  // The optical transport block (option doc): the ONE shared optics body,
  // the production boundary query, the replay-pass trace and the
  // transportRays entry — emitted after the classic entries so it can
  // reuse packSurfaceLayer/surfaceCoc/shadeGroundPlane, and only under
  // the optics gate (every other kernel byte-identical). The backend
  // dispatch picks the boundary query: the estimator march (absent's
  // meaning, text unchanged) or the closed-solid signed query.
  // The sphere-inversion glass backend RIDES the closed-solid query: the
  // same signed-field march, field taps, medium cross-check and straight
  // shadow visibility, over the family's own signed field — plus the
  // membership gate (option doc), spliced only under this flag so the
  // closed-solid emission stays byte-identical.
  const siGlass = opticsBackend === "sphereInversion";
  const solidQuery = opticsBackend === "closedSolid" || siGlass;
  // The membership gate's branches (the boundary query's phantom-landing
  // gate and membership-crossed bisection, the shadow corridor's gated
  // band): every backend with an exact membership predicate. The general
  // curved solid's is its field's sign (condensation-solid-gpu.ts), so
  // gating a band fire on a real sign flip removes the phantom crossings
  // its union's sub-eps gaps fire — without it they flipped the medium
  // and failed inside-miss or state-mismatch. A MESH-bearing emitter-only
  // solid joins it through the declared-resolution treatment: the sign is
  // exact by declaration for the lattice's own negative region, and the
  // declared band's steep ramp makes the bisection the robust wall-finder.
  // The emitter-only analytic closed-solid emission stays byte-identical.
  const membershipGate =
    siGlass || condensationSolid !== null || solidMeshStrideCap !== null;
  // The mesh band's interior stride rule (the declared-resolution
  // treatment): inside the declared solid (f < 0) the stride caps at the
  // declared cell radius — |f| overstates the clearance there (the
  // blanket's constant -2r, the deep nodes' sd - r) — while outside it is
  // the certified bound and steps unchanged. Absent, the line is today's
  // text byte for byte.
  const solidMeshStrideLineWgsl = solidMeshStrideCap
    ? `select(abs(f) * params.stepScale, min(abs(f) * params.stepScale, ${wgslFloatLit(solidMeshStrideCap)}), f < 0.0)`
    : "abs(f) * params.stepScale";
  // The finite-solid backend: the exact DDA over the construction. The
  // codegen gate above pinned it to the finite cores, so the display
  // source (and its finiteLift the DDA reads) is always in the same
  // kernel.
  const finiteQuery = opticsBackend === "finiteSolid";
  // The general word tree's per-map media ride the finite query when the
  // wire carries a media table (every production session does): medium
  // codes on every path, per-medium materials at binding 13, opaque
  // terminals. A table-less general wire is the single-material solid and
  // keeps the grid DDA's trace text (the walk's claim codes 0/1 ARE its
  // glass-code-1 form).
  const finiteMedia =
    finiteQuery && finiteGeneral !== null && finiteGeneral.media !== undefined;
  // The inside-miss replay dump (opts.transportDump): shade mode + the
  // finite query only. Everything it touches — binding 17, the trace
  // signature's extra parameter, the write site — is emitted only here,
  // so every other session's source is byte for byte today's.
  const transportDump = finiteQuery && (opts.transportDump ?? false);
  // The bench's chain-dump instrument (opts.transportChainDump): every
  // chained boundary query a transportTrace makes, 12 vec4f per event per
  // dispatch slot at binding 18 — the kernel's OWN chain (its states fed
  // through its own f32 fork), which neither the twin's chain replay nor
  // the f32-mimicking fork replay can reproduce (both resolve where the
  // kernel cycles; measured on finiteGeneralSierpinski3). Same emission
  // discipline as transportDump: absent, every other session's source is
  // byte for byte today's.
  const transportChainDump = finiteQuery && (opts.transportChainDump ?? false);
  // The closed-solid field's emission, per dimension. In 3D it is the
  // condensation term at the root (the signed certified bound the primary
  // march reads). In 4D the term's hypot form is a distance to the shape
  // flat and reads ZERO throughout its interior — no negative region for
  // a signed traversal — so the 4D field is the ADDITIVE-PENALTY form
  // (condensation-de.ts's condensationSignedDistance4, mirrored):
  // sigmaMin · sdShape + |local w|, union min — the textbook max-form
  // intersection SDF is REFUSED here, because at w = 0 it reads
  // max(sd, 0) = 0 inside (a zero-thickness member kills the negative
  // region); the penalty form is exact at the canonical pose where the
  // member's measure vanishes identically and degrades to honest
  // refusals off it. Graph-directed selection and hybrid schedules are
  // refused for this backend, so the emitter loop needs neither gate.
  const siLift = core === "sphereInv4" ? "liftSphereInv4(p)" : "p";
  const transportSolidFieldWgsl = !solidQuery
    ? ""
    : siGlass
      ? `// The sphere-inversion SIGNED field (opticsBackend "sphereInversion") —
// sphere-inversion-de${core4 ? "-4d" : ""}.ts's sphereInversionSignedDistance${core4 ? "4" : ""} in f32
// (surface-sphere-inversion-gpu.ts's sphereInversionSignedF32): the
// shipped unsigned estimator outside, the member's transported certified
// clearance inside, the untransported folded value at a negative
// non-DOMAIN status exactly as on the CPU (unreachable by the fold
// argument).${
          core4
            ? ` The displayed point lifts through the live rotor/slice: a
// slice's clearance is at least the 4D clearance, so the 4D field is a
// certified in-slice field with no slice-aware correction.`
            : ""
        }
fn transportSolidField(p: vec3f) -> f32 {
  let res = siEstimate(${siLift});
  return select(res.d, -res.clear, res.clear >= 0.0);
}

// EXACT membership in the displayed set (sphereInversionContains${core4 ? "4" : ""}):
// the fold reaches the domain and the folded point lies in the seed. Never
// a threshold on the field. The crossing gate below asks this, not the sign
// of a certified BOUND that also reaches ~0 at every near-kissing tangency.
fn transportSolidContains(p: vec3f) -> bool {
  return siEstimate(${siLift}).clear >= 0.0;
}${siExactNormal ? siExactNormalWgsl(core4) : ""}`
      : core4 && condensationSolid
        ? condensationSolidWgslSource(condensationSolid, {
            canonicalFast: condensationSolidFast === true,
          })
        : core4
          ? `// The closed-solid field (opticsBackend "closedSolid"), 4D form —
// condensation-de.ts's condensationSignedDistance4 mirrored. The hypot
// estimator's interior reads ZERO on the shape flat (hypot(max(sd,0), w)
// = 0 whenever sd < 0 and w = 0), so it has no negative region for a
// signed traversal — the measured 4D envelope arm resolved nothing off
// it, both engines crawling identically. The signed field is the
// intrinsic solid's field plus the flat's distance as a penalty:
// sigmaMin · sdShape + |local w|, union min. Where the displayed slice
// carries the flat (the canonical composition: w-untouched lifts,
// w0 = 0, a w-preserving rotor) the penalty vanishes IDENTICALLY and
// the field is exactly the 3D solid field; off it the penalty forms a
// lens-shaped slab around the flat whose failures are honest refusals.
// The displayed point embeds through the live rotor/slice exactly as
// the descent's prologue does. Graph-directed selection and hybrid
// schedules are refused for this backend, so the emitter loop needs
// neither gate.
fn transportSolidField(p: vec3f) -> f32 {
  let q = rotorInvApply4(vec4f(p, params.w0));
  var best = 1e30;
  for (var e = 0u; e < params.condEmitterCount; e++) {
    let m = maps[params.mapCount + e];
    let local = mapApply4(m, q);
    let sd = condensationShapeSdf(u32(m.p0.z), local.xyz);
    let d = m.p0.x * sd + abs(local.w);
    if (d < best) {
      best = d;
    }
  }
  return best * ${wgslFloatLit(SHAPE_MARCH_SAFETY)};
}${
              // The mesh emitter's declared-resolution treatment (the 3D
              // branch's rule one dimension up): the membership gate's exact
              // predicate, the field's own sign — exact BY DECLARATION for
              // the lattice's negative region. Emitted only for a
              // mesh-bearing emitter-only solid.
              solidMeshStrideCap
                ? `

// Membership is the field's sign, EXACT BY DECLARATION for the mesh
// lattice's own negative region (the declared solid — the transport
// contract's declared-resolution treatment).
fn transportSolidContains(p: vec3f) -> bool {
  return transportSolidField(p) <= 0.0;
}`
                : ""
            }`
          : condensationSolid
            ? condensationSolidWgslSource(condensationSolid)
            : `// The closed-solid field (opticsBackend "closedSolid"): the session's
// SIGNED closed-solid union — the condensation term at the root, the
// same SAFETY-scaled certified bound the primary march reads, so the
// query's crossing scale applies to the field the primary hit was
// found with.
fn transportSolidField(p: vec3f) -> f32 {
  return condensationTerm(p, 1.0, 0u);
}${
                // The mesh emitter's declared-resolution treatment: the
                // membership gate needs the exact predicate — the field's
                // own sign, exact BY DECLARATION for the lattice's negative
                // region (the declared solid). Emitted only for a
                // mesh-bearing emitter-only solid; every other session's
                // source is byte for byte today's.
                solidMeshStrideCap
                  ? `

// Membership is the field's sign, EXACT BY DECLARATION for the mesh
// lattice's own negative region (the declared solid — the transport
// contract's declared-resolution treatment).
fn transportSolidContains(p: vec3f) -> bool {
  return transportSolidField(p) <= 0.0;
}`
                  : ""
              }`;
  // The closed-solid straight shadow visibility (the rear-scene task):
  // the floor corridor's shadow ray through the session's optical
  // solid. A bounded march of the SIGNED field along an UNREFRACTED ray,
  // pairing the solid's crossings — each entry pays (1 - Fresnel) into a
  // per-channel transmittance, Beer attenuates over the traversed
  // interior, each exit pays (1 - Fresnel), and a
  // total-internal-reflection exit contributes nothing straight through
  // (the light exits elsewhere — a caustic this model does not promise).
  // This is the selected thin-layer visibility model for
  // direct-light/shadow rays: the solid attenuates instead of
  // occluding, and geometry outside it shades exactly as the corridor's
  // penumbra always did (there is none in a closed-solid session — the
  // displayed object IS the solid, so the penumbra's opaque-occluder
  // test would read the glass itself and black out the floor beneath
  // it). Bounded work: the strides step the certified field's |f| on
  // both sides — a signed union field understates the distance on both
  // of them, so no stride can overshoot the boundary and the band above
  // is always sampled — and the runtime's own shadow budget paces the
  // march
  // (SURFACE_GPU_TRANSPORT_SHADOW_STEPS — the caps are the runtime's,
  // not the document's), and an exhausted march returns the
  // transmittance accumulated so far — an over-report, disclosed here,
  // never a fabricated occluder. The material is slot 0's resolved
  // optics lanes (per-slot scales exist; the corridor reads the
  // session's first slot — the recorded attribution approximation).
  //
  // Emitted AHEAD of the shade entry (beside the field the transport
  // block also reads) so shadeGroundPlane's corridor can call it; the
  // optics body moves up beside it for the same reason — the ONE shared
  // math text, still spliced once, now ahead of every consumer.
  const solidShadowVisibilityWgslTaps = /* wgsl */ `fn transportShadowVisibility(
  origin: vec3f,
  dir: vec3f,
  ballC: vec3f,
  ballR: f32,
  visR: f32,
) -> vec3f {
  // The corridor's analytic gates, evaluated here so the corridor's
  // call is one line: ball-behind (along <= 0) and a closest approach
  // clearing 1.05 R + 0.3 * along certify the ray misses the certified
  // ball entirely — nothing attenuates it, transmittance 1, zero field
  // evals (the GLSL arm's corridor certificates, verbatim).
  let toC = ballC - origin;
  let along = dot(toC, dir);
  let perp2 = dot(toC, toC) - along * along;
  let corridor = ballR * 1.05 + 0.3 * along;
  if (along <= 0.0 || perp2 >= corridor * corridor) {
    return vec3f(1.0);
  }
  let lane0 = opticsMaps[0u];
  let lane1 = opticsMaps[1u];
  let ior = lane0[0];
  let radius = lane0[1];
  let absorb = vec3f(lane0[2], lane0[3], lane1[0]);
  let eps = ${DIELECTRIC_CROSSING_EPS_REL} * radius;
  var trans = vec3f(1.0);
  var inside = transportSolidField(origin) < 0.0;
  var cosEnter = 1.0;
  var segStart = 0.0;
  var ts = ballR * 4.0e-4;
  for (var i = 0u; i < ${SURFACE_GPU_TRANSPORT_SHADOW_STEPS}u; i++) {
    let sp = origin + dir * ts;
    let f = transportSolidField(sp);
    if (!(f > -1.0e30)) {
      break;
    }
    if (abs(f) < eps${
      membershipGate
        ? ` &&
        // The membership gate (the backend's option doc): a band fire is
        // an interface only where exact membership flips across it.
        transportSolidContains(sp + dir * (2.0 * eps)) != inside`
        : ""
    }) {
      // The declared crossing band: the boundary is here, within the
      // declared resolution. Fire the state's crossing (entry when the
      // march is outside, exit when inside), then leave the band — it
      // is ±eps in FIELD value and the SAFETY-scaled field's gradient
      // at a face is below 1, so the band can be wider in SPACE than
      // one fixed skip; a bounded advance until the sample reads
      // |f| >= eps keeps one crossing per band (a re-fire would pay
      // the interface's Fresnel pair a second time).
      if (inside) {
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        let segLen = ts - segStart;
        let beer = vec3f(
          exp(-absorb[0] * segLen / radius),
          exp(-absorb[1] * segLen / radius),
          exp(-absorb[2] * segLen / radius),
        );
        let entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
        let exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
        trans = trans * beer * (entryPass * exitPass);
        cosEnter = 1.0;
        inside = false;
        if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
          // Total internal reflection at the exit — the straight ray
          // keeps its energy inside; nothing transmits here.
          break;
        }
      } else {
        inside = true;
        segStart = ts;
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        cosEnter = abs(dot(dir, n));
      }
      ts = ts + 2.0 * eps;
      var bandGuard = 0u;
      loop {
        let fq = transportSolidField(origin + dir * ts);
        if (!(fq > -1.0e30) || abs(fq) >= eps) {
          break;
        }${
          membershipGate
            ? `
        // The exact predicate ends the advance once the sample agrees with
        // the medium the crossing established: a transported BOUND's band
        // is many times wider in space than the interface (the measured
        // band width is in docs/sphere-inversion-family.md).
        if (transportSolidContains(origin + dir * ts) == inside) {
          break;
        }`
            : ""
        }
        ts = ts + 2.0 * eps;
        bandGuard = bandGuard + 1u;
        if (bandGuard >= 4u) {
          break;
        }
      }
      continue;
    }
    if ((f < 0.0) != inside${
      membershipGate ? " && transportSolidContains(sp) != inside" : ""
    }) {
      // A stride jumped clean across the band: the crossing happened
      // between the samples; report it here (within one stride — the
      // strides step the field itself, so no far overshoot exists).
      if (inside) {
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        let segLen = ts - segStart;
        let beer = vec3f(
          exp(-absorb[0] * segLen / radius),
          exp(-absorb[1] * segLen / radius),
          exp(-absorb[2] * segLen / radius),
        );
        let entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
        let exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
        trans = trans * beer * (entryPass * exitPass);
        if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
          break;
        }
      } else {
        segStart = ts;
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        cosEnter = abs(dot(dir, n));
      }
      inside = f < 0.0;
    }
    ts = ts + clamp(${solidMeshStrideLineWgsl}, ballR * 2.0e-4, visR);
    if (dot(sp - ballC, dir) > 0.0 && length(sp - ballC) > ballR * 1.05) {
      break;
    }
  }
  if (inside) {
    // Budget end inside the solid: the traversed interior attenuates
    // what accumulated so far; the unclosed exit's Fresnel stays
    // optimistic (the over-report disclosed above).
    let segLen = ts - segStart;
    let beer = vec3f(
      exp(-absorb[0] * segLen / radius),
      exp(-absorb[1] * segLen / radius),
      exp(-absorb[2] * segLen / radius),
    );
    trans = trans * beer * (1.0 - dielectricFresnel(cosEnter, 1.0, ior));
  }
  return clamp(trans, vec3f(0.0), vec3f(1.0));
}
`;
  // The exact-normal arm routes the shadow march's four crossing normals
  // through transportSolidNormal (exact, the taps as its fallback — the same
  // tap text as these inline blocks, so the fallback is unchanged).
  const solidShadowVisibilityWgsl = siExactNormal
    ? replaceExactly(
        solidShadowVisibilityWgslTaps,
        SHADOW_TAP_NORMAL_WGSL,
        "        let n = transportSolidNormal(sp, dir, eps);\n",
        4,
      )
    : solidShadowVisibilityWgslTaps;
  const solidShadowEarly = optics
    ? `// ---- dielectric optical transport (docs/surface-dielectric-transport.md)
// ---- surface-dielectric.ts's emitted WGSL optics body, verbatim — the
// ONE shared math text the backends splice; no restated constants.
// Emitted AHEAD of the shade entry so the closed-solid floor corridor's
// straight shadow visibility shares it; the transport block below
// reuses the same definitions.
${dielectricOpticsSource("wgsl")}${
        solidQuery
          ? `\n${transportSolidFieldWgsl}\n${solidShadowVisibilityWgsl}`
          : ""
      }${
        finiteQuery
          ? `

// ---- the finite-solid DDA (surface-finite-solid-gpu.ts's
// finiteSolidTransportSource): the exact boundary query the transport
// walks, with the full anchor contract in and out.
${
  finiteGeneral
    ? `// The GENERAL word tree walk: the reference's endpoint sweep over the
// document's own maps, pruned, in f32.
${finiteSolidGeneralTransportSource(core4 ? 4 : 3, finiteGeneral, finiteLevel ?? 0)}${
        finiteComposite ? finiteCompositeTransportSource() : ""
      }`
    : finiteSolidTransportSource(core4 ? 4 : 3, opts.finiteCacheCrossings)
}`
          : ""
      }`
    : "";
  const finiteTransportWorkSource = transportChunk
    ? `

// Same-trace scheduling storage: ${FINITE_TRANSPORT_BUFFER_HEADER_BYTES}-byte batch
// header, then ${FINITE_TRANSPORT_WORK_HEADER_BYTES}-byte slot headers and the
// unchanged ${siGlass ? "generic" : "finite"} paths. Only live stack entries are read or written.
struct FiniteTransportWork {
  radiance: vec3f,
  residual: f32,
  sp: u32,
  processed: u32,
  done: u32,
  pixel: u32,
  replayPass: u32,
  generation: u32,
  pad: vec2u,
  stack: array<TransportPath, ${DIELECTRIC_MAX_STACK}>,
}

struct FiniteTransportBatch {
  initialize: u32,
  running: atomic<u32>,
  generation: u32,
  rayCount: u32,
  // This submission's scheduling quantum (processed paths before a pause):
  // the host's per-chunk choice, never a path or energy limit.
  quantum: u32,${
    siGlass
      ? `
  // The joint pool's per-sample arena stride in rays; 0 is one sample.
  sampleStride: u32,`
      : `
  pad0: u32,`
  }
  pad1: u32,
  pad2: u32,
  slots: array<FiniteTransportWork>,
}

${
  siGlass
    ? `// The sphere-inversion cores read their table from binding 1, so the
// continuation takes its own binding: the transport entry's tenth storage
// buffer (the adapter's per-stage ceiling is requested for optics sessions).
@group(0) @binding(16) var<storage, read_write> finiteWork: FiniteTransportBatch;${
        transportLog
          ? `
// THE PENDING CHAIN'S REPLAY LOG: binding 19 is one index word per pool
// slot (0xffffffff = this slot traces without a log), binding 20 the log
// slots' two regions each. Both are written by the host's pool only
// between dispatches and by the trace's own lane — one invocation per
// slot — so no two lanes race a region.
@group(0) @binding(19) var<storage, read_write> transportLogIndex: array<u32>;
@group(0) @binding(20) var<storage, read_write> transportLogData: array<u32>;`
          : ""
      }`
    : `// Finite cores have no map buffer. Reuse its unused binding rather than
// increasing the transport entry's storage-binding requirement.
@group(0) @binding(1) var<storage, read_write> finiteWork: FiniteTransportBatch;`
}

fn finiteWorkReset(slotI: u32, ray: u32, replayPass: u32) {
  finiteWork.slots[slotI].radiance = vec3f(0.0);
  finiteWork.slots[slotI].residual = 0.0;
  finiteWork.slots[slotI].sp = 0u;
  finiteWork.slots[slotI].processed = 0u;
  finiteWork.slots[slotI].done = 0u;
  finiteWork.slots[slotI].pixel = ray;
  finiteWork.slots[slotI].replayPass = replayPass;
  finiteWork.slots[slotI].generation = finiteWork.generation;
  finiteWork.slots[slotI].pad = vec2u(0u);
}

// A stale batch or corrupt continuation is a disclosed invalid sample.
// Never resume another pixel's paths, count it as RUNNING, or emit its light.
fn finiteWorkReject(slotI: u32, ray: u32, replayPass: u32) {
  if (slotI < arrayLength(&finiteWork.slots)) {
    finiteWorkReset(slotI, ray, replayPass);
    finiteWork.slots[slotI].done = 1u;
  }
  if (ray < arrayLength(&transportState) / 2u &&
      ray < arrayLength(&colorOut) && ray < arrayLength(&layerOut)) {
    transportState[ray * 2u] = vec4f(0.0);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_INVALID), 0.0, f32(TRANSPORT_REASON_INVALID_INPUT), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, 0.0);
  }
  transportStatusOut[slotI] = TRANSPORT_STATUS_INVALID;
}`
    : "";
  const opticsBlock = optics
    ? `
// ---- dielectric optical transport (docs/surface-dielectric-transport.md)
// ---- the shared WGSL optics body is spliced AHEAD of the shade entry
// (the closed-solid floor corridor's straight shadow visibility reads
// it); the transport machinery below reuses those definitions.
struct TransportPath {${
        finiteQuery
          ? `
  // Shader-private stride: three vec3/scalar pairs occupy 0..47; the
  // canonical anchor vectors occupy 48..95; flags at 96/100/104 round
  // to 112 bytes at alignment 16. The generic displayed anchor is unused.
  origin: vec3f,
  inside: u32,
  dir: vec3f,
  interfaces: u32,
  energy: vec3f,
  bound: f32,
  finiteIntrinsic: vec4f,
  finitePlanes: vec4i,
  finiteCells: vec4i,
  anchorPresent: u32,
  exitPresent: u32,
  finiteMask: u32,`
          : `
  origin: vec3f,
  dir: vec3f,
  energy: vec3f,
  inside: u32,
  interfaces: u32,
  bound: f32,
  anchorPresent: u32,
  // The extra anchored-restart skip beyond the 2·eps baseline, in world
  // units. Zero for every child (their anchors are the query's own
  anchorPoint: vec3f,
  anchorPad2: u32,
  // The transmitted child of an exit crossing — the only path whose
  // terminal reads the rear scene through the glass, and the only one
  // the optical distortion displaces (its origin at a terminal IS that
  // exit point: the ray origin moves only at events). Every other child
  // resets the flag, so a mirror view at a later entry never displaces.
  exitPresent: u32,`
      }
}${finiteTransportWorkSource}

struct TransportBoundary {
  // 1 boundary, 2 miss, 3 refused
  kind: u32,
  reason: u32,
  t: f32,
  normal: vec3f,${
    finiteQuery
      ? `
  // The DDA's anchor out, copied into every child of the event.
  anchorIntrinsic: vec4f,
  anchorMask: u32,
  anchorPlanes: vec4i,
  anchorCells: vec4i,`
      : ""
  }
}

struct TransportTrace {
  radiance: vec3f,
  residual: f32,
  status: u32,
  failure: u32,
  reason: u32,
}

const TRANSPORT_STATUS_PENDING = ${SURFACE_GPU_TRANSPORT_PENDING}u;
const TRANSPORT_STATUS_COMPLETE = ${SURFACE_GPU_TRANSPORT_COMPLETE}u;
const TRANSPORT_STATUS_RESIDUAL = ${SURFACE_GPU_TRANSPORT_RESIDUAL}u;
const TRANSPORT_STATUS_UNRESOLVED = ${SURFACE_GPU_TRANSPORT_UNRESOLVED}u;
const TRANSPORT_STATUS_INVALID = ${SURFACE_GPU_TRANSPORT_INVALID}u;
const TRANSPORT_FAILURE_PROCESSED = ${SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED}u;
const TRANSPORT_FAILURE_INTERFACES = ${SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES}u;
const TRANSPORT_FAILURE_STACK = ${SURFACE_GPU_TRANSPORT_FAILURE_STACK}u;
const TRANSPORT_FAILURE_TRAVERSAL = ${SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL}u;
const TRANSPORT_FAILURE_INSIDE_MISS = ${SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS}u;
const TRANSPORT_REASON_VISIT_CAP = ${SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP}u;
const TRANSPORT_REASON_INVALID_INPUT = ${SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT}u;
const TRANSPORT_RADIANCE_BOUND = ${DIELECTRIC_ENVIRONMENT_BOUND}.0;
const TRANSPORT_ERROR_BUDGET = ${DIELECTRIC_ERROR_BUDGET};
const TRANSPORT_INITIAL_THETA = ${DIELECTRIC_INITIAL_BRANCH_THETA};
const TRANSPORT_REPLAY_PASSES = ${DIELECTRIC_REPLAY_PASSES}u;
const TRANSPORT_MAX_STACK = ${DIELECTRIC_MAX_STACK}u;
const TRANSPORT_MAX_PROCESSED = ${transportMaxPaths}u;
const TRANSPORT_MAX_INTERFACES = ${transportMaxPaths}u;${
        transportChunk
          ? `
const TRANSPORT_STATUS_RUNNING = ${FINITE_TRANSPORT_RUNNING}u;`
          : ""
      }
const TRANSPORT_CROSSING_EPS_REL = ${DIELECTRIC_CROSSING_EPS_REL};
const TRANSPORT_ANCHOR_ENVELOPE_REL = ${DIELECTRIC_ANCHOR_ENVELOPE_REL}.0;
const TRANSPORT_QUERY_MAX_STEPS = ${DIELECTRIC_QUERY_MAX_STEPS}u;${
        solidQuery
          ? `
const TRANSPORT_REASON_STATE_MISMATCH = ${SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH}u;`
          : ""
      }${
        transportLog
          ? `
// The pending chain's replay log, word for word the fixture's replay arm's
// rule: a pop whose bound exceeds the recorded pass's theta was processed
// by that pass and consumes its log entry (its cursor advances either way,
// so an exhausted or absent log just recomputes); every other pop answers
// its own query. The writer appends each processed pop's answer
// positionally from the base ordinal latched in its region's header —
// arming mid-trace latches the processed count then, and a consumer
// cursor below the base recomputes the pre-arm pops.
const TRANSPORT_LOG_CAP = ${SPHERE_INVERSION_TRANSPORT_LOG_CAP}u;
const TRANSPORT_LOG_HEADER_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_HEADER_WORDS}u;
const TRANSPORT_LOG_ENTRY_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_ENTRY_WORDS}u;
const TRANSPORT_LOG_REGION_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_REGION_WORDS}u;
const TRANSPORT_LOG_SLOTS = ${SPHERE_INVERSION_TRANSPORT_LOG_SLOTS}u;
const TRANSPORT_LOG_UNARMED = 0xffffffffu;`
          : ""
      }

// The query's declared domain: exactly the primary march's own gates,
// evaluated from the query's own origin/direction. -1.0 means "no
// domain ahead" — an immediate miss.
fn transportDomainExit(origin: vec3f, dir: vec3f) -> f32 {
${
  balloon
    ? `  return length(origin - params.balloonCenter) + params.balloonFar;`
    : latticeTiling
      ? `  let carrier = latticePresentationInterval(origin, dir${
          core4 ? ", params.w0, params.rotorInvR1" : ""
        }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (!carrier.ok || params.tilingGroup != ${LATTICE_TILING_CODE}u${
    core4 ? " || params.sliceHalfW > 0.0" : ""
  }) {
    return -1.0;
  }
  return carrier.tFar;`
      : `  let radius = params.visibleRadius * 1.02;
  let bq = dot(origin, dir);
  let cq = dot(origin, origin) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    return -1.0;
  }
  return -bq + sqrt(disc);`
}
}

// The optical normal: the DE gradient's tetrahedron taps at the optical
// crossing scale — the same estimator the crossing marched, tapped at the
// scale that defines the optical surface (never a display tolerance).
// A vanishing gradient faces the incident ray, the shade entry's own
// fallback discipline; the transport's refraction/reflection math is
// sign-agnostic in the normal (the reflector mirrors across the tangent
// plane, the refractor self-corrects its facing), so no outward-sign
// inference is needed or made.
fn transportOpticalNormal(p: vec3f, dir: vec3f, eps: f32, li: u32) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * surfaceDE(p + e.xyy * eps, 0.0, li) +
    e.yyx * surfaceDE(p + e.yyx * eps, 0.0, li) +
    e.yxy * surfaceDE(p + e.yxy * eps, 0.0, li) +
    e.xxx * surfaceDE(p + e.xxx * eps, 0.0, li);
  return select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
}

// The optical distortion's SMOOTHED normal: the SAME tetrahedron-tap
// discipline, at the coherent world-defined radius
// (DIELECTRIC_DISTORTION_NORMAL_REL of the material's radius — ~20x the
// declared crossing scale), independently of the fine visible surface
// normal. Read over the SAME field the boundary query marches (the signed
// closed-solid field when the backend is the closed-solid one, the
// composed public estimator otherwise). A vanishing gradient returns the
// zero vector — the displacement's applied flag turns that into the
// deterministic straight terminal, never a guessed direction.
fn transportSmoothedNormal(p: vec3f, tapR: f32, li: u32) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * ${solidQuery ? "transportSolidField" : "surfaceDE"}(p + e.xyy * tapR${solidQuery ? "" : ", 0.0, li"}) +
    e.yyx * ${solidQuery ? "transportSolidField" : "surfaceDE"}(p + e.yyx * tapR${solidQuery ? "" : ", 0.0, li"}) +
    e.yxy * ${solidQuery ? "transportSolidField" : "surfaceDE"}(p + e.yxy * tapR${solidQuery ? "" : ", 0.0, li"}) +
    e.xxx * ${solidQuery ? "transportSolidField" : "surfaceDE"}(p + e.xxx * tapR${solidQuery ? "" : ", 0.0, li"});
  let m = length(grad);
  return select(vec3f(0.0), grad / m, m > 1.0e-12);
}

${
  solidQuery
    ? `// The closed-solid normal: the SAME tetrahedron-tap discipline as the
// estimator normal, on the signed field — a smooth closed solid has no
// tied-plane corners to resolve, and a vanishing gradient still faces
// the incident ray. (The signed field itself is spliced ahead of the
// shade entry, where the floor corridor's straight shadow visibility
// shares it.)
fn transportSolidNormal(p: vec3f, dir: vec3f, eps: f32) -> vec3f {${
        siExactNormal
          ? `
  // The exact Möbius normal (the opt-in arm), the taps where it has none.
  let exact = transportSolidExactNormal(p);
  if (dot(exact, exact) > 1.0e-24) {
    return normalize(exact);
  }`
          : ""
      }
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * transportSolidField(p + e.xyy * eps) +
    e.yyx * transportSolidField(p + e.yyx * eps) +
    e.yxy * transportSolidField(p + e.yxy * eps) +
    e.xxx * transportSolidField(p + e.xxx * eps);
  return select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
}

// The closed-solid boundary query (option doc): the estimator query's
// march structure over the SIGNED union field. The sign unlocks the
// inside traversal a refracted child needs: outside, the field
// understates the distance and the march steps it forward; inside, |f|
// is the deepest containing part's certified depth — a lower bound on
// the distance to the union's complement, because the merged interval
// along the ray ends at the LAST containing part's exit — so a step
// cannot cross the boundary without sampling its band. The medium
// state is the caller's and is now CHECKED: at the anchored restart,
// beyond the anchor envelope, a field whose membership contradicts the
// caller's medium refuses state-mismatch (the qualified fixture's
// exact-occupancy discipline, made real by the sign). The crossing
// band is two-sided (|f| < eps); an inside crossing is reported at the
// query point, an outside one advanced to the band's edge. The anchor
// envelope, crossing scale, step budget and domain gate are the
// estimator query's own definitions.
fn transportNextBoundary(
  origin: vec3f,
  dir: vec3f,
  anchorPresent: u32,
  anchorPoint: vec3f,
  inside: u32,
  eps: f32,
  li: u32,
) -> TransportBoundary {
  var result: TransportBoundary;
  result.kind = 3u;
  result.reason = TRANSPORT_REASON_VISIT_CAP;
  result.t = 0.0;
  result.normal = vec3f(0.0);
  var p = origin;
  var t = 0.0;${
    membershipGate
      ? `
  // The membership gate re-anchors at a phantom landing, so the anchor is
  // the march's own state here rather than the caller's argument.
  var anchorOn = anchorPresent;
  var anchorAt = anchorPoint;`
      : ""
  }
  if (anchorPresent == 1u) {
    // Same-boundary suppression, part 1 (the estimator query's rule).
    let skip = 2.0 * eps;
    p = p + dir * skip;
    t = t + skip;
    // The medium cross-check: just past the anchored boundary the
    // field's membership must agree with the caller's medium beyond
    // the anchor envelope — within it, the boundary's own band is
    // consistent with either medium (a grazing child rides it).
    let f0 = transportSolidField(p);
    if (f0 > -1.0e30 &&
        ((inside == 1u && f0 > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) ||
         (inside == 0u && f0 < -TRANSPORT_ANCHOR_ENVELOPE_REL * eps))${
           membershipGate
             ? ` &&
        // With an exact predicate the cross-check asks IT rather than the
        // sign of a bound, which reads the wrong side often enough outside
        // the anchor envelope to refuse honest children.
        transportSolidContains(p) != (inside == 1u)`
             : ""
         }) {
      result.reason = TRANSPORT_REASON_STATE_MISMATCH;
      return result;
    }
  }
  let tFar = transportDomainExit(origin, dir);${
    membershipGate
      ? `
  // The last sample's t, for the membership-crossed branch's bisection.
  var tPrev = t;`
      : ""
  }
  for (var i = 0u; i < TRANSPORT_QUERY_MAX_STEPS; i++) {
    if (tFar < 0.0 || t >= tFar) {
      result.kind = 2u;
      result.reason = 0u;
      result.t = t;
      return result;
    }
    let f = transportSolidField(p);
    if (!(f > -1.0e30)) {
      result.kind = 3u;
      result.reason = TRANSPORT_REASON_INVALID_INPUT;
      return result;
    }${
      membershipGate
        ? `
    if (select((f < 0.0), (f > 0.0), inside == 1u) &&
        (anchorOn == 0u ||
          distance(p, anchorAt) > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) &&
        transportSolidContains(p) != (inside == 1u)) {
      // THE MEMBERSHIP-CROSSED BRANCH (the twin's): the march has LEFT the
      // claimed medium without a band landing — the field's sign and
      // exact membership both contradict the claim. A transported bound's
      // gradient degenerates near a tangency cusp, so the landing's "is
      // the zero ahead" test can read backwards and step past a real exit;
      // unrecovered, the path fails its trace inside-miss. Bisect exact
      // membership between the previous sample and this one and report
      // the crossing at the bracket's claimed-medium end.
      var lo = tPrev;
      var hi = t;
      for (var k = 0u; k < ${SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS}u; k++) {
        let mid = 0.5 * (lo + hi);
        if (transportSolidContains(origin + dir * mid) == (inside == 1u)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      result.kind = 1u;
      result.reason = 0u;
      result.t = lo;
      result.normal = transportSolidNormal(origin + dir * lo, dir, eps);
      return result;
    }
    tPrev = t;`
        : ""
    }
    if (abs(f) < eps) {
      // Land the crossing ON the surface: one secant step along the ray
      // with the field's unit-normalized gradient at the query point.
      // The old band-edge advance (max(f, 0) along the ray) left the
      // hit short of the surface by f·(1−cos) for oblique approaches —
      // the grazing TIR crawl's children drifted across the wall, whose
      // phantom events stalled into caps or escaped the solid entirely.
      // The landing is short by at most (1−|∇f|)·eps and always on the
      // approach side. A touch whose zero is not ahead of the query
      // point within the band's own scale (heading deeper, or a
      // tangency) is not a crossing: step past the band and keep
      // marching, the anchor suppression's own hop.
      let n0 = transportSolidNormal(p, dir, eps);
      let dN = dot(dir, n0);
      let run = select(-1.0, -f / dN, abs(dN) > 1.0e-4);
      if (run >= 0.0 && run <= 32.0 * eps) {
        let dd = run;
        let hitP = p + dir * dd;
        let tc = t + dd;
        // Same-boundary suppression, part 2 (the estimator query's
        // rule), MEDIUM-AWARE: suppress only while the claimed medium
        // continues beyond the landing. A union's corner region puts a
        // DIFFERENT face within the anchor envelope — the distance
        // test alone ate an honest exit crossing there, hopped the
        // child outside with a stale medium, and stranded it (the
        // multi-cell inside-miss mass).
        var suppress = false;${
          membershipGate
            ? `
        if (transportSolidContains(hitP + dir * (2.0 * eps)) == (inside == 1u)) {
          // THE MEMBERSHIP GATE (option doc): the band fired where the
          // certified bound is loose, not at a surface — membership does
          // not flip across this landing, so there is no interface here.
          // Step past it on the SAME budget; a phantom costs steps, never
          // a crossing.
          p = hitP + dir * (2.0 * eps);
          t = tc + 2.0 * eps;
          anchorOn = 1u;
          anchorAt = hitP;
          continue;
        }`
            : ""
        }
        if (${membershipGate ? "anchorOn" : "anchorPresent"} == 1u &&
            distance(hitP, ${membershipGate ? "anchorAt" : "anchorPoint"}) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {
          let fBeyond = transportSolidField(hitP + dir * (2.0 * eps));
          suppress = (inside == 1u && fBeyond < 0.0) ||
            (inside == 0u && fBeyond > 0.0);
        }
        if (suppress) {
          let skip = 2.0 * eps;
          p = hitP + dir * skip;
          t = tc + skip;
          continue;
        }
        result.kind = 1u;
        result.reason = 0u;
        result.t = tc;
        result.normal = transportSolidNormal(hitP, dir, eps);
        return result;
      }
      p = p + dir * (2.0 * eps);
      t = t + 2.0 * eps;
      continue;
    }
    let stride = ${solidMeshStrideLineWgsl};
    p = p + dir * stride;
    t = t + stride;
  }
  return result;
}`
    : `// The production boundary query (module doc): a bounded march of the
// composed PUBLIC estimator from the query origin, crossing at the
// optical scale, with the anchored same-boundary suppression. The medium
// state is the caller's and stays the caller's — the query never infers
// it from a distance sign; the crossing's medium flip is definitional
// (entering = !inside, taken by the trace, not here).
fn transportNextBoundary(
  origin: vec3f,
  dir: vec3f,
  anchorPresent: u32,
  anchorPoint: vec3f,
  eps: f32,
  li: u32,
) -> TransportBoundary {
  var result: TransportBoundary;
  result.kind = 3u;
  result.reason = TRANSPORT_REASON_VISIT_CAP;
  result.t = 0.0;
  result.normal = vec3f(0.0);
  var p = origin;
  var t = 0.0;
  if (anchorPresent == 1u) {
    // Same-boundary suppression, part 1: a child restarts AT its
    // boundary, so step past it before marching (the distance-field
    // analog of the qualified fixture's exact same-face rule).
    let skip = 2.0 * eps;
    p = p + dir * skip;
    t = t + skip;
  }
  let tFar = transportDomainExit(origin, dir);
  for (var i = 0u; i < TRANSPORT_QUERY_MAX_STEPS; i++) {
    if (tFar < 0.0 || t >= tFar) {
      result.kind = 2u;
      result.reason = 0u;
      result.t = t;
      return result;
    }
    let d = surfaceDE(p, 0.0, li);
    if (!(d > -1.0e30)) {
      result.kind = 3u;
      result.reason = TRANSPORT_REASON_INVALID_INPUT;
      return result;
    }
    let dd = max(d, 0.0);
    if (dd < eps) {
      let hitP = p + dir * dd;
      let tc = t + dd;
      if (anchorPresent == 1u &&
          distance(hitP, anchorPoint) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {
        // Same-boundary suppression, part 2: a crossing inside the
        // anchor's envelope is the anchored boundary itself — step past
        // it and keep marching. Gaps narrower than the envelope merge
        // optically; the interface guard bounds what a long grazing
        // stretch costs.
        let skip = 2.0 * eps;
        p = hitP + dir * skip;
        t = tc + skip;
        continue;
      }
      result.kind = 1u;
      result.reason = 0u;
      result.t = tc;
      result.normal = transportOpticalNormal(hitP, dir, eps, li);
      return result;
    }
    let stride = d * params.stepScale;
    p = p + dir * stride;
    t = t + stride;
  }
  return result;
}`
}


// The rear scene's radiance behind an escaped ray, in LINEAR light —
// resolved in PHYSICAL RAY ORDER (docs/surface-dielectric-transport.md,
// the rear-scene contract): an escaped path's boundary query has
// already proven the finite scene interval (the domain this function's
// callers leave) free of the displayed object — every later fractal
// hit is the transport's own boundary event, not a rear scene — so the
// interval is empty by certificate, not by omission, and the terminal
// order is the analytic plane (within its fade band — "the plane beats
// the environment where it intersects") and then the procedural
// background. The plane terminal is the shade entry's own floor shade,
// linearized by the file's 2.2 convention, and its shadow corridor now
// attenuates STRAIGHT through the optical solid under the closed-solid
// backend (transportShadowVisibility) instead of reading the glass as
// an opaque occluder. A backend whose boundary query is not
// co-extensive with the displayed object owes this ONE seam a rear
// march (later fractal hits as shaded terminals, own-slot material);
// both shipped backends' misses certify the interval, so none is
// emitted. Exhaustion is never relabelled: the transport's own
// unresolved statuses stay dark, and the corridor's bounded admission
// keeps its partial result.
fn transportRearRadiance(origin: vec3f, dir: vec3f, bg: vec3f, li: u32) -> vec3f {
${
  groundPlane
    ? `  if (origin.y > params.groundY && dir.y < -1.0e-6) {
    return pow(max(shadeGroundPlane(origin, dir, bg, li).color, vec3f(0.0)), vec3f(2.2));
  }
`
    : ""
}  return pow(max(bg, vec3f(0.0)), vec3f(2.2));
}

fn transportPushCut(child: TransportPath, theta: f32) -> bool {
  return child.bound <= theta;
}

fn transportChildBound(energy: vec3f) -> f32 {
  return dielectricBranchBound(energy[0], energy[1], energy[2], TRANSPORT_RADIANCE_BOUND);
}

${
  finiteMedia
    ? `// The per-map media's materials: a glass medium code k is slot k - 1's
// optics lanes (the host codes each glass map by the FIRST slot carrying
// identical lanes, so a code always names a glass slot); air is index 1.
fn transportMediumIor(medium: u32) -> f32 {
  if (medium == 0u) {
    return 1.0;
  }
  return opticsMaps[(medium - 1u) * 2u][0];
}

fn transportMediumRadius(medium: u32) -> f32 {
  return opticsMaps[(medium - 1u) * 2u][1];
}

fn transportMediumAbsorb(medium: u32) -> vec3f {
  let base = (medium - 1u) * 2u;
  return vec3f(opticsMaps[base][2], opticsMaps[base][3], opticsMaps[base + 1u][0]);
}

`
    : ""
}// The replay-pass trace (the contract's GPU resumption shape): one
// sample, re-traced FROM SCRATCH each pass at the halved theta. The
// primary boundary is the march's own hit — split exactly as the oracle
// splits a boundary event (entering a denser medium cannot TIR) — then
// the oracle's work-list loop, term for term, over the emitted optics
// body. Guards, cuts and compositing are the oracle's own lines; the
// caps are the runtime's (SURFACE_GPU_TRANSPORT_*).
fn transportTrace(
  origin: vec3f,
  dir: vec3f,
  theta: f32,
  ior: f32,
  radius: f32,
  absorb: vec3f,
  bg: vec3f,
  li: u32,
  distortion: f32,${transportChunk ? "\n  workSlot: u32," : ""}${transportDump ? "\n  dbgSlot: u32,\n  dbgPass: u32," : transportChainDump ? "\n  dbgSlot: u32," : ""}
) -> TransportTrace {
  var out: TransportTrace;
  out.radiance = vec3f(0.0);
  out.residual = 0.0;
  out.status = TRANSPORT_STATUS_PENDING;
  out.failure = 0u;
  out.reason = 0u;
  var stack: array<TransportPath, TRANSPORT_MAX_STACK>;
  var sp = 0u;
  var processed = 0u;
  var radiance = vec3f(0.0);
  var residual = 0.0;${
    transportLog
      ? `
  // THE REPLAY LOG'S SLOT STATE: armed = the host gave this pool slot a
  // log slot; logRegion = this slot's first region's word offset. The
  // consumer's cursor rides the slot header's spare word (pad.y): reset
  // with everything else at a pass start, written per shared pop, and
  // restored here on a chunk resume. The identity and pass the log
  // header checks come from the same header — the kernel set both at
  // reset, so a resumed chunk and a fresh one read the same words.
  var logArmed = false;
  var logRegion = 0u;
  var logCursor = 0u;
  let logRay = finiteWork.slots[workSlot].pixel;
  let logPass = finiteWork.slots[workSlot].replayPass;`
      : ""
  }${
    transportChainDump
      ? `
  var chainCursor = 0u;`
      : ""
  }
  let eps = TRANSPORT_CROSSING_EPS_REL * radius;${
    transportChunk
      ? `
  if (${siGlassChunk ? "finiteWork.slots[workSlot].processed != 0u" : "finiteWork.initialize == 0u"}) {
    // Identity and bounds were checked by transportRays before this load.${
      siGlassChunk
        ? `
    // A pool slot starts fresh by its own word, not the header, and a
    // reset slot is the only one with no processed path.`
        : ""
    }
    sp = finiteWork.slots[workSlot].sp;
    processed = finiteWork.slots[workSlot].processed;
    radiance = finiteWork.slots[workSlot].radiance;
    residual = finiteWork.slots[workSlot].residual;
    for (var i = 0u; i < sp; i++) {
      stack[i] = finiteWork.slots[workSlot].stack[i];
    }${
      transportLog
        ? `
    logCursor = finiteWork.slots[workSlot].pad.y;`
        : ""
    }
  } else {`
      : ""
  }${
    transportLog
      ? `
  logArmed = transportLogIndex[workSlot] != TRANSPORT_LOG_UNARMED &&
    transportLogIndex[workSlot] < TRANSPORT_LOG_SLOTS;
  logRegion = transportLogIndex[workSlot] * TRANSPORT_LOG_REGION_WORDS * 2u;`
      : ""
  }
${
  finiteQuery
    ? `  // The exact query owns the first interface as well as every continuation.
  // Start at the camera with unit throughput; the display march only schedules
  // covered pixels and never supplies an optical boundary or normal.
  var primary: TransportPath;
  primary.origin = origin;
  primary.dir = dir;
  primary.energy = vec3f(1.0);
  primary.inside = 0u;
  primary.interfaces = 0u;
  primary.bound = transportChildBound(primary.energy);
  primary.anchorPresent = 0u;
  primary.exitPresent = 0u;
  primary.finiteIntrinsic = vec4f(0.0);
  primary.finiteMask = 0u;
  primary.finitePlanes = vec4i(-1);
  primary.finiteCells = vec4i(-1);
  stack[0] = primary;
  sp = 1u;
`
    : solidQuery
      ? `  // THE QUERY OWNS THE PRIMARY INTERFACE (every signed-field backend:
  // the general curved solid, the emitter-only closed solid, and the
  // sphere-inversion glass — the same rule the curved solid's fix
  // measured, applied to its two siblings). The display march accepts a
  // hit anywhere within its pixel cone, so a silhouette ray can be
  // accepted beside a bead it never enters; a split forced there
  // refracts a chord that starts outside the sphere, meets the wall
  // past the critical angle and circles by total internal reflection
  // until the path caps. All three fields are SIGNED with an exact
  // membership (the curved solid's and C0's is the field's own sign; the
  // sphere-inversion set's is its exact membership predicate), so the
  // query can say whether the ray really enters: one unanchored outside
  // path from the march's hit, whose miss is the rear scene (the
  // near-miss reads as background, as the oracle's trace reads it) and
  // whose boundary is split by the loop like any other.
  var primary: TransportPath;
  primary.origin = origin;
  primary.dir = dir;
  primary.energy = vec3f(1.0);
  primary.inside = 0u;
  primary.interfaces = 0u;
  primary.bound = transportChildBound(primary.energy);
  primary.anchorPresent = 0u;
  primary.anchorPoint = origin;
  primary.anchorPad2 = 0u;
  primary.exitPresent = 0u;
  stack[0] = primary;
  sp = 1u;
`
      : `  // --- the primary split (the march's own hit, entering from outside) ---
  // The accepted hit may sit up to one pixel footprint OUTSIDE the
  // surface; the child's anchored restart keeps the 2·eps baseline and
  // the query's own march reaches the surface — the anchor suppression
  // absorbs the entry crossing (the same boundary the split already bent
  // at) and the crawl machinery owns what follows. Two earlier primary
  // treatments were measured and discarded: a 1.5·hitEps restart skip
  // (it jumped the entry region and stranded edge hits of small cells
  // outside their solid entirely) and a secant re-landing of the child
  // origin (at an edge the smoothed normal faces away from the approach
  // and the landing cannot fire; re-sampling the split normal at the
  // landing re-drew the corner normals for a net loss).
  let n0 = transportOpticalNormal(origin, dir, eps, li);
  let cosI0 = abs(dot(dir, n0));
  let f0 = dielectricFresnel(cosI0, 1.0, ior);
  let bend0 = dielectricRefract(dir[0], dir[1], dir[2], n0[0], n0[1], n0[2], 1.0, ior);
  let reflDir0 = dir - 2.0 * dot(dir, n0) * n0;
  var refl0: TransportPath;
  refl0.origin = origin;
  refl0.dir = reflDir0;
  refl0.energy = vec3f(f0);
  refl0.inside = 0u;
  refl0.interfaces = 1u;
  refl0.anchorPresent = 1u;
  refl0.anchorPoint = origin;
  refl0.anchorPad2 = 0u;
  refl0.exitPresent = 0u;
  refl0.bound = transportChildBound(refl0.energy);
  var refr0: TransportPath;
  refr0.origin = origin;
  refr0.dir = bend0.xyz;
  refr0.energy = vec3f(1.0 - f0);
  refr0.inside = 1u;
  refr0.interfaces = 1u;
  refr0.anchorPresent = 1u;
  refr0.anchorPoint = origin;
  refr0.anchorPad2 = 0u;
  refr0.exitPresent = 0u;
  refr0.bound = transportChildBound(refr0.energy);
  // Push the stronger child first (the oracle's order) so the weaker
  // actual-throughput child is processed first — with the oracle's cut
  // at the push (a grazing entry's weak child can fall below theta).
  if (refl0.bound >= refr0.bound) {
    if (refl0.bound <= theta) {
      residual = residual + refl0.bound;
    } else {
      stack[sp] = refl0;
      sp = sp + 1u;
    }
    if (refr0.bound <= theta) {
      residual = residual + refr0.bound;
    } else {
      stack[sp] = refr0;
      sp = sp + 1u;
    }
  } else {
    if (refr0.bound <= theta) {
      residual = residual + refr0.bound;
    } else {
      stack[sp] = refr0;
      sp = sp + 1u;
    }
    if (refl0.bound <= theta) {
      residual = residual + refl0.bound;
    } else {
      stack[sp] = refl0;
      sp = sp + 1u;
    }
  }
`
}${
        transportChunk
          ? `  }
  let chunkStartProcessed = processed;
`
          : ""
      }  // --- the oracle's work-list loop ---
  loop {
    if (sp == 0u) {
      out.status = select(TRANSPORT_STATUS_COMPLETE, TRANSPORT_STATUS_RESIDUAL, residual > 0.0);
      break;
    }
${
  transportChunk
    ? `    // Pause BEFORE popping: no path, residual term, or arithmetic order
    // changes at a scheduling boundary, so the quantum the host picks per
    // submission moves no pixel. The cumulative guards below remain.
    if (processed - chunkStartProcessed >= finiteWork.quantum) {
      finiteWork.slots[workSlot].sp = sp;
      finiteWork.slots[workSlot].processed = processed;
      finiteWork.slots[workSlot].radiance = radiance;
      finiteWork.slots[workSlot].residual = residual;
      for (var i = 0u; i < sp; i++) {
        finiteWork.slots[workSlot].stack[i] = stack[i];
      }
      atomicAdd(&finiteWork.running, 1u);
      out.status = TRANSPORT_STATUS_RUNNING;
      return out;
    }
`
    : ""
}    // A var, not a let: the corner-class retry adopts the sweep's own
    // medium onto the popped path (WGSL forbids member writes through a
    // let-bound struct).
    var path = stack[sp - 1u];
    sp = sp - 1u;
    if (transportPushCut(path, theta)) {
      residual = residual + path.bound;
      continue;
    }
    if (processed >= TRANSPORT_MAX_PROCESSED) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_PROCESSED;
      break;
    }
    if (path.interfaces >= TRANSPORT_MAX_INTERFACES) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_INTERFACES;
      break;
    }
    processed = processed + 1u;
    ${
      transportLog
        ? `var hit = TransportBoundary();
    var hitFromLog = false;
    if (logArmed && logPass > 0u) {
      // THE REPLAY LOG'S CONSUMPTION (the fixture's replay arm's rule,
      // which verified it on every glass hit): this pop's bound exceeds
      // the recorded pass's theta, so that pass processed it — same
      // inputs, same world, same answer, in the same relative order.
      // Adopt the recorded result without paying for the march. The
      // cursor advances either way, so an exhausted or absent log just
      // recomputes; the header's ray+pass is the identity an INHERITED
      // slot (a promoted speculative trace) fails, recomputing whole.
      // The cursor's ordinal IS the recorded pass's processed ordinal:
      // its pops all carry bound > its theta, so the two sequences are
      // one-to-one, and the base ordinal latched in the header covers
      // mid-trace arming.
      let prevTheta = theta * 2.0;
      if (path.bound > prevTheta) {
        let inReg = logRegion +
          ((logPass + 1u) % 2u) * TRANSPORT_LOG_REGION_WORDS;
        if (transportLogData[inReg] == logRay &&
            (transportLogData[inReg + 1u] & 7u) == logPass - 1u) {
          let base = transportLogData[inReg + 1u] >> 3u;
          let count = transportLogData[inReg + 2u];
          let idx = logCursor - base;
          if (logCursor >= base && idx < count) {
            let e = inReg + TRANSPORT_LOG_HEADER_WORDS +
              idx * TRANSPORT_LOG_ENTRY_WORDS;
            let kr = transportLogData[e];
            hit.kind = kr & 255u;
            hit.reason = (kr >> 8u) & 255u;
            hit.t = bitcast<f32>(transportLogData[e + 1u]);
            hit.normal = vec3f(
              bitcast<f32>(transportLogData[e + 2u]),
              bitcast<f32>(transportLogData[e + 3u]),
              bitcast<f32>(transportLogData[e + 4u]),
            );
            hitFromLog = true;
          }
        }
        logCursor = logCursor + 1u;
        finiteWork.slots[workSlot].pad.y = logCursor;
      }
    }
    if (!hitFromLog) {
      hit = ${
        finiteQuery
          ? `transportFiniteBoundary(
        path.origin,
        path.dir,
        path.anchorPresent,
        path.finiteIntrinsic,
        path.finiteMask,
        path.finitePlanes,
        path.finiteCells,
        path.inside,
      )`
          : `transportNextBoundary(path.origin, path.dir, path.anchorPresent, path.anchorPoint, ${
              solidQuery ? "path.inside, eps, li" : "eps, li"
            })`
      };
    }
    if (logArmed) {
      // THE REPLAY LOG'S WRITE: this pass's own region (the parity
      // ping-pong), its header latched at the first armed pop — the
      // writing ray and pass, the base ordinal this pop starts the log
      // at, the count — then every processed pop's answer, positionally
      // from the base, with the count kept current so the next pass's
      // consumer reads exactly what this pass answered. A refusal rides
      // the log like any other answer: the consuming pass fails at it
      // bit for bit, as the oracle's failure-is-final rule says it must.
      let outReg = logRegion + (logPass % 2u) * TRANSPORT_LOG_REGION_WORDS;
      let wOrd = processed - 1u;
      if (transportLogData[outReg] != logRay ||
          (transportLogData[outReg + 1u] & 7u) != logPass) {
        transportLogData[outReg] = logRay;
        transportLogData[outReg + 1u] = logPass | (wOrd << 3u);
        transportLogData[outReg + 2u] = 0u;
      }
      let wBase = transportLogData[outReg + 1u] >> 3u;
      let wIdx = wOrd - wBase;
      if (wOrd >= wBase && wIdx < TRANSPORT_LOG_CAP) {
        let e = outReg + TRANSPORT_LOG_HEADER_WORDS +
          wIdx * TRANSPORT_LOG_ENTRY_WORDS;
        transportLogData[e] = (hit.reason << 8u) | hit.kind;
        transportLogData[e + 1u] = bitcast<u32>(hit.t);
        transportLogData[e + 2u] = bitcast<u32>(hit.normal[0]);
        transportLogData[e + 3u] = bitcast<u32>(hit.normal[1]);
        transportLogData[e + 4u] = bitcast<u32>(hit.normal[2]);
        transportLogData[outReg + 2u] = wIdx + 1u;
      }
    }`
        : `var hit = ${
            finiteQuery
              ? `transportFiniteBoundary(
        path.origin,
        path.dir,
        path.anchorPresent,
        path.finiteIntrinsic,
        path.finiteMask,
        path.finitePlanes,
        path.finiteCells,
        path.inside,
      )`
              : `transportNextBoundary(path.origin, path.dir, path.anchorPresent, path.anchorPoint, ${
                  solidQuery ? "path.inside, eps, li" : "eps, li"
                })`
          };`
    }${
      finiteQuery
        ? `  // The corner class, resolved the closed-solid backend's way (the
  // geometry re-anchors the split, one query deeper): the event's medium
  // flag rides the INCIDENT direction's coverage, and at a shared-edge
  // crossing the child's own sweep can honestly read the other side —
  // the walk's near-tie corner fires a split whose anchored restart the
  // same walk reads as interior (a driver-divergent rounding of the same
  // near-tie the twin cannot bracket). Re-query ONCE with the flipped
  // claim and adopt what the sweep says; the DDA's own discipline is
  // untouched — it still refused the stale flag, and a query that
  // refuses both ways stays the disclosed unresolved work.
  if (hit.kind == 3u && hit.reason == 3u && path.anchorPresent == 1u) {
    let flipped = ${finiteMedia ? "hit.toMedium" : "1u - path.inside"};
    let retry = transportFiniteBoundary(
      path.origin,
      path.dir,
      path.anchorPresent,
      path.finiteIntrinsic,
      path.finiteMask,
      path.finitePlanes,
      path.finiteCells,
      flipped,
    );
    if (retry.kind != 3u) {
      path.inside = flipped;
      hit = retry;
    }
  }`
        : ""
    }${
      transportChainDump
        ? `
    // THE CHAIN DUMP (the bench's replay instrument): the query state as
    // this trace holds it and the answer it got back, 12 vec4f per event
    // at transportChain[dbgSlot * CAP * 12 + cursor * 12 + k], capped —
    // past the cap the walk continues but stops recording (a cycled chain
    // reports its first CAP events, the divergence's window).
    if (chainCursor < ${SURFACE_GPU_TRANSPORT_CHAIN_CAP}u) {
      let chainBase = (dbgSlot * ${SURFACE_GPU_TRANSPORT_CHAIN_CAP}u + chainCursor) * ${SURFACE_GPU_TRANSPORT_CHAIN_RECORD_VECS}u;
      transportChain[chainBase + 0u] = vec4f(path.origin, f32(path.inside));
      transportChain[chainBase + 1u] = vec4f(path.dir, f32(path.anchorPresent));
      transportChain[chainBase + 2u] = path.finiteIntrinsic;
      transportChain[chainBase + 3u] = vec4f(
        bitcast<f32>(path.finiteMask),
        f32(path.finitePlanes.x),
        f32(path.finitePlanes.y),
        f32(path.finitePlanes.z),
      );
      transportChain[chainBase + 4u] = vec4f(
        f32(path.finitePlanes.w),
        f32(path.finiteCells.x),
        f32(path.finiteCells.y),
        f32(path.finiteCells.z),
      );
      transportChain[chainBase + 5u] = vec4f(
        f32(path.finiteCells.w),
        f32(path.interfaces),
        path.bound,
        0.0,
      );
      transportChain[chainBase + 6u] = vec4f(
        f32(hit.kind),
        f32(hit.reason),
        hit.t,
        ${finiteGeneral ? "f32(hit.fromMedium)" : "0.0"},
      );
      transportChain[chainBase + 7u] = vec4f(hit.normal, ${finiteGeneral ? "f32(hit.toMedium)" : "0.0"});
      transportChain[chainBase + 8u] = vec4f(
        ${finiteGeneral ? "f32(hit.toBranch)" : "0.0"},
        f32(hit.anchorCells.w),
        0.0,
        0.0,
      );
      transportChain[chainBase + 9u] = hit.anchorIntrinsic;
      transportChain[chainBase + 10u] = vec4f(
        bitcast<f32>(hit.anchorMask),
        f32(hit.anchorPlanes.x),
        f32(hit.anchorPlanes.y),
        f32(hit.anchorPlanes.z),
      );
      transportChain[chainBase + 11u] = vec4f(
        f32(hit.anchorPlanes.w),
        f32(hit.anchorCells.x),
        f32(hit.anchorCells.y),
        f32(hit.anchorCells.w),
      );
      chainCursor = chainCursor + 1u;
    }`
        : ""
    }
    if (hit.kind == 3u) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_TRAVERSAL;
      out.reason = hit.reason;
      break;
    }${
      finiteComposite && finiteMedia
        ? `
    // THE COMPOSITE's opaque half (the fixture's media.opaqueMarch): the
    // attractor along this segment, in air or inside glass (reached
    // through it), strictly before the glass walk's next boundary, is an
    // opaque terminal — shaded, with the Beer throughput of the glass the
    // segment crossed. Where glass abuts opaque content the opaque
    // surface wins. The march stops at that boundary.
    let opaque = transportOpaqueMarch(path.origin, path.dir, eps, li, select(-1.0, hit.t, hit.kind == 1u));
    if (opaque.kind == 3u) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_TRAVERSAL;
      out.reason = opaque.reason;
      break;
    }
    if (opaque.kind == 1u && (hit.kind == 2u || opaque.t < hit.t)) {
      var opaqueEnergy = path.energy;
      // The same opaque-claim guard here: an adopted OPAQUE claim is the
      // attractor's own region, never a glass medium to integrate.
      if (path.inside != 0u && path.inside != ${FINITE_SOLID_MEDIUM_OPAQUE}u) {
        let segAbsorb = transportMediumAbsorb(path.inside);
        let segRadius = transportMediumRadius(path.inside);
        opaqueEnergy = vec3f(
          path.energy[0] * dielectricBeerThroughput(segAbsorb[0], opaque.t, segRadius),
          path.energy[1] * dielectricBeerThroughput(segAbsorb[1], opaque.t, segRadius),
          path.energy[2] * dielectricBeerThroughput(segAbsorb[2], opaque.t, segRadius),
        );
      }
      radiance = radiance + opaqueEnergy * transportOpaqueRadiance(
        path.origin + path.dir * opaque.t, path.dir, opaque.normal, opaque.branch, bg, li);
      if (any(radiance != radiance) || any(abs(radiance) > vec3f(3.0e38))) {
        out.status = TRANSPORT_STATUS_INVALID;
        break;
      }
      continue;
    }`
        : ""
    }
    if (hit.kind == 2u) {
      if (${finiteMedia ? "path.inside != 0u" : "path.inside == 1u"}${finiteQuery ? "" : " && path.interfaces != 1u"}) {
        // An inside miss is unresolved, never a background hit — a path
        // that entered through a real crossing cannot miss a closed
        // solid, so this is an anomaly the frame discloses.${
          transportDump
            ? `
        // THE REPLAY DUMP: the failing path's own state as this kernel's
        // f32 holds it, plus the primary ray and the walk's miss, one
        // record per dispatch slot at binding 17 (transportDump's doc).
        transportDebug[dbgSlot * 12u + 0u] = vec4f(origin, theta);
        transportDebug[dbgSlot * 12u + 1u] = vec4f(dir, f32(dbgPass));
        transportDebug[dbgSlot * 12u + 2u] = vec4f(path.origin, bitcast<f32>(path.inside));
        transportDebug[dbgSlot * 12u + 3u] = vec4f(path.dir, bitcast<f32>(path.interfaces));
        transportDebug[dbgSlot * 12u + 4u] = path.finiteIntrinsic;
        transportDebug[dbgSlot * 12u + 5u] = vec4f(path.finitePlanes);
        transportDebug[dbgSlot * 12u + 6u] = vec4f(path.finiteCells);
        transportDebug[dbgSlot * 12u + 7u] = vec4f(
          bitcast<f32>(path.anchorPresent),
          bitcast<f32>(path.exitPresent),
          bitcast<f32>(path.finiteMask),
          eps,
        );
        transportDebug[dbgSlot * 12u + 8u] = vec4f(
          bitcast<f32>(hit.kind), bitcast<f32>(hit.reason), hit.t, 5.0);
        transportDebug[dbgSlot * 12u + 9u] = hit.anchorIntrinsic;
        transportDebug[dbgSlot * 12u + 10u] = vec4f(hit.anchorPlanes);
        transportDebug[dbgSlot * 12u + 11u] = vec4f(hit.anchorCells);`
            : ""
        }
        residual = residual + path.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_INSIDE_MISS;
        break;
      }
      // The rear seam, displaced by the optical distortion when this path
      // read the rear scene THROUGH the glass (exitPresent — the
      // transmitted child of an exit crossing, whose origin here IS that
      // exit point). The origin-only displacement is the parallel slab's
      // exact ray-space reading: the direction is unchanged, so the
      // direction-only background is shift-invariant and the structured
      // plane terminal carries the bend. The front Fresnel split rides the
      // energy and is never touched; the geometry queries never saw the
      // displacement. Every fallback is the deterministic straight
      // terminal: zero distortion, a vanishing smoothed normal, a
      // degenerate tangent (the emitted fn's applied flag).
      var rearOrigin = path.origin;${
        finiteQuery
          ? `
      // Only a downward floor terminal can depend on this origin. Its
      // direction is unchanged by displacement, so other terminals need
      // no field taps. Do not gate on height: displacement can cross it.`
          : ""
      }
      if (${
        finiteQuery && !groundPlane
          ? "false"
          : `path.exitPresent == 1u && distortion > 0.0${
              finiteQuery ? " && path.dir.y < -1.0e-6" : ""
            }`
      }) {
        let nS = transportSmoothedNormal(
          path.origin,
          ${DIELECTRIC_DISTORTION_NORMAL_REL} * radius,
          li,
        );
        let disp = dielectricSlabDisplacement(
          path.dir[0],
          path.dir[1],
          path.dir[2],
          nS[0],
          nS[1],
          nS[2],
          ior,
          distortion * radius,
          distortion * radius,
        );
        if (disp[3] > 0.5) {
          rearOrigin = vec3f(
            path.origin[0] + disp[0],
            path.origin[1] + disp[1],
            path.origin[2] + disp[2],
          );
        }
      }
      let rear = transportRearRadiance(rearOrigin, path.dir, bg, li);
      radiance = radiance + rear * path.energy;
      if (any(radiance != radiance) || any(abs(radiance) > vec3f(3.0e38))) {
        out.status = TRANSPORT_STATUS_INVALID;
        break;
      }
      continue;
    }
    // Boundary event: Beer over the traversed interior segment, then the
    // Fresnel split — the oracle's lines, the emitted optics body's fns.
    // The interface's media derive from the SEGMENT GEOMETRY — which side
    // of the surface the segment started on — not the inherited medium
    // flag: on every honest event the two agree exactly, and on a stale
    // one (the grazing TIR crawl's phantom band crossings, whose child
    // used to escape the solid and miss) the geometry re-anchors the
    // split. The path's inside flag stays the claimed medium the boundary
    // query cross-checks.
    let n = hit.normal;
    let dotDN = dot(path.dir, n);
    let childOrigin = path.origin + path.dir * hit.t;
    let incidentInGlass = ${finiteQuery ? (finiteMedia ? "path.inside != 0u" : "path.inside == 1u") : "dot(path.origin - childOrigin, n) < 0.0"};
    var energy = path.energy;
    if (incidentInGlass) {${
      finiteMedia
        ? `
      // The incident medium's own absorption and Beer radius (the per-map
      // media: a map's optical scale is its own). The adopted OPAQUE claim
      // (a corner retry that adopted the geometry's own region code) is
      // not a glass medium: no Beer read, or the segment's optics lookup
      // is out of bounds (Dawn clamps, an implementation-dependent read).
      let beerInside = select(path.inside, 0u, path.inside == ${FINITE_SOLID_MEDIUM_OPAQUE}u);
      let segAbsorb = transportMediumAbsorb(beerInside);
      let segRadius = transportMediumRadius(beerInside);`
        : ""
    }
      energy = vec3f(
        path.energy[0] * dielectricBeerThroughput(${finiteMedia ? "segAbsorb" : "absorb"}[0], hit.t, ${finiteMedia ? "segRadius" : "radius"}),
        path.energy[1] * dielectricBeerThroughput(${finiteMedia ? "segAbsorb" : "absorb"}[1], hit.t, ${finiteMedia ? "segRadius" : "radius"}),
        path.energy[2] * dielectricBeerThroughput(${finiteMedia ? "segAbsorb" : "absorb"}[2], hit.t, ${finiteMedia ? "segRadius" : "radius"}),
      );
    }${
      finiteMedia
        ? `
    // An OPAQUE subtree ends the path (the per-map media): the face is a
    // shaded terminal in physical ray order — seen through every glass
    // interface the path already crossed, with the Beer throughput of the
    // segment that reached it.
    if (hit.toMedium == FIN_MEDIUM_OPAQUE) {
      radiance = radiance + energy * transportOpaqueRadiance(childOrigin, path.dir, n, hit.toBranch, bg, li);
      if (any(radiance != radiance) || any(abs(radiance) > vec3f(3.0e38))) {
        out.status = TRANSPORT_STATUS_INVALID;
        break;
      }
      continue;
    }
    // Each side's own index (air 1): a glass-glass interface between two
    // materials bends; equal materials never meet (one medium code).
    let fromIor = transportMediumIor(path.inside);
    let toIor = transportMediumIor(hit.toMedium);`
        : `
    let fromIor = select(1.0, ior, incidentInGlass);
    let toIor = select(ior, 1.0, incidentInGlass);`
    }
    let bend = dielectricRefract(path.dir[0], path.dir[1], path.dir[2], n[0], n[1], n[2], fromIor, toIor);
    var abort = false;
    if (bend[3] > 0.5) {
      // Total internal reflection: one child, full (Beer-damped) energy,
      // the reflected direction, the incident medium.
      var child: TransportPath;
      child.origin = childOrigin;
      child.dir = bend.xyz;
      child.energy = energy;
      child.inside = ${finiteMedia ? "path.inside" : "select(0u, 1u, incidentInGlass)"};
      child.interfaces = path.interfaces + 1u;
      child.anchorPresent = 1u;${
        finiteQuery
          ? ""
          : `
      child.anchorPoint = childOrigin;
      child.anchorPad2 = 0u;`
      }
      child.exitPresent = 0u;${
        finiteQuery
          ? `
      child.finiteIntrinsic = hit.anchorIntrinsic;
      child.finiteMask = hit.anchorMask;
      child.finitePlanes = hit.anchorPlanes;
      child.finiteCells = hit.anchorCells;`
          : ""
      }
      child.bound = transportChildBound(energy);
      if (transportPushCut(child, theta)) {
        residual = residual + child.bound;
      } else if (sp >= TRANSPORT_MAX_STACK) {
        residual = residual + child.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_STACK;
        abort = true;
      } else {
        stack[sp] = child;
        sp = sp + 1u;
      }
    } else {
      let f = dielectricFresnel(abs(dotDN), fromIor, toIor);
      var trans: TransportPath;
      trans.origin = childOrigin;
      trans.dir = bend.xyz;
      trans.energy = energy * (1.0 - f);
      trans.inside = ${finiteMedia ? "hit.toMedium" : "select(1u, 0u, incidentInGlass)"};
      trans.interfaces = path.interfaces + 1u;
      trans.anchorPresent = 1u;${
        finiteQuery
          ? ""
          : `
      trans.anchorPoint = childOrigin;
      trans.anchorPad2 = 0u;`
      }
      // Only the transmitted child of an EXIT crossing reads the rear
      // scene through the glass; every other child resets the flag, so a
      // mirror view at a later entry never displaces.
      trans.exitPresent = select(0u, 1u, incidentInGlass${finiteMedia ? " && hit.toMedium == 0u" : ""});${
        finiteQuery
          ? `
      trans.finiteIntrinsic = hit.anchorIntrinsic;
      trans.finiteMask = hit.anchorMask;
      trans.finitePlanes = hit.anchorPlanes;
      trans.finiteCells = hit.anchorCells;`
          : ""
      }
      trans.bound = transportChildBound(trans.energy);
      var refl: TransportPath;
      refl.origin = childOrigin;
      refl.dir = path.dir - 2.0 * dotDN * n;
      refl.energy = energy * f;
      refl.inside = ${finiteMedia ? "path.inside" : "select(0u, 1u, incidentInGlass)"};
      refl.interfaces = path.interfaces + 1u;
      refl.anchorPresent = 1u;${
        finiteQuery
          ? ""
          : `
      refl.anchorPoint = childOrigin;
      refl.anchorPad2 = 0u;`
      }
      refl.exitPresent = 0u;${
        finiteQuery
          ? `
      refl.finiteIntrinsic = hit.anchorIntrinsic;
      refl.finiteMask = hit.anchorMask;
      refl.finitePlanes = hit.anchorPlanes;
      refl.finiteCells = hit.anchorCells;`
          : ""
      }
      refl.bound = transportChildBound(refl.energy);
      // Push the stronger child first, so the weaker actual-throughput
      // child is processed first; Fresnel is not assumed below 0.5.
      var first: TransportPath;
      var second: TransportPath;
      if (refl.bound >= trans.bound) {
        first = refl;
        second = trans;
      } else {
        first = trans;
        second = refl;
      }
      if (transportPushCut(first, theta)) {
        residual = residual + first.bound;
      } else if (sp >= TRANSPORT_MAX_STACK) {
        residual = residual + first.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_STACK;
        abort = true;
      } else {
        stack[sp] = first;
        sp = sp + 1u;
      }
      if (!abort) {
        if (transportPushCut(second, theta)) {
          residual = residual + second.bound;
        } else if (sp >= TRANSPORT_MAX_STACK) {
          residual = residual + second.bound;
          out.status = TRANSPORT_STATUS_UNRESOLVED;
          out.failure = TRANSPORT_FAILURE_STACK;
          abort = true;
        } else {
          stack[sp] = second;
          sp = sp + 1u;
        }
      }
    }
    if (abort) {
      break;
    }
  }
${
  transportChunk
    ? `  finiteWork.slots[workSlot].sp = 0u;
  finiteWork.slots[workSlot].processed = processed;
`
    : ""
}  out.radiance = radiance;
  out.residual = residual;
  return out;
}

// The transport pass: one ray per invocation, replay-pass resumable. The
// pixel's record (binding 14) carries pending identity across passes;
// accepted samples overwrite the seed's pixel with the composed linear
// radiance (encoded and fogged by the hit path's own output lines);
// invalid and schedule-exhausted samples go black — never background —
// with the frame's counts disclosing them.
@compute @workgroup_size(${workgroupSize})
fn transportRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }${
    transportChunk
      ? `
  // The host keeps this batch's ray list and replay threshold fixed until
  // every slot is done. Reject malformed lengths before addressing a slot.
  if (slotI >= arrayLength(&transportStatusOut)) {
    return;
  }${
    siGlassChunk
      ? `
  if (slotI >= arrayLength(&activeList)) {
    finiteWorkReject(slotI, 0xffffffffu, 0u);
    return;
  }
  // THE POOL'S SLOT WORD (the host's transport pool): the ray in the low
  // ${SPHERE_INVERSION_POOL_RAY_BITS} bits, its replay pass above them, a speculative trace in bit
  // 30 and a fresh start in the top bit. A finished slot takes the next
  // queued ray — a later pass's included — so each slot carries its own
  // theta. A SPECULATIVE slot (finite-transport-work.ts) never writes the
  // ray's outputs: it stores its result, and a finished one re-dispatched
  // with the bit clear commits it.
  let slotWord = activeList[slotI];
  let ray = slotWord & ${SPHERE_INVERSION_POOL_RAY_MASK}u;
  let replayPass = (slotWord >> ${SPHERE_INVERSION_POOL_RAY_BITS}u) & ${SPHERE_INVERSION_POOL_PASS_MASK}u;
  let slotStart = finiteWork.initialize == 1u || (slotWord >> 31u) == 1u;
  let specSlot = (slotWord & ${SPHERE_INVERSION_POOL_SPEC_BIT}u) != 0u;
  var commitStored = false;
  // THE JOINT POOL (finite-transport-work.ts): with a nonzero stride the
  // ray is GLOBAL over every supersample's arena, and the pixel and the
  // sample's own sub-pixel offset derive from it. Buffers index by the
  // global ray; only the camera ray reads the pixel.
  let sampleStride = finiteWork.sampleStride;
  var pixelRay = ray;
  var sub = shade.pixelJitter;
  if (sampleStride > 0u) {
    let jitterCount = ${SPHERE_INVERSION_JOINT_SAMPLES_MAX}u;
    let sampleI = ray / sampleStride;
    if (sampleI >= jitterCount || arrayLength(&opticsMaps) < jitterCount) {
      finiteWorkReject(slotI, 0xffffffffu, 0u);
      return;
    }
    pixelRay = ray % sampleStride;
    sub = opticsMaps[arrayLength(&opticsMaps) - jitterCount + sampleI].xy;
  }`
      : `
  let replayPass = u32(shade.transport[0]);
  if (slotI >= arrayLength(&activeList)) {
    finiteWorkReject(slotI, 0xffffffffu, replayPass);
    return;
  }
  let ray = activeList[slotI];`
  }`
      : `
  let ray = activeList[slotI];`
  }${
    transportChunk
      ? `
  if (slotI >= arrayLength(&finiteWork.slots) ||
      finiteWork.rayCount != params.itemCount ||
      finiteWork.rayCount > arrayLength(&finiteWork.slots) ||
      finiteWork.initialize > 1u || finiteWork.generation == 0u ||
      finiteWork.quantum == 0u ||
      replayPass >= TRANSPORT_REPLAY_PASSES ||${
        siGlassChunk
          ? ""
          : `
      shade.transport[0] != f32(replayPass) ||`
      }
      ray >= arrayLength(&states) ||
      ray >= arrayLength(&transportState) / 2u ||
      ray >= arrayLength(&colorOut) || ray >= arrayLength(&layerOut)) {
    finiteWorkReject(slotI, ray, replayPass);
    return;
  }
  if (${siGlassChunk ? "slotStart" : "finiteWork.initialize == 1u"}) {
    finiteWorkReset(slotI, ray, replayPass);
  } else {
    if (finiteWork.slots[slotI].pixel != ray ||
        finiteWork.slots[slotI].replayPass != replayPass ||
        finiteWork.slots[slotI].generation != finiteWork.generation ||
        finiteWork.slots[slotI].done > 1u ||
        finiteWork.slots[slotI].sp > TRANSPORT_MAX_STACK ||
        finiteWork.slots[slotI].processed > TRANSPORT_MAX_PROCESSED ||
        !all(abs(finiteWork.slots[slotI].radiance) <= vec3f(3.0e38)) ||
        !(finiteWork.slots[slotI].residual >= 0.0 &&
          finiteWork.slots[slotI].residual <= 3.0e38)) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    if (finiteWork.slots[slotI].done == 1u) {
      // Preserve this slot's final status while other rays keep running.
      if (finiteWork.slots[slotI].sp != 0u ||
          (transportStatusOut[slotI] & 255u) > ${SURFACE_GPU_TRANSPORT_SKIPPED}u) {
        finiteWorkReject(slotI, ray, replayPass);
        return;
      }${
        siGlassChunk
          ? `
      // THE COMMIT: a finished speculative trace, re-dispatched with the
      // speculative bit clear, writes its stored result once, through the
      // same output lines a trace finishing here would.
      if (specSlot ||
          (finiteWork.slots[slotI].pad.x & ${SPHERE_INVERSION_SPEC_STORED}u) == 0u) {
        return;
      }
      commitStored = true;`
          : `
      return;`
      }
    }
    if (${siGlassChunk ? "!commitStored && (" : ""}finiteWork.slots[slotI].sp == 0u ||
        finiteWork.slots[slotI].processed == 0u ||
        transportStatusOut[slotI] != TRANSPORT_STATUS_RUNNING${siGlassChunk ? ")" : ""}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
  }`
      : ""
  }
  let prevStatus = u32(transportState[ray * 2u + 1u][0]);
  if (prevStatus == TRANSPORT_STATUS_COMPLETE ||
      prevStatus == TRANSPORT_STATUS_RESIDUAL ||
      prevStatus == TRANSPORT_STATUS_INVALID) {${
        transportChunk
          ? `
    if (${siGlassChunk ? "!slotStart && !specSlot" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    // A speculative trace whose ray went final under it (possibly within
    // this very dispatch) stops here without writing: the host drops it.
    finiteWork.slots[slotI].done = 1u;
    transportStatusOut[slotI] = prevStatus;`
          : ""
      }
    return;
  }
  let st = states[ray];
  if (st.y != ${SURFACE_GPU_RAY_HIT}.0) {${
    transportChunk
      ? `
    if (${siGlassChunk ? "!slotStart" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    finiteWork.slots[slotI].done = 1u;
    transportStatusOut[slotI] = ${SURFACE_GPU_TRANSPORT_SKIPPED}u;`
      : ""
  }
    return;
  }
  ${
    siGlassChunk
      ? `let px = pixelRay % params.rasterWidth;
  let py = pixelRay / params.rasterWidth;`
      : `let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  let sub = shade.pixelJitter;`
  }
  ${backdropImageUvWgsl("full")}
  let bg = ${BACKDROP_GRADIENT_WGSL};
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
  let t = st.x;
  let pos = ro + rd * t;
${coverWinnerSeed}  let hi = surfaceDEHitInfo(pos, li);
  let fSlot = clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1);
  let lane0 = opticsMaps[u32(fSlot) * 2u];
  let lane1 = opticsMaps[u32(fSlot) * 2u + 1u];
  if (lane0[0] <= 0.0) {
    // A classic slot: shadeRays owns this pixel exactly as before.${
      transportChunk
        ? `
    if (${siGlassChunk ? "!slotStart" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    finiteWork.slots[slotI].done = 1u;`
        : ""
    }
    transportStatusOut[slotI] = ${SURFACE_GPU_TRANSPORT_SKIPPED}u;
    return;
  }
  let ior = lane0[0];
  let radius = lane0[1];
  let absorb = vec3f(lane0[2], lane0[3], lane1[0]);
  let distortion = lane1[1];${transportChunk ? "" : "\n  let replayPass = u32(shade.transport[0]);"}
  let theta = dielectricReplayTheta(f32(replayPass), TRANSPORT_INITIAL_THETA);${
    siGlassChunk
      ? `
  var traced: TransportTrace;
  if (commitStored) {
    // The stored result, exactly as the speculative trace produced it.
    let packed = finiteWork.slots[slotI].pad.x;
    traced.radiance = finiteWork.slots[slotI].radiance;
    traced.residual = finiteWork.slots[slotI].residual;
    traced.status = packed & 255u;
    traced.failure = (packed >> 8u) & 255u;
    traced.reason = (packed >> 16u) & 255u;
    finiteWork.slots[slotI].pad.x = 0u;
  } else {
    traced = transportTrace(pos, rd, theta, ior, radius, absorb, bg, li, distortion, slotI${transportDump || transportChainDump ? ", slotI" : ""}${transportDump ? ", replayPass" : ""});
  }`
      : `
  let traced = transportTrace(${finiteQuery ? "ro" : "pos"}, rd, theta, ior, radius, absorb, bg, li, distortion${transportChunk ? ", slotI" : ""}${transportDump || transportChainDump ? ", slotI" : ""}${transportDump ? ", replayPass" : ""});`
  }${
    transportChunk
      ? `
  if (traced.status == TRANSPORT_STATUS_RUNNING) {
    // Partial radiance remains private to the work buffer. Neither the
    // pixel nor its outer replay record is finalized at a scheduling pause.
    transportStatusOut[slotI] = TRANSPORT_STATUS_RUNNING;
    return;
  }
  finiteWork.slots[slotI].done = 1u;${
    siGlassChunk
      ? `
  if (specSlot) {
    // Finished speculatively: keep the result in the slot, write nothing.
    // The stored radiance and residual must pass the resume validity check
    // a commit runs through, so a non-finite value (only an INVALID trace
    // makes one, whose output lines write black) is stored as zero.
    let radianceOk = all(abs(traced.radiance) <= vec3f(3.0e38));
    let residualOk = traced.residual >= 0.0 && traced.residual <= 3.0e38;
    finiteWork.slots[slotI].radiance = select(vec3f(0.0), traced.radiance, radianceOk);
    finiteWork.slots[slotI].residual = select(0.0, traced.residual, residualOk);
    finiteWork.slots[slotI].pad.x = ${SPHERE_INVERSION_SPEC_STORED}u | traced.status |
      (traced.failure << 8u) | (traced.reason << 16u);
    transportStatusOut[slotI] = traced.status;
    return;
  }`
      : ""
  }`
      : ""
  }
  if (traced.status == TRANSPORT_STATUS_INVALID) {
    // Never retried, never presented as background: black, disclosed by
    // the frame's invalid count.
    transportState[ray * 2u] = vec4f(0.0, 0.0, 0.0, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_INVALID), f32(traced.failure), f32(traced.reason), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, surfaceCoc(dot(pos - ro, params.fwd)));
    transportStatusOut[slotI] = TRANSPORT_STATUS_INVALID;
    return;
  }
  let accepted = (traced.status == TRANSPORT_STATUS_COMPLETE ||
      traced.status == TRANSPORT_STATUS_RESIDUAL) &&
    traced.residual <= TRANSPORT_ERROR_BUDGET;
  if (accepted) {
    transportState[ray * 2u] = vec4f(traced.radiance, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(traced.status), 0.0, 0.0, f32(replayPass));
    // The hit path's own output lines: linear radiance encoded by the
    // file's 2.2 convention, then the depth fog at the primary hit.
    let display = pow(max(traced.radiance, vec3f(0.0)), vec3f(1.0 / 2.2));
    let radiusG = params.visibleRadius * 1.02;
    let bq = dot(ro, rd);
    let cq = dot(ro, ro) - radiusG * radiusG;
    let sq = sqrt(max(bq * bq - cq, 0.0));
    let visR = params.visibleRadius;
    let tEnter = min(max(-bq - sq, 0.0), t);
    let fog = 1.0 - exp(-0.12 * pow((t - tEnter) * params.fogDensity / max(visR, 1.0e-6), 2.0));
    let col = mix(display, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));
    colorOut[ray] = pack4x8unorm(vec4f(col, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, clamp(fog, 0.0, 1.0), surfaceCoc(dot(pos - ro, params.fwd)));
    transportStatusOut[slotI] = traced.status;
    return;
  }
  // A FAILED trace is final at its first failure, not re-traced (the
  // replay contract's failure-is-final rule, surface-dielectric.ts's
  // DIELECTRIC_REPLAY_PASSES): a path's bound never exceeds its parent's,
  // so the paths a halved theta keeps are an ancestor-closed SUPERSET
  // visited in the same relative order, the failing path is re-created
  // bit for bit, and every later pass fails again at it or earlier. Only
  // the census's failure detail could differ, and it now names the first.
  if (traced.status == TRANSPORT_STATUS_UNRESOLVED ||
      replayPass + 1u >= TRANSPORT_REPLAY_PASSES) {
    // The replay schedule is exhausted (or the trace failed): final
    // unresolved work. Never background — black, disclosed by the frame's
    // unresolved count.
    transportState[ray * 2u] = vec4f(traced.radiance, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_UNRESOLVED), f32(traced.failure), f32(traced.reason), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, surfaceCoc(dot(pos - ro, params.fwd)));
    // The failure kind and refusal reason ride the status word's upper
    // bytes on EVERY backend, so the frame's census names what failed.
    transportStatusOut[slotI] = TRANSPORT_STATUS_UNRESOLVED | (traced.failure << 8u) | (traced.reason << 16u);
    return;
  }
  // Still pending: keep the pending identity; the next pass re-traces
  // this sample from scratch at the halved theta.
  transportState[ray * 2u + 1u] = vec4f(
    f32(TRANSPORT_STATUS_PENDING), f32(traced.failure), f32(traced.reason), f32(replayPass));
  transportStatusOut[slotI] = TRANSPORT_STATUS_PENDING;
}
`
    : "";

  // Keep every non-finite march emission unchanged. The finite primary
  // shares the exact geometry queried by optical continuation; the hybrid
  // display DE remains available for normals, shadow and AO probes.
  const marchBody = finiteComposite
    ? `  // THE COMPOSITE's primary: the glass cells keep their exact walk, the
  // opaque attractor term is sphere-traced like the ordinary IFS Surface
  // render, and the nearer wins. The walk runs ONCE, on the ray's first
  // pass (the seed's negative t), and its boundary rides the state's
  // diagnostic lane (-1 = the walk misses) so the march — bounded per
  // pass like every sphere-traced core — stops at the glass: a surface
  // behind it is the transport's to reach through the glass, never the
  // primary's.
  let firstPass = st.x < 0.0;
  let radius = params.visibleRadius * 1.02;
  let bq = dot(ro, rd);
  let cq = dot(ro, ro) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  let sq = sqrt(disc);
  let tFar = -bq + sq;
  if (tFar <= 0.0) {
    st.y = ${marchMissStatus};
    states[ray] = st;${statusStore("    ")}
    return;
  }
  var t = st.x;
  if (firstPass) {
    t = max(-bq - sq, 0.0);${marchDither}
    // The ray-side state is the camera's glass-only MEDIUM, the walk's
    // medium-code claim (the finite primary's rule).
    let primaryInside = u32(finiteGeneralPointMedium(finiteLift(ro)).x);
    let glass = transportFiniteBoundary(
      ro, rd, 0u, vec4f(0.0), 0u, vec4i(-1), vec4i(-1), primaryInside,
    );
    if (glass.kind == 3u) {
      // A refused walk has no certified nearest glass boundary: exhausted
      // work carrying its reason, the finite primary's rule.
      st.x = t;
      st.y = ${SURFACE_GPU_RAY_EXHAUSTED}.0;
      st.z = 1.0;
      st.w = f32(glass.reason);
      states[ray] = st;${statusStore("      ")}
      return;
    }
    st.w = select(-1.0, glass.t, glass.kind == 1u);
  }
  let tGlass = st.w;
  let tStop = select(tFar, min(tFar, tGlass), tGlass >= 0.0);
  var steps = u32(st.z);
  for (var sIt = 0u; sIt < params.stepsThisPass; sIt++) {
    if (t >= tStop) {
      // The march certified [start, t] free of the opaque term, so a glass
      // boundary inside it is the nearest surface.
      if (tGlass >= 0.0 && tGlass <= tFar) {
        t = tGlass;
        st.y = ${SURFACE_GPU_RAY_HIT}.0;
      } else {
        st.y = ${marchMissStatus};
      }
      break;
    }
    if (steps >= params.marchSteps) {
      st.y = ${SURFACE_GPU_RAY_EXHAUSTED}.0;
      st.w = 0.0;
      break;
    }
    let eps = max(params.pixelEps * t, params.hitFloorEps);
    let d = finOpaqueAt(ro + rd * t, eps, li).d;
    steps++;
    if (d < eps) {
      st.y = ${SURFACE_GPU_RAY_HIT}.0;
      break;
    }
    t += d * params.op_stepScale;
  }
  st.x = t;
  st.z = f32(steps);
  states[ray] = st;${statusStore("  ")}`
    : finiteCore
      ? `  // The finite construction has exact analytic boundaries. One DDA query
  // classifies the primary ray without a distance tolerance or march dither.
  // Ray-side occupancy admits cameras inside an opaque cell as well as
  // outside cameras and cameras in the construction's empty tunnels.
  let primaryOrigin = finiteLift(ro);
  let primaryDir = finiteLiftDir(rd);
  ${
    finiteGeneral
      ? `// The general word tree's ray-side state is the camera's MEDIUM
  // (finiteGeneralPointMedium: closed membership under the per-map owner
  // rule — a point on a shared face reads inside, and the boundary group's
  // half-open sweep at that origin resolves the event either way); the
  // walk takes it as its medium-code claim.
  let primaryInside = u32(finiteGeneralPointMedium(primaryOrigin).x);`
      : `var primaryCells = array<i32, 4>(-1, -1, -1, -1);
  for (var axis = 0; axis < ${core4 ? 4 : 3}; axis++) {
    primaryCells[axis] = finiteRaySideIndex(primaryOrigin[axis], primaryDir[axis]);
  }
  let primaryInside = select(0u, 1u, finiteOccupied(primaryCells));`
  }

  let primary = transportFiniteBoundary(
    ro, rd, 0u, vec4f(0.0), 0u, vec4i(-1), vec4i(-1), primaryInside,
  );
  st.x = primary.t;
  st.z = 1.0;
  st.w = 0.0;
  if (primary.kind == 1u) {
    st.y = ${SURFACE_GPU_RAY_HIT}.0;
  } else if (primary.kind == 2u) {
    st.y = ${SURFACE_GPU_RAY_MISS}.0;
  } else {
    // A refused query has no certified nearest boundary. Preserve it as
    // exhausted work, including its reason, even if a floor lies ahead.
    st.y = ${SURFACE_GPU_RAY_EXHAUSTED}.0;
    st.w = f32(primary.reason);
  }${
    groundPlane
      ? `
  if (primary.kind != 3u && groundPlaneStatus(ro, rd) == ${SURFACE_GPU_RAY_PLANE}.0) {
    let planeT = (params.groundY - ro.y) / rd.y;
    if (primary.kind == 2u || planeT < primary.t) {
      st.x = planeT;
      st.y = ${SURFACE_GPU_RAY_PLANE}.0;
    }
  }`
      : ""
  }
  states[ray] = st;${statusStore("  ")}`
      : `${marchGate}
${
  lens
    ? `  // Cancel only the swirl certificate's extra hit tolerance. Physical
  // pixel slopes remain unchanged for material footprints and shading.
  let lensEpsScale = select(1.0, 1.0 / params.${core4 ? "lens4Fold" : "lensFold"}.y,
    params.${core4 ? "lens4Params" : "lensParams"}.x == ${SURFACE_LENS_SWIRL}.0);
`
    : ""
}  var steps = u32(st.z);
  for (var sIt = 0u; sIt < params.stepsThisPass; sIt++) {
    if (t > tFar) {
      st.y = ${marchMissStatus};
      break;
    }
    if (steps >= params.marchSteps) {
      st.y = ${SURFACE_GPU_RAY_EXHAUSTED}.0;
      break;
    }
    let eps = max(params.pixelEps * t, params.hitFloorEps)${lens ? " * lensEpsScale" : ""};
${
  marchSample
    ? `    let sample = surfaceDEMarch(ro + rd * t, eps, li);
    let d = sample.y;`
    : "    let d = surfaceDE(ro + rd * t, eps, li);"
}
    // Persist the last evaluation for diagnostics, INCLUDING the terminal
    // HIT sample. ${
      coverWinnerMarch
        ? "A cover hit overwrites it just below."
        : "Shade never reads this lane."
    }
    st.w = d;
    steps++;
    if (d < eps) {
      st.y = ${SURFACE_GPU_RAY_HIT}.0;${
        coverWinnerMarch
          ? `
      // THE WINNING PIECE: shade reads which cover sample this hit is on.
      st.w = slabWinS;`
          : ""
      }
      break;
    }
    t += ${marchSample ? "sample.x" : "d"} * params.stepScale;
  }
  st.x = t;
  st.z = f32(steps);
  states[ray] = st;${statusStore("  ")}`;

  const hitLibrary = /* wgsl */ `
struct SurfaceHitInfo {
  firstChoice: i32,
  trap: f32,
  rings: f32,
  sheets: f32,
  // The slab hit's own place along the query segment,
  // in [-1, 1] of |w - w0| <= sliceHalfW. Written only by the 4D cores'
  // slabExt bodies — every other core (and the noslab variant) leaves
  // the constructor's 0, which pins the radius color to the slice plane
  // exactly as before.
  sStar: f32,${
    pattern
      ? `
  // Pattern only: the hit's raw attractor-frame SOURCE
  // point — the frame oracle's \`source4\` (surface-pattern-frame.ts's
  // frozen name), reconstructed by reversing the render's remaps in its
  // order (visible hit -> balloon source query -> inverse 4D view ->
  // final inverse; a fold final is the winning branch's already-resolved
  // tuple). Each core's hit-info fills it; the shade entry's pattern arm
  // is the one reader. Shading extras only, never part of distance
  // evaluation.
  source4: vec4f,`
      : ""
  }${
    shapeTrap
      ? `
  // Shape trap only: the [0, 1] palette coordinate the trap
  // accumulators produced (escape-de.ts's ONE formula) — the forward
  // hit-info orbits fill it, and the shade entry's color source 6 is the
  // one reader. Shading extras only, never part of distance evaluation.
  shapeTrap: f32,`
      : ""
  }${
    tiling
      ? `
  // Finite tiling only: the folded chamber point which supplied this
  // repeated copy's authored material. Height/radius/pattern use it;
  // normals, lighting and fog deliberately stay in visible world space.
  tilingPoint: vec4f,`
      : ""
  }${
    balloon
      ? `
  // Balloon only: the winning union term's SOURCE query
  // point — the pre-inversion geometry the height/radius color sources
  // read (the GLSL arm's cpos). Cores zero it; only the balloon
  // hit-info wrapper writes it.
  colorPos: vec3f,
  // Balloon only: WHICH union term won — the oracle's
  // \`BalloonDistance.shell\` attribution, 1.0 when the echo term took
  // the min STRICTLY (\`dS < dF\`) and 0.0 otherwise, so a tie goes to
  // the fractal exactly as the CPU convention does. Cores zero it; only
  // the balloon hit-info wrapper writes it, and the shade entry's tint
  // mix is the one reader.
  shell: f32,`
      : ""
  }
}

${trapHelperText}${tiledHitInfoText}`;

  let entry =
    mode === "eval"
      ? `
@compute @workgroup_size(${workgroupSize})
fn evalQueries(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let i = gid.x;
  if (i >= params.itemCount) {
    return;
  }
  results[i] = ${marchSample ? "surfaceDEMarch(queries[i].xyz, params.cutoff, li).x" : "surfaceDE(queries[i].xyz, params.cutoff, li)"};
}`
      : mode === "march"
        ? `
${
  groundPlane
    ? `fn groundPlaneStatus(ro: vec3f, rd: vec3f) -> f32 {
  // Classify a sphere MISS against the floor — PLANE only for
  // downward rays crossing y = groundY inside the fade band (past the
  // band the fade is 1 and the pixel is pure background, so it keeps
  // the one-write MISS path). One-sided: below the floor, background.
  if (ro.y <= params.groundY || rd.y >= -1.0e-6) {
    return ${SURFACE_GPU_RAY_MISS}.0;
  }
  let tp = (params.groundY - ro.y) / rd.y;
  let rel = (ro + rd * tp).xz - params.groundBallC.xz;
  if (dot(rel, rel) >= params.groundFadeEnd * params.groundFadeEnd) {
    return ${SURFACE_GPU_RAY_MISS}.0;
  }
  return ${SURFACE_GPU_RAY_PLANE}.0;
}

`
    : ""
}@compute @workgroup_size(${workgroupSize})
fn marchRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }
  let ray = activeList[slotI];
  var st = states[ray];
  if (st.y != ${SURFACE_GPU_RAY_ACTIVE}.0) {${statusStore("    ")}
    return;
  }
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
${marchRd}
${marchBody}
}`
        : `${hitLibrary}
${backgroundShapeSource(BACKGROUND_SHAPE_WGSL)}
fn surfaceCoc(cameraDepth: f32) -> f32 {
  let signedCoc = clamp(
    (cameraDepth - params.focusDepth) / max(params.visibleRadius, 1.0e-6),
    -1.0,
    1.0
  );
  // UNORM midpoint is byte 128: the exact focal-plane sentinel the
  // presentation filter treats as zero circle of confusion.
  return (128.0 + 127.0 * signedCoc) / 255.0;
}

${PACK_SURFACE_LAYER_WGSL}
${solidShadowEarly}${
            groundPlane
              ? `
struct GroundPlaneShade {
  color: vec3f,
  coverage: f32,
  fog: f32,
  coc: f32,
}

fn shadeGroundPlane(ro: vec3f, rd: vec3f, bg: vec3f, li: u32) -> GroundPlaneShade {
  // Ground plane — the SURFACE_GROUND_PLANE GLSL arm's
  // shadeGroundPlane, term for term. The march only queues PLANE rays,
  // but the geometry re-derives from scratch so the guards keep this
  // total on any input.
  if (ro.y <= params.groundY || rd.y >= -1.0e-6) {
    return GroundPlaneShade(bg, 0.0, 0.0, 1.0);
  }
  let tp = (params.groundY - ro.y) / rd.y;
  let hp = ro + rd * tp;
  let rel = hp.xz - params.groundBallC.xz;
  // Scene-anchored radial fade to the pixel's own backdrop color.
  let fade =
    1.0 - smoothstep(params.groundFadeStart, params.groundFadeEnd, length(rel));
  if (fade <= 0.0) {
    return GroundPlaneShade(bg, 0.0, 0.0, 1.0);
  }
  let gR = params.groundBallR;
  let visR = params.visibleRadius;
  // Penumbra shadow toward the light: the hit path's DE loop, adapted
  // for a start OUTSIDE the certified ball. Two analytic gates make the
  // infinite floor affordable — cost proportional to the shadow
  // CORRIDOR, not the floor area (certificates in the GLSL arm's doc):
  // ball-behind (along <= 0, exact once the floor sits >= 1.02 R below
  // the center) and a closest approach clearing 1.05 R + 0.3 * along.
  // Inside the corridor the loop's exit is outside-AND-receding — the
  // hit path's |sp| > 1.05 R alone would fire immediately down here.
  var shadow = 1.0;${
    solidQuery
      ? `  // Closed-solid: the shadow ray's visibility is the STRAIGHT
  // transmittance through the optical solid (the emitted
  // transportShadowVisibility — per-channel, Beer-tinted; the corridor's
  // analytic gates ride inside it). There is no opaque occluder to
  // penumbra-march — the displayed object IS the glass — so the scalar
  // penumbra below is compiled out with the backend.
  var shadowV = transportShadowVisibility(
    hp,
    shade.lightDir,
    params.groundBallC,
    gR,
    visR
  );`
      : latticeTiling
        ? `  // Lattice: the single-ball corridor certificate is invalid
  // (content repeats beyond the ball — the contract's ground paragraph),
  // so the shadow ray marches through its own presentation carrier
  // instead; out-of-carrier probes read open space through the guarded
  // probe DE, and past the carrier's tFar the ray is fully lit.
  let gShadowCarrier = latticePresentationInterval(hp, shade.lightDir${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (gShadowCarrier.ok) {`
        : `  let toC = params.groundBallC - hp;
  let along = dot(toC, shade.lightDir);
  let perp2 = dot(toC, toC) - along * along;
  let corridor = gR * 1.05 + 0.3 * along;
  if (along > 0.0 && perp2 < corridor * corridor) {`
  }${
    solidQuery
      ? ``
      : `
    var ts = gR * 4.0e-4;
    for (var i = 0u; i < shade.shadowSteps; i++) {
      let sp = hp + shade.lightDir * ts;
      let d = ${floorDe}(sp, 0.0, li);
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, gR * 2.0e-4, visR * 0.1);
      if (shadow < 0.02${
        latticeTiling
          ? " || ts > gShadowCarrier.tFar"
          : ` ||
          (dot(sp - params.groundBallC, shade.lightDir) > 0.0 &&
            length(sp - params.groundBallC) > gR * 1.05)`
      }) {
        break;
      }
    }
    shadow = clamp(shadow, 0.0, 1.0);
  }`
  }
  // Contact occlusion: the hit path's AO taps straight up from the
  // floor, skipped once the floor point is provably beyond every tap's
  // reach of the ball (each tap needs DE < tap height, and DE is at
  // least |hp - C| - hh - R — so |hp - C| >= R + 2 hh_max certifies
  // occlusion 0; 0.02 R of margin on top).
  var ao = 1.0;${
    latticeTiling
      ? `  // Lattice: the ball-reach AO certificate is invalid for an
  // infinite lattice — the taps run unconditionally and the guarded
  // probe DE reads any out-of-carrier tap as open space.
  {`
      : `  let reach = gR * (1.02 + 0.04 * f32(shade.aoTaps));
  let relC = hp - params.groundBallC;
  if (dot(relC, relC) < reach * reach) {`
  }
    var occ = 0.0;
    var wgt = 1.0;
    var norm = 0.0;
    for (var i = 1u; i <= shade.aoTaps; i++) {
      let hh = gR * 0.02 * f32(i);
      occ += wgt *
        clamp((hh - ${floorDe}(hp + vec3f(0.0, hh, 0.0), 0.0, li)) / hh, 0.0, 1.0);
      norm += wgt;
      wgt *= 0.6;
    }
    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
  }
  // The hit path's lighting minus specular (a matte floor), in the same
  // linear space (gamma-correct lighting): n is +y, so diffuse is just
  // lightDir.y.
  let diffuse = max(shade.lightDir.y, 0.0);
  // Environment tint: the whole light, toward the backdrop
  // sampled along the floor's +y normal, hue-normalized so strength
  // moves color and never brightness; strength 0 is vec3f(1.0), the
  // bit-exact identity (surface-material.ts's envTint, inlined here
  // rather than as a helper).
  let envE = mix(shade.bgBottom, shade.bgTop, vec3f(0.0, 1.0, 0.0).y * 0.5 + 0.5);
  let envTint =
    mix(vec3f(1.0), envE / max(max(envE.r, max(envE.g, envE.b)), 1.0e-4), shade.envStrength);
  ${
    solidQuery
      ? `// The shadow term is the straight per-channel transmittance, so the
  // floor's lighting carries the glass's Beer tint instead of a black
  // occluder silhouette.
  `
      : ""
  }let lit = (shade.ambient * ao + (1.0 - shade.ambient) * diffuse * ${
    solidQuery ? "shadowV" : "shadow"
  }) * envTint;
  var floorAlbedo = params.groundAlbedo;
  ${
    floorPattern
      ? `if (shade.balloonTint.z >= 1.5) {
    // The pentagrid floor: rel is this point relative to the ball center
    // and tp the plane distance, so the footprint is the acceptance
    // slope (uAcceptPixelEps semantics) at that distance — the direct
    // path's tier-independent convention.
    floorAlbedo = floorPentagridAlbedo(rel, params.pixelEps * tp);
  } else if (shade.balloonTint.z >= 0.5) {`
      : `if (shade.balloonTint.z >= 0.5) {`
  }
    let cell = max(params.groundBallR * shade.balloonTint.x, 1.0e-4);
    let tile = floor((hp.xz - params.groundBallC.xz) / cell);
    let checker = ((i32(tile.x) + i32(tile.y)) % 2 + 2) % 2;
    floorAlbedo *= mix(0.035, 1.0, f32(checker));
  }
  let floorLinear = pow(floorAlbedo, vec3f(2.2));
  var col = pow(
    floorLinear * (lit + vec3f(shade.balloonTint.y)),
    vec3f(1.0 / 2.2)
  );
  // Depth fog, the hit path's formula at the plane distance; the fog
  // origin is the ray's closest approach to the ball center (clamped to
  // the segment), so the floor under the fractal stays as crisp as the
  // fractal and the fade band fogs like the far wall it is.
  let dist = tp - clamp(dot(params.groundBallC - ro, rd), 0.0, tp);
  let fog = 1.0 - exp(-0.12 * pow(dist * params.fogDensity / max(visR, 1.0e-6), 2.0));
  col = mix(col, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));
  let coc = surfaceCoc(dot(hp - ro, params.fwd));
  return GroundPlaneShade(
    mix(bg, col, fade),
    fade,
    clamp(fog, 0.0, 1.0),
    coc
  );
}
`
              : ""
          }${mode === "shade" && groundPlane && floorPattern ? `${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_WGSL)}\n` : ""}${finishFnText}${patternFnText}
@compute @workgroup_size(${workgroupSize})
fn shadeRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }
  let ray = activeList[slotI];
  let st = states[ray];
  if (st.y == ${SURFACE_GPU_RAY_ACTIVE}.0) {
    // The host queues TERMINAL rays only (HIT/MISS/EXHAUSTED), sized so
    // every shading submission stays bounded; an ACTIVE ray is never in
    // a batch — guard anyway, leaving its prefilled pixel alone.
    return;
  }
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  // This pass's sub-pixel sample position, the march entry's own
  // (default (0.5, 0.5), the pixel centre these lines used to spell out).
  let sub = shade.pixelJitter;
  // This pixel's FULL-IMAGE coordinate — the one thing a capture BAND
  // must not read out of its own raster. The shared background shape
  // below AND both ray derivations further down are evaluated against it,
  // so a band composes the image's pixel rather than a look-alike of it.
  // For an ordinary frame bgOffset is (0,0) and bgExtent is (rasterWidth,
  // rasterHeight), so every one of them is the shipping expression value
  // for value — adding an exact 0.0 changes nothing.
  // The shape is deliberately NOT jittered: the backdrop has nothing to
  // alias, it must agree with the device frame seed's colour, and
  // holding it fixed keeps supersampling a no-op wherever the object is
  // absent.
${backdropImageUvWgsl("full")}
  let bg = ${BACKDROP_GRADIENT_WGSL};
${
  groundPlane
    ? `  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    // Ground plane: the march classified this miss as
    // crossing the floor inside the fade band — unproject the ray (the
    // hit path's exact lines below) and light the analytic crossing.
    let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
    let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
    let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
    let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
    let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    let ground = shadeGroundPlane(params.ro, rd, bg, li);
    colorOut[ray] = pack4x8unorm(vec4f(ground.color, 1.0));
    layerOut[ray] = packSurfaceLayer(ground.coverage, ground.fog, ground.coc);
    return;
  }
`
    : ""
}${
            finiteCore
              ? `  if (st.y == ${SURFACE_GPU_RAY_EXHAUSTED}.0) {
    // A refused exact primary is unresolved geometry, never backdrop.
    // The host's exhausted census carries the failure through AA/export.
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, 1.0);
    return;
  }
`
              : ""
          }  if (st.y != ${SURFACE_GPU_RAY_HIT}.0) {
    colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));
    layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
    return;
  }
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  // The GLSL tracer's unproject (main(): near/far clip points through
  // uInvProjView); params.ro doubles as uCamPos, and the pose basis
  // right/up/fwd/tanHalf/aspect fields are ignored in this mode.
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
${shadeGate}
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
${coverWinnerSeed}  let hi = surfaceDEHitInfo(pos, li);${finishLanesFetch}${
            optics
              ? `
  // The optical transport owns this pixel: the hit slot resolves optics,
  // so the classic shading below must not run (the transport entry
  // overwrites the seed's pixel when its sample accepts). The hit-info
  // above already paid the slot attribution; the skip is one lane read.
  if (opticsMaps[u32(clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1)) * 2u][0] > 0.0) {
    return;
  }`
              : ""
          }
  // Base color by source; sources 1-5 sample the CPU-built LUT.
  var base: vec3f;
  if (shade.colorSource == 0u) {
    ${shadeBaseRead}
  } else {
    var u: f32;
    if (shade.colorSource == 1u) {
      u = hi.trap;
    } else if (shade.colorSource == 2u) {
      ${shadeHeightU}
    } else if (shade.colorSource == 3u) {
      ${shadeRadiusU}
    } else if (shade.colorSource == 4u) {
      u = hi.rings;
    } else ${
      shapeTrap
        ? /* wgsl */ `if (shade.colorSource == 5u) {
      u = hi.sheets;
    } else {
      u = hi.shapeTrap;
    }`
        : /* wgsl */ `{
      u = hi.sheets;
    }`
    }
    base = textureSampleLevel(lutTex, lutSamp, vec2f(u, 0.5), 0.0).rgb;
  }${shadeBalloonPalette}${shadeBalloonTint}${shadePattern}
  // Normal from the DE gradient (tetrahedron taps), probed at the hit's
  // own resolution scale; a vanishing gradient faces the camera instead
  // of dividing by ~zero.
  let h = max(shade.tracePixelEps * t, R * 2.0e-4);
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * ${probeDe}(pos + e.xyy * h, 0.0, li) +
    e.yyx * ${probeDe}(pos + e.yyx * h, 0.0, li) +
    e.yxy * ${probeDe}(pos + e.yxy * h, 0.0, li) +
    e.xxx * ${probeDe}(pos + e.xxx * h, 0.0, li);
  let n = select(-rd, normalize(grad), dot(grad, grad) > 1e-12);
  // Soft shadow: DE penumbra toward the light, started just off the
  // surface; near-black penumbras and leaving the sphere end early.${
    latticeTiling
      ? `
  // The lattice shadow ray computes its OWN presentation carrier:
  // content exists only inside it, so past its own tFar the ray is fully
  // lit (the contract's shadow rule), and a ray that never enters it
  // stays lit.`
      : ""
  }
  var shadow = 1.0;
  var ts = h * 2.0;${
    latticeTiling
      ? `
  let shadowCarrier = latticePresentationInterval(pos + n * h * 2.0, shade.lightDir${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);`
      : ""
  }
  for (var i = 0u; i < shade.shadowSteps; i++) {
    let sp = pos + n * h * 2.0 + shade.lightDir * ts;
    let d = ${shadowDe}(sp, 0.0, li);
    shadow = min(shadow, 8.0 * d / ts);
    ts += clamp(d, R * 2.0e-4, visR * 0.1);
    if (shadow < 0.02${
      latticeTiling
        ? " || !shadowCarrier.ok || ts > shadowCarrier.tFar"
        : " || length(sp) > visR * 1.05"
    }) {
      break;
    }
  }
  shadow = clamp(shadow, 0.0, 1.0);
  // Ambient occlusion: short DE probes along the normal, geometrically
  // down-weighted (1-based inclusive taps, the GLSL loop verbatim).
  var occ = 0.0;
  var wgt = 1.0;
  var norm = 0.0;
  for (var i = 1u; i <= shade.aoTaps; i++) {
    let hh = R * 0.02 * f32(i);
    occ += wgt * clamp((hh - ${probeDe}(pos + n * hh, 0.0, li)) / hh, 0.0, 1.0);
    norm += wgt;
    wgt *= 0.6;
  }
  var ao = 1.0;
  if (norm > 0.0) {
    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
  }
${shadeLighting}
  // Depth fog toward the backdrop: squared-exponential in the distance
  // traveled inside the bounding sphere. params.fogDensity scales the
  // traveled distance, mirroring the GLSL tracers' uFogDensity
  // line for line. shade.fogTint/fogTintStrength retarget the
  // blend to mix(bg, fogTint, strength) — strength 0 is the identity.${
    latticeTiling && core4
      ? `
  // A lattice 4D hit normalizes by the FULL certified radius
  // (params.visRadius4), never the slice-adjusted visibleRadius slot —
  // the contract's "normalized by R" rule, and the GLSL arm's own split.`
      : ""
  }
  let fog = 1.0 - exp(-0.12 * pow((t - tEnter) * params.fogDensity / max(${
    latticeTiling && core4 ? "params.visRadius4" : "visR"
  }, 1.0e-6), 2.0));
  col = mix(col, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));${
    latticeTiling
      ? `
  // Renderer-only radial presentation coverage. This is evaluated in the
  // displayed 3D world after the 4D rotor/slice reduction, so both dimensions
  // fade the object actually on screen. It changes no DE or ray status.
  let latticeVisibility = latticePresentationVisibility(
    pos, ${latticeRadiusExpr} * ${latticeFadeStartMultText}, params.tilingPresentationR
  );
  col = mix(bg, col, latticeVisibility);`
      : ""
  }
  colorOut[ray] = pack4x8unorm(vec4f(col, 1.0));
  let coc = ${
    latticeTiling
      ? "select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), latticeVisibility > 0.0)"
      : "surfaceCoc(dot(pos - ro, params.fwd))"
  };
  layerOut[ray] = packSurfaceLayer(${latticeTiling ? "latticeVisibility" : "1.0"}, clamp(fog, 0.0, 1.0), coc);
}`;

  // THE OPAQUE TERMINAL (the per-map media): a transport path meeting an
  // opaque subtree is shaded by THIS entry's own text — the material block
  // with the slot forced to the owning branch and the optics hand-off
  // removed, then the normal, shadow, AO and lighting lines verbatim — so an
  // opaque surface seen through glass lights exactly like one seen
  // directly (the fog lines are not applied: the terminal's radiance
  // already rides the glass path's attenuation). Built from the CLASSIC
  // entry before any cinematic rewrite, which a cinematic session's opaque
  // terminals therefore keep (disclosed in the transport contract).
  const opaqueTerminalText = (() => {
    if (!(finiteMedia && mode === "shade" && optics)) return "";
    if (opts.finiteOpaqueControl) {
      return `
// The bench's control opaque terminal (finiteOpaqueControl): a
// deterministic per-branch color, Lambert on the event normal — the CPU
// fixture's own formula, so a leg pins the walk and trace, not the shading.
fn transportOpaqueRadiance(pos: vec3f, rd: vec3f, n: vec3f, branch: i32, bg: vec3f, li: u32) -> vec3f {
  return vec3f(0.18, 0.24, 0.3) * (1.0 + 0.125 * f32(branch)) * abs(dot(rd, n));
}
`;
    }
    const materialStart = entry.indexOf(
      "  let hi = surfaceDEHitInfo(pos, li);",
    );
    const normalStart = entry.indexOf(
      "  // Normal from the DE gradient",
      materialStart,
    );
    const fogStart = entry.indexOf(
      "  // Depth fog toward the backdrop",
      normalStart,
    );
    const handOff = entry.indexOf(
      "  // The optical transport owns this pixel",
      materialStart,
    );
    const handOffEnd =
      entry.indexOf("return;\n  }\n", handOff) + "return;\n  }\n".length;
    if (
      materialStart < 0 ||
      normalStart < 0 ||
      fogStart < 0 ||
      handOff < 0 ||
      handOff > normalStart
    ) {
      throw new Error(
        "surface-de-gpu: the opaque terminal lost the shade entry's material/lighting blocks",
      );
    }
    const material = (
      entry.slice(materialStart, handOff) + entry.slice(handOffEnd, normalStart)
    ).replace(
      "  let hi = surfaceDEHitInfo(pos, li);",
      "  var hi = surfaceDEHitInfo(pos, li);\n  hi.firstChoice = branch;",
    );
    const lit = entry.slice(normalStart, fogStart);
    return `
// The transport's OPAQUE terminal (the per-map media): the shade entry's
// own material and lighting text at the face, slot forced to the owning
// branch, returned in LINEAR light (the file's 2.2 convention).
fn transportOpaqueRadiance(pos: vec3f, rd: vec3f, nEvent: vec3f, branch: i32, bg: vec3f, li: u32) -> vec3f {
  let t = distance(params.ro, pos);
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
${material}${lit}  return pow(max(col, vec3f(0.0)), vec3f(2.2));
}
`;
  })();

  if (lighting) {
    // Reuse the existing material and normal blocks verbatim. The new
    // lighting gate replaces only transport/output, never source attribution,
    // palette, Balloon tint, pattern attachment, or the normal estimator.
    const baseStart = entry.indexOf("  let hi = surfaceDEHitInfo(pos, li);");
    const normalEnd = entry.indexOf("  // Soft shadow: DE penumbra", baseStart);
    const materialAndNormal = entry.slice(baseStart, normalEnd);
    const entryStart = entry.lastIndexOf("@compute @workgroup_size(");
    if (baseStart < 0 || normalEnd < 0 || entryStart < 0) {
      throw new Error(
        "Cinematic shade splice lost the shared material/normal block",
      );
    }
    // The classic entry's OWN ambient-occlusion probe and depth-fog term
    // (and the floor's contact occlusion and fog), copied verbatim rather
    // than restated, so authored lights shade crevices and take Fog/Tint
    // exactly as default lighting does on every core.
    const classicBlock = (
      start: string,
      end: string,
      from: number,
      inclusive: boolean,
    ): string => {
      const a = entry.indexOf(start, from);
      const z = a < 0 ? -1 : entry.indexOf(end, a + start.length);
      if (a < 0 || z < 0) {
        throw new Error(`Cinematic shade splice lost: ${start.trim()}`);
      }
      return entry.slice(a, inclusive ? z + end.length : z);
    };
    const hitOcclusion = classicBlock(
      "  // Ambient occlusion:",
      "    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);\n  }\n",
      normalEnd,
      true,
    );
    const hitFog = classicBlock(
      "  let fog = 1.0 - exp(-0.12 * pow((t - tEnter)",
      ";\n",
      normalEnd,
      true,
    );
    const planeStart = groundPlane ? entry.indexOf("fn shadeGroundPlane(") : -1;
    const floorOcclusion = groundPlane
      ? classicBlock(
          "  // Contact occlusion:",
          "  // The hit path's lighting minus specular",
          planeStart,
          false,
        )
      : "";
    const floorFog = groundPlane
      ? classicBlock("  let dist = tp - clamp(", "2.0));\n", planeStart, true)
      : "";
    // The classic gate's fog origin (its tEnter), per arm: the visible
    // sphere's entry, clamped to the hit, or the lattice carrier's entry.
    const fogOrigin = latticeTiling
      ? `  let fogCarrier = latticePresentationInterval(${latticeCarrierArgs});
    let tEnter = select(t, min(max(fogCarrier.tEnter, 0.0), t), fogCarrier.ok);`
      : `  let fogRadius = params.visibleRadius * 1.02;
    let fogB = dot(ro, rd);
    let fogDisc = fogB * fogB - (dot(ro, ro) - fogRadius * fogRadius);
    let tEnter = ${
      balloon
        ? "min(max(-fogB - sqrt(max(fogDisc, 0.0)), 0.0), t)"
        : "select(t, min(max(-fogB - sqrt(max(fogDisc, 0.0)), 0.0), t), fogDisc >= 0.0)"
    };`;
    const farExpression = balloon
      ? "length(ro - params.balloonCenter) + params.balloonFar"
      : "1.0e30";
    const planeHelpers = groundPlane
      ? `
fn cinematicPlaneBlocked(a: vec3f, b: vec3f) -> bool {
  let da = a.y - params.groundY;
  let db = b.y - params.groundY;
  if (da * db >= 0.0) { return false; }
  let p = mix(a, b, da / (da - db));
  let rel = p.xz - params.groundBallC.xz;
  return dot(rel, rel) < params.groundFadeEnd * params.groundFadeEnd;
}`
      : "fn cinematicPlaneBlocked(a: vec3f, b: vec3f) -> bool { return false; }";
    const visibilityInterval = latticeTiling
      ? `
  let length = distance(a, b);
  if (length == 0.0) { return vec2f(0.0); }
  let carrier = latticePresentationInterval(a, (b - a) / length${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (!carrier.ok) { return vec2f(0.0); }
  return vec2f(max(0.0, carrier.tEnter), min(length, carrier.tFar));`
      : "return vec2f(0.0, distance(a, b));";
    const source = `
fn cinematicStepScale() -> f32 { return params.stepScale; }
fn cinematicDE(p: vec3f, workIndex: i32) -> f32 {
  return surfaceDE(p, 0.0, u32(workIndex));
}
${planeHelpers}
fn cinematicVisibilityInterval(a: vec3f, b: vec3f) -> vec2f {
  ${visibilityInterval}
}
fn cinematicEnvironment(pos: vec3f, n: vec3f, rd: vec3f,
  baseEncoded: vec3f, fa: vec4f, fb: vec4f) -> vec3f {
  ${
    finish
      ? `return pow(max(finishShade(baseEncoded, ${groundPlane ? "pos, " : ""}n, rd,
    0.0, 0.0, vec3f(0.0), fa, vec4f(0.0, fb.y, 0.0, 0.0)${groundPlane && floorPattern ? ", params.pixelEps" : ""}), vec3f(0.0)), vec3f(2.2));`
      : "return vec3f(0.0);"
  }
}
${surfaceLightingShaderSource({ language: "wgsl", field: (index) => `shade.cinematic[${index}]` })}
fn cinematicFinite(color: vec3f) -> vec3f {
  return select(vec3f(0.0), min(color, vec3f(1.0e20)), color >= vec3f(0.0));
}
@compute @workgroup_size(${workgroupSize})
fn shadeRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) { return; }
  let ray = activeList[slotI];
  let st = states[ray];
  if (st.y == ${SURFACE_GPU_RAY_ACTIVE}.0) { return; }
  cinematicVisibilityExhausted = 0.0;
  cinematicVisibilityInvalid = 0.0;
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  // The FULL-IMAGE coordinate: the transport's per-pixel seed, the
  // backdrop shape AND the ray derivation below all read it, so a capture
  // BAND reproduces the image's pixel exactly rather than its own raster's.
${backdropImageUvWgsl("pixel")}
  var bg = ${BACKDROP_GRADIENT_WGSL};
${BACKDROP_IMAGE_WGSL}
  let bgLinear = pow(max(bg, vec3f(0.0)), vec3f(2.2));
  let sub = shade.pixelJitter;
  let ndcX = ((pixel.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((pixel.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
  let fullFar = ${farExpression};
  var t = fullFar;
  var coverage = 0.0;
  var fades = false;
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0 || st.y == ${SURFACE_GPU_RAY_EXHAUSTED}.0) {
    t = max(0.0, st.x);
    coverage = select(0.0, 1.0, st.y == ${SURFACE_GPU_RAY_HIT}.0);
  }
${
  groundPlane
    ? `
  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    t = max(0.0, (params.groundY - ro.y) / rd.y);
    let hp = ro + rd * t;
    coverage = 1.0 - smoothstep(params.groundFadeStart, params.groundFadeEnd,
      length(hp.xz - params.groundBallC.xz));
    fades = true;
  }`
    : ""
}
  let pos = ro + rd * t;
${
  latticeTiling
    ? `
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0) {
    coverage = latticePresentationVisibility(pos,
      ${latticeRadiusExpr} * ${latticeFadeStartMultText}, params.tilingPresentationR);
    fades = true;
  }`
    : ""
}
  var terminal = bgLinear;
  if (st.y == ${SURFACE_GPU_RAY_EXHAUSTED}.0) { terminal = vec3f(0.0); }
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
  let fogTarget = pow(max(mix(bg, shade.fogTint, shade.fogTintStrength), vec3f(0.0)),
    vec3f(2.2));
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0) {
${coverWinnerSeed}${materialAndNormal}
${hitOcclusion}
    terminal = cinematicSurface(pos, n, rd, base,
      ${material ? "fa, fb" : "vec4f(0.4, 32.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0)"},
      bgLinear, ao, i32(li));
  ${fogOrigin}
${hitFog}
    terminal = mix(terminal, fogTarget, clamp(fog, 0.0, 1.0));
  }
${
  groundPlane
    ? `
  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    var floorAlbedo = params.groundAlbedo;
    ${
      floorPattern
        ? `if (shade.balloonTint.z >= 1.5) {
      // The pentagrid floor at the plane crossing: the acceptance slope
      // (uAcceptPixelEps semantics) at the plane distance — the direct
      // path's tier-independent convention.
      floorAlbedo = floorPentagridAlbedo(pos.xz - params.groundBallC.xz, params.pixelEps * t);
    } else if (shade.balloonTint.z >= 0.5) {`
        : `if (shade.balloonTint.z >= 0.5) {`
    }
      let cell = max(params.groundBallR * shade.balloonTint.x, 1.0e-4);
      let tile = floor((pos.xz - params.groundBallC.xz) / cell);
      let checker = ((i32(tile.x) + i32(tile.y)) % 2 + 2) % 2;
      floorAlbedo *= mix(0.035, 1.0, f32(checker));
    }
    let hp = pos;
    let gR = params.groundBallR;
    let tp = t;
${floorOcclusion}
    terminal = cinematicSurface(pos, vec3f(0.0, 1.0, 0.0), rd, floorAlbedo,
      vec4f(0.0, 32.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0), bgLinear, ao, i32(li)) +
      pow(max(floorAlbedo, vec3f(0.0)), vec3f(2.2)) * shade.balloonTint.y;
${floorFog}
    terminal = mix(terminal, fogTarget, clamp(fog, 0.0, 1.0));
  }`
    : ""
}
  var linear = terminal;
  if (fades && coverage < 1.0) {
    linear = mix(bgLinear, linear, coverage);
  }
  let diagnostics = cinematicVisibilityExhausted + 65536.0 * cinematicVisibilityInvalid;
  colorOut[ray] = vec4f(cinematicFinite(linear), diagnostics);
  let coc = select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), coverage > 0.0);
  layerOut[ray] = packSurfaceLayer(coverage, 0.0, coc);
}
`;
    entry = entry.slice(0, entryStart) + source;
  }

  // Stage-2 branch-and-bound (surface-de.ts descendFold, the
  // in-loop case analysis): value no-ops, generated only on request.
  const stage2ChainHoist = bnbStage2
    ? `
      let invPScale = 1.0 / pScale;`
    : "";
  const stage2MapHoist = bnbStage2
    ? `
          let bnbSigma = m.p1.x;
          let bnbSigmaSq = bnbSigma * bnbSigma;
          let bnbT = m.bnb.w;
          let needE = params.escapeRadius + bnbT;
          let needESq = needE * needE;
          let bnbG = m.bnb.xyz;
          var invChildScale = 1.0 / (pScale * mapSigma);
          if (kind != 0u) {
            invChildScale = 1.0 / (pScale * m.p0.z);
          }`
    : "";
  const stage2AffineSkipFor = (Wstr: string): string =>
    bnbStage2
      ? `
            let rDir = dot(bnbG, preQ) + bnbT;
            let rEsc = R + best * invChildScale;
            if (rDir > params.escapeRadius && rDir >= rEsc) {
              continue;
            }
            let sTerm = dot(preQ, preQ) * bnbSigmaSq;
            if (sTerm > needESq) {
              let needC = rEsc + bnbT;
              if (needC <= 0.0 || sTerm >= needC * needC) {
                continue;
              }
            }
            if (keptCount == ${Wstr}) {
              let qReq =
                R + max(0.0, max(best * invChildScale, fnWorstKey * invPScale));
              if (rDir >= qReq) {
                continue;
              }
              let need = qReq + bnbT;
              if (sTerm >= need * need) {
                continue;
              }
            }`
      : "";
  const stage2SphereRescale = bnbStage2
    ? `
                invChildScale = 1.0 / (pScale * m.p0.z * sfSigma);`
    : "";
  const stage2FoldSkipFor = (Wstr: string): string =>
    bnbStage2
      ? `
              let rDir = dot(bnbG, pre) + bnbT;
              let rEsc = R + best * invChildScale;
              if (rDir > params.escapeRadius && rDir >= rEsc) {
                continue;
              }
              let sTerm = dot(pre, pre) * bnbSigmaSq;
              if (sTerm > needESq) {
                let needC = rEsc + bnbT;
                if (needC <= 0.0 || sTerm >= needC * needC) {
                  continue;
                }
              }
              if (keptCount == ${Wstr}) {
                let qReq =
                  R +
                  max(0.0, max(best * invChildScale, fnWorstKey * invPScale));
                if (rDir >= qReq) {
                  continue;
                }
                let need = qReq + bnbT;
                if (sTerm >= need * need) {
                  continue;
                }
              }`
      : "";

  // The ground-plane params block at the frozen offset 288 (576
  // under a 4D core) — SHARED with the balloon block (they
  // are mutually exclusive by the throw above, the escape/lens 208..271
  // precedent). Appended after the escape variant block for the escape
  // cores, and after the unconditionally-declared lens block (the
  // balloon's frozen-offset move) for the descent cores. ONE text for
  // both dimensions: the offsets follow from where it is spliced, and
  // the block's own layout is dimension-free.
  const planeStructFields = /* wgsl */ `
  groundY: f32,
  groundFadeStart: f32,
  groundFadeEnd: f32,
  groundBallR: f32,
  groundBallC: vec3f,
  padG0: f32,
  groundAlbedo: vec3f,
  padG1: f32,`;
  // The finite cores' pad from the finite block's end (223 / 479) to the
  // shared plane block's frozen offset (288 / 576), emitted ONLY when a
  // floor is authored so the plain kernel's struct — and the params wire
  // the bench legs pin — stay byte-identical without one.
  const padFin3Fields = /* wgsl */ `
  // 224..287, PAD — the escape/bulb variant block's region, so the shared
  // plane block lands at 288 for every 3D core.
  padFinA: vec4f,
  padFinB: vec4f,
  padFinC: vec4f,
  padFinD: vec4f,`;
  const padFin4Fields = /* wgsl */ `
  // 480..575, PAD — the lens4 block's remaining region, so the shared
  // plane block lands at 576 for every 4D core (the escape4 padE4 form,
  // emitted only when a floor is authored so the plain kernel's text is
  // byte-identical).
  padFin4: array<vec4f, 6>,`;
  // The balloon block, at that same shared offset — extracted
  // beside the plane's when the 4D cores grew a second splice
  // site, for the reason the plane's was extracted first.
  const balloonStructFields = /* wgsl */ `
  balloonCenter: vec3f,
  balloonRho: f32,
  balloonR: f32,
  balloonFar: f32,
  padB0: f32,
  padB1: f32,`;
  // The shape trap's LIVE pose/mode block, appended past the plane block —
  // which is declared UNCONDITIONALLY under the trap (zero-filled when no
  // floor) so this lands at ONE offset per dimension: 336 for the 3D
  // forward cores, 624 for escape4 (module doc's layout row). ONE text for
  // both dimensions, exactly like the plane's.
  const trapStructFields = /* wgsl */ `
  trapR0: vec4f,
  trapR1: vec4f,
  trapR2: vec4f,
  trapP: vec4f,`;
  const condensationStructFields = /* wgsl */ `
  condEmitterCount: u32,
  condDepthMin: u32,
  condDepthMax: u32,
  condShadeCount: u32,`;
  const scheduleStructFields = /* wgsl */ `
  scheduleMapCount: u32,
  scheduleDepth: u32,
  schedulePad0: u32,
  schedulePad1: u32,
  scheduleBound1: vec4f,
  scheduleBound2: vec4f,
  scheduleBound3: vec4f,
  scheduleBound4: vec4f,
  scheduleBound5: vec4f,`;
  const chaosStructFields = /* wgsl */ `
  chaosMask0: vec4u,
  chaosMask1: vec4u,
  chaosMask2: vec4u,
  chaosMask3: vec4u,
  chaosMask4: vec4u,
  chaosMask5: vec4u,`;
  // The sphere-inversion header — the SAME three members at 208 (3D) and 464
  // (4D); packSphereInversionGpuParams / packSphereInversion4GpuParams.
  const siStructFields = /* wgsl */ `
  // (generatorCount n, seedCount s, depth D, termStride s + n - 1)
  siCounts: vec4u,
  // (r, r^2, relative pole floor^2, absolute f32 slack)
  siRadii: vec4f,
  // (uniformUnit, 0, 0, 0) — the radial-reject / nearest-centre search
  siFlags: vec4u,`;
  const headerText = /* wgsl */ `
struct Params {
  boundCenter: vec3f,
  boundingRadius: f32,
  escapeRadius: f32,
  stepScale: f32,
  visibleRadius: f32,
  slowestSigma: f32,
  stepCos: f32,
  stepSin: f32,
  symOrder: u32,
  symPlane: u32,
  mapCount: u32,
  maxDepth: u32,
  itemCount: u32,
  stepsThisPass: u32,
  cutoff: f32,
  footprint: f32,
  marchSteps: u32,
  pixelEps: f32,
  hitFloorEps: f32,
  rasterWidth: u32,
  rasterHeight: u32,
  // Camera-space focal-plane depth for the presentation sidecar's signed
  // circle of confusion. This claims the frozen offset-92 padding word, so
  // every Params ABI size and every following field remain unchanged.
  focusDepth: f32,
  finalM0: vec3f,
  finalT0: f32,
  finalM1: vec3f,
  finalT1: f32,
  finalM2: vec3f,
  finalT2: f32,
  ro: vec3f,
  finalSigmaMin: f32,
  right: vec3f,
  tanHalf: f32,
  up: vec3f,
  aspect: f32,
  fwd: vec3f,
  // The frozen block's former pad1 slot, claimed for the fog
  // density multiplier — packed by every params packer
  // (packSurfaceGpuParams / packEscapeGpuParams / packSurface4GpuParams)
  // from run.fogDensity ?? 1, module doc's offset-204 row. Read only by
  // the shading pass's fog term below (the pure-eval/march bodies never
  // touch it, keeping their generated source textually unchanged).
  fogDensity: f32,${
    // The 4D tail comes FIRST in this chain: a lensed
    // 4D kernel needs both the tail AND its own appended lens4 block, so
    // core4 owns the variant block and the 3D lens fields stay the 3D
    // cores' alone. Every no-lens branch below is textually what it was.
    // The balloon members land at the FROZEN offset 288 (576
    // under a 4D core) by declaring the variant block UNCONDITIONALLY
    // under balloon — zero-filled by the packer when no lens, the
    // module-doc contract, and that rule runs in
    // both dimensions off `tail4Block`.
    core4
      ? /* wgsl */ `
  rotorInvR0: vec4f,
  rotorInvR1: vec4f,
  rotorInvR2: vec4f,
  rotorInvR3: vec4f,
  stepBack4R0: vec4f,
  stepBack4R1: vec4f,
  stepBack4R2: vec4f,
  stepBack4R3: vec4f,
  final4MR0: vec4f,
  final4MR1: vec4f,
  final4MR2: vec4f,
  final4MR3: vec4f,
  final4T: vec4f,
  w0: f32,
  sliceHalfW: f32,
  final4SigmaMin: f32,
  visRadius4: f32,
  radiusCenter4: vec4f,
  radiusMinD: f32,
  radiusInvRange: f32,
  pad4a: f32,
  pad4b: f32,${
    // The escape4 core's own occupant of the 464..575 VARIANT
    // block. One live word — the chain's estimate form — and then the
    // pad that keeps the shared plane block at 576 for every 4D core,
    // which is the 3D cores' `padF` argument one dimension up.
    core === "sphereInv4"
      ? `${siStructFields}${
          tail4Block
            ? /* wgsl */ `
  // 512..575, PAD — the lens4 block's remaining region, so the shared
  // plane block lands at 576 for every 4D core.
  siPad4: array<vec4f, 4>,`
            : ""
        }`
      : core === "escape4"
        ? /* wgsl */ `
  // (logEstimate, twist, 0, 0) — the CHAIN-LEVEL word: .x is the
  // chain's estimate form, 0 linear and 1 Bottcher; .y is the chain
  // twist's on-flag. Both are one number per CHAIN, read once after the
  // orbit (the flag) or once per step (the twist), which is why they
  // ride here and not the maps binding. Nothing else: this block was
  // written after the chain reached the shader mirrors, so it carries no
  // frozen head-link ballast the way the 3D escape core's does.
  esc4Params: vec4f,
  // The chain twist's SO(4) rows + offset, riding the lens4 block's
  // region behind the chain word (480..559 — the twist needs exactly
  // five vec4s of it, and 560..575 stays pad). UNCONDITIONAL members —
  // the body reads them whether or not the shared 4D tail block is
  // declared, and a smaller struct reading the larger buffer is valid
  // WebGPU. Untwisted sessions pack flag 0 and these lanes zero; the
  // kernel then runs the untwisted line verbatim.
  esc4TwistR0: vec4f,
  esc4TwistR1: vec4f,
  esc4TwistR2: vec4f,
  esc4TwistR3: vec4f,
  esc4TwistB: vec4f,${
    tail4Block
      ? /* wgsl */ `
  // 560..575, PAD — the lens4 block's remaining region, which this core
  // can never use (escape4+lens throws) and which exists so the shared
  // plane block below lands at ONE offset across every 4D core.
  padE4: array<vec4f, 1>,`
      : ""
  }`
        : core === "menger4"
          ? /* wgsl */ `
  // (levels, twist, 0, 0) — the CONSTRUCTION word: .x is the FULL carve
  // level count the hit-info's trap normalizes the winning level by (the
  // loop budget is the preview-clamped maxDepth, a different number under
  // the preview tier — which is why this word exists), .y the twist's
  // on-flag, 0 exactly when the resolved twist is trivial (the classic
  // sponge): the flag-lane lesson's own rule, and the body's skip branch.
  men4Params: vec4f,
  // The carve twist's SO(4) rows + offset, riding the lens4 block's
  // region behind the construction word (480..559 — the twist needs
  // exactly five vec4s of it). UNCONDITIONAL members — the body reads
  // them whether or not the shared 4D tail block is declared, and a
  // smaller struct reading the larger buffer is valid WebGPU. The rows
  // are the ROW-MAJOR bytes of the matrix the body applies (the DE's own
  // twistM), applied per level as q <- R q + b.
  men4TwistR0: vec4f,
  men4TwistR1: vec4f,
  men4TwistR2: vec4f,
  men4TwistR3: vec4f,
  men4TwistB: vec4f,${
    tail4Block
      ? /* wgsl */ `
  // 560..575, PAD — the lens4 block's remaining region, which this core
  // can never use (menger4+lens throws) and which exists so the shared
  // plane block below lands at ONE offset across every 4D core.
  padMen4: array<vec4f, 1>,`
      : ""
  }`
          : core === "sphaira4"
            ? /* wgsl */ `
  // (faceCount, termCount, pieceCount, 0) — the TABLE COUNTS: the
  // face/term/piece tables ride binding 1 sphTable, and these three
  // words bound the kernel's scan loops. Everything else this block's
  // region carries is PAD — the counts are the whole construction wire
  // in the params — so the shared plane block lands at 576 for every
  // 4D core (the sphereInv4/escape4/menger4 shape).
  sph4Counts: vec4u,
  // 480..575, PAD.
  sph4Pad: array<vec4f, 6>,`
            : core === "finite4"
              ? /* wgsl */ `
  // 464..479, the FINITE-SOLID block (surface-finite-solid-gpu.ts): the
  // authored construction — the half extent, the level 0..2 and the grid
  // size 3^level the integer arithmetic reads. The 4D pose rides the
  // shared tail's rotor rows and w0 above; the DDA lifts through them.
  finiteHalf: f32,
  finiteLevel: u32,
  finiteGrid: u32,
  finitePad: f32,${groundPlane ? padFin4Fields : ""}`
              : // The lens4 block, APPENDED past the 4D tail
                // (464..575). Declared under the lens, and under anything
                // appended past it, so the shared
                // block keeps one offset. A smaller struct reading a larger
                // buffer is valid WebGPU, so keeping it struct-conditional
                // otherwise is what keeps every plain 4D kernel's text
                // byte-identical.
                lens || tail4Block
                ? /* wgsl */ `
  lens4MR0: vec4f,
  lens4MR1: vec4f,
  lens4MR2: vec4f,
  lens4MR3: vec4f,
  lens4T: vec4f,
  lens4Params: vec4f,
  // The lens's AUTHORED lengths, the 3D lensFold one dimension up — the fold's
  // radii are dimension-free (SurfaceFoldRadii is SHARED by the two
  // oracles), so this is the same quartet at the 4D block's own offset.
  lens4Fold: vec4f,`
                : ""
  }${balloon ? balloonStructFields : ""}${
    groundPlane || shapeTrap ? planeStructFields : ""
  }${shapeTrap ? trapStructFields : ""}${
    condensationShapes ? condensationStructFields : ""
  }${schedule ? scheduleStructFields : ""}${chaos ? chaosStructFields : ""}`
      : core === "sphereInv"
        ? /* wgsl */ `${siStructFields}
  // 256..271 pad, then the escape/bulb cores' 272..287 pad, so the shared
  // plane block lands at ONE offset (288) across every 3D core.
  siPad: vec4f,
  padF: vec4f,${groundPlane ? planeStructFields : ""}`
        : core === "escape"
          ? /* wgsl */ `
  escM0: vec3f,
  escT0: f32,
  escM1: vec3f,
  escT1: f32,
  escM2: vec3f,
  escT2: f32,
  // (twist, w, derivGrowth, logEstimate) — the CHAIN-LEVEL word, frozen
  // ballast the bodies read no link from EXCEPT its two live lanes: .x
  // is the chain twist's on-flag (the rows above are the twist's matrix
  // rows, .w lanes its offset — the head-link ballast repurposed, since
  // the bodies read every link from the maps binding), and .w is the
  // chain-level estimate form, 0 linear and 1 Bottcher. Both are one
  // number per CHAIN, which is why they ride here and not the maps
  // binding. Flag 0 runs the untwisted lines verbatim, and the packer
  // keeps the head-link bytes in the rows then — absence renders
  // byte-identically.
  escParams: vec4f,
  // The fold-lens lengths' 272..287 slot, PAD here. This core has
  // no lens (escape+lens throws) and its links carry their own lengths on
  // the maps binding — the slot exists so the shared plane/balloon block
  // lands at ONE offset (288) across every 3D core, the same layout-parity
  // argument the 4D map struct's unread lanes already ride.
  padF: vec4f,${groundPlane || shapeTrap ? planeStructFields : ""}${
    shapeTrap ? trapStructFields : ""
  }`
          : core === "bulb"
            ? /* wgsl */ `
  bulbM0: vec3f,
  bulbT0: f32,
  bulbM1: vec3f,
  bulbT1: f32,
  bulbM2: vec3f,
  bulbT2: f32,
  bulbParams: vec4f,
  // The 272..287 fold-lens slot again, PAD: the bulb has no fold at all.
  padF: vec4f,${groundPlane || shapeTrap ? planeStructFields : ""}${
    shapeTrap ? trapStructFields : ""
  }`
            : core === "menger"
              ? /* wgsl */ `
  // The carve's variant block: the twist's rows in the escape head-link
  // lanes' interleave — 208 vec3f row0 + 220 twistB.x, 224 row1 +
  // 236 twistB.y, 240 row2 + 252 twistB.z — and the (levels, twist, 0, 0)
  // word at 256. .x is the FULL carve level count the hit-info's trap
  // normalizes the winning level by (the loop budget is the
  // preview-clamped maxDepth, a different number under the preview tier —
  // which is why this word exists); .y the twist's on-flag, 0 exactly
  // when the resolved twist is trivial (the classic sponge): the
  // flag-lane lesson's own rule, and the body's skip branch. The rows
  // ALWAYS pack (they are the construction — unlike the escape core's,
  // which repurpose ballast the twist only sometimes occupies).
  menM0: vec3f,
  menT0: f32,
  menM1: vec3f,
  menT1: f32,
  menM2: vec3f,
  menT2: f32,
  menParams: vec4f,
  // The fold-lens lengths' 272..287 slot, PAD here. This core has no
  // lens (menger+lens throws) and no fold at all — the slot exists so
  // the shared plane/balloon block lands at ONE offset (288) across
  // every 3D core.
  padF: vec4f,${groundPlane ? planeStructFields : ""}`
              : core === "sphaira"
                ? /* wgsl */ `
  // (faceCount, termCount, pieceCount, 0) — the TABLE COUNTS: the
  // face/term/piece tables ride binding 1 sphTable, and these three
  // words bound the kernel's scan loops. Everything else the variant
  // region carries is PAD — the counts are the whole construction wire
  // in the params — so the shared plane/balloon block lands at ONE
  // offset (288) across every 3D core.
  sphCounts: vec4u,
  // 224..287, PAD.
  sphPad: array<vec4f, 4>,${groundPlane ? planeStructFields : ""}`
                : core === "finite"
                  ? /* wgsl */ `
  // 208..223, the FINITE-SOLID block (surface-finite-solid-gpu.ts): the
  // authored construction — the half extent, the level 0..2 and the grid
  // size 3^level the integer arithmetic reads. The 3D pose is the
  // identity (FINITE_SOLID_IDENTITY_POSE), so no rows ride here.
  finiteHalf: f32,
  finiteLevel: u32,
  finiteGrid: u32,
  finitePad: f32,${groundPlane ? `${padFin3Fields}${planeStructFields}` : ""}`
                  : lens ||
                      balloon ||
                      groundPlane ||
                      condensationShapes ||
                      schedule ||
                      chaos ||
                      tiling
                    ? /* wgsl */ `
  lensM0: vec3f,
  lensT0: f32,
  lensM1: vec3f,
  lensT1: f32,
  lensM2: vec3f,
  lensT2: f32,
  lensParams: vec4f,
  // The lens fold's three AUTHORED lengths — (minRadius,
  // fixedRadius, boxLimit, 0), surfaceFoldRadii's own inputs. The
  // wrapper re-derives the branch algebra from them through foldRadiiOf,
  // exactly as the per-map lanes do; packed zero when there is no lens,
  // which the wrapper never reads.
  lensFold: vec4f,${balloon ? balloonStructFields : ""}${
    groundPlane ? planeStructFields : ""
  }${condensationShapes ? condensationStructFields : ""}${
    schedule ? scheduleStructFields : ""
  }${chaos ? chaosStructFields : ""}`
                    : ""
  }
${
  tiling
    ? latticeTiling
      ? "  tilingGroup: u32,\n  tilingH: f32,\n  tilingPresentationR: f32,\n"
      : "  tilingGroup: u32,\n"
    : ""
}
${
  lensPost
    ? core4
      ? /* wgsl */ `  // APPENDED fold-final post inverse: every older field and optional
  // tail keeps its frozen offset. Translation is separate because vec4
  // rows have no spare lane.
  lens4PostI0: vec4f,
  lens4PostI1: vec4f,
  lens4PostI2: vec4f,
  lens4PostI3: vec4f,
  lens4PostT: vec4f,
`
      : /* wgsl */ `  // APPENDED fold-final post inverse: mat3 rows with inverse
  // translation in each row's aligned spare lane.
  lensPostI0: vec3f,
  lensPostT0: f32,
  lensPostI1: vec3f,
  lensPostT1: f32,
  lensPostI2: vec3f,
  lensPostT2: f32,
`
    : ""
}${
    finiteComposite
      ? finiteCompositeStructFields(core4 ? 4 : 3, finiteComposite, groundPlane)
      : ""
  }
}${
    !mapsBinding || siCore || sphairaCore
      ? ""
      : core4
        ? /* wgsl */ `

struct GpuMap4 {
  r0: vec4f,
  r1: vec4f,
  r2: vec4f,
  r3: vec4f,
  t: vec4f,
  p0: vec4f,
  bnb: vec4f,
  p1: vec4f,
  fold: vec4f,
  // The map's own POST-AFFINE inverse (the un-post stage): four rows plus
  // the inverse translation. IDENTITY/zero packed when absent.
  postI0: vec4f,
  postI1: vec4f,
  postI2: vec4f,
  postI3: vec4f,
  postT: vec4f,${
    stateBounds
      ? `
  // The per-map STATE BOUND one dimension up (the affine4 ladder's
  // per-component descent frame): the fit centre (xyzw) and its radius in
  // the next lane's .x; a zero radius means the global ball.
  stateBound: vec4f,
  stateRadius: vec4f,`
      : ""
  }
}`
        : /* wgsl */ `

struct GpuMap {
  r0: vec4f,
  r1: vec4f,
  r2: vec4f,
  p0: vec4f,
  bnb: vec4f,
  p1: vec4f,
  fold: vec4f,
  // The map's own POST-AFFINE inverse (the un-post stage): three rows with
  // the translation in the .w lanes. IDENTITY/zero packed when absent —
  // the unconditional apply is value-exact.
  postI0: vec4f,
  postI1: vec4f,
  postI2: vec4f,${
    stateBounds
      ? `
  // The per-map STATE BOUND (the affine ladder's per-component descent
  // frame): xyz center, w radius; a zero lane means the global ball.
  stateBound: vec4f,`
      : ""
  }
}`
  }

@group(0) @binding(0) var<uniform> params: Params;${
    // The BULB core reads its one map from the params variant block and
    // never touches per-map storage; a declared-but-unused binding would
    // drop out of the auto layout anyway (module doc), so it is not
    // declared and hosts skip buffer 1. The ESCAPE core does declare it
    // (its formula chain is a LIST of forward maps in the same
    // GpuMap layout). Both 4D cores' maps are the 4D layout (GpuMap4) —
    // one binding text for the pair, in the address space `mapsUniform`
    // picks (the maps-load probe, option doc): the bodies index `maps[j]`
    // identically either way, so the variant is exactly this one line.
    !mapsBinding
      ? ""
      : siCore
        ? `
@group(0) @binding(1) var<storage, read> siTable: array<vec4f>;`
        : sphairaCore
          ? `
// The face/term/piece tables — one vec4 pair per face and per term
// (coords in A; [r_or_h, kind, sense] in B), then one [start, length]
// vec4 per tile piece. Layout contract in the sphaira packer's doc.
@group(0) @binding(1) var<storage, read> sphTable: array<vec4f>;`
          : core4
            ? mapsUniform
              ? `
@group(0) @binding(1) var<uniform> maps: array<GpuMap4, ${SURFACE_GPU_UNIFORM_MAP_SLOTS}>;`
              : `
@group(0) @binding(1) var<storage, read> maps: array<GpuMap4>;`
            : `
@group(0) @binding(1) var<storage, read> maps: array<GpuMap>;`
  }
${opts.glassField ? "" : io}
${frontierBlock}${
    forward || siCore || finiteCore || mengerCore || sphairaCore
      ? ""
      : core4
        ? /* wgsl */ `
// Row-major 4×4 apply — every matrix in this core's wire format stores
// the ROW-MAJOR bytes of the matrix the body applies (module doc), so
// application is always dot(row, v); translations ride separately and
// never touch a half-extent (extents transform by the LINEAR
// part alone).
fn mapApply4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(dot(m.r0, x), dot(m.r1, x), dot(m.r2, x), dot(m.r3, x)) + m.t;
}

// The UN-POST stage one dimension up (see mapUnpost): identity/zero rows
// make the absent case a value-exact skip.
fn mapUnpost4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(m.postI0, x),
    dot(m.postI1, x),
    dot(m.postI2, x),
    dot(m.postI3, x),
  ) + m.postT;
}

fn mapApplyLinear4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(dot(m.r0, x), dot(m.r1, x), dot(m.r2, x), dot(m.r3, x));
}

// The un-post's LINEAR part — a slab half-extent rides the post-inverse
// rows only (a translation slides a segment's centre, never its extent),
// the CPU's applyLinear4(postInvM, ext) mirrored. Identity rows make it
// the value-exact identity for every map that authors no post.
fn mapUnpostLinear4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(m.postI0, x),
    dot(m.postI1, x),
    dot(m.postI2, x),
    dot(m.postI3, x),
  );
}

fn stepSector4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.stepBack4R0, v),
    dot(params.stepBack4R1, v),
    dot(params.stepBack4R2, v),
    dot(params.stepBack4R3, v),
  );
}

// The view lift's rotor half — the 4D GLSL's uInvRotor * v: world ->
// attractor frame through the transposed pose rotor (the packer stores
// the transpose's ROWS, so this dot-of-rows IS that product).
fn rotorInvApply4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.rotorInvR0, v),
    dot(params.rotorInvR1, v),
    dot(params.rotorInvR2, v),
    dot(params.rotorInvR3, v),
  );
}

// The rotor matrix's w COLUMN — the GLSL's uInvRotor[3], i.e. the pose
// rotor's w ROW read out of the packed transpose rows: what a
// view-frame w displacement of 1 lifts to, the slab half-extent's
// direction.
fn rotorInvWCol4() -> vec4f {
  return vec4f(
    params.rotorInvR0.w,
    params.rotorInvR1.w,
    params.rotorInvR2.w,
    params.rotorInvR3.w,
  );
}

// The affine final lens (identity/zero when none — the packer's
// contract, like the 3D finalM rows), and its LINEAR part alone for the
// half-extent — a translation slides a segment's centre, never its
// extent.
fn finalApply4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.final4MR0, v),
    dot(params.final4MR1, v),
    dot(params.final4MR2, v),
    dot(params.final4MR3, v),
  ) + params.final4T;
}

fn finalApplyLinear4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.final4MR0, v),
    dot(params.final4MR1, v),
    dot(params.final4MR2, v),
    dot(params.final4MR3, v),
  );
}

// Distance from the origin to the segment q + s*e, s in [-1, 1] — the
// slab query's stand-in for length(q) at every radius, escape test and
// ball certificate (the oracle's segmentRadius in the 4D
// GLSL's f32 formulation). At e = 0 the guarded s = 0 branch returns
// length(q) bit for bit, which is what keeps the shipped sliceHalfW 0
// the point query value for value.
fn segmentRadius4(q: vec4f, e: vec4f) -> f32 {
  let ee = dot(e, e);
  var s = 0.0;
  if (ee > 0.0) {
    s = clamp(-dot(q, e) / ee, -1.0, 1.0);
  }
  return length(q + s * e);
}

// The segment parameter s in [-1, 1] at that same closest approach — the
// argmin of the helper above, shared guard and all. Inverse
// maps preserve the segment parameterization, so a chain tuple's s lives
// on the ORIGINAL query segment at any depth; the shade entry lifts the
// radius color through w0 + sStar * sliceHalfW. 0 at e = 0.
fn segmentS4(q: vec4f, e: vec4f) -> f32 {
  let ee = dot(e, e);
  var s = 0.0;
  if (ee > 0.0) {
    s = clamp(-dot(q, e) / ee, -1.0, 1.0);
  }
  return s;
}`
        : /* wgsl */ `
fn mapApply(m: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(m.r0.xyz, x) + m.r0.w,
    dot(m.r1.xyz, x) + m.r1.w,
    dot(m.r2.xyz, x) + m.r2.w,
  );
}

// The UN-POST stage: the map's own post-affine inverse, applied to the
// swept chain point between the sector sweep and the branch/base-inverse
// machinery (the forward map is Rot_k o P o V o A, so P^-1 sits exactly
// there). IDENTITY/zero rows make the absent case a value-exact skip —
// no branch.
fn mapUnpost(m: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(m.postI0.xyz, x) + m.postI0.w,
    dot(m.postI1.xyz, x) + m.postI1.w,
    dot(m.postI2.xyz, x) + m.postI2.w,
  );
}

fn stepSector(v: vec3f) -> vec3f {
  let c = params.stepCos;
  let s = params.stepSin;
  if (params.symPlane == 0u) {
    return vec3f(v.x, c * v.y + s * v.z, -s * v.y + c * v.z);
  }
  if (params.symPlane == 1u) {
    return vec3f(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
  }
  return vec3f(c * v.x + s * v.y, -s * v.x + c * v.y, v.z);
}`
  }${
    // The WGSL mirror of surface-de.ts's `surfaceFoldRadii`, field
    // for field. The wire carries the three AUTHORED lengths (the packers'
    // own `resolveFoldRadii` output) and the branch algebra is re-derived
    // here rather than packed: three numbers a reader can check against the
    // document beat eight derived ones, which would be eight chances to
    // disagree with the oracle. Cost is a handful of divides ONCE per map
    // per descent level, outside a branch loop that runs up to 81 times.
    // At the classic (0.5, 1, 1) every expression is exactly the literal
    // that shipped — `wall`/`wall2` 1/2, `fixedR`/`invFixedR`/`fixedR2` 1,
    // `innerScale` 0.25, `innerSigma` 4, `outputR` 2 — so an unparameterized
    // document traces bit-identically. Emitted only where a fold branch
    // reads it (the fold cores, or ANY core under the fold-lens wrapper),
    // which keeps every affine kernel's source textually unchanged.
    foldRadii
      ? /* wgsl */ `

struct FoldRadii {
  wall: f32,
  wall2: f32,
  fixedR: f32,
  invFixedR: f32,
  fixedR2: f32,
  innerScale: f32,
  innerSigma: f32,
  outputR: f32,
  midMinR: f32,
}

fn foldRadiiOf(f: vec4f) -> FoldRadii {
  let mR = f.x;
  let fR = f.y;
  let fR2 = fR * fR;
  let mR2 = mR * mR;
  return FoldRadii(
    f.z,
    2.0 * f.z,
    fR,
    1.0 / fR,
    fR2,
    mR2 / fR2,
    fR2 / mR2,
    fR2 / mR,
    ${SPHEREFOLD_MID_MIN_R} * fR,
  );
}`
      : ""
  }`;

  const scheduleHelperText = schedule
    ? /* wgsl */ `
// Hybrid schedule helpers. The lens wrappers remain outside these cores,
// so their inverse is applied before global depth zero reaches this switch.
fn scheduleBound(depth: u32) -> vec4f {
  if (depth == 0u) {
    return vec4f(params.boundCenter, params.boundingRadius);
  }
  switch min(depth, params.scheduleDepth) {
    case 1u: { return params.scheduleBound1; }
    case 2u: { return params.scheduleBound2; }
    case 3u: { return params.scheduleBound3; }
    case 4u: { return params.scheduleBound4; }
    default: { return params.scheduleBound5; }
  }
}

fn scheduleEscapeRadius(depth: u32) -> f32 {
  return ${ESCAPE_FACTOR}.0 * scheduleBound(depth).w;
}

fn scheduleMapStart(depth: u32) -> u32 {
  return select(0u, params.mapCount, depth < params.scheduleDepth);
}

fn scheduleMapEnd(depth: u32) -> u32 {
  return select(params.mapCount, params.mapCount + params.scheduleMapCount,
    depth < params.scheduleDepth);
}

fn scheduleSymOrder(depth: u32) -> u32 {
  return select(params.symOrder, 1u, depth < params.scheduleDepth);
}
`
    : "";

  const chaosHelperText = chaos
    ? /* wgsl */ `
const CHAOS_WILDCARD: u32 = 0xffffffffu;

fn chaosPredecessorMask(current: u32) -> u32 {
  let lane = current & 3u;
  switch current >> 2u {
    case 0u: { return params.chaosMask0[lane]; }
    case 1u: { return params.chaosMask1[lane]; }
    case 2u: { return params.chaosMask2[lane]; }
    case 3u: { return params.chaosMask3[lane]; }
    case 4u: { return params.chaosMask4[lane]; }
    default: { return params.chaosMask5[lane]; }
  }
}

// Reverse-chain convention: predecessorMasks[current] carries source bits
// for the effective forward edges source -> current. Root and scheduled B
// levels carry the wildcard, so the first A inverse is unconstrained.
fn chaosAllows(source: u32, current: u32) -> bool {
  return current == CHAOS_WILDCARD ||
    (source < ${chaos.activeStateCount}u &&
      (chaosPredecessorMask(current) & (1u << source)) != 0u);
}

fn chaosChildState(depth: u32, source: u32) -> u32 {
  return ${schedule ? "select(source, CHAOS_WILDCARD, depth < params.scheduleDepth)" : "source"};
}
`
    : "";

  // The per-map STATE BOUND accessors (the affine ladders' per-component
  // descent frame, gated by `stateBounds`): a zero lane means "no
  // per-component fit", so the fallback is the global ball value for
  // value. The CHAIN accessors take a state index: states index the
  // recursive map records, while emitter states past them and the idle
  // wildcard take the fallback (the CPU's `state >= 0 &&
  // de.maps[state] !== undefined` guard).
  const stateBoundHelperText = stateBounds
    ? core4
      ? /* wgsl */ `
fn stateCenterOf4(state: u32, fallback: vec4f) -> vec4f {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state];
  return select(fallback, bound.stateBound, bound.stateRadius.x > 0.0);
}

fn stateRadiusOf4(state: u32, fallback: f32) -> f32 {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state].stateRadius.x;
  return select(fallback, bound, bound > 0.0);
}
`
      : /* wgsl */ `
fn stateCenterOf(state: u32, fallback: vec3f) -> vec3f {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state];
  return select(fallback, bound.stateBound.xyz, bound.stateBound.w > 0.0);
}

fn stateRadiusOf(state: u32, fallback: f32) -> f32 {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state].stateBound.w;
  return select(fallback, bound, bound > 0.0);
}
`
    : "";

  // The descent PROLOGUE both cores open with: the affine
  // final lens, the depth-0 sphere bound, the march-epsilon bail
  // threshold and the cone-footprint depth cap are the same arithmetic on either
  // estimator — one text, interpolated twice, for renameToProbe's
  // reason: a body that is literally the same text cannot drift from
  // itself. (The GLSL affine arm omits the depth cap; that was a Mesa
  // link concession, not a semantic one — the CPU oracle caps both
  // descents identically, and at the GLSL-parity footprint 0 the block
  // is inert either way.)
  const descentPrologue = /* wgsl */ `  let q = vec3f(
    dot(params.finalM0, pIn) + params.finalT0,
    dot(params.finalM1, pIn) + params.finalT1,
    dot(params.finalM2, pIn) + params.finalT2,
  );
  let R = params.boundingRadius;
  let startR = length(q - params.boundCenter);
  let sphereBound = startR - R;
  var best = 1e30;
  var bailBelow = -1e30;
  if (cutoff > 0.0 && sphereBound * params.finalSigmaMin < cutoff) {
    bailBelow = cutoff;
  }
  // Cone-footprint depth cap; footprint <= 0 disables (the
  // GLSL-parity default).
  var maxDepth = params.maxDepth;
${
  schedule
    ? ""
    : `  if (params.footprint > 0.0) {
    let capF = ceil(
      log(params.footprint / (2.0 * R)) / log(params.slowestSigma),
    );
    let floored = max(capF, ${FOOTPRINT_DEPTH_FLOOR}.0);
    maxDepth = min(params.maxDepth, u32(floored));
  }`
}
`;

  // ONE descent body template: the main surfaceDE below is
  // this text verbatim; the probe descent is derived from the SAME text
  // by token rename ({@link renameToProbe}) so the two descents cannot
  // drift. Width is a REAL template parameter — small integer literals
  // ("2u", "3u") collide with body constants, so a post-hoc width rename
  // could never be safe.
  const descentFnText = (
    Wstr: string,
    decls: string,
  ): string => /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
${decls}
${descentPrologue}
  var chainCount = 1u;
  fcX[frontierIx(0u, li)] = q.x;
  fcY[frontierIx(0u, li)] = q.y;
  fcZ[frontierIx(0u, li)] = q.z;
  fcScale[frontierIx(0u, li)] = 1.0;
  fcFloor[frontierIx(0u, li)] = 0.0;
  fcR[frontierIx(0u, li)] = startR;
${chaos ? "  fcState[frontierIx(0u, li)] = CHAOS_WILDCARD;\n" : ""}
${condensationShapes ? "  // Set when the finite band's last level ends the loop (the band's\n  // own no-phantom rule — see lastLevel below).\n  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < maxDepth; depth++) {
    if (chainCount == 0u) {
      break;
    }${
      condensationShapes
        ? `
    for (var rootC = 0u; rootC < chainCount; rootC++) {
      let rootQ = vec3f(
        fcX[frontierIx(rootC, li)],
        fcY[frontierIx(rootC, li)],
        fcZ[frontierIx(rootC, li)],
      );
      best = min(
        best,
        condensationTerm(rootQ, fcScale[frontierIx(rootC, li)], depth${chaos ? ", fcState[frontierIx(rootC, li)]" : ""}),
      );
    }
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    // THE BAND'S LAST LEVEL (the affine core's rule): no descendant of
    // this level's children can hold an enabled C0, and each child's own
    // C0 folded as it was generated below. Every other term this level
    // could fold — the candidate's ball certificate, the mid branch's
    // shell bound, an evicted chain's drop floor, the depth-cap terminal
    // — speaks for the PLAIN attractor (ball and region certificates
    // alike bound where pieces of EVERY level live), which drew a finite
    // band's phantom attractor surfaces. They are gated, the frontier
    // swap still runs, and the loop ends with this level.
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    var keptCount = 0u;
    var fnWorstKey = -1e30;
    var fnWorstIdx = 0u;
    for (var c = 0u; c < chainCount; c++) {
      let pScale = fcScale[frontierIx(c, li)];
      let pFloor = fcFloor[frontierIx(c, li)];
${chaos ? "      let pState = fcState[frontierIx(c, li)];\n" : ""}
      let sQ0 = vec3f(
        fcX[frontierIx(c, li)],
        fcY[frontierIx(c, li)],
        fcZ[frontierIx(c, li)],
      );
      var sQ = sQ0;${stage2ChainHoist}
      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector(sQ);
        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let kind = u32(m.p0.w);
          var branchCount = 1u;
          if (kind == 1u) {
            branchCount = 27u;
          } else if (kind == 2u) {
            branchCount = 3u;
          } else if (kind == 3u) {
            branchCount = 81u;
          }
          let mapSigma = m.p0.x;
          let absW = m.p0.z / mapSigma;
          let fr = foldRadiiOf(m.fold);${stage2MapHoist}
          var u = vec3f(0.0);
          var ru = 0.0;
          var pre0 = vec3f(0.0);
          var pre1 = vec3f(0.0);
          var pre2 = vec3f(0.0);
          var dUp = vec3f(0.0);
          var dDn = vec3f(0.0);
          var v = vec3f(0.0);
          var sfSigma = 1.0;
          var sfRd = 0.0;
          if (kind != 0u) {
            u = mapUnpost(m, sQ) * m.p0.y;
            if (kind == 1u) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, vec3f(0.0));
              dDn = max(-fr.wall - u, vec3f(0.0));
            } else {
              ru = length(u);
            }
          }
          for (var b = 0u; b < branchCount; b++) {
            var img: vec3f;
            var branchSigma: f32;
            // The candidate's floor is knowable BEFORE the child
            // transform (branch-and-bound stage 1), so the floor-vs-best prune
            // runs first and only surviving branches pay the inverse
            // application — the oracle's exact order.
            var candFloor = pFloor;
            if (kind == 0u) {
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              // The UN-POSTED chain point: the stage-2 bound and the base
              // inverse both price the point the affine inverse actually
              // applies to, which is unpost(sQ) once a map carries its own
              // post-affine — the chain-point hoist (chainNormSq) is
              // sector-invariant, not post-invariant. Identity/zero post
              // rows make mapUnpost the identity, so a post-free map prices
              // the same bounds it always did (a sound bound's skip set
              // never changes the returned value).
              let preQ = mapUnpost(m, sQ);${stage2AffineSkipFor(Wstr)}
              img = mapApply(m, preQ);
              branchSigma = mapSigma;
            } else {
              var branchRd: f32;
              if (kind == 2u || (kind == 3u && (b % 27u) == 0u)) {
                // (Re)compute the spherefold branch this b enters, with
                // its distance to the branch's OUTPUT region.
                var s = b;
                if (kind == 3u) {
                  s = b / 27u;
                }
                if (s == 0u) {
                  v = u;
                  sfSigma = 1.0;
                  sfRd = max(fr.fixedR - ru, 0.0);
                } else if (s == 1u) {
                  v = fr.innerScale * u;
                  sfSigma = fr.innerSigma;
                  sfRd = max(ru - fr.outputR, 0.0);
                } else {
                  if (ru < fr.midMinR) {
                    // f32 overflow guard: fold the unit-shell bound and
                    // skip the branch + its box expansion.${
                      condensationShapes
                        ? ` At the band's
                    // last level the shell bound speaks for out-of-band
                    // content only (the branch produces no candidate, and
                    // one it would is at radius fR²/|u| — far outside
                    // every C0's ball), so the fold is skipped with it.`
                        : ""
                    }
                    var shellCert =
                      pScale * absW * m.fold.w * (fr.fixedR - ru);
                    shellCert = max(shellCert, pFloor);
                    if (${condensationShapes ? "!lastLevel && " : ""}shellCert < best) {
                      best = shellCert;
                      if (
                        best <= sphereBound ||
                        best * params.finalSigmaMin < bailBelow
                      ) {
                        return max(best, sphereBound) * params.finalSigmaMin;
                      }
                    }
                    if (kind == 3u) {
                      b += 26u;
                    }
                    continue;
                  }
                  let invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }${stage2SphereRescale}
                if (kind == 3u) {
                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, vec3f(0.0));
                  dDn = max(-fr.wall - v, vec3f(0.0));
                }
              }
              var pre: vec3f;
              if (kind == 2u) {
                pre = v;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest (b = selX + 3*selY + 9*selZ).
                var bb = b;
                if (kind == 3u) {
                  bb = b % 27u;
                }
                let selX = bb % 3u;
                let selY = (bb / 3u) % 3u;
                let selZ = bb / 9u;
                pre = vec3f(
                  select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                  select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                  select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
                );
                let dd = vec3f(
                  select(
                    select(dDn.x, dUp.x, selX == 1u),
                    max(dUp.x, dDn.x),
                    selX == 0u,
                  ),
                  select(
                    select(dDn.y, dUp.y, selY == 1u),
                    max(dUp.y, dDn.y),
                    selY == 0u,
                  ),
                  select(
                    select(dDn.z, dUp.z, selZ == 1u),
                    max(dUp.z, dDn.z),
                    selZ == 0u,
                  ),
                );
                let boxRd = length(dd);
                if (kind == 1u) {
                  branchRd = boxRd;
                } else {
                  branchRd = max(sfRd, sfSigma * boxRd);
                }
              }
              if (branchRd > 0.0) {
                candFloor = max(
                  candFloor,
                  pScale * absW * m.fold.w * branchRd,
                );
              }
              // Floor-vs-best prune: the subtree's every fold is >= its
              // floor, which already cannot advance the min.
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }${stage2FoldSkipFor(Wstr)}
              img = mapApply(m, pre);
              branchSigma = m.p0.z * sfSigma;
            }
            let r = length(img - params.boundCenter);
            let childScale = pScale * branchSigma;
${chaos ? "            let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `            best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}            var key = pScale * (r - R);
            if (candFloor > 0.0 && candFloor > key) {
              key = candFloor;
            }
            ${
              condensationShapes
                ? `            // The candidate's ball certificate — the affine core's
            // last-level rule: at the band's last level it would bound the
            // plain attractor, so it folds nothing (the escape fold below
            // and the out-of-sphere eviction fold become no-ops).
            var cert = select(childScale * (r - R), 1e30, lastLevel);`
                : "var cert = childScale * (r - R);"
            }
            if (candFloor > 0.0 && candFloor > cert) {
              cert = candFloor;
            }
            // Past the escape radius deeper refinement cannot improve
            // the min: fold the (floor-raised) certificate plain.
            if (r > params.escapeRadius) {
              if (cert < best) {
                best = cert;
                if (
                  best <= sphereBound ||
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }
              continue;
            }
            // Frontier insertion: unsorted storage, worst-slot replace
            // (the oracle's structure, term for term). Whatever leaves
            // the kept set folds plain: escaped tuples their
            // (floor-raised) certificate, in-sphere tuples their floor.
            var evR = 0.0;
${
  condensationShapes
    ? `            var evScale = 0.0;
            var evQ = vec3f(0.0);
${chaos ? "            var evState = CHAOS_WILDCARD;\n" : ""}`
    : ""
}            var evCert = 0.0;
            var evFloor = 0.0;
            var evHas = false;
            if (keptCount == ${Wstr} && key >= fnWorstKey) {
              evR = r;
${
  condensationShapes
    ? `              evScale = childScale;
              evQ = img;
${chaos ? "              evState = childState;\n" : ""}`
    : ""
}              evCert = cert;
              evFloor = candFloor;
              evHas = true;
            } else {
              var slot = keptCount;
              if (keptCount == ${Wstr}) {
                slot = fnWorstIdx;
                evR = fnR[frontierIx(slot, li)];
${
  condensationShapes
    ? `                evScale = fnScale[frontierIx(slot, li)];
                evQ = vec3f(
                  fnX[frontierIx(slot, li)],
                  fnY[frontierIx(slot, li)],
                  fnZ[frontierIx(slot, li)],
                );
${chaos ? "                evState = fnState[frontierIx(slot, li)];\n" : ""}`
    : ""
}                evCert = fnCert[frontierIx(slot, li)];
                evFloor = fnFloor[frontierIx(slot, li)];
                evHas = true;
              } else {
                keptCount++;
              }
              fnKey[frontierIx(slot, li)] = key;
              fnX[frontierIx(slot, li)] = img.x;
              fnY[frontierIx(slot, li)] = img.y;
              fnZ[frontierIx(slot, li)] = img.z;
              fnScale[frontierIx(slot, li)] = childScale;
              fnFloor[frontierIx(slot, li)] = candFloor;
              fnR[frontierIx(slot, li)] = r;
              fnCert[frontierIx(slot, li)] = cert;
${chaos ? "              fnState[frontierIx(slot, li)] = childState;\n" : ""}
              // Recompute the worst kept key once the frontier is full
              // — a fixed-bound scan of reads, first max wins.
              if (keptCount == ${Wstr}) {
                fnWorstKey = -1e30;
                fnWorstIdx = 0u;
                for (var s2 = 0u; s2 < ${Wstr}; s2++) {
                  if (fnKey[frontierIx(s2, li)] > fnWorstKey) {
                    fnWorstKey = fnKey[frontierIx(s2, li)];
                    fnWorstIdx = s2;
                  }
                }
              }
            }
            if (evHas) {
              if (evR > R) {
                if (evCert < best) {
                  best = evCert;
                  if (
                    best <= sphereBound ||
                    best * params.finalSigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * params.finalSigmaMin;
                  }
                }
              }${
                condensationShapes
                  ? ` else if (futureCondensation && !condensationBandOpenAtNextDepth(depth)) {
                // The evicted in-ball terminal, gated like the affine
                // cores (the evicted-subtree terminal gate, which this
                // core had missed):
                // once the band is open at the candidate's own level its
                // C0 term has already been folded and the enclosure ball
                // must not double as a hit. One level short of the band's
                // opening the stamp expansion folds the first enabled
                // stamps' real terms instead.
                if (condensationBandOpenAtNextDepth(depth + 1u)) {
                  best = condensationExpandStamps(evQ, evScale, depth, ${chaos ? "evState" : "0u"}, evFloor, best);
                } else {
                  best = min(best, evScale * (evR - R));
                }
                if (
                  best <= sphereBound ||
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }`
                  : ""
              } else if (${
                condensationShapes
                  ? `!lastLevel && evFloor > 0.0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term: the floor is a valid bound for
                // the subtree's pieces at ANY level, so near out-of-band
                // content it reads small and fabricates the phantom the
                // last-level rule removes.
                best = evFloor;`
                  : "evFloor > 0.0 && evFloor < best) {\n                best = evFloor;"
              }
                if (
                  best <= sphereBound ||
                  best * params.finalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.finalSigmaMin;
                }
              }
            }
          }
        }
      }
    }
    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, scale, floor and radius).
    for (var i2 = 0u; i2 < keptCount; i2++) {
      fcX[frontierIx(i2, li)] = fnX[frontierIx(i2, li)];
      fcY[frontierIx(i2, li)] = fnY[frontierIx(i2, li)];
      fcZ[frontierIx(i2, li)] = fnZ[frontierIx(i2, li)];
      fcScale[frontierIx(i2, li)] = fnScale[frontierIx(i2, li)];
      fcFloor[frontierIx(i2, li)] = fnFloor[frontierIx(i2, li)];
      fcR[frontierIx(i2, li)] = fnR[frontierIx(i2, li)];
${chaos ? "      fcState[frontierIx(i2, li)] = fnState[frontierIx(i2, li)];\n" : ""}
    }
    chainCount = keptCount;
${
  condensationShapes
    ? `    // THE BAND ENDS HERE (the affine core's break): every level below
    // this one holds out-of-band content only, so the kept frontier would
    // never reach a term the band displays.
    if (lastLevel) {
      bandEnded = true;
      break;
    }
`
    : ""
}  }
  // Floor-raised KIFS terminals for every chain alive at the depth cap.
  for (var cc = 0u; cc < chainCount; cc++) {
${
  condensationShapes
    ? `    let terminalQ = vec3f(
      fcX[frontierIx(cc, li)],
      fcY[frontierIx(cc, li)],
      fcZ[frontierIx(cc, li)],
    );
    best = min(
      best,
      condensationTerm(
        terminalQ,
        fcScale[frontierIx(cc, li)],
        maxDepth,
${chaos ? "        fcState[frontierIx(cc, li)],\n" : ""}
      ),
    );
`
    : ""
}${
    condensationShapes
      ? `
    // A band that ENDED the descent leaves nothing below its chains: their
    // ball terminal would be the plain attractor's hit signal (the phantom
    // the last-level rule removes), so it folds only at a real depth cap —
    // the affine core's !bandEnded asymmetry, with the condensation terms
    // kept (they are +Infinity outside the band, no-ops either way).
    if (!bandEnded) {\n      `
      : "    "
  }var terminal = fcScale[frontierIx(cc, li)] * (fcR[frontierIx(cc, li)] - R);
    ${""}let tFloor = fcFloor[frontierIx(cc, li)];
    if (tFloor > 0.0 && tFloor > terminal) {
      terminal = tFloor;
    }
    best = min(best, terminal);${condensationShapes ? "\n    }" : ""}
  }
  return max(best, sphereBound) * params.finalSigmaMin;
}`;

  // Probe derivation: rename the descent's identity tokens —
  // fn name, index helper, the 14 frontier array names ("f…" → "p…") —
  // over the SAME body text. Distinct names rather than shadowing, so a
  // workgroup-shared MAIN frontier and the always-private probe frontier
  // can never collide.
  const renameToProbe = (text: string): string => {
    let out = text.replace("fn surfaceDE(", "fn surfaceDEProbe(");
    out = out.replaceAll("frontierIx(", "probeIx(");
    for (const a of arrays) {
      out = out.replaceAll(a, `p${a.slice(1)}`);
    }
    return out;
  };
  const probeDeFns =
    probeWidth === null
      ? ""
      : `

// The CHEAP descent for the shading probe taps — normal,
// shadow and AO light a hit the full-width march already certified, so
// they ride a width-${probeWidth} frontier (width 1 = the old greedy
// descent) in function-scope private arrays: narrow arrays are
// registers, which is the point. Same body as surfaceDE, renamed.
fn probeIx(slot: u32, li: u32) -> u32 {
  return slot;
}

${renameToProbe(
  descentFnText(
    `${probeWidth}u`,
    arrays
      .map((a) => `  var ${a}: array<${frontierArrayType(a)}, ${probeWidth}>;`)
      .join("\n"),
  ),
)}`;

  // The AFFINE core: `descend`'s refine=TRUE path —
  // {@link estimateDistanceRefined}, the estimator a fold-free base map
  // set is entitled to — ported term for term from its GLSL mirror
  // (`surface-material.ts`'s `#else` arm, the f32 formulation reference).
  // FIXED width 4, exactly as that mirror hardcodes it: A/B are the beam
  // chains, V1/V2 the rank-3/4 validity slots, which hold the
  // level's rank-3/4 candidates ONLY while those stay in-sphere. Every
  // escaped sibling folds the REFINED sibling certificate, under the
  // oracle's laziness guard (refinement can only RAISE a certificate, so
  // a fold whose plain certificate already fails to beat the running min
  // is skipped whole — bit-exact). `opts.width`, `sharedFrontier` and
  // `bnbStage2` are all inert here.
  const affineDescentText = /* wgsl */ `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCertValue): the
// certificate becomes childScale * max(r - R, min_j sigmaMin_j *
// (|invMap_j(img)| - R)) — never below the plain childScale * (r - R).
// "Every map" means every (sector, base map) pair, which the sector
// sweep spells out where the expanded slot list used to.
fn refinedCert(img: vec3f, r: f32, childScale: f32${
    condensationShapes || schedule || chaos ? ", depth: u32" : ""
  }${chaos ? ", currentState: u32" : ""}) -> f32 {
  var inner = ${
    condensationShapes
      ? `condensationTerm(img, 1.0, depth${chaos ? ", currentState" : ""})`
      : "1e30"
  };
  var sImg = img;
  for (var k = 0u; k < params.symOrder; k++) {
    if (k > 0u) {
      sImg = stepSector(sImg);
    }
    for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenCertGate("      ")}${
    chaos
      ? `      if (!chaosAllows(j, currentState)) {
        continue;
      }
`
      : ""
  }
      let m = maps[j];
      let jImg = mapApply(m, mapUnpost(m, sImg));
      inner = min(
        inner,
        m.p0.x * (length(jImg - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"}) - ${stateBounds ? "stateRadiusOf(j, params.boundingRadius)" : "params.boundingRadius"}),
      );
    }
  }
  return childScale * max(r - ${stateBounds ? "stateRadiusOf(currentState, params.boundingRadius)" : "params.boundingRadius"}, inner);
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
${descentPrologue}
  // Chain A starts at the (lensed) query; B idles until beam selection
  // fills it. Each chain carries the contraction accumulated INCLUDING
  // its own map and the radius it was selected at — scale * (r - R) is
  // its terminal bound. The validity chains carry no R field: unlike A/B
  // they never fold a terminal (see past the loop), and expansion
  // re-derives every child radius.
  var aQ = q;
  var aScale = 1.0;
  var aR = startR;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec3f(0.0);
  var bScale = 1.0;
  var bR = 0.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
  var bLive = false;
  var v1Q = vec3f(0.0);
  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec3f(0.0);
  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
${condensationShapes ? "  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }${
      condensationShapes
        ? `
    if (aLive) {
      best = min(best, condensationTerm(aQ, aScale, depth${chaos ? ", aState" : ""}));
    }
    if (bLive) {
      best = min(best, condensationTerm(bQ, bScale, depth${chaos ? ", bState" : ""}));
    }
    if (v1Live) {
      best = min(best, condensationTerm(v1Q, v1Scale, depth${chaos ? ", v1State" : ""}));
    }
    if (v2Live) {
      best = min(best, condensationTerm(v2Q, v2Scale, depth${chaos ? ", v2State" : ""}));
    }
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    // The four smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate
    // fold below.
    var c1Key = 1e30;
    var c1Q = vec3f(0.0);
    var c1Scale = 1.0;
    var c1R = 0.0;
    var c1Cert = 0.0;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec3f(0.0);
    var c2Scale = 1.0;
    var c2R = 0.0;
    var c2Cert = 0.0;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
    // by everything the top-2 ladder evicts, so the pair holds exactly
    // the level's third- and fourth-smallest keys.
    var c3Key = 1e30;
    var c3Q = vec3f(0.0);
    var c3Scale = 1.0;
    var c3R = 0.0;
    var c3Cert = 0.0;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Key = 1e30;
    var c4Q = vec3f(0.0);
    var c4Scale = 1.0;
    var c4R = 0.0;
    var c4Cert = 0.0;
${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}
    for (var c = 0u; c < 4u; c++) {
      var pQ = vec3f(0.0);
      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
      // Sector sweep: the chain point turns one step per
      // kaleidoscope sector and every BASE map is applied to it there,
      // so the candidates — and their SECTOR-MAJOR enumeration order,
      // the order the expanded slot list was built in — are exactly the
      // ones the expansion produced, and the ladders below break ties
      // the same way.
      var sQ = pQ;
      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector(sQ);
        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let img = mapApply(m, mapUnpost(m, sQ));
          let r = length(img - ${stateBounds ? "stateCenterOf(j, params.boundCenter)" : "params.boundCenter"});
          let key = pScale * (r - ${stateBounds ? "stateRadiusOf(j, R)" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `          best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : stateBounds ? `          let cert = childScale * (r - stateRadiusOf(j, R));\n` : "          let cert = childScale * (r - R);\n"}          // Exactly one tuple leaves the top-2 ladder per candidate —
          // the displaced runner-up, or the candidate itself. It spills
          // into the rank-3/4 ladder or folds below; empty-slot
          // sentinels flow through both harmlessly (key 1e30 never
          // inserts, r = 0 never folds).
          var eKey = key;
          var eQ = img;
          var eScale = childScale;
          var eR = r;
          var eCert = cert;
${chaos ? "          var eState = childState;\n" : ""}
          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = c1Key;
            c2Q = c1Q;
            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
${chaos ? "            c2State = c1State;\n" : ""}
            c1Key = key;
            c1Q = img;
            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
${chaos ? "            c1State = childState;\n" : ""}
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = key;
            c2Q = img;
            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
${chaos ? "            c2State = childState;\n" : ""}
          }
          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, scale, radius, certificate) survive, and width 4 is
          // fixed here, so there is no tKey.
          if (eKey < c3Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = c3Key;
            c4Q = c3Q;
            c4Scale = c3Scale;
            c4R = c3R;
            c4Cert = c3Cert;
${chaos ? "            c4State = c3State;\n" : ""}
            c3Key = eKey;
            c3Q = eQ;
            c3Scale = eScale;
            c3R = eR;
            c3Cert = eCert;
${chaos ? "            c3State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          } else if (eKey < c4Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = eKey;
            c4Q = eQ;
            c4Scale = eScale;
            c4R = eR;
            c4Cert = eCert;
${chaos ? "            c4State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          }
          // The tuple leaving the beam frontier: an escaped candidate
          // folds its REFINED certificate (which closes the
          // barely-escaped-sibling balloon), skipped whole when its
          // PLAIN certificate cannot beat the running min anyway (the
          // oracle's laziness guard, bit-exact); an in-sphere tuple
          // carries no positive certificate — it can only get here past
          // FOUR smaller keys, the shrunken validity-slot residual drop.
          if (eR > ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && eCert < best) {
            best = min(best, refinedCert(eQ, eR, eScale${
              condensationShapes || schedule || chaos ? ", depth + 1u" : ""
            }${chaos ? ", eState" : ""}));
            // Cutoff exit plus the value-exact sphere-floor pin:
            // the folded certificate is FINALIZED (already refined) and
            // best only falls from here, so once best is at or below
            // sphereBound the return is pinned no matter how much
            // further it falls, and short of that the settled verdict
            // against the caller's cutoff cannot be lifted back either.
            if (
              best <= sphereBound ||
              best * params.finalSigmaMin < bailBelow
            ) {
              return max(best, sphereBound) * params.finalSigmaMin;
            }
          }${
            condensationShapes
              ? ` else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? "stateRadiusOf(eState, R)" : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? "stateRadiusOf(eState, R)" : "R"}));
            }
          }`
              : ""
          }
        }
      }
    }
    // Promote: the best candidate continues as chain A, the runner-up as
    // chain B; past the escape radius a candidate folds its terminal and
    // dies instead (deeper refinement cannot improve the min). Ranks 3/4
    // continue as validity chains ONLY while in-sphere; escaped, they
    // fold the same refined certificate they would have folded without
    // the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
      if (c1R > ${stateBounds ? `2.0 * stateRadiusOf(c1State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
        aQ = c1Q;
        aScale = c1Scale;
        aR = c1R;
${chaos ? "        aState = c1State;\n" : ""}
        aLive = true;
      }
    }
    if (c2Key < 1e29) {
      if (c2R > ${stateBounds ? `2.0 * stateRadiusOf(c2State, params.boundingRadius)` : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
        bQ = c2Q;
        bScale = c2Scale;
        bR = c2R;
${chaos ? "        bState = c2State;\n" : ""}
        bLive = true;
      }
    }
    if (c3Key < 1e29) {
      if (c3R > ${stateBounds ? "stateRadiusOf(c3State, R)" : "R"}) {
        if (c3Cert < best) {
          best = min(best, refinedCert(c3Q, c3R, c3Scale${
            condensationShapes || schedule || chaos ? ", depth + 1u" : ""
          }${chaos ? ", c3State" : ""}));
        }
      } else {
        v1Q = c3Q;
        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
      if (c4R > ${stateBounds ? "stateRadiusOf(c4State, R)" : "R"}) {
        if (c4Cert < best) {
          best = min(best, refinedCert(c4Q, c4R, c4Scale${
            condensationShapes || schedule || chaos ? ", depth + 1u" : ""
          }${chaos ? ", c4State" : ""}));
        }
      } else {
        v2Q = c4Q;
        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
    // The same two exits covering the four promote folds in one test:
    // each either wrote a SETTLED bound into best (refined at the two
    // validity-slot sites, the deliberately plain escape-radius bound at
    // the other two) or continued a chain. Deliberately NOT a break: the
    // terminal bounds past the loop are folds the FULL descent only
    // makes at the depth cap, and folding one here could drop best below
    // a value that descent never reaches.
    if (best <= sphereBound || best * params.finalSigmaMin < bailBelow) {
      return max(best, sphereBound) * params.finalSigmaMin;
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
  // Terminal bound of the chains alive at the depth cap (the KIFS
  // last-value formula): non-positive when the chain tracked the
  // attractor all the way down. Validity chains fold NO cap terminal —
  // deliberately asymmetric with A/B: in-sphere means inside the
  // bounding SPHERE, not near the attractor, so their cap terminal is a
  // vacuous negative bound (folding them was measured to change
  // nothing, so the omission is on principle, not cost).
${
  condensationShapes
    ? `  if (aLive) {
    best = min(best, condensationTerm(aQ, aScale, maxDepth${chaos ? ", aState" : ""}));
  }
  if (bLive) {
    best = min(best, condensationTerm(bQ, bScale, maxDepth${chaos ? ", bState" : ""}));
  }
  if (v1Live) {
    best = min(best, condensationTerm(v1Q, v1Scale, maxDepth${chaos ? ", v1State" : ""}));
  }
  if (v2Live) {
    best = min(best, condensationTerm(v2Q, v2Scale, maxDepth${chaos ? ", v2State" : ""}));
  }
`
    : ""
}  if (${condensationShapes ? "aLive && !bandEnded" : "aLive"}) {
    best = min(best, aScale * (aR - ${stateBounds ? "stateRadiusOf(aState, R)" : "R"}));
  }
  if (${condensationShapes ? "bLive && !bandEnded" : "bLive"}) {
    best = min(best, bScale * (bR - ${stateBounds ? "stateRadiusOf(bState, R)" : "R"}));
  }
  return max(best, sphereBound) * params.finalSigmaMin;
}`;

  // The AFFINE4 core: estimateDistance4Refined
  // (surface-de-4d.ts) behind the view lift — the 4D GLSL tracer's
  // estimator (surface-material-4d.ts's plain surfaceDE overload, the
  // f32 formulation this port follows line for line) in WGSL. Section
  // for section it is the AFFINE ladder above one dimension up, at the
  // oracle's FIXED width 4 (`wide` true, `extra` 2 — its width
  // conditionals collapse exactly as the GLSL's): A/B beam chains +
  // V1/V2 validity slots, the 4D spike's refined certificate under
  // the laziness guard at every refined fold site. New here:
  // the view-lift prologue (rotor + w0, the GLSL's uInvRotor line), the
  // slice-thickness slab query — one vec4f half-extent register beside every
  // point, moved by LINEAR parts alone and gated on the dynamically
  // uniform `segment` flag, segmentRadius4 in place of every |q| — and
  // the sector sweep stepping one whole backward 4x4. NO
  // footprint depth cap (the 4D oracle takes none; the packer throws on
  // one), so the loop runs plain params.maxDepth. `opts.width`,
  // `sharedFrontier` and `bnbStage2` are all inert here, like "affine".
  const affine4DescentText = (
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `${
    slabExt
      ? `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCert closure — the 4D spike's
// measured ghost-eliminator, with its laziness guard riding at every
// call site): the certificate becomes childScale * max(r - R,
// min_j sigmaMin_j * (segmentRadius(invMap_j(img)) - R)) — never below
// the plain childScale * (r - R). "Every map" means every (sector, base
// map) pair, the candidate's half-extent sweeping alongside by
// LINEAR parts alone; segment is recomputed from
// params.sliceHalfW — the 4D GLSL's free-function move, dynamically
// uniform, so both branches cost nothing across a dispatch.
`
      : `// One extra Hutchinson level on a frozen escaped candidate's own
// inverse image (the oracle's refinedCert closure — the 4D spike's
// measured ghost-eliminator, with its laziness guard riding at every
// call site): the certificate becomes childScale * max(r - R,
// min_j sigmaMin_j * (length(invMap_j(img)) - R)) — never below the
// plain childScale * (r - R). "Every map" means every (sector, base
// map) pair. Under slabExt=false (the register-pressure probe): no
// half-extent register — img is a point, not a segment.
`
  }${
    slabExt
      ? `fn refinedCert(img: vec4f, imgExt: vec4f, r: f32, childScale: f32${
          condensationShapes || schedule || chaos ? ", depth: u32" : ""
        }${chaos ? ", currentState: u32" : ""}) -> f32 {
`
      : `fn refinedCert(img: vec4f, r: f32, childScale: f32${
          condensationShapes || schedule || chaos ? ", depth: u32" : ""
        }${chaos ? ", currentState: u32" : ""}) -> f32 {
`
  }${
    slabExt
      ? `  let segment = params.sliceHalfW > 0.0;
`
      : ``
  }  var inner = ${
    condensationShapes
      ? `condensationTerm(img, 1.0, depth${chaos ? ", currentState" : ""})`
      : "1e30"
  };
  var sImg = img;
${
  slabExt
    ? `  var sExt = imgExt;
`
    : ``
}  for (var k = 0u; k < params.symOrder; k++) {
    if (k > 0u) {
      sImg = stepSector4(sImg);
${
  slabExt
    ? `      if (segment) {
        sExt = stepSector4(sExt);
      }
`
    : ``
}    }
    for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenCertGate("      ")}${
    chaos
      ? `      if (!chaosAllows(j, currentState)) {
        continue;
      }
`
      : ""
  }
      let m = maps[j];
      let jImg = mapApply4(m, mapUnpost4(m, sImg));
${
  slabExt
    ? `      var jExt = vec4f(0.0);
      if (segment) {
        jExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
      }
`
    : ``
}      inner = min(
        inner,
${
  slabExt
    ? `${stateBounds ? `        m.p0.x * (select(segmentRadius4(jImg, jExt), length(jImg - stateCenterOf4(j, vec4f(0.0))), !segment) - select(params.boundingRadius, stateRadiusOf4(j, params.boundingRadius), !segment)),` : `        m.p0.x * (segmentRadius4(jImg, jExt) - params.boundingRadius),`}
`
    : `${stateBounds ? `        m.p0.x * (length(jImg - stateCenterOf4(j, vec4f(0.0))) - stateRadiusOf4(j, params.boundingRadius)),` : `        m.p0.x * (length(jImg) - params.boundingRadius),`}
`
}      );
    }
  }
  return childScale * max(r - ${stateBounds ? (slabExt ? "select(params.boundingRadius, stateRadiusOf4(currentState, params.boundingRadius), !segment)" : "stateRadiusOf4(currentState, params.boundingRadius)") : "params.boundingRadius"}, inner);
}

fn surfaceDE(${core4Params("pIn", slabExt, lens)}, cutoff: f32, li: u32) -> f32 {
${lift4Text(
  "pIn",
  slabExt
    ? `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue. The slab query's half-extent is the rotor's w
  // column times sliceHalfW — a view-frame w displacement lifted into
  // the attractor frame — and the lens moves it by its LINEAR part
  // alone (a translation slides a segment's centre, never its extent).
`
    : `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue. Under slabExt=false (the register-pressure probe): no
  // half-extent register — q is a point, not a segment.
`,
  slabExt,
  lens,
)}  let R = params.boundingRadius;
${
  slabExt
    ? `  let startR = segmentRadius4(q, ext);
`
    : `  let startR = length(q);
`
}  let sphereBound = startR - R;
  var best = 1e30;
  var bailBelow = -1e30;
  if (cutoff > 0.0 && sphereBound * params.final4SigmaMin < cutoff) {
    bailBelow = cutoff;
  }
${
  slabExt
    ? `  // Chain A starts at the (lifted, lensed) query; B idles until beam
  // selection fills it. Each chain carries the contraction accumulated
  // INCLUDING its own map, the radius it was selected at — scale *
  // (r - R) is its terminal bound — and its own segment half-extent,
  // one vec4f where the oracle unrolls a 4-element buffer. The validity
  // chains carry no R field: unlike A/B they never fold a terminal (see
  // past the loop), and expansion re-derives every child radius.
`
    : `  // Chain A starts at the (lifted, lensed) query; B idles until beam
  // selection fills it. Each chain carries the contraction accumulated
  // INCLUDING its own map and the radius it was selected at — scale *
  // (r - R) is its terminal bound. The validity chains carry no R
  // field: unlike A/B they never fold a terminal (see past the loop),
  // and expansion re-derives every child radius.
`
}  var aQ = q;
${
  slabExt
    ? `  var aExt = ext;
`
    : ``
}  var aScale = 1.0;
  var aR = startR;
${chaos ? "  var aState = CHAOS_WILDCARD;\n" : ""}
  var aLive = true;
  var bQ = vec4f(0.0);
${
  slabExt
    ? `  var bExt = vec4f(0.0);
`
    : ``
}  var bScale = 1.0;
  var bR = 0.0;
${chaos ? "  var bState = CHAOS_WILDCARD;\n" : ""}
  var bLive = false;
  var v1Q = vec4f(0.0);
${
  slabExt
    ? `  var v1Ext = vec4f(0.0);
`
    : ``
}  var v1Scale = 1.0;
${chaos ? "  var v1State = CHAOS_WILDCARD;\n" : ""}
  var v1Live = false;
  var v2Q = vec4f(0.0);
${
  slabExt
    ? `  var v2Ext = vec4f(0.0);
`
    : ``
}  var v2Scale = 1.0;
${chaos ? "  var v2State = CHAOS_WILDCARD;\n" : ""}
  var v2Live = false;
  // NO cone-footprint depth cap in this core — the 4D oracle takes
  // none (packSurface4GpuParams throws on a nonzero footprint), so the
  // loop runs plain params.maxDepth.
${condensationShapes ? "  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) {
      break;
    }${
      condensationShapes
        ? `
    if (aLive) {
      best = min(best, condensationTerm(aQ, aScale, depth${chaos ? ", aState" : ""}));
    }
    if (bLive) {
      best = min(best, condensationTerm(bQ, bScale, depth${chaos ? ", bState" : ""}));
    }
    if (v1Live) {
      best = min(best, condensationTerm(v1Q, v1Scale, depth${chaos ? ", v1State" : ""}));
    }
    if (v2Live) {
      best = min(best, condensationTerm(v2Q, v2Scale, depth${chaos ? ", v2State" : ""}));
    }
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    // The four smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate
    // fold below.
    var c1Key = 1e30;
    var c1Q = vec4f(0.0);
${
  slabExt
    ? `    var c1Ext = vec4f(0.0);
`
    : ``
}    var c1Scale = 1.0;
    var c1R = 0.0;
    var c1Cert = 0.0;
${chaos ? "    var c1State = CHAOS_WILDCARD;\n" : ""}
    var c2Key = 1e30;
    var c2Q = vec4f(0.0);
${
  slabExt
    ? `    var c2Ext = vec4f(0.0);
`
    : ``
}    var c2Scale = 1.0;
    var c2R = 0.0;
    var c2Cert = 0.0;
${chaos ? "    var c2State = CHAOS_WILDCARD;\n" : ""}
    // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
    // by everything the top-2 ladder evicts, so the pair holds exactly
    // the level's third- and fourth-smallest keys.
    var c3Key = 1e30;
    var c3Q = vec4f(0.0);
${
  slabExt
    ? `    var c3Ext = vec4f(0.0);
`
    : ``
}    var c3Scale = 1.0;
    var c3R = 0.0;
    var c3Cert = 0.0;
${chaos ? "    var c3State = CHAOS_WILDCARD;\n" : ""}
    var c4Key = 1e30;
    var c4Q = vec4f(0.0);
${
  slabExt
    ? `    var c4Ext = vec4f(0.0);
`
    : ``
}    var c4Scale = 1.0;
    var c4R = 0.0;
    var c4Cert = 0.0;
${chaos ? "    var c4State = CHAOS_WILDCARD;\n" : ""}
    for (var c = 0u; c < 4u; c++) {
      var pQ = vec4f(0.0);
${
  slabExt
    ? `      var pExt = vec4f(0.0);
`
    : ``
}      var pScale = 1.0;
${chaos ? "      var pState = CHAOS_WILDCARD;\n" : ""}
      if (c == 0u) {
        if (!aLive) {
          continue;
        }
        pQ = aQ;
${
  slabExt
    ? `        pExt = aExt;
`
    : ``
}        pScale = aScale;
${chaos ? "        pState = aState;\n" : ""}
      } else if (c == 1u) {
        if (!bLive) {
          continue;
        }
        pQ = bQ;
${
  slabExt
    ? `        pExt = bExt;
`
    : ``
}        pScale = bScale;
${chaos ? "        pState = bState;\n" : ""}
      } else if (c == 2u) {
        if (!v1Live) {
          continue;
        }
        pQ = v1Q;
${
  slabExt
    ? `        pExt = v1Ext;
`
    : ``
}        pScale = v1Scale;
${chaos ? "        pState = v1State;\n" : ""}
      } else {
        if (!v2Live) {
          continue;
        }
        pQ = v2Q;
${
  slabExt
    ? `        pExt = v2Ext;
`
    : ``
}        pScale = v2Scale;
${chaos ? "        pState = v2State;\n" : ""}
      }
${
  slabExt
    ? `      // Sector sweep (the 3D shape one dimension up): the
      // chain point — and, under a slab query, its half-extent, since
      // the backward step is an isometry taking segments to segments —
      // turns one step per kaleidoscope sector and every BASE map is
      // applied to it there, SECTOR-MAJOR (the expansion's k*n + i slot
      // order), so the candidate stream and the ladders' tie-breaks are
      // exactly the expansion's.
`
    : `      // Sector sweep (the 3D shape one dimension up): the
      // chain point turns one step per kaleidoscope sector and every
      // BASE map is applied to it there, SECTOR-MAJOR (the expansion's
      // k*n + i slot order), so the candidate stream and the ladders'
      // tie-breaks are exactly the expansion's.
`
}      var sQ = pQ;
${
  slabExt
    ? `      var sExt = pExt;
`
    : ``
}      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector4(sQ);
${
  slabExt
    ? `          if (segment) {
            sExt = stepSector4(sExt);
          }
`
    : ``
}        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `          // GpuMap4 keeps translation in its own t field, so the
          // linear apply IS the inverse map's linear part — all a
          // segment's half-extent ever sees.
          var imgExt = vec4f(0.0);
          if (segment) {
            imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
          }
          let r = ${stateBounds ? "select(\n            length(img - stateCenterOf4(j, vec4f(0.0))),\n            segmentRadius4(img, imgExt),\n            segment,\n          )" : "segmentRadius4(img, imgExt)"};
${stateBounds ? `          let boundR = select(R, stateRadiusOf4(j, R), !segment);\n` : ""}`
    : `          let r = length(${stateBounds ? "img - stateCenterOf4(j, vec4f(0.0))" : "img"});${stateBounds ? `\n          let boundR = stateRadiusOf4(j, R);` : ""}
`
}          let key = pScale * (r - ${stateBounds ? "boundR" : "R"});
          let childScale = pScale * m.p0.x;
${chaos ? "          let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `          best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}${condensationShapes ? (stateBounds ? `          let cert = select(childScale * (r - stateRadiusOf4(j, R)), 1e30, lastLevel);\n` : "          let cert = select(childScale * (r - R), 1e30, lastLevel);\n") : stateBounds ? `          let cert = childScale * (r - stateRadiusOf4(j, R));\n` : "          let cert = childScale * (r - R);\n"}          // Exactly one tuple leaves the top-2 ladder per candidate —
          // the displaced runner-up, or the candidate itself. It spills
          // into the rank-3/4 ladder or folds below; empty-slot
          // sentinels flow through both harmlessly (key 1e30 never
          // inserts, r = 0 never folds).
          var eKey = key;
          var eQ = img;
${
  slabExt
    ? `          var eExt = imgExt;
`
    : ``
}          var eScale = childScale;
          var eR = r;
          var eCert = cert;
${chaos ? "          var eState = childState;\n" : ""}
          if (key < c1Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = c1Key;
            c2Q = c1Q;
${
  slabExt
    ? `            c2Ext = c1Ext;
`
    : ``
}            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
${chaos ? "            c2State = c1State;\n" : ""}
            c1Key = key;
            c1Q = img;
${
  slabExt
    ? `            c1Ext = imgExt;
`
    : ``
}            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
${chaos ? "            c1State = childState;\n" : ""}
          } else if (key < c2Key) {
            eKey = c2Key;
            eQ = c2Q;
${
  slabExt
    ? `            eExt = c2Ext;
`
    : ``
}            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
${chaos ? "            eState = c2State;\n" : ""}
            c2Key = key;
            c2Q = img;
${
  slabExt
    ? `            c2Ext = imgExt;
`
    : ``
}            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
${chaos ? "            c2State = childState;\n" : ""}
          }
${
  slabExt
    ? `          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, extent, scale, radius, certificate) survive, and
          // width 4 is fixed here, so there is no tKey.
`
    : `          // Spill into the rank-3/4 ladder (unconditional at width 4);
          // what THAT evicts — or the spilled tuple itself, when it
          // beats neither slot — falls through to the fold below. The
          // evicted KEY is dead past this point: only the folded fields
          // (point, scale, radius, certificate) survive, and width 4 is
          // fixed here, so there is no tKey.
`
}          if (eKey < c3Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
${
  slabExt
    ? `            let tExt = c4Ext;
`
    : ``
}            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = c3Key;
            c4Q = c3Q;
${
  slabExt
    ? `            c4Ext = c3Ext;
`
    : ``
}            c4Scale = c3Scale;
            c4R = c3R;
            c4Cert = c3Cert;
${chaos ? "            c4State = c3State;\n" : ""}
            c3Key = eKey;
            c3Q = eQ;
${
  slabExt
    ? `            c3Ext = eExt;
`
    : ``
}            c3Scale = eScale;
            c3R = eR;
            c3Cert = eCert;
${chaos ? "            c3State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
${
  slabExt
    ? `            eExt = tExt;
`
    : ``
}            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          } else if (eKey < c4Key) {
${condensationShapes ? "            let tKey = c4Key;\n" : ""}            let tQ = c4Q;
${
  slabExt
    ? `            let tExt = c4Ext;
`
    : ``
}            let tScale = c4Scale;
            let tR = c4R;
            let tCert = c4Cert;
${chaos ? "            let tState = c4State;\n" : ""}
            c4Key = eKey;
            c4Q = eQ;
${
  slabExt
    ? `            c4Ext = eExt;
`
    : ``
}            c4Scale = eScale;
            c4R = eR;
            c4Cert = eCert;
${chaos ? "            c4State = eState;\n" : ""}
${condensationShapes ? "            eKey = tKey;\n" : ""}            eQ = tQ;
${
  slabExt
    ? `            eExt = tExt;
`
    : ``
}            eScale = tScale;
            eR = tR;
            eCert = tCert;
${chaos ? "            eState = tState;\n" : ""}
          }
          // The tuple leaving the beam frontier: an escaped candidate
          // folds its REFINED certificate (which closes the
          // barely-escaped-sibling ghost), skipped whole when its PLAIN
          // certificate cannot beat the running min anyway (the
          // oracle's laziness guard, bit-exact); an in-sphere
          // tuple carries no positive certificate — it can only get
          // here past FOUR smaller keys, the shrunken validity-slot
          // residual drop.
          if (eR > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && eCert < best) {
${
  slabExt
    ? `            best = min(best, refinedCert(eQ, eExt, eR, eScale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", eState" : ""}));
`
    : `            best = min(best, refinedCert(eQ, eR, eScale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", eState" : ""}));
`
}            // Cutoff exit plus the value-exact sphere-floor pin:
            // the folded certificate is FINALIZED (already refined) and
            // best only falls from here, so once best is at or below
            // sphereBound the return is pinned no matter how much
            // further it falls, and short of that the settled verdict
            // against the caller's cutoff cannot be lifted back either.
            if (
              best <= sphereBound ||
              best * params.final4SigmaMin < bailBelow
            ) {
              return max(best, sphereBound) * params.final4SigmaMin;
            }
          }${
            condensationShapes
              ? ` else if (eKey < 1e30 && futureCondensation && eR <= ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"} && !condensationBandOpenAtNextDepth(depth)) {
            if (condensationBandOpenAtNextDepth(depth + 1u)) {
              best = condensationExpandStamps(eQ, eScale, depth, ${chaos ? "eState" : "0u"}, best);
            } else {
              best = min(best, eScale * (eR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(eState, R), !segment)" : "stateRadiusOf4(eState, R)") : "R"}));
            }
          }`
              : ""
          }
        }
      }
    }
    // Promote: the best candidate continues as chain A, the runner-up as
    // chain B; past the escape radius a candidate folds its PLAIN
    // terminal and dies instead (deeper refinement cannot improve the
    // min). Ranks 3/4 continue as validity chains ONLY while in-sphere;
    // escaped, they fold the same refined certificate they would have
    // folded without the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < 1e29) {
      if (c1R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c1State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c1State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c1Cert);
      } else {
        aQ = c1Q;
${
  slabExt
    ? `        aExt = c1Ext;
`
    : ``
}        aScale = c1Scale;
        aR = c1R;
${chaos ? "        aState = c1State;\n" : ""}
        aLive = true;
      }
    }
    if (c2Key < 1e29) {
      if (c2R > ${stateBounds ? (slabExt ? "select(params.escapeRadius, 2.0 * stateRadiusOf4(c2State, params.boundingRadius), !segment)" : "2.0 * stateRadiusOf4(c2State, params.boundingRadius)") : "params.escapeRadius"}) {
        best = min(best, c2Cert);
      } else {
        bQ = c2Q;
${
  slabExt
    ? `        bExt = c2Ext;
`
    : ``
}        bScale = c2Scale;
        bR = c2R;
${chaos ? "        bState = c2State;\n" : ""}
        bLive = true;
      }
    }
    if (c3Key < 1e29) {
      if (c3R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c3State, R), !segment)" : "stateRadiusOf4(c3State, R)") : "R"}) {
        if (c3Cert < best) {
${
  slabExt
    ? `          best = min(best, refinedCert(c3Q, c3Ext, c3R, c3Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c3State" : ""}));
`
    : `          best = min(best, refinedCert(c3Q, c3R, c3Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c3State" : ""}));
`
}        }
      } else {
        v1Q = c3Q;
${
  slabExt
    ? `        v1Ext = c3Ext;
`
    : ``
}        v1Scale = c3Scale;
${chaos ? "        v1State = c3State;\n" : ""}
        v1Live = true;
      }
    }
    if (c4Key < 1e29) {
      if (c4R > ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(c4State, R), !segment)" : "stateRadiusOf4(c4State, R)") : "R"}) {
        if (c4Cert < best) {
${
  slabExt
    ? `          best = min(best, refinedCert(c4Q, c4Ext, c4R, c4Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c4State" : ""}));
`
    : `          best = min(best, refinedCert(c4Q, c4R, c4Scale${
        condensationShapes || schedule || chaos ? ", depth + 1u" : ""
      }${chaos ? ", c4State" : ""}));
`
}        }
      } else {
        v2Q = c4Q;
${
  slabExt
    ? `        v2Ext = c4Ext;
`
    : ``
}        v2Scale = c4Scale;
${chaos ? "        v2State = c4State;\n" : ""}
        v2Live = true;
      }
    }
    // The same two exits covering the four promote folds in one test:
    // each either wrote a SETTLED bound into best (refined at the two
    // validity-slot sites, the deliberately plain escape-radius bound at
    // the other two) or continued a chain. Deliberately NOT a break: the
    // terminal bounds past the loop are folds the FULL descent only
    // makes at the depth cap, and folding one here could drop best below
    // a value that descent never reaches.
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
    }
${condensationShapes ? "    if (lastLevel) {\n      bandEnded = true;\n      break;\n    }\n" : ""}  }
  // Terminal bound of the chains alive at the depth cap (the KIFS
  // last-value formula): non-positive when the chain tracked the
  // attractor all the way down. Validity chains fold NO cap terminal —
  // deliberately asymmetric with A/B: in-sphere means inside the
  // bounding SPHERE, not near the attractor, so their cap terminal is a
  // vacuous negative bound (folding them was measured to change
  // nothing, so the omission is on principle, not cost).
${
  condensationShapes
    ? `  if (aLive) {
    best = min(best, condensationTerm(aQ, aScale, params.maxDepth${chaos ? ", aState" : ""}));
  }
  if (bLive) {
    best = min(best, condensationTerm(bQ, bScale, params.maxDepth${chaos ? ", bState" : ""}));
  }
  if (v1Live) {
    best = min(best, condensationTerm(v1Q, v1Scale, params.maxDepth${chaos ? ", v1State" : ""}));
  }
  if (v2Live) {
    best = min(best, condensationTerm(v2Q, v2Scale, params.maxDepth${chaos ? ", v2State" : ""}));
  }
`
    : ""
}  if (${condensationShapes ? "aLive && !bandEnded" : "aLive"}) {
    best = min(best, aScale * (aR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(aState, R), !segment)" : "stateRadiusOf4(aState, R)") : "R"}));
  }
  if (${condensationShapes ? "bLive && !bandEnded" : "bLive"}) {
    best = min(best, bScale * (bR - ${stateBounds ? (slabExt ? "select(R, stateRadiusOf4(bState, R), !segment)" : "stateRadiusOf4(bState, R)") : "R"}));
  }
  return max(best, sphereBound) * params.final4SigmaMin;
}`;

  // The FOLD4 core: `descendFold4`'s refine=FALSE
  // path (surface-de-4d.ts) — the 3D fold core's width-parameterized
  // frontier ONE DIMENSION UP, behind the affine4 core's view lift.
  // refine=false is the fold cores' standing precedent (the fold GLSL
  // marches the plain estimator; phase 1 measured refinement a value
  // no-op on pure-fold systems), so `refinedCert` has no counterpart
  // here and an evicted tuple's POINT is dead — only its radius,
  // certificate and floor ever fold. Width is a REAL template parameter
  // (small integer literals collide with body constants, so a post-hoc
  // rename could never be safe), the frontier is ALWAYS function-scope
  // private (3D measured shared 2-3.3x slower), and the stage-2
  // skips are NOT emitted (3D measured them 1.4-1.6x slower GPU-side;
  // they are value no-ops, so the oracle agreement is untouched) — the
  // stage-1 floor prune, priced before the child transform, is the
  // whole branch-and-bound story in this body, the covered variant's
  // group skip aside.
  //
  // THE FOLD FAN'S GROUP SKIP — the covered fold4 body only. Every piece of a
  // slab cover walks the whole 81-branch box fan (243 for the mandelbox) at
  // every chain and level, and nearly every branch ends at a prune whose
  // outcome the fan's first digits already decide. The box code counts
  // x fastest, so a run of 27, 9 or 3 consecutive branches shares its w,
  // w+z or w+z+y selectors; this tests the whole fan, then each run as it
  // opens, and steps over the ones in which EVERY branch is a state no-op.
  //
  // The tests are the CPU descent's own — the region floor against the best
  // bound, and `descendFold4`'s stage-2 escape and full-frontier skips, whose
  // case analysis is there — with each still-open axis replaced by its
  // minimum over the three selectors. That only lowers the child radius and
  // the floor, so a run is skipped only when all of its branches would be,
  // `best` and the worst kept key only tighten inside a run, and the value
  // is the one the unskipped loop returns. Bounds read the level's own ball
  // under a schedule; a schedule's B maps are affine and never reach here.
  //
  // Thickness 0 compiles without it: those programs keep their exact text.
  const fold4GroupSkipVars = `          var fanDir = vec4f(0.0);
          var fanSq = vec4f(0.0);
`;
  const fold4GroupSkipText = (
    w: number,
  ): string => `              if (kind != 2u) {
                let run = select(b, b % 81u, kind == 3u);
                if (run % 3u == 0u) {
                  if (run == 0u) {
                    fanDir = min(m.bnb * pre0, min(m.bnb * pre1, m.bnb * pre2));
                    fanSq = min(pre0 * pre0, min(pre1 * pre1, pre2 * pre2));
                  }
                  let sel = vec4u(run, run / 3u, run / 9u, run / 27u) % vec4u(3u);
                  let isId = sel == vec4u(0u);
                  let isUp = sel == vec4u(1u);
                  let runPre = select(select(pre2, pre1, isUp), pre0, isId);
                  let runRd = select(select(dDn, dUp, isUp), max(dUp, dDn), isId);
                  let levelR = ${schedule ? "scheduleBound(depth + 1u).w" : "R"};
                  let levelEscape = ${schedule ? "scheduleEscapeRadius(depth + 1u)" : "params.escapeRadius"};
                  let runScale = pScale * m.p0.z * sfSigma;
                  // The widest run that opens at this branch, then its first
                  // sub-runs in turn.
                  var runSize = 3u;
                  if (run == 0u) {
                    runSize = 81u;
                  } else if (run % 27u == 0u) {
                    runSize = 27u;
                  } else if (run % 9u == 0u) {
                    runSize = 9u;
                  }
                  var skipRun = false;
                  for (; runSize >= 3u; runSize /= 3u) {
                    let fixedAxis = vec4u(1u, 3u, 9u, 27u) >= vec4u(runSize);
                    let runFloor = max(
                      pFloor,
                      pScale * absW * m.fold.w * max(
                        sfRd,
                        sfSigma * length(select(vec4f(0.0), runRd, fixedAxis)),
                      ),
                    );
                    // r >= dot(bnb, pre) + |invT| and r >= sigma |pre| - |invT|.
                    let rDir = m.p1.x +
                      dot(select(fanDir, m.bnb * runPre, fixedAxis), vec4f(1.0));
                    let rSig = m.p1.y * sqrt(
                      dot(select(fanSq, runPre * runPre, fixedAxis), vec4f(1.0)),
                    ) - m.p1.x;
                    let rLow = max(rDir, rSig);
                    // Past the kept set (escaped, or outside the ball with
                    // a key the full frontier refuses), a child only folds
                    // its certificate.
                    let leavesKept = rLow > levelEscape || (
                      keptCount == ${w}u && rLow > levelR &&
                      pScale * (rLow - levelR) >= fnWorstKey
                    );
                    if (
                      (runFloor > 0.0 && runFloor >= best) ||
                      (leavesKept && runScale * (rLow - levelR) >= best)
                    ) {
                      skipRun = true;
                      break;
                    }
                  }
                  if (skipRun) {
                    b += runSize - 1u;
                    continue;
                  }
                }
              }
`;
  const fold4DescentFnText = (
    w: number,
    slabExt: boolean,
    lens: boolean,
  ): string => /* wgsl */ `fn surfaceDE(${core4Params(
    "pIn",
    slabExt,
    lens,
  )}, cutoff: f32, li: u32) -> f32 {
  // The width-${w} frontier, in FUNCTION-SCOPE PRIVATE arrays: this core
  // emits no workgroup-shared variant, so sharedFrontier is inert and
  // li — kept for signature parity with every other core — indexes
  // nothing.
  var fcQ: array<vec4f, ${w}>;
${
  slabExt
    ? `  var fcExt: array<vec4f, ${w}>;
`
    : ``
}  var fcScale: array<f32, ${w}>;
  var fcFloor: array<f32, ${w}>;
  var fcR: array<f32, ${w}>;
${
  chaos
    ? `  var fcState: array<u32, ${w}>;
`
    : ""
}
  var fnKey: array<f32, ${w}>;
  var fnQ: array<vec4f, ${w}>;
${
  slabExt
    ? `  var fnExt: array<vec4f, ${w}>;
`
    : ``
}  var fnScale: array<f32, ${w}>;
  var fnFloor: array<f32, ${w}>;
  var fnR: array<f32, ${w}>;
  var fnCert: array<f32, ${w}>;
${
  chaos
    ? `  var fnState: array<u32, ${w}>;
`
    : ""
}
${lift4Text(
  "pIn",
  slabExt
    ? `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue (a fold-BASE system may still carry an affine final; a fold
  // FINAL routes through the lens wrapper, which owns this lift).
  // The slab query's half-extent is the rotor's w column times
  // sliceHalfW, and the lens moves it by its LINEAR part alone.
`
    : `  // View -> attractor frame (the 4D GLSL's uInvRotor line): a rotation
  // is an isometry, so distances, steps and gradients survive the lift
  // unchanged; then the affine final lens, exactly as the oracle's
  // prologue (a fold-BASE system may still carry an affine final; a fold
  // FINAL routes through the lens wrapper, which owns this lift).
  // Under slabExt=false (the register-pressure probe): no half-extent
  // register — q is a point, not a segment.
`,
  slabExt,
  lens,
)}  let R = params.boundingRadius;
${
  slabExt
    ? `  let startR = segmentRadius4(q, ext);
`
    : `  let startR = length(q);
`
}  let sphereBound = startR - R;
  var best = 1e30;
  var bailBelow = -1e30;
  if (cutoff > 0.0 && sphereBound * params.final4SigmaMin < cutoff) {
    bailBelow = cutoff;
  }
  var chainCount = 1u;
  fcQ[0] = q;
${
  slabExt
    ? `  fcExt[0] = ext;
`
    : ``
}  fcScale[0] = 1.0;
  fcFloor[0] = 0.0;
  fcR[0] = startR;
${chaos ? "  fcState[0] = CHAOS_WILDCARD;\n" : ""}
  // NO cone-footprint depth cap in this core — the 4D oracle takes
  // none (packSurface4GpuParams throws on a nonzero footprint), so the
  // loop runs plain params.maxDepth.
${condensationShapes ? "  // Set when the finite band's last level ends the loop (the band's\n  // own no-phantom rule — see lastLevel below).\n  var bandEnded = false;\n" : ""}  for (var depth = 0u; depth < params.maxDepth; depth++) {
    if (chainCount == 0u) {
      break;
    }${
      condensationShapes
        ? `
    for (var rootC = 0u; rootC < chainCount; rootC++) {
      best = min(best, condensationTerm(fcQ[rootC], fcScale[rootC], depth${chaos ? ", fcState[rootC]" : ""}));
    }
    if (best <= sphereBound || best * params.final4SigmaMin < bailBelow) {
      return max(best, sphereBound) * params.final4SigmaMin;
    }
    let futureCondensation = condensationHasFuture(depth + 1u);
    // THE BAND'S LAST LEVEL (the affine core's rule, one dimension up of
    // the 3D fold core's): no descendant of this level's children can hold
    // an enabled C0, and each child's own C0 folded as it was generated
    // below. Every other term this level could fold — the candidate's ball
    // certificate, the mid branch's shell bound, an evicted chain's drop
    // floor, the depth-cap terminal — speaks for the PLAIN attractor,
    // which drew a finite band's phantom attractor surfaces. They are
    // gated, the frontier swap still runs, and the loop ends with this
    // level.
    let lastLevel = params.mapCount > 0u && !futureCondensation;`
        : ""
    }
    var keptCount = 0u;
    var fnWorstKey = -1e30;
    var fnWorstIdx = 0u;
    for (var c = 0u; c < chainCount; c++) {
      let pScale = fcScale[c];
      let pFloor = fcFloor[c];
${chaos ? "      let pState = fcState[c];\n" : ""}
      var sQ = fcQ[c];
${
  slabExt
    ? `      var sExt = fcExt[c];
`
    : ``
}      for (var k = 0u; k < params.symOrder; k++) {
        if (k > 0u) {
          sQ = stepSector4(sQ);
${
  slabExt
    ? `          if (segment) {
            sExt = stepSector4(sExt);
          }
`
    : ``
}        }
        for (var j = 0u; j < params.mapCount; j++) {
${rootHiddenGate("          ")}${
    chaos
      ? `          if (!chaosAllows(j, pState)) {
            continue;
          }
`
      : ""
  }
          let m = maps[j];
          let kind = u32(m.p0.w);
          // Fold-branch fans ONE DIMENSION UP (foldBranchCount4): the
          // boxfold folds four axes (3^4 = 81), the spherefold stays
          // radial (3), the mandelbox chains them (3 * 81 = 243).
          var branchCount = 1u;
          if (kind == 1u) {
            branchCount = 81u;
          } else if (kind == 2u) {
            branchCount = 3u;
          } else if (kind == 3u) {
            branchCount = 243u;
          }
          let mapSigma = m.p0.x;
          let absW = m.p0.z / mapSigma;
          let fr = foldRadiiOf(m.fold);
          var u = vec4f(0.0);
${
  slabExt
    ? `          var eu = vec4f(0.0);
`
    : ``
}          var ru = 0.0;
          var pre0 = vec4f(0.0);
          var pre1 = vec4f(0.0);
          var pre2 = vec4f(0.0);
          var dUp = vec4f(0.0);
          var dDn = vec4f(0.0);
          var v = vec4f(0.0);
          var sfSigma = 1.0;
          var sfRd = 0.0;
          if (kind != 0u) {
            u = mapUnpost4(m, sQ) * m.p0.y;
${
  slabExt
    ? `            // u-space is a SCALAR multiple of world space, so the
            // half-extent scales with the point and stays a segment.
            if (segment) {
              // u-space is a SCALAR multiple of world space, so the
              // half-extent scales with the point and stays a segment — and
              // it rides the UN-POSTED extent (the post-inverse's linear
              // part), the hit-info body's rule above.
              eu = mapUnpostLinear4(m, sExt) * m.p0.y;
            }
`
    : ``
}            if (kind == 1u) {
              pre0 = u;
              pre1 = fr.wall2 - u;
              pre2 = -fr.wall2 - u;
              dUp = max(u - fr.wall, vec4f(0.0));
              dDn = max(-fr.wall - u, vec4f(0.0));
${
  slabExt
    ? `              // REGION DISTANCES UNDER A SEGMENT (the slab through
              // the 4D fold branches):
              // each per-axis distance is 1-Lipschitz in its own axis,
              // so relaxing it by |e_a| bounds the whole segment from
              // below, and the cell distance composes those bounds
              // independently. Relaxing HERE — before any selector reads
              // them — also covers the in-box selector's max(dUp, dDn),
              // since relaxation is monotone. Only BOXFOLD branches ever
              // transport a segment (slabExact4), so the mandelbox
              // refresh below needs no counterpart.
              if (segment) {
                let ae = abs(eu);
                dUp = max(dUp - ae, vec4f(0.0));
                dDn = max(dDn - ae, vec4f(0.0));
              }
`
    : ``
}            } else {
              ru = length(u);
            }
          }
${slabCover ? fold4GroupSkipVars : ""}          for (var b = 0u; b < branchCount; b++) {
            var img: vec4f;
${
  slabExt
    ? `            // Zeroed per BRANCH where the oracle keeps one module
            // scratch vector across them: the two differ only for a
            // spherefold/mandelbox branch under a segment query, and
            // slabExact4 refuses that system outright (the CPU entries
            // throw), so no reachable query separates them.
            var imgExt = vec4f(0.0);
`
    : ``
}            var branchSigma: f32;
            // The candidate's floor is knowable BEFORE the child
            // transform (branch-and-bound stage 1), so the floor-vs-best prune
            // runs first and only surviving branches pay the inverse
            // application — the oracle's exact order. Stage 2 is
            // deliberately not emitted (option doc).
            var candFloor = pFloor;
            if (kind == 0u) {
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              img = mapApply4(m, mapUnpost4(m, sQ));
${
  slabExt
    ? `              if (segment) {
                imgExt = mapApplyLinear4(m, mapUnpostLinear4(m, sExt));
              }
`
    : ``
}              branchSigma = mapSigma;
            } else {
              var branchRd: f32;
              if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
                // (Re)compute the spherefold branch this b enters, with
                // its distance to the branch's OUTPUT region. Every one
                // of those is a RADIAL statement, so the 3D constants
                // carry up unchanged — only ru gained a term. The
                // mandelbox's box expansion is 81 wide here, so its
                // sphere branch turns over every 81st index (3D: 27th).
                var s = b;
                if (kind == 3u) {
                  s = b / 81u;
                }
                if (s == 0u) {
                  v = u;
                  sfSigma = 1.0;
                  sfRd = max(fr.fixedR - ru, 0.0);
                } else if (s == 1u) {
                  v = fr.innerScale * u;
                  sfSigma = fr.innerSigma;
                  sfRd = max(ru - fr.outputR, 0.0);
                } else {
                  if (ru < fr.midMinR) {
                    // f32 overflow guard: fold the unit-shell bound and
                    // skip the branch + its box expansion (81 wide up
                    // here). A settled fold, so the standard exits apply.${
                      condensationShapes
                        ? ` At the band's
                    // last level the shell bound speaks for out-of-band
                    // content only (the branch produces no candidate, and
                    // one it would is at radius fR²/|u| — far outside
                    // every C0's ball), so the fold is skipped with it.`
                        : ""
                    }
                    var shellCert =
                      pScale * absW * m.fold.w * (fr.fixedR - ru);
                    shellCert = max(shellCert, pFloor);
                    if (${condensationShapes ? "!lastLevel && " : ""}shellCert < best) {
                      best = shellCert;
                      if (
                        best <= sphereBound ||
                        best * params.final4SigmaMin < bailBelow
                      ) {
                        return max(best, sphereBound) * params.final4SigmaMin;
                      }
                    }
                    if (kind == 3u) {
                      b += 80u;
                    }
                    continue;
                  }
                  let invR2 = fr.fixedR2 / (ru * ru);
                  v = u * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
                }
                if (kind == 3u) {
${
  slabExt
    ? `                  // No segment relaxation on this refresh — a mandelbox
                  // map never transports one (slabExact4).
`
    : ``
}                  pre0 = v;
                  pre1 = fr.wall2 - v;
                  pre2 = -fr.wall2 - v;
                  dUp = max(v - fr.wall, vec4f(0.0));
                  dDn = max(-fr.wall - v, vec4f(0.0));
                }
              }
${slabCover ? fold4GroupSkipText(w) : ""}              var pre: vec4f;
${
  slabExt
    ? `              var preExt = vec4f(0.0);
`
    : ``
}              if (kind == 2u) {
                pre = v;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest, FOUR digits
                // (b = selX + 3*selY + 9*selZ + 27*selW).
                var bb = b;
                if (kind == 3u) {
                  bb = b % 81u;
                }
                let selX = bb % 3u;
                let selY = (bb / 3u) % 3u;
                let selZ = (bb / 9u) % 3u;
                let selW = bb / 27u;
                pre = vec4f(
                  select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
                  select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
                  select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
                  select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),
                );
${
  slabExt
    ? `                // The branch's own derivative is diag(+-1): the in-box
                // preimage is u (+1), both folded ones are +-2 - u (-1).
                // A reflection takes a segment to a segment, so the
                // half-extent just picks up those signs.
                if (segment) {
                  preExt = vec4f(
                    select(-eu.x, eu.x, selX == 0u),
                    select(-eu.y, eu.y, selY == 0u),
                    select(-eu.z, eu.z, selZ == 0u),
                    select(-eu.w, eu.w, selW == 0u),
                  );
                }
`
    : ``
}                let dd = vec4f(
                  select(
                    select(dDn.x, dUp.x, selX == 1u),
                    max(dUp.x, dDn.x),
                    selX == 0u,
                  ),
                  select(
                    select(dDn.y, dUp.y, selY == 1u),
                    max(dUp.y, dDn.y),
                    selY == 0u,
                  ),
                  select(
                    select(dDn.z, dUp.z, selZ == 1u),
                    max(dUp.z, dDn.z),
                    selZ == 0u,
                  ),
                  select(
                    select(dDn.w, dUp.w, selW == 1u),
                    max(dUp.w, dDn.w),
                    selW == 0u,
                  ),
                );
                let boxRd = length(dd);
                if (kind == 1u) {
                  branchRd = boxRd;
                } else {
                  branchRd = max(sfRd, sfSigma * boxRd);
                }
              }
              if (branchRd > 0.0) {
                candFloor = max(
                  candFloor,
                  pScale * absW * m.fold.w * branchRd,
                );
              }
              // Floor-vs-best prune: the subtree's every fold is >= its
              // floor, which already cannot advance the min.
              if (candFloor > 0.0 && candFloor >= best) {
                continue;
              }
              img = mapApply4(m, pre);
${
  slabExt
    ? `              if (segment) {
                imgExt = mapApplyLinear4(m, preExt);
              }
`
    : ``
}              branchSigma = m.p0.z * sfSigma;
            }
${
  slabExt
    ? `            let r = segmentRadius4(img, imgExt);
`
    : `            let r = length(img);
`
}            let childScale = pScale * branchSigma;
${chaos ? "            let childState = chaosChildState(depth, j);\n" : ""}
${
  condensationShapes
    ? `            best = min(best, condensationTerm(img, childScale, depth + 1u${chaos ? ", childState" : ""}));
`
    : ""
}            var key = pScale * (r - R);
            if (candFloor > 0.0 && candFloor > key) {
              key = candFloor;
            }
            ${
              condensationShapes
                ? `            // The candidate's ball certificate — the affine core's
            // last-level rule: at the band's last level it would bound the
            // plain attractor, so it folds nothing (the escape fold below
            // and the out-of-sphere eviction fold become no-ops).
            var cert = select(childScale * (r - R), 1e30, lastLevel);`
                : "var cert = childScale * (r - R);"
            }
            if (candFloor > 0.0 && candFloor > cert) {
              cert = candFloor;
            }
            // Past the escape radius deeper refinement cannot improve
            // the min: fold the (floor-raised) certificate plain.
            if (r > params.escapeRadius) {
              if (cert < best) {
                best = cert;
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }
              continue;
            }
            // Frontier insertion: unsorted storage, worst-slot replace,
            // ties evicting the newcomer (the oracle's structure, term
            // for term). Whatever leaves the kept set folds plain:
            // escaped tuples their (floor-raised) certificate, in-sphere
            // tuples their floor — the drop-fold rule.
            var evR = 0.0;
${
  condensationShapes
    ? `            var evScale = 0.0;
            var evQ = vec4f(0.0);
${chaos ? "            var evState = CHAOS_WILDCARD;\n" : ""}`
    : ""
}            var evCert = 0.0;
            var evFloor = 0.0;
            var evHas = false;
            if (keptCount == ${w}u && key >= fnWorstKey) {
              evR = r;
${
  condensationShapes
    ? `              evScale = childScale;
              evQ = img;
${chaos ? "              evState = childState;\n" : ""}`
    : ""
}              evCert = cert;
              evFloor = candFloor;
              evHas = true;
            } else {
              var slot = keptCount;
              if (keptCount == ${w}u) {
                slot = fnWorstIdx;
                evR = fnR[slot];
${
  condensationShapes
    ? `                evScale = fnScale[slot];
                evQ = fnQ[slot];
${chaos ? "                evState = fnState[slot];\n" : ""}`
    : ""
}                evCert = fnCert[slot];
                evFloor = fnFloor[slot];
                evHas = true;
              } else {
                keptCount++;
              }
              fnKey[slot] = key;
              fnQ[slot] = img;
${
  slabExt
    ? `              fnExt[slot] = imgExt;
`
    : ``
}              fnScale[slot] = childScale;
              fnFloor[slot] = candFloor;
              fnR[slot] = r;
              fnCert[slot] = cert;
${chaos ? "              fnState[slot] = childState;\n" : ""}
              // Recompute the worst kept key once the frontier is full
              // — a fixed-bound scan of reads, first max wins.
              if (keptCount == ${w}u) {
                fnWorstKey = -1e30;
                fnWorstIdx = 0u;
                for (var s2 = 0u; s2 < ${w}u; s2++) {
                  if (fnKey[s2] > fnWorstKey) {
                    fnWorstKey = fnKey[s2];
                    fnWorstIdx = s2;
                  }
                }
              }
            }
            if (evHas) {
              if (evR > R) {
                if (evCert < best) {
                  best = evCert;
                  if (
                    best <= sphereBound ||
                    best * params.final4SigmaMin < bailBelow
                  ) {
                    return max(best, sphereBound) * params.final4SigmaMin;
                  }
                }
              }${
                condensationShapes
                  ? ` else if (futureCondensation && !condensationBandOpenAtNextDepth(depth)) {
                // The evicted in-ball terminal, gated like the affine
                // cores (the evicted-subtree terminal gate, which this
                // core had missed):
                // once the band is open at the candidate's own level its
                // C0 term has already been folded and the enclosure ball
                // must not double as a hit. One level short of the band's
                // opening the stamp expansion folds the first enabled
                // stamps' real terms instead.
                if (condensationBandOpenAtNextDepth(depth + 1u)) {
                  best = condensationExpandStamps(evQ, evScale, depth, ${chaos ? "evState" : "0u"}, evFloor, best);
                } else {
                  best = min(best, evScale * (evR - R));
                }
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }`
                  : ""
              } else if (${
                condensationShapes
                  ? `!lastLevel && evFloor > 0.0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term (the 3D fold core's rule).
                best = evFloor;`
                  : "evFloor > 0.0 && evFloor < best) {\n                best = evFloor;"
              }
                if (
                  best <= sphereBound ||
                  best * params.final4SigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * params.final4SigmaMin;
                }
              }
            }
          }
        }
      }
    }
${
  slabExt
    ? `    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, half-extent, scale, floor and
    // radius).
`
    : `    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, scale, floor and radius).
`
}    for (var i2 = 0u; i2 < keptCount; i2++) {
      fcQ[i2] = fnQ[i2];
${
  slabExt
    ? `      fcExt[i2] = fnExt[i2];
`
    : ``
}      fcScale[i2] = fnScale[i2];
      fcFloor[i2] = fnFloor[i2];
      fcR[i2] = fnR[i2];
${chaos ? "      fcState[i2] = fnState[i2];\n" : ""}
    }
    chainCount = keptCount;
${
  condensationShapes
    ? `    // THE BAND ENDS HERE (the 3D fold core's break, one dimension up):
    // every level below this one holds out-of-band content only, so the
    // kept frontier would never reach a term the band displays.
    if (lastLevel) {
      bandEnded = true;
      break;
    }
`
    : ""
}  }
  // Floor-raised KIFS terminals for every chain alive at the depth cap.
  for (var cc = 0u; cc < chainCount; cc++) {
${
  condensationShapes
    ? `    best = min(
      best,
      condensationTerm(fcQ[cc], fcScale[cc], params.maxDepth${chaos ? ", fcState[cc]" : ""}),
    );
`
    : ""
}${
    condensationShapes
      ? `
    // A band that ENDED the descent leaves nothing below its chains (the
    // 3D fold core's rule, one dimension up): the ball terminal folds only
    // at a real depth cap.
    if (!bandEnded) {\n      `
      : "    "
  }var terminal = fcScale[cc] * (fcR[cc] - R);
    let tFloor = fcFloor[cc];
    if (tFloor > 0.0 && tFloor > terminal) {
      terminal = tFloor;
    }
    best = min(best, terminal);${condensationShapes ? "\n    }" : ""}
  }
  return max(best, sphereBound) * params.final4SigmaMin;
}`;

  // The fold4 probe (the width-1 probe's discipline in 4D): the SAME body text at
  // the probe width under a second name. Both instantiations keep their
  // frontier in function-scope arrays — distinct scopes, so unlike 3D
  // there is nothing to rename but the declaration itself.
  const renameToProbe4 = (text: string): string =>
    text.replace("fn surfaceDE(", "fn surfaceDEProbe(");
  const probe4DeFns =
    probeWidth === null || core !== "fold4"
      ? ""
      : `

// The CHEAP descent for the shading probe taps — normal,
// shadow and AO light a hit the full-width march already certified, so
// they ride a width-${probeWidth} frontier (width 1 = the greedy
// descent). Same body as surfaceDE, renamed.
${renameToProbe4(fold4DescentFnText(probeWidth, bodySlabExt, core4ExternalLift))}`;

  // The ESCAPE core: escape-de.ts's estimateEscapeDistance —
  // the forward fold orbit with the Buddhi/Rrrola scalar derivative,
  // DE = |v| / dr — in the SURFACE_ESCAPE GLSL arm's f32 formulation
  // (surface-material.ts, the variant this core replaces on the compute
  // route). No descent, no frontier, no prunes: the loop is fixed-cost,
  // so `cutoff` is accepted for signature parity and ignored (every
  // return IS the cutoff-0 result, trivially the cutoff contract) and
  // `li` never indexes anything (the affine ladder's precedent). Plain
  // params.maxDepth — the orbit's iteration budget; no footprint cap,
  // like the GLSL arm.
  //
  // THE CHAIN: the orbit CYCLES through `params.mapCount` links
  // read from the maps storage binding — slot `i mod n`, Mandelbulber2's
  // `seq->GetSequence(i)`, with `+ q` and the bailout test after EACH link
  // (chaining them fattens the set to 37.1% of the bailout ball at six
  // links against cycling's 0.2%, which is the Mandelbrot form's "the
  // object WAS its own bounding sphere" returning). A PASS is one full
  // cycle, so the loop runs `maxDepth * n` single-link steps and `maxDepth`
  // keeps meaning "how many times is each link applied" — the preview
  // clamp's contract at any chain length. Every link contributes its own
  // factor to the ONE shared `dr`, whose `+ 1` (the per-link offset's own
  // derivative) floors it once per link.
  const escapeDescentText = /* wgsl */ `${bulbPow8Text}
// The link's own POST-AFFINE, read FORWARD off the post lanes (the escape
// packer stores the FORWARD post rows + translation there — each packer
// transfers its own oracle's numbers). Identity/zero when absent.
fn linkPostForward(L: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(L.postI0.xyz, x) + L.postI0.w,
    dot(L.postI1.xyz, x) + L.postI1.w,
    dot(L.postI2.xyz, x) + L.postI2.w,
  );
}

// escape-de.ts's foldQueryIntoSector — the kaleidoscope as a
// QUERY-SPACE wedge fold applied ONCE before the orbit, never as an orbit
// operation (the escape set of v <- F(v) + p inherits a rotation only
// where F commutes with it). DIHEDRAL, and forced rather than chosen: the
// chaos game's cyclic fold jumps across sector seams, and a discontinuous
// map has no Lipschitz bound, so the estimate would certify empty balls
// through the seam. g is 1-Lipschitz and an isometry per sector, so the
// marching ball does not move and dr needs no new term. symOrder <= 1
// returns the point untouched — what keeps an unsymmetrised document
// bit-identical to the pre-chain kernel's. Plane codes are SYM_PLANE_CODE's
// (0 = yz, 1 = xz, 2 = xy), axes the oracle's own ia/ib.
fn foldQuerySector(p: vec3f) -> vec3f {
  if (params.symOrder <= 1u) {
    return p;
  }
  let a = select(p.x, p.y, params.symPlane == 0u);
  let b = select(p.z, p.y, params.symPlane == 2u);
  let sector = 6.283185307179586 / f32(params.symOrder);
  // Rotate BACK by the nearest whole sector, then mirror across the first
  // axis: the reflection group's fundamental-domain retraction. A tie
  // exactly on a boundary is consistent either way it rounds (the two
  // roundings differ by a reflection the mirror undoes).
  let turn = round(atan2(b, a) / sector) * sector;
  let c = cos(turn);
  let s = sin(turn);
  let fa = a * c + b * s;
  let fb = abs(b * c - a * s);
  if (params.symPlane == 0u) {
    return vec3f(p.x, fa, fb);
  }
  if (params.symPlane == 1u) {
    return vec3f(fa, p.y, fb);
  }
  return vec3f(fa, fb, p.z);
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q = foldQuerySector(pIn);
  var v = q;
  var dr = 1.0;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;${trapGeometryDecl}
  // The CHAIN TWIST's per-eval anchor — R·q + twistB — hoisted out of the
  // loop so a step pays one mat-vec and one add, the CPU oracle's own
  // factoring (escape-de.ts's CHAIN TWIST paragraph; the bench twin
  // mirrors this hoist). Flag 0 keeps it zero and the step untwisted.
  var twistAnchor = vec3f(0.0);
  if (params.escParams.x != 0.0) {
    twistAnchor = vec3f(
      dot(params.escM0, q) + params.escT0,
      dot(params.escM1, q) + params.escT1,
      dot(params.escM2, q) + params.escT2,
    );
  }
  for (var i = 0u; i < steps; i++) {
    // The ORBIT BAILOUT, not the marching ball: the set is defined by the
    // orbit staying inside ESCAPE_TIME_RADIUS, while boundingRadius is
    // the QUERY-space ball the tracer enters/exits against — grown by the
    // chain twist's offset length, so it cannot double as this test.
    // escape-de.ts's MARCHING BALL paragraph carries the argument.
    if (r > params.escapeRadius) {
      break;
    }
    // The chain's cycle: link i mod n, which is the single map itself at
    // n = 1. GpuMap rows carry the FORWARD affine here (M row j in
    // r{j}.xyz, t.{xyz} in the .w lanes) and p0 is the GLSL uEscParams
    // quartet (foldKind, w, derivGrowth, 0).
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec3f(
      dot(L.r0.xyz, v) + L.r0.w,
      dot(L.r1.xyz, v) + L.r1.w,
      dot(L.r2.xyz, v) + L.r2.w,
    );
    var localL = 1.0;
    // The FOLD family, GUARDED. The two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so a power kind has to
    // be kept out of them rather than added beside them — kind 4u
    // satisfies both \`!= 2u\` and \`!= 1u\` and would silently run both
    // folds. That hazard is this module's own doc's reason for making the
    // Mandelbulb a sixth CORE rather than a fourth kind; the guard is what
    // makes a fourth and fifth kind safe on the chain core.
    if (kind < 4u) {
      if (kind != 2u) {
        // The box fold (boxfold + mandelbox): per-axis reflections,
        // local factor 1.
        // The link's own AUTHORED box wall — escape-de.ts's foldAxis(t, wall).
        y = clamp(y, vec3f(-L.fold.z), vec3f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // The sphere fold (spherefold + mandelbox): variations.ts's
        // sphereFoldFactor, which IS the local conformal factor.
        // ...and its own sphere shell, SQUARED on the wire exactly as
        // EscapeLink keeps it: fR2 / clamp(r2, mR2, fR2).
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
        localL = f;
      }
    } else if (kind == 4u) {
      // The triplex 8th power. 8*r^7 is its radial/polar stretch —
      // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
      // stretch by up to 8x at the poles, the same class of slack the
      // folds contribute.
      let r2y = dot(y, y);
      localL = ${BULB_POWER}.0 * (r2y * r2y * r2y * sqrt(r2y));
      y = bulbPow8(y, r2y);
    } else {
      // The quaternion square on span{1, i, j}, closed there because the
      // \`v x v\` term drops. Its 2*|y| is EXACT rather than a bound
      // (quaternion norms multiply) — qjulia-de.ts's certified factor,
      // and the one certified term in the chain's product.
      localL = 2.0 * length(y);
      y = vec3f(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
    }
    // The Mandelbrot form's offset — the QUERY POINT (folded before the
    // orbit), not the document's t (which stays the pre-fold offset
    // inside y above). The link's own POST-AFFINE, forward, before it.
    // The CHAIN TWIST wraps the whole sum — v <- R(f(v) + q + off) — as
    // R·f + (R·q + twistB): one mat-vec on the link's own output plus the
    // hoisted anchor, the CPU oracle's factoring. Untwisted sessions pack
    // flag 0 and run the original line verbatim.
    let f = linkPostForward(L, L.p0.y * y);
    if (params.escParams.x != 0.0) {
      v = vec3f(
        dot(params.escM0, f),
        dot(params.escM1, f),
        dot(params.escM2, f),
      ) + twistAnchor;
    } else {
      v = f + q;
    }
    dr = L.p0.z * localL * dr + 1.0;
    r = length(v);${trapGeometryStep("v", "i")}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The Bottcher/Green's form for a chain that escapes
  // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph),
  // selected by the chain-level flag on escParams.w. \`ln r\` goes
  // NEGATIVE below r = 1, which a converging orbit reaches, and a
  // negative estimate would march the tracer BACKWARDS — returning 0
  // there is the inside signal and is safe in the direction a sphere
  // tracer needs. The bulb core takes the identical exit.
${
  shapeTrapGeometry
    ? `  var escapeDistance = r / dr;
  if (params.escParams.w != 0.0) {
    if (r <= 1.0) {
      escapeDistance = 0.0;
    } else {
      escapeDistance = 0.5 * r * log(r) / dr;
    }
  }
  return min(escapeDistance, trapDistance);`
    : `  if (params.escParams.w == 0.0) {
    return r / dr;
  }
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;`
}
}`;

  // The ESCAPE4 core: escape-de-4d.ts's
  // estimateEscapeDistance4 — the 3D escape body's orbit over vec4f,
  // behind the 4D cores' rotor lift. Three things fall away with the
  // dimension and nothing is added: no bulbPow8 (analyzeEscapeSystem4
  // refuses a triplex power — it has no fourth component), no slab (a
  // forward orbit cannot thread a segment, and the packer pins
  // sliceHalfW to 0), and no lens (an escape chain has no final
  // transform). The two axis helpers exist because this core's
  // kaleidoscope picks its plane by NAME out of all six, where the
  // descents sweep a matrix and never need the axes.
  const escape4DescentText = /* wgsl */ `fn axisAt4(p: vec4f, i: u32) -> f32 {
  if (i == 0u) {
    return p.x;
  }
  if (i == 1u) {
    return p.y;
  }
  if (i == 2u) {
    return p.z;
  }
  return p.w;
}

fn setAxis4(p: vec4f, i: u32, v: f32) -> vec4f {
  var q = p;
  if (i == 0u) {
    q.x = v;
  } else if (i == 1u) {
    q.y = v;
  } else if (i == 2u) {
    q.z = v;
  } else {
    q.w = v;
  }
  return q;
}

// escape-de-4d.ts's foldQueryIntoSector4 — the 3D wedge fold generalised
// to all six coordinate planes, the two coordinates outside the plane
// riding through untouched. Still a composition of half-space folds,
// hence 1-Lipschitz and an isometry per sector, so the marching ball does
// not move. Plane codes are SYM_PLANE_CODE4's (the index into
// SYMMETRY_PLANES) and NOT the descents' SYM_PLANE_CODE, which
// deliberately collapses the w-planes onto their w-free twins.
fn foldQuerySector4(p: vec4f) -> vec4f {
  if (params.symOrder <= 1u) {
    return p;
  }
  let code = params.symPlane;
  var ia = 0u;
  var ib = 1u;
  if (code == 1u) {
    ia = 0u;
    ib = 2u;
  } else if (code == 2u) {
    ia = 1u;
    ib = 2u;
  } else if (code == 3u) {
    ia = 0u;
    ib = 3u;
  } else if (code == 4u) {
    ia = 1u;
    ib = 3u;
  } else if (code == 5u) {
    ia = 2u;
    ib = 3u;
  }
  let a = axisAt4(p, ia);
  let b = axisAt4(p, ib);
  let sector = 6.283185307179586 / f32(params.symOrder);
  // Rotate BACK by the nearest whole sector, then mirror across the
  // plane's first axis: the reflection group's fundamental-domain
  // retraction, the 3D body's own two steps.
  let turn = round(atan2(b, a) / sector) * sector;
  let c = cos(turn);
  let s = sin(turn);
  var q = setAxis4(p, ia, a * c + b * s);
  return setAxis4(q, ib, abs(b * c - a * s));
}

// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only, and this core is the
// first that is both 4D and forward. A rotation is an isometry, so the
// estimate survives the lift untouched. No half-extent register — the
// packer pins sliceHalfW to 0 for this core.
fn liftEscape4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// The link's own POST-AFFINE, read FORWARD off the post lanes (the escape
// packer stores the FORWARD post rows + translation there). Identity/zero
// when absent.
fn linkPostForward4(L: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(L.postI0, x),
    dot(L.postI1, x),
    dot(L.postI2, x),
    dot(L.postI3, x),
  ) + L.postT;
}

fn surfaceDE(${tiling ? "qIn: vec4f" : "pIn: vec3f"}, cutoff: f32, li: u32) -> f32 {
  let q = foldQuerySector4(${tiling ? "qIn" : "liftEscape4(pIn)"});
  var v = q;
  var dr = 1.0;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;${trapGeometryDecl}
  // The CHAIN TWIST's per-eval anchor — R·q + twistB over the SO(4) rows —
  // hoisted out of the loop, the 3D core's factoring (the bench twin
  // mirrors this hoist). Flag 0 keeps it zero and the step untwisted.
  var twistAnchor4 = vec4f(0.0);
  if (params.esc4Params.y != 0.0) {
    twistAnchor4 = vec4f(
      dot(params.esc4TwistR0, q) + params.esc4TwistB.x,
      dot(params.esc4TwistR1, q) + params.esc4TwistB.y,
      dot(params.esc4TwistR2, q) + params.esc4TwistB.z,
      dot(params.esc4TwistR3, q) + params.esc4TwistB.w,
    );
  }
  for (var i = 0u; i < steps; i++) {
    // The ORBIT BAILOUT, not the marching ball — the 3D core's rule
    // (escape-de.ts's MARCHING BALL paragraph): boundingRadius is the
    // query-space ball, grown by the chain twist's offset, and the set
    // is defined against ESCAPE_TIME_RADIUS.
    if (r > params.escapeRadius) {
      break;
    }
    // The chain's cycle: link i mod n. GpuMap4 rows carry the FORWARD
    // 4x4 here (row j in r{j}, the translation in t) and p0 is the
    // (kind, w, derivGrowth, 0) quartet — each divergence from the
    // descent lanes being its 3D twin's.
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec4f(dot(L.r0, v), dot(L.r1, v), dot(L.r2, v), dot(L.r3, v)) + L.t;
    var localL = 1.0;
    // The FOLD family, GUARDED exactly as in 3D: the two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so the quaternion
    // square has to be kept out of them rather than added beside them.
    // The guard reads \`kind < 4u\` and not \`kind != 5u\` on purpose —
    // it is the 3D body's line, and kind 4 (the triplex power) is
    // refused by the gate rather than unreachable by accident.
    if (kind < 4u) {
      if (kind != 2u) {
        // The box fold, now reflecting the fourth axis too — the link's
        // own AUTHORED box wall.
        y = clamp(y, vec4f(-L.fold.z), vec4f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // The sphere fold through the FULL 4-radius, its own sphere
        // shell SQUARED on the wire exactly as EscapeLink4 keeps it.
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
        localL = f;
      }
    } else {
      // The FULL quaternion square — variations4.ts's qsquare, whose 4D
      // form is the DEFINITION and whose 3D form is the restriction. Its
      // 2*|y| stays EXACT rather than a bound: quaternion norms multiply
      // on the whole algebra, not merely on span{1, i, j}.
      localL = 2.0 * length(y);
      y = vec4f(
        y.x * y.x - y.y * y.y - y.z * y.z - y.w * y.w,
        2.0 * y.x * y.y,
        2.0 * y.x * y.z,
        2.0 * y.x * y.w,
      );
    }
    // The Mandelbrot form's offset — the QUERY POINT, folded and lifted.
    // The link's own POST-AFFINE, forward, before the +q offset. The
    // CHAIN TWIST wraps the whole sum — v <- R(f(v) + q + off) — as
    // R·f + (R·q + twistB), the 3D core's factoring. Flag 0 runs the
    // original line verbatim.
    let f = linkPostForward4(L, L.p0.y * y);
    if (params.esc4Params.y != 0.0) {
      v = vec4f(
        dot(params.esc4TwistR0, f),
        dot(params.esc4TwistR1, f),
        dot(params.esc4TwistR2, f),
        dot(params.esc4TwistR3, f),
      ) + twistAnchor4;
    } else {
      v = f + q;
    }
    dr = L.p0.z * localL * dr + 1.0;
    r = length(v);${trapGeometryStep("v.xyz", "i")}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The chain-level estimate form, on this core's own variant
  // slot: 0 linear, 1 the Bottcher/Green's form. \`ln r\` goes NEGATIVE
  // below r = 1, which a converging orbit reaches, and a negative
  // estimate would march the tracer BACKWARDS — 0 there is the inside
  // signal and is safe in the direction a sphere tracer needs.
${
  shapeTrapGeometry
    ? `  var escapeDistance = r / dr;
  if (params.esc4Params.x != 0.0) {
    if (r <= 1.0) {
      escapeDistance = 0.0;
    } else {
      escapeDistance = 0.5 * r * log(r) / dr;
    }
  }
  return min(escapeDistance, trapDistance);`
    : `  if (params.esc4Params.x == 0.0) {
    return r / dr;
  }
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;`
}
}`;

  // The BULB core: bulb-de.ts's estimateBulbDistance — the
  // forward triplex-power orbit with the Boettcher log estimate,
  // DE = 0.5 * |y| * ln|y| / dr — in the SURFACE_BULB GLSL arm's f32
  // formulation (surface-material.ts, the variant this core replaces on
  // the compute route). Structurally the escape core: no descent, no
  // frontier, no prunes, so cutoff is accepted for signature parity and
  // ignored (every return IS the cutoff-0 result, trivially the cutoff
  // contract) and li never indexes anything. Plain params.maxDepth — the
  // orbit's iteration budget; no footprint cap, like the GLSL arm.
  const bulbDescentText = /* wgsl */ `${bulbPow8Text}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let sigma = params.bulbParams.x;
  let bail = params.bulbParams.y;
  // y_0 = M p + t — the point the power is applied to, and the
  // Mandelbrot form's per-iteration offset in y space. Under a twist this
  // stays the SEED; the per-step affine below swaps to the twist's own
  // pair.
  let c = vec3f(
    dot(params.bulbM0, pIn) + params.bulbT0,
    dot(params.bulbM1, pIn) + params.bulbT1,
    dot(params.bulbM2, pIn) + params.bulbT2,
  );
  // The CHAIN TWIST's per-step affine: (M, y_0) untwisted;
  // (m' = M·R, m'·p + c0) twisted — the final-transform lanes repurposed
  // (bulb-de.ts's CHAIN TWIST wire paragraph; the gate refuses a final
  // transform, so the lanes are dead for this core, and the flag lane is
  // one the packer leaves zero when absent). Absent, both selects read
  // the shipped values and the loop is byte-identical.
  var stepM0 = params.bulbM0;
  var stepM1 = params.bulbM1;
  var stepM2 = params.bulbM2;
  var stepC = c;
  if (params.bulbParams.z != 0.0) {
    stepM0 = params.finalM0;
    stepM1 = params.finalM1;
    stepM2 = params.finalM2;
    stepC = vec3f(
      dot(params.finalM0, pIn) + params.finalT0,
      dot(params.finalM1, pIn) + params.finalT1,
      dot(params.finalM2, pIn) + params.finalT2,
    );
  }
  var y = c;
  // dr bounds |d y_n / d p|, so it starts at |M| rather than 1.
  var dr = sigma;
  var r2 = dot(y, y);
  var r = sqrt(r2);
  for (var i = 0u; i < params.maxDepth; i++) {
    if (r > bail) {
      break;
    }
    // 8*r^7 is the triplex power's radial/polar stretch, then M's
    // operator norm, then the offset's own derivative — which also
    // FLOORS dr at sigma, load-bearing wherever |y| < 1 (bulb-de.ts).
    dr = ${BULB_POWER}.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
    let v = bulbPow8(y, r2);
    y = vec3f(dot(stepM0, v), dot(stepM1, v), dot(stepM2, v)) + stepC;
    r2 = dot(y, y);
    r = sqrt(r2);
  }
  // ln|y| goes NEGATIVE below |y| = 1, which a converging orbit reaches,
  // and a negative estimate marches the tracer BACKWARDS. Returning 0
  // there is the inside signal and is safe in the direction a sphere
  // tracer needs (bulb-de.ts's closing comment).
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;
}`;

  // The MENGER cores: menger-de.ts / menger-de-4d.ts's carve chain —
  // the twisted mod-Menger sponge's single-chain estimator, the
  // SURFACE_MENGER GLSL arm's f32 formulation (surface-material.ts, the
  // fallback this core replaces on the compute route). Structurally the
  // bulb core: no descent, no frontier, no orbit, so cutoff is accepted
  // for signature parity and ignored (every return IS the cutoff-0
  // result, trivially the cutoff contract) and li never indexes
  // anything. Plain params.maxDepth — the LEVEL budget; no footprint
  // cap, like the GLSL arm. NOT a forward orbit and NOT chaotic: the
  // carve is an isometry per level over a bounded chain, so no
  // ensemble/ring/flip classifier exists for its leg — the descent
  // legs' fail=0 gate pins it (the bench's M9/M10).
  const mengerDescentText = /* wgsl */ `
// GLSL mod(x, 2): x - 2*floor(x/2) — the sawtooth cell fold's
// coordinate, duplicated from menger-de.ts under the twin-file
// convention (the estimator is the text the mirrors are written
// against).
fn mengerSawtooth(x: f32) -> f32 {
  return x - 2.0 * floor(x / 2.0);
}

// sdBox(p, 1) — the construction's own box, read UNTWISTED: the twist
// applies between levels, exactly as KentaYoshii/Raymarcher's loop does
// (menger-de.ts's THE ESTIMATE paragraph).
fn mengerBoxDistance(p: vec3f) -> f32 {
  let q3 = abs(p) - vec3f(1.0);
  let m = max(q3, vec3f(0.0));
  return length(m) + min(max(q3.x, max(q3.y, q3.z)), 0.0);
}

// menger-de.ts's runMengerChain, statement for statement: the box, then
// per level q <- R q + b (the twist, an isometry of R3 — which is what
// makes the running max a true lower bound at every twist), the
// sawtooth cell fold, s *= 3, the middle-third indicators, and
// (median(r) - 1)/s — the level's carve. The twist flag skips the
// identity mat-vec value-exactly (the packer's trivialTwist lane —
// 1.0*q + 0.0*other + 0.0 is q exactly, so both arms of the branch
// agree with the CPU's unconditional application).
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  var d = mengerBoxDistance(pIn);
  var qx = pIn.x;
  var qy = pIn.y;
  var qz = pIn.z;
  var s = 1.0;
  let twist = params.menParams.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec3f(qx, qy, qz);
      qx = dot(params.menM0, t) + params.menT0;
      qy = dot(params.menM1, t) + params.menT1;
      qz = dot(params.menM2, t) + params.menT2;
    }
    let ax = mengerSawtooth(qx * s) - 1.0;
    let ay = mengerSawtooth(qy * s) - 1.0;
    let az = mengerSawtooth(qz * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    // The level's carve term: (median(r) - 1)/s — the min of the three
    // pair-maxima, the field's form, kept rather than a sort because
    // the CPU oracle writes exactly this expression.
    let da = max(rx, ry);
    let db = max(ry, rz);
    let dc = max(rz, rx);
    let c = (min(da, min(db, dc)) - 1.0) / s;
    if (c > d) {
      d = c;
    }
  }
  return d;
}`;

  // The MENGER4 core: the carve chain one dimension up
  // (menger-de-4d.ts's runMengerChain4) behind the 4D cores' view lift —
  // the estimator the (absent, by decision) 4D GLSL fallback would
  // march. The one genuinely new part is the FOURTH carve axis, whose
  // term is the max over the six coordinate pairs of the pair's MIN —
  // "at least two of four coordinates in middle thirds", the 3D
  // median's mirror image (there three axes make both forms the
  // median; here only max-of-mins reads the right order statistic).
  const menger4DescentText = /* wgsl */ `
// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only (liftEscape4's own
// reasoning). A rotation is an isometry, so the estimate survives the
// lift untouched. No half-extent register — the packer pins sliceHalfW
// to 0 for this core (the carve estimator has no segment cover).
fn liftMenger4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// GLSL mod(x, 2) — the 3D menger core's sawtooth, one dimension up
// (the twin-file convention: the vector arithmetic is duplicated, the
// constants are not).
fn mengerSawtooth4(x: f32) -> f32 {
  return x - 2.0 * floor(x / 2.0);
}

// sdBox(p, 1) in R4 — the construction's own box.
fn mengerBoxDistance4(p: vec4f) -> f32 {
  let q4 = abs(p) - vec4f(1.0);
  let m = max(q4, vec4f(0.0));
  return length(m) + min(max(max(q4.x, q4.y), max(q4.z, q4.w)), 0.0);
}

// menger-de-4d.ts's runMengerChain4, statement for statement — the 3D
// body's loop with the fourth axis carried through the twist, the
// sawtooth and the indicators, and the 4D carve term's max-of-mins.
// The twist flag skips the identity mat-vec value-exactly (the packer's
// trivialTwist lane).
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let p4 = liftMenger4(pIn);
  var d = mengerBoxDistance4(p4);
  var qx = p4.x;
  var qy = p4.y;
  var qz = p4.z;
  var qw = p4.w;
  var s = 1.0;
  let twist = params.men4Params.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec4f(qx, qy, qz, qw);
      qx = dot(params.men4TwistR0, t) + params.men4TwistB.x;
      qy = dot(params.men4TwistR1, t) + params.men4TwistB.y;
      qz = dot(params.men4TwistR2, t) + params.men4TwistB.z;
      qw = dot(params.men4TwistR3, t) + params.men4TwistB.w;
    }
    let ax = mengerSawtooth4(qx * s) - 1.0;
    let ay = mengerSawtooth4(qy * s) - 1.0;
    let az = mengerSawtooth4(qz * s) - 1.0;
    let aw = mengerSawtooth4(qw * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let rw = abs(1.0 - 3.0 * abs(aw));
    // The level's carve term in R4: (second-largest(r) - 1)/s — the
    // max over the six coordinate pairs of the pair's MIN, the pair of
    // the two largest values' min being the second-largest.
    let c =
      (max(
        min(rx, ry),
        max(
          min(rx, rz),
          max(
            min(rx, rw),
            max(min(ry, rz), max(min(ry, rw), min(rz, rw))),
          ),
        ),
      ) -
        1.0) /
      s;
    if (c > d) {
      d = c;
    }
  }
  return d;
}`;

  // The SPHAIRA cores: sphairahedron-de.ts / -4d.ts's IIS fold +
  // accumulated-Jacobian estimate — the pass-restart face scan over the
  // construction's tables (binding 1, `sphTable`), the SURFACE_SPHAIRA
  // GLSL arm's f32 formulation (surface-material.ts, the fallback this
  // core replaces on the compute route). Structurally the menger core:
  // no descent, no frontier, no orbit — cutoff is accepted for signature
  // parity and ignored (every return IS the cutoff-0 result, trivially
  // the cutoff contract; the CPU states NO cutoff deliberately — λ is
  // not monotone — and the mirrors honor that), and `li` never indexes
  // anything. The pass cap and the fudge are MODULE CONSTANTS, baked —
  // the cap is a numerical guard never an object parameter (clamping
  // passes would make far queries decision-unreliable), the fudge the
  // measured damping (the step scale packs 1; the fudge IS the
  // damping). NOT a chaotic orbit and bounded work by the cap: no
  // ensemble/ring/flip classifier runs on the legs — they gate fail=0
  // like the carve's, per the bench's S-legs.
  const sphairaDescentText = /* wgsl */ `
// The fold result: the folded point, the accumulated conformal Jacobian,
// the move counters, the two outcome flags, the last-move face
// attribution and the per-pass closest-approach pair the hit-info reads
// (the rings/sheets sources). The CPU oracle's module-scope fold
// results, made a value — the hit-info re-folds with the SAME helper,
// so the attribution cannot drift between the two callers.
struct SphairaFold {
  x: vec3f,
  lambda: f32,
  moves: u32,
  inversions: u32,
  reflections: u32,
  passes: u32,
  capped: bool,
  pole: bool,
  lastFace: i32,
  minR: f32,
  minY: f32,
}

// sphairahedron-de.ts's fold3, statement for statement: per pass, scan
// the faces in the construction's order (scan order is PART of the
// algorithm once faces intersect); a face sphere holding the point on
// its REMOVED side inverts it (λ ×= R²/|p−c|²), a violated wall
// reflects it (λ unchanged); the scan CONTINUES within the pass and
// passes repeat until a clean one or the cap. A query AT a face
// sphere's centre (within the baked relative pole floor) skips the
// inversion but keeps scanning — the pole contract: the estimator
// returns 0, not a member. minR/minY track the closest radial and
// y-plane approaches over the pass ends (the hit-info's rings/sheets,
// measured from the initial point on).
fn sphairaFold3(p: vec3f) -> SphairaFold {
  var x = p;
  var lambda = 1.0;
  var moves = 0u;
  var inversions = 0u;
  var reflections = 0u;
  var passes = 0u;
  var capped = false;
  var pole = false;
  var lastFace = -1;
  var minR = length(p);
  var minY = abs(p.y);
  let fc = params.sphCounts.x;
  let poleFloor2 = ${SPHAIRAHEDRON_POLE_FLOOR * SPHAIRAHEDRON_POLE_FLOOR};
  loop {
    var moved = false;
    for (var fi = 0u; fi < fc; fi++) {
      let a = sphTable[fi * 2u];
      let b = sphTable[fi * 2u + 1u];
      if (b.y < 0.5) {
        // A sphere face: sense 1 = the solid is the INTERIOR, so the
        // removed side is OUTSIDE (d² > r²); sense 0 the other way
        // round — the CPU's onRemovedSide ternary.
        let d = x - a.xyz;
        let d2 = dot(d, d);
        let r = b.x;
        let r2 = r * r;
        let removed = select((d2 < r2), (d2 > r2), b.z > 0.5);
        if (removed) {
          if (d2 < poleFloor2 * r2) {
            pole = true;
          } else {
            let k = r2 / d2;
            x = a.xyz + k * d;
            lambda = lambda * k;
            inversions = inversions + 1u;
            moves = moves + 1u;
            moved = true;
            lastFace = i32(fi);
          }
        }
      } else {
        // A wall: reflect when violated (solid side n·p < h, so the
        // removed side is d > 0); λ unchanged.
        let dd = dot(a.xyz, x) - b.x;
        if (dd > 0.0) {
          x = x - 2.0 * dd * a.xyz;
          reflections = reflections + 1u;
          moves = moves + 1u;
          moved = true;
          lastFace = i32(fi);
        }
      }
    }
    passes = passes + 1u;
    minR = min(minR, length(x));
    minY = min(minY, abs(x.y));
    if (!moved) {
      break;
    }
    if (passes >= ${SPHAIRAHEDRON_FOLD_CAP}u) {
      capped = true;
      break;
    }
  }
  return SphairaFold(
    x,
    lambda,
    moves,
    inversions,
    reflections,
    passes,
    capped,
    pole,
    lastFace,
    minR,
    minY,
  );
}

// sphairahedron-de.ts's tileSDF3: min over pieces of the max-form
// intersections. Negative inside the union of tiles, positive outside —
// the reference's exact convention.
fn sphairaTileSDF3(x: vec3f) -> f32 {
  let fc = params.sphCounts.x;
  let tc = params.sphCounts.y;
  let pc = params.sphCounts.z;
  let termBase = fc * 2u;
  let pieceBase = termBase + tc * 2u;
  var best = 1e30;
  for (var pi = 0u; pi < pc; pi++) {
    let seg = sphTable[pieceBase + pi];
    var piece = -1e30;
    for (var t = u32(seg.x); t < u32(seg.x + seg.y); t++) {
      let a = sphTable[termBase + t * 2u];
      let b = sphTable[termBase + t * 2u + 1u];
      var v: f32;
      if (b.y < 0.5) {
        v = length(x - a.xyz) - b.x;
        if (b.z < 0.5) {
          v = -v;
        }
      } else {
        v = dot(a.xyz, x) - b.x;
        if (b.z > 0.5) {
          v = -v;
        }
      }
      piece = max(piece, v);
    }
    best = min(best, piece);
  }
  return best;
}

// The author-form estimate: tileSDF(folded)/|λ| · fudge — positive
// outside the union of tiles, negative inside, zero on the limit set.
// The POLE case returns 0, not a member (the sphere-inversion family's
// pole contract); a CAPPED fold's value is a decision-unreliable
// reading the CPU returns anyway — the legs classify, never the
// kernel.
fn sphairaEstimate3(p: vec3f) -> f32 {
  let f = sphairaFold3(p);
  if (f.pole) {
    return 0.0;
  }
  return sphairaTileSDF3(f.x) / abs(f.lambda) * ${SPHAIRAHEDRON_FUDGE};
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return sphairaEstimate3(pIn);
}`;

  // The SPHAIRA4 core: the fold one dimension up
  // (sphairahedron-de-4d.ts's fold4) behind the 4D cores' view lift —
  // the estimator the (absent, by decision) 4D GLSL fallback would
  // march. The walls leave w untouched and adding the zero w term is
  // exact, which is what keeps the CPU w = 0 slice bit-identical; the
  // kernel's vec4 arithmetic inherits that shape (the packer zero-pads
  // the 3D families' w lanes).
  const sphaira4DescentText = /* wgsl */ `
// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only (liftMenger4's own
// reasoning). No half-extent register — the packer pins sliceHalfW to 0
// for this core (a segment through an inversion bends; no certificate).
fn liftSphaira4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// The fold result one dimension up — the 3D struct with the folded
// point a vec4 (the counters and flags are dimension-free).
struct SphairaFold4 {
  x: vec4f,
  lambda: f32,
  moves: u32,
  inversions: u32,
  reflections: u32,
  passes: u32,
  capped: bool,
  pole: bool,
  lastFace: i32,
  minR: f32,
  minY: f32,
}

// sphairahedron-de-4d.ts's fold4, statement for statement — the 3D
// body's scan with the fourth coordinate carried through the inversions
// and the reflections (the walls' normals carry no w: the packer
// zero-pads, and 0·w − h is the exact 3D wall value).
fn sphairaFold4(p: vec4f) -> SphairaFold4 {
  var x = p;
  var lambda = 1.0;
  var moves = 0u;
  var inversions = 0u;
  var reflections = 0u;
  var passes = 0u;
  var capped = false;
  var pole = false;
  var lastFace = -1;
  var minR = length(p);
  var minY = abs(p.y);
  let fc = params.sph4Counts.x;
  let poleFloor2 = ${SPHAIRAHEDRON_POLE_FLOOR * SPHAIRAHEDRON_POLE_FLOOR};
  loop {
    var moved = false;
    for (var fi = 0u; fi < fc; fi++) {
      let a = sphTable[fi * 2u];
      let b = sphTable[fi * 2u + 1u];
      if (b.y < 0.5) {
        let d = x - a;
        let d2 = dot(d, d);
        let r = b.x;
        let r2 = r * r;
        let removed = select((d2 < r2), (d2 > r2), b.z > 0.5);
        if (removed) {
          if (d2 < poleFloor2 * r2) {
            pole = true;
          } else {
            let k = r2 / d2;
            x = a + k * d;
            lambda = lambda * k;
            inversions = inversions + 1u;
            moves = moves + 1u;
            moved = true;
            lastFace = i32(fi);
          }
        }
      } else {
        let dd = dot(a, x) - b.x;
        if (dd > 0.0) {
          x = x - 2.0 * dd * a;
          reflections = reflections + 1u;
          moves = moves + 1u;
          moved = true;
          lastFace = i32(fi);
        }
      }
    }
    passes = passes + 1u;
    minR = min(minR, length(x));
    minY = min(minY, abs(x.y));
    if (!moved) {
      break;
    }
    if (passes >= ${SPHAIRAHEDRON_FOLD_CAP}u) {
      capped = true;
      break;
    }
  }
  return SphairaFold4(
    x,
    lambda,
    moves,
    inversions,
    reflections,
    passes,
    capped,
    pole,
    lastFace,
    minR,
    minY,
  );
}

// sphairahedron-de-4d.ts's tileSDF4 — the 3D tile walk one dimension up.
fn sphairaTileSDF4(x: vec4f) -> f32 {
  let fc = params.sph4Counts.x;
  let tc = params.sph4Counts.y;
  let pc = params.sph4Counts.z;
  let termBase = fc * 2u;
  let pieceBase = termBase + tc * 2u;
  var best = 1e30;
  for (var pi = 0u; pi < pc; pi++) {
    let seg = sphTable[pieceBase + pi];
    var piece = -1e30;
    for (var t = u32(seg.x); t < u32(seg.x + seg.y); t++) {
      let a = sphTable[termBase + t * 2u];
      let b = sphTable[termBase + t * 2u + 1u];
      var v: f32;
      if (b.y < 0.5) {
        v = length(x - a) - b.x;
        if (b.z < 0.5) {
          v = -v;
        }
      } else {
        v = dot(a, x) - b.x;
        if (b.z > 0.5) {
          v = -v;
        }
      }
      piece = max(piece, v);
    }
    best = min(best, piece);
  }
  return best;
}

// The author-form estimate one dimension up (the 3D twin's semantics).
fn sphairaEstimate4(p: vec4f) -> f32 {
  let f = sphairaFold4(p);
  if (f.pole) {
    return 0.0;
  }
  return sphairaTileSDF4(f.x) / abs(f.lambda) * ${SPHAIRAHEDRON_FUDGE};
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return sphairaEstimate4(liftSphaira4(pIn));
}`;

  const rawDescentBlock = siCore
    ? `// The sphere-inversion seed-orbit estimator (surface-sphere-inversion-gpu.ts),
// ${core === "sphereInv4" ? "native 4D behind the view lift" : "3D"}.
${siDescentText}`
    : finiteCore
      ? `// The finite-solid display DE (surface-finite-solid-gpu.ts's
// finiteSolidDisplaySource) — ${core4 ? "the posed 4D construction behind the shared view lift" : "the 3D construction"}.
${
  finiteGeneral
    ? `// The GENERAL word tree: the document's own maps as the cell tree,
// baked into the source (surface-finite-solid-gpu.ts's
// finiteSolidGeneralDisplaySource).
${finiteSolidGeneralDisplaySource(core4 ? 4 : 3, finiteGeneral, finiteLevel ?? 0, !finiteComposite)}${
        finiteComposite && finiteCompositeWire
          ? `
// THE COMPOSITE's opaque attractor term (surface-finite-composite-gpu.ts):
// the shipped affine${core4 ? "4" : ""} refined descent, renamed onto finOp_ and the
// opaque-descent params block, wrapped per opaque branch.
${finiteComposite.source}

${finiteCompositeWrapperSource(core4 ? 4 : 3, finiteCompositeWire, finiteComposite)}`
          : ""
      }`
    : finiteSolidDisplaySource(core4 ? 4 : 3)
}`
      : core === "affine"
        ? `// descend's refine=true path (surface-de.ts) — the estimator the
// AFFINE GLSL marches, in that mirror's f32 formulation. Fixed width 4.
${affineDescentText}`
        : core === "escape"
          ? `// estimateEscapeDistance (escape-de.ts) — the forward-orbit
// escape-time estimator, the SURFACE_ESCAPE GLSL arm's twin.
${escapeDescentText}`
          : core === "escape4"
            ? `// estimateEscapeDistance4 (escape-de-4d.ts) behind the 4D cores'
// view lift — the forward escape-time orbit one dimension up. No
// fragment mirror: an escape-shaped 4D session is compute-only, the
// standing verdict for fold-shaped ones.
${escape4DescentText}`
            : core === "bulb"
              ? `// estimateBulbDistance (bulb-de.ts) — the forward triplex-power
// orbit's Mandelbulb estimator, the SURFACE_BULB GLSL arm's twin.
${bulbDescentText}`
              : core === "menger"
                ? `// estimateMengerDistance (menger-de.ts) — the twisted mod-Menger
// carve's single-chain estimator, the SURFACE_MENGER GLSL arm's twin.
${mengerDescentText}`
                : core === "menger4"
                  ? `// estimateMengerDistance4 (menger-de-4d.ts) behind the 4D cores'
// view lift — the carve chain one dimension up. No fragment mirror:
// the 4D carve is compute-only (the escape4 verdict).
${menger4DescentText}`
                  : core === "sphaira"
                    ? `// estimateSphairahedronDistance (sphairahedron-de.ts) — the IIS
// fold + accumulated-Jacobian estimate over the face/term tables on
// binding 1, the SURFACE_SPHAIRA GLSL arm's twin.
${sphairaDescentText}`
                    : core === "sphaira4"
                      ? `// estimateSphairahedronDistance4 (sphairahedron-de-4d.ts) behind
// the 4D cores' view lift — the fold one dimension up. No fragment
// mirror: the 4D sphairahedron is compute-only (the escape4 verdict,
// three families running).
${sphaira4DescentText}`
                      : core === "affine4"
                        ? `// estimateDistance4Refined (surface-de-4d.ts) behind the view lift —
// the estimator the 4D GLSL tracer marches (surface-material-4d.ts), in
// that mirror's f32 formulation. Fixed width 4.
${affine4DescentText(bodySlabExt, core4ExternalLift)}`
                        : core === "fold4"
                          ? `// descendFold4's refine=false path (surface-de-4d.ts) behind the same
// view lift — the 4D fold-branch frontier, f32.
${fold4DescentFnText(width, bodySlabExt, core4ExternalLift)}${probe4DeFns}`
                          : `// descendFold's refine=false path (surface-de.ts), the estimator the
// fold GLSL marches, in that mirror's f32 formulation.
${descentFnText(W, privateDecls)}${probeDeFns}`;
  const descentBlock = scheduleCoreSource(rawDescentBlock, false);

  const lensPostHelperText = !lensPost
    ? ""
    : core4
      ? /* wgsl */ `fn lensUnpost4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.lens4PostI0, v),
    dot(params.lens4PostI1, v),
    dot(params.lens4PostI2, v),
    dot(params.lens4PostI3, v),
  ) + params.lens4PostT;
}

fn lensUnpostLinear4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.lens4PostI0, v),
    dot(params.lens4PostI1, v),
    dot(params.lens4PostI2, v),
    dot(params.lens4PostI3, v),
  );
}
`
      : /* wgsl */ `fn lensUnpost(v: vec3f) -> vec3f {
  return vec3f(
    dot(params.lensPostI0, v) + params.lensPostT0,
    dot(params.lensPostI1, v) + params.lensPostT1,
    dot(params.lensPostI2, v) + params.lensPostT2,
  );
}
`;

  // The FOLD FINAL lens: `descendLens` (surface-de.ts)
  // one level up — exactly the GLSL SURFACE_FOLD_LENS move
  // (surface-material.ts's `#define surfaceDE surfaceDECore`) in this
  // generator's own token-rename idiom: the descent body keeps its text
  // under the name `surfaceDECore`, the wrapper owns the public
  // `surfaceDE`, and the mode entries' call sites never change. The
  // wrapper enumerates the lens's inverse fold branches — kind and count
  // from the params uniform, like the fold body's per-map kind switch
  // (one pipeline per session, GLSL parity) — and seeds one core descent
  // per surviving branch. Every prune is the oracle's, value-exact: the
  // region floor, the scaled sphere certificate, the visible-sphere pin,
  // the march-epsilon cutoff exits (inner descents get `min(best, cutoff) /
  // factor`, so inexact inner exits stay under the caller's cutoff), and
  // the spherefold mid-branch shell guard with the mandelbox `b += 26u`
  // box-expansion skip. The cores' own final slots are packed IDENTITY/1
  // under the lens ({@link packSurfaceGpuParams}), so they run their
  // no-lens path verbatim; `params.footprint` is 0 by the same packing
  // contract, keeping the cores' depth cap inert exactly like the CPU's
  // `innerFootprint = 0`.
  const lensWrapText = /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let visBound = length(pIn) - params.visibleRadius;
${lensPost ? "  let p = lensUnpost(pIn);\n" : ""}  let kind = u32(params.lensParams.x);
  let absW = params.lensParams.z;
  let u = ${lensPost ? "p" : "pIn"} * params.lensParams.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    let factor = absW * params.lensParams.w / params.lensFold.y;
    let innerCutoff = cutoff / factor;
    return max(factor * surfaceDECore(q, innerCutoff, li), visBound);
  }
  let fr = foldRadiiOf(params.lensFold);
  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec3f(0.0);
  var pre1 = vec3f(0.0);
  var pre2 = vec3f(0.0);
  var dUp = vec3f(0.0);
  var dDn = vec3f(0.0);
  var v = vec3f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec3f(0.0));
    dDn = max(-fr.wall - u, vec3f(0.0));
  } else {
    ru = length(u);
  }
  var branchCount = 81u;
  if (kind == 1u) {
    branchCount = 27u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
    if (kind == 2u || (kind == 3u && (b % 27u) == 0u)) {
      var s = b;
      if (kind == 3u) {
        s = b / 27u;
      }
      if (s == 0u) {
        v = u;
        sfSigma = 1.0;
        sfRd = max(fr.fixedR - ru, 0.0);
      } else if (s == 1u) {
        v = fr.innerScale * u;
        sfSigma = fr.innerSigma;
        sfRd = max(ru - fr.outputR, 0.0);
      } else {
        if (ru < fr.midMinR) {
          // Shell guard (the oracle's): fold the settled shell bound,
          // skip the branch + its box expansion.
          let shellCert =
            absW * params.lensFold.w * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) {
              return visBound;
            }
            if (cutoff > 0.0 && best < cutoff) {
              return max(best, visBound);
            }
          }
          if (kind == 3u) {
            b += 26u;
          }
          continue;
        }
        let invR2 = fr.fixedR2 / (ru * ru);
        v = u * invR2;
        sfSigma = ru * fr.invFixedR;
        sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
      }
      if (kind == 3u) {
        pre0 = v;
        pre1 = fr.wall2 - v;
        pre2 = -fr.wall2 - v;
        dUp = max(v - fr.wall, vec3f(0.0));
        dDn = max(-fr.wall - v, vec3f(0.0));
      }
    }
    var pre: vec3f;
    var branchRd: f32;
    if (kind == 2u) {
      pre = v;
      branchRd = sfRd;
    } else {
      // Box branch decode: per-axis preimage selectors, x fastest
      // (b = selX + 3*selY + 9*selZ).
      var bb = b;
      if (kind == 3u) {
        bb = b % 27u;
      }
      let selX = bb % 3u;
      let selY = (bb / 3u) % 3u;
      let selZ = bb / 9u;
      pre = vec3f(
        select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
        select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
        select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
      );
      let dd = vec3f(
        select(
          select(dDn.x, dUp.x, selX == 1u),
          max(dUp.x, dDn.x),
          selX == 0u,
        ),
        select(
          select(dDn.y, dUp.y, selY == 1u),
          max(dUp.y, dDn.y),
          selY == 0u,
        ),
        select(
          select(dDn.z, dUp.z, selZ == 1u),
          max(dUp.z, dDn.z),
          selZ == 0u,
        ),
      );
      let boxRd = length(dd);
      if (kind == 1u) {
        branchRd = boxRd;
      } else {
        branchRd = max(sfRd, sfSigma * boxRd);
      }
    }
    let flr = absW * params.lensFold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec3f(
      dot(params.lensM0, pre) + params.lensT0,
      dot(params.lensM1, pre) + params.lensT1,
      dot(params.lensM2, pre) + params.lensT2,
    );
    let factor = absW * sfSigma * params.lensParams.w;
    let rq = length(q - params.boundCenter);
    // The core never undercuts its own depth-0 sphere bound, so a branch
    // whose scaled sphere certificate reaches the running min cannot
    // advance it — an exact skip.
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
    var innerCutoff = 0.0;
    if (cutoff > 0.0) {
      innerCutoff = min(best, cutoff) / factor;
    }
    var term = factor * surfaceDECore(q, innerCutoff, li);
    term = max(term, flr);
    if (term < best) {
      best = term;
      if (best <= visBound) {
        return visBound;
      }
      if (cutoff > 0.0 && best < cutoff) {
        return max(best, visBound);
      }
    }
  }
  return max(best, visBound);
}`;

  // THE 4D FOLD FINAL LENS: `descendLens4`
  // (surface-de-4d.ts) — the wrapper above one dimension up, with every
  // dimension-sensitive quantity the 4D one: 81/3/243 branches decoded
  // `b = selX + 3*selY + 9*selZ + 27*selW` (the mandelbox's sphere branch
  // turning over every 81st index, its shell guard skipping `b += 80u`),
  // `segmentRadius4` in place of every `length` so a slice-thickness slab
  // rides through the lens where the ext machinery exists — a boxfold
  // lens takes it directly; a nonlinear lens (spherefold/mandelbox) is
  // answered by the cover OUTSIDE it (the covered body samples the lensed
  // point estimator, slabCover), and {@link packSurface4GpuParams} throws
  // rather than pack a system no slab answer exists for —
  // and an ORIGIN-anchored visible ball at the FULL 4D radius
  // `params.visRadius4` — NOT the frozen `visibleRadius` slot, which
  // carries this core's slice-adjusted march gate (packing contract).
  //
  // The wrapper also owns the VIEW LIFT: the 4D cores keep theirs in
  // their own prologue, so under the lens it is hoisted here and each
  // branch hands the core an already-lifted 4D query — the documented
  // deviation from 3D's untouched-core signatures (module doc, THE
  // FOLD-LENS WRAPPER).
  //
  // THE REFINE SEAM. `descendLens4` routes its inner descent
  // `hasFolds ? descendFold4(…, refine ? innerCutoff : 0) : refine ?
  // descend4Refined(…, innerCutoff) : descend4(…)`, and each kernel core
  // mirrors ONE arm: "affine4" IS the refined estimator, so it takes the
  // march-epsilon inner cutoff `min(best, cutoff) / factor`; "fold4" is the
  // PLAIN frontier (refine=false), so it takes cutoff 0 and the inner
  // cutoff is never even computed. Swapping them would silently mirror a
  // different estimator than the oracle the bench pins against.
  const lens4Refined = core === "affine4";
  const lens4CoreCall = `surfaceDECore(q, ${bodySlabExt ? "qExt, " : ""}${
    lens4Refined ? "innerCutoff" : "0.0"
  }, li)`;
  const lens4WrapParams = tiling
    ? bodySlabExt
      ? "pFolded: vec4f, pFoldedExt: vec4f"
      : "pFolded: vec4f"
    : slabCover
      ? "qIn: vec4f"
      : "pIn: vec3f";
  const lens4LiftText = tiling
    ? bodySlabExt
      ? `  // The tiling wrapper already lifted and folded the point before
  // this plot-time lens. Tiled 4D sessions pin sliceHalfW to zero, so the
  // transported extent is the explicit zero passed by that wrapper.
  let p = pFolded;
  let segment = params.sliceHalfW > 0.0;
  var pExt = pFoldedExt;
`
      : `  // The tiling wrapper already lifted and folded the point before
  // this plot-time lens.
  let p = pFolded;
`
    : slabCover
      ? `  // The cover wrapper owns the view lift and hands this point body
  // already-lifted attractor-frame samples (THE SLAB COVER): every call is
  // a POINT query, so the sweep carries no half-extent at all.
  let p = qIn;
`
      : `  // The cores' view lift, hoisted: ONE rotor apply for the whole sweep
  // (and one half-extent seed under a slab), where the no-lens bodies do
  // it per call.
  let p = rotorInvApply4(vec4f(pIn, params.w0));
${
  bodySlabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var pExt = vec4f(0.0);
  if (segment) {
    pExt = rotorInvWCol4() * params.sliceHalfW;
  }
`
    : ``
}`;
  const lens4WrapText = /* wgsl */ `fn surfaceDE(${lens4WrapParams}, cutoff: f32, li: u32) -> f32 {
${lens4LiftText}${
    bodySlabExt
      ? `  let visBound = segmentRadius4(p, pExt) - params.visRadius4;
`
      : `  let visBound = length(p) - params.visRadius4;
`
  }${lensPost ? "  let pUnpost = lensUnpost4(p);\n" : ""}  let kind = u32(params.lens4Params.x);
  let absW = params.lens4Params.z;
  let u = ${lensPost ? "pUnpost" : "p"} * params.lens4Params.y;
  if (kind == ${SURFACE_LENS_SWIRL}u) {
    let pre = swirlLensInverse(u);
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
    let factor = absW * params.lens4Params.w / params.lens4Fold.y;
${lens4Refined ? "    let innerCutoff = cutoff / factor;\n" : ""}    return max(factor * surfaceDECore(q, ${bodySlabExt ? "vec4f(0.0), " : ""}${lens4Refined ? "innerCutoff" : "0.0"}, li), visBound);
  }
  let fr = foldRadiiOf(params.lens4Fold);
${
  bodySlabExt
    ? `  // u-space is a SCALAR multiple of world space, so the half-extent
  // scales with the point and stays a segment.
  var eu = vec4f(0.0);
  if (segment) {
    eu = ${lensPost ? "lensUnpostLinear4(pExt)" : "pExt"} * params.lens4Params.y;
  }
`
    : ``
}  var best = 1e30;
  var ru = 0.0;
  var pre0 = vec4f(0.0);
  var pre1 = vec4f(0.0);
  var pre2 = vec4f(0.0);
  var dUp = vec4f(0.0);
  var dDn = vec4f(0.0);
  var v = vec4f(0.0);
  var sfSigma = 1.0;
  var sfRd = 0.0;
  if (kind == 1u) {
    pre0 = u;
    pre1 = fr.wall2 - u;
    pre2 = -fr.wall2 - u;
    dUp = max(u - fr.wall, vec4f(0.0));
    dDn = max(-fr.wall - u, vec4f(0.0));
${
  bodySlabExt
    ? `    // Per-axis segment relaxation, applied BEFORE any selector reads
    // them (the frontier body's argument verbatim): each per-axis
    // distance is 1-Lipschitz in its own axis, so relaxing it by |e_a|
    // bounds the whole segment from below, and monotonicity carries it
    // into the in-box max(dUp, dDn). Only a BOXFOLD lens ever transports
    // a segment (slabExact4), so the mandelbox refresh below needs no
    // counterpart.
    if (segment) {
      let ae = abs(eu);
      dUp = max(dUp - ae, vec4f(0.0));
      dDn = max(dDn - ae, vec4f(0.0));
    }
`
    : ``
}  } else {
    ru = length(u);
  }
  var branchCount = 243u;
  if (kind == 1u) {
    branchCount = 81u;
  } else if (kind == 2u) {
    branchCount = 3u;
  }
  for (var b = 0u; b < branchCount; b++) {
    if (kind == 2u || (kind == 3u && (b % 81u) == 0u)) {
      var s = b;
      if (kind == 3u) {
        s = b / 81u;
      }
      if (s == 0u) {
        v = u;
        sfSigma = 1.0;
        sfRd = max(fr.fixedR - ru, 0.0);
      } else if (s == 1u) {
        v = fr.innerScale * u;
        sfSigma = fr.innerSigma;
        sfRd = max(ru - fr.outputR, 0.0);
      } else {
        if (ru < fr.midMinR) {
          // Shell guard (the oracle's): fold the settled shell bound,
          // skip the branch + its 81-wide box expansion.
          let shellCert =
            absW * params.lens4Fold.w * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) {
              return visBound;
            }
            if (cutoff > 0.0 && best < cutoff) {
              return max(best, visBound);
            }
          }
          if (kind == 3u) {
            b += 80u;
          }
          continue;
        }
        let invR2 = fr.fixedR2 / (ru * ru);
        v = u * invR2;
        sfSigma = ru * fr.invFixedR;
        sfRd = max(max(fr.fixedR - ru, ru - fr.outputR), 0.0);
      }
      if (kind == 3u) {
        pre0 = v;
        pre1 = fr.wall2 - v;
        pre2 = -fr.wall2 - v;
        dUp = max(v - fr.wall, vec4f(0.0));
        dDn = max(-fr.wall - v, vec4f(0.0));
      }
    }
    var pre: vec4f;
${
  bodySlabExt
    ? `    var preExt = vec4f(0.0);
`
    : ``
}    var branchRd: f32;
    if (kind == 2u) {
      pre = v;
      branchRd = sfRd;
    } else {
      // Box branch decode: per-axis preimage selectors, x fastest, FOUR
      // digits (b = selX + 3*selY + 9*selZ + 27*selW).
      var bb = b;
      if (kind == 3u) {
        bb = b % 81u;
      }
      let selX = bb % 3u;
      let selY = (bb / 3u) % 3u;
      let selZ = (bb / 9u) % 3u;
      let selW = bb / 27u;
      pre = vec4f(
        select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),
        select(select(pre2.y, pre1.y, selY == 1u), pre0.y, selY == 0u),
        select(select(pre2.z, pre1.z, selZ == 1u), pre0.z, selZ == 0u),
        select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),
      );
${
  bodySlabExt
    ? `      // The branch's own derivative is diag(+-1): the in-box preimage
      // is u (+1), both folded ones are +-2 - u (-1). A reflection takes
      // a segment to a segment, so the half-extent picks up those signs.
      if (segment) {
        preExt = vec4f(
          select(-eu.x, eu.x, selX == 0u),
          select(-eu.y, eu.y, selY == 0u),
          select(-eu.z, eu.z, selZ == 0u),
          select(-eu.w, eu.w, selW == 0u),
        );
      }
`
    : ``
}      let dd = vec4f(
        select(
          select(dDn.x, dUp.x, selX == 1u),
          max(dUp.x, dDn.x),
          selX == 0u,
        ),
        select(
          select(dDn.y, dUp.y, selY == 1u),
          max(dUp.y, dDn.y),
          selY == 0u,
        ),
        select(
          select(dDn.z, dUp.z, selZ == 1u),
          max(dUp.z, dDn.z),
          selZ == 0u,
        ),
        select(
          select(dDn.w, dUp.w, selW == 1u),
          max(dUp.w, dDn.w),
          selW == 0u,
        ),
      );
      let boxRd = length(dd);
      if (kind == 1u) {
        branchRd = boxRd;
      } else {
        branchRd = max(sfRd, sfSigma * boxRd);
      }
    }
    let flr = absW * params.lens4Fold.w * branchRd;
    if (flr > 0.0 && flr >= best) {
      continue;
    }
    let q = vec4f(
      dot(params.lens4MR0, pre),
      dot(params.lens4MR1, pre),
      dot(params.lens4MR2, pre),
      dot(params.lens4MR3, pre),
    ) + params.lens4T;
${
  bodySlabExt
    ? `    // The lens's AFFINE part carries the branch half-extent by its
    // LINEAR part alone (a translation slides a segment's centre, never
    // its extent).
    var qExt = vec4f(0.0);
    if (segment) {
      qExt = vec4f(
        dot(params.lens4MR0, preExt),
        dot(params.lens4MR1, preExt),
        dot(params.lens4MR2, preExt),
        dot(params.lens4MR3, preExt),
      );
    }
`
    : ``
}    let factor = absW * sfSigma * params.lens4Params.w;
${
  bodySlabExt
    ? `    let rq = segmentRadius4(q, qExt);
`
    : `    let rq = length(q);
`
}    // The core never undercuts its own depth-0 sphere bound, so a branch
    // whose scaled sphere certificate reaches the running min cannot
    // advance it — an exact skip.
    if (factor * (rq - params.boundingRadius) >= best) {
      continue;
    }
${
  lens4Refined
    ? `    var innerCutoff = 0.0;
    if (cutoff > 0.0) {
      innerCutoff = min(best, cutoff) / factor;
    }
`
    : `    // refine=false arm (see THE REFINE SEAM): the plain frontier core
    // takes cutoff 0, exactly the oracle's \`refine ? innerCutoff : 0\`.
`
}    var term = factor * ${lens4CoreCall};
    term = max(term, flr);
    if (term < best) {
      best = term;
      if (best <= visBound) {
        return visBound;
      }
      if (cutoff > 0.0 && best < cutoff) {
        return max(best, visBound);
      }
    }
  }
  return max(best, visBound);
}`;

  // Under the lens the probe descent (when emitted) gets the main
  // descent's exact treatment one name over: its body renames to
  // `surfaceDEProbeCore` and a probe lens wrapper — the SAME sweep text,
  // token-renamed like renameToProbe — owns `surfaceDEProbe` for the
  // shading taps (the probe discipline carried through the lens). One
  // text, three names; none can drift.
  const probeLensWrapText = lensWrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDECore(", "surfaceDEProbeCore(");
  const probeLens4WrapText = lens4WrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDECore(", "surfaceDEProbeCore(");
  const lensedBodyBlock = lens
    ? `${descentBlock
        .replace("fn surfaceDE(", "fn surfaceDECore(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCore(")}${
        lensPost ? `\n\n${lensPostHelperText}` : ""
      }

// ${
        core4
          ? "descendLens4 (surface-de-4d.ts) — the 4D fold FINAL lens's\n// branch sweep around the core, whose view lift it now owns."
          : "descendLens (surface-de.ts) — the fold FINAL lens's branch sweep\n// around the untouched core (the pure-fold final lens's vocabulary)."
      }
${swirlLensShaderSource("wgsl", core4 ? 4 : 3)}
${core4 ? lens4WrapText : lensWrapText}${
        probeWidth === null
          ? ""
          : `

// The probe taps' own lens sweep — same text, renamed.
${core4 ? probeLens4WrapText : probeLensWrapText}`
      }`
    : descentBlock;
  // THE SLAB COVER's outer composition: the composed point body (core,
  // or core under its lens) renames one level out and the cover wrapper
  // owns the public `surfaceDE`/`surfaceDEProbe`. Tiling is refused with
  // the cover at codegen, so this is the LAST wrapper before the balloon's
  // union — which is the CPU's order (the balloon oracle composes over the
  // public cover entry).
  const coveredBodyBlock = slabCover
    ? `${lensedBodyBlock
        .replace("fn surfaceDE(", "fn surfaceDECovered(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCovered(")}

${coverWinnerDecl}${coverValueWrapText}${
        coveredProbe
          ? `

// The shading taps' own covered wrapper, at the winning sample.
${coverProbeWrapText}${coverFloorProbeWrapText}`
          : ""
      }`
    : lensedBodyBlock;

  // THE BALLOON WRAPPER (module doc): the union DE over the
  // composed variant's public value descent, derived by .replace from
  // one template string so the probe twin cannot drift (the
  // probeLensWrapText discipline).
  const balloonDeWrapText = /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let dF = surfaceDEFractal(pIn, cutoff, li);${
    coverWinnerMarch ? "\n  let winF = slabWinS;" : ""
  }
  let inv = balloonInvert(pIn);
  let innerCutoff = select(0.0, cutoff / inv.w, cutoff > 0.0);
  let dS = inv.w * surfaceDEFractal(inv.xyz, innerCutoff, li);${
    coverWinnerMarch
      ? `
  // The winning piece belongs to the winning term (ties to the fractal).
  if (dF <= dS) {
    slabWinS = winF;
  }`
      : ""
  }
  return min(dS, dF);
}`;
  const balloonProbeWrapText = balloonDeWrapText
    .replace("fn surfaceDE(", "fn surfaceDEProbe(")
    .replaceAll("surfaceDEFractal(", "surfaceDEProbeFractal(");
  const withBalloonBody = (inner: string): string =>
    balloon
      ? `${
          probeWidth === null && !coveredProbe
            ? balloonRename(inner, "fn surfaceDE(", "fn surfaceDEFractal(")
            : balloonRename(
                balloonRename(inner, "fn surfaceDE(", "fn surfaceDEFractal("),
                "fn surfaceDEProbe(",
                "fn surfaceDEProbeFractal(",
              )
        }

// The balloon inverted-union (fractal/balloon-de.ts's
// estimateBalloonDistance, the GLSL SURFACE_BALLOON block's WGSL twin):
// min(DE(p), (|p-c|/rho)*DE(I(p))) over the compiled variant's public DE,
// conservative at every R; the shell cutoff scales by the inverse of its
// value factor so the cutoff contract survives verbatim. No far-field
// clamp here, unlike the GLSL arm's balloonInnerDE: both FORWARD cores
// are refused at codegen (their solids swallow the camera), and
// the IFS descents' far field is the value-exact sphere floor, already
// a true bound.
fn balloonInvert(p: vec3f) -> vec4f {
  let d = p - params.balloonCenter;
  // f32 floor: 1e-6 * rho (the GLSL arm's choice; the CPU oracle's 1e-12
  // would drown in f32 rounding near c).
  let fl = 1e-6 * params.balloonRho;
  let r2 = max(dot(d, d), fl * fl);
  let r = max(length(d), fl);
  return vec4f(
    params.balloonCenter + (params.balloonR * params.balloonR / r2) * d,
    r / params.balloonRho,
  );
}
${balloonDeWrapText}${
          probeWidth === null && !coveredProbe
            ? ""
            : `

// The probe taps' own balloon union — same text, renamed.
${balloonProbeWrapText}`
        }`
      : inner;

  const tilingValueLiftExpression = core4
    ? core === "escape4"
      ? "liftEscape4(pIn)"
      : "rotorInvApply4(vec4f(pIn, params.w0))"
    : "pIn";
  const tilingValueFoldedPoint = latticeTiling ? "folded" : "folded.point";
  const tilingValueCoreArgs = core4
    ? `${tilingValueFoldedPoint}${!forward && slabExt ? ", vec4f(0.0)" : ""}`
    : tilingValueFoldedPoint;
  const tilingClipReturn = tiling?.clip
    ? `return max(inner, tilingClipSdf(${tilingValueFoldedPoint}${
        core4 ? ".xyz" : ""
      }));`
    : "return inner;";
  // The composed slab wrapper's per-piece clip term — DE and clip combined
  // AT ONE SEGMENT PARAMETER (the piece), never minimized separately.
  const tilingSlabClipTerm = tiling?.clip
    ? "max(inner, tilingClipSdf(mid.xyz) - halfLen)"
    : "inner";
  const tilingSlabValueWrapText = tiledSlab
    ? /* wgsl */ `// Finite reflection tiling through a SLAB query: the split vocabulary
// (tiling.ts's tilingSlabPieces — the baked walls and cut enumerator
// above) divides the lifted segment at every wall crossing — at most
// maxWordLength + 1 pieces, on each of which the fold is ONE isometry, so
// the piece's folded image is straight — and the inner core answers each
// folded piece with its own segment machinery. The answer is
// min_j max(coreDE(F_j), clipSdf(F_j mid) - halfLen_j): DE and clip
// combined PER PIECE so the intersection stays at one segment parameter,
// the min over the complete piece cover lower-bounds the segment's
// distance. The cutoff threads like the cover's: a piece asked at
// cutoff + halfLen that clears it proves the piece clears cutoff. Zero
// thickness takes the point path, value for value.
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return 0.0;
    }
    let inner = surfaceDETilingCore(${tilingValueFoldedPoint}, vec4f(0.0), cutoff, li);
    ${tilingClipReturn}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(q0, e, &cuts);
  var bound = 1e30;
  var k = 0u;
  loop {
    if (k + 1u >= cutCount) {
      break;
    }
    let s0 = cuts[k];
    let s1 = cuts[k + 1u];
    k = k + 1u;
    if (s1 <= s0) {
      continue;
    }
    let fa = tilingFold(q0 + s0 * e);
    let fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) {
      return 0.0;
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    let inner = surfaceDETilingCore(mid, ext, cutoff, li);
    let pieceBound = ${tilingSlabClipTerm};
    bound = min(bound, pieceBound);
  }
  return max(bound, 0.0);
}`
    : "";
  const tilingDeWrapText = tiledSlab
    ? tilingSlabValueWrapText
    : tiling && !latticeTiling && !tiledSlabCover
      ? /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return 0.0;
  }
  let folded = tilingFold(${tilingValueLiftExpression});
  if (!folded.ok) {
    return 0.0;
  }
  let inner = surfaceDETilingCore(${tilingValueCoreArgs}, cutoff, li);
  ${tilingClipReturn}
}`
      : "";
  // The composed arm's march-sample twin: the same wall split, each folded
  // piece answering through the LENS march pair (whose (stride, d) lanes
  // transport the swirl divergence — the only reason the pair exists),
  // the per-piece clip floor maxed into BOTH lanes, and the min over the
  // complete piece cover of each lane — the CPU sample twin's
  // (stride, d) transport. Zero thickness is the lens's own pair.
  const tilingSlabClipReturn2 = tiling?.clip
    ? `return max(inner, vec2f(tilingClipSdf(${tilingValueFoldedPoint}.xyz)));`
    : "return inner;";
  const tilingSlabMarchWrapText = tiledSlab
    ? /* wgsl */ `fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  if (params.tilingGroup != ${tilingInfo!.code}u) {
    return vec2f(0.0);
  }
  let q0 = rotorInvApply4(vec4f(pIn, params.w0));
  if (params.sliceHalfW <= 0.0) {
    let folded = tilingFold(q0);
    if (!folded.ok) {
      return vec2f(0.0);
    }
    let inner = surfaceDEMarchLens(${tilingValueFoldedPoint}, vec4f(0.0), cutoff, li);
    ${tilingSlabClipReturn2}
  }
  let e = rotorInvWCol4() * params.sliceHalfW;
  var cuts: array<f32, ${tilingSlabCutsCap}>;
  let cutCount = tilingSlabCuts(q0, e, &cuts);
  var bound = vec2f(1e30);
  var k = 0u;
  loop {
    if (k + 1u >= cutCount) {
      break;
    }
    let s0 = cuts[k];
    let s1 = cuts[k + 1u];
    k = k + 1u;
    if (s1 <= s0) {
      continue;
    }
    let fa = tilingFold(q0 + s0 * e);
    let fb = tilingFold(q0 + s1 * e);
    if (!fa.ok || !fb.ok) {
      return vec2f(0.0);
    }
    let ext = 0.5 * (fb.point - fa.point);
    let mid = 0.5 * (fa.point + fb.point);
    let halfLen = length(ext);
    let pair = surfaceDEMarchLens(mid, ext, cutoff, li);${
      tiling?.clip
        ? `
    let clipFloor = tilingClipSdf(mid.xyz) - halfLen;
    let d = max(pair.y, clipFloor);
    let stride = max(pair.x, clipFloor);`
        : `
    let d = pair.y;
    let stride = pair.x;`
    }
    bound = vec2f(min(bound.x, stride), min(bound.y, d));
  }
  return bound;
}`
    : "";
  const latticeClipReturn = tiling?.clip
    ? `return max(bounded, tilingClipSdf(folded${core4 ? ".xyz" : ""}));`
    : "return bounded;";
  const latticeDeWrapText = latticeTiling
    ? /* wgsl */ `fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  if (params.tilingGroup != ${LATTICE_TILING_CODE}u) {
    return 0.0;
  }
  // Probe taps outside the finite presentation carrier are OPEN SPACE:
  // the window boundary must never read as geometry, cast a shadow or
  // contribute AO (lattice-march.ts's contract). The march itself never
  // samples outside the interval, so the guard only ever fires on
  // normal/AO/shadow probes and the bench's in-domain evals.
  if (!${latticeContainsCall("pIn")}) {
    return 2.0 * params.tilingPresentationR;
  }
  let folded = tilingFold(${tilingValueLiftExpression}, params.tilingH);
  let inner = surfaceDETilingCore(${tilingValueCoreArgs}, cutoff, li);
  let bounded = max(inner, length(folded) - ${latticeRadiusExpr});
  ${latticeClipReturn}
}`
    : "";
  const tilingProbeWrapText = tiling
    ? (latticeTiling ? latticeDeWrapText : tilingDeWrapText)
        .replace("fn surfaceDE(", "fn surfaceDEProbe(")
        .replaceAll("surfaceDETilingCore(", "surfaceDEProbeTilingCore(")
    : "";
  const finiteTiledBodyBlock =
    tiling && !latticeTiling && !tiledSlabCover
      ? `${balloonRename(
          probeWidth === null
            ? lensedBodyBlock
            : balloonRename(
                lensedBodyBlock,
                "fn surfaceDEProbe(",
                "fn surfaceDEProbeTilingCore(",
              ),
          "fn surfaceDE(",
          "fn surfaceDETilingCore(",
        )}

// Finite reflection tiling: fold once, evaluate the untouched compiled
// core/lens, then intersect with the optional authored analytic clip through
// max(core, signed SDF). The group word refuses stale source/params pairings.
${tilingDeWrapText}${
          probeWidth === null
            ? ""
            : `

// The shade taps' probe width gets the identical outer composition.
${tilingProbeWrapText}`
        }`
      : "";
  // THE SPLIT-PLUS-COVER body block: the covered POINT body (the cover
  // flow's own rename — `surfaceDECovered`, `surfaceDEProbeCovered`) with
  // the composed tiled wrappers owning the public names. No
  // `surfaceDETilingCore` exists here: the piece loop inlines the cover's
  // sample loop over `surfaceDECovered` directly (THE SPLIT-PLUS-COVER
  // ARM's comment).
  const tiledSlabCoverBodyBlock = tiledSlabCover
    ? `${lensedBodyBlock
        .replace("fn surfaceDE(", "fn surfaceDECovered(")
        .replace("fn surfaceDEProbe(", "fn surfaceDEProbeCovered(")}

${coverWinnerDecl}${tilingSlabCoverValueWrapText}${
        coveredProbe
          ? `

// The composed shading taps' own probe, at the winning sample.
${tilingSlabCoverProbeWrapText}${coverFloorProbeWrapText}`
          : ""
      }`
    : "";
  const latticeTiledBodyBlock = latticeTiling
    ? `${balloonRename(
        probeWidth === null
          ? lensedBodyBlock
          : balloonRename(
              lensedBodyBlock,
              "fn surfaceDEProbe(",
              "fn surfaceDEProbeTilingCore(",
            ),
        "fn surfaceDE(",
        "fn surfaceDETilingCore(",
      )}

// Mirrored affine-A1 lattice: fold once, evaluate the untouched compiled
// core/lens once, then intersect with the mandatory origin-centred authority
// ball and optional authored analytic clip. The code word refuses stale
// source/params pairings; h is the resolver-owned half-cell.
${latticeDeWrapText}${
        probeWidth === null
          ? ""
          : `

// The shade taps' probe width gets the identical outer composition.
${tilingProbeWrapText}`
      }`
    : "";
  // In 4D tiling lifts each visible 3D query into the sliced attractor.
  // Balloon therefore wraps this completed public estimator, keeping its
  // inversion in the displayed 3D space and its source attribution intact.
  const tiledBodyBlock = withBalloonBody(
    tiling
      ? latticeTiling
        ? latticeTiledBodyBlock
        : tiledSlabCover
          ? tiledSlabCoverBodyBlock
          : finiteTiledBodyBlock
      : coveredBodyBlock,
  );

  // A march sample carries (certified stride, legacy acceptance distance).
  // Reuse the scalar lens's inverse prologue and ONE core evaluation, then
  // transport the two quantities separately through every outer min/max.
  // Scalar evals, shading probes and hit-info attribution retain global G.
  const lensScalarName = tiling
    ? "surfaceDETilingCore"
    : balloon
      ? "surfaceDEFractal"
      : "surfaceDE";
  const lensSampleArgs =
    core4 && tiling
      ? `pFolded${slabExt ? ", pFoldedExt" : ""}, cutoff, li`
      : "pIn, cutoff, li";
  const lensParamsName = core4 ? "lens4Params" : "lensParams";
  const lensFoldName = core4 ? "lens4Fold" : "lensFold";
  const sampleLensPrefix = (core4 ? lens4WrapText : lensWrapText)
    .split("  let fr = foldRadiiOf(")[0]
    .replace("fn surfaceDE(", "fn surfaceDEMarchLens(")
    .replace(
      ") -> f32 {",
      `) -> vec2f {
  if (params.${lensParamsName}.x != ${SURFACE_LENS_SWIRL}.0) {
    return vec2f(${lensScalarName}(${lensSampleArgs}));
  }`,
    )
    .replace(
      "let innerCutoff = cutoff / factor;",
      "let innerCutoff = select(0.0, cutoff / factor, cutoff > 0.0 && visBound < cutoff);",
    )
    .replace(
      /return max\(factor \* (surfaceDECore\([^\n]+\)), visBound\);/,
      `let raw = $1;
    let d = max(factor * raw, visBound);
    let localL = swirlMarchInverseLipschitz(length(u), params.${lensFoldName}.x, params.${lensFoldName}.y);
    let stride = max((absW * params.${lensParamsName}.w / localL) * raw, visBound);
    // Below cutoff the raw descent may be inexact. No step is taken on
    // an accepted sample; a later rejecting clip floor must dominate both
    // components, so use the legacy value on that early-return path.
    return vec2f(select(stride, d, cutoff > 0.0 && d < cutoff), d);`,
    );
  const sampleLensText = `${sampleLensPrefix}  return vec2f(${lensScalarName}(${lensSampleArgs}));
}`;
  const sampleTilingText = tiling
    ? tiledSlab
      ? tilingSlabMarchWrapText
      : (latticeTiling ? latticeDeWrapText : tilingDeWrapText)
          .replace("fn surfaceDE(", "fn surfaceDEMarch(")
          .replace(") -> f32 {", ") -> vec2f {")
          .replaceAll("return 0.0;", "return vec2f(0.0);")
          .replace(
            "return 2.0 * params.tilingPresentationR;",
            "return vec2f(2.0 * params.tilingPresentationR);",
          )
          .replace("surfaceDETilingCore(", "surfaceDEMarchLens(")
          .replace(
            `max(inner, length(folded) - ${latticeRadiusExpr})`,
            `max(inner, vec2f(length(folded) - ${latticeRadiusExpr}))`,
          )
          .replace(
            /max\((inner|bounded), (tilingClipSdf\([^\n]+\))\)/,
            "max($1, vec2f($2))",
          )
    : "";
  const sampleOuterText = balloon
    ? `${tiling ? sampleTilingText.replace("fn surfaceDEMarch(", "fn surfaceDEMarchFractal(") + "\n" : ""}fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  let fractal = ${tiling ? "surfaceDEMarchFractal" : "surfaceDEMarchLens"}(pIn, cutoff, li);
  let inv = balloonInvert(pIn);
  let innerCutoff = select(0.0, cutoff / inv.w, cutoff > 0.0);
  let inner = ${tiling ? "surfaceDEMarchFractal" : "surfaceDEMarchLens"}(inv.xyz, innerCutoff, li);
  var shell = inv.w * inner;
  let radius = length(pIn - params.balloonCenter);
  if (params.${lensParamsName}.x == ${SURFACE_LENS_SWIRL}.0 &&
      (innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * params.balloonRho) {
    shell.x = max(shell.x, inversionDistanceLowerBound(radius, params.balloonR * params.balloonR, inner.x));
  }
  if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
    let blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
    shell.x = shell.y + blend * (shell.x - shell.y);
  }
  return min(vec2f(fractal.y), shell);
}`
    : tiling
      ? sampleTilingText
      : `fn surfaceDEMarch(pIn: vec3f, cutoff: f32, li: u32) -> vec2f {
  return surfaceDEMarchLens(pIn, cutoff, li);
}`;

  const estimator = /* wgsl */ `${headerText}${tilingFoldText}${tilingSlabText}${latticeCarrierText}${tilingClipText}${scheduleHelperText}${chaosHelperText}${rootHiddenHelperText}${stateBoundHelperText}

${meshSdfHelperText}${trapGeometryHelperText}${condensationHelperText}${condensationExpandText()}${tiledBodyBlock}`;
  if (opts.glassField) {
    if (mode !== "eval" || !(forward || siCore || mengerCore || sphairaCore)) {
      throw new Error(
        "Glass needs a formula or subject estimator in eval mode.",
      );
    }
    const attributes = /* wgsl */ `
fn glassSurfaceHeight(pos: vec3f) -> f32 {
  let visR = params.visibleRadius;
  var u: f32;
  ${shadeHeightU}
  return u;
}
fn glassSurfaceRadius(pos: vec3f) -> f32 {
  let visR = params.visibleRadius;
  var u: f32;
  ${shadeRadiusU}
  return u;
}
`;
    return (estimator + hitLibrary + attributes).replaceAll(
      "@group(0)",
      "@group(1)",
    );
  }
  return /* wgsl */ `${estimator}${marchSample ? `\n${balloon ? inversionDistanceShaderSource("wgsl") : ""}\n${sampleLensText}\n${sampleOuterText}` : ""}
${finiteCore && mode === "march" ? `${finiteGeneral ? finiteSolidGeneralTransportSource(core4 ? 4 : 3, finiteGeneral, finiteLevel ?? 0) : finiteSolidTransportSource(core4 ? 4 : 3, opts.finiteCacheCrossings)}\n` : ""}${entry}
${siGlassChunk ? siTransportWorkNames(opticsBlock) : opticsBlock}${opaqueTerminalText}`;
}

/** The continuation text is written once, in the finite backend's words;
 * the sphere-inversion glass emission renames its identifiers so its kernel
 * never claims a finite construction. Only the continuation machinery
 * carries these names (no finite query is spliced into a sphere-inversion
 * kernel), so a whole-block rename is exact. */
function siTransportWorkNames(text: string): string {
  return text
    .replace(/\bFiniteTransport(Work|Batch)\b/g, "SiTransport$1")
    .replace(/\bfiniteWork(Reset|Reject)?\b/g, "siWork$1");
}
