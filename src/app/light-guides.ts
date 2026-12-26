/**
 * The light's markers: a sun outside the shape for the ordinary light, a disk
 * and an arrow for each placed one. They show in Points while the panel's
 * section for the lights is open, and over Surface and Solid pictures while
 * "Show light markers" is on. A clip never has them, and a saved picture
 * neither (the scene leaves them out of what it reads).
 *
 * The other guides are `guides.ts`.
 */
import type { SurfaceBall } from "../fractal/surface-de";
import type { Bounds } from "../fractal/types";
import { boundsCenter } from "./orbit";
import type { FractalScene } from "./scene";
import type { AppState } from "./state";

export interface LightGuidesDeps {
  readonly scene: Pick<
    FractalScene,
    "setSurfaceLightGuides" | "setLightGuidesSuppressed"
  >;
  readonly doc: () => AppState;
  /** Whether the panel's section for the lights is open. */
  readonly editorOpen: () => boolean;
  /** Whether a clip is being read from the canvas. */
  readonly clipRuns: () => boolean;
  /** The radius of the shape that a Surface session draws around the origin,
   * where its points say nothing about it: they have escaped from it. */
  readonly escapeRadius: () => number | null;
  /** The box around the cloud on screen, or null before there is one. */
  readonly cloudBounds: () => Bounds | null;
  /** The ball around a scene's own spheres and walls ({@link Guides}). */
  readonly subjectBall: () => SurfaceBall | null;
}

export class LightGuides {
  private readonly app: LightGuidesDeps;
  private overRenders: boolean;

  /** `overRenders` is what this browser chose for "Show light markers". */
  constructor(app: LightGuidesDeps, overRenders: boolean) {
    this.app = app;
    this.overRenders = overRenders;
  }

  /** "Show light markers" was switched. */
  setOverRenders(on: boolean): void {
    this.overRenders = on;
    this.refresh();
  }

  /** The light, the renderer or the shape on screen changed. */
  refresh(): void {
    const { scene, doc, editorOpen } = this.app;
    const { renderMode, solid, surface } = doc();
    // Solid has an ordinary light of its own, and no placed ones.
    const ownLight = renderMode === "solid";
    const { lightAzimuth, lightElevation } = ownLight ? solid : surface;
    scene.setSurfaceLightGuides(
      ownLight ? undefined : surface.lighting,
      renderMode === "points"
        ? editorOpen()
        : this.overRenders && (ownLight || renderMode === "surface"),
      { azimuth: lightAzimuth, elevation: lightElevation, ...this.ball() },
    );
  }

  /** Leave them out of a clip, from its first frame to its last. */
  followClip(): void {
    this.app.scene.setLightGuidesSuppressed(this.app.clipRuns());
  }

  /** What the sun stands outside of. */
  private ball(): SurfaceBall {
    const escape = this.app.escapeRadius();
    if (escape !== null) return { center: [0, 0, 0], radius: escape };
    const box = this.app.cloudBounds();
    if (box) {
      const { minX, maxX, minY, maxY, minZ, maxZ } = box;
      const radius = 0.5 * Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
      if (radius > 1e-6) return { center: boundsCenter(box), radius };
    }
    // An infinite construction has no points: its spheres and walls are there.
    return this.app.subjectBall() ?? { center: [0, 0, 0], radius: 1 };
  }
}
