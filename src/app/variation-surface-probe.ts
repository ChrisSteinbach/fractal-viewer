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
import type { SurfaceEligibilityResult } from "./surface-eligibility";
import { surfaceEligibilityHasRoute } from "./surface-eligibility";

/** The two document inputs a candidate changes; everything else is bound. */
export type SurfaceDerive = (
  transforms: Transform[],
  finalTransform: Transform | null,
) => SurfaceEligibilityResult;

export interface VariationSurfaceOutlook {
  /** Does the document have a Surface route right now? */
  eligibleNow: boolean;
  /** The current refusal sentence when `eligibleNow` is false. */
  reason: string | null;
  /** The candidates whose trial document has a Surface route. */
  keeps: ReadonlySet<VariationType>;
}

/**
 * Probe each candidate appended at `weight` to the target's variation list.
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
): VariationSurfaceOutlook {
  const now = derive([...transforms], finalTransform);
  const eligibleNow = surfaceEligibilityHasRoute(now);
  const reason = eligibleNow ? null : now.note;
  const base = target === "final" ? finalTransform : transforms[target];
  const keeps = new Set<VariationType>();
  if (!base) return { eligibleNow, reason, keeps };

  for (const type of candidates) {
    const trial: Transform = {
      ...base,
      variations: [...(base.variations ?? []), { type, weight }],
    };
    const result =
      target === "final"
        ? derive([...transforms], trial)
        : derive(
            transforms.map((t, i) => (i === target ? trial : t)),
            finalTransform,
          );
    if (surfaceEligibilityHasRoute(result)) keeps.add(type);
  }
  return { eligibleNow, reason, keeps };
}
