import { RENDER_MODES } from "./state-model";
import {
  BALLOON_CENTRE_REFUSAL_REASON,
  matchesPanelConsumers,
  resolvePanelApplicability,
  type GlassContext,
  type PanelApplicabilityId,
  type PanelContext,
  type PanelDimension,
  type SurfaceSessionKind,
} from "./panel-applicability";

const context = (
  renderMode: PanelContext["renderMode"],
  surfaceKind: SurfaceSessionKind | null,
  dimension: PanelDimension = "flat",
): PanelContext => ({ renderMode, dimension, surfaceKind, glass: null });

/** A Glass scene. Exact glass is always in the scene's own surroundings. */
const glassScene = (
  subject: GlassContext["subject"],
  surroundings: GlassContext["surroundings"] = subject === "exact"
    ? "scene"
    : "studio",
  dimension: PanelDimension = "flat",
): PanelContext => ({
  ...context("glass", null, dimension),
  glass: { subject, surroundings },
});

describe("panel consumer matching", () => {
  it("ORs clauses and ANDs fields within a clause", () => {
    const consumers = [
      { renderModes: ["points"], dimensions: ["flat"] },
      { renderModes: ["surface"], surfaceKinds: ["escape"] },
    ] as const;

    expect(matchesPanelConsumers(context("points", null), consumers)).toBe(
      true,
    );
    expect(
      matchesPanelConsumers(context("points", null, "nonFlat"), consumers),
    ).toBe(false);
    expect(matchesPanelConsumers(context("surface", "escape"), consumers)).toBe(
      true,
    );
    expect(matchesPanelConsumers(context("surface", "ifs"), consumers)).toBe(
      false,
    );
  });

  it("treats omitted axes as wildcards", () => {
    const consumers = [{ renderModes: ["surface"] }] as const;
    for (const dimension of ["flat", "nonFlat"] as const) {
      for (const kind of [null, "ifs", "escape", "bulb"] as const) {
        expect(
          matchesPanelConsumers(context("surface", kind, dimension), consumers),
        ).toBe(true);
      }
    }
  });

  it("treats explicit null as pre-routing, not a wildcard", () => {
    const consumers = [{ surfaceKinds: [null] }] as const;
    expect(matchesPanelConsumers(context("surface", null), consumers)).toBe(
      true,
    );
    expect(matchesPanelConsumers(context("surface", "ifs"), consumers)).toBe(
      false,
    );
  });

  it("matches the dimension axis independently", () => {
    const consumers = [{ dimensions: ["nonFlat"] }] as const;
    expect(
      matchesPanelConsumers(context("points", null, "nonFlat"), consumers),
    ).toBe(true);
    expect(matchesPanelConsumers(context("points", null), consumers)).toBe(
      false,
    );
  });
});

describe("the Glass axis", () => {
  it("matches the subject and the surroundings together", () => {
    const consumers = [
      { glassSubjects: ["points"], glassSurroundings: ["scene"] },
    ] as const;
    expect(
      matchesPanelConsumers(glassScene("points", "scene"), consumers),
    ).toBe(true);
    expect(
      matchesPanelConsumers(glassScene("points", "studio"), consumers),
    ).toBe(false);
    expect(matchesPanelConsumers(glassScene("bulb", "scene"), consumers)).toBe(
      false,
    );
  });

  it("matches nothing in another renderer, or while Glass refuses the scene", () => {
    const anySubject = [{ glassSubjects: ["points", "exact"] }] as const;
    expect(matchesPanelConsumers(context("points", null), anySubject)).toBe(
      false,
    );
    expect(matchesPanelConsumers(glassScene(null), anySubject)).toBe(false);
  });
});

