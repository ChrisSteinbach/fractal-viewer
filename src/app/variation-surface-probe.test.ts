import { VARIATION_TYPES } from "../fractal/types";
import type { SymmetryParams, Transform } from "../fractal/types";
import { pentatope, sierpinskiTetrahedron } from "../fractal/presets";
import { deriveSurfaceEligibility } from "./surface-eligibility";
import { probeVariationSurface } from "./variation-surface-probe";
import type { SurfaceDerive } from "./variation-surface-probe";

const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xy" };

const derive: SurfaceDerive = (transforms, finalTransform) =>
  deriveSurfaceEligibility(transforms, finalTransform, NO_SYMMETRY, {
    computeAvailable: true,
  });

describe("probeVariationSurface", () => {
  it("keeps only the folds whose bound still contracts on a half-scale map", () => {
    const outlook = probeVariationSurface(
      sierpinskiTetrahedron(),
      null,
      0,
      VARIATION_TYPES,
      1,
      derive,
    );
    // The tetrahedron's maps scale by 0.5. A box fold is 1-Lipschitz and
    // keeps that contraction; a sphere fold's worst branch is x4, so the
    // composite bound is 2 and the gate refuses it — a fact no static
    // per-variation flag could carry.
    expect(outlook.eligibleNow).toBe(true);
    expect([...outlook.keeps]).toEqual(["boxfold"]);
  });

  it("keeps nothing once the map already holds a variation", () => {
    const transforms: Transform[] = sierpinskiTetrahedron();
    transforms[0] = {
      ...transforms[0],
      variations: [{ type: "boxfold", weight: 1 }],
    };
    const outlook = probeVariationSurface(
      transforms,
      null,
      0,
      VARIATION_TYPES,
      1,
      derive,
    );
    expect(outlook.eligibleNow).toBe(true);
    expect(outlook.keeps.size).toBe(0);
  });

  it("reports the current refusal when Surface is already unavailable", () => {
    const transforms: Transform[] = sierpinskiTetrahedron();
    transforms[1] = {
      ...transforms[1],
      variations: [{ type: "swirl", weight: 1 }],
    };
    const outlook = probeVariationSurface(
      transforms,
      null,
      0,
      ["boxfold"],
      1,
      derive,
    );
    expect(outlook.eligibleNow).toBe(false);
    expect(outlook.reason).toMatch(/uses variations/);
    expect(outlook.keeps.size).toBe(0);
  });

  it("asks the final transform's own question for a final target", () => {
    const transforms = sierpinskiTetrahedron();
    const final: Transform = { ...transforms[0], variations: [] };
    const outlook = probeVariationSurface(
      transforms,
      final,
      "final",
      ["swirl", "spherefold", "sinusoidal"],
      1,
      derive,
    );
    // A pure-fold final is a lens the tracer expands; a swirl final is the
    // supported one-shot lens; a sinusoid has no inverse descent.
    expect(outlook.keeps.has("spherefold")).toBe(true);
    expect(outlook.keeps.has("sinusoidal")).toBe(false);
  });

  it("gives a 4D document the 4D tracer's answer", () => {
    const outlook = probeVariationSurface(
      pentatope(),
      null,
      0,
      VARIATION_TYPES,
      1,
      derive,
    );
    expect(outlook.eligibleNow).toBe(true);
    expect(outlook.keeps.has("boxfold")).toBe(true);
    expect(outlook.keeps.has("sinusoidal")).toBe(false);
  });

  it("probes nothing for a target that does not exist", () => {
    const outlook = probeVariationSurface(
      sierpinskiTetrahedron(),
      null,
      "final",
      ["boxfold"],
      1,
      derive,
    );
    expect(outlook.keeps.size).toBe(0);
  });
});
