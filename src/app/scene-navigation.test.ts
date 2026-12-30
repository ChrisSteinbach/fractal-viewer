import { createRendererSwitch, RendererLayout } from "./renderer-switch";
import { SurfaceDoor } from "./surface-door";
import { createSceneNavigation, type NavigationDeps } from "./scene-navigation";
import { PendingLoadHints } from "./load-hints";
import { OpenedLink } from "./opened-link";
import { initialState } from "./state-initial";
import { encodeLink } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import type { CameraPose } from "../view/orbit";
function setup() {
  let state = initialState(false);
  const camera: CameraPose = { target: [0, 0, 0], radius: 7, phi: 1, theta: 2 };
  const scene = { ...toSnapshot(state), camera };
  const app = {
    state: () => state,
    replace: (s) => {
      state = s;
    },
    ui: { flashToast: vi.fn() },
    loadHints: new PendingLoadHints(() => 1),
    openedLink: new OpenedLink(vi.fn()),
    surfaceSession: { opening: false, fitOwed: true },
    currentDocument: () => scene,
    rendererShown: () => state.renderMode,
    cameraPose: () => camera,
    applyCameraPose: vi.fn(),
    applyFourDPose: vi.fn(),
    bounds4: () => null,
    middle: () => [0, 0, 0, 0],
    finishCamera: vi.fn(),
    pushCamera: vi.fn(),
    switchRenderMode: vi.fn(),
    goOnWithoutPicture: vi.fn(),
    stopShows: vi.fn(),
    editSession: { flush: vi.fn(), undo: vi.fn(), redo: vi.fn() },
    random: vi.fn(() => ({
      transforms: state.transforms,
      finalTransform: null,
      symmetry: null,
    })),
    applyEdit: vi.fn((fn: () => void) => fn()),
    loadSceneSnapshot: vi.fn(async () => true),
    copyToClipboard: vi.fn(async () => true),
    baseUrl: () => "https://example.org/",
    addressKey: () => undefined,
    linkRenderer: false,
    savePreference: vi.fn(),
    wait: vi.fn(async () => {
      app.loadHints.clearAll();
    }),
    saveHandoff: vi.fn(),
  } satisfies NavigationDeps;
  return { app, nav: createSceneNavigation(app), scene };
}
it("a link with an authored camera waits for the boot probe and keeps its framing", async () => {
  const { nav, app, scene } = setup();
  nav.boot(
    { fromAddress: true, scene, renderMode: "surface" },
    null,
    Promise.resolve(),
  );
  expect(app.switchRenderMode).not.toHaveBeenCalled();
  expect(app.openedLink.holdsView).toBe(true);
  await Promise.resolve();
  expect(app.switchRenderMode).toHaveBeenCalledWith("surface", {
    by: "link",
    tip: null,
  });
  expect(app.surfaceSession.fitOwed).toBe(false);
});
it("a new scene supersedes a pending link renderer", async () => {
  const { nav, app, scene } = setup();
  nav.boot(
    { fromAddress: true, scene, renderMode: "surface" },
    null,
    Promise.resolve(),
  );
  app.openedLink.close();
  await Promise.resolve();
  expect(app.switchRenderMode).not.toHaveBeenCalled();
});
it("a reload preserves a hand-moved link view and the renderer used before reload", () => {
  const { nav, app, scene } = setup();
  nav.boot(
    { fromAddress: true, scene, renderMode: "surface" },
    { viewHeld: false, renderMode: "flame", surfaceFitOwed: true },
    Promise.resolve(),
  );
  expect(app.openedLink.holdsView).toBe(false);
  expect(app.finishCamera).toHaveBeenCalledBefore(app.pushCamera);
  expect(app.pushCamera).toHaveBeenCalledBefore(app.switchRenderMode);
  expect(app.switchRenderMode).toHaveBeenCalledWith("flame", null);
});
it("waits for the owed landing and flushes before handing off", async () => {
  const { app, nav } = setup();
  app.loadHints.clearAll();
  app.loadHints.willLand("load", true);
  await nav.beforeReload();
  expect(app.wait).toHaveBeenCalledBefore(app.finishCamera);
  expect(app.editSession.flush).toHaveBeenCalledBefore(app.saveHandoff);
});
it("does not arm a renderer or park a camera after a refused link", async () => {
  const { app, nav, scene } = setup();
  app.loadSceneSnapshot.mockResolvedValue(false);
  nav.follow("#" + encodeLink({ scene, renderMode: "solid" }));
  await Promise.resolve();
  expect(app.stopShows).toHaveBeenCalledBefore(app.loadSceneSnapshot);
  expect(app.loadHints.mode).toBeNull();
  expect(app.openedLink.holdsView).toBe(false);
});
it("including a renderer changes only the link", () => {
  const { app, nav, scene } = setup();
  app.state().renderMode = "solid";
  expect(nav.linkToScreen().renderMode).toBe("points");
  nav.handlers.onLinkRendererToggle(true);
  expect(nav.linkToScreen().url).toBe(
    "https://example.org/#" + encodeLink({ scene, renderMode: "solid" }),
  );
  expect(app.savePreference).toHaveBeenCalledWith(true);
});

