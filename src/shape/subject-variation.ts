/**
 * How a scene that is not made of maps is varied and bred: the Menger carve and
 * the sphairahedron. Such a scene keeps its maps, but they are not seen. Its
 * block is the shape, so that is what changes, and the maps stay as they are.
 *
 * A CARVE is a box with pieces taken out, and whole at every turn and offset.
 *
 * A SPHAIRAHEDRON is an endless landscape seen through its inversion sphere.
 * The centre of that sphere decides which part comes to the front, the radius
 * only how large the picture of it is. So a variation moves the centre, and the
 * radius follows to keep the size. The shape can be lost that way. A centre
 * inside the solid turns it inside out. From one very near to the solid, the
 * shape grows out of the ball that it is drawn within, or it has a face that is
 * too flat for a graphics card. None of these is a child.
 *
 * An absent turn of a carve and the absent heights of a sphairahedron stand for
 * those of the family. They are varied like any other, and written then: they
 * are what such a scene is about. Everything else that is absent stays so. How
 * deep a carve goes, a sphairahedron's family, whether it is finite, and how
 * many dimensions either has do not change.
 *
 * A bred child has each trait from one of its parents: every axis, height and
 * plane by itself, so that two relatives have more children than copies.
 */
import {
  MENGER_TWIST_DEFAULTS,
  resolveMengerTwist,
  type MengerTwistAuthored,
} from "./menger-twist";
import { mulberry32, uniform, type Rng } from "./rng";
import { buildSphairahedron } from "./sphairahedron-families";
import {
  makeSphairahedronScratch,
  sphairahedronContains,
} from "./sphairahedron-fold";
import {
  resolveSphairahedron,
  type SphairahedronAuthored,
} from "./sphairahedron";
import type { SphairahedronConstruction } from "./sphairahedron-geometry";
import { twistWIsNonTrivial } from "./twist";
import type { Rotation4 } from "./types";
import type { Vec3 } from "./vec";
import { wrapAngle } from "./vec";

interface Subject {
  mengerTwist?: MengerTwistAuthored | null;
  sphairahedron?: SphairahedronAuthored | null;
}

/** Which block a scene's shape is, if it is not its maps. */
export function subjectOf(scene: {
  readonly mengerTwist?: unknown;
  readonly sphairahedron?: unknown;
}): keyof Subject | null {
  if (scene.mengerTwist) return "mengerTwist";
  return scene.sphairahedron ? "sphairahedron" : null;
}

/** What two scenes have to have in common to have children. */
export function kindOfShape({ mengerTwist, sphairahedron }: Subject): string {
  if (mengerTwist) return "carve";
  return sphairahedron ? `sphairahedron ${sphairahedron.family}` : "maps";
}

/** What such a scene's shape is drawn by, with the absent settings filled in:
 * the same for two blocks that look the same. */
export function drawnSettings({
  mengerTwist,
  sphairahedron,
}: Subject): unknown {
  if (mengerTwist) {
    const carve = resolveMengerTwist(mengerTwist);
    return carve.ok ? carve.construction : mengerTwist;
  }
  const solid = resolveSphairahedron(sphairahedron!);
  if (!solid.ok) return sphairahedron;
  const { family, moduli, inversion } = solid.construction;
  return { family, moduli, inversion, finishes: sphairahedron!.finishes };
}

/** What a variation is drawn with. */
export interface SubjectDice {
  /** Far from the parent, and not only near it. */
  readonly wild: boolean;
  /** For how the shape is laid out in space, or null to leave that alone. */
  readonly geometry: Rng | null;
  /** The same for the fourth dimension. */
  readonly fourD: Rng | null;
}

/** Radians, and units of the box. A turn adds up from level to level. */
const CARVE_TURN = 0.25;
const CARVE_SHIFT = 0.08;
const WILD_CARVE_SHIFT = 0.2;

