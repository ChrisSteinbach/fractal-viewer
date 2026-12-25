/**
 * Small perturbations of an existing IFS: the "mutation grid"
 * feature shows a handful of nudged variants of the system on screen next to
 * the original, Apophysis-mutation-window style, so a user can pick a
 * pleasing near neighbor instead of hand-tweaking sliders or rerolling a
 * whole new "Surprise Me" system from scratch. Where {@link randomSystem}
 * ("./random-system") draws a system from nothing, {@link mutateSystem}
 * nudges every numeric field of an EXISTING one by a small random amount —
 * small enough that a mutant reads as "the same system, nudged", not a
 * different attractor.
 *
 * Every jitter range is deliberately narrow (a few percent of the field's own
 * scale, or a few percent of radians) so the family resemblance survives the
 * nudge; every clamp mirrors the editor's own slider span (`ui.ts`'s
 * `CHANNELS`, `constants.ts`'s `MIN`/`MAX_GUIDE_SCALE`, `state.ts`'s
 * `MIN`/`MAX_W_*`), so repeated mutation cannot walk a value out of it. A
 * span is not a domain: presets, typed values and `.flame` imports sit
 * outside it, and {@link clampFromSource} nudges those from where they are.
 * A raw jitter can still land a dud (an unlucky-signed nudge across several
 * maps compounding into a thin or escaping attractor), so candidates are
 * quality-gated exactly like a fresh roll: {@link scoreSystem} — the same
 * probe machinery `randomSystem` uses — judges a mutant against the identical
 * "renders as a real shape" bar ({@link MIN_OCCUPIED_CELLS}), on a few
 * independent probes, before it's handed back.
 */
import type { MorphSystem } from "./morph";
import {
  limitGrowth,
  mutationNeeds,
  type MutationNeeds,
} from "./mutation-needs";
import { MIN_OCCUPIED_CELLS, scoreSystem } from "./random-system";
import { mulberry32, uniform } from "./rng";
import type { Rng } from "./rng";
import { resolveSphereInversion } from "./sphere-inversion";
import type {
  SphereInversionAuthored,
  SphereInversionAuthoredSeed,
} from "./sphere-inversion";
import {
  sphairahedronVariations,
  subjectOf,
  varyCarve,
  type SubjectDice,
} from "./subject-variation";
import { SURFACE_FINISH_SHININESS_FLOOR } from "./surface-finish";
import {
  SURFACE_PATTERN_SCALE_MAX,
  SURFACE_PATTERN_SCALE_MIN,
} from "./surface-pattern";
import { VARIATION_TYPES } from "./types";
import type {
  SurfaceFinish,
  SurfacePattern,
  SymmetryParams,
  Transform,
  Variation,
  Vec3,
  WExtension,
  WPostExtension,
} from "./types";
import {
  CLASSIC_FOLD_RADII,
  isFoldVariationType,
  isParametricVariationType,
  JULIA_POWER_FLOOR,
} from "./variations";
import { clamp, wrapAngle } from "./vec";

/**
 * One "wildcard" cell per mutation grid: every other cell is a
 * gentle nudge, but a grid of only-gentle nudges risks looking like the same
 * system eight times over at a glance. The wildcard cell widens every jitter
 * range ({@link WILDCARD_SPREAD}) AND adds one structural kick (a variation
 * swap, or — for a map with nothing to swap, or one whose formula is the shape
 * itself — a full rotation reroll) so at least one cell in the grid reads as a
 * genuinely different exploration direction, not just noise.
 */
export interface MutationOptions {
  /** One "wildcard" cell per grid: jitter scaled up plus one structural kick. */
  wildcard?: boolean;
}

/**
 * The stable wire/version boundary for {@link mutateSystemSeeded}. Changing
 * a derived-stream name, field assignment, jitter rule, or retry-selection
 * rule requires a new version instead of silently changing existing lineage
 * nodes. The injected-RNG {@link mutateSystem} API above remains the legacy
 * compatibility profile and deliberately does not claim this version.
 *
 * Version 2's cause: the parametric julia family and curl joined the
 * vocabulary, which widened the wildcard swap pool ({@link
 * NON_LINEAR_VARIATION_TYPES} derives from `VARIATION_TYPES`) — a
 * candidate-selection change to the `nonlinearVariations` domain's output,
 * exactly the class of change this boundary exists to make loud. Version 1
 * nodes re-deriving under version 2 refuse rather than re-derive
 * differently; the jitter rules for every pre-existing field are unchanged
 * (the parametric family's own jitter arm only fires for documents already
 * carrying its parameters, which no version-1 document does).
 *
 * Version 3's cause: the per-transform POST-AFFINE joined the
 * `spatialGeometry` domain (present-only jitter, {@link mutatePost}) — a
 * new field assignment, whose derived stream (`spatialGeometry` over the
 * map key's `:post` suffix) leaves every pre-existing stream untouched, but
 * whose output perturbs any document that carries a post. Version 2 nodes
 * re-deriving under version 3 refuse rather than re-derive differently; a
 * version-2 document carries no post, so its jitter rules are unchanged.
 *
 * Version 4's cause: the exact-flam3 batch widened the wildcard variation
 * vocabulary and assigned bipolar/PDJ's present-only authored parameters to
 * `nonlinearVariations`. Version 3 nodes refuse instead of silently
 * re-deriving under either changed choice set or field assignment.
 *
 * Version 5's cause: flam3 batch 1 (fisheye, waves, gaussian_blur,
 * rectangles, blur, cylinder) widened the wildcard pool again and assigned
 * rectangles' present-only `rectanglesX`/`rectanglesY` to
 * `nonlinearVariations`. Version 4 nodes refuse rather than re-derive.
 *
 * Version 6's cause: flam3 batch 2 (hyperbolic, rings2, eyefish,
 * radial_blur, perspective, exponential) widened the wildcard pool and
 * assigned `rings2Val`, `radialBlurAngle` and `perspectiveAngle`/
 * `perspectiveDist` to `nonlinearVariations` (present-only). Version 5
 * nodes refuse rather than re-derive.
 *
 * Version 7's cause: flam3 batch 3 (noise, super_shape, fan, power, bent,
 * cross) widened the wildcard pool and assigned super_shape's six
 * present-only fields to `nonlinearVariations`. Version 6 nodes refuse
 * rather than re-derive.
 *
 * Version 8's cause: flam3 batch 5 (cosine, popcorn, parabola, waves2,
 * disc2, secant2, arch) widened the wildcard pool (parabola excluded — its
 * default is the zero map) and assigned parabola's, waves2's and disc2's
 * present-only fields to `nonlinearVariations`. Version 7 nodes refuse
 * rather than re-derive.
 *
 * Version 9's cause: flam3 batch 4 (flower, blob, pre_blur, ngon, fan2,
 * pie) widened the wildcard pool (pre_blur excluded — it is a jitter stage,
 * not a warp to swap in) and assigned the flower/blob/ngon/fan2/pie
 * present-only fields to `nonlinearVariations`, each clamped to its editor
 * span (pie thickness to [0, 1]). Version 8 nodes refuse rather than
 * re-derive.
 *
 * Version 10's cause: flam3 batch 6 (rays, tangent, blade, conic, split,
 * twintrian, bent2, wedge_sph) widened the wildcard pool (conic excluded —
 * its default is the zero map) and assigned the conic/split/bent2/
 * wedge_sph present-only fields to `nonlinearVariations`, each clamped to
 * its editor span. Version 9 nodes refuse rather than re-derive.
 *
 * Version 11's cause: flam3 batch 7, the complex-function family (exp,
 * log, sin, cos, tan, sec, csc, cot, sinh, cosh, tanh, sech, csch, coth),
 * widened the wildcard pool by fourteen parameterless names — none is a
 * zero or constant map, so none is excluded. No field was added. Version
 * 10 nodes refuse rather than re-derive.
 *
 * Version 12's cause: flam3 batch 8 (square, boarders, butterfly, edisc,
 * elliptic, foci, loonie, polar2, scry) widened the wildcard pool by nine
 * parameterless names — none is a zero or constant map (square ignores its
 * input but scatters, as pie does), so none is excluded. No field was
 * added. Version 11 nodes refuse rather than re-derive.
 *
 * Version 13's cause: flam3 batch 9 (cell, escher, modulus, splits,
 * stripes, whorl, flux) widened the wildcard pool (modulus excluded — its
 * default is the zero map) and assigned the eleven cell/escher/modulus/
 * splits/stripes/whorl/flux present-only fields to `nonlinearVariations`,
 * each clamped to its editor span. Version 12 nodes refuse rather than
 * re-derive.
 *
 * Version 14's cause: flam3 batch 10 (cpow, curve, lazysusan,
 * oscilloscope, popcorn2, separation, wedge, wedge_julia, auger, mobius)
 * widened the wildcard pool (mobius excluded — its default is the zero
 * map) and assigned the forty-three batch-10 present-only fields to
 * `nonlinearVariations`, each clamped to its editor span. Version 13 nodes
 * refuse rather than re-derive.
 *
 * Version 15's cause: every slider-span clamp widens to include the source
 * value ({@link clampFromSource}), so a value outside its span is nudged
 * instead of snapped to the span's edge, and an exact 0 scale or weight stays
 * 0. The rule is unchanged for a value inside its span. Version 14 nodes
 * refuse rather than re-derive.
 *
 * Version 16 retires per-map refraction jitter. It consumed draws on
 * previously supported optical maps, so a version 15 node must not replay
 * against the new schema. Glass settings belong to the scene.
 *
 * Version 17's cause: a child keeps what its shape is drawn by. The wild kick
 * turns a map that folds space or raises it to a power instead of swapping its
 * formula ({@link carriesShapeFormula}), and `mutation-needs.ts` says how far
 * each trait may go. And a Menger carve or a sphairahedron is varied instead of
 * the maps that it hides ({@link mutateSubject}). Version 16 nodes refuse rather
 * than re-derive.
 */
export const SEEDED_MUTATION_ALGORITHM_VERSION = 17 as const;
export type SeededMutationAlgorithmVersion =
  typeof SEEDED_MUTATION_ALGORITHM_VERSION;

/**
 * Lockable mutation domains. Every field currently mutated by the legacy
 * kernel has exactly one owner:
 *
 * - `spatialGeometry`: position, rotation, scale, shear, the affine
 *   wildcard rotation reroll, and a PRESENT per-transform post-affine
 *   (import-only authoring; never materialized — the folds' rule);
 * - `nonlinearVariations`: base-map variation weights, fold lengths, and
 *   authored variation parameters (present-only jitter), plus a
 *   wildcard variation-type swap;
 * - `finalLens`: final-transform variation weights/fold parameters;
 * - `fourDExtension`: authored leaves of a base map's `w` block;
 * - `mapSelectionXaos`: authored map weight and authored chaos-row entries;
 * - `appearance`: authored color index/speed, finish, and surface pattern.
 *
 * Symmetry and emitters are pass-through structure, not mutation knobs in
 * any version. Absent optional fields remain absent. The wildcard may replace
 * the type of an existing nonlinear entry, but never creates an entry or an
 * optional block.
 *
 * Of a Menger carve or a sphairahedron, how it is laid out in space belongs to
 * `spatialGeometry`, its fourth dimension to `fourDExtension`, and the finishes
 * of its faces to `appearance` (`subject-variation.ts`).
 */
export const MUTATION_DOMAINS = [
  "spatialGeometry",
  "nonlinearVariations",
  "finalLens",
  "fourDExtension",
  "mapSelectionXaos",
  "appearance",
] as const;
export type MutationDomain = (typeof MUTATION_DOMAINS)[number];

/** Serializable controls stored with a deterministic mutation node. */
export interface SeededMutationProfile {
  /** Widen all jitters and apply one domain-owned structural kick. */
  wildcard?: boolean;
  /** Domains copied structurally unchanged from the parent. */
  lockedDomains?: readonly MutationDomain[];
}

/**
 * Reproduction coordinates for one deterministic mutation child. All
 * derived streams include every field here plus attempt, domain, and stable
 * map key. `algorithmVersion` is required so persisted callers cannot
 * accidentally opt into a future algorithm by omission.
 */
export interface SeededMutationRequest {
  algorithmVersion: SeededMutationAlgorithmVersion;
  nodeSeed: number;
  childOrdinal: number;
  profile?: SeededMutationProfile;
}

/**
 * Clamp a jittered `value` to the slider span `[min, max]`, widened to include
 * the `source` value it was jittered from. Inside the span this is the plain
 * clamp. Outside it, the plain clamp would pull ANY mutation of the value to
 * the span's edge (Wood Grain's anchors from 33.6 to 3, a fern stem's flat
 * axis from 0 to 0.05); here the value can move back toward the span but
 * never further out, so repeated mutation stays bounded.
 *
 * Fields with a hard domain such as colorIndex keep the hard {@link clamp}.
 */
