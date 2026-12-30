/** The panel edits one stored timeline. Only a successful load may mark a
 * row for replacement. Changes stop playback before touching the sequence. */
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { SavedSceneMode } from "./collection";
import type { RenderMode } from "./state-model";
import type { SampledSolidStatus } from "./solid-render-status";
import type { createThumbnails } from "./thumbnail-patch";
import type { TimelinePlayback } from "./timeline-playback";
import type { TimelineClip } from "./timeline-clip";
import type { MotionClip } from "./motion-export";
import type { ClipNotes } from "./clip-notes";
import type { LegForecasts } from "./leg-forecasts";
import { formatElapsed } from "./recorder";
import {
  timelineDurationMs,
  TIMELINE_CAP,
  inheritedMotionSpeed,
  replacedKeyframeCopy,
  type TimelineStore,
  type TimelineStepContent,
} from "./timeline";
type Handlers = Pick<
  UiHandlers,
  Extract<keyof UiHandlers, `onTimeline${string}`>
>;
export function createTimelineEditor(app: {
  timeline: TimelineStore;
  timelinePlayback: Pick<TimelinePlayback, "stop" | "toggle">;
  timelineClip: Pick<TimelineClip, "rate" | "toggle">;
  motionClip: Pick<MotionClip, "stop">;
  ui: Pick<
    Ui,
    | "renderTimeline"
    | "flashToast"
    | "setTimelineLoaded"
    | "setTimelineExportFps"
  >;
  clipNotes: Pick<ClipNotes, "refresh" | "timelineChanged">;
  legForecasts: Pick<LegForecasts, "timelineChanged">;
  thumbnails: Pick<ReturnType<typeof createThumbnails>, "picture" | "note">;
  encoded: () => string;
  mode: () => RenderMode;
  solidStatus: () => SampledSolidStatus;
  stopShows: (opts: { notify: boolean }) => void;
  loadEncodedScene: (encoded: string) => Promise<boolean>;
  armMode: (mode: SavedSceneMode) => void;
}) {
  const {
    timeline,
    timelinePlayback,
    timelineClip,
    motionClip,
    ui,
    clipNotes,
    legForecasts,
    thumbnails,
    stopShows,
    loadEncodedScene,
  } = app;
  // Reflect the timeline document in its panel section — rows, count, and
  // the total-duration label (the recorder's own m:ss formatter, so the
  // status line and the recording button speak the same dialect). A render
  // keyframe holds playback for however long its render takes to
  // converge, so once any step carries a mode the authored total is only a
  // floor — the "+" says so.
  function refreshTimelineUi(): void {
    const steps = timeline.all();
    const label = formatElapsed(Math.round(timelineDurationMs(steps) / 1000));
    ui.renderTimeline(
      steps,
      steps.some((step) => step.mode !== undefined) ? `${label}+` : label,
    );
    legForecasts.timelineChanged();
    clipNotes.timelineChanged();
  }
  // What "📍 Add keyframe" and a loaded row's Replace capture — ONE capture,
  // so a replaced keyframe holds exactly what adding this scene would have
  // filed: the document (system, camera, and the 4D pose — a pose still
  // waiting to land counts, loadHints.poseForDocument), a picture of what
  // is showing, the renderer showing it, and in Solid the sampled session's
  // status. Same tagging rule as onSaveToCollection: the renderer on screen,
  // so a Replace clicked before a load re-entered its renderer files Points
  // (the toast says so; replacedKeyframeCopy). `gapMode` is the render whose
  // first frame a gap picture waits for, armed by the caller once it knows
  // the step's id.
  function captureKeyframe(): {
    content: TimelineStepContent;
    gapMode: SavedSceneMode | null;
  } {
    const encoded = app.encoded();
    const { gapMode, thumbnail } = thumbnails.picture();
    const mode = app.mode();
    return {
      content: {
        encoded,
        thumbnail,
        mode: mode === "points" ? undefined : mode,
        ...(mode === "solid" ? { solidStatus: app.solidStatus() } : {}),
      },
      gapMode,
    };
  }

  const handlers: Handlers = {
    onTimelineExportFpsInput: (rate) => {
      timelineClip.rate = rate;
      ui.setTimelineExportFps(timelineClip.rate);
      clipNotes.refresh();
    },
    // Animation timeline. Authoring edits (add/remove/move/ retime) act on
    // the persistent TimelineStore and re-render the section — and each one
    // stops a running playback FIRST: the run captured its schedule at start
    // and resolves steps by index at leg time, so editing
    // under it would desynchronize the show from the sequence it's playing.
    // Those stops notify: mid-playback the panel is the user reaching in from
    // a control that isn't the lit Play toggle. While nothing is playing they
    // no-op, like every policy stop.
    onTimelineAddKeyframe: () => {
      timelinePlayback.stop({ notify: true });
      // A keyframe added from a flame/solid render is tagged with that mode
      // — the same capture rule as onSaveToCollection's: playback
      // re-enters the renderer and holds until it converges. And the same
      // first-frame-gap correction.
      const { content, gapMode } = captureKeyframe();
      const step = timeline.add(
        content.encoded,
        content.thumbnail,
        content.mode,
        content.solidStatus,
      );
      // The store refuses at cap rather than evicting part of an authored
      // sequence (timeline.ts) — say so instead of silently doing nothing.
      if (!step) {
        ui.flashToast(`Timeline is full (${TIMELINE_CAP} keyframes)`);
        return;
      }
      if (gapMode) {
        thumbnails.note("timeline", step.id, gapMode, content.encoded);
      }
      refreshTimelineUi();
      ui.flashToast("Keyframe added");
    },
    onTimelinePlayToggle: () => void timelinePlayback.toggle(),
    onTimelineExport: () => {
      motionClip.stop();
      void timelineClip.toggle();
    },
    // A row's picture: load that keyframe into the editor to change it — the
    // gallery load's exact path (onLoadFromCollection), so the scene being
    // edited is one Undo away, the keyframe's camera and 4D pose frame the
    // load, and its renderer is re-entered when the cloud lands. A show is
    // stopped first, before any mesh hydration: the load would stop it on
    // applying anyway, and a show still running across the hydration would
    // change the scene under it and refuse the load. Only a load that applied
    // marks the row (ui.setTimelineLoaded), which then offers Replace. The
    // mark is session state and moves only with the next keyframe load: an
    // edit, another load, undo or a show leaves it, so a preset loaded over
    // the keyframe can still be written into it — Replace writes whatever
    // the editor holds, and its toast offers Undo.
    onTimelineLoadStep: (id) => {
      const step = timeline.all().find((s) => s.id === id);
      if (!step) return; // removed between render and click.
      stopShows({ notify: true });
      void loadEncodedScene(step.encoded).then((loaded) => {
        if (!loaded) return;
        if (step.mode) app.armMode(step.mode);
        ui.setTimelineLoaded(id);
      });
    },
    // The loaded row's Replace: the current scene, captured exactly as Add
    // would capture it, written into that keyframe in place — same id,
    // place, timings and ↻ flag (dropped, and said so, when the renderer
    // now on screen cannot carry one). A timeline edit like the others, so
    // it stops a running playback first; refreshTimelineUi then re-judges
    // the legs either side of it, whose verdicts are keyed by the two
    // keyframes' documents, along with the live line and the preset marks.
    // The scene document is untouched, so there is no Undo step for it:
    // the toast's Undo hands the keyframe's old scene back instead.
    onTimelineReplaceStep: (id) => {
      timelinePlayback.stop({ notify: true });
      const at = timeline.all().findIndex((s) => s.id === id);
      if (at === -1) return; // removed between render and click.
      const { content, gapMode } = captureKeyframe();
      const before = timeline.replace(id, content);
      if (!before) return;
      if (gapMode) {
        thumbnails.note("timeline", id, gapMode, content.encoded);
      }
      refreshTimelineUi();
      ui.flashToast(replacedKeyframeCopy(at + 1, before, content.mode), {
        label: "Undo",
        onAction: () => {
          timelinePlayback.stop({ notify: true });
          if (timeline.revertReplace(before)) refreshTimelineUi();
        },
      });
    },
    onTimelineRemoveStep: (id) => {
      timelinePlayback.stop({ notify: true });
      const steps = timeline.all();
      const at = steps.findIndex((s) => s.id === id);
      if (at === -1) return; // raced double-click — nothing to remove.
      const step = steps[at];
      timeline.remove(id);
      refreshTimelineUi();
      // Undo (the collection delete's own pattern): a removed keyframe
      // may be the only copy of its scene anywhere — the live document has
      // long since moved on — so the toast hands the exact step back to
      // TimelineStore.restore at its old index.
      ui.flashToast("Keyframe removed", {
        label: "Undo",
        onAction: () => {
          timeline.restore(step, at);
          refreshTimelineUi();
        },
      });
    },
    onTimelineMoveStep: (id, delta) => {
      timelinePlayback.stop({ notify: true });
      timeline.move(id, delta);
      refreshTimelineUi();
    },
    onTimelineStepTiming: (id, timing) => {
      timelinePlayback.stop({ notify: true });
      timeline.setTiming(id, timing);
      refreshTimelineUi();
    },
    onTimelineStepMotion: (id, enabled, speed) => {
      timelinePlayback.stop({ notify: true });
      const steps = timeline.all();
      const index = steps.findIndex((s) => s.id === id);
      if (index === -1) return;
      timeline.setMotion(
        id,
        enabled ? (speed ?? inheritedMotionSpeed(steps, index)) : undefined,
      );
      refreshTimelineUi();
    },
  };
  return { handlers, refresh: refreshTimelineUi };
}
