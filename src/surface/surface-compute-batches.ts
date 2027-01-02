/** Work estimates, watchdog bounds and dispatch sizing. No device or clock. */

/** Threads per workgroup — the kernel spike's measured winner (private
 * frontier, stage-1 prune only; wg size itself measured a non-factor, 64
 * matches the
 * bench's private-variant default). */
export const SURFACE_COMPUTE_WORKGROUP_SIZE = 64;

/** Per-pass GPU-time target the adaptive `stepsThisPass` doubles toward —
 * the bench host loop's own pacing constant. Far under the ~7.5s i915
 * preemption watchdog while keeping pass overhead amortized. */
export const SURFACE_COMPUTE_PASS_TARGET_MS = 250;

/** Cap on DE steps a single dispatch may advance a ray — the bench's own
 * bound; with the full march budget at 160 a frame is never more than a
 * few dozen passes. */
export const SURFACE_COMPUTE_MAX_STEPS_PER_PASS = 32;

/** Ceiling on {@link SurfaceComputeSchedulePins.marchSteps}: unlike the chunk and
 * hit pins, marchSteps has no downstream `Math.min` — it seeds
 * `stepsThisPass` directly, which rides unmodified into `writeParams` as
 * a per-dispatch DE-steps-per-ray count, so an unclamped pin is the one
 * URL-reachable path past every other sizing dial's safety machinery and
 * into the i915 watchdog. Anchored to a generous multiple of
 * {@link SURFACE_COMPUTE_MAX_STEPS_PER_PASS} — the adaptive scheduler's
 * own ceiling on that same `stepsThisPass` quantity — rather than picked
 * fresh: 128x is a few thousand, far past any legitimate experiment (the
 * full march budget is ~160 steps/ray, spread across many dispatches) and
 * far short of the millions a watchdog trip needed. */
export const SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP =
  SURFACE_COMPUTE_MAX_STEPS_PER_PASS * 128;

/** Default interval between progressive presents of a long frame. */
export const SURFACE_COMPUTE_PROGRESS_MS = 500;

/**
 * THE MEASURED PRESENT SHARE one cadence period may spend IN presents —
 * the ceiling that stretches {@link SURFACE_COMPUTE_PROGRESS_MS} when a
 * present costs enough of it to break.
 *
 * WHY THERE IS A CAP AT ALL. A progressive present is a full-frame readback
 * plus (lit) an HDR encode plus the pane upload, so its cost scales with
 * the raster while the cadence does not: MEASURED on this machine's AMD RX
 * 7900 XTX at 1920x1080, a LIT pane-scale present costs ~206 ms against the
 * shipped 500 ms — a fixed cadence spends up to ~29% of a slow settle's
 * wall re-reading frames the GPU already rendered (measured at 30% on a
 * 501 s settle: 687 presents × ~220 ms). The share is pure arithmetic —
 * cost/(interval+cost) — so the fix prices presents the way the loop
 * already prices dispatches: measure the cost, and stretch the interval to
 * the share the constant names. Unlit pane-scale presents cost ~21 ms and
 * previews' far less, so their interval stays at the shipped base and the
 * cap only engages where the defect lives.
 *
 * WHY 0.2 AND NOT SMALLER. The present is not waste — it is the product
 * (the screen developing, the progress row) — and pass 1 is the frame a
 * user watches most. 0.2 bounds the duty cycle at a fifth while keeping a
 * slow settle's update cadence near the present's own cost plus the
 * interval (~1 s at the measured 206 ms), which no user of a minutes-long
 * settle reads as stalled. The constant is the lever; a measured share
 * above it is a regression, not a tuning invitation.
 */
export const SURFACE_COMPUTE_PRESENT_SHARE_MAX = 0.2;

/**
 * How much MEASURED work one fence may stand behind — the compute arm's
 * `SURFACE_STRIP_FENCE_GROUP_MS`, and deliberately the same number,
 * because it is the same trade already made once on the WebGL arm: every
 * sync point on a stack costs the same tax REGARDLESS of the work behind
 * it, so the only lever on that tax is how much work each one carries.
 *
 * WHY IT IS NOT ZERO AND NOT INFINITE. A fenced null dispatch costs
 * 100.960 ms in Firefox against 3.265 ms in Chrome (measured, one real
 * AMD RX 7900 XTX, hardware adapters confirmed in both), and after
 * {@link surfaceComputeDispatchWorkMs} took that constant out of every
 * SIZING decision, what was left of Firefox's 8-11x against Chrome was
 * the per-fence price itself: 150 fences x ~100 ms against a 13.2 s
 * frame. Fencing every dispatch prices a queue-limited sliver — a march
 * tail slice, a free batch that paints backdrop, a hit batch the sweep
 * could only half fill — at a full round-trip for nearly no work.
 * Grouping to a work target fixes exactly those and leaves an expensive
 * dispatch alone: a lane whose dispatches MEASURE at the pass target
 * closes its group at one ({@link surfaceComputeFenceGroupSize}).
 *
 * WHAT IT TRADES AGAINST is why the group is bounded by three things and
 * not just this one. Each dispatch is still its own SUBMISSION, so the
 * i915 preemption boundary is untouched — a group is a fence, not a wider
 * dispatch. But the queued work is cancellation debt and it is present
 * debt, so `runFrame` closes a group early at whichever comes first: this
 * target, {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} dispatches, or the time
 * left before the next progressive present (or the frame budget) falls
 * due.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_MS = 300;

/**
 * HOW LONG ONE DRIVER JOB MAY RUN BEFORE THE GPU IS RESET — a MEASURED
 * ceiling, read off the device in front of us and never off the driver's
 * documented default.
 *
 * MEASURED on one real AMD RX 7900 XTX (RDNA 3, kernel 7.0.0-29) under
 * Chrome on `DISPLAY=:0`, by an app-free probe on a routed one-line page
 * so the number belongs to the browser and the driver rather than to this
 * renderer (`scripts/webgpu-job-watchdog.repro.mjs`): ONE
 * `queue.submit()` carrying 2000 ms of GPU spin survives — its fence
 * resolves at 2004 ms — and one carrying 3000 ms dies with `amdgpu: ring
 * gfx_0.0.0 timeout`. amdgpu nominally gives its gfx ring TEN seconds;
 * this stack cuts a job at TWO, so the documented default is five times
 * too generous to reason with.
 *
 * WHAT A JOB IS, since the constant is worthless without it. K command
 * buffers in ONE `submit()` are ONE job: the same probe's `multicb` arm
 * dies 2033, 2042 and 2063 ms into payloads of 4002, 3000 and 6000 ms —
 * the same instant whatever stood behind it, which is what a fixed
 * deadline looks like. This renderer submits one command buffer per
 * submission ({@link SurfaceComputeRenderer}'s `submitDispatch`) and is
 * clear of that; a caller that ever batched command buffers to "save
 * submissions" would walk straight into it.
 *
 * AND THE FENCE GROUP IS NOT THE WATCHDOG'S UNIT. K separate submissions
 * behind one `onSubmittedWorkDone` are K jobs with K deadlines — 4002 ms
 * of that survives, and 6000 ms survives when each second is fenced — so
 * the earlier reading, that a queued backlog accumulates into one job, is
 * REFUTED. So the unit is the SUBMISSION, and each of this loop's
 * dispatches is one.
 *
 * WHAT THIS NUMBER IS NOT. The same probe saw unfenced INTERVALS lose the
 * device intermittently near 3 s of total queued work with nothing in the
 * kernel log, and an earlier draft of this comment built the bound on
 * that. It is WITHDRAWN: those rows were taken on a machine whose other
 * workloads nobody was tracking, and an intermittent death at a threshold
 * nothing else in the probe shows is what a second process competing for
 * the GPU looks like. The ~2.0 s above survives it — a deadline landing at
 * 2033, 2042 and 2063 ms under three different payloads is not something
 * contention manufactures — but nothing here may lean on the 3 s.
 * `docs/surface-compute-renderer.md` carries the withdrawal, and
 * `scripts/lib/machine-quiet.mjs` is what stops the next such row being
 * believed.
 */
export const SURFACE_COMPUTE_JOB_WATCHDOG_MS = 2000;

/**
 * The margin held under {@link SURFACE_COMPUTE_JOB_WATCHDOG_MS} — 4x,
 * this project's usual watchdog margin, the figure the WebGL arm's strip
 * cap already stands on (`docs/surface-compute-renderer.md` records it as
 * "4.3x under the ~7.5 s i915 watchdog"). Nothing about a GPU deadline is
 * measured precisely enough to spend a factor of two on, and the
 * ceiling itself is one machine's, read once, and a device deadline is
 * not the kind of quantity anyone should spend a factor of two of
 * confidence on.
 */
export const SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN = 4;

/**
 * Dispatches one fence may stand behind whatever they measure — and THIS
 * IS NOT A TUNING CONSTANT, it is a MEASURED BROWSER CEILING.
 *
 * **FIREFOX DIED AT FOUR — and the quantity that killed it is no longer
 * queued.** The first measurement (this repository's AMD RX 7900 XTX on
 * `DISPLAY=:0`, the fence gate's own fixture, production build) lost the
 * device — `Uncaptured WebGPU error: Not enough memory left` — at four or
 * more dispatches behind one `onSubmittedWorkDone`, reproduced at 4 and 6,
 * and shipped this cap at 2. `scripts/webgpu-staging-ceiling.repro.mjs`
 * then settled WHAT dies: not a dispatch COUNT and not the two small
 * writes each one stages (row C, 0/20 dead with them) but `writeBuffer`
 * STAGING held behind the fence — and the frame's own MEGABYTE PREFILL
 * was the app's volume, not the dispatches. `runFrame` no longer stages
 * that prefill: one `seedFrame` dispatch (`surface-de-gpu-helpers.ts`'s
 * `surfaceComputeSeedWgsl`) seeds `color`, `layer` and `states` on the
 * device, and the ray lists that still scale with the raster are bounded
 * per group by {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}, the
 * second closing rule.
 *
 * THE RE-MEASUREMENT THE RAISE WAITED ON, 2026-10: the gate's fixture on
 * Firefox at 640x360 with pinned `?surfacefencegroup=4` and `=6` — the two
 * counts that died — and `=8`, every run clean on the compute engine and
 * a hardware adapter across eight sessions (unlit 4/6/8 twice each, 8 a
 * third time, lit 8 once; fences 55 -> 44-47, settle frame 5006 ->
 * 4307-4517 ms), and the repro's row-C shape extended to a group of EIGHT,
 * 0/20 at ten rounds. So the cap rose to 8 — Chrome's own
 * `SURFACE_STRIP_FENCE_GROUP_MAX`, whose tolerance of eight was already on
 * record — and the smallest stack's is now the bigger number. On a real
 * lane the WORK target governs well under this count; the cap binds on
 * frames of queue-limited slivers, where it is the whole reason they do
 * not fence one at a time. Measured rows: `docs/surface-compute-renderer.md`.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_MAX = 8;

/** Smallest march slice worth its dispatch overhead. */
export const SURFACE_COMPUTE_MARCH_CHUNK_MIN = 4096;

