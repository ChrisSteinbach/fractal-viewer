import { PRESET_SPHERE_INVERSIONS } from "../examples/presets-tables";
import type { SphereInversionAuthored } from "../shape/sphere-inversion";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import { initialState } from "./state-initial";
import {
  SPHERE_INVERSION_GLASS_MAX_DEPTH,
  glassUsesExactSpheres,
  sphereInversionGlassMaterials,
} from "./surface-optics-backend";
import { sessionLight } from "../surface/surface-params";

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

describe("the light a session draws", () => {
  const { surface } = initialState(false);
  const lit = {
    ...surface,
    ambient: 0.4,
    lighting: { ...DEFAULT_SURFACE_LIGHTING, exposure: 1 },
  };

  it("leaves placed lights out of glass and keeps the plain light beside them", () => {
    const drawn = sessionLight(lit, true);
    expect(drawn).not.toHaveProperty("lighting");
    expect(drawn.ambient).toBe(0.4);
  });

  it("does not edit the document's own lights", () => {
    sessionLight(lit, true);
    expect(lit.lighting.exposure).toBe(1);
  });

  it("gives every other session the document's light as it is", () => {
    expect(sessionLight(lit, false)).toBe(lit);
    expect(sessionLight(surface, true)).toBe(surface);
  });
});
