#!/usr/bin/env node
/** Built-app gate for what a link does for the person who opens it (policy:
 * src/app/opened-link.ts, and encodeLink in src/app/persist.ts; wiring:
 * main.ts).
 *
 * With automatic motion on, as most visitors have it, in 3D and in 4D:
 *   1. copy: Copy link writes what it always wrote, unless "Link opens in …" is
 *      ticked. Then the link asks for the renderer on screen, and so does the
 *      one in a description;
 *   2. open: such a link opens in that renderer, once, with the view that was
 *      sent, and does so again when the page is reloaded, until the visitor
 *      chooses another. Links from before, and requests nobody knows, open in
 *      Points;
 *   3. still: the view of a link, asking or not, stands still for ten seconds
 *      to the pixel, and is what Flame renders. A drag or Space hands over to
 *      automatic motion without writing the visitor's own setting. A visit
 *      without a link turns at once;
 *   4. close: a close-up sent in Surface opens as one. The same link without
 *      the request still frames the whole object when Surface is entered;
 *   5. first: all the same on a first visit, which the site reloads once, also
 *      when that comes before the browser has said whether it has WebGPU;
 *   6. tab: a link opened in the same tab does the same, and Back returns to
 *      the renderer that was left;
 *   7. refused: a browser that cannot follow the link shows Points and says
 *      why, also after the first visit's reload. Scene and settings stay.
 *   8. framing: the saved central square remains visible on an upright phone.
 *
 * On four SwiftShader threads, reloading the Flame pages side by side took
 * 36 s per page. Running them in sequence took 17–20 s per page over two
 * runs, with the combined copy and open groups still taking about two minutes.
 *
 *   npm run build && npm run preview &
 *   node scripts/shared-link.verify.mjs [--mode=sw|x11::0] [--url=...]
 *     [--only=copy,open,still,close,first,tab,refused,framing]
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
  CLIPBOARD_STUB,
  decodeDocumentHash,
  near,
  openApp,
  sameJson,
  TOAST_RECORDER,
} from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";
import { serveUnisolated } from "./lib/unisolated-server.mjs";
import { checkSharedLinkFraming } from "./lib/shared-link-framing.mjs";

const args = gateArgs(["url", "mode", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const mode = args.get("mode") ?? "sw";
const only = args.get("only")?.split(",");
const started = Date.now();
const log = (line) =>
  console.log(
    `[shared-link] ${((Date.now() - started) / 1000).toFixed(0)} s ${line}`,
  );

const NAMES = {
  flame: "Flame",
  solid: "Solid",
  surface: "Surface",
  glass: "Glass",
};
const SCENES = { "3D": "menger", "4D": "pentatope" };
const CHAIN_4D = "Hybrid Shells (4D chain)";
/** Every shape that Surface frames anew when it is entered from its points. */
const REFRAMED = {
  Mandelbox: "mandelboxClassic",
  Mandelbulb: "mandelbulbClassic",
  "Fold Chain": "foldChain",
  "Hybrid Chain Cube": "hybridChainCube",
  [CHAIN_4D]: "hybridChainShells",
  "Twisted Menger Carve": "mengerCarve",
  "Twisted Hyper-Menger (4D)": "mengerCarve4",
  "Mirrored Lattice": "mirroredLattice",
  "Mirrored Lattice 4D": "mirroredLattice4",
};
const STILL_MS = 10_000;
const PREFS = "fractal-viewer:prefs";

/** The renderers the page has shown, one entry per change. */
const MODE_RECORDER = () => {
  window.__modes = [];
  const look = () => {
    const mode = window.__surfaceState?.().mode;
    if (mode && mode !== window.__modes.at(-1)) window.__modes.push(mode);
    requestAnimationFrame(look);
  };
  look();
};
/** They are noted once per frame, and a busy graphics card can hold a frame back
 * for longer than any pause here. So ask after the next one. */
const modesShown = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => resolve(window.__modes)),
      ),
  );
const NO_ADAPTER = () => {
  if (navigator.gpu) GPU.prototype.requestAdapter = async () => null;
};
/** On the first page of a first visit the browser never says what it has. */
const SILENT_ADAPTER = () => {
  if (window.crossOriginIsolated) return;
  GPU.prototype.requestAdapter = () => new Promise(() => {});
};

