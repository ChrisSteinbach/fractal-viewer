/** The bundled meshes' raw indexed geometry, before preparation. */
import type { CatalogMeshAssetId } from "./mesh-asset";
import type { Vec3 } from "./types";

export interface RawMesh {
  vertices: Vec3[];
  triangles: [number, number, number][];
}

// ---------------------------------------------------------------- catalog

/**
 * A watertight non-convex five-point star prism.  The cap centres make a
 * deterministic triangle fan; the perimeter is counter-clockwise viewed
 * from +z, top faces point +z, bottom faces -z, and side faces point out.
 */
function starPrismRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const vertices: Vec3[] = [];
  const ring = 10;
  const halfHeight = 0.28;
  for (const z of [-halfHeight, halfHeight]) {
    for (let i = 0; i < ring; i++) {
      const radius = i % 2 === 0 ? 1 : 0.42;
      const angle = Math.PI / 2 + (2 * Math.PI * i) / ring;
      vertices.push([radius * Math.cos(angle), radius * Math.sin(angle), z]);
    }
  }
  const bottomCenter = vertices.length;
  vertices.push([0, 0, -halfHeight]);
  const topCenter = vertices.length;
  vertices.push([0, 0, halfHeight]);

  const triangles: [number, number, number][] = [];
  for (let i = 0; i < ring; i++) {
    const j = (i + 1) % ring;
    const bi = i;
    const bj = j;
    const ti = ring + i;
    const tj = ring + j;
    triangles.push([bottomCenter, bj, bi]);
    triangles.push([topCenter, ti, tj]);
    triangles.push([bi, bj, tj]);
    triangles.push([bi, tj, ti]);
  }
  return { vertices, triangles };
}

type Vec2 = readonly [number, number];

function polygonSignedArea2(points: readonly Vec2[]): number {
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return area2;
}

function triangleCross2(a: Vec2, b: Vec2, c: Vec2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle2(p: Vec2, a: Vec2, b: Vec2, c: Vec2): boolean {
  const epsilon = 1e-12;
  return (
    triangleCross2(a, b, p) >= -epsilon &&
    triangleCross2(b, c, p) >= -epsilon &&
    triangleCross2(c, a, p) >= -epsilon
  );
}

/** Deterministic first-ear triangulation for the small, authored CCW outlines. */
function triangulateSimplePolygon(
  points: readonly Vec2[],
): [number, number, number][] {
  if (points.length < 3 || !(polygonSignedArea2(points) > 1e-12)) {
    throw new RangeError(
      "mesh extrusion outline must be a nondegenerate CCW polygon",
    );
  }
  const remaining = Array.from({ length: points.length }, (_, i) => i);
  const triangles: [number, number, number][] = [];
  while (remaining.length > 3) {
    let found = false;
    for (let i = 0; i < remaining.length; i++) {
      const previous = remaining[(i + remaining.length - 1) % remaining.length];
      const current = remaining[i];
      const next = remaining[(i + 1) % remaining.length];
      if (
        triangleCross2(points[previous], points[current], points[next]) <= 1e-12
      ) {
        continue;
      }
      let containsOther = false;
      for (const candidate of remaining) {
        if (
          candidate === previous ||
          candidate === current ||
          candidate === next
        ) {
          continue;
        }
        if (
          pointInTriangle2(
            points[candidate],
            points[previous],
            points[current],
            points[next],
          )
        ) {
          containsOther = true;
          break;
        }
      }
      if (containsOther) continue;
      triangles.push([previous, current, next]);
      remaining.splice(i, 1);
      found = true;
      break;
    }
    if (!found) {
      throw new RangeError("mesh extrusion outline is not a simple polygon");
    }
  }
  triangles.push([remaining[0], remaining[1], remaining[2]]);
  return triangles;
}

/** Extrude one simple CCW silhouette. Cap and wall faces share the exact same
 * perimeter vertices, making the result manifold without a centre-fan seam. */
function extrudePolygonRaw(
  points: readonly Vec2[],
  halfHeight: number,
): { vertices: Vec3[]; triangles: [number, number, number][] } {
  const capTriangles = triangulateSimplePolygon(points);
  const vertices: Vec3[] = [];
  for (const z of [-halfHeight, halfHeight]) {
    for (const point of points) vertices.push([point[0], point[1], z]);
  }
  const n = points.length;
  const triangles: [number, number, number][] = [];
  for (const [a, b, c] of capTriangles) {
    triangles.push([c, b, a]);
    triangles.push([n + a, n + b, n + c]);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    triangles.push([i, next, n + next]);
    triangles.push([i, n + next, n + i]);
  }
  return { vertices, triangles };
}

/** An elongated octagonal bipyramid: deliberately low-poly so its triangular
 * faces remain legible rather than approximating a smooth ellipsoid. */
function facetedCrystalRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const ring = 8;
  const vertices: Vec3[] = [];
  for (let i = 0; i < ring; i++) {
    const angle = (2 * Math.PI * i) / ring;
    vertices.push([0.62 * Math.cos(angle), 0, 0.62 * Math.sin(angle)]);
  }
  const bottom = vertices.length;
  vertices.push([0, -1.15, 0]);
  const top = vertices.length;
  vertices.push([0, 1.15, 0]);
  const triangles: [number, number, number][] = [];
  for (let i = 0; i < ring; i++) {
    const next = (i + 1) % ring;
    triangles.push([top, next, i]);
    triangles.push([bottom, i, next]);
  }
  return { vertices, triangles };
}

