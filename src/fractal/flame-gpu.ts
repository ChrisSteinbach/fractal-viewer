/**
 * The WebGPU flame-accumulation backend's PURE side, and its public door: the
 * 3D WGSL kernel is composed here from its stage modules
 * (`flame-gpu-wgsl-*.ts`), beside its point-tiling specialization. The
 * byte-layout contracts (`flame-gpu-wire.ts`), the packing/planning functions
 * that turn a plain-object system into the kernel's flat GPU buffers
 * (`flame-gpu-pack.ts`, `-lanes.ts`, `-emitters.ts`), the readback converters
 * (`-histogram.ts`) and the two display kernels (`-downsample.ts`,
 * `-adaptive.ts`) are their own modules, re-exported here.
 *
 * All of them are dependency-free and browser-free — plain
 * data in, plain data out — so the layout rules, weight tables, chain
 * seeding, dispatch planning, and histogram conversion are all
 * Vitest-testable (`flame-gpu.test.ts`), exactly like the rest of
 * `src/fractal/`. The one thing that cannot run under Vitest is the WGSL
 * string itself; it is pinned instead by the statistical agreement harness
 * (`src/app/gpu-bench/`, the accumulation spike's equal-N methodology)
 * against `accumulateFlame`, this kernel's line-for-line CPU reference.
 *
 * The kernel is that spike's kernel, productionized. For the blend-less
 * systems that can reach a render worker (see {@link packGpuSystem}'s weight
 * note), parity with `accumulateFlame` (see that function and
 * `chaos-game.ts`'s `stepOrbit`):
 * same uniform/weighted transform pick (lower-bound binary search over
 * cumulative weights) — and, one layer over it, the same graph-directed
 * selection (`pickIndex`'s chi path: the prevBase row draw over
 * `buildChaosSelection`'s own transferred tables, the escape/entry re-fuse,
 * and the `CHAOS_SUB_ORBIT_POINTS` sub-orbit re-fuse, each chain carrying
 * its own selection state exactly as the CPU's histogram carries
 * `orbitPrevBase`/`orbitChaosLeft`) — same affine → blended-variations →
 * symmetry
 * post-rotation step, same escape-reseed limit (written NaN-robustly for
 * f32: WGSL comparisons with NaN are false, so `!(all inside)` catches NaN
 * and ±inf alike), same final-transform adopt-only-if-finite lens, same
 * flam3 color-coordinate walk (its per-map palette slot and blend
 * speed ride the SLOT, resolved host-side by {@link packGpuSystem} through
 * the very same `derivedColorIndex`/`DEFAULT_COLOR_SPEED` `prepareChaosGame`
 * resolves the CPU oracle's with), same NDC → pixel bucketing. Deliberate
 * differences, measured and accepted in the spike's go/no-go
 * (`docs/flame-gpu-accumulation-spike.md`): f32 arithmetic instead of f64,
 * and many independent PCG32 chains instead of one mulberry32 orbit — each
 * chain on its own PCG stream (a per-chain odd increment), so
 * distinct chains walk distinct full-period LCG cycles rather than
 * phase-shifted copies of one shared cycle. The output is a statistically
 * indistinguishable render of the same attractor, not a byte-identical one.
 *
 * **Balloon echo.** When the optional echo block is present, every plotted
 * point is sphere-inverted and deposited once more into this SAME histogram;
 * the normal and echo splats therefore share one density field and one tone
 * map. There is deliberately NO conformal-magnification correction here: a
 * histogram measures density directly, so the changing spacing between
 * inverted samples already is the magnification effect. Nor is there a
 * radial fade: the frozen camera rejects an inversion outside its frustum,
 * and rejected points cannot change that already-frozen frame. Tint is
 * applied only to the echo's color before its second deposit. With no echo
 * block, the uniform weight is zero and the old one-splat path is the exact
 * specialization (the x256 base scale divides out losslessly).
 *
 * Two production changes over the spike kernel:
 *
 * - **64-bit histogram counters.** The spike's single-u32 buckets overflow
 *   a hot bucket's fixed-point color at 2^32/256 ≈ 16.7 M hits — about
 *   three SECONDS of accumulation on a discrete GPU (measured 10 G iter/s
 *   on an RX 7900 XTX). Every channel is now an emulated-u64 lo/hi pair:
 *   `addU64` detects lo-word wraparound via `atomicAdd`'s returned old
 *   value and carries into the hi word (integer atomics commute, so this
 *   is exact regardless of scheduling). A bucket is 8 u32s — 32 bytes,
 *   exactly `flame-accum-budget.ts`'s `BYTES_PER_ACCUM_BUCKET`, so the
 *   device-aware accumulation budget transfers to VRAM unchanged.
 * - **Sparse variation lanes.** The spike's 4 lanes would have forced a
 *   silent CPU fallback for variation-heavy systems. The slot first grew
 *   one (type, weight) lane PER {@link VariationType} (25, with type-indexed
 *   parameter blocks), which could not scale to flam3's 99 variations and
 *   their parameters. Slots now carry {@link MAX_SLOT_LANES} sparse
 *   (type | paramOffset << 16, weight) lanes over the ACTIVE entries plus a
 *   {@link MAX_SLOT_PARAM_FLOATS}-float per-slot parameter pool, both sized
 *   from the measured Electric Sheep corpus and appended past the frozen
 *   legacy struct. A list past either bound is found before backend choice
 *   by {@link findSlotCapacityOverflow} and renders on the CPU, disclosed.
 */
