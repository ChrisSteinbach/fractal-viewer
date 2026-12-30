/**
 * What a narrower probe for the shading costs and changes. Measured, never judged.
 */
import { balloonBall } from "../../bounds/balloon-ball";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import type { SurfaceDE } from "../../bounds/surface-de-state";
import { SURFACE_GPU_HIT_FLOOR } from "../../distance/surface-de-gpu-layout";
import type { Vec3 } from "../../shape/vec";
import { SurfaceComputeRenderer } from "../../surface/surface-compute";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../../surface/surface-compute-types";
import {
  surfaceSlotColors,
  surfaceTrapIndices,
} from "../../distance/surface-slots";
import { describeError } from "./page";
import type { ActivityBadge } from "./page";
import {
  drawSurfaceComputeFrame,
  surfaceLabeledCanvas,
} from "./surface-canvases";
import type { SurfaceSectionDom } from "./surface-canvases";
import type { SurfaceSectionConfig } from "./surface-config";
import type { SurfaceSystemState } from "./surface-device";
import {
  SURFACE_FRAME_AO_TAPS,
  SURFACE_FRAME_SHADOW_STEPS,
  SURFACE_MARCH_STEPS,
  SURFACE_PIXEL_EPS,
  SURFACE_POSE_DIST_FACTOR,
  SURFACE_POSE_FOV_DEG,
  buildSurfacePose,
  surfaceCameraDepth,
  surfaceInvProjView,
  surfaceNormalize,
} from "./surface-rays";
import type { ShadeAbArmResult, SurfaceShadeAbRow } from "./surface-rows";

/** Shade probe-width A/B leg raster — leg A's 96x54 on BOTH adapter kinds,
 * smaller than leg B's (SURFACE_FRAME_WIDTH 256x144) by measured
 * necessity: the full-width BASELINE arm is the leg's cost ceiling
 * (~108-516 ms/hit on Iris — the standard pose's silhouette-graze hits
 * probe the deepest fold trees and measured the WORST), and at 128x72 a
 * 600 s/pose budget still truncated both poses, which makes the image
 * diff meaningless. ~650 (standard) / ~1.9k (near) hit pixels keep the
 * diff statistics meaningful; the amplified diff canvas carries the
 * eyeball. */
const SURFACE_SHADE_AB_WIDTH = 96;

const SURFACE_SHADE_AB_HEIGHT = 54;

const SURFACE_SHADE_AB_WIDTH_SW = 96;

const SURFACE_SHADE_AB_HEIGHT_SW = 54;

/** Per-frame budget — sized for the leg's WORST arm, the full-width
 * baseline (see the raster comment above: 600 s/pose at 128x72 measured
 * TRUNCATED at both poses; 96x54 is 0.56x the rays with headroom on
 * top). The cheap arms finish in seconds-to-a-minute; only the baseline
 * ever spends this. The headless runner stretches its section timeout
 * when this leg is requested (gpu-flame-bench.mjs). */
const SURFACE_SHADE_AB_BUDGET_MS = 900_000;

const SURFACE_SHADE_AB_BUDGET_SW_MS = 300_000;

/** Shade probe-width A/B leg's "near" pose distance factor, vs. the standard
 * bench pose's `SURFACE_POSE_DIST_FACTOR` (2.4, far-field — mostly
 * background/miss rays). Closer in means hits dominate the raster: the
 * shading-BOUND regime the standard pose lacks and the one a shading
 * probe's width actually needs to be measured in. */
const SURFACE_SHADE_AB_NEAR_DIST_FACTOR = 1.4;

/** Shade probe-width A/B diff: doubles as the amplified-diff canvas's
 * per-channel multiplier (`min(255, |Δ| × 8)`, so an 8-level channel delta
 * already saturates to visible) and the `pctPixelsOver8` report threshold
 * — the field's own name is this constant's value, so the two never drift
 * apart. */
const SURFACE_SHADE_AB_DIFF_THRESHOLD = 8;

/** {@link SurfaceComputeFrame} sliced onto a shade-ab row's per-arm shape —
 * `null` (superseded/lost) zeros out with `truncated: true` so the row
 * keeps a fixed shape; {@link SurfaceShadeAbRow.suspect}/`reason` carry why
 * the numbers aren't meaningful in that case. */
