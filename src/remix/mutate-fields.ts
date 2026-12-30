import {
  clampFromSource,
  SCALE_CLAMP_MIN,
  SCALE_CLAMP_MAX,
  W_SCALE_JITTER_HALF_RANGE,
  W_SCALE_CLAMP_MIN,
  W_SCALE_CLAMP_MAX,
  W_ROTATION_JITTER,
  jitterWithinSpan,
  W_SHEAR_JITTER,
  W_SHEAR_CLAMP,
  W_POSITION_JITTER,
  W_POSITION_CLAMP,
  FINISH_SPECULAR_JITTER_HALF_RANGE,
  FINISH_SPECULAR_CLAMP_MIN,
  FINISH_SPECULAR_CLAMP_MAX,
  FINISH_SHININESS_JITTER_HALF_RANGE,
  FINISH_SHININESS_CLAMP_MIN,
  FINISH_SHININESS_CLAMP_MAX,
  FINISH_UNIT_JITTER,
  FINISH_UNIT_CLAMP_MIN,
  FINISH_UNIT_CLAMP_MAX,
  SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE,
  SURFACE_PATTERN_STRENGTH_JITTER,
} from "./mutate-ranges";
import { uniform } from "../shape/rng";
import type { Rng } from "../shape/rng";
import {
  SURFACE_PATTERN_SCALE_MIN,
  SURFACE_PATTERN_SCALE_MAX,
} from "../look/surface-pattern";
import type {
  WExtension,
  WPostExtension,
  SurfaceFinish,
  SurfacePattern,
} from "../shape/types";
import { wrapAngle, clamp } from "../shape/vec";

/**
 * The per-field jitter rules of a map: scale axes, the w block, the surface
 * finish and pattern. Present fields move; absent ones stay absent.
 */

/** Jitter one scale axis: multiply the MAGNITUDE by a `U(1 ± halfRange)`
 * factor, clamp the magnitude, then reapply the original sign — a negative
 * axis is a mirror (`random-system.ts`'s `randomReflection`), and a mutation
 * must never flip or erase that handedness. */
export function jitterScaleAxis(
  rng: Rng,
  value: number,
  halfRange: number,
  spread: number,
): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(rng, 1 - halfRange * spread, 1 + halfRange * spread),
    Math.abs(value),
    SCALE_CLAMP_MIN,
    SCALE_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/** {@link jitterScaleAxis}'s `w.scale` twin: same sign-preserving magnitude
 * jitter, clamped to the Scale W slider's own span instead. */
function jitterWScale(rng: Rng, value: number, spread: number): number {
  const magnitude = clampFromSource(
    Math.abs(value) *
      uniform(
        rng,
        1 - W_SCALE_JITTER_HALF_RANGE * spread,
        1 + W_SCALE_JITTER_HALF_RANGE * spread,
      ),
    Math.abs(value),
    W_SCALE_CLAMP_MIN,
    W_SCALE_CLAMP_MAX,
  );
  return value < 0 ? -magnitude : magnitude;
}

/** Jitter a present `w.rotation`/`w.shear` sub-object: only the fields
 * actually present on `base` are touched, so a one-plane block stays
 * one-plane. `jitter` supplies the per-component rule — rotation's
 * wrap-through-π behavior ({@link jitterWRotationComponent}) vs. shear's
 * plain symmetric clamp ({@link jitterWShearComponent}). */
function jitterWPlanes(
  rng: Rng,
  base: { xw?: number; yw?: number; zw?: number },
  spread: number,
  jitter: (rng: Rng, value: number, spread: number) => number,
): { xw?: number; yw?: number; zw?: number } {
  const result: { xw?: number; yw?: number; zw?: number } = {};
  if (base.xw !== undefined) result.xw = jitter(rng, base.xw, spread);
  if (base.yw !== undefined) result.yw = jitter(rng, base.yw, spread);
  if (base.zw !== undefined) result.zw = jitter(rng, base.zw, spread);
  return result;
}

function jitterWRotationComponent(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return wrapAngle(
    value +
      uniform(rng, -W_ROTATION_JITTER * spread, W_ROTATION_JITTER * spread),
  );
}

function jitterWShearComponent(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return jitterWithinSpan(rng, value, W_SHEAR_JITTER * spread, W_SHEAR_CLAMP);
}

/** Jitter a present `w` extension: only its present subfields move (absent
 * stays absent — a flat map's `w` stays absent entirely, see
 * {@link jitterTransform}), each per the field-specific rules documented on
 * `mutate-ranges.ts`'s `W_*` constants. */
export function jitterW(
  rng: Rng,
  base: WExtension,
  spread: number,
): WExtension {
  const w: WExtension = {};
  if (base.position !== undefined) {
    w.position = jitterWithinSpan(
      rng,
      base.position,
      W_POSITION_JITTER * spread,
      W_POSITION_CLAMP,
    );
  }
  if (base.rotation) {
    w.rotation = jitterWPlanes(
      rng,
      base.rotation,
      spread,
      jitterWRotationComponent,
    );
  }
  if (base.scale !== undefined) {
    w.scale = jitterWScale(rng, base.scale, spread);
  }
  if (base.shear) {
    w.shear = jitterWPlanes(rng, base.shear, spread, jitterWShearComponent);
  }
  // The post's w-plane block rides VERBATIM (deep-cloned, never jittered,
  // never materialized): it draws nothing from `rng`, so every existing
  // mutation stream is unchanged, and a grid keeps the post you brought.
  if (base.post !== undefined) w.post = cloneWPost(base.post);
  return w;
}

