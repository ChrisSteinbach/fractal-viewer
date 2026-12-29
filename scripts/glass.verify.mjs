#!/usr/bin/env node
/** Glass in the built app: the refusal without WebGPU, all three looks, every
 * control of its own, Undo and Redo, Sealed's 4D turn, slice, close-up and zoom
 * limit, a link's reload, a timeline keyframe, and PNGs that agree at 1× and 2×.
 * `--hd` makes the 2× PNG 1920 × 1080 and `--all` walks the whole preset menu. It
 * prints moving and settled times, which count on `--mode=x11::0` only. Record:
 * docs/rounded-glass.md. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { guardFreshDist, REPO_ROOT } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import {
  captureScene,
  CLIPBOARD_STUB,
  compareFrames,
  copyLink,
  decodeDocumentHash,
  differingFraction,
  imageContent,
  loadPreset,
  openApp,
  openPanelSection,
  savePng,
  toastText,
  waitDocument,
  waitSettled,
} from "./lib/sphere-inversion-gate.mjs";

const args = gateArgs([
  "url",
  "mode",
  "timeout",
  "hd",
  "looks",
  "presets",
  "all",
]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const timeout = Number(args.get("timeout") ?? 300_000);
const viewport = args.has("hd")
  ? { width: 960, height: 540 }
  : { width: 480, height: 320 };
const options = {
  url,
  query: "glassstate&surfacesamples=1",
  contextOptions: { viewport },
  initScripts: [[CLIPBOARD_STUB]],
};
const out = "scripts/out/glass";
const read = (page) => page.evaluate(() => window.__glassState());

/** Use solid colors to spot pixels from an earlier raster at every edge. */
async function verifyPresentation(context) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: REPO_ROOT,
      contents: `
        import { FractalScene } from "./src/app/scene.ts";
        window.checkGlassPresentation = () => {
          const scene = new FractalScene(document.body);
          const gl = scene.canvas.getContext("webgl2");
          const positions = [[0.1, 0.1], [0.1, 0.9], [0.9, 0.1], [0.9, 0.9], [0.5, 0.5]];
          const full = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
          const moving = { width: Math.floor(full.width / 2), height: Math.floor(full.height / 2) };
          const colors = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]];
          return [full, moving, full].map(({ width, height }, index) => {
            const pixels = new Uint8ClampedArray(width * height * 4);
            const color = colors[index];
            for (let i = 0; i < pixels.length; i += 4) pixels.set(color, i);
            scene.setFlameImage(pixels, width, height);
            scene.renderGlass();
            const readback = new Uint8Array(4);
            const actual = positions.map(([x, y]) => {
              gl.readPixels(Math.floor(x * full.width), Math.floor(y * full.height),
                1, 1, gl.RGBA, gl.UNSIGNED_BYTE, readback);
              return Array.from(readback);
            });
            return { color, actual };
          });
        };
      `,
    },
    bundle: true,
    write: false,
  });
  const page = await context.newPage();
  try {
    await page.addScriptTag({ content: outputFiles[0].text });
    const frames = await page.evaluate(() => window.checkGlassPresentation());
    for (const [index, frame] of frames.entries()) {
      for (const pixel of frame.actual) {
        assert.deepEqual(
          pixel,
          frame.color,
          `Glass frame ${index + 1} fills the view`,
        );
      }
    }
  } finally {
    await page.close();
  }
}

async function panel(page, open = true) {
  const button = page.locator("#menuToggle");
  if (
    (await button.getAttribute("aria-label")) ===
    (open ? "Open controls" : "Close controls")
  ) {
    await button.click();
  }
  if (!open) await page.locator("#panel").waitFor({ state: "hidden" });
}

async function settle(page, after = -1) {
  await page.waitForFunction(
    (rev) => {
      const glass = window.__glassState();
      return glass.mode === "glass" && glass.settled && glass.revision > rev;
    },
    after,
    { timeout },
  );
  const glass = await read(page);
  assert.equal(glass.timing.samples, 64);
  if (mode !== "sw") assert.equal(glass.software, false, glass.adapter);
  return glass;
}

