#!/usr/bin/env node
/**
 * The shared controls in Glass, in the built app: each one changes the picture
 * where the panel offers it, and says why where it does not. Exact spheres and
 * the rounded skin, 3D and 4D.
 *
 *   npm run build && npm run preview &
 *   node scripts/glass-controls.verify.mjs --mode=x11::0 [--only=lamps,…]
 *
 * Each check opens its own page, so any one runs alone. Pictures go to
 * scripts/out/glass-controls/.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import {
  captureScene,
  compareFrames,
  loadPreset,
  openApp,
  openPanelSection,
  TOAST_RECORDER,
  waitDocument,
} from "./lib/sphere-inversion-gate.mjs";
import {
  launchSurfaceBrowser,
  pollSurfaceState,
} from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode", "timeout", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = String(args.get("mode") ?? "sw");
const timeout = Number(args.get("timeout") ?? 300_000);
const out = "scripts/out/glass-controls";

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser(mode);
const blank = await (await browser.newContext()).newPage();

/** A page of its own on one scene, and what the checks do with it. */
async function open(preset, { glass = true } = {}) {
  const { page, errors, context } = await openApp(browser, {
    url,
    query: "glassstate&surfacesamples=1",
    contextOptions: { viewport: { width: 640, height: 360 } },
    initScripts: [[TOAST_RECORDER]],
  });
  const menu = page.locator("#menuToggle");
  if ((await menu.getAttribute("aria-label")) === "Open controls")
    await menu.click();
  await loadPreset(page, preset);
  const app = {
    page,
    /** Wait for the finished picture of the scene as it is now. */
    async settle() {
      const end = Date.now() + timeout;
      let since = Date.now();
      // An edit is taken up on the next frame, so the picture before it is
      // still "finished" for a moment.
      while (Date.now() - since < 600) {
        assert(Date.now() < end, `${preset} never settled`);
        const rounded = await page.evaluate(() => window.__glassState());
        const settled = rounded.firstFrame
          ? rounded.settled
          : (await pollSurfaceState(page, "glass")).settled;
        if (!settled) since = Date.now();
        await page.waitForTimeout(50);
      }
    },
    async picture(name) {
      await app.settle();
      return captureScene(page, `${out}/${preset}-${name}.png`);
    },
    async mode(name) {
      await page.click(`#mode${name}Btn`);
      await page.waitForFunction(
        (id) =>
          document.getElementById(id).getAttribute("aria-pressed") === "true",
        `mode${name}Btn`,
      );
    },
    async close() {
      assert.deepEqual(errors, [], preset);
      await context.close();
    },
  };
  if (
    glass &&
    (await page.getAttribute("#modeGlassBtn", "aria-pressed")) !== "true"
  )
    await app.mode("Glass");
  return app;
}

const same = async (a, b) => {
  const { sizeMismatch, maxDiff } = await compareFrames(blank, a, b);
  return !sizeMismatch && maxDiff === 0;
};

const checks = {
  /** Glass bends light where other renderers shade a hit, so it has no use
   * for placed lights. Asking for both used to end the session, and with it
   * WebGPU for the rest of the visit. */
  async lamps() {
    for (const preset of ["glassPearls", "glassPearls4"]) {
      const app = await open(preset);
      const plain = await app.picture("plain-light");
      await app.mode("Points");
      await openPanelSection(app.page, "surfaceAuthoredLightingSection");
      await app.page.check("#surfaceRigEnabled");
      await waitDocument(app.page, (doc) => doc.surface?.lighting);
      await app.mode("Glass");
      const lamps = await app.picture("placed-lights");
      const { probe } = await pollSurfaceState(app.page, "glass");
      assert.equal(probe.engine, "compute", preset);
      assert.equal(probe.opticsBackend, "sphereInversion", preset);
      assert.deepEqual(await app.page.evaluate(() => window.__toasts), []);
      assert(await same(plain, lamps), `${preset} is the same glass`);
      await app.close();
    }
  },
};

const only = args.has("only") ? String(args.get("only")).split(",") : null;
for (const name of only ?? [])
  assert(name in checks, `--only takes ${Object.keys(checks).join(", ")}`);
let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  if (only && !only.includes(name)) continue;
  const start = Date.now();
  try {
    await check();
    console.log(`ok   ${name} ${((Date.now() - start) / 1000).toFixed(1)}s`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}: ${error.stack ?? error}`);
  }
}
await browser.close();
console.log(
  failed ? `${failed} check(s) failed` : "Glass controls gate passed",
);
process.exit(failed ? 1 : 0);
