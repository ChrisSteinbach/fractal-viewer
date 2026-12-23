/**
 * The offline export's WebCodecs encode session: each frame the
 * driver loop (`offline-export.ts`) finishes painting is read off the shared
 * canvas as a `VideoFrame`, handed to an H.264 `VideoEncoder`, and collected
 * as a per-chunk Blob + `mp4-mux.ts` sample row; `finish()` flushes the
 * encoder and assembles the final MP4 as `Blob([header, ...chunkBlobs])`, so
 * the encoded bytes are never concatenated in JS memory — a two-minute clip
 * stays a list of small Blobs until the download materializes it.
 *
 * MP4/H.264 only, same rationale as `recorder.ts`'s mime preference: the
 * clips exist to be uploaded, and X rejects WebM. A browser that can't
 * encode H.264 (or has no `VideoEncoder` at all) simply reports itself
 * unsupported here and the export falls back to the realtime MediaRecorder
 * capture — the offline path is an upgrade, never a gatekeeper.
 *
 * The encoder is configured with `avc: { format: "avc" }`, so chunks arrive
 * length-prefixed (MP4's sample format) and the first chunk's
 * `decoderConfig.description` IS the avcC record the muxer embeds — no
 * bitstream parsing anywhere. Timestamps are authored (`frameTimestampUs`)
 * and echoed back on each chunk; the chunks themselves arrive in DECODE
 * order, which a B-frame encoder REORDERS relative to presentation —
 * Firefox's H.264 encoder does this whatever `latencyMode` asks (Chrome's
 * encoders never do) — so each sample records its presentation
 * timestamp and `mp4-mux.ts` writes the ctts/elst boxes that represent the
 * reordering.
 *
 * THE ENCODER NEVER SEES THE CANVAS. Each frame is read back through a 2D
 * canvas (`getImageData`), converted HERE to I420 with the BT.709
 * limited-range matrix ({@link rgbaToI420}), and handed over as a CPU
 * buffer frame that DECLARES that colour space ({@link BT709_LIMITED}).
 * Two field failures forced this, both on clips that played as nothing:
 *
 *  1. THE COLOUR TAG. A `VideoFrame` built straight from the canvas carries
 *     the canvas's sRGB colour space, and Chrome's encoder wrote it into
 *     the SPS: transfer_characteristics 13 (sRGB), which Shotcut reports as
 *     "unknown (13)" and players mishandle. Video is BT.709 (transfer 1);
 *     declaring it on a buffer frame is the only colour space WebCodecs
 *     lets the caller state, and the `colr` box `mp4-mux.ts` writes says
 *     the same thing at the container level.
 *  2. THE EMPTY FRAMES. A user's 24 s clip decoded to RGB (0, 77, 0) on
 *     every frame in Chrome and Firefox alike — Y = U = V = 0, a value no
 *     RGB conversion produces (black is Y 16). The encoder had received
 *     ZERO planes: its import of the GPU-backed canvas frame failed
 *     silently (that clip's SPS read limited range where SwiftShader's
 *     reads full, i.e. a different, hardware, path). A CPU buffer has no
 *     import step to fail.
 *
 * And because an encoder can still fail in ways no code here can see, a
 * session is only opened on a config that passes {@link encoderRoundTrips}:
 * a test pattern encoded, decoded back through `VideoDecoder`, and compared.
 * The probe tries each codec with the browser's default acceleration and
 * then with `prefer-software`, so a broken hardware path is stepped past
 * rather than shipped; when nothing round-trips the export refuses (null)
 * instead of saving a clip of nothing.
 *
 * THE RATE IS THIS EXPORT'S OWN ({@link offlineExportPlan}), not
 * the realtime capture's. A field clip of a Surface timeline showed blocks
 * and smears; read back, its P-frames sat at a median QP of 29 and reached
 * 42 on a 0.08 bits-per-pixel-per-frame budget. Re-encoding one capture's
 * own frames at several rates (`scripts/video-export-quality.probe.mjs`)
 * put the damage on the rate alone: at 0.15 and at 0.25 the hardest clip's
 * P-frames hit the software encoder's QP ceiling (42) and froze the floor
 * on old frames, at 0.35 none did. Constant-bitrate mode coded the same;
 * Chrome refuses quantizer mode for H.264 and Firefox ignores its value;
 * the hardware encoder Chrome exposes on Linux failed its first frame; at
 * the same asked rate VP9 undershot and lost, and AV1 gained 0.7-1.7 dB,
 * not worth leaving H.264 (above) for. The record and its numbers: the
 * module doc and the probe's header.
 *
 * A KEYFRAME EVERY SECOND FRAME, where the file has room for it
 * ({@link offlineExportPlan}). Chrome's software encoder (OpenH264) leaves
 * a 16x16 block as it was in the last frame, whatever the rate, when the
 * block's summed difference is below the sum its skipped neighbours, or
 * the block itself, were last skipped at (`WelsMdPSkipEnc`). A few pixels
 * that changed a lot in an otherwise still block stay under that sum, so
 * coloured specks stayed behind moving edges until the next keyframe, two
 * seconds later. Twice the rate left as many; keyframes take them away.
 *
 * Like `recorder.ts`, the `VideoEncoder` glue is verified in-browser; the
 * pure pieces (level ladder, codec candidates, even-dimension crop,
 * timestamp/keyframe math, the RGB->I420 matrix) are unit-tested.
 */
