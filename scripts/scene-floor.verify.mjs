#!/usr/bin/env node
/** Built-app gate for the scene's one floor (state.ts's SceneFloor; record:
 * docs/modules/app-document-ui.md's `state` entry and docs/rounded-glass.md).
 *
 * In 3D (Menger Sponge) and native 4D (Hyper-Menger Sponge) it checks that:
 * Glass opens on the studio floor, with the Floor section disabled beside
 * its reason; a floor authored in Solid's Floor section is the floor Solid,
 * Surface and Glass ("This scene's own") are each handed, read off each
 * renderer's own input, not the panel; switching Glass to Sealed keeps the
 * surroundings and the floor; an edit from Glass reaches both document
 * blocks; and a copied link reloads that floor into all three views. A
 * hand-made link with two different saved floors (the shape of a link
 * saved before the floors were joined) keeps each view's own floor, says so
 * beside the rows, and the next edit joins them on the viewed floor.
 *
 *   npm run build && npm run preview &
 *   node scripts/scene-floor.verify.mjs [--mode=sw|x11::0] [--url=...]
 *
 * Frames land in scripts/out/scene-floor/ for eyeballing.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import {
  captureScene,
  CLIPBOARD_STUB,
  copyLink,
  decodeDocumentHash,
  differingFraction,
  loadPreset,
  openApp,
  openPanelSection,
  READ_DOCUMENT,
  waitDocument,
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
const timeout = Number(args.get("timeout") ?? 300_000);
const viewport = { width: 480, height: 320 };
const options = {
  url,
  query: "glassstate&surfacesamples=1",
  contextOptions: { viewport },
  initScripts: [[CLIPBOARD_STUB]],
};
const out = "scripts/out/scene-floor";

/** The floor authored in Solid, as the document spells it. */
const AUTHORED = {
  enabled: true,
  pattern: "pentagrid",
  tileScale: 1.2,
  emission: 0.8,
  pentagrid: { palette: "moss" },
  tie: true,
};
/** The same floor as a renderer receives it (pattern code 2 = Penrose). */
const DRAWN = { pattern: 2, tileScale: 1.2, emission: 0.8, palette: "moss" };
/** GLASS_STUDIO, the approved studio floor. */
const STUDIO = { pattern: 1, tileScale: 0.64, emission: 1.4 };

const log = (...line) => console.log("[scene-floor.verify]", ...line);

/** Each document block's floor in one shape: Solid's, and Surface's (the
 * one Glass reads). */
function documentFloors(doc) {
  const floor = (block, enabled) => ({
    enabled,
    pattern: block.floorPattern,
    tileScale: block.floorTileScale,
    emission: block.floorEmission,
    pentagrid: block.floorPentagrid ?? null,
    tie: block.floorPaletteTie === true,
  });
  return {
    solid: floor(doc.solid, doc.solid.floorEnabled),
    surface: floor(doc.surface, doc.groundPlane === true),
  };
}