async function enter(page) {
  await page.click("#modeGlassBtn");
  return settle(page);
}

async function sealedZoom(page, preset) {
  await loadPreset(page, preset);
  let opening = await enter(page);
  await openPanelSection(page, "glassSection");
  if ((await page.inputValue("#glassLook")) !== "sealed") {
    await page.selectOption("#glassLook", "sealed");
    opening = await settle(page, opening.revision);
  }
  await openPanelSection(page, "viewControls");
  await page.check("#continuousZoomToggle");
  await panel(page, false);
  await page.mouse.move(viewport.width * 0.5, viewport.height * 0.5);
  async function zoomTo(minimum) {
    for (let i = 0; i < 80; i++) {
      const { zoom } = await read(page);
      if (zoom >= minimum) return;
      await page.mouse.wheel(0, -100);
      await page.waitForFunction(
        (previous) => window.__glassState().zoom > previous,
        zoom,
        { timeout: 5000 },
      );
    }
    assert.fail(`Sealed could not zoom to ${minimum}× on ${preset}`);
  }
  await zoomTo(7.2);
  const close = await settle(page, opening.revision);
  assert(close.zoom <= 8.01, `${preset} zoom ${close.zoom}`);
  assert.equal(close.timing.focusedCore, true);
  await captureScene(page, `${out}/${preset}-sealed-close.png`);
  await zoomTo(8.15);
  await panel(page);
  await openPanelSection(page, "glassSection");
  await page.locator("#glassZoomNote").waitFor({ state: "visible" });
  console.log("Sealed close-up", {
    preset,
    zoom: close.zoom,
    timing: close.timing,
  });
  await page.click("#modePointsBtn");
}

async function slide(page, id, value) {
  await page.locator("#" + id).evaluate((el, n) => {
    el.value = String(n);
    for (const type of ["input", "change"])
      el.dispatchEvent(new Event(type, { bubbles: true }));
  }, value);
}

async function editColoredGlass(page) {
  await page.selectOption("#glassLook", "colored");
  await slide(page, "glassThicknessSlider", 11);
  await slide(page, "glassSmoothnessSlider", 31);
  await slide(page, "glassColorStrengthSlider", 61);
  await page.selectOption("#glassSurroundings", "scene");
}

