import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { SurfaceLegFrames } from "./surface-leg-verdict";
import { judgeSurfaceLegVerdict } from "./surface-leg-verdict-worker-core";

/** A keyframe holding preset Sierpinski Tetrahedron, encoded. */
function sierpinskiKeyframe(): string {
  return encodeScene(
    toSnapshot(presetLoadState(initialState(true), "sierpinski")),
  );
}

describe("judgeSurfaceLegVerdict", () => {
  it("words a row's leg as the forecast does", () => {
    const keyframe = sierpinskiKeyframe();

    const result = judgeSurfaceLegVerdict(
      {
        id: 7,
        from: keyframe,
        to: keyframe,
        where: "row",
        computeAvailable: false,
        computeForced: false,
      },
      new SurfaceLegFrames(4),
    );

    expect(result).toEqual({
      id: 7,
      verdict: { tone: "ok", text: "Morphs in Surface." },
    });
  });

  it("words the leg the scene would add for the live line", () => {
    const keyframe = sierpinskiKeyframe();

    const { verdict } = judgeSurfaceLegVerdict(
      {
        id: 1,
        from: keyframe,
        to: keyframe,
        where: "next",
        computeAvailable: true,
        computeForced: false,
      },
      new SurfaceLegFrames(4),
    );

    expect(verdict?.text).toBe("Next leg morphs in Surface.");
  });

  it("finds no verdict for a keyframe that does not decode", () => {
    const result = judgeSurfaceLegVerdict(
      {
        id: 3,
        from: sierpinskiKeyframe(),
        to: "v1=not-a-scene",
        where: "row",
        computeAvailable: true,
        computeForced: false,
      },
      new SurfaceLegFrames(4),
    );

    expect(result).toEqual({ id: 3, verdict: null });
  });
});
