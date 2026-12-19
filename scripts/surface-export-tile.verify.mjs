#!/usr/bin/env node
/** Save PNG with and without forced horizontal bands, including the
 * retained DoF and backdrop paths and both signed sphere glass scenes.
 * --scene=boxfold|transmission|all --display=:0 --maxrays=60000 */
import { loadPreset } from "./lib/sphere-inversion-gate.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { guardFreshDist } from "./lib/dist-freshness.mjs";
import {
  createFrameCache,
  gateKeyFields,
  readDeviceSignature,
} from "./lib/frame-cache-gate.mjs";
import { contendedReason, quietBaseline } from "./lib/machine-quiet.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "1"];
  }),
);
const BASE = (args.url ?? "https://localhost:4173").replace(/\/+$/, "");
const DISPLAY = args.display;
/** The frame cache's `--force`: lookups never hit, renders always record. */
const FORCE = args.force !== undefined && args.force !== "false";
/** Pretended per-frame ray ceiling for arm B. 60k rays over a 900px-wide
 * export is a 66-row band, so the 560-row export tiles into 9. */
const MAX_RAYS = Number(args.maxrays ?? 60_000);
const DEFAULT_VIEWPORT = { width: 900, height: 560 };
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function pngDimensions(bytes) {
  if (
    bytes.length < 24 ||
    bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    bytes.subarray(12, 16).toString("ascii") !== "IHDR"
  )
    return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The boxfold PAIR (surface-fold.verify.mjs's BOXFOLD_HASH: two
 * single-variation boxfold maps, `deHasFolds` true, eligibility
 * "eligible") with three things pinned on top:
 *   - an explicit CAMERA, freezing the exact gate viewpoint independently
 *     of future fit changes. Before main.ts introduced deterministic
 *     `BOOT_SEED`, pose-less auto-framing drifted ~0.3% per load and would
 *     have swamped the diff this gate exists to read; current direct boots
 *     no longer have that randomness;
 *   - the RINGS color source, so the comparison covers a LUT-sampled
 *     palette rather than flat per-slot colors;
 *   - the GROUND PLANE, which is what makes the frame worth
 *     comparing at all. This attractor is a sparse dust — ~1500 of
 *     504k pixels hit it — and a diff over a frame that is 99.7%
 *     backdrop barely moves when the geometry does: the flipped-band
 *     mutation below measured 0.79% of pixels off without the floor,
 *     against a 0.5% bound. The floor fills the lower frame with
 *     analytically-shaded, view-dependent pixels for almost no trace
 *     cost, and any band-projection error slides its horizon.
 */
const SCENE =
  "#v1=eyJ0cmFuc2Zvcm1zIjpbeyJwb3NpdGlvbiI6WzAuNCwwLjEsMF0sInJvdGF0aW9uIjpbMC4zLDAuMiwwXSwic2NhbGUiOlswLjQ1LDAuNDUsMC40NV0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJib3hmb2xkIiwid2VpZ2h0IjoxfV19LHsicG9zaXRpb24iOlstMC4zNSwtMC4yLDAuM10sInJvdGF0aW9uIjpbMCwwLjUsMC4xXSwic2NhbGUiOlswLjUsMC41LDAuNV0sInZhcmlhdGlvbnMiOlt7InR5cGUiOiJib3hmb2xkIiwid2VpZ2h0IjowLjl9XX1dLCJudW1Qb2ludHMiOjEwMDAwMCwicG9pbnRTaXplIjoxLCJjb2xvck1vZGUiOiJ0cmFuc2Zvcm0iLCJjb2xvckdhbW1hIjoxLCJyYW1wUGFsZXR0ZUlkIjoibGVnYWN5IiwiZm91ckRDb2xvciI6IndCbHVlT3JhbmdlIiwiZm91ckREZXB0aEZhZGUiOmZhbHNlLCJyZW5kZXJTdHlsZSI6ImRlcHRoRmFkZSIsInNob3dHdWlkZXMiOnRydWUsImZsYW1lIjp7ImV4cG9zdXJlIjoxLCJpdGVyYXRpb25zIjoyMDAwMDAwMCwiZ2FtbWEiOjIuNCwidmlicmFuY3kiOjEsInN1cGVyc2FtcGxlIjoyLCJlc3RpbWF0b3JSYWRpdXMiOjYsImVzdGltYXRvck1pbmltdW1SYWRpdXMiOjAsImVzdGltYXRvckN1cnZlIjowLjQsInBhbGV0dGVJZCI6InNwZWN0cnVtIn0sInNvbGlkIjp7InJlc29sdXRpb24iOjE5MiwiaXRlcmF0aW9ucyI6MjAwMDAwMDAsInRocmVzaG9sZCI6MC4zLCJsaWdodEF6aW11dGgiOjEzNSwibGlnaHRFbGV2YXRpb24iOjUwLCJhbWJpZW50IjowLjI1LCJwYWxldHRlSWQiOiJzcGVjdHJ1bSJ9LCJzdXJmYWNlIjp7ImxpZ2h0QXppbXV0aCI6MTM1LCJsaWdodEVsZXZhdGlvbiI6NTAsImFtYmllbnQiOjAuMjUsImNvbG9yU291cmNlIjoicmluZ3MiLCJwYWxldHRlSWQiOiJzcGVjdHJ1bSIsImNvbG9yU3BlZWQiOjAuNX0sInN5bW1ldHJ5Ijp7Im9yZGVyIjoxLCJheGlzIjoieSJ9LCJnbG93QnJpZ2h0bmVzcyI6MSwiY2FtZXJhIjp7InRhcmdldCI6WzAuMTcyNiwtMC4wNjU1LDAuMjQ1XSwicmFkaXVzIjowLjYyLCJ0aGV0YSI6MC43ODU0LCJwaGkiOjEuMDU2fSwiZ3JvdW5kUGxhbmUiOnRydWV9";

const TRANSMISSION_SCENES = ["glassPearls", "glassPearls4"].map((name) => ({
  name,
  hash: name,
}));

/** Bounds on the two slow waits. Generous against what this pose measures
 * under SwiftShader (settle 111s untiled / 18s under the pretended
 * ceiling, export ~100s an arm): a real timeout means the box is unusually
 * slow, not that the gate needs a longer bound. */
const SETTLE_TIMEOUT_MS = 300_000;
const SETTLE_POLL_MS = 2_000;
/** The settle budget, overridable like the sibling gates' `--settle`: the
 * shipped default is the generous bound the recorded box measured; a box
 * slower than it can pass a larger one instead of failing spuriously. */
const SETTLE_BUDGET_ARG_MS =
  args.settle === undefined ? null : Number(args.settle);
/** The Save-PNG download budget, the same sibling convention as `--capture`. */
const CAPTURE_BUDGET_ARG_MS =
  args.capture === undefined ? null : Number(args.capture);
const EXPORT_TIMEOUT_MS = 300_000;

/** Tiling is a pixel-exact operation, full stop — see THE BAR IS NOW
 * BIT-EXACT above. Both bounds are zero on purpose: the band derivation
 * has no remaining source of drift, so there is no scatter to admit, and
 * the structural failures this gate exists for (a wrong band offset sign,
 * a band-height eps, a repeated gradient) move a large FRACTION of the
 * frame anyway. */
const MEAN_DIFF_MAX = 0;
const OVER8_FRACTION_MAX = 0;

const failures = [];
function check(ok, label) {
  console.error(`[export-tile] ${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failures.push(label);
}

/** Open a <details class="panel-section"> if it is closed — savePngBtn is
 * unclickable inside a collapsed one, and re-clicking an open summary
 * would toggle it shut (capture-export.verify.mjs's openPanelSection). */
async function openPanelSection(page, sectionId) {
  const isOpen = await page.$eval(`#${sectionId}`, (el) => el.open);
  if (!isOpen) {
    await page.click(`#${sectionId} summary`);
    await page.waitForTimeout(150);
  }
}

/** Freeze a real menu load, rather than maintaining another encoded preset
 * copy. Reduced motion parks the view while its cloud and saved pose land. */
function decodeHashDocument(hash) {
  const at = hash.indexOf("v1=");
  if (at < 0) return null;
  try {
    return JSON.parse(
      Buffer.from(hash.slice(at + 3), "base64url").toString("utf8"),
    );
  } catch {
    return null;
  }
}

/** The OLDER filter legs' record-path check: the arm's modeled edits LANDED
 * in the app's own post-edit document (DoF on, haze, radial shape). The
 * boot document is deliberately NOT compared beyond them: any edit
 * regenerates the cloud (fresh seed — the fit is deterministic-in-practice
 * and persist rounds the radius) and materializes decoder defaults into
 * the persisted hash, so the app's post-edit document is textually wider
 * than boot+edits BY DESIGN. The key still names the render inputs exactly
 * (boot document + the edit plan this bundle applies); the byte identity
 * re-derives itself from the recorded exports every run, so run-to-run
 * nondeterminism fails honestly. A landed-edits failure refuses the put
 * loudly (every run) instead of seeding a key that lies about the
 * choreography. */
function olderLegEditsLanded(liveHash) {
  const live = decodeHashDocument(liveHash);
  if (!live) {
    return { ok: false, why: "the post-edit document would not decode" };
  }
  if (
    live.surface?.depthOfField !== true ||
    live.background?.mode !== "haze" ||
    live.background?.shape !== "radial"
  ) {
    return {
      ok: false,
      why: `the arm's edits are not in the persisted document (dof=${JSON.stringify(live.surface?.depthOfField)}, bg=${JSON.stringify(live.background?.mode)}, shape=${JSON.stringify(live.background?.shape)})`,
    };
  }
  return { ok: true };
}

async function runArm(
  ctx,
  label,
  maxRays,
  scene = SCENE,
  watchTransport = false,
  cacheCtx = null,
) {
  const armStart = failures.length;
  // THE FRAME-CACHE LOOKUP, before the arm boots anything. The key is built
  // OFFLINE — `document` is the boot scene string, the arm's presentation
  // edits (DoF on, haze, radial shape) are stated in `raster`, `env` the
  // arm's URL flags — so a warm hit skips boot, settle, DoF dance and
  // Save-PNG together. The record path (below) asserts the app's own
  // post-edit hash decodes to exactly that model before anything is put,
  // so a drifted edit model is a loud no-record, never a false hit.
  let cacheKey = null;
  let exportHit = null;
  if (cacheCtx && !watchTransport) {
    cacheKey = cacheCtx.keyFor(scene, maxRays, watchTransport);
    if (cacheKey) exportHit = await cacheCtx.cache.lookup(cacheKey, label);
  }
  if (exportHit) {
    const v = exportHit.entry.verdict ?? {};
    const bytes = Buffer.from(exportHit.png);
    const actualPngDimensions = pngDimensions(bytes);
    console.error(
      `[export-tile] ${label}: arm replayed from the frame cache — recorded ` +
        `${new Date(exportHit.entry.meta.createdAtMs).toISOString()}`,
    );
    check(v.settled === true, `${label}: settled (replayed)`);
    check(
      v.computeActive === true,
      `${label}: ran the WebGPU compute tracer (replayed)`,
    );
    if (v.dof) {
      check(
        v.dof.settledAfterDof === true,
        `${label}: enabling DoF did not restart the settled trace (replayed)`,
      );
      check(
        v.dof.changedMeanDiff > 0.01,
        `${label}: DoF changed retained pixels (replayed mean ${v.dof.changedMeanDiff?.toFixed(4) ?? "n/a"}/255)`,
      );
      check(
        v.dof.restoredMeanDiff < 0.02,
        `${label}: disabling DoF restored the legacy frame (replayed mean ${v.dof.restoredMeanDiff?.toFixed(4) ?? "n/a"}/255)`,
      );
      check(
        v.dof.settledAfterBackground === true,
        `${label}: radial background edit with DoF did not retrace (replayed)`,
      );
    }
    const exportTiming = {
      complete: true,
      replayed: true,
      clickToDownloadMs: null,
      observedMs: null,
      limitMs: null,
      scope:
        "replayed from the frame cache; this run measured no export timing",
      forcedMaxRays: maxRays,
      watchdogMs: EXPORT_TIMEOUT_MS,
    };
    check(
      bytes !== null,
      `${label}: export replayed from the frame cache (${(bytes.length / 1024).toFixed(0)}KB)`,
    );
    return {
      bytes,
      fitted: v.fitted === true,
      tiles: v.tiles,
      tileLines: v.tileLines,
      transportLines: v.transportLines ?? 0,
    };
  }
  const page = await ctx.newPage();
  try {
    const tiles = [];
    let computeActive = false;
    let fitted = false;
    let transportLines = 0;
    let liveDofEvidence = null;
    page.on("console", (m) => {
      const t = m.text();
      if (t.includes("WebGPU compute tracer active")) computeActive = true;
      if (
        watchTransport &&
        /transport done final (?:sample=\d+ )?resolved=[1-9]\d*/.test(t)
      ) {
        transportLines += 1;
      }
      // The live pane's own fit under the same device ray ceiling — a
      // capture tiles, a live frame cannot, so it traces smaller and blits
      // up, disclosing itself once per session.
      if (/^Surface compute: tracing \d+x\d+ for a/.test(t)) fitted = true;
      const tile = /Surface compute export tile (\d+)\/(\d+)/.exec(t);
      if (tile) tiles.push(Number(tile[2]));
    });
    page.on("pageerror", (e) => {
      check(false, `${label}: page error ${e.message}`);
    });
    const query =
      (maxRays === null
        ? "surfacestate"
        : `surfacestate&surfacemaxrays=${String(maxRays)}`) +
      (watchTransport ? "&surfacetrace&surfacesamples=1" : "");
    await page.goto(BASE + "/?" + query + (watchTransport ? "" : scene), {
      waitUntil: "load",
    });
    await page.waitForFunction(() => window.__surfaceState !== undefined, {
      timeout: 60_000,
    });
    await page.waitForTimeout(2_000);

    if (watchTransport) await loadPreset(page, scene);
    else await page.click("#modeSurfaceBtn");
    const settleBudgetMs = SETTLE_BUDGET_ARG_MS ?? SETTLE_TIMEOUT_MS;
    const t0 = Date.now();
    let settled = false;
    while (Date.now() - t0 < settleBudgetMs) {
      await page.waitForTimeout(SETTLE_POLL_MS);
      settled = await page.evaluate(
        () => window.__surfaceState?.().settled === true,
      );
      if (settled) break;
    }
    check(
      settled,
      `${label}: settled (${((Date.now() - t0) / 1000).toFixed(1)}s)`,
    );
    check(computeActive, `${label}: ran the WebGPU compute tracer`);
    if (watchTransport) {
      const state = await page.evaluate(() => window.__surfaceState());
      check(
        state.mode === "glass" && state.opticsBackend === "sphereInversion",
        `${label}: uses exact sphere transport in Glass`,
      );
      if (DISPLAY)
        check(state.backend?.software === false, `${label}: real adapter`);
    }
    if (!watchTransport) {
      // Presentation-only DoF must change the retained frame without disturbing
      // the settled trace, and disabling it must recover the legacy image. This
      // runs before Save PNG so both tiling arms export the feature under test.
      // The four outcomes are ALSO the frame-cache entry's replayed premises
      // (liveDofEvidence): a warm arm re-asserts them over the recorded values.
      const canvas = page.locator("canvas").first();
      const dofOff = await canvas.screenshot({ type: "png" });
      liveDofEvidence = {
        settledAfterDof: false,
        changedMeanDiff: null,
        restoredMeanDiff: null,
        settledAfterBackground: false,
      };
      await page.$eval("#surfaceDepthOfFieldCheckbox", (input) => {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForTimeout(500);
      const settledAfterDof = await page.evaluate(
        () => window.__surfaceState?.().settled === true,
      );
      liveDofEvidence.settledAfterDof = settledAfterDof;
      check(
        settledAfterDof,
        `${label}: enabling DoF did not restart the settled trace`,
      );
      const dofOn = await canvas.screenshot({ type: "png" });
      const dofDiff = await comparePngs(page, dofOff, dofOn);
      liveDofEvidence.changedMeanDiff = dofDiff.other ? null : dofDiff.meanDiff;
      check(
        !dofDiff.other && dofDiff.meanDiff > 0.01,
        `${label}: DoF changed retained pixels (mean ${dofDiff.meanDiff?.toFixed(4) ?? "n/a"}/255)`,
      );

      await page.$eval("#surfaceDepthOfFieldCheckbox", (input) => {
        input.checked = false;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForTimeout(250);
      const dofOffAgain = await canvas.screenshot({ type: "png" });
      const identityDiff = await comparePngs(page, dofOff, dofOffAgain);
      liveDofEvidence.restoredMeanDiff = identityDiff.other
        ? null
        : identityDiff.meanDiff;
      check(
        !identityDiff.other && identityDiff.meanDiff < 0.02,
        `${label}: disabling DoF restored the legacy frame (mean ${identityDiff.meanDiff?.toFixed(4) ?? "n/a"}/255)`,
      );

      // Re-enable and edit only the live backdrop. The settled bit must remain
      // true while the shared blit recomposes every tap at its own radial UV.
      await page.$eval("#surfaceDepthOfFieldCheckbox", (input) => {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.$eval("#background", (select) => {
        select.value = "haze";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.$eval("#backgroundShape", (select) => {
        select.value = "radial";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForTimeout(500);
      const settledAfterBackground = await page.evaluate(
        () => window.__surfaceState?.().settled === true,
      );
      liveDofEvidence.settledAfterBackground = settledAfterBackground;
      check(
        settledAfterBackground,
        `${label}: radial background edit with DoF did not retrace`,
      );
    }

    await openPanelSection(page, "captureSection");
    await page.locator("#savePngBtn").scrollIntoViewIfNeeded();
    let bytes = null;
    let clickToDownloadMs = null;
    const exportBudgetMs = CAPTURE_BUDGET_ARG_MS ?? EXPORT_TIMEOUT_MS;
    const dl = page.waitForEvent("download", { timeout: exportBudgetMs });
    const c0 = performance.now();
    try {
      const [, download] = await Promise.all([page.click("#savePngBtn"), dl]);
      const file = await download.path();
      clickToDownloadMs = performance.now() - c0;
      bytes = await readFile(file);
    } catch (err) {
      check(false, `${label}: Save PNG produced a download (${err.message})`);
    }
    const exportTiming = {
      clickToDownloadMs,
      observedMs: performance.now() - c0,
      complete: bytes !== null,
      limitMs: null,
      scope:
        maxRays === null ? "normal default export" : "artificial-band stress",
      forcedMaxRays: maxRays,
      watchdogMs: exportBudgetMs,
      clock:
        "monotonic; immediately before trusted click to completed download.path()",
    };
    const actualPngDimensions = bytes ? pngDimensions(bytes) : null;
    check(
      bytes !== null,
      `${label}: exported (${(exportTiming.observedMs / 1000).toFixed(1)}s, ` +
        `${bytes === null ? "no file" : `${(bytes.length / 1024).toFixed(0)}KB`})`,
    );
    // THE RECORD, beside the lookup: only from an arm whose own checks all
    // passed (a failed scenario never replays as a pass), only a completed
    // Save-PNG's bytes, and — for the legs whose arms edit the persisted
    // document — only after the app's own post-edit hash has been asserted
    // against the offline edit model the key was built from. The verdict
    // carries what a replayed arm cannot re-derive live: the session
    // observables (settled/compute-active/fitted/tiles) and the
    // band accounting; the next run re-asserts the checks over these.
    if (cacheCtx && cacheKey && bytes && failures.length === armStart) {
      const modelOk = olderLegEditsLanded(
        await page.evaluate(() => location.hash),
      );
      if (!modelOk.ok) {
        console.error(
          `[export-tile] ${label}: NO RECORD — the app's post-edit document ` +
            `diverged from the gate's edit model (${modelOk.why}); the cache ` +
            "will keep missing this arm until the model is fixed.",
        );
      } else {
        await cacheCtx.cache.record(cacheKey, {
          scenario: label,
          png: bytes,
          verdict: {
            settled: true,
            computeActive,
            fitted,
            tiles: tiles.length === 0 ? 0 : tiles[0],
            tileLines: tiles.length,
            transportLines,
            ...{ dof: liveDofEvidence },
          },
          wallMs: clickToDownloadMs ?? undefined,
        });
      }
    }
    return {
      bytes,
      fitted,
      tiles: tiles.length === 0 ? 0 : tiles[0],
      tileLines: tiles.length,
      transportLines,
    };
  } finally {
    await page.close();
  }
}

/** Decode two PNGs in the browser (no image dependency in this repo) and
 * report how far apart they are. */
async function comparePngs(page, a, b) {
  return page.evaluate(
    async ([aB64, bB64]) => {
      const decode = async (b64) => {
        const bin = atob(b64);
        const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        const bitmap = await createImageBitmap(
          new Blob([buf], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const g = canvas.getContext("2d");
        g.drawImage(bitmap, 0, 0);
        return g.getImageData(0, 0, bitmap.width, bitmap.height);
      };
      const x = await decode(aB64);
      const y = await decode(bB64);
      if (x.width !== y.width || y.height !== x.height) {
        return {
          width: x.width,
          height: x.height,
          other: `${y.width}x${y.height}`,
        };
      }
      let sum = 0;
      let max = 0;
      let over8 = 0;
      let alphaDifferences = 0;
      const px = x.width * x.height;
      for (let i = 0; i < px; i++) {
        let worst = 0;
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(x.data[i * 4 + c] - y.data[i * 4 + c]);
          sum += d;
          if (d > worst) worst = d;
        }
        if (worst > max) max = worst;
        if (worst > 8) over8++;
        if (x.data[i * 4 + 3] !== y.data[i * 4 + 3]) alphaDifferences++;
      }
      return {
        width: x.width,
        height: x.height,
        meanDiff: sum / (px * 3),
        maxDiff: max,
        over8: over8 / px,
        alphaDifferences,
      };
    },
    [a.toString("base64"), b.toString("base64")],
  );
}

async function main() {
  const scene = args.scene ?? "boxfold";
  const runBoxfold = scene === "boxfold" || scene === "all";
  const runTransmission = scene === "transmission" || scene === "all";
  const report = { checkingErrors: [] };
  const launchArgs = [
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
  ];
  if (DISPLAY) launchArgs.push("--no-sandbox");
  else {
    launchArgs.push(
      "--headless=new",
      "--use-webgpu-adapter=swiftshader",
      "--use-vulkan=swiftshader",
    );
  }
  const launchBrowser = () =>
    chromium.launch({
      executablePath: chromium.executablePath(),
      headless: false, // + --headless=new above keeps a GPU process
      args: launchArgs,
      ...(DISPLAY ? { env: { ...process.env, DISPLAY } } : {}),
    });
  const createContext = (instance) =>
    instance.newContext({
      ignoreHTTPSErrors: true,
      viewport: DEFAULT_VIEWPORT,
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
  // The frame-cache handle (docs/gate-velocity.md): one store, one bundle
  // hash and one device-signature memo per run; the device probe asks the
  // BROWSER, from any arm's page (the app's origin, a secure context).
  // Declared beside `browser` so the run's finally can prune the store.
  const cache = createFrameCache({
    gate: "surface-export-tile",
    force: FORCE,
    log: (line) => console.error(line),
  });
  let browser = null;
  let decodePage = null;
  try {
    report.freshDist = await guardFreshDist({ url: BASE });
    report.quietBaseline = await quietBaseline(console.error);
    const contended = contendedReason(report.quietBaseline);
    if (contended) {
      console.error(`[export-tile] UNCERTIFIED timing: ${contended}`);
    }
    const bundleHash = await cache.bundleHash(
      path.resolve(
        fileURLToPath(new URL(".", import.meta.url)),
        "..",
        "dist",
        "app",
      ),
    );
    const deviceSigs = new Map();
    const deviceFor = async (page, wanted) => {
      if (!deviceSigs.has(wanted)) {
        deviceSigs.set(wanted, await readDeviceSignature(page, wanted));
      }
      return deviceSigs.get(wanted);
    };
    browser = await launchBrowser();
    let ctx = await createContext(browser);
    // The decode/diff page: booted once on the app's origin, used for the
    // device probe (the key's device field) and every PNG byte-compare.
    decodePage = await ctx.newPage();
    await decodePage.goto(`${BASE}/?surfacegl`, { waitUntil: "load" });
    await deviceFor(decodePage, "compute");
    // The offline key builder: every field is a gate constant or the arm's
    // own parameters, so the lookup needs no booted page. The edits the
    // older legs apply after boot are STATED in `raster` (not re-encoded
    // into the document — persist.ts's encoder is the app's, not this
    // gate's); the record path asserts the app's own post-edit hash
    // against that model before putting.
    const keyFor = (scene, maxRays, watchTransport) => {
      if (cache.disabled || bundleHash === null) return null;
      const device = deviceSigs.get("compute");
      if (!device) return null;
      return gateKeyFields({
        bundle: bundleHash,
        document: scene,
        pose: null,
        mode: "surface",
        engine: "compute",
        viewport: {
          width: DEFAULT_VIEWPORT.width,
          height: DEFAULT_VIEWPORT.height,
          scale: 1,
        },
        device,
        env: {
          surfacestate: "1",
          ...(maxRays !== null ? { surfacemaxrays: String(maxRays) } : {}),
          ...(watchTransport ? { surfacetrace: "1" } : {}),
        },
        raster: {
          exportScale: 1,
          dof: true,
          background: "haze",
          backgroundShape: "radial",
        },
      });
    };
    const cacheCtx = { cache, bundleHash, deviceFor, keyFor };
    check(runBoxfold || runTransmission, "Known export scene");
    if (runBoxfold) {
      const untiled = await runArm(
        ctx,
        "untiled",
        null,
        SCENE,
        false,
        cacheCtx,
      );
      const tiled = await runArm(
        ctx,
        "tiled",
        MAX_RAYS,
        SCENE,
        false,
        cacheCtx,
      );
      if (args.out !== undefined && untiled.bytes && tiled.bytes) {
        await mkdir(args.out, { recursive: true });
        await writeFile(`${args.out}/export-untiled.png`, untiled.bytes);
        await writeFile(`${args.out}/export-tiled.png`, tiled.bytes);
        console.error(
          `[export-tile] wrote ${args.out}/export-{untiled,tiled}.png`,
        );
      }
      check(untiled.tiles === 1, `untiled: one tile (saw ${untiled.tiles})`);
      check(
        tiled.tiles > 1 && tiled.tileLines === tiled.tiles,
        `tiled: ${tiled.tiles} bands, all ${tiled.tileLines} traced`,
      );
      // The live pane's fit under the same ceiling: the arm with a ceiling
      // discloses it, the arm without never fits anything.
      check(tiled.fitted, "tiled: the live pane fitted under the ceiling");
      check(!untiled.fitted, "untiled: the live pane traced its full raster");
      if (untiled.bytes && tiled.bytes) {
        const diff = await comparePngs(decodePage, untiled.bytes, tiled.bytes);
        if (diff.other) {
          check(
            false,
            `same export size (${diff.width}x${diff.height} vs ${diff.other})`,
          );
        } else {
          console.error(
            `[export-tile] diff ${diff.width}x${diff.height}: mean ` +
              `${diff.meanDiff.toFixed(4)}/255, max ${String(diff.maxDiff)}, ` +
              `${(diff.over8 * 100).toFixed(3)}% of pixels off by >8`,
          );
          check(
            diff.meanDiff <= MEAN_DIFF_MAX,
            `mean channel diff ${diff.meanDiff.toFixed(4)} <= ${String(MEAN_DIFF_MAX)}`,
          );
          check(
            diff.over8 <= OVER8_FRACTION_MAX,
            `pixels off by >8: ${(diff.over8 * 100).toFixed(3)}% <= ` +
              `${String(OVER8_FRACTION_MAX * 100)}%`,
          );
        }
      }
    }
    // The transmission legs: the app-level export path with the transport's
    // distorted rays actually rendered (the header's TRANSMISSION LEG).
    // Byte-exact under the same bar; the premises assert the sphere-inversion
    // backend's lane was live at all.
    if (runTransmission) {
      for (const leg of TRANSMISSION_SCENES) {
        const untiled = await runArm(
          ctx,
          `${leg.name} untiled`,
          null,
          leg.hash,
          true,
          cacheCtx,
        );
        const tiled = await runArm(
          ctx,
          `${leg.name} tiled`,
          MAX_RAYS,
          leg.hash,
          true,
          cacheCtx,
        );
        if (args.out !== undefined && untiled.bytes && tiled.bytes) {
          await mkdir(args.out, { recursive: true });
          await writeFile(
            `${args.out}/export-${leg.name}-untiled.png`,
            untiled.bytes,
          );
          await writeFile(
            `${args.out}/export-${leg.name}-tiled.png`,
            tiled.bytes,
          );
        }
        check(
          untiled.tiles === 1,
          `${leg.name} untiled: one tile (saw ${untiled.tiles})`,
        );
        check(
          tiled.tiles > 1 && tiled.tileLines === tiled.tiles,
          `${leg.name} tiled: ${tiled.tiles} bands, all ${tiled.tileLines} traced`,
        );
        check(
          untiled.transportLines > 0 && tiled.transportLines > 0,
          `${leg.name}: the transport lane ran in both arms ` +
            `(${untiled.transportLines}/${tiled.transportLines} traces with resolved paths)`,
        );
        if (untiled.bytes && tiled.bytes) {
          const diff = await comparePngs(
            decodePage,
            untiled.bytes,
            tiled.bytes,
          );
          if (diff.other) {
            check(
              false,
              `${leg.name}: same export size (${diff.width}x${diff.height} vs ${diff.other})`,
            );
          } else {
            console.error(
              `[export-tile] ${leg.name} diff ${diff.width}x${diff.height}: mean ` +
                `${diff.meanDiff.toFixed(4)}/255, max ${String(diff.maxDiff)}, ` +
                `${(diff.over8 * 100).toFixed(3)}% of pixels off by >8`,
            );
            check(
              diff.meanDiff <= MEAN_DIFF_MAX,
              `${leg.name}: mean channel diff ${diff.meanDiff.toFixed(4)} <= ${String(MEAN_DIFF_MAX)}`,
            );
            check(
              diff.over8 <= OVER8_FRACTION_MAX,
              `${leg.name}: pixels off by >8: ${(diff.over8 * 100).toFixed(3)}% <= ` +
                `${String(OVER8_FRACTION_MAX * 100)}%`,
            );
          }
        }
      }
    }
  } catch (error) {
    report.checkingErrors.push(error.stack ?? error.message);
    check(false, `checking failure: ${error.message}`);
  } finally {
    await decodePage?.close().catch(() => {});
    await cache.prune();
    try {
      await browser?.close();
    } catch (error) {
      report.checkingErrors.push(`browser cleanup: ${error.message}`);
      check(false, `browser cleanup: ${error.message}`);
    }
  }
  console.error(
    failures.length === 0
      ? "[export-tile] PASS"
      : `[export-tile] FAIL (${String(failures.length)}): ${failures.join("; ")}`,
  );
  process.exit(
    report.checkingErrors.length ? 2 : failures.length === 0 ? 0 : 1,
  );
}

await main();
