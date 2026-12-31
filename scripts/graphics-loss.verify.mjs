#!/usr/bin/env node
/** Built-app gate: the picture outlives the browser's graphics process.
 *
 * When that process dies, by a driver fault or because the browser gives up on
 * it, the page gets its WebGL context back a second later. Its 2D canvases come
 * back empty, and with them every texture made from one (record:
 * docs/modules/app-runtime.md, `scene.ts`). Each case below ends the test
 * browser's own graphics process and compares the picture before it with the
 * one after: the backdrop, a flame background, both point sprites, the label of
 * a placed lamp, a finished flame and finished glass, in 3D and 4D.
 *
 *   npm run build && npm run preview &
 *   node scripts/graphics-loss.verify.mjs [--mode=sw|x11::0] [--url=...]
 *
 * Glass needs the real driver, and only SwiftShader is slow enough to be ended
 * while it starts Surface. Frames land in scripts/out/graphics-loss/ for
 * eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "./lib/browser.mjs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { click, modeNow, set } from "./lib/page-controls.mjs";
import {
  captureScene,
  differingFraction,
  imageContent,
  loadPreset,
  openApp,
} from "./lib/sphere-inversion-gate.mjs";
import { surfaceLaunchOptions } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const out = "scripts/out/graphics-loss";
const log = (line) => console.log(`[graphics-loss] ${line}`);

const style = (value) => (page) => set(page, "#renderStyle", value);

async function flameBackground(page) {
  await set(page, "#background", "flame");
  await page.waitForFunction(
    () => window.__backdropState?.().placed,
    undefined,
    { timeout: 60_000 },
  );
}

async function finishedFlame(page) {
  await set(page, "#flameIterationsSlider", 0);
  await click(page, "modeFlameBtn");
  await page.waitForFunction(
    () => /\(100%\)/.test(document.getElementById("panel").innerText),
    undefined,
    // Three pages at once, on what may be four processors without a card.
    { timeout: 300_000 },
  );
}

async function finishedGlass(page) {
  await click(page, "modeGlassBtn");
  await settledGlass(page);
}

const settledGlass = (page) =>
  page.waitForFunction(() => window.__glassState().settled, undefined, {
    timeout: 90_000,
  });

/** Surface draws one pixel to prove its new program. On SwiftShader that takes
 * about four seconds, time enough to end the process meanwhile. */
async function startSurface(page) {
  await click(page, "modeSurfaceBtn");
  await page.waitForTimeout(1_500);
}

/** Built again at once, the program would end the process a second time. */
async function surfaceGaveUp(page) {
  await page.waitForFunction(
    () => !document.getElementById("renderError").matches(".hidden"),
    undefined,
    { timeout: 15_000 },
  );
  assert.match(
    await page.locator("#renderError").innerText(),
    /WebGL context lost/,
  );
}

/** A confirmed picture dismisses the notice that survived the Points fallback. */
async function recoverThroughFlame(page) {
  assert(await page.locator("#renderError").isVisible());
  await finishedFlame(page);
  assert.equal(await modeNow(page), "flame");
  assert(!(await page.locator("#renderError").isVisible()));
}

const showLighting = (page) =>
  page.evaluate(() => {
    let section = document.getElementById("surfaceAuthoredLightingSection");
    for (; section; section = section.parentElement?.closest("details"))
      section.open = true;
  });

/** `prepare` leads to the picture, `last` to what is under way when the process
 * ends, and `isBack` waits for what takes longer than the 3D view to return. */
const CASES = [
  { name: "backdrop-3d", preset: "starter:christmas-tree" },
  { name: "backdrop-4d", preset: "starter:snow-crystal" },
  { name: "glow-points", preset: "menger", prepare: style("glow") },
  { name: "disc-points", preset: "menger", prepare: style("aerial") },
  { name: "flame-background-3d", preset: "menger", prepare: flameBackground },
  {
    name: "flame-background-4d",
    preset: "pentatope",
    prepare: flameBackground,
  },
  {
    name: "lamp-label",
    preset: "starter:christmas-tree",
    prepare: showLighting,
  },
  { name: "finished-flame-3d", preset: "menger", prepare: finishedFlame },
  { name: "finished-flame-4d", preset: "pentatope", prepare: finishedFlame },
  ...(mode === "sw"
    ? [
        {
          name: "surface-start-3d",
          preset: "starter:mandelbox-citadel",
          last: startSurface,
          isBack: surfaceGaveUp,
          recover: recoverThroughFlame,
        },
        {
          name: "surface-start-4d",
          preset: "pentatope",
          last: startSurface,
          isBack: surfaceGaveUp,
          recover: recoverThroughFlame,
        },
      ]
    : [
        {
          name: "finished-glass-3d",
          preset: "menger",
          prepare: finishedGlass,
          isBack: settledGlass,
        },
        {
          name: "finished-glass-4d",
          preset: "pentatope",
          prepare: finishedGlass,
          isBack: settledGlass,
        },
      ]),
];

/** Every case has a browser of its own, never the one `npm run verify` shares:
 * Chrome refuses a page WebGL after repeated losses. */
async function outlives({ name, preset, prepare, last, isBack, recover }) {
  const browser = await chromium.launch({
    executablePath: chromium.executablePath(),
    headless: false,
    ...surfaceLaunchOptions(mode),
  });
  try {
    // Surface without WebGPU, so that the ready-made scenes stay in Points.
    const { page } = await openApp(browser, {
      url,
      query: "surfacegl&backdropstate&glassstate",
    });
    await loadPreset(page, preset);
    await page.waitForTimeout(2_500);
    assert.equal(await modeNow(page), "points", "it opens in Points");
    await prepare?.(page);
    await page.waitForTimeout(1_500);
    const renderer = await modeNow(page);
    const before = await captureScene(page, `${out}/${name}-before.png`);
    const { distinctColors } = await imageContent(page, before);
    assert(distinctColors > 50, `only ${distinctColors} colors`);

    const returned = page.evaluate(
      () =>
        new Promise((resolve) =>
          document
            .querySelector("#container canvas")
            .addEventListener("webglcontextrestored", () => resolve(true)),
        ),
    );
    const session = await browser.newBrowserCDPSession();
    await last?.(page);
    await session.send("Browser.crashGpuProcess").catch(() => {});
    await returned;
    await isBack?.(page);
    await page.waitForTimeout(2_500);
    assert.equal(await modeNow(page), renderer, "it stays in its renderer");
    const after = await captureScene(page, `${out}/${name}-after.png`);
    const changed = await differingFraction(page, before, after);
    assert(changed < 0.002, `${(100 * changed).toFixed(1)} % changed`);
    await recover?.(page);
    log(
      `${name}: ok, ${distinctColors} colors, ` +
        `${(100 * changed).toFixed(2)} % changed`,
    );
  } finally {
    await browser.close();
  }
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
let failures = 0;
const waiting = [...CASES];
async function lane() {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    await outlives(next).catch((error) => {
      failures++;
      log(`FAIL ${next.name}: ${error.message}`);
    });
  }
}
await Promise.all([lane(), lane(), lane()]);
log(failures === 0 ? "PASS" : `${failures} of ${CASES.length} cases FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
