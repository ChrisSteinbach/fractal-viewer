import { LEGACY_POSITION_AXIS_COLORS } from "../fractal/color";
import { seedRamp } from "../fractal/palette-ramp";
import { createColorEditor } from "./color-editor";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import { presetLoadState } from "./preset-load";

function setup(patch: Partial<AppState> = {}, surfaceActive = false) {
  let state = {
    ...presetLoadState(initialState(false), "sierpinski"),
    ...patch,
  };
  const effects = {
    postFlame: vi.fn(),
    postVoxel: vi.fn(),
    recolor: vi.fn(),
    applyFourDColor: vi.fn(),
    trackAutoBackground: vi.fn(),
    restartSurfaceRender: vi.fn(),
    restartFlameRender: vi.fn(),
    applyBackground: vi.fn(),
    scene: {
      setBalloonPalette: vi.fn(),
      setFogTint: vi.fn(),
      setBalloonTint: vi.fn(),
      surface: {
        setSurfaceColorLUT: vi.fn(),
      },
    },
  };
  const app = {
    effects,
    state: () => state,
    replace: (next: AppState) => {
      state = next;
    },
    stopShows: vi.fn(),
    beginEdit: vi.fn(() => state),
    ui: { updateLabels: vi.fn() },
    surfaceActive: () => surfaceActive,
  };
  return { ...app, ...createColorEditor(app) };
}
describe("whole-value color edits", () => {
  it("checkpoints the old ramp and relabels from the new one before staging affected workers", () => {
    const editor = setup({ rampPaletteId: "custom", colorMode: "height" });
    const before = editor.state();
    const ramp = seedRamp("spectrum");
    editor.onCustomPalette(ramp);
    expect(editor.beginEdit).toHaveReturnedWith(before);
    expect(editor.state().customPalette).toEqual(ramp);
    expect(editor.ui.updateLabels).toHaveBeenCalledWith(editor.state());
    expect(editor.ui.updateLabels).toHaveBeenCalledBefore(
      editor.effects.postVoxel,
    );
    expect(editor.effects.recolor).toHaveBeenCalledOnce();
    expect(editor.effects.trackAutoBackground).toHaveBeenCalledOnce();
  });
  it("keeps a dormant Balloon ramp independent of the primary ramp", () => {
    const editor = setup({
      balloonPaletteId: "custom",
      balloonEcho: false,
      renderMode: "flame",
    });
    const before = editor.state().customPalette;
    const ramp = seedRamp("spectrum");
    editor.onBalloonCustomPalette(ramp);
    expect(editor.state().customPalette).toBe(before);
    expect(editor.state().balloonCustomPalette).toEqual(ramp);
    expect(editor.effects.postFlame).not.toHaveBeenCalled();
    expect(editor.effects.scene.setBalloonPalette).not.toHaveBeenCalled();
  });
  it.each([
    ["surface", true],
    ["glass", true],
    ["glass", false],
  ] as const)(
    "restarts only a live Surface tracer in %s (active %s)",
    (renderMode, active) => {
      const editor = setup(
        { renderMode, balloonPaletteId: "custom", balloonEcho: true },
        active,
      );
      editor.onBalloonCustomPalette(seedRamp("spectrum"));
      expect(editor.effects.restartSurfaceRender).toHaveBeenCalledTimes(
        active ? 1 : 0,
      );
      expect(editor.effects.scene.setBalloonPalette).toHaveBeenCalledOnce();
    },
  );
  it("Flame consumes its own Balloon command once", () => {
    const editor = setup({
      renderMode: "flame",
      balloonPaletteId: "custom",
      balloonEcho: true,
    });
    const palette = seedRamp("spectrum");
    editor.onBalloonCustomPalette(palette);
    expect(editor.effects.postFlame).toHaveBeenCalledExactlyOnceWith({
      type: "setBalloonPalette",
      palette,
    });
    expect(editor.effects.restartFlameRender).not.toHaveBeenCalled();
  });
  it("a 4D position edit stages the same input for both workers and reset removes the override", () => {
    const editor = setup({
      ...presetLoadState(initialState(false), "pentatope"),
      colorMode: "transform",
      fourDColor: "position",
    });
    editor.onPositionAxisColors({
      ...LEGACY_POSITION_AXIS_COLORS,
      x: [0.5, 0.5, 0.5],
    });
    expect(editor.effects.applyFourDColor).toHaveBeenCalledOnce();
    expect(editor.effects.recolor).not.toHaveBeenCalled();
    expect(editor.effects.postFlame.mock.calls).toEqual(
      editor.effects.postVoxel.mock.calls,
    );
    expect(editor.effects.postFlame).toHaveBeenCalledOnce();
    expect(editor.state().positionAxisColors).toBeDefined();
    editor.onPositionAxisColors(LEGACY_POSITION_AXIS_COLORS);
    expect(editor.state().positionAxisColors).toBeUndefined();
  });
  it("keeps backdrop and fog live while an echo tint restarts Flame", () => {
    const editor = setup({ renderMode: "flame", balloonEcho: true });
    editor.onFogTint("#FF0000");
    editor.onBackgroundCustom({ top: [1, 0, 0], bottom: [0, 0, 0] });
    expect(editor.effects.applyBackground).toHaveBeenCalledOnce();
    expect(editor.effects.scene.setFogTint).toHaveBeenCalledWith(
      [1, 0, 0],
      editor.state().fogTintStrength,
    );
    expect(editor.effects.restartFlameRender).not.toHaveBeenCalled();
    editor.onBalloonTint("#00FF00");
    expect(editor.effects.scene.setBalloonTint).toHaveBeenCalledWith(
      [0, 1, 0],
      editor.state().balloonTintStrength,
    );
    expect(editor.effects.restartFlameRender).toHaveBeenCalledOnce();
  });
});
