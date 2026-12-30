import {
  MENGER_TWIST_DEFAULTS,
  mengerTwistAuthoredDimension,
  type MengerTwistAuthored,
} from "./menger-twist";
import {
  PRESET_MENGER_TWISTS,
  PRESET_SPHAIRAHEDRONS,
} from "../examples/presets-tables";
import { mulberry32 } from "./rng";
import {
  resolveSphairahedron,
  type SphairahedronAuthored,
} from "./sphairahedron";
import {
  crossSubjects,
  sphairahedronVariations,
  subjectIsWhole,
  varyCarve,
  type FromSecond,
  type SubjectDice,
} from "./subject-variation";

const dice = (seed: number, wild = false): SubjectDice => ({
  wild,
  geometry: mulberry32(seed),
  fourD: mulberry32(seed + 1000),
});

const SEEDS = Array.from({ length: 24 }, (_, seed) => seed);

describe("varying a Menger carve", () => {
  const carve = PRESET_MENGER_TWISTS.mengerCarve!();
  const carve4 = PRESET_MENGER_TWISTS.mengerCarve4!();
  const farthestTurn = (wild: boolean): number =>
    Math.max(
      ...SEEDS.flatMap((seed) =>
        varyCarve(carve, dice(seed, wild)).rotation!.map((angle, axis) =>
          Math.abs(angle - carve.rotation![axis]),
        ),
      ),
    );

  it("turns it a little, and any way when wild", () => {
    expect(farthestTurn(false)).toBeGreaterThan(0.2);
    expect(farthestTurn(false)).toBeLessThanOrEqual(0.25);
    expect(farthestTurn(true)).toBeGreaterThan(2);
  });

  it("varies the fourth dimension of one that has it, and gives it to no other", () => {
    const flat = { ...carve, w: { rotation: { xw: 0 }, offset: 0 } };
    for (const seed of SEEDS) {
      expect(varyCarve(carve4, dice(seed)).w).not.toEqual(carve4.w);
      const child = varyCarve(flat, dice(seed, true));
      expect(mengerTwistAuthoredDimension(child)).toBe(3);
    }
  });

  it("leaves alone what has no dice", () => {
    const flat = varyCarve(carve4, { ...dice(1), fourD: null });
    expect(flat.w).toEqual(carve4.w);
    expect(flat.rotation).not.toEqual(carve4.rotation);
    const deep = varyCarve(carve4, { ...dice(1), geometry: null });
    expect({ ...deep, w: null }).toEqual({ ...carve4, w: null });
    expect(deep.w).not.toEqual(carve4.w);
  });

  it("writes the turn that an absent one stands for, and nothing else", () => {
    const child = varyCarve({}, dice(1));
    expect(Object.keys(child)).toEqual(["rotation"]);
    child.rotation!.forEach((angle, axis) =>
      expect(
        Math.abs(angle - MENGER_TWIST_DEFAULTS.rotation[axis]),
      ).toBeLessThanOrEqual(0.25),
    );
  });

  it("leaves a refused block as it is", () => {
    const refused: MengerTwistAuthored = { levels: 99, rotation: [0, 1, 0] };
    expect(varyCarve(refused, dice(1))).toBe(refused);
  });
});

const PRESETS = Object.entries(PRESET_SPHAIRAHEDRONS).map(
  ([name, make]) => [name, make()] as const,
);

/** Most wild draws are lost, so many are made. */
const children = (
  block: SphairahedronAuthored,
  wild: boolean,
): SphairahedronAuthored[] => {
  const vary = sphairahedronVariations(block);
  return Array.from({ length: wild ? 80 : 24 }).flatMap(
    (_, seed) => vary(dice(seed, wild)) ?? [],
  );
};

/** The finite form of the tetrahedral families is a ball: the image of the
 * plane at height zero. */
const ballOf = ({ inversion }: SphairahedronAuthored) => {
  const { cx, cy, cz, cw = 0, r } = inversion as Record<string, number>;
  const radius = r ** 2 / (2 * cy);
  return { radius, center: [cx, cy - radius, cz, cw] };
};

