// @vitest-environment jsdom
import { initialState } from "./state-initial";
import { Ui } from "./ui";
import {
  beginSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
} from "./solid-render-status";
import { EXPORT_SCALES } from "./state-model";
import { MORPH_DETAILS } from "../remix/morph-budget";
import {
  usePanelMarkup,
  exactInput,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui motion-clip rate slider", () => {
  it("reports the slider's rate through onMotionClipFpsInput", () => {
    const onMotionClipFpsInput = vi.fn();
    const ui = new Ui(document);
    ui.bind({ ...noopHandlers(), onMotionClipFpsInput });
    const slider = document.getElementById(
      "motionClipFpsSlider",
    ) as HTMLInputElement;

    slider.value = "12";
    slider.dispatchEvent(new Event("input"));

    // The label is main.ts's echo (setMotionClipFps), not the raw input's.
    expect(onMotionClipFpsInput).toHaveBeenCalledWith(12);
    expect(document.getElementById("motionClipFpsLabel")?.textContent).toBe(
      "30fps",
    );
  });

  it("setMotionClipFps syncs the readout and the exact-value companion", () => {
    const ui = new Ui(document);
    ui.setMotionClipFps(24);

    expect(document.getElementById("motionClipFpsLabel")?.textContent).toBe(
      "24fps",
    );
    expect(exactInput("motionClipFpsSlider").value).toBe("24");
    expect(
      (document.getElementById("motionClipFpsSlider") as HTMLInputElement)
        .value,
    ).toBe("24");
  });

  it("pairs the slider with an exact-value companion sharing its domain", () => {
    new Ui(document);
    const field = exactInput("motionClipFpsSlider");
    expect(field.min).toBe("1");
    expect(field.max).toBe("60");
    // PRECISION IS THE DOMAIN, not the number field's step attribute.
    expect(field.step).toBe("any");
    expect(field.getAttribute("aria-label")).toBe("Clip rate exact value");
  });
});

describe("Ui timeline export rate slider", () => {
  it("reports the slider's rate through onTimelineExportFpsInput", () => {
    const onTimelineExportFpsInput = vi.fn();
    const onMotionClipFpsInput = vi.fn();
    const ui = new Ui(document);
    ui.bind({
      ...noopHandlers(),
      onTimelineExportFpsInput,
      onMotionClipFpsInput,
    });
    const slider = document.getElementById(
      "timelineExportFpsSlider",
    ) as HTMLInputElement;

    slider.value = "15";
    slider.dispatchEvent(new Event("input"));

    expect(onTimelineExportFpsInput).toHaveBeenCalledWith(15);
    // Its own knob: the Capture section's motion-clip rate is untouched.
    expect(onMotionClipFpsInput).not.toHaveBeenCalled();
  });

  it("setTimelineExportFps syncs the readout and the exact-value companion", () => {
    const ui = new Ui(document);
    ui.setTimelineExportFps(60);

    expect(document.getElementById("timelineExportFpsLabel")?.textContent).toBe(
      "60fps",
    );
    expect(exactInput("timelineExportFpsSlider").value).toBe("60");
    expect(document.getElementById("motionClipFpsLabel")?.textContent).toBe(
      "30fps",
    );
  });

  it("shares the motion clip's domain and names its companion apart", () => {
    new Ui(document);
    const field = exactInput("timelineExportFpsSlider");
    expect(field.min).toBe("1");
    expect(field.max).toBe("60");
    expect(field.getAttribute("aria-label")).toBe(
      "Timeline clip rate exact value",
    );
  });
});

describe("Ui morph detail select", () => {
  // Guards against the dropdown and MORPH_DETAILS drifting apart — the
  // options must match exactly, in order (the fourDColor discipline).
  it("offers exactly MORPH_DETAILS, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#morphDetail option"),
    ).map((o) => o.value);
    expect(values).toEqual([...MORPH_DETAILS]);
  });

  it("applies a selection to state through the scalar-control table", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("morphDetail") as HTMLSelectElement;
    select.value = "full";
    select.dispatchEvent(new Event("change"));

    expect(current().morphDetail).toBe("full");
  });
});

describe("Ui export size select", () => {
  // Guards against the dropdown and EXPORT_SCALES drifting apart — the
  // options must match exactly, in order (the morphDetail discipline).
  it("offers exactly EXPORT_SCALES, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#exportScale option"),
    ).map((o) => o.value);
    expect(values).toEqual(EXPORT_SCALES.map(String));
  });

  it("applies a selection to state through the scalar-control table", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("exportScale") as HTMLSelectElement;
    select.value = "4";
    select.dispatchEvent(new Event("change"));

    expect(current().exportScale).toBe(4);
  });
});

