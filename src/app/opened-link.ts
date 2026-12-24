/**
 * The view a link brought, for as long as nobody has moved it.
 *
 * IT STANDS STILL UNTIL SOMEBODY DOES. Automatic motion used to turn it away as
 * soon as the page opened, about 7 degrees a second, and in 4D the slice turned
 * with it, so the shape itself changed; Flame then froze whatever angle that
 * had reached. While the view is held, motion waits. It is not switched off:
 * that is the visitor's own preference, and it says nothing about the link, as
 * the link says nothing about its sender's. What ends it is the view moving,
 * however that happens: a drag, a zoom, a key, a reset. So the camera is
 * compared, not its inputs; only a hand on the 4D turn or slice says so itself
 * (`main.ts`). Choosing a renderer does not move the view. Another scene that
 * takes the link's place ends it too.
 *
 * Pure and DOM-free.
 */
import type { CameraPose } from "./orbit";

export class OpenedLink {
  private heldFrom: CameraPose | null = null;

  /** `viewChanged` is told whenever {@link holdsView} has changed. */
  constructor(private readonly viewChanged: () => void) {}

  /** Whether automatic motion has to leave the view alone. */
  get holdsView(): boolean {
    return this.heldFrom !== null;
  }

  /** A link was opened. `heldFrom` is where the view it brought is seen from,
   * or null when it brought none. */
  open(heldFrom: CameraPose | null): void {
    this.hold(heldFrom);
  }

  /** The view is seen from `camera` now. */
  look(camera: CameraPose): void {
    if (this.heldFrom && !sameCamera(this.heldFrom, camera)) this.letGo();
  }

  /** The view was moved, or may move. */
  letGo(): void {
    this.hold(null);
  }

  private hold(camera: CameraPose | null): void {
    const held = this.holdsView;
    this.heldFrom = camera;
    if (this.holdsView !== held) this.viewChanged();
  }
}

function sameCamera(a: CameraPose, b: CameraPose): boolean {
  return (
    a.radius === b.radius &&
    a.theta === b.theta &&
    a.phi === b.phi &&
    a.fov === b.fov &&
    a.roll === b.roll &&
    a.target.every((v, i) => v === b.target[i])
  );
}