const view = ({ camera, fourD }) => ({ camera, fourD: fourD ?? null });
const asking = (scene, openIn) =>
  "#v1=" +
  Buffer.from(
    JSON.stringify(openIn ? { ...scene, openIn } : scene),
    "utf8",
  ).toString("base64url");
const plain = ({ openIn: _openIn, ...scene }) => scene;

/** Leave the pointer and the panel out of it: on this small picture, small for
 * speed, the panel starts closed, and the help box would take the drags. */
async function clear(page) {
  page.setDefaultTimeout(mode === "sw" ? 90_000 : 20_000);
  await page.evaluate(() => {
    document.getElementById("help").style.display = "none";
  });
}
async function open(browser, hash, { scripts = [], origin = url } = {}) {
  const app = await openApp(browser, {
    url: origin,
    hash,
    // Never the WebGL tracer in 4D on a real card: it has page-faulted an AMD
    // driver (docs/surface-glsl-tracers.md).
    query: "surfacecompute",
    contextOptions: {
      viewport: { width: 420, height: 300 },
      reducedMotion: "no-preference",
    },
    initScripts: [
      [TOAST_RECORDER],
      [CLIPBOARD_STUB],
      [MODE_RECORDER],
      ...scripts.map((script) => [script]),
    ],
  });
  await clear(app.page);
  return app;
}

const enter = async (page, target) => {
  await click(page, `mode${NAMES[target] ?? "Points"}Btn`);
  return until(page, target, () => true, `entering ${target}`);
};
const prefsOf = (page) => page.evaluate((key) => localStorage[key], PREFS);
const toastsOf = (page) => page.evaluate(() => window.__toasts);

/** The link's scene, unchanged but for what only the page itself adds. */
function assertScene(actual, expected, where) {
  const { openIn: _asked, ...scene } = actual;
  const wrong = Object.keys({ ...expected, ...scene }).filter(
    (key) => !sameJson(scene[key] ?? null, expected[key] ?? null),
  );
  assert.deepEqual(wrong, [], `${where}: the scene differs`);
}
function assertView(actual, expected, where) {
  assert(
    near(view(actual), view(expected)),
    `${where}: the view is ${JSON.stringify(view(actual))}, not ${JSON.stringify(view(expected))}`,
  );
}
/** Whether the view changes by itself within `patience`. A software renderer that
 * draws six pages at once takes seconds over a frame. */
async function turning(page, patience = 700) {
  const before = view(await documentNow(page));
  const started = Date.now();
  while (Date.now() - started < patience) {
    await page.waitForTimeout(100);
    if (!sameJson(view(await documentNow(page)), before)) return true;
  }
  return false;
}
async function drag(page) {
  await page.mouse.move(150, 160);
  await page.mouse.down();
  await page.mouse.move(180, 170, { steps: 5 });
  await page.mouse.up();
}

/** The scenes as their senders look at them: from the side, and in 4D with a
 * turn and a slice of their own. */
async function compose(browser) {
  const { page, context } = await open(browser, "");
  await set(page, "#autoMotionToggle", false);
  const scenes = {};
  const seenFrom = async (camera) => ({
    ...(await documentNow(page)),
    camera: { target: [0, 0, 0], ...camera },
  });
  for (const [name, key] of Object.entries(REFRAMED)) {
    await set(page, "#presetSelect", key);
    scenes[name] = await seenFrom({ radius: 1.4, theta: 0.6, phi: 1.1 });
  }
  for (const [dim, key] of Object.entries(SCENES)) {
    await set(page, "#presetSelect", key);
    // The 4D view comes with the points, and resets the slice.
    const in4D = dim === "4D";
    await until(page, "points", (d) => !!d.fourD === in4D, key);
    if (in4D) {
      await set(page, "#fourDSliceToggle", true);
      await set(page, "#fourDSliceSlider", 0.15);
      await page.keyboard.down("Shift");
      await drag(page);
      await page.keyboard.up("Shift");
    }
    scenes[dim] = await seenFrom({ radius: 3.1, theta: 1.2, phi: 0.95 });
  }
  assert(scenes["4D"].fourD.sliceOn, "the 4D scene is sliced");
  // Read before its 4D view was there.
  scenes[CHAIN_4D].fourD = scenes["4D"].fourD;
  await context.close();
  return scenes;
}

