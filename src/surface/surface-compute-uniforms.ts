/**
 * The host half of the two uniforms a frame writes: the params block's run
 * fields and per-kind packer, and the shade block's fields. Pure: a target,
 * a frame spec and the session's gates in, values or bytes out. The wires
 * themselves are the packers' (`surface-de-gpu-pack*.ts`).
 */

import {
  backgroundShapeCode,
  type BackgroundShapeSpec,
  DEFAULT_BACKGROUND_SHAPE,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../look/background-shape";
import { PENTAGRID_UNIFORM_FLOATS } from "../look/pentagrid-floor";
import { resolveShapeTrap } from "../shape/shape-trap";
import {
  packBulbGpuParams,
  packEscapeGpuParams,
  packSurfaceGpuParams,
} from "../distance/surface-de-gpu-pack";
import {
  packEscape4GpuParams,
  packSphereInversion4GpuParams,
  packSphereInversionGpuParams,
  packSurface4GpuParams,
} from "../distance/surface-de-gpu-pack4";
import {
  packMenger4GpuParams,
  packMengerGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuParams,
} from "../distance/surface-de-gpu-pack-subjects";
import type { SurfaceGpuRunParams } from "../distance/surface-de-gpu-options";
import type { SurfaceGpuShadeParams } from "../distance/surface-de-gpu-shade";
import type {
  SurfaceLighting,
  SurfaceLightingRuntime,
} from "../look/surface-lighting";
import {
  isForwardTarget,
  isFourDTarget,
  sphereInversionGpuTablesFor,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

/** The session gates the shade block's fields depend on. */
export interface SurfaceComputeShadeSession {
  /** Authored lighting is compiled in. */
  lighting: boolean;
  /** The balloon ramp is allocated. */
  balloonPalette: boolean;
  /** The floor tail is compiled in (the target's `groundPlane` gate at
   * create; the pattern VALUE is live per frame). */
  floorPattern: boolean;
}

/** One dispatch's share of the params uniform: budgets and the camera. */
export function surfaceComputeRunParams(
  spec: SurfaceComputeFrameSpec,
  itemCount: number,
  steps: number,
): SurfaceGpuRunParams {
  const { width, height } = spec;
  return {
    itemCount,
    stepsThisPass: steps,
    marchSteps: spec.marchSteps,
    maxDepth: spec.maxDepth,
    hitFloor: spec.hitFloor,
    cutoff: 0,
    footprint: 0,
    fogDensity: spec.fogDensity,
    focusDepth: spec.focusDepth,
    pose: {
      ro: spec.camPos,
      right: [1, 0, 0],
      up: [0, 1, 0],
      fwd: spec.camForward,
      tanHalf: 0,
      aspect: width / Math.max(1, height),
      rasterWidth: width,
      rasterHeight: height,
      // The ACCEPTANCE slope: eps = max(pixelEps * t, hitFloorEps) in
      // the kernel's march — native-height derived, tier-independent.
      pixelEps: spec.acceptPixelEps,
    },
  };
}

/** The shade uniform's fields for one frame at one sub-pixel position. */
export function surfaceComputeShadeParams(
  session: SurfaceComputeShadeSession,
  spec: SurfaceComputeFrameSpec,
  pixelJitter: [number, number],
  lighting: SurfaceLighting | undefined,
  runtime: SurfaceLightingRuntime | undefined,
): SurfaceGpuShadeParams {
  const { width, height } = spec;
  // An absent bgOffset/bgExtent means an ordinary frame — this raster
  // IS the full image (module doc on SurfaceComputeFrameSpec).
  const bgOffset: [number, number] = spec.bgOffset ?? [0, 0];
  const bgExtent: [number, number] = spec.bgExtent ?? [width, height];
  // An absent bgShape means linear, the shape that shipped first.
  const bgShape: BackgroundShapeSpec = spec.bgShape ?? {
    kind: DEFAULT_BACKGROUND_SHAPE,
  };
  const bgCenter: [number, number] =
    bgShape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER;
  const bgScale: [number, number] = bgShape.scale ?? [1, 1];

  return {
    invProjView: spec.invProjView,
    lightDir: spec.lightDir,
    ambient: spec.ambient,
    lighting,
    lightingRuntime: runtime,
    lightingBackground: session.lighting && !!spec.lightingBackground,
    bgTop: spec.bgTop,
    bgBottom: spec.bgBottom,
    colorSpeed: spec.colorSpeed,
    tracePixelEps: spec.tracePixelEps,
    colorSource: spec.colorSource,
    shadowSteps: spec.shadowSteps,
    aoTaps: spec.aoTaps,
    dither: spec.dither,
    balloonPalette: session.balloonPalette && !!spec.balloonLut,
    fogTint: spec.fogTint,
    fogTintStrength: spec.fogTintStrength,
    // Ground and balloon kernels are mutually exclusive. Reuse the
    // balloon tint tail for the floor's shading-only appearance so the
    // frozen ShadeParams layout does not grow: (tile, emission, pattern).
    balloonTint: spec.groundPlane
      ? [
          spec.groundPlane.tileScale ?? 0.64,
          spec.groundPlane.emission ?? 0,
          spec.groundPlane.pattern ?? 0,
        ]
      : spec.balloonTint,
    balloonTintStrength: spec.balloonTintStrength,
    // The pattern arm's native-carrier calibration, present exactly
    // when the session compiled the pattern gate — the shade struct's
    // conditional member at 224 (the buffer was sized 240 above).
    patternCalibration:
      spec.materials?.pattern === true
        ? [
            spec.materials.patternCalibration.ringsLow,
            spec.materials.patternCalibration.ringsInvSpan,
            spec.materials.patternCalibration.sheetsLow,
            spec.materials.patternCalibration.sheetsInvSpan,
          ]
        : undefined,
    // The pentagrid floor's wire, present exactly when the session
    // compiled the floor tail (the target's groundPlane gate): the
    // spec's once-per-build packed wire packs verbatim into the tail,
    // so a live pattern/rule/palette/grout edit is a uniform rewrite.
    floorPentagrid:
      session.floorPattern && spec.groundPlane !== undefined
        ? (spec.groundPlane.pentagridWire ??
          new Float32Array(PENTAGRID_UNIFORM_FLOATS))
        : undefined,
    pixelJitter,
    envStrength: spec.envLight,
    bgOffset,
    bgExtent,
    bgCenter,
    bgScale,
    bgShape: backgroundShapeCode(bgShape.kind),
  };
}

/** What packs a target's params uniform, given the frame's own
 * blocks: 4D view, balloon, floor, shape trap. */
export function surfaceComputeParamsPacker(
  target: SurfaceComputeAnyTarget,
  spec: SurfaceComputeFrameSpec,
): (run: SurfaceGpuRunParams) => ArrayBuffer {
  // One packer per frame, kind-routed once: the 4D packer additionally
  // closes over the spec's live view (rotor/slice re-read per frame by
  // scene.ts) — an ifs4 frame without one is a contract bug, thrown
  // loud here rather than defaulted (a 4D frame with no pose has no
  // meaningful default).
  // A plane session's spec must carry the live floor block
  // (view4/balloon's required-throw discipline — the 336-byte kernel
  // struct has no meaningful default); a no-plane session ignores any
  // stray spec.groundPlane — its buffer never grew.
  const groundPlane =
    target.groundPlane === true
      ? (() => {
          const gp = spec.groundPlane;
          if (!gp) {
            throw new Error(
              "Surface compute: a ground-plane frame spec must carry groundPlane",
            );
          }
          return gp;
        })()
      : null;
  // The 4D kinds' live view, read once per frame — an ifs4/escape4
  // frame without one is a contract bug, thrown loud rather than
  // defaulted.
  const view4 = isFourDTarget(target)
    ? (() => {
        const v = spec.view4;
        if (!v) {
          throw new Error(
            `Surface compute: an ${target.kind} frame spec must carry view4`,
          );
        }
        return v;
      })()
    : null;
  // The trap session's live block, resolved once per frame — a
  // trap-kernel frame spec must carry the document block (the trap-grown
  // params struct has no meaningful default; the balloon's required-throw
  // discipline). A trap-free session ignores any stray spec.shapeTrap —
  // its buffer never grew.
  const shapeTrap =
    isForwardTarget(target) && target.shapeTrap !== undefined
      ? (() => {
          const st = spec.shapeTrap;
          if (!st) {
            throw new Error(
              "Surface compute: a shape-trap frame spec must carry shapeTrap",
            );
          }
          return resolveShapeTrap(st);
        })()
      : null;
  return target.kind === "sphereInversion"
    ? (run) =>
        packSphereInversionGpuParams(
          sphereInversionGpuTablesFor(target.de),
          run,
          groundPlane,
        )
    : target.kind === "sphereInversion4"
      ? (run) =>
          packSphereInversion4GpuParams(
            sphereInversionGpuTablesFor(target.de),
            view4!,
            run,
            groundPlane,
          )
      : target.kind === "menger"
        ? // The carve packer's own variant block: the twist rows +
          // levels word, the construction's box ball as both radii.
          (run) => packMengerGpuParams(target.de, run, groundPlane)
        : target.kind === "menger4"
          ? // The carve packer one dimension up, behind the 4D view
            // lift (the rotor transposed exactly packEscape4GpuParams's
            // dance).
            (run) => packMenger4GpuParams(target.de, view4!, run, groundPlane)
          : target.kind === "sphairahedron"
            ? // The fold packer's own variant block: the counts word,
              // the tables riding binding 1.
              (run) => packSphairaGpuParams(target.de, run, groundPlane)
            : target.kind === "sphairahedron4"
              ? // The fold packer one dimension up, behind the 4D view
                // lift (the rotor transposed exactly
                // packMenger4GpuParams's dance); the slab throws.
                (run) =>
                  packSphaira4GpuParams(target.de, view4!, run, groundPlane)
              : target.kind === "escape"
                ? (run) =>
                    packEscapeGpuParams(
                      target.de,
                      run,
                      groundPlane,
                      shapeTrap,
                      target.tiling ?? null,
                    )
                : target.kind === "escape4"
                  ? (run) =>
                      packEscape4GpuParams(
                        target.de,
                        view4!,
                        run,
                        groundPlane,
                        shapeTrap,
                        target.tiling ?? null,
                      )
                  : target.kind === "bulb"
                    ? // The escape packer's twin — one asymmetry, and it
                      // is inside packBulbGpuParams: the ORBIT bailout and the
                      // QUERY-space marching ball are different numbers for this
                      // object, so the frozen radii take the latter.
                      (run) =>
                        packBulbGpuParams(
                          target.de,
                          run,
                          groundPlane,
                          shapeTrap,
                          target.tiling ?? null,
                        )
                    : target.kind === "ifs4"
                      ? (() => {
                          // A balloon 4D session's spec must carry the live balloon
                          // block, exactly as a 3D one's does.
                          if (target.balloon === true) {
                            const balloon = spec.balloon;
                            if (!balloon) {
                              throw new Error(
                                "Surface compute: a balloon frame spec must carry balloon",
                              );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurface4GpuParams(
                                target.de,
                                view4!,
                                run,
                                balloon,
                                null,
                                target.tiling ?? null,
                              );
                          }
                          return (run: SurfaceGpuRunParams) =>
                            packSurface4GpuParams(
                              target.de,
                              view4!,
                              run,
                              null,
                              groundPlane,
                              target.tiling ?? null,
                            );
                        })()
                      : (() => {
                          // A balloon session's spec must carry the live balloon
                          // block (the R slider's per-frame door — view4's
                          // required-throw discipline; the 320-byte kernel struct
                          // has no meaningful default). A no-balloon session ignores
                          // any stray spec.balloon — its buffer is 288 bytes.
                          if (target.balloon === true) {
                            const balloon = spec.balloon;
                            if (!balloon) {
                              throw new Error(
                                "Surface compute: a balloon frame spec must carry balloon",
                              );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurfaceGpuParams(
                                target.de,
                                run,
                                balloon,
                                null,
                                target.tiling ?? null,
                              );
                          }
                          return (run: SurfaceGpuRunParams) =>
                            packSurfaceGpuParams(
                              target.de,
                              run,
                              null,
                              groundPlane,
                              target.tiling ?? null,
                            );
                        })();
}
