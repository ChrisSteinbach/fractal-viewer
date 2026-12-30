/**
 * Which variations can be added to the edited map without losing Surface —
 * the variation picker's badge and filter.
 *
 * Surface compatibility is not a property of a variation. It depends on the
 * map it lands on and what that map already holds: a lone fold on an
 * iterated map, a fold or a swirl on the final transform, a triplex power or
 * quaternion square only as an escape-chain link beside a fold — and any
 * blend is refused. A static per-variation flag would advertise `mandelbox`
 * to a map that already carries `linear`, and the Surface button would go
 * dark on the click. So this module asks the SAME derivation the button
 * uses (`deriveSurfaceEligibility`, handed in as `derive` with every other
 * document field already bound) about a trial document per candidate: the
 * badge cannot disagree with the button, 4D documents get the 4D answer,
 * and a future lift that admits another warp shows up here unchanged.
 */

import type { Transform, VariationType } from "../fractal/types";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import { surfaceEligibilityHasRoute } from "./surface-eligibility";

/** The two document inputs a candidate changes; everything else is bound. */
export type SurfaceDerive = (
  transforms: Transform[],
  finalTransform: Transform | null,
) => SurfaceEligibilityResult;

/**
 * The host's one structured repair for a final-transform candidate: rewrite
 * the trial final so the Surface lens cap holds (today: the swirl's pre-
 * swirl Radius fitted to its 0.5 cap, `prepareFinalSwirlRadiusEdit`), or
 * `null` when no such edit exists. The probe re-derives the repaired
 * document, so a fit that still fails the gate is not advertised.
 */
export type SurfaceFinalFit = (
  transforms: Transform[],
  trialFinal: Transform,
) => Transform | null;

/** How a candidate keeps Surface available. */
export type SurfaceKeep =
  /** As added, at the picker's default weight. */
  | { kind: "asAdded" }
  /** Only at a lower weight — the largest on the weight slider's 0.05 grid
   * that the gate admits. The picker adds it at this weight. */
  | { kind: "atWeight"; weight: number }
  /** Only once the final's Radius is fitted to the lens cap. */
  | { kind: "afterRadiusFit" };

export interface VariationSurfaceOutlook {
  /** Does the document have a Surface route right now? */
  eligibleNow: boolean;
  /** The current refusal sentence when `eligibleNow` is false. */
  reason: string | null;
  /** The candidates with a Surface route, and on what terms. */
  keeps: ReadonlyMap<VariationType, SurfaceKeep>;
}

/** The weight slider's step: a lowered weight is one the slider can show. */
export const SURFACE_KEEP_WEIGHT_STEP = 0.05;

/**
 * Probe each candidate appended to the target's variation list: first at
 * `weight`, then — for a candidate refused there — at lower weights on the
 * slider's grid, and (on the final transform) after the host's Radius fit.
 *
 * The weight search exists because the fold gate is a contraction BOUND,
 * `|w|·L·sigma_max < limit`, which only improves as `|w|` shrinks: on a
 * half-scale map a sphere fold (L = 4) is refused at weight 1 and admitted
 * below about 0.5. A candidate refused even at the smallest step is refused
 * for a reason weight cannot fix (no inverse descent, a blend) and is
 * skipped without a search. The bound is monotone in `|w|`, so a bisection
 * over the grid finds the largest admitted step; the result is re-derived,
 * never assumed.
 *
 * `target` is an index into `transforms` or `"final"`; a target that does
 * not exist yields an empty `keeps` with the current verdict.
 */
export function probeVariationSurface(
  transforms: readonly Transform[],
  finalTransform: Transform | null,
  target: number | "final",
  candidates: readonly VariationType[],
  weight: number,
  derive: SurfaceDerive,
  fitFinal: SurfaceFinalFit | null = null,
): VariationSurfaceOutlook {
  const now = derive([...transforms], finalTransform);
  const eligibleNow = surfaceEligibilityHasRoute(now);
  const reason = eligibleNow ? null : now.note;
  const base = target === "final" ? finalTransform : transforms[target];
  const keeps = new Map<VariationType, SurfaceKeep>();
  if (!base) return { eligibleNow, reason, keeps };

  const trialWith = (type: VariationType, w: number): Transform => ({
    ...base,
    variations: [...(base.variations ?? []), { type, weight: w }],
  });
  const passes = (trial: Transform): boolean =>
    surfaceEligibilityHasRoute(
      target === "final"
        ? derive([...transforms], trial)
        : derive(
            transforms.map((t, i) => (i === target ? trial : t)),
            finalTransform,
          ),
    );

  const steps = Math.floor(weight / SURFACE_KEEP_WEIGHT_STEP + 1e-9);
  const stepWeight = (k: number) =>
    Math.round(k * SURFACE_KEEP_WEIGHT_STEP * 100) / 100;

  for (const type of candidates) {
    if (passes(trialWith(type, weight))) {
      keeps.set(type, { kind: "asAdded" });
      continue;
    }
    if (target === "final" && fitFinal) {
      const fitted = fitFinal([...transforms], trialWith(type, weight));
      if (fitted && passes(fitted)) {
        keeps.set(type, { kind: "afterRadiusFit" });
        continue;
      }
    }
    if (steps < 2 || !passes(trialWith(type, stepWeight(1)))) continue;
    // Largest k in [1, steps) whose weight passes; k = 1 is known to pass
    // and k = steps (the default weight) is known to fail.
    let lo = 1;
    let hi = steps;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (passes(trialWith(type, stepWeight(mid)))) lo = mid;
      else hi = mid;
    }
    keeps.set(type, { kind: "atWeight", weight: stepWeight(lo) });
  }
  return { eligibleNow, reason, keeps };
}
