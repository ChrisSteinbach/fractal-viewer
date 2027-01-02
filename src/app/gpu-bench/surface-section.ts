/**
 * Surface's whole section, leg after leg, and its verdict. What each leg pins, its
 * fixtures and its known false failure: docs/gpu-bench-surface.md.
 */
import { type SurfaceSectionConfig, surfaceWgFor } from "./surface-config";
import {
  type SurfaceSectionDom,
  drawSurfaceComputeFrame,
  surfaceLabeledCanvas,
} from "./surface-canvases";
import { type ActivityBadge, describeError } from "./page";
import {
  type SurfaceDeResults,
  type SurfaceKernelConfig,
  type SurfaceVariant,
  surfaceTransportAgreementNote,
  type SurfaceGlassDepthPoint,
} from "./surface-rows";
import type {
  SurfaceAgreementFailures,
  SurfaceBenchReporter,
  SurfaceBenchmarkContext,
} from "./surface-bench-context";
import { prepareIfsFixtures } from "./surface-bench-ifs";
import {
  prepareScheduledFixture,
  prepareChaosFixture,
  prepareRootHiddenFixtures,
  runAffineAgreement,
} from "./surface-bench-affine";
import {
  prepareEscapeFixtures,
  runEscapeAgreement,
} from "./surface-bench-escape";
import {
  prepareEscape4Fixtures,
  runEscape4Agreement,
} from "./surface-bench-escape4";
import { prepareBulbFixtures, runBulbAgreement } from "./surface-bench-bulb";
import {
  prepareMengerFixtures,
  runMengerAgreement,
} from "./surface-bench-menger";
import {
  prepareMenger4Fixtures,
  runMenger4Agreement,
} from "./surface-bench-menger4";
import {
  prepareSphairaFixtures,
  runSphairaAgreement,
} from "./surface-bench-sphaira";
import {
  prepareSphaira4Fixtures,
  runSphaira4Agreement,
} from "./surface-bench-sphaira4";
import {
  prepareAffine4Fixtures,
  runAffine4Agreement,
} from "./surface-bench-affine4";
import { prepareFold4Fixtures, runFold4Agreement } from "./surface-bench-fold4";
import {
  prepareLens4Fixtures,
  runFoldLensAgreement,
  runLens4Agreement,
} from "./surface-bench-lens";
import {
  type SurfaceMarchSystem,
  SURFACE_AFFINE_LADDER_WIDTH,
  acquireSurfaceDevice,
  surfaceBindGroupLayout,
  destroySurfaceEvalBuffers,
  destroySurfaceForwardEvalBuffers,
  destroySurface4EvalBuffers,
} from "./surface-device";
import { prepareTilingFixtures } from "./surface-bench-tiling";
import { surfaceGpuWorkgroupBytes } from "../../distance/surface-de-gpu-options";
import {
  type SurfaceCanary,
  createSurfaceCanary,
  surfaceEvalTol,
  SurfaceDeviceUnreliableError,
} from "./surface-compare";
import {
  type SiTimingSubject,
  runSphereInversionBench,
} from "./sphere-inversion-legs";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { packSurfaceGpuMaps } from "../../distance/surface-de-gpu-maps";
import {
  packEscape4GpuParams,
  packEscape4GpuMaps,
} from "../../distance/surface-de-gpu-pack4";
import { runSurfaceTransportAgreementLegs } from "./surface-transport-legs";
import { setSurfaceComputeSchedulePins } from "../../surface/surface-compute-pins";
import {
  runSurfaceTransportEnvelopeLeg,
  type SurfaceTransportEnvelopeInputs,
  surfaceTransportEnvelopeRowFailures,
  GLASS_ENVELOPE_PREVIEW_LINE_MS,
  surfaceTransportEnvelopeNote,
} from "./surface-transport-envelope";
import { runSurfaceEmitterOnlyAgreement } from "./condensation-emitter-only";
import { runSurfaceTilingAbiLeg } from "./surface-tiling-legs";
import {
  type SurfaceLatticeFrameSystem,
  runSurfaceLatticeFrameLeg,
  SURFACE_FRAME_BUDGET_SW_MS,
  SURFACE_FRAME_BUDGET_MS,
  SURFACE_SANITY_HIT_RATE_TOL,
} from "./surface-frame-legs";
import type { ResolvedLatticeTiling } from "../../shape/tiling";
import { runFoldAgreement } from "./surface-bench-fold";
import { runBalloonAgreement } from "./surface-bench-balloon";
import { runSlabCoverAgreement } from "./surface-bench-slab";
import { runShapeTrapAgreement } from "./surface-bench-shape-trap";
import { runSurfaceAff4SweepLeg } from "./surface-sweep-legs";
import { runSurfaceShadeAbLeg } from "./surface-shade-legs";
import { runMarchChecks, runMarchTiming } from "./surface-bench-march";
import { runFrameChecks } from "./surface-bench-frames";
import { runSurfaceBlockAgreement } from "./surface-block-legs";

/**
 * The section driver: CPU oracles first (no GPU needed), then one device
 * for every GPU leg — the agreement protocol (always), the cross-checks,
 * and the march timing protocol (mandelboxKifs only; auto-skipped on
 * software adapters unless forced). Never throws: unavailable WebGPU is a
 * "skipped" verdict, anything after device acquisition that breaks is a
 * "fail" with the error in `reason`/`notes` — except a device-sanity
 * canary trip, which is the "device-unreliable" verdict: the
 * shared device stopped reproducing its own baseline mid-run, so numeric
 * rows are not evidence either way and the only honest instruction is
 * "rerun on a quiet machine" (see {@link createSurfaceCanary}).
 */
