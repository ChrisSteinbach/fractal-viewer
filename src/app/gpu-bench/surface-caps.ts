/**
 * How many queries a leg may leave out because their CPU answer is not stable in f32,
 * each cap with the measurement it comes from.
 */
import type { SurfaceAgreementRow } from "./surface-rows";

/** How many of the escape eval leg's 700 queries per system the
 * f32-stability gate (`compareSurfaceForwardAgreement`'s doc) may exclude
 * before the leg stops trusting its own `failures` count and fails the
 * section outright — 20%. The pin is STRUCTURAL (the classifier must not
 * eat the leg — a 20% exclusion still gates 560 queries), not a
 * statistical fit: under the seven-orbit ensemble classifier the
 * deliberately-worst archetype (escMandelboxRot: off-axis M, negative
 * weight) measured ~93/700 excluded on the design mix, where the
 * single-twin classifier's 28/700 had let the real Iris driver flip 6
 * "stable" rows. A jump past 20% means the gate is masking real kernel
 * disagreement behind "chaotic orbit," not absorbing expected f32
 * noise. */
const SURFACE_ESCAPE_EXCLUDED_CAP = 140;

/** {@link SURFACE_ESCAPE_EXCLUDED_CAP} for the bulb eval leg,
 * at the same structural 20% of 700. The classifier is the escape leg's
 * unchanged ({@link forwardQueryStable}) and so is the reason for a cap
 * — it must not be allowed to eat the leg — but the orbit it brackets is
 * harsher: a power-8 map multiplies a perturbation by `8r⁷` per step, and
 * bulb-de.ts measured two f64 implementations of the SAME map disagreeing
 * about membership on 0.22% of the marching ball. 20% of a
 * boundary-weighted mix (200 of the 700 queries are bisected ONTO the
 * boundary) leaves 560 queries gating. */
const SURFACE_BULB_EXCLUDED_CAP = 140;

/**
 * The boundary rings' exclusion budget for the escape and escape4 legs —
 * the same structural 20% of 700 as {@link SURFACE_ESCAPE_EXCLUDED_CAP},
 * over a DIFFERENT population: queries the one-ULP ensemble called stable
 * whose 2..8-ULP neighborhood has already left the f64 oracle's full
 * tolerance ({@link boundaryRingUnstable}).
 *
 * Measured on the run that exposed the class (AMD RX 7900 XTX, 2026-10-06,
 * the fixture row's own figures): worst row escChainTwistKaleido 102,
 * escChainKaleido 78 — the two rows the one-ULP ensemble's exclusions
 * (76/97) came from — so the widened rule's boundary population sits
 * inside this budget with room on the fixtures that motivated it. The
 * full-sweep bench run re-measures every other escape/escape4 row under
 * the same rule; a row over this budget fails its leg with its own note,
 * and the derivation moves to `docs/gpu-bench-surface.md` with the
 * measurement.
 */
const SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP = 140;

/**
 * The forward legs' shared exclusion-budget check: the one-ULP ensemble's
 * count against its cap ({@link SURFACE_ESCAPE_EXCLUDED_CAP} class — the
 * original semantic, preserved when the boundary rings moved part of the
 * population to a budget of their own) plus the boundary rings' count
 * against {@link SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP}. Returns the
 * failure notes; empty when the row sits inside both budgets.
 */
export function forwardExclusionBudgetNotes(
  row: SurfaceAgreementRow,
  leg: string,
): string[] {
  const notes: string[] = [];
  const stabilityCap =
    leg === "bulb" ? SURFACE_BULB_EXCLUDED_CAP : SURFACE_ESCAPE_EXCLUDED_CAP;
  const stabilityExcluded = row.stabilityExcluded ?? row.excluded ?? 0;
  if (stabilityExcluded > stabilityCap) {
    notes.push(
      `${leg} agreement ${row.system}: excluded ` +
        `${stabilityExcluded}/${row.n} queries (> ${stabilityCap}) from ` +
        "the f32-stability gate — see compareSurfaceForwardAgreement's doc",
    );
  }
  const boundaryExcluded = row.boundaryExcluded ?? 0;
  if (boundaryExcluded > SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP) {
    notes.push(
      `${leg} agreement ${row.system}: boundary-excluded ` +
        `${boundaryExcluded}/${row.n} queries ` +
        `(> ${SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP}) — see ` +
        "boundaryRingUnstable's doc",
    );
  }
  return notes;
}

/** How many of the affine4 leg's 700 queries per system the
 * oracle-continuity gate ({@link surface4QueryStable}) may exclude before
 * the leg stops trusting its own `failures` count and fails the section —
 * 3%. Structural, like the escape cap: far above the measured census
 * (5/2800 total, worst system 3/700 — see the classifier's doc) but tight
 * enough that growth means something changed: a beam ladder whose
 * discontinuity set fattens from "bisection-parked knife edges" to a
 * measurable fraction of a uniform-ball mix is masking real kernel
 * disagreement behind "edge-parked", not absorbing expected f32 noise. */
export const SURFACE_AFFINE4_EXCLUDED_CAP = 21;

/** The starting point for how many of the fold4 eval leg's 700 queries per
 * system the oracle-continuity gate ({@link surface4QueryStable},
 * `refined=false`) may exclude before that system's row stops trusting its
 * own `failures` count — {@link SURFACE_AFFINE4_EXCLUDED_CAP}'s 3%, one
 * estimator class over. NOT a floor to silently widen: a system whose
 * measured census clears this gets an entry in {@link
 * SURFACE_FOLD4_EXCLUDED_CAP_OVERRIDES} instead, each with the measured
 * number that justified it — fold frontiers select among far more branches
 * per level (81/243 vs the affine ladder's 4), so a denser discontinuity
 * set than M3's is plausible on its own, not proof of a kernel bug, but
 * every widening stays disclosed rather than assumed. */