import { buildMp4Header, type Mp4Sample } from "./mp4-mux";

/** Keyframe cadence in seconds of a clip too long or too large for more:
 * seekability and error recovery without spending the file on IDRs. */
const KEYFRAME_INTERVAL_S = 2;

/** Encoder queue depth the per-frame backpressure drains to. Small enough
 * to bound VideoFrame memory (each holds a canvas-sized bitmap), large
 * enough to keep a hardware encoder's pipeline busy. */
const MAX_ENCODE_QUEUE = 2;

/** True when this browser has the WebCodecs surface the offline export
 * needs — the cheap synchronous probe that decides whether the Export
 * button should even try the offline path (`createOfflineEncoder`'s async
 * `isConfigSupported` probe is the real gate). */
export function offlineExportSupported(): boolean {
  return (
    typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined"
  );
}

/** H.264 encoders take even dimensions; a canvas can be odd (device-pixel
 * rounding). The frame is cropped, never scaled — at most one row/column of
 * pixels is shaved off the bottom/right edge. */
export function evenDims(
  width: number,
  height: number,
): { width: number; height: number } {
  return { width: Math.max(2, width & ~1), height: Math.max(2, height & ~1) };
}

/** Bits per pixel per frame a clip spends when its keyframes are
 * {@link KEYFRAME_INTERVAL_S} seconds apart. MEASURED
 * (`scripts/video-export-quality.probe.mjs`, the module doc's record):
 * 0.35 is the lowest rung at which no frame of the hardest clip measured
 * reaches the software encoder's QP ceiling, at 30 and at 60 fps. The 0.08
 * this export inherited from the realtime capture pinned that clip's
 * P-frames at the ceiling, and the encoder then froze whole regions on
 * old frames. */
const SPARSE_BITS_PER_PIXEL = 0.35;

/** Frames from one keyframe to the next in a clip with room for it: the
 * widest spacing at which a speck (above) lasts one frame at most, and
 * at which clips of real light showed none. */
const DENSE_KEYFRAME_EVERY = 2;

/** Bits per pixel per frame such a clip asks for: the lowest rate measured
 * at which the frames between its keyframes are coded no worse than with
 * the sparse spacing. */
const DENSE_BITS_PER_PIXEL = 0.45;

/** The most such a clip is planned to spend. Chrome's encoder does not hold
 * its keyframes to the asked rate: measured, 0.43 to 0.6. */
