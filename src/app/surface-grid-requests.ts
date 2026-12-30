/**
 * The empty-space grid of a Surface session on the WebGL tracer: asks the
 * worker for one, and puts it into the scene when it comes.
 *
 * With the grid a ray can cross space that is certainly empty in one stride.
 * A session draws without it until it comes, correctly but more slowly, and
 * for good where the worker gives none: building it on the main thread would
 * freeze the very picture it is there to speed up (surface-grid-client.ts).
 *
 * A grid holds for the one system it was built from. So whatever starts, ends
 * or changes a session asks anew or cancels here, and the scene's own ticket
 * turns away a grid whose system has been swapped since.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { buildBalloon } from "../bounds/balloon-ball";
import type { SerializedMeshSdfBake } from "../shape/mesh-bake";
import type { SerializedPreparedMeshAsset } from "../shape/mesh-registry";
import type { SurfaceDE } from "../bounds/surface-de-state";
import {
  balloonClearsGridBox,
  surfaceGridSpec,
  type SurfaceGrid,
} from "../distance/surface-grid";
import type { FractalScene } from "./scene";
import {
  SurfaceGridClient,
  type SurfaceGridClientDeps,
} from "../surface/surface-grid-client";
import type { SurfaceGridOverride } from "../surface/surface-grid-pin";

export interface SurfaceGridRequestsDeps {
  readonly scene: Pick<FractalScene, "invalidate"> & {
    readonly surface: SurfaceCalls<
      "surfaceGridTicket" | "setSurfaceGrid" | "surfaceCaptureBusy"
    >;
  };
  readonly createWorker: SurfaceGridClientDeps["createWorker"];
  /** The scene's imported meshes, as the worker takes them. */
  readonly meshes: () => {
    readonly assets: readonly SerializedPreparedMeshAsset[];
    readonly bakes: readonly SerializedMeshSdfBake[];
  };
  readonly override: SurfaceGridOverride;
}

/** What else the session draws that a grid of the fractal alone knows nothing
 * about. */
export interface SurfaceGridSurroundings {
  readonly tiled: boolean;
  /** The balloon's radius, or null without a balloon. */
  readonly balloon: number | null;
}

/**
 * Whether a grid built from `de` would be right for the session.
 *
 * Its distances bound the FRACTAL. A tiled scene repeats beyond any box, so
 * there they bound nothing. With a balloon they hold exactly while the shell
 * stays clear of the grid's box, which it does at rest in every measured
 * system and does not while it inflates. That is asked once, with the radius
 * the session starts with: a grid once built holds for every radius that this
 * admits, and the scene switches it off for the others frame by frame. So a
 * session that starts in the middle of an inflation has no grid for its whole
 * life, which is slower and still right.
 */
export function surfaceGridHolds(
  de: SurfaceDE,
  { tiled, balloon }: SurfaceGridSurroundings,
): boolean {
  if (tiled) return false;
  return (
    balloon === null ||
    balloonClearsGridBox(
      buildBalloon(de, balloon),
      surfaceGridSpec(de).halfExtent,
    )
  );
}

export class SurfaceGridRequests {
  private readonly client: SurfaceGridClient;
  /** The scene's ticket at the latest request. The client delivers no other
   * request's grid, so it is the ticket of whatever arrives. */
  private ticket = -1;
  /** A grid that arrived while a picture was being saved. */
  private parked: SurfaceGrid | null = null;

  constructor(private readonly app: SurfaceGridRequestsDeps) {
    this.client = new SurfaceGridClient({
      createWorker: app.createWorker,
      onGrid: (grid) => this.arrived(grid),
      onError: (error) => {
        console.warn(
          "Surface-grid worker failed; marching without empty-space skipping.",
          error,
        );
      },
    });
  }

  /** Ask for the grid of the 3D system that the WebGL tracer now holds, or
   * for none where it would be wrong. */
  request(de: SurfaceDE, surroundings: SurfaceGridSurroundings): void {
    const { refuse, resolution } = this.app.override;
    if (refuse || !surfaceGridHolds(de, surroundings)) {
      this.cancel();
      return;
    }
    this.parked = null;
    const { assets, bakes } = this.app.meshes();
    this.ticket = this.app.scene.surface.surfaceGridTicket;
    this.client.request(
      de,
      resolution ?? undefined,
      assets.length > 0 ? assets : undefined,
      bakes.length > 0 ? bakes : undefined,
      // A pinned resolution is built as it is. The worker otherwise measures
      // a slab first and may choose a coarser grid, which would differ from
      // one start of the page to the next.
      resolution !== null ? { explicit: true } : undefined,
    );
  }

  /** The session has no use for a grid, or it is over. */
  cancel(): void {
    this.parked = null;
    this.client.cancel();
  }

  /** The grid is a live uniform, and a picture being saved is traced over
   * many turns. Its distances are safe either way, but they change how many
   * steps a ray takes, and with that the fine detail: rows traced after the
   * grid came would not match those before it. So it waits for the first
   * frame that draws again. */
  private arrived(grid: SurfaceGrid): void {
    if (this.app.scene.surface.surfaceCaptureBusy) this.parked = grid;
    else this.install(grid);
  }

  /** Nothing is being saved any more: put in the grid that waited. */
  release(): void {
    const grid = this.parked;
    this.parked = null;
    if (grid !== null) this.install(grid);
  }

  /** Draw again with it: quick pictures first, then the finished one. A grid
   * for a system that has been swapped since is turned away by the scene. */
  private install(grid: SurfaceGrid): void {
    if (this.app.scene.surface.setSurfaceGrid(grid, this.ticket))
      this.app.scene.invalidate();
  }

  /** Resolves once no grid is on its way. */
  settle(): Promise<void> {
    return this.client.settle();
  }
}
