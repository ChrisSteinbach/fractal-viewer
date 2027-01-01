import type { Transform } from "../shape/types";
import type { ChaosGameResult } from "../chaos/chaos-game";
import type { Vec3 } from "../shape/vec";

/** Minimal contracting map for the eligibility-table tests below, merged
 * with each test's own overrides. */
export function map(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0.1, 0.2, 0.3],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    ...overrides,
  };
}

/** Brute-force nearest distance from `p` to any point of a sampled cloud —
 * the ground truth {@link estimateDistance}'s lower-bound property is
 * checked against, computed independently of the module under test. */
export function nearestDistance(cloud: ChaosGameResult, p: Vec3): number {
  let best = Infinity;
  const { positions, count } = cloud;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - p[0];
    const dy = positions[i * 3 + 1] - p[1];
    const dz = positions[i * 3 + 2] - p[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

// -----------------------------------------------------------------------
// PURE-FOLD MAPS — the fold-branch sweep. A map whose variation
// list is exactly one active fold-family entry (boxfold/spherefold/
// mandelbox) decomposes into its inverse BRANCHES instead of gating the
// mode out; see the module doc's "PURE-FOLD MAPS" section for the validity
// argument `descendFold` implements. `map()` (above) is reused throughout
// for the eligibility-table tests, exactly as the pre-existing eligibility
// suite uses it.
// -----------------------------------------------------------------------

/** Two-map pure-boxfold system: both maps carry exactly one active boxfold
 * variation and nothing else — isometric branches only (sigma_c = 1 on
 * every one of the 27), shared by the fold-branch soundness tests below. */
export function pureBoxfoldPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      variations: [{ type: "boxfold", weight: 1 }],
    },
    {
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "boxfold", weight: 0.9 }],
    },
  ];
}

/** A boxfold final lens over the Sierpinski tetrahedron — the fold-lens
 * archetype (an affine base under a fold lens; Surprise Me's boxfold-final
 * rolls land here). The SMALL weight matters: `u = p/w` reaches ~2.2, so
 * the attractor genuinely CROSSES the fold planes and the non-identity
 * branches carry real geometry — a weight much above 1 leaves `|u| < 1`
 * everywhere and the lens degenerates to its affine part. */
export function boxfoldFinal(): Transform {
  return map({
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
  });
}
