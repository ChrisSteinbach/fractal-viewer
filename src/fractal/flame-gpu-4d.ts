/**
 * The 4D WebGPU flame-accumulation backend's PURE side, and its public door:
 * the 4D WGSL kernel is composed here from its stage modules
 * (`flame-gpu-4d-wgsl-*.ts`, with the dimension-free text in
 * `flame-gpu-wgsl-shared.ts` and `-emitters.ts`), beside its point-tiling
 * specialization. Its byte-layout contracts (`flame-gpu-4d-wire.ts`), the
 * packing functions that turn a plain-object 4D system into the kernel's flat
 * GPU buffers (`flame-gpu-4d-pack.ts`) and the readback converters
 * (`flame-gpu-histogram.ts`) are their own modules, re-exported here. The 4D
 * twin of `flame-gpu.ts`, in the house per-dimension style
 * (`chaos-game-4d.ts`, `flame-4d.ts`, `variations4.ts`): a dedicated,
 * hand-unrolled 4D path that mirrors the 3D module's SHAPE without
 * generalizing it — the genuinely dimension-free pieces ARE imported from
 * there (`WORKGROUP_SIZE`, the histogram bucket layout,
 * `KERNEL_VARIATION_INDEX`, `packVariations`, `writeColorEntry`,
 * `planGpuDispatches`), so the two kernels can never drift on those.
 *
 * All of them are dependency-free and browser-free — plain data
 * in, plain data out — so the layout rules, weight tables, chain seeding,
 * and histogram conversion are all Vitest-testable (`flame-gpu-4d.test.ts`).
 * The WGSL string itself cannot run under Vitest; it is pinned instead by
 * the statistical agreement harness (`src/app/gpu-bench/`, the same equal-N
 * methodology that pins the 3D kernel) against `accumulateFlame4`
 * (`flame-4d.ts`), this kernel's line-for-line CPU reference.
 *
 * For the blend-less systems that can reach a render worker (see
 * {@link packGpuSystem4}'s weight note), parity with `accumulateFlame4` (see
 * that function and `chaos-game-4d.ts`'s `stepOrbit4`): same
 * uniform/weighted transform pick — and the same graph-directed selection
 * one layer over it (`pickIndex4`'s chi path over `buildChaosSelection`'s
 * transferred tables, the escape/entry re-fuse and the sub-orbit re-fuse,
 * per chain — see the 3D kernel's chi note, whose conventions this module
 * takes verbatim) — same 4x4+t affine →
 * blended-`variations4` → kaleidoscope post-rotation step (the 4D
 * symmetry expansion `prepareChaosGame4` performs, packed here exactly as
 * `flame-gpu.ts` packs the 3D one: copy-major slots `k · baseTransformCount +
 * i`, each carrying its copy's 4x4 rotation and a `hasPost` flag), same
 * escape-reseed
 * limit over all four coordinates (NaN-robust for f32, like the 3D kernel),
 * same final-transform adopt-only-if-finite lens, same 20-coefficient
 * rotor+camera projection rows (`clipX`/`clipY`/`clipW`/`sRaw` — see
 * `project4.ts`'s `composeFlameProjection4`), same soft w-slice Gaussian
 * with the point-cloud ghost floor (0.06), same optional slice-relative
 * w-ramp recolor (an affine remap of `s` packed from
 * `project4.ts`'s `sliceColorRemap`, identity when off), the same structural
 * color walk over a per-slot palette index and blend speed (resolved
 * host-side by {@link packGpuSystem4} through `chaos-game.ts`'s
 * `derivedColorIndex`/`DEFAULT_COLOR_SPEED`, the very definitions
 * `prepareChaosGame4` resolves the CPU oracle's with), and the same four
 * `FourDRenderColor` flavors (`color.ts`). Deliberate differences are the
 * 3D kernel's own, unchanged: f32 arithmetic instead of f64, and many
 * independent PCG32 chains instead of one mulberry32 orbit (each on its own
 * per-chain stream — see the 3D kernel's pcgNext doc) —
 * statistically the same render, not a byte-identical one.
 *
 * The optional balloon follows the 4D Points arm's settled PROJECT THEN
 * INVERT semantic: evaluate the plotted 4D point through the frozen rotor to
 * the visible 3D point, sphere-invert that point, then pass the result through
 * the frozen camera. Projecting a 4D inversion would be a different object.
 * Like the 3D histogram twin, the echo is one extra weighted splat into the
 * SAME buckets, with echo-only tint, no radial fade, and deliberately no
 * conformal-magnification term — histogram density already measures how the
 * inversion spreads samples.
 *
 * **Weighted histogram mechanism.** `accumulateFlame4` adds a FRACTIONAL
 * slice weight per hit
 * (`sliceWeight` ∈ [0.06, 1] when the soft w-slice is on), but the GPU
 * histogram is integer (emulated-u64 atomics — WGSL has no f32 atomics).
 * Both dimensions now carry {@link WEIGHT_FIXED_POINT_SCALE} = 256 because
 * the 3D balloon echo is fractional too; here
 * `hits` buckets accumulate `round(weight * 256)` and color buckets
 * accumulate `rgbFixed * round(weight * 256)` (≤ 256 · 256 = 2^16 per add —
 * far inside u32), and {@link convertGpuHistogram4} divides both back out on
 * readback. Slice off ⇒ `weight = 1` ⇒ the factor is exactly 256 and the
 * quantization error is identically the 3D kernel's (≤ 1/512 per channel per
 * hit); slice on ⇒ the weight itself quantizes to 1/512 too — invisible
 * under the log-density tonemap, and pinned by the agreement harness.
 *
 * The progressive display downsample needs NO 4D variant:
 * `FLAME_GPU_DOWNSAMPLE_WGSL` (`flame-gpu-downsample.ts`) reads the same scaled 8-word
 * histogram layout in both dimensions. The dimension-named converter stays
 * as the public 4D seam even though its scale is now shared.
 */