describe("Ui record video button", () => {
  function recordVideoBtn(): HTMLButtonElement {
    return document.getElementById("recordVideoBtn") as HTMLButtonElement;
  }

  it("hides the record video button when capture is unsupported", () => {
    new Ui(document);
    expect(recordVideoBtn().classList.contains("hidden")).toBe(true);
  });

  it("swaps the record button between record and stop states", () => {
    const ui = new Ui(document);

    ui.setRecordingState("0:07");
    expect(recordVideoBtn().textContent).toBe("■ Stop 0:07");
    expect(recordVideoBtn().classList.contains("btn-red")).toBe(true);
    expect(recordVideoBtn().classList.contains("btn-ghost")).toBe(false);

    ui.setRecordingState(null);
    expect(recordVideoBtn().textContent).toBe("● Record video");
    expect(recordVideoBtn().classList.contains("btn-ghost")).toBe(true);
    expect(recordVideoBtn().classList.contains("btn-red")).toBe(false);
  });
});

describe("Ui record motion button", () => {
  it("is refused beside its reason under Glass, which has no automatic motion", () => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), renderMode: "glass" });

    expect(
      (document.getElementById("recordMotionBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(document.getElementById("recordMotionHint")?.textContent).toContain(
      "available in Flame, Solid and Surface",
    );
  });
});

