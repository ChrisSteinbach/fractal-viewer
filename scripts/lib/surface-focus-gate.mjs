/** Picking what Depth of Field keeps sharp, for the gates that drive the app
 * (surface-dof.verify.mjs, surface-real-light.verify.mjs). */
import { openPanelSection } from "./sphere-inversion-gate.mjs";

const isPicking = () =>
  document
    .getElementById("surfaceFocusPickBtn")
    .getAttribute("aria-pressed") === "true";

/** Press "Pick focus" and click the picture at a place, from 0 to 1 across and
 * down. Waits until the app has found what is there, and returns what the panel
 * says: whether it still waits for a click, and its hint. */
export async function pickFocus(page, [across, down]) {
  await openPanelSection(page, "surfaceDepthSection");
  if (!(await page.evaluate(isPicking)))
    await page.locator("#surfaceFocusPickBtn").click();
  const box = await page.locator("#container canvas").first().boundingBox();
  const x = box.x + across * box.width;
  const y = box.y + down * box.height;
  // A panel over the picture steps aside for the click.
  await page.waitForFunction(
    ([x, y]) => document.elementFromPoint(x, y)?.tagName === "CANVAS",
    [x, y],
    { timeout: 10_000 },
  );
  await page.mouse.click(x, y);
  await page.waitForFunction(
    () =>
      document
        .getElementById("surfaceFocusPickBtn")
        .getAttribute("aria-pressed") === "false" ||
      document
        .getElementById("surfaceFocusHint")
        .textContent.startsWith("Only backdrop"),
    undefined,
    { timeout: 20_000 },
  );
  return page.evaluate(() => ({
    waits:
      document
        .getElementById("surfaceFocusPickBtn")
        .getAttribute("aria-pressed") === "true",
    hint: document.getElementById("surfaceFocusHint").textContent.trim(),
  }));
}

/** The square of a picture around a place in it, as a PNG. */
export async function squareAround(page, png, [across, down], side) {
  const part = await page.evaluate(
    async ([b64, across, down, side]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes]));
      const x = Math.floor(across * picture.width) - (side >> 1);
      const y = Math.floor(down * picture.height) - (side >> 1);
      const copy = new OffscreenCanvas(side, side);
      copy.getContext("2d").drawImage(picture, -x, -y);
      const out = await (await copy.convertToBlob()).arrayBuffer();
      return btoa(String.fromCharCode(...new Uint8Array(out)));
    },
    [png.toString("base64"), across, down, side],
  );
  return Buffer.from(part, "base64");
}
