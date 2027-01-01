import { readFlameWorkerProbe } from "./tiling-ui-flame.mjs";
import { readCloudWorkerProbe } from "./tiling-ui-points.mjs";
import {
  POLL_MS,
  captureCanvas,
  closePanel,
  exact,
  loadPreset,
  openApp,
  openSection,
  screenshotDiff,
  visibleErrorText,
  waitForDocument,
  waitForExactTiling,
  waitForModeNote,
} from "./tiling-ui-support.mjs";

// ---------------------------------------------------------------------------
// Generated Flame backdrop rounds
// ---------------------------------------------------------------------------

/** The generator's fixed low-budget policy (flame-backdrop-generator.ts). */
const BACKDROP_ITERATIONS = 1_000_000;

/** main.ts's fixed backdrop seed: authored changes, not random noise, decide
 * how the echo changes — the same-seed control this leg's frame pairs rely
 * on. 0x5f3759df. */
const BACKDROP_SEED = 1597463007;

function isBackdropStart(request) {
  return (
    request.type === "start" &&
    request.gpuPreference === "off" &&
    request.iterationsBudget === BACKDROP_ITERATIONS
  );
}

function matchingBackdropRound(probe, tiling, afterSequence = 0) {
  const workers = probe.workers.filter((worker) =>
    worker.url.includes("flame-worker"),
  );
  for (let at = workers.length - 1; at >= 0; at--) {
    const worker = workers[at];
    const start = worker.requests
      .filter(
        (request) =>
          request.sequence > afterSequence && isBackdropStart(request),
      )
      .filter((request) => exact(request.tiling) === exact(tiling))
      .at(-1);
    if (!start) continue;
    const terminal = worker.replies
      .filter(
        (reply) =>
          reply.sequence > start.sequence &&
          reply.type === "progress" &&
          reply.iterationsBudget > 0 &&
          reply.iterationsDone >= reply.iterationsBudget,
      )
      .at(-1);
    if (!terminal) continue;
    return { worker, start, terminal };
  }
  return null;
}

async function waitForBackdropRound(page, tiling, timeout, afterSequence = 0) {
  const deadline = Date.now() + timeout;
  let probe = await readFlameWorkerProbe(page);
  let round = matchingBackdropRound(probe, tiling, afterSequence);
  while (Date.now() < deadline) {
    if (round !== null) return { ok: true, probe, round };
    await page.waitForTimeout(POLL_MS);
    probe = await readFlameWorkerProbe(page);
    round = matchingBackdropRound(probe, tiling, afterSequence);
  }
  return { ok: false, probe, round };
}

/** The generated Flame backdrop legs. Each fixture freezes the displayed
 * Points cloud (Auto-update off) and then re-renders the backdrop alone
 * across a tiling edit, so the frame difference between captures is the
 * backdrop's and nothing else's — the pixel evidence a payload-only
 * assertion cannot supply. */
export async function runBackdropPresetLeg(browser, args, fixture) {
  const { preset, fourD } = fixture;
  const { context, page, pageErrors, consoleErrors } = await openApp(
    browser,
    args,
  );
  const started = Date.now();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  try {
    const loaded = await loadPreset(page, preset.key);
    const installed = await waitForExactTiling(page, preset.tiling);
    const points = await waitForModeNote(
      page,
      "modePointsBtn",
      /Active in Points — .* · complete/,
      args.settle,
    );
    // Freeze the cloud: no further edit may regenerate it, so the tiled
    // cloud stays on screen while the backdrop alone re-renders.
    await openSection(page, "transformsSection");
    const autoUpdate = page.locator("#autoUpdate");
    if (await autoUpdate.isChecked()) await autoUpdate.click();
    await openSection(page, "atmosphereSection");
    await page.locator("#background").selectOption("flame");
    const tiled = await waitForBackdropRound(page, preset.tiling, args.settle);
    const tiledCloudProbe = await readCloudWorkerProbe(page);
    await closePanel(page);
    const tiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-backdrop-tiled`,
    );
    check(
      "tiled backdrop worker round",
      loaded &&
        installed.ok &&
        points.ok &&
        tiled.ok &&
        tiled.round.start.seed === BACKDROP_SEED &&
        exact(tiled.round.start.tiling) === exact(preset.tiling) &&
        tiled.round.terminal !== null &&
        tiledCapture.metrics.coverage >= args.draw,
      `link=${loaded}, tiling=${installed.ok}, points=${points.ok}, fourD=${fourD}, seed=${tiled.round?.start.seed ?? "none"}/${BACKDROP_SEED}, tiling=${exact(tiled.round?.start.tiling ?? null)}, drawn=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%`,
    );
    if (!tiled.ok || !tiled.round) {
      check(
        "backdrop page errors",
        pageErrors.length === 0,
        pageErrors.length ? pageErrors.join(" | ") : "none",
      );
      check(
        "backdrop console errors",
        consoleErrors.length === 0,
        consoleErrors.length ? consoleErrors.join(" | ") : "none",
      );
      return {
        ok: checks.every((entry) => entry.ok),
        preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }

    // Clear tiling from the panel. Auto-update stays off, so Points keeps
    // the tiled cloud; the backdrop re-renders untiled because the tiling
    // control now tracks the generated backdrop even without a regenerate.
    await openSection(page, "tilingSection");
    const toggle = page.locator("#tilingEnabledCheckbox");
    if (await toggle.isChecked()) await toggle.click();
    // exact(null) cannot represent ABSENT tiling (JSON.stringify(undefined)
    // is undefined), so wait on the decoded document directly.
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );
    const untiled = await waitForBackdropRound(
      page,
      null,
      args.settle,
      tiled.round.start.sequence,
    );
    const untiledCloudProbe = await readCloudWorkerProbe(page);
    await closePanel(page);
    const untiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-backdrop-untiled`,
    );
    const distinctness = await screenshotDiff(
      page,
      tiledCapture.png,
      untiledCapture.png,
    );
    check(
      "untiled backdrop round keeps the cloud frozen and differs",
      cleared.ok &&
        untiled.ok &&
        untiled.round.start.seed === BACKDROP_SEED &&
        exact(untiled.round.start.tiling) === exact(null) &&
        distinctness.fraction >= args.diff &&
        untiledCloudProbe.requests.length === tiledCloudProbe.requests.length,
      `cleared=${cleared.ok}, seed=${untiled.round?.start.seed ?? "none"}/${BACKDROP_SEED}, tiling=${exact(untiled.round?.start.tiling ?? null)}, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(args.diff * 100).toFixed(2)}%, cloudRequests=${tiledCloudProbe.requests.length}->${untiledCloudProbe.requests.length}, terminal=${untiled.round?.terminal !== null}`,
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
      preset,
      checks,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}
