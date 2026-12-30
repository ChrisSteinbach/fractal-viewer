import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import { SURFACE_FINISH_SHININESS_FLOOR } from "../look/surface-finish";
import { clamp } from "../shape/vec";

/**
 * Every mutation jitter range and clamp that more than one rule reads, and the
 * two primitives those rules share. A change to any of them is a jitter-rule
 * change (`mutate-streams.ts`'s `SEEDED_MUTATION_ALGORITHM_VERSION`).
 */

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
export function clampFromSource(
  value: number,
  source: number,
  min: number,
  max: number,
): number {
  return clamp(value, Math.min(min, source), Math.max(max, source));
}

/** Additive jitter by `U(-halfRange, halfRange)`, held to the symmetric
 * slider span `±limit` by {@link clampFromSource}. */
export function jitterWithinSpan(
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
export const ROTATION_JITTER = 0.12;

/** Additive jitter half-range for position: `U(-0.08, 0.08)`, small next to
 * the maps' own `[-0.9, 0.9]` roll range ({@link randomSystem}'s
 * `POSITION_RANGE`) so a mutant's maps stay near where the original put them. */
export const POSITION_JITTER = 0.08;

/** Position clamp, mirroring the editor's position slider range (`editor-affine.ts`'s
 * `CHANNELS.position`, `±3`): repeated mutation never drifts a position past
 * it. */
export const POSITION_CLAMP = 3;

/** Multiplicative jitter half-range for scale: `U(0.92, 1.08)` (a factor of
 * `1 ± 0.08`), the same order as {@link randomSystem}'s own `SCALE_JITTER`. */
export const SCALE_JITTER_HALF_RANGE = 0.08;

/** Scale magnitude clamp, mirroring `constants.ts`'s `MIN`/`MAX_GUIDE_SCALE`
 * (the guide-box drag clamp `interactions.ts` and the editor's Scale slider
 * both already honor). A source below the floor keeps its own value as the
 * floor, so a flat axis at exactly 0 stays flat. */
export const SCALE_CLAMP_MIN = 0.05;

export const SCALE_CLAMP_MAX = 2;

/** Multiplicative jitter half-range for selection weight: `U(0.75, 1.25)` —
 * wider than the geometric jitters, since weight only reshapes the pick
 * distribution and can't push the attractor itself out of shape. */
export const WEIGHT_JITTER_HALF_RANGE = 0.25;

/** Defensive floor so a mutated weight is always strictly positive: the
 * jitter factor itself never goes non-positive for any spread this module
 * uses (see {@link WILDCARD_SPREAD}), so this floor is a backstop, not a
 * value any real roll should ever hit. */
export const MIN_WEIGHT = 1e-6;

/** Additive jitter half-range for shear: `U(-0.05, 0.05)`, matched to
 * {@link randomSystem}'s own shear roll being the gentlest-textured field. */
export const SHEAR_JITTER = 0.05;

/** Additive jitter half-range for a PRESENT post-affine's matrix entries and
 * translation components: `U(-0.05, 0.05)`, the same gentle texture as the
 * shear jitter — a post is a fine-structure control, not a framing knob.
 * Present-only (see {@link mutatePost}), so this never touches a document
 * that authors none. */
export const POST_JITTER = 0.05;

/** Shear clamp, mirroring the editor's Shear slider range (`editor-affine.ts`'s
 * `CHANNELS.shear`, `±2`). */
export const SHEAR_CLAMP = 2;

/** Multiplicative jitter half-range for a variation's weight: `U(0.8, 1.2)`.
 * A variation's weight is a free strength (not normalized), so a wider band
 * than the affine fields still reads as "the same blend, a bit stronger or
 * weaker" rather than a different look. */
export const VARIATION_WEIGHT_JITTER_HALF_RANGE = 0.2;

/** Variation weight MAGNITUDE clamp, mirroring the editor's variation-weight
 * slider span (`variation-rows.ts`'s `VARIATION_WEIGHT_MIN`/`MAX` is `[-2, 2]`).
 * The clamp acts on `|weight|` with the sign restored afterwards: the `0.05`
 * floor (not `0`) keeps a mutation from silently deleting a variation the
 * base system deliberately carried, and restoring the sign keeps it from
 * flipping one into a different object entirely (a negative-scale mandelbox
 * is not a nudged positive one) — both would be structural changes, not
 * nudges. The floor also stays far above the surface/escape DEs' `1e-4`
 * near-zero-fold refusal band, on either sign. A source outside the span
 * widens it ({@link clampFromSource}), so a weight of exactly 0 stays off. */
export const VARIATION_WEIGHT_CLAMP_MIN = 0.05;

export const VARIATION_WEIGHT_CLAMP_MAX = 2;

/** Additive jitter half-range for `w.position`: `U(-0.08, 0.08)`, the same
 * order as the 3D position jitter. */
export const W_POSITION_JITTER = 0.08;

/** `w.position` clamp, mirroring `state-params.ts`'s `MIN`/`MAX_W_POSITION` (the
 * Position W slider's own range). */
export const W_POSITION_CLAMP = 1.5;

/** Additive jitter half-range for each present w-mixing rotation plane:
 * `U(-0.12, 0.12)`, matching the 3D rotation jitter. */
export const W_ROTATION_JITTER = 0.12;

/** Multiplicative jitter half-range for `w.scale`: `U(0.92, 1.08)`, matching
 * the 3D scale jitter. */
export const W_SCALE_JITTER_HALF_RANGE = 0.08;

/**
 * `w.scale` magnitude clamp, mirroring `state-params.ts`'s `MIN`/`MAX_W_SCALE` — the
 * Scale W slider's own `[0.05, 1.5]` span. Deliberately NOT the plain 3D
 * scale's `2` ceiling: the two sliders are independently ranged in the
 * editor (`ui.ts`), and this module mirrors each field's own control rather
 * than reusing a neighboring one.
 */
export const W_SCALE_CLAMP_MIN = 0.05;

export const W_SCALE_CLAMP_MAX = 1.5;

/** Additive jitter half-range for each present w-mixing shear plane:
 * `U(-0.05, 0.05)`, matching the 3D shear jitter. */
export const W_SHEAR_JITTER = 0.05;

/** `w.shear` clamp, mirroring `state-params.ts`'s `MIN`/`MAX_W_SHEAR` (`±2`). */
export const W_SHEAR_CLAMP = 2;

/** Additive jitter half-range for `colorIndex`: `U(-0.05, 0.05)` —
 * matching {@link SHEAR_JITTER}'s magnitude, the closest precedent for a
 * bounded `[0, 1]` authoring value rather than a free strength: a gentle
 * nudge along the palette ramp, never enough to jump a map to a visibly
 * different slot. */
export const COLOR_INDEX_JITTER = 0.05;

/** `colorIndex` clamp: the field's own authored span, `[0, 1]` (see
 * `Transform.colorIndex`, and `persist.ts`'s decoder, which clamps the same
 * way) — not a UI slider constant, since the field's meaning (a position on
 * the palette ramp) fixes its range directly. */
export const COLOR_INDEX_CLAMP_MIN = 0;

export const COLOR_INDEX_CLAMP_MAX = 1;

/** Additive jitter half-range for `colorSpeed`: `U(-0.05, 0.05)`, matching
 * {@link COLOR_INDEX_JITTER} — both are `[0, 1]`-authored blend
 * controls, not free strengths, so the same small additive nudge fits
 * either. */
export const COLOR_SPEED_JITTER = 0.05;

/** `colorSpeed` clamp: the field's own authored span, `[0, 1]` (see
 * `Transform.colorSpeed`), mirroring {@link COLOR_INDEX_CLAMP_MIN}/`_MAX`. */
export const COLOR_SPEED_CLAMP_MIN = 0;

export const COLOR_SPEED_CLAMP_MAX = 1;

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
export const CHAOS_JITTER_HALF_RANGE = 0.25;

/**
 * Multiplicative jitter half-range for a fold length (`minRadius`/
 * `fixedRadius`): `U(0.92, 1.08)`, the same order as
 * {@link SCALE_JITTER_HALF_RANGE} — both are positive lengths on the map's
 * own rough scale, and a fold radius is exactly that: a length, not a free
 * strength.
 */
export const FOLD_RADIUS_JITTER_HALF_RANGE = 0.08;

/**
 * `minRadius`/`fixedRadius` magnitude clamp: mirrors {@link SCALE_CLAMP_MIN}/
 * {@link SCALE_CLAMP_MAX}, the closest existing precedent for a positive
 * length field here — there is no editor slider for either yet to
 * mirror instead. `minRadius` is additionally capped at the resolved
 * `fixedRadius` by {@link jitterVariationEntry} itself, mirroring
 * `variation-folds.ts`'s `resolveFoldRadii` domain rule that the mid shell can
 * never invert backwards.
 */
export const FOLD_RADIUS_CLAMP_MIN = 0.05;

export const FOLD_RADIUS_CLAMP_MAX = 2;

/**
 * Additive jitter half-range for `boxLimit`: `U(-0.08, 0.08)`, matching
 * {@link POSITION_JITTER}'s magnitude. Additive rather than multiplicative
 * (unlike the two radii above) so an author's deliberate `boxLimit: 0` — the
 * point-reflection fold `resolveFoldRadii` keeps rather than replacing —
 * can still move under a mutation instead of multiplying to a permanent 0.
 */
export const BOX_LIMIT_JITTER = 0.08;

/**
 * Multiplicative jitter half-range for `finish.specular`: `U(0.92, 1.08)`,
 * the same order as {@link FOLD_RADIUS_JITTER_HALF_RANGE} — both are
 * positive magnitudes on the map's own rough scale with no sign to
 * preserve, better nudged proportionally than additively.
 */
export const FINISH_SPECULAR_JITTER_HALF_RANGE = 0.08;

/**
 * `finish.specular` magnitude clamp: mirrors {@link FOLD_RADIUS_CLAMP_MIN}/
 * {@link FOLD_RADIUS_CLAMP_MAX} — there is no editor slider for `specular`
 * yet to mirror instead, the same placeholder precedent those two set for
 * the fold radii. Floored at 0 rather than a small positive value: a
 * vanished highlight is a legitimate authored look, not a domain edge case.
 */
export const FINISH_SPECULAR_CLAMP_MIN = 0;

export const FINISH_SPECULAR_CLAMP_MAX = 2;

/**
 * Multiplicative jitter half-range for `finish.shininess`: matches
 * {@link FINISH_SPECULAR_JITTER_HALF_RANGE} — a specular exponent is also a
 * positive magnitude, nudged the same proportional way.
 */
export const FINISH_SHININESS_JITTER_HALF_RANGE = 0.08;

/**
 * `finish.shininess` clamp: floored at `surface-finish.ts`'s own
 * {@link SURFACE_FINISH_SHININESS_FLOOR} — imported rather than re-typed, so
 * a mutation can never push a shininess value outside what the resolver
 * itself would accept — and ceiled at 256, a conventional Blinn-Phong
 * exponent ceiling past which a tighter highlight reads no differently at
 * this app's viewing distances.
 */
export const FINISH_SHININESS_CLAMP_MIN = SURFACE_FINISH_SHININESS_FLOOR;

export const FINISH_SHININESS_CLAMP_MAX = 256;

/**
 * Additive jitter half-range for `finish.metalness`/`reflect`/`transmit`:
 * `U(-0.05, 0.05)`, matching {@link COLOR_INDEX_JITTER} — all three, like
 * `colorIndex`/`colorSpeed`, are `[0, 1]`-authored blend controls, not free
 * strengths, so the same gentle additive nudge fits.
 */
export const FINISH_UNIT_JITTER = 0.05;

/** `finish.metalness`/`reflect`/`transmit` clamp: the fields' own authored
 * span, `[0, 1]` (see `types.ts`'s `SurfaceFinish`), mirroring
 * {@link COLOR_INDEX_CLAMP_MIN}/`_MAX`. */
export const FINISH_UNIT_CLAMP_MIN = 0;

export const FINISH_UNIT_CLAMP_MAX = 1;

export const SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE = 0.08;

export const SURFACE_PATTERN_STRENGTH_JITTER = 0.05;

/**
 * How much wider every jitter half-range above gets on the grid's one
 * "wildcard" cell (`SeededMutationProfile.wildcard`): `2.5x` reads as a
 * clearly bolder nudge without being so wide it swamps the gentler cells'
 * whole reason for existing (a range of "how different" across the grid).
 * Rotation/w-rotation still wrap through {@link wrapAngle} at the wider
 * range, so a widened rotation jitter never silently escapes `(-π, π]`.
 */
export const WILDCARD_SPREAD = 2.5;

/**
 * Candidates tried before giving up and returning the best-scoring one seen
 * (mirrors {@link randomSystem}'s `MAX_ATTEMPTS`, just smaller): a mutation
 * starts from an already-plausible system, so it needs far fewer rerolls to
 * clear the gate than a from-scratch roll does.
 */
export const MUTATION_MAX_ATTEMPTS = 8;

/** Consecutive independent probes a candidate must clear (mirrors
 * {@link randomSystem}'s `STABILITY_PROBES`, at a smaller count for the same
 * reason as {@link MUTATION_MAX_ATTEMPTS}: a mutant starts closer to a
 * healthy attractor than a blind roll does, so it needs less convincing). */
export const MUTATION_STABILITY_PROBES = 2;
