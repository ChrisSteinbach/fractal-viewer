/**
 * The pictures in the Evolve dialog. Each shows its scene the way a pick will
 * open it: in Surface while Surface is on screen and for a scene that nothing
 * else shows, otherwise in Points.
 *
 * They are made while the dialog is open: those of Points one a frame, those of
 * Surface one after the other, which can take seconds each. Until then a scene
 * shows its points, dimmed, where it has any, and a word where it has none.
 * Without WebGPU, which the Surface pictures need, it stays at that.
 */
import type { SceneSnapshot } from "./scene-snapshot";
import type { PictureView } from "../view/picture-view";
import type { pointsPicture } from "./points-picture";
import type { SurfacePictures } from "./surface-picture";
import { surfaceShows } from "./surface-picture-frame";

/** Pixels along each edge: about twice the dialog's tiles, so that they stay
 * crisp on a dense screen. */
const PICTURE_SIZE = 220;

export const DRAWING = "Drawing…";
export const NO_PICTURE = "No preview";

/** Square, from the top row down, or a word in its place. A rough one shows
 * the scene in another renderer until the one that a pick opens has drawn. */
export type EvolutionPicture =
  { readonly pixels: Uint8ClampedArray; readonly rough: boolean } | string;

type Renderer = "points" | "surface";

export interface EvolutionPicturesDeps {
  /** Whether Surface is on screen, or on its way there. */
  readonly surfaceShown: () => boolean;
  /** The part of the canvas that no panel covers. */
  readonly pictureView: () => PictureView;
  readonly pointsPicture: typeof pointsPicture;
  readonly surfacePictures: Pick<SurfacePictures, "draw" | "release" | "skip">;
  /** Run the next piece of work after the page has had a frame to itself. */
  readonly nextFrame: (run: () => void) => void;
}

interface Tile {
  readonly scene: SceneSnapshot;
  readonly view?: PictureView;
  readonly renderer: Renderer;
  /** Whether Points has something to show of it. */
  readonly dotted: boolean;
  readonly paint: (picture: EvolutionPicture) => void;
}

export class EvolutionPictures {
  private readonly kept = new Map<
    string,
    { renderer: Renderer; pixels: Uint8ClampedArray }
  >();
  /** What the dialog shows now, the most wanted first. */
  private readonly tiles = new Map<string, Tile>();
  /** Which could not be made. They are tried again when the dialog reopens. */
  private readonly failed: Record<Renderer, Set<string>> = {
    points: new Set(),
    surface: new Set(),
  };
  /** Moves on with every {@link rest}, which ends both kinds of work. */
  private turn = 0;
  private dotting = false;
  /** The tile whose Surface picture is being made. */
  private traced: Tile | null = null;

  constructor(private readonly deps: EvolutionPicturesDeps) {}

  /** The renderer that a pick of this scene opens. */
  rendererFor(scene: SceneSnapshot): Renderer {
    return this.openedBy(surfaceShows(scene));
  }

  snapshotView(): PictureView {
    return { ...this.deps.pictureView() };
  }

  private openedBy(shows: ReturnType<typeof surfaceShows>): Renderer {
    return shows === "alone" || (shows && this.deps.surfaceShown())
      ? "surface"
      : "points";
  }

  /** Paint this scene's picture now, and again whenever there is a better one.
   * `key` names the scene for as long as its picture is kept. */
  show(
    key: string,
    scene: SceneSnapshot,
    paint: Tile["paint"],
    view?: PictureView,
  ): void {
    const shows = surfaceShows(scene);
    this.tiles.set(key, {
      scene,
      view,
      renderer: this.openedBy(shows),
      dotted: shows !== "alone",
      paint,
    });
    this.repaint(key);
    if (this.dotting) return;
    this.dotting = true;
    this.nextDots();
  }

  /** The dialog is about to show other scenes. */
  clear(): void {
    this.tiles.clear();
  }

  /** The scene of that name is gone, or has changed. */
  forget(key: string): void {
    this.kept.delete(key);
    this.failed.points.delete(key);
    this.failed.surface.delete(key);
  }

  /** The dialog is closed. The pictures that there are stay. */
  rest(): void {
    this.turn += 1;
    this.dotting = false;
    this.traced = null;
    this.tiles.clear();
    this.failed.points.clear();
    this.failed.surface.clear();
    this.deps.surfacePictures.release();
  }

  private repaint(key: string): void {
    const tile = this.tiles.get(key);
    if (!tile) return;
    const { renderer, dotted, paint } = tile;
    const kept = this.kept.get(key);
    const failed = (kind: Renderer): boolean => this.failed[kind].has(key);
    if (kept) {
      const rough = kept.renderer !== renderer && !failed(renderer);
      paint({ pixels: kept.pixels, rough });
    } else {
      paint(failed(dotted ? "points" : "surface") ? NO_PICTURE : DRAWING);
    }
  }

  /** The first tile that still wants a picture of this kind. */
  private wanting(kind: Renderer): [string, Tile] | undefined {
    return [...this.tiles].find(([key, tile]) => {
      const kept = this.kept.get(key)?.renderer;
      return (
        kept !== kind &&
        !this.failed[kind].has(key) &&
        (tile.renderer === kind ||
          (kind === "points" && tile.dotted && kept === undefined))
      );
    });
  }

  private arrived(
    [key, { scene }]: [string, Tile],
    renderer: Renderer,
    pixels: Uint8ClampedArray | null,
  ): void {
    // Its tile may show another scene by now, or be gone.
    if (this.tiles.get(key)?.scene !== scene) return;
    if (pixels) this.kept.set(key, { renderer, pixels });
    else this.failed[renderer].add(key);
    this.repaint(key);
  }

  /** The points of one scene a frame, until every tile has some. */
  private nextDots(): void {
    const { turn } = this;
    this.deps.nextFrame(() => {
      if (turn !== this.turn) return;
      this.trace();
      const wanting = this.wanting("points");
      if (!wanting) {
        this.dotting = false;
        return;
      }
      let pixels: Uint8ClampedArray | null = null;
      try {
        pixels = this.deps.pointsPicture(
          wanting[1].scene,
          this.options(wanting[1]),
        );
      } catch (error) {
        console.warn("No Points picture.", error);
      }
      this.arrived(wanting, "points", pixels);
      this.nextDots();
    });
  }

  /** Go on with the Surface pictures, unless one is being made. One that no
   * tile shows any more makes room. */
  private trace(): void {
    if (this.traced) {
      if (![...this.tiles.values()].some((t) => t.scene === this.traced?.scene))
        this.deps.surfacePictures.skip();
      return;
    }
    const wanting = this.wanting("surface");
    if (!wanting) return;
    this.traced = wanting[1];
    const { turn } = this;
    void this.deps.surfacePictures
      .draw(wanting[1].scene, this.options(wanting[1]))
      .then((pixels) => {
        if (turn !== this.turn) return;
        this.traced = null;
        this.arrived(wanting, "surface", pixels);
        this.trace();
      });
  }

  private options(tile: Tile): { size: number; view: PictureView } {
    return { size: PICTURE_SIZE, view: tile.view ?? this.deps.pictureView() };
  }
}
