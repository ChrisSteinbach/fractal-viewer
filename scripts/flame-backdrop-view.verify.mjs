#!/usr/bin/env node
/** Built-app gate: the Points "Flame background" stays lined up with the
 * cloud (record: docs/modules/app-runtime.md's `flame-backdrop-generator`).
 *
 * In 3D and native 4D it turns and zooms the view by hand (and turns the
 * fourth axis in 4D), toggles the panel, and saves 1x and 2x PNGs, one of
 * them straight after a drag. After each it checks, from `?backdropstate`,
 * that the delivered background was drawn from the live view and that the
 * part of it on the canvas is the part the live projection looks at. The PNG
 * is read at the moment the app encodes it, when the projection must be the
 * centered one with the panel lifted.
 *
 *   npm run build && npm run preview &
 *   node scripts/flame-backdrop-view.verify.mjs [--mode=sw|x11::0] [--url=...]
 *
 * Frames and PNGs land in scripts/out/flame-backdrop-view/ for eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import { loadPreset, openApp } from "./lib/sphere-inversion-gate.mjs";

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...pieces] = arg.replace(/^--/, "").split("=");
    return [key, pieces.length ? pieces.join("=") : true];
  }),
);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const timeout = Number(args.get("timeout") ?? 60_000);
const viewport = { width: 1000, height: 600 };
/** The panel's fixed desktop width (CSS px). */
const PANEL = 300;
const out = "scripts/out/flame-backdrop-view";

const log = (...line) => console.log("[flame-backdrop-view.verify]", ...line);

/** Record the backdrop's state at the instant each PNG is encoded. */
const ENCODE_RECORDER = () => {
  window.__encodes = [];
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (...rest) {
    window.__encodes.push({
      width: this.width,
      height: this.height,
      ...window.__backdropState(),
    });
    return toBlob.apply(this, rest);
  };
};

const read = (page) => page.evaluate(() => window.__backdropState());

function assertAligned(state, where) {
  assert(state.shown, `${where}: a flame background is shown`);
  assert(state.view, `${where}: the background has a live view`);
  assert.deepEqual(
    state.delivered,
    state.view,
    `${where}: drawn from the live view`,
  );
  assert.deepEqual(state.placed, state.live, `${where}: placed for the live`);
}

/** Wait for the background to catch up with the view, then check it. */
async function settle(page, where) {
  await page
    .waitForFunction(
      () => {
        const s = window.__backdropState();
        const key = JSON.stringify([s.view, s.live]);
        const held = window.__held === key;
        window.__held = key;
        return (
          held &&
          s.shown &&
          !s.busy &&
          JSON.stringify(s.view) === JSON.stringify(s.delivered)
        );
      },
      null,
      { timeout, polling: 200 },
    )
    .catch(() => undefined); // the assertion below names what is wrong
  const state = await read(page);
  assertAligned(state, where);
  return state;
}

async function drag(page, dx, dy, shift = false) {
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.move(350, 300);
  await page.mouse.down();
  await page.mouse.move(350 + dx, 300 + dy, { steps: 8 });
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
}

async function togglePanel(page) {
  await page.click("#menuToggle");
}

/** Save a PNG and check the background it was encoded with. */
async function save(page, scale, file, where) {
  await page.evaluate((value) => {
    window.__encodes.length = 0;
    const select = document.getElementById("exportScale");
    select.value = String(value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }, scale);
  const download = page.waitForEvent("download", { timeout });
  await page.evaluate(() => document.getElementById("savePngBtn").click());
  await (await download).saveAs(`${out}/${file}.png`);
  const encodes = await page.evaluate(() => window.__encodes);
  assert.equal(encodes.length, 1, `${where}: one PNG`);
  const [png] = encodes;
  assert.equal(png.width, viewport.width * scale, `${where}: size`);
  assertAligned(png, where);
  assert.deepEqual(png.live, { left: 0, width: 1 }, `${where}: centered`);
}

async function runDimension(browser, preset, fourD) {
  const label = fourD ? "4d" : "3d";
  const { page, context, errors } = await openApp(browser, {
    url,
    query: "backdropstate",
    contextOptions: { viewport, acceptDownloads: true },
    initScripts: [[ENCODE_RECORDER]],
  });
  const button = page.locator("#menuToggle");
  if ((await button.getAttribute("aria-label")) === "Open controls") {
    await button.click();
  }
  await loadPreset(page, preset);
  await page.evaluate(() => {
    const select = document.getElementById("background");
    select.value = "flame";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  let last = await settle(page, `${label} start`);
  assert.equal(last.fourD, fourD, `${label}: dimension`);
  const shift = PANEL / 2 / viewport.width;
  assert(
    Math.abs(last.live.left - shift) < 1e-6,
    `${label}: the open panel slides the background (${last.live.left})`,
  );

  /** A hand move: the view really changes, and the background follows. */
  const moved = async (what, act) => {
    await act();
    const next = await settle(page, `${label} ${what}`);
    assert.notDeepEqual(next.view, last.view, `${label} ${what}: view moved`);
    last = next;
  };
  await moved("turn", () => drag(page, 120, 40));
  await moved("zoom", async () => {
    await page.mouse.move(350, 300);
    await page.mouse.wheel(0, -300);
  });
  if (fourD) await moved("4D turn", () => drag(page, 90, 30, true));
  await page.screenshot({ path: `${out}/${label}-panel-open.png` });

  // Straight after a drag, before the background has caught up.
  await drag(page, -60, 20);
  await save(page, 1, `${label}-png-panel-open`, `${label} PNG, panel open`);
  await save(page, 2, `${label}-png-2x`, `${label} 2x PNG, panel open`);
  const open = await settle(page, `${label} after the PNGs`);
  assert.equal(open.live.left, last.live.left, `${label}: panel shift back`);

  await togglePanel(page);
  await page.waitForFunction(
    () => window.__backdropState().live.left === 0,
    null,
    { timeout },
  );
  const closed = await settle(page, `${label} panel closed`);
  assert.deepEqual(closed.view, open.view, `${label}: the panel is no move`);
  await page.screenshot({ path: `${out}/${label}-panel-closed.png` });
  await save(page, 1, `${label}-png-panel-closed`, `${label} PNG, closed`);

  assert.deepEqual(errors, [], `${label}: errors`);
  await context.close();
  log(`${label}: turned, zoomed, panel toggled and saved`);
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser(mode);
try {
  // Separate contexts, and nothing here is timed: run them together.
  await Promise.all([
    runDimension(browser, "menger", false),
    runDimension(browser, "hyperMenger", true),
  ]);
  log("passed");
} finally {
  await browser.close();
}
