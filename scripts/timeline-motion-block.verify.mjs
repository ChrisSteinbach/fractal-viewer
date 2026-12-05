#!/usr/bin/env node
/**
 * The continuous-motion block gate: end-to-end PASS/FAIL verification, in a
 * real headless browser, that a timeline block of flagged Flame keyframes
 * EXPORTS as a moving, morphing flame — every frame a converged flame of the
 * interpolated system at the motion clock's pose — in 3D AND in 4D.
 *
 * WHAT IT DRIVES, through the panel only (no app internals): two Flame
 * keyframes per dimension, both flagged with the row's ↻ toggle, the second
 * at speed 3, morph/hold 1 s each, then ⏺ Export (the offline frame-exact
 * path). 3D: Twisted Tetrahedron / spectrum -> Sierpinski / sunset, so the
 * leg blends geometry AND palette. 4D: Pentatope -> 16-cell, so the leg
 * blends lifted 4D maps of different counts under the rotor tumble.
 *
 * WHAT IT ASSERTS, on what the app handed the worker and the encoder (read
 * through pass-through hooks on Worker.postMessage, VideoEncoder.encode and
 * URL.createObjectURL — observers only, nothing can make a broken build
 * look fixed):
 *
 *   - the clip is the AUTHORED length: 4 s x 30 fps = 120 encoded frames,
 *     and the decoded file lasts 4 s;
 *   - THE RATE ROWS: the same authored 3D timeline re-exported at 15 and
 *     at 60 fps through the Timeline section's own Clip rate is 60 / 240
 *     frames and samples over the same 4 s, and every block frame's pose
 *     equals (to 1e-6) the 30 fps export's at the same virtual time;
 *   - the export starts exactly ONE flame session (the entry keyframe's):
 *     the inside leg swaps the system in place, never re-enters the render;
 *   - every block frame carries exactly ONE setSystem — the pose rides the
 *     same restart, so the export's frame wait cannot be satisfied by a
 *     stale chunk of a separate pose restart;
 *   - one reseed value across the block (residual noise holds still);
 *   - the pose moves every frame (3D: the projection; 4D: the rotor, with
 *     the lifted maps present on every commit and no 3D projection);
 *   - 3D: the look passes spectrum -> blended ramp -> sunset;
 *   - 4D: the map count moves from the pentatope's 5 to the 16-cell's 8;
 *   - THE FILE PLAYS: the SPS colour description is BT.709 limited range
 *     (primaries/transfer/matrix 1/1/1, full_range 0), and the clip decodes
 *     in a <video> element to a PICTURE — frames with real luma spread,
 *     never the one flat colour a dead encoder yields;
 *   - no page errors.
 *
 * THE PLAYABILITY ROWS exist because a clip passed every row above and
 * played as nothing. Its SPS carried transfer_characteristics 13 (sRGB,
 * copied from the canvas frame's colour space — Shotcut: "unknown (13)"),
 * and on the owner's machine every frame decoded to RGB (0, 77, 0): the
 * encoder had been fed all-zero planes. `video-encode.ts`'s header holds
 * the diagnosis; MEASURED on the pre-fix build here (SwiftShader), the SPS
 * row reads 1/13/1 full_range 1 and fails. The flat-picture row could not
 * be reproduced on SwiftShader (its encoder imported the canvas fine); it
 * is the check that would have caught the owner's clip, whose decode has
 * luma spread 0. On the fixed build, same box: SPS 1/1/1 full_range 0;
 * decoded luma spread 20 (3D) and 13 (4D); 120 samples each.
 *
 * NON-VACUITY, measured while building the feature: with the inside-leg
 * eligibility check still requiring the session's first-frame flag (which
 * every block commit clears), live playback posted a SECOND `start` and the
 * palette snapped straight to the target — exactly what the one-start and
 * blended-ramp rows fail on. The rate rows' own case, measured when they
 * were added (with the 15 fps row alone): a block clock that scales its
 * elapsed time by the export rate fails the pose row, worst |diff| 0.50,
 * and no other row. Their first cut authored a fresh timeline per rate and
 * differed by 1.13 on a correct build, hence one timeline, re-exported.
 *
 * MEASURED at introduction (SwiftShader, CPU flame backend, 1M-iteration
 * floor): 3D 120 frames in 23 s, 89 block frames at ~230 ms each; 4D 120
 * frames in 28 s, 89 block frames. The rate rows, same box: 15 fps 60
 * frames in 10 s (44 block frames compared, worst pose |diff| 1.5e-15),
 * 60 fps 240 frames in 37 s (89 compared, worst 1.5e-15).
 *
 *   node scripts/timeline-motion-block.verify.mjs [url]     # default :4173
 *
 * Serve a production build first (`npm run build && npm run preview`); the
 * dev server works too. Exit 0 = every assertion held. Exit 1 = a failure.
 */
