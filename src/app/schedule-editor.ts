/** A schedule installs an affine post-word. Depth and lift edits publish
 * each input, with one active-renderer settlement when the gesture ends. */
import { isFlatTransform } from "../fractal/affine4";
import { chaosRowIsNonTrivial } from "../fractal/chaos-game-prepare";
import type { ResolvedDepthLift } from "../fractal/depth-lift";
import type { Transform } from "../fractal/types";
import type { CompositionSources } from "./composition-source";
import {
  setDepthLift,
  setSchedule,
  setScheduleDepth,
} from "./state-composition";
import type { AppState } from "./state-model";

type Phase = "input" | "commit";
type Target = "schedule" | "depthLift";

export interface ScheduleHandlers {
  onScheduleSource(source: string): void;
  onScheduleSnapshot(): void;
  onScheduleDepth(depth: number, phase: Phase): void;
  onDepthLift(amounts: ResolvedDepthLift, phase: Phase): void;
}

export interface ScheduleEditorDeps extends CompositionSources {
  state(): AppState;
  replace(next: AppState): void;
  ui: {
    flashToast(message: string): void;
    updateLabels(state: AppState): void;
  };
  refreshUi(): void;
  trackAutoBackground(): void;
  applyDiscreteTransformEdit(
    change: () => void,
    reuseGeometrySeed: boolean,
  ): void;
  applyTransformInput(
    target: Target,
    change: () => void,
    sync: () => void,
  ): void;
  commitTransformEdit(target: Target): void;
}

export function createScheduleEditor(
  app: ScheduleEditorDeps,
): ScheduleHandlers {
  function install(transforms: Transform[] | null) {
    const depth = app.state().schedule?.depth ?? 1;
    app.applyDiscreteTransformEdit(() => {
      app.replace(
        setSchedule(app.state(), transforms ? { transforms, depth } : null),
      );
    }, true);
    // The generated backdrop follows the plot order even with Auto-update off.
    app.trackAutoBackground();
    if (
      transforms?.some(
        (t) =>
          t.variations?.some((v) => v.weight !== 0) ||
          !isFlatTransform(t) ||
          chaosRowIsNonTrivial(t.chaos, transforms.length),
      )
    ) {
      app.ui.flashToast(
        "System B keeps only the source's affine part — its variations, 4D parts or chaos rows don't ride the schedule.",
      );
    }
  }

  function input(target: Target, reduce: (state: AppState) => AppState) {
    app.applyTransformInput(
      target,
      () => app.replace(reduce(app.state())),
      () => app.ui.updateLabels(app.state()),
    );
    app.trackAutoBackground();
  }

  return {
    onScheduleSource(source) {
      if (source === "__installed") return;
      if (!source) return install(null);
      const transforms = source.startsWith("saved:")
        ? app.saved(source.slice("saved:".length))?.transforms
        : app.preset(source);
      if (!transforms?.length) {
        app.ui.flashToast(
          "That source could not be read as a system B — nothing installed.",
        );
        app.refreshUi();
        return;
      }
      install(transforms);
    },
    onScheduleSnapshot: () => install(app.state().transforms),
    onScheduleDepth(depth, phase) {
      // Removing B at zero still owes the renderer its release.
      if (phase === "commit") return app.commitTransformEdit("schedule");
      if (!app.state().schedule || !Number.isFinite(depth))
        return app.refreshUi();
      input("schedule", (state) => setScheduleDepth(state, depth));
    },
    onDepthLift(amounts, phase) {
      if (phase === "commit") return app.commitTransformEdit("depthLift");
      if (!Object.values(amounts).every(Number.isFinite))
        return app.refreshUi();
      input("depthLift", (state) => setDepthLift(state, amounts));
    },
  };
}
