/**
 * The 4D tracer's fragment source: every variant arm in one template,
 * resolved per variant by surface-material-4d-assembler.ts.
 */
import {
  BACKGROUND_SHAPE_GLSL,
  backgroundShapeSource,
} from "../fractal/background-shape";
import {
  PENTAGRID_FLOOR_GLSL,
  pentagridFloorAlbedoSource,
} from "../fractal/pentagrid-floor";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import {
  SURFACE_FINISH_GLSL,
  surfaceFinishShadeSource,
} from "../fractal/surface-finish";
import { SURFACE_TRACE_EXHAUSTED_ALPHA } from "./surface-ray-census";
import { surfacePatternShadeSource } from "../fractal/surface-pattern-shade";
import { SURFACE4_CONDENSATION_DECLS_GLSL } from "./surface-material-4d-glsl-condensation";
import {
  SURFACE4_SLAB_HELPERS_GLSL,
  SURFACE4_SECTOR_STEP_GLSL,
} from "./surface-material-4d-glsl-query";
import { SURFACE4_CERTIFICATE_GLSL } from "./surface-material-4d-glsl-certificate";
import { SURFACE4_DESCENT_GLSL } from "./surface-material-4d-glsl-descent";
import { SURFACE4_HIT_GLSL } from "./surface-material-4d-glsl-hit";

export const SURFACE4_MAX_SCHEDULE_DEPTH = 5;

