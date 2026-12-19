import { PRESET_SPHERE_INVERSIONS } from "../fractal/presets";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import {
  SPHERE_INVERSION_GLASS_MAX_DEPTH,
  glassUsesExactSpheres,
  sphereInversionGlassMaterials,
} from "./surface-optics-backend";

describe("exact Glass for sphere inversion", () => {
  it("uses the formula skin for the two cut-shell Vaults and exact transport for the other presets", () => {
    const formula = Object.entries(PRESET_SPHERE_INVERSIONS)
      .filter(([, factory]) => !glassUsesExactSpheres(factory()))
      .map(([name]) => name);
    expect(formula).toEqual(["inversionVault", "inversionVault4"]);
  });

  it("admits reviewed depths for ball and shell seeds in both dimensions", () => {
    for (const arrangement of [
      "oct6",
      "cross8",
      "tess16",
      "cell24",
      "cell600",
    ]) {
      expect(
        glassUsesExactSpheres({
          arrangement,
          seed: { kind: "shell" },
          depth: SPHERE_INVERSION_GLASS_MAX_DEPTH,
        }),
      ).toBe(true);
      expect(
        glassUsesExactSpheres({
          arrangement,
          depth: SPHERE_INVERSION_GLASS_MAX_DEPTH + 1,
        }),
      ).toBe(false);
    }
  });

  it("preserves authored optical media and supplies dielectric defaults without editing the document", () => {
    const authored: SphereInversionAuthored = {
      arrangement: "oct6",
      materials: [{ finish: { metalness: 1 } }],
    };
    const glass = sphereInversionGlassMaterials(authored);
    expect(glass.materials).toEqual([
      { finish: { metalness: 1 }, optics: { model: "dielectric" } },
    ]);
    expect(authored.materials).toEqual([{ finish: { metalness: 1 } }]);
    expect(sphereInversionGlassMaterials(glass)).toBe(glass);
  });
});
