/** Exact crossover checks for a shape spec: emitters, the trap and the tiling
 * clip. */
import { MAX_SHAPE_PARTS } from "../fractal/shapes";
import type {
  ShapePart,
  ShapePose,
  ShapePrimitive,
  ShapeSpec,
} from "../fractal/types";
import { isMeshAssetId } from "../fractal/mesh-asset";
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

const SHAPE_FIELDS = { parts: true } satisfies Fields<ShapeSpec>;
const SHAPE_PART_FIELDS = {
  primitive: true,
  combine: true,
  pose: true,
} satisfies Fields<ShapePart>;
const SHAPE_POSE_FIELDS = {
  offset: true,
  rotate: true,
  scale: true,
} satisfies Fields<ShapePose>;
type SpherePrimitive = Extract<ShapePrimitive, { kind: "sphere" }>;
type BoxPrimitive = Extract<ShapePrimitive, { kind: "box" }>;
type TorusPrimitive = Extract<ShapePrimitive, { kind: "torus" }>;
type CapsulePrimitive = Extract<ShapePrimitive, { kind: "capsule" }>;
type MeshPrimitive = Extract<ShapePrimitive, { kind: "mesh" }>;
type GearPrimitive = Extract<ShapePrimitive, { kind: "gear" }>;
const SPHERE_FIELDS = {
  kind: true,
  radius: true,
} satisfies Fields<SpherePrimitive>;
const BOX_FIELDS = { kind: true, half: true } satisfies Fields<BoxPrimitive>;
const TORUS_FIELDS = {
  kind: true,
  major: true,
  minor: true,
} satisfies Fields<TorusPrimitive>;
const CAPSULE_FIELDS = {
  kind: true,
  a: true,
  b: true,
  radius: true,
} satisfies Fields<CapsulePrimitive>;
const MESH_FIELDS = {
  kind: true,
  meshId: true,
} satisfies Fields<MeshPrimitive>;
const GEAR_FIELDS = {
  kind: true,
  teeth: true,
  radius: true,
  tooth: true,
  hole: true,
  halfHeight: true,
} satisfies Fields<GearPrimitive>;

function shapePose(value: unknown, path: string): void {
  const pose = object(value, path, SHAPE_POSE_FIELDS);
  if (pose.offset !== undefined) tuple(pose.offset, 3, `${path}.offset`);
  if (pose.rotate !== undefined) tuple(pose.rotate, 3, `${path}.rotate`);
  finiteOptional(pose, "scale", path);
}

function primitive(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  const kind = (value as Record<string, unknown>).kind;
  switch (kind) {
    case "sphere": {
      const entry = object(value, path, SPHERE_FIELDS);
      finite(required(entry, "radius", path), `${path}.radius`);
      return;
    }
    case "box": {
      const entry = object(value, path, BOX_FIELDS);
      tuple(required(entry, "half", path), 3, `${path}.half`);
      return;
    }
    case "torus": {
      const entry = object(value, path, TORUS_FIELDS);
      finite(required(entry, "major", path), `${path}.major`);
      finite(required(entry, "minor", path), `${path}.minor`);
      return;
    }
    case "capsule": {
      const entry = object(value, path, CAPSULE_FIELDS);
      tuple(required(entry, "a", path), 3, `${path}.a`);
      tuple(required(entry, "b", path), 3, `${path}.b`);
      finite(required(entry, "radius", path), `${path}.radius`);
      return;
    }
    case "gear": {
      const entry = object(value, path, GEAR_FIELDS);
      finite(required(entry, "teeth", path), `${path}.teeth`);
      finite(required(entry, "radius", path), `${path}.radius`);
      tuple(required(entry, "tooth", path), 2, `${path}.tooth`);
      finite(required(entry, "hole", path), `${path}.hole`);
      finite(required(entry, "halfHeight", path), `${path}.halfHeight`);
      return;
    }
    case "mesh": {
      const entry = object(value, path, MESH_FIELDS);
      const meshId = required(entry, "meshId", path);
      if (typeof meshId !== "string" || !isMeshAssetId(meshId)) {
        throw new TypeError(`${path}.meshId is invalid`);
      }
      return;
    }
    default:
      throw new TypeError(`${path}.kind has an invalid value`);
  }
}

export function shape(value: unknown, path: string): void {
  const spec = object(value, path, SHAPE_FIELDS);
  const parts = array(required(spec, "parts", path), `${path}.parts`);
  if (parts.length < 1 || parts.length > MAX_SHAPE_PARTS) {
    throw new RangeError(`${path}.parts exceeds the shape-part cap`);
  }
  parts.forEach((value, index) => {
    const partPath = `${path}.parts[${index}]`;
    const part = object(value, partPath, SHAPE_PART_FIELDS);
    primitive(required(part, "primitive", partPath), `${partPath}.primitive`);
    const combine = enumeration(
      required(part, "combine", partPath),
      ["union", "intersect"],
      `${partPath}.combine`,
    );
    if (index === 0 && combine !== "union") {
      throw new RangeError(`${partPath}.combine must be union`);
    }
    if (part.pose !== undefined) shapePose(part.pose, `${partPath}.pose`);
  });
}