const DENSE_MOST_BITS_PER_PIXEL = 0.6;

/** The rate floor, so a small canvas is never starved. */
const OFFLINE_EXPORT_MIN_BITS_PER_SECOND = 8_000_000;

/** The largest file a clip may plan for: the realtime capture's 30 Mbps
 * ceiling over the 120 s length cap, which an X upload (512 MB) takes. */
export const OFFLINE_EXPORT_MAX_CLIP_BYTES = 450_000_000;

/** What the frame-exact export asks its encoder for. */
export interface OfflineExportPlan {
  bitsPerSecond: number;
  /** Frames from one keyframe to the next. */
  keyframeEvery: number;
}

/**
 * How a `seconds`-long clip is encoded: a keyframe every second frame at
 * {@link DENSE_BITS_PER_PIXEL}, or, when that could pass
 * {@link OFFLINE_EXPORT_MAX_CLIP_BYTES}, one every
 * {@link KEYFRAME_INTERVAL_S} seconds at {@link SPARSE_BITS_PER_PIXEL} and no
 * more than keeps the planned clip inside that size. At least 8 Mbps. Per
 * FRAME, not per second: 1-sample Surface frames carry per-pixel noise that
 * a higher frame rate does not make cheaper to code (measured: the same
 * rate per frame gives the same quality at 30 and at 60 fps). Content
 * simpler than the rate needs stops at the encoder's own QP floor and
 * spends less.
 */
export function offlineExportPlan(
  width: number,
  height: number,
  fps: number,
  seconds: number,
): OfflineExportPlan {
  const pixelsPerSecond = width * height * fps;
  const budget = Math.floor(
    (OFFLINE_EXPORT_MAX_CLIP_BYTES * 8) / Math.max(1, seconds),
  );
  const dense = pixelsPerSecond * DENSE_MOST_BITS_PER_PIXEL <= budget;
  const target = Math.round(
    pixelsPerSecond * (dense ? DENSE_BITS_PER_PIXEL : SPARSE_BITS_PER_PIXEL),
  );
  return {
    bitsPerSecond: Math.min(
      Math.max(target, OFFLINE_EXPORT_MIN_BITS_PER_SECOND),
      budget,
    ),
    keyframeEvery: dense ? DENSE_KEYFRAME_EVERY : fps * KEYFRAME_INTERVAL_S,
  };
}

/** The H.264 level ladder (Annex A tables): level_idc with its macroblock
 * throughput (MaxMBPS), frame-size (MaxFS) and bitrate (MaxBR, in kbit/s
 * for Main and Baseline; High carries 1.25x) limits. Ascending, so the
 * first row that fits is the smallest honest level. */
// One row per level, as Annex A's table reads.
// prettier-ignore
const H264_LEVELS: readonly {
  idc: number;
  maxMbPerSec: number;
  maxMbPerFrame: number;
  maxKbps: number;
}[] = [
  { idc: 0x1f, maxMbPerSec: 108_000, maxMbPerFrame: 3_600, maxKbps: 14_000 }, // 3.1
  { idc: 0x20, maxMbPerSec: 216_000, maxMbPerFrame: 5_120, maxKbps: 20_000 }, // 3.2
  { idc: 0x28, maxMbPerSec: 245_760, maxMbPerFrame: 8_192, maxKbps: 20_000 }, // 4.0 (1080p30)
  { idc: 0x29, maxMbPerSec: 245_760, maxMbPerFrame: 8_192, maxKbps: 50_000 }, // 4.1
  { idc: 0x2a, maxMbPerSec: 522_240, maxMbPerFrame: 8_704, maxKbps: 50_000 }, // 4.2 (1080p60)
  { idc: 0x32, maxMbPerSec: 589_824, maxMbPerFrame: 22_080, maxKbps: 135_000 }, // 5.0
  { idc: 0x33, maxMbPerSec: 983_040, maxMbPerFrame: 36_864, maxKbps: 240_000 }, // 5.1 (4K30)
  { idc: 0x34, maxMbPerSec: 2_073_600, maxMbPerFrame: 36_864, maxKbps: 240_000 }, // 5.2 (4K60)
];

