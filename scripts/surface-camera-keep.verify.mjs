#!/usr/bin/env node
/**
 * Browser verification that a forward (escape-time) Surface session keeps the
 * camera the user composed.
 *
 * WHY THIS IS A SCRIPT. The session decides when it fits the camera to the
 * bailout ball (`SurfaceSession.fitOwed`, which has unit tests), and main.ts
 * when that is owed, glue no unit test reaches. It used to
 * run on EVERY Surface entry, so: a zoom vanished on the next Points round
 * trip, a timeline keyframe's saved pose lost to the fit on every playback,
 * and a system the author had scaled looked unscaled again. Three scenarios,
 * each of which fails on that build (every Surface entry landed at the fitted
 * radius, MAX_RADIUS for the Classic Mandelbox):
 *
 *   1. A fresh preset load still FITS (the debt's other half: the camera
 *      starts on escape-reset debris inside the solid and must leave it).
 *   2. Zoom, Points, Surface: the zoomed radius survives the round trip.
 *   3. Two keyframes at two radii; playback lands each keyframe's own pose
 *      through the Surface entries its mode hints trigger.
 *
 * The camera is read from the persisted document (the `#v1=` hash), which a
 * `pagehide` flush rewrites from the live orbit — the app publishes no
 * camera probe, and this reads only what a user's saved link would carry.
 * SwiftShader is enough: nothing here depends on the trace, only on where
 * the camera sits when a session enters.
 *
 * Usage: node scripts/surface-camera-keep.verify.mjs [url]
 * (url defaults to https://localhost:5173 — start `npm run dev` first.)
 */
import process from "node:process";
import { chromium } from "./lib/browser.mjs";

const BASE = (process.argv[2] ?? "https://localhost:5173").replace(/\/+$/, "");
const PRESET = "mandelboxClassic";

const failures = [];
function check(ok, label) {
  console.error(`[surface-camera-keep] ${ok ? "ok " : "FAIL"} ${label}`);
  if (!ok) failures.push(label);
}

async function main() {
  const env = { ...process.env };
  delete env.DISPLAY; // offscreen SwiftShader, not X11 GLX (see webgl-smoke.mjs)
  const browser = await chromium.launch({
    executablePath: chromium.executablePath(),
    headless: false,
    env,
    args: [
      "--headless=new",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--no-sandbox",
    ],
  });
  try {
    const page = await browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 800, height: 600 },
    });
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.goto(`${BASE}/?surfacestate`);
    await page.waitForSelector("#presetSelect");

    // The page-side helpers: the live camera as the persisted document
    // carries it, and the wheel zoom the canvas listens to.
    await page.evaluate(() => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      window.__camKeep = {
        sleep,
        async radius() {
          window.dispatchEvent(new Event("pagehide"));
          document.dispatchEvent(new Event("visibilitychange"));
          await sleep(300);
          const raw = location.hash
            .replace(/^#v1=/, "")
            .replace(/-/g, "+")
            .replace(/_/g, "/");
          const j = JSON.parse(
            atob(raw + "=".repeat((4 - (raw.length % 4)) % 4)),
          );
          return j.camera.radius;
        },
        async zoomIn(steps) {
          const c = document.querySelector("canvas");
          for (let i = 0; i < steps; i++) {
            c.dispatchEvent(
              new WheelEvent("wheel", {
                deltaY: -200,
                bubbles: true,
                cancelable: true,
              }),
            );
            await sleep(60);
          }
          await sleep(400);
        },
        mode: () => window.__surfaceState().mode,
      };
    });
    const radius = () => page.evaluate(() => window.__camKeep.radius());
    const mode = () => page.evaluate(() => window.__camKeep.mode());
    const sleep = (ms) => page.evaluate((t) => window.__camKeep.sleep(t), ms);
    const click = (sel) =>
      page.evaluate((s) => document.querySelector(s).click(), sel);

    // 1. A fresh load fits.
    await page.selectOption("#presetSelect", PRESET);
    await sleep(5000);
    const fitted = await radius();
    check(
      (await mode()) === "surface",
      `${PRESET} enters Surface from the menu`,
    );
    check(fitted > 5, `a fresh load fits the bailout ball (radius ${fitted})`);

    // 2. A zoom survives a Points round trip.
    await page.evaluate(() => window.__camKeep.zoomIn(5));
    const zoomed = await radius();
    check(zoomed < fitted - 1, `the wheel zoomed in (${fitted} -> ${zoomed})`);
    await click("#modePointsBtn");
    await sleep(1500);
    await click("#modeSurfaceBtn");
    await sleep(4000);
    check((await mode()) === "surface", "Surface re-entered");
    const afterTrip = await radius();
    check(
      Math.abs(afterTrip - zoomed) < 1e-3,
      `the zoom survives Points -> Surface (${zoomed} -> ${afterTrip})`,
    );

    // 3. Keyframes keep their poses through playback.
    await click("#timelineAddBtn");
    await sleep(4000);
    const keyA = await radius();
    await page.evaluate(() => window.__camKeep.zoomIn(6));
    const keyB = await radius();
    await click("#timelineAddBtn");
    await sleep(4000);
    check(keyB < keyA - 1, `two distinct keyframe poses (${keyA}, ${keyB})`);
    await click("#modePointsBtn");
    await sleep(1000);
    await click("#timelinePlayBtn");
    let landedA = false;
    let landedB = false;
    for (let i = 0; i < 20 && !(landedA && landedB); i++) {
      await sleep(1000);
      const r = await radius();
      const m = await mode();
      if (m === "surface" && Math.abs(r - keyA) < 1e-2) landedA = true;
      if (landedA && m === "surface" && Math.abs(r - keyB) < 1e-2)
        landedB = true;
    }
    check(
      landedA,
      `playback lands keyframe 1's pose in Surface (radius ${keyA})`,
    );
    check(
      landedB,
      `playback lands keyframe 2's pose in Surface (radius ${keyB})`,
    );
    check(pageErrors.length === 0, `no page errors (${pageErrors.join("; ")})`);
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(`[surface-camera-keep] ${failures.length} check(s) FAILED`);
    process.exit(1);
  }
  console.error("[surface-camera-keep] all checks passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
