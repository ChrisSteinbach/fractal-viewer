import type { Transform } from "../shape/types";
import type { ChaosGame4Result } from "../chaos/chaos-game-4d";
import { type Vec4, clamp } from "../shape/vec";
import { mulberry32 } from "../shape/rng";

/** Minimal contracting 4D-analysis map for the eligibility-table tests
 * below, merged with each test's own overrides — mirrors `surface-de.test.ts`'s
 * `map()` exactly, since `analyzeSurfaceSystem4` still takes plain 3D
 * `Transform`s (the `w` block is what makes a case genuinely 4D). */
export function map4(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0.1, 0.2, 0.3],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    ...overrides,
  };
}

/** Brute-force nearest 4D distance from `p` to any point of a sampled cloud
 * — the ground truth {@link estimateDistance4}'s lower-bound property is
 * checked against, computed independently of the module under test. */
export function nearestDistance4(cloud: ChaosGame4Result, p: Vec4): number {
  let best = Infinity;
  const { positions, w, count } = cloud;
  for (let i = 0; i < count; i++) {
    const dx = positions[i * 3] - p[0];
    const dy = positions[i * 3 + 1] - p[1];
    const dz = positions[i * 3 + 2] - p[2];
    const dw = w[i] - p[3];
    const d2 = dx * dx + dy * dy + dz * dz + dw * dw;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** Brute-force nearest 4D distance from the SEGMENT `{q + s·e : s in
 * [-1, 1]}` to any point of a sampled point set — the segment twin of
 * {@link nearestDistance4}, ground truth for the slab estimators'
 * lower-bound property. Takes raw parallel arrays rather than a
 * {@link ChaosGame4Result} so the same helper covers both a plain sampled
 * cloud (`cloud.positions, cloud.w, cloud.count`) and one pushed through a
 * final-transform lens, which has no `ChaosGame4Result` of its own to build.
 * Per point `a`, the segment's own closest-approach parameter is the
 * unconstrained minimizer of `|q + s·e - a|²`, `s = dot(a - q, e) /
 * dot(e, e)`, clamped to the segment's ends — the brute-force twin of the
 * module under test's own `segmentRadius`. */
export function nearestSegmentDistance4(
  positions: Float32Array,
  w: Float32Array,
  count: number,
  q: Vec4,
  e: Vec4,
): number {
  const ee = e[0] * e[0] + e[1] * e[1] + e[2] * e[2] + e[3] * e[3];
  let best = Infinity;
  for (let i = 0; i < count; i++) {
    const ax = positions[i * 3] - q[0];
    const ay = positions[i * 3 + 1] - q[1];
    const az = positions[i * 3 + 2] - q[2];
    const aw = w[i] - q[3];
    const s =
      ee > 0
        ? clamp((ax * e[0] + ay * e[1] + az * e[2] + aw * e[3]) / ee, -1, 1)
        : 0;
    const dx = q[0] + s * e[0] - positions[i * 3];
    const dy = q[1] + s * e[1] - positions[i * 3 + 1];
    const dz = q[2] + s * e[2] - positions[i * 3 + 2];
    const dw = q[3] + s * e[3] - w[i];
    const d2 = dx * dx + dy * dy + dz * dz + dw * dw;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** The standard {@link estimateDistance4} validity query set: every 40th
 * cloud sample jittered by +-0.15 per coordinate, ~20 points uniform in
 * `[-1.5, 1.5]^4`, and 5 exact (unjittered) cloud samples spread across the
 * cloud — near/far/on-cloud probes in one pass. */
export function validityQueries(cloud: ChaosGame4Result): Vec4[] {
  const queries: Vec4[] = [];
  const jitterRng = mulberry32(2);
  for (let i = 0; i < cloud.count; i += 40) {
    queries.push([
      cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
      cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
      cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      cloud.w[i] + (jitterRng() - 0.5) * 0.3,
    ]);
  }
  const uniformRng = mulberry32(3);
  for (let i = 0; i < 20; i++) {
    queries.push([
      (uniformRng() - 0.5) * 3,
      (uniformRng() - 0.5) * 3,
      (uniformRng() - 0.5) * 3,
      (uniformRng() - 0.5) * 3,
    ]);
  }
  for (let i = 0; i < 5; i++) {
    const j = Math.floor((cloud.count * (i + 0.5)) / 5);
    queries.push([
      cloud.positions[j * 3],
      cloud.positions[j * 3 + 1],
      cloud.positions[j * 3 + 2],
      cloud.w[j],
    ]);
  }
  return queries;
}

/** A lighter query set — `count` cloud samples jittered by +-0.15 per
 * coordinate — for the descent-depth stress test, which only needs to show
 * no violations, not re-exercise the full near/far/on-cloud mix. */
export function jitteredQueries(
  cloud: ChaosGame4Result,
  count: number,
): Vec4[] {
  const queries: Vec4[] = [];
  const jitterRng = mulberry32(2);
  const stride = Math.max(1, Math.floor(cloud.count / count));
  for (let i = 0; i < count; i++) {
    const idx = (i * stride) % cloud.count;
    queries.push([
      cloud.positions[idx * 3] + (jitterRng() - 0.5) * 0.3,
      cloud.positions[idx * 3 + 1] + (jitterRng() - 0.5) * 0.3,
      cloud.positions[idx * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      cloud.w[idx] + (jitterRng() - 0.5) * 0.3,
    ]);
  }
  return queries;
}

// -----------------------------------------------------------------------
// Pure-fold base maps and pure-fold FINAL lenses, one dimension up
// from `surface-de.test.ts`'s own fold fixtures. Each pure-fold
// fixture below carries a live `w` block (position plus one w-mixing
// rotation plane) so the fold genuinely acts on all four axes rather than
// merely riding along at w = 0 — the 4D point of this port.
// -----------------------------------------------------------------------

/** Two-map pure-boxfold 4D system: both maps carry exactly one active
 * boxfold variation and nothing else — isometric branches only (sigma_c = 1
 * on every one of the 81) — mirroring 3D's `pureBoxfoldPair`
 * (surface-de.test.ts) with a live w block spliced onto each map. */
export function pureBoxfoldPair4(): Transform[] {
  return [
    map4({
      position: [0.4, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.45, 0.45, 0.45],
      w: { position: 0.3, rotation: { xw: 0.3 } },
      variations: [{ type: "boxfold", weight: 1 }],
    }),
    map4({
      id: 1,
      position: [-0.35, -0.2, 0.3],
      rotation: [0, 0.5, 0.1],
      scale: [0.5, 0.5, 0.5],
      w: { position: -0.3, rotation: { xw: 0.3 } },
      variations: [{ type: "boxfold", weight: 0.9 }],
    }),
  ];
}

/** Two-map pure-mandelbox 4D system — the widest fold class (243 branches
 * per map). Branch competitiveness (how many candidates stay in play before
 * one clearly escapes) turns out to track `foldInvW = 1/w`, not scale: a
 * smaller |w| (this file's first attempt used ~0.55/0.5, matched to 3D's
 * exact weight/scale rescaled) spreads u-space out and lets branches escape
 * too cleanly, so the width-12 frontier never actually saturates (measured
 * empirically — see the frontier-replay test below, which needs
 * genuine saturation to exercise the replacement path). Weight 1.3/1.2 (a
 * notch past 3D's 1.1/0.9) against a small scale restores saturation
 * (measured: candidate counts up to ~18 at some level) while a small SCALE
 * keeps the composite Lipschitz bound `|w| * 4 * sigma_max` (measured here:
 * ~0.62) comfortably under CONTRACTION_LIMIT and maxDepth shallow (~20) —
 * the 243-branch frontier is CPU-heavy, so depth stays well short of the
 * eligibility boundary the way `doubleRotation` sits for the plain affine
 * ladder. */
export function pureMandelboxPair4(): Transform[] {
  return [
    map4({
      position: [0.3, -0.15, 0.1],
      rotation: [0.2, 0.4, 0],
      scale: [0.12, 0.12, 0.12],
      w: { position: 0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.3 }],
    }),
    map4({
      id: 1,
      position: [-0.25, 0.2, -0.2],
      rotation: [0.1, 0, 0.3],
      scale: [0.13, 0.13, 0.13],
      w: { position: -0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.2 }],
    }),
  ];
}

/** Two-map pure-spherefold 4D system — the query-dependent mid-branch sigma
 * case, folded through all four axes (`variations4.ts`'s spherefold reads
 * `x*x + y*y + z*z + w*w`). Mirrors 3D's inline spherefold-guard fixture
 * (surface-de.test.ts) with a live w block. */
export function pureSpherefoldPair4(): Transform[] {
  return [
    map4({
      scale: [0.2, 0.2, 0.2],
      w: { position: 0.2, rotation: { yw: 0.2 } },
      variations: [{ type: "spherefold", weight: 1 }],
    }),
    map4({
      id: 1,
      position: [-0.1, 0.1, -0.05],
      scale: [0.22, 0.22, 0.22],
      w: { position: -0.2, rotation: { yw: 0.2 } },
      variations: [{ type: "spherefold", weight: 0.9 }],
    }),
  ];
}

/** A boxfold FINAL lens over an affine 4D base — the fold-lens
 * archetype one dimension up, mirroring 3D's `boxfoldFinal`
 * (surface-de.test.ts). The SMALL weight matters: `u = p/w` reaches past
 * the fold planes, so the non-identity branches carry real geometry rather
 * than the lens degenerating to its affine part alone. Live w block: the
 * lens itself has a genuine 4D pose. */
export function boxfoldFinal4(): Transform {
  return map4({
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    w: { position: 0.1, rotation: { yw: 0.2 } },
    variations: [{ type: "boxfold", weight: 0.55 }],
  });
}

/** A mandelbox FINAL lens (243 branches — the region-floor stress case),
 * mirroring 3D's inline mandelbox-lens fixture (surface-de.test.ts). */
export function mandelboxFinal4(): Transform {
  return map4({
    id: 99,
    position: [0.05, 0.1, 0],
    rotation: [0.3, 0, 0.2],
    scale: [0.85, 0.85, 0.85],
    variations: [{ type: "mandelbox", weight: 0.6 }],
  });
}

/** A spherefold FINAL lens — the pure inversion crossing one level up. */
export function spherefoldFinal4(): Transform {
  return map4({
    id: 99,
    position: [0.05, -0.08, 0.03],
    rotation: [0.2, 0.1, 0.3],
    scale: [0.8, 0.8, 0.8],
    w: { position: 0.05, rotation: { yw: 0.2 } },
    variations: [{ type: "spherefold", weight: 0.7 }],
  });
}
