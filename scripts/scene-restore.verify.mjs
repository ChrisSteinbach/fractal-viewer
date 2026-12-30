#!/usr/bin/env node
/** Built-app gate for what brings a scene back: Undo and Redo, the collection,
 * and an address that changes in the tab (policy: src/app/load-hints.ts and
 * src/app/address-scenes.ts, address-view.ts, scene-restore.ts and
 * scene-navigation.ts).
 *
 * With automatic motion on, as most visitors have it, in 3D and in 4D:
 *   1. Undo of an ordinary edit leaves the view alone in every renderer: the
 *      camera, the 4D turn and slice, and the speed of the motion;
 *   2. two quick ones, the second before the first has landed, undo both edits
 *      and stay in the renderer;
 *   3. Undo and Redo across a replaced scene bring back the view each scene
 *      was left with;
 *   4. undoing the edit that made a 4D scene flat brings back its 4D view, as
 *      do two quick Undos that end there;
 *   5. a scene opened from the collection arrives in its renderer with the
 *      view it was saved with, also when an edit is made and undone while it is
 *      still on its way;
 *   6. the address gets the view on screen once that has come to rest, after a
 *      scene is chosen as after a zoom, a drag, the 4D turn and the slice; never
 *      a chosen scene with the view of the one before, and nothing while only
 *      the automatic motion goes on;
 *   7. all but that without the background worker that computes the points.
 *
 * With motion off, so that whole documents can be compared, links between 3D
 * and 4D scenes, by the browser's own navigation and without a reload:
 *   8. a pasted link shows its scene, and the address goes on naming it;
 *   9. Back and Forward show every scene as it was left, the first visit's too,
 *      and the address of the scene on screen, opened again, what it says;
 *  10. of three links at once the last one stays;
 *  11. an address without a scene, or with a damaged one, changes nothing;
 *  12. an edit adds no history entry, and Undo goes back past the link.
 *
 *   npm run build && npm run preview &
 *   node scripts/scene-restore.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=3D|4D|links]
 */
import assert from "node:assert/strict";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import {
  click,
  documentNow,
  modeNow,
  set,
  until,
} from "./lib/page-controls.mjs";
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
/** A scene from the menu that opens in Surface at once. */
const READY_MADE = {
  "3D": "starter:metal-studio",
  "4D": "starter:copper-stars",
};

/** As if the script of the worker that computes the points were gone. */
const NO_CLOUD_WORKER = () => {
  const { Worker } = window;
  window.Worker = class extends Worker {
    constructor(url, options) {
      if (String(url).includes("cloud-worker")) throw new Error("gone");
      super(url, options);
    }
  };
};

/** Everything goes through the page's own controls but not the pointer: on
 * this small picture, small for speed, the panel starts closed. */
async function open(browser, reducedMotion = "no-preference", ...initScripts) {
  const app = await openApp(browser, {
    url,
    // Never the WebGL tracer in 4D on a real card: it has page-faulted an AMD
    // driver (docs/surface-glsl-tracers.md).
    query: "surfacecompute",
    contextOptions: {
      viewport: { width: 420, height: 300 },
      reducedMotion,
    },
    initScripts: initScripts.map((script) => [script]),
  });
  app.page.setDefaultTimeout(60_000);
  // It covers half of a picture this small, and a drag there turns nothing.
  await app.page.evaluate(() => {
    document.getElementById("help").style.display = "none";
  });
  return app;
}

/** How a scene is looked at; `turnless` leaves out what automatic motion
 * changes. A scene that has not landed yet has no camera. */
const turnless = ({ camera, fourD }) => ({
  camera: camera && { ...camera, theta: null },
  slice: fourD && { ...fourD, p: null, q: null },
});
const view = ({ camera, fourD }) => ({ camera, fourD: fourD ?? null });

/** Wait until the chosen scene has landed with all its points, it morphs in
 * with fewer, and no camera glide moves the framing any more. A software
 * renderer first finishes the Surface work that was under way when Surface was
 * left, and draws nothing meanwhile: 40 seconds of that in 4D. */
async function atRest(page) {
  const started = Date.now();
  let last = null;
  for (let still = 0; still < 3;) {
    assert(Date.now() - started < 180_000, "the scene does not come to rest");
    // Nothing moves on a page that draws nothing.
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.waitForTimeout(200);
    const document = await documentNow(page);
    const { camera } = turnless(document);
    const landed = camera && (await allPointsShown(page, document.numPoints));
    still = landed && sameJson(camera, last) ? still + 1 : 0;
    last = camera;
  }
}

const allPointsShown = (page, count) =>
  page.evaluate(
    (count) =>
      document.getElementById("pointCount").textContent ===
      `${count.toLocaleString()} pts`,
    count,
  );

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

