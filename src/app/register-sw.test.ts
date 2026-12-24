import { registerServiceWorker } from "./register-sw";

/** A first visit to a site without isolation headers: nothing controls the
 * page yet. `takeOver` is the moment the new service worker does. */
function firstVisit() {
  const reload = vi.fn();
  let takeOver: () => void = () => {};
  vi.stubEnv("DEV", false);
  vi.stubGlobal("sessionStorage", {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  vi.stubGlobal("window", {
    crossOriginIsolated: false,
    isSecureContext: true,
    location: { reload },
  });
  vi.stubGlobal("navigator", {
    serviceWorker: {
      controller: null,
      addEventListener: (_type: string, listener: () => void) => {
        takeOver = listener;
      },
      register: () => new Promise(() => {}),
    },
  });
  return { reload, takeOver: () => takeOver() };
}

/** Long enough for everything that is not waiting for something. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the one reload of a first visit", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("waits until the app is ready for it", async () => {
    const { reload, takeOver } = firstVisit();
    let ready: () => void = () => {};
    registerServiceWorker({
      onBeforeIsolationReload: () =>
        new Promise((resolve) => {
          ready = resolve;
        }),
    });

    takeOver();
    await settled();
    expect(reload).not.toHaveBeenCalled();

    ready();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("comes all the same when the app fails to get ready", async () => {
    const { reload, takeOver } = firstVisit();
    registerServiceWorker({
      onBeforeIsolationReload: () => Promise.reject(new Error("no storage")),
    });

    takeOver();
    await settled();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
