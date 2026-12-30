/**
 * The canvas help box: the gestures that work in the renderer, view layout
 * and selection on screen.
 */
import type { AppState } from "./state-model";
import {
  type PointsAxisProjection,
  type PointsViewLayout,
} from "../points/points-view-layout";

/** What the box needs beyond the document. */
export interface HelpView {
  nonFlat: boolean;
  pointsViewLayout: PointsViewLayout;
  pointsAxisProjection: PointsAxisProjection;
  /** Whether a 4D cloud is turning on its own right now. */
  tumbling: boolean;
}

export class HelpBox {
  private readonly title: HTMLElement;
  private readonly text: HTMLElement;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly mouse: boolean,
  ) {
    this.title = byId("helpTitle");
    this.text = byId("helpText");
  }

  sync(state: AppState, view: HelpView): void {
    const axisViewHelp = `Axis views: fixed · ${view.pointsAxisProjection}`;

    if (state.renderMode === "flame") {
      this.title.textContent = "Flame Render";
      this.setLines(["Rendering the frozen camera view…"]);
    } else if (state.renderMode === "solid") {
      // Unlike the flame's frozen view, the solid render's volume is
      // world-space: the camera stays fully interactive while it converges.
      this.title.textContent = "Solid Render";
      this.setLines(
        this.mouse
          ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.renderMode === "surface") {
      // The surface DE is world-space like the solid volume — same live
      // camera, same gesture lines.
      this.title.textContent = "Surface Render";
      this.setLines(
        this.mouse
          ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.renderMode === "glass") {
      this.title.textContent = "Glass Render";
      this.setLines(
        this.mouse
          ? [
              "Drag: Orbit",
              "Right-drag: Pan",
              "Scroll: Zoom",
              ...(view.nonFlat ? ["Shift-drag: Turn in 4D"] : []),
            ]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (view.nonFlat) {
      // The 4D projection tumbles on its own (pause/speed in the panel); the
      // camera orbits the projected cloud exactly like camera mode, and Shift
      // retargets drag/scroll to the hidden w-planes — the help box is the
      // most visible gesture surface, so the Shift line lives here as well as
      // in the panel hint. Touch has no Shift; it keeps the orbit lines only.
      // Takes priority over a transform/final-lens selection (unlike the OLD
      // 4D mode's forced-null selection) — there is no draggable guide box in
      // the projection no matter which transform is selected in the
      // (still-live) list, so the canvas gesture is always this one; only the
      // panel's own editor responds to the selection.
      this.title.textContent = "4D Projection";
      // The opening line describes the cloud rather than a gesture, so it has
      // to track the tumble: a parked projection that still claimed to be
      // tumbling read as a broken view, and the paused wording points back at
      // the control that parked it just as the running one introduces the
      // motion.
      const subject = view.tumbling
        ? "Auto-tumbling 4D IFS"
        : "4D IFS (tumble paused)";
      this.setLines(
        view.pointsViewLayout === "four"
          ? this.mouse
            ? [
                subject,
                axisViewHelp,
                "Current: drag/scroll view",
                "Current + Shift: turn 4D",
              ]
            : [subject, axisViewHelp, "Current: rotate/pan/zoom"]
          : this.mouse
            ? [
                subject,
                "Drag: Orbit",
                "Scroll: Zoom",
                "Shift-drag: Turn XW/YW",
                "Shift-scroll: Turn ZW",
              ]
            : [subject, "1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.selectedTransform === null) {
      this.title.textContent = "Camera Mode";
      this.setLines(
        view.pointsViewLayout === "four"
          ? this.mouse
            ? [axisViewHelp, "Current: drag/pan/scroll view"]
            : [axisViewHelp, "Current: rotate/pan/zoom"]
          : this.mouse
            ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
            : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.selectedTransform === "final") {
      // The lens has no draggable guide box, so the canvas keeps orbiting the
      // camera; the panel sliders do the editing.
      this.title.textContent = "Final Transform";
      this.setLines(
        view.pointsViewLayout === "four"
          ? this.mouse
            ? [
                "A lens on the whole cloud",
                axisViewHelp,
                "Current: drag/scroll view",
              ]
            : [
                "A lens on the whole cloud",
                axisViewHelp,
                "Current: rotate/pan/zoom",
              ]
          : this.mouse
            ? ["A lens on the whole cloud", "Drag: Orbit", "Scroll: Zoom"]
            : [
                "A lens on the whole cloud",
                "1 finger: Rotate",
                "2 fingers: Pan/Zoom",
              ],
      );
    } else {
      this.title.textContent = `Transform ${state.selectedTransform + 1}`;
      this.setLines(
        view.pointsViewLayout === "four"
          ? this.mouse
            ? [
                "Any pane: drag to move",
                "Any pane: right-drag to rotate",
                "Any pane: scroll to scale",
              ]
            : [
                "Any pane: drag to move",
                "Any pane: pinch/twist to resize/rotate",
              ]
          : this.mouse
            ? ["Drag: Move", "Right-drag: Rotate", "Scroll: Scale"]
            : ["1 finger: Move", "Pinch: Scale", "Twist: Rotate"],
      );
    }
  }

  private setLines(lines: string[]): void {
    this.text.replaceChildren();
    for (const line of lines) {
      const div = this.doc.createElement("div");
      div.textContent = line;
      this.text.appendChild(div);
    }
  }
}
