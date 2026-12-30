/**
 * THE 4D TRACER'S SYSTEM PROGRAM, WITHOUT THE TRACER: the 4D twin of
 * `surface-system-program.ts`, one dimension up. What of a 4D system the
 * WebGL program compiles in ({@link surface4SystemWants}), the comparison
 * that decides a rebuild ({@link surface4SystemProgramMismatch}) and the
 * tracer's uniform-array capacity, apart from `surface-material-4d.ts`'s
 * GLSL for the same reason as the 3D twin's: the Surface leg verdict worker
 * judges programs without drawing them. The condensation key is the 3D
 * twin's, imported.
 */
import { surfaceHasRootOpacity } from "../fractal/surface-opacity";
import type { SurfaceDE4 } from "../fractal/surface-de-state-4d";
import { condensationShapeKey } from "./surface-system-program";
import type { ShapeSpec } from "../fractal/types";

/** Compile-time size of the per-map arrays — 24, matching the 3D tracer's
 * `SURFACE_MAX_MAPS`, so the 24-map presets (`twentyFourCell`, i.e.
 * `twentyFourCellFlake`) can be surfaced.
 *
 * The cap sat at 16 while the arrays lived in the DEFAULT uniform block,
 * where they cost ~8 of WebGL2's guaranteed 224 fragment uniform VECTORS
 * per slot (a mat4 array element takes 4 rows; a float or vec3 element
 * takes a whole row each — 4 + 1 + 1 + 1 + 1) — 24 slots would have been
 * 192 rows, plus the ~33 misc uniforms below, close enough to a link
 * failure on minimum-spec devices to be worth avoiding. The cap raise
 * moved them into the std140 uniform BLOCK declared in the fragment shader
 * (`surface-material-4d.ts`), which is budgeted separately: 24 slots of
 * mat4 + 3 vec4 = 24 * (64 + 16 + 16 + 16) = 2688 bytes of the 16 KB block
 * size (and 1 of the 12 fragment blocks) every WebGL2 device guarantees.
 * Raising the cap further is now a matter of how much per-ray DESCENT cost
 * the tracer can afford, not of uniform space.
 *
 * Kaleidoscope sectors are swept from uniforms rather than expanded into
 * slots (see surface-de-4d.ts's SYMMETRY section), so 24 slots means 24
 * transforms at ANY symmetry order. The app gates systems whose map count
 * exceeds it before entering the mode, so `setSurfaceSystem4` treats
 * overflow as a bug, not a degrade. */
export const SURFACE4_MAX_MAPS = 24;

/** The arms a 4D IFS DE asks the tracer to compile, as
 * {@link surface4SystemProgramMismatch} compares them: the part of
 * `surface4SystemVariant` that is the system's own (the 3D
 * `SurfaceSystemProgram`, one dimension up). The 4D descent has no fold
 * arm to flip: its segment-exact core sweeps fold branches either way. */
export interface Surface4SystemProgram {
  wantCondensation: 0 | 1;
  wantSchedule: 0 | 1;
  wantChaos: 0 | 1;
  /** Some map or emitter is at opacity 0, so the descent compiles the
   * root-visibility gate. WHICH one is a uniform. */
  wantHidden: 0 | 1;
  wantSwirlLens: 0 | 1;
  condensationKey: string | null;
}

/** {@link Surface4SystemProgram} plus the condensation shapes it keys. */
export interface Surface4SystemWants extends Surface4SystemProgram {
  condensationShapes: ShapeSpec[] | null;
}

/** {@link Surface4SystemWants} of `de`: what `surface4SystemVariant`
 * compares against the installed defines. */
export function surface4SystemWants(de: SurfaceDE4): Surface4SystemWants {
  const emitters = de.condensation?.emitters ?? [];
  const condensationShapes =
    emitters.length > 0 ? emitters.map((emitter) => emitter.shape) : null;
  return {
    wantCondensation: emitters.length > 0 ? 1 : 0,
    wantSchedule: de.schedule && de.schedule.depth > 0 ? 1 : 0,
    wantChaos: de.chaos ? 1 : 0,
    wantHidden: surfaceHasRootOpacity(de) ? 1 : 0,
    wantSwirlLens: de.foldFinal ? 1 : 0,
    condensationShapes,
    condensationKey: condensationShapes
      ? condensationShapeKey(condensationShapes)
      : null,
  };
}

/** Why the 4D tracer's program for `live` cannot draw `next` without a
 * rebuild, or null: every flip of `surface4SystemVariant` that reads the
 * system (the 3D `surfaceSystemProgramMismatch`, one dimension up). */
export function surface4SystemProgramMismatch(
  live: Surface4SystemProgram,
  next: Surface4SystemProgram,
): string | null {
  const flips: [boolean, string][] = [
    [
      live.wantCondensation !== next.wantCondensation ||
        live.condensationKey !== next.condensationKey,
      "the condensation shapes change",
    ],
    [
      live.wantSchedule !== next.wantSchedule,
      "the hybrid schedule appears or goes",
    ],
    [live.wantChaos !== next.wantChaos, "the xaos graph appears or goes"],
    [
      live.wantHidden !== next.wantHidden,
      "a transform hidden at opacity 0 appears or goes",
    ],
    [
      live.wantSwirlLens !== next.wantSwirlLens,
      "the swirl lens appears or goes",
    ],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}