/** The profiles to probe, preferred first, with the bitrate factor each
 * applies to a level's MaxBR (Annex A's cpbBrVclFactor, per 1000). */
const H264_PROFILES: readonly { prefix: string; brFactor: number }[] = [
  { prefix: "avc1.6400", brFactor: 1.25 }, // High
  { prefix: "avc1.4d00", brFactor: 1 }, // Main
  { prefix: "avc1.42e0", brFactor: 1 }, // Constrained Baseline
];

/**
 * Codec strings to probe for `width`×`height` at `fps` and
 * `bitsPerSecond`, preferred first: High, then Main, then Constrained
 * Baseline profile, each at the smallest level whose macroblock AND bitrate
 * limits fit. The level is the rate's as much as the frame's: Chrome's
 * software encoder raises a level that cannot carry the rate by itself
 * (measured: 4.0 asked, 4.1 written), but an encoder that refused or
 * clamped instead would cost the export its rate or its encoder. Empty
 * when even level 5.2 can't hold the frames (an 8K canvas — nothing we can
 * honestly encode).
 */
export function h264CodecCandidates(
  width: number,
  height: number,
  fps: number,
  bitsPerSecond: number,
): string[] {
  const mbPerFrame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const candidates: string[] = [];
  for (const { prefix, brFactor } of H264_PROFILES) {
    const level = H264_LEVELS.find(
      (l) =>
        mbPerFrame <= l.maxMbPerFrame &&
        mbPerFrame * fps <= l.maxMbPerSec &&
        bitsPerSecond <= l.maxKbps * 1000 * brFactor,
    );
    if (level !== undefined) {
      candidates.push(`${prefix}${level.idc.toString(16).padStart(2, "0")}`);
    }
  }
  return candidates;
}

/** Frame `index`'s presentation timestamp in microseconds — authored
 * arithmetic, the same virtual-clock stance as the driver loop. */
export function frameTimestampUs(index: number, fps: number): number {
  return Math.round((index * 1_000_000) / fps);
}

/** The colour space every exported frame declares: BT.709 primaries,
 * transfer and matrix, limited ("TV") range — what every player assumes of
 * untagged HD video, so the tag and the assumption agree. */
export const BT709_LIMITED: VideoColorSpaceInit = {
  primaries: "bt709",
  transfer: "bt709",
  matrix: "bt709",
  fullRange: false,
};

/**
 * Convert RGBA pixels (`getImageData` order, sRGB-encoded 8-bit values
 * taken as the BT.709 gamma-encoded signal, the universal web-video
 * convention) to a packed I420 buffer: the Y plane, then U, then V at half
 * resolution, each chroma sample from its 2x2 block's averaged RGB. BT.709
 * limited range: Y 16..235, Cb/Cr 16..240 centred on 128. `width` and
 * `height` must be even (the session's {@link evenDims} guarantee).
 */
export function rgbaToI420(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  out: Uint8Array = new Uint8Array((width * height * 3) / 2),
): Uint8Array {
  const ySize = width * height;
  const cw = width >> 1;
  const uOff = ySize;
  const vOff = ySize + cw * (height >> 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = (row + x) * 4;
      out[row + x] = Math.round(
        16 +
          0.182586 * rgba[i] +
          0.614231 * rgba[i + 1] +
          0.062007 * rgba[i + 2],
      );
    }
  }
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const a = (y * width + x) * 4;
      const b = a + width * 4;
      const r = (rgba[a] + rgba[a + 4] + rgba[b] + rgba[b + 4]) / 4;
      const g = (rgba[a + 1] + rgba[a + 5] + rgba[b + 1] + rgba[b + 5]) / 4;
      const bl = (rgba[a + 2] + rgba[a + 6] + rgba[b + 2] + rgba[b + 6]) / 4;
      const c = (y >> 1) * cw + (x >> 1);
      out[uOff + c] = Math.round(
        128 - 0.100644 * r - 0.338572 * g + 0.439216 * bl,
      );
      out[vOff + c] = Math.round(
        128 + 0.439216 * r - 0.398942 * g - 0.040274 * bl,
      );
    }
  }
  return out;
}

