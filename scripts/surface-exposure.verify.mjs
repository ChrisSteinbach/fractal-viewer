#!/usr/bin/env node
/** Built-app gate for the camera exposure of a lit Surface picture (record:
 * docs/cinematic-surface-lighting.md; module: src/fractal/surface-exposure.ts).
 *
 * On both engines, in 3D (the Menger cathedral) and 4D (a lit Pentatope
 * slice), it checks that:
 *   1. switching the exposure on and dragging its slider recolors the
 *      finished picture without tracing (the settle latch never drops);
 *   2. switching it off brings the classic picture back byte for byte;
 *   3. a link carrying an exposure reloads to the same picture;
 *   4. Save PNG matches the pane, whole and (on WebGPU) in bands. The pane's
 *      curve runs in the blit shader and the PNG's on the CPU, so this is
 *      also the agreement check of the curve's two halves;
 *   5. on WebGPU the exposure still moves without a trace after a Save PNG,
 *      whose picture stays on the pane. The WebGL arm frees its light there
 *      and traces again, which is checked to arrive;
 *   6. an exported clip of a classic and an exposed keyframe holds the two
 *      brightnesses the pane showed (3D, WebGPU);
 *   7. the exposure widens the engines' own difference, detail finer than a
 *      pixel, by no more than opening up dark tones explains.
 *
 *   npm run build && npm run preview &
 *   node scripts/surface-exposure.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=3d-compute|3d-webgl|4d-compute|4d-webgl|clip]
 *
 * 4D on the WebGL tracer runs on SwiftShader only: it has page-faulted a real
 * AMD driver (docs/surface-glsl-tracers.md). Frames land in
 * scripts/out/surface-exposure/ for eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { guardFreshDist, REPO_ROOT } from "./lib/dist-freshness.mjs";
import { decodeClip } from "./lib/clip-decode.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import {
  captureScene,
  CLIPBOARD_STUB,
  compareFrames,
  copyLink,
  openApp,
  openPanelSection,
  savePng,
  waitSettled,
} from "./lib/sphere-inversion-gate.mjs";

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
const settle = Number(args.get("timeout") ?? 300_000);
const only = args.get("only");
const out = "scripts/out/surface-exposure";
const viewport = { width: 320, height: 200 };
/** Two samples exercise the averaged light, which one sample never makes. */
const SAMPLES = "surfacesamples=2";
/** The WebGL arm times itself to size its empty-space grid, so on a loaded
 * machine two sessions can march through different grids, and their pictures
 * then differ in detail finer than a pixel: 48 cells against 32, 2.4 levels on
 * average. Pinned, a reload compares with the session it came from. */
const GRID = "surfacegridres=48";
/** Screen levels of 255 a saved PNG may sit from the pane: the two curves
 * round separately, and the pane's light is stored in half floats. */
const PNG_LEVELS = 2;
/** And a clip's mean brightness, after video compression. */
const CLIP_LEVELS = 3;

const log = (...line) => console.log("[surface-exposure.verify]", ...line);

