/**
 * Saving, sharing and collecting the scene: the file and collection buttons,
 * Copy link and the renderer its link opens in.
 */
import type { RenderMode } from "./state-model";
import { RENDERER_NAMES } from "./state-model";

export interface SceneFileActionsHandlers {
  /** "⤓ Save scene file" was clicked: download the current scene document as
   * a JSON file — the file counterpart of "🔗 Copy link". */
  onSaveSceneFile: () => void;
  /** "⤓ Export .flame" was clicked: download the system's XY shadow as a
   * flam3/Apophysis .flame file (`flame-file-export.ts`). */
  onSaveFlameFile: () => void;
  /** "★ Save to collection" was clicked: snapshot the current scene into the
   * saved-scene collection. */
  onSaveToCollection: () => void;
  /** "⬇ Back up collection" was clicked: download the whole saved-scene
   * collection as a JSON backup file. */
  onExportCollection: () => void;
  /** An import file arrived — picked through "⬆ Import file"'s hidden
   * input, or dropped anywhere on the page (main.ts owns the drop
   * listeners): a scene file to load, a collection backup to merge, or a
   * timeline backup to restore. Reading and validating the untrusted bytes
   * is the app's job (`scene-file.ts`'s `decodeImportFile`), not this
   * layer's. */
  onImportFile: (file: File) => void;
  /** "🔗 Copy link" was clicked: copy a shareable URL of the current scene. */
  onCopyLink: () => void;
  /** The "Link opens in …" checkbox under Copy link moved: a per-browser
   * viewer pref, and the renderer it names is the one on screen. */
  onLinkRendererToggle: (checked: boolean) => void;
}

