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
#if SURFACE_CONDENSATION
  uniform int uCondCount;
#if SURFACE_SCHEDULE
  uniform int uCondMapCount;
#endif
  uniform int uShadeCount;
  uniform int uCondMinDepth;
  uniform int uCondMaxDepth;
  uniform int uCondShape[MAX_MAPS];
  uniform int uCondShade[MAX_MAPS];
#if SURFACE_CHAOS
  uniform int uCondState[MAX_MAPS];
#endif
  //__SURFACE_CONDENSATION_SDFS__
  vec2 condensationTerm4(
    vec4 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
  ) {
#if SURFACE_SCHEDULE
    if (depth < uScheduleDepth) return vec2(1.0e30, -1.0);
    depth -= uScheduleDepth;
#endif
    if (depth < uCondMinDepth || depth > uCondMaxDepth) {
      return vec2(1.0e30, -1.0);
    }
    float best = 1.0e30;
    int shade = 0;
    for (int e = 0; e < uCondCount; e++) {
#if SURFACE_CHAOS
      if (!surfaceChaosAllows4(currentState, uCondState[e])) continue;
#endif
#if SURFACE_SCHEDULE
      int slot = uCondMapCount + e;
#else
      int slot = uMapCount + e;
#endif
#if SURFACE_HIDDEN
      // Past the schedule rebase above, so 0 is the A root either way.
      if (depth == 0 && uMapTrap[slot].y != 0.0) continue;
#endif
      vec4 local = uInvM[slot] * q + uInvT[slot];
      float sd = condensation4ShapeSdf(uCondShape[e], local.xyz);
      float embedded = length(vec2(max(sd, 0.0), local.w));
      float d = scale * 0.9 * uMapColorSigma[slot].w * embedded;
      if (d < best) {
        best = d;
        shade = uCondShade[e];
      }
    }
    return vec2(best, float(shade));
  }
  bool condensationFutureAfterChild4(int loopDepth, int mapCount) {
#if SURFACE_SCHEDULE
    loopDepth -= uScheduleDepth;
#endif
    return loopDepth + 1 < 0 ||
      (mapCount > 0 && max(loopDepth + 2, uCondMinDepth) <= uCondMaxDepth);
  }
  /** The affine descent's firstCondensationDepth gate, the 3D tracer's
   * condensationBandOpenAtNextDepth one dimension up. */
  bool condensationBandOpenAtNextDepth4(int loopDepth) {
#if SURFACE_SCHEDULE
    return loopDepth + 1 >= uCondMinDepth + uScheduleDepth;
#else
    return loopDepth + 1 >= uCondMinDepth;
#endif
  }
  void condensationFold4(
    vec4 q,
    float scale,
    int depth
#if SURFACE_CHAOS
    , int currentState
#endif
    , inout float best
  ) {
    best = min(best, condensationTerm4(q, scale, depth
#if SURFACE_CHAOS
      , currentState
#endif
    ).x);
  }
  /** Hit-shading fold, A-ROOTED exactly as the 3D twin's
   * condensationFoldHit (docs/surface-glsl-tracers.md, "Condensation
   * material attribution"): only the root C0 term carries the emitter's
   * own shade; every copy wears the depth-0 A choice. */
  void condensationFoldHit4(
    vec4 q,
    float scale,
    int depth,
#if SURFACE_CHAOS
    int currentState,
#endif
    inout float best,
    inout float rootD,
    inout int rootS
  ) {
    vec2 hit = condensationTerm4(q, scale, depth
#if SURFACE_CHAOS
      , currentState
#endif
    );
    best = min(best, hit.x);
#if SURFACE_SCHEDULE
    depth -= uScheduleDepth;
#endif
    if (depth == 0 && hit.x < rootD) {
      rootD = hit.x;
      rootS = int(hit.y);
    }
  }
