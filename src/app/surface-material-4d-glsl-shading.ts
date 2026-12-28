/**
 * The 4D hit path: the finish, pattern and backdrop bodies it splices, and
 * the rest of main() - attribution, normal, base colour, shadow, occlusion,
 * fog and the output composition.
 */
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../fractal/background-shape";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../fractal/surface-finish";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";

export const SURFACE4_SHADING_DECLS_GLSL = /* glsl */ `\
#if SURFACE_FINISH
  /** surface-finish.ts's ONE lighting body, GLSL dialect — the 3D twin's
   * splice line for line; define-gated because it is value- not
   * byte-identical to the fixed formula at the classic lanes. */
  ${surfaceFinishShadeSource(SURFACE_FINISH_GLSL, true, true)}
#endif
#if SURFACE_PATTERN
  /** One compact native-carrier calibration per built DE/session; deliberately
   * outside the fixed per-map std140 block. */
  uniform vec4 uPatternCalibration;
#if SURFACE_SCHEDULE
  vec4 patternScheduleCenter4;
  vec4 patternScheduleExtent4;
#endif
  /** The SURFACE_PATTERN shading arm's ONE shared body — the 3D tracer's
   * splice, character for character (surface-pattern-shade.ts): the two
   * tracers differ only in how main() reconstructs and normalizes the
   * source hit, never in the pattern arithmetic. */
  ${surfacePatternShadeSource()}
#endif
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}`;

