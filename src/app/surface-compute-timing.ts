/**
 * How a session times its GPU work: the fence round-trip it calibrates and
 * subtracts, and the stamped pass durations it prefers where a fence is
 * cheap. Pure.
 */

import { SURFACE_COMPUTE_FENCE_GROUP_MS } from "./surface-compute-batches";

/**
 * The leading fence(s) a calibration issues and does NOT hand to
 * {@link surfaceComputeFenceRoundTripMs} — they exist to put every COUNTED
 * probe at the phase a real dispatch actually lands at, rather than at a
 * cold, random phase of Firefox's polling tick.
 *
 * MEASURED (`scripts/webgpu-fence-phase.repro.mjs`, 20 reps, real AMD RX
 * 7900 XTX): a session's very first-ever fence lands at a roughly uniform
 * phase of Firefox's ~100 ms `onSubmittedWorkDone` poll (min/median/max
 * 11/54.5/99 ms), while every fence submitted right after one that just
 * resolved must wait a near-full tick (99/100/112 ms) — it starts right
 * after the tick fired. So a probe run that starts timing on the very
 * first dispatch samples a DIFFERENT, faster population than the one
 * every real frame-loop dispatch belongs to. One throwaway fence is
 * enough to land the session on that same tick-aligned phase, so the
 * count stays 1: its own timing is discarded, not averaged away.
 * (Firefox's figures here and below are from before `gpu-wait.ts`, with
 * which its fence takes ~5 ms.)
 */
export const SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES = 1;

/**
 * How many COUNTED null dispatches a session times, after the alignment
 * fence(s) above, to learn its own fence round-trip. Small, because the
 * calibration is paid at the very latency it is measuring — MEASURED at
 * five probes: ~12 ms on Chrome and ~0.50 s on Firefox, once per session,
 * against the minutes the subtraction saves there; the alignment fence
 * adds one more round-trip to each. More than one, because {@link surfaceComputeFenceRoundTripMs}
 * still takes the MINIMUM of the counted probes for jitter — the
 * alignment fence removes the one high-variance draw (a cold fence at a
 * random tick phase) a smaller count used to need, but does not make the
 * counted probes identical.
 */
export const SURFACE_COMPUTE_FENCE_PROBES = 5;

/**
 * The session's fence round-trip from its calibration probes: the
 * MINIMUM of the COUNTED probes — every sample after the leading
 * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} alignment fence(s),
 * which this function discards unconditionally — not the median or the
 * mean, because the two directions of error here are not symmetric.
 *
 * UNDER-stating the round-trip leaves part of a fixed cost in the number
 * the models read, which is the bug this whole path exists to shrink and
 * is bounded by how much was left. OVER-stating it is the dangerous
 * direction: {@link surfaceComputeDispatchWorkMs} floors at zero, so an
 * over-stated constant makes every dispatch read cheaper than it was, and
 * {@link nextShadeHitCost} takes that reading DIRECTLY — once the model
 * is calibrated the capacity ladder above it binds nothing, so on that
 * path there is no doubling-per-dispatch pace protecting anything, only
 * {@link SURFACE_COMPUTE_SHADE_MARGINAL_DECAY}'s halving per update.
 *
 * THE LEADING PROBE USED TO BE COUNTED, AND IT WAS A DIFFERENT
 * POPULATION. Firefox resolves `onSubmittedWorkDone` only on a ~100 ms
 * polling tick (Mozilla bug 1870699), not at submit time. A session's
 * very first fence is submitted at whatever random phase of that tick the
 * app happens to reach it — MEASURED roughly uniform on (0, 100] — while
 * every fence submitted right after one that just resolved must wait a
 * near-full tick (~99-112 ms), because it starts right after the tick
 * fired. Timing probes back-to-back from a cold start therefore drew
 * probe #1 from the FAST population and every later probe from the SLOW
 * one, and the minimum of the run was overwhelmingly probe #1's
 * random-phase draw rather than a stable platform constant — CONFIRMED
 * both app-free (`scripts/webgpu-fence-phase.repro.mjs`: probe #1 was the
 * minimum of the first five probes in 20/20 reps) and in-app
 * (`scripts/surface-fence-cost.verify.mjs`: probe #1 was the reported
 * minimum in all 9 runs, including one calibration of
 * 16.42 ms against four neighboring probes at 100.1-100.6 ms whose
 * under-subtraction pinned a lit capacity ladder at the one-workgroup
 * floor for a 121,519 ms settle). So the statistic was sampling a
 * DIFFERENT population from the one it gets subtracted from —
 * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} fixes that upstream, by
 * paying one throwaway fence before any COUNTED probe, so every counted
 * sample lands at the same tick-aligned phase a real dispatch does.
 *
 * THE BOUND THAT MAKES SUBTRACTING A ~FULL TICK SAFE: a tick-aligned probe
 * (near-zero host delay) is the LARGEST fence a tick-aligned dispatch can
 * ever be charged, so the aligned minimum cannot exceed one tick. A real
 * dispatch that lands with some host delay `d` after the previous fence
 * reads up to `d` cheaper than that minimum, so
 * `workMs = max(0, wallMs - fenceMs)` under-reads true work by less than
 * one tick — the residue this file has always claimed is "bounded by one
 * fence quantum" (see {@link surfaceComputeDispatchWorkMs}), now actually
 * true of the population being measured, where a random-phase draw could
 * previously leave up to a whole extra tick in every reading.
 *
 * The probes are still back-to-back on a COLD device on a session's first
 * frame, so the outliers a small COUNTED sample really carries are HIGH
 * ones — exactly the ones a median admits and a minimum rejects. The
 * floor is also the honest quantity: the round-trip is a per-fence price
 * every dispatch pays at least once, so the smallest pure round-trip
 * observed is the most that can be attributed to it without attributing
 * work.
 *
 * An empty COUNTED sample set — no samples at all, or only the alignment
 * probe(s) — means "not measured", which is a zero subtraction and
 * therefore exactly today's behaviour. Pure so the choice of statistic is
 * unit-tested.
 */
