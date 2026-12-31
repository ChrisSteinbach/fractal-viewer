/**
 * The sphere-inversion arm's GLSL: the seed orbit's fold and union, which
 * replaces the descent bodies wholesale.
 */
import {
  SPHERE_INVERSION_FOLD_DOMAIN,
  SPHERE_INVERSION_FOLD_EXHAUSTED,
  SPHERE_INVERSION_FOLD_POLE,
  SPHERE_INVERSION_MAX_DEPTH,
} from "../shape/sphere-inversion";
import {
  SPHERE_INVERSION_GLSL_COLOR_SLOTS as SURFACE_SPHERE_INVERSION_COLOR_SLOTS,
  SPHERE_INVERSION_GLSL_MAX_GENERATORS as SURFACE_SPHERE_INVERSION_MAX_GENERATORS,
  SPHERE_INVERSION_GLSL_TABLE_ENTRIES as SURFACE_SPHERE_INVERSION_TABLE_ENTRIES,
} from "../distance/surface-sphere-inversion-gpu";
import { inversionDistanceShaderSource } from "../shape/inversion";

/**
 * SURFACE_SPHERE_INVERSION: the sphere-inversion seed orbit's 3D fragment
 * arm — `surface-sphere-inversion-gpu.ts`'s WGSL `siEstimate` in GLSL,
 * statement for statement (a test normalizes the two dialects and compares
 * them token for token), so it carries the same four recorded departures
 * from the CPU oracle: the unit-arrangement radial reject + nearest-centre
 * search, the absolute f32 slack, the `2^-20·r` pole floor, and the ignored
 * cutoff. The tables are that module's deduplicated wire, packed unchanged
 * into a std140 block. Replaces the descent bodies wholesale, so it is an
 * ALTERNATIVE to the escape, bulb, lens and balloon arms.
 */
