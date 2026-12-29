#!/usr/bin/env node
/** Built-app gate for how Surface draws on WebGL when one picture takes many
 * frames, in 3D and in 4D:
 *   1. drag: while the view moves, the screen shows coarse pictures of the new
 *      view, never the finished one of before. Released, it is sharp again;
 *   2. trace: the full picture of a heavy object comes strip by strip and the
 *      page goes on drawing. In one piece it took half an hour here, and ended
 *      the graphics process;
 *   3. interrupt: a drag cuts into that trace and shows its coarse picture.
 * Record: docs/surface-strip-pipeline.md, "Preview coalescing".
 *
 *   npm run build && npm run preview &
 *   node scripts/surface-tier.verify.mjs [--url=...]
 *
 * On SwiftShader only: a graphics card is done before the next frame. Pictures go
 * to scripts/out/surface-tier/.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import process from "node:process";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { gateArgs } from "./lib/gate-args.mjs";
import {
  captureScene,
  imageContent,
  loadPreset,
  openApp,
  stepBack,
  waitSettled,
} from "./lib/sphere-inversion-gate.mjs";
import { launchSurfaceBrowser } from "./lib/surface-browser-runner.mjs";

const args = gateArgs(["url"]);
const url = String(args.get("url") ?? "https://localhost:4173").replace(
  /\/+$/,
  "",
);
const out = "scripts/out/surface-tier";
const PATIENCE_MS = 180_000;

const CASES = [
  { name: "3d", light: "sierpinski", heavy: "menger" },
  { name: "4d", light: "pentatope", heavy: "tesseract" },
];

const state = (page) => page.evaluate(() => window.__surfaceState());

/** The first picture that satisfies `wanted`, looked for without a pause. */
async function pictureOf(page, file, wanted, what) {
  const deadline = Date.now() + PATIENCE_MS;
  while (Date.now() < deadline) {
    const picture = await captureScene(page, file);
    if (await wanted(picture)) return picture;
  }
  throw new Error(`no picture ${what} in ${PATIENCE_MS / 1000} s`);
}

/** The view is held and moves until `during` is through. */
async function dragging(page, during) {
  await page.mouse.move(180, 300);
  await page.mouse.down();
  let held = true;
  const moves = (async () => {
    for (let step = 1; held; step++) {
      await page.mouse.move(180 + 8 * (step % 20), 300 - 4 * (step % 20));
      await page.waitForTimeout(100);
    }
  })();
  try {
    return await during();
  } finally {
    held = false;
    await moves;
    await page.mouse.up();
  }
}

async function runCase(browser, { name, light, heavy }) {
  const log = (line) => console.log(`[surface-tier] ${name}: ${line}`);
  const { context, page, errors } = await openApp(browser, {
    url,
    query: "surfacegl&surfacesamples=1",
    contextOptions: { viewport: { width: 660, height: 410 } },
  });
  const file = (picture) => `${out}/${name}-${picture}.png`;
  /** The object, upscaled: the sharp one has a thousand hard edges and more. */
  const coarse = async (picture) => {
    const { distinctColors, hardEdges } = await imageContent(page, picture);
    return distinctColors > 50 && hardEdges < 100;
  };
  const sharp = async (picture) =>
    (await imageContent(page, picture)).hardEdges > 500;
  try {
    await loadPreset(page, light);
    await stepBack(page, 2);
    await page.click("#modeSurfaceBtn");
    assert((await waitSettled(page, PATIENCE_MS)).ok, "the light one settles");
    assert(
      await sharp(await captureScene(page, file("before"))),
      "it is sharp",
    );
    await dragging(page, () =>
      pictureOf(page, file("dragged"), coarse, "of the moved view"),
    );
    assert((await waitSettled(page, PATIENCE_MS)).ok, "it settles again");
    assert(await sharp(await captureScene(page, file("after"))), "sharp again");
    log("a drag shows coarse pictures, and the view gets sharp again");

    await page.click("#modePointsBtn");
    await loadPreset(page, heavy);
    await page.click("#modeSurfaceBtn");
    await page.waitForFunction(
      () => window.__surfaceState().settleActive,
      undefined,
      { timeout: PATIENCE_MS },
    );
    let last = await captureScene(page, file("trace-1"));
    for (const nth of [2, 3]) {
      last = await pictureOf(
        page,
        file(`trace-${nth}`),
        async (picture) => !picture.equals(last),
        "of the trace's progress",
      );
    }
    assert(
      !(await state(page)).settled,
      "the heavy one takes longer than that",
    );
    log("the trace of a heavy object shows its progress");

    await dragging(page, () =>
      pictureOf(page, file("interrupted"), coarse, "of the drag"),
    );
    log("a drag cuts into it");
    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await context.close();
  }
}

await guardFreshDist({ url });
mkdirSync(out, { recursive: true });
const browser = await launchSurfaceBrowser("sw");
try {
  for (const each of CASES) await runCase(browser, each);
  console.log("[surface-tier] PASS");
} finally {
  await browser.close();
}
