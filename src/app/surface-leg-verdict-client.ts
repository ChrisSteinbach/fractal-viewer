/**
 * The main-thread client for the Surface leg verdict worker. The
 * Timeline's leg verdicts (its rows and the live line under Add keyframe),
 * the preset menu's morph marks and the Evolve dialog's morph option ask
 * it, and it judges each leg OFF the main thread, by
 * `surface-leg-verdict-worker-core.ts`'s one function.
 *
 * WHY A WORKER (MEASURED 2026-12-08, CPU-side, the dev box): a verdict
 * builds the leg's end frames and its midpoint, each a distance-estimator
 * build. A 3D IFS builds in milliseconds; a 4D fold system takes about a
 * second. Pentatope Gasket to Hyperbox KIFS on compute builds its arrival
 * in 1.0 s and forecasts in 3.2 s, and a preset pass from a 4D keyframe
 * meets several such legs (3.8 s and 4.5 s in all, from Pentatope Gasket
 * and Hyper-Menger). Judged on the main thread, as the rows and the live
 * line first were, a leg like that froze the page for seconds, and the
 * live line re-judged it on every settled edit.
 *
 * Policy: at most one request in flight. Waiting requests are served by
 * priority ({@link SURFACE_LEG_VERDICT_PRIORITY}: the live line and
 * Evolve, then rows, then marks), oldest first within one. A request no
 * asker still wants (`current` false) is dropped before it is sent, so a
 * superseded pass costs at most the leg already in flight. Verdicts are
 * kept by everything the judgment reads ({@link surfaceLegVerdictKey}),
 * so an unedited leg is judged once whoever asks, and an identical
 * request already waiting shares the answer.
 *
 * Fallback: a leg is judged INLINE, by the same function, when no worker
 * serves (none can be made, or it crashed: the shipped behavior, slow legs
 * and all), and when a keyframe holds an imported mesh, whose assets live
 * in the page's registry only. Inline judgments run one per task.
 */
import { LruMap } from "../browser/lru-map";
import type { SurfaceLegForecastCopy } from "./surface-leg-verdict";
import type {
  SurfaceLegVerdictRequest,
  SurfaceLegVerdictResult,
} from "./surface-leg-verdict-worker-core";

/** The client's handle on the real worker. Implementations detach their
 * handlers before terminating (`worker-host.ts`'s `createWorkerHost`). */
export interface SurfaceLegVerdictWorkerHandle {
  post(request: SurfaceLegVerdictRequest): void;
  terminate(): void;
}

export interface SurfaceLegVerdictClientDeps {
  /** Spawn the worker wired to `onResult`/`onError`, or null (or throw)
   * when workers are unavailable. Called lazily, at most once: a worker
   * that fails is not replaced. */
  createWorker(
    onResult: (result: SurfaceLegVerdictResult) => void,
    onError: (error: unknown) => void,
  ): SurfaceLegVerdictWorkerHandle | null;
  /** `judgeSurfaceLegVerdict` on this thread, for the fallback. */
  judgeInline(request: SurfaceLegVerdictRequest): SurfaceLegVerdictResult;
  /** Whether an encoded keyframe can only be judged on this thread. */
  needsPage(encoded: string): boolean;
  /** Run a continuation on a later task; `setTimeout(run, 0)` by default. */
  defer?(run: () => void): void;
  /** A worker failure, informational: the client has already moved to
   * inline judgments. */
  onError?(error: unknown): void;
}

/** A leg to judge, without the wire's id. */
export type SurfaceLegVerdictAsk = Omit<SurfaceLegVerdictRequest, "id">;

/** Who asks, in the order waiting requests are served. */
export const SURFACE_LEG_VERDICT_PRIORITY = {
  live: 0,
  row: 1,
  mark: 2,
} as const;

export type SurfaceLegVerdictPriority =
  (typeof SURFACE_LEG_VERDICT_PRIORITY)[keyof typeof SURFACE_LEG_VERDICT_PRIORITY];

type Verdict = SurfaceLegForecastCopy | null;

interface Job {
  key: string;
  ask: SurfaceLegVerdictAsk;
  priority: number;
  /** Arrival order, the tiebreak within a priority. */
  order: number;
  /** One per asker: whether it still wants the verdict. */
  wanted: (() => boolean)[];
  resolvers: ((verdict: Verdict) => void)[];
  /** The wire id once sent. */
  id?: number;
}

/** Kept verdicts: a few preset passes' worth beside the timeline's. */
const KEPT_VERDICTS = 512;
/** Kept answers to `needsPage`, by encoded keyframe. */
const KEPT_PAGE_FACTS = 64;

/** Everything a judgment reads, as one key. */
export function surfaceLegVerdictKey(ask: SurfaceLegVerdictAsk): string {
  const engine = ask.computeAvailable ? "compute" : "webgl";
  const forced = ask.computeForced ? "forced" : "routed";
  return `${ask.where}:${engine}:${forced}:${ask.from}:${ask.to}`;
}

