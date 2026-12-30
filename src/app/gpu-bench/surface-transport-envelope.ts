/**
 * What glass costs in the shipped renderer: whole pictures of it, timed.
 */
import {
  SPHERE_INVERSION_TRANSPORT_CHUNK_PATHS,
  TRANSPORT_PATH_BYTES,
  transportLogDataBytes,
  transportLogIndexBytes,
  transportWorkBytes,
} from "../../look/finite-transport-work";
import { presentationFloorSpec } from "../../look/presentation-floor";
import {
  PRESET_SPHERE_INVERSIONS,
  PRESET_SURFACE_ROOMS,
  PRESET_VIEWS,
} from "../../examples/presets-tables";
import {
  resolveSphereInversion,
  sphereInversionGenerationSlots,
} from "../../shape/sphere-inversion";
import type { SphereInversionDE } from "../../shape/sphere-inversion";
import { buildSphereInversionDE } from "../../distance/sphere-inversion-de";
import { buildSphereInversionDE4 } from "../../distance/sphere-inversion-de-4d";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { SurfaceMaterialSlots } from "../../distance/surface-material-wire";
import { hexToRgb01 } from "../../look/color";
import { createGlassStudioBackground } from "../preset-background";
import { presetCameraPose, presetRotorPair } from "../preset-view";
import { rotorMatrix } from "../../view/rotor4";
import {
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
  DEFAULT_SOLID_AMBIENT,
  DEFAULT_SOLID_LIGHT_AZIMUTH,
  DEFAULT_SOLID_LIGHT_ELEVATION,
  DEFAULT_SURFACE_COLOR_SPEED,
  DEFAULT_SURFACE_ENV_LIGHT,
} from "../state-params";
import { SURFACE_COLOR_SOURCES } from "../../surface/surface-params";
import {
  SURFACE_COMPUTE_JOINT_RAY_BYTES,
  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
  surfaceComputeJointArenaBytes,
} from "../../surface/surface-compute-raster";
import { SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS } from "../../surface/surface-compute-transport";
import { SurfaceComputeRenderer } from "../../surface/surface-compute";
import type { SurfaceComputeAnyTarget } from "../../surface/surface-compute-target";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../../surface/surface-compute-types";
import {
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_HIT_FLOOR,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
  SURFACE_PREVIEW_AO_TAPS,
  SURFACE_PREVIEW_HIT_FLOOR,
  SURFACE_PREVIEW_MARCH_STEPS,
  SURFACE_PREVIEW_SHADOW_STEPS,
} from "../../surface/surface-material-limits";
import { SPHERE_INVERSION_GLASS_MAX_DEPTH } from "../surface-optics-backend";
import { sphereInversionShadeSlots } from "../../distance/surface-slots";
import { lightDirection } from "../../shape/vec";
import type { ActivityBadge } from "./page";
import {
  drawSurfaceComputeFrame,
  surfaceLabeledCanvas,
} from "./surface-canvases";
import type { SurfaceSectionDom } from "./surface-canvases";
import {
  SURFACE_POSE_DIST_FACTOR,
  buildSurfacePose,
  surfaceCameraDepth,
  surfaceInvProjView,
} from "./surface-rays";
import type {
  SurfaceGlassDepthPoint,
  SurfaceTransportEnvelopeFrame,
  SurfaceTransportEnvelopeRow,
  SurfaceTransportEnvelopeSample,
} from "./surface-rows";

// ---------------------------------------------------------------------------
const SURFACE_TRANSPORT_ENVELOPE_PREVIEW_BUDGET_MS = 2000;

/** Sphere qualification thresholds. See docs/sphere-inversion-family.md. */
const SURFACE_TRANSPORT_ENVELOPE_PREVIEW_LINE_MS = 1500;

/** The curved-glass epic's preview line (its envelope child's own limit). */
export const GLASS_ENVELOPE_PREVIEW_LINE_MS = 1000;

const SURFACE_TRANSPORT_ENVELOPE_CHECKPOINT_LINE_MS = 600;

/** The settled-image deadline at the qualified four samples per pixel. */
const SURFACE_TRANSPORT_ENVELOPE_SETTLE_LINE_MS = 12_000;

