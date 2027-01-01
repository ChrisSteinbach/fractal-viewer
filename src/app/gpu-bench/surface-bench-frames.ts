import {
  runSurfaceComputeFrameLeg,
  SURFACE_FRAME_BUDGET_SW_MS,
  SURFACE_FRAME_BUDGET_MS,
  SURFACE_SANITY_HIT_RATE_TOL,
  runSurfaceComputeFrameEscapeLeg,
  runSurfaceComputeFrame4Leg,
  runSurfaceComputeFramePlaneLeg,
} from "./surface-frame-legs";
import { describeError } from "./page";
import {
  surfaceScheduleFrameAcceptance,
  SURFACE_SCHEDULE_ROW_3D,
} from "./schedule";
import {
  surfaceChaosKernelSpec,
  surfaceChaosFrameAcceptance,
  SURFACE_CHAOS_ROW_3D,
} from "./chaos";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { surfaceLensSwirlBalloonFinal } from "./surface-systems";
import type { SurfaceBenchmarkContext } from "./surface-bench-context";
import type {
  SurfaceSystemState,
  SurfaceFrameSystem,
  SurfaceEscapeSystemState,
  Surface4SystemState,
  SurfaceMarchSystem,
} from "./surface-device";
import type { surfaceFiniteBalloonFrameFixtures } from "./surface-tiling-legs";

