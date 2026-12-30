import { buildSurfaceDE } from "./surface-de-build";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { estimateDistance4, estimateDistance4Refined } from "./surface-de-4d";
import { mulberry32 } from "../shape/rng";
import type { Transform, Variation } from "../shape/types";
import { resolveFoldRadii } from "../shape/variation-folds";
import type { Vec3, Vec4 } from "../shape/vec";

/**
 * A FINAL TRANSFORM THAT FOLDS SPACE draws the raw set in several pieces, one for each
 * way in which a point can have come out of the fold. The distance is the smallest over
 * the pieces. The descents walk through them with shortcuts and skip a piece that cannot
 * win; here the same is told plainly, piece by piece and without a shortcut.
 */
interface Piece {
  /** Where the point was before the fold, and the direction of its slab there. */
  at: number[];
  along: number[];
  /** How much the fold stretches at least. */
  stretch: number;
  /** How far the point is from the places that this piece can reach. */
  outside: number;
}

/** Each axis stays, or was folded back at the upper or at the lower wall. */
function boxPieces(at: number[], along: number[], wall: number): Piece[] {
  let pieces: { at: number[]; along: number[]; away: number[] }[] = [
    { at: [], along: [], away: [] },
  ];
  at.forEach((x, axis) => {
    const reach = Math.abs(along[axis]);
    const above = Math.max(0, x - wall - reach);
    const below = Math.max(0, -wall - x - reach);
    const ways = [
      { at: x, along: along[axis], away: Math.max(above, below) },
      { at: 2 * wall - x, along: -along[axis], away: above },
      { at: -2 * wall - x, along: -along[axis], away: below },
    ];
    pieces = pieces.flatMap((piece) =>
      ways.map((way) => ({
        at: [...piece.at, way.at],
        along: [...piece.along, way.along],
        away: [...piece.away, way.away],
      })),
    );
  });
  return pieces.map((piece) => ({
    at: piece.at,
    along: piece.along,
    stretch: 1,
    outside: Math.hypot(...piece.away),
  }));
}

/** Outside the larger ball nothing moves, within the smaller one all is enlarged, and
 * between the two a point is mirrored in the larger ball. */
function spherePieces(
  at: number[],
  along: number[],
  small: number,
  large: number,
): Piece[] {
  const r = Math.hypot(...at);
  const enlarged = (large * large) / (small * small);
  const farthest = (large * large) / small;
  // The mirror sends the middle to infinity. There only the way out of the ball counts.
  const middle = r < 1e-3 * large;
  return [
    { at, along, stretch: 1, outside: Math.max(0, large - r) },
    {
      at: at.map((x) => x / enlarged),
      along,
      stretch: enlarged,
      outside: Math.max(0, r - farthest),
    },
    {
      at: middle ? at : at.map((x) => (x * large * large) / (r * r)),
      along,
      stretch: middle ? 0 : r / large,
      outside: Math.max(0, large - r, r - farthest),
    },
  ];
}

function piecesOf(fold: Variation, at: number[], along: number[]): Piece[] {
  const { boxLimit, minRadius, fixedRadius } = resolveFoldRadii(fold);
  if (fold.type === "boxfold") return boxPieces(at, along, boxLimit);
  const pieces = spherePieces(at, along, minRadius, fixedRadius);
  if (fold.type === "spherefold") return pieces;
  // The mandelbox folds at the walls first, so a point leaves that fold last.
  return pieces.flatMap((sphere) =>
    boxPieces(sphere.at, along, boxLimit).map((box) => ({
      at: box.at,
      along: box.along,
      stretch: sphere.stretch,
      outside: Math.max(sphere.outside, sphere.stretch * box.outside),
    })),
  );
}

type Folding = NonNullable<
  ReturnType<typeof buildSurfaceDE | typeof buildSurfaceDE4>["foldFinal"]
>;

const applied = (m: number[], v: number[]): number[] =>
  v.map((_, row) =>
    v.reduce((sum, x, column) => sum + m[row * v.length + column] * x, 0),
  );
const shifted = (v: number[], by: readonly number[]): number[] =>
  v.map((x, axis) => x + by[axis]);

