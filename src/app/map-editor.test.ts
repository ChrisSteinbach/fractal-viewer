import { EditSession } from "./edit-session";
import { createMapEditor } from "./map-editor";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import { surfaceEligibilityOf } from "./surface-eligibility";
import { createTransformEdits } from "./transform-edits";

function setup(
  mode: AppState["renderMode"],
  preset: "pentatope" | "sierpinski" = "sierpinski",
) {
  let state = {
    ...presetLoadState(initialState(false), preset),
    renderMode: mode,
    autoUpdate: true,
    balloonEcho: false,
  };
  const landed = state;
  const nonFlat = systemIsNonFlat(state);
  const snapshot = () => encodeScene(toSnapshot(state));
  const history = new EditSession({
    snapshot,
    restore: (encoded) => {
      state = fromSnapshot(decodeScene(encoded)!, state);
    },
    persist: vi.fn(),
    syncUi: vi.fn(),
    schedule: () => () => {},
    pose: () => ({
      camera: { target: [0, 0, 0], radius: 7, phi: 1, theta: 2 },
    }),
  });
  const currentSurfaceEligibility = () =>
    surfaceEligibilityOf(state, { computeAvailable: true });
  const app = {
    state: () => state,
    replace: (next: AppState) => {
      state = next;
    },
    landed: () => landed,
    viewIs4D: () => nonFlat,
    flame: { nonFlat, restart: vi.fn() },
    solid: { nonFlat, restart: vi.fn() },
    surfaceActive: () => state.renderMode === "surface",
    reenterSurface: vi.fn(),
    currentSurfaceEligibility,
    refreshSurfaceEligibility: currentSurfaceEligibility,
    surfaceEligibilityWith: currentSurfaceEligibility,
    regenerate: vi.fn(),
    recolor: vi.fn(),
    applyFourDColor: vi.fn(),
    stopShows: vi.fn(),
    beginEdit: (kind?: "tweak") => history.beginEdit(kind),
    finishReplacement: vi.fn(),
    pinCurrentCustomMeshes: vi.fn(),
    refreshGuides: vi.fn(),
    refreshUi: vi.fn(),
    setGuideGeometry: vi.fn(),
    ui: {
      renderTransformList: vi.fn(),
      renderTransformEditor: vi.fn(),
      flashToast: vi.fn(),
      setFinalSwirlRadius: vi.fn(),
    },
  };
  const edits = createTransformEdits(app);
  const maps = createMapEditor({ ...app, ...edits });
  return {
    app,
    edits,
    maps,
    history,
    snapshot,
    initial: state.transforms[0],
    ...maps.handlers,
  };
}

describe("map gestures through the running edit planner", () => {
  it("coalesces panel input into one undo and one flat Flame restart", () => {
    const {
      app,
      initial,
      history,
      snapshot,
      onTransformGeometry,
      onTransformCommit,
    } = setup("flame");
    const before = snapshot();
    onTransformGeometry(0, { ...initial, position: [1, 0, 0] });
    onTransformGeometry(0, { ...initial, position: [2, 0, 0] });
    expect(app.regenerate).toHaveBeenCalledTimes(2);
    expect(app.setGuideGeometry).toHaveBeenCalledTimes(2);
    expect(app.ui.renderTransformEditor).not.toHaveBeenCalled();
    expect(app.flame.restart).not.toHaveBeenCalled();
    onTransformCommit(0);
    onTransformCommit(0);
    expect(app.flame.restart).toHaveBeenCalledExactlyOnceWith(false);
    const after = snapshot();
    expect(after).not.toEqual(before);
    history.undo();
    expect(snapshot()).toBe(before);
    history.redo();
    expect(snapshot()).toBe(after);
  });
  it("a reverted guide gesture follows the numbers without restarting Solid", () => {
    const { app, maps, initial, onTransformCommit } = setup("solid");
    maps.onTransformChange(0, { ...initial, position: [2, 0, 0] });
    maps.onTransformChange(0, initial);
    onTransformCommit(0);
    expect(app.ui.renderTransformEditor).toHaveBeenCalledTimes(2);
    expect(app.setGuideGeometry).not.toHaveBeenCalled();
    expect(app.solid.restart).not.toHaveBeenCalled();
  });
  it("stages geometry while the accumulator has 4D point support", () => {
    const { app, initial, onTransformGeometry, onTransformCommit } = setup(
      "flame",
      "pentatope",
    );
    onTransformGeometry(0, { ...initial, position: [1, 0, 0] });
    onTransformCommit(0);
    expect(app.state().transforms[0].w).toEqual(initial.w);
    expect(app.regenerate).toHaveBeenCalledOnce();
    expect(app.flame.restart).not.toHaveBeenCalled();
  });
  it("consumes the gesture before a 4D Surface re-entry with the camera held", () => {
    const { app, initial, onTransformGeometry, onTransformCommit } = setup(
      "surface",
      "pentatope",
    );
    app.reenterSurface.mockImplementationOnce(() => onTransformCommit(0));
    onTransformGeometry(0, { ...initial, position: [1, 0, 0] });
    onTransformCommit(0);
    expect(app.reenterSurface).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("drops a pending commit on selection change", () => {
    const { app, initial, onTransformGeometry, onTransformCommit, onSelect } =
      setup("solid");
    onTransformGeometry(0, { ...initial, position: [2, 0, 0] });
    onSelect(1);
    onTransformCommit(0);
    expect(app.solid.restart).not.toHaveBeenCalled();
  });
  it("a discrete custom emitter snaps the morph and selects the added map", () => {
    const { app, maps, onAddEmitter } = setup("points");
    const index = app.state().transforms.length;
    onAddEmitter("custom");
    expect(app.finishReplacement).toHaveBeenCalledBefore(
      app.pinCurrentCustomMeshes,
    );
    expect(app.state().selectedTransform).toBe(index);
    expect(app.state().transforms[index].emitter).toBeDefined();
    maps.applyEmitter(index, null);
    expect(app.state().transforms[index]).not.toHaveProperty("emitter");
  });
  it("removing a lens clears its selection and restores the sparse document", () => {
    const { app, onToggleFinalTransform } = setup("points");
    onToggleFinalTransform(true);
    expect(app.state().selectedTransform).toBe("final");
    onToggleFinalTransform(false);
    expect(app.state().selectedTransform).toBeNull();
    expect(toSnapshot(app.state()).finalTransform).toBeUndefined();
  });
  it("refuses a radius edit on an identity lens without checkpointing it", () => {
    const { app, onToggleFinalTransform, onFinalSwirlRadius } = setup("points");
    onToggleFinalTransform(true);
    app.stopShows.mockClear();
    onFinalSwirlRadius(2);
    expect(app.ui.flashToast).toHaveBeenCalledOnce();
    expect(app.stopShows).not.toHaveBeenCalled();
  });
});
