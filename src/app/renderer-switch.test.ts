import {
  createRendererModes,
  createRendererSwitch,
  RendererLayout,
} from "./renderer-switch";
import { initialState } from "./state-initial";
import type { RenderMode } from "./state-model";
import { presetLoadState } from "./preset-load";
import { SurfaceDoor, type SurfaceEntry } from "./surface-door";

function setup(mode: RenderMode = "points") {
  let state = initialState(false);
  const recovered = vi.fn();
  const modes = createRendererModes({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    trackAutoBackground: vi.fn(),
    renderErrorRecovery: () => recovered,
  });
  if (mode === "surface") modes.surface.activate(mode);
  else if (mode !== "points") modes[mode].activate();
  const events: string[] = [];
  let answer!: (answer: boolean) => void;
  const start = vi.fn(({ mode }: SurfaceEntry) => {
    modes.surface.activate(mode);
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
  function exit(renderer: Exclude<RenderMode, "points">) {
    events.push("exit " + renderer);
    modes[renderer].leave();
  }
  const layout = new RendererLayout((value) => events.push(value));
  layout.points = "four";
  const deps = {
    state: () => state,
    glassRefusal: vi.fn((): string | null => null),
    retryGlass: vi.fn(),
    refuse: vi.fn(),
    stopClip: vi.fn(),
    clearEdits: vi.fn(),
    finishView: () => events.push("finish view"),
    layout,
    flame: { restart: () => events.push("freeze"), exit: () => exit("flame") },
    solid: { enter: vi.fn(), exit: () => exit("solid") },
    glass: { enter: vi.fn(), exit: () => exit("glass") },
    surface: {
      get active() {
        return modes.surface.active;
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
    modes,
    recovered,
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

it("a late rounded Glass release cannot close exact Glass, or the reverse", () => {
  const { modes, deps } = setup("glass");
  modes.surface.activate("glass");
  expect(modes.glass.leave()).toBe(false);
  expect(deps.state().renderMode).toBe("glass");
  modes.glass.activate();
  expect(modes.surface.leave()).toBe(false);
  expect(deps.state().renderMode).toBe("glass");
  expect(modes.glass.leave()).toBe(true);
  expect(deps.state().renderMode).toBe("points");
});

it("a stale worker exit leaves the replacement and its background alone", () => {
  let state = initialState(false);
  const trackAutoBackground = vi.fn();
  const modes = createRendererModes({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    trackAutoBackground,
    renderErrorRecovery: () => () => {},
  });
  modes.solid.activate();
  modes.flame.activate();
  expect(modes.solid.leave()).toBe(false);
  expect(state.renderMode).toBe("flame");
  expect(trackAutoBackground).toHaveBeenCalledTimes(2);
});

it("keeps the failure through a fallback and a stale frame until its replacement draws", () => {
  const { modes, recovered } = setup("surface");
  modes.surface.leave();
  modes.flame.activate();
  modes.surface.ready();
  expect(recovered).not.toHaveBeenCalled();

  modes.flame.ready();
  modes.flame.ready();
  expect(recovered).toHaveBeenCalledOnce();
});

it("returns to Four when a refused worker request cancels a pending tracer", async () => {
  const { request, exact, answer, start, events } = setup();
  exact("glassPearls4");
  request("glass");
  request("solid");
  await answer();
  expect(start).not.toHaveBeenCalled();
  expect(events.at(-1)).toBe("four");
});
