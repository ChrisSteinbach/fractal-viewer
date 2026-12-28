/**
 * The Solid raymarcher's finite and lattice tiling arms, with and without the
 * balloon.
 */
import { SOLID_MAX_MARCH_STEPS, spliceVoxelBalloon } from "./voxel-shader-base";
import { latticePresentationCarrierSource } from "../fractal/lattice-march";
import { shapeSdfSource } from "../fractal/shapes";
import {
  isResolvedLatticeTiling,
  LATTICE_TILING_CODE,
  latticeFoldSource,
  tilingFoldSource,
  tilingGroupCode,
} from "../fractal/tiling";
import type { ResolvedTiling } from "../fractal/tiling";

/** A finite number as a shader float literal, mirroring tiling.ts's own. */
function shaderFloatLit(x: number): string {
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** The baked-source identity of a resolved tiling block — the part a program
 * compiles (the group's roots, the analytic clip SDF, the lattice's normalized
 * fade ratio), as opposed to the live uniforms (lattice h, presentation radii).
 * JSON round-trips f64 exactly, the surface-material install-key discipline. */
export function tilingSourceKey(tiling: ResolvedTiling): string {
  if (isResolvedLatticeTiling(tiling)) {
    return JSON.stringify({
      kind: "lattice",
      clip: tiling.clip ?? null,
      fadeRatio:
        tiling.presentation.fadeStartRadius / tiling.presentation.outerRadius,
    });
  }
  return JSON.stringify({ group: tiling.group, clip: tiling.clip ?? null });
}

/**
 * Build the query-space tiling arm over the unchanged canonical density
 * texture: the finite-reflection or mirrored-lattice fold, the gates, and the
 * presentation carrier that replaces the source-AABB ray interval.
 *
 * Every density and color query — primary, refine, gradient, shadow, AO,
 * floor shadow and floor AO — folds first through one shared wrapper, so no
 * path can draw a different object. The clip (analytic only, baked from the
 * authored ShapeSpec exactly like the surface tracers) narrows the folded
 * source; the lattice additionally gates the certified origin ball and the
 * presentation carrier (a probe outside the artificial window is open space,
 * never geometry, shadow or AO).
 *
 * The ray interval is independent of the source texture AABB: the finite arm
 * marches the exact ball of the AABB's farthest corner norm (the fold's
 * isometry confines every copy to it), the lattice marches the shared
 * sphere ∩ attractor-y slab carrier. Step budgets scale with the interval so
 * the source-voxel stride is retained, capped at {@link SOLID_MAX_MARCH_STEPS}.
 *
 * The absent path never calls this builder, preserving the literal source.
 * Finite tiling composes beneath Balloon's inversion. Its source rays use
 * the reflected copy ball, while the echo retains its own broad interval.
 * The max-density hierarchy is suspended while tiled (a straight visible ray maps
 * to reflected source segments, so the node skip is not valid across them).
 */
export function buildVoxelTilingGeometry(
  input: string,
  tiling: ResolvedTiling,
  balloon = false,
): string {
  let source = input;
  const lattice = isResolvedLatticeTiling(tiling);
  const clipSource = tiling.clip
    ? `${shapeSdfSource(tiling.clip, "glsl", "tilingClipSdf")}\n`
    : "";
  const clipGate = tiling.clip
    ? "    if (tilingClipSdf(q) > 0.0) return false;\n"
    : "";
  const foldSource = lattice
    ? latticeFoldSource("glsl", 3, "voxelTilingFold")
    : tilingFoldSource(tiling.info, "glsl", "voxelTilingFold");
  const code = lattice ? LATTICE_TILING_CODE : tilingGroupCode(tiling.group);
  const queryBody = lattice
    ? `    if (uTilingGroup != ${code}) return false;
    // Probes outside the finite presentation carrier are OPEN SPACE: the
    // artificial window must never read as geometry, cast a shadow or
    // contribute AO (lattice-march.ts's contract).
    if (!latticePresentationContains(p, uTilingContentR, uTilingPresentationR)) {
      return false;
    }
    q = voxelTilingFold(p, uTilingH);
    if (length(q) > uTilingContentR) return false;
${clipGate}    return true;`
    : `    if (uTilingGroup != ${code}) return false;
    TilingFoldResult folded = voxelTilingFold(p);
    if (!folded.ok) return false;
    q = folded.point;
${clipGate}    return true;`;
  const carrierSource = lattice
    ? latticePresentationCarrierSource(3, "glsl")
    : `  /** Exact origin-centred sphere interval — the finite arm's presentation
   * carrier: the fold preserves |p| (every wall passes through the origin),
   * so all copies of the source box lie within ball(0, uTilingPresentationR). */
  bool sphereInterval(vec3 ro, vec3 rd, float radius, out float tEnter, out float tFar) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) return false;
    float root = sqrt(disc);
    tEnter = -b - root;
    tFar = -b + root;
    return tEnter <= tFar;
  }
`;
  const uniformBlock = lattice
    ? `  uniform int uTilingGroup;
  uniform float uTilingH;
  uniform float uTilingContentR;
  uniform float uTilingPresentationR;
`
    : `  uniform int uTilingGroup;
  uniform float uTilingPresentationR;
`;
  source = spliceVoxelBalloon(
    source,
    "  uniform float uFogTintStrength;\n",
    `  uniform float uFogTintStrength;
  // Space tiling: every density/color query folds first through the baked
  // group (or mirrored lattice) below. The canonical density volume is
  // unchanged; uTilingGroup is the frozen wire code (finite 1..6, lattice 7,
  // 0 off) and doubles as the stale-uniform guard.
${uniformBlock}`,
  );
  const foldQueries = `${foldSource}
${carrierSource}
${clipSource}  bool tilingFoldQuery(vec3 p, out vec3 q) {
${queryBody}
  }
`;
  if (balloon) {
    // The Balloon arm already owns every public density/color query. Wrap
    // its bounded sampler so both p and I(p) read the tiled source, including
    // the canonical RGB and strict echo attribution used by palette/tint.
    source = spliceVoxelBalloon(
      source,
      `  vec4 boundedVolumeSample(vec3 p) {
    vec3 uvw = (p - uBoundsMin) / uBoundsSize;
    if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) {
      return vec4(0.0);
    }
    return texture(uVolume, uvw);
  }
`,
      `  vec4 canonicalVolumeSample(vec3 p) {
    vec3 uvw = (p - uBoundsMin) / uBoundsSize;
    if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) {
      return vec4(0.0);
    }
    return texture(uVolume, uvw);
  }

${foldQueries}
  vec4 boundedVolumeSample(vec3 p) {
    vec3 q;
    if (!tilingFoldQuery(p, q)) return vec4(0.0);
    return canonicalVolumeSample(q);
  }
`,
    );
    return buildVoxelTiledBalloonIntervals(source, code);
  }
  source = spliceVoxelBalloon(
    source,
    `  float densityAt(vec3 p) {
    return texture(uVolume, (p - uBoundsMin) / uBoundsSize).a;
  }

  vec3 colorAt(vec3 p) {
    return texture(uVolume, (p - uBoundsMin) / uBoundsSize).rgb;
  }
`,
    `  // ClampToEdge is correct sampler state for the ordinary box march, but
  // WRONG for a folded query: outside the finite source volume means zero,
  // not a boundary voxel smeared across the chamber.
  vec4 boundedVolumeSample(vec3 p) {
    vec3 uvw = (p - uBoundsMin) / uBoundsSize;
    if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) {
      return vec4(0.0);
    }
    return texture(uVolume, uvw);
  }

${foldQueries}

  float densityAt(vec3 p) {
    vec3 q;
    if (!tilingFoldQuery(p, q)) return 0.0;
    return boundedVolumeSample(q).a;
  }

  vec3 colorAt(vec3 p) {
    vec3 q;
    if (!tilingFoldQuery(p, q)) return vec3(0.0);
    return boundedVolumeSample(q).rgb;
  }
`,
  );
  const interval = lattice
    ? `    LatticeCarrierInterval latticeCarrier = latticePresentationInterval(
      ro, rd, uTilingContentR, uTilingPresentationR
    );
    bool carrierOk = latticeCarrier.ok && uTilingGroup == ${code};
    float tEnter = latticeCarrier.tEnter;
    float tFar = latticeCarrier.tFar;`
    : `    float tEnter;
    float tFar;
    bool carrierOk = uTilingGroup == ${code} &&
      sphereInterval(ro, rd, uTilingPresentationR, tEnter, tFar);`;
  source = spliceVoxelBalloon(
    source,
    `    vec2 tRange = boxIntersect(ro, rd);
    float tFar = tRange.y;
    float t = max(tRange.x, 0.0);
    if (tRange.x > tRange.y || tFar <= 0.0) {
      outColor = vec4(background, 1.0);
      return;
    }

    float dt = (tFar - t) / float(uMarchSteps);
    t += dt * hash(gl_FragCoord.xy);
`,
    `    // The presentation interval replaces the source AABB: reflected
    // copies sit outside it, and the carrier is where the accepted set can
    // be. The lattice arm's interval is the shared sphere ∩ attractor-y
    // slab; the finite arm's is the exact ball of the AABB's farthest
    // corner norm.
${interval}
    if (!carrierOk || tFar <= 0.0) {
      outColor = vec4(background, 1.0);
      return;
    }
    float t = max(tEnter, 0.0);
    float tSpan = tFar - t;
    float baseSpan = max(max(uBoundsSize.x, uBoundsSize.y), uBoundsSize.z);
    // Scale the step budget with the interval so the source-voxel stride
    // the untiled 220 was tuned for is retained, and cap it so a far
    // camera cannot turn the draw into an unbounded loop.
    int marchSteps = min(
      ${String(SOLID_MAX_MARCH_STEPS)},
      max(uMarchSteps, int(ceil(tSpan * float(uMarchSteps) / max(baseSpan, 1.0e-6))))
    );
    float dt = tSpan / float(marchSteps);
    t += dt * hash(gl_FragCoord.xy);
`,
  );
  source = spliceVoxelBalloon(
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
    `    // --- primary march: first sample past the isosurface -------------------
    float tPrev = t;
    bool hit = false;
    for (int i = 0; i < marchSteps; i++) {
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
  );
  const shadowInterval = lattice
    ? `    LatticeCarrierInterval shadowCarrier = latticePresentationInterval(
      sp, uLightDir, uTilingContentR, uTilingPresentationR
    );
    bool shadowCarrierOk = shadowCarrier.ok;
    float shadowTEnter = shadowCarrier.tEnter;
    float shadowTFar = shadowCarrier.tFar;`
    : `    float shadowTEnter;
    float shadowTFar;
    bool shadowCarrierOk =
      sphereInterval(sp, uLightDir, uTilingPresentationR, shadowTEnter, shadowTFar);`;
  source = spliceVoxelBalloon(
    source,
    `    // Hard shadow ray: march from just off the surface toward the light; any
    // above-threshold sample occludes.
    float shadow = 1.0;
    vec3 sp = pos + n * inset * 1.5;
    float shadowStep = inset * 1.5;
    for (int i = 0; i < SHADOW_STEPS; i++) {
      sp += uLightDir * shadowStep;
      vec3 uvw = (sp - uBoundsMin) / uBoundsSize;
      if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) {
        break; // left the volume: reached the light.
      }
      if (texture(uVolume, uvw).a > uThreshold) {
        shadow = 0.0;
        break;
      }
    }
`,
    `    // The shadow ray marches through its OWN presentation carrier: past it
    // no copy has content, so the ray is fully lit. The step count keeps
    // the ~1.5-voxel stride the fixed 48 steps held on the source box.
    float shadow = 1.0;
    vec3 sp = pos + n * inset * 1.5;
${shadowInterval}
    if (shadowCarrierOk && shadowTFar > 0.0) {
      float shadowNear = max(shadowTEnter, 0.0);
      float shadowSpan = shadowTFar - shadowNear;
      int shadowSteps = min(
        ${String(SOLID_MAX_MARCH_STEPS)},
        max(SHADOW_STEPS, int(ceil(shadowSpan / max(inset * 1.5, 1.0e-6))))
      );
      float shadowStep = shadowSpan / float(shadowSteps);
      float shadowT = shadowNear + shadowStep * 0.5;
      for (int i = 0; i < shadowSteps; i++) {
        if (densityAt(sp + uLightDir * shadowT) > uThreshold) {
          shadow = 0.0;
          break;
        }
        shadowT += shadowStep;
      }
    }
`,
  );
  const coverage = lattice
    ? `
    // The lattice is unbounded, so the artificial 8R->10R window fades the
    // displayed hit toward the backdrop — coverage only, never a distance
    // term, shadow or AO source, and hit alpha stays terminal.
    float tilingCoverage = latticePresentationVisibility(
      pos,
      uTilingPresentationR * ${shaderFloatLit(tiling.presentation.fadeStartRadius / tiling.presentation.outerRadius)},
      uTilingPresentationR
    );
    col = mix(background, col, tilingCoverage);
`
    : "";
  return spliceVoxelBalloon(
    source,
    `    float fogR = 0.5 * length(uBoundsSize);
    float fog = 1.0 -
      exp(-0.12 * pow((hi - max(tRange.x, 0.0)) * uFogDensity / max(fogR, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
`,
    `    // Fog origin is the presentation carrier's entry (copies can sit far
    // outside the source box), while the unit stays the source box
    // half-diagonal so the Fog control's established scale is unchanged.
    float fogR = 0.5 * length(uBoundsSize);
    float fog = 1.0 -
      exp(-0.12 * pow((hi - max(tEnter, 0.0)) * uFogDensity / max(fogR, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
${coverage}`,
  );
}

/**
 * Retain Balloon's separate source/echo marches, adapting only the source
 * interval to the reflected copy ball. An echo-only hit may sit outside that
 * ball or on a ray that misses it, so no source-carrier rejection may return
 * from the fragment before the broad echo march runs.
 */
function buildVoxelTiledBalloonIntervals(input: string, code: number): string {
  let source = spliceVoxelBalloon(
    input,
    "  vec3 balloonInvert(vec3 p) {",
    `  vec2 tiledSourceIntersect(vec3 ro, vec3 rd) {
    float tEnter;
    float tFar;
    if (uTilingGroup != ${code} ||
        !sphereInterval(ro, rd, uTilingPresentationR, tEnter, tFar)) {
      return vec2(1.0, -1.0);
    }
    return vec2(tEnter, tFar);
  }

  vec3 balloonInvert(vec3 p) {`,
  );
  source = spliceVoxelBalloon(
    source,
    `    // Keep the original primary AABB interval, step count, jitter phase, and
    // source sample: enabling a union must never erase a thin source hit by
    // stretching its phase over the much longer echo interval. The echo gets
    // its own march; the earlier refined hit is exactly the first hit of
    // max(primary, echo).
    vec2 tRange = boxIntersect(ro, rd);`,
    `    // The primary is the whole finite tiled field. Keep its interval and
    // source-voxel stride independent of the broad echo march, so enabling
    // the union cannot erase a thin reflected source hit.
    vec2 tRange = tiledSourceIntersect(ro, rd);`,
  );
  source = spliceVoxelBalloon(
    source,
    "      float primaryDt = (primaryFar - primaryT) / float(uMarchSteps);",
    `      float primarySpan = primaryFar - primaryT;
      float primaryBaseSpan = max(max(uBoundsSize.x, uBoundsSize.y), uBoundsSize.z);
      int primarySteps = min(
        ${String(SOLID_MAX_MARCH_STEPS)},
        max(uMarchSteps, int(ceil(primarySpan * float(uMarchSteps) / max(primaryBaseSpan, 1.0e-6))))
      );
      float primaryDt = primarySpan / float(primarySteps);`,
  );
  source = spliceVoxelBalloon(
    source,
    "      for (int i = 0; i < uMarchSteps; i++) {",
    "      for (int i = 0; i < primarySteps; i++) {",
  );
  source = spliceVoxelBalloon(
    source,
    `    // The shell receives shadows but never casts them: intersect its
    // light ray with the ORIGINAL volume and sample only the fractal density.
    // Starting an exterior shell hit with the old "leave box => lit" loop
    // would never reach the attractor and could not paint its shadow.`,
    `    // The shell receives shadows but never casts them. Intersect the
    // light ray with the tiled source's full carrier and sample only that
    // field, including reflected copies beyond the canonical volume box.`,
  );
  source = spliceVoxelBalloon(
    source,
    "    vec2 shadowRange = boxIntersect(sp, uLightDir);",
    "    vec2 shadowRange = tiledSourceIntersect(sp, uLightDir);",
  );
  source = spliceVoxelBalloon(
    source,
    "      float shadowStep = (shadowRange.y - shadowNear) / float(SHADOW_STEPS);",
    `      float shadowSpan = shadowRange.y - shadowNear;
      int shadowSteps = min(
        ${String(SOLID_MAX_MARCH_STEPS)},
        max(SHADOW_STEPS, int(ceil(shadowSpan / max(inset * 1.5, 1.0e-6))))
      );
      float shadowStep = shadowSpan / float(shadowSteps);`,
  );
  return spliceVoxelBalloon(
    source,
    "      for (int i = 0; i < SHADOW_STEPS; i++) {",
    "      for (int i = 0; i < shadowSteps; i++) {",
  );
}
