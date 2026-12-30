#!/usr/bin/env node
/**
 * Real-browser gate for Surface's retained depth-of-field presentation.
 *
 * It forces the shipped WebGL fallback, waits for a real settled frame, then
 * proves that enabling DoF changes pixels without restarting trace work,
 * disabling it restores the legacy image, and a radial background edit is
 * recomposited while the trace stays settled. WebGPU plus tiled Save-PNG is
 * covered by surface-export-tile.verify.mjs, and the lens of Real light by
 * surface-real-light.verify.mjs.
 *
 * Then it picks what is sharp by clicking the picture, here and on a 4D
 * Pentatope: the clicked place stays sharp and others blur, a click on the
 * backdrop goes on waiting, Esc stops that, and "Use centre" brings the first
 * picture back. The Pentatope runs on WebGPU, because the 4D WebGL tracer has
 * page-faulted an AMD driver (docs/surface-glsl-tracers.md).
 *
 * Usage: npm run build && npm run preview, then
 *   node scripts/surface-dof.verify.mjs [--url=https://localhost:4173]
 *     [--display=:0]
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { chromium } from "./lib/browser.mjs";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import { pickFocus, squareAround } from "./lib/surface-focus-gate.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=");
    return [key, value ?? "1"];
  }),
);
const base = (args.url ?? "https://localhost:4173").replace(/\/+$/, "");
const display = args.display ?? process.env.DISPLAY ?? ":0";
const outDir = path.resolve(".playwright-mcp");
const failures = [];
/** Around a picked place, this many pixels have to be sharp. */
const PICKED_SQUARE = 7;
/** The view of the 4D half. The app takes its framing and the middle of the
 * shape from random points, and they move by about one part in a hundred. That
 * is enough to put another depth of the Pentatope under a picked place, and this
 * check then failed one run in nine. */
const PENTATOPE_VIEW = {
  camera: {
    target: [0, 0, 0],
    radius: 2.234,
    theta: Math.PI / 4,
    phi: 1.056,
  },
  sliceAnchor: [0, 0, 0, 0.372],
};

function check(ok, message) {
  console.error(`[surface-dof] ${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) failures.push(message);
}

async function comparePngs(page, a, b) {
  return page.evaluate(
    async ([aB64, bB64]) => {
      const decode = async (b64) => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const g = canvas.getContext("2d");
        g.drawImage(bitmap, 0, 0);
        return g.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const x = await decode(aB64);
      const y = await decode(bB64);
      if (x.width !== y.width || x.height !== y.height) return Infinity;
      let sum = 0;
      for (let p = 0; p < x.data.length; p += 4) {
        sum += Math.abs(x.data[p] - y.data[p]);
        sum += Math.abs(x.data[p + 1] - y.data[p + 1]);
        sum += Math.abs(x.data[p + 2] - y.data[p + 2]);
      }
      return sum / (x.width * x.height * 3);
    },
    [a.toString("base64"), b.toString("base64")],
  );
}

const setDof = (page, on) =>
  page.$eval(
    "#surfaceDepthOfFieldCheckbox",
    (input, checked) => {
      input.checked = checked;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    on,
  );
/** Wait for a finished picture that stays: a new session can draw its first one
 * a second time right after it. */
async function settled(page) {
  const end = Date.now() + 180_000;
  for (let quiet = 0; quiet < 8; await page.waitForTimeout(100)) {
    if (Date.now() > end) throw new Error("no finished picture");
    const done = await page.evaluate(() => {
      const state = window.__surfaceState?.();
      return state?.settled === true && !state.previewActive;
    });
    quiet = done ? quiet + 1 : 0;
  }
}

/** A page of the app in Surface, with its first picture finished. With a view,
 * the preset is opened again from its link with that view in it. */
async function openSurface(browser, query, preset, view) {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 900, height: 560 },
    reducedMotion: "reduce",
  });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const load = async (hash) => {
    await page.goto(`${base}/?surfacestate&${query}&surfacesamples=1${hash}`, {
      waitUntil: "load",
      timeout: 30_000,
    });
    await page.waitForFunction(
      () => {
        const count = document.getElementById("pointCount")?.textContent ?? "";
        return (
          window.__surfaceState !== undefined &&
          Number(count.replace(/[^\d]/g, "")) > 0
        );
      },
      { timeout: 30_000 },
    );
  };
  await load("");
  if (preset) {
    await page.$eval(
      "#presetSelect",
      (select, value) => {
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      },
      preset,
    );
    // The shapes glide into each other.
    await page.waitForTimeout(3000);
  }
  if (view) {
    const link = new URL(page.url()).hash.replace(/^#v1=/, "");
    const scene = JSON.parse(Buffer.from(link, "base64url").toString());
    const pinned = JSON.stringify({
      ...scene,
      camera: view.camera,
      fourD: { ...scene.fourD, sliceAnchor: view.sliceAnchor },
    });
    // A new document: a change of the hash alone would not load one.
    await page.goto("about:blank");
    await load(`#v1=${Buffer.from(pinned).toString("base64url")}`);
  }
  await page.click("#modeSurfaceBtn");
  await settled(page);
  return { page, pageErrors };
}