async function copy(browser, dim, scene) {
  const { page, context } = await open(browser, asking(scene));
  // Never the real one: a check shortens no links.
  await context.route(/da\.gd/, (route) => route.abort());
  const copied = async () => {
    await page.evaluate(() => {
      window.__copiedLink = null;
    });
    await click(page, "copyLinkBtn");
    await page.waitForFunction(() => window.__copiedLink);
    const link = await page.evaluate(() => window.__copiedLink);
    return {
      link: decodeDocumentHash(link),
      toast: (await toastsOf(page)).at(-1),
    };
  };
  const row = () =>
    page.evaluate(() => {
      const row = document.getElementById("linkRendererRow");
      return row.classList.contains("hidden") ? null : row.innerText.trim();
    });
  const shown = () =>
    page.evaluate(() => ({
      hidden: document
        .getElementById("linkRendererRow")
        .classList.contains("hidden"),
      label: document.getElementById("linkRendererLabel").textContent,
    }));
  assert.equal(await row(), null, `${dim}: no choice in Points`);
  const inPoints = await copied();
  assert(sameJson(inPoints.link, scene), `${dim}: a link copied in Points`);
  assert.equal(inPoints.toast, "Link copied");
  for (const target of Object.keys(NAMES)) {
    await enter(page, target);
    assert.deepEqual(
      await shown(),
      { hidden: false, label: `Link opens in ${NAMES[target]}` },
      `${dim} ${target}: the choice`,
    );
    const sent = await documentNow(page);
    await set(page, "#linkRendererToggle", false);
    const without = await copied();
    assert(!("openIn" in without.link), `${dim} ${target}: asks for nothing`);
    assert(sameJson(without.link, sent), `${dim} ${target}: the plain link`);
    assert.equal(without.toast, "Link copied");
    await set(page, "#linkRendererToggle", true);
    const { link, toast } = await copied();
    assert.equal(link.openIn, target, `${dim} ${target}: asks for it`);
    assert(sameJson(plain(link), sent), `${dim} ${target}: the scene in it`);
    assert.equal(toast, `Link copied. It opens in ${NAMES[target]}.`);
  }
  await click(page, "describeSceneBtn");
  await set(page, "#describeIncludeLink", true);
  const description = () => page.locator("#describeText").inputValue();
  assert.equal(
    decodeDocumentHash(await description())?.openIn,
    "glass",
    `${dim}: the link in a description`,
  );
  assert.match(
    await page.evaluate(
      () => document.getElementById("describeChars").parentElement.innerText,
    ),
    /opens in Glass/,
    `${dim}: and the note below it`,
  );
  await click(page, "describeCloseBtn");
  await click(page, "describeSceneBtn");
  assert.equal(await page.locator("#describeIncludeLink").isChecked(), false);
  assert(
    !(await description()).includes("#v1="),
    `${dim}: reopened without a link`,
  );
  assert(await page.locator("#linkRendererToggle").isChecked());
  await set(page, "#describeIncludeLink", true);
  assert.equal(decodeDocumentHash(await description())?.openIn, "glass");
  await context.close();
  log(`${dim}: Copy link asks for the renderer on screen when it is told to`);
}

async function opensIn(browser, dim, scene, target) {
  const where = `${dim}, a link that asks for ${NAMES[target]}`;
  const { page, context, errors } = await open(browser, asking(scene, target));
  const opened = await until(page, target, () => true, where);
  assertView(opened, scene, where);
  assertScene(opened, scene, where);
  await page.waitForTimeout(500);
  const modes = await modesShown(page);
  // A page that starts fast is in its renderer by its first frame, so Points
  // need not be among them.
  assert.deepEqual(
    modes.filter((mode) => mode !== "points"),
    [target],
    `${where}: entered once`,
  );
  assert.equal(modes.at(-1), target, `${where}: and still in it`);
  // Hiding the page writes its address, which goes on asking.
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.reload();
  await page.waitForFunction(() => window.__surfaceState);
  assertView(
    await until(page, target, () => true, `${where}, reloaded`),
    scene,
    `${where}, reloaded`,
  );
  await enter(page, "points");
  await page.reload();
  await page.waitForFunction(() => window.__surfaceState);
  await page.waitForTimeout(1_000);
  assert.equal(await modeNow(page), "points", `${where}, but Points chosen`);
  assert.deepEqual(await toastsOf(page), [], `${where}: nothing to say`);
  assert.deepEqual(errors, [], where);
  await context.close();
}

