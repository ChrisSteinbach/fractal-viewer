/**
 * What leaves the app as a file: Save PNG, video and motion recording, the
 * clip rates and time notes, the clip-export status card and the export
 * progress dialog.
 */
import type { DialogFocus } from "./dialog-focus";
import { aboutTime, type ExportProgressInit } from "../browser/export-progress";
import { MOTION_CLIP_MAX_FPS, MOTION_CLIP_MIN_FPS } from "./clip-rate";
import {
  enhanceRangeWithNumber,
  type RangeNumberControl,
} from "./range-number-control";
import { videoCaptureSupported } from "./recorder";

export type ClipExportStatus =
  | {
      phase: "running";
      done: number;
      total: number;
      /** What is left at the pace so far, in ms. */
      leftMs?: number;
      detail?: string;
    }
  | { phase: "saved"; partial: boolean; frames: number; fileName: string }
  | { phase: "failed"; message: string };

export interface OutputHandlers {
  onSavePng: () => void;
  onRecordVideoToggle: () => void;
  /** "🎞 Record motion" was clicked: start (or, while one runs, stop) the
   * frame-exact clip of the active render session's automatic motion. */
  onRecordMotionToggle: () => void;
  /** The motion-clip length slider moved: session-only seconds, never in
   * the document (the tumbleSpeed pattern). */
  onMotionClipDurationInput: (seconds: number) => void;
  /** The motion-clip rate slider moved: session-only frames/second, the
   * same session-only pattern. */
  onMotionClipFpsInput: (fps: number) => void;
  /** The Timeline section's Clip rate slider moved: the frame-exact timeline
   * export's session-only frames/second, its own knob (the motion clip's
   * bounds and units, not its value). */
  onTimelineExportFpsInput: (fps: number) => void;
  /** The export progress modal's Cancel button was clicked, or Escape was
   * pressed while it was open, cancellable, and the ONLY open modal (a
   * stacked Escape belongs to the dialog beneath): abort the in-flight
   * capture. Both routes land here rather than a bare hideExportProgress() —
   * the modal has no ✕ or backdrop close, since an accidental dismissal must
   * not silently abandon a multi-minute export. */
  onExportCancel: () => void;
  /** The clip-export status card's "Stop and save" was clicked: end the
   * running frame-exact video export; the partial clip still saves. */
  onClipExportStop: () => void;
  /** The export progress modal's second action was clicked: stop waiting for
   * the render to finish and save the picture as it stands. Shown only for a
   * run that offered it — see `showExportProgress`'s `deliverEarly`
   * — and deliberately NOT on the Escape route, which stays cancel-only. */
  onExportDeliverEarly: () => void;
}

