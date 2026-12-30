/**
 * GLSL emitted for authored shapes: the condensation emitters' signed
 * distance dispatch and the baked mesh-atlas sampler the shape trap and
 * the emitters share.
 */
import type { MeshAssetId } from "../fractal/mesh-asset";
import type { ShapeSpec } from "../fractal/types";
import { shapeSdfSource, shapeSpecsMeshIds } from "../fractal/shapes";
import {
  activeMeshSdfAtlas,
  meshSdfAtlasShaderIndex,
} from "../fractal/mesh-sdf-atlas-cache";
import { glslFloatLit } from "./surface-material-preprocess";

export function condensationShapeDispatch(
  shapes: readonly ShapeSpec[],
  fourD: boolean,
): string {
  const fnPrefix = fourD ? "condensation4Sdf" : "condensationSdf";
  const dispatchName = fourD ? "condensation4ShapeSdf" : "condensationShapeSdf";
  const unique: ShapeSpec[] = [];
  const keys = new Map<string, number>();
  for (const shape of shapes) {
    const key = JSON.stringify(shape);
    if (!keys.has(key)) {
      keys.set(key, unique.length);
      unique.push(shape);
    }
  }
  const meshIds = shapeSpecsMeshIds(unique);
  const meshIndex = (id: MeshAssetId): number =>
    meshSdfAtlasShaderIndex(meshIds, id);
  const bodies = unique
    .map((shape, i) =>
      shapeSdfSource(shape, "glsl", `${fnPrefix}${i}`, { meshIndex }),
    )
    .join("\n");
  const choices = unique
    .map(
      (_, i) =>
        `${i === 0 ? "if" : "else if"} (shape == ${i}) return ${fnPrefix}${i}(q);`,
    )
    .join("\n  ");
  const meshHelper = meshIds.length > 0 ? `${shapeMeshSdfGlsl(meshIds)}\n` : "";
  return `${meshHelper}${bodies}\nfloat ${dispatchName}(int shape, vec3 q) {\n  ${choices}\n  return 1.0e30;\n}`;
}

/** GLSL implementation of shapes.ts's external
 * `shapeMeshSdf(catalogIndex, p)` call. There is ONE sampler and ONE manual
 * eight-texel trilinear body no matter how many authored parts reuse a mesh;
 * catalog-specific bounds, spacing and z slab are baked into the dispatch. */
export function shapeMeshSdfGlsl(activeIds: readonly MeshAssetId[]): string {
  const atlas = activeMeshSdfAtlas(activeIds);
  const entries = atlas.entries
    .map((entry) => {
      const lo = entry.min.map(glslFloatLit).join(", ");
      const hi = entry.max.map(glslFloatLit).join(", ");
      return `  if (mesh == ${entry.shaderIndex}) return shapeMeshSdfSample(p, vec3(${lo}), vec3(${hi}), ${glslFloatLit(entry.cellSize)}, ${entry.zOffset}, ${entry.resolution});`;
    })
    .join("\n");
  return `uniform highp sampler3D uShapeMeshSdf;
float shapeMeshSdfSample(
  vec3 p,
  vec3 lo,
  vec3 hi,
  float cellSize,
  int zOffset,
  int resolution
) {
  vec3 g = (clamp(p, lo, hi) - lo) / cellSize;
  ivec3 i0 = ivec3(floor(g));
  ivec3 i1 = min(i0 + ivec3(1), ivec3(resolution - 1));
  vec3 f = g - vec3(i0);
  float v000 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i0.y, zOffset + i0.z), 0).r;
  float v100 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i0.y, zOffset + i0.z), 0).r;
  float v010 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i1.y, zOffset + i0.z), 0).r;
  float v110 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i1.y, zOffset + i0.z), 0).r;
  float v001 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i0.y, zOffset + i1.z), 0).r;
  float v101 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i0.y, zOffset + i1.z), 0).r;
  float v011 = texelFetch(uShapeMeshSdf, ivec3(i0.x, i1.y, zOffset + i1.z), 0).r;
  float v111 = texelFetch(uShapeMeshSdf, ivec3(i1.x, i1.y, zOffset + i1.z), 0).r;
  float interpolated = mix(
    mix(mix(v000, v100, f.x), mix(v010, v110, f.x), f.y),
    mix(mix(v001, v101, f.x), mix(v011, v111, f.x), f.y),
    f.z
  );
  vec3 outside = max(max(lo - p, p - hi), vec3(0.0));
  float boxDistance = length(outside);
  return boxDistance > 0.0 ? max(interpolated, boxDistance) : interpolated;
}
float shapeMeshSdf(int mesh, vec3 p) {
${entries}
  return 1.0e30;
}`;
}
