/**
 * The bounded self-intersection proof for untrusted geometry: BVH broad phase,
 * then triangle contact beyond what shared topology allows.
 */
import {
  buildTriangleAcceleration,
  prepareTriangleGeometry,
  triangleCross,
  type MeshBvhNode,
  type PreparedMeshAcceleration,
  type PreparedTriangleGeometry,
} from "./mesh-bvh";
import type { Vec3 } from "./types";

/** Deterministic denial-of-service guard for the self-intersection broad and
 * narrow phases. A well-spaced production mesh visits only a small fraction
 * of this; hostile meshes whose triangle boxes all overlap fail explicitly
 * instead of falling back to an unbounded all-pairs scan. */
export const MESH_VALIDATION_WORK_LIMIT = 500_000;

type Point2 = readonly [number, number];

function projectionAxis(normal: Vec3): number {
  const magnitudes = normal.map(Math.abs);
  let axis = 0;
  if (magnitudes[1] > magnitudes[axis]) axis = 1;
  if (magnitudes[2] > magnitudes[axis]) axis = 2;
  return axis;
}

function projectPoint2(point: Vec3, droppedAxis: number): Point2 {
  if (droppedAxis === 0) return [point[1], point[2]];
  if (droppedAxis === 1) return [point[0], point[2]];
  return [point[0], point[1]];
}

function orient2(a: Point2, b: Point2, c: Point2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function orient2Tolerance(a: Point2, b: Point2, epsilon: number): number {
  return epsilon * Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]));
}

function pointOnSegment2(
  point: Point2,
  a: Point2,
  b: Point2,
  epsilon: number,
): boolean {
  if (Math.abs(orient2(a, b, point)) > orient2Tolerance(a, b, epsilon)) {
    return false;
  }
  return (
    point[0] >= Math.min(a[0], b[0]) - epsilon &&
    point[0] <= Math.max(a[0], b[0]) + epsilon &&
    point[1] >= Math.min(a[1], b[1]) - epsilon &&
    point[1] <= Math.max(a[1], b[1]) + epsilon
  );
}

function segmentsContact2(
  a: Point2,
  b: Point2,
  c: Point2,
  d: Point2,
  epsilon: number,
): boolean {
  const abTolerance = orient2Tolerance(a, b, epsilon);
  const cdTolerance = orient2Tolerance(c, d, epsilon);
  const abc = orient2(a, b, c);
  const abd = orient2(a, b, d);
  const cda = orient2(c, d, a);
  const cdb = orient2(c, d, b);
  if (
    ((abc > abTolerance && abd < -abTolerance) ||
      (abc < -abTolerance && abd > abTolerance)) &&
    ((cda > cdTolerance && cdb < -cdTolerance) ||
      (cda < -cdTolerance && cdb > cdTolerance))
  ) {
    return true;
  }
  return (
    (Math.abs(abc) <= abTolerance && pointOnSegment2(c, a, b, epsilon)) ||
    (Math.abs(abd) <= abTolerance && pointOnSegment2(d, a, b, epsilon)) ||
    (Math.abs(cda) <= cdTolerance && pointOnSegment2(a, c, d, epsilon)) ||
    (Math.abs(cdb) <= cdTolerance && pointOnSegment2(b, c, d, epsilon))
  );
}

function validationPointInTriangle2(
  point: Point2,
  triangle: readonly [Point2, Point2, Point2],
  epsilon: number,
): boolean {
  const o0 = orient2(triangle[0], triangle[1], point);
  const o1 = orient2(triangle[1], triangle[2], point);
  const o2 = orient2(triangle[2], triangle[0], point);
  const t0 = orient2Tolerance(triangle[0], triangle[1], epsilon);
  const t1 = orient2Tolerance(triangle[1], triangle[2], epsilon);
  const t2 = orient2Tolerance(triangle[2], triangle[0], epsilon);
  return (
    (o0 >= -t0 && o1 >= -t1 && o2 >= -t2) || (o0 <= t0 && o1 <= t1 && o2 <= t2)
  );
}

function triangleIsCoplanar(
  a: readonly [Vec3, Vec3, Vec3],
  b: readonly [Vec3, Vec3, Vec3],
  epsilon: number,
): { coplanar: boolean; normal: Vec3 } {
  const normalA = triangleCross(a[0], a[1], a[2]);
  const normalB = triangleCross(b[0], b[1], b[2]);
  const lengthA = Math.hypot(...normalA);
  const lengthB = Math.hypot(...normalB);
  const normalCross: Vec3 = [
    normalA[1] * normalB[2] - normalA[2] * normalB[1],
    normalA[2] * normalB[0] - normalA[0] * normalB[2],
    normalA[0] * normalB[1] - normalA[1] * normalB[0],
  ];
  if (Math.hypot(...normalCross) > 1e-11 * lengthA * lengthB) {
    return { coplanar: false, normal: normalA };
  }
  const planeTolerance = epsilon * lengthA;
  for (const point of b) {
    const px = point[0] - a[0][0];
    const py = point[1] - a[0][1];
    const pz = point[2] - a[0][2];
    if (
      Math.abs(px * normalA[0] + py * normalA[1] + pz * normalA[2]) >
      planeTolerance
    ) {
      return { coplanar: false, normal: normalA };
    }
  }
  return { coplanar: true, normal: normalA };
}

