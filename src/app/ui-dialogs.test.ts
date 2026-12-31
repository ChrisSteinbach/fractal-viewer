// @vitest-environment jsdom
import { Ui } from "./ui";
import { usePanelMarkup, noopHandlers } from "./ui-panel.fixture";
import {
  createDescribeSession,
  type DescribeSessionDeps,
} from "./describe-session";
import type { ShortenOutcome } from "./shorten-url";
import { initialState } from "./state-initial";

usePanelMarkup();

describe("Describe scene link", () => {
  function dialog() {
    const ui = new Ui(document);
    const meshScene = vi.fn(() => false);
    const pending: ((outcome: ShortenOutcome) => void)[] = [];
    const linkToScreen = vi
      .fn<DescribeSessionDeps["linkToScreen"]>()
      .mockReturnValueOnce({
        url: "https://example.test/scene/first",
        renderMode: "flame",
      })
      .mockReturnValueOnce({
        url: "https://example.test/scene/second",
        renderMode: "surface",
      });
    const { handlers } = createDescribeSession({
      state: () => initialState(true),
      meshScene,
      linkToScreen,
      shorten: () => new Promise((resolve) => pending.push(resolve)),
      copy: () => Promise.resolve(true),
      ui,
    });
    ui.bind({ ...noopHandlers(), ...handlers });
    return {
      meshScene,
      pending,
      linkToScreen,
      open: () => document.getElementById("describeSceneBtn")!.click(),
      close: () => document.getElementById("describeCloseBtn")!.click(),
      checkbox: document.querySelector<HTMLInputElement>(
        "#describeIncludeLink",
      )!,
      text: document.querySelector<HTMLTextAreaElement>("#describeText")!,
      count: document.getElementById("describeChars")!,
    };
  }

  it("reopens unchecked and adds the current link on the next opt-in", async () => {
    const view = dialog();
    view.open();
    view.checkbox.click();
    expect(view.text.value).toMatch(/https:\/\/example\.test\/scene\/first$/);
    expect(view.count.textContent).toContain("link opens in Flame");
    view.close();

    view.open();
    expect(view.checkbox.disabled).toBe(false);
    expect(view.checkbox.checked).toBe(false);
    expect(view.text.value).not.toContain("https://");
    expect(view.count.textContent).toMatch(/^\d+ characters$/);
    expect(view.linkToScreen).toHaveBeenCalledOnce();
    view.pending[0]({ ok: true, shortUrl: "https://example.test/short/first" });
    await Promise.resolve();
    expect(view.text.value).not.toContain("https://");

    view.checkbox.click();
    expect(view.text.value.match(/https:\/\/\S+/g)).toEqual([
      "https://example.test/scene/second",
    ]);
    expect(view.count.textContent).toContain("link opens in Surface");
    expect(view.linkToScreen).toHaveBeenCalledTimes(2);
  });

  it("reopens with a disabled, cleared checkbox when the next scene uses a mesh", () => {
    const view = dialog();
    view.open();
    view.checkbox.click();
    expect(view.checkbox.checked).toBe(true);
    view.close();

    view.meshScene.mockReturnValue(true);
    view.open();
    expect(view.checkbox.disabled).toBe(true);
    expect(view.checkbox.checked).toBe(false);
    expect(view.text.value).not.toContain("https://");
    expect(view.linkToScreen).toHaveBeenCalledOnce();
  });
});

