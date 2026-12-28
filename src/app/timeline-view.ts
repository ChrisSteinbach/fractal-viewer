/**
 * The Timeline section: keyframe rows with their timing and motion inputs,
 * the Surface leg verdicts and the play, export and backup buttons.
 * `TimelineEditor` owns the document and playback owns the run.
 */
import { offlineExportSupported } from "./video-encode";
import { videoCaptureSupported } from "./recorder";
import { sampledSolidSnapshotText } from "./solid-render-status";
import {
  isMotionBlockMode,
  MOTION_SPEED_MAX,
  MOTION_SPEED_MIN,
  type TimelineStep,
} from "./timeline";

/** What the clip-export status card shows (`setClipExportStatus`). */
/** One leg verdict line in the Timeline section: what a continuous-motion
 * Surface leg does when it plays, in `surface-leg-verdict.ts`'s words.
 * `warn` when the leg leaves Surface. */
export interface TimelineLegVerdict {
  tone: "ok" | "warn";
  text: string;
}

export interface TimelineHandlers {
  /** "📍 Add keyframe" was clicked: append the current view — scene
   * document + camera pose + non-flat FourDPose + a thumbnail of what's
   * showing — to the animation timeline. */
  onTimelineAddKeyframe: () => void;
  /** "▶ Play timeline" / "■ Stop" was clicked: toggle timeline playback —
   * session-only motion like the drift show; main.ts owns the policy. */
  onTimelinePlayToggle: () => void;
  /** "⏺ Export clip" was clicked: play the timeline while recording the
   * canvas to a downloadable video clip. */
  onTimelineExport: () => void;
  /** "⬇ Back up timeline" was clicked: download the authored timeline —
   * keyframe steps + the playback determinism seed — as a JSON backup file,
   * the timeline counterpart of {@link onExportCollection}. */
  onExportTimeline: () => void;
  /** A timeline row's thumbnail was clicked: load that keyframe into the
   * editor by its id — a whole-system replacement, like a gallery load —
   * and mark its row (`setTimelineLoaded`). */
  onTimelineLoadStep: (id: string) => void;
  /** The loaded timeline row's Replace was clicked: write the current scene
   * into that keyframe, keeping its id, place, timings and motion flag. */
  onTimelineReplaceStep: (id: string) => void;
  /** A timeline row's ✕ was clicked: remove that keyframe by its id. */
  onTimelineRemoveStep: (id: string) => void;
  /** A timeline row's ↑/↓ was clicked: move that keyframe one slot earlier
   * (-1) or later (+1) in playback order. */
  onTimelineMoveStep: (id: string, delta: -1 | 1) => void;
  /** A timeline row's morph/hold seconds input committed a new value —
   * already parsed and converted to MILLISECONDS; only the edited field is
   * present. Non-numeric input never reaches this (the row restores itself). */
  onTimelineStepTiming: (
    id: string,
    timing: { morphMs?: number; holdMs?: number },
  ) => void;
  /** A Flame or Surface timeline row's continuous-motion toggle or speed changed:
   * `enabled` false unflags the step; true flags it, with `speed` the
   * row's committed speed or undefined for "inherit" (timeline-editor.ts resolves). */
  onTimelineStepMotion: (id: string, enabled: boolean, speed?: number) => void;
}