export const sphereInversionArmGlsl = (): string => /* glsl */ `
  /** The table wire (packSphereInversionGpuTables, 3D: one (c.xyz, ±r)
   * vec4 per generalized ball — generators, seed members, then per
   * generator its seed images and gap balls) and the per-generation
   * "By Transform" colours. A block, not default uniforms: 218 vec4 would
   * blow WebGL2's guaranteed 224 fragment uniform vectors on their own. */
  layout(std140) uniform SurfaceSphereInv3 {
    vec4 uSiTable[${SURFACE_SPHERE_INVERSION_TABLE_ENTRIES}];
    vec4 uSiColor[${SURFACE_SPHERE_INVERSION_COLOR_SLOTS}];
  };
  /** (n, s, D, s + n - 1). */
  uniform ivec4 uSiCounts;
  /** (shared generator radius, its square, pole floor², slack). */
  uniform vec4 uSiRadii;
  /** 1 when the tables are a unit arrangement (the nearest-centre search). */
  uniform int uSiUnit;

  ${inversionDistanceShaderSource("glsl")}

  struct SiResult {
    float d;
    vec3 x;
    int k;
    int status;
    int parent;
    int first;
    int termJ;
    int termGap;
    float ring;
    float clear;
  };

  vec3 siCenter(int i) {
    return uSiTable[i].xyz;
  }

  // Signed radius: the member's sign rides the radius lane.
  float siRadius(int i) {
    return uSiTable[i].w;
  }

  float siMember(vec3 x, int i) {
    float rs = siRadius(i);
    float v = length(x - siCenter(i)) - abs(rs);
    return (rs < 0.0 ? -v : v);
  }

  // sphere-inversion-de.ts's evaluate3 in f32, cutoff ignored.
  SiResult siEstimate(vec3 q, bool signedQuery) {
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    int depth = uSiCounts.z;
    int stride = uSiCounts.w;
    float slack = uSiRadii.w;
    vec3 x = q;
    int k = 0;
    int parent = -1;
    int first = -1;
    int status = ${SPHERE_INVERSION_FOLD_DOMAIN};
    float foldR[${SPHERE_INVERSION_MAX_DEPTH}];
    float foldR2[${SPHERE_INVERSION_MAX_DEPTH}];
    float ring = 1.0;
    // THE FOLD: each pass breaks or spends one inversion of the D budget.
    for (int it = 0; it <= ${SPHERE_INVERSION_MAX_DEPTH}; it++) {
      int found = -1;
      float foundD2 = 0.0;
      if (uSiUnit != 0) {
        if (abs(length(x) - 1.0) < uSiRadii.x + slack) {
          float bestDot = -3.0e38;
          int bestJ = -1;
          for (int j = 0; j < n; j++) {
            if (j == parent) {
              continue;
            }
            float dd = dot(x, siCenter(j));
            if (dd > bestDot) {
              bestDot = dd;
              bestJ = j;
            }
          }
          if (bestJ >= 0) {
            vec3 dv = x - siCenter(bestJ);
            float d2 = dot(dv, dv);
            float rj = siRadius(bestJ);
            if (d2 < rj * rj) {
              found = bestJ;
              foundD2 = d2;
            }
          }
        }
      } else {
        for (int j = 0; j < n; j++) {
          if (j == parent) {
            continue;
          }
          vec3 dv = x - siCenter(j);
          float d2 = dot(dv, dv);
          float rj = siRadius(j);
          if (d2 < rj * rj) {
            found = j;
            foundD2 = d2;
            break;
          }
        }
      }
      if (found < 0) {
        break;
      }
      if (k == depth) {
        status = ${SPHERE_INVERSION_FOLD_EXHAUSTED};
        break;
      }
      vec3 c = siCenter(found);
      float rf = siRadius(found);
      float r2 = rf * rf;
      if (foundD2 <= uSiRadii.z * r2) {
        status = ${SPHERE_INVERSION_FOLD_POLE};
        break;
      }
      x = c + (r2 / foundD2) * (x - c);
      foldR[k] = sqrt(foundD2);
      foldR2[k] = r2;
      ring = min(ring, foldR[k] / rf);
      if (k == 0) {
        first = found;
      }
      k++;
      parent = found;
    }
    SiResult res = SiResult(0.0, x, k, status, parent, first, -1, -1, ring, -1.0);
    if (status == ${SPHERE_INVERSION_FOLD_POLE}) {
      return res;
    }
    int m = depth - k;
    // THE COVER: the folded seed, then each admissible generator's one-step
    // copy and depth-2 gap balls in one pass over the deduplicated wire.
    float best = -3.0e38;
    for (int i = 0; i < s; i++) {
      best = max(best, siMember(x, n + i));
    }
    float gd[${SURFACE_SPHERE_INVERSION_MAX_GENERATORS}];
    for (int i = 0; i < n; i++) {
      float di = length(x - siCenter(i));
      gd[i] = di;
      best = max(best, siRadius(i) - di);
    }
    int termJ = -1;
    int termGap = -1;
    if (best > 0.0) {
      for (int j = 0; j < n; j++) {
        bool isParent = j == parent;
        if (!isParent && m < 1) {
          continue;
        }
        float rj = siRadius(j);
        if (gd[j] - rj >= best) {
          continue;
        }
        int base = n + s + j * stride;
        float copy = gd[j] - rj;
        for (int i = 0; i < s; i++) {
          copy = max(copy, siMember(x, base + i));
        }
        float minGap = 3.0e38;
        int gapArg = 0;
        for (int i = 0; i + 1 < n; i++) {
          int e = base + s + i;
          float v = length(x - siCenter(e)) - siRadius(e);
          if (v < minGap) {
            minGap = v;
            gapArg = i;
          }
        }
        copy = max(copy, -minGap);
        if (copy < best) {
          best = copy;
          termJ = j;
          termGap = -1;
        }
        if (best <= 0.0) {
          break;
        }
        if ((isParent || m >= 2) && minGap < best) {
          best = minGap;
          termJ = j;
          termGap = gapArg;
        }
      }
    }
    // THE TRANSPORT, innermost first, then the absolute f32 slack. A return
    // <= 0 is the folded member signal, untransported, as on the CPU.
    float v = best;
    if (best > 0.0) {
      for (int i = k; i > 0; i--) {
        v = inversionDistanceLowerBound(foldR[i - 1], foldR2[i - 1], v);
      }
      v = max(0.0, v - slack);
    }
    // Transport the exact folded clearance at a member before comparing
    // interior and exterior samples in the normal taps.
    if (signedQuery && status == ${SPHERE_INVERSION_FOLD_DOMAIN} && best <= 0.0) {
      float c = -best;
      for (int i = k; i > 0; i--) {
        c = inversionDistanceLowerBound(foldR[i - 1], foldR2[i - 1], c);
      }
      res.clear = max(0.0, c - slack);
    }
    res.d = v;
    res.termJ = termJ;
    res.termGap = termGap;
    return res;
  }

  // The winning term's word length (GENERATION).
  int siGeneration(SiResult res) {
    if (res.termJ < 0) {
      return res.k;
    }
    if (res.termGap < 0) {
      return res.k + 1;
    }
    return res.k + 2;
  }

  // The binding seed member of the winning intersection, else -1.
  int siSeedMember(SiResult res) {
    if (res.status == ${SPHERE_INVERSION_FOLD_POLE} || res.termGap >= 0) {
      return -1;
    }
    int n = uSiCounts.x;
    int s = uSiCounts.y;
    vec3 x = res.x;
    int seedBase = n;
    float rest = -3.0e38;
    if (res.termJ < 0) {
      for (int i = 0; i < n; i++) {
        rest = max(rest, siRadius(i) - length(x - siCenter(i)));
      }
    } else {
      int j = res.termJ;
      seedBase = n + s + j * uSiCounts.w;
      rest = length(x - siCenter(j)) - siRadius(j);
      for (int i = 0; i + 1 < n; i++) {
        int e = seedBase + s + i;
        rest = max(rest, siRadius(e) - length(x - siCenter(e)));
      }
    }
    float seedMax = -3.0e38;
    int seedArg = -1;
    for (int i = 0; i < s; i++) {
      float v = siMember(x, seedBase + i);
      if (v > seedMax) {
        seedMax = v;
        seedArg = i;
      }
    }
    return (seedMax >= rest ? seedArg : -1);
  }

  float surfaceDE(vec3 p, float cutoff) {
    return siEstimate(p, false).d;
  }

  float surfaceDE(vec3 p) {
    return siEstimate(p, false).d;
  }

  float surfaceNormalDE(vec3 p) {
    SiResult res = siEstimate(p, true);
    return res.clear >= 0.0 ? -res.clear : res.d;
  }

  /** Hit-shading overload, the WGSL core's surfaceDEHitInfo: firstChoice is
   * the GENERATION (main() colours it from uSiColor), trap = generation over
   * D + 2, rings = the fold's closest normalized radial approach, sheets =
   * the binding seed member (0 for a wall, gap ball or pole). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    SiResult res = siEstimate(p, false);
    int generation = siGeneration(res);
    int member = siSeedMember(res);
    firstChoice = generation;
    trap = clamp(float(generation) / float(uSiCounts.z + 2), 0.0, 1.0);
    rings = clamp(res.ring, 0.0, 1.0);
    sheets = member < 0 ? 0.0 : float(member + 1) / float(uSiCounts.y + 1);
    return res.d;
  }
`;
