/** The viewed floor and edits that reconcile both persisted floor blocks. */
import type { RenderMode, AppState } from "./state-model";
import type { SurfaceParams } from "../surface/surface-params";
import type { PresentationFloorPattern } from "../look/presentation-floor";
import {
  type FloorPentagrid,
  resolveFloorPentagrid,
  cloneFloorPentagridBlock,
} from "../look/pentagrid-floor";
import { clampToSpec, PARAM } from "./state-params";

/**
 * The scene's ONE floor: Solid, Surface and Glass ("This scene's own"
 * surroundings, and the exact sphere-inversion glass) all draw it. The
 * document keeps the two blocks it has always carried — Solid's
 * `solid.floor*` and Surface's `groundPlane` + `surface.floor*` — so every
 * old link still decodes, and every floor edit ({@link setSceneFloor})
 * writes the same floor into both. A scene saved before the floors were
 * joined may carry two different ones: each view keeps drawing its own
 * (the link keeps its resolved floors) until the next floor edit, which
 * gives both blocks the floor of the view being edited. The record is
 * docs/modules/app-document-ui.md's `state` entry.
 */
export interface SceneFloor {
  /** Solid's `floorEnabled`, Surface's top-level `groundPlane`. */
  enabled: boolean;
  pattern: PresentationFloorPattern;
  /** Tile width as a fraction of the radius of the ball the viewing
   * renderer frames the object with; the Penrose floor's edge reads it too. */
  tileScale: number;
  /** Emitted floor radiance in linear light ("Floor light"). */
  emission: number;
  /** The Penrose floor's sparse authored details. */
  pentagrid?: Partial<FloorPentagrid>;
  /** The Backdrop tint opt-in. Sparse: absent is off. */
  paletteTie?: boolean;
}

/** Which document block a view draws its floor from. Solid draws its own;
 * Surface and both kinds of Glass draw Surface's. Points and Flame draw no
 * floor and report Surface's. */
export type FloorOwner = "solid" | "surface";

export function floorOwnerFor(renderMode: RenderMode): FloorOwner {
  return renderMode === "solid" ? "solid" : "surface";
}

/** The floor one view draws — by default, the view the document is in. */
export function sceneFloor(
  state: AppState,
  owner: FloorOwner = floorOwnerFor(state.renderMode),
): SceneFloor {
  const block = owner === "solid" ? state.solid : state.surface;
  return {
    enabled: owner === "solid" ? state.solid.floorEnabled : state.groundPlane,
    pattern: block.floorPattern,
    tileScale: block.floorTileScale,
    emission: block.floorEmission,
    ...(block.floorPentagrid ? { pentagrid: block.floorPentagrid } : {}),
    ...(block.floorPaletteTie === true ? { paletteTie: true } : {}),
  };
}

/** What a floor shows, as a comparable key. Settings it cannot show are
 * left out: everything behind a floor that is off, the tile size of a plain
 * floor, and Penrose details under another pattern. */
function sceneFloorLook(floor: SceneFloor): string {
  if (!floor.enabled) return "off";
  return JSON.stringify([
    floor.pattern,
    floor.pattern === "solid" ? null : floor.tileScale,
    floor.emission,
    floor.pattern === "pentagrid"
      ? resolveFloorPentagrid(floor.pentagrid)
      : null,
    floor.paletteTie === true,
  ]);
}

/** Whether Solid would show a different floor from Surface and Glass — only
 * possible in a scene saved before the floors were joined. */
export function sceneFloorsDiffer(state: AppState): boolean {
  return (
    sceneFloorLook(sceneFloor(state, "solid")) !==
    sceneFloorLook(sceneFloor(state, "surface"))
  );
}

/** One floor edit. `pentagrid: null` and `paletteTie: false` remove the
 * sparse fields; an omitted key keeps the viewed floor's value. */
export interface SceneFloorEdit {
  enabled?: boolean;
  pattern?: PresentationFloorPattern;
  tileScale?: number;
  emission?: number;
  pentagrid?: Partial<FloorPentagrid> | null;
  paletteTie?: boolean;
}

type FloorBlock = Pick<
  SurfaceParams,
  | "floorPattern"
  | "floorTileScale"
  | "floorEmission"
  | "floorPentagrid"
  | "floorPaletteTie"
>;

/** Write one floor's appearance into a block, keeping the sparse rule:
 * an empty Penrose block and an untied floor leave no field behind. Each
 * block gets its own copy of the Penrose details. */
function withSceneFloor<T extends FloorBlock>(block: T, floor: SceneFloor): T {
  const { floorPentagrid: _pentagrid, floorPaletteTie: _tie, ...rest } = block;
  return {
    ...rest,
    floorPattern: floor.pattern,
    floorTileScale: floor.tileScale,
    floorEmission: floor.emission,
    ...(floor.pentagrid && Object.keys(floor.pentagrid).length > 0
      ? { floorPentagrid: cloneFloorPentagridBlock(floor.pentagrid) }
      : {}),
    ...(floor.paletteTie === true ? { floorPaletteTie: true } : {}),
  } as T;
}

/**
 * Edit the scene floor from the view the document is in. The edit starts
 * from the floor that view draws ({@link sceneFloor}) and writes the result
 * into BOTH document blocks, so Solid, Surface and Glass agree afterwards —
 * including a pre-join scene whose saved floors differed, which takes the
 * viewed one. Tile size and floor light clamp to their shared ranges; the
 * Penrose details are not clamped here — `resolveFloorPentagrid` owns their
 * domains, and persistence validates untrusted input in `decodeScene`.
 */
export function setSceneFloor(state: AppState, edit: SceneFloorEdit): AppState {
  const viewed = sceneFloor(state);
  const pentagrid =
    edit.pentagrid === undefined
      ? viewed.pentagrid
      : (edit.pentagrid ?? undefined);
  const paletteTie = edit.paletteTie ?? viewed.paletteTie === true;
  const floor: SceneFloor = {
    enabled: edit.enabled ?? viewed.enabled,
    pattern: edit.pattern ?? viewed.pattern,
    // Solid's ranges are Surface's (PARAM's solidFloor* entries reuse the
    // same bounds), so one clamp serves both blocks.
    tileScale: clampToSpec(
      PARAM.surfaceFloorTileScale,
      edit.tileScale ?? viewed.tileScale,
    ),
    emission: clampToSpec(
      PARAM.surfaceFloorEmission,
      edit.emission ?? viewed.emission,
    ),
    ...(pentagrid ? { pentagrid } : {}),
    ...(paletteTie ? { paletteTie: true } : {}),
  };
  return {
    ...state,
    groundPlane: floor.enabled,
    solid: {
      ...withSceneFloor(state.solid, floor),
      floorEnabled: floor.enabled,
    },
    surface: withSceneFloor(state.surface, floor),
  };
}
