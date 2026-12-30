import { compositionSources } from "./composition-source";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import {
  createScheduleEditor,
  type ScheduleEditorDeps,
} from "./schedule-editor";
import { initialState } from "./state-initial";
import { systemIsNonFlat } from "./state-view";
import { NO_DEPTH_LIFT } from "../fractal/depth-lift";
import { presetLoadState } from "./preset-load";

function setup() {
  let state = presetLoadState(initialState(false), "sierpinski");
  const entries = [
    {
      id: "four",
      encoded: encodeScene(toSnapshot(presetLoadState(state, "pentatope"))),
    },
  ];
  const app = {
    ...compositionSources(() => entries),
    state: () => state,
    replace: (next) => {
      state = next;
    },
    ui: { flashToast: vi.fn(), updateLabels: vi.fn() },
    refreshUi: vi.fn(),
    trackAutoBackground: vi.fn(),
    applyDiscreteTransformEdit: vi.fn((change: () => void) => change()),
    applyTransformInput: vi.fn(
      (_target: string, change: () => void, sync: () => void) => {
        change();
        sync();
      },
    ),
    commitTransformEdit: vi.fn(),
  } satisfies ScheduleEditorDeps;
  return { app, entries, editor: createScheduleEditor(app) };
}

it("a deleted source, unknown preset and installed marker leave history and the current schedule alone", () => {
  const { app, editor, entries } = setup();
  editor.onScheduleSnapshot();
  const installed = app.state();
  entries.length = 0;
  editor.onScheduleSource("saved:four");
  editor.onScheduleSource("preset:starter:metal-studio");
  editor.onScheduleSource("__installed");
  expect(app.state()).toBe(installed);
  expect(app.applyDiscreteTransformEdit).toHaveBeenCalledOnce();
  expect(app.refreshUi).toHaveBeenCalledTimes(2);
});

it("swapping to a saved 4D system keeps depth and discloses the loss of shape", () => {
  const { app, editor } = setup();
  editor.onScheduleSource("preset:sierpinski");
  editor.onScheduleDepth(3, "input");
  editor.onScheduleDepth(3, "commit");
  editor.onScheduleSource("saved:four");
  const installed = app.state().schedule!;
  expect(installed.depth).toBe(3);
  expect(installed.transforms).toHaveLength(5);
  expect(installed.transforms.every((t) => !("w" in t))).toBe(true);
  expect(app.ui.flashToast).toHaveBeenCalledOnce();
  expect(app.applyDiscreteTransformEdit).toHaveBeenLastCalledWith(
    expect.any(Function),
    true,
  );
  expect(app.trackAutoBackground).toHaveBeenCalledTimes(3);
});

it("removing the post-word by slider still settles the renderer on release", () => {
  const { app, editor } = setup();
  editor.onScheduleSnapshot();
  editor.onScheduleDepth(0, "input");
  expect(app.state().schedule).toBeUndefined();
  expect(app.commitTransformEdit).not.toHaveBeenCalled();
  editor.onScheduleDepth(0, "commit");
  expect(app.commitTransformEdit).toHaveBeenCalledExactlyOnceWith("schedule");
  editor.onScheduleDepth(2, "input");
  expect(app.applyTransformInput).toHaveBeenCalledOnce();
  expect(app.refreshUi).toHaveBeenCalledOnce();
});

it("a depth lift crosses to 4D on input and round trips to the classic document", () => {
  const { app, editor } = setup();
  const before = encodeScene(toSnapshot(app.state()));
  const amounts = { ...NO_DEPTH_LIFT, w: 0.2 };
  editor.onDepthLift(amounts, "input");
  expect(systemIsNonFlat(app.state())).toBe(true);
  expect(app.commitTransformEdit).not.toHaveBeenCalled();
  editor.onDepthLift(amounts, "commit");
  expect(app.commitTransformEdit).toHaveBeenCalledExactlyOnceWith("depthLift");
  editor.onDepthLift(NO_DEPTH_LIFT, "input");
  expect(encodeScene(toSnapshot(app.state()))).toBe(before);
});

it("rejects non-finite depth and lift before opening an edit burst", () => {
  const { app, editor } = setup();
  editor.onScheduleSnapshot();
  editor.onScheduleDepth(NaN, "input");
  editor.onDepthLift({ ...NO_DEPTH_LIFT, w: Infinity }, "input");
  expect(app.applyTransformInput).not.toHaveBeenCalled();
  expect(app.state().schedule?.depth).toBe(1);
});
