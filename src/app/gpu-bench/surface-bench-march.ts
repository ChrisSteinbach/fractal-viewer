import {
  runSurfaceUnprojectLeg,
  SURFACE_UNPROJ_CAP_MS,
  runSurfaceMarchConfig,
  summarizeSurfaceMarch,
} from "./surface-march-legs";
import { describeError } from "./page";
import { surfaceScheduleMarchAcceptance } from "./schedule";
import { surfaceChaosKernelSpec, surfaceChaosMarchAcceptance } from "./chaos";
import type { SurfaceBenchmarkContext } from "./surface-bench-context";
import {
  type SurfaceSystemState,
  type SurfaceMarchSystem,
  createSurfaceBuffer,
  buildSurfacePipeline,
} from "./surface-device";
import type { surfaceFiniteBalloonFrameFixtures } from "./surface-tiling-legs";
import {
  buildSurfacePose,
  surfaceSanityPixels,
  surfaceCpuMarch,
  surfaceRayDir,
  SURFACE_MARCH_STEPS,
} from "./surface-rays";
import {
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_RAY_HIT,
} from "../../distance/surface-de-gpu-layout";
import { packSurfaceGpuMaps } from "../../distance/surface-de-gpu-maps";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import type { SurfaceTimingRow, SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_SANITY_HIT_RATE_TOL } from "./surface-frame-legs";

