/** What a change does in the renderer that draws now: the short line inside a
 * section, which also describes the section's controls. What a feature is, or
 * does in other renderers, belongs in a disclosure. A refusal has a note of its
 * own (panel-applicability.ts). See docs/panel-ia.md. */
import type { GlassContext } from "./panel-applicability";
import type { RenderMode } from "./state-model";

/** The elements that hold one. The three of a map's editor exist only while a
 * map is selected. */
export type EditHintId =
  | "colorTimingHint"
  | "transformTimingHint"
  | "transformColorTimingHint"
  | "transformFinishTimingHint"
  | "transformPatternTimingHint"
  | "xaosEditHint"
  | "symmetryEditHint"
  | "scheduleEditHint"
  | "depthLiftEditHint"
  | "balloonTimingHint"
  | "sphereInversionTimingHint"
  | "mengerTwistHint"
  | "sphairahedronTimingHint"
  | "chainTwistHint"
  | "trapShapeCatalogHint"
  | "captureSizeTimingHint";

export type EditHints = Record<EditHintId, string>;

const UNAVAILABLE = "Unavailable in this renderer; the note below says why.";
const NEW_SKIN = "Changes grow a new Glass skin.";
const NEXT_SURFACE = "Used next time you enter an eligible Surface.";
const PLOTTED_POINTS = "Used by Points, Flame and Solid.";
const FINAL_COLOR = "Final color is used by Flame and Solid gradient palettes.";

const POINTS: EditHints = {
  colorTimingHint: "Changes apply immediately in Points.",
  transformTimingHint:
    "Geometry follows Auto-update; color changes apply immediately.",
  transformColorTimingHint:
    "Index recolors Points immediately and Opacity regenerates it; Speed is used by Flame and Solid.",
  transformFinishTimingHint: NEXT_SURFACE,
  transformPatternTimingHint: NEXT_SURFACE,
  xaosEditHint: "Changes update Points immediately.",
  symmetryEditHint:
    "Changes update Points; switching between 3D and 4D regenerates them.",
  scheduleEditHint:
    "Choosing a source copies it. Changes update Points immediately.",
  depthLiftEditHint:
    "Changes update Points; switching between 3D and 4D regenerates them.",
  balloonTimingHint: "Changes apply immediately in Points.",
  sphereInversionTimingHint:
    "Construction edits regenerate Points (following Auto-update).",
  mengerTwistHint:
    "Replaces the transforms. Edits regenerate Points (following Auto-update).",
  sphairahedronTimingHint: "Edits regenerate Points (following Auto-update).",
  // The two sections of a forward formula show in Surface and Glass alone.
  chainTwistHint: "",
  trapShapeCatalogHint: "",
  captureSizeTimingHint: "Used by the next capture.",
};

const SURFACE: EditHints = {
  ...POINTS,
  transformTimingHint:
    "Geometry changes restart Surface; unsupported changes return to Points.",
  transformColorTimingHint:
    "Opacity fades this map's piece in an IFS Surface; Index recolors Palette; Speed is unused.",
  transformFinishTimingHint: "Changes restart Surface when this map is used.",
  transformPatternTimingHint: "Changes restart Surface when this map is used.",
  xaosEditHint: "Changes restart Surface when supported.",
  symmetryEditHint: "Changes apply next time you enter Surface.",
  scheduleEditHint:
    "Choosing a source copies it. Changes restart Surface when supported.",
  depthLiftEditHint: PLOTTED_POINTS,
  balloonTimingHint:
    "On/off and palette changes restart Surface; size and tint stay live.",
  sphereInversionTimingHint: "Construction edits restart Surface.",
  mengerTwistHint: "Replaces the transforms. Edits restart Surface.",
  sphairahedronTimingHint: "Edits restart Surface on release.",
  chainTwistHint: "Edits restart Surface.",
  trapShapeCatalogHint:
    "Choosing a shape restarts Surface; its pose and fade stay live.",
  captureSizeTimingHint: "Used by the next capture or motion clip.",
};

const GLASS: EditHints = {
  ...POINTS,
  transformTimingHint: "Map edits grow a new Glass skin.",
  transformColorTimingHint:
    "Opacity grows a new Glass skin; Index recolors it; Speed is used by Flame and Solid.",
  xaosEditHint: NEW_SKIN,
  symmetryEditHint: NEW_SKIN,
  scheduleEditHint:
    "Choosing a source copies it. Schedule edits grow a new Glass skin.",
  depthLiftEditHint: NEW_SKIN,
  balloonTimingHint: "",
  sphereInversionTimingHint: "Construction edits grow a new Glass skin.",
  mengerTwistHint: "Replaces the transforms. Edits grow a new Glass skin.",
  sphairahedronTimingHint: NEW_SKIN,
  chainTwistHint: NEW_SKIN,
  trapShapeCatalogHint: NEW_SKIN,
};

export interface EditHintScene {
  /** Flame and Solid take new geometry only when they are entered. */
  deferred?: boolean;
  /** The editor shows the final transform instead of a map. */
  final?: boolean;
}

/** Flame and Solid gather points for as long as they are open. */
function accumulating(
  mode: "flame" | "solid",
  { deferred, final }: EditHintScene,
): EditHints {
  const label = mode === "flame" ? "Flame" : "Solid";
  const geometry = deferred
    ? `Changes apply next time you enter ${label}.`
    : `Changes restart ${label} after editing stops.`;
  return {
    ...POINTS,
    transformTimingHint: deferred
      ? `Geometry changes apply next time you enter ${label}.`
      : `${label} restarts after geometry changes settle.`,
    transformColorTimingHint: final
      ? `Changes restart ${label} when its gradient palette uses them.`
      : `Changes restart ${label}; Index and Speed need a gradient palette.`,
    xaosEditHint: geometry,
    symmetryEditHint: `Changes restart ${label} within the same dimension; 3D/4D changes return to Points.`,
    scheduleEditHint: `Choosing a source copies it. ${geometry}`,
    depthLiftEditHint: geometry,
    balloonTimingHint:
      mode === "solid"
        ? "Changes apply immediately in Solid."
        : "Changes restart Flame.",
    sphereInversionTimingHint: UNAVAILABLE,
    mengerTwistHint: UNAVAILABLE,
    sphairahedronTimingHint: UNAVAILABLE,
    captureSizeTimingHint:
      mode === "flame"
        ? "Changing size restarts Flame at the new dimensions; motion clips use it too."
        : // Solid refuses motion clips; only a capture reads the size.
          "Used by the next capture.",
  };
}

export function editHints(
  {
    renderMode,
    glass,
  }: Readonly<{ renderMode: RenderMode; glass: GlassContext | null }>,
  scene: EditHintScene = {},
): EditHints {
  const color = scene.final && { transformColorTimingHint: FINAL_COLOR };
  switch (renderMode) {
    case "points":
      return { ...POINTS, ...color };
    case "flame":
    case "solid":
      return accumulating(renderMode, scene);
    case "surface":
      return { ...SURFACE, ...color };
    case "glass": {
      const subject = glass?.subject;
      return {
        ...GLASS,
        ...(subject !== "points" && {
          transformColorTimingHint:
            "By Transform: the first map's Index recolors the glass; Opacity and Speed are unused.",
          depthLiftEditHint: PLOTTED_POINTS,
        }),
        ...color,
        ...(subject === "exact" && {
          sphereInversionTimingHint: "Construction edits restart Glass.",
        }),
      };
    }
  }
}