#endif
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

  /** Distance from the ORIGIN to the segment q + s*e, s in [-1, 1] — the
   * slab query's stand-in for length(q) at every radius, escape test and
   * ball certificate the descent computes (the oracle's own segmentRadius,
   * and the SLAB QUERIES section of surface-de-4d.ts's module doc). s is
   * the segment's own parameter at closest approach: the unconstrained
   * minimizer of the squared length is -dot(q, e) / dot(e, e), and
   * clamping it to the segment's ends turns the infinite LINE's distance
   * (which undershoots, and by more than the slab justifies) into the
   * segment's exact one.
   *
   * At e = 0 this returns length(q) bit for bit — ee = 0 takes the guarded
   * s = 0 branch and q + 0*e is q exactly — which is what lets the whole
   * thickness feature ship defaulting to uSliceHalfW = 0 with the
   * zero-thickness path unchanged value for value.
   *
   * OVERFLOW TAIL — this body's, and the one the oracle's f64 note is
   * about. chainScale * length(e) stays at or under uSliceHalfW at every
   * level (the module doc's bound), so ee only overflows highp float once
   * length(e) passes its square-root ceiling of ~1.8e19 — which takes a
   * chainScale below uSliceHalfW / 1.8e19, sixteen orders of magnitude
   * under the feature resolution uMaxDepth is sized from, where
   * certificates are numerically dead. There ee saturates to infinity, s
   * divides to 0, and this degrades to length(q): an overshoot of a term
   * already indistinguishable from zero. */
  float segmentRadius(vec4 q, vec4 e) {
    float ee = dot(e, e);
    float s = ee > 0.0 ? clamp(-dot(q, e) / ee, -1.0, 1.0) : 0.0;
    return length(q + s * e);
  }

  /** The segment parameter s in [-1, 1] at that same closest approach —
   * segmentRadius's argmin, shared guard and all. Every affine inverse map
   * preserves the parameterization — T^-1(q + s e) is T^-1(q) + s * (M e)
   * — so a chain tuple's s lives on the ORIGINAL query segment at any
   * depth.
   * 0 at e = 0: the point query has no segment to place a hit on. */
  float segmentS(vec4 q, vec4 e) {
    float ee = dot(e, e);
    return ee > 0.0 ? clamp(-dot(q, e) / ee, -1.0, 1.0) : 0.0;
  }

  /** One sector step of the kaleidoscope sweep (the oracle's stepSector4):
   * turn a chain point BACKWARD by one sector — the transpose of the
   * rotation copy k applies AFTER its base map, so descending through the
   * copy un-rotates first. One branchless mat4 multiply, simpler than 3D's
   * stepSector: a double rotation has two angles, so the whole matrix ships
   * as a uniform where 3D derived three plane branches from one (cos, sin)
   * pair. A slab query's half-extent takes the same multiply at the call
   * sites — an isometry maps segments to segments. */
  vec4 stepSector4(vec4 q) {
    return uSymStepBack * q;
  }

  /** One extra Hutchinson level on a frozen escaped candidate's own
   * inverse image (the oracle's refinedCert): the certificate becomes
   * childScale * max(r - R, min sigmaMin_j * (|invMap_j(img)| - R)) —
   * never below the base childScale * (r - R), with the min over every
   * (sector, base map) pair, which the sweep spells out exactly as the
   * oracle's refinedCert does — skipping the rotated pieces would skip
   * candidates the descent itself sweeps. The 4D surface spike measured
   * this exact refinement eliminating every march ghost.
   *
   * imgExt is the candidate's segment half-extent, rotated one backward
   * step per sector alongside the point and carried through each inner map
   * by its LINEAR part alone, turning that |invMap_j(img)| into a segment
   * radius; zero — the point query — leaves every term above unchanged.
   * The segment flag is recomputed from uSliceHalfW here rather than
   * passed, because a free function sees no caller scope; it is the same
   * dynamically-uniform test the descent bodies hoist, so both
   * branches cost nothing across a draw. */
  // Head UNCONDITIONAL: the body and every descent call site are (2026-09-26
  // regression; the 3D twin's refinedCert comment carries the record).
  float refinedCert4(
    vec4 img,
    vec4 imgExt,
    float r,
    float childScale,
    int depth,
    int currentState
  ) {
    bool segment = uSliceHalfW > 0.0;
#if SURFACE_CONDENSATION
#if SURFACE_CHAOS
    float inner = condensationTerm4(img, 1.0, depth, currentState).x;
#else
    float inner = condensationTerm4(img, 1.0, depth).x;
#endif
#else
    float inner = 1e30;
#endif
#if SURFACE_SCHEDULE
    vec2 currentBound = surface4LevelBound(depth);
    vec2 childBound = surface4LevelBound(depth + 1);
    int mapBegin = surface4LevelMapBegin(depth);
    int mapEnd = surface4LevelMapEnd(depth);
    int symOrder = surface4LevelSymOrder(depth);
#endif
    vec4 sImg = img;
    vec4 sExt = imgExt;
#if SURFACE_SCHEDULE
    for (int k = 0; k < symOrder; k++) {
#else
    for (int k = 0; k < uSymOrder; k++) {
#endif
      if (k > 0) {
        sImg = stepSector4(sImg);
        if (segment) {
          sExt = uSymStepBack * sExt;
        }
      }
#if SURFACE_SCHEDULE
      for (int j = mapBegin; j < mapEnd; j++) {
#else
      for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides4(j, depth)) continue;
#endif
#endif
#if SURFACE_CHAOS
        int childState = surfaceChaosChildState4(depth, j);
        if (!surfaceChaosAllows4(currentState, childState)) continue;
#endif
        vec4 jImg =
          uInvM[j] * (uInvPostM[j] * sImg + uInvPostT[j]) + uInvT[j];
        vec4 jExt = segment ? uInvM[j] * uInvPostM[j] * sExt : vec4(0.0);
        float rj = segmentRadius(jImg - stateBoundCenter4(j), jExt);
#if SURFACE_SCHEDULE
        inner = min(inner, uMapColorSigma[j].w * (rj - childBound.x));
#else
        inner = min(
          inner,
          uMapColorSigma[j].w * (rj - stateBoundRadius4(j))
        );
#endif
      }
    }
#if SURFACE_SCHEDULE
    return childScale * max(r - currentBound.x, inner);
#else
    return childScale * max(r - stateBoundRadius4(currentState), inner);
#endif
  }
#if SURFACE_CONDENSATION
  /** The oracle's expandPreBandStamps4: one Hutchinson level past an
   * evicted in-ball candidate whose level is still below the band, when
   * the band opens exactly at the level below it (the caller tests
   * condensationBandOpenAtNextDepth4(depth + 1) beside its own
   * !condensationBandOpenAtNextDepth4(depth) gate). Each (sector, map)
   * grandchild folds its escape certificate when it leaves its ball,
   * refined as the walk's own are, under the same last-level gate one
   * level deeper. Otherwise, and always on the band's last level, it
   * folds the C0 term at the band's first enabled level, the same term the beam's own children fold at
   * generation. A condensation system never carries a slab query (the
   * build refuses one), so this helper is a point query by construction.
   * Deeper pre-band levels keep the bare ball terminal (the caller's else
   * branch). The child arithmetic mirrors the descent loop's own (sector
   * sweep, un-post, base inverse), so the two cannot drift. */
  void condensationExpandStamps4(
    vec4 eQ,
    float eScale,
    int eState,
    int depth,
    inout float best
  ) {
    int childDepth = depth + 2;
#if SURFACE_SCHEDULE
    int begin = surface4LevelMapBegin(depth + 1);
    int end = surface4LevelMapEnd(depth + 1);
    int sectors = surface4LevelSymOrder(depth + 1);
    vec2 gbound = surface4LevelBound(childDepth);
#else
    int begin = 0;
    int end = uMapCount;
    int sectors = uSymOrder;
#endif
    bool gLast =
      uMapCount > 0 && !condensationFutureAfterChild4(depth + 2, uMapCount);
    vec4 sQ = eQ;
    for (int k = 0; k < sectors; k++) {
      if (k > 0) {
        sQ = stepSector4(sQ);
      }
      for (int j = begin; j < end; j++) {
#if SURFACE_SCHEDULE
#if SURFACE_HIDDEN
        if (surfaceRootHides4(j, depth + 1)) continue;
#endif
#endif
        int childState = -1;
#if SURFACE_CHAOS
        childState = surfaceChaosChildState4(depth + 1, j);
        if (!surfaceChaosAllows4(eState, childState)) {
          continue;
        }
#endif
        vec4 img = uInvM[j] * (uInvPostM[j] * sQ + uInvPostT[j]) + uInvT[j];
#if SURFACE_SCHEDULE
        float r = length(img - stateBoundCenter4(childState));
        float ballR = gbound.x;
#else
        float r = length(img - stateBoundCenter4(childState));
        float ballR = stateBoundRadius4(childState);
#endif
        float childScale = eScale * uMapColorSigma[j].w;
        if (!gLast && r > ballR) {
          if (childScale * (r - ballR) < best) best = min(
            best,
            refinedCert4(img, vec4(0.0), r, childScale, childDepth, childState)
          );
        } else {
          condensationFold4(img, childScale, childDepth
#if SURFACE_CHAOS
            , childState
#endif
            , best);
        }
      }
    }
  }
