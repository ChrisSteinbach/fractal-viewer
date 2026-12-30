import { pentatope } from "../fractal/presets-flakes";
import type { Vec3 } from "../fractal/vec";
import { assertValidEvolutionSceneSnapshot } from "./evolution-snapshot-validation";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import {
  cloneSurfaceParams,
  setSurfaceDepthOfField,
  setSurfaceFocus,
} from "./state-renderers";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";

const surfaceOnTheWire = (state: AppState): Record<string, unknown> => {
  const encoded = encodeScene(toSnapshot(state)).slice(3);
  const text = Buffer.from(encoded, "base64url").toString("utf8");
  return (JSON.parse(text) as { surface: Record<string, unknown> }).surface;
};

const withFocus = (raw: unknown): string => {
  const encoded = encodeScene(toSnapshot(initialState(false))).slice(3);
  const text = Buffer.from(encoded, "base64url").toString("utf8");
  const value = JSON.parse(text) as { surface: Record<string, unknown> };
  value.surface.focus = raw;
  return "v1=" + Buffer.from(JSON.stringify(value)).toString("base64url");
};

describe("the place a scene is sharp at", () => {
  it("is absent from every scene where nobody picked one", () => {
    const state = setSurfaceDepthOfField(initialState(false), true);

    expect(surfaceOnTheWire(state)).not.toHaveProperty("focus");
    const back = setSurfaceFocus(setSurfaceFocus(state, [1, 2, 3]), undefined);
    expect(encodeScene(toSnapshot(back))).toBe(encodeScene(toSnapshot(state)));
  });

  it.each([
    ["3D", (state: AppState) => state],
    [
      "4D",
      (state: AppState): AppState => ({ ...state, transforms: pentatope() }),
    ],
  ])("survives a link in %s to the last digit", (_, dress) => {
    // A camera that is 1e-9 away from what it looks at needs all of them.
    const place: Vec3 = [0.123456789012345, -1e-9, 2.5000000000001];
    const state = setSurfaceFocus(dress(initialState(false)), place);

    const decoded = decodeScene(encodeScene(toSnapshot(state)))!;

    expect(decoded.surface.focus).toEqual(place);
    expect(() => assertValidEvolutionSceneSnapshot(decoded)).not.toThrow();
    const restored = fromSnapshot(decoded, initialState(false));
    expect(restored.surface.focus).toEqual(place);
  });

  it("is kept while the blur is off", () => {
    const picked = setSurfaceFocus(
      setSurfaceDepthOfField(initialState(false), true),
      [1, 2, 3],
    );

    const off = setSurfaceDepthOfField(picked, false);

    expect(off.surface.focus).toEqual([1, 2, 3]);
  });

  it("clears when a scene without one is loaded over one with it", () => {
    const base = setSurfaceFocus(initialState(false), [1, 2, 3]);

    const restored = fromSnapshot(toSnapshot(initialState(false)), base);

    expect(restored.surface).not.toHaveProperty("focus");
  });

  it.each([[true], [[1, 2]], [[1, 2, 3, 4]], [[1, "2", 3]], [[1, null, 3]]])(
    "is the centre of the shape in a link that says %j",
    (raw) => {
      expect(decodeScene(withFocus(raw))!.surface).not.toHaveProperty("focus");
    },
  );

  it("is not shared between two copies of the settings", () => {
    const { surface } = setSurfaceFocus(initialState(false), [1, 2, 3]);

    const copy = cloneSurfaceParams(surface);
    copy.focus![0] = 9;

    expect(surface.focus).toEqual([1, 2, 3]);
  });
});