describe("Ui toast", () => {
  function toastEl(): HTMLElement {
    return document.getElementById("toast") as HTMLElement;
  }

  it("shows a plain message with no action button", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.flashToast("Saved to collection");

    expect(toastEl().classList.contains("hidden")).toBe(false);
    expect(toastEl().textContent).toBe("Saved to collection");
    expect(toastEl().querySelector(".toast-action")).toBeNull();
  });

  it("renders an action button labeled from the action, alongside the message", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.flashToast("Deleted from collection", {
      label: "Undo",
      onAction: vi.fn(),
    });

    expect(toastEl().firstChild?.textContent).toBe("Deleted from collection");
    const button = toastEl().querySelector<HTMLButtonElement>(".toast-action");
    expect(button?.textContent).toBe("Undo");
  });

  it("clicking the action button fires onAction and hides the toast immediately", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const onAction = vi.fn();
    ui.flashToast("Deleted from collection", { label: "Undo", onAction });

    toastEl().querySelector<HTMLButtonElement>(".toast-action")?.click();

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(toastEl().classList.contains("hidden")).toBe(true);
  });

  it("a later plain toast leaves no stale action button behind from a prior action toast", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.flashToast("Deleted from collection", {
      label: "Undo",
      onAction: vi.fn(),
    });

    ui.flashToast("Saved to collection");

    expect(toastEl().querySelector(".toast-action")).toBeNull();
    expect(toastEl().textContent).toBe("Saved to collection");
  });

  it("only an action toast opts its pill into pointer events", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.flashToast("Saved to collection");
    expect(toastEl().classList.contains("toast-actionable")).toBe(false);

    ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });
    expect(toastEl().classList.contains("toast-actionable")).toBe(true);

    ui.flashToast("Saved to collection");
    expect(toastEl().classList.contains("toast-actionable")).toBe(false);
  });

  describe("auto-hide pause on hover and focus", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    function hover(): void {
      toastEl().dispatchEvent(new MouseEvent("mouseenter"));
    }
    function unhover(): void {
      toastEl().dispatchEvent(new MouseEvent("mouseleave"));
    }
    function focusAction(): void {
      toastEl()
        .querySelector(".toast-action")
        ?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
    function blurAction(): void {
      toastEl()
        .querySelector(".toast-action")
        ?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    }

    it("a plain toast still auto-hides after its 1.8s window", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Saved to collection");

      vi.advanceTimersByTime(1799);
      expect(toastEl().classList.contains("hidden")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("an untouched action toast still auto-hides after its 6s window", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });

      vi.advanceTimersByTime(5999);
      expect(toastEl().classList.contains("hidden")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("hovering holds the toast open indefinitely; leaving restarts the countdown", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });

      hover();
      vi.advanceTimersByTime(60_000);
      expect(toastEl().classList.contains("hidden")).toBe(false);

      unhover();
      vi.advanceTimersByTime(5999);
      expect(toastEl().classList.contains("hidden")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("focus inside the toast holds it open; focus leaving restarts the countdown", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });

      focusAction();
      vi.advanceTimersByTime(60_000);
      expect(toastEl().classList.contains("hidden")).toBe(false);

      blurAction();
      vi.advanceTimersByTime(6000);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("hover and focus hold independently — both must clear before the countdown resumes", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });

      hover();
      focusAction();
      unhover();
      vi.advanceTimersByTime(60_000);
      expect(toastEl().classList.contains("hidden")).toBe(false);

      blurAction();
      vi.advanceTimersByTime(6000);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("an actionable toast replacing a hovered one keeps the hold (re-probed, not reset)", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted from collection", {
        label: "Undo",
        onAction: vi.fn(),
      });
      hover();
      // The pointer never leaves the pill while the replacement lands, so no
      // new mouseenter will ever fire — flashToast must re-probe the live
      // :hover state instead of blind-resetting it, or the new Undo auto-
      // hides under the user's own pointer. jsdom has no hit-testing, so the
      // probe is stubbed to answer what a real browser would.
      const probe = vi.spyOn(toastEl(), "matches").mockReturnValue(true);
      ui.flashToast("Keyframe removed", { label: "Undo", onAction: vi.fn() });
      probe.mockRestore();

      vi.advanceTimersByTime(60_000);
      expect(toastEl().classList.contains("hidden")).toBe(false);

      unhover();
      vi.advanceTimersByTime(5999);
      expect(toastEl().classList.contains("hidden")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("leaves a reason up long enough to read", () => {
      const ui = new Ui(document);

      ui.flashReason("Glass needs WebGPU. Try another browser.");

      vi.advanceTimersByTime(5999);
      expect(toastEl().classList.contains("hidden")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });

    it("a stale hold from a vanished toast cannot wedge the next one open", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.flashToast("Deleted", { label: "Undo", onAction: vi.fn() });
      hover();
      // The action dismisses the toast under the pointer — no mouseleave
      // will ever fire for it.
      toastEl().querySelector<HTMLButtonElement>(".toast-action")?.click();
      expect(toastEl().classList.contains("hidden")).toBe(true);

      ui.flashToast("Saved to collection");

      vi.advanceTimersByTime(1800);
      expect(toastEl().classList.contains("hidden")).toBe(true);
    });
  });
});

