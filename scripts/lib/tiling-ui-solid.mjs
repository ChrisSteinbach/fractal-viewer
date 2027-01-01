import {
  POLL_MS,
  captureCanvas,
  closePanel,
  exact,
  loadPreset,
  openApp,
  openSection,
  screenshotDiff,
  setRangeValue,
  visibleErrorText,
  waitForDocument,
  waitForExactTiling,
  waitForModeNote,
  waitForTilingNote,
} from "./tiling-ui-support.mjs";

/** The focused Solid quality: the smallest stepped grid and budget the panel
 * offers, so the leg's worker and marcher converge quickly without changing
 * the tiling block. */
export async function configureFocusedSolidQuality(page) {
  await openSection(page, "rendererQualitySection");
  await setRangeValue(page, "#solidIterationsSlider", 0);
  await setRangeValue(page, "#solidResolutionSlider", 128);
  return page.evaluate(() => ({
    iterations:
      document.getElementById("solidIterationsLabel")?.textContent ?? "",
    resolution:
      document.getElementById("solidResolutionLabel")?.textContent ?? "",
  }));
}

/** The voxel worker probe: Solid's accumulation host. The 3D material leg
 * requires one unchanged host; the 4D deposition leg requires replacement
 * for authored tiling edits but same-host settled view commands. */
export function readSolidWorkerProbe(page) {
  return page.evaluate(() => {
    const workers = window.__tilingCloudWorkerProbe?.workers ?? [];
    return {
      workers: workers
        .filter((worker) => worker.url.includes("voxel-worker"))
        .map((worker, index) => ({
          index,
          url: worker.url,
          terminated: worker.terminated === true,
          requests: worker.requests,
          replies: worker.replies,
        })),
    };
  });
}

function solidTerminalGrids(worker) {
  return worker.replies.filter(
    (reply) =>
      reply.type === "grid" &&
      reply.iterationsBudget > 0 &&
      reply.iterationsDone >= reply.iterationsBudget,
  );
}

function matchingSolidRound(
  probe,
  tiling,
  fourD,
  afterCreated = 0,
  expectedSeed = null,
) {
  for (let at = probe.workers.length - 1; at >= afterCreated; at--) {
    const worker = probe.workers[at];
    const start = worker.requests.find(
      (request) =>
        request.type === "start" &&
        request.fourD === fourD &&
        (expectedSeed === null || request.seed === expectedSeed) &&
        exact(request.tiling) === exact(tiling),
    );
    if (!start) continue;
    return {
      worker,
      start,
      terminal: solidTerminalGrids(worker).at(-1) ?? null,
    };
  }
  return null;
}

async function readSolidUi(page) {
  return page.evaluate(() => ({
    active:
      document.getElementById("modeSolidBtn")?.getAttribute("aria-pressed") ===
      "true",
    note: document.getElementById("tilingNote")?.textContent ?? "",
    progress: document.getElementById("solidProgress")?.textContent ?? "",
  }));
}

async function waitForSolidRound(
  page,
  tiling,
  fourD,
  afterCreated,
  timeout,
  expectedSeed = null,
) {
  const deadline = Date.now() + timeout;
  let probe = await readSolidWorkerProbe(page);
  let round = matchingSolidRound(
    probe,
    tiling,
    fourD,
    afterCreated,
    expectedSeed,
  );
  let ui = await readSolidUi(page);
  while (Date.now() < deadline) {
    const notePass =
      tiling === null
        ? ui.note.startsWith("Off — Points, Flame, Solid, and Surface")
        : ui.note.includes("Active in 4D Solid");
    if (
      round?.terminal !== null &&
      ui.active &&
      ui.progress.includes("converged") &&
      notePass
    ) {
      return { ok: true, probe, round, ui };
    }
    await page.waitForTimeout(POLL_MS);
    probe = await readSolidWorkerProbe(page);
    round = matchingSolidRound(
      probe,
      tiling,
      fourD,
      afterCreated,
      expectedSeed,
    );
    ui = await readSolidUi(page);
  }
  return { ok: false, probe, round, ui };
}