/**
 * THE SMALLEST march dispatch whose per-ray·step reading the throughput
 * sizer may BELIEVE — the sizer's own floor, in RAY·STEPS: every dispatch
 * the sizer sizes carries at least this much work, so the only
 * sub-threshold dispatches are the queue-limited sweep remnants (and the
 * slices safety forces smaller, which the saturation threshold below
 * already excludes). A remnant's work is the deep band's total spread
 * over a few ray·steps, and believing those readings is what ratcheted
 * an earlier cut of this fix into 793 tiny dispatches and a tripled
 * settle (96s -> 250-295s: the EMA read 19-108µs/ray·step off the
 * remnants, collapsed the chunks, and stalled the step ladder).
 *
 * THE THRESHOLD MUST STAY AT THE SIZER'S FLOOR, AND THAT IS A DEADLOCK
 * LESSON, not a tuning choice: a first draft put the threshold at 4x
 * this value while the cold-start EMA still read the 90µs prior — every
 * dispatch the sizer produced was then the 4096-ray × 1-step floor
 * (4096 ray·steps, sub-threshold), every reading was filtered, the EMA
 * froze at the prior, and the frame ground 2124 floor-sized slices for
 * 23s of march GPU. A filter above what the sizer can produce is a
 * filter that never lets the sizer learn.
 */
export const SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS =
  SURFACE_COMPUTE_MARCH_CHUNK_MIN;

/**
 * THE SMALLEST march dispatch whose per-ray·step reading the WATCHDOG
 * CAP may believe — one saturated raster's worth, MEASURED on the
 * pane-scale fold-4D settles (RX 7900 XTX): the same deep bands read
 * ~1.6-3µs/ray·step at 159-316k-ray·step dispatches and 9-45µs at
 * 3-16k-ray·step ones — the per-ray·step cost is a function of WIDTH
 * (occupancy: a 980-ray slice is 16 workgroups on 96 CUs and 83% of the
 * machine idles behind unhidden latency), so a cap fed the small-width
 * readings caps every later slice into the slow regime and holds it
 * there: the first cut of this fix fed the cap a 14-22µs tail reading,
 * the tail's slices collapsed to 4-16k ray·steps, the step ladder
 * stalled, the sweeps tripled, and the settle ran 15x the shipped tail
 * cost (16.2s against 1.1s). At or above this threshold the reading is
 * the band's honest saturated rate — the quantity the cap needs, since
 * the cap's own outputs stay saturated (allowance/worstRate ray·steps is
 * 100k+ at the record's rates) and the fixed point is self-consistent.
 */
export const SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS = 100_000;

/**
 * The driver's job deadline was MEASURED at ~2.0 s on this machine
 * ({@link SURFACE_COMPUTE_JOB_WATCHDOG_MS}) and the fence group's
 * allowance spends it at the project's 4x margin. A march slice's TRUE
 * cost is its width × the band's per-ray·step rate — and the EMA prices
 * the AVERAGE band, so the class that tripped the amdgpu cut five times
 * one evening (a ~1.9M-ray·step mid-sweep slice priced at the cheap
 * bands' 0.2µs EMA landing on the 1.6µs band: 3 s of TRUE work) is
 * invisible to the EMA by construction. This module's answer is a second
 * sizer input, priced at the WORST rate the frame has measured at
 * saturated widths, capping every slice at one allowance of TRUE work.
 * There is no separate budget constant and no overshoot seed: an earlier
 * cut of this fix carried both (budget = allowance / max(seed, o)) and
 * the crush collapsed the widths — the seed priced EVERY frame at 150ms
 * of predicted work (1.5x the settle wall) and the o evidence — a frame
 * MAX over the deep bands' 4-11x lag — held the crush there; lifted to
 * the honesty threshold's own budget it still collapsed the tail's
 * widths 14x. The worst-rate cap bounds the same dispatches in TRUE
 * units at the widths they will run at, and the pass target (250ms)
 * stays the sizing target, byte-identical to the shipped loop wherever
 * nothing has been measured yet.
 */

/** Conservative pre-measurement guess of march cost per ray·step (µs) —
 * sizes the very first slice of a frame; the measured EMA takes over from
 * the second slice on. ~8.7µs/ray·step measured far-field on Iris. */
export const SURFACE_COMPUTE_INITIAL_RAY_STEP_US = 10;

/**
 * March slice sizing: how many rays one dispatch may advance by `steps`
 * DE steps, from the measured per-ray·step EMA — the bound that keeps a
 * FULL-RESOLUTION settle's submissions bounded (a 921k-ray raster at
 * ~9µs/ray·step would otherwise hand the driver an ~8s pass). Pure so
 * the bound is unit-tested.
 *
 * THE BUDGET, THE CAP AND THE FLOOR, each in the unit it is honest in:
 *
 * - `budgetMs` — the pass target: the EMA prices the AVERAGE band, and
 *   the sizing target is a throughput choice. The shipped loop's
 *   `SURFACE_COMPUTE_PASS_TARGET_MS`, unchanged.
 * - `worstRayStepUs` — the frame's worst MEASURED per-ray·step cost AT
 *   SATURATED WIDTHS
 *   ({@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS}) — caps the
 *   slice at one fence-group allowance of TRUE work,
 *   `allowanceUs / (steps × worstRate)` rays. The driver cuts the worst
 *   SUBMISSION, not the mean one, and the EMA prices the average band —
 *   the class that tripped the amdgpu cut five times one evening was a
 *   ~1.9M-ray·step mid-sweep slice priced at the cheap bands' 0.2µs EMA
 *   landing on the 1.6µs band: 3 s of TRUE work, invisible to the EMA by
 *   construction. Zero (nothing measured yet) leaves the cap unbound and
 *   this function byte-identical to the shipped sizer.
 * - The dispatch-overhead floor raises a slice up to
 *   `SURFACE_COMPUTE_MARCH_CHUNK_MIN` RAYS — the occupancy floor: a
 *   128-ray slice is 2 workgroups on 96 CUs and 98% of the machine idles
 *   behind unhidden latency, which is why the floor is in RAYS and not
 *   in ray·steps — and YIELDS TO SAFETY: a floor past the worst-rate
 *   bound would size the very dispatch the cap exists to bound (the
 *   shipped floor's 4096-ray × 32-step minimum was 131k ray·steps —
 *   1.7 s of TRUE work on the 13.2µs band the record's tails measured).
 *
 * THE HONESTY COUPLING is why the two thresholds differ
 * ({@link SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS} for the EMA,
 * {@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS} for the cap):
 * the per-ray·step rate is width-dependent, so the cap must be fed
 * saturated-width readings only, while the EMA must hear every honest
 * reading or it freezes at the cold prior and the sizer never learns —
 * the two failure modes an earlier cut of this fix demonstrated in that
 * order.
 */
export function marchChunkFor(
  emaUsPerRayStep: number,
  steps: number,
  budgetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  worstRayStepUs = 0,
): number {
  const stepCount = Math.max(1, steps);
  const denom = Math.max(1e-3, emaUsPerRayStep * stepCount);
  const rays = Math.floor((budgetMs * 1000) / denom);
  const worst = Math.max(1e-3, worstRayStepUs);
  const safeChunk = Math.floor(
    (surfaceComputeFenceGroupAllowanceMs() * 1000) / (stepCount * worst),
  );
  return Math.max(
    Math.min(SURFACE_COMPUTE_MARCH_CHUNK_MIN, safeChunk),
    Math.min(rays, safeChunk),
  );
}

/** HIT shade batch ceiling — the capacity ladder's saturation point and the
 * width's hard stop. Hit-only since the free/hit drain split: the FREE
 * queue has no cost model to cap (see the free-batch comment in
 * `runFrame`), and one constant standing for both queues is what let a
 * MEAN over them be read as a finding.
 *
 * IT SAT AT 4096 FROM BIRTH AND THAT VALUE WAS A DELIBERATELY DECLINED
 * HEADROOM, not a finding: the free-drain work's own record measured
 * `lens3`'s batches pinned at it costing 66 ms against a 250 ms budget —
 * the model would have asked ~15000 hits — and left it, because the cap is
 * the last absolute stop on the model being WRONG and raising it "is a
 * separate safety argument with its own measurements (a batch is only as
 * safe as the multiple by which an unmeasured band can exceed the measured
 * one)". That argument exists now, and it is {@link shadeBandHitCap}: the
 * width's ceiling is no longer this constant alone but this constant
 * clamped by the frame's own measured worst per-eval march rate, so the
 * unmeasured band's product `width × marginal` stays under the shade
 * dispatch ceiling at any width this constant allows. With that bound in
 * place the 4096 value is what the immersed regime's measurements paid for
 * keeping: a pane whose every ray hits (a camera inside the drawn solid —
 * the sphere-less sphaira families' ordinary zoom, any deep dolly one
 * family over) shades ~2.07M hits per supersampling pass at ≤4096 hits per
 * dispatch, ~507 hit dispatches each paying its ~1.2 ms submission wall
 * against 0.3 ms of GPU work, and the 1080p settle ran 9.4 s against
 * 3.7 s at 65536 (MEASURED on the AMD RX 7900 XTX, 2026-10-14, the
 * `?surfaceshadehits` A/B: 16384 → 4.4 s, 65536 → 3.7 s, 262144 → 3.45 s,
 * the last already march-floored). The finite control pays the same in the
 * same regime, so the raise is the renderer's, not the family's.
 *
 * 65536 AND NOT 262144: the extra 7% rides a wider first-encounter
 * exposure for no measured settle gain, and the band ceiling's cliff
 * argument prices every width this constant allows — a smaller constant is
 * the same argument with more margin. */
