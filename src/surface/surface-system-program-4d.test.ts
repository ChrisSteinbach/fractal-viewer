import { presetTransforms } from "../examples/presets-catalog";
import {
  surfaceMaterialsWithin,
  surfaceSlotMaterials,
} from "../distance/surface-slots";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";

describe("surfaceMaterialsWithin", () => {
  it("keeps the WebGL tracer classic for the 4D Hyper-Menger Sponge's 48 metal parts", () => {
    const transforms = presetTransforms("hyperMenger").map((t) => ({
      ...t,
      finish: { metalness: 1 },
    }));
    const materials = surfaceSlotMaterials(
      transforms,
      transforms.map((_, baseIndex) => ({ baseIndex })),
    );
    expect(materials?.slots).toHaveLength(48);
    expect(surfaceMaterialsWithin(materials, SURFACE4_MAX_MAPS)).toBeNull();
  });
});
