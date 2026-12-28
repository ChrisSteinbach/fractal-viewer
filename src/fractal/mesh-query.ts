/**
 * Questions asked of a prepared mesh: an area-weighted surface point, the
 * nearest distance and the inside/outside sign. Each accelerated query keeps
 * its linear-scan oracle beside it.
 */
import type { PreparedMeshAsset } from "./mesh-asset";
import {
  meshAcceleration,
  triangleGeometry,
  type MeshBvhNode,
  type PreparedMeshAcceleration,
  type PreparedTriangleGeometry,
} from "./mesh-bvh";
import type { Rng } from "./rng";
import type { Vec3 } from "./types";

// ------------------------------------------------------------- sampling

export function sampleMeshSurface(mesh: PreparedMeshAsset, rng: Rng): Vec3 {
  const needle = rng() * mesh.totalArea;
  const cdf = mesh.triangleCumulativeAreas;
  let lo = 0;
  let hi = cdf.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (needle < cdf[mid]) hi = mid;
    else lo = mid + 1;
  }
  const tri = mesh.triangles[lo];
  const a = mesh.vertices[tri[0]];
  const b = mesh.vertices[tri[1]];
  const c = mesh.vertices[tri[2]];
  const su = Math.sqrt(rng());
  const v = rng();
  const aw = 1 - su;
  const bw = (1 - v) * su;
  const cw = v * su;
  return [
    a[0] * aw + b[0] * bw + c[0] * cw,
    a[1] * aw + b[1] * bw + c[1] * cw,
    a[2] * aw + b[2] * bw + c[2] * cw,
  ];
}

// ------------------------------------------------------------- exact SDF

/** Squared distance to a triangle (Ericson's Voronoi-region algorithm). */
function pointTriangleDistanceSquared(
  px: number,
  py: number,
  pz: number,
  tri: PreparedTriangleGeometry,
): number {
  const apx = px - tri.ax;
  const apy = py - tri.ay;
  const apz = pz - tri.az;
  const d1 = tri.abx * apx + tri.aby * apy + tri.abz * apz;
  const d2 = tri.acx * apx + tri.acy * apy + tri.acz * apz;
  if (d1 <= 0 && d2 <= 0) return apx * apx + apy * apy + apz * apz;
  const bpx = px - tri.bx;
  const bpy = py - tri.by;
  const bpz = pz - tri.bz;
  const d3 = tri.abx * bpx + tri.aby * bpy + tri.abz * bpz;
  const d4 = tri.acx * bpx + tri.acy * bpy + tri.acz * bpz;
  if (d3 >= 0 && d4 <= d3) return bpx * bpx + bpy * bpy + bpz * bpz;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const dx = apx - v * tri.abx;
    const dy = apy - v * tri.aby;
    const dz = apz - v * tri.abz;
    return dx * dx + dy * dy + dz * dz;
  }
  const cpx = px - tri.cx;
  const cpy = py - tri.cy;
  const cpz = pz - tri.cz;
  const d5 = tri.abx * cpx + tri.aby * cpy + tri.abz * cpz;
  const d6 = tri.acx * cpx + tri.acy * cpy + tri.acz * cpz;
  if (d6 >= 0 && d5 <= d6) return cpx * cpx + cpy * cpy + cpz * cpz;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const dx = apx - w * tri.acx;
    const dy = apy - w * tri.acy;
    const dz = apz - w * tri.acz;
    return dx * dx + dy * dy + dz * dz;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + d5 - d6);
    const dx = bpx + w * (tri.cx - tri.bx);
    const dy = bpy + w * (tri.cy - tri.by);
    const dz = bpz + w * (tri.cz - tri.bz);
    return dx * dx + dy * dy + dz * dz;
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const dx = apx - tri.abx * v - tri.acx * w;
  const dy = apy - tri.aby * v - tri.acy * w;
  const dz = apz - tri.abz * v - tri.acz * w;
  return dx * dx + dy * dy + dz * dz;
}