/** A refused block comes back as it is. */
export function varyCarve(
  block: MengerTwistAuthored,
  { wild, geometry, fourD }: SubjectDice,
): MengerTwistAuthored {
  if (!resolveMengerTwist(block).ok) return block;
  const turned = (angle: number, rng: Rng): number =>
    wild
      ? uniform(rng, -Math.PI, Math.PI)
      : wrapAngle(angle + uniform(rng, -CARVE_TURN, CARVE_TURN));
  const shift = wild ? WILD_CARVE_SHIFT : CARVE_SHIFT;
  const shifted = (at: number, rng: Rng): number =>
    at + uniform(rng, -shift, shift);
  const varied: MengerTwistAuthored = { ...block };
  if (geometry) {
    const { rotation = MENGER_TWIST_DEFAULTS.rotation, offset } = block;
    varied.rotation = rotation.map((angle) => turned(angle, geometry)) as Vec3;
    if (offset)
      varied.offset = offset.map((at) => shifted(at, geometry)) as Vec3;
  }
  // All zero, it is a carve of three dimensions, and has to stay one.
  if (fourD && block.w && twistWIsNonTrivial(block)) {
    const { rotation, offset } = block.w;
    varied.w = { ...block.w };
    if (rotation) {
      varied.w.rotation = Object.fromEntries(
        Object.entries(rotation).map(([plane, angle]) => [
          plane,
          turned(angle as number, fourD),
        ]),
      );
    }
    if (offset !== undefined) varied.w.offset = shifted(offset, fourD);
  }
  return varied;
}

const HEIGHTS = ["za", "zb", "z2"] as const;
const HEIGHT_SHIFT = 0.08;
/** What the families take lies within, and more: the rest is drawn again. */
const HEIGHT_SPAN = {
  za: [0, 1.25],
  zb: [0, 1.25],
  z2: [-2.45, 2.45],
} as const;
const HEIGHT_DRAWS = 40;

/** How far the centre of the inversion moves along each axis: at most so much of
 * its way to the solid, which is what turns the pattern, and at most so much of
 * the reach of the shape, which moves along. */
const CENTRE_SHIFT = { away: 0.4, reach: 0.3 };
const WILD_CENTRE_SHIFT = { away: 1, reach: 0.5 };

/** Where a shape is, and how far it reaches from there. */
interface Place {
  readonly center: readonly number[];
  readonly reach: number;
  /** From the centre of the inversion to the endless solid. */
  readonly away: number;
}

const DIRECTIONS = 400;
const HALVINGS = 12;
/** A face this much larger than the shape is all but flat, and the numbers of a
 * graphics card are too coarse to draw it. */
const FLAT = 1000;
/** Deeper than any centre lies above the solid. */
const DEEP = 1e4;
/** How far a child may lie from its parent, in reaches: the view stays put. */
const MAX_AWAY = 0.5;

const distance = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((v, axis) => v - b[axis]));

/** From a point outside the endless solid to where that comes nearest, or null
 * from a point inside. */
function toNearest(
  endless: SphairahedronConstruction,
  from: readonly number[],
): number[] | null {
  const { dim, foldCap } = endless;
  const scratch = makeSphairahedronScratch(dim, foldCap);
  const solidAt = (way: readonly number[], away: number): boolean =>
    sphairahedronContains(
      endless,
      from.map((at, axis) => at + away * way[axis]),
      scratch,
    );
  // Whatever lies deep enough is solid.
  let nearest: number[] = from.map((_, axis) => (axis === 1 ? -1 : 0));
  let away = 1;
  if (solidAt(nearest, 0)) return null;
  while (!solidAt(nearest, away) && away < DEEP) away *= 2;
  const rng = mulberry32(1);
  const ways = Array.from({ length: DIRECTIONS }, () => {
    const way = from.map(
      () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(rng() * 2 * Math.PI),
    );
    const length = Math.hypot(...way);
    return way.map((at) => at / length);
  });
  for (const way of [nearest, ...ways]) {
    if (!solidAt(way, away)) continue;
    let outside = 0;
    for (let i = 0; i < HALVINGS; i++) {
      const middle = (outside + away) / 2;
      if (solidAt(way, middle)) away = middle;
      else outside = middle;
    }
    nearest = way;
  }
  return nearest.map((at) => at * away);
}

