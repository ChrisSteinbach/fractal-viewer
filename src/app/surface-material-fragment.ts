/**
 * The 3D tracer's fragment source: every variant arm in one template,
 * resolved per variant by surface-material-assembler.ts.
 */
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../fractal/background-shape";
import {
  PENTAGRID_FLOOR_GLSL,
  pentagridFloorAlbedoSource,
} from "../fractal/pentagrid-floor";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  SURFACE_LENS_SWIRL,
} from "../fractal/surface-de";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../fractal/surface-finish";
import {
  SURFACE_GRID_SKIP_CAP,
  SURFACE_MAX_SCHEDULE_DEPTH,
} from "./surface-material-limits";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import { SURFACE_TRACE_EXHAUSTED_ALPHA } from "./surface-ray-census";
import { SWIRL_BALLOON_STRIDE_TRANSITION } from "../fractal/swirl-lens";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";
import { SURFACE_CONDENSATION_DECLS_GLSL } from "./surface-material-glsl-condensation";
import {
  SURFACE_QUERY_HELPERS_GLSL,
  SURFACE_DESCENT_DOC_GLSL,
} from "./surface-material-glsl-query";
import { SURFACE_CERTIFICATE_GLSL } from "./surface-material-glsl-certificate";
import { sphereInversionArmGlsl } from "./surface-material-glsl-sphere-inversion";
import { SURFACE_ESCAPE_ARM_GLSL } from "./surface-material-glsl-escape";
import { SURFACE_BULB_ARM_GLSL } from "./surface-material-glsl-bulb";
import { SURFACE_MENGER_ARM_GLSL } from "./surface-material-glsl-menger";
import { SURFACE_SPHAIRA_ARM_GLSL } from "./surface-material-glsl-sphaira";
import {
  foldDescentGlsl,
  foldProbeGlsl,
  foldValueFormGlsl,
} from "./surface-material-glsl-fold";
import { SURFACE_FOLD_HIT_GLSL } from "./surface-material-glsl-fold-hit";
import { SURFACE_AFFINE_VALUE_GLSL } from "./surface-material-glsl-affine";
import {
  SURFACE_HIT_DOC_GLSL,
  SURFACE_AFFINE_HIT_GLSL,
} from "./surface-material-glsl-affine-hit";
import {
  SURFACE_LENS_CORE_RENAME_GLSL,
  SURFACE_FOLD_LENS_GLSL,
} from "./surface-material-glsl-lens";

/** `?surfshadewidth=N` (1..SURFACE_FOLD_BEAM_WIDTH) pins the probe width
 * for A/B runs, read once at module load like scene.ts's `?surfperf`; null
 * leaves it to the system. N equal to the beam width DISABLES the probe and
 * reproduces the pre-probe fragment source byte for byte, the WGSL twin's
 * A/A discipline (equal widths emit identical source). */
function pinnedShadeDeWidth(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("surfshadewidth");
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= SURFACE_FOLD_BEAM_WIDTH
    ? n
    : null;
}

/**
 * Assemble the fragment source for one shading-probe width, or for the
 * width each system's own define names (null, what ships);
 * `SURFACE_FOLD_BEAM_WIDTH` disables the probe and reproduces the
 * pre-probe source byte for byte. Exported for tests; the module ships
 * exactly one build (SURFACE_FRAGMENT below).
 */