/** Exact O(triangle-count) oracle retained for acceleration verification. */
export function meshUnsignedDistanceExact(
  mesh: PreparedMeshAsset,
  p: Vec3,
): number {
  let best = Infinity;
  for (const tri of triangleGeometry(mesh)) {
    const d = pointTriangleDistanceSquared(p[0], p[1], p[2], tri);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function pointBoundsDistanceSquared(
  px: number,
  py: number,
  pz: number,
  node: MeshBvhNode,
): number {
  const dx =
    px < node.minX ? node.minX - px : px > node.maxX ? px - node.maxX : 0;
  const dy =
    py < node.minY ? node.minY - py : py > node.maxY ? py - node.maxY : 0;
  const dz =
    pz < node.minZ ? node.minZ - pz : pz > node.maxZ ? pz - node.maxZ : 0;
  return dx * dx + dy * dy + dz * dz;
}

function nearestDistanceSquared(
  acceleration: PreparedMeshAcceleration,
  nodeIndex: number,
  px: number,
  py: number,
  pz: number,
  initialBest: number,
): number {
  let best = initialBest;
  const node = acceleration.nodes[nodeIndex];
  const lowerBound = pointBoundsDistanceSquared(px, py, pz, node);
  // The slack makes pruning conservative with respect to floating-point
  // roundoff in the AABB lower bound. Leaf results still use the exact oracle
  // primitive, so acceleration cannot invent a smaller triangle distance.
  const slack = 64 * Number.EPSILON * Math.max(1, lowerBound, best);
  if (lowerBound > best + slack) return best;

  if (node.left < 0) {
    for (let i = node.start; i < node.end; i++) {
      const tri = acceleration.triangles[acceleration.triangleOrder[i]];
      const distance = pointTriangleDistanceSquared(px, py, pz, tri);
      if (distance < best) best = distance;
    }
    return best;
  }

  const leftBound = pointBoundsDistanceSquared(
    px,
    py,
    pz,
    acceleration.nodes[node.left],
  );
  const rightBound = pointBoundsDistanceSquared(
    px,
    py,
    pz,
    acceleration.nodes[node.right],
  );
  if (leftBound <= rightBound) {
    best = nearestDistanceSquared(acceleration, node.left, px, py, pz, best);
    return nearestDistanceSquared(acceleration, node.right, px, py, pz, best);
  }
  best = nearestDistanceSquared(acceleration, node.right, px, py, pz, best);
  return nearestDistanceSquared(acceleration, node.left, px, py, pz, best);
}

/** Exact triangle distance accelerated by the mesh's deterministic BVH. */
export function meshUnsignedDistance(mesh: PreparedMeshAsset, p: Vec3): number {
  const acceleration = meshAcceleration(mesh);
  return Math.sqrt(
    nearestDistanceSquared(acceleration, 0, p[0], p[1], p[2], Infinity),
  );
}

function triangleRayCrossing(
  p: Vec3,
  direction: Vec3,
  tri: PreparedTriangleGeometry,
): 0 | 1 | null {
  const hx = direction[1] * tri.acz - direction[2] * tri.acy;
  const hy = direction[2] * tri.acx - direction[0] * tri.acz;
  const hz = direction[0] * tri.acy - direction[1] * tri.acx;
  const det = tri.abx * hx + tri.aby * hy + tri.abz * hz;
  if (Math.abs(det) < 1e-12) return 0;
  const invDet = 1 / det;
  const sx = p[0] - tri.ax;
  const sy = p[1] - tri.ay;
  const sz = p[2] - tri.az;
  const u = (sx * hx + sy * hy + sz * hz) * invDet;
  if (u < 0 || u > 1) return 0;
  const qx = sy * tri.abz - sz * tri.aby;
  const qy = sz * tri.abx - sx * tri.abz;
  const qz = sx * tri.aby - sy * tri.abx;
  const v =
    (direction[0] * qx + direction[1] * qy + direction[2] * qz) * invDet;
  if (v < 0 || u + v > 1) return 0;
  const t = (tri.acx * qx + tri.acy * qy + tri.acz * qz) * invDet;
  if (t <= 1e-12) return 0;
  // A hit on a shared edge/vertex is deliberately undecided rather than
  // double-counted. The caller retries a different irrational direction.
  if (Math.min(u, v, 1 - u - v) < 1e-10) return null;
  return 1;
}

function rayParityExact(
  mesh: PreparedMeshAsset,
  p: Vec3,
  direction: Vec3,
): boolean | null {
  let crossings = 0;
  for (const tri of triangleGeometry(mesh)) {
    const crossing = triangleRayCrossing(p, direction, tri);
    if (crossing === null) return null;
    crossings += crossing;
  }
  return (crossings & 1) === 1;
}

function rayIntersectsBounds(
  p: Vec3,
  direction: Vec3,
  node: MeshBvhNode,
): boolean {
  let tMin = -Infinity;
  let tMax = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const origin = p[axis];
    const delta = direction[axis];
    const lo = axis === 0 ? node.minX : axis === 1 ? node.minY : node.minZ;
    const hi = axis === 0 ? node.maxX : axis === 1 ? node.maxY : node.maxZ;
    if (delta === 0) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    let near = (lo - origin) / delta;
    let far = (hi - origin) / delta;
    if (near > far) [near, far] = [far, near];
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, far);
  }
  const threshold = Math.max(tMin, 1e-12);
  const slack =
    64 * Number.EPSILON * Math.max(1, Math.abs(tMax), Math.abs(threshold));
  return tMax + slack >= threshold;
}

