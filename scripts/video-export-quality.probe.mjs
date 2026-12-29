#!/usr/bin/env node
/**
 * MEASUREMENT PROBE — what does the frame-exact video export's encoder do
 * to a Surface clip, and which setting removes the damage?
 *
 * The export (`src/app/video-encode.ts`) hands WebCodecs one I420 buffer
 * per frame and keeps whatever comes back. A clip that shows compression
 * artifacts can be failing at three places — the encoder's rate, the
 * encoder itself, or a resolution the clip never had — and only one of
 * them is the encoder's fault. This probe separates them by holding the
 * INPUT fixed: it captures the exact I420 frames the app's own encoder
 * session receives (a pass-through hook on `VideoEncoder.prototype.encode`,
 * observers only), then re-encodes those same frames under every setting
 * in a matrix, in the browser under test (`--browser`). Every result is
 * decoded and scored in ONE place, a headless Chromium's SOFTWARE
 * `VideoDecoder` (the reference, so neither the decoder's path nor the
 * scoring code can vary with the encoder), against the lossless source:
 * PSNR per plane and SSIM on luma, per frame, plus the bitrate the encoder
 * actually spent and the QP each slice header carries. Same frames, same
 * keyframe cadence (`video-encode.ts`'s two seconds), same BT.709
 * limited-range tag; only the setting moves.
 *
 * The reference is the encoder's own input, NOT a Save-PNG of the same
 * pose. A PNG is traced at the document's antialiasing count, while a video
 * force frame is single-sampled on purpose (`drawClipFrame` in
 * surface-compute-frames.ts), so a PNG comparison would charge the encoder for aliasing it
 * never saw.
 *
 * WHAT IT RECORDS beside the scores, to rule out an upscale: the canvas's
 * drawing-buffer size, its CSS size and `devicePixelRatio`, the encoder
 * session's configured size, codec, bitrate and acceleration (the app's own
 * `configure` call, observed), and any console line in which the compute
 * renderer reports tracing a smaller raster than the canvas
 * (`fitSurfaceComputeRaster`'s one-time notice).
 *
 * THE CLIP is the Capture section's motion clip (`#recordMotionBtn`) of a
 * Surface preset at `?motionfps=N`: the same force frames and the same
 * encoder session as the Timeline export, without authoring a timeline.
 * The default, the ready-made scene Metal Studio with a checker floor and
 * without its real light, is a chrome Mandelbulb: hard tile edges across the
 * whole frame, a fog gradient, specular glints — the content classes a field
 * clip lost. `--preset` takes any value of the preset menu.
 *
 * Usage (a served production build; the capture wants a real display — the
 * force frames are full-quality traces and SwiftShader takes minutes each
 * at clip sizes):
 *
 *   npm run build && npm run preview &
 *   export XAUTHORITY=$(ls -t /run/user/$(id -u)/.mutter-Xwaylandauth.* | head -1)
 *   node scripts/video-export-quality.probe.mjs [url] --display=:0
 *     [--preset=starter:metal-studio] [--floor=checker|solid|pentagrid]
 *     [--size=1852x960] [--fps=30] [--seconds=3]
 *     [--configs=app,h264-sw-8M,...] [--hw] [--browser=chromium|chrome|firefox]
 *     [--frames=<dir>]          re-score a saved capture (no app, no GPU)
 *     [--inspect=<clip.mp4>]    describe an exported clip and exit
 *
 * `--frames=<dir>` reuses a capture: every capture is saved under
 * `scripts/out/video-quality/<preset>-<w>x<h>-<fps>fps/` (frames, meta.json,
 * the app's own MP4), so the matrix can be re-run in another browser on the
 * identical input. `--hw` launches the encode browser with the VA-API
 * encoder features enabled, which Chrome on Linux leaves off by default; the
 * `h264-hw-*` rows report "unsupported" without it, which is itself the
 * answer for a default Linux Chrome.
 *
 * `--inspect=<clip.mp4>` reads an exported clip's own facts without
 * decoding a pixel: size, frame count, rate, bitrate and bits per pixel,
 * profile, entropy coder, slices per frame, and the quantiser each slice
 * header carries (QP; 51 is the coarsest H.264 allows), summarised by frame
 * type and per second. That is how a field clip is read back.
 *
 * A FIREFOX row is scored through a repaired decoder description: Firefox's
 * encoder hands back a malformed avcC record (`repairAvcC` below says how),
 * which Chromium's decoder refuses. The row prints "avcC REPAIRED", and
 * `--inspect` reports the same record in a Firefox export as malformed.
 *
 * Writes `results-<browser>.json` and `sheet.png` (the source crop beside
 * every row's crop of the same frame, 2x nearest) next to the capture.
 * Exit 0 always — this is an instrument, not a gate; it carries no timing
 * verdict, so it does not certify a quiet machine.
 *
 * MEASURED — the record behind `video-encode.ts`'s rate rule (RX 7900 XTX
 * box, Chrome and Firefox 159 from Playwright, the chrome Mandelbulb on a
 * checker floor at 1852x960 unless named, then the preset `metalStudio`;
 * PSNR-Y is the clip mean, QP the P-frames' mean/max):
 *
 * - The field clip (`--inspect`; a 57 s Surface timeline, 1852x960 at
 *   60 fps, 8.5 Mbps): 0.08 bits per pixel per frame, the realtime
 *   capture's rule the export then used. P-frames at a median QP of 29,
 *   reaching 42; 4 slices, CAVLC, one reference — OpenH264's stream.
 * - No upscale: that size is this box's canvas, and a capture here coded
 *   exactly the canvas's drawing buffer, CSS size and device pixels
 *   (1852x960 at dpr 1), with no smaller raster from the compute renderer.
 * - The ladder in Chrome (software OpenH264, which `no-preference` picks on
 *   Linux; each row spent its ask, to 1.1%):
 *     bpp   Mbps   PSNR-Y (min)   QP P mean/max
 *     0.15   8.1   29.4 (28.3)    41.3 / 42   the floor smears onto old frames
 *     0.25  13.3   34.2 (28.9)    35.6 / 42   still at the ceiling
 *     0.35  18.5   39.0 (34.9)    30.0 / 35
 *     0.50  26.4   45.4 (41.1)    22.3 / 28   Chrome raised level 4.0 to 4.1
 *   42 is the software encoder's QP ceiling: a P-frame there has no bits
 *   left and keeps old content in skipped blocks.
 * - Per frame, not per second: at 60 fps 0.35 spent 37.3 Mbps for 39.5 dB
 *   (min 36.0), the 30 fps row's quality; the realtime rule's 60 fps ask
 *   (8.5 Mbps) spent 14.3 at 28.7 dB, P-frames at a mean QP of 41.8.
 * - The rate is a ceiling, not a spend: the 4D `swirlPentatope` tumble
 *   coded at 4.3 Mbps (58.7 dB) under every ask from 0.15 to 0.5, and
 *   `swirlTetrahedron` on a pentagrid floor stopped at 19.4 Mbps under
 *   0.5's 26.7 (49.2 dB; 45.2 at 0.15).
 * - Settled around the rate, in Chrome: constant mode codes as variable
 *   does (20 Mbps: 40.38 dB against 40.37); quantizer mode is refused for
 *   H.264; `prefer-software` codes as `no-preference` does; the VA-API
 *   encoder `--hw` exposes failed its first frame ("Encoding error."), and
 *   without `--hw` the hardware rows are unsupported. At the same ask VP9
 *   undershot and lost (8: 6.1 Mbps, 28.6 dB; 20: 12.7 Mbps, 34.8 dB,
 *   against H.264's 29.5 and 40.4) and AV1 gained 1.7 dB at 8 (31.1) and
 *   0.7 at 20 (41.1, spending 18.6).
 * - Firefox's encoder is x264 through FFmpeg (its keyframe's options
 *   banner: rc=abr qpmin=10 qpmax=35, CABAC, B-frames, weighted P). It
 *   overshoots a low ask (8 asked, 12.4 spent, 38.0 dB, P-frames at QP
 *   17.9/20) and at 0.35 spends 20.5 Mbps for 47.0 dB with every frame on
 *   its QP-10 floor. It accepts quantizer mode and ignores the value (q18,
 *   q22 and q26 all coded 12.9 Mbps at 38.6 dB); its VP9 and AV1 spend
 *   15.6-17.5 Mbps whatever the ask.
 * - How often a frame is a keyframe, in Chrome (the specks a skipped block
 *   leaves; "off" is the samples of a frame more than 50 levels of 255
 *   away, then the largest error):
 *     keyframes          asked bpp   Mbps   PSNR-Y   off
 *     2 s apart               0.35   18.6    39.0    38, 183
 *     2 s apart               0.5    26.5    45.4    28, 182
 *     every fifth frame       0.35   20.2    39.4   368, 178
 *     every third             0.45   26.2    43.6    10, 182
 *     every second            0.35   29.1    44.5     9, 180
 *     every second            0.45   29.1    44.5     9, 155 to 180
 *     every frame             0.35   37.0    46.7    13, 57
 *   In Firefox, 2 s apart at 0.35: 20.4 Mbps, 47.0 dB, 4 and 57; every
 *   second at 0.45: 32.1 Mbps, 48.8 dB, 17 and 59.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, firefox } from "./lib/browser.mjs";
import { guardFreshDist, REPO_ROOT } from "./lib/dist-freshness.mjs";

const log = (s) => console.log(`[video-quality] ${s}`);

const args = {
  url: "https://localhost:4173",
  display: null,
  preset: "starter:metal-studio",
  floor: "checker",
  width: 1852,
  height: 960,
  fps: 30,
  seconds: 3,
  configs: null,
  hw: false,
  browser: "chromium",
  frames: null,
  inspect: null,
  perSecond: false,
};
for (const arg of process.argv.slice(2)) {
  const [k, v] = arg.includes("=") ? arg.split(/=(.*)/s) : [arg, ""];
  if (k === "--display") args.display = v;
  else if (k === "--preset") args.preset = v;
  else if (k === "--floor") args.floor = v;
  else if (k === "--size") {
    const m = /^(\d+)x(\d+)$/.exec(v);
    if (!m) throw new Error(`--size wants WxH, got ${v}`);
    args.width = Number(m[1]);
    args.height = Number(m[2]);
  } else if (k === "--fps") args.fps = Number(v);
  else if (k === "--seconds") args.seconds = Number(v);
  else if (k === "--configs") args.configs = v.split(",");
  else if (k === "--hw") args.hw = true;
  else if (k === "--browser") args.browser = v;
  else if (k === "--frames") args.frames = path.resolve(v);
  else if (k === "--inspect") args.inspect = path.resolve(v);
  else if (k === "--per-second") args.perSecond = true;
  else if (k === "--url") args.url = v;
  else if (!k.startsWith("--")) args.url = arg;
  else throw new Error(`unknown argument ${arg}`);
}
args.url = args.url.replace(/\/+$/, "");

// ── --inspect: an exported clip's own facts ──────────────────────────────

/** MP4 child boxes of [start, end): {type, start (body), end}. */
function mp4Boxes(buf, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    let header = 8;
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) size = end - p;
    if (size < header) break;
    out.push({
      type: buf.toString("latin1", p + 4, p + 8),
      start: p + header,
      end: p + size,
    });
    p += size;
  }
  return out;
}
function mp4Path(buf, box, types) {
  let cur = box;
  for (const t of types) {
    cur = mp4Boxes(buf, cur.start, cur.end).find((b) => b.type === t);
    if (cur === undefined) return null;
  }
  return cur;
}

