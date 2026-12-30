import type { SavedScene } from "./collection";
import {
  DRIFT_DWELL_MS,
  DRIFT_MORPH_MS,
  DRIFT_RENDER_LINGER_MS,
} from "./drift";
import { DriftPlayback } from "./drift-playback";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import type { Preset } from "../examples/presets-catalog";
import { initialState } from "./state-initial";

const saved = (
  id: string,
  preset: Preset,
  change: Partial<SavedScene> = {},
): SavedScene => ({
  id,
  encoded: encodeScene(
    toSnapshot(presetLoadState(initialState(false), preset)),
  ),
  thumbnail: "",
  createdAt: 0,
  ...change,
});
const three = () => [
  saved("a", "default"),
  saved("b", "pentatope"),
  saved("c", "menger"),
];

/** Shows of `scenes`, at 0 ms. */
function setUp(scenes: SavedScene[] = three()) {
  let t = 0;
  vi.spyOn(performance, "now").mockImplementation(() => t);
  const said: string[] = [];
  const release = vi.fn();
  const app = {
    scenes,
    reducedMotion: false,
    rendering: false,
    meshes: vi.fn<(encoded: readonly string[]) => Promise<(() => void) | null>>(
      () => Promise.resolve(release),
    ),
  };
  const drift = new DriftPlayback({
    reducedMotion: () => app.reducedMotion,
    collection: {
      all: () => app.scenes,
      get size() {
        return app.scenes.length;
      },
      after: (id) =>
        app.scenes[
          (app.scenes.findIndex((s) => s.id === id) + 1) % app.scenes.length
        ] ?? null,
    },
    holdMeshes: app.meshes,
    rendering: () => app.rendering,
    roll: (ms) => {
      said.push(`rolls in ${ms} at ${t}`);
      // Every load ends a show, but for the show's own.
      drift.stop({ notify: true });
    },
    load: (scene, ms, mode) => {
      said.push(
        `${scene.transforms.length} maps in ${ms}, ${mode ?? "points"}`,
      );
      drift.stop({ notify: true });
    },
    onStart: (source) => said.push(`${source} starts`),
    onStopped: (notify) => said.push(`stops ${notify}`),
  });
  return {
    app,
    drift,
    release,
    said,
    /** Frames of the page, ten a second, up to `ms`. */
    until(ms: number) {
      for (; t < ms;) {
        t = Math.min(ms, t + 100);
        drift.tick();
      }
    },
  };
}
const LEG = DRIFT_MORPH_MS + DRIFT_DWELL_MS;

afterEach(() => vi.restoreAllMocks());

describe("Drift", () => {
  it("rolls one system after another until it is stopped", () => {
    const { drift, said, until } = setUp();

    drift.toggle();
    until(DRIFT_DWELL_MS + LEG);
    expect(said).toEqual([
      "random starts",
      `rolls in ${DRIFT_MORPH_MS} at ${DRIFT_DWELL_MS}`,
      `rolls in ${DRIFT_MORPH_MS} at ${DRIFT_DWELL_MS + LEG}`,
    ]);
    drift.toggle();
    until(10 * LEG);

    // The user looks at the button that stopped it.
    expect(said.slice(3)).toEqual(["stops false"]);
  });

  it("does not start where less motion is wished for, and ends when it is", () => {
    const { app, drift, said, until } = setUp();
    app.reducedMotion = true;
    drift.toggle();
    expect(said).toEqual([]);

    app.reducedMotion = false;
    drift.toggle();
    app.reducedMotion = true;
    until(DRIFT_DWELL_MS);

    expect(said).toEqual(["random starts", "stops false"]);
  });

  it("ends with an edit, which says so", () => {
    const { drift, said } = setUp();
    drift.toggle();
    drift.stop({ notify: true });
    expect(said.at(-1)).toBe("stops true");
  });

  it("ends when a renderer opens", () => {
    const { drift, said } = setUp();
    drift.toggle();
    drift.rendererOpens();
    expect(said.at(-1)).toBe("stops false");
  });

  it("does not care for the collection", () => {
    const { drift, said } = setUp();
    drift.toggle();
    drift.collectionChanges();
    expect(said).toEqual(["random starts"]);
  });
});

