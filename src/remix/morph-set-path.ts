import { composeAffine } from "../shape/affine";
import { composeAffine4, toTransform4, systemIsFlat } from "../shape/affine4";
import type { MorphSystem } from "./morph";
import { phantomTransform, identityTransform } from "./morph-maps";
import { transformFadesAtRoot } from "../look/surface-opacity";
import type { Transform, Variation } from "../shape/types";
import { isActiveVariation } from "../shape/variation-families";
import {
  isFoldVariationType,
  resolveFoldRadii,
} from "../shape/variation-folds";

/**
 * The set path: the second morph policy, for a renderer that draws every
 * active map's whole image (Surface). It builds on `morph.ts`, so it is
 * imported by its own name.
 */

/**
 * A bound on each leg end's attractor in its maps' own space (3D, or 4D for
 * a lifted system): every attractor point lies within `from` (`to`) of the
 * ORIGIN. Origin-centred on purpose: a kaleidoscope copy rotates the point
 * before or after its map, and only a ball about the origin bounds every
 * copy's input at once.
 */
export interface SetPathBounds {
  from: number;
  to: number;
}

/** How far past a map's image the neutral box wall sits. Strictly beyond
 * it, so the fold is the identity on every point the map produces. */
export const SET_PATH_NEUTRAL_MARGIN = 1.01;

/**
 * A leg's set-admissible ends: the departure's and the arrival's SETS,
 * rewritten so that `lerpSystem(from, to, t)` draws a path a set renderer
 * can follow without a pop. `from` draws exactly the set `a` draws, and
 * `to` exactly the set `b` draws; only their parametrization differs.
 */
export interface SetAdmissibleEnds {
  from: MorphSystem;
  to: MorphSystem;
  /** Per transform of `from`, the index of `a`'s map it draws: its own
   * index, or the map a duplicate copies. */
  fromSource: number[];
  /** `to`'s twin of {@link fromSource}, into `b`. */
  toSource: number[];
}

const isActiveMap = (t: Transform): boolean => (t.weight ?? 1) > 0;

/** The map's translation, w included when it has one. */
function mapTranslation(t: Transform): number[] {
  return t.w?.position !== undefined
    ? [...t.position, t.w.position]
    : [...t.position, 0];
}

/** The index of the active map in `maps` nearest `target` by translation;
 * -1 when none is active. Ties keep the lowest index. */