async function turn(page, fourthAxis) {
  const before = await read(page);
  const x = viewport.width * 0.45;
  const y = viewport.height * 0.77;
  await page.mouse.move(x, y);
  if (fourthAxis) await page.keyboard.down("Shift");
  await page.mouse.down();
  const previews = [];
  try {
    for (let i = 1; i <= 16; ++i) {
      await page.mouse.move(
        x + (i * viewport.width) / 130,
        y - (i * viewport.height) / 220,
      );
      await page.waitForTimeout(24);
      const frame = await read(page);
      if (
        frame.timing?.samples === 1 &&
        frame.previewCount > before.previewCount &&
        frame.previewCount !== previews.at(-1)?.previewCount
      ) {
        previews.push({ previewCount: frame.previewCount, ...frame.timing });
      }
    }
  } finally {
    await page.mouse.up();
    if (fourthAxis) await page.keyboard.up("Shift");
  }
  const after = await settle(page, before.revision);
  assert(
    after.previewCount > before.previewCount,
    "a moving view produced a one-sample preview",
  );
  if (fourthAxis) assert.notDeepEqual(after.pose.rotor, before.pose.rotor);
  else assert.notDeepEqual(after.camera.eye, before.camera.eye);
  console.log(fourthAxis ? "4D turn" : "Camera orbit", {
    previews,
    settled: after.timing,
  });
  return after;
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser(mode);
try {
  const blocked = await openApp(browser, {
    ...options,
    initScripts: [
      [() => Object.defineProperty(navigator, "gpu", { value: undefined })],
    ],
  });
  await panel(blocked.page);
  assert(await blocked.page.isDisabled("#modeGlassBtn"));
  assert.match(
    await blocked.page.getAttribute("#modeGlassBtn", "title"),
    /WebGPU/,
  );
  await blocked.page.locator("#modeGlassBtn").evaluate((el) => el.click());
  assert.match(await toastText(blocked.page), /WebGPU/);
  await blocked.context.close();

  const { page, context, errors, consoleLines } = await openApp(
    browser,
    options,
  );
  await verifyPresentation(context);
  const decoder = await context.newPage();
  await page.bringToFront();
  await panel(page);
  await loadPreset(page, "menger");
  const clear = await enter(page);
  assert.equal(clear.dimension, 3);
  assert.equal(
    (await page.evaluate(() => window.location.hash)).startsWith("#v1="),
    true,
  );
  assert.equal(
    decodeDocumentHash(await page.evaluate(() => window.location.hash)).glass,
    undefined,
  );
  const clearPng = await captureScene(page, `${out}/menger-clear.png`);

  await openPanelSection(page, "glassSection");
  assert(await page.isHidden("#glassColorStrengthRow"));
  await page.selectOption("#glassLook", "colored");
  assert(await page.isVisible("#glassColorStrengthRow"));
  await settle(page, clear.revision);
  const colorPng = await captureScene(page, `${out}/menger-colored.png`);
  assert(
    (await differingFraction(decoder, clearPng, colorPng)) > 0.003,
    "Colored map tint changes the picture",
  );
  const beforeSealed = await read(page);
  await page.selectOption("#glassLook", "sealed");
  assert(await page.isHidden("#glassColorStrengthRow"));
  assert.equal(await page.inputValue("#glassThicknessSlider"), "9");
  assert.deepEqual(
    (await waitDocument(page, (doc) => doc.glass?.look === "sealed")).glass,
    { look: "sealed" },
  );
  await settle(page, beforeSealed.revision);
  const sealedPng = await captureScene(page, `${out}/menger-sealed.png`);
  assert(
    (await differingFraction(decoder, clearPng, sealedPng)) > 0.02,
    "Sealed interiors change the Menger image",
  );
  await editColoredGlass(page);
  const settings = {
    look: "colored",
    thickness: 11,
    smoothness: 31,
    colorStrength: 61,
    surroundings: "scene",
  };
  assert.deepEqual(
    (await waitDocument(page, (doc) => doc.glass?.surroundings === "scene"))
      .glass,
    settings,
  );
  await page.click("#undoBtn");
  assert.notDeepEqual(
    (await waitDocument(page, (doc) => doc.glass?.surroundings !== "scene"))
      .glass,
    settings,
  );
  await page.click("#redoBtn");
  assert.deepEqual(
    (await waitDocument(page, (doc) => doc.glass?.surroundings === "scene"))
      .glass,
    settings,
  );
  await settle(page);
  await panel(page, false);
  await turn(page, false);
  const beforeZoom = await read(page);
  await page.mouse.wheel(0, -180);
  const zoom = await settle(page, beforeZoom.revision);
  assert.notDeepEqual(zoom.camera.eye, beforeZoom.camera.eye);

  await panel(page);
  await loadPreset(page, "hyperMenger");
  assert.equal((await enter(page)).dimension, 4);
  await openPanelSection(page, "viewControls");
  assert(await page.isVisible("#fourDSliceSlider"));
  assert(await page.isHidden("#fourDSliceThicknessSlider"));
  const beforeSlice = await read(page);
  await slide(page, "fourDSliceSlider", 0.1);
  const afterSlice = await settle(page, beforeSlice.revision);
  assert.notEqual(afterSlice.pose.slice, beforeSlice.pose.slice);
  await openPanelSection(page, "glassSection");
  // Loading a preset clears the previous scene's Glass edits. Set up the
  // non-default values on this scene before testing the Sealed share link.
  assert.equal(
    decodeDocumentHash(await page.evaluate(() => window.location.hash)).glass,
    undefined,
  );
  await editColoredGlass(page);
  await page.selectOption("#glassLook", "sealed");
  await settle(page, afterSlice.revision);
  await panel(page, false);
  await captureScene(page, `${out}/hyper-menger-sealed-before-turn.png`);
  await turn(page, true);
  await captureScene(page, `${out}/hyper-menger-sealed-after-turn.png`);

  await panel(page);
  const link = await copyLink(page);
  assert.deepEqual(decodeDocumentHash(link).glass, {
    ...settings,
    look: "sealed",
  });
  const fresh = await openApp(browser, {
    ...options,
    hash: new URL(link).hash,
  });
  await panel(fresh.page);
  assert.equal((await read(fresh.page)).mode, "points");
  assert.equal((await enter(fresh.page)).dimension, 4);
  await openPanelSection(fresh.page, "glassSection");
  for (const [id, value] of Object.entries({
    glassLook: "sealed",
    glassThicknessSlider: "11",
    glassSmoothnessSlider: "31",
    glassColorStrengthSlider: "61",
    glassSurroundings: "scene",
  }))
    assert.equal(await fresh.page.inputValue("#" + id), value);
  assert(await fresh.page.isHidden("#glassColorStrengthRow"));
  assert.deepEqual(fresh.errors, []);
  await fresh.context.close();
  await page.bringToFront();

  await openPanelSection(page, "timelineSection");
  await page.click("#timelineAddBtn");
  await page.click("#modePointsBtn");
  await page
    .getByRole("button", { name: "Load keyframe 1 into the editor" })
    .click();
  await settle(page);

  await panel(page, false);
  await settle(page);
  const live = await captureScene(page, `${out}/hyper-menger-view.png`);
  await panel(page);
  for (const scale of [1, 2]) {
    const { bytes, ms } = await savePng(page, consoleLines, scale, timeout);
    const image = await imageContent(decoder, bytes);
    assert.deepEqual(
      [image.width, image.height],
      [viewport.width * scale, viewport.height * scale],
    );
    assert(image.lumaStd > 5, "PNG contains the render");
    const agreement = await compareFrames(decoder, live, bytes, {
      resample: true,
    });
    assert(
      agreement.meanDiff < 7,
      `PNG agrees with the centered live view: ${JSON.stringify(agreement)}`,
    );
    writeFileSync(`${out}/hyper-menger-${scale}x.png`, bytes);
    console.log("Save PNG", { ms, scale, agreement });
  }

  for (const preset of ["menger", "hyperMenger"])
    await sealedZoom(page, preset);

  if (args.has("all") || args.has("presets")) {
    const wanted =
      typeof args.get("presets") === "string"
        ? String(args.get("presets")).split(",")
        : null;
    const presets = await page
      .locator("#presetSelect option")
      .evaluateAll((opts) =>
        opts
          .filter(
            (o) =>
              !o.disabled &&
              o.value &&
              o.value !== "random" &&
              !o.value.includes(":"),
          )
          .map((o) => o.value),
      );
    let drawn = 0;
    for (const preset of new Set(wanted ?? presets)) {
      await page.click("#modePointsBtn");
      await loadPreset(page, preset);
      assert.notEqual(
        await page.getAttribute("#modeGlassBtn", "aria-disabled"),
        "true",
        preset,
      );
      await page.click("#modeGlassBtn");
      await openPanelSection(page, "glassSection");
      const exact = await page.locator("#glassLook").isDisabled();
      if (exact) {
        const result = await waitSettled(page, timeout, "glass");
        assert(result.ok, `${preset}: exact Glass settles`);
        assert.equal(result.state.opticsBackend, "sphereInversion", preset);
        assert.equal(await page.inputValue("#glassLook"), "clear", preset);
      } else {
        if ((await page.inputValue("#glassSurroundings")) !== "studio") {
          await page.selectOption("#glassSurroundings", "studio");
        }
        let frame = await settle(page);
        for (const look of String(
          args.get("looks") ?? "clear,colored,sealed",
        ).split(",")) {
          if ((await page.inputValue("#glassLook")) !== look) {
            await page.selectOption("#glassLook", look);
            frame = await settle(page, frame.revision);
          }
          await captureScene(page, `${out}/${preset}-${look}.png`);
        }
      }
      console.log(
        `Glass preset ${++drawn}: ${preset} (${exact ? "exact" : "rounded"})`,
      );
    }
    assert.equal(drawn, wanted?.length ?? presets.length);
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log("Glass browser gate passed");
} finally {
  await browser.close();
}
