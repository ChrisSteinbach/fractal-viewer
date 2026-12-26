import { createRendererSwitch } from "./renderer-switch";
import { initialState, setRenderMode, type RenderMode } from "./state";
import { presetLoadState } from "./preset-load";
import { SurfaceDoor, type SurfaceEntry } from "./surface-door";

function setup(mode: RenderMode = "points") {
  let state = setRenderMode(initialState(false), mode);
  const events: string[] = [];
  let owner: RenderMode = mode;
  let answer!: (answer: boolean) => void;
  const start = vi.fn(({ mode }: SurfaceEntry) => {
    owner = "surface";
    state = setRenderMode(state, mode);
  });
  const door = new SurfaceDoor({
    webgpu: {
      worthAsking: true,
      askOnce: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      heard: vi.fn(),
    },
    renderMode: () => state.renderMode,
    start,
    onWaitOver: vi.fn(),
  });
  function exit(renderer: RenderMode) {
    events.push("exit " + renderer);
    owner = "points";
    state = setRenderMode(state, "points");
  }
  const deps = {
    state: () => state,
    glassRefusal: vi.fn((): string | null => null),
    retryGlass: vi.fn(),
    refuse: vi.fn(),
    stopClip: vi.fn(),
    clearEdits: vi.fn(),
    finishView: () => events.push("finish view"),
    pointsLayout: () => "four" as const,
    setLayout: (layout: string) => events.push(layout),
    flame: { restart: () => events.push("freeze"), exit: () => exit("flame") },
    solid: { enter: vi.fn(), exit: () => exit("solid") },
    glass: { enter: vi.fn(), exit: () => exit("glass") },
    surface: {
      get active() {
        return owner === "surface";
      },
      get opening() {
        return door.waiting;
      },
      supersede: () => door.supersede(),
      enter: (entry: Partial<SurfaceEntry> = {}) =>
        door.enter({
          mode: "surface",
          opener: null,
          keepCamera: false,
          ...entry,
        }),
      exit: () => exit("surface"),
    },
  };
  return {
    deps,
    start,
    events,
    request: createRendererSwitch(deps),
    answer: async () => {
      answer(true);
      await Promise.resolve();
    },
    exact: (preset: "glassPearls" | "glassPearls4") => {
      state = presetLoadState(state, preset);
    },
  };
}

it("leaves an in-place Surface restart alone when its lit button is pressed", async () => {
  const { deps, request, answer, start } = setup("surface");
  deps.surface.enter({ keepCamera: true });
  request("surface");
  await answer();
  expect(start).toHaveBeenCalledWith(
    expect.objectContaining({ keepCamera: true }),
  );
});
it("finishes the live view and restores single projection after exit before Flame freezes it", () => {
  const { events, request } = setup("solid");
  request("flame");
  expect(events).toEqual(["finish view", "exit solid", "single", "freeze"]);
});
it("retries an unavailable Glass adapter without disturbing the current picture", () => {
  const { events, request, deps } = setup("solid");
  deps.glassRefusal.mockReturnValue("unavailable");
  request("glass");
  expect(events).toEqual([]);
  expect(deps.refuse).toHaveBeenCalledWith("unavailable", null);
  expect(deps.retryGlass).toHaveBeenCalledOnce();
});
it("uses the rounded Glass session for an ordinary cloud", () => {
  const { request, deps } = setup();
  request("glass");
  expect(deps.glass.enter).toHaveBeenCalledOnce();
  expect(deps.surface.opening).toBe(false);
});
it.each(["glassPearls", "glassPearls4"] as const)(
  "routes %s through Surface and returns to Four after a refused Flame switch",
  async (preset) => {
    const { events, request, deps, answer, start, exact } = setup();
    exact(preset);
    const opener = { by: "link" as const, tip: null };
    request("glass", opener);
    await answer();
    expect(start).toHaveBeenCalledWith({
      mode: "glass",
      opener,
      keepCamera: false,
    });
    expect(deps.glass.enter).not.toHaveBeenCalled();
    request("flame");
    expect(deps.refuse).toHaveBeenCalledOnce();
    expect(deps.state().renderMode).toBe("glass");
    request("points");
    expect(events).toEqual(["finish view", "single", "exit surface", "four"]);
  },
);
