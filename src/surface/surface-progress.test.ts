import {
  glassComputeProgress,
  surfaceComputeRow,
  surfaceWebglRow,
} from "./surface-progress";

const idle = { preview: null, finished: null, pass: null, passes: 8 };
const card = { software: false, realLight: false };

describe("the progress row on WebGPU", () => {
  it("is absent while nothing long is being drawn", () => {
    expect(surfaceComputeRow(idle, card)).toBeNull();
  });

  it("offers to skip a preview, for there is a finished picture to skip to", () => {
    expect(surfaceComputeRow({ ...idle, preview: 0.25 }, card)).toEqual({
      label: "Preview · WebGPU",
      pct: 25,
      skippable: true,
    });
  });

  it("tells of the preview while the old finished picture winds down", () => {
    const row = surfaceComputeRow(
      { ...idle, preview: 0.1, finished: 0.9 },
      card,
    );
    expect(row?.label).toBe("Preview · WebGPU");
    expect(row?.pct).toBe(10);
  });

  it("names the pass from the second one on", () => {
    const at = (pass: number) =>
      surfaceComputeRow({ ...idle, finished: 0.5, pass }, card);
    expect(at(1)?.detail).toBeUndefined();
    expect(at(3)?.detail).toBe("antialiasing pass 3/8");
  });

  it("names real light instead of the pass, for it counts its own steps", () => {
    const row = surfaceComputeRow(
      { ...idle, finished: 0.5, pass: 3 },
      { software: false, realLight: true },
    );
    expect(row?.detail).toBe("real light");
  });

  it("says when the graphics card is not the one drawing", () => {
    const row = surfaceComputeRow(
      { ...idle, finished: 0.5 },
      { software: true, realLight: false },
    );
    expect(row?.label).toBe("Full detail · WebGPU (software)");
  });
});

describe("the progress row of Glass", () => {
  it("says that it prepares until the first picture is done", () => {
    expect(glassComputeProgress(idle, false).text).toBe("Preparing Glass…");
    expect(glassComputeProgress(idle, true).text).toBe("");
  });

  it("follows the picture", () => {
    expect(glassComputeProgress({ ...idle, finished: 0.5 }, false)).toEqual({
      text: "Full detail · WebGPU 50%",
      fraction: 0.5,
    });
  });
});

describe("the progress row on WebGL", () => {
  it("is absent while nothing is being drawn", () => {
    expect(surfaceWebglRow(null, "compute failed")).toBeNull();
  });

  it("says why the session is not on WebGPU before it names the pass", () => {
    expect(
      surfaceWebglRow(
        { phase: "settle", fraction: 0.5, sample: 2, samples: 8 },
        "compute failed",
      ),
    ).toEqual({
      label: "Full detail · WebGL",
      pct: 50,
      detail: "compute failed · antialiasing pass 2/8",
      skippable: false,
    });
  });

  it("offers to skip a preview", () => {
    expect(
      surfaceWebglRow(
        { phase: "preview", fraction: 0.5, sample: 1, samples: 1 },
        null,
      ),
    ).toEqual({ label: "Preview · WebGL", pct: 50, skippable: true });
  });
});