function shadeAbArmResult(frame: SurfaceComputeFrame | null): ShadeAbArmResult {
  if (!frame) {
    return {
      wallMs: 0,
      gpuMs: 0,
      marchMs: 0,
      shadeMs: 0,
      passes: 0,
      truncated: true,
      counts: { hit: 0, miss: 0, exhausted: 0, active: 0 },
    };
  }
  return {
    wallMs: frame.wallMs,
    gpuMs: frame.gpuMs,
    marchMs: frame.marchMs,
    shadeMs: frame.shadeMs,
    passes: frame.passes,
    truncated: frame.truncated,
    counts: frame.counts,
  };
}

/**
 * The shade probe-width A/B pixel diff: RGB-only (the kernel never writes
 * translucent pixels — alpha is always 255), comparing the two arms' raw
 * RGBA8 buffers directly in the kernel's OWN row-0-is-bottom order —
 * equivalent pixel-for-pixel to comparing the flipped/presented images,
 * since both arms share that same convention. Returns the diff image in
 * that SAME order so the caller can hand it to
 * {@link drawSurfaceComputeFrame} for the identical flip the base/cheap
 * canvases got, keeping all three aligned.
 */
function computeShadeAbDiff(
  width: number,
  height: number,
  base: Uint8Array,
  cheap: Uint8Array,
): { diff: SurfaceShadeAbRow["diff"]; diffImage: Uint8Array<ArrayBuffer> } {
  const totalPixels = width * height;
  const diffImage = new Uint8Array(totalPixels * 4);
  let diffPixels = 0;
  let sumAbsDeltaDiffPixels = 0;
  let maxAbsDelta = 0;
  let over8 = 0;
  for (let i = 0; i < totalPixels; i++) {
    const o = i * 4;
    const dr = Math.abs(base[o] - cheap[o]);
    const dg = Math.abs(base[o + 1] - cheap[o + 1]);
    const db = Math.abs(base[o + 2] - cheap[o + 2]);
    const maxChannel = Math.max(dr, dg, db);
    if (maxChannel > 0) {
      diffPixels++;
      sumAbsDeltaDiffPixels += (dr + dg + db) / 3;
    }
    if (maxChannel > maxAbsDelta) maxAbsDelta = maxChannel;
    if (maxChannel > SURFACE_SHADE_AB_DIFF_THRESHOLD) over8++;
    diffImage[o] = Math.min(255, dr * SURFACE_SHADE_AB_DIFF_THRESHOLD);
    diffImage[o + 1] = Math.min(255, dg * SURFACE_SHADE_AB_DIFF_THRESHOLD);
    diffImage[o + 2] = Math.min(255, db * SURFACE_SHADE_AB_DIFF_THRESHOLD);
    diffImage[o + 3] = 255;
  }
  return {
    diff: {
      diffPixels,
      totalPixels,
      meanAbsDeltaDiffPixels:
        diffPixels > 0 ? sumAbsDeltaDiffPixels / diffPixels : 0,
      maxAbsDelta,
      pctPixelsOver8: totalPixels > 0 ? (100 * over8) / totalPixels : 0,
    },
    diffImage,
  };
}

/**
 * Recover-from-device-loss helper for {@link runSurfaceShadeAbLeg}: reuse
 * `current` when it's still alive, otherwise destroy it (a no-op if it was
 * never created) and create a replacement. Measured on real hardware (Iris
 * Xe): the FIRST `SurfaceComputeRenderer` created right after leg B's own
 * budget-maxed 120s render deterministically hits `VK_ERROR_DEVICE_LOST` on
 * its very first submission, but a device created immediately afterward
 * works fine — so reusing a renderer that `.lost` reports true for would
 * just keep resolving null (device loss latches) rather than recovering.
 */
async function ensureRenderer(
  current: SurfaceComputeRenderer | null,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices: number[],
  shadeDeWidth: number,
): Promise<SurfaceComputeRenderer> {
  if (current && !current.lost) return current;
  current?.destroy();
  return SurfaceComputeRenderer.create(
    { kind: "ifs", de },
    colors,
    trapIndices,
    { shadeDeWidth },
  );
}

