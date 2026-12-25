import { SURFACE_REPROBE_MIN_AGE_MS } from "./surface-compute-reprobe";
import { WebgpuAccess } from "./webgpu-access";

/** A browser whose graphics card answers as `answers` says, one question after
 * the other, and then as it did last. */
function setUp({
  answers = [true],
  supported = true,
  refused = false,
}: { answers?: boolean[]; supported?: boolean; refused?: boolean } = {}) {
  let now = 1_000;
  const app = {
    supported: () => supported,
    askCard: vi.fn(() =>
      Promise.resolve(answers.length > 1 ? answers.shift()! : answers[0]),
    ),
    now: () => now,
    onSurfaceChanged: vi.fn(),
    onGlassChanged: vi.fn(),
  };
  return {
    app,
    webgpu: new WebgpuAccess(app, refused),
    wait: (ms: number) => {
      now += ms;
    },
  };
}

/** The questions as the page starts are spread over some time. */
async function start(webgpu: WebgpuAccess) {
  const asked = webgpu.askAtStart();
  await vi.runAllTimersAsync();
  await asked;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("whether the page may draw on WebGPU", () => {
  it("is open to Surface and Glass where a card answers", async () => {
    const { webgpu, app } = setUp();
    await start(webgpu);
    expect(webgpu).toMatchObject({
      available: true,
      card: true,
      refusal: null,
    });
    expect(app.onSurfaceChanged).not.toHaveBeenCalled();
  });

  it("is closed to both where none does, and both are told", async () => {
    const { webgpu, app } = setUp({ answers: [false] });
    await start(webgpu);
    expect(webgpu).toMatchObject({
      available: false,
      card: false,
      refusal: "unavailable",
    });
    expect(app.onSurfaceChanged).toHaveBeenCalledTimes(1);
    expect(app.onGlassChanged).toHaveBeenCalledTimes(1);
  });

  it("waits for a card that is slower than the page", async () => {
    const { webgpu } = setUp({ answers: [false, true] });
    await start(webgpu);
    expect(webgpu).toMatchObject({ available: true, card: true });
  });

  it("asks nothing in a browser without WebGPU", async () => {
    const { webgpu, app } = setUp({ supported: false });
    await start(webgpu);
    expect(webgpu).toMatchObject({ available: false, card: false });
    expect(webgpu.worthAsking).toBe(false);
    expect(app.askCard).not.toHaveBeenCalled();
  });

  it("stays closed to Surface alone where the address says so", async () => {
    const { webgpu, wait } = setUp({ refused: true });
    await start(webgpu);
    wait(SURFACE_REPROBE_MIN_AGE_MS + 1);
    webgpu.heard(true);
    expect(webgpu).toMatchObject({
      available: false,
      card: true,
      refusal: "flag",
      worthAsking: false,
    });
  });

  it("opens again when a card answers later, and says so", async () => {
    const { webgpu, app, wait } = setUp({ answers: [false] });
    await start(webgpu);
    expect(webgpu.worthAsking).toBe(false);
    wait(SURFACE_REPROBE_MIN_AGE_MS + 1);
    expect(webgpu.worthAsking).toBe(true);
    webgpu.heard(true);
    expect(webgpu.available).toBe(true);
    expect(app.onSurfaceChanged).toHaveBeenCalledTimes(2);
  });

  it("does not ask again at once when the answer is no again", async () => {
    const { webgpu, wait } = setUp({ answers: [false] });
    await start(webgpu);
    wait(SURFACE_REPROBE_MIN_AGE_MS + 1);
    webgpu.heard(false);
    expect(webgpu.worthAsking).toBe(false);
  });

  it("stays closed for good after a card has died", async () => {
    const { webgpu, wait } = setUp();
    await start(webgpu);
    webgpu.failed("failed");
    wait(SURFACE_REPROBE_MIN_AGE_MS + 1);
    webgpu.heard(true);
    expect(webgpu).toMatchObject({
      available: false,
      refusal: "failed",
      worthAsking: false,
    });
  });
});