describe("Ui timeline section", () => {
  const step = (id: string, thumbnail = "", morphMs = 4000, holdMs = 2000) => ({
    id,
    encoded: `v1=${id}`,
    thumbnail,
    morphMs,
    holdMs,
  });

  function addBtn(): HTMLButtonElement {
    return document.getElementById("timelineAddBtn") as HTMLButtonElement;
  }
  function playBtn(): HTMLButtonElement {
    return document.getElementById("timelinePlayBtn") as HTMLButtonElement;
  }
  function exportBtn(): HTMLButtonElement {
    return document.getElementById("timelineExportBtn") as HTMLButtonElement;
  }
  function exportTimelineBtn(): HTMLButtonElement {
    return document.getElementById("exportTimelineBtn") as HTMLButtonElement;
  }
  function status(): HTMLElement {
    return document.getElementById("timelineStatus") as HTMLElement;
  }
  function empty(): HTMLElement {
    return document.getElementById("timelineEmpty") as HTMLElement;
  }
  function rows(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>(".timeline-step"));
  }
  function timingInputs(row: HTMLElement): HTMLInputElement[] {
    return Array.from(
      row.querySelectorAll<HTMLInputElement>("input[type='number']"),
    );
  }

  it("renders one row per step, the first row's thumbnail, and the timing inputs in seconds", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline(
      [step("a", "data:image/jpeg;base64,aaa", 4000, 2000), step("b")],
      "0:06",
    );

    expect(rows()).toHaveLength(2);
    expect(rows()[0].querySelector("img")?.getAttribute("src")).toBe(
      "data:image/jpeg;base64,aaa",
    );
    const [morphInput, holdInput] = timingInputs(rows()[0]);
    expect(morphInput.value).toBe("4");
    expect(holdInput.value).toBe("2");
  });

  it("disables the first row's morph beside its reason: the first keyframe is a cut", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline([step("a"), step("b")], "0:08");

    const [firstMorph, firstHold] = timingInputs(rows()[0]);
    const [secondMorph, secondHold] = timingInputs(rows()[1]);

    expect(firstMorph.disabled).toBe(true);
    expect(firstMorph.title).toBe(
      "The first keyframe is a cut, so it has no morph",
    );
    expect(firstMorph.value).toBe("4");
    expect(firstHold.disabled).toBe(false);
    expect(secondMorph.disabled).toBe(false);
    expect(secondHold.disabled).toBe(false);
  });

  it("moves the cut with the order: a keyframe moved to the front loses its morph field, the old first gains one", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline([step("a"), step("b")], "0:08");
    ui.renderTimeline([step("b"), step("a")], "0:08");

    expect(timingInputs(rows()[0])[0].disabled).toBe(true);
    expect(timingInputs(rows()[1])[0].disabled).toBe(false);
    expect(timingInputs(rows()[1])[0].value).toBe("4");
  });

  it("shows the empty hint, hides the status line, and disables Play/Export for an empty timeline", () => {
    const ui = new Ui(document);
    ui.renderTimeline([], "0:00");

    expect(empty().classList.contains("hidden")).toBe(false);
    expect(status().classList.contains("hidden")).toBe(true);
    expect(playBtn().disabled).toBe(true);
    expect(exportBtn().disabled).toBe(true);
  });

  it("shows a keyframe count and the given duration label, with Play enabled", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");

    expect(empty().classList.contains("hidden")).toBe(true);
    expect(status().classList.contains("hidden")).toBe(false);
    expect(status().textContent).toBe("2 keyframes · 0:12");
    expect(playBtn().disabled).toBe(false);
  });

  function motionToggle(row: HTMLElement): HTMLButtonElement {
    return row.querySelector<HTMLButtonElement>(
      ".timeline-step-motion-toggle",
    )!;
  }

  it("offers the continuous-motion toggle on a Flame keyframe", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([{ ...step("a"), mode: "flame" as const }], "0:06");

    motionToggle(rows()[0]).click();

    expect(motionToggle(rows()[0]).disabled).toBe(false);
    expect(handlers.onTimelineStepMotion).toHaveBeenCalledWith("a", true);
  });

  it("offers the continuous-motion toggle on a Surface keyframe", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([{ ...step("a"), mode: "surface" as const }], "0:06");

    motionToggle(rows()[0]).click();

    expect(motionToggle(rows()[0]).disabled).toBe(false);
    expect(handlers.onTimelineStepMotion).toHaveBeenCalledWith("a", true);
  });

  it("names the Surface renderer in a Surface keyframe's motion toggle", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline([{ ...step("a"), mode: "surface" as const }], "0:06");

    expect(motionToggle(rows()[0]).title).toBe(
      "Keep orbiting through this keyframe, morphing in Surface",
    );
  });

  it("disables the continuous-motion toggle beside its reason on a keyframe outside Flame and Surface", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline([{ ...step("a"), mode: "solid" as const }], "0:06");

    const toggle = motionToggle(rows()[0]);

    expect(toggle.disabled).toBe(true);
    expect(toggle.title).toBe(
      "Continuous motion needs a Flame or Surface keyframe",
    );
  });

  it("marks a flagged row as in a motion block and shows its speed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTimeline(
      [{ ...step("a"), mode: "flame" as const, motionSpeed: 1.5 }],
      "0:06",
    );

    const [, , speedInput] = timingInputs(rows()[0]);

    expect(rows()[0].classList.contains("in-motion-block")).toBe(true);
    expect(motionToggle(rows()[0]).getAttribute("aria-pressed")).toBe("true");
    expect(speedInput.value).toBe("1.5");
  });

  it("commits an edited motion speed", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline(
      [{ ...step("a"), mode: "flame" as const, motionSpeed: 1 }],
      "0:06",
    );

    const [, , speedInput] = timingInputs(rows()[0]);
    speedInput.value = "2";
    speedInput.dispatchEvent(new Event("change"));

    expect(handlers.onTimelineStepMotion).toHaveBeenCalledWith("a", true, 2);
  });

  it("turns a flagged keyframe's motion off from its toggle", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline(
      [{ ...step("a"), mode: "flame" as const, motionSpeed: 1 }],
      "0:06",
    );

    motionToggle(rows()[0]).click();

    expect(handlers.onTimelineStepMotion).toHaveBeenCalledWith("a", false);
  });

  it("fires onTimelineAddKeyframe when the Add button is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    addBtn().click();
    expect(handlers.onTimelineAddKeyframe).toHaveBeenCalledOnce();
  });

  it("commits an edited morph seconds input as milliseconds", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a")], "0:06");

    const [morphInput] = timingInputs(rows()[0]);
    morphInput.value = "2.5";
    morphInput.dispatchEvent(new Event("change"));

    expect(handlers.onTimelineStepTiming).toHaveBeenCalledWith("a", {
      morphMs: 2500,
    });
  });

  it("commits an edited hold seconds input as milliseconds", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a")], "0:06");

    const [, holdInput] = timingInputs(rows()[0]);
    holdInput.value = "3";
    holdInput.dispatchEvent(new Event("change"));

    expect(handlers.onTimelineStepTiming).toHaveBeenCalledWith("a", {
      holdMs: 3000,
    });
  });

  it("restores the displayed value and fires nothing when a timing input commits empty", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a", "", 4000, 2000)], "0:06");

    const [morphInput] = timingInputs(rows()[0]);
    morphInput.value = "";
    morphInput.dispatchEvent(new Event("change"));

    expect(morphInput.value).toBe("4");
    expect(handlers.onTimelineStepTiming).not.toHaveBeenCalled();
  });

  it("disables the first row's ↑ and the last row's ↓, and fires onTimelineMoveStep(-1) from a middle row's ↑", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a"), step("b"), step("c")], "0:18");

    const [first, middle, last] = rows();
    expect(
      first.querySelector<HTMLButtonElement>(
        '[aria-label="Move keyframe 1 earlier"]',
      )?.disabled,
    ).toBe(true);
    expect(
      last.querySelector<HTMLButtonElement>(
        '[aria-label="Move keyframe 3 later"]',
      )?.disabled,
    ).toBe(true);

    middle
      .querySelector<HTMLButtonElement>(
        '[aria-label="Move keyframe 2 earlier"]',
      )
      ?.click();
    expect(handlers.onTimelineMoveStep).toHaveBeenCalledWith("b", -1);
  });

  it("fires onTimelineRemoveStep when a row's ✕ is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a")], "0:06");

    rows()[0]
      .querySelector<HTMLButtonElement>(".timeline-step-delete")
      ?.click();
    expect(handlers.onTimelineRemoveStep).toHaveBeenCalledWith("a");
  });

  function loadButton(row: HTMLElement): HTMLButtonElement | null {
    return row.querySelector<HTMLButtonElement>(".timeline-step-load");
  }
  function replaceButton(row: HTMLElement): HTMLButtonElement | null {
    return row.querySelector<HTMLButtonElement>(".timeline-step-replace-btn");
  }

  it("fires onTimelineLoadStep with the row's id when its picture is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline(
      [
        step("a", "data:image/jpeg;base64,aaa"),
        step("b", "data:image/jpeg;base64,bbb"),
      ],
      "0:12",
    );

    document
      .querySelector<HTMLButtonElement>(
        '[aria-label="Load keyframe 2 into the editor"]',
      )
      ?.click();

    expect(handlers.onTimelineLoadStep).toHaveBeenCalledWith("b");
  });

  it("loads from the ◆ placeholder of a keyframe without a picture", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a", "")], "0:06");

    rows()[0].querySelector<HTMLElement>(".timeline-step-noimg")?.click();

    expect(handlers.onTimelineLoadStep).toHaveBeenCalledWith("a");
  });

  it("offers Replace on no row while no keyframe is loaded", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");

    expect(rows().map((row) => replaceButton(row))).toEqual([null, null]);
    expect(rows().some((row) => row.classList.contains("loaded"))).toBe(false);
    expect(
      rows().some((row) => loadButton(row)?.hasAttribute("aria-current")),
    ).toBe(false);
  });

  it("marks only the loaded keyframe's row and offers Replace there", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");

    ui.setTimelineLoaded("b");

    const [first, second] = rows();
    expect(first.classList.contains("loaded")).toBe(false);
    expect(replaceButton(first)).toBeNull();
    expect(second.classList.contains("loaded")).toBe(true);
    expect(loadButton(second)?.getAttribute("aria-current")).toBe("true");
    expect(replaceButton(second)?.getAttribute("aria-label")).toBe(
      "Replace keyframe 2 with the current scene",
    );
  });

  it("describes Replace by its visible hint", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a")], "0:06");

    ui.setTimelineLoaded("a");

    const hintId = replaceButton(rows()[0])?.getAttribute("aria-describedby");
    expect(document.getElementById(hintId ?? "")?.textContent).toBe(
      "Keeps this keyframe's place, timings and motion.",
    );
  });

  it("fires onTimelineReplaceStep with the loaded row's id", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLoaded("b");

    replaceButton(rows()[1])?.click();

    expect(handlers.onTimelineReplaceStep).toHaveBeenCalledWith("b");
  });

  it("keeps keyboard focus on Replace when the replace rebuilds the rows", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    handlers.onTimelineReplaceStep = vi.fn(() =>
      ui.renderTimeline([step("a"), step("b")], "0:12"),
    );
    ui.bind(handlers);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLoaded("b");
    const old = replaceButton(rows()[1])!;
    old.focus();

    old.click();

    expect(old.isConnected).toBe(false);
    expect(document.activeElement).toBe(replaceButton(rows()[1]));
  });

  it("keeps the mark across a rebuild, following the keyframe to its new place", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLoaded("b");

    ui.renderTimeline([step("b"), step("a")], "0:12");

    expect(rows()[0].classList.contains("loaded")).toBe(true);
    expect(replaceButton(rows()[0])?.getAttribute("aria-label")).toBe(
      "Replace keyframe 1 with the current scene",
    );
    expect(replaceButton(rows()[1])).toBeNull();
  });

  it("moves the mark to the next keyframe loaded, and null clears it", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLoaded("a");

    ui.setTimelineLoaded("b");
    expect(replaceButton(rows()[0])).toBeNull();
    expect(loadButton(rows()[0])?.hasAttribute("aria-current")).toBe(false);
    expect(replaceButton(rows()[1])).not.toBeNull();

    ui.setTimelineLoaded(null);
    expect(rows().some((row) => row.classList.contains("loaded"))).toBe(false);
    expect(replaceButton(rows()[1])).toBeNull();
  });

  it("offers Replace on no row once the loaded keyframe is removed", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLoaded("a");

    ui.renderTimeline([step("b")], "0:06");

    expect(replaceButton(rows()[0])).toBeNull();
    expect(rows()[0].classList.contains("loaded")).toBe(false);
  });

  it("puts the Replace line ahead of the row's leg verdict", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLegVerdicts(
      new Map([["b", { tone: "ok" as const, text: "Morphs in Surface." }]]),
    );

    ui.setTimelineLoaded("b");

    const lines = Array.from(rows()[1].children).map((el) => el.className);
    expect(lines.indexOf("timeline-step-replace")).toBeLessThan(
      lines.findIndex((name) => name.includes("timeline-step-verdict")),
    );
  });

  it("swaps the Play button to Stop and disables Export while active, then restores both", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a")], "0:06");

    ui.setTimelineActive(true);
    expect(playBtn().textContent).toBe("■ Stop");
    expect(exportBtn().disabled).toBe(true);

    ui.setTimelineActive(false);
    expect(playBtn().textContent).toBe("▶ Play timeline");
    expect(exportBtn().disabled).toBe(false);
  });

  it("disables Play and Export with the reduced-motion title even with steps rendered", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a")], "0:06");

    ui.setTimelineAvailable(false);

    expect(playBtn().disabled).toBe(true);
    expect(playBtn().title).toBe(
      "Unavailable: your system asks for reduced motion",
    );
    expect(exportBtn().disabled).toBe(true);
    expect(exportBtn().title).toBe(
      "Unavailable: your system asks for reduced motion",
    );
  });

  it("renders the ◆ placeholder instead of an img when a keyframe's thumbnail is blank", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a", "")], "0:06");

    expect(rows()[0].querySelector("img")).toBeNull();
    expect(rows()[0].querySelector(".timeline-step-noimg")?.textContent).toBe(
      "◆",
    );
  });

  it("wears a mode glyph for a flame/solid keyframe", () => {
    const ui = new Ui(document);
    ui.renderTimeline(
      [
        { ...step("a"), mode: "flame" as const },
        { ...step("b"), mode: "solid" as const },
      ],
      "0:12",
    );

    expect(rows()[0].querySelector(".timeline-step-mode")?.textContent).toBe(
      "✺",
    );
    expect(rows()[1].querySelector(".timeline-step-mode")?.textContent).toBe(
      "◆ Solid · resolution and convergence unavailable",
    );
  });

  it("discloses sampled Solid status on a timeline row and its accessible name", () => {
    const ui = new Ui(document);
    const solidStatus = progressSampledSolidStatus(
      resolveSampledSolidResolution(beginSampledSolidStatus(160, 10), 160),
      6,
      10,
    );
    ui.renderTimeline(
      [{ ...step("solid"), mode: "solid" as const, solidStatus }],
      "0:06+",
    );
    const mode = rows()[0].querySelector(".timeline-step-mode");
    expect(mode?.classList.contains("sampled-solid")).toBe(true);
    expect(mode?.textContent).toContain(
      "Solid · 160³ voxels · incomplete at 60%",
    );
    expect(mode?.getAttribute("aria-label")).toContain(
      "Solid · 160³ voxels · incomplete at 60%",
    );
  });

  it("renders no mode glyph for a plain (points) keyframe", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a")], "0:06");

    expect(rows()[0].querySelector(".timeline-step-mode")).toBeNull();
  });

  it("fires onExportTimeline when ⬇ Back up timeline is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTimeline([step("a")], "0:06");

    exportTimelineBtn().click();

    expect(handlers.onExportTimeline).toHaveBeenCalledOnce();
  });

  it("disables ⬇ Back up timeline only while the timeline is empty", () => {
    const ui = new Ui(document);
    const authoredTitle = exportTimelineBtn().title;

    ui.renderTimeline([], "0:00");
    expect(exportTimelineBtn().disabled).toBe(true);
    expect(exportTimelineBtn().title).toBe(
      "Add a keyframe first — there's nothing to back up yet",
    );

    ui.renderTimeline([step("a")], "0:06");
    expect(exportTimelineBtn().disabled).toBe(false);
    expect(exportTimelineBtn().title).toBe(authoredTitle);
  });

  it("keeps ⬇ Back up timeline enabled during playback and under reduced motion — a data read, not motion", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a")], "0:06");

    ui.setTimelineActive(true);
    ui.setTimelineAvailable(false);

    expect(exportTimelineBtn().disabled).toBe(false);
  });

  function verdictLine(row: HTMLElement): HTMLElement | null {
    return row.querySelector<HTMLElement>(".timeline-step-verdict");
  }

  it("shows a leg's verdict on its arriving row only", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");

    ui.setTimelineLegVerdicts(
      new Map([["b", { tone: "ok" as const, text: "Morphs in Surface." }]]),
    );

    expect(verdictLine(rows()[0])).toBeNull();
    expect(verdictLine(rows()[1])?.textContent).toBe("Morphs in Surface.");
    expect(verdictLine(rows()[1])?.classList.contains("flame-note-info")).toBe(
      true,
    );
  });

  it("marks a verdict that leaves Surface as a warning", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");

    ui.setTimelineLegVerdicts(
      new Map([
        ["b", { tone: "warn" as const, text: "Plays as Points: the floor." }],
      ]),
    );

    expect(verdictLine(rows()[1])?.classList.contains("flame-note")).toBe(true);
    expect(verdictLine(rows()[1])?.classList.contains("flame-note-info")).toBe(
      false,
    );
  });

  it("keeps a row's verdict when the rows are rebuilt", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLegVerdicts(
      new Map([["b", { tone: "ok" as const, text: "Morphs in Surface." }]]),
    );

    ui.renderTimeline([step("a"), step("b")], "0:14");

    expect(verdictLine(rows()[1])?.textContent).toBe("Morphs in Surface.");
  });

  it("takes a row's verdict away when it has none", () => {
    const ui = new Ui(document);
    ui.renderTimeline([step("a"), step("b")], "0:12");
    ui.setTimelineLegVerdicts(
      new Map([["b", { tone: "ok" as const, text: "Morphs in Surface." }]]),
    );

    ui.setTimelineLegVerdicts(new Map());

    expect(verdictLine(rows()[1])).toBeNull();
  });

  it("shows the next leg's live verdict under Add keyframe, and clears it", () => {
    const ui = new Ui(document);
    const line = document.getElementById("timelineNextLeg")!;

    ui.setTimelineNextLegVerdict({
      tone: "warn",
      text: "Next leg plays as Points: the floor.",
    });
    const shown = [line.textContent, line.classList.contains("flame-note")];
    ui.setTimelineNextLegVerdict(null);

    expect(shown).toEqual(["Next leg plays as Points: the floor.", true]);
    expect(line.textContent).toBe("");
    expect(line.classList.contains("flame-note-info")).toBe(true);
  });
});

