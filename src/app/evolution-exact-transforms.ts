/** Exact crossover checks for one map: a transform, the final transform or a
 * schedule's B map, with its 4D extension. */
import { MAX_TRANSFORMS } from "../fractal/chaos-game";
import {
  VARIATION_TYPES,
  type Affine,
  type SurfaceFinish,
  type Transform,
  type WExtension,
  type WPostExtension,
} from "../fractal/types";
import {
  SURFACE_PATTERN_AXES,
  SURFACE_PATTERN_KINDS,
  type SurfacePattern,
} from "../fractal/surface-pattern";
import {
  MAX_W_ANGLE,
  MAX_W_SCALE,
  MAX_W_SHEAR,
  MIN_W_ANGLE,
  MIN_W_SHEAR,
} from "./state";
import { shape } from "./evolution-exact-shapes";
import { variation } from "./evolution-exact-variations";
import {
  array,
  enumeration,
  finite,
  finiteOptional,
  object,
  required,
  tuple,
  type Fields,
} from "./evolution-exact-wire";

const FINISH_FIELDS = {
  specular: true,
  shininess: true,
  metalness: true,
  reflect: true,
  transmit: true,
  reflectionTint: true,
} satisfies Fields<SurfaceFinish>;
const PATTERN_FIELDS = {
  kind: true,
  axis: true,
  scale: true,
  strength: true,
} satisfies Fields<SurfacePattern>;
const W_FIELDS = {
  position: true,
  scale: true,
  rotation: true,
  shear: true,
  post: true,
} satisfies Fields<WExtension>;
const W_POST_FIELDS = {
  position: true,
  scale: true,
  rotation: true,
  shear: true,
} satisfies Fields<WPostExtension>;
const W_PLANE_FIELDS = {
  xw: true,
  yw: true,
  zw: true,
} satisfies Fields<NonNullable<WExtension["rotation"]>>;
const POST_AFFINE_FIELDS = {
  m: true,
  t: true,
} satisfies Fields<Affine>;
const TRANSFORM_FIELDS = {
  id: true,
  position: true,
  rotation: true,
  scale: true,
  weight: true,
  colorIndex: true,
  colorSpeed: true,
  opacity: true,
  shear: true,
  variations: true,
  post: true,
  w: true,
  chaos: true,
  finish: true,
  surfacePattern: true,
  emitter: true,
} satisfies Fields<Transform>;

function finish(value: unknown, path: string): void {
  const entry = object(value, path, FINISH_FIELDS);
  for (const key of Object.keys(FINISH_FIELDS))
    finiteOptional(entry, key, path);
}

function pattern(value: unknown, path: string): void {
  const entry = object(value, path, PATTERN_FIELDS);
  enumeration(
    required(entry, "kind", path),
    SURFACE_PATTERN_KINDS,
    `${path}.kind`,
  );
  enumeration(
    required(entry, "axis", path),
    SURFACE_PATTERN_AXES,
    `${path}.axis`,
  );
  finiteOptional(entry, "scale", path);
  finiteOptional(entry, "strength", path);
}

function wPlanes(value: unknown, path: string, min: number, max: number): void {
  const planes = object(value, path, W_PLANE_FIELDS);
  for (const key of Object.keys(W_PLANE_FIELDS)) {
    if (planes[key] === undefined) continue;
    const number = finite(planes[key], `${path}.${key}`);
    if (number < min || number > max) {
      throw new RangeError(`${path}.${key} is outside its authored domain`);
    }
  }
}

function wExtension(value: unknown, path: string): void {
  const w = object(value, path, W_FIELDS);
  wChannels(w, path);
  // The post's w-plane block shares the four channels' domains.
  if (w.post !== undefined) {
    wChannels(object(w.post, `${path}.post`, W_POST_FIELDS), `${path}.post`);
  }
}

