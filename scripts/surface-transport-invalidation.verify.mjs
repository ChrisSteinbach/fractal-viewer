#!/usr/bin/env node
/** Exact sphere transmission. Invalidate an active trace, leave during
 * another, then require a fresh session to reproduce the settled view. */
import assert from "node:assert/strict";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import {
  openApp,
  loadPreset,
  waitSettled,
  captureScene,
  differingFraction,
} from "./lib/sphere-inversion-gate.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((s) => s.slice(2).split("=")),
);
const url = (args.url ?? "https://localhost:4173").replace(/\/+$/, "");
const timeout = Number(args.timeout ?? 300000);
await guardFreshDist({ url });
const browser = await launchSurfaceBrowser(
  args.display ? "x11:" + args.display : "sw",
);
async function settled(page) {
  const { ok, state } = await waitSettled(page, timeout, "glass");
  assert(ok, JSON.stringify(state));
  assert.equal(state.mode, "glass");
  assert.equal(state.opticsBackend, "sphereInversion");
  assert.equal(state.engine, "compute");
  if (args.display) assert.equal(state.backend?.software, false);
  return state.session;
}
async function interrupt(page, action) {
  await page.waitForFunction(
    () => {
      const s = window.__surfaceState();
      return s.previewActive || s.settleActive;
    },
    undefined,
    { timeout },
  );
  await action();
}
try {
  for (const key of ["glassPearls", "glassPearls4"]) {
    const { page, context, errors } = await openApp(browser, {
      url,
      query: "surfacesamples=1",
      contextOptions: { viewport: { width: 720, height: 480 } },
    });
    await loadPreset(page, key);
    const session = await settled(page);
    const original = await captureScene(page);
    const sliceSteps = [-0.15, -0.3, 0.3];
    let sliceStep = 0;
    const move = () =>
      key.endsWith("4")
        ? page.locator("#fourDSliceSlider").evaluate((slider, value) => {
            slider.value = String(value);
            slider.dispatchEvent(new Event("input", { bubbles: true }));
            slider.dispatchEvent(new Event("change", { bubbles: true }));
          }, sliceSteps[sliceStep++])
        : page.mouse.wheel(0, -52);
    await page.mouse.move(240, 250);
    await move();
    await interrupt(page, move);
    assert.equal(await settled(page), session);
    const edited = await captureScene(page);
    assert(
      (await differingFraction(page, original, edited)) > 0.001,
      "view change repainted the image",
    );
    await move();
    await interrupt(page, () =>
      page.evaluate(() => document.getElementById("modePointsBtn").click()),
    );
    assert.equal(
      await page.evaluate(() => window.__surfaceState().mode),
      "points",
    );
    await page.click("#modeGlassBtn");
    assert.notEqual(await settled(page), session);
    const restored = await captureScene(page);
    assert(
      (await differingFraction(page, restored, edited)) > 0.001,
      "latest pose survived the interrupted trace",
    );
    await page.click("#modePointsBtn");
    await page.click("#modeGlassBtn");
    await settled(page);
    assert.equal(
      await differingFraction(page, restored, await captureScene(page), 0),
      0,
      "deterministic re-entry",
    );
    assert.deepEqual(errors, []);
    console.log(key, "passed");
    await context.close();
  }
} finally {
  await browser.close();
}