import { WARMUP_ITERATIONS } from "./chaos-game";
import { WEIGHT_FIXED_POINT_SCALE } from "./flame-gpu-wire";
import {
  EMITTER_WGSL_NOTES_3D,
  emitterSamplingWgsl,
} from "./flame-gpu-wgsl-emitters";
import { FLAME_GPU_ACCUMULATE_WGSL } from "./flame-gpu-wgsl-accumulate";
import { FLAME_GPU_PRELUDE_WGSL } from "./flame-gpu-wgsl-prelude";
import { LANE_HELPERS_WGSL } from "./flame-gpu-wgsl-shared";
import { FLAME_GPU_SLOT_WGSL } from "./flame-gpu-wgsl-slot";
import { FLAME_GPU_VARIATIONS_WGSL } from "./flame-gpu-wgsl-variations";
import { FLAME_GPU_WARPS_WGSL } from "./flame-gpu-wgsl-warps";

export {
  BYTES_PER_GPU_BUCKET,
  CHAIN_STRIDE_BYTES,
  COLORS_BYTES,
  COLOR_FIXED_POINT_SCALE,
  EMITTER_OVERLAP_ATTEMPTS,
  EMITTER_PART_STRIDE_BYTES,
  HIST_U32_PER_BUCKET,
  KERNEL_VARIATION_INDEX,
  MAX_SLOT_LANES,
  MAX_SLOT_PARAM_FLOATS,
  PARAMS_BYTES,
  PARAMS_ITERS_OFFSET_BYTES,
  SLOT_STRIDE_BYTES,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./flame-gpu-wire";
export {
  FlameGpuSlotCapacityError,
  findSlotCapacityOverflow,
  packVariations,
  slotLaneDemand,
  slotLaneDemandFits,
  variationLaneParams,
  writeSlotLanes,
} from "./flame-gpu-lanes";
export type {
  PackedSlotLanes,
  SlotCapacityOverflow,
  SlotLaneDemand,
} from "./flame-gpu-lanes";
export {
  MAX_EMITTER_TRIANGLE_TABLE_BYTES,
  MAX_EMITTER_TRIANGLE_TABLE_FLOATS,
  buildGearTriangleTable,
  buildMeshTriangleTable,
  createGearTableBuilder,
  emitterPartWeight,
  finishGearTableBuilder,
  writeEmitterPart,
} from "./flame-gpu-emitters";
export type { GearTableBuilder, GearTableRegion } from "./flame-gpu-emitters";
export {
  packChaosRowsTable,
  packGpuChains,
  packGpuColorLUT,
  packGpuParams,
  packGpuSystem,
  planGpuDispatches,
  writeColorEntry,
} from "./flame-gpu-pack";
export type {
  GpuDispatchPlan,
  GpuFlameBalloonEchoFields,
  GpuFlameSystemSpec,
  GpuParamsFields,
  PackedGpuSystem,
} from "./flame-gpu-pack";
export {
  convertGpuDisplayHistogram,
  convertGpuHistogram,
} from "./flame-gpu-histogram";
export {
  DOWNSAMPLE_PARAMS_BYTES,
  DOWNSAMPLE_WORKGROUP_SIZE,
  FLAME_GPU_DOWNSAMPLE_WGSL,
  packGpuDownsample,
} from "./flame-gpu-downsample";
export type { PackedGpuDownsample } from "./flame-gpu-downsample";
export {
  ADAPTIVE_CLASS_U32S,
  ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
  ADAPTIVE_PARAMS_BYTES,
  ADAPTIVE_SCAN_WORKGROUP_SIZE,
  ADAPTIVE_WORKGROUP_SIZE,
  FLAME_GPU_ADAPTIVE_WGSL,
  packGpuAdaptive,
} from "./flame-gpu-adaptive";
export type { PackedGpuAdaptive } from "./flame-gpu-adaptive";

/** The GPU counterpart of `chaos-game.ts`'s WARMUP_ITERATIONS semantics:
 * every chain runs this many unrecorded steps (the PLOT=false pipeline)
 * once per accumulation, so recording starts on the attractor — and, since
 * the chi lift, the same constant is the per-chain re-fuse warm-up length
 * interpolated into the kernel below. Same constant, per chain instead of
 * per orbit. */
export { WARMUP_ITERATIONS };

export const FLAME_GPU_KERNEL_WGSL =
  FLAME_GPU_PRELUDE_WGSL +
  emitterSamplingWgsl(EMITTER_WGSL_NOTES_3D) +
  LANE_HELPERS_WGSL +
  FLAME_GPU_VARIATIONS_WGSL +
  FLAME_GPU_WARPS_WGSL +
  FLAME_GPU_SLOT_WGSL +
  FLAME_GPU_ACCUMULATE_WGSL;

/** Build the active point-tiling specialization without changing the
 * historical exported kernel. The backend calls this only when it also
 * installs the binding-7 plan tail and binding-8 chain-state buffer; absent
 * tiling continues to compile {@link FLAME_GPU_KERNEL_WGSL} literally. */
export function buildFlameGpuPointTilingKernel(
  pointTilingWgsl: string,
): string {
  const bindingMarker =
    "@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;";
  const plotStartMarker = "      var ci = baseIdx;";
  const echoStartMarker = "      if (params.echoWeight > 0.0) {";
  const plotEndMarker = "    }\n  }\n\n  chains[chainIdx]";
  const bindingAt = FLAME_GPU_KERNEL_WGSL.indexOf(bindingMarker);
  const plotStart = FLAME_GPU_KERNEL_WGSL.indexOf(plotStartMarker);
  const plotEnd = FLAME_GPU_KERNEL_WGSL.indexOf(plotEndMarker, plotStart);
  const echoStart = FLAME_GPU_KERNEL_WGSL.indexOf(echoStartMarker, plotStart);
  if (
    bindingAt < 0 ||
    plotStart < 0 ||
    echoStart < plotStart ||
    plotEnd < echoStart ||
    FLAME_GPU_KERNEL_WGSL.indexOf(echoStartMarker, echoStart + 1) >= 0
  ) {
    throw new Error("3D Flame point-tiling kernel markers drifted");
  }
  // Reuse the historical echo body verbatim apart from its source and
  // multiplicity. The absent-tiling export and its frozen wire stay exact,
  // while both paths keep one definition of inversion, LUT and tint.
  const tiledEcho = FLAME_GPU_KERNEL_WGSL.slice(echoStart, plotEnd)
    .replace(/\bpp\b/g, "pointTilingImage.point.xyz")
    .replace(
      "params.echoWeight *",
      "pointTilingImage.weight * params.echoWeight *",
    )
    .replace(/^ {6}/gm, "          ");
  const withBinding =
    FLAME_GPU_KERNEL_WGSL.slice(0, bindingAt + bindingMarker.length) +
    "\n" +
    pointTilingWgsl +
    FLAME_GPU_KERNEL_WGSL.slice(bindingAt + bindingMarker.length);
  const inserted = withBinding.length - FLAME_GPU_KERNEL_WGSL.length;
  const activePlot = /* wgsl */ `      var ci = baseIdx;
      if (params.colorMode == 1u) {
        ci = min(u32(plotColor * 256.0), 255u);
      }
      let rgb = colors[ci].xyz;
      let pointTilingState = &pointTilingStates[chainIdx];
      let pointTilingAttempt = pointTilingBegin(
        vec4f(pp, 0.0), pointTilingState, chainIdx,
      );
      for (var pointTilingSample = 0u;
        pointTilingSample < pointTilingAttempt.selected;
        pointTilingSample++) {
        let pointTilingImage = pointTilingImageAt(
          vec4f(pp, 0.0), pointTilingAttempt, pointTilingSample,
        );
        if (pointTilingImage.emitted == 1u) {
          let pointTilingWeightFix = u32(round(
            pointTilingImage.weight * plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0,
          ));
          depositPoint(pointTilingImage.point.xyz, rgb, pointTilingWeightFix);
${tiledEcho}
          pointTilingRecordEmitted(pointTilingState);
        }
      }
`;
  return (
    withBinding.slice(0, plotStart + inserted) +
    activePlot +
    withBinding.slice(plotEnd + inserted)
  );
}
