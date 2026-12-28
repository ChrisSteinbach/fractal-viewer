/**
 * Which Solid program a set of features compiles: the one authority over the
 * variant matrix, its refusals and its cache. Every builder is in a
 * `voxel-shader-*` module; the material and its uniforms are voxel-material.ts.
 *
 * Environment light and the studio floor are explicit program features. At
 * their compatibility-safe defaults (environment off, floor absent), this
 * module returns the literal pre-feature shader source for every
 * balloon/hierarchy arm.
 */
import { VOXEL_FRAGMENT } from "./voxel-shader-base";
import { buildVoxelBalloonFragment } from "./voxel-shader-balloon";
import { buildVoxelAcceleratedFragment } from "./voxel-shader-hierarchy";
import {
  tilingSourceKey,
  buildVoxelTilingGeometry,
} from "./voxel-shader-tiling";
import { buildVoxelPresentationFragment } from "./voxel-shader-floor";
import { isResolvedLatticeTiling } from "../fractal/tiling";
import type { ResolvedTiling } from "../fractal/tiling";

const VOXEL_BALLOON_FRAGMENT = buildVoxelBalloonFragment();
const VOXEL_ACCELERATED_FRAGMENT = buildVoxelAcceleratedFragment(
  VOXEL_FRAGMENT,
  false,
);
const VOXEL_BALLOON_ACCELERATED_FRAGMENT = buildVoxelAcceleratedFragment(
  VOXEL_BALLOON_FRAGMENT,
  true,
);

const VOXEL_PRESENTATION_FRAGMENTS = new Map<string, string>();

/**
 * Resolve a Solid shader from four orthogonal booleans plus an optional
 * resolved tiling block. The presentation cache is bounded to the small
 * feature matrix (and Balloon refuses Floor), while the environment strength
 * and every floor scalar remain uniforms. With both presentation booleans
 * false and no tiling, the exact historical source object is returned for
 * all balloon/hierarchy arms.
 *
 * A tiling block selects the query-space arm family. Finite reflection tiling
 * composes beneath Balloon; the infinite lattice has no enclosing ball and
 * refuses it. The max-density hierarchy is suspended
 * while tiled (a straight visible ray maps to reflected source segments, so
 * the hierarchy's node skip is not valid across them) — both throw rather
 * than silently drawing a different object.
 */
export function voxelFragmentFor(
  balloon: boolean,
  accelerated = false,
  environment = false,
  floor = false,
  tiling: ResolvedTiling | null = null,
): string {
  if (tiling) {
    if (balloon && isResolvedLatticeTiling(tiling)) {
      throw new RangeError(
        "Voxel infinite lattice tiling cannot compose with balloon: the repeated set has no finite enclosing ball",
      );
    }
    if (accelerated) {
      throw new RangeError(
        "Voxel tiling suspends the max-density hierarchy: a straight visible ray maps to reflected source segments, so the node skip is not valid across them",
      );
    }
    const effectiveFloor = floor && !balloon;
    const key = `t${tilingSourceKey(tiling)}:${balloon ? "b" : "p"}${environment ? "e" : "n"}${effectiveFloor ? "f" : "n"}`;
    const cached = VOXEL_PRESENTATION_FRAGMENTS.get(key);
    if (cached) return cached;
    let resolved = buildVoxelTilingGeometry(
      balloon ? VOXEL_BALLOON_FRAGMENT : VOXEL_FRAGMENT,
      tiling,
      balloon,
    );
    resolved = buildVoxelPresentationFragment(
      resolved,
      balloon,
      environment,
      effectiveFloor,
      tiling,
    );
    VOXEL_PRESENTATION_FRAGMENTS.set(key, resolved);
    return resolved;
  }
  const base = accelerated
    ? balloon
      ? VOXEL_BALLOON_ACCELERATED_FRAGMENT
      : VOXEL_ACCELERATED_FRAGMENT
    : balloon
      ? VOXEL_BALLOON_FRAGMENT
      : VOXEL_FRAGMENT;
  const effectiveFloor = floor && !balloon;
  if (!environment && !effectiveFloor) return base;
  const key = `${balloon ? "b" : "p"}${accelerated ? "a" : "u"}${environment ? "e" : "n"}${effectiveFloor ? "f" : "n"}`;
  const cached = VOXEL_PRESENTATION_FRAGMENTS.get(key);
  if (cached) return cached;
  const resolved = buildVoxelPresentationFragment(
    base,
    balloon,
    environment,
    effectiveFloor,
  );
  VOXEL_PRESENTATION_FRAGMENTS.set(key, resolved);
  return resolved;
}
