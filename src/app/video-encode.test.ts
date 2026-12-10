import {
  evenDims,
  frameTimestampUs,
  h264CodecCandidates,
  isKeyFrameIndex,
  offlineExportBitsPerSecond,
  offlineExportSupported,
  probeMatches,
  rgbaToI420,
  repairAvcC,
} from "./video-encode";

describe("offlineExportSupported", () => {
  it("is false where WebCodecs is absent (this test environment)", () => {
    expect(offlineExportSupported()).toBe(false);
  });
});

describe("evenDims", () => {
  it("passes even dimensions through unchanged", () => {
    expect(evenDims(1920, 1080)).toEqual({ width: 1920, height: 1080 });
  });

  it("floors odd dimensions to even (a crop, never a scale)", () => {
    expect(evenDims(1001, 701)).toEqual({ width: 1000, height: 700 });
  });

  it("never collapses below 2×2", () => {
    expect(evenDims(1, 0)).toEqual({ width: 2, height: 2 });
  });
});

describe("h264CodecCandidates", () => {
  it("offers High, Main, and Constrained Baseline, preferred in that order", () => {
    const candidates = h264CodecCandidates(1280, 720, 30, 8_000_000);
    expect(candidates).toEqual(["avc1.64001f", "avc1.4d001f", "avc1.42e01f"]);
  });

  it("picks level 4.0 for 1080p30 (8160 macroblocks just fits MaxFS 8192)", () => {
    expect(h264CodecCandidates(1920, 1080, 30, 8_000_000)[0]).toBe(
      "avc1.640028",
    );
  });

  it("steps up to level 4.2 for 1080p60 (throughput, not frame size)", () => {
    expect(h264CodecCandidates(1920, 1080, 60, 8_000_000)[0]).toBe(
      "avc1.64002a",
    );
  });

  it("reaches level 5.1 for a 4K canvas at 30fps", () => {
    expect(h264CodecCandidates(3840, 2160, 30, 8_000_000)[0]).toBe(
      "avc1.640033",
    );
  });

  it("steps up to level 4.1 when 1080p30's rate outgrows level 4.0", () => {
    // 4.0 carries 20 Mbps (25 for High); 4.1 carries 50 (62.5).
    expect(h264CodecCandidates(1920, 1080, 30, 30_000_000)).toEqual([
      "avc1.640029",
      "avc1.4d0029",
      "avc1.42e029",
    ]);
  });

  it("lets High carry 1.25x the Main rate at the same level", () => {
    // 22 Mbps: inside 4.0's 25 Mbps for High, past its 20 for Main.
    expect(h264CodecCandidates(1920, 1080, 30, 22_000_000)).toEqual([
      "avc1.640028",
      "avc1.4d0029",
      "avc1.42e029",
    ]);
  });

  it("returns no candidates when even level 5.2 cannot hold the frames", () => {
    expect(h264CodecCandidates(7680, 4320, 60, 8_000_000)).toEqual([]);
  });
});

describe("offlineExportBitsPerSecond", () => {
  it("spends 0.35 bits per pixel per frame", () => {
    // 1920 x 1080 x 30 x 0.35
    expect(offlineExportBitsPerSecond(1920, 1080, 30, 10)).toBe(21_772_800);
  });

  it("doubles the rate with the frame rate (the budget is per frame)", () => {
    expect(offlineExportBitsPerSecond(1920, 1080, 60, 10)).toBe(43_545_600);
  });

  it("never drops below the 8 Mbps floor on a small canvas", () => {
    expect(offlineExportBitsPerSecond(640, 360, 30, 10)).toBe(8_000_000);
  });

  it("holds a long clip inside the 450 MB file budget", () => {
    // 1080p60 for the full 120 s would want 43.5 Mbps (653 MB).
    expect(offlineExportBitsPerSecond(1920, 1080, 60, 120)).toBe(30_000_000);
  });

  it("lets a short clip spend its full per-frame rate", () => {
    // 4K30 for 20 s: 87 Mbps, 218 MB, inside the budget.
    expect(offlineExportBitsPerSecond(3840, 2160, 30, 20)).toBe(87_091_200);
  });

  it("budgets a sub-second clip as one second", () => {
    expect(offlineExportBitsPerSecond(1920, 1080, 30, 0.2)).toBe(21_772_800);
  });
});

describe("frameTimestampUs", () => {
  it("authors microsecond timestamps as exact frame arithmetic", () => {
    expect(frameTimestampUs(0, 30)).toBe(0);
    expect(frameTimestampUs(1, 30)).toBe(33333);
    expect(frameTimestampUs(30, 30)).toBe(1_000_000);
  });

  it("stays monotonically increasing across rounding boundaries", () => {
    let last = -1;
    for (let i = 0; i < 300; i++) {
      const ts = frameTimestampUs(i, 30);
      expect(ts).toBeGreaterThan(last);
      last = ts;
    }
  });
});

describe("isKeyFrameIndex", () => {
  it("forces an IDR on frame 0 and every 2 seconds after", () => {
    expect(isKeyFrameIndex(0, 30)).toBe(true);
    expect(isKeyFrameIndex(59, 30)).toBe(false);
    expect(isKeyFrameIndex(60, 30)).toBe(true);
    expect(isKeyFrameIndex(61, 30)).toBe(false);
  });
});

