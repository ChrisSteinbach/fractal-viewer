/**
 * The compute renderer's page-wide diagnostic switches: the opt-in frame
 * trace and the `?surface...` query pins. Module state on purpose — a probe
 * sets them without holding a renderer — and read by the renderer at the
 * moments it names, never cached here.
 */

type SurfaceComputeTraceSink = (line: string) => void;

let traceSink: SurfaceComputeTraceSink | null = null;

/** Opt-in frame-loop tracing: captured once per frame at start. */
export function setSurfaceComputeTrace(
  sink: SurfaceComputeTraceSink | null,
): void {
  traceSink = sink;
}

/** The trace sink a frame or job starting now writes to. */
export function surfaceComputeTraceSink(): SurfaceComputeTraceSink | null {
  return traceSink;
}

/**
 * Debug-only pins on the frame loop's sizing dials, read once per
 * frame exactly like the trace sink above: `?surfacemarchchunk=N` forces
 * every march slice to N rays, `?surfacemarchsteps=S` forces the per-ray
 * step budget to S, and `?surfaceshadehits=H` forces every HIT shade
 * batch to H hits — each in place of the measured estimate that normally
 * picks it. `?surfacefencegroup=N` pins the fence group's dispatch count
 * and `?surfacets` pins the MEASUREMENT CURRENCY (see
 * {@link SurfaceComputeSchedulePins.timestamps}).
 *
 * THEY EXIST BECAUSE A SIZER CANNOT OTHERWISE BE ASKED ITS OWN QUESTION.
 * Both sizers price a dispatch per unit of work, and a per-unit cost is
 * only meaningful where a dispatch has no large fixed cost — the defect
 * the two-term cost model found on the shade side, where the same
 * statistic was measuring the wrong quantity outright. Deciding that
 * means pricing cost against WIDTH, and the widths a sizer picks are
 * picked BY the estimate under test: "THE TABLE ALONE PROVES NOTHING"
 * (docs/surface-compute-renderer.md). A FORCED width is the one lever
 * independent of the model, and until these pins existed the renderer had
 * no such lever at all — every recorded cost-vs-width table in that
 * document is bucketed over widths its own model chose.
 *
 * THEY ARE DIAGNOSTIC KNOBS, NOT BOUNDED ONES, and the bounds they can
 * leave are worth knowing before pointing one at a machine you care
 * about. The WIDTH pins only ever ask for less than the schedule would
 * have allowed on its own — a march slice is still clamped by the
 * remaining active list and the device's dispatch ceiling, a hit batch by
 * the queue and the same ceiling — except that the hit pin deliberately
 * overrides BOTH {@link SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH} and the
 * adaptive capacity, because "is that cap costing us anything" is a
 * question the cap itself would otherwise answer no to; a large enough
 * value therefore buys a single multi-million-hit dispatch and the
 * watchdog conversation that goes with it.
 *
 * The STEPS pin is the one that can ask for MORE. It shrinks the model's
 * march width by the factor it raises the step count, so the pass-target
 * bound rides through — the {@link SURFACE_COMPUTE_MARCH_CHUNK_MIN} floor
 * now bounds RAY·STEPS rather than rays (see {@link marchChunkFor}), so it
 * takes over only where the per-ray·step EMA itself exceeds ~61µs — the
 * cold prior's own scale — instead of widening with the pin as it used to.
 * The real bound above it is the kernel's own `steps >= params.marchSteps`
 * break, not the sizer. Both are fine for an instrument run and neither is
 * something to leave in a URL. `?surfacesamples=N` and
 * `?surfacemaxrays=N` are the same shape of escape hatch. Unlike the
 * app's own shareable links, which ride the `#v1=` hash, a diagnostic pin
 * rides a plain query param, so a hostile page can hand a victim a
 * `?surfacemarchsteps=` link and a click into Surface mode buys a single
 * watchdog-tripping dispatch — which is why
 * {@link SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP} bounds this one pin below
 * whatever the sizer would otherwise allow.
 */
