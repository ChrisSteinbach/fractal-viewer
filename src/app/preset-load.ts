/**
 * THE DOCUMENT A PRESET LOAD PRODUCES. {@link presetLoadState} is the whole
 * document edit of the Systems section's "Replace with preset": `scene-navigation.ts`'s
 * preset handler runs it inside its undoable edit, and a caller that asks
 * what a load WOULD make reads the same definition rather than restating
 * it. The preset menu's morph marks are that caller: each entry is judged
 * on the document its load would author.
 *
 * Every side table follows one of two rules. A table naming what the
 * preset IS a composition of (lens, kaleidoscope, schedule, trap, tiling
 * and the subject blocks) is both-directions: the preset installs its
 * entry, and every other preset CLEARS one. {@link clearCompositionBlocks}
 * is that clear, shared with the Surprise Me roll. A table naming a look the
 * preset was composed against (flame palette, floor room, backdrop) is
 * set-never-cleared: absent leaves the user's setting alone. Everything
 * else in the document (the balloon, fog, the Surface look) is the user's
 * and is kept, except after a ready-made scene: its look was composed for
 * the fractal being replaced (`AppState.composedLook`) and leaves with it.
 *
 * Pure: the handler keeps the side effects (the render-mode switch, the
 * backdrop repaint and the load hints).
 */
import {
  PRESET_FINALS,
  PRESET_GLASS,
  PRESET_MENGER_TWISTS,
  PRESET_PALETTES,
  PRESET_SCHEDULES,
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
  PRESET_SURFACE_PALETTES,
  PRESET_SURFACE_ROOMS,
  PRESET_SYMMETRIES,
  PRESET_TILINGS,
  PRESET_TRAPS,
} from "../examples/presets-tables";
import { presetTransforms } from "../examples/presets-catalog";
import type { RandomSystem } from "../remix/random-system";
import type { Preset } from "../examples/presets-catalog";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { applyPresetBackground } from "./preset-background";
import {
  DEFAULT_SYMMETRY_ORDER,
  DEFAULT_SYMMETRY_TWIST,
  DEFAULT_SYMMETRY_PLANE,
} from "./state-params";
import { initialState } from "./state-initial";
import {
  setChainTwist,
  setMengerTwist,
  setShapeTrap,
  setSphairahedron,
  setSphereInversion,
  setTiling,
} from "./state-subjects";
import {
  setCondensationDepthBand,
  setDepthLift,
  setFinalTransform,
  setSchedule,
  setSymmetryOrder,
  setSymmetryPlane,
  setSymmetryTwist,
  setTransforms,
} from "./state-composition";
import { setGlass, setSurfaceFocus } from "./state-renderers";
import { setSceneFloor } from "./state-floor";
import { setFlamePaletteId } from "./state-look";
import type { AppState } from "./state-model";

/**
 * `state` with every composition block back at classic: what a whole-system
 * replacement starts from. A preset load and the Surprise Me roll (which
 * Drift shares) both call it, then install their own, so a new block
 * cleared here is cleared on every path.
 *
 * A leftover block re-poses, rearranges or replaces the arriving system,
 * which was never composed with it, and several take its render mode away
 * outright: a final lens, a kaleidoscope or a chain twist is refused by
 * some Surface arm, and a Menger-carve block names a
 * subject of its own. A depth lift displaces the arriving system's points,
 * and its 4D amounts turn a flat one into a 4D scene.
 */
export function clearCompositionBlocks(state: AppState): AppState {
  let next = setFinalTransform(
    state.composedLook ? freshLook(state) : state,
    null,
  );
  // Order goes first so setSymmetryTwist's cap (twist <= order - 1) sees
  // the new order, and a stale twist is what makes a symmetry non-flat.
  next = setSymmetryOrder(next, DEFAULT_SYMMETRY_ORDER);
  next = setSymmetryPlane(next, DEFAULT_SYMMETRY_PLANE);
  next = setSymmetryTwist(next, 0);
  next = setSchedule(next, null);
  // A finite condensation band is authored composition, not a viewer
  // preference.
  next = setCondensationDepthBand(next, null);
  // No preset or roll authors a lift; an imported .flame or the Depth lift
  // section does, for the system it was set on.
  next = setDepthLift(next, {});
  next = setShapeTrap(next, null);
  next = setTiling(next, null);
  next = setSphereInversion(next, null);
  next = setChainTwist(next, null);
  next = setGlass(next, {});
  // A place picked on the last system means nothing on the next.
  next = setSurfaceFocus(next, undefined);
  next = setMengerTwist(next, null);
  return setSphairahedron(next, null);
}

