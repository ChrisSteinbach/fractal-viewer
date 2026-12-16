/**
 * The Surface mode gate as a pure derivation: document in,
 * `{status, note, kind, recovery?}` out — `legend-spec.ts`'s pattern applied to the
 * app's most consequential branch, so the routing across five analyzers is
 * TESTABLE instead of living as an untestable closure inside `main()`.
 * `main.ts`'s `refreshSurfaceEligibility` is now one call into this plus one
 * `ui.setSurfaceEligibility(...)`, and every decision leaf — which gate wins,
 * which cap applies, which sentence the user reads — is pinned by
 * `surface-eligibility.test.ts` over the shipped presets.
 *
 * This is the first slice of unifying the gate with `surfaceSession.start`'s
 * OWN re-derivation of the same routing (which still infers the escape4 and
 * bulb arms by elimination rather than by gate); the `kind` field exists so
 * that second slice can consume the one shared answer instead of
 * re-classifying.
 */

import { systemPartsAreNonFlat, toTransform4 } from "../fractal/affine4";
import { analyzeBulbSystem } from "../fractal/bulb-de";
import {
  analyzeFiniteSolidGeneral,
  analyzeFiniteSolidSystem,
  resolveFiniteSolid,
} from "../fractal/finite-solid";
import type { FiniteSolidAuthored } from "../fractal/finite-solid";
import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import {
  analyzeSphairahedronSystem,
  resolveSphairahedron,
} from "../fractal/sphairahedron";
import type {
  SphairahedronAuthored,
  SphairahedronConstruction,
} from "../fractal/sphairahedron";
import { analyzeEscapeSystem, systemHasPowerLink } from "../fractal/escape-de";
import { analyzeEscapeSystem4 } from "../fractal/escape-de-4d";
import {
  resolveTwist,
  twistIsTrivial,
  twistWIsNonTrivial,
} from "../fractal/twist";
import type { TwistAuthored, TwistConstruction } from "../fractal/twist";
import { systemHasActiveQSquare } from "../fractal/qjulia-de";
import {
  analyzeSurfaceSystem,
  deHasFolds,
  dedupeScheduleTransforms,
  emitterOnlySurfaceBandRefusal,
  surfaceAllHiddenRefusal,
  transformStageSigmas,
} from "../fractal/surface-de";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import type {
  SurfaceDE,
  SurfaceEligibilityStatus,
} from "../fractal/surface-de";
import {
  analyzeSurfaceSystem4,
  systemFoldShaped4,
  transformStageSigmas4,
} from "../fractal/surface-de-4d";
import {
  buildScheduleTable,
  effectiveSymmetryOrder,
  resolvePlotWeight,
  resolveScheduleDepth,
  systemHasChaos,
  transformHasEmitter,
} from "../fractal/chaos-game";
import { shapeMeshIds, shapeSdfSource } from "../fractal/shapes";
import { resolveSphereInversion } from "../fractal/sphere-inversion";
import type {
  SphereInversionAuthored,
  SphereInversionConstruction,
} from "../fractal/sphere-inversion";
import {
  SPHERE_INVERSION_GLSL_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS,
  sphereInversionFragmentArmLimit,
} from "../fractal/surface-sphere-inversion-gpu";
import type { ShapeSpec } from "../fractal/shapes";
import { TILING_GROUP_INFO, isLatticeTilingSpec } from "../fractal/tiling";
import type { TilingSpec } from "../fractal/tiling";
import type {
  HybridSchedule,
  ShapeTrap,
  SymmetryParams,
  Transform,
} from "../fractal/types";
import { MAX_AUTHORED_SHAPE_SOURCE_BYTES } from "./authored-shape";
import { sphereInversionGlassAdmission } from "./surface-optics-backend";
import type { AppState, RenderMode } from "./state";
import {
  SURFACE_MAX_MAPS,
  SURFACE_MAX_RECORDS,
} from "./surface-system-program";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import { SURFACE_COMPUTE_MAX_MAPS } from "../fractal/surface-de-gpu";

/**
 * The renderer family the document routes to if Surface is entered — the
 * vocabulary `surface-compute.ts`'s `SurfaceComputeTarget` uses, minus the
 * engine split (compute vs fragment is a machine question, not a document
 * one). `null` exactly when the status is `"ineligible"`: a refused document
 * routes nowhere.
 */
export type SurfaceRouteKind =
  | "ifs"
  | "escape"
  | "bulb"
  | "ifs4"
  | "escape4"
  | "sphereInversion"
  | "sphereInversion4"
  | "finiteSolid"
  | "finiteSolid4"
  | "menger"
  | "menger4"
  | "sphairahedron"
  | "sphairahedron4";

/** A narrowly-scoped action the mode gate can offer to resolve the refusal
 * it is currently disclosing. This is structured analyzer output, never
 * inferred by matching user-facing prose. */
export type SurfaceEligibilityRecovery =
  "disableShapeTrapGeometry" | "includeCondensationRoot";

export interface SurfaceEligibilityResult {
  status: SurfaceEligibilityStatus;
  /** The user-facing sentence beside the gate — `null` for a clean pass. */
  note: string | null;
  kind: SurfaceRouteKind | null;
  recovery?: SurfaceEligibilityRecovery;
  /** The route shades EVERY map with its own material — the general Glass
   * solid's per-map media — where the other finite route (a shaped preset
   * grid) reads the head map's alone. Absent = the route kind decides. */
  perMapMaterials?: true;
}

/**
 * The document fields that decide whether Surface has a truthful route.
 * This is intentionally the Surface-relevant projection of a full scene
 * snapshot: view poses and transient machine state cannot
 * change which mathematical object the document describes. That boundary is
 * why the tiling block's OTHER two combination refusals are NOT here: the
 * derivation does not know balloon-ness (a session flag, refused at the
 * session door) or the 4D slice thickness (a view pose — the contract's
 * "tiled 4D sessions run slice 0" refusal lives at the routing seam, where
 * `fourDView.sliceThickness` is live). This module refuses what the DOCUMENT
 * alone proves; the routing seam refuses what only the session knows.
 */
export interface SurfaceEligibilityDocument {
  transforms: Transform[];
  finalTransform?: Transform | null;
  symmetry: SymmetryParams;
  schedule?: HybridSchedule | null;
  shapeTrap?: ShapeTrap | null;
  tiling?: TilingSpec | null;
  condensationDepthBand?: CondensationDepthBand;
  sphereInversion?: SphereInversionAuthored | null;
  finiteSolid?: FiniteSolidAuthored | null;
  chainTwist?: TwistAuthored | null;
  mengerTwist?: MengerTwistAuthored | null;
  sphairahedron?: SphairahedronAuthored | null;
}

/**
 * The SPHERE-INVERSION ROUTE. A present block REPLACES the transform system
 * as the Surface subject, so it takes precedence over every other gate and
 * is disjoint from them by construction: the affine/fold, escape and bulb
 * analyzers read a `Transform[]`, and nothing a transform list says reaches
 * this route (`sphere-inversion.ts`'s representation verdict). Its dimension
 * is the arrangement's (`scene-dimension.ts`), carried in the kind:
 * `"sphereInversion"` (3D) or `"sphereInversion4"` (native 4D).
 *
 * COMBINATION POLICY with the scene features, split by OWNERSHIP
 * (`docs/sphere-inversion-gpu.md`'s amendment to decision 3), each lift's
 * shape recorded in `docs/sphere-inversion-family.md`:
 *   - DORMANT, DISCLOSED: state the block's subject REPLACES — the transform
 *     system's kaleidoscope, its final lens and its per-transform finishes.
 *     The document keeps them, the render does not read them, the note says
 *     so, and removing the block restores them untouched. A user should not
 *     have to delete the IFS scene's own settings to render the block. The
 *     hybrid schedule, condensation band, emitters and xaos rows are the
 *     replaced system's structure and are not read either (not disclosed:
 *     nothing about them could be mistaken for a setting of this subject).
 *   - REFUSED (document): renderer composition applied TO the subject that
 *     no certificate covers yet — Space tiling and a shape trap.
 *   - REFUSED (session, {@link sphereInversionSessionRefusal}): Balloon.
 *   - REFUSED AND CLAMPED (session): 4D slice thickness — the slab has no
 *     certificate for this family (`sphere-inversion-de-4d.ts`), so a 4D
 *     session holds it at zero and discloses {@link SPHERE_INVERSION_SLAB_REFUSAL}.
 *   - COMPOSES: the ground plane (it reads only the session ball: the
 *     estimator's origin-centred `boundingRadius`, the full 4D radius in 4D),
 *     authored lighting rigs and supersampling.
 *
 * Every disclosure rides the "degraded" channel, because the Surface gate
 * shows a note only for a degraded or ineligible route: a dormant setting
 * disclosed on an "eligible" result would never reach the user.
 *
 * ENGINE: WebGPU compute (`core: "sphereInv"` / `"sphereInv4"`), preferred.
 * A 3D construction inside the SURFACE_SPHERE_INVERSION fragment arm's block
 * caps falls back to it (`surface-material.ts`, the WGSL core's GLSL twin);
 * every 4D construction and any 3D one past those caps is COMPUTE-ONLY
 * ({@link sphereInversionComputeOnlySubject}), so without compute it is
 * refused with that reason — never handed to a WebGL tracer, which would draw
 * the transform system instead.
 */
