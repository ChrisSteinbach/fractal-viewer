/**
 * The 4D tracer's fragment source: every variant arm in one template,
 * resolved per variant by surface-material-4d-assembler.ts.
 */
import { SURFACE4_CONDENSATION_DECLS_GLSL } from "./surface-material-4d-glsl-condensation";
import {
  SURFACE4_SLAB_HELPERS_GLSL,
  SURFACE4_SECTOR_STEP_GLSL,
} from "./surface-material-4d-glsl-query";
import { SURFACE4_CERTIFICATE_GLSL } from "./surface-material-4d-glsl-certificate";
import { SURFACE4_DESCENT_GLSL } from "./surface-material-4d-glsl-descent";
import { SURFACE4_HIT_GLSL } from "./surface-material-4d-glsl-hit";
import { SURFACE_OUTPUTS_GLSL } from "./surface-material-glsl-outputs";
import {
  SURFACE4_MAP_UNIFORMS_GLSL,
  SURFACE4_SCENE_UNIFORMS_GLSL,
  SURFACE4_FRAME_UNIFORMS_GLSL,
} from "./surface-material-4d-glsl-uniforms";
import {
  SURFACE4_BALLOON_DECLS_GLSL,
  SURFACE4_BALLOON_UNION_GLSL,
} from "./surface-material-4d-glsl-balloon";
import {
  SURFACE4_GROUND_UNIFORMS_GLSL,
  SURFACE4_GROUND_PLANE_GLSL,
} from "./surface-material-4d-glsl-ground";
import { SURFACE4_MARCH_GLSL } from "./surface-material-4d-glsl-march";
import {
  SURFACE4_SHADING_DECLS_GLSL,
  SURFACE4_SHADING_GLSL,
} from "./surface-material-4d-glsl-shading";

export const SURFACE4_FRAGMENT = /* glsl */ `
${SURFACE4_MAP_UNIFORMS_GLSL}
${SURFACE4_CONDENSATION_DECLS_GLSL}
${SURFACE4_SCENE_UNIFORMS_GLSL}
${SURFACE4_GROUND_UNIFORMS_GLSL}
${SURFACE4_SHADING_DECLS_GLSL}
${SURFACE4_FRAME_UNIFORMS_GLSL}
${SURFACE_OUTPUTS_GLSL}

${SURFACE4_SLAB_HELPERS_GLSL}

${SURFACE4_SECTOR_STEP_GLSL}

${SURFACE4_CERTIFICATE_GLSL}

${SURFACE4_BALLOON_DECLS_GLSL}
${SURFACE4_DESCENT_GLSL}

${SURFACE4_HIT_GLSL}

${SURFACE4_BALLOON_UNION_GLSL}
${SURFACE4_GROUND_PLANE_GLSL}
${SURFACE4_MARCH_GLSL}
${SURFACE4_SHADING_GLSL}
`;