function rayCrossingsAccelerated(
  acceleration: PreparedMeshAcceleration,
  nodeIndex: number,
  p: Vec3,
  direction: Vec3,
): number | null {
  const node = acceleration.nodes[nodeIndex];
  if (!rayIntersectsBounds(p, direction, node)) return 0;
  if (node.left >= 0) {
    const left = rayCrossingsAccelerated(acceleration, node.left, p, direction);
    if (left === null) return null;
    const right = rayCrossingsAccelerated(
      acceleration,
      node.right,
      p,
      direction,
    );
    return right === null ? null : left + right;
  }
  let crossings = 0;
  for (let i = node.start; i < node.end; i++) {
    const tri = acceleration.triangles[acceleration.triangleOrder[i]];
    const crossing = triangleRayCrossing(p, direction, tri);
    if (crossing === null) return null;
    crossings += crossing;
  }
  return crossings;
}

function rayParityAccelerated(
  mesh: PreparedMeshAsset,
  p: Vec3,
  direction: Vec3,
): boolean | null {
  const crossings = rayCrossingsAccelerated(
    meshAcceleration(mesh),
    0,
    p,
    direction,
  );
  return crossings === null ? null : (crossings & 1) === 1;
}

/** Solid-angle fallback for the vanishingly rare all-rays-hit-an-edge case. */
function windingContainsPoint(mesh: PreparedMeshAsset, p: Vec3): boolean {
  let omega = 0;
  for (const tri of mesh.triangles) {
    const a = mesh.vertices[tri[0]];
    const b = mesh.vertices[tri[1]];
    const c = mesh.vertices[tri[2]];
    const ax = a[0] - p[0];
    const ay = a[1] - p[1];
    const az = a[2] - p[2];
    const bx = b[0] - p[0];
    const by = b[1] - p[1];
    const bz = b[2] - p[2];
    const cx = c[0] - p[0];
    const cy = c[1] - p[1];
    const cz = c[2] - p[2];
    const la = Math.hypot(ax, ay, az);
    const lb = Math.hypot(bx, by, bz);
    const lc = Math.hypot(cx, cy, cz);
    const numerator =
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx);
    const denominator =
      la * lb * lc +
      (ax * bx + ay * by + az * bz) * lc +
      (bx * cx + by * cy + bz * cz) * la +
      (cx * ax + cy * ay + cz * az) * lb;
    omega += 2 * Math.atan2(numerator, denominator);
  }
  return Math.abs(omega) > 2 * Math.PI;
}

const SIGN_RAY_DIRECTIONS: readonly Vec3[] = [
  [1, 0.3713906763541037, 0.127831245441423],
  [0.193741, 1, 0.417239],
  [0.293117, 0.173891, 1],
];

/** Exact O(triangle-count) sign oracle retained for acceleration tests. */
export function meshContainsPointExact(
  mesh: PreparedMeshAsset,
  p: Vec3,
): boolean {
  for (const direction of SIGN_RAY_DIRECTIONS) {
    const parity = rayParityExact(mesh, p, direction);
    if (parity !== null) return parity;
  }
  return windingContainsPoint(mesh, p);
}

/** Robust parity sign accelerated by the mesh's deterministic BVH. */
export function meshContainsPoint(mesh: PreparedMeshAsset, p: Vec3): boolean {
  for (const direction of SIGN_RAY_DIRECTIONS) {
    const parity = rayParityAccelerated(mesh, p, direction);
    if (parity !== null) return parity;
  }
  return windingContainsPoint(mesh, p);
}