import http from "node:http";
import { chromium } from "playwright-core";
import { guardFreshDist } from "./lib/dist-freshness.mjs";

let url = "https://localhost:4173";
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--url=")) url = arg.slice(6);
  else if (!arg.startsWith("--")) url = arg;
}
url = url.replace(/\/+$/, "");
await guardFreshDist({ url });

const log = (s) => console.log(`[timeline-motion-block] ${s}`);
let failed = 0;
const check = (cond, s) => {
  if (cond) log(`ok   ${s}`);
  else {
    failed++;
    log(`FAIL ${s}`);
  }
};

const browser = await chromium.launch({
  executablePath: chromium.executablePath(),
  headless: true,
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});

/** Build a flagged two-keyframe block through the panel, install the
 * pass-through hooks, and export it at 30 fps. */
async function runCase(page, { first, second, secondPalette }) {
  await page.goto(`${url}/`);
  await page.evaluate(() => localStorage.removeItem("fractal-viewer:timeline"));
  await page.reload();
  await page.waitForFunction(() => document.getElementById("timelineAddBtn"));
  const authored = await page.evaluate(
    async ({ first, second, secondPalette }) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const converge = async () => {
        const t0 = performance.now();
        while (performance.now() - t0 < 120000) {
          await wait(250);
          const text = document.getElementById("flameProgress").textContent;
          if (/\(100%\)/.test(text)) return true;
        }
        return false;
      };
      const fire = (el, type) =>
        el.dispatchEvent(new Event(type, { bubbles: true }));
      const loadPreset = async (value) => {
        const sel = document.getElementById("presetSelect");
        sel.value = value;
        fire(sel, "change");
        await wait(3000);
      };
      const floorIterations = () => {
        const s = document.getElementById("flameIterationsSlider");
        s.value = "0";
        fire(s, "input");
        fire(s, "change");
      };
      const addFlameKeyframe = async () => {
        floorIterations();
        document.getElementById("modeFlameBtn").click();
        const ok = await converge();
        document.getElementById("timelineAddBtn").click();
        await wait(500);
        return ok;
      };
      await wait(2000);
      await loadPreset(first);
      const pal = document.getElementById("flamePalette");
      pal.value = "spectrum";
      fire(pal, "change");
      const c1 = await addFlameKeyframe();
      await loadPreset(second);
      pal.value = secondPalette;
      fire(pal, "change");
      const c2 = await addFlameKeyframe();
      for (let i = 0; i < 2; i++) {
        document.querySelectorAll(".timeline-step-motion-toggle")[i].click();
        await wait(200);
      }
      const rows = () => document.querySelectorAll(".timeline-step");
      const speed = rows()[1].querySelectorAll("input[type='number']")[2];
      speed.value = "3";
      fire(speed, "change");
      await wait(200);
      for (const field of [0, 1]) {
        for (let r = 0; r < 2; r++) {
          const input = rows()[r].querySelectorAll("input[type='number']")[
            field
          ];
          input.value = "1";
          fire(input, "change");
          await wait(100);
        }
      }
      const flagged = Array.from(rows()).every((r) =>
        r.classList.contains("in-motion-block"),
      );

      // Pass-through observers, installed once per page load; exportClip
      // resets what they collect before each export.
      // Per encoder instance: the export's own round-trip probe encodes one
      // frame on a separate encoder first, so only the instance that
      // encoded the most frames (the clip's session) is the clip.
      window.__encodes = new Map();
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (...a) {
        if (!window.__encodes.has(this)) window.__encodes.set(this, []);
        window.__encodes.get(this).push(window.__posts.length);
        return encode.apply(this, a);
      };
      const create = URL.createObjectURL;
      URL.createObjectURL = function (b) {
        if (b instanceof Blob && /video/.test(b.type)) {
          window.__clip = b.size;
          window.__clipBlob = b;
        }
        return create.call(this, b);
      };
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (m, ...rest) {
        if (m && (m.type === "start" || m.type === "setSystem")) {
          window.__posts.push({
            type: m.type,
            seed: m.seed,
            fourD: m.fourD !== undefined,
            maps: m.fourD ? m.fourD.transforms4.length : m.transforms?.length,
            pose: m.fourDView
              ? m.fourDView.rotor.join(",")
              : m.projection
                ? m.projection.join(",")
                : null,
            projection: m.projection !== undefined,
            palette: m.look
              ? typeof m.look.palette === "string"
                ? m.look.palette
                : "ramp"
              : null,
          });
        }
        return post.call(this, m, ...rest);
      };
      return { converged: c1 && c2, flagged };
    },
    { first, second, secondPalette },
  );
  return { ...authored, ...(await exportClip(page, 30)) };
}

