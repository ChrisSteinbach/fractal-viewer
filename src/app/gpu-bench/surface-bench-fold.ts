import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import {
  buildSurfacePipeline,
  ensureSurfaceEvalBuffers,
  runSurfaceEvalDispatch,
  type SurfaceSystemState,
} from "./surface-device";
import { describeError } from "./page";
import { compareSurfaceAgreement } from "./surface-compare";
import type { SurfaceKernelConfig } from "./surface-rows";
import type { SurfaceAgreementContext } from "./surface-bench-context";

export async function runFoldAgreement(
  context: SurfaceAgreementContext,
  {
    foldSystems,
    evalConfigs,
  }: { foldSystems: SurfaceSystemState[]; evalConfigs: SurfaceKernelConfig[] },
): Promise<Map<string, Float32Array>> {
  const {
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
  } = context;

  // ----- Agreement protocol (the correctness pin — always runs) -----
  const gpuByKey = new Map<string, Float32Array>();
  for (const cfg of evalConfigs) {
    const label = configLabel(cfg);
    const bytes = workgroupBytesFor(cfg);
    if (bytes > device.limits.maxComputeWorkgroupStorageSize) {
      results.notes.push(
        `agreement ${label}: skipped — needs ${bytes} workgroup bytes, ` +
          `device grants ${device.limits.maxComputeWorkgroupStorageSize}`,
      );
      render();
      continue;
    }
    status(`agreement: compiling ${label}…`);
    activity.setState("gpu", `Surface DE agreement — ${label}`);
    let pipeline: GPUComputePipeline;
    try {
      const code = surfaceDeKernelWgsl({
        mode: "eval",
        width: cfg.width,
        workgroupSize: cfg.wg,
        sharedFrontier: cfg.variant === "shared",
        bnbStage2: cfg.stage2,
      });
      ({ pipeline } = await buildSurfacePipeline(
        device,
        pipelineLayout,
        code,
        "evalQueries",
        `surface-de eval ${label}`,
      ));
    } catch (e) {
      failures.compileFailed = true;
      results.notes.push(`agreement ${label}: ${describeError(e)}`);
      render();
      continue;
    }
    for (const sys of foldSystems) {
      status(`agreement: ${label} × ${sys.name}…`);
      await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
      const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
      gpuByKey.set(
        `${sys.name}|${cfg.variant}|${cfg.width}|${String(cfg.stage2)}`,
        gpu,
      );
      results.agreement.push(compareSurfaceAgreement(sys, cfg, gpu));
      render();
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  }

  await canaryCheck("the fold agreement leg");
  return gpuByKey;
}
