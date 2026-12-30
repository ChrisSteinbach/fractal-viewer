/**
 * The points that Surface's kernels are asked about, for each family of estimators,
 * and the 4D estimates put together as the kernels put them.
 */
import { estimateBulbDistance } from "../../fractal/bulb-de";
import type { BulbDE } from "../../fractal/bulb-de";
import { runChaosGame } from "../../fractal/chaos-game";
import {
  ESCAPE_TIME_ITERATIONS,
  estimateEscapeDistance,
} from "../../fractal/escape-de";
import type { EscapeDE } from "../../fractal/escape-de";
import { estimateEscapeDistance4 } from "../../fractal/escape-de-4d";
import type { EscapeDE4 } from "../../fractal/escape-de-4d";
import { estimateMengerDistance } from "../../fractal/menger-de";
import type { MengerDE } from "../../fractal/menger-de";
import { estimateMengerDistance4 } from "../../fractal/menger-de-4d";
import type { MengerDE4 } from "../../fractal/menger-de-4d";
import { mulberry32 } from "../../fractal/rng";
import type { ResolvedShapeTrap } from "../../fractal/shape-trap";
import { estimateSphairahedronDistance } from "../../fractal/sphairahedron-de";
import type { SphairahedronDE } from "../../fractal/sphairahedron-de";
import { estimateSphairahedronDistance4 } from "../../fractal/sphairahedron-de-4d";
import type { SphairahedronDE4 } from "../../fractal/sphairahedron-de-4d";
import {
  estimateDistance4,
  estimateDistance4Refined,
} from "../../fractal/surface-de-4d";
import type { SurfaceDE4 } from "../../fractal/surface-de-state-4d";
import type { SurfaceGpu4View } from "../../fractal/surface-de-gpu-pack4";
import type {
  HybridSchedule,
  SymmetryParams,
  Transform,
} from "../../fractal/types";
import type { Vec3, Vec4 } from "../../fractal/vec";

/** Chaos-cloud size behind the agreement query set — the surface-beam
 * harness's CLOUD default is 300k; 100k keeps the page budget while the
 * query MECHANICS stay the harness's verbatim. */
const SURFACE_CLOUD_POINTS = 100_000;

/** `surface-de-state.ts`'s `NO_SYMMETRY`, duplicated (it isn't exported) like
 * this file's other cross-module mirrors. */
export const SURFACE_NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };

/**
 * The surface-beam harness's spike-shaped query mix — `queries3` plus
 * `probe3`'s cloud call, mechanics copied verbatim (seeds included) at the
 * page-budget cloud size: 400 jittered cloud samples (mulberry32(2),
 * ±0.15/axis), 200 uniform cube points (mulberry32(3), half-extent 1.2·R),
 * 100 exact cloud samples — 700 queries.
 *
 * Every component is `Math.fround`ed: the kernel unavoidably receives f32
 * query points (`array<vec4f>`), so rounding BEFORE the CPU oracle makes
 * both sides evaluate the IDENTICAL point — any disagreement is then kernel
 * arithmetic, not query quantization. (≤1 f32 ulp off the harness's f64
 * points; cloud samples are already f32.)
 *
 * The cloud is rolled through the system's own FINAL transform and
 * kaleidoscope: the on-attractor class only means anything if it
 * samples the set the DE actually describes. Both default to the
 * fold systems' existing arguments, so their query sets are unchanged.
 */
export function surfaceQueries(
  transforms: Transform[],
  radius: number,
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = SURFACE_NO_SYMMETRY,
  schedule?: HybridSchedule,
): Vec3[] {
  const cloud = runChaosGame(
    transforms,
    SURFACE_CLOUD_POINTS,
    mulberry32(101),
    finalTransform,
    symmetry,
    undefined,
    schedule,
  );
  const out: Vec3[] = [];
  const jitterRng = mulberry32(2);
  const stride = Math.max(1, Math.floor(cloud.count / 400));
  for (let i = 0; i < cloud.count && out.length < 400; i += stride) {
    out.push([
      Math.fround(cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3),
      Math.fround(cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3),
      Math.fround(cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3),
    ]);
  }
  const uniformRng = mulberry32(3);
  const half = 1.2 * radius;
  for (let i = 0; i < 200; i++) {
    out.push([
      Math.fround((uniformRng() - 0.5) * 2 * half),
      Math.fround((uniformRng() - 0.5) * 2 * half),
      Math.fround((uniformRng() - 0.5) * 2 * half),
    ]);
  }
  for (let i = 0; i < 100; i++) {
    const j = Math.floor((cloud.count * (i + 0.5)) / 100);
    out.push([
      cloud.positions[j * 3],
      cloud.positions[j * 3 + 1],
      cloud.positions[j * 3 + 2],
    ]);
  }
  return out;
}

