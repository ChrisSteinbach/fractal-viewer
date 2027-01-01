/** Session-local two-parameter exploration in the Evolution Lab. */
import { evolutionSceneContentDigest } from "./evolution-identity";
import type { SceneSnapshot } from "./scene-snapshot";
import type { EvolutionPicture, EvolutionPictures } from "./evolution-pictures";
import type { PictureView } from "../view/picture-view";
import {
  parameterSweep,
  SWEEP_CENTER,
  sweepMap,
  sweepParameters,
  type SweepAxis,
  type SweepCell,
  type SweepTarget,
} from "./evolution-parameter-sweep";

const pictureKey = (index: number): string => `sweep-${String(index)}`;

type Direction = "horizontal" | "vertical";

export interface EvolutionSweepView {
  target: string;
  available: boolean;
  parameters: ReturnType<typeof sweepParameters>;
  horizontal: SweepAxis;
  vertical: SweepAxis;
  cells: readonly SweepCell[];
  status: string;
}

export interface EvolutionSweepPresentation {
  render(view: EvolutionSweepView | null): void;
  paint(index: number, picture: EvolutionPicture): void;
  applying(busy: boolean, status: string): void;
}

interface SweepDeps {
  panel: EvolutionSweepPresentation;
  pictures: Pick<
    EvolutionPictures,
    "clear" | "forget" | "show" | "rendererFor" | "snapshotView"
  >;
  load(scene: SceneSnapshot, renderer: "points" | "surface"): Promise<boolean>;
  cancelLoad(): void;
}

/** A sweep keeps one immutable starting document. Only adoption calls the
 * Lab's ordinary exact, undoable scene loader. */
export class EvolutionSweep {
  private anchor: {
    scene: SceneSnapshot;
    target: SweepTarget;
    digest: string;
    view: PictureView;
  } | null = null;
  private cells: SweepCell[] = [];
  private horizontal: SweepAxis = { parameter: "rotation-z", step: 5 };
  private vertical: SweepAxis = { parameter: "scale-x", step: 0.05 };
  private ticket = 0;
  private loading = false;
  private pendingDigest: string | null = null;

  constructor(private readonly deps: SweepDeps) {}

  get active(): boolean {
    return this.anchor !== null;
  }

  owns(scene: SceneSnapshot): boolean {
    const digest = evolutionSceneContentDigest(scene);
    return digest === this.anchor?.digest || digest === this.pendingDigest;
  }

  open(scene: SceneSnapshot, target: SweepTarget): void {
    this.anchor = {
      scene: structuredClone(scene),
      target,
      digest: evolutionSceneContentDigest(scene),
      view: this.deps.pictures.snapshotView(),
    };
    const options = sweepParameters(scene);
    if (!options.some(({ id }) => id === this.horizontal.parameter)) {
      this.horizontal = { parameter: "rotation-z", step: 5 };
    }
    if (
      !options.some(({ id }) => id === this.vertical.parameter) ||
      this.vertical.parameter === this.horizontal.parameter
    ) {
      const fallback =
        options.find(
          ({ id }) => id === "scale-x" && id !== this.horizontal.parameter,
        ) ?? options.find(({ id }) => id !== this.horizontal.parameter)!;
      this.vertical = { parameter: fallback.id, step: fallback.defaultStep };
    }
    this.render();
  }

  close(): void {
    if (!this.anchor) return;
    this.ticket += 1;
    this.anchor = null;
    this.pendingDigest = null;
    if (this.loading) this.deps.cancelLoad();
    this.loading = false;
    this.clearPictures();
    this.cells = [];
    this.deps.panel.render(null);
  }

  parameter(direction: Direction, id: string): void {
    if (!this.anchor || this.loading) return;
    const other = direction === "horizontal" ? this.vertical : this.horizontal;
    const parameter = sweepParameters(this.anchor.scene).find(
      (option) => option.id === id,
    );
    if (!parameter || id === other.parameter) return;
    this[direction] = { parameter: id, step: parameter.defaultStep };
    this.render();
  }

  step(direction: Direction, step: number): void {
    if (!this.anchor || this.loading || Object.is(step, this[direction].step))
      return;
    this[direction] = { ...this[direction], step };
    this.render();
  }

  async adopt(index: number): Promise<void> {
    const scene = this.cells[index]?.scene;
    if (!scene || !this.anchor || this.loading || index === SWEEP_CENTER)
      return;
    const ticket = ++this.ticket;
    this.loading = true;
    this.deps.panel.applying(true, "Applying settings…");
    const candidate = structuredClone(scene);
    const digest = evolutionSceneContentDigest(candidate);
    this.pendingDigest = digest;
    let loaded = false;
    try {
      loaded = await this.deps.load(
        candidate,
        this.deps.pictures.rendererFor(candidate),
      );
    } catch {
      // A refused load leaves the current document and sweep in place.
    }
    if (ticket !== this.ticket || !this.anchor) return;
    this.loading = false;
    this.pendingDigest = null;
    if (!loaded) {
      this.deps.panel.applying(false, "These settings could not be applied.");
      return;
    }
    this.anchor = { ...this.anchor, scene: candidate, digest };
    this.render("Applied settings. The grid is centered on this scene.");
  }

  private clearPictures(): void {
    this.deps.pictures.clear();
    this.cells.forEach((_cell, index) =>
      this.deps.pictures.forget(pictureKey(index)),
    );
  }

  private render(status = ""): void {
    if (!this.anchor) return;
    const { scene, target, view } = this.anchor;
    const unavailable =
      scene.sphereInversion || scene.mengerTwist || scene.sphairahedron
        ? "This scene’s formula supplies its shape."
        : sweepMap(scene, target)
          ? ""
          : "Select a transform to explore its settings.";
    this.clearPictures();
    this.cells = unavailable
      ? []
      : parameterSweep(scene, target, this.horizontal, this.vertical);
    this.deps.panel.render({
      available: unavailable === "",
      target:
        target === "final"
          ? "Final transform"
          : `Transform ${String(target + 1)}`,
      parameters: sweepParameters(scene),
      horizontal: this.horizontal,
      vertical: this.vertical,
      cells: this.cells,
      status:
        unavailable ||
        status ||
        (this.cells.length ? "" : "Enter positive steps on both axes."),
    });
    const show = (cell: SweepCell | undefined, index: number): void => {
      if (!cell?.scene) return;
      this.deps.pictures.show(
        pictureKey(index),
        cell.scene,
        (picture) => this.deps.panel.paint(index, picture),
        view,
      );
    };
    show(this.cells[SWEEP_CENTER], SWEEP_CENTER);
    this.cells.forEach((cell, index) => {
      if (index !== SWEEP_CENTER) show(cell, index);
    });
  }
}
