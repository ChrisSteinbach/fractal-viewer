/**
 * The main-thread client for the live point cloud's generation worker:
 * owns the request/response policy that lets the interactive cloud
 * regenerate off the main thread without ever showing torn or out-of-order
 * results.
 *
 * Policy, in one breath: **at most one request in flight; latest state wins.**
 * A request made while one is computing is not queued — it parks in a single
 * `pending` slot, and each newer request overwrites it (OR-merging the
 * `replaced`/`fit` delivery flags, so a superseded preset load's "fresh
 * visit" resets and camera fit survive into the request that actually runs).
 * Only requests for the same document can inherit those flags. A document
 * replacement retires both slots before its first sample is requested.
 * When the in-flight result lands, the pending request (if any) is posted
 * immediately, then the result is delivered. Combined with `main.ts`'s rAF
 * coalescer in front, a drag burst degrades gracefully: the cloud updates
 * as fast as one generation takes, showing every result it finishes,
 * always converging on the latest state.
 *
 * Fallback, because the live cloud IS the app (unlike the optional flame/
 * solid overlays, a dead worker here would mean a dead viewer): if the worker
 * can't be created, fails to load (e.g. a stale-deploy 404), or crashes, the
 * generator flips permanently to running {@link CloudGeneratorDeps.computeSync}
 * — the exact same pure `generateCloud` the worker runs — on the main thread:
 * jankier but correct. Each run is a task of its own, never inside the call
 * that asked for it: a load arms what its landing brings just after its
 * request went out (`load-hints.ts`), so a cloud that landed at once would
 * find nothing. The freshest outstanding request is re-run after a failure (a
 * synchronous post throw included), so a request can never be silently lost to
 * a crash.
 *
 * Everything is injected (worker factory, sync compute, delivery callback),
 * so the whole policy is unit-tested without a real Worker — the same
 * discipline as `edit-session.ts` and `regen-scheduler.ts`.
 */
import type { CloudRequest, CloudResult } from "./cloud-worker-core";
import { MAX_CUSTOM_MESH_RUNTIME_ASSETS } from "../shape/mesh-asset";
import { LruMap } from "../browser/lru-map";

/** What a request looks like before the generator stamps its `id`. */
export type CloudParams = Omit<CloudRequest, "id">;

/** The generator's handle on the real worker — post + terminate, mirroring
 * `render-session.ts`'s `RenderSessionHandle`. */
export interface CloudWorkerHandle {
  post(request: CloudRequest): void;
  /** Tear the worker down. Implementations should detach their message/error
   * handlers first so an already-queued event can't reach a generator that
   * has moved on (same closed gap as the flame worker host's terminate). */
  terminate(): void;
}

export interface CloudGeneratorDeps {
  /**
   * Spawn the generation worker, wiring `onResult`/`onError` to its message/
   * error events. Return `null` (or throw) when workers are unavailable —
   * the generator then runs on the main thread from the start. Called once, at
   * construction, so the worker script starts loading during boot and is
   * warm by the first drag. Logging the failure that `onError` reports is
   * the implementation's business (main.ts logs in its onerror wiring, like
   * the flame/voxel hosts), keeping this policy module console-silent.
   */
  createWorker: (
    onResult: (result: CloudResult) => void,
    onError: () => void,
  ) => CloudWorkerHandle | null;
  /** The same pure compute the worker runs (`generateCloud`) — the
   * main-thread fallback, and {@link CloudGenerator.generateSync}'s path. */
  computeSync: (request: CloudRequest) => CloudResult;
  /** Run `task` once everything the current one still does is done. Defaults
   * to a zero timeout; injected by tests. */
  defer?: (task: () => void) => void;
  /** Deliver a finished result together with the request that produced it
   * (whose `replaced`/`fit` flags the arrival handler acts on) and the
   * generation's measured latency in ms — post→reply on the worker path,
   * around the compute on the main thread — which feeds the morph's
   * adaptive point budget (`morph-budget.ts`). Never called for a
   * result a newer `generateSync` has already superseded. */
  onResult: (
    result: CloudResult,
    request: CloudRequest,
    elapsedMs: number,
  ) => void;
  /** Monotonic clock in ms backing that measurement. Defaults to
   * `performance.now()`; injected by tests. */
  now?: () => number;
}

