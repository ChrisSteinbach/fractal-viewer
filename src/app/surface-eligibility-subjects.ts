/**
 * The routes of the three blocks that REPLACE the transform system as the
 * subject (sphere inversion, Menger carve, sphairahedron), with their shared
 * wordings and their session and render-mode refusals.
 */
import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import {
  analyzeSphairahedronSystem,
  resolveSphairahedron,
} from "../fractal/sphairahedron";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { SphairahedronConstruction } from "../fractal/sphairahedron-geometry";
import type { TwistAuthored } from "../fractal/twist";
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
import type { TilingSpec } from "../fractal/tiling";
import type { ShapeTrap, SymmetryParams, Transform } from "../fractal/types";
import type { RenderMode } from "./state-model";
import type {
  SurfaceEligibilityResult,
  SurfaceEligibilityOptions,
} from "./surface-eligibility-types";
import { chainTwistGate } from "./surface-eligibility-twist";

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
export function deriveSphereInversionEligibility(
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
 * the session, it would start on WebGL, and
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
    "dim" | "generators" | "seed"
  >,
): string | null {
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
export function deriveMengerEligibility(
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
export function deriveSphairahedronEligibility(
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