/** Null where the shape is lost. An endless one never is, and it has no place.
 *
 * The far end of the endless solid comes to lie at the centre of the inversion,
 * and what was nearest to that centre is now the farthest from it. The shape
 * lies between the two. (Sampled points say little about that: the farther out,
 * the fewer there are.) */
function placeOf(construction: SphairahedronConstruction): Place | null {
  const { family, moduli, inversion, bound, foldFaces } = construction;
  if (!inversion) return { center: [], reach: 0, away: 0 };
  const near = toNearest(buildSphairahedron(family, moduli), inversion.c);
  if (!near) return null;
  const away = Math.hypot(...near);
  const reach = inversion.r ** 2 / (2 * away);
  const [center, end] = [1, 2].map((reaches) =>
    inversion.c.map((at, axis) => at + (near[axis] / away) * reaches * reach),
  );
  const isCutOff = distance(end, bound.center) > bound.radius;
  const isBlurred = foldFaces.some(
    ({ face }) => face.kind === "sphere" && face.sphere.r > FLAT * reach,
  );
  return isCutOff || isBlurred ? null : { center, reach, away };
}

function placeOfBlock(block: SphairahedronAuthored): Place | null {
  const resolution = resolveSphairahedron(block);
  return resolution.ok ? placeOf(resolution.construction) : null;
}

/** The block with the radius that makes the shape reach as far as it does at
 * home, or with its own. Null where the shape is lost or lies elsewhere. */
function settled(
  block: SphairahedronAuthored,
  home: Place | null,
  keepsSize = false,
): SphairahedronAuthored | null {
  const place = placeOfBlock(block);
  if (!place) return null;
  const { inversion } = block;
  if (!home || !inversion) return block;
  const { cx, cy, cz, cw = 0, r } = inversion as Required<typeof inversion>;
  // An inversion's radius scales its picture about its centre.
  const growth = keepsSize ? 1 : home.reach / place.reach;
  const center = place.center.map((at, axis) => {
    const from = [cx, cy, cz, cw][axis];
    return from + (at - from) * growth;
  });
  return distance(center, home.center) > MAX_AWAY * home.reach
    ? null
    : { ...block, inversion: { ...inversion, r: r * Math.sqrt(growth) } };
}

/** Whether the shape of such a scene is there to be seen. */
export function subjectIsWhole({
  mengerTwist,
  sphairahedron,
}: Subject): boolean {
  return mengerTwist
    ? resolveMengerTwist(mengerTwist).ok
    : !!sphairahedron && placeOfBlock(sphairahedron) !== null;
}

/** The variations of one block. Each draw gives one, or null when the shape was
 * lost. A refused block comes back as it is. */
export function sphairahedronVariations(
  block: SphairahedronAuthored,
): (dice: SubjectDice) => SphairahedronAuthored | null {
  const parent = resolveSphairahedron(block);
  if (!parent.ok) return () => block;
  const { moduli, dim, inversion } = parent.construction;
  const heights = HEIGHTS.filter((key) => moduli[key] !== undefined);
  const home = placeOf(parent.construction);

  return ({ wild, geometry, fourD }) => {
    const varied: SphairahedronAuthored = { ...block };
    if (geometry && heights.length > 0) {
      let draws = 0;
      do {
        if (++draws > HEIGHT_DRAWS) return null;
        for (const key of heights) {
          const [least, most] = HEIGHT_SPAN[key];
          varied[key] = wild
            ? uniform(geometry, least, most)
            : moduli[key]! + uniform(geometry, -HEIGHT_SHIFT, HEIGHT_SHIFT);
        }
      } while (!resolveSphairahedron({ ...varied, inversion: undefined }).ok);
    }
    if (inversion) {
      const { away, reach } = home ?? { away: inversion.r, reach: inversion.r };
      const most = wild ? WILD_CENTRE_SHIFT : CENTRE_SHIFT;
      const shift = Math.min(most.away * away, most.reach * reach);
      const moved = { ...block.inversion };
      if (geometry) {
        (["cx", "cy", "cz"] as const).forEach((key, axis) => {
          moved[key] = inversion.c[axis] + uniform(geometry, -shift, shift);
        });
      }
      if (fourD && dim === 4) {
        moved.cw = inversion.c[3] + uniform(fourD, -shift, shift);
      }
      varied.inversion = moved;
    }
    return settled(varied, geometry && home);
  };
}