async function opensInPoints(browser, dim, scene) {
  for (const openIn of [undefined, "points", "hologram", 7]) {
    const { page, context } = await open(browser, asking(scene, openIn));
    await page.waitForTimeout(1_000);
    const where = `${dim}, a link that asks for ${openIn}`;
    assert.deepEqual(await modesShown(page), ["points"], where);
    assert.deepEqual(await toastsOf(page), [], where);
    assertScene(await documentNow(page), scene, where);
    await context.close();
  }
}

async function still(browser, dim, scene, target) {
  const where = `${dim}, ${target ?? "points"}`;
  const { page, context } = await open(browser, asking(scene, target));
  await until(page, target ?? "points", () => true, where);
  // All of its points, and a first picture.
  await page.waitForTimeout(1_500);
  const picture = target ? null : await page.screenshot();
  await page.waitForTimeout(STILL_MS);
  assert(
    sameJson(view(await documentNow(page)), view(scene)),
    `${where}: the view after ten seconds`,
  );
  if (picture) {
    assert(
      picture.equals(await page.screenshot()),
      `${where}: the picture after ten seconds`,
    );
    assertView(await enter(page, "flame"), scene, `${where}, then Flame`);
    await enter(page, "points");
    assert(!(await turning(page)), `${where}: back from Flame`);
    await page.locator("canvas[tabindex]").focus();
    await page.keyboard.press("Space");
    assert(await turning(page, 20_000), `${where}: Space starts the motion`);
  } else {
    await enter(page, "points");
    assert(!(await turning(page)), `${where}: in Points it still waits`);
    await drag(page);
    assert(await turning(page, 20_000), `${where}: a drag starts the motion`);
  }
  assert.equal(await prefsOf(page), undefined, `${where}: the own setting`);
  await context.close();
  log(`${where}: the view stands still until it is moved`);
}

async function solidStill(browser, scene) {
  const { page, context } = await open(browser, asking(scene, "solid"));
  await until(page, "solid", () => true, "3D, Solid");
  await page.waitForTimeout(1_500);
  assertView(await documentNow(page), scene, "3D, Solid: the view");
  await drag(page);
  assert(await turning(page, 20_000), "3D, Solid: a drag starts the turntable");
  await context.close();
}

async function bareVisit(browser) {
  const { page, context } = await open(browser, "");
  assert(await turning(page, 20_000), "a visit without a link turns at once");
  await context.close();
}

async function close(browser, name, scene) {
  const [asked, unasked] = await Promise.all(
    ["surface", undefined].map(async (openIn) => {
      const { page, context } = await open(browser, asking(scene, openIn));
      if (!openIn) await click(page, "modeSurfaceBtn");
      await until(page, "surface", () => true, name);
      // A glide to frame the object would be over by now.
      await page.waitForTimeout(1_800);
      const { camera } = await documentNow(page);
      await context.close();
      return camera.radius;
    }),
  );
  assert.equal(asked, 1.4, `${name}: the close-up`);
  assert(unasked > 2, `${name}: without the request, from ${unasked}`);
  log(
    `${name}: a close-up at 1.4 stays; unasked, Surface goes to ${unasked.toFixed(1)}`,
  );
}

/** A first visit. `loads` counts the pages, and `beforeWorker` runs on the
 * first of them. */
async function firstVisit(
  browser,
  hash,
  { scripts = [], beforeWorker = async () => {} },
  check,
) {
  let letWorkerCome = () => {};
  const held = new Promise((resolve) => {
    letWorkerCome = resolve;
  });
  const server = await serveUnisolated(() => held);
  const context = await browser.newContext({
    viewport: { width: 420, height: 300 },
    reducedMotion: "no-preference",
  });
  try {
    for (const script of [TOAST_RECORDER, MODE_RECORDER, ...scripts]) {
      await context.addInitScript(script);
    }
    const page = await context.newPage();
    let loads = 0;
    page.on("load", () => loads++);
    await page.goto(`${server.url}/?surfacestate&surfacecompute${hash}`);
    await page.waitForFunction(() => window.__surfaceState);
    await clear(page);
    await beforeWorker(page);
    letWorkerCome();
    await page.waitForFunction(
      () => window.crossOriginIsolated && window.__surfaceState,
    );
    await clear(page);
    await check(page);
    assert.equal(loads, 2, "a first visit loads the page twice");
  } finally {
    await context.close();
    server.close();
  }
}

