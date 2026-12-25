// @vitest-environment jsdom
import { Ui } from "./ui";
import { usePanelMarkup, noopHandlers } from "./ui-panel.fixture";

usePanelMarkup();

describe("canvas viewport accessible name", () => {
  // The identity lives on the CANVAS — scene.ts injects it with tabIndex 0
  // and an instructive aria-label that teaches the camera keys (verified
  // in a real browser; scene.ts is outside jsdom's reach). What this suite
  // CAN pin is the container side of that contract: the earlier role="img"
  // wrapper must stay GONE, because role="img" prunes its subtree from the
  // accessibility tree — re-adding it would leave the focusable canvas
  // taking keyboard focus with no announced name at all.
  it("leaves #container role-less so the focusable canvas inside it keeps its own name", () => {
    const container = document.getElementById("container");
    expect(container?.getAttribute("role")).toBeNull();
    expect(container?.getAttribute("aria-label")).toBeNull();
  });
});

describe("page landmark structure", () => {
  it("wraps the viewport in a <main> landmark, ids untouched", () => {
    const container = document.getElementById("container");
    expect(container?.parentElement?.tagName).toBe("MAIN");
    expect(document.querySelectorAll("main")).toHaveLength(1);
  });

  it("exposes the panel as a named region landmark, id untouched", () => {
    const panel = document.getElementById("panel");
    expect(panel?.getAttribute("role")).toBe("region");
    expect(panel?.getAttribute("aria-label")).toBe("Controls");
  });
});

describe("page-level heading", () => {
  it("ships exactly one h1, ahead of every h2", () => {
    const headings = Array.from(document.querySelectorAll("h1, h2"));
    const h1s = headings.filter((h) => h.tagName === "H1");
    expect(h1s).toHaveLength(1);
    expect(headings[0]).toBe(h1s[0]);
    expect(h1s[0].textContent).toBe("4D Fractal Explorer");
    // Visually hidden, not display-hidden: it must stay in the
    // accessibility tree (`.hidden` would take it out of both).
    expect(h1s[0].classList.contains("visually-hidden")).toBe(true);
    expect(h1s[0].classList.contains("hidden")).toBe(false);
  });
});

describe("mid-session status notes are live regions", () => {
  // These four populate/change via targeted setters (software-renderer
  // detection, CPU fallback, memory clamps). The Surface gate's verdict is
  // deliberately absent — it rides the mode button's tooltip (the owner's
  // red line leaves no prose in the strip above Undo/Redo), not a live
  // region — as are the drag-coupled notes, which rewrite every tick.
  const NOTE_IDS = [
    "softwareRendererNote",
    "flameBackendNote",
    "flameSupersampleNote",
    "solidResolutionNote",
  ];

  it.each(NOTE_IDS)("announces #%s to assistive tech when it changes", (id) => {
    const note = document.getElementById(id);
    expect(note?.getAttribute("role")).toBe("status");
    expect(note?.getAttribute("aria-live")).toBe("polite");
  });

  // A live region ENTERING the accessibility tree already populated
  // announces unreliably, so the four ship rendered — populated then
  // un-hidden is exactly the path this rules out.
  it.each(NOTE_IDS)("ships #%s rendered, not display-hidden", (id) => {
    expect(document.getElementById(id)?.classList.contains("hidden")).toBe(
      false,
    );
  });

  // The full show→clear cycle for every note: text is the ONLY thing that
  // changes — the element never leaves the accessibility tree at either end.
  it.each([
    [
      "softwareRendererNote",
      (ui: Ui) => ui.setSoftwareRendererNote("Software rendering."),
      (ui: Ui) => ui.setSoftwareRendererNote(null),
    ],
    [
      "flameBackendNote",
      (ui: Ui) => ui.setFlameBackendNote("cpu", undefined, "GPU failed"),
      (ui: Ui) => ui.setFlameBackendNote(null),
    ],
    [
      "flameSupersampleNote",
      (ui: Ui) => ui.setFlameSupersampleNote(1, 3),
      (ui: Ui) => ui.setFlameSupersampleNote(null),
    ],
    [
      "solidResolutionNote",
      (ui: Ui) => ui.setSolidResolutionNote(128, 192),
      (ui: Ui) => ui.setSolidResolutionNote(null),
    ],
  ] as const)(
    "toggles #%s by text alone through a show→clear cycle",
    (id, show, clear) => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      const note = document.getElementById(id);

      show(ui);
      expect(note?.textContent).not.toBe("");
      expect(note?.classList.contains("hidden")).toBe(false);

      clear(ui);
      expect(note?.textContent).toBe("");
      expect(note?.classList.contains("hidden")).toBe(false);
    },
  );
});