/**
 * The probe-width verdict's leg: the shipped shade-probe width
 * (`SURFACE_FOLD_BEAM_WIDTH`, the full width-12 beam) against cheaper
 * `--surface-shade-width` candidates, on the PRODUCTION
 * `SurfaceComputeRenderer` — renderers differing ONLY in `opts.shadeDeWidth`,
 * same DE/colors/frame-spec otherwise, so any pixel difference is
 * attributable to the probe width alone. Runs at two poses (see
 * {@link SURFACE_SHADE_AB_NEAR_DIST_FACTOR}'s doc for why "near" matters).
 *
 * Renderers are reused across both poses (a `SurfaceComputeRenderer`
 * compiles two WGSL pipelines at creation, so re-creating one per row would
 * dominate the leg's own wall time over what it's trying to measure), and
 * this leg processes one arm fully (create → render every pose → destroy)
 * before creating the next: baseline first, into `baseFrames` keyed by
 * pose, then each cheap width in turn compared against that cache. At most
 * one `SurfaceComputeRenderer` — one GPUDevice — is ever alive at a time.
 *
 * Measured on real hardware (Iris Xe): the FIRST `SurfaceComputeRenderer`
 * created right after leg B's own budget-maxed 120s render reliably hits
 * `VK_ERROR_DEVICE_LOST` on its very first submission — reproduced
 * identically across repeated runs. This is NOT a concurrent-device effect
 * (fully serializing renderer lifetimes, one alive at a time, changed
 * nothing — the baseline's first render still died); a device created
 * afterward, whatever its config, works fine. So every render call
 * re-validates the current renderer's `.lost` flag ({@link ensureRenderer})
 * and transparently recreates before rendering, rather than trusting a
 * renderer that may have gone dead underneath it (device loss latches — a
 * known-lost renderer would just keep resolving null forever). This
 * recovers same-pose reruns and, more importantly, stops one pose's device
 * loss from silently poisoning the NEXT pose's or width's attempt too.
 *
 * Deliberately never section-gating: called AFTER leg B, and the caller
 * wraps the whole call so a thrown error becomes a note rather than a
 * section failure. This leg exists to MEASURE a quality/cost trade-off,
 * not to certify correctness — that is leg A's (`marchUnproject`) job.
 * `hitMismatch` is reported per row because a mismatch WOULD indicate a
 * determinism bug (the march kernel and its ray derivation are identical
 * between arms — only the shade probe width differs), but even that is
 * surfaced, never failed. A single probe-width renderer failing to compile
 * is noted and that width is dropped, rather than losing every other
 * width's measurement. `renderFrame` resolving null (device lost/superseded)
 * on either arm still produces a row, marked `suspect` — this leg reports
 * evidence, it doesn't assume the hardware will cooperate.
 */