/** The place nearest to `place` with nothing but the shape around it, whose
 * colors are bright against the backdrop. Framing comes from random points, so
 * the shape is up to a pixel elsewhere in every run. */
function onShape(page, png, [across, down]) {
  return page.evaluate(
    async ([b64, across, down]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const { width, height } = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(width, height);
      const pen = canvas.getContext("2d");
      pen.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0);
      const { data } = pen.getImageData(0, 0, width, height);
      const shape = (x, y) => {
        const p = (y * width + x) * 4;
        return Math.max(data[p], data[p + 1], data[p + 2]) > 70;
      };
      const around = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
      let best = null;
      for (let y = 4; y < height - 4; y++)
        for (let x = 4; x < width - 4; x++) {
          const far = Math.hypot(x - across * width, y - down * height);
          if (best && far >= best.far) continue;
          if (around.every((dy) => around.every((dx) => shape(x + dx, y + dy))))
            best = { far, place: [(x + 0.5) / width, (y + 0.5) / height] };
        }
      return best.place;
    },
    [png.toString("base64"), across, down],
  );
}

/** The part of a canvas screenshot that the panel leaves free. */
const besidePanel = (page, png) =>
  page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const panel = document.getElementById("panel").getBoundingClientRect();
    const width = Math.floor((panel.left / innerWidth) * picture.width);
    const free = new OffscreenCanvas(width, picture.height);
    free.getContext("2d").drawImage(picture, 0, 0);
    const out = await (await free.convertToBlob()).arrayBuffer();
    let text = "";
    for (const byte of new Uint8Array(out)) text += String.fromCharCode(byte);
    return btoa(text);
  }, png.toString("base64"));

/** Pick two places that are not equally far off, and one beside the shape. */
async function checkPicking({ page }, name, [one, other], beside) {
  const canvas = page.locator("canvas").first();
  const shot = async () => {
    await settled(page);
    return canvas.screenshot({ type: "png" });
  };
  await setDof(page, false);
  const sharp = await shot();
  await setDof(page, true);
  const centre = await shot();
  const places = [
    await onShape(page, sharp, one),
    await onShape(page, sharp, other),
  ];
  /** How far a picture is from the sharp one around a place. */
  const blurAt = async (picture, place) =>
    comparePngs(
      page,
      await squareAround(page, sharp, place, PICKED_SQUARE),
      await squareAround(page, picture, place, PICKED_SQUARE),
    );
  for (const [i, place] of places.entries()) {
    const { waits, hint } = await pickFocus(page, place);
    check(!waits && hint.startsWith("The picked place"), `${name}: ${hint}`);
    const picture = await shot();
    await writeFile(path.join(outDir, `surface-dof-${name}-${i}.png`), picture);
    const here = await blurAt(picture, place);
    const there = await blurAt(picture, places[1 - i]);
    // MEASURED in five runs: 0.06 to 3.2 here, and 3 to 270 times that there.
    // A click that does nothing cannot pass for both places.
    check(
      there > 3 && there > 2 * here,
      `${name}: sharp where it was picked (${here.toFixed(2)}/255), blurred at the other place (${there.toFixed(2)}/255)`,
    );
  }
  const { waits, hint } = await pickFocus(page, beside);
  check(waits && hint.startsWith("Only backdrop"), `${name}: ${hint}`);
  await page.keyboard.press("Escape");
  const pressed = await page.getAttribute(
    "#surfaceFocusPickBtn",
    "aria-pressed",
  );
  check(pressed === "false", `${name}: Esc stops the wait`);
  await page.click("#surfaceFocusCentreBtn");
  const [before, after] = [
    await besidePanel(page, centre),
    await besidePanel(page, await shot()),
  ].map((b64) => Buffer.from(b64, "base64"));
  const back = await comparePngs(page, before, after);
  check(back < 0.02, `${name}: the centre again (${back.toFixed(4)}/255)`);
}

