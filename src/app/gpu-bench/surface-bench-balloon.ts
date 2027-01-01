import type { SurfaceKernelConfig } from "./surface-rows";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  ensureSurfaceEvalBuffers,
  createSurfaceBuffer,
  runSurfaceEvalDispatch,
  type SurfaceSystemState,
  type SurfaceMarchSystem,
} from "./surface-device";
import { surfaceWgFor } from "./surface-config";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { balloonBall, buildBalloon } from "../../bounds/balloon-ball";
import { BALLOON_FAR_CAP_RHO } from "../../shape/balloon";
import {
  estimateDistance,
  estimateDistanceRefined,
} from "../../distance/surface-de";
import { estimateBalloonDistance } from "../../distance/balloon-de";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { compareSurfaceAgreement } from "./surface-compare";
import { describeError } from "./page";
import { runSurfaceSwirlBalloonEvalLeg } from "./surface-tiling-legs";
import { lens4ExcludedCap } from "./surface-caps";
import type { SurfaceAgreementContext } from "./surface-bench-context";

export async function runBalloonAgreement(
  context: SurfaceAgreementContext,
  {
    systems,
    swirlSystems,
  }: { systems: SurfaceSystemState[]; swirlSystems: SurfaceMarchSystem[] },
): Promise<void> {
  const {
    config,
    activity,
    results,
    render,
    status,
    device,
    bindGroupLayout,
    pipelineLayout,
    configLabel,
    canaryCheck,
    failures,
  } = context;

  // ----- balloonEval: the inverted-union eval leg — GATING -----
  // Three systems — the affine default, one fold system, the pure-fold
  // lens archetype — x the balloon spike's two R regimes (0.35 early /
  // 1.6 rest). Each pipeline compiles the system's OWN core+lens
  // with `balloon: true`; the params pack `buildBalloon`'s numbers as
  // the third argument (the oracle link), and the CPU oracle is
  // `estimateBalloonDistance` over the same core-routed estimator the
  // plain rows pinned. Same tolerance, fail=0 expected: both terms are
  // certified descents the kernels already mirror — the wrapper adds
  // ~3 flops. Rows gate through the standard agreement machinery.
  const balloonEvalSystems = systems.filter((s) =>
    ["affineTetra", "foldSpherefoldPair", "lensBoxfoldPostOverAffine"].includes(
      s.name,
    ),
  );
  for (const sys of balloonEvalSystems) {
    for (const rMult of [0.35, 1.6]) {
      const cfg: SurfaceKernelConfig = {
        core: sys.core,
        variant: "private",
        width:
          sys.core === "fold"
            ? SURFACE_FOLD_BEAM_WIDTH
            : SURFACE_AFFINE_LADDER_WIDTH,
        stage2: false,
        wg: surfaceWgFor(config, "private"),
      };
      const label = `balloon@R${String(rMult)} ${configLabel(cfg)}`;
      status(`agreement: compiling ${label} (${sys.name})…`);
      activity.setState("gpu", `Surface DE agreement — ${label}`);
      let balloonParams: GPUBuffer | null = null;
      try {
        const code = surfaceDeKernelWgsl({
          mode: "eval",
          core: sys.core,
          lens: sys.de.foldFinal !== null,
          lensPost: (sys.de.foldFinal?.postInvM ?? null) !== null,
          balloon: true,
          width: cfg.width,
          workgroupSize: cfg.wg,
          sharedFrontier: false,
          bnbStage2: false,
        });
        const { pipeline } = await buildSurfacePipeline(
          device,
          pipelineLayout,
          code,
          "evalQueries",
          `surface-de eval ${label} ${sys.name}`,
        );
        status(`agreement: ${label} × ${sys.name}…`);
        const ball = balloonBall(sys.de);
        const b = buildBalloon(sys.de, rMult);
        const balloon = {
          center: b.center,
          rho: b.rho,
          R: b.R,
          far: BALLOON_FAR_CAP_RHO * ball.radius,
        };
        const fn =
          sys.core === "fold" ? estimateDistance : estimateDistanceRefined;
        const cpu = sys.queries.map(
          (q) => estimateBalloonDistance(fn, sys.de, b, q, 0, 0).d,
        );
        // The shared query/maps/output buffers, with a balloon-block
        // params buffer (304 bytes) swapped into a leg-local bind group.
        const bufs = await ensureSurfaceEvalBuffers(
          device,
          bindGroupLayout,
          sys,
        );
        const paramsData = packSurfaceGpuParams(
          sys.de,
          { itemCount: sys.queries.length, cutoff: 0, footprint: 0 },
          balloon,
        );
        balloonParams = await createSurfaceBuffer(
          device,
          `surface-de balloon params ${sys.name}`,
          paramsData.byteLength,
          GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        );
        device.queue.writeBuffer(balloonParams, 0, paramsData);
        const bindGroup = device.createBindGroup({
          label: `surface-de balloon bind group ${sys.name}`,
          layout: bindGroupLayout,
          entries: [
            { binding: 0, resource: { buffer: balloonParams } },
            { binding: 1, resource: { buffer: bufs.maps } },
            { binding: 2, resource: { buffer: bufs.input } },
            { binding: 3, resource: { buffer: bufs.output } },
          ],
        });
        const gpu = await runSurfaceEvalDispatch(
          device,
          pipeline,
          {
            queries: sys.queries,
            buffers: {
              output: bufs.output,
              staging: bufs.staging,
              bindGroup,
            },
          },
          cfg.wg,
        );
        results.agreement.push(
          compareSurfaceAgreement(
            { ...sys, name: `balloon(${sys.name})@R${String(rMult)}`, cpu },
            cfg,
            gpu,
          ),
        );
      } catch (e) {
        failures.compileFailed = true;
        results.notes.push(
          `agreement ${label} ${sys.name}: ${describeError(e)}`,
        );
      } finally {
        balloonParams?.destroy();
      }
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  }

  for (const sys of swirlSystems) {
    for (const [rMult, evalStride] of [
      [0.35, false],
      [1.6, false],
      [0.35, true],
      [1.6, true],
    ] as const) {
      status(`agreement: swirl Balloon × ${sys.name}…`);
      activity.setState("gpu", `Swirl Balloon agreement — ${sys.name}`);
      try {
        const row = await runSurfaceSwirlBalloonEvalLeg(
          device,
          bindGroupLayout,
          sys,
          surfaceWgFor(config, "private"),
          rMult,
          evalStride,
        );
        results.agreement.push(row);
        results.notes.push(
          `swirl Balloon ${row.system}: shellQueries=${String(row.shellQueries)}/${String(row.n)}`,
        );
        if ((row.shellQueries ?? 0) === 0 || row.shellQueries === row.n) {
          failures.lens4GateFail = true;
          results.notes.push(
            `swirl Balloon ${row.system}: both union terms must win in the interleaved base/inverted query mix`,
          );
        }
        if ((row.excluded ?? 0) > lens4ExcludedCap(sys.name)) {
          failures.lens4GateFail = true;
          results.notes.push(
            `swirl Balloon ${sys.name}: excluded ${String(row.excluded)} queries exceeds the existing lens4 continuity cap`,
          );
        }
      } catch (e) {
        failures.compileFailed = true;
        results.notes.push(`swirl Balloon ${sys.name}: ${describeError(e)}`);
      }
      render();
    }
  }

  await canaryCheck("the balloonEval leg");
}