async function waitForAdditionalSolidTerminal(
  page,
  workerIndex,
  afterSequence,
  timeout,
  expectedRevision = null,
) {
  const deadline = Date.now() + timeout;
  let probe = await readSolidWorkerProbe(page);
  while (Date.now() < deadline) {
    const worker = probe.workers[workerIndex];
    // Match the LAST command's revision, not merely "any terminal after the
    // command": the worker may post an older endpoint's converged grid in
    // the same delivery window the newer command is recorded in, so probe
    // sequence alone can rank a stale (and, by the app's own revision guard,
    // never-displayed) reply first. Those stale publishes are legitimate
    // worker behavior; the endpoint under test is the newest revision's.
    const terminal = worker
      ? solidTerminalGrids(worker).find(
          (reply) =>
            reply.sequence > afterSequence &&
            (expectedRevision === null ||
              reply.viewRevision === expectedRevision),
        )
      : null;
    const ui = await readSolidUi(page);
    if (terminal && ui.active && ui.progress.includes("converged")) {
      return { ok: true, probe, worker, terminal, ui };
    }
    await page.waitForTimeout(POLL_MS);
    probe = await readSolidWorkerProbe(page);
  }
  return {
    ok: false,
    probe,
    worker: probe.workers[workerIndex] ?? null,
    terminal: null,
    ui: await readSolidUi(page),
  };
}

export async function waitForSolidConverged(page, timeout = 300_000) {
  const deadline = Date.now() + timeout;
  let text = "";
  while (Date.now() < deadline) {
    text = await page.evaluate(
      () => document.getElementById("solidProgress")?.textContent ?? "",
    );
    if (text.includes("converged")) return { ok: true, text };
    await page.waitForTimeout(POLL_MS);
  }
  return { ok: false, text };
}

/** The Sampled Solid legs: drive the real voxel session to a converged
 * budget, capture the tiled frame, flip the tiling checkbox, and capture
 * again. The edit must be material-only — the same worker host with the same
 * grid, re-folding queries per frame — so the frame difference is the tiled
 * geometry's and nothing else's, exactly like the backdrop scope's frozen
 * cloud isolates the backdrop layer. */
