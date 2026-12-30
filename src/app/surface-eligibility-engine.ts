/** Which engine an accepted route runs on, and how long WebGL would take. */
import { buildSurfaceDE } from "../distance/surface-de-build";
import { deHasFolds } from "../distance/surface-de-query";
import type { SurfaceDE } from "../bounds/surface-de-state";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import type { AppState } from "./state-model";
import { SURFACE_MAX_MAPS } from "../surface/surface-system-program";
import type { SurfaceRouteKind } from "./surface-eligibility-types";
import { surfaceDescentRecordCount } from "./surface-eligibility-capacity";

/**
 * Whether a 3D IFS session entered on `doc`, built into `de`, runs on
 * WebGPU compute: the session's own choice (`surface-plan.ts`), for the live
 * session and for one not yet entered (the Timeline's leg verdicts,
 * `surface-leg-verdict.ts`), so the two cannot disagree. The other kinds
 * need no test: every escape-time, bulb and 4D session is compute-shaped.
 *
 * Fold sessions go to compute: base-map folds or a fold FINAL lens (the
 * kernel wraps either core in descendLens's branch sweep, so the
 * lens-over-affine field class routes here too, off the fragile fold GLSL
 * entirely). Plain affine systems use WebGL's refined estimator and grid
 * unless an authored rig needs compute's separately scheduled surface and
 * mist visibility, or real light, which only compute draws. A live OPTICS
 * wire prefers compute the same way, but the session's derived materials
 * decide that, so surface-plan.ts sees to it: the closed-solid
 * backend the routing admits on
 * condensation sessions is a compute capability (the GLSL fallback keeps
 * the lane for a hardware rasterizer, the software strip still strips it).
 * One more clause is CAPACITY, not shape: a system past the WebGL tracer's
 * fixed uniform arrays (the eligibility gate's own records formula, the
 * 24/48 split one dimension down) has NO WebGL arm to fall back to, so it
 * is compute-only past 24 exactly as the 4D sessions are compute-only past
 * theirs, and refused at the gate when compute is unavailable.
 * `computeForced` is the `?surfacecompute` diagnostic hatch.
 */
export function surfaceComputePreferred(
  de: SurfaceDE,
  doc: Pick<AppState, "surface" | "transforms" | "symmetry" | "schedule">,
  computeAvailable: boolean,
  computeForced: boolean,
): boolean {
  return (
    computeAvailable &&
    (deHasFolds(de) ||
      de.foldFinal !== null ||
      computeForced ||
      doc.surface.lighting !== undefined ||
      doc.surface.realLight !== undefined ||
      surfaceDescentRecordCount(
        doc.transforms,
        doc.symmetry,
        doc.schedule ?? null,
      ) > SURFACE_MAX_MAPS)
  );
}

/** From how much work for one distance query, as parts times levels, WebGL
 * takes many minutes over a shape of folds or one lit by lamps. */
export const SURFACE_WEBGL_QUERY_STEPS = 400;

/**
 * Whether it does over this scene. A shape whose copies shrink slowly goes
 * through many levels for every distance. Folds multiply its paths at each of
 * them, and for a lamp's soft shadow every pixel asks again and again. MEASURED
 * in `docs/surface-real-light.md` ("Ready-made scenes"). Escape-time families
 * follow one orbit a query and have no such levels; folds in 4D never reach
 * WebGL.
 *
 * It decides for a scene that opens by itself, and never refuses one: whoever
 * presses Surface gets the picture, with its progress shown.
 */
export function surfaceTakesMinutesOnWebgl(
  doc: Pick<
    AppState,
    | "surface"
    | "transforms"
    | "finalTransform"
    | "symmetry"
    | "schedule"
    | "condensationDepthBand"
  >,
  kind: SurfaceRouteKind | null,
): boolean {
  if (kind !== "ifs" && kind !== "ifs4") return false;
  const { transforms, symmetry, finalTransform = null, schedule = null } = doc;
  const options = {
    condensationDepthBand: doc.condensationDepthBand,
    schedule,
  };
  let asksAgain = !!doc.surface.lighting?.lights.length;
  let levels: number;
  if (kind === "ifs") {
    const de = buildSurfaceDE(transforms, finalTransform, symmetry, options);
    asksAgain ||= deHasFolds(de);
    levels = de.maxDepth;
  } else {
    levels = buildSurfaceDE4(
      transforms,
      finalTransform,
      symmetry,
      options,
    ).maxDepth;
  }
  const parts = surfaceDescentRecordCount(transforms, symmetry, schedule);
  return asksAgain && parts * levels > SURFACE_WEBGL_QUERY_STEPS;
}
