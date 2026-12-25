#!/usr/bin/env node
/** Built-app gate for the ready-made scenes, the preset menu's first group
 * (record: docs/surface-real-light.md; module:
 * src/app/surface-lighting-starters.ts).
 *
 * It chooses each one from the menu, 3D and 4D, and checks that:
 *   1. it opens in Surface, in real light, exactly as authored: shape, look,
 *      camera and 4D turn;
 *   2. it finishes a picture that is not blank, and then holds still;
 *   3. the preset chosen after it arrives as on a fresh visit, in the document
 *      and in the backdrop on screen;
 *   4. Undo brings it back whole;
 *   5. a screen taller than wide gets the camera made for it;
 *   6. a scene with something to try says so once it has opened, and in the
 *      snow crystal another slice is another picture.
 *
 * On SwiftShader (`--mode=sw`), where a picture in real light takes minutes, it
 * leaves the pictures out and checks instead that without WebGPU
 * (`?surfacegl`) the scenes open in the ordinary light, or say why they
 * cannot. That half never runs on a real card: the 4D WebGL tracer has
 * page-faulted an AMD driver (docs/surface-glsl-tracers.md).
 *
 *   npm run build && npm run preview &
 *   node scripts/ready-made-scenes.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=<id>]
 *
 * Frames land in scripts/out/ready-made-scenes/ for eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";
import { guardFreshDist, REPO_ROOT } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { click, modeNow, set } from "./lib/page-controls.mjs";
import {
  captureScene,
  decodeDocumentHash,
  differingFraction,
  imageContent,
  loadPreset,
  near,
  openApp,
  openPanelSection,
  READ_DOCUMENT,
  sameJson,
  TOAST_RECORDER,
  waitDocument,
  waitSettled,
} from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode", "timeout", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const settle = Number(args.get("timeout") ?? 120_000);
const only = args.get("only");
const out = "scripts/out/ready-made-scenes";
const software = mode === "sw";
const WIDE = { width: 960, height: 540 };
const TALL = { width: 390, height: 844 };
/** What the next preset is: one of the scene's own dimension, because leaving
 * 4D resets the 4D view and staying in it does not. */
const NEXT = { false: "menger", true: "pentatope" };
const log = (line) => console.log(`[ready-made-scenes] ${line}`);

/** The scenes as the app authors them, as saved documents. */
async function authored() {
  const result = await build({
    stdin: {
      contents: `import { createSurfaceLightingStarter, SURFACE_LIGHTING_STARTERS, surfaceLightingStarterTip, surfaceLightingStarterValue } from "./src/app/surface-lighting-starters.ts";
        import { encodeLink, encodeScene } from "./src/app/persist.ts";
        export default SURFACE_LIGHTING_STARTERS.map(({ id, label }) => ({
          id, label, value: surfaceLightingStarterValue(id), tip: surfaceLightingStarterTip(id),
          wide: encodeScene(createSurfaceLightingStarter(id)),
          tall: encodeScene(createSurfaceLightingStarter(id, true)),
          link: encodeLink({ scene: createSurfaceLightingStarter(id), renderMode: "surface" }),
        }));`,
      resolveDir: REPO_ROOT,
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`
  );
  return module.default.map((scene) => ({
    ...scene,
    wide: decodeDocumentHash(`#${scene.wide}`),
    tall: decodeDocumentHash(`#${scene.tall}`),
  }));
}

function assertAuthored(actual, expected, where) {
  const { camera, fourD, ...look } = actual;
  const { camera: wantCamera, fourD: want4d, ...wantLook } = expected;
  for (const key of new Set([...Object.keys(look), ...Object.keys(wantLook)]))
    assert(sameJson(look[key], wantLook[key]), `${where}: ${key} as authored`);
  assert(near(camera, wantCamera), `${where}: the camera as authored`);
  assert(near(fourD ?? null, want4d ?? null), `${where}: the 4D turn`);
}

/** The document a visitor would share now, with the live view in it. */
async function documentNow(page) {
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  return page.evaluate(READ_DOCUMENT);
}

/** The backdrop's colors, from the left edge where no shape reaches. */
async function backdrop(page) {
  const png = await captureScene(page);
  return page.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const g = canvas.getContext("2d");
    g.drawImage(image, 0, 0);
    return [2, image.height - 3].map((y) => [
      ...g.getImageData(2, y, 1, 1).data.slice(0, 3),
    ]);
  }, png.toString("base64"));
}

