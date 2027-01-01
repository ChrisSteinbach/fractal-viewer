/** Native controls and thumbnails for the Evolution Lab parameter grid. */
import { SWEEP_CENTER } from "./evolution-parameter-sweep";
import type { EvolutionPicture } from "./evolution-pictures";
import type {
  EvolutionSweepPresentation,
  EvolutionSweepView,
} from "./evolution-sweep";

export interface EvolutionSweepHandlers {
  onEvolutionSweepToggle: () => void;
  onEvolutionSweepParameter: (
    direction: "horizontal" | "vertical",
    id: string,
  ) => void;
  onEvolutionSweepStep: (
    direction: "horizontal" | "vertical",
    step: number,
  ) => void;
  onEvolutionSweepPick: (index: number) => void;
}

const DIRECTIONS = ["horizontal", "vertical"] as const;

export class EvolutionSweepPanel implements EvolutionSweepPresentation {
  private readonly modal: HTMLElement;
  private readonly form: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly target: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly status: HTMLElement;
  private readonly lineageControls: HTMLElement[];
  private readonly axes: Record<
    (typeof DIRECTIONS)[number],
    {
      parameter: HTMLSelectElement;
      step: HTMLInputElement;
    }
  >;
  private view: EvolutionSweepView | null = null;
  private controls: {
    cell: HTMLElement;
    button?: HTMLButtonElement;
    ready: boolean;
  }[] = [];
  private busy = false;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly picture: (image: EvolutionPicture) => HTMLElement,
    private readonly handlers: () => EvolutionSweepHandlers | null,
  ) {
    this.modal = byId("mutationModal");
    this.form = byId("evolutionSweepPanel");
    this.toggle = byId("evolutionSweepToggle");
    this.target = byId("evolutionSweepTarget");
    this.grid = byId("evolutionSweepGrid");
    this.status = byId("evolutionSweepStatus");
    this.lineageControls = [
      ...this.modal.querySelectorAll<HTMLElement>(
        ".mutation-dialog > :not(.gallery-header, .evolution-sweep)",
      ),
      byId("mutationAgainBtn"),
    ];
    this.axes = {
      horizontal: {
        parameter: byId("evolutionSweepXParameter"),
        step: byId("evolutionSweepXStep"),
      },
      vertical: {
        parameter: byId("evolutionSweepYParameter"),
        step: byId("evolutionSweepYStep"),
      },
    };
    this.toggle.addEventListener("click", () =>
      this.handlers()?.onEvolutionSweepToggle(),
    );
    for (const direction of DIRECTIONS) {
      const { parameter, step } = this.axes[direction];
      parameter.addEventListener("change", () =>
        this.handlers()?.onEvolutionSweepParameter(direction, parameter.value),
      );
      step.addEventListener("change", () =>
        this.handlers()?.onEvolutionSweepStep(direction, step.valueAsNumber),
      );
    }
  }

  setToggleDisabled(disabled: boolean): void {
    this.toggle.disabled = disabled;
  }

  render(view: EvolutionSweepView | null): void {
    const entering = this.view === null && view !== null;
    const wasApplying = this.busy;
    const wasInGrid = this.grid.contains(this.doc.activeElement);
    const wasInForm = this.form.contains(this.doc.activeElement);
    this.view = view;
    this.busy = false;
    this.modal.classList.toggle("mutation-modal-sweeping", view !== null);
    this.form.hidden = view === null;
    for (const control of this.lineageControls) {
      control.toggleAttribute("inert", view !== null);
    }
    this.toggle.textContent = view
      ? "Back to variations"
      : "Explore two settings";
    this.toggle.setAttribute("aria-expanded", String(view !== null));
    this.grid.replaceChildren();
    this.controls = [];
    if (!view) {
      if (wasInForm) this.toggle.focus();
      return;
    }
    this.target.textContent = view.target;
    for (const direction of DIRECTIONS) {
      const { parameter, step } = this.axes[direction];
      const other = direction === "horizontal" ? "vertical" : "horizontal";
      parameter.replaceChildren();
      for (const item of view.parameters) {
        const option = this.doc.createElement("option");
        option.value = item.id;
        option.textContent = `${item.label}${item.degrees ? " (°)" : ""}`;
        option.disabled = item.id === view[other].parameter;
        parameter.append(option);
      }
      parameter.value = view[direction].parameter;
      step.value = Number.isFinite(view[direction].step)
        ? String(view[direction].step)
        : "";
    }
    this.status.textContent = view.status;
    view.cells.forEach((_cell, index) => this.addCell(view, index));
    this.applying(false, view.status);
    if (entering || wasInGrid || wasApplying)
      this.axes.horizontal.parameter.focus();
  }

  private addCell(view: EvolutionSweepView, index: number): void {
    const cell = view.cells[index];
    const center = index === SWEEP_CENTER;
    const element = this.doc.createElement(center ? "div" : "button");
    const button = element instanceof HTMLButtonElement ? element : undefined;
    element.className = "mutation-cell evolution-sweep-cell";
    element.classList.toggle("mutation-cell-current", center);
    const label = this.doc.createElement("span");
    label.className = "evolution-sweep-values";
    const value = (
      direction: (typeof DIRECTIONS)[number],
      number: number,
    ): string => {
      const parameter = view.parameters.find(
        ({ id }) => id === view[direction].parameter,
      );
      return `${Number(number.toPrecision(8)).toString()}${parameter?.degrees ? "°" : ""}`;
    };
    label.textContent = `${value("horizontal", cell.x)} / ${value("vertical", cell.y)}`;
    const horizontal = view.parameters.find(
      ({ id }) => id === view.horizontal.parameter,
    );
    const vertical = view.parameters.find(
      ({ id }) => id === view.vertical.parameter,
    );
    const pair = `${horizontal?.label ?? "Horizontal"} ${value("horizontal", cell.x)}, ${vertical?.label ?? "Vertical"} ${value("vertical", cell.y)}`;
    if (button) {
      button.type = "button";
      button.disabled = true;
      button.setAttribute("aria-label", `Apply ${pair}`);
      button.addEventListener("click", () =>
        this.handlers()?.onEvolutionSweepPick(index),
      );
    } else element.setAttribute("aria-label", `Current settings, ${pair}`);
    if (cell.reason) element.title = cell.reason;
    element.append(
      this.picture(cell.reason ? "Outside range" : "Drawing…"),
      label,
    );
    this.grid.append(element);
    this.controls[index] = { cell: element, button, ready: false };
  }

  paint(index: number, picture: EvolutionPicture): void {
    const control = this.controls[index];
    if (!control) return;
    control.cell.firstElementChild?.replaceWith(this.picture(picture));
    control.ready = typeof picture !== "string";
    if (control.button) control.button.disabled = this.busy || !control.ready;
  }

  applying(busy: boolean, status: string): void {
    if (busy && this.grid.contains(this.doc.activeElement)) this.toggle.focus();
    this.busy = busy;
    this.status.textContent = status;
    const disabled = busy || this.view?.available === false;
    for (const { parameter, step } of Object.values(this.axes)) {
      parameter.disabled = disabled;
      step.disabled = disabled;
    }
    for (const control of this.controls) {
      if (control.button) control.button.disabled = busy || !control.ready;
    }
  }
}
