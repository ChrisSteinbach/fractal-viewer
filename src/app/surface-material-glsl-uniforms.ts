/**
 * What every 3D variant declares first: the march budgets and per-map
 * tables, the scene-wide uniforms and the per-frame sampling inputs.
 */
import { SURFACE_FOLD_BEAM_WIDTH } from "../fractal/surface-de-state";
import {
  SURFACE_GRID_SKIP_CAP,
  SURFACE_MAX_SCHEDULE_DEPTH,
} from "./surface-material-limits";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";

export const SURFACE_MAP_UNIFORMS_GLSL = /* glsl */ `\
  precision highp float;
  precision highp sampler3D;

  const int MAX_MAPS = ${SURFACE_MAX_MAPS};
  const int GRID_SKIP_CAP = ${SURFACE_GRID_SKIP_CAP};
  /** Sphere-trace step budget per ray — a per-tier uniform: the preview
   * tier trades steps for frame rate on map-heavy systems whose DE cost
   * the depth clamp can't touch. Tracer-side only, like the loop caps
   * below — the DE bodies stay oracle-mirrored. */
  uniform int uMarchSteps;
  /** Penumbra shadow-ray step budget per hit (per-tier). */
  uniform int uShadowSteps;
  /** Ambient-occlusion probe count along the normal (per-tier). */
  uniform int uAoTaps;
  /** Absolute floor of the cone hit test, as a fraction of the bounding
   * radius (per-tier): the preview accepts coarser hits near the camera,
   * where uPixelEps * t degenerates. */
  uniform float uHitFloor;

  /** Inverse linear part per BASE map (uMapCount live slots; the rest are
   * stale/identity and never read). Kaleidoscope copies are swept, not
   * stored — see uSymOrder. */
  uniform mat3 uInvM[MAX_MAPS];
  /** Inverse translation per map: -inv(M_i) . t_i. */
  uniform vec3 uInvT[MAX_MAPS];
#if SURFACE_POST
  /** One homogeneous post-affine per slot. The same std140 block carries
   * inverse posts for IFS descent and forward posts for escape links; those
   * variants are mutually exclusive. Keeping this out of the default block
   * avoids 96 vectors at 24 maps — enough by itself to exceed WebGL2's
   * guaranteed 224 fragment-uniform vectors. */
  layout(std140) uniform SurfacePosts3 {
    mat4 uMapPost[MAX_MAPS];
    mat4 uLensPost;
  };
  vec3 applyMapPost(int slot, vec3 p) {
    return (uMapPost[slot] * vec4(p, 1.0)).xyz;
  }
  vec3 applyLensPost(vec3 p) {
    return (uLensPost * vec4(p, 1.0)).xyz;
  }
#endif
  /** Smallest singular value of each FORWARD map — the certified
   * contraction factor multiplied into the running scale product. */
  uniform float uSigmaMin[MAX_MAPS];
  /** sRGB 0..1 base color per map slot (keyed to base maps caller-side). */
  uniform vec3 uMapColor[MAX_MAPS];
#if SURFACE_SCHEDULE
  /** Finite B-prefix records occupy [uMapCount, uMapCount+uScheduleCount).
   * Inner level bounds occupy slots depth-1; depth >= uScheduleDepth clamps
   * to A's ordinary bound in the last live slot. The root remains the
   * classic uBoundCenter/uBoundingRadius/uEscapeRadius trio. */
  uniform int uScheduleCount;
  uniform int uScheduleDepth;
  uniform vec4 uScheduleBounds[${SURFACE_MAX_SCHEDULE_DEPTH}];
  uniform float uScheduleEscapeRadius[${SURFACE_MAX_SCHEDULE_DEPTH}];
#endif
#if SURFACE_CHAOS
  /** Reverse binary chi support. Entry current contains predecessor bit i
   * iff the forward point sampler can take i -> current. Six uvec4 lanes
   * cover the frozen 24-state cap without moving any classic uniform. */
  // Every 24-bit mask is exactly representable in fragment highp float.
  // Float arithmetic avoids a pathological dynamic-u32 shift in Mesa's
  // fragment compiler while preserving the same binary support test.
  uniform vec4 uChaosPredecessorMasks[6];
  /** Per-state certified balls for the descent's local frame (see
   * SurfaceDEMap.stateBoundCenter). Slot j is state j, matching
   * surfaceChaosChildState's slot-state identity; the build packs the
   * global ball into every slot when no per-component bounds exist, so
   * the arithmetic is identical for single-component systems. */
  uniform vec3 uStateCenter[${SURFACE_MAX_MAPS}];
  uniform float uStateRadius[${SURFACE_MAX_MAPS}];
  bool surfaceChaosAllows(int currentState, int predecessorState) {
    if (currentState < 0) return true;
    vec4 group = uChaosPredecessorMasks[currentState / 4];
    float mask = currentState % 4 == 0 ? group.x :
      (currentState % 4 == 1 ? group.y :
      (currentState % 4 == 2 ? group.z : group.w));
    float bit = exp2(float(predecessorState));
    return mod(floor(mask / bit), 2.0) >= 1.0;
  }
  int surfaceChaosChildState(int depth, int mapSlot) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return -1;
#endif
    return mapSlot;
  }
#endif
#if SURFACE_HIDDEN
  /** ROOT VISIBILITY (surface-de.ts's surfaceRootHides): one lane per
   * physical record slot, nonzero where that map or emitter is at opacity
   * 0. Such a record is skipped where it would be a chain's first A map
   * and admitted at every level below, so only its top-level piece goes. */
  uniform vec4 uRootHidden[${SURFACE_MAX_MAPS / 4}];
  bool surfaceSlotHidden(int slot) {
    return uRootHidden[slot / 4][slot % 4] != 0.0;
  }
  bool surfaceRootHides(int slot, int depth) {
#if SURFACE_SCHEDULE
    return depth == uScheduleDepth && surfaceSlotHidden(slot);
#else
    return depth == 0 && surfaceSlotHidden(slot);
#endif
  }
#endif`;