describe("Ui about dialog", () => {
  function aboutBtn(): HTMLButtonElement {
    return document.getElementById("aboutBtn") as HTMLButtonElement;
  }
  function aboutModal(): HTMLElement {
    return document.getElementById("aboutModal") as HTMLElement;
  }
  function aboutCloseBtn(): HTMLButtonElement {
    return document.getElementById("aboutCloseBtn") as HTMLButtonElement;
  }
  function aboutBackdrop(): HTMLElement {
    return document.getElementById("aboutBackdrop") as HTMLElement;
  }
  function aboutWatchBtn(): HTMLButtonElement {
    return document.getElementById("aboutWatchBtn") as HTMLButtonElement;
  }
  function watchBuildBtn(): HTMLButtonElement {
    return document.getElementById("watchBuildBtn") as HTMLButtonElement;
  }
  function pressEscape(): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  }

  it("opens the dialog when the panel's about link is clicked", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    aboutBtn().click();
    expect(aboutModal().classList.contains("hidden")).toBe(false);
  });

  it("closes the dialog when its ✕ is clicked", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openAbout();
    aboutCloseBtn().click();
    expect(aboutModal().classList.contains("hidden")).toBe(true);
  });

  it("closes the dialog when the backdrop is clicked", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openAbout();
    aboutBackdrop().click();
    expect(aboutModal().classList.contains("hidden")).toBe(true);
  });

  it("closes the dialog on Escape while it is open", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openAbout();
    pressEscape();
    expect(aboutModal().classList.contains("hidden")).toBe(true);
  });

  it("rebinds Escape on a reopen after a close", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openAbout();
    ui.closeAbout();
    ui.openAbout();
    pressEscape();
    expect(aboutModal().classList.contains("hidden")).toBe(true);
  });

  it("does not throw when Escape is pressed before the dialog has ever been opened", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    expect(() => pressEscape()).not.toThrow();
  });

  it("fires onWatchBuild from both the dialog's button and the panel's button", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    aboutWatchBtn().click();
    watchBuildBtn().click();

    expect(handlers.onWatchBuild).toHaveBeenCalledTimes(2);
  });
});

