/**
 * Ingestion: indexed geometry in, one validated, frozen
 * {@link PreparedMeshAsset} with its area CDF out.
 */
import {
  isMeshAssetId,
  type MeshAssetId,
  type PreparedMeshAsset,
} from "./mesh-asset";
import { cacheMeshAcceleration, triangleCross } from "./mesh-bvh";
import { validateMeshSelfIntersections } from "./mesh-intersections";
import {
  validateMeshComponentOrientation,
  validateMeshVertexLinks,
  type MeshTopologyEdge,
} from "./mesh-topology";
import type { Vec3 } from "./types";

function freezeVertices(vertices: readonly Vec3[]): readonly Vec3[] {
  return Object.freeze(
    vertices.map((v) => Object.freeze([v[0], v[1], v[2]]) as Vec3),
  );
}

function freezeTriangles(
  triangles: readonly (readonly [number, number, number])[],
): readonly (readonly [number, number, number])[] {
  return Object.freeze(
    triangles.map((t): readonly [number, number, number] =>
      Object.freeze([t[0], t[1], t[2]]),
    ),
  );
}

/** Validate and prepare indexed geometry. Only untrusted input asks for the
 * self-intersection proof; see {@link ingestMeshAsset}. */
export function prepareMeshAsset(
  id: MeshAssetId,
  inputVertices: readonly Vec3[],
  inputTriangles: readonly (readonly [number, number, number])[],
  name: string | undefined,
  validateIntersections: boolean,
): PreparedMeshAsset {
  if (!isMeshAssetId(id))
    throw new RangeError(`invalid mesh asset id: ${String(id)}`);
  if (name !== undefined && (name.trim().length < 1 || name.length > 160)) {
    throw new RangeError("mesh asset name must contain 1..160 characters");
  }
  if (inputVertices.length < 4) {
    throw new RangeError("mesh asset needs at least four vertices");
  }
  if (inputTriangles.length < 4) {
    throw new RangeError("mesh asset needs at least four triangles");
  }
  const vertices = freezeVertices(inputVertices);
  for (const v of vertices) {
    if (
      !Number.isFinite(v[0]) ||
      !Number.isFinite(v[1]) ||
      !Number.isFinite(v[2])
    ) {
      throw new RangeError("mesh asset contains a non-finite vertex");
    }
  }
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let radius = 0;
  let coordinateMagnitude = 0;
  for (const v of vertices) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], v[axis]);
      max[axis] = Math.max(max[axis], v[axis]);
      coordinateMagnitude = Math.max(coordinateMagnitude, Math.abs(v[axis]));
    }
    radius = Math.max(radius, Math.hypot(v[0], v[1], v[2]));
  }
  const center: Vec3 = [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ];
  const triangles = freezeTriangles(inputTriangles);
  const cumulative = new Array<number>(triangles.length);
  const edges = new Map<string, MeshTopologyEdge>();
  const triangleKeys = new Set<string>();
  let totalArea = 0;
  for (let i = 0; i < triangles.length; i++) {
    const tri = triangles[i];
    const [ia, ib, ic] = tri;
    for (const index of tri) {
      if (!Number.isInteger(index) || index < 0 || index >= vertices.length) {
        throw new RangeError(`mesh triangle ${i} has an out-of-range index`);
      }
    }
    if (ia === ib || ib === ic || ic === ia) {
      throw new RangeError(`mesh triangle ${i} repeats a vertex`);
    }
    const triangleKey = [...tri].sort((a, b) => a - b).join(":");
    if (triangleKeys.has(triangleKey)) {
      throw new RangeError(
        `mesh triangle ${i} duplicates an existing triangle, including reversed winding`,
      );
    }
    triangleKeys.add(triangleKey);
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const cross = triangleCross(a, b, c);
    const twiceArea = Math.hypot(cross[0], cross[1], cross[2]);
    if (!(twiceArea > 1e-12)) {
      throw new RangeError(`mesh triangle ${i} is degenerate`);
    }
    totalArea += twiceArea / 2;
    cumulative[i] = totalArea;
    for (const [from, to] of [
      [ia, ib],
      [ib, ic],
      [ic, ia],
    ] as const) {
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      const key = `${lo}:${hi}`;
      const edge = edges.get(key) ?? { count: 0, direction: 0, faces: [] };
      edge.count++;
      edge.direction += from === lo ? 1 : -1;
      edge.faces.push(i);
      edges.set(key, edge);
    }
  }
  for (const [key, edge] of edges) {
    if (edge.count !== 2) {
      throw new RangeError(`mesh is not watertight at edge ${key}`);
    }
    if (edge.direction !== 0) {
      throw new RangeError(`mesh orientation disagrees at edge ${key}`);
    }
  }
  validateMeshVertexLinks(triangles, edges, vertices.length);
  validateMeshComponentOrientation(vertices, triangles, edges);
  const diagonal = Math.hypot(
    max[0] - min[0],
    max[1] - min[1],
    max[2] - min[2],
  );
  const intersectionEpsilon = Math.max(
    1e-12 * Math.max(1, diagonal),
    64 * Number.EPSILON * Math.max(1, coordinateMagnitude),
  );
  const validationAcceleration = validateIntersections
    ? validateMeshSelfIntersections(vertices, triangles, intersectionEpsilon)
    : null;
  Object.freeze(cumulative);
  Object.freeze(min);
  Object.freeze(max);
  Object.freeze(center);
  const prepared: PreparedMeshAsset = {
    id,
    ...(name === undefined ? {} : { name: name.trim() }),
    vertices,
    triangles,
    triangleCumulativeAreas: cumulative,
    totalArea,
    bounds: {
      min,
      max,
      center,
      radius,
    },
  };
  Object.freeze(prepared.bounds);
  Object.freeze(prepared);
  cacheMeshAcceleration(prepared, validationAcceleration);
  return prepared;
}

/** Validate untrusted indexed geometry completely, including bounded BVH
 * self-intersection detection, then derive the immutable shared sampler/SDF
 * source. Bundled factories use the same topology/orientation preparation but
 * skip that expensive final proof: their fixed geometry has independent
 * clearance fixtures and keeping its historical lazy-BVH startup matters. */
export function ingestMeshAsset(
  id: MeshAssetId,
  inputVertices: readonly Vec3[],
  inputTriangles: readonly (readonly [number, number, number])[],
  name?: string,
): PreparedMeshAsset {
  return prepareMeshAsset(id, inputVertices, inputTriangles, name, true);
}
