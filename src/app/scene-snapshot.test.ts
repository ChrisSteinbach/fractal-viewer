import { assertValidEvolutionSceneSnapshot } from "./evolution-snapshot-validation";
import { SceneHistory } from "./history";
import { decodeScene, encodeScene, encodeLink } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { decodeImportFile, encodeSceneFile } from "./scene-file";
import { initialState } from "./state-initial";
import { setCustomPalette } from "./state-look";
import { setFinalTransform } from "./state-composition";
import { setNumPoints } from "./state-renderers";
import { setRenderMode } from "./state-view";

function wire(value: unknown): string {
  return "v1=" + Buffer.from(JSON.stringify(value)).toString("base64url");
}

describe.each(["3D", "4D"])("%s document policies", (dimension) => {
  const legacy = {
    transforms: [
      {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        ...(dimension === "4D" ? { w: { position: 0.3 } } : {}),
      },
    ],
    numPoints: 100_000,
    pointSize: 1,
    colorMode: "transform",
    renderStyle: "depthFade",
  };

  it("keeps an old file intact and supplies missing defaults only at portable decode", () => {
    const encoded = wire(legacy);
    expect(decodeImportFile(encodeSceneFile(encoded, 1))).toEqual({
      kind: "scene",
      encoded,
    });
    expect(() => assertValidEvolutionSceneSnapshot(legacy)).toThrow();
    const scene = decodeScene(encoded)!;
    assertValidEvolutionSceneSnapshot(scene);
    expect(scene.transforms[0].w?.position).toBe(
      dimension === "4D" ? 0.3 : undefined,
    );
    const saved = toSnapshot(fromSnapshot(scene, initialState(true)));
    expect(saved).not.toHaveProperty("depthLift");
    expect(encodeLink({ scene: saved, renderMode: "points" })).toBe(
      encodeScene(scene),
    );
  });

  it("clears the previous lens and dormant custom palette when both keys are absent", () => {
    const scene = decodeScene(wire(legacy))!;
    delete scene.finalTransform;
    delete scene.customPalette;
    assertValidEvolutionSceneSnapshot(scene);
    const edited = setCustomPalette(
      setFinalTransform(initialState(true), scene.transforms[0]),
      {
        kind: "ramp",
        entries: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    );
    expect(edited.customPalette).toBeDefined();
    const restored = fromSnapshot(scene, edited);
    expect(restored.finalTransform).toBeUndefined();
    expect(restored.customPalette).toBeUndefined();
    expect(encodeScene(toSnapshot(restored))).toBe(encodeScene(scene));
  });

  it("clamps an out-of-range point count only on the portable path", () => {
    const invalid = { ...decodeScene(wire(legacy))!, numPoints: -1 };
    expect(() => assertValidEvolutionSceneSnapshot(invalid)).toThrow(
      /numPoints/,
    );
    expect(decodeScene(wire(invalid))!.numPoints).toBe(0);
    expect(invalid.numPoints).toBe(-1);
  });

  it("drops a bad composition block on import but refuses that parent for crossover", () => {
    const invalid = { ...decodeScene(wire(legacy))!, schedule: { depth: 1 } };
    expect(() => assertValidEvolutionSceneSnapshot(invalid)).toThrow(
      /schedule/,
    );
    const encoded = wire(invalid);
    expect(decodeImportFile(encodeSceneFile(encoded, 1))).toEqual({
      kind: "scene",
      encoded,
    });
    const decoded = decodeScene(encoded)!;
    expect(decoded.schedule).toBeUndefined();
    assertValidEvolutionSceneSnapshot(decoded);
  });

  it("rejects malformed spatial coordinates through both paths", () => {
    const invalid = {
      ...decodeScene(wire(legacy))!,
      transforms: [{ ...legacy.transforms[0], id: 0, position: [1, 2] }],
    };
    expect(() => assertValidEvolutionSceneSnapshot(invalid)).toThrow(
      /position/,
    );
    expect(decodeImportFile(encodeSceneFile(wire(invalid), 1))).toBeNull();
  });

  it("keeps the active renderer, panel and browser settings outside the restored document", () => {
    const scene = decodeScene(wire(legacy))!;
    const wider = {
      ...scene,
      renderMode: "points",
      panelOpen: false,
      lightMarkers: false,
      linkRenderer: true,
    };
    const before = fromSnapshot(
      wider,
      setRenderMode(initialState(true), "surface"),
    );
    expect(before.renderMode).toBe("surface");
    expect(before.panelOpen).toBe(true);
    expect(before).not.toHaveProperty("lightMarkers");
    expect(before).not.toHaveProperty("linkRenderer");
  });

  it("undoes a point count edit without recording renderer choice", () => {
    const scene = decodeScene(wire(legacy))!;
    const before = setRenderMode(
      fromSnapshot(scene, initialState(true)),
      "surface",
    );
    const history = new SceneHistory();
    history.checkpoint(encodeScene(toSnapshot(before)), false);
    const after = setNumPoints(before, 200_000);
    const step = history.undo(encodeScene(toSnapshot(after)))!;
    expect(step.snapshot).toBe(encodeScene(scene));
    expect(fromSnapshot(decodeScene(step.snapshot)!, after).numPoints).toBe(
      legacy.numPoints,
    );
  });
});
