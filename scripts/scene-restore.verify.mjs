#!/usr/bin/env node
/** Built-app gate for what brings a scene back: Undo and Redo, and the
 * collection (policy: src/app/load-hints.ts; wiring: main.ts).
 *
 * With automatic motion on, as most visitors have it, in 3D and in 4D:
 *   1. Undo of an ordinary edit leaves the view alone in every renderer: the
 *      camera, the 4D turn and slice, and the speed of the motion;
 *   2. two quick ones, the second before the first has landed, undo both edits
 *      and stay in the renderer;
 *   3. Undo and Redo across a replaced scene bring back the view each scene
 *      was left with;
 *   4. undoing the edit that made a 4D scene flat brings back its 4D view;
 *   5. a scene opened from the collection arrives in its renderer with the
 *      view it was saved with.
 *
 *   npm run build && npm run preview &
 *   node scripts/scene-restore.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=3D|4D]
 */
import assert from "node:assert/strict";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import {
  openApp,
  READ_DOCUMENT,
  sameJson,
} from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const only = args.get("only");
const started = Date.now();
const log = (line) =>
  console.log(
    `[scene-restore] ${((Date.now() - started) / 1000).toFixed(0)} s ${line}`,
  );

/** One slider per renderer whose edit leaves the fractal alone, and how far
 * to move it. */
const EDITS = {
  points: ["pointSizeSlider", 0.5, (d) => d.pointSize],
  solid: ["solidLightAzimuthSlider", 10, (d) => d.solid.lightAzimuth],
  flame: ["flameExposureSlider", 0.5, (d) => d.flame.exposure],
  surface: ["surfaceLightAzimuthSlider", 10, (d) => d.surface.lightAzimuth],
};
const SPEED = { "3D": "autoOrbitSpeed", "4D": "fourDTumbleSpeed" };

/** Everything goes through the page's own controls but not the pointer: on
 * this small picture, small for speed, the panel starts closed. */
async function open(browser) {
  const app = await openApp(browser, {
    url,
    // Never the WebGL tracer in 4D on a real card: it has page-faulted an AMD
    // driver (docs/surface-glsl-tracers.md).
    query: "surfacecompute",
    contextOptions: {
      viewport: { width: 420, height: 300 },
      reducedMotion: "no-preference",
    },
  });
  app.page.setDefaultTimeout(20_000);
  return app;
}

const click = (page, id) =>
  page.evaluate((id) => document.getElementById(id).click(), id);

