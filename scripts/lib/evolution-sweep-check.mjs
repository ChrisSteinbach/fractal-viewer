/** Exercise the built Lab's exact parameter grid and its ordinary Undo load. */
import assert from "node:assert/strict";
import { click, documentNow, set, until } from "./page-controls.mjs";
import { near, openApp, sameJson } from "./sphere-inversion-gate.mjs";

const CENTER = 12;
const SAMPLE = 6;
const MAP = 1;

async function openSweep(page) {
  await click(page, "mutateBtn");
  await page.locator("#evolutionSweepToggle").click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll("#evolutionSweepGrid .mutation-cell").length ===
      25,
  );
}

const useAxis = async (page, direction, parameter, step) => {
  await page.selectOption(`#evolutionSweep${direction}Parameter`, parameter);
  await set(page, `#evolutionSweep${direction}Step`, step);
};

async function picture(page, index) {
  const canvas = page
    .locator("#evolutionSweepGrid .mutation-cell")
    .nth(index)
    .locator("canvas");
  return canvas.evaluate((element) => element.toDataURL());
}

function assertOnlySweptSettings(before, after, fourD) {
  const expected = structuredClone(before);
  const map = expected.transforms[MAP];
  if (fourD) {
    const rotation = (map.w?.rotation?.xw ?? 0) - Math.PI / 18;
    assert(Math.abs(after.transforms[MAP].w.rotation.xw - rotation) < 0.00006);
    map.w = {
      ...map.w,
      position: Number(((map.w?.position ?? 0) + 0.1).toFixed(4)),
      rotation: { ...map.w?.rotation, xw: after.transforms[MAP].w.rotation.xw },
    };
  } else {
    map.position[0] = Number((map.position[0] - 0.1).toFixed(4));
    map.scale[1] = Number((map.scale[1] + 0.05).toFixed(4));
  }
  assert(
    near(after, expected),
    "adoption writes exactly the two settings and holds the Saved view",
  );
}

export async function checkEvolutionSweep(browser, url, dim, log) {
  const fourD = dim === "4D";
  const { page, context, errors } = await openApp(browser, {
    url,
    query: "surfacecompute",
    contextOptions: { viewport: { width: 900, height: 850 } },
  });
  const horizontal = fourD ? "rotation-xw" : "position-x";
  const vertical = fourD ? "position-w" : "scale-y";
  const xStep = fourD ? 10 : 0.1;
  const yStep = fourD ? 0.1 : 0.05;
  const choose = async () => {
    await useAxis(page, "X", horizontal, xStep);
    await useAxis(page, "Y", vertical, yStep);
  };
  try {
    await set(page, "#presetSelect", fourD ? "pentatope" : "sierpinski");
    await until(
      page,
      "points",
      (doc) =>
        Boolean(doc.fourD) === fourD &&
        doc.transforms.length === (fourD ? 5 : 4),
      `${dim} base`,
    );
    if (fourD) {
      await set(page, "#fourDSliceToggle", true);
      await set(page, "#fourDSliceSlider", 0.12);
    }
    // The Camera View is the first row, followed by the transforms.
    await page
      .locator("#transformList button")
      .nth(MAP + 1)
      .evaluate((row) => row.click());
    await openSweep(page);
    assert.equal(
      await page.locator("#evolutionSweepTarget").textContent(),
      "Transform 2",
    );
    await page.locator("#mutationCloseBtn").focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "evolutionSweepXParameter",
    );
    const before = await documentNow(page);
    await choose();
    const middle = await picture(page, CENTER);
    const nearby = await picture(page, SAMPLE);
    assert.notEqual(
      middle,
      nearby,
      `${dim}: the swept combination changes the rendered preview`,
    );
    if (fourD) {
      await set(page, "#evolutionSweepXStep", 200);
      const outside = page
        .locator("#evolutionSweepGrid .mutation-cell")
        .filter({ hasText: "Outside range" });
      assert(
        (await outside.count()) > 0,
        "4D: an out-of-range W rotation is visible",
      );
      assert(await outside.first().isDisabled());
    }
    // Abandon an in-flight batch, then reopen with its former inputs.
    await page.evaluate(() => {
      const step = document.getElementById("evolutionSweepXStep");
      step.value = "0.3";
      step.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("mutationCloseBtn").click();
    });
    assert(
      sameJson(before, await documentNow(page)),
      `${dim}: cancel preserves the document and view`,
    );
    await openSweep(page);
    await choose();
    assert.equal(
      await picture(page, CENTER),
      middle,
      `${dim}: identical center preview`,
    );
    assert.equal(
      await picture(page, SAMPLE),
      nearby,
      `${dim}: identical candidate preview`,
    );
    await page
      .locator("#evolutionSweepGrid .mutation-cell")
      .nth(SAMPLE)
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector("#evolutionSweepStatus")
        ?.textContent?.startsWith("Applied settings"),
    );
    assertOnlySweptSettings(before, await documentNow(page), fourD);
    assert.equal(
      await picture(page, CENTER),
      nearby,
      `${dim}: adoption recenters on the preview`,
    );
    await click(page, "mutationCloseBtn");
    await page.locator("#container canvas").first().focus();
    await page.keyboard.press("Control+z");
    await until(
      page,
      "points",
      (doc) => near(doc, before),
      `${dim}: one Undo restores the original`,
    );
    if (!fourD) {
      await page.setViewportSize({ width: 390, height: 844 });
      await openSweep(page);
      const row = await page
        .locator("#evolutionSweepGrid .mutation-cell")
        .evaluateAll((cells) =>
          cells.slice(0, 5).map((cell) => {
            const { left, right, top, width } = cell.getBoundingClientRect();
            return { left, right, top, width };
          }),
        );
      assert(
        row.every(
          (cell) =>
            cell.top === row[0].top &&
            cell.width >= 44 &&
            cell.left >= 0 &&
            cell.right <= 390,
        ),
        "all five mobile cells fit on one row with 44 px targets",
      );
      await click(page, "mutationCloseBtn");
    }
    assert.deepEqual(errors, [], dim);
    log(
      `${dim}: 25 previews, deterministic render, cancel, exact adoption, recenter and one Undo passed`,
    );
  } finally {
    await context.close();
  }
}
