import { SCALAR_CONTROLS } from "./control-spec";
import { createScalarEdit } from "./scalar-edit";
import type { AppState } from "./state-model";
import { initialState } from "./state-initial";

const spec = (id: string) => SCALAR_CONTROLS.find((s) => s.id === id)!;

/** The pipeline over a document, recording what an edit did. */
function harness(options: { fourD?: boolean } = {}) {
  let state: AppState = initialState(true);
  const calls: string[] = [];
  const note = (call: string) => () => void calls.push(call);
  const edit = createScalarEdit({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    viewIs4D: () => options.fourD ?? false,
    surfaceActive: () => false,
    effects: {
      regenerateIfAutoUpdate: note("regenerate"),
      resumePointAutoUpdate: note("resume"),
    } as never,
    ui: {
      updateLabels: () => {},
      flashToast: () => {},
      setSolidBalloonAvailable: () => {},
    },
    stopShows: note("stop shows"),
    beginEdit: note("checkpoint"),
    lightGuides: { refresh: () => {} },
    guides: { refreshChanged: () => {} },
    scene: { solidBalloonAvailable: () => true },
  });
  return { edit, calls, state: () => state };
}

describe("createScalarEdit", () => {
  it("cuts one checkpoint for a document edit and applies it", () => {
    const { edit, calls, state } = harness();
    const before = state().numPoints;
    edit(spec("numPointsSlider"), "0");
    expect(state().numPoints).not.toBe(before);
    expect(calls).toEqual(["stop shows", "checkpoint"]);
  });

  it("runs only the release effect on commit", () => {
    const { edit, calls, state } = harness();
    const before = state();
    edit(spec("numPointsSlider"), "0", "commit");
    expect(state()).toBe(before);
    expect(calls).toEqual(["regenerate"]);
  });

  it("leaves shows running for a preference of this browser", () => {
    const { edit, calls, state } = harness();
    edit(spec("autoUpdate"), false);
    expect(state().autoUpdate).toBe(false);
    expect(calls).toEqual([]);
  });

  it("ignores a control that belongs to the other dimension", () => {
    const { edit, calls, state } = harness({ fourD: true });
    const before = state();
    edit(spec("colorMode"), "height");
    expect(state()).toBe(before);
    expect(calls).toEqual([]);
  });
});
