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
import { set } from "./lib/page-controls.mjs";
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
  const openPanel = async () => {
    const menu = page.locator("#menuToggle");
    if ((await menu.getAttribute("aria-label")) === "Open controls")
      await menu.click();
  };
  await openPanel();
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
    /** Move a control that the panel offers, as a visitor would. */
    async set(id, value) {
      assert(!(await page.isDisabled(`#${id}`)), `${preset}: #${id} is live`);
      await set(page, `#${id}`, value);
    },
    value: (id) => page.inputValue(`#${id}`),
    /** Whether all of these rest, and the text that they point at. */
    async rests(ids) {
      const texts = new Set();
      for (const id of ids) {
        const text = await page.evaluate((id) => {
          const el = document.getElementById(id);
          const shown = (el.getAttribute("aria-describedby") ?? "")
            .split(" ")
            .map((note) => document.getElementById(note))
            .filter((note) => note && !note.classList.contains("hidden"));
          return (
            el.disabled && shown.map((n) => n.textContent.trim()).join(" ")
          );
        }, id);
        assert(text, `${preset}: #${id} rests beside a reason`);
        texts.add(text);
      }
      return [...texts].join(" ");
    },
    /** Out of the studio, with a floor to stand on. */
    async outdoors() {
      await app.set("glassSurroundings", "scene");
      await app.set("floorEnabledCheckbox", true);
    },
    /** The same document in a page that has just loaded. The view may differ:
     * only a shared link keeps it. */
    async reload() {
      // The address follows an edit after a moment.
      await page.waitForTimeout(600);
      await page.reload();
      await page.waitForFunction(() => window.__glassState);
      await openPanel();
      if ((await page.getAttribute("#modeGlassBtn", "aria-pressed")) !== "true")
        await app.mode("Glass");
    },
    async settleSurface() {
      await page.waitForTimeout(300);
      const end = Date.now() + timeout;
      while (!(await pollSurfaceState(page, "surface")).settled) {
        assert(Date.now() < end, `${preset} never settled in Surface`);
        await page.waitForTimeout(100);
      }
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
/** Mean difference over the picture, of 255. */
const moved = async (a, b) => (await compareFrames(blank, a, b)).meanDiff;

/** The sky's color in the picture's top left corner. */
const corner = (png) =>
  blank.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const g = new OffscreenCanvas(1, 1).getContext("2d");
    g.drawImage(image, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString("base64"));
const near = (a, b, by = 2) => a.every((v, k) => Math.abs(v - b[k]) <= by);

/** Every scene on a page of its own, side by side on a real card. */
async function each(presets, run) {
  const list = [...presets];
  await Promise.all(
    Array.from({ length: mode === "sw" ? 1 : 4 }, async () => {
      while (list.length) await run(list.shift());
    }),
  );
}

/** A skin grown on points and exact spheres, 3D and 4D. */
const SCENES = ["menger", "tesseract", "glassPearls", "glassPearls4"];
const exact = (preset) => preset.startsWith("glassPearls");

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

  /** The scene's one light. It falls on the floor and in the shadows, so with
   * no floor there is nothing for it to do. */
  async light() {
    const rows = {
      surfaceLightAzimuthSlider: -40,
      surfaceLightElevationSlider: 15,
      surfaceAmbientSlider: 0.8,
      surfaceEnvLightSlider: 1,
    };
    await each(SCENES, async (preset) => {
      const app = await open(preset);
      if (!exact(preset)) {
        const reason = await app.rests(Object.keys(rows));
        assert.match(reason, /studio has its own light/);
        await app.outdoors();
      }
      const before = await app.picture("light");
      for (const [id, value] of Object.entries(rows)) {
        const was = await app.value(id);
        await app.set(id, value);
        const by = await moved(before, await app.picture(id));
        assert(by > 0.05, `${preset} answers to #${id}: ${by}`);
        await app.set(id, was);
      }
      assert(await same(before, await app.picture("light-back")), preset);
      await app.set("surfaceLightAzimuthSlider", -40);
      const turned = await app.picture("light-turned");
      await app.reload();
      const by = await moved(turned, await app.picture("light-reloaded"));
      assert(by < 0.5, `${preset} keeps its light through a reload: ${by}`);
      await app.set("floorEnabledCheckbox", false);
      assert.match(await app.rests(Object.keys(rows)), /Nothing here catches/);
      await app.close();
    });
  },

  /** The scene's backdrop, which rests in the studio. Auto follows the palette
   * that colors the glass, and Surface's own sky where Surface colors it. */
  async backdrop() {
    const sources = {
      menger: "glassColorSource",
      tesseract: "glassColorSource",
      mandelboxClassic: "surfaceColorSource",
      mandelboxBrick: "surfaceColorSource",
    };
    await each(Object.keys(sources), async (preset) => {
      const app = await open(preset);
      const reason = await app.rests(["background", "backgroundShape"]);
      assert.match(reason, /studio has its own sky/);
      const studio = await corner(await app.picture("sky-studio"));
      await app.set("glassLook", "colored");
      await app.outdoors();
      await app.set("background", "dark");
      const dark = await corner(await app.picture("sky-dark"));
      assert(!near(studio, dark, 20), `${preset} leaves the studio's sky`);
      await app.set("background", "auto");
      await app.set(sources[preset], "transform");
      const plain = await corner(await app.picture("sky-auto-plain"));
      assert(near(plain, dark), `${preset}: no palette, no color: ${plain}`);
      await app.set(sources[preset], "rings");
      const ringed = await corner(await app.picture("sky-auto-rings"));
      assert(!near(ringed, dark, 6), `${preset}: Auto took the palette`);
      await app.mode("Surface");
      await app.settleSurface();
      const surface = await corner(await captureScene(app.page));
      assert(near(ringed, surface), `${preset}: ${ringed} is ${surface}`);
      await app.mode("Glass");
      await app.set("background", "custom");
      await app.set("backgroundTop", "#204080");
      const custom = await app.picture("sky-custom");
      assert(!near(await corner(custom), ringed, 6), `${preset}: custom sky`);
      await app.set("glassSurroundings", "studio");
      assert(near(await corner(await app.picture("sky-back")), studio), preset);
      await app.set("glassSurroundings", "scene");
      const again = await app.picture("sky-custom-again");
      assert(near(await corner(again), await corner(custom)), preset);
      await app.reload();
      const reloaded = await corner(await app.picture("sky-reloaded"));
      assert(near(reloaded, await corner(custom)), `${preset}: ${reloaded}`);
      await app.close();
    });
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