/** The round-trip probe's pattern: left half dark grey, right half light
 * grey — two levels an all-zero (green) or all-white decode both miss. */
const PROBE_LEVELS = [32, 224] as const;
/** How far a decoded probe half may sit from its authored level (8-bit,
 * after a lossy encode and two colour conversions). */
const PROBE_TOLERANCE = 24;
/** A probe that has not answered by now counts as a failure. */
const PROBE_TIMEOUT_MS = 10_000;

/** Two-level probe pattern as RGBA, `width`x`height`. */
function probePattern(width: number, height: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = PROBE_LEVELS[x < width / 2 ? 0 : 1];
      const i = (y * width + x) * 4;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

/**
 * An encoder's avcC record (ISO/IEC 14496-15) as the muxer should embed it:
 * each parameter set's NAL header byte written ONCE and the reserved bits
 * set. Returns the input itself when it is already well formed (every
 * Chrome record, e.g. `01 64 0c 28 ff e1 00 13 67 64 ...`).
 *
 * MEASURED in Firefox 159 (x264 through FFmpeg, at 640x360 and 1852x960
 * alike): its `decoderConfig.description` writes every SPS and PPS header
 * byte TWICE (`... 03 01 00 1a 67 67 64 00 28 ...`, where the keyframe's
 * in-band copy reads `67 64 00 28 ...`) and leaves the reserved bits zero
 * (byte 4 `03` for `ff`, byte 5 `01` for `e1`). Chromium's VideoDecoder
 * refuses that record outright; FFmpeg decodes it only by recovering from
 * the keyframe's in-band copies ("sps_id 1 out of range"), and a player
 * that builds its decoder from avcC alone has nothing to recover from.
 *
 * The doubling is judged on the SPS, where it is unambiguous: its second
 * byte is profile_idc, and 0x67 (103) is no H.264 profile. A PPS's second
 * byte is ordinary payload that can read 0x68, so PPS bytes are dropped
 * only once the SPS has shown the record is doubled. A record this cannot
 * walk (truncated, a length past the end) passes through unchanged.
 * Bytes past the PPS list (a High-profile record's chroma fields) ride
 * along verbatim. Exported for the unit suite.
 */
export function repairAvcC(record: Uint8Array): Uint8Array {
  if (record.length < 7 || record[0] !== 1) return record;
  const u16 = (at: number) => (record[at] << 8) | record[at + 1];
  let p = 6;
  const readSets = (count: number): Uint8Array[] | null => {
    const out: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
      if (p + 2 > record.length) return null;
      const len = u16(p);
      if (p + 2 + len > record.length) return null;
      out.push(record.subarray(p + 2, p + 2 + len));
      p += 2 + len;
    }
    return out;
  };
  const sps = readSets(record[5] & 31);
  if (sps === null || p >= record.length) return record;
  const ppsCount = record[p];
  p += 1;
  const pps = readSets(ppsCount);
  if (pps === null) return record;
  const doubledHeader = (nal: Uint8Array, type: number) =>
    nal.length > 1 && nal[0] === nal[1] && (nal[0] & 31) === type;
  const doubled = sps.length > 0 && sps.every((nal) => doubledHeader(nal, 7));
  const reservedSet =
    (record[4] & 0xfc) === 0xfc && (record[5] & 0xe0) === 0xe0;
  if (!doubled && reservedSet) return record;
  const fixSps = sps.map((nal) => (doubled ? nal.subarray(1) : nal));
  const fixPps = pps.map((nal) =>
    doubled && doubledHeader(nal, 8) ? nal.subarray(1) : nal,
  );
  const tail = record.subarray(p);
  const size =
    6 +
    fixSps.reduce((n, nal) => n + 2 + nal.length, 0) +
    1 +
    fixPps.reduce((n, nal) => n + 2 + nal.length, 0) +
    tail.length;
  const out = new Uint8Array(size);
  out.set(record.subarray(0, 4), 0);
  out[4] = 0xfc | (record[4] & 3);
  out[5] = 0xe0 | fixSps.length;
  let q = 6;
  const write = (nal: Uint8Array) => {
    out[q] = nal.length >> 8;
    out[q + 1] = nal.length & 255;
    out.set(nal, q + 2);
    q += 2 + nal.length;
  };
  fixSps.forEach(write);
  out[q] = fixPps.length;
  q += 1;
  fixPps.forEach(write);
  out.set(tail, q);
  return out;
}