export const SURFACE_SCENE_UNIFORMS_GLSL = /* glsl */ `\
#if SURFACE_FINISH || SURFACE_PATTERN
  /** Per-map surface material, in surface-material-wire.ts's two wire
   * lanes (the ONE lane definition the WGSL shade stride shares): A =
   * (specular, shininess, metalness, reflect), B = (transmit,
   * reflectionTint, patternConfig, scale). Keyed to base maps like uMapColor and read at the shading
   * site through the hit's depth-0 map. Declared INSIDE the arm (the
   * SURFACE_BULB precedent), so an unfinished document's program pays no
   * bytes for them — and in this SHARED section rather than any other
   * arm, so every variant, the forward-orbit escape and bulb arms
   * included, can read them. */
  uniform vec4 uMapFinishA[MAX_MAPS];
  uniform vec4 uMapFinishB[MAX_MAPS];
#endif
#if SURFACE_PATTERN
  /** One calibration quartet per built DE/session, never repeated per map:
   * (ringsLow, ringsInvSpan, sheetsLow, sheetsInvSpan). The downstream
   * pattern-shading bead consumes it. */
  uniform vec4 uPatternCalibration;
#if SURFACE_SCHEDULE
  // The hit-info descent publishes the point after the finite B prefix;
  // pattern space begins there, while final lenses remain outside it.
  vec3 patternScheduleSource;
#endif
  /** The SURFACE_PATTERN shading arm's ONE shared body — the accepted V3
   * pattern arithmetic (surface-pattern-shade.ts), spliced by both GLSL
   * tracers so the 3D and 4D formula copies cannot drift. It reads no
   * uniforms directly: the call site in main() supplies the normalized
   * source hit, the hit's B lane, the per-DE calibration and the pixel
   * footprint. */
  ${surfacePatternShadeSource()}
#endif
#if SURFACE_FOLDS
  /** Fold-branch sweep, compiled in only for systems with pure-fold maps
   * (the SURFACE_FOLDS define; affine systems keep the ladder bodies
   * verbatim). Frontier width, from the oracle's measured
   * SURFACE_FOLD_BEAM_WIDTH. */
  const int FOLD_W = ${SURFACE_FOLD_BEAM_WIDTH};
  /** Per-map fold data + the orbit-trap coordinate uTrapIndex carries in
   * the affine variant (folded in here so the swap is uniform-budget
   * neutral): (foldKind 0..3, 1/w signed, |w|*sigmaMin, trapIndex). */
  uniform vec4 uFoldParams[MAX_MAPS];
  /** Per-map AUTHORED fold lengths: (minRadius, fixedRadius, boxLimit,
   * unused) — resolveFoldRadii's own output, the three numbers a document
   * carries. foldRadiiOf below re-derives the branch algebra from them,
   * so the wire stays checkable against the document by eye. The one new
   * per-map array this variant pays for; declared INSIDE the arm, so an
   * affine program is byte-identical to the pre-authored-lengths build. */
  uniform vec4 uFoldRadii[MAX_MAPS];
#else
  /** Per-slot palette coordinate in [0, 1] for the orbit trap
   * (CPU-precomputed from each slot's base-map index). */
  uniform float uTrapIndex[MAX_MAPS];
#endif
  uniform int uMapCount;
  /** Kaleidoscope sectors swept around every base map (>= 1). 1 leaves
   * the sweep a single pass with no rotation, which is what keeps
   * non-symmetric systems bit-identical to the pre-sweep tracer. */
  uniform int uSymOrder;
  /** Symmetry plane: 0 = yz, 1 = xz, 2 = xy (surface-de.ts's SYM_PLANE_CODE
   * — the pre-4D axis codes, renamed and not renumbered). */
  uniform int uSymPlane;
  /** cos/sin of ONE forward sector step 2*PI/uSymOrder. Sectors are walked
   * incrementally off this pair, so no per-sector transcendental — and no
   * order-sized uniform table the budget could not carry. */
  uniform vec2 uSymStep;
  /** Bounding-sphere radius R of the RAW attractor (pre final transform). */
  uniform float uBoundingRadius;
  /** Center of the raw attractor's bounding ball (the probe-fit
   * near-smallest enclosing ball when it beats the origin ball, else the
   * origin). Every attractor-sphere term below reads length(x -
   * uBoundCenter) - uBoundingRadius; u-space fold geometry and the
   * uVisibleRadius gates stay origin-anchored. The escape-time variant
   * never reads it (its uBoundingRadius is that mode's own
   * bailout radius). */
  uniform vec3 uBoundCenter;
  // Per-state local frame for the descent: slot j is state j under
  // SURFACE_CHAOS (surfaceChaosChildState's slot-state identity), with the
  // global ball packed into every slot when no per-component bounds exist.
  vec3 stateBoundCenter(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateCenter[state] : uBoundCenter;
#else
    return uBoundCenter;
#endif
  }
  float stateBoundRadius(int state) {
#if SURFACE_CHAOS
    return state >= 0 ? uStateRadius[state] : uBoundingRadius;
#else
    return uBoundingRadius;
#endif
  }
  /** Descent stops once the greedy image escapes this (2R): deeper
   * certificates cannot improve the min. */
  uniform float uEscapeRadius;
  /** Descent depth cap, sized CPU-side so the slowest contraction chain
   * resolves features below resolution. */
  uniform int uMaxDepth;
  /** March step multiplier in (0, 1]: 1 for conformal systems, smaller as
   * anisotropy grows (SurfaceEligibility.stepScale). */
  uniform float uStepScale;
  /** Radius bounding the VISIBLE set F(attractor) — the ray/sphere gate. */
  uniform float uVisibleRadius;
  /** Pre-inverted final-transform lens; identity / zero / 1 when absent. */
  uniform mat3 uFinalInvM;
  uniform vec3 uFinalInvT;
  uniform float uFinalSigmaMin;
#if SURFACE_SCHEDULE
  vec4 surfaceLevelBound(int depth) {
    if (depth <= 0) return vec4(uBoundCenter, uBoundingRadius);
    return uScheduleBounds[min(depth, uScheduleDepth) - 1];
  }
  float surfaceLevelEscape(int depth) {
    if (depth <= 0) return uEscapeRadius;
    return uScheduleEscapeRadius[min(depth, uScheduleDepth) - 1];
  }
  int surfaceLevelMapBegin(int depth) {
    return depth < uScheduleDepth ? uMapCount : 0;
  }
  int surfaceLevelMapEnd(int depth) {
    return depth < uScheduleDepth ? uMapCount + uScheduleCount : uMapCount;
  }
  int surfaceLevelSymOrder(int depth) {
    return depth < uScheduleDepth ? 1 : uSymOrder;
  }
#endif
  /** Pure-fold final lens: (foldKind, 1/w, |w|, sigmaMin of the lens's
   * affine part). Alive only under the SURFACE_FOLD_LENS define — the
   * wrapper past the descent bodies enumerates the fold's inverse
   * branches around the UNTOUCHED cores, and the uFinal* trio above is
   * packed IDENTITY so the cores run their no-lens arithmetic verbatim
   * (the oracle's descendLens / foldFinal split). */
  uniform vec4 uLensParams;
  uniform mat3 uLensInvM;
  uniform vec3 uLensInvT;
  /** The lens fold's AUTHORED lengths, uFoldRadii's per-map quartet for
   * the one map that is not in the array. Zero without a lens,
   * which the wrapper never reads. */
#if SURFACE_POST
  uniform vec4 uLensRadii;
#else
  uniform vec3 uLensRadii;
#endif
  /** Base-color source: 0 = by-transform (uMapColor), 1 = orbit-trap
   * palette, 2 = height ramp, 3 = radius ramp, 4 = orbit rings, 5 = orbit
   * sheets. Sources 1-5 sample uColorLUT. */
  uniform int uColorSource;
  /** Per-level decay of the orbit-trap blend weight (flam3's color
   * speed): 0.5 = the classic halving, 0 = pure depth-0 regions, 1 =
   * every level weighs the same. Read by the "palette" source only. */
  uniform float uColorSpeed;
  /** 256x1 RGBA ramp for sources 1-5, built CPU-side by color.ts's ONE
   * ramp definition and uploaded by the scene — no ramp math lands here. */
  uniform sampler2D uColorLUT;
  /** Unit vector pointing from surfaces TOWARD the light. */
  uniform vec3 uLightDir;
  uniform float uAmbient;
  uniform vec3 uCamPos;
  uniform mat4 uInvProjView;
  /** xyz = camera forward; w = enclosing-ball centre depth. */
  uniform vec4 uFocusPlane;
  uniform vec3 uBgTop;
  uniform vec3 uBgBottom;
  /** The backdrop's gradient SHAPE: 0 = linear (vertical ramp, the
   * shipped shape), 1 = radial (vignette). uBgCenter/uBgScale are the
   * radial branch's normalized-image centre and per-axis scale (see
   * fractal/background-shape.ts's backgroundRadialScale); linear ignores
   * both. Read by the shared backgroundShapeT body spliced in below. */
  uniform int uBgShape;
  uniform vec2 uBgCenter;
  uniform vec2 uBgScale;
  /** Depth-fog density multiplier: scales the traveled-distance term of
   * the fog blend below (main()'s float fog computation) — 1 is the fixed
   * fog it replaced, 0 (scene-set floor) fades it away entirely.
   * Scene-set, independent of the installed system — see scene.ts's
   * setFogDensity. */
  uniform float uFogDensity;
  /** Fog tint: what the depth fog blends toward is mix(background,
   * uFogTint, uFogTintStrength) — strength 0 (the default) is a bit-exact
   * identity, the pre-tint fog toward the
   * pixel's own backdrop color. scene.setFogTint keeps both current. */
  uniform vec3 uFogTint;
  uniform float uFogTintStrength;
  /** Environment-light strength: how far the light is tinted toward the
   * backdrop sampled along the shading normal. 0 is a bit-exact identity
   * — the neutral light it replaced. The tint multiplies the WHOLE lit
   * term, not just the ambient half: ambient-only was MEASURED invisible
   * even at strength 1 on both built-in backdrops (docs/
   * surface-glsl-tracers.md carries the numbers), because ambient is a
   * quarter of the light and this app's dark/haze stops are near the same
   * hue. Specular is deliberately left OUT of the product — the untinted
   * highlight is what keeps a strongly tinted render from reading
   * monochrome. */
  uniform float uEnvLight;
  /** The backdrop as a two-stop environment, normalized to its own max
   * channel so uEnvLight moves HUE and never brightness — which is what
   * lets the knob read at all against the near-black default backdrop,
   * where
   * an honest additive environment term would contribute nothing. */
  vec3 envTint(vec3 n) {
    vec3 e = mix(uBgBottom, uBgTop, n.y * 0.5 + 0.5);
    return mix(vec3(1.0), e / max(max(e.r, max(e.g, e.b)), 1.0e-4), uEnvLight);
  }`;

