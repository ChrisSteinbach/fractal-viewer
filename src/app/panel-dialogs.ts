/**
 * The two dialogs the panel opens over itself: "What is this?" and the scene
 * description. Both are pure view; the app composes the description text.
 */
import type { DialogFocus } from "./dialog-focus";

export interface PanelDialogsHandlers {
  /** "✍️ Describe" was clicked: open the scene-description dialog with a
   * freshly composed description (main.ts owns the composing). */
  onDescribeOpen: () => void;
  /** "🎲 Reroll" was clicked: re-word the description over the same facts. */
  onDescribeReroll: () => void;
  /** "⧉ Copy" was clicked: copy the dialog's current text, edits included. */
  onDescribeCopy: () => void;
  /** The "Include scene link" checkbox changed — the text recomposes with
   * or without the link appended. */
  onDescribeLinkChange: (includeLink: boolean) => void;
  /** The About dialog's replay button; the Cloud section's shares it. */
  onWatchBuild: () => void;
}

export class PanelDialogs {
  // replayCaption is the narration pill build-showcase.ts drives during the replay
  // via setReplayCaption.
  private readonly aboutBtn: HTMLButtonElement;
  private readonly aboutModal: HTMLElement;
  private readonly aboutBackdrop: HTMLElement;
  private readonly aboutCloseBtn: HTMLButtonElement;
  private readonly aboutWatchBtn: HTMLButtonElement;
  private readonly describeSceneBtn: HTMLButtonElement;
  private readonly describeModal: HTMLElement;
  private readonly describeBackdrop: HTMLElement;
  private readonly describeCloseBtn: HTMLButtonElement;
  private readonly describeText: HTMLTextAreaElement;
  private readonly describeChars: HTMLElement;
  private readonly describeRerollBtn: HTMLButtonElement;
  private readonly describeCopyBtn: HTMLButtonElement;
  private readonly describeIncludeLink: HTMLInputElement;
  private readonly describeLinkOption: HTMLLabelElement;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly focus: DialogFocus,
  ) {
    this.aboutBtn = byId("aboutBtn");
    this.aboutModal = byId("aboutModal");
    this.aboutBackdrop = byId("aboutBackdrop");
    this.aboutCloseBtn = byId("aboutCloseBtn");
    this.aboutWatchBtn = byId("aboutWatchBtn");
    this.describeSceneBtn = byId("describeSceneBtn");
    this.describeModal = byId("describeModal");
    this.describeBackdrop = byId("describeBackdrop");
    this.describeCloseBtn = byId("describeCloseBtn");
    this.describeText = byId("describeText");
    this.describeChars = byId("describeChars");
    this.describeRerollBtn = byId("describeRerollBtn");
    this.describeCopyBtn = byId("describeCopyBtn");
    this.describeIncludeLink = byId("describeIncludeLink");
    this.describeLinkOption = byId("describeLinkOption");
  }

  bind(handlers: PanelDialogsHandlers): void {
    this.describeSceneBtn.addEventListener("click", () =>
      handlers.onDescribeOpen(),
    );
    // Closing the description dialog is a pure view concern (the text is
    // the caller's; nothing to reset) — the ✕, the backdrop and Escape all
    // just closeDescribe(), the gallery-close pattern.
    this.describeCloseBtn.addEventListener("click", () => this.closeDescribe());
    this.describeBackdrop.addEventListener("click", () => this.closeDescribe());
    this.describeRerollBtn.addEventListener("click", () =>
      handlers.onDescribeReroll(),
    );
    this.describeCopyBtn.addEventListener("click", () =>
      handlers.onDescribeCopy(),
    );
    this.describeIncludeLink.addEventListener("change", () =>
      handlers.onDescribeLinkChange(this.describeIncludeLink.checked),
    );
    // The About dialog is the same kind of pure view concern: opening
    // it needs no handler (the dialog is static content), and closing
    // it mirrors the gallery's ✕/backdrop/Escape trio exactly.
    this.aboutBtn.addEventListener("click", () => this.openAbout());
    this.aboutCloseBtn.addEventListener("click", () => this.closeAbout());
    this.aboutBackdrop.addEventListener("click", () => this.closeAbout());
    // Two entry points for the same replay — the About dialog's own button
    // and the Cloud section's — both fire the one handler.
    this.aboutWatchBtn.addEventListener("click", () => handlers.onWatchBuild());
  }

  /** Open the "What is this?" dialog, arm Escape-to-close and trap focus. */
  openAbout(): void {
    this.aboutModal.classList.remove("hidden");
    this.focus.trap(this.aboutModal, this.aboutCloseBtn, () =>
      this.closeAbout(),
    );
  }

  /** Hide the "What is this?" dialog, drop its focus stack entry and
   * restore focus to whatever opened it — skipped while the export modal
   * still stands above (see `DialogFocus.release`). Idempotent. */
  closeAbout(): void {
    this.aboutModal.classList.add("hidden");
    this.focus.release(this.aboutModal);
  }

  /**
   * Open the scene-description dialog, arm Escape-to-close and trap focus.
   * The dialog is pure view: the caller composes the text and paints it
   * through {@link setDescribeText} — the derivation and its reroll live in
   * `describe.ts` + main.ts, and this layer never reads state.
   */
  openDescribe(): void {
    this.describeIncludeLink.checked = false;
    this.describeModal.classList.remove("hidden");
    this.focus.trap(this.describeModal, this.describeCloseBtn, () =>
      this.closeDescribe(),
    );
  }

  closeDescribe(): void {
    if (this.describeModal.classList.contains("hidden")) return;
    this.describeModal.classList.add("hidden");
    this.focus.release(this.describeModal);
  }

  /** Paint the description and its live character count — the one number
   * that tells the user whether their edit still fits the post it is for.
   * The optional note rides the same line ("link shortened via da.gd"),
   * disclosing what got refined while the user was composing. */
  setDescribeText(text: string, linkNote?: string): void {
    this.describeText.value = text;
    this.describeChars.textContent = `${text.length} characters${
      linkNote ? ` · ${linkNote}` : ""
    }`;
  }

  /** The dialog's current text, edits included — the copy button's payload. */
  describeTextValue(): string {
    return this.describeText.value;
  }

  /** Availability of the "Include scene link" option: mesh scenes have no
   * link (the Copy-link button's own rule), so the checkbox disables with
   * its label dimmed, and an availability flip mid-session clears a stale
   * checked state rather than copying a link that cannot be built. */
  setDescribeLinkAvailability(available: boolean): void {
    this.describeIncludeLink.disabled = !available;
    this.describeLinkOption.classList.toggle("disabled", !available);
    if (!available) this.describeIncludeLink.checked = false;
  }

  /** The checkbox's current state — the caller recomposes around it. */
  describeIncludesLink(): boolean {
    return this.describeIncludeLink.checked;
  }
}
