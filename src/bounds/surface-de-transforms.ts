import { composeAffine, isIdentityAffine, multiply3x3 } from "../shape/affine";
import {
  effectiveSymmetryOrder,
  prepareSchedule,
  resolveScheduleDepth,
} from "../chaos/chaos-game-prepare";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import { resolveCondensationDepthBand } from "../shape/condensation-de";
import type { CondensationDepthBand } from "../shape/condensation-de";
import { transformHidesAtRoot } from "../look/surface-opacity";
import type {
  HybridSchedule,
  Transform,
  Variation,
  Affine,
} from "../shape/types";
import {
  activeExactFlam3VariationTypes,
  isActiveVariation,
} from "../shape/variation-families";
import {
  isFoldVariationType,
  resolveFoldRadii,
  sphereFoldLipschitz,
} from "../shape/variation-folds";

/**
 * What Surface reads off a document's maps before preparing anything:
 * singular values with and without the post stage, the pure-fold and
 * variation classification, and the refusals a whole system can earn
 * (emitter-only bands and prefixes, deep bands, everything hidden).
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/** Smallest/largest singular value of a map's linear part. */
export interface MapSigmas {
  min: number;
  max: number;
}

/** Mirrors `composeVariations`' active filter exactly: a variation entry
 * only warps space when its weight is finite and nonzero, so THAT is the
 * eligibility criterion — not the mere presence of the array. */
export function hasActiveVariations(t: Transform): boolean {
  return t.variations?.some(isActiveVariation) ?? false;
}

/** The single fold-family entry of a PURE-FOLD map — a variation list whose
 * ACTIVE entries (`composeVariations`' filter again) are exactly one
 * fold-family variation (`variation-folds.ts`'s `isFoldVariationType`) — or
 * `null` for everything else. Blended lists are deliberately excluded: a
 * weighted SUM of maps is not a composition and has no branch
 * decomposition (fold-branch sweep, module doc). Exported for the 4D twin,
 * whose descent sweeps the same family dimension-free. */
export function pureFoldVariation(t: Transform): Variation | null {
  const active = (t.variations ?? []).filter(isActiveVariation);
  if (active.length !== 1) return null;
  const v = active[0];
  return isFoldVariationType(v.type) ? v : null;
}

/** The named clause for a variation list the fold-branch sweep cannot
 * decompose: when the list carries an exact flam3 warp, name it —
 * `surface-eligibility-forward.ts`'s qsquare-hint precedent, so the ordinary
 * "uses variations" refusal says WHICH warp it has no inverse descent for
 * instead of leaving the reader to guess. Returned rather than pushed so
 * the caller appends it to ITS OWN reasons array; `null` when nothing
 * such warp is active. */
export function exactFlam3Refusal(label: string, t: Transform): string | null {
  const types = activeExactFlam3VariationTypes(t.variations);
  if (types.length === 0) return null;
  const plural = types.length > 1 ? "s" : "";
  return (
    `${label} uses the variation${plural} ${types.join(", ")}, ` +
    `which Surface has no inverse descent for`
  );
}

/** Forward Lipschitz bound of a pure-fold variation, weight folded in:
 * `|w| · L_V`, with L = 1 for the boxfold's reflection isometries (at any
 * `boxLimit`) and the sphere fold's magnification `fR²/mR²` for the families
 * containing its inner branch — so the fold's own radii move the contraction
 * gate with them (measured: exactly one shipped system, `mandelboxKifs`, is
 * close enough to cross the Surface/escape-time seam). */
export function foldLipschitz(v: Variation): number {
  return (
    Math.abs(v.weight) *
    (v.type === "boxfold" ? 1 : sphereFoldLipschitz(resolveFoldRadii(v)))
  );
}

/** `transform.weight ?? 1 > 0` — the maps that can ever be selected, i.e.
 * the maps whose images make up the attractor. */
export function isActive(t: Transform): boolean {
  return (t.weight ?? 1) > 0;
}

/**
 * Singular values of a row-major 3x3 via the closed-form (trigonometric)
 * eigenvalues of the symmetric `M^T M` — deterministic, no iteration. The
 * `sqrt` of the extreme eigenvalues are `sigma_max` / `sigma_min`.
 */