export const SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH = 65536;

/**
 * THE WIDTH'S BAND CEILING — the safety argument the 4096 cap used to be
 * alone. The cap bounds a dispatch whose batch the model MISPRICED: the
 * queue's raster-ordered drain means a cheap band (ground-plane terminals
 * shading analytically, a shallow field) can drive the capacity ladder's
 * honest climb far past the width an expensive band later in the same
 * queue can afford, and one dispatch then pays `width × the band's true
 * marginal` with no measurement behind it. The shipped 4096 priced that
 * product at the record's worst band (~390 µs/hit, mandelboxKifs on Iris)
 * at ~1.6-2 s — the accepted boundary, measured survived. 65536 would
 * price it at 25 s, past every watchdog on record. So the ceiling is now
 * a FUNCTION of the one instrument that sees the expensive band BEFORE the
 * shade queue does: the march lane's worst measured per-ray·step cost at
 * saturated widths (`marchWorstRayStepUs`, the same frame, reset with the
 * march EMA). The shade chain is the same DE at the same query field — a
 * hit's cost is its probe taps' evals, and the march crossed every band
 * the drain will shade — so the product stays bounded:
 *
 *     width ≤ SHADE_CEILING / (BAND_EVALS_BOUND × worstRayStepUs)
 *     cliff  = width × marginal ≤ width × BAND_EVALS_BOUND × worstRayStepUs
 *            ≤ SHADE_CEILING
 *
 * with BAND_EVALS_BOUND the conservative wall-normalized evals per hit:
 * the shade chain's own eval budget (shadow 32 steps + normal/AO taps ≈
 * 44-64 evals at the full tier) times the shadow-corridor margin (a
 * shadow ray may traverse bands the primary rays never crossed — the one
 * hole a march reading cannot close), together 4096. The record's scenes
 * sit far inside it: marginal/worstRayStep measures 130-600 (mandelboxKifs
 * ~195, the sphaira ~600, kaleido4 ≤65), so the bound's product holds with
 * ~7x margin, and the RESIDUAL is stated, not hidden: a scene whose shade
 * bands cost more than 4096× the march's worst saturated per-eval rate can
 * still land one bad dispatch — the constant prices that risk at the same
 * ~2 s the shipped 4096 cap accepted, now across every width instead of
 * only below 4096.
 *
 * THE FLOOR. `shadeBandHitCap` never returns less than
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR} — the legacy 4096 — so no
 * scene's width shrinks below what shipped before the raise: the heaviest
 * recorded scenes' widths are byCost- or ladder-bound below it and their
 * behavior is byte-identical, while the floor only ever LIFTS the ceiling
 * the band argument would otherwise impose on them.
 */
export const SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND = 4096;

/** The band ceiling's floor — the hit cap the first four months shipped,
 * kept as the width's lower bound so the band argument can never shrink a
 * scene's width below its shipped behavior. See
 * {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND}. */
export const SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR = 4096;

/**
 * The hit-shade width's band-aware ceiling, from the march lane's own
 * worst measured per-ray·step rate — see
 * {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND} for the argument and its
 * stated residual. `worstRayStepUs` of 0 (nothing measured yet) returns
 * the hard cap: the capacity ladder paces the climb out of the cold model
 * through measured doublings, which is the same first-encounter bound the
 * 4096 cap provided, at ladder speed instead of by decree. Pure so the
 * bound is unit-tested.
 */
export function shadeBandHitCap(worstRayStepUs: number): number {
  const worst = Math.max(worstRayStepUs, 1e-6);
  const ceiling =
    (SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000) /
    (SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND * worst);
  return Math.max(
    SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR,
    Math.min(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH, Math.floor(ceiling)),
  );
}

/** First hit-batch CAPACITY of a frame — deliberately minimal: even at
 * the worst per-hit cost measured on Iris (~250 ms full-width probes at a
 * near-surface silhouette), one workgroup's worth of hits stays well
 * under the ~7.5 s i915 watchdog while the frame's first measurements
 * come in (the wall doesn't scale with batch size inside a workgroup —
 * see {@link shadeHitBatchSize}). Floored at
 * {@link SURFACE_COMPUTE_WORKGROUP_SIZE} rather than lower: starting
 * below one workgroup couldn't reduce per-submission wall either, and it
 * only kept the first hit batches measuring in the degenerate regime that
 * fed the old floor's trapdoor.
 *
 * THIS IS ALSO THE WHOLE COST PRIOR. A frame opens with an EMPTY cost
 * model ({@link ShadeHitCost} zeroed) rather than a pessimistic per-hit
 * guess, because a prior on top of this cap could only make the first
 * batches smaller than one workgroup — which the floor forbids anyway —
 * while costing the frame a long climb back out of it (the old 20 ms/hit
 * prior decayed at 0.4 per dispatch and held ~7 dispatches at the floor
 * before the measurements it was guarding against could speak).
 * The cap ladder is the first-encounter bound; the model is the sizer. */
export const SURFACE_COMPUTE_SHADE_HIT_CAP_START =
  SURFACE_COMPUTE_WORKGROUP_SIZE;

/** Hard ceiling (ms) on the PREDICTED TOTAL cost of one hit dispatch —
 * where {@link shadeHitAllowanceUs}'s latency-bound allowance stops
 * buying hits. 3.75x under the ~7.5 s i915 preemption watchdog, and the
 * frame presents and re-checks its wall budget between dispatches, so
 * being generous here costs at most one dispatch of added cancel latency
 * on a pose about to be abandoned.
 *
 * IT SITS AT 2 s AND NOT 1 s FOR A MEASURED REASON. A ceiling on the
 * total necessarily squeezes the allowance to nothing as the intercept
 * approaches it — the intercept is measured, not chosen, so the only
 * lever left is refusing to put hits in a dispatch that is going to cost
 * that much anyway, which is the settle-park trapdoor rebuilt inside its
 * own replacement. That squeeze has to sit OUTSIDE the range real scenes
 * measure in, and mandelboxKifs — the hardest scene this project has —
 * measures its intercept between 430 and 960 ms. At 1 s the squeeze bit
 * that scene directly (its allowance fell to 38 ms and the sizer floored
 * at one workgroup while a 500-hit batch would have cost 4% more); at 2 s
 * it does not bite until a dispatch's FIXED cost alone is a watchdog
 * conversation, where declining to add work is the right
 * answer rather than a trapdoor. */
export const SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS = 2000;

/**
 * How much MARGINAL work one hit dispatch may carry per unit of the fixed
 * cost it is going to pay anyway — the middle term of
 * {@link shadeHitAllowanceUs}, and the dial that sets the hit batch width
 * on every scene whose fixed cost is worth more than an eighth of the pass
 * target.
 *
 * READ IT AS A WIDTH, NOT AS AN EFFICIENCY, because that is what it is.
 * {@link nextShadeHitCost} preserves `interceptUs = PIVOT · marginalUs`
 * wherever its clamps do not bind — see the proof in that function's doc
 * — so in this branch `allowance / marginal` is `this constant × PIVOT`
 * and nothing about the scene survives into the answer. At 1, which is
 * what the two-term model shipped, that is 512 hits on every scene in the
 * project; at 7 it is 3584. Read as an UPPER BOUND: the marginal's decay
 * floor takes the ratio below the pivot whenever a dispatch measures
 * under half its prediction, which a queue-limited sliver reaches
 * routinely, and the width then lands under it — the shipped kaleido4
 * settle reports 3583 at its widest and a 2464 mean. That is the same
 * non-answer about the scene from a different arbitrary number, and it
 * errs narrow.
 *
 * SEVEN, MEASURED (real Iris Xe / Mesa 25.2.8, kaleido4 — two maps at
 * kaleidoscope order 6 — 1024x640, production build, identity rotor, one
 * fresh session per cell, hit batch FORCED via `?surfaceshadehits=N` so
 * the width is independent of the model under test). One settle frame
 * shades the same ~32.3k hits at every width, so ms/frame is the
 * comparison:
 *
 *     width      64     256     512    1024    3690   10764
 *     ms/disp   287     313     321     336     395     947
 *     ms/frame  144594  39661   20503   10756   3452    2841
 *     settle    —       —       180.1s  100.1s  40.2s   35.0s
 *
 * A 168x width buys 3.3x the dispatch: the fit over all six widths is
 * `283.1 ms + 64.8 µs/hit`, so at the shipped 512 NINETY PER CENT of every
 * hit dispatch was fixed cost. 7 lands the width at 3584, which is where
 * that curve stops paying — 3690 measured 40.2 s against 10764's 35.0 s,
 * a further 13% for 2.4x the worst dispatch (441.7 ms against 1371.1 ms).
 * AND THE WORST DISPATCH DOES NOT GROW at 7: 441.7 ms against the shipped
 * width's own 397.3 ms, on a scene whose settle fell 4.5x, which is the
 * watchdog question a mean cannot answer.
 *
 * WHAT THE FIXED COST IS, since it is 283 ms rather than a submission's
 * ~1.15 ms: a hit dispatch's wall is its DEEPEST ray's shading chain —
 * ~40 zero-cutoff on-surface DE evals in series — and at kaleidoscope
 * order 6 one such eval is a deep sector-swept beam descent. Lanes run in
 * parallel across EUs, so until the batch is wide enough to fill the
 * machine that chain IS the dispatch. 512 hits is 8 workgroups on a 96-EU
 * part; it does not come close.
 *
 * WHY NOT WIDER STILL, and the answer has TWO halves. The
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} term already aims a
 * genuinely expensive scene at the ceiling, and this term must not turn a
 * dispatch into a watchdog conversation on a scene nobody has measured.
 * The other half used to be that `7 · PIVOT` = 3584 sat within 14% of the
 * 4096 the hit cap then shipped, so the cap was the next binding
 * constraint and these two dials stopped meaning what their comments say
 * past it. That collision is gone — the cap is 65536 and its safety
 * argument moved into {@link shadeBandHitCap}'s band ceiling — but the
 * width dial still stops paying at 7: the measured curve above is the
 * whole of that record, and the cap's raise changed nothing about where
 * THIS constant's knee sits. 8·intercept is the predicted total here, so
 * the ceiling still binds first wherever the fixed cost alone exceeds
 * 250 ms — and `mandelboxKifs`, the hardest scene in the project, sits
 * exactly on that boundary. Its own measurement (800x520, a 150 s fixed
 * window, since it does not settle): 387.3 -> 1299.9 hits/s, 3.36x, at a
 * worst dispatch of 2056.5 ms against the old width's 1744.5 — the
 * ceiling's number rather than this constant's, 2.8% over its predicted
 * 2000 ms and 3.6x under the ~7.5 s i915 watchdog.
 */
