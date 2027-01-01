import {
  POLL_MS,
  captureCanvas,
  closePanel,
  copyShareLink,
  decodeHash,
  exact,
  loadPreset,
  openApp,
  openPanel,
  openSection,
  screenshotDiff,
  setRangeValue,
  visibleErrorText,
  waitForDocument,
  waitForExactTiling,
  waitForModeNote,
  waitForTilingNote,
} from "./tiling-ui-support.mjs";

export async function readCloudWorkerProbe(page) {
  return page.evaluate(() => {
    const workers = window.__tilingCloudWorkerProbe?.workers ?? [];
    const cloud = workers.filter((worker) =>
      worker.url.includes("cloud-worker"),
    );
    return {
      created: cloud.length,
      requests: cloud.flatMap((worker) => worker.requests),
      replies: cloud.flatMap((worker) => worker.replies),
    };
  });
}

export async function waitForCloudWorkerProbe(page, predicate, timeout) {
  const deadline = Date.now() + timeout;
  let probe = await readCloudWorkerProbe(page);
  while (Date.now() < deadline) {
    if (predicate(probe)) return { ok: true, probe };
    await page.waitForTimeout(POLL_MS);
    probe = await readCloudWorkerProbe(page);
  }
  return { ok: false, probe };
}

function matchingWorkerRequest(probe, tiling, afterId = 0, numPoints = null) {
  return [...probe.requests]
    .reverse()
    .find(
      (request) =>
        request.id > afterId &&
        exact(request.tiling) === exact(tiling) &&
        (numPoints === null || request.numPoints === numPoints),
    );
}

function matchingWorkerRound(probe, tiling, afterId = 0, numPoints = null) {
  const request = matchingWorkerRequest(probe, tiling, afterId, numPoints);
  if (!request) return null;
  const reply = probe.replies.find((candidate) => candidate.id === request.id);
  if (!reply) return null;
  if (tiling === null) {
    return reply.pointTiling === null ? { request, reply } : null;
  }
  return reply.pointTiling?.availability === "active" &&
    reply.pointTiling.fill === "complete"
    ? { request, reply }
    : null;
}

export async function waitForWorkerRound(
  page,
  tiling,
  timeout,
  afterId = 0,
  numPoints = null,
) {
  const waited = await waitForCloudWorkerProbe(
    page,
    (probe) => matchingWorkerRound(probe, tiling, afterId, numPoints) !== null,
    timeout,
  );
  return {
    ...waited,
    round: matchingWorkerRound(waited.probe, tiling, afterId, numPoints),
  };
}

