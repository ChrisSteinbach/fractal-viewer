#!/usr/bin/env node
/** Built-app gate for the Evolution Lab, the dialog behind "Evolve" (the
 * controller: src/app/evolution-lab.ts).
 *
 * It works the dialog through its own controls, in 3D and in 4D, and reads
 * back the document a visitor would share:
 *   1. it opens without touching the scene and fills all eight tiles; the
 *      option for children that morph says that it needs a keyframe;
 *   2. picking a tile loads another scene and gets eight tiles of its own;
 *      Parent and Forward bring back exactly the scenes they name;
 *   3. A and B show their scenes on the canvas and leave the selection alone;
 *   4. two pinned scenes breed a child that is neither of them, and it is what
 *      is on screen;
 *   5. pruning a branch drops its scenes, and saving adds just the scene to
 *      the collection;
 *   6. a locked trait stays as it is in the next children, and with all of them
 *      locked the tiles say why they stay empty;
 *   7. Undo after closing goes back to the scene before, and the Lab knows it
 *      again when it is reopened;
 *   8. a scene loaded from outside detaches the Lab until a new root is made;
 *   9. closing it half-way stops the tiles.
 * A sphere-inversion scene is refused with its reason.
 *
 * Beside that it holds the previews against the live view, again in 3D and in
 * 4D: the tile in the middle shows what is on screen, a tile that is picked
 * showed what then comes on screen, and both do so in Points, in Surface, for a
 * shape that only Surface can show, and for one that is not made of maps, none
 * of which leaves a tile empty.
 *
 * And with a Surface keyframe in continuous motion it asks for children that
 * morph from it, once more in 3D and in 4D, of a scene whose wild children
 * mostly do not: all eight tiles still fill, and of the wild one, once picked,
 * the Timeline says that it morphs. From a tiled scene nothing does, and every
 * tile and the status line say so.
 *
 *   npm run build && npm run preview &
 *   node scripts/evolution-lab.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=3D|4D|refused|morphs-3D|morphs-4D|previews-3D|previews-4D|sweep-3D|sweep-4D]
 *
 * Frames land in scripts/out/evolution-lab/ for eyeballing.
 */
import { checkEvolutionSweep } from "./lib/evolution-sweep-check.mjs";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import { click, documentNow, modeNow, set } from "./lib/page-controls.mjs";
import {
  decodeDocumentHash,
  loadPreset,
  openApp,
  sameJson,
  TOAST_RECORDER,
  waitSettled,
} from "./lib/sphere-inversion-gate.mjs";
import {
  launchSurfaceBrowser,
  OVERLAY_SELECTORS,
} from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "mode", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const only = args.get("only");
const out = "scripts/out/evolution-lab";
const started = Date.now();
const log = (line) =>
  console.log(
    `[evolution-lab] ${((Date.now() - started) / 1000).toFixed(0)} s ${line}`,
  );

/** A start for each dimension: small systems, so breeding finds a partner. */
const START = { "3D": "sierpinski", "4D": "pentatope" };
/** What loads from outside in step 8. */
const OUTSIDE = { "3D": "menger", "4D": "tesseract" };
/** Scenes with another warp in every wild child, and scenes that never morph. */
const WARPED = { "3D": "swirlTetrahedron", "4D": "swirlPentatope" };
const TILED = { "3D": "tiledOctahedron", "4D": "tiledPentatope" };
const NO_MORPH = "None of these morphs from the last keyframe.";

const text = (page, id) =>
  page.evaluate((id) => document.getElementById(id).textContent.trim(), id);
const nodes = async (page) =>
  Number((await text(page, "evolutionCount")).split("/")[0]);

/** What a tile shows and whether it can be picked. */
const tiles = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("#mutationGrid button.mutation-cell")].map(
      (cell) => ({
        ready: !cell.disabled,
        title: cell.title || cell.getAttribute("aria-label"),
        text: cell.textContent.trim(),
      }),
    ),
  );

/** Wait for the dialog to stop working: its Generate button says so. */
async function idle(page, what) {
  await page
    .waitForFunction(
      () =>
        !document.getElementById("mutationAgainBtn").disabled ||
        /detached|outside this lineage/i.test(
          document.getElementById("evolutionStatus").textContent,
        ),
      null,
      { timeout: 60_000 },
    )
    .catch(async () => {
      throw new Error(
        `${what}: still busy, "${await text(page, "evolutionStatus")}"`,
      );
    });
}

