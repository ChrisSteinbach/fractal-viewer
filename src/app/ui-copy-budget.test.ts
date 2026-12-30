// @vitest-environment jsdom
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import { initialState } from "./state-initial";
import { setSchedule } from "./state-composition";
import {
  setChainTwist,
  setShapeTrap,
  setSphereInversion,
  setSphairahedron,
} from "./state-subjects";
import { defaultSphairahedronBlock } from "./sphairahedron-controls";
import type { AppState } from "./state-model";
import { defaultTransforms } from "../examples/presets-flakes";
import {
  fernSpongeIsolated,
  gearworks,
} from "../examples/presets-compositions";
import {
  foldChain,
  hybridChainCube,
  mandelboxClassic,
} from "../examples/presets-escape";
import { mandelboxKifs, swirlPentatopeLens } from "../examples/presets-surface";
import { GEAR_SHAPE } from "../shape/shapes";
import { resolveTiling } from "../shape/tiling";
import type { Transform } from "../shape/types";
import { surfaceEligibilityOf } from "./surface-eligibility";
import { presetMorphHintCopy } from "./preset-morph-marks";
import { surfaceLegForecastCopy } from "./surface-leg-verdict";
import type { SurfaceLegForecast } from "./surface-leg-verdict";
import indexHtml from "./index.html?raw";

/**
 * The panel copy budget (docs/panel-ia.md's Copy budget and contrast
 * section): visible operational copy is one short sentence, and a help
 * disclosure's whole body stays under its own cap. The sweep measures
 * LENGTH, not vocabulary — the
 * owner's complaint is prose filling the control space, and a banned-words
 * list would punish the wrong edits.
 *
 * The budget covers text the panel can actually show: `.hidden` elements and
 * their subtrees are skipped, and every closed section is opened first so a
 * hint is judged whether or not its section happens to ship open. Generated
 * rows (transform editor, shape part editor, finish/pattern notes) are walked
 * through representative document states, flat and 4D, because that is where
 * the last cleanup's regressions landed.
 *
 * An exception belongs in HINT_ALLOWLIST with a reason, so raising the budget
 * for one string shows up in review as a deliberate act rather than a silent
 * loosening of the rule.
 *
 * The class picks the budget: a `.flame-hint` timing line is one short
 * operational sentence, while a `.flame-note` warning or `.flame-note-info`
 * refusal may run a few words longer because it also names the condition and
 * the action that resolves it.
 */
const HINT_WORD_BUDGET = 16;
const NOTE_WORD_BUDGET = 24;
const DISCLOSURE_WORD_BUDGET = 60;

const HINT_ALLOWLIST: Record<string, { budget: number; reason: string }> = {};

const parsed = new DOMParser().parseFromString(indexHtml, "text/html");

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function resetPanelDom(): void {
  document.body.replaceChildren();
  for (const node of Array.from(parsed.body.children)) {
    if (node.tagName === "SCRIPT") continue;
    document.body.appendChild(document.importNode(node, true));
  }
}

function noopHandlers(): UiHandlers {
  return new Proxy({} as UiHandlers, { get: () => vi.fn() });
}

