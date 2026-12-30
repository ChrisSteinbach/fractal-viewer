#!/usr/bin/env node
/** Built-app gate for Surface's Real light (record:
 * docs/surface-real-light.md; modules: src/surface/real-light*.ts and
 * src/surface/real-light-compute.ts).
 *
 * In 3D (Menger sponge), in 4D (Hyper-Menger sponge) and on that sponge in
 * metal, chrome and matt side by side it checks that:
 *   1. a click on the switch relights the finished picture on WebGPU, and
 *      another click brings the ordinary picture back byte for byte and gives
 *      back the memory of the shape's copy;
 *   2. the exposure recolors it without tracing;
 *   3. a link reloads to the same picture;
 *   4. Save PNG matches the pane, whole and in bands;
 *   5. a dragged view (in 4D a shape that is turned) never stands still, and
 *      its last moving picture shows what the finished one does;
 *   6. a motion clip says beforehand how long it will take, is lit like the
 *      pane and moves;
 *   7. without WebGPU (`?surfacegl`) the switch rests beside its reason and
 *      the scene keeps the ordinary light;
 *   8. the picture is as close to exact light as docs/surface-real-light.md
 *      says. `?reallightreference` draws that: the same light, sent through
 *      the exact shape instead of the coarse copy;
 *   9. in mist, on the sponge in the sun and among the lamps of a 4D
 *      Pentatope, all of this holds too, and without it the picture is byte for
 *      byte the clear one again;
 *  10. through a lens, on both sponges, all of this holds too. A click on the
 *      picture picks the place that is sharp, and without Depth of Field the
 *      picture is byte for byte the sharp one again.
 * Exact light runs in 3D, on that Pentatope and on a Mandelbulb, whose light
 * rays start on the exact shape. Exact light through the 4D sponge
 * would take the gate ten minutes; the record has it measured by hand. Timeline
 * legs between the two lights are scripts/timeline-motion-block.verify.mjs's.
 *
 * On SwiftShader (`--mode=sw`) it checks 7 alone, in 3D and 4D. Pictures in
 * real light take minutes there: the 3D half of the rest passed on it once, in
 * 26 minutes. On a real card 7 runs in 3D only, because the 4D WebGL tracer has
 * page-faulted an AMD driver (docs/surface-glsl-tracers.md).
 *
 *   npm run build && npm run preview &
 *   node scripts/surface-real-light.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=3d|4d|metal|lamps|bulb|mist|mist-4d|lens|lens-4d]
 *
 * Frames land in scripts/out/surface-real-light/ for eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { decodeClip } from "./lib/clip-decode.mjs";
import { guardFreshDist, REPO_ROOT } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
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
import { pickFocus, squareAround } from "./lib/surface-focus-gate.mjs";

const args = gateArgs(["url", "mode", "timeout", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const settle = Number(args.get("timeout") ?? 300_000);
const only = args.get("only");
const out = "scripts/out/surface-real-light";
const viewport = { width: 240, height: 150 };
/** Screen levels of 255 a saved PNG may sit from the pane: the two exposure
 * curves round separately, and the pane's light is stored in half floats. */
const PNG_LEVELS = 2;
/** Paths a pixel of the exact picture. */
const EXACT_PATHS = 128;
/** The longest a dragged view may show one picture, in ms, and the fewest it
 * may show in about two seconds. */
const LONGEST_STILL = 1_000;
const FEWEST_MOVING = 8;
/** And one drawn in bands from the whole one: in mist a pixel reads what those
 * around it have caught too, and at the edge of a band others are around it. */
const BAND_LEVELS = { clear: 0, mist: 2 };
/** How far the mist's slider goes up, of 1. */
const MIST = 0.35;
/** How strongly the lens blurs, in percent of the picture's height. */
const BLUR = 4;
/** Levels of 255 that a square of this many pixels around the picked place may
 * sit from the picture without a lens, on average. MEASURED: 1.5 in 3D and 1.3
 * in 4D. */
const PICKED_SQUARE = 9;
const PICKED_LEVELS = 4;
/** Levels of 255 a moving picture may sit from the finished one, on average
 * over squares of 8 x 8 pixels: how sharp it is depends on the machine.
 * MEASURED: 0.4 in 3D and 0.8 in 4D, and 76 and 81 on a build that moves in
 * the ordinary light. */