/** The scene without the view: the camera of a scene that arrives may still
 * glide, and two scenes are told apart by their shape. */
const scene = ({ camera: _camera, fourD: _fourD, ...rest }) => rest;

async function sceneIs(page, expected, what) {
  let now;
  for (let i = 0; i < 100; i++) {
    now = scene(await documentNow(page));
    if (sameJson(now, scene(expected))) return;
    await page.waitForTimeout(100);
  }
  const keys = new Set([...Object.keys(now), ...Object.keys(scene(expected))]);
  const differing = [...keys].filter(
    (key) => !sameJson(now[key], expected[key]),
  );
  assert.fail(
    `${what}: another scene is on screen; differs in ${differing
      .map(
        (key) =>
          `${key} (${JSON.stringify(now[key])?.slice(0, 160)} for ${JSON.stringify(expected[key])?.slice(0, 160)})`,
      )
      .join("; ")}`,
  );
}

async function openLab(page) {
  await click(page, "mutateBtn");
  await page.waitForFunction(
    () =>
      !document.getElementById("mutationModal").classList.contains("hidden"),
  );
}

async function pick(page, index) {
  await page.evaluate(
    (index) =>
      document
        .querySelectorAll("#mutationGrid button.mutation-cell")
        [index].click(),
    index,
  );
  await idle(page, `picking tile ${String(index + 1)}`);
}

/** "Only children that morph from the last keyframe" */
const morphOption = (page) =>
  page.evaluate(() => {
    const { checked, disabled } = document.getElementById("evolutionMorphs");
    return { checked, disabled };
  });

async function allTilesReady(page, what) {
  const shown = await tiles(page);
  assert.equal(shown.length, 8, `${what}: eight tiles`);
  const dead = shown.filter((tile) => !tile.ready);
  assert.equal(
    dead.length,
    0,
    `${what}: ${String(dead.length)} of 8 tiles stay empty (${dead[0]?.title})`,
  );
}