// The former "document-level panel disclosures" block (symmetry/schedule/
// drift prose above the accordion) is gone with those notes: the owner's
// red line leaves no prose between the mode switch and Undo/Redo, and the
// strip's surviving structural pin — only the recovery button may live
// there — is asserted in ui-render-modes.test.ts.

// The render-progress announcer. Its closest relative is the "mid-session
// status notes are live regions" block above — same
// role="status"/aria-live="polite" idiom, same rendered-not-hidden shape —
// but this element's TEXT is authored for speech rather than mirrored from a
// prose note, and it is throttled to coarse quartile boundaries
// (25/50/75/100) rather than announcing every setter call, so its behavior
// gets its own block instead of joining that one's it.each table.
describe("Ui render-progress announcer", () => {
  function announcer(): HTMLElement | null {
    return document.getElementById("renderProgressAnnouncer");
  }

  it("ships as a live region, rendered and empty from the start", () => {
    new Ui(document);
    expect(announcer()?.getAttribute("role")).toBe("status");
    expect(announcer()?.getAttribute("aria-live")).toBe("polite");
    expect(announcer()?.classList.contains("visually-hidden")).toBe(true);
    expect(announcer()?.textContent).toBe("");
  });

  // Requirement (1) of the decided design: the bare "42%" readouts must NOT
  // become live themselves — only this separate hidden element speaks.
  it.each(["flameProgress", "solidProgress", "surfaceProgress"])(
    "leaves the visible #%s readout with no live region of its own",
    (id) => {
      new Ui(document);
      const el = document.getElementById(id);
      expect(el?.hasAttribute("aria-live")).toBe(false);
      expect(el?.hasAttribute("role")).toBe(false);
    },
  );

  it("a flame march through 0..100 announces exactly four times, in order", () => {
    const ui = new Ui(document);
    const announcements: string[] = [];
    let last = announcer()?.textContent ?? "";
    for (let done = 0; done <= 100; done++) {
      ui.setFlameProgress(done, 100);
      const text = announcer()?.textContent ?? "";
      if (text !== last) announcements.push(text);
      last = text;
    }
    expect(announcements).toEqual([
      "Flame render, 25 percent",
      "Flame render, 50 percent",
      "Flame render, 75 percent",
      "Flame render, 100 percent",
    ]);
  });

  it("rapid small increments inside one quartile announce nothing new", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(50, 100);
    expect(announcer()?.textContent).toBe("Flame render, 50 percent");
    for (const done of [51, 55, 60, 65, 70, 74]) {
      ui.setFlameProgress(done, 100);
    }
    expect(announcer()?.textContent).toBe("Flame render, 50 percent");
  });

  it("a jump that skips a boundary announces only the highest quartile newly crossed", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(20, 100); // still under 25%: nothing yet
    expect(announcer()?.textContent).toBe("");
    ui.setFlameProgress(60, 100); // crosses 25 AND 50 in one call
    expect(announcer()?.textContent).toBe("Flame render, 50 percent");
  });

  it("a restart (iterationsDone back to 0) re-arms the quartile for the next render", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(100, 100);
    expect(announcer()?.textContent).toBe("Flame render, 100 percent");
    ui.setFlameProgress(0, 100); // the worker's "restarted" event, or a fresh session
    expect(announcer()?.textContent).toBe("");
    ui.setFlameProgress(25, 100);
    expect(announcer()?.textContent).toBe("Flame render, 25 percent");
  });

  it("Solid announces at the same coarse boundaries, with its own wording and reset", () => {
    const ui = new Ui(document);
    ui.setSolidProgress(24_000_000, 100_000_000);
    expect(announcer()?.textContent).toBe("");
    ui.setSolidProgress(25_000_000, 100_000_000);
    expect(announcer()?.textContent).toBe("Solid render, 25 percent");
    ui.setSolidProgress(75_000_000, 100_000_000); // skips 50: only the highest crossed
    expect(announcer()?.textContent).toBe("Solid render, 75 percent");
    ui.setSolidProgress(0, 100_000_000); // restart re-arms, like flame's
    expect(announcer()?.textContent).toBe("");
    ui.setSolidProgress(50_000_000, 100_000_000);
    expect(announcer()?.textContent).toBe("Solid render, 50 percent");
  });

  it("Surface announces at the same coarse boundaries, with its own wording", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 12 });
    expect(announcer()?.textContent).toBe("Surface render, using WebGL");
    ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 30 });
    expect(announcer()?.textContent).toBe("Surface render, 25 percent");
  });

  it("the density estimate speaks on its own ladder and wording, re-armed once per pass by the pulse", () => {
    const ui = new Ui(document);
    // The iterations have already spoken their 100% ladder...
    ui.setFlameProgress(100, 100);
    expect(announcer()?.textContent).toBe("Flame render, 100 percent");

    // ...then the estimate pulse re-arms a SEPARATE ladder: the estimate's
    // 0..100 does not have to step backwards through the render's wording.
    ui.setFlameEstimating();
    ui.setFlameEstimateProgress(30, 100);
    expect(announcer()?.textContent).toBe("Density estimate, 25 percent");
    ui.setFlameEstimateProgress(80, 100);
    expect(announcer()?.textContent).toBe("Density estimate, 75 percent");
    ui.setFlameEstimateProgress(100, 100);
    expect(announcer()?.textContent).toBe("Density estimate, 100 percent");

    // A second pass (a live estimator edit) re-arms via its own pulse.
    ui.setFlameEstimating();
    ui.setFlameEstimateProgress(50, 100);
    expect(announcer()?.textContent).toBe("Density estimate, 50 percent");
  });

  it("a quick estimate pass that never reports a number leaves the iteration announcement standing", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(100, 100);
    ui.setFlameEstimating(); // the pulse
    // No setFlameEstimateProgress at all: the frame event follows the pulse
    // directly, and the iteration ladder was already at 100.
    ui.setFlameProgress(100, 100);
    expect(announcer()?.textContent).toBe("Flame render, 100 percent");
  });

  it("a hidden row (null) re-arms Surface's quartile WITHOUT wiping the last utterance — the settle's own completion must survive the null that follows it a frame later", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 100 });
    expect(announcer()?.textContent).toContain("Surface render, 100 percent");
    ui.setSurfaceProgress(null); // arrives ~one rAF after completion (wave-5 review)
    // NOT cleared: a clear here raced screen readers' polite queue and
    // dropped the one boundary that says the picture is done.
    expect(announcer()?.textContent).toContain("Surface render, 100 percent");
    // ...but the ladder re-armed: the next settle's own crossings speak.
    ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 30 });
    expect(announcer()?.textContent).toContain("Surface render, 25 percent");
  });

  it("preview jobs never announce quartiles — auto-motion recycles previews forever, and each would otherwise cross the whole ladder (wave-5 review)", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 5 }); // spends the engine one-shot
    ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 60 });
    ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 100 });
    expect(announcer()?.textContent).toBe("Surface render, using WebGPU");
  });

  // The two surface-only one-shots: the engine token and the
  // antialiasing phase, both embedded in setSurfaceProgress's
  // label/detail rather than broken out as their own fields — see
  // surfaceProgressEngine and the "antialiasing pass" substring check.
  describe("surface engine/antialiasing one-shots", () => {
    it("announces the engine once, not on every later progress update", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 5 });
      expect(announcer()?.textContent).toBe("Surface render, using WebGPU");
      ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 6 });
      ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 8 });
      expect(announcer()?.textContent).toBe("Surface render, using WebGPU");
    });

    it("re-announces only when the engine actually changes", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 5 });
      // e.g. a mid-session compute -> WebGL fallback (device loss, create() failure).
      ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 8 });
      expect(announcer()?.textContent).toBe("Surface render, using WebGL");
    });

    it("does not repeat the engine across separate jobs in the same session", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 15 });
      ui.setSurfaceProgress(null); // job settles/hides (text persists, wave-5 review)
      ui.setSurfaceProgress({ label: "Preview · WebGPU", pct: 10 }); // a fresh job, same engine
      // The engine utterance from the FIRST job still stands — the fresh
      // job added nothing new, which is the point: no repeat.
      expect(announcer()?.textContent).toBe("Surface render, using WebGPU");
    });

    it("announces the antialiasing phase once when it first appears, not once per pass", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 5 }); // spends the engine one-shot
      ui.setSurfaceProgress(null); // re-arms quartile + antialiasing (text persists)
      ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 20 }); // pass 1 is silent
      expect(announcer()?.textContent).toBe("Surface render, using WebGPU"); // the standing utterance; nothing new spoken
      ui.setSurfaceProgress({
        label: "Full detail · WebGPU",
        pct: 24,
        detail: "antialiasing pass 2/8",
      });
      expect(announcer()?.textContent).toBe(
        "Surface render, antialiasing passes underway",
      );
      ui.setSurfaceProgress({
        label: "Full detail · WebGPU",
        pct: 24.5,
        detail: "antialiasing pass 3/8",
      });
      // Still under the 25% quartile and already announced once: no repeat.
      expect(announcer()?.textContent).toBe(
        "Surface render, antialiasing passes underway",
      );
    });

    it("re-arms the antialiasing one-shot for a fresh settle after the row hides", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({
        label: "Full detail · WebGPU",
        pct: 24,
        detail: "antialiasing pass 2/8",
      });
      expect(announcer()?.textContent).toContain(
        "antialiasing passes underway",
      );
      ui.setSurfaceProgress(null); // settle finishes, row hides
      ui.setSurfaceProgress({
        label: "Full detail · WebGPU",
        pct: 24,
        detail: "antialiasing pass 2/8",
      }); // a new settle after a further camera move, same shape
      expect(announcer()?.textContent).toBe(
        "Surface render, antialiasing passes underway",
      );
    });

    it("combines an engine one-shot and a quartile crossing from one call into one utterance", () => {
      const ui = new Ui(document);
      ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 30 });
      expect(announcer()?.textContent).toBe(
        "Surface render, using WebGPU. Surface render, 25 percent",
      );
    });
  });
});