function deriveSphereInversionEligibility(
  block: SphereInversionAuthored,
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  shapeTrap: ShapeTrap | null,
  tiling: TilingSpec | null,
  opts: SurfaceEligibilityOptions,
  mengerTwist: MengerTwistAuthored | null = null,
  sphairahedron: SphairahedronAuthored | null = null,
): SurfaceEligibilityResult {
  const resolution = resolveSphereInversion(block);
  if (!resolution.ok) {
    return {
      status: "ineligible",
      note: `Sphere-inversion scene refused: ${resolution.reasons.join("; ")}`,
      kind: null,
    };
  }
  const refusals: string[] = [];
  if (tiling) {
    refusals.push(
      "Space tiling is not available with a sphere-inversion scene (no tiling wrapper certifies its estimator yet)",
    );
  }
  if (shapeTrap) {
    refusals.push(
      "a shape trap is not available with a sphere-inversion scene (the inversion fold has no trap accumulator)",
    );
  }
  if (refusals.length > 0) {
    return {
      status: "ineligible",
      note: `Sphere-inversion scene refused: ${refusals.join("; ")}`,
      kind: null,
    };
  }
  const dim = resolution.construction.dim;
  const computeOnly = sphereInversionComputeOnlySubject(
    resolution.construction,
    block,
  );
  if (!opts.computeAvailable && computeOnly) {
    return {
      status: "ineligible",
      note: `${computeOnly} render on WebGPU compute, which is unavailable here`,
      kind: null,
    };
  }
  const disclosures = [...resolution.eligibility.degradations];
  disclosures.push(
    ...sphereInversionDormantDisclosures(transforms, finalTransform, symmetry),
  );
  // A co-present Menger-carve block is the other subject block — dormant
  // here (the derivation's subject order puts the inversion first), never
  // silently ignored. A co-present sphairahedron block is the third, same
  // treatment.
  if (mengerTwist) {
    disclosures.push(MENGER_DORMANT_ON_SPHERE_INVERSION);
  }
  if (sphairahedron) {
    disclosures.push(SPHAIRAHEDRON_DORMANT_ON_SPHERE_INVERSION);
  }
  if (dim === 4) disclosures.push(SPHERE_INVERSION_SLAB_REFUSAL);
  // Authored glass the routing will not admit renders OPAQUE; say so here,
  // in the admission's own words (the panel's note beside the Material row
  // reads the same answer).
  const glass = sphereInversionGlassAdmission(
    block,
    resolution.construction,
    opts.computeAvailable,
  );
  if (glass && !glass.admitted) {
    disclosures.push(`the scene renders opaque: ${glass.reason}`);
  }
  return {
    status:
      disclosures.length > 0 || resolution.eligibility.status === "degraded"
        ? "degraded"
        : "eligible",
    note: disclosures.length > 0 ? disclosures.join("; ") : null,
    kind: dim === 4 ? "sphereInversion4" : "sphereInversion",
  };
}

/**
 * The ONE routing answer a sphere-inversion fragment arm turns on: the
 * SUBJECT PHRASE of the family's "renders on WebGPU compute" refusal when
 * the WebGL tracers cannot draw this construction, and null when they can.
 * `?surfacegl`, a missing adapter and a device loss fall back to the
 * SURFACE_SPHERE_INVERSION arm exactly when this returns null; otherwise the
 * route is COMPUTE-ONLY — refused at the gate without compute, and exited
 * with a toast on a mid-session loss. Never handed to a WebGL tracer
 * regardless, which would draw the transform system instead of the block.
 *
 * PER CONSTRUCTION, NOT PER DIMENSION, and the distinction is load-bearing
 * rather than pedantic. The arm's std140 block is sized to fixed caps
 * (`sphereInversionFragmentArmLimit`), and while every 3D registry
 * arrangement fits them the two readings agree — so a per-dimension "3D
 * always has an arm" was true by coincidence, not by construction. One 3D
 * arrangement past the generator cap separates them: the gate would admit
 * the session, main.ts would take the WebGL branch, and
 * `setSphereInversionSystem` would throw a RangeError into a render that had
 * already been promised. Asking the construction closes that door before it
 * can open.
 *
 * The wording keeps the gate's family idiom ("X render on WebGPU compute,
 * which is unavailable here") and varies only X, so the 4D sentence is
 * unchanged and a capacity refusal names the CAP the user can act on rather
 * than the dimension, which in 3D would be a non-explanation.
 */
export function sphereInversionComputeOnlySubject(
  construction: Pick<
    SphereInversionConstruction,
    "dim" | "generators" | "seed" | "depth"
  >,
  authored?: SphereInversionAuthored,
): string | null {
  // GLASS the routing would admit is compute-only whatever the construction:
  // the fragment arm draws the family opaque, so falling back to it would
  // render a different object than the one the document authors. Asked with
  // compute ASSUMED, so the answer names the subject rather than the device.
  if (
    authored &&
    sphereInversionGlassAdmission(authored, construction, true)?.admitted
  ) {
    return "sphere-inversion glass scenes";
  }
  const limit = sphereInversionFragmentArmLimit({
    dim: construction.dim,
    generatorCount: construction.generators.length,
    seedCount: construction.seed.length,
  });
  switch (limit) {
    case null:
      return null;
    case "dimension":
      return "native 4D sphere-inversion scenes";
    case "generators":
      return `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_GENERATORS} generators`;
    case "seedMembers":
      return `sphere-inversion scenes with more than ${SPHERE_INVERSION_GLSL_MAX_SEED_MEMBERS} seed members`;
  }
}

/**
 * The DORMANT half of the ownership split: which replaced-system settings
 * the document carries but a sphere-inversion render does not read, one
 * clause each. Shared by the Surface gate's note and the panel's
 * beside-the-control notes so the wording cannot drift between them.
 */
export function sphereInversionDormantDisclosures(
  transforms: readonly Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
): string[] {
  const dormant: string[] = [];
  if (symmetry.order > 1) {
    dormant.push(SPHERE_INVERSION_DORMANT_KALEIDOSCOPE);
  }
  if (finalTransform) {
    dormant.push(SPHERE_INVERSION_DORMANT_LENS);
  }
  if (transforms.some((t) => t.finish !== undefined)) {
    dormant.push(SPHERE_INVERSION_DORMANT_FINISHES);
  }
  return dormant;
}

export const SPHERE_INVERSION_DORMANT_KALEIDOSCOPE =
  "the kaleidoscope is not read (the arrangement carries its own symmetry)";
export const SPHERE_INVERSION_DORMANT_LENS =
  "the final transform lens is not read";
export const SPHERE_INVERSION_DORMANT_FINISHES =
  "per-transform finishes are not read";

/** The 4D slab refusal every sphere-inversion disclosure shares — the
 * thickness row's note and the gate's. */
export const SPHERE_INVERSION_SLAB_REFUSAL =
  "slice thickness is held at zero: a thick slice has no certified estimator for sphere-inversion scenes";

/** The Menger-carve route's shared wordings — the gate's refusals and the
 * dormant clauses the panel repeats beside its section (one definition, so
 * the wording cannot drift between them). */
export const MENGER_REFUSAL_TILING =
  "Space tiling is not available with a Menger carve (no tiling wrapper certifies a carve estimator yet)";
export const MENGER_REFUSAL_TRAP =
  "a shape trap is not available with a Menger carve (the carve has no trap accumulator)";
export const MENGER_DORMANT_KALEIDOSCOPE =
  "the kaleidoscope is not read (the carve is unsymmetrised)";
export const MENGER_DORMANT_LENS = "the final transform lens is not read";
export const MENGER_DORMANT_FINISHES = "per-transform finishes are not read";
export const MENGER_DORMANT_CHAIN_TWIST =
  "the chain twist composes with an escape-time chain, which this document is not — the carve applies its own twist";
export const MENGER_DORMANT_ON_SPHERE_INVERSION =
  "the co-present Menger-carve block is dormant here — the sphere inversion is the subject";
export const MENGER_BALLOON_REFUSAL =
  "Balloon is not available with a Menger carve: no balloon certificate covers the carve estimator yet";
export const MENGER_SLAB_REFUSAL =
  "slice thickness is held at zero: a thick slice has no certified cover for the carve estimator";

/** The SPHAIRAHEDRON ROUTE's shared wordings — the gate's refusals, the
 * dormant clauses and the session refusals (one definition each, so the
 * gate's note and the panel's beside-the-control notes cannot drift). The
 * block REPLACES the transform system as the subject (the sphere-inversion
 * and Menger-carve precedent, checked after both — the derivation's shipped
 * subject order), so its combination policy is theirs verbatim. */
export const SPHAIRAHEDRON_REFUSAL_TILING =
  "Space tiling is not available with a sphairahedron (no tiling wrapper certifies a fold estimator yet)";
export const SPHAIRAHEDRON_REFUSAL_TRAP =
  "a shape trap is not available with a sphairahedron (the fold scan has no trap accumulator)";
export const SPHAIRAHEDRON_DORMANT_KALEIDOSCOPE =
  "the kaleidoscope is not read (the construction carries its own face symmetry)";
export const SPHAIRAHEDRON_DORMANT_LENS =
  "the final transform lens is not read";
export const SPHAIRAHEDRON_DORMANT_FINISHES =
  "per-transform finishes are not read";
export const SPHAIRAHEDRON_DORMANT_ON_MENGER =
  "the co-present sphairahedron block is dormant here — the Menger carve is the subject";
export const SPHAIRAHEDRON_DORMANT_ON_SPHERE_INVERSION =
  "the co-present sphairahedron block is dormant here — the sphere inversion is the subject";
export const SPHAIRAHEDRON_SLAB_REFUSAL =
  "slice thickness is held at zero: a thick slice has no segment certificate for the sphairahedron's scan fold";
export const SPHAIRAHEDRON_BALLOON_SESSION_REASON =
  "Balloon is not available with a sphairahedron scene.";

/**
 * The FINITE-SOLID ROUTE. Unlike a sphere-inversion block, the finite-solid
 * block does NOT replace the transform system — it reroutes it. A SHAPED
 * block (`{shape, level}`, the presets' vocabulary): the document's maps
 * must BE the shipped construction's level-1 map set
 * (`analyzeFiniteSolidSystem` refuses edited maps by values and signs), and
 * the block authors which construction and displayed level. A GENERAL block
 * (`{level}` alone, the panel's vocabulary): the document's own maps build
 * the word tree (`analyzeFiniteSolidGeneral`), the scene's dimension
 * deciding 3D/4D. The block takes precedence over the affine/fold, escape
 * and bulb gates because those would march the construction's attractor —
 * the limit set — while the finite route marches the level-N SOLID, the
 * object the optical transport's exact DDA is co-extensive with.
 *
 * COMBINATION POLICY: refused (document) — Space tiling (the mirrored
 * copies are not the construction), a shape trap, and a hybrid schedule
 * (the B maps would move the subject off the bare construction); refused
 * outright by the analyzer — kaleidoscopes above order 1, warping finals,
 * per-map variations/emitters/chaos rows (shaped blocks also refuse
 * posts), and (general) maps that fail to contract or collapse a
 * direction, or whose fixed points span less than the scene's dimension —
 * the general word tree admits rotations, shears and post-affines.
 * COMPOSES — the ground plane, authored
 * finishes on the head map (the kernels' one shade slot), and the optical
 * transport through the finite DDA backend. ENGINE: WebGPU compute only —
 * no fragment arm exists for the finite cores (the escape4 verdict one
 * family over), so without compute the route is refused, never handed to a
 * WebGL tracer that would draw the attractor.
 */