export class OutputPanel {
  private handlers: OutputHandlers | null = null;
  private readonly savePngBtn: HTMLButtonElement;
  /** "⤓ Save PNG"'s authored title, restored once a capture finishes — the
   * disabled-while-busy state swaps in a why-explaining one, the same
   * self-explaining pattern as the collection backup button. */
  private readonly savePngTitle: string;
  private readonly recordVideoBtn: HTMLButtonElement;
  private readonly recordMotionBtn: HTMLButtonElement;
  private readonly motionClipDurationSlider: HTMLInputElement;
  private readonly motionClipDurationNumeric: RangeNumberControl;
  private readonly motionClipDurationLabel: HTMLElement;
  private readonly motionClipFpsSlider: HTMLInputElement;
  private readonly motionClipFpsNumeric: RangeNumberControl;
  private readonly motionClipFpsLabel: HTMLElement;
  private readonly timelineExportFpsSlider: HTMLInputElement;
  private readonly timelineExportFpsNumeric: RangeNumberControl;
  private readonly timelineExportFpsLabel: HTMLElement;
  // "What is this?" About dialog: mirrors the gallery modal's own shape
  // (open button, backdrop, close button). aboutWatchBtn and watchBuildBtn
  // are the two "▶ Watch it build" entry points — the About dialog and the
  // Cloud section — both firing the same onWatchBuild handler;
  // The clip-export status card (index.html's comment), driven by
  // setClipExportStatus for both frame-exact video exports.
  private readonly clipExportStatus: HTMLElement;
  private readonly clipExportText: HTMLElement;
  private readonly clipExportBar: HTMLElement;
  private readonly clipExportStopBtn: HTMLButtonElement;
  private readonly clipExportDismissBtn: HTMLButtonElement;
  // Export progress modal: a BLOCKING modal shown for the duration of a
  // Save PNG capture, reusing the gallery modal's chrome. Unlike the three
  // modals above, closing it is not a pure view concern — Cancel has to
  // abort real GPU work — so it has no bare close*() method; see
  // showExportProgress/setExportProgress/hideExportProgress below.
  private readonly exportModal: HTMLElement;
  private readonly exportTitle: HTMLElement;
  private readonly exportDetail: HTMLElement;
  private readonly exportProgress: HTMLElement;
  private readonly exportCancelBtn: HTMLButtonElement;
  /** The optional second action — "stop waiting and save what's there".
   * DETACHED from the document, not merely hidden, whenever the run in
   * flight did not offer it: an action nobody is being offered must not be
   * tabbable, queryable, or readable as a stale label. Held here across
   * those absences, re-inserted by {@link showExportProgress}, whose `init`
   * also writes the label — the app owns the words. `isConnected` is
   * therefore the single source of truth for "is it on offer", with no
   * mirrored flag to drift from it. */
  private readonly exportDeliverBtn: HTMLButtonElement;
  /** Whether the in-flight capture can be cancelled — mirrored from the
   * last {@link showExportProgress} call, since the export modal's Escape
   * action (armed there) needs it after the fact. Cancel has no
   * {@link exportDeliverBtn}-style absence: it is the one button the dialog
   * always has a place for, so it hides in place, which is also what keeps
   * it out of the modal focus ring's answer with no flag for the ring to
   * consult. */
  private exportCancellable = false;

