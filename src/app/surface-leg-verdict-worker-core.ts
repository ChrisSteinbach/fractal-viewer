/**
 * One Surface leg verdict, judged from the leg's two ENCODED keyframes:
 * the line `surface-leg-verdict.ts` words for what the block player will
 * do with the leg, on the documents it will decode. Pure, so the worker
 * entry (`surface-leg-verdict-worker.ts`) is thin glue and the client's
 * inline fallback (`surface-leg-verdict-client.ts`) runs this same
 * function: the Timeline's rows and live line and the preset menu's morph
 * marks get one verdict wherever it is computed.
 *
 * The engine is the session door's own choice
 * (`surfaceLegEngineOf` over `surfaceComputePreferred`), from the machine
 * facts the request carries, because a worker cannot read the page's.
 * Each keyframe decodes over a fresh initial state: a leg reads document
 * fields only, which the encoding carries whole.
 */
import { decodeScene } from "./persist";
import { fromSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import {
  surfaceLegEngineOf,
  surfaceLegForecast,
  surfaceLegForecastCopy,
} from "./surface-leg-verdict";
import type {
  SurfaceLegForecastCopy,
  SurfaceLegFrames,
} from "./surface-leg-verdict";

/** A leg to judge: its two keyframes and the machine facts a session
 * entered on the departure would meet. */
export interface SurfaceLegVerdictRequest {
  id: number;
  /** The departure keyframe's encoded document (`encodeScene`). */
  from: string;
  /** The arrival keyframe's encoded document. */
  to: string;
  /** Which line speaks: a timeline row, or the leg the scene being edited
   * would add (the live line, a preset mark). */
  where: "row" | "next";
  computeAvailable: boolean;
  /** The `?surfacecompute` diagnostic hatch. */
  computeForced: boolean;
}

export interface SurfaceLegVerdictResult {
  id: number;
  /** null when a keyframe does not decode or the forecast threw. */
  verdict: SurfaceLegForecastCopy | null;
}

/** The verdict on `request`'s leg, building its frames through `frames`
 * (kept across requests: a block's keyframes and a preset pass's
 * departure are built once). */
export function judgeSurfaceLegVerdict(
  request: SurfaceLegVerdictRequest,
  frames: SurfaceLegFrames,
): SurfaceLegVerdictResult {
  const { id, computeAvailable, computeForced } = request;
  const fromSnap = decodeScene(request.from);
  const toSnap = decodeScene(request.to);
  if (fromSnap === null || toSnap === null) return { id, verdict: null };
  const base = initialState(false);
  try {
    const forecast = surfaceLegForecast(
      fromSnapshot(fromSnap, base),
      fromSnapshot(toSnap, base),
      {
        computeAvailable,
        frames,
        engineOf: (_session, frame, doc) =>
          surfaceLegEngineOf(frame, doc, computeAvailable, computeForced),
      },
    );
    return { id, verdict: surfaceLegForecastCopy(forecast, request.where) };
  } catch (error) {
    console.warn("Timeline: a Surface leg verdict failed", error);
    return { id, verdict: null };
  }
}
