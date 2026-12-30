import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import {
  createSurfaceLightingHandlers,
  type SurfaceLightingDeps,
} from "./surface-lighting-handlers";
import type { AppState } from "./state-model";
import { initialState } from "./state-initial";

/** The lighting handlers over a live Surface session, or none. */
function harness(options: { surface?: boolean; compute?: boolean } = {}) {
  let state: AppState = initialState(true);
  const calls: string[] = [];
  const note = (call: string) => () => void calls.push(call);
  const deps: SurfaceLightingDeps = {
    state: () => state,
    replace: (next) => {
      state = next;
    },
    scene: {
      camera: { aspect: 2 } as never,
      invalidate: note("invalidate"),
      surface: {
        setSurfaceExposure: note("develop"),
        setSurfaceParams: note("quick pictures"),
        surfaceRealLight: false,
      },
    },
    ui: { updateLabels: () => {} },
    surfaceActive: () => options.surface ?? true,
    surfaceSession: {
      enter: note("new session"),
      facts: { computeForRealLight: false } as never,
    },
    surfaceFrames: {
      relight: note("relight"),
      compute: { renderer: options.compute ? ({} as never) : null } as never,
      previews: true,
      skipPreview: note("skip preview"),
    },
    webgpuAvailable: () => true,
    lightGuides: { refresh: () => {}, setOverRenders: () => {} },
    loadHints: { armMode: () => {}, armReadyMade: () => {} },
    loadSceneSnapshot: async () => true,
    updateViewerPrefs: () => {},
    stopShows: () => {},
    beginEdit: () => {},
    flush: note("flush"),
  };
  return {
    handlers: createSurfaceLightingHandlers(deps),
    calls,
    state: () => state,
  };
}

const rig = DEFAULT_SURFACE_LIGHTING;

describe("createSurfaceLightingHandlers", () => {
  it("starts a new session when a rig appears", () => {
    const { handlers, calls } = harness();
    handlers.onSurfaceLighting(rig, "input");
    expect(calls).toEqual(["new session"]);
  });

  it("only develops the picture again when the exposure alone moves", () => {
    const { handlers, calls } = harness();
    handlers.onSurfaceLighting(rig, "input");
    calls.length = 0;
    handlers.onSurfaceLighting({ ...rig, exposure: 1 }, "commit");
    expect(calls).toEqual(["develop", "flush"]);
  });

  it("moves to the compute engine when Real light needs it", () => {
    const { handlers, calls } = harness();
    handlers.onSurfaceRealLight({}, "input");
    expect(calls).toEqual(["new session"]);
  });

  it("relights the session that already runs on compute", () => {
    const { handlers, calls } = harness({ compute: true });
    handlers.onSurfaceRealLight({}, "input");
    expect(calls).toEqual(["relight"]);
  });

  it("shows quick pictures while the mist moves", () => {
    const { handlers, calls } = harness({ compute: true });
    handlers.onSurfaceRealLight({ mist: 0.2 }, "input");
    calls.length = 0;
    handlers.onSurfaceRealLight({ mist: 0.4 }, "input");
    expect(calls).toEqual(["quick pictures"]);
  });

  it("edits the document without touching a renderer that is off", () => {
    const { handlers, calls, state } = harness({ surface: false });
    handlers.onSurfaceLighting(rig, "input");
    expect(state().surface.lighting).toBeDefined();
    expect(calls).toEqual([]);
  });

  it("finishes the picture at once when previews are turned off", () => {
    const { handlers, calls } = harness();
    handlers.onSurfacePreviewToggle(false);
    expect(calls).toEqual(["skip preview"]);
  });
});