export class CloudGenerator {
  private readonly deps: CloudGeneratorDeps;
  private readonly now: () => number;
  private readonly defer: (task: () => void) => void;
  private worker: CloudWorkerHandle | null = null;
  /** Content ids already installed in the current persistent worker realm.
   * The authoritative request retained in `inFlight`/`pending` keeps its
   * complete wires for recovery on the main thread; only the posted clone is
   * filtered. */
  private readonly workerMeshAssetIds = new LruMap<string, true>(
    MAX_CUSTOM_MESH_RUNTIME_ASSETS,
  );
  /** True once the generator has given up on the worker and computes on the
   * main thread. Never reset: a worker that failed once (missing chunk,
   * crash) would just fail again. */
  private broken = false;
  private nextId = 1;
  /** The request the worker is computing right now, or null when idle. */
  private inFlight: CloudRequest | null = null;
  /** Clock reading when {@link inFlight} was posted — the start of the
   * latency measurement `onResult` reports. */
  private sentAtMs = 0;
  /** The single latest-wins slot for a request made while one is in flight,
   * or, without a worker, waiting for its own task. */
  private pending: CloudRequest | null = null;
  /** Whether that task is on its way. */
  private deferred = false;
  /** Results with `id` below this were superseded by a `generateSync` and
   * must not be delivered (their arrival still dispatches `pending`). */
  private staleBelowId = 0;
  /** Resolvers for callers awaiting {@link settle}, parked while the
   * generator is not yet fully idle. */
  private settledResolvers: (() => void)[] = [];

  constructor(deps: CloudGeneratorDeps) {
    this.deps = deps;
    this.now = deps.now ?? ((): number => performance.now());
    this.defer = deps.defer ?? ((task): unknown => setTimeout(task, 0));
    try {
      this.worker = deps.createWorker(
        (result) => this.handleResult(result),
        () => this.handleError(),
      );
    } catch {
      this.worker = null;
    }
    if (this.worker === null) this.broken = true;
  }

  /**
   * The id the next request — `request()` or `generateSync()` — will be
   * stamped with. Ids are monotonic, so every request posted from here on
   * satisfies `id >= peekNextId()`. main.ts's pending load hints record this
   * when a load's opening clear runs (load-hints.ts) — BEFORE
   * the load posts any of its own requests — so an arrival below the
   * recorded id is an in-flight leftover of a PREVIOUS load and must not
   * consume them, while the load's own requests (including one posted
   * synchronously inside its apply) all sit at or above it.
   */
  peekNextId(): number {
    return this.nextId;
  }

  /** A load (including Undo in place) owns its own camera and visit intent.
   * Keep the worker busy until the outstanding reply drains, but discard its
   * picture, any parked predecessor and their fit/replacement flags. */
  beginDocument(): void {
    this.staleBelowId = this.nextId;
    this.pending = null;
    this.flushSettled();
  }

  /** Request a generation of `params`. Latest-wins: see the module doc. */
  request(params: CloudParams): void {
    const request: CloudRequest = { ...params, id: this.nextId++ };
    if (this.broken) {
      this.park(request);
      this.computePending();
    } else if (this.inFlight !== null) {
      this.park(request);
    } else {
      this.send(request);
    }
  }

  private park(request: CloudRequest): void {
    this.pending =
      this.pending === null
        ? request
        : {
            ...request,
            replaced: this.pending.replaced || request.replaced,
            fit: this.pending.fit || request.fit,
          };
  }

  /** Compute the parked request on the main thread, in a task of its own (see
   * the module doc). */
  private computePending(): void {
    if (this.deferred) return;
    this.deferred = true;
    this.defer(() => {
      this.deferred = false;
      const request = this.pending;
      this.pending = null;
      if (request !== null) this.computeAndDeliver(request);
    });
  }

  /**
   * Generate and deliver synchronously, on the main thread, even when the
   * worker is healthy — the boot path, so the first paint still includes the
   * cloud (and `npm run smoke`'s timing is untouched) instead of flashing an
   * empty backdrop for a worker round-trip. Anything outstanding was built
   * from OLDER state than this call snapshots, so it is superseded whole:
   * the parked pending request (if any) is dropped rather than pointlessly
   * computed, and the in-flight result's eventual delivery is suppressed.
   */
  generateSync(params: CloudParams): void {
    const request: CloudRequest = { ...params, id: this.nextId++ };
    this.staleBelowId = request.id;
    this.pending = null;
    this.computeAndDeliver(request);
  }

