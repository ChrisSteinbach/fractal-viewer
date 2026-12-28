/**
 * Closed-2-manifold checks past edge counting: one face fan per vertex, and
 * outward orientation for every shell.
 */
import type { Vec3 } from "./types";

export interface MeshTopologyEdge {
  count: number;
  direction: number;
  faces: number[];
}

export function topologyEdgeKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

/** Edge-manifoldness alone does not exclude two closed face fans meeting at
 * one vertex. Walk each vertex's incident faces through the two edges that
 * contain that vertex; a valid closed 2-manifold has exactly one fan. */
export function validateMeshVertexLinks(
  triangles: readonly (readonly [number, number, number])[],
  edges: ReadonlyMap<string, MeshTopologyEdge>,
  vertexCount: number,
): void {
  const incidentFaces = Array.from(
    { length: vertexCount },
    () => [] as number[],
  );
  triangles.forEach((triangle, face) => {
    incidentFaces[triangle[0]].push(face);
    incidentFaces[triangle[1]].push(face);
    incidentFaces[triangle[2]].push(face);
  });
  for (let vertex = 0; vertex < incidentFaces.length; vertex++) {
    const incident = incidentFaces[vertex];
    if (incident.length === 0) continue;
    const incidentSet = new Set(incident);
    const visited = new Set<number>();
    const pending = [incident[0]];
    while (pending.length > 0) {
      const face = pending.pop()!;
      if (visited.has(face)) continue;
      visited.add(face);
      const triangle = triangles[face];
      const at = triangle.indexOf(vertex);
      const before = triangle[(at + 2) % 3];
      const after = triangle[(at + 1) % 3];
      for (const neighbour of [before, after]) {
        const edge = edges.get(topologyEdgeKey(vertex, neighbour));
        if (!edge || edge.faces.length !== 2) continue;
        const other = edge.faces[0] === face ? edge.faces[1] : edge.faces[0];
        if (incidentSet.has(other) && !visited.has(other)) pending.push(other);
      }
    }
    if (visited.size !== incident.length) {
      throw new RangeError(
        `mesh has a non-manifold bow-tie vertex link at vertex ${vertex}`,
      );
    }
  }
}

function unionFindRoot(parents: Int32Array, index: number): number {
  let root = index;
  while (parents[root] !== root) root = parents[root];
  let cursor = index;
  while (parents[cursor] !== cursor) {
    const next = parents[cursor];
    parents[cursor] = root;
    cursor = next;
  }
  return root;
}

function unionFindJoin(parents: Int32Array, a: number, b: number): void {
  const rootA = unionFindRoot(parents, a);
  const rootB = unionFindRoot(parents, b);
  if (rootA === rootB) return;
  if (rootA < rootB) parents[rootB] = rootA;
  else parents[rootA] = rootB;
}

/** Check outward orientation independently for every edge-connected shell.
 * The translated determinant avoids the catastrophic cancellation of an
 * origin-based volume for a small mesh far from the origin; Neumaier's
 * correction keeps a large triangle count from hiding a negative component. */
export function validateMeshComponentOrientation(
  vertices: readonly Vec3[],
  triangles: readonly (readonly [number, number, number])[],
  edges: ReadonlyMap<string, MeshTopologyEdge>,
): void {
  const parents = Int32Array.from({ length: triangles.length }, (_, i) => i);
  for (const edge of edges.values()) {
    unionFindJoin(parents, edge.faces[0], edge.faces[1]);
  }
  const components = new Map<number, number[]>();
  for (let face = 0; face < triangles.length; face++) {
    const root = unionFindRoot(parents, face);
    const component = components.get(root) ?? [];
    component.push(face);
    components.set(root, component);
  }
  let componentIndex = 0;
  for (const faces of components.values()) {
    const lo: Vec3 = [Infinity, Infinity, Infinity];
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const face of faces) {
      for (const vertexIndex of triangles[face]) {
        const vertex = vertices[vertexIndex];
        for (let axis = 0; axis < 3; axis++) {
          lo[axis] = Math.min(lo[axis], vertex[axis]);
          hi[axis] = Math.max(hi[axis], vertex[axis]);
        }
      }
    }
    const origin: Vec3 = [
      (lo[0] + hi[0]) / 2,
      (lo[1] + hi[1]) / 2,
      (lo[2] + hi[2]) / 2,
    ];
    let sum = 0;
    let correction = 0;
    for (const face of faces) {
      const triangle = triangles[face];
      const a = vertices[triangle[0]];
      const b = vertices[triangle[1]];
      const c = vertices[triangle[2]];
      const ax = a[0] - origin[0];
      const ay = a[1] - origin[1];
      const az = a[2] - origin[2];
      const bx = b[0] - origin[0];
      const by = b[1] - origin[1];
      const bz = b[2] - origin[2];
      const cx = c[0] - origin[0];
      const cy = c[1] - origin[1];
      const cz = c[2] - origin[2];
      const term =
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx);
      const next = sum + term;
      correction +=
        Math.abs(sum) >= Math.abs(term) ? sum - next + term : term - next + sum;
      sum = next;
    }
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const tolerance = Math.max(
      1e-12,
      512 * Number.EPSILON * faces.length * span ** 3,
    );
    if (!(sum + correction > tolerance)) {
      throw new RangeError(
        `mesh component ${componentIndex} faces must have outward, positive orientation`,
      );
    }
    componentIndex++;
  }
}