export const SURFACE4_FRAGMENT = /* glsl */ `
  precision highp float;

  const int MAX_MAPS = ${SURFACE4_MAX_MAPS};
  /** Sphere-trace step budget per ray — a per-tier uniform, in lockstep
   * with the 3D tracer's. Tracer-side only, like the loop caps
   * below — the DE bodies stay oracle-mirrored. */
  uniform int uMarchSteps;
  /** Penumbra shadow-ray step budget per hit (per-tier). */
  uniform int uShadowSteps;
  /** Ambient-occlusion probe count along the normal (per-tier). */
  uniform int uAoTaps;
  /** Absolute floor of the cone hit test, as a fraction of the bounding
   * radius (per-tier). */
  uniform float uHitFloor;

  /** Everything per-map, in a std140 uniform BLOCK rather than the default
   * block: the current eight-member layout costs 5376 bytes of the 16 KB every
   * WebGL2 device guarantees per block (the original four-member core was
   * 2688), while the same arrays as default-block uniforms exceed the
   * guaranteed 224 fragment uniform vectors.
   * Only the first uMapCount slots are meaningful; the rest are
   * stale/identity and never read. One slot per INPUT transform at any
   * kaleidoscope order — sectors are swept, not expanded (see uSymOrder
   * below).
   *
   * This member list IS the layout contract with the THREE.UniformsGroup in
   * createSurfaceMaterial4 below: the renderer uploads that group's backing
   * Float32Arrays at std140 offsets it derives from their ORDER and byte
   * lengths, so a member added, reordered, or resized here must move there
   * too. Scalars are folded into vec4 lanes rather than declared as
   * float[MAX_MAPS] because std140 strides a scalar array element a full
   * 16 bytes: two half-used lanes are cheaper than four rows of padding, and
   * far harder to get subtly wrong. Integers stay OUT of the block entirely
   * (three's UBO writer is float-only) — hence uMapCount below. */
  layout(std140) uniform SurfaceMaps4 {
    /** Inverse linear part per map, column-major as std140 stores a mat4. */
    mat4 uInvM[MAX_MAPS];
    /** Inverse translation per map: -inv(M_i) . t_i. */
    vec4 uInvT[MAX_MAPS];
    /** xyz = sRGB 0..1 base color per map slot (keyed to base maps
     * caller-side); w = smallest singular value of the FORWARD map, the
     * certified contraction factor multiplied into the running scale
     * product. */
    vec4 uMapColorSigma[MAX_MAPS];
    /** x = per-slot palette coordinate in [0, 1] for the orbit trap
     * (CPU-precomputed from each slot's base-map index); yzw unused. */
    vec4 uMapTrap[MAX_MAPS];
    /** Per-map surface material lanes (surface-material-wire.ts: A =
     * specular, shininess, metalness, reflect; B = transmit,
     * reflectionTint, patternConfig, scale). UNCONDITIONAL
     * members, read only by the finish arm in main(): a define-gated
     * member would move the std140 offsets on every toggle — see the
     * UniformsGroup. */
    vec4 uMapFinishA[MAX_MAPS];
    vec4 uMapFinishB[MAX_MAPS];
    // The POST-AFFINE inverses — see the UniformsGroup for the full why.
    mat4 uInvPostM[MAX_MAPS];
    vec4 uInvPostT[MAX_MAPS];
  };
  uniform int uMapCount;
#if SURFACE_SCHEDULE
  /** Schedule records keep the physical [A][B][emitters] order; none of
   * B's slots participate in the logical A/material index space. */
  uniform int uScheduleCount;
  uniform int uScheduleDepth;
  /** (radius, escapeRadius), for global depths 1..k. Root depth 0 keeps
   * using the classic pair; deeper A levels clamp to slot k-1. */
  uniform vec2 uScheduleBounds[${SURFACE4_MAX_SCHEDULE_DEPTH}];
#endif
#if SURFACE_CHAOS
  // Every 24-bit mask is exactly representable in fragment highp float.
  // Float arithmetic avoids a pathological dynamic-u32 shift in Mesa's
  // fragment compiler while preserving the same binary support test.
  uniform vec4 uChaosPredecessorMasks[6];
  // Per-state certified balls, slot == state (surfaceChaosChildState4's
  // identity); the build packs the origin ball into every slot when no
  // per-component bounds exist.
  uniform vec4 uStateCenter[${SURFACE4_MAX_MAPS}];
  uniform float uStateRadius[${SURFACE4_MAX_MAPS}];
  bool surfaceChaosAllows4(int currentState, int predecessorState) {
    if (currentState < 0) return true;
    vec4 group = uChaosPredecessorMasks[currentState / 4];
    float mask = currentState % 4 == 0 ? group.x :
      (currentState % 4 == 1 ? group.y :
      (currentState % 4 == 2 ? group.z : group.w));
    float bit = exp2(float(predecessorState));
    return mod(floor(mask / bit), 2.0) >= 1.0;
  }
  int surfaceChaosChildState4(int depth, int mapSlot) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return -1;
#endif
    return mapSlot;
  }
#endif
#if SURFACE_HIDDEN
  /** ROOT VISIBILITY (surface-de.ts's surfaceRootHides): the 3D arm's
   * gate one dimension up. Its flag is uMapTrap[slot].y, a lane the map
   * block leaves unused otherwise, so no std140 offset moves. */
  bool surfaceRootHides4(int slot, int depth) {
#if SURFACE_SCHEDULE
    return depth == uScheduleDepth && uMapTrap[slot].y != 0.0;
#else
    return depth == 0 && uMapTrap[slot].y != 0.0;
#endif
  }
#endif
${SURFACE4_CONDENSATION_DECLS_GLSL}
  /** Kaleidoscope sectors swept around every base map (>= 1). 1 leaves the
   * sweep a single pass with no rotation, which is what keeps
   * non-symmetric systems bit-identical to the pre-sweep tracer. Default
   * block, like uMapCount — three's UBO writer is float-only, so ints stay
   * out of the block. */
  uniform int uSymOrder;
  /** One BACKWARD sector step, a whole mat4: the transpose of the forward
   * copy rotation symmetryRotation4(plane, 2*PI/order, twist) — a 4D double
   * rotation carries two angles, so the matrix stands in for the 3D
   * tracer's single (cos, sin) pair (see the oracle's stepSector4).
   * Identity when there is no kaleidoscope; never read at uSymOrder 1
   * either way. Not per-map data, so it lives beside uSymOrder rather than
   * growing the std140 block above. */
  uniform mat4 uSymStepBack;
  /** Bounding-hypersphere radius R of the RAW attractor (pre final
   * transform), in 4D. */
  uniform float uBoundingRadius;
  /** HALF-THICKNESS of the marched SLAB, a literal world w in the view
   * frame — the same units and the same frame as uW0. 0 is the
   * zero-thickness hyperplane this tracer shipped with, and every term
   * below collapses to that path's arithmetic bit for bit (see
   * segmentRadius); above 0 each query becomes the SEGMENT the slab |w -
   * uW0| less than or equal to uSliceHalfW cuts over the queried 3D point,
   * so the render shows the slab's whole shadow rather than one
   * cross-section. The validity argument — affine maps take segments to
   * segments, so every chain carries one extra vec4 and every ball
   * certificate reads a segment radius — is the SLAB QUERIES section of
   * surface-de-4d.ts's module doc, which this shader mirrors.
   * DECLARED AHEAD of the per-state ball helpers: the SURFACE_CHAOS
   * branch below reads it, and GLSL has no use before declaration — the
   * declared-later placement broke every 4D chaos WebGL session's compile
   * (the emitter-only gate's 4d-xaos leg was the first recorder). */
  uniform float uSliceHalfW;
  // Per-state local frame; slot == state under SURFACE_CHAOS, global ball
  // packed into every slot when no per-component bounds exist.
#if SURFACE_CHAOS
  vec4 stateBoundCenter4(int s) { return (s >= 0 && uSliceHalfW <= 0.0) ? uStateCenter[s] : vec4(0.0); }
  float stateBoundRadius4(int s) { return (s >= 0 && uSliceHalfW <= 0.0) ? uStateRadius[s] : uBoundingRadius; }
#else
  vec4 stateBoundCenter4(int s) { return vec4(0.0); }
  float stateBoundRadius4(int s) { return uBoundingRadius; }
#endif
  /** Descent stops once the greedy image escapes this (2R): deeper
   * certificates cannot improve the min. */
  uniform float uEscapeRadius;
#if SURFACE_SCHEDULE
  vec2 surface4LevelBound(int depth) {
    if (depth <= 0) return vec2(uBoundingRadius, uEscapeRadius);
    return uScheduleBounds[min(depth, uScheduleDepth) - 1];
  }
  int surface4LevelMapBegin(int depth) {
    return depth < uScheduleDepth ? uMapCount : 0;
  }
  int surface4LevelMapEnd(int depth) {
    return depth < uScheduleDepth ? uMapCount + uScheduleCount : uMapCount;
  }
  int surface4LevelSymOrder(int depth) {
    return depth < uScheduleDepth ? 1 : uSymOrder;
  }
#endif
  /** Descent depth cap, sized CPU-side so the slowest contraction chain
   * resolves features below resolution. */
  uniform int uMaxDepth;
  /** March step multiplier in (0, 1]: 1 for conformal systems, smaller as
   * anisotropy grows (SurfaceEligibility4.stepScale). */
  uniform float uStepScale;
  /** 4D radius bounding the VISIBLE set F(attractor) — feeds the slice
   * ray/sphere gate in main() below. */
  uniform float uVisibleRadius;
  /** Radial color band of the visible set (SurfaceDE4.radiusBand): the
   * probe's 4D bounds-center plus the [minD, maxD] distance range from it,
   * delivered as minD and 1/range so the radius source below maps the band
   * onto the whole ramp exactly the way buildColors4's radius mode
   * does. Attractor-frame constants — no swim under rotor or slice moves. */
  uniform vec4 uRadiusCenter4;
  uniform float uRadiusMinD;
  uniform float uRadiusInvRange;
  /** Pre-inverted final-transform lens; identity / zero / 1 when absent. */
  uniform mat4 uFinalInvM;
  uniform vec4 uFinalInvT;
  uniform float uFinalSigmaMin;
  /** INVERSE view rotor: lifts a view-frame query into the attractor frame,
   * q = uInvRotor * vec4(p, uW0). The world rotor (uRot4 in the cloud
   * shader) rotates attractor space INTO view space; a rotation's inverse
   * is its transpose, so scene.ts uploads the transposed matrix here (see
   * setSurfaceView4 in this module). */
  uniform mat4 uInvRotor;
  /** The marched w-slice, as a WORLD w in the view frame — the same
   * hyperplane the cloud/flame/voxel renderers slice at, but not the same
   * NUMBER: their slice window is written in normalized rotated-w (q.w *
   * uInvWAmp4), and scene.ts's setSurface4View converts the shared slider
   * through wSupport on the way here. Backticks would end
   * this template literal, so this whole GLSL source names code plainly. */
  uniform float uW0;
  /** Base-color source: 0 = by-transform (uMapColorSigma.xyz), 1 = orbit-trap
   * palette, 2 = height ramp, 3 = radius ramp, 4 = orbit rings, 5 = orbit
   * sheets. Sources 1-5 sample uColorLUT. */
  uniform int uColorSource;
  /** Per-level decay of the orbit-trap blend weight (flam3's color speed):
   * 0.5 = the classic halving, 0 = pure depth-0 regions, 1 =
   * every level weighs the same. Read by the "palette" source only. */
  uniform float uColorSpeed;
  /** 256x1 RGBA ramp for sources 1-5, built CPU-side by color.ts's ONE ramp
   * definition and uploaded by the scene — no ramp math lands here. */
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
  /** Backdrop gradient SHAPE: mirrors the 3D tracer's
   * uBgShape/uBgCenter/uBgScale line for line — see the 3D twin. */
  uniform int uBgShape;
  uniform vec2 uBgCenter;
  uniform vec2 uBgScale;
  /** Depth-fog density multiplier: scales the traveled-distance term of
   * the fog blend below (main()'s float fog computation), mirroring the 3D
   * tracer's uFogDensity line for line — 1 is the fixed fog it replaced, 0
   * (scene-set floor) fades it away entirely. Scene-set, independent of
   * the installed system — see scene.ts's
   * setFogDensity. */
  uniform float uFogDensity;
  /** Fog tint: what the depth fog blends toward is mix(background,
   * uFogTint, uFogTintStrength), mirroring the 3D tracer's uFogTint line
   * for line — strength 0 (the default) is a bit-exact identity, the
   * pre-tint fog toward the pixel's own
   * backdrop color. scene.setFogTint keeps both current. */
  uniform vec3 uFogTint;
  uniform float uFogTintStrength;
  /** Environment-light strength; 0 is a bit-exact identity.
   * Tints the WHOLE lit term — see the 3D twin for why not ambient only. */
  uniform float uEnvLight;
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
  /** The pentagrid floor's 32-float wire — the 3D twin's declaration line
   * for line; the body is dimension-free (world xz after the slice) and
   * taken verbatim. */
  uniform float uPentagridData[32];
${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_GLSL)}
#endif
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
  ${backgroundShapeSource(BACKGROUND_SHAPE_GLSL)}
  /** Angular pixel footprint of the ACTIVE buffer (scene-set per frame):
   * sizes the shading probes (normal offsets, ray dither) to the pixels
   * actually being rendered — not the hit test; see uAcceptPixelEps. */
  uniform float uPixelEps;
  /** Angular pixel footprint of the FULL-RESOLUTION frame,
   * tier-INDEPENDENT (mirrored from the 3D tracer): hit acceptance and the
   * DE cutoff run at max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor)
   * in every tier — a tier may coarsen sampling, never acceptance, so a
   * preview can never accept a hit the settle frame would reject. The 3D
   * declaration's doc carries the measured fold-phantom mechanism that
   * forced this; the 4D tracer takes the same contract for lockstep. */
  uniform float uAcceptPixelEps;
  /** Where inside its pixel THIS pass aims, the 3D tracer's jitter uniform
   * line for line: .xy the offset in UV, .zw the same offset in pixels,
   * both derived by the scene from surface-compute.ts's subPixelSample.
   * All zero is the pixel CENTRE, so every single-pass trace — and pass 0
   * of a supersampled settle — adds exactly 0.0 and renders the
   * pre-supersampling frame value for value. The ray's UV moves and the
   * dither's hash takes the jittered pixel; the background ramp
   * deliberately does not. The 3D declaration's doc
   * carries the reasoning. */
  uniform vec4 uPixelJitter;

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

${SURFACE4_SLAB_HELPERS_GLSL}

${SURFACE4_SECTOR_STEP_GLSL}

${SURFACE4_CERTIFICATE_GLSL}

#if SURFACE_BALLOON
// The balloon inverted-union scene, one dimension up (the 3D arm wraps the
// same CPU oracle). The wrapper past the descent bodies composes
// fractal/balloon-de.ts's estimateBalloonDistance over this tracer's
// public DE — this rename points the descent's three definitions at
// surfaceDEFractal so the wrapper can own the public names, the
// SURFACE_FOLD_LENS idiom the 3D file borrowed it from.
//
// SLICE THEN INVERT is the whole 4D decision. I(p) is a PLAIN 3D inversion
// of the MARCHED point, applied BEFORE the descent's
// uInvRotor * vec4(p, uW0) lift, so the echo is the 3D inversion of exactly
// the slice being drawn rather than a 4D inversion sliced afterwards — the
// explorer echo's precedent (scene.ts's shared-geometry echo Points). The
// arm is therefore textually the 3D one: it wraps the vec3 overloads and
// never touches w. This module's doc carries the argument in full.
//
// uBalloon* are packed by setSurface4Balloon from buildBalloon's
// convention: center + MARGINED rho (the bound's divisor), R in world
// units, uBalloonFar = BALLOON_FAR_CAP_RHO * raw ball radius. The ball is
// the ORIGIN and the FULL 4D visible radius, which is the host's decision
// and not this arm's — see the module doc.
uniform vec3 uBalloonCenter;
uniform float uBalloonR;
uniform float uBalloonRho;
uniform float uBalloonFar;
// The echo's own tint, the 3D arm's uBalloonTint/ uBalloonTintStrength
// verbatim, packed by the SAME packSurfaceBalloonTint (surface-material.ts
// — both materials declare these names). Mixed into the BASE COLOUR of a
// shell hit, before lighting; strength 0 is the default and mix(x, y, 0.0)
// == x exactly, so an unset tint is today's frame byte for byte.
uniform vec3 uBalloonTint;
uniform float uBalloonTintStrength;
// Independent balloon gradient, with the same explicit-inherit gate and
// source-radius coordinate as the 3D tracer.
uniform sampler2D uBalloonColorLUT;
uniform float uBalloonPaletteEnabled;
#define surfaceDE surfaceDEFractal
#endif
${SURFACE4_DESCENT_GLSL}

${SURFACE4_HIT_GLSL}

#if SURFACE_BALLOON
#undef surfaceDE
  // The balloon union: fractal/balloon-de.ts's estimateBalloonDistance
  // mirrored term for term over the descent's public DE. min(DE(p),
  // (|p-c|/rho)*DE(I(p))) is conservative at every R — a min of two
  // conservative bounds — and the shell term's cutoff scales by the inverse
  // of its value factor, so the cutoff early-exit contract survives
  // verbatim (the oracle's module doc carries both arguments; nothing about
  // either is dimension-specific, which is why this arm is the 3D one
  // textually).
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
  // NO balloonInnerDE here, and that is a real difference from the 3D arm
  // rather than an omission. The union requires its inner estimator to be
  // far-field SOUND — a true lower bound outside the ball — because the
  // balloon march is the one marcher that evaluates it out there. 3D needs
  // a clamp because two of its cores are FORWARD ORBITS whose far value is
  // not a distance to anything (escape's |q|/dr, the bulb's Boettcher
  // form). This tracer has exactly ONE core, the certified beam descent,
  // whose far field IS the value-exact depth-0 sphere floor
  // max(best, sphereBound) * uFinalSigmaMin. So the union composes over
  // surfaceDEFractal directly — and a future 4D forward-orbit core would
  // have to bring the clamp with it.
  float surfaceDE(vec3 p, float cutoff) {
    float dF = surfaceDEFractal(p, cutoff);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS =
      scale * surfaceDEFractal(q, cutoff > 0.0 ? cutoff / scale : 0.0);
    return min(dS, dF);
  }
  float surfaceDE(vec3 p) {
    float dF = surfaceDEFractal(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * surfaceDEFractal(q);
    return min(dS, dF);
  }
  // Hit-info with argmin routing (the oracle's attribution convention: ties
  // -> fractal). The descent runs at the WINNING term's own query point,
  // and colorPos reports that point so the height/radius color sources read
  // the shell's SOURCE geometry instead of clamping at the far wall. sStar
  // rides out with the rest and is the winning descent's own segment
  // parameter, so a shell hit's radius color lifts through the w its source
  // point sits at rather than the slab's centre plane — the one output the
  // 3D wrapper has no counterpart for. shell mirrors the same argmin as a
  // 0/1 flag — 1.0 when the inverted echo term won, 0.0 on the fractal term
  // or a tie — so the caller can restrict the tint mix to shell hits alone;
  // kept right after colorPos, with sStar staying the trailing output.
  float surfaceDEBalloonHitInfo(
    vec3 p,
    out vec3 colorPos,
    out float shell,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets,
    out float sStar
  ) {
    float dF = surfaceDEFractal(p);
    float scale;
    vec3 q = balloonInvert(p, scale);
    float dS = scale * surfaceDEFractal(q);
    if (dS < dF) {
      colorPos = q;
      shell = 1.0;
      return scale *
        surfaceDEFractal(q, firstChoice, trap, rings, sheets, sStar);
    }
    colorPos = p;
    shell = 0.0;
    return surfaceDEFractal(p, firstChoice, trap, rings, sheets, sStar);
  }

#endif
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

#endif
  void main() {
    // The shared background shape at full-image coordinates; see the 3D
    // twin.
    vec3 background = mix(uBgBottom, uBgTop, backgroundShapeT(vUv));

    // Reconstruct the camera ray by unprojecting this pixel on the near
    // and far clip planes — at the supersampling pass's own point inside
    // the pixel (the pixel centre on every single-pass trace).
    vec2 ndc = (vUv + uPixelJitter.xy) * 2.0 - 1.0;
    vec4 nearP = uInvProjView * vec4(ndc, -1.0, 1.0);
    vec4 farP = uInvProjView * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    vec3 ro = uCamPos;

    // The 3D ball the marched w-SLAB of the visible 4D set can occupy:
    // |(p, w)| <= uVisibleRadius implies |p| <= this (rotation preserves
    // the 4D norm), taken at the slab's most generous w — the |w| in
    // [|uW0| - uSliceHalfW, |uW0| + uSliceHalfW] closest to 0, since a
    // smaller |w| leaves a wider 3D ball. Empty when the whole slab sits
    // past the visible radius. At uSliceHalfW == 0 this is abs(uW0)
    // squared, the zero-thickness value bit for bit.
    float sliceMinW = max(abs(uW0) - uSliceHalfW, 0.0);
    float sliceVisR =
      sqrt(max(uVisibleRadius * uVisibleRadius - sliceMinW * sliceMinW, 0.0));

#if SURFACE_BALLOON
    // Balloon mode DROPS the slice's visible-sphere gate (the oracle
    // module's march-entry semantics): every ray can hit the enclosing
    // shell, so every ray marches from the camera, capped at uBalloonFar
    // past the balloon center — capped rays fall through to the existing
    // background below (the balloon is a HIT, not a background). The
    // sphere entry still seeds the fog origin, so the FRACTAL's own depth
    // fog is unchanged — and for rays that MISS the sphere the origin is
    // the closest-approach depth max(-b, 0), NOT 0: both forms meet at the
    // silhouette (disc -> 0 collapses the entry to -b), so the fog origin
    // is CONTINUOUS across the whole frame. Shell hits nearer than the
    // origin clamp fog at zero (the min just before the fog term).
    float radius = sliceVisR * 1.02;
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float disc = b * b - c;
    float tFar = length(uCamPos - uBalloonCenter) + uBalloonFar;
    float t = 0.0;
    float tEnter = max(-b - (disc >= 0.0 ? sqrt(disc) : 0.0), 0.0);
#else
    // Entry/exit against the origin-centered sphere bounding the slice's
    // visible set (small margin so silhouettes right at the bound aren't
    // clipped): solve |ro + t rd|^2 = radius^2. No intersection, or an exit
    // behind the camera, is a miss.
    float radius = sliceVisR * 1.02;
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
    bool hit = false;
    for (int i = 0; i < uMarchSteps; i++) {
      if (t > tFar) {
        break;
      }
      // Tier-independent acceptance — see uAcceptPixelEps.
      float eps = max(uAcceptPixelEps * t, uBoundingRadius * uHitFloor);
      float d = surfaceDE(ro + rd * t, eps);
      if (d < eps) {
        hit = true;
        break;
      }
      t += d * uStepScale;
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
      // EXHAUSTED must never plane, or a ray that ran out of steps inside
      // the object would paint floor through it. The trace target's alpha
      // is an invisible status byte: 0.5 becomes RGBA8 128, distinct from
      // MISS 0 and COVERED 255; the present blit still forces alpha 1.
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
  }
`;