function clampFromSource(
  value: number,
  source: number,
  min: number,
  max: number,
): number {
  return clamp(value, Math.min(min, source), Math.max(max, source));
}

/** Additive jitter by `U(-halfRange, halfRange)`, held to the symmetric
 * slider span `±limit` by {@link clampFromSource}. */
function jitterWithinSpan(
  rng: Rng,
  value: number,
  halfRange: number,
  limit: number,
): number {
  return clampFromSource(
    value + uniform(rng, -halfRange, halfRange),
    value,
    -limit,
    limit,
  );
}

/**
 * Additive jitter half-range for rotation (radians) and the w-mixing
 * rotation planes alike: `U(-0.12, 0.12)` reads as a gentle tilt — visible on
 * close inspection, never enough to make a map's orientation unrecognizable.
 */
const ROTATION_JITTER = 0.12;
/** Additive jitter half-range for position: `U(-0.08, 0.08)`, small next to
 * the maps' own `[-0.9, 0.9]` roll range ({@link randomSystem}'s
 * `POSITION_RANGE`) so a mutant's maps stay near where the original put them. */
const POSITION_JITTER = 0.08;
/** Position clamp, mirroring the editor's position slider range (`ui.ts`'s
 * `CHANNELS.position`, `±3`): repeated mutation never drifts a position past
 * it. */
const POSITION_CLAMP = 3;

/** Multiplicative jitter half-range for scale: `U(0.92, 1.08)` (a factor of
 * `1 ± 0.08`), the same order as {@link randomSystem}'s own `SCALE_JITTER`. */
const SCALE_JITTER_HALF_RANGE = 0.08;
/** Scale magnitude clamp, mirroring `constants.ts`'s `MIN`/`MAX_GUIDE_SCALE`
 * (the guide-box drag clamp `interactions.ts` and the editor's Scale slider
 * both already honor). A source below the floor keeps its own value as the
 * floor, so a flat axis at exactly 0 stays flat. */
const SCALE_CLAMP_MIN = 0.05;
const SCALE_CLAMP_MAX = 2;

/** Multiplicative jitter half-range for selection weight: `U(0.75, 1.25)` —
 * wider than the geometric jitters, since weight only reshapes the pick
 * distribution and can't push the attractor itself out of shape. */
const WEIGHT_JITTER_HALF_RANGE = 0.25;
/** Defensive floor so a mutated weight is always strictly positive: the
 * jitter factor itself never goes non-positive for any spread this module
 * uses (see {@link WILDCARD_SPREAD}), so this floor is a backstop, not a
 * value any real roll should ever hit. */
const MIN_WEIGHT = 1e-6;

/** Additive jitter half-range for shear: `U(-0.05, 0.05)`, matched to
 * {@link randomSystem}'s own shear roll being the gentlest-textured field. */
const SHEAR_JITTER = 0.05;
/** Additive jitter half-range for a PRESENT post-affine's matrix entries and
 * translation components: `U(-0.05, 0.05)`, the same gentle texture as the
 * shear jitter — a post is a fine-structure control, not a framing knob.
 * Present-only (see {@link mutatePost}), so this never touches a document
 * that authors none. */
const POST_JITTER = 0.05;
/** Shear clamp, mirroring the editor's Shear slider range (`ui.ts`'s
 * `CHANNELS.shear`, `±2`). */
const SHEAR_CLAMP = 2;

/** Multiplicative jitter half-range for a variation's weight: `U(0.8, 1.2)`.
 * A variation's weight is a free strength (not normalized), so a wider band
 * than the affine fields still reads as "the same blend, a bit stronger or
 * weaker" rather than a different look. */
const VARIATION_WEIGHT_JITTER_HALF_RANGE = 0.2;
/** Variation weight MAGNITUDE clamp, mirroring the editor's variation-weight
 * slider span (`ui.ts`'s `VARIATION_WEIGHT_MIN`/`MAX` is `[-2, 2]`).
 * The clamp acts on `|weight|` with the sign restored afterwards: the `0.05`
 * floor (not `0`) keeps a mutation from silently deleting a variation the
 * base system deliberately carried, and restoring the sign keeps it from
 * flipping one into a different object entirely (a negative-scale mandelbox
 * is not a nudged positive one) — both would be structural changes, not
 * nudges. The floor also stays far above the surface/escape DEs' `1e-4`
 * near-zero-fold refusal band, on either sign. A source outside the span
 * widens it ({@link clampFromSource}), so a weight of exactly 0 stays off. */
const VARIATION_WEIGHT_CLAMP_MIN = 0.05;
const VARIATION_WEIGHT_CLAMP_MAX = 2;

/** Additive jitter half-range for `w.position`: `U(-0.08, 0.08)`, the same
 * order as the 3D position jitter. */
const W_POSITION_JITTER = 0.08;
/** `w.position` clamp, mirroring `state.ts`'s `MIN`/`MAX_W_POSITION` (the
 * Position W slider's own range). */
const W_POSITION_CLAMP = 1.5;

/** Additive jitter half-range for each present w-mixing rotation plane:
 * `U(-0.12, 0.12)`, matching the 3D rotation jitter. */
const W_ROTATION_JITTER = 0.12;

/** Multiplicative jitter half-range for `w.scale`: `U(0.92, 1.08)`, matching
 * the 3D scale jitter. */
const W_SCALE_JITTER_HALF_RANGE = 0.08;
/**
 * `w.scale` magnitude clamp, mirroring `state.ts`'s `MIN`/`MAX_W_SCALE` — the
 * Scale W slider's own `[0.05, 1.5]` span. Deliberately NOT the plain 3D
 * scale's `2` ceiling: the two sliders are independently ranged in the
 * editor (`ui.ts`), and this module mirrors each field's own control rather
 * than reusing a neighboring one.
 */
const W_SCALE_CLAMP_MIN = 0.05;
const W_SCALE_CLAMP_MAX = 1.5;

/** Additive jitter half-range for each present w-mixing shear plane:
 * `U(-0.05, 0.05)`, matching the 3D shear jitter. */
const W_SHEAR_JITTER = 0.05;
/** `w.shear` clamp, mirroring `state.ts`'s `MIN`/`MAX_W_SHEAR` (`±2`). */
const W_SHEAR_CLAMP = 2;

/** Additive jitter half-range for `colorIndex`: `U(-0.05, 0.05)` —
 * matching {@link SHEAR_JITTER}'s magnitude, the closest precedent for a
 * bounded `[0, 1]` authoring value rather than a free strength: a gentle
 * nudge along the palette ramp, never enough to jump a map to a visibly
 * different slot. */
const COLOR_INDEX_JITTER = 0.05;
/** `colorIndex` clamp: the field's own authored span, `[0, 1]` (see
 * `Transform.colorIndex`, and `persist.ts`'s decoder, which clamps the same
 * way) — not a UI slider constant, since the field's meaning (a position on
 * the palette ramp) fixes its range directly. */
const COLOR_INDEX_CLAMP_MIN = 0;
const COLOR_INDEX_CLAMP_MAX = 1;

/** Additive jitter half-range for `colorSpeed`: `U(-0.05, 0.05)`, matching
 * {@link COLOR_INDEX_JITTER} — both are `[0, 1]`-authored blend
 * controls, not free strengths, so the same small additive nudge fits
 * either. */
const COLOR_SPEED_JITTER = 0.05;
/** `colorSpeed` clamp: the field's own authored span, `[0, 1]` (see
 * `Transform.colorSpeed`), mirroring {@link COLOR_INDEX_CLAMP_MIN}/`_MAX`. */
const COLOR_SPEED_CLAMP_MIN = 0;
const COLOR_SPEED_CLAMP_MAX = 1;

/**
 * Multiplicative jitter half-range for a chaos-row entry: `U(0.75, 1.25)`,
 * matching {@link WEIGHT_JITTER_HALF_RANGE} — a chi entry is a selection
 * strength, exactly what `weight` is, one graph edge at a time.
 * Multiplicative ON PURPOSE, with no `MIN_WEIGHT`-style floor: an exact 0
 * stays exactly 0 under any multiplier, so a block-diagonal matrix's
 * isolation survives every mutation — a grid must stay a grid of the system
 * you brought it, and an additive nudge (or a floor) would leak two
 * deliberately separated systems into each other behind the user's back.
 * The only clamp is the consumption domain's own `>= 0`
 * ({@link Math.max} at the jitter site); like `weight`, a chi entry has no
 * authored upper bound.
 */
const CHAOS_JITTER_HALF_RANGE = 0.25;

/**
 * Multiplicative jitter half-range for a fold length (`minRadius`/
 * `fixedRadius`): `U(0.92, 1.08)`, the same order as
 * {@link SCALE_JITTER_HALF_RANGE} — both are positive lengths on the map's
 * own rough scale, and a fold radius is exactly that: a length, not a free
 * strength.
 */
const FOLD_RADIUS_JITTER_HALF_RANGE = 0.08;
/**
 * `minRadius`/`fixedRadius` magnitude clamp: mirrors {@link SCALE_CLAMP_MIN}/
 * {@link SCALE_CLAMP_MAX}, the closest existing precedent for a positive
 * length field in this file — there is no editor slider for either yet to
 * mirror instead. `minRadius` is additionally capped at the resolved
 * `fixedRadius` by {@link jitterVariationEntry} itself, mirroring
 * `variations.ts`'s `resolveFoldRadii` domain rule that the mid shell can
 * never invert backwards.
 */
const FOLD_RADIUS_CLAMP_MIN = 0.05;
const FOLD_RADIUS_CLAMP_MAX = 2;

/**
 * Additive jitter half-range for `boxLimit`: `U(-0.08, 0.08)`, matching
 * {@link POSITION_JITTER}'s magnitude. Additive rather than multiplicative
 * (unlike the two radii above) so an author's deliberate `boxLimit: 0` — the
 * point-reflection fold `resolveFoldRadii` keeps rather than replacing —
 * can still move under a mutation instead of multiplying to a permanent 0.
 */
const BOX_LIMIT_JITTER = 0.08;

/**
 * Multiplicative jitter half-range for `finish.specular`: `U(0.92, 1.08)`,
 * the same order as {@link FOLD_RADIUS_JITTER_HALF_RANGE} — both are
 * positive magnitudes on the map's own rough scale with no sign to
 * preserve, better nudged proportionally than additively.
 */
const FINISH_SPECULAR_JITTER_HALF_RANGE = 0.08;
/**
 * `finish.specular` magnitude clamp: mirrors {@link FOLD_RADIUS_CLAMP_MIN}/
 * {@link FOLD_RADIUS_CLAMP_MAX} — there is no editor slider for `specular`
 * yet to mirror instead, the same placeholder precedent those two set for
 * the fold radii. Floored at 0 rather than a small positive value: a
 * vanished highlight is a legitimate authored look, not a domain edge case.
 */
const FINISH_SPECULAR_CLAMP_MIN = 0;
const FINISH_SPECULAR_CLAMP_MAX = 2;

/**
 * Multiplicative jitter half-range for `finish.shininess`: matches
 * {@link FINISH_SPECULAR_JITTER_HALF_RANGE} — a specular exponent is also a
 * positive magnitude, nudged the same proportional way.
 */
const FINISH_SHININESS_JITTER_HALF_RANGE = 0.08;
/**
 * `finish.shininess` clamp: floored at `surface-finish.ts`'s own
 * {@link SURFACE_FINISH_SHININESS_FLOOR} — imported rather than re-typed, so
 * a mutation can never push a shininess value outside what the resolver
 * itself would accept — and ceiled at 256, a conventional Blinn-Phong
 * exponent ceiling past which a tighter highlight reads no differently at
 * this app's viewing distances.
 */
const FINISH_SHININESS_CLAMP_MIN = SURFACE_FINISH_SHININESS_FLOOR;
const FINISH_SHININESS_CLAMP_MAX = 256;

/**
 * Additive jitter half-range for `finish.metalness`/`reflect`/`transmit`:
 * `U(-0.05, 0.05)`, matching {@link COLOR_INDEX_JITTER} — all three, like
 * `colorIndex`/`colorSpeed`, are `[0, 1]`-authored blend controls, not free
 * strengths, so the same gentle additive nudge fits.
 */
const FINISH_UNIT_JITTER = 0.05;
/** `finish.metalness`/`reflect`/`transmit` clamp: the fields' own authored
 * span, `[0, 1]` (see `types.ts`'s `SurfaceFinish`), mirroring
 * {@link COLOR_INDEX_CLAMP_MIN}/`_MAX`. */