describe("Ui export progress modal", () => {
  function exportModal(): HTMLElement {
    return document.getElementById("exportModal") as HTMLElement;
  }
  function exportTitle(): HTMLElement {
    return document.getElementById("exportTitle") as HTMLElement;
  }
  function exportDetail(): HTMLElement {
    return document.getElementById("exportDetail") as HTMLElement;
  }
  function exportProgress(): HTMLElement {
    return document.getElementById("exportProgress") as HTMLElement;
  }
  function exportCancelBtn(): HTMLButtonElement {
    return document.getElementById("exportCancelBtn") as HTMLButtonElement;
  }
  /** The early-save second action, or null when it is not on offer — it is
   * DETACHED rather than hidden, so absence is the document's answer. */
  function exportDeliverBtn(): HTMLButtonElement | null {
    return document.getElementById(
      "exportDeliverBtn",
    ) as HTMLButtonElement | null;
  }
  function exportBackdrop(): HTMLElement {
    const backdrop = exportModal().querySelector(".gallery-backdrop");
    if (!(backdrop instanceof HTMLElement)) {
      throw new Error("No backdrop under #exportModal");
    }
    return backdrop;
  }
  function savePngBtn(): HTMLButtonElement {
    return document.getElementById("savePngBtn") as HTMLButtonElement;
  }
  function pressEscape(): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  }

  it("is hidden in the shipped markup", () => {
    new Ui(document);
    expect(exportModal().classList.contains("hidden")).toBe(true);
  });

  it("showExportProgress un-hides it and writes title + detail", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "1920×1080 · 4×",
      cancellable: true,
    });

    expect(exportModal().classList.contains("hidden")).toBe(false);
    expect(exportTitle().textContent).toBe("Saving PNG");
    expect(exportDetail().textContent).toBe("1920×1080 · 4×");
  });

  it("shows the Cancel button when cancellable, hides it when not", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    expect(exportCancelBtn().classList.contains("hidden")).toBe(false);

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
    });
    expect(exportCancelBtn().classList.contains("hidden")).toBe(true);
  });

  it('setExportProgress writes "43% · 12s" and sets --progress to 43%', () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.setExportProgress({ pct: 43, note: "12s" });

    expect(exportProgress().textContent).toBe("43% · 12s");
    expect(exportProgress().style.getPropertyValue("--progress")).toBe("43%");
  });

  it("pct: null shows the note alone, sets --progress to 0%, and adds the busy pulse", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.setExportProgress({ pct: null, note: "estimating…" });

    expect(exportProgress().textContent).toBe("estimating…");
    expect(exportProgress().style.getPropertyValue("--progress")).toBe("0%");
    expect(
      exportProgress().classList.contains("flame-progress-estimating"),
    ).toBe(true);
  });

  it("a non-null pct after a null one removes the busy pulse", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.setExportProgress({ pct: null, note: "estimating…" });

    ui.setExportProgress({ pct: 10, note: "3s" });

    expect(
      exportProgress().classList.contains("flame-progress-estimating"),
    ).toBe(false);
  });

  it("Cancel click fires onExportCancel exactly once", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    exportCancelBtn().click();

    expect(handlers.onExportCancel).toHaveBeenCalledTimes(1);
  });

  it("fires onExportCancel on Escape while open", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    pressEscape();

    expect(handlers.onExportCancel).toHaveBeenCalledTimes(1);
  });

  it("does not fire onExportCancel on Escape when the run is not cancellable", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: false,
    });

    pressEscape();

    expect(handlers.onExportCancel).not.toHaveBeenCalled();
  });

  it("takes the second action out of the document at construction", () => {
    // The shipped markup declares it; a Ui that has never shown a modal must
    // still not have it in the page.
    new Ui(document);

    expect(exportDeliverBtn()).toBeNull();
  });

  it("leaves the second action out of the document for a run that did not offer one", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    expect(exportDeliverBtn()).toBeNull();
  });

  it("puts the second action into the dialog, before Cancel, with the caller's own label", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    const btn = exportDeliverBtn();
    expect(btn?.textContent).toBe("Save now (rough)");
    expect(btn?.nextElementSibling).toBe(exportCancelBtn());
  });

  it("takes the second action back out on the next run that does not offer it", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    expect(exportDeliverBtn()).toBeNull();
  });

  it("takes the second action out again when the modal hides, not just on the next run", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    ui.hideExportProgress();

    // Between runs nothing is offering it, so nothing may be able to find it.
    expect(exportDeliverBtn()).toBeNull();
  });

  it("re-offers the second action on a later run after one that did not", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    expect(exportDeliverBtn()?.nextElementSibling).toBe(exportCancelBtn());
  });

  it("second-action click fires onExportDeliverEarly, not onExportCancel", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    exportDeliverBtn()?.click();

    expect(handlers.onExportDeliverEarly).toHaveBeenCalledTimes(1);
    expect(handlers.onExportCancel).not.toHaveBeenCalled();
  });

  it("Escape stays cancel-only while the second action is on offer", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    pressEscape();

    // An accidental Escape must not commit a deliberately coarser PNG.
    expect(handlers.onExportCancel).toHaveBeenCalledTimes(1);
    expect(handlers.onExportDeliverEarly).not.toHaveBeenCalled();
  });

  it("opens with Cancel focused even when the second action is offered", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    expect(document.activeElement).toBe(exportCancelBtn());
  });

  it("Tab reaches the second action instead of pinning to Cancel", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
      deliverEarly: { label: "Save now (rough)" },
    });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));

    expect(document.activeElement).toBe(exportDeliverBtn());
  });

  it("Tab still pins to Cancel when no second action is offered", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));

    expect(document.activeElement).toBe(exportCancelBtn());
  });

  it("clicking the backdrop does not close the modal", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    exportBackdrop().click();

    expect(exportModal().classList.contains("hidden")).toBe(false);
    expect(handlers.onExportCancel).not.toHaveBeenCalled();
  });

  it("hideExportProgress hides it, clears textContent, and resets --progress to 0%", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.setExportProgress({ pct: 77, note: "1s" });

    ui.hideExportProgress();

    expect(exportModal().classList.contains("hidden")).toBe(true);
    expect(exportProgress().textContent).toBe("");
    expect(exportProgress().style.getPropertyValue("--progress")).toBe("0%");
  });

  it("does not fire onExportCancel on Escape after hide, and does not throw before the modal was ever opened", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    expect(() => pressEscape()).not.toThrow();

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.hideExportProgress();
    pressEscape();

    expect(handlers.onExportCancel).not.toHaveBeenCalled();
  });

  it("rebinds Escape on a reopen after a close", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.hideExportProgress();

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    pressEscape();

    expect(handlers.onExportCancel).toHaveBeenCalledTimes(1);
  });

  it("showExportProgress resets a stale readout from a previous run to 0%", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });
    ui.setExportProgress({ pct: 91, note: "almost done" });

    ui.showExportProgress({
      title: "Saving PNG",
      detail: "",
      cancellable: true,
    });

    expect(exportProgress().textContent).toBe("0%");
    expect(exportProgress().style.getPropertyValue("--progress")).toBe("0%");
  });

  it("setSavePngBusy(true) disables Save PNG with a title; false restores it", () => {
    const ui = new Ui(document);
    const originalTitle = savePngBtn().title;

    ui.setSavePngBusy(true);
    expect(savePngBtn().disabled).toBe(true);
    expect(savePngBtn().title).not.toBe(originalTitle);
    expect(savePngBtn().title.length).toBeGreaterThan(0);

    ui.setSavePngBusy(false);
    expect(savePngBtn().disabled).toBe(false);
    expect(savePngBtn().title).toBe(originalTitle);
  });
});