function nearestActiveMap(
  maps: readonly Transform[],
  target: Transform,
): number {
  const goal = mapTranslation(target);
  let best = -1;
  let bestD = Infinity;
  maps.forEach((m, i) => {
    if (!isActiveMap(m)) return;
    const p = mapTranslation(m);
    let d = 0;
    for (let c = 0; c < 4; c++) d += (p[c] - goal[c]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The one fold type a map's ACTIVE variations consist of, at one entry;
 * null for an affine map, a blend, or any non-fold warp. */
function soleFold(t: Transform): Variation | null {
  const active = (t.variations ?? []).filter(isActiveVariation);
  if (active.length !== 1) return null;
  return isFoldVariationType(active[0].type) ? active[0] : null;
}

const isAffineMap = (t: Transform): boolean =>
  !(t.variations ?? []).some(isActiveVariation);

/**
 * The largest coordinate any point of the map's image reaches, for inputs
 * within `radius` of the origin: per output row, `|t_r| + radius · |row_r|`.
 * The fold acts on exactly this point (the affine's output, before any
 * post), so a box wall past it folds nothing.
 */
function imageExtent(t: Transform, radius: number, fourD: boolean): number {
  const rows = fourD ? 4 : 3;
  const affine = fourD ? composeAffine4(toTransform4(t)) : composeAffine(t);
  let extent = 0;
  for (let r = 0; r < rows; r++) {
    let norm2 = 0;
    for (let c = 0; c < rows; c++) norm2 += affine.m[r * rows + c] ** 2;
    extent = Math.max(
      extent,
      Math.abs(affine.t[r]) + radius * Math.sqrt(norm2),
    );
  }
  return extent;
}

/**
 * The fold `fold` at the lengths where it is the identity on the map
 * `affineSide`'s image: weight 1; a sphere fold with its minimum radius
 * raised to its fixed radius (the mid shell closed, `resolveFoldRadii`'s
 * documented identity, at the fold's own fixed radius so only one length
 * moves); a box wall just past the image.
 */
function neutralFold(
  fold: Variation,
  affineSide: Transform,
  radius: number,
  fourD: boolean,
): Variation {
  const { fixedRadius } = resolveFoldRadii(fold);
  const wall = SET_PATH_NEUTRAL_MARGIN * imageExtent(affineSide, radius, fourD);
  switch (fold.type) {
    case "boxfold":
      return { type: "boxfold", weight: 1, boxLimit: wall };
    case "spherefold":
      return {
        type: "spherefold",
        weight: 1,
        minRadius: fixedRadius,
        fixedRadius,
      };
    default:
      return {
        type: "mandelbox",
        weight: 1,
        boxLimit: wall,
        minRadius: fixedRadius,
        fixedRadius,
      };
  }
}

/** Give whichever side of a pair is affine the other's sole fold at its
 * neutral lengths. Unchanged (same objects) unless exactly one side is
 * affine and the other a sole fold; null when that needs the bounds and
 * `bounds` has none. */
function neutralFoldPair(
  left: Transform,
  right: Transform,
  bounds: () => SetPathBounds | null,
  fourD: boolean,
): [Transform, Transform] | null {
  const leftFold = soleFold(left);
  const rightFold = soleFold(right);
  if (rightFold !== null && leftFold === null && isAffineMap(left)) {
    const b = bounds();
    if (b === null) return null;
    return [
      { ...left, variations: [neutralFold(rightFold, left, b.from, fourD)] },
      right,
    ];
  }
  if (leftFold !== null && rightFold === null && isAffineMap(right)) {
    const b = bounds();
    if (b === null) return null;
    return [
      left,
      { ...right, variations: [neutralFold(leftFold, right, b.to, fourD)] },
    ];
  }
  return [left, right];
}

/** Write the solid opacity 1 on whichever side of a pair leaves it out while
 * the other authors one, so the leg's every sample says how solid the map
 * is. Unchanged (same objects) unless exactly one side authors it. */
function solidOpacityPair(
  left: Transform,
  right: Transform,
): [Transform, Transform] {
  if (left.opacity === undefined && right.opacity !== undefined)
    return [{ ...left, opacity: 1 }, right];
  if (right.opacity === undefined && left.opacity !== undefined)
    return [left, { ...right, opacity: 1 }];
  return [left, right];
}

/** A copy of `map` that adds nothing to the picture it joins. Two copies of
 * a solid map are one; two of a faded map would cover more than it does, so
 * the copy of one starts gone. */
function unseenDuplicate(map: Transform): Transform {
  return transformFadesAtRoot(map) ? { ...map, opacity: 0 } : { ...map };
}

/** A map structure a duplicate cannot copy faithfully: graph-directed rows
 * (a duplicate needs a column in every other row) and condensation
 * emitters (a duplicate emitter adds records, not nothing). */
function hasMapStructure(s: MorphSystem): boolean {
  return s.transforms.some(
    (t) => t.chaos !== undefined || t.emitter !== undefined,
  );
}

/**
 * The set-admissible path between `a` and `b`, as the ends
 * `lerpSystem` should be run between — or null when it is the classic
 * path, so a caller keeps `lerpSystem(a, b, t)` byte for byte.
 *
 * A SET renderer (Surface) draws every active map's whole image, so the
 * classic path's two fades do not fade there: a weight-0 map pops in whole
 * at the first intermediate sample, and a fold weighted against the
 * implicit linear is a blend the IFS route cannot draw. The set path
 * replaces both with motions the set follows continuously:
 *
 * - A map active at one end only (absent, or at weight 0) grows out of a
 *   DUPLICATE of the other end's nearest active map, by translation (w
 *   included): the duplicate adds nothing to that end's set (a faded
 *   map's is at opacity 0), then moves to the arriving map. Refused (null) when either end has graph-directed
 *   rows or a condensation emitter.
 * - A map (or final lens) that is affine at one end and a SOLE fold at the
 *   other takes that fold at the affine end at its NEUTRAL lengths: weight
 *   1, a sphere fold's minimum radius raised to its fixed radius (the
 *   closed shell is the identity), a box wall {@link SET_PATH_NEUTRAL_MARGIN}
 *   past the map's image of the end's attractor bound. The lengths then
 *   lerp to the fold's own.
 * - A map whose opacity is authored at one end only takes the solid 1 at the
 *   other. It draws the same, and every sample of the leg then reads an
 *   authored opacity, which is what an IFS Surface's program follows
 *   (`surface-opacity.ts`).
 *
 * Mirror flips (a sign change through a singular scale) and every other
 * warp stay classic. Only intermediates change: a caller samples
 * `t <= 0` and `t >= 1` as `a` and `b` themselves.
 *
 * `bounds` may be a function, called at most once and only when a fold
 * needs its neutral wall: pricing a bound means building the ends'
 * estimators. A null there keeps the classic path.
 */
export function setAdmissibleEnds(
  a: MorphSystem,
  b: MorphSystem,
  bounds: SetPathBounds | (() => SetPathBounds | null),
): SetAdmissibleEnds | null {
  let priced: SetPathBounds | null | undefined;
  const boundsOf = (): SetPathBounds | null => {
    priced ??= typeof bounds === "function" ? bounds() : bounds;
    return priced;
  };
  const finals = [a.finalTransform, b.finalTransform].filter(
    (f): f is Transform => f !== null && f !== undefined,
  );
  const fourD = !systemIsFlat([...a.transforms, ...b.transforms, ...finals]);
  const n = Math.max(a.transforms.length, b.transforms.length);
  const from: Transform[] = [];
  const to: Transform[] = [];
  const fromSource: number[] = [];
  const toSource: number[] = [];
  let changed = false;
  for (let i = 0; i < n; i++) {
    let left: Transform | undefined = a.transforms[i];
    let right: Transform | undefined = b.transforms[i];
    let leftSource = i < a.transforms.length ? i : -1;
    let rightSource = i < b.transforms.length ? i : -1;
    const leftOn = left !== undefined && isActiveMap(left);
    const rightOn = right !== undefined && isActiveMap(right);
    if (leftOn !== rightOn) {
      if (hasMapStructure(a) || hasMapStructure(b)) return null;
      if (rightOn) {
        leftSource = nearestActiveMap(a.transforms, right);
        if (leftSource < 0) return null;
        left = unseenDuplicate(a.transforms[leftSource]);
      } else {
        rightSource = nearestActiveMap(b.transforms, left);
        if (rightSource < 0) return null;
        right = unseenDuplicate(b.transforms[rightSource]);
      }
      changed = true;
    } else if (left === undefined) {
      left = phantomTransform(right);
    } else if (right === undefined) {
      right = phantomTransform(left);
    }
    const pair = neutralFoldPair(left, right, boundsOf, fourD);
    if (pair === null) return null;
    const [l, r] = leftOn || rightOn ? solidOpacityPair(...pair) : pair;
    if (l !== left || r !== right) changed = true;
    from.push(l);
    to.push(r);
    fromSource.push(leftSource);
    toSource.push(rightSource);
  }
  const fa = a.finalTransform ?? null;
  const fb = b.finalTransform ?? null;
  let finalFrom = fa;
  let finalTo = fb;
  if (fa !== null || fb !== null) {
    const pair = neutralFoldPair(
      fa ?? identityTransform(fb!.id),
      fb ?? identityTransform(fa!.id),
      boundsOf,
      fourD,
    );
    if (pair === null) return null;
    const [l, r] = pair;
    if (fa === null ? l.variations !== undefined : l !== fa) {
      finalFrom = l;
      changed = true;
    }
    if (fb === null ? r.variations !== undefined : r !== fb) {
      finalTo = r;
      changed = true;
    }
  }
  if (!changed) return null;
  return {
    from: { ...a, transforms: from, finalTransform: finalFrom },
    to: { ...b, transforms: to, finalTransform: finalTo },
    fromSource,
    toSource,
  };
}