const FINISH_UNIT_CLAMP_MIN = 0;
const FINISH_UNIT_CLAMP_MAX = 1;
const SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE = 0.08;
const SURFACE_PATTERN_STRENGTH_JITTER = 0.05;

/**
 * How much wider every jitter half-range above gets on the grid's one
 * "wildcard" cell ({@link MutationOptions.wildcard}): `2.5x` reads as a
 * clearly bolder nudge without being so wide it swamps the gentler cells'
 * whole reason for existing (a range of "how different" across the grid).
 * Rotation/w-rotation still wrap through {@link wrapAngle} at the wider
 * range, so a widened rotation jitter never silently escapes `(-π, π]`.
 */
const WILDCARD_SPREAD = 2.5;

/** Non-`linear` variation types the wildcard structural kick can swap into
 * (see {@link applyStructuralKick}) — the same "real warp, not the affine
 * identity" set `random-system.ts`'s own `NON_LINEAR_VARIATION_TYPES` rolls
 * from, duplicated here for the same reason {@link uniform} is: this module
 * only reaches into `random-system.ts` through its public exports. */
const NON_LINEAR_VARIATION_TYPES = VARIATION_TYPES.filter(
  // PDJ's flam3 default is four zero coefficients, hence a constant map,
  // and perspective's default distance 0 and parabola's zero amplitudes
  // are too. Wildcard swaps do not invent parameters, so none is an honest
  // target.
  (type) =>
    type !== "linear" &&
    type !== "pdj" &&
    type !== "perspective" &&
    type !== "parabola" &&
    type !== "pre_blur" &&
    // conic's flam3 default (eccentricity 0) is the zero map.
    type !== "conic" &&
    // so is modulus's (half-widths 0, 0).
    type !== "modulus" &&
    // so is mobius' (all eight coefficients 0).
    type !== "mobius",
);

/**
 * Candidates tried before giving up and returning the best-scoring one seen
 * (mirrors {@link randomSystem}'s `MAX_ATTEMPTS`, just smaller): a mutation
 * starts from an already-plausible system, so it needs far fewer rerolls to
 * clear the gate than a from-scratch roll does.
 */
const MUTATION_MAX_ATTEMPTS = 8;
/** Consecutive independent probes a candidate must clear (mirrors
 * {@link randomSystem}'s `STABILITY_PROBES`, at a smaller count for the same
 * reason as {@link MUTATION_MAX_ATTEMPTS}: a mutant starts closer to a
 * healthy attractor than a blind roll does, so it needs less convincing). */
const MUTATION_STABILITY_PROBES = 2;

/** Jitter one scale axis: multiply the MAGNITUDE by a `U(1 ± halfRange)`
 * factor, clamp the magnitude, then reapply the original sign — a negative
 * axis is a mirror (`random-system.ts`'s `randomReflection`), and a mutation
 * must never flip or erase that handedness. */
function jitterScaleAxis(
  rng: Rng,
  value: number,
  halfRange: number,
  spread: number,
): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(rng, 1 - halfRange * spread, 1 + halfRange * spread),
    Math.abs(value),
    SCALE_CLAMP_MIN,
    SCALE_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/** {@link jitterScaleAxis}'s `w.scale` twin: same sign-preserving magnitude
 * jitter, clamped to the Scale W slider's own span instead. */