export const SURFACE_FRAME_UNIFORMS_GLSL = /* glsl */ `\
  /** Angular pixel footprint of the ACTIVE buffer (scene-set per frame):
   * sizes the shading probes (normal offsets, ray dither) to the pixels
   * actually being rendered. NOT the hit test's epsilon — see
   * uAcceptPixelEps. */
  uniform float uPixelEps;
  /** Angular pixel footprint of the FULL-RESOLUTION frame (the settle /
   * capture buffer), scene-set per frame and tier-INDEPENDENT: the
   * march's hit acceptance, the grid's no-hit proof, and the DE's cutoff
   * all run at max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor) in
   * EVERY tier. A tier may coarsen sampling, never acceptance: scaling
   * the acceptance epsilon with a preview's smaller buffer let it cross
   * the fold DE's loose-but-valid plateau band (fold-branch region floors
   * measure DE/D as low as 0.13 near fold faces, vs 0.6+ on affine
   * systems), which rendered entire box-face shells as crisp phantom
   * geometry on coarse rungs — solid faces the settle frame then erased,
   * except fold systems settle slowest, so the phantom was what users
   * actually saw. Pinning acceptance to the full-resolution epsilon makes
   * a preview unable to accept any hit the settle frame would reject;
   * measured on the phantom-face repro (CPU march emulation, 40-step
   * preview
   * budget): phantom hits 2 -> 0, hole cost 0.4-0.9% of true hits. */
  uniform float uAcceptPixelEps;
  /** Where inside its pixel THIS pass aims (the WebGL arm's
   * supersampling, the compute arm's shape in strip vocabulary). .xy is
   * the offset in UV, .zw the SAME offset in pixels; the scene derives
   * both from surface-compute.ts's subPixelSample, so the two engines
   * walk one R2 sequence. All zero is the pixel CENTRE, which is what
   * every single-pass trace writes — a preview, a thumbnail, an offline
   * force frame, and pass 0 of a supersampled settle — so the two reads
   * below add exactly 0.0 there and the frame is the pre-supersampling
   * frame value for value.
   *
   * TWO reads, deliberately. The ray's own UV moves (that is the sample),
   * and the march-start dither's hash takes the JITTERED pixel so passes
   * do not share a t offset — an identical dither under a moved ray would
   * correlate the banding it exists to break, and averaging would not
   * cancel it. The BACKGROUND gradient below reads the unjittered vUv on
   * purpose: it is a smooth ramp with nothing to alias, and it has to
   * agree with the seed the untraced strips still show. */
  uniform vec4 uPixelJitter;

  /** Empty-space-skipping grid, the CPU-built surface-grid.ts cube
   * uploaded as a 3D texture: each texel is a conservative distance floor
   * good for EVERY point of its cell (DE at the cell center minus the
   * cell's half-diagonal, f32-floored — see that module's validity
   * chain), 0 where no positive floor could be certified. NEAREST-sampled
   * so a lookup reads exactly the cell the point is in — interpolated
   * floors of NEIGHBOR cells would not be valid here. 0 while no grid has
   * arrived (uGridEnabled 0 keeps the
   * march off the placeholder anyway). */
  uniform sampler3D uGridTex;
  /** 1 / (2 * halfExtent) of the grid cube: world point -> texture
   * coordinate is p * uGridInvSpan + 0.5 (the cube is origin-centered,
   * like the traced sphere it covers). */
  uniform float uGridInvSpan;
  /** 1 once a grid for the ACTIVE system is uploaded, else 0 — and, in
   * balloon mode, 0 whenever the shell fails to clear the grid box (the
   * balloon's per-frame validity gate, setSurfaceGridEnabled's
   * write). */
  uniform float uGridEnabled;
`;
