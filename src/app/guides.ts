/**
 * What the Points view draws around the cloud to explain it, while "Show
 * guides" is on:
 *
 * - the grid and the axes;
 * - in the flat view a box for each map;
 * - for a sphairahedron scene the spheres and walls that make it
 *   (`subject-guides.ts`): solid shapes in the flat view, and in the 4D view
 *   lines that turn with the cloud;
 * - for a 4D cloud in the form of a polytope (`polytopes.ts`) its wireframe,
 *   which turns with the cloud too.
 *
 * All of it follows from the scene, the renderer and the dimension of the cloud
 * on screen, and is worked out from them anew. So nothing has to be put back
 * after an Undo, a preset or an opened link: whoever changes one of the three
 * asks for {@link Guides.refresh}. The light's markers are `light-guides.ts`.
 */
import { polytopeOf } from "../fractal/polytopes";
import type { SurfaceBall } from "../fractal/surface-de";
import type { Vec4 } from "../fractal/types";
import type { FractalScene } from "./scene";
import type { AppState } from "./state";
import {
  deriveSphairaGuides,
  specToScaffold,
  type SubjectGuideSpec,
} from "./subject-guides";

export interface GuidesDeps {
  readonly scene: Pick<
    FractalScene,
    | "updateGuides"
    | "setGuidesVisible"
    | "updateSubjectGuides"
    | "setFourDScaffold"
  >;
  readonly doc: () => AppState;
  /** Whether the cloud on screen is shown by the 4D view. After an edit that
   * changes the dimension, it is so only once the new cloud has come. */
  readonly fourD: () => boolean;
  /** Whether the cloud's build-up is being watched. The point hops from map to
   * map then, so the guides show whatever the scene says. */
  readonly buildWatched: () => boolean;
}

/** Lines that turn with a 4D cloud, of one colour where none is given. */
interface FourDLines {
  readonly edges: [Vec4, Vec4][];
  readonly colors?: Float32Array;
}

/** Whether the scene draws a construction of its own instead of its maps. */
function mapsAreReplaced(doc: AppState): boolean {
  return !!(doc.sphereInversion || doc.mengerTwist || doc.sphairahedron);
}

/** Whether the maps alone make the cloud: no lens bends it, and nothing repeats
 * it or mixes in other maps. A wireframe would stand beside it otherwise. */
function mapsMakeTheCloud(doc: AppState): boolean {
  return !(
    mapsAreReplaced(doc) ||
    doc.finalTransform ||
    doc.symmetry.order > 1 ||
    doc.tiling ||
    doc.schedule ||
    doc.depthLift
  );
}

export class Guides {
  private readonly app: GuidesDeps;
  private readonly constructionOf = remembered(deriveSphairaGuides);
  private readonly linesOf = remembered(specToScaffold);
  private readonly polytopeOf = remembered(polytopeOf);
  /** What the canvas has now. Whether the maps' boxes made way, */
  private replaced = false;
  /** a construction's spheres and walls, */
  private solids: SubjectGuideSpec | null = null;
  /** and the lines that turn with a 4D cloud. */
  private lines: FourDLines | null = null;

  constructor(app: GuidesDeps) {
    this.app = app;
  }

  /** Draw all guides again: another scene, renderer, dimension or selection. */
  refresh(): void {
    const { scene, doc } = this.app;
    const { renderMode, transforms } = doc();
    this.replaced = mapsAreReplaced(doc());
    // An empty list takes the old boxes away. Which map is being edited stays
    // the panel's: only its box is gone.
    scene.updateGuides(
      this.hasBoxes() ? transforms : [],
      this.selectedBox(),
      this.shown(),
    );
    // The grid, the axes and the lines belong to both Points views. The other
    // renderers' pictures are their own.
    scene.setGuidesVisible(renderMode === "points" && this.shown());
    this.refreshShapes();
  }

  /** After an edit in place: draw again only what it changed. Dragging a
   * slider comes here with every step, and rebuilding all the boxes each time
   * would be for nothing. */
  refreshChanged(): void {
    if (mapsAreReplaced(this.app.doc()) !== this.replaced) this.refresh();
    else this.refreshShapes();
  }

  /** The map whose box can be clicked and dragged on the canvas, or null. */
  selectedBox(): number | null {
    const { selectedTransform } = this.app.doc();
    return this.hasBoxes() && typeof selectedTransform === "number"
      ? selectedTransform
      : null;
  }

  /** The ball around the spheres and walls of the scene, or null where it has
   * none. An infinite construction draws no points, so this is all there is to
   * look at. */
  subjectBall(): SurfaceBall | null {
    const frame = this.construction()?.frame;
    if (!frame) return null;
    const [x, y, z] = frame.center;
    return { center: [x, y, z], radius: frame.radius };
  }

  private shown(): boolean {
    return this.app.doc().showGuides || this.app.buildWatched();
  }

  private hasBoxes(): boolean {
    const doc = this.app.doc();
    return (
      doc.renderMode === "points" && !this.app.fourD() && !mapsAreReplaced(doc)
    );
  }

  private construction(): SubjectGuideSpec | null {
    return this.constructionOf(this.app.doc().sphairahedron);
  }

  /** Give the scene another shape to draw around the cloud, if it is another. */
  private refreshShapes(): void {
    const { scene, doc, fourD } = this.app;
    const points = doc().renderMode === "points";
    const solids = points && !fourD() ? this.construction() : null;
    if (solids !== this.solids) {
      this.solids = solids;
      scene.updateSubjectGuides(solids, this.shown());
    }
    // Any other renderer hides the lines with the grid. They wait as they are.
    if (!points) return;
    const lines = fourD() ? this.fourDLines() : null;
    if (lines !== this.lines) {
      this.lines = lines;
      scene.setFourDScaffold(lines?.edges ?? null, lines?.colors);
    }
  }

  private fourDLines(): FourDLines | null {
    const doc = this.app.doc();
    if (mapsMakeTheCloud(doc)) return this.polytopeOf(doc.transforms);
    const construction = this.construction();
    return construction?.dim === 4 ? this.linesOf(construction) : null;
  }
}

/** `make`, which does not work it out again for what it was last asked. The
 * scene's parts are never changed in place, so the same one means the same. */
function remembered<From, To>(make: (from: From) => To): (from: From) => To {
  let last: { from: From; made: To } | null = null;
  return (from) => {
    if (last?.from !== from || last === null) last = { from, made: make(from) };
    return last.made;
  };
}