/** H.264 RBSP bit reader (emulation-prevention bytes removed). */
class Bits {
  constructor(bytes) {
    const out = [];
    let zeros = 0;
    for (const b of bytes) {
      if (zeros >= 2 && b === 3) {
        zeros = 0;
        continue;
      }
      zeros = b === 0 ? zeros + 1 : 0;
      out.push(b);
    }
    this.b = out;
    this.p = 0;
  }
  u(n) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.p >= this.b.length * 8) throw new Error("read past the RBSP");
      v = v * 2 + ((this.b[this.p >> 3] >> (7 - (this.p & 7))) & 1);
      this.p++;
    }
    return v;
  }
  ue() {
    let z = 0;
    while (this.u(1) === 0 && z < 32) z++;
    return 2 ** z - 1 + this.u(z);
  }
  se() {
    const k = this.ue();
    return k % 2 ? (k + 1) / 2 : -(k / 2);
  }
}

const HIGH_PROFILES = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134];

function parseSps(nal) {
  const r = new Bits(nal.subarray(1));
  const sps = { profile: r.u(8), chromaArrayType: 1 };
  r.u(8);
  sps.level = r.u(8);
  r.ue();
  if (HIGH_PROFILES.includes(sps.profile)) {
    sps.chromaArrayType = r.ue();
    if (sps.chromaArrayType === 3 && r.u(1)) sps.chromaArrayType = 0;
    r.ue();
    r.ue();
    r.u(1);
    if (r.u(1)) throw new Error("SPS scaling lists are not parsed");
  }
  sps.log2MaxFrameNum = r.ue() + 4;
  sps.pocType = r.ue();
  if (sps.pocType === 0) sps.log2MaxPocLsb = r.ue() + 4;
  else if (sps.pocType === 1) {
    sps.deltaPicOrderAlwaysZero = r.u(1);
    r.se();
    r.se();
    const n = r.ue();
    if (n > 255) throw new Error("SPS POC cycle out of range");
    for (let i = 0; i < n; i++) r.se();
  }
  sps.refFrames = r.ue();
  r.u(1);
  r.ue();
  r.ue();
  sps.frameMbsOnly = r.u(1);
  return sps;
}

function parsePps(nal) {
  const r = new Bits(nal.subarray(1));
  r.ue();
  r.ue();
  const pps = { cabac: r.u(1), bottomFieldPicOrder: r.u(1) };
  if (r.ue() !== 0) throw new Error("PPS slice groups are not parsed");
  pps.refIdxL0 = r.ue() + 1;
  pps.refIdxL1 = r.ue() + 1;
  pps.weightedPred = r.u(1);
  pps.weightedBipred = r.u(2);
  pps.initQp = 26 + r.se();
  r.se();
  r.se();
  r.u(1);
  r.u(1);
  pps.redundantPicCnt = r.u(1);
  return pps;
}

/** One slice header's type and QP (26 + pic_init_qp_minus26 +
 * slice_qp_delta). Walks B slices and explicit weight tables: Firefox's
 * encoder writes both (B-frames, and weighted P prediction). */
function sliceQp(nal, sps, pps) {
  const refIdc = (nal[0] >> 5) & 3;
  const nalType = nal[0] & 31;
  const r = new Bits(nal.subarray(1, 512));
  r.ue();
  const type = r.ue() % 5;
  r.ue();
  r.u(sps.log2MaxFrameNum);
  if (!sps.frameMbsOnly && r.u(1)) r.u(1);
  if (nalType === 5) r.ue();
  if (sps.pocType === 0) {
    r.u(sps.log2MaxPocLsb);
    if (pps.bottomFieldPicOrder) r.se();
  } else if (sps.pocType === 1 && !sps.deltaPicOrderAlwaysZero) {
    r.se();
    if (pps.bottomFieldPicOrder) r.se();
  }
  if (pps.redundantPicCnt) r.ue();
  if (type === 1) r.u(1);
  let active = [pps.refIdxL0, pps.refIdxL1];
  if ((type === 0 || type === 3 || type === 1) && r.u(1)) {
    active = [r.ue() + 1, type === 1 ? r.ue() + 1 : pps.refIdxL1];
  }
  const lists = type === 2 ? 0 : type === 1 ? 2 : 1;
  for (let l = 0; l < lists; l++) {
    if (r.u(1)) {
      for (let k = 0; r.ue() !== 3; k++) {
        if (k > 64) throw new Error("ref_pic_list_modification runs on");
        r.ue();
      }
    }
  }
  if (
    (pps.weightedPred && (type === 0 || type === 3)) ||
    (pps.weightedBipred === 1 && type === 1)
  ) {
    r.ue();
    if (sps.chromaArrayType !== 0) r.ue();
    for (let l = 0; l < (type === 1 ? 2 : 1); l++) {
      for (let i = 0; i < active[l]; i++) {
        if (r.u(1)) {
          r.se();
          r.se();
        }
        if (sps.chromaArrayType !== 0 && r.u(1)) {
          for (let k = 0; k < 4; k++) r.se();
        }
      }
    }
  }
  if (refIdc !== 0) {
    if (nalType === 5) {
      r.u(1);
      r.u(1);
    } else if (r.u(1)) {
      for (let k = 0; ; k++) {
        if (k > 64) throw new Error("dec_ref_pic_marking runs on");
        const op = r.ue();
        if (op === 0) break;
        if (op === 1 || op === 3) r.ue();
        if (op === 2) r.ue();
        if (op === 3 || op === 6) r.ue();
        if (op === 4) r.ue();
      }
    }
  }
  if (pps.cabac && type !== 2 && type !== 4) r.ue();
  return { type: "PBISS"[type], qp: pps.initQp + r.se() };
}

