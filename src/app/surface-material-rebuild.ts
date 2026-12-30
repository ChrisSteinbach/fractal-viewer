/**
 * Which installs regenerate the 3D program: the system variant a DE
 * selects, and each forward-orbit arm's rebuild reason.
 */
import type { EscapeDE } from "../fractal/escape-de";
import type { ResolvedTiling } from "../fractal/tiling";
import { SURFACE_SHADE_WIDTH_DEFINE } from "./surface-material-limits";
import type { ShapeTrap } from "../fractal/types";
import {
  type ShapeTrapInstall,
  materialTrapGeometry,
  resolveShapeTrapInstall,
} from "./surface-material-shape-install";
import type { SurfaceDE } from "../fractal/surface-de-state";
import {
  type SurfaceSystemProgram,
  type SurfaceSystemWants,
  escapeSystemWantPost,
  surfaceSystemProgramMismatch,
  surfaceSystemWants,
} from "./surface-system-program";
import type * as THREE from "three";
import { surfacePostBlockAttached } from "./surface-material-blocks";
import { surfaceTilingWouldChange } from "./surface-material-tiling-install";

/** What {@link setSurfaceSystem} selects for a DE on a 3D material, and
 * whether selecting it regenerates the program. */
export interface SurfaceSystemVariant extends SurfaceSystemWants {
  /** The first reason packing the DE regenerates the program, or null when
   * the pack writes uniforms only. */
  rebuild: string | null;
}

/** The program `material` holds, read back from its defines and stored
 * keys. Read raw where a define may never have been set, so an unset one
 * differs from every system's, as a fresh material must. */
function installedSurfaceSystemProgram(
  material: THREE.ShaderMaterial,
): SurfaceSystemProgram {
  const d = material.defines;
  const keys = material.userData as {
    surfaceCondensationShapeKey?: string | null;
  };
  return {
    wantFolds: d.SURFACE_FOLDS as 0 | 1,
    wantShadeWidth: (d[SURFACE_SHADE_WIDTH_DEFINE] as number | undefined) ?? 0,
    wantLens: d.SURFACE_FOLD_LENS as 0 | 1,
    wantSchedule: d.SURFACE_SCHEDULE === 1 ? 1 : 0,
    wantCondensation: d.SURFACE_CONDENSATION as 0 | 1,
    wantChaos: d.SURFACE_CHAOS === 1 ? 1 : 0,
    wantHidden: d.SURFACE_HIDDEN === 1 ? 1 : 0,
    wantPost: d.SURFACE_POST === 1 ? 1 : 0,
    hasPosts: surfacePostBlockAttached(material),
    condensationKey: keys.surfaceCondensationShapeKey as string | null,
  };
}

/**
 * The variant {@link setSurfaceSystem} selects for `de`: the compiled
 * descent pair (fold frontier vs affine ladders), whether the fold-lens
 * wrapper wraps it, and the schedule, condensation, chaos and post arms.
 * A define change forces a program rebuild —
 * rare at system-set time, and only when an arm actually flips.
 * READ-ONLY: the packer takes its rebuild decision from it, and a
 * continuous-motion block's in-place retarget refuses on a non-null
 * `rebuild` before packing anything — one predicate for both, so a
 * retarget can never relink by surprise.
 */
export function surfaceSystemVariant(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  tiling: ResolvedTiling | null,
): SurfaceSystemVariant {
  const wants = surfaceSystemWants(de);
  const {
    wantFolds,
    wantShadeWidth,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    hasPosts,
    condensationShapes,
    condensationKey,
  } = wants;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const d = material.defines;
  const program = surfaceSystemProgramMismatch(
    installedSurfaceSystemProgram(material),
    wants,
  );
  const flips: [boolean, string][] = [
    [program !== null, program ?? ""],
    [
      d.SURFACE_ESCAPE !== 0 || d.SURFACE_BULB !== 0,
      "the material is on a forward-orbit arm",
    ],
    [d.SURFACE_GROUND_PLANE !== plane, "the floor define is unresolved"],
    [
      d.SURFACE_SPHERE_INVERSION === 1 ||
        d.SURFACE_MENGER !== 0 ||
        d.SURFACE_SPHAIRA !== 0,
      "the material is on a subject-family arm",
    ],
    [
      surfaceTilingWouldChange(material, tiling),
      "the tiling's kind or clip changes",
    ],
  ];
  return {
    wantFolds,
    wantShadeWidth,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    hasPosts,
    condensationShapes,
    condensationKey,
    rebuild: flips.find(([flipped]) => flipped)?.[1] ?? null,
  };
}

