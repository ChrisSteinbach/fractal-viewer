import type { RenderSessionHandle } from "./render-session";
import type { createSceneAssets } from "./scene-assets";
import type { RenderProgress } from "./render-progress";
import type { Guides } from "./guides";
import type { FlameWorkerCommand } from "./flame-worker-core";

import { setRenderMode, type AppState } from "./state";
import type { SceneSnapshot } from "./persist";
import { type SavedSceneMode } from "./collection";
import type { createThumbnails } from "./thumbnail-patch";

export interface WorkerSnapshot {
  currentDocument: () => SceneSnapshot;
  customMeshWires: ReturnType<typeof createSceneAssets>["customMeshWires"];
  fourDRenderSnapshot: () => Extract<
    FlameWorkerCommand,
    { type: "start" }
  >["fourD"];
}

export interface SessionHost {
  state: AppState;
  refreshUi: () => void;
  guides: Pick<Guides, "refresh">;
  thumbnails: Pick<
    ReturnType<typeof createThumbnails>,
    "firstFrame" | "dropStale"
  >;
  renderProgress: Pick<RenderProgress, "restart" | "changed">;
  noteRenderProgress: (
    mode: SavedSceneMode,
    done: number,
    budget: number,
  ) => void;
  trackAutoBackground: () => void;
}

export interface SampledHost extends SessionHost, WorkerSnapshot {
  nextRenderSeed: () => number;
  showRenderError: (message?: string) => void;
  createWorker: () => Worker;
  deviceMemory: () => number | undefined;
  coarsePointer: () => boolean;
}
/** Exiting a stale worker must never change the current renderer. Release
 * the visible overlay only on a real departure. Even a hidden session owes
 * thumbnail cleanup and a wake for an export waiting on its last progress. */
export function leaveSampledSession(
  app: SessionHost,
  mode: "solid" | "flame",
  repaint: () => void,
) {
  if (app.state.renderMode === mode) {
    app.state = setRenderMode(app.state, "points");
    app.trackAutoBackground();
    repaint();
  }
  app.thumbnails.dropStale();
  app.guides.refresh();
  app.refreshUi();
  app.renderProgress.changed();
}

// The one worker-host lifecycle every rendering worker shares,
// so the detach-before-terminate discipline can't drift per site: attach
// the message/error handlers behind a live gate (onmessageerror only when
// the caller handles one), and a terminate that detaches them BEFORE
// worker.terminate().
export function createWorkerHost<Command, Event>(
  worker: Worker,
  onEvent: (event: Event) => void,
  onError: (event: ErrorEvent) => void,
  onMessageError?: (event: MessageEvent) => void,
): { post: (command: Command) => void; terminate: () => void } {
  let live = true;
  worker.onmessage = (event: MessageEvent<Event>) => {
    if (live) onEvent(event.data);
  };
  worker.onerror = (event) => {
    if (live) onError(event);
  };
  if (onMessageError) {
    worker.onmessageerror = (event) => {
      if (live) onMessageError(event);
    };
  }
  return {
    post: (command) => worker.postMessage(command),
    terminate: () => {
      // Detach the handlers BEFORE terminating so a message the worker
      // already queued to this thread can't still reach a handler acting
      // for a host that has been torn down (a stale "error" exiting a
      // render session after re-entry; an already-queued reply reaching a
      // generator that has moved on). A terminated worker posts nothing
      // new; this closes the already-queued gap. The live gate is the
      // second half: a handler reference captured by an event already
      // dispatching stays inert.
      live = false;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    },
  };
}

/** The session only takes ownership once the initial message was accepted. */
export function postWorkerStart<C>(
  host: RenderSessionHandle<C>,
  command: C,
): RenderSessionHandle<C> {
  try {
    host.post(command);
    return host;
  } catch (error) {
    host.terminate();
    throw error;
  }
}
