/**
 * The point cloud a scene asks for (`cloud-worker-core.ts`'s `CloudRequest`),
 * read off its document: what the live view sends to its worker, and what a
 * picture of a scene that is not on screen is made from.
 */
import type { MorphSystem } from "../remix/morph";
import { resolvePalette } from "../look/palette";
import { scenePartsAreNonFlat } from "../shape/scene-dimension";
import type { CloudParams } from "../points/cloud-generator";
import { morphSystemOf } from "./state-composition";
import type { AppState } from "./state-model";

/** Whether a scene's cloud is 4D: the point lift counts, unlike for Surface. */
export function cloudIsNonFlat(
  state: AppState,
  system: MorphSystem = morphSystemOf(state),
): boolean {
  return scenePartsAreNonFlat(
    system.transforms,
    system.finalTransform,
    system.symmetry,
    state.depthLift,
    state.sphereInversion,
    state.mengerTwist,
    system.sphairahedron ?? state.sphairahedron,
  );
}

/**
 * `system` is the sample of a morph in flight, which replaces what a morph
 * interpolates. The rest reads the document even then. On a load that is
 * already the target, so the target's block applies from the first sample:
 * the schedule, the depth lift and the two blocks that do not interpolate.
 */
export function documentCloudParams(
  state: AppState,
  system: MorphSystem = morphSystemOf(state),
): Omit<CloudParams, "numPoints" | "seed" | "replaced" | "fit"> {
  const { transforms, finalTransform, symmetry, tiling } = system;
  return {
    transforms,
    finalTransform,
    symmetry,
    schedule: state.schedule ?? null,
    // As authored. The worker resolves the estimator's radius, the clip's pose
    // and the images in its own realm: a resolved finite plan holds singletons
    // that a structured clone must not duplicate.
    tiling: tiling ?? null,
    // The balloon wins over a lattice. It travels along so that a late result
    // says which rule it was made under.
    balloonEcho: state.balloonEcho,
    sphereInversion: state.sphereInversion ?? null,
    mengerTwist: state.mengerTwist ?? null,
    // The one special shape that does interpolate.
    sphairahedron: system.sphairahedron ?? state.sphairahedron ?? null,
    depthLift: state.depthLift ?? null,
    fourD: cloudIsNonFlat(state, system),
    colorMode: state.colorMode,
    colorGamma: state.colorGamma,
    // Resolved: "custom" alone has no payload to cross to the worker with.
    rampPalette: resolvePalette(state.rampPaletteId, state.customPalette),
    positionAxisColors: state.positionAxisColors,
  };
}