/**
 * Whether a forward-orbit install regenerates the program, and why — the
 * first difference between what `arm` compiles for this post set, trap and
 * tiling and what the material holds. READ-ONLY and shared by both forward
 * packers ({@link setEscapeSystem}, {@link setBulbSystem}) and their
 * continuous-motion retargets, so a retarget can never relink by surprise.
 * The Mandelbulb's arm carries no posts and no trap geometry, so it asks
 * for neither.
 */
export function forwardSystemRebuild(
  material: THREE.ShaderMaterial,
  arm: "escape" | "bulb",
  wantPost: 0 | 1,
  trap: ShapeTrapInstall,
  tiling: ResolvedTiling | null,
): string | null {
  const d = material.defines;
  const onArm =
    arm === "escape"
      ? d.SURFACE_ESCAPE === 1 && d.SURFACE_BULB === 0
      : d.SURFACE_BULB === 1 && d.SURFACE_ESCAPE === 0;
  const wantGeometry = arm === "escape" ? trap.wantGeometry : 0;
  const flips: [boolean, string][] = [
    [!onArm, `the material is not on the ${arm} arm`],
    [
      d.SURFACE_FOLDS !== 0 ||
        d.SURFACE_FOLD_LENS !== 0 ||
        d.SURFACE_SCHEDULE === 1 ||
        d.SURFACE_CHAOS === 1 ||
        d.SURFACE_HIDDEN === 1 ||
        d.SURFACE_CONDENSATION !== 0,
      "a descent arm is still compiled",
    ],
    [
      d.SURFACE_SPHERE_INVERSION === 1 ||
        d.SURFACE_MENGER !== 0 ||
        d.SURFACE_SPHAIRA !== 0,
      "the material is on a subject-family arm",
    ],
    [
      (d.SURFACE_POST === 1 ? 1 : 0) !== wantPost ||
        surfacePostBlockAttached(material) !== (wantPost === 1),
      "a post-affine appears or goes",
    ],
    [
      d.SURFACE_SHAPE_TRAP !== trap.wantTrap ||
        materialTrapGeometry(material) !== wantGeometry ||
        trap.changed,
      "the shape trap changes",
    ],
    [
      surfaceTilingWouldChange(material, tiling),
      "the tiling's kind or clip changes",
    ],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}

/** {@link forwardSystemRebuild} for an escape-time chain. */
export function escapeSystemRebuild(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  trap: ShapeTrap | null,
  tiling: ResolvedTiling | null,
): string | null {
  return forwardSystemRebuild(
    material,
    "escape",
    escapeSystemWantPost(de),
    resolveShapeTrapInstall(material, trap),
    tiling,
  );
}

/** {@link forwardSystemRebuild} for the Mandelbulb. */
export function bulbSystemRebuild(
  material: THREE.ShaderMaterial,
  trap: ShapeTrap | null,
  tiling: ResolvedTiling | null,
): string | null {
  return forwardSystemRebuild(
    material,
    "bulb",
    0,
    resolveShapeTrapInstall(material, trap),
    tiling,
  );
}

/**
 * Whether a Menger-carve install regenerates the program, and why: the
 * carve's {@link forwardSystemRebuild}. READ-ONLY and shared by
 * {@link setMengerSystem} and {@link retargetMengerSystem}, so a retarget
 * can never relink by surprise. It reads no DE: the twist and the levels
 * are uniforms, so any carve fits a material already on the arm.
 */
export function mengerSystemRebuild(
  material: THREE.ShaderMaterial,
): string | null {
  const d = material.defines;
  const flips: [boolean, string][] = [
    [d.SURFACE_MENGER !== 1, "the material is not on the Menger carve arm"],
    [
      d.SURFACE_ESCAPE !== 0 ||
        d.SURFACE_BULB !== 0 ||
        d.SURFACE_SPHERE_INVERSION === 1,
      "another family's arm is still compiled",
    ],
    [
      d.SURFACE_FOLDS !== 0 ||
        d.SURFACE_FOLD_LENS !== 0 ||
        d.SURFACE_SCHEDULE === 1 ||
        d.SURFACE_CHAOS === 1 ||
        d.SURFACE_HIDDEN === 1 ||
        d.SURFACE_CONDENSATION !== 0,
      "a descent arm is still compiled",
    ],
    [
      d.SURFACE_POST === 1 || surfacePostBlockAttached(material),
      "a post-affine goes",
    ],
    [
      d.SURFACE_SHAPE_TRAP !== 0 || materialTrapGeometry(material) !== 0,
      "the shape trap goes",
    ],
  ];
  return flips.find(([flipped]) => flipped)?.[1] ?? null;
}
