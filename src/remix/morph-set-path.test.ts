import { applyAffine, composeAffine } from "../shape/affine";
import { applyAffine4, composeAffine4, toTransform4 } from "../shape/affine4";
import { lerpSystem } from "./morph";
import { SET_PATH_NEUTRAL_MARGIN, setAdmissibleEnds } from "./morph-set-path";
import type { MorphSystem } from "./morph";
import { mulberry32 } from "../shape/rng";
import type { Transform, Variation } from "../shape/types";
import { foldVariationFn, resolveFoldRadii } from "../shape/variation-folds";

function map(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    ...overrides,
  };
}

function system(
  transforms: Transform[],
  overrides: Partial<MorphSystem> = {},
): MorphSystem {
  return {
    transforms,
    finalTransform: null,
    symmetry: { order: 1, plane: "yz" },
    ...overrides,
  };
}

const BOUNDS = { from: 2, to: 2 };

/** Points spread over the ball of `radius` about the origin. */
function ballPoints(radius: number, count = 200): [number, number, number][] {
  const rnd = mulberry32(7);
  const points: [number, number, number][] = [];
  while (points.length < count) {
    const p: [number, number, number] = [
      rnd() * 2 - 1,
      rnd() * 2 - 1,
      rnd() * 2 - 1,
    ];
    const r = Math.hypot(...p);
    if (r === 0 || r > 1) continue;
    // Half the points on the sphere itself, where the wall is tightest.
    const s = points.length % 2 === 0 ? radius / r : radius;
    points.push([p[0] * s, p[1] * s, p[2] * s]);
  }
  return points;
}

/** Whether `fold` leaves every image point of `t` (over the ball) where it
 * is. The ball's points include each affine row's two extreme directions,
 * where that row's coordinate is farthest from zero. */
function foldIsIdentityOnImage(
  fold: Variation,
  t: Transform,
  radius: number,
): boolean {
  if (
    fold.type !== "boxfold" &&
    fold.type !== "spherefold" &&
    fold.type !== "mandelbox"
  ) {
    return false;
  }
  const warp = foldVariationFn(fold.type, resolveFoldRadii(fold));
  const affine = composeAffine(t);
  const extremes: [number, number, number][] = [];
  for (let r = 0; r < 3; r++) {
    const row = affine.m.slice(r * 3, r * 3 + 3);
    const norm = Math.hypot(...row);
    if (norm === 0) continue;
    const s = radius / norm;
    extremes.push([row[0] * s, row[1] * s, row[2] * s]);
    extremes.push([-row[0] * s, -row[1] * s, -row[2] * s]);
  }
  return [...ballPoints(radius), ...extremes].every((p) => {
    const q = applyAffine(affine, p[0], p[1], p[2]);
    const w = warp(q[0], q[1], q[2], mulberry32(1));
    return (
      Math.abs(w[0] - q[0]) < 1e-12 &&
      Math.abs(w[1] - q[1]) < 1e-12 &&
      Math.abs(w[2] - q[2]) < 1e-12
    );
  });
}

describe("setAdmissibleEnds: the classic path stays classic", () => {
  it("returns null for two ends with the same active maps and no one-sided fold", () => {
    const a = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
    ]);
    const b = system([
      map({ position: [-0.8, 0, 0] }),
      map({ position: [1, 0.2, 0] }),
    ]);
    expect(setAdmissibleEnds(a, b, BOUNDS)).toBeNull();
  });

  it("returns null when a map is inactive at both ends", () => {
    const a = system([map(), map({ position: [1, 0, 0], weight: 0 })]);
    const b = system([map({ position: [0.1, 0, 0] })]);
    expect(setAdmissibleEnds(a, b, BOUNDS)).toBeNull();
  });

  it("returns null for a fold blended with linear (not a sole fold)", () => {
    const a = system([map()]);
    const b = system([
      map({
        variations: [
          { type: "boxfold", weight: 0.5 },
          { type: "linear", weight: 0.5 },
        ],
      }),
    ]);
    expect(setAdmissibleEnds(a, b, BOUNDS)).toBeNull();
  });
});

