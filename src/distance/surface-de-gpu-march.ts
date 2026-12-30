import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";

import {
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_EXHAUSTED,
} from "./surface-de-gpu-layout";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { HitSource } from "./surface-de-gpu-hit";
import type { ShadingSource } from "./surface-de-gpu-shading";

export type MarchSource = ReturnType<typeof buildMarch>;

export function buildMarch({
  settings,
  variants,
  hit,
  shading,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  hit: HitSource;
  shading: ShadingSource;
}) {
  const { lens, core4, tiling, balloon, shapeTrap, pattern, trapHelperText } =
    settings;
  const { marchSample, coverWinnerMarch } = variants;
  const { tiledHitInfoText } = hit;
  const { marchMissStatus, statusStore, marchGate } = shading;

  // Keep every non-finite march emission unchanged. The finite primary
  // shares the exact geometry queried by optical continuation; the hybrid
  // display DE remains available for normals, shadow and AO probes.
  const marchBody = `${marchGate}
${
  lens
    ? `  // Cancel only the swirl certificate's extra hit tolerance. Physical
  // pixel slopes remain unchanged for material footprints and shading.
  let lensEpsScale = select(1.0, 1.0 / params.${core4 ? "lens4Fold" : "lensFold"}.y,
    params.${core4 ? "lens4Params" : "lensParams"}.x == ${SURFACE_LENS_SWIRL}.0);
`
    : ""
}  var steps = u32(st.z);
  for (var sIt = 0u; sIt < params.stepsThisPass; sIt++) {
    if (t > tFar) {
      st.y = ${marchMissStatus};
      break;
    }
    if (steps >= params.marchSteps) {
      st.y = ${SURFACE_GPU_RAY_EXHAUSTED}.0;
      break;
    }
    let eps = max(params.pixelEps * t, params.hitFloorEps)${lens ? " * lensEpsScale" : ""};
${
  marchSample
    ? `    let sample = surfaceDEMarch(ro + rd * t, eps, li);
    let d = sample.y;`
    : "    let d = surfaceDE(ro + rd * t, eps, li);"
}
    // Persist the last evaluation for diagnostics, INCLUDING the terminal
    // HIT sample. ${
      coverWinnerMarch
        ? "A cover hit overwrites it just below."
        : "Shade never reads this lane."
    }
    st.w = d;
    steps++;
    if (d < eps) {
      st.y = ${SURFACE_GPU_RAY_HIT}.0;${
        coverWinnerMarch
          ? `
      // THE WINNING PIECE: shade reads which cover sample this hit is on.
      st.w = slabWinS;`
          : ""
      }
      break;
    }
    t += ${marchSample ? "sample.x" : "d"} * params.stepScale;
  }
  st.x = t;
  st.z = f32(steps);
  states[ray] = st;${statusStore("  ")}`;

  const hitLibrary = /* wgsl */ `
struct SurfaceHitInfo {
  firstChoice: i32,
  trap: f32,
  rings: f32,
  sheets: f32,
  // The slab hit's own place along the query segment,
  // in [-1, 1] of |w - w0| <= sliceHalfW. Written only by the 4D cores'
  // slabExt bodies — every other core (and the noslab variant) leaves
  // the constructor's 0, which pins the radius color to the slice plane
  // exactly as before.
  sStar: f32,${
    pattern
      ? `
  // Pattern only: the hit's raw attractor-frame SOURCE
  // point — the frame oracle's \`source4\` (surface-pattern-frame.ts's
  // frozen name), reconstructed by reversing the render's remaps in its
  // order (visible hit -> balloon source query -> inverse 4D view ->
  // final inverse; a fold final is the winning branch's already-resolved
  // tuple). Each core's hit-info fills it; the shade entry's pattern arm
  // is the one reader. Shading extras only, never part of distance
  // evaluation.
  source4: vec4f,`
      : ""
  }${
    shapeTrap
      ? `
  // Shape trap only: the [0, 1] palette coordinate the trap
  // accumulators produced (escape-de.ts's ONE formula) — the forward
  // hit-info orbits fill it, and the shade entry's color source 6 is the
  // one reader. Shading extras only, never part of distance evaluation.
  shapeTrap: f32,`
      : ""
  }${
    tiling
      ? `
  // Finite tiling only: the folded chamber point which supplied this
  // repeated copy's authored material. Height/radius/pattern use it;
  // normals, lighting and fog deliberately stay in visible world space.
  tilingPoint: vec4f,`
      : ""
  }${
    balloon
      ? `
  // Balloon only: the winning union term's SOURCE query
  // point — the pre-inversion geometry the height/radius color sources
  // read (the GLSL arm's cpos). Cores zero it; only the balloon
  // hit-info wrapper writes it.
  colorPos: vec3f,
  // Balloon only: WHICH union term won — the oracle's
  // \`BalloonDistance.shell\` attribution, 1.0 when the echo term took
  // the min STRICTLY (\`dS < dF\`) and 0.0 otherwise, so a tie goes to
  // the fractal exactly as the CPU convention does. Cores zero it; only
  // the balloon hit-info wrapper writes it, and the shade entry's tint
  // mix is the one reader.
  shell: f32,`
      : ""
  }
}

${trapHelperText}${tiledHitInfoText}`;
  return { marchBody, hitLibrary };
}