/** The two documents, encoded by the app's own encoder. */
async function fixtures() {
  const result = await build({
    stdin: {
      contents: `import { pentatope } from "./src/fractal/presets.ts";
import { cloneSurfaceLighting, DEFAULT_SURFACE_LIGHTING } from "./src/fractal/surface-lighting.ts";
import { encodeScene, toSnapshot } from "./src/app/persist.ts";
import { initialState } from "./src/app/state.ts";
import { createSurfaceLightingStarter } from "./src/app/surface-lighting-starters.ts";
// The cathedral opens with an exposure; the checks start from the classic
// picture and switch one on.
const cathedral = createSurfaceLightingStarter("cathedral");
delete cathedral.surface.lighting!.exposure;
const four = initialState(true);
four.transforms = pentatope();
four.surface = { ...four.surface, lighting: cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING) };
export default {
  "3d": encodeScene(cathedral),
  "4d": encodeScene(toSnapshot(four)),
};`,
      resolveDir: REPO_ROOT,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
  });
  const code = Buffer.from(result.outputFiles[0].contents).toString("base64");
  return (await import(`data:text/javascript;base64,${code}`)).default;
}

/** Edit a panel control the way a user's change event does. */
function edit(page, id, value) {
  return page.locator(`#${id}`).evaluate((el, next) => {
    if (el.disabled) throw new Error(`${el.id} is disabled`);
    if (el.type === "checkbox") el.checked = next;
    else {
      el.value = String(next);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

/** Run `change` and count the frames in which the picture was not the
 * finished one: any trace drops the settle latch for at least one. */
async function framesUnsettled(page, change) {
  await page.evaluate(() => {
    window.__unsettled = 0;
    window.__watching = true;
    const tick = () => {
      if (!window.__surfaceState().settled) window.__unsettled++;
      if (window.__watching) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await change();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    window.__watching = false;
    return window.__unsettled;
  });
}

async function settled(app, where) {
  const result = await waitSettled(app.page, settle);
  assert(result.ok, `${where}: settled (${JSON.stringify(result.state)})`);
  return result.state;
}

/** Open a document in Surface. The viewport is phone-wide, where the panel is
 * a drawer over the pane: open, it moves no framing, and the shared capture
 * hides it. */
async function open(browser, link, engine, { extra = "", motion } = {}) {
  const query = [
    engine === "compute" ? "surfacecompute" : "surfacegl",
    SAMPLES,
    GRID,
  ]
    .concat(extra)
    .filter(Boolean)
    .join("&");
  const app = await openApp(browser, {
    url,
    query,
    hash: link.slice(link.indexOf("#")),
    contextOptions: {
      viewport,
      acceptDownloads: true,
      ...(motion ? { reducedMotion: "no-preference" } : {}),
    },
    initScripts: [[CLIPBOARD_STUB]],
  });
  const { page } = app;
  // What the web page draws over the canvas is not in a saved picture.
  await page.addStyleTag({
    content: "#vignette, #backdrop { display: none !important }",
  });
  const toggle = page.locator("#menuToggle");
  if ((await toggle.getAttribute("aria-label")) === "Open controls")
    await toggle.click();
  await page.waitForFunction(
    () => {
      const button = document.getElementById("modeSurfaceBtn");
      return (
        !button.disabled && button.getAttribute("aria-disabled") !== "true"
      );
    },
    undefined,
    { timeout: 60_000, polling: 200 },
  );
  if (motion) await edit(page, "autoMotionToggle", false);
  await page.click("#modeSurfaceBtn");
  const state = await settled(app, `${engine} opens`);
  assert.equal(state.engine, engine, "the asked engine draws");
  if (mode !== "sw") assert.equal(state.backend.software, false);
  return app;
}

async function runCase(browser, compare, name, link, engine) {
  const near = async (a, b, levels, what) => {
    const d = await compareFrames(compare, a, b);
    assert(!d.sizeMismatch, `${name}: ${what}: sizes differ`);
    assert(
      d.maxDiff <= levels,
      `${name}: ${what}: ${d.maxDiff} levels apart (mean ${d.meanDiff.toFixed(3)}, ${(100 * d.over8).toFixed(2)}% past 8)`,
    );
    return d;
  };
  const shot = (app, step) =>
    captureScene(app.page, `${out}/${name}-${step}.png`);

  const app = await open(browser, link, engine);
  const { page } = app;
  await openPanelSection(page, "surfaceAuthoredLightingSection");
  const classic = await shot(app, "classic");

  // 1. On, and dragged, without a trace.
  const traced = await framesUnsettled(page, async () => {
    await edit(page, "surfaceRigExposureEnabled", true);
    for (const stops of [-1, 0.5, 2])
      await edit(page, "surfaceRigExposure", stops);
  });
  assert.equal(traced, 0, `${name}: the exposure traced nothing`);
  const exposed = await shot(app, "exposed");
  const changed = await compareFrames(compare, classic, exposed);
  assert(changed.maxDiff > 8, `${name}: the exposure changes the picture`);

  // 3. The link reloads to it. A document rounds on encode, so the reload
  // is the picture its own PNG is compared with below.
  await page.waitForTimeout(700);
  const shared = await copyLink(page);
  // 2. Off again is the classic picture.
  assert.equal(
    await framesUnsettled(page, () =>
      edit(page, "surfaceRigExposureEnabled", false),
    ),
    0,
    `${name}: switching off traced nothing`,
  );
  await near(classic, await shot(app, "off"), 0, "off is the classic picture");
  // The count is not vacuous: a lamp does have to be traced again.
  assert(
    (await framesUnsettled(page, () =>
      edit(page, "surfaceRigKeyIntensity", 1),
    )) > 0,
    `${name}: a lamp edit traces`,
  );
  const errors = [...app.errors];
  await app.context.close();

  const reload = await open(browser, shared, engine);
  const pane = await shot(reload, "reload");
  await near(exposed, pane, PNG_LEVELS, "the link reloads the same picture");

  // 4. The saved picture is the pane's.
  const png = await savePng(reload.page, reload.consoleLines, 1, settle);
  writeFileSync(`${out}/${name}-saved.png`, png.bytes);
  const saved = await near(pane, png.bytes, PNG_LEVELS, "Save PNG is the pane");

  // 5. The exposure still moves afterwards.
  await openPanelSection(reload.page, "surfaceAuthoredLightingSection");
  const after = await framesUnsettled(reload.page, () =>
    edit(reload.page, "surfaceRigExposure", 1),
  );
  if (engine === "compute")
    assert.equal(after, 0, `${name}: no trace after Save PNG`);
  await settled(reload, `${name} after Save PNG`);
  const dimmer = await compareFrames(
    compare,
    pane,
    await shot(reload, "after-save"),
  );
  assert(dimmer.maxDiff > 8, `${name}: the slider works after Save PNG`);
  errors.push(...reload.errors);
  await reload.context.close();

  // 4b. In bands: a third of the picture's rays at a time.
  let banded = null;
  if (engine === "compute") {
    const cap = Math.ceil((viewport.width * viewport.height) / 3);
    const tiled = await open(browser, shared, engine, {
      extra: `surfacemaxrays=${cap}`,
    });
    const bands = await savePng(tiled.page, tiled.consoleLines, 1, settle);
    assert(bands.tileCount > 1, `${name}: the capture was banded`);
    banded = await near(png.bytes, bands.bytes, 0, "bands match the whole PNG");
    errors.push(...tiled.errors);
    await tiled.context.close();
  }
  assert.deepEqual(errors, [], `${name}: no page or shader errors`);
  log(
    `${name}: ok. Save PNG within ${saved.maxDiff} level(s) of the pane` +
      (banded ? `, bands identical` : ""),
  );
  return { classic, exposed };
}

/** Mean luma of a PNG, decoded in the comparison page. */
function meanLuma(compare, png) {
  return compare.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4)
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    return (4 * sum) / data.length;
  }, png.toString("base64"));
}

/** 6. A classic keyframe, then the same scene exposed, exported as a clip of
 * one second's hold, one second's change and another second's hold. */
async function runClip(browser, compare, link) {
  const app = await open(browser, link, "compute", { motion: true });
  const { page } = app;
  const addKeyframe = async (step) => {
    await page.evaluate(() =>
      document.getElementById("timelineAddBtn").click(),
    );
    await page.waitForTimeout(500);
    return meanLuma(
      compare,
      await captureScene(page, `${out}/clip-${step}.png`),
    );
  };
  const panes = [await addKeyframe("classic")];
  await edit(page, "surfaceRigExposureEnabled", true);
  await edit(page, "surfaceRigExposure", 2);
  await page.waitForTimeout(700);
  panes.push(await addKeyframe("exposed"));
  await page.evaluate(() => {
    for (const row of document.querySelectorAll(".timeline-step")) {
      for (const seconds of row.querySelectorAll("input[type='number']")) {
        if (seconds.disabled) continue;
        seconds.value = "1";
        seconds.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  });
  await edit(page, "timelineExportFpsSlider", 15);
  assert(
    !(await page.locator("#timelineExportBtn").isDisabled()),
    "clip: the export is available",
  );
  const download = page.waitForEvent("download", { timeout: settle });
  await page.evaluate(() =>
    document.getElementById("timelineExportBtn").click(),
  );
  const clip = readFileSync(await (await download).path());
  writeFileSync(`${out}/clip.mp4`, clip);
  const { frames, error } = await decodeClip(browser, clip, [0.5, 2.5]);
  assert(!error, `clip: decodes (${error})`);
  const shown = frames.map((frame) => frame.mean);
  for (const [i, pane] of panes.entries())
    assert(
      Math.abs(shown[i] - pane) <= CLIP_LEVELS,
      `clip: keyframe ${i + 1} is ${shown[i]} bright, the pane ${pane.toFixed(1)}`,
    );
  assert.deepEqual(app.errors, [], "clip: no page or shader errors");
  await app.context.close();
  log(
    `clip: ok. Mean brightness ${shown.join(" then ")}, on the pane ` +
      panes.map((pane) => pane.toFixed(1)).join(" then "),
  );
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const links = await fixtures();
const browser = await launchSurfaceBrowser(mode);
try {
  const blank = await browser.newContext();
  const compare = await blank.newPage();
  for (const dimension of ["3d", "4d"]) {
    const pictures = {};
    for (const engine of ["compute", "webgl"]) {
      const name = `${dimension}-${engine}`;
      if (only && only !== name) continue;
      if (dimension === "4d" && engine === "webgl" && mode !== "sw") {
        log(`${name}: skipped on a real driver`);
        continue;
      }
      pictures[engine] = await runCase(
        browser,
        compare,
        name,
        `#${links[dimension]}`,
        engine,
      );
    }
    if (pictures.compute && pictures.webgl) {
      const apart = async (step) =>
        (
          await compareFrames(
            compare,
            pictures.compute[step],
            pictures.webgl[step],
          )
        ).meanDiff;
      const [classic, exposed] = [
        await apart("classic"),
        await apart("exposed"),
      ];
      const both = `${classic.toFixed(2)} levels apart classic, ${exposed.toFixed(2)} exposed`;
      assert(
        exposed <= 2 * classic + 0.5,
        `${dimension}: the engines are ${both}`,
      );
      log(`${dimension}: the engines are ${both}`);
    }
  }
  if (!only || only === "clip")
    await runClip(browser, compare, `#${links["3d"]}`);
  log("PASS");
} finally {
  await browser.close();
}
