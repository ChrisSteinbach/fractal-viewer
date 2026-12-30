/**
 * The sphairahedron arm's GLSL: the IIS fold over the construction's
 * tables, which replaces the descent bodies wholesale.
 */

export const SURFACE_SPHAIRA_ARM_GLSL = /* glsl */ `\
  /** Sphairahedron render: the IIS fold's pass-restart face scan over the
   * construction's tables (sphairahedron-de.ts, the WGSL sphaira core's
   * GLSL twin). Declared INSIDE the arm, the uMengerTwist/uBulb precedent:
   * the
   * other variants would pay these EMITTED bytes for uniforms they can
   * never read. The tables are packSphairaGpuTables' wire unchanged
   * (binding 1 on the kernel side): per face/term one vec4 pair — coords
   * in A (xyz, w zero-padded; the walls lift with n = (a0, 0, a1, 0),
   * exactly the CPU twin's wall lift) and [r_or_h, kind, sense] in B —
   * then one [start, length] vec4 per tile piece. The array lengths are
   * the WIRE's (TWO vec4s per face/term at the arm caps), not the caps
   * themselves: sized 6/8, the fold's uSphFaces[fi * 2 + 1] indexed past
   * the array for every construction over three faces, the out-of-bounds
   * uniforms read as inert zeros, the scan folded nothing, and the arm
   * rendered empty for EVERY shipped construction while its gate leg
   * settled vacuously. Caps 6 faces / 8 terms / 2 pieces cover every
   * shipped construction; a construction past them is compute-only
   * (sphairahedronFragmentArmLimit, the sphere-inversion family's
   * per-construction limit discipline). */
  uniform vec4 uSphFaces[12];
  uniform vec4 uSphTerms[16];
  uniform vec4 uSphPieces[2];
  /** (faceCount, termCount, pieceCount, 0) — the counts word, the WGSL
   * params variant block's single member. */
  uniform vec4 uSphParams;

  /** The tile SDF at the folded point: min over pieces of the max-form
   * intersections — negative inside the union of tiles, positive outside
   * (sphairahedron-de.ts's tileSDF3, the reference's exact convention). */
  float sphairaTileSDF(vec3 x) {
    float best = 1e30;
    for (int pi = 0; pi < int(uSphParams.z); pi++) {
      vec2 seg = uSphPieces[pi].xy;
      float d = -1e30;
      for (int t = int(seg.x); t < int(seg.x + seg.y); t++) {
        vec4 a = uSphTerms[t * 2];
        vec4 b = uSphTerms[t * 2 + 1];
        float v;
        if (b.y < 0.5) {
          v = length(x - a.xyz) - b.x;
          if (b.z < 0.5) {
            v = -v;
          }
        } else {
          v = dot(a.xyz, x) - b.x;
          if (b.z > 0.5) {
            v = -v;
          }
        }
        d = max(d, v);
      }
      best = min(best, d);
    }
    return best;
  }

  /** The fold, shared by both surfaceDE overloads so the attribution
   * cannot drift between them (the WGSL core's own helper): per pass,
   * scan the faces in the construction's order — scan order is PART of
   * the algorithm once faces intersect — a face sphere holding the point
   * on its REMOVED side inverts it (λ ×= R²/|p−c|²), a violated wall
   * reflects it (λ unchanged); passes repeat until a clean one or the
   * BAKED cap (a numerical guard, never an object parameter — no
   * uMaxDepth here). A query at a face sphere's centre (within the baked
   * relative pole floor) skips the inversion but keeps scanning — the
   * pole contract. minR/minY track the closest radial / y-plane
   * approaches over the pass ends (the hit overload's rings/sheets). */
  const int SPHAIRA_CAP = 50;
  const float SPHAIRA_FUDGE = 0.2;
  const float SPHAIRA_POLE2 = 1e-24;

  void sphairaFold(
    vec3 p,
    out vec3 x,
    out float lambda,
    out int moves,
    out int lastFace,
    out bool pole,
    out bool capped,
    out float minR,
    out float minY
  ) {
    x = p;
    lambda = 1.0;
    moves = 0;
    lastFace = -1;
    pole = false;
    capped = false;
    minR = length(p);
    minY = abs(p.y);
    for (int pass = 0; pass < SPHAIRA_CAP; pass++) {
      bool moved = false;
      for (int fi = 0; fi < int(uSphParams.x); fi++) {
        vec4 a = uSphFaces[fi * 2];
        vec4 b = uSphFaces[fi * 2 + 1];
        if (b.y < 0.5) {
          vec3 d = x - a.xyz;
          float d2 = dot(d, d);
          float r2 = b.x * b.x;
          bool removed = b.z > 0.5 ? d2 > r2 : d2 < r2;
          if (removed) {
            if (d2 < SPHAIRA_POLE2 * r2) {
              pole = true;
            } else {
              float k = r2 / d2;
              x = a.xyz + k * d;
              lambda *= k;
              moves++;
              moved = true;
              lastFace = fi;
            }
          }
        } else {
          float dd = dot(a.xyz, x) - b.x;
          if (dd > 0.0) {
            x -= 2.0 * dd * a.xyz;
            moves++;
            moved = true;
            lastFace = fi;
          }
        }
      }
      minR = min(minR, length(x));
      minY = min(minY, abs(x.y));
      if (!moved) {
        break;
      }
      if (pass == SPHAIRA_CAP - 1) {
        capped = true;
      }
    }
  }

  /** The author-form estimate: tileSDF(folded)/|λ| · fudge — the fudge IS
   * the damping (step scale 1, exactly the reference's marching
   * arithmetic). POLE returns 0, not a member. Cutoff accepted for
   * signature parity and ignored: λ is not monotone, so there is no
   * transportable running minimum — every return IS the cutoff-0 result
   * (the CPU states NO cutoff deliberately; the mirrors honor that). */
  float surfaceDE(vec3 p, float cutoff) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }

  float surfaceDE(vec3 p) {
    return surfaceDE(p, 0.0);
  }

  /** Hit-shading overload: the same fold, with the scan family's extras —
   * firstChoice is the fold's LAST-MOVE FACE (the per-face color source;
   * a never-moved fold clamps to slot 0, the kernel-side attribution's
   * own rule), trap the move count over the trap normalizer (the study's
   * depth-color arm on the app ramp), rings/sheets the fold's closest
   * radial / y-plane approaches normalized by the marching ball. */
  float surfaceDE(
    vec3 p,
    out int firstChoice,
    out float trap,
    out float rings,
    out float sheets
  ) {
    vec3 x;
    float lambda;
    int moves;
    int lastFace;
    bool pole;
    bool capped;
    float minR;
    float minY;
    sphairaFold(p, x, lambda, moves, lastFace, pole, capped, minR, minY);
    firstChoice = max(lastFace, 0);
    trap = clamp(float(moves) / 16.0, 0.0, 1.0);
    rings = clamp(minR / uBoundingRadius, 0.0, 1.0);
    sheets = clamp(minY / uBoundingRadius, 0.0, 1.0);
    if (pole) {
      return 0.0;
    }
    return sphairaTileSDF(x) / abs(lambda) * SPHAIRA_FUDGE;
  }`;