/**
 * The MENGER-CARVE ROUTE — the second subject-replacing block
 * (`menger-twist.ts`'s authored form), checked after the sphere-inversion
 * branch (the derivation's shipped subject order). The block REPLACES the
 * transform system as the subject: the maps render nothing under it (a
 * flat placeholder), the route always names the different object (the
 * degraded channel's rule), and the block's own `w` extension decides the
 * dimension — `menger` (3D) or `menger4` (the 4D hyper-Menger), with the
 * scene's own flatness irrelevant to the routing.
 *
 * COMBINATION POLICY (the sphere-inversion gate's shape): refused
 * (document) — Space tiling and a shape trap, no wrapper/accumulator
 * certificate covers the carve yet; disclosed DORMANT — the kaleidoscope,
 * the final lens, per-transform finishes and a live chain twist (the
 * carve applies its OWN twist, the block's); the resolver's refusals
 * surface verbatim, refused included, since the block is the subject and
 * nothing renders beside it. COMPOSES — the ground plane. SESSION
 * refusals (not this gate's): the balloon and the 4D slab
 * ({@link MENGER_BALLOON_REFUSAL} / {@link MENGER_SLAB_REFUSAL} — the
 * carve estimator has neither certificate yet). ENGINE: the 3D route
 * PREFERS compute (core:"menger") and falls back to the tiny
 * SURFACE_MENGER fragment arm; the 4D route is COMPUTE-ONLY (no 4D
 * fragment arm exists — the escape4 verdict), refused without compute.
 */
function deriveMengerEligibility(
  block: MengerTwistAuthored,
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  tiling: TilingSpec | null,
  shapeTrap: ShapeTrap | null,
  opts: SurfaceEligibilityOptions,
  chainTwist: TwistAuthored | null,
  sphairahedron: SphairahedronAuthored | null = null,
): SurfaceEligibilityResult {
  const resolution = resolveMengerTwist(block);
  if (!resolution.ok) {
    return {
      status: "ineligible",
      note: `Menger carve refused: ${resolution.reasons.join("; ")}`,
      kind: null,
    };
  }
  const refusals: string[] = [];
  if (tiling) {
    refusals.push(MENGER_REFUSAL_TILING);
  }
  if (shapeTrap) {
    refusals.push(MENGER_REFUSAL_TRAP);
  }
  if (refusals.length > 0) {
    return {
      status: "ineligible",
      note: `Menger carve refused: ${refusals.join("; ")}`,
      kind: null,
    };
  }
  // A refused chain twist is refused outright — the document carries a
  // block the resolver cannot read, whatever renders.
  const twist = chainTwistGate(chainTwist);
  if (twist.verdict === "refused") {
    return {
      status: "ineligible",
      note: `chain twist refused: ${twist.reasons.join("; ")}`,
      kind: null,
    };
  }
  const dim = resolution.construction.dim;
  // No 4D fragment arm exists (the escape4 verdict one family over), so
  // without compute the 4D route refuses rather than handing the session
  // to a tracer that cannot draw it.
  if (dim === 4 && !opts.computeAvailable) {
    return {
      status: "ineligible",
      note: "the 4D hyper-Menger renders on WebGPU compute, which is unavailable here",
      kind: null,
    };
  }
  const dormant: string[] = [];
  if (symmetry.order > 1) {
    dormant.push(MENGER_DORMANT_KALEIDOSCOPE);
  }
  if (finalTransform) {
    dormant.push(MENGER_DORMANT_LENS);
  }
  if (transforms.some((t) => t.finish !== undefined)) {
    dormant.push(MENGER_DORMANT_FINISHES);
  }
  if (twist.verdict === "live") {
    dormant.push(MENGER_DORMANT_CHAIN_TWIST);
  }
  if (sphairahedron) {
    dormant.push(SPHAIRAHEDRON_DORMANT_ON_MENGER);
  }
  const baseNote =
    dim === 4
      ? "Menger carve render: the block's w extension lifts the sponge to the 4D hyper-Menger, whose w-slice Surface marches through its own carve estimator rather than an IFS attractor."
      : "Menger carve render: Surface marches the twisted mod-Menger sponge through its own carve estimator rather than an IFS attractor.";
  return {
    status: "degraded",
    note: dormant.length > 0 ? `${baseNote} ${dormant.join("; ")}.` : baseNote,
    kind: dim === 4 ? "menger4" : "menger",
  };
}

/**
 * The SPHAIRAHEDRON ROUTE — the third subject-replacing block
 * (`sphairahedron.ts`'s authored form), checked after the sphere-inversion
 * and Menger-carve branches (the derivation's shipped subject order, pure
 * addition: a co-presence under either earlier subject discloses the block
 * dormant rather than reordering anything). The block REPLACES the
 * transform system as the subject: the maps render nothing under it, the
 * route always names the different object (the degraded channel's rule),
 * and the construction's dimension decides — `sphairahedron` (3D) or
 * `sphairahedron4` (the tetra lift), refused blocks included via
 * `sphairahedronAuthoredDimension`'s repair-never-flips rule living one
 * layer down (the scene dimension reads the same family field).
 *
 * COMBINATION POLICY (the two earlier subject blocks' shape): refused
 * (document) — Space tiling and a shape trap, no wrapper or accumulator
 * certificate covers the scan fold yet; disclosed DORMANT — the
 * kaleidoscope, the final lens and per-transform finishes (a co-present
 * Menger-carve block never reaches this route: the derivation's order
 * routes it to the carve first, which discloses the sphairahedron block
 * dormant in its own note). COMPOSES — the ground plane (the infinite families'
 * limit set is their own parabolic fixed plane, so the floor is the
 * horizon presentation) and authored lighting rigs; Balloon is REFUSED at
 * the session door (the union bound composes a heuristic, not a certified
 * bound — the forward families' own reason) and the 4D slab at any
 * thickness (a segment through an inversion bends; no certificate —
 * {@link SPHAIRAHEDRON_SLAB_REFUSAL}, disclosed here and enforced at
 * pack). ENGINE: the 3D route PREFERS compute (`core: "sphaira"`) and
 * falls back to the SURFACE_SPHAIRA fragment arm; the 4D route is
 * COMPUTE-ONLY (no 4D fragment arm exists — the escape4 verdict, three
 * families running), refused without compute.
 */
function deriveSphairahedronEligibility(
  block: SphairahedronAuthored,
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  shapeTrap: ShapeTrap | null,
  tiling: TilingSpec | null,
  opts: SurfaceEligibilityOptions,
): SurfaceEligibilityResult {
  const resolution = resolveSphairahedron(block);
  if (!resolution.ok) {
    return {
      status: "ineligible",
      note: `Sphairahedron scene refused: ${resolution.reasons.join("; ")}`,
      kind: null,
    };
  }
  const refusals: string[] = [];
  if (tiling) {
    refusals.push(SPHAIRAHEDRON_REFUSAL_TILING);
  }
  if (shapeTrap) {
    refusals.push(SPHAIRAHEDRON_REFUSAL_TRAP);
  }
  if (refusals.length > 0) {
    return {
      status: "ineligible",
      note: `Sphairahedron scene refused: ${refusals.join("; ")}`,
      kind: null,
    };
  }
  const construction: SphairahedronConstruction = resolution.construction;
  const analysis = analyzeSphairahedronSystem(construction);
  if (analysis.status === "ineligible") {
    return {
      status: "ineligible",
      note: `Sphairahedron scene refused: ${analysis.reasons.join("; ")}`,
      kind: null,
    };
  }
  const dim = construction.dim;
  // No 4D fragment arm exists (the escape4 verdict, three families
  // running), so without compute the 4D route refuses rather than handing
  // the session to a tracer that cannot draw it.
  if (dim === 4 && !opts.computeAvailable) {
    return {
      status: "ineligible",
      note: "4D sphairahedra render on WebGPU compute, which is unavailable here",
      kind: null,
    };
  }
  const dormant: string[] = [];
  if (symmetry.order > 1) {
    dormant.push(SPHAIRAHEDRON_DORMANT_KALEIDOSCOPE);
  }
  if (finalTransform) {
    dormant.push(SPHAIRAHEDRON_DORMANT_LENS);
  }
  if (transforms.some((t) => t.finish !== undefined)) {
    dormant.push(SPHAIRAHEDRON_DORMANT_FINISHES);
  }
  if (dim === 4) dormant.push(SPHAIRAHEDRON_SLAB_REFUSAL);
  const baseNote =
    dim === 4
      ? "Sphairahedron render: Surface marches the w-slice of the tetra lift's limit set through its own fold estimator rather than an IFS attractor."
      : "Sphairahedron render: Surface marches the sphairahedron's limit set through its own fold estimator rather than an IFS attractor.";
  const degradations = [...analysis.degradations, ...dormant];
  return {
    status: "degraded",
    note:
      degradations.length > 0
        ? `${baseNote} ${degradations.join("; ")}.`
        : baseNote,
    kind: dim === 4 ? "sphairahedron4" : "sphairahedron",
  };
}

/** The disclosure of a route with no per-map descent: an escape-time orbit
 * visits every link, and the glass solid is the union of every cell, so
 * neither has a map's own piece to hide. */
export const SURFACE_OPACITY_UNREAD =
  "Transform Opacity is not read here: every transform shapes one object.";

/** `note` plus {@link SURFACE_OPACITY_UNREAD} where an active transform
 * authors an opacity below 1. */
function withOpacityDisclosure(
  note: string,
  transforms: readonly Transform[],
): string {
  return transforms.some(
    (t) => (t.weight ?? 1) > 0 && resolvePlotWeight(t.opacity) < 1,
  )
    ? `${note} ${SURFACE_OPACITY_UNREAD}`
    : note;
}

