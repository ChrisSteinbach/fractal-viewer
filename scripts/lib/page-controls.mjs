/** Working the built app through its own controls, and reading what a visitor
 * would share: for the checks that are about scenes, links and views. The page
 * has to be opened with `?surfacestate` (`openApp`). */
import assert from "node:assert/strict";

export const click = (page, id) =>
  page.evaluate((id) => document.getElementById(id).click(), id);

export const set = (page, selector, value) =>
  page.evaluate(
    ([selector, value]) => {
      const el = document.querySelector(selector);
      if (el.type === "checkbox") {
        if (el.checked !== value) el.click();
        return;
      }
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [selector, value],
  );

/** The document a visitor would share now, the live view in it. Reading it
 * also ends the edit in progress, as leaving the page would. The address is
 * caught on its way to the browser and stays as it is. */
export const documentNow = (page) =>
  page.evaluate(() => {
    let address = "";
    history.replaceState = (_state, _title, to) => {
      address = to;
    };
    window.dispatchEvent(new Event("pagehide"));
    delete history.replaceState;
    const wire = address.replace(/^#v1=/, "");
    return JSON.parse(atob(wire.replace(/-/g, "+").replace(/_/g, "/")));
  });

export const modeNow = (page) =>
  page.evaluate(() => window.__surfaceState().mode);

/** Wait until the renderer is `target` and the document passes. A software
 * renderer can hold the page for half a minute. */
export async function until(page, target, passes, what) {
  const started = Date.now();
  for (;;) {
    const late = Date.now() - started > 60_000;
    const mode = await modeNow(page);
    if (mode === target) {
      const document = await documentNow(page);
      if (passes(document)) return document;
    }
    const found = mode === target ? "with another document" : `still ${mode}`;
    assert(!late, `${what}: ${found}`);
    await page.waitForTimeout(60);
  }
}