describe("rgbaToI420", () => {
  /** A 2x2 RGBA block of one colour. */
  const solid = (r: number, g: number, b: number): Uint8Array =>
    Uint8Array.from([r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255]);

  it("maps white to limited-range peak white with neutral chroma", () => {
    expect(Array.from(rgbaToI420(solid(255, 255, 255), 2, 2))).toEqual([
      235, 235, 235, 235, 128, 128,
    ]);
  });

  it("maps black to Y 16, never 0 (an all-zero plane is a dead encoder, not black)", () => {
    expect(Array.from(rgbaToI420(solid(0, 0, 0), 2, 2))).toEqual([
      16, 16, 16, 16, 128, 128,
    ]);
  });

  it("uses the BT.709 matrix: pure red is Y 63, Cb 102, Cr 240", () => {
    expect(Array.from(rgbaToI420(solid(255, 0, 0), 2, 2))).toEqual([
      63, 63, 63, 63, 102, 240,
    ]);
  });

  it("lays out the Y plane then quarter-size U and V, chroma averaged per 2x2 block", () => {
    // 4x2: left block white, right block black.
    const w = [255, 255, 255, 255];
    const k = [0, 0, 0, 255];
    const rgba = Uint8Array.from([
      ...w,
      ...w,
      ...k,
      ...k,
      ...w,
      ...w,
      ...k,
      ...k,
    ]);
    expect(Array.from(rgbaToI420(rgba, 4, 2))).toEqual([
      235, 235, 16, 16, 235, 235, 16, 16, 128, 128, 128, 128,
    ]);
  });
});

describe("probeMatches", () => {
  /** A width x height RGBA frame: `left` colour on the left half, `right` on the right. */
  const halves = (
    width: number,
    height: number,
    left: number[],
    right: number[],
  ): Uint8Array => {
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        out.set([...(x < width / 2 ? left : right), 255], (y * width + x) * 4);
      }
    }
    return out;
  };

  it("accepts a decode that reproduces the dark/light probe within tolerance", () => {
    expect(
      probeMatches(halves(64, 32, [40, 30, 36], [215, 230, 220]), 64, 32),
    ).toBe(true);
  });

  it("rejects the all-zero-planes decode (RGB 0,77,0 everywhere)", () => {
    expect(probeMatches(halves(64, 32, [0, 77, 0], [0, 77, 0]), 64, 32)).toBe(
      false,
    );
  });

  it("rejects a blank white decode", () => {
    expect(
      probeMatches(halves(64, 32, [255, 255, 255], [255, 255, 255]), 64, 32),
    ).toBe(false);
  });

  it("rejects a decode with the halves swapped", () => {
    expect(
      probeMatches(halves(64, 32, [224, 224, 224], [32, 32, 32]), 64, 32),
    ).toBe(false);
  });
});

describe("repairAvcC", () => {
  // Firefox 159's measured record at 640x360: each parameter set's NAL
  // header byte doubled (67 67 ..., 68 68 ...) and the reserved bits zero.
  const sps = [0x67, 0x64, 0x00, 0x28, 0xac, 0xd9, 0x40];
  const pps = [0x68, 0xeb, 0xec, 0xb2, 0x2c];
  function record(
    b4: number,
    b5: number,
    spsBytes: number[],
    ppsBytes: number[],
    tail: number[] = [],
  ): Uint8Array {
    return new Uint8Array([
      0x01,
      0x64,
      0x00,
      0x28,
      b4,
      b5,
      0x00,
      spsBytes.length,
      ...spsBytes,
      0x01,
      0x00,
      ppsBytes.length,
      ...ppsBytes,
      ...tail,
    ]);
  }

  it("writes Firefox's doubled header bytes once and sets the reserved bits", () => {
    const firefox = record(0x03, 0x01, [0x67, ...sps], [0x68, ...pps]);
    expect(Array.from(repairAvcC(firefox))).toEqual(
      Array.from(record(0xff, 0xe1, sps, pps)),
    );
  });

  it("passes a well-formed Chrome record through as the same bytes", () => {
    const chrome = record(0xff, 0xe1, sps, pps);
    expect(repairAvcC(chrome)).toBe(chrome);
  });

  it("keeps a High-profile record's trailing chroma fields", () => {
    const tail = [0xfd, 0xf8, 0xf8, 0x00];
    const firefox = record(0x03, 0x01, [0x67, ...sps], [0x68, ...pps], tail);
    expect(Array.from(repairAvcC(firefox))).toEqual(
      Array.from(record(0xff, 0xe1, sps, pps, tail)),
    );
  });

  it("keeps a PPS whose payload opens with 0x68 when the SPS is not doubled", () => {
    const pps68 = [0x68, 0x68, 0xce, 0x3c, 0x80];
    const chrome = record(0xff, 0xe1, sps, pps68);
    expect(repairAvcC(chrome)).toBe(chrome);
  });

  it("passes a truncated record through unchanged", () => {
    const truncated = record(0x03, 0x01, [0x67, ...sps], [0x68, ...pps]).slice(
      0,
      10,
    );
    expect(repairAvcC(truncated)).toBe(truncated);
  });
});