/** Two Undos, the second before the first one's cloud can have landed. */
const undoTwice = (page) =>
  page.evaluate(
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

const speed = (page, dim) =>
  page.evaluate(
    (id) => document.getElementById(id).textContent,
    `${SPEED[dim]}Label`,
  );

/** Turn the shape by hand: the camera in 3D, the 4D turn with Shift. */
async function turnByHand(page, dim, dx, dy) {
  const before = view(await documentNow(page));
  if (dim === "4D") await page.keyboard.down("Shift");
  await page.mouse.move(150, 160);
  await page.mouse.down();
  await page.mouse.move(150 + dx, 160 + dy, { steps: 5 });
  await page.mouse.up();
  if (dim === "4D") await page.keyboard.up("Shift");
  const after = view(await documentNow(page));
  assert(!sameJson(before, after), `${dim}: the drag turned nothing`);
}

function assertSameView(actual, expected, where, turning = false) {
  const of = turning ? turnless : view;
  assert(
    sameJson(of(actual), of(expected)),
    `${where}: the view changed from ${JSON.stringify(of(expected))} to ${JSON.stringify(of(actual))}`,
  );
}

async function stepsInPlace(page, dim, targets = Object.keys(EDITS)) {
  for (const target of targets) {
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
  log(`${dim}: Undo and Redo leave the view alone in ${targets.join(", ")}`);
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
  await undoTwice(page);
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
  const moveW = async (value) => {
    await page.evaluate(() =>
      document.querySelector(".transform-btn:nth-of-type(2)").click(),
    );
    await set(page, w, value);
    await page.waitForTimeout(400);
  };
  await set(page, "#autoMotionToggle", false);
  await preset(page, "default");
  await moveW(0.4);
  await until(page, "points", (d) => d.fourD !== undefined, "made 4D");
  await set(page, "#fourDSliceToggle", true);
  await set(page, "#fourDSliceSlider", 0.2);
  await turnByHand(page, "4D", 35, 20);
  const solid = await documentNow(page);
  for (const [where, goOn, goBack] of [
    ["flat and back", () => {}, undo],
    [
      "flat, to another scene and back",
      () => preset(page, "menger"),
      undoTwice,
    ],
    ["flat, 4D again and back", () => moveW(0.3), undoTwice],
  ]) {
    await moveW(0);
    await until(page, "points", (d) => d.fourD === undefined, "made flat");
    await goOn();
    await goBack(page);
    await until(
      page,
      "points",
      (d) => sameJson(d.transforms, solid.transforms),
      `4D, ${where}`,
    );
    await page.waitForTimeout(400);
    assertSameView(await documentNow(page), solid, `4D, ${where}`);
  }
  await set(page, "#autoMotionToggle", true);
  log("4D: a scene made flat gets its 4D view back");
}

/** What the address says after `act`, once it is written no more. Ask for it
 * before `documentNow`, which makes the page save and keeps the address it
 * writes from the browser. */
async function addressAfter(page, act, where) {
  const before = await page.evaluate(READ_DOCUMENT);
  await act();
  const started = Date.now();
  let last = before;
  for (let still = 0; still < 5;) {
    assert(
      Date.now() - started < 30_000,
      `${where}: the address is not written`,
    );
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.waitForTimeout(200);
    const now = await page.evaluate(READ_DOCUMENT);
    const { camera } = now;
    assert(
      sameJson(now.transforms, before.transforms) ||
        !sameJson(turnless(now).camera, turnless(before).camera),
      `${where}: the scene got the view of the one before`,
    );
    still =
      camera && !sameJson(now, before) && sameJson(now, last) ? still + 1 : 0;
    last = now;
  }
  return last;
}

async function addressFollows(page, dim, scenes) {
  const drag = (dx, dy) => async () => {
    await page.mouse.move(150, 160);
    await page.mouse.down();
    await page.mouse.move(150 + dx, 160 + dy, { steps: 5 });
    await page.mouse.up();
  };
  const acts = {
    "a scene is chosen": () => set(page, "#presetSelect", scenes[1]),
    "a zoom": async () => {
      await page.mouse.move(150, 160);
      for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -240);
    },
    "a drag": drag(0, 30),
  };
  if (dim === "4D") {
    acts["the slice"] = () => set(page, "#fourDSliceSlider", 0.15);
    acts["the 4D turn"] = async () => {
      await page.keyboard.down("Shift");
      await drag(60, 0)();
      await page.keyboard.up("Shift");
    };
  }
  await click(page, "modePointsBtn");
  await preset(page, scenes[0]);
  // From here on the address has a view to compare with.
  await addressAfter(page, drag(0, 12), `${dim}, a first drag`);
  let address;
  for (const [what, act] of Object.entries(acts)) {
    const where = `${dim}, the address after ${what}`;
    address = await addressAfter(page, act, where);
    assertSameView(address, await documentNow(page), where, true);
  }
  await page.waitForTimeout(1_000);
  assert(
    sameJson(await page.evaluate(READ_DOCUMENT), address),
    `${dim}: automatic motion alone wrote the address`,
  );
  assert(
    !sameJson(view(await documentNow(page)), view(address)),
    `${dim}: there was no automatic motion`,
  );
  log(`${dim}: the address has the view on screen once that rests`);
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
  for (const [where, editOnTheWay] of [
    ["from the collection", false],
    ["from the collection, an edit undone on its way", true],
  ]) {
    await preset(page, scenes[1]);
    await click(page, "galleryBtn");
    const stillInPoints = await page.evaluate(async (editOnTheWay) => {
      document.querySelector(".gallery-card-load").click();
      if (!editOnTheWay) return true;
      await new Promise((done) => requestAnimationFrame(done));
      // A minimised page's save ends the edit in progress: the load first,
      // then the slider's.
      const save = () => window.dispatchEvent(new Event("pagehide"));
      save();
      const slider = document.getElementById("pointSizeSlider");
      slider.value = "2.75";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      save();
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true }),
      );
      return window.__surfaceState().mode === "points";
    }, editOnTheWay);
    assert(stillInPoints, `${dim}, ${where}: it had arrived already`);
    const opened = await until(
      page,
      "surface",
      (d) => sameJson(d.transforms, saved.transforms),
      `${dim}, ${where}`,
    );
    assertSameView(opened, saved, `${dim}, ${where}`);
    assert.equal(opened.pointSize, saved.pointSize, `${dim}, ${where}`);
  }
  log(`${dim}: a scene from the collection opens as it was saved`);
}

