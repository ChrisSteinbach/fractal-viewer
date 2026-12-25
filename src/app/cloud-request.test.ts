import { pentatope, sierpinskiTetrahedron } from "../fractal/presets";
import { cloudIsNonFlat, documentCloudParams } from "./cloud-request";
import { presetLoadState } from "./preset-load";
import { initialState, morphSystemOf, type AppState } from "./state";

const flat: AppState = {
  ...initialState(false),
  transforms: sierpinskiTetrahedron(),
};

describe("the cloud a scene asks for", () => {
  it("is 4D for 4D maps, and for flat ones that are lifted there", () => {
    expect(cloudIsNonFlat(flat)).toBe(false);
    expect(cloudIsNonFlat({ ...flat, transforms: pentatope() })).toBe(true);
    expect(cloudIsNonFlat({ ...flat, depthLift: { z: 1 } })).toBe(false);
    expect(cloudIsNonFlat({ ...flat, depthLift: { w: 1 } })).toBe(true);
    expect(documentCloudParams({ ...flat, depthLift: { w: 1 } }).fourD).toBe(
      true,
    );
  });

  it.each([
    ["mengerCarve", false],
    ["mengerCarve4", true],
    ["sphairaOrb", false],
    ["sphairaOrb4", true],
  ] as const)("is of the special shape of %s", (preset, fourD) => {
    const state = presetLoadState(flat, preset);
    const request = documentCloudParams(state);
    expect(request.fourD).toBe(fourD);
    expect(request.mengerTwist).toBe(state.mengerTwist ?? null);
    expect(request.sphairahedron).toBe(state.sphairahedron ?? null);
  });

  it("is of a morph's sample in its flight, with the rest of the document", () => {
    const state: AppState = { ...flat, depthLift: { z: 1 } };
    const sample = { ...morphSystemOf(state), transforms: pentatope() };
    const request = documentCloudParams(state, sample);
    expect(request.transforms).toBe(sample.transforms);
    expect(request.depthLift).toBe(state.depthLift);
    expect(request.fourD).toBe(true);
  });
});
