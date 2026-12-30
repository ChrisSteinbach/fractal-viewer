/**
 * The address has the view on screen. People share a scene by copying the
 * address, and only edits used to write it, 300 ms after the last one. By then
 * the camera had not arrived at a scene just chosen, and a turn or a zoom by hand
 * was not written at all: whoever opened such a copy saw the scene from where the
 * one before it had been seen, often far too small.
 *
 * WHEN THE VIEW COMES TO REST SOMEWHERE ELSE, THE ADDRESS IS WRITTEN AGAIN,
 * however it got there: a hand, a key, Reset view, the flight to a scene that has
 * landed. So the camera is compared, not its inputs. Only a hand on the 4D turn
 * or slice says so itself ({@link AddressView.moved}), as it does to an opened
 * link (opened-link.ts).
 *
 * AUTOMATIC MOTION IS NO MOVE. It never rests, and where it has got to says
 * nothing about the scene. In a page that was only opened nothing else moves, so
 * the link in its address stays as it was sent.
 *
 * Writing the address is no edit: it cuts no undo step. Pure and DOM-free.
 */
import { SAVE_DEBOUNCE_MS } from "./edit-session";
import { sameCamera, type CameraPose } from "../view/orbit";

export interface AddressViewDeps {
  /** The camera, less what the automatic motion has turned it. */
  camera: () => CameraPose;
  /** Whether a view is on its way that the camera does not show: a scene has not
   * landed yet, or the 4D view glides. */
  arriving: () => boolean;
  /** Write the address, unless it cannot be written now: then it is asked for
   * again. {@link AddressView.written} says that it was. */
  write: () => void;
}

export class AddressView {
  private seen: CameraPose | null = null;
  private touched = false;
  private behind = false;
  private restsSince = 0;

  constructor(private readonly app: AddressViewDeps) {}

  /** A hand moved the 4D view. */
  moved(): void {
    this.touched = true;
  }

  /** The address has just got what is on screen, for whatever reason. */
  written(): void {
    this.behind = false;
  }

  /** Look at the view. Once a frame. */
  tick(now: number): void {
    const { seen } = this;
    const camera = this.app.camera();
    this.seen = camera;
    if (
      this.touched ||
      this.app.arriving() ||
      (seen !== null &&
        !(
          sameCamera(seen, camera) && seen.infiniteZoom === camera.infiniteZoom
        ))
    ) {
      this.touched = false;
      this.behind = true;
      this.restsSince = now;
    }
    if (!this.behind || now - this.restsSince < SAVE_DEBOUNCE_MS) return;
    this.restsSince = now;
    this.app.write();
  }
}
