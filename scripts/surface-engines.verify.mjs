#!/usr/bin/env node
/** Built-app gate: Surface draws the same picture on both of its engines, WebGPU
 * and WebGL, in 3D and in 4D. The WGSL kernels are held to the estimators on the
 * processor by `npm run bench:surface`; this holds the GLSL tracers to the kernels.
 *
 * On SwiftShader only: a real card does not get the 4D WebGL program
 * (scripts/lib/browser.mjs), so nothing else looks at what that one draws.
 *
 *   npm run build && npm run preview &
 *   node scripts/surface-engines.verify.mjs [--url=...] [--only=<preset>,...]
 *
 * Both pictures of a scene go to scripts/out/surface-engines/.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import process from "node:process";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import {
  captureScene,
  CLIPBOARD_STUB,
  compareFrames,
  copyLink,
  imageContent,
  loadPreset,
  openApp,
  settleFromLink,
  stepBack,
} from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url", "only"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const out = "scripts/out/surface-engines";
const PATIENCE_MS = 300_000;
const log = (line) => console.log(`[surface-engines] ${line}`);
const SCENES = args.get("only")?.split(",") ?? [
  // 3D: maps that only shrink and move, an escape-time formula, a lens over it all
  "octahedron",
  "mandelboxClassic",
  "swirlTetrahedron",
  // 4D: maps that turn, a lens, tiles
  "doubleRotation",
  "swirlPentatope",
  "tiledPentatope",
];

const contextOptions = { viewport: { width: 660, height: 410 } };

/** Both engines open the same link: each page frames its own random points a
 * little differently. */
async function linkTo(browser, preset) {
  const { context, page } = await openApp(browser, {
    url,
    contextOptions,
    initScripts: [[CLIPBOARD_STUB]],
  });
  try {
    await loadPreset(page, preset);
    await stepBack(page, 2);
    const link = await copyLink(page);
    assert(link, `${preset} gives a link`);
    return link;
  } finally {
    await context.close();
  }
}

async function picture(browser, preset, link, engine) {
  const query = engine === "webgl" ? "surfacegl" : "surfacecompute";
  const { context, page, errors, settled, ms } = await settleFromLink(
    browser,
    { url, settle: PATIENCE_MS },
    link,
    `surfacesamples=1&${query}`,
    contextOptions,
  );
  try {
    assert(settled.ok, `${preset} settles on ${engine}`);
    assert.equal(settled.state.engine, engine, `${preset} is drawn by`);
    assert.deepEqual(errors, [], `no page errors with ${preset} on ${engine}`);
    log(`${preset} on ${engine}: ${(ms / 1000).toFixed(1)} s`);
    return await captureScene(page, `${out}/${preset}-${engine}.png`);
  } finally {
    await context.close();
  }
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser("sw");
let failures = 0;
try {
  const comparing = await browser.newPage();
  for (const preset of SCENES) {
    const link = await linkTo(browser, preset);
    const compute = await picture(browser, preset, link, "compute");
    const webgl = await picture(browser, preset, link, "webgl");
    const { distinctColors } = await imageContent(comparing, compute);
    const { meanDiff, over8 } = await compareFrames(comparing, compute, webgl);
    const same = distinctColors > 50 && over8 < 0.02;
    if (!same) failures++;
    log(
      `${same ? "ok" : "FAIL"} ${preset}: ` +
        `${distinctColors} colors, ${(100 * over8).toFixed(2)} % of the pixels ` +
        `differ, by ${meanDiff.toFixed(3)} levels on average`,
    );
  }
} finally {
  await browser.close();
}
log(failures === 0 ? "PASS" : "FAIL");
process.exitCode = failures === 0 ? 0 : 1;
