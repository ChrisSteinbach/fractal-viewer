import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  resolveFinalColor,
} from "../chaos/chaos-game-prepare";
import {
  lerpPost,
  lerpChaos,
  lerpEmitter,
  lerpW,
  lerpFinish,
  lerpSurfacePattern,
} from "./morph-fields";
import {
  lerpVec3,
  lerpRotation,
  lerpOptionalVec3,
  lerpOptional,
} from "./morph-lerp";
import { lerpVariations } from "./morph-variations";
import type { Transform } from "../shape/types";

/**
 * A morph's maps: one paired transform field by field, the padding of a
 * shorter side and the final lens. 3D and 4D maps go through the same pair.
 */

/** Lerp one paired transform, field by field, assigning `id` from the pair's
 * position rather than either side's own id (mid-morph ids are
 * display-only — see `morph.ts`'s header). `colorIndexFallback` is the
 * absent-side default for `colorIndex` — passed in rather than
 * derived here, since it depends on the pair's INDEX and the system's map
 * COUNT, neither of which this function knows; see {@link lerpTransforms}
 * and {@link lerpFinalTransform} for the two callers' fallback choices. */
function lerpTransformPair(
  a: Transform,
  b: Transform,
  t: number,
  id: number,
  colorIndexFallback: number,
  colorSpeedFallback: number = DEFAULT_COLOR_SPEED,
): Transform {
  const result: Transform = {
    id,
    position: lerpVec3(a.position, b.position, t),
    rotation: lerpRotation(a.rotation, b.rotation, t),
    scale: lerpVec3(a.scale, b.scale, t),
  };

  const shear = lerpOptionalVec3(a.shear, b.shear, t);
  if (shear !== undefined) result.shear = shear;

  const weight = lerpOptional(a.weight, b.weight, 1, t);
  if (weight !== undefined) result.weight = weight;

  const colorIndex = lerpOptional(
    a.colorIndex,
    b.colorIndex,
    colorIndexFallback,
    t,
  );
  if (colorIndex !== undefined) result.colorIndex = colorIndex;

  const colorSpeed = lerpOptional(
    a.colorSpeed,
    b.colorSpeed,
    colorSpeedFallback,
    t,
  );
  if (colorSpeed !== undefined) result.colorSpeed = colorSpeed;

  // Plot opacity: the raw authored value lerps (its absent side is 1, fully
  // visible), and the renders' flam3 curve maps each frame's value — so a
  // map fades in or out through the same curve an authored value plots on.
  const opacity = lerpOptional(a.opacity, b.opacity, 1, t);
  if (opacity !== undefined) result.opacity = opacity;

  const variations = lerpVariations(a.variations, b.variations, t);
  if (variations !== undefined) result.variations = variations;

  // The per-transform POST-AFFINE: every matrix entry and translation
  // component lerps with the IDENTITY side as the absent side's fallback
  // (the fold lengths' rule — the classic value, never a synthesized zero:
  // a post morphing in from nothing must fade from the IDENTITY map, since
  // that is what absence renders), both-absent stays absent. A post that
  // lerps back to exactly the identity stays — a present-but-identity post
  // renders identically to absent (the engine applies it and the
  // identity-skip is value-exact), and dropping it mid-morph would be a
  // second, undocumented cleanup rule.
  const post = lerpPost(a.post, b.post, t);
  if (post !== undefined) result.post = post;

  const chaos = lerpChaos(a.chaos, b.chaos, t);
  if (chaos !== undefined) result.chaos = chaos;

  const emitter = lerpEmitter(a.emitter, b.emitter, t);
  if (emitter !== undefined) result.emitter = emitter;

  const w = lerpW(a, b, t);
  if (w !== undefined) result.w = w;

  const finish = lerpFinish(a.finish, b.finish, t);
  if (finish !== undefined) result.finish = finish;

  const surfacePattern = lerpSurfacePattern(
    a.surfacePattern,
    b.surfacePattern,
    t,
  );
  if (surfacePattern !== undefined) result.surfacePattern = surfacePattern;

  return result;
}