const without = ({ camera: _camera, fourD: _fourD, ...document }) => document;

/** What a fresh visit makes of the preset chosen next. */
async function freshVisit(browser, preset) {
  const app = await openApp(browser, {
    url,
    contextOptions: { viewport: WIDE },
  });
  try {
    await loadPreset(app.page, preset);
    await app.page.waitForTimeout(1_500);
    return {
      document: without(await documentNow(app.page)),
      backdrop: await backdrop(app.page),
    };
  } finally {
    await app.context.close();
  }
}

/** A small screen starts with the panel closed. */
async function openPanel(page) {
  const toggle = page.locator("#menuToggle");
  if ((await toggle.getAttribute("aria-label")) === "Open controls")
    await toggle.click();
}

async function choose(page, scene, expected) {
  await openPanel(page);
  await loadPreset(page, scene.value);
  await page.waitForFunction(
    () => window.__surfaceState().mode === "surface",
    undefined,
    { timeout: 60_000 },
  );
  await waitDocument(page, (document) => document.composedLook === true);
  assertAuthored(await documentNow(page), expected, scene.id);
}

/** The slice the scene opened on and the one its slider goes to next are two
 * pictures of one document. Undo has left the page in Points. */
async function anotherSlice(page, scene) {
  await click(page, "modeSurfaceBtn");
  const first = await finished(page, scene);
  await openPanelSection(page, "viewControls");
  await set(page, "#fourDSliceSlider", -0.6);
  const second = await finished(page, scene, "-another-slice");
  const changed = await differingFraction(page, first, second);
  assert(
    changed > 0.1,
    `${scene.id}: another slice is another picture (${changed.toFixed(3)})`,
  );
}

async function finished(page, scene, suffix = "") {
  await page.waitForTimeout(500);
  const done = await waitSettled(page, settle);
  assert(done.ok, `${scene.id}${suffix}: finished`);
  assert.equal(await modeNow(page), "surface", `${scene.id}${suffix}`);
  return captureScene(page, `${out}/${scene.id}${suffix}.png`);
}

async function wide(browser, scene, fresh) {
  const { context, page, errors } = await openApp(browser, {
    url,
    contextOptions: { viewport: WIDE },
    initScripts: [[TOAST_RECORDER]],
  });
  try {
    const started = Date.now();
    await choose(page, scene, scene.wide);
    let seconds = "";
    if (!software) {
      const done = await waitSettled(page, settle);
      assert(done.ok, `${scene.id}: finished (${JSON.stringify(done.state)})`);
      seconds = `, finished in ${((Date.now() - started) / 1000 - 1).toFixed(1)} s`;
      assert.equal(done.state.backend.software, false);
      assert.equal(done.state.realLight, 1, `${scene.id}: in real light`);
      const png = await captureScene(page, `${out}/${scene.id}.png`);
      const { distinctColors, lumaStd } = await imageContent(page, png);
      assert(
        distinctColors > 150 && lumaStd > 8,
        `${scene.id}: a picture (${distinctColors} colors, ${lumaStd.toFixed(1)})`,
      );
      const before = await documentNow(page);
      await page.waitForTimeout(1_000);
      assert(
        sameJson(await documentNow(page), before) &&
          (await page.evaluate(() => window.__surfaceState().settled)),
        `${scene.id}: nothing moves once it is finished`,
      );
      const said = await page.evaluate(() => window.__toasts);
      assert.deepEqual(said, scene.tip ? [scene.tip] : [], `${scene.id}: tip`);
    }

    await loadPreset(page, NEXT[scene.wide.fourD !== undefined]);
    await page.waitForTimeout(1_500);
    const next = without(await documentNow(page));
    for (const key of Object.keys({ ...next, ...fresh.document }))
      assert(
        sameJson(next[key], fresh.document[key]),
        `after ${scene.id}: the next preset's ${key} is a fresh visit's`,
      );
    assert.deepEqual(
      await backdrop(page),
      fresh.backdrop,
      `after ${scene.id}: the next preset's backdrop on screen`,
    );

    await page.click("#undoBtn");
    await waitDocument(page, (document) => document.composedLook === true);
    await page.waitForTimeout(500);
    assertAuthored(await documentNow(page), scene.wide, `undo to ${scene.id}`);
    if (!software && scene.tip) await anotherSlice(page, scene);
    assert.deepEqual(errors, [], `${scene.id}: no page or shader errors`);
    return seconds;
  } finally {
    await context.close();
  }
}