async function leg(browser, dim) {
  const app = await openApp(browser, {
    url,
    // Never the WebGL tracer in 4D on a real card: it has page-faulted an AMD
    // driver (docs/surface-glsl-tracers.md).
    query: "surfacecompute",
    contextOptions: { viewport: { width: 1100, height: 800 } },
    initScripts: [[TOAST_RECORDER]],
  });
  const { page, errors, context } = app;
  page.setDefaultTimeout(20_000);
  try {
    await loadPreset(page, START[dim]);
    await page.waitForTimeout(1_500);
    const root = await documentNow(page);

    // 1. Opening.
    await openLab(page);
    await idle(page, "opening");
    await allTilesReady(page, `${dim} first tiles`);
    assert.equal(await nodes(page), 9, `${dim}: the root and eight children`);
    await sceneIs(page, root, `${dim}: opening the Lab`);
    assert.deepEqual(
      await morphOption(page),
      { checked: false, disabled: true },
      `${dim}: there is no keyframe to morph from`,
    );
    assert.match(
      await text(page, "evolutionMorphsNote"),
      /^Needs a Surface keyframe with continuous motion/,
      `${dim}: the morph option says what it needs`,
    );
    await page.screenshot({ path: `${out}/${dim}-open.png` });
    log(`${dim} opens on the scene as it is, all eight tiles filled`);

    // 2. Picking, Parent, Forward.
    await pick(page, 2);
    const child = await documentNow(page);
    assert(!sameJson(scene(child), scene(root)), `${dim}: a tile is a change`);
    assert.equal(await nodes(page), 17, `${dim}: the child has eight too`);
    await allTilesReady(page, `${dim} the child's tiles`);
    await click(page, "evolutionBackBtn");
    await idle(page, "Parent");
    await sceneIs(page, root, `${dim}: Parent`);
    await click(page, "evolutionForwardBtn");
    await idle(page, "Forward");
    await sceneIs(page, child, `${dim}: Forward`);
    assert.equal(await nodes(page), 17, `${dim}: walking adds nothing`);
    log(`${dim} a picked tile, Parent and Forward show the scenes they name`);

    // 3. Comparing.
    await click(page, "evolutionComparePinA");
    await click(page, "evolutionBackBtn");
    await idle(page, "Parent again");
    await click(page, "evolutionComparePinB");
    await click(page, "evolutionCompareShowA");
    await page.waitForFunction(() =>
      /Full canvas displays A/.test(
        document.getElementById("evolutionCompareStatus").textContent,
      ),
    );
    await sceneIs(page, child, `${dim}: Show A`);
    assert.match(
      await text(page, "evolutionCompareStatus"),
      /selection remains/,
      `${dim}: the selection stays`,
    );
    await click(page, "evolutionCompareExit");
    await idle(page, "Exit comparison");
    await sceneIs(page, root, `${dim}: Exit comparison`);
    log(`${dim} A shows on the canvas, and leaving it restores the selection`);

    // 4. Breeding.
    const beforeBreed = await nodes(page);
    await click(page, "evolutionBreedBtn");
    await idle(page, "Breed");
    const bred = await text(page, "evolutionBreedStatus");
    assert.match(bred, /^Created /, `${dim}: breeding (${bred})`);
    const bredScene = await documentNow(page);
    for (const parent of [root, child]) {
      assert(
        !sameJson(scene(bredScene), scene(parent)),
        `${dim}: the bred child is on screen, and no copy of a parent`,
      );
    }
    assert.equal(
      await nodes(page),
      beforeBreed + 9,
      `${dim}: the bred child and its tiles`,
    );
    log(`${dim} breeding: ${bred}`);

    // 5. Pruning and saving.
    await click(page, "evolutionBackBtn");
    await idle(page, "Parent of the bred child");
    const beforePrune = await nodes(page);
    await click(page, "evolutionPruneBtn");
    await idle(page, "Prune");
    assert((await nodes(page)) < beforePrune, `${dim}: pruning drops scenes`);
    const collection = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem("fractal-viewer:collection") ?? "[]"),
      );
    const savedBefore = await collection();
    const selected = await documentNow(page);
    await click(page, "evolutionSaveBtn");
    assert.match(
      await text(page, "evolutionStatus"),
      /^Saved the selected scene/,
      `${dim}: saving says so`,
    );
    const savedAfter = await collection();
    assert.equal(savedAfter.length, savedBefore.length + 1, `${dim}: saved`);
    const fresh = savedAfter.find(
      ({ id }) => !savedBefore.some((entry) => entry.id === id),
    );
    assert(
      sameJson(scene(decodeDocumentHash(`#${fresh.encoded}`)), scene(selected)),
      `${dim}: the saved scene is the selected one, and nothing else`,
    );
    log(`${dim} pruning drops a branch, saving adds just the scene`);

    // 6. A locked trait.
    await click(page, "evolutionResetBtn");
    await idle(page, "New root");
    assert.equal(await nodes(page), 9, `${dim}: a new root starts over`);
    await page.evaluate(() => {
      document.getElementById("evolutionLocks").open = true;
    });
    await set(page, '[data-evolution-domain="spatialGeometry"]', true);
    await click(page, "mutationAgainBtn");
    await idle(page, "Generate with a lock");
    const lockedRoot = await documentNow(page);
    await pick(page, 0);
    const lockedChild = await documentNow(page);
    const places = (d) =>
      d.transforms.map(({ position, rotation, scale }) => [
        position,
        rotation,
        scale,
      ]);
    assert.deepEqual(
      places(lockedChild),
      places(lockedRoot),
      `${dim}: locked geometry stays`,
    );
    const lockAll = (locked) =>
      page.evaluate((locked) => {
        for (const box of document.querySelectorAll("[data-evolution-domain]"))
          if (box.checked !== locked) box.click();
      }, locked);
    await lockAll(true);
    await click(page, "mutationAgainBtn");
    await idle(page, "Generate with everything locked");
    for (const tile of await tiles(page)) {
      assert.equal(tile.text, "Nothing left to change. Unlock a trait.");
    }
    await lockAll(false);
    log(
      `${dim} a locked trait stays as it is, and with all of them it says so`,
    );

    // 7. Undo, and knowing the scene again.
    await click(page, "evolutionResetBtn");
    await idle(page, "New root before Undo");
    const beforePick = await documentNow(page);
    await pick(page, 0);
    await click(page, "mutationCloseBtn");
    await page.keyboard.press("Control+z");
    await sceneIs(page, beforePick, `${dim}: Undo after closing`);
    await openLab(page);
    await idle(page, "reopening");
    assert.match(
      await text(page, "evolutionStatus"),
      /^Selected root/,
      `${dim}: the Lab knows the scene again`,
    );
    log(`${dim} Undo goes back, and the Lab knows the scene again`);

    // 8. A scene from outside.
    await click(page, "mutationCloseBtn");
    await loadPreset(page, OUTSIDE[dim]);
    await page.waitForTimeout(1_500);
    await openLab(page);
    await idle(page, "reopening on another scene");
    assert.match(
      await text(page, "evolutionStatus"),
      /outside this lineage/,
      `${dim}: another scene detaches the Lab`,
    );
    const outside = await documentNow(page);
    await click(page, "evolutionResetBtn");
    await idle(page, "New root from another scene");
    await sceneIs(page, outside, `${dim}: New root`);
    assert.equal(await nodes(page), 9, `${dim}: the new root's tiles`);
    log(`${dim} another scene detaches it until a new root is made`);

    // 9. Closing half-way. All eight take a tenth of a second, so the page
    // itself has to close the dialog when the first new one is there.
    const full = await nodes(page);
    await page.evaluate(() => {
      const grid = document.getElementById("mutationGrid");
      document.getElementById("mutationAgainBtn").click();
      new MutationObserver((_changes, watching) => {
        if (!grid.querySelector("button:not([disabled])")) return;
        watching.disconnect();
        document.getElementById("mutationCloseBtn").click();
      }).observe(grid, { subtree: true, attributeFilter: ["disabled"] });
    });
    await page.waitForFunction(() =>
      document.getElementById("mutationModal").classList.contains("hidden"),
    );
    await page.waitForTimeout(1_500);
    await openLab(page);
    await idle(page, "reopening after closing half-way");
    const made = (await nodes(page)) - full;
    assert(
      made > 0 && made < 8,
      `${dim}: closing half-way stops the tiles (${String(made)} of 8 made)`,
    );
    log(`${dim} closing half-way stops at ${String(made)} of 8 tiles`);
    assert.deepEqual(errors, [], `${dim}: no errors on the page`);
  } finally {
    await context.close();
  }
}

