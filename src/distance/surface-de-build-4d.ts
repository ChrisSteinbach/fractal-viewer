import { rootVisibleProbeIndices } from "../bounds/surface-de-bounds";
import { surfaceNativeCarriers4Raw } from "./surface-de-carriers-4d";
import { prepareSurface4 } from "../bounds/surface-de-prepare-4d";
import { PROBE_POINTS } from "../bounds/surface-de-state";
import { NO_SYMMETRY4 } from "../bounds/surface-de-state-4d";
import type {
  SurfaceDE4,
  SurfaceDE4BuildOptions,
  SurfaceNativeCarriers4,
} from "../bounds/surface-de-state-4d";
import {
  SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT,
  calibrateSurfaceNativeCarriers,
} from "../look/surface-pattern";
import type { SymmetryParams, Transform } from "../shape/types";

/**
 * Precompute the {@link SurfaceDE4} for a system, as `surface-de-build.ts` does
 * for a 3D one: what `surface-de-prepare-4d.ts` knows of it, and the calibration
 * of the patterns that follow the fractal's own orbit.
 *
 * Throws when the system is ineligible (`analyzeSurfaceSystem4`) — the app
 * would gate on the analysis first, so reaching the throw is a bug.
 */
export function buildSurfaceDE4(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY4,
  options: SurfaceDE4BuildOptions = {},
): SurfaceDE4 {
  const { probe, ...surface } = prepareSurface4(
    transforms,
    finalTransform,
    symmetry,
    options,
  );
  const samples: SurfaceNativeCarriers4[] = [];
  if (!options.patternless) {
    // Native pattern calibration samples the RAW attractor in its production
    // carrier frame: origin-centred radius, no view rotor/slice, and no final
    // lens. The seeded probe is already paid for by the preparation; take
    // exactly 256 evenly-strided entries rather than launching another orbit or
    // letting camera coverage bias the span. A coverage-merged cloud is a
    // whole number of PROBE_POINTS windows, so the stride stays integral.
    const count = SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT;
    const stride = probe.count / count;
    if (
      !Number.isInteger(stride) ||
      stride < 1 ||
      probe.count % PROBE_POINTS !== 0
    ) {
      throw new Error(
        "surface-de-4d: native calibration requires the complete evenly-divisible raw probe",
      );
    }
    const visible = rootVisibleProbeIndices(
      transforms,
      probe.transformIndices,
      probe.count,
    );
    for (let i = 0; i < count; i++) {
      const at =
        visible === null
          ? i * stride
          : visible[Math.floor((i * visible.length) / count)];
      samples.push(
        surfaceNativeCarriers4Raw(surface, [
          probe.positions[at * 3],
          probe.positions[at * 3 + 1],
          probe.positions[at * 3 + 2],
          probe.w[at],
        ]),
      );
    }
  }
  return {
    ...surface,
    patternCalibration: calibrateSurfaceNativeCarriers(samples),
  };
}