/** A copy of an encoder's `decoderConfig.description`, repaired by
 * {@link repairAvcC}: the encoder may reuse its buffer, and the muxer
 * embeds these bytes verbatim at finish time. */
function avcCFromDescription(description: AllowSharedBufferSource): Uint8Array {
  const copy = ArrayBuffer.isView(description)
    ? new Uint8Array(
        description.buffer.slice(
          description.byteOffset,
          description.byteOffset + description.byteLength,
        ),
      )
    : new Uint8Array(description.slice(0));
  return repairAvcC(copy);
}

/**
 * Whether a decoded probe frame's RGBA reproduces the pattern: each half's
 * central region averages within {@link PROBE_TOLERANCE} of its level on
 * every channel. Exported for the unit suite.
 */
export function probeMatches(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  for (const [half, level] of PROBE_LEVELS.entries()) {
    const x0 = Math.floor((half * width) / 2 + width / 8);
    const x1 = Math.floor((half * width) / 2 + (3 * width) / 8);
    const sums = [0, 0, 0];
    let n = 0;
    for (
      let y = Math.floor(height / 4);
      y < Math.floor((3 * height) / 4);
      y++
    ) {
      for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4;
        sums[0] += rgba[i];
        sums[1] += rgba[i + 1];
        sums[2] += rgba[i + 2];
        n++;
      }
    }
    if (n === 0) return false;
    if (sums.some((sum) => Math.abs(sum / n - level) > PROBE_TOLERANCE)) {
      return false;
    }
  }
  return true;
}

/** A 2D context sized to the session, for canvas readback and probe
 * readout. `willReadFrequently` keeps it CPU-backed, so `getImageData` is a
 * copy, not a GPU readback per call. */
function readbackContext(
  width: number,
  height: number,
): OffscreenCanvasRenderingContext2D {
  const ctx = new OffscreenCanvas(width, height).getContext("2d", {
    willReadFrequently: true,
  });
  if (ctx === null) throw new Error("no 2D context for frame readback");
  return ctx;
}

/** A packed-I420 buffer frame declaring {@link BT709_LIMITED}. */
function i420Frame(
  i420: Uint8Array,
  width: number,
  height: number,
  timestamp: number,
  duration?: number,
): VideoFrame {
  return new VideoFrame(i420, {
    format: "I420",
    codedWidth: width,
    codedHeight: height,
    timestamp,
    ...(duration === undefined ? {} : { duration }),
    colorSpace: BT709_LIMITED,
  });
}

/**
 * Does `config` really encode? One probe frame is encoded, decoded back
 * through `VideoDecoder` with the encoder's own avcC, drawn to a 2D canvas
 * and compared with {@link probeMatches}. False on any error, mismatch or
 * timeout. A browser with no `VideoDecoder` for the codec cannot check, and
 * passes: refusing there would refuse every export on it.
 */