/** Export the page's already-authored timeline at `fps`, set through the
 * Timeline section's own Clip rate slider as a user sets it, and collect
 * what the worker and the encoder were handed. */
async function exportClip(page, fps) {
  return page.evaluate(async (fps) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__posts = [];
    window.__clip = null;
    window.__clipBlob = null;
    window.__encodes.clear();
    const rate = document.getElementById("timelineExportFpsSlider");
    rate.value = String(fps);
    rate.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(100);
    const t0 = performance.now();
    document.getElementById("timelineExportBtn").click();
    while (window.__clip === null && performance.now() - t0 < 900000) {
      await wait(1000);
    }
    // The downloaded bytes, for the playability rows (decoded outside
    // this page: the app's isolated page refuses blob media).
    let clipB64 = "";
    if (window.__clipBlob) {
      const bytes = new Uint8Array(await window.__clipBlob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      clipB64 = btoa(bin);
    }
    return {
      clipB64,
      secs: Math.round((performance.now() - t0) / 1000),
      clip: window.__clip,
      frames: [...window.__encodes.values()].reduce(
        (a, b) => (b.length > a.length ? b : a),
        [],
      ),
      encoders: window.__encodes.size,
      posts: window.__posts,
    };
  }, fps);
}

/** Each encoded frame's committed pose: the last setSystem posted before
 * that frame's encode (null before the block starts), parsed to numbers. */
function framePoses(r) {
  return r.frames.map((n) => {
    const sys = r.posts.slice(0, n).filter((p) => p.type === "setSystem");
    const pose = sys.at(-1)?.pose ?? null;
    return pose === null ? null : pose.split(",").map(Number);
  });
}

/**
 * Decode `clip` the way a player does: served from a plain local HTTP
 * origin into a fresh page's <video>, three frames drawn and measured
 * (mean and spread of luma, and the corner pixel).
 */
async function decodeClip(clip) {
  const server = http.createServer((req, res) => {
    if (req.url === "/clip.mp4") {
      res.writeHead(200, { "content-type": "video/mp4" });
      res.end(clip);
    } else {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!DOCTYPE html><video id=v muted src=/clip.mp4></video>");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return await page.evaluate(async () => {
      const video = document.getElementById("v");
      if (video.readyState < 2) {
        await new Promise((resolve, reject) => {
          video.onloadeddata = resolve;
          video.onerror = () =>
            reject(new Error(`video error ${video.error?.code}`));
        });
      }
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = 90;
      const g = c.getContext("2d", { willReadFrequently: true });
      const frames = [];
      for (const t of [0.5, 2.0, 3.5]) {
        video.currentTime = t;
        await new Promise((resolve) => (video.onseeked = resolve));
        g.drawImage(video, 0, 0, 160, 90);
        const d = g.getImageData(0, 0, 160, 90).data;
        let sum = 0;
        let sq = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          sum += y;
          sq += y * y;
        }
        const mean = sum / n;
        frames.push({
          t,
          mean: Math.round(mean),
          spread: Math.round(Math.sqrt(Math.max(0, sq / n - mean * mean))),
          corner: [d[0], d[1], d[2]],
        });
      }
      return { duration: video.duration, frames };
    });
  } catch (e) {
    return { error: String(e) };
  } finally {
    await page.close();
    server.close();
  }
}

