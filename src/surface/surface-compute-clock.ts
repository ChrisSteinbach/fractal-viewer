/**
 * The session's measurement currency: the fence round trip measured once, the
 * GPU's own pass clock where the device has one, and which of the two the
 * sizers read.
 */

import { gpuDone, gpuUnnoticed } from "../browser/gpu-wait";
import {
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES,
  SURFACE_COMPUTE_FENCE_PROBES,
  SURFACE_COMPUTE_TS_FENCE_COST_MS,
  surfaceComputeFenceRoundTripMs,
  type SurfaceComputeTimestampInstrument,
} from "./surface-compute-timing";

export class SurfaceComputeClock {
  /** The session's own fence round-trip in ms, measured once by the first
   * frame's calibration probes and subtracted from every later dispatch
   * before a sizing model sees it — {@link surfaceComputeDispatchWorkMs}
   * for what that buys and why it is measured per SESSION rather than
   * assumed per browser. `null` means "not calibrated yet", which is a
   * zero subtraction. On the pass-duration instrument's GPU currency
   * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) the sizers do not read
   * fence-subtracted wall, but the calibration still runs: the fallback
   * groups (slot exhaustion under a group pin, a broken instrument) need
   * it, and `scripts/surface-fence-cost.probe.mjs` reads the calibrated
   * figure as its regression signal in both currencies. It is also the
   * instrument's ENGAGEMENT gate — a fence expensive enough that the
   * resolve's own submission+map would cost a second poll keeps the wall
   * currency. */
  fenceMs: number | null = null;
  /** That gate's verdict, from the calibration on. */
  readsClock = false;
  /** Latched by one failed timestamp readback: the instrument stops
   * answering for the rest of the session and every group reverts to the
   * wall currency, rather than paying a failed map per group. */
  private tsBroken = false;

  constructor(
    /** The GPU-side pass-duration instrument when the device exposes the
     * feature (see {@link SurfaceComputeTimestampInstrument}); null sizes
     * everything from the fence-subtracted wall share exactly as shipped. */
    private readonly timestamps: SurfaceComputeTimestampInstrument | null,
  ) {}

  /** The instrument while it answers, or null. */
  get instrument(): SurfaceComputeTimestampInstrument | null {
    return this.tsBroken ? null : this.timestamps;
  }

  /** A readback of the instrument failed. */
  breakInstrument(): void {
    this.tsBroken = true;
  }

  /**
   * THE SESSION'S OWN FENCE ROUND-TRIP, measured once and thereafter
   * subtracted from every dispatch the sizers read
   * ({@link surfaceComputeDispatchWorkMs}). A NULL dispatch — this
   * frame's real pipeline and bind group at ZERO workgroups, so it is a
   * genuine submit-and-fence with no GPU work, no side effect and no
   * dependence on what the params buffer happens to hold — repeated
   * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} +
   * {@link SURFACE_COMPUTE_FENCE_PROBES} times: the leading alignment
   * probe(s) put every later probe at the phase a real dispatch actually
   * lands at, and only {@link surfaceComputeFenceRoundTripMs} gets to
   * see which is which (it discards the leading one(s) itself — see its
   * own doc for the tick-phase finding this fixes).
   *
   * MEASURED rather than assumed per browser: the constant is the
   * PLATFORM's (~2.4 ms Chrome, ~100 ms Firefox, same AMD adapter, same
   * build, measured by this very probe) and this renderer has no
   * business hard-coding either. It is paid INSIDE the frame's own
   * in-flight accounting so the renderer's `destroy()` still drains it, the token
   * is re-checked between probes so cancellation stays responsive, and
   * it hangs off the first real dispatch rather than the top of
   * the frame so a frame that never reaches one — the params-write
   * seam the tiling tests stop at — never pays for it either.
   *
   * IT STAYS UNCONDITIONAL, instrument or not. With the pass-duration
   * instrument live the sizers no longer read fence-subtracted wall —
   * but the calibration is once per session, it keeps the fallback
   * currency calibrated for the groups that must still use it (slot
   * exhaustion under a group pin, a mid-session instrument failure),
   * and `scripts/surface-fence-cost.probe.mjs` reads the calibrated
   * figure as its own regression signal in both currencies.
   *
   * Answers "cancelled" when the frame was cancelled mid-calibration,
   * "measured" when the probes' fences released everything staged ahead of
   * them, and "held" when an earlier frame had measured already.
   */
  async calibrate(
    queue: GPUQueue,
    /** Submit a null dispatch; answers `performance.now()` at its submit. */
    probe: () => number,
    cancelled: () => boolean,
    trace: (line: string) => void,
  ): Promise<"held" | "measured" | "cancelled"> {
    if (this.fenceMs !== null) return "held";
    const probes: number[] = [];
    const totalProbes =
      SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES + SURFACE_COMPUTE_FENCE_PROBES;
    for (let i = 0; i < totalProbes; i++) {
      const t0 = probe();
      await gpuDone(queue, queue.onSubmittedWorkDone());
      if (cancelled()) {
        return "cancelled";
      }
      probes.push(performance.now() - t0);
    }
    this.fenceMs = surfaceComputeFenceRoundTripMs(probes);
    this.readsClock =
      this.fenceMs <= SURFACE_COMPUTE_TS_FENCE_COST_MS &&
      !(await gpuUnnoticed(queue));
    // The trace lists EVERY timed probe, the alignment one included —
    // cheap context for reading a session's own calibration.
    // `surfaceComputeFenceRoundTripMs` is what discards the leading
    // one(s), not this line.
    trace(
      `fence calibrated ms=${this.fenceMs.toFixed(2)} probes=${probes
        .map((ms) => ms.toFixed(2))
        .join(",")} clock=${this.readsClock ? "gpu" : "wall"}`,
    );
    return "measured";
  }
}
