import { RendererLayout } from "./renderer-switch";
import { createViewHandlers } from "./view-handlers";
import type { AppState, RenderMode } from "./state-model";
import { initialState } from "./state-initial";

function harness(options: { panelOpen?: boolean; pending?: RenderMode } = {}) {
  let state: AppState = {
    ...initialState(true),
    panelOpen: options.panelOpen ?? true,
  };
  const calls: string[] = [];
  const shown: string[] = [];
  const handlers = createViewHandlers({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    ui: {
      updateLabels: () => {},
      setPointsViewLayout: () => {},
      setPointsAxisProjection: () => {},
    },
    openingPanel: () => calls.push("end replay"),
    loadHints: { clearAll: () => calls.push("forget load") },
    openedLink: { rendererChosen: () => true },
    flush: () => calls.push("flush"),
    switchRenderMode: (mode) => calls.push(`switch ${mode}`),
    layout: new RendererLayout((layout) => shown.push(layout)),
    pendingMode: () => options.pending,
    setAxisProjection: () => {},
  });
  return { handlers, calls, shown, state: () => state };
}

describe("createViewHandlers", () => {
  it("ends a build replay before it opens the panel over it", () => {
    const { handlers, calls, state } = harness({ panelOpen: false });
    handlers.onTogglePanel();
    expect(calls).toEqual(["end replay"]);
    expect(state().panelOpen).toBe(true);
  });

  it("closes an open panel without touching the replay", () => {
    const { handlers, calls, state } = harness();
    handlers.onTogglePanel();
    expect(calls).toEqual([]);
    expect(state().panelOpen).toBe(false);
  });

  it("forgets a waiting load before a renderer the user asks for", () => {
    const { handlers, calls } = harness();
    handlers.onRenderMode("flame");
    expect(calls).toEqual(["forget load", "flush", "switch flame"]);
  });

  it("keeps the single view while a renderer is on its way", () => {
    const { handlers, shown } = harness({ pending: "surface" });
    handlers.onPointsViewLayout("four");
    expect(shown).toEqual(["single"]);
  });

  it("shows the chosen layout in Points", () => {
    const { handlers, shown } = harness();
    handlers.onPointsViewLayout("four");
    expect(shown).toEqual(["four"]);
  });
});