/** The distance to the folded set, from the distances to the raw one. */
function throughTheFold(
  p: number[],
  half: number[],
  fold: Variation,
  lens: Folding,
  visibleRadius: number,
  raw: (at: number[], along: number[], factor: number) => number,
): number {
  let at = p;
  let along = half;
  let post = 1;
  if (lens.postInvM && lens.postInvT) {
    at = shifted(applied(lens.postInvM, p), lens.postInvT);
    along = applied(lens.postInvM, half);
    post = lens.postSigmaMin;
  }
  const size = Math.abs(fold.weight);
  const nearest = piecesOf(
    fold,
    at.map((x) => x / fold.weight),
    along.map((x) => x / fold.weight),
  ).map((piece) => {
    const factor = size * piece.stretch * lens.sigmaMin;
    const inside =
      factor > 0
        ? factor *
          raw(
            shifted(applied(lens.invM, piece.at), lens.invT),
            applied(lens.invM, piece.along),
            factor,
          )
        : 0;
    return Math.max(size * post * piece.outside, inside);
  });
  // Nor is it nearer than the ball around all that is seen.
  const long = half.reduce((sum, x) => sum + x * x, 0);
  const across = p.reduce((sum, x, axis) => sum + x * half[axis], 0);
  const s = long > 0 ? Math.max(-1, Math.min(1, -across / long)) : 0;
  const ball = Math.hypot(...p.map((x, axis) => x + s * half[axis]));
  return Math.max(ball - visibleRadius, Math.min(...nearest));
}

/** A set whose middle is away from the origin, at [0.9, 0.7, 1]. */
const BASE: Transform[] = [
  {
    id: 0,
    position: [1.1, 0.6, 0.1],
    rotation: [0.3, 0, 0.2],
    scale: [0.5, 0.5, 0.5],
    w: { position: 0.5, scale: 0.5 },
  },
  {
    id: 1,
    position: [-0.2, 0.8, 0.9],
    rotation: [0, 0.4, 0],
    scale: [0.5, 0.5, 0.5],
    w: { position: -0.6, scale: 0.5 },
  },
  {
    id: 2,
    position: [0.5, -0.4, 0.6],
    rotation: [0.1, 0, 0],
    scale: [0.5, 0.5, 0.5],
    w: { position: 0.2, scale: 0.5 },
  },
];
const flat = ({ w: _w, ...rest }: Transform): Transform => rest;

const LENGTHS = { minRadius: 0.45, fixedRadius: 1.1, boxLimit: 0.9 };
const TURN = { xw: -0.3, yw: 0.5, zw: 0.2 };

const folding = (
  type: "boxfold" | "spherefold" | "mandelbox",
  weight: number,
  more: Partial<Transform> = {},
): { fold: Variation; lens: Transform } => {
  const fold: Variation = { type, weight, ...LENGTHS };
  return {
    fold,
    lens: {
      id: 99,
      position: [-1.46, -0.45, -1.24],
      rotation: [0.2, 0.3, 0.1],
      scale: [1.4, 1.4, 1.4],
      variations: [fold],
      w: { position: 0.1, scale: 1.4, rotation: TURN },
      ...more,
    },
  };
};

/** All of the set lies between the two balls of a sphere fold, which mirrors it out. */
const BETWEEN: Partial<Transform> = {
  position: [0.4, 0.12, -0.28],
  scale: [0.3, 0.3, 0.3],
  w: { position: 0.1, scale: 0.3 },
};
/** All of it lies outside of the larger ball and stays where it is. */
const OUTSIDE: Partial<Transform> = {
  ...BETWEEN,
  position: [1.1, 0.32, -0.28],
};
const WITH_POST: Partial<Transform> = {
  post: {
    m: [0.9, 0.2, -0.1, -0.1, 0.8, 0.2, 0.2, -0.3, 0.85],
    t: [0.1, -0.15, 0.2],
  },
  w: {
    position: 0.1,
    scale: 1.4,
    post: { position: -0.1, scale: 0.9, rotation: TURN },
  },
};
const FOLDS = [
  { name: "a box fold", ...folding("boxfold", 0.6) },
  { name: "a mirrored box fold", ...folding("boxfold", -0.6) },
  { name: "a box fold and a post", ...folding("boxfold", 0.6, WITH_POST) },
  { name: "a sphere fold", ...folding("spherefold", 0.6) },
  {
    name: "a sphere fold that mirrors all",
    ...folding("spherefold", 0.6, BETWEEN),
  },
  {
    name: "a sphere fold that moves nothing",
    ...folding("spherefold", 0.6, OUTSIDE),
  },
  { name: "a mandelbox", ...folding("mandelbox", 0.6) },
  {
    name: "a mandelbox that mirrors all",
    ...folding("mandelbox", 0.6, BETWEEN),
  },
  { name: "a mandelbox and a post", ...folding("mandelbox", 0.6, WITH_POST) },
];