const MOVING_LEVELS = 3;
/** The same for a clip's first frame, which shows the shape one step of the
 * motion further on. MEASURED: 1.1 and 1.8. */
const CLIP_LEVELS = 3;
/** Frames a second of the clip, which is two seconds long: enough that one
 * step of the motion is small. */
const CLIP_FPS = 10;

const log = (...line) => console.log("[surface-real-light.verify]", ...line);

/** The documents, encoded by the app's own encoder. `link` is in the ordinary
 * light, and `saved` asks for its link and its PNG too, and for a drag, which
 * `turns` a 4D shape. `webgl` is a scene both without and with the switch on,
 * small enough for the WebGL tracer. `exact` is the most its real light may sit
 * from the exact one, on average, in levels of 255; without it that is not
 * asked. `mist` is where its slider goes once the switch is on, and `lens` the
 * place in the picture, across and down, that is clicked to be sharp. The sponge
 * in metal has 48 parts, each with a finish. */
async function fixtures() {
  const result = await build({
    stdin: {
      contents: `import { DEFAULT_SURFACE_LIGHTING } from "./src/look/surface-lighting.ts";
import { encodeScene } from "./src/app/persist.ts";
import { toSnapshot } from "./src/app/scene-snapshot.ts";
import { presetLoadState } from "./src/app/preset-load.ts";
import { initialState } from "./src/app/state-initial.ts";
const scene = (preset, surface = {}, finishes = [undefined]) => {
  const state = presetLoadState(initialState(true), preset);
  const transforms = state.transforms.map((map, i) => ({ ...map, finish: finishes[i % finishes.length] }));
  return encodeScene(toSnapshot({ ...state, transforms, surface: { ...state.surface, ...surface } }));
};
const metal = { specular: 0.8, shininess: 24, metalness: 1, reflect: 0.45 };
const chrome = { specular: 1, shininess: 96, metalness: 1, reflect: 0.9, reflectionTint: 0 };
const matt = { specular: 0 };
const lamps = { link: scene("pentatope", { lighting: DEFAULT_SURFACE_LIGHTING }), lamps: true };
const webgl = (preset) =>
  [{}, { realLight: {} }].map((light) => scene(preset, { antialiasSamples: 1, ...light }));
export default {
  "3d": { link: scene("menger"), saved: true, webgl: webgl("sierpinski"), exact: 2 },
  "4d": { link: scene("hyperMenger"), saved: true, turns: true, webgl: webgl("pentatope") },
  metal: { link: scene("hyperMenger", {}, [metal, chrome, matt]), saved: true, turns: true },
  lamps: { ...lamps, exact: 2 },
  bulb: { link: scene("mandelbulbClassic"), exact: 2 },
  mist: { link: scene("menger"), mist: ${MIST}, saved: true, exact: 2 },
  "mist-4d": { ...lamps, mist: ${MIST}, saved: true, turns: true, exact: 2 },
  lens: { link: scene("menger"), lens: [0.45, 0.55], saved: true, exact: 2 },
  "lens-4d": { link: scene("hyperMenger"), lens: [0.385, 0.42], saved: true, turns: true },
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

/** Count the 3D textures alive: real light's copy of the shape is two. */
function countCopies() {
  window.__copies = 0;
  const make = window.GPUDevice?.prototype.createTexture;
  if (!make) return;
  GPUDevice.prototype.createTexture = function (descriptor) {
    const texture = make.call(this, descriptor);
    if (descriptor.dimension !== "3d") return texture;
    window.__copies++;
    const destroy = texture.destroy.bind(texture);
    texture.destroy = () => {
      window.__copies--;
      destroy();
    };
    return texture;
  };
}

/** Call `window.__drawn`, when a check sets it, right after the app has drawn
 * a frame: later the canvas is empty again. */
function watchFrames() {
  const next = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (draw) =>
    next((time) => {
      draw(time);
      window.__drawn?.();
    });
}

/** Open or close the panel, which covers a canvas this small. */
async function showPanel(page, open) {
  const toggle = page.locator("#menuToggle");
  const closed = (await toggle.getAttribute("aria-label")) === "Open controls";
  if (closed === open) await toggle.click();
}

async function settled(app, where) {
  const result = await waitSettled(app.page, settle);
  assert(result.ok, `${where}: settled (${JSON.stringify(result.state)})`);
  return result.state;
}

/** Open a document in Surface, with the Lighting section showing. */
async function open(browser, link, query = "") {
  const app = await openApp(browser, {
    url,
    query,
    hash: link.slice(link.indexOf("#")),
    contextOptions: { viewport, acceptDownloads: true },
    initScripts: [[CLIPBOARD_STUB], [countCopies], [watchFrames]],
  });
  const { page } = app;
  // What the web page draws over the canvas is not in a saved picture, and the
  // help box would take the mouse.
  await page.addStyleTag({
    content: `#vignette, #backdrop, #help { display: none !important }
      #container canvas { outline: none !important }`,
  });
  await showPanel(page, true);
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
  await page.click("#modeSurfaceBtn");
  const state = await settled(app, "opening");
  if (mode !== "sw") assert.equal(state.backend.software, false);
  await openPanelSection(page, "surfaceAuthoredLightingSection");
  return { ...app, state };
}

/** Click the switch as a user does, and wait for the finished picture. Copying
 * a link opened another section, and only one is ever open. */
async function flip(app, on, where) {
  await openPanelSection(app.page, "surfaceAuthoredLightingSection");
  const box = app.page.locator("#surfaceRealLight");
  assert.equal(await box.isChecked(), !on, `${where}: the switch's position`);
  await box.scrollIntoViewIfNeeded();
  await box.click();
  await app.page.waitForTimeout(300);
  return settled(app, where);
}

/** Move a slider and count the frames in which the picture was not the finished
 * one: any trace drops the settle latch for at least one. */
function slide(page, id, value) {
  return page.evaluate(
    async ([id, value]) => {
      const slider = document.getElementById(id);
      let unsettled = 0;
      const until = performance.now() + 700;
      slider.value = value;
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
      while (performance.now() < until) {
        await new Promise(requestAnimationFrame);
        if (!window.__surfaceState().settled) unsettled++;
      }
      return unsettled;
    },
    [id, String(value)],
  );
}

/** Drag the view, or turn a 4D shape, and wait for the finished picture.
 * Returns when each moving picture appeared, and the last of them: one of the
 * same view as the finished one. */
async function drag(app, turn, where) {
  const { page } = app;
  await showPanel(page, false);
  // Copies that stay on the graphics card until the drag is over: MEASURED,
  // reading every frame back made a moving picture take four times as long.
  await page.evaluate((across) => {
    const canvas = document.querySelector("#container canvas");
    const { width, height } = canvas;
    const sheet = new OffscreenCanvas(across * width, across * height);
    const pen = sheet.getContext("2d");
    const times = [];
    window.__drag = { sheet, times };
    window.__drawn = () => {
      const { settled, settleActive } = window.__surfaceState();
      if (settled || settleActive || times.length === across ** 2) return;
      const x = (times.length % across) * width;
      const y = Math.floor(times.length / across) * height;
      pen.drawImage(canvas, x, y);
      times.push(performance.now());
    };
  }, 16);
  const box = await page.locator("#container canvas").first().boundingBox();
  const x = box.x + box.width / 4;
  const y = box.y + box.height / 2;
  // The panel takes a moment to slide away.
  await page.waitForFunction(
    ([x, y]) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
    [x, y],
  );
  await page.mouse.move(x, y);
  if (turn) await page.keyboard.down("Shift");
  await page.mouse.down();
  for (let step = 1; step <= 80; step++) {
    await page.mouse.move(x + step, y + step / 4);
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  if (turn) await page.keyboard.up("Shift");
  await settled(app, where);
  const { times, png } = await page.evaluate(async (across) => {
    window.__drawn = undefined;
    const { sheet, times } = window.__drag;
    const width = sheet.width / across;
    const height = sheet.height / across;
    const pen = sheet.getContext("2d");
    const seen = [];
    let last = null;
    times.forEach((time, i) => {
      const x = (i % across) * width;
      const y = Math.floor(i / across) * height;
      const picture = pen.getImageData(x, y, width, height);
      const { data } = picture;
      // Empty in a frame in which the app had nothing new to draw.
      if (!data.some((value) => value > 0)) return;
      if (last?.data.every((value, k) => value === data[k])) return;
      seen.push(time);
      last = picture;
    });
    if (last === null) return { times: seen, png: "" };
    const copy = new OffscreenCanvas(width, height);
    copy.getContext("2d").putImageData(last, 0, 0);
    const bytes = await (await copy.convertToBlob()).arrayBuffer();
    return {
      times: seen,
      png: btoa(String.fromCharCode(...new Uint8Array(bytes))),
    };
  }, 16);
  assert(times.length >= FEWEST_MOVING, `${where}: ${times.length} pictures`);
  return { times, last: Buffer.from(png, "base64") };
}

/** Record a two-second clip at the page's `?motionfps`. */
async function film(app, where) {
  const { page } = app;
  await showPanel(page, true);
  await openPanelSection(page, "captureSection");
  await page.evaluate(() => {
    const slider = document.getElementById("motionClipDurationSlider");
    slider.value = "2";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const note = await page.locator("#recordMotionNote").innerText();
  const download = page.waitForEvent("download", { timeout: settle });
  await page.click("#recordMotionBtn");
  const file = await (await download).path();
  await settled(app, `${where}: after the clip`);
  return { note, clip: readFileSync(file) };
}

/** A picture in squares of 8 x 8 pixels, as a PNG. */
async function squares(page, png) {
  const small = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const width = Math.round(picture.width / 8);
    const height = Math.round(picture.height / 8);
    const copy = new OffscreenCanvas(width, height);
    const pen = copy.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, width, height);
    const out = await (await copy.convertToBlob()).arrayBuffer();
    return btoa(String.fromCharCode(...new Uint8Array(out)));
  }, png.toString("base64"));
  return Buffer.from(small, "base64");
}

/** Click Depth of Field, and wait for the finished picture. */
async function flipLens(app, where) {
  await openPanelSection(app.page, "surfaceDepthSection");
  await app.page.locator("#surfaceDepthOfFieldCheckbox").click();
  await app.page.waitForTimeout(300);
  await settled(app, where);
}

/** What both kinds of case measure pictures with. */
function tools(compare, name) {
  const apart = async (a, b, what) => {
    const d = await compareFrames(compare, a, b);
    assert(!d.sizeMismatch, `${name}: ${what}: sizes differ`);
    return d;
  };
  const near = async (a, b, levels, what) => {
    const d = await apart(a, b, what);
    assert(
      d.maxDiff <= levels,
      `${name}: ${what}: ${d.maxDiff} levels apart (mean ${d.meanDiff.toFixed(3)}, ${(100 * d.over8).toFixed(2)}% past 8)`,
    );
    return d;
  };
  const shot = (app, step) =>
    captureScene(app.page, `${out}/${name}-${step}.png`);
  return { apart, near, shot };
}

/** 7. Without WebGPU. Returns the errors of both pages. */
async function withoutWebgpu(browser, compare, name, [link, lit]) {
  const { near, shot } = tools(compare, name);
  const plain = await open(browser, `#${link}`, "surfacegl");
  const classic = await shot(plain, "webgl");
  await plain.context.close();
  const refused = await open(browser, `#${lit}`, "surfacegl");
  const box = refused.page.locator("#surfaceRealLight");
  assert(await box.isDisabled(), `${name}: the switch rests without WebGPU`);
  assert(await box.isChecked(), `${name}: and keeps what the document asks`);
  assert.match(
    await refused.page.locator("#surfaceRealLightReason").innerText(),
    /WebGPU/,
    `${name}: and says why`,
  );
  await near(
    classic,
    await shot(refused, "refused"),
    0,
    "without WebGPU the ordinary light stays",
  );
  await refused.context.close();
  return [...plain.errors, ...refused.errors];
}

async function runCase(browser, compare, name, test) {
  const { link, lamps, saved, turns, webgl, exact, mist, lens } = test;
  const { apart, near, shot } = tools(compare, name);
  const errors = [];
  const copies = (app) => app.page.evaluate(() => window.__copies);

  // 1. On and off.
  const app = await open(browser, `#${link}`);
  const ordinary = await shot(app, "ordinary");
  const start = Date.now();
  const state = await flip(app, true, `${name}: switched on`);
  const seconds = (Date.now() - start) / 1000;
  assert.equal(state.engine, "compute", `${name}: real light is WebGPU's`);
  assert.equal(await copies(app), 2, `${name}: a copy of the shape is there`);
  let real = await shot(app, "real");
  const change = await apart(ordinary, real, "real light");
  assert(change.meanDiff > 3, `${name}: real light changes the picture`);
  // 9. Mist, no mist and mist again.
  if (mist) {
    const clear = real;
    const fill = async (amount) => {
      const traced = await slide(app.page, "surfaceRealLightMist", amount);
      assert(traced > 0, `${name}: mist ${amount} draws the picture anew`);
      await settled(app, `${name}: mist ${amount}`);
      return shot(app, amount > 0 ? "real" : "clear");
    };
    real = await fill(mist);
    const veil = await apart(clear, real, "mist");
    assert(veil.meanDiff > 3, `${name}: mist changes the picture`);
    await near(clear, await fill(0), 0, "without mist it is as it was");
    await near(real, await fill(mist), 0, "the same mist looks the same");
  }
  // 10. The lens, none and the lens again.
  let place = null;
  if (lens) {
    const sharp = real;
    await flipLens(app, `${name}: Depth of Field`);
    const usual = await apart(sharp, await shot(app, "centre"), "the lens");
    assert(usual.maxDiff > 8, `${name}: the lens changes the picture`);
    const traced = await slide(app.page, "surfaceLensBlurSlider", BLUR);
    assert(traced > 0, `${name}: a stronger blur draws the picture anew`);
    await settled(app, `${name}: blur ${BLUR}`);
    const { waits } = await pickFocus(app.page, lens);
    assert(!waits, `${name}: the click picked a place`);
    await app.page.waitForTimeout(300);
    await settled(app, `${name}: picked`);
    // The panel, which covers a canvas this small, stepped aside for it.
    await showPanel(app.page, true);
    real = await shot(app, "real");
    const all = await apart(sharp, real, "a stronger lens");
    place = await apart(
      await squareAround(compare, sharp, lens, PICKED_SQUARE),
      await squareAround(compare, real, lens, PICKED_SQUARE),
      "the picked place",
    );
    assert(
      place.meanDiff < PICKED_LEVELS && all.over8 > 0.03,
      `${name}: ${place.meanDiff.toFixed(2)} levels from sharp where it was picked, ${(100 * all.over8).toFixed(1)}% blurred`,
    );
    await flipLens(app, `${name}: no Depth of Field`);
    await near(sharp, await shot(app, "sharp"), 0, "off is as it was");
    await flipLens(app, `${name}: Depth of Field again`);
    await near(real, await shot(app, "again"), 0, "and on as it was, too");
  }
  await app.page.waitForTimeout(700);
  const shared = await copyLink(app.page);

  // 2. The exposure of a sun-lit scene; lamps have their own, which
  // surface-exposure.verify.mjs covers.
  if (!lamps) {
    const traced = await slide(app.page, "surfaceRealLightExposure", 1);
    assert.equal(traced, 0, `${name}: the exposure traced nothing`);
    const brighter = await apart(real, await shot(app, "brighter"), "exposure");
    assert(brighter.maxDiff > 8, `${name}: the exposure changes the picture`);
  }
  if (lens) await flipLens(app, `${name}: no Depth of Field in the end`);
  await flip(app, false, `${name}: switched off`);
  await near(ordinary, await shot(app, "off"), 0, "off is as it was");
  assert.equal(await copies(app), 0, `${name}: off gives the memory back`);
  errors.push(...app.errors);
  await app.context.close();

  let png = null;
  let moving = "";
  if (saved) {
    // 3. and 4. The link, and the saved picture.
    const reload = await open(browser, shared, `motionfps=${CLIP_FPS}`);
    const pane = await shot(reload, "reload");
    await near(real, pane, 0, "the link reloads the same picture");
    const whole = await savePng(reload.page, reload.consoleLines, 1, settle);
    writeFileSync(`${out}/${name}-saved.png`, whole.bytes);
    png = await near(pane, whole.bytes, PNG_LEVELS, "Save PNG is the pane");

    // 5. While the view moves.
    const { times, last } = await drag(reload, turns, `${name}: drag`);
    writeFileSync(`${out}/${name}-moving.png`, last);
    const rest = await shot(reload, "rest");
    const gaps = times.slice(1).map((time, i) => time - times[i]);
    gaps.sort((a, b) => a - b);
    const median = gaps[gaps.length >> 1];
    assert(
      gaps.at(-1) < LONGEST_STILL,
      `${name}: the view stood still for ${gaps.at(-1).toFixed(0)} ms`,
    );
    const turned = await apart(pane, rest, "the drag");
    // Not on average: mist is much the same all around a small shape.
    assert(turned.over8 > 0.05, `${name}: the drag moved the view`);
    const light = await squares(compare, rest);
    const moved = await squares(compare, last);
    const rough = await apart(moved, light, "moving and finished");
    assert(
      rough.meanDiff < MOVING_LEVELS,
      `${name}: a moving picture is ${rough.meanDiff.toFixed(2)} levels from the finished one`,
    );

    // 6. A clip of it.
    const { note, clip } = await film(reload, name);
    writeFileSync(`${out}/${name}-clip.mp4`, clip);
    const said = `${2 * CLIP_FPS} frames in real light: `;
    assert(note.startsWith(said), `${name}: the clip's note is "${note}"`);
    const played = await decodeClip(browser, clip, [0, 1.9], {
      pictures: true,
    });
    assert.equal(played.error, undefined, `${name}: the clip plays`);
    const [first, end] = played.frames;
    writeFileSync(`${out}/${name}-clip.png`, first.picture);
    const shown = await squares(compare, first.picture);
    const filmed = await apart(shown, light, "the clip's first frame");
    assert(
      filmed.meanDiff < CLIP_LEVELS,
      `${name}: the clip's first frame is ${filmed.meanDiff.toFixed(2)} levels from the pane`,
    );
    assert(end.changed > 1, `${name}: the clip moves (${end.changed}%)`);
    moving =
      `, moving every ${median.toFixed(0)} ms (at most ${gaps.at(-1).toFixed(0)})` +
      ` and ${rough.meanDiff.toFixed(2)} levels from the finished picture, a clip ${filmed.meanDiff.toFixed(2)}`;
    errors.push(...reload.errors);
    await reload.context.close();

    const cap = Math.ceil((viewport.width * viewport.height) / 3);
    const tiled = await open(browser, shared, `surfacemaxrays=${cap}`);
    const bands = await savePng(tiled.page, tiled.consoleLines, 1, settle);
    writeFileSync(`${out}/${name}-bands.png`, bands.bytes);
    assert(bands.tileCount > 1, `${name}: the capture was banded`);
    const levels = mist ? BAND_LEVELS.mist : BAND_LEVELS.clear;
    const cut = await near(
      whole.bytes,
      bands.bytes,
      levels,
      "bands match the whole PNG",
    );
    if (mist) moving += `, bands within ${cut.maxDiff} of the whole`;
    errors.push(...tiled.errors);
    await tiled.context.close();
  }

  if (name === "3d")
    errors.push(...(await withoutWebgpu(browser, compare, name, webgl)));

  // 8. Exact light.
  let off = null;
  if (exact) {
    const query = `reallightreference=${EXACT_PATHS}`;
    const reference = await open(browser, shared, query);
    off = await apart(real, await shot(reference, "exact"), "exact light");
    errors.push(...reference.errors);
    await reference.context.close();
    assert(
      off.meanDiff <= exact,
      `${name}: ${off.meanDiff.toFixed(2)} levels from exact light, over ${exact}`,
    );
  }
  assert.deepEqual(errors, [], `${name}: no page or shader errors`);
  log(
    `${name}: ok, relit in ${seconds.toFixed(1)} s` +
      (off ? `, ${off.meanDiff.toFixed(2)} levels from exact light` : "") +
      (place
        ? `, sharp within ${place.meanDiff.toFixed(2)} where it was picked`
        : "") +
      (png ? `, Save PNG within ${png.maxDiff} of the pane` : "") +
      moving,
  );
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const cases = await fixtures();
const browser = await launchSurfaceBrowser(mode);
try {
  const compare = await (await browser.newContext()).newPage();
  for (const [name, test] of Object.entries(cases)) {
    if (only && only !== name) continue;
    if (mode !== "sw") await runCase(browser, compare, name, test);
    else if (test.webgl) {
      const errors = await withoutWebgpu(browser, compare, name, test.webgl);
      assert.deepEqual(errors, [], `${name}: no page or shader errors`);
      log(`${name}: ok, the switch rests without WebGPU`);
    }
  }
  log(
    mode === "sw"
      ? "PASS (without WebGPU only; --mode=x11::0 for all)"
      : "PASS",
  );
} finally {
  await browser.close();
}
