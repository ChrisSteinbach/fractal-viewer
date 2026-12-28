/**
 * GLSL every 4D descent body shares: the slab query's segment radius and
 * parameter, and the kaleidoscope's sector step.
 */

export const SURFACE4_SLAB_HELPERS_GLSL = /* glsl */ `\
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
  }`;

export const SURFACE4_SECTOR_STEP_GLSL = /* glsl */ `\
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
  }`;
