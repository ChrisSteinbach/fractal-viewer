import { createRendererModes } from "./renderer-switch";
import { createGlassSession, type GlassSessionDeps } from "./glass-session";
import { initialState } from "./state-initial";
import type { GlassCompute } from "../glass/glass-compute";

function setup() {
  let resolve!: (device: GlassCompute) => void;
  let reject!: (error: Error) => void;
  const pending = new Promise<GlassCompute>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  let state = initialState(false);
  const modes = createRendererModes({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    trackAutoBackground: vi.fn(),
    renderErrorRecovery: () => () => {},
  });
  const app = {
    get state() {
      return state;
    },
    mode: modes.glass,
    createDevice: () => pending,
    scene: { exitFlameSession: vi.fn(), invalidate: vi.fn() },
    ui: {
      glass: {
        setProgress: vi.fn(),
        setZoomLimited: vi.fn(),
        setEligibility: vi.fn(),
      },
      flashToast: vi.fn(),
    },
    surfaceSession: { fitOwed: false },
    webgpu: { available: false, card: false, askForGlass: vi.fn() },
    guides: { refresh: vi.fn() },
    refreshUi: vi.fn(),
    trackAutoBackground: vi.fn(),
    renderProgress: { restart: vi.fn() },
    goOnWithoutPicture: vi.fn(),
    adaptiveResolution: { rest: vi.fn() },
  };
  const glass = createGlassSession(app as unknown as GlassSessionDeps);
  return { app, glass, resolve, reject, pending };
}
it("leaving before the Glass device arrives releases it without invalidating the next picture", async () => {
  const { app, glass, resolve, pending } = setup();
  glass.glassSession.enter();
  glass.glassSession.exit();
  app.scene.invalidate.mockClear();
  const destroy = vi.fn();
  resolve({ destroy } as unknown as GlassCompute);
  await pending;
  expect(destroy).toHaveBeenCalledOnce();
  expect(app.scene.invalidate).not.toHaveBeenCalled();
  expect(app.state.renderMode).toBe("points");
});
it("an adapter failure wakes the waiting export and returns to Points", async () => {
  const { app, glass, reject, pending } = setup();
  glass.glassSession.enter();
  const error = new Error("lost adapter");
  reject(error);
  await pending.catch(() => undefined);
  expect(app.ui.flashToast).toHaveBeenCalledWith(error.message);
  expect(app.goOnWithoutPicture).toHaveBeenCalledOnce();
  expect(app.webgpu.askForGlass).toHaveBeenCalledOnce();
  expect(app.state.renderMode).toBe("points");
});
it("a late rejection from the previous entry cannot evict its replacement", async () => {
  const { app, glass, reject, pending } = setup();
  glass.glassSession.enter();
  const device = { destroy: vi.fn() } as unknown as GlassCompute;
  const replacement = Promise.resolve(device);
  const create = vi.spyOn(app, "createDevice").mockReturnValue(replacement);
  glass.glassSession.enter();
  reject(new Error("previous device lost"));
  await pending.catch(() => undefined);
  expect(create).toHaveBeenCalledOnce();
  expect(app.state.renderMode).toBe("glass");
  expect(app.ui.flashToast).not.toHaveBeenCalled();
  glass.glassSession.exit();
  expect(device.destroy).toHaveBeenCalledOnce();
});