  /**
   * Resolves once the generator is fully drained: no request in flight,
   * nothing parked in `pending`, and every settled result already
   * delivered via `onResult` — not merely posted. Resolves immediately
   * when already idle. The offline frame-exact video export awaits this
   * between issuing a frame's generation request and rendering/encoding
   * that frame, so each exported frame shows exactly its own sample
   * rather than a stale or still-computing one. Multiple concurrent
   * callers all resolve together.
   */
  settle(): Promise<void> {
    if (this.inFlight === null && this.pending === null) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.settledResolvers.push(() => resolve());
    });
  }

  /** Run `request` through the main-thread compute and deliver it, timing
   * the compute for `onResult`'s latency report. */
  private computeAndDeliver(request: CloudRequest): void {
    const startedAtMs = this.now();
    const result = this.deps.computeSync(request);
    this.deps.onResult(result, request, this.now() - startedAtMs);
    this.flushSettled();
  }

  private send(request: CloudRequest): void {
    this.inFlight = request;
    this.sentAtMs = this.now();
    let workerRequest = request;
    if (
      request.meshAssets !== undefined ||
      request.meshAssetIds !== undefined
    ) {
      const activeIds =
        request.meshAssetIds ??
        request.meshAssets?.map((asset) => asset.id) ??
        [];
      const missing = new Set(
        activeIds.filter((id) => !this.workerMeshAssetIds.has(id)),
      );
      for (const id of activeIds) this.workerMeshAssetIds.touch(id);
      const meshAssets = request.meshAssets?.filter((asset) =>
        missing.has(asset.id),
      );
      for (const asset of meshAssets ?? []) {
        this.workerMeshAssetIds.set(asset.id, true);
      }
      workerRequest = {
        ...request,
        meshAssetIds: activeIds.length > 0 ? activeIds : undefined,
        meshAssets:
          meshAssets !== undefined && meshAssets.length > 0
            ? meshAssets
            : undefined,
      };
    }
    try {
      this.worker?.post(workerRequest);
    } catch {
      // A synchronous post throw (e.g. a future non-cloneable field riding
      // the request) leaves this request with no result and no error event
      // ever coming — the stranded in-flight slot would park every later
      // request and settle() forever. Take the same permanent fallback an
      // async worker crash takes: handleError parks whatever is outstanding
      // for its own task, so inFlight must still be set when it is called here.
      this.handleError();
    }
  }

  private handleResult(result: CloudResult): void {
    const request = this.inFlight;
    // Only the reply to the in-flight request counts; anything else is a
    // stray from a torn-down state and is dropped (belt-and-braces — the
    // at-most-one-in-flight policy means it shouldn't occur).
    if (request === null || result.id !== request.id) return;
    // Read the latency before posting the successor — send() restamps the
    // measurement start for the next request.
    const elapsedMs = this.now() - this.sentAtMs;
    this.inFlight = null;
    const next = this.pending;
    this.pending = null;
    // Post the successor BEFORE delivering: the worker starts on the newer
    // request while the main thread uploads this result.
    if (next !== null) this.send(next);
    if (result.id >= this.staleBelowId) {
      this.deps.onResult(result, request, elapsedMs);
    }
    // If next !== null, inFlight is that successor and the generator is
    // NOT idle — flushSettled correctly leaves settle() waiters parked
    // until the successor's own arrival flushes again.
    this.flushSettled();
  }

  private handleError(): void {
    if (this.broken) return; // already fallen back; a second event changes nothing.
    this.broken = true;
    const worker = this.worker;
    this.worker = null;
    this.workerMeshAssetIds.clear();
    worker?.terminate();
    // The freshest outstanding request still deserves its cloud, with the
    // delivery flags of the one it supersedes. (pending is by construction
    // newer than inFlight.)
    const { inFlight, pending } = this;
    this.inFlight = null;
    // A worker failure cannot resurrect a retired picture or pass its fit
    // to the current document through the fallback's coalescing slot.
    this.pending =
      inFlight && inFlight.id >= this.staleBelowId ? inFlight : null;
    if (pending !== null) this.park(pending);
    if (this.pending !== null) this.computePending();
    this.flushSettled();
  }

  /** Resolve and clear every {@link settle} waiter, if the generator has
   * just become fully idle. Called from the end of every method that can
   * leave it idle: `handleResult` (after posting any parked successor —
   * see the comment there), `computeAndDeliver` (the main-thread fallback
   * and `generateSync`, the latter of which can leave a stale worker
   * request in flight, in which case this correctly leaves waiters parked
   * for that request's own arrival), and `handleError` (covers the case
   * where an error arrives with nothing outstanding to re-run, so
   * `computeAndDeliver` never fires). Redundant calls are
   * harmless — idle is idle, and an empty waiter list is a no-op. */
  private flushSettled(): void {
    if (this.inFlight !== null || this.pending !== null) return;
    const resolvers = this.settledResolvers;
    this.settledResolvers = [];
    for (const resolve of resolvers) resolve();
  }
}