it.each(["sierpinski", "pentatope"] as const)(
  "a %s preset cancels Surface during an adapter reprobe while Points is still active",
  async (preset) => {
    const { app } = setup();
    let resolve!: (answers: boolean) => void;
    const start = vi.fn();
    const door = new SurfaceDoor({
      webgpu: {
        worthAsking: true,
        askOnce: () =>
          new Promise((done) => {
            resolve = done;
          }),
        heard: vi.fn(),
      },
      renderMode: app.rendererShown,
      start,
      onWaitOver: vi.fn(),
    });
    const setLayout = vi.fn();
    const layout = new RendererLayout(setLayout);
    layout.points = "four";
    const switchRenderMode = createRendererSwitch({
      state: app.state,
      glassRefusal: () => null,
      retryGlass: vi.fn(),
      refuse: vi.fn(),
      stopClip: vi.fn(),
      clearEdits: vi.fn(),
      finishView: vi.fn(),
      layout,
      flame: { restart: vi.fn(), exit: vi.fn() },
      solid: { enter: vi.fn(), exit: vi.fn() },
      glass: { enter: vi.fn(), exit: vi.fn() },
      surface: {
        active: false,
        get opening() {
          return door.waiting;
        },
        supersede: () => door.supersede(),
        enter: (entry) =>
          door.enter({
            mode: "surface",
            opener: null,
            keepCamera: false,
            ...entry,
          }),
        exit: vi.fn(),
      },
    });
    const navigation = createSceneNavigation({ ...app, switchRenderMode });
    switchRenderMode("surface");
    expect(door.waiting).toBe(true);
    navigation.handlers.onPreset(preset);
    expect(door.waiting).toBe(false);
    resolve(true);
    await Promise.resolve();
    expect(start).not.toHaveBeenCalled();
    expect(setLayout).toHaveBeenLastCalledWith("four");
  },
);

it("Surprise Me first returns to Points and rolls one replacement", () => {
  const { nav, app } = setup();
  nav.handlers.onSurprise();
  expect(app.switchRenderMode).toHaveBeenCalledWith("points");
  expect(app.switchRenderMode).toHaveBeenCalledBefore(app.applyEdit);
  expect(app.applyEdit).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function),
    "always",
    undefined,
  );
  expect(app.random).toHaveBeenCalledOnce();
});
it("Drift passes its duration through the same replacement", () => {
  const { nav, app } = setup();
  nav.roll(2400);
  expect(app.applyEdit).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function),
    "always",
    2400,
  );
  expect(app.random).toHaveBeenCalledOnce();
});
