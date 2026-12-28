/** Collection cards and the availability of the saved-scene slideshow. */
import type { DialogFocus } from "./dialog-focus";

import type { SavedScene } from "./collection";
import { sampledSolidSnapshotText } from "./solid-render-status";

/**
 * Compact "Jul 9, 14:32" label for a saved scene's `createdAt`, used as the
 * gallery card caption and its accessible name. Locale-formatted (the browser's
 * own month names / time format), so no hand-rolled date strings to maintain.
 */
export function galleryTimestamp(ms: number): string {
  const date = new Date(ms);
  const day = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

export interface GalleryHandlers {
  /** "▦ Gallery" was clicked: open the saved-scene gallery modal. The app
   * hands the current collection back via `openGallery`. */
  onOpenGallery: () => void;
  /** The gallery modal's "▶ Drift collection" was clicked: start the drift
   * show over the saved collection instead of random rolls — main.ts owns
   * the playlist policy, like onDriftToggle. */
  onDriftCollection: () => void;
  /** A gallery thumbnail was clicked: load that saved scene by its id
   * (whole-system replacement, like a preset load). */
  onLoadFromCollection: (id: string) => void;
  /** A gallery card's ✕ was clicked: delete that saved scene by its id. */
  onDeleteFromCollection: (id: string) => void;
}

export class GalleryPanel {
  private handlers: GalleryHandlers | null = null;
  private readonly galleryBtn: HTMLButtonElement;
  private readonly galleryModal: HTMLElement;
  private readonly galleryBackdrop: HTMLElement;
  private readonly galleryCloseBtn: HTMLButtonElement;
  private readonly galleryDriftBtn: HTMLButtonElement;
  private readonly galleryDriftTitle: string;
  /** Modal-local disabled reason for {@link galleryDriftBtn}; the page
   * behind an aria-modal dialog is inert, so the reason lives in here. */
  private readonly galleryDriftNote: HTMLElement;
  private readonly galleryGrid: HTMLElement;
  private readonly galleryEmpty: HTMLElement;
  /** Inputs to the "▶ Drift collection" disabled state, remembered so either
   * one changing (reduced motion via {@link setDriftAvailable}, emptiness via
   * {@link renderGallery}) can re-derive it — see syncGalleryDriftBtn. */
  private driftAvailable = true;
  private gallerySceneCount = 0;

  constructor(
    private readonly doc: Document,
    private readonly focus: DialogFocus,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly setReasonNote: (note: HTMLElement, text: string) => void,
  ) {
    this.galleryBtn = byId("galleryBtn");
    this.galleryModal = byId("galleryModal");
    this.galleryBackdrop = byId("galleryBackdrop");
    this.galleryCloseBtn = byId("galleryCloseBtn");
    this.galleryDriftBtn = byId("galleryDriftBtn");
    this.galleryDriftTitle = this.galleryDriftBtn.title;
    this.galleryDriftNote = byId("galleryDriftNote");
    this.galleryGrid = byId("galleryGrid");
    this.galleryEmpty = byId("galleryEmpty");
  }
  bind(handlers: GalleryHandlers): void {
    this.handlers = handlers;
    this.galleryBtn.addEventListener("click", () => handlers.onOpenGallery());
    this.galleryDriftBtn.addEventListener("click", () =>
      handlers.onDriftCollection(),
    );
    this.galleryCloseBtn.addEventListener("click", () => this.closeGallery());
    this.galleryBackdrop.addEventListener("click", () => this.closeGallery());
  }
  setDriftAvailable(available: boolean): void {
    this.driftAvailable = available;
    this.syncGalleryDriftBtn();
  }
  /** Open the gallery modal over `scenes` (newest-first), arm Escape-to-close
   * and trap focus in the dialog. */
  openGallery(scenes: SavedScene[]): void {
    this.renderGallery(scenes);
    this.galleryModal.classList.remove("hidden");
    this.focus.trap(this.galleryModal, this.galleryCloseBtn, () =>
      this.closeGallery(),
    );
  }

  /** Hide the gallery modal, drop its focus stack entry and restore
   * focus to whatever opened it — skipped while the export modal still
   * stands above (see `DialogFocus.release`). Idempotent. */
  closeGallery(): void {
    this.galleryModal.classList.add("hidden");
    this.focus.release(this.galleryModal);
  }
  /**
   * (Re)build the gallery grid from `scenes` (newest-first). Called by
   * {@link openGallery} and again after a delete so the open modal refreshes
   * in place. Each card is a thumbnail "load" button with a timestamp caption
   * plus a corner ✕ delete; all DOM is built with `createElement`, never
   * `innerHTML`, so a saved `thumbnail`/`id` can never be interpreted as
   * markup (they set `img.src` / drive `textContent` only).
   */
  renderGallery(scenes: SavedScene[]): void {
    this.gallerySceneCount = scenes.length;
    this.syncGalleryDriftBtn();
    this.galleryGrid.replaceChildren();
    this.galleryEmpty.classList.toggle("hidden", scenes.length > 0);
    for (const scene of scenes) {
      this.galleryGrid.appendChild(this.galleryCard(scene));
    }
  }

  /**
   * Derive the "▶ Drift collection" button's disabled state from its two
   * remembered inputs: the drift show's reduced-motion availability (shared
   * with the panel's Drift toggle) and whether there is anything saved to
   * loop over — with a title that says which one is the reason, mirroring
   * how the Drift toggle explains itself. The modal-local adjacent note is
   * load-bearing visible prose because the disabled button leaves the tab ring.
   */
  private syncGalleryDriftBtn(): void {
    const empty = this.gallerySceneCount === 0;
    this.galleryDriftBtn.disabled = !this.driftAvailable || empty;
    this.galleryDriftBtn.title = !this.driftAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Save a system or two first — the show loops through this collection"
        : this.galleryDriftTitle;
    this.setReasonNote(
      this.galleryDriftNote,
      !this.driftAvailable
        ? "Unavailable: your system asks for reduced motion."
        : empty
          ? "Save a system or two first — the show loops through this collection."
          : "",
    );
  }

  private galleryCard(scene: SavedScene): HTMLElement {
    const label = galleryTimestamp(scene.createdAt);
    // A saved-from-a-renderer entry wears its mode on the caption with the
    // segmented control's own glyphs, so a mixed gallery reads at a glance
    // which cards are flame/solid stills. Points entries stay bare.
    const modeCaption =
      scene.mode === "flame"
        ? "✺ "
        : scene.mode === "solid"
          ? `◆ ${scene.solidStatus ? sampledSolidSnapshotText(scene.solidStatus) : "Solid · resolution and convergence unavailable"} · `
          : scene.mode === "surface"
            ? "◈ "
            : "";
    const modeAria =
      scene.mode === undefined
        ? ""
        : scene.mode === "solid"
          ? ` (${scene.solidStatus ? sampledSolidSnapshotText(scene.solidStatus) : "Solid; resolution and convergence unavailable"})`
          : ` (${scene.mode} render)`;
    const card = this.doc.createElement("div");
    card.className = "gallery-card";

    const load = this.doc.createElement("button");
    load.type = "button";
    load.className = "gallery-card-load";
    load.setAttribute(
      "aria-label",
      `Load saved system from ${label}${modeAria}`,
    );
    load.addEventListener("click", () =>
      this.handlers?.onLoadFromCollection(scene.id),
    );

    if (scene.thumbnail) {
      const img = this.doc.createElement("img");
      img.src = scene.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      load.appendChild(img);
    } else {
      // Capture failed at save time — a neutral placeholder still reads as "a
      // saved system" and stays clickable.
      const placeholder = this.doc.createElement("div");
      placeholder.className = "gallery-card-noimg";
      placeholder.textContent = "◆";
      load.appendChild(placeholder);
    }

    const caption = this.doc.createElement("div");
    caption.className = "gallery-card-caption";
    if (scene.mode === "solid") caption.classList.add("sampled-solid");
    caption.textContent = `${modeCaption}${label}`;
    load.appendChild(caption);
    card.appendChild(load);

    const del = this.doc.createElement("button");
    del.type = "button";
    del.className = "gallery-card-delete";
    del.textContent = "✕";
    del.setAttribute("aria-label", `Delete saved system from ${label}`);
    // A sibling of the load button (not nested), so its click never reaches
    // the load handler — no stopPropagation needed.
    del.addEventListener("click", () =>
      this.handlers?.onDeleteFromCollection(scene.id),
    );
    card.appendChild(del);

    return card;
  }
}