  constructor(
    private readonly focus: DialogFocus,
    private readonly byId: <T extends HTMLElement>(id: string) => T,
    private readonly setReasonNote: (note: HTMLElement, text: string) => void,
  ) {
    this.savePngBtn = this.byId("savePngBtn");
    this.savePngTitle = this.savePngBtn.title;
    this.recordVideoBtn = this.byId("recordVideoBtn");
    this.recordVideoBtn.classList.toggle("hidden", !videoCaptureSupported());
    this.recordMotionBtn = this.byId("recordMotionBtn");
    this.motionClipDurationSlider = this.byId("motionClipDurationSlider");
    this.motionClipDurationLabel = this.byId("motionClipDurationLabel");
    this.motionClipFpsSlider = this.byId("motionClipFpsSlider");
    this.motionClipFpsLabel = this.byId("motionClipFpsLabel");
    this.timelineExportFpsSlider = this.byId("timelineExportFpsSlider");
    this.timelineExportFpsLabel = this.byId("timelineExportFpsLabel");
    this.clipExportStatus = this.byId("clipExportStatus");
    this.clipExportText = this.byId("clipExportText");
    this.clipExportBar = this.byId("clipExportBar");
    this.clipExportStopBtn = this.byId<HTMLButtonElement>("clipExportStopBtn");
    this.clipExportDismissBtn = this.byId<HTMLButtonElement>(
      "clipExportDismissBtn",
    );
    this.exportModal = this.byId("exportModal");
    this.exportTitle = this.byId("exportTitle");
    this.exportDetail = this.byId("exportDetail");
    this.exportProgress = this.byId("exportProgress");
    this.exportCancelBtn = this.byId("exportCancelBtn");
    this.exportDeliverBtn = this.byId("exportDeliverBtn");
    // ...and straight back out. index.html declares the button so the
    // dialog's full vocabulary — both its actions, in their order, with
    // their classes — stays readable in the markup; this makes the DEFAULT
    // state the true one. showExportProgress re-inserts it for a run that
    // offers the action, and takes it out again for one that does not.
    this.exportDeliverBtn.remove();
    this.motionClipDurationNumeric = enhanceRangeWithNumber(
      this.motionClipDurationSlider,
      {
        min: 2,
        max: 60,
        step: 1,
        ariaLabel: "Clip length exact value",
        // The FIELD reads the bare number; the "Ns" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const seconds = Math.round(value);
          this.motionClipDurationLabel.textContent = `${String(seconds)}s`;
          this.handlers?.onMotionClipDurationInput(seconds);
        },
      },
    );
    this.motionClipFpsNumeric = enhanceRangeWithNumber(
      this.motionClipFpsSlider,
      {
        min: MOTION_CLIP_MIN_FPS,
        max: MOTION_CLIP_MAX_FPS,
        step: 1,
        ariaLabel: "Clip rate exact value",
        // The FIELD reads the bare number; the "fps" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const fps = Math.round(value);
          this.motionClipFpsLabel.textContent = `${String(fps)}fps`;
          this.handlers?.onMotionClipFpsInput(fps);
        },
      },
    );
    this.timelineExportFpsNumeric = enhanceRangeWithNumber(
      this.timelineExportFpsSlider,
      {
        min: MOTION_CLIP_MIN_FPS,
        max: MOTION_CLIP_MAX_FPS,
        step: 1,
        ariaLabel: "Timeline clip rate exact value",
        // The FIELD reads the bare number; the "fps" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const fps = Math.round(value);
          this.timelineExportFpsLabel.textContent = `${String(fps)}fps`;
          this.handlers?.onTimelineExportFpsInput(fps);
        },
      },
    );
  }

  bind(handlers: OutputHandlers): void {
    this.handlers = handlers;
    this.savePngBtn.addEventListener("click", () => handlers.onSavePng());
    this.recordVideoBtn.addEventListener("click", () =>
      handlers.onRecordVideoToggle(),
    );
    this.recordMotionBtn.addEventListener("click", () =>
      handlers.onRecordMotionToggle(),
    );
    this.motionClipDurationSlider.addEventListener("input", () => {
      const value = Number(this.motionClipDurationSlider.value);
      if (Number.isFinite(value)) {
        handlers.onMotionClipDurationInput(value);
      }
    });
    this.motionClipFpsSlider.addEventListener("input", () => {
      const value = Number(this.motionClipFpsSlider.value);
      if (Number.isFinite(value)) {
        handlers.onMotionClipFpsInput(value);
      }
    });
    this.timelineExportFpsSlider.addEventListener("input", () => {
      const value = Number(this.timelineExportFpsSlider.value);
      if (Number.isFinite(value)) {
        handlers.onTimelineExportFpsInput(value);
      }
    });
    // The export progress modal deliberately does NOT mirror the
    // ✕/backdrop/Escape trio above: index.html wires no ✕ and leaves the
    // backdrop unbound (an accidental dismissal must not silently abandon a
    // multi-minute export), and Cancel is not a pure view concern like
    // closeGallery/closeAbout/closeMutations — it has to abort real GPU
    // work, so the click (and the Escape action showExportProgress arms)
    // route through the app via onExportCancel instead of a bare
    // hideExportProgress() call.
    this.exportCancelBtn.addEventListener("click", () =>
      handlers.onExportCancel(),
    );
    // The clip card's Stop ends real work, so it routes through the app;
    // Dismiss only hides a finished card — a pure view concern.
    this.clipExportStopBtn.addEventListener("click", () =>
      handlers.onClipExportStop(),
    );
    this.clipExportDismissBtn.addEventListener("click", () =>
      this.setClipExportStatus(null),
    );
    // Same reasoning for the second action: it ends a real wait and commits
    // to a file, so it routes through the app rather than the view.
    this.exportDeliverBtn.addEventListener("click", () =>
      handlers.onExportDeliverEarly(),
    );
  }

  /** Glass has no automatic motion to record. */
  setMotionRecordingRefused(glass: boolean): void {
    this.recordMotionBtn.disabled = glass;
    this.byId("recordMotionRow").classList.toggle("hidden", glass);
    this.byId("recordMotionHint").textContent = glass
      ? "Automatic motion clips are available in Flame, Solid and Surface."
      : "Records Flame, Solid or Surface automatic motion, one fully rendered frame at a time.";
  }

  /** Reflect recorder state on the record button; null label means idle. */
  setRecordingState(elapsedLabel: string | null): void {
    const recording = elapsedLabel !== null;
    this.recordVideoBtn.textContent = recording
      ? `■ Stop ${elapsedLabel}`
      : "● Record video";
    this.recordVideoBtn.classList.toggle("btn-ghost", !recording);
    this.recordVideoBtn.classList.toggle("btn-red", recording);
  }

  /** Reflect the motion-clip export on its button (the export-clip
   * pattern): non-null ("42%") relabels it with the run's progress and
   * keeps it ENABLED as the run's cancel affordance; null restores the
   * idle label. The red style rides with the recorder's recording state
   * for one "these two record" read. */
  setRecordMotionState(progress: string | null): void {
    const recording = progress !== null;
    this.recordMotionBtn.textContent = recording
      ? `⏳ Recording ${progress}`
      : "🎞 Record motion";
    this.recordMotionBtn.classList.toggle("btn-ghost", !recording);
    this.recordMotionBtn.classList.toggle("btn-red", recording);
    this.recordMotionBtn.title = recording
      ? "Stop recording — the partial clip still saves"
      : "Record a frame-exact clip of this render's automatic motion";
  }

  /** Sync the motion-clip length readout (session-only, like the tumble
   * speed's label). */
  setMotionClipDuration(seconds: number): void {
    this.motionClipDurationLabel.textContent = `${String(Math.round(seconds))}s`;
    this.motionClipDurationNumeric.setValue(Math.round(seconds), {
      force: true,
    });
  }

  /** Sync the motion-clip rate readout (session-only, same pattern). */
  setMotionClipFps(fps: number): void {
    this.motionClipFpsLabel.textContent = `${String(Math.round(fps))}fps`;
    this.motionClipFpsNumeric.setValue(Math.round(fps), { force: true });
  }

  /** How long each of the two frame-exact exports will take, or null where
   * there is nothing to say. */
  setClipNotes(motion: string | null, timeline: string | null): void {
    for (const [id, text] of [
      ["recordMotionNote", motion],
      ["timelineExportNote", timeline],
    ] as const) {
      const note = this.byId(id);
      note.classList.toggle("hidden", text === null);
      this.setReasonNote(note, text ?? "");
    }
  }

  /** Sync the timeline export's rate readout (session-only, same pattern). */
  setTimelineExportFps(fps: number): void {
    this.timelineExportFpsLabel.textContent = `${String(Math.round(fps))}fps`;
    this.timelineExportFpsNumeric.setValue(Math.round(fps), { force: true });
  }

  /** Show the blocking export modal: a Save PNG capture is starting and may
   * run for minutes on a surface render with no other feedback otherwise on
   * screen. `cancellable: false` states honestly that the work cannot be
   * interrupted — a single GPU submission cannot be stopped mid-draw — and
   * HIDES the Cancel button rather than offering a dead one. `deliverEarly`
   * is the second action under the same rule: absent — every caller but the
   * flame Save-PNG's wait — leaves the modal with exactly one button, and
   * its label comes from the app because only the app knows what the early
   * picture will be. Arms the shared focus trap (`DialogFocus.trap`,
   * released on {@link hideExportProgress}) with this modal's one
   * non-uniform Escape action: cancel, and ONLY while
   * {@link exportCancellable} — never the early-save action, which a stray
   * Escape must never commit to — and resets the readout to 0% so a new run
   * never opens showing the previous run's number. */
  showExportProgress(init: ExportProgressInit): void {
    this.exportTitle.textContent = init.title;
    this.exportDetail.textContent = init.detail;
    this.exportCancellable = init.cancellable;
    this.exportCancelBtn.classList.toggle("hidden", !init.cancellable);
    // Both branches are idempotent: `before` on an already-placed node is a
    // move to where it already is, `remove` on a detached one does nothing.
    if (init.deliverEarly) {
      this.exportDeliverBtn.textContent = init.deliverEarly.label;
      this.exportCancelBtn.before(this.exportDeliverBtn);
    } else {
      this.exportDeliverBtn.remove();
    }
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.exportProgress.textContent = "0%";
    this.exportProgress.style.setProperty("--progress", "0%");
    this.exportModal.classList.remove("hidden");
    // Cancel keeps the opening focus wherever it exists: Enter on a modal
    // that just appeared under the user's hands must not commit to a file.
    // Off-offer, the shared trap falls back to the ring's first member —
    // the early-save action when that is the only button up — or to the
    // dialog box itself when the run put up none.
    this.focus.trap(this.exportModal, this.exportCancelBtn, () => {
      if (this.exportCancellable) this.handlers?.onExportCancel();
    });
  }

  /** Update the readout. `pct: null` is the honest indeterminate state: the
   * bar drops to 0 and the row takes the `.flame-progress-estimating` pulse
   * (the codebase's one busy affordance), showing `note` alone. */
  setExportProgress(status: { pct: number | null; note: string }): void {
    if (status.pct === null) {
      this.exportProgress.classList.add("flame-progress-estimating");
      this.exportProgress.style.setProperty("--progress", "0%");
      this.exportProgress.textContent = status.note;
      return;
    }
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.exportProgress.style.setProperty(
      "--progress",
      `${String(status.pct)}%`,
    );
    this.exportProgress.textContent = `${String(status.pct)}% · ${status.note}`;
  }

  /** Hide the modal, drop its focus stack entry, restore focus.
   * Idempotent. */
  hideExportProgress(): void {
    if (this.exportModal.classList.contains("hidden")) return;
    this.exportModal.classList.add("hidden");
    // The early-save action belongs to the run that offered it, so it goes
    // out with that run rather than waiting for the next
    // showExportProgress to decide: nothing is offering it in between, and
    // MEASURED — a browser run caught the leftover from a flame export
    // still sitting in the page during a solid one, which is the exact
    // "hidden is not absent" hole this detach discipline exists to close.
    this.exportDeliverBtn.remove();
    // Clear text too, not just hide: a stale percent left in textContent
    // reads as a live render to settle-scraping harnesses.
    this.exportProgress.textContent = "";
    this.exportProgress.style.setProperty("--progress", "0%");
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.focus.release(this.exportModal);
  }

  /** Reflect a capture in flight on the Save PNG button: the modal's
   * scrim blocks it once shown, but the grace period leaves a window
   * where a second press would start a second capture. */
  setSavePngBusy(busy: boolean): void {
    this.savePngBtn.disabled = busy;
    this.savePngBtn.title = busy
      ? "Already exporting — wait for it to finish"
      : this.savePngTitle;
  }

  /**
   * Drive the clip-export status card: a running export's frame count and
   * bar (with Stop), a finished one's outcome (with Dismiss), or null to
   * hide it. The time left and `detail` ride after the count (a solid
   * keyframe's sampling).
   */
  setClipExportStatus(status: ClipExportStatus | null): void {
    if (status === null) {
      this.clipExportStatus.classList.add("hidden");
      return;
    }
    const running = status.phase === "running";
    let fraction = 1;
    if (status.phase === "running") {
      fraction = status.total > 0 ? Math.min(1, status.done / status.total) : 0;
      this.clipExportText.textContent = `Exporting clip — frame ${String(
        Math.min(status.done, status.total),
      )} of ${String(status.total)} (${String(Math.round(fraction * 100))}%)${
        status.leftMs === undefined ? "" : ` · ${aboutTime(status.leftMs)} left`
      }${status.detail === undefined ? "" : ` · ${status.detail}`}`;
    } else if (status.phase === "saved") {
      this.clipExportText.textContent = `${
        status.partial ? "Partial clip saved" : "Clip saved"
      } — ${String(status.frames)} frames · ${status.fileName}`;
    } else {
      this.clipExportText.textContent = `Export failed — ${status.message}`;
    }
    this.clipExportBar.style.setProperty(
      "--progress",
      `${String(fraction * 100)}%`,
    );
    this.clipExportStopBtn.hidden = !running;
    this.clipExportDismissBtn.hidden = running;
    this.clipExportStatus.classList.remove("hidden");
  }
}