const FIRST_VISITS = {
  "in its renderer": async (browser, dim, scene) => {
    await firstVisit(
      browser,
      asking(scene, "surface"),
      { beforeWorker: (page) => until(page, "surface", () => true, dim) },
      async (page) => {
        await until(page, "surface", () => true, `${dim}, reloaded`);
        await page.waitForTimeout(STILL_MS);
        assertView(await documentNow(page), scene, `${dim}, first visit`);
        const modes = await modesShown(page);
        assert.deepEqual(
          modes.filter((mode) => mode !== "points"),
          ["surface"],
          `${dim}, first visit: entered once`,
        );
      },
    );
  },
  "before the browser knows what it has": async (browser, dim, scene) => {
    await firstVisit(
      browser,
      asking(scene, "surface"),
      {
        scripts: [SILENT_ADAPTER],
        beforeWorker: async (page) => {
          await page.waitForTimeout(1_000);
          assert.equal(await modeNow(page), "points", `${dim}, still waiting`);
        },
      },
      async (page) => {
        const opened = await until(page, "surface", () => true, dim);
        assertView(opened, scene, `${dim}, first visit, silent browser`);
      },
    );
  },
  "in Points": async (browser, dim, scene) => {
    await firstVisit(browser, asking(scene), {}, async (page) => {
      await page.waitForTimeout(STILL_MS);
      assertView(await documentNow(page), scene, `${dim}, first visit, Points`);
      await drag(page);
      assert(await turning(page, 20_000), `${dim}, first visit: a drag`);
    });
  },
  "moved before the reload": async (browser, dim, scene) => {
    await firstVisit(
      browser,
      asking(scene),
      { beforeWorker: drag },
      async (page) => {
        assert(await turning(page, 20_000), `${dim}: moved before the reload`);
      },
    );
  },
};

async function sameTab(browser, dim, scenes) {
  const other = dim === "3D" ? "4D" : "3D";
  const { page, context } = await open(browser, asking(scenes[other]));
  await enter(page, "solid");
  const left = await documentNow(page);
  await page.evaluate(
    (hash) => {
      location.hash = hash;
    },
    asking(scenes[dim], "surface"),
  );
  const isLink = (d) => sameJson(d.transforms, scenes[dim].transforms);
  const where = `${dim}, a link opened in the same tab`;
  assertView(await until(page, "surface", isLink, where), scenes[dim], where);
  await page.waitForTimeout(1_500);
  assertView(await documentNow(page), scenes[dim], `${where}, later`);
  await enter(page, "points");
  assert(!(await turning(page)), `${where}: its view stands still`);
  await page.goBack();
  const back = await until(
    page,
    "solid",
    (d) => sameJson(d.transforms, scenes[other].transforms),
    `${where}, then Back`,
  );
  assertView(back, left, `${where}, then Back`);
  await click(page, "modePointsBtn");
  await click(page, "surpriseBtn");
  await page.waitForTimeout(1_500);
  assert(await turning(page, 20_000), `${where}: another scene turns`);
  assert(
    !("openIn" in (await documentNow(page))),
    `${where}: and asks for none`,
  );
  await context.close();
  log(`${dim}: a link opened in the same tab, and Back`);
}