/** Whether a trait of a child is its second parent's, and not its first's. */
export type FromSecond = (trait: string) => boolean;

function crossCarves(
  a: MengerTwistAuthored,
  b: MengerTwistAuthored,
  fromSecond: FromSecond,
): MengerTwistAuthored {
  const from = (trait: string): MengerTwistAuthored =>
    fromSecond(trait) ? b : a;
  const { levels } = from("levels");
  const child: MengerTwistAuthored = levels === undefined ? {} : { levels };
  for (const field of ["rotation", "offset"] as const) {
    if (!a[field] && !b[field]) continue;
    const absent = MENGER_TWIST_DEFAULTS[field];
    child[field] = absent.map(
      (_, axis) => (from(`${field} ${axis}`)[field] ?? absent)[axis],
    ) as Vec3;
  }
  if (a.w || b.w) {
    const rotation: Rotation4 = {};
    const planes = { ...a.w?.rotation, ...b.w?.rotation };
    for (const plane of Object.keys(planes) as (keyof Rotation4)[]) {
      const angle = from(plane).w?.rotation?.[plane];
      if (angle !== undefined) rotation[plane] = angle;
    }
    const offset = from("offset w").w?.offset;
    child.w = offset === undefined ? { rotation } : { rotation, offset };
  }
  return child;
}

const CENTRE = ["cx", "cy", "cz", "cw"] as const;

function crossSphairahedra(
  a: SphairahedronAuthored,
  b: SphairahedronAuthored,
  fromSecond: FromSecond,
): SphairahedronAuthored | null {
  const parents = [resolveSphairahedron(a), resolveSphairahedron(b)];
  const [first, second] = parents.map((parent) =>
    parent.ok ? parent.construction : null,
  );
  if (!first || !second) return null;
  const from = (trait: string): SphairahedronConstruction =>
    fromSecond(trait) ? second : first;

  const child: SphairahedronAuthored = { family: a.family };
  const heights = HEIGHTS.filter(
    (key) => a[key] !== undefined || b[key] !== undefined,
  );
  for (const key of heights) child[key] = from(key).moduli[key];
  const { finishes } = fromSecond("finishes") ? b : a;
  if (finishes) child.finishes = finishes;

  // Whether it is finite goes with the view, and so with the first parent.
  if (!first.inversion) return settled(child, null);
  const centre = first.inversion.c.map((at, axis) =>
    fromSecond(CENTRE[axis]) ? (second.inversion?.c[axis] ?? at) : at,
  );
  // The size goes with the shape: a child of one parent's shape has its size.
  const twin = [first, second].find(
    ({ moduli, inversion }) =>
      heights.every((key) => child[key] === moduli[key]) &&
      centre.every((at, axis) => at === inversion?.c[axis]),
  );
  child.inversion = {
    ...Object.fromEntries(centre.map((at, axis) => [CENTRE[axis], at])),
    r: (twin ?? first).inversion!.r,
  };
  return settled(child, placeOf(first), twin !== undefined);
}

/** A child of two scenes of one kind ({@link kindOfShape}), or null when its
 * shape was lost. */
export function crossSubjects(
  a: Subject,
  b: Subject,
  fromSecond: FromSecond,
): Subject | null {
  if (a.mengerTwist && b.mengerTwist) {
    return {
      mengerTwist: crossCarves(a.mengerTwist, b.mengerTwist, fromSecond),
    };
  }
  const sphairahedron =
    a.sphairahedron &&
    b.sphairahedron &&
    crossSphairahedra(a.sphairahedron, b.sphairahedron, fromSecond);
  return sphairahedron ? { sphairahedron } : null;
}
