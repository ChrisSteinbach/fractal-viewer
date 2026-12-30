// @vitest-environment jsdom
import { Ui } from "./ui";
import { panelPainter, usePanelMarkup } from "./ui-panel.fixture";
import {
  PRESET_MENGER_TWISTS,
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
} from "../examples/presets-tables";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import type { EditTarget } from "./transform-list";

usePanelMarkup();

const BLOCKS: Record<string, Partial<AppState>> = {
  "Sphere inversion": {
    sphereInversion: PRESET_SPHERE_INVERSIONS.inversionPearls!(),
  },
  "Menger carve": { mengerTwist: PRESET_MENGER_TWISTS.mengerCarve!() },
  Sphairahedron: {
    sphairahedron: PRESET_SPHAIRAHEDRONS.sphairaQuasisphere!(),
  },
};
const BLOCKS_4D: Record<string, Partial<AppState>> = {
  "Sphere inversion": {
    sphereInversion: PRESET_SPHERE_INVERSIONS.inversionMedallions4!(),
  },
  "Menger carve": { mengerTwist: PRESET_MENGER_TWISTS.mengerCarve4!() },
  Sphairahedron: { sphairahedron: PRESET_SPHAIRAHEDRONS.sphairaOrb4!() },
};
const EVERY_BLOCK = [
  ...Object.entries(BLOCKS).map((block) => ["3D", ...block] as const),
  ...Object.entries(BLOCKS_4D).map((block) => ["4D", ...block] as const),
];

/** The sections whose settings a block leaves unread, each with its note. */
const REPLACED = [
  ["transformsSection", "transformsDormantNote"],
  ["xaosSection", "xaosDormantNote"],
  ["symmetrySection", "symmetryDormantNote"],
  ["scheduleSection", "scheduleDormantNote"],
] as const;

const el = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/** Auto-update is no part of the maps: it also says when a block's own points
 * are drawn again. */
function controlsOf(section: string): HTMLInputElement[] {
  return Array.from(
    el(section).querySelectorAll<HTMLInputElement>(
      "input, select, button, textarea",
    ),
  ).filter((control) => control.id !== "autoUpdate");
}

function nameOf(control: HTMLElement): string {
  return (
    control.id ||
    control.getAttribute("aria-label") ||
    control.textContent.trim()
  );
}

function usable(): string[] {
  return REPLACED.flatMap(([section]) =>
    controlsOf(section)
      .filter((control) => !control.disabled)
      .map((control) => `${section}: ${nameOf(control)}`),
  );
}

function scene(patch: Partial<AppState>, selected: EditTarget = 0): AppState {
  const base = initialState(true);
  return {
    ...base,
    finalTransform: { ...base.transforms[0], id: 99 },
    selectedTransform: selected,
    ...patch,
  };
}

function painted(...states: AppState[]): void {
  const paint = panelPainter(new Ui(document));
  for (const state of states) paint(state);
}

describe.each(EVERY_BLOCK)("under a %s %s", (_dimension, name, block) => {
  it.each([null, 0, "final"] as const)(
    "nothing that only the maps read can be used, with %s selected",
    (selected) => {
      painted(scene(block, selected));

      expect(usable()).toEqual([]);
      expect(el<HTMLInputElement>("autoUpdate").disabled).toBe(false);
    },
  );

  it("each section says why, and so does each of its controls", () => {
    painted(scene(block));

    for (const [section, note] of REPLACED) {
      expect(el(note).classList.contains("hidden"), note).toBe(false);
      expect(el(note).textContent).toBe(`Turn off ${name} to edit.`);
      for (const control of controlsOf(section)) {
        expect(
          control.getAttribute("aria-describedby")?.split(" "),
          nameOf(control),
        ).toContain(note);
      }
    }
  });

  it("the look of a map says that it is kept but not read", () => {
    painted(scene(block));

    const reasons = Array.from(
      el("transformEditor").querySelectorAll(
        ".material-inert :is(.finish-note, .pattern-note)",
      ),
    ).map((note) => note.textContent);
    expect(reasons).toEqual([
      `${name} replaces the transforms; this finish stays authored, unread. Turn it off to edit.`,
      `${name} replaces the transforms; this pattern stays authored, unread. Turn it off to edit.`,
    ]);
  });

  it("a final lens says so beside its own switch", () => {
    painted(scene(block));

    expect(el("finalLensNote").textContent).toBe(`Turn off ${name} to edit.`);
  });
});

const PAIRS = Object.keys(BLOCKS).flatMap((from) =>
  Object.keys(BLOCKS)
    .filter((to) => to !== from)
    .map((to) => [from, to]),
);

it.each(PAIRS)("a %s gives way to a %s at once", (from, to) => {
  painted(scene(BLOCKS[from]), scene(BLOCKS[to]));

  expect(usable()).toEqual([]);
  expect(el("xaosDormantNote").textContent).toBe(`Turn off ${to} to edit.`);
});

const MAPS = initialState(true).transforms;
const ONE_MAP = MAPS.slice(0, 1);

it.each(
  Object.keys(BLOCKS).flatMap((name) => [
    { name, had: "one map", transforms: ONE_MAP },
    { name, had: "several maps", transforms: MAPS },
  ]),
)(
  "after a $name with $had, a scene of one map can still not lose it",
  ({ name, transforms }) => {
    painted(
      scene({ ...BLOCKS[name], transforms }),
      scene({ transforms: ONE_MAP }),
    );

    expect(el<HTMLButtonElement>("addBtn").disabled).toBe(false);
    expect(el<HTMLButtonElement>("removeBtn").disabled).toBe(true);
    expect(el("transformsDormantNote").classList.contains("hidden")).toBe(true);
  },
);

describe("the Balloon in Points", () => {
  it.each(["Sphere inversion", "Sphairahedron"])(
    "waits while a %s is drawn, which has no echo",
    (name) => {
      painted(scene({ ...BLOCKS[name], balloonEcho: true }));

      expect(el("balloonNote").textContent).toMatch(/^Balloon stays dormant/);
    },
  );

  it("draws around a Menger carve", () => {
    painted(scene({ ...BLOCKS["Menger carve"], balloonEcho: true }));

    expect(el("balloonNote").classList.contains("hidden")).toBe(true);
  });
});