describe("the collection's show", () => {
  it("goes through the saved scenes in their renderers, over and over", async () => {
    const { drift, said, until } = setUp([
      saved("a", "default"),
      saved("b", "pentatope", { mode: "flame" }),
    ]);

    await drift.playCollection();
    until(DRIFT_DWELL_MS + 2 * LEG);

    expect(said).toEqual([
      "collection starts",
      `4 maps in ${DRIFT_MORPH_MS}, points`,
      `5 maps in ${DRIFT_MORPH_MS}, flame`,
      `4 maps in ${DRIFT_MORPH_MS}, points`,
    ]);
  });

  it("starts from the first one every time", async () => {
    const { drift, said, until } = setUp();
    await drift.playCollection();
    until(DRIFT_DWELL_MS);
    drift.toggle();
    said.length = 0;

    await drift.playCollection();
    until(2 * DRIFT_DWELL_MS);

    expect(said).toEqual([
      "collection starts",
      `4 maps in ${DRIFT_MORPH_MS}, points`,
    ]);
  });

  it("ends when there is nothing to play", async () => {
    const { app, drift, said, until } = setUp();
    await drift.playCollection();
    app.scenes = [];
    until(DRIFT_DWELL_MS);
    expect(said.slice(1)).toEqual(["stops false"]);
  });

  it("waits for a renderer's picture, and a moment longer", async () => {
    const { drift, said, until } = setUp();
    await drift.playCollection();
    drift.rendererOpens();
    until(5 * LEG);
    expect(said).toHaveLength(1);

    drift.pictureFinished();
    until(5 * LEG + DRIFT_RENDER_LINGER_MS - 100);
    expect(said).toHaveLength(1);
    until(5 * LEG + DRIFT_RENDER_LINGER_MS);

    expect(said).toHaveLength(2);
  });

  it("goes on in Points when the renderer has gone", async () => {
    const { drift, said, until } = setUp();
    await drift.playCollection();
    drift.rendererOpens();
    until(5 * LEG);

    drift.pointsShown();
    until(5 * LEG + DRIFT_DWELL_MS - 100);
    expect(said).toHaveLength(1);
    until(5 * LEG + DRIFT_DWELL_MS);

    expect(said).toHaveLength(2);
  });

  it("gives the picture that it starts on its time", async () => {
    const { app, drift, said, until } = setUp();
    app.rendering = true;
    await drift.playCollection();
    until(5 * LEG);
    expect(said).toHaveLength(1);

    drift.pictureFinished();
    until(6 * LEG);

    expect(said.length).toBeGreaterThan(1);
  });

  it("is not hurried by a picture that nobody waits for", async () => {
    const { drift, said, until } = setUp();
    await drift.playCollection();
    until(100);
    drift.pictureFinished();
    drift.pointsShown();
    until(DRIFT_DWELL_MS - 100);
    expect(said).toHaveLength(1);
  });

  it("ends when the collection changes, and says so", async () => {
    const { drift, said } = setUp();
    await drift.playCollection();
    drift.collectionChanges();
    expect(said.at(-1)).toBe("stops true");
  });

  it("keeps what its scenes need until it ends", async () => {
    const { app, drift, release } = setUp();
    await drift.playCollection();
    expect(app.meshes).toHaveBeenCalledWith(
      app.scenes.map(({ encoded }) => encoded),
    );
    expect(release).not.toHaveBeenCalled();
    drift.stop();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("lets go of it when it is started once more", async () => {
    const { drift, release } = setUp();
    await drift.playCollection();
    await drift.playCollection();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (s: ReturnType<typeof setUp>) => void]>([
    ["is empty", ({ app }) => (app.scenes = [])],
    ["may not move", ({ app }) => (app.reducedMotion = true)],
  ])("asks for nothing when it %s", async (_, set) => {
    const run = setUp();
    set(run);
    await run.drift.playCollection();
    expect(run.app.meshes).not.toHaveBeenCalled();
    expect(run.said).toEqual([]);
  });

  it.each<[string, (s: ReturnType<typeof setUp>) => void]>([
    ["has another scene", ({ app }) => app.scenes.push(saved("d", "default"))],
    ["is empty", ({ app }) => (app.scenes = [])],
    ["may not move", ({ app }) => (app.reducedMotion = true)],
  ])("does not start when the collection %s by then", async (_, meanwhile) => {
    const run = setUp();
    const started = run.drift.playCollection();
    meanwhile(run);
    await started;
    expect(run.release).toHaveBeenCalledTimes(1);
    expect(run.said).toEqual([]);
  });

  it("does not start when something is missing", async () => {
    const { app, drift, said } = setUp();
    app.meshes.mockResolvedValue(null);
    await drift.playCollection();
    expect(said).toEqual([]);
  });
});