/** How far two pictures are apart: 0 for the same, about 1 for two that have
 * nothing in common but their backdrop. Both are looked at from some distance,
 * where the grain of a point cloud does not show. */
const apart = (page, a, b) =>
  page.evaluate(
    async ([a, b]) => {
      const edge = 44;
      const look = async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = new OffscreenCanvas(edge, edge);
        const context = canvas.getContext("2d");
        context.imageSmoothingQuality = "high";
        context.drawImage(image, 0, 0, edge, edge);
        return context
          .getImageData(0, 0, edge, edge)
          .data.filter((_, at) => at % 4 !== 3);
      };
      const [first, second] = [await look(a), await look(b)];
      const mean = first.reduce((sum, v) => sum + v, 0) / first.length;
      let off = 0;
      let contrast = 0;
      first.forEach((v, at) => {
        off += Math.abs(v - second[at]);
        contrast += Math.abs(v - mean);
      });
      return off / contrast;
    },
    [a, b],
  );

/** The tile's picture once it is the one that stays: 8 is the middle one. */
async function pictureOf(page, index, what) {
  const selector =
    index === 8 ? ".mutation-cell-current" : "button.mutation-cell";
  const at = index === 8 ? 0 : index;
  await page
    .waitForFunction(
      ([selector, at]) =>
        document
          .querySelectorAll(`#mutationGrid ${selector}`)
          [at].querySelector("canvas:not(.is-rough)"),
      [selector, at],
      { timeout: 90_000 },
    )
    .catch(() => {
      throw new Error(`${what}: the preview never comes`);
    });
  return page.evaluate(
    ([selector, at]) =>
      document
        .querySelectorAll(`#mutationGrid ${selector}`)
        [at].querySelector("canvas")
        .toDataURL(),
    [selector, at],
  );
}

/** The middle of the canvas as it is on screen, when it has come to rest. */
async function onScreen(page, renderer, what) {
  // A pick arrives in Points and morphs there first.
  await page.waitForTimeout(2_500);
  const late = Date.now() + 15_000;
  while ((await modeNow(page)) !== renderer && Date.now() < late)
    await page.waitForTimeout(250);
  assert.equal(await modeNow(page), renderer, `${what}: the renderer`);
  if (renderer === "surface") {
    const settled = await waitSettled(page, 120_000);
    assert(settled.ok, `${what}: Surface does not finish`);
  }
  const { width, height } = page.viewportSize();
  const clip = { x: (width - height) / 2, y: 0, width: height, height };
  const shot = await page.screenshot({ clip });
  return `data:image/png;base64,${shot.toString("base64")}`;
}

