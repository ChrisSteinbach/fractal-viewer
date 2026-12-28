/**
 * What a constructed sphairahedron IS — its faces, tile pieces, vertices and
 * seed balls — and the primitives that read one: the inversion and the tile's
 * distance. The bottom of the family's modules (`sphairahedron.ts` carries the
 * family's header and re-exports what consumers read): the construction, the
 * fold and the family table all import from here, and nothing here imports
 * from them.
 */

// ------------------------------------------------------------- the ids

/** The shipped families. The ids name the wall system's corner angles and,
 * for the cubes, the preprint's type number; `tetra4` is the tetra lift one
 * dimension up (the only 4D entry). */
export const SPHAIRAHEDRON_FAMILIES = [
  "tetra333",
  "tetra4",
  "prism2",
  "cube1",
  "cube4",
  "cube9",
] as const;
export type SphairahedronFamilyId = (typeof SPHAIRAHEDRON_FAMILIES)[number];

// ------------------------------------------------------------- geometry

/** Half-space boundary `n·p = h`; the REMOVED side is `n·p > h` (the fold
 * reflects across it, the tile excludes it). */
export interface SphairahedronPlane {
  n: readonly number[];
  h: number;
}

export type SphairahedronSphere = { c: readonly number[]; r: number };

export type SphairahedronFace =
  | { kind: "sphere"; sphere: SphairahedronSphere }
  | { kind: "plane"; plane: SphairahedronPlane };

/** One fold generator in SCAN ORDER with its sense: a face whose solid side
 * is the sphere's INTERIOR folds points that are OUTSIDE it (`d² > r²`),
 * not inside — getting this wrong silently folds points out of the tile and
 * renders garbage (the study's flagged defect). */
export interface SphairahedronFoldFace {
  face: SphairahedronFace;
  solidInside: boolean;
}

/** One max-form term of a tile piece; the solid is where the SDF <= 0.
 * Sphere: `inside` = the solid includes the ball's interior (SDF
 * `dist − r`), else the solid excludes it (SDF `r − dist`). Plane: `above`
 * = the solid side is `n·p > h` (SDF `h − n·p`), else `n·p < h`
 * (SDF `n·p − h`). */
export type SphairahedronTerm =
  | { kind: "sphere"; c: readonly number[]; r: number; inside: boolean }
  | { kind: "plane"; n: readonly number[]; h: number; above: boolean };

export interface SphairahedronTilePiece {
  terms: readonly SphairahedronTerm[];
}

/** A maximum vertex ball (the preprint's Def 4.1 seeds): the ball through a
 * vertex, orthogonal to every edge there, maximal along its centre line, on
 * the side that pokes into the tile. */
export interface SphairahedronSeedBall {
  c: readonly number[];
  r: number;
}

/** A construction vertex: its point and the combined face indices (balls
 * first, then walls) it joins. The finite construction carries the images. */
export interface SphairahedronVertex {
  p: readonly number[];
  faces: readonly number[];
}

export interface SphairahedronVerification {
  /** Lemma 3.3(2): |centre − corner| − r, and the Lemma 3.5 wall-circle
   * gap at the feet. */
  maxTangentErr: number;
  /** Lemma 3.3(3) as the plane/sphere dihedral: |acos(δ/r) − θ|. */
  maxAngleErr: number;
  /** Non-fatal construction notes (extra crossings live on the report's
   * `crossings`, not here). */
  problems: string[];
  /** Walls each ball crosses beyond its corner pair, by ball name. */
  crossings: Readonly<Record<string, readonly number[]>>;
}