/** What the links name: three shapes with a point count and a view of their
 * own. */
async function makeLinks(page) {
  const links = {};
  for (const [i, [key, dim]] of [
    ["menger", "3D"],
    ["pentatope", "4D"],
    ["spiral", "3D"],
  ].entries()) {
    await preset(page, key);
    await set(page, "#numPointsSlider", 3 + i);
    if (dim === "4D") {
      await set(page, "#fourDSliceToggle", true);
      await set(page, "#fourDSliceSlider", 0.35);
    }
    await turnByHand(page, dim, 30 + 20 * i, 10);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    links[key] = {
      hash: await page.evaluate(() => location.hash),
      document: await page.evaluate(READ_DOCUMENT),
    };
  }
  return links;
}

/** Put another address over the one in this tab, as a visitor does. */
const paste = (page, hash) => page.goto(page.url().replace(/#.*/, "") + hash);

/** The scene has landed, and its document, the view included, is `expected`,
 * on screen and in the address, and stays that. */
async function assertShows(page, expected, where) {
  await page
    .waitForFunction(
      (count) =>
        document.getElementById("pointCount").textContent ===
        `${count.toLocaleString()} pts`,
      expected.numPoints,
      { polling: 100 },
    )
    .catch(async () => {
      const found = await page.evaluate(
        () => document.getElementById("pointCount").textContent,
      );
      assert.fail(`${where}: ${expected.numPoints} points, not "${found}"`);
    });
  const wrongIn = (found) =>
    Object.keys({ ...expected, ...found }).filter(
      (key) => !sameJson(found?.[key] ?? null, expected[key] ?? null),
    );
  const addressed = () => page.evaluate(READ_DOCUMENT);
  // The address is written a moment after the scene has landed.
  const deadline = Date.now() + 20_000;
  while (wrongIn(await addressed()).length > 0 && Date.now() < deadline)
    await page.waitForTimeout(100);
  await page.waitForTimeout(500);
  for (const [what, found] of [
    ["picture", await documentNow(page)],
    ["address", await addressed()],
  ]) {
    const only = (from) =>
      Object.fromEntries(wrongIn(found).map((key) => [key, from?.[key]]));
    assert.deepEqual(
      only(found),
      only(expected),
      `${where}: the ${what} differs`,
    );
  }
  assert.equal(await modeNow(page), expected.openIn ?? "points", where);
}

async function addresses() {
  const browser = await launchSurfaceBrowser(mode);
  try {
    const maker = await open(browser, "reduce");
    const links = await makeLinks(maker.page);
    await maker.context.close();

    const { page, errors } = await open(browser, "reduce");
    await page.evaluate(() => {
      window.__sameTab = true;
    });
    const first = await documentNow(page);
    // An address names no scene until something writes it: an edit, a link, a
    // view moved by hand, or the one reload of a first visit where the site sends
    // no isolation headers.
    const [address, reloaded] = await page.evaluate(() => [
      location.hash,
      performance.getEntriesByType("navigation")[0].type === "reload",
    ]);
    assert.equal(address !== "", reloaded, "the first address");

    await paste(page, links.pentatope.hash);
    await assertShows(page, links.pentatope.document, "a 4D link over 3D");
    await turnByHand(page, "4D", 25, -15);
    const left = { ...(await documentNow(page)), openIn: "solid" };
    await enter(page, "solid");
    await paste(page, links.menger.hash);
    await assertShows(page, links.menger.document, "a 3D link over 4D Solid");
    await paste(page, links.spiral.hash);
    await assertShows(page, links.spiral.document, "a 3D link over 3D");
    log(
      "links: each shows its scene in the same tab, and the address names it",
    );

    await page.goBack();
    await assertShows(page, links.menger.document, "Back to 3D");
    await turnByHand(page, "3D", 25, -15);
    // As it is written by itself a moment later, had the reads in between not
    // kept it from the browser.
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    const turned = await page.evaluate(READ_DOCUMENT);
    assert(
      !sameJson(view(turned), view(links.menger.document)),
      "the address has the turn by hand",
    );
    await page.evaluate(() => location.assign(location.href));
    await assertShows(page, turned, "its own address again");
    await page.goBack();
    await assertShows(page, left, "Back to 4D, turned by hand");
    await page.goBack();
    await assertShows(page, first, "Back to the first visit");
    await page.goForward();
    await assertShows(page, left, "Forward to 4D");
    log(
      "links: Back and Forward show every scene as it was left, in its renderer, its own address again",
    );

    await page.evaluate(
      (hashes) => {
        for (const hash of hashes) location.hash = hash;
      },
      ["menger", "pentatope", "spiral"].map((key) => links[key].hash),
    );
    await assertShows(page, links.spiral.document, "three links at once");
    for (const [hash, says] of [
      ["#about", ""],
      ["#v1=eyJ0cmFuc2Zvcm1z", "That link is damaged"],
    ]) {
      await paste(page, hash);
      await page.waitForTimeout(500);
      assert(
        sameJson(await documentNow(page), links.spiral.document),
        `${hash}: the scene stays`,
      );
      assert.equal(await page.evaluate(() => location.hash), hash);
      const toast = await page.evaluate(() => {
        const { classList, textContent } = document.getElementById("toast");
        return classList.contains("hidden") ? "" : textContent;
      });
      assert(says ? toast.includes(says) : !toast, `${hash}: said "${toast}"`);
    }
    log("links: the last of three stays, and an address without a scene waits");

    const entries = await page.evaluate(() => history.length);
    await set(page, "#pointSizeSlider", 2);
    await assertShows(
      page,
      { ...links.spiral.document, pointSize: 2 },
      "an edit",
    );
    assert.equal(await page.evaluate(() => history.length), entries, "entries");
    await undo(page);
    await assertShows(page, links.spiral.document, "Undo of the edit");
    await undo(page);
    await assertShows(page, links.pentatope.document, "Undo of the link");
    log("links: an edit adds no entry, and Undo goes back past the link");

    assert(await page.evaluate(() => window.__sameTab), "the page reloaded");
    assert.deepEqual(errors, [], "links: no page or shader errors");
  } finally {
    await browser.close();
  }
}

async function withoutTheWorker(browser, dim, scenes) {
  const { page, errors } = await open(
    browser,
    "no-preference",
    NO_CLOUD_WORKER,
  );
  await preset(page, scenes[0]);
  await stepsInPlace(page, dim, ["surface"]);
  await set(page, "#presetSelect", READY_MADE[dim]);
  await until(page, "surface", (d) => d.composedLook, `${dim}, ready-made`);
  assert.deepEqual(errors, [], `${dim}, no worker: no page or shader errors`);
  log(`${dim}: the same without the worker that computes the points`);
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
    await addressFollows(page, dim, scenes);
    await fromTheCollection(page, dim, scenes);
    assert.deepEqual(errors, [], `${dim}: no page or shader errors`);
    await page.context().close();
    await withoutTheWorker(browser, dim, scenes);
  } finally {
    await browser.close();
  }
}

await guardFreshDist({ url });
// Side by side, each in a browser of its own: on a software renderer one
// part's queued Surface work would hold up the others.
const parts = {
  "3D": () => restores("3D", ["menger", "spiral"]),
  "4D": () => restores("4D", ["pentatope", "sixteenCell"]),
  links: addresses,
};
await Promise.all(
  Object.keys(parts)
    .filter((part) => !only || only === part)
    .map((part) => parts[part]()),
);
log("PASS");
