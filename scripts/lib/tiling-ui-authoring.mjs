import {
  captureCanvas,
  copyShareLink,
  decodeHash,
  encodeHash,
  exact,
  loadPreset,
  openApp,
  openSection,
  readDocument,
  visibleErrorText,
  waitForDocument,
  waitForExactTiling,
  waitForModeNote,
} from "./tiling-ui-support.mjs";
import {
  armSurfaceProgressProbe,
  waitForSurfaceTarget,
} from "./tiling-ui-surface.mjs";

const TARGET_PX = 44;

async function pressAndWaitTiling(page, selector, key, wanted) {
  const control = page.locator(selector);
  await control.scrollIntoViewIfNeeded();
  await control.focus();
  await control.press(key);
  return waitForExactTiling(page, wanted);
}

async function readActivationTargets(
  page,
  ids = ["tilingEnabledCheckbox", "tilingKind", "tilingGroup", "tilingClip"],
) {
  return page.evaluate(
    ({ ids, minimum }) => {
      const panel = document.getElementById("panel");
      const panelRect = panel?.getBoundingClientRect() ?? null;
      return ids.map((id) => {
        const control = document.getElementById(id);
        if (!control) return { id, missing: true };
        const label = control.closest("label");
        const target = label ?? control;
        const rect = target.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(centerX, centerY);
        const hitPass =
          hit === target ||
          target.contains(hit) ||
          (label && label.contains(hit));
        const unclipped =
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= window.innerWidth &&
          rect.bottom <= window.innerHeight &&
          (!panelRect ||
            (rect.left >= panelRect.left &&
              rect.right <= panelRect.right &&
              rect.top >= panelRect.top &&
              rect.bottom <= panelRect.bottom));
        return {
          id,
          width: rect.width,
          height: rect.height,
          minimum,
          hitPass,
          unclipped,
          disabled: control.disabled,
        };
      });
    },
    { ids, minimum: TARGET_PX },
  );
}

async function readDormantState(page, reason) {
  return page.evaluate((reasonText) => {
    const checkbox = document.getElementById("tilingEnabledCheckbox");
    const group = document.getElementById("tilingGroup");
    const clip = document.getElementById("tilingClip");
    const note = document.getElementById("tilingNote")?.textContent ?? "";
    return {
      checkboxEnabled:
        checkbox instanceof HTMLInputElement && !checkbox.disabled,
      checkboxChecked:
        checkbox instanceof HTMLInputElement && checkbox.checked === true,
      groupDisabled: group instanceof HTMLSelectElement && group.disabled,
      clipDisabled: clip instanceof HTMLSelectElement && clip.disabled,
      reasonPass: note.includes(reasonText),
      note,
    };
  }, reason);
}

