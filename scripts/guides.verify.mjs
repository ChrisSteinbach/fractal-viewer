#!/usr/bin/env node
/** Built-app gate for the guides around the cloud in Points, 3D and 4D: which
 * ones `src/app/guides.ts` decides on is unit-tested; here it is whether
 * `main.ts` asks it whenever something changes, and whether the canvas shows
 * them.
 *
 *   1. A 3D preset has a box for each map. A polytope among the 4D ones has its
 *      wireframe instead, a sphairahedron the lines of its spheres and walls,
 *      and any other 4D preset has neither.
 *   2. The wireframe fits the cloud on all four sides, also after the shape was
 *      turned by hand, in three dimensions and in the fourth.
 *   3. Both are still there after a small edit, its Undo and its Redo, after
 *      Undo and Redo across another scene, after a visit to Flame, and for
 *      whoever opens the link.
 *   4. "Show guides" switches them off and on, with the grid.
 *
 * What is drawn is read off the WebGL calls of a frame, so a software renderer
 * will do.
 *
 *   npm run build && npm run preview &
 *   node scripts/guides.verify.mjs [--mode=sw|x11::0] [--url=...]
 */
import assert from "node:assert/strict";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { click, documentNow, set, until } from "./lib/page-controls.mjs";
import { decodePng } from "./lib/pattern-release-artifacts.mjs";
import { openApp, sameJson } from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const started = Date.now();
const log = (line) =>
  console.log(
    `[guides] ${((Date.now() - started) / 1000).toFixed(0)} s ${line}`,
  );

/** A box is the twelve edges of a cube, two points each. */
const BOX = 24;
/** And so are the edges of a wireframe. */
const WIREFRAME = {
  pentatope: 20,
  tesseract: 64,
  sixteenCell: 48,
  twentyFourCell: 192,
  duoprism: 36,
};
const NOTHING = { boxes: 0, wireframe: 0, others: 0 };

/** Writes down how many points each line drawing of a frame has, and can leave
 * drawings out: a wireframe by its number of points, or the cloud. */
const WATCH_DRAWING = () => {
  let time = null;
  window.__leaveOut = null;
  const draw = WebGL2RenderingContext.prototype.drawArrays;
  WebGL2RenderingContext.prototype.drawArrays = function (mode, first, count) {
    if (document.timeline.currentTime !== time) {
      time = document.timeline.currentTime;
      window.__drawn = [];
    }
    if (mode === this.LINES) window.__drawn.push(count);
    const kind = mode === this.POINTS ? "cloud" : count;
    if (kind !== window.__leaveOut) draw.call(this, mode, first, count);
  };
};

async function open(browser, hash = "") {
  const app = await openApp(browser, {
    url,
    hash,
    contextOptions: {
      viewport: { width: 640, height: 480 },
      reducedMotion: "reduce",
    },
    initScripts: [[WATCH_DRAWING]],
  });
  app.page.setDefaultTimeout(20_000);
  // The panel would lie over the picture. Its controls work all the same.
  await app.page.addStyleTag({
    content:
      "body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }",
  });
  return app;
}

/** The line drawings of a new frame. */
const newFrame = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        window.__drawn = null;
        window.dispatchEvent(new Event("resize"));
        const look = () =>
          window.__drawn
            ? setTimeout(() => done(window.__drawn))
            : requestAnimationFrame(look);
        requestAnimationFrame(look);
      }),
  );

/** Wait until the canvas shows these guides: the number of boxes, the points of
 * the wireframe, and whether there are others (the grid and the axes). */
