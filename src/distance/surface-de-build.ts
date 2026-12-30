import { rootVisibleProbeIndices } from "../bounds/surface-de-bounds";
import { evaluateSurfaceNativeCarriersRaw } from "./surface-de-carriers";
import { prepareSurface } from "../bounds/surface-de-prepare";
import { NO_SYMMETRY } from "../bounds/surface-de-state";
import type {
  SurfaceDE,
  SurfaceDEBuildOptions,
} from "../bounds/surface-de-state";
import {
  SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT,
  calibrateSurfaceNativeCarriers,
} from "../look/surface-pattern";
import type { SurfaceNativeCarrierSample } from "../look/surface-pattern";
import type { SymmetryParams, Transform } from "../shape/types";

/**
 * Precompute the {@link SurfaceDE} for a system: what
 * `surface-de-prepare.ts` knows of it, and the calibration of the patterns that
 * follow the fractal's own orbit, which takes the estimator's descent to
 * measure.
 *
 * Throws when the system is ineligible (`analyzeSurfaceSystem`) — the app
 * gates on the analysis first, so reaching the throw is a bug.
 */
export function buildSurfaceDE(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY,
  options: SurfaceDEBuildOptions = {},
): SurfaceDE {
  const { probe, ...surface } = prepareSurface(
    transforms,
    finalTransform,
    symmetry,
    options,
  );
  const samples: SurfaceNativeCarrierSample[] = [];
  if (!options.patternless) {
    // Camera-independent native-trap calibration from exactly 256 evenly
    // strided points of the EXISTING seeded 8192-point RAW probe. 8192 / 256
    // is exactly 32, so the pilot reads point indices 0, 32, ..., 8160 without
    // running another chaos game or consulting the final lens. One sample per
    // calibration slot from whatever cloud the bounds build settled on (a
    // merged multi-window cloud keeps the stride integral: every window is
    // PROBE_POINTS, itself a whole multiple).
    const count = SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT;
    const stride = Math.max(1, Math.floor(probe.positions.length / 3 / count));
    const visible = rootVisibleProbeIndices(
      transforms,
      probe.transformIndices,
      probe.count,
    );
    for (let i = 0; i < count; i++) {
      const at =
        3 *
        (visible === null
          ? i * stride
          : visible[Math.floor((i * visible.length) / count)]);
      samples.push(
        evaluateSurfaceNativeCarriersRaw(
          surface,
          probe.positions[at],
          probe.positions[at + 1],
          probe.positions[at + 2],
        ),
      );
    }
  }
  return {
    ...surface,
    patternCalibration: calibrateSurfaceNativeCarriers(samples),
  };
}
