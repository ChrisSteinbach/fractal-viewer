/**
 * The Solid raymarcher's presentation features: the environment tint and the
 * one-sided floor, layered over an already resolved geometry program.
 */
import {
  SOLID_MAX_MARCH_STEPS,
  spliceVoxelBalloon,
  replaceEveryVoxelSeam,
} from "./voxel-shader-base";
import { isResolvedLatticeTiling } from "../fractal/tiling";
import type { ResolvedTiling } from "../fractal/tiling";
import {
  PENTAGRID_FLOOR_GLSL,
  pentagridFloorAlbedoSource,
} from "../fractal/pentagrid-floor";

/**
 * Emit the one-sided shared floor's shade helper. Without tiling this is the
 * literal historical text; with tiling the floor's shadow and AO read the
 * tiled density authority through the presentation carrier — an infinite
 * lattice repeats content beyond the single-ball shortcuts, so the carrier
 * interval and contains gates replace the AABB gate and "too far" skip.
 */
function voxelFloorHelper(
  environment: boolean,
  tiling: ResolvedTiling | null,
): string {
  if (!tiling) {
    return `  /** Shade only a density MISS against the one-sided shared floor. */
  vec3 shadeVoxelFloor(vec3 ro, vec3 rd, vec3 background) {
    if (ro.y <= uGroundY || rd.y >= -1.0e-6) {
      return background;
    }
    float tp = (uGroundY - ro.y) / rd.y;
    vec3 hp = ro + rd * tp;
    vec2 rel = hp.xz - uGroundBallC.xz;
    float fade = 1.0 - smoothstep(
      uGroundFadeStart,
      uGroundFadeEnd,
      length(rel)
    );
    if (fade <= 0.0) {
      return background;
    }

    // The floor receives a hard density shadow. boxIntersect is the gate:
    // texture reads occur only on the finite AABB segment and the fixed loop
    // bounds the work independently of the floor's infinite analytic extent.
    float shadow = 1.0;
    float lift = max(
      uGroundBallR * 4.0e-4,
      length(uBoundsSize) * uTexel * 0.5
    );
    vec3 shadowOrigin = hp + vec3(0.0, lift, 0.0);
    vec2 shadowRange = boxIntersect(shadowOrigin, uLightDir);
    float shadowNear = max(shadowRange.x, 0.0);
    if (shadowNear < shadowRange.y && shadowRange.y > 0.0) {
      float shadowStep = (shadowRange.y - shadowNear) / float(SHADOW_STEPS);
      float shadowT = shadowNear + shadowStep * 0.5;
      for (int i = 0; i < SHADOW_STEPS; i++) {
        vec3 shadowPos = shadowOrigin + uLightDir * shadowT;
        vec3 uvw = (shadowPos - uBoundsMin) / uBoundsSize;
        if (all(greaterThanEqual(uvw, vec3(0.0))) &&
            all(lessThanEqual(uvw, vec3(1.0))) &&
            texture(uVolume, uvw).a > uThreshold) {
          shadow = 0.0;
          break;
        }
        shadowT += shadowStep;
      }
    }

    // Solid's density AO convention, sampled upward and guarded before every
    // volume read. It is deliberately local and bounded to four taps.
    float occlusion = 0.0;
    float aoStep = max(uGroundBallR * 0.02, lift);
    for (int k = 1; k <= 4; k++) {
      vec3 aoPos = hp + vec3(0.0, aoStep * float(k), 0.0);
      vec3 uvw = (aoPos - uBoundsMin) / uBoundsSize;
      if (all(greaterThanEqual(uvw, vec3(0.0))) &&
          all(lessThanEqual(uvw, vec3(1.0)))) {
        occlusion += texture(uVolume, uvw).a;
      }
    }
    float ao = clamp(1.0 - occlusion * 0.35, 0.0, 1.0);
    float diffuse = max(uLightDir.y, 0.0);
    ${
      environment
        ? "vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *\n      voxelEnvTint(vec3(0.0, 1.0, 0.0));"
        : "float lit = uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow;"
    }

    vec3 floorAlbedo = uGroundAlbedo;
    if (uGroundPattern == 1) {
      float cell = max(uGroundBallR * uGroundTileScale, 1.0e-4);
      ivec2 tile = ivec2(floor((hp.xz - uGroundBallC.xz) / cell));
      int checker = ((tile.x + tile.y) % 2 + 2) % 2;
      floorAlbedo *= mix(0.035, 1.0, float(checker));
    } else if (uGroundPattern == 2) {
      // The pentagrid floor: rel is this point relative to the ball center
      // and the footprint is the pixel-epsilon uniform at the plane
      // distance — the tracers' tier-independent convention.
      floorAlbedo = floorPentagridAlbedo(rel, uPixelEps * tp);
    }
    // Albedo is authored sRGB; light and emission operate in linear space.
    vec3 floorLinear = pow(floorAlbedo, vec3(2.2));
    vec3 col = pow(
      floorLinear * (lit + ${environment ? "vec3(uGroundEmission)" : "uGroundEmission"}),
      vec3(1.0 / 2.2)
    );

    // Surface's floor fog origin: closest approach to the presentation ball
    // along the camera-to-plane segment, then the shared squared exponential.
    float dist = tp - clamp(dot(uGroundBallC - ro, rd), 0.0, tp);
    float fog = 1.0 - exp(-0.12 * pow(
      dist * uFogDensity / max(uGroundBallR, 1.0e-6),
      2.0
    ));
    col = mix(
      col,
      mix(background, uFogTint, uFogTintStrength),
      clamp(fog, 0.0, 1.0)
    );
    return mix(background, col, fade);
  }

`;
  }
  const lattice = isResolvedLatticeTiling(tiling);
  const shadowInterval = lattice
    ? `    LatticeCarrierInterval floorShadowCarrier = latticePresentationInterval(
      shadowOrigin, uLightDir, uTilingContentR, uTilingPresentationR
    );
    bool floorShadowCarrierOk = floorShadowCarrier.ok;
    float floorShadowTEnter = floorShadowCarrier.tEnter;
    float floorShadowTFar = floorShadowCarrier.tFar;`
    : `    float floorShadowTEnter;
    float floorShadowTFar;
    bool floorShadowCarrierOk =
      sphereInterval(shadowOrigin, uLightDir, uTilingPresentationR, floorShadowTEnter, floorShadowTFar);`;
  const aoTap = lattice
    ? `      vec3 aoPos = hp + vec3(0.0, aoStep * float(k), 0.0);
      if (latticePresentationContains(aoPos, uTilingContentR, uTilingPresentationR)) {
        occlusion += densityAt(aoPos);
      }`
    : `      vec3 aoPos = hp + vec3(0.0, aoStep * float(k), 0.0);
      occlusion += densityAt(aoPos);`;
  return `  /** Shade only a density MISS against the one-sided shared floor. */
  vec3 shadeVoxelFloor(vec3 ro, vec3 rd, vec3 background) {
    if (ro.y <= uGroundY || rd.y >= -1.0e-6) {
      return background;
    }
    float tp = (uGroundY - ro.y) / rd.y;
    vec3 hp = ro + rd * tp;
    vec2 rel = hp.xz - uGroundBallC.xz;
    float fade = 1.0 - smoothstep(
      uGroundFadeStart,
      uGroundFadeEnd,
      length(rel)
    );
    if (fade <= 0.0) {
      return background;
    }

    // The floor receives a hard density shadow through the same tiled
    // authority, clipped to the presentation carrier: past it no copy has
    // content, so the ray is fully lit, and the carrier bounds the work
    // independently of the floor's infinite analytic extent.
    float shadow = 1.0;
    float lift = max(
      uGroundBallR * 4.0e-4,
      length(uBoundsSize) * uTexel * 0.5
    );
    vec3 shadowOrigin = hp + vec3(0.0, lift, 0.0);
${shadowInterval}
    if (floorShadowCarrierOk && floorShadowTFar > 0.0) {
      float shadowNear = max(floorShadowTEnter, 0.0);
      float shadowSpan = floorShadowTFar - shadowNear;
      int shadowSteps = min(
        ${String(SOLID_MAX_MARCH_STEPS)},
        max(SHADOW_STEPS, int(ceil(shadowSpan / max(lift * 1.5, 1.0e-6))))
      );
      float shadowStep = shadowSpan / float(shadowSteps);
      float shadowT = shadowNear + shadowStep * 0.5;
      for (int i = 0; i < shadowSteps; i++) {
        if (densityAt(shadowOrigin + uLightDir * shadowT) > uThreshold) {
          shadow = 0.0;
          break;
        }
        shadowT += shadowStep;
      }
    }

    // Solid's density AO convention, sampled upward through the same tiled
    // authority. The lattice arm gates each tap on the presentation carrier —
    // a tap outside the artificial window is open space, so the window never
    // contributes AO. Deliberately local and bounded to four taps.
    float occlusion = 0.0;
    float aoStep = max(uGroundBallR * 0.02, lift);
    for (int k = 1; k <= 4; k++) {
${aoTap}
    }
    float ao = clamp(1.0 - occlusion * 0.35, 0.0, 1.0);
    float diffuse = max(uLightDir.y, 0.0);
    ${
      environment
        ? "vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *\n      voxelEnvTint(vec3(0.0, 1.0, 0.0));"
        : "float lit = uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow;"
    }

    vec3 floorAlbedo = uGroundAlbedo;
    if (uGroundPattern == 1) {
      float cell = max(uGroundBallR * uGroundTileScale, 1.0e-4);
      ivec2 tile = ivec2(floor((hp.xz - uGroundBallC.xz) / cell));
      int checker = ((tile.x + tile.y) % 2 + 2) % 2;
      floorAlbedo *= mix(0.035, 1.0, float(checker));
    } else if (uGroundPattern == 2) {
      // The pentagrid floor: rel is this point relative to the ball center
      // and the footprint is the pixel-epsilon uniform at the plane
      // distance — the tracers' tier-independent convention.
      floorAlbedo = floorPentagridAlbedo(rel, uPixelEps * tp);
    }
    // Albedo is authored sRGB; light and emission operate in linear space.
    vec3 floorLinear = pow(floorAlbedo, vec3(2.2));
    vec3 col = pow(
      floorLinear * (lit + ${environment ? "vec3(uGroundEmission)" : "uGroundEmission"}),
      vec3(1.0 / 2.2)
    );

    // Surface's floor fog origin: closest approach to the presentation ball
    // along the camera-to-plane segment, then the shared squared exponential.
    float dist = tp - clamp(dot(uGroundBallC - ro, rd), 0.0, tp);
    float fog = 1.0 - exp(-0.12 * pow(
      dist * uFogDensity / max(uGroundBallR, 1.0e-6),
      2.0
    ));
    col = mix(
      col,
      mix(background, uFogTint, uFogTintStrength),
      clamp(fog, 0.0, 1.0)
    );
    return mix(background, col, fade);
  }

`;
}

