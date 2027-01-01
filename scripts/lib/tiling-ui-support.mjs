import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const POLL_MS = 150;

export const SETTLE_SAMPLES = 8;

const NON_BACKDROP_TOLERANCE = 10;

const STRUCTURAL_DELTA = 12;

const OVERLAYS = [
  "#panel",
  "#help",
  "#legend",
  "#menuToggle",
  "#loading",
  "#error",
  "#updateBanner",
  "#renderError",
  "#toast",
];

export class CheckingError extends Error {}

export function decodeHash(hash) {
  const match = /^#v1=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!match) throw new Error("location has no valid #v1= document");
  return JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
}

export function encodeHash(document) {
  return `#v1=${Buffer.from(JSON.stringify(document), "utf8").toString("base64url")}`;
}

export async function readDocument(page) {
  return decodeHash(await page.evaluate(() => window.location.hash));
}

export async function waitForDocument(page, predicate, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await readDocument(page);
      if (predicate(last)) return { ok: true, document: last };
    } catch {
      // The boot save and an edit's debounced save can leave the hash absent
      // for a short interval. The deadline distinguishes that from a failure.
    }
    await page.waitForTimeout(POLL_MS);
  }
  return { ok: false, document: last };
}

async function waitForHashChange(page, before, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const hash = await page.evaluate(() => window.location.hash);
    if (hash && hash !== before) return true;
    await page.waitForTimeout(POLL_MS);
  }
  return false;
}

/** Capture the app's own Copy-link payload without depending on host
 * clipboard permissions. The override belongs to this document, which is all
 * this one-shot check needs; navigating to the captured link replaces it. */
export async function copyShareLink(page, timeout = 15_000) {
  await page.evaluate(() => {
    delete window.__tilingShareLink;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.__tilingShareLink = text;
        },
      },
    });
  });
  await openSection(page, "shareSection");
  await page.locator("#copyLinkBtn").click();
  await page.waitForFunction(
    () => typeof window.__tilingShareLink === "string",
    undefined,
    { timeout },
  );
  return page.evaluate(() => window.__tilingShareLink);
}

