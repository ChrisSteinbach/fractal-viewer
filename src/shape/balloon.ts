/**
 * THE BALLOON: the sphere in which a scene is mirrored. At rest the scene stands
 * inside a cave whose walls are itself, inside out: `I(p) = c + R²(p−c)/|p−c|²`
 * for a sphere of radius `R` about `c`.
 *
 * Every renderer draws the echo through this one sphere, in 3D and 4D. Which ball
 * of a scene it is measured by is told by `balloon-ball.ts`, and how far a point is
 * from the echo by `balloon-de.ts`.
 *
 * BALLOON PALETTE COORDINATE. Every renderer samples an independently
 * selected balloon gradient at one renderer-neutral coordinate:
 *
 *     t = clamp(|source - c| / rho, 0, 1)
 *
 * `source` is the exact pre-inversion point whose image is being drawn:
 * the projected source point in Points and Flame, the inverted voxel query in
 * Solid, and the shell argmin's inverted query (`BalloonDistance.shell`'s
 * source) in Surface. Thus one source sample keeps one colour through the
 * inversion, the coordinate is independent of the balloon radius `R`, and
 * Points/Flame/Solid/Surface do not silently borrow four unrelated main-render
 * colour modes. The margined
 * `rho`, rather than raw ball radius, is deliberate: it is the one bound all
 * balloon paths already carry and keeps certified source samples inside the
 * gradient up to measured ball-fit slack. {@link balloonPaletteCoordinate}
 * is the CPU definition; GLSL/WGSL spell the same formula where moving the
 * coordinate itself would cost more than recomputing it. Palette lookup
 * replaces only the balloon term's base colour, then the existing balloon
 * tint mix runs, followed by each renderer's existing intensity,
 * accumulation, pattern, lighting, and fog operations.
 *
 * THE MARGIN. {@link BALLOON_RHO_MARGIN} multiplies
 * the raw radius before it becomes the bound's divisor: the shell bound
 * DIVIDES by `rho`, so a `rho` that under-covers the true set inflates
 * the bound into genuine overshoot. The ball's own radius is
 * `probe.maxR · 1.05 + 1e-3` over an 8192-point probe
 * (`surface-de-state.ts`'s `RADIUS_PAD`). Measured at 37x that probe density,
 * the farthest sample lay at 0.952 to 0.962 of that radius (0
 * conservativeness violations in 6 systems x 3 R regimes x 2 estimators x 950
 * off-set queries at margin 1), so the pad already holds with ~4% headroom —
 * but density independence is MEASURED, not proven, and the margin buys
 * insurance at a known price: every shell value loosens by exactly the margin
 * factor. 1.02 keeps the certified divisor >= 1.06x the densest measured
 * extent while costing 2% shell tightness.
 */
import type { Ball } from "./types";
import type { Vec3 } from "./vec";

/** Provenance margin multiplied onto the DE ball's radius before it
 * becomes the shell bound's divisor `rho` (module doc: measured ~4%
 * headroom at 37x probe density; 2% margin = 2% shell looseness). */
export const BALLOON_RHO_MARGIN = 1.02;

/** Balloon-mode far cap, in units of `rho`: rays march to
 * `|cam − c| + BALLOON_FAR_CAP_RHO · rho`, then fall through to the
 * existing background modes. The spike's march section used exactly this
 * cap with zero step-budget cap-outs. */
export const BALLOON_FAR_CAP_RHO = 10;

/** `|p − c|` floor factor (of `rho`): a query exactly at `c` maps far
 * away instead of to NaN, and the shell scale never divides by zero. */
export const BALLOON_CENTER_FLOOR = 1e-12;

/** The inversion balloon: `center`/`rho` anchor the certified bound
 * (`rho` MARGINED — the divisor), `R` is the balloon radius in world
 * units. Build via {@link buildBalloonFromBall}, so that the margin stays one
 * definition; `balloon-ball.ts` chooses the ball. */
export interface Balloon {
  center: Vec3;
  rho: number;
  R: number;
}

/**
 * Renderer-neutral balloon gradient coordinate (module doc): normalized
 * pre-inversion source radius about the balloon's certified, margined ball.
 * Clamping is part of the render contract: a probe-fit source may sit in the
 * small raw-ball slack that `rho` covers.
 */
export function balloonPaletteCoordinate(b: Balloon, source: Vec3): number {
  const dx = source[0] - b.center[0];
  const dy = source[1] - b.center[1];
  const dz = source[2] - b.center[2];
  return Math.min(1, Math.hypot(dx, dy, dz) / b.rho);
}

/**
 * Build a balloon from an already-chosen RAW enclosing ball. This is the
 * one `rMult`/rho-margin convention: `balloon-ball.ts`'s `buildBalloon` and
 * `buildBalloon4` use it for a prepared system, and Points, Flame and Solid
 * for the ball they are handed.
 */
export function buildBalloonFromBall(ball: Ball, rMult: number): Balloon {
  return {
    center: [ball.center[0], ball.center[1], ball.center[2]],
    rho: ball.radius * BALLOON_RHO_MARGIN,
    R: rMult * ball.radius,
  };
}

/** What both Surface tracers march an echo with: {@link buildBalloonFromBall}
 * and how far out a ray is followed ({@link BALLOON_FAR_CAP_RHO}). */
export function balloonMarch(
  ball: Ball,
  rMult: number,
): Balloon & { far: number } {
  return {
    ...buildBalloonFromBall(ball, rMult),
    far: BALLOON_FAR_CAP_RHO * ball.radius,
  };
}

/** `I(p) = c + R²(p−c)/|p−c|²`, `|p−c|²` floored so a query at `c` maps
 * far away instead of to NaN. Self-inverse away from the floor. `out` is an
 * optional caller-owned tuple for allocation-free hot loops; omitted, the
 * long-standing return-a-fresh-tuple behavior is unchanged. */
export function invertBalloon(
  b: Balloon,
  p: Vec3,
  out: Vec3 = [0, 0, 0],
): Vec3 {
  const dx = p[0] - b.center[0];
  const dy = p[1] - b.center[1];
  const dz = p[2] - b.center[2];
  const floor = BALLOON_CENTER_FLOOR * b.rho;
  const r2 = Math.max(dx * dx + dy * dy + dz * dz, floor * floor);
  const s = (b.R * b.R) / r2;
  out[0] = b.center[0] + s * dx;
  out[1] = b.center[1] + s * dy;
  out[2] = b.center[2] + s * dz;
  return out;
}
