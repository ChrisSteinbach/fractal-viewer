/**
 * What every 4D variant declares first: the march budgets and the per-map
 * block, the scene-wide uniforms and the per-frame sampling inputs.
 */
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import { SURFACE4_MAX_SCHEDULE_DEPTH } from "./surface-material-limits";

export const SURFACE4_MAP_UNIFORMS_GLSL = /* glsl */ `\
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
#endif`;

export const SURFACE4_SCENE_UNIFORMS_GLSL = /* glsl */ `\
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
  }`;

export const SURFACE4_FRAME_UNIFORMS_GLSL = /* glsl */ `\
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
`;