export async function openApp(browser, args) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: args.width, height: args.height },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  // Observe the production Worker boundary without replacing its computation
  // or messages. A cloud request/reply proves Points did not quietly take its
  // fallback; Flame starts/events prove the accumulator ran in its real host.
  await page.addInitScript(() => {
    const probe = { workers: [] };
    Object.defineProperty(window, "__tilingCloudWorkerProbe", {
      value: probe,
      configurable: true,
    });
    const NativeWorker = window.Worker;
    if (typeof NativeWorker !== "function") return;
    const cloneJson = (value) => {
      if (value === undefined || value === null) return null;
      return JSON.parse(JSON.stringify(value));
    };
    const InstrumentedWorker = new Proxy(NativeWorker, {
      construct(target, argumentsList) {
        const worker = Reflect.construct(target, argumentsList);
        const entry = {
          url: String(argumentsList[0] ?? ""),
          terminated: false,
          sequence: 0,
          requests: [],
          replies: [],
        };
        probe.workers.push(entry);
        const nativePostMessage = worker.postMessage.bind(worker);
        worker.postMessage = (message, transfer) => {
          entry.requests.push({
            sequence: ++entry.sequence,
            type: typeof message?.type === "string" ? message.type : "cloud",
            id: Number.isSafeInteger(message?.id) ? message.id : null,
            fourD:
              message?.type === "start"
                ? message?.fourD !== undefined
                : message?.fourD === true,
            numPoints: Number.isSafeInteger(message?.numPoints)
              ? message.numPoints
              : null,
            tiling: cloneJson(message?.tiling),
            seed: Number.isSafeInteger(message?.seed) ? message.seed : null,
            gpuPreference: message?.gpuPreference ?? null,
            iterationsBudget: Number.isSafeInteger(message?.iterationsBudget)
              ? message.iterationsBudget
              : null,
            view: cloneJson(message?.view),
            viewRevision: Number.isSafeInteger(message?.viewRevision)
              ? message.viewRevision
              : null,
          });
          return transfer === undefined
            ? nativePostMessage(message)
            : nativePostMessage(message, transfer);
        };
        worker.addEventListener("message", (event) => {
          const data = event.data;
          const reply = {
            sequence: ++entry.sequence,
            type: typeof data?.type === "string" ? data.type : "cloud",
            id: Number.isSafeInteger(data?.id) ? data.id : null,
            fourD: data?.fourD === true,
            count: Number.isSafeInteger(data?.count) ? data.count : null,
            pointTiling: cloneJson(data?.pointTiling),
            outcome: cloneJson(data?.outcome),
            backend: data?.backend ?? null,
            adapter: data?.adapter ?? null,
            software: data?.software === true,
            iterationsDone: Number.isFinite(data?.iterationsDone)
              ? data.iterationsDone
              : null,
            iterationsBudget: Number.isFinite(data?.iterationsBudget)
              ? data.iterationsBudget
              : null,
            viewRevision: Number.isSafeInteger(data?.viewRevision)
              ? data.viewRevision
              : null,
            hierarchy:
              data?.type === "grid" &&
              (data?.hierarchy?.status === "present" ||
                data?.hierarchy?.status === "absent")
                ? data.hierarchy.status
                : null,
            noteBeforeDispatch:
              document.getElementById("tilingNote")?.textContent ?? "",
            noteAfterDispatch: null,
          };
          entry.replies.push(reply);
          // main.ts's onmessage handler runs in this same event dispatch. The
          // next task records the label after that result was offered to the
          // scene; a two-million-point successor cannot overtake this sample.
          setTimeout(() => {
            reply.noteAfterDispatch =
              document.getElementById("tilingNote")?.textContent ?? "";
          }, 0);
        });
        const nativeTerminate = worker.terminate.bind(worker);
        worker.terminate = () => {
          entry.terminated = true;
          entry.sequence++;
          return nativeTerminate();
        };
        // A page-callable crash for the fallback sub-leg. A bare terminate()
        // fires no error event and the generator would stay healthy, so the
        // hook ALSO raises the error event main.ts's `worker.onerror` wiring
        // treats as a fatal worker failure (cloud-generator.ts then flips
        // permanently to its synchronous fallback).
        entry.crash = () => {
          entry.terminated = true;
          entry.sequence++;
          worker.dispatchEvent(
            new ErrorEvent("error", {
              message: "simulated worker crash (tiling-ui gate)",
            }),
          );
        };
        return worker;
      },
    });
    Object.defineProperty(window, "Worker", {
      value: InstrumentedWorker,
      configurable: true,
      writable: true,
    });
  });
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  try {
    await page.goto(`${args.url}/?surfacestate`, {
      waitUntil: "load",
      timeout: 60_000,
    });
    await page.waitForFunction(
      () => {
        const count = document.getElementById("pointCount")?.textContent ?? "";
        return (
          typeof window.__surfaceState === "function" &&
          Number(count.replace(/[^\d]/g, "")) > 0
        );
      },
      undefined,
      { timeout: 60_000, polling: 100 },
    );
    const required = [
      "presetSelect",
      "tilingSection",
      "tilingEnabledCheckbox",
      "tilingKind",
      "tilingGroup",
      "tilingCellScaleSlider",
      "tilingClip",
      "tilingNote",
    ];
    const missing = await page.evaluate(
      (ids) => ids.filter((id) => document.getElementById(id) === null),
      required,
    );
    if (missing.length) {
      throw new CheckingError(
        `required controls missing: ${missing.join(", ")}`,
      );
    }
    return { context, page, pageErrors, consoleErrors };
  } catch (error) {
    await context.close().catch(() => {});
    if (error instanceof CheckingError) throw error;
    throw new CheckingError(
      `app boot failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function openSection(page, id) {
  await openPanel(page);
  const section = page.locator(`#${id}`);
  if ((await section.count()) !== 1) {
    throw new CheckingError(`missing panel section #${id}`);
  }
  if (!(await section.evaluate((element) => element.open))) {
    await section.locator(":scope > summary").click();
  }
  await page.waitForFunction(
    (sectionId) => document.getElementById(sectionId)?.open === true,
    id,
    { timeout: 5_000 },
  );
}

export async function closePanel(page) {
  const panel = page.locator("#panel");
  if (await panel.evaluate((element) => element.classList.contains("open"))) {
    await page.locator("#menuToggle").click();
  }
  await page.waitForFunction(
    () => !document.getElementById("panel")?.classList.contains("open"),
    undefined,
    { timeout: 5_000 },
  );
  // The class flips at the start of the 320ms slide. Camera/canvas viewport
  // state must be sampled only after that layout transition has settled.
  await page.waitForTimeout(400);
}

export async function openPanel(page) {
  const panel = page.locator("#panel");
  if (
    !(await panel.evaluate((element) => element.classList.contains("open")))
  ) {
    await page.locator("#menuToggle").click();
  }
  await page.waitForFunction(
    () => document.getElementById("panel")?.classList.contains("open") === true,
    undefined,
    { timeout: 5_000 },
  );
}

/** Choose a preset through the one-shot menu and wait for its debounced
 * document write. This does not enter Surface itself: a showcase's renderer
 * hint must perform that transition unaided. */
export async function loadPreset(page, key) {
  await openSection(page, "presetSection");
  const before = await page.evaluate(() => window.location.hash);
  await page.locator("#presetSelect").selectOption(key);
  return waitForHashChange(page, before);
}

export async function visibleErrorText(page) {
  return page.evaluate(() =>
    ["#error", "#renderError"]
      .map((selector) => document.querySelector(selector))
      .filter((element) => {
        if (!element || element.classList.contains("hidden")) return false;
        const style = getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) !== 0
        );
      })
      .map((element) => element.textContent ?? "")
      .join(" ")
      .trim(),
  );
}

