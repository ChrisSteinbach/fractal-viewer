/** Modal keyboard routing. Tab stays in the foreground dialog. Escape
 * dismisses the oldest dialog so a pop-up export cannot swallow that
 * dismissal and cancel a running job. */
/**
 * What counts as a Tab stop inside a modal: the standard focusable set, with
 * `[tabindex="-1"]` excluded because a programmatic focus target is not one.
 */
const MODAL_FOCUSABLE_SELECTOR =
  'button, a[href], input, select, summary, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * The Tab ring of an open modal, in DOM order: every focusable it
 * currently holds that a user could actually reach.
 *
 * COMPUTED PER CALL, never snapshotted at open, because two dialogs
 * fill themselves AFTER opening — the gallery renders (and re-renders, after a
 * delete) its cards, and the mutation grid enables its eight cells as
 * thumbnails land — so a ring frozen at trap time would tab around content
 * that is visibly on screen.
 *
 * Visibility is the `hidden` CLASS, this project's one display-toggle idiom
 * (`style.css`'s `.hidden { display: none }`), checked up the ancestor chain
 * to and including the modal itself, along with `hidden` and `inert`
 * attributes. Deliberately NOT `offsetParent`/`getComputedStyle`: jsdom
 * loads no stylesheet and lays nothing out, so a geometric check would read
 * every element invisible and silently empty the ring in the very tests that
 * gate this. An element the document has REMOVED is absent from the query
 * already, which is how the export modal's detached second action
 * stays out of the ring with no flag to consult.
 */
function modalFocusRing(modal: HTMLElement): HTMLElement[] {
  const found = modal.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR);
  return Array.from(found).filter((el) => {
    // `disabled` is a reflected boolean attribute on every element type that
    // has it, so the attribute and the property cannot disagree.
    if (el.hasAttribute("disabled")) return false;
    const closedDetails = el.closest<HTMLDetailsElement>("details:not([open])");
    if (
      closedDetails &&
      !(el.tagName === "SUMMARY" && el.parentElement === closedDetails)
    ) {
      return false;
    }
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (
        node.classList.contains("hidden") ||
        node.hasAttribute("hidden") ||
        node.hasAttribute("inert")
      )
        return false;
      if (node === modal) break;
    }
    return true;
  });
}

interface ModalStackEntry {
  modal: HTMLElement;
  opener: HTMLElement | null;
  dismiss: HTMLElement | undefined;
  onEscape: () => void;
}

/** All panels share the stack. The export dialog is the only one that
 * can be opened above another. Keep each opener with its own entry. */
export class DialogFocus {
  private readonly modalStack: ModalStackEntry[] = [];
  private readonly doc: Document;

  constructor(private readonly exportModal: HTMLElement) {
    this.doc = exportModal.ownerDocument;
  }
  private readonly onModalStackKeydown = (e: KeyboardEvent): void => {
    if (this.modalStack.length === 0) return;
    if (e.key === "Escape") {
      this.modalStack[0].onEscape();
      return;
    }
    if (e.key === "Tab") {
      this.cycleModalFocus(
        this.modalStack[this.modalStack.length - 1].modal,
        e,
      );
    }
  };

  /** Restarting an export reuses its entry and the original opener.
   * Recompute the ring each time because cancel and delivery can change. */
  trap(
    modal: HTMLElement,
    dismiss: HTMLElement | undefined,
    onEscape: () => void,
  ): void {
    const current = this.doc.activeElement;
    const opener =
      current instanceof HTMLElement && !modal.contains(current)
        ? current
        : null;
    const existing = this.modalStack.find((entry) => entry.modal === modal);
    if (existing) {
      if (opener) existing.opener = opener;
      existing.dismiss = dismiss;
    } else {
      if (this.modalStack.length === 0)
        this.doc.addEventListener("keydown", this.onModalStackKeydown);
      else if (modal !== this.exportModal) {
        console.warn(
          "Modal stacked over an open sibling — Escape routing assumes only the export modal does this; revisit onModalStackKeydown.",
        );
      }
      this.modalStack.push({ modal, onEscape, opener, dismiss });
    }
    this.focusInside(modal, dismiss);
  }

  private focusInside(
    modal: HTMLElement,
    dismiss: HTMLElement | undefined,
  ): void {
    const ring = modalFocusRing(modal);
    const target = dismiss && ring.includes(dismiss) ? dismiss : ring[0];
    // One modal DOES ship with an empty ring: the points-arm export modal
    // — cancellable:false hides Cancel, and no run without a wait offers
    // the early-save action — so fall back to the dialog box itself
    // (tabindex="-1" in index.html) rather than leaving focus outside a
    // dialog that declares the page behind it inert.
    (target ?? this.modalDialog(modal))?.focus();
  }

  /** The modal's dialog box — the empty-ring focus fallback. All
   * modals share the `.gallery-dialog` chrome; only the export modal's
   * carries the `tabindex="-1"` that makes the focus() land (a plain div's
   * focus() is a no-op), and only it can have an empty ring. */
  private modalDialog(modal: HTMLElement): HTMLElement | null {
    return modal.querySelector<HTMLElement>(".gallery-dialog");
  }

  /** If an underlying dialog closes, the export inherits its opener.
   * Focus never moves behind an active scrim. */
  release(modal: HTMLElement): void {
    const at = this.modalStack.findIndex((entry) => entry.modal === modal);
    if (at < 0) return;
    const [{ opener }] = this.modalStack.splice(at, 1);
    if (!this.modalStack.length)
      this.doc.removeEventListener("keydown", this.onModalStackKeydown);
    const above = this.modalStack.find(
      (entry) => entry.modal === this.exportModal,
    );
    if (above) {
      // Rebuilding a gallery card may already have detached the opener.
      if (
        opener &&
        (!above.opener?.isConnected || modal.contains(above.opener))
      )
        above.opener = opener;
      return;
    }
    if (opener?.isConnected) {
      opener.focus();
      return;
    }
    const below = this.modalStack.at(-1);
    if (below && !below.modal.contains(this.doc.activeElement)) {
      this.focusInside(below.modal, below.dismiss);
    }
  }
  /**
   * Keep Tab inside `modal`'s ring, wrapping at both ends — the Tab
   * half of the trap, shared by the one document keydown handler
   * (`onModalStackKeydown`) on behalf of whichever modal is
   * newest on {@link modalStack}; Escape is that handler's own concern and
   * nothing to do with this method.
   *
   * Focus outside the ring (the modal opened over the page, or the focused
   * element was removed under it — a deleted gallery card) is pulled to the
   * first member rather than stepped from a position it does not have.
   *
   * An EMPTY ring (the points-arm export modal) still owns the
   * Tab: park focus on the dialog box instead of returning the keystroke to
   * the browser, which would walk it into the inert page behind the scrim.
   */
  private cycleModalFocus(modal: HTMLElement, e: KeyboardEvent): void {
    const ring = modalFocusRing(modal);
    if (ring.length === 0) {
      e.preventDefault();
      this.modalDialog(modal)?.focus();
      return;
    }
    e.preventDefault();
    const active = this.doc.activeElement;
    const at = active instanceof HTMLElement ? ring.indexOf(active) : -1;
    if (at < 0) {
      ring[0].focus();
      return;
    }
    const step = e.shiftKey ? -1 : 1;
    ring[(at + step + ring.length) % ring.length].focus();
  }
}
