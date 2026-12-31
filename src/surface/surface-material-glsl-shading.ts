/**
 * The 3D hit path: the finish and backdrop bodies it splices, and the
 * rest of main() - attribution, normal, base colour, pattern, shadow,
 * occlusion, fog and the output composition.
 */
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../look/background-shape";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../look/surface-finish";

export const SURFACE_SHADING_DECLS_GLSL = /* glsl */ `\
#if SURFACE_FINISH
  /** The parametric lighting composition — fractal/surface-finish.ts's
   * ONE body template, emitted in the GLSL dialect (the WGSL shade entry
   * emits the same text in its own), so the three shader mirrors cannot
   * drift on the arithmetic. It reads uLightDir/uAmbient/uEnvLight and
   * the uBgTop/uBgBottom pair above, and at the classic lanes reproduces
   * the fixed formula in main()'s #else branch VALUE for value — never
   * byte for byte, which is why it is define-gated rather than shipped. */
  ${surfaceFinishShadeSource(SURFACE_FINISH_GLSL, true, true)}
#endif
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}`;

export const SURFACE_SHADING_GLSL = /* glsl */ `\
    vec3 pos = ro + rd * t;

    // One hit-info evaluation for the coloring extras: the hit point's
    // depth-0 greedy map, orbit-trap coordinate, and rings/sheets traps
    // (the distance itself is discarded — the march already accepted this
    // point).
    int firstChoice;
    float trap;
    float rings;
    float sheets;
#if SURFACE_BALLOON
    // Argmin routing: a shell hit's extras come from the descent at its
    // INVERTED query point, and cpos carries that point to the
    // height/radius color sources below.
    vec3 cpos;
    float shell;
    surfaceDEBalloonHitInfo(pos, cpos, shell, firstChoice, trap, rings, sheets);
#else
#if SURFACE_SHAPE_TRAP
    // The trap-carrying forward overload's sixth out — only the
    // escape/bulb arms compile it (surfaceFragmentResolvedFor refuses
    // every other pairing), so this call site can name it plainly.
    float shapeTrap;
    surfaceDE(pos, firstChoice, trap, rings, sheets, shapeTrap);
#else
    surfaceDE(pos, firstChoice, trap, rings, sheets);
#endif
#endif

    // --- shade --------------------------------------------------------------
    // Normal from the DE gradient (tetrahedron offsets: four samples instead
    // of six), probed at the hit's own resolution scale. A hit with a
    // vanishing gradient still needs SOME normal; face the camera rather
    // than dividing by ~zero.
    float h = max(uPixelEps * t, uBoundingRadius * 2.0e-4);
    vec2 e = vec2(1.0, -1.0) * 0.5773;
#if SURFACE_SPHERE_INVERSION
    vec3 grad = e.xyy * surfaceNormalDE(pos + e.xyy * h) +
      e.yyx * surfaceNormalDE(pos + e.yyx * h) +
      e.yxy * surfaceNormalDE(pos + e.yxy * h) +
      e.xxx * surfaceNormalDE(pos + e.xxx * h);
#else
    vec3 grad = e.xyy * surfaceDE(pos + e.xyy * h) +
      e.yyx * surfaceDE(pos + e.yyx * h) +
      e.yxy * surfaceDE(pos + e.yxy * h) +
      e.xxx * surfaceDE(pos + e.xxx * h);
#endif
    vec3 n = dot(grad, grad) > 1e-12 ? normalize(grad) : -rd;

    // Base color by source. Sources 1-5 sample the LUT built CPU-side by
    // color.ts's ONE ramp definition — no ramp math lands here; height and
    // radius normalize against the visible bounding sphere, the world-space
    // frame the tracer already lives in; rings and sheets arrive
    // pre-normalized from the descent.
    vec3 base;
    if (uColorSource == 0) {
#if SURFACE_SPHERE_INVERSION
      base = uSiColor[clamp(firstChoice, 0, uSiCounts.z + 2)].rgb;
#else
#if SURFACE_CONDENSATION
      base = uMapColor[clamp(firstChoice, 0, uShadeCount - 1)];
#else
      base = uMapColor[clamp(firstChoice, 0, uMapCount - 1)];
#endif
#endif
    } else {
      float u;
      if (uColorSource == 1) {
        u = trap;
#if SURFACE_BALLOON
      // The winning term's SOURCE point: a shell hit reads its
      // pre-inversion geometry, so the ramps sweep the same range as the
      // fractal's own instead of clamping at the far wall.
      } else if (uColorSource == 2) {
        u = clamp(cpos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(cpos) / uVisibleRadius, 0.0, 1.0);
#else
      } else if (uColorSource == 2) {
        u = clamp(pos.y / uVisibleRadius * 0.5 + 0.5, 0.0, 1.0);
      } else if (uColorSource == 3) {
        u = clamp(length(pos) / uVisibleRadius, 0.0, 1.0);
#endif
      } else if (uColorSource == 4) {
        u = rings;
#if SURFACE_SHAPE_TRAP
      } else if (uColorSource == 5) {
        u = sheets;
      } else {
        // Source 6, the shape trap — reachable only in trap-carrying
        // sessions (scene.ts resolves the select's value to "transform"
        // for every other one).
        u = shapeTrap;
      }
#else
      } else {
        u = sheets;
      }
#endif
      base = texture(uColorLUT, vec2(u, 0.5)).rgb;
    }
#if SURFACE_BALLOON
    // Renderer-neutral balloon coordinate (balloon-de.ts): the normalized
    // radius of the exact pre-inversion source query whose shell image won.
    // Palette first, then the orthogonal tint mix below. Fractal-term hits
    // and explicit inherit retain the existing base path exactly.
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
    // -> final inverse; a fold final is multivalued and uses the winning
    // branch's already-resolved core query instead of an invented matrix
    // inverse). The hit's own slot picks its material from the shared B
    // lane; the footprint is the tier-INDEPENDENT acceptance epsilon at the
    // hit depth, normalized by the raw bounding radius, so preview and
    // settle tiers cannot change the material detail.
    vec3 patternSource;
#if SURFACE_SCHEDULE
    patternSource = patternScheduleSource;
    vec4 patternBound = surfaceLevelBound(uScheduleDepth);
    vec3 objectP = (patternSource - patternBound.xyz) / patternBound.w;
    float patternFootprint = uAcceptPixelEps * t / patternBound.w;
#else
#if SURFACE_FOLD_LENS
    patternSource = patternFoldLensSource;
#else
    patternSource = pos;
#if SURFACE_BALLOON
    if (shell > 0.5) {
      patternSource = cpos;
    }
#endif
    patternSource = uFinalInvM * patternSource + uFinalInvT;
#endif
    vec3 objectP = (patternSource - uBoundCenter) / uBoundingRadius;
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
    // the surface to dodge self-shadowing. Leaving the bounding sphere
    // means fully lit from there on, and near-black penumbras end early.
    float shadow = 1.0;
    float ts = h * 2.0;
    for (int i = 0; i < uShadowSteps; i++) {
      vec3 sp = pos + n * h * 2.0 + uLightDir * ts;
#if SURFACE_BALLOON
      // The balloon receives shadows, never casts them: shadow rays test
      // the FRACTAL alone, so the enclosing shell cannot black out the
      // scene it wraps. Tetra normal and AO stay on the public union
      // forms. balloonInnerDE, not surfaceDEFractal: a shell hit launches
      // this ray from far OUTSIDE the ball, where the escape core's raw
      // far value is unsound (its doc above) — the clamped form both
      // keeps it sound and walks the ray to the ball in a few steps, so
      // the fractal's occlusion is actually tested.
      float d = balloonInnerDE(sp);
#else
      float d = surfaceDE(sp);
#endif
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, uBoundingRadius * 2.0e-4, uVisibleRadius * 0.1);
      if (shadow < 0.02 || length(sp) > uVisibleRadius * 1.05) {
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
    // The hit's depth-0 map picks its AUTHORED finish — surface-finish.ts's
    // finishShade, the fixed formula of the #else branch made parametric,
    // handed this pixel's own backdrop for its reflection and transmission
    // terms. The forward arms (escape, bulb) set firstChoice 0, so there
    // the HEAD transform's finish is the scene's; the caller packs it as
    // the one live slot.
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
    // traveled inside the bounding sphere — ~0.38 haze at the far side (a
    // full 2R chord), a depth cue matching the explorer's fog feel
    // (constants tuned by eye).
    float fog =
      1.0 - exp(-0.12 * pow((t - tEnter) * uFogDensity / max(uVisibleRadius, 1.0e-6), 2.0));
    col = mix(col, mix(background, uFogTint, uFogTintStrength), clamp(fog, 0.0, 1.0));

    // Alpha 1: a HIT. The alpha channel of this tracer's output is a
    // terminal-status flag — 1 where the frame drew something, 0 for a
    // miss, and 0.5 for an exhausted ray — and never an opacity. It is invisible to the
    // user because BLIT_FRAGMENT strips it to 1 at every present (three
    // r163+ creates the canvas alpha:true regardless of the renderer's
    // alpha param, so a coverage-0 pixel reaching the canvas composites
    // the page's own background ADDITIVELY over the pane — measured
    // +#0f1018 on every miss pixel); the one reader is scene.ts's settle
    // fold, which counts it off the TRACE target so the WebGL arm can
    // answer the blank-frame question the WebGPU arm answers from its own
    // per-ray status tally.
    outColor = vec4(col, 1.0);
    outTraceLayer = traceLayer(
      1.0,
      clamp(fog, 0.0, 1.0),
      dot(pos - ro, uFocusPlane.xyz)
    );
  }`;