export async function captureCanvas(page, args, name) {
  const priorVisibility = await page.evaluate((selectors) => {
    const prior = [];
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        prior.push([selector, element.style.getPropertyValue("visibility")]);
        element.style.setProperty("visibility", "hidden", "important");
      }
    }
    return prior;
  }, OVERLAYS);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
  );
  const canvas = page.locator("#container canvas").first();
  if ((await canvas.count()) !== 1)
    throw new CheckingError("main canvas missing");
  const png = await canvas.screenshot({ type: "png" });
  await page.evaluate(
    ({ selectors, prior }) => {
      let at = 0;
      for (const selector of selectors) {
        for (const element of document.querySelectorAll(selector)) {
          const entry = prior[at++];
          if (entry?.[1]) {
            element.style.setProperty("visibility", entry[1]);
          } else {
            element.style.removeProperty("visibility");
          }
        }
      }
    },
    { selectors: OVERLAYS, prior: priorVisibility },
  );
  const metrics = await page.evaluate(
    async ({ base64, tolerance }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const width = 128;
      const height = Math.max(
        1,
        Math.round((image.naturalHeight / image.naturalWidth) * width),
      );
      const scratch = document.createElement("canvas");
      scratch.width = width;
      scratch.height = height;
      const context = scratch.getContext("2d");
      if (!context) throw new Error("2D screenshot decode context unavailable");
      context.drawImage(image, 0, 0, width, height);
      const data = context.getImageData(0, 0, width, height).data;
      const pixel = (x, y) => {
        const at = (y * width + x) * 4;
        return [data[at], data[at + 1], data[at + 2]];
      };
      const corners = [
        pixel(0, 0),
        pixel(width - 1, 0),
        pixel(0, height - 1),
        pixel(width - 1, height - 1),
      ];
      let nonBackdrop = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = pixel(x, y);
          const backdrop = corners.some(
            (corner) =>
              Math.abs(corner[0] - p[0]) <= tolerance &&
              Math.abs(corner[1] - p[1]) <= tolerance &&
              Math.abs(corner[2] - p[2]) <= tolerance,
          );
          if (!backdrop) nonBackdrop++;
        }
      }
      return {
        coverage: nonBackdrop / (width * height),
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
    },
    { base64: png.toString("base64"), tolerance: NON_BACKDROP_TOLERANCE },
  );
  await mkdir(args.outdir, { recursive: true });
  await writeFile(path.join(args.outdir, `${name}.png`), png);
  return { metrics, png };
}