async function main() {
  await guardFreshDist({ url: base });
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromium.executablePath(),
    headless: false,
    env: { ...process.env, DISPLAY: display },
    args: [
      "--ozone-platform=x11",
      "--enable-unsafe-webgpu",
      "--enable-features=Vulkan",
      "--ignore-gpu-blocklist",
      "--no-sandbox",
    ],
  });
  try {
    const flat = await openSurface(browser, "surfacegl");
    const { page, pageErrors } = flat;
    const probe = await page.evaluate(() => window.__surfaceState?.());
    check(probe?.engine === "webgl", `forced WebGL engine (${probe?.engine})`);
    check(
      probe?.backend?.software === false,
      `real GPU backend (${probe?.backend?.label ?? "unknown"})`,
    );
    const canvas = page.locator("canvas").first();
    const off = await canvas.screenshot({ type: "png" });

    const traceStayedSettled = () =>
      page.evaluate(() => {
        const state = window.__surfaceState?.();
        return (
          state?.settled === true &&
          state.previewActive === false &&
          state.settleActive === false
        );
      });

    await setDof(page, true);
    await page.waitForTimeout(500);
    check(await traceStayedSettled(), "enabling DoF did not restart tracing");
    const on = await canvas.screenshot({ type: "png" });
    const onDiff = await comparePngs(page, off, on);
    check(onDiff > 0.01, `DoF changed pixels (mean ${onDiff.toFixed(4)}/255)`);

    await setDof(page, false);
    await page.waitForTimeout(250);
    const offAgain = await canvas.screenshot({ type: "png" });
    const identityDiff = await comparePngs(page, off, offAgain);
    check(
      identityDiff < 0.02,
      `off path restored legacy pixels (mean ${identityDiff.toFixed(4)}/255)`,
    );

    await checkPicking(
      flat,
      "3d",
      [
        [0.26, 0.55],
        [0.385, 0.27],
      ],
      [0.5, 0.86],
    );

    await setDof(page, true);
    await page.$eval("#background", (select) => {
      select.value = "haze";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.$eval("#backgroundShape", (select) => {
      select.value = "radial";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(500);
    check(
      await traceStayedSettled(),
      "radial background edit with DoF did not retrace",
    );
    const radial = await canvas.screenshot({ type: "png" });
    const radialDiff = await comparePngs(page, on, radial);
    check(
      radialDiff > 0.1,
      `live radial background changed filtered pixels (mean ${radialDiff.toFixed(4)}/255)`,
    );

    await writeFile(path.join(outDir, "surface-dof-webgl-off.png"), off);
    await writeFile(path.join(outDir, "surface-dof-webgl-on.png"), on);
    await writeFile(path.join(outDir, "surface-dof-webgl-radial.png"), radial);
    check(pageErrors.length === 0, `no page errors (${pageErrors.join("; ")})`);
    await page.close();

    const turned = await openSurface(
      browser,
      "surfacecompute",
      "pentatope",
      PENTATOPE_VIEW,
    );
    const engine = await turned.page.evaluate(
      () => window.__surfaceState?.().engine,
    );
    check(engine === "compute", `WebGPU engine in 4D (${engine})`);
    await checkPicking(
      turned,
      "4d",
      [
        [0.247, 0.295],
        [0.236, 0.69],
      ],
      [0.5, 0.86],
    );
    check(
      turned.pageErrors.length === 0,
      `no page errors in 4D (${turned.pageErrors.join("; ")})`,
    );
    await turned.page.close();
  } finally {
    await browser.close();
  }

  console.error(
    failures.length === 0
      ? "[surface-dof] PASS"
      : `[surface-dof] FAIL (${failures.join("; ")})`,
  );
  process.exit(failures.length === 0 ? 0 : 1);
}

await main();