function summary(values) {
  const s = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (s.length === 0) return null;
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    n: s.length,
    min: s[0],
    median: s[Math.floor(s.length / 2)],
    max: s[s.length - 1],
    mean: Math.round(mean * 10) / 10,
  };
}

/**
 * An avcC record with each parameter set's NAL header byte written ONCE
 * and the reserved bits set, or null when it already was. MEASURED in
 * Playwright's Firefox 159: its encoder's description doubles the header
 * byte of every SPS and PPS (`67 67 64 00 28 ...` where the keyframe's
 * in-band copy reads `67 64 00 28 ...`) and leaves the reserved bits zero,
 * a record Chromium's decoder refuses outright. The scorer reads the
 * repaired record and the row says so.
 */
function repairAvcC(a) {
  const sets = [];
  let p = 6;
  let doubled = false;
  const read = (count) => {
    const out = [];
    for (let i = 0; i < count; i++) {
      const len = a.readUInt16BE(p);
      let nal = a.subarray(p + 2, p + 2 + len);
      if (nal.length > 1 && nal[0] === nal[1] && [7, 8].includes(nal[0] & 31)) {
        nal = nal.subarray(1);
        doubled = true;
      }
      out.push(nal);
      p += 2 + len;
    }
    return out;
  };
  sets.push(read(a[5] & 31));
  const ppsCount = a[p];
  p += 1;
  sets.push(read(ppsCount));
  if (!doubled && (a[4] & 0xfc) === 0xfc && (a[5] & 0xe0) === 0xe0) {
    return null;
  }
  const parts = [
    Buffer.from([
      a[0],
      a[1],
      a[2],
      a[3],
      0xfc | (a[4] & 3),
      0xe0 | sets[0].length,
    ]),
  ];
  for (const nal of sets[0])
    parts.push(Buffer.from([nal.length >> 8, nal.length & 255]), nal);
  parts.push(Buffer.from([sets[1].length]));
  for (const nal of sets[1])
    parts.push(Buffer.from([nal.length >> 8, nal.length & 255]), nal);
  // Anything past the PPS list (High-profile chroma fields) rides along.
  parts.push(a.subarray(p));
  return Buffer.concat(parts);
}

/** An avcC record's NAL length size, SPS and first PPS. */
function parseAvcC(record) {
  const fixed = repairAvcC(record);
  const a = fixed ?? record;
  const nalLen = (a[4] & 3) + 1;
  let p = 6;
  const spsLen = a.readUInt16BE(p);
  const sps = parseSps(a.subarray(p + 2, p + 2 + spsLen));
  p += 2 + spsLen;
  for (let i = 1; i < (a[5] & 31); i++) p += 2 + a.readUInt16BE(p);
  p += 1;
  const pps = parsePps(a.subarray(p + 2, p + 2 + a.readUInt16BE(p)));
  return { nalLen, sps, pps, repaired: fixed !== null };
}

/** Each length-prefixed sample's type, size, slice count and mean QP. */
function avcFrames(avc, samples) {
  return samples.map((sample) => {
    const qps = [];
    let type = "?";
    for (let o = 0; o + avc.nalLen <= sample.length;) {
      let len = 0;
      for (let b = 0; b < avc.nalLen; b++) len = len * 256 + sample[o + b];
      const nal = sample.subarray(o + avc.nalLen, o + avc.nalLen + len);
      const nalType = nal[0] & 31;
      if (nalType === 1 || nalType === 5) {
        try {
          const s = sliceQp(nal, avc.sps, avc.pps);
          qps.push(s.qp);
          type = s.type;
        } catch {
          qps.push(null);
        }
      }
      o += avc.nalLen + len;
    }
    const known = qps.filter((q) => q !== null);
    return {
      type,
      bytes: sample.length,
      slices: qps.length,
      qp: known.length ? known.reduce((x, y) => x + y, 0) / known.length : null,
    };
  });
}

/** QP summaries by frame type, as `--inspect` and the matrix report them. */
function qpByType(frames) {
  return Object.fromEntries(
    Object.entries(Object.groupBy(frames, (f) => f.type)).map(([t, fs_]) => [
      t,
      summary(fs_.map((f) => f.qp)),
    ]),
  );
}

function inspectClip(file) {
  const buf = fs.readFileSync(file);
  const root = { start: 0, end: buf.length };
  const moov = mp4Path(buf, root, ["moov"]);
  const trak = mp4Path(buf, moov, ["trak"]);
  const mdhd = mp4Path(buf, trak, ["mdia", "mdhd"]);
  const v1 = buf[mdhd.start] === 1;
  const timescale = buf.readUInt32BE(mdhd.start + (v1 ? 20 : 12));
  const duration = v1
    ? Number(buf.readBigUInt64BE(mdhd.start + 24))
    : buf.readUInt32BE(mdhd.start + 16);
  const stbl = mp4Path(buf, trak, ["mdia", "minf", "stbl"]);
  const stsd = mp4Path(buf, stbl, ["stsd"]);
  const entry = mp4Boxes(buf, stsd.start + 8, stsd.end)[0];
  if (entry.type !== "avc1") {
    return { file, sampleEntry: entry.type, note: "not H.264; not parsed" };
  }
  const width = buf.readUInt16BE(entry.start + 24);
  const height = buf.readUInt16BE(entry.start + 26);
  const avcC = mp4Boxes(buf, entry.start + 78, entry.end).find(
    (b) => b.type === "avcC",
  );
  const avc = parseAvcC(buf.subarray(avcC.start, avcC.end));
  const { sps, pps } = avc;
  const stsz = mp4Path(buf, stbl, ["stsz"]);
  const fixed = buf.readUInt32BE(stsz.start + 4);
  const count = buf.readUInt32BE(stsz.start + 8);
  const sizes = Array.from({ length: count }, (_, i) =>
    fixed !== 0 ? fixed : buf.readUInt32BE(stsz.start + 12 + 4 * i),
  );
  const co64 = mp4Path(buf, stbl, ["stco"]) === null;
  const stco = co64
    ? mp4Path(buf, stbl, ["co64"])
    : mp4Path(buf, stbl, ["stco"]);
  const chunkCount = buf.readUInt32BE(stco.start + 4);
  const stsc = mp4Path(buf, stbl, ["stsc"]);
  const stscRows = Array.from(
    { length: buf.readUInt32BE(stsc.start + 4) },
    (_, i) => ({
      first: buf.readUInt32BE(stsc.start + 8 + 12 * i),
      per: buf.readUInt32BE(stsc.start + 12 + 12 * i),
    }),
  );
  const samples = [];
  for (let c = 0; c < chunkCount && samples.length < count; c++) {
    let per = 0;
    for (const row of stscRows) if (c + 1 >= row.first) per = row.per;
    let off = co64
      ? Number(buf.readBigUInt64BE(stco.start + 8 + 8 * c))
      : buf.readUInt32BE(stco.start + 8 + 4 * c);
    for (let k = 0; k < per && samples.length < count; k++) {
      const size = sizes[samples.length];
      samples.push(buf.subarray(off, off + size));
      off += size;
    }
  }
  const frames = avcFrames(avc, samples);
  const seconds = duration / timescale;
  const fps = count / seconds;
  const total = sizes.reduce((x, y) => x + y, 0);
  const byType = Object.groupBy(frames, (f) => f.type);
  const result = {
    file: path.basename(file),
    width,
    height,
    frames: count,
    seconds: Math.round(seconds * 100) / 100,
    fps: Math.round(fps * 100) / 100,
    mbps: Math.round(((total * 8) / seconds / 1e6) * 100) / 100,
    bitsPerPixel:
      Math.round(((total * 8) / count / (width * height)) * 1000) / 1000,
    profile: sps.profile,
    level: sps.level / 10,
    ...(avc.repaired
      ? { avcC: "malformed (Firefox's doubled NAL header)" }
      : {}),
    entropy: pps.cabac ? "CABAC" : "CAVLC",
    refFrames: sps.refFrames,
    slicesPerFrame: summary(frames.map((f) => f.slices)),
    qpByType: qpByType(frames),
    bytesByType: Object.fromEntries(
      Object.entries(byType).map(([t, fs_]) => [
        t,
        summary(fs_.map((f) => f.bytes)),
      ]),
    ),
  };
  if (args.perSecond) {
    const step = Math.max(1, Math.round(fps));
    result.perSecond = [];
    for (let i = 0; i < count; i += step) {
      const slab = frames.slice(i, i + step);
      result.perSecond.push({
        second: Math.round(i / step),
        qpMean: summary(slab.map((f) => f.qp))?.mean ?? null,
        qpMax: summary(slab.map((f) => f.qp))?.max ?? null,
        kbitsPerFrame: Math.round(
          (slab.reduce((x, f) => x + f.bytes, 0) * 8) / slab.length / 1000,
        ),
      });
    }
  }
  return result;
}