const set = (page, selector, value) =>
  page.evaluate(
    ([selector, value]) => {
      const el = document.querySelector(selector);
      if (el.type === "checkbox") {
        if (el.checked !== value) el.click();
        return;
      }
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [selector, value],
  );

/** The document a visitor would share now, the live view in it. Reading it
 * also ends the edit in progress, as leaving the page would. */
async function documentNow(page) {
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  return page.evaluate(READ_DOCUMENT);
}

const modeNow = (page) => page.evaluate(() => window.__surfaceState().mode);

/** How a scene is looked at; `turnless` leaves out what automatic motion
 * changes. */
const turnless = ({ camera: { theta: _theta, ...camera }, fourD }) => ({
  camera,
  slice: fourD && { ...fourD, p: null, q: null },
});
const view = ({ camera, fourD }) => ({ camera, fourD: fourD ?? null });

/** Wait until the renderer is `target` and the document passes. A software
 * renderer can hold the page for half a minute, so it is asked once more after
 * the time is up. */
async function until(page, target, passes, what) {
  const started = Date.now();
  for (;;) {
    const late = Date.now() - started > 20_000;
    if ((await modeNow(page)) === target) {
      const document = await documentNow(page);
      if (passes(document)) return document;
    }
    assert(!late, `${what}: still in ${await modeNow(page)}`);
    await page.waitForTimeout(60);
  }
}

/** Wait until no load or camera glide moves the framing any more. */
async function atRest(page) {
  let last = null;
  for (let still = 0; still < 3;) {
    await page.waitForTimeout(200);
    const { camera } = turnless(await documentNow(page));
    still = sameJson(camera, last) ? still + 1 : 0;
    last = camera;
  }
}

/** Load a preset and wait until its cloud, morphed in, has landed. */
async function preset(page, key) {
  await set(page, "#presetSelect", key);
  await page.waitForTimeout(1_000);
  await atRest(page);
}

async function enter(page, target) {
  await click(page, `mode${target[0].toUpperCase()}${target.slice(1)}Btn`);
  await until(page, target, () => true, `entering ${target}`);
}

const undo = (page) => page.keyboard.press("Control+z");
const redo = (page) => page.keyboard.press("Control+Shift+z");

const speed = (page, dim) =>
  page.evaluate(
    (id) => document.getElementById(id).textContent,
    `${SPEED[dim]}Label`,
  );

/** Turn the shape by hand: the camera in 3D, the 4D turn with Shift. */
async function turnByHand(page, dim, dx, dy) {
  if (dim === "4D") await page.keyboard.down("Shift");
  await page.mouse.move(150, 160);
  await page.mouse.down();
  await page.mouse.move(150 + dx, 160 + dy, { steps: 5 });
  await page.mouse.up();
  if (dim === "4D") await page.keyboard.up("Shift");
}

function assertSameView(actual, expected, where, turning = false) {
  const of = turning ? turnless : view;
  assert(
    sameJson(of(actual), of(expected)),
    `${where}: the view changed from ${JSON.stringify(of(expected))} to ${JSON.stringify(of(actual))}`,
  );
}

async function stepsInPlace(page, dim) {
  for (const target of Object.keys(EDITS)) {
    const [slider, step, read] = EDITS[target];
    if (target !== "points") await enter(page, target);
    const was = read(await documentNow(page));
    await set(page, `#${slider}`, was + step);
    const edited = await documentNow(page);
    assert.notEqual(read(edited), was, `${dim} ${target}: the edit`);
    const rate = await speed(page, dim);
    // Points and flat Solid go on turning meanwhile.
    const turning = target === "points" || (target === "solid" && dim === "3D");
    for (const [name, press, value] of [
      ["Undo", undo, was],
      ["Redo", redo, read(edited)],
    ]) {
      const where = `${dim} ${target}, ${name}`;
      await press(page);
      await until(page, target, (d) => read(d) === value, where);
      // The other renderers come back only once the new cloud is there.
      if (target === "points") await page.waitForTimeout(400);
      assertSameView(await documentNow(page), edited, where, turning);
      assert.equal(await speed(page, dim), rate, `${where}: the speed`);
    }
  }
  log(`${dim}: Undo and Redo leave the view alone in every renderer`);
}

/** In Surface, where the last case left the page. */
async function heldUndo(page, dim) {
  const [slider, step, read] = EDITS.surface;
  const was = read(await documentNow(page));
  for (const value of [was + step, was + 2 * step]) {
    await set(page, `#${slider}`, value);
    await documentNow(page);
  }
  const edited = await documentNow(page);
  await page.evaluate(
    () =>
      new Promise((done) => {
        const press = () =>
          window.dispatchEvent(
            new KeyboardEvent("keydown", { key: "z", ctrlKey: true }),
          );
        press();
        setTimeout(() => {
          press();
          done();
        }, 15);
      }),
  );
  const undone = await until(
    page,
    "surface",
    (d) => read(d) === was,
    `${dim}, two quick Undos`,
  );
  assertSameView(undone, edited, `${dim}, two quick Undos`);
  log(`${dim}: two quick Undos stay in Surface, the view untouched`);
}

/** With motion off, so that a turn can be compared to the last digit. */
async function acrossAReplacedScene(page, dim, scenes) {
  await click(page, "modePointsBtn");
  await set(page, "#autoMotionToggle", false);
  await turnByHand(page, dim, 40, 24);
  const first = await documentNow(page);
  await preset(page, scenes[1]);
  await turnByHand(page, dim, -30, 12);
  const second = await documentNow(page);
  assert(
    !sameJson(view(first), view(second)),
    `${dim}: the two scenes are looked at differently`,
  );
  await undo(page);
  const back = await until(
    page,
    "points",
    (d) => sameJson(d.transforms, first.transforms),
    `${dim}, back to the first scene`,
  );
  await page.waitForTimeout(400);
  assertSameView(await documentNow(page), first, `${dim}, the first scene`);
  assertSameView(back, first, `${dim}, the first scene before it lands`);
  await redo(page);
  await until(
    page,
    "points",
    (d) => sameJson(d.transforms, second.transforms),
    `${dim}, forward to the second scene`,
  );
  await page.waitForTimeout(400);
  assertSameView(await documentNow(page), second, `${dim}, the second scene`);
  await set(page, "#autoMotionToggle", true);
  log(`${dim}: across a replaced scene, each comes back as it was left`);
}

/** One flat map given a place in the fourth dimension, and robbed of it. */
async function flatAndBack(page) {
  const w = '#transformEditor input[aria-label="Position W"]';
  await set(page, "#autoMotionToggle", false);
  await preset(page, "default");
  await page.evaluate(() =>
    document.querySelector(".transform-btn:nth-of-type(2)").click(),
  );
  await set(page, w, 0.4);
  await until(page, "points", (d) => d.fourD !== undefined, "made 4D");
  await set(page, "#fourDSliceToggle", true);
  await set(page, "#fourDSliceSlider", 0.2);
  await turnByHand(page, "4D", 35, 20);
  const solid = await documentNow(page);
  await set(page, w, 0);
  await until(page, "points", (d) => d.fourD === undefined, "made flat");
  await undo(page);
  await until(page, "points", (d) => d.fourD !== undefined, "made 4D again");
  await page.waitForTimeout(400);
  assertSameView(await documentNow(page), solid, "4D, flat and back");
  await set(page, "#autoMotionToggle", true);
  log("4D: a scene made flat gets its 4D view back");
}

async function fromTheCollection(page, dim, scenes) {
  await preset(page, scenes[0]);
  await turnByHand(page, dim, 40, 24);
  await enter(page, "surface");
  const saved = await documentNow(page);
  await click(page, "saveCollectionBtn");
  await page.waitForFunction(
    () => document.getElementById("collectionCount").textContent !== "0",
  );
  await preset(page, scenes[1]);
  await click(page, "galleryBtn");
  await page.evaluate(() =>
    document.querySelector(".gallery-card-load").click(),
  );
  const opened = await until(
    page,
    "surface",
    (d) => sameJson(d.transforms, saved.transforms),
    `${dim}, from the collection`,
  );
  assertSameView(opened, saved, `${dim}, from the collection`);
  log(`${dim}: a scene from the collection opens as it was saved`);
}

async function restores(dim, scenes) {
  const browser = await launchSurfaceBrowser(mode);
  try {
    const { page, errors } = await open(browser);
    await preset(page, scenes[0]);
    await set(page, `#${SPEED[dim]}Slider`, 2.5);
    if (dim === "4D") {
      await set(page, "#fourDSliceToggle", true);
      await set(page, "#fourDSliceSlider", 0.35);
    }
    await stepsInPlace(page, dim);
    await heldUndo(page, dim);
    await acrossAReplacedScene(page, dim, scenes);
    if (dim === "4D") await flatAndBack(page);
    await fromTheCollection(page, dim, scenes);
    assert.deepEqual(errors, [], `${dim}: no page or shader errors`);
  } finally {
    await browser.close();
  }
}

await guardFreshDist({ url });
// Side by side, each in a browser of its own: on a software renderer one
// half's queued Surface work would hold up the other.
await Promise.all(
  Object.entries({
    "3D": ["menger", "spiral"],
    "4D": ["pentatope", "sixteenCell"],
  })
    .filter(([dim]) => !only || only === dim)
    .map(([dim, scenes]) => restores(dim, scenes)),
);
log("PASS");