export class TimelineView {
  private handlers: TimelineHandlers | null = null;
  // Animation timeline: an always-applicable authoring section like
  // Collection/Export (adding a keyframe works from a flame/solid render too).
  // Play/Export mirror the Drift toggle's
  // lit/self-explaining-disabled-title pattern — see syncTimelineButtons.
  private readonly timelineAddBtn: HTMLButtonElement;
  private readonly timelinePlayBtn: HTMLButtonElement;
  private readonly timelinePlayTitle: string;
  private readonly timelineExportBtn: HTMLButtonElement;
  private readonly timelineExportTitle: string;
  /** The reason-in-prose sibling SHARED by {@link timelinePlayTitle}'s and
   * {@link timelineExportTitle}'s disabled swaps — see
   * {@link syncTimelineButtons}. One note is safe because the two buttons
   * are never disabled for different reasons at once. */
  private readonly timelineNote: HTMLElement;
  private readonly exportTimelineBtn: HTMLButtonElement;
  /** "⬇ Back up timeline"'s authored title, restored whenever the button
   * re-enables — the disabled state swaps in a why-explaining one, the same
   * self-explaining pattern as the collection backup button. */
  private readonly exportTimelineTitle: string;
  private readonly timelineStatus: HTMLElement;
  private readonly timelineList: HTMLElement;
  private readonly timelineEmpty: HTMLElement;
  /** The live verdict on the leg a keyframe of this scene would add
   * ({@link setTimelineNextLegVerdict}). */
  private readonly timelineNextLeg: HTMLElement;
  /** Each inside Surface leg's verdict, by its arriving step's id
   * ({@link setTimelineLegVerdicts}), kept across row rebuilds. */
  private timelineLegVerdicts: ReadonlyMap<string, TimelineLegVerdict> =
    new Map();
  /** The rendered rows, by step id, with each row's 1-based number: the ids
   * ride no markup. */
  private timelineRows = new Map<string, { row: HTMLElement; n: number }>();
  /** The keyframe last loaded into the editor, by step id
   * ({@link setTimelineLoaded}): its row is marked and offers Replace. Kept
   * across row rebuilds; null marks none. */
  private timelineLoadedId: string | null = null;
  /** Inputs to the Play/Export buttons' disabled state (see
   * syncTimelineButtons): reduced-motion availability
   * ({@link setTimelineAvailable}), whether playback is running
   * ({@link setTimelineActive}), and whether there's anything to play
   * ({@link renderTimeline}). */
  private timelineAvailable = true;
  private timelineActive = false;
  private timelineStepCount = 0;
  /** Non-null while the offline frame-exact export runs: the progress
   * fragment the Export button shows — and the signal that the button
   * is currently the run's CANCEL affordance rather than a start
   * ({@link setTimelineExportProgress}). */
  private timelineExportProgress: string | null = null;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly setReasonNote: (note: HTMLElement, text: string) => void,
  ) {
    this.timelineAddBtn = byId("timelineAddBtn");
    this.timelinePlayBtn = byId("timelinePlayBtn");
    this.timelinePlayTitle = this.timelinePlayBtn.title;
    this.timelineExportBtn = byId("timelineExportBtn");
    this.timelineExportTitle = this.timelineExportBtn.title;
    this.timelineNote = byId("timelineNote");
    this.exportTimelineBtn = byId("exportTimelineBtn");
    this.exportTimelineTitle = this.exportTimelineBtn.title;
    // Visible when EITHER capture path exists: the realtime MediaRecorder
    // capture, or the offline frame-exact WebCodecs export — main.ts's
    // onTimelineExport routes between them.
    this.timelineExportBtn.classList.toggle(
      "hidden",
      !videoCaptureSupported() && !offlineExportSupported(),
    );
    this.timelineStatus = byId("timelineStatus");
    this.timelineNextLeg = byId("timelineNextLeg");
    this.timelineList = byId("timelineList");
    this.timelineEmpty = byId("timelineEmpty");
  }

  bind(handlers: TimelineHandlers): void {
    this.handlers = handlers;
    // Timeline: the three top-level actions are parameterless, like
    // Surprise Me / Drift — row-level actions (remove/move/timing) are
    // wired per-row in renderTimeline instead.
    this.timelineAddBtn.addEventListener("click", () =>
      handlers.onTimelineAddKeyframe(),
    );
    this.timelinePlayBtn.addEventListener("click", () =>
      handlers.onTimelinePlayToggle(),
    );
    this.timelineExportBtn.addEventListener("click", () =>
      handlers.onTimelineExport(),
    );
    this.exportTimelineBtn.addEventListener("click", () =>
      handlers.onExportTimeline(),
    );
  }

  /**
   * (Re)build the timeline rows in playback order: called by timeline-editor.ts at boot
   * and after every timeline edit (add/remove/move/retime/replace).
   * `durationLabel` arrives preformatted (e.g. "0:18") — main.ts owns
   * formatting the summed morph/hold milliseconds into a clock label. All
   * DOM is built with `createElement`, never `innerHTML` — the same stance
   * as the gallery: a step's thumbnail only ever sets `img.src`,
   * and its id only ever rides a closure, never markup.
   */
  renderTimeline(steps: TimelineStep[], durationLabel: string): void {
    this.timelineStepCount = steps.length;
    this.timelineEmpty.classList.toggle("hidden", steps.length > 0);
    this.timelineStatus.classList.toggle("hidden", steps.length === 0);
    if (steps.length > 0) {
      const n = steps.length;
      this.timelineStatus.textContent = `${n} keyframe${n === 1 ? "" : "s"} · ${durationLabel}`;
    } else {
      this.timelineStatus.textContent = "";
    }
    this.timelineRows = new Map();
    this.timelineList.replaceChildren(
      ...steps.map((step, i) => this.timelineRow(step, i, steps.length)),
    );
    this.syncTimelineButtons();
  }

  /**
   * Show each inside Surface leg's verdict on its arriving row, by step id
   * (leg-forecasts.ts): whether it morphs in Surface or fades out and in
   * through the backdrop, and why. A row absent from `verdicts` shows none:
   * not an inside Surface leg, or not judged yet. Kept for the rows
   * {@link renderTimeline} rebuilds.
   */
  setTimelineLegVerdicts(
    verdicts: ReadonlyMap<string, TimelineLegVerdict>,
  ): void {
    this.timelineLegVerdicts = verdicts;
    for (const [id, { row }] of this.timelineRows) {
      this.applyTimelineLegVerdict(row, verdicts.get(id) ?? null);
    }
  }

  /**
   * Mark the keyframe last loaded into the editor (main.ts's
   * `onTimelineLoadStep`), by step id: its row is outlined, its thumbnail
   * button reads as current, and it offers Replace — the only row that
   * does, since writing the scene into a keyframe nobody opened is the
   * accident the mark exists to rule out. Null marks none. Kept for the rows
   * {@link renderTimeline} rebuilds, like the leg verdicts.
   */
  setTimelineLoaded(id: string | null): void {
    this.timelineLoadedId = id;
    for (const [stepId, { row, n }] of this.timelineRows) {
      this.applyTimelineLoaded(row, stepId, n);
    }
  }

  /** Show the live verdict on the leg a keyframe of the scene being edited
   * would add after the last one, a flagged Surface keyframe; null clears
   * it. A live region, so only a changed verdict is announced. */
  setTimelineNextLegVerdict(verdict: TimelineLegVerdict | null): void {
    const el = this.timelineNextLeg;
    const text = verdict?.text ?? "";
    if (el.textContent !== text) el.textContent = text;
    const warn = verdict?.tone === "warn";
    el.classList.toggle("flame-note", warn);
    el.classList.toggle("flame-note-info", !warn);
  }

  /** Put `verdict` on `row` as its last line, or take the line away. */
  private applyTimelineLegVerdict(
    row: HTMLElement,
    verdict: TimelineLegVerdict | null,
  ): void {
    let line = row.querySelector<HTMLElement>(
      ":scope > .timeline-step-verdict",
    );
    if (verdict === null) {
      line?.remove();
      return;
    }
    if (line === null) {
      line = this.doc.createElement("p");
      row.appendChild(line);
    }
    line.className = `${verdict.tone === "warn" ? "flame-note" : "flame-note-info"} timeline-step-verdict`;
    if (line.textContent !== verdict.text) line.textContent = verdict.text;
  }

  /** Build one {@link renderTimeline} row for `step` at position `i`
   * (0-based) of `total` rows — the display number, the disabled-arrow
   * ends, and the two timing inputs all key off these. */
  private timelineRow(
    step: TimelineStep,
    i: number,
    total: number,
  ): HTMLElement {
    const n = i + 1;
    const row = this.doc.createElement("div");
    row.className = "timeline-step";

    const index = this.doc.createElement("span");
    index.className = "timeline-step-index";
    index.textContent = String(n);
    row.appendChild(index);

    // The picture is the "load this keyframe into the editor" button — the
    // gallery card's own idiom, one row over.
    const load = this.doc.createElement("button");
    load.type = "button";
    load.className = "timeline-step-load";
    load.setAttribute("aria-label", `Load keyframe ${n} into the editor`);
    load.title = "Load this keyframe into the editor to change it";
    load.addEventListener("click", () =>
      this.handlers?.onTimelineLoadStep(step.id),
    );
    if (step.thumbnail) {
      const img = this.doc.createElement("img");
      img.className = "timeline-step-thumb";
      img.src = step.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      load.appendChild(img);
    } else {
      // Capture failed, or the step predates thumbnails — a neutral
      // placeholder still reads as "a keyframe" and keeps the row's layout,
      // the same stance as the gallery card's placeholder.
      const placeholder = this.doc.createElement("div");
      placeholder.className = "timeline-step-noimg";
      placeholder.textContent = "◆";
      load.appendChild(placeholder);
    }
    row.appendChild(load);

    if (step.mode !== undefined) {
      // A keyframe captured from a flame/solid/surface render plays back
      // in that renderer and holds until it converges (the surface render
      // converges instantly) — flagged with the same glyph vocabulary as
      // the gallery card's mode caption. A plain (points) step gets no element
      // at all.
      const mode = this.doc.createElement("span");
      mode.className = "timeline-step-mode";
      if (step.mode === "solid") mode.classList.add("sampled-solid");
      mode.textContent =
        step.mode === "flame"
          ? "✺"
          : step.mode === "solid"
            ? `◆ ${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid · resolution and convergence unavailable"}`
            : "◈";
      mode.title =
        step.mode === "solid"
          ? `Plays as ${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid; saved resolution and convergence unavailable"} — playback builds a fresh sampled session and holds until it converges`
          : `Plays as a ${step.mode} render — playback holds until it converges`;
      mode.setAttribute("role", "img");
      mode.setAttribute(
        "aria-label",
        step.mode === "solid"
          ? `${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid; resolution and convergence unavailable"} keyframe`
          : `${step.mode} render keyframe`,
      );
      row.appendChild(mode);
    }

    // The first keyframe is entered by a cut (timeline.ts's playbackTimings):
    // its stored morph is inert, so the field is disabled beside that reason
    // rather than offering a number playback never reads. It keeps its value,
    // which comes back to life if a reorder moves another keyframe first.
    const cut = i === 0;
    row.appendChild(
      this.timelineTimingInput(
        "morph",
        step.morphMs,
        cut
          ? "The first keyframe is a cut, so it has no morph"
          : "Seconds the morph into this keyframe takes",
        cut
          ? `Morph seconds into keyframe ${n}, unused: the first keyframe is a cut`
          : `Morph seconds into keyframe ${n}`,
        (morphMs) => this.handlers?.onTimelineStepTiming(step.id, { morphMs }),
        cut,
      ),
    );
    row.appendChild(
      this.timelineTimingInput(
        "hold",
        step.holdMs,
        "Seconds to hold on this keyframe before moving on",
        `Hold seconds on keyframe ${n}`,
        (holdMs) => this.handlers?.onTimelineStepTiming(step.id, { holdMs }),
      ),
    );

    row.appendChild(this.timelineMotionControl(step, n));
    if (step.motionSpeed !== undefined) row.classList.add("in-motion-block");

    const actions = this.doc.createElement("div");
    actions.className = "timeline-step-actions";

    const up = this.doc.createElement("button");
    up.type = "button";
    up.className = "timeline-step-btn";
    up.textContent = "↑";
    up.setAttribute("aria-label", `Move keyframe ${n} earlier`);
    up.disabled = i === 0;
    up.addEventListener("click", () =>
      this.handlers?.onTimelineMoveStep(step.id, -1),
    );
    actions.appendChild(up);

    const down = this.doc.createElement("button");
    down.type = "button";
    down.className = "timeline-step-btn";
    down.textContent = "↓";
    down.setAttribute("aria-label", `Move keyframe ${n} later`);
    down.disabled = i === total - 1;
    down.addEventListener("click", () =>
      this.handlers?.onTimelineMoveStep(step.id, 1),
    );
    actions.appendChild(down);

    const remove = this.doc.createElement("button");
    remove.type = "button";
    remove.className = "timeline-step-btn timeline-step-delete";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", `Remove keyframe ${n}`);
    remove.addEventListener("click", () =>
      this.handlers?.onTimelineRemoveStep(step.id),
    );
    actions.appendChild(remove);

    row.appendChild(actions);
    this.timelineRows.set(step.id, { row, n });
    this.applyTimelineLoaded(row, step.id, n);
    this.applyTimelineLegVerdict(
      row,
      this.timelineLegVerdicts.get(step.id) ?? null,
    );
    return row;
  }

  /**
   * Mark `row` (step `id`, keyframe `n`) as the one loaded into the editor,
   * or take the mark away: the outline, `aria-current` on its thumbnail
   * button, and the Replace line under its controls (ahead of any leg
   * verdict, which is appended last). Replace is the row's own action, so
   * it lives on the row it writes into, and only there: Add keyframe never
   * changes meaning, and a row that was not opened cannot be overwritten by
   * a stray click.
   */
  private applyTimelineLoaded(row: HTMLElement, id: string, n: number): void {
    const loaded = id === this.timelineLoadedId;
    row.classList.toggle("loaded", loaded);
    const load = row.querySelector<HTMLElement>(":scope > .timeline-step-load");
    if (loaded) load?.setAttribute("aria-current", "true");
    else load?.removeAttribute("aria-current");
    const existing = row.querySelector<HTMLElement>(
      ":scope > .timeline-step-replace",
    );
    if (!loaded) {
      existing?.remove();
      return;
    }
    if (existing !== null) return;
    const line = this.doc.createElement("div");
    line.className = "timeline-step-replace";
    const replace = this.doc.createElement("button");
    replace.type = "button";
    replace.className = "btn btn-blue timeline-step-replace-btn";
    replace.textContent = "⇄ Replace with current scene";
    replace.setAttribute(
      "aria-label",
      `Replace keyframe ${n} with the current scene`,
    );
    replace.title =
      "Write the current scene — system, view and renderer — into this keyframe";
    replace.setAttribute("aria-describedby", "timelineReplaceHint");
    replace.addEventListener("click", () => {
      const focused = this.doc.activeElement === replace;
      this.handlers?.onTimelineReplaceStep(id);
      // The replace rebuilt the rows (renderTimeline), this button with
      // them: hand keyboard focus to its successor rather than the page.
      if (focused && !replace.isConnected) {
        this.timelineRows
          .get(id)
          ?.row.querySelector<HTMLElement>(".timeline-step-replace-btn")
          ?.focus();
      }
    });
    const hint = this.doc.createElement("p");
    hint.id = "timelineReplaceHint";
    hint.className = "flame-hint";
    hint.textContent = "Keeps this keyframe's place, timings and motion.";
    line.append(replace, hint);
    row.querySelector(":scope > .timeline-step-actions")?.after(line);
  }

  /**
   * A row's continuous-motion control: a toggle that makes this keyframe a
   * member of a continuous-motion block (contiguous flagged rows of one
   * renderer play with the orbit/tumble running and morph in place, in
   * Flame or in Surface), and — while on — its speed in the orbit/tumble
   * speed sliders' units. Flame and Surface keyframes only
   * (`isMotionBlockMode`, the store's own rule): any other row shows the
   * toggle disabled beside its reason.
   */
  private timelineMotionControl(step: TimelineStep, n: number): HTMLElement {
    const wrapper = this.doc.createElement("div");
    wrapper.className = "timeline-step-timing timeline-step-motion";
    wrapper.appendChild(this.doc.createTextNode("motion"));

    const controls = this.doc.createElement("div");
    controls.className = "timeline-step-motion-controls";
    const on = step.motionSpeed !== undefined;
    const toggle = this.doc.createElement("button");
    toggle.type = "button";
    toggle.className = "timeline-step-btn timeline-step-motion-toggle";
    toggle.textContent = "↻";
    toggle.setAttribute("aria-pressed", String(on));
    toggle.setAttribute("aria-label", `Continuous motion from keyframe ${n}`);
    if (isMotionBlockMode(step.mode)) {
      const renderer = step.mode === "flame" ? "Flame" : "Surface";
      toggle.title = on
        ? `Continuous motion: orbits while morphing in ${renderer}, gliding between saved views — click to turn off`
        : `Keep orbiting through this keyframe, morphing in ${renderer}`;
      toggle.addEventListener("click", () =>
        this.handlers?.onTimelineStepMotion(step.id, !on),
      );
    } else {
      toggle.disabled = true;
      toggle.title = "Continuous motion needs a Flame or Surface keyframe";
    }
    controls.appendChild(toggle);

    if (on) {
      const speed = this.doc.createElement("input");
      speed.type = "number";
      speed.min = String(MOTION_SPEED_MIN);
      speed.max = String(MOTION_SPEED_MAX);
      speed.step = "0.1";
      speed.value = String(step.motionSpeed);
      speed.title = "Orbit or tumble speed through this keyframe";
      speed.setAttribute("aria-label", `Motion speed at keyframe ${n}`);
      speed.addEventListener("change", () => {
        const value = Number(speed.value);
        if (speed.value === "" || !Number.isFinite(value)) {
          speed.value = String(step.motionSpeed);
          return;
        }
        this.handlers?.onTimelineStepMotion(step.id, true, value);
      });
      controls.appendChild(speed);
    }
    wrapper.appendChild(controls);
    return wrapper;
  }

  /** One morph/hold `<input type="number">`, wrapped in its labeled
   * `label.timeline-step-timing`. Committing an empty or non-finite value
   * restores the input's displayed seconds from `currentMs` instead of
   * calling `onCommit` — the row undoes the bad edit in place rather than
   * ever sending a garbage value on; range clamping is the store's job
   * (`timeline.ts`'s `clampMs`), so the min/max attributes here are just
   * affordance. */
  private timelineTimingInput(
    fieldLabel: "morph" | "hold",
    currentMs: number,
    title: string,
    ariaLabel: string,
    onCommit: (ms: number) => void,
    disabled = false,
  ): HTMLElement {
    const wrapper = this.doc.createElement("label");
    wrapper.className = "timeline-step-timing";
    wrapper.appendChild(this.doc.createTextNode(fieldLabel));

    const input = this.doc.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "30";
    input.step = "0.5";
    input.value = String(currentMs / 1000);
    input.title = title;
    input.disabled = disabled;
    input.setAttribute("aria-label", ariaLabel);
    input.addEventListener("change", () => {
      const secs = Number(input.value);
      if (input.value === "" || !Number.isFinite(secs)) {
        input.value = String(currentMs / 1000);
        return;
      }
      onCommit(Math.round(secs * 1000));
    });
    wrapper.appendChild(input);
    return wrapper;
  }

  /** Mirror the drift button's lit/"stop"-affordance shape for the
   * Play button: "■ Stop" + pressed + blue while playback runs, "▶ Play
   * timeline" + ghost otherwise. */
  setTimelineActive(on: boolean): void {
    this.timelineActive = on;
    this.timelinePlayBtn.textContent = on ? "■ Stop" : "▶ Play timeline";
    this.timelinePlayBtn.setAttribute("aria-pressed", String(on));
    this.timelinePlayBtn.classList.toggle("btn-ghost", !on);
    this.timelinePlayBtn.classList.toggle("btn-blue", on);
    this.syncTimelineButtons();
  }

  /** Enable/disable timeline PLAYBACK for the OS reduced-motion preference —
   * like the drift show. "📍 Add keyframe" is unaffected:
   * authoring isn't motion. */
  setTimelineAvailable(available: boolean): void {
    this.timelineAvailable = available;
    this.syncTimelineButtons();
  }

  /** Reflect the offline frame-exact export's progress on the Export
   * button: non-null (e.g. "42%") relabels it "⏳ Exporting 42%" and
   * keeps it ENABLED as the run's cancel affordance (main.ts routes the
   * click to a stop; the partial clip still saves); null restores the
   * ordinary label and disabled-state derivation. */
  setTimelineExportProgress(progress: string | null): void {
    this.timelineExportProgress = progress;
    this.timelineExportBtn.textContent =
      progress === null ? "⏺ Export clip" : `⏳ Exporting ${progress}`;
    this.syncTimelineButtons();
  }

  /** Self-explaining disabled-state derivation for Play/Export — the
   * gallery slideshow button's pattern: each button's `disabled` and `title` are
   * re-derived from the remembered availability/active/count flags whenever
   * any of them changes. {@link timelineNote} mirrors the same reason in
   * prose beside the pair, in the SAME priority order as the two title
   * derivations below so it can never disagree with what they show — see
   * `Ui.setDriftAvailable`'s doc comment for why a note is needed at
   * all, and {@link timelineNote}'s own doc comment for why one shared note
   * is safe for two buttons. */
  private syncTimelineButtons(): void {
    const empty = this.timelineStepCount === 0;
    // "⬇ Back up timeline" only needs something to write: a pure data
    // read, so neither reduced motion nor a running playback disables it —
    // the emptiness-only rule "⬇ Back up collection" follows
    // (setCollectionCount), unlike its Play/Export-clip neighbors below.
    this.exportTimelineBtn.disabled = empty;
    this.exportTimelineBtn.title = empty
      ? "Add a keyframe first — there's nothing to back up yet"
      : this.exportTimelineTitle;

    this.timelinePlayBtn.disabled =
      !this.timelineActive && (!this.timelineAvailable || empty);
    this.timelinePlayBtn.title = !this.timelineAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Add a keyframe or two first"
        : this.timelinePlayTitle;

    // Mid-offline-export the button is the run's cancel affordance:
    // always enabled, whatever the availability/active flags say (the
    // run being active is exactly why it must stay clickable).
    if (this.timelineExportProgress !== null) {
      this.timelineExportBtn.disabled = false;
      this.timelineExportBtn.title =
        "Stop exporting — the partial clip still saves";
      // Mid-export neither button is stuck-disabled-unexplained: Export is
      // the run's own cancel affordance (forced enabled just above) and
      // Play reads "■ Stop" the whole run (main.ts's timelinePlayback
      // sets timelineActive before the first setTimelineExportProgress
      // call, and nothing clears it before the last) — so its own
      // `!timelineActive && …` disabled check above is already false.
      this.setReasonNote(this.timelineNote, "");
      return;
    }
    this.timelineExportBtn.disabled =
      !this.timelineAvailable || empty || this.timelineActive;
    this.timelineExportBtn.title = !this.timelineAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Add a keyframe or two first"
        : this.timelineActive
          ? "Already playing — stop first"
          : this.timelineExportTitle;
    this.setReasonNote(
      this.timelineNote,
      !this.timelineAvailable
        ? "Unavailable: your system asks for reduced motion."
        : empty
          ? "Add a keyframe or two first."
          : this.timelineActive
            ? "Export is unavailable while the timeline is playing — stop first."
            : "",
    );
  }
}