function jitterWScale(rng: Rng, value: number, spread: number): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(
        rng,
        1 - W_SCALE_JITTER_HALF_RANGE * spread,
        1 + W_SCALE_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(value),
    W_SCALE_CLAMP_MIN,
    W_SCALE_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/** Jitter a variation's weight: multiply the MAGNITUDE by a `U(1 ± halfRange)`
 * factor, clamp the magnitude to `[{@link VARIATION_WEIGHT_CLAMP_MIN},
 * {@link VARIATION_WEIGHT_CLAMP_MAX}]`, then reapply the original sign —
 * {@link jitterWScale}'s sign-preserving shape, one module up: a mutation
 * nudges how strongly a variation acts, never which side of zero it acts
 * from. For `weight >= 0` this is bit-identical to the old
 * plain-clamp behavior, so every positive-weight mutation stream is
 * unchanged. Exactly one {@link uniform} draw per call, as before, so the
 * fixed-seed golden-snapshot test's rng-draw count doesn't shift. */
function jitterVariationWeight(
  rng: Rng,
  weight: number,
  spread: number,
): number {
  const magnitude = clampFromSource(
    Math.abs(weight) *
      uniform(
        rng,
        1 - VARIATION_WEIGHT_JITTER_HALF_RANGE * spread,
        1 + VARIATION_WEIGHT_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(weight),
    VARIATION_WEIGHT_CLAMP_MIN,
    VARIATION_WEIGHT_CLAMP_MAX,
  );
  return weight < 0 ? -magnitude : magnitude;
}

/** Multiplicative jitter for a fold radius (`minRadius`/`fixedRadius`):
 * magnitude only, no sign game like {@link jitterScaleAxis} needs — a fold
 * radius is always positive — clamped into [{@link FOLD_RADIUS_CLAMP_MIN},
 * {@link FOLD_RADIUS_CLAMP_MAX}]. */
function jitterFoldRadius(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FOLD_RADIUS_JITTER_HALF_RANGE * spread,
        1 + FOLD_RADIUS_JITTER_HALF_RANGE * spread,
      ),
    value,
    FOLD_RADIUS_CLAMP_MIN,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/** Additive jitter for `boxLimit`, floored at exactly 0 — never {@link
 * FOLD_RADIUS_CLAMP_MIN}, see {@link BOX_LIMIT_JITTER} — and ceiled at
 * {@link FOLD_RADIUS_CLAMP_MAX} for the same repeated-re-mutation reason
 * every other field in this file has an upper bound. */
function jitterBoxLimit(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value + uniform(rng, -BOX_LIMIT_JITTER * spread, BOX_LIMIT_JITTER * spread),
    value,
    0,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/**
 * Multiplicative, sign-preserving jitter for a julia-family power
 * (`julianPower`/`juliascopePower`): {@link jitterScaleAxis}'s shape — a
 * power's SIGN is shape (a negative power runs the spiral backwards, flam3's
 * own real-valued behavior), so a mutation nudges how many sectors fan out,
 * never which side of zero they fan on. Clamped at
 * {@link JULIA_POWER_FLOOR} in magnitude — imported, so a mutant can never
 * cross into the resolver's fallback domain — and at
 * {@link FOLD_RADIUS_CLAMP_MAX} for the repeated-re-mutation ceiling.
 */
function jitterJuliaPower(rng: Rng, value: number, spread: number): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(
        rng,
        1 - FOLD_RADIUS_JITTER_HALF_RANGE * spread,
        1 + FOLD_RADIUS_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(value),
    JULIA_POWER_FLOOR,
    FOLD_RADIUS_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/**
 * Additive jitter for a curl coefficient or a julia-family `dist`:
 * `U(-0.08, 0.08)`·spread, matching {@link BOX_LIMIT_JITTER}'s magnitude —
 * additive rather than multiplicative (unlike the radii and the power
 * above) so a deliberate 0 can still move under a mutation instead of
 * multiplying to a permanent 0. Both `dist = 0` (a unit ring) and `c1 = 0`
 * (a pure c2 term) are legitimate authored shapes the resolvers keep, and
 * the clamp bounds are the same repeated-re-mutation ceiling ±
 * {@link FOLD_RADIUS_CLAMP_MAX}.
 */
const CURL_COEFFICIENT_JITTER = 0.08;
function jitterVariationCoefficient(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return jitterWithinSpan(
    rng,
    value,
    CURL_COEFFICIENT_JITTER * spread,
    FOLD_RADIUS_CLAMP_MAX,
  );
}

/** The exact-flam3 additions use their editor/flam3 authoring domains rather
 * than curl's older repeated-mutation ceiling. */
const BIPOLAR_SHIFT_CLAMP = 1;
const PDJ_COEFFICIENT_CLAMP = 3;
/** rectangles' cell size: the editor's authoring span. */
const RECTANGLES_SIZE_CLAMP = 2;
/** flam3 batch 2, each its editor span: rings2_val follows flam3's
 * `[0, 2]` randomizer (mirrored — the band width squares the sign away),
 * the two angles (quarter turns) flam3's `[-1, 1]`, and perspective's
 * distance spans flam3's `[1, 3]` randomizer with room either side. */
const RINGS2_VAL_CLAMP = 2;
const BATCH2_ANGLE_CLAMP = 1;
const PERSPECTIVE_DIST_CLAMP = 4;
/** flam3 batch 3, super_shape — the Electric Sheep corpus's spans (m up to
 * 10, n1 up to 40, n2/n3 up to ~34, holes up to ~4.3) with the editor's
 * rounding; rnd clamps to [0, 1], flam3's parser clamp. */
const SUPER_SHAPE_M_CLAMP = 12;
const SUPER_SHAPE_EXPONENT_CLAMP = 40;
const SUPER_SHAPE_HOLES_CLAMP = 4;
/** flam3 batch 5, each its editor span, from the Electric Sheep corpus:
 * parabola amplitudes and waves2 scales up to ~1.5, waves2 frequencies to
 * 22.5, disc2 rot to ~4.2; disc2 twist spans past ±2π so both of flam3's
 * precalc branches stay reachable. */
const PARABOLA_AMPLITUDE_CLAMP = 2;
const WAVES2_SCALE_CLAMP = 2;
const WAVES2_FREQ_CLAMP = 25;
const DISC2_ROT_CLAMP = 5;
const DISC2_TWIST_CLAMP = 7;
function jitterExactFlam3Coefficient(
  rng: Rng,
  value: number,
  spread: number,
  limit: number,
  floor = -limit,
): number {
  return clampFromSource(
    value +
      uniform(
        rng,
        -CURL_COEFFICIENT_JITTER * spread,
        CURL_COEFFICIENT_JITTER * spread,
      ),
    value,
    floor,
    limit,
  );
}

/**
 * Jitter one variation entry: `weight` always moves (unchanged
 * rule), and — for the fold family (`boxfold`/`spherefold`/
 * `mandelbox`, see `variations.ts`'s `isFoldVariationType`) — each of
 * `minRadius`/`fixedRadius`/`boxLimit` that is already PRESENT on `v` is
 * nudged and clamped (see {@link jitterFoldRadius}/{@link jitterBoxLimit}).
 * For parameterized variations the same rule applies to their own fields
 * through {@link jitterParametricVariationEntry}, routed from
 * here so every call site dispatches through one function. An absent length
 * or parameter ALWAYS stays absent — a mutation never materializes one,
 * `wildcard` included.
 *
 * That is narrower than "a mutation nudges what the author has" would
 * otherwise suggest, and deliberately so. The rule first shipped as the
 * mitigation for a CPU/GPU divergence: every shader mirror was still frozen
 * at the classic 0.5 / 1 / 1, so a document carrying non-classic radii
 * rendered one object on the CPU estimators and a DIFFERENT one on every GPU
 * path, and no in-app producer was allowed to create such a document. That
 * divergence is CLOSED — `surface-material.ts`, `surface-de-gpu.ts` and both
 * flame kernels all read the authored lengths now, and
 * `surface-material-4d.ts` needed nothing, carrying no fold GLSL at all. The
 * rule stays anyway, now by CHOICE: a mutation grid must stay a grid of the
 * system you brought it, so a cell may perturb a length the author already
 * carries but must never invent shape parameters the base system never had.
 * Perturbing a length that is already present is fine: that document is
 * already in that state, and silently resetting an authored field would be
 * worse.
 *
 * `minRadius` is additionally capped at the resolved `fixedRadius` —
 * whether that came from this same call or, when `fixedRadius` is absent
 * (and so stays absent), the classic 1 — mirroring `resolveFoldRadii`'s own
 * domain rule that the mid shell can never invert backwards.
 *
 * The entry is COPIED rather than rebuilt from `type` and `weight`, so a
 * field this function has no rule for rides through untouched instead of
 * vanishing — the same shape `persist.ts` and `morph.ts` carry, and the
 * variation-level reading of this file's own "no key is ever invented or
 * dropped" promise. Today that only matters for a hand-authored fold length
 * on a NON-fold type, where the three fields are inert; it matters more the
 * next time `Variation` grows a field, because an explicit rebuild fails
 * CLOSED and drops it silently.
 */
function jitterVariationEntry(
  rng: Rng,
  v: Variation,
  spread: number,
): Variation {
  // Parameterized variations have their own parameter rules — same
  // weight jitter, family-specific parameters, absent stays absent. Routed
  // here so every jitter call site dispatches through ONE function.
  if (
    isParametricVariationType(v.type) ||
    v.type === "bipolar" ||
    v.type === "pdj" ||
    v.type === "rectangles" ||
    v.type === "rings2" ||
    v.type === "radial_blur" ||
    v.type === "perspective" ||
    v.type === "super_shape" ||
    v.type === "parabola" ||
    v.type === "waves2" ||
    v.type === "disc2" ||
    v.type === "flower" ||
    v.type === "blob" ||
    v.type === "ngon" ||
    v.type === "fan2" ||
    v.type === "pie" ||
    v.type === "conic" ||
    v.type === "split" ||
    v.type === "bent2" ||
    v.type === "wedge_sph" ||
    v.type === "cell" ||
    v.type === "escher" ||
    v.type === "modulus" ||
    v.type === "splits" ||
    v.type === "stripes" ||
    v.type === "whorl" ||
    v.type === "flux" ||
    v.type === "cpow" ||
    v.type === "curve" ||
    v.type === "lazysusan" ||
    v.type === "oscilloscope" ||
    v.type === "popcorn2" ||
    v.type === "separation" ||
    v.type === "wedge" ||
    v.type === "wedge_julia" ||
    v.type === "auger" ||
    v.type === "mobius"
  ) {
    return jitterParametricVariationEntry(rng, v, spread);
  }
  const result: Variation = {
    ...v,
    weight: jitterVariationWeight(rng, v.weight, spread),
  };
  if (!isFoldVariationType(v.type)) return result;

  let fixedRadius: number | undefined;
  if (v.fixedRadius !== undefined) {
    fixedRadius = jitterFoldRadius(rng, v.fixedRadius, spread);
    result.fixedRadius = fixedRadius;
  }

  if (v.minRadius !== undefined) {
    const ceiling = fixedRadius ?? CLASSIC_FOLD_RADII.fixedRadius;
    result.minRadius = Math.min(
      jitterFoldRadius(rng, v.minRadius, spread),
      ceiling,
    );
  }

  if (v.boxLimit !== undefined) {
    result.boxLimit = jitterBoxLimit(rng, v.boxLimit, spread);
  }

  return result;
}

/**
 * Jitter one parametric variation entry: `weight` always moves (the
 * unchanged rule, same as every other type), and each of the family's own
 * parameters that is already PRESENT on `v` is nudged — the powers through
 * {@link jitterJuliaPower}'s sign-preserving shape, the dist/c1/c2
 * coefficients, bipolar shift, and PDJ coefficients through
 * {@link jitterVariationCoefficient}'s additive one.
 * An absent parameter ALWAYS stays absent — a mutation never materializes
 * one, `wildcard` included. The fold-radii arm's exact verdict one feature
 * over: a mutation grid must stay a grid of the system you brought it, so a
 * cell may perturb a parameter the author already carries but must never
 * invent shape parameters the base system never had. The entry is COPIED
 * rather than rebuilt ({@link jitterVariationEntry}'s standing rule), so a
 * field this function has no rule for rides through untouched.
 */
function jitterParametricVariationEntry(
  rng: Rng,
  v: Variation,
  spread: number,
): Variation {
  const result: Variation = {
    ...v,
    weight: jitterVariationWeight(rng, v.weight, spread),
  };
  if (v.curlC1 !== undefined) {
    result.curlC1 = jitterVariationCoefficient(rng, v.curlC1, spread);
  }
  if (v.curlC2 !== undefined) {
    result.curlC2 = jitterVariationCoefficient(rng, v.curlC2, spread);
  }
  if (v.bipolarShift !== undefined) {
    result.bipolarShift = jitterExactFlam3Coefficient(
      rng,
      v.bipolarShift,
      spread,
      BIPOLAR_SHIFT_CLAMP,
    );
  }
  if (v.pdjA !== undefined) {
    result.pdjA = jitterExactFlam3Coefficient(
      rng,
      v.pdjA,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjB !== undefined) {
    result.pdjB = jitterExactFlam3Coefficient(
      rng,
      v.pdjB,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjC !== undefined) {
    result.pdjC = jitterExactFlam3Coefficient(
      rng,
      v.pdjC,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.pdjD !== undefined) {
    result.pdjD = jitterExactFlam3Coefficient(
      rng,
      v.pdjD,
      spread,
      PDJ_COEFFICIENT_CLAMP,
    );
  }
  if (v.rectanglesX !== undefined) {
    result.rectanglesX = jitterExactFlam3Coefficient(
      rng,
      v.rectanglesX,
      spread,
      RECTANGLES_SIZE_CLAMP,
    );
  }
  if (v.rectanglesY !== undefined) {
    result.rectanglesY = jitterExactFlam3Coefficient(
      rng,
      v.rectanglesY,
      spread,
      RECTANGLES_SIZE_CLAMP,
    );
  }
  if (v.rings2Val !== undefined) {
    result.rings2Val = jitterExactFlam3Coefficient(
      rng,
      v.rings2Val,
      spread,
      RINGS2_VAL_CLAMP,
    );
  }
  if (v.radialBlurAngle !== undefined) {
    result.radialBlurAngle = jitterExactFlam3Coefficient(
      rng,
      v.radialBlurAngle,
      spread,
      BATCH2_ANGLE_CLAMP,
    );
  }
  if (v.perspectiveAngle !== undefined) {
    result.perspectiveAngle = jitterExactFlam3Coefficient(
      rng,
      v.perspectiveAngle,
      spread,
      BATCH2_ANGLE_CLAMP,
    );
  }
  if (v.perspectiveDist !== undefined) {
    result.perspectiveDist = jitterExactFlam3Coefficient(
      rng,
      v.perspectiveDist,
      spread,
      PERSPECTIVE_DIST_CLAMP,
    );
  }
  if (v.superShapeRnd !== undefined) {
    result.superShapeRnd = jitterExactFlam3Coefficient(
      rng,
      v.superShapeRnd,
      spread,
      1,
      0,
    );
  }
  if (v.superShapeM !== undefined) {
    result.superShapeM = jitterExactFlam3Coefficient(
      rng,
      v.superShapeM,
      spread,
      SUPER_SHAPE_M_CLAMP,
    );
  }
  if (v.superShapeN1 !== undefined) {
    result.superShapeN1 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN1,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
    );
  }
  if (v.superShapeN2 !== undefined) {
    result.superShapeN2 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN2,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
    );
  }
  if (v.superShapeN3 !== undefined) {
    result.superShapeN3 = jitterExactFlam3Coefficient(
      rng,
      v.superShapeN3,
      spread,
      SUPER_SHAPE_EXPONENT_CLAMP,
    );
  }
  if (v.superShapeHoles !== undefined) {
    result.superShapeHoles = jitterExactFlam3Coefficient(
      rng,
      v.superShapeHoles,
      spread,
      SUPER_SHAPE_HOLES_CLAMP,
    );
  }
  if (v.parabolaHeight !== undefined) {
    result.parabolaHeight = jitterExactFlam3Coefficient(
      rng,
      v.parabolaHeight,
      spread,
      PARABOLA_AMPLITUDE_CLAMP,
    );
  }
  if (v.parabolaWidth !== undefined) {
    result.parabolaWidth = jitterExactFlam3Coefficient(
      rng,
      v.parabolaWidth,
      spread,
      PARABOLA_AMPLITUDE_CLAMP,
    );
  }
  if (v.waves2ScaleX !== undefined) {
    result.waves2ScaleX = jitterExactFlam3Coefficient(
      rng,
      v.waves2ScaleX,
      spread,
      WAVES2_SCALE_CLAMP,
    );
  }
  if (v.waves2ScaleY !== undefined) {
    result.waves2ScaleY = jitterExactFlam3Coefficient(
      rng,
      v.waves2ScaleY,
      spread,
      WAVES2_SCALE_CLAMP,
    );
  }
  if (v.waves2FreqX !== undefined) {
    result.waves2FreqX = jitterExactFlam3Coefficient(
      rng,
      v.waves2FreqX,
      spread,
      WAVES2_FREQ_CLAMP,
    );
  }
  if (v.waves2FreqY !== undefined) {
    result.waves2FreqY = jitterExactFlam3Coefficient(
      rng,
      v.waves2FreqY,
      spread,
      WAVES2_FREQ_CLAMP,
    );
  }
  if (v.disc2Rot !== undefined) {
    result.disc2Rot = jitterExactFlam3Coefficient(
      rng,
      v.disc2Rot,
      spread,
      DISC2_ROT_CLAMP,
    );
  }
  if (v.disc2Twist !== undefined) {
    result.disc2Twist = jitterExactFlam3Coefficient(
      rng,
      v.disc2Twist,
      spread,
      DISC2_TWIST_CLAMP,
    );
  }
  if (v.flowerPetals !== undefined) {
    result.flowerPetals = jitterExactFlam3Coefficient(
      rng,
      v.flowerPetals,
      spread,
      12,
    );
  }
  if (v.flowerHoles !== undefined) {
    result.flowerHoles = jitterExactFlam3Coefficient(
      rng,
      v.flowerHoles,
      spread,
      4,
    );
  }
  if (v.blobLow !== undefined) {
    result.blobLow = jitterExactFlam3Coefficient(rng, v.blobLow, spread, 2);
  }
  if (v.blobHigh !== undefined) {
    result.blobHigh = jitterExactFlam3Coefficient(rng, v.blobHigh, spread, 2);
  }
  if (v.blobWaves !== undefined) {
    result.blobWaves = jitterExactFlam3Coefficient(
      rng,
      v.blobWaves,
      spread,
      16,
    );
  }
  if (v.ngonSides !== undefined) {
    result.ngonSides = jitterExactFlam3Coefficient(
      rng,
      v.ngonSides,
      spread,
      16,
    );
  }
  if (v.ngonPower !== undefined) {
    result.ngonPower = jitterExactFlam3Coefficient(rng, v.ngonPower, spread, 4);
  }
  if (v.ngonCorners !== undefined) {
    result.ngonCorners = jitterExactFlam3Coefficient(
      rng,
      v.ngonCorners,
      spread,
      9,
    );
  }
  if (v.ngonCircle !== undefined) {
    result.ngonCircle = jitterExactFlam3Coefficient(
      rng,
      v.ngonCircle,
      spread,
      5,
    );
  }
  if (v.fan2X !== undefined) {
    result.fan2X = jitterExactFlam3Coefficient(rng, v.fan2X, spread, 2);
  }
  if (v.fan2Y !== undefined) {
    result.fan2Y = jitterExactFlam3Coefficient(rng, v.fan2Y, spread, 10);
  }
  if (v.pieSlices !== undefined) {
    result.pieSlices = jitterExactFlam3Coefficient(
      rng,
      v.pieSlices,
      spread,
      12,
    );
  }
  if (v.pieRotation !== undefined) {
    result.pieRotation = jitterExactFlam3Coefficient(
      rng,
      v.pieRotation,
      spread,
      7,
    );
  }
  if (v.pieThickness !== undefined) {
    result.pieThickness = jitterExactFlam3Coefficient(
      rng,
      v.pieThickness,
      spread,
      1,
      0,
    );
  }
  // flam3 batch 6, each to its editor span (the corpus's own ranges sit
  // inside: eccentricity [0, 1], holes [0, 3], split sizes to ~3, bent2
  // factors to ~1.5, wedge_sph angle [0, π], hole ±0.5, count 1..5).
  if (v.conicEccentricity !== undefined) {
    result.conicEccentricity = jitterExactFlam3Coefficient(
      rng,
      v.conicEccentricity,
      spread,
      2,
    );
  }
  if (v.conicHoles !== undefined) {
    result.conicHoles = jitterExactFlam3Coefficient(
      rng,
      v.conicHoles,
      spread,
      4,
    );
  }
  if (v.splitXSize !== undefined) {
    result.splitXSize = jitterExactFlam3Coefficient(
      rng,
      v.splitXSize,
      spread,
      3,
    );
  }
  if (v.splitYSize !== undefined) {
    result.splitYSize = jitterExactFlam3Coefficient(
      rng,
      v.splitYSize,
      spread,
      3,
    );
  }
  if (v.bent2X !== undefined) {
    result.bent2X = jitterExactFlam3Coefficient(rng, v.bent2X, spread, 2);
  }
  if (v.bent2Y !== undefined) {
    result.bent2Y = jitterExactFlam3Coefficient(rng, v.bent2Y, spread, 2);
  }
  if (v.wedgeSphAngle !== undefined) {
    result.wedgeSphAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphAngle,
      spread,
      4,
    );
  }
  if (v.wedgeSphHole !== undefined) {
    result.wedgeSphHole = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphHole,
      spread,
      1,
    );
  }
  if (v.wedgeSphCount !== undefined) {
    result.wedgeSphCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphCount,
      spread,
      8,
    );
  }
  if (v.wedgeSphSwirl !== undefined) {
    result.wedgeSphSwirl = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSphSwirl,
      spread,
      2,
    );
  }
  // flam3 batch 9, each to its editor span (the corpus's own ranges sit
  // inside — see ui.ts's PARAMETRIC_PARAM_BOUNDS).
  if (v.cellSize !== undefined) {
    result.cellSize = jitterExactFlam3Coefficient(
      rng,
      v.cellSize,
      spread,
      3,
      0,
    );
  }
  if (v.escherBeta !== undefined) {
    result.escherBeta = jitterExactFlam3Coefficient(
      rng,
      v.escherBeta,
      spread,
      3.2,
    );
  }
  if (v.modulusX !== undefined) {
    result.modulusX = jitterExactFlam3Coefficient(rng, v.modulusX, spread, 1);
  }
  if (v.modulusY !== undefined) {
    result.modulusY = jitterExactFlam3Coefficient(rng, v.modulusY, spread, 1);
  }
  if (v.splitsX !== undefined) {
    result.splitsX = jitterExactFlam3Coefficient(rng, v.splitsX, spread, 2);
  }
  if (v.splitsY !== undefined) {
    result.splitsY = jitterExactFlam3Coefficient(rng, v.splitsY, spread, 2);
  }
  if (v.stripesSpace !== undefined) {
    result.stripesSpace = jitterExactFlam3Coefficient(
      rng,
      v.stripesSpace,
      spread,
      1,
      0,
    );
  }
  if (v.stripesWarp !== undefined) {
    result.stripesWarp = jitterExactFlam3Coefficient(
      rng,
      v.stripesWarp,
      spread,
      5,
    );
  }
  if (v.whorlInside !== undefined) {
    result.whorlInside = jitterExactFlam3Coefficient(
      rng,
      v.whorlInside,
      spread,
      1,
    );
  }
  if (v.whorlOutside !== undefined) {
    result.whorlOutside = jitterExactFlam3Coefficient(
      rng,
      v.whorlOutside,
      spread,
      1,
    );
  }
  if (v.fluxSpread !== undefined) {
    result.fluxSpread = jitterExactFlam3Coefficient(
      rng,
      v.fluxSpread,
      spread,
      1,
      0,
    );
  }
  // flam3 batch 10, each to its editor span (ui.ts's PARAMETRIC_PARAM_BOUNDS).
  if (v.cpowR !== undefined) {
    result.cpowR = jitterExactFlam3Coefficient(rng, v.cpowR, spread, 3);
  }
  if (v.cpowI !== undefined) {
    result.cpowI = jitterExactFlam3Coefficient(rng, v.cpowI, spread, 1);
  }
  if (v.cpowPower !== undefined) {
    result.cpowPower = jitterExactFlam3Coefficient(rng, v.cpowPower, spread, 6);
  }
  if (v.curveXAmp !== undefined) {
    result.curveXAmp = jitterExactFlam3Coefficient(rng, v.curveXAmp, spread, 3);
  }
  if (v.curveYAmp !== undefined) {
    result.curveYAmp = jitterExactFlam3Coefficient(rng, v.curveYAmp, spread, 3);
  }
  if (v.curveXLength !== undefined) {
    result.curveXLength = jitterExactFlam3Coefficient(
      rng,
      v.curveXLength,
      spread,
      3,
      0,
    );
  }
  if (v.curveYLength !== undefined) {
    result.curveYLength = jitterExactFlam3Coefficient(
      rng,
      v.curveYLength,
      spread,
      3,
      0,
    );
  }
  if (v.lazysusanSpace !== undefined) {
    result.lazysusanSpace = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanSpace,
      spread,
      2,
    );
  }
  if (v.lazysusanTwist !== undefined) {
    result.lazysusanTwist = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanTwist,
      spread,
      2,
    );
  }
  if (v.lazysusanSpin !== undefined) {
    result.lazysusanSpin = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanSpin,
      spread,
      3.2,
    );
  }
  if (v.lazysusanX !== undefined) {
    result.lazysusanX = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanX,
      spread,
      2,
    );
  }
  if (v.lazysusanY !== undefined) {
    result.lazysusanY = jitterExactFlam3Coefficient(
      rng,
      v.lazysusanY,
      spread,
      2,
    );
  }
  if (v.oscilloscopeSeparation !== undefined) {
    result.oscilloscopeSeparation = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeSeparation,
      spread,
      2,
      0,
    );
  }
  if (v.oscilloscopeFrequency !== undefined) {
    result.oscilloscopeFrequency = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeFrequency,
      spread,
      3.2,
    );
  }
  if (v.oscilloscopeAmplitude !== undefined) {
    result.oscilloscopeAmplitude = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeAmplitude,
      spread,
      3,
      0,
    );
  }
  if (v.oscilloscopeDamping !== undefined) {
    result.oscilloscopeDamping = jitterExactFlam3Coefficient(
      rng,
      v.oscilloscopeDamping,
      spread,
      1,
      0,
    );
  }
  if (v.popcorn2X !== undefined) {
    result.popcorn2X = jitterExactFlam3Coefficient(
      rng,
      v.popcorn2X,
      spread,
      0.5,
    );
  }
  if (v.popcorn2Y !== undefined) {
    result.popcorn2Y = jitterExactFlam3Coefficient(
      rng,
      v.popcorn2Y,
      spread,
      0.5,
    );
  }
  if (v.popcorn2C !== undefined) {
    result.popcorn2C = jitterExactFlam3Coefficient(rng, v.popcorn2C, spread, 5);
  }
  if (v.separationX !== undefined) {
    result.separationX = jitterExactFlam3Coefficient(
      rng,
      v.separationX,
      spread,
      2,
    );
  }
  if (v.separationXInside !== undefined) {
    result.separationXInside = jitterExactFlam3Coefficient(
      rng,
      v.separationXInside,
      spread,
      2,
    );
  }
  if (v.separationY !== undefined) {
    result.separationY = jitterExactFlam3Coefficient(
      rng,
      v.separationY,
      spread,
      2,
    );
  }
  if (v.separationYInside !== undefined) {
    result.separationYInside = jitterExactFlam3Coefficient(
      rng,
      v.separationYInside,
      spread,
      2,
    );
  }
  if (v.wedgeAngle !== undefined) {
    result.wedgeAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeAngle,
      spread,
      3.2,
    );
  }
  if (v.wedgeHole !== undefined) {
    result.wedgeHole = jitterExactFlam3Coefficient(rng, v.wedgeHole, spread, 1);
  }
  if (v.wedgeCount !== undefined) {
    result.wedgeCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeCount,
      spread,
      8,
    );
  }
  if (v.wedgeSwirl !== undefined) {
    result.wedgeSwirl = jitterExactFlam3Coefficient(
      rng,
      v.wedgeSwirl,
      spread,
      2,
    );
  }
  if (v.wedgeJuliaPower !== undefined) {
    result.wedgeJuliaPower = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaPower,
      spread,
      8,
    );
  }
  if (v.wedgeJuliaDist !== undefined) {
    result.wedgeJuliaDist = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaDist,
      spread,
      3,
    );
  }
  if (v.wedgeJuliaCount !== undefined) {
    result.wedgeJuliaCount = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaCount,
      spread,
      8,
    );
  }
  if (v.wedgeJuliaAngle !== undefined) {
    result.wedgeJuliaAngle = jitterExactFlam3Coefficient(
      rng,
      v.wedgeJuliaAngle,
      spread,
      3.2,
    );
  }
  if (v.augerFreq !== undefined) {
    result.augerFreq = jitterExactFlam3Coefficient(rng, v.augerFreq, spread, 6);
  }
  if (v.augerWeight !== undefined) {
    result.augerWeight = jitterExactFlam3Coefficient(
      rng,
      v.augerWeight,
      spread,
      1,
    );
  }
  if (v.augerSym !== undefined) {
    result.augerSym = jitterExactFlam3Coefficient(rng, v.augerSym, spread, 1);
  }
  if (v.augerScale !== undefined) {
    result.augerScale = jitterExactFlam3Coefficient(
      rng,
      v.augerScale,
      spread,
      1,
    );
  }
  if (v.mobiusReA !== undefined) {
    result.mobiusReA = jitterExactFlam3Coefficient(rng, v.mobiusReA, spread, 1);
  }
  if (v.mobiusImA !== undefined) {
    result.mobiusImA = jitterExactFlam3Coefficient(rng, v.mobiusImA, spread, 1);
  }
  if (v.mobiusReB !== undefined) {
    result.mobiusReB = jitterExactFlam3Coefficient(rng, v.mobiusReB, spread, 1);
  }
  if (v.mobiusImB !== undefined) {
    result.mobiusImB = jitterExactFlam3Coefficient(rng, v.mobiusImB, spread, 1);
  }
  if (v.mobiusReC !== undefined) {
    result.mobiusReC = jitterExactFlam3Coefficient(rng, v.mobiusReC, spread, 1);
  }
  if (v.mobiusImC !== undefined) {
    result.mobiusImC = jitterExactFlam3Coefficient(rng, v.mobiusImC, spread, 1);
  }
  if (v.mobiusReD !== undefined) {
    result.mobiusReD = jitterExactFlam3Coefficient(rng, v.mobiusReD, spread, 1);
  }
  if (v.mobiusImD !== undefined) {
    result.mobiusImD = jitterExactFlam3Coefficient(rng, v.mobiusImD, spread, 1);
  }
  if (v.julianDist !== undefined) {
    result.julianDist = jitterVariationCoefficient(rng, v.julianDist, spread);
  }
  if (v.juliascopeDist !== undefined) {
    result.juliascopeDist = jitterVariationCoefficient(
      rng,
      v.juliascopeDist,
      spread,
    );
  }
  if (v.julianPower !== undefined) {
    result.julianPower = jitterJuliaPower(rng, v.julianPower, spread);
  }
  if (v.juliascopePower !== undefined) {
    result.juliascopePower = jitterJuliaPower(rng, v.juliascopePower, spread);
  }
  return result;
}