async function drag(page, from, to) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

/** Pictures of one scene are 0.05 to 0.09 apart, those of another renderer or
 * of a variation 0.15 to 1.3. */
const SAME = 0.16;

async function previews(browser, dim) {
  const { page, errors, context } = await openApp(browser, {
    url,
    query: "surfacecompute",
    contextOptions: { viewport: { width: 700, height: 500 } },
  });
  page.setDefaultTimeout(20_000);
  const same = async (live, tile, what) => {
    const off = await apart(page, live, tile);
    assert(off < SAME, `${what}: ${off.toFixed(2)} apart from the live view`);
    return off.toFixed(2);
  };
  try {
    await page.evaluate(
      (selectors) => {
        const toggle = document.getElementById("menuToggle");
        if (toggle.textContent === "✕") toggle.click();
        const style = document.createElement("style");
        style.textContent = `${selectors.join(",")}{visibility:hidden!important}
          canvas{outline:none!important}`;
        document.head.append(style);
      },
      [...OVERLAY_SELECTORS, "#vignette"],
    );
    const alone = { "3D": "mandelboxClassic", "4D": "mandelboxBrick" }[dim];
    const mapless = { "3D": "sphairaCraters4", "4D": "mengerCarve4" }[dim];
    let inPoints = null;
    const legs = [
      [START[dim], "points"],
      [START[dim], "surface"],
      [alone, "surface"],
      [mapless, "surface"],
    ];
    // A single Surface preview takes a software renderer the better part of a
    // minute.
    if (mode === "sw") {
      legs.length = 1;
      log(`${dim} previews of Surface are checked with --mode=x11::0 only`);
    }
    for (const [preset, renderer] of legs) {
      const what = `${dim} ${preset} in ${renderer}`;
      await set(page, "#presetSelect", preset);
      await set(page, "#showGuides", false);
      if (renderer === "surface") await click(page, "modeSurfaceBtn");
      const before = await onScreen(page, renderer, what);
      await openLab(page);
      await idle(page, what);
      if (/outside this lineage/.test(await text(page, "evolutionStatus"))) {
        await click(page, "evolutionResetBtn");
        await idle(page, `${what}, new root`);
      }
      await allTilesReady(page, what);
      const current = await pictureOf(page, 8, what);
      const now = await same(before, current, what);
      const picked = await pictureOf(page, 2, what);
      await pick(page, 2);
      await allTilesReady(page, `${what}, picked`);
      await click(page, "mutationCloseBtn");
      const after = await onScreen(page, renderer, `${what}, picked`);
      const then = await same(after, picked, `${what}, picked`);
      log(`${what}: the preview is ${now} apart, and ${then} once picked`);
      if (renderer === "points") {
        inPoints = current;
        // Turned while the dialog is closed, it is still the same scene.
        await drag(page, [250, 200], [430, 270]);
        const turned = await onScreen(page, renderer, `${what}, turned`);
        const by = await apart(page, turned, picked);
        assert(
          by > SAME,
          `${what}: the drag turns the view (${by.toFixed(2)})`,
        );
        await openLab(page);
        await idle(page, `${what}, turned`);
        const status = await text(page, "evolutionStatus");
        assert.doesNotMatch(status, /outside this lineage/, `${what}, turned`);
        const again = await pictureOf(page, 8, `${what}, turned`);
        const still = await same(turned, again, `${what}, turned`);
        log(`${what}: turned by hand it is ${still} apart, and still the same`);
        await click(page, "mutationCloseBtn");
      } else if (preset === START[dim]) {
        const off = await apart(page, before, inPoints);
        log(`${dim} the preview of Points is ${off.toFixed(2)} apart from it`);
        assert(off > 1.5 * now, `${what}: it is not the preview of Points`);
      }
    }
    assert.deepEqual(errors, [], `${dim}: no errors on the page`);
  } finally {
    await context.close();
  }
}