export function surfaceComputeFenceRoundTripMs(
  samples: readonly number[],
): number {
  const counted = samples.slice(SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES);
  if (counted.length === 0) return 0;
  return Math.max(0, Math.min(...counted));
}

/**
 * How many timestamp slots one fence group may stand behind — two per
 * instrumented pass, reset after every {@link flushGroup} read. It bounds
 * the query set and its staging pair, so it must cover any group the
 * sizing rules can build: the shipped cap is two members, the
 * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES} rule closes a group
 * around ~64 march slices at the smallest useful slice, and a `?surfacefencegroup=N`
 * pin could ask for more. A group whose members do not all fit is not
 * instrumented at all — the wall currency prices it exactly as before
 * ({@link surfaceComputeGpuGroupMs}) — rather than partially priced.
 */
export const SURFACE_COMPUTE_TS_QUERY_CAPACITY = 512;

/**
 * THE FENCE COST the pass-duration instrument must stay under to engage —
 * the session's own calibrated round-trip
 * ({@link surfaceComputeFenceRoundTripMs}) is compared against
 * `SURFACE_COMPUTE_FENCE_GROUP_MS / 12` (25 ms shipped).
 *
 * WHY A CEILING AT ALL. The instrument's resolve is its own submission
 * AFTER the group's fence (`flushGroup`; the same-submission alternative
 * is measured-broken), and its map waits on that submission. On a stack
 * where a fence resolves on a poll, that adds ONE MORE POLL to every
 * group — MEASURED on Firefox (this machine's RX 7900 XTX, wgpu): fence
 * 100 ms + map wait 101 ms = 201 ms per group against the 100 ms the
 * group already pays, a ~2x settle cost the GPU currency's accuracy
 * cannot buy back. Firefox DOES expose `timestamp-query`, so a feature
 * check alone would tax the very browser the fence-tax battle was fought
 * on — the ceiling takes the decision from the session's own measured
 * fence price instead: where a fence is cheap (Chrome's ~2.4 ms, or
 * 0.35 ms on the round-trip this file now measures) the instrument is
 * free and engages; where a fence is a poll (~100 ms) the wall currency
 * stays exactly as shipped. The two known platforms were 40x apart and
 * the threshold sits an order of magnitude from each. `gpu-wait.ts` has
 * since brought Firefox's fence to ~5 ms, but every reading is still one
 * more wait in which Firefox has to be made to look: 1 s of a picture of
 * 3 s. So such a browser keeps the wall currency whatever its fence costs.
 * The `?surfacets` pins override in both directions.
 */
export const SURFACE_COMPUTE_TS_FENCE_COST_MS =
  SURFACE_COMPUTE_FENCE_GROUP_MS / 12;

/**
 * Milliseconds of GPU time per recorded pass, straight out of the mapped
 * timestamp read buffer: the pass's own begin-to-end ON THE DEVICE, in
 * submission order, nothing on the host subtracted or split. This is the
 * currency the driver's job deadline is denominated in
 * (`SURFACE_COMPUTE_JOB_WATCHDOG_MS`), which the wall share could only
 * approximate by subtracting a calibrated fence from a whole-group wall
 * and dividing it equally.
 *
 * Raw values are nanoseconds (`BigUint64` differences); a zero difference
 * is a legal reading for a trivial pass and is NOT itself the broken-
 * instrument signal — {@link surfaceComputeGpuGroupMs} owns that verdict
 * over the whole group. Pure so the conversion is unit-tested.
 */
export function surfaceComputePassDurationsMs(
  raw: ArrayLike<bigint>,
  pairs: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < pairs; i++) {
    out.push(Number(raw[2 * i + 1] - raw[2 * i]) / 1e6);
  }
  return out;
}

/**
 * The GPU-side pass-duration instrument: one `timestamp-query` query set
 * plus its resolve/read staging pair, created only when the device exposes
 * the feature (see {@link surfaceComputeGpuGroupMs} for the currency rule
 * and the `?surfacets` pins for the override). Each instrumented compute
 * pass writes a begin/end pair into two consecutive slots;
 * {@link flushGroup} resolves the group's pairs in ONE submission after
 * the group's fence and maps the read buffer — never inside a dispatch's
 * own submission (measured-broken on Chrome/Dawn, see `submitDispatch`).
 */
export interface SurfaceComputeTimestampInstrument {
  querySet: GPUQuerySet;
  resolveBuf: GPUBuffer;
  /** MAP_READ staging the resolved pairs, one mapped range per group. */
  readBuf: GPUBuffer;
}