export async function runSurfaceDeSection(
  config: SurfaceSectionConfig,
  dom: SurfaceSectionDom,
  activity: ActivityBadge,
  onUpdate: (results: SurfaceDeResults) => void,
  makeEnvelopeInputs: () => SurfaceTransportEnvelopeInputs,
): Promise<SurfaceDeResults> {
  const results: SurfaceDeResults = {
    verdict: "skipped",
    adapter: null,
    limits: {},
    agreement: [],
    crossChecks: [],
    timing: [],
    notes: [],
  };
  const render = (): void => {
    dom.pre.textContent = JSON.stringify(results, null, 2);
    onUpdate(results);
  };
  const status = (text: string): void => {
    dom.status.textContent = text;
  };

  const failures: SurfaceAgreementFailures = {
    compileFailed: false,
    escapeGateFail: false,
    bulbGateFail: false,
    escape4GateFail: false,
    affine4GateFail: false,
    fold4GateFail: false,
    fold4SlabExtFailed: false,
    lens4GateFail: false,
    lens4PackGuardFailed: false,
    cover4GateFail: false,
    cover4IdentityFailed: false,
    mengerGateFail: false,
    menger4GateFail: false,
    sphairaGateFail: false,
    sphaira4GateFail: false,
  };

  const reporter: SurfaceBenchReporter = { activity, results, render, status };

  const { systems, meshCondensationSystem } = await prepareIfsFixtures(
    reporter,
    config,
  );

  const {
    scheduledTransforms,
    scheduledHybrid,
    scheduledQueries,
    scheduledSystem,
  } = await prepareScheduledFixture(reporter);

  const { chaosTransforms, chaosQueries, chaosSystem } =
    await prepareChaosFixture(reporter);

  const rootHiddenSystems = await prepareRootHiddenFixtures(reporter);

  const escapeSystems = await prepareEscapeFixtures(reporter);

  const escape4Systems = await prepareEscape4Fixtures(reporter);

  const bulbSystems = await prepareBulbFixtures(reporter);

  const mengerSystems = await prepareMengerFixtures(reporter, failures);

  const menger4Systems = await prepareMenger4Fixtures(reporter, failures);

  const sphairaSystems = await prepareSphairaFixtures(reporter, failures);

  const sphaira4Systems = await prepareSphaira4Fixtures(reporter, failures);

  const { affine4Systems, scheduledSystem4, chaosSystem4, rootHiddenSystems4 } =
    await prepareAffine4Fixtures(reporter, {
      scheduledTransforms,
      scheduledHybrid,
      scheduledQueries,
      chaosTransforms,
      chaosQueries,
    });

  const fold4Systems = await prepareFold4Fixtures(reporter);

  const { lens4AffineSystems, lens4FoldSystems } =
    await prepareLens4Fixtures(reporter);

  // Lens systems are their own leg: `lens` is a per-SYSTEM kernel option
  // (the wrapper is generated source), while the fold/affine legs share
  // one pipeline per CONFIG — a lens system run through those pipelines
  // would march the bare base attractor and disagree with its own oracle.
  const foldSystems = systems.filter(
    (s) =>
      s.core === "fold" &&
      s.de.foldFinal === null &&
      s.de.condensation === undefined,
  );
  const affineSystems = systems.filter(
    (s) =>
      s.core === "affine" &&
      s.de.foldFinal === null &&
      s.de.condensation === undefined,
  );
  const lensSystems = systems.filter(
    (s) => s.de.foldFinal !== null && s.de.condensation === undefined,
  );
  const swirlSystems: SurfaceMarchSystem[] = [
    ...lensSystems,
    ...lens4AffineSystems,
    ...lens4FoldSystems,
  ].filter((sys) => sys.de.foldFinal?.swirlRadius !== undefined);
  if (swirlSystems.length !== 4) {
    throw new Error(
      "required swirl fixture matrix must contain all four base cores",
    );
  }
  const condensationSystems = systems.filter(
    (s) => s.de.condensation !== undefined,
  );
  if (systems.length === 0) {
    results.reason = "no eligible systems (see notes)";
    status(`skipped — ${results.reason}`);
    activity.setState("idle", "Done");
    render();
    return results;
  }

  const {
    tilingFold,
    tilingEscape,
    tilingAffine4,
    tilingEscape4,
    tilingAbiSpecs,
    latticeFold,
    latticeEscape,
    latticeAffine4,
    latticeEscape4,
    latticeAbiSpecs,
    finiteBalloonSpecs,
    finiteBalloonFrames,
    symmetryTiling,
  } = prepareTilingFixtures({
    foldSystems,
    escapeSystems,
    affine4Systems,
    escape4Systems,
    fold4Systems,
    bulbSystems,
    affineSystems,
    swirlSystems,
  });

  // ----- Config matrices -----
  const evalConfigs: SurfaceKernelConfig[] = [];
  for (const variant of config.variants) {
    for (const width of config.agreementWidths) {
      evalConfigs.push({
        core: "fold",
        variant,
        width,
        stage2: true,
        wg: surfaceWgFor(config, variant),
      });
    }
  }
  // The stage2=false control: shared width 12 by the brief; when the width
  // list is overridden the FIRST agreement width stands in so the on-vs-off
  // comparison always has its stage2=true twin.
  const stage2OffVariant: SurfaceVariant = config.variants.includes("shared")
    ? "shared"
    : config.variants[0];
  const stage2OffWidth = config.agreementWidths[0];
  evalConfigs.push({
    core: "fold",
    variant: stage2OffVariant,
    width: stage2OffWidth,
    stage2: false,
    wg: surfaceWgFor(config, stage2OffVariant),
  });
  // The affine core's single agreement config (M0): its ladder is
  // FIXED width 4 and the generator ignores `sharedFrontier`/`bnbStage2`
  // there, so a variant/width sweep would compile the identical source
  // four times over. One config, and every row it produces gates.
  const affineEvalConfig: SurfaceKernelConfig = {
    core: "affine",
    variant: "private",
    width: SURFACE_AFFINE_LADDER_WIDTH,
    stage2: false,
    wg: surfaceWgFor(config, "private"),
  };

  const timingConfigs: SurfaceKernelConfig[] = [];
  if (config.timing) {
    for (const variant of config.variants) {
      for (const width of config.timingWidths) {
        timingConfigs.push({
          core: "fold",
          variant,
          width,
          stage2: true,
          wg: surfaceWgFor(config, variant),
        });
      }
    }
    const timingS2OffWidth = config.timingWidths.includes(12)
      ? 12
      : config.timingWidths[0];
    for (const variant of config.variants) {
      timingConfigs.push({
        core: "fold",
        variant,
        width: timingS2OffWidth,
        stage2: false,
        wg: surfaceWgFor(config, variant),
      });
    }
  }

  // ----- Device -----
  let neededWorkgroupBytes = 0;
  for (const cfg of [...evalConfigs, ...timingConfigs]) {
    if (cfg.variant === "shared") {
      neededWorkgroupBytes = Math.max(
        neededWorkgroupBytes,
        surfaceGpuWorkgroupBytes({
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: true,
        }),
      );
    }
  }
  status("acquiring WebGPU device…");
  const acquired = await acquireSurfaceDevice(neededWorkgroupBytes);
  if ("skipped" in acquired) {
    results.reason = acquired.skipped;
    status(`skipped — ${acquired.skipped}`);
    activity.setState("idle", "Done");
    render();
    return results;
  }
  const { device } = acquired;
  results.adapter = acquired.adapterInfo;
  results.limits = acquired.limits;
  let emitterOnlyFailed = false;
  let tilingAbiFailed = false;
  let latticeTilingAbiFailed = false;
  // The optical-transport agreement legs' gate — set when any core's
  // boundary/trace comparison throws (the leg fails closed; its throw
  // message carries the core, probe index and both sides' values).
  let transportGateFail = false;
  // The sphere-inversion legs' gate (sphere-inversion-legs.ts): any eval,
  // march, frame or compile failure there.
  let sphereInversionFailed = false;

  const configLabel = (cfg: SurfaceKernelConfig): string =>
    cfg.core === "affine"
      ? `affine-ladder w${cfg.width} wg${cfg.wg}`
      : cfg.core === "affine4"
        ? `affine4-ladder w${cfg.width} wg${cfg.wg}`
        : cfg.core === "escape"
          ? `escape-forward wg${cfg.wg}`
          : cfg.core === "escape4"
            ? `escape4-forward wg${cfg.wg}`
            : cfg.core === "bulb"
              ? `bulb-forward wg${cfg.wg}`
              : `${cfg.variant} w${cfg.width} s2=${cfg.stage2 ? "on" : "off"} wg${cfg.wg}`;
  const workgroupBytesFor = (cfg: SurfaceKernelConfig): number =>
    cfg.variant === "shared"
      ? surfaceGpuWorkgroupBytes({
          core: cfg.core,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: true,
        })
      : 0;

  // The device-sanity canary, destroyed in the finally — declared
  // out here so the finally can reach it.
  let canary: SurfaceCanary | undefined;
  try {
    const bindGroupLayout = surfaceBindGroupLayout(device);
    const pipelineLayout = device.createPipelineLayout({
      label: "surface-de pipeline layout",
      bindGroupLayouts: [bindGroupLayout],
    });

    // ----- Device-sanity canary — armed before any leg -----
    // Its t0 baseline brackets every dispatch below; each leg banner
    // re-checks it, so a mid-run device upset (the contended-SwiftShader
    // class) becomes a "device-unreliable" verdict at the boundary where
    // it is first visible instead of plausible numeric fails downstream.
    // See createSurfaceCanary's doc.
    status("arming device-sanity canary…");
    const canaryCreated = await createSurfaceCanary(
      device,
      pipelineLayout,
      bindGroupLayout,
      config.canaryTrip,
      (note) => {
        results.notes.push(note);
        render();
      },
    );
    if ("disabled" in canaryCreated) {
      results.notes.push(
        `device-sanity canary disabled — ${canaryCreated.disabled} ` +
          `(tripwire off this run; a mid-run device upset would land as numeric fails)`,
      );
      render();
    } else {
      canary = canaryCreated;
      results.deviceSanity = canaryCreated.sanity;
    }
    const canaryCheck = async (boundary: string): Promise<void> => {
      await canary?.check(boundary);
    };

    const benchContext: SurfaceBenchmarkContext = {
      acquired,
      dom,
      config,
      activity,
      results,
      render,
      status,
      device,
      bindGroupLayout,
      pipelineLayout,
      configLabel,
      workgroupBytesFor,
      canaryCheck,
      failures,
    };

    // ----- The sphere-inversion cores (sphereInv / sphereInv4) -----
    // Pinned against the f64 seed-orbit estimator on their own fixtures
    // (sphere-inversion.ts's module doc). The timing subjects run the
    // existing fold (mandelboxKifs, production width) and escape4 kernels on
    // the SAME eval harness, so the µs/query rows compare like with like.
    const runSphereInversionLegs = async (): Promise<void> => {
      try {
        activity.setState("gpu", "Surface sphere-inversion legs");
        const timingSubjects: SiTimingSubject[] = [];
        const kifs = systems.find(
          (s) => s.name === "mandelboxKifs" && s.core === "fold",
        );
        if (kifs) {
          timingSubjects.push({
            name: "mandelboxKifs",
            core: `fold w${SURFACE_FOLD_BEAM_WIDTH}`,
            code: surfaceDeKernelWgsl({
              mode: "eval",
              core: "fold",
              width: SURFACE_FOLD_BEAM_WIDTH,
              workgroupSize: 16,
              sharedFrontier: false,
              bnbStage2: false,
            }),
            packParams: (itemCount) =>
              packSurfaceGpuParams(kifs.de, {
                itemCount,
                cutoff: 0,
                footprint: 0,
              }),
            maps: new Float32Array(packSurfaceGpuMaps(kifs.de)),
            queries: kifs.queries,
          });
        }
        const esc4 = escape4Systems[0];
        if (esc4) {
          timingSubjects.push({
            name: esc4.name,
            core: "escape4",
            code: surfaceDeKernelWgsl({
              mode: "eval",
              core: "escape4",
              width: SURFACE_FOLD_BEAM_WIDTH,
              workgroupSize: 16,
              sharedFrontier: false,
              bnbStage2: false,
            }),
            packParams: (itemCount) =>
              packEscape4GpuParams(esc4.de, esc4.view4, {
                itemCount,
                cutoff: 0,
              }),
            maps: new Float32Array(packEscape4GpuMaps(esc4.de)),
            queries: esc4.queries,
          });
        }
        const si = await runSphereInversionBench({
          device,
          software: acquired.software,
          tol: surfaceEvalTol,
          status,
          update: (partial) => {
            results.sphereInversion = partial;
            render();
          },
          onFrame: (label, caption, pixels, width, height) => {
            drawSurfaceComputeFrame(
              surfaceLabeledCanvas(dom, label, caption, width, height),
              pixels,
              width,
              height,
            );
          },
          timingSubjects,
        });
        results.sphereInversion = si;
        for (const note of si.notes) results.notes.push(note);
        if (si.failed) sphereInversionFailed = true;
      } catch (e) {
        sphereInversionFailed = true;
        results.notes.push(`sphere-inversion legs: ${describeError(e)}`);
      }
      render();
    };

    if (config.transportOnly) {
      const only = config.transportOnly;
      let transportFailed = false;
      try {
        const { rows, notes: transportNotes } =
          await runSurfaceTransportAgreementLegs(
            device,
            status,
            activity,
            (text) => results.notes.push(text),
          );
        results.transportAgreement = rows;
        for (const n of transportNotes) results.notes.push(n);
        for (const row of rows)
          results.notes.push(surfaceTransportAgreementNote(row));
        if (rows.length === 0) transportFailed = true;
      } catch (e) {
        transportFailed = true;
        results.notes.push(`transport agreement: ${describeError(e)}`);
      }
      await canaryCheck(`the ${only} transport legs`);
      results.verdict = transportFailed ? "fail" : "skipped";
      results.reason = transportFailed
        ? `${only} transport agreement failure — see transportAgreement and notes`
        : `surfaceTransportOnly=${only}: only that backend's transport legs ran (and passed); every other leg was skipped, so this certifies nothing about the section`;
      render();
      status(results.verdict + ` — ${results.reason}`);
      return results;
    }

    if (config.sphereInversionOnly) {
      await runSphereInversionLegs();
      await canaryCheck("the sphere-inversion legs");
      // The glass backend's transport agreement legs ride this path too, so
      // iterating on the family's optics does not need the whole section.
      try {
        const { rows, notes: transportNotes } =
          await runSurfaceTransportAgreementLegs(
            device,
            status,
            activity,
            (text) => results.notes.push(text),
          );
        results.transportAgreement = rows;
        for (const n of transportNotes) results.notes.push(n);
        for (const row of rows)
          results.notes.push(surfaceTransportAgreementNote(row));
        if (rows.length === 0) sphereInversionFailed = true;
      } catch (e) {
        sphereInversionFailed = true;
        results.notes.push(`transport agreement: ${describeError(e)}`);
      }
      render();
      await canaryCheck("the sphere-inversion transport legs");
      if (config.siGlassEnvelope) {
        if (acquired.software) {
          results.notes.push(
            "glass envelope: skipped on a software adapter — the lines are real-driver measurements",
          );
        } else {
          const depthCurve: SurfaceGlassDepthPoint[] = [];
          const envelope: NonNullable<SurfaceDeResults["glassEnvelope"]> = {
            rows: [],
            lines: [],
            depthCurve,
          };
          results.glassEnvelope = envelope;
          setSurfaceComputeSchedulePins({
            siExactNormal: config.siExactNormal,
            siJointOff: config.siJointOff,
            siShapeOff: config.siShapeOff,
            siSpecOff: config.siSpecOff,
            siTransportLogOff: config.siLogOff,
          });
          if (config.siExactNormal)
            results.notes.push(
              "glass envelope: EXACT MÖBIUS NORMAL arm (the look A/B, not the shipped normal)",
            );
          if (config.siJointOff)
            results.notes.push(
              "glass envelope: JOINT POOL OFF (one pool per supersample, the schedule A/B)",
            );
          if (config.siSpecOff)
            results.notes.push(
              "glass envelope: SPECULATION OFF (no speculative replay passes, the schedule A/B)",
            );
          if (config.siShapeOff)
            results.notes.push(
              "glass envelope: SHAPE OFF (estimator arrays at the registry maxima, the codegen A/B)",
            );
          if (config.siLogOff)
            results.notes.push(
              "glass envelope: REPLAY LOG OFF (pass k+1 re-marches pass k's queries; the schedule A/B)",
            );
          try {
            envelope.rows = await runSurfaceTransportEnvelopeLeg(
              makeEnvelopeInputs(),
              dom,
              status,
              activity,
              depthCurve,
            );
            for (const row of envelope.rows) {
              // Both Pearls previews have a one-second target.
              const misses = surfaceTransportEnvelopeRowFailures(row).filter(
                (miss) => !miss.startsWith("preview wall"),
              );
              if (
                row.preview.truncated ||
                row.preview.wallMs > GLASS_ENVELOPE_PREVIEW_LINE_MS
              )
                misses.unshift(
                  `preview wall ${row.preview.wallMs.toFixed(0)}ms > ${String(GLASS_ENVELOPE_PREVIEW_LINE_MS)}ms line` +
                    (row.preview.truncated ? " (truncated)" : ""),
                );
              envelope.lines.push({
                core: row.core,
                system: row.system,
                misses,
              });
              results.notes.push(surfaceTransportEnvelopeNote(row));
              results.notes.push(
                `glass envelope ${row.core} × ${row.system}: ${misses.length === 0 ? "every line PASS" : `MISS — ${misses.join("; ")}`}`,
              );
            }
            for (const p of depthCurve)
              results.notes.push(
                `glass depth curve ${p.core} D${String(p.depth)}: ${p.wallMs.toFixed(0)}ms at ${String(p.width)}x${String(p.height)}, hits ${String(p.hit)}, resolved ${String(p.resolved)} unresolved ${String(p.unresolved)} invalid ${String(p.invalid)}, worst submission ${p.maxBatchMs.toFixed(1)}ms`,
              );
          } catch (e) {
            // A thrown leg is not a measured MISS: it is a failure.
            sphereInversionFailed = true;
            results.notes.push(`glass envelope: ${describeError(e)}`);
          }
          setSurfaceComputeSchedulePins({});
          render();
          await canaryCheck("the glass envelope leg");
        }
      }
      results.verdict = sphereInversionFailed ? "fail" : "skipped";
      results.reason = sphereInversionFailed
        ? "sphere-inversion compile/eval/march/frame failure — see sphereInversion and notes"
        : "surfaceSphereInversionOnly: only the sphere-inversion legs ran (and passed); every other leg was skipped, so this certifies nothing about the section";
      render();
      status(results.verdict + ` — ${results.reason}`);
      return results;
    }

    // Zero recursive maps must still evaluate C0, preserve its winning
    // material, and shade through the production entry in both dimensions.
    try {
      activity.setState(
        "gpu",
        "Surface emitter-only eval/hit-info/shade agreement",
      );
      const rows = await runSurfaceEmitterOnlyAgreement(
        device,
        surfaceEvalTol,
        status,
      );
      for (const row of rows) {
        results.notes.push(
          `${row.name}: ${row.queries} eval/hit-info/shade queries, ` +
            `max eval error ${row.evalMaxError.toExponential(3)}, ` +
            `hit-info mismatches ${row.hitInfoMismatches}, shade byte error ${row.shadeMaxByteError}, palette byte error ${row.paletteMaxByteError}`,
        );
      }
    } catch (e) {
      emitterOnlyFailed = true;
      results.notes.push(
        `emitter-only eval/hit-info/shade: ${describeError(e)}`,
      );
    }
    render();
    await canaryCheck("the emitter-only eval/hit-info/shade agreement leg");

    // ----- Finite tiling: all-seven compile/bind/numeric ABI gate -----
    // This runs before the broad agreement matrices so a too-short uniform
    // tail or a bad public wrapper reports as its own failure rather than a
    // generic later device error. Three queries per core keep it cheap.
    try {
      const tilingWg = surfaceWgFor(config, "private");
      activity.setState("gpu", "Surface finite-tiling ABI agreement");
      await runSurfaceTilingAbiLeg(device, tilingAbiSpecs, tilingWg, status);
      results.notes.push(
        `finite tiling + Balloon: ${finiteBalloonSpecs.length}/12 scalar/paired-stride rows, all four descent cores plus posted swirl, 8 queries each with both missing-feature controls beyond 8 eval tolerances`,
        "finite tiling ABI: 7/7 cores compiled, bound exact-size params, " +
          "dispatched, and agreed with tiling-de.ts at 3/3 queries",
        `finite tiling + symmetry: ${symmetryTiling.finite.length}/6 families agreed at 6/6 queries; ` +
          `minimum symmetry control margin ${Math.min(...symmetryTiling.finite.map((s) => s.minimumSymmetryDeltaTolerances)).toFixed(2)} eval tolerances`,
      );
    } catch (e) {
      tilingAbiFailed = true;
      results.notes.push(`finite tiling ABI: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the finite-tiling ABI agreement leg");

    // ----- Mirrored lattice: all-seven eval compile/bind/numeric gate -----
    // This is intentionally eval-only. It pins the fold/ball/clip composition,
    // exact code+h tail, and x/z/w seam arithmetic without implying that the
    // routed march/unproject/shade carriers have landed.
    try {
      const tilingWg = surfaceWgFor(config, "private");
      activity.setState("gpu", "Surface lattice-tiling ABI agreement");
      await runSurfaceTilingAbiLeg(device, latticeAbiSpecs, tilingWg, status);
      results.notes.push(
        "lattice tiling ABI: 7/7 cores compiled, bound exact-size code+h " +
          "params, dispatched, and agreed with tiling-de.ts at 3/3 seam queries",
        `lattice tiling + symmetry: ${symmetryTiling.lattice.length}/6 families agreed at 6/6 queries; ` +
          `minimum symmetry control margin ${Math.min(...symmetryTiling.lattice.map((s) => s.minimumSymmetryDeltaTolerances)).toFixed(2)} eval tolerances`,
      );
    } catch (e) {
      latticeTilingAbiFailed = true;
      results.notes.push(`lattice tiling ABI: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the lattice-tiling ABI agreement leg");

    // ----- Mirrored lattice: the routed carrier acceptance matrix -----
    // The ABI leg above pins the ESTIMATOR; these frame legs pin the LIVE
    // carrier use end to end through the production renderer: the march's
    // unproject rays across the canonical cell (framed by the contract's
    // cell carrier radius, so the raster genuinely crosses the seams), the
    // full shade pass (normal/shadow/AO/fog from the carrier's tEnter),
    // and — in the plane row — the fifth PLANE terminal. The CPU sanity
    // marches the SAME rays with the family's tiled oracle through the
    // SAME carrier gate, and the hit/plane rate bands gate agreement the
    // way the other frame legs do.
    let latticeFrameFailed = false;
    try {
      const latticeFrames: {
        system: SurfaceLatticeFrameSystem;
        tiling: ResolvedLatticeTiling;
        plane?: boolean;
      }[] = [
        {
          system: { family: "inverse3", sys: tilingFold },
          tiling: latticeFold,
        },
        {
          system: { family: "escape", sys: tilingEscape },
          tiling: latticeEscape,
        },
        {
          system: { family: "inverse4", sys: tilingAffine4 },
          tiling: latticeAffine4,
        },
        {
          system: { family: "escape4", sys: tilingEscape4 },
          tiling: latticeEscape4,
        },
        {
          system: { family: "inverse3", sys: tilingFold },
          tiling: latticeFold,
          plane: true,
        },
      ];
      for (const frame of latticeFrames) {
        const row = await runSurfaceLatticeFrameLeg(
          frame.system,
          frame.tiling,
          acquired.software,
          dom,
          status,
          activity,
          { plane: frame.plane },
        );
        const gap = Math.abs(row.sanityGpuHitRate - row.sanityCpuHitRate);
        const planeGap =
          row.sanityGpuPlaneRate === undefined ||
          row.sanityCpuPlaneRate === undefined
            ? null
            : Math.abs(row.sanityGpuPlaneRate - row.sanityCpuPlaneRate);
        results.notes.push(
          `lattice frame ${row.family}${frame.plane ? " plane" : ""} ` +
            `${row.width}x${row.height}: passes=${String(row.passes)} ` +
            `hit=${String(row.counts.hit)} miss=${String(row.counts.miss)} ` +
            `plane=${String(row.counts.plane)} truncated=${String(row.truncated)} ` +
            `hitRate gpu=${row.sanityGpuHitRate.toFixed(3)} cpu=${row.sanityCpuHitRate.toFixed(3)}` +
            (planeGap === null
              ? ""
              : ` planeRate gpu=${row.sanityGpuPlaneRate!.toFixed(3)} cpu=${row.sanityCpuPlaneRate!.toFixed(3)}`),
        );
        if (row.truncated) {
          results.notes.push(
            `lattice frame ${row.family}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
              (acquired.software
                ? "accepted on a software adapter"
                : "failing the leg: a real-adapter lattice frame must complete"),
          );
          if (!acquired.software) latticeFrameFailed = true;
        } else {
          if (row.counts.hit === 0 && !acquired.software) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: zero hit rays on a real adapter — failing the leg`,
            );
          }
          if (gap > SURFACE_SANITY_HIT_RATE_TOL && !acquired.software) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
            );
          }
          if (
            planeGap !== null &&
            planeGap > SURFACE_SANITY_HIT_RATE_TOL &&
            !acquired.software
          ) {
            latticeFrameFailed = true;
            results.notes.push(
              `lattice frame ${row.family}: plane-rate gap ${planeGap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
            );
          }
        }
        render();
      }
    } catch (e) {
      latticeFrameFailed = true;
      results.notes.push(`lattice frame: ${describeError(e)}`);
    }
    render();
    await canaryCheck("the lattice carrier frame legs");

    const gpuByKey = await runFoldAgreement(benchContext, {
      foldSystems,
      evalConfigs,
    });

    await runAffineAgreement(benchContext, {
      affineSystems,
      affineEvalConfig,
      scheduledSystem,
      chaosSystem,
      rootHiddenSystems,
      condensationSystems,
    });

    await runFoldLensAgreement(benchContext, lensSystems);

    await runBalloonAgreement(benchContext, { systems, swirlSystems });

    await runEscapeAgreement(benchContext, escapeSystems);

    await runBulbAgreement(benchContext, bulbSystems);

    await runAffine4Agreement(benchContext, {
      affine4Systems,
      scheduledSystem4,
      chaosSystem4,
      rootHiddenSystems4,
    });

    await runFold4Agreement(benchContext, fold4Systems);

    await runLens4Agreement(benchContext, {
      lens4AffineSystems,
      lens4FoldSystems,
    });

    await runSlabCoverAgreement(benchContext);

    await runEscape4Agreement(benchContext, escape4Systems);

    await runMengerAgreement(benchContext, mengerSystems);

    await runMenger4Agreement(benchContext, menger4Systems);

    await runSphairaAgreement(benchContext, sphairaSystems);

    await runSphaira4Agreement(benchContext, sphaira4Systems);

    await runShapeTrapAgreement(benchContext, {
      escapeSystems,
      escape4Systems,
      bulbSystems,
    });

    // ----- Cross-checks (fold core only — see the M0 leg above) -----
    if (
      config.variants.includes("shared") &&
      config.variants.includes("private")
    ) {
      for (const sys of foldSystems) {
        for (const width of config.agreementWidths) {
          const a = gpuByKey.get(`${sys.name}|shared|${width}|true`);
          const b = gpuByKey.get(`${sys.name}|private|${width}|true`);
          if (!a || !b) continue;
          let mismatches = 0;
          let maxDelta = 0;
          for (let i = 0; i < a.length; i++) {
            if (!Object.is(a[i], b[i])) {
              mismatches++;
              maxDelta = Math.max(maxDelta, Math.abs(a[i] - b[i]));
            }
          }
          results.crossChecks.push({
            kind: "shared-vs-private",
            system: sys.name,
            width,
            n: a.length,
            mismatches,
            maxDelta,
            note:
              mismatches === 0
                ? "exact — same arithmetic, different frontier storage"
                : "MISMATCH — shared and private must be bit-equal at identical (width, stage2)",
          });
        }
      }
    }
    for (const sys of foldSystems) {
      const on = gpuByKey.get(
        `${sys.name}|${stage2OffVariant}|${stage2OffWidth}|true`,
      );
      const off = gpuByKey.get(
        `${sys.name}|${stage2OffVariant}|${stage2OffWidth}|false`,
      );
      if (!on || !off) continue;
      let mismatches = 0;
      let maxDelta = 0;
      for (let i = 0; i < on.length; i++) {
        if (!Object.is(on[i], off[i])) {
          mismatches++;
          maxDelta = Math.max(maxDelta, Math.abs(on[i] - off[i]));
        }
      }
      results.crossChecks.push({
        kind: "stage2-on-vs-off",
        system: sys.name,
        width: stage2OffWidth,
        n: on.length,
        mismatches,
        maxDelta,
        note: "informational — the skips are value no-ops, but f32 rounding may flip marginal skips; not verdict-affecting",
      });
    }
    render();

    await canaryCheck("the cross-check leg");

    const unprojFailed = await runMarchChecks(benchContext, {
      scheduledSystem,
      chaosSystem,
      foldSystems,
      lensSystems,
      swirlSystems,
      condensationSystems,
      finiteBalloonFrames,
    });

    await runMarchTiming(benchContext, { systems, timingConfigs });

    const frameFailed = await runFrameChecks(benchContext, {
      systems,
      meshCondensationSystem,
      scheduledSystem,
      chaosSystem,
      escapeSystems,
      affine4Systems,
      fold4Systems,
      lensSystems,
      swirlSystems,
      finiteBalloonFrames,
    });

    // ----- Opt-in per-kaleidoscope-order affine4/fold4 timing ------------
    // sweep. Off by default (`config.aff4Sweep`, `surfaceAff4Sweep=1`) —
    // never runs in CI, and silent (no notes at all) when not requested,
    // like the shade A/B leg's own `surfaceShadeWidths` gate. GATING when
    // it does run: a slab/no-slab OR uniform/storage-maps disagreement
    // beyond the leg's tolerance fails the section (see
    // `runSurfaceAff4SweepLeg`'s doc) — unlike the shade A/B leg below,
    // which stays purely informational. Every row and the pipelines'
    // compileMs also land in `notes` (the computeFrame4 leg's
    // dual-reporting convention), so a headless run's stdout discloses
    // them via the existing `note:` printer without a bespoke stdout
    // formatter in gpu-flame-bench.mjs.
    let aff4SweepFailed = false;
    try {
      const sweep = await runSurfaceAff4SweepLeg(
        config,
        device,
        pipelineLayout,
        bindGroupLayout,
        acquired.software,
        status,
        activity,
        (partial) => {
          results.aff4Sweep = partial;
          render();
        },
      );
      for (const n of sweep.notes) results.notes.push(n);
      if (sweep.result) results.aff4Sweep = sweep.result;
      aff4SweepFailed = sweep.failed;
    } catch (e) {
      aff4SweepFailed = true;
      results.notes.push(`aff4 sweep: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the aff4 sweep leg");

    // ----- Shade A/B leg: cheap shading-probe-width vs the --------------
    // shipped full-width baseline. Runs AFTER leg B, purely informational —
    // never gates the verdict below (see runSurfaceShadeAbLeg's doc) — so
    // the whole call is wrapped: any thrown error becomes a note instead of
    // failing the section.
    try {
      const { rows, notes: abNotes } = await runSurfaceShadeAbLeg(
        config,
        systems,
        acquired.software,
        dom,
        status,
        activity,
        (partial) => {
          results.shadeAb = partial;
          render();
        },
      );
      for (const n of abNotes) results.notes.push(n);
      if (rows.length > 0) results.shadeAb = rows;
    } catch (e) {
      results.notes.push(`shade-ab: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the shade A/B leg");

    status("Surface affine box agreement…");
    await runSurfaceBlockAgreement(device, (row) => {
      results.agreement.push(row);
      render();
    });
    await canaryCheck("the affine box agreement legs");

    // ----- Optical-transport agreement legs (per core) — GATING -----
    // The emitted optics body (mode "shade" + optics) pinned per kernel
    // core against surface-transport-fixture.ts's CPU twin — the boundary
    // query on unanchored/anchored probes, the replay trace on the
    // primary-hit rays, over a deterministic probe set. Fail closed: any
    // comparison mismatch throws out of the leg, and the catch turns it
    // into the gate flag below; a missing fixture system skips with a
    // note instead.
    try {
      const { rows, notes: transportNotes } =
        await runSurfaceTransportAgreementLegs(
          device,
          status,
          activity,
          (text) => results.notes.push(text),
        );
      results.transportAgreement = rows;
      for (const n of transportNotes) results.notes.push(n);
      for (const row of rows) {
        // The computeFrame4 dual-reporting convention: the headless
        // runner's stdout printer predates this field, so the row also
        // lands in `notes` and the run's summary discloses it.
        results.notes.push(surfaceTransportAgreementNote(row));
      }
      if (rows.length === 0) {
        results.notes.push(
          "transport agreement: no core ran — every fixture system was unavailable (see notes)",
        );
      }
    } catch (e) {
      transportGateFail = true;
      results.notes.push(`transport agreement: ${describeError(e)}`);
    }
    render();

    await canaryCheck("the transport agreement legs");

    await runSphereInversionLegs();

    await canaryCheck("the sphere-inversion legs");

    // ----- Verdict -----
    // Only production-width rows gate: the CPU oracle's fold frontier is
    // the fixed SURFACE_FOLD_BEAM_WIDTH scratch, so narrower-width rows
    // measure the expected narrow-width erosion, not kernel disagreement (see
    // SurfaceAgreementRow.gating).
    const anyAgreementFail = results.agreement.some(
      (r) => r.gating && r.failures > 0,
    );
    const anyCrossFail = results.crossChecks.some(
      (c) => c.kind === "shared-vs-private" && c.mismatches > 0,
    );
    const gatingRows = results.agreement.filter((r) => r.gating);
    const unprojRan =
      results.marchUnproject !== undefined &&
      !("skipped" in results.marchUnproject);
    if (
      failures.compileFailed ||
      anyAgreementFail ||
      anyCrossFail ||
      unprojFailed ||
      frameFailed ||
      failures.escapeGateFail ||
      failures.bulbGateFail ||
      failures.escape4GateFail ||
      failures.mengerGateFail ||
      failures.menger4GateFail ||
      failures.sphairaGateFail ||
      failures.sphaira4GateFail ||
      failures.affine4GateFail ||
      failures.fold4GateFail ||
      failures.fold4SlabExtFailed ||
      failures.lens4GateFail ||
      failures.lens4PackGuardFailed ||
      failures.cover4GateFail ||
      failures.cover4IdentityFailed ||
      aff4SweepFailed ||
      emitterOnlyFailed ||
      tilingAbiFailed ||
      latticeTilingAbiFailed ||
      latticeFrameFailed ||
      transportGateFail ||
      sphereInversionFailed
    ) {
      results.verdict = "fail";
      results.reason = failures.compileFailed
        ? "kernel compile/pipeline failure — WGSL errors verbatim in notes"
        : anyAgreementFail
          ? "agreement tolerance failures — see agreement rows"
          : anyCrossFail
            ? "shared-vs-private exact-equality mismatch — see crossChecks"
            : unprojFailed
              ? "march-unproject (app ray path) agreement failure — see marchUnproject/notes"
              : frameFailed
                ? "compute-frame (app path) failure — see computeFrame/notes"
                : failures.escapeGateFail
                  ? "escape agreement leg excluded too many queries from its f32-stability gate — see notes"
                  : failures.bulbGateFail
                    ? "bulb agreement leg excluded too many queries from its f32-stability gate — see notes"
                    : failures.escape4GateFail
                      ? "escape4 agreement leg excluded too many queries from its f32-stability gate — see notes"
                      : failures.mengerGateFail || failures.menger4GateFail
                        ? "menger agreement leg: the f32 twin disagrees with the f64 oracle — the carve is not chaotic, so this is a bug or a tolerance-sized discontinuity — see notes"
                        : failures.sphairaGateFail || failures.sphaira4GateFail
                          ? "sphaira agreement leg: the f32 twin disagrees with the f64 oracle — the scan fold is deterministic, so this is a bug or a tolerance-sized discontinuity — see notes"
                          : failures.affine4GateFail
                            ? "affine4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                            : failures.fold4GateFail
                              ? "fold4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                              : failures.fold4SlabExtFailed
                                ? "fold4 slabExt A/B: slab/no-slab kernels disagree beyond tolerance at sliceHalfW 0 — see notes"
                                : failures.lens4GateFail
                                  ? "lens4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                                  : failures.lens4PackGuardFailed
                                    ? "lens4 pack-guard: packSurface4GpuParams did not refuse a swirl-final slab query — see notes"
                                    : failures.cover4GateFail
                                      ? "cover4 agreement leg excluded too many queries from its oracle-continuity gate — see notes"
                                      : failures.cover4IdentityFailed
                                        ? "cover4 identity A/B: the cover's h=0 branch disagrees with the point kernel beyond tolerance — see notes"
                                        : emitterOnlyFailed
                                          ? "emitter-only eval/hit-info/shade agreement failure — see notes"
                                          : tilingAbiFailed
                                            ? "finite-tiling compile/bind/numeric ABI agreement failure — see notes"
                                            : latticeTilingAbiFailed
                                              ? "lattice-tiling eval compile/bind/numeric ABI agreement failure — see notes"
                                              : latticeFrameFailed
                                                ? "lattice carrier frame failure — see notes"
                                                : transportGateFail
                                                  ? "transport agreement failure — see notes"
                                                  : sphereInversionFailed
                                                    ? "sphere-inversion compile/eval/march/frame failure — see sphereInversion and notes"
                                                    : "aff4 sweep leg: a kernel-variant pair (slab/no-slab or uniform/storage maps) disagrees beyond tolerance — see notes";
    } else if (gatingRows.length === 0 && !unprojRan) {
      // Informational-only rows (all widths ≠ SURFACE_FOLD_BEAM_WIDTH) and
      // no march-unproject gate verify nothing against a like-for-like
      // oracle — refuse to certify.
      results.verdict = "skipped";
      results.reason = `no agreement row ran at the oracle width ${SURFACE_FOLD_BEAM_WIDTH} (see notes)`;
    } else {
      results.verdict = "pass";
    }
  } catch (e) {
    if (e instanceof SurfaceDeviceUnreliableError) {
      // Not a kernel verdict at all — the device stopped
      // reproducing its own baseline, so every numeric row this run
      // produced (including any gating failures already recorded above)
      // is evidence of nothing. Remaining legs were skipped on purpose:
      // dispatching more work at a device that returns garbage only
      // burns the wall clock.
      results.verdict = "device-unreliable";
      results.reason =
        `${e.message}; numeric rows from this run are NOT evidence of a ` +
        `kernel defect — rerun on a quiet machine (idle CPU)`;
    } else {
      results.verdict = "fail";
      results.reason = `section error: ${describeError(e)}`;
    }
  } finally {
    canary?.destroy();
    for (const sys of systems) destroySurfaceEvalBuffers(sys);
    destroySurfaceEvalBuffers(scheduledSystem);
    destroySurfaceEvalBuffers(chaosSystem);
    for (const sys of escapeSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of bulbSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of escape4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of mengerSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of menger4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of sphairaSystems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of sphaira4Systems) destroySurfaceForwardEvalBuffers(sys);
    for (const sys of affine4Systems) destroySurface4EvalBuffers(sys);
    destroySurface4EvalBuffers(scheduledSystem4);
    destroySurface4EvalBuffers(chaosSystem4);
    for (const sys of fold4Systems) destroySurface4EvalBuffers(sys);
    for (const sys of lens4AffineSystems) destroySurface4EvalBuffers(sys);
    for (const sys of lens4FoldSystems) destroySurface4EvalBuffers(sys);
    device.destroy();
  }
  status(results.verdict + (results.reason ? ` — ${results.reason}` : ""));
  activity.setState("idle", "Done");
  render();
  return results;
}
