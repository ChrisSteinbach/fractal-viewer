import type { PointsViewLayout } from "../points/points-view-layout";
import { setRenderMode } from "./state-view";
import type { AppState, RenderMode } from "./state-model";
import type { Opener, SurfaceSessionMode } from "./surface-door";
import type { SurfaceSession } from "./surface-session";
import { subjectRenderModeRefusal } from "./surface-eligibility-subjects";
import { glassUsesExactSpheres } from "./surface-optics-backend";

export interface SessionMode {
  activate(): void;
  ready(): void;
  leave(): boolean;
}

/** One writer for the committed button. A controller can release only its
 * own activation. Rounded Glass and Surface can both light the Glass button,
 * so the button alone cannot identify who is leaving. The sessions guard
 * generations within each controller (worker, flight or tracer serial). */
export function createRendererModes(app: {
  state: () => AppState;
  replace: (state: AppState) => void;
  trackAutoBackground: () => void;
  renderErrorRecovery: () => () => void;
}) {
  type Owner = Exclude<RenderMode, "points">;
  let current: Owner | null = null;
  let recover: (() => void) | null = null;
  function commit(owner: Owner | null, mode: RenderMode) {
    current = owner;
    recover = owner === null ? null : app.renderErrorRecovery();
    app.replace(setRenderMode(app.state(), mode));
    app.trackAutoBackground();
  }
  function ready(owner: Owner) {
    if (current !== owner) return;
    recover?.();
    recover = null;
  }
  function leave(owner: Owner) {
    if (current !== owner) return false;
    commit(null, "points");
    return true;
  }
  function fixed(mode: "flame" | "solid" | "glass"): SessionMode {
    return {
      activate: () => commit(mode, mode),
      ready: () => ready(mode),
      leave: () => leave(mode),
    };
  }
  return {
    flame: fixed("flame"),
    solid: fixed("solid"),
    glass: fixed("glass"),
    surface: {
      get active() {
        return current === "surface";
      },
      activate: (mode: SurfaceSessionMode) => commit("surface", mode),
      ready: () => ready("surface"),
      leave: () => leave("surface"),
    },
  };
}

/** Four belongs to the Points workspace. Even an entry awaiting an
 * adapter needs the single projection until the request is cancelled. */
export class RendererLayout {
  points: PointsViewLayout = "single";
  constructor(private readonly apply: (layout: PointsViewLayout) => void) {}
  show(mode: RenderMode) {
    this.apply(mode === "points" ? this.points : "single");
  }
}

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
  layout: RendererLayout;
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
        app.layout.show("points");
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
    const pending = surface.opening;
    surface.supersede();
    app.stopClip();
    const { sphereInversion, sphairahedron } = app.state();
    const reason = subjectRenderModeRefusal(
      sphereInversion,
      sphairahedron,
      target,
    );
    if (reason !== null) {
      if (pending) app.layout.show(app.state().renderMode);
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
    app.layout.show(target);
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