/**
 * The colour description in the clip's SPS: walk the MP4 head to avcC, then
 * Exp-Golomb through the SPS to its VUI (the same fields ffprobe reports).
 */
function spsColour(buf) {
  const at = buf.indexOf(Buffer.from("avcC"));
  if (at < 0) return { error: "no avcC" };
  const spsLen = buf.readUInt16BE(at + 4 + 6);
  const nal = buf.subarray(at + 4 + 8, at + 4 + 8 + spsLen);
  const rbsp = [];
  let zeros = 0;
  for (const b of nal.subarray(1)) {
    if (zeros >= 2 && b === 3) {
      zeros = 0;
      continue;
    }
    rbsp.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  let pos = 0;
  const bit = () => (rbsp[pos >> 3] >> (7 - (pos++ & 7))) & 1;
  const u = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 2 + bit();
    return v;
  };
  const ue = () => {
    let lz = 0;
    while (bit() === 0) lz++;
    return 2 ** lz - 1 + u(lz);
  };
  const se = () => {
    const k = ue();
    return k % 2 ? (k + 1) / 2 : -(k / 2);
  };
  const profile = u(8);
  u(16);
  ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(profile)) {
    const cf = ue();
    if (cf === 3) u(1);
    ue();
    ue();
    u(1);
    if (u(1)) {
      for (let i = 0; i < (cf === 3 ? 12 : 8); i++) {
        if (!u(1)) continue;
        let last = 8;
        let next = 8;
        for (let j = 0; j < (i < 6 ? 16 : 64); j++) {
          if (next) next = (last + se() + 256) % 256;
          last = next || last;
        }
      }
    }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue();
  else if (poc === 1) {
    u(1);
    se();
    se();
    for (let n = ue(); n > 0; n--) se();
  }
  ue();
  u(1);
  ue();
  ue();
  if (!u(1)) u(1);
  u(1);
  if (u(1)) {
    ue();
    ue();
    ue();
    ue();
  }
  if (!u(1)) return { error: "no VUI" };
  if (u(1) && u(8) === 255) u(32);
  if (u(1)) u(1);
  if (!u(1)) return { error: "no video_signal_type" };
  u(3);
  const fullRange = u(1);
  if (!u(1)) return { error: "no colour description" };
  return { primaries: u(8), transfer: u(8), matrix: u(8), fullRange };
}

