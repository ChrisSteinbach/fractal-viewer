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
 * scripts/out/glass-controls/. Record: docs/rounded-glass.md.
 *
 *   lamps     Glass Pearls and Glass Cross Pearls (4D) with placed lights enter
 *             Glass without a warning, on WebGPU, as the same picture as without;
 *   light     Light Angle, Light Height, Ambient and Environment each change the
 *             picture and come back, last through a reload, and rest beside a
 *             reason in the studio and once no floor catches them;
 *   backdrop  the studio's sky and the scene's own, and Auto, which takes the
 *             palette that colors the glass, as Surface does;
 *   fog       Fog and Tint on the scene's own floor and glass, resting in the
 *             studio;
 *   focus     Depth of Field, sharp where a click picked and blurred elsewhere, a
 *             click on the backdrop, Esc, the distance and the way back;
 *   quality   Refinement for the rounded skin, Antialiasing for exact spheres;
 *   formula   the chain twist, a shape trap as color (one with a formula, one from
 *             a mesh) and as geometry on Mandelbox, Mandelbox Brick (4D) and
 *             Mandelbulb, still drawn from the formula, each resting beside the
 *             other;
 *   lift      the Depth lift moves a skin that is grown on points, and rests on a
 *             formula and on exact spheres with its value kept;
 *   previews  a drag with and without Quick previews.
 *
 * fog, focus, quality and formula also compare Save PNG, a turn in Surface and a
 * page that loads the scene anew with the picture on screen.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { documentNow, set } from "./lib/page-controls.mjs";
import {
  captureScene,
  compareFrames,
  loadPreset,
  openApp,
  openPanelSection,
  savePng,
  TOAST_RECORDER,
  waitDocument,
} from "./lib/sphere-inversion-gate.mjs";
import {
  launchSurfaceBrowser,
  pollSurfaceState,
} from "./lib/surface-browser-runner.mjs";
import { pickFocus, squareAround } from "./lib/surface-focus-gate.mjs";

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

/** The page darkens the edges of the view, and all of it under an open panel. A
 * saved picture has none of that. */
const UNDIMMED = () =>
  addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = "#vignette, #backdrop { display: none !important }";
    document.head.append(style);
  });

