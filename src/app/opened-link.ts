/**
 * What a link asks of the page that opened it, for as long as its visitor has
 * not decided otherwise: to show its view, and to open in a renderer.
 *
 * THE VIEW STANDS STILL UNTIL SOMEBODY MOVES IT. Automatic motion used to turn
 * it away as soon as the page opened, about 7 degrees a second, and in 4D the
 * slice turned with it, so the shape itself changed; Flame then froze whatever
 * angle that had reached. While the view is held, motion waits. It is not
 * switched off: that is the visitor's own preference, and it says nothing about
 * the link, as the link says nothing about its sender's. What ends it is the
 * view moving, however that happens: a drag, a zoom, a key, a reset. So the
 * camera is compared, not its inputs; only a hand on the 4D turn or slice says
 * so itself (`main.ts`). Choosing a renderer does not move the view.
 *
 * THE RENDERER IS ASKED FOR UNTIL ANOTHER IS CHOSEN. Meanwhile the address goes
 * on asking too (`persist.ts`'s `saveScene`), so the page opens the same way
 * after a reload, or when a phone brings back a tab it had dropped. A reload
 * takes the address as it stood when the reload began: what the page writes on
 * leaving comes too late, so another choice is written at once.
 *
 * Both end when another scene takes the link's place. Pure and DOM-free.
 */
import type { CameraPose } from "../view/orbit";
import type { RenderMode } from "./state-model";

export class OpenedLink {
  private heldFrom: CameraPose | null = null;
  private renderer: RenderMode = "points";

  /** `viewChanged` is told whenever {@link holdsView} has changed. */
  constructor(private readonly viewChanged: () => void) {}

  /** Whether automatic motion has to leave the view alone. */
  get holdsView(): boolean {
    return this.heldFrom !== null;
  }

  /** The renderer to open in. Points when none is asked for. */
  get asksFor(): RenderMode {
    return this.renderer;
  }

  /** A link was opened that asks for `renderer`. `heldFrom` is where the view
   * it brought is seen from, or null when it brought none. */
  open(renderer: RenderMode, heldFrom: CameraPose | null): void {
    this.renderer = renderer;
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

  /** Somebody chose `renderer`. Returns whether that ends the asking, and so
   * whether the address has to be written. */
  rendererChosen(renderer: RenderMode): boolean {
    if (this.renderer === "points" || renderer === this.renderer) return false;
    this.renderer = "points";
    return true;
  }

  /** Another scene is taking the link's place. */
  close(): void {
    this.renderer = "points";
    this.letGo();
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
