import type { GlassContext } from "./panel-applicability";
import { editHints, type EditHints } from "./edit-hints";
import { RENDER_MODES } from "./state-model";

const inGlass = (
  subject: GlassContext["subject"],
  scene?: Parameters<typeof editHints>[1],
): EditHints =>
  editHints(
    { renderMode: "glass", glass: { subject, surroundings: "scene" } },
    scene,
  );
const inMode = (
  renderMode: "points" | "flame" | "solid" | "surface",
  scene?: Parameters<typeof editHints>[1],
): EditHints => editHints({ renderMode, glass: null }, scene);

describe("what a change does, by renderer", () => {
  it("never says more than fits beside a control", () => {
    for (const renderMode of RENDER_MODES) {
      for (const subject of ["points", "escape4", "exact"] as const) {
        for (const deferred of [false, true]) {
          for (const final of [false, true]) {
            const glass =
              renderMode === "glass"
                ? { subject, surroundings: "scene" as const }
                : null;
            const hints = editHints({ renderMode, glass }, { deferred, final });
            for (const [id, text] of Object.entries(hints)) {
              const words = text.split(/\s+/).length;
              expect(words, `${renderMode} ${id}`).toBeLessThanOrEqual(16);
            }
          }
        }
      }
    }
  });

  it("says in Glass what an edit does to a scene that Glass draws from a formula", () => {
    const hints = inGlass("escape");
    expect(hints.chainTwistHint).toBe("Changes grow a new Glass skin.");
    expect(hints.trapShapeCatalogHint).toBe("Changes grow a new Glass skin.");
  });

  it("never calls the carve, the sphairahedron or the packing unavailable in Glass", () => {
    const hints = inGlass("menger");
    for (const id of [
      "mengerTwistHint",
      "sphairahedronTimingHint",
      "sphereInversionTimingHint",
    ] as const) {
      expect(hints[id]).toMatch(/new Glass skin/);
      expect(inMode("flame")[id]).toMatch(/^Unavailable/);
    }
  });

  it("restarts exact Glass, which has no skin, on a construction edit", () => {
    expect(inGlass("exact").sphereInversionTimingHint).toBe(
      "Construction edits restart Glass.",
    );
  });

  it("promises a new skin for a Depth lift only where Glass has plotted points", () => {
    expect(inGlass("points").depthLiftEditHint).toMatch(/new Glass skin/);
    for (const subject of ["bulb", "sphaira4", "exact"] as const) {
      expect(inGlass(subject).depthLiftEditHint).toBe(
        inMode("surface").depthLiftEditHint,
      );
    }
  });

  it("speaks of Glass, not of Solid, beside a map's color there", () => {
    expect(inGlass("points").transformColorTimingHint).toMatch(/Glass skin/);
    expect(inGlass("bulb").transformColorTimingHint).toMatch(/By Transform/);
  });

  it("says that the final transform's color is for the gradient renderers", () => {
    for (const hints of [
      inMode("points", { final: true }),
      inMode("surface", { final: true }),
      inGlass("points", { final: true }),
    ]) {
      expect(hints.transformColorTimingHint).toMatch(/^Final color is used by/);
    }
    expect(inMode("solid", { final: true }).transformColorTimingHint).toMatch(
      /restart Solid/,
    );
  });

  it("postpones geometry in Flame and Solid when they cannot take it live", () => {
    expect(inMode("flame").xaosEditHint).toMatch(/restart Flame/);
    expect(inMode("flame", { deferred: true }).xaosEditHint).toMatch(
      /next time you enter Flame/,
    );
  });
});