/** A copy of `t` at resolved weight 0 — the padding a shorter `transforms`
 * side gets for the longer side's surplus maps (see `morph.ts`'s header): same
 * geometry and material metadata (position/rotation/scale/shear/variations/
 * w/finish/surfacePattern unchanged), so
 * {@link lerpTransformPair} lerps it against the genuine `t` bit-exactly,
 * and only the weight animates 0 <-> `t`'s own resolved weight. */
export function phantomTransform(t: Transform): Transform {
  return { ...t, weight: 0 };
}

/** Pair `a`/`b`'s transforms by index, padding the shorter side with
 * {@link phantomTransform} copies of the longer side's surplus maps, and
 * lerp each pair. Each pair's `colorIndex` fallback is
 * `derivedColorIndex(i, length)` — the PAIRED length (after phantom
 * padding), used for BOTH sides of the pair, never either side's own
 * (possibly shorter) `transforms.length`. Two reasons: a
 * {@link phantomTransform} is a copy of the OTHER side's own map, so both
 * sides of a phantom pair must resolve through the SAME fallback or the
 * padding stops lerping "bit-exactly, only the weight animating" — its
 * documented contract; and each side's own count would place a surplus
 * index outside its own `[0, 1]` spread entirely (e.g. index 3 of a 2-map
 * system). This only ever shapes a MID-morph sample — {@link lerpSystem}
 * returns `a`/`b` by reference at the endpoints, so a rendered system's own
 * authored or derived colors are never touched by this choice. */
export function lerpTransforms(
  a: Transform[],
  b: Transform[],
  t: number,
): Transform[] {
  const length = Math.max(a.length, b.length);
  const result: Transform[] = [];
  for (let i = 0; i < length; i++) {
    const left = i < a.length ? a[i] : phantomTransform(b[i]);
    const right = i < b.length ? b[i] : phantomTransform(a[i]);
    result.push(
      lerpTransformPair(left, right, t, i, derivedColorIndex(i, length)),
    );
  }
  return result;
}

/** The identity affine map, used as the missing side's endpoint when only
 * one system carries a final-transform lens (see {@link
 * lerpFinalTransform}). */
export function identityTransform(id: number): Transform {
  return { id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}

/**
 * `finalTransform` for a morph: both null stays null; when only one side has
 * a lens, the other's endpoint is the identity map (carrying the present
 * side's id) so the lens fades in/out through {@link lerpTransformPair}'s
 * ordinary field rules; when both have one, they lerp directly with `b`'s
 * id. The lens's `colorIndex`/`colorSpeed` pair recolors the plotted point
 * (`chaos-game-prepare.ts`'s `resolveFinalColor`), and its absent side resolves to
 * index 0 / speed 0 — not a base map's derived slot and 0.5 — so those are
 * the fallbacks here: a lens morphing in from none fades its recolor in
 * from nothing, and both sides absent stays absent.
 */
export function lerpFinalTransform(
  a: Transform | null,
  b: Transform | null,
  t: number,
): Transform | null {
  const absent = resolveFinalColor(null);
  const colorIndexFallback = absent.index;
  const colorSpeedFallback = absent.speed;
  if (a === null) {
    return b === null
      ? null
      : lerpTransformPair(
          identityTransform(b.id),
          b,
          t,
          b.id,
          colorIndexFallback,
          colorSpeedFallback,
        );
  }
  if (b === null) {
    return lerpTransformPair(
      a,
      identityTransform(a.id),
      t,
      a.id,
      colorIndexFallback,
      colorSpeedFallback,
    );
  }
  return lerpTransformPair(
    a,
    b,
    t,
    b.id,
    colorIndexFallback,
    colorSpeedFallback,
  );
}
