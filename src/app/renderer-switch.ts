import type { PointsViewLayout } from "./points-view-layout";
import type { AppState, RenderMode } from "./state";
import type { Opener } from "./surface-door";
import type { SurfaceSession } from "./surface-session";
import { subjectRenderModeRefusal } from "./surface-eligibility";
import { glassUsesExactSpheres } from "./surface-optics-backend";

interface RendererSwitchDeps {
  state: () => Pick<
    AppState,
    "renderMode" | "sphereInversion" | "sphairahedron"
  >;
  glassRefusal: () => string | null;
  retryGlass: () => void;
  refuse: (reason: string, opener: Opener | null) => void;
  stopClip: () => void;
  clearEdits: () => void;
  finishView: () => void;
  pointsLayout: () => PointsViewLayout;
  setLayout: (layout: PointsViewLayout) => void;
  flame: { restart(): void; exit(): void };
  solid: { enter(): void; exit(): void };
  glass: { enter(): void; exit(): void };
  surface: Pick<
    SurfaceSession,
    "active" | "opening" | "supersede" | "enter" | "exit"
  >;
}

/** All explicit mode requests, including preset hints, history and links.
 * Edits that restart a renderer in place go straight to its session. */
export function createRendererSwitch(app: RendererSwitchDeps) {
  const { surface, flame, solid, glass } = app;
  return function switchRenderMode(
    target: RenderMode,
    opener: Opener | null = null,
  ): void {
    if (target === app.state().renderMode) {
      // A replacement document goes through Points even while a reprobe
      // still shows Points. A lit tracer may be awaiting a legitimate restart.
      if (target === "points" && surface.opening) {
        surface.supersede();
        app.setLayout(app.pointsLayout());
      }
      return;
    }
    if (target === "glass") {
      const reason = app.glassRefusal();
      if (reason) {
        app.refuse(reason, opener);
        app.retryGlass();
        return;
      }
    }
    surface.supersede();
    app.stopClip();
    const { sphereInversion, sphairahedron } = app.state();
    const reason = subjectRenderModeRefusal(
      sphereInversion,
      sphairahedron,
      target,
    );
    if (reason !== null) {
      app.refuse(reason, opener);
      return;
    }
    app.clearEdits();
    // Land the morph and the 4D pose before a worker snapshots either.
    if (target !== "points") app.finishView();

    const current = app.state().renderMode;
    if (current === "flame") flame.exit();
    else if (current === "solid") solid.exit();
    else if (surface.active) surface.exit();
    else if (current === "glass") glass.exit();

    // Exit may restore Four. Flame reads its projection before activation.
    app.setLayout(target === "points" ? app.pointsLayout() : "single");
    if (target === "flame") flame.restart();
    else if (target === "solid") solid.enter();
    else if (
      target === "surface" ||
      (target === "glass" && glassUsesExactSpheres(app.state().sphereInversion))
    )
      surface.enter({ mode: target, opener });
    else if (target === "glass") glass.enter();
  };
}