const SURFACE_TRANSPORT_ENVELOPE_RETAINED_LINE_BYTES = 128 * 1024 * 1024;

/** The settle's sample count — the study's qualified settled-image
 * convention (4 SPP, the deterministic 2×2 grid), which is what the
 * settled line was measured against. The app's persisted settle default is
 * 8; the doc row records the scaling. */
const SURFACE_TRANSPORT_ENVELOPE_SETTLE_SAMPLES = 4;

/** The envelope leg's rasters: the delegated preview 256×144 (1 sample,
 * the app preview's own shape) and settle 512×288 (4 samples). */
const SURFACE_TRANSPORT_ENVELOPE_PREVIEW_WIDTH = 256;

const SURFACE_TRANSPORT_ENVELOPE_PREVIEW_HEIGHT = 144;

const SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH = 512;

const SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT = 288;

/** The envelope leg's own byte-equality (the determinism pair). */
function surfaceTransportBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Which delegated lines an envelope row fails — the gate list and the
 * note builder share this one answer. */
export function surfaceTransportEnvelopeRowFailures(
  row: SurfaceTransportEnvelopeRow,
): string[] {
  const failures: string[] = [];
  if (
    row.preview.truncated ||
    row.preview.wallMs > SURFACE_TRANSPORT_ENVELOPE_PREVIEW_LINE_MS
  ) {
    failures.push(
      `preview wall ${row.preview.wallMs.toFixed(0)}ms > ${SURFACE_TRANSPORT_ENVELOPE_PREVIEW_LINE_MS}ms line` +
        (row.preview.truncated ? " (truncated)" : ""),
    );
  }
  const checkpoint = Math.max(
    row.preview.maxBatchMs,
    row.settle.maxBatchMs,
    ...row.previewRepeat.sampleEvidence.map((sample) => sample.maxBatchMs),
  );
  if (checkpoint > SURFACE_TRANSPORT_ENVELOPE_CHECKPOINT_LINE_MS) {
    failures.push(
      `max transport submission ${checkpoint.toFixed(1)}ms > ${SURFACE_TRANSPORT_ENVELOPE_CHECKPOINT_LINE_MS}ms checkpoint line`,
    );
  }
  if (
    row.settle.truncated ||
    row.settle.wallMs > SURFACE_TRANSPORT_ENVELOPE_SETTLE_LINE_MS
  ) {
    failures.push(
      `settle wall ${row.settle.wallMs.toFixed(0)}ms > ${SURFACE_TRANSPORT_ENVELOPE_SETTLE_LINE_MS}ms line` +
        (row.settle.truncated ? " (truncated)" : ""),
    );
  }
  if (
    row.cancelProbe.cancelledToNull &&
    row.cancelProbe.latencyMs > SURFACE_TRANSPORT_ENVELOPE_CHECKPOINT_LINE_MS
  ) {
    failures.push(
      `cancel latency ${row.cancelProbe.latencyMs.toFixed(1)}ms > ${SURFACE_TRANSPORT_ENVELOPE_CHECKPOINT_LINE_MS}ms checkpoint line`,
    );
  }
  if (!row.cancelProbe.cancelledToNull) {
    failures.push(
      "cancel probe never landed mid-frame (frame completed first)",
    );
  }
  if (row.previewRepeat.byteIdentical === false) {
    failures.push("preview repeat not byte-identical");
  }
  if (row.retainedBytes > SURFACE_TRANSPORT_ENVELOPE_RETAINED_LINE_BYTES) {
    failures.push(
      `retained ${(row.retainedBytes / (1024 * 1024)).toFixed(1)}MiB > 128MiB line`,
    );
  }
  return failures;
}

