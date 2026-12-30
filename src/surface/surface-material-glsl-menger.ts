/**
 * The Menger carve arm's GLSL, which replaces the descent bodies
 * wholesale.
 */

export const SURFACE_MENGER_ARM_GLSL = /* glsl */ `\
  /** Menger carve render: the construction's own twist — one mat3, one
   * offset, the (levels, twistFlag, unused, unused) word. Declared INSIDE
   * the arm, the SURFACE_BULB precedent: the other variants would pay
   * these EMITTED bytes (uniforms are live tokens; they survive the
   * strip) for uniforms they can never read. The twist is the
   * CONSTRUCTION — the rows always pack, and the flag reads 0 exactly
   * when the resolved twist is trivial (the classic sponge): the lane the
   * packer leaves zero, the flag-lane lesson's own rule, and the body's
   * skip branch, since applying the identity matrix is value-exact to
   * skipping it. */
  uniform mat3 uMenM;
  uniform vec3 uMenB;
  uniform vec4 uMenParams;
  bool uMenTwistFlag() {
    return uMenParams.y != 0.0;
  }

  /** GLSL mod(x, 2): x - 2*floor(x/2) — the sawtooth cell fold's
   * coordinate, duplicated from menger-de.ts under the twin-file
   * convention (the estimator is the text the mirrors are written
   * against). */
  float mengerSawtooth(float x) {
    return x - 2.0 * floor(x / 2.0);
  }

  /** sdBox(p, 1) — the construction's own box, read UNTWISTED: the twist
   * applies between levels, exactly as KentaYoshii/Raymarcher's loop
   * does (menger-de.ts's THE ESTIMATE paragraph). */
  float mengerBoxDistance(vec3 p) {
    vec3 q3 = abs(p) - vec3(1.0);
    vec3 m = max(q3, vec3(0.0));
    return length(m) + min(max(q3.x, max(q3.y, q3.z)), 0.0);
  }

  /**
   * Menger DE, mirroring menger-de.ts's estimateMengerDistance: the box,
   * then per level q <- R q + b (the twist, an isometry of R3 — which is
   * what makes the running max a true lower bound at every twist), the
   * sawtooth cell fold, s *= 3, the middle-third indicators, and
   * (median(r) - 1)/s — the level's carve. uMaxDepth (the level budget,
   * preview-clamped) iterations per evaluation, no frontier, no orbit,
   * no bailout — the carve chain is bounded work by construction. cutoff
   * is accepted for signature parity and ignored: the loop is
   * fixed-cost, so the full value is always returned, trivially
   * satisfying the cutoff contract.
   */
  float surfaceDE(vec3 p, float cutoff) {
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
      }
    }
    return d;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the carve family's
   * extras — trap is the WINNING level's fraction (mengerTrap, normalized
   * by the FULL level count in uMenParams.x, not the clamped uMaxDepth),
   * rings/sheets the twisted orbit's closest radial / y-plane approaches,
   * normalized by the box ball. firstChoice is always 0 (the carve
   * chooses no map). */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    firstChoice = 0;
    rings = 1.0;
    sheets = 1.0;
    float d = mengerBoxDistance(p);
    vec3 q = p;
    float s = 1.0;
    int level = 0;
    for (int i = 0; i < uMaxDepth; i++) {
      if (uMenTwistFlag()) {
        q = uMenM * q + uMenB;
      }
      rings = min(rings, length(q) / uBoundingRadius);
      sheets = min(sheets, abs(q.y) / uBoundingRadius);
      vec3 a = vec3(
        mengerSawtooth(q.x * s),
        mengerSawtooth(q.y * s),
        mengerSawtooth(q.z * s)
      ) - 1.0;
      s *= 3.0;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float c =
        (min(max(r.x, r.y), min(max(r.y, r.z), max(r.z, r.x))) - 1.0) / s;
      if (c > d) {
        d = c;
        level = i;
      }
    }
    trap = uMenParams.x > 1.5
      ? clamp(float(level) / (uMenParams.x - 1.0), 0.0, 1.0)
      : 0.0;
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
    return d;
  }`;