/** The explicit construction every estimator and the analyzer read. */
export interface SphairahedronConstruction {
  dim: 3 | 4;
  family: SphairahedronFamilyId;
  /** The moduli the family reads, defaults filled (za/zb for the cubes,
   * z2 for the prism; the tetra families carry none). */
  moduli: { za?: number; zb?: number; z2?: number };
  /** False for the infinite construction; true once mapped through `J`. */
  finite: boolean;
  /** The finite type's inversion sphere (null when infinite). */
  inversion: { c: readonly number[]; r: number } | null;
  /** Fold generators in SCAN ORDER: balls then walls for the infinite
   * types; the reference's interleaved wall/ball order for finite ones.
   * Scan order is PART of the algorithm once faces intersect. */
  foldFaces: readonly SphairahedronFoldFace[];
  /** The tile's max-form pieces (the prism ∧ divide minus the balls; the
   * prism family's second piece rides its own divide side). */
  pieces: readonly SphairahedronTilePiece[];
  /** A point strictly inside the fundamental tile. */
  probe: readonly number[];
  /** The tile's divide plane — the quasi-sphere's smooth carrier. */
  divide: SphairahedronPlane;
  /** Framing: finite scenes, the convex sphere; infinite ones, a generous
   * ball the caller turns into a march interval. */
  bound: { center: readonly number[]; radius: number };
  /** Maximum vertex balls (empty for the tetra families: their vertex
   * balls degenerate to half-spaces). */
  seeds: readonly SphairahedronSeedBall[];
  /** The construction's vertices (finite: their images under `J`), each
   * with the combined face indices it joins. */
  vertices: readonly SphairahedronVertex[];
  foldCap: number;
  /** The solved radii, ball order (b2, b4, b6 / b, b4). */
  radii: readonly number[];
  /** The solved ball centres, same order. */
  ballCenters: readonly (readonly number[])[];
  verification: SphairahedronVerification;
  /** A moduli pair ON a region threshold (admitted, disclosed degraded by
   * the analyzer). */
  regionBoundary: boolean;
}

// ------------------------------------------------------------ vectors

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function dist(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export function cross3(a: number[], b: number[]): number[] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

// -------------------------------------------------------------- inversion

/** The inversion `I(x) = c + R²(x−c)/|x−c|²` in the sphere `j` — the face
 * group's generator, shared with the Points sampler's inverse-iteration
 * walk (`sphairahedron-sample.ts`) so the walk cannot re-derive it. */
export function invertPoint(
  j: SphairahedronSphere,
  p: readonly number[],
): number[] {
  const d2 = dist(p, j.c) ** 2;
  const k = (j.r * j.r) / d2;
  return j.c.map((v, i) => v + k * (p[i] - v));
}

export type HImage =
  | { kind: "sphere"; sphere: SphairahedronSphere }
  | { kind: "plane"; plane: SphairahedronPlane };

/** Image of a sphere: a sphere, or a plane when the surface passes through
 * the inversion centre. */
export function invertSphere(
  j: SphairahedronSphere,
  s: SphairahedronSphere,
): HImage {
  const dc: number[] = s.c.map((v, i) => v - j.c[i]);
  const d2 = dot(dc, dc);
  const den = d2 - s.r * s.r;
  if (Math.abs(den) < 1e-9 * Math.max(1, d2)) {
    const len = Math.sqrt(d2);
    const n = dc.map((v) => v / len);
    return {
      kind: "plane",
      plane: { n, h: dot(j.c, n) + (j.r * j.r) / (2 * len) },
    };
  }
  const k = (j.r * j.r) / den;
  return {
    kind: "sphere",
    sphere: { c: j.c.map((v, i) => v + k * dc[i]), r: Math.abs(k) * s.r },
  };
}

/** Image of a plane: a sphere through the inversion centre, or the plane
 * itself when the centre lies on it. */
export function invertPlane(
  j: SphairahedronSphere,
  pl: SphairahedronPlane,
): HImage {
  const d = dot(pl.n, j.c) - pl.h;
  if (Math.abs(d) < 1e-12 * Math.max(1, j.r)) {
    return { kind: "plane", plane: { n: [...pl.n], h: pl.h } };
  }
  const k = (j.r * j.r) / (2 * d);
  return {
    kind: "sphere",
    sphere: { c: j.c.map((v, i) => v - k * pl.n[i]), r: Math.abs(k) },
  };
}

// -------------------------------------------------------------- the tile

export function termSDF(t: SphairahedronTerm, p: ArrayLike<number>): number {
  if (t.kind === "sphere") {
    const d = dist(p, t.c) - t.r;
    return t.inside ? d : -d;
  }
  const d = dot(t.n, p) - t.h;
  return t.above ? -d : d;
}

/** The tile SDF: max-form intersection per piece, min over pieces.
 * Negative inside the union of tiles, positive outside — the reference
 * implementation's exact convention. */
export function sphairahedronTileSDF(
  construction: SphairahedronConstruction,
  p: ArrayLike<number>,
): number {
  let best = Infinity;
  for (const piece of construction.pieces) {
    let d = -Infinity;
    for (const t of piece.terms) {
      const v = termSDF(t, p);
      if (v > d) d = v;
    }
    if (d < best) best = d;
  }
  return best;
}