if (args.inspect !== null) {
  console.log(JSON.stringify(inspectClip(args.inspect), null, 1));
  process.exit(0);
}

// ── the browser ──────────────────────────────────────────────────────────

/** Chrome on Linux keeps its VA-API encoder behind these features; `--hw`
 * turns them on for the ENCODE browser so the hardware rows can run. */
const VAAPI_FEATURES =
  "AcceleratedVideoEncoder,VaapiVideoEncoder,VaapiVideoDecoder,VaapiIgnoreDriverChecks";

async function launch(name, { display, hw }) {
  const env = { ...process.env };
  if (name === "firefox") {
    if (display) env.DISPLAY = display;
    return firefox.launch({ headless: !display, env });
  }
  const executablePath =
    name === "chrome" ? "/usr/bin/google-chrome" : chromium.executablePath();
  const features = ["Vulkan", ...(hw ? [VAAPI_FEATURES] : [])].join(",");
  if (display) {
    // motion-export.verify.mjs's real-driver idiom: a headed window on a
    // live X display, NO SwiftShader/ANGLE flags.
    env.DISPLAY = display;
    return chromium.launch({
      executablePath,
      headless: false,
      env,
      args: [
        "--enable-unsafe-webgpu",
        `--enable-features=${features}`,
        "--ignore-gpu-blocklist",
        "--no-sandbox",
      ],
    });
  }
  delete env.DISPLAY;
  return chromium.launch({
    executablePath,
    headless: true,
    env,
    args: [
      "--headless=new",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--no-sandbox",
    ],
  });
}

// ── capture: the app's own encoder input ─────────────────────────────────

/** Installed before the app boots. Observers only: every call is passed
 * straight through, so the app encodes exactly as it would unobserved. */
function captureHooks(maxFrames) {
  const vq = { encoders: [], mp4s: [] };
  window.__vq = vq;
  const records = new WeakMap();
  const configure = VideoEncoder.prototype.configure;
  VideoEncoder.prototype.configure = function (config) {
    let rec = records.get(this);
    if (rec === undefined) {
      rec = { config: null, frames: [], pending: new Set(), encoded: 0 };
      records.set(this, rec);
      vq.encoders.push(rec);
    }
    rec.config = {
      codec: config.codec,
      width: config.width,
      height: config.height,
      bitrate: config.bitrate ?? null,
      bitrateMode: config.bitrateMode ?? null,
      framerate: config.framerate ?? null,
      hardwareAcceleration: config.hardwareAcceleration ?? null,
      latencyMode: config.latencyMode ?? null,
    };
    return configure.call(this, config);
  };
  const encode = VideoEncoder.prototype.encode;
  VideoEncoder.prototype.encode = function (frame, options) {
    const rec = records.get(this);
    if (rec !== undefined) {
      const index = rec.encoded++;
      if (index < maxFrames) {
        // A clone, because the caller closes `frame` the moment encode()
        // returns, while copyTo resolves later.
        const clone = frame.clone();
        const buf = new Uint8Array(clone.allocationSize());
        const meta = {
          index,
          timestamp: frame.timestamp,
          keyFrame: options?.keyFrame === true,
          format: clone.format,
          width: clone.codedWidth,
          height: clone.codedHeight,
        };
        const copy = clone
          .copyTo(buf)
          .then((layout) => {
            rec.frames.push({ ...meta, layout, buf });
          })
          .finally(() => {
            clone.close();
            rec.pending.delete(copy);
          });
        rec.pending.add(copy);
      }
    }
    return encode.call(this, frame, options);
  };
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => {
    if (b instanceof Blob && b.type === "video/mp4") vq.mp4s.push(b);
    return create(b);
  };
}

async function waitFor(page, fn, ms, label, arg) {
  const deadline = Date.now() + ms;
  for (;;) {
    let v = null;
    try {
      v = await page.evaluate(fn, arg);
    } catch (e) {
      if (!/Execution context was destroyed|detached/i.test(String(e))) {
        throw e;
      }
    }
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`timed out: ${label}`);
    await page.waitForTimeout(250);
  }
}