/** Jitter a present `w.rotation`/`w.shear` sub-object: only the fields
 * actually present on `base` are touched, so a one-plane block stays
 * one-plane. `jitter` supplies the per-component rule — rotation's
 * wrap-through-π behavior ({@link jitterWRotationComponent}) vs. shear's
 * plain symmetric clamp ({@link jitterWShearComponent}). */
function jitterWPlanes(
  rng: Rng,
  base: { xw?: number; yw?: number; zw?: number },
  spread: number,
  jitter: (rng: Rng, value: number, spread: number) => number,
): { xw?: number; yw?: number; zw?: number } {
  const result: { xw?: number; yw?: number; zw?: number } = {};
  if (base.xw !== undefined) result.xw = jitter(rng, base.xw, spread);
  if (base.yw !== undefined) result.yw = jitter(rng, base.yw, spread);
  if (base.zw !== undefined) result.zw = jitter(rng, base.zw, spread);
  return result;
}

function jitterWRotationComponent(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return wrapAngle(
    value +
      uniform(rng, -W_ROTATION_JITTER * spread, W_ROTATION_JITTER * spread),
  );
}

function jitterWShearComponent(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return jitterWithinSpan(rng, value, W_SHEAR_JITTER * spread, W_SHEAR_CLAMP);
}

/** Jitter a present `w` extension: only its present subfields move (absent
 * stays absent — a flat map's `w` stays absent entirely, see
 * {@link jitterTransform}), each per the field-specific rules documented on
 * this module's `W_*` constants. */
function jitterW(rng: Rng, base: WExtension, spread: number): WExtension {
  const w: WExtension = {};
  if (base.position !== undefined) {
    w.position = jitterWithinSpan(
      rng,
      base.position,
      W_POSITION_JITTER * spread,
      W_POSITION_CLAMP,
    );
  }
  if (base.rotation) {
    w.rotation = jitterWPlanes(
      rng,
      base.rotation,
      spread,
      jitterWRotationComponent,
    );
  }
  if (base.scale !== undefined) {
    w.scale = jitterWScale(rng, base.scale, spread);
  }
  if (base.shear) {
    w.shear = jitterWPlanes(rng, base.shear, spread, jitterWShearComponent);
  }
  // The post's w-plane block rides VERBATIM (deep-cloned, never jittered,
  // never materialized): it draws nothing from `rng`, so every existing
  // mutation stream is unchanged, and a grid keeps the post you brought.
  if (base.post !== undefined) w.post = cloneWPost(base.post);
  return w;
}

/** Deep clone of a post's w-plane block (`WExtension.post`). */
function cloneWPost(p: WPostExtension): WPostExtension {
  return {
    ...p,
    ...(p.rotation !== undefined ? { rotation: { ...p.rotation } } : {}),
    ...(p.shear !== undefined ? { shear: { ...p.shear } } : {}),
  };
}