describe("varying a sphairahedron", () => {
  it.each(PRESETS)("%s has whole children of its own kind", (_, block) => {
    for (const wild of [false, true]) {
      const all = children(block, wild);
      expect(all.length).toBeGreaterThan(0);
      for (const child of all) {
        expect(child).not.toEqual(block);
        expect(child.family).toBe(block.family);
        expect(subjectIsWhole({ sphairahedron: child })).toBe(true);
      }
    }
  });

  it.each([
    ["3D", PRESET_SPHAIRAHEDRONS.sphairaOrb!()],
    ["4D", PRESET_SPHAIRAHEDRONS.sphairaOrb4!()],
  ])("keeps the %s ball as large as it was, and near by", (_, block) => {
    const home = ballOf(block);
    for (const child of [false, true].flatMap((wild) =>
      children(block, wild),
    )) {
      const { radius, center } = ballOf(child);
      expect(Math.abs(radius / home.radius - 1)).toBeLessThan(0.02);
      const away = Math.hypot(...center.map((at, i) => at - home.center[i]));
      expect(away).toBeLessThan(0.51 * home.radius);
    }
  });

  it("leaves alone what has no dice", () => {
    const orb4 = PRESET_SPHAIRAHEDRONS.sphairaOrb4!();
    const vary = sphairahedronVariations(orb4);
    const flat = vary({ ...dice(1), fourD: null })!;
    expect(flat.inversion!.cw).toBe(orb4.inversion!.cw);
    expect(flat.inversion!.cx).not.toBe(orb4.inversion!.cx);
    const { cw, ...rest } = vary({ ...dice(1), geometry: null })!.inversion!;
    const { cw: before, ...unchanged } = orb4.inversion!;
    expect(rest).toEqual(unchanged);
    expect(cw).not.toBe(before);
    const terrain = PRESET_SPHAIRAHEDRONS.sphairaTerrain!();
    expect(
      sphairahedronVariations(terrain)({ ...dice(1), geometry: null }),
    ).toEqual(terrain);
  });

  it("gives an endless landscape other heights, and nothing else", () => {
    for (const child of children({ family: "cube1" }, false)) {
      expect(Object.keys(child).sort()).toEqual(["family", "za", "zb"]);
      expect(Math.abs(child.za! - 0.5)).toBeLessThanOrEqual(0.08);
      expect(Math.abs(child.zb! - 1)).toBeLessThanOrEqual(0.08);
    }
    // There is nothing of it to lose.
    expect(children({ family: "cube1" }, true)).toHaveLength(80);
  });

  it("finds nothing to vary in an endless plane", () => {
    const plane = { family: "tetra4" };
    expect(sphairahedronVariations(plane)(dice(1, true))).toEqual(plane);
  });

  it("leaves a refused block as it is", () => {
    const refused = { family: "cube1", za: 99 };
    expect(sphairahedronVariations(refused)(dice(1))).toBe(refused);
  });
});

describe("a shape that is lost", () => {
  it.each([
    [
      "turned inside out, from a centre within the solid",
      { family: "tetra333", inversion: { cx: 0, cy: -0.4, cz: 0, r: 0.6 } },
    ],
    [
      "cut off by the ball it is drawn within, from a centre close to the solid",
      {
        family: "prism2",
        z2: 1.587642423366197,
        inversion: {
          cx: -0.15929314410388984,
          cy: 1.2767201379958089,
          cz: 0.18535339042284327,
          r: 0.4322788223081793,
        },
      },
    ],
    [
      "too coarse to draw, with a face that is all but flat",
      {
        family: "cube4",
        za: 0.013189249148126692,
        zb: 0.5309111019596457,
        inversion: {
          cx: 0.4417681851114853,
          cy: 0.7847581157530725,
          cz: -0.6248923127993631,
          r: 0.6030907189286295,
        },
      },
    ],
    ["refused", { family: "cube1", za: 99 }],
  ])("is %s", (_, sphairahedron) => {
    expect(subjectIsWhole({ sphairahedron })).toBe(false);
  });

  it("is none of the presets", () => {
    for (const [, sphairahedron] of PRESETS)
      expect(subjectIsWhole({ sphairahedron })).toBe(true);
  });
});

/** Heads or tails for every trait, and the same again when asked again. */
const coin = (seed: number): FromSecond => {
  const rng = mulberry32(seed);
  const sides = new Map<string, boolean>();
  return (trait) => {
    if (!sides.has(trait)) sides.set(trait, rng() < 0.5);
    return sides.get(trait)!;
  };
};