export const SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST = 7;

/** How far the per-hit MARGINAL estimate may fall on one measurement — a
 * halving, matching the capacity ladder's own doubling rate.
 *
 * The model's optimism needs a rate limit for the same reason its width
 * does. `nextShadeHitCost` clamps the marginal at zero, and zero means
 * FREE: the sizer then asks for the whole capacity on the strength of one
 * cheap dispatch. That is reachable — a wide batch of ground-plane
 * terminals (the ground plane queues them WITH the hits, and they shade
 * analytically) landing on a model converged to expensive fold hits reads
 * as exactly that surprise — and it is the probe-width lesson's "a cheap
 * run inflates the capacity a hit band then pays" re-opened one level up,
 * in the cost model rather than in the queue. Halving bounds the next
 * batch at twice the last, which is the rate the capacity ladder already
 * enforces, and it costs nothing measured: the marginal's per-dispatch
 * moves during a real convergence are a few percent (169.9 -> 159.9 µs
 * over the whole
 * boxfold-pair climb). */
export const SURFACE_COMPUTE_SHADE_MARGINAL_DECAY = 0.5;

/** Batch width at which one hit-dispatch measurement is half about the
 * per-dispatch INTERCEPT and half about the per-hit MARGINAL cost — the
 * attribution pivot in {@link nextShadeHitCost}. 512 = eight workgroups,
 * which is where the two-term model measured the cost-vs-width curve
 * still flat on Iris Xe (87.2 -> 136.2 ms per dispatch while hits per
 * dispatch rose ~11x): below it a measurement is nearly all fixed cost,
 * above it the marginal term is what moved.
 *
 * IT IS ALSO THE UNIT THE HIT BATCH WIDTH IS COUNTED IN, which is not
 * what the paragraph above would lead anyone to expect and is worth
 * knowing before touching it: {@link nextShadeHitCost} preserves
 * `intercept = this · marginal` wherever its clamps do not bind (proof
 * there), so {@link shadeHitAllowanceUs}'s middle term hands
 * {@link shadeHitBatchSize} up to
 * `SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST` times THIS number of hits.
 * Moving the pivot moves the shipped batch width by the same factor — a
 * second dial on the same quantity, and the one whose doc comment does
 * not say so — until the width reaches
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, past which moving it does
 * nothing (the cap was 4096 when this was written, so that crossover sat
 * at a pivot of 585; it now needs 128). Change the other one. */
export const SURFACE_COMPUTE_SHADE_COST_PIVOT = 512;

/**
 * The hit-shade cost model: `cost(n) = intercept + n·marginal`, in µs,
 * for a dispatch of `n` HIT rays.
 *
 * The two terms are physically different things and conflating them is
 * the defect this type exists to name. `interceptUs` is what a dispatch
 * costs before any width — the batch's DEEPEST ray, since lanes run in
 * parallel across EUs, so a 16-hit batch and a 512-hit batch of the same
 * scanline band cost about the same. `marginalUs` is what each extra hit
 * adds once past that. The model's own run measured the intercept at ~88
 * ms and the marginal at ~0.15 ms/hit on the boxfold pair: dividing a
 * whole submission's time by its ray count called that 5.2 ms PER HIT at
 * n=16, the sizer divided the pass target by the inflated number, picked
 * another small batch, and re-measured the same inflation — the
 * settle-park trapdoor at every width below the occupancy knee rather
 * than only at n=1.
 */
export interface ShadeHitCost {
  /** Fixed per-dispatch cost (µs), independent of batch width. */
  interceptUs: number;
  /** Added cost (µs) per hit beyond the intercept. */
  marginalUs: number;
}

/** A frame opens knowing nothing: both terms zero, so
 * {@link shadeHitBatchSize} asks for everything and
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_START} hands it one workgroup.
 * See that constant for why there is no pessimistic prior any more. */
export function initialShadeHitCost(): ShadeHitCost {
  return { interceptUs: 0, marginalUs: 0 };
}

/**
 * GPU time (µs) one hit dispatch may spend on MARGINAL work — hits — on
 * top of the intercept it is going to pay whatever its width.
 *
 * `max(pass target − intercept, K · intercept)`, and never more than
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} leaves. Below the
 * knee that is the room left inside the pass target (a ~25 ms intercept
 * leaves ~225 ms of hits to buy). Above it, it is the whole point of the
 * two-term model — spend on hits in proportion to the fixed cost already
 * being spent: a dispatch whose intercept alone is 400 ms cannot be made
 * cheaper by shrinking it, so refusing to widen it past the pass target
 * buys no safety and costs an order of throughput (64 hits for 432 ms
 * against 800 hits for 800 ms — the same work ~12x faster).
 *
 * K IS {@link SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST} AND IT IS A
 * WIDTH, not a ratio the scene has any say in — see that constant for the
 * identity that makes it one, and for the measured table that picked 7.
 * The model as first shipped used 1, which held every scene in the
 * project at 512 hits per dispatch and, on the one measured here, made
 * 90% of every hit dispatch fixed cost.
 *
 * THE CEILING TERM IS THE ONE PLACE THIS CAN STILL SHRINK, and where it
 * sits is the whole of its safety argument — see that constant. It now
 * binds from a fixed cost of 250 ms up rather than 1 s, so the scenes
 * whose dispatches are genuinely expensive are aimed at the ceiling
 * itself, which is the widest thing that was ever safe to ask for.
 *
 * `measuredWorkUs` extends the allowance for a width the throughput trial
 * has reached or will test. The same dispatch ceiling applies.
 *
 * `targetMs` and `ceilingMs` default to the unlit hit lane's. The LIT lane
 * passes its own ({@link surfaceComputeLightingAllowanceUs}) and keeps the
 * same shape, the middle term included, which is the point of passing them
 * rather than restating the formula: that lane once had the target branch
 * alone and floored at one workgroup.
 */
export function shadeHitAllowanceUs(
  interceptUs: number,
  targetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
  measuredWorkUs = 0,
): number {
  return Math.max(
    0,
    Math.min(
      ceilingMs * 1000 - interceptUs,
      Math.max(
        targetMs * 1000 - interceptUs,
        SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST * interceptUs,
        measuredWorkUs,
      ),
    ),
  );
}

/** What a hit dispatch sized against {@link shadeHitAllowanceUs} is
 * predicted to cost in total (µs) — the number the capacity ladder judges
 * the measurement against, since a threshold has to be the number the
 * sizer aimed at. Same lane parameters as the allowance. */
export function shadeHitBudgetUs(
  interceptUs: number,
  targetMs = SURFACE_COMPUTE_PASS_TARGET_MS,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
  measuredWorkUs = 0,
): number {
  return (
    interceptUs +
    shadeHitAllowanceUs(interceptUs, targetMs, ceilingMs, measuredWorkUs)
  );
}

/**
 * THE ONE CHOKEPOINT between a measured WALL dispatch and every SIZING
 * decision: the wall time with the session's own fence round-trip taken
 * out, so a per-fence constant cannot be read as the cost of the work
 * behind it. On the GPU currency (the pass-duration instrument, engaged
 * where {@link SURFACE_COMPUTE_TS_FENCE_COST_MS} allows) this function is
 * not consulted at all — the sizers read the passes' own device
 * durations, which contain no fence to subtract; the wall fallback below
 * is for the instrument's absence, and everything in this doc is that
 * path's record.
 *
 * WHY IT EXISTS. The frame loop times its dispatches across its own
 * `device.queue.onSubmittedWorkDone()`, so the fence latency is inside
 * the number (one fence per GROUP of them, since grouping — see
 * {@link surfaceComputeFenceGroupSize}). MEASURED on one real AMD RX 7900 XTX, hardware adapters
 * confirmed in both browsers: a fenced null dispatch costs 100.960 ms in
 * Firefox against 3.265 ms in Chrome — Firefox's round 100 ms suggesting
 * the promise resolves on a polling tick, so the price is per fence
 * whatever sits behind it. Fed raw to the CAPS, which compare a TOTAL
 * dispatch time against a budget, that constant is fatal rather than
 * merely wasteful — and THE TWO LADDERS FAIL DIFFERENTLY, said here
 * because a first draft of this comment had them failing the same way.
 * The LIT one quarters: no Firefox dispatch comes in under
 * {@link nextLightingRayCap}'s 50 ms target, so `Math.floor(cap / 4)`
 * walks it down to {@link SURFACE_COMPUTE_WORKGROUP_SIZE} and pins it
 * there for the life of the session. The UNLIT hit ladder cannot be
 * quartered by a fence this size at all — {@link nextShadeBatchSize}
 * quarters past `budgetMs * 2` and {@link shadeHitBudgetUs}'s own floor
 * is {@link SURFACE_COMPUTE_PASS_TARGET_MS}, so that would take a fence
 * over 250 ms — it STALLS instead: a dispatch that fit its budget reads
 * over it, the capacity never doubles, and the whole drain runs at
 * {@link SURFACE_COMPUTE_SHADE_HIT_CAP_START}. Either way one full-pane
 * pass turns Chrome's few hundred dispatches into tens of thousands,
 * each paying another ~100 ms.
 *
 * THIS IS `strip-planner.ts`'S `SURFACE_STRIP_SYNC_TAX_MS` ONE ENGINE
 * OVER, and that file's record says a flat subtraction was not enough on
 * its own there — a single ms/px term absorbs whatever fixed cost the
 * constant under-states, a one-way ratchet into a 1 px absorbing state.
 * The compute arm's answer is narrower because the shape is: the hit
 * queue ALREADY carries the two-term model that file had to grow
 * ({@link nextShadeHitCost}), so the residue lands in the intercept and
 * sizing reads the marginal alone. The march's own model is single-term
 * (µs per ray·step) and does absorb it, but shrinking dilutes nothing
 * there — {@link SURFACE_COMPUTE_MARCH_CHUNK_MIN} floors the slice, and a
 * bigger slice spreads the same residue over more ray·steps, so the term
 * FALLS as the chunk grows instead of ratcheting.
 *
 * THE FLOOR IS ZERO, so the case to be careful of is an OVER-stated
 * `fenceMs`, and the pacing that bounds it is weaker than it first looks:
 * the two capacity ladders may only double per dispatch, but a calibrated
 * {@link nextShadeHitCost} reads this number directly and the ladder
 * above it then binds nothing, so on that path the only rate limit is
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY}'s halving per update. That
 * is why {@link surfaceComputeFenceRoundTripMs} takes the MINIMUM of its
 * probes rather than their middle: the error belongs on the
 * under-subtracting side, which costs throughput and nothing else. Under
 * a polling-tick fence the subtraction under-states what it removes
 * anyway (a dispatch is charged the tick it lands in, less one whole
 * tick), so the residue is bounded by one fence quantum. The march's
 * single-term EMA carries 0.6 of its previous value, so even a run of
 * under-fence measurements needs ~18 slices to walk the chunk sizer out
 * to its guard. Pure so the clamp is unit-tested.
 */