async function refused(browser, scenes) {
  const GLASS =
    "This link asks for Glass. Glass needs WebGPU. Enable hardware acceleration or try another browser.";
  for (const [name, openIn, message] of [
    ["3D", "glass", (said) => assert.equal(said, GLASS)],
    ["4D", "glass", (said) => assert.equal(said, GLASS)],
    [
      CHAIN_4D,
      "surface",
      (said) =>
        assert.match(
          said,
          /^This link asks for Surface\. Surface is unavailable: .*WebGPU/,
        ),
    ],
  ]) {
    const scene = scenes[name];
    const where = `${name} without WebGPU, a link that asks for ${openIn}`;
    const { page, context } = await open(browser, asking(scene, openIn), {
      scripts: [NO_ADAPTER],
    });
    await page.waitForFunction(() => window.__toasts.length > 0);
    // Long enough to be found and read.
    await page.waitForTimeout(4_000);
    assert(
      await page.evaluate(
        () => !document.getElementById("toast").classList.contains("hidden"),
      ),
      `${where}: the reason is still there`,
    );
    const said = await toastsOf(page);
    assert.equal(said.length, 1, `${where}: said once: ${said.join(" / ")}`);
    message(said[0]);
    assert.equal(await modeNow(page), "points", where);
    assertScene(await documentNow(page), scene, where);
    assert.equal(await prefsOf(page), undefined, `${where}: the own settings`);
    await context.close();
    log(`${where}: Points, and why`);
  }
  await firstVisit(
    browser,
    asking(scenes["3D"], "glass"),
    {
      scripts: [NO_ADAPTER],
      beforeWorker: (page) =>
        page.waitForFunction(() => window.__toasts.length > 0),
    },
    async (page) => {
      await page.waitForFunction(() => window.__toasts.length > 0);
      assert.deepEqual(await toastsOf(page), [GLASS], "after the reload");
      assert.equal(await modeNow(page), "points", "after the reload");
    },
  );
  log(
    "a first visit that cannot follow its link says why on the page that stays",
  );
}

const DIMS = Object.keys(SCENES);
const GROUPS = {
  copy: (browser, scenes) =>
    Promise.all(DIMS.map((dim) => copy(browser, dim, scenes[dim]))),
  open: async (browser, scenes) => {
    for (const target of Object.keys(NAMES)) {
      // Reloading two active Flame pages on SwiftShader can exhaust the
      // navigation timeout. Close each context before opening the next one.
      if (mode === "sw" && target === "flame") {
        for (const dim of DIMS)
          await opensIn(browser, dim, scenes[dim], target);
      } else {
        await Promise.all(
          DIMS.map((dim) => opensIn(browser, dim, scenes[dim], target)),
        );
      }
      log(`links that ask for ${NAMES[target]} open there, and reload there`);
    }
    await Promise.all(
      DIMS.map((dim) => opensInPoints(browser, dim, scenes[dim])),
    );
    log("links from before, and unknown requests, open in Points");
  },
  still: (browser, scenes) =>
    Promise.all([
      ...DIMS.map((dim) => still(browser, dim, scenes[dim])),
      ...DIMS.map((dim) => still(browser, dim, scenes[dim], "surface")),
      solidStill(browser, scenes["3D"]),
      bareVisit(browser),
    ]),
  close: async (browser, scenes) => {
    for (const name of Object.keys(REFRAMED)) {
      await close(browser, name, scenes[name]);
    }
  },
  first: (browser, scenes) =>
    Promise.all(
      Object.entries(FIRST_VISITS).map(async ([name, visit]) => {
        await Promise.all(DIMS.map((dim) => visit(browser, dim, scenes[dim])));
        log(`first visit, ${name}`);
      }),
    ),
  tab: (browser, scenes) =>
    Promise.all(DIMS.map((dim) => sameTab(browser, dim, scenes))),
  refused,
};

const LANES = [
  ["copy", "open", "tab"],
  ["still", "first"],
  ["close", "refused"],
];

await guardFreshDist({ url });
const browser = await launchSurfaceBrowser(mode);
try {
  if (!only || only.some((name) => name in GROUPS)) {
    const scenes = await compose(browser);
    log("scenes composed");
    const lane = async (names) => {
      for (const name of names) {
        if (!only || only.includes(name)) await GROUPS[name](browser, scenes);
      }
    };
    // Side by side on a graphics card; software has the one processor.
    if (mode === "sw") await lane(LANES.flat());
    else await Promise.all(LANES.map(lane));
  }
  if (!only || only.includes("framing")) {
    const renderers =
      mode === "sw" ? ["points"] : ["points", ...Object.keys(NAMES)];
    await checkSharedLinkFraming(browser, url, log, renderers);
  }
  log("PASS");
} finally {
  await browser.close();
}