export class SceneFileActions {
  private readonly copyLinkBtn: HTMLButtonElement;
  private readonly copyLinkTitle: string;
  private readonly linkRendererRow: HTMLElement;
  private readonly linkRendererToggle: HTMLInputElement;
  private readonly linkRendererLabel: HTMLElement;
  private readonly localAssetShareNote: HTMLElement;
  private readonly saveSceneFileBtn: HTMLButtonElement;
  private readonly saveSceneFileTitle: string;
  private readonly saveFlameFileBtn: HTMLButtonElement;
  // Saved-scene collection: the panel's Save/Gallery/Copy-link buttons, the
  // gallery-count readout, and the gallery modal + its parts — plus the
  // file backup/restore trio (export, import, and the hidden file input the
  // import button opens).
  private readonly saveCollectionBtn: HTMLButtonElement;
  private readonly exportCollectionBtn: HTMLButtonElement;
  /** "⬇ Back up collection"'s authored title, restored whenever the button
   * re-enables — the disabled state swaps in a why-explaining one, the same
   * self-explaining pattern as {@link syncGalleryDriftBtn}. */
  private readonly exportCollectionTitle: string;
  /** The reason-in-prose sibling of {@link exportCollectionTitle}'s
   * disabled swap — see {@link setCollectionCount}. */
  private readonly exportCollectionNote: HTMLElement;
  private readonly importFileBtn: HTMLButtonElement;
  private readonly importFileInput: HTMLInputElement;
  private readonly collectionCount: HTMLElement;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly setReasonNote: (note: HTMLElement, text: string) => void,
  ) {
    this.copyLinkBtn = byId("copyLinkBtn");
    this.copyLinkTitle = this.copyLinkBtn.title;
    this.linkRendererRow = byId("linkRendererRow");
    this.linkRendererToggle = byId("linkRendererToggle");
    this.linkRendererLabel = byId("linkRendererLabel");
    this.localAssetShareNote = byId("localAssetShareNote");
    this.saveSceneFileBtn = byId("saveSceneFileBtn");
    this.saveSceneFileTitle = this.saveSceneFileBtn.title;
    this.saveFlameFileBtn = byId("saveFlameFileBtn");
    this.saveCollectionBtn = byId("saveCollectionBtn");
    this.exportCollectionBtn = byId("exportCollectionBtn");
    this.exportCollectionTitle = this.exportCollectionBtn.title;
    this.exportCollectionNote = byId("exportCollectionNote");
    this.importFileBtn = byId("importFileBtn");
    this.importFileInput = byId("importFileInput");
    this.collectionCount = byId("collectionCount");
  }

  bind(handlers: SceneFileActionsHandlers): void {
    this.saveSceneFileBtn.addEventListener("click", () =>
      handlers.onSaveSceneFile(),
    );
    this.saveFlameFileBtn.addEventListener("click", () =>
      handlers.onSaveFlameFile(),
    );
    this.saveCollectionBtn.addEventListener("click", () =>
      handlers.onSaveToCollection(),
    );
    this.exportCollectionBtn.addEventListener("click", () =>
      handlers.onExportCollection(),
    );
    // "⬆ Import file" just opens the hidden picker; the input's change event
    // is what carries the chosen file to the app. The value reset lets the
    // SAME file be picked twice in a row (change wouldn't re-fire on an
    // unchanged value) — e.g. import a backup, delete an entry, re-import.
    this.importFileBtn.addEventListener("click", () =>
      this.importFileInput.click(),
    );
    this.importFileInput.addEventListener("change", () => {
      const file = this.importFileInput.files?.[0];
      this.importFileInput.value = "";
      if (file) handlers.onImportFile(file);
    });
    this.copyLinkBtn.addEventListener("click", () => handlers.onCopyLink());
    this.linkRendererToggle.addEventListener("change", () => {
      handlers.onLinkRendererToggle(this.linkRendererToggle.checked);
    });
  }

  sync(renderMode: RenderMode): void {
    // …and swap in the active mode's contextual inspectors. Each renderer
    // owns one visible Scene color section; Atmosphere remains shared, with
    // Fog/Tint's finer gate owned by syncFogRows.
    this.linkRendererRow.classList.toggle("hidden", renderMode === "points");
    this.linkRendererLabel.textContent = `Link opens in ${RENDERER_NAMES[renderMode]}`;
  }

  /** Reflect the saved-scene count on the "▦ Gallery (N)" button — and on
   * "⬇ Back up collection"'s enabled state: an empty collection has
   * nothing to back up, and the swapped-in title says so instead of
   * leaving a dead button unexplained, the same self-explaining pattern as
   * the gallery's Drift button. {@link exportCollectionNote} mirrors the
   * same reason in prose beside the button — see
   * {@link setDriftAvailable}'s doc comment for why. */
  setCollectionCount(count: number): void {
    this.collectionCount.textContent = String(count);
    this.exportCollectionBtn.disabled = count === 0;
    this.exportCollectionBtn.title =
      count === 0
        ? "Nothing saved yet — ★ Save to collection first"
        : this.exportCollectionTitle;
    this.setReasonNote(
      this.exportCollectionNote,
      count === 0 ? "Nothing saved yet — ★ Save to collection first." : "",
    );
  }

  /** Local mesh bytes cannot ride the compact URL hash. Keep Copy Link visibly
   * unavailable while leaving scene-file export enabled: its version-2 bundle
   * carries the canonical source geometry to another browser. */
  setPortableLinkSharingAvailable(available: boolean): void {
    const reason = available
      ? ""
      : "This scene uses a local mesh. Save a scene file to share its bundled geometry; compact links cannot carry it.";
    this.copyLinkBtn.disabled = !available;
    this.copyLinkBtn.title = available ? this.copyLinkTitle : reason;
    this.linkRendererToggle.disabled = !available;
    this.saveSceneFileBtn.disabled = false;
    this.saveSceneFileBtn.title = this.saveSceneFileTitle;
    this.setReasonNote(this.localAssetShareNote, reason);
  }

  /** Seed "Link opens in …" from the stored viewer pref at boot, the same
   * way. */
  setLinkRendererToggle(on: boolean): void {
    this.linkRendererToggle.checked = on;
  }
}