function deriveFiniteSolidEligibility(
  block: FiniteSolidAuthored,
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  shapeTrap: ShapeTrap | null,
  tiling: TilingSpec | null,
  schedule: HybridSchedule | null,
  opts: SurfaceEligibilityOptions,
): SurfaceEligibilityResult {
  const resolution = resolveFiniteSolid(block);
  if (!resolution.ok) {
    return {
      status: "ineligible",
      note: `Finite-solid scene refused: ${resolution.reasons.join("; ")}`,
      kind: null,
    };
  }
  // Surface never draws the depth lift's plotted-point offsets
  // (scene-dimension.ts), so the lift is not a dimension input here.
  const fourD = systemPartsAreNonFlat(
    transforms,
    finalTransform,
    symmetry,
    null,
  );
  const value = resolution.value;
  if (value.kind === "shaped") {
    // The construction names the dimension; the document must agree. A
    // mismatch means the maps were edited away from the block's construction,
    // and rendering either object would lie about the other.
    const shape = value.shape;
    if (shape === "hyperMenger" && !fourD) {
      return {
        status: "ineligible",
        note: "Finite-solid scene refused: the hyper-Menger construction is native 4D, but this document's maps are flat — restore the maps' w offsets or choose the 3D Menger.",
        kind: null,
      };
    }
    if (shape === "menger" && fourD) {
      return {
        status: "ineligible",
        note: "Finite-solid scene refused: the 3D Menger construction is flat, but this document reaches into 4D — remove the w extension or choose the hyper-Menger.",
        kind: null,
      };
    }
  }
  const refusals: string[] = [];
  if (tiling) {
    refusals.push(
      "Space tiling is not available with a finite-solid scene (the mirrored copies are not the document's construction)",
    );
  }
  if (shapeTrap) {
    refusals.push(
      "a shape trap is not available with a finite-solid scene (the escape family's forward-orbit channel)",
    );
  }
  if (scheduleRecordCount(schedule) > 0) {
    refusals.push(
      "a hybrid schedule is not available with a finite-solid scene (the construction is the bare affine maps)",
    );
  }
  if (refusals.length > 0) {
    return {
      status: "ineligible",
      note: `Finite-solid scene refused: ${refusals.join("; ")}`,
      kind: null,
    };
  }
  if (value.kind === "shaped") {
    const analysis = analyzeFiniteSolidSystem(
      transforms,
      finalTransform,
      symmetry,
      value.shape,
      value.level,
    );
    if (analysis.status === "ineligible") {
      return {
        status: "ineligible",
        note: `Finite-solid scene refused: ${analysis.reasons.join("; ")}`,
        kind: null,
      };
    }
  } else {
    // The general admission takes the SCENE's dimension: the word tree is
    // the document's own maps, so there is no construction to disagree with.
    const analysis = analyzeFiniteSolidGeneral(
      transforms,
      finalTransform,
      symmetry,
      value.level,
      fourD ? 4 : 3,
    );
    if (analysis.status === "ineligible") {
      return {
        status: "ineligible",
        note: `Finite-solid scene refused: ${analysis.reasons.join("; ")}`,
        kind: null,
      };
    }
  }
  if (!opts.computeAvailable) {
    return {
      status: "ineligible",
      note: "finite-solid scenes render on WebGPU compute, which is unavailable here",
      kind: null,
    };
  }
  if (value.kind === "shaped") {
    const dim = value.shape === "hyperMenger" ? 4 : 3;
    return {
      status: "degraded",
      note: withOpacityDisclosure(
        `Finite-solid render: Surface marches the level-${value.level} ${dim === 4 ? "hyper-Menger" : "Menger"} solid, not the IFS attractor.`,
        transforms,
      ),
      kind: dim === 4 ? "finiteSolid4" : "finiteSolid",
    };
  }
  return {
    status: "degraded",
    note: withOpacityDisclosure(
      `Word-tree render: Surface marches the level-${value.level} glass solid, not the IFS attractor.`,
      transforms,
    ),
    kind: fourD ? "finiteSolid4" : "finiteSolid",
    perMapMaterials: true,
  };
}

/**
 * The session-level half of the combination policy
 * ({@link deriveSphereInversionEligibility}'s module doc): what only the
 * session knows. Balloon is REFUSED — the union bound would compose this
 * estimator through an inversion whose inner query must run at cutoff 0 (its
 * sub-cutoff returns are decision values, never distances), and a ball seed
 * reaching the balloon centre swallows the camera exactly as the forward
 * families' interiors do; neither is measured. Returns the refusal, or
 * `null` when the session may proceed.
 */
export function sphereInversionSessionRefusal(session: {
  balloonEcho: boolean;
}): string | null {
  return session.balloonEcho
    ? `${SPHERE_INVERSION_BALLOON_SESSION_REASON} Turn Balloon off to enter Surface.`
    : null;
}

/** Why Balloon is refused in a sphere-inversion scene — the session door's
 * toast names the refusal and the action beside it; the in-session Balloon
 * row carries the panel's canonical dormancy reason
 * (`sphere-inversion-controls.ts`'s `SPHERE_INVERSION_DORMANT_REASON`). */
export const SPHERE_INVERSION_BALLOON_SESSION_REASON =
  "Balloon is not available with a sphere-inversion scene.";

/**
 * The sphairahedron route's session-level half: Balloon is REFUSED — the
 * balloon's union bound composes the session's estimator and needs it
 * far-field SOUND outside the echo ball, and the sphairahedron's
 * accumulated-Jacobian estimate is a heuristic (the forward families' own
 * reason; the infinite families are additionally unbounded, so no
 * enclosing-ball echo exists at all). Returns the refusal, or `null` when
 * the session may proceed.
 */
export function sphairahedronSessionRefusal(session: {
  balloonEcho: boolean;
}): string | null {
  return session.balloonEcho
    ? `${SPHAIRAHEDRON_BALLOON_SESSION_REASON} Turn Balloon off to enter Surface.`
    : null;
}

/**
 * The render-mode half of the family's per-mode verdict
 * (`docs/sphere-inversion-family.md`): Flame and Solid have no
 * representation that draws a block's seed orbit, so a document carrying a
 * block refuses both, in 3D and 4D alike; Points draws the exact boundary
 * sample and Surface traces the estimator. A PRESENT block refuses whether or
 * not it resolves — a refused block is still the scene's subject, and drawing
 * the preserved transforms instead would show a different object. Returns the
 * reason (the disabled mode buttons' tooltip and every refused door's toast),
 * or `null` when `mode` may be entered.
 */
export function sphereInversionRenderModeRefusal(
  block: SphereInversionAuthored | null | undefined,
  mode: RenderMode,
): string | null {
  if (block === null || block === undefined) return null;
  if (mode !== "flame" && mode !== "solid") return null;
  return "Flame and Solid are unavailable for a sphere-inversion scene. Use Points or Surface.";
}

/**
 * The sphairahedron block's render-mode verdict — the sphere-inversion
 * helper's twin one family over, with the family's own Points difference:
 * Points draws the FINITE constructions' limit set (the inverse-iteration
 * walk, `sphairahedron-sample.ts`), so the refusal covers Flame and Solid
 * only, whether or not the block resolves (a refused block is still the
 * scene's subject, and drawing the preserved transforms instead would show
 * a different object).
 */
export function sphairahedronRenderModeRefusal(
  block: SphairahedronAuthored | null | undefined,
  mode: RenderMode,
): string | null {
  if (block === null || block === undefined) return null;
  if (mode !== "flame" && mode !== "solid") return null;
  return "Flame and Solid are unavailable for a sphairahedron scene. Use Points or Surface.";
}

/**
 * The subject families' Flame/Solid refusal COMPOSITE — the one answer both
 * consumers of the shared mode buttons read: `switchRenderMode`'s door
 * (the toast on a refused entry) and the buttons' disable state (the
 * affordance that must agree with the door). The first subject family in
 * the derivation's order that refuses the mode names the reason; the Menger
 * carve refuses neither mode. Extracted when the sphaira family's setter
 * and the sphere-inversion one were found fighting over the same buttons —
 * each wrote its own note, the later sync's null re-enabled what the
 * earlier refusal had disabled, and the door held while the affordance
 * lied (the si gate's toast phase caught it).
 */
export function subjectRenderModeRefusal(
  sphereInversion: SphereInversionAuthored | null | undefined,
  sphairahedron: SphairahedronAuthored | null | undefined,
  mode: RenderMode,
): string | null {
  return (
    sphereInversionRenderModeRefusal(sphereInversion, mode) ??
    sphairahedronRenderModeRefusal(sphairahedron, mode)
  );
}

/** The one machine fact the document cannot answer (module doc and
 * {@link deriveSurfaceEligibility}). */
export interface SurfaceEligibilityOptions {
  computeAvailable: boolean;
}

/**
 * The complete backend set shipped by the product, independent of which
 * backend happens to be available on this device right now. A value of
 * `true` here does NOT claim that the current browser has WebGPU; it asks the
 * shared derivation whether the document has a correct Surface route on any
 * supported product backend. The ordinary mode button and render-session
 * door continue to pass their live machine capability instead.
 */
const COMPLETE_SURFACE_PRODUCT_CAPABILITIES = {
  computeAvailable: true,
} as const;

/** Eligible and degraded routes are both renderable; only ineligible means
 * that Surface has no truthful route for this document. */
export function surfaceEligibilityHasRoute(
  result: SurfaceEligibilityResult,
): boolean {
  return result.status !== "ineligible";
}

/**
 * Maximum aggregate UTF-8 payload contributed by active authored shape-SDF
 * functions to either Surface shader dialect. This is deliberately below a
 * driver's whole-program cliff: the fixed tracer still needs its own source
 * headroom, and both GLSL and WGSL must pass the same document gate.
 */
export const SURFACE_SHAPE_SOURCE_BUDGET_BYTES =
  MAX_AUTHORED_SHAPE_SOURCE_BYTES;

interface ShapeSourceBytes {
  bytes: number;
  error: string | null;
}

const shapeSourceEncoder = new TextEncoder();
interface CachedShapeSourceBytes {
  fingerprint: string;
  entries: Map<string, ShapeSourceBytes>;
}
const shapeSourceBytesCache = new WeakMap<ShapeSpec, CachedShapeSourceBytes>();

function sourceShapeFingerprint(shape: ShapeSpec): string | null {
  try {
    return JSON.stringify(shape);
  } catch {
    return null;
  }
}

/** Measure the exact production identifier: shapeSdfSource repeats it in
 * helper names and call sites, so a short placeholder materially underprices
 * a large eight-part function. Cache entries carry a content fingerprint so
 * a mutated public ShapeSpec cannot retain stale eligibility. */