export function surfaceTransportEnvelopeNote(
  row: SurfaceTransportEnvelopeRow,
): string {
  const checkpoint = Math.max(
    row.preview.maxBatchMs,
    row.settle.maxBatchMs,
    ...row.previewRepeat.sampleEvidence.map((sample) => sample.maxBatchMs),
  );
  const sampleTotals = row.settle.sampleEvidence.reduce(
    (totals, sample) => ({
      resolved: totals.resolved + sample.transport.resolved,
      unresolved: totals.unresolved + sample.transport.unresolved,
      invalid: totals.invalid + sample.transport.invalid,
    }),
    { resolved: 0, unresolved: 0, invalid: 0 },
  );
  // The vacuous disclosure: a frame whose transport lane ran but resolved
  // NOTHING while hits existed is a timing row, not an optical
  // qualification — the boundary query's inside-traversal gap (the
  // envelope leg's structural finding, the transport doc's record).
  // A TRUNCATED preview is not evidence: its budget can expire before the
  // transport lane runs at all (the curved-glass preview did exactly that).
  const vacuous =
    !row.preview.truncated &&
    row.preview.transport.resolved === 0 &&
    row.preview.counts.hit > 0;
  return (
    `transport envelope ${row.core} × ${row.system} [${row.backend}]: ` +
    `preview ${row.preview.wallMs.toFixed(0)}ms (batch max ${row.preview.maxBatchMs.toFixed(1)}ms, ` +
    `passes ${String(row.preview.transport.passes)}, resolved ${String(row.preview.transport.resolved)} ` +
    `unresolved ${String(row.preview.transport.unresolved)} invalid ${String(row.preview.transport.invalid)}), ` +
    `repeat ${row.previewRepeat.wallMs.toFixed(0)}ms byteIdentical=${String(row.previewRepeat.byteIdentical)}, ` +
    `settle ${row.settle.wallMs.toFixed(0)}ms @${String(row.settle.samples)}spp ` +
    `(batch max ${row.settle.maxBatchMs.toFixed(1)}ms, passes ${String(row.settle.transport.passes)}, ` +
    `resolved ${String(row.settle.transport.resolved)} unresolved ${String(row.settle.transport.unresolved)} ` +
    `invalid ${String(row.settle.transport.invalid)}), ` +
    `all settle samples ${JSON.stringify(sampleTotals)}, ` +
    `cancel ${row.cancelProbe.cancelledToNull ? `${row.cancelProbe.latencyMs.toFixed(1)}ms` : "not landed"} ` +
    `after ${String(row.cancelProbe.delayMs)}ms (attempt ${String(row.cancelProbe.attempts)}), ` +
    `retained ${(row.retainedBytes / (1024 * 1024)).toFixed(1)}MiB, ` +
    `checkpoint max ${checkpoint.toFixed(1)}ms` +
    (vacuous ? " — all transport samples on hits were unresolved" : "") +
    (row.heapWatch
      ? `, heap ${((row.heapWatch.afterBytes - row.heapWatch.beforeBytes) / (1024 * 1024)).toFixed(1)}MiB over the arm`
      : "")
  );
}

