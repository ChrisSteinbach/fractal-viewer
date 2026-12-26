/**
 * How far the renderers are with their pictures, and a call for whoever waits
 * for one of them: a clip that stands still until a keyframe is drawn, or Save
 * PNG.
 */
import type { SavedSceneMode } from "./collection";

export class RenderProgress {
  private readonly done = new Set<SavedSceneMode>();
  private readonly shares = new Map<SavedSceneMode, number>();
  private waiting: (() => void)[] = [];

  /** Whether the picture in `mode` is finished. Every session starts one. */
  finished(mode: SavedSceneMode): boolean {
    return this.done.has(mode);
  }

  /** How much of it is there, from 0 to 1. */
  share(mode: SavedSceneMode): number {
    return this.shares.get(mode) ?? 0;
  }

  /** A session starts its picture. */
  restart(mode: SavedSceneMode): void {
    this.done.delete(mode);
    this.shares.delete(mode);
  }

  /** `done` of `budget` is there. A picture that is finished can go back to
   * being unfinished, when its budget grows. */
  report(mode: SavedSceneMode, done: number, budget: number): void {
    this.shares.set(mode, budget > 0 ? Math.min(1, done / budget) : 0);
    if (done >= budget) this.done.add(mode);
    else this.done.delete(mode);
  }

  /** Something has changed that someone may wait for: a picture has come
   * further, a renderer has gone, a show has stopped, an export was given up.
   * Each looks for itself whether it was the thing. */
  changed(): void {
    const { waiting } = this;
    this.waiting = [];
    for (const wake of waiting) wake();
  }

  /** Resolves with the next {@link changed}. */
  next(): Promise<void> {
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Wait for the picture in `mode`, which has just been told to start over.
   * The last word on the one before can still be on its way from the worker, so
   * "finished" counts only after it was not. False if `gone` says first that
   * none will come. */
  async redrawn(mode: SavedSceneMode, gone: () => boolean): Promise<boolean> {
    for (const finished of [false, true]) {
      while (this.finished(mode) !== finished) {
        if (gone()) return false;
        await this.next();
      }
    }
    return true;
  }
}
