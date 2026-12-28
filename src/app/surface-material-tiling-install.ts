/**
 * The tiling installed on a tracer material: what it compiles, when
 * replacing it regenerates the program, and its live uniforms. Both
 * dimensions install through here.
 */
import { LATTICE_PRESENTATION_RADIUS_MULT } from "../fractal/lattice-march";
import {
  LATTICE_TILING_CODE,
  type ResolvedFiniteTiling,
  type ResolvedLatticeTiling,
  type ResolvedTiling,
  TILING_GROUP_INFO,
  isCanonicalResolvedLatticeTiling,
  isResolvedLatticeTiling,
  tilingGroupCode,
} from "../fractal/tiling";
import type * as THREE from "three";
import { shapeMeshIds } from "../fractal/shapes";

/** Read the tiling block currently installed on a GLSL material. Kept in
 * userData because finite roots, the tiling kind, and the optional clip are
 * baked source; the selector and lattice half-cell are live uniforms. */
export function materialSurfaceTiling(
  material: THREE.ShaderMaterial,
  fourD = false,
): ResolvedTiling | null {
  const data = material.userData as {
    surfaceTiling?: ResolvedTiling | null;
    surfaceTiling4?: ResolvedTiling | null;
  };
  return (fourD ? data.surfaceTiling4 : data.surfaceTiling) ?? null;
}

/** The tiling block's baked-source identity. Lattice scale and the authority
 * radius are live state: only a kind/clip or dimension change alters
 * generated source. Keeps the finite key's exact historical bytes. ONE
 * definition: {@link installSurfaceTiling} stores it and
 * {@link surfaceTilingWouldChange} compares against the stored one. */
function surfaceTilingKey(tiling: ResolvedTiling | null): string | null {
  if (tiling === null) return null;
  if (isResolvedLatticeTiling(tiling)) {
    return JSON.stringify({
      kind: "lattice",
      clip: tiling.clip,
      fadeStartRadiusMult:
        tiling.presentation.fadeStartRadius / tiling.presentation.contentRadius,
    });
  }
  return JSON.stringify({ group: tiling.group, clip: tiling.clip });
}

function installedSurfaceTilingKey(
  material: THREE.ShaderMaterial,
  fourD: boolean,
): string | null {
  const data = material.userData as {
    surfaceTilingKey?: string | null;
    surfaceTilingKey4?: string | null;
  };
  return fourD
    ? (data.surfaceTilingKey4 ?? null)
    : (data.surfaceTilingKey ?? null);
}

/** Whether {@link installSurfaceTiling} would report a baked-source change
 * for `tiling` — read-only, for a variant decision taken before anything is
 * installed. */
export function surfaceTilingWouldChange(
  material: THREE.ShaderMaterial,
  tiling: ResolvedTiling | null,
  fourD = false,
): boolean {
  return (
    installedSurfaceTilingKey(material, fourD) !== surfaceTilingKey(tiling)
  );
}

/** Validate and install the material-side compile gate. Returns whether the
 * baked group/clip changed, so the owning system setter can rebuild exactly
 * once alongside its other source-regenerating state. */
export function installSurfaceTiling(
  material: THREE.ShaderMaterial,
  tiling: ResolvedTiling | null,
  fourD = false,
  authorityRadius?: number,
): boolean {
  const expectedDim = fourD ? 4 : 3;
  let lattice: ResolvedLatticeTiling | null = null;
  let finite: ResolvedFiniteTiling | null = null;
  if (tiling !== null) {
    if (isResolvedLatticeTiling(tiling)) lattice = tiling;
    else finite = tiling;
  }
  if (lattice && !isCanonicalResolvedLatticeTiling(lattice)) {
    throw new RangeError(
      "Surface lattice tiling must use resolveTiling's canonical resolved geometry",
    );
  }
  if (lattice && lattice.radius !== authorityRadius) {
    throw new RangeError(
      `Surface lattice radius ${lattice.radius} does not match the estimator authority ${String(authorityRadius)}`,
    );
  }
  const canonicalInfo = finite ? TILING_GROUP_INFO[finite.group] : null;
  if (finite && (!canonicalInfo || finite.info !== canonicalInfo)) {
    throw new RangeError(
      "Space tiling must use resolveTiling's canonical frozen group info",
    );
  }
  if (finite && finite.info.dim !== expectedDim) {
    throw new RangeError(
      `${finite.group} is ${finite.info.dim}D and cannot install on a ${expectedDim}D Surface material`,
    );
  }
  if (tiling?.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Space tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
  const balloonKey = fourD ? "SURFACE4_BALLOON" : "SURFACE_BALLOON";
  if (lattice && material.defines[balloonKey] === 1) {
    throw new RangeError(
      "Lattice tiling cannot compose with balloon: the infinite set has no finite enclosing ball for inversion",
    );
  }
  const key = surfaceTilingKey(tiling);
  const data = material.userData as {
    surfaceTiling?: ResolvedTiling | null;
    surfaceTiling4?: ResolvedTiling | null;
    surfaceTilingKey?: string | null;
    surfaceTilingKey4?: string | null;
  };
  const oldKey = installedSurfaceTilingKey(material, fourD);
  if (fourD) {
    data.surfaceTiling4 = tiling;
    data.surfaceTilingKey4 = key;
    if (tiling) material.defines.SURFACE4_TILING = 1;
    else delete material.defines.SURFACE4_TILING;
  } else {
    data.surfaceTiling = tiling;
    data.surfaceTilingKey = key;
    if (tiling) material.defines.SURFACE_TILING = 1;
    else delete material.defines.SURFACE_TILING;
  }
  material.uniforms.uTilingGroup.value = lattice
    ? LATTICE_TILING_CODE
    : finite
      ? tilingGroupCode(finite.group)
      : 0;
  material.uniforms.uTilingH.value = lattice ? lattice.h : 1;
  material.uniforms.uTilingPresentationR.value = lattice
    ? lattice.presentation.outerRadius
    : LATTICE_PRESENTATION_RADIUS_MULT;
  return oldKey !== key;
}