/** Places in and around what is seen, and by the middle of the fold. */
function places<T extends number[]>(axes: number, far: number): T[] {
  const rng = mulberry32(5);
  return [
    Array.from({ length: axes }, () => 0),
    [3e-4, -1e-4, 0, 1e-4].slice(0, axes),
    ...Array.from({ length: 150 }, () =>
      Array.from({ length: axes }, () => (rng() - 0.5) * 2 * far),
    ),
  ] as T[];
}

/** A distance that need not be exact below a limit, as a ray's march asks for it. */
function expectWithLimit(exact: number, limited: number, limit: number): void {
  if (exact < limit) expect(limited).toBeLessThan(limit);
  else expect(limited).toBeCloseTo(exact, 12);
}

describe("the distance through a final transform that folds", () => {
  it.each(FOLDS)(
    "is that of the nearest piece of $name in 3D",
    ({ fold, lens }) => {
      const raw = buildSurfaceDE(BASE.map(flat));
      const seen = buildSurfaceDE(BASE.map(flat), flat(lens));
      const radius = seen.visibleBoundingRadius;

      for (const p of places<Vec3>(3, radius)) {
        for (const distance of [estimateDistance, estimateDistanceRefined]) {
          for (const footprint of [0, 0.05]) {
            expect(distance(seen, p, 0, footprint)).toBeCloseTo(
              throughTheFold(
                p,
                [0, 0, 0],
                fold,
                seen.foldFinal!,
                radius,
                (at, _along, factor) =>
                  distance(raw, at as Vec3, 0, footprint / factor),
              ),
              10,
            );
          }
        }
      }
    },
  );

  it.each(
    FOLDS.flatMap((fold) => [
      { ...fold, what: "a point", half: null },
      ...(fold.fold.type === "boxfold"
        ? [{ ...fold, what: "a slab", half: [0.05, -0.02, 0.04, 0.1] as Vec4 }]
        : []),
    ]),
  )(
    "is that of the nearest piece of $name in 4D, from $what",
    ({ fold, lens, half }) => {
      const raw = buildSurfaceDE4(BASE);
      const seen = buildSurfaceDE4(BASE, lens);
      const radius = seen.visibleBoundingRadius;
      const across = half ?? [0, 0, 0, 0];

      for (const p of places<Vec4>(4, radius)) {
        expect(estimateDistance4(seen, p, half)).toBeCloseTo(
          throughTheFold(
            p,
            across,
            fold,
            seen.foldFinal!,
            radius,
            (at, along) =>
              estimateDistance4(raw, at as Vec4, half && (along as Vec4)),
          ),
          10,
        );
        expect(estimateDistance4Refined(seen, p, 0, half)).toBeCloseTo(
          throughTheFold(
            p,
            across,
            fold,
            seen.foldFinal!,
            radius,
            (at, along) =>
              estimateDistance4Refined(
                raw,
                at as Vec4,
                0,
                half && (along as Vec4),
              ),
          ),
          10,
        );
      }
    },
  );

  it.each(FOLDS)(
    "is exact from the asked limit on, and below it stays below, for $name",
    ({ lens }) => {
      const seen = buildSurfaceDE(BASE.map(flat), flat(lens));
      const seen4 = buildSurfaceDE4(BASE, lens);

      for (const limit of [0.02, 0.1, 0.4]) {
        for (const p of places<Vec3>(3, seen.visibleBoundingRadius)) {
          for (const distance of [estimateDistance, estimateDistanceRefined]) {
            expectWithLimit(distance(seen, p), distance(seen, p, limit), limit);
          }
        }
        for (const p of places<Vec4>(4, seen4.visibleBoundingRadius)) {
          expectWithLimit(
            estimateDistance4Refined(seen4, p),
            estimateDistance4Refined(seen4, p, limit),
            limit,
          );
        }
      }
    },
  );

  it("is the same for a point after a slab was asked for in 4D", () => {
    const { lens } = folding("boxfold", 0.6, WITH_POST);
    const seen = buildSurfaceDE4(BASE, lens);
    const points = places<Vec4>(4, seen.visibleBoundingRadius);
    const before = points.map((p) => estimateDistance4(seen, p));

    estimateDistance4(seen, points[2], [0.5, -0.2, 0.4, 1]);

    expect(points.map((p) => estimateDistance4(seen, p))).toEqual(before);
  });
});
