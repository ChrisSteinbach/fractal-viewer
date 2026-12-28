/**
 * THE 3D TRACER'S SYSTEM PROGRAM, WITHOUT THE TRACER: what of a system the
 * WebGL Surface program compiles in ({@link surfaceSystemWants}), the
 * comparison that decides a rebuild ({@link surfaceSystemProgramMismatch}),
 * the escape arm's post flag, and the tracer's uniform-array capacities.
 * The tracer installs and packs on these (and `surface-material.ts`
 * re-exports them);
 * they live apart so a caller that judges programs without drawing them
 * carries no GLSL. The Surface leg verdict worker is that caller
 * (`surface-leg-verdict-client.ts`): `surface-material.ts` builds its
 * fragment source at module load, so importing it put about 400 KB of
 * shader text into the worker's bundle.
 */
import type { EscapeDE } from "../fractal/escape-de";
import {
  SURFACE_FOLD_NONE,
  SURFACE_SHADE_DE_FAN_LIMIT_WEBGL,
  surfaceShadeDeWidth,
} from "../fractal/surface-de";
import { surfaceHasRootOpacity } from "../fractal/surface-opacity";
import type { SurfaceDE } from "../fractal/surface-de";
import type { ShapeSpec } from "../fractal/shapes";

/** Compile-time size of the per-map default-block arrays: at ~7
 * vec4-equivalents per slot (mat3 = 3, plus vec3 + float + vec3 + float),
 * 24 maps stays comfortably under WebGL2's guaranteed 224 fragment uniform
 * vectors. A live post stage is deliberately NOT another default-block
 * array: its 25 homogeneous matrices occupy a 1600-byte std140 UBO, within
 * WebGL2's guaranteed 16 KiB maximum-uniform-block-size minimum.
 *
 * Slots are BASE maps. Kaleidoscope copies used to be expanded into slots
 * of their own, so this budget doubled as a cap on `order * baseMaps` and
 * gated high orders out of the mode; the descent now sweeps sectors around
 * the base maps instead (three scalar uniforms, no slots), so the budget
 * is the bare active-map count at ANY order. The app gates on that count
 * before entering the mode, so `setSurfaceSystem`
 * (`surface-material-ifs-system.ts`)
 * treats overflow as a bug, not a degrade. */
export const SURFACE_MAX_MAPS = 24;

/** Condensation inverse records share the fixed 24-slot map wire. Ordinary
 * recursive maps occupy the prefix and symmetry-expanded C0 emitters are
 * appended; uMapCount remains the recursive count. */
export const SURFACE_MAX_RECORDS = SURFACE_MAX_MAPS;

/** The key a program's condensation arm is compiled for: its shapes. */
export function condensationShapeKey(shapes: readonly ShapeSpec[]): string {
  return JSON.stringify(shapes);
}

/** The arms a 3D IFS DE asks the tracer to compile, as
 * {@link surfaceSystemProgramMismatch} compares them: the part of
 * `surfaceSystemVariant` that is the system's own. The rest of a variant is
 * the material's state (the floor, the arm it sits on, the tiling, the
 * optics gate), which a continuous-motion leg holds fixed. */
export interface SurfaceSystemProgram {
  wantFolds: 0 | 1;
  /** Frontier width of the fold core's shading taps; 0 where the program
   * compiles no shading probe (affine cores, and under the fold lens). */
  wantShadeWidth: number;
  wantLens: 0 | 1;
  wantSchedule: 0 | 1;
  wantCondensation: 0 | 1;
  wantChaos: 0 | 1;
  /** Some map or emitter is at opacity 0, so the descent compiles the
   * root-visibility gate. WHICH one is a uniform. */
  wantHidden: 0 | 1;
  wantPost: 0 | 1;
  hasPosts: boolean;
  condensationKey: string | null;
}

/** {@link SurfaceSystemProgram} plus the condensation shapes it keys. */
export interface SurfaceSystemWants extends SurfaceSystemProgram {
  condensationShapes: ShapeSpec[] | null;
}

/** {@link SurfaceSystemWants} of `de`: what `surfaceSystemVariant`
 * compares against the installed defines. */
export function surfaceSystemWants(de: SurfaceDE): SurfaceSystemWants {
  const schedule = de.schedule && de.schedule.depth > 0 ? de.schedule : null;
  const emitters = de.condensation?.emitters ?? [];
  const hasFolds = de.maps.some((map) => map.foldKind !== SURFACE_FOLD_NONE);
  const hasPosts =
    (de.foldFinal !== null && de.foldFinal.postInvM !== null) ||
    de.maps.some((map) => map.postInvM !== null);
  const wantCondensation = emitters.length > 0 ? 1 : 0;
  const condensationShapes = wantCondensation
    ? emitters.map((emitter) => emitter.shape)
    : null;
  return {
    wantFolds: hasFolds ? 1 : 0,
    wantShadeWidth:
      hasFolds && !de.foldFinal
        ? surfaceShadeDeWidth(de, SURFACE_SHADE_DE_FAN_LIMIT_WEBGL)
        : 0,
    wantLens: de.foldFinal ? 1 : 0,
    wantSchedule: schedule ? 1 : 0,
    wantCondensation,
    wantChaos: de.chaos ? 1 : 0,
    wantHidden: surfaceHasRootOpacity(de) ? 1 : 0,
    wantPost: hasPosts ? 1 : 0,
    hasPosts,
    condensationShapes,
    condensationKey: condensationShapes
      ? condensationShapeKey(condensationShapes)
      : null,
  };
}

/** Why the 3D tracer's program for `live` cannot draw `next` without a
 * rebuild, or null: every flip of `surfaceSystemVariant` that reads the
 * system. The variant asks it of the installed material's program
 * (`installedSurfaceSystemProgram`); a continuous-motion leg's pre-flight
 * asks it of two frames that no material holds yet. */
export function surfaceSystemProgramMismatch(
  live: SurfaceSystemProgram,
  next: SurfaceSystemProgram,
): string | null {
  const flips: [boolean, string][] = [
    [
      live.wantFolds !== next.wantFolds,
      "the descent core changes (fold frontier vs affine ladders)",
    ],
    [live.wantLens !== next.wantLens, "the fold lens appears or goes"],
    [
      live.wantShadeWidth !== next.wantShadeWidth,
      "the shading taps' frontier width changes",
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
      live.wantPost !== next.wantPost || live.hasPosts !== next.hasPosts,
      "a post-affine appears or goes",
    ],
    [
      live.wantCondensation !== next.wantCondensation ||
        live.condensationKey !== next.condensationKey,
      "the condensation shapes change",
    ],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}

/** Whether an escape-time chain asks the forward arm for its post block:
 * the one part of `escapeSystemRebuild`'s program that is the chain's own
 * (the trap and tiling are the session's, which a continuous-motion leg
 * holds fixed). */
export function escapeSystemWantPost(de: EscapeDE): 0 | 1 {
  return de.links.some((link) => link.postM !== null) ? 1 : 0;
}
