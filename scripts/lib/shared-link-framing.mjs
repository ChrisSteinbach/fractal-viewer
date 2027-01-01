/** Compare a saved scene's silhouette in units of its viewport's shorter side. */
import assert from "node:assert/strict";
import { click, documentNow, set, until } from "./page-controls.mjs";
import {
  captureScene,
  CLIPBOARD_STUB,
  decodeDocumentHash,
  near,
  openApp,
  waitSettled,
} from "./sphere-inversion-gate.mjs";

const DESKTOP = { width: 1440, height: 900 };
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const VIEW = { target: [0, 0, 0], radius: 2.4, theta: 0, phi: Math.PI / 2 };

const link = (scene, target) =>
  "#v1=" +
  Buffer.from(
    JSON.stringify({
      ...scene,
      openIn: target === "points" ? undefined : target,
    }),
  ).toString("base64url");

function assertPose(actual, scene, label) {
  assert.deepEqual(actual?.camera, scene.camera, `${label}: canonical camera`);
  assert(
    near(actual.fourD, scene.fourD),
    `${label}: canonical rotor and slice`,
  );
}

async function waitForPicture(page, target, fourD) {
  await until(page, target, () => true, `${target} framing`);
  if (target === "surface") {
    const result = await waitSettled(page, 90_000);
    assert(result.ok, "Surface settled");
    assert.equal(result.state.engine, fourD ? "compute" : "webgl");
  } else {
    await page.waitForFunction(
      (mode) => {
        if (mode === "glass") return window.__glassState()?.settled;
        if (mode === "points") {
          return (
            Number(
              document
                .getElementById("pointCount")
                .textContent.replace(/\D/g, ""),
            ) > 0
          );
        }
        return (
          document
            .getElementById(`${mode}Progress`)
            .style.getPropertyValue("--progress") === "100%"
        );
      },
      target,
      { timeout: 90_000 },
    );
  }
}