describe("setAdmissibleEnds: maps active at one end grow out of duplicates", () => {
  it("pads the departure with a copy of its map nearest each arriving map", () => {
    const left = map({ position: [-1, 0, 0] });
    const right = map({ position: [1, 0, 0], rotation: [0.3, 0, 0] });
    const arriving = map({ position: [0.9, 0.1, 0], scale: [0.3, 0.3, 0.3] });
    const a = system([left, right]);
    const b = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
      arriving,
    ]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    expect(ends.from.transforms[2]).toEqual(right);
    expect(ends.fromSource).toEqual([0, 1, 1]);
  });

  it("keeps the arrival's own maps on its side of a growing leg", () => {
    const b = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
      map({ position: [0, 1, 0] }),
    ]);
    const ends = setAdmissibleEnds(
      system([map({ position: [-1, 0, 0] })]),
      b,
      BOUNDS,
    )!;
    ends.to.transforms.forEach((t, i) => expect(t).toBe(b.transforms[i]));
    expect(ends.toSource).toEqual([0, 1, 2]);
  });

  it("retires a departing map into a copy of the arrival's nearest map", () => {
    const kept = map({ position: [0, 0, 1] });
    const a = system([
      map({ position: [0, 0, 1] }),
      map({ position: [0, 0, 0.8] }),
    ]);
    const b = system([kept]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    expect(ends.to.transforms[1]).toEqual(kept);
    expect(ends.toSource).toEqual([0, 0]);
  });

  it("treats a weight-0 map as absent: it grows out of a duplicate", () => {
    const source = map({ position: [-1, 0, 0] });
    const a = system([source, map({ position: [1, 0, 0], weight: 0 })]);
    const b = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
    ]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    expect(ends.from.transforms[1]).toEqual(source);
    expect(ends.fromSource).toEqual([0, 0]);
  });

  it("chooses the nearest map by translation including w", () => {
    const nearInW = map({ position: [0, 0, 0], w: { position: 0.9 } });
    const a = system([
      map({ position: [0.5, 0, 0], w: { position: -1 } }),
      nearInW,
    ]);
    const arriving = map({ position: [0.3, 0, 0], w: { position: 1 } });
    const b = system([a.transforms[0], a.transforms[1], arriving]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    expect(ends.fromSource[2]).toBe(1);
  });

  it("refuses a count change when an end has graph-directed rows", () => {
    const a = system([map({ chaos: [1] })]);
    const b = system([map(), map({ position: [1, 0, 0] })]);
    expect(setAdmissibleEnds(a, b, BOUNDS)).toBeNull();
  });

  it("refuses a count change when an end has a condensation emitter", () => {
    const a = system([
      map({
        emitter: {
          parts: [{ primitive: "sphere", params: { radius: 0.2 } }],
        } as never,
      }),
    ]);
    const b = system([map(), map({ position: [1, 0, 0] })]);
    expect(setAdmissibleEnds(a, b, BOUNDS)).toBeNull();
  });

  it("draws the departure's own maps at the path's start", () => {
    const a = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
    ]);
    const b = system([
      map({ position: [-1, 0, 0] }),
      map({ position: [1, 0, 0] }),
      map({ position: [0, 1, 0] }),
    ]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    const start = lerpSystem(ends.from, ends.to, 1e-12);
    start.transforms.forEach((t, i) => {
      const source = a.transforms[ends.fromSource[i]];
      t.position.forEach((v, c) =>
        expect(v).toBeCloseTo(source.position[c], 9),
      );
    });
  });
});

