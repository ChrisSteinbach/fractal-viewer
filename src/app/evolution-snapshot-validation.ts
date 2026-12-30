/**
 * Exact, rejecting runtime validator for crossover SceneSnapshot inputs.
 *
 * This is intentionally not the portable codec: it never repairs, clamps,
 * rounds, migrates, or drops a field. Every versioned object boundary has an
 * exhaustive key whitelist tied to its TypeScript interface, so a newly-added
 * document field fails compilation until crossover assigns a policy.
 *
 * This file is the document boundary: the scene's own field list, its map ids
 * and counts, the palettes one block needs from another, and the mesh budget.
 * Each domain's checks and field lists are in an `evolution-exact-*` module.
 */
import { MAX_TRANSFORMS } from "../chaos/chaos-game-prepare";
import { COLOR_MODES, FOUR_D_COLOR_MODES } from "../shape/types";
import { CUSTOM_PALETTE_ID } from "../look/palette";
import { BALLOON_PALETTE_IDS } from "./state-model";
import { PARAM } from "./state-params";
import { RENDER_STYLES } from "../points/points-style";
import type { SceneSnapshot } from "./scene-snapshot";
import { assertSceneCustomMeshBudget } from "./scene-mesh-assets";
import {
  axisColors,
  background,
  customPalette,
  hex,
  palette,
  symmetry,
} from "./evolution-exact-look";
import { flame, glass, solid, surface } from "./evolution-exact-renderers";
import {
  band,
  chainTwistBlock,
  depthLift,
  mengerTwistBlock,
  schedule,
  sphairahedronBlock,
  sphereInversionBlock,
  tiling,
  trap,
} from "./evolution-exact-subjects";
import { transform } from "./evolution-exact-transforms";
import { camera, fourD } from "./evolution-exact-view";
import {
  array,
  boolean,
  enumeration,
  object,
  param,
  required,
  type Fields,
} from "./evolution-exact-wire";

const SCENE_FIELDS = {
  transforms: true,
  finalTransform: true,
  schedule: true,
  condensationDepthBand: true,
  depthLift: true,
  shapeTrap: true,
  tiling: true,
  sphereInversion: true,
  numPoints: true,
  pointSize: true,
  colorMode: true,
  colorGamma: true,
  rampPaletteId: true,
  fourDColor: true,
  fourDDepthFade: true,
  renderStyle: true,
  showGuides: true,
  flame: true,
  solid: true,
  surface: true,
  symmetry: true,
  glowBrightness: true,
  background: true,
  customPalette: true,
  positionAxisColors: true,
  camera: true,
  fourD: true,
  balloonEcho: true,
  balloonRadius: true,
  balloonPaletteId: true,
  balloonCustomPalette: true,
  balloonTint: true,
  balloonTintStrength: true,
  fogDensity: true,
  fogTint: true,
  fogTintStrength: true,
  groundPlane: true,
  composedLook: true,
  glass: true,
  chainTwist: true,
  mengerTwist: true,
  sphairahedron: true,
} satisfies Fields<SceneSnapshot>;