import { POSITION_COLOR_OFFSET, POSITION_COLOR_SCALE } from "./color";
import { pointTilingGpuWgsl } from "./point-tiling-gpu";
import type { PackedGpuPointTiling } from "./point-tiling-gpu";
import {
  COLOR_FIXED_POINT_SCALE,
  WEIGHT_FIXED_POINT_SCALE,
} from "./flame-gpu-wire";
import {
  EMITTER_WGSL_NOTES_4D,
  emitterSamplingWgsl,
} from "./flame-gpu-wgsl-emitters";
import { LANE_HELPERS_WGSL } from "./flame-gpu-wgsl-shared";
import { FLAME_GPU_ACCUMULATE_4D_WGSL } from "./flame-gpu-4d-wgsl-accumulate";
import { FLAME_GPU_PRELUDE_4D_WGSL } from "./flame-gpu-4d-wgsl-prelude";
import { FLAME_GPU_SLOT_4D_WGSL } from "./flame-gpu-4d-wgsl-slot";
import { FLAME_GPU_VARIATIONS_4D_WGSL } from "./flame-gpu-4d-wgsl-variations";
import { FLAME_GPU_WARPS_4D_WGSL } from "./flame-gpu-4d-wgsl-warps";

/**
 * Fixed-point scale for the soft w-slice weight (see the module doc): the
 * kernel adds `round(weight * 256)` to `hits` and `rgbFixed * round(weight *
 * 256)` to each color channel, and {@link convertGpuHistogram4} divides both
 * back out. 256 quantizes the weight to ≤ 1/512 absolute error per hit —
 * the same bound the 3D kernel's color fixed point already carries.
 */
export { WEIGHT_FIXED_POINT_SCALE } from "./flame-gpu";
export {
  CHAIN4_STRIDE_BYTES,
  KERNEL_COLOR_KIND,
  PARAMS4_BYTES,
  PARAMS4_ITERS_OFFSET_BYTES,
  SLOT4_STRIDE_BYTES,
} from "./flame-gpu-4d-wire";
export {
  packGpuChains4,
  packGpuParams4,
  packGpuSystem4,
} from "./flame-gpu-4d-pack";
export type {
  GpuFlameSystemSpec4,
  GpuParams4Fields,
  PackedGpuSystem4,
} from "./flame-gpu-4d-pack";
export {
  convertGpuDisplayHistogram4,
  convertGpuHistogram4,
} from "./flame-gpu-histogram";