export async function screenshotDiff(page, a, b) {
  return page.evaluate(
    async ({ a64, b64, threshold }) => {
      async function decode(base64) {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2D screenshot diff context unavailable");
        context.drawImage(image, 0, 0);
        return {
          width: canvas.width,
          height: canvas.height,
          data: context.getImageData(0, 0, canvas.width, canvas.height).data,
        };
      }
      const A = await decode(a64);
      const B = await decode(b64);
      if (A.width !== B.width || A.height !== B.height) {
        throw new Error(
          `screenshot size mismatch ${A.width}x${A.height} vs ${B.width}x${B.height}`,
        );
      }
      // Compare the canvas scene region rather than DOM chrome or the least
      // stable compositor edge band. Both frames use the identical live
      // camera; clearing tiling is the only document edit between them.
      const x0 = Math.floor(A.width * 0.05);
      const x1 = Math.ceil(A.width * 0.95);
      const y0 = Math.floor(A.height * 0.05);
      const y1 = Math.ceil(A.height * 0.95);
      let compared = 0;
      let structural = 0;
      let maxDelta = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const at = (y * A.width + x) * 4;
          const delta = Math.max(
            Math.abs(A.data[at] - B.data[at]),
            Math.abs(A.data[at + 1] - B.data[at + 1]),
            Math.abs(A.data[at + 2] - B.data[at + 2]),
          );
          compared++;
          if (delta > threshold) structural++;
          if (delta > maxDelta) maxDelta = delta;
        }
      }
      return {
        fraction: compared > 0 ? structural / compared : 0,
        structural,
        compared,
        maxDelta,
      };
    },
    {
      a64: a.toString("base64"),
      b64: b.toString("base64"),
      threshold: STRUCTURAL_DELTA,
    },
  );
}

export async function setRangeValue(page, selector, value) {
  await page.locator(selector).evaluate((element, next) => {
    if (!(element instanceof HTMLInputElement)) {
      throw new Error(`${element.id || "range"} is not an input`);
    }
    element.value = String(next);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

export function exact(value) {
  return JSON.stringify(value);
}

export async function waitForExactTiling(page, wanted, timeout = 15_000) {
  return waitForDocument(
    page,
    (document) => exact(document.tiling) === exact(wanted),
    timeout,
  );
}

export async function waitForModeNote(
  page,
  buttonId,
  expression,
  timeout = 10_000,
) {
  await page.locator(`#${buttonId}`).click();
  const deadline = Date.now() + timeout;
  let note = "";
  while (Date.now() < deadline) {
    const state = await page.evaluate(
      ({ id }) => ({
        pressed:
          document.getElementById(id)?.getAttribute("aria-pressed") === "true",
        note: document.getElementById("tilingNote")?.textContent ?? "",
      }),
      { id: buttonId },
    );
    note = state.note;
    if (state.pressed && expression.test(note)) return { ok: true, note };
    await page.waitForTimeout(POLL_MS);
  }
  return { ok: false, note };
}

export async function waitForTilingNote(page, expression, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  let note = "";
  while (Date.now() < deadline) {
    note = await page.evaluate(
      () => document.getElementById("tilingNote")?.textContent ?? "",
    );
    if (expression.test(note)) return { ok: true, note };
    await page.waitForTimeout(POLL_MS);
  }
  return { ok: false, note };
}