export function surfaceComputeDispatchWorkMs(
  wallMs: number,
  fenceMs: number,
): number {
  return Math.max(0, wallMs - fenceMs);
}

/**
 * HOW MUCH WORK ONE FENCE INTERVAL MAY STAND BEHIND: the smaller of what
 * the fence-tax trade ASKS for ({@link SURFACE_COMPUTE_FENCE_GROUP_MS})
 * and what the driver's job deadline ALLOWS
 * ({@link SURFACE_COMPUTE_JOB_WATCHDOG_MS} at
 * {@link SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN}).
 *
 * IT CHANGES NOTHING TODAY, AND THAT IS DELIBERATE. The allowance is
 * 2000/4 = 500 ms and the shipped target is 300 ms, so the `Math.min`
 * picks the target and every group this renderer sizes is the group it
 * sized before the bound existed. A constant that binds nothing is still
 * worth writing down when the thing it bounds is a device reset: the
 * point is that {@link SURFACE_COMPUTE_FENCE_GROUP_MS} can no longer be
 * RAISED — by a session tuning the fence tax, which is a throughput
 * decision and looks like one — past the measured ceiling without
 * something refusing it. The trade that sets the target has no term for
 * the watchdog in it at all, so left alone it would cross that ceiling
 * silently, and the failure is not a slow frame but a Surface renderer a
 * compute-only session cannot get back.
 *
 * WHY THE INTERVAL AND NOT THE DISPATCH, now that the interval's own
 * death is withdrawn. The measurement says the watchdog's unit is the
 * SUBMISSION, and each of this frame's dispatches is its own submission,
 * so a group of any size is safe on the measurement alone. Bounding the
 * GROUP is CONSERVATISM, not a second finding: the host cannot see how
 * much of its queued backlog the driver takes as one busy period, and a
 * group is at most {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} dispatches, so
 * holding the group holds every member well under the deadline whichever
 * way that goes. It costs nothing to be wrong in this direction. Pure so
 * the clamp is unit-tested at a raised target the module does not ship.
 */
export function surfaceComputeFenceGroupAllowanceMs(
  groupMs = SURFACE_COMPUTE_FENCE_GROUP_MS,
): number {
  return Math.min(
    groupMs,
    SURFACE_COMPUTE_JOB_WATCHDOG_MS / SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN,
  );
}

/**
 * HOW MANY DISPATCHES ONE FENCE MAY STAND BEHIND, from the only evidence
 * that means anything here: what a dispatch of this LANE was last MEASURED
 * to cost, with its fence taken out.
 *
 * IT IS NOT A PREDICTION, and that is the correction this function's own
 * first draft needed. Both schedulers SIZE a dispatch to hit a target —
 * {@link marchChunkFor} divides the pass target by the per-ray·step EMA,
 * {@link shadeHitBatchSize} divides the hit allowance by the marginal — so
 * a dispatch's model-predicted cost is that target BY CONSTRUCTION and
 * carries no information at all. MEASURED on Firefox at 640x360: every
 * march slice of a settle predicted exactly 250.0 ms while measuring
 * 26-29 ms of fence-free work, so a group sized off the prediction closed
 * at two dispatches on a lane where eight were affordable.
 *
 * SO THE INPUT IS THE LANE'S RUNNING MAXIMUM per-dispatch work this frame,
 * doubled to price the queued cancellation debt — this is
 * `surfaceComputeLightingFenceGroup` from the removed participating
 * medium, constant for constant, and its reasoning holds unchanged: a
 * running MAX can only ever be raised by a later, slower dispatch, which
 * is the safe direction for a decision about how much work to queue. The
 * maximum is per FRAME, so an expensive band cannot pin the group size for
 * a session.
 *
 * `null` — no dispatch of this lane has come back yet — returns 1: THE
 * PILOT. No group is built on a cost this frame has not measured, so a
 * cold or badly scaled lane misprices at most one dispatch's worth of
 * queued work rather than {@link SURFACE_COMPUTE_FENCE_GROUP_MAX}.
 *
 * `remainingMs` is the CALLER's ceiling — the time before the next
 * progressive present falls due, or before the frame budget cuts,
 * whichever is nearer. Queued work is present debt as well as
 * cancellation debt: the screen has to keep developing through a long
 * drain and a budget cut has to be able to land, so a caller with nothing
 * left to spend gets a group of one, which is the pre-grouping loop
 * exactly. Pure so all three bounds are unit-tested.
 */
export function surfaceComputeFenceGroupSize(
  peakDispatchWorkMs: number | null,
  remainingMs = Infinity,
  maxDispatches = SURFACE_COMPUTE_FENCE_GROUP_MAX,
): number {
  if (
    peakDispatchWorkMs === null ||
    !Number.isFinite(peakDispatchWorkMs) ||
    peakDispatchWorkMs < 0
  ) {
    return 1;
  }
  return Math.max(
    1,
    Math.min(
      maxDispatches,
      Math.floor(
        // The work target, already held under the driver's own job
        // deadline (surfaceComputeFenceGroupAllowanceMs), against
        // whatever the CALLER has left to spend.
        Math.min(surfaceComputeFenceGroupAllowanceMs(), remainingMs) /
          Math.max(0.01, 2 * peakDispatchWorkMs),
      ),
    ),
  );
}

/**
 * THE SECOND WAY A FENCE GROUP CLOSES: the bytes it has STAGED. A group
 * closes once what it has put through `queue.writeBuffer`/`writeTexture`
 * since its last fence — params blocks, ray lists, the frame's own uniforms
 * and textures, anything — reaches this, whatever the dispatch count or the
 * measured work would still allow.
 *
 * WHY BYTES. The app-free repro's rows, twenty reps a cell on Firefox
 * (`docs/surface-compute-renderer.md`, "It is a VOLUME, not a count"): C,
 * four dispatches staging two 16 KB writes each, dies 0/20; D, the same
 * group plus 8 MB, 7/20; E, that 8 MB behind a group of ONE, 0/20; F, 32 MB
 * across four dispatches, 13/20. Staged volume held behind one fence is
 * the killer. The device seed removed the frame prefill but not the ray
 * lists: a march slice's list and the shade FREE queue, which drains whole
 * (3.7 MB at 1280x720), both still scale with the raster. This bound is
 * what should let {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} rise safely at
 * any raster.
 *
 * IT ONLY EVER MAKES A GROUP SMALLER, NEVER EMPTY, AND SKIPS NO FENCE: a
 * dispatch whose own writes pass the ceiling still goes out, as a group of
 * one (row E). 1 MiB keeps the grouping the raised count cap was measured
 * with — eight 16 KB dispatches are 13% of it — while sitting far below
 * row D's 8 MB.
 * What no group rule can fix is row G: one dispatch whose OWN list is tens
 * of megabytes (4K-class rasters) stages that much behind its own fence.
 */
export const SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES = 1 << 20;

/**
 * Must the open fence group close before `nextBytes` more are staged —
 * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}'s rule. Asked twice per
 * dispatch: BEFORE staging its writes (`nextBytes` = its params block plus
 * ray list), so a big write never joins a group already holding staging;
 * and AFTER submitting it (`nextBytes` = 0), so a group that has reached
 * the ceiling closes at once. An EMPTY group never closes, which is what
 * sends an oversized dispatch out alone. Pure so the rule is unit-tested.
 */
export function surfaceComputeFenceGroupStagedFull(
  groupDispatches: number,
  stagedBytes: number,
  nextBytes = 0,
  ceilingBytes = SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
): boolean {
  return groupDispatches > 0 && stagedBytes + nextBytes >= ceilingBytes;
}

/**
 * THE PRESENT-COST EMA one new measurement folds into: the first
 * measurement ADOPTS fully (a stale-zero seed must not hold a ~200 ms
 * present to the shipped 500 ms cadence — one over-frequent present is the
 * defect the policy exists to stop), later ones average at 0.5 so the
 * interval readapts within two presents after a raster change (a preview's
 * cheap presents pull it back to the base; a settle's expensive ones
 * stretch it again). Pure so the adoption rule is unit-tested.
 */
export function surfaceComputePresentCostEma(
  prev: number,
  measured: number,
): number {
  return prev === 0 ? measured : prev * 0.5 + measured * 0.5;
}

/**
 * THE INTERVAL the frame's measured present cost calls for, against
 * {@link SURFACE_COMPUTE_PRESENT_SHARE_MAX}: the shipped cadence until a
 * present's cost would exceed the share's slice of the completion-to-
 * completion period (period = interval + cost, so share = cost / period),
 * then `cost·(1−share)/share` — 4× the measured cost at the shipped 0.2.
 * The interval NEVER SHRINKS below the base, so a cheap present (a
 * preview's, an unlit one) leaves the shipped cadence byte for byte, and a
 * mid-frame raster change readapts through the EMA in two presents. Pure
 * so the share arithmetic is unit-tested.
 */
export function surfaceComputePresentInterval(
  baseMs: number,
  presentCostMs: number,
): number {
  const s = SURFACE_COMPUTE_PRESENT_SHARE_MAX;
  return Math.max(baseMs, (presentCostMs * (1 - s)) / s);
}