function shapeSourceBytes(
  shape: ShapeSpec,
  dialect: "glsl" | "wgsl",
  name: string,
): ShapeSourceBytes {
  const fingerprint = sourceShapeFingerprint(shape);
  const cacheKey = `${dialect}:${name}`;
  let cached = shapeSourceBytesCache.get(shape);
  if (fingerprint !== null && cached?.fingerprint === fingerprint) {
    const entry = cached.entries.get(cacheKey);
    if (entry) return entry;
  } else {
    cached = undefined;
  }
  let result: ShapeSourceBytes;
  try {
    result = {
      bytes: shapeSourceEncoder.encode(
        shapeSdfSource(shape, dialect, name, { meshIndex: () => 23 }),
      ).byteLength,
      error: null,
    };
  } catch (error) {
    result = {
      bytes: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (fingerprint !== null) {
    const entries = cached?.entries ?? new Map<string, ShapeSourceBytes>();
    entries.set(cacheKey, result);
    shapeSourceBytesCache.set(shape, { fingerprint, entries });
  }
  return result;
}

function activeEmitterShapes(transforms: Transform[]): ShapeSpec[] {
  const shapes: ShapeSpec[] = [];
  for (const transform of transforms) {
    if ((transform.weight ?? 1) <= 0 || !transformHasEmitter(transform)) {
      continue;
    }
    // Surface consumes the shape's distance function, not its point sampler:
    // an imported intersection emitter still contributes active shader
    // source even though point/flame/solid modes use the ordinary-map
    // fallback disclosed by emitterSamplerCapability.
    shapes.push(transform.emitter!);
  }
  return shapes;
}

function surfaceShapeSourceRefusal(
  result: SurfaceEligibilityResult,
  shapes: readonly ShapeSpec[],
  tiling: TilingSpec | null = null,
): string | null {
  let glsl = 0;
  let wgsl = 0;
  const add = (
    shape: ShapeSpec,
    dialect: "glsl" | "wgsl",
    name: string,
  ): string | null => {
    const measured = shapeSourceBytes(shape, dialect, name);
    if (measured.error !== null) {
      return `Surface cannot generate authored custom-shape ${dialect.toUpperCase()} source: ${measured.error}`;
    }
    if (dialect === "glsl") glsl += measured.bytes;
    else wgsl += measured.bytes;
    return null;
  };

  if (result.kind === "ifs" || result.kind === "ifs4") {
    // GLSL structurally deduplicates functions; WGSL emits once per base
    // emitter shade slot. Symmetry copies add records but no source bodies.
    const uniqueGlsl: ShapeSpec[] = [];
    const seen = new Set<string>();
    shapes.forEach((shape, index) => {
      const fingerprint = sourceShapeFingerprint(shape);
      const key = fingerprint ?? `uncacheable:${index}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueGlsl.push(shape);
      }
    });
    const glslPrefix =
      result.kind === "ifs4" ? "condensation4Sdf" : "condensationSdf";
    for (let index = 0; index < uniqueGlsl.length; index += 1) {
      const error = add(uniqueGlsl[index], "glsl", `${glslPrefix}${index}`);
      if (error) return error;
    }
    for (let index = 0; index < shapes.length; index += 1) {
      const error = add(shapes[index], "wgsl", `condensationShape${index}`);
      if (error) return error;
    }
  } else {
    for (const shape of shapes) {
      const glslError = add(shape, "glsl", "surfaceTrapSdf");
      if (glslError) return glslError;
      const wgslError = add(shape, "wgsl", "trapShapeSdf");
      if (wgslError) return wgslError;
    }
  }
  // The tiling wrapper owns a distinct function in both dialects. Price it
  // under its production identifier rather than folding it into the
  // emitter/trap list above: identical authored specs still emit two bodies
  // because they live in independent compile-gated consumers.
  if (tiling?.clip) {
    const glslError = add(tiling.clip, "glsl", "tilingClipSdf");
    if (glslError) return glslError;
    const wgslError = add(tiling.clip, "wgsl", "tilingClipSdf");
    if (wgslError) return wgslError;
  }
  if (
    glsl <= SURFACE_SHAPE_SOURCE_BUDGET_BYTES &&
    wgsl <= SURFACE_SHAPE_SOURCE_BUDGET_BYTES
  ) {
    return null;
  }
  return (
    `Authored custom-shape source needs ${glsl} GLSL bytes and ${wgsl} WGSL bytes; ` +
    `Surface allows at most ${SURFACE_SHAPE_SOURCE_BUDGET_BYTES} bytes in each dialect`
  );
}

function withSurfaceShapeSourceBudget(
  result: SurfaceEligibilityResult,
  shapes: readonly ShapeSpec[],
  tiling: TilingSpec | null = null,
): SurfaceEligibilityResult {
  // The tiling clip is a baked SDF on BOTH renderer paths, beside an IFS
  // session's condensation shapes or a forward session's color trap. Price
  // the aggregate program rather than admitting two individually legal
  // authored blocks whose combined source crosses the shared ceiling.
  const refusal = surfaceShapeSourceRefusal(result, shapes, tiling);
  return refusal === null
    ? result
    : { status: "ineligible", note: refusal, kind: null };
}

/**
 * qsquare's complement, the ONE copy: a quaternion square renders as a LINK
 * in an escape-time chain, so both the 3D and 4D refusal arms append this
 * clause to name the way out — and a copy-edit that reached only one of the
 * two was exactly the drift the old duplicated literals invited (they were
 * the only duplicated prose in all of main.ts).
 */
const QSQUARE_CHAIN_HINT =
  "a quaternion square renders only as a link in an escape-time chain — give it a map of its own beside a fold";

/** The tracers' slot unit: active maps, on the BARE count in both views
 * (both tracers sweep kaleidoscope sectors instead of expanding them into
 * slots, so order costs nothing). */
function activeMapCount(transforms: Transform[]): number {
  return transforms.filter((t) => (t.weight ?? 1) > 0).length;
}

/** Storage records used by a condensation descent: recursive maps occupy one
 * each, while every active emitter SDF occupies one inverse record per
 * effective symmetry copy (Surface does not need the point sampler). The
 * shade/material side stays one slot per base transform, but the shared
 * GLSL/WGSL record ceiling must price the expanded C0 union explicitly. */
function condensationRecordCount(
  transforms: Transform[],
  symmetry: SymmetryParams,
): number {
  let recursive = 0;
  let emitters = 0;
  transforms.forEach((transform) => {
    if ((transform.weight ?? 1) <= 0) return;
    if (transformHasEmitter(transform)) emitters++;
    else recursive++;
  });
  return (
    recursive +
    emitters * effectiveSymmetryOrder(symmetry.order, transforms.length)
  );
}

function hasActiveEmitter(transforms: Transform[]): boolean {
  return transforms.some(
    (transform) =>
      (transform.weight ?? 1) > 0 && transformHasEmitter(transform),
  );
}

/**
 * Number of B inverse records the scheduled descent must carry. This reads
 * the point engine's prepared-table convention rather than treating
 * `weight > 0` as a second selection definition: when B's weighted table is
 * disabled (unit weights, or the all-zero fallback) every entry is selected
 * uniformly; otherwise only a positive-width cumulative interval contributes
 * support geometry. Duplicate compositions compact exactly as the
 * estimator's own B list does — {@link dedupeScheduleTransforms} — so this
 * count and the wire's record count cannot disagree about a duplicated B.
 */
function scheduleRecordCount(schedule: HybridSchedule | null): number {
  if (resolveScheduleDepth(schedule) === 0 || schedule === null) return 0;
  const table = buildScheduleTable(schedule.transforms);
  const supported: Transform[] = [];
  if (!table.weighted) {
    supported.push(...schedule.transforms);
  } else {
    let previous = 0;
    schedule.transforms.forEach((t, i) => {
      const cumulative = table.cumulative[i];
      if (cumulative > previous) supported.push(t);
      previous = cumulative;
    });
  }
  return dedupeScheduleTransforms(supported).length;
}

/**
 * Whether a 3D IFS session entered on `doc`, built into `de`, runs on
 * WebGPU compute: the session door's choice (`main.ts`), for the live
 * session and for one not yet entered (the Timeline's leg verdicts,
 * `surface-leg-verdict.ts`), so the two cannot disagree. The other kinds
 * need no test: every escape-time, bulb and 4D session is compute-shaped.
 *
 * Fold sessions go to compute: base-map folds or a fold FINAL lens (the
 * kernel wraps either core in descendLens's branch sweep, so the
 * lens-over-affine field class routes here too, off the fragile fold GLSL
 * entirely). Plain affine systems use WebGL's refined estimator and grid
 * unless an authored rig needs compute's separately scheduled surface and
 * mist visibility. A live OPTICS wire prefers compute the same way, but
 * the session's derived materials decide that, so `main.ts` checks it at
 * its call site: the closed-solid backend the routing admits on
 * condensation sessions is a compute capability (the GLSL fallback keeps
 * the lane for a hardware rasterizer, the software strip still strips it).
 * One more clause is CAPACITY, not shape: a system past the WebGL tracer's
 * fixed uniform arrays (the eligibility gate's own records formula, the
 * 24/48 split one dimension down) has NO WebGL arm to fall back to, so it
 * is compute-only past 24 exactly as the 4D sessions are compute-only past
 * theirs, and refused at the gate when compute is unavailable.
 * `computeForced` is the `?surfacecompute` diagnostic hatch.
 */
export function surfaceComputePreferred(
  de: SurfaceDE,
  doc: Pick<AppState, "surface" | "transforms" | "symmetry" | "schedule">,
  computeAvailable: boolean,
  computeForced: boolean,
): boolean {
  return (
    computeAvailable &&
    (deHasFolds(de) ||
      de.foldFinal !== null ||
      computeForced ||
      doc.surface.lighting !== undefined ||
      surfaceDescentRecordCount(
        doc.transforms,
        doc.symmetry,
        doc.schedule ?? null,
      ) > SURFACE_MAX_MAPS)
  );
}

/**
 * The descent record count the tracers' caps price, in both dimensions:
 * active recursive maps plus symmetry-expanded emitter records plus the
 * schedule's B-table records. This is the ONE definition — the records
 * gates below price it, and main.ts's 3D compute-routing seam reads the
 * same function, so the gate that admits a 25..48-record system and the
 * routing that sends it to the only tracer that carries it can never
 * disagree about the count.
 */
export function surfaceDescentRecordCount(
  transforms: Transform[],
  symmetry: SymmetryParams,
  schedule: HybridSchedule | null,
): number {
  return (
    condensationRecordCount(transforms, symmetry) +
    scheduleRecordCount(schedule)
  );
}

/** Trap geometry's deliberately narrower admission inside an otherwise
 * marchable escape-time route. Color trapping is defined for every forward
 * orbit, but pulling a shape SDF back into distance geometry relies on the
 * fold-only chain's conformal derivative scale. Return the exact UI refusal,
 * or null when geometry is off / the active word satisfies that contract. */
export function surfaceTrapGeometryRestriction(
  transforms: Transform[],
  fourD: boolean,
): string | null {
  if (systemHasPowerLink(transforms)) {
    return (
      "Shape-trap geometry requires a fold-only conformal escape chain; " +
      "power maps are unsupported. Turn Geometry off to keep this trap as a color source."
    );
  }
  for (let i = 0; i < transforms.length; i++) {
    const transform = transforms[i];
    if ((transform.weight ?? 1) <= 0) continue;
    const stages = fourD
      ? transformStageSigmas4(toTransform4(transform))
      : transformStageSigmas(transform);
    const ratioOf = (sigmas: { min: number; max: number } | null): number =>
      sigmas === null ? 1 : sigmas.min > 0 ? sigmas.max / sigmas.min : Infinity;
    const ratios = [ratioOf(stages.base), ratioOf(stages.post)];
    const ratio = Math.max(...ratios);
    // Geometry needs a scalar derivative scale, not the inverse-descent
    // gate's looser "conformal-enough" performance class. Rotation and
    // uniform scale resolve to exact equal singular values in both helpers;
    // a tiny numerical allowance covers the eigen solve used only by an
    // authored shear (which remains refused at any meaningful magnitude).
    if (ratio > 1 + 1e-9) {
      return (
        `Shape-trap geometry requires conformal fold links; map ${i + 1} ` +
        `is anisotropic (ratio ${ratio.toFixed(2)}). Turn Geometry off to ` +
        "keep this trap as a color source."
      );
    }
  }
  return null;
}

function trapGeometryRefusal(
  transforms: Transform[],
  shapeTrap: ShapeTrap | null,
  fourD: boolean,
): string | null {
  return shapeTrap?.geometry === true
    ? surfaceTrapGeometryRestriction(transforms, fourD)
    : null;
}

function inverseDescentTrapGeometryRefusal(
  shapeTrap: ShapeTrap | null,
): string | null {
  return shapeTrap?.geometry === true
    ? "Shape-trap geometry is available only on conformal fold-only escape chains; this document routes to the inverse-descent attractor tracer. Turn Geometry off to keep the trap as authored color state."
    : null;
}

/**
 * Classify the document for the Surface gate: the pure marchability analyses
 * (cheap — no bounding probe) plus the tracers' uniform-array caps, routed on
 * the DOCUMENT's flatness — the same predicate `cloudParams` stamps on
 * generation requests, never an async-cached view flag, so the answer tracks
 * edits synchronously. `computeAvailable` is the one machine fact the
 * document cannot answer (no adapter, a latched device loss, or the
 * deliberate `?surfacegl` flag), injected so this stays pure and testable.
 */
/**
 * One chain-twist gate read shared by the three escape-family arms: is the
 * authored block absent/trivial (renders nothing, every arm's default),
 * LIVE (an isometry the chain's own estimator applies between links), or
 * REFUSED (`twist.ts`'s resolver reasons, verbatim — a refused block's
 * unknown keys rode the document and the note names them)? The `w`
 * extension is NOT this helper's verdict: each arm decides what a non-
 * trivial `w` means for it (the 4D chain applies it; the 3D chain and the
 * lone Mandelbulb have no fourth axis and refuse the block outright, per
 * the shared vocabulary's own rule for consumers that cannot carry it).
 */
export function chainTwistGate(
  block: TwistAuthored | null | undefined,
):
  | { verdict: "absent" }
  | { verdict: "live"; construction: TwistConstruction }
  | { verdict: "refused"; reasons: string[] } {
  if (block === null || block === undefined) return { verdict: "absent" };
  const resolution = resolveTwist(block);
  if (!resolution.ok)
    return { verdict: "refused", reasons: resolution.reasons };
  return twistIsTrivial(resolution.construction)
    ? { verdict: "absent" }
    : { verdict: "live", construction: resolution.construction };
}

/** The combination refusals + disclosure a LIVE twist appends, shared by
 * both chain dimensions so the two arms cannot disagree about the policy
 * (the user's re-scope verdict): Space tiling and shape traps are refused —
 * neither instrument's certificate covers a twisted chain yet — and the
 * note DISCLOSES the twist (the panel-ia contract: the route names what it
 * renders differently). */
function chainTwistRefusals(
  tiling: TilingSpec | null,
  shapeTrap: ShapeTrap | null,
): string[] {
  const refusals: string[] = [];
  if (tiling) {
    refusals.push(
      "Space tiling is not available with a chain twist (no tiling wrapper certifies a twisted chain yet)",
    );
  }
  if (shapeTrap) {
    refusals.push(
      "a shape trap is not available with a chain twist (no trap certificate covers a twisted orbit yet)",
    );
  }
  return refusals;
}

const CHAIN_TWIST_DISCLOSURE =
  "the chain twist rotates the orbit point between links";

export function deriveSurfaceEligibility(
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  opts: SurfaceEligibilityOptions,
  schedule: HybridSchedule | null = null,
  shapeTrap: ShapeTrap | null = null,
  tiling: TilingSpec | null = null,
  condensationDepthBand?: CondensationDepthBand,
  sphereInversion: SphereInversionAuthored | null = null,
  finiteSolid: FiniteSolidAuthored | null = null,
  chainTwist: TwistAuthored | null = null,
  mengerTwist: MengerTwistAuthored | null = null,
  sphairahedron: SphairahedronAuthored | null = null,
): SurfaceEligibilityResult {
  // A sphere-inversion block replaces the transform system as the subject:
  // it takes precedence over, and is disjoint from, every gate below. A
  // co-present Menger-carve block — the other subject block — rides along
  // disclosed but dormant (the panel-ia contract: never silently ignored).
  if (sphereInversion) {
    return deriveSphereInversionEligibility(
      sphereInversion,
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      opts,
      mengerTwist,
      sphairahedron,
    );
  }
  // A Menger-carve block is the second subject-replacing block: it takes
  // precedence over every gate below (the transforms render nothing under
  // it), sitting after the sphere-inversion branch — the derivation's
  // shipped subject order, not a new policy.
  if (mengerTwist) {
    return deriveMengerEligibility(
      mengerTwist,
      transforms,
      finalTransform,
      symmetry,
      tiling,
      shapeTrap,
      opts,
      chainTwist,
      sphairahedron,
    );
  }
  // A sphairahedron block is the third subject-replacing block, checked
  // after the sphere-inversion and Menger-carve ones (the derivation's
  // shipped subject order, pure addition — see the route's own doc).
  if (sphairahedron) {
    return deriveSphairahedronEligibility(
      sphairahedron,
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      opts,
    );
  }
  // A finite-solid block reroutes the SAME subject (the transform system,
  // which must be the shipped construction) to the level-N cell
  // decomposition — it takes precedence over the affine/fold, escape and
  // bulb gates below, which would otherwise march the construction's
  // attractor (a different object: the limit set, not the level-N solid
  // the transport's DDA needs to be co-extensive with).
  if (finiteSolid) {
    return deriveFiniteSolidEligibility(
      finiteSolid,
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      schedule,
      opts,
    );
  }
  const scheduleRecords = scheduleRecordCount(schedule);
  const hasSchedule = scheduleRecords > 0;
  const hasChaos = systemHasChaos(transforms);
  // Surface never draws the depth lift's plotted-point offsets
  // (scene-dimension.ts), so the lift is not a dimension input here.
  const fourD = systemPartsAreNonFlat(
    transforms,
    finalTransform,
    symmetry,
    null,
  );
  if (
    tiling &&
    !isLatticeTilingSpec(tiling) &&
    TILING_GROUP_INFO[tiling.group].dim !== (fourD ? 4 : 3)
  ) {
    return {
      status: "ineligible",
      note: `The ${tiling.group.toUpperCase()} tiling group is ${TILING_GROUP_INFO[tiling.group].dim}D, but this document is ${fourD ? "4D" : "3D"}; choose a group with the same dimension as the fractal.`,
      kind: null,
    };
  }
  // Phase 1 deliberately bakes analytic clips into both shader dialects.
  // Mesh clips need an atlas binding and stable dispatch index in every
  // tiling wrapper; neither renderer carries that delivery yet, so refuse at
  // the shared document gate instead of letting one backend ignore the clip.
  if (tiling?.clip && shapeMeshIds(tiling.clip).length > 0) {
    return {
      status: "ineligible",
      note: "A tiling clip must use analytic shapes; mesh/catalog clips are preserved in the document but are not yet available to Space tiling.",
      kind: null,
    };
  }
  // Tiling takes the already-symmetrized set as canonical content. The
  // nearest-copy theorem accepts any core set, so its kaleidoscope stays
  // inside the untouched estimator; the two operations need not commute.
  // Each family below still enforces its own symmetry/dimension limits.
  // The lattice arm resolves through the SAME estimator authority rule the
  // wrappers use (docs/tiling-contract.md's "Resolve lattice only after the
  // relevant DE exists"): the derivation below can't know the radius — the
  // DE does — so the lattice arm is admitted here and resolved in the
  // routing arms, exactly like the finite group's dimension check above.
  // Balloon and the 4D slab remain session-level refusals (module doc).
  // A 4D document routes to the 4D analysis — what used to be this gate's
  // blanket "extends into 4D" disqualifier is now the 4D tracer's
  // admission ticket.
  const rootRefusal = emitterOnlySurfaceBandRefusal(
    transforms,
    condensationDepthBand,
  );
  if (rootRefusal !== null) {
    // Shape copies is contextual to an entered Surface session. Offer a
    // document-level way back when a saved band excludes the only shapes,
    // but only if including the root actually restores a supported route.
    const rootRoute = deriveSurfaceEligibility(
      transforms,
      finalTransform,
      symmetry,
      opts,
      schedule,
      shapeTrap,
      tiling,
      { maxDepth: 0 },
      null,
      finiteSolid,
    );
    return {
      status: "ineligible",
      note:
        rootRoute.status === "ineligible"
          ? `${rootRefusal}; ${rootRoute.note}`
          : rootRefusal,
      kind: null,
      ...(rootRoute.status !== "ineligible"
        ? { recovery: "includeCondensationRoot" as const }
        : {}),
    };
  }
  if (fourD) {
    const analysis = analyzeSurfaceSystem4(
      transforms,
      finalTransform,
      schedule,
      symmetry,
      condensationDepthBand,
    );
    if (analysis.status === "ineligible") {
      // Schedules and graph-directed chi are defined only for inverse
      // descent. Falling through to a forward escape renderer here would
      // silently drop B or the transition graph and render a different
      // object, so inverse refusal is terminal whenever either is live.
      if (hasSchedule || hasChaos) {
        return {
          status: "ineligible",
          note: analysis.reasons.join("; "),
          kind: null,
        };
      }
      // The 4D IFS gate's FORWARD-ORBIT complement, the 3D arm's escape
      // clause one dimension up. Reported through the "degraded" channel
      // for the same reason: the note has to name the different object
      // about to be rendered.
      const escape4 = analyzeEscapeSystem4(
        transforms,
        finalTransform,
        symmetry,
      );
      if (escape4.status === "eligible") {
        // The chain's cap is the COMPUTE side's record cap — escape4 has no
        // fragment mirror at all (the reason this route refuses without
        // compute one gate below), so the GLSL fallback's uniform-block
        // bound does not apply here; the compute tracer carries
        // SURFACE_COMPUTE_MAX_MAPS `GpuMap4` records on its runtime-sized
        // maps binding, and eligibility is one answer whatever engine runs
        // it.
        const links = activeMapCount(transforms);
        if (links > SURFACE_COMPUTE_MAX_MAPS) {
          return {
            status: "ineligible",
            note: `${links} chain links (the 4D escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
            kind: null,
          };
        }
        const geometryRefusal = trapGeometryRefusal(
          transforms,
          shapeTrap,
          true,
        );
        if (geometryRefusal) {
          return {
            status: "ineligible",
            note: geometryRefusal,
            kind: null,
            recovery: "disableShapeTrapGeometry",
          };
        }
        // Compute-only, exactly as fold-shaped 4D systems are — an escape
        // chain IS fold-shaped, and the fragment 4D tracer carries no
        // forward-orbit GLSL.
        if (!opts.computeAvailable) {
          return {
            status: "ineligible",
            note: "4D escape-time chains render on WebGPU compute, which is unavailable here",
            kind: null,
          };
        }
        // The chain twist, one dimension up: the SO(4) extension is
        // exactly what the 4D estimator carries, so it needs no w-refusal
        // here — only the shared resolver's refusal, the combination
        // policy, and the disclosure.
        const twist4 = chainTwistGate(chainTwist);
        if (twist4.verdict === "refused") {
          return {
            status: "ineligible",
            note: `chain twist refused: ${twist4.reasons.join("; ")}`,
            kind: null,
          };
        }
        const twist4Refusals =
          twist4.verdict === "live"
            ? chainTwistRefusals(tiling, shapeTrap)
            : [];
        if (twist4Refusals.length > 0) {
          return {
            status: "ineligible",
            note: `Escape-time chain twist refused: ${twist4Refusals.join("; ")}`,
            kind: null,
          };
        }
        // A live twist is disclosed on the degraded note (panel-ia: the
        // route names what it renders differently), joined to the
        // source-budget guard that the twist refusals just bypassed for
        // tiling/trap — the budget only prices what the route would bake.
        const base4Note =
          links > 1
            ? `Escape-time render: these ${links} maps reach out of the w = 0 hyperplane and do not all contract, so Surface marches the w-slice of the escape-time set of the chain they form — one link per orbit step — rather than an IFS attractor.`
            : "Escape-time render: this 4D fold does not contract, so Surface marches the w-slice of its escape-time set rather than an IFS attractor.";
        return withSurfaceShapeSourceBudget(
          {
            status: "degraded",
            note: withOpacityDisclosure(
              twist4.verdict === "live"
                ? `${base4Note} ${CHAIN_TWIST_DISCLOSURE}.`
                : base4Note,
              transforms,
            ),
            kind: "escape4",
          },
          twist4.verdict === "live" ? [] : shapeTrap ? [shapeTrap.shape] : [],
          twist4.verdict === "live" ? null : tiling,
        );
      }
      // qsquare's complement, one dimension up — see the 3D arm below for
      // the full reasoning. A 4D quaternion square DOES render, as a link
      // in an escape chain, so this clause survives only for the shapes
      // that gate refuses (a LONE one, or one chained with a triplex
      // power).
      const reasons4 = analysis.reasons.slice();
      if (systemHasActiveQSquare(transforms, finalTransform)) {
        reasons4.push(QSQUARE_CHAIN_HINT);
      }
      return { status: "ineligible", note: reasons4.join("; "), kind: null };
    }
    const allHidden4 = surfaceAllHiddenRefusal(
      transforms,
      condensationDepthBand,
    );
    if (allHidden4 !== null) {
      return { status: "ineligible", note: allHidden4, kind: null };
    }
    // Fold-shaped 4D systems render ONLY on the WebGPU compute path — the
    // fragment 4D tracer carries no fold GLSL (the 3D fold GLSL already sits
    // at Mesa's link cliff; a 243-branch 4D body there would be
    // unshippable), so with compute unavailable the mode refuses with the
    // reason rather than letting a fold-blind tracer render the wrong
    // object.
    if (
      systemFoldShaped4(transforms, finalTransform) &&
      !opts.computeAvailable
    ) {
      return {
        status: "ineligible",
        note: "4D folds render on WebGPU compute, which is unavailable here",
        kind: null,
      };
    }
    const geometryRouteRefusal = inverseDescentTrapGeometryRefusal(shapeTrap);
    if (geometryRouteRefusal) {
      return {
        status: "ineligible",
        note: geometryRouteRefusal,
        kind: null,
        recovery: "disableShapeTrapGeometry",
      };
    }
    // The 4D tracers' slot caps, SPLIT BY ENGINE (the 24/48 lift): the GLSL
    // fallback tracer's std140 block carries SURFACE4_MAX_MAPS slots, while
    // the compute route's runtime-sized storage maps wire carries
    // SURFACE_COMPUTE_MAX_MAPS — so a system past the fallback's count is
    // COMPUTE-ONLY (the same disclosure class fold-shaped 4D systems are:
    // admitted here with compute, refused without it, with the note naming
    // the boundary), and past the compute count no tracer carries the
    // system at all. No symmetry multiplier — the 4D descent sweeps
    // kaleidoscope sectors around the base maps, so slots are active maps
    // 1:1 at any order.
    const records4 = surfaceDescentRecordCount(transforms, symmetry, schedule);
    if (records4 > SURFACE4_MAX_MAPS) {
      const countLabel = hasSchedule
        ? hasActiveEmitter(transforms)
          ? "map/emitter/schedule records"
          : "map/schedule records"
        : hasActiveEmitter(transforms)
          ? "map/emitter records"
          : "maps";
      if (records4 > SURFACE_COMPUTE_MAX_MAPS) {
        return {
          status: "ineligible",
          note: `${records4} ${countLabel} (the 4D compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
          kind: null,
        };
      }
      if (!opts.computeAvailable) {
        return {
          status: "ineligible",
          note: `${records4} ${countLabel} render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE4_MAX_MAPS}), which is unavailable here`,
          kind: null,
        };
      }
      // 25..48 records with compute available: admitted below, the compute
      // route's own capacity — no note, exactly as fold-shaped 4D systems
      // disclose nothing on a compute-capable machine.
    }
    if (analysis.status === "degraded") {
      return withSurfaceShapeSourceBudget(
        {
          status: "degraded",
          note: `Anisotropic maps (ratio ${analysis.anisotropy.toFixed(2)}): marched conservatively.`,
          kind: "ifs4",
        },
        activeEmitterShapes(transforms),
        tiling,
      );
    }
    // A chain twist is DORMANT on an IFS route — the attractor render has
    // no escape chain for the per-link wrap to join — and the note says so
    // (the panel-ia contract: a dormant capability discloses, never
    // silently ignores). The transforms are still the subject and render
    // untouched.
    const twist4Dormant = chainTwistGate(chainTwist);
    if (twist4Dormant.verdict === "refused") {
      return {
        status: "ineligible",
        note: `chain twist refused: ${twist4Dormant.reasons.join("; ")}`,
        kind: null,
      };
    }
    const ifs4Note =
      twist4Dormant.verdict === "live"
        ? "the chain twist composes with an escape-time chain, which this document is not — it renders as the IFS attractor, untwisted"
        : null;
    return withSurfaceShapeSourceBudget(
      {
        status: twist4Dormant.verdict === "live" ? "degraded" : "eligible",
        note: ifs4Note,
        kind: "ifs4",
      },
      activeEmitterShapes(transforms),
      tiling,
    );
  }

  const analysis = analyzeSurfaceSystem(
    transforms,
    finalTransform,
    schedule,
    symmetry,
    condensationDepthBand,
  );
  if (analysis.status === "ineligible") {
    // As in 4D above, no forward renderer consumes a scheduled B word or
    // graph transition state. Keep inverse refusal terminal instead of
    // admitting an attractive but confidently wrong A-only escape object.
    if (hasSchedule || hasChaos) {
      return {
        status: "ineligible",
        note: analysis.reasons.join("; "),
        kind: null,
      };
    }
    // The escape-time complement: a single non-contracting pure-fold map —
    // the canonical Mandelbox parameterization — has no IFS attractor, but
    // Surface can march its escape-time set instead. Reported through the
    // "degraded" channel so the mode's note names the different object being
    // rendered.
    const escape = analyzeEscapeSystem(transforms, finalTransform, symmetry);
    if (escape.status === "eligible") {
      // The chain's link cap, SPLIT BY ENGINE — the escape4 gate's honesty
      // one dimension down: the WebGL fallback arm carries one
      // uEscM/uEscT/uEscParams slot per LINK (SURFACE_MAX_MAPS), while the
      // compute arm's storage list carries SURFACE_COMPUTE_MAX_MAPS — so a
      // chain past the WebGL count is COMPUTE-ONLY (admitted with compute,
      // refused without it, the note naming the boundary), and past the
      // compute count no tracer carries the chain at all.
      const links = activeMapCount(transforms);
      if (links > SURFACE_MAX_MAPS) {
        if (links > SURFACE_COMPUTE_MAX_MAPS) {
          return {
            status: "ineligible",
            note: `${links} chain links (the escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
            kind: null,
          };
        }
        if (!opts.computeAvailable) {
          return {
            status: "ineligible",
            note: `${links} chain links render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE_MAX_MAPS}), which is unavailable here`,
            kind: null,
          };
        }
      }
      const geometryRefusal = trapGeometryRefusal(transforms, shapeTrap, false);
      if (geometryRefusal) {
        return {
          status: "ineligible",
          note: geometryRefusal,
          kind: null,
          recovery: "disableShapeTrapGeometry",
        };
      }
      // The chain twist: the resolver's refusals surface; a non-trivial `w`
      // extension is the SET'S dimension — the 4D estimator owns it, so the
      // route lifts to escape4 (and refuses without compute), unless the
      // 4D gate refuses the chain itself (a triplex power link, which the
      // 3D chain carries and the 4D one refuses — then the document has no
      // route and the note names both halves).
      const twist3 = chainTwistGate(chainTwist);
      if (twist3.verdict === "refused") {
        return {
          status: "ineligible",
          note: `chain twist refused: ${twist3.reasons.join("; ")}`,
          kind: null,
        };
      }
      if (twist3.verdict === "live" && twistWIsNonTrivial(chainTwist!)) {
        const escape4Lift = analyzeEscapeSystem4(
          transforms,
          finalTransform,
          symmetry,
        );
        if (escape4Lift.status === "ineligible") {
          return {
            status: "ineligible",
            note: `the twist's w extension needs the 4D chain, which refuses this system: ${escape4Lift.reasons.join("; ")}`,
            kind: null,
          };
        }
        if (!opts.computeAvailable) {
          return {
            status: "ineligible",
            note: "a 4D chain twist renders on WebGPU compute, which is unavailable here",
            kind: null,
          };
        }
        const liftRefusals = chainTwistRefusals(tiling, shapeTrap);
        if (liftRefusals.length > 0) {
          return {
            status: "ineligible",
            note: `Escape-time chain twist refused: ${liftRefusals.join("; ")}`,
            kind: null,
          };
        }
        return {
          status: "degraded",
          note: withOpacityDisclosure(
            `Escape-time render: the twist's w extension makes the chain 4D, so Surface marches the w-slice of the twisted escape-time set. ${CHAIN_TWIST_DISCLOSURE}.`,
            transforms,
          ),
          kind: "escape4",
        };
      }
      const twist3Refusals =
        twist3.verdict === "live" ? chainTwistRefusals(tiling, shapeTrap) : [];
      if (twist3Refusals.length > 0) {
        return {
          status: "ineligible",
          note: `Escape-time chain twist refused: ${twist3Refusals.join("; ")}`,
          kind: null,
        };
      }
      const baseNote =
        links > 1
          ? // The hybrid chain: the transform list IS the formula
            // sequence, so name the object as a chain rather than as
            // "the canonical Mandelbox". Cross-family power links split
            // the sentence again, because a chain may hold a POWER link
            // and "these N folds" is then simply false.
            systemHasPowerLink(transforms)
            ? `Escape-time render: these ${links} maps form a hybrid formula chain, so Surface marches one link per orbit step rather than an IFS attractor.`
            : `Escape-time render: these ${links} folds do not all contract, so Surface marches their escape-time chain, one link per orbit step, not an IFS attractor.`
          : "Escape-time render: this fold does not contract, so Surface marches its escape-time set — the canonical Mandelbox object — rather than an IFS attractor.";
      return withSurfaceShapeSourceBudget(
        {
          status: "degraded",
          note: withOpacityDisclosure(
            twist3.verdict === "live"
              ? `${baseNote} ${CHAIN_TWIST_DISCLOSURE}.`
              : baseNote,
            transforms,
          ),
          kind: "escape",
        },
        twist3.verdict === "live" ? [] : shapeTrap ? [shapeTrap.shape] : [],
        twist3.verdict === "live" ? null : tiling,
      );
    }
    // The escape family's second complement: a single pure triplex-power
    // map. Same channel and same reason as the fold arm above — the note
    // names the different object being rendered, because a user who authored
    // a `bulb` map and pressed Surface has no other way to learn that what
    // they get is an escape-time set rather than an attractor.
    if (
      analyzeBulbSystem(transforms, finalTransform, symmetry).status ===
      "eligible"
    ) {
      // The twist on a LONE power map: the bulb core now applies the same
      // per-step wrap (bulb-de.ts's CHAIN TWIST paragraph — the y-space
      // factoring of the chain's v-space placement), so a live twist
      // DISCLOSES instead of refusing, under the same combination policy
      // as the chain arms. A `w` extension still refuses outright: the
      // bulb route is 3D-only (triplex numbers have no fourth axis), and
      // there is no 4D estimator to lift to.
      const bulbTwist = chainTwistGate(chainTwist);
      if (bulbTwist.verdict === "refused") {
        return {
          status: "ineligible",
          note: `chain twist refused: ${bulbTwist.reasons.join("; ")}`,
          kind: null,
        };
      }
      if (bulbTwist.verdict === "live") {
        if (twistWIsNonTrivial(chainTwist!)) {
          return {
            status: "ineligible",
            note: "the twist's w extension has no fourth axis to act on in the Mandelbulb render (triplex numbers are R³) — clear the twist's w rows to render it",
            kind: null,
          };
        }
        const twistRefusals = chainTwistRefusals(tiling, shapeTrap);
        if (twistRefusals.length > 0) {
          return {
            status: "ineligible",
            note: `Mandelbulb twist refused: ${twistRefusals.join("; ")}`,
            kind: null,
          };
        }
        return withSurfaceShapeSourceBudget(
          {
            status: "degraded",
            note: withOpacityDisclosure(
              "Mandelbulb render: Surface marches the escape-time set of this triplex power — the classic Mandelbulb — rather than an IFS attractor. The chain twist rotates the orbit point between steps.",
              transforms,
            ),
            kind: "bulb",
          },
          [],
          null,
        );
      }
      if (shapeTrap?.geometry === true) {
        return {
          status: "ineligible",
          note:
            "Shape-trap geometry requires a fold-only conformal escape chain; " +
            "the Mandelbulb is a power map. Turn Geometry off to keep this trap as a color source.",
          kind: null,
          recovery: "disableShapeTrapGeometry",
        };
      }
      return withSurfaceShapeSourceBudget(
        {
          status: "degraded",
          note: withOpacityDisclosure(
            "Mandelbulb render: Surface marches the escape-time set of this triplex power — the classic Mandelbulb — rather than an IFS attractor.",
            transforms,
          ),
          kind: "bulb",
        },
        shapeTrap ? [shapeTrap.shape] : [],
        tiling,
      );
    }
    // qsquare's complement: unlike the fold and bulb arms above, there is
    // no third renderer to route to — a dedicated quaternion-Julia tracer
    // is a measured won't-do (`scripts/qjulia-beauty.harness.ts`: smooth at
    // every zoom level, no fractal detail), so the honest fix is the
    // refusal with the way out named. Appended rather than substituted — a
    // system can be ineligible for several reasons at once, and this clause
    // must stay true regardless of what else is wrong with the document.
    const reasons = analysis.reasons.slice();
    if (systemHasActiveQSquare(transforms, finalTransform)) {
      reasons.push(QSQUARE_CHAIN_HINT);
    }
    return { status: "ineligible", note: reasons.join("; "), kind: null };
  }
  const allHidden = surfaceAllHiddenRefusal(transforms, condensationDepthBand);
  if (allHidden !== null) {
    return { status: "ineligible", note: allHidden, kind: null };
  }
  const geometryRouteRefusal = inverseDescentTrapGeometryRefusal(shapeTrap);
  if (geometryRouteRefusal) {
    return {
      status: "ineligible",
      note: geometryRouteRefusal,
      kind: null,
      recovery: "disableShapeTrapGeometry",
    };
  }
  // The tracers' slot caps, SPLIT BY ENGINE — the 3D half of the 24/48
  // lift, the 4D arm's gate above verbatim: the WebGL tracer's fixed
  // uniform arrays carry SURFACE_MAX_RECORDS records, while the compute
  // route's runtime-sized storage maps wire carries
  // SURFACE_COMPUTE_MAX_MAPS — so a system past the WebGL count is
  // COMPUTE-ONLY (admitted here with compute — the routing seam sends it
  // to the compute tracer, since plain affine 3D otherwise prefers the
  // WebGL arm — and refused without it, the note naming the boundary), and
  // past the compute count no tracer carries the system at all. On the
  // BARE count: the descent sweeps kaleidoscope sectors around the base
  // maps, so order costs no slots and every order is admissible.
  const records = surfaceDescentRecordCount(transforms, symmetry, schedule);
  if (records > SURFACE_MAX_RECORDS) {
    const countLabel = hasSchedule
      ? hasActiveEmitter(transforms)
        ? "map/emitter/schedule records"
        : "map/schedule records"
      : hasActiveEmitter(transforms)
        ? "map/emitter records"
        : "maps";
    if (records > SURFACE_COMPUTE_MAX_MAPS) {
      return {
        status: "ineligible",
        note: `${records} ${countLabel} (the compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`,
        kind: null,
      };
    }
    if (!opts.computeAvailable) {
      return {
        status: "ineligible",
        note: `${records} ${countLabel} render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE_MAX_RECORDS}), which is unavailable here`,
        kind: null,
      };
    }
    // 25..48 records with compute available: admitted below, the compute
    // route's own capacity — the routing seam routes it there.
  }
  if (analysis.status === "degraded") {
    return withSurfaceShapeSourceBudget(
      {
        status: "degraded",
        note: `Anisotropic maps (ratio ${analysis.anisotropy.toFixed(2)}): marched conservatively.`,
        kind: "ifs",
      },
      activeEmitterShapes(transforms),
      tiling,
    );
  }
  // The 3D IFS route's dormant-twist clause — the 4D one above, verbatim.
  const twistDormant = chainTwistGate(chainTwist);
  if (twistDormant.verdict === "refused") {
    return {
      status: "ineligible",
      note: `chain twist refused: ${twistDormant.reasons.join("; ")}`,
      kind: null,
    };
  }
  const ifsNote =
    twistDormant.verdict === "live"
      ? "the chain twist composes with an escape-time chain, which this document is not — it renders as the IFS attractor, untwisted"
      : null;
  return withSurfaceShapeSourceBudget(
    {
      status: twistDormant.verdict === "live" ? "degraded" : "eligible",
      note: ifsNote,
      kind: "ifs",
    },
    activeEmitterShapes(transforms),
    tiling,
  );
}