// All four dialogs declare role="dialog" aria-modal="true", which tells
// assistive technology the page behind the scrim is inert. These pin the other
// half of that promise: focus goes in on open, Tab stays inside, and the opener
// gets it back on close, whichever way the dialog was dismissed.
describe("Ui modal focus trap", () => {
  const saved = (id: string) => ({
    id,
    encoded: `v1=${id}`,
    thumbnail: "data:image/jpeg;base64,x",
    createdAt: 1_700_000_000_000,
  });

  function el(id: string): HTMLElement {
    const found = document.getElementById(id);
    if (!found) throw new Error(`No #${id} in index.html`);
    return found;
  }

  function pressTab(shiftKey = false): void {
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", shiftKey }),
    );
  }

  function pressEscape(): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  }

  /** The gallery cards' own buttons in DOM order (load, ✕, load, ✕, …) — the
   * tail of the dialog's Tab ring, and the part that only exists after a
   * render. */
  function cardButtons(): HTMLElement[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>(
        "#galleryGrid .gallery-card-load, #galleryGrid .gallery-card-delete",
      ),
    );
  }

  it("moves focus into the gallery dialog instead of leaving it on the opener", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();

    ui.openGallery([saved("a"), saved("b")]);

    expect(el("galleryModal").contains(document.activeElement)).toBe(true);
    // The ✕, not the dialog's first Tab stop: Enter on a dialog that just
    // appeared under the user's hands must not launch the drift show sitting
    // beside it — the export modal's Cancel-first rule, one dialog over.
    expect(document.activeElement).toBe(el("galleryCloseBtn"));
  });

  it("Tab on the gallery ring's last member wraps around to its first", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a"), saved("b")]);
    const buttons = cardButtons();
    buttons[buttons.length - 1].focus();

    pressTab();

    // ▶ Drift collection leads the dialog's DOM order; the cards trail it.
    expect(document.activeElement).toBe(el("galleryDriftBtn"));
  });

  it("Shift+Tab on the gallery ring's first member wraps around to its last", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a"), saved("b")]);
    el("galleryDriftBtn").focus();

    pressTab(true);

    const buttons = cardButtons();
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it("takes cards rendered after the open into the ring — it is read at keydown, not at trap time", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([]);
    // An empty collection is one Tab stop: the ✕, with drift disabled.
    pressTab();
    expect(document.activeElement).toBe(el("galleryCloseBtn"));

    ui.renderGallery([saved("fresh")]);
    pressTab();

    expect(document.activeElement).toBe(cardButtons()[0]);
  });

  it("Escape hands focus back to the button that opened the gallery", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("galleryBtn");
    opener.focus();
    ui.openGallery([saved("a")]);

    pressEscape();

    expect(document.activeElement).toBe(opener);
  });

  it("the gallery's ✕ hands focus back to the button that opened it", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("galleryBtn");
    opener.focus();
    ui.openGallery([saved("a")]);

    el("galleryCloseBtn").click();

    expect(document.activeElement).toBe(opener);
  });

  it("moves focus into the About dialog on open", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("aboutBtn").focus();

    ui.openAbout();

    expect(el("aboutModal").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(el("aboutCloseBtn"));
  });

  it("Shift+Tab from the About dialog's ✕ wraps to the last of its links", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openAbout();

    pressTab(true);

    const links = document.querySelectorAll("#aboutModal .about-links a");
    expect(document.activeElement).toBe(links[links.length - 1]);
  });

  it("the About backdrop hands focus back to the control that opened it", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("aboutBtn");
    opener.focus();
    ui.openAbout();

    el("aboutBackdrop").click();

    expect(document.activeElement).toBe(opener);
  });

  it("moves focus into the mutation dialog on open", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("mutateBtn").focus();

    ui.openMutations();

    expect(el("mutationModal").contains(document.activeElement)).toBe(true);
    // Not "↻ Mutate again", which leads the DOM: an accidental Enter would
    // re-roll the eight candidates the user opened the grid to look at.
    expect(document.activeElement).toBe(el("mutationCloseBtn"));
  });

  it("Escape hands focus back to the button that opened the mutation grid", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("mutateBtn");
    opener.focus();
    ui.openMutations();

    pressEscape();

    expect(document.activeElement).toBe(opener);
  });

  it("takes a mutation cell into the ring once its thumbnail enables it", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace({
      detached: true,
      busy: true,
      nodeCount: 1,
      nodeCap: 64,
      currentLabel: "current root",
      backLabel: "← Parent",
      canBack: false,
      canForward: false,
      branches: [],
      selectedBranchId: null,
      lockedDomains: [],
      surfaceConstraintChecked: false,
      surfaceConstraintAvailable: true,
      surfaceConstraintNote:
        "Future children must have a supported Surface route; degraded routes are allowed.",
      morphConstraintChecked: false,
      morphConstraintAvailable: false,
      morphConstraintNote: "Needs a keyframe.",
      comparisonPins: [
        { slot: "A", state: "empty", label: "A · empty" },
        { slot: "B", state: "empty", label: "B · empty" },
      ],
      comparisonActive: null,
      comparisonPending: false,
      comparisonAnimate: true,
      comparisonStatus: "Pin the selected node as A or B.",
      collectionScenes: [],
      breedReady: false,
      breedStatus: "Pin both A and B.",
      status: "Loading",
    });
    // Every workspace action is disabled while this simulated load is busy;
    // the first disclosure after the grid remains reachable.
    pressTab();
    expect(document.activeElement).toBe(
      document.querySelector(".mutation-preview-summary"),
    );

    ui.setMutationCell(
      0,
      { pixels: new Uint8ClampedArray(4 * 4 * 4), rough: false },
      false,
    );
    document.querySelector<HTMLElement>(".mutation-preview-summary")!.focus();
    pressTab(true);

    const cells = document.querySelectorAll("#mutationGrid .mutation-cell");
    expect(document.activeElement).toBe(cells[0]);
  });

  it("never lands on or tabs to a control the dialog has hidden", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // An uncancellable run hides Cancel in place (it is the one button the
    // dialog always has a place for) and offers the early-save action instead,
    // so the ring is that action alone — the shared visibility filter standing
    // in for the export modal's own cancellable flag.
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
      deliverEarly: { label: "Save now (rough)" },
    });

    expect(document.activeElement).toBe(el("exportDeliverBtn"));

    pressTab();
    expect(document.activeElement).toBe(el("exportDeliverBtn"));
    pressTab(true);
    expect(document.activeElement).toBe(el("exportDeliverBtn"));
  });

  it("hideExportProgress hands focus back to the button that started the export", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("savePngBtn");
    opener.focus();
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.hideExportProgress();

    expect(document.activeElement).toBe(opener);
  });

  it("keeps the original opener when a run re-shows the export modal over itself", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("savePngBtn");
    opener.focus();
    // The Export-size restart path: show, then show again without a hide, so
    // the live activeElement is the modal's own Cancel button.
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.hideExportProgress();

    expect(document.activeElement).toBe(opener);
  });

  it("gives each stacked dialog its own opener back", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    el("savePngBtn").focus();
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.hideExportProgress();
    expect(document.activeElement).toBe(el("savePngBtn"));

    ui.closeGallery();
    expect(document.activeElement).toBe(el("galleryBtn"));
  });

  it("forfeits the restore rather than throwing when the opener has left the document", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const opener = el("galleryBtn");
    opener.focus();
    ui.openGallery([saved("a")]);
    opener.remove();

    expect(() => ui.closeGallery()).not.toThrow();
  });

  // The export modal can stack over a sibling (a Save PNG's 400ms grace
  // window leaves the gallery opener live), and both keydown handlers hear
  // every document keydown. Escape used to close the gallery AND silently
  // abort the multi-minute export; Tab ran both focus cycles.
  it("Escape under a stacked export modal closes only the gallery — the export keeps running", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openGallery([saved("a")]);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    pressEscape();

    expect(el("galleryModal").classList.contains("hidden")).toBe(true);
    expect(el("exportModal").classList.contains("hidden")).toBe(false);
    expect(handlers.onExportCancel).not.toHaveBeenCalled();

    // Detach this Ui's document keydown listener: `document` outlives the
    // per-test body reset, and a listener left behind with its export modal
    // open would consume a later test's Escape.
    ui.hideExportProgress();
  });

  it("Tab while stacked cycles only the topmost (export) ring", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a"), saved("b")]);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    expect(document.activeElement).toBe(el("exportCancelBtn"));

    // The export ring is its lone Cancel — a cycle stays put. Without the
    // topmost guard the gallery's handler would also step ITS ring and drag
    // focus onto a card behind the export scrim.
    pressTab();
    expect(document.activeElement).toBe(el("exportCancelBtn"));
    pressTab(true);
    expect(document.activeElement).toBe(el("exportCancelBtn"));

    ui.hideExportProgress();
    ui.closeGallery();
  });

  it("closing the gallery under the export modal leaves focus trapped in the export dialog", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    pressEscape();

    expect(el("exportModal").contains(document.activeElement)).toBe(true);

    ui.hideExportProgress();
  });

  it("the export modal inherits the closed gallery's opener, so the unwind lands somewhere visible", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    // The export modal's recorded opener is the gallery's ✕ — an element
    // whose dialog is about to close under it.
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    pressEscape();

    ui.hideExportProgress();

    expect(document.activeElement).toBe(el("galleryBtn"));
  });

  it("returns focus to the gallery when a refresh replaces the card under an export", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    cardButtons()[0].focus();
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.renderGallery([saved("a")]);
    ui.hideExportProgress();
    expect(el("galleryModal").contains(document.activeElement)).toBe(true);
    ui.closeGallery();
  });

  it("restores the gallery opener after a card refresh and Escape under an export", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    cardButtons()[0].focus();
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.renderGallery([saved("a")]);
    pressEscape();
    ui.hideExportProgress();
    expect(document.activeElement).toBe(el("galleryBtn"));
  });

  // The points-arm export run (cancellable:false, no second action) is the
  // one modal that ships with an EMPTY focus ring — Cancel hidden, the
  // early-save button detached — so the trap falls back to the dialog box
  // itself (tabindex="-1").
  function exportDialog(): HTMLElement {
    const dialog = el("exportModal").querySelector(".gallery-dialog");
    if (!(dialog instanceof HTMLElement)) {
      throw new Error("No .gallery-dialog under #exportModal");
    }
    return dialog;
  }

  it("focuses the dialog box itself when the export ring is empty", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("savePngBtn").focus();

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
    });

    expect(document.activeElement).toBe(exportDialog());

    ui.hideExportProgress();
  });

  it("Tab stays parked on the dialog while the export ring is empty", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
    });

    pressTab();
    expect(document.activeElement).toBe(exportDialog());
    pressTab(true);
    expect(document.activeElement).toBe(exportDialog());

    ui.hideExportProgress();
  });

  it("closing the gallery under a points-arm export keeps focus inside the export dialog", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    el("galleryBtn").focus();
    ui.openGallery([saved("a")]);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
    });
    expect(document.activeElement).toBe(exportDialog());

    pressEscape();

    expect(el("galleryModal").classList.contains("hidden")).toBe(true);
    // Base behavior dropped focus to body here for the seconds of encode;
    // the dialog target keeps the keyboard user inside the top dialog.
    expect(el("exportModal").contains(document.activeElement)).toBe(true);

    ui.hideExportProgress();
  });

  // The four pairwise Escape/Tab handlers collapsed into one stack-driven
  // listener. The two tests above only ever stack the gallery under the
  // export modal — this pins that the rule genuinely generalizes, rather
  // than the gallery having been special-cased, by repeating it for a
  // different sibling.
  it("Escape under a stacked export modal closes only the About dialog — the export keeps running", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openAbout();
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    pressEscape();

    expect(el("aboutModal").classList.contains("hidden")).toBe(true);
    expect(el("exportModal").classList.contains("hidden")).toBe(false);
    expect(handlers.onExportCancel).not.toHaveBeenCalled();

    ui.hideExportProgress();
  });

  // The stack's own new property: releasing the topmost entry must hand
  // Tab back to whatever is left, not leave it wired to the popped entry
  // and not silently drop the shared listener while a sibling is still
  // open.
  it("releasing the export modal hands Tab back to the sibling still on the stack", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a"), saved("b")]);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    expect(document.activeElement).toBe(el("exportCancelBtn"));

    ui.hideExportProgress();
    pressTab();

    expect(document.activeElement).toBe(cardButtons()[0]);

    ui.closeGallery();
  });
});
