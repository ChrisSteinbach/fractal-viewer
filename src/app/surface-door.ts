/**
 * The one way into a Surface session.
 *
 * It asks for WebGPU first where that may have come back: a page can lose the
 * race against the browser's own graphics process and be told that there is no
 * card (webgpu-access.ts), and without this question it would draw on WebGL
 * until it is loaded again. The answer takes a moment that nobody notices.
 * Whatever happens in that moment comes first: with another entry, or another
 * renderer that is chosen, the entry that waited never happens.
 */
import type { RenderMode } from "./state-model";
import type { WebgpuAccess } from "../browser/webgpu-access";

/** What opens a renderer when nobody pressed its button: the link that asks for
 * it, or a ready-made scene, whose tip is said with the first picture. */
export interface Opener {
  readonly by: "link" | "readyMade";
  tip: string | null;
}

/** Whose button a session belongs to: Glass has its exact spheres drawn by
 * Surface. */
export type SurfaceSessionMode = "surface" | "glass";

/** How a session is entered. */
export interface SurfaceEntry {
  readonly mode: SurfaceSessionMode;
  /** Null: someone pressed Surface, or changed a scene that was open. */
  readonly opener: Opener | null;
  /** The view stays, even if the scene has just been opened. */
  readonly keepCamera: boolean;
}

export interface SurfaceDoorDeps {
  readonly webgpu: Pick<WebgpuAccess, "askOnce" | "heard" | "worthAsking">;
  readonly renderMode: () => RenderMode;
  readonly start: (entry: SurfaceEntry) => void;
  /** An entry that waited has happened, or never will. */
  readonly onWaitOver: () => void;
}

export class SurfaceDoor {
  private latest = 0;
  private asking: SurfaceSessionMode | null = null;

  constructor(private readonly app: SurfaceDoorDeps) {}

  /** An entry waits for the answer. The app still shows the renderer before
   * it. */
  get waiting(): boolean {
    return this.asking !== null;
  }

  get pendingMode(): SurfaceSessionMode | null {
    return this.asking;
  }

  enter(entry: SurfaceEntry): void {
    const { webgpu, renderMode, start, onWaitOver } = this.app;
    const turn = ++this.latest;
    this.asking = null;
    if (!webgpu.worthAsking) {
      start(entry);
      return;
    }
    const from = renderMode();
    this.asking = entry.mode;
    void webgpu.askOnce().then((answers) => {
      try {
        if (this.latest === turn) this.asking = null;
        if (turn !== this.latest || renderMode() !== from) return;
        webgpu.heard(answers);
        start(entry);
      } finally {
        onWaitOver();
      }
    });
  }

  /** Another renderer was chosen. */
  supersede(): void {
    this.latest++;
    this.asking = null;
  }
}