describe("setAdmissibleEnds: a one-sided fold fades in from its neutral lengths", () => {
  it("gives the affine end the fold's box wall just past the map's image", () => {
    const affine = map({
      position: [0.5, -0.25, 0.1],
      rotation: [0.4, 0.2, 0],
    });
    const a = system([affine]);
    const b = system([
      {
        ...affine,
        variations: [{ type: "boxfold", weight: 1, boxLimit: 0.3 }],
      },
    ]);
    const ends = setAdmissibleEnds(a, b, BOUNDS)!;
    const neutral = ends.from.transforms[0].variations![0];
    expect(neutral.type).toBe("boxfold");
    expect(neutral.weight).toBe(1);
    expect(foldIsIdentityOnImage(neutral, affine, BOUNDS.from)).toBe(true);
  });

  it("places the box wall the margin past the image's farthest coordinate", () => {
    const affine = map({ position: [0.5, 0, 0], scale: [0.5, 0.25, 0.25] });
    const b = system([
      { ...affine, variations: [{ type: "boxfold", weight: 1 }] },
    ]);
    const ends = setAdmissibleEnds(system([affine]), b, { from: 2, to: 2 })!;
    // Row x of the affine is (0.5, 0, 0), so the image reaches 0.5 + 2 * 0.5.
    expect(ends.from.transforms[0].variations![0].boxLimit).toBeCloseTo(
      SET_PATH_NEUTRAL_MARGIN * 1.5,
      12,
    );
  });

  it("closes a one-sided sphere fold's shell at its own fixed radius", () => {
    const b = system([
      map({
        variations: [
          { type: "spherefold", weight: 1, minRadius: 0.2, fixedRadius: 0.8 },
        ],
      }),
    ]);
    const ends = setAdmissibleEnds(system([map()]), b, BOUNDS)!;
    expect(ends.from.transforms[0].variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.8, fixedRadius: 0.8 },
    ]);
  });

  it("makes a one-sided mandelbox the identity on the map's image", () => {
    const affine = map({ position: [0.2, 0.3, -0.4] });
    const b = system([
      { ...affine, variations: [{ type: "mandelbox", weight: 1 }] },
    ]);
    const ends = setAdmissibleEnds(system([affine]), b, BOUNDS)!;
    const neutral = ends.from.transforms[0].variations![0];
    expect(foldIsIdentityOnImage(neutral, affine, BOUNDS.from)).toBe(true);
  });

  it("fades a fold OUT against the arrival's bound", () => {
    const affine = map({ position: [0.5, 0, 0] });
    const a = system([
      { ...affine, variations: [{ type: "boxfold", weight: 1 }] },
    ]);
    const ends = setAdmissibleEnds(a, system([affine]), { from: 1, to: 3 })!;
    const neutral = ends.to.transforms[0].variations![0];
    expect(foldIsIdentityOnImage(neutral, affine, 3)).toBe(true);
    expect(ends.from.transforms[0]).toBe(a.transforms[0]);
  });

  it("fades a one-sided fold final lens in from an identity map", () => {
    const lens = map({
      id: 9,
      scale: [1, 1, 1],
      variations: [{ type: "boxfold", weight: 1, boxLimit: 0.5 }],
    });
    const b = system([map()], { finalTransform: lens });
    const ends = setAdmissibleEnds(system([map()]), b, { from: 2, to: 2 })!;
    const from = ends.from.finalTransform!;
    expect(from.position).toEqual([0, 0, 0]);
    expect(from.scale).toEqual([1, 1, 1]);
    expect(from.variations![0].boxLimit).toBeCloseTo(
      SET_PATH_NEUTRAL_MARGIN * 2,
      12,
    );
    expect(ends.to.finalTransform).toBe(lens);
  });

  it("measures a 4D map's wall over its w row too", () => {
    const affine = map({ position: [0.1, 0, 0], w: { position: 1.2 } });
    const b = system([
      { ...affine, variations: [{ type: "boxfold", weight: 1 }] },
    ]);
    const ends = setAdmissibleEnds(system([affine]), b, { from: 1, to: 1 })!;
    const wall = ends.from.transforms[0].variations![0].boxLimit!;
    const m = composeAffine4(toTransform4(affine));
    const wRow = Math.hypot(m.m[12], m.m[13], m.m[14], m.m[15]);
    expect(wall).toBeCloseTo(SET_PATH_NEUTRAL_MARGIN * (1.2 + wRow), 12);
    // And the 4D image point never reaches the wall.
    const q = applyAffine4(m, 0, 0, 0, 1);
    expect(Math.abs(q[3])).toBeLessThan(wall);
  });
});

describe("setAdmissibleEnds: bounds are priced only when a fold needs them", () => {
  it("never calls a bounds function for a path of duplicates alone", () => {
    const a = system([map({ position: [0.5, 0, 0] })]);
    const b = system([
      map({ position: [0.5, 0, 0] }),
      map({ id: 1, position: [-0.5, 0, 0] }),
    ]);
    let calls = 0;
    const ends = setAdmissibleEnds(a, b, () => {
      calls++;
      return BOUNDS;
    });
    expect(ends).not.toBeNull();
    expect(calls).toBe(0);
  });

  it("calls a bounds function once for two one-sided folds", () => {
    const affine = map({ position: [0.5, 0, 0] });
    const folded = (t: Transform): Transform => ({
      ...t,
      variations: [{ type: "boxfold", weight: 1, boxLimit: 0.3 }],
    });
    const a = system([affine, { ...affine, id: 1 }]);
    const b = system([folded(affine), folded({ ...affine, id: 1 })]);
    let calls = 0;
    setAdmissibleEnds(a, b, () => {
      calls++;
      return BOUNDS;
    });
    expect(calls).toBe(1);
  });

  it("keeps the classic path when a fold needs bounds and none are priced", () => {
    const affine = map({ position: [0.5, 0, 0] });
    const a = system([affine]);
    const b = system([
      {
        ...affine,
        variations: [{ type: "boxfold", weight: 1, boxLimit: 0.3 }],
      },
    ]);
    expect(setAdmissibleEnds(a, b, () => null)).toBeNull();
  });
});
