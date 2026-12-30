/**
 * Whether a system is a Mandelbulb: one map that is a pure triplex power. The
 * estimator that draws one is `bulb-de.ts`, and its module doc says what every
 * condition here is for.
 */
import { isIdentityAffine } from "../shape/affine";
import { isFlatTransform } from "../shape/affine4";
import {
  effectiveSymmetryOrder,
  systemHasChaos,
} from "../chaos/chaos-game-prepare";
import { systemHasEmitters } from "../chaos/chaos-game-emitters";
import { transformSigmas } from "./surface-de-transforms";
import type { SymmetryParams, Transform, Variation } from "../shape/types";
import {
  activeExactFlam3VariationTypes,
  isActiveVariation,
} from "../shape/variation-families";

export type BulbEligibilityStatus = "eligible" | "ineligible";

/** What {@link analyzeBulbSystem} feeds the session gate. */
export interface BulbEligibility {
  status: BulbEligibilityStatus;
  /** Human-readable blockers; non-empty exactly when ineligible. */
  reasons: string[];
}

/** `composeVariations`' active filter again (the twin of `surface-de-transforms.ts`'s
 * `pureFoldVariation`): the single active `bulb` entry, or null. The
 * exact flam3 warps are not triplex powers and are refused by name through
 * {@link exactFlam3BulbRefusal}. */
function pureBulbVariation(t: Transform): Variation | null {
  const active = (t.variations ?? []).filter(isActiveVariation);
  if (active.length !== 1) return null;
  return active[0].type === "bulb" ? active[0] : null;
}

/** The named clause appended beside the generic "not a pure triplex power"
 * refusal when the map carries an exact flam3 warp. */
function exactFlam3BulbRefusal(t: Transform): string | null {
  const types = activeExactFlam3VariationTypes(t.variations);
  if (types.length === 0) return null;
  const plural = types.length > 1 ? "s" : "";
  return (
    `the map uses the variation${plural} ${types.join(", ")}, ` +
    `which the Mandelbulb render does not iterate`
  );
}

/**
 * Classify a system for the Mandelbulb render (module doc). A sibling of
 * `analyzeEscapeSystem`/`analyzeQJuliaSystem`, carrying the fold gate's
 * flatness clause and the quaternion gate's weight clause.
 */
export function analyzeBulbSystem(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = { order: 1, plane: "xz" },
): BulbEligibility {
  const reasons: string[] = [];
  const active = transforms.filter((t) => (t.weight ?? 1) > 0);
  if (active.length !== 1) {
    reasons.push(
      active.length === 0
        ? "no active maps"
        : "more than one active map (Mandelbulb sets are single-map)",
    );
  }
  const map = active[0];
  if (map) {
    const bulb = pureBulbVariation(map);
    if (!bulb) {
      reasons.push("the map is not a pure triplex power");
      const clause = exactFlam3BulbRefusal(map);
      if (clause) reasons.push(clause);
    } else if (bulb.weight !== 1) {
      // A weight other than 1 iterates `w·V(Mv + t) + p`, which is a
      // different object, not a rescaling of this one: the offset `+ p` does
      // not absorb `w`, so no change of variable undoes it. Rather than
      // silently render a set the estimate was not derived for, refuse — the
      // scale the user wants lives in the transform's own scale, where
      // `sigmaMax` accounts for it exactly.
      reasons.push(
        "the triplex power's weight must be 1 (scale the map instead)",
      );
    } else if (!isFlatTransform(map)) {
      reasons.push("the map extends into 4D (the Mandelbulb is a 3D object)");
    } else if (map.post !== undefined && !isIdentityAffine(map.post)) {
      // A POST-AFFINE on the lone map is REFUSED, not ignored: the bulb
      // core's params wire is frozen (the variant block ends at 288 with
      // the shared plane/balloon block beside it — no room for a post's
      // rows), and an orbit that silently dropped the post would march a
      // different object than the points modes render for the same
      // document. `analyzeEscapeSystem` owns the composed chain for a
      // posted bulb: two links (a fold beside the power) route there
      // instead, and a LONE posted bulb is a disclosed dead end in
      // Surface mode.
      reasons.push(
        "the map carries a post-affine, which the Mandelbulb estimator has no wire for (chain it with a fold to render one)",
      );
    } else if (transformSigmas(map).min <= 0) {
      // A singular M collapses the orbit onto a subspace, where the escape
      // radius below has no solution and the bounding ball is unbounded.
      reasons.push("the map is singular (zero scale on some axis)");
    }
  }
  // Chaos rows are a selection layer and this render never selects (one map,
  // iterated) — refused rather than silently ignored, so the mode gates stay
  // one answer with the escape/surface family's.
  if (systemHasChaos(transforms)) {
    reasons.push("chaos rows (unsupported in Mandelbulb mode)");
  }
  // Shape emitters likewise: the lone bulb map may carry `emitter` beside
  // its admissible triplex power (the field is orthogonal to every shape
  // test above), and this forward orbit has no per-step pick to emit on —
  // it would silently march the plain Mandelbulb while the points modes
  // render the condensation set. Explicit, chi's line exactly.
  if (systemHasEmitters(transforms)) {
    reasons.push("shape emitters (unsupported in Mandelbulb mode)");
  }
  if (finalTransform) {
    reasons.push("final transform (unsupported in Mandelbulb mode)");
  }
  if (effectiveSymmetryOrder(symmetry.order, transforms.length) > 1) {
    reasons.push("kaleidoscope symmetry (unsupported in Mandelbulb mode)");
  }
  return { status: reasons.length > 0 ? "ineligible" : "eligible", reasons };
}
