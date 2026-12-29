import { MAX_TILE_PIXELS, tileRows } from "./capture-tiles";

describe("tileRows", () => {
  it("traces an ordinary export as one whole tile", () => {
    // 1920x1057 at 1x is 2.0M rays — comfortably inside the cap, so the
    // capture keeps its single-frame path.
    expect(tileRows(1920, 1057, Infinity)).toBe(1057);
  });

  it("bands a 4x export under the tile cap", () => {
    // The device-ceiling report's raster: 7680x4228 = 32.5M rays, which
    // asked for a 520 MB ray-state buffer as one frame.
    const rows = tileRows(7680, 4228, Infinity);
    expect(rows * 7680).toBeLessThanOrEqual(MAX_TILE_PIXELS);
    expect(Math.ceil(4228 / rows)).toBe(9);
  });

  it("balances the bands rather than leaving a one-row remainder", () => {
    // 521 rows per tile would fit the cap, but 4228 = 8x521 + 60: the
    // last band would be a 60-row sliver, and the export modal's
    // per-tile progress would lurch through it.
    const rows = tileRows(7680, 4228, Infinity);
    const count = Math.ceil(4228 / rows);
    expect(4228 - (count - 1) * rows).toBeGreaterThan(rows / 2);
  });

  it("covers every row exactly once, none of them over the cap", () => {
    for (const [w, h, cap] of [
      [7680, 4228, Infinity],
      [3840, 2160, 1_000_000],
      [1000, 1000, 999_999],
      [1920, 1057, 100_000],
    ] as const) {
      const rows = tileRows(w, h, cap);
      const count = Math.ceil(h / rows);
      let covered = 0;
      for (let i = 0; i < count; i++) {
        const band = Math.min(rows, h - i * rows);
        expect(band).toBeGreaterThan(0);
        expect(band * w).toBeLessThanOrEqual(Math.min(cap, MAX_TILE_PIXELS));
        covered += band;
      }
      expect(covered).toBe(h);
    }
  });

  it("honours a device ceiling below the tile cap", () => {
    // A device that allocates 500k rays per frame gets 250-row bands
    // (500k / 2000 px), not the 4M-ray constant's 2000-row whole image.
    expect(tileRows(2000, 2000, 500_000)).toBe(250);
  });

  it("leaves room for the rows that a band is traced with beyond its own", () => {
    const [w, h] = [7680, 4228];
    for (const beyond of [30, 90]) {
      const rows = tileRows(w, h, Infinity, 8, beyond);
      expect((rows + 2 * beyond) * w).toBeLessThanOrEqual(MAX_TILE_PIXELS);
    }
    // None are beyond the whole image.
    expect(tileRows(1920, 1057, Infinity, 8, 90)).toBe(1057);
  });

  it("gets on however far a band has to be traced beyond its own rows", () => {
    // 520 rows fit. With 300 beyond on both sides that leaves none.
    const rows = tileRows(7680, 4228, Infinity, 8, 300);
    expect(rows).toBeGreaterThan(250);
    expect(rows).toBeLessThanOrEqual(300);
  });

  it("starts every band on the edge of a block of pixels when asked", () => {
    expect(tileRows(2000, 2000, 500_000, 8)).toBe(248);
    // A little taller where the device allows it, so there are no more bands.
    expect(tileRows(7680, 4228, Infinity, 8)).toBe(472);
    expect(tileRows(7680, 4228, Infinity)).toBe(470);
    // A device that has no room for a block still gets its rows.
    expect(tileRows(2000, 2000, 10_000, 8)).toBe(5);
  });
});