/** Jitter a present `finish.specular`: multiplicative like a fold radius
 * ({@link jitterFoldRadius}) — a positive magnitude, no sign game needed —
 * clamped into [{@link FINISH_SPECULAR_CLAMP_MIN},
 * {@link FINISH_SPECULAR_CLAMP_MAX}]. */
function jitterFinishSpecular(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FINISH_SPECULAR_JITTER_HALF_RANGE * spread,
        1 + FINISH_SPECULAR_JITTER_HALF_RANGE * spread,
      ),
    value,
    FINISH_SPECULAR_CLAMP_MIN,
    FINISH_SPECULAR_CLAMP_MAX,
  );
}

/** Jitter a present `finish.shininess`: the identical multiplicative shape
 * as {@link jitterFinishSpecular}, clamped into
 * [{@link FINISH_SHININESS_CLAMP_MIN}, {@link FINISH_SHININESS_CLAMP_MAX}]. */
function jitterFinishShininess(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FINISH_SHININESS_JITTER_HALF_RANGE * spread,
        1 + FINISH_SHININESS_JITTER_HALF_RANGE * spread,
      ),
    value,
    FINISH_SHININESS_CLAMP_MIN,
    FINISH_SHININESS_CLAMP_MAX,
  );
}

/** Jitter a present `finish.metalness`/`reflect`/`transmit`: additive,
 * matching {@link jitterWShearComponent}'s shape — a `[0, 1]`-authored blend
 * control, not a free strength (the same reasoning
 * {@link COLOR_INDEX_JITTER} documents). */
function jitterFinishUnit(rng: Rng, value: number, spread: number): number {
  return clamp(
    value +
      uniform(rng, -FINISH_UNIT_JITTER * spread, FINISH_UNIT_JITTER * spread),
    FINISH_UNIT_CLAMP_MIN,
    FINISH_UNIT_CLAMP_MAX,
  );
}

/** Jitter a present `finish`: only its present fields move (absent stays
 * absent — a finish with only `metalness` authored stays a metalness-only
 * object, never gains the other four), each per the field-specific rules
 * documented on this module's `FINISH_*` constants above. Mirrors
 * {@link jitterW}'s "only present subfields move" shape, one field family
 * over, on {@link jitterVariationEntry}'s COPY-rather-than-rebuild
 * discipline: `finish` is spread first so a future lighting field this
 * function has no rule for rides through untouched instead of silently
 * vanishing. Patterned albedo remains the separate `surfacePattern` sibling. */
function jitterFinish(
  rng: Rng,
  base: SurfaceFinish,
  spread: number,
): SurfaceFinish {
  const finish: SurfaceFinish = { ...base };
  if (base.specular !== undefined) {
    finish.specular = jitterFinishSpecular(rng, base.specular, spread);
  }
  if (base.shininess !== undefined) {
    finish.shininess = jitterFinishShininess(rng, base.shininess, spread);
  }
  if (base.metalness !== undefined) {
    finish.metalness = jitterFinishUnit(rng, base.metalness, spread);
  }
  if (base.reflect !== undefined) {
    finish.reflect = jitterFinishUnit(rng, base.reflect, spread);
  }
  if (base.transmit !== undefined) {
    finish.transmit = jitterFinishUnit(rng, base.transmit, spread);
  }
  if (base.reflectionTint !== undefined) {
    finish.reflectionTint = jitterFinishUnit(rng, base.reflectionTint, spread);
  }
  return finish;
}

/** Copy a present pattern and perturb only authored numeric leaves. */
function jitterSurfacePattern(
  rng: Rng,
  base: SurfacePattern,
  spread: number,
): SurfacePattern {
  const pattern: SurfacePattern = { ...base };
  if (base.scale !== undefined) {
    pattern.scale = clamp(
      base.scale *
        uniform(
          rng,
          1 - SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE * spread,
          1 + SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE * spread,
        ),
      SURFACE_PATTERN_SCALE_MIN,
      SURFACE_PATTERN_SCALE_MAX,
    );
  }
  if (base.strength !== undefined) {
    pattern.strength = clamp(
      base.strength +
        uniform(
          rng,
          -SURFACE_PATTERN_STRENGTH_JITTER * spread,
          SURFACE_PATTERN_STRENGTH_JITTER * spread,
        ),
      0,
      1,
    );
  }
  return pattern;
}

/**
 * Jitter one base map: every field nudged per this module's documented
 * ranges, scaled by `spread` (`1` for a plain cell, {@link WILDCARD_SPREAD}
 * for the wildcard cell). `id` is preserved (never reassigned — the map
 * identity a mutation grid cell shows must trace back to the base system's
 * own map), and every optional field (`shear`/`variations`/`w`/`colorIndex`/
 * `colorSpeed`/`finish`/`surfacePattern`/`chaos`) stays exactly as present or absent as it is on
 * `base` — no key is ever invented or dropped, fold-family lengths included:
 * see {@link jitterVariationEntry} for why a mutation may perturb a present
 * `minRadius`/`fixedRadius`/`boxLimit` but never materializes an absent one,
 * {@link jitterFinish} for the identical rule applied field-by-field to
 * `finish`, and {@link jitterSurfacePattern} for the separate albedo sibling.
 */
