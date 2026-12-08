/**
 * The Surface leg verdict worker's entry point: thin `self.onmessage` /
 * `postMessage` glue around {@link judgeSurfaceLegVerdict}, which owns the
 * logic. Verified by running the app, like `surface-grid-worker.ts`, whose
 * narrowed `self` typing this mirrors (see `flame-worker.ts`'s doc for why
 * the ambient `webworker` lib can't be used).
 *
 * One request at a time: the client keeps at most one in flight and owns
 * the queue, so a reply is always for the message being handled. The
 * frames persist across requests, so a block's keyframes and a preset
 * pass's departure are each built once.
 */
import { SurfaceLegFrames } from "./surface-leg-verdict";
import { judgeSurfaceLegVerdict } from "./surface-leg-verdict-worker-core";
import type {
  SurfaceLegVerdictRequest,
  SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";

interface SurfaceLegVerdictWorkerScope {
  postMessage(message: SurfaceLegVerdictResult): void;
  onmessage: ((event: MessageEvent<SurfaceLegVerdictRequest>) => void) | null;
}

const scope = self as unknown as SurfaceLegVerdictWorkerScope;

const frames = new SurfaceLegFrames(32);

scope.onmessage = (event) => {
  scope.postMessage(judgeSurfaceLegVerdict(event.data, frames));
};