describe("Glass in the panel", () => {
  it.each(["flat", "nonFlat"] as const)(
    "colors a skin grown on points from Glass's own section in %s",
    (dimension) => {
      const scene = glassScene("points", "studio", dimension);
      expect(resolvePanelApplicability("glassColor", scene)).toEqual({
        kind: "enabled",
      });
      expect(resolvePanelApplicability("surfaceColor", scene)).toEqual({
        kind: "hidden",
      });
    },
  );

  it.each([
    "escape",
    "escape4",
    "bulb",
    "menger",
    "menger4",
    "sphaira",
    "sphaira4",
    "sphereInv",
    "sphereInv4",
    "exact",
  ] as const)("keeps Surface's Scene color for %s", (subject) => {
    const scene = glassScene(subject);
    expect(resolvePanelApplicability("surfaceColor", scene)).toEqual({
      kind: "enabled",
    });
    expect(resolvePanelApplicability("glassColor", scene)).toEqual({
      kind: "hidden",
    });
  });

  it.each(["background", "fog", "sceneLight"] as const)(
    "sets the scene's %s aside in the studio only, in 3D and 4D",
    (id) => {
      for (const dimension of ["flat", "nonFlat"] as const) {
        for (const subject of ["points", "escape", "escape4"] as const) {
          expect(
            resolvePanelApplicability(
              id,
              glassScene(subject, "scene", dimension),
            ),
          ).toEqual({ kind: "enabled" });
          expect(
            resolvePanelApplicability(
              id,
              glassScene(subject, "studio", dimension),
            ),
          ).toEqual({
            kind: "disabled",
            reason: expect.stringMatching(/^The studio has its own/),
          });
        }
        expect(
          resolvePanelApplicability(
            id,
            glassScene("exact", undefined, dimension),
          ),
        ).toEqual({ kind: "enabled" });
      }
    },
  );

  it("offers Depth of Field in every kind of glass, and samples of the kind it is", () => {
    const kind = (
      id: "depthOfField" | "surfaceSamples" | "glassSamples",
      scene: PanelContext,
    ) => resolvePanelApplicability(id, scene).kind;
    for (const dimension of ["flat", "nonFlat"] as const) {
      const exact = glassScene("exact", undefined, dimension);
      expect(kind("depthOfField", exact)).toBe("enabled");
      expect(kind("surfaceSamples", exact)).toBe("enabled");
      expect(kind("glassSamples", exact)).toBe("hidden");
      for (const subject of ["points", "bulb", "menger4"] as const)
        for (const surroundings of ["studio", "scene"] as const) {
          const rounded = glassScene(subject, surroundings, dimension);
          expect(kind("depthOfField", rounded)).toBe("enabled");
          expect(kind("surfaceSamples", rounded)).toBe("hidden");
          expect(kind("glassSamples", rounded)).toBe("enabled");
        }
      const surface = context("surface", null, dimension);
      expect(kind("depthOfField", surface)).toBe("enabled");
      expect(kind("surfaceSamples", surface)).toBe("enabled");
      expect(kind("glassSamples", surface)).toBe("hidden");
      for (const mode of ["points", "flame", "solid"] as const)
        for (const id of [
          "depthOfField",
          "surfaceSamples",
          "glassSamples",
        ] as const)
          expect(kind(id, context(mode, null, dimension))).toBe("hidden");
    }
  });

  it("keeps placed lights for Surface, whatever Glass draws", () => {
    for (const scene of [
      glassScene("exact"),
      glassScene("points", "scene"),
      glassScene("bulb"),
      glassScene(null),
    ]) {
      expect(resolvePanelApplicability("placedLight", scene)).toEqual({
        kind: "disabled",
        reason: "Real light and placed lights are for Surface.",
      });
    }
  });

  it("draws the scene's floor in its own surroundings and sets it aside in the studio", () => {
    for (const subject of ["points", "bulb", "exact"] as const) {
      expect(
        resolvePanelApplicability("floor", glassScene(subject, "scene")),
      ).toEqual({ kind: "enabled" });
    }
    const studio = resolvePanelApplicability("floor", glassScene("points"));
    expect(studio.kind).toBe("disabled");
    expect(studio.kind === "disabled" && studio.reason).toMatch(
      /Choose This scene’s own in Glass/,
    );
    expect(resolvePanelApplicability("floor", context("points", null))).toEqual(
      { kind: "hidden" },
    );
  });
});

