/** The chain twist's gate, shared by the escape-time, bulb, carve and
 * attractor routes. */
import { resolveTwist, twistIsTrivial } from "../fractal/twist";
import type { TwistAuthored, TwistConstruction } from "../fractal/twist";
import type { TilingSpec } from "../fractal/tiling";
import type { ShapeTrap } from "../fractal/types";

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
export function chainTwistRefusals(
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

export const CHAIN_TWIST_DISCLOSURE =
  "the chain twist rotates the orbit point between links";
