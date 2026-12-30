import { pentatope } from "../fractal/presets-flakes";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import { SceneCollection } from "./collection";
import { assertValidEvolutionSceneSnapshot } from "./evolution-snapshot-validation";
import { SceneHistory } from "./history";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import { setSurfaceLighting, setSurfaceRealLight } from "./state-renderers";
import type { AppState } from "./state-model";
import { TimelineStore } from "./timeline";

function payload(encoded: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(encoded.slice(3), "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

function withRealLight(raw: unknown): string {
  const value = payload(encodeScene(toSnapshot(initialState(false))));
  (value.surface as Record<string, unknown>).realLight = raw;
  return (
    "v1=" + Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
  );
}

const in4D = (state: AppState): AppState => ({
  ...state,
  transforms: pentatope(),
});

describe("the real light setting of a scene", () => {
  it("is absent from every scene that never switched it on", () => {
    const state = initialState(false);
    const encoded = encodeScene(toSnapshot(state));

    expect(payload(encoded).surface).not.toHaveProperty("realLight");
    expect(decodeScene(encoded)?.surface).not.toHaveProperty("realLight");
    const offAgain = setSurfaceRealLight(
      setSurfaceRealLight(state, { exposure: 1 }),
      undefined,
    );
    expect(encodeScene(toSnapshot(offAgain))).toBe(encoded);
  });

  it.each([
    ["3D", (state: AppState) => state],
    ["4D", in4D],
  ])("survives a link in %s, whatever is set", (_, dress) => {
    for (const realLight of [
      {},
      { exposure: -1.25 },
      { mist: 0.3 },
      { exposure: 1, mist: 1 },
      { blur: 0 },
      { mist: 0.1, blur: 0.04 },
    ]) {
      const state = setSurfaceRealLight(dress(initialState(false)), realLight);
      const decoded = decodeScene(encodeScene(toSnapshot(state)));

      expect(decoded?.surface.realLight).toEqual(realLight);
      expect(() => assertValidEvolutionSceneSnapshot(decoded)).not.toThrow();
      expect(
        fromSnapshot(decoded!, initialState(false)).surface.realLight,
      ).toEqual(realLight);
    }
  });

  it("clears when a scene without it is loaded over one with it", () => {
    const base = setSurfaceRealLight(initialState(false), {});
    const restored = fromSnapshot(toSnapshot(initialState(false)), base);
    expect(restored.surface).not.toHaveProperty("realLight");
  });

  it.each([
    [true],
    [null],
    [[]],
    [{ exposure: "2" }],
    [{ exposure: null }],
    [{ mist: "thick" }],
    [{ mist: null }],
    [{ blur: "soft" }],
    [{ blur: null }],
  ])("refuses a link whose block is %j", (raw) => {
    expect(decodeScene(withRealLight(raw))).toBeNull();
  });

  it.each([
    ["thicker than there is", 7, { mist: 1 }],
    ["thinner than none", -1, {}],
    ["none", 0, {}],
  ])("reads a mist %s as the nearest there is", (_, mist, realLight) => {
    const decoded = decodeScene(withRealLight({ mist }));
    expect(decoded?.surface.realLight).toEqual(realLight);
  });

  it.each([
    ["stronger than there is", 7, 0.05],
    ["weaker than none", -1, 0],
  ])("reads a blur %s as the nearest there is", (_, blur, nearest) => {
    const decoded = decodeScene(withRealLight({ blur }));
    expect(decoded?.surface.realLight).toEqual({ blur: nearest });
  });

  it("stays clear in a link that carries the mist removed long ago", () => {
    const value = payload(
      encodeScene(
        toSnapshot(
          setSurfaceLighting(initialState(false), DEFAULT_SURFACE_LIGHTING),
        ),
      ),
    );
    const surface = value.surface as Record<string, Record<string, unknown>>;
    surface.lighting.medium = { density: 0.2, anisotropy: 0.3 };
    surface.realLight = {};
    const decoded = decodeScene(
      "v1=" + Buffer.from(JSON.stringify(value), "utf8").toString("base64url"),
    );

    expect(decoded?.surface.realLight).toEqual({});
    expect(decoded?.surface.lighting).not.toHaveProperty("medium");
  });

  it("comes back from undo, the Collection and the Timeline", () => {
    const off = encodeScene(toSnapshot(initialState(false)));
    const on = encodeScene(
      toSnapshot(setSurfaceRealLight(initialState(false), { exposure: 0.5 })),
    );
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const history = new SceneHistory();
    history.checkpoint(on, false);
    new SceneCollection({ storage }).add(on, "", "surface");
    new TimelineStore({ storage }).add(on, "", "surface");

    for (const saved of [
      history.undo(off)!.snapshot,
      new SceneCollection({ storage }).all()[0].encoded,
      new TimelineStore({ storage }).all()[0].encoded,
    ]) {
      expect(decodeScene(saved)?.surface.realLight).toEqual({ exposure: 0.5 });
    }
  });
});