/**
 * Layer the two presentation features over one already-resolved geometry /
 * acceleration program. This ordering is intentional: presentation never
 * chooses a query implementation, so adding it cannot drop Balloon's echo or
 * the hierarchy's conservative traversal. When `tiling` is present the
 * floor's shadow/AO queries read the tiled density authority through the
 * presentation carrier (see {@link voxelFloorHelper}).
 */
export function buildVoxelPresentationFragment(
  input: string,
  balloon: boolean,
  environment: boolean,
  floor: boolean,
  tiling: ResolvedTiling | null = null,
): string {
  let source = input;
  let presentationUniforms = "";
  if (environment) {
    presentationUniforms += `  // Surface-parity two-stop hue environment.\n  uniform float uEnvLight;\n`;
  }
  if (floor) {
    presentationUniforms += `  // Shared world-space presentation floor.\n  uniform float uGroundY;\n  uniform float uGroundFadeStart;\n  uniform float uGroundFadeEnd;\n  uniform float uGroundBallR;\n  uniform vec3 uGroundBallC;\n  uniform vec3 uGroundAlbedo;\n  uniform int uGroundPattern;\n  uniform float uGroundTileScale;\n  uniform float uGroundEmission;\n  // The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's\n  // packFloorPentagridUniforms) and the frame's pixel footprint — both\n  // read only by the pattern-2 floor branch.\n  uniform float uPentagridData[32];\n  uniform float uPixelEps;\n`;
  }
  source = spliceVoxelBalloon(
    source,
    "  uniform float uFogTintStrength;\n",
    `  uniform float uFogTintStrength;\n${presentationUniforms}`,
  );

  const envHelper = environment
    ? `  /** Surface's normalized two-stop hue convention: strength changes
    * tint, never the light's peak brightness. */
  vec3 voxelEnvTint(vec3 n) {
    vec3 e = mix(uBgBottom, uBgTop, n.y * 0.5 + 0.5);
    return mix(vec3(1.0), e / max(max(e.r, max(e.g, e.b)), 1.0e-4), uEnvLight);
  }

`
    : "";
  // The pentagrid body BEFORE the floor helper — GLSL needs declaration
  // before use, and both shadeVoxelFloor variants call it.
  const floorHelper = floor
    ? `${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}${voxelFloorHelper(environment, tiling)}`
    : "";
  source = spliceVoxelBalloon(
    source,
    "  void main() {\n",
    `${envHelper}${floorHelper}  void main() {\n`,
  );
  if (environment) {
    source = spliceVoxelBalloon(
      source,
      `    float lit = uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow;
    // Light in linear space: base is sRGB-authored (color.ts), so
`,
      `    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      voxelEnvTint(n);
    // Light in linear space: base is sRGB-authored (color.ts), so
`,
    );
  }

  if (floor) {
    const miss = `      outColor = vec4(background, 1.0);
      return;
`;
    source = replaceEveryVoxelSeam(
      source,
      miss,
      `      outColor = vec4(shadeVoxelFloor(ro, rd, background), 1.0);
      return;
`,
      balloon ? 1 : 2,
    );
  }
  return source;
}
