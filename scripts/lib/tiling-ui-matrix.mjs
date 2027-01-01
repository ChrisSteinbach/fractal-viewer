import {
  maxWorkerRequestId,
  readCloudWorkerProbe,
  waitForCloudWorkerProbe,
  waitForWorkerRound,
} from "./tiling-ui-points.mjs";
import {
  POLL_MS,
  captureCanvas,
  exact,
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

/**
 * Round matcher for clip-authored matrix fixtures. The document hash stores
 * an authored clip as the compact encoded array while the worker request
 * carries the full structured ShapeSpec, so exact string equality never
 * holds across that boundary; match on the group plus the clip's presence
 * (or absence, for the clip-removal control) instead.
 */
function clipWorkerRound(probe, group, withClip, afterId = 0) {
  const request = [...probe.requests].reverse().find((candidate) => {
    if (candidate.id <= afterId) return false;
    const tiling = candidate.tiling;
    if (!tiling || tiling.group !== group) return false;
    return withClip ? tiling.clip !== undefined : tiling.clip === undefined;
  });
  if (!request) return null;
  const reply = probe.replies.find((candidate) => candidate.id === request.id);
  if (!reply) return null;
  return reply.pointTiling?.availability === "active" &&
    reply.pointTiling.fill === "complete"
    ? { request, reply }
    : null;
}

async function waitForClipWorkerRound(
  page,
  group,
  withClip,
  timeout,
  afterId = 0,
) {
  const waited = await waitForCloudWorkerProbe(
    page,
    (probe) => clipWorkerRound(probe, group, withClip, afterId) !== null,
    timeout,
  );
  return {
    ...waited,
    round: clipWorkerRound(waited.probe, group, withClip, afterId),
  };
}

/** Run a matrix leg: finite groups, lattice extrema, analytic clip, and crash sub-leg. */
export async function runMatrixLeg(browser, args, fixture) {
  const { context, page, pageErrors, consoleErrors } = await openApp(
    browser,
    args,
  );
  const started = Date.now();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  try {
    // Load base preset
    const loaded = await loadPreset(page, fixture.key);
    if (!loaded) {
      return {
        ok: false,
        fixture,
        reason: "base preset never changed the document",
      };
    }

    // Author tiling through panel
    await openSection(page, "tilingSection");

    // Enable tiling if not already enabled
    const checkbox = page.locator("#tilingEnabledCheckbox");
    if (!(await checkbox.isChecked())) {
      await checkbox.scrollIntoViewIfNeeded();
      await checkbox.focus();
      await checkbox.press("Space");
    }

    // Set tiling kind if lattice
    if (fixture.tiling.kind === "lattice") {
      await page.locator("#tilingKind").selectOption("lattice");

      // For lattice extrema legs, set exact scale via numeric companion
      if (fixture.latticeExtrema) {
        const numberInput = page.locator("#tilingCellScaleSliderNumber");
        await numberInput.evaluate((element) => {
          element.focus();
          element.select();
        });
        await page.keyboard.type(String(fixture.latticeExtrema.scale));
        await page.keyboard.press("Enter");
      } else {
        // Regular lattice leg uses default scale from preset
        await waitForExactTiling(page, fixture.tiling);
      }
    } else {
      // Finite group (the freshly enabled block's kind is already the
      // reflection group; selecting the group is the only edit needed)
      await page.locator("#tilingGroup").selectOption(fixture.tiling.group);

      // Add clip if analyticClip is true. The document carries the clip as a
      // full ShapeSpec object, so the expected tiling is read back from the
      // document rather than guessed from the select's option value.
      if (fixture.analyticClip) {
        await page.locator("#tilingClip").selectOption("gear");
      }
    }

    // Wait for document to match. The clip leg's expected object is whatever
    // the app actually resolved for the authored clip.
    const installed = await waitForDocument(page, (document) =>
      fixture.analyticClip
        ? document.tiling?.group === fixture.tiling.group &&
          document.tiling.clip !== undefined
        : exact(document.tiling) === exact(fixture.tiling),
    );
    const expectedTiling = installed.document?.tiling ?? null;
    check(
      "document matches authored tiling",
      installed.ok && expectedTiling !== null,
      `expected ${exact(fixture.analyticClip ? "finite group + clip object" : fixture.tiling)}, got ${exact(installed.document?.tiling)}`,
    );

    // Wait for worker round and active note
    const mode = await waitForModeNote(
      page,
      "modePointsBtn",
      /Active in Points — .* · complete/,
      args.settle,
    );
    const initialRound = fixture.analyticClip
      ? await waitForClipWorkerRound(
          page,
          fixture.tiling.group,
          true,
          args.settle,
        )
      : await waitForWorkerRound(page, expectedTiling, args.settle);
    check(
      "initial Worker result",
      installed.ok &&
        mode.ok &&
        initialRound.probe.created > 0 &&
        initialRound.round !== null,
      `created=${initialRound.probe.created}, request=${exact(initialRound.round?.request ?? null)}, status=${mode.note || "none"}`,
    );

    // Capture tiled frame
    const tiledCapture = await captureCanvas(
      page,
      args,
      `${fixture.key}-matrix-tiled`,
    );

    // The crash-fallback fixture ends here: cloud-generator.ts's fallback is
    // PERMANENT (broken mode posts no further worker requests), so the
    // worker-round negative control below could never run after it.
    if (fixture.crashFallback) {
      const crashResult = await runCrashSubLeg(page, args, fixture);
      for (const result of crashResult.checks) checks.push(result);
      // The crash's own disclosure — main.ts's worker-host log of the
      // fallback ("Point-cloud worker failed; falling back to main-thread
      // generation.") — is an EXPECTED console error here; any other is not.
      const unexpectedConsole = consoleErrors.filter(
        (message) =>
          !/Point-cloud worker failed; falling back to main-thread generation/.test(
            message,
          ),
      );
      const errorText = await visibleErrorText(page);
      check(
        "page errors",
        pageErrors.length === 0,
        pageErrors.length ? pageErrors.join(" | ") : "none",
      );
      check(
        "console errors",
        unexpectedConsole.length === 0,
        unexpectedConsole.length
          ? unexpectedConsole.join(" | ")
          : consoleErrors.length
            ? "only the expected fallback disclosure"
            : "none",
      );
      check("visible app error", errorText.length === 0, errorText || "none");
      return {
        ok: checks.every((entry) => entry.ok),
        fixture,
        checks,
        elapsedMs: Date.now() - started,
      };
    }

    // Negative control. The clip leg's sharper pair removes ONLY the clip —
    // the same finite group keeps rendering — while every other leg clears
    // the tiling block outright through the live checkbox.
    const beforeClear = await readCloudWorkerProbe(page);
    const clearAfterId = maxWorkerRequestId(beforeClear);
    let untiledCapture;
    let distinctness;
    if (fixture.analyticClip) {
      await page.locator("#tilingClip").selectOption("");
      const clipRemoved = await waitForDocument(
        page,
        (document) =>
          document.tiling?.group === fixture.tiling.group &&
          document.tiling.clip === undefined,
      );
      const clipRemovedRound = await waitForClipWorkerRound(
        page,
        fixture.tiling.group,
        false,
        args.settle,
        clearAfterId,
      );
      untiledCapture = await captureCanvas(
        page,
        args,
        `${fixture.key}-matrix-no-clip`,
      );
      distinctness = await screenshotDiff(
        page,
        tiledCapture.png,
        untiledCapture.png,
      );
      check(
        "clip removal worker round",
        clipRemoved.ok && clipRemovedRound.round !== null,
        `clipRemoved=${clipRemoved.ok}, tiling=${exact(clipRemoved.document?.tiling)}, request=${exact(clipRemovedRound.round?.request ?? null)}`,
      );
    } else {
      const checkbox = page.locator("#tilingEnabledCheckbox");
      await checkbox.scrollIntoViewIfNeeded();
      await checkbox.focus();
      await checkbox.press("Space");
      const cleared = await waitForDocument(
        page,
        (document) => document.tiling === undefined,
      );
      const ordinaryRound = await waitForWorkerRound(
        page,
        null,
        args.settle,
        clearAfterId,
      );
      const clearedNote = await page.evaluate(
        () => document.getElementById("tilingNote")?.textContent ?? "",
      );
      untiledCapture = await captureCanvas(
        page,
        args,
        `${fixture.key}-matrix-untiled`,
      );
      distinctness = await screenshotDiff(
        page,
        tiledCapture.png,
        untiledCapture.png,
      );
      check(
        "tiled/disabled frame",
        cleared.ok &&
          ordinaryRound.round !== null &&
          clearedNote ===
            "Off — Points, Flame, Solid, and Surface render the original attractor once.",
        `cleared=${cleared.ok}, note=${clearedNote || "none"}, request=${exact(ordinaryRound.round?.request ?? null)}`,
      );
    }

    const minDiff = fixture.minDiff ?? args.diff;
    check(
      "structural difference",
      tiledCapture.metrics.coverage >= args.draw &&
        untiledCapture.metrics.coverage >= args.draw &&
        distinctness.fraction >= minDiff,
      `tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, untiled=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%`,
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
      fixture,
      checks,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * Cloud-worker crash sub-leg: kill the cloud worker the way a real crash
 * arrives (the error event main.ts's `worker.onerror` wiring forwards to
 * CloudGenerator.handleError — cloud-generator.ts:264) and prove the tiled
 * cloud SURVIVES the permanent synchronous fallback. handleError re-runs the
 * freshest outstanding request through `computeSync` — the same pure
 * `generateCloud` the worker runs, tiling included — and broken mode posts
 * nothing further, so the probe must show NO new worker request while the
 * note returns to Active and the frame draws.
 */
async function runCrashSubLeg(page, args, fixture) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });

  const before = await readCloudWorkerProbe(page);
  const crashState = await page.evaluate(() => {
    const worker = window.__tilingCloudWorkerProbe?.workers?.find((w) =>
      w.url.includes("cloud-worker"),
    );
    if (!worker || typeof worker.crash !== "function") return null;
    worker.crash();
    return { terminated: worker.terminated };
  });
  check(
    "cloud worker crashed",
    crashState !== null && crashState.terminated === true,
    crashState === null
      ? "no cloud worker entry with a crash hook was found"
      : `terminated=${crashState.terminated}`,
  );

  // The crash itself may already have re-run the outstanding request
  // synchronously (handleError's `pending ?? inFlight` recompute), so the
  // note can flip to Active without any further edit. Click regenerate
  // anyway: in broken mode it MUST go through computeAndDeliver — no post.
  await openSection(page, "rendererQualitySection");
  await page.locator("#regenerateBtn").click();
  const regenerated = await waitForTilingNote(
    page,
    /Active in Points — .* · complete/,
    args.settle,
  );
  await page.waitForTimeout(2 * POLL_MS);
  const after = await readCloudWorkerProbe(page);
  const pointCount = await page.evaluate(() => {
    const count = document.getElementById("pointCount")?.textContent ?? "";
    return Number(count.replace(/[^\d]/g, "")) > 0;
  });
  const capture = await captureCanvas(
    page,
    args,
    `${fixture.key}-matrix-crash-fallback`,
  );
  check(
    "crash fallback keeps the tiled cloud",
    regenerated.ok &&
      after.requests.length === before.requests.length &&
      pointCount &&
      capture.metrics.coverage >= args.draw,
    `regenerated=${regenerated.ok}, worker requests=${before.requests.length}->${after.requests.length} (sync fallback posts none), pointCount=${pointCount}, draw=${(capture.metrics.coverage * 100).toFixed(2)}%`,
  );

  return { checks };
}