function sameFloor(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

async function panel(page) {
  const button = page.locator("#menuToggle");
  if ((await button.getAttribute("aria-label")) === "Open controls") {
    await button.click();
  }
}

async function slide(page, id, value) {
  await page.locator("#" + id).evaluate((el, n) => {
    el.value = String(n);
    for (const type of ["input", "change"])
      el.dispatchEvent(new Event(type, { bubbles: true }));
  }, value);
}

/** Click a mode button once the app enables it, and wait for the mode. */
async function enterMode(page, renderMode) {
  const button = `#mode${renderMode[0].toUpperCase()}${renderMode.slice(1)}Btn`;
  await page.waitForFunction(
    (selector) => {
      const b = document.querySelector(selector);
      return b && !b.disabled && b.getAttribute("aria-disabled") !== "true";
    },
    button,
    { timeout: 60_000, polling: 200 },
  );
  await page.click(button);
  await page.waitForFunction(
    (wanted) => window.__surfaceState().mode === wanted,
    renderMode,
    { timeout: 60_000 },
  );
}

/** Wait for a settled Glass picture newer than `after`. */
async function settleGlass(page, after = -1) {
  await page.waitForFunction(
    (rev) => {
      const glass = window.__glassState();
      return glass.mode === "glass" && glass.settled && glass.revision > rev;
    },
    after,
    { timeout },
  );
  const glass = await page.evaluate(() => window.__glassState());
  if (mode !== "sw") assert.equal(glass.software, false, glass.adapter);
  return glass;
}

/** A renderer's received floor against the drawn expectation. */
function assertDrawn(floor, expected, where) {
  assert(floor, `${where}: a floor is drawn`);
  assert.equal(floor.pattern, expected.pattern, `${where}: pattern`);
  assert(
    Math.abs(floor.tileScale - expected.tileScale) < 1e-9,
    `${where}: tile size ${floor.tileScale}`,
  );
  assert(
    Math.abs(floor.emission - expected.emission) < 1e-9,
    `${where}: floor light ${floor.emission}`,
  );
  if (expected.palette) {
    assert.equal(
      floor.pentagrid?.palette,
      expected.palette,
      `${where}: palette`,
    );
    assert(floor.albedo, `${where}: Backdrop tint reaches the floor`);
  }
}

/** Wait until the scene hands `which` renderer the floor `expected`. */
async function waitFloor(page, which, expected, where) {
  let floor = null;
  for (let i = 0; i < 60; i++) {
    floor = await page.evaluate(
      (key) => window.__surfaceState().floors[key],
      which,
    );
    try {
      assertDrawn(floor, expected, where);
      return floor;
    } catch {
      await page.waitForTimeout(250);
    }
  }
  assertDrawn(floor, expected, where);
  return floor;
}

/** The Floor section's rows show `expected` in the current view. */
async function assertPanel(page, expected, where) {
  await openPanelSection(page, "floorSection");
  assert(await page.isVisible("#floorSection"), `${where}: Floor is listed`);
  assert.equal(
    await page.isChecked("#floorEnabledCheckbox"),
    expected.enabled,
    `${where}: Floor checkbox`,
  );
  assert.equal(
    await page.inputValue("#floorPatternSelect"),
    expected.pattern,
    `${where}: pattern`,
  );
  assert.equal(
    await page.textContent("#floorTileScaleLabel"),
    `${expected.tileScale.toFixed(2)}×`,
    `${where}: tile size`,
  );
  assert.equal(
    await page.textContent("#floorEmissionLabel"),
    expected.emission.toFixed(2),
    `${where}: floor light`,
  );
  assert.equal(
    await page.inputValue("#floorPentagridPaletteSelect"),
    expected.pentagrid?.palette ?? "sunset",
    `${where}: Penrose palette`,
  );
  assert.equal(
    await page.isChecked("#floorPaletteTieCheckbox"),
    expected.tie,
    `${where}: Backdrop tint`,
  );
}

async function runDimension(browser, preset, label) {
  const app = await openApp(browser, options);
  const { page, errors } = app;
  await panel(page);
  await loadPreset(page, preset);

  // Glass opens on the studio floor; the scene floor waits, disabled.
  await enterMode(page, "glass");
  const studio = await settleGlass(page);
  assert.equal(studio.surroundings, "studio", `${label}: studio by default`);
  assertDrawn(studio.room, STUDIO, `${label} Glass studio`);
  await openPanelSection(page, "floorSection");
  assert(await page.isVisible("#floorStudioNote"), `${label}: studio note`);
  assert(await page.isDisabled("#floorEnabledCheckbox"), `${label}: dormant`);

  // Author the floor in Solid.
  await enterMode(page, "solid");
  await openPanelSection(page, "floorSection");
  assert(await page.isEnabled("#floorEnabledCheckbox"), `${label}: Solid`);
  await page.check("#floorEnabledCheckbox");
  await page.selectOption("#floorPatternSelect", "pentagrid");
  await page.selectOption("#floorPentagridPaletteSelect", "moss");
  await slide(page, "floorTileScaleSlider", AUTHORED.tileScale);
  await slide(page, "floorEmissionSlider", AUTHORED.emission);
  await page.check("#floorPaletteTieCheckbox");
  const authored = documentFloors(
    await waitDocument(page, (doc) =>
      sameFloor(documentFloors(doc).surface, AUTHORED),
    ),
  );
  assert.deepEqual(authored.solid, AUTHORED, `${label}: Solid's block`);
  assert.deepEqual(authored.surface, AUTHORED, `${label}: Surface's block`);
  await waitFloor(page, "solid", DRAWN, `${label} Solid`);
  await page.waitForTimeout(1500);
  await captureScene(page, `${out}/${label}-solid.png`);

  // Surface draws it.
  await enterMode(page, "surface");
  const surface = await waitSettled(page, timeout, "surface");
  assert(surface.ok, `${label}: Surface settles`);
  await assertPanel(page, AUTHORED, `${label} Surface`);
  assert(await page.isHidden("#floorDifferNote"), `${label}: one floor`);
  await waitFloor(page, "surface", DRAWN, `${label} Surface`);
  await captureScene(page, `${out}/${label}-surface.png`);

  // Glass draws it with This scene's own surroundings.
  await enterMode(page, "glass");
  let glass = await settleGlass(page);
  assert.equal(glass.surroundings, "studio", `${label}: studio kept`);
  const studioFrame = await captureScene(
    page,
    `${out}/${label}-glass-studio.png`,
  );
  await openPanelSection(page, "glassSection");
  await page.selectOption("#glassSurroundings", "scene");
  glass = await settleGlass(page, glass.revision);
  assertDrawn(glass.room, DRAWN, `${label} Glass scene`);
  await assertPanel(page, AUTHORED, `${label} Glass`);
  assert(await page.isEnabled("#floorEnabledCheckbox"), `${label}: enabled`);
  const sceneFrame = await captureScene(
    page,
    `${out}/${label}-glass-scene.png`,
  );
  const changed = await differingFraction(page, studioFrame, sceneFrame);
  log(label, "studio → scene floor changed", changed);
  assert(changed > 0.02, `${label}: the scene floor shows (${changed})`);

  // A look switch keeps the surroundings and the floor. (The panel keeps
  // one section open, so the Floor rows closed Glass's.)
  await openPanelSection(page, "glassSection");
  await page.selectOption("#glassLook", "sealed");
  glass = await settleGlass(page, glass.revision);
  assert.equal(glass.look, "sealed");
  assert.equal(glass.surroundings, "scene", `${label}: Sealed keeps scene`);
  assertDrawn(glass.room, DRAWN, `${label} Glass Sealed`);
  await assertPanel(page, AUTHORED, `${label} Glass Sealed`);

  // An edit from Glass reaches both blocks.
  const edited = { ...AUTHORED, tileScale: 0.9 };
  await slide(page, "floorTileScaleSlider", edited.tileScale);
  const afterEdit = documentFloors(
    await waitDocument(page, (doc) =>
      sameFloor(documentFloors(doc).solid, edited),
    ),
  );
  assert.deepEqual(afterEdit.surface, edited, `${label}: Glass edit`);
  glass = await settleGlass(page, glass.revision);
  assertDrawn(glass.room, { ...DRAWN, tileScale: 0.9 }, `${label} edited`);
  const sealedFrame = await captureScene(
    page,
    `${out}/${label}-glass-sealed.png`,
  );

  // The link reloads the same floor into all three views.
  const link = await copyLink(page);
  assert(link, `${label}: Copy link`);
  const linked = decodeDocumentHash(link);
  assert.deepEqual(documentFloors(linked).solid, edited);
  assert.deepEqual(documentFloors(linked).surface, edited);
  const fresh = await openApp(browser, {
    ...options,
    hash: new URL(link).hash,
  });
  await panel(fresh.page);
  await enterMode(fresh.page, "glass");
  const reloaded = await settleGlass(fresh.page);
  assert.equal(reloaded.look, "sealed");
  assert.equal(reloaded.surroundings, "scene");
  assertDrawn(reloaded.room, { ...DRAWN, tileScale: 0.9 }, `${label} reload`);
  const reloadFrame = await captureScene(
    fresh.page,
    `${out}/${label}-glass-reloaded.png`,
  );
  const reloadDiff = await differingFraction(page, sealedFrame, reloadFrame);
  log(label, "reloaded Glass frame differs by", reloadDiff);
  // Same seed, camera and floor: measured 0.02% (3D) and 0.12% (4D) on the
  // RX 7900 XTX. A floor or camera lost on reload changes most pixels.
  assert(reloadDiff < 0.02, `${label}: the reload redraws the frame`);
  await enterMode(fresh.page, "solid");
  await waitFloor(
    fresh.page,
    "solid",
    { ...DRAWN, tileScale: 0.9 },
    `${label} reload Solid`,
  );
  await assertPanel(fresh.page, edited, `${label} reload Solid`);
  await enterMode(fresh.page, "surface");
  assert((await waitSettled(fresh.page, timeout, "surface")).ok);
  await waitFloor(
    fresh.page,
    "surface",
    { ...DRAWN, tileScale: 0.9 },
    `${label} reload Surface`,
  );
  assert.deepEqual(fresh.errors, [], `${label}: reload errors`);
  await fresh.context.close();

  assert.deepEqual(errors, [], `${label}: errors`);
  await app.context.close();
  return linked;
}

/** A link with two different saved floors keeps each view's own, says so,
 * and the next edit joins them on the viewed floor. */
async function runSavedPair(browser, linked, label) {
  const doc = structuredClone(linked);
  doc.solid = {
    ...doc.solid,
    floorEnabled: true,
    floorPattern: "checker",
    floorTileScale: 0.5,
    floorEmission: 0,
  };
  delete doc.solid.floorPentagrid;
  delete doc.solid.floorPaletteTie;
  doc.groundPlane = false;
  const hash = `#v1=${Buffer.from(JSON.stringify(doc)).toString("base64url")}`;
  const app = await openApp(browser, { ...options, hash });
  const { page, errors } = app;
  await panel(page);
  const decoded = await page.evaluate(READ_DOCUMENT);
  assert.equal(decoded.solid.floorPattern, "checker", `${label}: decoded`);

  await enterMode(page, "solid");
  await openPanelSection(page, "floorSection");
  assert(await page.isVisible("#floorDifferNote"), `${label}: differ note`);
  await waitFloor(
    page,
    "solid",
    { pattern: 1, tileScale: 0.5, emission: 0 },
    `${label} Solid's own`,
  );
  await page.waitForTimeout(1500);
  await captureScene(page, `${out}/${label}-pair-solid.png`);

  await enterMode(page, "glass");
  let glass = await settleGlass(page);
  assert.equal(glass.surroundings, "scene");
  assert.equal(glass.room.pattern, -1, `${label}: Glass keeps Surface's off`);
  await openPanelSection(page, "floorSection");
  assert(await page.isVisible("#floorDifferNote"), `${label}: note in Glass`);
  assert.equal(await page.isChecked("#floorEnabledCheckbox"), false);

  // The next edit, from Glass, gives Solid the floor Glass shows.
  await slide(page, "floorEmissionSlider", 0.5);
  const joined = documentFloors(
    await waitDocument(page, (d) => d.solid.floorEmission === 0.5),
  );
  assert.deepEqual(joined.solid, joined.surface, `${label}: joined`);
  assert.equal(joined.solid.enabled, false, `${label}: took Glass's floor`);
  await page.waitForFunction(() =>
    document.getElementById("floorDifferNote").classList.contains("hidden"),
  );
  glass = await settleGlass(page, glass.revision);
  assert.deepEqual(errors, [], `${label}: errors`);
  await app.context.close();
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser(mode);
try {
  const linked3 = await runDimension(browser, "menger", "3d");
  log("3D: authored, switched, sealed, edited and reloaded");
  await runSavedPair(browser, linked3, "3d");
  log("3D: a saved pair of floors kept, disclosed and joined");
  const linked4 = await runDimension(browser, "hyperMenger", "4d");
  log("4D: authored, switched, sealed, edited and reloaded");
  await runSavedPair(browser, linked4, "4d");
  log("4D: a saved pair of floors kept, disclosed and joined");
  log("passed");
} finally {
  await browser.close();
}
