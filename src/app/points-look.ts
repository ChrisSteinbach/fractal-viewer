/**
 * How Points draws a cloud, in numbers: what the live view (`scene.ts`) and a
 * small picture made without it (`points-picture.ts`) have to agree on.
 */
import { BALLOON_FAR_CAP_RHO, BALLOON_RHO_MARGIN } from "../fractal/balloon-de";
import type { SurfaceBall } from "../fractal/surface-de";
import type { Vec3 } from "../fractal/types";

// Authored base point size per render style, in world units. The UI scales all
// of them by a single multiplier (the Size slider) so each style keeps its own
// relative tuning as the user dials the cloud up or down.
export const BASE_POINT_SIZE = 0.02; // depthFade + aerial
export const DISC_POINT_SIZE = 0.025; // edl
export const GLOW_POINT_SIZE = 0.042; // glow
export const DOF_POINT_SIZE = 0.024; // dof

/** Glow's additive blend, per point. */
export const GLOW_BASE_OPACITY = 0.28;

/** The 4D projection's per-point additive contribution. It is pitched like
 * {@link GLOW_BASE_OPACITY} but far lower: the projected sheets of a 4D
 * attractor stack tens-to-hundreds of points per pixel, and the palette only
 * reads while the sum stays below saturation — density then shows up as
 * brightness, exactly like the flame's log-density display. */
export const FOUR_D_BASE_INTENSITY = 0.055;

/** The soft w-slice's Gaussian sigma, in signed normalized-w units (the slice
 * slider spans [-1, 1]). The 4D flame and solid renders get this same width,
 * so their CPU slice windows match the shader's exactly. */
export const FOUR_D_SLICE_WIDTH = 0.12;

/** Depth of field: how fast a point spreads away from the focus, and how far
 * at most, in multiples of its own size. */
export const DOF_APERTURE = 3.5;
export const DOF_MAX_BLUR = 14;

/** Eye-dome lighting: how strongly a pixel darkens by how far its neighbours
 * sit in front of it, from how many pixels away, and its two limits. */
export const EDL = { strength: 55, radius: 1.5, cap: 0.16, floor: 0.32 };

/** Glow's bloom (`UnrealBloomPass`): only spots brighter than `threshold`
 * bleed into their surroundings. A lower threshold lets the cloud's denser
 * veins catch light; the modest strength and radius keep the blur from
 * flooding the frame with grey haze. */
export const BLOOM = { strength: 0.55, radius: 0.4, threshold: 0.58 };

// The balloon echo's own fixed point size and color-dim multiplier —
// deliberately NOT wired into the Size slider, so the echo reads as a
// distinct, dimmer backdrop cloud regardless of it. The dim is this
// additive-points arm's own baseline — an additive cloud drawn at full source
// brightness blows out against the main cloud — not a user knob. The authored
// knob is the tint pair, which reaches brightness through a black tint:
// mix(base, black, s) equals base * (1 - s).
export const BALLOON_ECHO_POINT_SIZE = 0.016;
export const BALLOON_ECHO_DIM = 0.5;

const FOG_MARGIN = 1.2;

/** Where depth fog starts and ends for a camera at `distance` from a cloud of
 * `radius`. A larger `density` packs both ends closer together. A smaller one
 * only pushes the far end out, thinning the fog toward nothing: a near end that
 * went back as well would just clear more room behind the camera. At 0 the far
 * end is practically out of reach. */
export function fogBand(
  distance: number,
  radius: number,
  density = 1,
): { near: number; far: number } {
  const near = Math.max(
    0.1,
    distance - (radius * FOG_MARGIN) / Math.max(density, 1),
  );
  const far =
    density > 0
      ? distance + (radius * FOG_MARGIN) / density
      : distance + radius * FOG_MARGIN * 1.0e6;
  return far - near < 0.5
    ? { near: distance - 0.5, far: distance + 0.5 }
    : { near, far };
}

/** What points fade into: the backdrop's `mean`, as that is what is behind
 * them, with the authored tint on top. */
export const pointsFogColor = (
  mean: Readonly<Vec3>,
  tint: Vec3,
  strength: number,
): Vec3 => mean.map((c, i) => c + (tint[i] - c) * strength) as Vec3;

/** The balloon echo's shape: it inverts through `ball`, `R` out. */
export interface BalloonEcho {
  center: Vec3;
  R: number;
  /** What the echo's own palette divides the source radius by. */
  rho: number;
  /** Least squared distance from the centre that is inverted. */
  floor2: number;
  fadeStart: number;
  fadeEnd: number;
}

export function balloonEcho(
  ball: SurfaceBall,
  radiusMultiplier: number,
  fogDensity: number,
): BalloonEcho {
  // The vertex shader runs in float32, unlike the CPU DE oracle's float64
  // (fractal/balloon-de.ts's BALLOON_CENTER_FLOOR, 1e-12): a point landing
  // near the true center accumulates float32 rounding noise in `dot(d, d)`
  // well above `(1e-12 * rho)²`, which would swamp that floor and let a
  // near-center point invert to an enormous (or NaN-adjacent) position.
  // 1e-6 — its square is `1e-12 * rho²` — sits safely above that noise at
  // typical scene scales while staying visually indistinguishable from
  // the true center.
  const floor = 1e-6 * ball.radius;
  // BALLOON_FAR_CAP_RHO is the DE march's horizon too, so the echo dissolves
  // against the same one. The Fog control stretches this fade, so "thin fog"
  // reads consistently between the explorer's depth fog and the balloon.
  // Bounded at density 0.15 (~6.7x stretch) rather than following it all the
  // way to 0: the fade also bounds the sphere inversion's run to infinity, so
  // it must never fully disable no matter how thin the fog reads.
  const fadeEnd =
    (BALLOON_FAR_CAP_RHO * ball.radius) / Math.max(fogDensity, 0.15);
  return {
    center: ball.center,
    R: radiusMultiplier * ball.radius,
    rho: ball.radius * BALLOON_RHO_MARGIN,
    floor2: floor * floor,
    fadeStart: 0.45 * fadeEnd,
    fadeEnd,
  };
}