export interface SurfaceComputeSchedulePins {
  /**
   * `?surfacets=0|1` — the measurement-currency pin. `=0` forces the
   * pass-duration instrument OFF, sizing every dispatch from the
   * fence-subtracted wall share exactly as the loop did before it; `=1`
   * forces the GPU currency ON past the fence-cost ceiling
   * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) even on a polled fence — its
   * in-app price is measured in that constant's doc. Together they are the
   * instrument's A/B arms the way `?surfacefencegroup=1` is the grouping
   * A/B: on ONE build the two currencies are measurable back to back.
   * Absent leaves the rule the code measures: the instrument engages where
   * the device exposes the feature AND the session's own fence round-trip
   * is cheap enough for its after-fence resolve to be free.
   */
  timestamps: boolean | null;
  /**
   * `?surfacefencegroup=N` — how many dispatches one
   * `onSubmittedWorkDone` round-trip may stand behind, in place of
   * {@link SURFACE_COMPUTE_FENCE_GROUP_MAX} and
   * {@link SURFACE_COMPUTE_FENCE_GROUP_MS} together.
   *
   * IT IS THE FOURTH PIN AND THE ONLY ONE THAT IS ALSO A BEFORE/AFTER
   * SWITCH: `?surfacefencegroup=1` fences every dispatch, which is exactly
   * the loop that shipped before grouping, so the grouping's own A/B runs
   * on ONE build against ONE scene rather than against a remembered number
   * from another checkout. The width pins above cannot do that for their
   * features; this one can, and the measured rows in
   * `docs/surface-compute-renderer.md` were taken through it.
   *
   * The bound it leaves is CANCELLATION DEBT, not the watchdog: every
   * dispatch is still its own submission and still sized by its own model,
   * so a large pin buys a longer queue of individually bounded work rather
   * than one unbounded piece — a laggier Escape, not a hung compositor.
   * Progressive presents and the frame budget still close a group early
   * whatever the pin says.
   */
  fenceGroup: number | null;
  marchChunk: number | null;
  marchSteps: number | null;
  shadeHits: number | null;
  /**
   * `?surfacesichunk=N` — a FIXED sphere-inversion glass continuation
   * quantum, in processed paths per submission, for a session created while
   * it is set. A pinned quantum switches the per-submission ladder off
   * ({@link nextTransportQuantum}), so it is also the ladder's A/B arm. The
   * instrument the base (`SPHERE_INVERSION_TRANSPORT_CHUNK_PATHS`) was
   * measured through; absent leaves the base and the ladder.
   */
  siTransportChunk: number | null;
  /**
   * `?surfacesinormal=exact` — the sphere-inversion glass backend's EXACT
   * MÖBIUS NORMAL arm (`surface-de-gpu.ts`'s `sphereInversionExactNormal`) for
   * a session created while it is set. A LOOK A/B, not a schedule: it changes
   * the transport's normals, so it ships only as this pin until the owner
   * decides (`docs/sphere-inversion-family.md`, "The exact normal").
   */
  siExactNormal: boolean;
  /**
   * `?surfacesijoint=0` — the sphere-inversion glass JOINT POOL off
   * ({@link SURFACE_COMPUTE_JOINT_ARENA_BYTES}): each supersample runs its
   * own pool and drain, the schedule before the joint pool. A schedule A/B
   * only; no pixel moves either way. Read per frame, like the trace sink.
   */
  siJointOff: boolean;
  /**
   * `?surfacesishape=0` — the session-shaped estimator OFF: sphere-inversion
   * kernels keep the estimator's private arrays at the registry maxima and
   * read the table from its storage binding (`surface-de-gpu.ts`'s
   * `sphereInversionShape` and `sphereInversionWorkgroupTable`), for a
   * session created while it is set. A codegen A/B only; no pixel moves.
   */
  siShapeOff: boolean;
  /**
   * `?surfacesispec=0` — no SPECULATIVE replay passes in the sphere-inversion
   * transport pool ({@link SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD},
   * {@link SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP}): a pending ray's next
   * pass starts only once the pass before it ends. A
   * schedule A/B only; no pixel moves. Read per frame, like the trace sink.
   */
  siSpecOff: boolean;
  /**
   * `?surfacesilog=0` — the pending chain's replay log OFF (`surface-de-gpu.ts`'s
   * `transportLog`): pass k+1 re-marches every one of pass k's queries, and a
   * pending ray's next real pass queues FIFO instead of pinning to its slot.
   * The log's A/B arm — the byte-identity legs run both ways; no pixel moves.
   */
  siTransportLogOff: boolean;
}

let pins: SurfaceComputeSchedulePins = {
  timestamps: null,
  fenceGroup: null,
  marchChunk: null,
  marchSteps: null,
  shadeHits: null,
  siTransportChunk: null,
  siExactNormal: false,
  siJointOff: false,
  siShapeOff: false,
  siSpecOff: false,
  siTransportLogOff: false,
};

/** The pins as they stand now. */
export function surfaceComputePins(): Readonly<SurfaceComputeSchedulePins> {
  return pins;
}

function positivePin(value: number | null | undefined): number | null {
  return value !== null &&
    value !== undefined &&
    Number.isFinite(value) &&
    value >= 1
    ? Math.floor(value)
    : null;
}

/** See {@link SurfaceComputeSchedulePins}. Any field may be null or absent
 * to leave that dial adaptive; each call replaces all of them. */
export function setSurfaceComputeSchedulePins(next: {
  marchChunk?: number | null;
  marchSteps?: number | null;
  shadeHits?: number | null;
  fenceGroup?: number | null;
  timestamps?: boolean | null;
  siTransportChunk?: number | null;
  siExactNormal?: boolean | null;
  siJointOff?: boolean | null;
  siShapeOff?: boolean | null;
  siSpecOff?: boolean | null;
  siTransportLogOff?: boolean | null;
}): void {
  pins = {
    timestamps: next.timestamps ?? null,
    fenceGroup: positivePin(next.fenceGroup),
    marchChunk: positivePin(next.marchChunk),
    marchSteps: positivePin(next.marchSteps),
    shadeHits: positivePin(next.shadeHits),
    siTransportChunk: positivePin(next.siTransportChunk),
    siExactNormal: next.siExactNormal === true,
    siJointOff: next.siJointOff === true,
    siShapeOff: next.siShapeOff === true,
    siSpecOff: next.siSpecOff === true,
    siTransportLogOff: next.siTransportLogOff === true,
  };
}
