/**
 * The Mandelbulb arm's GLSL: the forward triplex-power loop, which
 * replaces the descent bodies wholesale.
 */
import { SHAPE_TRAP_NO_CROSSING } from "../fractal/shape-trap";

export const SURFACE_BULB_ARM_GLSL = /* glsl */ `\
  /** Mandelbulb render: the FORWARD affine (M, t) of the single
   * triplex-power map and (sigma_max(M), bailout, twistFlag, unused).
   * Declared INSIDE the arm, unlike the escape variant's uEsc* trio: the
   * other variants would pay these EMITTED bytes (uniforms are live
   * tokens; they survive the strip) for uniforms they can never read. t is the PRE-power
   * offset, a live deformation knob with the textbook Mandelbulb at t =
   * 0; the per-iteration offset is derived from the query point (the
   * Mandelbrot form). The BAILOUT rides .y because it is the ORBIT's
   * ball, which — unlike the escape mode's — is NOT uBoundingRadius:
   * that stays the query-space marching ball. The twist's flag rides .z,
   * a lane packed 0 when absent (the flag-lane lesson's own rule); the
   * twist's composed pair rides the two uniforms beside, the WGSL bulb
   * core's final-transform ballast one render mode over. */
  uniform mat3 uBulbM;
  uniform vec3 uBulbT;
  uniform vec4 uBulbParams;
  /** The chain twist's composed step affine (bulb-de.ts's CHAIN TWIST
   * paragraph): the step matrix m' = M·R and the constant c0 = M·twistB +
   * t, so the twisted orbit is the shipped loop with the step's matrix
   * and offset swapped. */
  uniform mat3 uBulbTwistM;
  uniform vec3 uBulbTwistC;
  bool uBulbTwistFlag() {
    return uBulbParams.z != 0.0;
  }

#if SURFACE_SHAPE_TRAP
  /** The shape trap's live quantities — the SURFACE_ESCAPE arm's trio
   * character for character (the two forward arms are ALTERNATIVES, so
   * neither can see a definition emitted inside the other; the test that
   * diffs the two arms' bodies keeps the copies honest). */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
//__SURFACE_TRAP_SDF__
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
  /** escape-de.ts's shapeTrapValue: min mode clamps the closest weighted
   * approach; threshold mode sweeps the first crossing over
   * [0, threshold] and reads 1.0 when nothing crossed (the resolver
   * floors the threshold, so the division is total). */
  float trapValue(float best, float cross) {
    if (uTrapParams.x < 0.5) {
      return clamp(best, 0.0, 1.0);
    }
    if (cross <= ${SHAPE_TRAP_NO_CROSSING}) {
      return 1.0;
    }
    return clamp(cross / uTrapParams.y, 0.0, 1.0);
  }

#endif
  /** variations.ts's triplexPow8 — the White/Nylander 8th power in its
   * trig-free form: Chebyshev T8/U7 for the polar angle, three complex
   * squarings (de Moivre) for the azimuth, no transcendentals at all. The
   * power is BAKED IN: triplex multiplication is not associative, so p^8
   * is not ((p^2)^2)^2 (they disagree on 48.8% of queries) and every
   * power needs its own closed form — see bulb-de.ts's BULB_POWER doc.
   * r2 is passed in because every caller already has it. */
  vec3 bulbPow8(vec3 y, float r2) {
    float a = y.x * y.x + y.y * y.y;
    float z2 = y.z * y.z;
    float r4 = r2 * r2;
    float vz = 128.0 * z2 * z2 * z2 * z2 - 256.0 * z2 * z2 * z2 * r2 +
      160.0 * z2 * z2 * r4 - 32.0 * z2 * r4 * r2 + r4 * r4;
    float s = 128.0 * z2 * z2 * z2 * y.z - 192.0 * z2 * z2 * y.z * r2 +
      80.0 * z2 * y.z * r4 - 8.0 * y.z * r4 * r2;
    float rho = sqrt(a);
    float inv = rho > 0.0 ? 1.0 / rho : 0.0;
    float u1 = y.x * inv;
    float v1 = y.y * inv;
    float u2 = u1 * u1 - v1 * v1;
    float v2 = 2.0 * u1 * v1;
    float u4 = u2 * u2 - v2 * v2;
    float v4 = 2.0 * u2 * v2;
    float u8 = u4 * u4 - v4 * v4;
    float v8 = 2.0 * u4 * v4;
    return vec3(rho * s * u8, rho * s * v8, vz);
  }

  /**
   * Mandelbulb DE, mirroring bulb-de.ts's estimateBulbDistance: iterate
   * the single triplex-power map FORWARD from y_0 = M p + t with a scalar
   * running derivative, and read the Boettcher log estimate 0.5 * |y| *
   * ln|y| / dr off |y| — the PRE-power vector, never the post-power one
   * (the oracle's WHICH VECTOR THE ESTIMATE READS paragraph; mixing the
   * two silently renders a different object). This variant REPLACES the
   * inverse-descent bodies wholesale, exactly as SURFACE_ESCAPE does, and
   * is cheaper than that one: uMaxDepth (16 full, preview-clamped)
   * branchless iterations per evaluation, no frontier, no branches.
   * cutoff is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    // y_0 = M p + t — the point the power is applied to, and the
    // Mandelbrot form's per-iteration offset in y space. Under a twist
    // this stays the SEED; the per-step affine below swaps.
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine: (M, y_0) untwisted;
    // (m' = M·R, m'·p + c0) twisted — the flag packed 0 when absent, so
    // the branchless line below is the shipped orbit byte for byte.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    // dr bounds |d y_n / d p|, so it starts at |M| rather than 1.
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        break;
      }
      // 8*r^7 is the triplex power's radial/polar stretch, then M's
      // operator norm, then the offset's own derivative — the last term
      // also FLOORS dr at sigma, which is load-bearing wherever |y| < 1
      // (most of the interior: 8*r^7 SHRINKS there, and an unfloored dr
      // would return a distance vastly larger than the query's own
      // radius).
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
    }
    // ln|y| goes NEGATIVE below |y| = 1, which a converging orbit reaches,
    // and a negative estimate would march the tracer BACKWARDS. Returning
    // 0 there is the inside signal and is safe in the direction a sphere
    // tracer needs.
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the escape family's
   * extras — trap is the CONTINUOUS escape count, rings/sheets the
   * orbit's closest radial / y-plane approaches, normalized by the
   * ORBIT's own ball (the bailout) rather than the query-space marching
   * radius. firstChoice is always 0 (one map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
#if SURFACE_SHAPE_TRAP
    out float sheets,
    out float shapeTrap
#else
    out float sheets
#endif
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float sigma = uBulbParams.x;
    float bail = uBulbParams.y;
    vec3 c = uBulbM * p + uBulbT;
    // The CHAIN TWIST's per-step affine, the value body's branch term for
    // term — the hit-info colors what the value body's geometry drew.
    mat3 stepM = uBulbTwistFlag() ? uBulbTwistM : uBulbM;
    vec3 stepC = uBulbTwistFlag() ? uBulbTwistM * p + uBulbTwistC : c;
    vec3 y = c;
    float dr = sigma;
    float r2 = dot(y, y);
    float r = sqrt(r2);
    int escapedAt = uMaxDepth;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#endif
    for (int i = 0; i < uMaxDepth; i++) {
      if (r > bail) {
        escapedAt = i;
        break;
      }
      dr = 8.0 * (r2 * r2 * r2 * r) * sigma * dr + sigma;
      vec3 v = bulbPow8(y, r2);
      y = stepM * v + stepC;
      r2 = dot(y, y);
      r = sqrt(r2);
      rings = min(rings, r / bail);
      sheets = min(sheets, abs(y.y) / bail);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
      float tCand = trapCandidate(y, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
    }
    // The CONTINUOUS escape count, the escape arm's escFrac one map
    // family over — and NOT its formula. There the orbit leaves the
    // bailout ball by a roughly constant FACTOR per step, so how far past
    // the radius it landed is log(r/R)/log(growth); here the radius is
    // raised to the POWER n each step (r -> r^n up to the affine part),
    // so iterating once more takes log r to n*log r and the fraction is
    // the classic smooth iteration count log(log r / log R)/log n — 0
    // when the orbit lands exactly on the ball, 1 when it lands where one
    // more step from the ball would have put it. Guarded on having
    // escaped at all (a bounded orbit has r <= bail, whose log-ratio is
    // below 1 and whose log would flip the sign) and on a bailout above 1
    // (BULB_BAILOUT_FLOOR is 4, so log(bail) is comfortably positive).
    float escFrac = 0.0;
    if (escapedAt < uMaxDepth && bail > 1.0) {
      escFrac = clamp(log(log(r) / log(bail)) / log(8.0), 0.0, 1.0);
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
    return r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr;
  }`;
