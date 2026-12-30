import { realLightBlur, type RealLightBlur } from "../fractal/real-light";
import { rowsForBlur } from "./real-light-blur";
import { surfaceComputeLensRows } from "./surface-compute-real-light";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

const FULL = 3000;
const PIXEL = 0.8 / FULL;

/** The blur of a picture 3,000 pixels high from so many camera positions. */
const blurOf = (blur: number, views: number): RealLightBlur =>
  realLightBlur(
    { ahead: [0, 0, -1], focus: 3, blur },
    { height: FULL, pixelAngle: PIXEL },
    views,
  )!;

describe("the rows that a band of a picture has to have for its blur", () => {
  it("are its own where it is the whole picture", () => {
    const whole = { bottom: 0, height: FULL };

    expect(rowsForBlur(blurOf(0.05, 8), whole, FULL)).toBe(whole);
  });

  it.each([
    ["weak", 0.004, 2],
    ["strong", 0.03, 4],
    ["the strongest", 0.05, 8],
  ])("reach past the largest disc of a %s blur", (_, share, cell) => {
    const blur = blurOf(share, 8);
    expect(blur.cell).toBe(cell);

    const { bottom, height } = rowsForBlur(
      blur,
      { bottom: 1000, height: 500 },
      FULL,
    );

    expect(1000 - bottom).toBeGreaterThan(blur.largest + cell);
    expect(bottom + height - 1500).toBeGreaterThan(blur.largest + cell);
    // Not much farther, though.
    expect(height).toBeLessThan(500 + 2 * (blur.largest + 48));
    // The coarsest cells there are lie as they do in the whole picture.
    expect(bottom % 16).toBe(0);
  });

  it("end where the picture does", () => {
    const blur = blurOf(0.03, 8);

    expect(rowsForBlur(blur, { bottom: 0, height: 500 }, FULL).bottom).toBe(0);
    const last = rowsForBlur(blur, { bottom: 2500, height: 500 }, FULL);
    expect(last.bottom + last.height).toBe(FULL);
  });

  it("are no more than a saved picture has room for", () => {
    for (const lensBlur of [0.002, 0.012, 0.05]) {
      const room = surfaceComputeLensRows({
        width: 4000,
        height: 500,
        bgExtent: [4000, FULL],
        camForward: [0, 0, -1],
        focusDepth: 3,
        lensBlur,
        tracePixelEps: PIXEL,
      } as unknown as SurfaceComputeFrameSpec);
      // From the fewest camera positions that a finished picture has.
      for (const views of [8, 32]) {
        const band = { bottom: 1000, height: 500 };
        const rows = rowsForBlur(blurOf(lensBlur, views), band, FULL);
        // They start on the edge of a cell.
        expect(1000 - rows.bottom).toBeLessThan(room + 16);
        expect(rows.bottom + rows.height - 1500).toBeLessThanOrEqual(room);
      }
    }
  });

  it("are none in a picture without a lens", () => {
    const spec = { height: 500 } as SurfaceComputeFrameSpec;

    expect(surfaceComputeLensRows(spec)).toBe(0);
  });
});
