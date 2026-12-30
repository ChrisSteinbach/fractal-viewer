import {
  cloneWPost,
  jitterScaleAxis,
  jitterW,
  jitterFinish,
  jitterSurfacePattern,
} from "./mutate-fields";
import {
  ROTATION_JITTER,
  jitterWithinSpan,
  POSITION_JITTER,
  POSITION_CLAMP,
  SCALE_JITTER_HALF_RANGE,
  SHEAR_JITTER,
  SHEAR_CLAMP,
  POST_JITTER,
  MIN_WEIGHT,
  WEIGHT_JITTER_HALF_RANGE,
  CHAOS_JITTER_HALF_RANGE,
  COLOR_INDEX_JITTER,
  COLOR_INDEX_CLAMP_MIN,
  COLOR_INDEX_CLAMP_MAX,
  COLOR_SPEED_JITTER,
  COLOR_SPEED_CLAMP_MIN,
  COLOR_SPEED_CLAMP_MAX,
} from "./mutate-ranges";
import { jitterVariationEntry } from "./mutate-variations";
import type { MutationNeeds } from "./mutation-needs";
import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { wrapAngle, clamp } from "../shape/vec";

/**
 * What each lockable domain of a seeded child changes on one map, from its own
 * stream, over a deep copy of the parent.
 */

/** Deep-copy every mutable authored field the mutation kernel knows about.
 * Unknown/scalar future fields ride through via the leading spread, and the
 * emitter deliberately retains legacy's immutable-by-contract reference. */
export function cloneTransformForMutation(base: Transform): Transform {
  const result: Transform = {
    ...base,
    position: [...base.position] as Vec3,
    rotation: [...base.rotation] as Vec3,
    scale: [...base.scale] as Vec3,
  };
  if (base.shear !== undefined) result.shear = [...base.shear] as Vec3;
  // The post-affine is cloned DEEP (fresh m/t arrays) but never
  // MATERIALIZED: a jitter arm perturbs a present post below, an absent
  // one stays absent — the folds' rule, so a mutation grid stays a grid of
  // the system you brought it.
  if (base.post !== undefined) {
    result.post = { m: [...base.post.m], t: [...base.post.t] as Vec3 };
  }
  if (base.variations !== undefined) {
    result.variations = base.variations.map((variation) => ({ ...variation }));
  }
  if (base.w !== undefined) {
    result.w = {
      ...base.w,
      ...(base.w.rotation !== undefined
        ? { rotation: { ...base.w.rotation } }
        : {}),
      ...(base.w.shear !== undefined ? { shear: { ...base.w.shear } } : {}),
      ...(base.w.post !== undefined ? { post: cloneWPost(base.w.post) } : {}),
    };
  }
  if (base.chaos !== undefined) result.chaos = [...base.chaos];
  if (base.finish !== undefined) result.finish = { ...base.finish };
  if (base.surfacePattern !== undefined) {
    result.surfacePattern = { ...base.surfacePattern };
  }
  return result;
}