/**
 * THE PER-DISPATCH SHARE of one fence group's fence-free work: an EQUAL
 * split, said out loud because a group measures ONE time for N pieces of
 * work and every capacity ladder below still judges a single dispatch
 * against a budget.
 *
 * WHY EQUAL IS THE RIGHT SPLIT FOR A LADDER. The alternative — split by
 * each member's predicted cost — asks the model to say which member was
 * expensive, which is precisely what the group did not measure; it would
 * make the evidence a restatement of the prediction. An equal split
 * claims nothing beyond the group's own average, and both ladders are
 * coarse instruments (a doubling, or a quartering past twice budget) that
 * an average serves honestly. The members of a group are also nearly
 * always the same width — a drain sizes every batch from the same sizer
 * state, a sweep slices from the same EMA — with the queue-limited tail
 * the one exception, and the queue-limited rule already forbids THAT
 * member from growing a capacity.
 *
 * WHAT DOES NOT USE THIS. The two-term cost model does not need a share
 * at all: {@link nextShadeHitCost} takes the group's dispatch COUNT and
 * fits `d·intercept + N·marginal` to the one measurement, which is exact
 * at any mix of widths. And the march's per-ray·step EMA reads the
 * group's aggregate rate (its work over its total ray·steps), which is
 * what one dispatch of the same total rays would have given. So the equal
 * split is the ladders' number alone — it is not a general attribution
 * rule, and nothing here should grow into one.
 *
 * AND THE EQUAL SPLIT IS THE WALL CURRENCY'S TOOL ALONE. When the
 * pass-duration instrument is live every member carries its OWN measured
 * begin-to-end on the device — the group no longer measures one time for N
 * pieces — so the ladders judge each member's own duration and this split
 * is used only for the wall column of the trace (a fence the frame really
 * waited on is still time the frame really spent) and as the fallback
 * currency where the instrument is absent. Equal remains the WALL
 * attribution; it is no longer a stand-in for evidence.
 */
export function surfaceComputeGroupDispatchMs(
  groupWorkMs: number,
  dispatches: number,
): number {
  return groupWorkMs / Math.max(1, dispatches);
}

/**
 * THE GROUP'S GPU-SIDE CURRENCY, or `null` when the instrument's reading
 * must not be believed. `null` is the wall currency's cue:
 * `flushGroup` then sizes from the fence-subtracted wall share exactly as
 * it always has, and every consumer below (`nextShadeHitCost`, the two
 * capacity ladders, the march EMA, the group-size peaks) is written to
 * take either number without knowing which currency produced it.
 *
 * Null in three cases: no readings (the group's members were not all
 * instrumented — slot exhaustion under a group-size pin, or the feature
 * absent), a non-finite reading, and a TOTAL of zero. The first two are
 * self-evident; the third is the broken-instrument guard: a group of
 * priced members whose passes all report zero device time means the
 * timestamps are not a clock on this stack, and reading that as "free
 * work" would explode every sizer — the capacity ladders grow on
 * under-budget readings and the two-term model would converge to zero.
 * A genuinely trivial pass reads nonzero (nanosecond units), so zero is
 * reserved for the broken case.
 */
export function surfaceComputeGpuGroupMs(
  memberMs: readonly number[] | null,
): number | null {
  if (memberMs === null || memberMs.length === 0) return null;
  let total = 0;
  for (const ms of memberMs) {
    if (!Number.isFinite(ms)) return null;
    total += ms;
  }
  return total > 0 ? total : null;
}

/**
 * Adaptive hit-batch CAPACITY: grow while hit batches come in under the
 * budget they were sized for, QUARTER on a big overshoot. This is the
 * slow-trust bound layered over {@link shadeHitBatchSize}'s cost
 * prediction: a width the model has never priced can only be reached by
 * doubling through widths it has, so the climb out of an EMPTY model
 * cannot jump straight to the ceiling. The floor is one workgroup, never
 * lower — see {@link shadeHitBatchSize} for why a sub-workgroup capacity
 * buys no submission-wall safety.
 *
 * WHAT IT DOES NOT BOUND, said plainly because an earlier draft of this
 * comment claimed it did: once the model is calibrated it sizes at or
 * under the budget by construction, so this capacity grows on nearly
 * every dispatch, saturates at
 * {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH}, and thereafter binds
 * nothing — the width is the MODEL's answer, not the ladder's. That is
 * the intended division (the model sizes, the ladder paces the climb),
 * and it means a cost STEP inside a calibrated frame is bounded by the
 * model's own spike response, which is reactive, plus
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY} bounding how fast the
 * model may become optimistic in the first place.
 *
 * `budgetMs` is {@link shadeHitBudgetUs}'s answer for the batch being
 * judged, NOT the fixed pass target: the growth threshold has to be the
 * same number the sizer aimed at, or the ladder freezes exactly where the
 * sizer wants to go. (It was `PASS_TARGET / 2`, which pinned the capacity
 * at whatever width cost 125 ms — ~256 hits on the measured scene,
 * against a measured optimum of ~1050.) Pure so the safety bias is
 * unit-tested.
 */
export function nextShadeBatchSize(
  current: number,
  lastBatchMs: number,
  budgetMs: number,
  max = SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
): number {
  if (lastBatchMs < budgetMs && current < max) {
    return Math.min(current * 2, max);
  }
  if (lastBatchMs > budgetMs * 2) {
    return Math.max(SURFACE_COMPUTE_WORKGROUP_SIZE, Math.floor(current / 4));
  }
  return current;
}

/**
 * Predictive hit-batch sizing, corrected by the two-term cost model: as
 * many hits as the measured MARGINAL cost says fit the dispatch budget
 * once the intercept is paid, clamped by the slow-trust capacity cap and
 * floored at one WORKGROUP rather than one hit.
 *
 * Sub-workgroup batches buy zero watchdog safety: GPU cost inside a
 * single workgroup ({@link SURFACE_COMPUTE_WORKGROUP_SIZE} threads) is
 * depth-dominated, not width-dominated — a dispatch of 64 independent
 * rays costs about as much wall time as a dispatch of 1, since lanes run
 * in parallel across EUs — so shrinking below one workgroup only
 * multiplies the number of worst-ray-cost submissions without shrinking
 * any single one of them. The model's measurement is that the same
 * argument holds to at least EIGHT workgroups, which is why the divisor
 * here is the marginal cost and not a whole submission's time over its
 * ray count: the old form charged the intercept to every hit, so the
 * predicted width fell as the batch narrowed and the sizer walked itself
 * down to the floor. Pure so the prediction is unit-tested.
 */
export function shadeHitBatchSize(
  cost: ShadeHitCost,
  cap: number,
  ceilingMs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
  measuredWorkUs = 0,
): number {
  const byCost = Math.floor(
    shadeHitAllowanceUs(
      cost.interceptUs,
      SURFACE_COMPUTE_PASS_TARGET_MS,
      ceilingMs,
      measuredWorkUs,
    ) / Math.max(1, cost.marginalUs),
  );
  return Math.max(SURFACE_COMPUTE_WORKGROUP_SIZE, Math.min(cap, byCost));
}

/**
 * The predicted-total ceiling (ms) on one hit dispatch of a SLAB-COVER
 * frame: a quarter of the tightest measured submission deadline, the
 * project's standing margin, where
 * {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS} is that deadline itself.
 * The unlit lane keeps 2 s because its hardest scenes measure a fixed cost
 * near half a second and a tighter ceiling would squeeze their batches to
 * one workgroup. A covered hit runs sixteen descents where a plain one runs
 * one, so it reaches that ceiling for real, and nothing is left for a batch
 * that costs more than its prediction.
 */
export const SURFACE_COMPUTE_COVER_HIT_CEILING_MS =
  SURFACE_COMPUTE_JOB_WATCHDOG_MS / SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN;

/**
 * The TRANSPORT lane's predicted-total ceiling (ms) on one dispatch, far
 * below the shade lane's {@link SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS}.
 *
 * The shade ceiling was placed against the i915's ~7.5 s preemption
 * watchdog, but the AMD box cuts ONE submission at ~2.0 s — the ceiling's
 * own value — so a lane whose cost is heavy-tailed can land a batch past
 * the cut on a prediction the ceiling allowed. The transport lane is that
 * lane: a ray's cost is its whole optical trace, which varies by orders of
 * magnitude between rays that exit at once and rays that ride a near-kissing
 * cusp. Measured on the RX 7900 XTX (2026-09-23), sphere-inversion glass
 * at the shade ceiling: the worst transport dispatches read 848 ms (oct6
 * pearls D3), 1436 ms (icosidodec30 D3), 1456 ms (cell24 D2) and 1847 ms
 * (tess16 D2) — each a ~3,500-ray batch the sizer grew into — and the
 * 600-cell shell at D2 lost the device (`VK_ERROR_DEVICE_LOST`).
 *
 * 500 ms is a quarter of the tightest measured cut. What it costs is more
 * submissions on the light end, where a batch was already far under it;
 * what it cannot fix is a single WORKGROUP whose trace alone outruns the
 * watchdog — only a resumable continuation (the finite backend's chunked
 * transport) bounds that, and the floor below stays one workgroup.
 */
export const SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS = 500;

