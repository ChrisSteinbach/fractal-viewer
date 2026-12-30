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
import { buildBalloonFromBall } from "../shape/balloon";
import type { Balloon } from "../shape/balloon";
import { depthLiftIsActive } from "../shape/depth-lift";
import { fitEnclosingBall } from "./surface-de-bounds";
import { analyzeSurfaceSystem, prepareSurface } from "./surface-de-prepare";
import {
  analyzeSurfaceSystem4,
  prepareSurface4,
} from "./surface-de-prepare-4d";
import { PROBE_POINTS, RADIUS_PAD } from "./surface-de-state";
import type { SurfaceDE } from "./surface-de-state";
import type { SurfaceDE4 } from "./surface-de-state-4d";
import type {
  Ball,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
} from "../shape/types";

/** What of a system decides its ball. */
type Bounded = Pick<
  SurfaceDE,
  | "final"
  | "foldFinal"
  | "boundCenter"
  | "boundingRadius"
  | "visibleBoundingRadius"
>;
type Bounded4 = Pick<SurfaceDE4, "visibleBoundingRadius">;

/** The ball the echo's estimate certifies against, RAW (unmargined): lens
 * systems (either final shape) descend to the VISIBLE set, which is also what
 * the chaos game plots, so their ball is the analytic origin-centered visible
 * bound; plain systems use the probe fit. Exposed raw so the UI can normalize
 * `R` against the same radius everywhere; the margin is applied once, in
 * {@link buildBalloonFromBall}. */
export function balloonBall(de: Bounded): Ball {
  if (de.final !== null || de.foldFinal !== null) {
    return { center: [0, 0, 0], radius: de.visibleBoundingRadius };
  }
  return { center: de.boundCenter, radius: de.boundingRadius };
}

/** {@link balloonBall}'s 4D twin — the origin and the FULL 4D visible
 * radius, PROJECTED to the marched 3D space (`balloon-de.ts`'s 4D section
 * gives the reasons for both choices). The final-transform fork 3D makes is
 * absent because the answer is the same either way here: 4D's ball is
 * origin-anchored with or without a lens, and `visibleBoundingRadius` already
 * equals `boundingRadius` when there is no final. */
export function balloonBall4(de: Bounded4): Ball {
  return { center: [0, 0, 0], radius: de.visibleBoundingRadius };
}

/**
 * The ball a Surface block leg encloses this frame with: the build's
 * {@link SurfaceDE.enclosure} when the balloon encloses the raw attractor
 * (no final lens) and the build certified one, else {@link balloonBall}.
 * A lens system's ball is its origin-centred visible bound, and a leg
 * between lens systems places about the origin, so that ball is already
 * exact about the leg's centre.
 */
export function balloonEnclosure(
  de: Bounded & Pick<SurfaceDE, "enclosure">,
): Ball {
  if (de.final === null && de.foldFinal === null && de.enclosure) {
    return de.enclosure;
  }
  return balloonBall(de);
}

/** Build the balloon for a system at normalized radius `rMult` (multiples of
 * the RAW ball radius, so `rMult = 1` touches the attractor's certified
 * extent: 0.35 is early in the inflation, 0.9 the middle, 1.6 the rest). */
export function buildBalloon(de: Bounded, rMult: number): Balloon {
  return buildBalloonFromBall(balloonBall(de), rMult);
}

/** {@link buildBalloon}'s 4D twin — same margin, same `rMult`
 * normalization, over {@link balloonBall4}. */
export function buildBalloon4(de: Bounded4, rMult: number): Balloon {
  return buildBalloonFromBall(balloonBall4(de), rMult);
}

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
let cached: { key: string; ball: Ball | null } | null = null;

/**
 * Surface's own balloon ball for a system, or `null` when the system has no
 * surface estimator. A live depth lift moves the plotted set off the one the
 * estimator describes, so it answers `null` too.
 */
export function surfaceBalloonBall(system: BalloonBallSystem): Ball | null {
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
  let ball: Ball | null = null;
  if (analysis.status !== "ineligible") {
    const options = { schedule };
    ball = fourD
      ? balloonBall4(
          prepareSurface4(transforms, finalTransform, symmetry, options),
        )
      : balloonBall(
          prepareSurface(transforms, finalTransform, symmetry, options),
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
): Ball | null {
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