describe("panel applicability registry", () => {
  it("keeps Balloon enabled in Points, Flame, and Solid regardless of stale session state", () => {
    for (const renderMode of RENDER_MODES.filter(
      (mode) => mode !== "surface" && mode !== "glass",
    )) {
      for (const kind of [null, "ifs", "escape", "bulb"] as const) {
        expect(
          resolvePanelApplicability("balloon", context(renderMode, kind)),
        ).toEqual({ kind: "enabled" });
      }
    }
  });

  it.each(["flat", "nonFlat"] as const)(
    "discloses dormant Balloon and tiling in %s Glass",
    (dimension) => {
      const glass = glassScene("points", "studio", dimension);
      expect(resolvePanelApplicability("glassInspector", glass)).toEqual({
        kind: "enabled",
      });
      expect(resolvePanelApplicability("balloon", glass)).toEqual({
        kind: "disabled",
        reason: "Balloon is unavailable in Glass.",
      });
      expect(resolvePanelApplicability("spaceTiling", glass)).toEqual({
        kind: "disabled",
        reason: "Glass draws one copy of the attractor.",
      });
    },
  );

  it.each(["flat", "nonFlat"] as const)(
    "enables Balloon before routing and for IFS, then refuses both forward-orbit kinds in %s",
    (dimension) => {
      for (const kind of [null, "ifs"] as const) {
        expect(
          resolvePanelApplicability(
            "balloon",
            context("surface", kind, dimension),
          ),
        ).toEqual({ kind: "enabled" });
      }
      for (const kind of ["escape", "bulb"] as const) {
        expect(
          resolvePanelApplicability(
            "balloon",
            context("surface", kind, dimension),
          ),
        ).toEqual({
          kind: "disabled",
          reason: BALLOON_CENTRE_REFUSAL_REASON,
        });
      }
    },
  );

  it.each(["flat", "nonFlat"] as const)(
    "enables traps for Surface forward-orbit sessions in %s",
    (dimension) => {
      for (const kind of ["escape", "bulb"] as const) {
        expect(
          resolvePanelApplicability(
            "surfaceTrap",
            context("surface", kind, dimension),
          ),
        ).toEqual({ kind: "enabled" });
      }
      for (const kind of [null, "ifs"] as const) {
        expect(
          resolvePanelApplicability(
            "surfaceTrap",
            context("surface", kind, dimension),
          ),
        ).toEqual({ kind: "hidden" });
      }
      expect(
        resolvePanelApplicability(
          "surfaceTrap",
          context("points", "escape", dimension),
        ),
      ).toEqual({ kind: "hidden" });
    },
  );

  it.each(["flat", "nonFlat"] as const)(
    "enables condensation only for Surface IFS in %s",
    (dimension) => {
      expect(
        resolvePanelApplicability(
          "surfaceCondensation",
          context("surface", "ifs", dimension),
        ),
      ).toEqual({ kind: "enabled" });
      for (const kind of [null, "escape", "bulb"] as const) {
        expect(
          resolvePanelApplicability(
            "surfaceCondensation",
            context("surface", kind, dimension),
          ),
        ).toEqual({ kind: "hidden" });
      }
    },
  );

  it.each(["flat", "nonFlat"] as const)(
    "enables trap geometry only for Surface escape in %s",
    (dimension) => {
      for (const kind of [null, "ifs", "escape", "bulb"] as const) {
        expect(
          resolvePanelApplicability(
            "surfaceTrapGeometry",
            context("surface", kind, dimension),
          ),
        ).toEqual({ kind: kind === "escape" ? "enabled" : "hidden" });
      }
    },
  );
});

describe("a forward formula's own controls", () => {
  const SUBJECTS = [
    "points",
    "escape",
    "escape4",
    "bulb",
    "menger",
    "menger4",
    "sphaira",
    "sphaira4",
    "sphereInv",
    "sphereInv4",
    "exact",
    null,
  ] as const;
  const shownIn = (id: PanelApplicabilityId): unknown[] =>
    SUBJECTS.filter(
      (subject) =>
        resolvePanelApplicability(id, glassScene(subject)).kind === "enabled",
    );

  it("offers Chain twist and Shape trap in Glass on chains and the Mandelbulb", () => {
    expect(shownIn("chainTwist")).toEqual(["escape", "escape4", "bulb"]);
    expect(shownIn("surfaceTrap")).toEqual(["escape", "escape4", "bulb"]);
  });

  it("offers a trap as geometry in Glass on chains alone", () => {
    expect(shownIn("surfaceTrapGeometry")).toEqual(["escape", "escape4"]);
  });

  it("offers Chain twist in Surface where Surface follows a forward orbit", () => {
    for (const kind of ["ifs", "escape", "bulb", "sphereInversion"] as const) {
      expect(
        resolvePanelApplicability("chainTwist", context("surface", kind)).kind,
      ).toBe(kind === "escape" || kind === "bulb" ? "enabled" : "hidden");
    }
  });
});

describe("the Depth lift", () => {
  it.each(["flat", "nonFlat"] as const)(
    "moves whatever is drawn from plotted points in %s",
    (dimension) => {
      const scenes = [
        context("points", null, dimension),
        context("flame", null, dimension),
        context("solid", null, dimension),
        glassScene("points", "studio", dimension),
      ];
      for (const scene of scenes) {
        expect(resolvePanelApplicability("depthLift", scene)).toEqual({
          kind: "enabled",
        });
      }
    },
  );

  it.each(["escape", "escape4", "bulb", "menger4", "exact"] as const)(
    "rests beside its reason in the %s glass",
    (subject) => {
      expect(
        resolvePanelApplicability("depthLift", glassScene(subject)),
      ).toEqual({
        kind: "disabled",
        reason: expect.stringMatching(/drawn from a formula/) as string,
      });
    },
  );

  it("rests beside Surface's own reason in Surface", () => {
    expect(
      resolvePanelApplicability("depthLift", context("surface", "ifs")),
    ).toEqual({
      kind: "disabled",
      reason: expect.stringMatching(/^Surface traces/) as string,
    });
  });
});

describe("the sphere-inversion Surface session", () => {
  it("disables Balloon and hides the trap and condensation rows", () => {
    const active = context("surface", "sphereInversion");
    expect(resolvePanelApplicability("balloon", active).kind).toBe("disabled");
    for (const id of [
      "surfaceTrap",
      "surfaceTrapGeometry",
      "surfaceCondensation",
    ] as const) {
      expect(resolvePanelApplicability(id, active)).toEqual({ kind: "hidden" });
    }
  });
});
