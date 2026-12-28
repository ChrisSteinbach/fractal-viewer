import type { MorphSystem } from "./morph";
import {
  jitterScaleAxis,
  jitterW,
  jitterFinish,
  jitterSurfacePattern,
} from "./mutate-fields";
import {
  ROTATION_JITTER,
  jitterWithinSpan,
  POSITION_JITTER,
  POSITION_CLAMP,
  SCALE_JITTER_HALF_RANGE,
  MIN_WEIGHT,
  WEIGHT_JITTER_HALF_RANGE,
  SHEAR_JITTER,
  SHEAR_CLAMP,
  COLOR_INDEX_JITTER,
  COLOR_INDEX_CLAMP_MIN,
  COLOR_INDEX_CLAMP_MAX,
  COLOR_SPEED_JITTER,
  COLOR_SPEED_CLAMP_MIN,
  COLOR_SPEED_CLAMP_MAX,
  CHAOS_JITTER_HALF_RANGE,
  WILDCARD_SPREAD,
  MUTATION_MAX_ATTEMPTS,
  MUTATION_STABILITY_PROBES,
} from "./mutate-ranges";
import { applyStructuralKick } from "./mutate-structure";
import type { MutationOptions } from "./mutate-system";
import { jitterVariationEntry } from "./mutate-variations";
import { scoreSystem, MIN_OCCUPIED_CELLS } from "./random-system";
import { uniform } from "./rng";
import type { Rng } from "./rng";
import type { Transform, Vec3, SymmetryParams } from "./types";
import { wrapAngle, clamp } from "./vec";

/**
 * The injected-`Rng` mutation profile: one stream, drawn map by map in order.
 * It does not claim the seeded algorithm version. `mutate-system.ts`
 * re-exports `mutateSystem`.
 */

/**
 * Jitter one base map: every field nudged per the documented
 * `mutate-ranges.ts` ranges, scaled by `spread` (`1` for a plain cell, {@link WILDCARD_SPREAD}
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
 * `mutate-ranges.ts`'s `*_JITTER`/`*_CLAMP` constants for the exact range and clamp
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