export function singularValues3(m: number[]): MapSigmas {
  // A = M^T M (symmetric, so six unique entries).
  const a00 = m[0] * m[0] + m[3] * m[3] + m[6] * m[6];
  const a11 = m[1] * m[1] + m[4] * m[4] + m[7] * m[7];
  const a22 = m[2] * m[2] + m[5] * m[5] + m[8] * m[8];
  const a01 = m[0] * m[1] + m[3] * m[4] + m[6] * m[7];
  const a02 = m[0] * m[2] + m[3] * m[5] + m[6] * m[8];
  const a12 = m[1] * m[2] + m[4] * m[5] + m[7] * m[8];

  const q = (a00 + a11 + a22) / 3;
  const p1 = a01 * a01 + a02 * a02 + a12 * a12;
  const p2 =
    (a00 - q) * (a00 - q) +
    (a11 - q) * (a11 - q) +
    (a22 - q) * (a22 - q) +
    2 * p1;
  if (p2 <= 1e-30) {
    // A is (numerically) q·I: a uniform scale, possibly rotated.
    const s = Math.sqrt(Math.max(q, 0));
    return { min: s, max: s };
  }
  const p = Math.sqrt(p2 / 6);
  // B = (A - q·I) / p, then det(B)/2 ∈ [-1, 1] up to rounding.
  const b00 = (a00 - q) / p;
  const b11 = (a11 - q) / p;
  const b22 = (a22 - q) / p;
  const b01 = a01 / p;
  const b02 = a02 / p;
  const b12 = a12 / p;
  const detB =
    b00 * (b11 * b22 - b12 * b12) -
    b01 * (b01 * b22 - b12 * b02) +
    b02 * (b01 * b12 - b11 * b02);
  const r = Math.min(1, Math.max(-1, detB / 2));
  const phi = Math.acos(r) / 3;
  const lambdaMax = q + 2 * p * Math.cos(phi);
  const lambdaMin = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  return {
    min: Math.sqrt(Math.max(lambdaMin, 0)),
    max: Math.sqrt(Math.max(lambdaMax, 0)),
  };
}

/** Singular values of the base affine and, when live, the separate post
 * stage. Keeping the factors separate is required around a nonlinear V;
 * absence/identity returns `post: null`. */
export function transformStageSigmas(t: Transform): {
  base: MapSigmas;
  post: MapSigmas | null;
} {
  const { post, shear } = t;
  const base =
    !shear || (shear[0] === 0 && shear[1] === 0 && shear[2] === 0)
      ? {
          min: Math.min(
            Math.abs(t.scale[0]),
            Math.abs(t.scale[1]),
            Math.abs(t.scale[2]),
          ),
          max: Math.max(
            Math.abs(t.scale[0]),
            Math.abs(t.scale[1]),
            Math.abs(t.scale[2]),
          ),
        }
      : singularValues3(composeAffine(t).m);
  return {
    base,
    post:
      post !== undefined && !isIdentityAffine(post)
        ? singularValues3(post.m)
        : null,
  };
}

/**
 * Conservative singular factors when a nonlinear variation separates the
 * base affine A from its post-affine P. `sigma(P*A)` is exact only when the
 * two matrices are adjacent; for `P ∘ V ∘ A`, submultiplicativity gives the
 * sound factors `sigmaMin(P)*sigmaMin(A)` and
 * `sigmaMax(P)*sigmaMax(A)`. The absent/identity branch returns the base
 * object directly so the pre-post numeric path does not acquire even a
 * multiply by one.
 */
export function transformSeparatedSigmas(t: Transform): MapSigmas {
  const stages = transformStageSigmas(t);
  return stages.post === null
    ? stages.base
    : {
        min: stages.post.min * stages.base.min,
        max: stages.post.max * stages.base.max,
      };
}

/** Exact singular values of the adjacent linear composite `P·A`. This is
 * valid for an affine-only map; callers with `P ∘ V ∘ A` must use
 * {@link transformSeparatedSigmas}. */
export function transformSigmas(t: Transform): MapSigmas {
  const stages = transformStageSigmas(t);
  if (stages.post !== null) {
    return singularValues3(multiply3x3(t.post!.m, composeAffine(t).m));
  }
  return stages.base;
}

function surfaceSystemIsEmitterOnly(transforms: readonly Transform[]): boolean {
  const active = transforms.filter(isActive);
  return active.length > 0 && active.every(transformHasEmitter);
}

/** A pure emitter set is exactly C0; a root-excluding band is empty. */
export function emitterOnlySurfaceBandRefusal(
  transforms: readonly Transform[],
  condensationDepthBand?: CondensationDepthBand,
): string | null {
  return surfaceSystemIsEmitterOnly(transforms) &&
    resolveCondensationDepthBand(condensationDepthBand).minDepth > 0
    ? "shape emitter depth band excludes the only root (depth 0); choose All levels or Root only"
    : null;
}

/**
 * Why Opacity 0 leaves a descent nothing to draw, or null. A visible map
 * draws its piece `f_k(A)`; beside emitters that piece is shape copies, so
 * the band must reach past the root. A visible emitter draws its own shape
 * only where the band includes the root. Every map hidden draws nothing at
 * all, and a blank frame would not say why.
 */
export function surfaceAllHiddenRefusal(
  transforms: readonly Transform[],
  condensationDepthBand?: CondensationDepthBand,
): string | null {
  const active = transforms.filter(isActive);
  if (!active.some(transformHidesAtRoot)) return null;
  const band = resolveCondensationDepthBand(condensationDepthBand);
  const hasEmitter = active.some(transformHasEmitter);
  const shown = active.some(
    (t) =>
      !transformHidesAtRoot(t) &&
      (transformHasEmitter(t)
        ? band.minDepth === 0
        : !hasEmitter || band.maxDepth > 0),
  );
  return shown
    ? null
    : "every transform it would draw is at Opacity 0; raise one to show it";
}

