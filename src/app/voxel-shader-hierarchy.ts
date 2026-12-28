/** The Solid raymarcher's conservative max-density skipping. */
import { spliceVoxelBalloon } from "./voxel-shader-base";

/**
 * Add conservative fixed-lattice skipping to one resolved Solid program.
 *
 * The absent path never calls this builder, preserving its literal shader
 * source. The accelerated program samples one cellSpan-16 max node, caches an
 * occupied node until the ray leaves it, and skips only ORIGINAL lattice
 * samples certified by an empty node. The balloon's nonlinear inverted echo
 * remains on its existing loop; only its straight source-volume primary ray
 * can use these linear node bounds safely.
 */
export function buildVoxelAcceleratedFragment(
  input: string,
  balloon: boolean,
): string {
  let source = spliceVoxelBalloon(
    input,
    "  uniform int uMarchSteps;\n",
    `  uniform int uMarchSteps;
  uniform sampler3D uMaxHierarchy;
  uniform int uMaxHierarchyLevelSize;
  uniform int uMaxHierarchyCellSpan;
`,
  );
  source = spliceVoxelBalloon(
    source,
    `  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }
`,
    `  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  /** Maximum alpha and world-ray exit for the coarse continuous-cell node
   * containing the sample at t. The +/- half texel bounds are the exact
   * ClampToEdge interpolation-cell convention used by the CPU builder. */
  float maxHierarchyNode(vec3 ro, vec3 rd, float t, out float exitT) {
    float sourceSize = floor(1.0 / uTexel + 0.5);
    vec3 p = ro + rd * t;
    vec3 uvw = clamp((p - uBoundsMin) / uBoundsSize, 0.0, 1.0);
    vec3 baseCell = clamp(
      floor(uvw * sourceSize + 0.5),
      vec3(0.0),
      vec3(sourceSize)
    );
    ivec3 node = min(
      ivec3(uMaxHierarchyLevelSize - 1),
      ivec3(baseCell) / uMaxHierarchyCellSpan
    );
    float maxAlpha = texelFetch(uMaxHierarchy, node, 0).r;

    vec3 firstCell = vec3(node * uMaxHierarchyCellSpan);
    vec3 lastCell = min(
      vec3(sourceSize),
      firstCell + vec3(float(uMaxHierarchyCellSpan - 1))
    );
    vec3 nodeUvMin = clamp((firstCell - 0.5) / sourceSize, 0.0, 1.0);
    vec3 nodeUvMax = clamp((lastCell + 0.5) / sourceSize, 0.0, 1.0);
    vec3 uvDirection = rd / uBoundsSize;
    vec3 axisAdvance = vec3(1.0e30);
    if (uvDirection.x > 0.0)
      axisAdvance.x = (nodeUvMax.x - uvw.x) / uvDirection.x;
    else if (uvDirection.x < 0.0)
      axisAdvance.x = (nodeUvMin.x - uvw.x) / uvDirection.x;
    if (uvDirection.y > 0.0)
      axisAdvance.y = (nodeUvMax.y - uvw.y) / uvDirection.y;
    else if (uvDirection.y < 0.0)
      axisAdvance.y = (nodeUvMin.y - uvw.y) / uvDirection.y;
    if (uvDirection.z > 0.0)
      axisAdvance.z = (nodeUvMax.z - uvw.z) / uvDirection.z;
    else if (uvDirection.z < 0.0)
      axisAdvance.z = (nodeUvMin.z - uvw.z) / uvDirection.z;
    exitT = t + max(0.0, min(axisAdvance.x, min(axisAdvance.y, axisAdvance.z)));
    return maxAlpha;
  }
`,
  );

  if (!balloon) {
    return spliceVoxelBalloon(
      source,
      `    // --- primary march: first sample past the isosurface -------------------
    float tPrev = t;
    bool hit = false;
    for (int i = 0; i < uMarchSteps; i++) {
      if (densityAt(ro + rd * t) > uThreshold) {
        hit = true;
        break;
      }
      tPrev = t;
      t += dt;
    }
    if (!hit) {
      outColor = vec4(background, 1.0);
      return;
    }
`,
      `    // --- primary march: same lattice, empty nodes consume many indices -----
    float tPrev = t;
    float occupiedUntil = -1.0e30;
    int latticeIndex = 0;
    bool hit = false;
    for (int traversal = 0; traversal < uMarchSteps; traversal++) {
      if (latticeIndex >= uMarchSteps) break;
      if (t >= occupiedUntil) {
        float nodeExitT;
        float nodeMaxAlpha = maxHierarchyNode(ro, rd, t, nodeExitT);
        if (nodeMaxAlpha <= uThreshold) {
          // Bias the quotient toward re-checking an exact boundary. Every
          // consumed point is an ORIGINAL fixed-step sample before that exit.
          float quotient = max(0.0, (nodeExitT - t) / max(dt, 1.0e-30) - 1.0e-4);
          int advance = min(
            uMarchSteps - latticeIndex,
            max(1, int(floor(quotient)) + 1)
          );
          tPrev = t + dt * float(advance - 1);
          t += dt * float(advance);
          latticeIndex += advance;
          continue;
        }
        // An occupied certificate says nothing about this particular ray.
        // Sample normally until leaving it, amortizing the one R8 lookup.
        occupiedUntil = max(nodeExitT, t + dt);
      }
      if (densityAt(ro + rd * t) > uThreshold) {
        hit = true;
        break;
      }
      tPrev = t;
      t += dt;
      latticeIndex++;
    }
    if (!hit) {
      outColor = vec4(background, 1.0);
      return;
    }
`,
    );
  }

  return spliceVoxelBalloon(
    source,
    `    float primaryPrev = primaryT;
    float primaryHi = 1.0e30;
    bool primaryHit = false;
    if (tRange.x <= tRange.y && primaryFar > 0.0) {
      float primaryDt = (primaryFar - primaryT) / float(uMarchSteps);
      primaryT += primaryDt * jitter;
      primaryPrev = primaryT;
      for (int i = 0; i < uMarchSteps; i++) {
        if (densityAtFractal(ro + rd * primaryT) > uThreshold) {
          primaryHit = true;
          break;
        }
        primaryPrev = primaryT;
        primaryT += primaryDt;
      }
      if (primaryHit) {
        float primaryLo = primaryPrev;
        primaryHi = primaryT;
        for (int i = 0; i < REFINE_STEPS; i++) {
          float mid = (primaryLo + primaryHi) * 0.5;
          if (densityAtFractal(ro + rd * mid) > uThreshold) {
            primaryHi = mid;
          } else {
            primaryLo = mid;
          }
        }
      }
    }
`,
    `    float primaryPrev = primaryT;
    float primaryHi = 1.0e30;
    bool primaryHit = false;
    if (tRange.x <= tRange.y && primaryFar > 0.0) {
      float primaryDt = (primaryFar - primaryT) / float(uMarchSteps);
      primaryT += primaryDt * jitter;
      primaryPrev = primaryT;
      float primaryOccupiedUntil = -1.0e30;
      int primaryLatticeIndex = 0;
      for (int traversal = 0; traversal < uMarchSteps; traversal++) {
        if (primaryLatticeIndex >= uMarchSteps) break;
        if (primaryT >= primaryOccupiedUntil) {
          float nodeExitT;
          float nodeMaxAlpha = maxHierarchyNode(ro, rd, primaryT, nodeExitT);
          if (nodeMaxAlpha <= uThreshold) {
            float quotient = max(
              0.0,
              (nodeExitT - primaryT) / max(primaryDt, 1.0e-30) - 1.0e-4
            );
            int advance = min(
              uMarchSteps - primaryLatticeIndex,
              max(1, int(floor(quotient)) + 1)
            );
            primaryPrev = primaryT + primaryDt * float(advance - 1);
            primaryT += primaryDt * float(advance);
            primaryLatticeIndex += advance;
            continue;
          }
          primaryOccupiedUntil = max(nodeExitT, primaryT + primaryDt);
        }
        if (densityAtFractal(ro + rd * primaryT) > uThreshold) {
          primaryHit = true;
          break;
        }
        primaryPrev = primaryT;
        primaryT += primaryDt;
        primaryLatticeIndex++;
      }
      if (primaryHit) {
        float primaryLo = primaryPrev;
        primaryHi = primaryT;
        for (int i = 0; i < REFINE_STEPS; i++) {
          float mid = (primaryLo + primaryHi) * 0.5;
          if (densityAtFractal(ro + rd * mid) > uThreshold) {
            primaryHi = mid;
          } else {
            primaryLo = mid;
          }
        }
      }
    }
`,
  );
}
