/**
 * The panel's view buttons: open and close, the renderer buttons, and the
 * Points workspace's layout and axis projection.
 */
import type { OpenedLink } from "./opened-link";
import type { RendererLayout } from "./renderer-switch";
import { setPanelOpen } from "./state-view";
import type { AppState, RenderMode } from "./state-model";
import type { PointsAxisProjection } from "../points/points-view-layout";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

export interface ViewHandlersDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  ui: Pick<
    Ui,
    "updateLabels" | "setPointsViewLayout" | "setPointsAxisProjection"
  >;
  /** The panel is about to open over a build replay. */
  openingPanel: () => void;
  loadHints: { clearAll(): void };
  openedLink: Pick<OpenedLink, "rendererChosen">;
  flush: () => void;
  switchRenderMode: (mode: RenderMode) => void;
  layout: RendererLayout;
  /** The renderer whose entry is still under way, if any. */
  pendingMode: () => RenderMode | null | undefined;
  setAxisProjection: (projection: PointsAxisProjection) => void;
}

export function createViewHandlers(deps: ViewHandlersDeps) {
  const { ui, layout } = deps;

  function panel(open: boolean): void {
    deps.replace(setPanelOpen(deps.state(), open));
    ui.updateLabels(deps.state());
  }

  return {
    onTogglePanel: () => {
      // Opening the panel mid-replay is reaching back in: end the replay
      // first — same philosophy as the drift show's stop-on-edit — so the
      // controls the panel reveals always show settings that are actually in
      // effect (the showcase overrides disarm with the replay). The replay's
      // own panel memory is consumed un-applied: the user just took manual
      // control of the panel, so their toggle wins over both the replay's own
      // restore and this handler's flip-from-closed below.
      if (!deps.state().panelOpen) deps.openingPanel();
      panel(!deps.state().panelOpen);
    },
    onClosePanel: () => panel(false),
    onRenderMode: (mode) => {
      // A manual switch outranks a preset hint still waiting for its cloud —
      // and drops a 4D pose waiting for one: whatever load armed it, the user
      // just reached in over it.
      deps.loadHints.clearAll();
      if (deps.openedLink.rendererChosen(mode)) deps.flush();
      deps.switchRenderMode(mode);
    },
    onPointsViewLayout: (preferred) => {
      layout.points = preferred;
      ui.setPointsViewLayout(preferred);
      layout.show(deps.pendingMode() ?? deps.state().renderMode);
      // Layout-specific help distinguishes the three fixed panes from Current,
      // and 4D copy discloses its panel-only transform editing.
      ui.updateLabels(deps.state());
    },
    onPointsAxisProjection: (projection) => {
      deps.setAxisProjection(projection);
      ui.setPointsAxisProjection(projection);
      ui.updateLabels(deps.state());
    },
  } satisfies Partial<UiHandlers>;
}