/** Only children that morph from the Timeline's last keyframe. */
async function morphs(browser, dim) {
  if (mode === "sw") {
    // One page in Surface keeps a software renderer from all the others.
    log(`${dim} what morphs is checked with --mode=x11::0 only`);
    return;
  }
  const { page, errors, context } = await openApp(browser, {
    url,
    query: "surfacecompute",
    contextOptions: { viewport: { width: 700, height: 500 } },
  });
  page.setDefaultTimeout(60_000);
  try {
    await loadPreset(page, WARPED[dim]);
    await click(page, "modeSurfaceBtn");
    await click(page, "timelineAddBtn");
    await page.evaluate(() =>
      document.querySelector(".timeline-step-motion-toggle").click(),
    );
    await click(page, "modePointsBtn");
    await openLab(page);
    await idle(page, "opening with a keyframe");
    assert.deepEqual(
      await morphOption(page),
      { checked: false, disabled: false },
      `${dim}: with a keyframe the option is there, and off`,
    );
    await click(page, "evolutionMorphs");
    // Another warp mostly does not morph: once in forty times none of the eight
    // tries for the wild tile does.
    let wild;
    for (let pass = 0; pass < 3 && !wild?.ready; pass++) {
      await click(page, "mutationAgainBtn");
      await idle(page, "Generate what morphs");
      const shown = await tiles(page);
      wild = shown.pop();
      assert(
        shown.every(({ ready }) => ready),
        `${dim}: the tiles of what morphs fill`,
      );
      if (!wild.ready) assert.equal(wild.text, NO_MORPH);
    }
    assert(wild.ready, `${dim}: a wild child that morphs`);
    await pick(page, 7);
    await click(page, "mutationCloseBtn");
    // The Timeline's line is there while the scene shows in Surface.
    await click(page, "modeSurfaceBtn");
    await page
      .waitForFunction(() => {
        const line = document.getElementById("timelineNextLeg");
        return (
          !line.classList.contains("hidden") &&
          /^Next leg morphs in Surface/.test(line.textContent.trim())
        );
      })
      .catch(async () => {
        const said = await text(page, "timelineNextLeg");
        throw new Error(`${dim}: the picked wild child: "${said}"`);
      });
    await click(page, "modePointsBtn");
    log(`${dim} all tiles fill, and the Timeline morphs into the wild one`);

    await loadPreset(page, TILED[dim]);
    await openLab(page);
    await idle(page, "opening on a tiled scene");
    await click(page, "evolutionResetBtn");
    await idle(page, "a tiled root");
    assert.deepEqual(
      await morphOption(page),
      { checked: true, disabled: false },
      `${dim}: the option holds for the new root`,
    );
    for (const tile of await tiles(page)) {
      assert.equal(tile.text, NO_MORPH);
    }
    const said = await text(page, "evolutionStatus");
    assert.match(
      said,
      /^No child morphs from the last keyframe\. Next leg fades out and in: /,
      `${dim}: the status line says why`,
    );
    await page.screenshot({ path: `${out}/${dim}-no-morph.png` });
    log(`${dim} ${said}`);
    assert.deepEqual(errors, [], `${dim}: no errors on the page`);
  } finally {
    await context.close();
  }
}

/** The Lab changes maps, and here a construction stands in for them. */
async function refused(browser) {
  const { page, context } = await openApp(browser, {
    url,
    query: "surfacecompute",
    contextOptions: { viewport: { width: 1100, height: 800 } },
    initScripts: [[TOAST_RECORDER]],
  });
  try {
    await loadPreset(page, "inversionPearls");
    await page.waitForTimeout(500);
    await click(page, "mutateBtn");
    await page.waitForTimeout(300);
    const toasts = await page.evaluate(() => window.__toasts);
    assert(
      toasts.some((toast) =>
        /not available for a sphere-inversion/.test(toast),
      ),
      `the refusal is said: ${JSON.stringify(toasts)}`,
    );
    log("a sphere-inversion scene is refused with its reason");
  } finally {
    await context.close();
  }
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser(mode);
const parts = {
  "3D": () => leg(browser, "3D"),
  "4D": () => leg(browser, "4D"),
  refused: () => refused(browser),
  "morphs-3D": () => morphs(browser, "3D"),
  "morphs-4D": () => morphs(browser, "4D"),
  "previews-3D": () => previews(browser, "3D"),
  "previews-4D": () => previews(browser, "4D"),
  "sweep-3D": () => checkEvolutionSweep(browser, url, "3D", log),
  "sweep-4D": () => checkEvolutionSweep(browser, url, "4D", log),
};
try {
  // Pages of their own and nothing measured: the parts run side by side.
  await Promise.all(
    Object.keys(parts)
      .filter((part) => !only || only === part)
      .map((part) => parts[part]()),
  );
  log("PASS");
} finally {
  await browser.close();
}