// Native `disabled` pulls a button out of the tab ring, so the existing
// title-only disabled reason (hover-only) is invisible to a keyboard/AT
// user. galleryDriftBtn, exportCollectionBtn and the timeline buttons each
// have role="status"/aria-live="polite" reason prose beside themselves —
// the "mid-session status notes are live regions" idiom above. (driftBtn
// keeps the title-only swap: the owner's red line leaves no prose beside
// the mode-status strip, where its button lives.) Unlike that block's
// notes, these setters (renderGallery, setCollectionCount,
// syncTimelineButtons via renderTimeline/setTimelineActive/
// setTimelineAvailable/setTimelineExportProgress) re-run on every panel
// refresh/timeline edit/collection change rather than only at a meaningful
// transition, so each also gets a no-chatter pin: repeating the same
// disabled state must not rewrite (and therefore not re-announce) the note.
describe("disabled-reason notes for keyboard/AT users", () => {
  it.each(["galleryDriftNote", "exportCollectionNote", "timelineNote"])(
    "ships #%s as a role=status/aria-live=polite region, rendered and empty",
    (id) => {
      const note = document.getElementById(id);
      expect(note?.getAttribute("role")).toBe("status");
      expect(note?.getAttribute("aria-live")).toBe("polite");
      expect(note?.classList.contains("hidden")).toBe(false);
      expect(note?.textContent).toBe("");
    },
  );

  // driftBtn's reason rides its swapped-in title alone: the owner's red
  // line leaves no prose beside the mode-status strip, and the modal-local
  // galleryDriftNote keeps the in-dialog channel for the gallery twin.
  describe("driftBtn title-only reduced-motion swap", () => {
    function btn(): HTMLButtonElement {
      return document.getElementById("driftBtn") as HTMLButtonElement;
    }

    it("swaps the reduced-motion reason into the title when disabled", () => {
      const ui = new Ui(document);
      ui.setDriftAvailable(false);
      expect(btn().disabled).toBe(true);
      expect(btn().title).toBe(
        "Unavailable: your system asks for reduced motion",
      );
    });

    it("restores the authored title when re-enabled", () => {
      const ui = new Ui(document);
      const authoredTitle = btn().title;
      ui.setDriftAvailable(false);
      ui.setDriftAvailable(true);
      expect(btn().disabled).toBe(false);
      expect(btn().title).toBe(authoredTitle);
    });
  });

  describe("galleryDriftBtn / galleryDriftNote", () => {
    const btn = (): HTMLButtonElement =>
      document.getElementById("galleryDriftBtn") as HTMLButtonElement;
    const note = (): HTMLElement =>
      document.getElementById("galleryDriftNote") as HTMLElement;
    const saved = {
      id: "saved",
      encoded: "v1=saved",
      thumbnail: "data:image/jpeg;base64,x",
      createdAt: 1_700_000_000_000,
    };

    it("associates the modal-local adjacent reason with its disabled button", () => {
      expect(btn().getAttribute("aria-describedby")).toBe("galleryDriftNote");
      expect(btn().closest(".gallery-header")?.nextElementSibling).toBe(note());
    });

    it("explains both empty-collection and reduced-motion refusals", () => {
      const ui = new Ui(document);
      ui.renderGallery([]);
      expect(btn().disabled).toBe(true);
      expect(note().textContent).toBe(
        "Save a system or two first — the show loops through this collection.",
      );

      ui.renderGallery([saved]);
      expect(btn().disabled).toBe(false);
      expect(note().textContent).toBe("");

      ui.setDriftAvailable(false);
      expect(btn().disabled).toBe(true);
      expect(note().textContent).toBe(
        "Unavailable: your system asks for reduced motion.",
      );
    });

    it("does not rewrite an unchanged modal refusal", () => {
      const ui = new Ui(document);
      ui.renderGallery([]);
      const observer = new MutationObserver(() => undefined);
      observer.observe(note(), {
        childList: true,
        characterData: true,
        subtree: true,
      });

      ui.renderGallery([]);

      expect(observer.takeRecords()).toHaveLength(0);
      observer.disconnect();
    });
  });

  describe("exportCollectionBtn / exportCollectionNote", () => {
    function btn(): HTMLButtonElement {
      return document.getElementById(
        "exportCollectionBtn",
      ) as HTMLButtonElement;
    }
    function note(): HTMLElement {
      return document.getElementById("exportCollectionNote") as HTMLElement;
    }

    it("writes the empty-collection reason into the note at count zero, alongside the existing title swap", () => {
      const ui = new Ui(document);
      ui.setCollectionCount(0);
      expect(note().textContent).toBe(
        "Nothing saved yet — ★ Save to collection first.",
      );
      expect(btn().title).toBe(
        "Nothing saved yet — ★ Save to collection first",
      );
    });

    it("clears the note once a scene is saved, restoring the authored title", () => {
      const ui = new Ui(document);
      const authoredTitle = btn().title;
      ui.setCollectionCount(0);
      ui.setCollectionCount(1);
      expect(note().textContent).toBe("");
      expect(btn().disabled).toBe(false);
      expect(btn().title).toBe(authoredTitle);
    });

    it("does not rewrite the note when count zero repeats across refreshes (no chatter)", () => {
      const ui = new Ui(document);
      ui.setCollectionCount(0);
      let mutations = 0;
      const observer = new MutationObserver((records) => {
        mutations += records.length;
      });
      observer.observe(note(), {
        childList: true,
        characterData: true,
        subtree: true,
      });

      ui.setCollectionCount(0); // e.g. an unrelated refreshUi with the same count

      observer.disconnect();
      expect(mutations).toBe(0);
      expect(note().textContent).toBe(
        "Nothing saved yet — ★ Save to collection first.",
      );
    });
  });

  describe("timelinePlayBtn / timelineExportBtn shared timelineNote", () => {
    const step = (id: string) => ({
      id,
      encoded: `v1=${id}`,
      thumbnail: "",
      morphMs: 4000,
      holdMs: 2000,
    });

    function playBtn(): HTMLButtonElement {
      return document.getElementById("timelinePlayBtn") as HTMLButtonElement;
    }
    function exportBtn(): HTMLButtonElement {
      return document.getElementById("timelineExportBtn") as HTMLButtonElement;
    }
    function note(): HTMLElement {
      return document.getElementById("timelineNote") as HTMLElement;
    }

    it("writes the reduced-motion reason for both buttons, alongside their title swaps", () => {
      const ui = new Ui(document);
      ui.renderTimeline([step("a")], "0:06");
      ui.setTimelineAvailable(false);
      expect(note().textContent).toBe(
        "Unavailable: your system asks for reduced motion.",
      );
      expect(playBtn().title).toBe(
        "Unavailable: your system asks for reduced motion",
      );
      expect(exportBtn().title).toBe(
        "Unavailable: your system asks for reduced motion",
      );
    });

    it("writes the empty-timeline reason when there are no keyframes yet", () => {
      const ui = new Ui(document);
      ui.renderTimeline([], "0:00");
      expect(note().textContent).toBe("Add a keyframe or two first.");
    });

    it("names Export specifically once playback starts, since Play stays enabled as Stop", () => {
      const ui = new Ui(document);
      ui.renderTimeline([step("a")], "0:06");
      ui.setTimelineActive(true);
      expect(playBtn().disabled).toBe(false);
      expect(exportBtn().disabled).toBe(true);
      expect(note().textContent).toBe(
        "Export is unavailable while the timeline is playing — stop first.",
      );
    });

    it("clears the note once both buttons are usable again", () => {
      const ui = new Ui(document);
      ui.renderTimeline([], "0:00");
      ui.renderTimeline([step("a")], "0:06");
      expect(note().textContent).toBe("");
      expect(playBtn().disabled).toBe(false);
    });

    it("clears the note mid-export, when Export is force-enabled as the run's own cancel affordance", () => {
      const ui = new Ui(document);
      ui.renderTimeline([step("a")], "0:06");
      ui.setTimelineActive(true);
      expect(note().textContent).not.toBe("");

      ui.setTimelineExportProgress("10%");

      expect(exportBtn().disabled).toBe(false);
      expect(note().textContent).toBe("");
    });

    it("does not rewrite the note when an unrelated timeline edit repeats the same reason (no chatter)", () => {
      const ui = new Ui(document);
      ui.renderTimeline([], "0:00");
      let mutations = 0;
      const observer = new MutationObserver((records) => {
        mutations += records.length;
      });
      observer.observe(note(), {
        childList: true,
        characterData: true,
        subtree: true,
      });

      ui.renderTimeline([], "0:00"); // still empty — a redundant re-render

      observer.disconnect();
      expect(mutations).toBe(0);
      expect(note().textContent).toBe("Add a keyframe or two first.");
    });
  });
});