describe("Ui clip-export status card", () => {
  const card = (): HTMLElement =>
    document.getElementById("clipExportStatus") as HTMLElement;
  const text = (): string =>
    document.getElementById("clipExportText")?.textContent ?? "";
  const stopBtn = (): HTMLButtonElement =>
    document.getElementById("clipExportStopBtn") as HTMLButtonElement;
  const dismissBtn = (): HTMLButtonElement =>
    document.getElementById("clipExportDismissBtn") as HTMLButtonElement;

  it("starts hidden", () => {
    new Ui(document);
    expect(card().classList.contains("hidden")).toBe(true);
  });

  it("shows a running export's frame count, percentage and bar", () => {
    const ui = new Ui(document);
    ui.setClipExportStatus({ phase: "running", done: 30, total: 120 });
    expect(card().classList.contains("hidden")).toBe(false);
    expect(text()).toBe("Exporting clip — frame 30 of 120 (25%)");
    expect(
      document
        .getElementById("clipExportBar")
        ?.style.getPropertyValue("--progress"),
    ).toBe("25%");
  });

  it("says how much longer a running export takes", () => {
    const ui = new Ui(document);
    ui.setClipExportStatus({
      phase: "running",
      done: 30,
      total: 120,
      leftMs: 170_000,
    });
    expect(text()).toBe(
      "Exporting clip — frame 30 of 120 (25%) · about 3 min left",
    );
  });

  it("offers Stop while running and Dismiss only once finished", () => {
    const ui = new Ui(document);
    ui.setClipExportStatus({ phase: "running", done: 1, total: 10 });
    expect([stopBtn().hidden, dismissBtn().hidden]).toEqual([false, true]);
    ui.setClipExportStatus({
      phase: "saved",
      partial: false,
      frames: 10,
      fileName: "fractal-1.mp4",
    });
    expect([stopBtn().hidden, dismissBtn().hidden]).toEqual([true, false]);
  });

  it("stays up after the run, naming the saved file", () => {
    const ui = new Ui(document);
    ui.setClipExportStatus({
      phase: "saved",
      partial: true,
      frames: 42,
      fileName: "fractal-1.mp4",
    });
    expect(card().classList.contains("hidden")).toBe(false);
    expect(text()).toBe("Partial clip saved — 42 frames · fractal-1.mp4");
  });

  it("says why when the export failed", () => {
    const ui = new Ui(document);
    ui.setClipExportStatus({ phase: "failed", message: "encoder closed" });
    expect(text()).toBe("Export failed — encoder closed");
  });

  it("Stop routes to onClipExportStop", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setClipExportStatus({ phase: "running", done: 1, total: 10 });
    stopBtn().click();
    expect(handlers.onClipExportStop).toHaveBeenCalledTimes(1);
  });

  it("Dismiss hides the finished card without calling the app", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setClipExportStatus({ phase: "failed", message: "x" });
    dismissBtn().click();
    expect(card().classList.contains("hidden")).toBe(true);
    expect(handlers.onClipExportStop).not.toHaveBeenCalled();
  });
});