/**
 * `state` in the look of a fresh visit, `composedLook` gone with the rest. It
 * goes through the saved form, the one list of what a scene holds, so a look
 * field added later is covered. The system and the point count stay: how many
 * points a device can draw is not the scene's to decide.
 */
function freshLook(state: AppState): AppState {
  return {
    ...fromSnapshot(toSnapshot(initialState(state.panelOpen)), state),
    transforms: state.transforms,
    numPoints: state.numPoints,
  };
}

/** Install exactly the system that passed the random generator's quality
 * check. Clear old composition before adding its own lens and symmetry. */
export function rolledSystemState(
  state: AppState,
  system: RandomSystem,
): AppState {
  let next = clearCompositionBlocks(setTransforms(state, system.transforms));
  next = setFinalTransform(next, system.finalTransform);
  const { symmetry } = system;
  if (!symmetry) return next;
  next = setSymmetryOrder(next, symmetry.order);
  next = setSymmetryPlane(next, symmetry.plane);
  return setSymmetryTwist(next, symmetry.twist ?? DEFAULT_SYMMETRY_TWIST);
}

/** `state` with `preset` loaded into it (module doc). */
export function presetLoadState(state: AppState, preset: Preset): AppState {
  let next = clearCompositionBlocks(
    setTransforms(state, presetTransforms(preset)),
  );
  // The final-transform lens a preset was authored AROUND (PRESET_FINALS).
  next = setFinalTransform(next, PRESET_FINALS[preset]?.() ?? null);
  // The kaleidoscope a preset was composed under (PRESET_SYMMETRIES), for
  // a preset that IS its symmetry (foldChainFlower). No table entry may
  // carry a twist.
  const symmetry = PRESET_SYMMETRIES[preset];
  if (symmetry) {
    next = setSymmetryOrder(next, symmetry.order);
    next = setSymmetryPlane(next, symmetry.plane);
  }
  // The scheduled-hybrid post-word a preset IS a composition of
  // (PRESET_SCHEDULES).
  next = setSchedule(next, PRESET_SCHEDULES[preset]?.() ?? null);
  // The shape trap a preset IS a composition with (PRESET_TRAPS). A preset
  // that carries one also lands the color source ON it — the trap is a
  // color channel, and a preset whose subject is the channel must show it
  // (the PRESET_SURFACE_ROOMS precedent for a preset reaching into
  // SurfaceParams).
  const presetTrap = PRESET_TRAPS[preset]?.() ?? null;
  next = setShapeTrap(next, presetTrap);
  if (presetTrap) {
    // The channel and the gradient were tuned together
    // (PRESET_SURFACE_PALETTES — set, never cleared, the flame
    // palette table's rule one render over).
    const surfacePalette = PRESET_SURFACE_PALETTES[preset];
    next = {
      ...next,
      surface: {
        ...next.surface,
        colorSource: "shapeTrap",
        ...(surfacePalette ? { paletteId: surfacePalette } : {}),
      },
    };
  }
  // The blocks a preset IS or is composed around: space tiling
  // (PRESET_TILINGS), sphere inversion, Menger carve and
  // sphairahedron, each from its own side table.
  next = setTiling(next, PRESET_TILINGS[preset] ?? null);
  next = setSphereInversion(next, PRESET_SPHERE_INVERSIONS[preset]?.() ?? null);
  next = setGlass(next, PRESET_GLASS[preset] ?? {});
  next = setMengerTwist(next, PRESET_MENGER_TWISTS[preset]?.() ?? null);
  next = setSphairahedron(next, PRESET_SPHAIRAHEDRONS[preset]?.() ?? null);
  // The flame palette a preset was composed against
  // (PRESET_PALETTES) — set, never cleared: absent means "the user's
  // palette is fine", which is every preset that predates the table.
  const palette = PRESET_PALETTES[preset];
  if (palette) next = setFlamePaletteId(next, palette);
  // A composed room authors the scene's one floor, so Solid, Surface and
  // Glass's scene surroundings all show it (state-floor.ts's SceneFloor).
  const room = PRESET_SURFACE_ROOMS[preset];
  if (room) {
    next = setSceneFloor(next, {
      enabled: room.groundPlane,
      pattern: room.floorPattern,
      tileScale: room.floorTileScale,
      emission: room.floorEmission,
    });
  }
  // The backdrop a composition was lit against (PRESET_BACKGROUNDS) —
  // set, never cleared, like the palette table.
  return applyPresetBackground(next, preset);
}