function wChannels(w: Record<string, unknown>, path: string): void {
  if (w.position !== undefined) finite(w.position, `${path}.position`);
  if (w.scale !== undefined) {
    const scale = finite(w.scale, `${path}.scale`);
    if (Math.abs(scale) > MAX_W_SCALE) {
      throw new RangeError(`${path}.scale is outside its authored domain`);
    }
  }
  if (w.rotation !== undefined) {
    wPlanes(w.rotation, `${path}.rotation`, MIN_W_ANGLE, MAX_W_ANGLE);
  }
  if (w.shear !== undefined) {
    wPlanes(w.shear, `${path}.shear`, MIN_W_SHEAR, MAX_W_SHEAR);
  }
}

/** A {@link Transform.post} affine: `{ m: 9 finite numbers, t: 3 finite
 * numbers }` — `affine.ts`'s `Affine` shape, validated structurally (the
 * identity test is persist's encode-side concern; here any well-formed
 * affine is accepted). */
function postAffine(value: unknown, path: string): void {
  const entry = object(value, path, POST_AFFINE_FIELDS);
  tuple(required(entry, "m", path), 9, `${path}.m`);
  tuple(required(entry, "t", path), 3, `${path}.t`);
  for (let i = 0; i < 9; i++) {
    finite((entry.m as unknown[])[i], `${path}.m[${i}]`);
  }
  for (let i = 0; i < 3; i++) {
    finite((entry.t as unknown[])[i], `${path}.t[${i}]`);
  }
}

export function transform(
  value: unknown,
  path: string,
  scheduleTransform = false,
): Transform {
  const entry = object(value, path, TRANSFORM_FIELDS);
  const id = finite(required(entry, "id", path), `${path}.id`);
  if (!Number.isSafeInteger(id))
    throw new TypeError(`${path}.id must be a safe integer`);
  tuple(required(entry, "position", path), 3, `${path}.position`);
  tuple(required(entry, "rotation", path), 3, `${path}.rotation`);
  tuple(required(entry, "scale", path), 3, `${path}.scale`);
  if (entry.shear !== undefined) tuple(entry.shear, 3, `${path}.shear`);
  if (entry.weight !== undefined) {
    const weight = finite(entry.weight, `${path}.weight`);
    if (weight < 0.0001 || weight > 10000) {
      throw new RangeError(`${path}.weight is outside its authored domain`);
    }
  }
  if (scheduleTransform) {
    for (const key of Object.keys(entry)) {
      if (
        !["id", "position", "rotation", "scale", "shear", "weight"].includes(
          key,
        )
      ) {
        throw new TypeError(`${path}.${key} is not allowed in schedule B`);
      }
    }
    return value as Transform;
  }
  for (const key of ["colorIndex", "colorSpeed", "opacity"] as const) {
    if (entry[key] === undefined) continue;
    const number = finite(entry[key], `${path}.${key}`);
    if (number < 0 || number > 1) {
      throw new RangeError(`${path}.${key} is outside its authored domain`);
    }
  }
  if (entry.variations !== undefined) {
    const variations = array(entry.variations, `${path}.variations`);
    if (variations.length > VARIATION_TYPES.length) {
      throw new RangeError(`${path}.variations exceeds the variation cap`);
    }
    variations.forEach((item, index) =>
      variation(item, `${path}.variations[${index}]`),
    );
  }
  if (entry.post !== undefined) postAffine(entry.post, `${path}.post`);
  if (entry.w !== undefined) wExtension(entry.w, `${path}.w`);
  if (entry.chaos !== undefined) {
    const chaos = array(entry.chaos, `${path}.chaos`);
    if (chaos.length > MAX_TRANSFORMS) {
      throw new RangeError(`${path}.chaos exceeds the document cap`);
    }
    chaos.forEach((item, index) => {
      finite(item, `${path}.chaos[${index}]`);
    });
  }
  if (entry.finish !== undefined) finish(entry.finish, `${path}.finish`);
  if (entry.surfacePattern !== undefined)
    pattern(entry.surfacePattern, `${path}.surfacePattern`);
  if (entry.emitter !== undefined) shape(entry.emitter, `${path}.emitter`);
  return value as Transform;
}