/**
 * A band whose first enabled level sits three or more levels past the
 * schedule prefix leaves bare evicted-subtree ball terminals at its
 * shallower pre-band levels: the stamp expansion
 * ({@link expandPreBandStamps}) covers exactly the level whose next level
 * opens the band, so a deeper opening leaves every shallower pre-band level
 * carrying the enclosure ball — a sound lower bound that reads as a hit
 * across a loose ball. Depth 0 is where that eviction fires at full
 * accumulated scale, whenever the level's candidates exceed the width-4
 * beam (one chain times the sector order times the level's maps). Such
 * bands refuse with an actionable reason; beam-wider bands opening at 2 are
 * expansion-covered and stay admitted, as is every map count the first
 * pre-band level cannot evict. Shallower pre-band levels within admitted
 * bands (a band opening 4+ deep) keep the disclosed residual risk — their
 * folds shrink with the accumulated contraction and are masked by tight
 * balls, but a loose ball can still read as surface.
 */
export function condensationDeepBandRefusal(
  transforms: readonly Transform[],
  symmetry: { order: number },
  schedule: HybridSchedule | null | undefined,
  condensationDepthBand?: CondensationDepthBand,
): string | null {
  const resolved = resolveCondensationDepthBand(condensationDepthBand);
  const schedDepth = resolveScheduleDepth(schedule ?? null);
  if (resolved.minDepth + schedDepth < 3) return null;
  // Emitter-only systems have their own band refusal, and with no
  // recursive maps there is no eviction to cover.
  if (surfaceSystemIsEmitterOnly(transforms)) return null;
  const recursiveMaps = transforms.filter(
    (t) => isActive(t) && !transformHasEmitter(t),
  ).length;
  const schedMaps = schedule
    ? schedule.transforms.filter((t) => (t.weight ?? 1) > 0).length
    : 0;
  const sectorOrder =
    schedDepth > 0
      ? 1
      : effectiveSymmetryOrder(symmetry.order, transforms.length);
  if (recursiveMaps * sectorOrder <= 4 && schedMaps <= 4) return null;
  return `condensation band opens at level ${resolved.minDepth + schedDepth}+ with more maps than the march can cover; choose All levels or First shape-copy level 2`;
}

/**
 * Compaction of a supported B map list by EXACT composed-affine equality.
 * Bit-equal maps carry the same inverse, the same sigma pricing and the
 * same descendants, so dropping later duplicates preserves the B-word set
 * word for word — and that is what widened the finite emitter-only prefix
 * admission: five identity B maps are one word per level, not five, so the
 * beam's four lanes see one branch where the authored count saw five.
 * Mathematically-equal-but-bit-different duplicates stay: their descendants
 * differ in rounding, and merging them would claim an equivalence the
 * numeric record does not make. The converse is safe — bit-equality means
 * the two maps apply identically at every site the engine runs.
 */
export function dedupeScheduleTransforms(
  transforms: readonly Transform[],
): Transform[] {
  const affines = transforms.map(composeAffine);
  const sameComposed = (a: Affine, b: Affine): boolean => {
    for (let k = 0; k < a.m.length; k++) {
      if (!Object.is(a.m[k], b.m[k])) return false;
    }
    for (let k = 0; k < a.t.length; k++) {
      if (!Object.is(a.t[k], b.t[k])) return false;
    }
    return true;
  };
  return transforms.filter((_, i) => {
    const a = affines[i];
    for (let j = 0; j < i; j++) {
      if (sameComposed(a, affines[j])) return false;
    }
    return true;
  });
}

/**
 * Retain every unfinished finite B word before C0 is evaluated. The affine
 * frontier has four lanes; the final level may be wider because every
 * generated child's C0 term is folded before frontier selection. Dropping
 * an earlier in-ball B branch can turn an actual finite-union gap into a
 * bounding-ball hit. Ordinary recursive systems retain their existing gate.
 *
 * The count is the DISTINCT-map count, not the authored one: the supported
 * list compacts through {@link dedupeScheduleTransforms} before it reaches
 * the descent, so duplicate maps contribute one branch each and the
 * remaining constraint is genuinely the frontier's distinct-word pressure
 * at every level of the prefix.
 */
export function emitterOnlySurfaceScheduleRefusal(
  transforms: readonly Transform[],
  schedule: HybridSchedule | null | undefined,
): string | null {
  if (!surfaceSystemIsEmitterOnly(transforms)) return null;
  const prepared = prepareSchedule(schedule);
  if (!prepared || !schedule) return null;
  const count = dedupeScheduleTransforms(
    schedule.transforms.filter(
      (t) => !prepared.weighted || (t.weight ?? 1) > 0,
    ),
  ).length;
  return count ** (prepared.depth - 1) > 4
    ? "emitter-only Surface needs at most 4 unfinished schedule branches; reduce schedule depth or the number of active B maps"
    : null;
}