/**
 * Capability-neutral Surface compatibility for retained mutation/crossover
 * candidates. This deliberately delegates to the exact machine-sensitive
 * derivation with the product's complete backend set instead of copying or
 * reordering any analyzer, cap, source-budget or trap rule. In particular,
 * compute-only 4D routes remain compatible during a transient adapter loss,
 * while every document-level refusal and its shared note remain unchanged.
 */
export function deriveSurfaceDocumentEligibility(
  document: SurfaceEligibilityDocument,
): SurfaceEligibilityResult {
  return deriveSurfaceEligibility(
    document.transforms,
    document.finalTransform ?? null,
    document.symmetry,
    COMPLETE_SURFACE_PRODUCT_CAPABILITIES,
    document.schedule ?? null,
    document.shapeTrap ?? null,
    document.tiling ?? null,
    document.condensationDepthBand,
    document.sphereInversion ?? null,
    document.finiteSolid ?? null,
    // chainTwist is deliberately NOT passed (the derivation's escape-lift
    // clause would change evolution admission — its own decision to make);
    // mengerTwist and sphairahedron are: the subject-block precedence is a
    // document-level routing fact, the same one sphereInversion already
    // rides.
    null,
    document.mengerTwist ?? null,
    document.sphairahedron ?? null,
  );
}
