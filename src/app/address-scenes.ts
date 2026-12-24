/**
 * The scene to show after the address changed under a running page: a link
 * pasted over the one in this tab, or Back and Forward. Only the fragment
 * differs then, so the browser reloads nothing and just says so (`popstate`,
 * in the same task, before a save on its timer could write the old scene over
 * the new address). Our own saves replace the address without a word and never
 * come through here.
 *
 * A NEW ENTRY IS WHAT ITS LINK SAYS; AN ENTRY GONE BACK TO IS WHAT IT SHOWED
 * WHEN IT WAS LEFT. Its address is behind that by whatever was not saved, a
 * camera turned by hand above all, and some entries have no scene in it at
 * all: a visit before its first save, a scene with local meshes. The entry on
 * screen again is its own link, opened once more, and gets what that says. So
 * do an entry from before a reload, and all of them in a browser that does not
 * tell its entries apart.
 *
 * Pure and DOM-free; main.ts listens and loads.
 */
import { decodeScene, type SceneSnapshot } from "./persist";

export class AddressScenes {
  /** The encoded scene each entry showed when it was left. */
  private readonly left = new Map<string, string>();
  private entry: string | undefined;

  /** `currentEntry` is the browser's own key for the history entry on screen,
   * which a replaced address keeps. */
  constructor(private readonly currentEntry: () => string | undefined) {
    this.entry = currentEntry();
  }

  /** `hash` is the new address's, and `shown` the encoded scene on screen.
   * Null means there is nothing to load: the scene stays. */
  follow(hash: string, shown: string): SceneSnapshot | null {
    const from = this.entry;
    if (from) this.left.set(from, shown);
    this.entry = this.currentEntry();
    const before =
      this.entry && this.entry !== from ? this.left.get(this.entry) : undefined;
    return decodeScene(before ?? hash.replace(/^#/, ""));
  }
}