export async function encoderRoundTrips(
  config: VideoEncoderConfig,
): Promise<boolean> {
  if (typeof VideoDecoder === "undefined") return true;
  const { width, height } = config;
  let encoder: VideoEncoder | null = null;
  let decoder: VideoDecoder | null = null;
  const work = async (): Promise<boolean> => {
    let chunk: EncodedVideoChunk | null = null;
    let description: AllowSharedBufferSource | undefined;
    let failed = false;
    encoder = new VideoEncoder({
      output: (c, meta) => {
        chunk ??= c;
        // Repaired as the export will mux it, so the round trip decodes
        // the record the file will actually carry.
        const raw = meta?.decoderConfig?.description;
        if (description === undefined && raw !== undefined) {
          description = avcCFromDescription(raw);
        }
      },
      error: () => {
        failed = true;
      },
    });
    encoder.configure(config);
    const frame = i420Frame(
      rgbaToI420(probePattern(width, height), width, height),
      width,
      height,
      0,
    );
    try {
      encoder.encode(frame, { keyFrame: true });
    } finally {
      frame.close();
    }
    await encoder.flush();
    const encoded: EncodedVideoChunk | null = chunk;
    if (failed || encoded === null) return false;
    const decoderConfig: VideoDecoderConfig = {
      codec: config.codec,
      codedWidth: width,
      codedHeight: height,
      ...(description === undefined ? {} : { description }),
    };
    const support = await VideoDecoder.isConfigSupported(decoderConfig);
    if (support.supported !== true) return true;
    let matched = false;
    const ctx = readbackContext(width, height);
    decoder = new VideoDecoder({
      output: (decoded) => {
        try {
          ctx.drawImage(decoded, 0, 0, width, height);
          matched = probeMatches(
            ctx.getImageData(0, 0, width, height).data,
            width,
            height,
          );
        } finally {
          decoded.close();
        }
      },
      error: () => {
        failed = true;
      },
    });
    decoder.configure(decoderConfig);
    decoder.decode(encoded);
    await decoder.flush();
    return !failed && matched;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), PROBE_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    for (const codec of [encoder, decoder] as (
      VideoEncoder | VideoDecoder | null
    )[]) {
      if (codec !== null && codec.state !== "closed") codec.close();
    }
  }
}

export interface OfflineEncoderSession {
  /** Encode the just-painted canvas as frame `index`. Resolves once the
   * encoder has accepted it and its queue is back under the backpressure
   * bound; rejects when the encoder has failed (the export aborts). */
  encodeFrame(canvas: HTMLCanvasElement, index: number): Promise<void>;
  /** Flush the encoder and assemble the MP4. `null` when the session
   * failed or produced nothing — {@link error} says which. */
  finish(): Promise<Blob | null>;
  /** Drop everything (encoder error / export exception cleanup). */
  abort(): void;
  /** The first failure's human-readable reason, or null. */
  readonly error: string | null;
  /** Frames the encoder has returned so far (the clip's length once
   * {@link finish} resolves). */
  readonly frames: number;
}

/**
 * Probe for an H.264 encoder that can take `width`×`height`@`fps` frames
 * and open a session on it, at the rate {@link offlineExportPlan}
 * gives a clip planned to last `seconds`. Resolves `null` when WebCodecs is
 * missing or no candidate config is supported — the caller falls back to
 * the realtime capture. The session encodes at the even-cropped
 * dimensions; odd canvases are cropped per frame via `visibleRect`.
 */