export const SURFACE_FOLD4_EXCLUDED_CAP = 21;

/** Per-system overrides for {@link SURFACE_FOLD4_EXCLUDED_CAP} — each entry
 * is `ceil(measured * 1.5) / 700` per this leg's own cap-widening rule,
 * filled in only after a real SwiftShader run measured that system's
 * exclusion census past the 3% starting point. Empty until measurement
 * says otherwise. */
const SURFACE_FOLD4_EXCLUDED_CAP_OVERRIDES: Record<string, number> = {};

/** {@link SURFACE_FOLD4_EXCLUDED_CAP}'s per-system lookup, overrides first. */
export function fold4ExcludedCap(system: string): number {
  return (
    SURFACE_FOLD4_EXCLUDED_CAP_OVERRIDES[system] ?? SURFACE_FOLD4_EXCLUDED_CAP
  );
}

/** The M5 LENS agreement leg's own exclusion cap — the
 * same 3% starting point as {@link SURFACE_AFFINE4_EXCLUDED_CAP} /
 * {@link SURFACE_FOLD4_EXCLUDED_CAP}, one selection-discontinuity source
 * further over: the lens wrapper's own branch-argmin (`descendLens4`) adds
 * a SECOND discontinuity set on top of whichever beam it wraps (the
 * affine4 ladder's or fold4 frontier's own), so a denser exclusion census
 * than M3/M4's is plausible on its own — not proof of a kernel bug — but
 * every widening past this starting point stays disclosed the same way:
 * an entry in {@link SURFACE_LENS4_EXCLUDED_CAP_OVERRIDES}, never a
 * silently raised floor. Shared by every lens4 row regardless of which
 * core it wraps (`compareSurface4Agreement` and
 * `compareSurfaceFold4Agreement` both feed `sys.stable`/`excluded` from
 * the SAME {@link surface4QueryStable} classifier). */
const SURFACE_LENS4_EXCLUDED_CAP = 21;

/** Per-system overrides for {@link SURFACE_LENS4_EXCLUDED_CAP} — same
 * `ceil(measured * 1.5) / 700` widening rule as {@link
 * SURFACE_FOLD4_EXCLUDED_CAP_OVERRIDES}, filled in only after a real
 * SwiftShader run measured that system's exclusion census past the 3%
 * starting point. Empty until measurement says otherwise. */
const SURFACE_LENS4_EXCLUDED_CAP_OVERRIDES: Record<string, number> = {};

/** {@link SURFACE_LENS4_EXCLUDED_CAP}'s per-system lookup, overrides first. */
export function lens4ExcludedCap(system: string): number {
  return (
    SURFACE_LENS4_EXCLUDED_CAP_OVERRIDES[system] ?? SURFACE_LENS4_EXCLUDED_CAP
  );
}

/** The M5b COVER agreement leg's own exclusion cap — the same 3% starting
 * point as the other 4D caps, one query class further over: every cover
 * query evaluates {@link SLAB_COVER_PIECES} point descents and returns
 * their min, so the f32/f64 divergence the classifier tests for sits on a
 * min over 16 chaotic samples rather than one trajectory. That can only
 * ever DENSIFY an exclusion census, never widen what the row proves — but
 * a system whose measured census clears this gets an entry in
 * {@link SURFACE_COVER4_EXCLUDED_CAP_OVERRIDES}, with the measured number,
 * exactly like the fold4/lens4 caps' own rule. */
const SURFACE_COVER4_EXCLUDED_CAP = 21;

/** The same 3% for a fixture that runs a share of the 700. */
const COVER4_BOX_KIFS_EXCLUDED_CAP = 4;

/** Per-system overrides for {@link SURFACE_COVER4_EXCLUDED_CAP} — same
 * `ceil(measured * 1.5) / 700` widening rule, filled in only after a real
 * SwiftShader run measured that system's exclusion census past the 3%
 * starting point. The fan-heavy rows are the 3% itself, at their smaller
 * query count. */
const SURFACE_COVER4_EXCLUDED_CAP_OVERRIDES: Record<string, number> = {
  cover4BoxKifsH0: COVER4_BOX_KIFS_EXCLUDED_CAP,
  cover4BoxKifsH10: COVER4_BOX_KIFS_EXCLUDED_CAP,
  cover4BoxKifsH25: COVER4_BOX_KIFS_EXCLUDED_CAP,
};

/** {@link SURFACE_COVER4_EXCLUDED_CAP}'s per-system lookup, overrides first. */
export function cover4ExcludedCap(system: string): number {
  return (
    SURFACE_COVER4_EXCLUDED_CAP_OVERRIDES[system] ?? SURFACE_COVER4_EXCLUDED_CAP
  );
}

/** The fold4 leg's slabExt A/B gate on `fold4Boxfold` (`sliceHalfW` 0): the
 * same noise/real boundary as {@link SURFACE_AFF4_SWEEP_TOL_FACTOR}, scaled
 * by the system's own `boundingRadius` like every other surface eval
 * tolerance in this file — see `runSurfaceDeSection`'s fold4 slabExt block
 * for why `sliceHalfW: 0` makes the two kernel variants mathematically
 * bit-identical. */
export const SURFACE_FOLD4_SLABEXT_TOL_FACTOR = 1e-5;