export function mutateSpatialGeometry(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { evenScale }: MutationNeeds,
): void {
  result.rotation = [
    wrapAngle(
      base.rotation[0] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[1] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
    wrapAngle(
      base.rotation[2] +
        uniform(rng, -ROTATION_JITTER * spread, ROTATION_JITTER * spread),
    ),
  ];
  result.position = [
    jitterWithinSpan(
      rng,
      base.position[0],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[1],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
    jitterWithinSpan(
      rng,
      base.position[2],
      POSITION_JITTER * spread,
      POSITION_CLAMP,
    ),
  ];
  result.scale = [
    jitterScaleAxis(rng, base.scale[0], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[1], SCALE_JITTER_HALF_RANGE, spread),
    jitterScaleAxis(rng, base.scale[2], SCALE_JITTER_HALF_RANGE, spread),
  ];
  if (evenScale) {
    // A W scale of its own cannot follow, being another domain's: then the
    // whole map keeps its size.
    const all = base.w?.scale === undefined && base.scale[0] !== 0;
    const factor = all ? result.scale[0] / base.scale[0] : 1;
    result.scale = base.scale.map((v) => v * factor) as Vec3;
    return;
  }
  if (base.shear !== undefined) {
    result.shear = [
      jitterWithinSpan(rng, base.shear[0], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[1], SHEAR_JITTER * spread, SHEAR_CLAMP),
      jitterWithinSpan(rng, base.shear[2], SHEAR_JITTER * spread, SHEAR_CLAMP),
    ];
  }
}

export function mutateNonlinearVariations(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { strength }: MutationNeeds,
): void {
  if (base.variations !== undefined) {
    result.variations = base.variations.map((variation) => {
      const entry = jitterVariationEntry(rng, variation, spread);
      return strength ? { ...entry, weight: variation.weight } : entry;
    });
  }
}

export function mutateFourDExtension(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
  { evenScale }: MutationNeeds,
): void {
  if (base.w === undefined) return;
  result.w = jitterW(rng, base.w, spread);
  if (evenScale) {
    if (base.w.scale !== undefined) result.w.scale = base.w.scale;
    if (base.w.shear !== undefined) result.w.shear = { ...base.w.shear };
  }
}

/**
 * The post-affine's jitter arm — PRESENT-ONLY (the fold lengths' verdict,
 * one feature over): materializing one on an unauthored map would move a system the user
 * never parameterized, and a mutation grid must stay a grid of the system
 * you brought it. A present post's matrix entries and translation
 * components each take a small additive nudge (±`POST_JITTER` scaled), no
 * clamps — the domain is all of R³×ᵀ and an expansive jitter outcome is
 * the user's retry, not the engine's refusal.
 */
export function mutatePost(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  if (base.post !== undefined) {
    result.post = {
      m: base.post.m.map(
        (v) => v + uniform(rng, -POST_JITTER * spread, POST_JITTER * spread),
      ),
      t: base.post.t.map(
        (v) => v + uniform(rng, -POST_JITTER * spread, POST_JITTER * spread),
      ) as Vec3,
    };
  }
}

export function mutateMapSelectionXaos(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  // Version 1 repairs legacy's accidental sparse-weight materialization:
  // absent means the authored default and remains absent.
  if (base.weight !== undefined) {
    result.weight = Math.max(
      MIN_WEIGHT,
      base.weight *
        uniform(
          rng,
          1 - WEIGHT_JITTER_HALF_RANGE * spread,
          1 + WEIGHT_JITTER_HALF_RANGE * spread,
        ),
    );
  }
  if (base.chaos !== undefined) {
    result.chaos = base.chaos.map((entry) =>
      Math.max(
        0,
        entry *
          uniform(
            rng,
            1 - CHAOS_JITTER_HALF_RANGE * spread,
            1 + CHAOS_JITTER_HALF_RANGE * spread,
          ),
      ),
    );
  }
}

export function mutateAppearance(
  result: Transform,
  base: Transform,
  rng: Rng,
  spread: number,
): void {
  if (base.colorIndex !== undefined) {
    result.colorIndex = clamp(
      base.colorIndex +
        uniform(rng, -COLOR_INDEX_JITTER * spread, COLOR_INDEX_JITTER * spread),
      COLOR_INDEX_CLAMP_MIN,
      COLOR_INDEX_CLAMP_MAX,
    );
  }
  if (base.colorSpeed !== undefined) {
    result.colorSpeed = clamp(
      base.colorSpeed +
        uniform(rng, -COLOR_SPEED_JITTER * spread, COLOR_SPEED_JITTER * spread),
      COLOR_SPEED_CLAMP_MIN,
      COLOR_SPEED_CLAMP_MAX,
    );
  }
  if (base.finish !== undefined) {
    result.finish = jitterFinish(rng, base.finish, spread);
  }
  if (base.surfacePattern !== undefined) {
    result.surfacePattern = jitterSurfacePattern(
      rng,
      base.surfacePattern,
      spread,
    );
  }
}