export const SURFACE4_SHADING_GLSL = /* glsl */ `\
    vec3 pos = ro + rd * t;

    // One hit-info evaluation for the coloring extras: the hit point's
    // depth-0 greedy map, orbit-trap coordinate, and rings/sheets traps
    // (the distance itself is discarded — the march already accepted this
    // point).
    int firstChoice;
    float trap;
    float rings;
    float sheets;
    float sStar;
#if SURFACE_BALLOON
    // Argmin routing: a shell hit's extras come from the descent at its
    // INVERTED query point, and cpos carries that point to the
    // height/radius color sources below.
    vec3 cpos;
    float shell;
    surfaceDEBalloonHitInfo(
      pos,
      cpos,
      shell,
      firstChoice,
      trap,
      rings,
      sheets,
      sStar
    );
#else
    surfaceDE(pos, firstChoice, trap, rings, sheets, sStar);
#endif

    // --- shade --------------------------------------------------------------
    // Normal from the DE gradient (tetrahedron offsets: four samples instead
    // of six), probed at the hit's own resolution scale. A hit with a
    // vanishing gradient still needs SOME normal; face the camera rather
    // than dividing by ~zero.
    float h = max(uPixelEps * t, uBoundingRadius * 2.0e-4);
    vec2 e = vec2(1.0, -1.0) * 0.5773;
    vec3 grad = e.xyy * surfaceDE(pos + e.xyy * h) +
      e.yyx * surfaceDE(pos + e.yyx * h) +
      e.yxy * surfaceDE(pos + e.yxy * h) +
      e.xxx * surfaceDE(pos + e.xxx * h);
    vec3 n = dot(grad, grad) > 1e-12 ? normalize(grad) : -rd;

    // Base color by source. Sources 1-5 sample the LUT built CPU-side by
    // color.ts's ONE ramp definition — no ramp math lands here; rings and
    // sheets arrive pre-normalized from the descent.
    vec3 base;
    if (uColorSource == 0) {
#if SURFACE_CONDENSATION
      base = uMapColorSigma[clamp(firstChoice, 0, uShadeCount - 1)].xyz;
#else
      base = uMapColorSigma[clamp(firstChoice, 0, uMapCount - 1)].xyz;
#endif
    } else {
      float u;
      if (uColorSource == 1) {
        u = trap;
#if SURFACE_BALLOON
      // The winning term's SOURCE point: a shell hit reads its
      // PRE-inversion geometry, so the ramps sweep the same range as the
      // fractal's own instead of clamping at the far wall. Both
      // position-driven sources take it. The radius source keeps the
      // radius-band normalization and the slab lift unchanged — see the
      // non-balloon branches in this module's source, which this variant
      // replaces rather than extends — with cpos for pos, and sStar the
      // SHELL descent's own segment parameter, so point and w stay a pair.
      } else if (uColorSource == 2) {
        u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        vec4 q4 = uInvRotor * vec4(cpos, uW0 + sStar * uSliceHalfW);
        u = clamp(
          (length(q4 - uRadiusCenter4) - uRadiusMinD) * uRadiusInvRange,
          0.0,
          1.0
        );
#else
      } else if (uColorSource == 2) {
        // Height normalizes against the visible bounding sphere. The 4D
        // radius is slice-invariant, so height (a plain 3D world-space
        // coordinate) doesn't swim as uW0 slides either.
        u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        // The TRUE 4D radius, matching the cloud's 4D radius color mode:
        // lift the hit back into the attractor frame and measure its
        // distance from the probe's 4D center, normalized over the
        // content band [minD, maxD] the way buildColors4's radius branch
        // normalizes over the radius band — dividing by the full visible
        // radius instead used only the narrow sub-band [minD, maxD]/visR4
        // of the ramp, which in 4D rendered whole frames in one hue.
        // length() of a center-relative offset is rotation-invariant and
        // the band is an attractor-frame constant, so this reading is
        // invariant under BOTH rotor spins and slice moves — unlike a
        // plain 3D length(pos), which would swim under either.
        //
        // Under a slab (uSliceHalfW > 0) the hit can sit anywhere in |w -
        // uW0| <= uSliceHalfW; the descent's sStar — the deepest level
        // winner's segment parameter — places it, so the ramp reads the
        // hit's OWN w rather than flattening to the slab's centre plane.
        // At uSliceHalfW = 0, sStar is 0 and this is the slice plane
        // exactly, bit for bit.
        vec4 q4 = uInvRotor * vec4(pos, uW0 + sStar * uSliceHalfW);
        u = clamp(
          (length(q4 - uRadiusCenter4) - uRadiusMinD) * uRadiusInvRange,
          0.0,
          1.0
        );
#endif
      } else if (uColorSource == 4) {
        u = rings;
      } else {
        u = sheets;
      }
      base = texture(uColorLUT, vec2(u, 0.5)).rgb;
    }
#if SURFACE_BALLOON
    // balloon-de.ts's renderer-neutral coordinate: cpos is the exact
    // pre-inversion visible-3D source query whose shell image won.
    if (uBalloonPaletteEnabled > 0.5 && shell > 0.5) {
      float balloonU = clamp(
        length(cpos - uBalloonCenter) / uBalloonRho,
        0.0,
        1.0
      );
      float balloonIndex = min(floor(balloonU * 256.0), 255.0);
      base = texture(
        uBalloonColorLUT,
        vec2((balloonIndex + 0.5) / 256.0, 0.5)
      ).rgb;
    }
    // The echo's own tint, on the BASE ALBEDO before lighting — shell
    // restricts it to the inverted term (the oracle's own attribution;
    // ties go to the fractal), so a fractal-term hit is untouched at any
    // strength. strength 0 (the default) makes this mix(base,
    // uBalloonTint, 0.0) == base — today's frame byte for byte.
    base = mix(base, uBalloonTint, uBalloonTintStrength * shell);
#endif
#if SURFACE_PATTERN
    // Patterned albedo, BEFORE lighting and fog — the document's order:
    // color source -> balloon palette -> tint -> pattern -> lighting -> fog.
    // The pattern is object-attached, so the albedo reads the RAW attractor
    // point, reconstructed by reversing the render's remaps in the
    // surface-pattern-frame.ts order (visible hit -> balloon source query
    // -> inverse 4D view -> final inverse). The hit's OWN w is inserted
    // BEFORE the inverse rotor — doing it afterward would screen-lock any
    // w-mixing pose — via the winning descent's segment parameter sStar;
    // the affine final inverse then lands in the raw attractor frame, and
    // the raw bounding radius (never the live slice radius) normalizes.
    // The hit's own slot picks its material from the shared B lane; the
    // footprint is the tier-INDEPENDENT acceptance epsilon at the hit
    // depth, normalized by the raw bounding radius, so preview and settle
    // tiers cannot change the material detail.
#if SURFACE_SCHEDULE
    vec4 patternRaw = patternScheduleCenter4 + sStar * patternScheduleExtent4;
    vec2 patternBound = surface4LevelBound(uScheduleDepth);
    vec3 objectP = patternRaw.xyz / patternBound.x;
    float patternFootprint = uAcceptPixelEps * t / patternBound.x;
#else
    vec4 patternSource4 = vec4(pos, uW0 + sStar * uSliceHalfW);
#if SURFACE_BALLOON
    if (shell > 0.5) {
      patternSource4 = vec4(cpos, uW0 + sStar * uSliceHalfW);
    }
#endif
    vec4 patternLifted = uInvRotor * patternSource4;
    vec4 patternRaw = uFinalInvM * patternLifted + uFinalInvT;
    vec3 objectP = patternRaw.xyz / uBoundingRadius;
    float patternFootprint = uAcceptPixelEps * t / uBoundingRadius;
#endif
#if SURFACE_CONDENSATION
    int patternSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int patternSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    base = patternShade(
      base,
      objectP,
      uMapFinishB[patternSlot],
      uPatternCalibration,
      sheets,
      patternFootprint
    );
#endif

    // Soft shadow: classic DE penumbra toward the light — the shadow ray's
    // closest approach to a surface, sharpened by 8/ts, starting just off
    // the surface to dodge self-shadowing. Leaving the slice's visible
    // sphere means fully lit from there on, and near-black penumbras end
    // early.
    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;
#if SURFACE_BALLOON
      // The balloon receives shadows, never casts them: shadow rays test
      // the FRACTAL alone, so the enclosing shell cannot black out the
      // scene it wraps. Tetra normal and AO stay on the public union
      // forms. surfaceDEFractal directly, where 3D needs its clamped
      // balloonInnerDE — this tracer's one core is far-field sound already
      // (see the note above the wrapper), and a shell hit launching this
      // ray from far outside the ball walks in on the sphere floor.
      float d = surfaceDEFractal(sp);
#else
      float d = surfaceDE(sp);
#endif
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, uBoundingRadius * 2.0e-4, sliceVisR * 0.1);
      if (shadow < 0.02 || length(sp) > sliceVisR * 1.05) {
        break;
      }
    }
    shadow = clamp(shadow, 0.0, 1.0);

    // Ambient occlusion: five short DE probes along the normal, each
    // measuring how far the free space at height hh falls short of hh
    // (crevices leave less), geometrically down-weighted with depth.
    float occ = 0.0;
    float wgt = 1.0;
    float norm = 0.0;
    for (int i = 1; i <= uAoTaps; i++) {
      float hh = uBoundingRadius * 0.02 * float(i);
      occ += wgt * clamp((hh - surfaceDE(pos + n * hh)) / hh, 0.0, 1.0);
      norm += wgt;
      wgt *= 0.6;
    }
    float ao = norm > 0.0
      ? clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0)
      : 1.0;

#if SURFACE_FINISH
    // The hit's depth-0 map picks its AUTHORED finish — the 3D twin's
    // fetch line for line, over the std140 lanes.
#if SURFACE_CONDENSATION
    int fSlot = clamp(firstChoice, 0, uShadeCount - 1);
#else
    int fSlot = clamp(firstChoice, 0, uMapCount - 1);
#endif
    vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);
#else
    float diffuse = max(dot(n, uLightDir), 0.0);
    vec3 halfVec = normalize(uLightDir - rd);
    float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;

    vec3 lit = (uAmbient * ao + (1.0 - uAmbient) * diffuse * shadow) *
      envTint(n);
    // Light in linear space (as in voxel-material.ts): base is
    // sRGB-authored (color.ts), so decode with gamma 2.2, apply the
    // light/specular product there, and re-encode for the pass-through
    // canvas (ColorManagement is off). A fully lit, specular-free surface
    // round-trips to base verbatim — the authored-color invariant the rest
    // of the app keeps — while midtones and shadows are no longer crushed
    // ~2x by scaling the gamma encoding itself.
    vec3 linBase = pow(base, vec3(2.2));
    vec3 col = pow(linBase * lit + vec3(specular * shadow), vec3(1.0 / 2.2));
#endif

#if SURFACE_BALLOON
    // A shell hit can land NEARER than the sphere entry seeding the fog
    // origin; clamp so the fog term's pow never sees a negative base
    // (undefined in GLSL) and such hits read fog-free — the march-entry
    // semantics above. tEnter is dead past the fog term.
    tEnter = min(tEnter, t);
#endif
    // Depth fog toward the backdrop: squared-exponential in the distance
    // traveled inside the slice's visible sphere — ~0.38 haze at the far
    // side (a full 2R chord), a depth cue matching the explorer's fog feel
    // (constants tuned by eye).
    float fog =
      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(sliceVisR, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

    // Alpha is a terminal-status flag, not opacity: 1 where the frame drew
    // something, 0 for a miss, and 0.5 for an exhausted ray. The 3D
    // tracer's convention, mirrored so scene.ts can decode either arm's
    // output. Invisible because BLIT_FRAGMENT strips
    // it to 1 at every present (three r163+ makes the canvas alpha:true
    // regardless, and a coverage-0 pixel reaching it composited the page
    // background into the pane).
    outColor = vec4(col, 1.0);
    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),
      dot(pos - ro, uFocusPlane.xyz)
    );
  }`;
