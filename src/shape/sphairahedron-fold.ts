/**
 * The sphairahedron fold's evaluator: the plain-data reading of the IIS fold
 * over a constructed object, and membership in its union of tiles. The
 * estimator twins run the same fold through their flattened tables; this is
 * the vocabulary's own reading and their cross-check. Import it through
 * `sphairahedron.ts`.
 */

import {
  sphairahedronTileSDF,
  type SphairahedronConstruction,
} from "./sphairahedron-geometry";

// ------------------------------------------------------------- constants

/** How a query's fold ended — the numeric codes every later mirror
 * dispatches on. */
export const SPHAIRAHEDRON_FOLD_DOMAIN = 0;
/** The pass cap was spent while moves were still being made: the reading is
 * a decision-unreliable value (the cap is a numerical guard, never an
 * object parameter; queries on the limit set never fold in). */
export const SPHAIRAHEDRON_FOLD_CAPPED = 1;
/** The query sat at a face sphere's centre (within
 * {@link SPHAIRAHEDRON_POLE_FLOOR}): the inversion is undefined there.
 * Returns 0, not a member — the sphere-inversion family's pole contract. */
export const SPHAIRAHEDRON_FOLD_POLE = 2;
export type SphairahedronFoldStatus =
  | typeof SPHAIRAHEDRON_FOLD_DOMAIN
  | typeof SPHAIRAHEDRON_FOLD_CAPPED
  | typeof SPHAIRAHEDRON_FOLD_POLE;

/** Relative floor under which a query counts as AT a face sphere's centre:
 * `|x − c| <= floor · r`. */
export const SPHAIRAHEDRON_POLE_FLOOR = 1e-12;

/** The pass cap: the reference implementation's default, a numerical guard
 * against non-terminating scans (queries on the limit set never fold in).
 * Measured fold depths at the surface concentrate at 5–9 moves (peak 7);
 * the cap was never reached at any shipped parameter. */
export const SPHAIRAHEDRON_FOLD_CAP = 50;

// ------------------------------------------------------------- the fold

/** Scratch for the fold: the folded point, the accumulated conformal
 * Jacobian and the move counters. Reused across calls; no allocations in
 * the hot path. `lastFace` is the fold's last-move face index (−1 when it
 * never moved) — the per-face color attribution both readings carry. */
export interface SphairahedronScratch {
  x: Float64Array;
  moves: number;
  inversions: number;
  reflections: number;
  passes: number;
  capped: boolean;
  skippedPole: boolean;
  lambda: number;
  lastFace: number;
}

export function makeSphairahedronScratch(
  dim: 3 | 4,
  _cap: number,
): SphairahedronScratch {
  return {
    x: new Float64Array(dim),
    moves: 0,
    inversions: 0,
    reflections: 0,
    passes: 0,
    capped: false,
    skippedPole: false,
    lambda: 1,
    lastFace: -1,
  };
}

/**
 * The IIS fold (the estimator twins run this through their flattened
 * tables; this plain-data form is the vocabulary's own reading and the
 * tests' cross-check): per pass, scan the faces in order; a face sphere
 * holding the point on its REMOVED side inverts it (λ ×= R²/|p−c|²), a
 * violated wall reflects it (λ unchanged); the scan CONTINUES within the
 * pass and passes repeat until a clean one or the cap. The cap is a
 * numerical guard, not an object parameter — queries on the limit set
 * never fold in.
 */
export function foldSphairahedron(
  construction: SphairahedronConstruction,
  p: ArrayLike<number>,
  s: SphairahedronScratch,
): SphairahedronScratch {
  const dim = construction.dim;
  for (let i = 0; i < dim; i++) s.x[i] = p[i];
  s.moves = 0;
  s.inversions = 0;
  s.reflections = 0;
  s.passes = 0;
  s.capped = false;
  s.skippedPole = false;
  s.lambda = 1;
  s.lastFace = -1;
  for (;;) {
    let moved = false;
    for (
      let faceIndex = 0;
      faceIndex < construction.foldFaces.length;
      faceIndex++
    ) {
      const { face, solidInside } = construction.foldFaces[faceIndex];
      if (face.kind === "sphere") {
        const c = face.sphere.c;
        const r = face.sphere.r;
        let d2 = 0;
        for (let i = 0; i < dim; i++) {
          const t = s.x[i] - c[i];
          d2 += t * t;
        }
        const onRemovedSide = solidInside ? d2 > r * r : d2 < r * r;
        if (onRemovedSide) {
          if (
            d2 <
            SPHAIRAHEDRON_POLE_FLOOR * SPHAIRAHEDRON_POLE_FLOOR * r * r
          ) {
            s.skippedPole = true;
            continue;
          }
          const k = (r * r) / d2;
          for (let i = 0; i < dim; i++) s.x[i] = c[i] + k * (s.x[i] - c[i]);
          s.lambda *= k;
          s.inversions++;
          s.moves++;
          s.lastFace = faceIndex;
          moved = true;
        }
      } else {
        const pl = face.plane;
        let d = -pl.h;
        for (let i = 0; i < dim; i++) d += pl.n[i] * s.x[i];
        if (d > 0) {
          for (let i = 0; i < dim; i++) s.x[i] -= 2 * d * pl.n[i];
          s.reflections++;
          s.moves++;
          s.lastFace = faceIndex;
          moved = true;
        }
      }
    }
    s.passes++;
    if (!moved) break;
    if (s.passes >= construction.foldCap) {
      s.capped = true;
      break;
    }
  }
  return s;
}

/** Membership in the union of tiles: the fold terminates within the cap AND
 * the folded point satisfies the tile's own conditions (the fold does not
 * test the divide plane, so termination alone is weaker). A skipped pole is
 * not a member. */
export function sphairahedronContains(
  construction: SphairahedronConstruction,
  p: ArrayLike<number>,
  s: SphairahedronScratch,
): boolean {
  foldSphairahedron(construction, p, s);
  if (s.skippedPole) return false;
  return !s.capped && sphairahedronTileSDF(construction, s.x) <= 0;
}
