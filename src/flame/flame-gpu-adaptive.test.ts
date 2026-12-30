import {
  ADAPTIVE_CLASS_U32S,
  ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
  ADAPTIVE_PARAMS_BYTES,
  FLAME_GPU_ADAPTIVE_WGSL,
  packGpuAdaptive,
} from "./flame-gpu-adaptive";
import {
  OCCUPANCY_TILE,
  adaptiveClassMap,
  adaptiveDownsampleFlame,
} from "./flame-adaptive";
import { createFlameHistogram, type FlameHistogram } from "./flame-histogram";
import { mulberry32 } from "../shape/rng";

describe("packGpuAdaptive", () => {
  // Params element offsets (4-byte units), restated directly from
  // flame-gpu-adaptive.ts's ADAPTIVE_PARAMS_BYTES doc comment — same independent-
  // restatement discipline as packGpuDownsample's tests above.
  const A_SRC_W = 0;
  const A_SRC_H = 1;
  const A_OUT_W = 2;
  const A_OUT_H = 3;
  const A_SCALE_X = 4;
  const A_SCALE_Y = 5;
  const A_SRC_WORDS = 6;
  const A_TILE_STRIDE = 7;
  const A_TILES_X = 8;
  const A_TILES_Y = 9;
  const A_CLASS_COUNT = 10;
  const A_BAND_ROW_START = 11;
  const A_BAND_ROWS = 12;
  const A_MAX_RADIUS_X = 13;
  const A_MAX_RADIUS_Y = 14;

  const PARAMS = {
    estimatorRadius: 4,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
  };

  /** A deterministic sparse-to-dense source so several radius classes exist:
   * counts climb per home block with a seeded jitter. */
  function source(width = 16, height = 16, scale = 2): FlameHistogram {
    const hist = createFlameHistogram(width, height);
    const rng = mulberry32(7);
    const outWidth = width / scale;
    for (let oy = 0; oy < height / scale; oy++) {
      for (let ox = 0; ox < outWidth; ox++) {
        const roll = rng();
        const count =
          roll < 0.3 ? 0 : roll < 0.7 ? 1 : 1 + Math.floor(rng() * 200);
        if (count === 0) continue;
        hist.hits[oy * scale * width + ox * scale] = count;
        hist.hitMass += count;
      }
    }
    return hist;
  }

  it("writes src/out dims, scales, bitmap geometry and class count at their documented offsets", () => {
    const packed = packGpuAdaptive(source(16, 16), 8, 8, PARAMS);
    expect(packed.params.byteLength).toBe(ADAPTIVE_PARAMS_BYTES);
    const u32 = new Uint32Array(packed.params);
    expect(u32[A_SRC_W]).toBe(16);
    expect(u32[A_SRC_H]).toBe(16);
    expect(u32[A_OUT_W]).toBe(8);
    expect(u32[A_OUT_H]).toBe(8);
    expect(u32[A_SCALE_X]).toBe(2);
    expect(u32[A_SCALE_Y]).toBe(2);
    expect(u32[A_SRC_WORDS]).toBe(1);
    expect(u32[A_TILES_X]).toBe(4);
    expect(u32[A_TILES_Y]).toBe(4);
    expect(u32[A_TILE_STRIDE]).toBe(5);
    expect(u32[A_CLASS_COUNT]).toBe(packed.classCount);
    expect(u32[A_BAND_ROW_START]).toBe(0);
    expect(u32[A_BAND_ROWS]).toBe(8);
    // The band pair is adjacent, so the driver's per-band rewrite is one
    // 8-byte writeBuffer at the exported offset.
    expect(ADAPTIVE_PARAMS_BAND_OFFSET_BYTES).toBe(A_BAND_ROW_START * 4);
  });

  it("carries the shared CPU class map verbatim as classOf", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    expect(Array.from(packed.classOf)).toEqual(Array.from(map.classOf));
    expect(packed.classCount).toBe(map.classes.length);
  });

  it("packs the class table's radius fields and kernel offsets against the reduced kernels array", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    for (let c = 0; c < packed.classCount; c++) {
      const klass = map.classes[c];
      const entry = c * ADAPTIVE_CLASS_U32S;
      expect(packed.classTable[entry]).toBe(klass.radiusX);
      expect(packed.classTable[entry + 1]).toBe(klass.radiusY);
      const kxOff = packed.classTable[entry + 2];
      const kyOff = packed.classTable[entry + 3];
      expect(
        Array.from(
          packed.kernels.subarray(kxOff, kxOff + klass.kernelX.length),
        ),
      ).toEqual(Array.from(klass.kernelX, Math.fround));
      expect(
        Array.from(
          packed.kernels.subarray(kyOff, kyOff + klass.kernelY.length),
        ),
      ).toEqual(Array.from(klass.kernelY, Math.fround));
    }
  });

  it("stores each class's per-source edge norms after its kernels", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    for (let c = 0; c < packed.classCount; c++) {
      const klass = map.classes[c];
      const entry = c * ADAPTIVE_CLASS_U32S;
      const nx = packed.classTable[entry + 4];
      const ny = packed.classTable[entry + 5];
      expect(Array.from(packed.kernels.subarray(nx, nx + 16))).toEqual(
        Array.from(klass.normX, Math.fround),
      );
      expect(Array.from(packed.kernels.subarray(ny, ny + 16))).toEqual(
        Array.from(klass.normY, Math.fround),
      );
    }
  });

  it("gathers, over the packed tables, the sum the CPU scatter spreads", () => {
    // The WGSL gather's per-tap weight restated in TS over the packed f32
    // tables: every source within the widest reach, weighted by ITS OWN
    // class. Agreement with the CPU job pins the packing and the formula;
    // `npm run bench:gpu` pins the device side.
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const cpu = adaptiveDownsampleFlame(hist, 8, 8, PARAMS);
    const u32 = new Uint32Array(packed.params);
    const maxRX = u32[A_MAX_RADIUS_X];
    const maxRY = u32[A_MAX_RADIUS_Y];
    for (let oy = 0; oy < 8; oy++) {
      for (let ox = 0; ox < 8; ox++) {
        const baseX = ox * 2;
        const baseY = oy * 2;
        let sum = 0;
        const y0 = Math.max(0, baseY - maxRY);
        const y1 = Math.min(15, baseY + maxRY);
        const x0 = Math.max(0, baseX - maxRX);
        const x1 = Math.min(15, baseX + maxRX);
        for (let sy = y0; sy <= y1; sy++) {
          for (let sx = x0; sx <= x1; sx++) {
            const h = hist.hits[sy * 16 + sx];
            if (h <= 0) continue;
            const e =
              packed.classOf[(sy >> 1) * 8 + (sx >> 1)] * ADAPTIVE_CLASS_U32S;
            const rx = packed.classTable[e];
            const ry = packed.classTable[e + 1];
            const u = sx - baseX;
            const v = sy - baseY;
            if (Math.abs(u) > rx || Math.abs(v) > ry) continue;
            sum +=
              h *
              packed.kernels[packed.classTable[e + 2] + u + rx] *
              packed.kernels[packed.classTable[e + 3] + v + ry] *
              packed.kernels[packed.classTable[e + 4] + sx] *
              packed.kernels[packed.classTable[e + 5] + sy];
          }
        }
        const expected = cpu.hits[oy * 8 + ox];
        expect(Math.abs(sum - expected)).toBeLessThanOrEqual(
          1e-5 * Math.max(1, expected),
        );
      }
    }
  });

  it("sets the occupancy bitmap exactly for source cells with hits", () => {
    const hist = createFlameHistogram(64, 2);
    hist.hits[0] = 1; // word 0, bit 0
    hist.hits[31] = 2; // word 0, bit 31
    hist.hits[32] = 3; // word 1, bit 0
    hist.hits[64 + 5] = 4; // second row, bit 5
    const packed = packGpuAdaptive(hist, 64, 1, PARAMS);
    expect(packed.occBits.length).toBe(2 * 2);
    expect(packed.occBits[0]).toBe(((1 << 0) | (1 << 31)) >>> 0);
    expect(packed.occBits[1]).toBe(1 << 0);
    expect(packed.occBits[2]).toBe(1 << 5);
    expect(packed.occBits[3]).toBe(0);
  });

  it("charges each cell the base work plus the widest class's in-bounds footprint, and totals them", () => {
    const hist = source(16, 16);
    const packed = packGpuAdaptive(hist, 8, 8, PARAMS);
    const map = adaptiveClassMap(hist, 8, 8, PARAMS);
    const u32 = new Uint32Array(packed.params);
    expect(u32[A_MAX_RADIUS_X]).toBe(map.maxRadiusX);
    expect(u32[A_MAX_RADIUS_Y]).toBe(map.maxRadiusY);
    let expectedTotal = 0;
    for (let oy = 0; oy < 8; oy++) {
      for (let ox = 0; ox < 8; ox++) {
        const baseX = ox * 2;
        const baseY = oy * 2;
        const x0 = Math.max(0, baseX - map.maxRadiusX);
        const x1 = Math.min(15, baseX + map.maxRadiusX);
        const y0 = Math.max(0, baseY - map.maxRadiusY);
        const y1 = Math.min(15, baseY + map.maxRadiusY);
        const expected = 1 + (x1 - x0 + 1) * (y1 - y0 + 1);
        expect(packed.cellWork[oy * 8 + ox]).toBe(expected);
        expectedTotal += expected;
      }
    }
    expect(packed.totalWork).toBe(expectedTotal);
  });

  it("rejects a source whose dimensions aren't an exact multiple of the target", () => {
    const hist = createFlameHistogram(10, 8);
    expect(() => packGpuAdaptive(hist, 3, 8, PARAMS)).toThrow(RangeError);
    expect(() => packGpuAdaptive(hist, 10, 3, PARAMS)).toThrow(RangeError);
  });
});

describe("FLAME_GPU_ADAPTIVE_WGSL", () => {
  it("declares the four entry points over one 8-binding group, with the CPU tile size interpolated", () => {
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveMarkTiles");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveScanTilesX");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveScanTilesY");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain("fn adaptiveGather");
    expect(FLAME_GPU_ADAPTIVE_WGSL).toContain(
      `const TILE: u32 = ${OCCUPANCY_TILE};`,
    );
    for (let binding = 0; binding < 8; binding++) {
      expect(FLAME_GPU_ADAPTIVE_WGSL).toContain(`@binding(${binding})`);
    }
  });
});
