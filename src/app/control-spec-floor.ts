/** Floor and pentagrid edits shared by Solid, Surface and Glass. */
import {
  DEFAULT_FLOOR_PENTAGRID,
  PENTAGRID_GROUT_MAX,
  PENTAGRID_GROUT_MIN,
  PENTAGRID_ROTATION_PERIOD_DEG,
  resolveFloorPentagrid,
  type FloorPentagrid,
  type PentagridColorRule,
  type PentagridPalette,
} from "../fractal/pentagrid-floor";
import { PARAM } from "./state-params";
import { sceneFloor, setSceneFloor } from "./state-floor";
import { PRESENTATION_FLOOR_PATTERNS } from "../fractal/presentation-floor";
import type { AppState } from "./state-model";
import {
  type ControlEffect,
  type SelectControlSpec,
  type RangeControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

// ——— The scene floor ———
//
// One Floor section, shown among Solid's, Surface's and Glass's own
// settings, edits the scene's ONE floor (state-floor.ts's `SceneFloor`). Every
// control reads the floor the current view draws (`sceneFloor`) and writes
// through `setSceneFloor`, which keeps Solid's and Surface's document blocks
// equal — so what is authored in one view is what the other two show.
//
// Panel IA record (docs/panel-ia.md, Floor): Renderer. Consumers: Solid,
// Surface (every session kind that shows Floor) and Glass (scene
// surroundings, and the exact sphere-inversion glass), each in 3D and 4D.
// Document lifetime. Edit behavior: live in Solid and Glass; in Surface,
// turning the floor on or off re-enters the session (a variant-level
// change) and every other row is live.
//
// The Penrose details are revealed only while the pattern select reads
// "pentagrid" (ui.ts's syncFloorRows). Every write goes through
// {@link authoredFloorPentagridField}: the sparse-block rule — a field lands
// in the document only once its own control moves, and it drops again when
// dragged back to its default, so absence stays byte-identically the
// resolver's defaults. Domains are never re-clamped here: the resolver
// (fractal/pentagrid-floor.ts's `resolveFloorPentagrid`) owns them, and the
// sliders present exactly those spans so a readout is never a value the
// resolver would silently move.

/** The phason sliders' presented domain: the resolver wraps the shift to
 * [0, 1), and the slider offers its two-decimal interior — 0.99 is the last
 * value it can author, so stepping to the top never authors a 1 the resolver
 * would wrap to 0 under the displayed readout. */
const PENTAGRID_SHIFT_SLIDER_MAX = 0.99;

/**
 * Overlay one authored field onto the document's sparse pentagrid block and
 * drop it again when its new value sits at the resolver's default (the
 * fold-length rule). An empty result hands back null — the reducers remove
 * the block outright, keeping absence the resting state.
 */
function authoredFloorPentagridField<F extends keyof FloorPentagrid>(
  current: Partial<FloorPentagrid> | undefined,
  field: F,
  value: FloorPentagrid[F],
  atDefault: (value: FloorPentagrid[F]) => boolean,
): Partial<FloorPentagrid> | null {
  const next: Partial<FloorPentagrid> = { ...current, [field]: value };
  if (atDefault(value)) delete next[field];
  return Object.keys(next).length > 0 ? next : null;
}

/** The shifts tuple drops only when ALL five slots sit at the defaults —
 * half a slider step of slack, since a value round-trips through the
 * slider's string and persist's rounding. */
function shiftsAtDefaults(shifts: FloorPentagrid["shifts"]): boolean {
  return shifts.every(
    (v, i) => Math.abs(v - DEFAULT_FLOOR_PENTAGRID.shifts[i]) <= 0.005,
  );
}

/** The viewed floor's Penrose details, resolved (absent = default). */
function floorPentagrid(s: AppState): FloorPentagrid {
  return resolveFloorPentagrid(sceneFloor(s).pentagrid);
}

/** Author one Penrose field into the viewed floor's sparse block. */
function authorFloorPentagrid<F extends keyof FloorPentagrid>(
  s: AppState,
  field: F,
  value: FloorPentagrid[F],
  atDefault: (value: FloorPentagrid[F]) => boolean,
): AppState {
  return setSceneFloor(s, {
    pentagrid: authoredFloorPentagridField(
      sceneFloor(s).pentagrid,
      field,
      value,
      atDefault,
    ),
  });
}

/** The scene floor's one effect. Solid's scene params are pushed in every
 * view, because Solid does not re-read them on entry; Surface's are pushed
 * where a Surface session may be drawing them (Surface, and Glass's exact
 * sphere inversion) and are re-read at every Surface entry otherwise.
 * Turning the floor on or off is a variant-level change for Surface, which
 * re-enters (a no-op outside a Surface session). Rounded Glass rereads the
 * document on its next frame. Backdrop tint re-derives through the backdrop
 * pipeline whenever either block's tie moved: an edit from one view may
 * also move the other block's (a pre-join scene's two floors joining). */
const sceneFloorEffect: ControlEffect = (state, fx, previous) => {
  fx.scene.setSolidParams(state.solid);
  if (state.renderMode === "surface" || state.renderMode === "glass") {
    fx.scene.surface.setSurfaceParams(state.surface);
  }
  if (state.groundPlane !== previous.groundPlane) fx.restartSurfaceRender();
  if (
    state.solid.floorPaletteTie !== previous.solid.floorPaletteTie ||
    state.surface.floorPaletteTie !== previous.surface.floorPaletteTie
  ) {
    fx.trackAutoBackground();
  }
};

/** One phason-shift slider: reads its slot's RESOLVED value (absent =
 * default, so the slider always displays the effective phason), writes the
 * whole shifts tuple — the block's one array field, untouched slots at their
 * resolved values — and the tuple drops once all five slots sit at the
 * defaults. */
function pentagridShiftSlider(index: number): RangeControlSpec {
  const read = (s: AppState): number => floorPentagrid(s).shifts[index];
  const write = (s: AppState, value: number): AppState => {
    // A fresh mutable tuple from the resolved shifts (resolveFloorPentagrid
    // never retains its result), the moved slot overlaid, whole tuple written.
    const shifts: [number, number, number, number, number] = [
      ...floorPentagrid(s).shifts,
    ];
    shifts[index] = value;
    return authorFloorPentagrid(s, "shifts", shifts, shiftsAtDefaults);
  };
  return {
    kind: "range",
    id: `floorPentagridShift${index}Slider`,
    label: {
      id: `floorPentagridShift${index}Label`,
      text: (s) => read(s).toFixed(2),
    },
    numeric: numericControl(
      `Floor phason ${index + 1}`,
      0,
      PENTAGRID_SHIFT_SLIDER_MAX,
      0.01,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sceneFloorEffect,
  };
}

/** The grid rotation slider: whole degrees across the grid's own 72°
 * symmetry period (71 is the last distinct angle), dropping back out of the
 * block at the 0° default. */
function pentagridRotationSlider(): RangeControlSpec {
  const read = (s: AppState): number => floorPentagrid(s).rotationDeg;
  const write = (s: AppState, value: number): AppState =>
    authorFloorPentagrid(s, "rotationDeg", value, (v) => Math.abs(v) < 0.5);
  return {
    kind: "range",
    id: "floorPentagridRotationSlider",
    label: {
      id: "floorPentagridRotationLabel",
      text: (s) => `${read(s)}°`,
    },
    numeric: numericControl(
      "Floor rotation",
      0,
      PENTAGRID_ROTATION_PERIOD_DEG - 1,
      1,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sceneFloorEffect,
  };
}

/** The coloring-rule select: writes the rule id verbatim (the resolver
 * falls back on unknown ids), drops it at "grey". */
function pentagridRuleSelect(): SelectControlSpec {
  return {
    kind: "select",
    id: "floorPentagridRuleSelect",
    read: (s) => floorPentagrid(s).colorRule,
    apply: (s, raw) =>
      authorFloorPentagrid(
        s,
        "colorRule",
        raw as PentagridColorRule,
        (v) => v === DEFAULT_FLOOR_PENTAGRID.colorRule,
      ),
    effect: sceneFloorEffect,
  };
}

/** The palette select: one of the four authored cosine palettes, dropped at
 * "sunset". */
function pentagridPaletteSelect(): SelectControlSpec {
  return {
    kind: "select",
    id: "floorPentagridPaletteSelect",
    read: (s) => floorPentagrid(s).palette,
    apply: (s, raw) =>
      authorFloorPentagrid(
        s,
        "palette",
        raw as PentagridPalette,
        (v) => v === DEFAULT_FLOOR_PENTAGRID.palette,
      ),
    effect: sceneFloorEffect,
  };
}

/** The grout slider: the resolver's own clamp range
 * ([PENTAGRID_GROUT_MIN, MAX]) presented exactly, dropped at the 1×
 * default. */
function pentagridGroutSlider(): RangeControlSpec {
  const read = (s: AppState): number => floorPentagrid(s).grout;
  const write = (s: AppState, value: number): AppState =>
    authorFloorPentagrid(
      s,
      "grout",
      value,
      (v) => Math.abs(v - DEFAULT_FLOOR_PENTAGRID.grout) <= 0.025,
    );
  return {
    kind: "range",
    id: "floorPentagridGroutSlider",
    label: {
      id: "floorPentagridGroutLabel",
      text: (s) => read(s).toFixed(2),
    },
    numeric: numericControl(
      "Floor grout",
      PENTAGRID_GROUT_MIN,
      PENTAGRID_GROUT_MAX,
      0.05,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sceneFloorEffect,
  };
}

/** The Floor section's controls in panel order. */
export const SCENE_FLOOR_CONTROLS: readonly ScalarControlSpec[] = [
  {
    kind: "checkbox",
    id: "floorEnabledCheckbox",
    read: (s) => sceneFloor(s).enabled,
    apply: (s, checked) => setSceneFloor(s, { enabled: checked }),
    effect: sceneFloorEffect,
  },
  {
    // The scene-palette tie's opt-in: live (the tie is a packed albedo,
    // never a shader variant); the re-derive rides the backdrop pipeline
    // trackAutoBackground already drives, whose first act is the tie push.
    kind: "checkbox",
    id: "floorPaletteTieCheckbox",
    read: (s) => sceneFloor(s).paletteTie === true,
    apply: (s, checked) => setSceneFloor(s, { paletteTie: checked }),
    effect: sceneFloorEffect,
  },
  {
    kind: "select",
    id: "floorPatternSelect",
    read: (s) => sceneFloor(s).pattern,
    apply: (s, raw) => {
      const pattern = PRESENTATION_FLOOR_PATTERNS.find((p) => p === raw);
      return pattern ? setSceneFloor(s, { pattern }) : s;
    },
    effect: sceneFloorEffect,
  },
  ...[0, 1, 2, 3, 4].map((index) => pentagridShiftSlider(index)),
  pentagridRotationSlider(),
  pentagridRuleSelect(),
  pentagridPaletteSelect(),
  pentagridGroutSlider(),
  {
    kind: "range",
    id: "floorTileScaleSlider",
    label: {
      id: "floorTileScaleLabel",
      text: (s) => `${sceneFloor(s).tileScale.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Floor tile size",
      PARAM.surfaceFloorTileScale.min,
      PARAM.surfaceFloorTileScale.max,
      0.01,
      (s) => sceneFloor(s).tileScale,
      (s, tileScale) => setSceneFloor(s, { tileScale }),
    ),
    read: (s) => String(sceneFloor(s).tileScale),
    apply: (s, raw) => setSceneFloor(s, { tileScale: Number(raw) }),
    effect: sceneFloorEffect,
  },
  {
    kind: "range",
    id: "floorEmissionSlider",
    label: {
      id: "floorEmissionLabel",
      text: (s) => sceneFloor(s).emission.toFixed(2),
    },
    numeric: numericControl(
      "Floor light",
      PARAM.surfaceFloorEmission.min,
      PARAM.surfaceFloorEmission.max,
      0.05,
      (s) => sceneFloor(s).emission,
      (s, emission) => setSceneFloor(s, { emission }),
    ),
    read: (s) => String(sceneFloor(s).emission),
    apply: (s, raw) => setSceneFloor(s, { emission: Number(raw) }),
    effect: sceneFloorEffect,
  },
];

/** Every Floor-section control, for the panel's dormant (studio) state. */
export const SCENE_FLOOR_CONTROL_IDS: readonly string[] =
  SCENE_FLOOR_CONTROLS.map((control) => control.id);