const TRIANGLE_EDGES = [
  [0, 1],
  [1, 2],
  [2, 0],
] as const;

function coplanarTrianglesContact(
  a: readonly [Vec3, Vec3, Vec3],
  b: readonly [Vec3, Vec3, Vec3],
  normal: Vec3,
  epsilon: number,
): boolean {
  const axis = projectionAxis(normal);
  const pa = a.map((point) =>
    projectPoint2(point, axis),
  ) as unknown as readonly [Point2, Point2, Point2];
  const pb = b.map((point) =>
    projectPoint2(point, axis),
  ) as unknown as readonly [Point2, Point2, Point2];
  for (const [a0, a1] of TRIANGLE_EDGES) {
    for (const [b0, b1] of TRIANGLE_EDGES) {
      if (segmentsContact2(pa[a0], pa[a1], pb[b0], pb[b1], epsilon)) {
        return true;
      }
    }
  }
  return (
    validationPointInTriangle2(pa[0], pb, epsilon) ||
    validationPointInTriangle2(pb[0], pa, epsilon)
  );
}

function coplanarTrianglesOverlapBeyondVertex(
  a: readonly [Vec3, Vec3, Vec3],
  b: readonly [Vec3, Vec3, Vec3],
  aIndices: readonly [number, number, number],
  bIndices: readonly [number, number, number],
  sharedVertex: number,
  normal: Vec3,
  epsilon: number,
): boolean {
  const axis = projectionAxis(normal);
  const pa = a.map((point) =>
    projectPoint2(point, axis),
  ) as unknown as readonly [Point2, Point2, Point2];
  const pb = b.map((point) =>
    projectPoint2(point, axis),
  ) as unknown as readonly [Point2, Point2, Point2];
  for (const [a0, a1] of TRIANGLE_EDGES) {
    for (const [b0, b1] of TRIANGLE_EDGES) {
      const aHasShared =
        aIndices[a0] === sharedVertex || aIndices[a1] === sharedVertex;
      const bHasShared =
        bIndices[b0] === sharedVertex || bIndices[b1] === sharedVertex;
      if (aHasShared && bHasShared) {
        const aOther = aIndices[a0] === sharedVertex ? pa[a1] : pa[a0];
        const bOther = bIndices[b0] === sharedVertex ? pb[b1] : pb[b0];
        const shared = aIndices[a0] === sharedVertex ? pa[a0] : pa[a1];
        const av: Point2 = [aOther[0] - shared[0], aOther[1] - shared[1]];
        const bv: Point2 = [bOther[0] - shared[0], bOther[1] - shared[1]];
        const cross = av[0] * bv[1] - av[1] * bv[0];
        const scale = Math.max(1, Math.hypot(...av), Math.hypot(...bv));
        if (Math.abs(cross) <= epsilon * scale) {
          // Collinear rays on the same side overlap for positive length;
          // opposite rays meet at the authored shared vertex only.
          if (av[0] * bv[0] + av[1] * bv[1] >= -epsilon * scale) return true;
        }
        continue;
      }
      if (segmentsContact2(pa[a0], pa[a1], pb[b0], pb[b1], epsilon)) {
        return true;
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    if (
      aIndices[i] !== sharedVertex &&
      validationPointInTriangle2(pa[i], pb, epsilon)
    ) {
      return true;
    }
    if (
      bIndices[i] !== sharedVertex &&
      validationPointInTriangle2(pb[i], pa, epsilon)
    ) {
      return true;
    }
  }
  return false;
}

function segmentTriangleContact(
  start: Vec3,
  end: Vec3,
  triangle: readonly [Vec3, Vec3, Vec3],
  epsilon: number,
): boolean {
  const normal = triangleCross(triangle[0], triangle[1], triangle[2]);
  const normalLength = Math.hypot(...normal);
  const signed = (point: Vec3): number =>
    (point[0] - triangle[0][0]) * normal[0] +
    (point[1] - triangle[0][1]) * normal[1] +
    (point[2] - triangle[0][2]) * normal[2];
  const startDistance = signed(start);
  const endDistance = signed(end);
  const planeTolerance = epsilon * normalLength;
  const axis = projectionAxis(normal);
  const projectedTriangle = triangle.map((point) =>
    projectPoint2(point, axis),
  ) as unknown as readonly [Point2, Point2, Point2];
  if (
    Math.abs(startDistance) <= planeTolerance &&
    Math.abs(endDistance) <= planeTolerance
  ) {
    const a = projectPoint2(start, axis);
    const b = projectPoint2(end, axis);
    if (
      validationPointInTriangle2(a, projectedTriangle, epsilon) ||
      validationPointInTriangle2(b, projectedTriangle, epsilon)
    ) {
      return true;
    }
    return TRIANGLE_EDGES.some(([i, j]) =>
      segmentsContact2(
        a,
        b,
        projectedTriangle[i],
        projectedTriangle[j],
        epsilon,
      ),
    );
  }
  if (
    (startDistance > planeTolerance && endDistance > planeTolerance) ||
    (startDistance < -planeTolerance && endDistance < -planeTolerance)
  ) {
    return false;
  }
  const denominator = startDistance - endDistance;
  if (denominator === 0) return false;
  const t = startDistance / denominator;
  const segmentLength = Math.hypot(
    end[0] - start[0],
    end[1] - start[1],
    end[2] - start[2],
  );
  const parameterTolerance = epsilon / Math.max(segmentLength, epsilon);
  if (t < -parameterTolerance || t > 1 + parameterTolerance) return false;
  const point: Vec3 = [
    start[0] + t * (end[0] - start[0]),
    start[1] + t * (end[1] - start[1]),
    start[2] + t * (end[2] - start[2]),
  ];
  return validationPointInTriangle2(
    projectPoint2(point, axis),
    projectedTriangle,
    epsilon,
  );
}

function trianglesOverlapBeyondTopology(
  vertices: readonly Vec3[],
  aIndices: readonly [number, number, number],
  bIndices: readonly [number, number, number],
  epsilon: number,
): boolean {
  const shared = aIndices.filter((index) => bIndices.includes(index));
  if (shared.length === 3) return true;
  const a = aIndices.map((index) => vertices[index]) as unknown as readonly [
    Vec3,
    Vec3,
    Vec3,
  ];
  const b = bIndices.map((index) => vertices[index]) as unknown as readonly [
    Vec3,
    Vec3,
    Vec3,
  ];
  const plane = triangleIsCoplanar(a, b, epsilon);
  if (shared.length === 2) {
    if (!plane.coplanar) return false;
    const uniqueA = aIndices.find((index) => !shared.includes(index))!;
    const uniqueB = bIndices.find((index) => !shared.includes(index))!;
    const edgeA = vertices[shared[0]];
    const edgeB = vertices[shared[1]];
    const edge: Vec3 = [
      edgeB[0] - edgeA[0],
      edgeB[1] - edgeA[1],
      edgeB[2] - edgeA[2],
    ];
    const side = (point: Vec3): Vec3 => {
      const w: Vec3 = [
        point[0] - edgeA[0],
        point[1] - edgeA[1],
        point[2] - edgeA[2],
      ];
      return [
        edge[1] * w[2] - edge[2] * w[1],
        edge[2] * w[0] - edge[0] * w[2],
        edge[0] * w[1] - edge[1] * w[0],
      ];
    };
    const sideA = side(vertices[uniqueA]);
    const sideB = side(vertices[uniqueB]);
    const dot = sideA[0] * sideB[0] + sideA[1] * sideB[1] + sideA[2] * sideB[2];
    const tolerance =
      epsilon *
      Math.hypot(...edge) *
      Math.max(1, Math.hypot(...sideA) + Math.hypot(...sideB));
    return dot >= -tolerance;
  }
  if (plane.coplanar) {
    return shared.length === 1
      ? coplanarTrianglesOverlapBeyondVertex(
          a,
          b,
          aIndices,
          bIndices,
          shared[0],
          plane.normal,
          epsilon,
        )
      : coplanarTrianglesContact(a, b, plane.normal, epsilon);
  }
  if (shared.length === 1) {
    const oppositeA = aIndices.filter((index) => index !== shared[0]);
    const oppositeB = bIndices.filter((index) => index !== shared[0]);
    return (
      segmentTriangleContact(
        vertices[oppositeA[0]],
        vertices[oppositeA[1]],
        b,
        epsilon,
      ) ||
      segmentTriangleContact(
        vertices[oppositeB[0]],
        vertices[oppositeB[1]],
        a,
        epsilon,
      )
    );
  }
  for (const [i, j] of TRIANGLE_EDGES) {
    if (segmentTriangleContact(a[i], a[j], b, epsilon)) return true;
    if (segmentTriangleContact(b[i], b[j], a, epsilon)) return true;
  }
  return false;
}

function bvhBoundsOverlap(
  a: Pick<MeshBvhNode, "minX" | "minY" | "minZ" | "maxX" | "maxY" | "maxZ">,
  b: Pick<MeshBvhNode, "minX" | "minY" | "minZ" | "maxX" | "maxY" | "maxZ">,
  epsilon: number,
): boolean {
  return !(
    a.maxX < b.minX - epsilon ||
    b.maxX < a.minX - epsilon ||
    a.maxY < b.minY - epsilon ||
    b.maxY < a.minY - epsilon ||
    a.maxZ < b.minZ - epsilon ||
    b.maxZ < a.minZ - epsilon
  );
}

function triangleBounds(
  triangle: PreparedTriangleGeometry,
): Pick<MeshBvhNode, "minX" | "minY" | "minZ" | "maxX" | "maxY" | "maxZ"> {
  return {
    minX: Math.min(triangle.ax, triangle.bx, triangle.cx),
    minY: Math.min(triangle.ay, triangle.by, triangle.cy),
    minZ: Math.min(triangle.az, triangle.bz, triangle.cz),
    maxX: Math.max(triangle.ax, triangle.bx, triangle.cx),
    maxY: Math.max(triangle.ay, triangle.by, triangle.cy),
    maxZ: Math.max(triangle.az, triangle.bz, triangle.cz),
  };
}

/** Traverse unique overlapping BVH node pairs. The root's self-pair expands
 * as LL/LR/RR, so no triangle pair is revisited and no O(T^2) pair array is
 * allocated. Returns the already-built acceleration for the query cache. */
export function validateMeshSelfIntersections(
  vertices: readonly Vec3[],
  triangles: readonly (readonly [number, number, number])[],
  epsilon: number,
): PreparedMeshAcceleration {
  const acceleration = buildTriangleAcceleration(
    prepareTriangleGeometry(vertices, triangles),
  );
  const triangleAabbs = acceleration.triangles.map(triangleBounds);
  const pending: [number, number][] = [[0, 0]];
  let work = 0;
  const spend = (): void => {
    work++;
    if (work > MESH_VALIDATION_WORK_LIMIT) {
      throw new RangeError(
        `mesh self-intersection validation exceeded its ${MESH_VALIDATION_WORK_LIMIT} work-item limit`,
      );
    }
  };
  while (pending.length > 0) {
    const [aIndex, bIndex] = pending.pop()!;
    const aNode = acceleration.nodes[aIndex];
    const bNode = acceleration.nodes[bIndex];
    spend();
    if (!bvhBoundsOverlap(aNode, bNode, epsilon)) continue;
    if (aIndex === bIndex) {
      if (aNode.left >= 0) {
        pending.push(
          [aNode.left, aNode.left],
          [aNode.left, aNode.right],
          [aNode.right, aNode.right],
        );
        continue;
      }
      for (let aPos = aNode.start; aPos < aNode.end; aPos++) {
        for (let bPos = aPos + 1; bPos < aNode.end; bPos++) {
          const aTriangle = acceleration.triangleOrder[aPos];
          const bTriangle = acceleration.triangleOrder[bPos];
          if (
            !bvhBoundsOverlap(
              triangleAabbs[aTriangle],
              triangleAabbs[bTriangle],
              epsilon,
            )
          ) {
            continue;
          }
          spend();
          if (
            trianglesOverlapBeyondTopology(
              vertices,
              triangles[aTriangle],
              triangles[bTriangle],
              epsilon,
            )
          ) {
            throw new RangeError(
              `mesh triangles ${aTriangle} and ${bTriangle} self-intersect or touch beyond shared topology`,
            );
          }
        }
      }
      continue;
    }
    if (aNode.left >= 0 && bNode.left >= 0) {
      pending.push(
        [aNode.left, bNode.left],
        [aNode.left, bNode.right],
        [aNode.right, bNode.left],
        [aNode.right, bNode.right],
      );
      continue;
    }
    if (aNode.left >= 0) {
      pending.push([aNode.left, bIndex], [aNode.right, bIndex]);
      continue;
    }
    if (bNode.left >= 0) {
      pending.push([aIndex, bNode.left], [aIndex, bNode.right]);
      continue;
    }
    for (let aPos = aNode.start; aPos < aNode.end; aPos++) {
      for (let bPos = bNode.start; bPos < bNode.end; bPos++) {
        const aTriangle = acceleration.triangleOrder[aPos];
        const bTriangle = acceleration.triangleOrder[bPos];
        if (
          !bvhBoundsOverlap(
            triangleAabbs[aTriangle],
            triangleAabbs[bTriangle],
            epsilon,
          )
        ) {
          continue;
        }
        spend();
        if (
          trianglesOverlapBeyondTopology(
            vertices,
            triangles[aTriangle],
            triangles[bTriangle],
            epsilon,
          )
        ) {
          throw new RangeError(
            `mesh triangles ${aTriangle} and ${bTriangle} self-intersect or touch beyond shared topology`,
          );
        }
      }
    }
  }
  return acceleration;
}