/** A page of its own on one scene, and what the checks do with it. */
async function open(preset, { antialias = false } = {}) {
  const { page, errors, context, consoleLines } = await openApp(browser, {
    url,
    // One sample a pixel is enough of exact glass, except for its own check.
    query: antialias ? "glassstate" : "glassstate&surfacesamples=1",
    // As on a phone, the open panel lies over the view without moving it.
    contextOptions: { viewport: { width: 640, height: 360 } },
    initScripts: [[TOAST_RECORDER], [UNDIMMED]],
  });
  const openPanel = async (open = true) => {
    const menu = page.locator("#menuToggle");
    const now = open ? "Open controls" : "Close controls";
    if ((await menu.getAttribute("aria-label")) === now) await menu.click();
  };
  await openPanel();
  await loadPreset(page, preset);
  const app = {
    page,
    preset,
    openPanel,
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
    shows: (id) =>
      page.evaluate(
        (id) => !document.getElementById(id).closest(".hidden"),
        id,
      ),
    /** Move a control that the panel offers, as a visitor would. */
    async set(id, value) {
      assert(await app.shows(id), `${preset}: #${id} is offered`);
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
     * only a `link` that asks for Glass keeps it. */
    async reload({ link = false } = {}) {
      if (link) {
        const scene = { ...(await documentNow(page)), openIn: "glass" };
        const [address] = page.url().split("#");
        const wire = Buffer.from(JSON.stringify(scene)).toString("base64url");
        await page.goto("about:blank");
        await page.goto(`${address}#v1=${wire}`);
      } else {
        // The address follows an edit after a moment.
        await page.waitForTimeout(600);
        await page.reload();
      }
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
    /** Save PNG at the size of the view. */
    async saved(name) {
      await openPanel();
      const { bytes } = await savePng(page, consoleLines, 1, timeout);
      writeFileSync(`${out}/${preset}-${name}.png`, bytes);
      return bytes;
    },
    /** Click what is to be sharp, and what the panel says then. */
    async pick(place) {
      await openPanel();
      const said = await pickFocus(page, place);
      await openPanel();
      return said;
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
  if ((await page.getAttribute("#modeGlassBtn", "aria-pressed")) !== "true")
    await app.mode("Glass");
  return app;
}

const same = async (a, b) => {
  const { sizeMismatch, maxDiff } = await compareFrames(blank, a, b);
  return !sizeMismatch && maxDiff === 0;
};
/** Mean difference over the picture, of 255. */
const moved = async (a, b) => (await compareFrames(blank, a, b)).meanDiff;

/** The same over a square around a place in it, from 0 to 1 across and down. */
const SQUARE = 31;
const movedAt = async (place, a, b) =>
  moved(
    await squareAround(blank, a, place, SQUARE),
    await squareAround(blank, b, place, SQUARE),
  );

/** Mean difference between neighboring pixels, of 255: the edges in a picture
 * and its grain. With `around`, the place near that one, from 0 to 1 across
 * and down, whose square has the most. */
const roughness = (png, around) =>
  blank.evaluate(
    async ([b64, around, side]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const { width, height } = image;
      const g = new OffscreenCanvas(width, height).getContext("2d");
      g.drawImage(image, 0, 0);
      const { data } = g.getImageData(0, 0, width, height);
      const step = (x, y) => {
        const i = 4 * (y * width + x);
        return Math.abs(data[i + 1] - data[i + 5]);
      };
      const over = (left, top, w, h) => {
        let sum = 0;
        for (let y = top; y < top + h; y++)
          for (let x = left; x < left + w; x++) sum += step(x, y);
        return sum / (w * h);
      };
      if (!around) return over(0, 0, width - 1, height);
      const [x, y] = [around[0] * width, around[1] * height].map(Math.floor);
      let best = null;
      for (let dx = -40; dx <= 40; dx += 4) {
        const rough = over(x + dx - (side >> 1), y - (side >> 1), side, side);
        if (!best || rough > best.rough)
          best = { rough, place: [(x + dx + 0.5) / width, around[1]] };
      }
      return best.place;
    },
    [png.toString("base64"), around, SQUARE],
  );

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

/** That a picture is still there in Save PNG, after a turn in Surface, and in
 * a page that loads the scene anew: by its `link` where entering Glass from the
 * points would frame the scene anew. */
async function lasts(app, name, picture, { link } = {}) {
  const by = async (what, png) => {
    const off = await moved(picture, png);
    assert(off < 1, `${app.preset}: ${name} ${what}: ${off}`);
  };
  await by("in Save PNG", await app.saved(`${name}-saved`));
  await app.mode("Surface");
  await app.mode("Glass");
  await by("after Surface", await app.picture(`${name}-after-surface`));
  await app.reload({ link });
  await by("after a reload", await app.picture(`${name}-reloaded`));
}

/** A skin grown on points and exact spheres, 3D and 4D. */
const SCENES = ["menger", "tesseract", "glassPearls", "glassPearls4"];
const exact = (preset) => preset.startsWith("glassPearls");

const checks = {
  /** Glass bends light where other renderers shade a hit, so it has no use
   * for placed lights. Asking for both used to end the session, and with it
   * WebGPU for the rest of the visit. The next scene's placed lights shine
   * again: a session that took itself for the glass before it never drew. */
  async lamps() {
    const pairs = { glassPearls: "menger", glassPearls4: "tesseract" };
    await each(Object.keys(pairs), async (preset) => {
      const app = await open(preset);
      const plain = await app.picture("plain-light");
      const placeLights = async () => {
        await app.mode("Points");
        await openPanelSection(app.page, "surfaceAuthoredLightingSection");
        await app.page.check("#surfaceRigEnabled");
        await waitDocument(app.page, (doc) => doc.surface?.lighting);
      };
      await placeLights();
      await app.mode("Glass");
      const lamps = await app.picture("placed-lights");
      const { probe } = await pollSurfaceState(app.page, "glass");
      assert.equal(probe.engine, "compute", preset);
      assert.equal(probe.opticsBackend, "sphereInversion", preset);
      assert.deepEqual(await app.page.evaluate(() => window.__toasts), []);
      assert(await same(plain, lamps), `${preset} is the same glass`);

      const next = pairs[preset];
      await app.mode("Points");
      await loadPreset(app.page, next);
      await placeLights();
      await app.mode("Surface");
      await app.settleSurface();
      const lit = (await pollSurfaceState(app.page, "surface")).probe;
      assert.equal(lit.engine, "compute", next);
      assert(lit.lightingVisibility, `${next} after ${preset} has its lights`);
      await app.close();
    });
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

  /** Fog and its tint: on the floor and over the glass. The studio has a haze
   * of its own instead. */
  async fog() {
    const ids = ["fogSlider", "fogTintColor", "fogTintStrength"];
    await each(SCENES, async (preset) => {
      const app = await open(preset);
      if (!exact(preset)) {
        assert.match(await app.rests(ids), /studio has its own sky and no fog/);
        await app.outdoors();
      }
      await app.set("fogSlider", 0);
      const clear = await app.picture("fog-none");
      await app.set("fogSlider", 2.5);
      const thick = await app.picture("fog-thick");
      const fogged = await moved(clear, thick);
      assert(fogged > 1, `${preset} stands in the fog: ${fogged}`);
      await app.set("fogTintColor", "#ff3010");
      await app.set("fogTintStrength", 1);
      const red = await app.picture("fog-red");
      const tinted = await moved(thick, red);
      assert(tinted > 1, `${preset} takes the fog's tint: ${tinted}`);
      await lasts(app, "fog", red);
      await app.set("fogTintStrength", 0);
      await app.set("fogSlider", 0);
      const back = await moved(clear, await app.picture("fog-none-again"));
      assert(back < 1, `${preset}: the fog lifts again: ${back}`);
      await app.close();
    });
  },

  /** Depth of Field: sharp at the shape's centre, at a place that a click on
   * the picture picks, and at a distance. */
  async focus() {
    const backdrop = [0.02, 0.02];
    await each(SCENES, async (preset) => {
      const app = await open(preset);
      const sharp = await app.picture("focus-off");
      // Two places on the floor with an edge between its tiles.
      const near = await roughness(sharp, [0.87, 0.93]);
      const far = await roughness(sharp, [0.87, 0.62]);
      await app.set("surfaceDepthOfFieldCheckbox", true);
      const centre = await app.picture("focus-centre");
      const by = await moved(sharp, centre);
      assert(by > 0.5, `${preset} is seen through a lens: ${by}`);
      for (const [place, other] of [
        [near, far],
        [far, near],
      ]) {
        const { waits, hint } = await app.pick(place);
        assert(!waits && hint.startsWith("The picked place"), hint);
        const picture = await app.picture(`focus-${place.join("-")}`);
        const here = await movedAt(place, sharp, picture);
        const there = await movedAt(other, sharp, picture);
        assert(
          there > 1 && there > 4 * here,
          `${preset}: sharp where it was picked (${here}), not elsewhere (${there})`,
        );
      }
      const { focus } = (await documentNow(app.page)).surface;
      const { waits, hint } = await app.pick(backdrop);
      assert(waits && hint.startsWith("Only backdrop"), `${preset}: ${hint}`);
      await app.page.keyboard.press("Escape");
      const pick = app.page.locator("#surfaceFocusPickBtn");
      assert.equal(await pick.getAttribute("aria-pressed"), "false", preset);
      assert.deepEqual((await documentNow(app.page)).surface.focus, focus);

      // Along the view to the place that was picked first.
      const distance = "surfaceFocusDistanceSliderNumber";
      const away = Number(await app.value(distance));
      await app.set(distance, away / 2);
      const nearer = await app.picture("focus-nearer");
      const blurred = await movedAt(far, sharp, nearer);
      assert(blurred > 1, `${preset}: the far floor blurs: ${blurred}`);
      await lasts(app, "focus", nearer);
      await openPanelSection(app.page, "surfaceDepthSection");
      await app.page.click("#surfaceFocusCentreBtn");
      const again = await moved(centre, await app.picture("focus-again"));
      assert(again < 1, `${preset}: sharp at the centre again: ${again}`);
      await app.close();
    });
  },

  /** How finely a finished picture is drawn. Rounded glass has samples of its
   * own; exact glass has Surface's antialiasing. */
  async quality() {
    await each(["menger", "tesseract"], async (preset) => {
      const app = await open(preset);
      const samples = () =>
        app.page.evaluate(() => window.__glassState().timing.samples);
      const usual = await app.picture("samples-usual");
      assert.equal(await samples(), 64, preset);
      await app.set("glassSamplesSlider", 4);
      const fine = await app.picture("samples-256");
      assert.equal(await samples(), 256, preset);
      await app.set("glassSamplesSlider", 0);
      const coarse = await app.picture("samples-16");
      assert.equal(await samples(), 16, preset);
      const grain = await moved(coarse, fine);
      const less = await moved(usual, fine);
      assert(grain > 1.3 * less && less > 0, `${preset}: ${grain}, ${less}`);
      await app.set("glassSamplesSlider", 4);
      assert(await same(fine, await app.picture("samples-again")), preset);
      await lasts(app, "samples", fine);
      assert.equal(await samples(), 256, `${preset} keeps its samples`);
      assert.equal((await documentNow(app.page)).glass.samples, 256);
      await app.close();
    });
    // Exact glass has Surface's own samples, which smooth its picture as well.
    await each(["glassPearls", "glassPearls4"], async (preset) => {
      const app = await open(preset, { antialias: true });
      await app.set("surfaceAntialiasSlider", 0);
      const plain = await app.picture("antialias-1");
      await app.set("surfaceAntialiasSlider", 2);
      const fine = await app.picture("antialias-4");
      const [rough, less] = [await roughness(plain), await roughness(fine)];
      assert(rough > 1.2 * less, `${preset}: ${rough}, ${less}`);
      await lasts(app, "antialias", fine);
      await app.close();
    });
  },

  /** What a scene may add to an escape-time chain or a Mandelbulb: a twist
   * between the steps of its orbit, or a shape that traps it, as a color and
   * on chains also as a part of the object. */
  async formula() {
    const presets = ["mandelboxClassic", "mandelboxBrick", "mandelbulbClassic"];
    await each(presets, async (preset) => {
      const app = await open(preset);
      const turn = "chainTwistRotationXSlider";
      const chain = preset !== "mandelbulbClassic";
      const changed = async (before, name) => {
        const picture = await app.picture(name);
        const by = await moved(before, picture);
        assert(by > 0.5, `${preset} shows ${name}: ${by}`);
        const { formula } = await app.page.evaluate(() =>
          window.__glassState(),
        );
        assert(formula, `${preset}: ${name} is drawn from the formula`);
        return picture;
      };
      await app.set("glassLook", "colored");
      await app.set("surfaceColorSource", "transform");
      const plain = await app.picture("formula");
      const isPlain = async (name) => {
        const by = await moved(plain, await app.picture(name));
        assert(by < 1, `${preset} is as it was, ${name}: ${by}`);
      };

      await app.set(turn, 0.6);
      let twisted = await changed(plain, "twist");
      assert.match(await app.rests(["surfaceTrapShape"]), /twist to zero/);
      assert.equal(
        await app.shows("chainTwistXWSlider"),
        preset === "mandelboxBrick",
        preset,
      );
      if (preset === "mandelboxBrick") {
        await app.set("chainTwistXWSlider", 0.5);
        twisted = await changed(twisted, "twist-w");
      }
      await lasts(app, "twist", twisted, { link: true });
      if (preset === "mandelboxBrick") await app.set("chainTwistXWSlider", 0);
      await app.set(turn, 0);
      await isPlain("twist-none");

      // The star is a mesh, the gear has a formula of its own.
      await app.set("surfaceTrapShape", "star");
      assert.match(await app.rests([turn]), /Choose None as the trap shape/);
      await isPlain("trap-unseen");
      await app.set("surfaceColorSource", "shapeTrap");
      const star = await changed(plain, "trap-star");
      await app.set("surfaceTrapScaleSlider", 2);
      await changed(star, "trap-star-large");
      await app.set("surfaceTrapShape", "gear");
      let trapped = await changed(star, "trap-gear");
      assert.equal(await app.shows("surfaceTrapGeometryCheckbox"), chain);
      if (chain) {
        await app.set("surfaceTrapGeometryCheckbox", true);
        trapped = await changed(trapped, "trap-gear-solid");
      }
      await lasts(app, "trap", trapped, { link: true });
      await app.set("surfaceTrapShape", "");
      await app.set("surfaceColorSource", "transform");
      await isPlain("trap-none");
      await app.close();
    });
  },

  /** The Depth lift moves plotted points, and a skin that is grown on them
   * follows. A formula has none; what was set for other renderers stays. */
  async lift() {
    await each(["menger", "tesseract"], async (preset) => {
      const app = await open(preset);
      const flat = await app.picture("lift-none");
      await app.set("depthLiftZSlider", 1);
      const by = await moved(flat, await app.picture("lift"));
      assert(by > 1, `${preset} is lifted: ${by}`);
      await app.set("depthLiftZSlider", 0);
      assert(await same(flat, await app.picture("lift-none-again")), preset);
      await app.close();
    });
    const formulas = ["mandelboxClassic", "mandelboxBrick"];
    await each([...formulas, "glassPearls", "glassPearls4"], async (preset) => {
      const app = await open(preset);
      const plain = await app.picture("unlifted");
      await app.mode("Points");
      await app.set("depthLiftZSlider", 1);
      await app.mode("Glass");
      const reason = await app.rests([
        "depthLiftZSlider",
        "depthLiftWSlider",
        "depthLiftInflateZSlider",
        "depthLiftInflateWSlider",
      ]);
      assert.match(reason, /drawn from a formula/);
      assert(await same(plain, await app.picture("unlifted-still")), preset);
      assert.equal(await app.value("depthLiftZSlider"), "1", preset);
      assert.equal((await documentNow(app.page)).depthLift.z, 1, preset);
      await app.close();
    });
  },

  /** Quick previews, or the last picture until the view stands still. */
  async previews() {
    await each(["menger", "tesseract"], async (preset) => {
      const app = await open(preset);
      const count = () =>
        app.page.evaluate(() => window.__glassState().previewCount);
      const turn = async () => {
        const before = await count();
        await app.page.mouse.move(200, 200);
        await app.page.mouse.down();
        for (let i = 1; i <= 12; i++) {
          await app.page.mouse.move(200 + 4 * i, 200);
          await app.page.waitForTimeout(16);
        }
        await app.page.mouse.up();
        await app.settle();
        return (await count()) - before;
      };
      const opening = await app.picture("previews-opening");
      await app.set("surfacePreviewToggle", true);
      await app.openPanel(false);
      const quick = await turn();
      assert(quick > 1, `${preset} follows the hand: ${quick}`);
      const turned = await app.picture("previews-on");
      assert((await moved(opening, turned)) > 1, `${preset} turned`);
      await app.set("surfacePreviewToggle", false);
      assert.equal(await turn(), 0, `${preset} holds its last picture`);
      const held = await app.picture("previews-off");
      assert((await moved(turned, held)) > 1, `${preset} turned at rest`);
      await app.set("surfacePreviewToggle", true);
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