export function buildSurfaceFragment(shadeDeWidth: number | null): string {
  return /* glsl */ `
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
#endif
${SURFACE_CONDENSATION_DECLS_GLSL}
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
  }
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
  /** The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's
   * packFloorPentagridUniforms): seed offset xy, rhombus scale, five family
   * normals xy, five phason shifts, the color-rule id, the palette's
   * a/b/c/d, grout. Present with every floor variant; read only by the
   * pattern-2 branch below. */
  uniform float uPentagridData[32];
  /** The ONE body both GLSL tracers and the WGSL compute kernel splice —
   * pentagridFloorAlbedoSource's GLSL emission, beside the checker branch
   * it dispatches against (the checker text stays inline). It sits here,
   * before the finish lighting block below, so that block's room body can
   * call it in the reflection path: GLSL needs declaration before use, and
   * the direct path (shadeGroundPlane below) and the reflection must
   * agree. */
${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}
#endif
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
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}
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

  in vec2 vUv;
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outTraceLayer;

  /** RGB = coverage/fog/beta; A = signed CoC (focus 128, uncovered 255). */
  vec4 traceLayer(float coverage, float fog, float cameraDepth) {
    float beta = 1.0 - coverage +
      coverage * fog * (1.0 - uFogTintStrength);
    float coc = coverage > 0.0
      ? clamp(
          (cameraDepth - uFocusPlane.w) / max(uVisibleRadius, 1.0e-6),
          -1.0,
          1.0
        )
      : 1.0;
    float cocCode = (128.0 + 127.0 * coc) / 255.0;
    return vec4(coverage, fog, beta, cocCode);
  }

  /** Per-pixel dither for the march start so grazing rays don't band. */
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

${SURFACE_QUERY_HELPERS_GLSL}

${SURFACE_CERTIFICATE_GLSL}

${SURFACE_DESCENT_DOC_GLSL}
#if SURFACE_BALLOON
// The balloon inverted-union scene. The wrapper at the bottom of this
// file composes fractal/balloon-de.ts's estimateBalloonDistance over the
// compiled variant's public DE — this rename points every variant's
// public definitions at surfaceDEFractal so the wrapper can own the
// public names, the SURFACE_FOLD_LENS idiom one level further out.
// uBalloon* are packed by setSurfaceBalloon from buildBalloon's
// convention: center + MARGINED rho (the bound's divisor), R in world
// units, uBalloonFar = BALLOON_FAR_CAP_RHO * raw ball radius.
uniform vec3 uBalloonCenter;
uniform float uBalloonR;
uniform float uBalloonRho;
uniform float uBalloonFar;
// The echo's own tint, packed by packSurfaceBalloonTint: mixed into the
// BASE COLOUR of a shell hit, before lighting, so the shell still shades
// as geometry and the specular stays untinted — the envTint precedent.
// Declared inside this arm, the SURFACE_BULB precedent: no other variant
// pays these bytes. Strength 0 is the default and mix(x, y, 0.0) == x
// exactly, so an unset tint is today's frame byte for byte.
uniform vec3 uBalloonTint;
uniform float uBalloonTintStrength;
// Independent balloon gradient. Disabled is explicit inherit: the shell
// keeps the already-resolved base colour and performs no texture lookup.
uniform sampler2D uBalloonColorLUT;
uniform float uBalloonPaletteEnabled;
#define surfaceDE surfaceDEFractal
#endif
#if SURFACE_SPHERE_INVERSION
${sphereInversionArmGlsl()}
#else
#if SURFACE_ESCAPE
${SURFACE_ESCAPE_ARM_GLSL}
#else
#if SURFACE_BULB
${SURFACE_BULB_ARM_GLSL}
#else

#if SURFACE_MENGER
${SURFACE_MENGER_ARM_GLSL}
#else
#if SURFACE_SPHAIRA
${SURFACE_SPHAIRA_ARM_GLSL}
#else
${SURFACE_LENS_CORE_RENAME_GLSL}

#if SURFACE_FOLDS
${foldDescentGlsl("surfaceDE", "FOLD_W")}${foldProbeGlsl(shadeDeWidth)}
#else
${SURFACE_AFFINE_VALUE_GLSL}
#endif

${foldValueFormGlsl(shadeDeWidth)}

${SURFACE_HIT_DOC_GLSL}
#if SURFACE_FOLDS
${SURFACE_FOLD_HIT_GLSL}
#else
${SURFACE_AFFINE_HIT_GLSL}
#endif

${SURFACE_FOLD_LENS_GLSL}

// Closes SURFACE_SPHAIRA's #else arm, then SURFACE_MENGER's #else arm,
// then SURFACE_BULB's #else arm, then SURFACE_ESCAPE's: everything from
// the fold-lens rename through the lens wrapper exists only when NEITHER
// forward-orbit variant (escape, bulb), the menger carve, nor the
// sphairahedron fold is on.
#endif
#endif
#endif
#endif
#endif

#if SURFACE_BALLOON
#undef surfaceDE
  // The balloon union: fractal/balloon-de.ts's estimateBalloonDistance
  // mirrored term for term over the variant's public DE. min(DE(p),
  // (|p-c|/rho)*DE(I(p))) is conservative at every R; the shell cutoff
  // scales by the inverse of its value factor so the cutoff early-exit
  // contract survives verbatim (the oracle's module doc carries the
  // argument).
  vec3 balloonInvert(vec3 p, out float scale) {
    vec3 d = p - uBalloonCenter;
    // f32 floor: 1e-6 * rho (the explorer echo's precedent, scene.ts) —
    // the CPU oracle's 1e-12 would drown in dot(d,d)'s f32 rounding
    // near c.
    float fl = 1.0e-6 * uBalloonRho;
    float r2 = max(dot(d, d), fl * fl);
    float r = max(length(d), fl);
    scale = r / uBalloonRho;
    return uBalloonCenter + (uBalloonR * uBalloonR / r2) * d;
  }
  // The union requires its inner estimator to be far-field SOUND — a true
  // lower bound on distance for queries outside the ball. The certified
  // IFS descents are (far queries exit through the value-exact sphere
  // floor), but the escape DE's zero-iteration far value is |q|/dr = |q|
  // — not a distance to anything — and the plain march never evaluates it
  // (the visible-sphere gate starts rays at the ball). The balloon march
  // DOES: unclamped, the very first step from the camera blew through the
  // whole scene and every ray missed (measured — a black frame). The
  // clamp below is exactly the certified far-field the IFS cores already
  // have: the set lives inside the bailout ball, so |q| - R_ball is a
  // true conservative bound out there; inside the ball the escape
  // heuristic applies unchanged (a claim-class note). NOTE the
  // app never routes an escape session here anymore — the escape solid's
  // interior reaches the ball center, so its echo swallows the camera
  // (scene.setEscapeSystem's measured-degeneracy comment) — but the
  // combination stays source-valid and the clamp records the far-field
  // requirement for any future composition.
  float balloonInnerDE(vec3 p, float cutoff) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    // The bulb DE needs the identical far-field clamp: its zero-iteration
    // far value is 0.5*|y|*ln|y|/sigma, likewise not a distance to
    // anything, and the set lives inside the same marching ball. A
    // separate #if rather than a compound condition, so both names stay
    // JS-resolved (resolveVariantArms) and no dead text ever reaches the
    // driver.
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p, cutoff);
  }
  float balloonInnerDE(vec3 p) {
#if SURFACE_ESCAPE
    float rrEsc = length(p);
    if (rrEsc > uBoundingRadius) return rrEsc - uBoundingRadius;
#endif
#if SURFACE_BULB
    float rrBulb = length(p);
    if (rrBulb > uBoundingRadius) return rrBulb - uBoundingRadius;
#endif
    return surfaceDEFractal(p);
  }
  float surfaceDE(vec3 p, float cutoff) {
    float dF = balloonInnerDE(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS =
      scale * balloonInnerDE(q, cutoff > 0.0 ? cutoff / scale : 0.0);
    return min(dS, dF);
  }
#if SURFACE_FOLD_LENS
#undef surfaceDEMarch
  vec2 surfaceDEMarch(vec3 p, float cutoff) {
    vec2 fractal = surfaceDEMarchFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float innerCutoff = cutoff > 0.0 ? cutoff / scale : 0.0;
    vec2 inner = surfaceDEMarchFractal(q, innerCutoff);
    vec2 shell = scale * inner;
    float radius = length(p - uBalloonCenter);
    if (uLensParams.x == 4.0 && (innerCutoff <= 0.0 || inner.y >= innerCutoff) && radius >= 1.0e-6 * uBalloonRho) {
      shell.x = max(shell.x, inversionDistanceLowerBound(radius, uBalloonR * uBalloonR, inner.x));
    }
    if (innerCutoff > 0.0 && inner.y < ${1 + SWIRL_BALLOON_STRIDE_TRANSITION} * innerCutoff) {
      float blend = max(0.0, ${(1 / SWIRL_BALLOON_STRIDE_TRANSITION).toFixed(1)} * (inner.y / innerCutoff - 1.0));
      shell.x = shell.y + blend * (shell.x - shell.y);
    }
    return min(shell, vec2(fractal.y));
  }
#endif
  // Composes over the variant's own NO-CUTOFF form, never the cutoff form
  // above: fold systems route that form to the width-1 probe, and
  // building on the cutoff form would silently upgrade every normal/AO
  // tap back to the full-width descent — the 23.8x shading regression.
  float surfaceDE(vec3 p) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    return min(dS, dF);
  }
  // Hit-info with argmin routing (the oracle's attribution convention:
  // ties -> fractal). The descent runs at the winning term's own query
  // point; colorPos reports that point so the height/radius color sources
  // read the shell's SOURCE geometry instead of clamping at the far wall.
  // shell mirrors the same argmin as a 0/1 flag — 1.0 when the inverted
  // echo term won, 0.0 on the fractal term or a tie — so the caller can
  // restrict the tint mix to shell hits alone.
  float surfaceDEBalloonHitInfo(
    vec3 p,
    out vec3 colorPos,
    out float shell,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    float dF = balloonInnerDE(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * balloonInnerDE(q);
    if (dS < dF) {
      colorPos = q;
      shell = 1.0;
      return scale * surfaceDEFractal(q, firstChoice, trap, rings, sheets);
    }
    colorPos = p;
    shell = 0.0;
    return surfaceDEFractal(p, firstChoice, trap, rings, sheets);
  }

#endif
#if SURFACE_GROUND_PLANE
  /** Ground plane: an infinite one-sided floor at y = uGroundY, dropped
   * below the session ball (uGroundBallC/uGroundBallR — balloonBall's
   * convention for IFS, the origin bailout ball for escape; certified to
   * contain the visible set), receiving the fractal's penumbra shadow.
   * Only rays that MISS the fractal reach it: the ball sits strictly
   * above the plane, so along any downward ray every possible surface hit
   * precedes the plane crossing — the floor can never occlude geometry.
   * Uniforms live in this arm rather than the shared block so the OFF
   * variants' resolved source stays
   * byte-identical (the uBalloonCenter precedent). */
  /** The out param cov is the trace-alpha coverage flag: 1 where the
   * floor was actually lit, 0 where this function returned the caller's
   * own backdrop. The WebGPU arm counts a PLANE terminal for exactly
   * those pixels, so the two engines' blank-frame arithmetic agrees on a
   * document with a floor. */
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
    //      marching; the estimators' far field is their value-exact
    //      sphere floor, so the gated and marched answers agree at the
    //      boundary.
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
      // The pentagrid floor: rel is already this point relative to the
      // ball center, and the footprint is the tier-INDEPENDENT acceptance
      // epsilon at the plane distance (the pattern arm's convention — a
      // preview may coarsen sampling, never the material detail).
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

#endif
  void main() {
    // The shared background shape at FULL-IMAGE coordinates. This arm
    // always traces the whole image (capture scissors strips out of a
    // full-size target), so vUv IS imageUv — the compute arm, which traces
    // capture BANDS, carries a bgOffset/bgExtent pair instead.
    vec3 background = mix(uBgBottom, uBgTop, backgroundShapeT(vUv));

    // Reconstruct the camera ray by unprojecting this pixel on the near
    // and far clip planes — at the supersampling pass's own point inside
    // the pixel (the pixel centre on every single-pass trace).
    vec2 ndc = (vUv + uPixelJitter.xy) * 2.0 - 1.0;
    vec4 nearP = uInvProjView * vec4(ndc, -1.0, 1.0);
    vec4 farP = uInvProjView * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    vec3 ro = uCamPos;

#if SURFACE_BALLOON
    // Balloon mode drops the visible-sphere skip (the oracle module's
    // march-entry semantics): every ray can hit the enclosing shell, so
    // every ray marches from the camera, capped at uBalloonFar past the
    // balloon center — capped rays fall through to the existing background
    // below (the balloon is a HIT, not a background). The sphere entry
    // still seeds the fog origin, so the FRACTAL's own depth fog is
    // unchanged — and for rays that MISS the sphere the origin is the
    // closest-approach depth max(-b, 0), NOT 0: both forms meet at the
    // silhouette (disc -> 0 collapses the entry to -b), so the fog origin
    // is CONTINUOUS across the whole frame. Seeding misses from the camera
    // instead painted the sphere's silhouette as a visibly lighter disc
    // over the shell — same wall, ~|cam| less fog distance inside the disc
    // than one pixel outside it (user-reported on the R=0.99 mid-flip from
    // a far camera). Shell hits nearer than the origin clamp fog at zero
    // (the min just before the fog term).
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    float tFar = length(uCamPos - uBalloonCenter) + uBalloonFar;
    float t = 0.0;
    float tEnter = max(-b - (disc >= 0.0 ? sqrt(disc) : 0.0), 0.0);
#else
    // Entry/exit against the origin-centered sphere bounding the VISIBLE
    // set (small margin so silhouettes right at the bound aren't clipped):
    // solve |ro + t rd|^2 = radius^2. No intersection, or an exit behind
    // the camera, is a miss.
    float radius = uVisibleRadius * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    if (disc < 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCov;
      float planeLayerCoverage;
      float planeLayerFog;
      float planeLayerDepth;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCov,
          planeLayerCoverage,
          planeLayerFog,
          planeLayerDepth
        ),
        planeCov
      );
      outTraceLayer = traceLayer(
        planeLayerCoverage,
        planeLayerFog,
        planeLayerDepth
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float sq = sqrt(disc);
    float tFar = -b + sq;
    if (tFar <= 0.0) {
#if SURFACE_GROUND_PLANE
      float planeCovExit;
      float planeLayerCoverageExit;
      float planeLayerFogExit;
      float planeLayerDepthExit;
      outColor = vec4(
        shadeGroundPlane(
          ro,
          rd,
          background,
          planeCovExit,
          planeLayerCoverageExit,
          planeLayerFogExit,
          planeLayerDepthExit
        ),
        planeCovExit
      );
      outTraceLayer = traceLayer(
        planeLayerCoverageExit,
        planeLayerFogExit,
        planeLayerDepthExit
      );
#else
      outColor = vec4(background, 0.0);
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
      return;
    }
    float t = max(-b - sq, 0.0);
    // Where the ray enters the bounding sphere — the depth-fog origin.
    float tEnter = t;
#endif

    // Tiny dithered start: just breaks banding on grazing rays. Hashed on
    // the JITTERED pixel so supersampling passes get independent start
    // offsets instead of averaging one banding pattern N times.
    t += hash(gl_FragCoord.xy + uPixelJitter.zw) * uPixelEps * max(t, 1.0);

    // --- sphere trace
    // ------------------------------------------------------- Cone-style
    // hit test: accept once the bound drops below the pixel's angular
    // footprint at that depth (uPixelEps * t — resolution scales with
    // distance), floored so the test can't degenerate at t ~ 0. That same
    // epsilon is handed to the DE as its early-out cutoff: this test is
    // all the step asks of the descent, so the descent may stop as soon as
    // its bound is provably under it. A returned value at or above the
    // epsilon is the full-descent distance bit for bit, so the step length
    // below never drifts. The march runs the plain DE overload; the hit's
    // coloring extras are fetched once below.
#if SURFACE_FOLD_LENS
    float lensEpsScale = int(uLensParams.x) == ${SURFACE_LENS_SWIRL} ? 1.0 / uLensRadii.y : 1.0;
#endif
    bool hit = false;
    // Whole-ray budget for grid cell skips, SEPARATE from uMarchSteps: a
    // skip is one texel read, orders of magnitude cheaper than the descent
    // uMarchSteps exists to bound, and its conservative floor advances far
    // less than the analytic step it stands in for — charging skips
    // against the march budget shrank the ray's REACH, dissolving
    // far/threaded geometry into dropout speckle. Running dry here only
    // falls through to the analytic step: slower, never wrong.
    int gridSkips = GRID_SKIP_CAP;
    for (int i = 0; i < uMarchSteps; i++) {
      if (t > tFar) {
        break;
      }
      // Acceptance epsilon: tier-independent by design — see
      // uAcceptPixelEps.
      float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
      eps *= lensEpsScale;
#endif
      // Empty-space skip: texture reads against the precomputed grid
      // before paying a descent. The stored floor bounds the distance
      // from ANYWHERE in the sample's cell (surface-grid.ts's validity
      // chain), so a step of g cannot cross the surface — and a floor
      // above eps also proves this sample is no hit, so the analytic DE
      // has nothing to add. Cells outside the grid's certified sphere
      // store 0 and fall through; uStepScale damps the step exactly as
      // the analytic path damps its own, since the floors inherit the
      // same probed-bounding-radius margins the damping exists for.
      // Consecutive skips drain in this inner walk — the same
      // read/compare/step sequence the outer \`continue\` used to
      // produce, bit for bit — so they spend gridSkips, not analytic
      // march steps.
      if (uGridEnabled > 0.5) {
        for (; gridSkips > 0; gridSkips--) {
#if SURFACE_BALLOON
          // A balloon ray marches from the CAMERA out to the far cap
          // rather than across the visible sphere, so most of its samples
          // land OUTSIDE the grid cube — where the sampler's edge clamp
          // hands back a BORDER cell's floor. That floor still bounds the
          // FRACTAL from here (the cube is convex and holds the
          // attractor, so clamping is a projection onto it and can only
          // shorten the distance), but it bounds NOTHING about the SHELL,
          // which at any radius the enable admits lies entirely outside
          // the cube. So an out-of-box sample takes no skip at all — the
          // same in-box restriction the balloon's coverage measurement
          // modelled, whose admitted-system 18.1-31.1% of steps skipped is
          // the rate AFTER it. Inside the box the stored floor is a valid union bound by
          // that measurement's own per-cell check (surface-grid.ts's
          // balloon section).
          vec3 gridUv = (ro + rd * t) * uGridInvSpan + 0.5;
          if (any(lessThan(gridUv, vec3(0.0))) ||
              any(greaterThan(gridUv, vec3(1.0)))) {
            break;
          }
#endif
          float g =
            texture(uGridTex, (ro + rd * t) * uGridInvSpan + 0.5).r;
          if (g <= eps) {
            break;
          }
          t += g * uStepScale;
          if (t > tFar) {
            break;
          }
          eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
#if SURFACE_FOLD_LENS
          eps *= lensEpsScale;
#endif
        }
        if (t > tFar) {
          break;
        }
      }
      // The per-step cone-footprint depth cap runs CPU-side only — see
      // the note above the descent bodies for the measured Mesa link
      // cliff that keeps it out of this shader.
#if SURFACE_FOLD_LENS
      vec2 marchSample = surfaceDEMarch(ro + rd * t, eps);
      float d = marchSample.y;
#else
      float d = surfaceDE(ro + rd * t, eps);
#endif
      if (d < eps) {
        hit = true;
        break;
      }
#if SURFACE_FOLD_LENS
#if SURFACE_BALLOON
      t += marchSample.x * uStepScale;
#else
      t += d * uStepScale;
#endif
#else
      t += d * uStepScale;
#endif
    }
    if (!hit) {
      if (t > tFar) {
#if SURFACE_GROUND_PLANE
        // Sphere-exit misses land on the floor. A floor pixel is COVERED
        // when shadeGroundPlane sets planeCovMiss, otherwise it is a MISS.
        float planeCovMiss;
        float planeLayerCoverageMiss;
        float planeLayerFogMiss;
        float planeLayerDepthMiss;
        outColor = vec4(
          shadeGroundPlane(
            ro,
            rd,
            background,
            planeCovMiss,
            planeLayerCoverageMiss,
            planeLayerFogMiss,
            planeLayerDepthMiss
          ),
          planeCovMiss
        );
        outTraceLayer = traceLayer(
          planeLayerCoverageMiss,
          planeLayerFogMiss,
          planeLayerDepthMiss
        );
#else
        outColor = vec4(background, 0.0);
        outTraceLayer = traceLayer(0.0, 0.0, 0.0);
#endif
        return;
      }
      // The trace target's alpha is an invisible status byte: RGBA8 UNORM
      // encodes 0.5 as 128 for EXHAUSTED, distinct from MISS 0 and COVERED
      // 255. RGB remains the same backdrop, and BLIT_FRAGMENT strips the
      // status to presented alpha 1.
      outColor = vec4(background, ${SURFACE_TRACE_EXHAUSTED_ALPHA.toFixed(1)});
      outTraceLayer = traceLayer(0.0, 0.0, 0.0);
      return;
    }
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
    vec3 grad = e.xyy * surfaceDE(pos + e.xyy * h) +
      e.yyx * surfaceDE(pos + e.yyx * h) +
      e.yxy * surfaceDE(pos + e.yxy * h) +
      e.xxx * surfaceDE(pos + e.xxx * h);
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
  }
`;
}

/** The one shipped fragment source: the probe width is the system's define
 * unless `?surfshadewidth` pinned it at module load. */
export const SURFACE_FRAGMENT = buildSurfaceFragment(pinnedShadeDeWidth());
