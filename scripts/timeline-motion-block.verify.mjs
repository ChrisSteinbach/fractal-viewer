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
 *   - the clip is the AUTHORED length: 4 s x 30 fps = 120 encoded frames;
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
 *   - no page errors.
 *
 * NON-VACUITY, measured while building the feature: with the inside-leg
 * eligibility check still requiring the session's first-frame flag (which
 * every block commit clears), live playback posted a SECOND `start` and the
 * palette snapped straight to the target — exactly what the one-start and
 * blended-ramp rows fail on.
 *
 * MEASURED at introduction (SwiftShader, CPU flame backend, 1M-iteration
 * floor): 3D 120 frames in 23 s, 89 block frames at ~230 ms each; 4D 120
 * frames in 28 s, 89 block frames.
 *
 *   node scripts/timeline-motion-block.verify.mjs [url]     # default :4173
 *
 * Serve a production build first (`npm run build && npm run preview`); the
 * dev server works too. Exit 0 = every assertion held. Exit 1 = a failure.
 */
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

/** Build a flagged two-keyframe block through the panel and export it. */
async function runCase(page, { first, second, secondPalette }) {
  await page.goto(`${url}/`);
  await page.evaluate(() => localStorage.removeItem("fractal-viewer:timeline"));
  await page.reload();
  await page.waitForFunction(() => document.getElementById("timelineAddBtn"));
  return page.evaluate(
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

      window.__frames = [];
      window.__posts = [];
      window.__clip = null;
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (...a) {
        window.__frames.push(window.__posts.length);
        return encode.apply(this, a);
      };
      const create = URL.createObjectURL;
      URL.createObjectURL = function (b) {
        if (b instanceof Blob && /video/.test(b.type)) window.__clip = b.size;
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
      const t0 = performance.now();
      document.getElementById("timelineExportBtn").click();
      while (window.__clip === null && performance.now() - t0 < 900000) {
        await wait(1000);
      }
      return {
        converged: c1 && c2,
        flagged,
        secs: Math.round((performance.now() - t0) / 1000),
        clip: window.__clip,
        frames: window.__frames,
        posts: window.__posts,
      };
    },
    { first, second, secondPalette },
  );
}

try {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 960, height: 600 },
  });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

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
    check(
      r.clip !== null && r.clip > 0,
      `${tag} a clip downloaded (${String(r.clip)} bytes, ${r.secs} s)`,
    );
    check(
      r.frames.length === 120,
      `${tag} 120 frames encoded for the authored 4 s (got ${r.frames.length})`,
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
    if (c.name === "3D") {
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
  check(
    pageErrors.length === 0,
    `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ")}` : ""}`,
  );
} finally {
  await browser.close();
}

log(failed === 0 ? "PASS" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