export async function runSurfaceShadeAbLeg(
  config: SurfaceSectionConfig,
  systems: SurfaceSystemState[],
  software: boolean,
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,
  onRow: (rows: SurfaceShadeAbRow[]) => void,
): Promise<{ rows: SurfaceShadeAbRow[]; notes: string[] }> {
  const notes = [...config.shadeWidthNotes];
  if (config.surfaceShadeWidths.length === 0) return { rows: [], notes };
  if (software && !config.force) {
    notes.push(
      "shade-ab: skipped — software WebGPU adapter (timings would not be representative; pass surfaceForce=1 to run anyway)",
    );
    return { rows: [], notes };
  }
  const mbox = systems.find((s) => s.name === "mandelboxKifs");
  if (!mbox) {
    notes.push(
      "shade-ab: skipped — mandelboxKifs did not build or was excluded (surfaceSystems=synthetic)",
    );
    return { rows: [], notes };
  }

  // Requested widths, deduped, dropping the baseline width itself — an A/A
  // comparison against the exact width it's compared TO measures nothing.
  const widths: number[] = [];
  for (const w of config.surfaceShadeWidths) {
    if (w === SURFACE_FOLD_BEAM_WIDTH) {
      notes.push(
        `shade-ab: skipping requested width ${String(w)} — equals the baseline width SURFACE_FOLD_BEAM_WIDTH (${String(SURFACE_FOLD_BEAM_WIDTH)})`,
      );
      continue;
    }
    if (!widths.includes(w)) widths.push(w);
  }
  if (widths.length === 0) {
    notes.push(
      "shade-ab: skipped — no probe widths left after dropping the baseline width",
    );
    return { rows: [], notes };
  }

  const width = software ? SURFACE_SHADE_AB_WIDTH_SW : SURFACE_SHADE_AB_WIDTH;
  const height = software
    ? SURFACE_SHADE_AB_HEIGHT_SW
    : SURFACE_SHADE_AB_HEIGHT;
  const budgetMs = software
    ? SURFACE_SHADE_AB_BUDGET_SW_MS
    : SURFACE_SHADE_AB_BUDGET_MS;

  // Same per-slot color/trap keying as leg B (runSurfaceComputeFrameLeg) —
  // both call surface-slots.ts's surfaceSlotColors/surfaceTrapIndices over
  // the SAME de.maps, so every arm stays byte-identical apart from
  // shadeDeWidth.
  const colors = surfaceSlotColors(mbox.transforms, mbox.de.maps);
  const trapIndices = surfaceTrapIndices(mbox.transforms, mbox.de.maps);

  const poses: { name: "standard" | "near"; distFactor: number }[] = [
    { name: "standard", distFactor: SURFACE_POSE_DIST_FACTOR },
    { name: "near", distFactor: SURFACE_SHADE_AB_NEAR_DIST_FACTOR },
  ];
  const specForPose = (poseDef: {
    distFactor: number;
  }): SurfaceComputeFrameSpec => {
    const pose = buildSurfacePose(mbox.de, width, height, poseDef.distFactor);
    // Identical frame spec for both arms at a given pose — production
    // dither on: the march kernel is byte-identical in both arms and the
    // hash dither is per-pixel deterministic, so both arms' hit sets align
    // (a fair diff needs that), and it matches what the app ships.
    return {
      width,
      height,
      invProjView: surfaceInvProjView(mbox.de, pose),
      camPos: pose.ro,
      camForward: pose.fwd,
      focusDepth: surfaceCameraDepth(pose, balloonBall(mbox.de).center),
      acceptPixelEps: SURFACE_PIXEL_EPS,
      tracePixelEps:
        (2 * Math.tan((SURFACE_POSE_FOV_DEG * Math.PI) / 360)) / height,
      maxDepth: mbox.de.maxDepth,
      marchSteps: SURFACE_MARCH_STEPS,
      shadowSteps: SURFACE_FRAME_SHADOW_STEPS,
      aoTaps: SURFACE_FRAME_AO_TAPS,
      hitFloor: SURFACE_GPU_HIT_FLOOR,
      lightDir: surfaceNormalize([0.5, 0.8, 0.3]),
      ambient: 0.25,
      // Harness convention: black backdrop, like the eval legs' own
      // packSurfaceGpuShade calls — the compute-frame legs compare HIT
      // RATES against the CPU sanity march, never miss-pixel colors.
      bgTop: [0, 0, 0],
      bgBottom: [0, 0, 0],
      colorSource: 0,
      colorSpeed: 0.5,
      lut: null,
      lutVersion: 0,
      dither: true,
    };
  };

  activity.setState("gpu", "Surface shade probe-width A/B");
  const rows: SurfaceShadeAbRow[] = [];

  // Phase 1: the baseline arm — reused across poses when it stays alive,
  // but re-validated (see ensureRenderer's doc) before EVERY render rather
  // than trusted for the whole phase, so one pose's device loss can't
  // silently poison the other's. Cached per pose for phase 2 below.
  const baseFrames = new Map<"standard" | "near", SurfaceComputeFrame | null>();
  let baselineRenderer: SurfaceComputeRenderer | null = null;
  try {
    for (const poseDef of poses) {
      status(`shade-ab: creating baseline renderer…`);
      baselineRenderer = await ensureRenderer(
        baselineRenderer,
        mbox.de,
        colors,
        trapIndices,
        SURFACE_FOLD_BEAM_WIDTH,
      );
      status(`shade-ab: ${poseDef.name} baseline render…`);
      console.info(
        `[surface-bench] shade-ab ${poseDef.name}: baseline (w${String(SURFACE_FOLD_BEAM_WIDTH)}) rendering ${String(width)}x${String(height)}…`,
      );
      const frame = await baselineRenderer.renderFrame(specForPose(poseDef), {
        budgetMs,
      });
      console.info(
        `[surface-bench] shade-ab ${poseDef.name}: baseline ` +
          (frame
            ? `done — ${String(frame.passes)} passes, march=${frame.marchMs.toFixed(0)}ms shade=${frame.shadeMs.toFixed(0)}ms${frame.truncated ? " TRUNCATED" : ""}`
            : "resolved null"),
      );
      baseFrames.set(poseDef.name, frame);
    }
  } catch (e) {
    notes.push(`shade-ab: baseline renderer failed — ${describeError(e)}`);
    return { rows, notes };
  } finally {
    baselineRenderer?.destroy();
  }

  // Phase 2: one cheap-probe-width renderer at a time, same reuse-but-
  // re-validate discipline as phase 1 — ensureRenderer recreates on a
  // device lost mid-width, rather than losing the width's other pose too.
  for (const w of widths) {
    let renderer: SurfaceComputeRenderer | null = null;
    try {
      for (const poseDef of poses) {
        status(`shade-ab: creating width ${String(w)} renderer…`);
        renderer = await ensureRenderer(
          renderer,
          mbox.de,
          colors,
          trapIndices,
          w,
        );
        status(`shade-ab: ${poseDef.name} w${String(w)} render…`);
        console.info(
          `[surface-bench] shade-ab ${poseDef.name}: w${String(w)} rendering…`,
        );
        const cheapFrame = await renderer.renderFrame(specForPose(poseDef), {
          budgetMs,
        });
        console.info(
          `[surface-bench] shade-ab ${poseDef.name}: w${String(w)} ` +
            (cheapFrame
              ? `done — ${String(cheapFrame.passes)} passes, march=${cheapFrame.marchMs.toFixed(0)}ms shade=${cheapFrame.shadeMs.toFixed(0)}ms${cheapFrame.truncated ? " TRUNCATED" : ""}`
              : "resolved null"),
        );
        const baseFrame = baseFrames.get(poseDef.name) ?? null;

        const baseCanvas = surfaceLabeledCanvas(
          dom,
          `shade-ab-${poseDef.name}-w${String(w)}-base`,
          `shade-ab ${poseDef.name} w${String(w)}: baseline (w${String(SURFACE_FOLD_BEAM_WIDTH)})`,
          width,
          height,
        );
        const cheapCanvas = surfaceLabeledCanvas(
          dom,
          `shade-ab-${poseDef.name}-w${String(w)}-cheap`,
          `shade-ab ${poseDef.name} w${String(w)}: cheap`,
          width,
          height,
        );
        const diffCanvas = surfaceLabeledCanvas(
          dom,
          `shade-ab-${poseDef.name}-w${String(w)}-diff`,
          `shade-ab ${poseDef.name} w${String(w)}: diff (×${String(SURFACE_SHADE_AB_DIFF_THRESHOLD)})`,
          width,
          height,
        );
        if (baseFrame) {
          drawSurfaceComputeFrame(baseCanvas, baseFrame.pixels, width, height);
        }
        if (cheapFrame) {
          drawSurfaceComputeFrame(
            cheapCanvas,
            cheapFrame.pixels,
            width,
            height,
          );
        }

        let diff: SurfaceShadeAbRow["diff"] = {
          diffPixels: 0,
          totalPixels: width * height,
          meanAbsDeltaDiffPixels: 0,
          maxAbsDelta: 0,
          pctPixelsOver8: 0,
        };
        let hitMismatch = false;
        let suspect = false;
        let reason: string | undefined;
        if (!baseFrame || !cheapFrame) {
          suspect = true;
          reason = `${!baseFrame ? "baseline" : "cheap"} frame resolved null (superseded/lost)`;
        } else {
          hitMismatch =
            baseFrame.counts.hit !== cheapFrame.counts.hit ||
            baseFrame.counts.miss !== cheapFrame.counts.miss ||
            baseFrame.counts.exhausted !== cheapFrame.counts.exhausted ||
            baseFrame.counts.active !== cheapFrame.counts.active;
          if (baseFrame.truncated || cheapFrame.truncated) {
            suspect = true;
            reason =
              baseFrame.truncated && cheapFrame.truncated
                ? `both arms truncated at the ${String(budgetMs)}ms budget`
                : `${baseFrame.truncated ? "baseline" : "cheap"} truncated at the ${String(budgetMs)}ms budget`;
          }
          const computed = computeShadeAbDiff(
            width,
            height,
            baseFrame.pixels,
            cheapFrame.pixels,
          );
          diff = computed.diff;
          drawSurfaceComputeFrame(
            diffCanvas,
            computed.diffImage,
            width,
            height,
          );
        }

        const row: SurfaceShadeAbRow = {
          pose: poseDef.name,
          probeWidth: w,
          raster: { width, height },
          baseline: shadeAbArmResult(baseFrame),
          cheap: shadeAbArmResult(cheapFrame),
          diff,
          hitMismatch,
        };
        if (suspect) {
          row.suspect = true;
          row.reason = reason;
        }
        rows.push(row);
        onRow(rows);
      }
    } catch (e) {
      notes.push(
        `shade-ab: width ${String(w)} renderer failed — ${describeError(e)}`,
      );
    } finally {
      renderer?.destroy();
    }
  }
  return { rows, notes };
}
