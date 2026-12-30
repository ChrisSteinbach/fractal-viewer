/**
 * The 3D tracer's fragment source: every variant arm in one template,
 * resolved per variant by surface-material-assembler.ts.
 */
import { SURFACE_FOLD_BEAM_WIDTH } from "../fractal/surface-de-state";
import { SURFACE_CONDENSATION_DECLS_GLSL } from "./surface-material-glsl-condensation";
import {
  SURFACE_QUERY_HELPERS_GLSL,
  SURFACE_DESCENT_DOC_GLSL,
} from "./surface-material-glsl-query";
import { SURFACE_CERTIFICATE_GLSL } from "./surface-material-glsl-certificate";
import { sphereInversionArmGlsl } from "./surface-material-glsl-sphere-inversion";
import { SURFACE_ESCAPE_ARM_GLSL } from "./surface-material-glsl-escape";
import { SURFACE_BULB_ARM_GLSL } from "./surface-material-glsl-bulb";
import { SURFACE_MENGER_ARM_GLSL } from "./surface-material-glsl-menger";
import { SURFACE_SPHAIRA_ARM_GLSL } from "./surface-material-glsl-sphaira";
import {
  foldDescentGlsl,
  foldProbeGlsl,
  foldValueFormGlsl,
} from "./surface-material-glsl-fold";
import { SURFACE_FOLD_HIT_GLSL } from "./surface-material-glsl-fold-hit";
import { SURFACE_AFFINE_VALUE_GLSL } from "./surface-material-glsl-affine";
import {
  SURFACE_HIT_DOC_GLSL,
  SURFACE_AFFINE_HIT_GLSL,
} from "./surface-material-glsl-affine-hit";
import {
  SURFACE_LENS_CORE_RENAME_GLSL,
  SURFACE_FOLD_LENS_GLSL,
} from "./surface-material-glsl-lens";
import {
  SURFACE_MAP_UNIFORMS_GLSL,
  SURFACE_SCENE_UNIFORMS_GLSL,
  SURFACE_FRAME_UNIFORMS_GLSL,
} from "./surface-material-glsl-uniforms";
import { SURFACE_OUTPUTS_GLSL } from "./surface-material-glsl-outputs";
import {
  SURFACE_BALLOON_DECLS_GLSL,
  SURFACE_BALLOON_UNION_GLSL,
} from "./surface-material-glsl-balloon";
import {
  SURFACE_GROUND_UNIFORMS_GLSL,
  SURFACE_GROUND_PLANE_GLSL,
} from "./surface-material-glsl-ground";
import { SURFACE_MARCH_GLSL } from "./surface-material-glsl-march";
import {
  SURFACE_SHADING_DECLS_GLSL,
  SURFACE_SHADING_GLSL,
} from "./surface-material-glsl-shading";

/** `?surfshadewidth=N` (1..SURFACE_FOLD_BEAM_WIDTH) pins the probe width
 * for A/B runs, read once at module load like scene.ts's `?surfperf`; null
 * leaves it to the system. N equal to the beam width DISABLES the probe and
 * reproduces the pre-probe fragment source byte for byte, the WGSL twin's
 * A/A discipline (equal widths emit identical source). */
function pinnedShadeDeWidth(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("surfshadewidth");
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= SURFACE_FOLD_BEAM_WIDTH
    ? n
    : null;
}

/**
 * Assemble the fragment source for one shading-probe width, or for the
 * width each system's own define names (null, what ships);
 * `SURFACE_FOLD_BEAM_WIDTH` disables the probe and reproduces the
 * pre-probe source byte for byte. Exported for tests; the module ships
 * exactly one build (SURFACE_FRAGMENT below).
 */
export function buildSurfaceFragment(shadeDeWidth: number | null): string {
  return /* glsl */ `
${SURFACE_MAP_UNIFORMS_GLSL}
${SURFACE_CONDENSATION_DECLS_GLSL}
${SURFACE_SCENE_UNIFORMS_GLSL}
${SURFACE_GROUND_UNIFORMS_GLSL}
${SURFACE_SHADING_DECLS_GLSL}
${SURFACE_FRAME_UNIFORMS_GLSL}
${SURFACE_OUTPUTS_GLSL}

${SURFACE_QUERY_HELPERS_GLSL}

${SURFACE_CERTIFICATE_GLSL}

${SURFACE_DESCENT_DOC_GLSL}
${SURFACE_BALLOON_DECLS_GLSL}
#if SURFACE_SPHERE_INVERSION
${sphereInversionArmGlsl()}
#else
#if SURFACE_ESCAPE
${SURFACE_ESCAPE_ARM_GLSL}
#else
#if SURFACE_BULB
${SURFACE_BULB_ARM_GLSL}
#else

#if SURFACE_MENGER
${SURFACE_MENGER_ARM_GLSL}
#else
#if SURFACE_SPHAIRA
${SURFACE_SPHAIRA_ARM_GLSL}
#else
${SURFACE_LENS_CORE_RENAME_GLSL}

#if SURFACE_FOLDS
${foldDescentGlsl("surfaceDE", "FOLD_W")}${foldProbeGlsl(shadeDeWidth)}
#else
${SURFACE_AFFINE_VALUE_GLSL}
#endif

${foldValueFormGlsl(shadeDeWidth)}

${SURFACE_HIT_DOC_GLSL}
#if SURFACE_FOLDS
${SURFACE_FOLD_HIT_GLSL}
#else
${SURFACE_AFFINE_HIT_GLSL}
#endif

${SURFACE_FOLD_LENS_GLSL}

// Closes SURFACE_SPHAIRA's #else arm, then SURFACE_MENGER's #else arm,
// then SURFACE_BULB's #else arm, then SURFACE_ESCAPE's: everything from
// the fold-lens rename through the lens wrapper exists only when NEITHER
// forward-orbit variant (escape, bulb), the menger carve, nor the
// sphairahedron fold is on.
#endif
#endif
#endif
#endif
#endif

${SURFACE_BALLOON_UNION_GLSL}
${SURFACE_GROUND_PLANE_GLSL}
${SURFACE_MARCH_GLSL}
${SURFACE_SHADING_GLSL}
`;
}

/** The one shipped fragment source: the probe width is the system's define
 * unless `?surfshadewidth` pinned it at module load. */
export const SURFACE_FRAGMENT = buildSurfaceFragment(pinnedShadeDeWidth());