function wordCount(text: string): number {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  // Punctuation standing alone (an em dash in the panel's prose) is not a
  // word; counting it would penalize punctuation, not verbosity.
  return words.filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** The first transform carries a `w` block, which is what makes a system
 * non-flat (`affine4.ts`'s isFlatTransform) and routes the panel to its 4D
 * rows. */
function nonFlat(transforms: Transform[] = defaultTransforms()): Transform[] {
  const [first, ...rest] = transforms;
  return [{ ...first, w: { position: 0.5 } }, ...rest];
}

function stateWith(overrides: Partial<AppState> = {}): AppState {
  return { ...initialState(true), selectedTransform: 0, ...overrides };
}

interface WalkCase {
  label: string;
  state: AppState;
  setup?: (ui: Ui) => void;
}

/** The Timeline's leg verdict lines at their longest wording
 * (`surface-leg-verdict.ts`): two flagged Surface rows and the live line. */
function timelineLegVerdicts(ui: Ui): void {
  const step = (id: string) => ({
    id,
    encoded: `v1=${id}`,
    thumbnail: "",
    morphMs: 4000,
    holdMs: 2000,
    mode: "surface" as const,
    motionSpeed: 1,
  });
  const longest: SurfaceLegForecast = {
    outcome: "dips",
    refusal: {
      code: "flat",
      flat: [
        { map: 10, part: "post", t: 0.5 },
        { map: 11, part: "post", t: 0.5 },
        { map: "final", part: "post", t: 0.5 },
      ],
      reason: "",
    },
  };
  ui.renderTimeline([step("a"), step("b")], "0:12");
  ui.setTimelineLegVerdicts(
    new Map([["b", surfaceLegForecastCopy(longest, "row")]]),
  );
  ui.setTimelineNextLegVerdict(surfaceLegForecastCopy(longest, "next"));
}

/** A keyframe loaded into the editor: its row's Replace line and hint,
 * beside a leg verdict on the same row. */
function timelineLoadedKeyframe(ui: Ui): void {
  timelineLegVerdicts(ui);
  ui.setTimelineLoaded("b");
}

function walkCases(): WalkCase[] {
  const modes = ["points", "flame", "solid", "surface"] as const;
  const base: WalkCase[] = modes.flatMap((renderMode) => [
    {
      label: `${renderMode} flat`,
      state: stateWith({ renderMode }),
      setup:
        renderMode === "surface"
          ? (ui: Ui) => ui.setSurfaceSessionKind("ifs")
          : undefined,
    },
    {
      label: `${renderMode} 4D`,
      state: stateWith({ renderMode, transforms: nonFlat() }),
      setup:
        renderMode === "surface"
          ? (ui: Ui) => ui.setSurfaceSessionKind("ifs")
          : undefined,
    },
  ]);
  const rich: WalkCase[] = [
    {
      label: "folds (points)",
      state: stateWith({ transforms: mandelboxKifs() }),
    },
    {
      label: "folds (surface)",
      state: stateWith({ renderMode: "surface", transforms: mandelboxKifs() }),
      setup: (ui) => ui.setSurfaceSessionKind("ifs"),
    },
    {
      label: "swirl final lens",
      state: stateWith({
        selectedTransform: "final",
        transforms: foldChain(),
        finalTransform: swirlPentatopeLens(),
      }),
    },
    { label: "emitter shapes", state: stateWith({ transforms: gearworks() }) },
    {
      label: "xaos blocks",
      state: stateWith({ transforms: fernSpongeIsolated() }),
    },
    {
      label: "hybrid schedule",
      state: setSchedule(stateWith({ transforms: hybridChainCube() }), {
        transforms: hybridChainCube(),
        depth: 1,
      }),
    },
    { label: "finite tiling", state: stateWith({ tiling: { group: "b3" } }) },
    {
      label: "timeline leg verdicts",
      state: stateWith({ renderMode: "surface" }),
      setup: timelineLegVerdicts,
    },
    {
      label: "timeline loaded keyframe",
      state: stateWith({ renderMode: "surface" }),
      setup: timelineLoadedKeyframe,
    },
    {
      // The preset menu's hint at its longest wording, a three-digit count.
      label: "preset morph marks",
      state: stateWith(),
      setup: (ui) =>
        ui.setPresetMorphMarks(
          new Map([["menger", true]]),
          presetMorphHintCopy(104),
        ),
    },
    {
      label: "lattice tiling",
      state: stateWith({ tiling: { kind: "lattice", cellScale: 1.6 } }),
    },
    {
      label: "sphere inversion",
      state: setSphereInversion(stateWith(), {
        arrangement: "oct6",
        radiusFraction: 0.99,
        seed: { kind: "ball", size: 0.28 },
        depth: 8,
      }),
    },
    {
      label: "Glass",
      state: stateWith({ renderMode: "glass", glass: { look: "colored" } }),
    },
    {
      label: "Glass Clear, ramp colors dormant",
      state: stateWith({
        renderMode: "glass",
        glass: { colorSource: "height" },
      }),
    },
    {
      label: "Glass formula Clear",
      state: stateWith({ renderMode: "glass", transforms: mandelboxClassic() }),
    },
    {
      label: "Glass formula with a chain twist",
      state: setChainTwist(
        stateWith({ renderMode: "glass", transforms: mandelboxClassic() }),
        { rotation: [0.4, 0, 0] },
      ),
    },
    {
      label: "Glass formula Clear, its shape trap unseen",
      state: setShapeTrap(
        stateWith({ renderMode: "glass", transforms: mandelboxClassic() }),
        { shape: GEAR_SHAPE },
      ),
    },
    {
      label: "Glass formula Colored, its shape trap unseen",
      state: setShapeTrap(
        stateWith({
          renderMode: "glass",
          transforms: mandelboxClassic(),
          glass: { look: "colored" },
        }),
        { shape: GEAR_SHAPE },
      ),
    },
    {
      label: "Glass exact sphere inversion",
      state: setSphereInversion(
        stateWith({ renderMode: "glass", glass: { look: "colored" } }),
        {
          arrangement: "oct6",
          radiusFraction: 0.99,
          seed: { kind: "ball", size: 0.28 },
          depth: 3,
        },
      ),
    },
    {
      label: "shape trap (surface escape)",
      state: setShapeTrap(stateWith({ renderMode: "surface" }), {
        shape: GEAR_SHAPE,
      }),
      setup: (ui) => ui.setSurfaceSessionKind("escape"),
    },
    {
      label: "surface escape non-head finish",
      state: stateWith({
        renderMode: "surface",
        selectedTransform: 1,
        transforms: hybridChainCube(),
      }),
      setup: (ui) => ui.setSurfaceSessionKind("escape"),
    },
    { label: "balloon on", state: stateWith({ balloonEcho: true }) },
    {
      label: "4D balloon fog",
      state: stateWith({ transforms: nonFlat(), balloonEcho: true }),
    },
    {
      label: "sphere inversion with kaleidoscope",
      state: setSphereInversion(
        stateWith({ symmetry: { order: 4, plane: "xy" } }),
        {
          arrangement: "oct6",
          radiusFraction: 0.99,
          seed: { kind: "ball", size: 0.28 },
          depth: 8,
        },
      ),
    },
    {
      label: "sphairahedron (finite cube, the enable gesture's block)",
      state: setSphairahedron(stateWith(), defaultSphairahedronBlock()),
    },
    {
      label: "sphairahedron (surface, infinite prism)",
      state: setSphairahedron(stateWith({ renderMode: "surface" }), {
        family: "prism2",
        z2: 1.5,
      }),
      setup: (ui) => ui.setSurfaceSessionKind("sphairahedron"),
    },
    {
      label: "solid tiling worker-baked",
      state: stateWith({
        renderMode: "solid",
        transforms: nonFlat(),
        tiling: { group: "a4" },
      }),
      setup: (ui) =>
        ui.setSolidTilingStatus({
          status: "active",
          application: "worker-baked",
          resolved: resolveTiling({ group: "a4" })!,
          originVisibleRadius: 1,
          note: null,
        }),
    },
  ];
  return [...base, ...rich];
}

function isHiddenInPanel(el: Element, panel: Element): boolean {
  let node: Element | null = el;
  while (node && node !== panel.parentElement) {
    if (node instanceof HTMLElement) {
      if (node.classList.contains("hidden")) return true;
      if (node.hidden) return true;
      if (node.style.display === "none") return true;
    }
    node = node.parentElement;
  }
  return false;
}

function openEveryDisclosure(panel: Element): void {
  for (const details of panel.querySelectorAll("details")) {
    details.open = true;
  }
}

/** Mint the transform editor for the selected map (or the final lens):
 * `updateLabels` alone does not — main.ts calls this once per selection, and
 * the Color/Finish/Pattern hints and the 4D Scale note only exist inside it. */
function renderEditor(ui: Ui, state: AppState): void {
  const selected = state.selectedTransform;
  if (typeof selected === "number") {
    ui.renderTransformEditor(
      state.transforms[selected] ?? null,
      selected,
      state.transforms.length,
    );
  } else if (selected === "final" && state.finalTransform) {
    ui.renderTransformEditor(
      state.finalTransform,
      "final",
      state.transforms.length,
    );
  }
}

function renderPanel(entry: WalkCase): void {
  const ui = new Ui(document);
  ui.bind(noopHandlers());
  entry.setup?.(ui);
  ui.updateLabels(entry.state);
  // main.ts's refresh order, minus the parts that need a live renderer: the
  // Surface gate verdict, the transform list, then the selected editor.
  const eligibility = surfaceEligibilityOf(entry.state, {
    computeAvailable: true,
  });
  ui.setSurfaceEligibility(
    eligibility.status,
    eligibility.note,
    eligibility.kind,
  );
  ui.renderTransformList(
    entry.state.transforms,
    entry.state.selectedTransform ?? null,
    entry.state.finalTransform ?? null,
  );
  renderEditor(ui, entry.state);
}

function hintViolations(
  panel: Element,
  allowlist: Record<string, { budget: number; reason: string }>,
): string[] {
  const violations: string[] = [];
  const hints = panel.querySelectorAll<HTMLElement>(
    ".flame-hint, .flame-note, .flame-note-info",
  );
  for (const el of hints) {
    if (isHiddenInPanel(el, panel)) continue;
    if (el.closest(".panel-explainer")) continue;
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const id = el.id || `(no id) "${text.slice(0, 40)}"`;
    const classBudget = el.classList.contains("flame-hint")
      ? HINT_WORD_BUDGET
      : NOTE_WORD_BUDGET;
    const budget = allowlist[id]?.budget ?? classBudget;
    const words = wordCount(text);
    if (words > budget) {
      violations.push(`${id}: ${words} words — "${text}" (budget ${budget})`);
    }
  }
  return violations;
}

function disclosureViolations(panel: Element): string[] {
  const violations: string[] = [];
  for (const details of panel.querySelectorAll("details.panel-explainer")) {
    const summary =
      details.querySelector("summary")?.textContent?.trim() ?? "?";
    const body = Array.from(details.querySelectorAll("p"))
      .map((p) => p.textContent ?? "")
      .join(" ");
    const text = body.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const words = wordCount(text);
    if (words > DISCLOSURE_WORD_BUDGET) {
      violations.push(
        `"${summary}": ${words} words — "${text}" ` +
          `(budget ${DISCLOSURE_WORD_BUDGET})`,
      );
    }
  }
  return violations;
}

/** What one walk case's rendered panel says, as plain data: no DOM is kept. */
interface PanelReading {
  hintViolations: string[];
  disclosureViolations: string[];
  hintIds: string[];
  hintTotal: number;
  disclosureTotal: number;
}

const panelReadings = new Map<WalkCase, PanelReading>();

/**
 * The case's reading, rendered on first use. Building a panel is nearly all
 * this file's cost and every check below reads the same one, so each case is
 * rendered once, by whichever check asks first.
 */
function readPanel(entry: WalkCase): PanelReading {
  const known = panelReadings.get(entry);
  if (known) return known;

  resetPanelDom();
  renderPanel(entry);
  const panel = document.getElementById("panel")!;
  openEveryDisclosure(panel);
  const visibleHints = Array.from(
    panel.querySelectorAll<HTMLElement>(
      ".flame-hint, .flame-note, .flame-note-info",
    ),
  ).filter((el) => !isHiddenInPanel(el, panel));
  const reading: PanelReading = {
    hintViolations: hintViolations(panel, HINT_ALLOWLIST),
    disclosureViolations: disclosureViolations(panel),
    hintIds: visibleHints.map((el) => el.id).filter((id) => id !== ""),
    hintTotal: visibleHints.length,
    disclosureTotal: panel.querySelectorAll("details.panel-explainer").length,
  };
  panelReadings.set(entry, reading);
  return reading;
}

describe("panel copy budget", () => {
  const cases = walkCases();
  const rows = cases.map((entry) => [entry.label, entry] as const);

  it.each(rows)("%s: visible hints fit the word budget", (_label, entry) => {
    const violations = readPanel(entry).hintViolations;

    expect(
      violations,
      `Hints over budget in "${entry.label}":\n${violations.join("\n")}`,
    ).toHaveLength(0);
  });

  it.each(rows)("%s: help disclosures fit the word budget", (_label, entry) => {
    const violations = readPanel(entry).disclosureViolations;

    expect(
      violations,
      `Disclosures over budget in "${entry.label}":\n${violations.join("\n")}`,
    ).toHaveLength(0);
  });

  // Needs every case. After the checks above it only reads what they
  // rendered; run on its own (`-t`) it renders them all, ~10s, so it carries
  // its own budget rather than the 5s default.
  it(
    "reaches the generated rows, so the walk is not vacuous",
    { timeout: 30_000 },
    () => {
      const readings = cases.map(readPanel);
      const seen = new Set(readings.flatMap((reading) => reading.hintIds));
      const hintTotal = readings.reduce((sum, r) => sum + r.hintTotal, 0);
      const disclosureTotal = readings.reduce(
        (sum, r) => sum + r.disclosureTotal,
        0,
      );

      // The static markup alone has 37 hints and 12 disclosures; a walk that
      // found fewer never rendered the panel it claims to judge.
      expect(hintTotal).toBeGreaterThan(37);
      expect(disclosureTotal).toBeGreaterThan(12);
      // Generated rows, not just index.html's static copy.
      expect(seen).toContain("transformColorTimingHint");
      expect(seen).toContain("transformFinishTimingHint");
      expect(seen).toContain("transformPatternTimingHint");
      expect(seen).toContain("transformScaleWNote");
      expect(seen).toContain("timelineNextLeg");
      expect(seen).toContain("timelineReplaceHint");
      expect(seen).toContain("finalSwirlRadiusNote");
      expect(seen).toContain("chainTwistNote");
      expect(seen).toContain("surfaceTrapNote");
    },
  );
});