async function tall(browser, scene) {
  const { context, page, errors } = await openApp(browser, {
    url,
    contextOptions: { viewport: TALL },
  });
  try {
    await choose(page, scene, scene.tall);
    if (!software) {
      const done = await waitSettled(page, settle);
      assert(done.ok, `${scene.id}, tall: finished`);
      assert.equal(done.state.realLight, 1, `${scene.id}, tall: in real light`);
      // An open panel dims the picture behind it on a phone.
      await page.click("#menuToggle");
      await page.waitForTimeout(400);
      await captureScene(page, `${out}/${scene.id}-tall.png`);
    }
    assert.deepEqual(errors, [], `${scene.id}, tall: no errors`);
  } finally {
    await context.close();
  }
}

/** A browser that has WebGPU and no graphics card behind it, which a page only
 * learns by asking. */
const NO_ADAPTER = () => {
  if (window.GPU) GPU.prototype.requestAdapter = () => Promise.resolve(null);
};

/** Opens the app without WebGPU, has `open` bring a scene, and returns the
 * renderer that is on screen then and what was said. A link comes to a page
 * that does not know yet: it opens Surface and learns there. */
async function plainVisit(browser, hash, open) {
  const { context, page } = await openApp(browser, {
    url,
    hash,
    query: hash ? "" : "surfacegl",
    contextOptions: { viewport: { width: 240, height: 150 } },
    initScripts: [[TOAST_RECORDER], ...(hash ? [[NO_ADAPTER]] : [])],
  });
  try {
    await open(page);
    await page.waitForFunction(
      () =>
        window.__surfaceState().mode === "surface" || window.__toasts.length,
      undefined,
      { timeout: 60_000 },
    );
    const shown = await modeNow(page);
    const said = await page.evaluate(() => window.__toasts);
    const document = await waitDocument(page, (d) => d.composedLook === true);
    assert(document.surface.realLight, "real light stays saved");
    if (shown === "points") {
      assert.equal(said.length, 1, `one reason: ${said.join(" / ")}`);
      assert.match(said[0], /WebGPU/, "says why");
    }
    return { page, context, shown, said };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/** Without WebGPU: in the ordinary light, or the reason it stays in Points.
 * WebGL cannot draw the 4D ones, and would take many minutes over two others:
 * it begins when Surface is pressed, and a link to them says the same. Only one
 * is started, because a software renderer is not done with the tree when the
 * next page has to open. */
async function withoutWebgpu(browser, scene) {
  const slow = ["mandelbox-citadel", "christmas-tree"].includes(scene.id);
  const visit = await plainVisit(browser, "", async (page) => {
    await openPanel(page);
    await loadPreset(page, scene.value);
  });
  const stays = slow || scene.wide.fourD !== undefined;
  assert.equal(visit.shown, stays ? "points" : "surface", scene.id);
  if (scene.id === "mandelbox-citadel") {
    await click(visit.page, "modeSurfaceBtn");
    await visit.page.waitForFunction(
      () => window.__surfaceState().mode === "surface",
    );
    await visit.page.waitForTimeout(500);
    assert.equal(await modeNow(visit.page), "surface", "pressed, it starts");
  }
  await visit.context.close();
  if (slow) {
    const linked = await plainVisit(browser, `#${scene.link}`, () => {});
    await linked.context.close();
    assert.equal(linked.shown, "points", `a link to ${scene.id}`);
    assert.equal(
      linked.said[0],
      `This link asks for Surface. ${visit.said[0]}`,
    );
  }
  return stays ? `stays in Points: “${visit.said[0]}”` : "opens";
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const scenes = (await authored()).filter(({ id }) => !only || id === only);
assert(scenes.length > 0, `no ready-made scene called ${only}`);
const browser = await launchSurfaceBrowser(mode);
try {
  const fresh = {};
  for (const [nonFlat, preset] of Object.entries(NEXT))
    fresh[nonFlat] = await freshVisit(browser, preset);
  for (const scene of scenes) {
    const seconds = await wide(
      browser,
      scene,
      fresh[scene.wide.fourD !== undefined],
    );
    await tall(browser, scene);
    const plain = software ? `, ${await withoutWebgpu(browser, scene)}` : "";
    log(`${scene.id}: ok${seconds}${plain}`);
  }
  log(software ? "PASS (documents only; --mode=x11::0 for all)" : "PASS");
} finally {
  await browser.close();
}