/** Opt-in measurements of the two exact Pearls presets and their depth curves. */
export async function runSurfaceTransportEnvelopeLeg(
  dom: SurfaceSectionDom,
  status: (text: string) => void,
  activity: ActivityBadge,

  /** Sphere-inversion arms only: after the envelope, one unbudgeted
   * 256×144 1-sample frame per depth, the depth-versus-cost curve. */
  depthCurve?: SurfaceGlassDepthPoint[],
): Promise<SurfaceTransportEnvelopeRow[]> {
  const rows: SurfaceTransportEnvelopeRow[] = [];

  const heapNow = (): number | undefined =>
    (performance as { memory?: { usedJSHeapSize?: number } }).memory
      ?.usedJSHeapSize;

  for (const preset of ["glassPearls", "glassPearls4"] as const) {
    const view = PRESET_VIEWS[preset];
    const block = PRESET_SPHERE_INVERSIONS[preset]?.();
    const room = PRESET_SURFACE_ROOMS[preset];
    if (!view || !block || !room)
      throw new Error(`glass envelope: ${preset} lost its view, block or room`);
    const camera = { ...presetCameraPose(view), fov: view.camera.fov };
    const view4: SurfaceGpu4View | null = view.fourD
      ? {
          rotor: rotorMatrix(presetRotorPair(view.fourD)),
          w0: view.fourD.w0,
          sliceHalfW: 0,
        }
      : null;
    const core = view4 ? "sphereInv4" : "sphereInv";
    const siBuild = (depth?: number): SphereInversionDE => {
      const resolution = resolveSphereInversion({
        ...block,
        ...(depth !== undefined ? { depth } : {}),
      });
      if (!resolution.ok)
        throw new Error(
          `glass envelope ${core}: ${resolution.reasons.join("; ")}`,
        );
      return view4
        ? buildSphereInversionDE4(resolution.construction)
        : buildSphereInversionDE(resolution.construction);
    };
    const siDe = siBuild();
    const bounds = {
      boundingRadius: siDe.boundingRadius,
      visibleBoundingRadius: siDe.boundingRadius,
    };
    const studio = createGlassStudioBackground().custom!;
    // One optical material per generation, as in the live renderer.
    const { materials, colors, trapIndices } = sphereInversionShadeSlots(
      sphereInversionGenerationSlots(siDe.depth),
      block,
      siDe.boundingRadius,
      true,
    );
    if (!materials || !materials.optics) {
      throw new Error(
        `transport envelope ${core}: the optics-authored wire resolved ${materials === null ? "null" : "no optics"} — the fixture must compile the transport`,
      );
    }

    const retainedBytes =
      SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH *
        SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT *
        (SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES + 8) +
      materials.slots.length * 32 +
      transportLogDataBytes() +
      transportLogIndexBytes(16384) +
      transportWorkBytes(
        Math.min(
          SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH *
            SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT,
          SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
        ),
        TRANSPORT_PATH_BYTES,
      ) +
      4 +
      // The joint pool's arenas past the settle's one-sample buffers
      // (the settle is unbudgeted, so the renderer takes it wherever
      // the size rules admit it; the device limits are generous here).
      Math.max(
        0,
        surfaceComputeJointArenaBytes(
          SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH *
            SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT,
          SURFACE_TRANSPORT_ENVELOPE_SETTLE_SAMPLES,
          {
            maxStorageBufferBindingSize: Infinity,
            maxBufferSize: Infinity,
          },
        ) -
          SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH *
            SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT *
            SURFACE_COMPUTE_JOINT_RAY_BYTES,
      );

    activity.setState("gpu", `Surface transport envelope — ${core}`);
    status(`transport envelope ${core}: creating SurfaceComputeRenderer…`);
    const siTarget = (target: SphereInversionDE): SurfaceComputeAnyTarget =>
      view4
        ? {
            kind: "sphereInversion4",
            de: target,
            groundPlane: room.groundPlane,
          }
        : {
            kind: "sphereInversion",
            de: target,
            groundPlane: room.groundPlane,
          };
    const createRenderer = (logOff = false) =>
      SurfaceComputeRenderer.create(siTarget(siDe), colors, trapIndices, {
        materials,
        opticsBackend: "sphereInversion",

        ...(logOff ? { transportLogOff: true } : {}),
      });
    const renderer = await createRenderer();
    try {
      const specFor = (
        width: number,
        height: number,
        tier: "preview" | "full" = "full",
        // The depth curve's per-depth wire: a construction's generation
        // slot count follows its depth, so its materials do too.
        override?: {
          materials: SurfaceMaterialSlots;
          maxDepth: number;
        },
      ): SurfaceComputeFrameSpec => {
        const preview = tier === "preview";
        const pose = buildSurfacePose(
          bounds,
          width,
          height,
          SURFACE_POSE_DIST_FACTOR,
          camera,
        );
        return {
          width,
          height,
          invProjView: surfaceInvProjView(bounds, pose),
          camPos: pose.ro,
          camForward: pose.fwd,
          focusDepth: surfaceCameraDepth(pose, [0, 0, 0]),
          // Both tiers share the full raster's geometric acceptance.
          acceptPixelEps:
            (2 * pose.tanHalf) / SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT,
          tracePixelEps: (2 * pose.tanHalf) / height,
          maxDepth: override?.maxDepth ?? siDe.depth,
          marchSteps: preview
            ? SURFACE_PREVIEW_MARCH_STEPS
            : SURFACE_FULL_MARCH_STEPS,
          shadowSteps: preview
            ? SURFACE_PREVIEW_SHADOW_STEPS
            : SURFACE_FULL_SHADOW_STEPS,
          aoTaps: preview ? SURFACE_PREVIEW_AO_TAPS : SURFACE_FULL_AO_TAPS,
          hitFloor: preview
            ? SURFACE_PREVIEW_HIT_FLOOR
            : SURFACE_FULL_HIT_FLOOR,
          lightDir: lightDirection(
            DEFAULT_SOLID_LIGHT_AZIMUTH,
            DEFAULT_SOLID_LIGHT_ELEVATION,
          ),
          ambient: DEFAULT_SOLID_AMBIENT,
          bgTop: [...studio.top],
          bgBottom: [...studio.bottom],
          groundPlane:
            presentationFloorSpec(
              room.groundPlane
                ? { center: [0, 0, 0], radius: bounds.boundingRadius }
                : null,
              {
                pattern: room.floorPattern,
                tileScale: room.floorTileScale,
                emission: room.floorEmission,
              },
            ) ?? undefined,
          envLight: DEFAULT_SURFACE_ENV_LIGHT,
          fogDensity: DEFAULT_FOG_DENSITY,
          fogTint: hexToRgb01(DEFAULT_FOG_TINT),
          fogTintStrength: DEFAULT_FOG_TINT_STRENGTH,
          colorSource: SURFACE_COLOR_SOURCES.indexOf("transform"),
          colorSpeed: DEFAULT_SURFACE_COLOR_SPEED,
          lut: null,
          lutVersion: 0,
          dither: true,
          materials: override?.materials ?? materials,
          ...(view4 ? { view4 } : {}),
        };
      };
      const previewSpec = specFor(
        SURFACE_TRANSPORT_ENVELOPE_PREVIEW_WIDTH,
        SURFACE_TRANSPORT_ENVELOPE_PREVIEW_HEIGHT,
        "preview",
      );
      const settleSpec = specFor(
        SURFACE_TRANSPORT_ENVELOPE_SETTLE_WIDTH,
        SURFACE_TRANSPORT_ENVELOPE_SETTLE_HEIGHT,
      );

      const observedSamples = new WeakMap<
        SurfaceComputeFrame,
        SurfaceTransportEnvelopeSample[]
      >();
      const runFrame = async (
        label: string,
        spec: SurfaceComputeFrameSpec,
        opts: { budgetMs?: number; samples?: number },
      ): Promise<SurfaceComputeFrame> => {
        const canvas = surfaceLabeledCanvas(
          dom,
          `transport-envelope-${core}-${label}`,
          `transport envelope ${core} — ${preset} (${label})`,
          spec.width,
          spec.height,
        );
        status(
          `transport envelope ${core}: rendering ${label} ${String(spec.width)}x${String(spec.height)}…`,
        );
        const sampleEvidence: SurfaceTransportEnvelopeSample[] = [];
        const frame = await renderer.renderFrame(spec, {
          ...opts,
          onSample: (sample, index) => {
            if (!sample.transport)
              throw new Error(
                `transport envelope ${core}: completed sample omitted transport`,
              );
            sampleEvidence.push({
              index,
              counts: { ...sample.counts },
              transport: {
                ...sample.transport,
                batchMs: [...sample.transport.batchMs],
              },
              maxBatchMs: Math.max(0, ...sample.transport.batchMs),
            });
          },
          onProgress: (pixels) => {
            drawSurfaceComputeFrame(canvas, pixels, spec.width, spec.height);
          },
        });
        if (!frame) {
          throw new Error(
            `transport envelope ${core}: ${label} resolved null — the production path produced no frame`,
          );
        }
        drawSurfaceComputeFrame(canvas, frame.pixels, spec.width, spec.height);
        if (!frame.transport) {
          throw new Error(
            `transport envelope ${core}: ${label} carried no transport tally — the optics gate did not reach the lane`,
          );
        }
        observedSamples.set(frame, sampleEvidence);
        return frame;
      };

      const toRowFrame = (
        frame: SurfaceComputeFrame,
      ): SurfaceTransportEnvelopeFrame => {
        const transport = frame.transport;
        if (!transport) {
          throw new Error(
            `transport envelope ${core}: frame lost its transport tally`,
          );
        }
        return {
          width: frame.width,
          height: frame.height,
          wallMs: frame.wallMs,
          gpuMs: frame.gpuMs,
          truncated: frame.truncated,
          counts: frame.counts,
          transport,
          maxBatchMs: Math.max(
            0,
            ...transport.batchMs,
            ...(observedSamples.get(frame) ?? []).map(
              (sample) => sample.maxBatchMs,
            ),
          ),
          sampleEvidence: observedSamples.get(frame) ?? [],
        };
      };

      const heapBefore = heapNow();
      // 1. The preview: the app's shape (1 sample) at the app's budget.
      const preview = await runFrame("preview", previewSpec, {
        budgetMs: SURFACE_TRANSPORT_ENVELOPE_PREVIEW_BUDGET_MS,
      });
      // 2. The preview repeat: determinism on completed frames, the
      // production-realistic reuse shape (steady raster, reused buffers).
      const repeat = await runFrame("preview-repeat", previewSpec, {
        budgetMs: SURFACE_TRANSPORT_ENVELOPE_PREVIEW_BUDGET_MS,
      });
      const byteIdentical =
        preview.truncated || repeat.truncated
          ? null
          : surfaceTransportBytesEqual(preview.pixels, repeat.pixels);
      // 3. The settle: the qualified 4-SPP convention, unbudgeted — the
      // app settle's own shape (the schedule is bounded by construction).
      const settle = await runFrame("settle", settleSpec, {
        samples: SURFACE_TRANSPORT_ENVELOPE_SETTLE_SAMPLES,
      });
      // 4. The cancel probe: a 1-sample settle-size frame cancelled
      // mid-flight; latency from cancel() to the null resolution is the
      // user-visible checkpoint. Retried at halved delays when the frame
      // completes before the cancel lands.
      let cancelProbe: SurfaceTransportEnvelopeRow["cancelProbe"] = {
        attempts: 0,
        delayMs: 0,
        latencyMs: 0,
        cancelledToNull: false,
      };
      const probeBase = Math.max(150, Math.round(preview.wallMs * 2));
      for (let attempt = 0; attempt < 3; attempt++) {
        const delayMs = Math.round(probeBase / 2 ** attempt);
        const done = renderer.renderFrame(settleSpec, {});
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        const t0 = performance.now();
        renderer.cancel();
        const cancelled = (await done) === null;
        if (cancelled) {
          cancelProbe = {
            attempts: attempt + 1,
            delayMs,
            latencyMs: performance.now() - t0,
            cancelledToNull: true,
          };
          break;
        }
      }
      // THE PENDING CHAIN'S REPLAY LOG A/B (sphere-inversion arms): the
      // log must move no pixel. The OFF renderer re-renders the same
      // preview raster twice — its cold frame prices the pending chain
      // without the log (the asymmetry is machine warmup only; a
      // first-touch effect was measured absent), and its warm repeat is
      // compared byte for byte with the log-on warm repeat, which is the
      // pin. The settle shapes are untouched.
      let logAB: SurfaceTransportEnvelopeRow["logAB"];
      status(`transport envelope ${core}: replay-log A/B…`);
      const offRenderer = await createRenderer(true);
      try {
        const offCold = await offRenderer.renderFrame(previewSpec, {
          budgetMs: SURFACE_TRANSPORT_ENVELOPE_PREVIEW_BUDGET_MS,
        });
        if (!offCold)
          throw new Error(`transport envelope ${core}: log A/B lost`);
        const offWarm = await offRenderer.renderFrame(previewSpec, {
          budgetMs: SURFACE_TRANSPORT_ENVELOPE_PREVIEW_BUDGET_MS,
        });
        if (!offWarm)
          throw new Error(`transport envelope ${core}: log A/B lost`);
        logAB = {
          coldOffMs: offCold.wallMs,
          coldOnMs: preview.wallMs,
          warmOffMs: offWarm.wallMs,
          byteIdenticalWarm:
            offWarm.truncated || repeat.truncated
              ? null
              : surfaceTransportBytesEqual(offWarm.pixels, repeat.pixels),
        };
      } finally {
        offRenderer.destroy();
      }

      const heapAfter = heapNow();
      const row: SurfaceTransportEnvelopeRow = {
        core,
        system: preset,
        backend: "sphereInversion",
        adapterLabel: renderer.adapterLabel,

        presetScene: {
          preset,
          previewSpec,
          settleSpec,
          conventions: [
            "Actual starter block (Glass material), room and saved view with fresh-app lighting/fog defaults",
            "Fixed 16:9 rasters: 256x144 preview at 1 sample; 512x288 settle at 4 samples (app default 8)",
            "Native acceptance height 288; app preview/full shadow and AO quality; the starter's own depth",
            "Renderer work only: no UI, presentation, adaptive preview governor or export encoding",
            `Production sphere-inversion continuation quantum: ${String(SPHERE_INVERSION_TRANSPORT_CHUNK_PATHS)} processed paths per submission`,
          ],
        },

        preview: toRowFrame(preview),
        previewRepeat: {
          wallMs: repeat.wallMs,
          byteIdentical,
          sampleEvidence: observedSamples.get(repeat) ?? [],
        },
        settle: {
          ...toRowFrame(settle),
          samples: SURFACE_TRANSPORT_ENVELOPE_SETTLE_SAMPLES,
        },
        cancelProbe,
        retainedBytes,
        ...(heapBefore !== undefined && heapAfter !== undefined
          ? { heapWatch: { beforeBytes: heapBefore, afterBytes: heapAfter } }
          : {}),
        ...(logAB ? { logAB } : {}),
      };
      rows.push(row);

      // THE DEPTH CURVE (sphere-inversion arms, when asked): the starter's
      // block at every depth the glass admission allows, one unbudgeted
      // preview-raster frame each, on a fresh renderer per depth (the
      // construction, its table and its generation slots all follow the
      // depth). Wall, census and worst submission per point: the curve a
      // later look decision is spent against.
      if (depthCurve) {
        for (
          let depth = 1;
          depth <= SPHERE_INVERSION_GLASS_MAX_DEPTH;
          depth++
        ) {
          const atDepth = siBuild(depth);
          const slots = sphereInversionShadeSlots(
            sphereInversionGenerationSlots(atDepth.depth),
            block,
            atDepth.boundingRadius,
            true,
          );
          if (!slots.materials?.optics)
            throw new Error(
              `glass depth curve ${core} D${String(depth)}: no optics wire`,
            );
          status(
            `glass depth curve ${core}: depth ${String(depth)} at ${String(SURFACE_TRANSPORT_ENVELOPE_PREVIEW_WIDTH)}x${String(SURFACE_TRANSPORT_ENVELOPE_PREVIEW_HEIGHT)}…`,
          );
          const curveRenderer = await SurfaceComputeRenderer.create(
            siTarget(atDepth),
            slots.colors,
            slots.trapIndices,
            { materials: slots.materials, opticsBackend: "sphereInversion" },
          );
          try {
            const frame = await curveRenderer.renderFrame(
              specFor(
                SURFACE_TRANSPORT_ENVELOPE_PREVIEW_WIDTH,
                SURFACE_TRANSPORT_ENVELOPE_PREVIEW_HEIGHT,
                "preview",
                { materials: slots.materials, maxDepth: atDepth.depth },
              ),
              {},
            );
            if (!frame?.transport)
              throw new Error(
                `glass depth curve ${core} D${String(depth)}: no frame or no transport tally`,
              );
            depthCurve.push({
              core,
              preset,
              depth,
              width: frame.width,
              height: frame.height,
              wallMs: frame.wallMs,
              hit: frame.counts.hit,
              resolved: frame.transport.resolved,
              unresolved: frame.transport.unresolved,
              invalid: frame.transport.invalid,
              maxBatchMs: Math.max(0, ...frame.transport.batchMs),
            });
          } finally {
            curveRenderer.destroy();
          }
          await new Promise<void>((resolve) => setTimeout(resolve));
        }
      }
    } finally {
      renderer?.destroy();
    }
    await new Promise<void>((resolve) => setTimeout(resolve));
  }
  return rows;
}