export async function createOfflineEncoder(opts: {
  width: number;
  height: number;
  fps: number;
  seconds: number;
}): Promise<OfflineEncoderSession | null> {
  if (!offlineExportSupported()) return null;
  const { width, height } = evenDims(opts.width, opts.height);
  const { fps } = opts;
  const { bitsPerSecond: bitrate, keyframeEvery } = offlineExportPlan(
    width,
    height,
    fps,
    opts.seconds,
  );
  let config: VideoEncoderConfig | null = null;
  probe: for (const codec of h264CodecCandidates(width, height, fps, bitrate)) {
    // The browser's own choice first, then software: a hardware path that
    // reports support but encodes nothing (the empty-frames failure in the
    // module doc) is stepped past by the round trip, not shipped.
    for (const hardwareAcceleration of [
      "no-preference",
      "prefer-software",
    ] as const) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        framerate: fps,
        bitrate,
        hardwareAcceleration,
        // Length-prefixed samples + out-of-band avcC — MP4's native shape.
        avc: { format: "avc" },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(candidate);
        if (support.supported !== true) continue;
      } catch {
        // An unparseable codec string rejects rather than reporting
        // unsupported — treat it the same and try the next candidate.
        continue;
      }
      if (await encoderRoundTrips(candidate)) {
        config = candidate;
        break probe;
      }
      console.warn(
        `[video-encode] ${codec} (${hardwareAcceleration}) failed the encode/decode round trip; trying the next encoder`,
      );
    }
  }
  if (config === null) return null;
  const readback = readbackContext(width, height);
  const i420 = new Uint8Array((width * height * 3) / 2);

  const samples: Mp4Sample[] = [];
  const parts: Blob[] = [];
  let avcC: Uint8Array | null = null;
  let error: string | null = null;

  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const description = metadata?.decoderConfig?.description;
      if (avcC === null && description !== undefined) {
        avcC = avcCFromDescription(description);
      }
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      parts.push(new Blob([bytes]));
      // Chunks arrive in DECODE order; `timestamp` is the presentation
      // time. A B-frame encoder (Firefox) hands them back
      // reordered, which the muxer represents via ctts/elst; recording the
      // timestamp per sample is all it needs from here.
      samples.push({
        size: chunk.byteLength,
        keyframe: chunk.type === "key",
        timestampUs: chunk.timestamp,
      });
    },
    error: (e) => {
      error ??= e.message;
    },
  });
  encoder.configure(config);

  const whenDequeued = (): Promise<void> =>
    new Promise((resolve) => {
      encoder.addEventListener("dequeue", () => resolve(), { once: true });
    });

  return {
    get error(): string | null {
      return error;
    },
    get frames(): number {
      return samples.length;
    },
    async encodeFrame(canvas: HTMLCanvasElement, index: number): Promise<void> {
      if (error !== null || encoder.state === "closed") {
        throw new Error(error ?? "encoder closed");
      }
      // Read the just-painted canvas synchronously (the drawing-buffer
      // rule: nothing may yield between the paint and this copy). The
      // source rect crops an odd canvas to the even session size; a canvas
      // that resized mid-run is caught upstream (the export stops on
      // resize) and this crop keeps a racing frame the configured size.
      readback.clearRect(0, 0, width, height);
      readback.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
      rgbaToI420(
        readback.getImageData(0, 0, width, height).data,
        width,
        height,
        i420,
      );
      const frame = i420Frame(
        i420,
        width,
        height,
        frameTimestampUs(index, fps),
        frameTimestampUs(index + 1, fps) - frameTimestampUs(index, fps),
      );
      try {
        encoder.encode(frame, { keyFrame: index % keyframeEvery === 0 });
      } finally {
        frame.close();
      }
      while (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
        await whenDequeued();
      }
      if (error !== null) throw new Error(error);
    },
    async finish(): Promise<Blob | null> {
      try {
        if (encoder.state !== "closed") {
          await encoder.flush();
          encoder.close();
        }
      } catch (e) {
        error ??= String(e);
      }
      if (error !== null || avcC === null || samples.length === 0) {
        return null;
      }
      const header = buildMp4Header({ width, height, fps, avcC, samples });
      return new Blob([header, ...parts], { type: "video/mp4" });
    },
    abort(): void {
      if (encoder.state !== "closed") encoder.close();
      parts.length = 0;
      samples.length = 0;
    },
  };
}
