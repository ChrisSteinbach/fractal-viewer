/**
 * THE DOCUMENT A PRESET LOAD PRODUCES. {@link presetLoadState} is the whole
 * document edit of the Systems section's "Replace with preset": `main.ts`'s
 * preset handler runs it inside its undoable edit, and a caller that asks
 * what a load WOULD make reads the same definition rather than restating
 * it. The preset menu's morph marks are that caller: each entry is judged
 * on the document its load would author.
 *
 * Every side table follows one of two rules. A table naming what the
 * preset IS a composition of (lens, kaleidoscope, schedule, trap, tiling
 * and the subject blocks) is both-directions: the preset installs its
 * entry, and every other preset CLEARS one. A table naming a look the
 * preset was composed against (flame palette, floor room, backdrop) is
 * set-never-cleared: absent leaves the user's setting alone. Everything
 * else in the document (the balloon, fog, the Surface look) is the user's
 * and is kept.
 *
 * Pure: the handler keeps the side effects (the render-mode switch, the
 * backdrop repaint, the scaffold and the load hints).
 */
import {
  PRESET_FINALS,
  PRESET_FINITE_SOLIDS,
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
  presetTransforms,
} from "../fractal/presets";
import type { Preset } from "../fractal/presets";
import { applyPresetBackground } from "./preset-background";
import {
  DEFAULT_SYMMETRY_ORDER,
  DEFAULT_SYMMETRY_PLANE,
  setCondensationDepthBand,
  setFinalTransform,
  setFiniteSolid,
  setFlamePaletteId,
  setMengerTwist,
  setSchedule,
  setShapeTrap,
  setSphairahedron,
  setSphereInversion,
  setSymmetryOrder,
  setSymmetryPlane,
  setSymmetryTwist,
  setTiling,
  setTransforms,
} from "./state";
import type { AppState } from "./state";

/** `state` with `preset` loaded into it (module doc). */
export function presetLoadState(state: AppState, preset: Preset): AppState {
  let next = setTransforms(state, presetTransforms(preset));
  // The final-transform lens (PRESET_FINALS): a preset authored AROUND
  // a plot-time lens installs it, and — the half that is a bug fix —
  // every other preset CLEARS it. A preset load is a whole-system
  // replacement, so a lens left over from the previous one would
  // silently re-pose the arriving attractor, and for the escape-time /
  // Mandelbulb presets would take their render mode away outright (both
  // gates refuse a final transform, so the Surface button would just go
  // dark).
  next = setFinalTransform(next, PRESET_FINALS[preset]?.() ?? null);
  // The kaleidoscope a preset was composed under
  // (PRESET_SYMMETRIES) — the same shape as the lens above, and the
  // same both-directions rule: a preset that IS its symmetry
  // (foldChainFlower) installs it, and every other preset turns it
  // OFF. A leftover kaleidoscope would replicate the arriving system
  // into copies it was never composed with, and for the escape-time /
  // Mandelbulb presets would take their render mode away outright
  // (analyzeBulbSystem refuses any order above 1; analyzeEscapeSystem
  // refuses one that rotates into 4D). Order goes first so
  // setSymmetryTwist's cap — twist <= order - 1 — sees the new order,
  // and the twist is cleared unconditionally: no table entry may carry
  // one, and a stale one is exactly what makes a symmetry non-flat.
  const symmetry = PRESET_SYMMETRIES[preset];
  next = setSymmetryOrder(next, symmetry?.order ?? DEFAULT_SYMMETRY_ORDER);
  next = setSymmetryPlane(next, symmetry?.plane ?? DEFAULT_SYMMETRY_PLANE);
  next = setSymmetryTwist(next, 0);
  // The scheduled-hybrid post-word a preset IS a composition of
  // (PRESET_SCHEDULES) — the lens table's exact both-directions rule:
  // a preset composed around a schedule installs it, and every other
  // preset CLEARS one, because a leftover post-word would rearrange
  // the arriving attractor into copies it was never composed with.
  // Surface now consumes that same finite B prefix, but clearing remains
  // compositionally necessary: B belongs to this preset, not the next.
  next = setSchedule(next, PRESET_SCHEDULES[preset]?.() ?? null);
  // A finite condensation band is authored composition, not a viewer
  // preference. No shipped preset currently narrows it, so every
  // preset load restores the construction's all-level default.
  next = setCondensationDepthBand(next, null);
  // The shape trap a preset IS a composition with (PRESET_TRAPS) —
  // the lens table's exact both-directions rule again: a trap
  // preset installs its block, and every other preset CLEARS one
  // (a leftover trap would stamp the arriving system with shapes it
  // was never composed with). A preset that carries one also lands
  // the color source ON it — the trap is a color channel, and a
  // preset whose subject is the channel must show it (the
  // PRESET_SURFACE_ROOMS precedent for a preset reaching into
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
  // The space-tiling block a preset IS a composition with — the lens
  // table's exact both-directions rule once more: a preset authored
  // around a tiling group installs its block through its own side
  // table, and every other preset CLEARS one (a leftover tiling block
  // would route the arriving system through a group it was never
  // composed with).
  next = setTiling(next, PRESET_TILINGS[preset] ?? null);
  // The sphere-inversion block a preset IS (PRESET_SPHERE_INVERSIONS)
  // — the tiling table's absent-means-clear rule: the family's
  // showcases install their block, and every other preset CLEARS one,
  // because it names a transform-system subject a leftover block
  // would replace.
  next = setSphereInversion(next, PRESET_SPHERE_INVERSIONS[preset]?.() ?? null);
  // The finite-solid block a preset IS (PRESET_FINITE_SOLIDS) — the
  // sphere-inversion table's absent-means-clear rule: the glass
  // showcases install their block, and every other preset CLEARS
  // one, because a leftover block would reroute an unrelated system
  // (or refuse it outright).
  next = setFiniteSolid(next, PRESET_FINITE_SOLIDS[preset] ?? null);
  // The Menger-carve block a preset IS (PRESET_MENGER_TWISTS) — the
  // sphere-inversion table's absent-means-clear rule: the carve
  // showcases install their block, and every other preset CLEARS
  // one, because it names a transform-system subject a leftover
  // block would replace.
  next = setMengerTwist(next, PRESET_MENGER_TWISTS[preset]?.() ?? null);
  // The sphairahedron block a preset IS (PRESET_SPHAIRAHEDRONS) — the
  // menger table's absent-means-clear rule: a leftover block would
  // replace the arriving system's subject.
  next = setSphairahedron(next, PRESET_SPHAIRAHEDRONS[preset]?.() ?? null);
  // The flame palette a preset was composed against
  // (PRESET_PALETTES) — set, never cleared: absent means "the user's
  // palette is fine", which is every preset that predates the table.
  const palette = PRESET_PALETTES[preset];
  if (palette) next = setFlamePaletteId(next, palette);
  const room = PRESET_SURFACE_ROOMS[preset];
  if (room) {
    next = {
      ...next,
      groundPlane: room.groundPlane,
      surface: {
        ...next.surface,
        floorPattern: room.floorPattern,
        floorTileScale: room.floorTileScale,
        floorEmission: room.floorEmission,
      },
    };
  }
  // The backdrop a composition was lit against (PRESET_BACKGROUNDS) —
  // set, never cleared, like the palette table.
  return applyPresetBackground(next, preset);
}