export class SurfaceLegVerdictClient {
  private readonly verdicts = new LruMap<string, Verdict>(KEPT_VERDICTS);
  private readonly pageFacts = new LruMap<string, boolean>(KEPT_PAGE_FACTS);
  private readonly queue: Job[] = [];
  private inFlight: Job | null = null;
  private worker: SurfaceLegVerdictWorkerHandle | null = null;
  private workerFailed = false;
  private nextId = 1;
  private nextOrder = 0;

  constructor(private readonly deps: SurfaceLegVerdictClientDeps) {}

  /** The kept verdict on `ask`'s leg: undefined when it is not judged yet,
   * null when judging it found none (a keyframe that does not decode). */
  kept(ask: SurfaceLegVerdictAsk): Verdict | undefined {
    return this.verdicts.get(surfaceLegVerdictKey(ask));
  }

  /**
   * The verdict on `ask`'s leg: kept at once, else judged in turn
   * ({@link SURFACE_LEG_VERDICT_PRIORITY}). Resolves null, unjudged, when
   * every asker's `current` has turned false before the leg was sent.
   */
  judge(
    ask: SurfaceLegVerdictAsk,
    priority: SurfaceLegVerdictPriority,
    current: () => boolean = () => true,
  ): Promise<Verdict> {
    const kept = this.kept(ask);
    if (kept !== undefined) return Promise.resolve(kept);
    const key = surfaceLegVerdictKey(ask);
    return new Promise((resolve) => {
      if (this.inFlight?.key === key) {
        this.inFlight.resolvers.push(resolve);
        return;
      }
      const waiting = this.queue.find((job) => job.key === key);
      if (waiting !== undefined) {
        waiting.resolvers.push(resolve);
        waiting.wanted.push(current);
        waiting.priority = Math.min(waiting.priority, priority);
        return;
      }
      this.queue.push({
        key,
        ask,
        priority,
        order: this.nextOrder++,
        wanted: [current],
        resolvers: [resolve],
      });
      this.pump();
    });
  }

  /** Stop the worker and drop every waiting request (resolved null). */
  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.workerFailed = true;
    const dropped = [...this.queue, ...(this.inFlight ? [this.inFlight] : [])];
    this.queue.length = 0;
    this.inFlight = null;
    for (const job of dropped) {
      for (const resolve of job.resolvers) resolve(null);
    }
  }

  private pump(): void {
    if (this.inFlight !== null) return;
    const job = this.take();
    if (job === null) return;
    const id = this.nextId++;
    job.id = id;
    this.inFlight = job;
    const request: SurfaceLegVerdictRequest = { id, ...job.ask };
    const worker = this.onPage(job.ask) ? null : this.ensureWorker();
    if (worker === null) {
      this.judgeInlineLater(request);
      return;
    }
    worker.post(request);
  }

  /** The next job: the most urgent, oldest first, after dropping every
   * job no asker wants any more. */
  private take(): Job | null {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const job = this.queue[i];
      if (job.wanted.some((wanted) => wanted())) continue;
      this.queue.splice(i, 1);
      for (const resolve of job.resolvers) resolve(null);
    }
    if (this.queue.length === 0) return null;
    let best = 0;
    for (let i = 1; i < this.queue.length; i++) {
      const a = this.queue[i];
      const b = this.queue[best];
      if (
        a.priority < b.priority ||
        (a.priority === b.priority && a.order < b.order)
      ) {
        best = i;
      }
    }
    return this.queue.splice(best, 1)[0];
  }

  private settle(result: SurfaceLegVerdictResult): void {
    const job = this.inFlight;
    if (job === null || job.id !== result.id) return;
    this.inFlight = null;
    this.verdicts.set(job.key, result.verdict);
    for (const resolve of job.resolvers) resolve(result.verdict);
    this.pump();
  }

  private judgeInlineLater(request: SurfaceLegVerdictRequest): void {
    const run = (): void => {
      if (this.inFlight?.id !== request.id) return;
      this.settle(this.deps.judgeInline(request));
    };
    if (this.deps.defer) this.deps.defer(run);
    else setTimeout(run, 0);
  }

  private ensureWorker(): SurfaceLegVerdictWorkerHandle | null {
    if (this.workerFailed) return null;
    if (this.worker !== null) return this.worker;
    try {
      this.worker = this.deps.createWorker(
        (result) => this.settle(result),
        (error) => this.fail(error),
      );
    } catch (error) {
      this.worker = null;
      this.deps.onError?.(error);
    }
    if (this.worker === null) this.workerFailed = true;
    return this.worker;
  }

  /** The worker crashed: judge from now on here, the leg in flight first. */
  private fail(error: unknown): void {
    this.worker?.terminate();
    this.worker = null;
    this.workerFailed = true;
    this.deps.onError?.(error);
    const job = this.inFlight;
    if (job?.id !== undefined)
      this.judgeInlineLater({ id: job.id, ...job.ask });
  }

  /** Whether either keyframe can only be judged on this thread. */
  private onPage(ask: SurfaceLegVerdictAsk): boolean {
    return this.needsPage(ask.from) || this.needsPage(ask.to);
  }

  private needsPage(encoded: string): boolean {
    const kept = this.pageFacts.get(encoded);
    if (kept !== undefined) return kept;
    const needs = this.deps.needsPage(encoded);
    this.pageFacts.set(encoded, needs);
    return needs;
  }
}