describe("breeding two carves", () => {
  const a: MengerTwistAuthored = { levels: 4, rotation: [0.1, 0.2, 0.3] };
  const b: MengerTwistAuthored = {
    levels: 3,
    rotation: [1.1, 1.2, 1.3],
    offset: [0.5, 0.6, 0.7],
    w: { rotation: { xw: 0.4, yw: 0.5 }, offset: 0.6 },
  };

  it("takes each setting by itself from one of the two", () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const child = crossSubjects(
        { mengerTwist: a },
        { mengerTwist: b },
        coin(seed),
      )!.mengerTwist!;
      expect([a.levels, b.levels]).toContain(child.levels);
      child.rotation!.forEach((angle, axis) =>
        expect([a.rotation![axis], b.rotation![axis]]).toContain(angle),
      );
      child.offset!.forEach((at, axis) =>
        expect([0, b.offset![axis]]).toContain(at),
      );
      expect(b.w!.rotation).toMatchObject(child.w!.rotation!);
      seen.add(JSON.stringify(child));
    }
    expect(seen.size).toBeGreaterThan(SEEDS.length / 2);
  });

  it("has children with and without the fourth dimension that one parent has", () => {
    const dimensions = SEEDS.map((seed) =>
      mengerTwistAuthoredDimension(
        crossSubjects({ mengerTwist: a }, { mengerTwist: b }, coin(seed))!
          .mengerTwist!,
      ),
    );
    expect(new Set(dimensions)).toEqual(new Set([3, 4]));
  });

  it("writes nothing that both lack", () => {
    const [mengerTwist, bare] = [{ rotation: a.rotation }, {}];
    for (const seed of SEEDS) {
      const child = crossSubjects(
        { mengerTwist },
        { mengerTwist: bare },
        coin(seed),
      );
      expect(Object.keys(child!.mengerTwist!)).toEqual(["rotation"]);
    }
  });
});

describe("breeding two sphairahedra", () => {
  const cross = (
    a: SphairahedronAuthored,
    b: SphairahedronAuthored,
    fromSecond: FromSecond,
  ) =>
    crossSubjects({ sphairahedron: a }, { sphairahedron: b }, fromSecond)
      ?.sphairahedron ?? null;

  it("takes each height and axis by itself from one of the two", () => {
    const a = PRESET_SPHAIRAHEDRONS.sphairaQuasisphere!();
    const [b] = children(a, false);
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const child = cross(a, b, coin(seed));
      if (!child) continue;
      for (const key of ["za", "zb"] as const)
        expect([a[key], b[key]]).toContain(child[key]);
      for (const key of ["cx", "cy", "cz"] as const)
        expect([a.inversion![key], b.inversion![key]]).toContain(
          child.inversion![key],
        );
      expect(subjectIsWhole({ sphairahedron: child })).toBe(true);
      seen.add(JSON.stringify(child));
    }
    expect(seen.size).toBeGreaterThan(SEEDS.length / 2);
  });

  it("gives a mixed shape the size of the first parent", () => {
    const a = PRESET_SPHAIRAHEDRONS.sphairaOrb4!();
    const b = {
      ...a,
      inversion: { ...a.inversion, cx: 1, cy: 2.5, cw: 0.5, r: 9 },
    };
    const child = cross(a, b, (trait) => trait === "cy")!;
    expect(child.inversion).toMatchObject({ cx: 0, cy: 2.5, cz: 0, cw: 0 });
    expect(ballOf(child).radius).toBeCloseTo(ballOf(a).radius, 1);
  });

  it("keeps the size of the parent whose whole shape it has", () => {
    const a = PRESET_SPHAIRAHEDRONS.sphairaOrb!();
    const b = { ...a, inversion: { cx: 0.1, cy: 0.4, cz: 0, r: 0.5 } };
    expect(cross(a, b, () => true)).toEqual(b);
    expect(cross(a, b, () => false)).toEqual(a);
  });

  it("is finite where its first parent is", () => {
    const finite = PRESET_SPHAIRAHEDRONS.sphairaQuasisphere!();
    const endless = { family: "cube1", za: 0.45, zb: 0.95 };
    const all = SEEDS.map((seed) => cross(finite, endless, coin(seed))!);
    expect(all.every((child) => child.inversion)).toBe(true);
    expect(new Set(all.map((child) => child.za))).toEqual(new Set([0.5, 0.45]));
    for (const seed of SEEDS)
      expect(cross(endless, finite, coin(seed))!.inversion).toBeUndefined();
  });

  it("takes the finishes of the faces whole from one of the two", () => {
    const a = { family: "cube1", finishes: [{ metalness: 0.2 }, null] };
    const b = { family: "cube1", finishes: [null, { metalness: 0.9 }] };
    const all = SEEDS.map((seed) => cross(a, b, coin(seed))!.finishes);
    expect(new Set(all.map((finishes) => JSON.stringify(finishes)))).toEqual(
      new Set([a, b].map(({ finishes }) => JSON.stringify(finishes))),
    );
  });

  it("has no child that is lost", () => {
    const a = PRESET_SPHAIRAHEDRONS.sphairaOrb!();
    const b = { ...a, inversion: { cx: 0, cy: -0.4, cz: 0, r: 0.6 } };
    expect(resolveSphairahedron(b).ok).toBe(true);
    expect(cross(a, b, () => true)).toBeNull();
  });
});
