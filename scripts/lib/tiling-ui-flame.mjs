import process from "node:process";
import { chromium } from "./browser.mjs";
import {
  POLL_MS,
  captureCanvas,
  closePanel,
  copyShareLink,
  decodeHash,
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
} from "./tiling-ui-support.mjs";

export async function readFlameWorkerProbe(page) {
  return page.evaluate(() => {
    const workers = window.__tilingCloudWorkerProbe?.workers ?? [];
    return {
      workers: workers
        .filter((worker) => worker.url.includes("flame-worker"))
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

function flameTerminalReplies(worker) {
  return worker.replies.filter(
    (reply) =>
      (reply.type === "progress" || reply.type === "sharedFrame") &&
      reply.iterationsBudget > 0 &&
      reply.iterationsDone >= reply.iterationsBudget,
  );
}

function matchingFlameRound(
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
    const outcome = worker.replies.find(
      (reply) => reply.type === "tilingOutcome",
    );
    const backend = worker.replies.find((reply) => reply.type === "backend");
    const terminals = flameTerminalReplies(worker);
    return {
      worker,
      start,
      outcome,
      backend,
      terminal: terminals.at(-1) ?? null,
      terminalCount: terminals.length,
    };
  }
  return null;
}

async function readFlameUi(page) {
  return page.evaluate(() => ({
    active:
      document.getElementById("modeFlameBtn")?.getAttribute("aria-pressed") ===
      "true",
    note: document.getElementById("tilingNote")?.textContent ?? "",
    backend: document.getElementById("flameBackendNote")?.textContent ?? "",
    backendWarning:
      document
        .getElementById("flameBackendNote")
        ?.classList.contains("flame-note") === true,
    progress: document.getElementById("flameProgress")?.textContent ?? "",
  }));
}

export async function waitForFlameRound(
  page,
  tiling,
  fourD,
  afterCreated,
  timeout,
  expectedSeed = null,
  expectedBackend = "gpu",
) {
  const deadline = Date.now() + timeout;
  let probe = await readFlameWorkerProbe(page);
  let round = matchingFlameRound(
    probe,
    tiling,
    fourD,
    afterCreated,
    expectedSeed,
  );
  let ui = await readFlameUi(page);
  while (Date.now() < deadline) {
    const active = tiling !== null;
    const outcomePass = active
      ? round?.outcome?.outcome?.availability === "active"
      : true;
    // The CPU fallback arm asserts the backend the WORKER reported and
    // skips the "GPU accumulation" pane-string pairing, which is a
    // GPU-backend disclosure.
    const backendPass = active
      ? expectedBackend === "gpu"
        ? round?.backend?.backend === "gpu" &&
          ui.backend.startsWith("GPU accumulation") &&
          ui.backendWarning === (round.backend.software === true)
        : round?.backend?.backend === expectedBackend
      : round?.backend !== undefined;
    const notePass = active
      ? ui.note.includes("Active in Flame")
      : ui.note.startsWith("Off — Points, Flame, Solid, and Surface");
    if (
      round?.terminal != null &&
      ui.active &&
      outcomePass &&
      backendPass &&
      notePass
    ) {
      return { ok: true, probe, round, ui };
    }
    await page.waitForTimeout(POLL_MS);
    probe = await readFlameWorkerProbe(page);
    round = matchingFlameRound(
      probe,
      tiling,
      fourD,
      afterCreated,
      expectedSeed,
    );
    ui = await readFlameUi(page);
  }
  return { ok: false, probe, round, ui };
}

async function waitForAdditionalFlameTerminal(
  page,
  workerIndex,
  afterSequence,
  timeout,
) {
  const deadline = Date.now() + timeout;
  let probe = await readFlameWorkerProbe(page);
  while (Date.now() < deadline) {
    const worker = probe.workers[workerIndex];
    if (
      worker &&
      flameTerminalReplies(worker).some(
        (reply) => reply.sequence > afterSequence,
      ) &&
      (await readFlameUi(page)).note.includes("Active in Flame")
    ) {
      return { ok: true, probe, worker };
    }
    await page.waitForTimeout(POLL_MS);
    probe = await readFlameWorkerProbe(page);
  }
  return { ok: false, probe, worker: probe.workers[workerIndex] ?? null };
}

export async function configureFocusedFlameQuality(page) {
  await openSection(page, "rendererQualitySection");
  await setRangeValue(page, "#flameIterationsSlider", 0);
  await setRangeValue(page, "#flameSupersampleSlider", 1);
  return page.evaluate(() => ({
    iterations:
      document.getElementById("flameIterationsLabel")?.textContent ?? "",
    supersample:
      document.getElementById("flameSupersampleLabel")?.textContent ?? "",
  }));
}

async function exerciseFlameLatestWins(page, args, seed) {
  const checks = [];
  const before = await readFlameWorkerProbe(page);
  const afterCreated = before.workers.length;
  await openSection(page, "tilingSection");
  // Both edits happen in one main-thread task. The first replacement host is
  // therefore observable but cannot finish before the second edit retires it.
  await page.evaluate(() => {
    const scale = document.getElementById("tilingCellScaleSlider");
    if (!(scale instanceof HTMLInputElement)) {
      throw new Error("lattice scale control missing");
    }
    for (const value of ["1.7", "1.8"]) {
      scale.value = value;
      scale.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  const authored = await waitForExactTiling(page, {
    kind: "lattice",
    cellScale: 1.8,
  });
  const latest = await waitForFlameRound(
    page,
    { kind: "lattice", cellScale: 1.8 },
    false,
    afterCreated,
    args.settle,
  );
  const replacements = latest.probe.workers.slice(afterCreated);
  const stale = replacements.find((worker) =>
    worker.requests.some(
      (request) =>
        request.type === "start" &&
        exact(request.tiling) === exact({ kind: "lattice", cellScale: 1.7 }),
    ),
  );
  const staleTerminals = stale ? flameTerminalReplies(stale) : [];
  const staleActiveRelabel = stale?.replies.some(
    (reply) =>
      reply.noteAfterDispatch?.includes("Active in Flame") === true ||
      reply.noteAfterDispatch?.includes("bounded mirrored lattice") === true,
  );
  checks.push({
    name: "rapid latest-wins Flame edit",
    ok:
      authored.ok &&
      stale !== undefined &&
      stale.terminated &&
      staleTerminals.length === 0 &&
      staleActiveRelabel !== true &&
      latest.ok &&
      latest.round?.start.seed === seed,
    detail: `workers=${before.workers.length}->${latest.probe.workers.length}, staleTerminals=${staleTerminals.length}, staleRelabel=${Boolean(staleActiveRelabel)}, latest=${exact(latest.round?.start ?? null)}, status=${latest.ui.note || "none"}`,
  });
  return { checks, target: latest };
}

async function exerciseFourDFlameView(page, args, key, target, before) {
  const checks = [];
  if (!target.ok || !target.round) {
    checks.push({
      name: "4D Flame rotor/slice stays in one worker",
      ok: false,
      detail:
        "no completed active Flame worker was available for view commands",
    });
    return { checks, capture: before, target };
  }
  const workerIndex = target.round.worker.index;
  const beforeProbe = await readFlameWorkerProbe(page);
  const beforeWorker = beforeProbe.workers[workerIndex];
  const beforeStarts = beforeWorker.requests.filter(
    (request) => request.type === "start",
  ).length;
  const beforeRequestCount = beforeWorker.requests.length;
  await openSection(page, "viewControls");
  const autoMotion = page.locator("#autoMotionToggle");
  if (await autoMotion.isChecked()) await autoMotion.click();
  await setRangeValue(page, "#fourDTumbleSpeedSlider", 3);
  const beforeLink = await copyShareLink(page);
  const beforeDocument = decodeHash(new URL(beforeLink).hash);
  await closePanel(page);

  const canvas = page.locator("#container canvas").first();
  await canvas.evaluate((element) => {
    window.__tilingFlameRotorAccepted = 0;
    element.addEventListener("keydown", (event) => {
      if (event.key.startsWith("Arrow") && event.defaultPrevented) {
        window.__tilingFlameRotorAccepted += 1;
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
  const posedLink = await copyShareLink(page);
  const posedDocument = decodeHash(new URL(posedLink).hash);
  await closePanel(page);

  const afterCommands = await readFlameWorkerProbe(page);
  const commandWorker = afterCommands.workers[workerIndex];
  const viewCommands = commandWorker.requests
    .slice(beforeRequestCount)
    .filter((request) => request.type === "setFourDView");
  const lastViewCommand = viewCommands.at(-1);
  const settled = lastViewCommand
    ? await waitForAdditionalFlameTerminal(
        page,
        workerIndex,
        lastViewCommand.sequence,
        args.settle,
      )
    : { ok: false, probe: afterCommands, worker: commandWorker };
  const after = await captureCanvas(page, args, `${key}-flame-view-after`);
  const diff = await screenshotDiff(page, before.png, after.png);
  const finalWorker = settled.probe.workers[workerIndex];
  const finalStarts = finalWorker?.requests.filter(
    (request) => request.type === "start",
  ).length;
  const pairChanged =
    exact({ p: posedDocument.fourD?.p, q: posedDocument.fourD?.q }) !==
    exact({ p: beforeDocument.fourD?.p, q: beforeDocument.fourD?.q });
  const view = await page.evaluate(() => ({
    motion: document.getElementById("autoMotionToggle")?.checked === true,
    slice: document.getElementById("fourDSliceToggle")?.checked === true,
    position: document.getElementById("fourDSliceSlider")?.value ?? "",
    rotorAccepted: window.__tilingFlameRotorAccepted ?? 0,
    note: document.getElementById("tilingNote")?.textContent ?? "",
  }));
  checks.push({
    name: "4D Flame rotor/slice stays in one worker",
    ok:
      settled.ok &&
      settled.probe.workers.length === beforeProbe.workers.length &&
      finalWorker?.terminated === false &&
      finalStarts === beforeStarts &&
      viewCommands.length >= 2 &&
      lastViewCommand?.view?.sliceOn === true &&
      lastViewCommand.view.sliceCenter === 0.35 &&
      pairChanged &&
      posedDocument.fourD?.sliceOn === true &&
      posedDocument.fourD.sliceCenter === 0.35 &&
      view.rotorAccepted === 8 &&
      !view.motion &&
      view.slice &&
      Number(view.position) === 0.35 &&
      view.note.includes("Active in Flame") &&
      diff.fraction >= 0.0005,
    detail: `workers=${beforeProbe.workers.length}->${settled.probe.workers.length}, starts=${beforeStarts}->${finalStarts}, viewCommands=${viewCommands.length}, terminal=${settled.ok}, diff=${(diff.fraction * 100).toFixed(2)}%, pair=${pairChanged}, accepted=${view.rotorAccepted}, savedSlice=${posedDocument.fourD?.sliceOn ?? "missing"}/${posedDocument.fourD?.sliceCenter ?? "missing"}`,
  });
  return { checks, capture: after, target };
}

export async function runFlamePresetLeg(browser, args, fixture) {
  const { preset, fourD, lifecycle } = fixture;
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
    const shareLink = await copyShareLink(page);
    const shared = decodeHash(new URL(shareLink).hash);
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
    const restoredPoints = await waitForModeNote(
      page,
      "modePointsBtn",
      /Active in Points — .* · complete/,
      args.settle,
    );
    const quality = await configureFocusedFlameQuality(page);
    const beforeFlame = await readFlameWorkerProbe(page);
    await page.locator("#modeFlameBtn").click();
    const initial = await waitForFlameRound(
      page,
      preset.tiling,
      fourD,
      beforeFlame.workers.length,
      args.settle,
    );
    check(
      "copied-link Flame Worker",
      loaded &&
        installed.ok &&
        points.ok &&
        shareLink.includes("#v1=") &&
        exact(shared.tiling) === exact(preset.tiling) &&
        restored.ok &&
        restoredPoints.ok &&
        quality.iterations === "1.0M" &&
        quality.supersample === "1×" &&
        initial.ok &&
        initial.round?.start.fourD === fourD,
      `link=${shareLink.includes("#v1=")}, tiling=${restored.ok}, quality=${quality.iterations}/${quality.supersample}, workers=${beforeFlame.workers.length}->${initial.probe.workers.length}, start=${exact(initial.round?.start ?? null)}`,
    );
    check(
      "active GPU terminal",
      initial.ok &&
        initial.round?.outcome?.outcome?.availability === "active" &&
        initial.round.backend?.backend === "gpu" &&
        initial.round.terminal !== null &&
        initial.ui.backend.startsWith("GPU accumulation") &&
        initial.ui.backendWarning === (initial.round.backend.software === true),
      `outcome=${exact(initial.round?.outcome?.outcome ?? null)}, backend=${exact(initial.round?.backend ?? null)}, terminal=${exact(initial.round?.terminal ?? null)}, status=${initial.ui.note || "none"}`,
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

    let tiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-flame-tiled`,
    );
    let activeTarget = initial;
    if (fourD) {
      const viewResult = await exerciseFourDFlameView(
        page,
        args,
        preset.key,
        initial,
        tiledCapture,
      );
      for (const result of viewResult.checks) checks.push(result);
      tiledCapture = viewResult.capture;
    }
    if (lifecycle) {
      const latest = await exerciseFlameLatestWins(
        page,
        args,
        initial.round?.start.seed,
      );
      for (const result of latest.checks) checks.push(result);
      activeTarget = latest.target;
      tiledCapture = await captureCanvas(
        page,
        args,
        `${preset.key}-flame-latest`,
      );
    }

    const beforeOff = await readFlameWorkerProbe(page);
    await openSection(page, "tilingSection");
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );
    const off = await waitForFlameRound(
      page,
      null,
      fourD,
      beforeOff.workers.length,
      args.settle,
      activeTarget.round?.start.seed ?? null,
    );
    const untiledCapture = await captureCanvas(
      page,
      args,
      `${preset.key}-flame-off`,
    );
    const distinctness = await screenshotDiff(
      page,
      tiledCapture.png,
      untiledCapture.png,
    );
    const minDiff = preset.minDiff ?? args.diff;
    check(
      "same-seed tiled/Off Flame frame",
      cleared.ok &&
        off.ok &&
        off.round?.start.seed === activeTarget.round?.start.seed &&
        tiledCapture.metrics.coverage >= args.draw &&
        untiledCapture.metrics.coverage >= args.draw &&
        distinctness.fraction >= minDiff,
      `cleared=${cleared.ok}, seed=${activeTarget.round?.start.seed}->${off.round?.start.seed}, tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, off=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%, status=${off.ui.note || "none"}`,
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

/** Flame CPU leg: WebGPU disabled via --disable-features=Vulkan, --disable-features=WebGPU,
 * or other flag that works. Verifies backend: "cpu" and accumulation completes. */
export async function runFlameCpuPresetLeg(browser, args, fixture) {
  // Create a separate browser with WebGPU disabled
  const cpuLaunch = launchOptionsForCpu(args.mode);
  const cpuBrowser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
    ...cpuLaunch,
  });

  try {
    const { context, page, pageErrors, consoleErrors } = await openApp(
      cpuBrowser,
      args,
    );
    const started = Date.now();
    const checks = [];
    const check = (name, ok, detail) => checks.push({ name, ok, detail });
    try {
      const loaded = await loadPreset(page, fixture.preset.key);
      const installed = await waitForExactTiling(page, fixture.preset.tiling);
      const points = await waitForModeNote(
        page,
        "modePointsBtn",
        /Active in Points — .* · complete/,
        args.settle,
      );
      const shareLink = await copyShareLink(page);
      const shared = decodeHash(new URL(shareLink).hash);
      await page.goto(shareLink, { waitUntil: "load", timeout: 60_000 });
      await page.waitForFunction(
        () => {
          const count =
            document.getElementById("pointCount")?.textContent ?? "";
          return Number(count.replace(/[^\d]/g, "")) > 0;
        },
        undefined,
        { timeout: 60_000 },
      );
      const restored = await waitForExactTiling(page, fixture.preset.tiling);
      const restoredPoints = await waitForModeNote(
        page,
        "modePointsBtn",
        /Active in Points — .* · complete/,
        args.settle,
      );
      const quality = await configureFocusedFlameQuality(page);
      const beforeFlame = await readFlameWorkerProbe(page);
      await page.locator("#modeFlameBtn").click();
      const initial = await waitForFlameRound(
        page,
        fixture.preset.tiling,
        false, // mirroredLattice is 3D
        beforeFlame.workers.length,
        args.settle,
        null,
        "cpu",
      );
      check(
        "copied-link Flame Worker",
        loaded &&
          installed.ok &&
          points.ok &&
          shareLink.includes("#v1=") &&
          exact(shared.tiling) === exact(fixture.preset.tiling) &&
          restored.ok &&
          restoredPoints.ok &&
          quality.iterations === "1.0M" &&
          quality.supersample === "1×" &&
          initial.ok &&
          initial.round?.start.fourD === false,
        `link=${shareLink.includes("#v1=")}, tiling=${restored.ok}, quality=${quality.iterations}/${quality.supersample}, workers=${beforeFlame.workers.length}->${initial.probe.workers.length}, start=${exact(initial.round?.start ?? null)}`,
      );
      check(
        "CPU backend reported",
        initial.round?.backend?.backend === "cpu",
        `backend=${exact(initial.round?.backend ?? null)}, expected="cpu"`,
      );
      check(
        "active terminal",
        initial.round?.outcome?.outcome?.availability === "active" &&
          initial.round?.terminal !== null,
        `outcome=${exact(initial.round?.outcome?.outcome ?? null)}, terminal=${exact(initial.round?.terminal ?? null)}, status=${initial.ui.note || "none"}`,
      );
      const tiledCapture = await captureCanvas(
        page,
        args,
        `${fixture.preset.key}-flame-cpu-tiled`,
      );
      await openSection(page, "tilingSection");
      await page.locator("#tilingEnabledCheckbox").focus();
      await page.locator("#tilingEnabledCheckbox").press("Space");
      const cleared = await waitForDocument(
        page,
        (document) => document.tiling === undefined,
      );
      const off = await waitForFlameRound(
        page,
        null,
        false,
        // The Off accumulation restarts in the SAME worker — search every
        // worker, newest first, rather than excluding the existing one.
        0,
        args.settle,
        initial.round?.start.seed ?? null,
      );
      const untiledCapture = await captureCanvas(
        page,
        args,
        `${fixture.preset.key}-flame-cpu-off`,
      );
      const distinctness = await screenshotDiff(
        page,
        tiledCapture.png,
        untiledCapture.png,
      );
      const minDiff = fixture.preset.minDiff ?? args.diff;
      check(
        "same-seed tiled/Off Flame frame",
        cleared.ok &&
          off.round?.start.seed === initial.round?.start.seed &&
          tiledCapture.metrics.coverage >= args.draw &&
          untiledCapture.metrics.coverage >= args.draw &&
          distinctness.fraction >= minDiff,
        `cleared=${cleared.ok}, seed=${initial.round?.start.seed}->${off.round?.start.seed}, tiled=${(tiledCapture.metrics.coverage * 100).toFixed(2)}%, off=${(untiledCapture.metrics.coverage * 100).toFixed(2)}%, diff=${(distinctness.fraction * 100).toFixed(2)}%/${(minDiff * 100).toFixed(2)}%, status=${off.ui.note || "none"}`,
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
  } finally {
    await cpuBrowser.close().catch(() => {});
  }
}

/** Launch options with WebGPU disabled for flame-cpu scope. */
function launchOptionsForCpu(mode) {
  const env = { ...process.env };
  const flags = [
    "--ignore-certificate-errors",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
    "--disable-webgpu", // Direct disable
    "--disable-features=WebGPU,Vulkan", // Both features
    "--disable-gpu", // Disable all GPU acceleration
    "--use-gl=angle",
    "--use-angle=swiftshader",
  ];
  if (mode.startsWith("x11:")) {
    env.DISPLAY = mode.slice(4);
    return { env, args: flags, headless: false };
  }
  delete env.DISPLAY;
  flags.push("--enable-unsafe-swiftshader");
  return { env, args: flags, headless: true };
}