#endif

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
  /**
   * Both surfaceDE overloads mirror estimateDistance4Refined in
   * src/fractal/surface-de-4d.ts (the tested CPU oracle) — any change
   * there must land in BOTH bodies here, and vice versa. Width-4 BEAM
   * inverse-map descent (paired A/B chains, ported one dimension up by the
   * 4D surface spike) with REFINED sibling certificates (that spike's
   * measured ghost-eliminator: one extra Hutchinson level applied to a
   * candidate's own inverse image before it freezes into the running min)
   * — hardcoded as 3D hardcodes its beam width, so there is no 'wide'
   * flag. The rank-3/4 validity slots ride along as extra V1/V2 chains,
   * live only while their image stays in-sphere — an escaped rank-3/4
   * candidate folds the same refined certificate instead. Refined folds
   * replace plain ones at the single per-candidate EVICTION fold
   * (whichever tuple the rank-1..4 ladders displace) and the two rank-3/4
   * PROMOTE folds (a validity candidate that escaped before it could
   * occupy V1/V2); the two ESCAPE-RADIUS folds and the two TERMINAL folds
   * at loop end (chains A/B only — validity chains fold no terminal at
   * all) stay PLAIN, exactly as estimateDistance4Refined keeps them —
   * refining those would cost another inverse-map sweep for candidates
   * already destined for the running min by a cheaper route. Every refined
   * fold site carries the oracle's laziness guard:
   * refinement can only RAISE a certificate, so a fold whose PLAIN
   * certificate already fails to beat the running min is skipped whole —
   * bit-exact, and it caps the inner sweeps at the folds that actually
   * advance the min (measured on the beam harness: tesseract 1504 -> 450
   * apps/call, values unchanged). 1e30 stands in for Infinity
   * (slot-occupancy tests use < 1e29). This plain overload is the workhorse
   * (march, normals, shadow, occlusion); the out-param overload below adds
   * hit-shading extras.
   *
   * EARLY-OUT CUTOFF, mirroring the oracle's cutoff parameter. The march
   * needs a HIT DECISION, not a distance, so it passes its own acceptance
   * epsilon and the descent stops as soon as the value it would return is
   * already below it; a cutoff of 0.0 is the full descent. Above the
   * cutoff the value is the full-descent one (exits only ever return
   * BELOW it), so step lengths never drift; below it the hit verdict is
   * identical. Both rest on best only ever FALLING, and on the exits
   * testing it only after a fold has SETTLED it — refined, here — never on
   * the raw plain certificate that gates the fold, which would re-open the
   * ghost class refinement exists to kill.
   *
   * SPHERE FLOOR, mirroring the oracle's own unconditional exit: once best
   * falls to or below sphereBound the return is already pinned at
   * sphereBound * uFinalSigmaMin by the epilogue's max(best, sphereBound),
   * so the descent exits the instant best <= sphereBound, unconditionally
   * — no cutoff involved. Unlike the cutoff exit above, this one is
   * value-exact for EVERY caller, including a cutoff of 0.0 (the
   * zero-argument overload below): it returns the full-descent value
   * bit-for-bit, always. Live on anisotropic maps (certificates lose a
   * sigmaMin/sigmaMax factor per level and dip under the floor); provably
   * dead on isotropic invariant-ball maps (see the oracle's paragraph).
   *
   * SLAB QUERIES, mirroring the oracle's halfExtent parameter. The query
   * is the SEGMENT through the slab of half-thickness uSliceHalfW — the
   * part of |w - uW0| <= uSliceHalfW over p — so the marched object is the
   * slab's shadow. Affine maps take segments to segments, so the descent
   * carries one extra vec4 beside each chain's and candidate's point,
   * pushed through the inverse map's LINEAR part alone (a translation
   * slides a segment's centre and leaves its extent alone), and every
   * |q| - R ball certificate becomes segmentRadius(q, ext) - R. Beam,
   * validity slots, refined certificates, terminal KIFS bound, depth-0
   * sphere floor, final lens and both early exits are structurally
   * untouched; the bound only loosens, by at most uSliceHalfW (see the
   * oracle's HOW MUCH THE BOUND CAN LOSE), and the zero set is exactly
   * the shadow being marched, so nothing new can go unsound. Cost:
   * uSliceHalfW greater than 0
   * is the segment flag each body hoists, DYNAMICALLY UNIFORM across a
   * draw, so the propagation branches cost nothing when the slab is off —
   * but the extra vec4 per chain, candidate, eviction and image slot is
   * live register pressure either way. At uSliceHalfW == 0 every value
   * here is today's, bit for bit.
   *
   * SECTOR SWEEP, mirroring the oracle's kaleidoscope. Each chain point
   * (and its slab half-extent) turns one backward step per sector via
   * uSymStepBack, and every base map is applied to it there, sector-major
   * (k*n + i, the chaos-game expansion's slot order), so the candidate
   * stream — keys, certificates, tie-breaks — is exactly the expanded
   * system's without a single expanded slot. uSymOrder 1 leaves the k > 0
   * branches dead: non-symmetric systems run the pre-sweep arithmetic
   * unchanged. The oracle module's SYMMETRY section carries the validity
   * argument and why a single wedge FOLD would not be sound here.
   */
  float surfaceDE(vec3 p, float cutoff) {
    // View -> attractor frame: a rotation is an isometry, so the DE's
    // distances and gradients survive the lift untouched; then the final
    // lens, exactly as the oracle's prologue.
    vec4 q = uInvRotor * vec4(p, uW0);
    // The query's half-extent, carried alongside the point down every
    // chain. Zero — the shipped slider position — is the point query this
    // tracer shipped with, and every term below collapses to it exactly
    // (see segmentRadius). The slab's half-extent in the ATTRACTOR frame:
    // a w displacement of uSliceHalfW in the view frame is uSliceHalfW
    // times the inverse rotor's w column.
    bool segment = uSliceHalfW > 0.0;
    vec4 ext = segment ? uInvRotor[3] * uSliceHalfW : vec4(0.0);
    q = uFinalInvM * q + uFinalInvT;
    // The lens carries the extent by its LINEAR part alone — uFinalInvT
    // slides the segment's centre and leaves its extent untouched.
    if (segment) {
      ext = uFinalInvM * ext;
    }
    float startR = segmentRadius(q, ext);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    // The value below which this descent may stop (the oracle bailBelow).
    // -1e30 disables the test: a cutoff of 0.0, and a depth-0 sphere floor
    // that already holds the answer at or above the cutoff no matter how
    // far best falls, since the floor is what the return clamps to. (That
    // sphere floor case now has its own unconditional exit — the
    // sphere-floor pin below — that fires the moment best reaches it,
    // cutoff or not.)
    float bailBelow =
      (cutoff > 0.0 && sphereBound * uFinalSigmaMin < cutoff) ? cutoff : -1e30;
    // Chain slot A starts at the (lensed) query; slot B idles until beam
    // selection fills it. Each chain carries the contraction accumulated
    // INCLUDING its own map and the radius it was selected at, plus its
    // own segment half-extent — one vec4 where the oracle unrolls a
    // 4-element buffer.
    vec4 aQ = q;
    vec4 aExt = ext;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec4 bQ = vec4(0.0);
    vec4 bExt = vec4(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec4 v1Q = vec4(0.0);
    vec4 v1Ext = vec4(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec4 v2Q = vec4(0.0);
    vec4 v2Ext = vec4(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec2 childBound = surface4LevelBound(depth + 1);
      int mapBegin = surface4LevelMapBegin(depth);
      int mapEnd = surface4LevelMapEnd(depth);
      int symOrder = surface4LevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFold4(aQ, aScale, depth
#if SURFACE_CHAOS
        , aState
#endif
        , best);
      if (bLive) condensationFold4(bQ, bScale, depth
#if SURFACE_CHAOS
        , bState
#endif
        , best);
      if (v1Live) condensationFold4(v1Q, v1Scale, depth
#if SURFACE_CHAOS
        , v1State
#endif
        , best);
      if (v2Live) condensationFold4(v2Q, v2Scale, depth
#if SURFACE_CHAOS
        , v2State
#endif
        , best);
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
      bool futureCondensation = condensationFutureAfterChild4(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      // The four smallest-key candidates this level, key-ascending. The
      // sentinel r = 0 keeps empty slots out of every escaped-candidate
      // fold below.
      float c1Key = 1e30;
      vec4 c1Q = vec4(0.0);
      vec4 c1Ext = vec4(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1State = -1;
      float c2Key = 1e30;
      vec4 c2Q = vec4(0.0);
      vec4 c2Ext = vec4(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec4 c3Q = vec4(0.0);
      vec4 c3Ext = vec4(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec4 c4Q = vec4(0.0);
      vec4 c4Ext = vec4(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec4 pQ = vec4(0.0);
        vec4 pExt = vec4(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pExt = aExt;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pExt = bExt;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pExt = v1Ext;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pExt = v2Ext;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep, the 3D tracer's shape one dimension up: the chain
        // point — and, under a slab query, its half-extent, since the
        // backward step is an isometry taking segments to segments — turns
        // one step per kaleidoscope sector, and every BASE map is applied
        // to it there, so the candidates and their SECTOR-MAJOR
        // enumeration order (k*n + i, exactly chaos-game-4d's expansion
        // slots) are the ones the expansion would have produced. The
        // ladders below therefore break ties the same way, and the beam,
        // the validity slots and the exits see an unchanged stream. See
        // the oracle module's SYMMETRY section for why a single wedge FOLD
        // would not be sound here.
        vec4 sQ = pQ;
        vec4 sExt = pExt;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector4(sQ);
            if (segment) {
              sExt = uSymStepBack * sExt;
            }
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides4(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState4(depth, j);
            if (!surfaceChaosAllows4(pState, childState)) continue;
#endif
            // Un-post stage, then the base inverse.
            vec4 img =
              uInvM[j] * (uInvPostM[j] * sQ + uInvPostT[j]) + uInvT[j];
            vec4 imgExt =
              segment ? uInvM[j] * uInvPostM[j] * sExt : vec4(0.0);
            float r = segmentRadius(img - stateBoundCenter4(childState), imgExt);
#if SURFACE_SCHEDULE
            float key = pScale * (r - childBound.x);
#else
            float key = pScale * (r - stateBoundRadius4(childState));
#endif
            float childScale = pScale * uMapColorSigma[j].w;
#if SURFACE_CONDENSATION
            condensationFold4(img, childScale, depth + 1
#if SURFACE_CHAOS
              , childState
#endif
              , best);
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.x);
#else
            float cert = childScale * (r - stateBoundRadius4(childState));
#endif
#if SURFACE_CONDENSATION
            if (lastLevel) cert = 1e30;
#endif
            // Exactly one tuple leaves the top-2 ladder per candidate — the
            // displaced runner-up, or the candidate itself. It spills into
            // the rank-3/4 ladder or folds below; empty-slot sentinels flow
            // through both harmlessly (key 1e30 never inserts, r = 0 never
            // folds).
            float eKey = key;
            vec4 eQ = img;
            vec4 eExt = imgExt;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState UNCONDITIONAL (the 3D twin's 2026-09-27 layer-two
            // fix): the plain build reads it through the chaos-guarded
            // helpers, which fall back to the union ball.
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Ext = c1Ext;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Ext = imgExt;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Ext = imgExt;
              c2Scale = childScale;
              c2R = r;
              c2Cert = cert;
#if SURFACE_CHAOS
              c2State = childState;
#endif
            }
            // Spill into the rank-3/4 ladder (unconditional at width 4);
            // what THAT evicts (or the spilled tuple itself, when it beats
            // neither slot) falls through to the fold below.
            if (eKey < c3Key) {
#if SURFACE_CONDENSATION
              // Keep the sentinel/occupancy key paired with the evicted
              // tuple: future condensation distinguishes an actual in-ball
              // eviction from the empty r=0 slot through this lane.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, extent, scale, radius, certificate) survive;
              // width 4 is hardcoded here, so there is no tKey — and the
              // oracle's width-3/4 'extra' conditionals collapse with it (its
              // ternary here always takes the c4 arm).
#endif
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Ext = c3Ext;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Ext = eExt;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
#if SURFACE_CHAOS
              c3State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eExt = tExt;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            } else if (eKey < c4Key) {
#if SURFACE_CONDENSATION
              float tKey = c4Key;
#endif
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Ext = eExt;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
#if SURFACE_CHAOS
              c4State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eExt = tExt;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling ghost) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.x && eCert < best) {
#else
            if (eR > stateBoundRadius4(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert4(eQ, eExt, eR, eScale, depth + 1, eState)
              );
              // Cutoff exit plus the sphere-floor pin: the folded
              // certificate is FINALIZED (already refined), and best only
              // falls from here. Once best is at or below sphereBound the
              // return is already pinned at sphereBound * uFinalSigmaMin no
              // matter how much further best still falls, so that case
              // exits unconditionally; short of it, the settled verdict
              // against the caller's cutoff means the rest of the descent
              // cannot lift it back either.
              if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
                return max(best, sphereBound) * uFinalSigmaMin;
              }
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.x &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
                if (best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * uFinalSigmaMin;
                }
              } else {
                best = min(best, eScale * (eR - childBound.x));
              }
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius4(eState) &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
                if (best <= sphereBound ||
                    best * uFinalSigmaMin < bailBelow
                ) {
                  return max(best, sphereBound) * uFinalSigmaMin;
                }
              } else {
                best = min(best, eScale * (eR - stateBoundRadius4(eState)));
              }
#endif
#endif
            }
          }
        }
      }
      // Promote: the best candidate continues as chain A, the runner-up
      // as chain B; past the escape radius a candidate folds its PLAIN
      // terminal and dies instead (deeper refinement cannot improve the
      // min, and the oracle's escape fold stays unrefined). Ranks 3/4
      // continue as validity chains ONLY while in-sphere; escaped, they
      // fold the same refined certificate they would have folded without
      // the slots.
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childBound.y) {
#else
        if (c1R > 2.0 * stateBoundRadius4(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aExt = c1Ext;
          aScale = c1Scale;
          aR = c1R;
#if SURFACE_CHAOS
          aState = c1State;
#endif
          aLive = true;
        }
      }
      if (c2Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c2R > childBound.y) {
#else
        if (c2R > 2.0 * stateBoundRadius4(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bExt = c2Ext;
          bScale = c2Scale;
          bR = c2R;
#if SURFACE_CHAOS
          bState = c2State;
#endif
          bLive = true;
        }
      }
      if (c3Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c3R > childBound.x) {
#else
        if (c3R > stateBoundRadius4(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert4(c3Q, c3Ext, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Ext = c3Ext;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.x) {
#else
        if (c4R > stateBoundRadius4(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert4(c4Q, c4Ext, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Ext = c4Ext;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
      // Cutoff exit plus the sphere-floor pin, covering the four promote
      // folds above in one test: each either wrote a settled certificate
      // into best (refined at the two validity-slot sites, the
      // deliberately plain escape-radius bound at the other two) or
      // continued a chain, and best only falls from here. Once best is at
      // or below sphereBound the eventual return is already pinned at
      // sphereBound * uFinalSigmaMin, so that case exits unconditionally.
      // Deliberately NOT a break: the terminal bounds past the loop are
      // folds the FULL descent only makes at the depth cap, and folding
      // one here could drop best below a value that descent never reaches.
      if (best <= sphereBound || best * uFinalSigmaMin < bailBelow) {
        return max(best, sphereBound) * uFinalSigmaMin;
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
    // Terminal bound of chains alive at the depth cap (the KIFS last-value
    // formula, PLAIN — not refined): non-positive when the chain tracked
    // the attractor all the way down.
#if SURFACE_CONDENSATION
    if (aLive) condensationFold4(aQ, aScale, uMaxDepth
#if SURFACE_CHAOS
      , aState
#endif
      , best);
    if (bLive) condensationFold4(bQ, bScale, uMaxDepth
#if SURFACE_CHAOS
      , bState
#endif
      , best);
    if (v1Live) condensationFold4(v1Q, v1Scale, uMaxDepth
#if SURFACE_CHAOS
      , v1State
#endif
      , best);
    if (v2Live) condensationFold4(v2Q, v2Scale, uMaxDepth
#if SURFACE_CHAOS
      , v2State
#endif
      , best);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.x));
#else
      best = min(best, aScale * (aR - stateBoundRadius4(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.x));
#else
      best = min(best, bScale * (bR - stateBoundRadius4(bState)));
#endif
    }
    // Validity chains fold NO cap terminal — deliberately asymmetric with
    // A/B. In-sphere means inside the bounding SPHERE, not near the
    // attractor, so a validity chain's cap terminal is a vacuous negative
    // bound that can only ever pull the estimate toward a fabricated hit
    // (the membrane direction the validity-slot record calls the visually
    // harmful one), never fix a real one — the piece it tracks sits within
    // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
    // cap is not clamped. Measured (the beam harness, all systems, both
    // estimators, widths 3/4): folding them changes NOTHING — whenever a
    // validity chain survives to the cap, chain A holds an equal-or-deeper
    // branch whose terminal already dominates — so the fold is omitted on
    // principle, not cost. (The disclosed repro3 void-false-hit uptick, 0
    // -> 2/435 refined at width 4, comes from A's OWN terminal on wanderer
    // branches the validity slots keep alive in-sphere to the depth cap —
    // and in-sphere is not near-attractor, so the KIFS last-value bound is
    // vacuous for them at ANY cap size: re-measured unchanged after the
    // descent-depth ceiling rose from 48 to 128.)
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }

  /** Value form: the full descent, no early-out — every caller that needs
   * the DISTANCE rather than a hit decision (normal taps, shadow rays,
   * occlusion probes) goes through here, exactly as they pass the oracle
   * its default cutoff of 0. */
  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /**
   * Hit-shading variant: the SAME refined beam descent as the plain
   * overload — keep the two bodies in lockstep, both mirror
   * estimateDistance4Refined — plus tracer-side extras that are NOT part
   * of the CPU oracle's distance contract (surface-de-4d.ts mirrors
   * distance only). firstChoice is the depth-0 winning candidate's map,
   * keying by-transform color (identical to the old greedy pick: level 0
   * has one chain at scale 1, so the selection key ranks by radius alone).
   * trap is a flame-style structural blend of the winning candidates'
   * palette coordinates, accumulated TOP-DOWN with geometrically decaying
   * weight (level d weighs uColorSpeed^d, normalized at the end; 0.5 is
   * the classic decay): the depth-0 choice — which top-level copy of the
   * attractor the hit sits in — dominates the final coordinate, matching
   * flam3's convention where the LAST-applied transform dominates a
   * plotted point's color (descent order is application order reversed, so
   * descent level 0 is the most significant digit; the previous
   * deepest-first recurrence rendered as per-pixel palette noise). rings
   * is the classic geometric orbit trap: the winning chain's closest
   * radial approach |image|/R across the descent, min-tracked exactly
   * where the trap blend samples — radial shells in raw attractor space
   * that follow the fractal's own structure. sheets is rings' plane-trap
   * sibling: the winning chain's closest approach |image.y|/R to the
   * attractor frame's y = 0 plane, min-tracked the same way — nested
   * laminar bands cutting across the structure. (An escape-depth extra was
   * tried in this slot first and swapped out pre-release: on
   * uniform-contraction systems the escape level is pinned by the hit
   * epsilon, not local structure, and it rendered one flat hue.) sStar is
   * the slab hit's own place along the query segment: the level winner's
   * closest-approach parameter, overwritten per level so the DEEPEST
   * resolved level — the contracted neighborhood the accepted hit actually
   * sits in — reports; inverse maps preserve the segment parameterization
   * (see segmentS), so it reads directly on the original |w - uW0| <=
   * uSliceHalfW span, and main()'s radius color lifts through w0 + sStar *
   * uSliceHalfW. Always 0 at uSliceHalfW = 0. It follows the per-level
   * best candidate and stops when every chain has escaped. Called ONCE per
   * hit; the march itself uses the plain overload.
   *
   * The slab query rides here identically — same extent prologue, same
   * vec4 per chain, candidate and eviction slot, same segmentRadius at
   * every ball certificate — because lockstep with the plain overload IS
   * the contract; only the extras above are extra. Of those, rings
   * inherits the segment radius (it reads c1R, which is one), while sheets
   * keeps reading the chain centre's y: shading, not distance. The sector
   * sweep rides the same way, and c1Map stays the BASE map index j
   * whichever sector the winning candidate came from — every kaleidoscope
   * copy of a map colors as that map, exactly chaos-game-4d's
   * transformIndices discipline.
   */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets,
    out float sStar
  ) {
    vec4 q = uInvRotor * vec4(p, uW0);
    // The slab query's half-extent, exactly as the plain overload's
    // prologue derives it — see that body's doc comment.
    bool segment = uSliceHalfW > 0.0;
    vec4 ext = segment ? uInvRotor[3] * uSliceHalfW : vec4(0.0);
    q = uFinalInvM * q + uFinalInvT;
    // The lens carries the extent by its LINEAR part alone — uFinalInvT
    // slides the segment's centre and leaves its extent untouched.
    if (segment) {
      ext = uFinalInvM * ext;
    }
#if SURFACE_PATTERN
#if SURFACE_SCHEDULE
    patternScheduleCenter4 = q;
    patternScheduleExtent4 = ext;
#endif
#endif
    float startR = segmentRadius(q, ext);
    float sphereBound = startR - uBoundingRadius;
    float best = 1e30;
    vec4 aQ = q;
    vec4 aExt = ext;
    float aScale = 1.0;
    float aR = startR;
    bool aLive = true;
    vec4 bQ = vec4(0.0);
    vec4 bExt = vec4(0.0);
    float bScale = 1.0;
    float bR = 0.0;
    bool bLive = false;
    // Validity chains: they hold the level's rank-3/4 candidates ONLY
    // while their points are in-sphere, and carry no R field — unlike A/B
    // they never fold a terminal (see past the loop), and expansion
    // re-derives every child radius, so the selection radius is dead
    // weight once occupancy is decided.
    vec4 v1Q = vec4(0.0);
    vec4 v1Ext = vec4(0.0);
    float v1Scale = 1.0;
    bool v1Live = false;
    vec4 v2Q = vec4(0.0);
    vec4 v2Ext = vec4(0.0);
    float v2Scale = 1.0;
    bool v2Live = false;
    int aState = -1;
    int bState = -1;
    int v1State = -1;
    int v2State = -1;
    firstChoice = 0;
    trap = 0.0;
    rings = 1.0;
    sheets = 1.0;
    sStar = 0.0;
    float trapAcc = 0.0;
    float trapNorm = 0.0;
    float trapW = 1.0;
#if SURFACE_CONDENSATION
    bool bandEnded = false;
    float rootD = 1e30;
    int rootS = 0;
#endif
    for (int depth = 0; depth < uMaxDepth; depth++) {
      if (!aLive && !bLive && !v1Live && !v2Live) {
        break;
      }
#if SURFACE_SCHEDULE
      vec2 childBound = surface4LevelBound(depth + 1);
      int mapBegin = surface4LevelMapBegin(depth);
      int mapEnd = surface4LevelMapEnd(depth);
      int symOrder = surface4LevelSymOrder(depth);
#endif
#if SURFACE_CONDENSATION
      if (aLive) condensationFoldHit4(aQ, aScale, depth,
#if SURFACE_CHAOS
        aState,
#endif
        best, rootD, rootS);
      if (bLive) condensationFoldHit4(bQ, bScale, depth,
#if SURFACE_CHAOS
        bState,
#endif
        best, rootD, rootS);
      if (v1Live) condensationFoldHit4(v1Q, v1Scale, depth,
#if SURFACE_CHAOS
        v1State,
#endif
        best, rootD, rootS);
      if (v2Live) condensationFoldHit4(v2Q, v2Scale, depth,
#if SURFACE_CHAOS
        v2State,
#endif
        best, rootD, rootS);
      bool futureCondensation = condensationFutureAfterChild4(depth, uMapCount);
      bool lastLevel = uMapCount > 0 && !futureCondensation;
#endif
      float c1Key = 1e30;
      vec4 c1Q = vec4(0.0);
      vec4 c1Ext = vec4(0.0);
      float c1Scale = 1.0;
      float c1R = 0.0;
      float c1Cert = 0.0;
      int c1Map = 0;
      int c1State = -1;
      float c2Key = 1e30;
      vec4 c2Q = vec4(0.0);
      vec4 c2Ext = vec4(0.0);
      float c2Scale = 1.0;
      float c2R = 0.0;
      float c2Cert = 0.0;
      int c2State = -1;
      // Ranks 3/4, tracked the same way: a second insert-shift ladder fed
      // by everything the top-2 ladder evicts, so the pair holds exactly
      // the level's third- and fourth-smallest keys.
      float c3Key = 1e30;
      vec4 c3Q = vec4(0.0);
      vec4 c3Ext = vec4(0.0);
      float c3Scale = 1.0;
      float c3R = 0.0;
      float c3Cert = 0.0;
      int c3State = -1;
      float c4Key = 1e30;
      vec4 c4Q = vec4(0.0);
      vec4 c4Ext = vec4(0.0);
      float c4Scale = 1.0;
      float c4R = 0.0;
      float c4Cert = 0.0;
      int c4State = -1;
      for (int c = 0; c < 4; c++) {
        vec4 pQ = vec4(0.0);
        vec4 pExt = vec4(0.0);
        float pScale = 1.0;
        int pState = -1;
        if (c == 0) {
          if (!aLive) {
            continue;
          }
          pQ = aQ;
          pExt = aExt;
          pScale = aScale;
#if SURFACE_CHAOS
          pState = aState;
#endif
        } else if (c == 1) {
          if (!bLive) {
            continue;
          }
          pQ = bQ;
          pExt = bExt;
          pScale = bScale;
#if SURFACE_CHAOS
          pState = bState;
#endif
        } else if (c == 2) {
          if (!v1Live) {
            continue;
          }
          pQ = v1Q;
          pExt = v1Ext;
          pScale = v1Scale;
#if SURFACE_CHAOS
          pState = v1State;
#endif
        } else {
          if (!v2Live) {
            continue;
          }
          pQ = v2Q;
          pExt = v2Ext;
          pScale = v2Scale;
#if SURFACE_CHAOS
          pState = v2State;
#endif
        }
        // Sector sweep, the 3D tracer's shape one dimension up: the chain
        // point — and, under a slab query, its half-extent, since the
        // backward step is an isometry taking segments to segments — turns
        // one step per kaleidoscope sector, and every BASE map is applied
        // to it there, so the candidates and their SECTOR-MAJOR
        // enumeration order (k*n + i, exactly chaos-game-4d's expansion
        // slots) are the ones the expansion would have produced. The
        // ladders below therefore break ties the same way, and the beam,
        // the validity slots and the exits see an unchanged stream. See
        // the oracle module's SYMMETRY section for why a single wedge FOLD
        // would not be sound here.
        vec4 sQ = pQ;
        vec4 sExt = pExt;
#if SURFACE_SCHEDULE
        for (int k = 0; k < symOrder; k++) {
#else
        for (int k = 0; k < uSymOrder; k++) {
#endif
          if (k > 0) {
            sQ = stepSector4(sQ);
            if (segment) {
              sExt = uSymStepBack * sExt;
            }
          }
#if SURFACE_SCHEDULE
          for (int j = mapBegin; j < mapEnd; j++) {
#else
          for (int j = 0; j < uMapCount; j++) {
#endif
#if SURFACE_HIDDEN
            if (surfaceRootHides4(j, depth)) continue;
#endif
            int childState = -1;
#if SURFACE_CHAOS
            childState = surfaceChaosChildState4(depth, j);
            if (!surfaceChaosAllows4(pState, childState)) continue;
#endif
            // Un-post stage, then the base inverse.
            vec4 img =
              uInvM[j] * (uInvPostM[j] * sQ + uInvPostT[j]) + uInvT[j];
            vec4 imgExt =
              segment ? uInvM[j] * uInvPostM[j] * sExt : vec4(0.0);
            float r = segmentRadius(img - stateBoundCenter4(childState), imgExt);
#if SURFACE_SCHEDULE
            float key = pScale * (r - childBound.x);
#else
            float key = pScale * (r - stateBoundRadius4(childState));
#endif
            float childScale = pScale * uMapColorSigma[j].w;
#if SURFACE_CONDENSATION
            condensationFoldHit4(
              img,
              childScale,
              depth + 1,
#if SURFACE_CHAOS
              childState,
#endif
              best,
              rootD, rootS
            );
#endif
#if SURFACE_SCHEDULE
            float cert = childScale * (r - childBound.x);
#else
            float cert = childScale * (r - stateBoundRadius4(childState));
#endif
#if SURFACE_CONDENSATION
            if (lastLevel) cert = 1e30;
#endif
            // Exactly one tuple leaves the top-2 ladder per candidate — the
            // displaced runner-up, or the candidate itself. It spills into
            // the rank-3/4 ladder or folds below; empty-slot sentinels flow
            // through both harmlessly (key 1e30 never inserts, r = 0 never
            // folds).
            float eKey = key;
            vec4 eQ = img;
            vec4 eExt = imgExt;
            float eScale = childScale;
            float eR = r;
            float eCert = cert;
            // eState UNCONDITIONAL (the 3D twin's 2026-09-27 layer-two
            // fix): the plain build reads it through the chaos-guarded
            // helpers, which fall back to the union ball.
            int eState = childState;
            if (key < c1Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = c1Key;
              c2Q = c1Q;
              c2Ext = c1Ext;
              c2Scale = c1Scale;
              c2R = c1R;
              c2Cert = c1Cert;
#if SURFACE_CHAOS
              c2State = c1State;
#endif
              c1Key = key;
              c1Q = img;
              c1Ext = imgExt;
              c1Scale = childScale;
              c1R = r;
              c1Cert = cert;
              c1Map = j;
#if SURFACE_CHAOS
              c1State = childState;
#endif
            } else if (key < c2Key) {
              eKey = c2Key;
              eQ = c2Q;
              eExt = c2Ext;
              eScale = c2Scale;
              eR = c2R;
              eCert = c2Cert;
#if SURFACE_CHAOS
              eState = c2State;
#endif
              c2Key = key;
              c2Q = img;
              c2Ext = imgExt;
              c2Scale = childScale;
              c2R = r;
              c2Cert = cert;
#if SURFACE_CHAOS
              c2State = childState;
#endif
            }
            // Spill into the rank-3/4 ladder (unconditional at width 4);
            // what THAT evicts (or the spilled tuple itself, when it beats
            // neither slot) falls through to the fold below.
            if (eKey < c3Key) {
#if SURFACE_CONDENSATION
              // Keep the sentinel/occupancy key paired with the evicted
              // tuple; see the value body's identical ladder above.
              float tKey = c4Key;
#else
              // The evicted key is dead past this point — only the folded
              // fields (point, extent, scale, radius, certificate) survive;
              // width 4 is hardcoded here, so there is no tKey — and the
              // oracle's width-3/4 'extra' conditionals collapse with it (its
              // ternary here always takes the c4 arm).
#endif
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = c3Key;
              c4Q = c3Q;
              c4Ext = c3Ext;
              c4Scale = c3Scale;
              c4R = c3R;
              c4Cert = c3Cert;
#if SURFACE_CHAOS
              c4State = c3State;
#endif
              c3Key = eKey;
              c3Q = eQ;
              c3Ext = eExt;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
#if SURFACE_CHAOS
              c3State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eExt = tExt;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            } else if (eKey < c4Key) {
#if SURFACE_CONDENSATION
              float tKey = c4Key;
#endif
              vec4 tQ = c4Q;
              vec4 tExt = c4Ext;
              float tScale = c4Scale;
              float tR = c4R;
              float tCert = c4Cert;
#if SURFACE_CHAOS
              int tState = c4State;
#endif
              c4Key = eKey;
              c4Q = eQ;
              c4Ext = eExt;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
#if SURFACE_CHAOS
              c4State = eState;
#endif
#if SURFACE_CONDENSATION
              eKey = tKey;
#endif
              eQ = tQ;
              eExt = tExt;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
#if SURFACE_CHAOS
              eState = tState;
#endif
            }
            // The tuple leaving the beam frontier: escaped candidates fold
            // their REFINED certificate (one extra Hutchinson level closes
            // the barely-escaped-sibling ghost) — skipped whole when its
            // plain certificate cannot beat the running min anyway (the
            // oracle's laziness guard, bit-exact); an in-sphere tuple
            // carries no positive certificate — it can only get here past
            // FOUR smaller keys, the (shrunken) residual drop the validity
            // slots left.
#if SURFACE_SCHEDULE
            if (eR > childBound.x && eCert < best) {
#else
            if (eR > stateBoundRadius4(eState) && eCert < best) {
#endif
              best = min(
                best,
                refinedCert4(eQ, eExt, eR, eScale, depth + 1, eState)
              );
#if SURFACE_CONDENSATION
#if SURFACE_SCHEDULE
            } else if (eKey < 1e29 && futureCondensation && eR <= childBound.x &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              // One level short of the band's opening the stamp expansion
              // folds the first enabled stamps' real terms instead of the
              // invariant-ball terminal; deeper pre-band levels keep the
              // ball terminal.
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
              } else {
                best = min(best, eScale * (eR - childBound.x));
              }
#else
            } else if (eKey < 1e29 && futureCondensation && eR <= stateBoundRadius4(eState) &&
                       !condensationBandOpenAtNextDepth4(depth)) {
              if (condensationBandOpenAtNextDepth4(depth + 1)) {
                condensationExpandStamps4(eQ, eScale, eState, depth, best);
              } else {
                best = min(best, eScale * (eR - stateBoundRadius4(eState)));
              }
#endif
#endif
            }
          }
        }
      }
#if SURFACE_SCHEDULE
      if (depth == uScheduleDepth) {
#else
      if (depth == 0) {
#endif
        firstChoice = c1Map;
      }
#if SURFACE_SCHEDULE
#if SURFACE_PATTERN
      if (depth + 1 == uScheduleDepth) {
        patternScheduleCenter4 = c1Q;
        patternScheduleExtent4 = c1Ext;
      }
#endif
      if (depth >= uScheduleDepth) {
        trapAcc += trapW * uMapTrap[c1Map].x;
        trapNorm += trapW;
        trapW *= uColorSpeed;
      }
      rings = min(rings, c1R / childBound.x);
#else
      trapAcc += trapW * uMapTrap[c1Map].x;
      trapNorm += trapW;
      trapW *= uColorSpeed;
      rings = min(rings, c1R / uBoundingRadius);
#endif
      // Under a slab query rings rides the SEGMENT radius, since c1R is
      // one; sheets keeps reading the segment's CENTRE y by design — a
      // shading extra, not part of the distance contract, and a coordinate
      // is what the plane trap wants.
#if SURFACE_SCHEDULE
      sheets = min(sheets, abs(c1Q.y) / childBound.x);
#else
      sheets = min(sheets, abs(c1Q.y) / uBoundingRadius);
#endif
      // Overwritten, not min-tracked: the deepest level's winner is the
      // honest place along the slab segment (see the doc above).
      sStar = segmentS(c1Q, c1Ext);
      aLive = false;
      bLive = false;
      v1Live = false;
      v2Live = false;
      if (c1Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c1R > childBound.y) {
#else
        if (c1R > 2.0 * stateBoundRadius4(c1State)) {
#endif
          best = min(best, c1Cert);
        } else {
          aQ = c1Q;
          aExt = c1Ext;
          aScale = c1Scale;
          aR = c1R;
#if SURFACE_CHAOS
          aState = c1State;
#endif
          aLive = true;
        }
      }
      if (c2Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c2R > childBound.y) {
#else
        if (c2R > 2.0 * stateBoundRadius4(c2State)) {
#endif
          best = min(best, c2Cert);
        } else {
          bQ = c2Q;
          bExt = c2Ext;
          bScale = c2Scale;
          bR = c2R;
#if SURFACE_CHAOS
          bState = c2State;
#endif
          bLive = true;
        }
      }
      if (c3Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c3R > childBound.x) {
#else
        if (c3R > stateBoundRadius4(c3State)) {
#endif
          if (c3Cert < best) {
            best = min(
              best,
              refinedCert4(c3Q, c3Ext, c3R, c3Scale, depth + 1, c3State)
            );
          }
        } else {
          v1Q = c3Q;
          v1Ext = c3Ext;
          v1Scale = c3Scale;
#if SURFACE_CHAOS
          v1State = c3State;
#endif
          v1Live = true;
        }
      }
      if (c4Key < 1e29) {
#if SURFACE_SCHEDULE
        if (c4R > childBound.x) {
#else
        if (c4R > stateBoundRadius4(c4State)) {
#endif
          if (c4Cert < best) {
            best = min(
              best,
              refinedCert4(c4Q, c4Ext, c4R, c4Scale, depth + 1, c4State)
            );
          }
        } else {
          v2Q = c4Q;
          v2Ext = c4Ext;
          v2Scale = c4Scale;
#if SURFACE_CHAOS
          v2State = c4State;
#endif
          v2Live = true;
        }
      }
#if SURFACE_CONDENSATION
      if (lastLevel) {
        bandEnded = true;
        break;
      }
#endif
    }
#if SURFACE_CONDENSATION
    if (aLive) condensationFoldHit4(aQ, aScale, uMaxDepth,
#if SURFACE_CHAOS
      aState,
#endif
      best, rootD, rootS);
    if (bLive) condensationFoldHit4(bQ, bScale, uMaxDepth,
#if SURFACE_CHAOS
      bState,
#endif
      best, rootD, rootS);
    if (v1Live) condensationFoldHit4(v1Q, v1Scale, uMaxDepth,
#if SURFACE_CHAOS
      v1State,
#endif
      best, rootD, rootS);
    if (v2Live) condensationFoldHit4(v2Q, v2Scale, uMaxDepth,
#if SURFACE_CHAOS
      v2State,
#endif
      best, rootD, rootS);
#endif
#if SURFACE_CONDENSATION
    if (aLive && !bandEnded) {
#else
    if (aLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, aScale * (aR - terminalBound.x));
#else
      best = min(best, aScale * (aR - stateBoundRadius4(aState)));
#endif
    }
#if SURFACE_CONDENSATION
    if (bLive && !bandEnded) {
#else
    if (bLive) {
#endif
#if SURFACE_SCHEDULE
      vec2 terminalBound = surface4LevelBound(uMaxDepth);
      best = min(best, bScale * (bR - terminalBound.x));
#else
      best = min(best, bScale * (bR - stateBoundRadius4(bState)));
#endif
    }
    // Validity chains fold NO cap terminal — deliberately asymmetric with
    // A/B. In-sphere means inside the bounding SPHERE, not near the
    // attractor, so a validity chain's cap terminal is a vacuous negative
    // bound that can only ever pull the estimate toward a fabricated hit
    // (the membrane direction the validity-slot record calls the visually
    // harmful one), never fix a real one — the piece it tracks sits within
    // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
    // cap is not clamped. Measured (the beam harness, all systems, both
    // estimators, widths 3/4): folding them changes NOTHING — whenever a
    // validity chain survives to the cap, chain A holds an equal-or-deeper
    // branch whose terminal already dominates — so the fold is omitted on
    // principle, not cost. (The disclosed repro3 void-false-hit uptick, 0
    // -> 2/435 refined at width 4, comes from A's OWN terminal on wanderer
    // branches the validity slots keep alive in-sphere to the depth cap —
    // and in-sphere is not near-attractor, so the KIFS last-value bound is
    // vacuous for them at ANY cap size: re-measured unchanged after the
    // descent-depth ceiling rose from 48 to 128.) Normalize the top-down
    // blend. Every call that can reach a hit runs depth 0 (uMapCount >= 1,
    // chains start live), so trapNorm >= 1; the guard just keeps a
    // zero-map placeholder call from dividing by zero.
    trap = trapNorm > 0.0 ? trapAcc / trapNorm : 0.0;
#if SURFACE_CONDENSATION
    // A-rooted attribution: the emitter's own shade only where the root
    // C0 surface is the nearest term of the whole descent.
    if (rootD <= best) firstChoice = rootS;
    // A finite emitter union has no recursive palette choices.
    if (uMapCount == 0) trap = uMapTrap[firstChoice].x;
#endif
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    float d = max(best, sphereBound);
    return d * uFinalSigmaMin;
  }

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
