/**
 * The scene to show after the address changed under a running page: a link
 * pasted over the one in this tab, or Back and Forward. Only the fragment
 * differs then, so the browser reloads nothing and just says so (`popstate`,
 * in the same task, before a save on its timer could write the old scene over
 * the new address). Our own saves replace the address without a word and never
 * come through here.
 *
 * A NEW ENTRY IS WHAT ITS LINK SAYS; AN ENTRY GONE BACK TO IS WHAT IT SHOWED
 * WHEN IT WAS LEFT, its renderer included. Its address is behind that by
 * whatever was not saved, a camera turned by hand above all, and some entries
 * have no scene in it at all: a visit before its first save, a scene with
 * local meshes. The entry on screen again is its own link, opened once more,
 * and gets what that says. So do an entry from before a reload, and all of
 * them in a browser that does not tell its entries apart.
 *
 * A scene with local meshes arrives only once they are read. Whoever has gone
 * on by then, or was told that it cannot be read, left the entry with another
 * one's scene on screen: it keeps the one it had.
 *
 * Pure and DOM-free; main.ts listens and loads.
 */
import { decodeLink, encodeLink, encodeScene, type SceneLink } from "./persist";

export class AddressScenes {
  /** What each entry showed when it was left, as a link to it. */
  private readonly left = new Map<string, string>();
  private entry: string | undefined;
  /** What was on screen, without its view, when this entry's own scene was
   * asked for. Null once that has arrived. */
  private stillShown: string | null = null;

  /** `currentEntry` is the browser's own key for the history entry on screen,
   * which a replaced address keeps. */
  constructor(private readonly currentEntry: () => string | undefined) {
    this.entry = currentEntry();
  }

  /** `hash` is the new address's, and `shown` what is on screen. Null means
   * there is nothing to load: the scene stays. */
  follow(hash: string, shown: SceneLink): SceneLink | null {
    const from = this.entry;
    const scene = encodeScene({
      ...shown.scene,
      camera: undefined,
      fourD: undefined,
    });
    if (from && scene !== this.stillShown) {
      this.left.set(from, encodeLink(shown));
    }
    this.entry = this.currentEntry();
    const before =
      this.entry && this.entry !== from ? this.left.get(this.entry) : undefined;
    const next = decodeLink(before ?? hash.replace(/^#/, ""));
    this.stillShown = next && scene;
    return next;
  }

  /** The scene {@link follow} gave is on screen. */
  arrived(): void {
    this.stillShown = null;
  }
}
