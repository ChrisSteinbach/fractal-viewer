/**
 * The shows that go on by themselves until somebody stops them: Drift, which
 * rolls one new system after another, and the collection's, which goes through
 * the saved scenes, newest first, and starts over at the end. 3D and 4D.
 *
 * drift.ts says when the next leg is due, drift-policy.ts what ends a show. A
 * leg is a load like any other, but morphs slowly, and the camera frames each
 * new shape instead of cutting to a saved view: a cut would break the calm. A
 * saved scene plays in the renderer it was saved from, and the show waits there
 * until its picture is finished.
 */
import type { SavedSceneMode, SceneCollection } from "./collection";
import {
  DRIFT_DWELL_MS,
  DRIFT_MORPH_MS,
  DRIFT_RENDER_LINGER_MS,
  DriftShow,
} from "./drift";
import { DriftPolicy } from "./drift-policy";
import { decodeScene } from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";

export type DriftSource = "random" | "collection";

export interface DriftPlaybackDeps {
  readonly reducedMotion: () => boolean;
  readonly collection: Pick<SceneCollection, "after" | "all" | "size">;
  /** Load what these scenes need, and keep it until the answer is called. Null
   * if that fails, or if one of them cannot be read. */
  readonly holdMeshes: (
    encoded: readonly string[],
  ) => Promise<(() => void) | null>;
  /** Whether a renderer is still at work on the picture on screen. */
  readonly rendering: () => boolean;
  /** Morph to a new random system within `ms`. */
  readonly roll: (ms: number) => void;
  /** Morph to `scene` within `ms`, and on to its renderer. */
  readonly load: (
    scene: SceneSnapshot,
    ms: number,
    mode: SavedSceneMode | undefined,
  ) => void;
  /** A show begins. */
  readonly onStart: (source: DriftSource) => void;
  /** It has ended. `notify`: by something that the user did elsewhere. */
  readonly onStopped: (notify: boolean) => void;
}

export class DriftPlayback {
  private readonly show = new DriftShow(() => performance.now());
  private readonly policy: DriftPolicy;
  private source: DriftSource = "random";
  /** The saved scene that the show set out for last. */
  private last: string | null = null;
  private releaseMeshes: (() => void) | null = null;

  constructor(private readonly app: DriftPlaybackDeps) {
    this.policy = new DriftPolicy({
      show: this.show,
      reducedMotion: app.reducedMotion,
      onStopped: (notify) => {
        this.keepMeshes(null);
        app.onStopped(notify);
      },
    });
  }

  /** The Drift button: start, or stop whichever show runs. */
  toggle(): void {
    if (this.show.active) this.policy.stop();
    else if (!this.app.reducedMotion()) this.start("random");
  }

  /** The collection's button: its scenes from the first one on, unless
   * something speaks against it by the time they are ready. */
  async playCollection(): Promise<void> {
    const { app } = this;
    const scenes = this.signature();
    if (!this.canPlayCollection()) return;
    const release = await app.holdMeshes(
      app.collection.all().map(({ encoded }) => encoded),
    );
    if (
      release === null ||
      !this.canPlayCollection() ||
      this.signature() !== scenes
    ) {
      release?.();
      return;
    }
    this.last = null;
    this.start("collection");
    this.keepMeshes(release);
    // The picture on screen gets its time, too.
    if (app.rendering()) this.show.hold();
  }

  stop(opts?: { notify?: boolean }): void {
    this.policy.stop(opts);
  }

  /** The collection is about to change. A show of it ends: what it needs was
   * loaded for the scenes as they were. */
  collectionChanges(): void {
    if (this.source === "collection") this.policy.stop({ notify: true });
  }

  /** One frame of the page. */
  tick(): void {
    if (this.show.frame()) this.policy.advance(() => this.leg());
  }

  /** Points gives way to another renderer. The collection's show waits for its
   * picture. Drift ends: it rolls its systems for Points. */
  rendererOpens(): void {
    if (this.show.active && this.source === "collection") this.show.hold();
    else this.policy.stop();
  }

  /** The picture that the show may wait for is finished, or will never be. */
  pictureFinished(): void {
    this.show.resumeAfter(DRIFT_RENDER_LINGER_MS);
  }

  /** Points is on screen. If the show waits all the same, its renderer has gone
   * before it was finished. */
  pointsShown(): void {
    this.show.resumeAfter(DRIFT_DWELL_MS);
  }

  private start(source: DriftSource): void {
    this.app.onStart(source);
    this.source = source;
    this.show.start();
  }

  /** False when there is nothing to play. */
  private leg(): boolean {
    const { collection, load, roll } = this.app;
    if (this.source === "random") {
      roll(DRIFT_MORPH_MS);
      return true;
    }
    const next = collection.after(this.last);
    const scene = next && decodeScene(next.encoded);
    if (!scene) return false;
    load(scene, DRIFT_MORPH_MS, next.mode);
    this.last = next.id;
    return true;
  }

  private canPlayCollection(): boolean {
    return !this.app.reducedMotion() && this.app.collection.size > 0;
  }

  private signature(): string {
    return JSON.stringify(
      this.app.collection.all().map(({ id, encoded }) => [id, encoded]),
    );
  }

  private keepMeshes(release: (() => void) | null): void {
    this.releaseMeshes?.();
    this.releaseMeshes = release;
  }
}
