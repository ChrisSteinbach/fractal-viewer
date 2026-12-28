/**
 * The escape-time arm's GLSL: the forward orbit over the whole formula
 * chain, which replaces the descent bodies wholesale.
 */
import { SHAPE_MARCH_SAFETY } from "../fractal/shapes";
import { SHAPE_TRAP_NO_CROSSING } from "../fractal/shape-trap";

export const SURFACE_ESCAPE_ARM_GLSL = /* glsl */ `\
  /** Escape-time render, a LIST: the FORWARD affine (M, t) of every CHAIN
   * LINK and its (kind, w, |w|·sigma_max(M), unused) quartet, uMapCount
   * slots live — the document's own transform list IS the formula
   * sequence (escape-de.ts's THE TRANSFORM LIST IS THE SEQUENCE).
   * Declared INSIDE the arm, the SURFACE_BULB precedent: an array per
   * link is the one uniform block the descent variants would pay real
   * EMITTED bytes for (uniforms are live tokens; they survive the strip)
   * and could never read. t is the PRE-fold offset; the per-iteration offset is the
   * query point (the Mandelbrot form). kind is escape-de.ts's
   * EscapeLinkKind — the three folds, plus the two POWER maps at 4 and 5.
   * BOTH TAILS ARE STILL UNUSED (uEscParams[i].w and uEscRadii[i].w): the
   * one flag this wire has gained since rides uEscLogForm below instead,
   * because it is one number per CHAIN and not
   * one per link. */
  uniform mat3 uEscM[MAX_MAPS];
  uniform vec3 uEscT[MAX_MAPS];
  uniform vec4 uEscParams[MAX_MAPS];
  /** Each LINK's own fold lengths, SQUARED for the sphere pair:
   * (minRadius^2, fixedRadius^2, boxLimit, unused), which is the form
   * EscapeLink keeps and the form fR2/clamp(r2, mR2, fR2) wants. A chain
   * may hold a different apparatus per link, so this is per-slot like the
   * three above and not a single uniform. */
  uniform vec4 uEscRadii[MAX_MAPS];
  /** Read the terminal radius through the Boettcher/Green's form 0.5*r*ln
   * r / dr (1) or the fold family's linear r / dr (0) —
   * EscapeDE.logEstimate, which is true exactly when some link is a POWER
   * map. A chain-level flag and not a per-link one: the estimate is read
   * once, after the orbit, and making it depend on WHICH link happened to
   * terminate would put a 1.4x step across every boundary between the two
   * (the multiplier 0.5*ln r is continuous in r; a per-link switch would
   * not be). This is the flag the block above once reserved a params tail
   * for — a scalar instead, since a per-link slot is the wrong shape for
   * one number per chain (the WGSL kernel, whose params block has no
   * scalars to spare, does
   * ride that tail). */
  uniform int uEscLogForm;

  /** The CHAIN TWIST's pre-composed isometry — twist.ts's block, the
   * shared vocabulary the twisted Menger family reads — as the orbit
   * applies it: v <- R(f(v) + q + off) at EVERY link (escape-de.ts's
   * CHAIN TWIST paragraph). uEscTwistM rows + uEscTwistB in q <- R q + b
   * form (b = R·off), uEscTwist the on-flag; the per-eval anchor
   * R·q + twistB is folded into the bodies at runtime from these (the
   * CPU hoists it once per query, and so do the bodies below). One set
   * per CHAIN — the twist is chain-level, like uEscLogForm — declared
   * INSIDE the arm so no other variant pays the bytes. Flag 0 runs the
   * untwisted line verbatim, and the uploader fills identity/zero rows
   * then, so the uniforms never carry an uninitialized word. */
  uniform int uEscTwist;
  uniform mat3 uEscTwistM;
  uniform vec3 uEscTwistB;

#if SURFACE_SHAPE_TRAP
  /** The shape trap's LIVE pose/mode quantities (escape-de.ts's
   * resolveShapeTrap fields; the shape GEOMETRY is baked below at
   * resolve time, the WGSL core's create-time decision). uTrapPose is
   * (position.xyz, invScale); uTrapParams is (mode, threshold, fade,
   * unused) — the same value set as the WGSL trapP lane in this arm's own
   * idiom. Declared INSIDE the arm, the uBulb* precedent: no other
   * variant pays these bytes. */
  uniform mat3 uTrapInvRot;
  uniform vec4 uTrapPose;
  uniform vec4 uTrapParams;
#if SURFACE_TRAP_GEOMETRY
  /** Inclusive zero-based post-link levels whose posed SDF joins the
   * escape set. Geometry is a resolved arm so color-only traps keep their
   * shipped source and arithmetic byte for byte. */
  uniform ivec2 uTrapGeometryLevels;
#endif
//__SURFACE_TRAP_SDF__
#if SURFACE_TRAP_GEOMETRY
  /** The one pose/SDF evaluation shared by geometry and color in the
   * hit-info orbit. The similarity's value factor is restored only at the
   * geometry use site by dividing through invScale. */
  float trapLocalSdf(vec3 pOrbit) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl);
  }
  float trapCandidateFromLocal(float localSdf, int stepIdx) {
    return localSdf * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#else
  /** escape-de.ts's shapeTrapCandidate in f32 — pose inverse WITHOUT the
   * value factor (distances in the shape's own local units), normalized
   * by the baked bounding radius so the channel is scale-relative, then
   * the fade-by-index weight. */
  float trapCandidate(vec3 pOrbit, int stepIdx) {
    vec3 tl = (uTrapInvRot * (pOrbit - uTrapPose.xyz)) * uTrapPose.w;
    return surfaceTrapSdf(tl) * __SURFACE_TRAP_INV_NORM__ *
      (1.0 + uTrapParams.z * float(stepIdx));
  }
#endif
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
  /** escape-de.ts's foldQueryIntoSector — the kaleidoscope as a
   * QUERY-SPACE wedge fold, applied ONCE before the orbit (never inside
   * it: the escape set of v <- F(v) + p inherits a rotation only when F
   * commutes with it, which no added rotation arranges). The fold is
   * DIHEDRAL, rotations AND mirrors, and that is forced rather than
   * chosen — the cyclic fold the chaos game uses JUMPS across sector
   * seams, and a discontinuous map has no Lipschitz bound at all, so the
   * estimate would certify empty balls straight through the seam. g is
   * 1-Lipschitz and an isometry per sector, so the orbit is seeded AND
   * offset by g(p), the rendered set is exactly g^-1(M), and neither the
   * marching ball nor dr's "+ 1" needs a new term (the oracle's module
   * doc carries the argument). uSymOrder <= 1 returns the point
   * untouched, which is what keeps an unsymmetrised document
   * bit-identical to the pre-kaleidoscope escape arm's. Plane codes are
   * surface-de.ts's SYM_PLANE_CODE (0 = yz, 1 = xz, 2 = xy), and the two
   * axes per plane are the oracle's own ia/ib. Landing exactly on a
   * sector boundary is consistent either way a round() breaks the tie
   * (the two roundings differ by a reflection the mirror then undoes), so
   * GLSL's implementation-defined
   * half-way rule costs nothing here. */
  vec3 foldQuerySector(vec3 p) {
    if (uSymOrder <= 1) {
      return p;
    }
    float a = uSymPlane == 0 ? p.y : p.x;
    float b = uSymPlane == 2 ? p.y : p.z;
    float sector = 6.283185307179586 / float(uSymOrder);
    // Rotate BACK by the nearest whole sector, then mirror across the
    // first axis: a composition of half-space reflections, hence the
    // reflection group's fundamental-domain retraction.
    float turn = round(atan(b, a) / sector) * sector;
    float c = cos(turn);
    float s = sin(turn);
    float fa = a * c + b * s;
    float fb = abs(b * c - a * s);
    if (uSymPlane == 0) {
      return vec3(p.x, fa, fb);
    }
    if (uSymPlane == 1) {
      return vec3(fa, p.y, fb);
    }
    return vec3(fa, fb, p.z);
  }

  /** The SURFACE_BULB arm's bulbPow8, duplicated CHARACTER FOR CHARACTER:
   * the two forward-orbit arms are ALTERNATIVES — each replaces the
   * descent bodies wholesale, so surfaceFragmentFor refuses the pair and
   * neither can see a definition emitted inside the other — and a chain
   * LINK of kind 4 needs this map. Both mirror variations.ts's
   * triplexPow8, which is the definition; the test that
   * diffs the two arms' bodies is what keeps this copy honest. */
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
   * Escape-time fold DE, CYCLING through the chain, mirroring
   * escape-de.ts's estimateEscapeDistance: iterate the chain's fold maps
   * FORWARD from the query with ONE shared scalar running derivative (the
   * Buddhi/Rrrola Mandelbox form), DE = |v| / dr. This variant REPLACES
   * the inverse-descent bodies wholesale — the whole #else arm below is
   * not compiled — and it is phone-cheap: ~30 branchless folds per link
   * per evaluation, no frontier, no branches. cutoff is accepted for
   * signature parity and ignored: the loop is fixed-cost, so the full
   * value is always returned, trivially satisfying the cutoff contract
   * (every return IS the cutoff-0 result).
   *
   * CYCLING, NOT CHAINING (the oracle's measured verdict):
   * Mandelbulber2's seq->GetSequence(i) — step i applies link i mod n,
   * with "+ q" and the bailout test after EACH link, never after all n
   * (chaining lets n folds compound between derivative floors and fattens
   * the set to 37.1% of the bailout ball at six links against cycling's
   * 0.2%, which is the "object WAS its own bounding sphere" defect the
   * Mandelbrot form fixed, returning). A PASS is one full cycle, so the
   * loop runs uMaxDepth * uMapCount single- link steps and uMaxDepth
   * keeps meaning "how many times is each link applied" at any chain
   * length — the preview tier's depth clamp included.
   */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
    // The CHAIN TWIST's per-eval anchor — R·q + b — hoisted out of the
    // loop so a step pays one mat-vec and one add, the CPU oracle's own
    // factoring (escape-de.ts's CHAIN TWIST paragraph). Flag 0 skips it.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    for (int i = 0; i < steps; i++) {
      // The ORBIT BAILOUT, not the marching ball: the set is defined by
      // the orbit staying inside ESCAPE_TIME_RADIUS, while
      // uBoundingRadius is the QUERY-space ball the tracer enters/exits
      // against — grown by the chain twist's offset length, so it cannot
      // double as this test (escape-de.ts's MARCHING BALL paragraph; the
      // WGSL core's value body reads the same lane).
      if (r > uEscapeRadius) {
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // CPU orbit's rule.
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The Mandelbrot form's offset — the QUERY POINT (folded before
      // the orbit), not the document's t (which stays the pre-fold offset
      // inside y above). The CHAIN TWIST wraps the whole sum —
      // v <- R(f(v) + q + off) — reading the twist's rows + offset with
      // the anchor hoisted above; the untwisted else is the original
      // line, verbatim.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      // EVERY LINK CONTRIBUTES ITS OWN FACTOR to the one shared dr, and
      // the "+ 1" — the per-link offset's own derivative — floors it once
      // per link rather than once per pass.
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
#if SURFACE_TRAP_GEOMETRY
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        float tLocal = trapLocalSdf(v);
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same loop, with the classic escape-time
   * extras — trap is the CONTINUOUS escape fraction (the canonical Mandelbox palette
   * coordinate), rings/sheets are the orbit's closest radial / y-plane
   * approaches, the same trap vocabulary the IFS variants feed the shared
   * color sources. firstChoice is always 0 (a forward orbit chooses no
   * map — a chain applies every link in turn). */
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
    vec3 q = foldQuerySector(p);
    vec3 v = q;
    float dr = 1.0;
    float r = length(v);
    int n = uMapCount;
    int steps = uMaxDepth * n;
    int li = 0;
    int escapedAt = steps;
    // The CHAIN TWIST's per-eval anchor — the value form's hoist.
    vec3 twistAnchor = uEscTwist != 0
      ? uEscTwistM * q + uEscTwistB
      : vec3(0.0);
    // The growth factor of the link whose application produced the current
    // r — the head link's until a step has run, so a one-link document
    // reads uEscParams[0].z at every step exactly as it did before the
    // chain landed.
    float growth = uEscParams[0].z;
    // And its DEGREE, 0 until a step has run — which is also what a FOLD
    // leaves here, so a fold-only chain reads the constant-factor arm
    // below at every step exactly as it did before.
    float lastPower = 0.0;
#if SURFACE_SHAPE_TRAP
    float trapBest = 1.0e30;
    float trapCross = ${SHAPE_TRAP_NO_CROSSING};
#if SURFACE_TRAP_GEOMETRY
    float trapDistance = 1.0e30;
#endif
#endif
    for (int i = 0; i < steps; i++) {
      // The HIT-INFO orbit iterates to the GROWN ball, not the bailout —
      // its rings/sheets/escFrac read uBoundingRadius below and the
      // WGSL hit-info and the CPU carrier sample test the same ball (the
      // value form's ORBIT BAILOUT comment names the split).
      if (r > uBoundingRadius) {
        escapedAt = i;
        break;
      }
      vec4 prm = uEscParams[li];
      int kind = int(prm.x);
      vec3 y = uEscM[li] * v + uEscT[li];
      float localL = 1.0;
      // The FOLD family, GUARDED. The two tests below are exhaustive by
      // NEGATION over {1, 2, 3} alone, so a power kind has to be kept out
      // of them rather than added beside them — kind 4 satisfies both !=
      // 2 and != 1 and would silently run both folds.
      // (surface-de-gpu.ts's module doc names exactly that hazard as the
      // reason the Mandelbulb became a sixth CORE rather than a fourth
      // kind; the guard is what makes a fourth and fifth kind safe on
      // this one.)
      if (kind < 4) {
        if (kind != 2) {
          // The box fold (boxfold + mandelbox): per-axis reflections,
          // local factor 1.
          y = clamp(y, -uEscRadii[li].z, uEscRadii[li].z) * 2.0 - y;
        }
        if (kind != 1) {
          // The sphere fold (spherefold + mandelbox): variations.ts's
          // sphereFoldFactor, which IS the local conformal factor.
          float f = uEscRadii[li].y / clamp(dot(y, y), uEscRadii[li].x, uEscRadii[li].y);
          y *= f;
          localL = f;
        }
      } else if (kind == 4) {
        // The triplex 8th power. 8*r^7 is its radial/polar stretch —
        // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
        // stretch by up to 8x at the poles, which is the same class of
        // slack the folds contribute.
        float r2y = dot(y, y);
        localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));
        y = bulbPow8(y, r2y);
      } else {
        // The quaternion square on span{1, i, j}, closed there because
        // the v x v term drops. Its 2*|y| is EXACT rather than a
        // bound (quaternion norms multiply) — qjulia-de.ts's certified
        // factor, and the one certified term in the chain's product.
        localL = 2.0 * length(y);
        y = vec3(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
      }
#if SURFACE_POST
      // The link's own POST-AFFINE, forward, before the +q offset — the
      // value form's rule above (hit-info shares the orbit's arithmetic).
      vec3 fOut = applyMapPost(li, prm.y * y);
#else
      vec3 fOut = prm.y * y;
#endif
      // The CHAIN TWIST wraps the whole sum, exactly as the value body
      // applies it — the hit-info colors what the value body's geometry
      // drew.
      if (uEscTwist != 0) {
        v = uEscTwistM * fOut + twistAnchor;
      } else {
        v = fOut + q;
      }
      dr = prm.z * localL * dr + 1.0;
      r = length(v);
      growth = prm.z;
      // The DEGREE of the link that produced this r — 0 for a fold, which
      // is asymptotically affine and has no exponent to multiply.
      lastPower = kind == 4 ? 8.0 : (kind == 5 ? 2.0 : 0.0);
      rings = min(rings, r / uBoundingRadius);
      sheets = min(sheets, abs(v.y) / uBoundingRadius);
#if SURFACE_SHAPE_TRAP
      // The trap's two accumulators, at exactly the orbit points
      // rings/sheets read (escape-de.ts's ONE formula).
#if SURFACE_TRAP_GEOMETRY
      float tLocal = trapLocalSdf(v);
      float tCand = trapCandidateFromLocal(tLocal, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
      if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y) {
        trapDistance = min(
          trapDistance,
          ${SHAPE_MARCH_SAFETY} * tLocal / (uTrapPose.w * dr)
        );
      }
#else
      float tCand = trapCandidate(v, i);
      trapBest = min(trapBest, tCand);
      if (trapCross <= ${SHAPE_TRAP_NO_CROSSING} && tCand < uTrapParams.y) {
        trapCross = tCand;
      }
#endif
#endif
      li++;
      if (li == n) {
        li = 0;
      }
    }
    // The CONTINUOUS escape count, not the raw integer. escapedAt is a
    // step function of position, so a palette over it lands adjacent
    // pixels on unrelated colours — confetti, and the more so the finer
    // the structure. Invisible while the escape set was a blob (one
    // iteration count everywhere = one flat colour); the real Mandelbox
    // shows it at once. The orbit leaves the bailout ball by a factor of
    // about growth per step, so how far PAST the radius it landed says
    // where between two counts it really crossed: n -
    // log(r/R)/log(growth). Guarded on having escaped at all (a bounded
    // orbit has r <= R, which would add rather than subtract) and on a
    // growth rate above 1 (below it nothing escapes, and log would flip
    // the sign).
    //
    // The denominator is uMaxDepth, NOT the step budget uMaxDepth * n.
    // escapedAt counts SINGLE-LINK steps and an orbit escapes after a
    // handful of them however long the chain is, so a denominator that
    // multiplies by the link count shrank the reachable slice of the ramp
    // with every link added and a chain painted in the bottom of its
    // palette. The pass budget is chain-length-INVARIANT, which is what a
    // colour coordinate wants; at n = 1 the two are the same expression,
    // so every shipped single-map object renders unchanged, and
    // SURFACE_BULB below has always normalized this way.
    //
    // MEASURED TWICE, by two populations that disagree about the size of
    // the win — recorded together, because the difference is the honest
    // part. Trap [p05 p50 p95]:
    //
    // (a) 20k near-boundary exterior samples per system, drawn uniformly in
    //     the bailout ball and kept where |DE| < 0.02 — the whole surface,
    //     pose-free. Unmoved by the set-extent correction (it never fits
    //     a marching ball), but NOT reproducible from any harness in the
    //     repo either, so read it as a dated record rather than a
    //     re-runnable figure:
    //       mandelboxClassic  1 link  was [0.152 0.291 0.832]  0.9% clamped
    //                                 now  IDENTICAL (same expression)
    //       foldChain         2       was [0.108 0.180 0.716]
    //                                 now [0.216 0.360 1.000] 12.2% clamped
    //       foldChainBoulder  3       was [0.071 0.110 0.575]
    //                                 now [0.214 0.331 1.000] 12.2% clamped
    //       that chain twice  6       was [0.036 0.056 0.439]
    //                                 now [0.215 0.333 1.000] 15.8% clamped
    //
    // (b) chain-speckle.harness.ts's own fixtures, sampled at the PIXELS a
    //     camera actually hits from its pose. TWO READINGS, because that
    //     sheet's marching ball moved under it (the set-extent
    //     correction: fitMarchRadius used to threshold a distance estimate
    //     on a grid, read high, and therefore drew these objects smaller
    //     than they are). The pair from before that correction is what
    //     established the CLAIM:
    //       1 link  was [0.125 0.230 0.757]  now IDENTICAL, 3.99% clamped
    //       2 links was [0.083 0.132 0.313]  now [0.166 0.265 0.626], 1.9%
    //       6 links was [0.043 0.072 0.205]  now [0.256 0.431 1.000], 8.6%
    //     and this is what a run prints TODAY, at the corrected framing —
    //     the sheet computes the clamp share itself now rather than
    //     leaving it to be quoted from a run nobody can repeat:
    //       1 link  [0.149 0.259 1.000]   6.78% clamped
    //       2 links [0.228 0.430 1.000]  10.59%
    //       6 links [0.317 0.710 1.000]  31.44%
    //
    // WHAT BOTH AGREE ON, and it is the claim: n = 1 is unchanged to the
    // bit, and the SYSTEMATIC per-link collapse is gone. The old medians
    // fell by roughly half with every link or two — 0.291/0.180/0.110/0.056
    // in (a), 0.230/0.132/0.072 in (b) — which is the defect, because it
    // tracked the link count rather than the fractal.
    //
    // WHAT THEY DISAGREE ON: whether the result is FLAT in chain length.
    // In (a) two, three and six links land within 0.03 of each other; in
    // (b) six links lands at 1.9x the single map's median and pins its p95
    // at the clamp. Different systems, different populations, so "flat" is
    // not a property this normalizer has — what it has is the absence of a
    // per-link trend. Where a given chain lands is the chain's business.
    //
    // The disclosed cost is the clamp, and the correction moved it UPWARD:
    // 6.78 / 10.59 / 31.44% of the pixels a camera actually hits at one /
    // two / six links (b), up to 15.8% over the whole surface (a). This
    // comment used to read "1.9-8.6% ... at six links (a); ... whole
    // surface (b)", which was wrong three ways at once — the two
    // population labels were swapped against the lists above, 1.9% is the
    // TWO-link row rather than anything at six, and the pixel figures
    // predate the marching-ball correction, which is what moved them. A
    // smaller object inside a larger frame spends its hit pixels on the
    // SILHOUETTE, where orbits escape early; the corrected frame fills
    // with interior pixels whose orbits survive the budget, so the clamp
    // share rose with everything else in that sheet.
    //
    // The longest-surviving orbits — the deepest creases — share the
    // ramp's top with the never-escaped ones. A better trade than the
    // whole object sharing its bottom, and the number to beat if anyone
    // revisits this with a normalizer that does not clamp. Two measured
    // mitigations from the same run: the RAW integer count clamps the
    // identical pixels (6.78 / 10.61 / 31.44%), so this is the
    // coordinate's own saturation and not something the continuous
    // smoothing introduced; and box-averaged over 16 sub-samples the rows
    // read 0.16 / 0.00 / 0.00%, so the flat top-of-ramp PATCHES are a
    // one-sample artifact rather than regions of the object. Read that
    // second one as DIRECTIONAL: it averages the TRAP over 16 sub-samples
    // where the supersampled settle averages the shaded COLOUR over 8, so
    // the shipped settle lands somewhere short of it. Averaging a pinned
    // sample with an unpinned one does not recover what the clamp
    // discarded either way — but it is not a third of the object painted
    // one colour.
    //
    // A SECOND INTERPOLANT, because which one reads the terminal radius
    // depends on the link that PRODUCED it. A fold grows by a constant
    // factor, so the ratio of logs linearises it; a power map multiplies
    // the exponent, so the count is log(log r / log R) / log d — the
    // SURFACE_BULB arm's own expression, with the link's degree in place
    // of its 8. Single-form was worse than merely imprecise on a power
    // link: a pre-scaled one routinely has growth = |w|*sigma_max BELOW 1,
    // so the guard fired, escFrac fell to 0 and the trap degenerated to
    // the raw integer step function this whole comment exists to have
    // removed — the palette confetti, through the back door.
    //
    // AND IT IS PER-TERMINATING-LINK WHERE THE ESTIMATE FORM (uEscLogForm)
    // IS PER-CHAIN, which reads as a contradiction until you ask what each
    // one is a function of. The estimate's multiplier 0.5*ln r is
    // CONTINUOUS in r, so choosing it per link would put a 1.4x step
    // across every boundary between the two — hence one number for the
    // whole chain. The escape count is a COUNT, and the link that carried
    // the orbit out of the ball is the one whose growth law says how far
    // past it the orbit landed. A chain holding both kinds terminates on
    // either, so a chain-level choice here would paint half its own orbits
    // with the wrong law.
    float escFrac = 0.0;
    if (escapedAt < steps) {
      if (lastPower > 1.0) {
        escFrac = clamp(log(log(r) / log(uBoundingRadius)) / log(lastPower), 0.0, 1.0);
      } else if (growth > 1.0) {
        escFrac = clamp(log(r / uBoundingRadius) / log(growth), 0.0, 1.0);
      }
    }
    trap = clamp((float(escapedAt) - escFrac) / float(uMaxDepth), 0.0, 1.0);
    rings = clamp(rings, 0.0, 1.0);
    sheets = clamp(sheets, 0.0, 1.0);
#if SURFACE_SHAPE_TRAP
    shapeTrap = trapValue(trapBest, trapCross);
#endif
#if SURFACE_TRAP_GEOMETRY
    float escapeDistance = uEscLogForm == 0
      ? r / dr
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
    return min(escapeDistance, trapDistance);
#else
    return uEscLogForm == 0
      ? r / dr
      // The Boettcher/Green's form for a chain that escapes
      // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph).
      // ln r goes NEGATIVE below r = 1, which a converging orbit
      // reaches, and a negative estimate would march the tracer
      // BACKWARDS — returning 0 there is the inside signal and is safe in
      // the direction a sphere tracer needs. bulb-de.ts takes the
      // identical exit.
      : (r <= 1.0 ? 0.0 : 0.5 * r * log(r) / dr);
#endif
  }`;