export async function runClearLeakLeg(browser, args) {
  const { context, page } = await openApp(browser, args);
  try {
    if (!(await loadPreset(page, "tiledOctahedron"))) {
      return { ok: false, reason: "tiled preset never changed the document" };
    }
    const finite3 = await waitForExactTiling(page, { group: "b3" });
    if (!finite3.ok) {
      return { ok: false, reason: "tiled preset never installed B3" };
    }

    if (!(await loadPreset(page, "mirroredLattice4"))) {
      return {
        ok: false,
        reason: "4D lattice preset never changed the document",
      };
    }
    const lattice4 = await waitForExactTiling(page, {
      kind: "lattice",
      cellScale: 1.6,
    });
    if (!lattice4.ok) {
      return {
        ok: false,
        reason: `lattice preset merged or lost fields: ${exact(lattice4.document?.tiling)}`,
      };
    }

    if (!(await loadPreset(page, "tiledPentatope"))) {
      return {
        ok: false,
        reason: "4D finite preset never changed the document",
      };
    }
    const finite4 = await waitForExactTiling(page, { group: "a4" });
    if (!finite4.ok) {
      return {
        ok: false,
        reason: `finite preset merged or lost fields: ${exact(finite4.document?.tiling)}`,
      };
    }

    if (!(await loadPreset(page, "default"))) {
      return {
        ok: false,
        reason: "ordinary preset never changed the document",
      };
    }
    const cleared = await waitForDocument(
      page,
      (document) => document.tiling === undefined,
    );
    return {
      ok: cleared.ok,
      reason: cleared.ok
        ? "finite -> lattice -> finite replaced exactly; ordinary cleared"
        : `ordinary preset retained ${exact(cleared.document?.tiling)}`,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function runAuthoringLeg(browser, args) {
  const { context, page, pageErrors, consoleErrors } = await openApp(
    browser,
    args,
  );
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  try {
    await openSection(page, "tilingSection");

    const enabled = await pressAndWaitTiling(
      page,
      "#tilingEnabledCheckbox",
      "Space",
      { group: "a3" },
    );
    check(
      "keyboard toggle",
      enabled.ok,
      enabled.ok ? "Space authored A3" : "Space did not author A3",
    );
    if (!enabled.ok) return { ok: false, checks, pageErrors, consoleErrors };

    await page.locator("#tilingClip").scrollIntoViewIfNeeded();
    const targets = await readActivationTargets(page);
    for (const target of targets) {
      const ok =
        !target.missing &&
        !target.disabled &&
        target.width >= TARGET_PX &&
        target.height >= TARGET_PX &&
        target.hitPass &&
        target.unclipped;
      check(
        `${target.id} target`,
        ok,
        target.missing
          ? "missing"
          : `${target.width.toFixed(1)}x${target.height.toFixed(1)}px, ` +
              `hit=${target.hitPass}, unclipped=${target.unclipped}`,
      );
    }

    const grouped = await pressAndWaitTiling(
      page,
      "#tilingGroup",
      "ArrowDown",
      { group: "b3" },
    );
    check(
      "keyboard group",
      grouped.ok,
      grouped.ok ? "ArrowDown changed A3 to B3" : "group did not become B3",
    );

    const clipBefore = await page.locator("#tilingClip").inputValue();
    await page.locator("#tilingClip").focus();
    await page.locator("#tilingClip").press("ArrowDown");
    const clipped = await waitForDocument(
      page,
      (document) =>
        document.tiling?.group === "b3" && document.tiling.clip !== undefined,
    );
    const clipAfter = await page.locator("#tilingClip").inputValue();
    const groupOnly = { group: "b3" };
    const groupAndClip = clipped.document?.tiling;
    check(
      "keyboard clip",
      clipped.ok && clipAfter !== "" && clipAfter !== clipBefore,
      clipped.ok
        ? `ArrowDown selected ${clipAfter}; chamber remained B3`
        : "clip was not authored independently of B3",
    );

    if (clipped.ok) {
      await page.locator("#tilingClip").press("Control+z");
      const undoClip = await waitForExactTiling(page, groupOnly);
      check(
        "undo clip",
        undoClip.ok,
        undoClip.ok
          ? "restored exact group-only object"
          : "did not restore B3-only",
      );
      await page.keyboard.press("Control+z");
      const undoGroup = await waitForExactTiling(page, { group: "a3" });
      check(
        "undo group",
        undoGroup.ok,
        undoGroup.ok ? "restored exact A3 object" : "did not restore A3",
      );
      await page.keyboard.press("Control+Shift+z");
      const redoGroup = await waitForExactTiling(page, groupOnly);
      check(
        "redo group",
        redoGroup.ok,
        redoGroup.ok
          ? "restored exact B3-only object"
          : "did not restore B3-only",
      );
      await page.keyboard.press("Control+Shift+z");
      const redoClip = await waitForExactTiling(page, groupAndClip);
      check(
        "redo clip",
        redoClip.ok,
        redoClip.ok
          ? "restored exact B3-plus-clip object"
          : "did not restore exact B3-plus-clip object",
      );

      const shareLink = await copyShareLink(page);
      const validShareLink = shareLink.includes("#v1=");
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
      const reloaded = await waitForExactTiling(page, groupAndClip);
      check(
        "copied-link reload",
        validShareLink && reloaded.ok,
        validShareLink && reloaded.ok
          ? "app-copied link restored the exact B3-plus-clip object"
          : "app-copied link was invalid or changed/lost its tiling object",
      );

      await openSection(page, "tilingSection");
      const lattice = await pressAndWaitTiling(
        page,
        "#tilingKind",
        "ArrowDown",
        {
          kind: "lattice",
          cellScale: 1.5,
          clip: groupAndClip.clip,
        },
      );
      check(
        "finite-to-lattice replacement",
        lattice.ok,
        lattice.ok
          ? "kind replaced group with the default cell scale and kept only the shared clip"
          : `conversion produced ${exact(lattice.document?.tiling)}`,
      );

      await page.locator("#tilingCellScaleSlider").scrollIntoViewIfNeeded();
      const latticeTargets = await readActivationTargets(page, [
        "tilingEnabledCheckbox",
        "tilingKind",
        "tilingClip",
      ]);
      for (const target of latticeTargets) {
        const ok =
          !target.missing &&
          !target.disabled &&
          target.width >= TARGET_PX &&
          target.height >= TARGET_PX &&
          target.hitPass &&
          target.unclipped;
        check(
          `${target.id} lattice target`,
          ok,
          target.missing
            ? "missing"
            : `${target.width.toFixed(1)}x${target.height.toFixed(1)}px, ` +
                `hit=${target.hitPass}, unclipped=${target.unclipped}`,
        );
      }

      const scaled = await pressAndWaitTiling(
        page,
        "#tilingCellScaleSlider",
        "ArrowRight",
        {
          kind: "lattice",
          cellScale: 1.55,
          clip: groupAndClip.clip,
        },
      );
      const scaleLabel = await page
        .locator("#tilingCellScaleLabel")
        .textContent();
      check(
        "keyboard lattice scale",
        scaled.ok && scaleLabel?.trim() === "1.55×",
        scaled.ok
          ? `ArrowRight authored 1.55; label=${scaleLabel?.trim()}`
          : `scale edit produced ${exact(scaled.document?.tiling)}`,
      );

      await page.locator("#tilingCellScaleSliderNumber").evaluate((element) => {
        element.focus();
        element.select();
      });
      await page.keyboard.type("2.4");
      await page.keyboard.press("Enter");
      const exactScale = await waitForExactTiling(page, {
        kind: "lattice",
        cellScale: 2.4,
        clip: groupAndClip.clip,
      });
      const exactScaleUi = await page.evaluate(() => ({
        range: document.getElementById("tilingCellScaleSlider")?.value ?? "",
        number:
          document.getElementById("tilingCellScaleSliderNumber")?.value ?? "",
        label:
          document
            .getElementById("tilingCellScaleLabel")
            ?.textContent?.trim() ?? "",
      }));
      check(
        "exact lattice scale",
        exactScale.ok &&
          Number(exactScaleUi.range) === 2.4 &&
          Number(exactScaleUi.number) === 2.4 &&
          exactScaleUi.label === "2.40×",
        exactScale.ok
          ? `numeric companion authored exact 2.4; slider=${exactScaleUi.range}, label=${exactScaleUi.label}`
          : `numeric edit produced ${exact(exactScale.document?.tiling)}`,
      );

      // The clip-bearing B3 authoring scene above is intentionally a panel
      // stress case, not a render fixture. Copy the app's known lightweight
      // lattice showcase so this acceptance cell measures link persistence
      // and renderer entry rather than an unrelated expensive clip.
      const linkFixtureLoaded = await loadPreset(page, "mirroredLattice");
      const linkFixturePoints = await waitForModeNote(
        page,
        "modePointsBtn",
        /Active in Points — .* · complete/,
        args.settle,
      );
      const linkFixture = await waitForExactTiling(page, {
        kind: "lattice",
        cellScale: 1.6,
      });
      check(
        "lattice copied-link fixture",
        linkFixtureLoaded && linkFixturePoints.ok && linkFixture.ok,
        linkFixtureLoaded && linkFixturePoints.ok && linkFixture.ok
          ? "app preset installed the lightweight 1.6 lattice and parked in Points before copying"
          : `preset=${linkFixtureLoaded}, points=${linkFixturePoints.ok}, tiling=${exact(linkFixture.document?.tiling)}`,
      );

      const latticeShareLink = await copyShareLink(page);
      const validLatticeShareLink = latticeShareLink.includes("#v1=");
      await page.goto(latticeShareLink, {
        waitUntil: "load",
        timeout: 60_000,
      });
      await page.waitForFunction(
        () => {
          const count =
            document.getElementById("pointCount")?.textContent ?? "";
          return Number(count.replace(/[^\d]/g, "")) > 0;
        },
        undefined,
        { timeout: 60_000 },
      );
      const latticeReloaded = await waitForExactTiling(page, {
        kind: "lattice",
        cellScale: 1.6,
      });
      const latticeReloadedPoints = await waitForModeNote(
        page,
        "modePointsBtn",
        /Active in Points — .* · complete/,
        args.settle,
      );
      check(
        "lattice copied-link reload",
        validLatticeShareLink && latticeReloaded.ok && latticeReloadedPoints.ok,
        validLatticeShareLink && latticeReloaded.ok && latticeReloadedPoints.ok
          ? "app-copied link restored the exact lattice object and landed complete tiled Points"
          : `link=${validLatticeShareLink}, tiling=${latticeReloaded.ok}, points=${latticeReloadedPoints.note || "no status"}`,
      );

      // Copy Link intentionally emits a clean public URL and therefore drops
      // this harness's read-only query instrumentation. Keep the exact public
      // reload above as the persistence assertion, then reboot its unchanged
      // app-generated hash with the settle probe enabled for the render cell.
      const instrumentedLatticeLink = new URL(latticeShareLink);
      instrumentedLatticeLink.searchParams.set("surfacestate", "");
      instrumentedLatticeLink.searchParams.set("tilingcase", "copied-link");
      await page.goto(instrumentedLatticeLink.toString(), {
        waitUntil: "load",
        timeout: 60_000,
      });
      await page.waitForFunction(
        () => {
          const count =
            document.getElementById("pointCount")?.textContent ?? "";
          return (
            typeof window.__surfaceState === "function" &&
            Number(count.replace(/[^\d]/g, "")) > 0
          );
        },
        undefined,
        { timeout: 60_000 },
      );
      const instrumentedLatticeReload = await waitForExactTiling(page, {
        kind: "lattice",
        cellScale: 1.6,
      });

      const surfaceButton = await page
        .locator("#modeSurfaceBtn")
        .evaluate((element) => ({
          disabled: element.disabled,
          title: element.title,
        }));
      await armSurfaceProgressProbe(page);
      if (!surfaceButton.disabled) {
        await page.locator("#modeSurfaceBtn").click();
      }
      const copiedLinkTarget = await waitForSurfaceTarget(page, args);
      const copiedLinkState = copiedLinkTarget.state?.probe ?? null;
      const copiedLinkDocument = await readDocument(page);
      const copiedLinkError = await visibleErrorText(page);
      const expectedEngine = args.mode.startsWith("x11:") ? "webgl" : null;
      let copiedLinkCapture = null;
      if (copiedLinkState?.firstFrame) {
        copiedLinkCapture = await captureCanvas(
          page,
          args,
          "lattice-copied-link",
        );
      }
      const copiedLinkRenderPass =
        !surfaceButton.disabled &&
        instrumentedLatticeReload.ok &&
        copiedLinkTarget.ok &&
        copiedLinkState?.mode === "surface" &&
        copiedLinkState.settled === true &&
        (expectedEngine === null ||
          copiedLinkState.engine === expectedEngine) &&
        exact(copiedLinkDocument.tiling) ===
          exact({
            kind: "lattice",
            cellScale: 1.6,
          }) &&
        copiedLinkCapture !== null &&
        copiedLinkCapture.metrics.coverage >= args.draw &&
        copiedLinkError.length === 0;
      check(
        "lattice copied-link render",
        copiedLinkRenderPass,
        copiedLinkRenderPass
          ? `app-copied link re-entered Surface on ${copiedLinkState.engine}, exposed progress, settled, and drew ${(copiedLinkCapture.metrics.coverage * 100).toFixed(2)}%`
          : `disabled=${surfaceButton.disabled} title=${surfaceButton.title || "none"}; mode=${copiedLinkState?.mode ?? "none"}, engine=${copiedLinkState?.engine ?? "none"}, progress=${copiedLinkTarget.progressSeen}, settled=${Boolean(copiedLinkState?.settled)}, drawn=${copiedLinkCapture === null ? "none" : `${(copiedLinkCapture.metrics.coverage * 100).toFixed(2)}%`}, error=${copiedLinkError || "none"}`,
      );
    }

    await openSection(page, "tilingSection");
    const modeChecks = [
      ["modePointsBtn", /Active in Points — .* · complete/],
      // The Solid disclosures are dimension-explicit since the 4D Solid lift
      // ("Active in 3D Solid" / "Active in 4D Solid"); match both.
      [
        "modeSolidBtn",
        /(Active in 3D Solid|Active in 4D Solid|Unavailable in Solid)/,
      ],
    ];
    for (const [button, expression] of modeChecks) {
      const mode = await waitForModeNote(
        page,
        button,
        expression,
        button === "modePointsBtn" ? args.settle : 10_000,
      );
      check(
        `${button} disclosure`,
        mode.ok,
        mode.note || "adjacent tiling note stayed empty",
      );
      if (button !== "modePointsBtn") {
        await waitForModeNote(
          page,
          "modePointsBtn",
          /Active in Points — .* · complete/,
          args.settle,
        );
      }
    }

    if (clipped.ok) {
      await openSection(page, "tilingSection");
      const finiteAgain = await pressAndWaitTiling(
        page,
        "#tilingKind",
        "ArrowUp",
        { group: "a3" },
      );
      check(
        "lattice-to-finite replacement",
        finiteAgain.ok,
        finiteAgain.ok
          ? "kind cleared the lattice discriminator/scale without leaking stale clip state"
          : `conversion produced ${exact(finiteAgain.document?.tiling)}`,
      );
    }

    await openSection(page, "balloonSection");
    await page.locator("#balloonEchoCheckbox").focus();
    await page.locator("#balloonEchoCheckbox").press("Space");
    const balloonAuthored = await waitForDocument(
      page,
      (document) => document.balloonEcho === true,
    );
    await openSection(page, "tilingSection");
    const balloon = await readDormantState(page, "Unavailable with Balloon");
    check(
      "Balloon composes with editable finite tiling",
      balloonAuthored.ok &&
        balloon.checkboxEnabled &&
        balloon.checkboxChecked &&
        !balloon.groupDisabled &&
        !balloon.clipDisabled &&
        !balloon.reasonPass,
      balloon.note,
    );
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const balloonClear = await waitForDocument(
      page,
      (document) =>
        document.tiling === undefined && document.balloonEcho === true,
    );
    check(
      "Balloon clear recovery",
      balloonClear.ok,
      balloonClear.ok
        ? "enabled checkbox cleared tiling without clearing Balloon"
        : "checkbox did not clear finite tiling",
    );

    await openSection(page, "balloonSection");
    await page.locator("#balloonEchoCheckbox").focus();
    await page.locator("#balloonEchoCheckbox").press("Space");
    await waitForDocument(page, (document) => document.balloonEcho !== true);
    await openSection(page, "tilingSection");
    const reenabled = await pressAndWaitTiling(
      page,
      "#tilingEnabledCheckbox",
      "Space",
      { group: "a3" },
    );
    check(
      "re-enable for Symmetry",
      reenabled.ok,
      reenabled.ok
        ? "restored a finite block"
        : "could not restore finite tiling",
    );
    await openSection(page, "symmetrySection");
    await page.locator("#symmetryOrderSlider").focus();
    await page.locator("#symmetryOrderSlider").press("ArrowRight");
    const symmetryAuthored = await waitForDocument(
      page,
      (document) => document.symmetry?.order === 2,
    );
    await openSection(page, "tilingSection");
    const symmetry = await readDormantState(page, "Unavailable with Symmetry");
    check(
      "Symmetry composes with editable tiling",
      symmetryAuthored.ok &&
        symmetry.checkboxEnabled &&
        symmetry.checkboxChecked &&
        !symmetry.groupDisabled &&
        !symmetry.clipDisabled &&
        !symmetry.reasonPass,
      symmetry.note,
    );
    await page.locator("#tilingEnabledCheckbox").focus();
    await page.locator("#tilingEnabledCheckbox").press("Space");
    const symmetryClear = await waitForDocument(
      page,
      (document) =>
        document.tiling === undefined && document.symmetry?.order === 2,
    );
    check(
      "Clearing tiling retains Symmetry",
      symmetryClear.ok,
      symmetryClear.ok
        ? "enabled checkbox cleared tiling without clearing Symmetry"
        : "checkbox did not clear the dormant tiling block",
    );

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
    return {
      ok: checks.every((entry) => entry.ok),
      checks,
      pageErrors,
      consoleErrors,
    };
  } finally {
    await context.close().catch(() => {});
  }
}

export async function runMalformedDecodeLeg(browser, args) {
  const { context, page, pageErrors, consoleErrors } = await openApp(
    browser,
    args,
  );
  const checks = [];
  try {
    const baselineLink = await copyShareLink(page);
    const baseline = decodeHash(new URL(baselineLink).hash);
    const malformed = [
      {
        name: "lattice string scale",
        value: { kind: "lattice", cellScale: "2" },
      },
      {
        name: "lattice cross-arm group",
        value: { kind: "lattice", cellScale: 2, group: "a3" },
      },
      { name: "unknown finite group", value: { group: "z9" } },
    ];
    for (const [index, candidate] of malformed.entries()) {
      const document = {
        ...baseline,
        pointSize: 1.23,
        tiling: candidate.value,
      };
      await page.goto(
        `${args.url}/?surfacestate&malformed=${index}${encodeHash(document)}`,
        {
          waitUntil: "load",
          timeout: 60_000,
        },
      );
      await page.waitForFunction(
        () => {
          const count =
            document.getElementById("pointCount")?.textContent ?? "";
          return Number(count.replace(/[^\d]/g, "")) > 0;
        },
        undefined,
        { timeout: 60_000 },
      );
      await openSection(page, "tilingSection");
      const panel = await page.evaluate(() => {
        const checkbox = document.getElementById("tilingEnabledCheckbox");
        const controls = document.getElementById("tilingControls");
        return {
          checked:
            checkbox instanceof HTMLInputElement && checkbox.checked === true,
          controlsHidden: controls?.classList.contains("hidden") === true,
        };
      });
      const shareLink = await copyShareLink(page);
      const shared = decodeHash(new URL(shareLink).hash);
      const ok =
        panel.checked === false &&
        panel.controlsHidden &&
        shared.tiling === undefined &&
        shared.pointSize === 1.23 &&
        exact(shared.transforms) === exact(baseline.transforms);
      checks.push({
        name: candidate.name,
        ok,
        detail: ok
          ? "tiling decoded quietly to absent while the distinctive valid scene survived canonically"
          : `panel=${exact(panel)}, tiling=${exact(shared.tiling)}, pointSize=${exact(shared.pointSize)}, transformsPreserved=${exact(shared.transforms) === exact(baseline.transforms)}`,
      });
    }
    checks.push({
      name: "malformed page errors",
      ok: pageErrors.length === 0,
      detail: pageErrors.length ? pageErrors.join(" | ") : "none",
    });
    checks.push({
      name: "malformed console errors",
      ok: consoleErrors.length === 0,
      detail: consoleErrors.length ? consoleErrors.join(" | ") : "none",
    });
    return { ok: checks.every((entry) => entry.ok), checks };
  } finally {
    await context.close().catch(() => {});
  }
}
