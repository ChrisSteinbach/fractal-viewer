import type { SurfaceScene } from "./surface-scene";
import { waitForSurfaceProgramContextLoss } from "./surface-scene-settle";

function context(knownLost = false) {
  const canvas = new EventTarget();
  const scene = {
    host: {
      renderer: {
        domElement: canvas,
        getContext: () => ({ isContextLost: () => knownLost }),
      },
    },
  } as unknown as SurfaceScene;
  return { canvas, wait: () => waitForSurfaceProgramContextLoss.call(scene) };
}

describe("checking the context after a failed program", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("recognizes an already lost context immediately", async () => {
    await expect(context(true).wait()).resolves.toBe(true);
  });

  it("recognizes a loss event delivered after the failure", async () => {
    const { canvas, wait } = context();
    const result = wait();
    vi.advanceTimersByTime(19);
    canvas.dispatchEvent(new Event("webglcontextlost"));
    await expect(result).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets a link failure finish without waiting for a loss indefinitely", async () => {
    const result = context().wait();
    vi.advanceTimersByTime(100);
    await expect(result).resolves.toBe(false);
  });
});