function jitterTransform(rng: Rng, base: Transform, spread: number): Transform {
  const rotation: Vec3 = [
    wrapAngle(
      base.rotation[0] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[1] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[2] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
  ];
  const position: Vec3 = [
    jitterWithinSpan(
      rng,
      base.position[0],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[1],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[2],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
  ];
  const scale: Vec3 = [
    jitterScaleAxis(rng, base.scale[0], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[1], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[2], SCALE_JITTER_HALF_RANGE, spread),
  ];
  const weight = Math.max(
    MIN_WEIGHT,
    (base.weight ?? 1) *
      uniform(
        rng,
        1 - WEIGHT_JITTER_HALF_RANGE * spread,
        1 + WEIGHT_JITTER_HALF_RANGE * spread,
      ),
  );

  const result: Transform = { id: base.id, position, rotation, scale, weight };

  if (base.shear) {
    result.shear = [
      jitterWithinSpan(rng, base.shear[0], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[1], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[2], SHEAR_JITTER * spread, SHEAR_CLAMP),
    ];
  }

  if (base.variations) {
    result.variations = base.variations.map((v) =>
      jitterVariationEntry(rng, v, spread),
    );
  }

  if (base.w) {
    result.w = jitterW(rng, base.w, spread);
  }

  // Placed AFTER every jitter above so a base map carrying neither field
  // draws the exact same RNG sequence as it did before these fields
  // existed — every existing mutation-grid output stays byte-identical.
  if (base.colorIndex !== undefined) {
    result.colorIndex = clamp(
      base.colorIndex +
        uniform(rng, -COLOR_INDEX_JITTER * spread, COLOR_INDEX_JITTER * spread),
      COLOR_INDEX_CLAMP_MIN,
      COLOR_INDEX_CLAMP_MAX,
    );
  }

  if (base.colorSpeed !== undefined) {
    result.colorSpeed = clamp(
      base.colorSpeed +
        uniform(rng, -COLOR_SPEED_JITTER * spread, COLOR_SPEED_JITTER * spread),
      COLOR_SPEED_CLAMP_MIN,
      COLOR_SPEED_CLAMP_MAX,
    );
  }

  // finish placed last for the identical reason colorIndex/colorSpeed sit
  // above shear/variations/w: an existing base map without a `finish` draws
  // no extra RNG here, so every RNG sequence recorded before this field
  // existed stays exactly as it was.
  if (base.finish) {
    result.finish = jitterFinish(rng, base.finish, spread);
  }

  // Pattern comes last and consumes no draws when absent, preserving every
  // pre-pattern fixed-seed mutation exactly.
  if (base.surfacePattern) {
    result.surfacePattern = jitterSurfacePattern(
      rng,
      base.surfacePattern,
      spread,
    );
  }

  // Chaos rows: a PRESENT row is perturbed entrywise (multiplicative, so an
  // exact 0 — a block boundary — stays exactly 0; see
  // CHAOS_JITTER_HALF_RANGE), an absent one is NEVER materialized —
  // the fold lengths' rule applied to selection, and the wildcard's
  // structural kick never invents chi either (it only swaps variation
  // types). Placed after every field above for the same
  // draws-when-present-only sequencing reason as finish/pattern.
  if (base.chaos) {
    result.chaos = base.chaos.map((entry) =>
      Math.max(
        0,
        entry *
          uniform(
            rng,
            1 - CHAOS_JITTER_HALF_RANGE * spread,
            1 + CHAOS_JITTER_HALF_RANGE * spread,
          ),
      ),
    );
  }

  // The emitter spec rides through UNTOUCHED, by reference: a mutation
  // perturbs the transform's OWN TRS — which IS the shape's pose — and
  // never the shape's internal parameters (the shape is the artwork's
  // fixed vocabulary, not a knob field; first-cut stance from the bead
  // that shipped it). Consumes no draws whether present or absent, so
  // every pre-emitter fixed-seed mutation stays byte-identical, and an
  // absent emitter is never materialized (the wildcard's structural kick
  // doesn't invent one either — it only swaps variation types).
  if (base.emitter) {
    result.emitter = base.emitter;
  }

  // Plot opacity rides verbatim, consuming no draws: a hidden helper map
  // must stay hidden in every cell (a nudge would reveal it), and an absent
  // one is never materialized.
  if (base.opacity !== undefined) {
    result.opacity = base.opacity;
  }

  return result;
}

/** Whether the map carries a formula that is a shape of its own, as folding
 * space and raising it to a power are. The wildcard turns such a map: with any
 * other warp in the formula's place the shape is gone. Of 14 scenes that only
 * Surface can draw, 12 then showed a speck, loose dust or nothing; turned, all
 * of them stay whole and look new, 3D and 4D. */
function carriesShapeFormula(map: Transform): boolean {
  return (map.variations ?? []).some(
    ({ type, weight }) =>
      weight !== 0 &&
      (isFoldVariationType(type) || type === "bulb" || type === "qsquare"),
  );
}

/**
 * The wildcard cell's structural kick (see {@link MutationOptions.wildcard}
 * and {@link WILDCARD_SPREAD}), applied to one uniformly-chosen map ON TOP
 * OF its already-widened field jitter:
 *
 * - if `baseMap` carries at least one non-`linear` variation, and none that is
 *   a shape of its own ({@link carriesShapeFormula}), one
 *   uniformly-chosen non-linear entry's `type` is replaced by a type drawn
 *   uniformly from {@link NON_LINEAR_VARIATION_TYPES} minus every type the
 *   map ALREADY carries — its (already-jittered) weight is left alone, so
 *   only the warp changes, not its strength. The exclusion covers the
 *   entry's own current type and its siblings' alike: a blend is a
 *   type -> weight map (see `types.ts`'s `Variation`), so landing on a
 *   sibling's type would merge the two into one warp at the summed weight —
 *   a structural kick that changed nothing structural. The swapped entry
 *   also starts with none of the fold family's `minRadius`/`fixedRadius`/
 *   `boxLimit`, even if the old type had one jittered — a
 *   genuinely different warp carries none of the old one's shape
 *   parameters, exactly as picking a fresh type in the editor would (and
 *   {@link jitterVariationEntry} never materializes one here either, so a
 *   swap can't introduce a fold length the old type lacked);
 * - otherwise (a map with a formula of that kind, a purely affine map, one
 *   with only a `linear` entry, or the degenerate map already carrying every
 *   non-linear warp — no unused type to swap TO) the map's rotation is rerolled
 *   ENTIRELY, uniform `±π` per axis — a bolder structural change than any
 *   additive jitter could read as, standing in for the variation swap.
 *
 * Decided from `baseMap` (not the already-jittered `jitteredMap`) so the
 * branch taken reflects the base system's own structure, not an artifact of
 * this same kick.
 */
function applyStructuralKick(
  rng: Rng,
  baseMap: Transform,
  jitteredMap: Transform,
): Transform {
  const nonLinearIndices = (baseMap.variations ?? []).flatMap((v, i) =>
    v.type !== "linear" ? [i] : [],
  );
  if (nonLinearIndices.length > 0 && !carriesShapeFormula(baseMap)) {
    const pick = nonLinearIndices[Math.floor(rng() * nonLinearIndices.length)];
    const carried = new Set(baseMap.variations!.map((v) => v.type));
    const candidates = NON_LINEAR_VARIATION_TYPES.filter(
      (type) => !carried.has(type),
    );
    if (candidates.length > 0) {
      const newType = candidates[Math.floor(rng() * candidates.length)];
      const variations = jitteredMap.variations!.map((v, i) =>
        i === pick ? { type: newType, weight: v.weight } : v,
      );
      return { ...jitteredMap, variations };
    }
  }
  const rotation: Vec3 = [
    uniform(rng, -Math.PI, Math.PI),
    uniform(rng, -Math.PI, Math.PI),
    uniform(rng, -Math.PI, Math.PI),
  ];
  return { ...jitteredMap, rotation };
}

/** Jitter the optional final-transform lens: ONLY its variation weights and —
 * for a fold-family variation, its PRESENT fold lengths only, never a
 * materialized absent one — move (via {@link jitterVariationEntry}, the same
 * rule a base map's variations follow); its affine fields
 * (position/rotation/scale/shear), `id`, `colorIndex`/`colorSpeed`
 * (inert on a lens the chaos game never picks, see `morph.ts`'s
 * `lerpFinalTransform`), and `finish` all ride by reference, untouched — the
 * lens's warp can strengthen, weaken, or (for `boxfold`, the one fold type
 * the roll ever gives a lens — see `random-system.ts`'s
 * `FINAL_VARIATION_TYPES`) reshape an authored length, but a mutation never
 * relocates, resizes, recolors, or reshades it, and never gives it a fold
 * length it didn't already have. Absent `variations` stays absent. */
function jitterFinalTransform(
  rng: Rng,
  base: Transform,
  spread: number,
): Transform {
  const result: Transform = { ...base };
  if (base.surfacePattern) result.surfacePattern = { ...base.surfacePattern };
  if (base.variations) {
    result.variations = base.variations.map((v) =>
      jitterVariationEntry(rng, v, spread),
    );
  }
  return result;
}

/** Build one mutation candidate: every base map jittered ({@link
 * jitterTransform}), the wildcard cell's one structural kick applied on top
 * (see {@link applyStructuralKick}), the final-transform lens's variation
 * weights nudged (see {@link jitterFinalTransform}), and `symmetry` copied
 * through untouched (its order/axis are discrete design choices, not a
 * continuous field to jitter). */
function buildMutant(
  base: MorphSystem,
  rng: Rng,
  wildcard: boolean,
): MorphSystem {
  const spread = wildcard ? WILDCARD_SPREAD : 1;
  const transforms = base.transforms.map((t) =>
    jitterTransform(rng, t, spread),
  );
  if (wildcard) {
    const index = Math.floor(rng() * transforms.length);
    transforms[index] = applyStructuralKick(
      rng,
      base.transforms[index],
      transforms[index],
    );
  }
  const finalTransform = base.finalTransform
    ? jitterFinalTransform(rng, base.finalTransform, spread)
    : null;
  const symmetry: SymmetryParams = { ...base.symmetry };
  return { transforms, finalTransform, symmetry };
}

/**
 * Perturb `base` into a small variant: a mutation-grid cell. Every
 * numeric field of every base map is nudged by a small random amount (see
 * this module's `*_JITTER`/`*_CLAMP` constants for the exact range and clamp
 * per field — each clamp mirrors an editor slider's own span, widened to
 * include a source value already outside it, see {@link clampFromSource}). Maps are never
 * added or removed, and each keeps its base `id`; every optional field
 * (`shear`/`variations`/`w`, each of `w`'s own subfields, `colorIndex`/
 * `colorSpeed`, and `finish`, each of `finish`'s own subfields) stays
 * exactly as present or absent as it is on `base`, so a flat base system
 * stays flat, a purely-affine map stays purely affine, and an unshaded map
 * stays unshaded. A fold-family variation's `minRadius`/`fixedRadius`/
 * `boxLimit`, and a present `finish`'s own present fields, follow that same
 * rule strictly — perturbed when present, but NEVER materialized when
 * absent, `wildcard` included (see {@link jitterVariationEntry} and
 * {@link jitterFinish} for why: a mutation grid stays a grid of the system
 * you brought it). `symmetry` passes through unchanged, and the
 * final-transform lens
 * (if any) has its variations nudged the same way (its own `colorIndex`/
 * `colorSpeed`/`finish`, like its affine fields, ride by reference — see
 * {@link jitterFinalTransform}).
 *
 * `options.wildcard` widens every jitter range ({@link WILDCARD_SPREAD}) and
 * adds one structural kick on a single uniformly-chosen map (see
 * {@link applyStructuralKick}) — the grid's one cell that reads as a bolder
 * exploration rather than a gentle nudge.
 *
 * Like {@link randomSystem}, a raw jitter can land a dud (an unlucky
 * combination of per-map nudges thinning the attractor or pushing it toward
 * the escape wall), so candidates are quality-gated: up to
 * {@link MUTATION_MAX_ATTEMPTS} candidates are tried, each judged by
 * {@link scoreSystem} — the exact probe `randomSystem` itself uses — over
 * {@link MUTATION_STABILITY_PROBES} consecutive independent probes, folding
 * each score in via `Math.min` so the bookkeeping judges a candidate by its
 * worst evidence, not its luckiest. On exhaustion the best-scoring candidate
 * seen is returned — never `base` itself, and never a throw.
 *
 * Only ever draws from the injected {@link Rng}, so a fixed seed reproduces
 * the exact same mutant, gate probes included.
 */
export function mutateSystem(
  base: MorphSystem,
  rng: Rng,
  options?: MutationOptions,
): MorphSystem {
  const wildcard = options?.wildcard ?? false;
  let candidate = buildMutant(base, rng, wildcard);
  let best = candidate;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < MUTATION_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) candidate = buildMutant(base, rng, wildcard);
    let score = scoreSystem(candidate, rng);
    for (
      let probe = 1;
      probe < MUTATION_STABILITY_PROBES && score >= MIN_OCCUPIED_CELLS;
      probe++
    ) {
      // Stability gate, mirroring randomSystem's: folding each score in via
      // min() keeps the best-candidate bookkeeping judging by worst evidence
      // seen.
      score = Math.min(score, scoreSystem(candidate, rng));
    }
    if (score >= MIN_OCCUPIED_CELLS) return candidate;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** Internal stream name used only to choose which map receives a wildcard.
 * It owns no document field; the chosen action is subsequently performed by
 * either `spatialGeometry` or `nonlinearVariations` and obeys that lock. */
const WILDCARD_PLAN_STREAM = "wildcardPlan";
/** Quality never consumes a mutation-domain stream. */
const QUALITY_STREAM = "quality";

interface SeededMutationContext {
  algorithmVersion: SeededMutationAlgorithmVersion;
  nodeSeed: number;
  childOrdinal: number;
  wildcard: boolean;
  needs: MutationNeeds;
}

/** FNV-1a followed by a small integer avalanche. Length-prefixed parts avoid
 * delimiter ambiguity while keeping the derivation portable and dependency
 * free. This hash is part of seeded mutation algorithm v1. */
function deriveMutationSeed(parts: readonly (number | string)[]): number {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    const value = String(part);
    const framed = `${value.length}:${value}`;
    for (let i = 0; i < framed.length; i++) {
      hash ^= framed.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

function derivedMutationRng(
  context: SeededMutationContext,
  attempt: number,
  stream: MutationDomain | typeof WILDCARD_PLAN_STREAM | typeof QUALITY_STREAM,
  stableKey: string,
): Rng {
  return mulberry32(
    deriveMutationSeed([
      context.algorithmVersion,
      context.nodeSeed >>> 0,
      context.childOrdinal,
      attempt,
      stream,
      stableKey,
    ]),
  );
}

/** The document-order coordinate disambiguates duplicate/session-local ids;
 * the id makes accidental reordering visible in the seed coordinate. */
function stableMapKey(map: Transform, index: number): string {
  return `map:${index}:id:${map.id}`;
}

/** Deep-copy every mutable authored field the mutation kernel knows about.
 * Unknown/scalar future fields ride through via the leading spread, and the
 * emitter deliberately retains legacy's immutable-by-contract reference. */
function cloneTransformForMutation(base: Transform): Transform {
  const result: Transform = {
    ...base,
    position: [...base.position] as Vec3,
    rotation: [...base.rotation] as Vec3,
    scale: [...base.scale] as Vec3,
  };
  if (base.shear !== undefined) result.shear = [...base.shear] as Vec3;
  // The post-affine is cloned DEEP (fresh m/t arrays) but never
  // MATERIALIZED: a jitter arm perturbs a present post below, an absent
  // one stays absent — the folds' rule, so a mutation grid stays a grid of
  // the system you brought it.
  if (base.post !== undefined) {
    result.post = { m: [...base.post.m], t: [...base.post.t] as Vec3 };
  }
  if (base.variations !== undefined) {
    result.variations = base.variations.map((variation) => ({ ...variation }));
  }
  if (base.w !== undefined) {
    result.w = {
      ...base.w,
      ...(base.w.rotation !== undefined
        ? { rotation: { ...base.w.rotation } }
        : {}),
      ...(base.w.shear !== undefined ? { shear: { ...base.w.shear } } : {}),
      ...(base.w.post !== undefined ? { post: cloneWPost(base.w.post) } : {}),
    };
  }
  if (base.chaos !== undefined) result.chaos = [...base.chaos];
  if (base.finish !== undefined) result.finish = { ...base.finish };
  if (base.surfacePattern !== undefined) {
    result.surfacePattern = { ...base.surfacePattern };
  }
  return result;
}

function mutateSpatialGeometry(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { evenScale }: MutationNeeds,
): void {
  result.rotation = [
    wrapAngle(
      base.rotation[0] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[1] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[2] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
  ];
  result.position = [
    jitterWithinSpan(
      rng,
      base.position[0],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[1],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[2],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
  ];
  result.scale = [
    jitterScaleAxis(rng, base.scale[0], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[1], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[2], SCALE_JITTER_HALF_RANGE, spread),
  ];
  if (evenScale) {
    // A W scale of its own cannot follow, being another domain's: then the
    // whole map keeps its size.
    const all = base.w?.scale === undefined && base.scale[0] !== 0;
    const factor = all ? result.scale[0] / base.scale[0] : 1;
    result.scale = base.scale.map((v) => v * factor) as Vec3;
    return;
  }
  if (base.shear !== undefined) {
    result.shear = [
      jitterWithinSpan(rng, base.shear[0], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[1], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[2], SHEAR_JITTER * spread, SHEAR_CLAMP),
    ];
  }
}

function mutateNonlinearVariations(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { strength }: MutationNeeds,
): void {
  if (base.variations !== undefined) {
    result.variations = base.variations.map((variation) => {
      const entry = jitterVariationEntry(rng, variation, spread);
      return strength ? { ...entry, weight: variation.weight } : entry;
    });
  }
}

function mutateFourDExtension(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { evenScale }: MutationNeeds,
): void {
  if (base.w === undefined) return;
  result.w = jitterW(rng, base.w, spread);
  if (evenScale) {
    if (base.w.scale !== undefined) result.w.scale = base.w.scale;
    if (base.w.shear !== undefined) result.w.shear = { ...base.w.shear };
  }
}

/**
 * The post-affine's jitter arm — PRESENT-ONLY (the fold lengths' verdict,
 * one feature over): materializing one on an unauthored map would move a system the user
 * never parameterized, and a mutation grid must stay a grid of the system
 * you brought it. A present post's matrix entries and translation
 * components each take a small additive nudge (±`POST_JITTER` scaled), no
 * clamps — the domain is all of R³×ᵀ and an expansive jitter outcome is
 * the user's retry, not the engine's refusal.
 */
function mutatePost(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  if (base.post !== undefined) {
    result.post = {
      m: base.post.m.map(
        (v) => v + uniform(rng, -POST_JITTER * spread, POST_JITTER * spread),
      ),
      t: base.post.t.map(
        (v) => v + uniform(rng, -POST_JITTER * spread, POST_JITTER * spread),
      ) as Vec3,
    };
  }
}

function mutateMapSelectionXaos(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  // Version 1 repairs legacy's accidental sparse-weight materialization:
  // absent means the authored default and remains absent.
  if (base.weight !== undefined) {
    result.weight = Math.max(
      MIN_WEIGHT,
      base.weight *
        uniform(
          rng,
          1 - WEIGHT_JITTER_HALF_RANGE * spread,
          1 + WEIGHT_JITTER_HALF_RANGE * spread,
        ),
    );
  }
  if (base.chaos !== undefined) {
    result.chaos = base.chaos.map((entry) =>
      Math.max(
        0,
        entry *
          uniform(
            rng,
            1 - CHAOS_JITTER_HALF_RANGE * spread,
            1 + CHAOS_JITTER_HALF_RANGE * spread,
          ),
      ),
    );
  }
}

function mutateAppearance(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  if (base.colorIndex !== undefined) {
    result.colorIndex = clamp(
      base.colorIndex +
        uniform(rng, -COLOR_INDEX_JITTER * spread, COLOR_INDEX_JITTER * spread),
      COLOR_INDEX_CLAMP_MIN,
      COLOR_INDEX_CLAMP_MAX,
    );
  }
  if (base.colorSpeed !== undefined) {
    result.colorSpeed = clamp(
      base.colorSpeed +
        uniform(rng, -COLOR_SPEED_JITTER * spread, COLOR_SPEED_JITTER * spread),
      COLOR_SPEED_CLAMP_MIN,
      COLOR_SPEED_CLAMP_MAX,
    );
  }
  if (base.finish !== undefined) {
    result.finish = jitterFinish(rng, base.finish, spread);
  }
  if (base.surfacePattern !== undefined) {
    result.surfacePattern = jitterSurfacePattern(
      rng,
      base.surfacePattern,
      spread,
    );
  }
}

function wildcardOwner(baseMap: Transform): MutationDomain {
  const hasNonlinearEntry = (baseMap.variations ?? []).some(
    (variation) => variation.type !== "linear",
  );
  const carried = new Set((baseMap.variations ?? []).map((v) => v.type));
  const hasUnusedNonlinearType = NON_LINEAR_VARIATION_TYPES.some(
    (type) => !carried.has(type),
  );
  return hasNonlinearEntry &&
    hasUnusedNonlinearType &&
    !carriesShapeFormula(baseMap)
    ? "nonlinearVariations"
    : "spatialGeometry";
}

function buildSeededMutant(
  base: MorphSystem,
  context: SeededMutationContext,
  attempt: number,
  lockedDomains: ReadonlySet<MutationDomain>,
): MorphSystem {
  const spread = context.wildcard ? WILDCARD_SPREAD : 1;
  const transforms = base.transforms.map((baseMap, index) => {
    const result = cloneTransformForMutation(baseMap);
    const key = stableMapKey(baseMap, index);
    if (!lockedDomains.has("spatialGeometry")) {
      mutateSpatialGeometry(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "spatialGeometry", key),
        spread,
        context.needs,
      );
      // The post-affine rides the same lockable domain (it is affine
      // geometry), but derives its own stream — the map key's `:post`
      // suffix keeps it from disturbing the geometry stream's consumption —
      // and only fires for a document already carrying a post.
      if (!context.needs.evenScale) {
        mutatePost(
          result,
          baseMap,
          derivedMutationRng(
            context,
            attempt,
            "spatialGeometry",
            `${key}:post`,
          ),
          spread,
        );
      }
      limitGrowth(result, baseMap, "spatialGeometry");
    }
    if (!lockedDomains.has("nonlinearVariations")) {
      mutateNonlinearVariations(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "nonlinearVariations", key),
        spread,
        context.needs,
      );
      limitGrowth(result, baseMap, "nonlinearVariations");
    }
    if (!lockedDomains.has("fourDExtension")) {
      mutateFourDExtension(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "fourDExtension", key),
        spread,
        context.needs,
      );
      limitGrowth(result, baseMap, "fourDExtension");
    }
    if (!lockedDomains.has("mapSelectionXaos")) {
      mutateMapSelectionXaos(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "mapSelectionXaos", key),
        spread,
      );
    }
    if (!lockedDomains.has("appearance")) {
      mutateAppearance(
        result,
        baseMap,
        derivedMutationRng(context, attempt, "appearance", key),
        spread,
      );
    }
    return result;
  });

  if (context.wildcard && transforms.length > 0) {
    const targetRng = derivedMutationRng(
      context,
      attempt,
      WILDCARD_PLAN_STREAM,
      "target-map",
    );
    const index = Math.floor(targetRng() * transforms.length);
    const owner = wildcardOwner(base.transforms[index]);
    if (!lockedDomains.has(owner)) {
      transforms[index] = applyStructuralKick(
        derivedMutationRng(
          context,
          attempt,
          owner,
          `${stableMapKey(base.transforms[index], index)}:wildcard`,
        ),
        base.transforms[index],
        transforms[index],
      );
    }
  }

  const finalTransform = base.finalTransform
    ? cloneTransformForMutation(base.finalTransform)
    : null;
  if (
    finalTransform !== null &&
    base.finalTransform !== null &&
    !lockedDomains.has("finalLens") &&
    base.finalTransform.variations !== undefined
  ) {
    const finalLensRng = derivedMutationRng(
      context,
      attempt,
      "finalLens",
      "final-lens",
    );
    finalTransform.variations = base.finalTransform.variations.map(
      (variation) => jitterVariationEntry(finalLensRng, variation, spread),
    );
  }

  // Spread preserves MorphSystem's optional context blocks (including their
  // exact absence). Full SceneSnapshot mutation/schedules are a later layer.
  return {
    ...base,
    transforms,
    finalTransform,
    symmetry: { ...base.symmetry },
  };
}

/**
 * Choose a retry using the all-unlocked profile. This is intentionally
 * independent of the requested locks: otherwise a locked field could change
 * a quality score, select a different attempt, and indirectly reroll every
 * unrelated unlocked domain. The chosen attempt is then materialized with
 * the requested locks below. Strict exhaustion/constraint handling belongs
 * to the full-scene generation layer, not this v1 compatibility gate.
 */
function selectSeededAttempt(
  base: MorphSystem,
  context: SeededMutationContext,
): number {
  const unlocked = new Set<MutationDomain>();
  let bestAttempt = 0;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < MUTATION_MAX_ATTEMPTS; attempt++) {
    const candidate = buildSeededMutant(base, context, attempt, unlocked);
    let score = Infinity;
    for (let probe = 0; probe < MUTATION_STABILITY_PROBES; probe++) {
      score = Math.min(
        score,
        scoreSystem(
          candidate,
          derivedMutationRng(
            context,
            attempt,
            QUALITY_STREAM,
            `probe:${probe}`,
          ),
        ),
      );
      if (score < MIN_OCCUPIED_CELLS) break;
    }
    if (score >= MIN_OCCUPIED_CELLS) return attempt;
    if (score > bestScore) {
      bestScore = score;
      bestAttempt = attempt;
    }
  }
  return bestAttempt;
}

/** How often a sphairahedron is drawn again when its shape was lost. */
const SUBJECT_MAX_ATTEMPTS = 24;

/** A scene whose shape is a block and not its maps: the block is varied, and
 * the maps, which are not seen, stay. As above, what is locked has no say in
 * which draw is taken. */
function mutateSubject(
  base: MorphSystem,
  context: SeededMutationContext,
  lockedDomains: ReadonlySet<MutationDomain>,
): MorphSystem {
  const { wildcard } = context;
  const dice = (
    attempt: number,
    locked: ReadonlySet<MutationDomain>,
  ): SubjectDice => {
    const rng = (domain: MutationDomain): Rng | null =>
      locked.has(domain)
        ? null
        : derivedMutationRng(context, attempt, domain, "subject");
    return {
      wild: wildcard,
      geometry: rng("spatialGeometry"),
      fourD: rng("fourDExtension"),
    };
  };
  if (base.mengerTwist) {
    const mengerTwist = varyCarve(base.mengerTwist, dice(0, lockedDomains));
    return { ...base, mengerTwist };
  }
  const block = base.sphairahedron!;
  const variation = sphairahedronVariations(block);
  const unlocked = new Set<MutationDomain>();
  let attempt = 0;
  while (
    attempt < SUBJECT_MAX_ATTEMPTS &&
    variation(dice(attempt, unlocked)) === null
  )
    attempt++;
  const sphairahedron = {
    ...(variation(dice(attempt, lockedDomains)) ?? block),
  };
  if (block.finishes && !lockedDomains.has("appearance")) {
    const rng = derivedMutationRng(context, attempt, "appearance", "subject");
    const spread = wildcard ? WILDCARD_SPREAD : 1;
    sphairahedron.finishes = block.finishes.map(
      (finish) => finish && jitterFinish(rng, finish, spread),
    );
  }
  return { ...base, sphairahedron };
}

/**
 * Deterministically mutate one lineage child using versioned, independently
 * derived RNG streams. Within a chosen attempt, a map/domain pair never
 * consumes another map or domain's stream; quality probes use their own
 * streams; and lock-neutral attempt selection prevents rejection from
 * perturbing unrelated domains. Locked domains are cloned structurally
 * unchanged, including absent optional fields.
 *
 * This API intentionally accepts a {@link MorphSystem}. Exact full-scene
 * snapshots, schedules, external eligibility constraints, and strict retry
 * exhaustion are owned by the higher-level evolution generation layer.
 */
export function mutateSystemSeeded(
  base: MorphSystem,
  request: SeededMutationRequest,
): MorphSystem {
  if (request.algorithmVersion !== SEEDED_MUTATION_ALGORITHM_VERSION) {
    throw new Error(
      `Unsupported seeded mutation algorithm version: ${String(request.algorithmVersion)}`,
    );
  }
  const context: SeededMutationContext = {
    algorithmVersion: request.algorithmVersion,
    nodeSeed: request.nodeSeed,
    childOrdinal: request.childOrdinal,
    wildcard: request.profile?.wildcard ?? false,
    needs: mutationNeeds(base),
  };
  const lockedDomains = new Set(request.profile?.lockedDomains ?? []);
  if (subjectOf(base)) return mutateSubject(base, context, lockedDomains);
  const selectedAttempt = selectSeededAttempt(base, context);
  return buildSeededMutant(base, context, selectedAttempt, lockedDomains);
}

/**
 * Nudge a scene's sphere-inversion block (`sphere-inversion.ts`'s authored
 * form) — the mutation policy for the family, for the full-scene mutation
 * layer ({@link mutateSystem} reads a {@link MorphSystem}, which never
 * carries the block, so a mutation grid can never MATERIALIZE one).
 *
 * - Only PRESENT continuous lengths move: `radiusFraction` (±0.01 absolute,
 *   capped at kissing), and the seed's `size`, `thickness` and `cutRadius`
 *   (±3% relative) and `cutOffset` (±0.02 absolute), each scaled by
 *   `spread`. An absent field stays absent — its default is the resolver's,
 *   and writing it would turn a default into authored state.
 * - Discrete and structural fields never move: the arrangement, the seed
 *   kind, the depth (an integer whose cost scales with the generator count)
 *   and the cut direction (the subject's orientation, not a nudge). The
 *   generator CENTRES are structural too, on measured evidence rather than
 *   by omission: the authored-sets look study's jitter sweep found that
 *   perturbing a regular set only ever DECAYS it (dust by 35–50% of an
 *   edge, draw-dependently), never a look lever.
 * - Every candidate must RESOLVE: a nudge that lands out of domain is
 *   rejected and redrawn, up to {@link MUTATION_MAX_ATTEMPTS} times, after
 *   which the block itself is returned. A block the resolver already refuses
 *   is returned by reference, untouched — it is preserved verbatim, never
 *   repaired or perturbed.
 *
 * Draws only from the injected {@link Rng}; never mutates its input.
 */
export function mutateSphereInversionBlock(
  block: SphereInversionAuthored,
  rng: Rng,
  spread = 1,
): SphereInversionAuthored {
  if (!resolveSphereInversion(block).ok) return block;
  const nudge = (value: number | undefined, absolute: number) =>
    value === undefined || !Number.isFinite(value)
      ? value
      : value + (rng() * 2 - 1) * absolute * spread;
  const relative = (value: number | undefined, fraction: number) =>
    value === undefined || !Number.isFinite(value)
      ? value
      : value * (1 + (rng() * 2 - 1) * fraction * spread);
  for (let attempt = 0; attempt < MUTATION_MAX_ATTEMPTS; attempt++) {
    const candidate: SphereInversionAuthored = { ...block };
    if (block.radiusFraction !== undefined) {
      const fraction = nudge(block.radiusFraction, 0.01);
      candidate.radiusFraction =
        fraction === undefined ? fraction : Math.min(1, fraction);
    }
    if (block.seed !== undefined) {
      const seed: SphereInversionAuthoredSeed = { ...block.seed };
      if (seed.size !== undefined) seed.size = relative(seed.size, 0.03);
      if (seed.thickness !== undefined) {
        seed.thickness = relative(seed.thickness, 0.03);
      }
      if (seed.cutRadius !== undefined) {
        seed.cutRadius = relative(seed.cutRadius, 0.03);
      }
      if (seed.cutOffset !== undefined) {
        seed.cutOffset = nudge(seed.cutOffset, 0.02);
      }
      candidate.seed = seed;
    }
    if (resolveSphereInversion(candidate).ok) return candidate;
  }
  return block;
}
