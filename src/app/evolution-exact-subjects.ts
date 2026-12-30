/** Exact crossover checks for the subject blocks: the schedule, depth band and
 * lift, the trap, the tiling and the verbatim subject-family blocks. */
import {
  MAX_SCHEDULE_DEPTH,
  MAX_TRANSFORMS,
} from "../fractal/chaos-game-prepare";
import {
  SHAPE_TRAP_MODES,
  type DepthLift,
  type HybridSchedule,
  type ShapeTrap,
} from "../fractal/types";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import { SHAPE_TRAP_GEOMETRY_LEVEL_MAX } from "../fractal/shape-trap";
import { TILING_GROUPS } from "../fractal/tiling";
import type { FiniteTilingSpec, LatticeTilingSpec } from "../fractal/tiling";
import { shape } from "./evolution-exact-shapes";
import { transform } from "./evolution-exact-transforms";
import {
  array,
  boolean,
  enumeration,
  finite,
  finiteOptional,
  object,
  required,
  tuple,
  type Fields,
} from "./evolution-exact-wire";

const SCHEDULE_FIELDS = {
  transforms: true,
  depth: true,
} satisfies Fields<HybridSchedule>;
const BAND_FIELDS = {
  minDepth: true,
  maxDepth: true,
} satisfies Fields<CondensationDepthBand>;
const TRAP_FIELDS = {
  shape: true,
  position: true,
  rotation: true,
  scale: true,
  mode: true,
  threshold: true,
  fade: true,
  geometry: true,
  geometryLevelMin: true,
  geometryLevelMax: true,
} satisfies Fields<ShapeTrap>;
const FINITE_TILING_FIELDS = {
  group: true,
  clip: true,
} satisfies Fields<FiniteTilingSpec>;
const LATTICE_TILING_FIELDS = {
  kind: true,
  cellScale: true,
  clip: true,
} satisfies Fields<LatticeTilingSpec>;
const TILING_FIELDS = {
  ...FINITE_TILING_FIELDS,
  ...LATTICE_TILING_FIELDS,
};

export function schedule(value: unknown, path: string): void {
  const block = object(value, path, SCHEDULE_FIELDS);
  const depth = finite(required(block, "depth", path), `${path}.depth`);
  if (!Number.isInteger(depth) || depth < 1 || depth > MAX_SCHEDULE_DEPTH) {
    throw new RangeError(`${path}.depth is outside the schedule cap`);
  }
  const transforms = array(
    required(block, "transforms", path),
    `${path}.transforms`,
  );
  if (transforms.length < 1 || transforms.length > MAX_TRANSFORMS) {
    throw new RangeError(`${path}.transforms has an invalid count`);
  }
  const ids = transforms.map(
    (item, index) => transform(item, `${path}.transforms[${index}]`, true).id,
  );
  if (new Set(ids).size !== ids.length)
    throw new TypeError(`${path}.transforms has duplicate ids`);
}

const DEPTH_LIFT_FIELDS = {
  z: true,
  w: true,
  inflateZ: true,
  inflateW: true,
} satisfies Fields<DepthLift>;

export function depthLift(value: unknown, path: string): void {
  const entry = object(value, path, DEPTH_LIFT_FIELDS);
  for (const key of ["z", "w", "inflateZ", "inflateW"] as const) {
    if (entry[key] !== undefined) finite(entry[key], `${path}.${key}`);
  }
}

export function band(value: unknown, path: string): void {
  const entry = object(value, path, BAND_FIELDS);
  const values: number[] = [];
  for (const key of ["minDepth", "maxDepth"] as const) {
    if (entry[key] === undefined) continue;
    const number = finite(entry[key], `${path}.${key}`);
    if (!Number.isSafeInteger(number) || number < 0) {
      throw new RangeError(`${path}.${key} must be a nonnegative safe integer`);
    }
    values.push(number);
  }
  if (values.length === 2 && values[0] > values[1]) {
    throw new RangeError(`${path} endpoints must be ordered`);
  }
}

