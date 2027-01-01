import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  configureFocusedFlameQuality,
  readFlameWorkerProbe,
  waitForFlameRound,
} from "./tiling-ui-flame.mjs";
import {
  maxWorkerRequestId,
  readCloudWorkerProbe,
  waitForWorkerRound,
} from "./tiling-ui-points.mjs";
import {
  configureFocusedSolidQuality,
  readSolidWorkerProbe,
  waitForSolidConverged,
} from "./tiling-ui-solid.mjs";
import {
  loadPreset,
  openApp,
  openSection,
  screenshotDiff,
  visibleErrorText,
  waitForDocument,
  waitForExactTiling,
  waitForModeNote,
  waitForTilingNote,
} from "./tiling-ui-support.mjs";

/** Save-PNG export leg: loads preset, awaits tiled completion, saves PNG,
 * clears tiling, saves PNG again, compares downloaded files. */
export async function runExportPresetLeg(browser, args, fixture) {
  const { context, page, pageErrors, consoleErrors } = await openApp(
    browser,
    args,
  );
  const started = Date.now();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  try {
    // Load preset and await tiled completion
    const loaded = await loadPreset(page, fixture.preset.key);
    const installed = await waitForExactTiling(page, fixture.preset.tiling);
    let completion;
    if (fixture.renderer === "points") {
      const mode = await waitForModeNote(
        page,
        "modePointsBtn",
        /Active in Points — .* · complete/,
        args.settle,
      );
      const round = await waitForWorkerRound(
        page,
        fixture.preset.tiling,
        args.settle,
      );
      completion = { ok: mode.ok && round.round !== null };
    } else if (fixture.renderer === "flame") {
      const fourD = fixture.preset.tiling?.group?.endsWith("4") ?? false;
      const quality = await configureFocusedFlameQuality(page);
      const beforeFlame = await readFlameWorkerProbe(page);
      await page.locator("#modeFlameBtn").click();
      const initial = await waitForFlameRound(
        page,
        fixture.preset.tiling,
        fourD,
        beforeFlame.workers.length,
        args.settle,
      );
      completion = { ok: initial.ok && initial.round?.terminal !== null };
    } else if (fixture.renderer === "solid") {
      const quality = await configureFocusedSolidQuality(page);
      const beforeSolid = await readSolidWorkerProbe(page);
      const mode = await waitForModeNote(
        page,
        "modeSolidBtn",
        /(Active in 3D Solid|Unavailable in Solid)/,
        args.settle,
      );
      const converged = await waitForSolidConverged(page, args.settle);
      completion = {
        ok: mode.ok && mode.note.includes("Active in 3D Solid") && converged.ok,
      };
    }
    check(
      `${fixture.renderer} tiled completion`,
      loaded && installed.ok && completion?.ok === true,
      `loaded=${loaded}, tiling=${installed.ok}, completion=${completion?.ok}`,
    );

    // Save PNG at default export size (1x)
    await openSection(page, "captureSection");
    // Ensure export scale is 1x
    const exportScale = page.locator("#exportScale");
    await exportScale.selectOption("1");
    await page.waitForTimeout(500);

    // Wait for download
    const dlPromise = page.waitForEvent("download", {
      timeout: 240_000,
    });
    await page.click("#savePngBtn");
    let download = null;
    try {
      download = await dlPromise;
    } catch (err) {
      check(
        "tiled PNG download completed",
        false,
        `no download within 240s: ${err instanceof Error ? err.message : String(err)}`,
      );
      return {
        ok: false,
        preset: fixture.preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }
    const tiledPath = await download.path();
    const tiledSize = tiledPath ? (await stat(tiledPath)).size : 0;
    const tiledFilename = `${fixture.preset.key}-export-tiled.png`;
    const tiledDest = path.join(args.outdir, tiledFilename);
    await mkdir(args.outdir, { recursive: true });
    if (tiledPath) {
      await copyFile(tiledPath, tiledDest);
    }
    check(
      "tiled PNG download completed",
      download !== null && tiledSize > 5_500,
      `"${download.suggestedFilename()}" ${tiledSize} bytes -> ${tiledFilename}`,
    );

    // Clear tiling through live checkbox
    const beforeClear = await readCloudWorkerProbe(page);
    const clearAfterId = maxWorkerRequestId(beforeClear);
    await openSection(page, "tilingSection");
    await page.locator("#tilingEnabledCheckbox").scrollIntoViewIfNeeded();
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );

    // Await untiled renderer completion
    let untiledCompletion;
    if (fixture.renderer === "points") {
      const ordinaryRound = await waitForWorkerRound(
        page,
        null,
        args.settle,
        clearAfterId,
      );
      untiledCompletion = { ok: ordinaryRound.round !== null };
    } else if (fixture.renderer === "flame") {
      const off = await waitForFlameRound(
        page,
        null,
        fixture.preset.tiling?.group?.endsWith("4") ?? false,
        // The Off accumulation restarts in the SAME worker — search every
        // worker, newest first, rather than excluding the existing one.
        0,
        args.settle,
      );
      untiledCompletion = { ok: off.ok };
    } else if (fixture.renderer === "solid") {
      const off = await waitForTilingNote(
        page,
        /Off — Points, Flame, Solid, and Surface render the original attractor once/,
        args.settle,
      );
      await page.waitForTimeout(1_000);
      untiledCompletion = { ok: off.ok };
    }
    check(
      "untiled renderer completion",
      cleared.ok && untiledCompletion?.ok === true,
      `cleared=${cleared.ok}, completion=${untiledCompletion?.ok}`,
    );

    // Save PNG again
    await openSection(page, "captureSection");
    const dlPromise2 = page.waitForEvent("download", {
      timeout: 240_000,
    });
    await page.click("#savePngBtn");
    let download2 = null;
    try {
      download2 = await dlPromise2;
    } catch (err) {
      check(
        "untiled PNG download completed",
        false,
        `no download within 240s: ${err instanceof Error ? err.message : String(err)}`,
      );
      return {
        ok: false,
        preset: fixture.preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }
    const untiledPath = await download2.path();
    const untiledSize = untiledPath ? (await stat(untiledPath)).size : 0;
    const untiledFilename = `${fixture.preset.key}-export-untiled.png`;
    const untiledDest = path.join(args.outdir, untiledFilename);
    if (untiledPath) {
      await copyFile(untiledPath, untiledDest);
    }
    check(
      "untiled PNG download completed",
      download2 !== null && untiledSize > 5_500,
      `"${download2.suggestedFilename()}" ${untiledSize} bytes -> ${untiledFilename}`,
    );

    // Compare downloaded PNGs
    const tiledBuffer = tiledPath ? await readFile(tiledPath) : Buffer.from("");
    const untiledBuffer = untiledPath
      ? await readFile(untiledPath)
      : Buffer.from("");
    const distinctness = await screenshotDiff(page, tiledBuffer, untiledBuffer);

    // Compute coverage from tiled PNG (reuse screenshotDiff's decode logic)
    const coverage = await page.evaluate(async (base64) => {
      async function decode(base64) {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2D decode context unavailable");
        context.drawImage(image, 0, 0);
        const data = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        ).data;
        return {
          width: canvas.width,
          height: canvas.height,
          data,
        };
      }
      const img = await decode(base64);
      const width = img.width;
      const height = img.height;
      const corners = [
        [img.data[0], img.data[1], img.data[2]],
        [
          img.data[(height - 1) * width * 4],
          img.data[(height - 1) * width * 4 + 1],
          img.data[(height - 1) * width * 4 + 2],
        ],
        [
          img.data[(width - 1) * 4],
          img.data[(width - 1) * 4 + 1],
          img.data[(width - 1) * 4 + 2],
        ],
        [
          img.data[((height - 1) * width + (width - 1)) * 4],
          img.data[((height - 1) * width + (width - 1)) * 4 + 1],
          img.data[((height - 1) * width + (width - 1)) * 4 + 2],
        ],
      ];
      let nonBackdrop = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4;
          const p = [img.data[at], img.data[at + 1], img.data[at + 2]];
          const backdrop = corners.some(
            (corner) =>
              Math.abs(corner[0] - p[0]) <= 10 &&
              Math.abs(corner[1] - p[1]) <= 10 &&
              Math.abs(corner[2] - p[2]) <= 10,
          );
          if (!backdrop) nonBackdrop++;
        }
      }
      return nonBackdrop / (width * height);
    }, tiledBuffer.toString("base64"));

    const minDiff = fixture.minDiff > 0 ? fixture.minDiff : args.diff;
    check(
      "export PNGs differ structurally with sufficient coverage",
      coverage >= args.draw && distinctness.fraction >= minDiff,
      `coverage=${(coverage * 100).toFixed(2)}%/${(args.draw * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%`,
    );

    const errorText = await visibleErrorText(page);
    check(
      "page errors",
      pageErrors.length === 0,
      pageErrors.length ? pageErrors.join(" | ") : "none",
    );
    check(
      "console errors",
      consoleErrors.length === 0,
      consoleErrors.length ? consoleErrors.join(" | ") : "none",
    );
    check("visible app error", errorText.length === 0, errorText || "none");

    return {
      ok: checks.every((entry) => entry.ok),
      preset: fixture.preset,
      checks,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}