export async function runMarchChecks(
  context: SurfaceBenchmarkContext,
  {
    scheduledSystem,
    chaosSystem,
    foldSystems,
    lensSystems,
    swirlSystems,
    condensationSystems,
    finiteBalloonFrames,
  }: {
    scheduledSystem: SurfaceSystemState;
    chaosSystem: SurfaceSystemState;
    foldSystems: SurfaceSystemState[];
    lensSystems: SurfaceSystemState[];
    swirlSystems: SurfaceMarchSystem[];
    condensationSystems: SurfaceSystemState[];
    finiteBalloonFrames: ReturnType<typeof surfaceFiniteBalloonFrameFixtures>;
  },
) {
  const { activity, results, render, status, acquired, device, canaryCheck } =
    context;

  // ----- Leg A: march-unproject agreement — GATING -----
  // The app path's ray derivation against the CPU emulator, at the exact
  // kernel config SurfaceComputeRenderer compiles. An agreement gate, so
  // it runs on software adapters too (the CI path), like the eval legs.
  let unprojFailed = false;
  {
    // The leg compiles a FOLD march kernel, so it only ever runs on a
    // fold system (the affine systems beside them march a
    // different core, whose march/shade legs are stages C's).
    const sys =
      foldSystems.find((s) => s.name === "mandelboxKifs") ?? foldSystems[0];
    if (!sys) {
      results.marchUnproject = {
        skipped: "no fold system built (see notes)",
      };
      render();
    } else {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          sys,
          acquired.software,
          status,
          activity,
        );
        results.marchUnproject = row;
        if (row.truncated) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
              "agreement not verifiable, failing the leg",
          );
        } else if (row.failures > 0) {
          unprojFailed = true;
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnproject = { skipped: describeError(e) };
        results.notes.push(`march-unproject: ${describeError(e)}`);
      }
      render();
    }

    // Stage C: the same gate over a posted lens field class — the posted
    // affine core under the posted boxfold lens. Same truncation/failure
    // gating as the fold leg above.
    const lensSys = lensSystems.find(
      (s) => s.name === "lensBoxfoldPostOverAffine",
    );
    if (!lensSys) {
      results.marchUnprojectLens = {
        skipped: "lensBoxfoldPostOverAffine did not build (see notes)",
      };
      render();
    } else {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          lensSys,
          acquired.software,
          status,
          activity,
        );
        results.marchUnprojectLens = row;
        if (row.truncated) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject lens: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
              "agreement not verifiable, failing the leg",
          );
        } else if (row.failures > 0) {
          unprojFailed = true;
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnprojectLens = { skipped: describeError(e) };
        results.notes.push(`march-unproject lens: ${describeError(e)}`);
      }
      render();
    }

    // balloonMarch: the same gate through the balloon inverted-union —
    // one fold system's kernel with `balloon: true` at the rest regime
    // R = 1.6 (rest is what persists, and it measured clean; the 0.35
    // rough regime is the eval leg's to pin for values). Same
    // truncation/failure gating as the legs above, the silhouette-flip
    // machinery included (its caps unchanged).
    const balloonSys = foldSystems.find((s) => s.name === "foldSpherefoldPair");
    if (!balloonSys) {
      results.marchUnprojectBalloon = {
        skipped: "foldSpherefoldPair did not build (see notes)",
      };
      render();
    } else {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          balloonSys,
          acquired.software,
          status,
          activity,
          1.6,
        );
        results.marchUnprojectBalloon = row;
        if (row.truncated) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject balloon: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
              "agreement not verifiable, failing the leg",
          );
        } else if (row.failures > 0) {
          unprojFailed = true;
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnprojectBalloon = { skipped: describeError(e) };
        results.notes.push(`march-unproject balloon: ${describeError(e)}`);
      }
      render();
    }

    // M8: the same bounded unproject gate over Gearworks' condensation
    // field. Appended after the established three legs so their fixtures,
    // output ordering and measurements stay stable.
    const condensationSys = condensationSystems.find(
      (s) => s.name === "gearworksCondensation",
    );
    if (!condensationSys) {
      unprojFailed = true;
      results.marchUnprojectCondensation = {
        skipped: "gearworksCondensation did not build (see notes)",
      };
      results.notes.push(
        "march-unproject condensation: Gearworks fixture did not build — failing the leg",
      );
      render();
    } else {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          condensationSys,
          acquired.software,
          status,
          activity,
        );
        results.marchUnprojectCondensation = row;
        if (row.truncated) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject condensation: truncated at ${SURFACE_UNPROJ_CAP_MS}ms — ` +
              "agreement not verifiable, failing the leg",
          );
        } else if (row.failures > 0) {
          unprojFailed = true;
        }
      } catch (e) {
        unprojFailed = true;
        results.marchUnprojectCondensation = {
          skipped: describeError(e),
        };
        results.notes.push(`march-unproject condensation: ${describeError(e)}`);
      }
      render();
    }

    // The shipped scheduled hybrid through the same app-derived rays.
    // This leg has an extra anti-vacuity gate: it must dispatch, finish,
    // agree, and resolve a mixed hit/background raster on BOTH sides.
    try {
      const row = await runSurfaceUnprojectLeg(
        device,
        scheduledSystem,
        acquired.software,
        status,
        activity,
      );
      results.marchUnprojectSchedule = row;
      const acceptance = surfaceScheduleMarchAcceptance(row);
      results.notes.push(
        `march-unproject schedule ${row.system}: passes=${String(row.passes)} ` +
          `completed=${String(acceptance.completed)} agreed=${String(acceptance.agreed)} ` +
          `gpuHits=${String(row.gpuHits)}/${String(row.rays)} ` +
          `cpuHits=${String(row.cpuHits)}/${String(row.rays)} ` +
          `useful=${String(acceptance.gpuUseful && acceptance.cpuUseful)}`,
      );
      if (!acceptance.ok) {
        unprojFailed = true;
        results.notes.push(
          "march-unproject schedule: anti-vacuity gate failed — requires passes>0, " +
            "completion, failures=0, and a nonempty/non-full hit mix on GPU and CPU",
        );
      }
    } catch (e) {
      unprojFailed = true;
      results.marchUnprojectSchedule = { skipped: describeError(e) };
      results.notes.push(`march-unproject schedule: ${describeError(e)}`);
    }
    render();

    // The shipped isolated Fern | Sponge graph through the same
    // unprojected app rays. The explicit spec assertion plus the leg
    // driver's chaos-aware source options keep this from falling back to
    // the classic all-paths kernel.
    try {
      surfaceChaosKernelSpec(chaosSystem.de);
      const row = await runSurfaceUnprojectLeg(
        device,
        chaosSystem,
        acquired.software,
        status,
        activity,
      );
      results.marchUnprojectChaos = row;
      const acceptance = surfaceChaosMarchAcceptance(row);
      results.notes.push(
        `march-unproject chaos ${row.system}: passes=${String(row.passes)} ` +
          `completed=${String(acceptance.completed)} agreed=${String(acceptance.agreed)} ` +
          `gpuHits=${String(row.gpuHits)}/${String(row.rays)} ` +
          `cpuHits=${String(row.cpuHits)}/${String(row.rays)} ` +
          `useful=${String(acceptance.gpuUseful && acceptance.cpuUseful)}`,
      );
      if (!acceptance.ok) {
        unprojFailed = true;
        results.notes.push(
          "march-unproject chaos: anti-vacuity gate failed — requires passes>0, " +
            "completion, failures=0, and a nonempty/non-full hit mix on GPU and CPU",
        );
      }
    } catch (e) {
      unprojFailed = true;
      results.marchUnprojectChaos = { skipped: describeError(e) };
      results.notes.push(`march-unproject chaos: ${describeError(e)}`);
    }
    render();
  }

  results.marchUnprojectSwirl = [];
  for (const sys of swirlSystems) {
    for (const balloonR of [null, 1.6]) {
      try {
        const row = await runSurfaceUnprojectLeg(
          device,
          sys,
          acquired.software,
          status,
          activity,
          balloonR,
        );
        results.marchUnprojectSwirl.push(row);
        const useful =
          row.gpuHits > 0 &&
          row.gpuHits < row.rays &&
          row.cpuHits > 0 &&
          row.cpuHits < row.rays;
        results.notes.push(
          `march-unproject swirl ${row.system}: passes=${String(row.passes)} failures=${String(row.failures)} gpuHits=${String(row.gpuHits)}/${String(row.rays)} cpuHits=${String(row.cpuHits)}/${String(row.rays)} truncated=${String(row.truncated)}`,
        );
        if (row.truncated || row.failures > 0 || row.passes === 0 || !useful) {
          unprojFailed = true;
          results.notes.push(
            `march-unproject swirl ${row.system}: requires completion, existing per-ray agreement, and a nonempty/non-full hit mix on both processors`,
          );
        }
      } catch (e) {
        unprojFailed = true;
        results.notes.push(
          `march-unproject swirl ${sys.name}${balloonR === null ? "" : "+balloon"}: ${describeError(e)}`,
        );
      }
      render();
    }
  }

  results.marchUnprojectFiniteBalloon = [];
  for (const { sys, tiling, balloonR, pose } of finiteBalloonFrames) {
    try {
      const row = await runSurfaceUnprojectLeg(
        device,
        sys,
        acquired.software,
        status,
        activity,
        balloonR,
        tiling,
        pose,
      );
      results.marchUnprojectFiniteBalloon.push(row);
      results.notes.push(
        `march-unproject finite Balloon ${row.system}: passes=${row.passes} failures=${row.failures} gpuHits=${row.gpuHits}/${row.rays} cpuHits=${row.cpuHits}/${row.rays} source=${String(row.finiteBalloonHits?.source ?? 0)} shell=${String(row.finiteBalloonHits?.shell ?? 0)} truncated=${row.truncated}`,
      );
      if (
        row.truncated ||
        row.failures > 0 ||
        row.passes === 0 ||
        row.gpuHits === 0 ||
        row.cpuHits === 0 ||
        row.gpuHits === row.rays ||
        row.cpuHits === row.rays ||
        (row.finiteBalloonHits?.source ?? 0) === 0 ||
        (row.finiteBalloonHits?.shell ?? 0) === 0
      ) {
        unprojFailed = true;
      }
    } catch (e) {
      unprojFailed = true;
      results.notes.push(
        `march-unproject finite Balloon ${sys.name}: ${describeError(e)}`,
      );
    }
    render();
  }

  await canaryCheck("the march-unproject legs");
  return unprojFailed;
}

export async function runMarchTiming(
  context: SurfaceBenchmarkContext,
  {
    systems,
    timingConfigs,
  }: { systems: SurfaceSystemState[]; timingConfigs: SurfaceKernelConfig[] },
) {
  const {
    activity,
    results,
    render,
    status,
    config,
    acquired,
    device,
    bindGroupLayout,
    pipelineLayout,
    configLabel,
    workgroupBytesFor,
    canaryCheck,
    failures,
  } = context;

  // ----- Timing protocol (march — the §3.7 measurement) -----
  if (!config.timing) {
    results.notes.push("timing: skipped (surfaceTiming=0)");
  } else if (config.systems === "synthetic") {
    results.notes.push(
      "timing: skipped — mandelboxKifs excluded (surfaceSystems=synthetic)",
    );
  } else if (acquired.software && !config.force) {
    results.notes.push(
      "timing: skipped — software WebGPU adapter (timings would not be representative; pass surfaceForce=1 to run anyway)",
    );
  } else {
    const mbox = systems.find((s) => s.name === "mandelboxKifs");
    if (!mbox) {
      results.notes.push(
        "timing: skipped — mandelboxKifs did not build (see notes)",
      );
    } else {
      const pose = buildSurfacePose(
        mbox.de,
        config.rasterWidth,
        config.rasterHeight,
      );
      const rays = config.rasterWidth * config.rasterHeight;

      // CPU sanity reference — ONCE, not per config: gridless plain-DE
      // march of every 8th pixel in both axes at the same pose/eps/budget.
      activity.setState("cpu", "Surface CPU sanity march");
      const sanityPixels = surfaceSanityPixels(
        config.rasterWidth,
        config.rasterHeight,
      );
      const cpuHit = new Set<number>();
      for (let i = 0; i < sanityPixels.length; i++) {
        const ray = sanityPixels[i];
        const px = ray % config.rasterWidth;
        const py = Math.floor(ray / config.rasterWidth);
        if (
          surfaceCpuMarch(
            mbox.de,
            pose.ro,
            surfaceRayDir(pose, px, py),
            pose.pixelEps,
            SURFACE_MARCH_STEPS,
          )
        ) {
          cpuHit.add(ray);
        }
        if (i % 32 === 31) {
          status(`timing: cpu sanity march ${i + 1}/${sanityPixels.length}…`);
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
      const cpuHitRate = cpuHit.size / sanityPixels.length;
      results.notes.push(
        `cpu sanity march: ${cpuHit.size}/${sanityPixels.length} sampled pixels hit (rate ${cpuHitRate.toFixed(3)})`,
      );
      render();

      const marchParams = await createSurfaceBuffer(
        device,
        "surface-de march params",
        SURFACE_GPU_PARAMS_BYTES,
        GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      );
      // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
      const mapsData = new Float32Array(packSurfaceGpuMaps(mbox.de));
      const marchMaps = await createSurfaceBuffer(
        device,
        "surface-de march maps",
        mapsData.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      );
      device.queue.writeBuffer(marchMaps, 0, mapsData);
      const marchActive = await createSurfaceBuffer(
        device,
        "surface-de march active list",
        rays * 4,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      );
      const marchStates = await createSurfaceBuffer(
        device,
        "surface-de march states",
        rays * 16,
        GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_DST |
          GPUBufferUsage.COPY_SRC,
      );
      const marchStaging = await createSurfaceBuffer(
        device,
        "surface-de march staging",
        rays * 16,
        GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      );
      const marchBindGroup = device.createBindGroup({
        label: "surface-de march bind group",
        layout: bindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: marchParams } },
          { binding: 1, resource: { buffer: marchMaps } },
          { binding: 2, resource: { buffer: marchActive } },
          { binding: 3, resource: { buffer: marchStates } },
        ],
      });
      try {
        for (const cfg of timingConfigs) {
          const label = configLabel(cfg);
          const bytes = workgroupBytesFor(cfg);
          if (bytes > device.limits.maxComputeWorkgroupStorageSize) {
            results.notes.push(
              `timing ${label}: skipped — needs ${bytes} workgroup bytes, ` +
                `device grants ${device.limits.maxComputeWorkgroupStorageSize}`,
            );
            render();
            continue;
          }
          status(`timing: compiling ${label}…`);
          activity.setState("gpu", `Surface DE march — ${label}`);
          let pipeline: GPUComputePipeline;
          let compileMs: number;
          try {
            const code = surfaceDeKernelWgsl({
              mode: "march",
              width: cfg.width,
              workgroupSize: cfg.wg,
              sharedFrontier: cfg.variant === "shared",
              bnbStage2: cfg.stage2,
            });
            ({ pipeline, compileMs } = await buildSurfacePipeline(
              device,
              pipelineLayout,
              code,
              "marchRays",
              `surface-de march ${label}`,
            ));
          } catch (e) {
            failures.compileFailed = true;
            results.notes.push(`timing ${label}: ${describeError(e)}`);
            render();
            continue;
          }
          const outcome = await runSurfaceMarchConfig(
            device,
            pipeline,
            marchBindGroup,
            {
              params: marchParams,
              states: marchStates,
              active: marchActive,
              staging: marchStaging,
            },
            mbox.de,
            pose,
            cfg.wg,
            config.capMs,
            (text) => status(`timing ${label}: ${text}`),
          );
          const summary = summarizeSurfaceMarch(outcome.states, rays);
          const row: SurfaceTimingRow = {
            variant: cfg.variant,
            width: cfg.width,
            stage2: cfg.stage2,
            wg: cfg.wg,
            rays,
            hits: summary.hits,
            miss: summary.miss,
            exhausted: summary.exhausted,
            activeRemaining: summary.activeRemaining,
            meanSteps: summary.meanSteps,
            gpuMs: outcome.gpuMs,
            wallMs: outcome.wallMs,
            compileMs,
            passes: outcome.passes,
            truncated: outcome.truncated,
          };
          let sampledHits = 0;
          for (const ray of sanityPixels) {
            if (outcome.states[ray * 4 + 1] === SURFACE_GPU_RAY_HIT) {
              sampledHits++;
            }
          }
          row.gpuHitRate = sampledHits / sanityPixels.length;
          row.cpuHitRate = cpuHitRate;
          if (outcome.truncated) {
            row.completedFraction =
              rays > 0 ? (rays - summary.activeRemaining) / rays : 1;
            // Fraction of projected ray-steps done, assuming every
            // still-active ray runs to the full budget — an
            // EXTRAPOLATION (upper-bound completion), labeled as such.
            const projected =
              summary.stepsDone +
              summary.activeRemaining * SURFACE_MARCH_STEPS -
              summary.activeSteps;
            const fraction = projected > 0 ? summary.stepsDone / projected : 0;
            if (fraction > 0 && Number.isFinite(outcome.gpuMs / fraction)) {
              row.extrapolatedMs = outcome.gpuMs / fraction;
            }
            row.sanity = "skipped (truncated)";
          } else {
            row.sanity =
              Math.abs(row.gpuHitRate - cpuHitRate) >
              SURFACE_SANITY_HIT_RATE_TOL
                ? "suspect"
                : "ok";
          }
          results.timing.push(row);
          render();
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      } finally {
        marchParams.destroy();
        marchMaps.destroy();
        marchActive.destroy();
        marchStates.destroy();
        marchStaging.destroy();
      }
    }
  }

  await canaryCheck("the timing protocol");
}