/**
 * The escape eval leg's own query mix — `surfaceQueries`' chaos-game
 * sampling is unsound here (a single EXPANDING map has no attractor to
 * scatter a cloud onto), so this samples directly: 400 uniform cube points,
 * 200 bisected onto the `DE < 0.02` near-boundary shell (the region a
 * distance estimator most needs to be right in), and 100 clustered on the
 * ORIGIN — deep "inside" for the Mandelbrot form these maps now iterate,
 * whose bounded orbits are exactly the critical orbit's neighbourhood
 * (the cluster sat on the map's fixed offset `t` while that was the Julia
 * constant). 700 total, every component `Math.fround`ed — see
 * `surfaceQueries`' doc for why (the kernel only ever sees f32 query points).
 *
 * The near-boundary batch starts `a` SMALL (unscaled by `R`, so it is very
 * likely inside the non-escaping set) and `b` at a fresh uniform cube point
 * (very likely escaping) — opposite sides of the `DE == 0.02` crossing more
 * often than not — then bisects 24 times: each step keeps whichever half
 * agrees with `a`'s own predicate, so both ends close in on the crossing.
 * `a` (not the midpoint) is what gets pushed — see the module's inline
 * comment where that happens.
 */
export function escapeQueries(de: EscapeDE, seed: number): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const uniformCubePoint = (): Vec3 => [
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformCubePoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateEscapeDistance(de, p) < 0.02;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
    ];
    let b = uniformCubePoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    // The final `a` — see the doc above.
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * The bulb eval leg's query mix — {@link escapeQueries}' recipe
 * RE-BRACKETED, not reused. Every constant there is written for a
 * radius-4 marching ball (`ESCAPE_TIME_RADIUS` doubles as the escape
 * mode's bounding radius); the Mandelbulb's marching ball is
 * `BulbDE.boundingRadius` — around 0.9-1.35, per system — so the fixed
 * 1.2 seed cube would have covered the WHOLE object and the fixed
 * `DE < 0.02` shell would have been a band 1.7% of the ball wide instead
 * of escape's 0.5%. Each bracket below is therefore expressed as a
 * multiple of `R`, chosen to reproduce escape's own PROPORTIONS:
 *   - 400 uniform cube points out to `1.2 R` (escape's `1.2 * R`, verbatim);
 *   - 200 bisected onto the `DE < 0.005 R` near-boundary shell (escape's
 *     0.02 IS `0.005 * 4`) — the region a distance estimator most needs to
 *     be right in, and for this object the one the module doc's 0.22%
 *     membership-disagreement shell lives in;
 *   - 100 clustered near the ORIGIN, which for the Mandelbrot form is deep
 *     INSIDE the set (the orbit of `y_0 = t` stays bounded) and is where
 *     the `ln|y| < 0` clamp and the `dr` floor actually fire. Scaled by
 *     `R` like the rest: escape's fixed 0.25 half-width would be a
 *     near-degenerate speck of a ball this size.
 * 700 total, every component `Math.fround`ed (the kernel only ever sees
 * f32 query points). The bisection's `a`/`b` convention is escape's own —
 * see that generator's doc.
 */
export function bulbQueries(de: BulbDE, seed: number): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const uniformCubePoint = (): Vec3 => [
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformCubePoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateBulbDistance(de, p) < 0.005 * R;
  for (let i = 0; i < 200; i++) {
    // The inside seed: a quarter-radius cube about the origin, where the
    // Mandelbulb is solid for every eligible map.
    let a: Vec3 = [
      (rng() - 0.5) * 0.5 * R,
      (rng() - 0.5) * 0.5 * R,
      (rng() - 0.5) * 0.5 * R,
    ];
    let b = uniformCubePoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5 * R;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * M7: the escape4 leg's COMPOSED f64 oracle — the exact function
 * the kernel computes per query, CPU-side, and the escape family's answer
 * to {@link estimateSurface4Composed} one estimator class over.
 *
 * The kernel is handed a 3D MARCHED point and lifts it in its own body
 * (`liftEscape4`: `rotorInv · vec4f(p, w0)`, where row `i` of the packed
 * `rotorInv` is `(rot[i], rot[4+i], rot[8+i], rot[12+i])` — the transpose
 * `packEscape4GpuParams` performs). So the oracle has to see the query
 * through the SAME lift, or the two sides would be answering different
 * questions about different points and the leg would measure the view
 * transform rather than the orbit. Here the lift is f64 and inside the
 * kernel it is f32; the queries are already `Math.fround`ed and
 * {@link liftEscape4F32} reproduces the f32 lift for the classifier, so
 * the eval tolerance absorbs only the quantization.
 *
 * A rotation is an ISOMETRY, so the estimate is a valid bound for the
 * lifted point whatever the rotor is (`escape-de-4d.ts`'s own argument for
 * putting the lift in the body at all) — the lift moves WHICH point is
 * asked about, never what the answer means.
 *
 * No `sliceHalfW` argument, deliberately: a forward orbit cannot thread a
 * segment, `packEscape4GpuParams` THROWS on a nonzero one, and the app
 * clamps the slice thickness to zero for these sessions — so a slab is not
 * a case this leg could pin even if it wanted to.
 */
export function estimateEscape4Composed(
  de: EscapeDE4,
  view4: SurfaceGpu4View,
  q: Vec3,
  trap: ResolvedShapeTrap | null = null,
): number {
  const rot = view4.rotor;
  const p: Vec4 = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    p[i] =
      rot[i] * q[0] +
      rot[4 + i] * q[1] +
      rot[8 + i] * q[2] +
      rot[12 + i] * view4.w0;
  }
  return estimateEscapeDistance4(de, p, ESCAPE_TIME_ITERATIONS, trap);
}

/**
 * The escape4 eval leg's query mix — {@link escapeQueries}'
 * recipe over the SLICE the kernel marches, which is what makes it a
 * re-use rather than a fork.
 *
 * Every bracket is the 3D generator's own number and for its own reason:
 * `EscapeDE4.boundingRadius` IS `ESCAPE_TIME_RADIUS` (the bailout ball is
 * dimension-free), so the 400 uniform cube points out to `1.2 R`, the
 * `DE < 0.02` near-boundary shell and the 0.5-half-width origin cluster
 * all keep the proportions `bulbQueries` had to re-bracket for a
 * differently-sized object. What changes is only the PREDICATE: the
 * bisection asks {@link estimateEscape4Composed}, so "near the boundary"
 * means near the boundary of the object this leg's kernel actually draws
 * — the `w = w0` slice of the rotor-posed 4D set, not the 4D set itself.
 *
 * That distinction is load-bearing here in a way it never was in 3D: a
 * slice through a set of shells is a set of surfaces, and volume says
 * nothing about it (the quaternion k-component sweep measured a slice with
 * LITERALLY ZERO members in 524288 samples of its own bailout ball still
 * drawing 20.9% of its rays). The fixtures' `probeEscapeFill4` figures
 * below are quoted as sanity bounds, never as "will it render"; the number
 * that says this mix samples anything interesting is how many of the 200
 * bisections land in the shell, recorded per fixture.
 *
 * 700 total, every component `Math.fround`ed — see `surfaceQueries`' doc
 * for why (the kernel only ever sees f32 query points). The `a`/`b`
 * bisection convention is `escapeQueries`' own.
 */
export function escape4Queries(
  de: EscapeDE4,
  view4: SurfaceGpu4View,
  seed: number,
): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const uniformCubePoint = (): Vec3 => [
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformCubePoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateEscape4Composed(de, view4, p) < 0.02;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
    ];
    let b = uniformCubePoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    // The final `a` — see `escapeQueries`' doc.
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * The menger eval leg's query mix — `escapeQueries`' recipe RE-BRACKETED
 * against the carve DE (`bulbQueries`' own move): 400 uniform cube points
 * out to 1.2 R, 200 bisected onto the `DE < 0.005 R` near-boundary shell
 * (the region a distance estimator most needs to be right in — for the
 * carve the boundary is the walls' own surface, exact per level), and 100
 * clustered near the origin, which for the twisted carve is INSIDE the
 * box's central void (the level-0 carve term governs there — the exact
 * 1/3 wall-distance point the CPU tests pin). 700 total, every component
 * `Math.fround`ed — see `surfaceQueries`' doc for why. NOT a chaotic
 * orbit: no ensemble/ring/flip classifier runs on these rows (the carve
 * estimator is certified sound; the leg gates fail=0 like the descents).
 */
export function mengerQueries(de: MengerDE, seed: number): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const uniformCubePoint = (): Vec3 => [
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformCubePoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateMengerDistance(de, p) < 0.005 * R;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
    ];
    let b = uniformCubePoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    // The final `a` — see `escapeQueries`' doc.
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * The menger4 leg's composed f64 oracle — `estimateEscape4Composed`'s
 * exact shape (view lift + estimator) for the carve: the lift applies the
 * pose rotor's TRANSPOSE (rot[4k+i] indexing — the same world→attractor
 * matrix the kernel's stored rows apply), then `estimateMengerDistance4`.
 */
export function estimateMenger4Composed(
  de: MengerDE4,
  view4: SurfaceGpu4View,
  p: Vec3,
): number {
  const rot = view4.rotor;
  const lifted: Vec4 = [
    rot[0] * p[0] + rot[4] * p[1] + rot[8] * p[2] + rot[12] * view4.w0,
    rot[1] * p[0] + rot[5] * p[1] + rot[9] * p[2] + rot[13] * view4.w0,
    rot[2] * p[0] + rot[6] * p[1] + rot[10] * p[2] + rot[14] * view4.w0,
    rot[3] * p[0] + rot[7] * p[1] + rot[11] * p[2] + rot[15] * view4.w0,
  ];
  return estimateMengerDistance4(de, lifted);
}

/** The menger4 leg's query mix — `mengerQueries` one dimension up,
 * bracketed against the COMPOSED oracle (the lift is an isometry, so the
 * near-boundary shell is the same shell the kernel sees). */
export function menger4Queries(
  de: MengerDE4,
  view4: SurfaceGpu4View,
  seed: number,
): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const uniformCubePoint = (): Vec3 => [
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
    Math.fround((rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformCubePoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateMenger4Composed(de, view4, p) < 0.005 * R;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
      (rng() - 0.5) * 1.2,
    ];
    let b = uniformCubePoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * The sphaira eval leg's query mix — `mengerQueries`' recipe RE-BRACKETED
 * against the sphaira DE (the framing ball replaces the carve's origin
 * box): 400 uniform points in a 1.2 R cube about the framing centre, 200
 * bisected onto the `DE < 0.005 R` near-boundary shell (the region a
 * distance estimator most needs to be right in — for the fold the
 * boundary is the limit set, whose analytic anchor pieces the CPU tests
 * pin), and 100 clustered near the framing centre (the tile's own
 * neighbourhood — the divide plane and the excavation ball both live
 * there, the fold's pole and cap guards' population). 700 total, every
 * component `Math.fround`ed — see `surfaceQueries`' doc for why. NOT a
 * chaotic orbit: no ensemble/ring/flip classifier runs on these rows (the
 * scan fold is deterministic and bounded work by the cap; the leg gates
 * fail=0 like the carve's).
 */
export function sphairaQueries(de: SphairahedronDE, seed: number): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const c = de.boundCenter;
  const uniformPoint = (): Vec3 => [
    Math.fround(c[0] + (rng() - 0.5) * 2 * half),
    Math.fround(c[1] + (rng() - 0.5) * 2 * half),
    Math.fround(c[2] + (rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformPoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateSphairahedronDistance(de, p) < 0.005 * R;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      c[0] + (rng() - 0.5) * 1.2,
      c[1] + (rng() - 0.5) * 1.2,
      c[2] + (rng() - 0.5) * 1.2,
    ];
    let b = uniformPoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    // The final `a` — see `escapeQueries`' doc.
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround(c[0] + (rng() - 0.5) * s),
      Math.fround(c[1] + (rng() - 0.5) * s),
      Math.fround(c[2] + (rng() - 0.5) * s),
    ]);
  }
  return out;
}

/**
 * The sphaira4 leg's composed f64 oracle — `estimateMenger4Composed`'s
 * exact shape (view lift + estimator) for the fold: the lift applies the
 * pose rotor's TRANSPOSE (the same world→attractor matrix the kernel's
 * stored rows apply), then `estimateSphairahedronDistance4`.
 */
export function estimateSphaira4Composed(
  de: SphairahedronDE4,
  view4: SurfaceGpu4View,
  p: Vec3,
): number {
  const rot = view4.rotor;
  const lifted: Vec4 = [
    rot[0] * p[0] + rot[4] * p[1] + rot[8] * p[2] + rot[12] * view4.w0,
    rot[1] * p[0] + rot[5] * p[1] + rot[9] * p[2] + rot[13] * view4.w0,
    rot[2] * p[0] + rot[6] * p[1] + rot[10] * p[2] + rot[14] * view4.w0,
    rot[3] * p[0] + rot[7] * p[1] + rot[11] * p[2] + rot[15] * view4.w0,
  ];
  return estimateSphairahedronDistance4(de, lifted);
}

/** The sphaira4 leg's query mix — `sphairaQueries` one dimension up,
 * bracketed against the COMPOSED oracle (the lift is an isometry, so the
 * near-boundary shell is the same shell the kernel sees). */
export function sphaira4Queries(
  de: SphairahedronDE4,
  view4: SurfaceGpu4View,
  seed: number,
): Vec3[] {
  const R = de.boundingRadius;
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const half = 1.2 * R;
  const c = de.boundCenter;
  const uniformPoint = (): Vec3 => [
    Math.fround(c[0] + (rng() - 0.5) * 2 * half),
    Math.fround(c[1] + (rng() - 0.5) * 2 * half),
    Math.fround(c[2] + (rng() - 0.5) * 2 * half),
  ];
  for (let i = 0; i < 400; i++) {
    out.push(uniformPoint());
  }
  const nearBoundary = (p: Vec3): boolean =>
    estimateSphaira4Composed(de, view4, p) < 0.005 * R;
  for (let i = 0; i < 200; i++) {
    let a: Vec3 = [
      c[0] + (rng() - 0.5) * 1.2,
      c[1] + (rng() - 0.5) * 1.2,
      c[2] + (rng() - 0.5) * 1.2,
    ];
    let b = uniformPoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100; i++) {
    const s = rng() * 0.5;
    out.push([
      Math.fround(c[0] + (rng() - 0.5) * s),
      Math.fround(c[1] + (rng() - 0.5) * s),
      Math.fround(c[2] + (rng() - 0.5) * s),
    ]);
  }
  return out;
}

/** The affine4 leg's tolerance/query radius rule: the lens GROWS or shrinks
 * the visible set, so error scales from the set the DE actually describes —
 * M0's `foldFinal ? visibleBoundingRadius : boundingRadius` analog one
 * dimension up. ONE definition, shared by the query generator and the
 * comparator so the two cannot drift. Checks BOTH lens shapes
 * (`de.final`, the plain affine lens M3's `aff4PostFinal` carries, and
 * `de.foldFinal`, the fold lens the M5 leg's lens4
 * systems carry — the two are mutually exclusive on any built DE, so this
 * is never ambiguous): `visibleBoundingRadius` already equals
 * `boundingRadius` bit-for-bit whenever NEITHER is set
 * (`buildSurfaceDE4`'s `let visibleBoundingRadius = boundingRadius`
 * default), so widening the condition here is purely additive — every
 * existing (non-lens, plain-affine-lens) row reads the identical value it
 * always did, and only a fold-lens system's tolerance/query-ball scale
 * changes, from the unlensed base radius it was wrongly reading to the
 * correct (often larger — e.g. a growing mandelbox lens) visible one. */
export function surface4ToleranceR(de: SurfaceDE4): number {
  return de.final || de.foldFinal
    ? de.visibleBoundingRadius
    : de.boundingRadius;
}

/**
 * M3 (M4 reuses it for fold4): the affine4/fold4 eval legs'
 * COMPOSED f64 oracle — the exact function the kernel computes per query,
 * CPU-side. The view lift first (`q4 = Mᵀ · (q, w0)` where M is the
 * row-major pose rotor — component `i` reads M's COLUMN `i`, exactly the
 * packed rotorInv rows), then the slab half-extent seeded from M's w
 * ROW times `sliceHalfW` (the kernel's `rotorInvWCol4() * params.sliceHalfW`),
 * then the inner estimator at cutoff 0 — which applies `de.final`/kaleidoscope
 * ITSELF, so nothing is pre-applied here. `refined` (default `true`, M3's
 * only mode) picks `estimateDistance4Refined`; fold4 (M4) passes `false` for
 * PLAIN `estimateDistance4` — `descendFold4`'s refine=FALSE path, the
 * estimator the fold4 GLSL/WGSL body actually marches, 3D's fold-core
 * precedent one dimension up. The kernel does the same lift in f32; the
 * eval tolerance absorbs that quantization (the queries are already
 * `Math.fround`ed, so both sides start from the identical point).
 */
export function estimateSurface4Composed(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  q: Vec3,
  refined = true,
  cutoff = 0,
): number {
  const { p, ext } = surface4ComposedQuery(view4, q);
  return refined
    ? estimateDistance4Refined(de, p, cutoff, ext)
    : estimateDistance4(de, p, ext);
}

export function surface4ComposedQuery(
  view4: SurfaceGpu4View,
  q: Vec3,
): { p: Vec4; ext: Vec4 | null } {
  const rot = view4.rotor;
  const p: Vec4 = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    p[i] =
      rot[i] * q[0] +
      rot[4 + i] * q[1] +
      rot[8 + i] * q[2] +
      rot[12 + i] * view4.w0;
  }
  let ext: Vec4 | null = null;
  if (view4.sliceHalfW > 0) {
    ext = [
      rot[12] * view4.sliceHalfW,
      rot[13] * view4.sliceHalfW,
      rot[14] * view4.sliceHalfW,
      rot[15] * view4.sliceHalfW,
    ];
  }
  return { p, ext };
}

/**
 * M3: the affine4 leg's ORACLE-CONTINUITY classifier — the escape
 * leg's pre-hoc ensemble shape ({@link forwardQueryStable}) minus the GPU
 * modeling it doesn't need: no fround twin, no shadow orbits, just the
 * COMPOSED f64 oracle at the query's six ±1-f32-ULP axis neighbors (the
 * queries are fround'ed, so that grid is the input's own resolution; the
 * neighbor construction is forwardQueryStable's verbatim). STABLE iff all
 * seven values lie within tol/2 of the value at `q`; unstable rows are
 * excluded from the fail gate (capped — {@link
 * SURFACE_AFFINE4_EXCLUDED_CAP}).
 *
 * WHY (first-SwiftShader-run verdict): the refined beam's mins absorb f32
 * trajectory flips — but they cannot absorb standing ON a beam-SELECTION
 * boundary. The query mix's 24-step chord bisection narrows its bracket
 * to ~1 f32 ULP, so when a chord's predicate flip is caused by a
 * beam-selection discontinuity (~3e-2 value step) rather than a smooth
 * crossing, the pushed query parks exactly on the step. Measured: 2 of
 * 2800 queries (one per w0≠0 system, both bisection-class) failed at
 * +2.66e-2/−3.56e-2 while the f64 ORACLE ITSELF returned the GPU's value
 * 1-2 query-ULPs away (gaps 1.3e-8 / 2.3e-9) — both sides of such an
 * edge are valid conservative bounds, so pointwise comparison THERE is
 * the wrong question, exactly the escape leg's chaotic-orbit exclusion
 * one estimator class over (and cheaper: pure discontinuity detection).
 * The full-mix census: 5/2800 excluded (1/1/0/3), both GPU flips among
 * them — the other three parked rows happened to land the same side on
 * both processors.
 *
 * M4 reuses this verbatim for the fold4 leg, `refined=false` so the
 * probed neighbors and the caller's `cpu` value are the SAME PLAIN estimator
 * — fold frontiers select among far more branches per level (81/243 vs the
 * affine ladder's 4), so a denser discontinuity set is plausible on its own
 * (see {@link SURFACE_FOLD4_EXCLUDED_CAP}'s doc).
 */
export function surface4QueryStable(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  q: Vec3,
  cpu: number,
  tol: number,
  refined = true,
  estimateAt?: (p: Vec3) => number,
): boolean {
  for (let axis = 0; axis < 3; axis++) {
    for (const dir of [1, -1]) {
      const p: Vec3 = [q[0], q[1], q[2]];
      const base = Math.fround(p[axis]);
      const step = Math.max(Math.abs(base) * 1.2e-7, 1e-38);
      p[axis] = Math.fround(base + dir * step);
      if (
        Math.abs(
          (estimateAt
            ? estimateAt(p)
            : estimateSurface4Composed(de, view4, p, refined)) - cpu,
        ) >
        tol / 2
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * M3: the affine4 eval leg's own query mix — `surfaceQueries`'
 * 3D chaos-game sampling doesn't know the view lift, and `escapeQueries`'
 * sizes assume an escape basin, so this leg samples VIEW-space directly
 * (the kernel's own input space), `escapeQueries`' structure at the
 * slice's scale: 400 uniform in the view-space ball of radius
 * `1.2 · max(sliceVisR, 0.25 · R4)` centered on the origin (`sliceVisR`
 * is the packer's slice-adjusted visible radius — the slab's widest 3D
 * shadow — recomputed here from {@link surface4ToleranceR}; when the
 * pose puts the whole slice outside the visible ball it degenerates to
 * 0, so `0.5 · R4` stands in and queries still exist), 200 chord-bisected
 * toward the COMPOSED oracle's `DE < 0.02 · R4` crossing (a slice through
 * fractal dust has a THIN sublevel set, so chords that never straddle it
 * simply converge near their far end — extra uniform samples, harmless
 * and deterministic), and 100 clustered on the view origin (the slice's
 * central region). 700 total, every component `Math.fround`ed — see
 * `surfaceQueries`' doc for why (the kernel only ever sees f32 points).
 *
 * M4 reuses this verbatim for the fold4 leg (`refined=false`,
 * threaded into every `estimateSurface4Composed` call below including the
 * boundary-bisection predicate) rather than forking a fold-shaped twin —
 * the sampling GEOMETRY (ball radius, bisection depth, cluster spread)
 * doesn't depend on which estimator decides "near the boundary", only on
 * the system's own scale.
 */
export function affine4Queries(
  de: SurfaceDE4,
  view4: SurfaceGpu4View,
  seed: number,
  refined = true,
  // The boundary-bisection predicate's own oracle. Default: the untiled
  // composed one. The tiled slab leg passes its tiled oracle so the chord
  // mix bisects toward the TILED set's own thin sublevel boundary —
  // bisecting on the untiled field would cluster chords where the wall
  // split never matters.
  nearBoundaryAt?: (p: Vec3) => number,
  // The fraction of the 700-query mix a fixture asks for: a fan-heavy one
  // pays tens of CPU milliseconds per oracle call, and its boundary chords
  // cost 25 calls each.
  share = 1,
): Vec3[] {
  const R4 = de.boundingRadius;
  const visR = surface4ToleranceR(de);
  const minW = Math.max(Math.abs(view4.w0) - view4.sliceHalfW, 0);
  const sliceVisRRaw = Math.sqrt(Math.max(visR * visR - minW * minW, 0));
  const sliceVisR = sliceVisRRaw > 0 ? sliceVisRRaw : 0.5 * R4;
  const rq = 1.2 * Math.max(sliceVisR, 0.25 * R4);
  const rng = mulberry32(seed);
  const out: Vec3[] = [];
  const uniformBallPoint = (): Vec3 => {
    // Rejection sampling off the enclosing cube — deterministic for a
    // seeded RNG (acceptance ~52%, so the loop terminates fast).
    for (;;) {
      const x = (rng() - 0.5) * 2;
      const y = (rng() - 0.5) * 2;
      const z = (rng() - 0.5) * 2;
      if (x * x + y * y + z * z <= 1) {
        return [x * rq, y * rq, z * rq];
      }
    }
  };
  for (let i = 0; i < 400 * share; i++) {
    const p = uniformBallPoint();
    out.push([Math.fround(p[0]), Math.fround(p[1]), Math.fround(p[2])]);
  }
  const threshold = 0.02 * R4;
  const oracleAt =
    nearBoundaryAt ??
    ((p: Vec3) => estimateSurface4Composed(de, view4, p, refined));
  const nearBoundary = (p: Vec3): boolean => oracleAt(p) < threshold;
  for (let i = 0; i < 200 * share; i++) {
    let a: Vec3 = [
      (rng() - 0.5) * 0.5 * rq,
      (rng() - 0.5) * 0.5 * rq,
      (rng() - 0.5) * 0.5 * rq,
    ];
    let b = uniformBallPoint();
    const pa = nearBoundary(a);
    for (let step = 0; step < 24; step++) {
      const mid: Vec3 = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      if (nearBoundary(mid) === pa) {
        a = mid;
      } else {
        b = mid;
      }
    }
    // The final `a` — escapeQueries' convention, see its doc.
    out.push([Math.fround(a[0]), Math.fround(a[1]), Math.fround(a[2])]);
  }
  for (let i = 0; i < 100 * share; i++) {
    const s = rng() * 0.5 * rq;
    out.push([
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
      Math.fround((rng() - 0.5) * s),
    ]);
  }
  return out;
}
