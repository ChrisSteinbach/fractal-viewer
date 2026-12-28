/**
 * The shape trap and condensation state a 3D material carries: live
 * uniforms, the baked halves a rebuild reads back, and the trap's
 * resolve-then-apply install.
 */
import {
  type ResolvedShapeTrap,
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  resolveShapeTrap,
} from "../fractal/shape-trap";
import type { ShapeSpec } from "../fractal/shapes";
import type { ShapeTrap } from "../fractal/types";
import type * as THREE from "three";

/**
 * Push the shape trap's LIVE uniforms — `resolveShapeTrap`'s pose/mode
 * fields, the half of the wire that moves without a recompile (the baked
 * half — shape + normalizer — rides the fragment source, so a SPEC change
 * goes through {@link setEscapeSystem}/{@link setBulbSystem} instead).
 * scene.ts calls this on every trap pose/threshold/fade edit.
 */
export function setSurfaceShapeTrapUniforms(
  material: THREE.ShaderMaterial,
  rt: ResolvedShapeTrap,
): void {
  const u = material.uniforms;
  const m = rt.invRot;
  (u.uTrapInvRot.value as THREE.Matrix3).set(
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
  );
  (u.uTrapPose.value as THREE.Vector4).set(
    rt.position[0],
    rt.position[1],
    rt.position[2],
    rt.invScale,
  );
  (u.uTrapParams.value as THREE.Vector4).set(rt.mode, rt.threshold, rt.fade, 0);
  (u.uTrapGeometryLevels.value as THREE.Vector2).set(
    Math.min(SHAPE_TRAP_GEOMETRY_LEVEL_MAX, rt.geometryLevelMin),
    Math.min(SHAPE_TRAP_GEOMETRY_LEVEL_MAX, rt.geometryLevelMax),
  );
}

/** The trap SPEC a material's compiled program bakes, recovered from the
 * install key — what lets the orthogonal recompose sites (balloon, floor,
 * materials) thread the trap through a rebuild they trigger mid-session,
 * exactly as they thread every define. JSON round-trips f64 exactly, so
 * the re-baked constants are the installed ones to the bit. */
export function materialTrapSpec(
  material: THREE.ShaderMaterial,
): ShapeSpec | null {
  if (material.defines.SURFACE_SHAPE_TRAP !== 1) return null;
  const key = (material.userData as { surfaceTrapShapeKey?: string | null })
    .surfaceTrapShapeKey;
  return key ? (JSON.parse(key) as ShapeSpec) : null;
}

/** The escape-only resolved geometry arm, threaded through orthogonal
 * recompiles just like the baked trap spec. */
export function materialTrapGeometry(material: THREE.ShaderMaterial): number {
  return material.defines.SURFACE_TRAP_GEOMETRY === 1 ? 1 : 0;
}

export function materialCondensationSpecs(
  material: THREE.ShaderMaterial,
): ShapeSpec[] | null {
  if (material.defines.SURFACE_CONDENSATION !== 1) return null;
  return (
    (material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null })
      .surfaceCondensationShapes ?? null
  );
}

export interface ShapeTrapInstall {
  wantTrap: number;
  wantGeometry: number;
  spec: ShapeSpec | null;
  key: string | null;
  changed: boolean;
  resolved: ResolvedShapeTrap | null;
}

/** The trap half of a forward install, read-only: the rebuild key (the
 * SHAPE bakes into the fragment, so its identity must key the program
 * exactly as a define does) and the resolved live block. */
export function resolveShapeTrapInstall(
  material: THREE.ShaderMaterial,
  trap: ShapeTrap | null,
): ShapeTrapInstall {
  const spec = trap ? trap.shape : null;
  const key = spec ? JSON.stringify(spec) : null;
  const data = material.userData as { surfaceTrapShapeKey?: string | null };
  const resolved = trap ? resolveShapeTrap(trap) : null;
  return {
    wantTrap: resolved ? 1 : 0,
    wantGeometry: resolved?.geometry ? 1 : 0,
    spec,
    key,
    changed: (data.surfaceTrapShapeKey ?? null) !== key,
    resolved,
  };
}

/** Store the trap's rebuild key and push its live uniforms. Shared by the
 * two forward installers so neither can drift. */
export function applyShapeTrapInstall(
  material: THREE.ShaderMaterial,
  install: ShapeTrapInstall,
): void {
  (
    material.userData as { surfaceTrapShapeKey?: string | null }
  ).surfaceTrapShapeKey = install.key;
  if (install.resolved) setSurfaceShapeTrapUniforms(material, install.resolved);
}
