/**
 * GLSL every 3D descent body shares: the kaleidoscope's sector step, the
 * fold radii and the note on the surfaceDE overloads.
 */
import { SPHEREFOLD_MID_MIN_R } from "../fractal/surface-de-state";

export const SURFACE_QUERY_HELPERS_GLSL = /* glsl */ `\
  /** One sector step of the kaleidoscope sweep (the oracle's stepSector):
   * turn a point BACKWARD by 2*PI/uSymOrder in the symmetry plane. That
   * is the transpose of the rotation copy k applies AFTER its base map, so
   * descending through the copy un-rotates first; transposing a single-plane
   * rotation flips the sign of sin alone, which is why one (cos, sin) pair
   * of the FORWARD step drives every sector. */
  vec3 stepSector(vec3 p) {
    float c = uSymStep.x;
    float s = uSymStep.y;
    if (uSymPlane == 0) {
      return vec3(p.x, c * p.y + s * p.z, -s * p.y + c * p.z);
    }
    if (uSymPlane == 1) {
      return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    }
    return vec3(c * p.x + s * p.y, -s * p.x + c * p.y, p.z);
  }

  /** The fold's three AUTHORED lengths, re-expressed in the branch
   * algebra's own terms — surface-de.ts's surfaceFoldRadii field for
   * field. The wire carries the lengths and this derives the rest, once
   * per map per descent level, outside a branch loop that runs up to 81
   * times; at the classic (0.5, 1, 1) every expression is exactly the
   * literal that shipped, so an unparameterized document traces
   * bit-identically. Declared unconditionally: the fold-lens wrapper
   * reads
   * it around an AFFINE core too, where SURFACE_FOLDS is 0. */
  struct FoldRadii {
    float wall;
    float wall2;
    float fixedR;
    float invFixedR;
    float fixedR2;
    float innerScale;
    float innerSigma;
    float outputR;
    float midMinR;
  };

  FoldRadii foldRadiiOf(vec3 f) {
    float mR = f.x;
    float fR = f.y;
    float fR2 = fR * fR;
    float mR2 = mR * mR;
    return FoldRadii(
      f.z,
      2.0 * f.z,
      fR,
      1.0 / fR,
      fR2,
      mR2 / fR2,
      fR2 / mR2,
      fR2 / mR,
      ${SPHEREFOLD_MID_MIN_R} * fR
    );
  }`;

export const SURFACE_DESCENT_DOC_GLSL = /* glsl */ `\
  /**
   * Both surfaceDE overloads mirror estimateDistanceRefined in
   * src/fractal/surface-de.ts (the tested CPU oracle) — any change there
   * must land in BOTH bodies here, and vice versa. Width-4 BEAM
   * inverse-map descent (paired A/B chains, plus the rank-3/4 validity
   * slots; the CPU oracle's beamWidth is always 4 in production builds,
   * so the tracer hardcodes it): each level expands every live chain
   * through every map — every (kaleidoscope sector, base map) pair, swept
   * rather than stored — and ranks the four smallest-key candidates by
   * chainScale * (r - R) — the best two continue as the next A/B chains,
   * and ranks 3/4 continue as extra chains ONLY while their image stays
   * in-sphere, folding the same REFINED certificate below the moment they
   * escape instead — and folds every OTHER escaped candidate's REFINED
   * certificate (refinedCert above) into the running min — so surfaces
   * reachable through a shallower or second-nearest branch are never
   * overshot, and barely-escaped siblings no longer freeze the near-zero
   * plain bounds that false-hit as balloons — while chains A/B keep
   * refining down to their terminal last-value bound (folded PLAIN when a
   * chain escapes past uEscapeRadius or the depth cap ends the loop,
   * exactly as the oracle keeps them; validity chains fold no cap
   * terminal at all — see the promote comment below). Every refined fold
   * site carries the oracle's laziness guard: refinement can only RAISE a
   * certificate, so a fold whose PLAIN certificate already fails to beat
   * the running min is skipped whole — bit-exact, and it caps the inner
   * sweeps at the folds that actually advance the min. See the oracle
   * module's doc for the validity argument and the measured numbers. 1e30
   * stands in for Infinity (slot-occupancy tests use < 1e29): with sigma
   * products <= 1 and real distances O(1..10) it can never be confused
   * for a real bound. This plain overload is the workhorse (march,
   * normals, shadow, occlusion); the out-param overload below adds
   * hit-shading extras.
   *
   * EARLY-OUT CUTOFF, mirroring the oracle's cutoff parameter. The march
   * needs a HIT DECISION, not a distance, so it passes its own acceptance
   * epsilon and the descent stops as soon as the value it would return is
   * already below it. A cutoff of 0.0 — the zero-argument overload below,
   * every tap that needs the DISTANCE — is the full descent. Above the
   * cutoff the value is the full-descent one (early exits only ever
   * return BELOW it, so step lengths never drift); below it, the full
   * descent would have landed below too, so the hit verdict is identical.
   * Both rest on best only ever FALLING, and on the exits testing it only
   * after a fold has SETTLED it — refined, here — never on the raw plain
   * certificate that gates the fold. Exiting on the latter would re-open
   * the balloon ghosts refinement exists to kill: a barely-escaped
   * sibling dips under the epsilon, the full descent lifts it back above.
   *
   * SPHERE FLOOR, mirroring the oracle's own unconditional exit. Once
   * best falls to or below sphereBound the return is already pinned at
   * sphereBound * uFinalSigmaMin — the epilogue clamps through max(best,
   * sphereBound), and best only ever falls, so no later fold can lift the
   * clamp back off sphereBound. The descent therefore exits the instant
   * best <= sphereBound, unconditionally — no cutoff involved. Unlike the
   * cutoff exit above, this one is value-exact for EVERY caller,
   * including a cutoff of 0.0 (the zero-argument overload below): it
   * returns the full-descent value bit-for-bit, always. Live on
   * anisotropic maps (certificates lose a sigmaMin/sigmaMax factor per
   * level and dip under the floor); provably dead on isotropic
   * invariant-ball maps, where certificates never dip (see the oracle's
   * paragraph).
   *
   * FOLD SYSTEMS compile the WIDE-FRONTIER variant instead — the oracle's
   * descendFold, selected by the SURFACE_FOLDS define at system-set time
   * so the affine ladder text above stays byte-for-byte what shipped: a
   * FOLD_W-slot frontier replaces the four ladder slots (fold maps spawn
   * 27/3/81 branch candidates and whole sets stay in-sphere at once),
   * every candidate carries a REGION FLOOR (the strongest scale * |w| *
   * regionDist certificate of its branch history) that its keys,
   * certificates and cap terminals are raised to, tuples dropped off the
   * frontier fold their floor (the drop-fold rule — validity at any
   * width), and candidates whose floor already reaches the running min
   * are pruned outright. Two deliberate departures from the affine
   * variant's shape, both forced by real drivers (Mesa on Iris Xe died
   * compiling the first cut — linkProgram stall, empty info log, lost
   * context): the frontier is stored UNSORTED with a tracked worst slot
   * (one indexed write + a fixed-bound read-only rescan, where the sorted
   * insert-shift's data-dependent chains killed the compiler), and the
   * variant marches the oracle's refine=false path — PLAIN certificates,
   * no refinedCert at all (see the fold refinedCert note above: on fold
   * systems the region floors carry the ghost-killing, and base is the
   * production estimator the harness gates). See descendFold's doc for
   * the measured numbers.
   */`;