/**
 * Fold one measured hit dispatch into the cost model.
 *
 * One observation, two unknowns — so the surprise (measured minus
 * predicted) is SPLIT by how much this width can speak about each term:
 * `w = n / (n + PIVOT)` of it to the marginal, the rest to the intercept.
 * A one-workgroup batch is nearly all fixed cost and moves the intercept;
 * a wide one moves the marginal. Both clamp at zero, and the split is
 * exact-fitting — after the update the model reproduces the measurement
 * at that width — so nothing is double counted in either direction.
 *
 * THE SPIKE RESPONSE SURVIVES the change of shape, which is the safety
 * property the old asymmetric EMA existed for: an expensive band lands as
 * a large positive surprise, most of it at a wide `n` (so most of it in
 * the marginal), and the next batch collapses to the floor in ONE step —
 * measured in the cost-model simulation at a 19x marginal lift and a 16x
 * batch cut from a single 30x-cost dispatch. What does NOT survive is the
 * old slow decay, and deliberately: re-earning a cheap region took ~10
 * dispatches of a frame that only had ~17, so a settle spent most of its
 * hit budget climbing out of readings that were never per-hit costs.
 *
 * THE QUEUE-LIMITED BATCH is the case that most needs the split. A sweep
 * that yields fewer hits than the sizer asked for dispatches a narrow
 * batch whose whole-submission time is dominated by the intercept; the
 * old form read that as an expensive per-hit region and shrank. Here the
 * pivot hands it to the intercept and the next full-width batch is
 * essentially unmoved. Pure so both the split and the clamps are
 * unit-tested.
 *
 * WHAT THE SPLIT CANNOT DO, and the width fix had to prove before it
 * could believe it: IT NEVER IDENTIFIES THE TWO TERMS. Unclamped, this
 * function preserves `interceptUs = PIVOT · marginalUs` IDENTICALLY. From
 * a zeroed model, one update at width n gives `I = (1−w)C` and `m =
 * wC/n`, so `I/m = n(1−w)/w = n·(P/(n+P))·((n+P)/n) = P`; and if `I =
 * P·m` already, then `I' / m' = (I + Ps/(n+P)) / (m + s/(n+P)) = P` for
 * ANY surprise s and any width n. Two parameters, one measurement, an
 * exact fit — so the RATIO is set by the attribution weight alone and the
 * data only ever moves the scale.
 *
 * THE CLAMPS BREAK IT, AND ONE OF THEM IS REACHABLE IN ORDINARY
 * OPERATION — said here because a first draft of this comment claimed the
 * identity held "whatever the measurements say", which is false and would
 * mislead exactly the reader it is written for. The marginal's decay floor
 * binds when `m + w·s/n < m·DECAY`, i.e. exactly when a dispatch measures
 * under HALF what the model predicted; the ratio then becomes
 * `2·P·(measured/predicted)`, which is BELOW P for any measurement that
 * triggered it. The intercept's own `max(0, …)` is unreachable from an
 * on-invariant state (it needs a negative measurement) but becomes
 * reachable once the ratio has already fallen.
 *
 * The trigger is the queue-limited batch two paragraphs up, which is
 * normal operation rather than a corner: a sliver of hits lands most of a
 * large positive surprise on the INTERCEPT (small n, small w), and the
 * next full-width batch then measures a fraction of that inflated
 * prediction and trips the floor. MEASURED shape, replaying the shipped
 * sizer against the width fix's own kaleido4 curve with its own drain
 * pattern: the ratio leaves P after one such pair and settles around
 * 250-310, and the width the sizer asks for lands in 1764-3584 rather
 * than pinned at `K·P`.
 *
 * SO `K · PIVOT` IS AN UPPER BOUND ON THE WIDTH, NOT A CONSTANT, and the
 * direction of the error is conservative. None of it makes the width any
 * more the SCENE's: `2·P·(measured/predicted)` is as much an artifact of
 * the attribution weight and the decay floor as `P` is. The conclusion is
 * unchanged and if anything stronger — no sizing rule here may be written
 * in terms of `interceptUs` alone.
 *
 * That is not a defect in the model, which predicts the cost at the width
 * it was measured at exactly and predicts a doubling within a factor of
 * two. It is a defect in any SIZING rule written in terms of `intercept`
 * alone: {@link shadeHitAllowanceUs}'s middle term divides an allowance
 * proportional to `I` by `m`, so it returns a constant number of hits and
 * the width it names is the CONSTANT's, not the scene's. The two-term
 * model read that branch as "spend as much again on hits as the fixed
 * cost", which is true of the model and says nothing about the machine;
 * the width fix measured the machine and found the resulting 512 hits
 * leaving 90% of every dispatch on fixed cost, four and a half times
 * slower than the same frame at 3690. So the constant is now chosen as a
 * width and measured as one.
 *
 * THE REMEDY IS NOT MORE PARAMETERS. Identifying `I` and `m` separately
 * needs two measurements at widths far enough apart to be a lever —
 * exactly the discipline this file's own record demands of a fit ("over a
 * WIDE lever or not at all") — and the sizer visits one width at a time
 * by design. `?surfaceshadehits=N` (see
 * {@link setSurfaceComputeSchedulePins}) is the lever, run offline.
 */
export function nextShadeHitCost(
  cost: ShadeHitCost,
  hits: number,
  measuredUs: number,
  /** How many DISPATCHES that one measurement covers — a fence group's
   * members, since a group measures once for all of them
   * ({@link surfaceComputeFenceGroupSize}). `hits` is then the group's
   * TOTAL hits and the model fitted is `d·intercept + N·marginal`, which
   * is the honest statement of what was measured: d fixed costs were
   * paid and N hits were shaded. One dispatch — the default — is the
   * original function character for character.
   *
   * EVERY PROPERTY ABOVE SURVIVES THE GENERALIZATION, which is why it is
   * a parameter rather than a second function. The fit stays EXACT
   * (`d·I' + N·m' = measured`, since the intercept absorbs `(1−w)s/d` on
   * each of d dispatches and the marginal `w·s/N` on each of N hits), and
   * the ratio invariant is untouched: with `w = N/(N + d·PIVOT)`,
   * `I/m = PIVOT` is preserved identically, exactly as it is at d = 1
   * (and the clamps break it in the same reachable way — see the
   * queue-limited paragraph above, which a group does not change).
   *
   * AND AT EQUAL WIDTHS IT IS THE SAME ANSWER as folding each member
   * separately at {@link surfaceComputeGroupDispatchMs}'s equal share:
   * substituting `N = d·n` and `measured = d·(C/d)` gives `w` and both
   * updates back unchanged, so the two readings of a uniform group agree
   * by algebra and not by luck. Unequal widths are where they part, and
   * the joint fit is the one that does not have to guess. */
  dispatches = 1,
): ShadeHitCost {
  const d = Math.max(1, dispatches);
  const n = Math.max(1, hits);
  const surpriseUs = measuredUs - (d * cost.interceptUs + n * cost.marginalUs);
  const w = n / (n + d * SURFACE_COMPUTE_SHADE_COST_PIVOT);
  return {
    interceptUs: Math.max(0, cost.interceptUs + ((1 - w) * surpriseUs) / d),
    marginalUs: Math.max(
      0,
      // The rate limit on optimism — see
      // SURFACE_COMPUTE_SHADE_MARGINAL_DECAY. Nothing else stops one
      // cheap dispatch from clamping the marginal to zero, which the
      // sizer reads as "hits are free" and answers with the whole
      // capacity.
      cost.marginalUs * SURFACE_COMPUTE_SHADE_MARGINAL_DECAY,
      cost.marginalUs + (w * surpriseUs) / n,
    ),
  };
}

/** The last accepted throughput sample and the next width it justifies. */
export interface ShadeWidthTrial {
  hits: number;
  workMs: number;
  wanted: number;
}

/** Everything the hit-shade sizer learns during a frame, in one mutable
 * carrier so a supersampling job can hand it to the next pass. See the
 * `sizer` declaration in `runFrame` for why that carry is sound
 * for passes of one job and for nothing else. */
export interface ShadeSizerState {
  widthTrial?: ShadeWidthTrial | undefined;
  cost: ShadeHitCost;
  cap: number;
  /** A LIT hit dispatch is priced apart from an unlit one: it pays a
   * bounded visibility march per emitter per hit, so its two-term model
   * and its capacity ladder are its own. `surfaceCost` is LIVE — every lit
   * hit dispatch feeds it through `nextShadeHitCost`, so
   * `surfaceComputeLightingRayBatch` sizes on this scene rather than on a
   * fixed conservative width. An inert cost lane is a pinned width, not a
   * safe default: these lanes shipped inert once and pinned every lit
   * dispatch at ONE WORKGROUP, which cost a 64 px settle 17.7x. */
  lighting?: {
    surfaceCost: ShadeHitCost;
    rayCap: number;
  };
}

export const SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS = 50;

/**
 * The lit lane's predicted-total ceiling (ms) on one dispatch: the
 * transport lane's, {@link SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS},
 * for the transport lane's reason. A lit hit's cost is its visibility
 * marches, and they are heavy-tailed: one hit leaves both lights in a
 * handful of steps, its neighbour creeps through a porous shell for its
 * whole budget. MEASURED (real RX 7900 XTX) on Platonic Bloom's Menger ->
 * Sierpinski leg at blend 0.99: one 64-hit dispatch ran up to 170 ms, and
 * 4,096- and 16,384-hit dispatches both peaked at ~210 ms. So the worst
 * dispatch is set by its slowest ray, not its width, and the predicted
 * total it may be sized to stays a quarter of the AMD box's ~2.0 s cut.
 */
export const SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS =
  SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS;

/** {@link shadeHitAllowanceUs} for the LIT lane: the room inside the lit
 * dispatch target while the fixed cost fits there, `K · intercept` once it
 * does not, and never past the lit ceiling.
 *
 * THE MIDDLE TERM IS THE FIX. This lane once sized on
 * `(target - intercept) / marginal` alone, the target branch, which answers
 * one workgroup as soon as the fixed cost nears 50 ms. A lit scene whose
 * slowest ray takes that long then shaded 64 hits per dispatch on an
 * otherwise idle GPU: MEASURED (real RX 7900 XTX, Platonic Bloom's
 * Menger -> Sierpinski leg at blend 0.99, 320x180, 8 samples), 658 of the
 * frame's 929 lit dispatches sat at the one-workgroup floor at ~985 us per
 * hit, against ~12 us per hit in its few wide ones, and the settle took
 * 108.5 s. Forced to 4,096 and 16,384 hits the same frame settled in
 * 12.7 s and 6.4 s with an identical census. Unlit default lighting
 * settles that frame in 2.7 s, and the timeline's clip export spent
 * 90-280 s per frame over that leg's last tenth. The unlit lane learned the
 * same lesson first (that function's doc: a dispatch whose fixed cost
 * alone is the target cannot be made cheaper by shrinking it).
 *
 * BELOW `target / (1 + K)` (6.25 ms) nothing changes: the target branch
 * binds exactly as it always did, so every cheap lit scene, the cathedral
 * included, sizes as before. */
export function surfaceComputeLightingAllowanceUs(
  interceptUs: number,
  measuredWorkUs = 0,
): number {
  return shadeHitAllowanceUs(
    interceptUs,
    SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
    SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
    measuredWorkUs,
  );
}