async function shows(page, when, { boxes = 0, wireframe = 0, others = 2 }) {
  let seen;
  for (let i = 0; i < 100; i++) {
    const lines = await newFrame(page);
    const isBox = (points) => points === BOX;
    const isWireframe = (points) => Object.values(WIREFRAME).includes(points);
    seen = {
      boxes: lines.filter(isBox).length,
      wireframe: lines.filter(isWireframe).reduce((a, b) => a + b, 0),
      others: lines.filter((n) => !isBox(n) && !isWireframe(n)).length,
    };
    if (sameJson(seen, { boxes, wireframe, others })) {
      log(`ok: ${when}`);
      return;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`${when}: the canvas shows ${JSON.stringify(seen)}`);
}

/** Load a preset, or take the last map out. Reading the document ends the edit:
 * two at this speed would be one step for Undo. */
async function load(page, preset) {
  await set(page, "#presetSelect", preset);
  await documentNow(page);
}
async function removeMap(page) {
  await click(page, "removeBtn");
  await documentNow(page);
}
const undo = (page) => page.keyboard.press("Control+z");
const redo = (page) => page.keyboard.press("Control+Shift+z");

async function turnByHand(page, key) {
  if (key) await page.keyboard.down(key);
  await page.mouse.move(200, 240);
  await page.mouse.down();
  await page.mouse.move(290, 280, { steps: 5 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}

async function picture(page, leaveOut) {
  await page.evaluate((what) => {
    window.__leaveOut = what;
  }, leaveOut);
  await newFrame(page);
  return decodePng(page, await page.screenshot());
}

/** The box around what differs between two pictures: left, top, right and
 * bottom, in pixels. */
function boxOfChange(a, b) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.width * a.height; i++) {
    let change = 0;
    for (let c = 0; c < 3; c++)
      change += Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]);
    if (change < 10) continue;
    const x = i % a.width;
    const y = Math.floor(i / a.width);
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

/** The cloud stays inside its wireframe and reaches it on all four sides, but
 * for the last few points, which are few and faint at a corner. */
async function fits(page, when, points) {
  const whole = await picture(page, null);
  const lines = boxOfChange(whole, await picture(page, points));
  const cloud = boxOfChange(whole, await picture(page, "cloud"));
  await picture(page, null);
  const where = `${when}: wireframe ${lines.join()}, cloud ${cloud.join()}`;
  const size = Math.max(lines[2] - lines[0], lines[3] - lines[1]);
  assert(size > 200, where);
  lines.forEach((edge, side) => {
    const short = side < 2 ? cloud[side] - edge : edge - cloud[side];
    assert(short >= -3 && short <= 0.05 * size, where);
  });
  log(`ok: ${where}`);
}

async function run(browser, name, steps) {
  const app = await open(browser);
  try {
    await steps(app.page);
    assert.deepEqual(app.errors, []);
    return null;
  } catch (error) {
    return `${name}: ${String(error.message ?? error).split("\n")[0]}`;
  } finally {
    await app.context.close();
  }
}

/** Whoever opens the link in a browser of their own sees the same. */
async function sharedLink(browser, page, when, expected) {
  const scene = JSON.stringify(await documentNow(page));
  const link = `#v1=${Buffer.from(scene).toString("base64url")}`;
  const other = await open(browser, link);
  try {
    await shows(other.page, when, expected);
  } finally {
    await other.context.close();
  }
}

/** What holds in both dimensions: `scene` is a preset with these guides, and
 * one of its maps less gives `edited`. */
async function staysWithTheScene(browser, page, scene, guides, edited) {
  await load(page, scene);
  await shows(page, scene, guides);
  await removeMap(page);
  await shows(page, `${scene}, one map taken out`, edited);
  await undo(page);
  await shows(page, `${scene}, that undone`, guides);
  await redo(page);
  await shows(page, `${scene}, and done again`, edited);
  await undo(page);
  await shows(page, `${scene}, and undone`, guides);

  await click(page, "modeFlameBtn");
  await until(page, "flame", () => true, "entering Flame");
  await click(page, "modePointsBtn");
  await shows(page, `${scene}, back from Flame`, guides);

  await set(page, "#showGuides", false);
  await shows(page, `${scene}, "Show guides" off`, NOTHING);
  await set(page, "#showGuides", true);
  await shows(page, `${scene}, "Show guides" on`, guides);

  await sharedLink(browser, page, `${scene}, from its link`, guides);
}

guardFreshDist();
const browser = await launchSurfaceBrowser(args.get("mode") ?? "sw");
const failures = (
  await Promise.all([
    run(browser, "3D", async (page) => {
      await staysWithTheScene(
        browser,
        page,
        "menger",
        { boxes: 20 },
        { boxes: 19 },
      );
      // Its spheres are one drawing, its walls no lines.
      await load(page, "sphairaOrb");
      await click(page, "modePointsBtn");
      await shows(page, "a 3D sphairahedron", { others: 3 });
      await load(page, "menger");
      await shows(page, "the Menger sponge after it", { boxes: 20 });
    }),
    run(browser, "4D", async (page) => {
      const wireframe = WIREFRAME.pentatope;
      await staysWithTheScene(
        browser,
        page,
        "pentatope",
        { wireframe },
        { wireframe },
      );
      await load(page, "sphairaOrb4");
      await click(page, "modePointsBtn");
      await shows(page, "a 4D sphairahedron", { others: 3 });
      await undo(page);
      await shows(page, "the Pentatope after it", { wireframe });
    }),
    run(browser, "4D presets", async (page) => {
      for (const [preset, wireframe] of Object.entries(WIREFRAME)) {
        await load(page, preset);
        await shows(page, preset, { wireframe });
      }
      const wireframe = WIREFRAME.duoprism;
      await set(page, "#symmetryOrderSlider", 3);
      await shows(page, "the Duoprism in a kaleidoscope", {});
      await undo(page);
      await shows(page, "that undone", { wireframe });
      await load(page, "doubleRotation");
      await shows(page, "a 4D preset of another kind", {});
      await load(page, "menger");
      await shows(page, "a 3D one", { boxes: 20 });
      await undo(page);
      await undo(page);
      await shows(page, "two Undos later", { wireframe });
    }),
    run(browser, "the wireframe's place", async (page) => {
      await load(page, "tesseract");
      const points = WIREFRAME.tesseract;
      await shows(page, "Tesseract", { wireframe: points });
      await fits(page, "as it comes", points);
      await turnByHand(page);
      await fits(page, "turned by hand", points);
      await turnByHand(page, "Shift");
      await fits(page, "turned in the fourth dimension", points);
    }),
  ])
).filter((failure) => failure !== null);
await browser.close();
for (const failure of failures) log(`FAIL ${failure}`);
log(failures.length === 0 ? "PASS" : "FAILED");
process.exit(failures.length === 0 ? 0 : 1);