/** Deep clone of a post's w-plane block (`WExtension.post`). */
export function cloneWPost(p: WPostExtension): WPostExtension {
  return {
    ...p,
    ...(p.rotation !== undefined ? { rotation: { ...p.rotation } } : {}),
    ...(p.shear !== undefined ? { shear: { ...p.shear } } : {}),
  };
}

/** Jitter a present `finish.specular`: multiplicative like a fold radius
 * ({@link jitterFoldRadius}) — a positive magnitude, no sign game needed —
 * clamped into [{@link FINISH_SPECULAR_CLAMP_MIN},
 * {@link FINISH_SPECULAR_CLAMP_MAX}]. */
function jitterFinishSpecular(rng: Rng, value: number, spread: number): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FINISH_SPECULAR_JITTER_HALF_RANGE * spread,
        1 + FINISH_SPECULAR_JITTER_HALF_RANGE * spread,
      ),
    value,
    FINISH_SPECULAR_CLAMP_MIN,
    FINISH_SPECULAR_CLAMP_MAX,
  );
}

/** Jitter a present `finish.shininess`: the identical multiplicative shape
 * as {@link jitterFinishSpecular}, clamped into
 * [{@link FINISH_SHININESS_CLAMP_MIN}, {@link FINISH_SHININESS_CLAMP_MAX}]. */
function jitterFinishShininess(
  rng: Rng,
  value: number,
  spread: number,
): number {
  return clampFromSource(
    value *
      uniform(
        rng,
        1 - FINISH_SHININESS_JITTER_HALF_RANGE * spread,
        1 + FINISH_SHININESS_JITTER_HALF_RANGE * spread,
      ),
    value,
    FINISH_SHININESS_CLAMP_MIN,
    FINISH_SHININESS_CLAMP_MAX,
  );
}

/** Jitter a present `finish.metalness`/`reflect`/`transmit`: additive,
 * matching {@link jitterWShearComponent}'s shape — a `[0, 1]`-authored blend
 * control, not a free strength (the same reasoning
 * {@link COLOR_INDEX_JITTER} documents). */
function jitterFinishUnit(rng: Rng, value: number, spread: number): number {
  return clamp(
    value +
      uniform(rng, -FINISH_UNIT_JITTER * spread, FINISH_UNIT_JITTER * spread),
    FINISH_UNIT_CLAMP_MIN,
    FINISH_UNIT_CLAMP_MAX,
  );
}

/** Jitter a present `finish`: only its present fields move (absent stays
 * absent — a finish with only `metalness` authored stays a metalness-only
 * object, never gains the other four), each per the field-specific rules
 * documented on `mutate-ranges.ts`'s `FINISH_*` constants. Mirrors
 * {@link jitterW}'s "only present subfields move" shape, one field family
 * over, on {@link jitterVariationEntry}'s COPY-rather-than-rebuild
 * discipline: `finish` is spread first so a future lighting field this
 * function has no rule for rides through untouched instead of silently
 * vanishing. Patterned albedo remains the separate `surfacePattern` sibling. */
export function jitterFinish(
  rng: Rng,
  base: SurfaceFinish,
  spread: number,
): SurfaceFinish {
  const finish: SurfaceFinish = { ...base };
  if (base.specular !== undefined) {
    finish.specular = jitterFinishSpecular(rng, base.specular, spread);
  }
  if (base.shininess !== undefined) {
    finish.shininess = jitterFinishShininess(rng, base.shininess, spread);
  }
  if (base.metalness !== undefined) {
    finish.metalness = jitterFinishUnit(rng, base.metalness, spread);
  }
  if (base.reflect !== undefined) {
    finish.reflect = jitterFinishUnit(rng, base.reflect, spread);
  }
  if (base.transmit !== undefined) {
    finish.transmit = jitterFinishUnit(rng, base.transmit, spread);
  }
  if (base.reflectionTint !== undefined) {
    finish.reflectionTint = jitterFinishUnit(rng, base.reflectionTint, spread);
  }
  return finish;
}

/** Copy a present pattern and perturb only authored numeric leaves. */
export function jitterSurfacePattern(
  rng: Rng,
  base: SurfacePattern,
  spread: number,
): SurfacePattern {
  const pattern: SurfacePattern = { ...base };
  if (base.scale !== undefined) {
    pattern.scale = clamp(
      base.scale *
        uniform(
          rng,
          1 - SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE * spread,
          1 + SURFACE_PATTERN_SCALE_JITTER_HALF_RANGE * spread,
        ),
      SURFACE_PATTERN_SCALE_MIN,
      SURFACE_PATTERN_SCALE_MAX,
    );
  }
  if (base.strength !== undefined) {
    pattern.strength = clamp(
      base.strength +
        uniform(
          rng,
          -SURFACE_PATTERN_STRENGTH_JITTER * spread,
          SURFACE_PATTERN_STRENGTH_JITTER * spread,
        ),
      0,
      1,
    );
  }
  return pattern;
}