export function trap(value: unknown, path: string): void {
  const entry = object(value, path, TRAP_FIELDS);
  shape(required(entry, "shape", path), `${path}.shape`);
  if (entry.position !== undefined)
    tuple(entry.position, 3, `${path}.position`);
  if (entry.rotation !== undefined)
    tuple(entry.rotation, 3, `${path}.rotation`);
  for (const key of ["scale", "threshold", "fade"] as const) {
    finiteOptional(entry, key, path);
  }
  if (entry.mode !== undefined)
    enumeration(entry.mode, SHAPE_TRAP_MODES, `${path}.mode`);
  if (entry.geometry !== undefined) boolean(entry.geometry, `${path}.geometry`);
  const levels: number[] = [];
  for (const key of ["geometryLevelMin", "geometryLevelMax"] as const) {
    if (entry[key] === undefined) continue;
    const level = finite(entry[key], `${path}.${key}`);
    if (
      !Number.isInteger(level) ||
      level < 0 ||
      level > SHAPE_TRAP_GEOMETRY_LEVEL_MAX
    ) {
      throw new RangeError(`${path}.${key} is outside its authored domain`);
    }
    levels.push(level);
  }
  if (levels.length === 2 && levels[0] > levels[1]) {
    throw new RangeError(`${path} geometry levels must be ordered`);
  }
}

/**
 * The sphere-inversion block is preserved VERBATIM, refused or not
 * (`persist-subjects.ts`'s `decodeSphereInversion`), so its only structural contract
 * is that it is a plain object of JSON values; field domains belong to
 * `resolveSphereInversion`, which refuses rather than throws.
 */
export function sphereInversionBlock(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  jsonValue(value, path, 0);
}

/**
 * The chain-twist block's verbatim twin: same contract, same reasoning —
 * `twist.ts`'s `resolveTwist` refuses rather than throws, so the crossover
 * carries the block through untouched.
 */
export function chainTwistBlock(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  jsonValue(value, path, 0);
}

/**
 * The Menger-carve block's verbatim twin: same contract, same reasoning —
 * `menger-twist.ts`'s `resolveMengerTwist` refuses rather than throws, so
 * the crossover carries the block through untouched.
 */
export function mengerTwistBlock(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  jsonValue(value, path, 0);
}

/**
 * The sphairahedron block's verbatim twin: same contract, same reasoning —
 * `sphairahedron.ts`'s `resolveSphairahedron` refuses rather than throws,
 * so the crossover carries the block through untouched.
 */
export function sphairahedronBlock(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  jsonValue(value, path, 0);
}

function jsonValue(value: unknown, path: string, depth: number): void {
  if (depth > 32) throw new RangeError(`${path} nests too deeply`);
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return;
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) {
      throw new TypeError(`${path} must be a plain array`);
    }
    value.forEach((item, index) => {
      jsonValue(item, `${path}[${index}]`, depth + 1);
    });
    return;
  }
  if (typeof value === "object") {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(`${path} must be a plain object`);
    }
    for (const [key, item] of Object.entries(value)) {
      jsonValue(item, `${path}.${key}`, depth + 1);
    }
    return;
  }
  throw new TypeError(`${path} must hold only JSON values`);
}

export function tiling(value: unknown, path: string): void {
  const entry = object(value, path, TILING_FIELDS);
  if (entry.kind === undefined) {
    if (entry.cellScale !== undefined) {
      throw new TypeError(`${path}.cellScale belongs only to a lattice`);
    }
    enumeration(required(entry, "group", path), TILING_GROUPS, `${path}.group`);
  } else {
    if (entry.kind !== "lattice") {
      throw new RangeError(`${path}.kind is not a supported tiling kind`);
    }
    if (entry.group !== undefined) {
      throw new TypeError(`${path}.group belongs only to finite tiling`);
    }
    const cellScale = finite(
      required(entry, "cellScale", path),
      `${path}.cellScale`,
    );
    if (cellScale < 1) {
      throw new RangeError(`${path}.cellScale must be >= 1`);
    }
  }
  if (entry.clip !== undefined) shape(entry.clip, `${path}.clip`);
}