export async function runFrameChecks(
  context: SurfaceBenchmarkContext,
  {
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
  }: {
    systems: SurfaceSystemState[];
    meshCondensationSystem: SurfaceFrameSystem | null;
    scheduledSystem: SurfaceSystemState;
    chaosSystem: SurfaceSystemState;
    escapeSystems: SurfaceEscapeSystemState[];
    affine4Systems: Surface4SystemState[];
    fold4Systems: Surface4SystemState[];
    lensSystems: SurfaceSystemState[];
    swirlSystems: SurfaceMarchSystem[];
    finiteBalloonFrames: ReturnType<typeof surfaceFiniteBalloonFrameFixtures>;
  },
) {
  const {
    activity,
    results,
    render,
    status,
    config,
    dom,
    acquired,
    canaryCheck,
  } = context;

  // ----- Leg B: end-to-end frame via SurfaceComputeRenderer --
  // The production app loop on its own device; informational except the
  // two documented conditions. Runs on software adapters too (shrunken
  // raster, stretched budget, truncation accepted — see the constants).
  let frameFailed = false;
  {
    const mbox = systems.find((s) => s.name === "mandelboxKifs");
    if (!mbox) {
      results.computeFrame = {
        skipped:
          "mandelboxKifs did not build or was excluded (surfaceSystems=synthetic)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrameLeg(
          mbox,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrame = row;
        if (row.counts.hit === 0 && !acquired.software) {
          // A settled mandelboxKifs frame with zero hit rays on real
          // hardware means the app path is broken, not slow.
          frameFailed = true;
          results.notes.push(
            "compute frame: zero hit rays on a real adapter — failing the leg",
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
              (acquired.software
                ? " — accepted on a software adapter"
                : " — informational (only hit=0 or a null frame gate)"),
          );
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrame = { skipped: describeError(e) };
        results.notes.push(`compute frame: ${describeError(e)}`);
      }
    }
    render();

    // Tier 3: Star Foundry through the production renderer rather than
    // the buffer-only direct-eval fixture. This is the path that owns the
    // frozen binding-11 texture and uploads the active mesh-atlas slab; the
    // strided CPU march makes it an agreement gate, not a compile-only
    // reachability leg.
    if (!meshCondensationSystem) {
      frameFailed = true;
      results.computeFrameMesh = {
        skipped: "Star Foundry mesh fixture did not build (see notes)",
      };
      results.notes.push(
        "compute frame mesh: Star Foundry fixture unavailable — failing the leg",
      );
    } else {
      try {
        const row = await runSurfaceComputeFrameLeg(
          meshCondensationSystem,
          acquired.software,
          dom,
          status,
          activity,
          {
            canvasLabel: "frame-mesh",
            cheapShade: true,
            cpuSanity: true,
            label: "compute frame mesh",
            smallRaster: true,
          },
        );
        results.computeFrameMesh = row;
        const gpuRate = row.sanityGpuHitRate;
        const cpuRate = row.sanityCpuHitRate;
        const rateGap =
          gpuRate === undefined || cpuRate === undefined
            ? Infinity
            : Math.abs(gpuRate - cpuRate);
        const mismatchRate = row.sanityMismatchRate ?? Infinity;
        const rendererSoftware = row.software ?? acquired.software;
        const activated = row.passes > 0;
        const geometry = row.counts.hit > 0;
        const sampledMixed =
          gpuRate !== undefined &&
          cpuRate !== undefined &&
          gpuRate > 0 &&
          gpuRate < 1 &&
          cpuRate > 0 &&
          cpuRate < 1;
        const settled =
          rendererSoftware ||
          (!row.truncated &&
            row.counts.miss > 0 &&
            row.counts.exhausted === 0 &&
            row.counts.active === 0);
        const rateAgreed =
          row.truncated || mismatchRate <= SURFACE_SANITY_HIT_RATE_TOL;
        results.notes.push(
          `compute frame mesh ${meshCondensationSystem.name} ${String(row.width)}x${String(
            row.height,
          )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
            `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
            `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
            `hitRate gpu=${gpuRate?.toFixed(3) ?? "n/a"} cpu=${cpuRate?.toFixed(3) ?? "n/a"} ` +
            `gap=${Number.isFinite(rateGap) ? rateGap.toFixed(3) : "n/a"} ` +
            `samePixelMismatch=${Number.isFinite(mismatchRate) ? mismatchRate.toFixed(3) : "n/a"} ` +
            `adapter=${row.adapterLabel ?? "unknown"} software=${String(rendererSoftware)}`,
        );
        if (
          !activated ||
          !geometry ||
          !sampledMixed ||
          !settled ||
          !rateAgreed
        ) {
          frameFailed = true;
          results.notes.push(
            "compute frame mesh: acceptance failed — requires dispatches and hits; " +
              "the same-pixel CPU/GPU sample must contain both hit and background; " +
              "a real adapter must settle to a HIT/MISS mix, and every completed frame's " +
              `sampled hit-mask mismatch rate must be <= ${String(SURFACE_SANITY_HIT_RATE_TOL)}`,
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame mesh: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
              (rendererSoftware
                ? "software-adapter activation/geometry only; the incomplete hit rate is disclosed but not gated"
                : "failing the leg: a real-adapter mesh frame must complete"),
          );
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameMesh = { skipped: describeError(e) };
        results.notes.push(`compute frame mesh: ${describeError(e)}`);
      }
    }
    render();

    // The production host-loop proof for the scheduled field class.
    // Unlike the ordinary presentation row, this one cannot pass merely
    // by creating its four pipelines: it must dispatch and resolve real
    // scheduled geometry. A real-GPU frame must additionally complete
    // with a clean HIT/MISS terminal mix and no exhausted or active rays.
    try {
      const row = await runSurfaceComputeFrameLeg(
        scheduledSystem,
        acquired.software,
        dom,
        status,
        activity,
      );
      results.computeFrameSchedule = row;
      const acceptance = surfaceScheduleFrameAcceptance(row, acquired.software);
      results.notes.push(
        `compute frame schedule ${SURFACE_SCHEDULE_ROW_3D} ${String(row.width)}x${String(
          row.height,
        )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
          `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
          `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
          `activated=${String(acceptance.activated)} geometry=${String(acceptance.geometry)} ` +
          `settled=${String(acceptance.settled)}`,
      );
      if (!acceptance.ok) {
        frameFailed = true;
        results.notes.push(
          "compute frame schedule: acceptance failed — requires passes>0 and hit>0; " +
            "a completed real-adapter frame also requires miss>0, exhausted=0, active=0",
        );
      }
      if (row.truncated) {
        results.notes.push(
          `compute frame schedule: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
            (acquired.software
              ? "accepted only when dispatch activation and scheduled geometry are visible"
              : "failing the leg: a real-adapter schedule frame must complete"),
        );
      }
    } catch (e) {
      frameFailed = true;
      results.computeFrameSchedule = { skipped: describeError(e) };
      results.notes.push(`compute frame schedule: ${describeError(e)}`);
    }
    render();

    // Production renderer over the graph-directed field. Software
    // truncation remains diagnostic-only, while real adapters must settle
    // every ray into a nonempty HIT/MISS mix.
    try {
      surfaceChaosKernelSpec(chaosSystem.de);
      const row = await runSurfaceComputeFrameLeg(
        chaosSystem,
        acquired.software,
        dom,
        status,
        activity,
      );
      results.computeFrameChaos = row;
      const acceptance = surfaceChaosFrameAcceptance(row, acquired.software);
      results.notes.push(
        `compute frame chaos ${SURFACE_CHAOS_ROW_3D} ${String(row.width)}x${String(
          row.height,
        )}: passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
          `miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} ` +
          `active=${String(row.counts.active)} truncated=${String(row.truncated)} ` +
          `activated=${String(acceptance.activated)} geometry=${String(acceptance.geometry)} ` +
          `settled=${String(acceptance.settled)}`,
      );
      if (!acceptance.ok) {
        frameFailed = true;
        results.notes.push(
          "compute frame chaos: acceptance failed — requires passes>0 and hit>0; " +
            "a completed real-adapter frame also requires miss>0, exhausted=0, active=0",
        );
      }
      if (row.truncated) {
        results.notes.push(
          `compute frame chaos: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget — ` +
            (acquired.software
              ? "software-adapter diagnostic only; activation and visible geometry still gate"
              : "failing the leg: a real-adapter chaos frame must complete"),
        );
      }
    } catch (e) {
      frameFailed = true;
      results.computeFrameChaos = { skipped: describeError(e) };
      results.notes.push(`compute frame chaos: ${describeError(e)}`);
    }
    render();

    // Stage C: the PRODUCTION renderer over the posted lens field class —
    // lensBoxfoldPostOverAffine through the same create/frame protocol
    // (its DE derives core "affine" + lens:true and the branch-scaled
    // priors inside the renderer). Same gates.
    const lensSys = lensSystems.find(
      (s) => s.name === "lensBoxfoldPostOverAffine",
    );
    if (!lensSys) {
      results.computeFrameLens = {
        skipped: "lensBoxfoldPostOverAffine did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrameLeg(
          lensSys,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrameLens = row;
        if (row.counts.hit === 0 && !acquired.software) {
          frameFailed = true;
          results.notes.push(
            "compute frame lens: zero hit rays on a real adapter — failing the leg",
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame lens: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
              (acquired.software
                ? " — accepted on a software adapter"
                : " — informational (only hit=0 or a null frame gate)"),
          );
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameLens = { skipped: describeError(e) };
        results.notes.push(`compute frame lens: ${describeError(e)}`);
      }
    }
    render();

    // Leg B over the escape class — the PRODUCTION renderer on
    // escMandelbox through `{ kind: "escape" }` (forward-orbit core, no
    // maps buffer). Same gates, plus the strided CPU sanity march's
    // hit-rate band on real hardware (see the leg's design comment).
    //
    // NO BULB TWIN. When this leg was written the PRODUCTION
    // `SurfaceComputeRenderer`'s target union carried no
    // `{ kind: "bulb" }` arm at all, so a frame leg written against a
    // renderer path that did not exist would have pinned nothing; the
    // arm has since landed with the bulb routing, and the twin still has
    // not, because what it would buy is already bought here: the
    // march/shade ENTRY text is shared across every core (test-pinned)
    // and the bulb DE is eval-pinned by M6 above, which is exactly the
    // argument the escape frame leg's own doc makes for checking hit
    // RATES instead of pixels.
    const escSys = escapeSystems.find((s) => s.name === "escMandelbox");
    if (!escSys) {
      results.computeFrameEscape = {
        skipped: "escMandelbox did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrameEscapeLeg(
          escSys,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrameEscape = row;
        if (row.counts.hit === 0 && !acquired.software) {
          frameFailed = true;
          results.notes.push(
            "compute frame escape: zero hit rays on a real adapter — failing the leg",
          );
        }
        // A truncated frame's counts.hit undercounts (rays still
        // `active` haven't resolved to hit/miss/exhausted), so its rate
        // isn't comparable to the CPU sanity march's always-complete
        // sample — skip the gate while truncated, mirroring the timing
        // legs' `sanity = "skipped (truncated)"` convention
        // (SurfaceTimingRow) rather than risking a false fail from an
        // incomplete frame.
        if (row.truncated) {
          results.notes.push(
            `compute frame escape: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
              (acquired.software
                ? " — accepted on a software adapter"
                : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
          );
        } else {
          const gap = Math.abs(
            (row.sanityGpuHitRate ?? 0) - (row.sanityCpuHitRate ?? 0),
          );
          if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
            if (acquired.software) {
              results.notes.push(
                `compute frame escape: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
              );
            } else {
              frameFailed = true;
              results.notes.push(
                `compute frame escape: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
              );
            }
          }
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameEscape = { skipped: describeError(e) };
        results.notes.push(`compute frame escape: ${describeError(e)}`);
      }
    }
    render();

    // The same leg over a CROSS-FAMILY chain — one PRODUCTION
    // frame of `escChainBulb` (mandelbox -> triplex power) through the
    // unchanged `{ kind: "escape" }` target. The eval leg above pins the
    // VALUE body's two power branches over 700 stability-gated queries
    // per row; this pins what has no value-body counterpart — the
    // hit-info body's own power branch and the degree-selected escape
    // count — and demonstrates the routing claim end to end. Same
    // gates, same rate band, same truncation convention, and the same
    // per-frame cost as its fold sibling (measured 154ms on real Iris).
    const escXfamSys = escapeSystems.find((s) => s.name === "escChainBulb");
    if (!escXfamSys) {
      results.computeFrameEscapeXfam = {
        skipped: "escChainBulb did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrameEscapeLeg(
          escXfamSys,
          acquired.software,
          dom,
          status,
          activity,
          "frame-escape-xfam",
        );
        results.computeFrameEscapeXfam = row;
        results.notes.push(
          `compute frame escape xfam (escChainBulb) ${row.width}x${row.height}: ` +
            `wall=${row.wallMs.toFixed(0)}ms gpu=${row.gpuMs.toFixed(0)}ms ` +
            `passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
            `miss=${String(row.counts.miss)} exh=${String(row.counts.exhausted)} ` +
            `active=${String(row.counts.active)} rate gpu=${(row.sanityGpuHitRate ?? 0).toFixed(3)} ` +
            `cpu=${(row.sanityCpuHitRate ?? 0).toFixed(3)}` +
            (row.truncated ? " TRUNCATED" : ""),
        );
        if (row.counts.hit === 0 && !acquired.software) {
          frameFailed = true;
          results.notes.push(
            "compute frame escape xfam: zero hit rays on a real adapter — failing the leg",
          );
        }
        if (row.truncated) {
          results.notes.push(
            `compute frame escape xfam: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
              (acquired.software
                ? " — accepted on a software adapter"
                : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
          );
        } else {
          const gap = Math.abs(
            (row.sanityGpuHitRate ?? 0) - (row.sanityCpuHitRate ?? 0),
          );
          if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
            if (acquired.software) {
              results.notes.push(
                `compute frame escape xfam: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
              );
            } else {
              frameFailed = true;
              results.notes.push(
                `compute frame escape xfam: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
              );
            }
          }
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrameEscapeXfam = { skipped: describeError(e) };
        results.notes.push(`compute frame escape xfam: ${describeError(e)}`);
      }
    }
    render();

    // Stage B2: leg B over the ifs4 class — TWO frames on
    // one PRODUCTION renderer (the second at a different view4: the
    // per-frame repack proof). Gates mirror the escape leg's — zero hits
    // on a real adapter, truncation skips the band, the rate band
    // otherwise — plus the completed-empty-vs-CPU-hits clause (see
    // SurfaceDeResults.computeFrame4's doc: the kaleido slice's correct
    // rates are sparse, so the band alone can't tell broken-empty from
    // correct-sparse). The runner's stdout printer predates
    // computeFrame4, so each frame's numbers also land in `notes` in the
    // frame-row voice.
    const aff4Sys = affine4Systems.find((s) => s.name === "aff4Kaleido");
    if (!aff4Sys) {
      results.computeFrame4 = {
        skipped: "aff4Kaleido did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrame4Leg(
          aff4Sys,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrame4 = row;
        const frames = [
          {
            label: "compute frame ifs4",
            wallMs: row.wallMs,
            gpuMs: row.gpuMs,
            passes: row.passes,
            truncated: row.truncated,
            counts: row.counts,
            gpuRate: row.sanityGpuHitRate ?? 0,
            cpuRate: row.sanityCpuHitRate ?? 0,
          },
          ...(row.view2
            ? [
                {
                  label: "compute frame ifs4 view2",
                  wallMs: row.view2.wallMs,
                  gpuMs: row.view2.gpuMs,
                  passes: row.view2.passes,
                  truncated: row.view2.truncated,
                  counts: row.view2.counts,
                  gpuRate: row.view2.sanityGpuHitRate,
                  cpuRate: row.view2.sanityCpuHitRate,
                },
              ]
            : []),
        ];
        for (const fr of frames) {
          results.notes.push(
            `${fr.label} ${row.width}x${row.height}: wall=${fr.wallMs.toFixed(0)}ms ` +
              `gpu=${fr.gpuMs.toFixed(0)}ms passes=${String(fr.passes)} ` +
              `hit=${String(fr.counts.hit)} miss=${String(fr.counts.miss)} ` +
              `exh=${String(fr.counts.exhausted)} active=${String(fr.counts.active)} ` +
              `rate gpu=${fr.gpuRate.toFixed(3)} cpu=${fr.cpuRate.toFixed(3)}` +
              `${fr.truncated ? " TRUNCATED" : ""}`,
          );
          if (fr.counts.hit === 0 && !acquired.software) {
            frameFailed = true;
            results.notes.push(
              `${fr.label}: zero hit rays on a real adapter — failing the leg`,
            );
          }
          if (fr.truncated) {
            results.notes.push(
              `${fr.label}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
            );
          } else {
            if (fr.counts.hit === 0 && fr.cpuRate > 0) {
              frameFailed = true;
              results.notes.push(
                `${fr.label}: completed with zero hit rays while the CPU sanity march hit ` +
                  `(rate ${fr.cpuRate.toFixed(3)}) — deterministic breakage, failing the leg on any adapter`,
              );
            }
            const gap = Math.abs(fr.gpuRate - fr.cpuRate);
            if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
              if (acquired.software) {
                results.notes.push(
                  `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                );
              } else {
                frameFailed = true;
                results.notes.push(
                  `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                );
              }
            }
          }
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrame4 = { skipped: describeError(e) };
        results.notes.push(`compute frame ifs4: ${describeError(e)}`);
      }
    }
    render();

    // The fold4 twin of the leg above — the SAME
    // runSurfaceComputeFrame4Leg body, on the fold4Slab fixture instead
    // of aff4Kaleido. SurfaceComputeRenderer.create routes an ifs4
    // target whose DE carries fold maps to core:"fold4" on its own
    // (deHasFolds4, surface-compute-plan.ts), so nothing here duplicates the
    // leg's create/frame protocol — only this invocation block, mirroring
    // how computeFrame/computeFrameLens already share one leg function
    // with per-system invocation blocks. Same gates as the leg above.
    // fold4Slab over fold4Boxfold deliberately: the boxfold pair's M4
    // view slices EMPTY at this leg's raster (measured — GPU and CPU
    // agreed on zero hits, pinning only the pipeline path), while the
    // slab view's ±0.1R capture renders dense hits, so this leg
    // exercises the shade batches AND the production slab-pipeline
    // selection (runFrame picks the slab pair off the live
    // sliceHalfW > 0) in one frame.
    const fold4Sys = fold4Systems.find((s) => s.name === "fold4Slab");
    if (!fold4Sys) {
      results.computeFrame4Fold = {
        skipped: "fold4Slab did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFrame4Leg(
          fold4Sys,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFrame4Fold = row;
        const frames = [
          {
            label: "compute frame fold4",
            wallMs: row.wallMs,
            gpuMs: row.gpuMs,
            passes: row.passes,
            truncated: row.truncated,
            counts: row.counts,
            gpuRate: row.sanityGpuHitRate ?? 0,
            cpuRate: row.sanityCpuHitRate ?? 0,
          },
          ...(row.view2
            ? [
                {
                  label: "compute frame fold4 view2",
                  wallMs: row.view2.wallMs,
                  gpuMs: row.view2.gpuMs,
                  passes: row.view2.passes,
                  truncated: row.view2.truncated,
                  counts: row.view2.counts,
                  gpuRate: row.view2.sanityGpuHitRate,
                  cpuRate: row.view2.sanityCpuHitRate,
                },
              ]
            : []),
        ];
        for (const fr of frames) {
          results.notes.push(
            `${fr.label} ${row.width}x${row.height}: wall=${fr.wallMs.toFixed(0)}ms ` +
              `gpu=${fr.gpuMs.toFixed(0)}ms passes=${String(fr.passes)} ` +
              `hit=${String(fr.counts.hit)} miss=${String(fr.counts.miss)} ` +
              `exh=${String(fr.counts.exhausted)} active=${String(fr.counts.active)} ` +
              `rate gpu=${fr.gpuRate.toFixed(3)} cpu=${fr.cpuRate.toFixed(3)}` +
              `${fr.truncated ? " TRUNCATED" : ""}`,
          );
          // Unlike the aff4Kaleido block above — whose two views were
          // AUTHORED to hit, so any zero-hit real-adapter frame is
          // breakage — this fixture's view2 hyperplane legitimately
          // misses the attractor (deliberate: a completed empty frame
          // the CPU sanity march ALSO reads empty pins the noslab
          // pair's emptiness agreement). The zero-hit clause therefore
          // defers to the CPU march on completed frames — the
          // completed-empty-vs-CPU-hits clause below is the authority —
          // and fails only truncated zero-hit frames, where agreement
          // cannot be read.
          if (fr.counts.hit === 0 && !acquired.software && fr.truncated) {
            frameFailed = true;
            results.notes.push(
              `${fr.label}: zero hit rays in a truncated real-adapter frame — failing the leg`,
            );
          }
          if (fr.truncated) {
            results.notes.push(
              `${fr.label}: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
                (acquired.software
                  ? " — accepted on a software adapter"
                  : " — informational (only hit=0 or a null frame gate; the rate-band check is skipped while truncated)"),
            );
          } else {
            if (fr.counts.hit === 0 && fr.cpuRate > 0) {
              frameFailed = true;
              results.notes.push(
                `${fr.label}: completed with zero hit rays while the CPU sanity march hit ` +
                  `(rate ${fr.cpuRate.toFixed(3)}) — deterministic breakage, failing the leg on any adapter`,
              );
            }
            const gap = Math.abs(fr.gpuRate - fr.cpuRate);
            if (gap > SURFACE_SANITY_HIT_RATE_TOL) {
              if (acquired.software) {
                results.notes.push(
                  `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
                );
              } else {
                frameFailed = true;
                results.notes.push(
                  `${fr.label}: hit-rate gap ${gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
                );
              }
            }
          }
        }
      } catch (e) {
        frameFailed = true;
        results.computeFrame4Fold = { skipped: describeError(e) };
        results.notes.push(`compute frame fold4: ${describeError(e)}`);
      }
    }
    render();
  }

  // ----- Opt-in GROUND-PLANE frame leg ---------------------------------
  // Off by default (`config.planeFrame`, `surfacePlaneFrame=1`) and
  // silent when not requested — the aff4 sweep's opt-in shape, for the
  // same reason: it is extra end-to-end work layered on a section that
  // already renders five frames, and nothing else here needs a floor.
  // When it DOES run it gates exactly like its escape sibling (zero hits
  // on a real adapter; both rate bands on an untruncated frame), and its
  // numbers also land in `notes` in the frame-row voice, since the
  // headless runner's stdout printer does not know this row.
  if (config.planeFrame) {
    // affineTetra — the cheapest 3D core, ball at the origin under the
    // pose's raised camera (see the leg's doc for the full argument).
    const planeSys = systems.find((s) => s.name === "affineTetra");
    if (!planeSys) {
      results.computeFramePlane = {
        skipped: "affineTetra did not build (see notes)",
      };
    } else {
      try {
        const row = await runSurfaceComputeFramePlaneLeg(
          planeSys,
          acquired.software,
          dom,
          status,
          activity,
        );
        results.computeFramePlane = row;
        results.notes.push(
          `compute frame plane ${row.system} ${row.width}x${row.height}: ` +
            `wall=${row.wallMs.toFixed(0)}ms gpu=${row.gpuMs.toFixed(0)}ms ` +
            `passes=${String(row.passes)} hit=${String(row.counts.hit)} ` +
            `plane=${String(row.counts.plane)} miss=${String(row.counts.miss)} ` +
            `exhausted=${String(row.counts.exhausted)} ` +
            `hitRate=${row.sanityGpuHitRate.toFixed(3)}/${row.sanityCpuHitRate.toFixed(3)} ` +
            `planeRate=${row.sanityGpuPlaneRate.toFixed(3)}/${row.sanityCpuPlaneRate.toFixed(3)} ` +
            `(gpu/cpu over ${String(row.sanitySamples)} sanity rays)` +
            (row.truncated ? " TRUNCATED" : ""),
        );
        if (row.counts.hit === 0 && !acquired.software) {
          frameFailed = true;
          results.notes.push(
            "compute frame plane: zero hit rays on a real adapter — failing the leg",
          );
        }
        if (row.truncated) {
          // A truncated frame leaves rays `active` — unresolved to any
          // terminal status — so neither its hit rate nor its plane rate
          // is comparable to the always-complete CPU sample, and a zero
          // plane tally could be simple incompleteness. Every geometry
          // check below is skipped, the timing legs'
          // `sanity = "skipped (truncated)"` convention.
          results.notes.push(
            `compute frame plane: truncated at its ${acquired.software ? SURFACE_FRAME_BUDGET_SW_MS : SURFACE_FRAME_BUDGET_MS}ms budget` +
              (acquired.software
                ? " — accepted on a software adapter"
                : " — informational (the rate-band checks are skipped while truncated)"),
          );
        } else {
          // A COMPLETED frame with no PLANE rays at all never exercised
          // the status this leg exists for — vacuous rather than slow, so
          // unlike the rate bands it fails on EVERY adapter
          // ({@link SurfaceDeResults.computeFrame4}'s
          // completed-empty-vs-CPU-hits clause, one status over). Guarded
          // on the CPU march finding some, so it can never fire on a pose
          // that legitimately has no floor in frame.
          if (row.counts.plane === 0 && row.sanityCpuPlaneRate > 0) {
            frameFailed = true;
            results.notes.push(
              "compute frame plane: zero PLANE rays on a completed frame while the CPU sanity march found some — failing the leg",
            );
          }
          // Same band for both rates, and the same
          // software-is-informational split as the escape leg's (see the
          // leg's doc for why one constant covers hit and plane alike).
          for (const rate of [
            {
              label: "hit",
              gap: Math.abs(row.sanityGpuHitRate - row.sanityCpuHitRate),
            },
            {
              label: "plane",
              gap: Math.abs(row.sanityGpuPlaneRate - row.sanityCpuPlaneRate),
            },
          ]) {
            if (rate.gap <= SURFACE_SANITY_HIT_RATE_TOL) continue;
            if (acquired.software) {
              results.notes.push(
                `compute frame plane: ${rate.label}-rate gap ${rate.gap.toFixed(3)} vs the CPU sanity march — informational on a software adapter`,
              );
            } else {
              frameFailed = true;
              results.notes.push(
                `compute frame plane: ${rate.label}-rate gap ${rate.gap.toFixed(3)} vs the CPU sanity march exceeds ${String(SURFACE_SANITY_HIT_RATE_TOL)} — failing the leg`,
              );
            }
          }
        }
      } catch (e) {
        frameFailed = true;
        results.computeFramePlane = { skipped: describeError(e) };
        results.notes.push(`compute frame plane: ${describeError(e)}`);
      }
    }
    render();
  }

  results.computeFrameSwirl = [];
  for (const sys of swirlSystems) {
    const frameSys =
      sys.name === "lensSwirlPostOverAffine"
        ? {
            name: "lensSwirlPostOverAffineBalloonMild",
            transforms: sys.transforms,
            de: buildSurfaceDE(sys.transforms, surfaceLensSwirlBalloonFinal()),
          }
        : sys;
    try {
      const row = await runSurfaceComputeFrameLeg(
        frameSys,
        acquired.software,
        dom,
        status,
        activity,
        {
          canvasLabel: `frame-swirl-${frameSys.name}`,
          label: `swirl ${frameSys.name} + Balloon + wood`,
          smallRaster: true,
          deterministic: true,
          cpuSanity: true,
          balloonR: 1.6,
          pattern: true,
        },
      );
      results.computeFrameSwirl.push({ ...row, system: frameSys.name });
      results.notes.push(
        `compute frame swirl ${frameSys.name}: passes=${String(row.passes)} hit=${String(row.counts.hit)} miss=${String(row.counts.miss)} exhausted=${String(row.counts.exhausted)} active=${String(row.counts.active)} truncated=${String(row.truncated)} sampleMismatch=${String(row.sanityMismatchRate)}`,
      );
      if (
        row.passes === 0 ||
        row.counts.hit === 0 ||
        (!acquired.software &&
          (row.truncated ||
            row.counts.active > 0 ||
            row.counts.exhausted > 0 ||
            row.counts.miss === 0 ||
            (row.sanityMismatchRate ?? 1) > SURFACE_SANITY_HIT_RATE_TOL))
      ) {
        frameFailed = true;
        results.notes.push(
          `compute frame swirl ${frameSys.name}: requires live hit shading on every adapter, and a completed mixed frame within the existing CPU sanity band on real hardware`,
        );
      }
    } catch (e) {
      frameFailed = true;
      results.notes.push(
        `compute frame swirl ${frameSys.name}: ${describeError(e)}`,
      );
    }
    render();
  }

  results.computeFrameFiniteBalloon = [];
  for (const { sys, tiling, balloonR, pose } of finiteBalloonFrames) {
    try {
      const row = await runSurfaceComputeFrameLeg(
        sys,
        acquired.software,
        dom,
        status,
        activity,
        {
          canvasLabel: `frame-finite-balloon-${sys.name}`,
          label: `finite tiling + Balloon ${sys.name}`,
          smallRaster: true,
          deterministic: true,
          cpuSanity: true,
          balloonR,
          tiling,
          pose,
          pattern: true,
        },
      );
      results.computeFrameFiniteBalloon.push({ ...row, system: sys.name });
      results.notes.push(
        `compute frame finite Balloon ${sys.name}: passes=${row.passes} hit=${row.counts.hit} miss=${row.counts.miss} exhausted=${row.counts.exhausted} active=${row.counts.active} truncated=${row.truncated} sampleMismatch=${String(row.sanityMismatchRate)}`,
      );
      if (
        row.passes === 0 ||
        row.counts.hit === 0 ||
        row.truncated ||
        row.counts.active > 0 ||
        row.counts.exhausted > 0 ||
        row.counts.miss === 0 ||
        (row.sanityMismatchRate ?? 1) > SURFACE_SANITY_HIT_RATE_TOL
      )
        frameFailed = true;
    } catch (e) {
      frameFailed = true;
      results.notes.push(
        `compute frame finite Balloon ${sys.name}: ${describeError(e)}`,
      );
    }
    render();
  }

  await canaryCheck("the compute-frame legs");
  return frameFailed;
}