export async function runPointsPresetLeg(browser, args, fixture) {
  const { preset, fourD, lifecycle } = fixture;
  const app = await openApp(browser, args);
  const { context, page, pageErrors, consoleErrors } = app;
  const started = Date.now();
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  try {
    const loaded = await loadPreset(page, preset.key);
    const installed = await waitForExactTiling(page, preset.tiling);
    const mode = await waitForModeNote(
      page,
      "modePointsBtn",
      /Active in Points — .* · complete/,
      args.settle,
    );
    const initialRound = await waitForWorkerRound(
      page,
      preset.tiling,
      args.settle,
    );
    check(
      "initial Worker result",
      loaded &&
        installed.ok &&
        mode.ok &&
        initialRound.probe.created > 0 &&
        initialRound.round !== null &&
        initialRound.round.request.fourD === fourD,
      `created=${initialRound.probe.created}, request=${exact(initialRound.round?.request ?? null)}, status=${mode.note || "none"}`,
    );

    const shareLink = await copyShareLink(page);
    const validShareLink = shareLink.includes("#v1=");
    await page.goto(shareLink, { waitUntil: "load", timeout: 60_000 });
    await page.waitForFunction(
      () => {
        const count = document.getElementById("pointCount")?.textContent ?? "";
        return Number(count.replace(/[^\d]/g, "")) > 0;
      },
      undefined,
      { timeout: 60_000 },
    );
    const restored = await waitForExactTiling(page, preset.tiling);
    const restoredMode = await waitForModeNote(
      page,
      "modePointsBtn",
      /Active in Points — .* · complete/,
      args.settle,
    );
    // Boot itself intentionally computes synchronously. Regenerate the
    // restored document once so this copied-link cell also crosses the real
    // Worker boundary rather than passing on boot's fallback-shaped path.
    const restoredBefore = await readCloudWorkerProbe(page);
    const restoredAfterId = maxWorkerRequestId(restoredBefore);
    await openSection(page, "rendererQualitySection");
    await page.locator("#regenerateBtn").click();
    const restoredRound = await waitForWorkerRound(
      page,
      preset.tiling,
      args.settle,
      restoredAfterId,
    );
    const restoredSettled = await waitForTilingNote(
      page,
      /Active in Points — .* · complete/,
      args.settle,
    );
    check(
      "copied-link Worker restore",
      validShareLink &&
        restored.ok &&
        restoredMode.ok &&
        restoredRound.probe.created > 0 &&
        restoredRound.round !== null &&
        restoredSettled.ok,
      `link=${validShareLink}, tiling=${restored.ok}, created=${restoredRound.probe.created}, request=${exact(restoredRound.round?.request ?? null)}, status=${restoredSettled.note || restoredMode.note || "none"}`,
    );

    if (lifecycle) {
      const lifecycleResult = await exercisePointsLifecycle(page, args);
      for (const result of lifecycleResult.checks) checks.push(result);
    }

    let viewCapture = null;
    if (fourD) {
      const viewResult = await exerciseFourDPointsView(page, args, preset.key);
      for (const result of viewResult.checks) checks.push(result);
      viewCapture = viewResult.capture;
    }

    const tiledCapture =
      viewCapture ??
      (await captureCanvas(page, args, `${preset.key}-points-tiled`));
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
    const ordinaryRound = await waitForWorkerRound(
      page,
      null,
      args.settle,
      clearAfterId,
    );
    const clearedNote = await page.evaluate(
      () => document.getElementById("tilingNote")?.textContent ?? "",
    );
    const untiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-points-untiled`,
    );
    const distinctness = await screenshotDiff(
      page,
      tiledCapture.png,
      untiledCapture.png,
    );
    const minDiff = preset.minDiff ?? args.diff;
    check(
      "tiled/disabled frame",
      cleared.ok &&
        ordinaryRound.round !== null &&
        clearedNote ===
          "Off — Points, Flame, Solid, and Surface render the original attractor once." &&
        tiledCapture.metrics.coverage >= args.draw &&
        untiledCapture.metrics.coverage >= args.draw &&
        distinctness.fraction >= minDiff,
      `cleared=${cleared.ok}, note=${clearedNote || "none"}, tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, untiled=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%, request=${exact(ordinaryRound.round?.request ?? null)}`,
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

async function exercisePointsLifecycle(page, args) {
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  await openSection(page, "transformsSection");
  const autoUpdate = page.locator("#autoUpdate");
  if (await autoUpdate.isChecked()) await autoUpdate.click();

  await openSection(page, "rendererQualitySection");
  await setRangeValue(page, "#numPointsSlider", 10);
  await openSection(page, "tilingSection");
  await setRangeValue(page, "#tilingCellScaleSlider", 1.7);
  const authored = await waitForDocument(
    page,
    (document) =>
      document.numPoints === 2_000_000 &&
      document.tiling?.kind === "lattice" &&
      document.tiling.cellScale === 1.7,
  );
  const stale = await waitForTilingNote(
    page,
    /Stale Points result — Auto-update is off/,
    10_000,
  );
  const beforeManual = await readCloudWorkerProbe(page);
  await page.waitForTimeout(2 * POLL_MS);
  const afterIdle = await readCloudWorkerProbe(page);
  check(
    "Auto-update-off stale disclosure",
    authored.ok &&
      stale.ok &&
      afterIdle.requests.length === beforeManual.requests.length,
    `${stale.note || "no status"}; requests=${beforeManual.requests.length}->${afterIdle.requests.length}`,
  );

  const manualAfterId = maxWorkerRequestId(afterIdle);
  // One JS task makes the ordering unambiguous: the manual 1.70 request is
  // posted first, then the document advances to 1.80 and Auto-update resumes.
  // A Worker message cannot interleave until all three edits have completed.
  await page.evaluate(() => {
    document.getElementById("regenerateBtn")?.click();
    const scale = document.getElementById("tilingCellScaleSlider");
    if (!(scale instanceof HTMLInputElement)) {
      throw new Error("lattice scale control missing");
    }
    scale.value = "1.8";
    scale.dispatchEvent(new Event("input", { bubbles: true }));
    scale.dispatchEvent(new Event("change", { bubbles: true }));
    document.getElementById("autoUpdate")?.click();
  });
  const latestAuthored = await waitForDocument(
    page,
    (document) =>
      document.numPoints === 2_000_000 &&
      document.tiling?.kind === "lattice" &&
      document.tiling.cellScale === 1.8,
  );
  const manualRound = await waitForWorkerRound(
    page,
    { kind: "lattice", cellScale: 1.7 },
    args.settle,
    manualAfterId,
    2_000_000,
  );
  const manualId = manualRound.round?.request.id ?? manualAfterId;
  const latestRound = await waitForWorkerRound(
    page,
    { kind: "lattice", cellScale: 1.8 },
    args.settle,
    manualId,
    2_000_000,
  );
  const latest = await waitForTilingNote(
    page,
    /Active in Points — .* · complete/,
    args.settle,
  );
  await page.waitForTimeout(POLL_MS);
  const landedProbe = await readCloudWorkerProbe(page);
  const staleReply = landedProbe.replies.find(
    (reply) => reply.id === manualRound.round?.request.id,
  );
  const finalReply = landedProbe.replies.find(
    (reply) => reply.id === latestRound.round?.request.id,
  );
  const staleReplyNote = staleReply?.noteAfterDispatch ?? "";
  check(
    "manual stale reply",
    manualRound.round !== null &&
      /Awaiting regeneration/.test(staleReply?.noteBeforeDispatch ?? "") &&
      /Awaiting regeneration/.test(staleReplyNote) &&
      !/Active in Points/.test(staleReplyNote),
    `request=${exact(manualRound.round?.request ?? null)}, post-reply=${staleReplyNote || "none"}`,
  );
  check(
    "rapid latest-wins result",
    latestAuthored.ok &&
      latestRound.round !== null &&
      finalReply?.noteAfterDispatch?.includes("Active in Points") === true &&
      latest.ok,
    `request=${exact(latestRound.round?.request ?? null)}, post-reply=${finalReply?.noteAfterDispatch || "none"}`,
  );
  return { checks };
}

async function exerciseFourDPointsView(page, args, key) {
  const checks = [];
  const beforeProbe = await readCloudWorkerProbe(page);
  await openSection(page, "viewControls");
  const autoMotion = page.locator("#autoMotionToggle");
  if (await autoMotion.isChecked()) await autoMotion.click();
  await setRangeValue(page, "#fourDTumbleSpeedSlider", 3);
  await page.waitForTimeout(250);
  const beforeLink = await copyShareLink(page);
  const beforeDocument = decodeHash(new URL(beforeLink).hash);
  await closePanel(page);
  const before = await captureCanvas(page, args, `${key}-points-view-before`);
  const canvas = page.locator("#container canvas").first();
  await canvas.evaluate((element) => {
    window.__tilingRotorAccepted = 0;
    element.addEventListener("keydown", (event) => {
      if (event.key.startsWith("Arrow") && event.defaultPrevented) {
        window.__tilingRotorAccepted += 1;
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
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
  );
  await openPanel(page);
  const rotorLink = await copyShareLink(page);
  const rotorDocument = decodeHash(new URL(rotorLink).hash);
  await closePanel(page);
  const rotorFrame = await captureCanvas(
    page,
    args,
    `${key}-points-view-rotor`,
  );
  const rotorDiff = await screenshotDiff(page, before.png, rotorFrame.png);
  await openPanel(page);
  await openSection(page, "viewControls");
  const slice = page.locator("#fourDSliceToggle");
  if (!(await slice.isChecked())) await slice.click();
  await setRangeValue(page, "#fourDSliceSlider", 0.35);
  // Live view state is deliberately out of the continuously saved hash. Two
  // app-owned Copy Link snapshots bracket the focused-canvas rotor keys so the gate
  // proves the rotor itself moved, independently of the later slice edit.
  const posedLink = await copyShareLink(page);
  const posedDocument = decodeHash(new URL(posedLink).hash);
  await closePanel(page);
  const pairChanged =
    exact({ p: rotorDocument.fourD?.p, q: rotorDocument.fourD?.q }) !==
    exact({ p: beforeDocument.fourD?.p, q: beforeDocument.fourD?.q });
  const posed =
    posedDocument.fourD?.sliceOn === true &&
    posedDocument.fourD.sliceCenter === 0.35 &&
    pairChanged;
  await page.waitForTimeout(750);
  const after = await captureCanvas(page, args, `${key}-points-view-after`);
  const afterProbe = await readCloudWorkerProbe(page);
  const viewDiff = await screenshotDiff(page, before.png, after.png);
  const view = await page.evaluate(() => ({
    motion: document.getElementById("autoMotionToggle")?.checked === true,
    slice: document.getElementById("fourDSliceToggle")?.checked === true,
    position: document.getElementById("fourDSliceSlider")?.value ?? "",
    speed: document.getElementById("fourDTumbleSpeedSlider")?.value ?? "",
    note: document.getElementById("tilingNote")?.textContent ?? "",
    rotorAccepted: window.__tilingRotorAccepted ?? 0,
  }));
  checks.push({
    name: "4D rotor/slice is view-only",
    ok:
      !view.motion &&
      view.slice &&
      Number(view.position) === 0.35 &&
      Number(view.speed) === 3 &&
      posed &&
      view.rotorAccepted === 8 &&
      rotorDiff.fraction >= 0.0005 &&
      view.note.includes("Active in Points") &&
      afterProbe.requests.length === beforeProbe.requests.length &&
      afterProbe.replies.length === beforeProbe.replies.length &&
      viewDiff.fraction >= 0.0005,
    detail: `requests=${beforeProbe.requests.length}->${afterProbe.requests.length}, replies=${beforeProbe.replies.length}->${afterProbe.replies.length}, rotorDiff=${(rotorDiff.fraction * 100).toFixed(2)}%, sliceDiff=${(viewDiff.fraction * 100).toFixed(2)}%, rotor=${posed} (pair=${pairChanged}, accepted=${view.rotorAccepted}, savedSlice=${posedDocument.fourD?.sliceOn ?? "missing"}/${posedDocument.fourD?.sliceCenter ?? "missing"}), motion=${view.motion}, slice=${view.position}, speed=${view.speed}`,
  });
  return { checks, capture: after };
}

export function maxWorkerRequestId(probe) {
  return Math.max(0, ...probe.requests.map((request) => request.id ?? 0));
}