describe("Ui clip notes", () => {
  const note = (id: string): HTMLElement => document.getElementById(id)!;

  it("says beside each button how long its clip will take", () => {
    const ui = new Ui(document);

    ui.setClipNotes("the camera's clip", "the timeline's clip");

    const motion = note("recordMotionNote");
    const timeline = note("timelineExportNote");
    expect(motion.textContent).toBe("the camera's clip");
    expect(timeline.textContent).toBe("the timeline's clip");
    expect(motion.classList.contains("hidden")).toBe(false);
    expect(timeline.classList.contains("hidden")).toBe(false);
  });

  it("hides a note with nothing to say", () => {
    const ui = new Ui(document);
    ui.setClipNotes("the camera's clip", null);

    ui.setClipNotes(null, null);

    expect(note("recordMotionNote").classList.contains("hidden")).toBe(true);
    expect(note("timelineExportNote").classList.contains("hidden")).toBe(true);
  });
});

describe("Ui replay caption", () => {
  function replayCaption(): HTMLElement {
    return document.getElementById("replayCaption") as HTMLElement;
  }

  it("sets the pill's text and reveals it", () => {
    const ui = new Ui(document);
    ui.setReplayCaption("Point 1 of 500");
    expect(replayCaption().textContent).toBe("Point 1 of 500");
    expect(replayCaption().classList.contains("hidden")).toBe(false);
  });

  it("hides the pill when passed null", () => {
    const ui = new Ui(document);
    ui.setReplayCaption("Point 1 of 500");
    ui.setReplayCaption(null);
    expect(replayCaption().classList.contains("hidden")).toBe(true);
  });
});
