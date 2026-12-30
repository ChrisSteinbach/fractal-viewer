import { VARIATION_TYPES } from "../fractal/types";
import type { SymmetryParams, Transform } from "../fractal/types";
import { pentatope, sierpinskiTetrahedron } from "../fractal/presets-flakes";
import { deriveSurfaceEligibility } from "./surface-eligibility";
import { prepareFinalSwirlRadiusEdit } from "./swirl-radius-control";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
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
    expect(outlook.keeps.get("boxfold")).toEqual({ kind: "asAdded" });
    expect(outlook.keeps.has("sinusoidal")).toBe(false);
  });

  it("finds the largest slider weight at which a sphere fold still contracts", () => {
    const outlook = probeVariationSurface(
      sierpinskiTetrahedron(),
      null,
      0,
      ["spherefold", "mandelbox"],
      1,
      derive,
    );
    // |w| * 4 * 0.5 must stay under the contraction limit: 0.45 passes,
    // 0.5 sits on the bound and is refused.
    expect(outlook.keeps.get("spherefold")).toEqual({
      kind: "atWeight",
      weight: 0.45,
    });
    expect(outlook.keeps.get("mandelbox")).toEqual({
      kind: "atWeight",
      weight: 0.45,
    });
  });

  it("advertises a swirl final only through a fit that passes the gate", () => {
    const transforms = sierpinskiTetrahedron();
    const final: Transform = { ...transforms[0], scale: [1, 1, 1] };
    const fitted: Transform = {
      ...final,
      variations: [{ type: "boxfold", weight: 1 }],
    };
    const withFit = probeVariationSurface(
      transforms,
      final,
      "final",
      ["sinusoidal"],
      1,
      derive,
      () => fitted,
    );
    expect(withFit.keeps.get("sinusoidal")).toEqual({
      kind: "afterRadiusFit",
    });
    const noFit = probeVariationSurface(
      transforms,
      final,
      "final",
      ["sinusoidal"],
      1,
      derive,
      () => null,
    );
    expect(noFit.keeps.has("sinusoidal")).toBe(false);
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

  it("marks a swirl final as keeping Surface once the real Radius fit applies", () => {
    const transforms = sierpinskiTetrahedron();
    const final: Transform = {
      id: 99,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const outlook = probeVariationSurface(
      transforms,
      final,
      "final",
      ["swirl"],
      1,
      derive,
      (ts, trialFinal) => {
        const edit = prepareFinalSwirlRadiusEdit(
          ts,
          trialFinal,
          SWIRL_LENS_MAX_RADIUS,
          NO_SYMMETRY,
          null,
        );
        return edit.ok ? edit.transform : null;
      },
    );
    expect(outlook.keeps.get("swirl")).toEqual({ kind: "afterRadiusFit" });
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
    expect(outlook.keeps.get("boxfold")).toEqual({ kind: "asAdded" });
    expect(outlook.keeps.get("spherefold")?.kind).toBe("atWeight");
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
