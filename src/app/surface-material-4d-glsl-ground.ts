/**
 * The 4D ground plane, the 3D floor over the sliced scene: its uniforms
 * and pentagrid albedo, and the shading every miss exit calls.
 */
import {
  PENTAGRID_FLOOR_GLSL,
  pentagridFloorAlbedoSource,
} from "../fractal/pentagrid-floor";

export const SURFACE4_GROUND_UNIFORMS_GLSL = /* glsl */ `\
#if SURFACE_GROUND_PLANE
  uniform float uGroundY;
  uniform float uGroundFadeStart;
  uniform float uGroundFadeEnd;
  uniform float uGroundBallR;
  uniform vec3 uGroundBallC;
  uniform vec3 uGroundAlbedo;
  uniform int uGroundPattern;
  uniform float uGroundTileScale;
  uniform float uGroundEmission;
  /** The pentagrid floor's 32-float wire — the 3D twin's declaration line
   * for line; the body is dimension-free (world xz after the slice) and
   * taken verbatim. */
  uniform float uPentagridData[32];
${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}
#endif`;

export const SURFACE4_GROUND_PLANE_GLSL = /* glsl */ `\
#if SURFACE_GROUND_PLANE
  /** Ground plane, the 3D arm VERBATIM: an infinite one-sided floor at y =
   * uGroundY, dropped below the session ball (uGroundBallC/uGroundBallR —
   * balloonBall's convention, certified to contain the visible set),
   * receiving the fractal's penumbra shadow. Only rays that MISS the
   * fractal reach it: the ball sits strictly above the plane, so along any
   * downward ray every possible surface hit precedes the plane crossing —
   * the floor can never occlude geometry.
   *
   * Nothing here is 4D-aware, deliberately. The floor lives in the SLICED
   * 3D world space the camera orbits, so its geometry, its fade and both
   * analytic ball certificates are dimension-free; the only 4D content is
   * inside surfaceDE, which lifts each tap through uInvRotor and therefore
   * lights the floor with the slice actually being drawn. There is no
   * probe descent in 4D (the width-1 probe split is a fold-GLSL affordance
   * the 4D tracer never grew), so the taps call the public value overload,
   * as the 3D arm calls its own.
   *
   * The one reading worth spelling out is uVisibleRadius: in this tracer it
   * is the FULL 4D radius, not main()'s sliceVisR. That is the right scale
   * for a floor — the fog normalizer and the shadow-step clamp then stay
   * slice-INVARIANT, so the floor under the object does not breathe as the
   * w-slice slider scrubs, where sliceVisR would collapse toward 0 at the
   * slab's edges and take the floor's fog with it.
   *
   * Uniforms live in this arm rather than the shared block so the OFF
   * variants' resolved source stays byte-identical (the uBalloonCenter
   * precedent). */
  /** The out param cov is the trace-alpha coverage flag: 1 where the floor
   * was actually lit, 0 where this function returned the caller's own
   * backdrop. The WebGPU arm counts a PLANE terminal for exactly those
   * pixels, so the two engines' blank-frame arithmetic agrees on a
   * document with a
   * floor. */
  vec3 shadeGroundPlane(
    vec3 ro,
    vec3 rd,
    vec3 background,
    out float cov,
    out float layerCoverage,
    out float layerFog,
    out float layerDepth
  ) {
    cov = 0.0;
    layerCoverage = 0.0;
    layerFog = 0.0;
    layerDepth = 0.0;
    // One-sided: visible from above only; parallel or climbing rays miss.
    if (ro.y <= uGroundY || rd.y >= -1.0e-6) {
      return background;
    }
    float tp = (uGroundY - ro.y) / rd.y;
    vec3 hp = ro + rd * tp;
    vec2 rel = hp.xz - uGroundBallC.xz;
    // Scene-anchored radial fade to the pixel's own backdrop color, so
    // neither a disc edge nor a hard horizon ever shows; past the far
    // band the floor IS the background and the shading below is skipped.
    float fade =
      1.0 - smoothstep(uGroundFadeStart, uGroundFadeEnd, length(rel));
    if (fade <= 0.0) {
      return background;
    }
    cov = 1.0;
    layerCoverage = fade;
    layerDepth = dot(hp - ro, uFocusPlane.xyz);

    // Penumbra shadow toward the light: the hit path's DE loop, adapted
    // for a start OUTSIDE the certified ball. Two analytic gates make the
    // infinite floor affordable — cost proportional to the shadow
    // CORRIDOR, not the floor area:
    //  (a) ball behind: with the floor >= 1.02 R below the center, a
    //      shadow ray whose closest approach to the ball center lies at
    //      or behind its start keeps 8 d / ts >= 1 everywhere (d is at
    //      least |p - C| - R along it, and min_s 8 (sqrt(s^2 + D^2) - R)
    //      / s ~ 8 (0.992 D - R) >= 0 once D >= 1.008 R) — shadow is
    //      exactly 1, zero DE evals.
    //  (b) corridor: a closest approach clearing 1.05 R + 0.3 * along
    //      keeps the penumbra ratio provably >= 1 against the 8 / ts
    //      sharpening (numerically margined across the corridor's
    //      geometries) — again shadow 1 for free. The margin errs toward
    //      marching; the estimator's far field is its value-exact sphere
    //      floor, so the gated and marched answers agree at the boundary.
    // Inside the corridor the loop's exit is outside-AND-receding — the
    // hit path's |sp| > 1.05 R alone would fire immediately down here.
    float shadow = 1.0;
    vec3 toC = uGroundBallC - hp;
    float along = dot(toC, uLightDir);
    float perp2 = dot(toC, toC) - along * along;
    float corridor = uGroundBallR * 1.05 + 0.3 * along;
    if (along > 0.0 && perp2 < corridor * corridor) {
      float ts = uGroundBallR * 4.0e-4;
      for (int i = 0; i < uShadowSteps; i++) {
        vec3 sp = hp + uLightDir * ts;
        float d = surfaceDE(sp);
        shadow = min(shadow, 8.0 * d / ts);
        ts += clamp(d, uGroundBallR * 2.0e-4, uVisibleRadius * 0.1);
        if (shadow < 0.02 ||
            (dot(sp - uGroundBallC, uLightDir) > 0.0 &&
              length(sp - uGroundBallC) > uGroundBallR * 1.05)) {
          break;
        }
      }
      shadow = clamp(shadow, 0.0, 1.0);
    }

    // Contact occlusion: the hit path's AO taps straight up from the
    // floor, skipped once the floor point is provably beyond every tap's
    // reach of the ball (each tap needs DE < tap height, and DE is at
    // least |hp - C| - hh - R — so |hp - C| >= R + 2 hh_max certifies
    // occlusion 0; 0.02 R of margin on top).
    float ao = 1.0;
    float reach = uGroundBallR * (1.02 + 0.04 * float(uAoTaps));
    vec3 relC = hp - uGroundBallC;
    if (dot(relC, relC) < reach * reach) {
      float occ = 0.0;
      float wgt = 1.0;
      float norm = 0.0;
      for (int i = 1; i <= uAoTaps; i++) {
        float hh = uGroundBallR * 0.02 * float(i);
        occ += wgt *
          clamp((hh - surfaceDE(hp + vec3(0.0, hh, 0.0))) / hh, 0.0, 1.0);
        norm += wgt;
        wgt *= 0.6;
      }
      ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
    }

    // The hit path's lighting minus specular (a matte floor), in the same
    // linear space: n is +y, so diffuse is just uLightDir.y.
    float diffuse = max(uLightDir.y, 0.0);
    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(vec3(0.0, 1.0, 0.0));
    vec3 floorAlbedo = uGroundAlbedo;
    if (uGroundPattern == 1) {
      float cell = max(uGroundBallR * uGroundTileScale, 1.0e-4);
      vec2 tile = floor((hp.xz - uGroundBallC.xz) / cell);
      float checker = mod(tile.x + tile.y, 2.0);
      floorAlbedo *= mix(0.035, 1.0, checker);
    } else if (uGroundPattern == 2) {
      // The pentagrid floor, the 3D twin's branch line for line: rel is
      // already this point relative to the ball center, and the footprint
      // is the tier-independent acceptance epsilon at the plane distance.
      floorAlbedo = floorPentagridAlbedo(rel, uAcceptPixelEps * tp);
    }
    vec3 floorLinear = pow(floorAlbedo, vec3(2.2));
    vec3 col = pow(
      floorLinear * (lit + vec3(uGroundEmission)),
      vec3(1.0 / 2.2)
    );

    // Depth fog, the hit path's formula at the plane distance: the fog
    // origin is the ray's closest approach to the ball center (clamped to
    // the segment), so the floor under the fractal stays as crisp as the
    // fractal and the fade band fogs like the far wall it is.
    float dist = tp - clamp(dot(uGroundBallC - ro, rd), 0.0, tp);
    float fog =
      1.0 - exp(-0.12 * pow(dist * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));
    layerFog = clamp(fog, 0.0, 1.0);

    return mix(background, col, fade);
  }

#endif`;
