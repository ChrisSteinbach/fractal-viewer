/**
 * Which installs regenerate the 4D program, and the state a rebuild reads
 * back off the material.
 */
import {
  type ResolvedTiling,
  isResolvedLatticeTiling,
} from "../fractal/tiling";
import type { ShapeSpec } from "../fractal/types";
import {
  type Surface4SystemProgram,
  type Surface4SystemWants,
  surface4SystemProgramMismatch,
  surface4SystemWants,
} from "./surface-system-program-4d";
import type { SurfaceDE4 } from "../fractal/surface-de-state-4d";
import { slabExact4 } from "../fractal/surface-de-4d";
import type * as THREE from "three";
import { surfaceTilingWouldChange } from "./surface-material-tiling-install";

/** The stored composed-slab gate (the tiling wall split's compile gate),
 * read by every source reassembly so an orthogonal toggle (ground plane,
 * balloon, materials, lighting) never drops the composed arm. */
export function material4SlabCapable(material: THREE.ShaderMaterial): boolean {
  return (
    (material.userData as { surface4SlabCapable?: boolean })
      .surface4SlabCapable ?? false
  );
}

/** What {@link setSurfaceSystem4} selects for a 4D DE, and whether
 * selecting it regenerates the program — the 3D packer's
 * `surfaceSystemVariant`, one dimension up. */
export interface Surface4SystemVariant extends Surface4SystemWants {
  slabCapable: boolean;
  /** The first reason packing the DE regenerates the program, or null when
   * the pack writes uniforms only. */
  rebuild: string | null;
}

/** The program `material` holds, read back from its defines and stored
 * key: raw where a define may never have been set, as the 3D twin reads. */
function installedSurface4SystemProgram(
  material: THREE.ShaderMaterial,
): Surface4SystemProgram {
  const d = material.defines;
  const keys = material.userData as {
    surfaceCondensationShapeKey4?: string | null;
  };
  return {
    wantCondensation: d.SURFACE4_CONDENSATION as 0 | 1,
    wantSchedule: d.SURFACE4_SCHEDULE === 1 ? 1 : 0,
    wantChaos: d.SURFACE4_CHAOS === 1 ? 1 : 0,
    wantHidden: d.SURFACE4_HIDDEN === 1 ? 1 : 0,
    wantSwirlLens: d.SURFACE4_SWIRL_LENS === 1 ? 1 : 0,
    condensationKey: keys.surfaceCondensationShapeKey4 ?? null,
  };
}

/**
 * The variant {@link setSurfaceSystem4} selects for `de` — condensation,
 * schedule, xaos and swirl-lens arms, plus the finite tiling wall split's
 * compile gate: the GLSL 4D estimator is the segment-exact affine descent,
 * so the composed arm emits for a finite group exactly when the system
 * keeps that exactness (`slabExact4` — no swirl final, no condensation, no
 * nonlinear fold branches). The lattice arm and a nonlinear fold set keep
 * the guard form, their slab refusals standing. READ-ONLY, shared by the
 * packer and a continuous-motion block's in-place retarget, which refuses
 * on a non-null `rebuild`.
 */
export function surface4SystemVariant(
  material: THREE.ShaderMaterial,
  de: SurfaceDE4,
  tiling: ResolvedTiling | null,
): Surface4SystemVariant {
  const wants = surface4SystemWants(de);
  const {
    wantCondensation,
    wantSchedule,
    wantChaos,
    wantHidden,
    wantSwirlLens,
    condensationShapes,
    condensationKey,
  } = wants;
  const slabCapable =
    tiling !== null &&
    !isResolvedLatticeTiling(tiling) &&
    wantCondensation === 0 &&
    wantSwirlLens === 0 &&
    slabExact4(de);
  const data = material.userData as { surface4SlabCapable?: boolean };
  const program = surface4SystemProgramMismatch(
    installedSurface4SystemProgram(material),
    wants,
  );
  const flips: [boolean, string][] = [
    [program !== null, program ?? ""],
    [
      (data.surface4SlabCapable ?? false) !== slabCapable,
      "the tiling wall split's exactness flips",
    ],
    [
      surfaceTilingWouldChange(material, tiling, true),
      "the tiling's kind or clip changes",
    ],
  ];
  return {
    wantCondensation,
    wantSchedule,
    wantChaos,
    wantHidden,
    wantSwirlLens,
    condensationShapes,
    condensationKey,
    slabCapable,
    rebuild: flips.find(([flipped]) => flipped)?.[1] ?? null,
  };
}

export function materialCondensationSpecs4(
  material: THREE.ShaderMaterial,
): ShapeSpec[] | null {
  if (material.defines.SURFACE4_CONDENSATION !== 1) return null;
  return (
    (material.userData as { surfaceCondensationShapes4?: ShapeSpec[] | null })
      .surfaceCondensationShapes4 ?? null
  );
}