/** Broad lobes, a deliberately resolvable notch and a nondegenerate tip. */
function heartPrismRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const outline: Vec2[] = [
    [0, -1],
    [0.7, -0.38],
    [0.95, 0.05],
    [0.96, 0.5],
    [0.72, 0.85],
    [0.36, 1],
    [0, 0.7],
    [-0.36, 1],
    [-0.72, 0.85],
    [-0.96, 0.5],
    [-0.95, 0.05],
    [-0.7, -0.38],
  ];
  return extrudePolygonRaw(outline, 0.3);
}

/** One simple crescent outline: the inner arc returns to the upper tip, so
 * there is no boolean subtraction, hole or disconnected inner wall. */
function crescentMoonRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const outline: Vec2[] = [
    [0.55, 0.82],
    [0, 1],
    [-0.58, 0.82],
    [-0.92, 0.4],
    [-1, 0],
    [-0.92, -0.4],
    [-0.58, -0.82],
    [0, -1],
    [0.55, -0.82],
    [0.14, -0.53],
    [-0.18, -0.42],
    [-0.4, 0],
    [-0.18, 0.42],
    [0.14, 0.53],
  ];
  return extrudePolygonRaw(outline, 0.28);
}

/** Six main arms with two broad side branches each. The narrowest authored
 * branch is 0.15 units wide, over four lattice cells at the 64^3 bake. */
function snowflakePrismRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const valleyY = 0.35 / Math.sqrt(3);
  const arm: Vec2[] = [
    [0.35, -valleyY],
    [0.48, -0.2],
    [0.62, -0.31],
    [0.7, -0.25],
    [0.64, -0.14],
    [0.82, -0.1],
    [1.05, 0],
    [0.82, 0.1],
    [0.64, 0.14],
    [0.7, 0.25],
    [0.62, 0.31],
    [0.48, 0.2],
  ];
  const outline: Vec2[] = [];
  for (let sector = 0; sector < 6; sector++) {
    const angle = (sector * Math.PI) / 3;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    for (const [x, y] of arm) {
      outline.push([x * cosine - y * sine, x * sine + y * cosine]);
    }
  }
  return extrudePolygonRaw(outline, 0.24);
}

const TREFOIL_PATH_SEGMENTS = 72;
const TREFOIL_TUBE_SIDES = 10;
const TREFOIL_TUBE_RADIUS = 0.32;
const TREFOIL_SCALE = 0.31;

/** Thick polygonal tube around a periodic (2,3) torus-knot centreline. The
 * projected radial frame is periodic, so the final and first rings share the
 * same twist without a closure discontinuity. */
function trefoilKnotRaw(): {
  vertices: Vec3[];
  triangles: [number, number, number][];
} {
  const vertices: Vec3[] = [];
  const triangles: [number, number, number][] = [];
  const normalize = (v: Vec3): Vec3 => {
    const length = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / length, v[1] / length, v[2] / length];
  };
  for (let i = 0; i < TREFOIL_PATH_SEGMENTS; i++) {
    const t = (2 * Math.PI * i) / TREFOIL_PATH_SEGMENTS;
    const c2 = Math.cos(2 * t);
    const s2 = Math.sin(2 * t);
    const c3 = Math.cos(3 * t);
    const s3 = Math.sin(3 * t);
    const center: Vec3 = [(2 + c3) * c2, (2 + c3) * s2, s3];
    const tangent = normalize([
      -3 * s3 * c2 - 2 * (2 + c3) * s2,
      -3 * s3 * s2 + 2 * (2 + c3) * c2,
      3 * c3,
    ]);
    const radialDot = tangent[0] * c2 + tangent[1] * s2;
    const normal = normalize([
      c2 - radialDot * tangent[0],
      s2 - radialDot * tangent[1],
      -radialDot * tangent[2],
    ]);
    const binormal: Vec3 = [
      tangent[1] * normal[2] - tangent[2] * normal[1],
      tangent[2] * normal[0] - tangent[0] * normal[2],
      tangent[0] * normal[1] - tangent[1] * normal[0],
    ];
    for (let j = 0; j < TREFOIL_TUBE_SIDES; j++) {
      const angle = (2 * Math.PI * j) / TREFOIL_TUBE_SIDES;
      const normalWeight = TREFOIL_TUBE_RADIUS * Math.cos(angle);
      const binormalWeight = TREFOIL_TUBE_RADIUS * Math.sin(angle);
      vertices.push([
        TREFOIL_SCALE *
          (center[0] + normalWeight * normal[0] + binormalWeight * binormal[0]),
        TREFOIL_SCALE *
          (center[1] + normalWeight * normal[1] + binormalWeight * binormal[1]),
        TREFOIL_SCALE *
          (center[2] + normalWeight * normal[2] + binormalWeight * binormal[2]),
      ]);
    }
  }
  for (let i = 0; i < TREFOIL_PATH_SEGMENTS; i++) {
    const nextI = (i + 1) % TREFOIL_PATH_SEGMENTS;
    for (let j = 0; j < TREFOIL_TUBE_SIDES; j++) {
      const nextJ = (j + 1) % TREFOIL_TUBE_SIDES;
      const a = i * TREFOIL_TUBE_SIDES + j;
      const b = nextI * TREFOIL_TUBE_SIDES + j;
      const c = nextI * TREFOIL_TUBE_SIDES + nextJ;
      const d = i * TREFOIL_TUBE_SIDES + nextJ;
      triangles.push([a, c, b], [a, d, c]);
    }
  }
  return { vertices, triangles };
}

export const CATALOG_GEOMETRY: Record<CatalogMeshAssetId, () => RawMesh> = {
  "star-prism-v1": starPrismRaw,
  "faceted-crystal-v1": facetedCrystalRaw,
  "heart-prism-v1": heartPrismRaw,
  "crescent-moon-v1": crescentMoonRaw,
  "snowflake-prism-v1": snowflakePrismRaw,
  "trefoil-knot-v1": trefoilKnotRaw,
};
