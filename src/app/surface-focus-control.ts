/**
 * Depth of Field's sharp plane, as the app moves it: which renderer's picture
 * has one, the edit that moves it, and picking the sharp place on the canvas.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { MOBILE_BREAKPOINT } from "./constants";
import { FocusPicker, type FocusView } from "./focus-picker";
import { glassFocusInView, glassFocusMovedTo } from "./glass-room";
import { setPanelOpen } from "./state-view";
import { setSurfaceFocus } from "./state-renderers";
import type { AppState } from "./state-model";
import { FOCUS_HINTS } from "./surface-focus-controls";
import type { FractalScene } from "./scene";
import type { SurfaceFrames } from "./surface-frames";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { Vec3 } from "../shape/vec";

export interface SurfaceFocusDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  scene: Pick<FractalScene, "canvas"> & {
    readonly surface: SurfaceCalls<
      "setSurfaceParams" | "surfaceFocusInView" | "surfaceFocusMovedTo"
    >;
  };
  ui: Pick<Ui, "updateLabels" | "setSurfaceFocusPicking" | "flashToast">;
  surfaceFrames: Pick<SurfaceFrames, "placeAt">;
  surfaceActive: () => boolean;
  roundedGlassActive: () => boolean;
  /** The frame of the rounded Glass picture on screen, if there is one. */
  glassFrame: () => Parameters<typeof glassFocusInView>[1] | undefined;
  glassPlaceAt: FocusView["placeAt"];
  viewportWidth: () => number;
  /** The edit ends any running show. */
  stopShows: () => void;
  beginEdit: () => void;
  flush: () => void;
  refreshUi: () => void;
}

export function createSurfaceFocusControl(deps: SurfaceFocusDeps) {
  const { scene, ui } = deps;

  /** Make this place sharp, or the centre of the shape. */
  function move(focus: Vec3 | undefined): void {
    deps.stopShows();
    deps.beginEdit();
    deps.replace(setSurfaceFocus(deps.state(), focus));
    // Like the sun's sliders: quick pictures first.
    if (deps.surfaceActive())
      scene.surface.setSurfaceParams(deps.state().surface);
    ui.updateLabels(deps.state());
  }

  /** The picture that Depth of Field blurs now, if any. */
  function view(): FocusView | null {
    const state = deps.state();
    if (!state.surface.depthOfField) return null;
    if (deps.surfaceActive())
      return {
        seen: scene.surface.surfaceFocusInView,
        movedTo: (distance) => scene.surface.surfaceFocusMovedTo(distance),
        placeAt: (across, up) => deps.surfaceFrames.placeAt(across, up),
      };
    const frame = deps.roundedGlassActive() ? deps.glassFrame() : undefined;
    if (!frame) return null;
    return {
      seen: glassFocusInView(state, frame),
      movedTo: (distance) => glassFocusMovedTo(state, frame, distance),
      placeAt: deps.glassPlaceAt,
    };
  }

  const picker = new FocusPicker({
    canvas: scene.canvas,
    view,
    tell: (picking) => {
      ui.setSurfaceFocusPicking(picking);
      if (picking === "missed" && !deps.state().panelOpen)
        ui.flashToast(FOCUS_HINTS.missed);
    },
    onPicked: (place) => {
      move(place);
      deps.flush();
    },
  });

  function startPick(): void {
    picker.start();
    // On a phone the panel lies over the picture.
    if (deps.state().panelOpen && deps.viewportWidth() <= MOBILE_BREAKPOINT) {
      deps.replace(setPanelOpen(deps.state(), false));
      deps.refreshUi();
      ui.flashToast(FOCUS_HINTS.waiting);
    }
  }

  const handlers = {
    onSurfaceFocusDistance: (distance) => {
      const shown = view();
      if (shown) move(shown.movedTo(distance));
    },
    onSurfaceFocusSettled: () => deps.flush(),
    onSurfaceFocusCentre: () => {
      move(undefined);
      deps.flush();
    },
    onSurfaceFocusPick: (on) => {
      if (on) startPick();
      else picker.stop();
    },
  } satisfies Partial<UiHandlers>;

  return { handlers, view, picker };
}
