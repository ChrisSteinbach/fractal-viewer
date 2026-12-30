/**
 * The 3D tracer's fixed capacities and quality tiers: the loop caps the
 * GLSL bakes, the sphairahedron arm's table caps, and the per-tier march,
 * shadow, occlusion and hit-floor budgets both tracers' materials seed.
 */

/** Whole-ray cap on empty-space-grid cell skips, SEPARATE from the
 * march-step budget. A skip is one NEAREST texel read — orders of
 * magnitude cheaper than the beam descent `uMarchSteps` exists to bound —
 * and the floors it steps by are deliberately conservative
 * (`surface-grid.ts`: DE at the cell center minus the cell half-diagonal),
 * so a ray threading gaps or grazing a face takes MANY of them where the
 * analytic march would take one large step. The grid's first cut charged
 * every skip against `uMarchSteps`, which SHRANK the march's reach exactly
 * on those rays — far or occlusion-threaded geometry dissolved into
 * per-pixel dropout speckle, worst wherever a view lined grazing faces up
 * (the one-sided erosion the bug's screenshots showed). Exhausting this
 * cap only falls through to the analytic step — never wrong, just slower.
 * 256 clears the worst whole-ray skip count measured across the erosion
 * pose sweeps (189, `scripts/erosion-repro.harness.ts`); doubling it
 * changed nothing measured. */
export const SURFACE_GRID_SKIP_CAP = 256;

/** The CPU schedule contract clamps a finite B prefix to five levels. The
 * root ball continues to use the classic uniforms; this is the number of
 * inner (depth 1..k) balls carried only by the resolved schedule arm. */
export const SURFACE_MAX_SCHEDULE_DEPTH = 5;
/** The 4D twin's cap on the same clamped prefix. */
export const SURFACE4_MAX_SCHEDULE_DEPTH = 5;

/** Largest positive GLSL `int`, used as the wire sentinel for an unbounded
 * condensation depth band. JavaScript's MAX_SAFE_INTEGER would wrap through
 * WebGL's uniform1i conversion and disable the all-level default. */
export const SURFACE_CONDENSATION_GLSL_DEPTH_MAX = 0x7fffffff;

/** The driver-side define carrying the fold shading probe's frontier width.
 * The width is the SYSTEM's (`surfaceShadeDeWidth`: 4 where the fold fan is
 * small, 1 where it is large), so it is a define beside SURFACE_FOLDS and
 * the source text stays one build. */
export const SURFACE_SHADE_WIDTH_DEFINE = "SURFACE_SHADE_W";

/**
 * Per-tier march/shading budgets: map-heavy systems (Menger's 20 flat
 * maps, high-order kaleidoscopes — whose sectors cost no slots but still
 * cost inverse applications) pay per DE CALL, which the preview depth
 * clamp can't reduce — so the preview also trims how many DE calls a pixel
 * can spend. All tracer-side (march loop, shadow loop, AO taps, hit-test
 * floor): none of these appear in the CPU oracle's distance contract, so
 * the oracle-mirrored DE bodies are untouched.
 *
 * The full-tier march budget was born at 96 and moved to 160 by the
 * one-sided erosion bug: rays that thread gaps in near geometry or graze a
 * face at a shallow angle legitimately need well over 96 analytic steps at
 * close-up eps, and exhaustion painted background through whole regions of
 * standing geometry (view-dependent dropout speckle — the measured tail:
 * 0.80% of one worst pose's true hits lost at 96, 0.00% at 160 on
 * sierpinski; menger 0.27% -> 0.02%). Cost is bounded where it matters:
 * every full-tier submission is already sliced to measured GPU time by the
 * strip planner, and ordinary rays exit on hit or sphere-exit long before
 * either cap.
 */
export const SURFACE_FULL_MARCH_STEPS = 160;

export const SURFACE_PREVIEW_MARCH_STEPS = 40;

export const SURFACE_FULL_SHADOW_STEPS = 32;

export const SURFACE_PREVIEW_SHADOW_STEPS = 12;

export const SURFACE_FULL_AO_TAPS = 5;

export const SURFACE_PREVIEW_AO_TAPS = 3;

/** Cone hit-test floor as a fraction of the bounding radius. The preview's
 * is coarser so close-up frames (where uPixelEps * t degenerates and every
 * ray is near-surface) accept early instead of burning the whole march
 * budget per pixel. */
export const SURFACE_FULL_HIT_FLOOR = 1.0e-5;

export const SURFACE_PREVIEW_HIT_FLOOR = 2.0e-4;

/** The GLSL sphaira arm's per-table caps — every shipped construction
 * fits (4-6 faces, 5-7 terms, 1 piece); a construction past them is
 * COMPUTE-ONLY (`sphairahedronFragmentArmLimit`, the sphere-inversion
 * family's per-construction limit discipline — asked, never assumed from
 * the dimension). */
export const SURFACE_SPHAIRA_MAX_FACES = 6;

export const SURFACE_SPHAIRA_MAX_TERMS = 8;

export const SURFACE_SPHAIRA_MAX_PIECES = 2;
