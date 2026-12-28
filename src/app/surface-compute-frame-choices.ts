/**
 * What a frame settles before it submits anything: its lighting, whether it
 * needs the thick slab kernels, what one hit batch may cost, and the prior its
 * first march slice is sized from. Pure.
 */

import { slabExact4 } from "../fractal/surface-de-4d";
import {
  resolveSurfaceLighting,
  surfaceLightingRuntime,
} from "../fractal/surface-lighting";
import { SURFACE_LENS_SWIRL } from "../fractal/swirl-lens";
import {
  SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
  SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
  SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
} from "./surface-compute-batches";
import {
  isDescentTarget,
  isFourDTarget,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

/** The frame's resolved lighting, and the runtime of this pass's sample.
 * Throws where the frame and the session's compiled kernels disagree. */
export function surfaceComputeFrameLighting(
  target: SurfaceComputeAnyTarget,
  spec: SurfaceComputeFrameSpec,
  /** Authored lighting is compiled into the session's kernels. */
  sessionLighting: boolean,
  sampleIndex: number,
) {
  if (sessionLighting !== (spec.lighting !== undefined)) {
    throw new Error(
      "Surface compute: lighting presence must match the session compile gate",
    );
  }
  const lighting = spec.lighting
    ? resolveSurfaceLighting(spec.lighting)
    : undefined;
  const runtime = lighting
    ? {
        ...(spec.lightingRuntime ??
          surfaceLightingRuntime({
            dimension: isFourDTarget(target) ? 4 : 3,
            boundingRadius: target.de.boundingRadius,
          })),
        sampleIndex: (spec.lightingRuntime?.sampleIndex ?? 0) + sampleIndex,
      }
    : undefined;
  return { lighting, runtime };
}

export function surfaceComputeFrameChoices(
  target: SurfaceComputeAnyTarget,
  spec: Pick<SurfaceComputeFrameSpec, "view4">,
) {
  const slabFrame = (spec.view4?.sliceHalfW ?? 0) > 0;
  // A thick frame of a fold set the exact segment refuses: every DE eval
  // is the sixteen-piece midpoint cover, so its hit batches aim at
  // {@link SURFACE_COMPUTE_COVER_HIT_CEILING_MS}.
  const coverFrame =
    slabFrame && target.kind === "ifs4" && !slabExact4(target.de);
  const hitCeilingMs = coverFrame
    ? SURFACE_COMPUTE_COVER_HIT_CEILING_MS
    : SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS;
  // A fold FINAL lens multiplies every march step by its branch sweep
  // — 27 boxfold / 3 spherefold / 81 mandelbox branches around the
  // core, discounted /8 for the prunes' measured-typical survival
  // (surfaceDescentCostWeight's factor, surface-de.ts) — so
  // first-slice sizing starts from a proportionally raised prior and
  // stays watchdog-safe before the EMA takes over. The SHADE side
  // carries no prior at all (see SURFACE_COMPUTE_SHADE_HIT_CAP_START):
  // its first batch is one workgroup whatever a prior would have said,
  // so scaling one only lengthened the climb back out. (Both FORWARD
  // kinds scale nothing: the orbit is phone-cheap — the bulb measured
  // 3.5x CHEAPER per eval than the fold mode (bulb-de.ts's verdict) —
  // and the pessimistic base prior only errs toward smaller first
  // slices. Affine 4D targets scale nothing either — the affine4
  // ladder starts from the same pessimistic base prior the 3D affine
  // class would. FOLD-shaped 4D targets scale: the base
  // prior absorbed the 3D fold class's 27/81-branch fans, and the 4D
  // fans are 3x wider — 81 boxfold / 243 mandelbox — so the first
  // slice scales by maxFan/27 (spherefold's 3 stays at the floor); a
  // 4D fold FINAL multiplies its own fan/8 exactly like the 3D lens.)
  const lensKind = isDescentTarget(target)
    ? target.de.foldFinal?.foldKind
    : undefined;
  const lensFan4 =
    target.kind === "ifs4" && lensKind !== undefined
      ? lensKind === 1
        ? 81
        : lensKind === 2
          ? 3
          : 243
      : undefined;
  const baseFoldScale =
    target.kind === "ifs4"
      ? Math.max(
          1,
          target.de.maps.reduce(
            (acc, m) =>
              Math.max(acc, m.foldKind === 1 ? 81 : m.foldKind === 3 ? 243 : 1),
            1,
          ) / 27,
        )
      : 1;
  const lensCostScale =
    baseFoldScale *
    (lensKind === undefined || lensKind === SURFACE_LENS_SWIRL
      ? 1
      : Math.max(
          1,
          (lensFan4 ?? (lensKind === 1 ? 27 : lensKind === 2 ? 3 : 81)) / 8,
        ));
  // The balloon union pays the inverted shell eval on top of the
  // fractal term — the balloon spike measured rest-state march steps
  // x1.25-2.06 over plain (value queries x1.00-1.27) — so the first
  // march slice's prior starts doubled; erring toward smaller first
  // slices is the safe direction, and the EMA takes over from the
  // first measurement.
  const balloonCostScale =
    (target.kind === "ifs" || target.kind === "ifs4") && target.balloon === true
      ? 2
      : 1;
  return {
    slabFrame,
    hitCeilingMs,
    initialRayStepUs:
      SURFACE_COMPUTE_INITIAL_RAY_STEP_US * lensCostScale * balloonCostScale,
  };
}

/** A frame's kernel of a pair: an ifs4 session holds a slab-free twin for
 * every frame without slice thickness, other sessions none. */
export function surfaceComputeSlabPipeline<T>(
  slabFrame: boolean,
  full: T,
  slabFree: T | null,
): T {
  return !slabFrame && slabFree !== null ? slabFree : full;
}