export const FLAME_GPU_KERNEL_4D_WGSL =
  FLAME_GPU_PRELUDE_4D_WGSL +
  emitterSamplingWgsl(EMITTER_WGSL_NOTES_4D) +
  LANE_HELPERS_WGSL +
  FLAME_GPU_VARIATIONS_4D_WGSL +
  FLAME_GPU_WARPS_4D_WGSL +
  FLAME_GPU_SLOT_4D_WGSL +
  FLAME_GPU_ACCUMULATE_4D_WGSL;

function uniqueKernelMarker(
  source: string,
  marker: string,
  label: string,
): number {
  const first = source.indexOf(marker);
  if (first < 0 || source.indexOf(marker, first + marker.length) >= 0) {
    throw new Error(`4D Flame point-tiling ${label} marker drifted`);
  }
  return first;
}

/** Build the active point-tiling specialization without changing the
 * historical exported kernel. The backend calls this only when it also
 * installs the binding-7 plan tail and binding-8 chain-state buffer; absent
 * tiling continues to compile {@link FLAME_GPU_KERNEL_4D_WGSL} literally. */
export function buildFlameGpuPointTilingKernel4(
  packed: PackedGpuPointTiling,
): string {
  if (packed.dimension !== 4) {
    throw new Error("4D Flame point-tiling kernel requires a 4D packed plan");
  }
  const bindingMarker =
    "@group(0) @binding(7) var<storage, read> emitterTriangleTable: array<f32>;";
  const plotStartMarker =
    "      // Color and slice weight belong to the PLOTTED source point";
  const plotEndMarker = "    }\n  }\n\n  chains[chainIdx]";
  const bindingAt = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    bindingMarker,
    "binding",
  );
  const plotStart = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    plotStartMarker,
    "plot start",
  );
  const plotEnd = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    plotEndMarker,
    "plot end",
  );
  const echoStart = uniqueKernelMarker(
    FLAME_GPU_KERNEL_4D_WGSL,
    "      if (params.echoWeight > 0.0) {",
    "echo start",
  );
  if (!(
    bindingAt < plotStart &&
    plotStart < echoStart &&
    echoStart < plotEnd
  )) {
    throw new Error("4D Flame point-tiling kernel markers are out of order");
  }
  // The same PROJECT THEN INVERT body now receives the selected raw image.
  // Reuse its LUT/tint/floor and floating weight product before rounding;
  // passing rounded primary weight would change the slice/echo contract.
  const tiledEcho = FLAME_GPU_KERNEL_4D_WGSL.slice(echoStart, plotEnd)
    .replace(/\bpp\b/g, "pointTilingImage.point")
    .replace(/\brgb\b/g, "pointTilingRgb")
    .replace(
      /\bweight\b/g,
      "pointTilingImage.weight * pointTilingSliceWeight * plotVis",
    )
    .replace(/^ {6}/gm, "          ");

  const activePlot = /* wgsl */ `      let pointTilingState = &pointTilingStates[chainIdx];
      let pointTilingAttempt = pointTilingBegin(pp, pointTilingState, chainIdx);

      // Every color except wRamp belongs to the canonical raw point. Image
      // selection may move that point in w, so wRamp is deliberately deferred
      // to the image loop beside the soft-slice weight.
      var pointTilingSourceRgb: vec3u;
      switch params.colorKind {
        case 0u: { // structural: the source orbit's flam3 color coordinate.
          let ci = min(u32(plotColor * 256.0), 255u);
          pointTilingSourceRgb = colors[ci].xyz;
        }
        case 1u: { // wRamp: recomputed from each raw 4D image below.
          pointTilingSourceRgb = vec3u(0u);
        }
        case 2u: { // transform: the source orbit's picked BASE map.
          pointTilingSourceRgb = colors[idx % params.baseTransformCount].xyz;
        }
        case 3u: { // radius: the canonical source point's raw 4D distance.
          let d4 = distance(pp, params.center4);
          let t = clamp((d4 - params.minD) * params.invRadiusRange, 0.0, 1.0);
          let li = u32(t * 255.0 + 0.5);
          pointTilingSourceRgb = colors[li].xyz;
        }
        case 4u: { // height: canonical raw authored Y.
          let t = clamp(
            (pp.y - params.colorMin.y) * params.colorInvRangeGamma.y,
            0.0,
            1.0,
          );
          pointTilingSourceRgb = colors[u32(t * 255.0 + 0.5)].xyz;
        }
        case 5u: { // position: canonical raw authored XYZ.
          var t = clamp(
            (pp.xyz - params.colorMin.xyz) * params.colorInvRangeGamma.xyz,
            vec3f(0.0),
            vec3f(1.0),
          );
          if (params.colorInvRangeGamma.w != 1.0) {
            t = pow(t, vec3f(params.colorInvRangeGamma.w));
          }
          let c = min(
            vec3f(1.0),
            vec3f(${POSITION_COLOR_OFFSET}) + ${POSITION_COLOR_SCALE} *
              (t.x * params.axisX.xyz + t.y * params.axisY.xyz + t.z * params.axisZ.xyz),
          );
          pointTilingSourceRgb = vec3u(round(c * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        default: { // 6u, source-owned uniform cyan.
          pointTilingSourceRgb = vec3u(round(
            params.uniformColor.xyz * ${COLOR_FIXED_POINT_SCALE}.0,
          ));
        }
      }

      for (var pointTilingSample = 0u;
        pointTilingSample < pointTilingAttempt.selected;
        pointTilingSample++) {
        let pointTilingImage = pointTilingImageAt(
          pp, pointTilingAttempt, pointTilingSample,
        );
        if (pointTilingImage.emitted == 1u) {
          let pointTilingSRaw = dot(params.projS, pointTilingImage.point)
            + params.projC.w;
          let pointTilingS = clamp(
            pointTilingSRaw * params.invWAmp,
            -1.0,
            1.0,
          );
          var pointTilingSliceWeight = 1.0;
          if (params.sliceOn == 1u) {
            let pointTilingD =
              (pointTilingS - params.sliceCenter) / params.sliceWidth;
            pointTilingSliceWeight = SLICE_FLOOR
              + (1.0 - SLICE_FLOOR) * exp(-0.5 * pointTilingD * pointTilingD);
          }

          var pointTilingRgb = pointTilingSourceRgb;
          if (params.colorKind == 1u) {
            let pointTilingSc = clamp(
              (pointTilingS - params.sliceColorShift) * params.sliceColorInvScale,
              -1.0,
              1.0,
            );
            pointTilingRgb = vec3u(round(
              wRampColor(pointTilingSc) * ${COLOR_FIXED_POINT_SCALE}.0,
            ));
          }

          let pointTilingWeightFix = u32(round(
            pointTilingImage.weight * pointTilingSliceWeight * plotVis
              * ${WEIGHT_FIXED_POINT_SCALE}.0,
          ));
          depositPrimary(
            pointTilingImage.point,
            pointTilingRgb,
            pointTilingWeightFix,
          );
${tiledEcho}
          pointTilingRecordEmitted(pointTilingState);
        }
      }
`;
  const withPlot =
    FLAME_GPU_KERNEL_4D_WGSL.slice(0, plotStart) +
    activePlot +
    FLAME_GPU_KERNEL_4D_WGSL.slice(plotEnd);
  const pointTilingWgsl = pointTilingGpuWgsl(packed);
  const bindingEnd = bindingAt + bindingMarker.length;
  return (
    withPlot.slice(0, bindingEnd) +
    "\n" +
    pointTilingWgsl +
    withPlot.slice(bindingEnd)
  );
}