async function silhouette(page, decoder, threshold) {
  const png = await captureScene(page);
  return decoder.evaluate(
    async ({ source, threshold }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${source}`;
      await img.decode();
      const { width, height } = img;
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      let left = width;
      let right = -1;
      let top = height;
      let bottom = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x);
          if (Math.max(data[i], data[i + 1], data[i + 2]) <= threshold)
            continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      const side = Math.min(width, height);
      return {
        left: (left - width / 2) / side,
        right: (right + 1 - width / 2) / side,
        top: (top - height / 2) / side,
        bottom: (bottom + 1 - height / 2) / side,
      };
    },
    { source: png.toString("base64"), threshold },
  );
}

function matches(actual, expected, label) {
  for (const edge of Object.keys(expected)) {
    assert(
      Math.abs(actual[edge] - expected[edge]) < 0.045,
      `${label}: ${edge} ${actual[edge].toFixed(3)}, expected ${expected[edge].toFixed(3)}`,
    );
  }
}

async function fixture(browser, url, preset, fourD) {
  const { page, context } = await openApp(browser, { url });
  try {
    await set(page, "#presetSelect", preset);
    const scene = await until(
      page,
      "points",
      (d) => Boolean(d.fourD) === fourD && d.transforms.length > 10,
      preset,
    );
    if (fourD) {
      await set(page, "#fourDSliceToggle", true);
      await set(page, "#fourDSliceSlider", 0.12);
      scene.fourD = (await documentNow(page)).fourD;
    }
    return {
      ...scene,
      camera: { ...VIEW, ...(fourD ? { radius: 3.12, roll: 0.08 } : {}) },
      background: { mode: "custom", top: "#000000", bottom: "#000000" },
      groundPlane: false,
      fogDensity: 0,
      showGuides: false,
      flame: { ...scene.flame, iterations: 3_000_000, supersample: 1 },
      solid: { ...scene.solid, iterations: 4_000_000, floorEnabled: false },
      glass: { look: "sealed", surroundings: "scene" },
    };
  } finally {
    await context.close();
  }
}

async function checkView(browser, decoder, url, scene, renderer, log) {
  const query = `glassstate&surfacesamples=1${scene.fourD ? "&surfacecompute" : ""}`;
  const open = async (viewport) => {
    const app = await openApp(browser, {
      url,
      query,
      hash: link(scene, renderer),
      contextOptions: { viewport },
      initScripts: [[CLIPBOARD_STUB]],
    });
    try {
      await until(app.page, renderer, () => true, `${renderer} framing page`);
      if (await app.page.locator("#panel.open").count()) {
        await click(app.page, "menuToggle");
      }
      // Closing removes the open class immediately, but the sliding panel
      // stays visible until its CSS transition finishes. Its pixels would
      // otherwise be counted as part of the silhouette on fast settles.
      await app.page.locator("#panel").waitFor({ state: "hidden" });
      return app;
    } catch (error) {
      await app.context.close();
      throw error;
    }
  };
  const rendered = async (app) => {
    // Let resize invalidate any previous settle before reading the latch.
    await app.page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await waitForPicture(app.page, renderer, Boolean(scene.fourD));
    assert.deepEqual(app.errors, [], renderer);
    assertPose(await documentNow(app.page), scene, `${renderer}, rendered`);
    // The soft 4D slice leaves a faint projection beyond the bright slice.
    return silhouette(app.page, decoder, renderer === "points" ? 3 : 16);
  };
  const sample = async (viewport) => {
    const app = await open(viewport);
    try {
      return await rendered(app);
    } finally {
      await app.context.close();
    }
  };
  const label = `${scene.fourD ? "4D" : "3D"} ${renderer}`;
  const desktop = await sample(DESKTOP);
  assert(
    desktop.left < -0.26 &&
      desktop.left > -0.48 &&
      desktop.right > 0.26 &&
      desktop.right < 0.48 &&
      desktop.top > -0.5 &&
      desktop.bottom < 0.5,
    `${label}: desktop landmarks must span the square without touching its edges ${JSON.stringify(desktop)}`,
  );
  const phone = await open(PORTRAIT);
  try {
    const portrait = await rendered(phone);
    log(
      `${label} bounds, desktop ${JSON.stringify(desktop)}, portrait ${JSON.stringify(portrait)}`,
    );
    assert(
      portrait.left > -0.5 && portrait.right < 0.5,
      `${label}: portrait leaves a margin at both sides`,
    );
    matches(portrait, desktop, `${label}, portrait`);
    await click(phone.page, "copyLinkBtn");
    const copied = await phone.page.waitForFunction(() => window.__copiedLink);
    assertPose(
      decodeDocumentHash(await copied.jsonValue()),
      scene,
      `${label}, copied`,
    );
    await phone.page.reload();
    matches(await rendered(phone), portrait, `${label}, reloaded`);

    const landscape = await sample(LANDSCAPE);
    matches(landscape, desktop, `${label}, landscape`);
    await phone.page.setViewportSize(LANDSCAPE);
    matches(await rendered(phone), landscape, `${label}, rotated`);
    await phone.page.setViewportSize(PORTRAIT);
    matches(await rendered(phone), portrait, `${label}, rotated back`);

    if (renderer === "points") {
      await phone.page.locator("#container canvas").first().focus();
      await phone.page.keyboard.press("ArrowLeft");
      const moved = await documentNow(phone.page);
      assert.notEqual(
        moved.camera.theta,
        scene.camera.theta,
        `${label}: edit moved`,
      );
      await phone.page.evaluate(() =>
        window.dispatchEvent(new Event("pagehide")),
      );
      await phone.page.reload();
      await waitForPicture(phone.page, renderer, Boolean(scene.fourD));
      assertPose(
        await documentNow(phone.page),
        moved,
        `${label}, edited and reloaded`,
      );
    }
  } finally {
    await phone.context.close();
  }
}

export async function checkSharedLinkFraming(browser, url, log, renderers) {
  const decoder = await browser.newPage();
  try {
    for (const [preset, fourD] of [
      ["menger", false],
      ["hyperMenger", true],
    ]) {
      const scene = await fixture(browser, url, preset, fourD);
      for (const renderer of renderers)
        await checkView(browser, decoder, url, scene, renderer, log);
    }
  } finally {
    await decoder.close();
  }
}
