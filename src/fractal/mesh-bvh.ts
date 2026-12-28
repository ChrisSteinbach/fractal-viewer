/**
 * Per-triangle scalar geometry and the deterministic BVH over it, cached by
 * prepared-asset identity. Queries, validation and baking all read these.
 */
import type { PreparedMeshAsset } from "./mesh-asset";
import type { Vec3 } from "./types";

export function triangleCross(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  return [aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx];
}

/** Scalar triangle geometry cached by prepared-object identity. The bake's
 * hot path performs tens of millions of triangle probes at 64³; keeping
 * these edges here avoids both repeated subtraction and per-probe arrays. */
export interface PreparedTriangleGeometry {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  abx: number;
  aby: number;
  abz: number;
  acx: number;
  acy: number;
  acz: number;
}

export interface MeshBvhNode {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  /** Children for an internal node; -1 for a leaf. */
  left: number;
  right: number;
  /** Half-open range into `triangleOrder` for a leaf. */
  start: number;
  end: number;
}

export interface PreparedMeshAcceleration {
  readonly triangles: readonly PreparedTriangleGeometry[];
  readonly triangleOrder: Int32Array<ArrayBuffer>;
  readonly nodes: readonly MeshBvhNode[];
}

const TRIANGLE_GEOMETRY = new WeakMap<
  PreparedMeshAsset,
  readonly PreparedTriangleGeometry[]
>();

const MESH_ACCELERATION = new WeakMap<
  PreparedMeshAsset,
  PreparedMeshAcceleration
>();

const BVH_LEAF_TRIANGLES = 8;

export function prepareTriangleGeometry(
  vertices: readonly Vec3[],
  triangles: readonly (readonly [number, number, number])[],
): readonly PreparedTriangleGeometry[] {
  return triangles.map((tri) => {
    const a = vertices[tri[0]];
    const b = vertices[tri[1]];
    const c = vertices[tri[2]];
    return {
      ax: a[0],
      ay: a[1],
      az: a[2],
      bx: b[0],
      by: b[1],
      bz: b[2],
      cx: c[0],
      cy: c[1],
      cz: c[2],
      abx: b[0] - a[0],
      aby: b[1] - a[1],
      abz: b[2] - a[2],
      acx: c[0] - a[0],
      acy: c[1] - a[1],
      acz: c[2] - a[2],
    };
  });
}

export function triangleGeometry(
  mesh: PreparedMeshAsset,
): readonly PreparedTriangleGeometry[] {
  let prepared = TRIANGLE_GEOMETRY.get(mesh);
  if (!prepared) {
    prepared = prepareTriangleGeometry(mesh.vertices, mesh.triangles);
    TRIANGLE_GEOMETRY.set(mesh, prepared);
  }
  return prepared;
}

/** Build a deterministic median-split BVH. Stable triangle-index tie breaks
 * make the tree and all query results independent of engine sort stability. */
export function buildTriangleAcceleration(
  triangles: readonly PreparedTriangleGeometry[],
): PreparedMeshAcceleration {
  const order = Array.from({ length: triangles.length }, (_, i) => i);
  const nodes: MeshBvhNode[] = [];

  const build = (start: number, end: number): number => {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let centroidMinX = Infinity;
    let centroidMinY = Infinity;
    let centroidMinZ = Infinity;
    let centroidMaxX = -Infinity;
    let centroidMaxY = -Infinity;
    let centroidMaxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const tri = triangles[order[i]];
      minX = Math.min(minX, tri.ax, tri.bx, tri.cx);
      minY = Math.min(minY, tri.ay, tri.by, tri.cy);
      minZ = Math.min(minZ, tri.az, tri.bz, tri.cz);
      maxX = Math.max(maxX, tri.ax, tri.bx, tri.cx);
      maxY = Math.max(maxY, tri.ay, tri.by, tri.cy);
      maxZ = Math.max(maxZ, tri.az, tri.bz, tri.cz);
      const centroidX = tri.ax + tri.bx + tri.cx;
      const centroidY = tri.ay + tri.by + tri.cy;
      const centroidZ = tri.az + tri.bz + tri.cz;
      centroidMinX = Math.min(centroidMinX, centroidX);
      centroidMinY = Math.min(centroidMinY, centroidY);
      centroidMinZ = Math.min(centroidMinZ, centroidZ);
      centroidMaxX = Math.max(centroidMaxX, centroidX);
      centroidMaxY = Math.max(centroidMaxY, centroidY);
      centroidMaxZ = Math.max(centroidMaxZ, centroidZ);
    }

    const nodeIndex = nodes.length;
    const node: MeshBvhNode = {
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      left: -1,
      right: -1,
      start,
      end,
    };
    nodes.push(node);
    if (end - start <= BVH_LEAF_TRIANGLES) return nodeIndex;

    const spans = [
      centroidMaxX - centroidMinX,
      centroidMaxY - centroidMinY,
      centroidMaxZ - centroidMinZ,
    ];
    let axis = 0;
    if (spans[1] > spans[axis]) axis = 1;
    if (spans[2] > spans[axis]) axis = 2;
    const centroid = (triangleIndex: number): number => {
      const tri = triangles[triangleIndex];
      if (axis === 0) return tri.ax + tri.bx + tri.cx;
      if (axis === 1) return tri.ay + tri.by + tri.cy;
      return tri.az + tri.bz + tri.cz;
    };
    const sorted = order.slice(start, end).sort((a, b) => {
      const delta = centroid(a) - centroid(b);
      return delta === 0 ? a - b : delta;
    });
    order.splice(start, end - start, ...sorted);
    const middle = start + ((end - start) >> 1);
    node.left = build(start, middle);
    node.right = build(middle, end);
    node.start = -1;
    node.end = -1;
    return nodeIndex;
  };

  build(0, order.length);
  return {
    triangles,
    triangleOrder: Int32Array.from(order),
    nodes,
  };
}

function buildMeshAcceleration(
  mesh: PreparedMeshAsset,
): PreparedMeshAcceleration {
  return buildTriangleAcceleration(triangleGeometry(mesh));
}

export function meshAcceleration(
  mesh: PreparedMeshAsset,
): PreparedMeshAcceleration {
  let acceleration = MESH_ACCELERATION.get(mesh);
  if (!acceleration) {
    acceleration = buildMeshAcceleration(mesh);
    MESH_ACCELERATION.set(mesh, acceleration);
  }
  return acceleration;
}

/** Seed the identity caches with what preparation already built. Without a
 * validated tree only the triangles are stored and the BVH stays lazy. */
export function cacheMeshAcceleration(
  mesh: PreparedMeshAsset,
  validated: PreparedMeshAcceleration | null,
): void {
  if (validated) {
    TRIANGLE_GEOMETRY.set(mesh, validated.triangles);
    MESH_ACCELERATION.set(mesh, validated);
  } else {
    TRIANGLE_GEOMETRY.set(
      mesh,
      prepareTriangleGeometry(mesh.vertices, mesh.triangles),
    );
  }
}
