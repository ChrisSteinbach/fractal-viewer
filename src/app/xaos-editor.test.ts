import { EditSession } from "./edit-session";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { createRendererModes } from "./renderer-switch";
import { initialState } from "./state-initial";
import { systemIsNonFlat } from "./state-view";
import { createXaosEditor, type XaosEditorDeps } from "./xaos-editor";

function setup(preset: "sierpinski" | "pentatope" = "sierpinski") {
  let state = presetLoadState(initialState(false), preset);
  const replace: XaosEditorDeps["replace"] = (next) => {
    state = next;
  };
  const modes = createRendererModes({
    state: () => state,
    replace,
    trackAutoBackground: vi.fn(),
    renderErrorRecovery: () => () => {},
  });
  const snapshot = () => encodeScene(toSnapshot(state));
  const restore = vi.fn((encoded: string, _replaced: boolean) => {
    state = fromSnapshot(decodeScene(encoded)!, state);
  });
  const edits = new EditSession({
    snapshot,
    restore,
    syncUi: vi.fn(),
    persist: vi.fn(),
    pose: () => ({
      camera: { target: [0, 0, 0], radius: 7, phi: 1, theta: 2 },
    }),
    schedule: () => () => {},
  });
  const checkpoint = vi.spyOn(edits, "beginEdit");
  const source = toSnapshot(initialState(false));
  source.transforms[0] = {
    ...source.transforms[0],
    emitter: {
      parts: [
        {
          primitive: { kind: "mesh", meshId: `mesh-sha256-${"a".repeat(64)}` },
          combine: "union",
        },
      ],
    },
  };
  const release = vi.fn();
  const app = {
    state: () => state,
    replace,
    saved: (id: string) => (id === "missing" ? null : source),
    preset: () => null,
    pin: vi.fn(() => release),
    hydrate: vi.fn(async () => {}),
    points: () => modes.flame.leave(),
    applyEdit: vi.fn((change: () => void) => {
      edits.beginEdit("replace");
      change();
    }),
    applyDiscreteTransformEdit: vi.fn((change: () => void) => {
      edits.beginEdit();
      change();
    }),
    applyTransformInput: vi.fn((_target: string, change: () => void) => {
      edits.beginEdit();
      change();
    }),
    commitTransformEdit: vi.fn(),
    ui: { flashToast: vi.fn(), renderXaosSection: vi.fn() },
  } satisfies XaosEditorDeps;
  return {
    app,
    ...createXaosEditor(app),
    release,
    edits,
    checkpoint,
    snapshot,
    restore,
    modes,
  };
}

it.each(["sierpinski", "pentatope"] as const)(
  "adding %s exits Flame before applying the replacement and Undo restores the original",
  async (preset) => {
    const { app, addBlock, edits, modes, snapshot, restore } = setup(preset);
    modes.flame.activate();
    const before = snapshot();
    const n = app.state().transforms.length;
    await addBlock("__duplicate", true);
    expect(app.state().renderMode).toBe("points");
    expect(systemIsNonFlat(app.state())).toBe(preset === "pentatope");
    expect(app.state().transforms).toHaveLength(2 * n);
    expect(app.state().transforms[0].chaos![n]).toBe(0);
    expect(app.applyEdit).toHaveBeenCalledWith(expect.any(Function), "always");
    const after = snapshot();
    edits.undo();
    expect(restore.mock.calls[0][1]).toBe(true);
    expect(snapshot()).toBe(before);
    edits.redo();
    expect(snapshot()).toBe(after);
  },
);

it.each(["resolve", "reject"])(
  "a newer pick releases the previous saved source and ignores its late %s",
  async (outcome) => {
    const { app, addBlock, release } = setup();
    let finish!: () => void;
    app.hydrate.mockImplementationOnce(
      () =>
        new Promise<void>((resolve, reject) => {
          finish =
            outcome === "resolve"
              ? resolve
              : () => reject(new Error("old read"));
        }),
    );
    const first = addBlock("saved:first", false);
    const second = addBlock("__duplicate", false);
    expect(release).toHaveBeenCalledOnce();
    await second;
    finish();
    await first;
    expect(release).toHaveBeenCalledOnce();
    expect(app.applyEdit).toHaveBeenCalledOnce();
    expect(app.ui.flashToast).not.toHaveBeenCalled();
  },
);
it("an edit while a saved system loads keeps that edit and releases its mesh", async () => {
  const { app, addBlock, release, handlers } = setup();
  const pending = addBlock("saved:one", false);
  handlers.onXaosCell(0, 1, 0.2);
  await pending;
  expect(app.applyEdit).not.toHaveBeenCalled();
  expect(app.state().transforms[0].chaos![1]).toBe(0.2);
  expect(release).toHaveBeenCalledOnce();
  expect(app.ui.flashToast).toHaveBeenCalledWith(
    expect.stringContaining("Scene changed"),
  );
});
it("a failed hydration releases the source before another edit and cuts no checkpoint", async () => {
  const { app, addBlock, checkpoint, release } = setup();
  app.hydrate.mockRejectedValueOnce(new Error("missing mesh"));
  await addBlock("saved:one", false);
  expect(release).toHaveBeenCalledOnce();
  expect(checkpoint).not.toHaveBeenCalled();
  expect(app.ui.flashToast).toHaveBeenCalledWith(
    expect.stringContaining("missing mesh"),
  );
});
it("invalid row coordinates and weights never checkpoint or refresh the renderer", () => {
  const { handlers, checkpoint, app } = setup();
  handlers.onXaosCell(0, 1, NaN);
  handlers.onXaosCell(0, 1, -1);
  handlers.onXaosCell(0, 0.5, 1);
  handlers.onXaosLeak([1], [1], 0.2, "input");
  handlers.onXaosLeak([0], [1], Infinity, "commit");
  expect(checkpoint).not.toHaveBeenCalled();
  expect(app.commitTransformEdit).not.toHaveBeenCalled();
});
it("a leak burst leaves the drag intact, settles once, and undoes in one step", () => {
  const { handlers, app, snapshot, edits } = setup("pentatope");
  const before = snapshot();
  handlers.onXaosLeak([0], [1], 0.1, "input");
  handlers.onXaosLeak([0], [1], 0.3, "input");
  expect(app.state().transforms[1].chaos![0]).toBe(0.3);
  expect(app.ui.renderXaosSection).not.toHaveBeenCalled();
  expect(app.commitTransformEdit).not.toHaveBeenCalled();
  handlers.onXaosLeak([0], [1], 0.3, "commit");
  expect(app.commitTransformEdit).toHaveBeenCalledExactlyOnceWith("xaos");
  expect(app.ui.renderXaosSection).toHaveBeenCalledWith(app.state().transforms);
  edits.undo();
  expect(snapshot()).toBe(before);
});

it("an old request cannot release the replacement's mesh pin", async () => {
  const { app, addBlock, release } = setup();
  let fail!: (error: Error) => void;
  app.hydrate
    .mockImplementationOnce(async () => {})
    .mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
  const first = addBlock("saved:first", false);
  const second = addBlock("saved:second", false);
  await first;
  expect(release).toHaveBeenCalledOnce();
  fail(new Error("second failed"));
  await second;
  expect(release).toHaveBeenCalledTimes(2);
  expect(app.ui.flashToast).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("second failed"),
  );
});
