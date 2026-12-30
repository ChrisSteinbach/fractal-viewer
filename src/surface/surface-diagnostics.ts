/**
 * The compute frame loop's diagnostic switches, read from the address once at
 * start-up: tracing, and pins on the sizing dials. Off unless the URL asks,
 * the same convention as the state disclosures.
 */
import {
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
} from "./surface-compute-pins";

declare global {
  interface Window {
    /** `?surfacetrace`'s ring buffer of frame-loop trace lines — see
     * setSurfaceComputeTrace. */
    __surfaceTraceLog?: string[];
  }
}

export function installSurfaceDiagnostics(search: string): void {
  const query = new URLSearchParams(search);

  // `?surfacetrace` opts the compute renderer's frame loop into
  // per-frame tracing (setSurfaceComputeTrace) — a capped ring buffer plus
  // a live console.debug feed, so a wedged frame's stuck await shows up
  // without shipping the instrumentation to every render. Diagnostics
  // only, off unless the URL asks, same convention as ?surfacestate above.
  if (query.has("surfacetrace")) {
    const traceLog: string[] = [];
    setSurfaceComputeTrace((line) => {
      traceLog.push(line);
      if (traceLog.length > 6000) traceLog.splice(0, traceLog.length - 6000);
      console.debug(`[surfacetrace] ${line}`);
    });
    window.__surfaceTraceLog = traceLog;
  }

  // `?surfacemarchchunk=N` / `?surfacemarchsteps=S` / `?surfaceshadehits=H`
  // pin the compute frame loop's three sizing dials so each one's cost can be
  // priced against the width it runs at, independently of the estimate that
  // normally picks that width — the discriminating experiment the two-term
  // shade cost model's own record demands of any per-unit cost claim.
  // `?surfacefencegroup=N` pins the fourth dial, how many dispatches one
  // fence stands behind, where N=1 is the pre-grouping loop exactly.
  // `?surfacesichunk=N` pins a FIXED sphere-inversion glass continuation
  // quantum at session create, switching the per-submission ladder off.
  // `?surfacets=0` pins the measurement currency itself to the
  // fence-subtracted wall share, which is the GPU-side timestamp
  // instrument's A/B arm on a device that carries it. Diagnostics only,
  // same URL convention as ?surfacetrace above; see
  // setSurfaceComputeSchedulePins.
  const pin = (name: string): number | null => {
    const raw = query.get(name);
    const n = raw === null ? NaN : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 1 ? n : null;
  };
  setSurfaceComputeSchedulePins({
    marchChunk: pin("surfacemarchchunk"),
    marchSteps: pin("surfacemarchsteps"),
    shadeHits: pin("surfaceshadehits"),
    fenceGroup: pin("surfacefencegroup"),
    siTransportChunk: pin("surfacesichunk"),
    siExactNormal: query.get("surfacesinormal") === "exact",
    siJointOff: query.get("surfacesijoint") === "0",
    siShapeOff: query.get("surfacesishape") === "0",
    siSpecOff: query.get("surfacesispec") === "0",
    siTransportLogOff: query.get("surfacesilog") === "0",
    timestamps:
      query.get("surfacets") === null ? null : query.get("surfacets") !== "0",
  });
}
