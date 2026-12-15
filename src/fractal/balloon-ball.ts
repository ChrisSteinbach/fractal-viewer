/**
 * THE ONE BALLOON SPHERE every renderer inverts through.
 *
 * An echo's shape is its inversion sphere: `I(p) = c + R²(p−c)/|p−c|²`
 * sends a source point near `c` arbitrarily far, so two renderers that
 * disagree about `c` draw different objects from one document. They did.
 * Points, Flame and 3D Solid inverted about the landed cloud's bounding-BOX
 * centre while Surface inverted about the estimator's own ball. On the
 * Sierpinski tetrahedron that was centre (0.37, 0.40, 0) radius 2.09
 * against the origin and 1.77: the box centre lies 0.09 from the set, where
 * the true centre lies 0.44 from it, so at the resting radius one echo
 * reached about 120 units and the other 18.
 *
 * SURFACE'S BALL IS THE CANONICAL ONE ({@link balloonBall} /
 * {@link balloonBall4}). It is the only one with a proof attached (the
 * shell bound divides by it), it is the near-smallest enclosing ball rather
 * than an axis-dependent box reading, and it comes from a fixed-seed probe,
 * so it does not move with the point count or the request's seed.
 *
 * A system Surface refuses has no estimator ball to match.
 * {@link cloudBalloonBall} then applies the SAME rule to the landed cloud
 * (padded fit against padded origin ball in 3D, padded origin ball in 4D),
 * so an edit or a morph that crosses the eligibility line does not jump the
 * echo to another convention's sphere.
 *
 * IN 4D THE BALL IS CENTRED ON THE 4D ORIGIN, and the renderers do not all
 * display that origin at the 3D one: Surface rotates about the origin, the
 * chaos-game renderers about the cloud's centre. Their callers place the
 * sphere at `project4.ts`'s `projectedOrigin4`, so the echo keeps one
 * relation to the object in every renderer.
 */
import { balloonBall, balloonBall4 } from "./balloon-de";
import { depthLiftIsActive } from "./depth-lift";
import {
  analyzeSurfaceSystem,
  buildSurfaceDE,
  fitEnclosingBall,
  PROBE_POINTS,
  RADIUS_PAD,
} from "./surface-de";
import type { SurfaceBall } from "./surface-de";
import { analyzeSurfaceSystem4, buildSurfaceDE4 } from "./surface-de-4d";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
} from "./types";

/** The document half that decides the sphere. */
export interface BalloonBallSystem {
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  schedule: HybridSchedule | null;
  depthLift?: DepthLift | null;
  fourD: boolean;
}

/** The last answer, keyed on the whole system: a colour or point-count
 * regeneration asks again for a sphere that cannot have moved. */
let cached: { key: string; ball: SurfaceBall | null } | null = null;

/**
 * Surface's own balloon ball for a system, or `null` when the system has no
 * surface estimator. A live depth lift moves the plotted set off the one the
 * estimator describes, so it answers `null` too.
 */
export function surfaceBalloonBall(
  system: BalloonBallSystem,
): SurfaceBall | null {
  const { transforms, finalTransform, symmetry, schedule, fourD } = system;
  if (depthLiftIsActive(system.depthLift)) return null;
  const key = JSON.stringify([
    transforms,
    finalTransform,
    symmetry,
    schedule,
    fourD,
  ]);
  if (cached?.key === key) return cached.ball;
  const analysis = fourD
    ? analyzeSurfaceSystem4(transforms, finalTransform, schedule, symmetry)
    : analyzeSurfaceSystem(transforms, finalTransform, schedule, symmetry);
  let ball: SurfaceBall | null = null;
  if (analysis.status !== "ineligible") {
    const options = { schedule, boundsOnly: true };
    ball = fourD
      ? balloonBall4(
          buildSurfaceDE4(transforms, finalTransform, symmetry, options),
        )
      : balloonBall(
          buildSurfaceDE(transforms, finalTransform, symmetry, options),
        );
  }
  cached = { key, ball };
  return ball;
}

/**
 * The same rule read off a landed cloud, for systems with no estimator. The
 * 3D fit reads a probe-sized prefix, which is what the estimator's own build
 * fits; `originRadius` is the exact 4D maximum the generation already has.
 */
export function cloudBalloonBall(
  cloud:
    | { fourD: false; positions: Float32Array; count: number }
    | { fourD: true; originRadius: number; count: number },
): SurfaceBall | null {
  if (cloud.count === 0) return null;
  if (cloud.fourD) {
    return {
      center: [0, 0, 0],
      radius: cloud.originRadius * RADIUS_PAD + 1e-3,
    };
  }
  const probe = cloud.positions.subarray(
    0,
    3 * Math.min(cloud.count, PROBE_POINTS),
  );
  let far = 0;
  for (let i = 0; i < probe.length; i += 3) {
    far = Math.max(far, Math.hypot(probe[i], probe[i + 1], probe[i + 2]));
  }
  const fit = fitEnclosingBall(probe);
  return fit.radius < far
    ? { center: fit.center, radius: fit.radius * RADIUS_PAD + 1e-3 }
    : { center: [0, 0, 0], radius: far * RADIUS_PAD + 1e-3 };
}