/** Reject any non-exact or out-of-domain crossover authority in place. */
export function assertValidEvolutionSceneSnapshot(
  value: unknown,
): asserts value is SceneSnapshot {
  const scene = object(value, "snapshot", SCENE_FIELDS);
  const transforms = array(
    required(scene, "transforms", "snapshot"),
    "snapshot.transforms",
  );
  if (transforms.length < 1 || transforms.length > MAX_TRANSFORMS) {
    throw new RangeError("snapshot.transforms has an invalid count");
  }
  const ids = transforms.map(
    (item, index) => transform(item, `snapshot.transforms[${index}]`).id,
  );
  if (new Set(ids).size !== ids.length)
    throw new TypeError("snapshot.transforms has duplicate ids");
  if (scene.finalTransform !== undefined) {
    transform(scene.finalTransform, "snapshot.finalTransform");
  }
  if (scene.schedule !== undefined)
    schedule(scene.schedule, "snapshot.schedule");
  if (scene.condensationDepthBand !== undefined) {
    band(scene.condensationDepthBand, "snapshot.condensationDepthBand");
  }
  if (scene.depthLift !== undefined) {
    depthLift(scene.depthLift, "snapshot.depthLift");
  }
  if (scene.shapeTrap !== undefined)
    trap(scene.shapeTrap, "snapshot.shapeTrap");
  if (scene.tiling !== undefined) tiling(scene.tiling, "snapshot.tiling");
  if (scene.sphereInversion !== undefined) {
    sphereInversionBlock(scene.sphereInversion, "snapshot.sphereInversion");
  }
  if (scene.glass !== undefined) glass(scene.glass, "snapshot.glass");
  if (scene.chainTwist !== undefined) {
    chainTwistBlock(scene.chainTwist, "snapshot.chainTwist");
  }
  if (scene.mengerTwist !== undefined) {
    mengerTwistBlock(scene.mengerTwist, "snapshot.mengerTwist");
  }
  if (scene.sphairahedron !== undefined) {
    sphairahedronBlock(scene.sphairahedron, "snapshot.sphairahedron");
  }

  param(
    required(scene, "numPoints", "snapshot"),
    PARAM.numPoints,
    "snapshot.numPoints",
  );
  param(
    required(scene, "pointSize", "snapshot"),
    PARAM.pointSize,
    "snapshot.pointSize",
  );
  enumeration(
    required(scene, "colorMode", "snapshot"),
    COLOR_MODES,
    "snapshot.colorMode",
  );
  param(
    required(scene, "colorGamma", "snapshot"),
    PARAM.colorGamma,
    "snapshot.colorGamma",
  );

  const hasCustomPalette = scene.customPalette !== undefined;
  if (hasCustomPalette)
    customPalette(scene.customPalette, "snapshot.customPalette");
  palette(
    required(scene, "rampPaletteId", "snapshot"),
    "snapshot.rampPaletteId",
    hasCustomPalette,
  );
  enumeration(
    required(scene, "fourDColor", "snapshot"),
    FOUR_D_COLOR_MODES,
    "snapshot.fourDColor",
  );
  boolean(
    required(scene, "fourDDepthFade", "snapshot"),
    "snapshot.fourDDepthFade",
  );
  enumeration(
    required(scene, "renderStyle", "snapshot"),
    RENDER_STYLES,
    "snapshot.renderStyle",
  );
  boolean(required(scene, "showGuides", "snapshot"), "snapshot.showGuides");
  flame(
    required(scene, "flame", "snapshot"),
    "snapshot.flame",
    hasCustomPalette,
  );
  solid(
    required(scene, "solid", "snapshot"),
    "snapshot.solid",
    hasCustomPalette,
  );
  surface(
    required(scene, "surface", "snapshot"),
    "snapshot.surface",
    hasCustomPalette,
  );
  symmetry(required(scene, "symmetry", "snapshot"), "snapshot.symmetry");
  param(
    required(scene, "glowBrightness", "snapshot"),
    PARAM.glowBrightness,
    "snapshot.glowBrightness",
  );
  background(
    required(scene, "background", "snapshot"),
    "snapshot.background",
    hasCustomPalette,
  );

  if (scene.positionAxisColors !== undefined) {
    axisColors(scene.positionAxisColors, "snapshot.positionAxisColors");
  }
  if (scene.camera !== undefined) camera(scene.camera, "snapshot.camera");
  if (scene.fourD !== undefined) fourD(scene.fourD, "snapshot.fourD");
  if (scene.balloonEcho !== undefined)
    boolean(scene.balloonEcho, "snapshot.balloonEcho");
  if (scene.balloonRadius !== undefined) {
    param(scene.balloonRadius, PARAM.balloonRadius, "snapshot.balloonRadius");
  }
  const hasBalloonCustomPalette = scene.balloonCustomPalette !== undefined;
  if (hasBalloonCustomPalette) {
    customPalette(scene.balloonCustomPalette, "snapshot.balloonCustomPalette");
  }
  if (scene.balloonPaletteId !== undefined) {
    const selected = enumeration(
      scene.balloonPaletteId,
      BALLOON_PALETTE_IDS,
      "snapshot.balloonPaletteId",
    );
    if (selected === CUSTOM_PALETTE_ID && !hasBalloonCustomPalette) {
      throw new TypeError(
        "snapshot.balloonPaletteId requires its Custom palette payload",
      );
    }
  }
  if (scene.balloonTint !== undefined)
    hex(scene.balloonTint, "snapshot.balloonTint");
  if (scene.balloonTintStrength !== undefined) {
    param(
      scene.balloonTintStrength,
      PARAM.balloonTintStrength,
      "snapshot.balloonTintStrength",
    );
  }
  if (scene.fogDensity !== undefined)
    param(scene.fogDensity, PARAM.fogDensity, "snapshot.fogDensity");
  if (scene.fogTint !== undefined) hex(scene.fogTint, "snapshot.fogTint");
  if (scene.fogTintStrength !== undefined) {
    param(
      scene.fogTintStrength,
      PARAM.fogTintStrength,
      "snapshot.fogTintStrength",
    );
  }
  if (scene.groundPlane !== undefined)
    boolean(scene.groundPlane, "snapshot.groundPlane");
  if (scene.composedLook !== undefined && scene.composedLook !== true)
    throw new TypeError("snapshot.composedLook must be true when present");
  assertSceneCustomMeshBudget(value as SceneSnapshot);
}
