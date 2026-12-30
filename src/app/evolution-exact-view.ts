/** Exact crossover checks for the two saved poses: the 3D camera and the 4D
 * turn and slice. */
import {
  MAX_CAMERA_FOV,
  MAX_PHI,
  MAX_RADIUS,
  MIN_DEEP_ZOOM_FOV,
  MIN_PHI,
  MIN_RADIUS,
  type CameraPose,
} from "../view/orbit";
import type { FourDPose } from "../view/four-d-view";
import type { RotorPair } from "../view/rotor4";
import { CAMERA_TARGET_LIMIT } from "./persist-view";
import {
  boolean,
  finite,
  object,
  required,
  tuple,
  type Fields,
} from "./evolution-exact-wire";

const CAMERA_FIELDS = {
  target: true,
  radius: true,
  theta: true,
  phi: true,
  fov: true,
  infiniteZoom: true,
  roll: true,
} satisfies Fields<CameraPose>;
const ROTOR_FIELDS = { p: true, q: true } satisfies Fields<RotorPair>;
const FOUR_D_FIELDS = {
  pair: true,
  sliceOn: true,
  sliceCenter: true,
  sliceW: true,
  sliceAnchor: true,
  sliceThickness: true,
  sliceRelColor: true,
} satisfies Fields<FourDPose>;

export function camera(value: unknown, path: string): void {
  const entry = object(value, path, CAMERA_FIELDS);
  const target = tuple(required(entry, "target", path), 3, `${path}.target`);
  if (target.some((component) => Math.abs(component) > CAMERA_TARGET_LIMIT)) {
    throw new RangeError(`${path}.target is outside its document domain`);
  }
  const radius = finite(required(entry, "radius", path), `${path}.radius`);
  if (radius < MIN_RADIUS || radius > MAX_RADIUS) {
    throw new RangeError(`${path}.radius is outside its authored domain`);
  }
  finite(required(entry, "theta", path), `${path}.theta`);
  const phi = finite(required(entry, "phi", path), `${path}.phi`);
  if (phi < MIN_PHI || phi > MAX_PHI) {
    throw new RangeError(`${path}.phi is outside its authored domain`);
  }
  if (entry.fov !== undefined) {
    const fov = finite(entry.fov, `${path}.fov`);
    if (fov < MIN_DEEP_ZOOM_FOV || fov > MAX_CAMERA_FOV) {
      throw new RangeError(`${path}.fov is outside its authored domain`);
    }
  }
  if (entry.roll !== undefined) {
    const roll = finite(entry.roll, `${path}.roll`);
    if (roll <= -Math.PI || roll > Math.PI) {
      throw new RangeError(`${path}.roll is outside its authored domain`);
    }
  }
  if (entry.infiniteZoom !== undefined) {
    boolean(entry.infiniteZoom, `${path}.infiniteZoom`);
  }
}

export function fourD(value: unknown, path: string): void {
  const entry = object(value, path, FOUR_D_FIELDS);
  const pair = object(
    required(entry, "pair", path),
    `${path}.pair`,
    ROTOR_FIELDS,
  );
  for (const key of Object.keys(ROTOR_FIELDS)) {
    const half = tuple(
      required(pair, key, `${path}.pair`),
      4,
      `${path}.pair.${key}`,
    );
    const norm = Math.hypot(...half);
    if (norm < 1e-6 || Math.abs(norm - 1) > 1e-6) {
      throw new RangeError(
        `${path}.pair.${key} must be a normalized quaternion`,
      );
    }
  }
  boolean(required(entry, "sliceOn", path), `${path}.sliceOn`);
  const center = finite(
    required(entry, "sliceCenter", path),
    `${path}.sliceCenter`,
  );
  if (center < -1 || center > 1)
    throw new RangeError(`${path}.sliceCenter is outside its authored domain`);
  // The world hyperplane is optional (absent means the normalized reading is
  // all the pose has) and carries no authored domain of its own: it is a
  // world coordinate, bounded by whatever cloud resolves it.
  if (entry.sliceW !== undefined) finite(entry.sliceW, `${path}.sliceW`);
  if (entry.sliceAnchor !== undefined)
    tuple(entry.sliceAnchor, 4, `${path}.sliceAnchor`);
  const thickness = finite(
    required(entry, "sliceThickness", path),
    `${path}.sliceThickness`,
  );
  if (thickness < 0 || thickness > 0.5) {
    throw new RangeError(
      `${path}.sliceThickness is outside its authored domain`,
    );
  }
  boolean(required(entry, "sliceRelColor", path), `${path}.sliceRelColor`);
}
