import type { Preset } from "../examples/presets-catalog";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import {
  PRESET_MORPH_MARK,
  presetMenuArrival,
  presetMorphHintCopy,
  presetMorphMarkLabel,
} from "./preset-morph-marks";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import { SurfaceLegFrames } from "./surface-leg-verdict";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterValue,
} from "./surface-lighting-starters";
import { judgeSurfaceLegVerdict } from "./surface-leg-verdict-worker-core";

/** The panel's word count (`ui-copy-budget.test.ts`'s rule): a word holds
 * a letter or a digit, so standing punctuation is not one. */
function wordCount(text: string): number {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** The mark main.ts shows for menu entry `value`, from a flagged Surface
 * keyframe captured on `departure` loaded over `scene`: the live line's
 * verdict on the document the entry's load would author over `scene`. */
function marked(
  departure: Preset,
  value: string,
  computeAvailable: boolean,
  scene: AppState = initialState(true),
): boolean {
  const keyframe = presetLoadState(initialState(true), departure);
  const arrival = presetMenuArrival(value, {
    ...keyframe,
    balloonEcho: scene.balloonEcho,
  });
  if (arrival === null) throw new Error(`${value} loads nothing`);
  const { verdict } = judgeSurfaceLegVerdict(
    {
      id: 1,
      from: encodeScene(toSnapshot(keyframe)),
      to: encodeScene(arrival),
      where: "next",
      computeAvailable,
      computeForced: false,
    },
    new SurfaceLegFrames(8),
  );
  return verdict?.tone === "ok";
}

describe("presetMenuArrival", () => {
  it("loads nothing for the menu's placeholder", () => {
    expect(presetMenuArrival("", initialState(true))).toBeNull();
  });

  it("authors a preset over the scene, which keeps its balloon", () => {
    const scene = { ...initialState(true), balloonEcho: true };

    const arrival = presetMenuArrival("menger", scene);

    expect(arrival?.balloonEcho).toBe(true);
    expect(arrival?.transforms).toEqual(
      presetLoadState(scene, "menger").transforms,
    );
  });

  it("loads a ready-made scene as its own document", () => {
    const arrival = presetMenuArrival(
      surfaceLightingStarterValue("cathedral"),
      initialState(true),
    );

    expect(arrival?.surface.lighting).toEqual(
      createSurfaceLightingStarter("cathedral").surface.lighting,
    );
  });
});

describe("the marks' verdict", () => {
  it("marks a preset from a keyframe of itself", () => {
    expect(marked("sierpinski", "sierpinski", false)).toBe(true);
  });

  it("marks no 4D preset from a 3D keyframe", () => {
    expect(marked("sierpinski", "pentatope", true)).toBe(false);
  });

  it("marks a fold preset only where WebGPU can enter its fold", () => {
    expect(marked("sierpinski", "mandelboxKifs", true)).toBe(true);
    expect(marked("sierpinski", "mandelboxKifs", false)).toBe(false);
  });

  it("marks nothing while the scene's balloon differs from the keyframe's", () => {
    const scene = { ...initialState(true), balloonEcho: true };

    expect(marked("sierpinski", "sierpinski", false, scene)).toBe(false);
  });
});

describe("presetMorphMarkLabel", () => {
  it("puts the mark after a marked entry's name", () => {
    expect(presetMorphMarkLabel("Menger Sponge", true)).toBe(
      `Menger Sponge · ${PRESET_MORPH_MARK}`,
    );
  });

  it("leaves an unmarked entry its name", () => {
    expect(presetMorphMarkLabel("Menger Sponge", false)).toBe("Menger Sponge");
  });
});

describe("presetMorphHintCopy", () => {
  it.each([null, 0, 1, 12, 104])(
    "fits the panel's 16-word hint budget (%s)",
    (morphs) => {
      expect(wordCount(presetMorphHintCopy(morphs))).toBeLessThanOrEqual(16);
    },
  );

  it("names the mark and how many presets carry it", () => {
    const hint = presetMorphHintCopy(12);

    expect(hint).toContain(`“${PRESET_MORPH_MARK}”`);
    expect(hint).toContain("12 presets");
  });

  it("says when no preset morphs", () => {
    expect(presetMorphHintCopy(0)).toBe(
      "No preset morphs in Surface from the timeline's last keyframe.",
    );
  });
});