try {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 960, height: 600 },
  });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  /** The rows every exported clip must pass. */
  async function checkClip(tag, r, { fps, dim }) {
    const expected = 4 * fps;
    check(
      r.clip !== null && r.clip > 0,
      `${tag} a clip downloaded (${String(r.clip)} bytes, ${r.secs} s)`,
    );
    check(
      r.frames.length === expected,
      `${tag} ${expected} frames encoded for the authored 4 s at ${fps} fps (got ${r.frames.length})`,
    );
    const clip = Buffer.from(r.clipB64, "base64");
    const stsz = clip.indexOf(Buffer.from("stsz"));
    const samples = stsz < 0 ? -1 : clip.readUInt32BE(stsz + 12);
    check(
      samples === expected,
      `${tag} the MP4 holds ${expected} samples (got ${samples})`,
    );
    const colour = clip.length > 0 ? spsColour(clip) : { error: "no clip" };
    check(
      colour.primaries === 1 &&
        colour.transfer === 1 &&
        colour.matrix === 1 &&
        colour.fullRange === 0,
      `${tag} SPS colour is BT.709 limited range (${JSON.stringify(colour)})`,
    );
    const pb = clip.length > 0 ? await decodeClip(clip) : { error: "no clip" };
    check(
      pb.error === undefined && pb.frames.every((f) => f.spread >= 8),
      `${tag} the clip decodes to a picture, not a flat colour (${JSON.stringify(pb)})`,
    );
    check(
      pb.error === undefined && Math.abs(pb.duration - 4) <= 1 / fps + 1e-3,
      `${tag} the decoded clip lasts the authored 4 s (${String(pb.duration)} s)`,
    );
    const starts = r.posts.filter((p) => p.type === "start");
    check(
      starts.length === 1,
      `${tag} one flame session start (got ${starts.length})`,
    );
    const sys = r.posts.filter((p) => p.type === "setSystem");
    // Per encoded frame: how many setSystem posts landed since the previous.
    const perFrame = r.frames.map(
      (n, i) =>
        r.posts
          .slice(i === 0 ? 0 : r.frames[i - 1], n)
          .filter((p) => p.type === "setSystem").length,
    );
    const firstBlock = perFrame.findIndex((n) => n > 0);
    const blockFrames = perFrame.slice(firstBlock);
    check(
      firstBlock > 0 && blockFrames.every((n) => n === 1),
      `${tag} exactly one setSystem per block frame (${blockFrames.length} block frames from frame ${firstBlock})`,
    );
    check(
      new Set(sys.map((p) => p.seed)).size === 1,
      `${tag} one reseed value across the block`,
    );
    const poses = sys.map((p) => p.pose);
    check(
      poses.every((p, i) => p !== null && (i === 0 || p !== poses[i - 1])),
      `${tag} the pose moves on every block frame`,
    );
    if (dim === "3D") {
      check(
        sys.every((p) => !p.fourD && p.projection),
        `${tag} every commit carries a 3D projection`,
      );
      const palettes = [...new Set(sys.map((p) => p.palette))];
      check(
        palettes[0] === "spectrum" &&
          palettes.includes("ramp") &&
          palettes.at(-1) === "sunset",
        `${tag} look passes spectrum -> ramp -> sunset (${palettes.join(" -> ")})`,
      );
    } else {
      check(
        sys.every((p) => p.fourD && !p.projection),
        `${tag} every commit carries the lifted 4D maps and a rotor`,
      );
      check(
        sys[0]?.maps === 5 && sys.at(-1)?.maps === 8,
        `${tag} the map count moves 5 -> 8 (${sys[0]?.maps} -> ${sys.at(-1)?.maps})`,
      );
    }
  }

  for (const c of [
    {
      name: "3D",
      first: "default",
      second: "sierpinski",
      secondPalette: "sunset",
    },
    {
      name: "4D",
      first: "pentatope",
      second: "sixteenCell",
      secondPalette: "sunset",
    },
  ]) {
    const r = await runCase(page, c);
    const tag = `${c.name}:`;
    check(
      r.converged,
      `${tag} both keyframes converged in Flame before capture`,
    );
    check(r.flagged, `${tag} both rows show as a motion block`);
    await checkClip(tag, r, { fps: 30, dim: c.name });
    if (c.name !== "3D") continue;

    // The rate rows: the SAME authored 3D timeline re-exported through the
    // Timeline section's own Clip rate, at 15 and at 60 fps. (A fresh
    // authoring would not do: each one saves the keyframes' camera wherever
    // the turntable had got to.) Clip timing is authored milliseconds, so
    // every rate encodes 4 s, and frame j at `fps` sits at the virtual time
    // of 30 fps frame j*30/fps whenever that is a whole frame: 1000/15 and
    // 1000/60 are exactly twice and half 1000/30 in binary, so those times
    // are the same doubles up to the export's own origin, and the block
    // clock must give the same pose there. Only the exports' real-time
    // origins differ; the tolerance covers rounding at that magnitude.
    const at30 = framePoses(r);
    for (const fps of [15, 60]) {
      const tag = `3D@${fps}fps:`;
      const rf = await exportClip(page, fps);
      await checkClip(tag, rf, { fps, dim: "3D" });
      let compared = 0;
      let worst = 0;
      framePoses(rf).forEach((pose, j) => {
        if ((j * 30) % fps !== 0) return;
        const other = at30[(j * 30) / fps];
        if (pose === null || other === undefined || other === null) return;
        compared++;
        for (let i = 0; i < pose.length; i++) {
          worst = Math.max(worst, Math.abs(pose[i] - other[i]));
        }
      });
      check(
        compared >= 30 && worst < 1e-6,
        `${tag} each block frame's pose matches the 30 fps export at the same time (${compared} frames, worst |diff| ${worst.toExponential(2)})`,
      );
    }
  }
  check(
    pageErrors.length === 0,
    `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`,
  );
} finally {
  await browser.close();
}

log(failed === 0 ? "PASS" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
