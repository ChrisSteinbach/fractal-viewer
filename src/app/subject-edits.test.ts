import type { ShapeSpec } from "../fractal/shapes";
import type { ShapeTrap } from "../fractal/types";
import { createSubjectEdits } from "./subject-edits";
import type { AppState } from "./state";
import { initialState } from "./state-initial";

const sphere = (radius: number): ShapeSpec => ({
  parts: [{ primitive: { kind: "sphere", radius }, combine: "union" }],
});
const TRAP: ShapeTrap = { shape: sphere(1) };

function harness(patch: Partial<AppState> = {}) {
  let state: AppState = { ...initialState(true), ...patch };
  const calls: string[] = [];
  const handlers = createSubjectEdits({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    applyEdit: () => calls.push("edit"),
    ui: { flashToast: () => {}, updateLabels: () => {} },
    stopShows: () => calls.push("stop shows"),
    beginEdit: () => calls.push("checkpoint"),
    pinCustomMeshes: () => {},
    scene: {
      surface: { setSurfaceShapeTrap: () => calls.push("push trap") },
    },
    restartSurface: () => calls.push("restart"),
  });
  return { handlers, calls, state: () => state };
}

describe("createSubjectEdits", () => {
  it("leaves a document without the block alone", () => {
    const { handlers, calls } = harness();
    handlers.onSphairahedronPick();
    handlers.onSphairahedronFaceFinish(0, null);
    handlers.onShapeTrapShape(TRAP.shape);
    expect(calls).toEqual([]);
  });

  it("changes the trap's shape as one edit and restarts Surface", () => {
    const { handlers, calls, state } = harness({
      shapeTrap: TRAP,
    });
    const shape = sphere(2);
    handlers.onShapeTrapShape(shape);
    expect(state().shapeTrap?.shape).toEqual(shape);
    expect(calls).toEqual(["stop shows", "checkpoint", "push trap", "restart"]);
  });
});
