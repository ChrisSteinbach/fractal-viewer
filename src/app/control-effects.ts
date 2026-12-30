/**
 * What the panel's simple controls do to whatever is drawing: the one place
 * control-spec.ts's declared effects meet the app's real capabilities.
 */
import type { ControlEffects } from "./control-spec-core";
import type { createFlameSession } from "./flame-session";
import type { createSolidSession } from "./solid-session";
import { systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import type { SurfaceCalls } from "../surface/surface-scene";
import type { SurfaceFrames } from "./surface-frames";
import type { SurfaceSession } from "./surface-session";

type Flame = ReturnType<typeof createFlameSession>;
type Solid = ReturnType<typeof createSolidSession>;

/** The effects passed through as they are. */
type PassedThrough =
  | "scene"
  | "refreshSurfaceEligibility"
  | "recolor"
  | "applyFourDColor"
  | "syncSolidTiling"
  | "refreshClipNotes"
  | "trackAutoBackground"
  | "cancelBalloonSweep"
  | "applyBackground";

export interface ControlEffectsDeps extends Pick<
  ControlEffects,
  PassedThrough
> {
  state: () => AppState;
  flame: Pick<
    Flame,
    | "nonFlat"
    | "restart"
    | "restartFlameTilingRender"
    | "presentSharedFlameFrame"
  > & { flameSession: Pick<Flame["flameSession"], "post"> };
  solid: Pick<Solid, "nonFlat" | "applySolidTilingEdit"> & {
    solidSession: Pick<Solid["solidSession"], "post" | "enter">;
  };
  schedulePoints: (fit?: true) => void;
  pointsMatchAuthored: () => boolean;
  markStale: () => void;
  setPointBalloonEcho: (enabled: boolean) => void;
  surfaceScene: SurfaceCalls<"setSurfaceLatticeScale">;
  surfaceFrames: Pick<SurfaceFrames, "compute">;
  surfaceSession: Pick<SurfaceSession, "enter">;
  surfaceActive: () => boolean;
  syncSurfaceSettleSamples: () => void;
  refreshUi: () => void;
}

export function createControlEffects(deps: ControlEffectsDeps): ControlEffects {
  const { flame, solid } = deps;
  const effects: ControlEffects = {
    scene: deps.scene,
    postFlame: (command) => flame.flameSession.post(command),
    postVoxel: (command) => solid.solidSession.post(command),
    activeRendererAcceptsSymmetryEdit: () => {
      const state = deps.state();
      const documentNonFlat = systemIsNonFlat(state);
      if (state.renderMode === "flame") {
        return flame.nonFlat === documentNonFlat;
      }
      if (state.renderMode === "solid") {
        return solid.nonFlat === documentNonFlat;
      }
      return true;
    },
    presentSharedFlameFrame: flame.presentSharedFlameFrame,
    regenerateIfAutoUpdate: () => {
      deps.markStale();
      if (deps.state().autoUpdate) deps.schedulePoints();
    },
    regenerateSubjectFitIfAutoUpdate: () => {
      deps.markStale();
      // The discrete subject edits (enable, family, finite stance) replace
      // the cloud's subject wholesale — the object is somewhere else, so
      // the landing fit frames it (the preset-load rule, one edit class
      // over). A J/moduli slider tick deliberately does NOT: the object
      // deforms in place and the fit would fight the authoring hand.
      if (deps.state().autoUpdate) deps.schedulePoints(true);
    },
    resumePointAutoUpdate: () => {
      if (deps.state().autoUpdate && !deps.pointsMatchAuthored()) {
        deps.schedulePoints();
      }
    },
    syncPointBalloonEcho: deps.setPointBalloonEcho,
    refreshSurfaceEligibility: deps.refreshSurfaceEligibility,
    recolor: deps.recolor,
    applyFourDColor: deps.applyFourDColor,
    restartSolidRender: () => solid.solidSession.enter(),
    applySolidTilingEdit: solid.applySolidTilingEdit,
    syncSolidTiling: deps.syncSolidTiling,
    refreshClipNotes: deps.refreshClipNotes,
    restartFlameRender: () => flame.restart(),
    restartFlameTilingRender: flame.restartFlameTilingRender,
    setSurfaceLatticeScale: (cellScale) => {
      deps.surfaceFrames.compute.renderer?.setLatticeScale(cellScale);
      deps.surfaceScene.setSurfaceLatticeScale(cellScale);
    },
    restartSurfaceRender: () => {
      if (!deps.surfaceActive()) return;
      deps.syncSurfaceSettleSamples();
      deps.surfaceSession.enter();
    },
    // The refreshUi chokepoint owns every consequence of a block edit: the
    // Flame/Solid refusal, the flame-backdrop placeholder and the Surface
    // restart keyed on the block's authored JSON, a no-op when nothing
    // changed (renderer-eligibility.ts's refreshSubjects), and the sections
    // that rest while the block replaces the maps (replaced-sections.ts).
    syncSphereInversion: () => deps.refreshUi(),
    syncMengerTwist: () => deps.refreshUi(),
    syncSphairahedron: () => deps.refreshUi(),
    applyBackground: deps.applyBackground,
    trackAutoBackground: deps.trackAutoBackground,
    cancelBalloonSweep: deps.cancelBalloonSweep,
  };
  return effects;
}