async function captureClip(outDir) {
  await guardFreshDist({ url: args.url });
  const frameCount = Math.round(args.seconds * args.fps);
  const browser = await launch(
    args.browser === "firefox" ? "chromium" : args.browser,
    { display: args.display, hw: false },
  );
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: args.width, height: args.height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const notes = [];
  page.on("console", (m) => {
    const t = m.text();
    if (/Surface compute: tracing|\[video-encode\]/.test(t)) notes.push(t);
  });
  page.on("pageerror", (e) => notes.push(`pageerror: ${e.message}`));
  await page.addInitScript(captureHooks, frameCount + 8);
  try {
    await page.goto(`${args.url}/?motionfps=${args.fps}&surfacestate`);
    await waitFor(
      page,
      () => document.getElementById("presetSelect") !== null,
      60_000,
      "the app to boot",
    );
    // The preset menu, the path a user takes (motion-export's loadPreset).
    const before = await page.evaluate(() => location.hash);
    await waitFor(
      page,
      () => {
        const sel = document.getElementById("presetSelect");
        const details = sel?.closest("details");
        if (details && !details.open) details.open = true;
        const r = sel?.getBoundingClientRect();
        return r !== undefined && r.width > 0 && r.height > 0;
      },
      20_000,
      "the preset menu",
    );
    await page.selectOption("#presetSelect", args.preset);
    await waitFor(
      page,
      (h) => location.hash !== h && location.hash !== "",
      15_000,
      `preset ${args.preset} to load`,
      before,
    );
    await waitFor(
      page,
      () =>
        document
          .getElementById("modeSurfaceBtn")
          ?.getAttribute("aria-pressed") === "true",
      60_000,
      `preset ${args.preset} to enter Surface (it must carry the Surface hint)`,
    );
    // The record is the ordinary light's, and a frame in real light takes
    // many times as long.
    await page.evaluate(() => {
      const realLight = document.getElementById("surfaceRealLight");
      if (realLight.checked && !realLight.disabled) realLight.click();
    });
    if (args.floor !== null) {
      // The Floor section's own controls, as a user sets them.
      await page.evaluate((pattern) => {
        const section = document.getElementById("floorSection");
        if (section && !section.open) section.open = true;
        const box = document.getElementById("floorEnabledCheckbox");
        if (!box.checked) box.click();
        const select = document.getElementById("floorPatternSelect");
        select.value = pattern;
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }, args.floor);
      await page.waitForTimeout(1000);
    }
    // Settled before the click: a compute settle blocks the main thread in
    // bursts, and the click's dispatch times out behind one.
    await waitFor(
      page,
      () => window.__surfaceState?.().settled === true,
      600_000,
      "the first Surface settle",
    );
    const state = await page.evaluate(() => window.__surfaceState());
    log(
      `surface session: engine ${state.engine}, backend ${state.backend?.label ?? "?"}` +
        `${state.backend?.software ? " (SOFTWARE)" : ""}`,
    );
    await page.evaluate((seconds) => {
      const el = document.getElementById("motionClipDurationSlider");
      el.value = String(seconds);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      const details = document.getElementById("captureSection");
      if (details && !details.open) details.open = true;
    }, args.seconds);
    await page.locator("#recordMotionBtn").waitFor({ state: "visible" });
    const t0 = Date.now();
    await page.click("#recordMotionBtn");
    await waitFor(
      page,
      () => window.__vq.mp4s.length > 0,
      3_600_000,
      "the motion clip's MP4",
    );
    log(`motion clip recorded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await waitFor(
      page,
      () => window.__vq.encoders.every((e) => e.pending.size === 0),
      60_000,
      "the frame copies",
    );
    // The session is the encoder that took more than the round-trip
    // probe's one frame.
    const facts = await page.evaluate(() => {
      const session = window.__vq.encoders.reduce((a, b) =>
        b.encoded > a.encoded ? b : a,
      );
      session.frames.sort((a, b) => a.index - b.index);
      window.__vqSession = session;
      const canvas = document.querySelector('canvas[role="application"]');
      return {
        config: session.config,
        encoded: session.encoded,
        captured: session.frames.length,
        probeEncoders: window.__vq.encoders.length - 1,
        format: session.frames[0]?.format ?? null,
        frameSize: session.frames[0]
          ? [session.frames[0].width, session.frames[0].height]
          : null,
        keyFrames: session.frames.filter((f) => f.keyFrame).map((f) => f.index),
        canvas: {
          width: canvas.width,
          height: canvas.height,
          cssWidth: canvas.clientWidth,
          cssHeight: canvas.clientHeight,
        },
        devicePixelRatio: window.devicePixelRatio,
        viewport: [window.innerWidth, window.innerHeight],
        userAgent: navigator.userAgent,
      };
    });
    if (facts.format !== "I420") {
      throw new Error(`captured frames are ${facts.format}, expected I420`);
    }
    fs.mkdirSync(path.join(outDir, "frames"), { recursive: true });
    const [w, h] = facts.frameSize;
    for (let i = 0; i < facts.captured; i++) {
      const b64 = await page.evaluate(
        async ({ i, w, h }) => {
          // Repack to tight I420 whatever the copy's plane layout.
          const f = window.__vqSession.frames[i];
          const out = new Uint8Array((w * h * 3) / 2);
          const planes = [
            [0, w, h],
            [w * h, w / 2, h / 2],
            [w * h + (w / 2) * (h / 2), w / 2, h / 2],
          ];
          planes.forEach(([dst, pw, ph], k) => {
            const { offset, stride } = f.layout[k];
            for (let y = 0; y < ph; y++) {
              out.set(
                f.buf.subarray(offset + y * stride, offset + y * stride + pw),
                dst + y * pw,
              );
            }
          });
          const url = await new Promise((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.readAsDataURL(new Blob([out]));
          });
          return url.slice(url.indexOf(",") + 1);
        },
        { i, w, h },
      );
      fs.writeFileSync(
        path.join(outDir, "frames", `${String(i).padStart(4, "0")}.i420`),
        Buffer.from(b64, "base64"),
      );
    }
    const mp4 = await page.evaluate(async () => {
      const url = await new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.readAsDataURL(window.__vq.mp4s[0]);
      });
      return url.slice(url.indexOf(",") + 1);
    });
    fs.writeFileSync(path.join(outDir, "app.mp4"), Buffer.from(mp4, "base64"));
    const meta = {
      preset: args.preset,
      floor: args.floor,
      url: args.url,
      display: args.display,
      browser: `${args.browser === "chrome" ? "chrome" : "chromium"} ${browser.version()}`,
      width: w,
      height: h,
      fps: args.fps,
      frames: facts.captured,
      keyFrames: facts.keyFrames,
      appConfig: facts.config,
      canvas: facts.canvas,
      devicePixelRatio: facts.devicePixelRatio,
      viewport: facts.viewport,
      engine: state.engine,
      backend: state.backend,
      notes,
      userAgent: facts.userAgent,
    };
    fs.writeFileSync(
      path.join(outDir, "meta.json"),
      JSON.stringify(meta, null, 1),
    );
    return meta;
  } finally {
    await browser.close();
  }
}

// ── the matrix ───────────────────────────────────────────────────────────

/** The rows, against the app's own configured codec string (its level is
 * `h264CodecCandidates`' pick for this size and rate). */
function matrix(meta) {
  const app = meta.appConfig;
  const avc = app.codec;
  const rows = [
    {
      id: "app",
      ...app,
      keyframeEvery: meta.keyFrames[1],
      note: "the session's own config, replayed",
    },
  ];
  // How often a frame stands alone, which is what clears the specks that
  // skipped blocks leave: the spacing, then the rate at every second frame.
  for (const [every, bpp] of [
    [1, 0.35],
    [2, 0.35],
    [2, 0.45],
    [3, 0.35],
    [3, 0.45],
    [5, 0.35],
  ]) {
    rows.push({
      id: `h264-key${every}-bpp${bpp}`,
      codec: avc,
      bitrate: Math.round(meta.width * meta.height * meta.fps * bpp),
      hardwareAcceleration: app.hardwareAcceleration ?? "no-preference",
      keyframeEvery: every,
    });
  }
  // The bits-per-pixel-per-frame ladder the export's rate rule picks its
  // constant from (0.08 was the realtime capture's), unclamped, at the
  // app's own acceleration and codec string.
  for (const bpp of [0.08, 0.15, 0.25, 0.35, 0.5]) {
    rows.push({
      id: `h264-bpp${bpp}`,
      codec: avc,
      bitrate: Math.round(meta.width * meta.height * meta.fps * bpp),
      hardwareAcceleration: app.hardwareAcceleration ?? "no-preference",
    });
  }
  for (const mbps of [8, 20, 40]) {
    rows.push({
      id: `h264-sw-${mbps}M`,
      codec: avc,
      bitrate: mbps * 1e6,
      hardwareAcceleration: "prefer-software",
    });
  }
  rows.push({
    id: "h264-sw-20M-cbr",
    codec: avc,
    bitrate: 20e6,
    bitrateMode: "constant",
    hardwareAcceleration: "prefer-software",
  });
  for (const q of [18, 22, 26]) {
    rows.push({
      id: `h264-sw-q${q}`,
      codec: avc,
      bitrateMode: "quantizer",
      quantizer: q,
      hardwareAcceleration: "prefer-software",
    });
  }
  for (const mbps of [8, 20, 40]) {
    rows.push({
      id: `h264-hw-${mbps}M`,
      codec: avc,
      bitrate: mbps * 1e6,
      hardwareAcceleration: "prefer-hardware",
    });
  }
  for (const mbps of [8, 20]) {
    rows.push({
      id: `vp9-${mbps}M`,
      codec: "vp09.00.40.08",
      bitrate: mbps * 1e6,
      hardwareAcceleration: "prefer-software",
    });
    rows.push({
      id: `av1-${mbps}M`,
      codec: "av01.0.08M.08",
      bitrate: mbps * 1e6,
      hardwareAcceleration: "prefer-software",
    });
  }
  return args.configs === null
    ? rows
    : rows.filter((r) => args.configs.includes(r.id));
}

/** Page side: load the saved frames once. */
async function pageLoadFrames(meta) {
  const frames = [];
  for (let i = 0; i < meta.frames; i++) {
    const r = await fetch(`/frames/${String(i).padStart(4, "0")}.i420`);
    frames.push(new Uint8Array(await r.arrayBuffer()));
  }
  window.__frames = frames;
  window.__meta = meta;
  return frames.length;
}

/** Page side, in the browser under test: encode every frame under `row`
 * and hand the stream back packed (per chunk: u32 length, u8 key flag,
 * f64 timestamp, then the bytes) with the decoder description. */
async function pageEncodeRow({ row }) {
  const frames = window.__frames;
  const meta = window.__meta;
  const W = meta.width;
  const H = meta.height;
  const fps = meta.fps;
  const ts = (i) => Math.round((i * 1_000_000) / fps);
  const colorSpace = {
    primaries: "bt709",
    transfer: "bt709",
    matrix: "bt709",
    fullRange: false,
  };
  const config = {
    codec: row.codec,
    width: W,
    height: H,
    framerate: fps,
    hardwareAcceleration: row.hardwareAcceleration ?? "no-preference",
  };
  if (row.bitrate) config.bitrate = row.bitrate;
  if (row.bitrateMode) config.bitrateMode = row.bitrateMode;
  if (row.latencyMode) config.latencyMode = row.latencyMode;
  if (row.codec.startsWith("avc1")) config.avc = { format: "avc" };
  try {
    const support = await VideoEncoder.isConfigSupported(config);
    if (support.supported !== true) return { id: row.id, supported: false };
  } catch (e) {
    return { id: row.id, supported: false, reason: String(e) };
  }
  const chunks = [];
  let description;
  let error = null;
  const encoder = new VideoEncoder({
    output: (chunk, m) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ type: chunk.type, timestamp: chunk.timestamp, data });
      const d = m?.decoderConfig?.description;
      if (description === undefined && d !== undefined) {
        description = ArrayBuffer.isView(d)
          ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
          : new Uint8Array(d).slice();
      }
    },
    error: (e) => {
      error ??= `encode: ${e.message}`;
    },
  });
  encoder.configure(config);
  const t0 = performance.now();
  for (let i = 0; i < frames.length && error === null; i++) {
    const frame = new VideoFrame(frames[i], {
      format: "I420",
      codedWidth: W,
      codedHeight: H,
      timestamp: ts(i),
      duration: ts(i + 1) - ts(i),
      colorSpace,
    });
    const options = { keyFrame: i % (row.keyframeEvery ?? fps * 2) === 0 };
    if (row.bitrateMode === "quantizer") {
      const key = row.codec.startsWith("avc1")
        ? "avc"
        : row.codec.startsWith("vp09")
          ? "vp9"
          : "av1";
      options[key] = { quantizer: row.quantizer };
    }
    encoder.encode(frame, options);
    frame.close();
    while (encoder.encodeQueueSize > 2) {
      await new Promise((r) =>
        encoder.addEventListener("dequeue", r, { once: true }),
      );
    }
  }
  try {
    await encoder.flush();
  } catch (e) {
    error ??= `flush: ${String(e)}`;
  }
  const encodeMs = performance.now() - t0;
  if (encoder.state !== "closed") encoder.close();
  if (error !== null) return { id: row.id, supported: true, error };
  /** base64 of a byte array, through the browser's own encoder. */
  const base64 = async (bytes) => {
    const url = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(new Blob([bytes]));
    });
    return url.slice(url.indexOf(",") + 1);
  };
  const parts = [];
  for (const c of chunks) {
    const head = new Uint8Array(13);
    const view = new DataView(head.buffer);
    view.setUint32(0, c.data.byteLength);
    view.setUint8(4, c.type === "key" ? 1 : 0);
    view.setFloat64(5, c.timestamp);
    parts.push(head, c.data);
  }
  return {
    id: row.id,
    supported: true,
    encodeMs: Math.round(encodeMs),
    description: description === undefined ? null : await base64(description),
    stream: await base64(await new Blob(parts).arrayBuffer()),
  };
}

/** Page side, in the scorer: decode `encoded` through a SOFTWARE decoder
 * (the reference, never a variable), score every frame against the
 * source, and crop one frame — the caller's, or on the first row the
 * worst frame's worst window. */
async function pageScoreRow({ row, encoded, crop }) {
  const frames = window.__frames;
  const meta = window.__meta;
  const W = meta.width;
  const H = meta.height;
  const fps = meta.fps;
  const ts = (i) => Math.round((i * 1_000_000) / fps);
  const fromBase64 = (b64) => {
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };
  const packed = fromBase64(encoded.stream);
  const chunks = [];
  for (let o = 0; o + 13 <= packed.length;) {
    const view = new DataView(packed.buffer, o, 13);
    const len = view.getUint32(0);
    chunks.push({
      type: view.getUint8(4) === 1 ? "key" : "delta",
      timestamp: view.getFloat64(5),
      data: packed.subarray(o + 13, o + 13 + len),
    });
    o += 13 + len;
  }
  const description =
    encoded.description === null ? undefined : fromBase64(encoded.description);
  const encodeMs = encoded.encodeMs;
  let error = null;

  // Decode through a software decoder: the reference, not a variable.
  const decoded = new Map();
  const copies = [];
  const decoder = new VideoDecoder({
    output: (f) => {
      const rect = { x: 0, y: 0, width: W, height: H };
      const buf = new Uint8Array(f.allocationSize({ rect }));
      const format = f.format;
      const timestamp = f.timestamp;
      copies.push(
        f
          .copyTo(buf, { rect })
          .then((layout) => decoded.set(timestamp, { buf, layout, format }))
          .finally(() => f.close()),
      );
    },
    error: (e) => {
      error ??= `decode: ${e.message}`;
    },
  });
  decoder.configure({
    codec: row.codec,
    codedWidth: W,
    codedHeight: H,
    hardwareAcceleration: "prefer-software",
    ...(description !== undefined ? { description } : {}),
  });
  for (const c of chunks) {
    decoder.decode(
      new EncodedVideoChunk({
        type: c.type,
        timestamp: c.timestamp,
        data: c.data,
      }),
    );
  }
  try {
    await decoder.flush();
  } catch (e) {
    error ??= `decode flush: ${String(e)}`;
  }
  await Promise.all(copies);
  if (decoder.state !== "closed") decoder.close();
  if (error !== null) return { id: row.id, supported: true, error };

  /** Tight I420 planes [Y, U, V] of a decoded frame (I420 or NV12). */
  const planesOf = ({ buf, layout, format }) => {
    const cw = W / 2;
    const ch = H / 2;
    const plane = (k, pw, ph) => {
      const out = new Uint8Array(pw * ph);
      for (let y = 0; y < ph; y++) {
        const o = layout[k].offset + y * layout[k].stride;
        out.set(buf.subarray(o, o + pw), y * pw);
      }
      return out;
    };
    const Y = plane(0, W, H);
    if (format === "I420") return [Y, plane(1, cw, ch), plane(2, cw, ch)];
    if (format === "NV12") {
      const uv = plane(1, W, ch);
      const U = new Uint8Array(cw * ch);
      const V = new Uint8Array(cw * ch);
      for (let i = 0; i < cw * ch; i++) {
        U[i] = uv[2 * i];
        V[i] = uv[2 * i + 1];
      }
      return [Y, U, V];
    }
    throw new Error(`decoded format ${format} not handled`);
  };
  const mse = (a, aOff, b, n) => {
    let s = 0;
    for (let k = 0; k < n; k++) {
      const d = a[aOff + k] - b[k];
      s += d * d;
    }
    return s / n;
  };
  /** How many samples are off by more than 50 levels, and the largest: a
   * speck is a few samples, which no mean over a frame can show. */
  const far = (a, planes) => {
    let count = 0;
    let largest = 0;
    let o = 0;
    for (const plane of planes) {
      for (const v of plane) {
        const d = Math.abs(a[o++] - v);
        if (d > 50) count++;
        if (d > largest) largest = d;
      }
    }
    return { count, largest };
  };
  const psnr = (m) => (m === 0 ? 99 : 10 * Math.log10((255 * 255) / m));
  /** x264's SSIM: 8x8 windows on a 4-pixel stride, luma only. */
  const ssim = (a, b) => {
    const bw = W >> 2;
    const bh = H >> 2;
    const sums = new Float64Array(bw * bh * 4);
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        let s1 = 0;
        let s2 = 0;
        let ss = 0;
        let s12 = 0;
        for (let y = 0; y < 4; y++) {
          const row0 = (by * 4 + y) * W + bx * 4;
          for (let x = 0; x < 4; x++) {
            const p = a[row0 + x];
            const q = b[row0 + x];
            s1 += p;
            s2 += q;
            ss += p * p + q * q;
            s12 += p * q;
          }
        }
        const k = (by * bw + bx) * 4;
        sums[k] = s1;
        sums[k + 1] = s2;
        sums[k + 2] = ss;
        sums[k + 3] = s12;
      }
    }
    const c1 = 0.01 * 0.01 * 255 * 255 * 64;
    const c2 = 0.03 * 0.03 * 255 * 255 * 64 * 63;
    let total = 0;
    let n = 0;
    for (let by = 0; by + 1 < bh; by++) {
      for (let bx = 0; bx + 1 < bw; bx++) {
        let s1 = 0;
        let s2 = 0;
        let ss = 0;
        let s12 = 0;
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const k = ((by + dy) * bw + bx + dx) * 4;
          s1 += sums[k];
          s2 += sums[k + 1];
          ss += sums[k + 2];
          s12 += sums[k + 3];
        }
        const vars = ss * 64 - s1 * s1 - s2 * s2;
        const covar = s12 * 64 - s1 * s2;
        total +=
          ((2 * s1 * s2 + c1) * (2 * covar + c2)) /
          ((s1 * s1 + s2 * s2 + c1) * (vars + c2));
        n++;
      }
    }
    return total / n;
  };

  const perFrame = [];
  const ySize = W * H;
  const cSize = ySize / 4;
  let worst = { index: -1, psnr: Infinity };
  for (let i = 0; i < frames.length; i++) {
    const got = decoded.get(ts(i));
    if (got === undefined) {
      perFrame.push(null);
      continue;
    }
    const [Y, U, V] = planesOf(got);
    const src = frames[i];
    const py = psnr(mse(src, 0, Y, ySize));
    const pu = psnr(mse(src, ySize, U, cSize));
    const pv = psnr(mse(src, ySize + cSize, V, cSize));
    const s = ssim(src, Y);
    const { count, largest } = far(src, [Y, U, V]);
    perFrame.push({ py, pu, pv, ssim: s, count, largest });
    if (py < worst.psnr) worst = { index: i, psnr: py };
  }
  const ok = perFrame.filter((f) => f !== null);
  const mean = (k) => ok.reduce((a, f) => a + f[k], 0) / ok.length;
  const min = (k) => Math.min(...ok.map((f) => f[k]));
  const bytes = chunks.reduce((a, c) => a + c.data.byteLength, 0);
  const seconds = frames.length / fps;
  const keyBytes = chunks
    .filter((c) => c.type === "key")
    .map((c) => c.data.byteLength);
  const deltaBytes = chunks
    .filter((c) => c.type === "delta")
    .map((c) => c.data.byteLength);
  const avg = (xs) =>
    xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

  // The crop: the caller's frame and rectangle, or — on the first row —
  // this row's worst frame and the window where its error is largest.
  let pick = crop;
  if (pick === null) {
    const got = decoded.get(ts(worst.index));
    const [Y] = planesOf(got);
    const src = frames[worst.index];
    const cell = 32;
    const cw = Math.floor(W / cell);
    const chh = Math.floor(H / cell);
    const err = new Float64Array(cw * chh);
    for (let y = 0; y < chh * cell; y++) {
      for (let x = 0; x < cw * cell; x++) {
        const d = src[y * W + x] - Y[y * W + x];
        err[Math.floor(y / cell) * cw + Math.floor(x / cell)] += d * d;
      }
    }
    const winW = Math.min(16, cw);
    const winH = Math.min(9, chh);
    let best = { x: 0, y: 0, e: -1 };
    for (let y = 0; y + winH <= chh; y++) {
      for (let x = 0; x + winW <= cw; x++) {
        let e = 0;
        for (let yy = 0; yy < winH; yy++) {
          for (let xx = 0; xx < winW; xx++) e += err[(y + yy) * cw + x + xx];
        }
        if (e > best.e) best = { x, y, e };
      }
    }
    pick = {
      frame: worst.index,
      x: best.x * cell,
      y: best.y * cell,
      w: winW * cell,
      h: winH * cell,
    };
  }
  /** BT.709 limited -> RGB PNG of the crop, 2x nearest. */
  const cropPng = (Y, U, V) => {
    const c = new OffscreenCanvas(pick.w * 2, pick.h * 2);
    const g = c.getContext("2d");
    const img = g.createImageData(pick.w * 2, pick.h * 2);
    for (let y = 0; y < pick.h * 2; y++) {
      for (let x = 0; x < pick.w * 2; x++) {
        const sx = pick.x + (x >> 1);
        const sy = pick.y + (y >> 1);
        const yy = 1.164383 * (Y[sy * W + sx] - 16);
        const ci = (sy >> 1) * (W / 2) + (sx >> 1);
        const u = U[ci] - 128;
        const v = V[ci] - 128;
        const o = (y * pick.w * 2 + x) * 4;
        img.data[o] = yy + 1.792741 * v;
        img.data[o + 1] = yy - 0.213249 * u - 0.532909 * v;
        img.data[o + 2] = yy + 2.112402 * u;
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  };
  const toDataUrl = async (canvas) => {
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(blob);
    });
  };
  const got = decoded.get(ts(pick.frame));
  const [cy, cu, cv] = planesOf(got);
  window.__crops ??= {};
  window.__crops[row.id] = cropPng(cy, cu, cv);
  if (!window.__crops.source) {
    const src = frames[pick.frame];
    window.__crops.source = cropPng(
      src,
      src.subarray(ySize, ySize + cSize),
      src.subarray(ySize + cSize),
    );
  }
  return {
    id: row.id,
    supported: true,
    mbps: (bytes * 8) / seconds / 1e6,
    bitsPerPixel: (bytes * 8) / frames.length / (W * H),
    psnrY: mean("py"),
    psnrYMin: min("py"),
    psnrU: mean("pu"),
    psnrV: mean("pv"),
    ssim: mean("ssim"),
    ssimMin: min("ssim"),
    farSamples: mean("count"),
    farFrames: ok.filter((f) => f.count > 0).length / ok.length,
    farthest: Math.max(...ok.map((f) => f.largest)),
    worstFrame: worst.index,
    decodedFrames: ok.length,
    keyFrameBytes: avg(keyBytes),
    deltaFrameBytes: avg(deltaBytes),
    encodeMs: Math.round(encodeMs),
    perFramePsnrY: perFrame.map((f) =>
      f === null ? null : Math.round(f.py * 100) / 100,
    ),
    crop: pick,
    cropPng: await toDataUrl(window.__crops[row.id]),
  };
}

/** Page side: the source crop beside every row's, labelled, one PNG. */
async function pageSheet(labels) {
  const crops = window.__crops;
  const ids = ["source", ...labels.map((l) => l.id).filter((id) => crops[id])];
  const first = crops.source;
  const cols = 3;
  const pad = 28;
  const cw = first.width;
  const ch = first.height;
  const rowsN = Math.ceil(ids.length / cols);
  const c = new OffscreenCanvas(cols * cw, rowsN * (ch + pad));
  const g = c.getContext("2d");
  g.fillStyle = "#111";
  g.fillRect(0, 0, c.width, c.height);
  g.font = "18px sans-serif";
  ids.forEach((id, k) => {
    const x = (k % cols) * cw;
    const y = Math.floor(k / cols) * (ch + pad);
    g.drawImage(crops[id], x, y + pad);
    g.fillStyle = "#fff";
    const label = labels.find((l) => l.id === id)?.text ?? "source (lossless)";
    g.fillText(label, x + 6, y + 20);
  });
  const blob = await c.convertToBlob({ type: "image/png" });
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(blob);
  });
}

async function scoreMatrix(dir, meta) {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/frames/")) {
      const file = path.join(dir, "frames", path.basename(req.url));
      if (fs.existsSync(file)) {
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(fs.readFileSync(file));
        return;
      }
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!DOCTYPE html><title>video quality</title>");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const browser = await launch(args.browser, {
    display: args.display,
    hw: args.hw,
  });
  // The scorer is ALWAYS a headless Chromium and its software decoder, so
  // every browser's encode is judged by one reference.
  const scorer = await launch("chromium", { display: null, hw: false });
  const results = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => log(`pageerror: ${e.message}`));
    await page.goto(origin);
    const n = await page.evaluate(pageLoadFrames, meta);
    const score = await scorer.newPage();
    score.on("pageerror", (e) => log(`scorer pageerror: ${e.message}`));
    await score.goto(origin);
    await score.evaluate(pageLoadFrames, meta);
    log(
      `encoding ${n} frames ${meta.width}x${meta.height} @ ${meta.fps} fps in ${args.browser} ${browser.version()}`,
    );
    let crop = null;
    for (const row of matrix(meta)) {
      const t0 = Date.now();
      const encoded = await page.evaluate(pageEncodeRow, { row });
      const t1 = Date.now();
      let repaired = false;
      if (encoded.description && row.codec.startsWith("avc1")) {
        const fixed = repairAvcC(Buffer.from(encoded.description, "base64"));
        if (fixed !== null) {
          encoded.description = fixed.toString("base64");
          repaired = true;
        }
      }
      const r =
        encoded.supported && !encoded.error
          ? await score.evaluate(pageScoreRow, { row, encoded, crop })
          : encoded;
      const t2 = Date.now();
      if (encoded.description && row.codec.startsWith("avc1")) {
        try {
          const avc = parseAvcC(Buffer.from(encoded.description, "base64"));
          const bytes = Buffer.from(encoded.stream, "base64");
          const samples = [];
          for (let o = 0; o + 13 <= bytes.length;) {
            const len = bytes.readUInt32BE(o);
            samples.push(bytes.subarray(o + 13, o + 13 + len));
            o += 13 + len;
          }
          r.qp = qpByType(avcFrames(avc, samples));
          r.spsLevel = avc.sps.level / 10;
          r.spsProfile = avc.sps.profile;
        } catch (e) {
          r.qpError = String(e);
        }
      }
      if (r.error && encoded.stream) {
        // A stream the reference decoder refused is kept for reading back.
        const stem = path.join(dir, `refused-${args.browser}-${row.id}`);
        fs.writeFileSync(
          `${stem}.packed`,
          Buffer.from(encoded.stream, "base64"),
        );
        if (encoded.description) {
          fs.writeFileSync(
            `${stem}.avcc`,
            Buffer.from(encoded.description, "base64"),
          );
        }
      }
      if (repaired) r.descriptionRepaired = true;
      r.stepMs = {
        encode: t1 - t0,
        score: t2 - t1,
        parse: Date.now() - t2,
      };
      if (r.supported && !r.error) {
        crop ??= r.crop;
        const png = path.join(dir, `crop-${r.id}.png`);
        fs.writeFileSync(png, Buffer.from(r.cropPng.split(",")[1], "base64"));
        delete r.cropPng;
      }
      results.push({ row, ...r });
      log(formatRow(row, r));
    }
    const labels = results
      .filter((r) => r.supported && !r.error)
      .map((r) => ({
        id: r.id,
        text: `${r.id}: ${r.mbps.toFixed(1)} Mbps, PSNR-Y ${r.psnrY.toFixed(1)} dB`,
      }));
    if (labels.length > 0) {
      const sheet = await score.evaluate(pageSheet, labels);
      fs.writeFileSync(
        path.join(dir, "sheet.png"),
        Buffer.from(sheet.split(",")[1], "base64"),
      );
    }
    if (crop !== null) {
      const src = await score.evaluate(async () => {
        const blob = await window.__crops.source.convertToBlob({
          type: "image/png",
        });
        return new Promise((resolve) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.readAsDataURL(blob);
        });
      });
      fs.writeFileSync(
        path.join(dir, "crop-source.png"),
        Buffer.from(src.split(",")[1], "base64"),
      );
    }
    return { browser: `${args.browser} ${browser.version()}`, crop, results };
  } finally {
    await browser.close();
    await scorer.close();
    server.close();
  }
}

function formatRow(row, r) {
  const name = r.id.padEnd(18);
  if (!r.supported)
    return `${name} unsupported${r.reason ? ` (${r.reason})` : ""}`;
  if (r.error) return `${name} FAILED ${r.error}`;
  const asked =
    row.bitrateMode === "quantizer"
      ? `q${row.quantizer}`
      : `${((row.bitrate ?? 0) / 1e6).toFixed(1)}M${row.bitrateMode === "constant" ? " cbr" : ""}`;
  return (
    `${name} asked ${asked.padEnd(9)} got ${r.mbps.toFixed(2).padStart(6)} Mbps ` +
    `(${r.bitsPerPixel.toFixed(3)} bpp)  PSNR-Y ${r.psnrY.toFixed(2)} (min ${r.psnrYMin.toFixed(2)})  ` +
    `U/V ${r.psnrU.toFixed(1)}/${r.psnrV.toFixed(1)}  SSIM ${r.ssim.toFixed(4)} (min ${r.ssimMin.toFixed(4)})  ` +
    `off>50 ${r.farSamples.toFixed(1)}/frame in ${Math.round(100 * r.farFrames)}% (most ${r.farthest})  ` +
    `key/delta ${Math.round((r.keyFrameBytes ?? 0) / 1000)}/${Math.round((r.deltaFrameBytes ?? 0) / 1000)} kB  ` +
    (r.qp
      ? `QP I ${r.qp.I?.mean ?? "-"} P ${r.qp.P?.mean ?? "-"} (max ${r.qp.P?.max ?? "-"})` +
        (r.qp.B ? ` B ${r.qp.B.mean} (max ${r.qp.B.max})` : "") +
        ` L${r.spsLevel}  `
      : r.qpError
        ? `QP unread (${r.qpError})  `
        : "") +
    (r.descriptionRepaired ? "avcC REPAIRED  " : "") +
    `encode ${r.encodeMs} ms (steps ${r.stepMs.encode}/${r.stepMs.score}/${r.stepMs.parse} ms)`
  );
}

// ── main ─────────────────────────────────────────────────────────────────

const dir =
  args.frames ??
  path.join(
    REPO_ROOT,
    "scripts/out/video-quality",
    `${args.preset.replace(":", "-")}${args.floor ? `-${args.floor}` : ""}-${args.width}x${args.height}-${args.fps}fps`,
  );
let meta;
if (args.frames === null) {
  log(
    `capturing ${args.preset} at ${args.width}x${args.height}, ${args.fps} fps, ${args.seconds} s` +
      ` on ${args.display ? `display ${args.display}` : "headless SwiftShader"}`,
  );
  meta = await captureClip(dir);
} else {
  meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
}
log(
  `frames ${meta.width}x${meta.height} (canvas ${meta.canvas.width}x${meta.canvas.height}, ` +
    `css ${meta.canvas.cssWidth}x${meta.canvas.cssHeight}, dpr ${meta.devicePixelRatio}); ` +
    `app encoder ${meta.appConfig.codec} ${(meta.appConfig.bitrate / 1e6).toFixed(2)} Mbps ` +
    `${meta.appConfig.hardwareAcceleration}; engine ${meta.engine} on ${meta.backend?.label ?? "?"}`,
);
for (const note of meta.notes) log(`app note: ${note}`);
const scored = await scoreMatrix(dir, meta);
fs.writeFileSync(
  path.join(dir, `results-${args.browser}.json`),
  JSON.stringify({ meta, ...scored }, null, 1),
);
log(
  `wrote ${path.relative(REPO_ROOT, dir)}/results-${args.browser}.json and sheet.png`,
);