/** What a lit dispatch sized against
 * {@link surfaceComputeLightingAllowanceUs} is predicted to cost in total
 * (ms): the threshold {@link nextLightingRayCap} judges that dispatch
 * against, recorded when the batch is sized. */
export function surfaceComputeLightingBudgetMs(
  interceptUs: number,
  measuredWorkUs = 0,
): number {
  return (
    shadeHitBudgetUs(
      interceptUs,
      SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
      SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
      measuredWorkUs,
    ) / 1000
  );
}

/** The lit terminal dispatch's width: as many hits as the lit lane's
 * measured MARGINAL says fit {@link surfaceComputeLightingAllowanceUs},
 * under the capacity ladder's cap, floored at one workgroup.
 * NO FIXED RAY CEILING of its own — the ladder's cap is the device's own
 * per-dispatch ray ceiling, and the batch site clamps at it again
 * (MEASURED: the fixed 4096 this used to share with the unlit batch
 * constant sat at the ceiling in 3,970 of 3,976 steps at ~15-25 ms each
 * against its own 50 ms target; lifting it to the device cap cut a lit
 * cathedral settle 118.75 s -> 21.52 s, 5.5x, the settled frame
 * byte-identical — docs/cinematic-surface-lighting.md). */
export function surfaceComputeLightingRayBatch(
  surfaceCost: ShadeHitCost,
  cap: number,
  measuredWorkUs = 0,
): number {
  const width = Math.min(
    cap,
    surfaceComputeLightingAllowanceUs(surfaceCost.interceptUs, measuredWorkUs) /
      Math.max(1, surfaceCost.marginalUs),
  );
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.floor(width / SURFACE_COMPUTE_WORKGROUP_SIZE) *
      SURFACE_COMPUTE_WORKGROUP_SIZE,
  );
}

/**
 * The LIT capacity ladder: how fast the lit hit width may climb, paced by
 * the last dispatch's measured time against the budget that dispatch was
 * sized for ({@link surfaceComputeLightingBudgetMs}, which is the lit
 * target for every cheap scene).
 *
 * It exists for the same reason {@link nextShadeBatchSize} does one queue
 * over: the two-term model sizes, the ladder paces the climb, so a scene
 * nobody has measured cannot go from one workgroup to the device's own
 * dispatch ceiling on a single cheap dispatch. Doubling on evidence and
 * quartering on a 2x overrun are that file's shape deliberately, not a
 * second set of dials, so it is that function, with the lane's ceiling.
 *
 * THE THRESHOLD IS THE BUDGET, NOT THE FIXED TARGET, for the reason that
 * function's own record gives: a threshold must be the number the sizer
 * aimed at, or the ladder freezes where the sizer wants to go. Judged
 * against the bare 50 ms target, a lit scene whose single workgroup costs
 * 50-100 ms could neither climb nor be quartered, and its width stayed at
 * the floor (the measured case at {@link surfaceComputeLightingAllowanceUs}).
 *
 * THE CEILING IS THE DEVICE'S, not a fixed constant: the shipped 4096
 * arrived with the authored-lighting integration as "one fixed
 * conservative width" copying the unlit batch number, with no derivation,
 * and sat at the ceiling in 3,970 of 3,976 steps at ~15-25 ms per
 * dispatch against its own 50 ms target on a lit cathedral (1920x1057,
 * 8 samples) — the settle ran 118.75 s against 21.52 s with the ceiling
 * lifted to 65536, the settled frame byte-identical
 * (docs/cinematic-surface-lighting.md). The caller passes {@link
 * surfaceComputeMaxDispatchRays}, so the climb stops only where the
 * device itself stops.
 *
 * WHY THE CLIMB IS WORTH PACING AT ALL, measured on the participating
 * medium this renderer no longer has (real AMD RX 7900 XTX, cathedral,
 * 64x64 = 4096 rays, one sample, width forced through
 * `?surfaceshadehits=N`): the settle ran 27.22s at width 64 against 1.54s
 * at 4096, a 17.7x range for identical coverage at every width, because
 * 64 invocations do not begin to fill the machine. The medium is gone but
 * the lesson is not — a lit dispatch's fixed cost still dominates a narrow
 * one, and the image does not change with the width. Pure so the safety
 * bias is unit-tested.
 */
export function nextLightingRayCap(
  current: number,
  worstDispatchMs: number,
  budgetMs: number,
  ceiling: number,
): number {
  return nextShadeBatchSize(current, worstDispatchMs, budgetMs, ceiling);
}

/**
 * How many DE steps the next sweep gives every active ray, from the
 * costliest dispatch of the sweep that just ran: double while it came in
 * under the pass target, hold up to twice the target, and come back down
 * in proportion past that. Pure so the pacing is unit-tested.
 *
 * THE MEASUREMENT IS NOT OPTIONAL. Once an active list is down to a few
 * thousand rays a dispatch's cost is its slowest workgroup's, whatever its
 * width, and that is work the per-ray·step EMA and the watchdog cap both
 * decline to hear (too few ray·steps). The loop used to pass 0 here, so the
 * ladder doubled blind: on the Hyperbox KIFS at slice thickness 0.25 one
 * step cost up to 340 ms, 641 rays x 4 steps measured 1262 ms, and the next
 * sweep's 348 rays x 8 steps outran the 2 s submission deadline and took
 * the GPU down (RX 7900 XTX). Doubling under the target predicts at most
 * twice it, a quarter of that deadline.
 *
 * It reads the LAST sweep and not the frame's worst, so one reading
 * inflated by other work on the machine costs one sweep and no more.
 */
export function nextStepsPerPass(current: number, lastPassMs: number): number {
  const holdMs = 2 * SURFACE_COMPUTE_PASS_TARGET_MS;
  if (lastPassMs > holdMs) {
    return Math.max(1, Math.floor((current * holdMs) / lastPassMs));
  }
  if (
    lastPassMs < SURFACE_COMPUTE_PASS_TARGET_MS &&
    current < SURFACE_COMPUTE_MAX_STEPS_PER_PASS
  ) {
    return Math.min(current * 2, SURFACE_COMPUTE_MAX_STEPS_PER_PASS);
  }
  return current;
}

/**
 * Rays ONE dispatch may cover on a device with these limits. Every
 * dispatch this module issues is one-dimensional — `ceil(count /
 * SURFACE_COMPUTE_WORKGROUP_SIZE)` workgroups along x — so
 * `maxComputeWorkgroupsPerDimension` IS a ray count once multiplied
 * through, and the device is requested without raising that limit (only
 * the two storage ones), which pins it at WebGPU's spec minimum 65535 on
 * every adapter: 4,194,240 rays.
 *
 * BOTH SIZING PATHS CLAMP AT IT, and neither did before. A free shade
 * batch asks for its whole queue by design. A march slice is
 * `min(cost-EMA prediction, active list)`, and the EMA is MEASURED, so a
 * cheap far-field frame drives the prediction above the active list and
 * the whole list goes out as one dispatch. Either is only a problem on a
 * raster bigger than this ceiling — and {@link surfaceComputeMaxFrameRays}
 * of a spec-minimum 128 MiB storage binding is 8.4M rays, twice it, which
 * a hidpi 1440p pane sits inside. WebGPU answers an over-limit
 * `dispatchWorkgroups` with a validation error that invalidates the
 * encoder, so the submission silently does NOTHING and those rays keep
 * whatever their pixels were seeded with: a wrong image, not a crash,
 * which is why it has never been reported. Pure so the arithmetic is
 * unit-tested.
 */
export function surfaceComputeMaxDispatchRays(limits: {
  maxComputeWorkgroupsPerDimension: number;
}): number {
  return Math.max(
    SURFACE_COMPUTE_WORKGROUP_SIZE,
    Math.floor(limits.maxComputeWorkgroupsPerDimension) *
      SURFACE_COMPUTE_WORKGROUP_SIZE,
  );
}

/**
 * Ray-work `done` tally for a settle's progress report.
 *
 * A ray's unit of progress splits half march, half shade: the march half
 * accrues CONTINUOUSLY as the ray consumes its step budget, lands in full
 * on going terminal, and the shade half lands when the pixel is shaded.
 * Counting only shaded rays displayed a heavy frame's whole first march
 * sweep as 0% for a minute of honest work, then read the cheap miss-drain
 * as a sprint; crediting only TERMINAL rays (the first fix) still parked
 * a fully in-sphere pose at a low pct through its long first sweep — no
 * ray terminates until deep into the step budget, so the sweep's real
 * work stayed invisible. Sub-ray credit is exact host-side bookkeeping,
 * no extra readback: the kernel's march loop breaks only on terminal
 * transitions, so a still-ACTIVE ray has consumed exactly the steps the
 * host issued to it (`sweepSteps`, plus `stepsThisPass` for the `sliced`
 * rays the current sweep has already dispatched), never more than
 * `marchSteps` by the exhaustion rule.
 *
 * Monotone by construction: step fractions only grow (capped at 1, and
 * a marching ray's credit never exceeds the terminal half), `active`
 * only shrinks, queues only move rays toward shaded; exactly `rays` at
 * frame completion.
 */
export function surfaceComputeProgressDone(tally: {
  /** Frame ray total. */
  rays: number;
  /** Rays still on the active list. Mid-sweep this includes rays whose
   * terminal status hasn't been read back yet — they credit as marching,
   * an undercount that resolves upward at the sweep's end. */
  active: number;
  /** Terminal rays queued for a shade batch, hits and misses alike. */
  shadeQueued: number;
  /** March steps every active ray received from COMPLETED sweeps. */
  sweepSteps: number;
  /** Active rays the current sweep has already dispatched — they hold
   * `stepsThisPass` steps beyond `sweepSteps`. */
  sliced: number;
  /** Steps the current sweep issues per dispatched ray. */
  stepsThisPass: number;
  /** Per-ray march budget (`spec.marchSteps`). */
  marchSteps: number;
}): number {
  const budget = Math.max(1, tally.marchSteps);
  const before = Math.min(1, tally.sweepSteps / budget);
  const after = Math.min(1, (tally.sweepSteps + tally.stepsThisPass) / budget);
  const marching =
    0.5 * (tally.sliced * after + (tally.active - tally.sliced) * before);
  return tally.rays - tally.active - 0.5 * tally.shadeQueued + marching;
}