export async function runSolidPresetLeg(browser, args, fixture) {
  const { preset } = fixture;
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
    const quality = await configureFocusedSolidQuality(page);
    const beforeSolid = await readSolidWorkerProbe(page);
    const mode = await waitForModeNote(
      page,
      "modeSolidBtn",
      /(Active in 3D Solid|Unavailable in Solid)/,
      args.settle,
    );
    const converged = await waitForSolidConverged(page, args.settle);
    check(
      "Solid entry and converged budget",
      loaded &&
        installed.ok &&
        points.ok &&
        quality.iterations === "1.0M" &&
        quality.resolution === "128³" &&
        mode.ok &&
        mode.note.includes("Active in 3D Solid") &&
        converged.ok,
      `quality=${quality.iterations}/${quality.resolution}, note=${mode.note || "none"}, status=${converged.text || "none"}`,
    );
    if (!converged.ok) {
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
        ok: false,
        preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }

    const tiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-solid-tiled`,
    );
    const beforeOff = await readSolidWorkerProbe(page);
    await openSection(page, "tilingSection");
    await page.locator("#tilingEnabledCheckbox").scrollIntoViewIfNeeded();
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );
    const off = await waitForTilingNote(
      page,
      /Off — Points, Flame, Solid, and Surface render the original attractor once/,
      args.settle,
    );
    await page.waitForTimeout(1_000);
    const untiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-solid-off`,
    );
    const distinctness = await screenshotDiff(
      page,
      tiledCapture.png,
      untiledCapture.png,
    );
    const afterOff = await readSolidWorkerProbe(page);
    const minDiff = preset.minDiff ?? args.diff;
    check(
      "tiled/Off Solid frame with unchanged worker",
      cleared.ok &&
        off.ok &&
        beforeOff.workers.length === afterOff.workers.length &&
        tiledCapture.metrics.coverage >= args.draw &&
        untiledCapture.metrics.coverage >= args.draw &&
        distinctness.fraction >= minDiff,
      `cleared=${cleared.ok}, workers=${beforeOff.workers.length}->${afterOff.workers.length}, tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, off=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%, status=${off.note || "none"}`,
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

async function authorSolid4TilingEdit(page, nextTiling) {
  await openSection(page, "tilingSection");
  if (nextTiling.kind === "lattice") {
    await setRangeValue(page, "#tilingCellScaleSlider", nextTiling.cellScale);
  } else {
    await page.locator("#tilingGroup").selectOption(nextTiling.group);
  }
  return waitForExactTiling(page, nextTiling);
}

async function exerciseFourDSolidView(page, args, key, target, before) {
  const checks = [];
  if (!target.ok || !target.round) {
    return {
      checks: [
        {
          name: "4D Solid rotor/slice stays in one worker",
          ok: false,
          detail: "no completed active Solid worker was available",
        },
      ],
      capture: before,
      target,
    };
  }
  const workerIndex = target.round.worker.index;
  const beforeProbe = await readSolidWorkerProbe(page);
  const beforeWorker = beforeProbe.workers[workerIndex];
  const beforeStarts = beforeWorker.requests.filter(
    (request) => request.type === "start",
  ).length;
  const beforeRequestCount = beforeWorker.requests.length;
  await openSection(page, "viewControls");
  const autoMotion = page.locator("#autoMotionToggle");
  if (await autoMotion.isChecked()) await autoMotion.click();
  await setRangeValue(page, "#fourDTumbleSpeedSlider", 3);
  await closePanel(page);

  const canvas = page.locator("#container canvas").first();
  await canvas.evaluate((element) => {
    window.__tilingSolidRotorAccepted = 0;
    element.addEventListener("keydown", (event) => {
      if (event.key.startsWith("Arrow") && event.defaultPrevented) {
        window.__tilingSolidRotorAccepted += 1;
      }
    });
  });
  await canvas.focus();
  await page.keyboard.down("Shift");
  for (let step = 0; step < 4; step++) {
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp");
  }
  await page.keyboard.up("Shift");

  await openSection(page, "viewControls");
  const slice = page.locator("#fourDSliceToggle");
  if (!(await slice.isChecked())) await slice.click();
  await setRangeValue(page, "#fourDSliceSlider", 0.35);
  await closePanel(page);

  const afterCommands = await readSolidWorkerProbe(page);
  const commandWorker = afterCommands.workers[workerIndex];
  const viewCommands = commandWorker.requests
    .slice(beforeRequestCount)
    .filter((request) => request.type === "setFourDView");
  const lastViewCommand = viewCommands.at(-1);
  const settled = lastViewCommand
    ? await waitForAdditionalSolidTerminal(
        page,
        workerIndex,
        lastViewCommand.sequence,
        args.settle,
        lastViewCommand.viewRevision,
      )
    : {
        ok: false,
        probe: afterCommands,
        worker: commandWorker,
        terminal: null,
        ui: await readSolidUi(page),
      };
  const after = await captureCanvas(page, args, `${key}-solid4-view-after`);
  const diff = await screenshotDiff(page, before.png, after.png);
  const finalWorker = settled.probe.workers[workerIndex];
  const finalStarts = finalWorker?.requests.filter(
    (request) => request.type === "start",
  ).length;
  const view = await page.evaluate(() => ({
    motion: document.getElementById("autoMotionToggle")?.checked === true,
    slice: document.getElementById("fourDSliceToggle")?.checked === true,
    position: document.getElementById("fourDSliceSlider")?.value ?? "",
    rotorAccepted: window.__tilingSolidRotorAccepted ?? 0,
    note: document.getElementById("tilingNote")?.textContent ?? "",
  }));
  checks.push({
    name: "4D Solid rotor/slice stays in one worker",
    ok:
      settled.ok &&
      settled.probe.workers.length === beforeProbe.workers.length &&
      finalWorker?.terminated === false &&
      finalStarts === beforeStarts &&
      viewCommands.length >= 2 &&
      lastViewCommand?.view?.sliceOn === true &&
      lastViewCommand.view.sliceCenter === 0.35 &&
      lastViewCommand.viewRevision === settled.terminal?.viewRevision &&
      settled.terminal?.hierarchy === "present" &&
      view.rotorAccepted === 8 &&
      !view.motion &&
      view.slice &&
      Number(view.position) === 0.35 &&
      view.note.includes("Active in 4D Solid") &&
      after.metrics.coverage >= args.draw &&
      diff.fraction >= 0.0005,
    detail: `workers=${beforeProbe.workers.length}->${settled.probe.workers.length}, starts=${beforeStarts}->${finalStarts}, viewCommands=${viewCommands.length}, revisions=${lastViewCommand?.viewRevision ?? "none"}/${settled.terminal?.viewRevision ?? "none"}, hierarchy=${settled.terminal?.hierarchy ?? "none"}, terminal=${settled.ok}, draw=${(after.metrics.coverage * 100).toFixed(2)}%, diff=${(diff.fraction * 100).toFixed(2)}%, accepted=${view.rotorAccepted}`,
  });
  return { checks, capture: after, target };
}

/** The 4D Solid representation gate. Unlike the 3D material leg above, an
 * authored tiling edit replaces the voxel worker while retaining its seed;
 * settled rotor/slice endpoints then rebuild inside that replacement worker. */
export async function runSolid4PresetLeg(browser, args, fixture) {
  const { preset, nextTiling } = fixture;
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
    const quality = await configureFocusedSolidQuality(page);
    const beforeSolid = await readSolidWorkerProbe(page);
    const mode = await waitForModeNote(
      page,
      "modeSolidBtn",
      /Active in 4D Solid/,
      args.settle,
    );
    const initial = await waitForSolidRound(
      page,
      preset.tiling,
      true,
      beforeSolid.workers.length,
      args.settle,
    );
    check(
      "4D Solid worker-baked entry",
      loaded &&
        installed.ok &&
        points.ok &&
        quality.iterations === "1.0M" &&
        quality.resolution === "128³" &&
        mode.ok &&
        initial.ok &&
        initial.round?.start.fourD === true &&
        initial.round.terminal?.hierarchy === "present",
      `quality=${quality.iterations}/${quality.resolution}, workers=${beforeSolid.workers.length}->${initial.probe.workers.length}, start=${exact(initial.round?.start ?? null)}, hierarchy=${initial.round?.terminal?.hierarchy ?? "none"}, status=${initial.ui.note || mode.note || "none"}`,
    );
    if (!initial.ok || !initial.round) {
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
        ok: false,
        preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }

    const beforeEdit = await readSolidWorkerProbe(page);
    const installedEdit = await authorSolid4TilingEdit(page, nextTiling);
    const edited = await waitForSolidRound(
      page,
      nextTiling,
      true,
      beforeEdit.workers.length,
      args.settle,
      initial.round.start.seed,
    );
    const priorWorker = edited.probe.workers[initial.round.worker.index];
    check(
      "same-seed 4D tiling edit replaces the worker",
      installedEdit.ok &&
        edited.ok &&
        priorWorker?.terminated === true &&
        edited.probe.workers.length === beforeEdit.workers.length + 1 &&
        edited.round?.start.seed === initial.round.start.seed &&
        edited.round?.terminal?.hierarchy === "present",
      `authored=${installedEdit.ok}, workers=${beforeEdit.workers.length}->${edited.probe.workers.length}, terminated=${priorWorker?.terminated ?? "missing"}, seed=${initial.round.start.seed}->${edited.round?.start.seed ?? "none"}, hierarchy=${edited.round?.terminal?.hierarchy ?? "none"}`,
    );
    if (!edited.ok || !edited.round) {
      return {
        ok: false,
        preset,
        checks,
        elapsedMs: Date.now() - started,
      };
    }

    let tiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-solid4-edited`,
    );
    const viewResult = await exerciseFourDSolidView(
      page,
      args,
      preset.key,
      edited,
      tiledCapture,
    );
    for (const result of viewResult.checks) checks.push(result);
    tiledCapture = viewResult.capture;

    const beforeOff = await readSolidWorkerProbe(page);
    await openSection(page, "tilingSection");
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );
    const off = await waitForSolidRound(
      page,
      null,
      true,
      beforeOff.workers.length,
      args.settle,
      edited.round.start.seed,
    );
    const untiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-solid4-off`,
    );
    const distinctness = await screenshotDiff(
      page,
      tiledCapture.png,
      untiledCapture.png,
    );
    const minDiff = preset.minDiff ?? args.diff;
    check(
      "same-seed tiled/Off 4D Solid frame",
      cleared.ok &&
        off.ok &&
        off.round?.start.seed === edited.round.start.seed &&
        off.round?.terminal?.hierarchy === "present" &&
        off.probe.workers[edited.round.worker.index]?.terminated === true &&
        off.probe.workers.length === beforeOff.workers.length + 1 &&
        tiledCapture.metrics.coverage >= args.draw &&
        untiledCapture.metrics.coverage >= args.draw &&
        distinctness.fraction >= minDiff,
      `cleared=${cleared.ok}, workers=${beforeOff.workers.length}->${off.probe.workers.length}, seed=${edited.round.start.seed}->${off.round?.start.seed ?? "none"}, hierarchy=${off.round?.terminal?.hierarchy ?? "none"}, tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, off=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%, status=${off.ui.note || "none"}`,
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
