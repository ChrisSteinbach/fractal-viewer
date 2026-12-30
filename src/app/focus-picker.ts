/** Picking what Depth of Field keeps sharp, in Surface and Glass, 3D and 4D: the
 * wait for a click on the picture, and the look at what it shows there. Each
 * renderer answers for its own picture (`FocusView`); only one can be on screen.
 * What the panel says about it is `surface-focus-controls.ts`'s. */
import type { Vec3 } from "../shape/vec";
import { waitForPick } from "./canvas-pick";
import type { FocusInView } from "../view/surface-focus";
import type { FocusPicking } from "./surface-focus-controls";

/** The picture that Depth of Field blurs, as it is now. */
export interface FocusView {
  /** How far off the sharp place is. Null while there is no telling. */
  seen: FocusInView | null;
  /** The sharp place once it is moved to a distance along the view. */
  movedTo: (distance: number) => Vec3;
  /** The place that the picture shows, from 0 to 1 across and up. Null for the
   * backdrop, and undefined when the picture went away or cannot say now. */
  placeAt: (across: number, up: number) => Promise<Vec3 | null | undefined>;
}

export interface FocusPickerHost {
  canvas: HTMLElement;
  /** The picture on screen, or null when it has no Depth of Field. */
  view: () => FocusView | null;
  tell: (picking: FocusPicking) => void;
  onPicked: (place: Vec3) => void;
}

export class FocusPicker {
  private stopWaiting: (() => void) | null = null;
  private looking = false;

  constructor(private readonly host: FocusPickerHost) {}

  get waiting(): boolean {
    return this.stopWaiting !== null;
  }

  start(): void {
    this.stop();
    this.stopWaiting = waitForPick(this.host.canvas, {
      onPick: (across, up) => void this.look(across, up),
      onCancel: () => {
        this.stop();
      },
    });
    this.host.tell("waiting");
  }

  stop(): void {
    this.stopWaiting?.();
    this.stopWaiting = null;
    this.host.tell("off");
  }

  /** A click on the backdrop leaves the wait on. */
  private async look(across: number, up: number): Promise<void> {
    const view = this.host.view();
    if (this.looking || view === null) return;
    const wait = this.stopWaiting;
    this.looking = true;
    try {
      const place = await view.placeAt(across, up);
      // Esc, or another wait, came first.
      if (place === undefined || wait !== this.stopWaiting) return;
      if (place === null) {
        this.host.tell("missed");
        return;
      }
      this.stop();
      this.host.onPicked(place);
    } finally {
      this.looking = false;
    }
  }
}
