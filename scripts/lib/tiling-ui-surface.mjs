import {
  POLL_MS,
  SETTLE_SAMPLES,
  captureCanvas,
  exact,
  loadPreset,
  openApp,
  openSection,
  readDocument,
  screenshotDiff,
  visibleErrorText,
  waitForDocument,
} from "./tiling-ui-support.mjs";

/** Observe before a preset or mode click so a fast full-detail pass cannot
 * appear and hide entirely between the polling samples below. */
export async function armSurfaceProgressProbe(page) {
  await page.evaluate(() => {
    window.__tilingUiProgressSeen = false;
    const row = document.getElementById("surfaceProgress");
    if (!row) throw new Error("surface progress row missing");
    const sample = () => {
      if (
        !row.classList.contains("hidden") &&
        (row.textContent ?? "").trim().length > 0
      ) {
        window.__tilingUiProgressSeen = true;
      }
    };
    sample();
    new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            record.type === "attributes" &&
            record.attributeName === "class" &&
            record.oldValue?.split(/\s+/).includes("hidden"),
        ) &&
        (row.textContent ?? "").trim().length > 0
      ) {
        window.__tilingUiProgressSeen = true;
      }
      sample();
    }).observe(row, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
}

async function pollSurfaceStage(page) {
  return page.evaluate(() => {
    const probe = window.__surfaceState?.() ?? null;
    const row = document.getElementById("surfaceProgress");
    const rowText =
      row && !row.classList.contains("hidden") ? (row.textContent ?? "") : "";
    const pass = /antialiasing pass (\d+)\/(\d+)/.exec(rowText);
    const completed =
      pass && /Full detail/.test(rowText)
        ? Math.max(0, Number(pass[1]) - 1)
        : 0;
    const settled = Boolean(
      probe &&
      probe.mode === "surface" &&
      probe.firstFrame &&
      probe.settled &&
      !probe.previewActive &&
      !probe.settleActive &&
      !probe.settlePending,
    );
    return { probe, rowText, completed, settled };
  });
}

export async function waitForSurfaceTarget(page, args) {
  const deadline = Date.now() + args.settle;
  let last = null;
  let heldSince = null;
  while (Date.now() < deadline) {
    last = await pollSurfaceStage(page);
    const progressSeen = await page.evaluate(
      () => window.__tilingUiProgressSeen === true,
    );
    if (args.stage === SETTLE_SAMPLES) {
      if (last.settled) {
        heldSince ??= Date.now();
        if (Date.now() - heldSince >= args.dwell) {
          return { ok: progressSeen, progressSeen, state: last };
        }
      } else heldSince = null;
    } else if (
      last.probe?.mode === "surface" &&
      last.probe.firstFrame &&
      last.completed >= args.stage
    ) {
      return { ok: progressSeen, progressSeen, state: last };
    }
    if (
      last.probe &&
      last.probe.mode !== "points" &&
      last.probe.mode !== "surface"
    ) {
      break;
    }
    await page.waitForTimeout(POLL_MS);
  }
  return {
    ok: false,
    progressSeen: await page.evaluate(
      () => window.__tilingUiProgressSeen === true,
    ),
    state: last,
  };
}

export async function runPresetLeg(browser, args, preset) {
  const app = await openApp(browser, args);
  const { context, page, pageErrors, consoleErrors } = app;
  const started = Date.now();
  try {
    await armSurfaceProgressProbe(page);
    const loaded = await loadPreset(page, preset.key);
    if (!loaded) {
      return { ok: false, preset, reason: "preset document never changed" };
    }
    const installed = await waitForDocument(
      page,
      (document) => exact(document.tiling) === exact(preset.tiling),
    );
    if (!installed.ok) {
      return {
        ok: false,
        preset,
        reason: `preset did not install ${exact(preset.tiling)}`,
      };
    }
    // Do not press #modeSurfaceBtn. PRESET_RENDER_HINTS owns this transition,
    // and the gate must fail if the saved renderer hint never reaches it.
    const target = await waitForSurfaceTarget(page, args);
    const state = target.state?.probe ?? null;
    const expectedEngine = args.mode.startsWith("x11:")
      ? preset.x11Engine
      : null;
    const enginePass =
      expectedEngine === null || state?.engine === expectedEngine;
    const document = await readDocument(page);
    const documentPass = exact(document.tiling) === exact(preset.tiling);
    const errorText = await visibleErrorText(page);
    let tiledCapture = null;
    if (state?.firstFrame) {
      tiledCapture = await captureCanvas(page, args, `${preset.key}-tiled`);
    }
    let untiledTarget = null;
    let untiledCapture = null;
    let distinctness = null;
    if (target.ok && tiledCapture !== null) {
      await openSection(page, "tilingSection");
      await page.locator("#tilingEnabledCheckbox").scrollIntoViewIfNeeded();
      await page.locator("#tilingEnabledCheckbox").focus();
      await page.locator("#tilingEnabledCheckbox").press("Space");
      const cleared = await waitForDocument(
        page,
        (next) => next.tiling === undefined,
      );
      if (cleared.ok) {
        untiledTarget = await waitForSurfaceTarget(page, args);
        if (untiledTarget.ok && untiledTarget.state?.probe?.firstFrame) {
          untiledCapture = await captureCanvas(
            page,
            args,
            `${preset.key}-untiled`,
          );
          distinctness = await screenshotDiff(
            page,
            tiledCapture.png,
            untiledCapture.png,
          );
        }
      }
    }
    const minDiff = preset.minDiff ?? args.diff;
    const distinctPass =
      untiledTarget?.ok === true &&
      untiledCapture !== null &&
      untiledCapture.metrics.coverage >= args.draw &&
      distinctness !== null &&
      distinctness.fraction >= minDiff;
    const ok =
      target.ok &&
      state?.mode === "surface" &&
      state.firstFrame === true &&
      documentPass &&
      enginePass &&
      tiledCapture !== null &&
      tiledCapture.metrics.coverage >= args.draw &&
      distinctPass &&
      pageErrors.length === 0 &&
      consoleErrors.length === 0 &&
      errorText.length === 0;
    return {
      ok,
      preset,
      target,
      progressSeen: target.progressSeen,
      engine: state?.engine ?? null,
      backend: state?.backend ?? null,
      expectedEngine,
      documentPass,
      coverage: tiledCapture?.metrics.coverage ?? null,
      untiledCoverage: untiledCapture?.metrics.coverage ?? null,
      distinctness,
      minDiff,
      elapsedMs: Date.now() - started,
      pageErrors,
      consoleErrors,
      errorText,
    };
  } finally {
    await context.close().catch(() => {});
  }
}
